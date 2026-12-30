import { config } from './config.js';
import { Store } from './database/store.js';
import { Library } from './services/library.js';
import { createApp } from './app.js';
import { announce } from './services/network.js';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';

let store;
try {
  store = new Store(config.dataDirectory);
  const library = new Library(config, store);
  await library.scan();
  const { app, close, castStreamApp } = createApp(config, library, store);
  let server, startupFailed = false;
  const castStreamServer = config.httpsEnabled ? castStreamApp.listen(config.castStreamPort, '0.0.0.0') : null;
  const startupError = (error, label) => {
    if (startupFailed) return;
    startupFailed = true;
    console.error(error.code === 'EADDRINUSE' ? `${label} is busy. Check PORT and CAST_STREAM_PORT in .env.` : error.message);
    close(); store.close(); process.exitCode = 1;
    server?.close(); server?.closeAllConnections();
    castStreamServer?.close(); castStreamServer?.closeAllConnections();
  };
  castStreamServer?.on('error', error => startupError(error, `Cast media port ${config.castStreamPort}`));
  server = config.httpsEnabled
    ? createHttpsServer({ key: readFileSync(config.httpsKeyFile), cert: readFileSync(config.httpsCertFile) }, app).listen(config.port, '0.0.0.0')
    : app.listen(config.port, '0.0.0.0');
  let bonjour;
  server.on('error', error => startupError(error, `Port ${config.port}`));
  server.on('listening', async () => {
    if (startupFailed) return;
    console.log(`Scanned ${library.movies.size} video(s). ${config.pin ? 'PIN access enabled.' : 'PIN access disabled (trusted home LAN only).'}`);
    bonjour = await announce(config);
  });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return; stopping = true;
    bonjour?.unpublishAll(); bonjour?.destroy(); close();
    castStreamServer?.close(); castStreamServer?.closeAllConnections();
    server.close(() => { store.close(); process.exit(0); });
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
} catch (error) {
  console.error(`Localflix could not start: ${error.message}\nCheck MEDIA_DIRECTORY, DATA_DIRECTORY, and their permissions in .env. Run npm run setup first.`);
  store?.close(); process.exitCode = 1;
}
