/*
 * app.js — the owner's salary book (v1.9 screens) plus the router and sign-in.
 * Owner-only cloud screens live in owner.js, staff screens in staff.js, start-up in boot.js.
 * State-based rendering into #app. Every change to the book goes through Store (auto-saved).
 */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var state = { attRead: {}, route: 'boot', empId: null, tab: 'overview', editingMonthId: null };
  var U = window.UI;

  // ---------- tiny helpers ----------
  var $ = U.$, $all = U.$all, esc = U.esc, money = U.money, fmtDate = U.fmtDate, todayISO = U.todayISO, initials = U.initials;
  var toast = U.toast, openModal = U.openModal, closeModal = U.closeModal;
  // A date and time in one style on every phone ("9 Dec 2026, 11:47 pm"), not in the order of the
  // phone's language setting, where 9 Dec can read 12/9/2026
  function stamp(ms) { return new Date(ms).toLocaleString(I18N.isHi() ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function go(route, opts) {
    opts = opts || {};
    if (!opts.fromBack) remember(route, opts);
    closeModal(); closeMenu();
    var moved = state.route !== route;
    clearTimeout(redrawTimer); // a live refresh queued for the old screen must not redraw the new one
    state.route = route;
    if (moved) { seen = ''; state.attRead = {}; } // Attendance reads its past days again: they may have been changed on the other screen
    if (route === 'today' && !opts.fromBack) state.attDay = state.attFilter = null; // the tab opens on today
    if ('slipDate' in opts) state.slipDate = opts.slipDate;
    if ('empId' in opts) state.empId = opts.empId;
    if ('tab' in opts) state.tab = opts.tab;
    state.editingMonthId = opts.editingMonthId || null;
    state.calcPayDate = opts.calcPayDate || null; // open the calculator on a chosen month (from Payroll)
    render(); window.scrollTo(0, 0);
    if (route === 'emp' && state.tab === 'calculate') toTabs();
    // The new screen comes in from the side it lies on: deeper from the right, back from the left
    if (moved) U.move($('.screen, .day, .jb-lift', app), [{ opacity: 0, transform: opts.fromBack ? 'translateX(-22px)' : MAIN_TABS[route] ? 'translateY(8px)' : 'translateX(22px)' }, { opacity: 1, transform: 'none' }]);
  }
  // Bars grow and payslips print when a screen is opened, not each time it is drawn again. key: what is on it
  var seen = '';
  function drawn(key) { var same = seen === key; seen = key; return same; }
  function role() { return Biz.ctx().role; }

  // ================= FINGERPRINT / BIOMETRIC (native app only) =================
  var Biometric = {
    plugin: function () { return (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.NativeBiometric) || null; },
    available: function () {
      var p = this.plugin();
      if (!p) return Promise.resolve(false);
      return p.isAvailable().then(function (r) { return !!(r && r.isAvailable); }).catch(function () { return false; });
    },
    verify: function () {
      var p = this.plugin();
      if (!p) return Promise.reject(new Error('Biometrics not available'));
      return p.verifyIdentity({ reason: 'Unlock StaffKart', title: 'StaffKart', subtitle: 'Confirm it is you', description: 'Use your fingerprint or face to unlock' });
    },
    enabled: function () { return localStorage.getItem('staffkart.biometric') === '1'; },
    setEnabled: function (v) { if (v) localStorage.setItem('staffkart.biometric', '1'); else localStorage.removeItem('staffkart.biometric'); }
  };

  var LOGO = '<img class="logo" src="icons/logo-horizontal.svg" alt="StaffKart" />';
  // Google's "G" for the sign-in button (Google sign-in branding guidelines)
  var G_LOGO = '<svg class="g-logo" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

  function renderLock() {
    app.innerHTML =
      '<div class="login-wrap"><div class="login-card" style="text-align:center">' +
      LOGO +
      '<h1>StaffKart is locked</h1>' +
      '<p class="sub">Unlock with your fingerprint or face</p>' +
      '<button class="btn" id="lkBtn">' + U.icon('fingerprint') + 'Unlock</button>' +
      '<div style="height:10px"></div>' +
      '<button class="btn ghost" id="lkPwd">Sign in again instead</button>' +
      '<div class="err" id="lkErr"></div>' +
      '</div></div>';
    function attempt() {
      $('#lkErr').textContent = '';
      Biometric.verify().then(function () { land('list'); })
        .catch(function () { $('#lkErr').textContent = 'Not recognised. Try again, or sign in again.'; });
    }
    $('#lkBtn').addEventListener('click', attempt);
    $('#lkPwd').addEventListener('click', function () { doLogout(); });
    attempt(); // auto-prompt as soon as the lock screen shows
  }

  // ================= LANGUAGE (the first screen) =================
  function renderLang() {
    app.innerHTML =
      '<div class="login-wrap" translate="no"><div class="login-card" style="text-align:center">' + LOGO +
      '<h1>Choose your language</h1><p class="sub" lang="hi">अपनी भाषा चुनें</p>' +
      '<button class="btn" data-lang="en">English</button><div style="height:10px"></div>' +
      '<button class="btn" data-lang="hi" lang="hi">हिंदी</button>' +
      '<p class="small muted" style="margin:16px 0 0">You can change it later in Profile.<br><span lang="hi">इसे बाद में प्रोफ़ाइल में बदल सकते हैं।</span></p>' +
      '</div></div>';
    $all('[data-lang]').forEach(function (b) {
      b.addEventListener('click', function () { I18N.set(b.getAttribute('data-lang')); go('login'); });
    });
  }
  // Settings: the other language, and the screen drawn again in it
  function langModal() {
    openModal(I18N.t('Language'), '<div translate="no"><button class="btn' + (I18N.isHi() ? ' ghost' : '') + '" data-lang="en">English</button>' +
      '<div style="height:10px"></div><button class="btn' + (I18N.isHi() ? '' : ' ghost') + '" data-lang="hi" lang="hi">हिंदी</button></div>', function (m) {
      $all('[data-lang]', m).forEach(function (b) {
        b.addEventListener('click', function () { closeModal(); I18N.set(b.getAttribute('data-lang')); render(); if (role() === 'staff') Staff.remind(); });
      });
    });
  }

  // ================= WHAT ARE YOU LOOKING FOR? (before sign-in) =================
  // One answer, or the same asked another way. A new person then goes straight to the right form after
  // signing in (afterSignIn); someone with an account opens it, whatever they answered.
  var asked = false, looking = null; // looking: 'owner', 'staff' or null (they have an account)
  function renderAsk(unsure) {
    var q = Owner.question(unsure === true);
    app.innerHTML = '<div class="login-wrap"><div class="ask">' + LOGO + '<h1>' + q.title + '</h1><p class="sub">Pick one</p>' + q.cards + '<div id="askJobs"></div>' +
      (unsure === true ? '<button class="btn ghost" id="chBack">Back</button>' : '<button class="btn text" id="askSignIn">I already use StaffKart: sign in</button>') + '</div></div>';
    var pick = function (who) { asked = true; looking = who; go('login'); }, next = function (sel, who) { $(sel).addEventListener('click', function () { pick(who); }); };
    next('#chOwner', 'owner'); next('#chStaff', 'staff');
    if (unsure === true) { $('#chBack').addEventListener('click', function () { renderAsk(); }); return; }
    next('#askSignIn', null); Jobs.seekEntry('#askJobs', function () { pick('job'); });
    $('#chUnsure').addEventListener('click', function () { renderAsk(true); });
  }
  function askAgain() { asked = false; go('login'); }

  // ================= LOGIN: Google only =================
  function friendlyAuthErr(e) {
    var m = String((e && (e.code || e.message)) || '').toLowerCase();
    if (m.indexOf('cancel') >= 0 || m.indexOf('12501') >= 0 || m.indexOf('popup-closed') >= 0) return '';
    if (m.indexOf('popup-blocked') >= 0) return 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';
    if (m.indexOf('too-many-requests') >= 0) return 'Too many tries. Wait a few minutes and try again.';
    // Android: the app's signing key (SHA-1) is not registered in Firebase for Google sign-in
    if (m.indexOf('developer') >= 0 || m.indexOf('10:') >= 0 || m.indexOf('28444') >= 0 || m.indexOf('no credentials available') >= 0) {
      return 'Google sign-in is not set up for this copy of the app (its signing key is not registered in Firebase).';
    }
    if (m.indexOf('network') >= 0 || m.indexOf('offline') >= 0 || m.indexOf('unavailable') >= 0) return 'No internet. Check your connection and try again.';
    return U.errText(e);
  }

  var leaving = false;
  // admin.staffkart.in: the same files, but nothing except the admin's sign-in and the admin panel. Not a lock
  // (firestore.rules is): only a door of its own.
  var ADMIN_SITE = /^admin\./.test(location.hostname), notAdmin = false;
  function renderAdminLogin() {
    app.innerHTML = '<div class="login-wrap"><div class="login-card">' + LOGO + '<h1>StaffKart admin</h1>' +
      '<p class="sub">Sign in with the admin’s Gmail. We then send a code to it.</p>' +
      '<button class="btn google" id="lGoogle">' + G_LOGO + 'Continue with Google</button>' +
      '<div class="err" id="lErr" role="alert">' + (notAdmin ? 'This page is only for the StaffKart admin. If that is you, check the Gmail and the internet.' : '') + '</div></div></div>';
    wireGoogle();
  }
  function wireGoogle() {
    $('#lGoogle').addEventListener('click', function () {
      var b = $('#lGoogle'); notAdmin = false; $('#lErr').textContent = ''; U.busy(b, true);
      Firebase.signInGoogle().then(function (uid) { if (!uid) throw new Error('cancelled'); return afterSignIn(); })
        .catch(function (e) { var msg = friendlyAuthErr(e); if (msg) $('#lErr').textContent = msg; U.busy(b, false); });
    });
  }
  async function openAdminSite() {
    app.innerHTML = '<div class="boot">Loading…</div>';
    if (await Biz.isAdmin()) { go('admin'); return; }
    notAdmin = true; await Firebase.signOut(); go('login');
  }
  function renderLogin() {
    // One of the admin's profiles, or the admin, was signed out (or deleted): start again without it
    if (Firebase.profiles().length && !Firebase.isSignedIn()) {
      app.innerHTML = '<div class="boot">Loading…</div>';
      if (leaving) return;
      leaving = true;
      Firebase.leaveProfile().then(function () { setTimeout(function () { location.reload(); }, 300); }); // the sign-out finishes first
      return;
    }
    app.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
      LOGO +
      '<h1>' + (looking === 'owner' ? 'Manage your staff' : looking === 'staff' ? 'Mark your attendance' : 'Welcome') + '</h1>' +
      '<p class="sub">' + (looking ? 'Sign in first. It takes one tap.' : 'Staff attendance, leave and salary in one app') + '</p>' +
      '<button class="btn google" id="lGoogle">' + G_LOGO + 'Continue with Google</button>' +
      '<div class="hint" style="text-align:center">' + (looking === 'owner' ? 'Use the Gmail you want for your business.' : looking === 'staff' ? 'Use the Gmail your employer added.'
        : 'Business owners and staff both sign in with Google. Staff: use the Gmail your employer added.') + '</div>' +
      '<div class="err" id="lErr"></div>' +
      '<button class="btn ghost" id="lBack">Back</button>' +
      '<div style="text-align:center;margin-top:14px;border-top:1px solid var(--line);padding-top:10px">' +
      '<button class="btn text sm" id="lImport">' + U.icon('upload') + 'Restore from a backup file</button>' +
      '<div class="small muted" id="lImportMsg"></div>' +
      '<button class="btn text sm" id="lLang" translate="no" lang="' + (I18N.isHi() ? 'en' : 'hi') + '">' + (I18N.isHi() ? 'English' : 'हिंदी में देखें') + '</button></div>' +
      '<input type="file" id="lFile" accept="application/json,.json" style="display:none" />' +
      '</div><p class="login-foot">By continuing you agree to the <a href="#" data-legal="terms">Terms of Service</a> and ' +
      'the <a href="#" data-legal="privacy">Privacy Notice</a>.</p></div>';

    wireGoogle();
    $('#lLang').addEventListener('click', function () { I18N.set(I18N.isHi() ? 'en' : 'hi'); renderLogin(); });
    $('#lBack').addEventListener('click', askAgain);
    wireLegalLinks();
    $('#lImport').addEventListener('click', function () { $('#lFile').click(); });
    $('#lFile').addEventListener('change', function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try { Store.importJSON(r.result); var n = Store.listEmployees().length; $('#lImportMsg').innerHTML = '<span style="color:var(--green)">Imported ' + n + ' employees. Now sign in.</span>'; }
        catch (err) { $('#lImportMsg').innerHTML = '<span style="color:var(--red)">That file is not a valid backup.</span>'; }
      };
      r.readAsText(f);
    });
  }

  // ================= AFTER SIGN-IN: owner, staff or new? =================
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
  }
  var signingIn = null;
  function afterSignIn() {
    if (signingIn) return signingIn;
    signingIn = (async function () {
      if (ADMIN_SITE) return openAdminSite();
      Store.switchOwner(Firebase.uid()); // whoever signs in: never the salary book of the person before them
      asked = false; // signed out later: asked afresh
      // Opened before on this phone with this login: open at once with what the phone saved last
      // time, as shopping apps do, and check with the cloud in the background (openSaved)
      var saved = Biz.useSavedRole();
      if (saved && (saved.role === 'staff' || Store.ownerUid() === Firebase.uid())) { openSaved(saved); return; }
      app.innerHTML = '<div class="boot">Loading…</div>';
      var ctx, asksAdmin = withTimeout(Biz.isAdmin(), 8000).catch(function () { return false; });
      try { ctx = await withTimeout(Biz.resolveRole(), 15000); }
      catch (e) {
        // Offline: open with the role this login had last time
        ctx = Biz.useSavedRole();
        if (!ctx) { renderOffline(e); return; }
        toast('Offline: showing what is saved on this phone');
      }
      await asksAdmin; // the admin's first screen is the admin panel, whatever else the account is (land)
      if (ctx.role === 'owner') {
        try { await withTimeout(Firebase.pull(), 15000); } catch (e) { console.warn('pull', e && e.message); }
        Firebase.adoptLocalBook();
        startRole();
        gateWithBiometric();
        return;
      }
      if (ctx.role === 'staff') { startRole(); land('staffHome'); return; }
      if (Biz.knownAdmin()) { go('admin'); return; }
      if (ctx.role === 'chooseBiz') { go('chooseBiz'); return; }
      // A staff member who gave their details: their invitations, or how to get one
      if (ctx.profile) { go('invites'); return; }
      // Nobody has registered this login yet. Someone with a salary book (in the cloud from
      // v1.9, or on this phone) is an owner who has not set up the business yet.
      var pulled = 'empty';
      try { pulled = await withTimeout(Firebase.pull(), 15000); } catch (e) { console.warn('pull', e && e.message); }
      var ownBook = Store.listEmployees().length && (!Store.ownerUid() || Store.ownerUid() === Firebase.uid());
      if (pulled === 'pulled' || ownBook) { go('ownerSetup'); return; }
      // They answered before signing in
      if (looking === 'job' || (!looking && Jobs.seeking())) { go('jobs'); return; }
      if (looking) { go(looking === 'owner' ? 'ownerSetup' : 'staffProfile'); return; }
      go('choose');
    })().finally(function () { signingIn = null; });
    signingIn.then(openLink, function () { /* the caller says what went wrong */ });
    return signingIn;
  }
  function land(route) { go(Biz.knownAdmin() ? 'admin' : route); }
  // They tapped Apply on the website (staffkart.in/jobs.html): on to that very job
  function openLink() {
    if (!Jobs.linked() || !Firebase.isSignedIn()) return;
    if (role() === 'owner') { Jobs.linked(true); toast('You are signed in as a shop. To apply, sign in with your own Gmail.'); return; }
    Jobs.openLinked();
  }
  // Open with the role and data saved on this phone, then check both with the cloud: the role (staff
  // removed, a business added…) and, for owners, a newer copy of the salary book from another phone.
  function openSaved(saved) {
    var uid = Firebase.uid();
    if (saved.role === 'owner') {
      startRole(true);
      gateWithBiometric();
      Firebase.pull().catch(function (e) { console.warn('pull', e && e.message); });
    } else { startRole(true); land('staffHome'); }
    withTimeout(Biz.resolveRole(), 15000).then(function (ctx) {
      if (Firebase.uid() !== uid) return;
      var same = ctx.role === saved.role && ctx.bizId === saved.bizId && (ctx.role !== 'staff' || ctx.empId === saved.empId);
      if (same) { roleChores(); return; }
      // Not who this phone remembered: start again as for a first sign-in
      Biz.stop(); closeModal(); state.route = 'boot';
      Biz.forgetRole();
      afterSignIn();
    }, function (e) {
      console.warn('role check', e && e.message);
      var offline = !navigator.onLine || (e && (e.code === 'unavailable' || /offline|timeout|network/i.test(String(e.message))));
      if (Firebase.uid() === uid && offline) { toast('Offline: showing what is saved on this phone'); roleChores(); }
    });
  }
  // Changes from the owner's other phone came into the book. `changed`: the staff they are about, 'policy'
  // for the salary rules, 'meta' for settings
  var OTHER_PHONE = 'Updated with the changes from your other phone. Check your last change again.';
  var news = null;
  function afterPull(changed) {
    var waiting = news;
    news = (news || []).concat(changed);
    if (!waiting) redrawFromBook();
  }
  // The screen that is open was drawn from the older copy. Left like that it would go on showing it, and
  // could save it over the newer one: the edit form the old salary, Payroll a month for the second time.
  app.addEventListener('input', function (ev) { ev.target.typed = true; });
  function redrawFromBook() {
    if (document.querySelector('.modal-back')) { setTimeout(redrawFromBook, 300); return; } // once the pop-up is closed
    var changed = news, r = state.route, person = /^emp/.test(r) && state.empId;
    news = null;
    if (!OWNER_ROUTES[r] || r === 'shop') return; // these show nothing from the book
    if (person && !Store.getEmployee(person)) { go('list'); return; }
    // About someone else than the person on the screen, or not about the rules and settings shown
    if ((person || r === 'rules' || r === 'settings') && !changed.some(function (c) { return c === person || c === 'policy' || c === 'meta'; })) return;
    var typed = $all('input, select, textarea', app).filter(function (el) { return el.typed; });
    // A note or a new person being written stays: nothing older is saved with it. Any other form starts
    // again with the newest details
    if ((r === 'empForm' && !state.empId) || typed.some(function (el) { return el.tagName === 'TEXTAREA'; })) return;
    if (typed.length) toast(OTHER_PHONE);
    var y = window.scrollY; render(); window.scrollTo(0, y);
  }
  function renderOffline(e) {
    app.innerHTML = '<div class="login-wrap"><div class="login-card" style="text-align:center">' + LOGO +
      '<h1>' + (U.busyErr(e) ? 'Please wait' : 'No connection') + '</h1><p class="sub">' + esc(U.errText(e).indexOf('internet') >= 0 || /timeout/.test(String(e && e.message)) ? 'Connect to the internet to sign in the first time.' : U.errText(e)) + '</p>' +
      '<button class="btn" id="ofRetry">Try again</button><div style="height:10px"></div><button class="btn ghost" id="ofOut">Sign out</button><div id="ofProfiles" style="text-align:left"></div></div></div>';
    if (Firebase.profiles().length) Admin.profiles('#ofProfiles');
    $('#ofRetry').addEventListener('click', function () { afterSignIn(); });
    $('#ofOut').addEventListener('click', function () { doLogout(); });
  }

  // Live data, push notifications and the role-specific background work
  function startRole(later) {
    Biz.saveRole();
    Biz.start();
    if (role() !== 'staff') Device.setReminders([]); // another profile was on this phone before
    if (!later) roleChores();
  }
  // The role's background work: the staff directory and photo retention. These
  // write to the cloud, so when the app opens with the role saved on the phone they wait until the
  // cloud confirms it (or the phone is offline and the writes wait anyway)
  function roleChores() {
    if (role() === 'owner') {
      Directory.schedule();
      Biz.capPhotoDays().catch(function () { /* tried again next time */ });
      setTimeout(function () { Biz.prunePhotos().catch(function () { /* ignore */ }); }, 15000);
    }
    // ponytail: no push without a server (Spark plan), so the app does not ask for it; the live
    // listeners, the Leave tab's count and Staff.watchDecisions tell people instead. Call
    // Device.registerPush here again once a server sends pushes.
  }

  // Before signing out, the latest changes reach the backup and this phone stops getting the business's
  // notifications (else the next person to use the phone could see them). Both need the internet:
  // without it, say so instead of waiting for ever.
  var loggingOut = false;
  function doLogout() {
    if (loggingOut) return Promise.resolve();
    loggingOut = true;
    var mine = Firebase.uid() && Store.ownerUid() === Firebase.uid();
    toast('Signing out…');
    var ready = Promise.all([
      mine ? Firebase.push().catch(function (e) {
        console.warn('backup before sign-out', e && e.message);
        if (Firebase.backupInfo().state === 'offline') throw e;
      }) : null,
      Device.unregisterPush().catch(function () { /* ignore */ }), Device.setReminders([])
    ]);
    return withTimeout(ready, 8000).then(function () {
      // The next person to use this phone finds nothing of this account: the salary book is in the cloud
      // (it stays here only if that backup failed), and starting afresh drops what the screens held
      if (mine && Firebase.backupInfo().state === 'saved') Store.reset();
      Biz.clear(); return Firebase.signOut();
    }).then(function () { location.reload(); }, function () {
      loggingOut = false;
      openModal('No internet', '<p class="small" style="margin-top:0">Connect to the internet to sign out. Signing out first backs up your latest changes and stops this phone getting your business’s notifications.</p>' +
        '<button class="btn" id="loOk">OK</button>', function () { $('#loOk').addEventListener('click', function () { closeModal(); }); });
    });
  }

  // ================= APP BAR & BACK =================
  var appbar = U.appbar;
  // Where "back" goes from each screen
  var PARENT = {
    emp: 'staff', staff: 'list', settings: 'list', rules: 'settings', payroll: 'list', slip: 'payroll', leaveInbox: 'list', notices: 'list', staffNotices: 'staffHome', today: 'list', asks: 'list',
    shop: 'settings', stores: 'settings', plan: 'settings', adminShop: 'admin', adminStaff: 'admin', adminNotices: 'admin', ownerSetup: 'choose',
    staffLeaves: 'staffHome', staffAttendance: 'staffHome', staffPayslips: 'staffHome', staffSettings: 'staffHome',
    staffDetails: 'staffSettings', staffProfile: 'invites', ruleBook: 'invites', invites: 'staffSettings', me: 'list', account: 'me',
    jobs: 'invites', job: 'jobs', jobsMine: 'jobs', jobsMe: 'jobs', hire: 'list', hireCheck: 'hire', hirePost: 'hire', hirePeople: 'hire'
  };
  // Back goes one step at a time to the screen the user came from (Payroll → a salary → back is
  // Payroll again, not Home). A main tab is a fresh start: back from it goes Home, as in other apps.
  // Forms and one-off screens are not kept, so back never reopens a form that was just saved.
  var trail = [];
  var MAIN_TABS = { list: 'list', today: 'list', payroll: 'list', staff: 'list',
    staffHome: 'staffHome', staffLeaves: 'staffHome', staffAttendance: 'staffHome', staffPayslips: 'staffHome' };
  var FRESH_START = { login: 1, lang: 1, boot: 1, choose: 1, chooseBiz: 1, lock: 1, ownerSetup: 1, invites: 1 };
  var NOT_KEPT = { empForm: 1, staffLeave: 1, staffProfile: 1, login: 1, lang: 1, boot: 1, choose: 1, chooseBiz: 1, lock: 1, ownerSetup: 1, jobsMe: 1, hireCheck: 1, hirePost: 1 };
  function sameScreen(t, route, empId) { return t.route === route && (route !== 'emp' || t.empId === empId); }
  function remember(route, opts) {
    var empId = 'empId' in opts ? opts.empId : state.empId;
    if (FRESH_START[route]) { trail = []; return; }
    if (MAIN_TABS[route]) { trail = MAIN_TABS[route] === route ? [] : [{ route: MAIN_TABS[route] }]; return; }
    var cur = state.route;
    if (!cur || sameScreen({ route: cur, empId: state.empId }, route, empId)) return; // the same screen drawn again
    for (var i = trail.length - 1; i >= 0; i--) if (sameScreen(trail[i], route, empId)) { trail.length = i; return; } // back to a screen on the trail
    if (!NOT_KEPT[cur]) trail.push({ route: cur, empId: state.empId, tab: state.tab });
    if (trail.length > 30) trail.shift();
  }
  function back() {
    var out = !Firebase.isSignedIn() && $('#lBack, #chBack'); // before sign-in: the question before
    if (out) { out.click(); return; }
    var prev = trail.pop();
    while (prev && prev.route === 'emp' && !Store.getEmployee(prev.empId)) prev = trail.pop(); // removed since
    if (prev) return go(prev.route, prev.route === 'emp' ? { fromBack: true, empId: prev.empId, tab: prev.tab } : { fromBack: true });
    // Nothing on the trail: the screen's usual parent
    if (state.route === 'empForm') return go(state.empId && Store.getEmployee(state.empId) ? 'emp' : 'list', { fromBack: true, empId: state.empId });
    var p = PARENT[state.route];
    if (state.route === 'ownerSetup' && Store.listEmployees().length) p = null; // v1.9 owner: setup is the way in
    if (state.route === 'invites' && Biz.ctx().role !== 'staff') p = null; // not working anywhere yet: the first screen
    if (state.route === 'jobs') p = role() === 'staff' ? 'staffHome' : Biz.ctx().profile ? 'invites' : 'choose';
    if (state.route === 'staffProfile' && Biz.ctx().role !== 'staff' && !Biz.ctx().profile) p = 'choose'; // a new person: staff or owner
    if (state.route === 'me' && role() !== 'owner') p = role() === 'chooseBiz' ? 'chooseBiz' : Biz.ctx().profile ? 'invites' : 'choose';
    if (state.route === 'account' && role() === 'staff') p = 'staffSettings';
    if (p) return go(p, { fromBack: true });
    return false;
  }
  // The phone's back button: close what is open on top, else go back one step. On the first screen it
  // never leaves at once: the first press says so and a second press within 2 seconds leaves the app.
  // leave = null (iPhone swipe from the edge) only goes back, never leaves.
  var lastBackAt = 0;
  function hardwareBack(leave) {
    var m = document.querySelectorAll('.modal-back'); m = m[m.length - 1];
    if (m && !m.classList.contains('sticky')) {
      var cam = m.querySelector('#camVideo') && document.getElementById('camCancel');
      if (cam) cam.click(); else closeModal();
      return 'closed';
    }
    var pv = document.querySelector('.photo-view'); if (pv) { pv.remove(); return 'closed'; }
    if (menuOpen()) { closeMenu(); return 'closed'; }
    if (!m && back() !== false) return 'back';
    if (!leave) return 'stay';
    var now = Date.now();
    if (now - lastBackAt < 2000) { lastBackAt = 0; leave(); return 'left'; }
    lastBackAt = now;
    toast('Press back again to exit');
    return 'ask';
  }
  // iPhone (no back button): on a screen with a back arrow, a swipe to the right from anywhere goes back.
  // The screen follows the finger and goes back once it is past a third of the width (or flicked).
  // Rows that scroll sideways and text boxes keep their own swipes.
  var swipeWatched = false;
  function watchEdgeSwipe() {
    if (swipeWatched) return; swipeWatched = true;
    var sx = null, sy = 0, st = 0, dx = 0, on = false;
    function settle(transform, after) {
      app.style.transition = 'transform .18s ease-out';
      app.style.transform = transform;
      setTimeout(function () {
        if (after) after();
        app.style.transition = ''; app.style.transform = '';
        document.body.classList.remove('swiping');
      }, 180);
    }
    document.addEventListener('touchstart', function (e) {
      sx = null; on = false;
      if (e.touches.length !== 1 || menuOpen() || document.querySelector('.modal-back, .photo-view') || !app.querySelector('.appbar [data-act="back"]')) return;
      if (e.target.closest('input, textarea, select, .tabs, .table-wrap, .cal')) return;
      var p = e.touches[0];
      sx = p.clientX; sy = p.clientY; st = Date.now(); dx = 0;
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (sx === null) return;
      var p = e.touches[0], mx = p.clientX - sx, my = Math.abs(p.clientY - sy);
      if (!on) {
        if (my > 10 && my >= mx) { sx = null; return; } // scrolling the page
        if (mx < 12 || mx < my * 1.5) return;
        on = true; document.body.classList.add('swiping'); app.style.transition = 'none';
      }
      dx = Math.max(0, mx);
      app.style.transform = 'translateX(' + dx + 'px)';
      e.preventDefault();
    }, { passive: false });
    function end() {
      if (sx === null) return;
      sx = null;
      if (!on) return;
      on = false;
      var w = window.innerWidth;
      if (dx > w / 3 || (dx > 50 && Date.now() - st < 300)) settle('translateX(' + w + 'px)', function () { hardwareBack(null); });
      else settle('translateX(0)');
    }
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', end, { passive: true });
  }
  function wireBar() {
    var b = $('[data-act="back"]'); if (b) b.addEventListener('click', function () { back(); });
  }
  app.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act="me"], [data-act="menu"], [data-act="bell"]'); if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'me') return go(role() === 'staff' ? 'staffSettings' : 'me');
    if (act === 'menu') { ev.stopPropagation(); return openMenu(); } // not also the tap outside that closes it
    go(role() === 'staff' ? 'staffNotices' : 'notices');
  });

  // ================= SIDE MENU: everything that is not needed every day, for each side of the app =================
  var drawer = document.getElementById('drawer'), menuTimer = null;
  function menuOpen() { return document.body.classList.contains('menu-open'); }
  // On a computer the menu stays open at the side, with the tabs in it. Not on the first screens, which have no menu
  var WIDE = window.matchMedia('(min-width: 1024px)'), NO_SIDE = { boot: 1, login: 1, lang: 1, ask: 1, lock: 1, choose: 1, chooseBiz: 1, ownerSetup: 1, ruleBook: 1 };
  function wide() { return WIDE.matches && !Firebase.native() && Firebase.isSignedIn() && !NO_SIDE[state.route] && (ADMIN_SITE || !!role()); }
  function side() {
    var on = wide();
    if (on && menuOpen()) closeMenu();
    if (document.body.classList.toggle('wide', on)) { clearTimeout(menuTimer); drawMenu(true); }
    else if (drawer._side) { drawer._side = ''; drawer.innerHTML = ''; }
  }
  WIDE.addEventListener('change', function () { side(); });
  // atSide: drawn again only when something in it changed, and the row in use keeps the focus
  function drawMenu(atSide) {
    var row = function (attrs, ico, label, small, extra) {
      return '<button class="mi" ' + attrs + '>' + U.icon(ico) + '<span class="label">' + label + (small ? '<span class="small">' + small + '</span>' : '') + '</span>' + (extra || '') + '</button>';
    };
    var go1 = function (r, ico, label, small, extra) { return row('data-go="' + r + '"' + (r === state.route ? ' aria-current="page"' : ''), ico, label, small, extra); };
    var head = function (a, b) { return '<div class="dr-head" translate="no"><strong>' + esc(a) + '</strong><span>' + esc(b || '') + '</span></div>'; };
    var kind = /^admin/.test(state.route) ? 'admin' : Jobs.SEEK[state.route] ? 'seek' : role(), me = Firebase.displayName() || Firebase.email();
    var tabs = !atSide || kind === 'admin' || kind === 'seek' ? '' : (NAV[kind] || []).map(function (it) {
      return it[0] === '+' ? '' : go1(it[0], it[1], it[2], '', it[0] === 'list' ? U.count(Owner.waiting().length) : ''); }).join('') + (kind === 'owner' ? row('id="drPlus"', 'plus', 'Add') : '') + '<hr>';
    var html = (kind === 'admin' ? head('StaffKart', me) + Admin.menu(row)
      : kind === 'seek' ? head(me, Firebase.email()) + Jobs.TABS.map(function (t) { return go1(t[0], t[1], t[3]); }).join('') +
        (role() === 'staff' ? go1('staffHome', 'clock', 'My work', 'Attendance, leave and pay') : go1(Biz.ctx().profile ? 'invites' : 'choose', 'store', 'Join or register a shop'))
      : kind === 'staff' ? head((Biz.cache.biz || {}).name || (Biz.cache.myStaff || {}).bizName || 'StaffKart', (Biz.cache.myStaff || {}).name || me) + tabs +
        go1('staffSettings', 'user', 'Profile', 'Photo, resign, account and privacy') + go1('staffProfile', 'idCard', 'My details') + (Device.canPunch() ? row('id="drRemind"', Biz.canBell() ? 'bell' : 'lock', 'Set a reminder', Biz.canBell() ? 'To check in and check out' : 'Not turned on for your shop') : '') + row('id="drRules"', 'book', 'Rule book') + '<div id="drJobs"></div>'
      : kind === 'owner' ? ownerMenu(head, go1, tabs, row) : head(me, Firebase.email())) +
      row('id="drLang"', 'note', 'Language', I18N.isHi() ? 'हिंदी' : 'English') + row('id="drHelp"', 'help', 'Help') +
      '<div id="drAdmin"></div>' + (kind === 'admin' && !ADMIN_SITE ? row('id="drLeave"', 'exit', 'Leave the admin panel') : row('id="drOut"', 'logout', 'Sign out'));
    if (atSide && drawer._side === html) return;
    var had = atSide && drawer.contains(document.activeElement) && document.activeElement.getAttribute('data-go');
    drawer._side = atSide ? html : ''; drawer.innerHTML = html;
    if (had && $('[data-go="' + had + '"]', drawer)) $('[data-go="' + had + '"]', drawer).focus({ preventScroll: true });
    wireMenu(kind, row);
  }
  function openMenu() {
    clearTimeout(menuTimer); drawMenu();
    // The page slides aside: only the part of it that is on the screen, with round corners
    var y = window.scrollY, st = app.style;
    st.setProperty('--y', y + 'px'); st.setProperty('--below', Math.max(0, app.offsetHeight - y - window.innerHeight + app.offsetTop) + 'px');
    st.setProperty('--mid', (y + window.innerHeight / 2) + 'px');
    document.body.classList.add('menu-open'); app.inert = true; navEl.inert = true; bars();
    $('button', drawer).focus({ preventScroll: true });
  }
  function wireMenu(kind, row) {
    var on = function (sel, fn) { if ($(sel, drawer)) $(sel, drawer).addEventListener('click', fn); };
    $all('[data-go]', drawer).forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-go')); }); });
    $all('[data-ad]', drawer).forEach(function (b) { b.addEventListener('click', function () { closeMenu(); Admin.show(b.getAttribute('data-ad')); }); });
    on('#drPlus', function () { plusSheet(); });
    on('#drLang', function () { closeMenu(); langModal(); });
    on('#drMine', function () { closeMenu(); Owner.myLeaveModal(); });
    on('#drHelp', function () { openLegal('grievance'); });
    on('#drRemind', function () { closeMenu(); Staff.remindModal(); });
    on('#drRules', function () { closeMenu(); Staff.rulesModal(); });
    on('#drLeave', function () { closeMenu(); go(role() === 'staff' ? 'staffHome' : role() === 'owner' ? 'list' : 'me'); trail = trail.filter(function (t) { return t.route.indexOf('admin'); }); }); // left: Back does not lead in again
    on('#drOut', kind === 'owner' ? signOutAsk : function () { closeMenu(); doLogout(); });
    if ($('#drJobs')) Jobs.entry('#drJobs', kind === 'owner' ? row('', 'briefcase', 'Hire staff', 'Put up a job, free') : row('', 'briefcase', 'Find a job near me'), kind === 'owner' ? 'hire' : 'jobs');
    if (kind !== 'admin') Biz.isAdmin().then(function (yes) {
      if (!yes || !$('#drAdmin')) return;
      $('#drAdmin').innerHTML = row('id="drGoAdmin"', 'shield', 'Admin panel', 'Employers, employees, orders and prices');
      $('#drGoAdmin').addEventListener('click', Admin.open);
    }).catch(function () { /* offline: it is on the Profile screen too */ });
  }
  function ownerMenu(head, go1, tabs, row) {
    var biz = Biz.cache.biz || {}, sub = Biz.subscription(biz), left = sub.ends && (sub.kind !== 'trial' || Billing.open()) ? Math.max(0, Math.ceil((sub.ends - Date.now()) / Biz.DAY)) : null;
    return head(biz.name || Biz.savedBizName() || 'StaffKart', biz.ownerName || Firebase.displayName()) +
      (!Billing.shown() ? '' : '<button class="dr-plan" data-go="plan"' + (state.route === 'plan' ? ' aria-current="page"' : '') + '><strong>' + esc(Biz.planLabel(biz)) + '</strong><span>' +
      (Biz.locked() ? 'Ended. See plans' : left === null ? 'See plans' : left === 1 ? '1 day left' : left + ' days left') + '</span>' +
      (sub.kind === 'trial' && left !== null ? '<progress max="30" value="' + Math.min(30, left) + '" aria-hidden="true"></progress>' : '') + '</button>') + tabs +
      go1('leaveInbox', 'leave', 'Leave requests', '', U.count(Biz.visiblePending().length)) + '<div id="drJobs"></div>' +
      row('id="drMine"', 'calOff', 'My leave', 'Days you will be away') +
      go1('shop', 'clock', 'Shop timings and rules', 'Hours, closed days, leave, advances') +
      go1('stores', 'pin', 'Store locations and Wi-Fi') +
      go1('rules', 'book', 'Rule book', 'How salary is calculated') +
      go1('settings', 'settings', 'Settings', 'Backup, fingerprint, payslips for staff');
  }
  function closeMenu() {
    if (!menuOpen()) return;
    document.body.classList.remove('menu-open'); app.inert = false; navEl.inert = false; bars();
    clearTimeout(menuTimer); menuTimer = setTimeout(function () { drawer.innerHTML = ''; }, 400); // once it has slid away
    var b = $('[data-act="menu"]', app); if (b) b.focus({ preventScroll: true });
  }
  document.addEventListener('click', function (ev) { if (menuOpen() && !ev.target.closest('.drawer, .modal-back')) closeMenu(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && (menuOpen() || document.querySelector('.modal-back'))) hardwareBack(null); });
  // The phone's own status bar: white signs over the menu and the blue top bar, dark ones on sign-in.
  // With an older Android WebView the page cannot reach under it (its height is given as 0): the strip stays pale, so do dark signs
  var barsNow = 'LIGHT';
  function bars() {
    var under = !/^\s*0(px)?\s*$/.test(getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top'));
    var want = under && (menuOpen() || $('.appbar, .jb-near', app)) ? 'DARK' : 'LIGHT', p = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.SystemBars;
    if (want === barsNow || !p) return;
    barsNow = want; p.setStyle({ style: want, bar: 'StatusBar' }).catch(function () { /* only a colour */ });
  }

  // ================= THE + BUTTON =================
  function plusSheet() {
    openModal('What do you want to add?', '<div class="card list flat">' +
      U.listBtn('data-act="add"', 'userPlus', 'Staff member', 'Name, joining date and salary') +
      U.listBtn('id="plAdv"', 'handCoins', 'Advance', 'Cash or a product given to someone') +
      U.listBtn('id="plOff"', 'calOff', 'Closed day', 'A holiday for everyone') +
      U.listBtn('id="plPay"', 'payroll', 'Salary payment', 'Work out salaries and mark them paid') + '<div id="plJobs"></div></div>', function (m) {
      Jobs.entry('#plJobs', U.listBtn('', 'briefcase', 'A job', 'Staff near you apply. The first one is free'), 'hire');
      $('[data-act="add"]', m).addEventListener('click', addStaff);
      $('#plAdv').addEventListener('click', function () {
        if (!Store.listEmployees().some(function (e) { return e.status !== 'exited'; })) return toast('Add a staff member first');
        advanceModal(null);
      });
      $('#plOff').addEventListener('click', closedDayModal);
      $('#plPay').addEventListener('click', function () { go('payroll'); });
    });
  }
  function addStaff() { go('empForm', { empId: null }); }
  var ADD_BTN = '<button class="btn" data-act="add">' + U.icon('userPlus') + 'Add staff</button>'; // on a screen with nobody in it yet
  function closedDayModal() {
    openModal('Mark a closed day', field('Date', '<input id="cdDate" type="date" value="' + Rules.addDays(Biz.today(), 1) + '" />') +
      field('Reason', '<input id="cdWhy" maxlength="60" placeholder="e.g. Diwali" />') + '<div class="err" id="cdErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="cdNo">Cancel</button><button class="btn" id="cdYes">Mark closed</button></div>', function () {
      $('#cdNo').addEventListener('click', closeModal);
      $('#cdYes').addEventListener('click', function () {
        var day = $('#cdDate').value; if (!day) { $('#cdErr').textContent = I18N.t('Pick a date'); return; }
        var b = this; U.busy(b, true);
        Biz.addClosure(day, $('#cdWhy').value.trim()).then(function () { closeModal(); toast('Marked closed'); })
          .catch(function (e) { if ($('#cdErr')) $('#cdErr').textContent = U.errText(e); U.busy(b, false); });
      });
    });
  }

  // ================= BOTTOM NAVIGATION (shown on the main screens) =================
  var NAV = {
    owner: [['list', 'home', 'Home'], ['today', 'attendance', 'Attendance'], ['+'], ['payroll', 'payroll', 'Salary'], ['staff', 'users', 'Staff']],
    staff: [['staffHome', 'clock', 'Today'], ['staffAttendance', 'calendar', 'My days'], ['staffLeaves', 'leave', 'Leave'], ['staffPayslips', 'rupee', 'My pay']]
  };
  var navEl = document.getElementById('tabbar');
  if (navEl) navEl.addEventListener('click', function (ev) {
    if (ev.target.closest('#navPlus')) return plusSheet();
    var b = ev.target.closest('[data-go]'); if (!b) return;
    var r = b.getAttribute('data-go');
    if (r === state.route) { window.scrollTo(0, 0); return; }
    go(r);
  });
  function syncNav() {
    if (!navEl) return;
    side();
    var seek = Jobs.SEEK[state.route] && role() !== 'owner', items = Firebase.isSignedIn() && (seek ? Jobs.TABS : NAV[role()]);
    var on = !!items && items.some(function (it) { return it[0] === state.route; });
    navEl.hidden = !on;
    document.body.classList.toggle('has-nav', on);
    if (!on) return;
    // Drawn once for each side and language, so that the mark can slide from tab to tab
    var key = (seek ? 'jobs' : role()) + I18N.isHi();
    if (navEl._key !== key) {
      navEl._key = key;
      navEl.innerHTML = '<span class="glide"></span>' + items.map(function (it) {
        return it[0] === '+' ? '<button id="navPlus" class="plus" aria-label="Add">' + U.icon('plus') + '</button>'
          : '<button data-go="' + it[0] + '"><span class="pill">' + U.icon(it[1]) + '</span>' + it[2] + '</button>';
      }).join('');
    }
    $all('[data-go]', navEl).forEach(function (b, i) {
      var here = b.getAttribute('data-go') === state.route;
      b.classList.toggle('active', here);
      if (!here) return b.removeAttribute('aria-current');
      b.setAttribute('aria-current', 'page');
      navEl.style.setProperty('--at', ($all('button', navEl).indexOf(b) + .5) / items.length * 100 + '%');
    });
    // On another tab, Home shows how many requests wait there (the bell shows it on every tab)
    var home = $('[data-go="list"]', navEl), old = $('.count', navEl);
    if (old) old.remove();
    var jobs = seek && state.route !== 'jobs' && $('[data-go="jobs"]', navEl); if (jobs) jobs.insertAdjacentHTML('beforeend', U.count(Jobs.fresh()));
    if (home && state.route !== 'list') home.insertAdjacentHTML('beforeend', U.count(Owner.waiting().length));
  }

  // ================= LEGAL PAGES (copies of the website documents, bundled in legal/) =================
  var LEGAL_TITLES = { privacy: 'Privacy Notice', 'privacy-hi': 'गोपनीयता सूचना', terms: 'Terms of Service', grievance: 'Help, complaints and your rights',
    licences: 'Open-source licences', 'staff-notice': 'Notice to staff', 'data-processing': 'Data processing terms', refunds: 'Refunds and cancellation',
    'delete-account': 'Delete your account and data' };
  function legalConfig() { return (window.APP_CONFIG && APP_CONFIG.legal) || {}; }
  // Opens on top of any pop-up that is showing (e.g. the agreement), which stays underneath
  function openLegal(doc) {
    if (doc === 'privacy' && I18N.isHi()) doc = 'privacy-hi';
    // The documents are in English (the Privacy Notice also in Hindi): shown as they are
    openModal(LEGAL_TITLES[doc] || 'StaffKart', (I18N.isHi() && doc !== 'privacy-hi' ? '<p class="small muted" style="margin-top:0">This document is in English.</p>' : '') +
      '<div class="legal" translate="no" data-doc="' + esc(doc) + '"><div class="empty small">Loading…</div></div>' +
      '<button class="btn ghost" data-act="lgClose" style="margin-top:14px">Close</button>', function (back) {
      var box = back.querySelector('.legal');
      back.querySelector('[data-act="lgClose"]').addEventListener('click', closeModal);
      fetch('legal/' + doc + '.html').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(function (html) {
        var page = new DOMParser().parseFromString(html, 'text/html');
        var main = page.querySelector('main') || page.body;
        var h1 = main.querySelector('h1'); if (h1) h1.remove();
        $all('.site-only', main).forEach(function (el) { el.remove(); }); // website navigation
        if (!Billing.shown()) $all('.plans', main).forEach(function (el) { el.outerHTML = '<p>This part is in the Terms on our website.</p>'; });
        box.innerHTML = main.innerHTML;
        // links between the documents open here (in place of this one); web, mail and phone links leave the app
        $all('a[href]', box).forEach(function (a) {
          var m = /^([a-z-]+)\.html(#.*)?$/.exec(a.getAttribute('href'));
          if (m && m[1] === 'refunds' && !Billing.shown()) a.replaceWith(a.textContent);
          else if (m && LEGAL_TITLES[m[1]]) { a.addEventListener('click', function (ev) { ev.preventDefault(); closeModal(); openLegal(m[1]); }); }
          else if (/^https?:/.test(a.getAttribute('href'))) { a.target = '_blank'; a.rel = 'noopener'; }
        });
      }).catch(function () {
        box.innerHTML = '<p>Could not open this page. Read it at ' + esc(legalConfig().website || '') + '</p>';
      });
    }, { stack: true });
  }
  function wireLegalLinks(root) {
    $all('[data-legal]', root).forEach(function (a) { a.addEventListener('click', function (ev) { ev.preventDefault(); openLegal(a.getAttribute('data-legal')); }); });
  }
  function legalRows(forOwner) {
    var L = legalConfig();
    return U.listBtn('data-legal="privacy"', 'shield', 'Privacy Notice', 'What we collect, why, and your rights') +
      U.listBtn('data-legal="privacy-hi"', 'shield', 'गोपनीयता सूचना (हिंदी)', 'Privacy Notice in Hindi') +
      U.listBtn('data-legal="terms"', 'file', 'Terms of Service') +
      (forOwner ? U.listBtn('data-legal="data-processing"', 'file', 'Data processing terms', 'How StaffKart keeps your staff’s data for you') +
        (Billing.shown() ? U.listBtn('data-legal="refunds"', 'receipt', 'Refunds and cancellation') : '') : '') +
      U.listBtn('data-legal="grievance"', 'help', 'Help, complaints and grievances', L.officer ? 'Grievance Officer: ' + esc(L.officer) : '') +
      U.listBtn('data-legal="licences"', 'scale', 'Open-source licences');
  }
  function versionLine() {
    return '<p class="small muted" style="text-align:center;margin:14px 0 0">StaffKart ' + esc((window.APP_CONFIG && APP_CONFIG.appVersion) || '') + '</p>';
  }

  // Payment status (Unpaid / Partially paid / Paid), with legacy value mapping.
  var PAID_STATES = ['Unpaid', 'Partially paid', 'Paid'];
  function normPaid(s) { if (!s || s === 'Pending') return 'Unpaid'; if (s === 'Fully Paid') return 'Paid'; return s; }
  function paidBadge(s) {
    s = normPaid(s);
    var cls = s === 'Paid' ? 'active' : (s === 'Partially paid' ? 'due' : 'exited');
    return '<span class="badge ' + cls + '">' + s + '</span>';
  }

  // ================= EMPLOYEE LIST =================
  // A last working day set ahead takes effect once that day has passed: until then the person
  // stays active (attendance, leave and the staff app keep working)
  function applyDueExits() {
    var t = Biz.today();
    Store.listEmployees().forEach(function (e) {
      if (e.status !== 'exited' && e.lastWorkingDay && e.lastWorkingDay < t) { e.status = 'exited'; Store.upsertEmployee(e); }
    });
  }
  function renderStaffList() {
    applyDueExits();
    var all = Store.listEmployees(), t = Biz.today();
    var groups = { active: [], upcoming: [], exited: [] };
    all.forEach(function (e) { groups[e.status === 'exited' ? 'exited' : (e.joiningDate && e.joiningDate > t ? 'upcoming' : 'active')].push(e); });
    var tab = groups[state.staffTab] ? state.staffTab : 'active', emps = groups[tab];
    var EMPTY = { active: 'No working staff right now.', upcoming: 'Staff with a joining date ahead show here.', exited: 'Staff who have left show here.' };
    var rows = emps.map(function (e) {
      var out = Store.advanceOutstanding(e), sd = Biz.cache.staff[e.id];
      var badge = tab === 'exited' ? '' : e.lastWorkingDay ? U.badge('Leaving ' + fmtDate(e.lastWorkingDay), 'due') :
        tab === 'upcoming' ? U.badge('Joins ' + fmtDate(e.joiningDate), 'due') :
        sd && sd.blocked ? U.badge('Paused', 'exited') : out > 0 ? U.badge('Adv ' + money(out), 'due') : '';
      var sub = tab === 'exited' && e.lastWorkingDay ? 'Left ' + fmtDate(e.lastWorkingDay) : money(e.monthlySalary) + '/mo · joined ' + fmtDate(e.joiningDate);
      return '<button class="pay-main" data-emp="' + esc(e.id) + '" data-name="' + esc(e.name.toLowerCase()) + '">' + U.avatar(e.name, Biz.face(e.id)) +
        '<span class="pay-in"><b translate="no">' + esc(e.name) + '</b><span class="small muted one-line">' + sub + '</span></span>' + badge + U.chev() + '</button>';
    }).join('');
    app.innerHTML = appbar('Staff') + '<div class="screen">' + (all.length ? Insights.teamCard() : '') +
      (all.length > 5 ? '<label class="find">' + U.SEARCH + '<input id="stFind" type="search" placeholder="Search by name" aria-label="Search by name" value="' + esc(state.staffFind || '') + '" /></label>' : '') +
      (all.length ? U.chips([['active', 'Working', groups.active.length], ['upcoming', 'Upcoming', groups.upcoming.length], ['exited', 'Exited', groups.exited.length]], tab) : '') +
      (!all.length ? U.empty('users', 'No staff yet', 'Tap “Add staff” to add your first employee.')
        : rows ? '<div class="card pay-list" id="stList" style="padding:4px 16px">' + rows + '</div><p class="small muted" id="stNone" hidden>No one with that name here.</p>' : '<p class="small muted">' + EMPTY[tab] + '</p>') +
      '<button class="btn secondary" data-act="add">' + U.icon('userPlus') + 'Add staff</button></div>';
    $('[data-act="add"]').addEventListener('click', addStaff);
    Insights.wireTeam();
    U.onChip(app, function (k) { state.staffTab = k; renderStaffList(); });
    $all('[data-emp]').forEach(function (el) { el.addEventListener('click', function () { go('emp', { empId: el.getAttribute('data-emp'), tab: 'attendance' }); }); });
    var find = $('#stFind'); if (find) { find.addEventListener('input', filter); filter(); }
    function filter() {
      var q = (state.staffFind = find.value).trim().toLowerCase(), n = 0;
      $all('[data-emp]').forEach(function (el) { el.hidden = el.getAttribute('data-name').indexOf(q) < 0; if (!el.hidden) n++; });
      if ($('#stList')) { $('#stList').hidden = !n; $('#stNone').hidden = !!n; }
    }
    Biz.loadFaces().then(function (more) { if (more) onData('faces'); });
  }

  // ================= ADD / EDIT EMPLOYEE =================
  function activeCount(exceptId) {
    return Store.listEmployees().filter(function (x) { return x.status !== 'exited' && x.id !== exceptId; }).length;
  }
  // Each plan covers up to N working staff. Returns true when one more is allowed.
  function planAllowsOneMore(exceptId) {
    var limit = Biz.staffLimit();
    if (activeCount(exceptId) < limit) return true;
    var none = Biz.locked();
    if (!Billing.shown()) {
      openModal(none ? 'StaffKart is paused for this shop' : 'No more staff can be added', '<p class="small" style="margin-top:0">' + (none ? 'Attendance, leave and new salaries are off. Nothing is deleted.' : 'This shop can have ' + limit + ' working staff.') + ' ' + Owner.HELP + '</p><button class="btn" id="pgNo">Close</button>', function (m) {
        wireLegalLinks(m); $('#pgNo').addEventListener('click', closeModal);
      });
      return false;
    }
    openModal(none ? 'You need a plan' : 'Your plan covers ' + limit + ' staff', '<p class="small" style="margin-top:0">' + (none ? 'Your free trial or plan has ended. Choose a plan to add staff.' : 'To add more staff, choose a bigger plan.') + '</p>' +
      '<div class="btn-row"><button class="btn ghost" id="pgNo">Not now</button><button class="btn" id="pgYes">See plans</button></div>', function () {
      $('#pgNo').addEventListener('click', closeModal);
      $('#pgYes').addEventListener('click', function () { go('plan'); });
    });
    return false;
  }

  function renderEmpForm() {
    var e = state.empId ? Store.getEmployee(state.empId) : null;
    var isNew = !e;
    if (isNew && !planAllowsOneMore()) { state.route = 'list'; return Owner.renderHome(); }
    e = e || { name: '', joiningDate: todayISO(), monthlySalary: '', payableDay: 10, weekOffDay: '', status: 'active' };
    var sh = Biz.settings();
    var stores = Biz.cache.stores;
    var myStores = Array.isArray(e.storeIds) ? e.storeIds : [];
    var tracking = !!e.attendanceFrom;
    app.innerHTML =
      appbar(isNew ? 'Add employee' : 'Edit employee', { back: true }) +
      '<div class="screen"><div class="card"><h2>Basic details</h2>' +
      field('Full name', '<input id="fName" maxlength="60" autocomplete="off" value="' + esc(e.name) + '" placeholder="e.g. Ramesh Kumar" />') +
      field('Joining date', '<input id="fJoin" type="date" value="' + esc(e.joiningDate) + '" />') +
      (isNew
        ? field('Monthly salary (₹)', '<input id="fSal" type="number" inputmode="numeric" value="' + esc(e.monthlySalary) + '" placeholder="e.g. 12000" />')
        : '<div class="list-row"><span class="muted">' + (+e.variablePay > 0 ? 'Fixed salary' : 'Monthly salary') + '</span><strong>' + money(e.monthlySalary) + '</strong></div><div class="hint">Change pay via <strong>Revise salary</strong> on the Overview tab (keeps a dated history).</div>') +
      field('Variable pay per month (₹, optional)', '<input id="fVar" type="number" inputmode="numeric" min="0" step="1" value="' + esc(+e.variablePay > 0 ? e.variablePay : '') + '" placeholder="Leave empty if none" />',
        'Extra pay earned against a monthly target, on top of the salary above.') +
      '<div id="fVarWrap">' +
      field('Variable paid out', '<select id="fCycle">' +
        [['quarterly', 'Every 3 months'], ['halfYearly', 'Every 6 months'], ['annual', 'Once a year']].map(function (o) {
          return '<option value="' + o[0] + '"' + ((e.payoutCycle || 'quarterly') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select>') +
      '<div class="hint" id="fPayPrev"></div></div>' +
      '<div class="grid2">' +
      field('Salary paid on (day)', '<select id="fPay">' + dayOptions(e.payableDay || 10) + '</select>') +
      field('Weekly off (optional)', '<select id="fWoff">' + weekOptions(e.weekOffDay) + '</select>') +
      '</div>' +
      '<div class="hint">Pay date drives the 10-day-advance window: the 30-day attendance period ends 10 days before the pay date. A weekly off counts as one of the monthly offs; leave it empty if staff apply for their offs in the app.</div>' +
      '</div>' +
      '<div class="card"><h2>App sign-in &amp; attendance</h2>' +
      field('Gmail they sign in with', '<input id="fEmail" type="email" autocomplete="off" autocapitalize="none" maxlength="120" value="' + esc(e.email || '') + '" placeholder="name@gmail.com" />',
        'They tap “Continue with Google” with this Gmail to mark attendance and apply for leave.') +
      field('Mobile number (optional)', '<div class="prefixed"><span>+91</span><input id="fPhone" type="tel" inputmode="numeric" maxlength="18" autocomplete="off" value="' + esc(e.phone || '') + '" placeholder="10-digit mobile number" /></div>') +
      '<div class="grid2">' +
      field('Shift starts', '<input id="fShS" type="time" value="' + esc(e.shiftStart || sh.openTime) + '" />') +
      field('Shift ends', '<input id="fShE" type="time" value="' + esc(e.shiftEnd || sh.closeTime) + '" />') +
      '</div><div class="hint">Shop timings are ' + U.fmtHM(sh.openTime) + ' to ' + U.fmtHM(sh.closeTime) + '. Leave notice, late arrival and early exit use these hours.</div>' +
      (stores.length > 1 ? '<div class="field"><span>Can check in at</span>' + stores.map(function (st) {
        return '<label class="row between" style="margin:8px 0"><span>' + esc(st.name) + '</span><input type="checkbox" data-store-pick="' + esc(st.id) + '"' + (myStores.indexOf(st.id) >= 0 ? ' checked' : '') + ' /></label>';
      }).join('') + '<div class="hint">None ticked = any of your stores.</div></div>' : '') +
      '<label class="row between" style="margin:14px 0 10px"><span><strong>Track attendance in the app</strong><span class="hint" style="display:block;margin:0">Selfie and location check-in</span></span><input type="checkbox" id="fTrack"' + (tracking ? ' checked' : '') + ' /></label>' +
      '<div id="fTrackBox"' + (tracking ? '' : ' style="display:none"') + '>' +
      field('Count attendance from', '<input id="fTrackFrom" type="date" value="' + esc(e.attendanceFrom || Biz.today()) + '" />',
        'From this date, a working day with no check-in and no leave counts as an uninformed leave. Days before it work as before (you log leaves by hand).') +
      '</div></div>' +
      (isNew ? '' : '<div style="text-align:center;margin:14px 0"><button class="btn text danger" id="fDel">' + U.icon('trash') + 'Delete employee</button></div>') +
      '<div class="save-bar"><div class="err" id="fErr" role="alert"></div><button class="btn" id="fSave">' + (isNew ? 'Add employee' : 'Save changes') + '</button></div></div>';
    wireBar();
    function payPrev() {
      var fixed = isNew ? (parseFloat($('#fSal').value) || 0) : (+e.monthlySalary || 0);
      var vr = Math.max(0, parseFloat($('#fVar').value) || 0);
      $('#fVarWrap').style.display = vr > 0 ? '' : 'none';
      if (!(vr > 0)) return;
      var per = Salary.PAYOUT_CYCLES[$('#fCycle').value] || 3;
      $('#fPayPrev').innerHTML = '<strong>' + money(fixed + vr) + ' a month at full target</strong>: ' + money(fixed) + ' fixed plus ' + money(vr) + ' variable. ' +
        'You set the target achieved when you calculate each month’s salary. What it earns is set aside and paid every ' + per + ' months (' + money(vr * per) +
        ' if every target is met), once a full year has been served. Leave and the unused-off reward use the fixed part only.';
    }
    ['#fSal', '#fVar', '#fCycle'].forEach(function (sel) {
      var el = $(sel); if (el) { el.addEventListener('input', payPrev); el.addEventListener('change', payPrev); }
    });
    payPrev();
    var trackTouched = !isNew;
    $('#fTrack').addEventListener('change', function () { trackTouched = true; $('#fTrackBox').style.display = this.checked ? '' : 'none'; });
    $('#fEmail').addEventListener('input', function () {
      if (trackTouched) return;
      var on = !!this.value.trim();
      $('#fTrack').checked = on; $('#fTrackBox').style.display = on ? '' : 'none';
    });
    var checks = [['#fName', Rules.checkName, { empty: 'Enter a name.' }], ['#fEmail', Rules.checkEmail, { optional: true }], ['#fPhone', Rules.checkPhone, { optional: true }]];
    U.liveCheck(checks);
    $('#fSave').addEventListener('click', function () {
      var err = function (m) { $('#fErr').textContent = m; };
      var ok = U.checkFields(checks);
      if (!ok) return err('Check the fields marked in red.');
      var name = ok['#fName'];
      var sal = isNew ? parseFloat($('#fSal').value) : e.monthlySalary; // existing: salary changed via Revise
      if (isNew && !(sal > 0)) return err('Enter a valid salary.');
      var email = ok['#fEmail'];
      var twin = email ? Store.listEmployees().filter(function (x) { return x.id !== state.empId && (x.email || '').toLowerCase() === email; })[0] : null;
      if (twin && twin.status === 'exited') return err(twin.name + ' (left ' + fmtDate(twin.lastWorkingDay) + ') uses this Gmail. If they are back, open their record and tap Rejoined on the Exit tab.');
      if (twin) return err('Another employee already uses this Gmail.');
      if (email && email === Firebase.email()) return err('That is your own sign-in. Enter the employee’s Gmail.');
      var shS = $('#fShS').value, shE = $('#fShE').value;
      if ((Rules.hmToMin(shE) || 0) <= (Rules.hmToMin(shS) || 0)) return err('Shift must end after it starts.');
      var track = $('#fTrack').checked, from = $('#fTrackFrom').value;
      if (track && !from) return err('Pick the date to count attendance from.');
      if (track && !email) return err('Add their Gmail so they can sign in and check in.');
      var picks = $all('[data-store-pick]').filter(function (x) { return x.checked; }).map(function (x) { return x.getAttribute('data-store-pick'); });
      var payload = {
        id: state.empId || undefined,
        name: name,
        joiningDate: $('#fJoin').value || todayISO(),
        monthlySalary: sal,
        variablePay: Salary.round2(Math.max(0, parseFloat($('#fVar').value) || 0)),
        payoutCycle: $('#fCycle').value,
        payableDay: parseInt($('#fPay').value, 10),
        weekOffDay: $('#fWoff').value === '' ? null : parseInt($('#fWoff').value, 10),
        status: e.status || 'active',
        lastWorkingDay: e.lastWorkingDay || null,
        noticeProper: e.noticeProper,
        handover: e.handover,
        email: email,
        phone: ok['#fPhone'],
        // Same as the shop's timings: not stored, so changing shop timings moves them too
        shiftStart: shS === sh.openTime && shE === sh.closeTime ? null : shS,
        shiftEnd: shS === sh.openTime && shE === sh.closeTime ? null : shE,
        storeIds: stores.length > 1 ? picks : (myStores || []),
        attendanceFrom: track ? from : null
      };
      var saved = Store.upsertEmployee(payload);
      toast(isNew ? 'Employee added' : 'Saved');
      go('emp', { empId: saved.id, tab: 'overview' });
    });
    var del = $('#fDel');
    if (del) del.addEventListener('click', function () {
      U.confirmBox('Delete ' + e.name + '?', 'All their salary records, and their app sign-in, payslips and photos, are deleted. This cannot be undone.', 'Delete', true).then(function (ok) {
        if (!ok) return;
        var id = state.empId;
        Store.deleteEmployee(id); Directory.remove(id); toast('Deleted'); go('list');
      });
    });
  }
  function field(label, inner, hint) { return U.field(label, inner, hint); }
  function dayOptions(sel) { var o = ''; for (var d = 1; d <= 28; d++) o += '<option value="' + d + '"' + (d === sel ? ' selected' : '') + '>' + d + ord(d) + '</option>'; return o; }
  var ord = U.ord;
  function weekOptions(sel) { return U.weekOptions(sel == null || sel === '' ? null : +sel); }

  // ================= EMPLOYEE DETAIL =================
  // Three parts, each with its own pages. Variable shows only for those who have variable pay.
  var PARTS = {
    days: [['attendance', 'Calendar'], ['leaves', 'Leaves'], ['insights', 'Analytics']],
    money: [['pay', 'Summary'], ['calculate', 'Salary'], ['variable', 'Variable'], ['advances', 'Advances'], ['history', 'Payslips']],
    about: [['overview', 'Details'], ['notes', 'Notes'], ['exit', 'Exit']]
  };
  function partOf(tab) { return Object.keys(PARTS).filter(function (p) { return PARTS[p].some(function (t) { return t[0] === tab; }); })[0]; }
  function renderEmp() {
    var e = Store.getEmployee(state.empId);
    if (!e) return go('list');
    if (!partOf(state.tab) || (state.tab === 'variable' && !Store.hasVariableHistory(e))) state.tab = 'overview';
    var gone = e.status === 'exited', now = gone ? null : Owner.todayFor(e.id), last = lastSaved(e);
    var say = gone ? U.badge('Exited', 'exited') : e.lastWorkingDay ? U.badge('Leaving ' + fmtDate(e.lastWorkingDay), 'due') : e.joiningDate > Biz.today() ? U.badge('Joins ' + fmtDate(e.joiningDate), 'due')
      : now ? U.badge(now.line, { green: 'active', amber: 'due', red: 'exited', blue: 'blue' }[now.cls]) : U.badge('Active', 'active');
    var act = function (attrs, ico, label) { return '<button ' + attrs + '>' + U.icon(ico) + label + '</button>'; };
    app.innerHTML =
      appbar(e.name, { back: true, right: '<button class="icon-btn" data-act="edit" aria-label="Edit">' + U.icon('edit') + '</button>' }) +
      '<div class="screen"><div class="person">' + U.avatar(e.name, Biz.face(e.id)) + say + '</div>' +
      '<div class="quick">' + (e.phone ? '<a href="tel:+91' + esc(e.phone.replace(/\D/g, '').slice(-10)) + '">' + U.icon('phone') + 'Call</a>' : '') +
      (gone ? '' : act('data-act="qAdv"', 'handCoins', 'Advance')) + act('data-act="qSlip"', 'receipt', last ? 'Payslip' : 'Salary') + (now ? act('data-act="qDay"', 'edit', 'Today') : '') + '</div>' +
      '<div id="empAsks">' + Owner.requestsCard(e.id) + Owner.correctionsCard(e.id) + '</div>' +
      U.seg('data-part', [['days', 'Days'], ['money', 'Money'], ['about', 'About']], partOf(state.tab)) + '<div class="tabs" id="empTabs"></div><div id="tabBody"></div></div>';
    wireBar();
    $('[data-act="edit"]').addEventListener('click', function () { go('empForm', { empId: e.id }); });
    if (!gone) $('[data-act="qAdv"]').addEventListener('click', function () { advanceModal(e, renderEmp); });
    $('[data-act="qSlip"]').addEventListener('click', function () { if (last) go('slip', { empId: e.id, slipDate: last.payDate }); else openTab('calculate'); });
    if (now) $('[data-act="qDay"]').addEventListener('click', function () { Owner.fixToday(e.id, this, renderEmp); });
    Owner.wireRequests($('#empAsks'), renderEmp); Owner.wireCorrections($('#empAsks'), renderEmp);
    $all('[data-part]').forEach(function (b) { b.addEventListener('click', function () { var p = b.getAttribute('data-part'); if (p !== partOf(state.tab)) showTab(e, PARTS[p][0][0]); }); });
    drawTab(e);
  }
  function lastSaved(e) { return (e.months || []).slice().sort(function (a, b) { return b.payDate.localeCompare(a.payDate); })[0]; }
  function drawTab(e) {
    U.setSeg('data-part', partOf(state.tab));
    $('#empTabs').innerHTML = PARTS[partOf(state.tab)].filter(function (t) { return t[0] !== 'variable' || Store.hasVariableHistory(e); }).map(function (t) {
      return '<button data-tab="' + t[0] + '" class="' + (state.tab === t[0] ? 'active' : '') + '">' + t[1] + '</button>';
    }).join('');
    $all('[data-tab]').forEach(function (b) { b.addEventListener('click', function () { showTab(e, b.getAttribute('data-tab')); }); });
    var on = $('#empTabs .active'); if (on.offsetLeft > 0) $('#empTabs').scrollLeft = on.offsetLeft - 16;
    renderTab(e);
  }
  // Only what is below the choices is drawn again: the page stays where it is, and the new part comes from its side
  function showTab(e, tab) {
    var all = [].concat(PARTS.days, PARTS.money, PARTS.about).map(function (t) { return t[0]; }), dir = all.indexOf(tab) < all.indexOf(state.tab) ? -18 : 18;
    state.tab = tab; drawTab(Store.getEmployee(e.id) || e);
    U.move($('#tabBody'), [{ opacity: 0, transform: 'translateX(' + dir + 'px)' }, { opacity: 1, transform: 'none' }]);
  }
  // Opened by another button, which may be far down the page: from the top of the choices
  function openTab(tab) { state.tab = tab; renderEmp(); toTabs(); }
  function toTabs() { var s = $('.seg.slide', app); if (s) s.scrollIntoView(); }

  function renderTab(e) {
    var body = $('#tabBody');
    if (state.tab === 'overview') return renderOverview(e, body);
    if (state.tab === 'pay') return renderPay(e, body);
    if (state.tab === 'attendance') return Owner.attendanceTab(e, body);
    if (state.tab === 'insights') return Insights.personTab(e, body);
    if (state.tab === 'leaves') return renderLeaves(e, body);
    if (state.tab === 'calculate') return renderCalc(e, body);
    if (state.tab === 'variable') return renderVariable(e, body);
    if (state.tab === 'advances') return renderAdvances(e, body);
    if (state.tab === 'history') return renderHistory(e, body);
    if (state.tab === 'notes') return renderNotes(e, body);
    if (state.tab === 'exit') return renderExit(e, body);
  }

  // ----- Leaves log -----
  function renderLeaves(e, body) {
    var leaves = (e.leaves || []).slice();
    var taken = leaves.reduce(function (s, l) { return s + (l.duration === 'half' ? 0.5 : 1); }, 0);
    var list = leaves.length ? leaves.map(function (l) {
      var typeBadge = l.type === 'uninformed'
        ? '<span class="badge exited">Uninformed</span>'
        : '<span class="badge active">Informed</span>';
      var dur = l.duration === 'half' ? 'Half day' : 'Full day';
      return '<div class="card" style="padding:12px 14px">' +
        '<div class="row between"><strong>' + fmtDate(l.date) + '</strong>' +
        '<button class="icon-btn sm" data-del-leave="' + esc(l.id) + '" aria-label="Delete leave">' + U.icon('trash') + '</button></div>' +
        '<div class="row" style="gap:8px;margin-top:4px">' + typeBadge + '<span class="small muted">' + dur + '</span></div>' +
        (l.description ? '<div class="small" style="margin-top:6px">' + esc(l.description) + '</div>' : '') +
        '</div>';
    }).join('') : U.empty('leave', 'No leaves logged yet', 'Tap “Add leave” each time this employee takes off.');
    body.innerHTML =
      '<div class="card"><div class="kpi">' +
      kpi('Leaves logged', taken + (taken === 1 ? ' day' : ' days')) +
      kpi('Free per month', String(Salary.QUOTA)) +
      '</div><div class="hint" style="margin-top:8px">Leaves staff apply for in the app, and days they did not check in, are counted automatically. Log here only leaves that are not in the app (for example before app attendance started).</div></div>' +
      '<div id="lvApp"></div>' +
      '<h2 class="section">Logged by you</h2>' +
      '<button class="btn" id="lvAdd">' + U.icon('plus') + 'Add leave</button>' +
      '<div style="height:12px"></div>' + list;
    Owner.appLeavesSection(e, $('#lvApp'));
    $('#lvAdd').addEventListener('click', function () { leaveModal(e, function () { renderEmp(); }); });
    $all('[data-del-leave]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (confirm(I18N.t('Delete this leave?'))) { Store.deleteLeave(e.id, b.getAttribute('data-del-leave')); renderEmp(); }
      });
    });
  }

  function leaveModal(e, after) {
    openModal('Add leave', '' +
      '<div class="grid2">' +
      field('From date', '<input id="lvDate" type="date" value="' + todayISO() + '" />') +
      field('To date', '<input id="lvTo" type="date" value="' + todayISO() + '" />') +
      '</div>' +
      field('Type', '<select id="lvType" aria-describedby="lvBook"><option value="informed">Informed (told in advance)</option><option value="uninformed">Uninformed (bina bataye)</option></select>', '<span id="lvBook"></span>') +
      field('Duration', '<select id="lvDur"><option value="full">Full day</option><option value="half">Half day</option></select>') +
      field('Description (optional)', '<input id="lvDesc" placeholder="e.g. went to village / medical" />') +
      '<div class="hint">For several days off in a row, set a later <strong>To date</strong> — every day in the range is marked at once. Half-day applies to a single day only.</div>' +
      '<div class="btn-row"><button class="btn ghost" id="lvCancel">Cancel</button><button class="btn" id="lvSave">Add leave</button></div>',
      function () {
        // keep "To" >= "From": if From changes past To, bump To to match
        $('#lvDate').addEventListener('change', function () { if ($('#lvTo').value < this.value) $('#lvTo').value = this.value; });
        // The rule book chooses informed or uninformed from the notice given, as for a request in the app; the owner can change it
        var book = function () {
          var from = $('#lvDate').value, to = $('#lvTo').value || from; if (!from) return;
          var late = Rules.classifyLeave({ from: from, to: to, duration: from === to ? $('#lvDur').value : 'full', half: 'first' }, Date.now(), e, Biz.settings(), Biz.closureList()).anyLate;
          $('#lvType').value = late ? 'uninformed' : 'informed';
          $('#lvBook').textContent = late ? 'By your rule book: less than ' + Biz.settings().noticeHours + ' working hours before. Change it if they had told you.' : 'By your rule book: told in time.';
        };
        ['#lvDate', '#lvTo', '#lvDur'].forEach(function (s) { $(s).addEventListener('change', book); }); book();
        $('#lvCancel').addEventListener('click', closeModal);
        $('#lvSave').addEventListener('click', function () {
          var from = $('#lvDate').value, to = $('#lvTo').value || from;
          if (!from) return toast('Pick a date');
          if (to < from) return toast('“To date” is before “From date”');
          var type = $('#lvType').value, desc = $('#lvDesc').value.trim();
          var single = (from === to);
          var dur = single ? $('#lvDur').value : 'full'; // half-day only makes sense for one day
          var d = from, count = 0, guard = 0;
          while (d <= to && guard < 366) {
            Store.addLeave(e.id, { date: d, type: type, duration: dur, description: desc });
            d = Salary.addDays(d, 1); count++; guard++;
          }
          closeModal(); toast(count + ' leave' + (count === 1 ? '' : 's') + ' added'); if (after) after();
        });
      });
  }

  // ----- Money: summary -----
  function renderPay(e, body) {
    var vp = Store.payParts(e), last = lastSaved(e);
    body.innerHTML =
      '<div class="card"><div class="kpi">' +
      kpi(vp.hasVariable ? 'Fixed salary' : 'Monthly salary', money(e.monthlySalary)) +
      kpi('Per day (÷30)', money(Salary.round2(e.monthlySalary / 30))) +
      (vp.hasVariable ? kpi('Variable at full target', money(vp.variable)) + kpi('Variable earned, unpaid', money(Store.variableLedger(e).outstanding)) : '') +
      '</div><div style="margin-top:6px">' +
      '<button class="pay-main" id="pyAdv"><span class="pay-in"><b>Advance outstanding</b></span><span class="pay-amt"><b>' + money(Store.advanceOutstanding(e)) + '</b></span>' + U.chev() + '</button>' +
      (last ? '<button class="pay-main" id="pyLast"><span class="pay-in"><b>Last payslip</b><span class="small muted">' + monthLabel(salaryMonthForPayDate(last.payDate)) + '</span></span><span class="pay-amt"><b>' + money(netOf(last)) + '</b></span>' + U.chev() + '</button>' : '') + '</div></div>' +
      '<button class="btn" data-act="gocalc" style="margin-bottom:12px">Calculate previous month\'s salary</button>' + salaryCard(e);
    $('[data-act="gocalc"]').addEventListener('click', function () { openTab('calculate'); });
    $('#pyAdv').addEventListener('click', function () { showTab(e, 'advances'); });
    if (last) $('#pyLast').addEventListener('click', function () { go('slip', { empId: e.id, slipDate: last.payDate }); });
    $('[data-act="revise"]').addEventListener('click', function () { reviseSalaryModal(e, function () { renderEmp(); }); });
    $all('[data-del-rev]').forEach(function (b) {
      b.addEventListener('click', function () { if (confirm(I18N.t('Delete this salary change?'))) { Store.deleteSalaryRevision(e.id, b.getAttribute('data-del-rev')); renderEmp(); } });
    });
  }

  // ----- About: details -----
  function renderOverview(e, body) {
    var vp = Store.payParts(e), hrs = Rules.shiftOf(e, Biz.settings());
    body.innerHTML =
      '<div class="card"><h2>Details</h2>' +
      kv('Status', e.status === 'exited' ? 'Exited' : e.lastWorkingDay ? 'Leaving' : 'Active') +
      kv('Joining date', fmtDate(e.joiningDate)) +
      kv('Salary paid on', (e.payableDay || 10) + ord(e.payableDay || 10) + ' of month') +
      (vp.hasVariable ? kv('Variable paid', CYCLE_LABEL[vp.cycle]) : '') +
      kv('Weekly off', e.weekOffDay == null ? 'None' : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][e.weekOffDay]) +
      (e.lastWorkingDay ? kv('Last working day', fmtDate(e.lastWorkingDay)) : '') +
      kv('Shift', U.fmtHM(e.shiftStart || Biz.settings().openTime) + ' – ' + U.fmtHM(e.shiftEnd || Biz.settings().closeTime)) +
      kv('Half day from', U.fmtHM(Rules.minToHM(Math.round((hrs.startMin + hrs.endMin) / 2)))) +
      kv('Mobile', e.phone || 'Not given') +
      kv('App sign-in', e.email || 'Not set') +
      kv('App attendance', e.attendanceFrom ? 'From ' + fmtDate(e.attendanceFrom) : 'Off') +
      (Biz.cache.staff[e.id] && Biz.cache.staff[e.id].blocked ? (Billing.shown() ? '<div class="hint amber">Not covered by your plan: cannot check in or apply for leave. <a href="#" id="ovPlan" class="link">Upgrade</a></div>' : '<div class="hint amber">Cannot check in or apply for leave now.</div>') : '') +
      '</div>' +
      lettersCard(e) + '<div id="ovJoin"></div>' + employmentCard(e);
    $all('[data-letter]').forEach(function (b) { b.addEventListener('click', function () { letterModal(e, b.getAttribute('data-letter')); }); });
    joinCard(e);
    if ($('#ovPlan')) $('#ovPlan').addEventListener('click', function (ev) { ev.preventDefault(); go('plan'); });
    $all('[data-del-stint]').forEach(function (b) {
      b.addEventListener('click', function () {
        U.confirmBox('Remove this period?', 'It is taken out of ' + e.name + '’s employment history. Their salary records are not changed.', 'Remove', true).then(function (ok) {
          if (ok) { Store.removeStint(e.id, +b.getAttribute('data-del-stint')); renderEmp(); }
        });
      });
    });
  }

  // The staff app: has the person joined (read and accepted the rule book), what they told about
  // themselves, and sending them the invitation
  var PLAY_URL = 'https://play.google.com/store/apps/details?id=com.prafful.staffkart';
  var joinSeen = {};
  function joinCard(e) {
    var box = $('#ovJoin');
    if (!box || Biz.ctx().role !== 'owner' || e.status === 'exited') return;
    function draw(m) {
      var p = m && m.profile;
      box.innerHTML = '<div class="card"><h2>Staff app</h2>' +
        (!e.email ? '<div class="small muted">' + esc(I18N.t('Add their Gmail (Edit) to invite them to the staff app.')) + '</div>'
          : m === undefined ? '<div class="small muted">' + esc(I18N.t('Checking…')) + '</div>'
          : !m ? kv('Status', I18N.t('Invited, not joined yet')) +
            '<div class="hint">' + esc(I18N.t('They join after reading your rule book for at least 2 minutes and accepting it.')) + '</div>' +
            '<button class="btn secondary sm" id="ovInvite" style="width:auto">' + U.icon('share') + 'Send the invite</button>'
          : kv('Joined', fmtDate(isoOf(m.linkedAt))) + (m.rulesAt ? kv('Accepted the rule book', fmtDate(isoOf(m.rulesAt)) + ', ' + U.fmtTime(m.rulesAt, Biz.tz())) : '') +
            (m.readSecs != null ? kv('Time spent reading it', Math.floor(m.readSecs / 60) + ' min ' + (m.readSecs % 60) + ' sec') : '') +
            (p ? profileRows(p) : '')) +
        '</div>';
      if ($('#ovInvite')) $('#ovInvite').addEventListener('click', function () { sendInvite(e); });
      $all('[data-file]', box).forEach(function (b) { b.addEventListener('click', function () { showFile(m.uid, b.getAttribute('data-file')); }); });
    }
    draw(e.email ? joinSeen[e.id] : null);
    if (!e.email) return;
    Biz.memberOf(e.id).then(function (m) {
      joinSeen[e.id] = m;
      if ($('#ovJoin') === box) draw(m);
    }).catch(function (err) { if ($('#ovJoin') === box && joinSeen[e.id] === undefined) box.innerHTML = ''; console.warn('join', err && err.message); });
  }
  // What a staff member told about themselves, as their employer sees it (what they typed stays as typed)
  function profileRows(p) {
    var own = function (k, v) { return '<div class="list-row"><span class="muted">' + esc(k) + '</span><strong translate="no">' + esc(v) + '</strong></div>'; };
    var file = function (slot, label) { return '<button class="btn ghost sm" data-file="' + slot + '" style="width:auto;margin-top:8px">' + U.icon('file') + label + '</button>'; };
    var a = p.address;
    var rows = (p.fatherName ? own('Father’s name', p.fatherName) : '') + (p.phone ? own('Mobile number', '+91 ' + p.phone) : '') +
      kv('Age', String(p.age)) + (p.gender ? kv('Gender', I18N.t(Staff.genderLabel(p.gender))) : '') +
      (a ? own('Address', a.line + ', ' + a.city + ', ' + I18N.t(a.state) + ' ' + a.pin) : '');
    if (p.fresher) return rows + kv('Experience', I18N.t('Fresher'));
    if (p.fresher == null && !p.jobs && p.years == null) return rows; // not given yet
    if (!p.jobs) return rows + kv('Experience', I18N.t('{n} years', { n: p.years }) + (p.lastWorkplace ? ', ' + p.lastWorkplace : '')) + // the older form
      (p.letter ? file('letter', 'View experience letter') : '');
    return rows + '<div class="list-row"><span class="muted">' + esc(I18N.t('Experience')) + '</span></div>' + p.jobs.map(function (j) {
      return '<div class="job"><div class="row between"><strong translate="no">' + esc(j.shop) + '</strong><span class="small muted">' +
        esc(U.monthLabel(j.from) + ' – ' + U.monthLabel(j.to)) + '</span></div>' +
        '<div class="small muted">' + esc(Owner.categoryLabel(j.sector)) + '</div><div class="small" translate="no">' + esc(j.duties) + '</div>' +
        (j.letter ? file('job' + j.slot, 'View experience letter') : '') + '</div>';
    }).join('') + (p.resume ? file('resume', 'View resume') : '');
  }
  function isoOf(t) { return t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : ''; }
  function sendInvite(e) {
    var biz = (Biz.cache.biz && Biz.cache.biz.name) || 'Your employer';
    var text = biz + ' has added you to StaffKart. Install the app, tap “Continue with Google” with ' + e.email + ', read our rule book and join:\n' + PLAY_URL +
      '\n\n' + biz + ' ने आपको StaffKart पर जोड़ा है। ऐप इंस्टॉल करें, ' + e.email + ' से “Google से जारी रखें” दबाएँ, हमारी नियम-पुस्तिका पढ़ें और जुड़ें:\n' + PLAY_URL;
    var P = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() && Capacitor.Plugins.Share;
    if (P) return P.share({ title: 'StaffKart', text: text }).catch(function () { /* closed */ });
    if (navigator.share) return navigator.share({ title: 'StaffKart', text: text }).catch(function () { /* closed */ });
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard')))
      .then(function () { toast(I18N.t('Invite copied: paste it in WhatsApp')); }, function () { window.prompt(I18N.t('Copy this invite'), text); });
  }
  // The experience letter: a photo is shown; a PDF is saved or shared
  // A staff member's experience letter or resume: a photo opens here, a PDF is saved to the phone
  function showFile(uid, slot) {
    toast(I18N.t('Opening the file…'));
    Biz.fileOf(uid, slot).then(function (f) { openFile(f, slot); }).catch(function (err) { toast(U.errText(err)); });
  }
  // f.data came from someone else's account: only a real picture goes into the page, only a real PDF is saved
  function openFile(f, slot) {
      if (!f) return toast(I18N.t('The file was removed.'));
      if (f.type === 'application/pdf' && /^data:application\/pdf;base64,[A-Za-z0-9+\/=]+$/.test(f.data)) return saveFile(f.data.split(',')[1], String(f.name || slot).replace(/[\\/]|\.pdf$/gi, '') + '.pdf', f.type);
      if (!Biz.picture(f.data)) return toast(I18N.t('This file cannot be opened.'));
      var holder = document.createElement('div');
      holder.className = 'photo-view';
      holder.innerHTML = '<img alt="' + esc(I18N.t(slot === 'resume' ? 'Resume' : 'Experience letter')) + '" src="' + f.data + '" /><div class="small">' + esc(I18N.t('Tap to close')) + '</div>';
      holder.addEventListener('click', function () { holder.remove(); });
      document.body.appendChild(holder);
  }
  // Phone: hands a file to Android's or the iPhone's share screen. Closing that screen is not a failure
  function shareFile(file, share, failed) {
    var P = Capacitor.Plugins;
    return P.Filesystem.writeFile(Object.assign({ directory: 'CACHE' }, file))
      .then(function () { return P.Filesystem.getUri({ path: file.path, directory: 'CACHE' }); })
      .then(function (res) { return P.Share.share(Object.assign({ url: res.uri }, share)); })
      .catch(function (e) { if (/cancel/i.test((e && e.message) || '')) return; console.error(e); toast(failed); });
  }
  function saveFile(base64, filename, mime) {
    var isNative = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform();
    if (isNative && Capacitor.Plugins && Capacitor.Plugins.Filesystem) {
      return shareFile({ path: filename, data: base64 }, { title: filename }, 'Could not open the file');
    }
    var a = document.createElement('a');
    a.href = 'data:' + mime + ';base64,' + base64; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // Letters the owner prints and signs. An experience letter once someone leaves; a joining letter while they work here
  var LETTERS = { join: 'Joining letter', salary: 'Salary certificate', exp: 'Experience letter' };
  function lettersFor(e) {
    return ['join', 'salary', 'exp'].filter(function (k) { return k === 'join' ? e.status !== 'exited' : k === 'exp' ? !!e.lastWorkingDay : e.joiningDate <= Biz.today(); });
  }
  function lettersCard(e) {
    return '<div class="card" id="ovLetters"><h2>Letters</h2><div class="small muted">A PDF with your shop’s name, ready to print and sign.</div>' +
      lettersFor(e).map(function (k) { return '<button class="btn ghost" data-letter="' + k + '" style="margin-top:10px">' + U.icon('file') + LETTERS[k] + '</button>'; }).join('') + '</div>';
  }
  // Asks for what the record does not have; the job title is kept for the next letter
  function letterModal(e, kind) {
    var pay = letterPay(e);
    if (!e.joiningDate || (kind !== 'exp' && !(pay.fixed > 0))) return toast('Add the joining date and salary first');
    openModal(LETTERS[kind], '<p class="small" style="margin-top:0">' + (kind === 'join' ? 'It uses the joining date, salary, hours and weekly off saved in StaffKart.' : kind === 'salary' ? 'It uses the salary saved in StaffKart. Cuts and advances are not in it.' : 'It says from when until when they worked here. Why they left is not in it.') + '</p>' +
      field('Job title', '<input id="ltTitle" maxlength="60" placeholder="e.g. Salesperson" value="' + esc(e.jobTitle || '') + '" />') +
      field('Who signs it', '<input id="ltBy" maxlength="80" value="' + esc((Biz.cache.biz || {}).ownerName || '') + '" />') +
      '<div class="hint">The letter is in English, with room for your signature and stamp.</div>' +
      '<div class="err" id="ltErr" role="alert"></div><div class="btn-row"><button class="btn ghost" id="ltNo">Cancel</button><button class="btn" id="ltMake">Make PDF</button></div>', function () {
      $('#ltNo').addEventListener('click', closeModal);
      $('#ltMake').addEventListener('click', function () {
        var title = $('#ltTitle').value.trim(), by = $('#ltBy').value.trim();
        if (!title || !by) { $('#ltErr').textContent = title ? 'Write who signs the letter.' : 'Write their job title.'; return; }
        if (title !== e.jobTitle) Store.upsertEmployee({ id: e.id, jobTitle: title });
        closeModal();
        letterPDF(Store.getEmployee(e.id), kind, by);
      });
    });
  }
  // The salary in effect today, on the joining date if that is still ahead, or on the last working day of someone who left
  function letterPay(e) { var t = Biz.today(); return Store.payParts(e, e.status === 'exited' && e.lastWorkingDay ? e.lastWorkingDay : e.joiningDate > t ? e.joiningDate : t); }

  // Employment history: shown once someone has left and been taken back on
  function employmentCard(e) {
    var periods = Store.periodsOfEmployment(e);
    if (periods.length < 2) return '';
    return '<div class="card"><h2>Employment history</h2>' + periods.slice().reverse().map(function (p) {
      var when = (p.joinedAt ? fmtDate(p.joinedAt) : '?') + ' – ' + (p.endedAt ? fmtDate(p.endedAt) : 'now');
      return '<div class="list-row"><div><strong>' + esc(when) + '</strong><div class="small muted">' + (p.latest ? (p.current ? 'Current' : 'Latest') : 'Earlier period') + '</div></div>' +
        (p.latest ? '' : '<button class="icon-btn sm" data-del-stint="' + p.index + '" aria-label="Remove this period">' + U.icon('trash') + '</button>') + '</div>';
    }).join('') + '</div>';
  }

  function salaryCard(e) {
    var hist = Store.ensureSalaryHistory(e).slice().sort(function (a, b) { return b.effectiveFrom.localeCompare(a.effectiveFrom); });
    var rows = hist.map(function (h, i) {
      var change = (h.prevSalary != null && h.prevSalary !== h.salary)
        ? ' <span class="small" style="color:' + (h.salary >= h.prevSalary ? 'var(--green)' : 'var(--red)') + '">(' + (h.salary >= h.prevSalary ? '+' : '−') + money(Math.abs(h.salary - h.prevSalary)) + ')</span>' : '';
      var del = hist.length > 1 ? '<button class="icon-btn sm" data-del-rev="' + esc(h.id) + '" aria-label="Delete this revision">' + U.icon('trash') + '</button>' : '';
      return '<div class="list-row"><div><strong>' + money(h.salary) + '</strong>' + change +
        '<div class="small muted">from ' + fmtDate(h.effectiveFrom) + (h.note ? ' · ' + esc(h.note) : '') + '</div></div>' + del + '</div>';
    }).join('');
    return '<div class="card"><div class="row between"><h2 style="margin:0">Salary</h2>' +
      '<button class="btn sm secondary" data-act="revise" style="width:auto">Revise salary</button></div>' +
      '<div style="margin-top:10px">' + rows + '</div></div>';
  }

  function nextMonthFirst() {
    var d = new Date(); var y = d.getFullYear(), m = d.getMonth() + 1; if (m > 11) { m = 0; y++; }
    return y + '-' + String(m + 1).padStart(2, '0') + '-01';
  }

  function reviseSalaryModal(emp, after) {
    Store.ensureSalaryHistory(emp);
    var cur = emp.monthlySalary;
    openModal('Revise salary', '' +
      '<div class="list-row"><span class="muted">Current salary</span><strong>' + money(cur) + '</strong></div>' +
      field('Type', '<select id="rvMode"><option value="set">Set new amount</option><option value="change">Change by (+ / −)</option></select>') +
      field('Amount (₹)', '<input id="rvVal" type="number" step="1" placeholder="new total, e.g. 7000" />') +
      field('Effective from', '<input id="rvDate" type="date" value="' + nextMonthFirst() + '" />') +
      field('Reason (optional)', '<input id="rvNote" placeholder="e.g. annual raise" />') +
      '<div class="hint" id="rvPrev" style="min-height:18px"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="rvCancel">Cancel</button><button class="btn" id="rvSave">Save revision</button></div>',
      function () {
        function newSalary() { var v = parseFloat($('#rvVal').value) || 0; return $('#rvMode').value === 'change' ? cur + v : v; }
        function prev() {
          var ns = newSalary(), diff = ns - cur;
          $('#rvPrev').innerHTML = ns > 0 ? (money(cur) + ' → <strong>' + money(ns) + '</strong> (' + (diff >= 0 ? '+' : '−') + money(Math.abs(diff)) + ')') : 'Enter an amount';
        }
        $('#rvMode').addEventListener('change', function () {
          $('#rvVal').placeholder = this.value === 'change' ? 'change, e.g. 1000 or -500' : 'new total, e.g. 7000'; prev();
        });
        $('#rvVal').addEventListener('input', prev);
        prev();
        $('#rvCancel').addEventListener('click', closeModal);
        $('#rvSave').addEventListener('click', function () {
          var ns = newSalary();
          if (!(ns > 0)) return toast('Enter a valid amount');
          Store.reviseSalary(emp.id, ns, $('#rvDate').value || todayISO(), $('#rvNote').value.trim());
          closeModal(); toast('Salary revised'); if (after) after();
        });
      });
  }
  function kpi(k, v) { return '<div class="box"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div></div>'; }
  function kv(k, v) { return '<div class="list-row"><span class="muted">' + esc(k) + '</span><strong>' + esc(v) + '</strong></div>'; }

  // ----- Calculator (also handles first-month & exit proration) -----
  function renderCalc(e, body, opts) {
    opts = opts || {};
    if (Biz.locked() && !Billing.shown()) { body.innerHTML = Owner.PAUSED; wireLegalLinks(body); return; }
    if (Biz.locked()) {
      body.innerHTML = '<div class="card warn" id="calcLock"><strong>You need a plan</strong> <span>Your free trial or plan has ended. Choose a plan to work out salaries. Saved months are still in Payslips.</span></div><button class="btn" id="calcPlans">See plans</button>';
      $('#calcPlans').addEventListener('click', function () { go('plan'); });
      return;
    }
    var editing = state.editingMonthId ? (e.months || []).filter(function (m) { return m.id === state.editingMonthId; })[0] : null;
    var m = editing || {};
    var defPay = opts.payDate || m.payDate || state.calcPayDate || defaultPayDate(e);
    var defSalary = editing ? m.monthlySalary : Store.effectiveSalary(e, Salary.derivePeriod(defPay).periodEnd);
    // Variable pay: a saved month keeps the amount it was calculated with; a new month takes the
    // employee's current amount. Once a month's variable is paid out its target is fixed.
    var vParts = Store.payParts(e);
    var varMonthly = editing ? (+editing.variablePay || 0) : vParts.variable;
    var varLocked = !!(editing && editing.variablePaidOut && editing.variablePaidIn !== editing.id);
    var lastVarExit = null;
    body.innerHTML =
      '<div class="card">' +
      field('Salary for month', '<input id="cMonth" type="month" value="' + esc(salaryMonthForPayDate(defPay)) + '" />') +
      field('Pay date (auto — edit if needed)', '<input id="cPay" type="date" value="' + esc(defPay) + '" />') +
      '<div class="hint" id="cPeriod"></div>' +
      '<div id="cDup"></div>' +
      field('Monthly salary this month (₹)', '<input id="cSalary" type="number" min="0" step="1" value="' + esc(defSalary) + '" />') +
      '<label class="field"><span>Days worked this period (auto)</span><input id="cWorked" type="number" min="0" max="31" step="0.5" /></label>' +
      '<div class="hint" id="cLeaveNote" style="margin-bottom:8px"></div>' +
      '<div class="grid2">' +
      field('Informed leaves (full days)', '<input id="cInfF" type="number" min="0" step="1" value="' + (m.informedFull || 0) + '" />') +
      field('Informed (half days)', '<input id="cInfH" type="number" min="0" step="1" value="' + (m.informedHalf || 0) + '" />') +
      '</div>' +
      '<div class="grid2">' +
      field('Uninformed leaves (full days)', '<input id="cUnF" type="number" min="0" step="1" value="' + (m.uninformedFull || 0) + '" />') +
      field('Uninformed (half days)', '<input id="cUnH" type="number" min="0" step="1" value="' + (m.uninformedHalf || 0) + '" />') +
      '</div>' +
      '<div class="grid2" id="cAway"' + (m.awayFull || m.awayHalf || Object.keys(Biz.cache.ownerAway).length ? '' : ' hidden') + '>' +
      field('Leave while you were away (full days)', '<input id="cAwF" type="number" min="0" step="1" value="' + (m.awayFull || 0) + '" />') +
      field('While you were away (half days)', '<input id="cAwH" type="number" min="0" step="1" value="' + (m.awayHalf || 0) + '" />') +
      '</div>' +
      '<label class="row" style="gap:8px"><input type="checkbox" id="cBonus" style="width:auto"' + (m.applyBonus === false ? '' : ' checked') + ' /> <span class="small">Apply unused-leave reward (uncheck for partial months)</span></label>' +
      '<label class="field" style="margin-top:10px"><span>Payment status</span><select id="cPaid">' +
      PAID_STATES.map(function (s) { return '<option' + (normPaid(m.paidStatus) === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
      '</select></label>' +
      '</div>' +
      '<div id="cTargetWrap"></div>' +
      '<div class="card" id="cAdvCard"><span class="card-title">' + U.icon('handCoins') + 'Advance</span>' +
      '<div class="kpi tight" id="cAdvInfo" style="margin-bottom:12px"></div>' +
      field('Cut from this salary (₹)', '<input id="cAdj" type="number" min="0" step="1" value="' + (m.advanceAdjust || 0) + '" />') +
      '<div class="seg" id="cAdjSeg" style="margin-bottom:12px"><button type="button" data-adj="none">None</button><button type="button" data-adj="half">Half</button><button type="button" id="cPayFull" data-adj="all">All dues</button></div>' +
      '<button class="btn secondary sm" id="cAddAdv" style="width:auto">' + U.icon('plus') + 'Give a new advance</button>' +
      '</div>' +
      '<div id="cExitWrap"></div>' +
      '<div class="card"><h2>Breakdown</h2><div id="breakdown"></div></div>' +
      '<button class="btn" id="cSave">' + (editing ? 'Update this month' : 'Save this month') + '</button>';

    // exit settlement when their last working day (set ahead or already passed) is in this period
    function refreshExit() {
      var isExit = exitInPeriod();
      $('#cExitWrap').innerHTML = isExit ?
        ('<div class="card"><h2>Exit settlement (Section 10)</h2>' +
          '<label class="row" style="gap:8px"><input type="checkbox" id="cNotice" style="width:auto"' + (e.noticeProper ? ' checked' : '') + ' /> <span class="small">Proper 1-month notice + smooth handover given</span></label>' +
          '<div class="hint">If unchecked, pending salary is withheld per the exit policy.</div><div id="cVarExit"></div></div>') : '';
      return isExit;
    }

    // ---- Monthly target (only for staff with variable pay) ----
    function renderTarget() {
      var box = $('#cTargetWrap');
      if (!(varMonthly > 0)) { box.innerHTML = ''; return; }
      var saved = editing && editing.targetPct != null ? +editing.targetPct : 100;
      box.innerHTML = '<div class="card"><div class="row between"><h2 style="margin:0">Monthly target</h2><strong id="cTargetVal" style="font-size:18px">' + saved + '%</strong></div>' +
        '<input id="cTarget" type="range" min="0" max="100" step="5" value="' + saved + '" aria-label="Target achieved, percent"' + (varLocked ? ' disabled' : '') +
        ' style="width:100%;margin:12px 0 4px;accent-color:var(--blue)" />' +
        '<div class="row between small muted"><span>0%</span><span>50%</span><span>100%</span></div>' +
        '<div class="hint" id="cTargetNote" style="margin-bottom:0"></div></div>';
      $('#cTarget').addEventListener('input', function () { targetNote(); recalc(); });
      targetNote();
    }
    function targetPct() { var t = $('#cTarget'); return t ? +t.value : null; }
    function targetEarned() { return varMonthly > 0 && $('#cTarget') ? Salary.variableEarned(varMonthly, targetPct()) : 0; }
    function exitInPeriod() { return isFinalPay(e, $('#cPay').value); }
    function targetNote() {
      if (!$('#cTarget')) return;
      var pct = targetPct(), earned = targetEarned();
      $('#cTargetVal').textContent = pct + '%';
      $('#cTargetNote').innerHTML = varLocked
        ? 'The variable for this month was paid out on ' + esc(fmtDate(String(editing.variablePaidAt || '').slice(0, 10))) + ', so its target can no longer be changed.'
        : !(earned > 0) ? 'Target missed: <strong>no variable earned</strong> this month.'
        : exitInPeriod() ? 'Earns <strong>' + money(earned) + '</strong> of the ' + money(varMonthly) + ' variable. As this is the final month, it is settled with the final salary below.'
        : 'Earns <strong>' + money(earned) + '</strong> of the ' + money(varMonthly) + ' variable. It is <strong>not paid with this salary</strong>: it is set aside and paid ' +
          CYCLE_LABEL[vParts.cycle].toLowerCase() + ', once a full year has been served.';
    }
    // In the final month, variable pay earned and not yet paid is released with the salary if a
    // full year was served and proper notice and handover were given; otherwise it is forfeited.
    function exitVariable(isExit, proper) {
      if (!isExit || !Store.hasVariableHistory(e)) return null;
      var led = Store.variableLedger(e, { asOf: e.lastWorkingDay, skipMonthId: editing ? editing.id : null, unpaidIn: editing ? editing.id : null });
      var mine = varLocked ? 0 : targetEarned();
      var owed = Salary.round2(led.outstanding + mine);
      if (!(owed > 0)) return null;
      var el = Salary.variableEligibility({ joiningDate: e.joiningDate, exited: true, lastWorkingDay: e.lastWorkingDay, asOf: e.lastWorkingDay, noticeProper: proper });
      return {
        payout: el.eligible ? owed : 0, forfeited: el.eligible ? 0 : owed, reasons: el.reasons,
        monthIds: led.rows.filter(function (r) { return !r.paidOut && r.earned > 0; }).map(function (r) { return r.monthId; }),
        includesThisMonth: mine > 0
      };
    }

    function syncPeriodAndWorked(forceWorked) {
      var pay = $('#cPay').value;
      var period = Salary.derivePeriod(pay);
      $('#cPeriod').innerHTML = 'Attendance period: <strong>' + fmtDate(period.periodStart) + ' → ' + fmtDate(period.periodEnd) +
        '</strong> · pay 10 days later on ' + fmtDate(pay);
      var wd = Salary.workedDaysFor({
        periodStart: period.periodStart, periodEnd: period.periodEnd,
        joiningDate: e.joiningDate,
        lastWorkingDay: e.lastWorkingDay || null
      });
      if (forceWorked || $('#cWorked').value === '') {
        $('#cWorked').value = (m.workedDays != null && editing) ? m.workedDays : wd.workedDays;
        if (!editing) {
          $('#cBonus').checked = !wd.partial;
          $('#cSalary').value = Store.effectiveSalary(e, period.periodEnd);
          autoFillLeaves(period);
        }
      }
      if (wd.partial) $('#cPeriod').innerHTML += ' · <strong>' + esc(wd.reason) + ': ' + wd.workedDays + ' days</strong>';
      refreshExit();
      refreshDuplicate();
    }

    // Leave counts for the pay period: app attendance + leave applications + the Leaves log
    // (or the Leaves log alone for staff not on the app). Always editable before saving.
    var autoToken = 0;
    // Save waits while app attendance is being counted, so a month is never saved without it. When
    // the count fails (no internet) or is slow, Save stays off until it is counted (Try again) or the
    // owner types the leave counts; the total is not shown meanwhile, as it would be wrong. A month
    // already saved for the same pay date blocks Save too (refreshDuplicate).
    var undecided = 0; // days without a check-out that the owner has not decided
    var counting = false, unread = false, dupBlocked = false, countTimer = null, COUNT_WAIT_MS = 15000, lastPeriod = null;
    function updateSave() {
      var s = $('#cSave'); if (!s) return;
      var blocked = counting || unread || dupBlocked;
      s.disabled = blocked; s.style.opacity = blocked ? '0.5' : '';
      s.textContent = counting ? 'Counting attendance…' : unread ? 'Waiting for app attendance' : (editing ? 'Update this month' : 'Save this month');
    }
    function setCounts(c) {
      $('#cInfF').value = c.informedFull; $('#cInfH').value = c.informedHalf;
      $('#cUnF').value = c.uninformedFull; $('#cUnH').value = c.uninformedHalf;
      $('#cAwF').value = c.awayFull || 0; $('#cAwH').value = c.awayHalf || 0;
      if (c.awayFull || c.awayHalf) $('#cAway').hidden = false;
    }
    function autoFillLeaves(period) {
      var my = ++autoToken;
      lastPeriod = period;
      clearTimeout(countTimer); counting = false; unread = false; undecided = 0;
      var lc = Store.leaveCounts(e, period.periodStart, period.periodEnd);
      setCounts(lc);
      var total = lc.informedFull + lc.informedHalf + lc.uninformedFull + lc.uninformedHalf;
      var logNote = total
        ? total + ' leave' + (total === 1 ? '' : 's') + ' pulled from the Leaves log for this period (edit below if needed).'
        : 'No leaves logged in this period. Add them in the Leaves tab, or type counts below.';
      $('#cLeaveNote').textContent = logNote;
      if (!Biz.hasAppData(e)) { updateSave(); return; }
      $('#cLeaveNote').textContent = 'Counting app attendance and leave applications…';
      counting = true; updateSave();
      countTimer = setTimeout(function () {
        if (my !== autoToken || !$('#cLeaveNote') || !counting) return;
        $('#cLeaveNote').textContent = 'Still counting app attendance (slow connection). Wait a moment, or type the leave counts below to save with them.';
      }, COUNT_WAIT_MS);
      Biz.evaluate(e, Biz.cache.staff[e.id], period.periodStart, period.periodEnd).then(function (res) {
        if (my !== autoToken || !$('#cLeaveNote') || editing) return;
        clearTimeout(countTimer); counting = false; updateSave();
        setCounts(res.counts);
        var st = res.stats, bits = []; undecided = st.decide;
        bits.push(fmtN(res.informedDays) + ' informed, ' + fmtN(res.uninformedDays) + ' uninformed leave');
        if (res.awayDays) bits.push(fmtN(res.awayDays) + ' leave while you were away');
        if (st.late) bits.push(st.late + ' late arrival' + (st.late === 1 ? '' : 's'));
        if (st.lateHalf) bits.push(st.lateHalf + ' half day' + (st.lateHalf === 1 ? '' : 's') + ' for coming late');
        if (st.earlyExit) bits.push(st.earlyExit + ' early exit' + (st.earlyExit === 1 ? '' : 's'));
        if (st.missingOut) bits.push(st.missingOut + ' missing check-out' + (st.missingOut === 1 ? '' : 's'));
        var notYet = (st.pending || 0) + (st.upcoming || 0);
        $('#cLeaveNote').innerHTML = '<span>Counted automatically from app attendance, leave applications and your Leaves log:</span> ' + bits.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(' · ') + '.' +
          (notYet ? ' <strong>' + notYet + ' day' + (notYet === 1 ? ' is' : 's are') + ' still to come in this period and not counted yet.</strong>' : '') +
          (st.waiting ? ' <strong>' + st.waiting + ' day' + (st.waiting === 1 ? ' has a photo' : 's have photos') + ' waiting for your answer: answer first, or they may count as absent.</strong>' : '') +
          (st.decide ? ' <strong>' + noOutText(st.decide) + '</strong>' : '') + ' <span>' + (Rules.lateRuleOn(Biz.settings(), period.periodEnd) ? 'Half days for coming late are counted as informed leave.' : 'Coming late does not cut pay.') + '</span> <span>You can change any day in Days → Calendar.</span>';
        recalc();
      }).catch(function (err) {
        if (my !== autoToken || !$('#cLeaveNote')) return;
        clearTimeout(countTimer); counting = false; unread = true; updateSave();
        $('#cLeaveNote').innerHTML = 'Could not read app attendance (' + esc(U.errText(err)) + '). Save is off until it is counted: ' +
          '<button type="button" class="link" id="cRetry" style="background:none;border:0;padding:0;font:inherit">Try again</button> when the phone is online, or type the leave counts below to save with them.';
        $('#cRetry').addEventListener('click', function () { autoFillLeaves(lastPeriod); recalc(); });
        recalc();
      });
    }
    function fmtN(n) { return String(Math.round(n * 2) / 2); }

    // Block calculating the same month twice: if a saved month already covers this pay date,
    // show a banner and disable Save (offer Edit / Delete instead).
    function refreshDuplicate() {
      var pay = $('#cPay').value;
      var dup = (e.months || []).filter(function (mm) { return mm.payDate === pay && (!editing || mm.id !== editing.id); })[0];
      var box = $('#cDup'); if (!box) return;
      if (dup) {
        box.innerHTML = '<div class="dup-banner">' + U.icon('alert') + ' Salary for <strong>' + monthLabel(salaryMonthForPayDate(pay)) +
          '</strong> is already calculated (net ' + money(dup.withheld ? 0 : dup.netPay) + ').' +
          '<div class="btn-row" style="margin-top:8px"><button class="btn sm" id="cDupEdit">Edit it</button>' +
          '<button class="btn ghost sm" id="cDupDel">Delete &amp; recalc</button></div></div>';
        dupBlocked = true; updateSave();
        $('#cDupEdit').addEventListener('click', function () { state.editingMonthId = dup.id; openTab('calculate'); });
        $('#cDupDel').addEventListener('click', function () {
          if (confirm(I18N.t('Delete the saved salary for {m} and calculate again?', { m: monthLabel(salaryMonthForPayDate(pay)) }))) {
            Store.deleteMonth(e.id, dup.id); Biz.removePayslip(e.id, dup.payDate); refreshDuplicate();
          }
        });
      } else {
        box.innerHTML = '';
        dupBlocked = false; updateSave();
      }
    }

    function curBF() {
      var out = Store.advanceOutstanding(e);
      return out + (editing ? (+editing.advanceAdjust || 0) : 0); // add back own adjust to show "before this month"
    }
    // Owed before this salary, the cut, and what carries forward; the quick choice that matches is lit
    function refreshAdvInfo(res) {
      var owed = Math.max(0, curBF()), cut = res ? res.advance.adjustedThisMonth : Math.min(owed, Math.max(0, num('#cAdj')));
      var left = res ? res.advance.carryForward : owed - cut;
      $('#cAdvInfo').innerHTML = kpi('Owed', money(owed)) + kpi('Cut now', money(cut)) + kpi('Left after', money(left));
      $all('[data-adj]', $('#cAdjSeg')).forEach(function (b) {
        var k = b.getAttribute('data-adj');
        b.classList.toggle('active', owed > 0 && (k === 'none' ? cut === 0 : k === 'all' ? cut === owed : cut === Math.round(owed / 2) && cut !== owed));
        b.disabled = !owed;
      });
    }

    function recalc() {
      var infDays = num('#cInfF') + num('#cInfH') * 0.5;
      var unDays = num('#cUnF') + num('#cUnH') * 0.5;
      var adj = num('#cAdj');
      var isExit = exitInPeriod();
      var proper = isExit ? ($('#cNotice') ? $('#cNotice').checked : !!e.noticeProper) : true;
      lastVarExit = exitVariable(isExit, proper);
      var res = Salary.calculate({
        monthlySalary: num('#cSalary') || e.monthlySalary,
        workedDays: num('#cWorked'),
        informedDays: infDays,
        uninformedDays: unDays,
        awayDays: num('#cAwF') + num('#cAwH') * 0.5,
        applyBonus: $('#cBonus').checked,
        advanceBroughtForward: curBF(),
        advanceTakenThisMonth: 0,
        advanceAdjustThisMonth: adj,
        isExit: isExit,
        noticeProper: proper,
        variablePayout: lastVarExit ? lastVarExit.payout : 0,
        variablePayoutDetail: 'Earned against monthly targets and not paid yet, settled with the final salary',
        policy: Store.getPolicy()
      });
      $('#breakdown').innerHTML = counting || unread
        ? '<div class="empty small" id="cWait">The total is worked out once app attendance is counted.</div>' : renderBreakdown(res);
      var vx = $('#cVarExit');
      if (vx) vx.innerHTML = !lastVarExit ? ''
        : lastVarExit.payout > 0 ? '<div class="hint green">' + money(lastVarExit.payout) + ' of variable pay earned and not yet paid is added to this final salary.</div>'
        : '<div class="hint amber">' + money(lastVarExit.forfeited) + ' of variable pay earned is not payable: ' + esc(lastVarExit.reasons.join('; ')) + '.</div>';
      refreshAdvInfo(res);
      return res;
    }
    function num(sel) { var v = parseFloat($(sel).value); return isFinite(v) ? v : 0; }

    // initial paint
    renderTarget();
    syncPeriodAndWorked(true);
    refreshAdvInfo();
    recalc();

    // wiring
    $('#cMonth').addEventListener('change', function () {
      if (isMonth(this.value)) { $('#cPay').value = payDateForSalaryMonth(this.value, e.payableDay); syncPeriodAndWorked(true); targetNote(); recalc(); }
    });
    $('#cPay').addEventListener('change', function () {
      if (!this.value) this.value = defPay; // cleared: there is no salary without a pay date
      if ($('#cMonth')) $('#cMonth').value = salaryMonthForPayDate(this.value); // keep month in sync
      syncPeriodAndWorked(true); targetNote(); recalc();
    });
    ['#cSalary', '#cWorked', '#cInfF', '#cInfH', '#cUnF', '#cUnH', '#cAwF', '#cAwH', '#cAdj'].forEach(function (s) {
      $(s).addEventListener('input', recalc);
    });
    // Leave counts typed by the owner while app attendance is not counted: theirs to decide, so
    // Save no longer waits (and a late count does not overwrite them)
    ['#cInfF', '#cInfH', '#cUnF', '#cUnH', '#cAwF', '#cAwH'].forEach(function (s) {
      $(s).addEventListener('input', function () {
        if (!counting && !unread) return;
        ++autoToken; clearTimeout(countTimer); counting = false; unread = false; updateSave();
        $('#cLeaveNote').textContent = 'Using the leave counts you typed (app attendance was not counted).';
        recalc();
      });
    });
    $('#cBonus').addEventListener('change', recalc);
    body.addEventListener('change', function (ev) { if (ev.target && ev.target.id === 'cNotice') recalc(); });
    $all('[data-adj]', $('#cAdjSeg')).forEach(function (b) {
      b.addEventListener('click', function () {
        var owed = Math.max(0, curBF()), k = b.getAttribute('data-adj');
        $('#cAdj').value = k === 'all' ? owed : k === 'half' ? Math.round(owed / 2) : 0;
        recalc();
      });
    });
    $('#cAddAdv').addEventListener('click', function () { advanceModal(e, function () { recalc(); }); });

    $('#cSave').addEventListener('click', function () {
      if (undecided) return askNoOut(undecided, function () { undecided = 0; $('#cSave').click(); });
      var res = recalc();
      var pay = $('#cPay').value;
      var period = Salary.derivePeriod(pay);
      var snapId = editing ? editing.id : Store.uid();
      var snap = {
        id: snapId,
        payDate: pay, periodStart: period.periodStart, periodEnd: period.periodEnd,
        monthlySalary: num('#cSalary') || e.monthlySalary,
        workedDays: num('#cWorked'),
        informedFull: num('#cInfF'), informedHalf: num('#cInfH'),
        uninformedFull: num('#cUnF'), uninformedHalf: num('#cUnH'),
        awayFull: num('#cAwF'), awayHalf: num('#cAwH'), awayCut: res.awayCut,
        applyBonus: $('#cBonus').checked,
        advanceAdjust: res.advance.adjustedThisMonth,
        isExit: res.withheld || exitInPeriod(),
        noticeProper: $('#cNotice') ? $('#cNotice').checked : !!e.noticeProper,
        paidStatus: $('#cPaid').value,
        netPay: res.netPay, netReleased: res.netReleased, grossEarned: res.grossEarned,
        unusedBonus: res.unusedBonus, informedExtraCut: res.informedExtraCut, uninformedPenalty: res.uninformedPenalty,
        totalDeductions: res.totalDeductions, withheld: res.withheld,
        carryForward: res.advance.carryForward,
        variablePayout: res.variablePayout || 0
      };
      if (varMonthly > 0) {
        snap.variablePay = varMonthly;
        snap.payoutCycle = vParts.cycle;
        if (!varLocked) { snap.targetPct = targetPct(); snap.variableEarned = targetEarned(); }
      }
      // A final settlement decides afresh which months' variable pay it releases
      Store.unmarkVariablePaidIn(e.id, snapId);
      if (editing && editing.payDate !== pay) Biz.removePayslip(e.id, editing.payDate); // staff see it under its new date
      Store.saveMonth(e.id, snap);
      if (lastVarExit && lastVarExit.payout > 0) {
        Store.markVariablePaid(e.id, lastVarExit.monthIds.concat(lastVarExit.includesThisMonth ? [snapId] : []), snapId);
      }
      // persist notice flag on employee if exit
      if ($('#cNotice')) { var emp = Store.getEmployee(e.id); emp.noticeProper = $('#cNotice').checked; Store.save(); }
      toast(editing ? 'Month updated' : 'Saved to history');
      state.editingMonthId = null;
      openTab('history');
    });
  }
  function defaultPayDate(e) {
    var d = new Date(); var day = Math.min(e.payableDay || 10, 28);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  }
  // "Salary for month" (YYYY-MM) <-> pay date. Work month = month of the period end;
  // pay date = payable day of the following month.
  function salaryMonthForPayDate(payDate) { return Salary.derivePeriod(payDate).periodEnd.slice(0, 7); }
  function payDateForSalaryMonth(ym, payableDay) {
    var p = ym.split('-'); var y = +p[0], m = +p[1];
    var ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    return ny + '-' + String(nm).padStart(2, '0') + '-' + String(Math.min(payableDay || 10, 28)).padStart(2, '0');
  }
  // The salary on this pay date is the final settlement (last working day set ahead or passed)
  function isFinalPay(e, payDate) { return Salary.isFinalPay(e.lastWorkingDay, payDate); }
  function monthLabel(ym) { return U.monthLabel(ym); }
  // PDFs use the PDF's own font, which has no Hindi letters: their dates stay in English
  var MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function pdfMonth(ym) { var p = String(ym).split('-'); return MON_EN[+p[1] - 1] + ' ' + p[0]; }
  function pdfDate(iso) { if (!iso) return '—'; var p = String(iso).split('-'); return (+p[2]) + ' ' + MON_EN[+p[1] - 1] + ' ' + p[0]; }

  function renderBreakdown(res) {
    var rows = res.lineItems.map(function (li) {
      return '<div class="line"><div><div class="lbl">' + esc(li.label) + '</div>' +
        (li.detail ? '<div class="det">' + esc(li.detail) + '</div>' : '') + '</div>' +
        '<div class="amt ' + (li.sign === '+' ? 'earn' : 'deduct') + '">' + (li.sign === '+' ? '+ ' : '− ') + money(li.amount) + '</div></div>';
    }).join('');
    var box = '<div class="net-box' + (res.withheld ? ' withheld' : '') + '">' +
      '<div><div class="small">' + (res.withheld ? 'Withheld — no notice / handover' : 'Net payable') + '</div>' +
      (res.advance.carryForward > 0 ? '<div class="small">Advance carry-forward: ' + money(res.advance.carryForward) + '</div>' : '') +
      '</div><div class="big">' + money(res.withheld ? 0 : res.netPay) + '</div></div>';
    return rows + box;
  }

  // ----- Advances -----
  // What is still to recover, what was given and recovered, and one history: advances given and the
  // amounts cut from saved salaries, newest first. Requests sent from the staff app come first.
  function renderAdvances(e, body) {
    var out = Store.advanceOutstanding(e);
    var given = (e.advances || []).reduce(function (s, a) { return s + (+a.amount || 0); }, 0);
    var adjusted = (e.months || []).reduce(function (s, mm) { return s + (+mm.advanceAdjust || 0); }, 0);
    var pct = given > 0 ? Math.min(100, Math.round(adjusted / given * 100)) : 0;
    var items = (e.advances || []).map(function (a) { return { date: a.date || '', given: true, amount: +a.amount || 0, note: a.note || 'Advance given', id: a.id }; })
      .concat((e.months || []).filter(function (mm) { return +mm.advanceAdjust > 0; }).map(function (mm) {
        return { date: mm.payDate || '', given: false, amount: +mm.advanceAdjust, note: 'Cut from ' + monthLabel(salaryMonthForPayDate(mm.payDate)) + ' salary' };
      }))
      .sort(function (a, b) { return b.date.localeCompare(a.date) || (a.given ? 1 : -1); });
    var rows = items.length ? items.map(function (it) {
      return '<div class="list-row"><div style="min-width:0"><div>' + esc(it.note) + '</div><div class="small muted">' + esc(fmtDate(it.date)) + '</div></div>' +
        '<div class="row" style="gap:6px;flex-shrink:0"><span class="amt ' + (it.given ? 'deduct' : 'earn') + '">' + (it.given ? '+ ' : '− ') + money(it.amount) + '</span>' +
        (it.given ? '<button class="icon-btn sm" data-del-adv="' + esc(it.id) + '" aria-label="Delete advance">' + U.icon('trash') + '</button>' : '') + '</div></div>';
    }).join('') : '<div class="empty small">No advances given.</div>';
    body.innerHTML = '<div class="card hero" id="aSummary"><div class="small">Still to recover</div><div class="big-num" id="aOwed">' + money(out) + '</div>' +
      '<div class="meter" style="margin-top:12px"><span style="width:' + pct + '%"></span></div>' +
      '<div class="row between small" style="margin-top:8px"><span>Given ' + money(given) + '</span><span>Recovered ' + money(adjusted) + '</span></div></div>' +
      '<button class="btn" id="aAdd">' + U.icon('plus') + 'Give an advance</button>' +
      '<div style="height:12px"></div>' +
      '<div class="card"><h2>History</h2>' + rows + '</div>' +
      '<div class="hint">Cut advances from a salary in the <strong>Salary</strong> tab; what is left carries forward. In the app, staff can ask for up to ' + Store.getPolicy().advancePct + '% of their salary, less what they owe (' + money(Directory.advanceCap(e)) + ' now).</div>';
    $('#aAdd').addEventListener('click', function () { advanceModal(e, function () { renderEmp(); }); });
    $all('[data-del-adv]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-del-adv'), a = e.advances.filter(function (x) { return x.id === id; })[0];
        // Cut from a saved salary already: without it the books would say the shop owes them that money
        if (a && Store.advanceOutstanding(e) < +a.amount) return toast('This advance is already cut from a saved salary. Delete that salary first.');
        if (confirm(I18N.t('Delete this advance entry?'))) { Store.deleteAdvance(e.id, b.getAttribute('data-del-adv')); renderEmp(); }
      });
    });
  }
  // e: whose advance, or null to choose (from the + button)
  function advanceModal(e, after) {
    var who = Store.listEmployees().filter(function (x) { return x.status !== 'exited'; });
    openModal('Give an advance', (e ? '' : field('Who is it for?', '<select id="mWho" translate="no">' + who.map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + '</option>'; }).join('') + '</select>')) +
      '<div class="seg" role="radiogroup" id="mForm"><button type="button" role="radio" aria-checked="true" class="active" data-form="cash">Cash</button><button type="button" role="radio" aria-checked="false" data-form="product">A product</button></div>' +
      '<div id="mItemBox" hidden>' + field('Which product?', '<input id="mItem" maxlength="80" placeholder="e.g. Mobile phone" />') + '</div>' +
      field('Amount (₹)', '<input id="mAmt" type="number" inputmode="numeric" placeholder="e.g. 3000" />') +
      field('Date', '<input id="mDate" type="date" value="' + todayISO() + '" />') +
      field('Note (optional)', '<input id="mNote" placeholder="e.g. festival advance" />') +
      '<div class="btn-row"><button class="btn ghost" id="mCancel">Cancel</button><button class="btn" id="mSave">Add</button></div>',
      function (m) {
        $all('[data-form]', m).forEach(function (b) {
          b.addEventListener('click', function () {
            $all('[data-form]', m).forEach(function (x) { x.classList.toggle('active', x === b); x.setAttribute('aria-checked', x === b); });
            $('#mItemBox').hidden = b.getAttribute('data-form') === 'cash';
          });
        });
        $('#mCancel').addEventListener('click', closeModal);
        $('#mSave').addEventListener('click', function () {
          var amt = parseFloat($('#mAmt').value), item = $('#mItemBox').hidden ? null : $('#mItem').value.trim(), note = $('#mNote').value.trim();
          if (item === '') return toast('Write which product');
          if (!(amt > 0)) return toast('Enter a valid amount');
          Store.addAdvance(e ? e.id : $('#mWho').value, amt, $('#mDate').value, [item ? 'Product: ' + item : '', note].filter(Boolean).join('. '), null, item);
          closeModal(); toast('Advance added'); if (after) after();
        });
      });
  }

  // ----- History -----
  function renderHistory(e, body) {
    var months = (e.months || []).slice().reverse();
    if (!months.length) { body.innerHTML = U.empty('receipt', 'No saved months yet', 'Calculate a month on the Salary tab and save it.'); return; }
    body.innerHTML = months.map(function (m) {
      var net = m.withheld ? 0 : (m.netPay || 0);
      var tag = m.withheld ? '<span class="badge exited">Withheld</span>' : '';
      return '<div class="card" data-month="' + esc(m.id) + '">' +
        '<div class="row between"><strong>' + monthLabel(salaryMonthForPayDate(m.payDate)) + ' salary</strong>' + (m.withheld ? '<span class="badge exited">Withheld</span>' : paidBadge(m.paidStatus)) + '</div>' +
        '<div class="small muted">' + fmtDate(m.periodStart) + ' → ' + fmtDate(m.periodEnd) + ' · paid ' + fmtDate(m.payDate) + ' · ' + daysOf(m) + ' days' + (m.monthlySalary != null ? ' · ' + money(m.monthlySalary) + '/mo' : '') + '</div>' +
        '<div class="row between" style="margin-top:8px"><span class="muted small">Net payable</span><span class="net amt earn" style="font-size:18px;font-weight:700">' + money(net) + '</span></div>' +
        (m.carryForward > 0 ? '<div class="small muted">Advance pending (carry-forward): ' + money(m.carryForward) + '</div>' : '') +
        (m.variablePay > 0 ? '<div class="small muted">Variable: ' + money(m.variableEarned != null ? m.variableEarned : Salary.variableEarned(m.variablePay, m.targetPct)) +
          ' earned at ' + (m.targetPct != null ? m.targetPct : 0) + '% of target · ' + (m.variablePaidOut ? 'paid out' : 'set aside') + '</div>' : '') +
        (m.variablePayout > 0 ? '<div class="small muted">Includes ' + money(m.variablePayout) + ' variable pay released with the final salary</div>' : '') +
        '<label class="field" style="margin:10px 0 0"><span>Mark as</span><select data-paid="' + esc(m.id) + '">' +
        PAID_STATES.map(function (s) { return '<option' + (normPaid(m.paidStatus) === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
        '<div class="btn-row" style="margin-top:10px"><button class="btn secondary sm" data-slip="' + esc(m.id) + '">' + U.icon('download') + 'Payslip</button><button class="btn ghost sm" data-edit="' + esc(m.id) + '">Edit</button><button class="btn ghost sm" data-del="' + esc(m.id) + '">Delete</button></div>' +
        '</div>';
    }).join('');
    $all('[data-paid]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var mm = (e.months || []).filter(function (x) { return x.id === sel.getAttribute('data-paid'); })[0];
        if (mm) { mm.paidStatus = sel.value; Store.saveMonth(e.id, mm); if (sel.value === 'Paid') Device.joy(); toast('Marked ' + sel.value); renderEmp(); }
      });
    });
    $all('[data-slip]').forEach(function (b) {
      b.addEventListener('click', function (ev) { ev.stopPropagation(); var mm = (e.months || []).filter(function (x) { return x.id === b.getAttribute('data-slip'); })[0]; if (mm) payslipPDF(e, mm); });
    });
    $all('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function (ev) { ev.stopPropagation(); state.editingMonthId = b.getAttribute('data-edit'); openTab('calculate'); });
    });
    $all('[data-del]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (confirm(I18N.t('Delete this saved month?'))) {
          var gone = (e.months || []).filter(function (x) { return x.id === b.getAttribute('data-del'); })[0];
          Store.deleteMonth(e.id, b.getAttribute('data-del'));
          if (gone) Biz.removePayslip(e.id, gone.payDate);
          renderEmp();
        }
      });
    });
  }

  // ----- Variable pay -----
  /*
   * What each month earned against its target, grouped into payout cycles. None of it was paid
   * with the monthly salary: it is set aside and handed over a cycle at a time, once a full year
   * has been served. Leaving inside the first year, or without proper notice, forfeits it.
   */
  var CYCLE_LABEL = { quarterly: 'Every 3 months', halfYearly: 'Every 6 months', annual: 'Once a year' };
  function renderVariable(e, body) {
    var parts = Store.payParts(e);
    var led = Store.variableLedger(e);
    var el = led.eligibility;
    var byId = {};
    (e.months || []).forEach(function (mm) { byId[mm.id] = mm; });
    var cycles = led.cycles.slice().reverse().map(function (c) {
      var rows = c.months.slice().reverse().map(function (r) {
        return '<div class="list-row"><div><strong>' + monthLabel(r.month) + '</strong>' +
          '<div class="small muted">' + r.targetPct + '% of target' + (r.paidOut ? ' · paid out' : '') + '</div></div>' +
          '<span class="amt' + (r.earned > 0 ? ' earn' : '') + '">' + money(r.earned) + '</span></div>';
      }).join('');
      var paidDates = c.months.map(function (r) { return (byId[r.monthId] || {}).variablePaidAt || ''; }).filter(Boolean).sort();
      var fullyPaid = c.earned > 0 && c.outstanding <= 0;
      var status = fullyPaid ? U.badge('Paid', 'active')
        : !c.complete ? U.badge('In progress', 'blue')
        : c.outstanding > 0 ? U.badge(el.eligible ? 'Due' : 'On hold', 'due') : U.badge('Nothing earned', '');
      var undo = c.months.filter(function (r) { return r.paidOut && !(byId[r.monthId] || {}).variablePaidIn; });
      return '<div class="card"><div class="row between"><strong>' + monthLabel(c.start) + ' → ' + monthLabel(c.end) + '</strong>' + status + '</div>' +
        '<div style="margin-top:8px">' + rows + '</div>' +
        '<div class="list-row"><span class="muted">Earned this cycle</span><strong>' + money(c.earned) + '</strong></div>' +
        (fullyPaid && paidDates.length ? '<div class="small muted">Paid out on ' + fmtDate(paidDates[paidDates.length - 1].slice(0, 10)) + '</div>' : '') +
        (c.due && el.eligible ? '<button class="btn secondary sm" data-payvar="' + c.number + '" style="width:auto;margin-top:10px">Mark ' + money(c.outstanding) + ' as paid</button>' : '') +
        (undo.length ? '<button class="btn text sm" data-undovar="' + c.number + '" style="width:auto;margin-top:6px">Undo “paid”</button>' : '') +
        '</div>';
    }).join('');
    body.innerHTML =
      '<div class="card"><div class="kpi">' +
      kpi('Fixed / month', money(parts.fixed)) +
      kpi('Variable / month', money(parts.variable)) +
      kpi('Earned, unpaid', money(led.outstanding)) +
      kpi('Due now', money(led.payable)) +
      '</div>' +
      '<div class="hint" style="margin-top:8px">Earned against the monthly target you set on the Salary tab and paid ' + CYCLE_LABEL[led.cycleKey].toLowerCase() +
      ', never with the monthly salary. Nothing is payable before a full year of service, and leaving without proper notice and handover forfeits whatever is unpaid.</div>' +
      (!parts.hasVariable ? '<div class="hint">Variable pay is off for new months. Turn it on again in Edit employee.</div>' : '') +
      (el.eligible
        ? (led.dueNow > 0 ? '<div class="hint green">' + money(led.dueNow) + ' is due to be paid.</div>' : '')
        : '<div class="hint amber">Not payable yet: ' + esc(el.reasons.join('; ')) + '.' + (led.outstanding > 0 ? ' ' + money(led.outstanding) + ' is on hold.' : '') + '</div>') +
      '</div>' +
      (cycles || U.empty('receipt', 'Nothing earned yet', 'Set the monthly target when you calculate a salary on the Salary tab.'));
    function cycleOf(b, attr) { var n = +b.getAttribute(attr); return led.cycles.filter(function (c) { return c.number === n; })[0]; }
    $all('[data-payvar]').forEach(function (b) {
      b.addEventListener('click', function () {
        var cyc = cycleOf(b, 'data-payvar'); if (!cyc) return;
        U.confirmBox('Mark ' + money(cyc.outstanding) + ' as paid?', 'Variable pay for ' + monthLabel(cyc.start) + ' to ' + monthLabel(cyc.end) +
          ' is recorded as handed over, and shows as paid on the payslips.', 'Mark paid').then(function (ok) {
          if (!ok) return;
          Store.markVariablePaid(e.id, cyc.months.filter(function (r) { return !r.paidOut; }).map(function (r) { return r.monthId; }));
          Device.joy(); toast('Variable pay marked as paid'); renderEmp();
        });
      });
    });
    $all('[data-undovar]').forEach(function (b) {
      b.addEventListener('click', function () {
        var cyc = cycleOf(b, 'data-undovar'); if (!cyc) return;
        U.confirmBox('Undo “paid”?', 'Variable pay for ' + monthLabel(cyc.start) + ' to ' + monthLabel(cyc.end) + ' goes back to unpaid.', 'Undo').then(function (ok) {
          if (!ok) return;
          Store.unmarkVariablePaid(e.id, cyc.months.map(function (r) { return r.monthId; }));
          toast('Marked unpaid'); renderEmp();
        });
      });
    });
  }

  // ----- Notes -----
  function renderNotes(e, body) {
    var notes = e.notes || [];
    var list = notes.length ? notes.map(function (n) {
      return '<div class="note"><div class="row between"><div class="ts">' + stamp(n.ts) + '</div>' +
        '<button class="icon-btn sm" data-del-note="' + esc(n.id) + '" aria-label="Delete note">' + U.icon('trash') + '</button></div>' + esc(n.text) + '</div>';
    }).join('') : U.empty('note', 'No notes yet');
    body.innerHTML =
      '<div class="card"><label class="field"><span>Add status update / note</span><textarea id="nText" placeholder="e.g. Took 1 informed leave on 12th, advance 2000 given"></textarea></label><button class="btn" id="nAdd">Add note</button></div>' +
      '<div class="card"><h2>Status log</h2>' + list + '</div>';
    $('#nAdd').addEventListener('click', function () {
      var t = $('#nText').value.trim(); if (!t) return toast('Write something first');
      Store.addNote(e.id, t); toast('Note added'); renderEmp();
    });
    $all('[data-del-note]').forEach(function (b) {
      b.addEventListener('click', function () { Store.deleteNote(e.id, b.getAttribute('data-del-note')); renderEmp(); });
    });
  }

  // ----- Exit -----
  // The last working day can be set ahead: they keep working normally (attendance, leave, the staff
  // app) until it has passed. Nothing is settled here: Payroll and the calculator find the last
  // working day in its month and work out the final settlement there.
  function renderExit(e, body) {
    var out = Store.advanceOutstanding(e);
    var exited = e.status === 'exited', leaving = !exited && !!e.lastWorkingDay;
    var finalMonth = e.lastWorkingDay ? monthLabel(salaryMonthForPayDate(Salary.payDateForCycleContaining(e.lastWorkingDay, e.payableDay))) : '';
    body.innerHTML =
      '<div class="card"><h2>Last working day</h2>' +
      '<p class="small muted">Set it as soon as you know, even weeks ahead: ' + esc(e.name) + ' keeps working normally until then. ' +
      'The final settlement is not worked out here: the Salary tab shows it in the month of this day and checks notice, handover and dues. ' +
      'Per Section 10, pending salary is withheld if proper 1-month notice &amp; handover were not given.</p>' +
      (leaving ? '<div class="hint amber" id="xLeaving">Leaving on <strong>' + esc(fmtDate(e.lastWorkingDay)) + '</strong>. Final settlement: Salary tab, ' + esc(finalMonth) + '.</div>' : '') +
      (exited ? '<div class="hint" id="xLeft">Left on <strong>' + esc(fmtDate(e.lastWorkingDay)) + '</strong>. Final settlement: Salary tab, ' + esc(finalMonth) + '.</div>' : '') +
      (exited && e.terminated ? '<div class="hint amber" id="xTermed">' + esc('Terminated. Reason: ' + terminationText(e.terminated)) + '</div>' : '') +
      field('Last working day', '<input id="xLast" type="date" value="' + esc(e.lastWorkingDay || todayISO()) + '" />') +
      '<label class="row" style="gap:8px;margin-bottom:6px"><input type="checkbox" id="xNotice" style="width:auto"' + ((e.noticeGiven != null ? e.noticeGiven : e.noticeProper) ? ' checked' : '') + ' /> <span>Proper 1-month notice given</span></label>' +
      '<label class="row" style="gap:8px;margin-bottom:12px"><input type="checkbox" id="xHand" style="width:auto"' + (e.handover ? ' checked' : '') + ' /> <span>Work handover done smoothly</span></label>' +
      '<div class="list-row"><span class="muted">Advance to clear</span><strong>' + money(out) + '</strong></div>' +
      '<button class="btn" id="xSave">Save last working day</button>' +
      (leaving ? '<div style="text-align:center;margin-top:6px"><button class="btn text" id="xCancel">Not leaving any more (remove the date)</button></div>' : '') +
      (exited ? '<div style="height:10px"></div><button class="btn secondary" id="xRejoin">' + U.icon('plus') + 'Rejoined (taken back on)</button>' +
        '<div class="hint">Keeps ' + esc(fmtDate(e.joiningDate)) + ' to ' + esc(fmtDate(e.lastWorkingDay)) + ' in their employment history and starts again from a new joining date.</div>' +
        '<div style="text-align:center;margin-top:6px"><button class="btn text" id="xReactivate">Undo exit (marked by mistake)</button></div>' : '') +
      '</div>' +
      (!exited && (!e.joiningDate || e.joiningDate <= Biz.today()) ? '<div class="card"><h2>Terminate now</h2>' +
        '<p class="small muted">Ends ' + esc(e.name) + '’s job today: they can no longer mark attendance or apply for leave, and they see the reason in their app. Settle their salary up to today in the Salary tab.</p>' +
        '<button class="btn danger" id="xTerm">Terminate now</button></div>' : '');
    $('#xSave').addEventListener('click', function () {
      var d = $('#xLast').value;
      if (!d) return toast('Pick the last working day');
      if (e.joiningDate && d < e.joiningDate) return toast('The last working day cannot be before they joined (' + fmtDate(e.joiningDate) + ')');
      var gone = d < Biz.today();
      if (exited && !gone && !planAllowsOneMore(e.id)) return;
      var emp = Store.getEmployee(e.id);
      emp.status = gone ? 'exited' : 'active';
      emp.lastWorkingDay = d;
      // notice is known when the date is set ahead, the handover only at the end: keep both answers
      emp.noticeGiven = $('#xNotice').checked;
      emp.noticeProper = $('#xNotice').checked && $('#xHand').checked;
      emp.handover = $('#xHand').checked;
      Store.upsertEmployee(emp);
      toast(gone ? 'Saved. Settle the final salary in the Salary tab' : 'Saved. ' + e.name + ' works until ' + fmtDate(d));
      renderEmp();
    });
    var cx = $('#xCancel');
    if (cx) cx.addEventListener('click', function () {
      var emp = Store.getEmployee(e.id); emp.lastWorkingDay = null; Store.upsertEmployee(emp); Biz.clearResignation(e.id); toast('Last working day removed'); renderEmp();
    });
    var re = $('#xReactivate');
    if (re) re.addEventListener('click', function () {
      if (!planAllowsOneMore(e.id)) return;
      var emp = Store.getEmployee(e.id); emp.status = 'active'; emp.lastWorkingDay = null; delete emp.terminated; Store.upsertEmployee(emp); Biz.clearResignation(e.id); toast('Exit undone'); renderEmp();
    });
    var rj = $('#xRejoin');
    if (rj) rj.addEventListener('click', function () { if (planAllowsOneMore(e.id)) rejoinModal(e); });
    var tm = $('#xTerm');
    if (tm) tm.addEventListener('click', function () { terminateModal(e); });
  }

  // Ending someone's job today, with a reason they see in their app
  var TERM_REASONS = ['Misconduct or bad behaviour', 'Absent without informing', 'Poor work', 'Theft or fraud', 'Breaking shop rules', 'No more work for this job', 'Other'];
  function terminationText(t) { return t.reason === 'Other' ? t.note : t.reason + (t.note ? ': ' + t.note : ''); }
  function terminateModal(e) {
    openModal('Terminate ' + e.name + '?', '<p class="small" style="margin-top:0">Today (' + esc(fmtDate(Biz.today())) + ') becomes their last working day.</p>' +
      field('Reason', '<select id="tmReason"><option value="">Choose a reason…</option>' + TERM_REASONS.map(function (r) { return '<option value="' + esc(r) + '">' + esc(r) + '</option>'; }).join('') + '</select>') +
      field('Details (optional)', '<textarea id="tmNote" rows="2" maxlength="250" placeholder="e.g. Left the shop without telling anyone, twice this month"></textarea>', e.name + ' will see the reason and these details.') +
      '<div class="err" id="tmErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="tmNo">Cancel</button><button class="btn danger" id="tmYes">Terminate</button></div>', function () {
        $('#tmNo').addEventListener('click', closeModal);
        $('#tmYes').addEventListener('click', function () {
          var reason = $('#tmReason').value, note = $('#tmNote').value.trim();
          if (!reason) { $('#tmErr').textContent = I18N.t('Choose a reason.'); return; }
          if (reason === 'Other' && !note) { $('#tmErr').textContent = I18N.t('Write the reason in the details.'); return; }
          var emp = Store.getEmployee(e.id);
          emp.status = 'exited'; emp.lastWorkingDay = Biz.today();
          // ended by the employer, not a resignation: their salary up to today is not withheld for notice
          emp.noticeGiven = false; emp.handover = false; emp.noticeProper = true;
          emp.terminated = { reason: reason, note: note, date: Biz.today() };
          Store.upsertEmployee(emp);
          Biz.clearResignation(e.id);
          closeModal(); toast(I18N.t('{name} terminated. Settle the final salary in the Salary tab', { name: e.name })); renderEmp();
        });
      });
  }

  function rejoinModal(e) {
    openModal('Rejoined', '' +
      '<p class="small" style="margin-top:0">' + esc(e.name) + ' worked here from ' + esc(fmtDate(e.joiningDate)) + ' to ' + esc(fmtDate(e.lastWorkingDay)) +
      '. That period stays in their employment history. Salary, leave, the one-year rule for variable pay and app attendance count again from the new joining date.</p>' +
      field('New joining date', '<input id="rjDate" type="date" value="' + todayISO() + '" />') +
      '<div class="err" id="rjErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="rjCancel">Cancel</button><button class="btn" id="rjSave">Save</button></div>',
      function () {
        var warned = false;
        $('#rjCancel').addEventListener('click', closeModal);
        $('#rjSave').addEventListener('click', function () {
          var d = $('#rjDate').value;
          if (!d) { $('#rjErr').textContent = 'Pick the date they start again.'; return; }
          if (e.lastWorkingDay && d <= e.lastWorkingDay) { $('#rjErr').textContent = 'Pick a date after their last working day, ' + fmtDate(e.lastWorkingDay) + '.'; return; }
          // Their last days are paid by the old dates: worked out after this, those days would be missing
          if (!warned && e.lastWorkingDay && !(e.months || []).some(function (m) { return Salary.isFinalPay(e.lastWorkingDay, m.payDate); })) {
            warned = true; $('#rjErr').textContent = 'Their final salary is not saved yet. Save it first in the Salary tab, or press Save again to go on without it.'; return;
          }
          var emp = Store.rejoinEmployee(e.id, d);
          Biz.clearResignation(e.id);
          // app attendance (if on) counts from the new joining date, not the gap before it
          if (emp && emp.attendanceFrom && emp.attendanceFrom < d) { emp.attendanceFrom = d; Store.upsertEmployee(emp); }
          closeModal(); toast('Rejoined from ' + fmtDate(d)); state.tab = 'overview'; renderEmp();
        });
      });
  }

  // ================= SETTINGS =================
  function accountLabel() {
    if (!Firebase.isSignedIn()) return '';
    var u = Firebase.user();
    return (u && u.displayName ? u.displayName + ' · ' : '') + Firebase.email();
  }
  function renderSettings() {
    var biz = Biz.cache.biz || {};
    var plan = Biz.planLabel(biz), kind = Biz.subscription(biz).kind;
    app.innerHTML =
      appbar('Settings', { back: true }) +
      '<div class="screen">' +
      '<div class="card"><div class="row"><div class="avatar">' + esc(initials(biz.name || Firebase.displayName() || '?')) + '</div>' +
      '<div style="min-width:0;flex:1"><div class="choice-title">' + esc(biz.name || 'Your business') + '</div><div class="small muted one-line">' + esc(accountLabel()) + '</div></div>' +
      (Billing.shown() ? U.badge(plan, kind === 'ended' ? 'exited' : kind === 'trial' ? 'blue' : 'active') : '') + '</div>' +
      '<div class="hint" style="margin-top:12px">Your salary book is backed up to your private cloud account and syncs across your devices.</div></div>' +
      '<h2 class="section">Business</h2><div class="card list">' +
      U.listBtn('data-go="shop"', 'clock', 'Shop timings, closed days &amp; leave rules') +
      U.listBtn('data-go="stores"', 'pin', 'Store locations (' + Biz.cache.stores.length + ')') +
      (Billing.shown() ? U.listBtn('data-go="plan"', 'crown', 'Plan: ' + plan, 'See plans') : '') +
      U.listBtn('id="sRules"', 'book', 'How salary is calculated', 'Rules, examples and a PDF to share') +
      '</div>' +
      '<h2 class="section">Staff app</h2><div class="card">' +
      '<label class="row between"><span>Staff can see their payslips and advances</span><input type="checkbox" id="sSlips"' + (sharingPayslips() ? ' checked' : '') + ' /></label>' +
      '<div class="hint">When on, each saved salary month and the advances you give appear in that employee’s app. Turning it off removes them.</div>' +
      '<button class="btn ghost sm" id="sSlipsNow" style="margin-top:10px">Share all payslips now</button></div>' +
      '<div id="sSecCard" style="display:none"><h2 class="section">Security</h2><div class="card">' +
      '<label class="row between"><span>Unlock with fingerprint</span><input type="checkbox" id="sBio" /></label>' +
      '<div class="hint">Ask for your fingerprint each time you open the app.</div></div></div>' +
      '<h2 class="section">Backup &amp; restore</h2><div class="card">' +
      '<div id="sBackupState"></div>' +
      '<div class="hint">Every change is backed up to your account by itself. On a new phone, sign in with this account and everything comes back.</div>' +
      '<button class="btn" id="sBackupNow" style="margin-top:12px">' + U.icon('cloud') + 'Back up now</button>' +
      '<div class="field" style="margin-top:16px"><label for="sEvery">Save a dated copy by itself</label><select id="sEvery">' + U.COPY_EVERY.map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === (Firebase.copyEvery() || 1) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select><div class="hint">The last 7 copies are kept online. If something is deleted by mistake, you can go back to one.</div></div>' +
      '<button class="btn ghost" id="sCopies" style="margin-top:12px">' + U.icon('clock') + 'Earlier copies</button>' +
      '<p class="small muted" style="margin:16px 0 8px">You can also save a copy as a file, for example in Google Drive.</p>' +
      '<div class="btn-row"><button class="btn ghost" id="sExport">Save a copy</button><button class="btn ghost" id="sImport">Restore a copy</button></div>' +
      '<input type="file" id="sFile" accept="application/json,.json" style="display:none" /></div>' +
      '<h2 class="section">Google Sheets sync</h2><div class="card"><div id="sSyncBody"></div></div>' +
      '<h2 class="section">Help &amp; legal</h2><div class="card list">' + legalRows(true) + '</div>' +
      versionLine() +
      '</div>';
    wireBar();
    wireLegalLinks();
    $all('[data-go]').forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-go')); }); });
    $('#sSlips').addEventListener('change', function () {
      var on = this.checked;
      Store.db().meta = Store.db().meta || {};
      Store.db().meta.sharePayslips = on;
      Store.save();
      shareAllPayslips(on).then(function () { toast(on ? 'Payslips shared with staff' : 'Shared payslips removed'); });
    });
    $('#sSlipsNow').addEventListener('click', function () {
      if (!sharingPayslips()) return toast('Turn on payslip sharing first');
      shareAllPayslips(true).then(function () { toast('Payslips shared'); });
    });
    $('#sRules').addEventListener('click', function () { go('rules'); });
    renderSyncCard();
    // Show fingerprint toggle only on devices that support it
    Biometric.available().then(function (ok) {
      if (!ok || !$('#sSecCard')) return;
      $('#sSecCard').style.display = '';
      $('#sBio').checked = Biometric.enabled();
      $('#sBio').addEventListener('change', function () {
        var cb = this;
        if (cb.checked) {
          Biometric.verify().then(function () { Biometric.setEnabled(true); toast('Fingerprint unlock on'); })
            .catch(function () { cb.checked = false; toast('Fingerprint check failed'); });
        } else { Biometric.setEnabled(false); toast('Fingerprint unlock off'); }
      });
    });
    renderBackupState();
    $('#sBackupNow').addEventListener('click', function () {
      var b = this; U.busy(b, true, 'Backing up…');
      withTimeout(Firebase.push(), 15000)
        .then(function (ok) {
          if (!ok) throw new Error('not-linked');
          toast('Backed up to your account');
        })
        .catch(function (e) {
          var m = String((e && e.message) || ''), offline = m === 'timeout' || Firebase.backupInfo().state === 'offline';
          toast(offline ? 'No internet. Your changes are safe on this phone and are backed up when it is online.'
            : m === 'not-linked' ? 'Sign out and sign in again to back up this phone’s data.'
            : 'Backup failed: ' + U.errText(e));
        })
        .then(function () { U.busy(b, false); renderBackupState(); });
    });
    $('#sEvery').addEventListener('change', function () { Firebase.setCopyEvery(this.value); toast('Saved'); });
    $('#sCopies').addEventListener('click', copiesModal);
    $('#sExport').addEventListener('click', function () {
      // On the phone the share sheet offers Google Drive, Files and so on; in a browser it downloads
      if (Firebase.native()) { backupToDrive(); return; }
      var blob = new Blob([Store.exportJSON()], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = 'staffkart-backup-' + todayISO() + '.json'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); toast('Copy saved');
    });
    $('#sImport').addEventListener('click', function () { $('#sFile').click(); });
    $('#sFile').addEventListener('change', function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try { Store.importJSON(r.result); toast('Backup restored'); go('list'); }
        catch (err) { toast('Invalid backup file'); }
      };
      r.readAsText(f);
    });
  }

  // The dated copies of the salary book, newest first, and going back to one
  function copiesModal() {
    openModal('Earlier copies', '<div id="cpList">' + U.skel() + '</div>', function () {
      withTimeout(Firebase.copies(), 15000).then(function (list) {
        var box = $('#cpList'); if (!box) return;
        box.innerHTML = list.length ? list.map(function (c, i) {
          return '<div class="list-row"><div><strong>' + esc(stamp(c.at)) + '</strong><div class="small muted">' + c.staff + ' staff</div></div><button class="btn ghost sm" data-copy="' + i + '">Restore</button></div>';
        }).join('') : U.empty('cloud', 'No copies yet', 'The first one is saved after you add staff.');
        $all('[data-copy]', box).forEach(function (b) {
          b.addEventListener('click', function () {
            var c = list[+b.getAttribute('data-copy')];
            U.confirmBox(I18N.t('Go back to {date}?', { date: stamp(c.at) }), 'Your staff list, salaries, advances and notes become as they were then. Attendance and leave do not change. The app first saves a copy of how things are now.', 'Restore', true).then(function (ok) {
              if (!ok) return;
              toast('Restoring…');
              withTimeout(Firebase.restoreCopy(c), 20000).then(function () { toast('Backup restored'); go('list'); })
                .catch(function (e) { toast(U.errText(e)); });
            });
          });
        });
      }).catch(function () { if ($('#cpList')) $('#cpList').innerHTML = '<div class="empty small">Could not load the copies. Check your internet and try again.</div>'; });
    });
  }

  // ================= PROFILE: the initials at the top right of the main screens =================
  // Owners, and people who have not joined a business yet (staff have it as their Profile tab): their
  // details, the language, registering a business instead, signing out and deleting the account.
  // On both Profile screens. Kept on this phone; reminders ring with the phone's own notification sound
  function soundRow() {
    return '<label class="list-btn toggle"><span class="ico">' + U.icon('volume') + '</span><span class="label">Sounds<span class="small">Short sounds in the app. Reminders still ring.</span></span>' +
      '<input type="checkbox" id="sndOn"' + (Device.soundOn() ? ' checked' : '') + ' /></label>';
  }
  document.addEventListener('click', Device.openSound, { once: true, capture: true });
  app.addEventListener('change', function (ev) { if (ev.target.id === 'sndOn') { Device.setSound(ev.target.checked); Device.joy(); } });
  function renderMe() {
    var ro = role(), c = Biz.ctx(), biz = Biz.cache.biz || {}, owner = ro === 'owner';
    var name = (owner && biz.ownerName) || Firebase.displayName() || '';
    var details = owner ? U.listBtn('data-go="shop"', 'idCard', 'My details', 'Your name and mobile number, and your business’s details')
      : c.profile || ro === 'chooseBiz' ? U.listBtn('data-go="staffProfile"', 'idCard', 'My details', 'Photo, name, address, mobile and work experience') : '';
    app.innerHTML = appbar('Profile', { back: true }) + '<div class="screen">' +
      '<div class="card profile-head"><div class="row">' + U.avatar(name, '', 'xl') +
      '<div style="min-width:0;flex:1" translate="no"><div class="choice-title">' + esc(name) + '</div><div class="small muted one-line">' + esc(Firebase.email()) + '</div></div></div>' +
      (owner && biz.name ? '<div style="margin-top:12px">' + kv('Business', biz.name) + '</div>' : '') + '</div>' +
      '<div id="meProfiles"></div>' +
      (owner && Biz.cache.biz ? U.profileBar([biz.ownerName, biz.ownerPhone, biz.ownerEmail, biz.name, biz.category, biz.type, biz.city, biz.address, biz.mapsUrl], 'shop') : '') +
      '<h2 class="section">You</h2><div class="card list">' + details + U.listBtn('id="meLang"', 'note', 'Language', I18N.isHi() ? 'हिंदी' : 'English') + soundRow() + '</div>' +
      (ro === 'none' ? '<h2 class="section">Your role</h2><div class="card list">' +
        U.listBtn('data-go="ownerSetup"', 'store', 'Register a business instead', 'If you own a shop or business: add staff, attendance and salaries') + '</div>' : '') +
      '<div id="meAdmin"></div>' +
      (owner ? '' : '<h2 class="section">Help &amp; legal</h2><div class="card list">' + legalRows(false) + '</div>') +
      '<h2 class="section">Account</h2><div class="card list">' + U.listBtn('id="meOut"', 'logout', 'Sign out') +
      U.listBtn('data-go="account"', 'shield', 'Account and privacy', 'Delete my account') + '</div>' +
      versionLine() + '</div>';
    wireBar();
    wireLegalLinks(app);
    $all('[data-go]', app).forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-go')); }); });
    Admin.link('#meAdmin');
    Admin.profiles('#meProfiles');
    $('#meLang').addEventListener('click', langModal);
    $('#meOut').addEventListener('click', signOutAsk);
  }
  function signOutAsk() {
      if (Firebase.profiles().length < 2 || Firebase.profile() !== '[DEFAULT]') { doLogout(); return; }
      U.confirmBox('Sign out of every profile?', 'This is your admin account. Signing out here also signs out the other profiles on this phone.', 'Sign out', true).then(function (ok) { if (ok) doLogout(); });
  }
  function renderAccount() {
    var staffSide = role() !== 'owner';
    app.innerHTML = appbar('Account and privacy', { back: true }) + '<div class="screen">' +
      '<div class="card"><div class="small muted">Signed in with Google</div><div class="choice-title" style="overflow-wrap:anywhere" translate="no">' + esc(Firebase.email()) + '</div></div>' +
      '<h2 class="section">Delete my account</h2><div class="card">' +
      '<p class="small" style="margin-top:0">' + (staffSide
        ? 'This removes your sign-in, your details and files, and your link to any business. Employers keep your attendance and salary records.'
        : 'This removes your business from the cloud and this phone: staff, attendance, leave, photos, payslips and your salary book.') +
      ' You are asked to confirm first.</p>' +
      '<button class="btn danger" id="acDel">' + U.icon('trash') + 'Delete my account</button>' +
      '<button class="btn text" data-legal="delete-account" style="width:100%;margin-top:6px">What is deleted and what is kept</button></div>' +
      '</div>';
    wireBar();
    wireLegalLinks(app);
    $('#acDel').addEventListener('click', function () { deleteAccountModal(staffSide); });
  }

  // Delete the account: everything in the cloud (business, staff records, leaves, attendance,
  // photos, payslips) and the sign-in. The local copy of the book is removed too.
  function deleteAccountModal(isStaff) {
    openModal('Delete account', '<p class="small" style="margin-top:0">' + (isStaff
      ? 'Your sign-in, your details (address, past jobs, experience letters and resume) and your link to any employer are removed. Employers keep your attendance and salary records.'
      : 'This permanently deletes your business, all staff records, leaves, attendance, photos, payslips and your salary book from the cloud and this phone.') +
      ' This cannot be undone.</p>' +
      (isStaff ? '' : '<p class="small">Tip: Settings → Backup &amp; restore → Save a copy first if you may need the data.</p>') +
      field('Type DELETE to confirm', '<input id="daTxt" autocapitalize="characters" />') +
      '<div class="err" id="daErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="daNo">Cancel</button><button class="btn danger" id="daYes">Delete forever</button></div>', function () {
      $('#daNo').addEventListener('click', closeModal);
      $('#daYes').addEventListener('click', function () {
        if ($('#daTxt').value.trim().toUpperCase() !== 'DELETE') { $('#daErr').textContent = 'Type DELETE to confirm.'; return; }
        var b = $('#daYes'); U.busy(b, true, 'Deleting…');
        Promise.all([Device.unregisterPush().catch(function () { /* ignore */ }), Device.setReminders([])])
          .then(function () { return Firebase.deleteAccount(); })
          .then(function () {
            if (!isStaff) { Store.reset(); Sync.setConfig(null); }
            Biz.clear();
            return Firebase.signOut();
          })
          .then(function () { closeModal(); toast('Account deleted'); go('login'); })
          .catch(function (e) { U.busy(b, false); $('#daErr').textContent = 'Could not delete right now: ' + U.errText(e); });
      });
    });
  }

  // The live part of the backup card: which account it goes to, and how the backup is going
  function renderBackupState() {
    var box = $('#sBackupState'); if (!box) return;
    var b = Firebase.backupInfo();
    var last = b.lastAt ? stamp(b.lastAt) : 'Not yet';
    var account = Firebase.email();
    box.innerHTML = '<div class="list-row"><span class="muted" style="white-space:nowrap;margin-right:12px">Saved to</span>' +
      '<strong style="min-width:0;overflow-wrap:anywhere;text-align:right">' + esc(account || '') + '</strong></div>' +
      kv('Last backed up', b.state === 'waiting' || b.state === 'saving' ? 'Backing up…' : last) +
      (b.state === 'offline' ? '<div class="hint amber">No internet right now. Your changes are safe on this phone and are backed up as soon as it is online.</div>' : '') +
      (b.state === 'failed' ? '<div class="hint amber">The last backup did not go through. Tap Back up now to try again.</div>' : '') +
      (b.state === 'toobig' ? '<div class="hint amber">Your salary book has grown too big for the automatic backup. It is safe on this phone: use Save a copy below, and write to us so we can help.</div>' : '');
  }

  function renderSyncCard() {
    var box = $('#sSyncBody'); if (!box) return;
    var cfg = Sync.config();
    if (!Sync.isConfigured()) {
      box.innerHTML = '<p class="small muted">Sync your data to a Google Sheet so it is the same on your Mac and phone, and viewable as a spreadsheet. One-time ~5-min setup using a Google Apps Script.</p>' +
        '<button class="btn secondary" id="sSetup">Set up Google Sheets sync</button>';
      $('#sSetup').addEventListener('click', sheetsModal);
      return;
    }
    if (!cfg.verified) {
      box.innerHTML = '<div class="list-row"><span class="muted">Status</span><strong style="color:var(--amber)">Saved, not tested</strong></div>' +
        '<p class="small muted">Connection details are saved but have not synced yet.</p>' +
        '<div class="btn-row"><button class="btn" id="sTest">Test &amp; sync now</button><button class="btn ghost" id="sEditSync">Edit</button></div>';
      $('#sTest').addEventListener('click', function () { toast('Testing…'); Sync.push().then(function () { toast('Synced'); renderSyncCard(); }).catch(function (e) { toast(e.message); }); });
      $('#sEditSync').addEventListener('click', sheetsModal);
      return;
    }
    var last = Sync.lastSynced();
    box.innerHTML =
      '<div class="list-row"><span class="muted">Status</span><strong style="color:var(--green)">Connected</strong></div>' +
      '<div class="list-row"><span class="muted">Auto-sync on changes</span><strong>' + (cfg.auto === false ? 'Off' : 'On') + '</strong></div>' +
      '<div class="list-row"><span class="muted">Last synced</span><strong>' + (last ? stamp(last) : 'never') + '</strong></div>' +
      '<div class="btn-row" style="margin-top:10px"><button class="btn" id="sPush">Sync now</button><button class="btn ghost" id="sPull">Pull from Sheet</button></div>' +
      '<button class="btn ghost sm" id="sEditSync" style="width:auto;margin-top:10px">Edit connection</button>';
    $('#sPush').addEventListener('click', function () {
      toast('Syncing…');
      Sync.push().then(function () { toast('Synced to Google Sheet'); renderSyncCard(); })
        .catch(function (e) { toast(e.message); });
    });
    $('#sPull').addEventListener('click', function () {
      if (!confirm(I18N.t('Replace the data on THIS device with what is in the Google Sheet?'))) return;
      Sync.pull().then(function (ok) { toast(ok ? 'Pulled from Sheet' : 'Sheet has no data yet'); go('list'); })
        .catch(function (e) { toast(e.message); });
    });
    $('#sEditSync').addEventListener('click', sheetsModal);
  }

  function sheetsModal() {
    var cfg = Sync.config();
    openModal('Google Sheets sync', '' +
      '<p class="small muted">Follow the steps in <strong>google-apps-script.gs</strong>: create a Sheet, paste the script, deploy as a Web app, then paste the URL and your secret here.</p>' +
      field('Web app URL', '<input id="syUrl" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(cfg.url || '') + '" />') +
      field('Secret (must match the script)', '<input id="sySecret" value="' + esc(cfg.secret || '') + '" />') +
      '<label class="row" style="gap:8px;margin-bottom:10px"><input type="checkbox" id="syAuto" style="width:auto"' + (cfg.auto === false ? '' : ' checked') + ' /> <span class="small">Auto-sync after every change</span></label>' +
      '<div class="err" id="syErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="syCancel">Cancel</button><button class="btn" id="sySave">Connect & test</button></div>',
      function () {
        $('#syCancel').addEventListener('click', closeModal);
        $('#sySave').addEventListener('click', function () {
          var url = $('#syUrl').value.trim(), secret = $('#sySecret').value.trim();
          if (!url || !secret) { $('#syErr').textContent = 'Enter both the URL and secret.'; return; }
          Sync.setConfig({ url: url, secret: secret, auto: $('#syAuto').checked, lastSynced: cfg.lastSynced });
          $('#syErr').textContent = 'Testing…';
          Sync.ping().then(function () {
            $('#syErr').textContent = '';
            closeModal(); toast('Connected'); renderSyncCard();
          }).catch(function (e) { $('#syErr').textContent = e.message; });
        });
      });
  }

  // ================= SALARY RULES (built from the editable policy) =================
  // The salary and leave rules, in English or Hindi. o: { settings, variable, lang }, by default this
  // business's settings, whether anyone has variable pay, and the app's language
  function buildRules(p, o) {
    o = o || {};
    var hi = (o.lang || I18N.current()) === 'hi', L = function (en, h) { return hi ? h : en; };
    var d = 400; // ₹12,000/month example → ₹400/day
    var free = p.freeOffs, nl = p.noLeaveMultiplier, ur = p.unusedRate, ui = p.uninformedRate, aw = p.ownerAwayRate == null ? 1.5 : p.ownerAwayRate;
    var cs = p.offsCutStart, ga = p.offsGoneAt, ol = p.overLimitRate == null ? 1 : p.overLimitRate;
    var cut = function (n) { return Math.round(Salary.offsBreakdown(n, free, cs, ga).unpaid * ol * 100) / 100; };
    var took = Math.min(2, free);
    var st = o.settings || Biz.settings(), notice = st.noticeHours, cap = st.leaveCap;
    var variable = o.variable != null ? o.variable : Store.listEmployees().some(Store.hasVariableHistory);
    var share = p.advancePct == null ? 30 : p.advancePct, wk = p.weekCap == null ? Store.DEFAULT_POLICY.weekCap : p.weekCap;
    // The late rule that is on or comes next, if any
    var late = (st.lateRule || []).slice(-1)[0], from = late && late.from > Biz.today() ? L(U.fmtDate(late.from), I18N.tr(U.fmtDate(late.from)) || U.fmtDate(late.from)) : '';
    var lateEn = !late || !late.n ? 'Late arrival is shown to the owner and does not cut pay by itself.' : (from ? 'From ' + from + ', coming' : 'Coming') + ' more than ' + late.grace + ' minutes after your shift starts is a late day, and ' +
      (late.n === 1 ? 'each late day counts as one half-day leave (informed).' : 'every ' + late.n + ' late days in a calendar month count as one half-day leave (informed). The first of those days becomes the half day, or the next one if that day’s salary is already saved. The count then starts again, and every month starts at zero.');
    var lateHi = !late || !late.n ? 'देर से आना मालिक को दिखता है, पर इससे अपने-आप वेतन नहीं कटता।' : (from ? from + ' से, ' : '') + 'शिफ़्ट शुरू होने के ' + late.grace + ' मिनट से ज़्यादा बाद आना देर का दिन है, और ' +
      (late.n === 1 ? 'हर देर का दिन आधे दिन की छुट्टी (बताकर) गिना जाता है।' : 'एक महीने में हर ' + late.n + ' देर के दिनों पर आधे दिन की छुट्टी (बताकर) गिनी जाती है। उनमें से पहला दिन आधा दिन बनता है, या अगर उस दिन की सैलरी सेव हो चुकी है तो अगला। फिर गिनती दोबारा शुरू होती है, और हर महीना शून्य से शुरू होता है।');
    var ex = [free + 1, cs, cs + 1, ga].filter(function (n, i, a) { return n > free && a.indexOf(n) === i; })
      .map(function (n) { return L(n + ' leaves → ' + cut(n) + ' day' + (cut(n) === 1 ? '' : 's') + ' cut', n + ' छुट्टियाँ → ' + cut(n) + ' दिन की कटौती'); }).join(' · ');
    return [
      { n: '1', title: L('Monthly salary — 30-day base', 'मासिक वेतन — 30 दिन का आधार'),
        body: L('Every month is treated as 30 days. Per-day = Monthly ÷ 30, whatever the month length.', 'हर महीना 30 दिन का माना जाता है। एक दिन का वेतन = मासिक वेतन ÷ 30, महीना कितने भी दिन का हो।'),
        ex: L('₹12,000/month → ₹400/day.', '₹12,000 महीना → ₹400 रोज़।') },
      { n: '2', title: L(free + ' paid offs per month', 'हर महीने ' + free + ' सवेतन छुट्टियाँ'),
        body: L('Each staff member gets ' + free + ' paid offs a month. Every leave counts toward them: informed, uninformed, medical and weekly offs. Two half days count as one day. Up to ' + free + ' leaves has no effect on salary.',
          'हर कर्मचारी को महीने में ' + free + ' सवेतन छुट्टियाँ मिलती हैं। हर छुट्टी इन्हीं में गिनी जाती है: बताकर ली गई, बिना बताए, बीमारी की और साप्ताहिक छुट्टी भी। दो आधे दिन एक दिन के बराबर हैं। ' + free + ' छुट्टियों तक वेतन पर कोई असर नहीं पड़ता।') },
      { n: '3', title: L('Unused offs — extra pay (' + ur + '×)', 'न ली गई छुट्टियाँ — अतिरिक्त वेतन (' + ur + '×)'),
        body: L('Each paid off not taken is rewarded at ' + ur + '× the per-day rate.', 'हर न ली गई सवेतन छुट्टी के बदले एक दिन के वेतन का ' + ur + '× इनाम मिलता है।'),
        ex: L('took ' + took + ' of ' + free + ' → ' + (free - took) + ' unused × ' + ur + ' × ₹400 = +' + money((free - took) * d * ur) + '.',
          free + ' में से ' + took + ' लीं → ' + (free - took) + ' बचीं × ' + ur + ' × ₹400 = +' + money((free - took) * d * ur) + '।') },
      { n: '4', title: L('No leave all month — ' + nl + '× reward', 'पूरे महीने कोई छुट्टी नहीं — ' + nl + '× इनाम'),
        body: L('If no leave is taken the whole month, the ' + free + ' offs are paid at ' + nl + '× → ' + (free * nl) + ' days. Taking even a half day cancels this.',
          'अगर पूरे महीने कोई छुट्टी नहीं ली, तो ' + free + ' छुट्टियों का भुगतान ' + nl + '× होता है → ' + (free * nl) + ' दिन। आधे दिन की छुट्टी लेने पर भी यह इनाम नहीं मिलता।'),
        ex: L('0 leaves → ' + free + ' × ₹400 × ' + nl + ' = +' + money(free * d * nl) + '.', '0 छुट्टी → ' + free + ' × ₹400 × ' + nl + ' = +' + money(free * d * nl) + '।') },
      { n: '5', title: L('More than ' + free + ' leaves — salary cut', free + ' से ज़्यादा छुट्टियाँ — वेतन कटौती'),
        body: L('Up to ' + cs + ' leaves, each leave over ' + free + ' cuts ' + ol + ' day' + (ol === 1 ? '' : 's') + ' of pay. Beyond ' + cs + ', the paid offs shrink with every extra leave; at ' + ga + ' or more leaves no paid offs are left and every leave day is cut' + (ol === 1 ? '' : ' at ' + ol + '×') + '.',
          cs + ' छुट्टियों तक, ' + free + ' से ऊपर की हर छुट्टी पर ' + ol + ' दिन का वेतन कटता है। ' + cs + ' से ज़्यादा होने पर हर अतिरिक्त छुट्टी के साथ सवेतन छुट्टियाँ घटती जाती हैं; ' + ga + ' या ज़्यादा छुट्टियों पर कोई सवेतन छुट्टी नहीं बचती और हर छुट्टी का दिन ' + (ol === 1 ? '' : ol + '× की दर से ') + 'कटता है।'),
        ex: ex + L('.', '।') },
      { n: '6', title: L('Uninformed (bina bataye) leave — ' + ui + '× cut', 'बिना बताए छुट्टी — ' + ui + '× कटौती'),
        body: L('Uninformed leave is cut at ' + ui + '× the days taken on top: a half day = ' + (ui * 0.5) + ' day cut, a full day = ' + ui + ' day' + (ui === 1 ? '' : 's') + ' cut. It also counts in the monthly leave total.',
          'बिना बताए ली गई छुट्टी पर ली गई छुट्टी के ' + ui + '× दिन का वेतन अलग से कटता है: आधा दिन = ' + (ui * 0.5) + ' दिन की कटौती, पूरा दिन = ' + ui + ' दिन की कटौती। यह महीने की कुल छुट्टियों में भी गिनी जाती है।') },
      { n: '7', title: L('Applying for leave in the app', 'ऐप में छुट्टी के लिए आवेदन'),
        body: L('Apply at least ' + notice + ' working hours before the leave starts (working hours = your shift on days the shop is open). Applied later = uninformed, unless the owner waives it. A rejected leave taken anyway, or a working day with no check-in and no leave, is uninformed. If you choose Medical, you may be asked for a medical certificate or the doctor’s prescription.' +
          (wk > 0 ? ' Most offs in one week (Sunday to Saturday): ' + wk + ', with the weekly off counted. If you need more, ask: the owner decides.' : '') +
          (cap > 0 ? ' At most ' + cap + ' staff can be on leave on the same day: the first to apply gets it. Anyone else who stays away that day is uninformed, even with a reason, unless the owner allows it.' : ''),
          'छुट्टी शुरू होने से कम से कम ' + notice + ' कामकाजी घंटे पहले आवेदन करें (कामकाजी घंटे = दुकान खुलने वाले दिनों में आपकी शिफ़्ट)। देर से किया गया आवेदन बिना बताए छुट्टी माना जाता है, जब तक मालिक छूट न दे। नामंज़ूर छुट्टी फिर भी ली जाए, या काम के दिन न चेक-इन हो न छुट्टी, तो वह बिना बताए छुट्टी है। “बीमारी” चुनने पर आपसे मेडिकल सर्टिफ़िकेट या डॉक्टर की पर्ची माँगी जा सकती है।' +
          (wk > 0 ? ' एक हफ़्ते में (रविवार से शनिवार) ज़्यादा से ज़्यादा ' + wk + ' छुट्टी, साप्ताहिक छुट्टी मिलाकर। ज़्यादा चाहिए तो माँगें: फ़ैसला मालिक का होगा।' : '') +
          (cap > 0 ? ' एक दिन में ज़्यादा से ज़्यादा ' + cap + ' कर्मचारी छुट्टी पर रह सकते हैं: जो पहले आवेदन करे, उसे मिलती है। उस दिन बाकी जो भी न आए, उसकी छुट्टी बिना बताए मानी जाती है, वजह होने पर भी, जब तक मालिक अनुमति न दे।' : '')),
        ex: L('10 AM–8 PM shift: leave on Wednesday must be applied by Tuesday 2:00 PM.', '10 AM–8 PM की शिफ़्ट: बुधवार की छुट्टी के लिए मंगलवार दोपहर 2:00 बजे तक आवेदन करना होगा।') },
      { n: '8', title: L('Attendance', 'हाज़िरी'),
        body: L('Staff check in and check out inside the store with a live photo and location. ' + lateEn + ' If someone does not check out, the owner decides whether the day is a full day, a half day or absent. Leaving before the middle of your assigned hours is absent; leaving after it, but before your shift ends, is a half day (10 minutes’ grace). Both count as uninformed. Days the shop is closed count nothing. Only the owner can correct a day or change a leave decision.',
          'कर्मचारी स्टोर के अंदर लाइव फ़ोटो और लोकेशन के साथ चेक-इन और चेक-आउट करते हैं। ' + lateHi + ' अगर कोई चेक-आउट न करे, तो मालिक तय करता है कि वह दिन पूरा, आधा या ग़ैरहाज़िर गिना जाए। अपने तय समय के बीच से पहले जाने पर ग़ैरहाज़िर; उसके बाद, पर शिफ़्ट खत्म होने से पहले जाने पर आधा दिन (10 मिनट की छूट)। दोनों बिना बताए माने जाते हैं। दुकान बंद रहने के दिन कुछ नहीं गिना जाता। किसी दिन को सुधारना या छुट्टी का फ़ैसला बदलना सिर्फ़ मालिक कर सकता है।') },
      { n: '9', title: L('Pay date — 10-day advance', 'वेतन की तारीख — 10 दिन बाद'),
        body: L('Salary is paid 10 days after the 30-day attendance window ends. Set each employee’s pay date and the period is worked out automatically.',
          '30 दिन की हाज़िरी की अवधि खत्म होने के 10 दिन बाद वेतन दिया जाता है। हर कर्मचारी की वेतन की तारीख तय होती है और अवधि अपने-आप निकल आती है।') },
      { n: '10', title: L('First month — prorated', 'पहला महीना — काम के दिनों के हिसाब से'),
        body: L('A new joiner’s first month is paid only for the days worked from their joining date.', 'नए कर्मचारी को पहले महीने में सिर्फ़ जॉइनिंग की तारीख से काम किए गए दिनों का वेतन मिलता है।') },
      { n: '11', title: L('Exit & final settlement', 'नौकरी छोड़ना और फ़ाइनल हिसाब'),
        body: L('On exit, salary is prorated to the last working day and all advances are cleared. If proper 1-month notice and a smooth handover were not given, the pending salary is withheld.',
          'नौकरी छोड़ने पर वेतन आखिरी कामकाजी दिन तक के हिसाब से बनता है और सारे एडवांस चुकता होते हैं। अगर 1 महीने का नोटिस और ठीक से काम का हैंडओवर नहीं दिया गया, तो बाकी वेतन रोका जाता है।') },
      { n: '12', title: L('Advances', 'एडवांस'),
        body: L('Advances can be taken multiple times and add up, in cash or as a product from the shop at its value. They can be partially adjusted against a month’s salary, and the remainder carries forward automatically. In the app, staff can ask for up to ' + share + '% of their monthly salary, less what they still owe.' +
            (st.advanceAfterDays ? ' No advance in the first ' + st.advanceAfterDays + ' days of work.' : '') + (st.advanceFromDay > 1 ? ' No advance before day ' + st.advanceFromDay + ' of the month.' : ''),
          'एडवांस कई बार लिया जा सकता है और जुड़ता जाता है, नकद या दुकान का कोई सामान उसकी कीमत पर। इसे किसी महीने के वेतन से थोड़ा-थोड़ा काटा जा सकता है, बाकी अपने-आप आगे चला जाता है। ऐप में कर्मचारी अपने मासिक वेतन के ' + share + '% तक एडवांस माँग सकते हैं, पहले का बकाया घटाकर।' +
            (st.advanceAfterDays ? ' काम के पहले ' + st.advanceAfterDays + ' दिनों में एडवांस नहीं मिलेगा।' : '') + (st.advanceFromDay > 1 ? ' महीने की ' + st.advanceFromDay + ' तारीख से पहले एडवांस नहीं मिलेगा।' : '')) },
      { n: '13', title: L('Leave when the owner is away', 'जब मालिक छुट्टी पर हों तब छुट्टी'),
        body: L('The owner can mark days on which they are away and staff cannot take leave. The app tells you when you apply. If you still take leave on such a day, ' + aw + '× the per-day rate is cut for it, also when you have paid offs left. Nothing else is cut for that day.',
          'मालिक ऐसे दिन तय कर सकते हैं जब वे खुद छुट्टी पर हों और कर्मचारी छुट्टी नहीं ले सकते। आवेदन करते समय ऐप आपको बताता है। अगर फिर भी उस दिन छुट्टी ली, तो एक दिन के वेतन का ' + aw + '× कटता है, चाहे सवेतन छुट्टियाँ बची हों। उस दिन के लिए और कुछ नहीं कटता।'),
        ex: L('1 day → ' + aw + ' × ₹400 = −' + money(aw * d) + '.', '1 दिन → ' + aw + ' × ₹400 = −' + money(aw * d) + '।') }
    ].concat(variable ? [
      { n: '14', title: L('Variable pay (for staff who have it)', 'वेरिएबल पे (जिन कर्मचारियों का है)'),
        body: L('Part of the pay can be variable: earned against a monthly target and paid every 3, 6 or 12 months, as set for each person. Leave and attendance rules apply to the fixed salary only. Reaching 80% of the target earns 80% of that month’s variable. Nothing is payable before a full year of service, and leaving without proper notice and handover forfeits whatever is still unpaid.',
          'वेतन का कुछ हिस्सा वेरिएबल हो सकता है: यह महीने के टारगेट पर कमाया जाता है और हर व्यक्ति के लिए तय किए अनुसार हर 3, 6 या 12 महीने में मिलता है। छुट्टी और हाज़िरी के नियम सिर्फ़ फ़िक्स्ड वेतन पर लागू होते हैं। टारगेट का 80% पूरा करने पर उस महीने के वेरिएबल का 80% मिलता है। एक साल की नौकरी पूरी होने से पहले कुछ नहीं मिलता, और ठीक से नोटिस और हैंडओवर दिए बिना छोड़ने पर जो बाकी है वह नहीं मिलता।'),
        ex: L('₹2,000 variable, 80% of target → ₹1,600 set aside.', '₹2,000 वेरिएबल, टारगेट का 80% → ₹1,600 जमा।') }
    ] : []);
  }

  function renderRules() {
    var rows = buildRules(Store.getPolicy()).map(function (r) {
      return '<div class="card rule"><div class="rule-num">' + r.n + '</div><div class="rule-body">' +
        '<div class="rule-title">' + esc(r.title) + '</div>' +
        '<div class="small" style="margin-top:3px">' + esc(r.body) + '</div>' +
        (r.ex ? '<div class="rule-ex">' + esc(I18N.t('e.g.') + ' ' + r.ex) + '</div>' : '') + '</div></div>';
    }).join('');
    app.innerHTML =
      appbar('Salary rules', { back: true }) +
      '<div class="screen">' +
      '<p class="small muted" style="margin-top:0">The rules used to calculate every salary. Edit the numbers and the whole book updates.</p>' +
      '<div class="btn-row"><button class="btn secondary" id="rEdit">' + U.icon('edit') + 'Edit rules</button><button class="btn" id="rDl">' + U.icon('download') + 'Download PDF</button></div>' +
      '<div style="height:14px"></div>' + rows +
      '<div class="small muted" style="text-align:center;margin-top:6px">Staff Salary &amp; Off Policy</div>' +
      (Biz.ctx().role === 'owner' ? '<div class="card" style="margin-top:14px"><h2>Rule book for staff</h2>' +
        '<p class="small muted" style="margin-top:0">Staff read these rules, your shop timings and the notice to staff in Hindi or English for at least 2 minutes, and accept them before they can join.</p>' +
        field('Your own rules (optional)', '<textarea id="rExtra" rows="6" maxlength="3000" placeholder="e.g. Wear the uniform. Phones stay in the locker during work.">' + esc((Biz.cache.biz && Biz.cache.biz.rulesExtra) || '') + '</textarea>',
          'Write them in the language your staff read best.') +
        '<div class="err" id="rErr"></div>' +
        '<div class="btn-row"><button class="btn ghost" id="rPrev">' + U.icon('eye') + 'See it as staff do</button><button class="btn" id="rSave">Save</button></div></div>' : '') +
      '</div>';
    wireBar();
    $('#rDl').addEventListener('click', downloadRulesPDF);
    if ($('#rSave')) {
      $('#rSave').addEventListener('click', function () {
        var text = $('#rExtra').value.trim(), btn = $('#rSave'); U.busy(btn, true);
        Biz.updateBusiness({ rulesExtra: text }).then(function () {
          if (Biz.cache.biz) Biz.cache.biz.rulesExtra = text;
          Biz.publishRulebook();
          toast(I18N.t('Saved: staff see it in the rule book')); U.busy(btn, false);
        }).catch(function (err) { $('#rErr').textContent = U.errText(err); U.busy(btn, false); });
      });
      $('#rPrev').addEventListener('click', function () {
        openModal('Rule book', Staff.ruleBookHTML(Object.assign(Biz.rulebookData(), { extra: $('#rExtra').value.trim() }), { preview: true }) +
          '<button class="btn" id="rbClose">Close</button>', function () { $('#rbClose').addEventListener('click', closeModal); });
      });
    }
    $('#rEdit').addEventListener('click', function () { policyModal(function () { renderRules(); }); });
  }

  function policyModal(after) {
    var p = Store.getPolicy(), D = Store.DEFAULT_POLICY, lates = Biz.settings().lateRule, lateN = lates.length ? lates[lates.length - 1].n : 0;
    var startsOn = Rules.withLateRule(lates, Biz.today(), 1, 0).pop().from;
    openModal('Edit salary rules', '' +
      field('Free offs (leaves) allowed per month', '<input id="poFree" type="number" min="0" step="1" value="' + p.freeOffs + '" />') +
      field('Most offs in one week', '<input id="poWeek" type="number" inputmode="numeric" min="0" max="7" step="1" value="' + p.weekCap + '" />',
        '0 = no limit. The week is Sunday to Saturday, and the weekly off counts as one. If someone asks for more, you see it on the request and decide.') +
      field('Reward when NO leave taken (× the free offs)', '<input id="poNl" type="number" min="0" step="0.5" value="' + p.noLeaveMultiplier + '" />') +
      field('Reward per unused leave (× a day)', '<input id="poUr" type="number" min="0" step="0.5" value="' + p.unusedRate + '" />') +
      field('Cut per informed leave over the limit (× a day)', '<input id="poOl" type="number" min="0" step="0.5" value="' + p.overLimitRate + '" />') +
      field('Paid offs start shrinking after (leaves)', '<input id="poCs" type="number" min="0" step="1" value="' + p.offsCutStart + '" />') +
      field('No paid offs left at (leaves)', '<input id="poGa" type="number" min="0" step="1" value="' + p.offsGoneAt + '" />') +
      field('Cut per uninformed leave (× the days taken)', '<input id="poUi" type="number" min="0" step="0.5" value="' + p.uninformedRate + '" />') +
      field('Cut per leave while the owner is away (× a day)', '<input id="poAw" type="number" min="0" step="0.5" value="' + p.ownerAwayRate + '" />',
        'For staff who still take leave on days you marked as “no leave” in Shop settings → My leave. It is always cut, also when they have free offs left, and nothing else is cut for that day.') +
      field('Late days in a month that make a half-day leave', '<input id="poLate" type="number" inputmode="numeric" min="0" max="31" step="1" value="' + lateN + '" />',
        '0 = coming late does not cut pay. Late means more than ' + Biz.settings().lateGraceMin + ' minutes after the shift starts (Shop settings → Late after). The first of those days becomes the half day. A change counts from ' + U.fmtDate(startsOn) + '. A day you set to Present yourself is not counted.') +
      field('Advance limit (% of monthly salary)', '<input id="poAdv" type="number" inputmode="numeric" min="0" max="100" step="5" value="' + p.advancePct + '" />') +
      '<div class="hint" id="poPrev"></div>' +
      '<button class="btn ghost sm" id="poReset" style="width:auto;margin:4px 0 12px">Reset to defaults</button>' +
      '<div class="err" id="poErr" role="alert"></div><div class="btn-row"><button class="btn ghost" id="poCancel">Cancel</button><button class="btn" id="poSave">Save rules</button></div>',
      function () {
        function v(id) { var n = parseFloat($(id).value); return isFinite(n) ? Math.max(0, n) : 0; }
        function prev() {
          var c = function (n) { return Math.round(Salary.offsBreakdown(n, v('#poFree'), v('#poCs'), v('#poGa')).unpaid * v('#poOl') * 100) / 100; };
          $('#poPrev').innerHTML = 'On ₹12,000/mo (₹400/day): no leave all month → <strong>+' + money(v('#poFree') * 400 * v('#poNl')) +
            '</strong>; one full-day uninformed → <strong>−' + money(v('#poUi') * 400) + '</strong> extra; advance limit → <strong>' + money(120 * Math.min(100, v('#poAdv'))) + '</strong>.<br>Days cut for ' +
            [5, 6, 7, 8].map(function (n) { return n + ' leaves: <strong>' + c(n) + '</strong>'; }).join(', ') + '.';
        }
        ['#poFree', '#poNl', '#poUr', '#poOl', '#poCs', '#poGa', '#poUi', '#poAdv'].forEach(function (s) { $(s).addEventListener('input', prev); });
        prev();
        $('#poReset').addEventListener('click', function () {
          $('#poFree').value = D.freeOffs; $('#poWeek').value = D.weekCap; $('#poNl').value = D.noLeaveMultiplier; $('#poUr').value = D.unusedRate;
          $('#poCs').value = D.offsCutStart; $('#poGa').value = D.offsGoneAt; $('#poUi').value = D.uninformedRate; $('#poAw').value = D.ownerAwayRate; $('#poOl').value = D.overLimitRate; $('#poLate').value = 0; $('#poAdv').value = D.advancePct; prev();
        });
        $('#poCancel').addEventListener('click', closeModal);
        $('#poSave').addEventListener('click', function () {
          var btn = this, n = Math.min(31, Math.round(v('#poLate')));
          // The late rule is kept online with the shop's settings, dated, so that worked days never change
          var saved = n === lateN ? Promise.resolve() : Biz.updateSettings({ lateRule: Rules.withLateRule(lates, Biz.today(), n, Biz.settings().lateGraceMin) });
          U.busy(btn, true);
          // with no internet it is on its way: no need to wait here
          Promise.race([saved, new Promise(function (r) { setTimeout(r, 2500); })]).then(function () {
            Store.setPolicy({ freeOffs: v('#poFree'), weekCap: Math.min(7, Math.round(v('#poWeek'))), noLeaveMultiplier: v('#poNl'), unusedRate: v('#poUr'), overLimitRate: v('#poOl'), offsCutStart: v('#poCs'), offsGoneAt: v('#poGa'), uninformedRate: v('#poUi'), ownerAwayRate: v('#poAw'), advancePct: Math.min(100, v('#poAdv')) });
            Biz.publishRulebook(); // staff see the new numbers in the rule book
            closeModal(); toast('Rules updated'); if (after) after();
          }).catch(function (e) { U.busy(btn, false); $('#poErr').textContent = U.errText(e); });
        });
      });
  }

  // The PDF library (360 KB) is read only when the first PDF is made, so the app opens faster
  var pdfLib = null;
  function loadPdfLib(fn, args) {
    if (!pdfLib) pdfLib = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'vendor/jspdf.umd.min.js';
      s.onload = function () { resolve(); };
      s.onerror = function () { pdfLib = null; s.remove(); reject(new Error('not loaded')); };
      document.head.appendChild(s);
    });
    pdfLib.then(function () {
      if (window.jspdf && window.jspdf.jsPDF) fn.apply(null, args); else toast('PDF library not loaded');
    }, function () { toast('PDF library not loaded'); });
  }

  function downloadRulesPDF() {
    if (!(window.jspdf && window.jspdf.jsPDF)) { loadPdfLib(downloadRulesPDF, arguments); return; }
    try {
      var jsPDF = window.jspdf.jsPDF;
      var doc = new jsPDF({ unit: 'pt', format: 'a4' });
      var W = doc.internal.pageSize.getWidth();
      var M = 48, y = 66;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(47, 85, 228);
      doc.text('Staff Salary & Off Policy', M, y); y += 12;
      doc.setDrawColor(47, 85, 228); doc.setLineWidth(2); doc.line(M, y, W - M, y); y += 26;
      buildRules(Store.getPolicy(), { lang: 'en' }).forEach(function (r) {
        if (y > 770) { doc.addPage(); y = 66; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(47, 85, 228);
        var head = doc.splitTextToSize(r.n + '.  ' + r.title, W - 2 * M);
        doc.text(head, M, y); y += head.length * 15 + 2;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(11, 23, 54);
        var lines = doc.splitTextToSize(r.body, W - 2 * M);
        doc.text(lines, M, y); y += lines.length * 13 + 2;
        if (r.ex) {
          doc.setFont('helvetica', 'italic'); doc.setTextColor(91, 102, 130);
          var el = doc.splitTextToSize('e.g. ' + r.ex, W - 2 * M);
          doc.text(el, M, y); y += el.length * 12;
        }
        y += 14;
      });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(122, 132, 156);
      doc.text('Generated by StaffKart · ' + pdfDate(todayISO()), M, 815);
      savePdf(doc, 'salary-rules.pdf');
    } catch (e) { console.error(e); toast('Could not create the PDF'); }
  }

  // Days worked in a saved month; months saved before this was recorded were full months
  function daysOf(m) { return m.workedDays != null && m.workedDays !== '' ? +m.workedDays : 30; }

  // A name as part of a file name: no characters that file systems refuse or read as folders
  // ("Ramesh S/O Suresh" would otherwise point into a folder "Ramesh S" that does not exist)
  function fileSafe(name) {
    return String(name == null ? '' : name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, '_')
      .replace(/[-_]{2,}/g, '_').replace(/^[-_.]+|[-_.]+$/g, '').slice(0, 60) || 'staff';
  }

  // jsPDF's built-in fonts have Latin letters only: a name in Hindi (or any other script) would print as
  // garbage. Such text is drawn with the phone's own fonts on a canvas and put in the PDF as a picture.
  // Text wider than maxWidth is made smaller to fit.
  function pdfText(doc, text, x, y, o) {
    text = String(text == null ? '' : text);
    var maxW = o.maxWidth || Infinity;
    if (!/[^\u0000-\u00ff]/.test(text)) {
      var size = o.size;
      doc.setFontSize(size);
      while (size > 7 && doc.getTextWidth(text) > maxW) { size -= 0.5; doc.setFontSize(size); }
      doc.text(text, x, y);
      doc.setFontSize(o.size);
      return;
    }
    var scale = 4, px = Math.round(o.size * scale);
    var font = (o.bold ? '600 ' : '400 ') + px + 'px Hind, sans-serif';
    var c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = font;
    var mt = g.measureText(text);
    var asc = Math.ceil(mt.actualBoundingBoxAscent || px * 0.8), desc = Math.ceil(mt.actualBoundingBoxDescent || px * 0.3);
    c.width = Math.ceil(mt.width) + 4; c.height = asc + desc + 4;
    g = c.getContext('2d'); g.font = font; g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgb(' + (o.rgb || [0, 0, 0]).join(',') + ')';
    g.fillText(text, 2, asc + 2);
    var w = c.width / scale, k = Math.min(1, maxW / w);
    doc.addImage(c.toDataURL('image/png'), 'PNG', x - 2 / scale * k, y - (asc + 2) / scale * k, w * k, c.height / scale * k);
  }

  function savePdf(doc, filename) {
    var isNative = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform();
    if (isNative && Capacitor.Plugins && Capacitor.Plugins.Filesystem) {
      var base64 = doc.output('datauristring').split(',')[1];
      toast('Preparing PDF…');
      shareFile({ path: filename, data: base64 }, { title: filename.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ') }, 'Could not save the PDF');
    } else {
      doc.save(filename);
      toast('PDF downloaded');
    }
  }

  // Staff see their own payslips in the app unless the owner turns it off in Settings
  function sharingPayslips() { var m = Store.db().meta || {}; return m.sharePayslips !== false; }
  // Settings: share every saved payslip of everyone now / stop sharing (removes them). Directory keeps them in step from then on
  function shareAllPayslips(on) {
    Biz.slipsForget(); // what the cloud has is read again
    if (on) return Directory.syncAll().catch(function () { return false; });
    var jobs = [];
    Store.listEmployees().forEach(function (emp) { (emp.months || []).forEach(function (mm) { jobs.push(Biz.removePayslip(emp.id, mm.payDate)); }); });
    return Promise.all(jobs);
  }

  // Full payslip PDF for a saved month (uses "Rs" — the built-in PDF font lacks the ₹ glyph).
  function payslipPDF(emp, m) {
    if (!(window.jspdf && window.jspdf.jsPDF)) { loadPdfLib(payslipPDF, arguments); return; }
    function rs(n) { return 'Rs ' + Math.round(+n || 0).toLocaleString('en-IN'); }
    try {
      var jsPDF = window.jspdf.jsPDF;
      var doc = new jsPDF({ unit: 'pt', format: 'a4' });
      var W = doc.internal.pageSize.getWidth(), M = 44, colR = W / 2 + 10;
      var perDay = Math.round((m.monthlySalary || 0) / 30);
      var monthName = pdfMonth(salaryMonthForPayDate(m.payDate));
      var base = Math.round((m.grossEarned || 0) - (m.unusedBonus || 0) - (m.variablePayout || 0));

      doc.setFillColor(47, 85, 228); doc.rect(0, 0, W, 88, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(19);
      doc.text('SALARY SLIP', M, 42);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(12); doc.text(monthName, M, 64);
      doc.setFontSize(10); doc.text('StaffKart', W - M, 42, { align: 'right' });

      var y = 118;
      function pair(l1, v1, l2, v2) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(91, 102, 130);
        doc.text(l1, M, y); if (l2) doc.text(l2, colR, y);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(11, 23, 54);
        var val = { size: 11, bold: true, rgb: [11, 23, 54] };
        pdfText(doc, v1, M, y + 14, Object.assign({ maxWidth: colR - M - 12 }, val));
        if (l2) pdfText(doc, v2, colR, y + 14, Object.assign({ maxWidth: W - M - colR }, val));
        y += 40;
      }
      pair('Employee', emp.name, 'Pay date', pdfDate(m.payDate));
      pair('Attendance period', pdfDate(m.periodStart) + '  to  ' + pdfDate(m.periodEnd), 'Days worked', String(daysOf(m)));
      pair(m.variablePay > 0 ? 'Fixed salary' : 'Monthly salary', rs(m.monthlySalary), 'Per day (/30)', rs(perDay));

      function section(t) { doc.setDrawColor(227, 231, 240); doc.line(M, y, W - M, y); y += 18; doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(47, 85, 228); doc.text(t, M, y); y += 18; doc.setTextColor(11, 23, 54); }
      function line(label, val, neg) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(51, 64, 95);
        doc.text(label, M + 4, y);
        doc.setFont('helvetica', 'bold'); doc.setTextColor(neg ? 194 : 10, neg ? 38 : 122, neg ? 31 : 66);
        doc.text((neg ? '- ' : '') + rs(val), W - M, y, { align: 'right' }); y += 18;
      }

      section('Leaves');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(11, 23, 54);
      doc.text('Informed:  ' + (m.informedFull || 0) + ' full, ' + (m.informedHalf || 0) + ' half', M + 4, y);
      doc.text('Uninformed:  ' + (m.uninformedFull || 0) + ' full, ' + (m.uninformedHalf || 0) + ' half', colR, y); y += 24;
      if (m.awayFull || m.awayHalf) { doc.text('While the owner was away:  ' + (m.awayFull || 0) + ' full, ' + (m.awayHalf || 0) + ' half', M + 4, y - 6); y += 12; }

      section('Earnings');
      line('Base pay (' + daysOf(m) + ' days)', base);
      if (m.unusedBonus > 0) line(m.bonusType === 'double' ? 'No-leave reward' : 'Unused-leave reward', m.unusedBonus);
      if (m.variablePayout > 0) line('Variable pay released', m.variablePayout);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(11, 23, 54);
      doc.text('Gross earned', M + 4, y); doc.text(rs(m.grossEarned), W - M, y, { align: 'right' }); y += 24;

      section('Deductions');
      if (m.informedExtraCut > 0) line('Extra offs cut', m.informedExtraCut, true);
      if (m.uninformedPenalty > 0) line('Uninformed leave penalty', m.uninformedPenalty, true);
      if (m.awayCut > 0) line('Leave while the owner was away', m.awayCut, true);
      if (m.advanceAdjust > 0) line('Advance adjusted', m.advanceAdjust, true);
      if (!(m.awayCut > 0) && !(m.informedExtraCut > 0) && !(m.uninformedPenalty > 0) && !(m.advanceAdjust > 0)) { doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(91, 102, 130); doc.text('None', M + 4, y); y += 18; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(11, 23, 54);
      doc.text('Total deductions', M + 4, y); doc.text(rs(m.totalDeductions), W - M, y, { align: 'right' }); y += 24;

      section('Advance');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(11, 23, 54);
      doc.text('Adjusted this month:  ' + rs(m.advanceAdjust || 0), M + 4, y); y += 16;
      doc.text('Pending advance (carry-forward):  ' + rs(m.carryForward || 0), M + 4, y); y += 22;

      if (m.variablePay > 0) {
        var vEarned = m.variableEarned != null ? m.variableEarned : Salary.variableEarned(m.variablePay, m.targetPct);
        section('Variable pay');
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(11, 23, 54);
        doc.text('Target achieved:  ' + (m.targetPct != null ? m.targetPct : 0) + '%   Earned:  ' + rs(vEarned) + '  of  ' + rs(m.variablePay), M + 4, y); y += 16;
        doc.text(m.variablePaidOut ? 'Paid out' + (m.variablePaidAt ? ' on ' + pdfDate(String(m.variablePaidAt).slice(0, 10)) : '') + '.'
          : 'Set aside, not part of this month’s pay. Paid ' + (CYCLE_LABEL[m.payoutCycle] || CYCLE_LABEL.quarterly).toLowerCase() + ' after a full year of service.', M + 4, y); y += 22;
      }

      // Net box
      y += 6; doc.setFillColor(m.withheld ? 214 : 47, m.withheld ? 45 : 85, m.withheld ? 45 : 228);
      doc.roundedRect(M, y, W - 2 * M, 46, 6, 6, 'F');
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold');
      doc.setFontSize(12); doc.text(m.withheld ? 'WITHHELD (no notice / handover)' : 'NET PAYABLE', M + 16, y + 28);
      doc.setFontSize(18); doc.text(rs(m.withheld ? 0 : m.netPay), W - M - 16, y + 29, { align: 'right' });
      y += 66;

      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(51, 64, 95);
      doc.text('Payment status:  ' + normPaid(m.paidStatus), M, y); y += 20;
      doc.setFontSize(8.5); doc.setTextColor(122, 132, 156);
      doc.text('Generated by StaffKart on ' + pdfDate(todayISO()) + '. Amounts in INR (Rs).', M, 812);

      savePdf(doc, 'payslip-' + fileSafe(emp.name) + '-' + salaryMonthForPayDate(m.payDate) + '.pdf');
    } catch (e) { console.error(e); toast('Could not create the payslip'); }
  }

  // What people wrote stands in rows of its own, so that a name in Hindi can be drawn (pdfText)
  function letterPDF(e, kind, by) {
    if (!(window.jspdf && window.jspdf.jsPDF)) { loadPdfLib(letterPDF, arguments); return; }
    try {
      var doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' }), biz = Biz.cache.biz || {}, name = biz.name || Biz.savedBizName(), t = Biz.today();
      var W = doc.internal.pageSize.getWidth(), M = 60, wide = W - 2 * M, y = 74, ink = [11, 23, 54], soft = [91, 102, 130];
      var gone = e.status === 'exited' || (e.lastWorkingDay && e.lastWorkingDay < t), pay = letterPay(e), set = Biz.settings();
      var rs = function (n) { return 'Rs ' + Math.round(+n || 0).toLocaleString('en-IN'); };
      var put = function (text, x, size, bold, rgb, max) {
        doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setTextColor(rgb[0], rgb[1], rgb[2]);
        pdfText(doc, text, x, y, { size: size, bold: bold, rgb: rgb, maxWidth: max || wide });
      };
      var para = function (text) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(11.5); doc.setTextColor(ink[0], ink[1], ink[2]);
        doc.splitTextToSize(text, wide).forEach(function (l) { doc.text(l, M, y); y += 17; });
        y += 9;
      };
      var row = function (label, value) { if (!value) return; put(label, M, 10.5, false, soft); put(value, M + 150, 11.5, true, ink, wide - 150); y += 23; };

      put(name, M, 20, true, ink); y += 18;
      var place = [biz.address, biz.city].filter(Boolean).join(', ');
      if (place) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        (/[^\u0000-\u00ff]/.test(place) ? [place] : doc.splitTextToSize(place, wide)).slice(0, 3).forEach(function (l) { put(l, M, 10, false, soft); y += 14; });
      }
      doc.setDrawColor(190, 198, 216); doc.line(M, y, W - M, y); y += 30;
      put('Date: ' + pdfDate(t), M, 11, false, ink); y += 40;
      put(kind === 'join' ? 'JOINING LETTER' : kind === 'exp' ? 'EXPERIENCE LETTER' : 'SALARY CERTIFICATE', M, 15, true, ink); y += 32;
      if (kind !== 'join') { put('To whom it may concern', M, 11.5, false, ink); y += 28; }
      para(kind === 'join' ? 'We are pleased to confirm your job with us. These are your terms of work:'
        : gone ? 'This is to certify that the person named below worked with us.' : 'This is to certify that the person named below works with us.');
      row('Name', e.name); row('Job title', e.jobTitle);
      row(kind === 'join' ? 'Joining date' : gone ? 'Worked from' : 'Working since', pdfDate(e.joiningDate));
      if (kind !== 'join' && e.lastWorkingDay) row(gone ? 'Worked until' : 'Last working day', pdfDate(e.lastWorkingDay));
      if (kind !== 'exp') {
        row((gone ? 'Last ' : '') + (pay.hasVariable ? (gone ? 'fixed' : 'Fixed') : (gone ? 'monthly' : 'Monthly')) + ' salary', rs(pay.fixed) + (pay.hasVariable ? ' a month' : ''));
        if (pay.hasVariable) row('Variable pay', 'Up to ' + rs(pay.variable) + ' a month, by target');
      }
      if (kind === 'join') {
        row('Salary paid on', 'Day ' + (e.payableDay || 10) + ' of the next month');
        row('Working hours', U.fmtHM(e.shiftStart || set.openTime) + ' to ' + U.fmtHM(e.shiftEnd || set.closeTime));
        row('Weekly off', e.weekOffDay == null || e.weekOffDay === '' ? 'No fixed day' : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][+e.weekOffDay]);
      }
      y += 12;
      para(kind === 'join' ? 'We welcome you and wish you success in your work with us.' : kind === 'exp' ? 'We wish them success in their future work.' : 'This certificate is given at the request of the employee.');
      y += 14; put('For ' + name, M, 11.5, true, ink); y += 78; // room for a signature and a stamp
      doc.line(M, y - 14, M + 190, y - 14); put(by, M, 11.5, true, ink, 190); y += 16; put('Authorised signatory', M, 10, false, soft);
      if (kind === 'join') {
        var x = W - M - 190; y -= 16; doc.line(x, y - 14, W - M, y - 14);
        put(e.name, x, 11.5, true, ink, 190); y += 16; put('Signature of employee', x, 10, false, soft);
      }
      savePdf(doc, { join: 'joining-letter', exp: 'experience-letter', salary: 'salary-certificate' }[kind] + '-' + fileSafe(e.name) + '.pdf');
    } catch (err) { console.error(err); toast('Could not create the letter'); }
  }

  // Manual backup: on the phone, open the share sheet (pick Google Drive); on web, download.
  function backupToDrive() {
    var json = Store.exportJSON();
    var filename = 'staffkart-backup-' + todayISO() + '.json';
    var isNative = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform();
    if (isNative && Capacitor.Plugins && Capacitor.Plugins.Filesystem) {
      toast('Preparing backup…');
      shareFile({ path: filename, data: json, encoding: 'utf8' }, { title: 'StaffKart backup', text: 'Choose Google Drive to save it' }, 'Backup share failed');
    } else {
      downloadText(json, filename, 'application/json');
      toast('Backup downloaded');
    }
  }
  function downloadText(text, filename, mime) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = filename; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ================= PAYROLL (calculate everyone at once) =================
  function prevMonthYM() {
    var d = new Date(), y = d.getFullYear(), m = d.getMonth(); // 0-11 = current month
    if (m === 0) { y--; m = 11; } else { m--; }
    return y + '-' + String(m + 1).padStart(2, '0');
  }

  // Last month's salaries: how many people have one, and how many are not marked as paid yet
  function salaryDue() {
    var ym = prevMonthYM(), out = { month: monthLabel(ym), people: 0, left: 0 };
    Store.listEmployees().forEach(function (e) {
      var payDate = payDateForSalaryMonth(ym, e.payableDay), m = (e.months || []).filter(function (x) { return x.payDate === payDate; })[0];
      if (!m && !isFinalPay(e, payDate)) { // the same "not employed this month" as payrollCompute
        var p = Salary.derivePeriod(payDate);
        if (Salary.workedDaysFor({ periodStart: p.periodStart, periodEnd: p.periodEnd, joiningDate: e.joiningDate, lastWorkingDay: e.lastWorkingDay || null }).workedDays <= 0 ||
          (e.lastWorkingDay && e.lastWorkingDay <= p.periodEnd)) return;
      }
      out.people++;
      if (!m || (!m.withheld && normPaid(m.paidStatus) !== 'Paid')) out.left++;
    });
    return out;
  }
  async function payrollCompute(emp, ym, bulk) {
    var payDate = payDateForSalaryMonth(ym, emp.payableDay);
    var period = Salary.derivePeriod(payDate);
    var existing = (emp.months || []).filter(function (m) { return m.payDate === payDate; })[0];
    if (existing) return { emp: emp, payDate: payDate, existing: existing };
    // A last working day in this month (set ahead or already passed) makes this the final
    // settlement, which needs the notice, handover and variable pay checks of the calculator.
    // Checked first: a last day the 30-day period skips leaves the final month no worked days.
    if (isFinalPay(emp, payDate)) return { emp: emp, payDate: payDate, exitRow: true };
    var wd = Salary.workedDaysFor({ periodStart: period.periodStart, periodEnd: period.periodEnd, joiningDate: emp.joiningDate, lastWorkingDay: emp.lastWorkingDay || null });
    // (a last working day by this period's end that is not this month's was settled in an earlier one)
    if (wd.workedDays <= 0 || (emp.lastWorkingDay && emp.lastWorkingDay <= period.periodEnd)) return { emp: emp, payDate: payDate, skip: true, reason: 'Not employed this month' };
    var lc = Store.leaveCounts(emp, period.periodStart, period.periodEnd), source = 'log', notYet = 0, flags = null;
    if (Biz.hasAppData(emp)) {
      try {
        var all = bulk ? await bulk : null;
        var ev = await Biz.evaluate(emp, Biz.cache.staff[emp.id], period.periodStart, period.periodEnd,
          all ? { attendance: all.attendance(emp.id), leaves: all.leaves(emp.id) } : null);
        lc = ev.counts; source = 'app';
        notYet = (ev.stats.pending || 0) + (ev.stats.upcoming || 0);
        flags = ev.stats;
      } catch (err) { source = 'log-fallback'; }
    }
    var salary = Store.effectiveSalary(emp, period.periodEnd);
    var res = Salary.calculate({
      monthlySalary: salary, workedDays: wd.workedDays,
      informedDays: lc.informedFull + lc.informedHalf * 0.5,
      uninformedDays: lc.uninformedFull + lc.uninformedHalf * 0.5,
      awayDays: (lc.awayFull || 0) + (lc.awayHalf || 0) * 0.5,
      applyBonus: !wd.partial,
      advanceBroughtForward: Store.advanceOutstanding(emp), advanceAdjustThisMonth: 0,
      policy: Store.getPolicy()
    });
    return { emp: emp, payDate: payDate, period: period, wd: wd, lc: lc, salary: salary, res: res, source: source, notYet: notYet, flags: flags, varMonthly: Store.payParts(emp).variable };
  }

  // pct: the target achieved, for staff with variable pay
  function payrollSaveRow(r, pct) {
    var res = r.res;
    var snap = {
      payDate: r.payDate, periodStart: r.period.periodStart, periodEnd: r.period.periodEnd,
      monthlySalary: r.salary, workedDays: r.wd.workedDays,
      informedFull: r.lc.informedFull, informedHalf: r.lc.informedHalf,
      uninformedFull: r.lc.uninformedFull, uninformedHalf: r.lc.uninformedHalf,
      awayFull: r.lc.awayFull || 0, awayHalf: r.lc.awayHalf || 0, awayCut: res.awayCut,
      applyBonus: !r.wd.partial, advanceAdjust: 0,
      isExit: res.withheld, noticeProper: !!r.emp.noticeProper, paidStatus: 'Unpaid',
      netPay: res.netPay, netReleased: res.netReleased, grossEarned: res.grossEarned,
      unusedBonus: res.unusedBonus, informedExtraCut: res.informedExtraCut, uninformedPenalty: res.uninformedPenalty,
      totalDeductions: res.totalDeductions, withheld: res.withheld, carryForward: res.advance.carryForward, variablePayout: 0
    };
    if (r.varMonthly > 0) {
      snap.variablePay = r.varMonthly; snap.payoutCycle = Store.payParts(r.emp).cycle;
      snap.targetPct = pct; snap.variableEarned = Salary.variableEarned(r.varMonthly, pct);
    }
    Store.saveMonth(r.emp.id, snap);
  }

  // ================= SALARY: one month, everyone =================
  function isMonth(v) { return /^20\d\d-(0[1-9]|1[0-2])$/.test(v); }
  function monthPlus(ym, n) { var p = ym.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1 + n, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); }
  function netOf(m) { return m.withheld ? 0 : (m.netPay || 0); }
  function savedTotal(ym) {
    return Store.listEmployees().reduce(function (sum, e) {
      return sum + (e.months || []).reduce(function (t, m) { return salaryMonthForPayDate(m.payDate) === ym ? t + netOf(m) : t; }, 0);
    }, 0);
  }
  var payrollToken = 0, lastPay = { ym: '', total: 0, paid: 0 };
  function renderPayroll() {
    if (!state.payrollMonth) state.payrollMonth = prevMonthYM();
    var ym = state.payrollMonth, last = prevMonthYM(), end = ym > last || ym < monthPlus(last, -5) ? ym : last;
    var emps = Store.listEmployees();
    app.innerHTML = appbar('Salary') + '<div class="screen">' + (emps.length ? '<div class="card pay-top"><div class="row between"><span class="muted">Total for ' + monthLabel(ym) + '</span>' +
      '<label class="month-pick">' + U.icon('calendar') + '<input id="pMonth" type="month" aria-label="Choose another month" value="' + esc(ym) + '" /></label></div>' +
      '<div id="pSummary">' + U.skel('kpi') + '</div><div class="months" id="pMonths"></div></div><div id="pDo"></div><div id="pList"></div><div id="pReg"></div>'
      : '<div class="card">' + U.empty('users', 'No staff yet', 'Add your first employee: name, joining date and salary.') + ADD_BTN + '</div>') + '</div>';
    wireBar();
    if (!emps.length) return $('[data-act="add"]').addEventListener('click', addStaff);
    var pick = $('#pMonth'), show = function (m) { state.payrollMonth = m; state.payrollFilter = null; renderPayroll(); };
    // Safari and Firefox on a computer have no month picker, only a text box: it is shown there, and only a real month counts
    if (pick.type !== 'month') { pick.placeholder = 'YYYY-MM'; pick.parentNode.classList.add('typed'); }
    pick.addEventListener('change', function () { if (isMonth(this.value) && this.value <= todayISO().slice(0, 7)) show(this.value); else this.value = ym; });
    pick.addEventListener('click', function () { if (this.showPicker) try { this.showPicker(); } catch (e) { /* opens by itself */ } });
    function months(total) {
      var list = [], fresh = !drawn('pay' + end);
      for (var i = -5; i <= 0; i++) { var m = monthPlus(end, i); list.push({ m: m, sum: m === ym && total != null ? total : savedTotal(m) }); }
      var top = Math.max.apply(null, list.map(function (x) { return x.sum; }).concat(1));
      $('#pMonths').innerHTML = list.map(function (x, n) {
        return '<button data-month="' + x.m + '" aria-pressed="' + (x.m === ym) + '" aria-label="' + esc(monthLabel(x.m) + ', ' + money(x.sum)) + '"><i class="' + (fresh ? 'grow' : '') + '" style="height:' + Math.max(3, Math.max(0, x.sum) / top * 100).toFixed(1) + '%;animation-delay:' + n * 45 + 'ms"></i><span>' + U.MON[+x.m.slice(5) - 1] + '</span></button>';
      }).join('');
      $all('[data-month]').forEach(function (b) { b.addEventListener('click', function () { if (b.getAttribute('data-month') !== ym) show(b.getAttribute('data-month')); }); });
    }
    months(null);
    var my = ++payrollToken;
    // Everyone's attendance and leaves for the month in one read (see Biz.periodData)
    var from = null, to = null;
    emps.forEach(function (e) {
      if (!Biz.hasAppData(e)) return;
      var payDate = payDateForSalaryMonth(ym, e.payableDay);
      if ((e.months || []).some(function (m) { return m.payDate === payDate; })) return; // already calculated
      var pd = Salary.derivePeriod(payDate);
      if (!from || pd.periodStart < from) from = pd.periodStart;
      if (!to || pd.periodEnd > to) to = pd.periodEnd;
    });
    var bulk = from ? Biz.periodData(from, to) : null;
    if (bulk) bulk.catch(function () { /* each row says it could not be read */ });
    var slow = setTimeout(function () {
      if (my === payrollToken && state.route === 'payroll' && $('#pSummary') && !$('#pTotal')) {
        $('#pSummary').innerHTML = '<div class="empty small">Still counting app attendance (slow connection)…</div>';
      }
    }, 8000);
    Promise.all(emps.map(function (e) { return payrollCompute(e, ym, bulk); })).then(function (rows) {
      clearTimeout(slow);
      if (my !== payrollToken || state.route !== 'payroll') return;
      // How far each salary is. unread: staff on app attendance whose attendance could not be read (no
      // internet) are not counted or saved: without it their missed days and leaves are unknown, and the
      // pay would be wrong
      rows.forEach(function (r) {
        var m = r.existing;
        r.at = m ? (m.withheld ? 'held' : normPaid(m.paidStatus) === 'Paid' ? 'paid' : 'due') : r.skip ? 'skip' : r.exitRow ? 'final' : r.source === 'log-fallback' ? 'unread' : 'new';
        r.net = m ? netOf(m) : r.at === 'new' ? r.res.netPay : 0;
      });
      function at() { var k = [].slice.call(arguments); return rows.filter(function (r) { return k.indexOf(r.at) >= 0; }); }
      function sum(list) { return list.reduce(function (t, r) { return t + r.net; }, 0); }
      var todo = at('new'), due = at('due'), waiting = at('unread').length, finals = at('final').length, paid = sum(at('paid')), total = sum(rows);
      // The figures move on from what the screen showed before
      var same = lastPay.ym === ym, was = same ? lastPay : { total: lastPay.total, paid: 0 }, part = function (p, t) { return t > 0 ? Math.max(0, Math.min(100, p / t * 100)) : 0; };
      lastPay = { ym: ym, total: total, paid: paid };
      $('#pSummary').innerHTML = '<div class="fig" id="pTotal"></div><div class="paidbar' + (total > 0 ? '' : ' none') + '"><i style="width:' + part(was.paid, was.total) + '%"></i></div>' +
        '<div class="pay-legend"><span class="ok">Paid ' + money(paid) + '</span><span class="due">To pay ' + money(total - paid) + '</span></div>';
      U.roll($('#pTotal'), was.total, total);
      var bar = $('.paidbar i'); bar.offsetWidth; bar.style.width = part(paid, total) + '%'; // read first, so that the change is seen moving
      months(total);
      var names = function (n, one, many) { return n === 1 ? one : many; };
      $('#pDo').innerHTML =
        (waiting ? '<div class="card warn" id="pUnread">App attendance of ' + waiting + ' staff could not be read (no internet), so their salary is not worked out here yet. Open this page again when the phone is online.</div>' : '') +
        (finals ? '<div class="card warn" id="pFinals">' + finals + ' final settlement' + names(finals, '', 's') + ' this month (last working day in this period): work ' + names(finals, 'it', 'them') + ' out below.</div>' : '') +
        (todo.length ? '<button class="btn" id="pSaveAll">Calculate &amp; save ' + todo.length + names(todo.length, ' salary', ' salaries') + '</button>' : '') +
        (due.length ? '<button class="btn' + (todo.length ? ' secondary' : '') + '" id="pPay">' + (due.length === 1 ? 'Mark ' + esc(due[0].emp.name) + ' as paid' : 'Mark ' + due.length + ' people as paid') + '</button>' : '') +
        (!todo.length && !due.length && !waiting && !finals && at('paid').length ? '<div class="card done"><span class="tick">' + U.icon('check') + '</span><div><strong>Everyone is paid</strong><div class="small muted">Their payslips are saved.</div></div></div>' : '');
      var GROUPS = [['all', 'All', rows], ['new', 'To work out', at('new', 'unread', 'final')], ['due', 'To pay', due], ['paid', 'Paid', at('paid')]];
      function drawList() {
        var on = GROUPS.filter(function (g) { return g[0] === state.payrollFilter && g[2].length; })[0] || GROUPS[0];
        var cuts = on[2].some(function (r) { return cutOf(r) > 0 || advOf(r) > 0; });
        $('#pList').innerHTML = (rows.length > 1 ? U.chips(GROUPS.map(function (g) { return [g[0], g[1], g[2].length]; }), on[0]) : '') + '<div class="card list pay-list">' + on[2].map(payRow).join('') + '</div>' +
          (cuts ? '<div class="pay-key"><span class="k-net">Goes to them</span><span class="k-cut">Cut for leave</span><span class="k-adv">Advance taken back</span></div>' : '');
        U.onChip($('#pList'), function (f) { state.payrollFilter = f; drawList(); });
        $all('[data-popen]').forEach(function (b) {
          b.addEventListener('click', function () {
            var e = Store.getEmployee(b.getAttribute('data-popen'));
            go('emp', { empId: e.id, tab: 'calculate', calcPayDate: payDateForSalaryMonth(ym, e.payableDay) });
          });
        });
        $all('[data-slip]').forEach(function (b) {
          b.addEventListener('click', function () { var e = Store.getEmployee(b.getAttribute('data-slip')); go('slip', { empId: e.id, slipDate: payDateForSalaryMonth(ym, e.payableDay) }); });
        });
        $all('[data-ptarget]').forEach(function (el) { el.value = pcts[el.getAttribute('data-ptarget')] || ''; el.addEventListener('change', function () { pcts[el.getAttribute('data-ptarget')] = el.value; }); });
      }
      var pcts = {}, sure = false; // the target chosen for each person with variable pay; sure: save although days wait for an answer
      drawList();
      var ready = registerOf(ym).length, left = at('new', 'unread', 'final').length;
      $('#pReg').innerHTML = ready ? '<button class="btn ghost" id="pCsv" style="margin-top:12px">' + U.icon('download') + 'Salary register for Excel</button>' +
        (left ? '<div class="hint" id="pRegLeft">' + (left === 1 ? '1 salary is not worked out yet and is not in it.' : left + ' salaries are not worked out yet and are not in it.') + '</div>' : '') : '';
      if (ready) $('#pCsv').addEventListener('click', function () { salaryRegister(ym); });
      if ($('#pPay')) $('#pPay').addEventListener('click', function () { payModal(due.map(function (r) { return { emp: r.emp, m: r.existing }; })); });
      if ($('#pSaveAll')) $('#pSaveAll').addEventListener('click', function () {
        var none = todo.filter(function (r) { return r.varMonthly > 0 && !pcts[r.emp.id]; })[0];
        if (none) {
          state.payrollFilter = 'new'; drawList();
          toast('Choose the target ' + none.emp.name + ' achieved'); $('[data-ptarget="' + none.emp.id + '"]').focus(); return;
        }
        var open = todo.reduce(function (t, r) { return t + ((r.flags && r.flags.decide) || 0); }, 0);
        if (open && !sure) return askNoOut(open, function () { sure = true; if ($('#pSaveAll')) $('#pSaveAll').click(); });
        todo.forEach(function (r) { payrollSaveRow(r, r.varMonthly > 0 ? +pcts[r.emp.id] : undefined); });
        toast('Saved ' + todo.length + names(todo.length, ' salary', ' salaries')); state.payrollFilter = null; renderPayroll();
      });
    }).catch(function (err) { clearTimeout(slow); if ($('#pSummary')) $('#pSummary').innerHTML = '<div class="err">' + esc(U.errText(err)) + '</div>'; });
  }
  // The saved salaries of one month, as on the payslips: [{ e, m }]
  function registerOf(ym) {
    var out = [];
    Store.listEmployees().forEach(function (e) { (e.months || []).forEach(function (m) { if (salaryMonthForPayDate(m.payDate) === ym) out.push({ e: e, m: m }); }); });
    return out;
  }
  function salaryRegister(ym) {
    var tr = function (s) { return I18N.t(s); }, n = function (v) { return Salary.round2(+v || 0); };
    var COLS = [['Name', function (m, e) { return e.name; }], ['From', function (m) { return m.periodStart; }], ['To', function (m) { return m.periodEnd; }], ['Days worked', daysOf],
      ['Monthly salary', function (m) { return n(m.monthlySalary); }, 1],
      ['Informed leave days', function (m) { return n(m.informedFull) + n(m.informedHalf) / 2; }], ['Uninformed leave days', function (m) { return n(m.uninformedFull) + n(m.uninformedHalf) / 2; }], ['Leave days while the owner was away', function (m) { return n(m.awayFull) + n(m.awayHalf) / 2; }],
      ['Reward for unused leave', function (m) { return n(m.unusedBonus); }, 1], ['Variable pay released', function (m) { return n(m.variablePayout); }, 1], ['Gross earned', function (m) { return n(m.grossEarned); }, 1],
      ['Extra offs cut', function (m) { return n(m.informedExtraCut); }, 1], ['Uninformed leave penalty', function (m) { return n(m.uninformedPenalty); }, 1], ['Cut for leave while the owner was away', function (m) { return n(m.awayCut); }, 1], ['Advance adjusted', function (m) { return n(m.advanceAdjust); }, 1],
      ['Total deductions', function (m) { return n(m.totalDeductions); }, 1], ['Net pay', function (m) { return n(netOf(m)); }, 1], ['Advance still to pay back', function (m) { return n(m.carryForward); }, 1],
      ['Payment status', function (m) { return tr(m.withheld ? 'Withheld' : normPaid(m.paidStatus)); }], ['Pay date', function (m) { return m.payDate; }]];
    var rows = registerOf(ym).map(function (x) { return COLS.map(function (c) { return c[1](x.m, x.e); }); });
    var sums = COLS.map(function (c, i) { return i === 0 ? tr('Total') : c[2] ? n(rows.reduce(function (t, r) { return t + r[i]; }, 0)) : ''; });
    var text = Salary.csv([COLS.map(function (c) { return tr(c[0]); })].concat(rows, [sums])), filename = 'salary-register-' + ym + '.csv';
    if (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() && Capacitor.Plugins && Capacitor.Plugins.Filesystem) {
      shareFile({ path: filename, data: text, encoding: 'utf8' }, { title: filename }, 'Could not open the file');
    } else { downloadText(text, filename, 'text/csv'); toast('Salary register downloaded'); }
  }
  function cutOf(r) { var x = r.existing || r.res || {}; return (x.informedExtraCut || 0) + (x.uninformedPenalty || 0) + (x.awayCut || 0); }
  function advOf(r) { return (r.existing && r.existing.advanceAdjust) || 0; }
  var PAY_AT = { paid: ['Paid', 'green'], due: ['To pay', 'amber'], held: ['Withheld', 'red'], 'new': ['Not saved yet', 'muted'], 'final': ['Final settlement', 'amber'], unread: ['Not counted yet', 'amber'], skip: ['Not employed this month', 'muted'] };
  // Days someone never checked out: the owner is reminded before a salary is saved
  function noOutText(n) { return n === 1 ? '1 day has no check-out: choose what it counts as, or it is paid as a full day.' : n + ' days have no check-out: choose what they count as, or they are paid as full days.'; }
  function askNoOut(n, go) {
    U.confirmBox('Save without answering?', noOutText(n), 'Save as full days', false, 'Go back').then(function (ok) { if (ok) go(); });
  }
  function payRow(r) {
    var said = r.at === 'due' && normPaid(r.existing.paidStatus) === 'Partially paid' ? ['Partially paid', 'amber'] : PAY_AT[r.at], known = r.existing || r.at === 'new', more = '';
    var parts = [['k-net', r.net], ['k-cut', cutOf(r)], ['k-adv', advOf(r)]].filter(function (p) { return p[1] > 0; });
    var main = U.avatar(r.emp.name, Biz.face(r.emp.id)) + '<span class="pay-in"><b translate="no">' + esc(r.emp.name) + '</b>' +
      (known && parts.length ? '<span class="split" aria-hidden="true">' + parts.map(function (p) { return '<i class="' + p[0] + '" style="flex:' + p[1] + '"></i>'; }).join('') + '</span>' : '') + '</span>' +
      '<span class="pay-amt">' + (known ? '<b>' + money(r.net) + '</b>' : '') + '<small class="' + said[1] + '">' + said[0] + '</small></span>';
    if (r.at === 'skip') return '<div class="pay-row off"><div class="pay-main">' + main + '</div></div>';
    if (r.at === 'final') more = '<div class="small muted">Last working day ' + esc(fmtDate(r.emp.lastWorkingDay)) + ' is in this period. Tap to work out the final salary: it checks notice, handover and dues.</div>';
    if (r.at === 'unread') more = '<div class="small amber">App attendance could not be read (no internet). Their salary is worked out once it can be.</div>';
    if (r.at === 'new') {
      var lv = (r.lc.informedFull + r.lc.informedHalf * 0.5) + ' informed, ' + (r.lc.uninformedFull + r.lc.uninformedHalf * 0.5) + ' uninformed' + (r.lc.awayFull || r.lc.awayHalf ? ', ' + ((r.lc.awayFull || 0) + (r.lc.awayHalf || 0) * 0.5) + ' while you were away' : '');
      more = '<div class="small muted">Leave: ' + esc(lv) + (r.source === 'app' ? ' (from app attendance)' : ' (Leaves log)') + '</div>' +
        (r.flags && r.flags.waiting ? '<div class="small red">Check-in photos waiting for your answer: they may count as absent.</div>' : '') +
        (r.flags && r.flags.decide ? '<div class="small red">' + noOutText(r.flags.decide) + '</div>' : '') +
        (r.notYet ? '<div class="small amber">' + r.notYet + ' day' + (r.notYet === 1 ? '' : 's') + ' of this period still to come.</div>' : '') +
        (r.varMonthly > 0 ? '<label class="field" style="margin:10px 0 0"><span>Target achieved (variable ' + money(r.varMonthly) + ' a month)</span><select data-ptarget="' + r.emp.id + '"><option value="">Choose</option>' +
          [100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0].map(function (p) { return '<option value="' + p + '">' + p + '%</option>'; }).join('') + '</select></label>' : '');
    }
    return '<div class="pay-row"><button class="pay-main" ' + (r.existing ? 'data-slip' : 'data-popen') + '="' + r.emp.id + '">' + main + '</button>' + (more ? '<div class="pay-more">' + more + '</div>' : '') + '</div>';
  }

  // Marks saved salaries as paid, or back as they were. list: [{ emp, m }]
  function setPaid(list, was) {
    list.forEach(function (x, i) {
      var e = Store.getEmployee(x.emp.id), m = e && (e.months || []).filter(function (y) { return y.id === x.m.id; })[0];
      if (!m) return; // deleted since
      m.paidStatus = was ? was[i] : 'Paid'; Store.saveMonth(e.id, m);
    });
  }
  function markPaid(list) {
    var was = list.map(function (x) { return normPaid(x.m.paidStatus); });
    var again = function () { if (state.route === 'payroll' || state.route === 'slip') { var y = window.scrollY; render(); window.scrollTo(0, y); } };
    setPaid(list); again(); Device.joy();
    toast(list.length === 1 ? list[0].emp.name + ' is paid' : list.length + ' people are paid', function () { setPaid(list, was); again(); });
  }
  function payModal(list) {
    openModal('Mark as paid', '<p class="small muted" style="margin-top:0">StaffKart only keeps the record. You pay them yourself, by cash, UPI or bank.</p><div class="pay-list">' + list.map(function (x, i) {
      return '<label class="pay-main"><input type="checkbox" class="cb" checked data-pay="' + i + '" />' + U.avatar(x.emp.name, Biz.face(x.emp.id)) + '<span class="pay-in"><b translate="no">' + esc(x.emp.name) + '</b></span><span class="pay-amt"><b>' + money(netOf(x.m)) + '</b></span></label>';
    }).join('') + '</div><button class="btn" id="pyOk" style="margin-top:14px"></button>', function (m) {
      var boxes = $all('[data-pay]', m), ok = $('#pyOk'), chosen = function () { return list.filter(function (x, i) { return boxes[i].checked; }); };
      var count = function () { var c = chosen(); ok.disabled = !c.length; ok.textContent = 'Mark ' + money(c.reduce(function (t, x) { return t + netOf(x.m); }, 0)) + ' as paid'; };
      boxes.forEach(function (b) { b.addEventListener('change', count); });
      count();
      ok.addEventListener('click', function () { var c = chosen(); closeModal(); markPaid(c); });
    });
  }

  // ================= ONE PAYSLIP =================
  // A payslip that looks like a printed receipt, for the owner and in the staff app. now: 'Paid', 'To pay'…; how: ' print' or ' hit' (the stamp comes down)
  function slipHTML(name, shop, m, now, how) {
    var ln = function (label, v, cut) { return v > 0 ? '<div class="ln"><span>' + label + '</span><b>' + (cut ? '−' : '') + money(v) + '</b></div>' : ''; };
    var d = daysOf(m), off = function (full, half) { return (+full || 0) + (+half || 0) / 2; };
    return '<div class="slot"></div><div class="feed' + (how === ' print' ? how : '') + '"><div class="slip">' +
      '<h2 translate="no">' + esc(name) + '</h2><div class="small muted" translate="no">' + esc(shop || '') + '</div>' +
      '<div class="small muted">Salary for ' + monthLabel(salaryMonthForPayDate(m.payDate)) + '</div>' + (m.periodStart ? '<div class="small muted">' + fmtDate(m.periodStart) + ' → ' + fmtDate(m.periodEnd) + '</div>' : '') +
      '<div class="small muted">Leave: ' + off(m.informedFull, m.informedHalf) + ' informed, ' + off(m.uninformedFull, m.uninformedHalf) + ' uninformed' + (m.awayFull || m.awayHalf ? ', ' + off(m.awayFull, m.awayHalf) + ' while the owner was away' : '') + '</div><div style="height:14px"></div>' +
      (m.grossEarned != null ? ln(d === 1 ? 'Base pay, 1 day' : 'Base pay, ' + d + ' days', (m.grossEarned || 0) - (m.unusedBonus || 0) - (m.variablePayout || 0)) : ln('Monthly salary', m.monthlySalary)) +
      ln('Reward for leave not used', m.unusedBonus) + ln('Variable pay released', m.variablePayout) +
      ln('Extra offs cut', m.informedExtraCut, true) + ln('Uninformed leave penalty', m.uninformedPenalty, true) + ln('Leave while the owner was away', m.awayCut, true) + ln('Advance taken back', m.advanceAdjust, true) +
      '<div class="ln t"><b>' + now + '</b><span class="fig">' + money(netOf(m)) + '</span></div>' +
      (m.carryForward > 0 ? '<div class="small muted">Advance pending (carry-forward): ' + money(m.carryForward) + '</div>' : '') +
      (m.variablePay > 0 ? '<div class="small muted">Variable: ' + money(m.variableEarned != null ? m.variableEarned : Salary.variableEarned(m.variablePay, m.targetPct)) + ' earned at ' + (+m.targetPct || 0) + '% of target, ' + (m.variablePaidOut ? 'paid out' : 'set aside') + '</div>' : '') +
      (now === 'Paid' ? '<div class="stamp' + (how === ' hit' ? how : '') + '" aria-hidden="true">Paid</div>' : '') + '</div></div>';
  }
  function renderSlip() {
    var e = Store.getEmployee(state.empId), m = e && (e.months || []).filter(function (x) { return x.payDate === state.slipDate; })[0];
    if (!m) { state.route = 'payroll'; return renderPayroll(); } // deleted on the other phone
    var paid = !m.withheld && normPaid(m.paidStatus) === 'Paid', key = 'slip' + m.id, fresh = !drawn(key + paid), hit = fresh && paid && slipWas === key;
    slipWas = paid ? '' : key; // so that the stamp comes down only when it is marked here
    app.innerHTML = appbar('Payslip', { back: true }) + '<div class="screen">' + slipHTML(e.name, (Biz.cache.biz || {}).name || Biz.savedBizName(), m,
      m.withheld ? 'Withheld' : paid ? 'Paid' : normPaid(m.paidStatus) === 'Partially paid' ? 'Partially paid' : 'To pay', fresh && !hit ? ' print' : hit ? ' hit' : '') +
      (paid || m.withheld ? '' : '<button class="btn" id="slPay">Mark ' + money(netOf(m)) + ' as paid</button><div style="height:10px"></div>') +
      '<div class="btn-row"><button class="btn secondary" id="slPdf">' + U.icon('download') + 'Payslip PDF</button><button class="btn ghost" id="slEdit">' + U.icon('edit') + 'Edit</button></div></div>';
    wireBar();
    if ($('#slPay')) $('#slPay').addEventListener('click', function () { markPaid([{ emp: e, m: m }]); });
    $('#slPdf').addEventListener('click', function () { payslipPDF(e, m); });
    $('#slEdit').addEventListener('click', function () { go('emp', { empId: e.id, tab: 'calculate', editingMonthId: m.id, calcPayDate: m.payDate }); });
  }
  var slipWas = '';

  // ================= ROUTER =================
  var OWNER_ROUTES = {
    list: function () { Owner.renderHome(); }, staff: renderStaffList, empForm: renderEmpForm, emp: renderEmp, settings: renderSettings, rules: renderRules, payroll: renderPayroll, slip: renderSlip,
    leaveInbox: function () { Owner.renderInbox(); }, notices: function () { Owner.renderNotices(); }, today: function () { Owner.renderToday(); }, asks: function () { Owner.renderAsks(); }, shop: function () { Owner.renderShop(); },
    stores: function () { Owner.renderStores(); }, plan: function () { if (Billing.shown()) return Owner.renderPlan(); state.route = 'list'; Owner.renderHome(); }
  };
  var STAFF_ROUTES = {
    staffHome: function () { Staff.renderHome(); }, staffLeaves: function () { Staff.renderMyLeaves(); },
    staffAttendance: function () { Staff.renderMyAttendance(); }, staffPayslips: function () { Staff.renderPayslips(); }, staffSettings: function () { Staff.renderSettings(); },
    staffDetails: function () { Staff.renderDetails(); }, staffNotices: function () { Staff.renderNotices(); }
  };
  Object.assign(OWNER_ROUTES, Jobs.HIRE); // Jobs.SEEK is for anyone who is not an owner (renderRoute)

  function render() {
    if (state.route !== 'staffLeaves') Staff.leaveClosed();
    renderRoute(); syncNav(); bars();
    Device.secure(state.route === 'staffPayslips' || state.route === 'slip'); // no screenshots of anyone's pay (Android app)
    legalGate();
  }
  // Owners agree to the current Terms; staff read the notice to staff. Both are asked over the
  // first main screen and come back on the next screen until answered.
  var GATED = { list: 1, notices: 1, staffNotices: 1, staff: 1, today: 1, asks: 1, leaveInbox: 1, payroll: 1, slip: 1, settings: 1, emp: 1, shop: 1, stores: 1, plan: 1,
    staffHome: 1, staffLeaves: 1, staffAttendance: 1, staffPayslips: 1, staffSettings: 1, staffDetails: 1 };
  function legalGate() {
    if (!GATED[state.route] || !Biz.cache.biz || document.querySelector('.modal-back.sticky')) return;
    if (role() === 'owner' && !Biz.termsAccepted()) Owner.termsGate();
    else if (role() === 'staff' && !Biz.noticeRead()) Staff.noticeGate();
  }
  function renderRoute() {
    if (!Firebase.isSignedIn()) {
      if (ADMIN_SITE) { state.route = 'login'; return renderAdminLogin(); }
      if (!I18N.chosen()) { state.route = 'lang'; return renderLang(); }
      if (!asked && Jobs.linked()) { asked = true; looking = 'job'; }
      if (!asked && !Firebase.profiles().length) { state.route = 'ask'; return renderAsk(); }
      state.route = 'login'; return renderLogin();
    }
    var r = state.route, ro = role();
    if (r === 'boot' || r === 'login') { app.innerHTML = '<div class="boot">Loading…</div>'; return; }
    if (ADMIN_SITE && !/^admin/.test(r)) { state.route = 'admin'; return Admin.render(); }
    if (r === 'lock') return renderLock();
    if (r === 'me') return renderMe();
    if (r === 'account') return renderAccount();
    if (/^admin/.test(r) && !Billing.shown() && !Biz.knownAdmin()) r = ''; // plans and prices: in the phone app for the admin alone
    if (r === 'admin') return Admin.render(); // any side: the admin may have no business
    if (r === 'adminShop') return Admin.renderShop();
    if (r === 'adminStaff') return Admin.renderPerson();
    if (r === 'adminNotices') return Admin.renderNotices();
    // One account is a business or a staff member: each side's screens open only for that side
    if (ro === 'none') {
      if (r === 'choose') return Owner.renderChoose();
      if (r === 'ownerSetup') return Owner.renderSetup();
    }
    if (ro !== 'owner') {
      if (Jobs.SEEK[r]) return Jobs.SEEK[r]();
      if (r === 'chooseBiz') return Staff.renderChooseBiz();
      // Joining a business (also for staff of one business invited by another)
      if (r === 'staffProfile') return Staff.renderProfile();
      if (r === 'invites') return Staff.renderInvites();
      if (r === 'ruleBook') return Staff.renderRuleBook();
    }
    if (ro === 'staff') { state.route = STAFF_ROUTES[r] ? r : 'staffHome'; return STAFF_ROUTES[state.route](); }
    if (ro === 'owner') { state.route = OWNER_ROUTES[r] ? r : 'list'; return OWNER_ROUTES[state.route](); }
    if (ro === 'none') { state.route = 'choose'; return Owner.renderChoose(); }
    app.innerHTML = '<div class="boot">Loading…</div>';
  }

  function gateWithBiometric() {
    var target = OWNER_ROUTES[state.route] && state.route !== 'boot' ? state.route : Biz.knownAdmin() ? 'admin' : 'list';
    if (Biometric.enabled()) { Biometric.available().then(function (ok) { go(ok ? 'lock' : target); }); }
    else go(target);
  }

  // Tapping a push notification
  function onPushTap(data) {
    data = data || {};
    if (data.type === 'leave_request' || data.type === 'leave_cancelled') { if (role() === 'owner') go('leaveInbox'); return; }
    if (data.type === 'leave_decision') { if (role() === 'staff') go('staffLeaves'); return; }
    if (data.type === 'correction') { if (role() === 'owner' && data.empId && Store.getEmployee(data.empId)) go('emp', { empId: data.empId, tab: 'overview' }); return; }
    if (data.type === 'correction_decision') { if (role() === 'staff') go('staffDetails'); return; }
    if (data.type === 'staff_request') { if (role() === 'owner' && data.empId && Store.getEmployee(data.empId)) go('emp', { empId: data.empId, tab: 'overview' }); return; }
    if (data.type === 'staff_request_decision') { if (role() === 'staff') go(data.kind === 'resign' ? 'staffHome' : 'staffPayslips'); return; }
  }

  // Screens that only show live data are redrawn when it changes (never forms being filled in)
  var LIVE = {
    owner: { notices: /^(staff|pending|cancelled|corrections|requests|asks|upcoming|ownerAway|faces)$/, list: /^(ownerAway|biz|jobs|stores|staff|pending|cancelled|today|upcoming|closures|corrections|requests|asks|day|faces)$/, staff: /^(staff|biz|faces)$/, leaveInbox: /^(pending|upcoming|ownerAway)$/, asks: /^(asks|staff)$/, today: /^(today|upcoming|staff|pending|biz|closures|day|asks|requests|corrections|faces)$/, stores: /^stores$/, plan: /^biz$/, shop: /^(biz|stores|closures|ownerAway)$/ },
    staff: { staffNotices: /^(myStaff|myLeaves|myRequests|myCorrections|ownerAway|today)$/, staffHome: /^(biz|stores|closures|myStaff|today|myLeaves|myRequests|day|faces)$/, staffLeaves: /^(ownerAway|biz|myStaff|closures|myLeaves)$/, staffPayslips: /^(biz|myStaff|myRequests|myCorrections)$/, staffDetails: /^myCorrections$/, staffSettings: /^(myStaff|myRequests)$/ }
  };
  var redrawTimer = null;
  // A redraw while a finger is on a button replaces the button, and the tap is lost: live redraws wait until
  // the finger is up and the tap has been handled (a press longer than a second does not hold them back)
  var heldUntil = 0;
  document.addEventListener('pointerdown', function () { heldUntil = Date.now() + 1000; }, true);
  ['pointerup', 'pointercancel'].forEach(function (t) { document.addEventListener(t, function () { heldUntil = Date.now() + 100; }, true); });
  function held() { return Date.now() < Math.max(heldUntil, state.holdUntil || 0); } // state.holdUntil: a card being swiped or flying off
  function navSoon() { if (held()) setTimeout(navSoon, 50); else syncNav(); }
  function onData(what) {
    var ro = role();
    if (document.body.classList.contains('wide')) side(); // names, plan and counts in it
    if (ro === 'staff' && /^(biz|closures|myStaff|today|myLeaves|day)$/.test(what)) Staff.remind();
    if (what === 'photos') Biz.loadFaces().then(function (more) { if (more) onData('faces'); });
    if (/^newLeave:/.test(what)) { if (ro === 'owner') newLeaveAlert(what.slice(9)); return; }
    if (/^leaveCancelled:/.test(what)) { if (ro === 'owner') leaveCancelledAlert(what.slice(15)); return; }
    if (what === 'staffGone') { if (ro === 'staff') staffGone(); return; }
    if (/^(pending|cancelled|asks|requests|corrections)$/.test(what)) navSoon();
    var rule = LIVE[ro] && LIVE[ro][state.route];
    if (state.route === 'leaveInbox' && state.inboxTab === 'recent') return;
    if (!rule || !rule.test(what)) return;
    clearTimeout(redrawTimer);
    var routeAt = state.route;
    redrawTimer = setTimeout(function redraw() {
      if (state.route !== routeAt) return;
      if (held()) { redrawTimer = setTimeout(redraw, 50); return; }
      var y = window.scrollY; render(); window.scrollTo(0, y);
    }, 80);
  }
  // The owner removed this staff member (or deleted the business): back to the welcome screen
  var goneHandled = false;
  function staffGone() {
    if (goneHandled) return;
    goneHandled = true;
    var name = (Biz.cache.biz && Biz.cache.biz.name) || 'your employer';
    Biz.forgetRole();
    Biz.clear();
    closeModal();
    afterSignIn().then(function () { toast('You are no longer on ' + name + '’s staff list'); })
      .finally(function () { goneHandled = false; });
  }
  function newLeaveAlert(leaveId) {
    var l = (Biz.cache.pending || []).filter(function (x) { return x.id === leaveId; })[0];
    if (!l || !Biz.cache.staff[l.empId] && Biz.cache.staffLoaded) return;
    if (document.querySelector('.modal-back') || state.route === 'lock') {
      Device.alertBuzz();
      toast('New leave request: ' + (l.staffName || 'staff'));
      return;
    }
    Owner.urgentPopup(leaveId);
  }
  function leaveCancelledAlert(leaveId) {
    var l = Biz.visibleCancelled().filter(function (x) { return x.id === leaveId; })[0];
    if (!l) return;
    if (document.querySelector('.modal-back.urgent [data-leave="' + leaveId + '"]')) closeModal(); // nothing left to decide
    Device.alertBuzz();
    toast((l.staffName || (Biz.cache.staff[l.empId] || {}).name || 'Staff') + ' cancelled the leave for ' + Owner.datesText(l));
  }

  window.App = {
    state: state, go: go, drawn: drawn, render: render, side: side, wireBar: wireBar, back: back, hardwareBack: hardwareBack, watchEdgeSwipe: watchEdgeSwipe, afterPull: afterPull, logout: doLogout, afterSignIn: afterSignIn,
    startRole: startRole, withTimeout: withTimeout, authErr: friendlyAuthErr, onPushTap: onPushTap, onData: onData, payslipPDF: payslipPDF, slipHTML: slipHTML, deleteAccountModal: deleteAccountModal,
    planAllowsOneMore: planAllowsOneMore, applyDueExits: applyDueExits, salaryDue: salaryDue, addStaff: addStaff, ADD_BTN: ADD_BTN, soundRow: soundRow, monthLabel: monthLabel, salaryMonthForPayDate: salaryMonthForPayDate,
    openLegal: openLegal, openFile: openFile, wireLegalLinks: wireLegalLinks, legalRows: legalRows, versionLine: versionLine, langModal: langModal, buildRules: buildRules,
    onSynced: function () { if (state.route === 'settings') renderSyncCard(); },
    onBackupState: function () { if (state.route === 'settings') renderBackupState(); }
  };
})();
