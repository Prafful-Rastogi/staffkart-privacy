/*
 * biz.js — the business side of the cloud: who the signed-in person is (owner or staff),
 * live copies of the business, stores, closures, staff directory, leaves and attendance,
 * and every write the app makes. window.Biz
 *
 * Paths (see firestore.rules):
 *   businesses/{bizId}                    bizId = the owner's uid
 *     stores/{storeId}  closures/{date}  staff/{empId}  staff/{empId}/payslips/{payDate}
 *     members/{uid}  leaves/{id}  attendance/{empId}_{date}  selfies/{empId}_{date}_{in|out}
 *     devices/{token}  corrections/{id}
 */
window.Biz = (function () {
  'use strict';
  var F = window.FB;
  var DAY = 86400000;
  var EXIT_ACCESS_DAYS = 60; // ex-staff can still see their leaves/payslips this long after leaving
  var NOTICE_DAYS = 30;      // resigning in the app gives a month's notice: the last working day is 30 days on

  // One-off reads of records the app decides from (salary counts, attendance, payslips). With no
  // internet the SDK answers from the phone's memory copy, which holds only what this phone happened
  // to load, so a missing check-in or payslip would look like "none". Such an answer is refused
  // instead, as a failed read ("No internet connection").
  async function fresh(q) {
    var s = await F.getDocs(q);
    if (s.metadata && s.metadata.fromCache) { var e = new Error('No internet connection'); e.code = 'unavailable'; throw e; }
    return s;
  }

  var ctx = { role: null, bizId: null, empId: null, matches: [] };
  var cache = { recentLeaves: null, biz: null, stores: [], closures: {}, ownerAway: {}, staff: {}, staffLoaded: false, myStaff: null, pending: [], upcoming: [], today: {}, photoAt: {}, myLeaves: [], myLeavesLoaded: false, myToday: null, corrections: [], requests: [], myRequests: [], myRequestsLoaded: false, myCorrections: [], myCorrectionsLoaded: false };
  var unsubs = [];
  // Listeners that tell "loaded" from "the phone's empty memory copy" also hear metadata-only changes:
  // when the phone opened offline and the server then confirms the same (say, still no leaves), only
  // the metadata changes. Only that first confirmation is passed on (news): other metadata-only
  // changes are skipped, as without this option, so screens do not redraw for nothing.
  var META = { includeMetadataChanges: true };
  function news(s, wasLoaded, loaded) { return s.docChanges().length > 0 || wasLoaded !== loaded; }
  var changeListeners = [];
  var seenPending = null; // leave ids already shown, so only NEW requests pop up
  var seenCancelled = null; // the same, for leaves the staff cancelled

  function db() { return Firebase.db(); }
  function d(path) { return F.doc(db(), path); }
  function c(path) { return F.collection(db(), path); }
  function B() { return 'businesses/' + ctx.bizId; }
  function now() { return Date.now(); }
  function ms(ts) { return ts == null ? null : (typeof ts.toMillis === 'function' ? ts.toMillis() : +ts); }

  function onChange(fn) { changeListeners.push(fn); }
  function emit(what) { changeListeners.forEach(function (fn) { try { fn(what); } catch (e) { console.error(e); } }); }

  // ---------- who is this? ----------
  // The answer is worked out on the side and only then becomes the app's role: the app may already
  // be open with the role saved last time (App.afterSignIn), and keeps working with it meanwhile.
  async function resolveRole() {
    var uid = Firebase.uid();
    var next = { role: null, bizId: null, empId: null, matches: [], invites: [] };
    if (!uid) { ctx = next; return ctx; }
    var biz = await F.getDoc(d('businesses/' + uid));
    if (Firebase.uid() !== uid) return next;                       // signed out meanwhile
    if (biz.exists()) { next.role = 'owner'; next.bizId = uid; ctx = next; cache.biz = biz.data(); saveRole(); return ctx; }
    // Staff: the business(es) that registered this verified Google email
    if (Firebase.email() && Firebase.emailVerified()) {
      var mine = await staffRecords(uid), joined = mine.joined;
      if (Firebase.uid() !== uid) return next;
      next.invites = mine.invites;
      next.matches = joined;
      if (joined.length) {
        var pick = null, saved = localStorage.getItem('staffkart.staffBiz.' + uid);
        joined.forEach(function (m) { if (m.bizId === saved) pick = m; });
        if (!pick && joined.length === 1) pick = joined[0];
        if (!pick) { next.role = 'chooseBiz'; ctx = next; return ctx; }
        await useStaffRecord(pick, next);
        return ctx;
      }
    }
    // Not working anywhere yet: the details a staff member gave (they then wait for an invitation)
    try { next.profile = await myProfile(); } catch (e) { next.profile = null; }
    if (Firebase.uid() !== uid) return next;
    next.role = 'none';
    ctx = next;
    saveRole();
    return ctx;
  }

  // The staff records with this login's Gmail. Joined: this login is linked to the record (it accepted the business's
  // rule book). Only invited: the owner added this Gmail, and the person has not accepted the rules yet.
  async function staffRecords(uid) {
    var snap = await F.getDocs(F.query(F.collectionGroup(db(), 'staff'), F.where('email', '==', Firebase.email())));
    var usable = snap.docs.map(function (x) { return { bizId: x.ref.parent.parent.id, empId: x.id, staff: x.data() }; }).filter(function (m) {
      return m.staff.status === 'active' || (m.staff.accessUntil && ms(m.staff.accessUntil) > now());
    });
    var links = await Promise.all(usable.map(function (m) {
      return F.getDoc(d('businesses/' + m.bizId + '/members/' + uid)).then(function (x) { return x.exists() ? x.data() : null; }, function () { return null; });
    }));
    var linked = function (m, i) { return !!links[i] && links[i].empId === m.empId; };
    return { joined: usable.filter(linked), invites: usable.filter(function (m, i) { return m.staff.status === 'active' && !linked(m, i); }) };
  }
  // Asked again while the app is open (the admin's notifications). An owner's account cannot join another shop
  async function readInvites() {
    var uid = Firebase.uid();
    if (ctx.role === 'owner' || !Firebase.email() || !Firebase.emailVerified()) return [];
    var r = await staffRecords(uid);
    if (Firebase.uid() === uid) ctx.invites = r.invites;
    return r.invites;
  }

  // The last role is kept per login so the app still opens without internet
  function roleKey(uid) { return 'staffkart.role.' + uid; }
  function saveRole() {
    var uid = Firebase.uid(); if (!uid) return;
    // The business name is kept too, so the app shows it when it opens without internet (and is
    // not lost when the role is saved again before the business has loaded)
    if (ctx.role === 'owner' || ctx.role === 'staff') {
      var before = savedRole();
      var name = (cache.biz && cache.biz.name) || (before && before.bizId === ctx.bizId && before.bizName) || undefined;
      localStorage.setItem(roleKey(uid), JSON.stringify({ role: ctx.role, bizId: ctx.bizId, empId: ctx.empId, bizName: name }));
    }
    else localStorage.removeItem(roleKey(uid));
  }
  function savedRole(who) {
    var uid = who || Firebase.uid(); if (!uid) return null;
    try { var r = JSON.parse(localStorage.getItem(roleKey(uid)) || 'null'); return r && (r.role === 'owner' || r.role === 'staff') ? r : null; } catch (e) { return null; }
  }
  function useSavedRole() {
    var r = savedRole(); if (!r) return null;
    ctx = { role: r.role, bizId: r.bizId, empId: r.empId || null, matches: [] };
    return ctx;
  }
  function savedBizName() { var r = savedRole(); return (r && r.bizId === ctx.bizId && r.bizName) || ''; }
  function forgetRole() { var uid = Firebase.uid(); if (uid) localStorage.removeItem(roleKey(uid)); }
  function clear() {
    stop();
    localStorage.removeItem(faceKey()); faces = null; faceTried = {};
    ctx = { role: null, bizId: null, empId: null, matches: [] };
    cache.biz = null; cache.stores = []; cache.closures = {}; cache.ownerAway = {}; cache.staff = {}; cache.staffLoaded = false; cache.myStaff = null; cache.noticeVersion = null;
    cache.pending = []; cache.upcoming = []; cache.today = {}; cache.todayLoaded = false; cache.myLeaves = []; cache.myLeavesLoaded = false; cache.myToday = null; cache.corrections = [];
    cache.asks = []; cache.requests = []; cache.myRequests = []; cache.myRequestsLoaded = false; cache.myCorrections = []; cache.myCorrectionsLoaded = false; cache.photoAt = {};
    if (window.Jobs) Jobs.forget();
  }

  // Act as the staff member of a business this login has joined
  async function useStaffRecord(m, next) {
    var uid = Firebase.uid();
    var cur = await F.getDoc(d('businesses/' + m.bizId + '/members/' + uid));
    if (!cur.exists() || cur.data().empId !== m.empId) throw new Error('Read and accept the rule book to join this business first.');
    var notice = cur.data().noticeVersion || null;
    var biz = seenByStaff(await rulebookOf(m.bizId));
    if (Firebase.uid() !== uid) return;
    localStorage.setItem('staffkart.staffBiz.' + uid, m.bizId);
    ctx = Object.assign(next || { matches: ctx.matches || [] }, { role: 'staff', bizId: m.bizId, empId: m.empId });
    cache.myStaff = m.staff; cache.noticeVersion = notice; cache.biz = biz;
    cache.photoAt = {}; if (cur.data().photoAt) cache.photoAt[m.empId] = { uid: uid, at: ms(cur.data().photoAt) };
    // Remembered on the phone too, so the notice accepted when joining is not asked again after a restart
    if (notice && notice === legalVersion()) { try { localStorage.setItem(noticeKey(), notice); } catch (e) { /* asked again: harmless */ } }
    saveRole();
  }

  // Join a business that invited this Gmail: accepting its rule book (and the notice to staff, which
  // the rule book screen shows) links this login to the record. The rules refuse a link without it.
  // readSecs: how long they had the rule book open, for the owner to see
  async function joinBusiness(m, readSecs) {
    if (m.staff.status !== 'active') throw new Error('Your employer has marked you as left, so you cannot join again.');
    var uid = Firebase.uid(), link = d('businesses/' + m.bizId + '/members/' + uid);
    var cur = await F.getDoc(link);
    if (cur.exists()) await F.deleteDoc(link); // a link to an older record of this business
    await F.setDoc(link, Object.assign({ empId: m.empId, email: Firebase.email(), uid: uid, linkedAt: F.serverTimestamp(),
      rulesAt: F.serverTimestamp(), noticeVersion: legalVersion(), noticeAt: F.serverTimestamp(), adult: true, readSecs: Math.min(86400, Math.round(readSecs)) },
      ctx.profile && ctx.profile.photoAt ? { photoAt: F.serverTimestamp() } : {}));
    await useStaffRecord(m);
    ctx.matches = [m].concat((ctx.matches || []).filter(function (x) { return x.bizId !== m.bizId; }));
    ctx.invites = (ctx.invites || []).filter(function (x) { return x.bizId !== m.bizId; });
  }

  // ---------- the person's own details (staff): profiles/{uid}; files in profiles/{uid}/files: the
  // resume, a letter for each past job (job1-job3) and, from the older form, one letter ----------
  async function myProfile() {
    var x = await F.getDoc(d('profiles/' + Firebase.uid()));
    return x.exists() ? x.data() : null;
  }
  // files: { slot: a new file { name, type, data }, or false to remove the saved one }; slots not given are kept.
  // Without details (null) only the files are saved.
  async function saveProfile(p, files) {
    if (!navigator.onLine) throw new Error('offline'); // it would wait without a word
    var uid = Firebase.uid();
    // what the older form asked for goes; the details are saved whole each time
    var data = Object.assign(!p ? {} : { years: F.deleteField(), lastWorkplace: F.deleteField(), letter: F.deleteField(), jobs: F.deleteField(), resume: F.deleteField(),
      lastName: F.deleteField(), fatherName: F.deleteField(), gender: F.deleteField(), address: F.deleteField(), fresher: F.deleteField() },
      p, { updatedAt: F.serverTimestamp() });
    for (var slot in files || {}) {
      var f = files[slot], ref = d('profiles/' + uid + '/files/' + slot);
      if (f) await F.setDoc(ref, { name: f.name, type: f.type, data: f.data, at: F.serverTimestamp() });
      else if (f === false) await F.deleteDoc(ref);
    }
    if (files && files.photo != null) data.photoAt = files.photo ? F.serverTimestamp() : F.deleteField();
    await F.setDoc(d('profiles/' + uid), data, { merge: true });
    if (!files || files.photo == null) return;
    if (ctx.role === 'staff') setFace(ctx.empId, files.photo ? files.photo.data : '', Date.now());
    // Each employer they joined sees that there is a new one (or none any more); a link that is gone needs none
    await Promise.all((ctx.role === 'staff' ? [ctx].concat(ctx.matches || []) : []).filter(function (m, i, all) {
      return all.findIndex(function (x) { return x.bizId === m.bizId; }) === i;
    }).map(function (m) {
      return F.updateDoc(d('businesses/' + m.bizId + '/members/' + uid), { photoAt: F.serverTimestamp() }).catch(function (e) { if (m.bizId === ctx.bizId) throw e; });
    }));
  }
  // Owner: whether a staff member has joined, and the details they shared by joining
  async function memberOf(empId) {
    var q = await F.getDocs(F.query(c(B() + '/members'), F.where('empId', '==', empId)));
    if (q.empty) return null;
    var link = q.docs[0], prof = null;
    try { var x = await F.getDoc(d('profiles/' + link.id)); prof = x.exists() ? x.data() : null; } catch (e) { /* none shared */ }
    return { uid: link.id, linkedAt: ms(link.data().linkedAt), rulesAt: ms(link.data().rulesAt), readSecs: link.data().readSecs, profile: prof };
  }
  async function fileOf(uid, slot) {
    var x = await F.getDoc(d('profiles/' + uid + '/files/' + slot));
    return x.exists() ? x.data() : null;
  }

  // ---------- the rule book staff accept before joining: businesses/{bizId}/rulebook/current ----------
  // The owner's phone publishes it from the business settings and the salary rules (which live in the
  // owner's private book), so a person who is only invited can read it.
  var lastRulebook = null;
  function rulebookData() {
    var b = cache.biz || {}, s = settings();
    var out = {
      bizName: b.name || '', extra: b.rulesExtra || '', policy: Store.getPolicy(),
      variable: Store.listEmployees().some(Store.hasVariableHistory),
      settings: { openDays: s.openDays, openTime: s.openTime, closeTime: s.closeTime, noticeHours: s.noticeHours, lateGraceMin: s.lateGraceMin, leaveCap: s.leaveCap,
        tzOffsetMin: s.tzOffsetMin, missingOutGraceMin: s.missingOutGraceMin, selfieDays: Rules.photoDays(b.settings),
        advanceAfterDays: s.advanceAfterDays, advanceFromDay: s.advanceFromDay }
    };
    if (s.lateRule.length) out.settings.lateRule = s.lateRule;
    return out;
  }
  // All that staff see of the business: its rule book. The business record also holds the owner's
  // phone, email and plan, so the rules give it to the owner only.
  // Written by an employer's app and shown in the staff member's: numbers and nothing else
  function numbers(p) { var out = {}; Object.keys(Store.DEFAULT_POLICY).forEach(function (k) { if (p && p[k] != null && isFinite(+p[k])) out[k] = +p[k]; }); return out; }
  function seenByStaff(rb) { return rb ? { name: rb.bizName, settings: rb.settings, policy: numbers(rb.policy) } : null; }
  function publishRulebook() {
    if (ctx.role !== 'owner' || !cache.biz) return Promise.resolve();
    var data = rulebookData(), json = JSON.stringify(data);
    if (json === lastRulebook) return Promise.resolve();
    lastRulebook = json;
    return F.setDoc(d(B() + '/rulebook/current'), Object.assign(data, { updatedAt: F.serverTimestamp() }))
      .catch(function (e) { lastRulebook = null; console.warn('rule book', e && e.message); });
  }
  async function rulebookOf(bizId) {
    var x = await F.getDoc(d('businesses/' + bizId + '/rulebook/current'));
    return x.exists() ? Object.assign(x.data(), { policy: numbers(x.data().policy) }) : null;
  }

  // ---------- live data ----------
  function stop() { unsubs.forEach(function (u) { try { u(); } catch (e) { /* ignore */ } }); unsubs = []; seenPending = null; seenCancelled = null; earlier = {}; cache.storesLoaded = false; cache.recentLeaves = null; clearTimeout(rankTimer); }
  // Wait (briefly) for the first copy of the store list, e.g. when check-in is tapped right after opening
  function storesReady(ms) {
    if (cache.storesLoaded) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var t0 = Date.now();
      (function poll() { if (cache.storesLoaded) return resolve(true); if (Date.now() - t0 > (ms || 8000)) return resolve(false); setTimeout(poll, 150); })();
    });
  }

  function start() {
    stop();
    if (!ctx.bizId) return;
    var errs = function (what) { return function (e) { console.warn('listen ' + what, e && e.message); emit('error:' + what); }; };
    var owner = ctx.role === 'owner';
    unsubs.push(F.onSnapshot(d(B() + (owner ? '' : '/rulebook/current')), function (s) {
      var name = cache.biz && cache.biz.name;
      cache.biz = (owner ? s.data() : seenByStaff(s.data())) || cache.biz;
      if (cache.biz && cache.biz.name !== name) saveRole();
      if (owner) { publishRulebook(); Directory.schedule(); scheduleRank(); if (s.exists()) keepTrial(); }
      emit('biz');
    }, errs('biz')));
    // Opened offline, the first answer is an empty list from this phone: stores and staff count only once the server
    // has answered, or an owner with a shop is told to add one
    unsubs.push(F.onSnapshot(c(B() + '/stores'), META, function (s) {
      if (s.metadata.fromCache && !cache.storesLoaded) return;
      cache.stores = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); })
        .sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
      cache.storesLoaded = true;
      emit('stores');
    }, errs('stores')));
    unsubs.push(F.onSnapshot(c(B() + '/closures'), function (s) {
      var m = {}; s.docs.forEach(function (x) { m[x.id] = x.data(); }); cache.closures = m; emit('closures');
    }, errs('closures')));
    // Days the owner is away: { date: { part: 'full' | 'first' | 'second', staffOk } }
    unsubs.push(F.onSnapshot(c(B() + '/ownerAway'), function (s) {
      var m = {}; s.docs.forEach(function (x) { m[x.id] = x.data(); }); cache.ownerAway = m; emit('ownerAway');
    }, errs('ownerAway')));
    if (ctx.role === 'owner') {
      unsubs.push(Firebase.watchBook());
      unsubs.push(F.onSnapshot(c(B() + '/staff'), META, function (s) {
        if (s.metadata.fromCache && !cache.staffLoaded) return;
        var m = {}; s.docs.forEach(function (x) { m[x.id] = x.data(); }); cache.staff = m; cache.staffLoaded = true;
        emit('staff'); Directory.schedule();
      }, errs('staff')));
      unsubs.push(F.onSnapshot(F.query(c(B() + '/leaves'), F.where('status', '==', 'pending'), F.orderBy('appliedAt', 'desc')), function (s) {
        cache.pending = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
        var fresh = [];
        if (seenPending) s.docChanges().forEach(function (ch) { if (ch.type === 'added' && !seenPending[ch.doc.id]) fresh.push(ch.doc.id); });
        seenPending = seenPending || {};
        cache.pending.forEach(function (l) { seenPending[l.id] = true; });
        emit('pending');
        if (fresh.length) emit('newLeave:' + fresh[0]);
      }, errs('pending')));
      // Leaves from a week ago on, for the daily leave limit (rankLeaves)
      unsubs.push(F.onSnapshot(F.query(c(B() + '/leaves'), F.where('to', '>=', Rules.addDays(today(), -RANK_PAST_DAYS))), function (s) {
        cache.recentLeaves = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
        scheduleRank();
        // Those the staff cancelled and the owner has not seen yet; a new one while the app is open is told at once
        var ids = visibleCancelled().map(function (l) { return l.id; }), had = seenCancelled;
        seenCancelled = ids;
        if (ids.join() !== (had || []).join()) emit('cancelled');
        if (had) ids.filter(function (id) { return had.indexOf(id) < 0; }).slice(0, 1).forEach(function (id) { emit('leaveCancelled:' + id); });
      }, errs('recentLeaves')));
      // Staff asking to correct their details, waiting for an answer
      unsubs.push(F.onSnapshot(F.query(c(B() + '/corrections'), F.where('status', '==', 'pending')), function (s) {
        cache.corrections = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); })
          .sort(function (a, b) { return (ms(a.createdAt) || 0) - (ms(b.createdAt) || 0); });
        emit('corrections');
      }, errs('corrections')));
      // Staff asking for an advance or resigning, waiting for an answer
      unsubs.push(F.onSnapshot(F.query(c(B() + '/staffRequests'), F.where('status', '==', 'pending')), function (s) {
        cache.requests = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); })
          .sort(function (a, b) { return (ms(a.createdAt) || 0) - (ms(b.createdAt) || 0); });
        emit('requests');
      }, errs('requests')));
      // Check-ins and check-outs sent as a photo, waiting for an answer
      unsubs.push(F.onSnapshot(F.query(c(B() + '/attendance'), F.where('wait', '==', true)), function (s) {
        cache.asks = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
        emit('asks');
      }, errs('asks')));
      // Who has a profile photo, and since when (the photos themselves are read once: loadFaces)
      unsubs.push(F.onSnapshot(F.query(c(B() + '/members'), F.where('photoAt', '>', new Date(0))), function (s) {
        cache.photoAt = {};
        s.docs.forEach(function (x) { cache.photoAt[x.data().empId] = { uid: x.id, at: ms(x.data().photoAt) }; });
        emit('photos');
      }, errs('photos')));
      watchToday();
    } else if (ctx.role === 'staff') {
      // The record disappears when the owner deletes this staff member or the whole business
      unsubs.push(F.onSnapshot(d(B() + '/staff/' + ctx.empId), function (s) {
        if (!s.exists() && !s.metadata.fromCache) { cache.myStaff = null; emit('staffGone'); return; }
        cache.myStaff = s.data() || null; emit('myStaff');
      }, function (e) {
        console.warn('listen myStaff', e && e.message);
        emit(e && e.code === 'permission-denied' ? 'staffGone' : 'error:myStaff');
      }));
      // Metadata changes too: when the phone opened offline and the server then confirms there are
      // still no leaves, only the metadata changes, and that is when the list counts as loaded
      unsubs.push(F.onSnapshot(F.query(c(B() + '/leaves'), F.where('empId', '==', ctx.empId), F.orderBy('appliedAt', 'desc')), META, function (s) {
        cache.myLeaves = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
        // With no internet the first answer is the phone's empty memory copy, not "no leaves"
        var was = cache.myLeavesLoaded;
        if (!s.metadata.fromCache) cache.myLeavesLoaded = true;
        if (news(s, was, cache.myLeavesLoaded)) emit('myLeaves');
      }, errs('myLeaves')));
      unsubs.push(F.onSnapshot(F.query(c(B() + '/staffRequests'), F.where('staffUid', '==', Firebase.uid())), META, function (s) {
        cache.myRequests = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); })
          .sort(function (a, b) { return (ms(b.createdAt) || Date.now()) - (ms(a.createdAt) || Date.now()); });
        var was = cache.myRequestsLoaded;
        if (!s.metadata.fromCache) cache.myRequestsLoaded = true;
        if (news(s, was, cache.myRequestsLoaded)) emit('myRequests');
      }, errs('myRequests')));
      unsubs.push(F.onSnapshot(F.query(c(B() + '/corrections'), F.where('staffUid', '==', Firebase.uid())), META, function (s) {
        cache.myCorrections = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); })
          .sort(function (a, b) { return (ms(b.createdAt) || Date.now()) - (ms(a.createdAt) || Date.now()); });
        var was = cache.myCorrectionsLoaded;
        if (!s.metadata.fromCache) cache.myCorrectionsLoaded = true;
        if (news(s, was, cache.myCorrectionsLoaded)) emit('myCorrections');
      }, errs('myCorrections')));
      watchToday();
    }
  }

  // Today's attendance (everyone for the owner, own row for staff); re-armed after midnight
  var todayUnsub = null, upcomingUnsub = null, todayDate = null, todayTimer = null, todayCleanup = null;
  function watchToday() {
    var t = today();
    if (todayUnsub && todayDate === t) return;
    if (todayUnsub) todayUnsub();
    todayDate = t;
    cache.todayLoaded = false;
    if (ctx.role === 'owner') {
      // Leaves that end today or later (who is off today / soon); single-field range, no extra index
      if (upcomingUnsub) upcomingUnsub();
      upcomingUnsub = F.onSnapshot(F.query(c(B() + '/leaves'), F.where('to', '>=', t)), function (s) {
        cache.upcoming = s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
        emit('upcoming');
      }, function (e) { console.warn('listen upcoming', e && e.message); });
    }
    var q = ctx.role === 'owner'
      ? F.query(c(B() + '/attendance'), F.where('date', '==', t))
      : F.query(c(B() + '/attendance'), F.where('empId', '==', ctx.empId), F.where('date', '==', t));
    todayUnsub = F.onSnapshot(q, META, function (s) {
      var m = {}; s.docs.forEach(function (x) { m[x.data().empId] = settled(x.data()); });
      cache.today = m; cache.myToday = ctx.role === 'staff' ? (m[ctx.empId] || null) : null;
      var was = cache.todayLoaded;
      if (!s.metadata.fromCache) cache.todayLoaded = true;
      if (news(s, was, cache.todayLoaded)) emit('today');
    }, function (e) { console.warn('listen today', e && e.message); cache.todayLoaded = true; emit('today'); });
    if (!todayCleanup) {
      todayCleanup = function () {
        if (todayUnsub) todayUnsub(); todayUnsub = null;
        if (upcomingUnsub) upcomingUnsub(); upcomingUnsub = null;
        clearInterval(todayTimer); todayCleanup = null;
      };
      unsubs.push(todayCleanup);
    }
    clearInterval(todayTimer);
    todayTimer = setInterval(function () { if (today() !== todayDate) { watchToday(); emit('day'); } }, 60000);
  }

  // ---------- settings & calendar ----------
  function settings() { return Rules.settingsOf(cache.biz && cache.biz.settings); }
  // The salary rules: the owner's own, or for staff those in the rule book. advancePct: how much of a month's
  // salary staff may ask for as an advance, less what they still owe
  // weekCap: most offs in one week (0 = no limit)
  function policy() { return Object.assign({}, Store.DEFAULT_POLICY, ctx.role === 'staff' ? cache.biz && cache.biz.policy : Store.getPolicy()); }
  function tz() { return settings().tzOffsetMin; }
  function today() { return Rules.localDateOf(now(), tz()); }
  function closureList() { return Object.keys(cache.closures); }
  function isClosedDay(iso) { var s = settings(); return !s.openDays[Rules.weekday(iso)] || !!cache.closures[iso]; }

  // ---------- plan ----------
  // The plan that counts: a bought one, or when that is over the time given or paid for in cash under it (server/lib.js → nextPlan)
  function planOf(b) {
    var p = (b && b.plan) || {}, u = p.under;
    return u && Rules.planTier(p.tier, runsUntil(p), now()) === 'free' && Rules.planTier(u.tier, ms(u.expiresAt), now()) !== 'free' ? u : p;
  }
  function planTier() {
    var p = planOf(cache.biz);
    return Rules.planTier(p.tier, runsUntil(p), now());
  }
  // The store tells of a renewal a little after the old time is over: nobody is paused in between
  function runsUntil(p) { var e = ms(p.expiresAt); return e && p.willRenew ? e + DAY : e; }
  // Where a business stands: { kind, tier, ends (ms, null = no end) }. kind: 'trial' (the free 30 days, also just before
  // they start), 'paid', 'given' (free, by the admin) or 'ended' (no plan: staff are paused, nothing is deleted)
  function subscription(b) {
    var p = planOf(b), ends = ms(p.expiresAt), tier = Rules.planTier(p.tier, runsUntil(p), now());
    if (tier === 'free' && p.source === 'trial' && !Billing.open()) return { kind: 'trial', tier: 'max', ends: null };
    var kind = tier === 'free' ? (p.source || b.trialStartedAt ? 'ended' : 'trial') : p.source === 'trial' ? 'trial' : p.source === 'admin' ? 'given' : 'paid';
    return { kind: kind, tier: tier, ends: ends };
  }
  function staffLimit() {
    var s = subscription(cache.biz || {});
    return Rules.PLANS[s.kind === 'trial' ? 'max' : s.tier];
  }
  function locked() { return ctx.role === 'owner' && !!cache.biz && subscription(cache.biz).kind === 'ended'; }
  // Every business starts with 30 free days, once (firestore.rules → validTrial), with the biggest plan. They begin by
  // themselves when the owner's app opens. A trial begun in an older version keeps its end and gets the biggest plan.
  var TRIAL_DAYS = 30, trialBusy = false;
  function keepTrial() {
    var b = cache.biz, p = planOf(b), s = subscription(b);
    if (trialBusy || s.kind !== 'trial' || Rules.planRank(s.tier) >= Rules.planRank('max')) return;
    var on = s.tier !== 'free';
    var upd = { plan: { tier: 'max', source: 'trial', updatedAt: F.serverTimestamp(), expiresAt: on ? p.expiresAt : F.Timestamp.fromMillis(now() + TRIAL_DAYS * DAY) } };
    if (!on) upd.trialStartedAt = F.serverTimestamp();
    trialBusy = true;
    F.updateDoc(d('businesses/' + Firebase.uid()), upd).catch(function (e) { console.warn('trial', e && e.message); }).then(function () { trialBusy = false; });
  }
  // A plan is called by what it covers
  function planName(tier) { return tier === 'free' ? 'No plan' : Rules.PLANS[tier] === Infinity ? 'Any number of staff' : Rules.PLANS[tier] + ' staff'; }
  // With the name the admin gave a variation of it
  function packName(tier, vname) { return planName(tier) + (vname && tier !== 'free' ? ' · ' + vname : ''); }
  function planLabel(b) { var s = subscription(b || {}); return s.kind === 'trial' ? 'Free trial' : packName(s.tier, planOf(b).vname); }
  // The same as HTML: the admin's own words are not translated
  function planText(b) { var s = subscription(b || {}); return '<span>' + (s.kind === 'trial' ? 'Free trial' : planName(s.tier)) + '</span>' + (planOf(b).vname && s.kind !== 'trial' && s.tier !== 'free' ? ' <span translate="no">· ' + UI.esc(planOf(b).vname) + '</span>' : ''); }
  // What only a plan that is paid for, or given by the admin, has (Rules.FEATURES). Never the free trial
  function can(f, b) {
    b = b || cache.biz; var s = subscription(b || {});
    return !!b && (s.kind === 'paid' || s.kind === 'given') && Rules.planHas(planOf(b), f);
  }
  // Until when staff have a feature of the plan (ms; 0 = no): in each staff record (pdfUntil: downloading payslips, bellUntil:
  // the alarm), since staff cannot read the plan, and so that it ends by itself with the plan
  var FAR = 4102444800000; // 2100: the plan has no end
  function until(f) { return can(f) ? runsUntil(planOf(cache.biz)) || FAR : 0; }
  function canBell() { return +(cache.myStaff || {}).bellUntil > now(); }
  function canDownload() { return ctx.role === 'owner' || +(cache.myStaff || {}).pdfUntil > now(); }

  // ---------- owner: business ----------
  var DEFAULT_SETTINGS = { tzOffsetMin: 330, openDays: [true, true, true, true, true, true, true], openTime: '10:00', closeTime: '20:00', noticeHours: 6, lateGraceMin: 10, missingOutGraceMin: 60, selfieDays: 45, defaultRadius: 100, leaveCap: 0 };
  async function createBusiness(f) {
    var uid = Firebase.uid();
    var data = {
      ownerUid: uid, ownerName: f.ownerName, ownerPhone: f.ownerPhone || '', ownerEmail: (f.ownerEmail || '').toLowerCase(),
      name: f.name, category: f.category || '', type: f.type || '', city: f.city || '', address: f.address || '',
      staffCountDeclared: Math.max(0, parseInt(f.staffCount, 10) || 0),
      mapsUrl: f.mapsUrl || '',
      settings: Object.assign({}, DEFAULT_SETTINGS), createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp(),
      // the Terms, Data processing terms and Privacy Notice the owner agreed to on the setup form
      terms: { version: legalVersion(), at: F.serverTimestamp() }
    };
    // One account is a business or a staff member, never both (the rules refuse it): details given as
    // staff go in the same step
    var b = F.writeBatch(db());
    ['letter', 'resume', 'job1', 'job2', 'job3', 'photo'].forEach(function (f) { b.delete(d('profiles/' + uid + '/files/' + f)); });
    b.delete(d('profiles/' + uid));
    b.set(d('businesses/' + uid), data);
    await b.commit();
    ctx.role = 'owner'; ctx.bizId = uid; cache.biz = Object.assign({}, data, { terms: { version: legalVersion(), at: new Date() } });
    publishRulebook();
  }
  // ---------- terms and notices ----------
  function legalVersion() { return (window.APP_CONFIG && APP_CONFIG.legal && APP_CONFIG.legal.version) || ''; }
  // The owner agreed to the current Terms (shown again when the documents change)
  function termsAccepted() { var t = cache.biz && cache.biz.terms; return !!(t && t.version === legalVersion()); }
  async function acceptTerms() {
    var v = legalVersion();
    await F.updateDoc(d(B()), { terms: { version: v, at: F.serverTimestamp() }, updatedAt: F.serverTimestamp() });
    if (cache.biz) cache.biz.terms = { version: v, at: new Date() };
  }
  // Staff: read the notice to staff (kept on the phone and in their link to the business)
  function noticeKey() { return 'staffkart.notice.' + Firebase.uid() + '.' + ctx.bizId; }
  function noticeRead() { var v = legalVersion(); return cache.noticeVersion === v || localStorage.getItem(noticeKey()) === v; }
  function markNoticeRead() {
    var v = legalVersion();
    localStorage.setItem(noticeKey(), v);
    cache.noticeVersion = v;
    return F.updateDoc(d('businesses/' + ctx.bizId + '/members/' + Firebase.uid()), { noticeVersion: v, noticeAt: F.serverTimestamp(), adult: true });
  }
  // Older versions kept check-in photos for 90 days unless changed, and for up to 10 years; now 45 days, at most 1 year
  function capPhotoDays() {
    var s = cache.biz && cache.biz.settings, n = Rules.photoDays(s);
    if (ctx.role === 'owner' && s && s.selfieDays && s.selfieDays !== n) { s.selfieDays = n; return updateSettings({ selfieDays: n }).then(publishRulebook); }
    return Promise.resolve();
  }
  function updateBusiness(fields) {
    var upd = Object.assign({}, fields, { updatedAt: F.serverTimestamp() });
    return F.updateDoc(d(B()), upd);
  }
  function updateSettings(s) {
    var upd = { updatedAt: F.serverTimestamp() };
    Object.keys(s).forEach(function (k) { upd['settings.' + k] = s[k]; });
    return F.updateDoc(d(B()), upd);
  }

  // ---------- owner: stores (geofence) ----------
  function boundsFor(lat, lng, radius) {
    // Bounding box a little larger than the circle (server-side sanity check; the app checks the circle)
    var r = radius * 1.15 + 15;
    var dLat = r / 111320, dLng = r / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
  }
  function saveStore(id, st) {
    var lat = +st.lat, lng = +st.lng, radius = Math.round(+st.radius);
    var data = Object.assign({ name: st.name.trim(), address: (st.address || '').trim(), lat: lat, lng: lng, radius: radius, active: st.active !== false, updatedAt: F.serverTimestamp() }, boundsFor(lat, lng, radius),
      st.wifi && st.wifi.length ? { wifi: st.wifi.slice(0, 20), wifiName: (st.wifiName || '').slice(0, 60) } : {});
    return id ? F.setDoc(d(B() + '/stores/' + id), data) : F.addDoc(c(B() + '/stores'), data);
  }
  function deleteStore(id) { return F.deleteDoc(d(B() + '/stores/' + id)); }

  // ---------- owner: closures ----------
  function addClosure(date, reason) { return F.setDoc(d(B() + '/closures/' + date), { date: date, reason: reason || '', createdAt: F.serverTimestamp() }); }
  // The owner's own leave: from and to (or one half of a day), and whether staff may take leave then
  function addOwnerAway(from, to, part, staffOk) {
    var w = F.writeBatch(db());
    for (var x = from; x <= to; x = Rules.addDays(x, 1)) w.set(d(B() + '/ownerAway/' + x), { date: x, part: part, staffOk: !!staffOk, createdAt: F.serverTimestamp() });
    return w.commit();
  }
  function removeOwnerAway(dates) {
    var w = F.writeBatch(db()); dates.forEach(function (x) { w.delete(d(B() + '/ownerAway/' + x)); });
    return w.commit();
  }
  function removeClosure(date) { return F.deleteDoc(d(B() + '/closures/' + date)); }

  // ---------- owner: leaves ----------
  function decideLeave(id, status, extra) {
    // From a card drawn before the staff member cancelled: an answer now would bring the leave back
    if (status !== 'cancelled' && (cache.recentLeaves || []).some(function (l) { return l.id === id && byStaff(l); })) return Promise.reject(new Error('They have already cancelled this leave.'));
    var upd = { status: status, decidedAt: F.serverTimestamp(), decidedBy: Firebase.uid() };
    if (extra && 'waived' in extra) { upd.waived = !!extra.waived; upd.countAs = extra.countAs || ''; }
    if (extra && extra.note != null) upd.ownerNote = String(extra.note).slice(0, 300);
    return F.updateDoc(d(B() + '/leaves/' + id), upd);
  }
  async function leavesFor(empId) {
    var s = await fresh(F.query(c(B() + '/leaves'), F.where('empId', '==', empId)));
    return s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); })
      .sort(function (a, b) { return (ms(b.appliedAt) || 0) - (ms(a.appliedAt) || 0); });
  }
  // From the 1st where the late rule is on: lates are counted from the start of the month
  function sinceFirst(from, to) { return settings().lateRule.some(function (r) { return r.n && r.from <= to; }) ? from.slice(0, 8) + '01' : from; }
  // One person's days before today, from the 1st of the month (last month in its first days): { att, leaves },
  // null until read. Read once a day, and again after the owner corrects one of them on this phone
  var earlier = {};
  function firstBefore() { return Rules.addDays(today(), -6).slice(0, 8) + '01'; }
  function daysBefore(empId) {
    var key = ctx.bizId + ' ' + empId + ' ' + today(), x = earlier[key];
    if (x) return x.att ? x : null;
    x = earlier[key] = {};
    x.wait = Promise.all([attendanceFor(empId, firstBefore(), Rules.addDays(today(), -1)), ctx.role === 'staff' ? [] : leavesFor(empId)]).then(function (r) {
      if (earlier[key] !== x) return;
      x.att = r[0]; x.leaves = r[1]; emit('today');
    }).catch(function () { if (earlier[key] === x) delete earlier[key]; }); // no internet: tried again when it is needed next
    return null;
  }
  // Done when today can be counted for this person (or could not be read)
  function monthRead(empId) {
    if (!Rules.lateRuleOn(settings(), today())) return Promise.resolve();
    daysBefore(empId);
    return earlier[ctx.bizId + ' ' + empId + ' ' + today()].wait;
  }
  // Today for one person as it counts, with the lates of the month before it. counting: those are still being read
  function dayToday(empId, att, leaves) {
    var t = today(), staff = ctx.role === 'staff', emp = staff ? {} : Store.getEmployee(empId) || {}, doc = (staff ? cache.myStaff : cache.staff[empId]) || {}, one = {};
    one[t] = att || {};
    var day = evaluateWith(emp, doc, t, t, one, leaves).days[0];
    if (!day.lateNo || t.slice(8) === '01') return day;
    var m = daysBefore(empId);
    if (!m) { day.counting = true; return day; }
    return evaluateWith(emp, doc, t, t, Object.assign({}, m.att, one), leaves.concat(m.leaves.filter(function (l) { return (l.to || l.from) < t; }))).days[0];
  }
  // Staff: every day up to today as it counts; null until it is read
  function myDays() {
    if (!cache.myStaff || !cache.biz || !cache.todayLoaded || !cache.myLeavesLoaded) return null;
    var m = daysBefore(ctx.empId), t = today(), att; if (!m) return null;
    att = Object.assign({}, m.att); if (cache.myToday) att[t] = cache.myToday;
    return evaluateWith({}, cache.myStaff, firstBefore(), t, att, cache.myLeaves || []).days;
  }

  // Owner, Payroll: everyone's attendance and leave applications for a period in one read each,
  // instead of two reads per employee. Much quicker, and on a weak connection the difference is
  // between about 10 seconds and never finishing (many reads at once stall there).
  async function periodData(from, to) {
    from = sinceFirst(from, to); to = Rules.lateUntil(settings(), to); // a later late day can make an earlier one a half day
    // both at once; Promise.all so that with no internet the second failure is handled too
    var both = await Promise.all([
      fresh(F.query(c(B() + '/attendance'), F.where('date', '>=', from), F.where('date', '<=', to))),
      fresh(F.query(c(B() + '/leaves'), F.where('to', '>=', from)))
    ]);
    var att = {}, apps = {};
    both[0].docs.forEach(function (x) { var v = settled(x.data()); (att[v.empId] = att[v.empId] || {})[v.date] = v; });
    both[1].docs.forEach(function (x) {
      var v = Object.assign({ id: x.id }, x.data());
      if (!(v.from > to)) (apps[v.empId] = apps[v.empId] || []).push(v);   // only leaves that touch the period count
    });
    Object.keys(apps).forEach(function (k) { apps[k].sort(function (p, q) { return (ms(q.appliedAt) || 0) - (ms(p.appliedAt) || 0); }); });
    return { attendance: function (empId) { return att[empId] || {}; }, leaves: function (empId) { return apps[empId] || []; } };
  }
  async function recentLeaves(n) {
    var s = await fresh(F.query(c(B() + '/leaves'), F.orderBy('appliedAt', 'desc'), F.limit(n || 40)));
    return s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
  }

  // ---------- attendance ----------
  async function attendanceFor(empId, from, to) {
    var s = await fresh(F.query(c(B() + '/attendance'), F.where('empId', '==', empId), F.where('date', '>=', from), F.where('date', '<=', to)));
    var m = {}; s.docs.forEach(function (x) { m[x.data().date] = settled(x.data()); });
    return m;
  }
  function ownerFix(empId, date, status, note) {
    var data = { empId: empId, date: date, ownerStatus: status || F.deleteField(), ownerNote: (note || '').slice(0, 300), ownerAt: F.serverTimestamp() };
    if (!status) { data.ownerStatus = F.deleteField(); }
    delete earlier[ctx.bizId + ' ' + empId + ' ' + today()]; if (window.Insights) Insights.forget();
    return F.setDoc(d(B() + '/attendance/' + empId + '_' + date), data, { merge: true }).then(function () {
      if (date >= today()) return;
      if (status) noOut.list = noOut.list.filter(function (x) { return x.empId !== empId || x.date !== date; });
      else noOut.key = ''; // back to what the app worked out: looked up again
      emit('asks');
    });
  }
  // Owner: days of the last week on which someone checked in and never out, for the owner to decide
  // ponytail: reads the week's attendance once each time the app opens; a list kept on the server once shops are big
  var noOut = { key: '', list: [] };
  function loadNoOut() {
    var key = ctx.bizId + ' ' + today(), t = today();
    if (ctx.role !== 'owner' || !cache.staffLoaded || noOut.key === key) return;
    if (noOut.key.split(' ')[0] !== ctx.bizId) noOut.list = [];
    noOut.key = key;
    var from = Rules.addDays(t, -7);
    periodData(from, Rules.addDays(t, -1)).then(function (r) {
      if (noOut.key !== key) return;
      var list = [];
      Object.keys(cache.staff).forEach(function (id) {
        var att = r.attendance(id);
        Object.keys(att).forEach(function (date) {
          if (date >= from && date < t && att[date].checkIn && !att[date].checkOut && !att[date].ownerStatus) list.push({ bizId: ctx.bizId, empId: id, date: date, att: att[date], leaves: r.leaves(id) });
        });
      });
      var changed = list.length || noOut.list.length;
      noOut.list = list;
      if (changed) emit('asks');
    }).catch(function () { if (noOut.key === key) noOut.key = ''; }); // no internet: tried again when Home is drawn next
  }
  function visibleNoOut() {
    return noOut.list.filter(function (x) {
      var one = {}; one[x.date] = x.att;
      if (x.bizId !== ctx.bizId || !cache.staff[x.empId] || !Store.getEmployee(x.empId)) return false;
      x.day = evaluateWith(Store.getEmployee(x.empId), cache.staff[x.empId], x.date, x.date, one, x.leaves).days[0];
      return !!x.day.flags.decide;
    }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : String(cache.staff[a.empId].name).localeCompare(cache.staff[b.empId].name); });
  }
  async function photo(photoId) {
    var s = await F.getDoc(d(B() + '/selfies/' + photoId));
    var data = s.exists() ? s.data().data : null;
    return picture(data);
  }
  // Faces: a small round picture of each person. The profile photo they chose (own: when it was set); without
  // one, cut from a check-in photo at most once a month and kept no longer than the check-in photos
  // themselves. Kept on this phone only.
  var faces = null, facesOf = '', faceTried = {};
  function faceKey() { return 'staffkart.faces.' + ctx.bizId + '.' + (ctx.empId || 'owner'); }
  function allFaces() {
    if (!faces || facesOf !== faceKey()) { facesOf = faceKey(); try { faces = JSON.parse(localStorage.getItem(faceKey())) || {}; } catch (e) { faces = {}; } }
    return faces;
  }
  function face(empId) { return ctx.bizId ? (allFaces()[empId] || {}).pic || '' : ''; }
  function setFace(empId, pic, at) {
    var f = allFaces();
    if (pic) f[empId] = { on: today(), pic: pic, own: at }; else delete f[empId];
    if (cache.photoAt[empId]) cache.photoAt[empId].at = at; else cache.photoAt[empId] = { uid: Firebase.uid(), at: at };
    try { localStorage.setItem(faceKey(), JSON.stringify(f)); } catch (e) { /* no room: read again next time */ }
  }
  function picture(data) { return /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(data) ? data : null; } // it goes into the page: only a picture
  // Looks at today's check-ins for people without a recent picture; true when there is a new one to show
  async function loadFaces() {
    if (!ctx.bizId || !cache.biz || !cache.todayLoaded) return false;
    var f = allFaces(), key = faceKey(), t = today(), oldest = Rules.addDays(t, -Rules.photoDays(settings()));
    var was = JSON.stringify(f), found = false, days = ctx.role === 'owner' ? cache.today : cache.myToday ? { me: cache.myToday } : {};
    var gone = function (id) { return ctx.role === 'owner' && cache.staffLoaded && (!cache.staff[id] || cache.staff[id].status === 'exited'); };
    Object.keys(f).forEach(function (id) { if (f[id].own ? gone(id) : f[id].on < oldest || (gone(id) && !cache.staff[id])) delete f[id]; });
    // Profile photos that are new, changed or taken away
    var photos = cache.photoAt;
    await Promise.all(Object.keys(photos).map(async function (id) {
      var p = photos[id], k = 'own' + id + p.at;
      if (gone(id) || (ctx.role === 'staff' && id !== ctx.empId) || (f[id] && f[id].own === p.at) || faceTried[k]) return;
      faceTried[k] = true;
      try {
        var file = await fileOf(p.uid, 'photo'), pic = file && picture(file.data);
        if (pic) { f[id] = { on: t, pic: pic, own: p.at }; found = true; } else if (f[id] && f[id].own) { delete f[id]; found = true; }
      } catch (e) { delete faceTried[k]; /* offline: next time */ }
    }));
    var todo = Object.keys(days).map(function (k) { return days[k]; }).filter(function (a) {
      var p = a.checkIn;
      // not in the first 2 minutes, while a wrong photo can still be taken again
      return p && p.photo && !p.asked && now() - ms(p.at) > 120000 && !faceTried[p.photo] && !(f[a.empId] && (f[a.empId].own || f[a.empId].on > Rules.addDays(t, -30)));
    });
    await Promise.all(todo.map(async function (a) {
      faceTried[a.checkIn.photo] = true;
      try {
        var img = new Image(); img.src = await photo(a.checkIn.photo) || ''; await img.decode();
        var cv = document.createElement('canvas'), w = img.naturalWidth; cv.width = cv.height = 132;
        cv.getContext('2d').drawImage(img, 0, Math.min(w * .1, Math.max(0, img.naturalHeight - w)), w, w, 0, 0, 132, 132);
        f[a.empId] = { on: t, pic: cv.toDataURL('image/jpeg', .72) }; found = true;
      } catch (e) { /* the initials stay */ }
    }));
    if (f !== faces) return false; // signed out meanwhile
    if (JSON.stringify(f) !== was) { try { localStorage.setItem(key, JSON.stringify(f)); } catch (e) { /* no room: read again next time */ } }
    return found;
  }
  // Owner: delete photos past retention (the daily server job does this too when deployed)
  async function prunePhotos() {
    var cutoff = Rules.addDays(today(), -Rules.photoDays(cache.biz && cache.biz.settings));
    for (var n = 0; n < 10; n++) { // at most 2,000 each time the app opens
      var s = await F.getDocs(F.query(c(B() + '/selfies'), F.where('date', '<', cutoff), F.limit(200)));
      if (s.empty) return;
      var batch = F.writeBatch(db());
      s.docs.forEach(function (x) { batch.delete(x.ref); });
      await batch.commit();
      if (s.size < 200) return;
    }
  }

  // A photo the owner accepted (askIn, askOut) counts as the check-in or check-out, from the moment of the
  // first try. One still waiting or turned down is neither.
  function settled(a) {
    if (!a || !(a.askIn || a.askOut)) return a;
    var x = Object.assign({}, a);
    var as = function (k) { return Object.assign({}, k, { at: askedAt(k), asked: true }); };
    if (a.askIn && a.askInOk === true) x.checkIn = as(a.askIn);
    if (a.askOut && a.askOutOk === true && !a.checkOut) x.checkOut = as(a.askOut);
    return x;
  }
  function askedAt(k) { return (ms(k.at) || now()) - (k.waited || 0) * 1000; } // ms
  // Owner: the photos waiting for an answer, one entry for each, oldest first. A day the owner set by hand needs none.
  function visibleAsks() {
    var out = [];
    (cache.asks || []).forEach(function (a) {
      if (a.ownerStatus || (cache.staffLoaded && !cache.staff[a.empId])) return;
      [['in', 'askIn', 'askInOk'], ['out', 'askOut', 'askOutOk']].forEach(function (k) {
        if (a[k[1]] && a[k[2]] == null) out.push({ key: a.id + '_' + k[0], id: a.id, empId: a.empId, date: a.date, which: k[0], ask: a[k[1]], at: askedAt(a[k[1]]) });
      });
    });
    return out.sort(function (p, q) { return p.at - q.at; });
  }
  // ok: true or false; null takes the answer back
  function answerAsks(list, ok) {
    var b = F.writeBatch(db()), byDay = {};
    list.forEach(function (x) { (byDay[x.id] = byDay[x.id] || []).push(x.which); });
    Object.keys(byDay).forEach(function (id) {
      var a = (cache.asks || []).filter(function (x) { return x.id === id; })[0] || {}, upd = {};
      byDay[id].forEach(function (w) { upd[w === 'in' ? 'askInOk' : 'askOutOk'] = ok === null ? F.deleteField() : ok; });
      var after = Object.assign({}, a, upd);
      upd.wait = ok === null || !!((after.askIn && after.askInOk == null) || (after.askOut && after.askOutOk == null));
      b.update(d(B() + '/attendance/' + id), upd);
    });
    return b.commit().then(function () {
      // A check-out refused on a day gone by: that day now has none, and is the owner's to decide
      if (list.some(function (x) { return x.id.slice(-10) < today(); })) { noOut.key = ''; emit('asks'); }
    });
  }

  // Raw attendance doc -> the shape Rules.evaluateDay expects
  function toRulesAttendance(m) {
    var out = {};
    Object.keys(m).forEach(function (date) {
      var a = m[date];
      out[date] = {
        inAt: a.checkIn ? ms(a.checkIn.at) : null, outAt: a.checkOut ? ms(a.checkOut.at) : null,
        shift: a.checkOut && a.checkOut.start ? { start: a.checkOut.start, end: a.checkOut.end, fixed: !!a.checkOut.fixed } : null,
        isIn: !!a.checkIn || !!(a.askIn && a.askInOk !== false), isOut: !!a.checkOut || !!(a.askOut && a.askOutOk !== false),
        ownerStatus: a.ownerStatus || null, ownerNote: a.ownerNote || '', waiting: !!a.wait
      };
    });
    return out;
  }
  function toRulesLeaves(list) {
    return list.map(function (l) {
      return { id: l.id, from: l.from, to: l.to, duration: l.duration, half: l.half, status: l.status, appliedAt: ms(l.appliedAt), waived: !!l.waived, countAs: l.countAs || '', lateDates: l.lateDates, capDates: l.capDates, awayDates: l.awayDates };
    });
  }

  /*
   * Evaluate a period for one employee from everything known: app attendance, leave
   * applications, closures and the owner's own leave log (v1.9). Used for salary.
   */
  // The owner's book is the newest copy of an employee; the directory doc fills the gaps
  function staffCtx(emp, staffDoc) {
    staffDoc = staffDoc || {};
    emp = emp || {};
    var pick = function (k) { return emp[k] != null && emp[k] !== '' ? emp[k] : (staffDoc[k] != null ? staffDoc[k] : null); };
    return {
      joiningDate: pick('joiningDate'), lastWorkingDay: emp.status ? (emp.status === 'exited' ? emp.lastWorkingDay || null : null) : staffDoc.lastWorkingDay || null,
      status: pick('status') || 'active', attendanceFrom: pick('attendanceFrom'),
      shiftStart: pick('shiftStart'), shiftEnd: pick('shiftEnd'),
      weekOffDay: emp.weekOffDay != null && emp.weekOffDay !== '' ? +emp.weekOffDay : (emp.id ? null : staffDoc.weekOffDay != null ? staffDoc.weekOffDay : null),
      pausedFrom: staffDoc.pausedFrom || null, pauses: staffDoc.pauses || [], settled: emp.id ? settledOf(emp) : staffDoc.settled || []
    };
  }
  // The last 3 salaries saved: the days each covers and when it was saved first
  function settledOf(emp) {
    return (emp.months || []).filter(function (m) { return m.periodStart && m.periodEnd; }).slice(-3).map(function (m) { return { from: m.periodStart, to: m.periodEnd, at: Date.parse(m.createdAt || m.updatedAt) || 0 }; });
  }
  function evaluateWith(emp, staffDoc, from, to, att, apps) {
    return Rules.evaluateRange(from, to, dayCtx(emp, staffDoc, att, apps));
  }
  function dayCtx(emp, staffDoc, att, apps) {
    return {
      staff: staffCtx(emp, staffDoc), settings: cache.biz && cache.biz.settings, closures: closureList(), ownerAway: cache.ownerAway,
      applications: toRulesLeaves(apps || []), attendance: toRulesAttendance(att || {}),
      manualLeaves: ((emp && emp.leaves) || []).map(function (l) { return { date: l.date, type: l.type, duration: l.duration }; }),
      nowMs: now()
    };
  }
  // What the rule book makes of a request ([{ date, kind, days, why }]), and of staying away on a day ({ status, why })
  function leaveAs(l, staffDoc) { return Rules.leaveAs(toRulesLeaves([l])[0], dayCtx(Store.getEmployee(l.empId) || {}, staffDoc || cache.staff[l.empId], {}, [])); }
  function byRuleBook(emp, date, days, apps) { return Rules.byRuleBook(date, days, dayCtx(emp, cache.staff[emp.id], {}, apps)); }
  // Staff: how today counts, or would count if they checked out at outAt (ms)
  function myDay(outAt) {
    var a = Object.assign({}, cache.myToday);
    if (outAt) a.checkOut = Object.assign({ at: outAt }, myShift());
    return dayToday(ctx.empId, a, cache.myLeaves || []);
  }
  // fixed: judged by the set half-day time of these hours (Rules.dayMarks)
  function myShift() { var sh = Rules.shiftOf(cache.myStaff || {}, settings()); return { start: sh.start, end: sh.end, fixed: true }; }
  // Staff: when this phone should remind them, for the next two weeks; null while that is not known yet
  function myReminders(want) {
    var me = cache.myStaff, one = {};
    if (!me || !cache.biz || !cache.todayLoaded || !cache.myLeavesLoaded) return null;
    if (me.blocked) return [];
    if (cache.myToday) one[today()] = cache.myToday;
    // The alarm rings only while the shop's plan has it; being told of a missed day is not part of it
    if (!canBell()) want = Object.assign({}, want, { in: false, out: false });
    return Rules.reminders(dayCtx({}, me, one, cache.myLeaves || []), want, 14).filter(function (r) { return r.what === 'absent' || r.at < +me.bellUntil; });
  }
  async function evaluate(emp, staffDoc, from, to, extra) {
    var empId = emp.id || ctx.empId;
    var att = extra && extra.attendance ? extra.attendance : await attendanceFor(empId, sinceFirst(from, to), Rules.lateUntil(settings(), to));
    var apps = extra && extra.leaves ? extra.leaves : await leavesFor(empId);
    return evaluateWith(emp, staffDoc, from, to, att, apps);
  }
  // Does this employee have anything in the cloud that should drive the salary?
  function hasAppData(emp) {
    if (ctx.role !== 'owner' || !emp) return false;
    return !!(emp.attendanceFrom || (cache.staff[emp.id] && cache.staff[emp.id].attendanceFrom) || cache.staff[emp.id]);
  }
  // Pending requests from people still in the book
  function visiblePending() {
    return (cache.pending || []).filter(function (l) { return !cache.staffLoaded || cache.staff[l.empId]; });
  }

  function byStaff(l) { return l.status === 'cancelled' && !!l.cancelledAt; }
  // Leaves the staff cancelled themselves, until the owner taps OK. That writes decidedAt again, so it holds on
  // all the owner's phones (null: this phone's own OK, on its way to the server)
  function visibleCancelled() {
    return (cache.recentLeaves || []).filter(function (l) {
      return byStaff(l) && !(l.decidedAt === null || ms(l.decidedAt) >= ms(l.cancelledAt)) && (!cache.staffLoaded || cache.staff[l.empId]);
    }).sort(function (a, b) { return ms(a.cancelledAt) - ms(b.cancelledAt); });
  }

  // ---------- owner: payslips shared with staff ----------
  // Kept in step by Directory: every saved salary of everyone on the staff list, old ones too, so that one that could not
  // be sent (no internet, or saved before the person was on the list) goes later. This phone remembers what the cloud
  // has; a person's payslips are read once, the first time. Returns how many were written.
  var SLIP = ['payDate', 'periodStart', 'periodEnd', 'monthlySalary', 'workedDays', 'informedFull', 'informedHalf', 'uninformedFull', 'uninformedHalf', 'awayFull', 'awayHalf', 'awayCut',
    'grossEarned', 'unusedBonus', 'bonusType', 'informedExtraCut', 'uninformedPenalty', 'advanceAdjust', 'totalDeductions', 'netPay', 'netReleased', 'withheld', 'carryForward', 'paidStatus',
    'variablePay', 'targetPct', 'variableEarned', 'variablePaidOut', 'variablePaidAt', 'payoutCycle', 'variablePayout'];
  var slipsRefused = {};
  function slipsKey() { return 'staffkart.slips.' + ctx.bizId; }
  function slipText(m) { return JSON.stringify(SLIP.map(function (k) { return m[k] == null ? null : m[k]; })); }
  function slipsForget() { localStorage.removeItem(slipsKey()); }
  async function syncPayslips() {
    if (!ctx.bizId || ctx.role !== 'owner') return 0;
    var known = {}, n = 0, emps = Store.listEmployees(), key = slipsKey();
    try { known = JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { /* read again */ }
    var keep = function () { try { localStorage.setItem(key, JSON.stringify(known)); } catch (e) { /* no room: read again next time */ } };
    for (var i = 0; i < emps.length; i++) {
      var emp = emps[i], months = (emp.months || []).filter(function (m) { return m.payDate; }), path = B() + '/staff/' + emp.id + '/payslips';
      if (!cache.staff[emp.id] || (!months.length && !known[emp.id])) continue;
      if (!known[emp.id] || !known[emp.id].read) {
        var has = await fresh(c(path)), gone = known[emp.id] || {}; known[emp.id] = { read: 1 };
        has.docs.forEach(function (x) { known[emp.id][x.id] = gone[x.id] === '' ? '' : slipText(x.data()); });
        keep();
      }
      var mine = known[emp.id], dates = {};
      for (var j = 0; j < months.length; j++) {
        var m = months[j], text = slipText(m), at = path + '/' + m.payDate; dates[m.payDate] = 1;
        if (mine[m.payDate] === text || slipsRefused[at] === text) continue;
        var data = { empName: emp.name, bizName: (cache.biz && cache.biz.name) || '', updatedAt: F.serverTimestamp() };
        SLIP.forEach(function (k) { if (m[k] !== undefined) data[k] = m[k]; });
        try { await F.setDoc(d(at), data); mine[m.payDate] = text; keep(); n++; }
        catch (e) { if (!e || e.code !== 'permission-denied') throw e; slipsRefused[at] = text; console.warn('payslip', e.message); } // never the same one again and again
      }
      for (var date of Object.keys(mine)) if (mine[date] === '' && !dates[date]) { await F.deleteDoc(d(path + '/' + date)); delete mine[date]; keep(); } // see removePayslip
    }
    return n;
  }
  function removePayslip(empId, payDate) {
    if (!ctx.bizId || ctx.role !== 'owner' || !cache.staff[empId]) return Promise.resolve();
    try { // written again if a salary is saved for that date once more; and taken away later should it fail now
      var known = JSON.parse(localStorage.getItem(slipsKey())) || {}; (known[empId] = known[empId] || {})[payDate] = ''; localStorage.setItem(slipsKey(), JSON.stringify(known));
    } catch (e) { /* read again */ }
    return F.deleteDoc(d(B() + '/staff/' + empId + '/payslips/' + payDate)).catch(function () { /* ignore */ });
  }
  // Every business that has (or had) this Gmail on its staff list: the staff member's own
  // employment history, for as long as each employer keeps their record in StaffKart
  async function myJobs() {
    var email = Firebase.email();
    if (!email || !Firebase.emailVerified()) return [];
    var snap = await fresh(F.query(F.collectionGroup(db(), 'staff'), F.where('email', '==', email)));
    return snap.docs.map(function (x) {
      var s = x.data();
      var periods = (Array.isArray(s.stints) ? s.stints : []).map(function (p) { return { joinedAt: p.joinedAt || null, endedAt: p.endedAt || null }; });
      periods.push({ joinedAt: s.joiningDate || null, endedAt: s.status === 'exited' ? (s.lastWorkingDay || null) : null, current: s.status !== 'exited' });
      return { bizId: x.ref.parent.parent.id, empId: x.id, bizName: s.bizName || '', status: s.status, periods: periods, accessUntil: ms(s.accessUntil) };
    }).sort(function (a, b) {
      var la = a.periods[a.periods.length - 1].joinedAt || '', lb = b.periods[b.periods.length - 1].joinedAt || '';
      return (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || lb.localeCompare(la);
    });
  }
  // ---------- the right to correction ----------
  // Staff: ask the owner to correct something in their record or one day (field 'day'), or ask about a payslip
  // ('slip'): these two say which date. Their requests, with the answers, are in cache.myCorrections
  function askCorrection(f) {
    var me = cache.myStaff || {};
    return F.addDoc(c(B() + '/corrections'), Object.assign({
      empId: ctx.empId, staffUid: Firebase.uid(), staffName: String(me.name || Firebase.displayName() || '').slice(0, 80),
      field: f.field, current: String(f.current || '').slice(0, 200), wanted: String(f.wanted || '').slice(0, 200),
      note: String(f.note || '').slice(0, 300), status: 'pending', createdAt: F.serverTimestamp()
    }, f.date ? { date: f.date } : {}));
  }
  function withdrawCorrection(id) { return F.deleteDoc(d(B() + '/corrections/' + id)); }

  // ---------- advances and resignation asked for in the app ----------
  // Staff: how much more they may ask for now (the limit the owner's app publishes, less what is waiting)
  function advanceRoom() {
    var me = cache.myStaff || {};
    var waiting = (cache.myRequests || []).filter(function (r) { return r.kind === 'advance' && r.status === 'pending'; })
      .reduce(function (t, r) { return t + (+r.amount || 0); }, 0);
    return Math.max(0, Math.floor((+me.advanceLimit || 0) - waiting));
  }
  function staffRequest(extra) {
    var me = cache.myStaff || {};
    return F.addDoc(c(B() + '/staffRequests'), Object.assign({
      empId: ctx.empId, staffUid: Firebase.uid(), staffName: String(me.name || Firebase.displayName() || '').slice(0, 80), status: 'pending', createdAt: F.serverTimestamp()
    }, extra));
  }
  // form: 'cash', or 'product' with item = what they take from the shop, worth amount
  function askAdvance(amount, note, form, item) {
    var r = { kind: 'advance', amount: Math.round(+amount), note: String(note || '').slice(0, 200), form: form === 'product' ? 'product' : 'cash' };
    if (r.form === 'product') r.item = String(item || '').trim().slice(0, 80);
    return staffRequest(r);
  }
  // When a staff member may ask for an advance under the owner's settings: null now, else the first day
  // they can ({ date }) or the day of the month ({ day })
  function advanceWait(staff) {
    var s = settings(), t = today(), j = staff && staff.joiningDate;
    var from = j && s.advanceAfterDays ? Rules.addDays(j, s.advanceAfterDays) : null;
    if (from && t < from) return { date: from };
    if (+t.slice(8, 10) < s.advanceFromDay) return { day: s.advanceFromDay };
    return null;
  }
  // The last working day after a month's notice from today
  function resignDate() { return Rules.addDays(today(), NOTICE_DAYS); }
  function resign(note) { return staffRequest({ kind: 'resign', lastWorkingDay: resignDate(), note: String(note || '').slice(0, 200) }); }
  function withdrawRequest(id) { return F.deleteDoc(d(B() + '/staffRequests/' + id)); }
  // Owner: the employee is staying after all (date removed, exit undone or taken back on): their
  // resignation goes, so their app no longer shows a last working day
  function clearResignation(empId) {
    if (!ctx.bizId || ctx.role !== 'owner') return Promise.resolve();
    return fresh(F.query(c(B() + '/staffRequests'), F.where('empId', '==', empId))).then(function (s) {
      return Promise.all(s.docs.filter(function (x) { return x.data().kind === 'resign'; }).map(function (x) { return F.deleteDoc(x.ref); }));
    }).catch(function (e) { console.warn('clear resignation', e && e.message); });
  }
  // Owner: accept or decline
  function answerRequest(id, status, reply) {
    return F.updateDoc(d(B() + '/staffRequests/' + id), { status: status, reply: String(reply || '').slice(0, 300), decidedAt: F.serverTimestamp() });
  }
  // Owner: answer a request (done = the record was corrected)
  function answerCorrection(id, status, reply) {
    return F.updateDoc(d(B() + '/corrections/' + id), { status: status, reply: String(reply || '').slice(0, 300), decidedAt: F.serverTimestamp() });
  }

  async function myPayslips() {
    var s = await fresh(c(B() + '/staff/' + ctx.empId + '/payslips'));
    return s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); })
      .sort(function (a, b) { return (b.payDate || '').localeCompare(a.payDate || ''); });
  }

  // ---------- staff: leave + punches ----------
  // Written in a transaction so it fails at once when offline instead of being sent later
  // with a different (server) time.
  async function applyLeave(f) {
    var ref = F.doc(c(B() + '/leaves'));
    var data = {
      empId: ctx.empId, staffUid: Firebase.uid(), staffName: (cache.myStaff && cache.myStaff.name) || '',
      from: f.from, to: f.duration === 'half' ? f.from : f.to, duration: f.duration, category: f.category,
      reason: (f.reason || '').slice(0, 500), status: 'pending', appliedAt: F.serverTimestamp()
    };
    if (f.duration === 'half') data.half = f.half === 'second' ? 'second' : 'first';
    if (f.awayDates && f.awayDates.length) data.awayDates = f.awayDates; // they said yes to these although the owner is away
    await F.runTransaction(db(), async function (tx) { tx.set(ref, data); });
    return ref.id;
  }
  /*
   * Daily leave limit, kept by the owner's app (no server needed): for each day from a week ago on,
   * the waiting and approved requests take places in the order they were applied; the rest get the
   * day in capDates and count as uninformed there unless the owner waives it. leaveDays/{date} keeps
   * only how many places are taken (first and second half), so staff see a full day before applying.
   */
  var RANK_PAST_DAYS = 7, rankTimer = null, ranking = false, rankAgain = false;
  function scheduleRank() {
    clearTimeout(rankTimer);
    rankTimer = setTimeout(function () {
      if (ranking) { rankAgain = true; return; }   // one at a time: the next starts from what this one wrote
      ranking = true;
      rankLeaves().catch(function (e) { console.warn('leave limit', e && e.message); })
        .then(function () { ranking = false; if (rankAgain) { rankAgain = false; scheduleRank(); } });
    }, 800);
  }
  async function rankLeaves() {
    if (ctx.role !== 'owner' || !cache.recentLeaves || !cache.biz) return 0;
    var from = Rules.addDays(today(), -RANK_PAST_DAYS);
    var cap = Rules.settingsOf(cache.biz.settings || {}).leaveCap;
    var leaves = cache.recentLeaves.map(function (l) { return Object.assign({}, l, { appliedAt: ms(l.appliedAt) }); });
    var dates = {};
    leaves.forEach(function (l) { Rules.leaveParts(l).forEach(function (p) { if (p.date >= from) dates[p.date] = true; }); });
    var res = cap ? Rules.capRanking(leaves, cap, Object.keys(dates)) : { over: {}, taken: {} };
    var ops = [];
    leaves.forEach(function (l) {
      var cur = Array.isArray(l.capDates) ? l.capDates.slice().sort() : [];
      var next = cur.filter(function (x) { return x < from; }).concat(res.over[l.id] || []).sort();
      if (next.join() !== cur.join()) ops.push(['update', d(B() + '/leaves/' + l.id), { capDates: next }]);
    });
    var kept = await leaveDaysFor(from, '9999-12-31');
    Object.keys(res.taken).forEach(function (date) {
      var t = res.taken[date], k = kept[date];
      if (!t.first && !t.second) return;
      if (!k || k.first !== t.first || k.second !== t.second) ops.push(['set', d(B() + '/leaveDays/' + date), { date: date, first: t.first, second: t.second, updatedAt: F.serverTimestamp() }]);
    });
    Object.keys(kept).forEach(function (date) {
      var t = res.taken[date];
      if (!t || (!t.first && !t.second)) ops.push(['delete', d(B() + '/leaveDays/' + date)]);
    });
    for (var i = 0; i < ops.length; i += 400) {
      var batch = F.writeBatch(db());
      ops.slice(i, i + 400).forEach(function (o) { if (o[0] === 'delete') batch.delete(o[1]); else batch[o[0]](o[1], o[2]); });
      await batch.commit();
    }
    return ops.length;
  }
  // Daily leave limit: places already taken on these dates ({ date: { first, second } }), counts only
  // Staff on leave per day under the daily leave limit (counts only), { date: { first, second } }
  function leaveDaysQuery(from, to) { return F.query(c(B() + '/leaveDays'), F.where('date', '>=', from), F.where('date', '<=', to || from)); }
  function leaveDaysMap(s) {
    var out = {};
    s.forEach(function (x) { var v = x.data(); out[v.date || x.id] = { first: +v.first || 0, second: +v.second || 0 }; });
    return out;
  }
  async function leaveDaysFor(from, to) {
    return leaveDaysMap(await fresh(leaveDaysQuery(from, to)));
  }
  // Live counts while the apply screen is open; returns the function that stops listening
  function watchLeaveDays(from, to, cb) {
    return F.onSnapshot(leaveDaysQuery(from, to), function (s) { cb(leaveDaysMap(s)); }, function () { cb(null); });
  }
  function cancelLeave(id) { return F.updateDoc(d(B() + '/leaves/' + id), { status: 'cancelled', cancelledAt: F.serverTimestamp() }); }

  // Why they leave before their hours are done, when they do: { left: a type, leftNote: their words }
  function leftOf(p) { return !p.left ? {} : p.leftNote ? { left: p.left, leftNote: p.leftNote.slice(0, 200) } : { left: p.left }; }
  // p = { storeId, lat, lng, acc, dist, photo (JPEG data URL) }
  async function punch(which, p) {
    var date = today(), empId = ctx.empId, uid = Firebase.uid();
    var photoId = empId + '_' + date + '_' + which;
    var attRef = d(B() + '/attendance/' + empId + '_' + date);
    var mark = Object.assign({ at: F.serverTimestamp(), storeId: p.storeId, photo: photoId },
      p.wifi ? { wifi: p.wifi } : { lat: p.lat, lng: p.lng, acc: Math.round(p.acc), dist: Math.round(p.dist) });
    if (which === 'out') Object.assign(mark, myShift(), leftOf(p)); // the hours this check-out is judged by
    await F.runTransaction(db(), async function (tx) {
      tx.set(d(B() + '/selfies/' + photoId), { empId: empId, staffUid: uid, date: date, which: which, data: p.photo, at: F.serverTimestamp() });
      // merge: the owner may already have set this day, and that stays
      if (which === 'in') tx.set(attRef, { empId: empId, staffUid: uid, date: date, checkIn: mark }, { merge: true });
      else tx.update(attRef, { checkOut: mark });
    });
    return date;
  }
  // The phone could not place them: a photo the owner decides on. p: { photo, waited (s), why, and what the
  // phone did know: acc, dist, storeId }
  async function askPunch(which, p) {
    var date = today(), empId = ctx.empId, uid = Firebase.uid(), kind = 'ask' + which;
    var photoId = empId + '_' + date + '_' + kind, attRef = d(B() + '/attendance/' + empId + '_' + date);
    var ask = { at: F.serverTimestamp(), waited: Math.max(0, Math.min(1800, Math.round(p.waited || 0))), why: p.why, photo: photoId };
    if (p.storeId) ask.storeId = p.storeId;
    if (p.acc != null) { ask.acc = Math.round(p.acc); ask.dist = Math.round(p.dist); }
    if (which === 'out') Object.assign(ask, myShift(), leftOf(p));
    // a transaction, as in punch(): without internet it says so, where a batch would wait for ever
    await F.runTransaction(db(), async function (tx) {
      tx.set(d(B() + '/selfies/' + photoId), { empId: empId, staffUid: uid, date: date, which: kind, data: p.photo, at: F.serverTimestamp() });
      if (which === 'in') tx.set(attRef, { empId: empId, staffUid: uid, date: date, askIn: ask, wait: true }, { merge: true });
      else tx.update(attRef, { askOut: ask, wait: true });
    });
  }
  // A wrong photo can be taken again just after the check-in or check-out (the rules set the limit)
  function retakePhoto(which, photo) { return F.updateDoc(d(B() + '/selfies/' + ctx.empId + '_' + today() + '_' + which), { data: photo }); }
  async function myAttendance(from, to) { return attendanceFor(ctx.empId, from, to); }

  // ---------- push tokens ----------
  function saveDevice(token, platform) {
    if (!ctx.bizId || !token) return Promise.resolve();
    return F.setDoc(d(B() + '/devices/' + token), { uid: Firebase.uid(), role: ctx.role === 'owner' ? 'owner' : 'staff', platform: platform || 'web', updatedAt: F.serverTimestamp() });
  }
  function removeDevice(token) {
    if (!ctx.bizId || !token) return Promise.resolve();
    return F.deleteDoc(d(B() + '/devices/' + token)).catch(function () { /* ignore */ });
  }

  // ---------- admin ----------
  // Only the admin's account can read config/admin (its email is in firestore.rules), so being allowed is the answer
  var adminSaid = {}; // uid: the answer, asked once each time the app opens
  async function isAdmin() {
    var uid = Firebase.uid();
    if (uid in adminSaid) return adminSaid[uid];
    try { await F.getDocFromServer(d('config/admin')); localStorage.setItem(ADMIN_KEY, uid); return (adminSaid[uid] = true); }
    catch (e) { // no internet: asked again
      if (e && e.code === 'permission-denied') { adminSaid[uid] = false; if (localStorage.getItem(ADMIN_KEY) === uid) localStorage.removeItem(ADMIN_KEY); }
      return false;
    }
  }
  // The answer as this phone last heard it, at once: only which screen opens first. What it shows is up to firestore.rules
  var ADMIN_KEY = 'staffkart.admin';
  function knownAdmin() { var uid = Firebase.uid(); return !!uid && adminSaid[uid] !== false && localStorage.getItem(ADMIN_KEY) === uid; }
  // Has the emailed code been entered for this sign-in? Only then do the rules let the admin read anything, this included
  async function adminReady() {
    try { await F.getDocFromServer(d('demoRequests/ready')); return true; }
    catch (e) { if (e && e.code === 'permission-denied') return false; throw e; }
  }
  // Asks the code service (server/) for a code, or gives it the one typed. -> { status, why, wait }
  function adminCode(code) { return service(code ? '/admin/verify' : '/admin/code', code ? { code: code } : {}); }
  // Our service on Railway (server/), as the account signed in here. -> { status, ... }; status 0: no answer
  async function service(path, body) {
    try {
      var r = await fetch(APP_CONFIG.adminCodeUrl + path, {
        method: 'POST', headers: { Authorization: 'Bearer ' + await Firebase.idToken(), 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
      });
      return Object.assign({ status: r.status }, await r.json().catch(function () { return {}; }));
    } catch (e) { return { status: 0 }; }
  }
  // What each plan costs: what the admin saved, else Rules.PRICES
  async function planPrices() {
    var s = await F.getDoc(d('config/plans'));
    return Object.assign({}, Rules.PRICES, s.exists() ? s.data() : {});
  }
  function savePlanPrices(p) { return F.setDoc(d('config/plans'), Object.assign({}, p, { updatedAt: F.serverTimestamp() })); }
  async function allBusinesses() {
    var s = await F.getDocs(c('businesses'));
    return s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
  }
  // ponytail: the newest 1000 payments; the totals need a count kept on the server beyond that
  async function allOrders() {
    var s = await F.getDocs(F.query(c('orders'), F.orderBy('paidAt', 'desc'), F.limit(1000)));
    return s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
  }
  // "Book a demo" on the website, newest first: { name, phone, email, status: 'new' | 'contacted', at }
  async function demoRequests() {
    var s = await F.getDocs(F.query(c('demoRequests'), F.orderBy('at', 'desc'), F.limit(500)));
    return s.docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); });
  }
  function markDemo(id, status) { return F.updateDoc(d('demoRequests/' + id), { status: status }); }
  function removeDemo(id) { return F.deleteDoc(d('demoRequests/' + id)); }
  // Every employee of every business, by name. Work details only: what they were advanced is on the same
  // record, and is dropped here (legal/pages/privacy.html, section 5).
  // ponytail: reads every record each time; read them in pages once there are thousands
  var WORK_DETAILS = ['name', 'bizName', 'email', 'phone', 'status', 'joiningDate', 'lastWorkingDay', 'shiftStart', 'shiftEnd', 'weekOffDay', 'storeIds', 'stints', 'blocked', 'exitReason', 'createdAt'];
  async function allStaff() {
    var s = await F.getDocs(F.collectionGroup(db(), 'staff'));
    return s.docs.map(function (x) {
      var v = x.data(), out = { id: x.id, bizId: x.ref.parent.parent.id };
      WORK_DETAILS.forEach(function (k) { out[k] = v[k] == null ? null : v[k]; });
      return out;
    }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  }
  // When an employee joined in the app, or null
  async function joinedAppAt(bizId, empId) {
    var s = await F.getDocs(F.query(c('businesses/' + bizId + '/members'), F.where('empId', '==', empId)));
    return s.empty ? null : s.docs[0].data().linkedAt;
  }
  async function storesOf(bizId) { return (await F.getDocs(c('businesses/' + bizId + '/stores'))).docs.map(function (x) { return Object.assign({ id: x.id }, x.data()); }); }
  // When a plan paid for now ends: after the free trial or the time already paid for, never cutting it short
  function paidUntil(b, period) {
    var s = subscription(b), from = new Date(Math.max(now(), (s.kind === 'trial' || s.kind === 'paid') && s.ends || 0)), day = from.getDate();
    from.setMonth(from.getMonth() + (period === 'year' ? 12 : 1));
    if (from.getDate() !== day) from.setDate(0); // 31 January + 1 month = the last day of February
    return from.getTime();
  }
  // The admin received a payment outside the stores: the order, and the plan it pays for, in one step
  function recordPayment(b, o) {
    var w = F.writeBatch(db());
    w.set(F.doc(c('orders')), { bizId: b.id, bizName: b.name, tier: o.tier, vname: o.pack ? o.pack.name : '', period: o.period, amount: o.amount, method: o.method, ref: o.ref || '',
      status: 'paid', paidAt: F.serverTimestamp(), createdBy: Firebase.uid() });
    w.update(d('businesses/' + b.id), { plan: planBy('paid', o.tier, paidUntil(b, o.period), o.pack) });
    return w.commit();
  }
  function refundOrder(id) { return F.updateDoc(d('orders/' + id), { status: 'refunded' }); }
  // pack: which variation (Rules.packages); the plan keeps its features as they are today
  function planBy(source, tier, until, pack) {
    return Object.assign(pack ? { v: pack.v, vname: pack.name, has: pack.has } : {}, { tier: tier, source: source, grantedBy: Firebase.uid(), expiresAt: until ? F.Timestamp.fromMillis(until) : null,
      productId: null, store: null, willRenew: false, updatedAt: F.serverTimestamp() });
  }
  // The admin gives a business a plan free, for `days` or through the date `last`; 'free' stops the one it has
  function adminSetPlan(bizId, tier, days, last, pack) {
    return F.updateDoc(d('businesses/' + bizId), { plan: planBy('admin', tier, tier !== 'free' && (last ? Rules.atLocal(last, '23:59', 330) : now() + days * DAY), pack) });
  }
  // Registration details of deleted accounts are kept 180 days (IT Rules 2021 rule 3(1)(h)); an
  // admin's app removes the ones past that (a day's margin, so the rules can tell from the query)
  function purgeDeletedAccounts() { return purge('deletedAccounts', 'deletedAt', 181); }
  // Demo requests are kept 12 months (legal/pages/privacy.html, section 7)
  function purgeDemos() { return purge('demoRequests', 'at', 365); }
  // under: a document below each one that goes with it
  async function purge(path, field, days, under) {
    var cutoff = F.Timestamp.fromMillis(Date.now() - days * DAY), removed = 0;
    for (;;) {
      var old = await F.getDocs(F.query(c(path), F.where(field, '<', cutoff), F.limit(200)));
      if (old.empty) return removed;
      var batch = F.writeBatch(db());
      old.docs.forEach(function (x) { if (under) batch.delete(F.doc(x.ref, under)); batch.delete(x.ref); });
      await batch.commit();
      removed += old.size;
    }
  }

  return {
    ctx: function () { return ctx; }, cache: cache, onChange: onChange, emit: emit, resolveRole: resolveRole,
    useStaffRecord: useStaffRecord, joinBusiness: joinBusiness, myProfile: myProfile, saveProfile: saveProfile, memberOf: memberOf, fileOf: fileOf, picture: picture,
    rulebookData: rulebookData, publishRulebook: publishRulebook, rulebookOf: rulebookOf, start: start, stop: stop, storesReady: storesReady, settings: settings, tz: tz, today: today, ms: ms,
    closureList: closureList, isClosedDay: isClosedDay, planTier: planTier, staffLimit: staffLimit, planName: planName, planLabel: planLabel, subscription: subscription, locked: locked,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS, createBusiness: createBusiness, updateBusiness: updateBusiness, updateSettings: updateSettings,
    legalVersion: legalVersion, termsAccepted: termsAccepted, acceptTerms: acceptTerms, noticeRead: noticeRead, markNoticeRead: markNoticeRead, capPhotoDays: capPhotoDays,
    boundsFor: boundsFor, saveStore: saveStore, deleteStore: deleteStore, addClosure: addClosure, removeClosure: removeClosure,
    decideLeave: decideLeave, leavesFor: leavesFor, recentLeaves: recentLeaves, attendanceFor: attendanceFor, ownerFix: ownerFix,
    photo: photo, face: face, loadFaces: loadFaces, prunePhotos: prunePhotos, evaluate: evaluate, evaluateWith: evaluateWith, myDay: myDay, dayToday: dayToday, monthRead: monthRead, myDays: myDays, policy: policy, myReminders: myReminders, retakePhoto: retakePhoto, periodData: periodData, staffCtx: staffCtx, hasAppData: hasAppData,
    visiblePending: visiblePending, visibleCancelled: visibleCancelled, visibleAsks: visibleAsks, loadNoOut: loadNoOut, visibleNoOut: visibleNoOut, answerAsks: answerAsks, askPunch: askPunch, askedAt: askedAt, settled: settled, toRulesAttendance: toRulesAttendance, toRulesLeaves: toRulesLeaves,
    fresh: fresh, saveRole: saveRole, savedRole: savedRole, useSavedRole: useSavedRole, savedBizName: savedBizName, forgetRole: forgetRole, clear: clear,
    sinceFirst: sinceFirst, leaveAs: leaveAs, byRuleBook: byRuleBook, syncPayslips: syncPayslips, slipsForget: slipsForget, settledOf: settledOf, can: can, until: until, canBell: canBell, canDownload: canDownload, planText: planText, packName: packName, addOwnerAway: addOwnerAway, removeOwnerAway: removeOwnerAway, removePayslip: removePayslip, myPayslips: myPayslips, myJobs: myJobs,
    askCorrection: askCorrection, withdrawCorrection: withdrawCorrection, answerCorrection: answerCorrection,
    advanceRoom: advanceRoom, askAdvance: askAdvance, advanceWait: advanceWait, resignDate: resignDate, resign: resign, withdrawRequest: withdrawRequest, answerRequest: answerRequest, clearResignation: clearResignation,
    applyLeave: applyLeave, cancelLeave: cancelLeave, leaveDaysFor: leaveDaysFor, watchLeaveDays: watchLeaveDays, punch: punch, myAttendance: myAttendance,
    savedRole: savedRole, saveDevice: saveDevice, removeDevice: removeDevice, isAdmin: isAdmin, knownAdmin: knownAdmin, readInvites: readInvites, adminReady: adminReady, adminCode: adminCode, service: service, demoRequests: demoRequests, markDemo: markDemo, removeDemo: removeDemo, purgeDemos: purgeDemos, purge: purge, planPrices: planPrices, savePlanPrices: savePlanPrices, allBusinesses: allBusinesses, allStaff: allStaff, joinedAppAt: joinedAppAt, adminSetPlan: adminSetPlan, allOrders: allOrders, storesOf: storesOf, paidUntil: paidUntil, recordPayment: recordPayment, refundOrder: refundOrder, purgeDeletedAccounts: purgeDeletedAccounts,
    EXIT_ACCESS_DAYS: EXIT_ACCESS_DAYS, NOTICE_DAYS: NOTICE_DAYS, DAY: DAY
  };
})();

/*
 * Directory — publishes the owner's employee list (names, Gmail, shift, stores, status) to
 * businesses/{biz}/staff so staff can sign in, staff beyond the plan are paused, and
 * attendance knows each person's shift. Salaries and notes never leave the book; while payslips
 * are shared, so are the person's own advances (date and amount) and what is left to repay.
 */
window.Directory = (function () {
  'use strict';
  var F = window.FB;
  var timer = null, running = false, again = false;

  function payload(emp, bizName) {
    var exited = emp.status === 'exited';
    var lwd = exited && emp.lastWorkingDay ? emp.lastWorkingDay : null;
    return {
      name: String(emp.name || '').slice(0, 80) || 'Staff',
      bizName: String(bizName || '').slice(0, 80),
      email: String(emp.email || '').trim().toLowerCase(),
      phone: String(emp.phone || '').slice(0, 20),
      status: exited ? 'exited' : 'active',
      joiningDate: emp.joiningDate || null,
      lastWorkingDay: lwd,
      accessUntil: lwd ? F.Timestamp.fromMillis(Date.parse(lwd + 'T00:00:00Z') + Biz.EXIT_ACCESS_DAYS * Biz.DAY) : null,
      shiftStart: emp.shiftStart || null,
      shiftEnd: emp.shiftEnd || null,
      weekOffDay: emp.weekOffDay == null || emp.weekOffDay === '' ? null : +emp.weekOffDay,
      storeIds: Array.isArray(emp.storeIds) ? emp.storeIds.slice(0, 20) : [],
      attendanceFrom: emp.attendanceFrom || null,
      payableDay: emp.payableDay || 10,
      stints: (emp.stints || []).slice(-20).map(function (s) { return { joinedAt: s.joinedAt || null, endedAt: s.endedAt || null }; }),
      settled: Biz.settledOf(emp),
      pdfUntil: Biz.until('slips'), bellUntil: Biz.until('bell'),
      // ended by the employer: the reason they gave, which the staff member sees
      exitReason: exited && emp.terminated ? String(emp.terminated.reason === 'Other' ? emp.terminated.note : emp.terminated.reason + (emp.terminated.note ? ': ' + emp.terminated.note : '')).slice(0, 300) : null
    };
  }
  function same(a, b) {
    if (a && typeof a.toMillis === 'function') return !!b && typeof b.toMillis === 'function' && a.toMillis() === b.toMillis();
    return Store.same(a == null ? null : a, b == null ? null : b); // in any order: the database may turn the fields of a list round
  }

  async function syncAll() {
    var ctx = Biz.ctx();
    if (ctx.role !== 'owner' || !Biz.cache.staffLoaded || Store.ownerUid() !== Firebase.uid() || Firebase.isLeaving()) return 0;
    var bizName = (Biz.cache.biz && Biz.cache.biz.name) || '';
    var writes = 0;
    var emps = Store.listEmployees();
    var wants = emps.map(function (emp) { return payload(emp, bizName); });
    // Working staff beyond the plan are paused, the earliest added stay active.
    // ponytail: the owner's own app sets this, so a changed app could lift it; move it back to a
    // server once plans are sold (selling them needs one anyway, for the store's webhook).
    var plan = Rules.planBlocks(emps.map(function (emp, i) {
      var have = Biz.cache.staff[emp.id];
      return { id: emp.id, status: wants[i].status, createdAt: have && have.createdAt ? Biz.ms(have.createdAt) : Date.parse(emp.createdAt) || 0, blocked: false };
    }), Biz.staffLimit());
    var paused = {};
    plan.changes.forEach(function (c) { paused[c.id] = c.blocked; });
    for (var i = 0; i < emps.length; i++) {
      var emp = emps[i];
      var want = Object.assign(wants[i], { blocked: !!paused[emp.id] });
      var have = Biz.cache.staff[emp.id];
      // Days without a plan are kept, so that they never count as absences (Rules)
      if (want.blocked && !(have && have.blocked)) want.pausedFrom = Biz.today();
      if (!want.blocked && have && have.blocked && have.pausedFrom) {
        want.pauses = (have.pauses || []).slice(-49).concat({ from: have.pausedFrom, to: Biz.today() });
        want.pausedFrom = null;
      }
      var ref = F.doc(Firebase.db(), 'businesses/' + ctx.bizId + '/staff/' + emp.id);
      // A new sign-in email: the old Gmail's login link goes
      if (have && (have.email || '') !== want.email) await dropLinks(ctx.bizId, emp.id);
      if (Firebase.isLeaving()) return writes; // the account is being deleted
      if (!have || differs(want, have)) {
        var data = Object.assign({}, want, { updatedAt: F.serverTimestamp() });
        if (!have) data.createdAt = emp.createdAt ? F.Timestamp.fromMillis(Date.parse(emp.createdAt)) : F.serverTimestamp();
        await F.setDoc(ref, data, { merge: true });
        writes++;
      }
      // Advances go in a write of their own: refused (the other phone was first with the same, so nothing
      // changes), the same ones are not tried again, and the directory itself still goes out
      var adv = advancesPayload(emp), json = JSON.stringify(adv);
      if (have && refused[emp.id] !== json && differs(adv, have)) {
        try { await F.setDoc(ref, adv, { merge: true }); writes++; }
        catch (e) { refused[emp.id] = json; console.warn('advances not shared', e && e.message); }
      }
    }
    if ((Store.db().meta || {}).sharePayslips !== false) writes += await Biz.syncPayslips();
    // How many work here now, for the app team's list of businesses
    if (Biz.cache.biz && Biz.cache.biz.activeStaff !== plan.activeCount) {
      await F.updateDoc(F.doc(Firebase.db(), 'businesses/' + ctx.bizId), { activeStaff: plan.activeCount });
      writes++;
    }
    return writes;
  }
  // Login links of a staff record: they go when the person is removed or their Gmail changes
  async function dropLinks(bizId, empId) {
    var links = await Biz.fresh(F.query(F.collection(Firebase.db(), 'businesses/' + bizId + '/members'), F.where('empId', '==', empId)));
    await Promise.all(links.docs.map(function (x) { return F.deleteDoc(x.ref); }));
  }
  function differs(want, have) { return Object.keys(want).some(function (k) { return !same(want[k], have[k]); }); }
  // The staff member's own advances, what is still to repay and how much more they may ask for,
  // while the owner shares payslips and advances
  var refused = {}; // by employee: the advances the cloud did not take
  function advancesPayload(emp) {
    var on = (Store.db().meta || {}).sharePayslips !== false;
    var owed = Store.advanceOutstanding(emp);
    return {
      advances: on ? (emp.advances || []).slice(-100).map(function (a) { var x = { amount: +a.amount || 0, date: a.date || null }; if (a.item) x.item = a.item; return x; }) : [],
      advanceOutstanding: on ? owed : null,
      advanceLimit: on && emp.status !== 'exited' ? advanceCap(emp) : null
    };
  }
  // The owner's limit (Salary rules), as a share of the monthly salary, less what is still owed
  function advanceCap(emp) { return Math.max(0, Math.floor(Store.getPolicy().advancePct / 100 * (+emp.monthlySalary || 0) - Store.advanceOutstanding(emp))); }
  var retryDelay = 5000; // after a failure: tried again in 5 s, then longer, at most every minute (as the backup is)
  function run() {
    if (running) { again = true; return; }
    if (Biz.ctx().role !== 'owner' || Store.ownerUid() !== Firebase.uid() || Firebase.isLeaving()) return;
    running = true;
    Firebase.bookInStep().then(function () {
      Firebase.makeCopy().catch(function (e) { console.warn('backup copy', e && e.message); }); // when one is due
      return retryRemovals();
    }).then(syncAll).then(function () { retryDelay = 5000; }, function (e) {
      console.warn('directory sync', e && e.message);
      if (e && e.code === 'permission-denied') return; // refused, not unlucky
      clearTimeout(timer); timer = setTimeout(run, retryDelay); retryDelay = Math.min(60000, retryDelay * 2);
    })
      .then(function () { running = false; if (again) { again = false; schedule(); } });
  }
  // Something changed: soon, and if that fails the waits start again from 5 s (not from where earlier failures left them)
  function schedule() { retryDelay = 5000; clearTimeout(timer); timer = setTimeout(run, 600); }
  // Backed up and published now, not in a moment: the admin switches to another profile
  async function now() {
    clearTimeout(timer);
    if (Biz.ctx().role !== 'owner' || Store.ownerUid() !== Firebase.uid()) return;
    await Firebase.bookInStep(); await retryRemovals(); await syncAll();
  }
  // Employee deleted from the book: their sign-in record, shared payslips and check-in photos go too.
  // The deletion is noted on the phone first and crossed off only once the cloud has done it, so
  // one made with no internet is finished later, even if the app is closed in between.
  function removalsKey() { return 'staffkart.removals.' + (Biz.ctx().bizId || ''); }
  function removals() { try { return JSON.parse(localStorage.getItem(removalsKey()) || '[]'); } catch (e) { return []; } }
  function setRemovals(ids) { if (ids.length) localStorage.setItem(removalsKey(), JSON.stringify(ids)); else localStorage.removeItem(removalsKey()); }
  function without(id) { return removals().filter(function (x) { return x !== id; }); }
  async function remove(empId) {
    var ctx = Biz.ctx();
    if (ctx.role !== 'owner' || !empId) return false;
    setRemovals(without(empId).concat([empId]));
    var base = 'businesses/' + ctx.bizId;
    var db = Firebase.db();
    try {
      await Firebase.bookInStep();   // first the book without them, or the other phone would publish them again
      // The record first: once it is gone the rules let the owner remove their attendance too
      await F.deleteDoc(F.doc(db, base + '/staff/' + empId));
      await dropLinks(ctx.bizId, empId);
      // Their attendance (times and places), leave, check-in photos, requests and shared payslips
      var refs = [];
      var slips = await Biz.fresh(F.collection(db, base + '/staff/' + empId + '/payslips'));
      slips.docs.forEach(function (x) { refs.push(x.ref); });
      for (var name of ['attendance', 'leaves', 'selfies', 'corrections', 'staffRequests']) {
        var found = await Biz.fresh(F.query(F.collection(db, base + '/' + name), F.where('empId', '==', empId)));
        found.docs.forEach(function (x) { refs.push(x.ref); });
      }
      for (var i = 0; i < refs.length; i += 400) {
        var batch = F.writeBatch(db);
        refs.slice(i, i + 400).forEach(function (r) { batch.delete(r); });
        await batch.commit();
      }
      setRemovals(without(empId));
      return true;
    } catch (e) { console.warn('remove staff', e && e.message); return false; }
  }
  async function retryRemovals() {
    if (Biz.ctx().role !== 'owner' || Store.ownerUid() !== Firebase.uid()) return;
    var ids = removals();
    for (var i = 0; i < ids.length; i++) {
      if (Store.getEmployee(ids[i])) { setRemovals(without(ids[i])); continue; } // back in the book (restored from a backup)
      if (!(await remove(ids[i]))) return; // still offline: try again next time
    }
  }
  return { schedule: schedule, now: now, syncAll: syncAll, remove: remove, payload: payload, advanceCap: advanceCap };
})();
