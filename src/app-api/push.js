'use strict';
// Firebase push plus the stored in-app notification. Push text never holds
// names, messages, codes, amounts or addresses.
module.exports = ({ prisma, messaging }) => {
  const deliver = async (userId, { title, body, type, bookingId, channel = 'bookings', tag, ttl = 3600 }) => {
    // Chat has its own history; a ringing call is not worth keeping.
    if (type !== 'message' && title !== 'Incoming call')
      await prisma.notification.create({ data: { userId, title, message: body, type, bookingId } });
    if (!messaging) return;
    const devices = await prisma.deviceToken.findMany({ where: { userId } });
    await Promise.all(devices.map(async d => {
      try {
        await messaging.send({
          token: d.token, notification: { title, body }, data: { type, bookingId: bookingId || '' },
          android: { priority: 'high', ttl: ttl * 1000, notification: { channelId: channel, tag: tag || `${channel}-${bookingId}` } },
        });
      } catch (e) {
        if (e.code === 'messaging/registration-token-not-registered') await prisma.deviceToken.deleteMany({ where: { id: d.id } });
        else console.error('Push failed:', e.code || 'unknown');
      }
    }));
  };
  return {
    // Never makes a request fail or wait.
    send: (userId, note) => { deliver(userId, note).catch(e => console.error('Notification failed:', e.message)); },
    reachable: async userId => !!messaging && (await prisma.deviceToken.count({ where: { userId } })) > 0,
    register: async (userId, token) => {
      if (typeof token !== 'string' || token.length < 20 || token.length > 4096) return false;
      // A token belongs to whoever registered it last.
      await prisma.deviceToken.upsert({ where: { token }, update: { userId }, create: { userId, token, platform: 'android' } });
      const mine = await prisma.deviceToken.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' } });
      if (mine.length > 5) await prisma.deviceToken.deleteMany({ where: { id: { in: mine.slice(5).map(d => d.id) } } });
      return true;
    },
    unregister: (userId, token) => prisma.deviceToken.deleteMany({ where: { userId, token: String(token) } }),
  };
};
