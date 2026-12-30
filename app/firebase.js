/*
 * firebase.js — sign-in and cloud access (Firebase JS SDK, bundled as window.FB).
 *
 * Works the same on the phone (Capacitor WebView) and in a browser, so the end-to-end tests
 * exercise the real code against the Firebase emulators.
 *
 *  - Google sign-in: on the phone the native Google account picker (Capacitor plugin, which
 *    only hands back a token) and then Firebase sign-in in JS. Google is the only way in.
 *  - The owner's private salary book stays one document at users/{uid} (same as v1.9), packed
 *    small (dataZ) so that it never outgrows the cloud's 1 MB limit for one document. What the
 *    owner changes on two phones is put together, and it is never mixed into another account.
 */
window.Firebase = (function () {
  'use strict';
  var FB = window.FB;
  var CFG = window.FIREBASE_CONFIG, APP = window.APP_CONFIG || {};
  var EMU = window.__EMULATOR__ || null;          // set only by the test harness
  var app = null, auth = null, db = null;
  var user = null, readyP = null, pushTimer = null, pulling = false;
  var backupState = 'idle', backupSlow = null;
  var LAST_BACKUP = 'staffkart.lastBackup.';     // + uid: when this phone last backed up the book
  var BASE = 'staffkart.backedUpStamp.';         // + uid: the cloud copy this phone last took into account
  var MAX_BACKUP = 1000000;                        // the cloud's limit for one document is 1 MiB
  var PLAIN_UNTIL = 250000;                        // bytes: up to here the plain copy is kept, where there is one
  var authListeners = [];

  function native() { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); }
  function plugin(name) { return (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins[name]) || null; }
  function available() { return !!(FB && CFG); }

  // ---------- the admin's profiles ----------
  // The admin can stay signed in to several Google accounts on one phone (owners and staff) and switch
  // between them (admin.js). Each is a real sign-in that Firebase keeps under a name of its own (its slot), so
  // every rule holds as for anyone else. The admin's own is MAIN and comes first in the list; everybody
  // else has no list and is always MAIN. { on: slot, list: [{ slot, uid, name, email }] }
  var MAIN = '[DEFAULT]', PROFILES = 'staffkart.profiles';
  function saved() {
    try { var p = JSON.parse(localStorage.getItem(PROFILES) || 'null'); if (p && Array.isArray(p.list)) return p; } catch (e) { /* none */ }
    return { on: MAIN, list: [] };
  }
  function keep(p) { if (p.list.length > 1) localStorage.setItem(PROFILES, JSON.stringify(p)); else localStorage.removeItem(PROFILES); }
  function profiles() { return saved().list; }
  function slot() { var p = saved(); return p.list.some(function (x) { return x.slot === p.on; }) ? p.on : MAIN; }
  function useProfile(name) { var p = saved(); p.on = name; keep(p); }  // from the next start of the app
  // Signs in to one more account beside the open one, which stays as it is if this is cancelled.
  // Returns the slot to open (the one it has, if that account is a profile already).
  async function addProfile() {
    var p = saved();
    if (!p.list.length) p.list.push({ slot: MAIN, uid: uid(), name: displayName(), email: email() });
    await forgetGoogle();                          // Google asks which account
    var cred = await googleCredential(), c = connect('p' + Date.now().toString(36));
    var u = (cred ? await FB.signInWithCredential(c.auth, cred) : await FB.signInWithPopup(c.auth, new FB.GoogleAuthProvider())).user;
    var have = p.list.filter(function (x) { return x.uid === u.uid; })[0];
    if (have) { await FB.signOut(c.auth); return have.slot; }
    p.list.push({ slot: c.app.name, uid: u.uid, name: u.displayName || u.email || '', email: u.email || '' });
    keep(p);
    return c.app.name;
  }
  // The open profile was signed out: back to the admin's own. The admin signed out: every profile is
  // signed out too, and their salary books leave the phone (one with changes not backed up stays, as at
  // any sign-out). The app starts again after this.
  async function leaveProfile() {
    var p = saved(), here = slot();
    if (here !== MAIN) { p.list = p.list.filter(function (x) { return x.slot !== here; }); p.on = MAIN; keep(p); return; }
    for (var x of p.list) {
      if (x.slot === MAIN) continue;
      await FB.signOut(connect(x.slot).auth);
      var at = parseFloat(localStorage.getItem(BASE + x.uid)) || 0;
      if (Store.forget(x.uid, at)) localStorage.removeItem(BASE + x.uid);
    }
    localStorage.removeItem(PROFILES);
  }

  function connect(name) {
    // Tests talk to the local emulators under their demo project, never to the live project
    var a = FB.initializeApp(EMU ? Object.assign({}, CFG, { projectId: EMU.projectId || 'demo-salary' }) : CFG, name);
    var au = FB.initializeAuth(a, {
      persistence: [FB.indexedDBLocalPersistence, FB.browserLocalPersistence],
      // Browser Google pop-up (web only; the phone uses the native account picker, tests the emulator)
      popupRedirectResolver: native() || EMU ? undefined : FB.browserPopupRedirectResolver
    });
    if (EMU) FB.connectAuthEmulator(au, 'http://' + EMU.host + ':' + EMU.auth, { disableWarnings: true });
    return { app: a, auth: au };
  }
  function init() {
    if (app || !available()) return;
    var opened = connect(slot());
    app = opened.app; auth = opened.auth;
    startAppCheck();
    db = FB.initializeFirestore(app, { ignoreUndefinedProperties: true });
    if (EMU) {
      FB.connectFirestoreEmulator(db, EMU.host, EMU.firestore);
    }
    readyP = new Promise(function (resolve) {
      var first = true;
      FB.onAuthStateChanged(auth, function (u) {
        user = u || null;
        if (first) { first = false; resolve(user); }
        authListeners.forEach(function (fn) { try { fn(user); } catch (e) { console.error(e); } });
      });
    });
  }

  // The captcha, without a puzzle (Google's App Check): the phone shows Google that this is the real
  // StaffKart app on a real Android phone, and every request to the cloud carries the proof. Scripts
  // and copies of the app cannot get one. Until "Enforce" is on in Firebase (see SETUP.md), a request
  // without a proof is let in, so a phone that cannot get one still works. Not on the iPhone yet:
  // Apple gives the proof only to apps from a paid developer account.
  function startAppCheck() {
    var p = plugin('FirebaseAppCheck');
    if (!p) return;
    var started = p.initialize({ isTokenAutoRefreshEnabled: true }), asking = null;
    // A slow answer must not hold the app up: 10 seconds after asking, requests go without the proof, and
    // those that come later do not wait again for the same answer (on a very slow line it takes minutes).
    function ask() {
      if (asking) return asking;
      var answer = started.then(function () { return p.getToken(); });
      asking = Promise.race([answer,
        new Promise(function (_, rej) { setTimeout(function () { rej(new Error('App Check: no answer')); }, 10000); })]);
      var done = function () { asking = null; };
      answer.then(done, done);
      return asking;
    }
    FB.initializeAppCheck(app, {
      isTokenAutoRefreshEnabled: false, // the plugin renews it; both at once would ask in a loop
      provider: new FB.CustomProvider({ getToken: ask })
    });
  }

  function ready() { init(); return readyP || Promise.resolve(null); }
  function onAuth(fn) { authListeners.push(fn); }
  async function refreshUser() { await ready(); return user; }
  function isSignedIn() { return !!user; }
  function uid() { return user ? user.uid : null; }
  function idToken() { return user.getIdToken(); }
  function email() { return user && user.email ? user.email.toLowerCase() : ''; }
  function emailVerified() { return !!(user && user.emailVerified); }
  function displayName() { return user ? (user.displayName || user.email || '') : ''; }

  // A Google sign-in from the account picker (null in a browser, which uses Google's pop-up instead)
  async function googleCredential() {
    if (EMU && window.__TEST_GOOGLE__) {
      // Auth emulator: accepts an unsigned Google token (tests only)
      var t = window.__TEST_GOOGLE__;
      return FB.GoogleAuthProvider.credential(JSON.stringify({ sub: t.sub, email: t.email, email_verified: true, name: t.name || '' }));
    }
    if (native() && plugin('FirebaseAuthentication')) {
      // Native account picker; skipNativeAuth=true in capacitor.config.json so it only returns tokens
      var r = await plugin('FirebaseAuthentication').signInWithGoogle();
      if (!r || !r.credential || !r.credential.idToken) throw new Error('cancelled');
      return FB.GoogleAuthProvider.credential(r.credential.idToken, r.credential.accessToken || null);
    }
    return null;
  }
  async function signInGoogle() {
    init();
    var cred = await googleCredential();
    if (!cred) { await FB.signInWithPopup(auth, new FB.GoogleAuthProvider()); return uid(); }
    await FB.signInWithCredential(auth, cred);
    user = auth.currentUser;
    return uid();
  }
  async function forgetGoogle() {
    try { var p = plugin('FirebaseAuthentication'); if (p && native()) await p.signOut(); } catch (e) { /* ignore */ }
  }
  async function signOut() {
    var who = uid();
    clearTimeout(pushTimer);
    await forgetGoogle();
    try { if (auth) await FB.signOut(auth); } catch (e) { /* ignore */ }
    // The book is gone from this phone (backed up, or the account deleted): the copy kept beside it goes too
    if (who && Store.ownerUid() !== who) { unstored[who] = ''; try { localStorage.removeItem(BASE + who); } catch (e) { /* ignore */ } }
    user = null;
    clearTimeout(backupSlow);
    backupState = 'idle';
    clearTimeout(retryTimer); retryTimer = null; retryDelay = 5000;
  }

  // ---------- owner's salary book: users/{uid} = { data: <json string>, updatedAt: ms } ----------
  // One backup per account: the same document the app's first version (1.x) backed up to.
  function bookRef() { return FB.doc(db, 'users', user.uid); }

  // The book packed for the cloud: compact JSON, compressed (zlib), as base64 text. A book that took
  // over 1 MB as plain JSON (about 30 staff over 5 years) takes well under 250 KB this way.
  function packBook(json) {
    var z = FB.zlibSync(FB.strToU8(json), { level: 6 }), bin = '';
    for (var i = 0; i < z.length; i += 0x8000) bin += String.fromCharCode.apply(null, z.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function unpackBook(b64) {
    var bin = atob(b64), z = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) z[i] = bin.charCodeAt(i);
    return FB.strFromU8(FB.unzlibSync(z));
  }
  // The book in a cloud copy: the packed one, unless the old app wrote a plain copy after it (data,
  // with a newer updatedAt than the packed copy's zAt)
  function packedIsLatest(d) { return !!d.dataZ && (!d.data || +d.zAt === +d.updatedAt); }
  function bookText(d) {
    if (packedIsLatest(d)) return unpackBook(d.dataZ);
    return d.data ? (typeof d.data === 'string' ? d.data : JSON.stringify(d.data)) : null;
  }
  /*
   * Beside its book a phone keeps the cloud copy it last took into account: "<its updatedAt> <the book,
   * packed>" (up to version 73 of the app only the updatedAt). The phone's book is always that copy plus
   * the changes not backed up yet, so what two phones changed can be told apart and put together. Behind it
   * stands what this phone sent last, "<updatedAt> <packed> <mark>", until it is known whether it arrived:
   * the answer may never come (the app closed, the internet gone), but a cloud copy has the marks of the
   * last 50 saves that are in it (saves).
   */
  var unstored = {};                               // uid: the same, while the phone has no room for the book itself
  function base() { try { return unstored[user.uid] || localStorage.getItem(BASE + user.uid) || ''; } catch (e) { return ''; } }
  function baseAt() { return parseFloat(base()) || 0; }
  function baseText() {
    var packed = base().split(' ')[1];
    try { return packed ? unpackBook(packed) : null; } catch (e) { return null; }
  }
  // Stored only together with the book: what this copy has and the book lacks counts as deleted here
  function setBase(at, packed) {
    var key = BASE + user.uid, text = at + ' ' + packed;
    unstored[user.uid] = Store.flush() ? '' : text;
    if (unstored[user.uid]) return;
    try { localStorage.setItem(key, text); }
    catch (e) { try { localStorage.setItem(key, String(at)); } catch (x) { /* ignore */ } } // no room for the copy
  }
  // No room on the phone for the book: only the time of the copy beside it stays
  function makeRoom() {
    var key = BASE + Store.ownerUid();
    try { if (localStorage.getItem(key)) localStorage.setItem(key, String(parseFloat(localStorage.getItem(key)) || 0)); } catch (e) { /* ignore */ }
  }
  function waiting() { return !!user && Store.ownerUid() === user.uid && Store.updatedAt() > baseAt(); }

  // A cloud copy was read: bring this phone's book in step with it. With nothing waiting here the book
  // becomes that copy; if both phones made changes they are put together, and what the cloud does not
  // have then still waits to be backed up. Returns whether this phone took something from it.
  function take(d) {
    Store.refresh();                                                 // another tab may be further than this one
    var who = user.uid, text = bookText(d), cloudAt = +d.updatedAt || 0, mineAt = Store.updatedAt(), b = base().split(' ');
    if (b[4] && (d.saves || []).indexOf(b[4]) >= 0) setBase(b[2], b[3]); // what this phone sent last did arrive
    // Overtaken on its way by a newer copy: what that one has and this one lacks would count as deleted. If it
    // was read for a write, that write is refused and starts again
    if (!text || cloudAt < baseAt()) return false;
    // Known already? Told by what is in the copy: two phones can save in the same millisecond
    var packed = packedIsLatest(d) ? d.dataZ : packBook(text), last = base().split(' ')[1];
    var known = last ? packed === last : cloudAt === baseAt();
    var own = Store.ownerUid() === who, changed = [];
    // A book that is nobody's yet (a file restored before signing in, the old app's data): the newer counts
    var keep = mineAt >= cloudAt && (own ? known : mineAt > 0 && Store.listEmployees().length > 0);
    if (!keep) {
      var opts = { stamp: cloudAt, ownerUid: who };
      if (own && mineAt > baseAt()) opts.base = baseText();
      pulling = true;                                                // not a change to back up
      try { changed = Store.takeCloud(text, opts); } finally { pulling = false; }
    }
    if (packed !== last) setBase(cloudAt, packed);
    if (changed.length && window.App && App.afterPull) App.afterPull(changed);
    return !keep;
  }
  // The same for a copy that came outside a write: what the cloud does not have is backed up next. A copy
  // the old app wrote is backed up again at once in this app's form (packed), and with what this app adds
  // on reading it.
  function arrived(d) {
    var took = take(d);
    if (waiting() || !packedIsLatest(d)) schedulePush();
    return took;
  }

  // Read the cloud copy when the app opens (it opens with the phone's own copy meanwhile) and at
  // sign-in. Returns 'pulled' | 'kept-local' | 'empty' (there is none).
  var pullP = null;
  function pull() {
    if (!pullP) pullP = readCloud().finally(function () { pullP = null; });
    return pullP;
  }
  async function readCloud() {
    if (!user) return 'empty';
    var who = user.uid;
    Store.switchOwner(who);                                          // another account's book: never mix
    var snap = await FB.getDoc(bookRef());
    if (!user || user.uid !== who) return 'empty';                    // signed out meanwhile
    if (!snap.exists() || !bookText(snap.data())) {
      if (Store.ownerUid() === who && Store.listEmployees().length) schedulePush();
      return 'empty';
    }
    return arrived(snap.data()) ? 'pulled' : 'kept-local';
  }
  // While the owner's app is open: what the other phone backs up is here at once. No copy any more (the
  // account was deleted on the other phone) is no reason to put one back.
  function watchBook() {
    var who = user.uid;
    return FB.onSnapshot(bookRef(), function (s) {
      if (!user || user.uid !== who || !s.exists() || !(+s.data().updatedAt > baseAt())) return;
      try { arrived(s.data()); } catch (e) { console.warn('book from the other phone', e && e.message); }
    }, function (e) { console.warn('listen book', e && e.message); });
  }
  // Staff records are published from the book, so the book comes first: what this phone changed is in the
  // cloud, and what the other phone changed is here. Otherwise the phone that has not seen a change yet
  // would publish the old details again, or someone who was just deleted. Fails with no internet, and
  // when the account was deleted on the other phone.
  async function bookInStep() {
    var snap = await FB.getDoc(bookRef());                           // at once while watchBook is up to date
    if (snap.metadata.fromCache) throw new Error('offline');
    if (snap.exists()) arrived(snap.data());
    if (snap.exists() && !waiting()) return;
    try { await push(); }
    catch (e) { if (backupState !== 'toobig') throw e; }             // a book that big holds up nobody's record
  }

  // Back up this phone's book: one write at a time, and at most one more after it
  var writing = null, next = null;
  function push() {
    if (!writing) return (writing = writeCloud().finally(function () { writing = null; }));
    return next || (next = writing.catch(function () { /* told to whoever asked */ }).then(function () { next = null; return push(); }));
  }
  // The account's one backup is updated in place (merge), so a backup the old app made keeps its place
  // and its other fields: there is never a second copy. Reading it and writing it is one step (a
  // transaction): if the other phone saves in between, this starts again from what that phone saved.
  // The app's first version (1.x, perhaps still on another phone) reads only a plain copy (data): where
  // there is one it is kept up to date beside the packed one (dataZ), up to PLAIN_UNTIL: every save reads
  // and sends all of it, and has 15 seconds for each.
  async function writeCloud() {
    if (!user || Store.ownerUid() !== user.uid) return false;
    clearTimeout(pushTimer); pushTimer = null;
    var who = user.uid, ref = bookRef(), stampAt = 0, packed = '', tooBig = false;
    if (backupState !== 'offline') setBackupState('saving');         // offline it says so until a try gets through
    clearTimeout(backupSlow);
    backupSlow = setTimeout(function () { if (backupState === 'saving') setBackupState('offline'); }, 10000);
    try {
      await FB.runTransaction(db, async function (tx) {
        var snap = await tx.get(ref), d = snap.exists() ? snap.data() : null;
        if (!user || user.uid !== who || Store.ownerUid() !== who) throw new Error('signed out'); // cleared for signing out: not filled again
        if (d) take(d);
        // The backup is gone: with the account, if that was deleted on the other phone. Then this fails, and
        // nothing of it is put back (a plain error: one of the sign-in's would stop the database altogether)
        else if (baseAt()) await user.getIdToken(true).catch(function (e) { throw new Error(e.code || e.message); });
        var kept = Store.flush();                                    // what the cloud gets, this phone has too
        stampAt = Store.updatedAt() || Date.now();
        if (d && packedIsLatest(d) && stampAt <= +d.updatedAt) return; // the cloud has everything
        var json = JSON.stringify(Store.db()), keepPlain = d && d.data && FB.strToU8(json).length < PLAIN_UNTIL;
        var b = base().split(' '), mark = Math.random().toString(36).slice(2, 10);
        packed = packBook(json);
        tooBig = packed.length > MAX_BACKUP;
        if (tooBig) throw new Error('The book is too big for the cloud backup');
        try { if (kept) { localStorage.setItem(BASE + who, [b[0] || 0, b[1] || '', stampAt, packed, mark].join(' ')); unstored[who] = ''; } } catch (e) { /* no room */ }
        tx.set(ref, { dataZ: packed, zAt: stampAt, updatedAt: stampAt, saves: [mark].concat((d && d.saves) || []).slice(0, 50),
          data: keepPlain ? json : FB.deleteField() }, { merge: true });
      });
    } catch (e) {
      clearTimeout(backupSlow);
      if (user && user.uid === who) {
        setBackupState(tooBig ? 'toobig' : offlineError(e) ? 'offline' : 'failed');
        if (!tooBig) retryCatchUp();
      }
      throw e;
    }
    clearTimeout(backupSlow);
    if (!user || user.uid !== who) return true;
    retryDelay = 5000;
    if (stampAt > baseAt()) setBase(stampAt, packed);
    try { localStorage.setItem(LAST_BACKUP + who, String(Date.now())); } catch (e) { /* ignore */ }
    setBackupState(waiting() ? 'waiting' : 'saved');
    if (window.Directory) Directory.schedule();                      // staff records wait for the book (bookInStep)
    return true;
  }
  // The app is going to the background (it may be closed there): back up a change waiting for its
  // turn now instead of in a second
  function flushBackup() {
    if (!pushTimer) return;
    push().catch(function (e) { console.warn('cloud save failed', e && e.message); });
  }
  // Back online or back from the background: back up changes that never reached the cloud (made
  // offline, or the app was closed before the backup finished)
  function catchUp() {
    clearTimeout(retryTimer); retryTimer = null;
    if (!user || Store.ownerUid() !== user.uid) return;
    if ((waiting() || backupState === 'offline' || backupState === 'failed') && !pushTimer && !writing) schedulePush();
    if (window.Directory) Directory.schedule();
  }
  // A backup did not go through: try again a little later, as the phone can be online again before the
  // database connection is, or without saying so (5 s, then longer, at most every minute)
  var retryTimer = null, retryDelay = 5000;
  function retryCatchUp() {
    if (retryTimer) return;
    retryTimer = setTimeout(catchUp, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 60000);
  }
  function offlineError(e) { return !navigator.onLine || /unavailable|deadline|offline|network/i.test(String((e && (e.code || e.message)) || '')); }

  // Debounced auto-save (Store calls this after every local change)
  function schedulePush() {
    if (pulling || !user || Store.ownerUid() !== user.uid) return;
    clearTimeout(pushTimer);
    if (backupState !== 'offline') setBackupState('waiting');
    pushTimer = setTimeout(function () { push().catch(function (e) { console.warn('cloud save failed', e && e.message); }); }, 1200);
  }

  function setBackupState(s) {
    if (backupState === s) return;
    backupState = s;
    if (window.App && App.onBackupState) App.onBackupState();
  }
  // For Settings: how the backup is going ('idle' | 'waiting' | 'saving' | 'offline' | 'saved' |
  // 'failed') and when this phone last backed up the signed-in account's book (ms, 0 = not yet)
  function backupInfo() {
    var at = 0;
    if (user) { try { at = +localStorage.getItem(LAST_BACKUP + user.uid) || 0; } catch (e) { at = 0; } at = Math.max(at, baseAt()); } // or the other phone did
    return { state: backupState, lastAt: at };
  }

  // ---------- dated copies: users/{uid}/copies/c0…c6 ----------
  // Beside the one backup, which follows every change (mistakes too): a copy of the whole book every day, every
  // 2 days, every week or every month, as the owner chose (every day until they choose). Made by itself whenever
  // the app is in use (Directory.run), so a day the app is not opened, when nothing can change, needs none.
  // The last 7 are kept: the next one takes the oldest one's place.
  var COPIES = 7, COPY_EVERY = [1, 2, 7, 30], COPY_AT = 'staffkart.copyAt.';
  function copyEvery() { var n = +(Store.db().meta || {}).copyEvery; return COPY_EVERY.indexOf(n) >= 0 ? n : 0; } // 0: not chosen yet
  function setCopyEvery(n) {
    var b = Store.db(); b.meta = b.meta || {}; b.meta.copyEvery = +n; Store.save();
    makeCopy().catch(function (e) { console.warn('backup copy', e && e.message); });
  }
  function copyDue(at) {
    var day = function (ms) { return Rules.localDateOf(ms, -new Date(ms).getTimezoneOffset()); };
    return !at || Rules.daysBetween(day(at), day(Date.now())) >= (copyEvery() || 1);
  }
  async function copies(n) {
    var s = await FB.getDocs(FB.query(FB.collection(db, 'users', user.uid, 'copies'), FB.orderBy('at', 'desc'), FB.limit(n || COPIES)));
    if (s.metadata.fromCache) throw new Error('offline');
    return s.docs.map(function (x) { var d = x.data(); return { id: x.id, at: d.at.toMillis(), staff: d.staff, dataZ: d.dataZ }; });
  }
  var copying = null;
  function makeCopy(always) {
    if (!copying) copying = saveCopy(always).finally(function () { copying = null; });
    return copying;
  }
  async function saveCopy(always) {
    // An empty book is never copied: it would only push out a good one
    if (!user || Store.ownerUid() !== user.uid || !Store.listEmployees().length) return false;
    var who = user.uid;
    if (!always && !copyDue(+localStorage.getItem(COPY_AT + who))) return false;
    await bookInStep();                                              // with what the other phone changed
    var last = (await copies(1))[0];
    if (!user || user.uid !== who || Store.ownerUid() !== who) return false;
    if (!always && last && !copyDue(last.at)) { localStorage.setItem(COPY_AT + who, last.at); return false; } // the other phone made it
    var z = packBook(JSON.stringify(Store.db()));
    if (z.length > MAX_BACKUP) throw new Error('The book is too big for a backup copy');
    // Nothing changed since the last copy: that one gets today's date, and no older one is lost
    var n = last ? +last.id.slice(1) : -1, slot = last && last.dataZ === z ? n : (n + 1) % COPIES;
    await FB.setDoc(FB.doc(db, 'users', who, 'copies', 'c' + slot), { dataZ: z, at: FB.serverTimestamp(), staff: Store.listEmployees().length });
    localStorage.setItem(COPY_AT + who, Date.now());
    return true;
  }
  // The book as it was in a copy. What it was until now is copied first, so this can be undone too.
  async function restoreCopy(c) {
    var every = copyEvery();
    await makeCopy(true);
    Store.importJSON(unpackBook(c.dataZ));
    if (every) { Store.db().meta.copyEvery = every; Store.saveNow(); }
  }

  // The signed-in owner takes over a book on this device that belongs to nobody yet
  // (v1.9 data or an imported backup), then it is backed up to their account.
  function adoptLocalBook() {
    if (!user) return;
    if (!Store.ownerUid()) { Store.setOwnerUid(user.uid); schedulePush(); return; }
    if (waiting()) schedulePush();
  }

  // ---------- deleting the account (in the app: no server needed) ----------
  // First who registered is saved (deletedAccounts/{uid}, kept 180 days: IT Rules 2021 rule 3(1)(h)).
  // Only once it is there do the rules let the app delete what it normally may not (attendance,
  // leave counts, the business). Everything is then removed, the sign-in last. Run again after a
  // failure, it carries on where it stopped.
  var leaving = false; // meanwhile the staff list is not published (Directory), or it would come back
  function deleteAccount() {
    leaving = true;
    return deleteAll().finally(function () { leaving = false; });
  }
  async function deleteAll() {
    init();
    clearTimeout(pushTimer);                       // nothing of the book is written back
    await reauthenticate();
    var me = user.uid, F = FB;
    var del = async function (refs) {
      for (var i = 0; i < refs.length; i += 200) {
        var b = F.writeBatch(db);
        refs.slice(i, i + 200).forEach(function (r) { b.delete(r); });
        await b.commit();
      }
    };
    var refsOf = async function (q) { return (await F.getDocs(q)).docs; };
    var bizRef = F.doc(db, 'businesses', me);
    var biz = await F.getDoc(bizRef);
    // Already saved by an earlier try: the rules refuse a second copy, and that is fine
    await F.setDoc(F.doc(db, 'deletedAccounts', me), registrationRecord(biz.exists() ? biz.data() : null)).catch(function () { /* kept already */ });

    // A plan paid through Razorpay is not charged again. If the service cannot be reached now, it sees by itself that the business is gone
    var bp = biz.exists() && biz.get('plan');
    if (bp && [bp, bp.under].some(function (p) { return p && p.source === 'razorpay'; })) await Biz.service('/pay/cancel');
    if (biz.exists()) {
      var base = 'businesses/' + me + '/';
      var staff = await refsOf(F.collection(db, base + 'staff'));
      for (var s = 0; s < staff.length; s++) await del((await refsOf(F.collection(db, base + 'staff/' + staff[s].id + '/payslips'))).map(function (x) { return x.ref; }));
      // Check-in photos are named after their attendance row (the rules make sure of it), so none
      // has to be downloaded to be found
      var att = await refsOf(F.collection(db, base + 'attendance'));
      var photos = [];
      att.forEach(function (a) {
        ['in', 'out'].forEach(function (w) { if (a.get(w === 'in' ? 'askIn' : 'askOut')) photos.push(F.doc(db, base + 'selfies/' + a.id + '_ask' + w)); });
        if (!a.get('checkIn')) return;
        photos.push(F.doc(db, base + 'selfies/' + a.id + '_in'), F.doc(db, base + 'selfies/' + a.id + '_out'));
      });
      await del(photos);
      var rest = [];
      for (var name of ['stores', 'closures', 'ownerAway', 'corrections', 'staffRequests', 'members', 'leaves', 'leaveDays', 'devices']) {
        rest = rest.concat((await refsOf(F.collection(db, base + name))).map(function (x) { return x.ref; }));
      }
      await del(rest.concat(att.map(function (x) { return x.ref; }), staff.map(function (x) { return x.ref; }), [F.doc(db, base + 'rulebook/current')]));
      await F.deleteDoc(bizRef);
    }
    // A record published meanwhile by this phone or another. None can follow: the rules want the business there
    await del((await refsOf(F.collection(db, 'businesses/' + me + '/staff'))).map(function (x) { return x.ref; }));
    // As staff anywhere: login links, push tokens and their requests (to correct details, for an
    // advance, to resign). Employers keep attendance and salary records.
    var mine = [];
    for (var g of [['members', 'uid'], ['devices', 'uid'], ['corrections', 'staffUid'], ['staffRequests', 'staffUid']]) {
      mine = mine.concat((await refsOf(F.query(F.collectionGroup(db, g[0]), F.where(g[1], '==', me)))).map(function (x) { return x.ref; }));
    }
    await del(mine);
    // Jobs: what this shop put up, with who applied; and this person's own applications
    var check = await F.getDoc(F.doc(db, 'shopChecks', me)), gone = [];
    var apply = await refsOf(F.query(F.collection(db, 'applications'), F.where('uid', '==', me)));
    if (check.exists()) {
      for (var job of check.data().jobs) {
        apply = apply.concat(await refsOf(F.query(F.collection(db, 'applications'), F.where('jobId', '==', job))));
        gone.push(F.doc(db, 'jobs', job));
      }
      (await refsOf(F.collection(db, 'shopChecks/' + me + '/notes'))).forEach(function (x) { gone.push(x.ref); });
      gone.push(F.doc(db, 'shopChecks/' + me + '/files/front'), F.doc(db, 'shopChecks/' + me + '/files/paper'), check.ref);
    }
    apply.forEach(function (x) { gone.unshift(F.doc(db, 'contacts/' + x.id + '/files/resume'), F.doc(db, 'contacts', x.id), x.ref); });
    gone.push(F.doc(db, 'seekers', me), F.doc(db, 'seekerPrefs', me));
    await del(gone.concat((await refsOf(F.query(F.collection(db, 'reports'), F.where('uid', '==', me)))).map(function (x) { return x.ref; })));
    // Their own details and files, and the salary book with its dated copies
    await del((await refsOf(F.collection(db, 'users/' + me + '/copies'))).map(function (x) { return x.ref; }));
    await del(['letter', 'resume', 'job1', 'job2', 'job3', 'photo'].map(function (f) { return F.doc(db, 'profiles/' + me + '/files/' + f); })
      .concat([F.doc(db, 'profiles', me), bookRef()]));
    await F.deleteUser(user);
    ['jobsAt.' + me, 'jobsHidden.' + me, 'jobsSeek'].forEach(function (x) { localStorage.removeItem('staffkart.' + x); }); // where they were, for Jobs
  }

  // Deleting the sign-in needs a fresh one: Google asks for the same account again
  async function reauthenticate() {
    var cred = await googleCredential();
    try {
      if (cred) await FB.reauthenticateWithCredential(user, cred);
      else await FB.reauthenticateWithPopup(user, new FB.GoogleAuthProvider());
    } catch (e) {
      if (e && e.code === 'auth/user-mismatch') throw new Error('Choose ' + email() + ', the account you are signed in with.');
      throw e;
    }
  }

  // Who registered: the rules check every field against the sign-in and the business
  function registrationRecord(biz) {
    var meta = user.metadata || {};
    var rec = {
      uid: user.uid,
      email: user.email || null,
      phone: user.phoneNumber || null,
      signIn: (user.providerData || []).map(function (p) { return p.providerId; }).filter(Boolean),
      createdAt: meta.creationTime ? FB.Timestamp.fromDate(new Date(meta.creationTime)) : null,
      role: biz ? 'owner' : 'staff or not registered',
      deletedAt: FB.serverTimestamp()
    };
    if (biz) {
      rec.ownerName = biz.ownerName == null ? null : biz.ownerName;
      rec.ownerPhone = biz.ownerPhone == null ? null : biz.ownerPhone;
      rec.ownerEmail = biz.ownerEmail == null ? null : biz.ownerEmail;
      rec.businessName = biz.name == null ? null : biz.name;
    }
    return rec;
  }

  return {
    FB: FB, native: native, plugin: plugin, available: available, init: init, ready: ready, onAuth: onAuth,
    refreshUser: refreshUser, isSignedIn: isSignedIn, uid: uid, idToken: idToken, email: email, emailVerified: emailVerified,
    displayName: displayName,
    signInGoogle: signInGoogle, signOut: signOut,
    profiles: profiles, profile: slot, addProfile: addProfile, useProfile: useProfile, leaveProfile: leaveProfile,
    isLeaving: function () { return leaving; },
    pull: pull, watchBook: watchBook, bookInStep: bookInStep, copyEvery: copyEvery, setCopyEvery: setCopyEvery, copies: copies, makeCopy: makeCopy, restoreCopy: restoreCopy, push: push, schedulePush: schedulePush, flushBackup: flushBackup, catchUp: catchUp, makeRoom: makeRoom, backupInfo: backupInfo, adoptLocalBook: adoptLocalBook, deleteAccount: deleteAccount,
    db: function () { init(); return db; }, user: function () { return user; },
    isEmulator: function () { return !!EMU; }
  };
})();
