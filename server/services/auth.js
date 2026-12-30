import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { networkInfo } from './network.js';

const digest = value => createHash('sha256').update(value).digest();
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(value => value.trim().split('=')).filter(pair => pair.length === 2));
}
const cookieOptions = { httpOnly: true, sameSite: 'strict', path: '/' };

export function createAuth(config) {
  const sessions = new Map(), attempts = new Map();
  const prune = () => {
    const now = Date.now();
    for (const [key, value] of sessions) if (value <= now) sessions.delete(key);
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
  };
  const timer = setInterval(prune, 60000); timer.unref();
  function guard(req, res, next) {
    // Host allowlisting also prevents browser DNS rebinding to a hostile domain.
    let hostname;
    try { hostname = new URL(`http://${req.headers.host}`).hostname.replace(/^\[|\]$/g, ''); } catch { return res.status(403).json({ error: 'Invalid host.' }); }
    const allowed = new Set(['localhost', '127.0.0.1', '::1', `${config.mdnsName}.local`, ...networkInfo(config).addresses]);
    if (!allowed.has(hostname)) return res.status(403).json({ error: 'Use the server’s local IP address or localhost.' });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Localflix-Request') !== '1') {
      return res.status(403).json({ error: 'Missing request protection header.' });
    }
    const jar = cookies(req);
    req.authenticated = !config.pin || (sessions.get(jar.localflix_session) || 0) > Date.now();
    req.viewer = /^[a-f0-9]{32}$/.test(jar.localflix_viewer || '') ? jar.localflix_viewer : randomBytes(16).toString('hex');
    if (req.viewer !== jar.localflix_viewer) res.cookie('localflix_viewer', req.viewer, { ...cookieOptions, maxAge: 365 * 86400000 });
    next();
  }
  function required(req, res, next) {
    if (!req.authenticated) return res.status(401).json({ error: 'Unlock your library to continue.' });
    next();
  }
  function login(req, res) {
    prune();
    const key = req.socket.remoteAddress;
    const attempt = attempts.get(key) || { count: 0, until: Date.now() + 15 * 60000 };
    if (attempt.count >= 10) { res.set('Retry-After', String(Math.ceil((attempt.until - Date.now()) / 1000))); return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' }); }
    if (config.pin && (typeof req.body?.pin !== 'string' || !timingSafeEqual(digest(req.body.pin), digest(config.pin)))) {
      attempt.count++; attempts.set(key, attempt);
      if (attempts.size > 4096) attempts.delete(attempts.keys().next().value);
      return res.status(401).json({ error: 'That PIN or password is incorrect.' });
    }
    attempts.delete(key);
    const token = randomBytes(32).toString('hex');
    if (sessions.size >= 4096) sessions.delete(sessions.keys().next().value);
    sessions.set(token, Date.now() + 7 * 86400000);
    res.cookie('localflix_session', token, { ...cookieOptions, maxAge: 7 * 86400000 });
    res.json({ authenticated: true });
  }
  function logout(req, res) {
    sessions.delete(cookies(req).localflix_session);
    res.clearCookie('localflix_session', cookieOptions); res.json({ ok: true });
  }
  return { guard, required, login, logout, close: () => clearInterval(timer) };
}
