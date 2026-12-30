import express, { Router } from 'express';
import { networkInfo } from '../services/network.js';
import { castStreamMatch } from '../services/cast-tokens.js';
import { streamRoute, streamOpened } from './stream.js';

export function createCastStreamApp(config, library, playback, castTokens) {
  const app = express(), router = Router();
  app.disable('x-powered-by');
  router.use(async (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Type, ETag, Last-Modified' });
    if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).end();
    let hostname;
    try { hostname = new URL(`http://${req.headers.host}`).hostname.replace(/^\[|\]$/g, ''); }
    catch { return res.status(403).end(); }
    if (!['localhost', '127.0.0.1', '::1', `${config.mdnsName}.local`, ...networkInfo(config).addresses].includes(hostname)) return res.status(403).end();
    const grant = await castTokens.verify(req.query.castToken);
    if (!grant) return res.status(401).json({ error: 'This Cast link has expired or is invalid. Start casting again.' });
    if (!castStreamMatch(req, grant)) return res.status(403).json({ error: 'This Cast link only allows its original movie stream.' });
    next();
  });
  router.get('/stream/:id', streamRoute(library));
  router.head('/stream/:id', streamRoute(library));
  router.get('/playback/:id/stream', streamOpened(req => playback.open(req.params.id)));
  router.head('/playback/:id/stream', streamOpened(req => playback.open(req.params.id)));
  app.use('/api', router);
  app.use((_req, res) => res.status(404).end());
  app.use((error, _req, res, _next) => {
    if (res.headersSent) return res.destroy();
    const status = error.status || (['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES'].includes(error.code) ? 404 : 500);
    res.status(status).json({ error: status >= 500 ? 'The Cast stream could not be opened.' : error.message });
  });
  return app;
}
