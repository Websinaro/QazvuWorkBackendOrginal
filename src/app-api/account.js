'use strict';
// Sign up, profile, addresses, tickets, worker details, photos and reviews.
const crypto = require('crypto');
const { send, bad, text, phone10, readBody, parseMultipart, imageType } = require('./util');

const MAX_PHOTO = 5 * 1024 * 1024, MAX_PHOTOS = 12;
const validEmail = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validPassword = p => typeof p === 'string' && p.length >= 8 && p.length <= 128;
const shortName = name => { const [first = 'Customer', ...rest] = String(name).trim().split(/\s+/); return rest.length ? `${first} ${rest.at(-1)[0].toUpperCase()}.` : first; };

module.exports = ({ prisma, store, push, notify, body, passwords, tokens, limited, services, terms, images }) => {
  const savePhoto = async (userId, kind, data, mime, description) => {
    const stored = images ? await images.upload(data, mime) : { data };
    return prisma.workPhoto.create({ data: { userId, kind, mime, description, ...stored } });
  };
  const photoUrl = p => p.url || `/media/${p.id}`;
  const revokeAll = userId => prisma.refreshToken.deleteMany({ where: { userId } });
  const issue = async u => ({ accessToken: tokens.access(u), refreshToken: await tokens.refresh(u.id) });

  const signup = async (req, res) => {
    if (limited(`signup:${req.ip}`, 10, 3600000)) return bad(res, 'Too many registration attempts. Try again later.', 429);
    const type = req.headers['content-type'] || '';
    let b, photo;
    if (type.startsWith('multipart/form-data')) {
      const parsed = parseMultipart(await readBody(req, MAX_PHOTO + 100000), type);
      b = parsed.fields; photo = parsed.files.photo;
    } else b = await body(req);
    const name = text(b.name, 60), email = String(b.email || '').trim().toLowerCase(), phone = b.phone ? phone10(b.phone) : null;
    if (!name || !validEmail(email) || !validPassword(b.password)) return bad(res, 'Enter a name, a valid email and a password of 8 to 128 characters.');
    if (String(b.acceptedTerms) !== 'true') return bad(res, 'Terms must be accepted.');
    if (phone && phone.length !== 10) return bad(res, 'Enter a valid phone number.');
    const mime = photo && imageType(photo);
    if (photo && (!mime || photo.length > MAX_PHOTO)) return bad(res, 'Photo must be a JPEG, PNG or WebP image up to 5 MB.');
    if (await prisma.user.findFirst({ where: { OR: [{ email }, ...(phone ? [{ phone }] : [])] } })) return bad(res, 'An account with these details already exists.', 409);
    const user = await prisma.user.create({ data: { name, email, phone, password: await passwords.hash(b.password) } });
    // A failed photo upload must not lose the new account.
    if (photo) await savePhoto(user.id, 'avatar', photo, mime, '').catch(e => console.error(e.message));
    if (b.role === 'professional') {
      // Workers stay customers until an admin approves the application.
      let trade = '', area = {};
      try { trade = String(JSON.parse(b.categories)[0] || ''); } catch { /* none */ }
      try { area = JSON.parse(b.serviceArea) || {}; } catch { /* none */ }
      await prisma.professionalApplication.create({ data: { userId: user.id, trade: text(trade, 60) || 'General', experience: 0,
        description: text([b.address1, b.address2, b.pincode].filter(Boolean).join(', '), 500) } });
      await prisma.user.update({ where: { id: user.id }, data: {
        serviceRadiusKm: Number.isFinite(+area.radiusKm) && +area.radiusKm > 0 ? Math.min(Math.round(+area.radiusKm), 100) : null,
        latitude: Number.isFinite(area.lat) ? area.lat : null, longitude: Number.isFinite(area.lng) ? area.lng : null } });
    }
    send(res, 201, await issue(user));
  };

  const profileOf = async u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone || '',
    role: u.role === 'Professional' ? 'professional' : 'customer',
    ...(u.role === 'Professional' ? { trade: u.trade, available: u.available, rating: u.rating, jobsDone: u.jobsDone,
      serviceRadiusKm: u.serviceRadiusKm, reviewCount: await prisma.review.count({ where: { professionalId: u.id } }) } : {}) });

  // Changing sign-in details needs the current password.
  const confirmed = async (res, u, password) => {
    if (limited(`password:${u.id}`, 5, 900000)) { bad(res, 'Too many attempts. Try again later.', 429); return false; }
    if (typeof password === 'string' && password.length <= 128 && await passwords.verify(password, u.password)) return true;
    bad(res, 'Current password is incorrect.', 403); return false;
  };
  const patchProfile = async (req, res, u) => {
    const b = await body(req), data = {};
    if (b.name !== undefined) { data.name = text(b.name, 60); if (!data.name) return bad(res, 'Enter a valid name.'); }
    if (b.available !== undefined) { if (u.role !== 'Professional') return bad(res, 'Not allowed', 403); data.available = b.available === true; }
    send(res, 200, await profileOf(await prisma.user.update({ where: { id: u.id }, data })));
  };
  const changeUnique = (field, clean, valid, label) => async (req, res, u) => {
    const b = await body(req), value = clean(b[field]);
    if (!(await confirmed(res, u, b.password))) return;
    if (!valid(value)) return bad(res, `Enter a valid ${label}.`);
    const other = await prisma.user.findFirst({ where: { [field]: value } });
    if (other && other.id !== u.id) return bad(res, `That ${label} is already in use.`, 409);
    send(res, 200, await profileOf(await prisma.user.update({ where: { id: u.id }, data: { [field]: value } })));
  };
  const changePassword = async (req, res, u) => {
    const b = await body(req);
    if (!(await confirmed(res, u, b.currentPassword))) return;
    if (!validPassword(b.newPassword)) return bad(res, 'Use 8 to 128 characters.');
    await prisma.user.update({ where: { id: u.id }, data: { password: await passwords.hash(b.newPassword) } });
    await revokeAll(u.id); // every session must sign in again
    send(res, 200, {});
  };

  // ---- addresses ----
  const address = a => ({ id: a.id, label: a.label, line1: a.line1, city: a.city, pincode: a.pincode, isDefault: a.isDefault });
  const addressBody = b => {
    const o = { label: text(b.label, 30), line1: text(b.line1, 200), city: text(b.city, 60), pincode: /^\d{6}$/.test(b.pincode) ? b.pincode : null };
    return Object.values(o).every(Boolean) ? o : null;
  };
  const addresses = async (req, res, u) => send(res, 200, { items: (await prisma.address.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } })).map(address) });
  const addAddress = async (req, res, u) => {
    const o = addressBody(await body(req)); if (!o) return bad(res, 'Fill in all address fields.');
    const count = await prisma.address.count({ where: { userId: u.id } });
    if (count >= 10) return bad(res, 'You can save up to 10 addresses.');
    send(res, 201, address(await prisma.address.create({ data: { ...o, userId: u.id, isDefault: count === 0 } })));
  };
  const editAddress = async (req, res, u, [id]) => {
    const b = await body(req), o = addressBody(b);
    if (!(await prisma.address.findFirst({ where: { id, userId: u.id } }))) return bad(res, 'Not found', 404);
    if (!o) return bad(res, 'Fill in all address fields.');
    if (b.isDefault === true) await prisma.address.updateMany({ where: { userId: u.id }, data: { isDefault: false } });
    send(res, 200, address(await prisma.address.update({ where: { id }, data: { ...o, ...(b.isDefault === true ? { isDefault: true } : {}) } })));
  };
  const removeAddress = async (req, res, u, [id]) => {
    const a = await prisma.address.findFirst({ where: { id, userId: u.id } });
    if (!a) return bad(res, 'Not found', 404);
    await prisma.address.delete({ where: { id } });
    const next = a.isDefault && await prisma.address.findFirst({ where: { userId: u.id } });
    if (next) await prisma.address.update({ where: { id: next.id }, data: { isDefault: true } });
    send(res, 200, {});
  };

  // ---- support tickets ----
  const ticket = async (t, u) => ({ id: t.id, subject: t.subject, status: t.status.toLowerCase(), createdAt: t.createdAt,
    messages: (await prisma.ticketMessage.findMany({ where: { ticketId: t.id }, orderBy: { createdAt: 'asc' } }))
      .map(m => ({ from: m.senderId === u.id ? 'user' : 'support', text: m.message, at: m.createdAt })) });
  const tickets = async (req, res, u) => send(res, 200, { items: (await prisma.supportTicket.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' } }))
    .map(t => ({ id: t.id, subject: t.subject, status: t.status.toLowerCase(), createdAt: t.createdAt })) });
  const newTicket = async (req, res, u) => {
    const b = await body(req), subject = text(b.subject, 120), message = text(b.message, 2000);
    if (!subject || !message) return bad(res, 'Enter a subject and a message.');
    if (limited(`ticket:${u.id}`, 10, 3600000)) return bad(res, 'Too many tickets. Try again later.', 429);
    const t = await prisma.supportTicket.create({ data: { userId: u.id, subject } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, senderId: u.id, message } });
    send(res, 201, { id: t.id });
  };
  const getTicket = async (req, res, u, [id]) => {
    const t = await prisma.supportTicket.findFirst({ where: { id, userId: u.id } });
    t ? send(res, 200, await ticket(t, u)) : bad(res, 'Not found', 404);
  };
  const replyTicket = async (req, res, u, [id]) => {
    const t = await prisma.supportTicket.findFirst({ where: { id, userId: u.id } });
    if (!t) return bad(res, 'Not found', 404);
    if (['closed', 'resolved'].includes(t.status.toLowerCase())) return bad(res, 'This ticket is closed.', 409);
    const message = text((await body(req)).text, 2000); if (!message) return bad(res, 'Write a message.');
    await prisma.ticketMessage.create({ data: { ticketId: id, senderId: u.id, message } });
    send(res, 200, await ticket(t, u));
  };

  // ---- worker details, photos, reviews ----
  const photosOf = async userId => (await prisma.workPhoto.findMany({ where: { userId, kind: 'work' }, orderBy: { createdAt: 'asc' }, select: { id: true, url: true, description: true } }))
    .map(p => ({ id: p.id, url: photoUrl(p), description: p.description }));
  const details = async u => {
    const p = await prisma.workerProfile.findUnique({ where: { userId: u.id } });
    const reviews = await prisma.review.findMany({ where: { professionalId: u.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    return { about: p?.about || '', price: p?.visitPrice ?? null, languages: p?.languages || [], experience: p?.experience || [],
      photos: await photosOf(u.id), rating: u.rating, reviewCount: await prisma.review.count({ where: { professionalId: u.id } }),
      reviews: await Promise.all(reviews.map(async r => ({
        name: shortName((await prisma.user.findUnique({ where: { id: r.customerId } }))?.name || 'Customer'), rating: r.rating, comment: r.comment || '',
        service: (await prisma.booking.findUnique({ where: { id: r.bookingId } }))?.serviceName, at: r.createdAt }))) };
  };
  const pro = fn => (req, res, u, p) => u.role === 'Professional' ? fn(req, res, u, p) : bad(res, 'Only workers can do this.', 403);
  const readExperience = list => {
    if (!Array.isArray(list) || list.length > 20) return null;
    const now = new Date().getFullYear(), year = y => Number.isInteger(y) && y >= 1950 && y <= now;
    const out = list.map(e => {
      const title = text(e?.title, 60), place = e?.place || '', description = e?.description || '', toYear = e?.toYear ?? null;
      if (!title || typeof place !== 'string' || place.length > 80 || typeof description !== 'string' || description.length > 300) return null;
      if (!year(e.fromYear) || (toYear !== null && !(year(toYear) && toYear >= e.fromYear))) return null;
      return { title, place: place.trim(), fromYear: e.fromYear, toYear, description: description.trim() };
    });
    return out.every(Boolean) ? out : null;
  };
  const saveDetails = pro(async (req, res, u) => {
    const b = await body(req), about = b.about ?? '', price = b.price ?? null;
    if (typeof about !== 'string' || about.length > 1000) return bad(res, 'Keep "About me" under 1000 characters.');
    if (price !== null && !(Number.isInteger(price) && price >= 1 && price <= 99999)) return bad(res, 'Enter a price between 1 and 99999.');
    const languages = Array.isArray(b.languages) && b.languages.length <= 8 ? b.languages.map(l => text(l, 30)) : null;
    if (!languages || !languages.every(Boolean)) return bad(res, 'Add up to 8 languages of 30 characters each.');
    const experience = readExperience(b.experience);
    if (!experience) return bad(res, 'Check the experience entries.');
    const data = { about: about.trim(), languages: [...new Set(languages)], experience, ...(price === null ? {} : { visitPrice: price }) };
    await prisma.workerProfile.upsert({ where: { userId: u.id }, update: data, create: { userId: u.id, ...data } });
    send(res, 200, await details(u));
  });
  const addPhoto = pro(async (req, res, u) => {
    const type = req.headers['content-type'] || '';
    if (!type.startsWith('multipart/form-data')) return bad(res, 'Send a photo.');
    const { fields, files } = parseMultipart(await readBody(req, MAX_PHOTO + 100000), type);
    const data = files.photo, description = text(fields.description, 200), mime = data && imageType(data);
    if (!mime || data.length > MAX_PHOTO) return bad(res, 'Photo must be a JPEG, PNG or WebP image up to 5 MB.');
    if (!description) return bad(res, 'Describe the work in up to 200 characters.');
    if (await prisma.workPhoto.count({ where: { userId: u.id, kind: 'work' } }) >= MAX_PHOTOS) return bad(res, `You can add up to ${MAX_PHOTOS} work photos.`, 409);
    await savePhoto(u.id, 'work', data, mime, description);
    send(res, 201, await details(u));
  });
  const editPhoto = pro(async (req, res, u, [id]) => {
    const description = text((await body(req)).description, 200);
    if (!description) return bad(res, 'Describe the work in up to 200 characters.');
    const r = await prisma.workPhoto.updateMany({ where: { id, userId: u.id, kind: 'work' }, data: { description } });
    r.count ? send(res, 200, await details(u)) : bad(res, 'Not found', 404);
  });
  const removePhoto = pro(async (req, res, u, [id]) => {
    const where = { id, userId: u.id, kind: 'work' };
    const photo = await prisma.workPhoto.findFirst({ where, select: { id: true } });
    if (!photo) return bad(res, 'Not found', 404);
    await prisma.workPhoto.deleteMany({ where });
    // Unsigned uploads cannot delete: remove unused files in the Cloudinary console.
    send(res, 200, await details(u));
  });
  const review = async (req, res, u, [id]) => {
    const b = await body(req), p = await store.party(u.id, id);
    if (!p) return bad(res, 'Not found', 404);
    if (p.isWorker || !p.b.professionalId) return bad(res, 'Only the customer of this booking can review it.', 403);
    if (p.status !== 'completed') return bad(res, 'You can review after the work is completed.', 409);
    if (await prisma.review.findUnique({ where: { bookingId: id } })) return bad(res, 'You have already reviewed this booking.', 409);
    if (!Number.isInteger(b.rating) || b.rating < 1 || b.rating > 5) return bad(res, 'Choose 1 to 5 stars.');
    const comment = b.comment ?? '';
    if (typeof comment !== 'string' || comment.length > 500) return bad(res, 'Keep the review under 500 characters.');
    const professionalId = p.b.professionalId;
    await prisma.review.create({ data: { bookingId: id, customerId: u.id, professionalId, rating: b.rating, comment: comment.trim() || null } });
    const all = await prisma.review.findMany({ where: { professionalId }, select: { rating: true } });
    await prisma.user.update({ where: { id: professionalId }, data: { rating: Math.round(all.reduce((s, r) => s + r.rating, 0) / all.length * 10) / 10 } });
    notify(u.id, id); notify(professionalId, id);
    push.send(professionalId, { title: 'New review', body: `${p.b.serviceName} booking. Tap to view.`, type: 'review', bookingId: id });
    send(res, 201, { myRating: b.rating });
  };

  const avatarOf = async userId => { const a = await prisma.workPhoto.findFirst({ where: { userId, kind: 'avatar' }, select: { id: true, url: true } }); return a ? photoUrl(a) : undefined; };
  const nearby = async (req, res) => {
    const b = await body(req), here = Number.isFinite(b.latitude) && Number.isFinite(b.longitude);
    const rows = await prisma.user.findMany({ where: { role: 'Professional', isSuspended: false, trade: { not: null } }, take: 200 });
    const items = (await Promise.all(rows.map(async w => ({ id: w.id, name: w.name, trade: w.trade, rating: w.rating, available: w.available, photoUrl: await avatarOf(w.id),
      ...(here && Number.isFinite(w.latitude) && Number.isFinite(w.longitude) ? { distanceKm: store.km(b.latitude, b.longitude, w.latitude, w.longitude) } : {}) }))))
      .sort((a, b) => b.available - a.available || b.rating - a.rating || (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));
    send(res, 200, { items });
  };
  const worker = async (req, res, id) => { // public profile: no phone or email
    const w = await store.activeUser(id);
    if (!w || w.role !== 'Professional') return bad(res, 'Not found', 404);
    const d = await details(w);
    send(res, 200, { id: w.id, name: w.name, trade: w.trade, jobsDone: w.jobsDone, available: w.available, gallery: [], ...d, price: d.price ?? Number(process.env.DEFAULT_VISIT_PRICE || 450) });
  };
  const media = async (req, res, id) => {
    const m = await prisma.workPhoto.findUnique({ where: { id } });
    if (!m?.data) return bad(res, 'Not found', 404);
    res.writeHead(200, { 'Content-Type': m.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=3600' });
    res.end(Buffer.from(m.data));
  };

  const open = [
    ['POST', '/auth/signup', signup],
    ['POST', '/auth/logout', async (req, res) => { await tokens.revoke((await body(req)).refreshToken); send(res, 200, {}); }],
    // No email service is connected, so nothing is sent yet.
    ['POST', '/auth/forgot-password', (req, res) => send(res, 200, {})],
    ['GET', '/services', (req, res) => send(res, 200, { items: services })],
    ['GET', '/home/banner', async (req, res) => {
      const b = await prisma.banner.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
      send(res, 200, b ? { tagline: b.subtitle || '', title: b.title, highlight: '' } : { tagline: 'Your Building. Our Professionals.', title: 'Book trusted', highlight: 'home services' });
    }],
    ['GET', '/terms', (req, res, url) => { const r = url.searchParams.get('role'); Object.hasOwn(terms, r) ? send(res, 200, { version: 'draft-1', text: terms[r] }) : bad(res, 'Unknown role', 400); }],
    ['GET', '/support', (req, res) => send(res, 200, { phone: process.env.SUPPORT_PHONE || '', email: process.env.SUPPORT_EMAIL || '', hours: process.env.SUPPORT_HOURS || '' })],
    ['POST', '/workers/nearby', nearby],
    ['GET', /^\/workers\/([\w-]+)$/, (req, res, url, [id]) => worker(req, res, id)],
    ['GET', /^\/media\/([\w-]+)$/, (req, res, url, [id]) => media(req, res, id)],
  ];
  const routes = [
    ['GET', '/me', (req, res, u) => send(res, 200, { id: u.id, name: u.name, email: u.email })],
    ['GET', '/profile', async (req, res, u) => send(res, 200, await profileOf(u))],
    ['PATCH', '/profile', patchProfile],
    ['POST', '/profile/email', changeUnique('email', v => String(v || '').trim().toLowerCase(), validEmail, 'email')],
    ['POST', '/profile/phone', changeUnique('phone', phone10, v => v.length === 10, 'phone number')],
    ['POST', '/profile/password', changePassword],
    ['GET', '/addresses', addresses], ['POST', '/addresses', addAddress],
    ['PUT', /^\/addresses\/([\w-]+)$/, editAddress], ['DELETE', /^\/addresses\/([\w-]+)$/, removeAddress],
    ['GET', '/tickets', tickets], ['POST', '/tickets', newTicket],
    ['GET', /^\/tickets\/([\w-]+)$/, getTicket], ['POST', /^\/tickets\/([\w-]+)\/messages$/, replyTicket],
    ['GET', '/profile/details', pro(async (req, res, u) => send(res, 200, await details(u)))],
    ['PUT', '/profile/details', saveDetails], ['POST', '/profile/work-photos', addPhoto],
    ['PATCH', /^\/profile\/work-photos\/([\w-]+)$/, editPhoto], ['DELETE', /^\/profile\/work-photos\/([\w-]+)$/, removePhoto],
    ['POST', /^\/orders\/([\w-]+)\/review$/, review],
    ['GET', '/notifications', async (req, res, u) => send(res, 200, { items: (await prisma.notification.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, take: 100 }))
      .map(n => ({ id: n.id, title: n.title, body: n.message, type: n.type.toLowerCase().split('_')[0], bookingId: n.bookingId, read: !!n.isRead, at: n.createdAt })) })],
    ['POST', '/notifications/read', async (req, res, u) => { await prisma.notification.updateMany({ where: { userId: u.id, isRead: false }, data: { isRead: true } }); send(res, 200, {}); }],
    ['GET', '/notifications/unread-count', async (req, res, u) => send(res, 200, { count: await prisma.notification.count({ where: { userId: u.id, isRead: false } }) })],
    ['POST', '/devices', async (req, res, u) => (await push.register(u.id, (await body(req)).token)) ? send(res, 200, {}) : bad(res, 'Invalid device token.')],
    ['POST', '/devices/remove', async (req, res, u) => { await push.unregister(u.id, (await body(req)).token); send(res, 200, {}); }],
  ];
  return { open, routes };
};
