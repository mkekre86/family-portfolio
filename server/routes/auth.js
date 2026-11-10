// LAN mode: PIN login, sessions and lockout (FR-30, NFR-9), plus request origin guards.
import crypto from 'node:crypto';
import os from 'node:os';
import express from 'express';
import { getSettings } from '../db.js';
import { ApiError, audit } from '../http.js';

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;
const COOKIE = 'fpt_session';

function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(pin, salt, 32).toString('hex')}`;
}

function verifyPin(pin, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(pin, salt, 32);
  return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

const isLan = (db) => getSettings(db).lan_mode === '1';

function readCookie(req) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === COOKIE) return v;
  }
  return null;
}

function lanUrls(port) {
  const urls = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${port}`);
  }
  return urls;
}

/**
 * Blocks requests that did not come from this app's own pages. A local server is otherwise
 * reachable from any website the user visits (cross-site requests and DNS rebinding).
 */
export function originGuard(ctx) {
  return (req, res, next) => {
    const hostHeader = req.headers.host ?? '';
    const host = hostHeader.replace(/:\d+$/, '');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host) && !isLan(ctx.db)) {
      return res.status(403).json({ error: { code: 'BAD_HOST', message: 'Unexpected host' } });
    }
    const { origin } = req.headers;
    if (origin && req.method !== 'GET' && req.method !== 'HEAD' && origin.replace(/^https?:\/\//, '') !== hostHeader) {
      return res.status(403).json({ error: { code: 'BAD_ORIGIN', message: 'Cross-site request refused' } });
    }
    return next();
  };
}

export function authRouter(ctx) {
  const router = express.Router();
  const sessions = ctx.sessions;
  const lock = { failures: 0, until: 0 };

  router.get('/status', (req, res) => {
    const enabled = isLan(ctx.db);
    res.json({
      lanMode: enabled,
      authenticated: !enabled || sessions.has(readCookie(req)),
      urls: enabled ? lanUrls(ctx.config.port) : [],
      boundToLan: ctx.boundToLan,
    });
  });

  router.post('/login', (req, res) => {
    if (Date.now() < lock.until) throw new ApiError(429, 'LOCKED', 'Too many wrong attempts. Try again in 5 minutes.');
    const { pin } = req.body ?? {};
    const stored = getSettings(ctx.db).pin_hash;
    if (typeof pin !== 'string' || !stored || !verifyPin(pin, stored)) {
      lock.failures += 1;
      if (lock.failures >= MAX_ATTEMPTS) {
        lock.until = Date.now() + LOCKOUT_MS;
        lock.failures = 0;
      }
      throw new ApiError(400, 'WRONG_PIN', 'Incorrect PIN', { pin: 'Incorrect PIN' });
    }
    lock.failures = 0;
    const token = crypto.randomBytes(32).toString('hex');
    sessions.add(token);
    res.set('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`);
    res.json({ ok: true });
  });

  router.post('/logout', (req, res) => {
    sessions.delete(readCookie(req));
    res.set('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    res.json({ ok: true });
  });

  /** Turning LAN mode on needs a PIN, and takes effect on the next server start. */
  router.put('/lan', (req, res) => {
    const { db } = ctx;
    const { enabled, pin } = req.body ?? {};
    if (enabled) {
      if (typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) {
        throw new ApiError(400, 'VALIDATION', 'PIN must be 4 to 8 digits', { pin: 'Must be 4 to 8 digits' });
      }
      db.prepare("UPDATE setting SET value = ? WHERE key = 'pin_hash'").run(hashPin(pin));
    } else {
      db.prepare("UPDATE setting SET value = '' WHERE key = 'pin_hash'").run();
      sessions.clear();
    }
    db.prepare("UPDATE setting SET value = ? WHERE key = 'lan_mode'").run(enabled ? '1' : '0');
    audit(db, 'setting', null, 'update', { lan_mode: [null, enabled ? '1' : '0'] });
    res.json({ lanMode: Boolean(enabled), restartRequired: Boolean(enabled) !== ctx.boundToLan });
  });

  return router;
}

/** With LAN mode on, every API call except health and login needs a session. */
export function requireSession(ctx) {
  return (req, res, next) => {
    if (!isLan(ctx.db) || req.path === '/health' || req.path.startsWith('/auth/') || req.path === '/setup/status') return next();
    if (ctx.sessions.has(readCookie(req))) return next();
    return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Enter the household PIN' } });
  };
}
