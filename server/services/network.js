import os from 'node:os';
import net from 'node:net';
import QRCode from 'qrcode';
import { Bonjour } from 'bonjour-service';

export function networkInfo(config) {
  const scheme = config.httpsEnabled ? 'https' : 'http';
  const addresses = [...new Set(Object.values(os.networkInterfaces()).flat().filter(item => item && item.family === 'IPv4' && !item.internal).map(item => item.address))];
  if (config.advertiseIp && net.isIP(config.advertiseIp) === 4 && addresses.includes(config.advertiseIp)) {
    addresses.splice(addresses.indexOf(config.advertiseIp), 1); addresses.unshift(config.advertiseIp);
  }
  const urls = addresses.map(address => `${scheme}://${address}:${config.port}`);
  return { addresses, urls, localUrl: `${scheme}://localhost:${config.port}`, primaryUrl: urls[0] || `${scheme}://localhost:${config.port}`,
    hostname: os.hostname(), mdnsUrl: config.enableMdns ? `${scheme}://${config.mdnsName}.local:${config.port}` : null };
}
export async function announce(config) {
  const info = networkInfo(config);
  console.log(`\nLocal Media Server Running\n\nComputer:\n${info.localUrl}\n\nOther devices (same Wi-Fi):\n${info.urls.join('\n') || 'No LAN IPv4 found. Connect Wi-Fi and restart.'}\n`);
  if (config.httpsEnabled) console.log(`Cast media stream port: ${config.castStreamPort} (HTTP media only)\n`);
  console.log(await QRCode.toString(info.primaryUrl, { type: 'terminal', small: true }));
  if (!config.enableMdns) return null;
  try {
    const bonjour = new Bonjour({}, error => console.warn('Bonjour unavailable; use the IP address:', error.message));
    const service = bonjour.publish({ name: 'Localflix', type: 'http', port: config.port, host: `${config.mdnsName}.local` });
    service.on('error', error => console.warn('Bonjour:', error.message));
    console.log(`Optional Bonjour address: ${info.mdnsUrl} (device/network support varies)`);
    return bonjour;
  } catch (error) { console.warn('Bonjour unavailable. IP access still works:', error.message); return null; }
}
