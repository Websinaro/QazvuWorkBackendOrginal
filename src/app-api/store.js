'use strict';
// Maps your database to the shapes the app expects.
const APP_STATUS = { Pending: 'pending', Accepted: 'accepted', 'In Progress': 'accepted', Completed: 'completed', Cancelled: 'cancelled' };
const RATE_PER_10KM = 18;

const km = (a, b, c, d) => {
  const r = x => x * Math.PI / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 10) / 10;
};
const distanceOf = (job, b) => [job?.fromLat, job?.fromLng, b.latitude, b.longitude].every(Number.isFinite)
  ? km(job.fromLat, job.fromLng, b.latitude, b.longitude) : null;
const iso = d => d ? new Date(d).toISOString() : undefined;

module.exports = ({ prisma, crypt }) => {
  const activeUser = async id => {
    const u = await prisma.user.findUnique({ where: { id } });
    return u && !u.isSuspended ? u : null;
  };

  /** The booking with its job state, or null unless [userId] is one of its two parties. */
  const party = async (userId, id) => {
    const b = await prisma.booking.findUnique({ where: { id: String(id) } });
    if (!b || (b.customerId !== userId && b.professionalId !== userId)) return null;
    const job = await prisma.appJob.findUnique({ where: { bookingId: b.id } });
    return { b, job, isWorker: b.professionalId === userId, status: APP_STATUS[b.status] || 'pending' };
  };

  // Allow-list on purpose: no phone, email, user ids or password hashes.
  const order = async (userId, b) => {
    const [job, review] = await Promise.all([
      prisma.appJob.findUnique({ where: { bookingId: b.id } }),
      prisma.review.findUnique({ where: { bookingId: b.id } }),
    ]);
    const isWorker = b.professionalId === userId, status = APP_STATUS[b.status] || 'pending';
    const peerId = isWorker ? b.customerId : b.professionalId;
    const peer = peerId ? await prisma.user.findUnique({ where: { id: peerId } }) : null;
    const o = {
      id: b.id, service: b.serviceName, status, scheduledAt: iso(b.scheduledAt), createdAt: iso(b.createdAt),
      address: `${b.addressLine1}, ${b.city} ${b.pincode}`, price: Number(job?.bill?.total ?? b.estimatedPrice ?? 0),
      issue: b.description || undefined, landmark: job?.landmark || undefined, emergency: !!job?.emergency,
      trackingEnabled: !!job?.trackingEnabled, stage: job?.stage || undefined, visitNote: job?.visitNote || undefined,
      acceptedAt: iso(job?.acceptedAt), completedAt: iso(job?.completedAt), cancelledAt: iso(job?.cancelledAt),
      cancelledBy: job?.cancelledBy || undefined, onTheWayAt: iso(job?.onTheWayAt), arrivedAt: iso(job?.arrivedAt),
      nextVisitAt: iso(job?.nextVisitAt), bill: job?.bill || undefined,
      paymentStatus: job?.paymentStatus || undefined, paidAt: iso(job?.paidAt),
    };
    if (isWorker) {
      o.customerName = peer?.name || 'Customer';
      if (status === 'accepted') Object.assign(o, { lat: b.latitude ?? undefined, lng: b.longitude ?? undefined });
      if (o.stage === 'billing') {
        const d = distanceOf(job, b);
        Object.assign(o, { ratePer10Km: RATE_PER_10KM }, d === null ? {} : { distanceKm: d });
      }
    } else {
      o.workerName = peer?.name || 'Not assigned yet';
      Object.assign(o, peer ? { trade: peer.trade, rating: peer.rating, jobsDone: peer.jobsDone } : {},
        { myRating: review?.rating, canReview: status === 'completed' && !review && !!peer });
      if (status === 'accepted') Object.assign(o, { lat: b.latitude ?? undefined, lng: b.longitude ?? undefined });
      if (job?.stage === 'otp' && job.otp) o.completionOtp = crypt.open(job.otp);
    }
    return o;
  };

  // ---- used by realtime.js ----
  const contactOf = async (userId, b) => {
    const isWorker = b.professionalId === userId;
    const peerId = isWorker ? b.customerId : b.professionalId;
    const peer = peerId && await activeUser(peerId);
    if (!peer) return null;
    const job = await prisma.appJob.findUnique({ where: { bookingId: b.id } });
    return { peer, o: { id: b.id, service: b.serviceName, status: APP_STATUS[b.status], scheduledAt: iso(b.scheduledAt),
      price: Number(job?.bill?.total ?? b.estimatedPrice ?? 0), trackingEnabled: !!job?.trackingEnabled, isWorker } };
  };
  const realtime = {
    loadUser: activeUser,
    loadBooking: async (userId, id) => { const p = await party(userId, id); return p ? contactOf(userId, p.b) : null; },
    listBookings: async userId => {
      const rows = await prisma.booking.findMany({ where: { OR: [{ customerId: userId }, { professionalId: userId }] }, orderBy: { createdAt: 'desc' }, take: 100 });
      return (await Promise.all(rows.map(b => contactOf(userId, b)))).filter(Boolean);
    },
    messages: async bookingId => (await prisma.chatMessage.findMany({ where: { bookingId }, orderBy: { createdAt: 'desc' }, take: 200 }))
      .reverse().map(m => ({ id: m.id, from: m.senderId, clientId: m.clientId, text: crypt.open(m.content), at: iso(m.createdAt) })),
    addMessage: async (bookingId, senderId, clientId, message) => {
      const where = { bookingId, senderId, clientId };
      let row = await prisma.chatMessage.findFirst({ where }), fresh = !row; // retry = same message
      if (fresh) row = await prisma.chatMessage.create({ data: { ...where, content: crypt.seal(message) } });
      return { fresh, m: { id: row.id, from: senderId, clientId, text: crypt.open(row.content), at: iso(row.createdAt) } };
    },
  };

  realtime.logCall = data => prisma.callLog.create({ data }).catch(e => console.error('Call log failed:', e.code || e.name));
  const callHistory = async userId => {
    const rows = await prisma.callLog.findMany({ where: { OR: [{ callerId: userId }, { calleeId: userId }] }, orderBy: { startedAt: 'desc' }, take: 100 });
    return Promise.all(rows.map(async c => {
      const outgoing = c.callerId === userId;
      const peer = await prisma.user.findUnique({ where: { id: outgoing ? c.calleeId : c.callerId } });
      const p = await party(userId, c.bookingId);
      return { id: c.id, bookingId: c.bookingId, name: peer?.name || 'User', outgoing, status: c.status, seconds: c.seconds, at: iso(c.startedAt),
        canCall: !!p && ['accepted', 'completed'].includes(p.status) };
    }));
  };

  return { callHistory, activeUser, party, order, distanceOf, realtime, km, RATE_PER_10KM };
};
