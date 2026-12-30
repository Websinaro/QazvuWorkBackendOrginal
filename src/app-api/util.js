'use strict';
const crypto = require('crypto');

const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
const bad = (res, message, code = 422) => send(res, code, { message });
const fail = (code, message) => Object.assign(new Error(message), { status: code });

const readBody = (req, max) => new Promise((ok, no) => {
  const chunks = []; let n = 0;
  req.on('data', d => {
    n += d.length;
    if (n > max) { no(fail(413, 'Request is too large.')); req.destroy(); } else chunks.push(d);
  });
  req.on('end', () => ok(Buffer.concat(chunks)));
  req.on('error', no);
});

const parseMultipart = (raw, type) => {
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/.exec(type);
  const fields = Object.create(null), files = Object.create(null);
  if (!boundary) return { fields, files };
  const mark = `--${boundary[1] || boundary[2]}`;
  let at = raw.indexOf(mark);
  while (at >= 0) {
    const next = raw.indexOf(mark, at + mark.length);
    if (next < 0) break;
    const part = raw.subarray(at + mark.length + 2, next - 2), split = part.indexOf('\r\n\r\n');
    at = next;
    if (split < 0) continue;
    const head = part.subarray(0, split).toString('utf8'), body = part.subarray(split + 4);
    const name = /\bname="([^"]*)"/.exec(head)?.[1];
    if (!name) continue;
    if (/\bfilename="/.test(head)) files[name] = body; else fields[name] = body.toString('utf8');
  }
  return { fields, files };
};

const imageType = b => b.length > 12 && (
  b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
    : b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
      : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null);

// AES-256-GCM for chat text and completion codes. Rows written before this stay readable.
const cipher = secret => {
  if (!secret || secret.length < 32) throw new Error('DATA_ENCRYPTION_KEY must be at least 32 characters');
  const key = crypto.createHash('sha256').update(secret).digest();
  return {
    seal: text => {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return `enc1:${Buffer.concat([iv, c.getAuthTag(), data]).toString('base64')}`;
    },
    open: value => {
      if (!value?.startsWith('enc1:')) return value;
      const b = Buffer.from(value.slice(5), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
  };
};

// Per instance. Use a shared store if you run more than one server.
const limiter = () => {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.until < now) hits.delete(k); }, 60000).unref();
  return (key, max, windowMs) => {
    let v = hits.get(key);
    if (!v || v.until < Date.now()) hits.set(key, v = { n: 0, until: Date.now() + windowMs });
    return ++v.n > max;
  };
};

const text = (v, max = 500) => typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null;
const phone10 = v => String(v || '').replace(/\D/g, '').slice(-10);

module.exports = { send, bad, fail, readBody, parseMultipart, imageType, cipher, limiter, text, phone10 };
