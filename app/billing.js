/*
 * billing.js: paid plans, sold on staffkart.in through Razorpay (server/pay.js). window.Billing
 * The phone app sells nothing and shows no plans, prices or ways to pay (Google Play's payments policy): shown() is false there.
 */
window.Billing = (function () {
  'use strict';
  function shown() { return !Firebase.native(); }
  // Owners can pay somewhere. Until then a free trial that is over goes on (Biz.subscription)
  function open() { var c = window.APP_CONFIG || {}; return !!c.payOpen; }

  // ---------- on the website: Razorpay, through our own service (server/pay.js) ----------
  // What this owner may do here: { on, test }
  async function web() {
    if (!shown() || !(window.APP_CONFIG || {}).adminCodeUrl) return { on: false };
    return Biz.service('/pay/status');
  }
  var script = null;
  function razorpay() {
    script = script || new Promise(function (ok, fail) {
      var s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = ok; s.onerror = function () { script = null; s.remove(); fail(); }; document.head.appendChild(s);
    });
    return script;
  }
  var DOWN = 'Could not reach the payment service. Nothing was charged. Check your internet and try again.';
  // o: { tier, per: 'month' or 'year' }. Returns { ok, message }
  async function payWeb(o) {
    var r = await Biz.service('/pay/start', Object.assign({ tier: o.tier, per: o.per }, o.v ? { v: o.v } : {})), money = function (n) { return UI.money(n); };
    if (r.why === 'gone') return { ok: false, message: 'This plan is no longer offered. Open Plans again to see what is.' };
    if (r.why === 'have') return { ok: false, message: 'You already have this plan.' };
    if (r.why === 'given') return { ok: false, message: 'You already have this plan or a bigger one until it ends. Nothing was charged.' };
    if (r.why === 'wait') return { ok: false, message: 'A payment for your plan is still being confirmed. Nothing new was charged. Try again in an hour.' };
    if (r.status === 429) return { ok: false, message: 'Too many tries. Wait an hour and try again.' };
    if (r.status !== 200) return { ok: false, message: DOWN };
    if (o.total && money(r.amount) !== o.total) return { ok: false, message: 'The price of this plan has changed. Open Plans again to see it. Nothing was charged.' };
    if (r.from) { // another plan while one is running
      var v = { a: money(r.now), b: money(r.amount), d: UI.fmtDate(Rules.localDateOf(r.from, Biz.tz())) }, y = o.per === 'year';
      var says = r.now ? (y ? 'You pay {a} now for the time until {d}. From then on it is {b} a year.' : 'You pay {a} now for the time until {d}. From then on it is {b} a month.')
        : (y ? 'The new plan starts on {d}. From then on it is {b} a year. Your bank may ask you to confirm with a small amount, which comes back.' : 'The new plan starts on {d}. From then on it is {b} a month. Your bank may ask you to confirm with a small amount, which comes back.');
      if (!(await UI.confirmBox('Change your plan?', I18N.t(says, v), 'Go on'))) return { ok: false, message: '' };
    }
    try { await razorpay(); } catch (e) { return { ok: false, message: DOWN }; }
    var b = Biz.cache.biz || {};
    var paid = await new Promise(function (done) {
      new Razorpay({ key: r.key, subscription_id: r.id, name: 'StaffKart', description: Biz.packName(o.tier, o.name), prefill: { name: b.ownerName || '', email: b.ownerEmail || '', contact: b.ownerPhone || '' },
        handler: function () { done(true); }, modal: { ondismiss: function () { done(false); } } }).open();
    });
    // The window can also close, or show an error, after the money was taken: look once then as well.
    // Razorpay can need a few seconds before it says so itself; after that its own message to the service switches the plan on
    for (var i = 0; i < (paid ? 4 : 1); i++) {
      var now = await Biz.service('/pay/refresh');
      if (now.next && now.next.id === r.id) return { ok: true, message: 'Your new plan starts when the one you have now ends.' };
      if (now.id === r.id) return { ok: true, message: 'Thank you! Your new plan is on.' };
      if (paid) await new Promise(function (next) { setTimeout(next, 2000); });
    }
    if (!paid) return { ok: false, message: '' };
    return { ok: true, message: 'Payment received. Your plan shows here in a few minutes. If it does not, tap Check my payment.' };
  }

  return { shown: shown, open: open, web: web, payWeb: payWeb };
})();
