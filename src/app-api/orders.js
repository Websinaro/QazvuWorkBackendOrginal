'use strict';
const crypto = require('crypto');
const { send, bad, text } = require('./util');

const rupees = v => Number.isInteger(v) && v >= 0 && v <= 99999;
const spot = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

module.exports = ({ prisma, crypt, store, push, notify, forgetLocation, body }) => {
  // Both phones re-read their orders.
  const changed = b => { notify(b.customerId, b.id); if (b.professionalId) notify(b.professionalId, b.id); };
  const tell = (b, userId, title) => userId && push.send(userId, { title, body: `${b.serviceName} booking. Tap to view.`, type: 'booking', bookingId: b.id });
  const reply = async (res, u, id, code = 200) => send(res, code, await store.order(u.id, await prisma.booking.findUnique({ where: { id } })));
  const saveJob = (bookingId, data) => prisma.appJob.upsert({ where: { bookingId }, update: data, create: { bookingId, ...data } });
  // Moves the status only if nobody else moved it first.
  const move = async (id, from, data) => (await prisma.booking.updateMany({ where: { id, status: { in: from } }, data })).count === 1;

  // Only the booked worker gets past this.
  const worker = fn => async (req, res, u, [id]) => {
    const p = await store.party(u.id, id);
    if (!p) return bad(res, 'Not found', 404);
    if (!p.isWorker || u.role !== 'Professional') return bad(res, 'Not allowed', 403);
    return fn(req, res, u, p);
  };

  const list = async (req, res, u) => {
    const rows = await prisma.booking.findMany({ where: { OR: [{ customerId: u.id }, { professionalId: u.id }] }, orderBy: { scheduledAt: 'desc' }, take: 100 });
    send(res, 200, { items: await Promise.all(rows.map(b => store.order(u.id, b))) });
  };

  const create = async (req, res, u) => {
    const b = await body(req);
    const w = await store.activeUser(String(b.workerId || ''));
    const a = await prisma.address.findFirst({ where: { id: String(b.addressId || ''), userId: u.id } });
    if (!w || w.role !== 'Professional' || !w.trade) return bad(res, 'Worker not found.', 404);
    if (w.id === u.id) return bad(res, 'You cannot book yourself.', 409);
    if (!w.available) return bad(res, 'This worker is busy right now.', 409);
    if (!a) return bad(res, 'Choose an address.');
    const emergency = b.emergency === true;
    const at = emergency ? Date.now() + 60000 : Date.parse(b.scheduledAt);
    if (!(at > Date.now() && at < Date.now() + 61 * 86400000)) return bad(res, 'Choose a time within the next 60 days.');
    if (await prisma.booking.findFirst({ where: { customerId: u.id, professionalId: w.id, status: 'Pending' } }))
      return bad(res, 'You already have a pending request with this worker.', 409);
    const profile = await prisma.workerProfile.findUnique({ where: { userId: w.id } });
    const here = spot(b.lat, b.lng) ? { latitude: b.lat, longitude: b.lng } : { latitude: a.latitude, longitude: a.longitude };
    const booking = await prisma.booking.create({ data: {
      customerId: u.id, professionalId: w.id, addressId: a.id, serviceName: w.trade, description: text(b.issue, 500),
      scheduledAt: new Date(at), addressLine1: `${a.label} - ${a.line1}`, city: a.city, pincode: a.pincode, ...here,
      estimatedPrice: profile?.visitPrice ?? Number(process.env.DEFAULT_VISIT_PRICE || 450),
    } });
    await saveJob(booking.id, { emergency, landmark: text(b.landmark, 100) });
    changed(booking);
    push.send(w.id, { title: emergency ? 'Emergency booking request' : 'New booking request', body: `${w.trade} job. Tap to view.`, type: 'booking', bookingId: booking.id });
    await reply(res, u, booking.id, 201);
  };

  const cancel = async (req, res, u, [id]) => {
    const p = await store.party(u.id, id);
    if (!p) return bad(res, 'Not found', 404);
    const late = !p.isWorker && ['arrived', 'otp', 'billing'].includes(p.job?.stage);
    if (late || !(await move(id, ['Pending', 'Accepted', 'In Progress'], { status: 'Cancelled' })))
      return bad(res, 'This order can no longer be cancelled.', 409);
    await saveJob(id, { cancelledAt: new Date(), cancelledBy: p.isWorker ? 'worker' : 'customer', trackingEnabled: false, otp: null });
    forgetLocation(id); changed(p.b);
    tell(p.b, p.isWorker ? p.b.customerId : p.b.professionalId, p.isWorker && p.status === 'pending' ? 'Booking rejected' : 'Booking cancelled');
    await reply(res, u, id);
  };

  const status = worker(async (req, res, u, { b }) => {
    const input = await body(req), to = input.status;
    if (to === 'completed') return bad(res, "Finish the job with the customer's code.", 409);
    if (!['accepted', 'declined'].includes(to) || !(await move(b.id, ['Pending'], { status: to === 'accepted' ? 'Accepted' : 'Cancelled' })))
      return bad(res, 'Invalid status change.', 409);
    await saveJob(b.id, to === 'accepted'
      ? { acceptedAt: new Date(), ...(spot(input.lat, input.lng) ? { fromLat: input.lat, fromLng: input.lng } : {}) }
      : { cancelledAt: new Date(), cancelledBy: 'worker' });
    changed(b); tell(b, b.customerId, to === 'accepted' ? 'Booking accepted' : 'Booking rejected');
    await reply(res, u, b.id);
  });

  const stage = worker(async (req, res, u, { b, job, status }) => {
    const input = await body(req), now = new Date();
    const from = { on_the_way: [undefined, null, 'more_days'], arrived: ['on_the_way'], more_days: ['arrived', 'otp'] };
    if (status !== 'accepted' || !Object.hasOwn(from, input.stage) || !from[input.stage].includes(job?.stage))
      return bad(res, 'Invalid status change.', 409);
    const data = { stage: input.stage };
    if (input.stage === 'on_the_way') Object.assign(data, { onTheWayAt: now, trackingEnabled: true });
    if (input.stage === 'arrived') Object.assign(data, { arrivedAt: now, trackingEnabled: false });
    if (input.stage === 'more_days') {
      const next = Date.parse(input.nextVisitAt);
      if (!(next > Date.now())) return bad(res, 'Choose a future date for the next visit.');
      Object.assign(data, { nextVisitAt: new Date(next), visitNote: text(input.note, 200), trackingEnabled: false, otp: null });
    }
    await saveJob(b.id, data);
    if (!data.trackingEnabled) forgetLocation(b.id);
    changed(b);
    tell(b, b.customerId, { on_the_way: 'Your worker is on the way', arrived: 'Your worker has arrived', more_days: 'Another visit is planned' }[input.stage]);
    await reply(res, u, b.id);
  });

  const finish = worker(async (req, res, u, { b, job, status }) => {
    if (status !== 'accepted' || job?.stage !== 'arrived') return bad(res, 'Mark yourself as arrived first.', 409);
    // The code reaches the customer only.
    await saveJob(b.id, { stage: 'otp', otp: crypt.seal(String(crypto.randomInt(10000)).padStart(4, '0')) });
    changed(b); tell(b, b.customerId, 'Work finished. Your code is in the app');
    await reply(res, u, b.id);
  });

  const otp = worker(async (req, res, u, { b, job, status }) => {
    const code = String((await body(req)).code || '');
    if (status !== 'accepted' || job?.stage !== 'otp' || !job.otp) return bad(res, 'No code is waiting.', 409);
    if (job.otpLockedUntil > new Date()) return bad(res, 'Too many wrong codes. Try again in 10 minutes.', 429);
    // Count the try before comparing, so parallel guesses cannot skip the limit.
    const { otpTries } = await prisma.appJob.update({ where: { bookingId: b.id }, data: { otpTries: { increment: 1 } } });
    if (otpTries > 5 || code !== crypt.open(job.otp)) {
      if (otpTries >= 5) await saveJob(b.id, { otpTries: 0, otpLockedUntil: new Date(Date.now() + 600000) });
      return bad(res, 'Wrong code.', 422);
    }
    await saveJob(b.id, { stage: 'billing', otp: null, otpTries: 0 });
    changed(b);
    await reply(res, u, b.id);
  });

  const bill = worker(async (req, res, u, { b, job, status }) => {
    const input = await body(req);
    if (status !== 'accepted' || job?.stage !== 'billing') return bad(res, "Verify the customer's code first.", 409);
    const parts = Array.isArray(input.parts) ? input.parts : [];
    if (!rupees(input.labour) || !rupees(input.other) || parts.length > 20 || !parts.every(p => p && text(p.name, 60) && rupees(p.price)))
      return bad(res, 'Check the amounts and part names.');
    const auto = store.distanceOf(job, b), d = auto ?? input.distanceKm;
    if (!(Number.isFinite(d) && d >= 0 && d <= 500)) return bad(res, 'Enter a distance between 0 and 500 km.');
    const travel = Math.round(d * store.RATE_PER_10KM / 10);
    const total = input.labour + input.other + travel + parts.reduce((s, p) => s + p.price, 0);
    if (total < 1) return bad(res, 'The bill total must be at least ₹1.');
    if (!(await move(b.id, ['Accepted', 'In Progress'], { status: 'Completed' }))) return bad(res, 'Invalid status change.', 409);
    await saveJob(b.id, { completedAt: new Date(), trackingEnabled: false, paymentStatus: 'due',
      bill: { distanceKm: Math.round(d * 10) / 10, distanceAuto: auto !== null, travel, labour: input.labour,
        parts: parts.map(p => ({ name: text(p.name, 60), price: p.price })), other: input.other, otherNote: text(input.otherNote, 100), total } });
    await prisma.user.update({ where: { id: u.id }, data: { jobsDone: await prisma.booking.count({ where: { professionalId: u.id, status: 'Completed' } }) } });
    forgetLocation(b.id); changed(b); tell(b, b.customerId, 'Work completed. Your bill is ready');
    await reply(res, u, b.id);
  });

  const tracking = worker(async (req, res, u, { b, status }) => {
    const { enabled } = await body(req);
    if (status !== 'accepted' || typeof enabled !== 'boolean') return bad(res, 'Tracking can only be changed on an accepted job.', 409);
    await saveJob(b.id, { trackingEnabled: enabled });
    if (!enabled) forgetLocation(b.id);
    changed(b);
    await reply(res, u, b.id);
  });

  const id = action => new RegExp(`^/orders/([\\w-]+)/${action}$`);
  return [
    ['GET', '/orders', list], ['POST', '/orders', create],
    ['POST', id('cancel'), cancel], ['POST', id('status'), status], ['POST', id('stage'), stage], ['POST', id('finish'), finish],
    ['POST', id('otp'), otp], ['POST', id('bill'), bill], ['POST', id('tracking'), tracking],
  ];
};
