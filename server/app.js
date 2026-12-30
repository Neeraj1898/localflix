import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { createAuth } from './services/auth.js';
import { apiRoutes } from './routes/api.js';
import { AudioPlayback } from './services/audio-playback.js';
import { CastTokens } from './services/cast-tokens.js';
import { createCastStreamApp } from './routes/cast-stream.js';

export function createApp(config, library, store) {
  const app = express();
  const auth = createAuth(config);
  const playback = new AudioPlayback(config, library);
  const castTokens = new CastTokens(config.dataDirectory);
  app.disable('x-powered-by');
  app.use(helmet({
    strictTransportSecurity: false,
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://www.gstatic.com'], styleSrc: ["'self'", "'unsafe-inline'"],
      frameSrc: ["'self'", 'https://*.google.com', 'https://*.googleusercontent.com', 'https://*.gstatic.com'],
      imgSrc: ["'self'", 'data:'], mediaSrc: ["'self'", 'blob:'], workerSrc: ["'self'", 'blob:'],
      connectSrc: ["'self'", 'https://*.google.com', 'https://*.googleapis.com', 'https://*.googleusercontent.com', 'https://*.gstatic.com', 'wss://*.google.com'],
      upgradeInsecureRequests: null,
    } },
    // Local HTTP LAN access is intentional; COOP needs a trustworthy origin.
    crossOriginOpenerPolicy: false,
  }));
  app.use(auth.guard);
  app.use(express.json({ limit: '8kb' }));
  app.use('/api', apiRoutes(config, library, store, auth, playback, castTokens));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
  if (existsSync(path.join(config.clientDirectory, 'index.html'))) {
    app.use(express.static(config.clientDirectory, { dotfiles: 'deny', index: false }));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(config.clientDirectory, 'index.html')));
  } else {
    app.get('/', (_req, res) => res.type('text').send('Localflix backend is ready. Run npm run build, then restart to serve the app. Development UI: http://localhost:5173'));
  }
  app.use((error, _req, res, _next) => {
    if (res.headersSent) { res.destroy(); return; }
    let status = error.status || (['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES'].includes(error.code) ? 404 : 500);
    if (error instanceof URIError) status = 400;
    if (status >= 500) console.error(error);
    const message = status >= 500 ? 'The server could not complete this request.' : status === 404 ? 'File or movie not found. Try rescanning the library.' : error.message;
    res.status(status).json({ error: message });
  });
  const castStreamApp = createCastStreamApp(config, library, playback, castTokens);
  return { app, playback, castStreamApp, close: () => { auth.close(); playback.close(); } };
}
