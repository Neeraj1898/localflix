import path from 'node:path';
import { createHash } from 'node:crypto';
import { readdir, realpath, stat } from 'node:fs/promises';
import { videoTypes, safePath, httpError } from '../utils/files.js';
import { Probe } from './probe.js';

const idFor = value => createHash('sha256').update(value).digest('hex').slice(0, 32);
export const displayTitle = filename => {
  const cleaned = path.basename(filename, path.extname(filename)).replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Keep the full filename searchable; trim common release-quality suffixes
  // only for presentation. This is a filename heuristic, not online metadata.
  return cleaned.split(/\s+(?:2160p|1080p|1080i|720p|480p|WEB-DL|WEBRip|BluRay|BDRip)\b/i)[0].replace(/\s*[-–]\s*$/, '').trim() || cleaned;
};
export class Library {
  constructor(config, store) {
    this.config = config; this.store = store; this.movies = new Map();
    this.assets = new Map(); this.probe = new Probe(config); this.scanning = null;
    this.lastScan = null; this.warnings = [];
  }
  scan() {
    // Concurrent rescan requests share one operation, keeping the old snapshot usable.
    if (this.scanning) return this.scanning;
    this.scanning = this.performScan().finally(() => { this.scanning = null; });
    return this.scanning;
  }
  async performScan() {
    const root = await realpath(this.config.mediaDirectory);
    if (!(await stat(root)).isDirectory()) throw new Error('MEDIA_DIRECTORY must point to a directory.');
    const cached = this.store.cachedMovies();
    const movies = new Map(), assets = new Map(), warnings = [];
    const visit = async (directory, depth = 0) => {
      if (depth > 32) { warnings.push('A folder exceeded the 32-level nesting limit.'); return; }
      let entries;
      try { entries = await readdir(directory, { withFileTypes: true }); }
      catch (error) {
        if (directory === root) throw error;
        warnings.push('A subfolder could not be read. Check its permissions.'); return;
      }
      const files = entries.filter(entry => entry.isFile() && !entry.name.startsWith('.'));
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) { await visit(absolute, depth + 1); continue; }
        const extension = path.extname(entry.name).toLowerCase();
        if (!entry.isFile() || !videoTypes[extension]) continue;
        const relativePath = path.relative(root, absolute);
        try {
          const safe = await safePath(root, relativePath);
          const info = await stat(safe);
          const id = idFor(`${root}\0${relativePath}`);
          const old = cached.get(id);
          const metadata = old?.size === info.size && old?.modified === info.mtime.toISOString() && old?.duration && old?.probeVersion === 3
            ? { duration: old.duration, videoCodec: old.videoCodec, audioCodec: old.audioCodec, width: old.width, height: old.height,
              videoStreamIndex: old.videoStreamIndex, videoDuration: old.videoDuration, audioTracks: old.audioTracks, defaultAudioIndex: old.defaultAudioIndex, probeVersion: old.probeVersion }
            : await this.probe.inspect(safe);
          const stem = path.basename(entry.name, path.extname(entry.name)).toLowerCase();
          const subtitles = [];
          let poster = null;
          for (const sibling of files) {
            const ext = path.extname(sibling.name).toLowerCase();
            const siblingStem = path.basename(sibling.name, path.extname(sibling.name)).toLowerCase();
            const assetPath = path.relative(root, path.join(directory, sibling.name));
            if (['.srt', '.vtt'].includes(ext) && (siblingStem === stem || siblingStem.startsWith(`${stem}.`))) {
              const subtitleId = idFor(`${root}\0${assetPath}`);
              const language = siblingStem.slice(stem.length + 1) || 'und';
              subtitles.push({ id: subtitleId, label: language === 'und' ? 'Subtitles' : language.toUpperCase(), language: /^[a-z]{2,3}$/.test(language) ? language : 'und' });
              assets.set(subtitleId, { relativePath: assetPath, extension: ext, kind: 'subtitle' });
            }
            if (!poster && siblingStem === stem && ['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
              poster = idFor(`${root}\0${assetPath}`);
              assets.set(poster, { relativePath: assetPath, extension: ext, kind: 'poster' });
            }
          }
          movies.set(id, { id, filename: entry.name, title: displayTitle(entry.name), relativePath, extension: extension.slice(1),
            mime: videoTypes[extension], size: info.size, modified: info.mtime.toISOString(), duration: null,
            ...metadata, subtitles, poster });
        } catch { warnings.push(`Could not scan ${entry.name}. Check access and rescan.`); }
      }
    };
    await visit(root);
    this.store.replaceMovies(movies);
    this.root = root; this.movies = movies; this.assets = assets; this.warnings = warnings;
    this.lastScan = new Date().toISOString();
    return this.status();
  }
  status() { return { count: this.movies.size, scanning: Boolean(this.scanning), lastScan: this.lastScan, warnings: this.warnings, metadataAvailable: this.probe.available === true }; }
  get(id) { const movie = this.movies.get(id); if (!movie) throw httpError(404, 'Movie not found. Rescan if the file moved.'); return movie; }
  publicMovie(movie) {
    const { relativePath, ...safe } = movie;
    const defaultAudio = movie.audioTracks?.find(track => track.index === movie.defaultAudioIndex);
    const stereoAvailable = Boolean(this.config.ffmpegPath && ['h264', 'hevc', 'av1', 'mpeg4'].includes(movie.videoCodec) && movie.audioTracks?.length);
    return { ...safe, playback: { mode: 'direct', stereoAvailable,
      recommendStereo: stereoAvailable && (defaultAudio?.channels > 2 || !['aac', 'mp3', 'opus', 'vorbis'].includes(defaultAudio?.codec)),
      compatibility: ['mp4', 'm4v', 'webm'].includes(movie.extension) ? 'browser-dependent' : 'limited' } };
  }
}
