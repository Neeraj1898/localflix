import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, rename, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import http from 'node:http';
import { Store } from '../server/database/store.js';
import { Library, displayTitle } from '../server/services/library.js';
import { createApp } from '../server/app.js';
import { parseRange } from '../server/utils/range.js';
import { toWebVtt } from '../server/services/subtitles.js';

test('Display titles remove release-quality suffixes without renaming the file', () => {
  assert.equal(displayTitle('My.Movie.2024.1080p.WEB-DL.x264.mkv'), 'My Movie 2024');
  assert.equal(displayTitle('Family_Holiday.mov'), 'Family Holiday');
  assert.equal(displayTitle('2001.A.Space.Odyssey.mp4'), '2001 A Space Odyssey');
});

test('Range parser handles boundaries, suffixes, invalid and multi-range requests', () => {
  assert.deepEqual(parseRange('bytes=0-4', 10), { start: 0, end: 4 });
  assert.deepEqual(parseRange('bytes=3-', 10), { start: 3, end: 9 });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=8-999', 10), { start: 8, end: 9 });
  assert.deepEqual(parseRange('bytes=-50', 10), { start: 0, end: 9 });
  for (const header of ['bytes=10-', 'bytes=5-2', 'bytes=-0', 'bytes=-', 'bytes=foo', 'bytes=999999999999999999999-']) assert.equal(parseRange(header, 10).invalid, true);
  assert.equal(parseRange('bytes=0-', 0).invalid, true);
  assert.equal(parseRange('bytes=0-1,3-4', 10), null);
  assert.equal(parseRange(undefined, 10), null);
});

test('SRT conversion preserves dialogue commas, normalizes CRLF and leaves VTT intact', () => {
  assert.equal(toWebVtt('\uFEFF1\r\n00:00:01,500 --> 00:00:04,200\r\nHello, world!\r\n'), 'WEBVTT\n\n00:00:01.500 --> 00:00:04.200\nHello, world!\n');
  assert.equal(toWebVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi'), 'WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n');
});

test('Real HTTP server: scanning, streaming, progress, assets and isolation', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'localflix-test-'));
  const media = path.join(root, 'media'); await mkdir(media);
  await mkdir(path.join(media, 'Nested'));
  await writeFile(path.join(media, 'Test.Movie.mp4'), Buffer.from('0123456789'));
  await writeFile(path.join(media, 'Test.Movie.srt'), '1\n00:00:00,000 --> 00:00:01,000\nHello, there!\n');
  await writeFile(path.join(media, 'Test.Movie.en.vtt'), 'WEBVTT\n\n00:00.000 --> 00:01.000\nHello');
  await writeFile(path.join(media, 'Test.Movie.jpg'), Buffer.from([255, 216, 255, 217]));
  await writeFile(path.join(media, 'Nested', 'Second.WEBM'), Buffer.from('second'));
  await writeFile(path.join(media, 'empty.avi'), '');
  await writeFile(path.join(media, 'private.txt'), 'must never be exposed');
  await writeFile(path.join(root, 'outside.mp4'), 'outside-secret');
  await symlink(path.join(root, 'outside.mp4'), path.join(media, 'link.mp4'));
  const config = { port: 3000, mediaDirectory: media, dataDirectory: path.join(root, 'data'), clientDirectory: path.join(root, 'client'), pin: '', enableProbe: false, mdnsName: 'localflix', enableMdns: false };
  const store = new Store(config.dataDirectory), library = new Library(config, store);
  await library.scan();
  const { app, close, castStreamApp } = createApp(config, library, store);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  config.castBaseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { close(); await new Promise(resolve => server.close(resolve)); store.close(); await rm(root, { recursive: true, force: true }); });
  const status = await fetch(`${base}/auth/status`);
  const viewer = status.headers.getSetCookie().find(value => value.startsWith('localflix_viewer=')).split(';')[0];
  const request = (url, options = {}) => fetch(`${base}${url}`, { ...options, headers: { Cookie: viewer, 'Content-Type': 'application/json', 'X-Localflix-Request': '1', ...options.headers } });
  let id;

  await t.test('recursive scan allows videos only and never returns filesystem paths', async () => {
    const response = await request('/movies'); const data = await response.json();
    assert.equal(data.movies.length, 3);
    const movie = data.movies.find(movie => movie.filename === 'Test.Movie.mp4'); id = movie.id;
    assert.equal(movie.title, 'Test Movie'); assert.equal(movie.subtitles.length, 2);
    assert.match(id, /^[a-f0-9]{32}$/); assert.equal(movie.relativePath, undefined);
    assert.equal(JSON.stringify(data).includes(root), false);
    assert.equal((await (await request('/movies?q=test.movie')).json()).movies.length, 1);
  });
  await t.test('bounded byte range returns exact bytes and valid 206 headers', async () => {
    const response = await request(`/stream/${id}`, { headers: { Range: 'bytes=2-5' } });
    assert.equal(response.status, 206); assert.equal(response.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(response.headers.get('content-length'), '4'); assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.equal(response.headers.get('content-type'), 'video/mp4'); assert.equal(await response.text(), '2345');
  });
  await t.test('Cast links are short-lived, movie-scoped, and stream byte ranges without browser cookies', async () => {
    const cast = await request(`/movies/${id}/cast`, { method: 'POST', body: JSON.stringify({ mode: 'original' }) });
    assert.equal(cast.status, 200);
    const data = await cast.json(), url = new URL(data.url);
    assert.equal(url.pathname, `/api/stream/${id}`); assert.ok(url.searchParams.get('castToken'));
    const response = await fetch(url, { headers: { Range: 'bytes=1-3' } });
    assert.equal(response.status, 206); assert.equal(response.headers.get('content-range'), 'bytes 1-3/10');
    assert.equal(response.headers.get('access-control-allow-origin'), '*'); assert.equal(await response.text(), '123');
    const wrongMovie = new URL(url); wrongMovie.pathname = '/api/stream/00000000000000000000000000000000';
    assert.equal((await fetch(wrongMovie)).status, 403);
    const expired = new URL(url); expired.searchParams.set('castToken', 'invalid.token');
    assert.equal((await fetch(expired)).status, 401);
    const secret = await readFile(path.join(config.dataDirectory, 'cast-token-secret'));
    assert.equal(secret.length, 32);
    const streamOnlyServer = castStreamApp.listen(0, '127.0.0.1'); await once(streamOnlyServer, 'listening');
    config.castBaseUrl = `http://127.0.0.1:${streamOnlyServer.address().port}`;
    const restrictedCast = await request(`/movies/${id}/cast`, { method: 'POST', body: JSON.stringify({ mode: 'original' }) });
    const restrictedUrl = (await restrictedCast.json()).url;
    assert.equal((await fetch(restrictedUrl, { headers: { Range: 'bytes=0-1' } })).status, 206);
    assert.equal((await fetch(`http://127.0.0.1:${streamOnlyServer.address().port}/api/movies`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${streamOnlyServer.address().port}/api/stream/${id}`)).status, 401);
    await new Promise(resolve => streamOnlyServer.close(resolve));
    config.castBaseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  await t.test('suffix, open ranges, oversized end, HEAD and no-range are correct', async () => {
    for (const [range, value] of [['bytes=-2', '89'], ['bytes=8-', '89'], ['bytes=8-500', '89']]) {
      const response = await request(`/stream/${id}`, { headers: { Range: range } }); assert.equal(response.status, 206); assert.equal(await response.text(), value);
    }
    const head = await request(`/stream/${id}`, { method: 'HEAD', headers: { Range: 'bytes=1-2' } });
    assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), '10'); assert.equal(await head.text(), '');
    const full = await request(`/stream/${id}`); assert.equal(full.status, 200); assert.equal(await full.text(), '0123456789');
  });
  await t.test('two clients independently stream different ranges at the same time', async () => {
    const results = await Promise.all(['bytes=0-3', 'bytes=6-9'].map(async range => {
      const response = await fetch(`${base}/stream/${id}`, { headers: { Range: range } });
      return { status: response.status, bytes: await response.text() };
    }));
    assert.deepEqual(results, [{ status: 206, bytes: '0123' }, { status: 206, bytes: '6789' }]);
  });
  await t.test('unsatisfiable ranges and empty files return 416', async () => {
    const bad = await request(`/stream/${id}`, { headers: { Range: 'bytes=10-20' } });
    assert.equal(bad.status, 416); assert.equal(bad.headers.get('content-range'), 'bytes */10');
    const empty = [...library.movies.values()].find(movie => movie.filename === 'empty.avi');
    assert.equal((await request(`/stream/${empty.id}`, { headers: { Range: 'bytes=0-' } })).status, 416);
    assert.equal((await request(`/stream/${empty.id}`)).headers.get('content-length'), '0');
  });
  await t.test('If-Range match gives 206; mismatched validator gives 200', async () => {
    const head = await request(`/stream/${id}`, { method: 'HEAD' });
    const match = await request(`/stream/${id}`, { headers: { Range: 'bytes=1-2', 'If-Range': head.headers.get('etag') } });
    assert.equal(match.status, 206); await match.arrayBuffer();
    const stale = await request(`/stream/${id}`, { headers: { Range: 'bytes=1-2', 'If-Range': '"old"' } });
    assert.equal(stale.status, 200); assert.equal(await stale.text(), '0123456789');
  });
  await t.test('progress is durable, validated, and isolated per browser', async () => {
    assert.equal((await request(`/progress/${id}`, { method: 'POST', body: JSON.stringify({ position: 65, duration: 120 }) })).status, 200);
    assert.equal((await (await request(`/movies/${id}`)).json()).progress.position, 65);
    const another = await fetch(`${base}/movies/${id}`); assert.equal((await another.json()).progress, null);
    assert.equal((await request(`/progress/${id}`, { method: 'POST', body: JSON.stringify({ position: -1, duration: 120 }) })).status, 400);
    const secondStore = new Store(config.dataDirectory); assert.equal(secondStore.progress(viewer.split('=')[1])[id].position, 65); secondStore.close();
  });
  await t.test('subtitles and posters only expose allowlisted assets', async () => {
    const movie = library.get(id), subtitle = movie.subtitles.find(track => track.language === 'und');
    const response = await request(`/subtitles/${subtitle.id}`); assert.match(response.headers.get('content-type'), /text\/vtt/); assert.match(await response.text(), /00:00:00\.000/);
    assert.equal((await request(`/posters/${movie.poster}`)).status, 200);
    assert.equal((await request(`/posters/${subtitle.id}`)).status, 404);
    assert.equal((await request('/stream/..%2Fprivate.txt')).status, 404);
    assert.equal((await request('/subtitles/..%2F..%2Foutside.mp4')).status, 404);
  });
  await t.test('DNS rebinding and cross-origin form mutations are rejected', async () => {
    // Node's fetch normalizes Host, so use raw HTTP to exercise a hostile Host.
    const hostileStatus = await new Promise((resolve, reject) => {
      http.get(`${base}/movies`, { headers: { Host: 'evil.example' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
    });
    assert.equal(hostileStatus, 403);
    assert.equal((await fetch(`${base}/library/rescan`, { method: 'POST' })).status, 403);
    assert.equal((await request(`/progress/${id}`, { method: 'POST', body: '{broken' })).status, 400);
  });
  await t.test('network info produces a local QR image', async () => {
    const data = await (await request('/network')).json(); assert.match(data.primaryUrl, /^http:\/\//); assert.match(data.qrCode, /^data:image\/png;base64,/);
  });
  await t.test('replaced file and parent-directory symlinks cannot escape media root', async () => {
    const movie = library.get(id);
    await rename(path.join(media, movie.relativePath), path.join(media, 'original.tmp'));
    await symlink(path.join(root, 'outside.mp4'), path.join(media, movie.relativePath));
    assert.equal((await request(`/stream/${id}`)).status, 404);
    const nested = [...library.movies.values()].find(movie => movie.extension === 'webm');
    await rename(path.join(media, 'Nested'), path.join(root, 'moved'));
    await symlink(path.join(root, 'moved'), path.join(media, 'Nested'));
    assert.equal((await request(`/stream/${nested.id}`)).status, 404);
  });
  await t.test('failed scan preserves current index and valid rescan removes missing media', async () => {
    const count = library.movies.size;
    library.config.mediaDirectory = path.join(root, 'missing');
    await assert.rejects(library.scan()); assert.equal(library.movies.size, count);
    library.config.mediaDirectory = media;
    await library.scan(); assert.equal(library.movies.size, 1);
    assert.equal(store.progress(viewer.split('=')[1])[id], undefined);
    assert.equal((await request(`/stream/${id}`)).status, 404);
  });
});

test('Optional PIN protects all media endpoints, supports logout and limits guessing', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'localflix-auth-'));
  const media = path.join(root, 'media'); await mkdir(media); await writeFile(path.join(media, 'a.mp4'), 'test');
  const config = { port: 3000, mediaDirectory: media, dataDirectory: path.join(root, 'data'), clientDirectory: path.join(root, 'client'), pin: '567890', enableProbe: false, mdnsName: 'localflix' };
  const store = new Store(config.dataDirectory), library = new Library(config, store); await library.scan();
  const { app, close } = createApp(config, library, store); const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  config.castBaseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { close(); await new Promise(resolve => server.close(resolve)); store.close(); await rm(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const id = [...library.movies.keys()][0];
  for (const endpoint of ['/movies', `/stream/${id}`, '/subtitles/fake', '/posters/fake', '/network']) assert.equal((await fetch(base + endpoint)).status, 401);
  const post = (endpoint, data, cookie = '') => fetch(base + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Localflix-Request': '1', Cookie: cookie }, body: JSON.stringify(data) });
  assert.equal((await post('/auth/login', { pin: 'bad' })).status, 401);
  const login = await post('/auth/login', { pin: config.pin }); assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().find(value => value.startsWith('localflix_session=')).split(';')[0];
  const stream = await fetch(`${base}/stream/${id}`, { headers: { Cookie: cookie, Range: 'bytes=0-1' } }); assert.equal(stream.status, 206); await stream.arrayBuffer();
  const cast = await post(`/movies/${id}/cast`, { mode: 'original' }, cookie); assert.equal(cast.status, 200);
  const castUrl = (await cast.json()).url;
  const receiverStream = await fetch(castUrl, { headers: { Range: 'bytes=1-2' } });
  assert.equal(receiverStream.status, 206); assert.equal(await receiverStream.text(), 'es');
  assert.equal((await fetch(`${base}/movies/${id}`)).status, 401, 'Cast token must not grant access to library APIs');
  const castToken = new URL(castUrl).searchParams.get('castToken');
  assert.equal((await fetch(`${base}/movies/${id}?castToken=${encodeURIComponent(castToken)}`)).status, 403);
  assert.equal((await post('/auth/logout', {}, cookie)).status, 200);
  assert.equal((await fetch(`${base}/movies`, { headers: { Cookie: cookie } })).status, 401);
  for (let i = 0; i < 10; i++) await post('/auth/login', { pin: 'wrong' });
  assert.equal((await post('/auth/login', { pin: config.pin })).status, 429);
});
