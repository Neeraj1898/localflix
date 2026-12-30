import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, rename, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { ffmpegPath, ffprobePath } from '../server/services/media-tools.js';
import { Store } from '../server/database/store.js';
import { Library } from '../server/services/library.js';
import { createApp } from '../server/app.js';
import { stereoFilter, stereoArguments } from '../server/services/audio-playback.js';
import { streamDuration } from '../server/services/probe.js';
const exec = promisify(execFile);

test('Known surround layouts retain the centre channel in both stereo outputs', () => {
  for (const layout of ['5.1', '5.1(side)', '7.1']) {
    const filter = stereoFilter({ layout });
    assert.match(filter, /FL<FL\+FC/); assert.match(filter, /FR<FR\+FC/);
  }
  const args = stereoArguments('/movie.mkv', '/output.mp4', { videoStreamIndex: 0 }, { index: 2, layout: '5.1', language: 'eng' }, 1000);
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy');
  assert.ok(args.includes('0:2')); assert.equal(stereoFilter({ layout: 'stereo' }), null);
  assert.equal(streamDuration({ tags: { DURATION: '01:50:31.208000000' } }), 6631.208);
});

test('Stereo playback preserves centre-only dialogue, track selection, video bytes and seeking', { timeout: 30000 }, async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'localflix-audio-'));
  const media = path.join(root, 'media'); await mkdir(media);
  const source = path.join(media, 'Centre.Test.mkv');
  await exec(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=10:d=2',
    '-f', 'lavfi', '-i', 'aevalsrc=0|0|0.25*sin(2*PI*440*t)|0|0|0:s=48000:d=2:c=5.1',
    '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=2',
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'ultrafast',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata:s:a:0', 'language=hin',
    '-metadata:s:a:1', 'language=eng', '-disposition:a:0', 'default', '-disposition:a:1', '0', source], { timeout: 10000 });
  // Regression: a subtitle can outlast the actual movie by many seconds.
  const initial = path.join(root, 'initial.mkv'), subtitle = path.join(root, 'late.srt');
  await rename(source, initial);
  await writeFile(subtitle, '1\n00:00:10,000 --> 00:00:12,000\nLate caption\n');
  await exec(ffmpegPath, ['-v', 'error', '-y', '-i', initial, '-i', subtitle, '-map', '0', '-map', '1', '-c', 'copy', source]);
  const hash = async file => createHash('sha256').update(await readFile(file)).digest('hex');
  const originalHash = await hash(source);
  const config = { port: 3000, mediaDirectory: media, dataDirectory: path.join(root, 'data'), clientDirectory: path.join(root, 'client'), pin: '', enableProbe: true, ffprobePath, ffmpegPath, mdnsName: 'localflix', audioCacheLimitBytes: 1024 ** 3 };
  const store = new Store(config.dataDirectory), library = new Library(config, store); await library.scan();
  const { app, playback, close } = createApp(config, library, store);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  config.castBaseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { close(); await new Promise(resolve => server.close(resolve)); store.close(); await rm(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const movie = [...library.movies.values()][0];
  assert.equal(movie.audioTracks.length, 2); assert.equal(movie.audioTracks[0].channels, 6);
  assert.ok(movie.duration > movie.videoDuration + 5, 'fixture subtitle must extend beyond video');
  assert.equal(library.publicMovie(movie).playback.recommendStereo, true);
  const request = async index => {
    const response = await fetch(`${base}/movies/${movie.id}/playback`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Localflix-Request': '1' }, body: JSON.stringify({ audioIndex: index }) });
    return { status: response.status, data: await response.json() };
  };
  assert.equal((await request(99)).status, 400); assert.equal((await request('1')).status, 400);
  const first = await request(1); assert.equal(first.status, 202);
  assert.equal((await request(1)).data.id, first.data.id);
  const second = await request(2); assert.notEqual(second.data.id, first.data.id);
  const waitReady = async id => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const job = await (await fetch(`${base}/playback/${id}`)).json();
      if (job.status === 'error') assert.fail(job.error);
      if (job.status === 'ready') return job;
      await delay(50);
    }
    assert.fail('Audio preparation timed out.');
  };
  const [firstReady, secondReady] = await Promise.all([waitReady(first.data.id), waitReady(second.data.id)]);
  const castRequest = await fetch(`${base}/movies/${movie.id}/cast`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Localflix-Request': '1' }, body: JSON.stringify({ mode: 'stereo', playbackId: firstReady.id }) });
  assert.equal(castRequest.status, 200);
  const castUrl = (await castRequest.json()).url;
  assert.equal(new URL(castUrl).pathname, `/api/playback/${firstReady.id}/stream`);
  const castRange = await fetch(castUrl, { headers: { Range: 'bytes=20-27' } });
  assert.equal(castRange.status, 206); assert.equal(castRange.headers.get('content-type'), 'video/mp4');
  assert.equal((await castRange.arrayBuffer()).byteLength, 8);
  const output = path.join(playback.directory, `${firstReady.id}.mp4`);
  const meta = await library.probe.inspect(output);
  assert.equal(meta.audioTracks.length, 1); assert.equal(meta.audioTracks[0].channels, 2); assert.equal(meta.audioTracks[0].codec, 'aac');
  const { stdout: pcm } = await exec(ffmpegPath, ['-v', 'error', '-i', output, '-map', '0:a:0', '-f', 'f32le', '-acodec', 'pcm_f32le', 'pipe:1'], { encoding: 'buffer', maxBuffer: 2 * 1024 ** 2 });
  let left = 0, right = 0, difference = 0, samples = 0;
  for (let offset = 48000; offset + 8 <= pcm.length; offset += 8) {
    const l = pcm.readFloatLE(offset), r = pcm.readFloatLE(offset + 4);
    left += l * l; right += r * r; difference += (l - r) ** 2; samples++;
  }
  assert.ok(Math.sqrt(left / samples) > 0.025, 'centre audio must be audible in the left channel');
  assert.ok(Math.sqrt(right / samples) > 0.025, 'centre audio must be audible in the right channel');
  assert.ok(Math.sqrt(difference / samples) < 0.005, 'centre dialogue must appear equally in both speakers');
  const videoHashes = async file => {
    const { stdout } = await exec(ffprobePath, ['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_data_hash', 'sha256', '-of', 'json', file]);
    return JSON.parse(stdout).packets.map(packet => packet.data_hash);
  };
  assert.deepEqual(await videoHashes(source), await videoHashes(output), 'video packets must be copied unchanged');
  assert.equal(await hash(source), originalHash, 'original must remain unchanged');
  const english = await library.probe.inspect(path.join(playback.directory, `${secondReady.id}.mp4`));
  assert.equal(english.audioTracks[0].language, 'eng');
  const ranged = await fetch(`http://127.0.0.1:${server.address().port}${firstReady.url}`, { headers: { Range: 'bytes=16-31' } });
  assert.equal(ranged.status, 206); assert.equal(ranged.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(Buffer.from(await ranged.arrayBuffer()), (await readFile(output)).subarray(16, 32));
  assert.equal((await request(1)).status, 200);
  const missing = await fetch(`${base}/playback/..%2Fprivate/stream`); assert.equal(missing.status, 404);
  // Simulate app restart: forget in-memory jobs, then discover the checked cache.
  playback.jobs.clear(); const reused = await request(1); await waitReady(reused.data.id);
  assert.equal(reused.data.id, firstReady.id);
  // Prepared cache must not bypass authentication when PIN is enabled later.
  config.pin = '123456';
  assert.equal((await fetch(`${base}/playback/${firstReady.id}`)).status, 401);
  assert.equal((await fetch(`${base}/playback/${firstReady.id}/stream`)).status, 401);
  config.pin = '';
  // A cached MP4 must not bypass source containment after a symlink replacement.
  await rename(source, path.join(root, 'moved.mkv')); await symlink(path.join(root, 'moved.mkv'), source);
  assert.equal((await fetch(`${base}/playback/${firstReady.id}/stream`)).status, 404);
});
