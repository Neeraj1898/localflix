import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile } from 'node:fs/promises';
import path from 'node:path';

const lifetimeSeconds = 12 * 60 * 60;

export class CastTokens {
  constructor(dataDirectory) {
    this.secretPath = path.join(dataDirectory, 'cast-token-secret');
    this.secret = this.loadSecret();
  }

  async loadSecret() {
    await mkdir(path.dirname(this.secretPath), { recursive: true });
    try { return await readFile(this.secretPath); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const secret = randomBytes(32);
      try {
        const file = await open(this.secretPath, 'wx', 0o600);
        try { await file.writeFile(secret); } finally { await file.close(); }
        return secret;
      } catch (createError) {
        if (createError.code !== 'EEXIST') throw createError;
        return readFile(this.secretPath);
      }
    }
  }

  async issue(movieId, mode, playbackId = null) {
    const payload = Buffer.from(JSON.stringify({ movieId, mode, playbackId, exp: Math.floor(Date.now() / 1000) + lifetimeSeconds })).toString('base64url');
    const signature = createHmac('sha256', await this.secret).update(payload).digest('base64url');
    return `${payload}.${signature}`;
  }

  async verify(token) {
    if (typeof token !== 'string' || token.length > 1024) return null;
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra !== undefined) return null;
    const expected = createHmac('sha256', await this.secret).update(payload).digest();
    let supplied;
    try { supplied = Buffer.from(signature, 'base64url'); } catch { return null; }
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
    try {
      const grant = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!/^[a-f0-9]{32}$/.test(grant.movieId) || !Number.isInteger(grant.exp) || grant.exp <= Date.now() / 1000) return null;
      if (grant.mode === 'original' && grant.playbackId === null) return grant;
      if (grant.mode === 'stereo' && /^[a-f0-9]{32}$/.test(grant.playbackId || '')) return grant;
      return null;
    } catch { return null; }
  }
}

export function castStreamMatch(req, grant) {
  const original = /^\/stream\/([a-f0-9]{32})$/.exec(req.path);
  if (original) return grant.mode === 'original' && grant.movieId === original[1];
  const prepared = /^\/playback\/([a-f0-9]{32})\/stream$/.exec(req.path);
  return Boolean(prepared && grant.mode === 'stereo' && grant.playbackId === prepared[1]);
}
