/*
 * owner.js — the shop owner's new screens: sign-up, leave requests (with the urgent pop-up),
 * today's attendance, each employee's attendance calendar and corrections, shop timings and
 * closures, store locations, plan. window.Owner
 */
window.Owner = (function () {
  'use strict';
  var U = window.UI, $ = U.$, $all = U.$all, esc = U.esc;
  function A() { return window.App; }
  // A redraw that runs later (after a save) only if the person is still on that screen
  function onRoute(route, fn) { return function (r) { if (A().state.route === route) fn(r); }; }
  var CATEGORY = { personal: 'Personal', medical: 'Medical', emergency: 'Emergency', other: 'Other' };
  // The business's domain (a list to choose from); its type is typed in by the owner
  var CATEGORIES = [['retail', 'Retail shop / Kirana'], ['grocery', 'Grocery / supermarket'], ['mobile', 'Mobile & electronics'], ['clothing', 'Clothing & footwear'],
    ['jewellery', 'Jewellery'], ['pharmacy', 'Pharmacy / medical store'], ['clinic', 'Clinic / hospital / lab'], ['restaurant', 'Restaurant / cafe / dhaba'],
    ['sweets', 'Sweets & bakery'], ['hotel', 'Hotel / guest house'], ['salon', 'Salon / spa / parlour'], ['gym', 'Gym / fitness'], ['education', 'School / coaching'],
    ['office', 'Office / agency / firm'], ['it', 'IT / software'], ['factory', 'Factory / manufacturing'], ['workshop', 'Workshop / garage / repair'],
    ['construction', 'Construction / real estate'], ['transport', 'Transport / logistics / courier'], ['wholesale', 'Wholesale / distribution'],
    ['hardware', 'Hardware / building material'], ['furniture', 'Furniture / home decor'], ['printing', 'Printing / stationery'],
    ['security', 'Security / facility services'], ['events', 'Events / catering / tent house'], ['agriculture', 'Agriculture / dairy'], ['other', 'Other']];
  function categoryOptions(sel) {
    return '<option value="">Choose…</option>' + CATEGORIES.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === sel ? ' selected' : '') + '>' + esc(c[1]) + '</option>'; }).join('');
  }
  function categoryLabel(k) { var c = CATEGORIES.filter(function (x) { return x[0] === k; })[0]; return c ? c[1] : ''; }

  // ================= SIGN-UP =================
  // Owner or staff, asked in plain words; someone who is not sure is asked again another way
  // The one question that tells staff from owners, and the same asked another way: on the first screen
  // (App.renderAsk), and after sign-in for someone who has not answered it
  function question(unsure) {
    var card = function (id, icon, title, text) {
      return '<button type="button" class="card choice" id="' + id + '"><span class="choice-ico">' + U.icon(icon) + '</span><span><span class="choice-title">' + title + '</span>' +
        '<span class="small muted">' + text + '</span></span>' + U.chev() + '</button>';
    };
    return unsure
      ? { title: 'Who pays the salary?', cards:
          card('chOwner', 'users', 'I pay salary to people who work for me', 'You will join as the business owner.') +
          card('chStaff', 'rupee', 'Someone pays me a salary', 'You will join as staff.') }
      : { title: 'What are you looking for?', cards:
          card('chOwner', 'store', 'I want to manage my staff', 'I own a shop or business. Attendance, leave and salary in one app. Free for 30 days.') +
          card('chStaff', 'briefcase', 'I want to mark my attendance', 'I work for someone. Check in, ask for leave and see my payslips.') +
          card('chUnsure', 'help', 'I am not sure', 'Answer one easy question and the app will choose for you.') };
  }
  function renderChoose(unsure) {
    var app = $('#app');
    var email = Firebase.email();
    unsure = unsure === true;
    var q = question(unsure);
    app.innerHTML = U.appbar('Welcome to StaffKart') +
      '<div class="screen">' +
      '<div class="card"><div class="small muted">Signed in as</div><div><strong>' + esc(Firebase.displayName() || email) + '</strong></div>' +
      (email ? '<div class="small muted">' + esc(email) + '</div>' : '') + '</div>' +
      '<h2 class="section">' + q.title + '</h2>' + q.cards +
      '<div id="chJobs"></div><div id="chStaffMsg"></div><div id="chAdmin"></div>' +
      (unsure ? '<button class="btn ghost" id="chBack">Back</button>' : '') + '</div>';
    Admin.link('#chAdmin'); Jobs.seekEntry('#chJobs');
    $('#chOwner').addEventListener('click', function () { A().go('ownerSetup'); });
    if (unsure) $('#chBack').addEventListener('click', function () { renderChoose(); });
    else $('#chUnsure').addEventListener('click', function () { renderChoose(true); });
    $('#chStaff').addEventListener('click', function () {
      var box = $('#chStaffMsg');
      if (!email) {
        box.innerHTML = '<div class="card warn">Staff sign in with <strong>Google</strong> (Gmail). Sign out and choose “Continue with Google” with the Gmail your employer added.</div>';
        return;
      }
      A().go('staffProfile');
    });
  }

  function renderSetup() {
    var app = $('#app');
    var email = Firebase.email();
    var hasBook = Store.listEmployees().length;
    app.innerHTML = U.appbar('Register your business', { back: !hasBook }) +
      '<div class="screen"><div class="card"><h2>Owner</h2>' +
      U.field('Your name', '<input id="suName" value="' + esc((Firebase.user() && Firebase.user().displayName) || '') + '" placeholder="e.g. Prafful Sharma" />') +
      U.field('Mobile number', '<div class="prefixed"><span>+91</span><input id="suPhone" type="tel" inputmode="numeric" maxlength="18" autocomplete="tel-national" placeholder="10-digit mobile number" /></div>') +
      U.field('Email', '<input id="suEmail" type="email" autocapitalize="none" maxlength="120" value="' + esc(email) + '" placeholder="you@gmail.com" />') +
      '</div><div class="card"><h2>Business</h2>' +
      U.field('Business name', '<input id="suBiz" maxlength="80" placeholder="e.g. GadgetZila" />') +
      '</div><details class="card" id="suMore"><summary>More about your business (optional)</summary>' +
      '<p class="small muted">You can skip these now and add them later in Profile → My details.</p>' +
      U.field('Business domain', '<select id="suCat">' + categoryOptions('') + '</select>') +
      U.field('Type of business', '<input id="suType" maxlength="80" placeholder="e.g. Mobile phone shop" />', 'In your own words: what you sell or do.') +
      U.field('City', '<input id="suCity" maxlength="60" autocomplete="address-level2" placeholder="e.g. Jaipur" />') +
      U.field('Address', '<input id="suAddr" maxlength="200" autocomplete="street-address" placeholder="Shop number, market, area" />') +
      U.field('Google Maps link', '<input id="suMaps" inputmode="url" placeholder="Paste the link here" />', 'Open your shop in Google Maps, tap Share, then Copy link, and paste it here. Later, this will help you build your business better.') +
      U.field('Number of staff', '<input id="suCount" type="number" inputmode="numeric" min="0" value="' + (hasBook || '') + '" placeholder="e.g. 5" />',
        (Billing.shown() ? 'The first 30 days are free. After that, choose a plan.' : '')) +
      '</details>' +
      (hasBook ? '<div class="hint">Your ' + hasBook + ' existing employee' + (hasBook === 1 ? '' : 's') + ' and all salary history stay as they are.</div>' : '') +
      (Biz.ctx().profile ? '<div class="card warn">One account is either staff or a business. Registering a business removes the staff details you gave (address, past jobs, letters and resume).</div>' : '') +
      '<div class="card"><label class="check-row"><input type="checkbox" class="cb" id="suAgree" /><span>I am 18 or older and I agree to the ' +
      '<a href="#" data-legal="terms">Terms of Service</a> and the <a href="#" data-legal="data-processing">Data processing terms</a>. ' +
      'I have read the <a href="#" data-legal="privacy">Privacy Notice</a>.</span></label>' +
      '<div class="hint" style="margin-top:10px">You decide what happens to your staff’s data, so you are responsible for it under India’s data protection law. ' +
      'StaffKart shows each staff member the <a href="#" data-legal="staff-notice">Notice to staff</a> when they first sign in.</div></div>' +
      '<div class="err" id="suErr"></div>' +
      '<button class="btn" id="suSave">Create business</button></div>';
    A().wireBar();
    A().wireLegalLinks(app);
    var checks = [['#suName', Rules.checkName, { empty: 'Enter your name.' }], ['#suPhone', Rules.checkPhone, { empty: 'Enter your mobile number.' }],
      ['#suEmail', Rules.checkEmail, { empty: 'Enter your email.' }], ['#suBiz', Rules.checkBusinessName, { empty: 'Enter the business name.' }]];
    U.liveCheck(checks);
    $('#suSave').addEventListener('click', function () {
      var ok = U.checkFields(checks);
      if (!ok) { $('#suErr').textContent = I18N.t('Check the fields marked in red.'); return; }
      var f = { ownerName: ok['#suName'], ownerPhone: ok['#suPhone'], ownerEmail: ok['#suEmail'],
        name: ok['#suBiz'], category: $('#suCat').value, type: $('#suType').value.trim(), city: $('#suCity').value.trim(),
        address: $('#suAddr').value.trim(), staffCount: $('#suCount').value, mapsUrl: mapsLink($('#suMaps').value) };
      var err = f.mapsUrl === null ? 'Paste a link from Google Maps (Share → Copy link), or leave it empty.'
        : !$('#suAgree').checked ? 'Please agree to the Terms to continue.' : '';
      if (err) { $('#suErr').textContent = I18N.t(err); return; }
      var btn = $('#suSave'); U.busy(btn, true);
      Biz.createBusiness(f).then(function () {
        Firebase.adoptLocalBook();
        U.toast('Business created');
        A().startRole();
        A().go('list');
        Owner.firstRunTips();
      }).catch(function (e) { $('#suErr').textContent = U.errText(e); U.busy(btn, false); });
    });
  }

  // Owners who registered before the current Terms agree to them once (shown over the first main screen)
  function termsGate() {
    var L = (window.APP_CONFIG && APP_CONFIG.legal) || {};
    U.openModal('Updated terms', '<p class="small" style="margin-top:0">StaffKart’s terms now follow India’s Digital Personal Data Protection Act, 2023. ' +
      'Please read them and agree to keep using StaffKart.</p>' +
      '<div class="card list">' +
      U.listBtn('data-legal="terms"', 'file', 'Terms of Service') +
      U.listBtn('data-legal="data-processing"', 'shield', 'Data processing terms', 'How StaffKart keeps your staff’s data for you') +
      U.listBtn('data-legal="privacy"', 'shield', 'Privacy Notice') + '</div>' +
      '<p class="small muted">By tapping “I agree” you confirm you are 18 or older. If you do not agree, sign out, and write to ' + esc(L.email || '') + ' if you want your account and data deleted.</p>' +
      '<div class="err" id="tuErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="tuOut">Sign out</button><button class="btn" id="tuOk">I agree</button></div>',
      function (m) {
        A().wireLegalLinks(m);
        $('#tuOut').addEventListener('click', function () { U.closeModal(); A().logout(); });
        $('#tuOk').addEventListener('click', function () {
          var b = $('#tuOk'); U.busy(b, true);
          Biz.acceptTerms().then(function () { U.closeModal(); U.toast('Thank you'); })
            .catch(function (e) { $('#tuErr').textContent = U.errText(e); U.busy(b, false); });
        });
      }, { sticky: true });
  }

  function firstRunTips() {
    U.openModal('Next steps', '<ol class="small steps">' +
      '<li><strong>Shop timings</strong>: Menu → Shop timings and rules (open days, hours, closures).</li>' +
      '<li><strong>Store location</strong>: Menu → Store locations and Wi-Fi → “Use my current location” while standing in the shop.</li>' +
      '<li><strong>Staff Gmail</strong>: open each employee → Edit (pencil) → enter the Gmail they will sign in with, and turn on app attendance.</li>' +
      '</ol><button class="btn" id="tipOk">Got it</button>', function () { $('#tipOk').addEventListener('click', U.closeModal); });
  }

  // ================= HOME (top of the employee list) =================
  // Everything that waits for the owner's answer, one entry each: check-in photos first (someone is at the door),
  // then leave, then advances and resignations, then details and days to correct and questions about a payslip
  function waiting() {
    var c = Biz.cache, has = function (r) { return Store.getEmployee(r.empId); };
    return Biz.visibleAsks().map(function (x) { return { kind: 'photo', id: x.key, empId: x.empId, x: x }; })
      .concat(Biz.visiblePending().map(function (l) { return { kind: 'leave', id: l.id, empId: l.empId, x: l }; }),
        (c.requests || []).filter(has).map(function (r) { return { kind: r.kind === 'resign' ? 'resign' : 'advance', id: r.id, empId: r.empId, x: r }; }),
        (c.corrections || []).filter(has).map(function (a) { return { kind: a.field === 'slip' ? 'slip' : 'correct', id: a.id, empId: a.empId, x: a }; }),
        Biz.visibleNoOut().map(function (x) { return { kind: 'noout', id: x.empId + '_' + x.date, empId: x.empId, x: x }; }),
        Biz.visibleCancelled().map(function (l) { return { kind: 'cancelled', id: l.id, empId: l.empId, x: l }; })); // nothing to answer: last
  }
  function waitCard(w, i) {
    var x = w.x, id = esc(w.id), lines = [], more = '', no, yes, label = 'Accept';
    if (w.kind === 'photo') {
      lines = [(x.which === 'in' ? 'Check in' : 'Check out') + ' ' + U.fmtTime(x.at, Biz.tz())].concat(x.date === Biz.today() ? [] : U.fmtDay(x.date));
      more = '<button class="shot" data-shot="' + esc(x.ask.photo) + '" aria-label="Open the photo"></button>' + (x.ask.left ? '<div class="small" translate="no" style="margin-top:8px">' + esc(leftText(x.ask)) + '</div>' : '') + '<div class="row between" style="margin-top:8px"><span class="small">Is this your shop, and the right person?</span>' + U.badge(whyText(x.ask), 'due') + '</div>';
      no = 'data-photo-no'; yes = 'data-photo-yes';
    } else if (w.kind === 'leave') {
      lines = [datesText(x), CATEGORY[x.category] || 'Leave'];
      more = (x.reason ? '<div class="small quote">' + esc('“' + x.reason + '”') + '</div>' : '') + countsBox(x) + weekText(x) + schedule(x);
      no = 'data-lv-reject'; yes = 'data-lv-approve';
    } else if (w.kind === 'correct' || w.kind === 'slip') {
      var direct = x.field === 'name' || x.field === 'phone';
      lines = [w.kind === 'slip' ? 'Asked about a payslip' : 'Asked to correct', askTitle(x)];
      more = askText(x);
      no = 'data-ask-decline'; yes = direct ? 'data-ask-apply' : x.field === 'day' ? 'data-ask-day' : 'data-ask-open'; if (!direct) label = x.field === 'day' ? 'Open the day' : 'Open';
    } else if (w.kind === 'noout') {
      lines = ['No check-out on ' + U.fmtDay(x.date), 'In ' + U.fmtTime(x.day.inAt, Biz.tz())];
      more = '<div class="small" style="margin-top:8px">What should this day count as?</div>';
    } else if (w.kind === 'cancelled') {
      lines = ['Leave cancelled', datesText(x)];
      more = '<div class="small" style="margin-top:8px">They cancelled it themselves, so expect them at work as usual.</div>';
    } else {
      lines = w.kind === 'resign' ? ['Resigned: last working day ' + U.fmtDate(x.lastWorkingDay)] : ['Advance of ' + U.money(x.amount), x.form === 'product' ? 'Product: ' + x.item : 'Cash'];
      more = x.note ? '<div class="small quote">' + esc('“' + x.note + '”') + '</div>' : '';
      no = 'data-req-no'; yes = 'data-req-ok';
    }
    var name = (Biz.cache.staff[w.empId] || {}).name || x.staffName || 'Staff';
    var btns = '<button class="btn no" ' + no + '="' + id + '">Say no</button><button class="btn" ' + yes + '="' + id + '">' + label + '</button>';
    if (w.kind === 'leave') btns = '<button class="btn no" ' + no + '="' + id + '">Say no</button><button class="btn ghost" data-lv-change="' + id + '">Change</button><button class="btn" ' + yes + '="' + id + '">Accept</button>';
    if (w.kind === 'noout') btns = NO_OUT(x.day).map(function (o, n, all) { return '<button class="btn' + (n < all.length - 1 ? ' ghost' : '') + '" data-noout="' + id + '" data-as="' + o[0] + '">' + o[1] + '</button>'; }).join('');
    if (w.kind === 'slip') btns = slipButtons(x, '');
    if (w.kind === 'cancelled') btns = '<button class="btn" data-lv-seen="' + id + '">OK</button>';
    return '<article class="card req" data-wait="' + id + '" data-kind="' + w.kind + '"' + (i ? ' inert' : '') + '><div class="who">' + U.avatar(name, Biz.face(w.empId)) +
      '<div class="meta"><h3 translate="no">' + esc(name) + '</h3>' + lines.map(function (t) { return '<div class="small muted">' + esc(t) + '</div>'; }).join('') + '</div></div>' + more +
      '<div class="btn-row">' + btns + '</div></article>';
  }
  // What a day without a check-out can count as. On a half-day leave only the other half is in question
  function NO_OUT(day) {
    return day.parts.length ? [['leave_uninformed', 'Absent'], ['half_' + day.parts[0].kind, 'Worked the other half']] : [['leave_uninformed', 'Absent'], ['half_uninformed', 'Half day'], ['present', 'Full day']];
  }
  // Why they left before their hours were done
  function leftText(p) { return !p || !p.left ? '' : I18N.t('Left early: {x}', { x: I18N.t(CATEGORY[p.left] || 'Other') }) + (p.leftNote ? ' · “' + p.leftNote + '”' : ''); }
  function whyText(a) { return a.why === 'away' ? Device.fmtM(a.dist || 0) + ' away' : a.why === 'weak' ? 'Weak location' : 'No location'; }
  // The card on top follows the finger: right to accept, left to say no, the same as its two buttons
  function wireDeck(root) {
    var card = $('.req', root); if (!card || /noout|cancelled|slip/.test(card.getAttribute('data-kind'))) return; // not a yes or no: no swiping
    var st = A().state, x0 = null, dx = 0;
    var yes = card.querySelector('.btn-row .btn:last-child'), no = card.querySelector('.btn-row .btn');
    var leaves = /photo|leave/.test(card.getAttribute('data-kind')); // answered with one tap: the card flies off
    yes.addEventListener('click', function () {
      if (!leaves) return;
      st.holdUntil = Date.now() + 260; // the redraw waits for it
      var fly = U.move(card, [{ transform: 'translateX(' + dx + 'px)', opacity: 1 }, { transform: 'translateX(120%) rotate(9deg)', opacity: 0 }], { duration: 250, easing: 'ease-in', fill: 'forwards' });
      if (fly) setTimeout(function () { fly.cancel(); }, 2500); // still here: the answer was not saved
    });
    card.addEventListener('pointerdown', function (e) { if (e.isPrimary) { x0 = e.clientX; dx = 0; } });
    card.addEventListener('pointermove', function (e) {
      if (x0 === null) return;
      var m = e.clientX - x0;
      if (!dx && Math.abs(m) < 10) return;
      if (!dx) { card.setPointerCapture(e.pointerId); card.classList.add('dragging'); }
      dx = m; st.holdUntil = Date.now() + 1000;
      card.style.transform = 'translateX(' + dx + 'px) rotate(' + dx / 28 + 'deg)';
      card.setAttribute('data-go-way', dx > 90 ? 'yes' : dx < -90 ? 'no' : '');
    });
    var end = function () {
      if (x0 === null) return;
      x0 = null; card.classList.remove('dragging'); card.removeAttribute('data-go-way'); st.holdUntil = 0;
      card.style.transform = '';
      if (dx > 90) yes.click(); else if (dx < -90) no.click();
      dx = 0;
    };
    card.addEventListener('pointerup', end); card.addEventListener('pointercancel', function () { dx = 0; end(); });
  }
  function answerPhotos(list, ok, btn) {
    U.busy(btn, true);
    return Biz.answerAsks(list, ok).then(function () {
      if (ok) Device.joy();
      U.toast(ok ? 'Accepted' : 'Rejected', function () { Biz.answerAsks(list, null).catch(function (e) { U.toast(U.errText(e)); }); });
    }).catch(function (e) { U.toast(U.errText(e)); if (btn && btn.isConnected) U.busy(btn, false); });
  }

  // ---------- who is at work ----------
  function floor() {
    var c = Biz.cache, t = Biz.today(), why = (c.closures[t] || {}).reason;
    var people = activeStaffDocs().filter(function (s) { return s.doc.attendanceFrom && s.doc.attendanceFrom <= t; });
    var head = function (big, rest, line) {
      return '<button class="floor-head" id="hAll"><span class="grow"><span class="fig">' + big + '</span>' + (rest ? ' <span class="of">' + rest + '</span>' : '') + (line ? '<span class="line">' + line + '</span>' : '') + '</span>' + U.chev() + '</button>';
    };
    if (Biz.isClosedDay(t)) return head('Closed today', '', why ? esc(why) : 'No attendance needed.');
    // Until the staff list arrives (no internet when the app opened, or a slow connection) say so,
    // instead of "no staff on app attendance"
    if (!c.staffLoaded || people.length && !c.todayLoaded) {
      var saved = Store.listEmployees().filter(function (e) { return e.status !== 'exited' && e.attendanceFrom && e.attendanceFrom <= t; });
      return head('At work', '', 'Connecting… today’s attendance shows here once the phone is online.') + '<div class="faces" aria-busy="true">' + saved.slice(0, 12).map(function (e) {
        return '<button data-face="' + esc(e.id) + '" disabled><span class="fw s-soon">' + U.avatar(e.name, Biz.face(e.id)) + '</span><span class="nm" translate="no">' + esc(first(e.name)) + '</span></button>';
      }).join('') + '</div>';
    }
    if (!people.length) return head('At work', '', 'No staff on app attendance yet. Open an employee → Edit → add their Gmail and turn on app attendance.');
    var day = people.map(function (s) { return { s: s, d: todayOf(s) }; }), of = function (k) { return day.filter(function (p) { return p.d.k === k; }); };
    var here = of('in').length + of('late').length, late = day.filter(function (p) { return p.d.lateMin; }), missing = of('miss').length, done = of('out').length;
    var line = [late.length === 1 ? esc(first(late[0].s.doc.name) + ' came ' + U.fmtMins(late[0].d.lateMin) + ' late') : late.length ? late.length + ' people came late' : '',
      missing ? (missing === 1 ? '1 person has not come yet' : missing + ' people have not come yet') : ''].filter(Boolean);
    if (!line.length) line = [here ? 'Everyone came on time' : done ? 'Everyone has left for today' : 'No one has checked in yet'];
    // Everyone up to 12; a bigger shop sees those who need a look first, and the rest one tap away
    var ORDER = { ask: 0, miss: 1, late: 2 };
    if (day.length > 12) day.sort(function (a, b) { return (a.d.k in ORDER ? ORDER[a.d.k] : 3) - (b.d.k in ORDER ? ORDER[b.d.k] : 3); });
    var MARK = { in: 'check', late: 'clock', ask: 'camera', out: 'logout' };
    return head(String(here), 'of ' + people.length + ' at work', line.map(function (x) { return '<span>' + x + '</span>'; }).join('<br>')) + '<div class="faces">' + day.slice(0, day.length > 12 ? 11 : 12).map(function (p) {
      var d = p.d;
      return '<button data-face="' + esc(p.s.id) + '"><span class="fw s-' + d.k + '">' + U.avatar(p.s.doc.name, Biz.face(p.s.id)) + (MARK[d.k] ? '<em>' + U.icon(MARK[d.k]) + '</em>' : '') + '</span>' +
        '<span class="nm" translate="no">' + esc(first(p.s.doc.name)) + '</span><span class="st">' + esc(d.small) + '</span></button>';
    }).join('') + (day.length > 12 ? '<button id="hMore"><span class="fw s-soon"><span class="avatar">+' + (day.length - 11) + '</span></span><span class="nm">See all</span></button>' : '') + '</div>';
  }
  function first(name) { return String(name || '').split(/\s+/)[0]; }

  // ================= HOME =================
  function renderHome() {
    A().applyDueExits();
    var c = Biz.cache, biz = c.biz, app = $('#app'), staff = Store.listEmployees(), out = '';
    var sub = Biz.subscription(biz || {}), left = sub.kind === 'trial' && sub.ends ? Math.ceil((sub.ends - Date.now()) / Biz.DAY) : null;
    var limit = Biz.staffLimit(), active = staff.filter(function (e) { return e.status !== 'exited'; }).length;
    if (Biz.locked()) {
      out += !Billing.shown() ? PAUSED : '<div class="card warn" id="hPlan"><strong>' + ((biz.plan || {}).source === 'trial' ? 'Your free trial has ended.' : 'Your plan has ended.') +
        '</strong> <span>Your staff cannot mark attendance or apply for leave until you have a plan. Nothing is deleted.</span> <span class="link">See plans</span></div>';
    } else if (left != null && left <= 7 && Billing.open() && Billing.shown()) {
      out += '<div class="card" id="hPlan"><strong>' + (left === 1 ? 'Your free trial ends in 1 day.' : 'Your free trial ends in ' + left + ' days.') + '</strong> <span class="link">See plans</span></div>';
    } else if (biz && active > limit) { // the plan is known only once the business has loaded
      out += !Billing.shown() ? '<div class="card warn"><strong>' + (active - limit) + ' staff cannot mark attendance or apply for leave.</strong> <span>Nothing is deleted.</span> ' + HELP + '</div>' : '<div class="card warn" id="hPlan"><strong>Your plan covers ' + limit + ' staff.</strong> ' + (active - limit) + ' more staff cannot mark attendance or apply for leave until you upgrade. <span class="link">See plans</span></div>';
    }
    if (c.storesLoaded && !c.stores.length) out += '<div class="card warn" id="hStores"><div class="row" style="align-items:flex-start">' + U.icon('pin') + '<div><strong>Add your shop location</strong> so staff can check in. <span class="link">Set up</span></div></div></div>';
    out += staff.length ? '<section class="floor" id="hToday" aria-label="Who is at work">' + floor() + '</section>'
      : '<div class="card">' + U.empty('users', 'No staff yet', 'Add your first employee: name, joining date and salary.') + A().ADD_BTN + '</div>';
    var wait = waiting(), photos = wait.filter(function (w) { return w.kind === 'photo'; }).length;
    if (staff.length) {
      out += '<h2 class="sec" id="hWaiting"><span>' + (!wait.length ? 'Requests' : wait[0].kind === 'cancelled' ? 'For you to know' : 'Needs your answer') + '</span>' + (wait.length > 1 ? '<button class="link" id="hNotices" data-go="notices">See all ' + wait.length + '</button>' : '') + '</h2>' +
        (wait.length ? '<div class="deck" style="--n:' + Math.min(2, wait.length - 1) + '">' + wait.slice(0, 3).map(waitCard).join('') + '</div>' +
          (photos > 1 ? '<button class="btn text" data-go="asks">Answer all ' + photos + ' photos together</button>' : '')
          : '<div class="card done"><span class="tick">' + U.icon('check') + '</span><div><strong>All answered</strong><div class="small muted">New requests show up here.</div></div></div>');
    }
    if (staff.length && !Firebase.copyEvery()) {
      out += '<div class="card" id="hCopy"><div class="row" style="align-items:flex-start">' + U.icon('cloud') + '<div><strong>How often should the app save a backup copy?</strong> ' +
        '<span>The app does it by itself, so your data is safe even if you forget.</span></div></div><div class="copy-every">' +
        U.COPY_EVERY.map(function (o) { return '<button class="btn ghost sm" data-every="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div></div>';
    } else if (biz && !biz.mapsUrl && !(Number(localStorage.getItem('staffkart.mapsAskAt')) > Date.now() - 7 * 864e5)) {
      out += '<div class="card" id="hMaps"><div class="row" style="align-items:flex-start">' + U.icon('pin') + '<div><strong>Add your shop’s Google Maps link</strong> This will help you build your business better later on. <span class="link">Add link</span></div></div></div>';
    }
    var hiring = Jobs.homeRow();
    if (hiring) out += '<h2 class="sec">Hiring</h2><div class="card list">' + hiring + '</div>';
    var due = A().salaryDue(), t = Biz.today(), next = Object.keys(c.closures).filter(function (x) { return x > t; }).sort()[0], mine = myLeave(t)[0];
    var soon = (due.people ? U.listBtn('data-go="payroll"', 'payroll', esc(due.month + ' salaries'), !due.left ? 'Everyone is paid' : due.left === 1 ? '1 person still to pay' : due.left + ' people still to pay') : '') +
      (next ? U.listBtn('data-go="shop"', 'calOff', esc('Shop closed on ' + U.fmtDay(next)), esc(c.closures[next].reason || '')) : '') +
      (mine ? U.listBtn('id="hMine"', 'leave', '<span>You are away</span>', esc(myLeaveText(mine))) : '');
    if (soon) out += '<h2 class="sec">Coming up</h2><div class="card list">' + soon + '</div>';
    app.innerHTML = U.appbar((biz && biz.name) || Biz.savedBizName() || 'StaffKart', { sub: U.dayText() }) + '<div class="screen home">' + out + '</div>';

    var g = function (id, route) { var el = $(id); if (el) el.addEventListener('click', function () { A().go(route); }); };
    g('#hAll', 'today'); g('#hMore', 'today'); g('#hPlan', 'plan'); A().wireLegalLinks(app); g('#hStores', 'stores'); if ($('#hMine')) $('#hMine').addEventListener('click', myLeaveModal);
    $all('[data-go]', app).forEach(function (b) { b.addEventListener('click', function () { A().go(b.getAttribute('data-go')); }); });
    if ($('[data-act="add"]', app)) $('[data-act="add"]', app).addEventListener('click', function () { A().addStaff(); });
    $all('[data-every]').forEach(function (b) {
      b.addEventListener('click', function () { Firebase.setCopyEvery(b.getAttribute('data-every')); A().render(); U.toast('Saved. You can change this in Settings.'); });
    });
    var mp = $('#hMaps'); if (mp) mp.addEventListener('click', askMaps);
    $all('[data-face]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-face');
        if (b.querySelector('.s-ask')) A().go('asks'); else fixToday(id, b);
      });
    });
    var deck = $('.deck'); if (deck) wireAnswers(deck);
    Biz.loadFaces().then(function (more) { if (more) A().onData('faces'); });
    Biz.loadNoOut();
  }
  function wireAnswers(deck, list) {
    if (!list) wireDeck(deck); // first, so that the card starts to leave before it is answered
    wireLeaveButtons(deck); wireRequests(deck); wireCorrections(deck);
    var photo = function (id) { return Biz.visibleAsks().filter(function (x) { return x.key === id; }); };
    $all('[data-photo-yes], [data-photo-no]', deck).forEach(function (b) {
      b.addEventListener('click', function () {
        var ok = b.hasAttribute('data-photo-yes'), list = photo(b.getAttribute(ok ? 'data-photo-yes' : 'data-photo-no'));
        if (list.length) answerPhotos(list, ok, b);
      });
    });
    $all('[data-noout]', deck).forEach(function (b) {
      b.addEventListener('click', function () {
        var x = Biz.visibleNoOut().filter(function (y) { return y.empId + '_' + y.date === b.getAttribute('data-noout'); })[0]; if (!x) return;
        U.busy(b, true);
        Biz.ownerFix(x.empId, x.date, b.getAttribute('data-as'), x.att.ownerNote || '').then(function () {
          delete A().state.attRead[x.date];
          U.toast('Day updated', function () { Biz.ownerFix(x.empId, x.date, null, x.att.ownerNote || '').then(function () { delete A().state.attRead[x.date]; A().render(); }).catch(function (e) { U.toast(U.errText(e)); }); });
        }).catch(function (e) { U.toast(U.errText(e)); if (b.isConnected) U.busy(b, false); });
      });
    });
    $all('[data-lv-seen]', deck).forEach(function (b) {
      b.addEventListener('click', function () {
        U.busy(b, true);
        Biz.decideLeave(b.getAttribute('data-lv-seen'), 'cancelled').catch(function (e) { U.toast(U.errText(e)); if (b.isConnected) U.busy(b, false); });
      });
    });
    $all('[data-ask-open]', deck).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = (Biz.cache.corrections || []).filter(function (x) { return x.id === b.getAttribute('data-ask-open'); })[0];
        if (a) A().go('emp', { empId: a.empId, tab: 'overview' });
      });
    });
    $all('[data-shot]', deck).forEach(function (b) {
      showPic(b, b.getAttribute('data-shot'));
      b.addEventListener('click', function () { showPhoto(b.getAttribute('data-shot')); });
    });
  }

  // ---------- the shop's Google Maps link ----------
  // Share → Copy link in Google Maps gives maps.app.goo.gl/… (sometimes with the shop's name in front).
  // Returns the link, '' when nothing was typed, or null when it isn't a Google Maps link.
  // Same check as mapsUrl in firestore.rules.
  var MAPS_RE = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|share\.google|(www\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})\/maps|maps\.google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2}))([\/?]\S*)?$/;
  function mapsLink(text) {
    var t = String(text || '').trim(), m = t.match(/https:\/\/\S+/);
    if (!t) return '';
    return m && m[0].length <= 300 && MAPS_RE.test(m[0]) ? m[0] : null;
  }
  function askMaps() {
    U.openModal('Your shop on Google Maps', '<p class="small" style="margin-top:0">Open your shop in Google Maps, tap Share, then Copy link, and paste it here. Later, this will help you build your business better.</p>' +
      U.field('Google Maps link', '<input id="mpUrl" inputmode="url" placeholder="Paste the link here" />') +
      '<div class="err" id="mpErr"></div><div class="btn-row"><button class="btn ghost" id="mpLater">Not now</button><button class="btn" id="mpSave">Save</button></div>', function () {
      var hide = function () { var el = $('#hMaps'); if (el) el.remove(); U.closeModal(); };
      $('#mpLater').addEventListener('click', function () { localStorage.setItem('staffkart.mapsAskAt', String(Date.now())); hide(); });
      $('#mpSave').addEventListener('click', function () {
        var url = mapsLink($('#mpUrl').value);
        if (!url) { $('#mpErr').textContent = 'Paste a link from Google Maps (Share → Copy link).'; return; }
        var btn = $('#mpSave'); U.busy(btn, true);
        Biz.updateBusiness({ mapsUrl: url }).then(function () { hide(); U.toast('Saved'); })
          .catch(function (e) { $('#mpErr').textContent = U.errText(e); U.busy(btn, false); });
      });
    });
  }

  // ---------- staff asking for an advance, or resigning ----------
  // On the employee's page: approve an advance (no more than the limit in Salary rules, less what they
  // owe) into their advances, or accept a resignation as their last working day; or decline
  function requestsCard(empId, kind) {
    var reqs = (Biz.cache.requests || []).filter(function (r) { return r.empId === empId && (!kind || r.kind === kind); });
    if (!reqs.length) return '';
    return '<div class="card alert" id="eReqs" style="cursor:default"><h2>Asked in the app</h2>' + reqs.map(function (r) {
      var resign = r.kind === 'resign';
      return '<div style="padding:8px 0;border-bottom:1px solid var(--line)"><strong>' + esc(resign ? 'Resigned: last working day ' + U.fmtDate(r.lastWorkingDay) : 'Advance of ' + U.money(r.amount)) + '</strong>' +
        (!resign ? '<div class="small">' + esc(r.form === 'product' ? 'Product: ' + r.item : 'Cash') + '</div>' : '') +
        '<div class="small muted">' + esc((resign ? 'A month’s notice, sent ' : 'Sent ') + U.fmtWhen(Biz.ms(r.createdAt), Biz.tz())) + '</div>' +
        (r.note ? '<div class="small">' + esc('“' + r.note + '”') + '</div>' : '') +
        '<div class="btn-row" style="margin-top:8px"><button class="btn no sm" data-req-no="' + esc(r.id) + '">Say no</button>' +
        '<button class="btn sm" data-req-ok="' + esc(r.id) + '">Accept</button></div></div>';
    }).join('') + '</div>';
  }
  function wireRequests(root, after) {
    function req(id) { return (Biz.cache.requests || []).filter(function (r) { return r.id === id; })[0]; }
    function answer(r, status, reply, msg) {
      return Biz.answerRequest(r.id, status, reply).then(function () { if (status === 'approved') Device.joy(); U.toast(msg); if (after) after(); }).catch(function (e) { U.toast(U.errText(e)); });
    }
    $all('[data-req-ok]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var r = req(b.getAttribute('data-req-ok')); if (!r) return;
        var emp = Store.getEmployee(r.empId); if (!emp) return;
        if (r.kind === 'resign') {
          U.confirmBox('Accept the resignation?', emp.name + '’s last working day becomes ' + U.fmtDate(r.lastWorkingDay) + '. Tick the handover in the Exit tab when they leave; Payroll settles the final salary.', 'Accept').then(function (ok) {
            if (!ok) return;
            var e = Store.getEmployee(r.empId);
            e.lastWorkingDay = r.lastWorkingDay; e.noticeGiven = true; e.noticeProper = !!e.handover;
            Store.upsertEmployee(e);
            answer(r, 'approved', '', 'Accepted. ' + emp.name + ' works until ' + U.fmtDate(r.lastWorkingDay));
          });
          return;
        }
        var room = Directory.advanceCap(emp);
        if (r.amount > room) return U.toast('That is more than ' + Store.getPolicy().advancePct + '% of ' + emp.name + '’s salary, less what they owe (' + U.money(room) + ' now). Say no, or give a smaller advance yourself.');
        U.confirmBox('Give an advance of ' + U.money(r.amount) + '?', 'It is added to ' + emp.name + '’s advances, dated today. You choose how much to cut from each salary.', 'Accept').then(function (ok) {
          if (!ok) return;
          var what = r.form === 'product' ? 'Product: ' + r.item + '. ' : '';
          Store.addAdvance(emp.id, r.amount, Biz.today(), what + (r.note ? 'Asked in the app: ' + r.note : 'Asked in the app'), r.id, r.form === 'product' ? r.item : null);
          answer(r, 'approved', '', 'Approved. ' + emp.name + ' is told.');
        });
      });
    });
    $all('[data-req-no]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var r = req(b.getAttribute('data-req-no')); if (!r) return;
        replyModal('Say no', 'Say no', 'Why not? ' + (r.staffName || 'They') + ' will see this.', true, function (text) { return answer(r, 'declined', text, 'Declined'); });
      });
    });
  }

  // ---------- staff asking to correct their details (the right to correction) ----------
  var CORRECTION_LABEL = { name: 'name', phone: 'mobile number', joiningDate: 'joining date', shift: 'shift', weekOff: 'weekly off', other: 'details' };
  // What a request is about: a day, a payslip (by its month) or a detail of their record. Also in the staff app
  function askTitle(a) {
    return a.field === 'day' ? U.fmtDay(a.date) : a.field === 'slip' ? 'Payslip for ' + A().monthLabel(A().salaryMonthForPayDate(a.date)) : cap(CORRECTION_LABEL[a.field] || 'details');
  }
  // What they wrote. For a day `current` starts with its date, for owners on version 101 or before, who see no title
  function askText(a) {
    var note = a.note ? '<div class="muted" translate="no">' + esc('“' + a.note + '”') + '</div>' : '', now = a.field === 'day' ? String(a.current || '').replace(/^[^:]*: /, '') : a.current;
    return '<div class="small" style="margin-top:8px">' + (a.field === 'slip' ? '<div translate="no">' + esc('“' + a.wanted + '”') + '</div>'
      : (now ? '<div class="muted">' + esc('Shows: ' + now) + '</div>' : '') + '<div>' + esc('Should be: ' + a.wanted) + '</div>') + note + '</div>';
  }
  function slipButtons(a, sm) {
    var saved = ((Store.getEmployee(a.empId) || {}).months || []).some(function (m) { return m.payDate === a.date; });
    return (saved ? '<button class="btn ghost' + sm + '" data-ask-slip="' + esc(a.id) + '">See payslip</button>' : '') + '<button class="btn' + sm + '" data-ask-answer="' + esc(a.id) + '">Answer</button>';
  }
  // On the employee's page: what they asked for, with Say no, then Accept (name or number) / Open the day / Answer / Done
  function correctionsCard(empId) {
    var asks = (Biz.cache.corrections || []).filter(function (a) { return a.empId === empId; });
    if (!asks.length) return '';
    return '<div class="card alert"><h2>' + (asks.every(function (a) { return a.field === 'slip'; }) ? 'Asked about a payslip' : 'Asked to correct') + '</h2>' + asks.map(function (a) {
      var direct = a.field === 'name' || a.field === 'phone';
      return '<div style="padding:8px 0;border-bottom:1px solid var(--line)"><strong>' + esc(askTitle(a)) + '</strong>' + askText(a) +
        '<div class="btn-row" style="margin-top:8px">' + (a.field === 'slip' ? slipButtons(a, ' sm') + '</div></div>' :
        '<button class="btn no sm" data-ask-decline="' + esc(a.id) + '">Say no</button>' +
        (direct ? '<button class="btn sm" data-ask-apply="' + esc(a.id) + '">Accept</button>' : a.field === 'day' ? '<button class="btn sm" data-ask-day="' + esc(a.id) + '">Open the day</button>' : '<button class="btn sm secondary" data-ask-edit="' + esc(a.id) + '">Edit record</button><button class="btn sm" data-ask-done="' + esc(a.id) + '">Mark done</button>') + '</div></div>');
    }).join('') + '<div class="hint">Staff have the right to ask for their details to be corrected. They see your answer in the app.</div></div>';
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function wireCorrections(root, after) {
    function ask(id) { return (Biz.cache.corrections || []).filter(function (a) { return a.id === id; })[0]; }
    function answer(a, status, reply) {
      return Biz.answerCorrection(a.id, status, reply).then(function () { if (status === 'done') Device.joy(); U.toast(status === 'done' ? 'Done. ' + (a.staffName || 'They') + ' is told.' : 'Declined'); if (after) after(); })
        .catch(function (e) { U.toast(U.errText(e)); });
    }
    $all('[data-ask-apply]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = ask(b.getAttribute('data-ask-apply')); if (!a) return;
        var emp = Store.getEmployee(a.empId); if (!emp) return;
        var upd = { id: emp.id };
        upd[a.field] = String(a.wanted).trim().slice(0, a.field === 'phone' ? 20 : 80);
        U.confirmBox('Change their ' + CORRECTION_LABEL[a.field] + '?', '“' + (a.current || '—') + '” becomes “' + upd[a.field] + '”.', 'Change').then(function (ok) {
          if (!ok) return;
          Store.upsertEmployee(upd);
          answer(a, 'done', 'Changed to “' + upd[a.field] + '”.');
        });
      });
    });
    $all('[data-ask-edit]', root).forEach(function (b) {
      b.addEventListener('click', function () { var a = ask(b.getAttribute('data-ask-edit')); if (a) A().go('empForm', { empId: a.empId }); });
    });
    $all('[data-ask-done]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = ask(b.getAttribute('data-ask-done')); if (!a) return;
        replyModal('Mark done', 'Corrected', 'Message to ' + (a.staffName || 'them') + ' (optional)', false, function (text) { return answer(a, 'done', text); });
      });
    });
    // Their request is answered in the day itself, once the day is saved (dayModal)
    $all('[data-ask-day]', root).forEach(function (b) {
      b.addEventListener('click', function () { var a = ask(b.getAttribute('data-ask-day')); if (a) openDay(a.empId, a.date, b, after); });
    });
    $all('[data-ask-slip]', root).forEach(function (b) {
      b.addEventListener('click', function () { var a = ask(b.getAttribute('data-ask-slip')); if (a) A().go('slip', { empId: a.empId, slipDate: a.date }); });
    });
    $all('[data-ask-answer]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = ask(b.getAttribute('data-ask-answer')); if (!a) return;
        replyModal('Answer', 'Send', 'Your answer. ' + (a.staffName || 'They') + ' will see it.', 'Write your answer.', function (text) { return answer(a, 'done', text); });
      });
    });
    $all('[data-ask-decline]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = ask(b.getAttribute('data-ask-decline')); if (!a) return;
        replyModal('Say no', 'Say no', 'Why not? ' + (a.staffName || 'They') + ' will see this.', true, function (text) { return answer(a, 'declined', text); });
      });
    });
  }
  // required: true, or what to say when nothing is written
  function replyModal(title, okLabel, label, required, done) {
    U.openModal(title, U.field(label, '<textarea id="arText" maxlength="300"></textarea>') + '<div class="err" id="arErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="arNo">Cancel</button><button class="btn" id="arYes">' + esc(okLabel) + '</button></div>', function () {
      $('#arNo').addEventListener('click', U.closeModal);
      $('#arYes').addEventListener('click', function () {
        var text = $('#arText').value.trim();
        if (required && !text) { $('#arErr').textContent = required === true ? 'Write a short reason.' : required; return; }
        U.closeModal(); done(text);
      });
    });
  }
  // since: also those who have left, if they still worked on that day
  function activeStaffDocs(since) {
    var c = Biz.cache;
    return Object.keys(c.staff).map(function (id) { return { id: id, doc: c.staff[id] }; })
      .filter(function (s) { return s.doc.status === 'active' || (since && s.doc.lastWorkingDay >= since); })
      .sort(function (a, b) { return (a.doc.name || '').localeCompare(b.doc.name || ''); });
  }
  function leavesOn(t) {
    return (Biz.cache.upcoming || []).filter(function (l) {
      return l.status !== 'cancelled' && l.status !== 'rejected' && l.from <= t && (l.to || l.from) >= t && (!Biz.cache.staffLoaded || Biz.cache.staff[l.empId]);
    });
  }
  function onLeaveToday(t) {
    var seen = {};
    leavesOn(t).forEach(function (l) { seen[l.empId] = true; });
    return Object.keys(seen).length;
  }

  // ================= LEAVES =================
  function staffFor(empId) { return Biz.cache.staff[empId] || {}; }
  // Late / on time: the server's verdict when it has stamped one, else the same rules locally
  function verdict(l, staff) {
    var cls = Rules.classifyLeave({ from: l.from, to: l.to, duration: l.duration, half: l.half, waived: l.waived },
      Biz.ms(l.appliedAt) || Date.now(), staff || staffFor(l.empId), Biz.cache.biz && Biz.cache.biz.settings, Biz.closureList());
    var working = cls.days.filter(function (x) { return x.working; }).map(function (x) { return x.date; });
    // Days over the daily leave limit (the server ranks requests by who applied first)
    var over = (l.status === 'pending' || l.status === 'approved') && Array.isArray(l.capDates)
      ? l.capDates.filter(function (d) { return working.indexOf(d) >= 0; }) : [];
    if (Array.isArray(l.lateDates)) {
      var late = l.lateDates.length > 0;
      return { late: late, lateDates: l.lateDates, deadline: Biz.ms(l.deadlineAt) || cls.firstDeadline, all: late && l.lateDates.length >= working.length, over: over };
    }
    return { late: cls.anyLate, lateDates: cls.days.filter(function (x) { return x.late; }).map(function (x) { return x.date; }), deadline: cls.firstDeadline, all: cls.allLate, over: over };
  }
  // Badges for the notice rule and the daily leave limit
  function penaltyBadges(l, v) {
    if (l.status === 'cancelled') return '';
    if (l.countAs === 'uninformed') return U.badge('Uninformed', 'exited');
    if ((l.awayDates || []).length && !l.waived) return U.badge('Owner away', 'exited');
    var out = v.late ? (l.waived ? U.badge('Late, waived', 'active') : U.badge(v.all ? 'Late: uninformed' : 'Partly late', 'exited')) : U.badge('On time', 'active');
    if (v.over.length) out += ' ' + (l.waived ? U.badge('Allowed over limit', 'active') : U.badge('Day full: uninformed', 'exited'));
    return out;
  }
  // More offs in a week than Salary rules allow, on a request that waits: nothing is cut, the owner decides
  function weekText(l) {
    if (l.status !== 'pending') return '';
    var c = Biz.cache, emp = Store.getEmployee(l.empId) || {}, seen = {};
    var others = c.pending.concat(c.upcoming || [], c.recentLeaves || [], c.empLeaves || []).filter(function (x) { return x.empId === l.empId && !seen[x.id] && (seen[x.id] = true); })
      .concat((emp.leaves || []).map(function (x) { return { id: 'by hand', from: x.date, to: x.date, duration: x.duration, status: 'approved' }; }));
    return Rules.weekOver(l, others, staffFor(l.empId), Biz.settings(), Biz.closureList(), Biz.policy().weekCap).map(function (w) {
      return 'Offs from ' + U.fmtDay(w.from) + ' to ' + U.fmtDay(w.to) + ': ' + w.offs + ' with this leave. Your limit is ' + Biz.policy().weekCap + ' a week.';
    }).map(function (t) { return '<div class="small row-ic" data-week style="margin-top:6px">' + U.icon('alert') + '<span>' + esc(t) + '</span></div>'; }).join('');
  }
  // How a leave counts by the rule book, and why. One line for all its days, or one for each kind
  var KIND = { informed: 'informed', uninformed: 'uninformed', away: 'taken while the owner is away' };
  function whyCounts(p) {
    return p.why === 'away' ? 'You are away then and staff cannot take leave. They were told, and still asked.' : p.why === 'set' ? 'You chose this.' : p.why === 'late' ? 'Asked less than ' + Biz.settings().noticeHours + ' working hours before.'
      : p.why === 'full' ? 'The daily leave limit is already reached by someone who asked earlier.' : 'Asked in time.';
  }
  function cutText(kind) {
    var p = Biz.policy();
    return kind === 'uninformed' ? 'Extra cut for each full day: ' + p.uninformedRate + ' day’s pay.' : kind === 'away' ? 'Cut for each full day: ' + p.ownerAwayRate + ' day’s pay, always.' : 'No extra cut. It uses their monthly offs.';
  }
  function countsBox(l) {
    if (l.status === 'cancelled' || !l.from) return '';
    var by = {}, list = Biz.leaveAs(l);
    list.forEach(function (p) { var k = p.kind + ' ' + p.why; (by[k] = by[k] || []).push(p); });
    var keys = Object.keys(by), late = keys.length > 1;
    if (!keys.length) return '<div class="small muted" style="margin-top:8px">The shop is closed then, so nothing is counted.</div>';
    return '<div class="counts" data-counts="' + (keys.length === 1 ? by[keys[0]][0].kind : 'mixed') + '">' + keys.map(function (k) {
      var p = by[k][0];
      return '<div class="' + (p.kind === 'informed' ? 'good' : 'bad') + '">' + (late ? '<div class="small muted">' + by[k].map(function (x) { return esc(U.fmtDay(x.date)); }).join(', ') + '</div>' : '') +
        '<strong>Counts as ' + KIND[p.kind] + '</strong><div class="small">' + whyCounts(p) + '</div><div class="small">' + cutText(p.kind) + '</div></div>';
    }).join('') + '</div>' + (l.status !== 'rejected' && notAsked(l) ? '<div class="small row-ic" style="margin-top:6px">' + U.icon('alert') + '<span>You marked “no leave” for these days, but they had asked before that or use an older app, so the ' + Biz.policy().ownerAwayRate + '× cut does not apply.</span></div>' : '');
  }
  function notAsked(l) {
    return Rules.leaveParts(l).some(function (p) { return Rules.awayHit(p.part, Biz.cache.ownerAway[p.date]) && (l.awayDates || []).indexOf(p.date) < 0; });
  }
  // Who else is away on a day: [{ name, part, waiting }], from requests, leaves logged by hand and weekly offs
  function awayOn(d, except) {
    var c = Biz.cache, seen = {}, out = [];
    c.pending.concat(c.upcoming || [], c.recentLeaves || []).forEach(function (l) {
      if (seen[l.id] || l.empId === except || !/^(pending|approved)$/.test(l.status) || (c.staffLoaded && !c.staff[l.empId])) return;
      seen[l.id] = true;
      Rules.leaveParts(l).forEach(function (p) { if (p.date === d) out.push({ id: l.empId, name: (c.staff[l.empId] || {}).name || l.staffName || 'Staff', part: p.part, waiting: l.status === 'pending' }); });
    });
    Store.listEmployees().forEach(function (e) {
      if (e.id === except || e.status === 'exited' || out.some(function (x) { return x.id === e.id; })) return;
      var hand = (e.leaves || []).filter(function (x) { return x.date === d; })[0];
      if (hand) out.push({ id: e.id, name: e.name, part: hand.duration === 'half' ? 'half' : 'full' });
      else if (e.weekOffDay != null && e.weekOffDay !== '' && +e.weekOffDay === Rules.weekday(d)) out.push({ id: e.id, name: e.name, part: 'off' });
    });
    return out;
  }
  var PART = { first: '1st half', second: '2nd half', half: 'Half day', off: 'Weekly off', full: '' };
  function awayNames(d, except) {
    var o = Biz.cache.ownerAway[d], tag = function (name, own, part, waiting) {
      return '<span class="nm2"><b' + (own ? '' : ' translate="no"') + '>' + (own ? name : esc(name)) + '</b>' + (PART[part] ? ' <span>' + PART[part] + '</span>' : '') + (waiting ? ' <span>not answered yet</span>' : '') + '</span>';
    };
    return (o ? [tag('You', true, o.part)] : []).concat(awayOn(d, except).map(function (x) { return tag(x.name, false, x.part, x.waiting); }));
  }
  // The weeks a request falls in, with how many others are away on each day, and who on the days asked for
  function schedule(l) {
    if (!l.from || l.status === 'cancelled' || l.status === 'rejected') return '';
    var to = l.to || l.from, a = Rules.addDays(l.from, -Rules.weekday(l.from)), b = Rules.addDays(to, 6 - Rules.weekday(to)), cells = '', rows = '', free = 0, n = 0;
    for (var d = a; d <= b && n < 49; d = Rules.addDays(d, 1), n++) {
      var who = awayNames(d, l.empId), on = d >= l.from && d <= to, shut = Biz.isClosedDay(d);
      cells += '<div class="d ' + (on ? 'sel' : shut ? 'o' : 'u') + '">' + (+d.slice(8)) + (who.length ? '<i class="away">' + who.length + '</i>' : '') + '</div>';
      if (!on) continue;
      if (who.length) rows += '<div class="sch-row"><span class="small muted">' + esc(U.fmtDay(d)) + '</span><div>' + who.join('') + '</div></div>'; else if (!shut) free++;
    }
    return '<div class="sched" data-sched><div class="small"><strong>Who else is away</strong></div><div class="cal-head" aria-hidden="true">' + U.DOW.map(function (x) { return '<div>' + x[0] + '</div>'; }).join('') + '</div><div class="cal" aria-hidden="true">' + cells + '</div>' +
      (rows || '<div class="small row-ic good" style="margin-top:8px">' + U.icon('checkCircle') + '<span>No one else is away on these days.</span></div>') + (rows && free ? '<div class="small muted" style="margin-top:6px">No one else is away on the other days.</div>' : '') + '</div>';
  }
  // The owner says themself what a leave counts as, and accepts it
  function changeModal(l, after) {
    var now = l.countAs === 'uninformed' ? 'uninformed' : l.waived ? 'informed' : '', book = {};
    Biz.leaveAs(Object.assign({}, l, { waived: false, countAs: '' })).forEach(function (p) { book[KIND[p.kind]] = 1; });
    var opt = function (v, t, sub) { return '<label class="opt"><input type="radio" name="lcAs" value="' + v + '"' + (v === now ? ' checked' : '') + ' /><span>' + t + (sub ? '<br><span class="small muted">' + sub + '</span>' : '') + '</span></label>'; };
    U.openModal('Change how it counts', '<p class="small" style="margin-top:0">' + esc(datesText(l)) + '</p><fieldset class="opts one"><legend>Count this leave as</legend>' +
      opt('', 'By the rule book', Object.keys(book).map(function (k) { return '<span>' + k + '</span>'; }).join(', ')) + opt('informed', 'Informed', cutText('informed')) + opt('uninformed', 'Uninformed', cutText('uninformed')) + '</fieldset>' +
      '<div class="btn-row"><button class="btn ghost" id="lcNo">Back</button><button class="btn" id="lcYes">Accept and save</button></div>', function (m) {
      $('#lcNo').addEventListener('click', U.closeModal);
      $('#lcYes').addEventListener('click', function () {
        var v = m.querySelector('[name=lcAs]:checked').value; U.busy(this, true);
        Biz.decideLeave(l.id, 'approved', { waived: v === 'informed', countAs: v === 'uninformed' ? v : '' }).then(function () { U.closeModal(); U.toast('Leave approved'); if (after) after(); })
          .catch(function (e) { U.closeModal(); U.toast(U.errText(e)); });
      });
    });
  }
  function overText(v) {
    return v.over.length ? 'Daily leave limit already reached on ' + v.over.map(U.fmtDay).join(', ') + ' by someone who applied earlier.' : '';
  }
  function datesText(l) {
    if (l.duration === 'half') return U.fmtDay(l.from) + ' · ' + (l.half === 'second' ? '2nd half' : '1st half');
    var n = Rules.daysBetween(l.from, l.to || l.from) + 1;
    return (n === 1 ? U.fmtDay(l.from) : U.fmtDay(l.from) + ' → ' + U.fmtDay(l.to)) + ' · ' + n + ' day' + (n === 1 ? '' : 's');
  }
  function statusBadge(l) {
    var map = { pending: ['Waiting', 'due'], approved: ['Approved', 'active'], rejected: ['Rejected', 'exited'], cancelled: ['Cancelled', ''] };
    var m = map[l.status] || [l.status, ''];
    return U.badge(m[0], m[1]);
  }
  function leaveCard(l, opts) {
    opts = opts || {};
    var v = verdict(l), tz = Biz.tz();
    var lateTxt = penaltyBadges(l, v);
    var actions = '';
    if (l.status === 'pending') {
      actions = '<div class="btn-row"><button class="btn no sm" data-lv-reject="' + esc(l.id) + '">Say no</button><button class="btn ghost sm" data-lv-change="' + esc(l.id) + '">Change</button><button class="btn sm" data-lv-approve="' + esc(l.id) + '">Accept</button></div>';
    } else if (l.status === 'approved' && l.from >= Biz.today()) {
      actions = '<div class="btn-row"><button class="btn no sm" data-lv-reject="' + esc(l.id) + '">Say no instead</button><button class="btn ghost sm" data-lv-cancel="' + esc(l.id) + '">Cancel leave</button></div>';
    } else if (l.status === 'rejected') {
      actions = '<div class="btn-row"><button class="btn ghost sm" data-lv-approve="' + esc(l.id) + '">Accept instead</button></div>';
    }
    if (l.status === 'approved') actions += '<button class="btn ghost sm" data-lv-change="' + esc(l.id) + '" style="width:auto;margin-top:6px">Change how it counts</button>';
    return '<div class="card leave" data-leave="' + esc(l.id) + '">' +
      '<div class="row between"><strong>' + esc(opts.showName === false ? CATEGORY[l.category] || 'Leave' : l.staffName || staffFor(l.empId).name || 'Staff') + '</strong>' + statusBadge(l) + '</div>' +
      '<div class="small" style="margin-top:2px">' + esc(datesText(l)) + (opts.showName === false ? '' : ' · ' + esc(CATEGORY[l.category] || 'Leave')) + '</div>' +
      (l.reason ? '<div class="small quote">“' + esc(l.reason) + '”</div>' : '') +
      '<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">' + lateTxt +
      '<span class="small muted">applied ' + esc(U.fmtWhen(Biz.ms(l.appliedAt), tz)) + (v.deadline ? ' · deadline ' + esc(U.fmtWhen(v.deadline, tz)) : '') + '</span></div>' +
      (l.status === 'rejected' ? '' : countsBox(l)) + weekText(l) + (l.status === 'pending' ? schedule(l) : '') +
      (l.ownerNote ? '<div class="small muted" style="margin-top:4px">Your note: ' + esc(l.ownerNote) + '</div>' : '') +
      actions + '</div>';
  }
  function wireLeaveButtons(root, after) {
    function find(id) {
      return (Biz.cache.pending || []).concat(Biz.cache.upcoming || [], Biz.cache.inboxRecent || [], Biz.cache.empLeaves || []).filter(function (x) { return x.id === id; })[0] || { id: id };
    }
    $all('[data-lv-approve]', root).forEach(function (b) { b.addEventListener('click', function () { decide(find(b.getAttribute('data-lv-approve')), 'approved', after); }); });
    $all('[data-lv-reject]', root).forEach(function (b) { b.addEventListener('click', function () { rejectModal(find(b.getAttribute('data-lv-reject')), after); }); });
    $all('[data-lv-cancel]', root).forEach(function (b) { b.addEventListener('click', function () { decide(find(b.getAttribute('data-lv-cancel')), 'cancelled', after); }); });
    $all('[data-lv-change]', root).forEach(function (b) { b.addEventListener('click', function () { var l = find(b.getAttribute('data-lv-change')); if (l.from) changeModal(l, after); }); });
  }
  function decide(l, status, after, note) {
    return Biz.decideLeave(l.id, status, note != null ? { note: note } : null).then(function () {
      if (status === 'approved') Device.joy();
      U.toast(status === 'approved' ? 'Leave approved' : status === 'rejected' ? 'Leave rejected' : 'Leave cancelled',
        l.status === 'pending' ? function () { Biz.decideLeave(l.id, 'pending', { note: '' }).catch(function (e) { U.toast(U.errText(e)); }); } : null);
      if (after) after();
    }).catch(function (e) { U.toast(U.errText(e)); });
  }
  function rejectModal(l, after) {
    U.openModal('Say no to this leave', '<p class="small" style="margin-top:0">If ' + esc(l.staffName || 'they') + ' stays away anyway, those days count as <strong>uninformed</strong> (' + Biz.policy().uninformedRate + '-day cut each).</p>' +
      U.field('Reason (optional, they will see it)', '<input id="rjNote" maxlength="300" placeholder="e.g. Sale day, need you in the shop" />') +
      '<div class="btn-row"><button class="btn ghost" id="rjNo">Back</button><button class="btn danger" id="rjYes">Say no</button></div>', function () {
      $('#rjNo').addEventListener('click', U.closeModal);
      $('#rjYes').addEventListener('click', function () { var n = $('#rjNote').value.trim(); U.closeModal(); decide(l, 'rejected', after, n); });
    });
  }

  function renderInbox() {
    var app = $('#app');
    var tab = A().state.inboxTab || 'pending';
    app.innerHTML = U.appbar('Leave requests', { back: true }) + '<div class="screen">' +
      '<div class="seg"><button data-itab="pending" class="' + (tab === 'pending' ? 'active' : '') + '">Waiting (' + Biz.visiblePending().length + ')</button>' +
      '<button data-itab="recent" class="' + (tab === 'recent' ? 'active' : '') + '">All recent</button></div><div id="inBody"></div></div>';
    A().wireBar();
    $all('[data-itab]').forEach(function (b) { b.addEventListener('click', function () { A().state.inboxTab = b.getAttribute('data-itab'); renderInbox(); }); });
    var body = $('#inBody');
    if (tab === 'pending') {
      var list = Biz.visiblePending();
      body.innerHTML = list.length ? list.map(function (l) { return leaveCard(l); }).join('') :
        U.empty('checkCircle', 'No requests waiting', 'New requests pop up here the moment staff apply.');
      wireLeaveButtons(body);
    } else {
      body.innerHTML = U.skel();
      Biz.recentLeaves(60).then(function (list) {
        Biz.cache.inboxRecent = list;
        if (!body.isConnected) return;
        body.innerHTML = list.length ? list.map(function (l) { return leaveCard(l); }).join('') : '<div class="empty small">No leave applications yet.</div>';
        wireLeaveButtons(body, onRoute('leaveInbox', renderInbox));
      }).catch(function (e) { body.innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
    }
  }

  // ================= NOTIFICATIONS =================
  // Everything behind the bell: what needs an answer first, with its buttons, then what is only for the owner to know
  function renderNotices() {
    var app = $('#app'), all = waiting(), tell = all.filter(function (w) { return w.kind === 'cancelled'; }), ask = all.filter(function (w) { return w.kind !== 'cancelled'; });
    var cards = function (list) { return list.map(function (w) { return waitCard(w, 0); }).join(''); };
    app.innerHTML = U.appbar('Notifications', { back: true }) + '<div class="screen notices" id="ntList">' +
      (!all.length ? U.empty('bell', 'Nothing new', 'Leave requests, photos to check and questions from staff show here.') : '') +
      (ask.length ? '<h2 class="section">Needs your answer</h2>' + cards(ask) : '') + (tell.length ? '<h2 class="section">For you to know</h2>' + cards(tell) : '') + '</div>';
    A().wireBar(); wireAnswers($('#ntList'), true);
    Biz.loadNoOut();
  }

  // The urgent pop-up when a new request arrives while the app is open
  function urgentPopup(leaveId) {
    var l = (Biz.cache.pending || []).filter(function (x) { return x.id === leaveId; })[0];
    if (!l) return;
    Device.alertBuzz();
    var count = Biz.visiblePending().length;
    U.openModal('New leave request', leaveCard(l) +
      (count > 1 ? '<div class="small muted" style="margin:6px 0">' + (count - 1) + ' more waiting.</div>' : '') +
      '<button class="btn ghost" id="upLater">Decide later</button>', function (m) {
      wireLeaveButtons(m, function () { U.closeModal(); });
      $('#upLater').addEventListener('click', U.closeModal);
    }, { urgent: true });
  }

  // ================= TODAY =================
  // all: their other days of that month, for the late rule (today's are read by Biz)
  function dayOf(empId, date, att, leaves, all) {
    if (date === Biz.today()) return Biz.dayToday(empId, att, leaves);
    return Biz.evaluateWith(Store.getEmployee(empId) || {}, Biz.cache.staff[empId], date, date, all, leaves).days[0];
  }
  var SET_TO = { present: 'Present', half_informed: 'Half day', half_uninformed: 'Half day', half_away: 'Half day', off: 'Day off' }; // days the owner set
  // How someone's day is going. line: in words; k: in, late, out, ask, away, miss, soon, none; small: two or
  // three words for under a face
  function todayOf(s) {
    var c = Biz.cache, t = Biz.today(), tz = Biz.tz(), a = c.today[s.id] || {}, sh = Rules.shiftOf(s.doc, Biz.settings());
    var mine = leavesOn(t).filter(function (l) { return l.empId === s.id; }), leave = mine[0];
    var is = function (k, line, cls, small, lateMin) { return { k: k, line: line, cls: cls, small: small, lateMin: lateMin || 0 }; };
    if (s.doc.blocked) return is('away', Billing.shown() ? 'Paused (not covered by your plan)' : 'Paused', 'muted', 'Paused');
    if (a.ownerStatus) {
      var label = (Rules.OVERRIDES[a.ownerStatus] || {}).label;
      return is(a.ownerStatus === 'present' ? 'in' : 'away', 'Corrected by you: ' + label, 'muted', SET_TO[a.ownerStatus] || 'Leave');
    }
    if (a.checkIn) {
      var day = dayOf(s.id, t, a, mine), inMs = Biz.ms(a.checkIn.at), late = day.flags.lateMin || 0, isLate = late > 0, outMs = a.checkOut && Biz.ms(a.checkOut.at);
      var cut = a.checkOut && day.cut || (day.lateHalf ? 0.5 : 0);
      return is(a.checkOut ? 'out' : isLate ? 'late' : 'in', 'In ' + U.fmtTime(inMs, tz) + (isLate ? ' (' + U.fmtMins(late) + ' late)' : '') + (a.checkOut ? ' · Out ' + U.fmtTime(outMs, tz) : '') + (cut ? cut === 1 ? ' · Absent' : ' · Half day' : ''),
        cut ? cut === 1 ? 'red' : 'amber' : isLate ? 'amber' : 'green', cut && a.checkOut ? cut === 1 ? 'Absent' : 'Half day' : a.checkOut ? 'Out ' + U.fmtTime(outMs, tz) : U.fmtTime(inMs, tz), isLate ? late : 0);
    }
    if (a.askIn) return a.askInOk === false ? is('miss', 'Photo not accepted', 'red', 'Not accepted') : is('ask', 'Photo waiting for your answer', 'amber', 'Photo sent');
    if (leave) return is('away', (leave.duration === 'half' ? 'Half-day leave' : 'On leave') + (leave.status === 'pending' ? ' (waiting for you)' : ''), 'blue', leave.duration === 'half' ? 'Half day' : 'Leave');
    if (!(s.doc.attendanceFrom && s.doc.attendanceFrom <= t)) return is('none', 'Not on app attendance', 'muted', '');
    if (s.doc.weekOffDay != null && s.doc.weekOffDay !== '' && +s.doc.weekOffDay === Rules.weekday(t)) return is('away', 'Weekly off', 'muted', 'Weekly off');
    if (Date.now() < Rules.atLocal(t, sh.startMin, tz)) return is('soon', 'Shift starts ' + U.fmtHM(sh.start), 'muted', U.fmtHM(sh.start));
    return is('miss', 'Not checked in', 'red', 'Not in yet');
  }
  // Change today for someone: opens the day with what the app worked out
  // The same for one person's page; null while they are not on app attendance
  function todayFor(id) { var doc = Biz.cache.staff[id], d = doc && Biz.cache.biz && todayOf({ id: id, doc: doc }); return d && d.k !== 'none' ? d : null; }
  function fixToday(id, btn, after) { openDay(id, Biz.today(), btn, after); }
  // Any day: a past one is read with the month before it, which the late rule needs
  function openDay(id, date, btn, after) {
    var now = date === Biz.today(), e = Store.getEmployee(id); if (!e) return;
    btn.disabled = true;
    Promise.all([Biz.leavesFor(id), now ? Biz.monthRead(id) : Biz.attendanceFor(id, date.slice(0, 8) + '01', date)]).then(function (r) {
      var a = (now ? Biz.cache.today[id] : r[1][date]) || {};
      dayModal(e, dayOf(id, date, a, r[0], now ? undefined : r[1]), a, r[0], after);
    })
      .catch(function (err) { U.toast(U.errText(err)); })
      .then(function () { btn.disabled = false; });
  }
  // ================= ATTENDANCE: everyone on one day, each as a bar from opening to closing =================
  // A day that is over, in the words todayOf uses; gone: counts as absent
  function pastOf(day) {
    var f = day.flags, tz = Biz.tz(), is = function (k, small, cls) { return { k: k, small: small, cls: cls || 'muted', lateMin: f.lateMin || 0, gone: day.cut === 1 }; };
    if (f.waiting) return is('ask', 'Photo sent', 'amber');
    if (day.source === 'owner') return is(day.status === 'present' ? 'out' : 'away', day.label === 'Present' ? 'Present' : day.status === 'half' ? 'Half day' : day.status === 'off' ? 'Day off' : 'Leave');
    if (day.cut) return is('out', day.cut === 1 ? 'Absent' : 'Half day', day.cut === 1 ? 'red' : 'amber');
    if (day.lateHalf) return is('out', 'Half day', 'amber');
    if (day.inAt) return f.missingOut ? is('out', 'No check-out', 'amber') : is('out', U.fmtTime(day.inAt, tz) + ' – ' + U.fmtTime(day.outAt, tz), f.lateMin ? 'amber' : 'muted');
    if (day.status === 'closed') return is('away', 'Closed');
    if (day.status === 'absent') return is('miss', 'Absent', 'red');
    if (day.status === 'half') return is('away', 'Half day', 'blue');
    if (day.status === 'leave') return day.label === 'Weekly off' ? is('away', 'Weekly off') : is('away', 'Leave', 'blue');
    return is('none', 'Not on app attendance');
  }
  var DAY_FILTERS = [['all', 'All'], ['in', 'At work'], ['came', 'Came'], ['late', 'Late'], ['ask', 'Waiting'], ['noout', 'No check-out'], ['miss', 'Not in yet'], ['gone', 'Absent'], ['away', 'Away'], ['out', 'Checked out']];
  function inFilter(r, f, now) {
    var k = r.d.k;
    return f === 'all' || (f === 'in' ? now && (k === 'in' || k === 'late') : f === 'came' ? !now && k === 'out' : f === 'noout' ? !!(r.day && r.day.flags.decide) : f === 'late' ? r.d.lateMin > 0
      : f === 'miss' ? now && k === 'miss' : f === 'gone' ? !now && (k === 'miss' || r.d.gone) : f === 'out' ? now && k === 'out' : k === f);
  }
  function hourText(min) { return min % 60 ? U.fmtHM(Rules.minToHM(min)) : (Math.floor(min / 60) % 12 || 12) + (min % 1440 >= 720 ? ' PM' : ' AM'); }
  function renderToday() {
    var app = $('#app'), st = A().state, t = Biz.today(), c = Biz.cache, tz = Biz.tz(), first = Rules.addDays(t, -6);
    if (!(st.attDay >= first && st.attDay < t)) st.attDay = null;
    var date = st.attDay || t, now = date === t, got = st.attRead[date], strip = '';
    for (var i = 0; i < 7; i++) {
      var iso = Rules.addDays(first, i);
      strip += '<button data-date="' + iso + '" aria-pressed="' + (iso === date) + '"><span>' + U.DOW[Rules.weekday(iso)] + '</span><b>' + (+iso.slice(8)) + '</b></button>';
    }
    app.innerHTML = U.appbar('Attendance') + '<div class="screen"><div class="week" role="group" aria-label="Day">' + strip + '</div><div id="dayBox"></div></div>';
    A().wireBar();
    $all('[data-date]').forEach(function (b) {
      b.addEventListener('click', function () { st.attDay = b.getAttribute('data-date'); renderToday(); });
    });
    var box = $('#dayBox');
    if (!c.staffLoaded || (now ? !c.todayLoaded : !got)) {
      box.innerHTML = U.skel('rows', 'Connecting… attendance shows here once the phone is online.');
      if (now || !c.staffLoaded) return;
      var read = st.attRead;
      Biz.periodData(date, date).then(function (r) { read[date] = r; if (box.isConnected) renderToday(); })
        .catch(function (e) { if (box.isConnected) box.innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
      return;
    }
    var shop = Rules.shiftOf({}, Biz.settings()), lo = shop.startMin, hi = shop.endMin;
    var minOf = function (p) { var at = p && Biz.ms(p.at); return at ? Rules.localDateOf(at, tz) > date ? 1440 : Rules.localMinOf(at, tz) : null; };
    var rows = activeStaffDocs(now ? '' : date).map(function (s) {
      var a = (now ? c.today[s.id] : got.attendance(s.id)[date]) || {}, out = a.checkOut || {}, day = null;
      // A check-out keeps the shift it was made under
      var sh = Rules.shiftOf(out.start ? { shiftStart: out.start, shiftEnd: out.end } : s.doc, Biz.settings());
      if (!now) { day = dayOf(s.id, date, a, got.leaves(s.id), got.attendance(s.id)); if (day.status === 'na') return null; }
      lo = Math.min(lo, sh.startMin); hi = Math.max(hi, sh.endMin);
      return { s: s, a: a, day: day, sh: sh, d: now ? todayOf(s) : pastOf(day), from: minOf(a.checkIn), to: minOf(a.checkOut) };
    }).filter(Boolean);
    var pc = function (min) { return Math.max(0, Math.min(100, (min - lo) / (hi - lo) * 100)); };
    var nowMin = Rules.localMinOf(Date.now(), tz), nowAt = now && nowMin > lo && nowMin < hi ? pc(nowMin) : null;
    var piece = function (cls, a, b, n) { return b > a || (b === a && cls === 'on') ? '<i class="' + cls + '" style="left:' + a.toFixed(1) + '%;width:' + (b - a).toFixed(1) + '%;animation-delay:' + Math.min(n, 12) * 35 + 'ms"></i>' : ''; };
    var row = function (r, n) {
      var d = r.d, bar = '', openEnd = r.to == null && !now; // never checked out: striped to the end of the shift
      if (r.from != null) bar = (d.lateMin ? piece('gap', pc(r.sh.startMin), pc(r.from), n) : '') + piece('on' + (openEnd ? ' open' : ''), pc(r.from), pc(r.to != null ? r.to : now ? nowMin : r.sh.endMin), n);
      var said = !now || !r.from || /^(Half day|Absent|Present|Leave|Day off)$/.test(d.small) ? d.small || 'Not on app attendance'
        : d.k === 'out' ? U.fmtTime(Biz.ms(r.a.checkIn.at), tz) + ' – ' + U.fmtTime(Biz.ms(r.a.checkOut.at), tz) : 'In ' + d.small;
      return '<button class="tl" data-today-emp="' + esc(r.s.id) + '" data-n="' + n + '">' + U.avatar(r.s.doc.name, Biz.face(r.s.id)) +
        '<span class="tl-in"><span class="n"><b translate="no">' + esc(r.s.doc.name) + '</b><span class="said ' + (d.k === 'ask' ? 'blue' : d.cls === 'green' ? 'muted' : d.cls) + '">' + esc(said) + '</span></span>' +
        '<span class="lane' + (d.k === 'ask' ? ' wait' : '') + '">' + bar + '</span></span></button>';
    };
    var count = function (f) { return rows.filter(function (r) { return inFilter(r, f, now); }).length; };
    if (!count(st.attFilter || 'all')) st.attFilter = 'all';
    var on = st.attFilter || 'all', list = rows.filter(function (r) { return inFilter(r, on, now); });
    box.innerHTML = (Biz.isClosedDay(date) ? '<div class="card warn">' + (now ? 'Shop closed today. Nothing is counted.' : 'The shop was closed this day. Nothing is counted.') + '</div>' : '') +
      (!rows.length ? (now ? '<div class="card">' + (Store.listEmployees().length ? U.empty('users', 'No active staff') : U.empty('users', 'No staff yet', 'Add your first employee: name, joining date and salary.')) + A().ADD_BTN + '</div>' : U.empty('users', 'No one worked here on this day'))
        : U.chips(DAY_FILTERS.map(function (f) { return [f[0], f[1], count(f[0])]; }), on) +
          '<div class="time' + (A().drawn('today' + date) ? '' : ' grow') + '"><div class="hours"><span' + (nowAt != null && nowAt < 24 ? ' class="hid"' : '') + '>' + hourText(lo) + '</span><span' + (nowAt > 76 ? ' class="hid"' : '') + '>' + hourText(hi) + '</span></div>' +
          (nowAt != null ? '<div class="nowl" style="left:calc(66px + (100% - 80px) * ' + (nowAt / 100).toFixed(3) + ')"><span>' + hourText(nowMin) + '</span></div>' : '') + list.map(row).join('') + '</div>' +
          '<div class="hint">Tap a person to change their day. Your choice always counts, even if they check in or out later.</div>');
    if ($('[data-act="add"]', box)) $('[data-act="add"]', box).addEventListener('click', A().addStaff);
    U.onChip(box, function (f) { st.attFilter = f; renderToday(); });
    $all('[data-today-emp]', box).forEach(function (b) {
      var r = list[+b.getAttribute('data-n')], id = r.s.id;
      b.addEventListener('click', function () {
        if (now && r.d.k === 'ask') return A().go('asks');
        if (now) return fixToday(id, b);
        var e = Store.getEmployee(id); if (!e) return;
        dayModal(e, r.day, r.a, got.leaves(id), function () { delete st.attRead[date]; if (st.route === 'today') renderToday(); });
      });
    });
    Biz.loadFaces().then(function (more) { if (more) A().onData('faces'); });
  }

  // ================= CHECK-INS SENT AS A PHOTO =================
  // All on one screen: turn down the wrong ones, then accept the rest
  var photoOf = {}; // photo id: its picture, so that a redraw does not load them all again
  function showPic(box, id) {
    var show = function (data) { photoOf[id] = data; if (data) box.innerHTML = '<img alt="" src="' + data + '" />'; else box.textContent = 'No photo'; };
    if (photoOf[id]) show(photoOf[id]); else Biz.photo(id).then(show).catch(function (e) { box.textContent = U.errText(e); });
  }
  function renderAsks() {
    var app = $('#app'), tz = Biz.tz(), t = Biz.today(), list = Biz.visibleAsks();
    app.innerHTML = U.appbar('Check-in photos', { back: true }) + '<div class="screen">' + (list.length
      ? '<p class="small muted" style="margin-top:0">The app could not confirm where they were. Look for your shop and the right person. Until you answer, it does not count as attendance.</p><div class="asks">' +
        list.map(function (x) {
          var s = Biz.cache.staff[x.empId] || {}, a = x.ask;
          return '<div class="card ask-card" data-ask="' + esc(x.key) + '"><button class="ask-pic" aria-label="Open the photo"></button>' +
            '<strong class="ask-name">' + esc(s.name || 'Staff') + '</strong>' +
            '<div class="small">' + (x.which === 'in' ? 'Check in' : 'Check out') + ' ' + esc(U.fmtTime(x.at, tz)) + '</div>' + (x.date === t ? '' : '<div class="small">' + esc(U.fmtDay(x.date)) + '</div>') +
            '<div class="small ' + (a.why === 'away' ? 'red' : 'muted') + '">' + esc(whyText(a)) + '</div>' + (a.left ? '<div class="small" translate="no">' + esc(leftText(a)) + '</div>' : '') +
            '<div class="small amber" data-often="' + esc(x.empId) + '"></div>' +
            '<div class="btn-row"><button class="btn no sm" data-no>Say no</button><button class="btn sm" data-yes>Accept</button></div></div>';
        }).join('') + '</div>' + (list.length > 1 ? '<button class="btn" id="askAll">Accept all ' + list.length + '</button>' : '')
      : U.empty('checkCircle', 'Nothing waiting', 'When the app cannot confirm where someone is, their photo comes here.')) + '</div>';
    A().wireBar();
    list.forEach(function (x, i) {
      var card = $all('[data-ask]')[i], pic = card.querySelector('.ask-pic');
      showPic(pic, x.ask.photo);
      pic.addEventListener('click', function () { showPhoto(x.ask.photo); });
      card.querySelector('[data-yes]').addEventListener('click', function () { answerPhotos([x], true, this); });
      card.querySelector('[data-no]').addEventListener('click', function () { answerPhotos([x], false, this); });
    });
    if ($('#askAll')) $('#askAll').addEventListener('click', function () {
      var b = this;
      U.confirmBox('Accept all ' + list.length + '?', 'Each one counts as a check-in or check-out at the time shown.', 'Accept').then(function (ok) { if (ok) answerPhotos(list, true, b); });
    });
    // Someone who needs this often: their phone or the shop's range wants a look
    var ids = {}; list.forEach(function (x) { ids[x.empId] = 1; });
    Object.keys(ids).forEach(function (id) {
      Biz.attendanceFor(id, t.slice(0, 8) + '01', t).then(function (m) {
        var n = Object.keys(m).filter(function (k) { return m[k].askIn || m[k].askOut; }).length;
        if (n >= 3) $all('[data-often="' + id + '"]').forEach(function (el) { el.textContent = I18N.t(n + ' days this month'); });
      }).catch(function () { /* only a hint */ });
    });
  }

  // ================= EMPLOYEE: ATTENDANCE TAB =================
  var STATUS_CLASS = { present: 'p', leave: 'l', half: 'h', absent: 'a', closed: 'c', off: 'o', na: 'n', pending: 'q', upcoming: 'u' };
  function dayClass(day) {
    if (day.status === 'present' && !day.tracked && day.source !== 'owner' && !day.inAt) return 'x';
    var cls = STATUS_CLASS[day.status] || 'x';
    if ((day.status === 'leave' || day.status === 'half') && day.parts.some(function (p) { return p.kind !== 'informed'; })) cls += ' bad';
    return cls;
  }
  function calendar(days, monthYM, todayIso) {
    var first = monthYM + '-01';
    var lead = Rules.weekday(first);
    var cells = '';
    for (var i = 0; i < lead; i++) cells += '<div class="d n"></div>';
    days.forEach(function (day) {
      var flags = day.flags || {};
      var dot = flags.lateMin || flags.earlyMin || flags.missingOut || flags.waiting ? '<i class="flag"></i>' : '';
      cells += '<button class="d ' + dayClass(day) + (day.date === todayIso ? ' today' : '') + (day.source === 'owner' ? ' fixed' : '') + '" data-day="' + day.date + '">' + (+day.date.slice(8)) + dot + '</button>';
    });
    return '<div class="cal-head">' + U.DOW.map(function (d) { return '<div>' + d[0] + '</div>'; }).join('') + '</div><div class="cal">' + cells + '</div>' +
      '<div class="legend"><span><i class="d p"></i>Present</span><span><i class="d l"></i>Leave</span><span><i class="d l bad"></i>Uninformed</span><span><i class="d h"></i>Half day</span><span><i class="d c"></i>Closed</span><span><i class="flag"></i>Late / early</span></div>';
  }
  function monthBounds(ym) {
    var p = ym.split('-'), y = +p[0], m = +p[1];
    var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: ym + '-01', to: ym + '-' + String(last).padStart(2, '0') };
  }
  // Only the answer for the month on screen is drawn: one for a month the owner has already left can
  // arrive later and would otherwise replace the calendar
  var attToken = 0;
  function attendanceTab(e, body) {
    var st = A().state, my = ++attToken;
    var ym = st.attMonth || Biz.today().slice(0, 7);
    var staffDoc = Biz.cache.staff[e.id];
    var head = '<div class="card"><div class="row between"><button class="icon-btn dark" id="atPrev" aria-label="Previous month">' + U.icon('chevLeft') + '</button><strong>' + U.monthLabel(ym) + '</strong><button class="icon-btn dark" id="atNext" aria-label="Next month">' + U.icon('chev') + '</button></div><div id="atCal">' + U.skel('cal') + '</div><div id="atSum"></div></div>';
    if (!e.attendanceFrom) {
      head = '<div class="card warn">App attendance is off for ' + esc(e.name) + '. Tap the pencil at the top, add their Gmail and turn on <strong>Track attendance in the app</strong>. Until then the calendar shows only leaves you log by hand.</div>' + head;
    }
    body.innerHTML = head;
    function shift(n) { var p = ym.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1 + n, 1)); st.attMonth = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); attendanceTab(e, body); }
    $('#atPrev').addEventListener('click', function () { shift(-1); });
    $('#atNext').addEventListener('click', function () { shift(1); });
    var mb = monthBounds(ym);
    Promise.all([Biz.attendanceFor(e.id, mb.from, mb.to), Biz.leavesFor(e.id)]).then(function (r) {
      if (!body.isConnected || my !== attToken) return;
      var att = r[0], leaves = r[1];
      Biz.cache.empLeaves = leaves;
      var res = Biz.evaluateWith(e, staffDoc, mb.from, mb.to, att, leaves);
      $('#atCal').innerHTML = calendar(res.days, ym, Biz.today());
      $('#atSum').innerHTML = sums(res) + '<div class="hint">Salary uses the pay period (30 days ending 10 days before pay day), worked out automatically in the Salary tab.</div>';
      $all('[data-day]', body).forEach(function (b) {
        b.addEventListener('click', function () {
          var date = b.getAttribute('data-day');
          var day = res.days.filter(function (x) { return x.date === date; })[0];
          dayModal(e, day, att[date] || {}, leaves, function () { if (body.isConnected) attendanceTab(e, body); });
        });
      });
    }).catch(function (err) { var el = $('#atCal'); if (el && my === attToken) el.innerHTML = '<div class="empty small">' + esc(U.errText(err)) + '</div>'; });
  }
  function partsText(day) { return day.parts.map(function (p) { return (p.days === 1 ? 'Full day ' : 'Half day ') + KIND[p.kind]; }).join(' + '); }
  // The month in four figures, under its calendar
  function sums(res) {
    var half = function (n) { return Math.round(n * 2) / 2; };
    return '<div class="sum">' + [['Present', res.stats.present], ['Late', res.stats.late], ['Informed', half(res.informedDays)], ['Uninformed', half(res.uninformedDays)]].map(function (x) {
      return '<div><b>' + x[1] + '</b><span>' + x[0] + '</span></div>';
    }).join('') + '</div>';
  }

  function punchLine(label, p, tz) {
    if (!p) return '';
    var st = Biz.cache.stores.filter(function (s) { return s.id === p.storeId; })[0];
    return '<div class="list-row"><div><strong>' + label + ' ' + esc(U.fmtTime(Biz.ms(p.at), tz)) + '</strong><div class="small muted">' +
      esc(p.asked ? 'Photo accepted by you' : (st ? st.name : 'Store') + ' · ' + (p.wifi ? 'by shop Wi-Fi' : Device.fmtM(p.dist || 0) + ' away · GPS ±' + Device.fmtM(p.acc || 0))) + '</div>' + (p.left ? '<div class="small" translate="no">' + esc(leftText(p)) + '</div>' : '') + '</div>' +
      '<button class="btn ghost sm" style="width:auto" data-photo="' + esc(p.photo) + '">Photo</button></div>';
  }
  function dayModal(e, day, att, leaves, after) {
    var tz = Biz.tz();
    var ask = (Biz.cache.corrections || []).filter(function (a) { return a.empId === e.id && a.field === 'day' && a.date === day.date; })[0];
    var paid = ask && (e.months || []).filter(function (m) { return m.periodStart <= day.date && m.periodEnd >= day.date; })[0];
    var flags = day.flags || {};
    var flagTxt = [];
    if (flags.lateMin) flagTxt.push(U.fmtMins(flags.lateMin) + ' late');
    if (day.lateNo && !day.counting) flagTxt.push('late ' + day.lateNo + ' of ' + day.lateOf);
    if (flags.earlyMin) flagTxt.push('left ' + U.fmtMins(flags.earlyMin) + ' early');
    if (flags.missingOut) flagTxt.push('no check-out');
    if (flags.waiting) flagTxt.push('photo waiting for your answer');
    var apps = leaves.filter(function (l) { return l.status !== 'cancelled' && Rules.leaveParts(l).some(function (p) { return p.date === day.date; }); });
    var counted = flags.decide ? 'Waiting for your answer' : day.parts.length ? partsText(day) : 'Nothing deducted';
    // Half day and Leave count as the rule book says for this day; the other ways are one tap further
    var half = Biz.byRuleBook(e, day.date, 0.5, leaves), whole = Biz.byRuleBook(e, day.date, 1, leaves), main = ['', 'present', half.status, whole.status, 'off'];
    var WHY = { away: 'you were away and leave was not allowed', set: 'you chose this for their leave', late: 'asked too late', full: 'the daily leave limit was reached', rejected: 'the leave was not accepted', none: 'no leave was asked for', off: 'their weekly off', ok: 'asked in time' };
    var opt = function (k, name, sub) {
      return '<label class="opt"><input type="radio" name="dmFix" value="' + k + '"' + ((att.ownerStatus || '') === k ? ' checked' : '') + ' /><span>' + (name || esc(Rules.OVERRIDES[k].label)) + (sub || '') + '</span></label>';
    };
    var by = function (x) { return '<br><span class="small muted"><span>' + KIND[x.status.split('_')[1]] + '</span>: <span>' + WHY[x.why] + '</span></span>'; };
    var other = Object.keys(Rules.OVERRIDES).filter(function (k) { return main.indexOf(k) < 0 && (!/_away$/.test(k) || k === att.ownerStatus); });
    var opts = opt('', 'Automatic (from attendance)') + opt('present') + opt(half.status, 'Half day', by(half)) + opt(whole.status, 'Leave', by(whole)) + opt('off');
    var more = '<details class="more-opts"' + (other.indexOf(att.ownerStatus) >= 0 ? ' open' : '') + '><summary>Count it in another way' + U.chev() + '</summary><div class="opts">' + other.map(function (k) { return opt(k); }).join('') + '</div></details>';
    U.openModal(U.fmtDay(day.date) + ' · ' + e.name,
      '<div class="list-row"><span class="muted">Status</span><strong>' + esc(day.label || day.status) + '</strong></div>' +
      '<div class="list-row"><span class="muted">Counts as</span><strong>' + esc(counted) + '</strong></div>' +
      (flagTxt.length ? '<div class="list-row"><span class="muted">Flags</span><strong class="amber">' + esc(flagTxt.map(function (x) { return I18N.isHi() && I18N.tr(x) || x; }).join(', ')) + '</strong></div>' : '') +
      punchLine('In', att.checkIn, tz) + punchLine('Out', att.checkOut, tz) +
      (day.workedMin ? '<div class="list-row"><span class="muted">Time in shop</span><strong>' + Math.floor(day.workedMin / 60) + 'h ' + (day.workedMin % 60) + 'm</strong></div>' : '') +
      apps.map(function (l) { return '<div class="small muted" style="margin:6px 0"><span>Leave application:</span> ' + esc(datesText(l)) + ' · ' + esc(l.status) + '</div>'; }).join('') +
      (flags.decide ? '<div class="card warn small" style="margin:10px 0 0">They never checked out, so the app does not know how long they worked. Choose what this day counts as.</div>' : '') +
      (ask ? '<div class="card alert" id="dmAsk" style="margin:10px 0 0;cursor:default"><strong>' + esc((ask.staffName || e.name) + ' asked to correct this day') + '</strong>' + askText(ask) +
        (paid ? '<div class="small amber" style="margin-top:6px">' + esc('The salary for ' + A().monthLabel(A().salaryMonthForPayDate(paid.payDate)) + ' is saved already and does not change by itself. If this day changes the pay, edit that payslip too.') + '</div>' : '') +
        '<button class="btn no sm" data-ask-decline="' + esc(ask.id) + '" style="width:auto;margin-top:8px">Say no</button></div>' : '') +
      '<div style="height:8px"></div>' +
      '<fieldset class="opts"><legend>Correct this day (only you can)</legend>' + opts + '</fieldset>' + more +
      U.field('Note', '<input id="dmNote" value="' + esc(att.ownerNote || '') + '" placeholder="e.g. Phone was dead, came on time" />', ask ? 'They will see this note.' : '') +
      '<div class="err" id="dmErr" role="alert"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="dmClose">Close</button><button class="btn" id="dmSave">Save</button></div>' +
      (A().state.route === 'emp' ? '' : '<button class="btn text" id="dmAll" style="width:100%;margin-top:6px">See all their days</button>'),
      function (m) {
        $all('[data-photo]', m).forEach(function (b) { b.addEventListener('click', function () { showPhoto(b.getAttribute('data-photo')); }); });
        $('#dmClose').addEventListener('click', U.closeModal);
        if (ask) {
          wireCorrections($('#dmAsk'), after);
          $all('[name="dmFix"]').forEach(function (r) { r.addEventListener('change', function () { $('#dmErr').textContent = ''; }); });
        }
        if ($('#dmAll')) $('#dmAll').addEventListener('click', function () { A().state.attMonth = null; A().go('emp', { empId: e.id, tab: 'attendance' }); });
        $('#dmSave').addEventListener('click', function () {
          var v = m.querySelector('[name=dmFix]:checked').value, note = $('#dmNote').value.trim();
          if (ask) {
            // Told as corrected only when a day was really saved: with nothing chosen there is nothing to answer
            if (!v && !att.ownerStatus) { $('#dmErr').textContent = 'Choose what this day counts as, or say no.'; return; }
            var btn = this, label = v ? Rules.OVERRIDES[v].label : 'Automatic (from attendance)';
            U.busy(btn, true);
            Biz.ownerFix(e.id, day.date, v || null, note).then(function () {
              delete A().state.attRead[day.date];
              return Biz.answerCorrection(ask.id, 'done', label + (note ? ' · ' + note : ''));
            }).then(function () { Device.joy(); U.closeModal(); U.toast('Done. ' + (ask.staffName || e.name) + ' is told.'); if (after) after(); })
              .catch(function (err) { U.busy(btn, false); if ($('#dmErr')) $('#dmErr').textContent = U.errText(err); });
            return;
          }
          if (v === (att.ownerStatus || '') && note === (att.ownerNote || '')) { U.closeModal(); return; }
          if (!v && !att.ownerStatus && !att.checkIn) { U.closeModal(); return; }
          var set = function (status, text) { return Biz.ownerFix(e.id, day.date, status || null, text).then(function () { if (after) after(); }); };
          var failed = function (err) { U.toast(U.errText(err)); };
          set(v, note).then(function () { U.closeModal(); U.toast('Day updated', function () { set(att.ownerStatus, att.ownerNote || '').catch(failed); }); }).catch(failed);
        });
      });
  }
  function showPhoto(photoId) {
    var holder = document.createElement('div');
    holder.className = 'photo-view';
    holder.innerHTML = '<div class="empty small" style="color:#fff">Loading photo…</div>';
    holder.addEventListener('click', function () { holder.remove(); });
    document.body.appendChild(holder);
    Biz.photo(photoId).then(function (data) {
      holder.innerHTML = data ? '<img alt="Check-in photo" src="' + data + '" /><div class="small">Tap to close</div>' : '<div class="empty small" style="color:#fff">Photo no longer kept (older than the retention period).</div>';
    }).catch(function (e) { holder.innerHTML = '<div class="empty small" style="color:#fff">' + esc(U.errText(e)) + '</div>'; });
  }

  // App leave applications for one employee (inside the Leaves tab)
  function appLeavesSection(e, box) {
    if (!Biz.cache.staff[e.id]) { box.innerHTML = ''; return; }
    box.innerHTML = '<h2 class="section">Applied in the app</h2>' + U.skel();
    Biz.leavesFor(e.id).then(function (list) {
      Biz.cache.empLeaves = list;
      if (!box.isConnected) return;
      box.innerHTML = '<h2 class="section">Applied in the app</h2>' + (list.length ? list.map(function (l) { return leaveCard(l, { showName: false }); }).join('')
        : '<div class="empty small">No applications from ' + esc(e.name) + ' yet.</div>');
      wireLeaveButtons(box, function () { appLeavesSection(e, box); });
    }).catch(function (err) { box.innerHTML = '<div class="empty small">' + esc(U.errText(err)) + '</div>'; });
  }

  // ================= SHOP & ATTENDANCE SETTINGS =================
  // Each row shows what is set now and opens a small form for only that
  var SHOP = {
    biz: { title: 'Business details', checks: [['#shName', Rules.checkBusinessName, { empty: 'Enter the business name.' }], ['#shOwner', Rules.checkName, { empty: 'Enter the owner’s name.' }],
      ['#shPhone', Rules.checkPhone, { optional: true }], ['#shEmail', Rules.checkEmail, { optional: true }]],
      html: function (b) {
        return U.field('Business name', '<input id="shName" maxlength="80" value="' + esc(b.name || '') + '" />') +
          U.field('Business domain', '<select id="shCat">' + categoryOptions(b.category || '') + '</select>') +
          U.field('Type of business', '<input id="shType" maxlength="80" value="' + esc(b.type || '') + '" placeholder="e.g. Mobile phone shop" />') +
          '<div class="grid2">' + U.field('City', '<input id="shCity" maxlength="60" value="' + esc(b.city || '') + '" />') +
          U.field('Address', '<input id="shAddr" maxlength="200" value="' + esc(b.address || '') + '" />') + '</div>' +
          U.field('Google Maps link', '<input id="shMaps" inputmode="url" value="' + esc(b.mapsUrl || '') + '" placeholder="Paste the link here" />', 'Open your shop in Google Maps, tap Share, then Copy link, and paste it here. Later, this will help you build your business better.') +
          U.field('Owner name', '<input id="shOwner" maxlength="60" value="' + esc(b.ownerName || '') + '" />') +
          U.field('Owner mobile', '<div class="prefixed"><span>+91</span><input id="shPhone" type="tel" inputmode="numeric" maxlength="18" autocomplete="tel-national" value="' + esc(b.ownerPhone || '') + '" placeholder="10-digit mobile number" /></div>') +
          U.field('Owner email', '<input id="shEmail" type="email" autocapitalize="none" maxlength="120" value="' + esc(b.ownerEmail || '') + '" />');
      },
      save: function (ok) {
        if (mapsLink($('#shMaps').value) === null) return 'Paste a link from Google Maps (Share → Copy link), or leave it empty.';
        return Biz.updateBusiness({ name: ok['#shName'], category: $('#shCat').value, type: $('#shType').value.trim(), city: $('#shCity').value.trim(),
          address: $('#shAddr').value.trim(), mapsUrl: mapsLink($('#shMaps').value), ownerName: ok['#shOwner'], ownerPhone: ok['#shPhone'], ownerEmail: ok['#shEmail'] });
      } },
    hours: { title: 'Shop hours',
      html: function (b, s) {
        return '<div class="days seven">' + U.DAYS.map(function (d, i) {
          return '<label class="daychip"><input type="checkbox" data-open="' + i + '"' + (s.openDays[i] ? ' checked' : '') + ' /><span>' + d.slice(0, 3) + '</span></label>';
        }).join('') + '</div><div class="grid2">' + U.field('Opens at', '<input id="shOpen" type="time" value="' + s.openTime + '" />') + U.field('Closes at', '<input id="shClose" type="time" value="' + s.closeTime + '" />') + '</div>' +
          '<div class="hint">Default shift for every staff member (you can give anyone their own hours in Edit). On days the shop is closed nobody marks attendance and nothing is added or cut.</div>';
      },
      save: function () {
        var open = $all('[data-open]').map(function (x) { return x.checked; }), ot = $('#shOpen').value, ct = $('#shClose').value;
        return !open.some(Boolean) ? 'The shop must be open at least one day.' : (Rules.hmToMin(ct) || 0) <= (Rules.hmToMin(ot) || 0) ? 'Closing time must be after opening time.'
          : Biz.updateSettings({ openDays: open, openTime: ot, closeTime: ct });
      } },
    late: { title: 'Late after',
      html: function (b, s) {
        return U.field('Late after (minutes)', '<input id="shGrace" type="number" inputmode="numeric" min="0" max="240" value="' + s.lateGraceMin + '" />') +
          U.field('Flag missing check-out after (min)', '<input id="shMiss" type="number" inputmode="numeric" min="0" max="720" value="' + s.missingOutGraceMin + '" />') +
          '<div class="hint">What coming late does to the salary is set in Salary rules. Leaving early counts as a half day or absent. When someone never checks out, the app asks you what the day counts as.</div>';
      },
      save: function () {
        var g = Math.round(num('#shGrace', 10, 0, 240)), list = Biz.settings().lateRule, last = list[list.length - 1];
        // days already worked keep the minutes they were judged by
        if (last && last.n && last.grace !== g) return Biz.updateSettings({ lateRule: Rules.withLateRule(list, Biz.today(), last.n, g), lateGraceMin: g, missingOutGraceMin: Math.round(num('#shMiss', 60, 0, 720)) });
        return Biz.updateSettings({ lateGraceMin: g, missingOutGraceMin: Math.round(num('#shMiss', 60, 0, 720)) });
      } },
    photos: { title: 'Check-in photos',
      html: function (b) { return U.field('Keep check-in photos for (days)', '<select id="shPhotos">' + [7, 15, 30, 45, 60, 180, 365, Rules.photoDays(b.settings)].filter(function (n, i, a) { return a.indexOf(n) === i; })
        .sort(function (x, y) { return x - y; }).map(function (n) { return '<option' + (n === Rules.photoDays(b.settings) ? ' selected' : '') + ' value="' + n + '">' + n + ' days</option>'; }).join('') + '</select>'); },
      save: function () { return Biz.updateSettings({ selfieDays: Number($('#shPhotos').value) }); } },
    notice: { title: 'How early to ask for leave',
      html: function (b, s) {
        return U.field('Apply leave at least (working hours before)', '<input id="shNotice" type="number" min="0" max="72" step="0.5" value="' + s.noticeHours + '" />',
          'Later applications count as uninformed (' + Biz.policy().uninformedRate + '-day cut). With 10 AM–8 PM, a leave on Wednesday must be applied by Tuesday 2:00 PM.');
      },
      save: function () { return Biz.updateSettings({ noticeHours: num('#shNotice', 6, 0, 72) }); } },
    cap: { title: 'Daily leave limit',
      html: function (b, s) {
        return U.field('Most staff on leave on the same day', '<select id="shCap"><option value="0">No limit</option>' +
          [1, 2, 3, 4, 5, 6, 8, 10].map(function (n) { return '<option value="' + n + '"' + (s.leaveCap === n ? ' selected' : '') + '>' + n + ' staff</option>'; }).join('') + '</select>',
          'The first to apply gets the day. When the day is full, anyone else who stays away counts as uninformed (' + Biz.policy().uninformedRate + '-day cut each day), even with a reason, unless you allow it. Waiting and approved requests hold a place; a rejected or withdrawn one frees it.');
      },
      save: function () { return Biz.updateSettings({ leaveCap: Math.max(0, parseInt($('#shCap').value, 10) || 0) }); } },
    adv: { title: 'Advances',
      html: function (b, s) {
        return '<div class="grid2">' + U.field('No advance in the first (days)', '<input id="shAdvDays" type="number" inputmode="numeric" min="0" max="365" value="' + s.advanceAfterDays + '" />') +
          U.field('No advance before day', '<input id="shAdvDay" type="number" inputmode="numeric" min="1" max="28" value="' + s.advanceFromDay + '" />') + '</div>' +
          '<div class="hint">Staff can ask for an advance in the app only after working this many days, and from this day of each month. 0 days and day 1 mean no limit.</div>';
      },
      save: function () { return Biz.updateSettings({ advanceAfterDays: Math.round(num('#shAdvDays', 0, 0, 365)), advanceFromDay: Math.round(num('#shAdvDay', 1, 1, 28)) }); } }
  };
  function num(id, def, min, max) { var v = parseFloat($(id).value); return isFinite(v) ? Math.min(max, Math.max(min, v)) : def; }
  function renderShop() {
    var app = $('#app'), b = Biz.cache.biz || {}, s = Biz.settings(), t = Biz.today(), stores = Biz.cache.stores;
    var shut = U.DOW.filter(function (d, i) { return !s.openDays[i]; }).map(function (d) { return I18N.t(d); });
    var next = Object.keys(Biz.cache.closures).sort().filter(function (d) { return d >= t; })[0], myNext = myLeave(t)[0];
    var row = function (k, ico, label, now) { return U.listBtn('data-shop="' + k + '"', ico, label, now); };
    app.innerHTML = U.appbar('Shop settings', { back: true }) + '<div class="screen">' +
      '<div class="card list">' + U.listBtn('data-shop="biz"', 'store', 'Business details', 'Name, address, Maps link and your contact') + '</div>' +
      '<h2 class="section">Time</h2><div class="card list">' +
      row('hours', 'clock', 'Shop hours', esc(U.fmtHM(s.openTime) + ' – ' + U.fmtHM(s.closeTime)) + (shut.length ? '<br>' + esc(I18N.t('Closed on {x}', { x: shut.join(', ') })) : '')) +
      row('late', 'timer', 'Late after', s.lateGraceMin + ' minutes') +
      row('closed', 'calOff', 'Closed days', next ? esc(U.fmtDay(next)) + (Biz.cache.closures[next].reason ? ' · <span translate="no">' + esc(Biz.cache.closures[next].reason) + '</span>' : '') : 'No closed days marked.') + '</div>' +
      '<h2 class="section">Check-in</h2><div class="card list">' +
      U.listBtn('data-go="stores"', 'pin', 'Shop location', !stores.length ? 'Not added' : stores.length === 1 ? 'Within ' + stores[0].radius + ' metres' : stores.length + ' stores') +
      U.listBtn('data-go="stores"', 'phoneApp', 'Shop Wi-Fi', 'Used when a phone’s location fails', stores.some(function (x) { return (x.wifi || []).length; }) ? U.badge('Added', 'active') : U.badge('Not added')) +
      row('photos', 'camera', 'Check-in photos', 'Kept for ' + Rules.photoDays(b.settings) + ' days') + '</div>' +
      '<h2 class="section">Leave and money</h2><div class="card list">' +
      row('mine', 'leave', 'My leave', myNext ? '<span>' + esc(myLeaveText(myNext)) + '</span><br><span>' + (myNext.staffOk ? 'Staff can take leave' : 'Staff cannot take leave') + '</span>' : 'Mark the days you will be away') +
      row('notice', 'calClock', 'How early to ask for leave', s.noticeHours + ' working hours before') +
      row('cap', 'users', 'Daily leave limit', s.leaveCap ? s.leaveCap + ' staff at most' : 'No limit') +
      row('adv', 'handCoins', 'Advances', !s.advanceAfterDays && s.advanceFromDay < 2 ? 'No limit' :
        (s.advanceAfterDays ? '<span>After ' + s.advanceAfterDays + ' days of work</span>' : '') + (s.advanceAfterDays && s.advanceFromDay > 1 ? '<br>' : '') + (s.advanceFromDay > 1 ? '<span>From day ' + s.advanceFromDay + ' of the month</span>' : '')) + '</div></div>';
    A().wireBar();
    $all('[data-go]', app).forEach(function (x) { x.addEventListener('click', function () { A().go(x.getAttribute('data-go')); }); });
    $all('[data-shop]').forEach(function (x) { x.addEventListener('click', function () { var k = x.getAttribute('data-shop'); if (k === 'closed') closedModal(); else if (k === 'mine') myLeaveModal(); else shopModal(SHOP[k]); }); });
  }
  function shopModal(S) {
    U.openModal(S.title, S.html(Biz.cache.biz || {}, Biz.settings()) + '<div class="err" id="shErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="shNo">Cancel</button><button class="btn" id="shSave">Save</button></div>', function () {
      if (S.checks) U.liveCheck(S.checks);
      $('#shNo').addEventListener('click', U.closeModal);
      $('#shSave').addEventListener('click', function () {
        var ok = S.checks ? U.checkFields(S.checks) : {}, btn = this;
        if (!ok) { $('#shErr').textContent = I18N.t('Check the fields marked in red.'); return; }
        var job = S.save(ok);
        if (typeof job === 'string') { $('#shErr').textContent = job; return; }
        U.busy(btn, true);
        job.then(function () { U.closeModal(); U.toast('Saved'); Directory.schedule(); onRoute('shop', renderShop)(); })
          .catch(function (e) { U.busy(btn, false); if ($('#shErr')) $('#shErr').textContent = U.errText(e); });
      });
    });
  }
  // Holidays that are still to come, one row for each date, from the ready lists (holidays.js)
  function holidaysAhead() {
    var t = Biz.today(), hi = I18N.isHi(), by = {}, out = [];
    [+t.slice(0, 4), +t.slice(0, 4) + 1].forEach(function (y) {
      (Holidays[y] || []).forEach(function (h) {
        if (h.d < t) return;
        if (!by[h.d]) out.push(by[h.d] = { d: h.d, names: [], moon: [], more: true });
        by[h.d].names.push(hi ? h.hi : h.en);
        if (h.moon) by[h.d].moon.push(hi ? h.hi : h.en);
        if (!h.more) by[h.d].more = false;
      });
    });
    out.forEach(function (x) { x.name = x.names.join(hi ? ' और ' : ' and '); });
    return out;
  }
  function holidayModal() {
    var list = holidaysAhead(), shut = Biz.cache.closures, year = +Biz.today().slice(0, 4), missing = [year, year + 1].filter(function (y) { return !Holidays[y]; });
    var row = function (x) {
      return '<label class="check-row hol"><input type="checkbox" class="cb" data-hol="' + x.d + '"' + (shut[x.d] ? ' checked disabled' : '') + ' /><span><strong translate="no">' + esc(x.name) + '</strong><br><span class="small muted">' + esc(U.fmtDay(x.d)) + ' ' + x.d.slice(0, 4) + '</span>' +
        (shut[x.d] ? '<br><span class="small muted">Already closed</span>' : '') +
        (x.moon.length ? '<br><span class="small amber">' + (x.names.length > 1 ? '<span translate="no">' + esc(x.moon.join(', ')) + ':</span> ' : '') + '<span>Depends on the moon: the date can change</span></span>' : '') + '</span></label>';
    };
    var part = function (title, more) { var l = list.filter(function (x) { return x.more === more; }); return l.length ? '<h2 class="section">' + title + '</h2>' + l.map(row).join('') : ''; };
    U.openModal('Holiday list', (list.length ? '<p class="small" style="margin-top:0">Tick the days your shop will be closed. The dates are from the Government of India’s list.</p>' : '') +
      part('Main holidays', false) + part('More holidays', true) +
      (missing.length ? '<div class="hint" id="hlNone">' + missing.map(function (y) { return '<div>' + (y === year ? 'There is no ready list for the rest of ' + y + '. Add those days by hand.' : 'The list for ' + y + ' is not ready yet. It comes with an app update.') + '</div>'; }).join('') + '</div>' : '') +
      '<div class="err" id="hlErr" role="alert"></div><div class="btn-row"><button class="btn ghost" id="hlBack">Back</button>' + (list.length ? '<button class="btn" id="hlAdd" disabled></button>' : '') + '</div>', function (m) {
      $('#hlBack').addEventListener('click', closedModal);
      if (!list.length) return;
      var chosen = function () { return list.filter(function (x) { var b = $('[data-hol="' + x.d + '"]', m); return b.checked && !b.disabled; }); };
      var count = function () { var n = chosen().length; $('#hlAdd').disabled = !n; $('#hlAdd').textContent = !n ? 'Add' : n === 1 ? 'Add 1 day' : 'Add ' + n + ' days'; };
      $all('[data-hol]', m).forEach(function (b) { b.addEventListener('change', count); });
      count();
      $('#hlAdd').addEventListener('click', function () {
        var days = chosen(), btn = this;
        U.busy(btn, true);
        Promise.all(days.map(function (x) { return Biz.addClosure(x.d, x.name); })).then(function () {
          if (btn.isConnected) closedModal();
          U.toast(days.length === 1 ? '1 closed day added' : days.length + ' closed days added');
        }).catch(function (e) { delete btn.dataset.orig; btn.disabled = false; count(); if ($('#hlErr')) $('#hlErr').textContent = U.errText(e); });
      });
    });
  }
  function closedModal() {
    var t = Biz.today();
    U.openModal('Closed days', '<div class="grid2">' + U.field('Date', '<input id="clDate" type="date" value="' + Rules.addDays(t, 1) + '" />') + U.field('Reason', '<input id="clReason" maxlength="60" placeholder="e.g. Diwali" />') + '</div>' +
      '<button class="btn secondary" id="clAdd">' + U.icon('plus') + 'Mark closed</button><button class="btn ghost" id="clHol" style="margin-top:10px">' + U.icon('calendar') + 'Choose from the holiday list</button><div id="clList" style="margin:12px 0"></div><button class="btn ghost" id="clDone">Done</button>', function () {
      function list() {
        var box = $('#clList'); if (!box) return;
        var days = Object.keys(Biz.cache.closures).sort().filter(function (d) { return d >= Rules.addDays(t, -60); });
        box.innerHTML = days.length ? days.map(function (dd) {
          return '<div class="list-row"><div><strong>' + esc(U.fmtDay(dd)) + ' ' + dd.slice(0, 4) + '</strong><div class="small muted">' + esc(Biz.cache.closures[dd].reason || 'Closed') + '</div></div>' +
            '<button class="icon-btn sm" data-unclose="' + dd + '" aria-label="Remove">' + U.icon('trash') + '</button></div>';
        }).join('') : '<div class="small muted">No closed days marked.</div>';
        $all('[data-unclose]', box).forEach(function (x) {
          x.addEventListener('click', function () { x.disabled = true; Biz.removeClosure(x.getAttribute('data-unclose')).then(function () { setTimeout(list, 150); }).catch(function (e) { x.disabled = false; U.toast(U.errText(e)); }); });
        });
      }
      list();
      $('#clDone').addEventListener('click', U.closeModal);
      $('#clHol').addEventListener('click', holidayModal);
      $('#clAdd').addEventListener('click', function () {
        var dd = $('#clDate').value; if (!dd) return U.toast('Pick a date');
        Biz.addClosure(dd, $('#clReason').value.trim()).then(function () { U.toast('Marked closed'); setTimeout(list, 150); }).catch(function (e) { U.toast(U.errText(e)); });
      });
    });
  }

  // ================= THE OWNER'S OWN LEAVE =================
  // Days in a row with the same answer are one line: { from, to, part, staffOk, dates }
  function myLeave(from) {
    var c = Biz.cache.ownerAway, out = [];
    Object.keys(c).sort().filter(function (d) { return d >= from; }).forEach(function (d) {
      var x = c[d], l = out[out.length - 1];
      if (l && Rules.addDays(l.to, 1) === d && l.part === x.part && l.staffOk === x.staffOk) { l.to = d; l.dates.push(d); } else out.push({ from: d, to: d, part: x.part, staffOk: x.staffOk, dates: [d] });
    });
    return out;
  }
  function myLeaveText(x) { return datesText(x.part === 'full' ? { from: x.from, to: x.to, duration: 'full' } : { from: x.from, duration: 'half', half: x.part }) + (x.part !== 'full' && x.to !== x.from ? ' → ' + U.fmtDay(x.to) : ''); }
  function myLeaveModal() {
    var t = Biz.today(), next = Rules.addDays(t, 1);
    U.openModal('My leave', '<p class="small" style="margin-top:0">Mark the days you will be away. Staff see them when they ask for leave.</p>' +
      '<div class="grid2">' + U.field('From', '<input id="mlFrom" type="date" min="' + t + '" value="' + next + '" />') + U.field('To', '<input id="mlTo" type="date" min="' + t + '" value="' + next + '" />') + '</div>' +
      U.field('How much of the day', '<select id="mlPart"><option value="full">Full day</option><option value="first">First half</option><option value="second">Second half</option></select>') +
      '<fieldset class="opts"><legend>Can staff take leave on these days?</legend><label class="opt"><input type="radio" name="mlOk" value="1" /><span>Yes</span></label><label class="opt"><input type="radio" name="mlOk" value="0" /><span>No</span></label></fieldset>' +
      '<div class="hint" id="mlHint">If you say No, staff are told that you are away. Anyone who still wants leave must say Yes to a cut of ' + Biz.policy().ownerAwayRate + ' day’s pay for each day, and you still decide. You can change the cut in Settings → Salary rules.</div>' +
      '<div class="err" id="mlErr" role="alert"></div><button class="btn" id="mlAdd">Save my leave</button><div id="mlList" style="margin:14px 0"></div><button class="btn ghost" id="mlDone">Done</button>', function (m) {
      function list() {
        var box = $('#mlList'); if (!box) return;
        var all = myLeave(t);
        box.innerHTML = all.length ? all.map(function (x, i) {
          var who = {}; x.dates.forEach(function (d) { awayOn(d).forEach(function (y) { if (y.part !== 'off') who[y.name] = 1; }); });
          return '<div class="list-row"><div><strong>' + esc(myLeaveText(x)) + '</strong><div class="small muted">' + (x.staffOk ? 'Staff can take leave' : 'Staff cannot take leave') + '</div>' +
            (Object.keys(who).length ? '<div class="small amber"><span>Already asked for leave then:</span> <span translate="no">' + esc(Object.keys(who).join(', ')) + '</span></div>' : '') + '</div>' +
            '<button class="icon-btn sm" data-unaway="' + i + '" aria-label="Remove">' + U.icon('trash') + '</button></div>';
        }).join('') : '<div class="small muted">No leave marked.</div>';
        $all('[data-unaway]', box).forEach(function (b) {
          b.addEventListener('click', function () { b.disabled = true; Biz.removeOwnerAway(all[+b.getAttribute('data-unaway')].dates).then(function () { setTimeout(list, 150); }).catch(function (e) { b.disabled = false; U.toast(U.errText(e)); }); });
        });
      }
      list();
      $('#mlDone').addEventListener('click', U.closeModal);
      $('#mlFrom').addEventListener('change', function () { if ($('#mlTo').value < this.value) $('#mlTo').value = this.value; });
      $('#mlAdd').addEventListener('click', function () {
        var from = $('#mlFrom').value, to = $('#mlTo').value || from, ok = m.querySelector('[name=mlOk]:checked'), b = this;
        var err = !from ? 'Pick a date' : from < t ? 'Pick today or a later date.' : to < from ? '“To” is before “From”.' : Rules.daysBetween(from, to) > 92 ? 'Mark up to 3 months at a time.' : !ok ? 'Choose whether staff can take leave on these days.' : '';
        $('#mlErr').textContent = I18N.t(err); if (err) return;
        U.busy(b, true);
        Biz.addOwnerAway(from, to, $('#mlPart').value, ok.value === '1').then(function () { if (b.isConnected) U.busy(b, false); U.toast('Your leave is saved'); setTimeout(list, 150); })
          .catch(function (e) { if (!b.isConnected) return; U.busy(b, false); $('#mlErr').textContent = U.errText(e); });
      });
    });
  }

  // ================= STORES (geofence) =================
  function renderStores() {
    var app = $('#app');
    var list = Biz.cache.stores;
    app.innerHTML = U.appbar('Store locations', { back: true }) + '<div class="screen">' +
      '<p class="small muted" style="margin-top:0">Staff can check in and out only inside these circles. One business can have several stores; choose each person’s stores in their Edit screen.</p>' +
      (list.length ? list.map(function (s) {
        return '<div class="card store" data-store="' + esc(s.id) + '"><div class="row between"><strong>' + esc(s.name) + '</strong>' + (s.active === false ? U.badge('Off', 'exited') : U.badge(s.radius + ' m', 'active')) + '</div>' +
          (s.address ? '<div class="small muted">' + esc(s.address) + '</div>' : '') +
          '<div class="small muted">' + s.lat.toFixed(5) + ', ' + s.lng.toFixed(5) + '</div>' +
          '<div class="list-row"><span class="small">Shop Wi-Fi<br>' + ((s.wifi || []).length ? '<strong translate="no">' + esc(s.wifiName || '') + '</strong>' : '<span class="muted">Not added</span>') + '</span>' +
          '<button class="btn ghost sm" style="width:auto" data-wf="' + esc(s.id) + '">' + ((s.wifi || []).length ? 'Change' : 'Add shop Wi-Fi') + '</button></div></div>';
      }).join('') : U.empty('pin', 'No store yet', 'Stand inside your shop and add it.')) +
      '<button class="btn" id="stAdd">' + U.icon('plus') + 'Add store</button></div>';
    A().wireBar();
    $('#stAdd').addEventListener('click', function () { storeModal(null); });
    $all('[data-store]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        storeModal(list.filter(function (s) { return s.id === el.getAttribute('data-store'); })[0]);
        if (!e.target.closest('[data-wf]')) return;
        if (Device.hasWifi()) $('#smWifi').scrollIntoView({ block: 'center' }); else U.toast('Add the shop’s Wi-Fi from the StaffKart app on an Android phone.');
      });
    });
  }
  function storeModal(st) {
    var wifi = { ids: ((st && st.wifi) || []).slice(), name: (st && st.wifiName) || '' };
    // The shop's own Wi-Fi: lets staff in where the location is weak
    function drawWifi(near) {
      var box = $('#smWifi'); if (!box) return;
      if (!Device.hasWifi() && !wifi.ids.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="hint after-btn">' + (wifi.ids.length ? 'Shop Wi-Fi' : 'If the location is weak inside, the app can go by your shop’s Wi-Fi instead. Staff need not connect to it.') + '</div>' +
        (wifi.ids.length ? '<div class="list-row"><strong translate="no">' + esc(wifi.name) + '</strong><button type="button" class="btn ghost sm" style="width:auto" id="smWifiNo">Remove</button></div>' : '') +
        (near ? (near.length ? '<div class="small" style="margin:8px 0">Choose your shop’s Wi-Fi:</div>' + near.map(function (n, i) { return '<button type="button" class="btn ghost sm" data-wifi="' + i + '" style="margin-bottom:8px"><span translate="no">' + esc(n) + '</span></button>'; }).join('')
          : '<div class="hint amber">No strong Wi-Fi found. Turn on Wi-Fi, stand near your router and try again.</div>') : '') +
        (Device.hasWifi() ? '<button type="button" class="btn secondary" id="smWifiAdd">' + (wifi.ids.length ? 'Add another router' : 'Add this shop’s Wi-Fi') + '</button>' : '');
      if ($('#smWifiNo')) $('#smWifiNo').addEventListener('click', function () { wifi = { ids: [], name: '' }; drawWifi(); });
      if ($('#smWifiAdd')) $('#smWifiAdd').addEventListener('click', function () {
        var b = this; U.busy(b, true, 'Looking for Wi-Fi…');
        // getPosition first: Android tells the Wi-Fi around only once location is allowed and on
        Device.getPosition(function () { return true; }).then(Device.wifiNear).then(function (list) {
          var names = [];
          list.forEach(function (x) { if (x.name && names.indexOf(x.name) < 0) names.push(x.name); });
          drawWifi(names);
          $all('[data-wifi]').forEach(function (el) {
            el.addEventListener('click', function () {
              var name = names[+el.getAttribute('data-wifi')];
              list.forEach(function (x) { if (x.name === name && wifi.ids.indexOf(x.id) < 0) wifi.ids.push(x.id); });
              wifi.name = wifi.name && wifi.name !== name ? (wifi.name + ', ' + name).slice(0, 60) : name;
              wifi.ids = wifi.ids.slice(0, 20); drawWifi();
            });
          });
        }).catch(function (e) { $('#smErr').textContent = e.message; if (b.isConnected) U.busy(b, false); });
      });
    }
    var def = (Biz.cache.biz && Biz.cache.biz.settings && Biz.cache.biz.settings.defaultRadius) || 100;
    st = st || { name: Biz.cache.stores.length ? '' : ((Biz.cache.biz && Biz.cache.biz.name) || ''), address: '', lat: '', lng: '', radius: def, active: true };
    U.openModal(st.id ? 'Edit store' : 'Add store',
      U.field('Store name', '<input id="smName" value="' + esc(st.name) + '" placeholder="e.g. GadgetZila Main Road" />') +
      U.field('Address (optional)', '<input id="smAddr" value="' + esc(st.address || '') + '" />') +
      '<button class="btn secondary" id="smHere">' + U.icon('pin') + 'Use my current location</button>' +
      '<div class="hint after-btn" id="smGps">Stand inside the store. This reads your phone’s location once, to mark where the store is. It is saved only with the store.</div>' +
      '<div class="grid2">' + U.field('Latitude', '<input id="smLat" inputmode="decimal" value="' + esc(st.lat) + '" />') + U.field('Longitude', '<input id="smLng" inputmode="decimal" value="' + esc(st.lng) + '" />') + '</div>' +
      U.field('Allowed distance (metres)', '<input id="smRad" type="number" min="10" max="2000" step="5" value="' + esc(st.radius) + '" />',
        '50–100 m suits most shops. Make it bigger if GPS is weak inside the building.') +
      '<a class="small link" id="smMap" target="_blank" rel="noopener">Check on Google Maps</a>' +
      '<div id="smWifi"></div>' +
      '<label class="row" style="gap:8px;margin:10px 0"><input type="checkbox" id="smActive" style="width:auto"' + (st.active === false ? '' : ' checked') + ' /> <span class="small">Staff can check in here</span></label>' +
      '<div class="err" id="smErr"></div>' +
      '<div class="btn-row">' + (st.id ? '<button class="btn danger" id="smDel">Delete</button>' : '<button class="btn ghost" id="smCancel">Cancel</button>') + '<button class="btn" id="smSave">Save store</button></div>',
      function () {
        function mapLink() { var a = $('#smMap'); var la = $('#smLat').value, ln = $('#smLng').value; a.href = la && ln ? 'https://www.google.com/maps?q=' + encodeURIComponent(la + ',' + ln) : '#'; }
        mapLink(); $('#smLat').addEventListener('input', mapLink); $('#smLng').addEventListener('input', mapLink);
        $('#smHere').addEventListener('click', function () {
          var b = $('#smHere'); U.busy(b, true, 'Finding you…');
          Device.getPosition().then(function (p) {
            $('#smLat').value = p.lat.toFixed(6); $('#smLng').value = p.lng.toFixed(6); mapLink();
            $('#smGps').textContent = 'Got it (accuracy ±' + Device.fmtM(p.acc) + ').' + (p.acc > 60 ? ' Accuracy is low: stand near the shop entrance and try once more.' : '');
            U.busy(b, false);
          }).catch(function (e) { $('#smGps').textContent = e.message; U.busy(b, false); });
        });
        drawWifi();
        if ($('#smCancel')) $('#smCancel').addEventListener('click', U.closeModal);
        if ($('#smDel')) $('#smDel').addEventListener('click', function () {
          U.confirmBox('Delete store?', 'Staff will no longer be able to check in at ' + st.name + '.', 'Delete', true).then(function (ok) {
            if (ok) Biz.deleteStore(st.id).then(function () { U.toast('Store deleted'); setTimeout(onRoute('stores', renderStores), 150); });
          });
        });
        $('#smSave').addEventListener('click', function () {
          var data = { name: $('#smName').value, address: $('#smAddr').value, lat: parseFloat($('#smLat').value), lng: parseFloat($('#smLng').value), radius: parseFloat($('#smRad').value), active: $('#smActive').checked };
          var err = !data.name.trim() ? 'Enter a store name.' : !(isFinite(data.lat) && Math.abs(data.lat) <= 90 && isFinite(data.lng) && Math.abs(data.lng) <= 180) ? 'Set the location (tap “Use my current location”).'
            : !(data.radius >= 10 && data.radius <= 2000) ? 'Distance must be between 10 and 2000 metres.' : '';
          if (err) { $('#smErr').textContent = err; return; }
          data.wifi = wifi.ids; data.wifiName = wifi.name;
          var b = $('#smSave'); U.busy(b, true);
          Biz.saveStore(st.id, data).then(function () { U.closeModal(); U.toast('Store saved'); setTimeout(onRoute('stores', renderStores), 150); })
            .catch(function (e) { $('#smErr').textContent = U.errText(e); U.busy(b, false); });
        });
      });
  }

  // ================= PLANS =================
  // What StaffKart does, for this page. To add a feature, add a line here and its Hindi in hi.js.
  var FEATURES = ['Check-in and check-out with a photo and location', 'Leave requests, with your own leave rules', 'Salary from attendance, leave and advances',
    'Payslips as PDF, and shown in the staff app', 'Final settlement when someone leaves', 'Your rule book, in Hindi and English', 'Backup of your salary book'];
  // What only some plans have (Rules.FEATURES; the admin ticks them for each plan)
  var PLUS = { slips: 'Staff can download their payslips', team: 'Staff analytics for the whole team', person: 'Analytics for each employee, for any dates', bell: 'Check-in and check-out alarm for staff' };
  var QUESTIONS = [
    ['Can I change my plan later?', 'Yes. A bigger plan starts at once, and you pay only the difference. A smaller one starts when the plan you have now ends.'],
    ['What happens when my free trial or plan ends?', 'Your staff cannot mark attendance or apply for leave, and you cannot add staff or work out new salaries, until you choose a plan. Nothing is deleted: you can still see and download everything. Those days do not count as absences.'],
    ['Do my staff pay?', 'No. The staff app is free for your staff.']
  ];
  // In the phone app, instead of anything about plans
  var HELP = '<a href="#" class="link" data-legal="grievance">Get help</a>';
  var PAUSED = '<div class="card warn" id="shopPaused"><strong>StaffKart is paused for this shop.</strong> <span>Attendance, leave and new salaries are off. Nothing is deleted.</span> ' + HELP + '</div>';
  function ticks(list) {
    return '<ul class="ticks">' + list.map(function (t) { return '<li>' + U.icon('check') + '<span>' + t + '</span></li>'; }).join('') + '</ul>';
  }
  var FOOT = '<div class="save-bar" id="plFoot" hidden><div class="err" id="plErr" role="alert"></div><button class="btn" id="plBuy"></button></div>';
  // On the website: end the subscription, or look again for a payment that does not show yet
  function wireWeb(web, renews, exp) {
    $('#plWeb').innerHTML = (web.test ? '<div class="card warn small" id="plTest">Test mode: no real money is taken.</div>' : '') +
      '<div class="card list">' + (renews ? U.listBtn('id="plStop"', 'payroll', 'Cancel subscription', 'The plan stays until the time you paid for ends') : '') +
      U.listBtn('id="plCheck"', 'refresh', 'Check my payment', 'You paid, but the plan does not show') + '</div>';
    var ask = function (path, done) { return Biz.service(path).then(function (r) { U.toast(r.status === 200 ? done : 'Could not reach the payment service. Try again.'); }); };
    $('#plCheck').addEventListener('click', function () { ask('/pay/refresh', 'Checked. This is your plan now.'); });
    if (renews) $('#plStop').addEventListener('click', function () {
      U.confirmBox('Cancel your subscription?', I18N.t('Nothing more is charged. Your plan stays until {d}.', { d: U.fmtDate(Rules.localDateOf(exp, Biz.tz())) }), 'Cancel subscription', true, 'Keep it')
        .then(function (yes) { if (yes) ask('/pay/cancel', 'Your subscription is cancelled.'); });
    });
  }
  function renderPlan() {
    var app = $('#app'), biz = Biz.cache.biz || {}, plan = biz.plan || {}, sub = Biz.subscription(biz), tier = sub.tier, exp = sub.ends;
    var active = Store.listEmployees().filter(function (e) { return e.status !== 'exited'; }).length;
    var limit = Biz.staffLimit(), trial = sub.kind === 'trial', ended = sub.kind === 'ended', rzp = sub.kind === 'paid' && plan.source === 'razorpay';
    // What Razorpay goes on charging for, also while a bigger plan given by the app team is on top of it: they must be able to cancel it
    var sold = rzp ? plan : plan.under && plan.under.source === 'razorpay' ? plan.under : null, renews = !!sold && !!(sold.willRenew || (sold.failed && sold.failed !== 'over'));
    var now = { tier: tier, plan: plan, trial: trial, productId: rzp && !plan.failed && plan.productId, changes: trial || (sub.kind === 'paid' && !!exp) };
    app.innerHTML = U.appbar('Plans', { back: true }) + '<div class="screen">' +
      '<div class="card hero"><div class="small">Your plan</div><div class="plan-now">' + Biz.planText(biz) + '</div>' +
      (exp ? '<div class="small">' + (ended ? 'Ended on' : trial ? 'Free until' : plan.willRenew ? 'Renews on' : 'Ends on') + ' ' + esc(U.fmtDate(Rules.localDateOf(exp, Biz.tz()))) + '.</div>' : '') +
      (plan.next && sub.kind === 'paid' ? '<div class="small"><span>Then: ' + Biz.planName(plan.next.tier) + '</span>' + (plan.next.vname ? ' <span translate="no">· ' + esc(plan.next.vname) + '</span>' : '') + '</div>' : '') +
      (sub.kind === 'given' ? '<div class="small">Given by the app team.</div>' : '') +
      (limit === Infinity || ended ? '<div class="small">' + active + ' staff</div>'
        : '<progress value="' + active + '" max="' + limit + '" aria-label="Working staff"></progress><div class="small">' + active + ' of ' + limit + ' staff</div>') + '</div>' +
      (ended ? '<div class="card warn small">Your staff cannot mark attendance or apply for leave until you have a plan. Nothing is deleted.</div>'
        : active > limit ? '<div class="card warn small">' + (active - limit) + ' more staff cannot mark attendance or apply for leave until you upgrade.</div>' : '') +
      (rzp && plan.failed ? '<div class="card warn small" id="plFailed">' + (plan.failed === 'over' ? 'Your last payment did not go through. To keep your plan, choose it again below.' : 'Your last payment did not go through. Razorpay tries again for up to 3 days. Check your UPI app or card, or choose your plan again below.') + '</div>' : '') +
      '<div id="plOffers">' + U.skel() + '</div>' +
      '<h2 class="section">In every plan</h2><div class="card">' + ticks(FEATURES) + '</div>' +
      '<h2 class="section">Questions</h2><div class="card list">' + QUESTIONS.map(function (q) {
        return '<details><summary>' + q[0] + U.chev() + '</summary><p class="small">' + q[1] + '</p></details>';
      }).join('') + '</div>' +
      '<div id="plWeb"></div>' + FOOT +
      '</div>';
    A().wireBar();
    // Without the prices (no internet) the plans still show
    Promise.all([Biz.planPrices().catch(function () { return null; }), Billing.web()]).then(onRoute('plan', function (r) {
      var web = r[0] && r[1].on ? r[1] : null;
      $('#plOffers').innerHTML = planPick() + extraCard(r[0]); wirePlans(now, r[0], web); wireExtra(); if (web) wireWeb(web, renews, sold && Biz.ms(sold.expiresAt));
    }));
  }
  // The owner says how many staff they have and sees only the plans that cover them. prices = Biz.planPrices, or null; web = they
  // can pay here (Billing.web). Whoever has a plan for life, or one given by the app team, is shown only the bigger ones.
  var pick = { crew: 0, per: '', tier: '' }; // kept while the app is open, so a live redraw does not undo a choice
  var PER = { 'a month': 'Monthly', 'a year': 'Yearly' };
  function planPick() { return '<h2 class="section">Choose a plan</h2><div id="plPick"></div>'; }
  function wirePlans(now, prices, web) {
    var box = $('#plPick'), foot = $('#plFoot');
    var of = function (x, per, price, each, note) { return { id: x.tier + (x.v ? '/' + x.v : ''), tier: x.tier, v: x.v, name: x.name, has: x.has, per: per, price: price, each: each, note: note }; };
    var each = function (total, tier) { return total && isFinite(Rules.PLANS[tier]) ? U.money(Math.round(total / Rules.PLANS[tier])) : ''; };
    var gross = function (n) { return U.money(Math.round(n * (prices.gst ? 1.18 : 1))); }; // as in server/pay.js
    var items = [].concat.apply([], Rules.packages(prices).map(function (p) {
      var t = p.tier; if (!prices) return [of(p, 'a month', '')];
      return [[of(p, 'a month', U.money(p.m), each(p.m, t)), 'month', p.m], [of(p, 'a year', U.money(p.y), each(p.y / 12, t), p.m * 12 > p.y ? 'you save ' + U.money(p.m * 12 - p.y) : ''), 'year', p.y]]
        .map(function (x) { return Object.assign(x[0], { web: x[1], total: gross(x[2]), mine: now.changes && now.productId === t + '_' + x[1] + (p.v ? '_' + p.v : '') }); });
    })).filter(function (o) { // of the size they have for good, only what would give them something more (as in server/pay.js)
      return now.changes || Rules.planRank(o.tier) > Rules.planRank(now.tier) || (o.tier === now.tier && o.has.some(function (f) { return !Rules.planHas(now.plan, f); }));
    })
      .sort(function (a, b) { return Rules.planRank(a.tier) - Rules.planRank(b.tier); });
    if (!items.length) { box.previousElementSibling.remove(); box.remove(); return; }
    var pers = Object.keys(PER).filter(function (p) { return items.some(function (o) { return o.per === p; }); }), chosen = null;
    if (pers.indexOf(pick.per) < 0) pick.per = pers[0];
    var active = Store.listEmployees().filter(function (e) { return e.status !== 'exited'; }).length;
    pick.crew = Math.min(50, Math.max(pick.crew, active, 1));
    box.innerHTML = '<div class="card"><label for="plCrew" class="row between"><strong>How many staff do you have?</strong><b class="crew" id="plCrewN"></b></label><input type="range" id="plCrew" min="1" max="50" value="' + pick.crew + '" /></div>' +
      (pers.length > 1 ? U.seg('data-per', pers.map(function (p) { return [p, PER[p]]; }), pick.per) : '') + '<div id="plList"></div>' +
      (web ? '<p class="hint">You pay with UPI or a card through Razorpay. The plan renews by itself each month or year until you cancel it on this page; it then stays until the end of the time you paid for. <span>Plans of ₹15,000 or more are paid by card, and your bank asks you to confirm each payment.</span>' + (now.trial ? ' <span>Your free days end when you choose a plan.</span>' : '') + '</p>'
        : Billing.open() ? '<p class="hint">Could not reach the payment service. Check your internet and open this screen again.</p>'
        : '<p class="hint">Paying opens soon. Until then everything keeps working, also after your 30 free days. Nothing is charged by itself.</p>');
    function draw() {
      var list = items.filter(function (o) { return o.per === pick.per && Rules.PLANS[o.tier] >= pick.crew; });
      chosen = list.filter(function (o) { return o.id === pick.tier && !o.mine; })[0] || list.filter(function (o) { return !o.mine; })[0] || null;
      $('#plCrewN').textContent = pick.crew; $('#plCrew').style.setProperty('--fill', (pick.crew - 1) / 49 * 100 + '%');
      $('#plList').innerHTML = list.map(function (o, i) {
        var tag = web ? 'label' : 'div';
        return '<' + tag + ' class="plan" data-plan="' + o.id + '">' + (web ? '<input type="radio" name="plTier" value="' + o.id + '"' + (o === chosen ? ' checked' : '') + (o.mine ? ' disabled' : '') + ' />' : '') +
          '<span class="nm"><b>' + Biz.planName(o.tier) + '</b>' + (o.name ? ' <span class="vn" translate="no">' + esc(o.name) + '</span>' : '') + (o.mine ? U.badge('Your plan', 'active') : i === 0 ? U.badge('Fits you', 'blue') : '') + '</span>' +
          '<span class="pr">' + (o.price ? '<b>' + esc(o.price) + '</b> <span>' + o.per + '</span>' : '') + '</span>' +
          '<span class="bar"><i style="width:' + Math.min(100, Rules.PLANS[o.tier] * 2) + '%"></i></span>' +
          '<span class="pp">' + (prices && prices.gst ? '<span>+ 18% GST</span> ' : '') + (o.note ? '<span>' + o.note + '</span>' : o.each ? '<span>from ' + o.each + ' a person</span>' : '') + '</span><span class="has">' + Rules.FEATURES.map(function (f) { var y = o.has.indexOf(f) >= 0; return '<span class="' + (y ? 'y' : 'n') + '">' + U.icon(y ? 'check' : 'x') + '<span>' + PLUS[f] + (y ? '' : ': not included') + '</span></span>'; }).join('') + '</span></' + tag + '>';
      }).join('') || '<p class="small muted">No plan of this kind covers that many staff.</p>';
      $all('[name=plTier]').forEach(function (x) { x.addEventListener('change', function () { pick.tier = x.value; draw(); $('[name=plTier]:checked').focus({ preventScroll: true }); }); });
      if (!foot || !web) return;
      foot.hidden = !chosen;
      if (chosen) $('#plBuy').innerHTML = '<span>Choose ' + Biz.planName(chosen.tier) + '</span>' + (chosen.name ? ' <span translate="no">' + esc(chosen.name) + '</span>' : '') + ' <span translate="no">· ' + esc(chosen.total || chosen.price) + '</span> <span>' + chosen.per + '</span>';
    }
    draw();
    $('#plCrew').addEventListener('input', function () { pick.crew = +this.value; draw(); });
    $all('[data-per]').forEach(function (b) { b.addEventListener('click', function () { pick.per = b.getAttribute('data-per'); U.setSeg('data-per', pick.per); draw(); }); });
    if (!foot || !web) return;
    A().wireLegalLinks();
    $('#plBuy').addEventListener('click', function () {
      var b = this; if (!chosen) return;
      $('#plErr').textContent = ''; b.disabled = true;
      Billing.payWeb({ tier: chosen.tier, v: chosen.v, name: chosen.name, per: chosen.web, total: chosen.total }).catch(function (e) { return { ok: false, message: U.errText(e) }; }).then(function (res) {
        b.disabled = false;
        if (res.ok) U.toast(res.message); else if (res.message && $('#plErr')) $('#plErr').textContent = res.message;
      });
    });
  }
  // The add-on that is not ready yet: an owner can only ask to be told. Nothing is charged for it.
  var EXTRA = ['HR portal', 'PF, ESI and tax calculation', 'Overtime pay and shift roster', 'A login for your manager'];
  function extraCard(prices) {
    var asked = !!(Biz.cache.biz && Biz.cache.biz.extraWish);
    return '<h2 class="section">Coming soon</h2><div class="card" id="plExtra"><h2>HR and tax add-on</h2>' +
      (prices ? '<div class="plan-cost"><strong>' + U.money(prices.extra) + '</strong> <span>a month for each employee, on top of your plan</span>' + (prices.gst ? ' <span>+ 18% GST</span>' : '') + '</div>' : '') +
      '<ul class="ticks">' + EXTRA.map(function (t) { return '<li>' + U.icon('clock') + '<span>' + t + '</span></li>'; }).join('') + '</ul>' +
      '<p class="hint">These are not ready yet. You pay nothing now. When they are ready you can choose to add them.</p>' +
      '<label class="row between" style="margin-top:12px"><span>Tell me when it is ready</span><input type="checkbox" id="plWish"' + (asked ? ' checked' : '') + ' /></label></div>';
  }
  function wireExtra() {
    $('#plWish').addEventListener('click', function () {
      var b = this, on = b.checked;
      Biz.updateBusiness({ extraWish: on }).then(function () { U.toast(on ? 'Thank you. We have noted it.' : 'Removed'); },
        function (e) { b.checked = !on; U.toast(U.errText(e)); });
    });
  }
  return {
    question: question, renderChoose: renderChoose, renderSetup: renderSetup, firstRunTips: firstRunTips, termsGate: termsGate, renderHome: renderHome, waiting: waiting,
    renderInbox: renderInbox, PLUS: PLUS, CATEGORY: CATEGORY, renderNotices: renderNotices, myLeaveModal: myLeaveModal, partsText: partsText, urgentPopup: urgentPopup, renderToday: renderToday, renderAsks: renderAsks, attendanceTab: attendanceTab,
    appLeavesSection: appLeavesSection, renderShop: renderShop, renderStores: renderStores, renderPlan: renderPlan, PAUSED: PAUSED, HELP: HELP,
    todayFor: todayFor, fixToday: fixToday, sums: sums, leaveCard: leaveCard, verdict: verdict, calendar: calendar, monthBounds: monthBounds,
    datesText: datesText, leftText: leftText, statusBadge: statusBadge, penaltyBadges: penaltyBadges, overText: overText, showPhoto: showPhoto, CATEGORIES: CATEGORIES, categoryLabel: categoryLabel, categoryOptions: categoryOptions, CATEGORY: CATEGORY,
    askTitle: askTitle, askText: askText, correctionsCard: correctionsCard, wireCorrections: wireCorrections, requestsCard: requestsCard, wireRequests: wireRequests
  };
})();
