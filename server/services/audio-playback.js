import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, stat, statfs, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { safePath, safeOpen, httpError } from '../utils/files.js';
import { Probe } from './probe.js';

// Normalized coefficients keep the centre channel (where dialogue often lives)
// in BOTH speakers. Never just discard all channels except front left/right.
export function stereoFilter(track) {
  const layouts = {
    '5.1': ['BL', 'BR'], '5.1(side)': ['SL', 'SR'],
    '7.1': ['BL+0.5*SL', 'BR+0.5*SR'],
  };
  const surrounds = layouts[track.layout];
  if (surrounds) return `pan=stereo|FL<FL+FC+0.5*${surrounds[0]}+0.15*LFE|FR<FR+FC+0.5*${surrounds[1]}+0.15*LFE`;
  // FFmpeg's layout-aware default downmix handles mono and other layouts.
  return null;
}

export function stereoArguments(source, target, movie, track, maxBytes) {
  const filter = stereoFilter(track);
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', source,
    '-map', `0:${movie.videoStreamIndex}`, '-map', `0:${track.index}`,
    '-map_metadata', '-1', '-map_chapters', '-1', '-sn', '-dn',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
    ...(filter ? ['-af', filter] : []), '-threads', '2',
    '-metadata:s:a:0', `language=${track.language}`, '-disposition:a:0', 'default',
    ...(movie.videoCodec === 'hevc' ? ['-tag:v', 'hvc1'] : []),
    '-movflags', '+faststart', '-fs', String(maxBytes), '-progress', 'pipe:1', '-f', 'mp4', target];
}

export class AudioPlayback {
  constructor(config, library) {
    this.config = config; this.library = library; this.jobs = new Map(); this.queue = [];
    this.busy = false; this.stopped = false; this.child = null;
    this.directory = path.join(config.dataDirectory, 'audio-cache');
    this.probe = new Probe({ ...config, enableProbe: true });
  }
  request(movieId, audioIndex) {
    if (this.stopped) throw httpError(503, 'Server is shutting down.');
    const movie = this.library.get(movieId);
    if (!this.library.publicMovie(movie).playback.stereoAvailable) throw httpError(422, 'Stereo preparation is not available for this video. Try original audio.');
    if (!Number.isInteger(audioIndex)) throw httpError(400, 'Choose a valid audio track.');
    const track = movie.audioTracks.find(track => track.index === audioIndex);
    if (!track) throw httpError(400, 'Audio track not found.');
    const id = createHash('sha256').update(JSON.stringify(['stereo-v1', movie.id, movie.size, movie.modified, audioIndex])).digest('hex').slice(0, 32);
    const existing = this.jobs.get(id);
    if (existing && existing.status !== 'error') return this.publicJob(existing);
    if (this.queue.length >= 12) throw httpError(429, 'Several movies are preparing. Try again shortly.');
    // Bound idle job metadata; cached MP4s can be rediscovered from disk.
    if (this.jobs.size >= 128) {
      const idle = [...this.jobs.values()].find(job => ['ready', 'error'].includes(job.status));
      if (idle) this.jobs.delete(idle.id);
    }
    const job = { id, movie, track, status: 'queued', percent: 0, error: null };
    this.jobs.set(id, job); this.queue.push(job); void this.drain();
    return this.publicJob(job);
  }
  publicJob(job) {
    return { id: job.id, status: job.status, percent: job.percent, error: job.error,
      audioIndex: job.track.index, url: job.status === 'ready' ? `/api/playback/${job.id}/stream` : null };
  }
  get(id) {
    const job = this.jobs.get(id);
    if (!job) throw httpError(404, 'Playback preparation not found. Reopen the movie.');
    return job;
  }
  async validateSource(movie) {
    this.library.get(movie.id);
    const { handle, stat: info } = await safeOpen(this.library.root, movie.relativePath);
    await handle.close();
    if (info.size !== movie.size || info.mtime.toISOString() !== movie.modified) throw httpError(409, 'Movie changed. Rescan and reopen it.');
    return safePath(this.library.root, movie.relativePath);
  }
  async open(id) {
    const job = this.get(id);
    if (job.status !== 'ready') throw httpError(409, 'Stereo audio is still preparing.');
    await this.validateSource(job.movie);
    const root = await realpath(this.directory);
    try { return { ...await safeOpen(root, `${id}.mp4`), mime: 'video/mp4' }; }
    catch (error) { job.status = 'error'; job.error = 'Prepared file is missing. Choose stereo audio again.'; throw error; }
  }
  async drain() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      while (this.queue.length && !this.stopped) {
        const job = this.queue.shift();
        try { await this.prepare(job); }
        catch (error) {
          job.status = 'error';
          job.error = error.status ? error.message : 'Audio preparation failed. Try another language or use original audio.';
          console.error(`Audio preparation failed for ${job.movie.title}:`, error.message);
        }
      }
    } finally { this.busy = false; }
  }
  async prepare(job) {
    const source = await this.validateSource(job.movie);
    await mkdir(this.directory, { recursive: true });
    const root = await realpath(this.directory);
    const target = path.join(root, `${job.id}.mp4`), partial = path.join(root, `${job.id}.partial.mp4`);
    try {
      const cached = await safeOpen(root, `${job.id}.mp4`); await cached.handle.close();
      if (cached.stat.size > 0) { job.status = 'ready'; job.percent = 100; return; }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    // Only generated cache files count here. The original library is read-only.
    let used = 0;
    for (const filename of await readdir(root)) {
      if (/^[a-f0-9]{32}\.mp4$/.test(filename)) used += (await stat(path.join(root, filename))).size;
    }
    const required = Math.ceil(job.movie.size + (job.movie.duration || 0) * 24000 + 16 * 1024 ** 2);
    const limit = this.config.audioCacheLimitBytes || 20 * 1024 ** 3;
    if (used + required > limit) throw httpError(507, 'Stereo cache is full. See the README for cache cleanup or a larger AUDIO_CACHE_GB limit.');
    const disk = await statfs(root);
    if (disk.bavail * disk.bsize < required + 512 * 1024 ** 2) throw httpError(507, 'Not enough free laptop storage to prepare stereo audio.');
    job.status = 'preparing';
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(this.config.ffmpegPath, stereoArguments(source, partial, job.movie, job.track, required), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        this.child = child;
        let stderr = '', pending = '', timedOut = false;
        const timeout = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 2 * 60 * 60 * 1000); timeout.unref();
        child.stdout.on('data', chunk => {
          pending += chunk.toString();
          const lines = pending.split('\n'); pending = lines.pop().slice(-1024);
          for (const line of lines) {
            const match = /^out_time_ms=(\d+)/.exec(line);
            if (match && job.movie.duration) job.percent = Math.min(99, Math.round(Number(match[1]) / 1e6 / job.movie.duration * 100));
          }
        });
        child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-4096); });
        child.on('error', error => { clearTimeout(timeout); this.child = null; reject(error); });
        child.on('close', code => {
          clearTimeout(timeout); this.child = null;
          if (code === 0 && !timedOut && !this.stopped) resolve();
          else reject(new Error(timedOut ? 'FFmpeg timed out.' : `FFmpeg exited ${code}: ${stderr}`));
        });
      });
      await this.validateSource(job.movie);
      const output = await this.probe.inspect(partial);
      // Matroska format duration can include subtitles ending after the movie.
      // Compare against the streams we actually copied/converted, not discarded tracks.
      const expectedDuration = Math.max(job.movie.videoDuration || job.movie.duration || 0, job.track.duration || 0);
      if (output.audioTracks?.length !== 1 || output.audioTracks[0].channels !== 2 || output.audioTracks[0].codec !== 'aac' || !output.duration || (expectedDuration && Math.abs(output.duration - expectedDuration) > 3)) {
        throw new Error(`Prepared audio did not pass stereo/duration validation (expected ${expectedDuration}s, got ${output.duration}s).`);
      }
      await rename(partial, target); // Only complete, checked files become streamable.
      job.percent = 100; job.status = 'ready';
    } finally { await unlink(partial).catch(() => {}); }
  }
  close() {
    this.stopped = true; this.queue = [];
    this.child?.kill('SIGKILL');
  }
}
