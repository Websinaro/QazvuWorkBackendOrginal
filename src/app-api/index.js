'use strict';
// The mobile app's API (root paths, no /api prefix) and its /ws socket.
const { send, bad, fail, readBody, cipher, limiter } = require('./util');

module.exports = deps => {
  const { prisma, messaging, passwords, tokens } = deps;
  const crypt = cipher(deps.encryptionKey);
  const store = require('./store')({ prisma, crypt });
  const push = require('./push')({ prisma, messaging });
  const rt = require('./realtime')({ verify: tokens.verify, send, push, store: store.realtime });
  const limited = limiter();

  const body = async req => {
    const raw = await readBody(req, 64 * 1024);
    if (!raw.length) return {};
    try {
      const v = JSON.parse(raw.toString('utf8'));
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch { /* below */ }
    throw fail(400, 'Invalid request body.');
  };

  const shared = { prisma, crypt, store, push, notify: rt.notify, forgetLocation: rt.forgetLocation, body, passwords, tokens, limited, services: deps.services, images: deps.images === undefined ? require('./cloudinary')() : deps.images, terms: require('./content').TERMS };
  const account = require('./account')(shared);
  const payments = require('./payments')(shared);
  const open = [...account.open, ...payments.open];
  const routes = [
    ...account.routes, ...require('./orders')(shared), ...payments.routes,
    ['GET', '/connections', rt.connections],
    ['GET', /^\/connections\/([\w-]+)\/messages$/, rt.history],
    ['GET', /^\/orders\/([\w-]+)\/location$/, rt.location],
    ['GET', '/calls/config', rt.callConfig],
    ['GET', '/calls/history', async (req, res, u) => send(res, 200, { items: await store.callHistory(u.id) })],
  ];
  const match = (list, method, path) => {
    for (const [m, pattern, handler] of list) {
      if (m !== method) continue;
      if (typeof pattern === 'string') { if (pattern === path) return { handler, params: [] }; continue; }
      const found = pattern.exec(path);
      if (found) return { handler, params: found.slice(1) };
    }
    return null;
  };

  /** Express middleware. Anything it does not own goes to the existing routes. */
  const handle = async (req, res, next) => {
    const url = new URL(req.url, 'http://local');
    // Existing /api routes and /health are untouched. /auth/login and /auth/refresh reuse them.
    const pub = match(open, req.method, url.pathname), priv = !pub && match(routes, req.method, url.pathname);
    if (!pub && !priv) return next();
    try {
      req.ip ||= req.socket.remoteAddress;
      if (limited(`app:${req.ip}`, 1500, 900000)) return bad(res, 'Too many requests. Please try again later.', 429);
      if (pub) return await pub.handler(req, res, url, pub.params);
      const claims = tokens.verify(/^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1] || '');
      const user = claims && await store.activeUser(claims.sub); // role and suspension come from the database
      if (!user) return bad(res, 'Sign in again.', 401);
      await priv.handler(req, res, user, priv.params);
    } catch (e) {
      // Never log bodies, tokens or message text.
      if (!e.status) console.error('App API error:', req.method, url.pathname, e.code || e.name);
      if (!res.headersSent) bad(res, e.status ? e.message : 'Server error', e.status || 500);
    }
  };

  return { handle, upgrade: rt.upgrade };
};
