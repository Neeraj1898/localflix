import http from 'node:http';
import https from 'node:https';

function readLocal(port, pathname, useHttps = false) {
  return new Promise(resolve => {
    const transport = useHttps ? https : http;
    const request = transport.get({ hostname: '127.0.0.1', port, path: pathname, timeout: 1500, ...(useHttps ? { rejectUnauthorized: false } : {}) }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        text += chunk;
        if (text.length > 32768) request.destroy();
      });
      response.on('end', () => resolve(response.statusCode === 200 ? text : null));
      response.on('error', () => resolve(null));
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(null));
  });
}

export async function isLocalflixRunning(port, useHttps = false) {
  try {
    const health = JSON.parse(await readLocal(port, '/api/health', useHttps));
    if (health?.status !== 'ok') return false;
    if (health.service === 'localflix') return true;
    // Recognize the earlier Localflix release, whose health check only had status.
    const page = await readLocal(port, '/', useHttps);
    return Boolean(page?.includes('<title>Localflix — Your own little cinema</title>'));
  } catch { return false; }
}
