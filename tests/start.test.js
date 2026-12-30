import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { isLocalflixRunning } from '../server/services/running-server.js';

test('Launcher recognizes Localflix without mistaking another service for it', async t => {
  let health = { status: 'ok', service: 'localflix' };
  let page = '<html><title>Another app</title></html>';
  const server = http.createServer((req, res) => {
    res.end(req.url === '/api/health' ? JSON.stringify(health) : page);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  assert.equal(await isLocalflixRunning(port), true);
  health = { status: 'ok' };
  assert.equal(await isLocalflixRunning(port), false);
  page = '<html><title>Localflix — Your own little cinema</title></html>';
  assert.equal(await isLocalflixRunning(port), true);
  health = { status: 'failed', service: 'localflix' };
  assert.equal(await isLocalflixRunning(port), false);
  await new Promise(resolve => server.close(resolve));
  assert.equal(await isLocalflixRunning(port), false);
});
