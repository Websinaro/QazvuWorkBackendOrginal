'use strict';
// Cashfree Payment Links + Easy Split. Keys stay on the server, never in the app.
// Without keys it runs SIMULATED (no money), which is refused in production.
const crypto = require('crypto');
const { send, bad, readBody, phone10 } = require('./util');

module.exports = ({ prisma, store, push, notify, body }) => {
  const env = process.env;
  const secret = env.CASHFREE_SECRET_KEY || env.CASHFREE_SECRET;
  const live = !!(env.CASHFREE_APP_ID && secret);
  const production = env.CASHFREE_ENV === 'production' || env.NODE_ENV === 'production';
  const realMoney = env.CASHFREE_ENV === 'production';
  const simulate = !live && !production;
  const BASE = realMoney ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
  const PERCENT = Number(env.COMMISSION_PERCENT ?? 10);
  const PUBLIC = (env.PUBLIC_URL || '').replace(/\/$/, '');
  if (!(PERCENT >= 0 && PERCENT < 100)) throw new Error('COMMISSION_PERCENT must be 0-99');
  // Test sandbox only, e.g. TEST_VENDORS=riyas@example.com:riyas_test_vendor
  const testVendors = Object.fromEntries(realMoney ? [] : (env.TEST_VENDORS || '').split(',').filter(Boolean).map(x => x.trim().split(':')));

  const cf = async (method, path, data) => {
    const r = await fetch(BASE + path, {
      method, signal: AbortSignal.timeout(15000),
      headers: { 'x-api-version': '2026-01-01', 'x-client-id': env.CASHFREE_APP_ID, 'x-client-secret': secret, 'Content-Type': 'application/json' },
      body: data && JSON.stringify(data),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) { console.error('Cashfree', method, path, r.status, out.code, out.message); throw Object.assign(new Error(out.message || 'Payment provider error'), { cf: r.status }); }
    return out;
  };
  const guard = fn => async (req, res, u, p) => {
    if (!live && !simulate) return bad(res, 'Payment service is not configured yet.', 503);
    try { await fn(req, res, u, p); } catch (e) {
      if (!e.cf) throw e;
      bad(res, e.cf === 400 ? e.message : 'Payment service is unavailable. Try again.', 502);
    }
  };

  const account = async user => {
    let a = await prisma.payoutAccount.findUnique({ where: { userId: user.id } });
    const test = testVendors[user.email];
    if (!a && test) a = await prisma.payoutAccount.create({ data: { userId: user.id, vendorId: test,
      status: live ? 'UNKNOWN' : 'ACTIVE', method: 'Test vendor', last4: test.slice(-4) } });
    if (a && live && a.status !== 'ACTIVE') {
      const { status } = await cf('GET', `/easy-split/vendors/${a.vendorId}`);
      a = await prisma.payoutAccount.update({ where: { userId: user.id }, data: { status } });
    }
    return a;
  };
  const publicAccount = a => a ? { status: a.status, method: a.method, last4: a.last4 } : { status: 'NONE' };

  const markPaid = async bookingId => {
    // Only one caller wins, so the worker is told once and one Payment row is written.
    const won = await prisma.appJob.updateMany({ where: { bookingId, paymentStatus: 'due' }, data: { paymentStatus: 'paid', paidAt: new Date() } });
    if (won.count !== 1) return;
    const b = await prisma.booking.findUnique({ where: { id: bookingId } });
    const l = await prisma.paymentLink.findUnique({ where: { bookingId } });
    if (l) await prisma.payment.create({ data: { bookingId, customerId: b.customerId, amount: l.amount,
      provider: live ? 'cashfree_link' : 'simulated', providerOrderId: l.linkId, idempotencyKey: l.linkId,
      status: 'Captured', capturedAt: new Date() } });
    notify(b.customerId, bookingId);
    if (b.professionalId) {
      notify(b.professionalId, bookingId);
      push.send(b.professionalId, { title: 'Payment received', body: `${b.serviceName} booking. Tap to view.`, type: 'booking', bookingId });
    }
  };

  // Cashfree is the source of truth: a webhook body alone never marks a booking paid.
  const refresh = async l => {
    if (!l || !live) return l;
    const d = await cf('GET', `/links/${l.linkId}`);
    if (d.link_status === 'PAID' && Number(d.link_amount_paid) >= Number(l.amount)) await markPaid(l.bookingId);
    return prisma.paymentLink.update({ where: { bookingId: l.bookingId }, data: { status: d.link_status } });
  };
  const usable = l => l && l.expiresAt > new Date() && (!live || l.status === 'ACTIVE');
  const linkOf = bookingId => prisma.paymentLink.findUnique({ where: { bookingId } });
  const paid = async bookingId => (await prisma.appJob.findUnique({ where: { bookingId } }))?.paymentStatus === 'paid';

  const view = async (p, l) => {
    const job = await prisma.appJob.findUnique({ where: { bookingId: p.b.id } });
    return { status: job.paymentStatus, amount: job.bill.total, test: !realMoney,
      ...(p.isWorker && l ? { url: l.url, workerAmount: Number(l.workerAmount), commission: Number(l.commission), simulated: !live } : {}) };
  };
  const billed = fn => guard(async (req, res, u, [id]) => {
    const p = await store.party(u.id, id);
    if (!p || !p.job?.bill) return bad(res, 'Not found', 404);
    await fn(req, res, u, p);
  });

  const busy = new Set();
  const createLink = billed(async (req, res, u, p) => {
    const id = p.b.id;
    if (!p.isWorker || u.role !== 'Professional') return bad(res, 'Not allowed', 403);
    if (p.job.paymentStatus === 'paid') return send(res, 200, await view(p, await linkOf(id)));
    if (busy.has(id)) return bad(res, 'The QR is being created.', 409);
    busy.add(id);
    try {
      let old = await linkOf(id);
      if (old) {
        old = await refresh(old);
        if (await paid(id) || usable(old)) return send(res, 200, await view(p, old));
      }
      const a = await account(u);
      if (!a) return bad(res, 'Add your payout details first.', 428);
      if (a.status !== 'ACTIVE') return bad(res, `Your payout account is not active yet (${a.status}).`, 409);
      const customer = await prisma.user.findUnique({ where: { id: p.b.customerId } });
      if (phone10(customer.phone).length !== 10) return bad(res, 'The customer has no valid phone number.', 409);
      // Work in paise so the two shares always add up to the total.
      const amount = p.job.bill.total, paise = amount * 100, fee = Math.round(paise * PERCENT / 100);
      const commission = fee / 100, workerAmount = (paise - fee) / 100;
      const attempt = (old?.attempt || 0) + 1, linkId = `b_${id.replace(/-/g, '')}_${attempt}`, expiresAt = new Date(Date.now() + 86400000);
      let url = `${PUBLIC || 'https://test.invalid'}/simulated-pay/${linkId}`;
      if (live) url = (await cf('POST', '/links', {
        link_id: linkId, link_amount: amount, link_currency: 'INR', link_purpose: `QazvuWork ${p.b.serviceName}`.slice(0, 500),
        link_partial_payments: false, link_expiry_time: expiresAt.toISOString(),
        customer_details: { customer_name: customer.name, customer_phone: phone10(customer.phone), customer_email: customer.email },
        link_notify: { send_sms: false, send_email: false },
        ...(PUBLIC.startsWith('https://') ? { link_meta: { notify_url: `${PUBLIC}/cashfree/webhook`, return_url: `${PUBLIC}/paid` } } : {}),
        order_splits: [{ vendor_id: a.vendorId, amount: workerAmount }],
      })).link_url;
      const data = { linkId, url, amount, commission, workerAmount, expiresAt, attempt, status: 'ACTIVE' };
      const l = await prisma.paymentLink.upsert({ where: { bookingId: id }, update: data, create: { bookingId: id, ...data } });
      send(res, 200, await view(p, l));
    } finally { busy.delete(id); }
  });

  // Only the QR of the customer's own unpaid bill is accepted.
  const scan = billed(async (req, res, u, p) => {
    if (p.isWorker) return bad(res, 'Not found', 404);
    const code = String((await body(req)).code || '');
    let l = await linkOf(p.b.id);
    if (p.job.paymentStatus !== 'paid') l = await refresh(l);
    if (await paid(p.b.id)) return bad(res, 'This bill is already paid.', 409);
    if (!l || code !== l.url) return bad(res, 'This is not the payment QR for this booking.', 422);
    if (!usable(l)) return bad(res, 'This QR has expired. Ask the worker to refresh it.', 410);
    send(res, 200, { amount: p.job.bill.total, url: l.url, test: !realMoney, simulated: !live });
  });

  const status = billed(async (req, res, u, p) => {
    let l = await linkOf(p.b.id);
    if (p.job.paymentStatus !== 'paid') { try { l = await refresh(l); } catch { /* keep the last known status */ } }
    send(res, 200, await view(p, l));
  });

  const savePayout = guard(async (req, res, u) => {
    if (u.role !== 'Professional') return bad(res, 'Not allowed', 403);
    const b = await body(req);
    const name = String(b.name || '').trim(), pan = String(b.pan || '').toUpperCase(), phone = phone10(u.phone);
    const upi = String(b.upi || '').trim(), acc = String(b.accountNumber || ''), ifsc = String(b.ifsc || '').toUpperCase();
    if (!/^[A-Za-z .&/-]{3,100}$/.test(name)) return bad(res, 'Enter the name exactly as on the bank account.');
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) return bad(res, 'Enter a valid PAN.');
    if (phone.length !== 10) return bad(res, 'Add a 10 digit phone number to your profile first.');
    if (upi ? !/^[\w.-]{2,}@[A-Za-z][\w.]+$/.test(upi) : !(/^\d{9,18}$/.test(acc) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)))
      return bad(res, upi ? 'Enter a valid UPI ID.' : 'Check the account number and IFSC.');
    const old = await prisma.payoutAccount.findUnique({ where: { userId: u.id } });
    const vendorId = old?.vendorId || `w_${u.id.replace(/-/g, '')}`;
    let state = 'ACTIVE';
    if (live) state = (await cf(old ? 'PATCH' : 'POST', old ? `/easy-split/vendors/${vendorId}` : '/easy-split/vendors', {
      ...(old ? {} : { vendor_id: vendorId }), status: 'ACTIVE', name, email: u.email, phone, verify_account: true,
      dashboard_access: false, schedule_option: 1, // T+1 settlement
      kyc_details: { account_type: 'INDIVIDUAL', pan },
      ...(upi ? { upi: { vpa: upi, account_holder: name } } : { bank: { account_number: acc, account_holder: name, ifsc } }),
    })).status;
    // PAN and bank details are not stored, only the last 4 characters.
    const data = { vendorId, status: state, method: upi ? 'UPI' : 'Bank', last4: (upi || acc).slice(-4) };
    const a = await prisma.payoutAccount.upsert({ where: { userId: u.id }, update: data, create: { userId: u.id, ...data } });
    send(res, 200, publicAccount(a));
  });
  const getPayout = guard(async (req, res, u) => u.role === 'Professional'
    ? send(res, 200, publicAccount(await account(u))) : bad(res, 'Not allowed', 403));

  const webhook = async (req, res) => {
    const raw = (await readBody(req, 100000)).toString('utf8');
    const ts = String(req.headers['x-webhook-timestamp'] || ''), got = Buffer.from(String(req.headers['x-webhook-signature'] || ''));
    const want = Buffer.from(crypto.createHmac('sha256', secret || '').update(ts + raw).digest('base64'));
    if (!live || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return bad(res, 'Bad signature', 401);
    let linkId; try { linkId = JSON.parse(raw).data?.link_id; } catch { return bad(res, 'Bad body'); }
    const l = linkId && await prisma.paymentLink.findUnique({ where: { linkId: String(linkId) } });
    if (l) await refresh(l); // an error gives 500, so Cashfree retries
    send(res, 200, {});
  };

  const id = tail => new RegExp(`^/orders/([\\w-]+)/${tail}$`);
  const routes = [
    ['GET', '/payout-account', getPayout], ['POST', '/payout-account', savePayout],
    ['POST', id('payment'), createLink], ['POST', id('payment/scan'), scan], ['GET', id('payment'), status],
  ];
  const open = [
    ['POST', '/cashfree/webhook', webhook],
    ['GET', '/paid', (req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<meta name="viewport" content="width=device-width"><h2>Thank you. Check the QazvuWork app for the payment status.</h2>'); }],
  ];
  if (simulate) routes.push(['GET', id('simulate-paid'), billed(async (req, res, u, p) => { await markPaid(p.b.id); send(res, 200, {}); })]);
  console.log(live ? `Cashfree ${realMoney ? 'PRODUCTION' : 'sandbox'}` : simulate ? 'Payments SIMULATED' : 'Payments OFF (no Cashfree keys)');
  return { routes, open };
};
