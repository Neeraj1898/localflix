import { Router } from 'express';
import QRCode from 'qrcode';
import { safeOpen, httpError } from '../utils/files.js';
import { toWebVtt } from '../services/subtitles.js';
import { networkInfo } from '../services/network.js';
import { streamRoute, streamOpened } from './stream.js';
import { castStreamMatch } from '../services/cast-tokens.js';

export function apiRoutes(config, library, store, auth, playback, castTokens) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.get('/health', (_req, res) => res.json({ status: 'ok', service: 'localflix' }));
  router.get('/auth/status', (req, res) => res.json({ required: Boolean(config.pin), authenticated: req.authenticated }));
  router.post('/auth/login', auth.login);
  router.post('/auth/logout', auth.logout);
  router.use(async (req, res, next) => {
    if (!req.query.castToken) return next();
    if (!['GET', 'HEAD'].includes(req.method)) return res.status(403).json({ error: 'Cast links only allow media reads.' });
    const grant = await castTokens.verify(req.query.castToken);
    if (!grant) return res.status(401).json({ error: 'This Cast link has expired or is invalid. Start casting again.' });
    if (!castStreamMatch(req, grant)) return res.status(403).json({ error: 'This Cast link only allows its original movie stream.' });
    req.castGrant = grant;
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Type, ETag, Last-Modified' });
    next();
  });
  router.use((req, res, next) => req.castGrant ? next() : auth.required(req, res, next));
  router.get('/movies', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.toLowerCase().slice(0, 200) : '';
    const progress = store.progress(req.viewer);
    const movies = [...library.movies.values()].filter(movie => `${movie.title} ${movie.filename}`.toLowerCase().includes(query))
      .map(movie => ({ ...library.publicMovie(movie), progress: progress[movie.id] || null }));
    res.json({ movies, library: library.status() });
  });
  router.get('/movies/:id', (req, res) => {
    const movie = library.get(req.params.id);
    res.json({ ...library.publicMovie(movie), progress: store.progress(req.viewer)[movie.id] || null });
  });
  router.post('/movies/:id/cast', async (req, res) => {
    const movie = library.get(req.params.id);
    let mode = 'original', playbackId = null, mediaPath = `/api/stream/${movie.id}`, contentType = movie.mime;
    if (req.body?.mode === 'stereo') {
      mode = 'stereo'; playbackId = req.body.playbackId;
      if (typeof playbackId !== 'string' || !/^[a-f0-9]{32}$/.test(playbackId)) throw httpError(400, 'Choose a ready stereo playback.');
      const job = playback.get(playbackId);
      if (job.movie.id !== movie.id) throw httpError(404, 'Prepared playback does not belong to this movie.');
      if (job.status !== 'ready') throw httpError(409, 'Stereo preparation is not ready yet.');
      mediaPath = `/api/playback/${playbackId}/stream`; contentType = 'video/mp4';
    } else if (req.body?.mode !== undefined && req.body.mode !== 'original') {
      throw httpError(400, 'Choose original or stereo playback.');
    }
    const info = networkInfo(config);
    if (!info.addresses.length) throw httpError(503, 'Connect the laptop to Wi-Fi before casting.');
    const token = await castTokens.issue(movie.id, mode, playbackId);
    // A TLS certificate installed on the phone is not automatically trusted by
    // a Cast receiver. Serve only these signed media URLs on the private HTTP port.
    const baseUrl = config.castBaseUrl || (config.httpsEnabled ? `http://${info.addresses[0]}:${config.castStreamPort}` : info.primaryUrl);
    const url = new URL(mediaPath, baseUrl);
    url.searchParams.set('castToken', token);
    res.json({ url: url.toString(), contentType, title: movie.title, duration: movie.duration || 0 });
  });
  router.get('/stream/:id', streamRoute(library));
  router.post('/movies/:id/playback', (req, res) => {
    const job = playback.request(req.params.id, req.body?.audioIndex);
    res.status(job.status === 'ready' ? 200 : 202).json(job);
  });
  router.get('/playback/:id', (req, res) => res.json(playback.publicJob(playback.get(req.params.id))));
  router.get('/playback/:id/stream', streamOpened(req => playback.open(req.params.id)));
  router.post('/progress/:id', (req, res) => {
    library.get(req.params.id);
    const { position, duration } = req.body || {};
    if (typeof position !== 'number' || typeof duration !== 'number' || !Number.isFinite(position) || !Number.isFinite(duration) || position < 0 || duration <= 0 || position > duration + 1 || duration > 31536000) {
      throw httpError(400, 'Provide a valid position and duration in seconds.');
    }
    store.saveProgress(req.viewer, req.params.id, Math.min(position, duration), duration);
    res.json({ ok: true });
  });
  let lastRescan = 0;
  router.post('/library/rescan', async (_req, res) => {
    if (!library.scanning && Date.now() - lastRescan < 5000) throw httpError(429, 'Wait a few seconds before scanning again.');
    lastRescan = Date.now();
    try { await library.scan(); } catch (error) { console.error('Rescan failed:', error.message); throw httpError(503, 'Could not read the movie folder. Check MEDIA_DIRECTORY and folder permissions.'); }
    res.json(library.status());
  });
  router.get('/subtitles/:id', async (req, res) => {
    const asset = library.assets.get(req.params.id);
    if (!asset || asset.kind !== 'subtitle') throw httpError(404, 'Subtitles not found.');
    const { handle, stat } = await safeOpen(library.root, asset.relativePath);
    try {
      if (stat.size > 5 * 1024 * 1024) throw httpError(413, 'Subtitle file exceeds 5 MB.');
      res.type('text/vtt').send(toWebVtt(await handle.readFile('utf8')));
    } finally { await handle.close(); }
  });
  router.get('/posters/:id', async (req, res) => {
    const asset = library.assets.get(req.params.id);
    if (!asset || asset.kind !== 'poster') throw httpError(404, 'Poster not found.');
    const { handle, stat } = await safeOpen(library.root, asset.relativePath);
    try {
      if (stat.size > 10 * 1024 * 1024) throw httpError(413, 'Poster exceeds 10 MB.');
      const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
      res.type(types[asset.extension]).send(await handle.readFile());
    } finally { await handle.close(); }
  });
  router.get('/network', async (_req, res) => {
    const info = networkInfo(config);
    res.json({ ...info, pinEnabled: Boolean(config.pin), qrCode: await QRCode.toDataURL(info.primaryUrl, { width: 256, margin: 2, color: { dark: '#111112', light: '#ffffff' } }) });
  });
  return router;
}
