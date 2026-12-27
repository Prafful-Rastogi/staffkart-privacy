/*
 * jobs.js: jobs near you. A shop is checked once, puts up one free job, and staff apply free. window.Jobs
 *
 *   staff: jobs (near me) -> job (one) -> apply; jobsMine (where each application stands); jobsMe (details, once)
 *   owner: hire -> hireCheck (papers) -> hirePost (the board) -> hirePeople (who applied; open a contact)
 *   admin: the Jobs tab of the admin panel (cities, shops to check, reports)
 *
 * A name and phone number are kept apart (contacts/) and firestore.rules opens them only when one of the shop's
 * 3 contacts is spent on that person. Nothing here shows until the admin opens a city (config/jobs).
 */
window.Jobs = (function () {
  'use strict';
  var U = window.UI, F = window.FB, $ = U.$, $all = U.$all, esc = U.esc;
  var DAY = 864e5, FREE = 3, RUNS = 30, MORE = 15;
  var WORK = { sales: 'Counter sales', helper: 'Helper', cashier: 'Cashier', delivery: 'Delivery', cook: 'Cook', tailor: 'Tailor', cleaner: 'Cleaning', guard: 'Security guard', office: 'Office work', other: 'Other work' };
  var LOOK = { sales: 'Grocery or general store', silk: 'Clothes or jewellery', cafe: 'Food', med: 'Medical store', van: 'Electronics or other goods', tailor: 'Tailor or workshop' };
  var LOOK_OF = { retail: 'sales', grocery: 'sales', wholesale: 'sales', clothing: 'silk', jewellery: 'silk', furniture: 'silk', salon: 'silk', restaurant: 'cafe', sweets: 'cafe', hotel: 'cafe', events: 'cafe', pharmacy: 'med', clinic: 'med', workshop: 'tailor', factory: 'tailor' };
  var OFF = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(function (x) { return x + ' off'; });
  var EXP = { 0: 'No experience needed', 1: '1 year or more', 3: '3 years or more' };
  var START = { 0: 'Now', 7: 'In 7 days', 15: 'In 15 days', 30: 'In a month' };
  var PREF = { both: ['phone', 'Call or WhatsApp'], wa: ['phoneApp', 'WhatsApp only'], me: ['user', 'I call the shop'] };
  var PAPER = { licence: 'Shop licence', gst: 'GST', fssai: 'FSSAI', udyam: 'Udyam' };
  var WHY = { money: 'They asked me for money', differs: 'The pay or hours are different', fake: 'The job is fake or already filled', behaved: 'They behaved badly', noshow: 'Did not come or did not answer' };
  var STAND = { opened: ['Opened', 'blue'], interview: ['Interview', 'blue'], hired: ['Hired', 'active'], no: ['Not selected', 'exited'] };

  function db() { return Firebase.db(); }
  function d(p) { return F.doc(db(), p); }
  function c(p) { return F.collection(db(), p); }
  function me() { return Firebase.uid(); }
  function rows(s) { return s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); }); }
  function go(r, o) { App.go(r, o); }
  function on(r, fn) { return function (x) { if (App.state.route === r) fn(x); }; } // the screen may have changed while it loaded
  function own(s) { return '<span translate="no">' + esc(s) + '</span>'; }
  function opts(map, sel) { return Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (String(sel) === k ? ' selected' : '') + '>' + map[k] + '</option>'; }).join(''); }
  function title(s) { return s.replace(/(^|\s)\S/g, function (x) { return x.toUpperCase(); }); }
  function pay(j) { return U.money(j.payFrom) + ' to ' + U.money(j.payTo); }
  function k(n) { return '₹' + Math.round(n / 1000) + 'k'; }
  function hm(s) { var p = s.split(':'); return +p[0] + p[1] / 60; }
  function fail(b, box) { return function (e) { U.busy(b, false); var t = U.errText(e); if (box && $(box)) $(box).textContent = I18N.t(t); else U.toast(t); }; }

  // ---------- where jobs are open ----------
  var cities = null;
  function openCities(again) {
    if (cities && cities.length && !again) return Promise.resolve(cities);
    if (!Firebase.isSignedIn()) return citiesBefore();
    return F.getDoc(d('config/jobs')).then(function (s) { return (cities = (s.exists() && s.data().cities) || []); });
  }
  // On the first screen, before signing in: one plain request. Opening the database there would start it while the
  // phone still waits for its proof that this is the real app (Firebase App Check), and it would think it is offline
  function citiesBefore() {
    var emu = window.__EMULATOR__, db = 'projects/' + (emu ? emu.projectId : FIREBASE_CONFIG.projectId) + '/databases/(default)/documents';
    return fetch((emu ? 'http://' + emu.host + ':' + emu.firestore : 'https://firestore.googleapis.com') + '/v1/' + db + ':batchGet', { method: 'POST', body: JSON.stringify({ documents: [db + '/config/jobs'] }) })
      .then(function (r) { return r.json(); }).then(function (r) {
        var x = r[0] && r[0].found; // only whether there are any: read again after signing in
        return ((x && x.fields.cities && x.fields.cities.arrayValue.values) || []).map(function (v) { return v.stringValue; });
      });
  }
  // A way in, on screens that are there anyway; nothing while no city is open
  function entry(sel, html, route) {
    var put = function (l) {
      var el = $(sel); if (!l.length || !el) return;
      el.innerHTML = html; $('button', el).addEventListener('click', typeof route === 'function' ? route : function () { go(route); });
    };
    if (cities && cities.length) return put(cities); // known already: at once, so that no row moves under a finger
    openCities().then(put).catch(function () { /* offline: asked again on the next screen */ });
  }
  function seekEntry(sel, fn) {
    entry(sel, '<button type="button" class="card choice" data-seek><span class="choice-ico">' + U.icon('briefcase') + '</span><span><span class="choice-title">I am looking for a job</span>' +
      '<span class="small muted">See shops near you that need staff. Always free for you.</span></span>' + U.chev() + '</button>', fn || 'jobs');
  }

  // ---------- parts ----------
  function cover(j, wanted, actions, tall) {
    return '<div class="jb-cover' + (tall ? ' tall' : '') + '" style="--sky:' + Art.sky(j.art) + '"><div id="jbBoard">' + Art.front(j.art, j.shop, wanted) + '</div>' + (actions || '') + '</div>';
  }
  function board(j) { return [WORK[j.work], pay(j)]; }
  var BACK = '<button class="icon-btn" data-act="back" aria-label="Back">' + U.icon('back') + '</button>';
  function when(j) {
    var a = hm(j.open), b = hm(j.close), n = (b - a + 24) % 24 || 24, from = Math.max(0, (a - 6) / .18), w = b > a ? Math.min(100 - from, (b - a) / .18) : 100 - from;
    return '<div class="jb-when"><div class="jb-bar"><i style="left:' + from + '%;width:' + Math.max(48, w) + '%"><b>' + U.fmtHM(j.open) + '</b><b>' + U.fmtHM(j.close) + '</b></i></div>' +
      '<div class="jb-week" aria-hidden="true">' + [1, 2, 3, 4, 5, 6, 0].map(function (x) { return '<span class="' + (x === j.off ? 'off' : '') + '">' + U.DOW[x].slice(0, I18N.isHi() ? 9 : 1) + '</span>'; }).join('') + '</div>' +
      '<div class="small muted"><span>' + Math.round(n * 10) / 10 + ' hours a day</span> · <span>' + (j.off < 0 ? 'Weekly off is agreed with you' : OFF[j.off]) + '</span></div></div>';
  }
  var NEVER = '<div class="jb-note warn">' + U.icon('shield') + '<div><b>Never pay for a job.</b> <span>No shop on StaffKart may ask you for a fee, deposit, uniform or training money. If one does, report it.</span></div></div>';
  function checked() { return '<span class="jb-ok">' + U.icon('checkCircle') + 'Shop checked by StaffKart</span>'; }
  function reportModal(about, kind, why) {
    U.openModal('What is wrong?', '<div class="card list flat">' + Object.keys(WHY).filter(function (x) { return kind === 'job' ? x !== 'noshow' : x === 'noshow' || x === 'behaved' || x === 'fake'; }).map(function (x) {
      return '<button class="list-btn" data-why="' + x + '"><span class="label">' + (kind === 'person' && x === 'fake' ? 'The details are not true' : WHY[x]) + '</span>' + U.chev() + '</button>'; }).join('') + '</div>' +
      '<p class="small muted">' + (kind === 'job' ? 'The shop is not told who reported it.' : 'The person is not told who reported it.') + '</p><div class="err" id="rpErr" role="alert"></div>', function (m) {
      $all('[data-why]', m).forEach(function (b) {
        b.addEventListener('click', function () {
          b.disabled = true;
          report(about, kind, b.getAttribute('data-why')).then(function () { U.closeModal(); U.toast('Thank you. We will look at it.'); if (kind === 'job') { list = null; go('jobs'); } })
            .catch(function (e) { b.disabled = false; $('#rpErr').textContent = I18N.t(e && e.code === 'permission-denied' ? 'You have reported this already.' : U.errText(e)); });
        });
      });
    });
  }
  async function report(about, kind, why) {
    var r = { uid: me(), about: about, kind: kind, why: why, at: F.serverTimestamp() }, ref = d('reports/' + about + '_' + me());
    if (kind !== 'job') return F.setDoc(ref, r);
    await F.runTransaction(db(), async function (tx) {
      var j = null; try { j = await tx.get(d('jobs/' + about)); } catch (e) { /* taken down meanwhile: the report still goes */ }
      tx.set(ref, r);
      if (j && j.exists()) tx.update(j.ref, { reports: j.data().reports + 1, status: j.data().reports + 1 >= 2 ? 'hidden' : j.data().status });
    });
    hide(about);
  }

  // ================= STAFF =================
  var list = null, view = { km: 5, work: '', id: null, then: null }, mine = null, seeker;
  function hidden() { try { return JSON.parse(localStorage.getItem('staffkart.jobsHidden.' + me()) || '[]'); } catch (e) { return []; } }
  function hide(id) { localStorage.setItem('staffkart.jobsHidden.' + me(), JSON.stringify([id].concat(hidden()).slice(0, 200))); }
  function place() { try { return JSON.parse(localStorage.getItem('staffkart.jobsAt.' + me()) || 'null'); } catch (e) { return null; } }
  // Jobs keep their place only to about a kilometre, so whole kilometres are all that can be said
  function kmOf(j) { var p = place(); return p ? Math.max(1, Math.round(Device.distanceM(p.lat, p.lng, j.lat, j.lng) / 1000)) : null; }
  function bearing(j) { var p = place(); return Math.atan2((j.lng - p.lng) * Math.cos(p.lat * Math.PI / 180), j.lat - p.lat) * 180 / Math.PI; }

  // ponytail: reads up to 300 live jobs and measures on the phone; search by area cell once a city has more
  async function loadJobs() {
    var r = await Promise.all([F.getDocs(F.query(c('jobs'), F.where('status', '==', 'live'), F.limit(300))), loadMine()]);
    list = rows(r[0]).filter(function (j) { return Biz.ms(j.until) > Date.now(); });
    list.at = Date.now();
  }
  async function loadMine() {
    mine = rows(await F.getDocs(F.query(c('applications'), F.where('uid', '==', me())))).sort(function (a, b) { return (Biz.ms(b.at) || 0) - (Biz.ms(a.at) || 0); });
  }
  function applied(id) { return (mine || []).filter(function (a) { return a.jobId === id; })[0]; }
  function found(reach) {
    var no = hidden();
    return (list || []).filter(function (j) { return no.indexOf(j.id) < 0 && (!view.work || j.work === view.work) && (kmOf(j) == null || kmOf(j) <= reach); })
      .sort(function (a, b) { return (kmOf(a) || 0) - (kmOf(b) || 0) || Biz.ms(b.at) - Biz.ms(a.at); });
  }
  function pins(l, reach) {
    var put = [];
    return '<div class="jb-map">' + Art.streets() + '<span class="jb-you" aria-hidden="true"></span>' + l.map(function (j) {
      var s = Art.spot(kmOf(j), bearing(j), reach); s[1] = Math.max(16, s[1]);
      if (put.length > 7 || put.some(function (o) { return Math.abs(o[0] - s[0]) < 16 && Math.abs(o[1] - s[1]) < 13; })) return '';
      put.push(s);
      return '<button class="jb-pin" translate="no" data-job="' + esc(j.id) + '" style="left:' + s[0] + '%;top:' + s[1] + '%;animation-delay:' + put.length * 50 + 'ms" aria-label="' + esc(WORK[j.work] + ', ' + j.shop + ', ' + pay(j)) + '">' + k(j.payTo) + '</button>';
    }).join('') + '</div>';
  }
  function card(j) {
    var km = kmOf(j);
    return '<button class="jb-job" data-job="' + esc(j.id) + '"><span class="jb-pic">' + Art.front(j.art, j.shop) + (km == null ? '' : '<span class="jb-km">' + km + ' km</span>') +
      (applied(j.id) ? '<span class="jb-done">' + U.icon('check') + 'Applied</span>' : '') + '</span><span class="jb-body"><span class="ti">' + WORK[j.work] + '</span><span class="muted" translate="no">' + esc(j.area) + '</span>' +
      '<span class="pay">' + pay(j) + '</span><span class="bits"><span>' + U.icon('clock') + '<span>' + U.fmtHM(j.open) + ' to ' + U.fmtHM(j.close) + '</span></span>' +
      (j.off < 0 ? '' : '<span>' + U.icon('calOff') + '<span>' + OFF[j.off] + '</span></span>') + '</span></span></button>';
  }
  // Someone who looks for work and works nowhere: the app opens on the jobs again
  function seeking() { return localStorage.getItem('staffkart.jobsSeek') === me(); }
  function renderJobs() {
    if (Biz.ctx().role === 'none') localStorage.setItem('staffkart.jobsSeek', me());
    if (list && Date.now() - list.at < 120000) return drawJobs();
    $('#app').innerHTML = '<div class="jb-near"><div class="over">' + U.MENU + '<h1>Jobs near you</h1></div></div><div class="jb-lift">' + U.skel() + '</div>'; App.wireBar();
    loadJobs().then(on('jobs', drawJobs)).catch(on('jobs', function (e) { $('.jb-lift').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div><button class="btn ghost" id="jbAgain">Try again</button>'; $('#jbAgain').addEventListener('click', renderJobs); }));
  }
  var REACH = [[2, '2 km'], [5, '5 km'], [10, '10 km'], [999, 'City']];
  function drawJobs() {
    var p = place(), reach = p ? view.km : 999, l = found(reach), further = '';
    if (!l.length && p) REACH.some(function (r) { if (r[0] <= reach || !found(r[0]).length) return false; reach = r[0]; l = found(reach); further = '<p class="small muted">Nothing that close, so these are a little further.</p>'; return true; });
    var kinds = Object.keys(WORK).filter(function (w) { return w === view.work || list.some(function (j) { return j.work === w; }); });
    var shown = l.slice(0, 60);
    $('#app').innerHTML = '<section class="jb-near"><div class="over">' + U.MENU + '<h1>' + (l.length === 1 ? '1 job' : l.length + ' jobs') + (reach < 999 ? ' within ' + reach + ' km' : ' in your city') + '</h1><p>Applying is always free for you.</p></div>' +
      (p ? pins(l, reach < 999 ? reach : 15) + '<div class="jb-reach" role="group" aria-label="Distance">' + REACH.map(function (r) { return '<button data-km="' + r[0] + '" aria-pressed="' + (r[0] === view.km) + '">' + r[1] + '</button>'; }).join('') + '</div>'
        : '<div class="jb-ask"><p>Your phone tells the app roughly where you are, to sort jobs by distance. It stays on this phone.</p><button class="btn" id="jbHere">' + U.icon('pin') + 'Show jobs near me</button><div class="err" id="jbHereErr" role="alert"></div></div>') + '</section>' +
      '<section class="jb-lift">' + (kinds.length > 1 ? '<div class="jb-chips" role="group" aria-label="Kind of work"><button data-work="" aria-pressed="' + !view.work + '">All</button>' + kinds.map(function (w) {
        return '<button data-work="' + w + '" aria-pressed="' + (view.work === w) + '">' + WORK[w] + '</button>'; }).join('') + '</div>' : '') + further +
      (shown.length ? shown.map(card).join('') : '<div class="card">' + U.empty('briefcase', 'No jobs here yet', 'Shops near you can put up a job any day. Look again soon.') + '</div>') + '</section>';
    App.wireBar();
    $all('[data-km]').forEach(function (b) { b.addEventListener('click', function () { view.km = +b.getAttribute('data-km'); drawJobs(); }); });
    $all('[data-work]').forEach(function (b) { b.addEventListener('click', function () { var x = $('.jb-chips').scrollLeft; view.work = b.getAttribute('data-work'); drawJobs(); if ($('.jb-chips')) $('.jb-chips').scrollLeft = x; }); });
    $all('[data-job]').forEach(function (b) { b.addEventListener('click', function () { view.id = b.getAttribute('data-job'); go('job'); }); });
    if ($('#jbHere')) $('#jbHere').addEventListener('click', function () {
      var b = this; U.busy(b, true, 'Finding you…');
      Device.roughPosition().then(function (x) { localStorage.setItem('staffkart.jobsAt.' + me(), JSON.stringify({ lat: Math.round(x.lat * 1000) / 1000, lng: Math.round(x.lng * 1000) / 1000 })); on('jobs', drawJobs)(); }).catch(fail(b, '#jbHereErr'));
    });
  }
  function jobNow() { return (list || []).filter(function (j) { return j.id === view.id; })[0]; }
  function renderJob() {
    var j = jobNow(); if (!j) { App.state.route = 'jobs'; return renderJobs(); }
    var km = kmOf(j), a = applied(j.id);
    $('#app').innerHTML = cover(j, board(j), BACK) + '<section class="jb-lift white"><h1 class="jb-big">' + WORK[j.work] + '</h1><p class="jb-at" translate="no">' + esc(j.shop) + ', ' + esc(j.area) + '</p>' + checked() +
      '<div class="jb-money"><b>' + pay(j) + '</b><span>a month</span></div>' + when(j) +
      '<div class="jb-duo"><div><b>' + j.people + '</b><span>' + (j.people === 1 ? 'person needed' : 'people needed') + '</span></div><div><b>' + (km == null ? own(title(j.city)) : 'About ' + km + ' km') + '</b><span>' + (km == null ? 'the city' : 'from you') + '</span></div></div>' +
      '<h2 class="section">The work</h2><p translate="no" class="jb-text">' + esc(j.note) + '</p><p class="jb-need">' + U.icon('briefcase') + '<span>' + EXP[j.exp] + '</span></p>' +
      '<p class="small muted">You get the exact address when the shop opens your contact.</p>' + NEVER +
      '<div class="card list flat">' + U.listBtn('id="jbHide"', 'xCircle', 'Do not show me this shop') + U.listBtn('id="jbReport"', 'alertCircle', 'Report this job') + '</div>' +
      '<div class="jb-foot">' + (a ? '<button class="btn ghost" id="jbSee">Applied. See where it stands</button>' : '<button class="btn big" id="jbApply">Apply free</button>') + '</div></section>';
    App.wireBar();
    $('#jbHide').addEventListener('click', function () { hide(j.id); U.toast('This shop is not shown to you any more'); go('jobs'); });
    $('#jbReport').addEventListener('click', function () { reportModal(j.id, 'job'); });
    if (a) $('#jbSee').addEventListener('click', function () { go('jobsMine'); });
    else $('#jbApply').addEventListener('click', function () {
      var b = this; U.busy(b, true);
      readSeeker().then(function (s) { U.busy(b, false); if (s) applyModal(j, s); else { view.then = 'job'; go('jobsMe'); } }).catch(fail(b));
    });
  }
  async function readSeeker() {
    if (seeker === undefined || (seeker && seeker.uid !== me())) { var s = await F.getDoc(d('seekers/' + me())); seeker = s.exists() ? Object.assign({ uid: me() }, s.data()) : null; }
    return seeker;
  }
  function did(s) { return s.did === 'none' ? 'New to work' : WORK[s.did] + ', ' + (s.years === 1 ? '1 year' : s.years + ' years'); }
  function applyModal(j, s) {
    var km = kmOf(j);
    U.openModal('Apply for this job?', '<div class="jb-sees"><strong>The shop sees now</strong><ul><li>' + did(s) + '</li>' + (km == null ? '' : '<li>About ' + km + ' km away</li>') + '<li>You expect ' + pay(s) + '</li><li>You can start: ' + START[s.start] + '</li></ul></div>' +
      '<div class="jb-sees"><strong>Only if it opens your contact</strong><ul><li>' + (s.pref === 'me' ? 'Your name and photo. You call the shop, so it does not get your number.' : 'Your name, photo and phone number') + '</li></ul></div>' +
      '<label class="check-row" style="margin:16px 0 12px"><input type="checkbox" class="cb" id="apAdult" /> <span>I am 18 years or older.</span></label><label class="check-row"><input type="checkbox" class="cb" id="apOk" /> <span>This shop may see these details to contact me about this job.</span></label>' +
      '<div class="err" id="apErr" role="alert"></div><button class="btn" id="apSend" disabled>Send my application</button><button class="btn text" id="apEdit">Change my details</button>', function () {
      ['#apAdult', '#apOk'].forEach(function (x) { $(x).addEventListener('change', function () { $('#apSend').disabled = !($('#apAdult').checked && $('#apOk').checked); }); });
      $('#apEdit').addEventListener('click', function () { view.then = 'job'; go('jobsMe'); });
      $('#apSend').addEventListener('click', function () {
        var b = this; U.busy(b, true, 'Sending…');
        apply(j, s).then(function () { go('jobsMine'); U.toast('Application sent'); }).catch(function (e) {
          if (e && (e.code === 'permission-denied' || e.message === 'gone')) { list = null; e = new Error('This job has been filled or taken down.'); }
          fail(b, '#apErr')(e); if ($('#apErr')) b.disabled = false;
        });
      });
    });
  }
  async function apply(j, s) {
    if (!navigator.onLine) throw new Error('offline');
    var id = j.id + '_' + me(), pic = null;
    try { pic = await Biz.fileOf(me(), 'photo'); } catch (e) { /* none */ }
    var person = { uid: me(), name: s.name, pref: s.pref, at: F.serverTimestamp() };
    if (s.pref !== 'me') person.phone = s.phone;
    if (pic && pic.data.length < 100000 && Biz.picture(pic.data)) person.photo = pic.data;
    await F.runTransaction(db(), async function (tx) {
      var now = await tx.get(d('jobs/' + j.id)); if (!now.exists() || now.data().status !== 'live') throw new Error('gone');
      tx.update(now.ref, { applied: now.data().applied + 1 });
      tx.set(d('applications/' + id), { uid: me(), jobId: j.id, work: now.data().work, shop: j.shop, area: now.data().area, did: s.did, years: s.years, payFrom: s.payFrom, payTo: s.payTo, km: kmOf(j), start: s.start,
        status: 'sent', opened: false, adult: true, at: F.serverTimestamp() });
      tx.set(d('contacts/' + id), person);
    });
    await loadMine().catch(function () { mine = null; });
  }
  async function takeBack(a) {
    await F.runTransaction(db(), async function (tx) {
      var j = null; try { j = await tx.get(d('jobs/' + a.jobId)); } catch (e) { /* taken down */ }
      if (j && j.exists()) tx.update(j.ref, { applied: j.data().applied - 1 });
      tx.delete(d('contacts/' + a.id)); tx.delete(d('applications/' + a.id));
    });
    mine = mine.filter(function (x) { return x !== a; });
  }

  // Asked once, before the first application
  function renderMe() {
    $('#app').innerHTML = U.appbar('My job details', view.then ? { back: true } : { menu: true, me: false }) + '<div class="screen">' + U.skel() + '</div>'; App.wireBar();
    Promise.all([readSeeker(), Biz.ctx().profile ? Biz.ctx().profile : Biz.myProfile().catch(function () { return null; })]).then(on('jobsMe', function (r) {
      var p = r[1] || {}, s = r[0] || { name: p.name || Firebase.displayName() || '', phone: p.phone || '', did: p.fresher ? 'none' : 'sales', years: 1, payFrom: '', payTo: '', start: 0, pref: 'both' };
      $('.screen').innerHTML = (r[0] ? '' : '<p class="small muted" style="margin-top:0">Fill this once. It is used each time you apply.</p>') + '<div class="card">' +
        U.field('Your name', '<input id="skName" maxlength="80" autocomplete="name" value="' + esc(s.name) + '" />') +
        U.field('Mobile number', '<div class="prefixed"><span>+91</span><input id="skPhone" type="tel" inputmode="numeric" maxlength="18" autocomplete="tel-national" value="' + esc(s.phone) + '" /></div>', 'A shop sees it only if it opens your contact.') +
        U.field('Which work have you done?', '<select id="skDid"><option value="none"' + (s.did === 'none' ? ' selected' : '') + '>None yet, I am new to work</option>' + opts(WORK, s.did) + '</select>') +
        '<div id="skYearsBox">' + U.field('For how many years?', '<input id="skYears" inputmode="numeric" maxlength="2" value="' + (s.years || 1) + '" />') + '</div>' +
        '<div class="grid2">' + U.field('Pay you expect, from', '<input id="skFrom" inputmode="numeric" maxlength="7" placeholder="12000" value="' + s.payFrom + '" />') + U.field('Up to', '<input id="skTo" inputmode="numeric" maxlength="7" placeholder="15000" value="' + s.payTo + '" />') + '</div><div class="ferr" id="skPayErr" role="alert"></div>' +
        U.field('When can you start?', '<select id="skStart">' + opts(START, s.start) + '</select>') + '</div>' +
        '<div class="card"><h2>How may a shop contact you?</h2><div class="jb-ways" role="radiogroup" aria-label="How may a shop contact you?">' + Object.keys(PREF).map(function (x) {
          return '<button type="button" role="radio" data-pref="' + x + '" aria-checked="' + (s.pref === x) + '">' + U.icon(PREF[x][0]) + '<span>' + PREF[x][1] + '</span></button>'; }).join('') + '</div></div>' +
        '<div class="jb-note">' + U.icon('eye') + '<div><b>Working somewhere now?</b> <span>The shop you work at on StaffKart is never told that you are looking.</span></div></div>' +
        '<div class="err" id="skErr" role="alert"></div><button class="btn" id="skSave">Save</button>';
      var years = function () { $('#skYearsBox').hidden = $('#skDid').value === 'none'; }; years();
      $('#skDid').addEventListener('change', years);
      $all('[data-pref]').forEach(function (b) { b.addEventListener('click', function () { $all('[data-pref]').forEach(function (x) { x.setAttribute('aria-checked', x === b); }); }); });
      var spec = [['#skName', Rules.checkName], ['#skPhone', Rules.checkPhone, { empty: 'Enter your mobile number.' }]]; U.liveCheck(spec); clears([['#skFrom', '#skPayErr'], ['#skTo', '#skPayErr']]);
      $('#skSave').addEventListener('click', function () {
        var b = this, ok = U.checkFields(spec), wage = payOf('#skFrom', '#skTo', '#skPayErr'); if (!ok || !wage) return;
        var v = { name: ok['#skName'], phone: ok['#skPhone'], did: $('#skDid').value, years: $('#skDid').value === 'none' ? 0 : Math.max(0, Math.min(50, parseInt($('#skYears').value, 10) || 0)), payFrom: wage[0], payTo: wage[1],
          start: +$('#skStart').value, pref: $('[data-pref][aria-checked="true"]').getAttribute('data-pref') };
        U.busy(b, true, 'Saving…');
        F.setDoc(d('seekers/' + me()), Object.assign({ updatedAt: F.serverTimestamp() }, v)).then(function () {
          seeker = Object.assign({ uid: me() }, v); var to = view.then, j = jobNow(); view.then = null;
          go(to || 'jobs'); if (to && j && !applied(j.id)) applyModal(j, seeker); else U.toast('Saved');
        }).catch(fail(b, '#skErr'));
      });
    })).catch(on('jobsMe', function (e) { $('.screen').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; }));
  }
  // Two amounts, or null with the reason under them
  function clears(pairs) { pairs.forEach(function (x) { $(x[0]).addEventListener('input', function () { $(x[1]).textContent = ''; }); }); }
  function payOf(a, b, err) {
    var x = +$(a).value.replace(/[,\s₹]/g, ''), y = +$(b).value.replace(/[,\s₹]/g, ''), whole = function (n) { return Math.round(n) === n && n >= 1000 && n <= 500000; };
    var msg = !whole(x) || !whole(y) ? 'Enter the pay for a month in rupees, like 12000.' : y < x ? 'The second amount must be the same or higher.' : '';
    $(err).textContent = msg ? I18N.t(msg) : ''; if (msg) { $(a).focus(); return null; }
    return [x, y];
  }

  function renderMine() {
    var draw = function () {
      $('.screen').innerHTML = mine.length ? mine.map(function (a) {
        var at = { sent: 0, opened: 1, interview: 2, hired: 3, no: -1 }[a.status], m = a.meet && a.meet.split('T'), art = (list || []).filter(function (j) { return j.id === a.jobId; })[0];
        return '<div class="jb-job" data-app="' + esc(a.id) + '">' + (art ? '<span class="jb-pic low">' + Art.front(art.art, a.shop) + '</span>' : '') + '<div class="jb-body"><span class="ti">' + WORK[a.work] + '</span><span class="muted" translate="no">' + esc(a.shop) + ', ' + esc(a.area) + '</span>' +
          (at < 0 ? '<p>' + U.badge('Not selected', 'exited') + '</p><p class="small muted">Not this time. Other shops near you are looking too.</p>'
            : '<div class="jb-path" style="--at:' + at / 3 + '">' + ['Sent', 'Contact opened', 'Interview', 'Hired'].map(function (t, i) { return '<span class="' + (i <= at ? 'on' : '') + '"><i>' + U.icon('check') + '</i><span>' + t + '</span></span>'; }).join('') + '</div>') +
          (at === 2 && m ? '<div class="jb-date"><span class="leaf" aria-hidden="true"><small>' + U.MON[+m[0].slice(5, 7) - 1] + '</small><b>' + +m[0].slice(8) + '</b></span><div><strong>' + U.fmtDay(m[0]) + '</strong><div>' + U.fmtHM(m[1]) + '</div></div></div>' : '') +
          (a.opened && at >= 0 && a.call ? '<div class="jb-call"><div class="small muted">The shop</div>' + (a.call.address ? '<div translate="no">' + esc(a.call.address) + '</div>' : '') + (a.call.phone ? '<div class="quick"><a href="tel:+91' + esc(a.call.phone) + '">' + U.icon('phone') + 'Call the shop</a></div>' : '') + '</div>' : '') +
          (a.opened ? '<button class="btn text" data-wrong="' + esc(a.jobId) + '">Something wrong? Report it</button>' : at < 0 ? '' : '<button class="btn text danger" data-undo="' + esc(a.id) + '">Take back my application</button>') + '</div></div>';
      }).join('') : '<div class="card">' + U.empty('briefcase', 'No applications yet', 'Pick a job near you. It is free.') + '<button class="btn" id="jbFind">See jobs</button></div>';
      if ($('#jbFind')) $('#jbFind').addEventListener('click', function () { go('jobs'); });
      $all('[data-wrong]').forEach(function (b) { b.addEventListener('click', function () { reportModal(b.getAttribute('data-wrong'), 'job'); }); });
      $all('[data-undo]').forEach(function (b) {
        b.addEventListener('click', function () {
          var a = mine.filter(function (x) { return x.id === b.getAttribute('data-undo'); })[0];
          U.confirmBox('Take back your application?', 'The shop will no longer see it.', 'Take back', true, 'Keep it').then(function (ok) {
            if (!ok) return; U.busy(b, true);
            takeBack(a).then(function () { U.toast('Taken back'); on('jobsMine', draw)(); }).catch(function (e) { U.busy(b, false); if (e && e.code === 'permission-denied') { U.toast('The shop has just opened your contact.'); return renderMine(); } U.toast(U.errText(e)); });
          });
        });
      });
    };
    $('#app').innerHTML = U.appbar('My applications', { menu: true, me: false }) + '<div class="screen">' + U.skel() + '</div>'; App.wireBar();
    (list ? loadMine() : loadJobs()).then(on('jobsMine', draw)).catch(on('jobsMine', function (e) { $('.screen').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; }));
  }

  // ================= OWNER =================
  var shop = { check: null, job: null, people: [], at: 0, uid: null };
  async function loadShop() {
    var s = await F.getDoc(d('shopChecks/' + me())), out = { check: s.exists() ? s.data() : null, job: null, people: [], at: Date.now(), uid: me() };
    var id = out.check && out.check.jobs[0];
    if (id) {
      var r = await Promise.all([F.getDoc(d('jobs/' + id)), F.getDocs(F.query(c('applications'), F.where('jobId', '==', id)))]);
      if (r[0].exists()) out.job = Object.assign({ id: id }, r[0].data());
      out.people = rows(r[1]).sort(function (a, b) { return (a.status === 'no') - (b.status === 'no') || (a.km || 99) - (b.km || 99) || Biz.ms(a.at) - Biz.ms(b.at); });
    }
    shop = out;
  }
  function left() { return Math.max(0, FREE - ((shop.check || {}).opened || 0)); }
  function waiting() { return shop.uid === me() ? shop.people.filter(function (a) { return a.status === 'sent'; }).length : 0; }
  // Home: who applied and has no answer yet. Read when Home opens, at most every 5 minutes
  function homeRow() {
    if (shop.uid !== me() || Date.now() - shop.at > 300000) {
      shop = { check: null, job: null, people: [], at: Date.now(), uid: me() };
      openCities().then(function (l) { return l.length ? loadShop().then(function () { if (waiting()) Biz.emit('jobs'); }) : null; }).catch(function () { /* offline */ });
    }
    var n = waiting();
    return n ? U.listBtn('data-go="hirePeople"', 'briefcase', n === 1 ? '1 person wants to work with you' : n + ' people want to work with you', 'See who applied') : '';
  }
  function ticket(more) {
    var n = left();
    return '<div class="jb-ticket"><div class="stub"><b>' + n + '</b></div><div class="t"><b>' + (n === 1 ? 'free contact left' : 'free contacts left') + '</b><span>' + more + '</span><span class="holes" aria-hidden="true">' +
      [1, 2, 3].map(function (i) { return '<i class="' + (i > n ? 'cut' : '') + '"></i>'; }).join('') + '</span></div></div>';
  }
  function daysLeft(j) { return Math.max(0, Math.ceil((Biz.ms(j.until) - Date.now()) / DAY)); }
  function loadThen(route, bar, draw) {
    $('#app').innerHTML = U.appbar(bar, { back: true, me: false }) + '<div class="screen">' + U.skel() + '</div>'; App.wireBar();
    loadShop().then(on(route, draw)).catch(on(route, function (e) { $('.screen').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; }));
  }
  function renderHire() { loadThen('hire', 'Hiring', drawHire); }
  function drawHire() {
    var ck = shop.check, j = shop.job, name = (Biz.cache.biz || {}).name || '', pic = j || { art: look(), shop: name };
    var st = !ck ? 'new' : ck.status === 'blocked' ? 'blocked' : ck.status === 'back' ? 'back' : !j ? 'write' : j.status === 'closed' || (j.status === 'live' && !daysLeft(j)) ? 'over' : j.status;
    var head = { new: ['Need someone at your shop?', 'Put up a job free. Staff near you apply, and you choose who to call.'], back: ['Your papers need another look', ''], blocked: ['Jobs are closed for your shop', 'Write to us from Help if you think this is a mistake.'],
      write: ['Now write your board', 'Say who you need and what you pay.'], over: ['This job is over', 'Your free job is used. Passes for more jobs open soon.'], review: ['We are checking your shop', 'Your job goes live by itself once that is done.'],
      hidden: ['Your job is hidden for now', 'Someone reported it. We are looking at it.'], live: ['Your board is out', ''] }[st];
    var count = function (x) { return shop.people.filter(function (a) { return x.indexOf(a.status) >= 0; }).length; };
    $('#app').innerHTML = cover(pic, j ? board(j) : ['Post your job', 'First one free'], BACK, true) + '<section class="jb-lift"><h1 class="jb-big">' + head[0] + '</h1><p class="muted" style="margin:6px 0 0">' +
      (st === 'live' ? daysLeft(j) === 1 ? 'Staff near you can see it. 1 day left.' : 'Staff near you can see it. ' + daysLeft(j) + ' days left.' : st === 'back' ? own(ck.note || '') : head[1]) + '</p>' +
      (j && st !== 'review' ? '<button class="jb-funnel" data-go="hirePeople">' + [['Applied', shop.people.length], ['Opened', count(['opened', 'interview', 'hired'])], ['Interview', count(['interview', 'hired'])], ['Hired', count(['hired'])]].map(function (x) {
        return '<span class="' + (x[1] ? 'on' : '') + '"><b>' + x[1] + '</b><span>' + x[0] + '</span></span>'; }).join('') + '</button>' : '') +
      (shop.people.length ? '<button class="btn" data-go="hirePeople">' + U.icon('users') + 'See who applied</button>' : '') +
      (st === 'new' || st === 'back' ? '<button class="btn" data-go="hireCheck">' + (st === 'new' ? 'Put up a job' : 'Send again') + '</button>' : st === 'write' ? '<button class="btn" data-go="hirePost">Write the board</button>' : '') +
      (ck && st !== 'blocked' ? '<h2 class="section">Your contacts</h2>' + ticket('Your first job is free') : '') +
      (st === 'new' ? '<ol class="jb-steps"><li><b>We check your shop once</b><span>A photo of the front and one paper. Free.</span></li><li><b>Staff near you apply</b><span>You see their work, distance and the pay they expect.</span></li><li><b>You open 3 contacts free</b><span>Then call them or write on WhatsApp.</span></li></ol>' : '') +
      (j && /^(live|review)$/.test(st) ? '<div class="card list">' + U.listBtn('data-go="hirePost"', 'edit', 'Change the job') +
        (st === 'live' && !j.applied && !j.extended && daysLeft(j) <= 5 ? U.listBtn('id="hrMore"', 'refresh', '15 more days free', 'Nobody has applied yet') : '') + U.listBtn('id="hrClose"', 'xCircle', 'Take it down', 'When you have found someone') + '</div>' : '') + '</section>';
    App.wireBar();
    $all('#app [data-go]').forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-go')); }); });
    if ($('#hrMore')) $('#hrMore').addEventListener('click', function () { var b = this; b.disabled = true; F.updateDoc(d('jobs/' + j.id), { until: F.Timestamp.fromMillis(Biz.ms(j.until) + MORE * DAY), extended: true }).then(function () { U.toast('15 more days added'); on('hire', renderHire)(); }).catch(fail(b)); });
    if ($('#hrClose')) $('#hrClose').addEventListener('click', function () {
      U.confirmBox('Take this job down?', 'Nobody can apply any more, and it cannot be put up again. You keep the contacts you opened.', 'Take it down', true).then(function (ok) {
        if (ok) F.updateDoc(d('jobs/' + j.id), { status: 'closed' }).then(function () { U.toast('Job taken down'); on('hire', renderHire)(); }).catch(function (e) { U.toast(U.errText(e)); });
      });
    });
  }
  function look() { return LOOK_OF[(Biz.cache.biz || {}).category] || 'van'; }

  function renderCheck() {
    var got = {}, paper = 'licence';
    $('#app').innerHTML = U.appbar('Check your shop', { back: true, me: false }) + '<div class="screen"><p style="margin-top:0">Staff trust a shop that has been checked. You do this once, and it is free.</p>' +
      '<h2 class="section">Photo of the shop front</h2><label class="jb-shoot" id="ckFront">' + Art.front(look(), (Biz.cache.biz || {}).name || '') + '<span>' + U.icon('camera') + '<span>Take a photo with the board</span></span><input type="file" accept="image/*" capture="environment" data-shot="front" /></label>' +
      '<h2 class="section">One paper of the shop</h2><div class="jb-papers" role="radiogroup" aria-label="One paper of the shop">' + Object.keys(PAPER).map(function (x) { return '<button type="button" role="radio" data-paper="' + x + '" aria-checked="' + (x === paper) + '"><i></i><span>' + PAPER[x] + '</span></button>'; }).join('') + '</div>' +
      '<label class="btn secondary jb-file" id="ckPaper">' + U.icon('camera') + '<span>Take a photo of the paper</span><input type="file" accept="image/*" data-shot="paper" /></label>' +
      '<div class="jb-note">' + U.icon('shield') + '<div><span>Only the StaffKart team sees these two photos. They are deleted once your shop is approved.</span></div></div>' +
      '<div class="err" id="ckErr" role="alert"></div><button class="btn" id="ckSend">Next: the job</button></div>';
    App.wireBar();
    $all('[data-paper]').forEach(function (b) { b.addEventListener('click', function () { paper = b.getAttribute('data-paper'); $all('[data-paper]').forEach(function (x) { x.setAttribute('aria-checked', x === b); }); }); });
    $all('[data-shot]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var f = inp.files[0], key = inp.getAttribute('data-shot'); if (!f) return;
        (/^image\//.test(f.type) ? Staff.readFile(f) : Promise.reject(new Error('Choose a photo.'))).then(function (x) {
          got[key] = x.data; $('#ckErr').textContent = '';
          var box = inp.closest('label'); if (key === 'front') { box.style.backgroundImage = 'url(' + x.data + ')'; box.classList.add('has'); }
          $('span span', box) ? $('span span', box).textContent = 'Photo added. Change it' : $('span', box).textContent = 'Photo added. Change it';
        }).catch(function (e) { $('#ckErr').textContent = I18N.t(e.message); });
      });
    });
    $('#ckSend').addEventListener('click', function () {
      var b = this, why = !got.front ? 'Add a photo of the shop front.' : !got.paper ? 'Add a photo of one paper.' : '';
      $('#ckErr').textContent = why ? I18N.t(why) : ''; if (why) return;
      if (!navigator.onLine) return void ($('#ckErr').textContent = I18N.t('No internet connection. Please try again.'));
      U.busy(b, true, 'Sending…');
      var w = F.writeBatch(db()), base = { shop: Biz.cache.biz.name, paper: paper, status: 'waiting', at: F.serverTimestamp() };
      if (shop.check) w.update(d('shopChecks/' + me()), Object.assign(base, { note: '' })); else w.set(d('shopChecks/' + me()), Object.assign(base, { jobs: [], opened: 0, last: '' }));
      ['front', 'paper'].forEach(function (x) { w.set(d('shopChecks/' + me() + '/files/' + x), { data: got[x], at: F.serverTimestamp() }); });
      w.commit().then(function () { return loadShop(); }).then(on('hireCheck', function () { go(shop.job ? 'hire' : 'hirePost'); U.toast('Sent. We will check your shop.'); })).catch(fail(b, '#ckErr'));
    });
  }

  function renderPost() { loadThen('hirePost', 'Your job', drawPost); }
  function drawPost() {
    var biz = Biz.cache.biz || {}, st = Biz.cache.stores.filter(function (s) { return s.active !== false; })[0], set = Biz.settings(), old = shop.job;
    if (!shop.check) return go('hireCheck');
    if (old && !/^(live|review)$/.test(old.status)) return go('hire');
    if (!st) {
      $('.screen').innerHTML = '<div class="card">' + U.empty('pin', 'Add your shop location first', 'Staff see how far the shop is from them, not the exact place.') + '<button class="btn" id="hpStore">Add shop location</button></div>';
      return $('#hpStore').addEventListener('click', function () { go('stores'); });
    }
    openCities().then(on('hirePost', function (open) {
      var town = String((old || biz).city || '').trim().toLowerCase(), closed = set.openDays.indexOf(false);
      var j = old || { art: look(), work: 'sales', people: 1, payFrom: '', payTo: '', exp: 0, note: '', off: closed, area: '' };
      var offs = { '-1': 'No fixed day' }; U.DAYS.forEach(function (x, i) { offs[i] = x; });
      $('#app').innerHTML = cover({ art: j.art, shop: biz.name }, board({ work: j.work, payFrom: j.payFrom || 12000, payTo: j.payTo || 15000 }), BACK) + '<section class="jb-lift white"><h1 class="jb-big">Write your board</h1><p class="muted" style="margin:4px 0 16px">This is how staff near you will see it.</p>' +
        U.field('Which work?', '<select id="hpWork">' + opts(WORK, j.work) + '</select>') +
        '<div class="grid2">' + U.field('Pay from, a month', '<input id="hpFrom" inputmode="numeric" maxlength="7" placeholder="12000" value="' + j.payFrom + '" />') + U.field('Up to', '<input id="hpTo" inputmode="numeric" maxlength="7" placeholder="15000" value="' + j.payTo + '" />') + '</div><div class="ferr" id="hpPayErr" role="alert"></div>' +
        '<div class="grid2">' + U.field('How many people?', '<input id="hpPeople" inputmode="numeric" maxlength="2" value="' + j.people + '" />') + U.field('Weekly off', '<select id="hpOff"><option value="-1"' + (j.off < 0 ? ' selected' : '') + '>No fixed day</option>' + U.weekOptions(j.off, false) + '</select>') + '</div>' +
        U.field('Experience', '<select id="hpExp">' + opts(EXP, j.exp) + '</select>') +
        U.field('About the work', '<textarea id="hpNote" rows="3" maxlength="500" placeholder="What will they do each day?">' + esc(j.note) + '</textarea>') + '<div class="ferr" id="hpNoteErr" role="alert"></div>' +
        U.field('Your kind of shop', '<select id="hpArt">' + opts(LOOK, j.art) + '</select>', 'It changes the picture above.') +
        U.field('Area', '<input id="hpArea" maxlength="60" placeholder="e.g. Main Market" value="' + esc(j.area) + '" />', 'Staff see the area, not your exact address.') + '<div class="ferr" id="hpAreaErr" role="alert"></div>' +
        U.field('City', '<select id="hpCity" translate="no"><option value=""></option>' + open.map(function (x) { return '<option value="' + esc(x) + '"' + (x === town ? ' selected' : '') + '>' + esc(title(x)) + '</option>'; }).join('') + '</select>', 'Jobs are open only in these cities for now.') + '<div class="ferr" id="hpCityErr" role="alert"></div>' +
        '<p class="small muted">Working hours come from your shop timings: ' + U.fmtHM(set.openTime) + ' to ' + U.fmtHM(set.closeTime) + '.</p>' +
        '<div class="jb-foot"><div class="err" id="hpErr" role="alert"></div><button class="btn big" id="hpSave">' + (old ? 'Save' : 'Put it up') + '</button></div></section>';
      App.wireBar();
      var num = function (x, or) { return +$(x).value.replace(/[,\s₹]/g, '') || or; };
      ['#hpWork', '#hpFrom', '#hpTo', '#hpArt'].forEach(function (x) { $(x).addEventListener('input', function () {
        $('.jb-cover').style.setProperty('--sky', Art.sky($('#hpArt').value));
        $('#jbBoard').innerHTML = Art.front($('#hpArt').value, biz.name, board({ work: $('#hpWork').value, payFrom: num('#hpFrom', 12000), payTo: num('#hpTo', 15000) })); }); });
      clears([['#hpFrom', '#hpPayErr'], ['#hpTo', '#hpPayErr'], ['#hpNote', '#hpNoteErr'], ['#hpArea', '#hpAreaErr'], ['#hpCity', '#hpCityErr']]);
      $('#hpSave').addEventListener('click', function () {
        var b = this, wage = payOf('#hpFrom', '#hpTo', '#hpPayErr'), note = $('#hpNote').value.trim(), area = $('#hpArea').value.trim(), city = $('#hpCity').value, bad = [];
        var say = function (x, el, msg) { $(x).textContent = msg ? I18N.t(msg) : ''; if (msg) bad.push(el); };
        say('#hpNoteErr', '#hpNote', textProblem(note, 10)); say('#hpAreaErr', '#hpArea', textProblem(area, 2)); say('#hpCityErr', '#hpCity', city ? '' : 'Choose your city.');
        if (!wage) return; if (bad.length) return $(bad[0]).focus();
        U.busy(b, true, 'Saving…');
        var v = { art: $('#hpArt').value, work: $('#hpWork').value, people: Math.max(1, Math.min(50, num('#hpPeople', 1) | 0)), payFrom: wage[0], payTo: wage[1], exp: +$('#hpExp').value, note: note, open: set.openTime, close: set.closeTime,
          off: +$('#hpOff').value, area: area, city: city, lat: Math.round(st.lat * 100) / 100, lng: Math.round(st.lng * 100) / 100 };
        savePost(v).then(function () { go('hire'); U.toast(old ? 'Saved' : 'Your board is ready'); }).catch(fail(b, '#hpErr'));
      });
    })).catch(on('hirePost', function (e) { U.toast(U.errText(e)); }));
  }
  // The same checks as plainText / validPost in firestore.rules, in words
  function textProblem(s, min) {
    return s.length < min ? (min > 5 ? 'Say a little more about the work.' : 'Enter the area of your shop.') : /[0-9]([ .()-]*[0-9]){7,}|[<>@]/.test(s) ? 'Leave out phone numbers and emails. Staff apply here.'
      : /\b(deposit|registration fee|training fee|security money)\b|डिपॉज़िट|रजिस्ट्रेशन फ़ीस/i.test(s) ? 'You may not ask staff for money.' : '';
  }
  function savePost(v) {
    if (!navigator.onLine) return Promise.reject(new Error('offline'));
    if (shop.job) return F.updateDoc(d('jobs/' + shop.job.id), v);
    var ref = F.doc(c('jobs')), w = F.writeBatch(db());
    w.set(ref, Object.assign({ shop: shop.check.shop, status: shop.check.status === 'ok' ? 'live' : 'review', at: F.serverTimestamp(), until: F.Timestamp.fromMillis(Date.now() + RUNS * DAY), applied: 0, reports: 0 }, v));
    w.update(d('shopChecks/' + me()), { jobs: [ref.id] });
    return w.commit();
  }

  function renderPeople() { loadThen('hirePeople', 'Who applied', function () { drawPeople(); }); }
  var people = {}; // contacts opened: { id: contact }
  function drawPeople(fresh) {
    var j = shop.job, l = shop.people;
    $('.screen').innerHTML = (l.length ? ticket('An opened contact stays open') : '') + (l.length ? l.map(function (a) {
      var p = people[a.id], s = STAND[a.status], fits = !j ? '' : a.payTo <= j.payTo ? 'fits your pay' : a.payFrom <= j.payTo ? 'partly fits your pay' : 'above your pay';
      return '<div class="jb-app" data-app="' + esc(a.id) + '"><div class="hd">' + (p ? U.avatar(p.name, p.photo && Biz.picture(p.photo), 'xl') : '<span class="jb-shade">' + U.icon('user') + '</span>') +
        '<div><strong' + (p ? ' translate="no"' : '') + '>' + (p ? esc(p.name) : did(a)) + '</strong><div class="small muted">' + (p ? did(a) : 'Name hidden until you open') + '</div></div>' + (s ? U.badge(s[0], s[1]) : '') + '</div>' +
        '<div class="stats"><div><b>' + (a.km == null ? '–' : a.km + ' km') + '</b><span>away</span></div><div><b translate="no">' + k(a.payFrom) + ' – ' + k(a.payTo) + '</b><span>' + fits + '</span></div><div><b>' + START[a.start] + '</b><span>can start</span></div></div>' +
        (a.opened ? '<div class="door"><div class="in">' + (!p ? U.skel('rows') : (p.phone ? '<b class="num" translate="no">+91 ' + esc(p.phone) + '</b><div class="quick">' + (p.pref === 'wa' ? '' : '<a href="tel:+91' + esc(p.phone) + '">' + U.icon('phone') + 'Call</a>') +
          '<a href="https://wa.me/91' + esc(p.phone) + '" target="_blank" rel="noopener">' + U.icon('phoneApp') + 'WhatsApp</a></div>' : '<p class="small" style="margin:0">They will call you. They have your number now.</p>') +
          (a.status === 'interview' && a.meet ? '<p class="small" style="margin:10px 0 0"><span>Interview</span>: <span>' + U.fmtDay(a.meet.slice(0, 10)) + '</span>, ' + U.fmtHM(a.meet.slice(11)) + '</p>' : '') +
          (a.status === 'hired' ? '<button class="btn" data-hire="' + esc(a.id) + '">' + U.icon('userPlus') + 'Add to my staff</button>' : '') + '<button class="btn text" data-stand="' + esc(a.id) + '">Interview, hired or not selected?</button>') + '</div>' +
          (fresh === a.id ? '<span class="jb-shutter up" aria-hidden="true"></span>' : '') + '</div>'
          : a.status === 'no' ? '' : '<div class="door"><button class="jb-shutter" data-open="' + esc(a.id) + '"><span>' + U.icon('key') + '<span>Open contact</span></span></button></div><button class="btn text" data-no="' + esc(a.id) + '">Not right for this job</button>') + '</div>';
    }).join('') : '<div class="card">' + U.empty('users', 'Nobody has applied yet', 'Staff near you can see your job. Share it with people you know too.') + '</div>');
    var of = function (b, x) { var id = b.getAttribute(x); return l.filter(function (a) { return a.id === id; })[0]; };
    $all('[data-open]').forEach(function (b) { b.addEventListener('click', function () { openAsk(of(b, 'data-open')); }); });
    $all('[data-stand]').forEach(function (b) { b.addEventListener('click', function () { standModal(of(b, 'data-stand')); }); });
    $all('[data-no]').forEach(function (b) { b.addEventListener('click', function () { var a = of(b, 'data-no'); b.disabled = true; move(a, { status: 'no' }).then(function () { U.toast('They are told, so they are not left waiting'); }).catch(fail(b)); }); });
    $all('[data-hire]').forEach(function (b) { b.addEventListener('click', function () { var p = people[of(b, 'data-hire').id]; go('empForm', { empId: null }); $('#fName').value = p.name; if (p.phone) $('#fPhone').value = p.phone; }); });
    var need = l.filter(function (a) { return a.opened && !people[a.id]; });
    if (need.length) Promise.all(need.map(function (a) { return F.getDoc(d('contacts/' + a.id)).then(function (x) { people[a.id] = x.exists() ? x.data() : { name: '—' }; }); })).then(on('hirePeople', function () { drawPeople(); })).catch(function (e) { U.toast(U.errText(e)); });
  }
  function openAsk(a) {
    if (!left()) return U.openModal('Your 3 free contacts are used', '<p class="small" style="margin-top:0">Passes for more contacts open soon. The contacts you opened stay open.</p><div class="card list flat">' + U.kv('One job, 30 days', '₹399') + U.kv('3 months, up to 3 jobs', '₹999') + '</div><button class="btn" id="psOk">OK</button>', function () { $('#psOk').addEventListener('click', U.closeModal); });
    U.confirmBox('Open this contact?', left() === 1 ? 'You see the name and how to reach them. This is your last free contact.' : 'You see the name and how to reach them. You have ' + left() + ' free contacts.', 'Open contact').then(function (ok) {
      if (!ok) return;
      var biz = Biz.cache.biz || {}, w = F.writeBatch(db()), st = Biz.cache.stores[0] || {};
      var call = { phone: String(biz.ownerPhone || '').slice(0, 20), address: String(st.address || biz.address || shop.job.area).slice(0, 260) };
      w.update(d('shopChecks/' + me()), { opened: (shop.check.opened || 0) + 1, last: a.id });
      w.update(d('applications/' + a.id), { opened: true, status: 'opened', openedAt: F.serverTimestamp(), call: call });
      w.commit().then(function () { return F.getDoc(d('contacts/' + a.id)); }).then(function (x) {
        people[a.id] = x.data(); shop.check.opened++; a.opened = true; a.status = 'opened'; on('hirePeople', function () { drawPeople(a.id); })();
      }).catch(function (e) { U.toast(e && e.code === 'permission-denied' ? 'They have just taken back the application.' : U.errText(e)); on('hirePeople', renderPeople)(); });
    });
  }
  function move(a, v) { return F.updateDoc(d('applications/' + a.id), v).then(function () { Object.assign(a, v); on('hirePeople', function () { drawPeople(); })(); }); }
  function standModal(a) {
    U.openModal('Where does it stand?', '<div class="grid2">' + U.field('Interview on', '<input type="date" id="sdDay" min="' + Biz.today() + '" value="' + (a.meet ? a.meet.slice(0, 10) : Rules.addDays(Biz.today(), 1)) + '" />') + U.field('At', '<input type="time" id="sdTime" value="' + (a.meet ? a.meet.slice(11) : '11:00') + '" />') + '</div>' +
      '<button class="btn" data-to="interview">Set the interview</button><div class="btn-row" style="margin-top:10px"><button class="btn ghost" data-to="no">Not selected</button><button class="btn secondary" data-to="hired">Hired</button></div>' +
      '<p class="small muted">They see this in their app, so they are not left waiting.</p><div class="err" id="sdErr" role="alert"></div><button class="btn text danger" id="sdReport">Report this person</button>', function (m) {
      $('#sdReport').addEventListener('click', function () { reportModal(a.id, 'person'); });
      $all('[data-to]', m).forEach(function (b) {
        b.addEventListener('click', function () {
          var to = b.getAttribute('data-to'), v = { status: to };
          if (to === 'interview') { if (!$('#sdDay').value || !$('#sdTime').value) return void ($('#sdErr').textContent = I18N.t('Choose a day and a time.')); v.meet = $('#sdDay').value + 'T' + $('#sdTime').value; }
          b.disabled = true; move(a, v).then(function () { U.closeModal(); U.toast('Saved'); }).catch(fail(b, '#sdErr'));
        });
      });
    });
  }

  // ================= ADMIN: the Jobs tab =================
  var team = null;
  async function adminLoad() {
    var r = await Promise.all([openCities(true), F.getDocs(c('shopChecks')), F.getDocs(c('jobs')), F.getDocs(c('reports'))]);
    team = { checks: rows(r[1]), jobs: rows(r[2]), reports: rows(r[3]) };
    ['applications', 'contacts'].forEach(function (x) { Biz.purge(x, 'at', 181).catch(function (e) { console.warn(x, e && e.message); }); });
    Biz.purge('jobs', 'until', 181).catch(function (e) { console.warn('jobs', e && e.message); });
  }
  function adminTab(box) {
    var draw = function () {
      var el = $(box); if (!el) return;
      var wait = team.checks.filter(function (x) { return x.status === 'waiting'; }), jobOf = function (x) { return team.jobs.filter(function (j) { return j.id === x; })[0]; }, by = {};
      team.reports.forEach(function (r) { (by[r.about] = by[r.about] || []).push(r); });
      el.innerHTML = '<div class="card"><div class="kpi">' + U.kpi('Live jobs', team.jobs.filter(function (j) { return j.status === 'live' && Biz.ms(j.until) > Date.now(); }).length) + U.kpi('To check', wait.length) + U.kpi('Reported', Object.keys(by).length) + '</div></div>' +
        wait.map(function (x) {
          var j = x.jobs[0] && jobOf(x.jobs[0]);
          return '<div class="card" data-check="' + esc(x.id) + '"><div class="row between"><strong translate="no">' + esc(x.shop) + '</strong>' + U.badge('To check', 'due') + '</div><div class="small muted">' + (j ? '<span>' + WORK[j.work] + '</span>, <span>' + pay(j) + '</span> · ' + own(title(j.city)) + '<br>' + own(j.note) : 'No job written yet') + '</div>' +
            '<div class="jb-two"><button data-see="front">Shop front</button><button data-see="paper">' + PAPER[x.paper] + '</button></div><div class="btn-row"><button class="btn ghost" data-back>Send back</button><button class="btn" data-pass>Approve</button></div></div>'; }).join('') +
        Object.keys(by).map(function (id) {
          var l = by[id], person = l[0].kind === 'person', j = jobOf(id.slice(0, 20));
          return '<div class="card" data-rep="' + esc(id) + '"><div class="row between"><strong>' + (person ? 'A person who applied' : j ? '<span>' + WORK[j.work] + '</span>, ' + own(j.shop) : 'A job that is gone') + '</strong>' + U.badge(l.length === 1 ? '1 report' : l.length + ' reports', 'exited') + '</div><ul class="small">' +
            l.map(function (r) { return '<li>' + (person && r.why === 'fake' ? 'The details are not true' : WHY[r.why]) + '</li>'; }).join('') + '</ul>' + (person && j ? '<div class="small muted"><span>Reported by</span> ' + own(j.shop) + '</div>' : '') +
            '<div class="btn-row"><button class="btn ghost" data-fine>' + (person || !j ? 'Nothing wrong' : 'Show it again') + '</button><button class="btn danger" data-block>' + (person ? 'Block person' : 'Block shop') + '</button></div></div>'; }).join('') +
        (wait.length || team.reports.length ? '' : '<div class="empty small">Nothing is waiting for you.</div>') +
        '<h2 class="section">Cities where jobs are open</h2><div class="card">' + U.field('Cities', '<input id="jcCities" value="' + esc(cities.map(title).join(', ')) + '" placeholder="Jaipur, Ajmer" />', 'Put a comma between two cities. Empty: nobody sees jobs in the app.') + '<button class="btn" id="jcSave">Save</button></div>';
      wireAdmin(el, draw, by, jobOf);
    };
    adminLoad().then(draw).catch(function (e) { if ($(box)) $(box).innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
  }
  // On the admin's Overview: shops that wait for a check, and reports
  function adminNews(box, open) {
    Promise.all([F.getDocs(F.query(c('shopChecks'), F.where('status', '==', 'waiting'))), F.getDocs(c('reports'))]).then(function (r) {
      var el = $(box); if (!(r[0].size + r[1].size) || !el || $('#adJobsNew')) return;
      el.insertAdjacentHTML('afterbegin', '<div class="card list" id="adJobsNew">' + U.listBtn('', 'briefcase', 'Jobs need you', '<span>' + (r[0].size === 1 ? '1 shop to check' : r[0].size + ' shops to check') + '</span>, <span>' + (r[1].size === 1 ? '1 report' : r[1].size + ' reports') + '</span>') + '</div>');
      $('#adJobsNew button').addEventListener('click', open);
    }).catch(function (e) { console.warn('jobs', e && e.message); });
  }
  function wireAdmin(el, draw, by, jobOf) {
    var after = function (p, b) { b.disabled = true; p.then(function () { team = null; return adminLoad(); }).then(function () { draw(); }).catch(fail(b)); };
    $('#jcSave').addEventListener('click', function () {
      var l = $('#jcCities').value.split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(function (x, i, all) { return x && all.indexOf(x) === i; });
      var b = this; U.busy(b, true); F.setDoc(d('config/jobs'), { cities: l, updatedAt: F.serverTimestamp() }).then(function () { cities = l; U.toast('Saved'); draw(); }).catch(fail(b));
    });
    $all('[data-check]', el).forEach(function (card) {
      var x = team.checks.filter(function (y) { return y.id === card.getAttribute('data-check'); })[0], ref = d('shopChecks/' + x.id);
      $all('[data-see]', card).forEach(function (b) { b.addEventListener('click', function () {
        F.getDoc(d('shopChecks/' + x.id + '/files/' + b.getAttribute('data-see'))).then(function (s) { var src = s.exists() && Biz.picture(s.data().data); U.openModal(b.textContent, src ? '<img src="' + src + '" alt="" style="width:100%;border-radius:12px" />' : '<p>No photo</p>'); }).catch(function (e) { U.toast(U.errText(e)); }); }); });
      $('[data-pass]', card).addEventListener('click', function () {
        var w = F.writeBatch(db()); w.update(ref, { status: 'ok' }); ['front', 'paper'].forEach(function (f) { w.delete(d('shopChecks/' + x.id + '/files/' + f)); });
        x.jobs.forEach(function (id) { var j = jobOf(id); if (j && j.status === 'review') w.update(d('jobs/' + id), { status: 'live', until: F.Timestamp.fromMillis(Date.now() + RUNS * DAY) }); });
        after(w.commit().then(function () { U.toast('Approved. The job is live.'); }), this);
      });
      $('[data-back]', card).addEventListener('click', function () {
        U.openModal('Send back', U.field('What should they fix?', '<input id="bkNote" maxlength="200" placeholder="The photo is not clear" />') + '<div class="err" id="bkErr"></div><button class="btn" id="bkSend">Send back</button>', function () {
          $('#bkSend').addEventListener('click', function () { var n = $('#bkNote').value.trim(); if (!n) return void ($('#bkErr').textContent = I18N.t('Write what is wrong.')); after(F.updateDoc(ref, { status: 'back', note: n }).then(function () { U.closeModal(); U.toast('Sent back'); }), this); });
        });
      });
    });
    $all('[data-rep]', el).forEach(function (card) {
      var id = card.getAttribute('data-rep'), l = by[id], person = l[0].kind === 'person', j = jobOf(id.slice(0, 20));
      var done = function (w) { l.forEach(function (r) { w.delete(d('reports/' + r.id)); }); return w.commit(); };
      $('[data-fine]', card).addEventListener('click', function () { var w = F.writeBatch(db()); if (!person && j) w.update(d('jobs/' + j.id), Object.assign({ reports: 0 }, j.status === 'hidden' ? { status: 'live' } : {})); after(done(w), this); });
      $('[data-block]', card).addEventListener('click', function () {
        var b = this;
        U.confirmBox(person ? 'Block this person?' : 'Block this shop?', person ? 'They can no longer apply for jobs.' : 'The job is hidden and the shop cannot put up another.', 'Block', true).then(function (ok) {
          if (!ok) return; var w = F.writeBatch(db());
          if (person) w.set(d('blocked/' + id.slice(21)), { at: F.serverTimestamp() });
          else { if (j) w.update(d('jobs/' + id), { status: 'hidden' }); team.checks.forEach(function (x) { if (x.jobs.indexOf(id) >= 0) w.update(d('shopChecks/' + x.id), { status: 'blocked' }); }); }
          after(done(w), b);
        });
      });
    });
  }

  // Screens by side. The staff ones have their own three tabs
  var SEEK = { jobs: renderJobs, job: renderJob, jobsMine: renderMine, jobsMe: renderMe }, HIRE = { hire: renderHire, hireCheck: renderCheck, hirePost: renderPost, hirePeople: renderPeople };
  function forget() { list = mine = team = null; seeker = undefined; people = {}; shop = { check: null, job: null, people: [], at: 0, uid: null }; }
  return {
    SEEK: SEEK, HIRE: HIRE, TABS: [['jobs', 'briefcase', 'Jobs', 'Jobs near you'], ['jobsMine', 'list', 'Applied', 'My applications'], ['jobsMe', 'user', 'My details', 'My job details']], // route, icon, tab, in the menu
    entry: entry, seekEntry: seekEntry, seeking: seeking, adminNews: adminNews, openCities: openCities, homeRow: homeRow, adminTab: adminTab, forget: forget, textProblem: textProblem
  };
})();
