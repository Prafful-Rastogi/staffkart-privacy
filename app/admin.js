/*
 * admin.js — the admin panel: employers, their employees, subscriptions and payments, people who booked a demo on the
 * website, and what plans cost. window.Admin
 *
 * For the one account named in firestore.rules → isAdmin; the rules refuse everyone else all of it. Of employees
 * it shows work details, never attendance, leave, photos, salaries or files (legal/pages/privacy.html, section 5).
 */
window.Admin = (function () {
  'use strict';
  var U = window.UI, $ = U.$, $all = U.$all, esc = U.esc;
  var TABS = [['home', 'Overview', 'home'], ['demos', 'Interested customers', 'phone'], ['jobs', 'Jobs', 'briefcase'], ['shops', 'Employers', 'store'], ['staff', 'Employees', 'users'], ['subs', 'Subscriptions', 'crown'], ['orders', 'Orders', 'receipt'], ['prices', 'Prices', 'rupee']];
  var KINDS = { paid: ['Paying', 'active'], trial: ['Free trial', 'blue'], given: ['Given free', 'due'], ended: ['Ended', 'exited'] };
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var METHODS = ['UPI', 'Cash', 'Bank transfer', 'Other'];
  var view = { tab: 'home', kind: 'all', q: '', who: '', shop: null, person: null }, data = null, people = null;

  function onRoute(route, fn) { return function (r) { if (App.state.route === route) fn(r); }; }
  function day(v) { var t = Biz.ms(v); return t ? U.fmtDate(Rules.localDateOf(t, 330)) : ''; }
  function own(text) { return '<span translate="no">' + esc(text) + '</span>'; } // what a business wrote: never translated
  function offered() { return Object.keys(Rules.PRICES).filter(function (t) { return Rules.PRICES[t].m; }); }
  function kindOf(b) { return Biz.subscription(b).kind; }
  function sum(orders) { return orders.reduce(function (n, o) { return n + (o.status === 'paid' ? o.amount - (o.refunded || 0) : 0); }, 0); }
  function rupees(n) { return U.money(Math.round(n)); }

  function open() { App.go('admin'); }
  function link(sel) {
    Biz.isAdmin().then(function (yes) {
      if (!yes || !$(sel)) return;
      $(sel).innerHTML = '<h2 class="section">StaffKart team</h2><div class="card list">' + U.listBtn('id="goAdmin"', 'shield', 'Admin panel', 'Employers, employees, orders and prices') + '</div>';
      $('#goAdmin').addEventListener('click', open);
    });
  }

  // The admin's profiles: other Google accounts, an owner's or a staff member's, kept signed in on this
  // phone. Only the admin's account can start the list; in the other profiles it is the way back.
  function profiles(sel) {
    var draw = function () {
      var box = $(sel); if (!box) return;
      var here = Firebase.profile();
      box.innerHTML = '<h2 class="section">Profiles</h2><div class="card list">' + Firebase.profiles().map(function (p) {
        var r = Biz.savedRole(p.uid), what = p.slot === '[DEFAULT]' && !r ? 'Admin' : !r ? 'Not set up yet' : r.role === 'owner' ? 'Business owner' : 'Staff';
        return '<button class="list-btn" data-profile="' + esc(p.slot) + '"' + (p.slot === here ? ' aria-current="true"' : '') + '><span class="ico">' + U.icon(r ? (r.role === 'owner' ? 'store' : 'user') : 'shield') + '</span>' +
          '<span class="label" style="overflow-wrap:anywhere">' + own(p.name) + '<span class="small">' + '<span>' + what + '</span>' + (r && r.bizName ? ' · ' + own(r.bizName) : '') + '</span><span class="small" translate="no">' + esc(p.email) + '</span></span>' +
          (p.slot === here ? U.badge('Open now', 'active') : '<span class="chev">' + U.icon('chev') + '</span>') + '</button>';
      }).join('') + U.listBtn('id="prAdd"', 'plus', 'Add profile', 'Sign in with another Gmail, as an owner or staff') + '</div><div class="err" id="prErr" role="alert" style="min-height:0;margin:0 4px"></div>';
      $all('[data-profile]', box).forEach(function (b) {
        b.addEventListener('click', function () { if (b.getAttribute('data-profile') !== here) openProfile(b.getAttribute('data-profile')); });
      });
      $('#prAdd').addEventListener('click', function () {
        var b = this; b.disabled = true; $('#prErr').textContent = '';
        Firebase.addProfile().then(function (slot) {
          if (slot !== here) return openProfile(slot);
          b.disabled = false; U.toast('This profile is open now');
        }).catch(function (e) { b.disabled = false; if ($('#prErr')) $('#prErr').textContent = App.authErr(e); });
      });
    };
    if (Firebase.profiles().length) draw();
    else Biz.isAdmin().then(function (yes) { if (yes) draw(); });
  }
  // What this profile changed goes to the cloud first, so the next one sees it (no internet: it stays on
  // the phone and goes when this profile is opened again). Then the app starts afresh as the other one.
  var opening = false;
  function openProfile(slot) {
    if (opening) return; opening = true;
    U.toast('Switching profile…');
    App.withTimeout(Directory.now(), 8000).catch(function (e) { console.warn('before switching', e && e.message); }).then(function () {
      Store.flush(); Firebase.useProfile(slot); location.reload();
    });
  }

  // Reads everything afresh, then draws the screen it was asked for
  function load(route, draw) {
    Biz.isAdmin().then(function (yes) {
      if (!yes) { onRoute(route, function () { $('#adBody').innerHTML = '<div class="empty small">This page is not available.</div>'; })(); return; }
      return Biz.adminReady().then(function (ready) {
        if (!ready) { data = people = null; onRoute(route, function () { askCode(route, draw); })(); return; }
        return read(route, draw);
      });
    }).catch(onRoute(route, function (e) { $('#adBody').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; }));
  }
  function read(route, draw) {
      return Promise.all([Biz.planPrices(), Biz.allBusinesses(), Biz.allOrders(), Biz.demoRequests(), Biz.readInvites().catch(function () { return []; })]).then(function (r) {
        data = { prices: r[0], shops: r[1].sort(function (a, b) { return (Biz.ms(b.createdAt) || 0) - (Biz.ms(a.createdAt) || 0); }), orders: r[2], demos: r[3], invites: r[4] };
        onRoute(route, draw)();
      });
  }
  // The second step: a code sent to the address this account signed in with (server/, firestore.rules → isAdmin)
  function askCode(route, draw) {
    var box = $('#adBody'), busy = false;
    box.innerHTML = '<div class="card"><h2>Is it you?</h2><p>We send a 6-digit code to <strong translate="no">' + esc(Firebase.email()) + '</strong>. It opens the admin panel here for 12 hours.</p>' +
      '<form id="acForm" hidden><label class="field"><span>Code from the email</span><input id="acCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>' +
      '<button class="btn primary" id="acOpen">Open the admin panel</button></form>' +
      '<div class="err" id="acErr" role="alert"></div><button class="btn primary" id="acSend">Send the code</button></div>';
    var say = function (t) { if ($('#acErr')) $('#acErr').textContent = I18N.t(t); };
    var ask = function (code, then) {
      if (busy) return; busy = true; say('');
      Biz.adminCode(code).then(function (r) { busy = false; if ($('#acForm')) then(r); });
    };
    $('#acSend').addEventListener('click', function () {
      if (!APP_CONFIG.adminCodeUrl) { say('The admin code service is not set up yet.'); return; }
      ask('', function (r) {
        if (r.status === 429) { say(r.wait > 90 ? 'Wait ' + Math.ceil(r.wait / 60) + ' minutes, then ask for a new code.' : 'Wait ' + r.wait + ' seconds, then ask for a new code.'); $('#acForm').hidden = false; return; } // the page was opened again: the code already sent still works
        if (r.status !== 204) { say('We could not send the code. Check the internet and try again.'); return; }
        $('#acForm').hidden = false; $('#acSend').textContent = I18N.t('Send a new code'); $('#acSend').className = 'btn text';
        $('#acCode').value = ''; $('#acCode').focus();
      });
    });
    $('#acForm').addEventListener('submit', function (e) {
      e.preventDefault();
      ask($('#acCode').value, function (r) {
        if (r.status === 200) { box.innerHTML = U.skel(); load(route, draw); return; }
        say({ wrong: 'This code is not right. Check the email and try again.', expired: 'This code has ended. Send a new one.', locked: 'Too many wrong tries. Send a new code.' }[r.why] || 'We could not check the code. Check the internet and try again.');
      });
    });
  }

  function render() {
    $('#app').innerHTML = U.appbar('Admin panel', { menu: true, sub: ' ', right: '<button class="icon-btn bell" id="adBell" aria-label="Notifications">' + U.icon('bell') + '</button>' }) + '<div class="screen"><div id="adBody">' + U.skel() + '</div></div>';
    App.wireBar();
    $('#adBell').addEventListener('click', function () { App.go('adminNotices'); });
    named();
    load('admin', function () {
      var was = bellAt(); $('#adBell').innerHTML = U.icon('bell') + U.count(events().filter(function (x) { return x.at > was; }).length);
      Biz.purgeDeletedAccounts().catch(function (e) { console.warn('deleted accounts', e && e.message); });
      Biz.purgeDemos().catch(function (e) { console.warn('demo requests', e && e.message); });
      draw();
    });
  }
  // The sections are in the side menu; the title bar says which one is open
  function menu(row) { return TABS.map(function (t) { return row('data-ad="' + t[0] + '"' + (t[0] === view.tab ? ' aria-current="page"' : ''), t[2], t[1]); }).join(''); }
  function show(tab) { view.tab = tab; if (App.state.route !== 'admin') return App.go('admin'); App.side(); named(); window.scrollTo(0, 0); if (data) draw(); }
  function named() { var el = $('.appbar .sub'); if (el) el.textContent = I18N.t(TABS.filter(function (t) { return t[0] === view.tab; })[0][1]); }
  function draw() {
    named();
    $('#adBody').innerHTML = { home: home, demos: demos, shops: shops, staff: staff, subs: subs, orders: orders, prices: prices, jobs: function () { return '<div id="adJobs">' + U.skel() + '</div>'; } }[view.tab]();
    if (view.tab === 'jobs') Jobs.adminTab('#adJobs');
    if (view.tab === 'home') { Insights.picker($('#adPick'), money); money(); }
    if (view.tab === 'home') Jobs.adminNews('#adBody', function () { show('jobs'); });
    if (view.tab === 'shops') {
      $('#adFind').addEventListener('input', function () { view.q = this.value; $('#adList').innerHTML = shopList(found()); wireRows(); });
    }
    if (view.tab === 'staff') {
      $('#adWho').addEventListener('input', function () { view.who = this.value; if (people) drawPeople(); }); // typed while loading: used once loaded
      loadPeople(onRoute('admin', function () { if ($('#adPeople')) drawPeople(); }), '#adPeople');
    }
    if (view.tab === 'prices') wirePrices();
    if (view.tab === 'demos') wireDemos();
    if ($('#adNew')) $('#adNew').addEventListener('click', function () { view.tab = 'demos'; draw(); });
    $all('[data-kind]').forEach(function (b) { b.addEventListener('click', function () { view.kind = b.getAttribute('data-kind'); draw(); }); });
    wireRows();
  }
  function wireRows() { // onclick: a row drawn once and wired twice still opens once
    $all('[data-shop]').forEach(function (b) { b.onclick = function () { view.shop = b.getAttribute('data-shop'); App.go('adminShop'); }; });
    $all('[data-person]').forEach(function (b) { b.onclick = function () { view.person = b.getAttribute('data-person'); App.go('adminStaff'); }; });
  }

  // ---------- lists ----------
  function shopRow(b) {
    var s = Biz.subscription(b), k = KINDS[s.kind];
    return U.listBtn('data-shop="' + esc(b.id) + '"', 'store', own(b.name),
      own([b.ownerName, b.ownerPhone, b.city].filter(Boolean).join(' · ')) + '<br><span>' + Biz.planName(s.kind === 'ended' ? 'free' : s.tier) + '</span> · <span>Staff: ' + (b.activeStaff || 0) + '</span>' +
      (s.ends ? '<br><span>' + (s.kind === 'ended' ? 'Ended on ' : 'Ends on ') + day(s.ends) + '.</span>' : ''), U.badge(k[0], k[1]));
  }
  function shopList(list) { return list.length ? '<div class="card list">' + list.map(shopRow).join('') + '</div>' : '<div class="empty small">Nothing here yet.</div>'; }
  function orderList(list, inShop) {
    return list.length ? '<div class="card list">' + list.map(function (o) {
      return '<div class="list-row" data-order="' + esc(o.id) + '"><span>' + (inShop ? '' : own(o.bizName) + '<br>') +
        '<span class="small muted"><span>' + Biz.planName(o.tier) + '</span>' + (o.vname ? ' ' + own(o.vname) : '') + ' · <span>' + (o.period === 'year' ? '1 year' : o.period === 'month' ? '1 month' : 'For life') + '</span> · <span>' + day(o.paidAt) + '</span><br><span>' +
        esc(o.method) + '</span>' + (o.ref ? ' · ' + own(o.ref) : '') + '</span></span>' +
        '<span style="text-align:right"><strong>' + rupees(o.amount) + '</strong><br>' + (o.refunded && o.status === 'paid' ? '<span class="small muted"><span>Refunded</span> ' + rupees(o.refunded) + '</span><br>' : '') + (o.status === 'refunded' ? U.badge('Refunded', 'exited')
          : inShop ? '<button class="btn ghost sm" data-refund="' + esc(o.id) + '">Mark refunded</button>' : U.badge('Paid', 'active')) + '</span></div>';
    }).join('') + '</div>' : '<div class="empty small">No payments yet.</div>';
  }
  function found() {
    var q = view.q.trim().toLowerCase();
    return data.shops.filter(function (b) { return [b.name, b.ownerName, b.ownerPhone, b.ownerEmail, b.city, b.type].join(' ').toLowerCase().indexOf(q) >= 0; });
  }

  // ---------- tabs ----------
  function home() {
    var n = { paid: 0, trial: 0, given: 0, ended: 0 }, week = Date.now() + 7 * Biz.DAY;
    data.shops.forEach(function (b) { n[kindOf(b)]++; });
    var soon = data.shops.filter(function (b) { var s = Biz.subscription(b); return s.kind !== 'ended' && s.ends && s.ends < week; })
      .sort(function (a, b) { return Biz.subscription(a).ends - Biz.subscription(b).ends; });
    var fresh = data.demos.filter(isNew).length;
    return (fresh ? '<div class="card list">' + U.listBtn('id="adNew"', 'phone', fresh + (fresh === 1 ? ' person wants a demo' : ' people want a demo'), 'Call or write to them') + '</div>' : '') +
      '<h2 class="section">Employers</h2><div class="card" id="adCount"><div class="kpi">' + U.kpi('Total customers', data.shops.length) + U.kpi('Active customers', data.shops.length - n.ended) + U.kpi('Inactive customers', n.ended) + '</div>' +
      '<p class="hint">Active: paying, on the free trial or given free. Inactive: the plan or the free trial is over.</p></div>' +
      '<div class="card list">' + U.kv('Paying', n.paid) + U.kv('Free trial', n.trial) + U.kv('Given free', n.given) +
      U.kv('Working staff', data.shops.reduce(function (x, b) { return x + (b.activeStaff || 0); }, 0)) +
      U.kv('Want the HR and tax add-on', data.shops.filter(function (b) { return b.extraWish; }).length) + '</div>' +
      '<h2 class="section">Money received</h2><div id="adPick"></div><div id="adMoney"></div>' +
      '<h2 class="section">Ending in 7 days</h2>' + shopList(soon);
  }
  // The first payment of each employer, by order id: from then on they are a paying customer
  function firstPaid() {
    var seen = {}, first = {};
    data.orders.slice().sort(function (a, b) { return Biz.ms(a.paidAt) - Biz.ms(b.paidAt); }).forEach(function (o) { if (!seen[o.bizId]) { seen[o.bizId] = true; first[o.id] = true; } });
    return first;
  }
  // What came in on the days chosen above it
  function money() {
    var r = Insights.chosen(), first = firstPaid(), isIn = function (v) { var t = Biz.ms(v), x = t && Rules.localDateOf(t, 330); return !!x && x >= r.from && x <= r.to; };
    var all = data.orders.filter(function (o) { return isIn(o.paidAt); }), got = all.filter(function (o) { return o.status === 'paid'; }), back = all.reduce(function (n, o) { return n + (o.status === 'refunded' ? o.amount : o.refunded || 0); }, 0);
    var fresh = got.filter(function (o) { return first[o.id]; }).length, per = function (p) { return sum(got.filter(function (o) { return o.period === p; })); };
    var row = function (k, v) { return '<div class="list-row"><span class="muted">' + k + '</span><strong>' + v + '</strong></div>'; };
    $('#adMoney').innerHTML = '<p class="small muted" style="margin:2px 0 10px">' + esc(U.fmtDate(r.from) + ' → ' + U.fmtDate(r.to)) + '</p>' +
      '<div class="card"><div class="kpi">' + U.kpi('Money received', rupees(sum(got))) + U.kpi('Payments', got.length) + U.kpi('New paying customers', fresh) + '</div></div>' +
      '<div class="card list">' + U.kv('New employers', data.shops.filter(function (b) { return isIn(b.createdAt); }).length) + U.kv('Payments from earlier customers', got.length - fresh) +
      U.kv('From monthly plans', rupees(per('month'))) + U.kv('From yearly plans', rupees(per('year'))) +
      Object.keys(Rules.PLANS).map(function (t) { var l = got.filter(function (o) { return o.tier === t; }); return l.length ? row('<span>' + Biz.planName(t) + '</span> (' + l.length + ')', rupees(sum(l))) : ''; }).join('') +
      (back ? U.kv('Refunded', rupees(back)) : '') + U.kv('Received in all, any date', rupees(sum(data.orders))) + '</div>';
  }

  // ---------- behind the bell: what happened, newest first, worked out from what the panel reads anyway ----------
  // ponytail: seen when the panel is opened; a message on a closed phone needs a push sent by the server
  function bellKey() { return 'staffkart.adminBell.' + Firebase.uid(); }
  function bellAt() { return +localStorage.getItem(bellKey()) || 0; }
  function events() {
    var now = Date.now(), first = firstPaid(), list = [], add = function (at, ico, name, what, more, to) { if (at && at <= now + 60000 && at > now - 60 * Biz.DAY) list.push({ at: at, ico: ico, name: name, what: what, more: more, to: to }); };
    var shop = function (id) { return function () { if (data.shops.some(function (b) { return b.id === id; })) { view.shop = id; App.go('adminShop'); } else show('orders'); }; };
    // waiting for an answer, so however old
    data.invites.forEach(function (m) { list.push({ at: Biz.ms(m.staff.updatedAt) || now, ico: 'mail', name: m.staff.bizName || 'Business', what: 'Asks you to join as staff', more: '', to: function () { join(m); } }); });
    data.orders.forEach(function (o) { add(Biz.ms(o.paidAt), 'rupee', o.bizName, o.status === 'refunded' ? 'Refunded' : first[o.id] ? 'New paying customer' : 'Paid again', rupees(o.amount), shop(o.bizId)); });
    data.demos.filter(isNew).forEach(function (r) { add(Biz.ms(r.at), 'phone', r.name, 'Wants a demo', '', function () { show('demos'); }); });
    data.shops.forEach(function (b) {
      var s = Biz.subscription(b);
      add(Biz.ms(b.createdAt), 'store', b.name, 'New employer registered', '', shop(b.id));
      if (s.ends) add(s.kind === 'ended' ? s.ends : s.ends - 7 * Biz.DAY, 'clock', b.name, s.kind === 'ended' ? 'The plan is over' : 'The plan ends soon', '', shop(b.id));
    });
    return list.sort(function (a, b) { return b.at - a.at; }); // all of the 60 days: many new shops must not push a payment out
  }
  // Joining is reading the rule book and accepting it, as for every staff member; first their details, if never given
  function join(m) {
    if (/^admin\./.test(location.hostname)) return U.toast('Open StaffKart on your phone or staffkart.in/app to join.');
    if (Biz.ctx().role !== 'staff' && !Biz.ctx().profile) return App.go('staffProfile');
    Staff.openInvite(m);
  }
  function renderNotices() {
    $('#app').innerHTML = U.appbar('Notifications', { back: true }) + '<div class="screen"><div id="adBody">' + U.skel() + '</div></div>';
    App.wireBar();
    load('adminNotices', function () {
      var list = events(), was = bellAt();
      try { localStorage.setItem(bellKey(), Date.now()); } catch (e) { /* no room */ }
      $('#adBody').innerHTML = list.length ? '<div class="card list" id="adNews">' + list.map(function (x, i) {
        return U.listBtn('data-ev="' + i + '"', x.ico, own(x.name), '<span>' + x.what + '</span>' + (x.more ? ' · ' + own(x.more) : '') + '<br><span>' + esc(U.fmtWhen(x.at, 330)) + '</span>', x.at > was ? U.badge('New', 'blue') : '');
      }).join('') + '</div>' : U.empty('bell', 'Nothing new', 'New customers, payments and plans that end show here.');
      $all('[data-ev]').forEach(function (b) { b.addEventListener('click', function () { list[+b.getAttribute('data-ev')].to(); }); });
    });
  }
  function shops() {
    return U.field('Search', '<input id="adFind" type="search" value="' + esc(view.q) + '" placeholder="Name, phone, email or city" />') + '<div id="adList">' + shopList(found()) + '</div>';
  }
  // ---------- people who booked a demo on the website ----------
  function isNew(r) { return r.status === 'new'; }
  function demos() {
    var list = data.demos.filter(isNew).concat(data.demos.filter(function (r) { return !isNew(r); }));
    return '<p class="small muted" style="margin-top:0">They filled in Book a demo on staffkart.in. Removed by itself after 12 months.</p>' + (list.length ? list.map(function (r) {
      var id = esc(r.id), go = function (href, ico, label, out) { return '<a href="' + esc(href) + '"' + (out ? ' target="_blank" rel="noopener"' : '') + '>' + U.icon(ico) + label + '</a>'; };
      return '<div class="card" data-demo="' + id + '"><div class="row between"><strong translate="no" style="overflow-wrap:anywhere">' + esc(r.name) + '</strong>' + (isNew(r) ? U.badge('New', 'due') : U.badge('Contacted', 'active')) + '</div>' +
        '<div class="small" translate="no" style="margin:4px 0 12px;overflow-wrap:anywhere">' + esc(r.phone) + '<br>' + esc(r.email) + '<br><span class="muted">' + day(r.at) + '</span></div>' +
        '<div class="quick">' + go('tel:+91' + r.phone, 'phone', 'Call') + go('https://wa.me/91' + r.phone, 'phoneApp', 'WhatsApp', true) + go('mailto:' + r.email, 'mail', 'Email') + '</div>' +
        '<div class="btn-row"><button class="btn ghost sm" data-demo-del="' + id + '">Remove</button><button class="btn sm' + (isNew(r) ? '' : ' ghost') + '" data-demo-mark="' + id + '">' + (isNew(r) ? 'Mark as contacted' : 'Mark as new') + '</button></div></div>';
    }).join('') : U.empty('phone', 'No one has booked a demo yet', 'New requests from the website show here.'));
  }
  function wireDemos() {
    var of = function (id) { return data.demos.filter(function (r) { return r.id === id; })[0]; };
    var fail = function (b) { return function (e) { U.busy(b, false); U.toast(U.errText(e)); }; };
    $all('[data-demo-mark]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = of(b.getAttribute('data-demo-mark')), to = isNew(r) ? 'contacted' : 'new'; U.busy(b, true);
        Biz.markDemo(r.id, to).then(function () { r.status = to; onRoute('admin', draw)(); }).catch(fail(b));
      });
    });
    $all('[data-demo-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = of(b.getAttribute('data-demo-del'));
        U.confirmBox('Remove this request?', 'Their name, number and email are deleted for good.', 'Remove', true).then(function (ok) {
          if (!ok) return;
          U.busy(b, true);
          Biz.removeDemo(r.id).then(function () { data.demos = data.demos.filter(function (x) { return x !== r; }); onRoute('admin', draw)(); }).catch(fail(b));
        });
      });
    });
  }
  // ---------- employees ----------
  // Read when first looked at, and again after 5 minutes
  function loadPeople(then, box) {
    if (people && Date.now() - people.at < 300000) { then(); return; }
    Biz.allStaff().then(function (list) { people = { at: Date.now(), list: list }; then(); })
      .catch(function (e) { if ($(box)) $(box).innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
  }
  function bizOf(p) { return data.shops.filter(function (b) { return b.id === p.bizId; })[0] || { id: p.bizId, name: p.bizName }; }
  function keyOf(p) { return p.bizId + '/' + p.id; }
  function stateOf(p) {
    var today = Rules.localDateOf(Date.now(), 330);
    if (p.status === 'exited') return p.lastWorkingDay && p.lastWorkingDay > today ? ['Leaving', 'due'] : ['Left', 'exited'];
    return p.joiningDate && p.joiningDate > today ? ['Upcoming', 'blue'] : ['Working', 'active'];
  }
  function personRow(p) {
    var s = stateOf(p);
    return U.listBtn('data-person="' + esc(keyOf(p)) + '"', 'user', own(p.name), own(bizOf(p).name) + (p.phone ? '<br>' + own(p.phone) : '') +
      (p.joiningDate ? '<br><span>' + (s[0] === 'Upcoming' ? 'Joins on ' : 'Since ') + U.fmtDate(p.joiningDate) + '</span>' : ''), U.badge(s[0], s[1]));
  }
  function personList(list) { return list.length ? '<div class="card list">' + list.map(personRow).join('') + '</div>' : '<div class="empty small">Nothing here yet.</div>'; }
  function foundPeople() {
    var q = view.who.trim().toLowerCase();
    return people.list.filter(function (p) { return [p.name, p.phone, p.email, bizOf(p).name].join(' ').toLowerCase().indexOf(q) >= 0; });
  }
  function staff() {
    return U.field('Search', '<input id="adWho" type="search" value="' + esc(view.who) + '" placeholder="Name, phone, email or business" />') + '<div id="adPeople">' + U.skel() + '</div>';
  }
  function drawPeople() {
    var list = foundPeople(), here = list.filter(function (p) { return p.status !== 'exited'; }).length;
    $('#adPeople').innerHTML = '<div class="card"><div class="kpi">' + U.kpi('Employees', list.length) + U.kpi('Working', here) + U.kpi('Left', list.length - here) + '</div></div>' + personList(list);
    wireRows();
  }
  function servedText(from, to) {
    var n = Math.max(0, Salary.monthsBetween(from, to)), y = Math.floor(n / 12), m = n % 12;
    var part = function (k, word) { return k ? k + ' ' + word + (k === 1 ? '' : 's') : ''; };
    return [part(y, 'year'), part(m, 'month')].filter(Boolean).join(' ') || 'Less than a month';
  }
  function renderPerson() {
    if (!view.person) { App.go('admin'); return; }
    $('#app').innerHTML = U.appbar('Employee', { back: true }) + '<div class="screen"><div id="adBody">' + U.skel() + '</div></div>';
    App.wireBar();
    load('adminStaff', function () {
      loadPeople(onRoute('adminStaff', function () {
        var p = people.list.filter(function (x) { return keyOf(x) === view.person; })[0];
        if (!p) { $('#adBody').innerHTML = '<div class="empty small">This employee was removed by their employer.</div>'; return; }
        drawPerson(p);
      }), '#adBody');
    });
  }
  function drawPerson(p) {
    var b = bizOf(p), s = stateOf(p), today = Rules.localDateOf(Date.now(), 330), set = Rules.settingsOf(b.settings);
    var end = p.lastWorkingDay && p.lastWorkingDay < today ? p.lastWorkingDay : today;
    var spans = (p.stints || []).slice().reverse().map(function (x) { return '<div class="list-row"><span>' + U.fmtDate(x.joinedAt) + ' – ' + U.fmtDate(x.endedAt) + '</span></div>'; }).join('');
    var others = p.email ? people.list.filter(function (x) { return x.email === p.email && keyOf(x) !== keyOf(p); }) : [];
    $('#adBody').innerHTML =
      '<div class="card"><div class="row between"><h2 translate="no" style="margin:0;overflow-wrap:anywhere">' + esc(p.name) + '</h2>' + U.badge(s[0], s[1]) + '</div>' +
      row('Phone', p.phone && '<a class="link" translate="no" href="tel:' + esc(p.phone) + '">' + esc(p.phone) + '</a>') +
      row('Email', p.email && '<a class="link" translate="no" style="overflow-wrap:anywhere" href="mailto:' + esc(p.email) + '">' + esc(p.email) + '</a>') +
      row('Joined in the app', '<span id="adJoined">…</span>') + '</div>' +
      '<h2 class="section">Works at</h2><div class="card list">' + U.listBtn('data-shop="' + esc(b.id) + '"', 'store', own(b.name), own([b.ownerName, b.ownerPhone, b.city].filter(Boolean).join(' · '))) + '</div>' +
      '<h2 class="section">Work</h2><div class="card">' +
      row(s[0] === 'Upcoming' ? 'Joins on' : 'Working since', p.joiningDate && U.fmtDate(p.joiningDate)) +
      row('Time worked', p.joiningDate && s[0] !== 'Upcoming' && '<span>' + servedText(p.joiningDate, end) + '</span>') +
      row('Last working day', p.lastWorkingDay && U.fmtDate(p.lastWorkingDay)) + row('Reason', p.exitReason && own(p.exitReason)) +
      row('Shift', U.fmtHM(p.shiftStart || set.openTime) + ' – ' + U.fmtHM(p.shiftEnd || set.closeTime)) +
      row('Weekly off', p.weekOffDay == null ? 'None' : DAYS[p.weekOffDay]) + row('Store locations', '<span id="adAt">…</span>') +
      row('Attendance', p.blocked && 'Paused: the employer needs a plan') + row('Added on', day(p.createdAt)) + '</div>' +
      (spans ? '<h2 class="section">Worked here before</h2><div class="card list">' + spans + '</div>' : '') +
      (others.length ? '<h2 class="section">Other jobs on StaffKart</h2>' + personList(others) : '');
    wireRows();
    var put = function (sel, html) { if ($(sel)) $(sel).innerHTML = html; };
    Biz.joinedAppAt(p.bizId, p.id).then(function (at) { put('#adJoined', at ? day(at) : 'Not yet'); }).catch(function (e) { put('#adJoined', esc(U.errText(e))); });
    Biz.storesOf(p.bizId).then(function (list) {
      var at = (p.storeIds || []).length ? list.filter(function (x) { return p.storeIds.indexOf(x.id) >= 0; }) : list; // none chosen: any store
      put('#adAt', at.length ? at.map(function (x) { return own(x.name); }).join('<br>') : 'No store yet');
    }).catch(function (e) { put('#adAt', esc(U.errText(e))); });
  }

  function subs() {
    var list = data.shops.filter(function (b) { return view.kind === 'all' || kindOf(b) === view.kind; })
      .sort(function (a, b) { return (Biz.subscription(a).ends || Infinity) - (Biz.subscription(b).ends || Infinity) || 0; });
    return '<div class="tabs">' + [['all', ['All']]].concat(Object.keys(KINDS).map(function (k) { return [k, KINDS[k]]; })).map(function (k) {
      return '<button data-kind="' + k[0] + '" aria-pressed="' + (view.kind === k[0]) + '"' + (view.kind === k[0] ? ' class="active"' : '') + '>' + k[1][0] + '</button>'; }).join('') + '</div>' + shopList(list);
  }
  function orders() {
    return '<div class="card list">' + U.kv('In all', rupees(sum(data.orders))) + '</div>' + orderList(data.orders) +
      '<p class="hint">Open an employer to add a payment. Payments made on the website are added by themselves.</p>';
  }
  function num(id, v, label) { return '<input id="' + id + '" type="number" inputmode="numeric" min="1" step="1" value="' + v + '" aria-label="' + esc(I18N.t(label)) + '" />'; }
  // Each size with its price and what it has, and the admin's variations of it: the same size, with another name, price and features
  var draft = null; // the variations on the screen: [{ v, tier, name, m, y, has }]
  function prices(keep) {
    var p = data.prices, all = Rules.packages(p);
    if (!draft || !keep) draft = all.filter(function (x) { return x.v; });
    var tick = function (x, id) {
      return Rules.FEATURES.map(function (f) { return '<label class="check-row"><input type="checkbox" class="cb" data-has="' + id + '" value="' + f + '"' + (x.has.indexOf(f) >= 0 ? ' checked' : '') + ' /><span>' + Owner.PLUS[f] + '</span></label>'; }).join('');
    };
    var cost = function (x, id) { return '<div class="grid2">' + U.field('₹ a month', num('adM-' + id, x.m, 'Price a month')) + U.field('₹ a year', num('adY-' + id, x.y, 'Price a year')) + '</div>'; };
    return '<form id="adPrices" novalidate><p class="hint">Tick what each plan has. To sell the same size in another way, add a variation of it with its own name, price and features.</p>' + offered().map(function (t) {
      var x = all.filter(function (q) { return q.tier === t && !q.v; })[0];
      return '<section class="card" data-size="' + t + '"><h2>' + Biz.planName(t) + '</h2>' + cost(x, t) + tick(x, t) +
        draft.filter(function (q) { return q.tier === t; }).map(function (q) {
          return '<fieldset class="variant" data-variant="' + q.v + '"><legend>Variation</legend>' + U.field('Name', '<input id="adN-' + q.v + '" maxlength="40" value="' + esc(q.name) + '" placeholder="e.g. With analytics" />') + cost(q, q.v) + tick(q, q.v) +
            '<button type="button" class="btn ghost sm" data-drop="' + q.v + '">Remove this variation</button></fieldset>';
        }).join('') + (draft.length < 15 ? '<button type="button" class="btn text" data-more="' + t + '">' + U.icon('plus') + 'Add a variation</button>' : '') + '</section>';
    }).join('') + '<div class="card">' +
      U.field('HR and tax add-on: ₹ a month for each employee', num('adExtra', p.extra, 'HR and tax add-on: ₹ a month for each employee')) +
      '<label class="check-row"><input type="checkbox" class="cb" id="adGst"' + (p.gst ? ' checked' : '') + ' /><span>Show “+ 18% GST” with every price</span></label>' +
      '<p class="hint">Turn this on only once you have a GST number.</p>' +
      '<div class="err" id="adErr" role="alert"></div><button class="btn" id="adSave">Save plans</button>' +
      '<p class="hint">Owners see the change the next time they open Plans. People who already have a plan keep its price and features until they change it.</p></div></form>';
  }
  // A whole number in a field, or null (and the field is marked)
  function whole(id, max) {
    var el = $('#' + id), v = el.value.trim(), ok = /^\d+$/.test(v) && +v >= 1 && +v <= max;
    if (ok) el.removeAttribute('aria-invalid'); else el.setAttribute('aria-invalid', 'true');
    return ok ? +v : null;
  }
  function wirePrices() {
    var has = function (id) { return $all('[data-has="' + id + '"]').filter(function (c) { return c.checked; }).map(function (c) { return c.value; }); };
    // What is typed stays while a variation is added or removed
    var again = function () {
      var kept = {}; $all('#adPrices input').forEach(function (x) { kept[x.id || x.getAttribute('data-has') + x.value] = x.type === 'checkbox' ? x.checked : x.value; });
      $('#adPrices').outerHTML = prices(true); wirePrices();
      $all('#adPrices input').forEach(function (x) { var k = x.id || x.getAttribute('data-has') + x.value; if (k in kept) { if (x.type === 'checkbox') x.checked = kept[k]; else x.value = kept[k]; } });
    };
    $all('[data-more]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.getAttribute('data-more'), v = 'v' + Date.now().toString(36);
        draft.push({ v: v, tier: t, name: '', m: +$('#adM-' + t).value || Rules.PRICES[t].m, y: +$('#adY-' + t).value || Rules.PRICES[t].y, has: has(t) });
        again(); $('#adN-' + v).focus();
      });
    });
    $all('[data-drop]').forEach(function (b) { b.addEventListener('click', function () { draft = draft.filter(function (x) { return x.v !== b.getAttribute('data-drop'); }); again(); }); });
    $('#adPrices').addEventListener('submit', function (ev) {
      ev.preventDefault();
      // Same limits as validPrices in firestore.rules
      var out = { gst: $('#adGst').checked, has: {} }, names = {}, noName = null;
      offered().forEach(function (t) { out[t] = { m: whole('adM-' + t, 100000), y: whole('adY-' + t, 1000000) }; out.has[t] = has(t); });
      out.more = draft.map(function (x) {
        var el = $('#adN-' + x.v), name = el.value.trim().replace(/\s+/g, ' '), key = x.tier + ' ' + name.toLowerCase();
        if (!name || names[key]) { el.setAttribute('aria-invalid', 'true'); noName = noName || el; } else el.removeAttribute('aria-invalid');
        names[key] = 1;
        return { v: x.v, tier: x.tier, name: name, m: whole('adM-' + x.v, 100000), y: whole('adY-' + x.v, 1000000), has: has(x.v) };
      });
      out.extra = whole('adExtra', 1000);
      var bad = $('#adPrices [aria-invalid]');
      $('#adErr').textContent = !bad ? '' : I18N.t(noName ? 'Give each variation a name of its own.' : 'Write every price in whole rupees, 1 or more.');
      if (bad) { (noName || bad).focus(); return; }
      U.busy($('#adSave'), true);
      Biz.savePlanPrices(out).then(function () { data.prices = out; draft = null; U.toast('Plans saved'); }, function (e) { if ($('#adErr')) $('#adErr').textContent = U.errText(e); })
        .then(function () { if ($('#adSave')) { U.busy($('#adSave'), false); if (!draft) again(); } });
    });
  }

  // ---------- one business ----------
  function row(label, html) { return html ? '<div class="list-row"><span class="muted">' + label + '</span><strong>' + html + '</strong></div>' : ''; }
  function renderShop() {
    if (!view.shop) { App.go('admin'); return; }
    $('#app').innerHTML = U.appbar('Employer', { back: true }) + '<div class="screen"><div id="adBody">' + U.skel() + '</div></div>';
    App.wireBar();
    load('adminShop', function () {
      var b = data.shops.filter(function (x) { return x.id === view.shop; })[0];
      if (!b) { $('#adBody').innerHTML = '<div class="empty small">This business was deleted.</div>'; return; }
      drawShop(b);
    });
  }
  function drawShop(b) {
    var s = Biz.subscription(b), k = KINDS[s.kind], set = Rules.settingsOf(b.settings);
    var text = function (v) { return v ? own(v) : ''; };
    var href = function (url, label) { return '<a class="link" target="_blank" rel="noopener" href="' + esc(url) + '">' + label + '</a>'; };
    var mine = data.orders.filter(function (o) { return o.bizId === b.id; });
    // Every plan and its variations: 'team', or 'team/v1' for a variation
    var packs = Rules.packages(data.prices), idOf = function (x) { return x.tier + (x.v ? '/' + x.v : ''); }, packAt = function (id) { return packs.filter(function (x) { return idOf(x) === id; })[0] || null; };
    var plans = function (list, sel) {
      return list.map(function (t) { return packAt(t) || { tier: t, v: '', name: '' }; }).map(function (x) { return '<option value="' + idOf(x) + '"' + (idOf(x) === sel ? ' selected' : '') + '>' + esc(Biz.packName(x.tier, x.name)) + '</option>'; }).join('');
    };
    var ids = packs.map(idOf), cur = s.tier + ((b.plan || {}).v ? '/' + b.plan.v : ''); if (cur.indexOf('/') > 0 && ids.indexOf(cur) < 0) cur = s.tier;
    var feats = function (x) { return x ? Rules.FEATURES.map(function (f) { return '<span>' + (x.has.indexOf(f) >= 0 ? '✓' : '✗') + ' <span>' + Owner.PLUS[f] + '</span></span>'; }).join('<br>') : ''; };
    var pick = offered().indexOf(s.tier) >= 0 && s.kind !== 'trial' ? s.tier : offered().filter(function (t) { return Rules.PLANS[t] >= (b.activeStaff || 0); })[0] || 'max';
    $('#adBody').innerHTML =
      '<div class="card"><div class="row between"><h2 translate="no" style="margin:0">' + esc(b.name) + '</h2>' + U.badge(k[0], k[1]) + '</div>' +
      row('Owner', text(b.ownerName)) +
      row('Phone', b.ownerPhone && '<a class="link" translate="no" href="tel:' + esc(b.ownerPhone) + '">' + esc(b.ownerPhone) + '</a>') +
      row('Email', b.ownerEmail && '<a class="link" translate="no" href="mailto:' + esc(b.ownerEmail) + '">' + esc(b.ownerEmail) + '</a>') +
      row('Business domain', esc(categoryOf(b))) + row('Type of business', text(b.type)) + row('City', text(b.city)) + row('Address', text(b.address)) +
      row('Google Maps', b.mapsUrl && href(b.mapsUrl, 'Open')) +
      row('Shop hours', U.fmtHM(set.openTime) + ' – ' + U.fmtHM(set.closeTime)) +
      row('Working staff', String(b.activeStaff || 0)) + row('Staff when they joined', String(b.staffCountDeclared || 0)) +
      row('Joined StaffKart on', day(b.createdAt)) + row('Agreed to the Terms on', b.terms && day(b.terms.at)) +
      row('Wants the add-on', b.extraWish ? '<span>Yes</span>' : '') + '</div>' +
      '<h2 class="section">Store locations</h2><div id="adStores">' + U.skel('rows') + '</div>' +
      '<h2 class="section">Subscription</h2><div class="card">' + row('Plan', Biz.planText(b)) +
      row('Free trial started on', day(b.trialStartedAt)) + row(s.kind === 'ended' ? 'Ended on' : 'Ends on', day(s.ends)) +
      '<div style="margin-top:14px">' + U.field('Give a plan for free', '<select id="adTier">' + plans(['free'].concat(ids, 'pro'), s.kind === 'ended' ? pick : cur) + '</select>') + '<p class="hint" id="adHas"></p>' +
      U.field('For how long', '<select id="adDays"><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option></select>') +
      U.field('Or through this date (optional)', '<input id="adUntil" type="date" min="' + Rules.localDateOf(Date.now(), 330) + '" />') +
      '<button class="btn secondary" id="adGive">Change plan</button></div></div>' +
      '<h2 class="section">Add a payment</h2><form class="card" id="adPay" novalidate>' +
      U.field('Plan', '<select id="apTier">' + plans(ids, s.kind === 'ended' || s.kind === 'trial' || !packAt(cur) ? pick : cur) + '</select>') + '<p class="hint" id="apHas"></p>' +
      U.field('Paid for', '<select id="apPeriod"><option value="month">1 month</option><option value="year">1 year</option></select>') +
      U.field('Amount received (₹)', num('apAmount', (packAt(cur) && s.kind !== 'trial' && s.kind !== 'ended' ? packAt(cur) : packAt(pick)).m, 'Amount received (₹)')) +
      U.field('Paid by', '<select id="apMethod">' + METHODS.map(function (m) { return '<option value="' + m + '">' + m + '</option>'; }).join('') + '</select>') +
      U.field('Payment reference (optional)', '<input id="apRef" maxlength="80" />') +
      '<p class="hint" id="apUntil"></p><div class="err" id="apErr" role="alert"></div><button class="btn" id="apSave">Save payment</button></form>' +
      '<h2 class="section">Orders</h2>' + orderList(mine, true);
    Biz.storesOf(b.id).then(function (list) {
      if (!$('#adStores')) return;
      $('#adStores').innerHTML = list.length ? '<div class="card">' + list.map(function (x) {
        return '<div class="list-row"><span>' + own(x.name) + (x.address ? '<br><span class="small muted" translate="no">' + esc(x.address) + '</span>' : '') + '</span>' +
          href('https://www.google.com/maps?q=' + x.lat + ',' + x.lng, 'Open map') + '</div>'; }).join('') + '</div>' : '<div class="empty small">No store location yet.</div>';
    }).catch(function (e) { if ($('#adStores')) $('#adStores').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });

    var until = function () { $('#apUntil').textContent = I18N.t('The plan will run until {d}.', { d: day(Biz.paidUntil(b, $('#apPeriod').value)) }); };
    var price = function () { $('#apAmount').value = packAt($('#apTier').value)[$('#apPeriod').value === 'year' ? 'y' : 'm']; until(); };
    var show = function () { $('#adHas').innerHTML = feats(packAt($('#adTier').value)); $('#apHas').innerHTML = feats(packAt($('#apTier').value)); };
    until(); show(); $('#adTier').addEventListener('change', show); $('#apTier').addEventListener('change', show);
    $('#apTier').addEventListener('change', price); $('#apPeriod').addEventListener('change', price);
    var again = function (msg) { return function () { U.toast(msg); onRoute('adminShop', renderShop)(); }; };
    $('#adPay').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var amount = whole('apAmount', 1000000);
      $('#apErr').textContent = amount ? '' : I18N.t('Write the amount in whole rupees, 1 or more.');
      if (!amount) { $('#apAmount').focus(); return; }
      U.busy($('#apSave'), true);
      Biz.recordPayment(b, { tier: packAt($('#apTier').value).tier, pack: packAt($('#apTier').value), period: $('#apPeriod').value, amount: amount, method: $('#apMethod').value, ref: $('#apRef').value.trim() })
        .then(again('Payment saved'), function (e) { if ($('#apErr')) { $('#apErr').textContent = U.errText(e); U.busy($('#apSave'), false); } });
    });
    $('#adGive').addEventListener('click', function () {
      var tier = $('#adTier').value, stop = tier === 'free';
      if (stop && (b.plan || {}).source === 'razorpay') return U.toast('This plan is paid through Razorpay and would come back by itself. To end it, refund its last payment in Razorpay.');
      (stop ? U.confirmBox('Stop this plan?', 'Their staff cannot mark attendance or apply for leave until they have a plan again.', 'Stop plan', true)
        : s.ends && s.kind !== 'ended' ? U.confirmBox('Replace the plan they have?', I18N.t('It runs until {d}. That time is not added to the new plan.', { d: day(s.ends) }), 'Replace plan')
        : Promise.resolve(true)).then(function (ok) {
        if (!ok) return;
        var days = +$('#adDays').value, until = $('#adUntil').value, lock = function (on) { $all('#adTier, #adDays, #adUntil, #adGive').forEach(function (x) { x.disabled = on; }); };
        lock(true); // until the screen is drawn again: a choice made before that would be lost
        return Biz.adminSetPlan(b.id, tier.split('/')[0], days, until, packAt(tier)).then(again('Plan updated'), function (e) { lock(false); throw e; });
      }).catch(function (e) { U.toast(U.errText(e)); });
    });
    $all('[data-refund]').forEach(function (x) {
      x.addEventListener('click', function () {
        U.confirmBox('Mark as refunded?', 'This only records it. Send the money back yourself, and change the plan above, with its date, if it should stop or end earlier.', 'Mark refunded').then(function (ok) {
          if (ok) return Biz.refundOrder(x.getAttribute('data-refund')).then(again('Marked as refunded'));
        }).catch(function (e) { U.toast(U.errText(e)); });
      });
    });
  }
  function categoryOf(b) { return I18N.t(Owner.categoryLabel(b.category)); }

  return { open: open, menu: menu, show: show, link: link, profiles: profiles, render: render, renderNotices: renderNotices, renderShop: renderShop, renderPerson: renderPerson };
})();
