import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
dotenv.config({ path: path.join(projectRoot, '.env'), quiet: true });
const { ffmpegPath, ffprobePath } = await import('./services/media-tools.js');
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
const pin = process.env.ACCESS_PIN || '';
if (pin && pin.length < 4) throw new Error('ACCESS_PIN must contain at least 4 characters.');
const httpsKeyFile = process.env.HTTPS_KEY_FILE ? path.resolve(projectRoot, process.env.HTTPS_KEY_FILE) : '';
const httpsCertFile = process.env.HTTPS_CERT_FILE ? path.resolve(projectRoot, process.env.HTTPS_CERT_FILE) : '';
if (Boolean(httpsKeyFile) !== Boolean(httpsCertFile)) throw new Error('Set both HTTPS_KEY_FILE and HTTPS_CERT_FILE to enable HTTPS.');
const castStreamPort = Number(process.env.CAST_STREAM_PORT || (port < 65535 ? port + 1 : 3001));
if (!Number.isInteger(castStreamPort) || castStreamPort < 1 || castStreamPort > 65535 || castStreamPort === port) throw new Error('CAST_STREAM_PORT must be a different port between 1 and 65535.');
export const config = {
  port,
  mediaDirectory: path.resolve(projectRoot, process.env.MEDIA_DIRECTORY || 'media'),
  dataDirectory: path.resolve(projectRoot, process.env.DATA_DIRECTORY || 'data'),
  clientDirectory: path.join(projectRoot, 'client/dist'),
  pin,
  enableProbe: process.env.ENABLE_PROBE !== 'false',
  ffprobePath,
  ffmpegPath,
  audioCacheLimitBytes: Math.max(1, Number(process.env.AUDIO_CACHE_GB) || 20) * 1024 ** 3,
  enableMdns: process.env.ENABLE_MDNS === 'true',
  mdnsName: /^[a-z0-9-]{1,63}$/i.test(process.env.MDNS_NAME || '') ? process.env.MDNS_NAME : 'localflix',
  advertiseIp: process.env.ADVERTISE_IP || '',
  httpsKeyFile,
  httpsCertFile,
  httpsEnabled: Boolean(httpsKeyFile && httpsCertFile),
  castStreamPort,
};
