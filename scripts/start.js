import { config } from '../server/config.js';
import { isLocalflixRunning } from '../server/services/running-server.js';
import { networkInfo } from '../server/services/network.js';

if (await isLocalflixRunning(config.port, config.httpsEnabled)) {
  const info = networkInfo(config);
  console.log(`\nLocalflix is already running on port ${config.port}.\n`);
  console.log(`This laptop: ${info.localUrl}\nOther devices on the same Wi-Fi:\n${info.urls.join('\n') || 'Connect the laptop to Wi-Fi to obtain its local address.'}\n`);
  console.log('Open the same address on both devices. Each can play a different movie independently.');
  console.log('You can close this new terminal; the existing server will keep running.');
  console.log('To apply configuration changes, stop the existing server in its original terminal first.');
} else {
  console.log('Keep this window open while watching. Press Control+C to stop.');
  await import('../server/server.js');
}
