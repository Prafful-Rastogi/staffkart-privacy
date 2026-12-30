/*
 * ui.js — small shared view helpers (no framework). window.UI
 */
window.UI = (function () {
  'use strict';
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    var v = Math.round((+n + Number.EPSILON) * 100) / 100;
    var neg = v < 0; v = Math.abs(v);
    var opt = Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return (neg ? '-' : '') + '₹' + v.toLocaleString('en-IN', opt);
  }
  // These go into the page as they are: only a real date or time may come out, whatever a record holds
  function isDay(iso) { return typeof iso === 'string' && /^\d{4}-\d\d-\d\d$/.test(iso); }
  function fmtDate(iso) {
    if (!isDay(iso)) return '—';
    var p = iso.split('-');
    return (+p[2]) + ' ' + MON[+p[1] - 1] + ' ' + p[0];
  }
  // "Wed 9 Dec"
  function fmtDay(iso) {
    if (!isDay(iso)) return '—';
    var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return DOW[d.getUTCDay()] + ' ' + (+p[2]) + ' ' + MON[+p[1] - 1];
  }
  // 'HH:MM' -> '2:00 PM'
  function fmtHM(hm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(hm || ''); if (!m) return '';
    var h = +m[1], ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    return h + ':' + m[2] + ' ' + ap;
  }
  // instant (ms) in the business time zone -> "Tue 8 Dec, 2:00 PM"
  function fmtWhen(ms, tz, withDay) {
    if (ms == null) return '—';
    var iso = Rules.localDateOf(ms, tz), hm = Rules.minToHM(Rules.localMinOf(ms, tz));
    return (withDay === false ? '' : fmtDay(iso) + ', ') + fmtHM(hm);
  }
  function fmtTime(ms, tz) { return fmtWhen(ms, tz, false); }
  // 482 -> "8h 2m", 45 -> "45 min"
  function fmtMins(m) { m = Math.round(m); return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + ' min'; }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function initials(name) { return (name || '?').trim().split(/\s+/).map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase(); }
  function monthLabel(ym) { if (!/^\d{4}-\d\d$/.test(ym)) return ''; var p = String(ym).split('-'); return MON[+p[1] - 1] + ' ' + p[0]; }
  function ord(d) { if (d > 3 && d < 21) return 'th'; return ['th', 'st', 'nd', 'rd'][d % 10] || 'th'; }

  var toastT;
  // undo: a function that takes back what was just done; the message then stays for 5 seconds with a button
  function toast(msg, undo) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show'); t.classList.toggle('undo', !!undo);
    if (undo) {
      t.innerHTML = '<span>' + esc(msg) + '</span><button type="button" id="toastUndo">Undo</button>';
      $('#toastUndo').addEventListener('click', function () { hideToast(); undo(); });
    }
    clearTimeout(toastT); toastT = setTimeout(hideToast, undo ? 5000 : 2600);
  }
  function hideToast() { var t = $('#toast'); t.classList.remove('show', 'undo'); }
  // Animations made in code follow the phone's "reduce motion" setting, as the ones in the styles do
  function move(el, frames, opts) {
    if (!el || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    return el.animate(frames, Object.assign({ duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }, opts));
  }

  // ---------- modal ----------
  // opts.sticky: only its own buttons close it (not a tap outside or the Android back button)
  // opts.stack: open on top of the pop-up that is showing instead of replacing it
  function openModal(title, bodyHtml, onMount, opts) {
    opts = opts || {};
    if (!opts.stack) closeModal();
    if ($('#toastUndo')) hideToast(); // it would lie over the buttons of the pop-up
    var back = document.createElement('div');
    back.className = 'modal-back' + (opts.urgent ? ' urgent' : '') + (opts.sticky ? ' sticky' : '');
    back.innerHTML = '<div class="modal" role="dialog" aria-label="' + esc(title) + '"><h3>' + esc(title) + '</h3>' + bodyHtml + '</div>';
    if (!opts.sticky) back.addEventListener('click', function (e) { if (e.target === back) closeModal(); });
    document.body.appendChild(back);
    if (onMount) onMount(back);
    return back;
  }
  function topModal() { var all = document.querySelectorAll('.modal-back'); return all.length ? all[all.length - 1] : null; }
  // Closes the pop-up on top
  function closeModal() { var m = topModal(); if (m) { if (m._onClose) m._onClose(); m.remove(); } }

  // Promise-based confirm with our own styling (window.confirm is ugly in a WebView)
  function confirmBox(title, text, okLabel, danger, cancelLabel) {
    return new Promise(function (resolve) {
      openModal(title, '<p class="small" style="margin-top:0">' + esc(text) + '</p>' +
        '<div class="btn-row"><button class="btn ghost" id="cfNo">' + esc(cancelLabel || 'Cancel') + '</button><button class="btn' + (danger ? ' danger' : '') + '" id="cfYes">' + esc(okLabel || 'OK') + '</button></div>',
        function (m) {
          m._onClose = function () { resolve(false); };
          $('#cfNo').addEventListener('click', function () { closeModal(); });
          $('#cfYes').addEventListener('click', function () { m._onClose = null; closeModal(); resolve(true); });
        });
    });
  }

  function field(label, inner, hint) {
    return '<label class="field"><span>' + esc(label) + '</span>' + inner + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</label>';
  }
  // ---------- typed values: each problem is shown under its own field ----------
  // spec: [['#id', Rules.checkPhone, { empty: 'Enter your mobile number.' }], ...] (the checks are in rules.js)
  function fieldMsg(el, msg) {
    var after = el.closest('.prefixed') || el, m = document.getElementById(el.id + 'Msg');
    if (!msg) { el.removeAttribute('aria-invalid'); if (m) m.remove(); return; }
    if (!m) { m = document.createElement('div'); m.className = 'ferr'; m.id = el.id + 'Msg'; m.setAttribute('role', 'alert'); after.insertAdjacentElement('afterend', m); }
    m.textContent = msg; el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', m.id);
  }
  function runCheck(el, s) { var r = s[1](el.value, s[2]); fieldMsg(el, r.error ? I18N.t(r.error, r.vars) : ''); return r; }
  // Checks every field, marks each one that is wrong, and moves to the first. Returns the cleaned values by id, or null.
  function checkFields(spec) {
    var out = {}, first = null;
    spec.forEach(function (s) {
      var el = $(s[0]); if (!el) return;
      var r = runCheck(el, s);
      if (r.error) first = first || el; else out[s[0]] = r.value;
    });
    if (!first) return out;
    first.focus(); if (first.scrollIntoView) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return null;
  }
  // A field is checked when it is left, and its message goes as soon as it is being fixed
  function liveCheck(spec) {
    spec.forEach(function (s) {
      var el = $(s[0]); if (!el) return;
      el.addEventListener('blur', function () { if (el.value.trim() || el.hasAttribute('aria-invalid')) runCheck(el, s); });
      el.addEventListener('input', function () { if (el.hasAttribute('aria-invalid')) fieldMsg(el, ''); });
    });
  }
  function kpi(k, v) { return '<div class="box"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div></div>'; }
  function kv(k, v) { return '<div class="list-row"><span class="muted">' + esc(k) + '</span><strong>' + esc(v) + '</strong></div>'; }
  // How often a dated backup copy is made (days): Home asks, Settings changes it
  var COPY_EVERY = [[1, 'Every day'], [2, 'Every 2 days'], [7, 'Every week'], [30, 'Every month']];
  function badge(text, cls) { return '<span class="badge ' + (cls || '') + '">' + esc(text) + '</span>'; }
  // Three lines at the side: opens the menu (App.openMenu) with everything this side of the app has
  var MENU = '<button class="icon-btn" data-act="menu" aria-label="Menu"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg></button>';
  function appbar(title, opts) {
    opts = opts || {};
    var left = opts.back ? '<button class="icon-btn" data-act="back" aria-label="Back">' + icon('back') + '</button>'
      : opts.logo ? '<img class="appbar-logo" src="icons/logo-mark.svg" alt="" />' : '';
    // The owner's main screens: the menu on the left, and a bell with how many requests wait for an answer
    var side = !opts.back && window.Biz && Biz.ctx().role, owner = side === 'owner' && !opts.menu, has = owner || (side === 'staff' && !opts.menu), n = owner ? Owner.waiting().length : has ? Staff.unseen() : 0;
    if (opts.menu || side === 'owner' || side === 'staff') left = MENU;
    var bell = has ? '<button class="icon-btn bell" data-act="bell" aria-label="' + (owner ? n + ' waiting for your answer' : 'Notifications') + '">' + icon('bell') + count(n) + '</button>' : '';
    // Main screens (no back arrow) show the person's initials at the top right: their Profile
    var who = !opts.back && opts.me !== false && window.Firebase && Firebase.isSignedIn() && (Firebase.displayName() || Firebase.email());
    return '<div class="appbar' + (opts.back ? ' has-back' : '') + '">' + left + '<div class="tt"><h1' + (opts.hello ? ' class="hello"' : '') + '>' + esc(title) + '</h1>' + (opts.sub ? '<div class="sub" translate="no">' + esc(opts.sub) + '</div>' : '') + '</div>' +
      (opts.right ? '<div class="actions">' + opts.right + '</div>' : '') +
      bell + (who ? '<button class="me-btn" data-act="me" translate="no" aria-label="' + esc(I18N.t('Profile')) + '">' + (opts.pic ? '<img alt="" src="' + esc(opts.pic) + '" />' : esc(initials(who))) + '</button>' : '') + '</div>';
  }
  function count(n) { return n ? '<span class="count">' + (n > 9 ? '9+' : n) + '</span>' : ''; }
  // One row of filters: [[key, label, how many]]; those with nobody in them are left out
  function chips(list, on) {
    return '<div class="chips" role="group" aria-label="Show">' + list.filter(function (c) { return c[2] || c[0] === on; }).map(function (c) {
      return '<button class="chip" data-chip="' + c[0] + '" aria-pressed="' + (c[0] === on) + '"><span>' + c[1] + '</span> <b>' + c[2] + '</b></button>';
    }).join('') + '</div>';
  }
  function onChip(root, fn) {
    var on = root.querySelector('.chip[aria-pressed=true]'), row = on && on.parentNode;
    if (row) row.scrollLeft = on.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2; // a chip at the side stays in view when drawn again
    $all('[data-chip]', root).forEach(function (b) { b.addEventListener('click', function () { fn(b.getAttribute('data-chip')); }); });
  }
  // Two to four choices side by side; the white mark slides to the one that is on. list: [[value, label]]
  function seg(attr, list, on) {
    return '<div class="seg slide" role="group" style="--n:' + list.length + ';--at:' + list.findIndex(function (x) { return x[0] === on; }) + '"><i></i>' + list.map(function (x) {
      return '<button type="button" ' + attr + '="' + x[0] + '" aria-pressed="' + (x[0] === on) + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function setSeg(attr, on) {
    $all('.seg.slide [' + attr + ']').forEach(function (b, i) {
      var here = b.getAttribute(attr) === on;
      b.setAttribute('aria-pressed', here); if (here) b.parentNode.style.setProperty('--at', i);
    });
  }
  // An amount that counts up or down to its new value
  function roll(el, from, to) {
    if (from === to || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = money(to); return; }
    var t0 = performance.now();
    (function step(t) {
      var k = Math.max(0, Math.min(1, (t - t0) / 550));
      el.textContent = money(k < 1 ? Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))) : to);
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    })(t0);
  }
  // A round picture of someone (Biz.face), or their initials until there is one
  // The letters of the name choose one of five colours: the same person has the same one everywhere
  function avatar(name, pic, cls) {
    var c = Array.from(String(name || '')).reduce(function (n, ch) { return (n * 7 + ch.codePointAt(0)) % 9973; }, 0) % 5;
    return '<span class="avatar c' + c + (cls ? ' ' + cls : '') + '" translate="no">' + (pic ? '<img alt="" src="' + esc(pic) + '" />' : esc(initials(name))) + '</span>';
  }
  var SEARCH = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
  // Line icon from icons.js (Lucide). Decorative: screen readers skip it.
  function icon(name, cls) {
    var body = (window.Icons && Icons[name]) || '';
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + body + '</svg>';
  }
  // A tappable settings-style row: icon, label (and a second line), chevron
  function listBtn(attrs, ico, label, sub, extra) {
    return '<button class="list-btn" ' + attrs + '><span class="ico">' + icon(ico) + '</span><span class="label">' + label +
      (sub ? '<span class="small">' + sub + '</span>' : '') + '</span>' + (extra || '') + '<span class="chev">' + icon('chev') + '</span></button>';
  }
  function empty(ico, title, sub) {
    return '<div class="empty"><div class="big">' + icon(ico) + '</div><div>' + esc(title) + '</div>' + (sub ? '<div class="small">' + esc(sub) + '</div>' : '') + '</div>';
  }
  function chev() { return '<span class="chev">' + icon('chev') + '</span>'; }
  // Today in words ("Saturday, 12 December")
  function dayText() { return new Date().toLocaleDateString(I18N.isHi() ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' }); }
  // Grey shapes where data is about to appear, so a screen is laid out at once and nothing jumps
  // when the data arrives: 'cards' (default), 'rows' (people), 'kpi' (figures), 'cal' (a month),
  // 'day' (a line and a big button, inside a card).
  // `note` appears only if the data has not come after a few seconds (CSS .later), so on a working
  // connection it is never seen. Own class names (sk-*), so nothing that looks for the real
  // cards, figures or calendar days finds these.
  function skel(kind, note) {
    var bar = function (w) { return '<i class="sk" style="width:' + w + '%"></i>'; };
    var times = function (n, html) { return new Array(n + 1).join(html); };
    var html = kind === 'cal' ? '<div class="sk-cal">' + times(35, '<i class="sk"></i>') + '</div>'
      : kind === 'kpi' ? '<div class="sk-kpi">' + times(3, '<div>' + bar(70) + bar(45) + '</div>') + '</div>'
      : kind === 'day' ? '<i class="sk sk-state"></i><i class="sk sk-btn"></i>'
      : kind === 'rows' ? times(3, '<div class="sk-card sk-row"><i class="sk sk-av"></i><div>' + bar(55) + bar(35) + '</div></div>')
      : times(2, '<div class="sk-card"><i class="sk sk-title"></i>' + bar(90) + bar(70) + '</div>');
    return '<div class="skel" aria-busy="true" aria-label="Loading">' + html + (note ? '<div class="small muted later">' + esc(note) + '</div>' : '') + '</div>';
  }
  function busy(btn, on, label) {
    if (!btn) return;
    btn.disabled = on;
    btn.dataset.orig = btn.dataset.orig || btn.innerHTML;
    btn.innerHTML = on ? (label || I18N.t('Please wait…')) : btn.dataset.orig;
  }
  function weekOptions(sel, noneLabel) {
    var o = noneLabel === false ? '' : '<option value="">' + esc(noneLabel || 'None') + '</option>';
    DAYS.forEach(function (d, i) { o += '<option value="' + i + '"' + (sel === i ? ' selected' : '') + '>' + d + '</option>'; });
    return o;
  }
  // The database takes no more for now (its limit for the day is used up)
  function busyErr(e) { return /resource-exhausted|quota-exceeded|^quota exceeded/i.test(String((e && (e.code || e.message)) || '')); }
  // Friendly message for Firebase errors
  function errText(e) {
    var code = String((e && (e.code || e.message)) || '');
    if (/permission-denied|insufficient permissions/i.test(code)) return 'Not allowed. Your access may have changed. Pull down to refresh or sign in again.';
    if (/unavailable|network|offline|failed-precondition.*offline/i.test(code)) return 'No internet connection. Please try again.';
    if (/deadline|timeout/i.test(code)) return 'The server took too long. Check your internet and try again.';
    if (busyErr(e)) return 'StaffKart is busy right now. Please try again in a little while.';
    // Only the app's own sentences (plain Errors) are for people: never the words of Firebase or the browser
    if (!e || !e.message || (e.name && e.name !== 'Error') || /^(Firebase:|auth\/)/.test(e.message)) return 'Something went wrong. Please try again.';
    return e.message;
  }

  // How much of a profile is filled in, with a nudge to finish it (on the Profile screens).
  // values: what the profile has; go: where to fill it in
  function profileBar(values, go) {
    var pct = Math.round(100 * values.filter(Boolean).length / values.length);
    if (pct >= 100) return '';
    return '<div class="card" id="pcBar" data-go="' + go + '" role="button" tabindex="0"><strong>Profile ' + pct + '% complete</strong>' +
      '<progress max="100" value="' + pct + '"></progress>' +
      '<div class="small muted">Please complete your profile for better use of the app.</div><span class="link">Complete profile</span></div>';
  }

  return {
    profileBar: profileBar, SEARCH: SEARCH, MENU: MENU,
    MON: MON, DOW: DOW, DAYS: DAYS, $: $, $all: $all, esc: esc, money: money, fmtDate: fmtDate, fmtDay: fmtDay,
    fmtHM: fmtHM, fmtWhen: fmtWhen, fmtTime: fmtTime, fmtMins: fmtMins, todayISO: todayISO, initials: initials, monthLabel: monthLabel,
    ord: ord, toast: toast, openModal: openModal, closeModal: closeModal, confirmBox: confirmBox, field: field,
    kpi: kpi, kv: kv, COPY_EVERY: COPY_EVERY, badge: badge, appbar: appbar, icon: icon, listBtn: listBtn, empty: empty, chev: chev, dayText: dayText, count: count, avatar: avatar, move: move, chips: chips, onChip: onChip, seg: seg, setSeg: setSeg, roll: roll, skel: skel, busy: busy, weekOptions: weekOptions, errText: errText, busyErr: busyErr, fieldMsg: fieldMsg, checkFields: checkFields, liveCheck: liveCheck
  };
})();
