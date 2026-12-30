/*
 * insights.js: staff analytics. The figures of a range of days for one person (figures, pure and tested in
 * tests/unit/insights.test.js), the whole team on the Staff page, and one person's Analytics tab.
 * Shown only while the shop's plan has them (Biz.can 'team' and 'person').
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.Insights = factory(root.Rules);
})(typeof self !== 'undefined' ? self : this, function (Rules) {
  'use strict';

  function r1(n) { return Math.round(n * 10) / 10; }
  function add(o, k, n) { o[k] = (o[k] || 0) + n; }

  /*
   * o: { days (Rules.evaluateRange().days), leaves: [{ from, to, duration, half, status, category, appliedAt (ms), late }],
   *      advances: [{ date, amount }], from, to, tz }
   * Weekly offs are not leave here. Days before app attendance began, still to come or waiting are left out of the attendance.
   */
  function figures(o) {
    var f = { days: 0, worked: 0, attendance: null, late: 0, lateMin: 0, lateHalf: 0, informed: 0, uninformed: 0, away: 0, half: 0, weekOff: 0, early: 0, noOut: 0, inMin: null, hours: null, weekday: null,
      asked: 0, inTime: 0, askedLate: 0, refused: 0, cancelled: 0, categories: {}, advances: 0, advanceSum: 0, months: [] };
    var by = {}, week = [0, 0, 0, 0, 0, 0, 0], ins = [], mins = [];
    var month = function (iso) { var m = iso.slice(0, 7); return by[m] = by[m] || { month: m, late: 0, leave: 0, uninformed: 0 }; };
    (o.days || []).forEach(function (d) {
      if (/^(na|closed|off|pending|upcoming)$/.test(d.status)) return;
      if (d.label === 'Weekly off') { f.weekOff++; return; }
      if (!d.tracked && !d.parts.length && d.source !== 'owner') return;
      var gone = 0, m = month(d.date); f.days++;
      d.parts.forEach(function (p) { gone += p.days; add(f, p.kind, p.days); if (p.kind === 'uninformed') m.uninformed += p.days; });
      gone = Math.min(1, gone); m.leave += gone; week[Rules.weekday(d.date)] += gone; f.worked += 1 - gone;
      if (gone === 0.5) f.half++;
      if (d.flags.lateMin) { f.late++; f.lateMin += d.flags.lateMin; m.late++; }
      if (d.lateHalf) f.lateHalf++;
      if (d.flags.earlyMin) f.early++;
      if (d.flags.missingOut || d.flags.decide) f.noOut++;
      if (d.inAt) { ins.push(((d.inAt / 60000 + (o.tz || 0)) % 1440 + 1440) % 1440); if (d.workedMin) mins.push(d.workedMin); }
    });
    var mean = function (l) { return l.length ? l.reduce(function (s, x) { return s + x; }, 0) / l.length : null; };
    f.attendance = f.days ? Math.round(f.worked / f.days * 100) : null;
    f.lateAvg = f.late ? Math.round(f.lateMin / f.late) : 0;
    f.inMin = ins.length ? Math.round(mean(ins)) : null; f.hours = mins.length ? r1(mean(mins) / 60) : null;
    f.leave = f.informed + f.uninformed + f.away;
    var top = Math.max.apply(null, week); f.weekday = top >= 2 ? week.indexOf(top) : null; f.weekdayDays = top; // one day says nothing
    (o.leaves || []).forEach(function (l) {
      if (l.from > o.to || (l.to || l.from) < o.from) return;
      f.asked++;
      if (l.status === 'cancelled') f.cancelled++; else if (l.status === 'rejected') f.refused++;
      if (l.late) f.askedLate++; else f.inTime++;
      add(f.categories, l.category || 'other', 1);
    });
    (o.advances || []).forEach(function (a) { if (a.date >= o.from && a.date <= o.to) { f.advances++; f.advanceSum += +a.amount || 0; } });
    var span = Rules.daysBetween(o.from, o.to) + 1, often = function (n) { return n ? Math.round(span / n) : null; };
    f.leaveEvery = often(f.asked); f.advanceEvery = often(f.advances);
    f.months = Object.keys(by).sort().map(function (k) { return by[k]; });
    return f;
  }

  // The ranges on offer, all up to today: { from, to }
  function range(kind, today) {
    var first = today.slice(0, 8) + '01', back = function (n) { var p = today.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1 - n, 1)).toISOString().slice(0, 10); };
    return kind === 'last' ? { from: back(1), to: Rules.addDays(first, -1) } : { from: kind === '3m' ? back(2) : kind === '6m' ? back(5) : first, to: today };
  }
  if (typeof window === 'undefined') return { figures: figures, range: range };

  // ================= SCREENS =================
  var U = window.UI, $ = U.$, $all = U.$all, esc = U.esc;
  var RANGES = [['month', 'This month'], ['last', 'Last month'], ['3m', '3 months'], ['6m', '6 months'], ['own', 'Choose dates']];
  function n1(n) { return String(r1(n)); }
  function days(n) { return n1(n) + (n === 1 ? ' day' : ' days'); }
  function box(k, v, sub) { return '<div class="box"><div class="k">' + k + '</div><div class="v">' + v + '</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div>'; }
  function kv(k, v) { return '<div class="list-row"><span class="muted">' + k + '</span><strong>' + v + '</strong></div>'; }
  function lockedCard() {
    return '<div class="card" id="inLocked"><div class="row" style="align-items:flex-start">' + U.icon('lock') + '<div><strong>Staff analytics</strong><div class="small">' +
      (Billing.shown() ? 'Your plan does not have this. See who comes late, takes leave without asking, and how often.</div><button class="btn ghost sm" data-plans style="width:auto;margin-top:8px">See plans</button>' : 'This is not turned on for your shop. ' + Owner.HELP + '</div>') + '</div></div></div>';
  }
  function wireLocked(root) { var b = $('[data-plans]', root); if (b) b.addEventListener('click', function () { App.go('plan'); }); App.wireLegalLinks(root); }
  function chips(at) { return '<div class="chips" role="group" aria-label="Which days">' + RANGES.map(function (r) { return '<button type="button" class="chip" data-range="' + r[0] + '" aria-pressed="' + (r[0] === at) + '">' + r[1] + '</button>'; }).join('') + '</div>'; }

  var view = { kind: 'month', from: '', to: '' }, token = 0; // the range stays chosen from one person to the next
  function chosen() { return view.kind === 'own' && view.from ? { from: view.from, to: view.to } : range(view.kind === 'own' ? 'month' : view.kind, Biz.today()); }
  // Chips and, for "Choose dates", two date fields; draw() is called with each new range
  function picker(root, draw) {
    var r = chosen(), t = Biz.today();
    root.innerHTML = chips(view.kind) + (view.kind === 'own' ? '<div class="grid2">' + U.field('From', '<input type="date" id="inFrom" max="' + t + '" value="' + r.from + '" />') + U.field('To', '<input type="date" id="inTo" max="' + t + '" value="' + r.to + '" />') + '</div><div class="err" id="inErr" role="alert"></div>' : '');
    $all('[data-range]', root).forEach(function (b) {
      b.addEventListener('click', function () { var was = chosen(); view.kind = b.getAttribute('data-range'); if (view.kind === 'own') { view.from = was.from; view.to = was.to; } picker(root, draw); draw(); $('[data-range="' + view.kind + '"]', root).focus({ preventScroll: true }); });
    });
    ['#inFrom', '#inTo'].forEach(function (s) {
      if ($(s, root)) $(s, root).addEventListener('change', function () {
        var a = $('#inFrom').value, b = $('#inTo').value;
        var bad = !a || !b ? 'Pick a date' : a > b ? '“To” is before “From”.' : b > t ? 'Pick today or an earlier date.' : Rules.daysBetween(a, b) > 366 ? 'Choose up to one year.' : '';
        $('#inErr').textContent = bad; if (bad) return;
        view.from = a; view.to = b; draw();
      });
    });
  }
  function input(e, doc, res, leaves, r) {
    return { days: res.days, from: r.from, to: r.to, tz: Biz.tz(), advances: e.advances || [], leaves: leaves.map(function (l) {
      return { from: l.from, to: l.to, status: l.status, category: l.category, late: Owner.verdict(l, doc || {}).late };
    }) };
  }

  // One person: the Analytics tab
  function personTab(e, body) {
    if (!Biz.can('person')) { body.innerHTML = lockedCard(); wireLocked(body); return; }
    body.innerHTML = '<div id="inPick"></div><div id="inBody"></div>';
    var doc = Biz.cache.staff[e.id];
    var draw = function () {
      var r = chosen(), my = ++token, out = $('#inBody'); out.innerHTML = U.skel();
      Promise.all([Biz.attendanceFor(e.id, Biz.sinceFirst(r.from, r.to), Rules.lateUntil(Biz.settings(), r.to)), Biz.leavesFor(e.id)]).then(function (x) {
        if (my !== token || !out.isConnected) return;
        out.innerHTML = person(e, figures(input(e, doc, Biz.evaluateWith(e, doc, r.from, r.to, x[0], x[1]), x[1], r)), r);
      }).catch(function (err) { if (my === token && out.isConnected) out.innerHTML = '<div class="empty small">' + esc(U.errText(err)) + '</div>'; });
    };
    picker($('#inPick'), draw); draw();
  }
  function person(e, f, r) {
    var CAT = Owner.CATEGORY, top = Math.max.apply(null, [1].concat(f.months.map(function (m) { return Math.max(m.late, m.leave); })));
    var bar = function (n, cls) { return '<i class="' + cls + '" style="width:' + Math.round(n / top * 100) + '%"></i>'; };
    return '<p class="small muted" style="margin:2px 0 10px">' + esc(U.fmtDate(r.from) + ' → ' + U.fmtDate(r.to)) + '</p>' +
      (!f.days ? '<div class="empty small">No app attendance in these days.</div>' :
      '<div class="card" id="inFig"><div class="kpi">' + box('Attendance', f.attendance + '%', '<span>' + n1(f.worked) + ' of ' + f.days + ' days</span>') + box('Late', String(f.late), f.late ? '<span>' + U.fmtMins(f.lateAvg) + ' on average</span>' : '') +
        box('Uninformed leave', days(f.uninformed)) + box('Informed leave', days(f.informed)) + box('Half days', String(f.half), f.lateHalf ? '<span>' + f.lateHalf + ' for coming late</span>' : '') + box('Left early', String(f.early)) + '</div></div>' +
      '<div class="card"><h2>Coming and going</h2>' + kv('Usually comes at', f.inMin == null ? '–' : esc(U.fmtHM(Rules.minToHM(f.inMin)))) + kv('Hours a day on average', f.hours == null ? '–' : String(f.hours)) +
        kv('Days with no check-out', String(f.noOut)) + (f.away ? kv('Leave while you were away', days(f.away)) : '') + (f.weekOff ? kv('Weekly offs', String(f.weekOff)) : '') + '</div>') +
      '<div class="card" id="inLeave"><h2>Leave requests</h2>' + kv('Asked for leave', f.asked === 1 ? 'Once' : f.asked + ' times') + (f.asked > 1 ? kv('How often', 'Every ' + f.leaveEvery + ' days') : '') +
        (f.asked ? kv('Asked in time', String(f.inTime)) + kv('Asked too late', String(f.askedLate)) + (f.refused ? kv('Not accepted', String(f.refused)) : '') + (f.cancelled ? kv('Cancelled', String(f.cancelled)) : '') +
          Object.keys(f.categories).map(function (k) { return kv(CAT[k] || 'Other', String(f.categories[k])); }).join('') : '') +
        (f.weekday != null ? kv('Away most often on', '<span>' + U.DOW[f.weekday] + '</span> (' + n1(f.weekdayDays) + ')') : '') + '</div>' +
      '<div class="card" id="inAdv"><h2>Advances</h2>' + kv('Advances taken', String(f.advances)) + (f.advances ? kv('In all', esc(U.money(f.advanceSum))) : '') + (f.advances > 1 ? kv('How often', 'Every ' + f.advanceEvery + ' days') : '') + kv('Still to repay', esc(U.money(Store.advanceOutstanding(e)))) + '</div>' +
      (f.months.length > 1 ? '<div class="card" id="inMonths"><h2>Month by month</h2>' + f.months.map(function (m) {
        return '<div class="in-month"><span class="small">' + esc(U.monthLabel(m.month)) + '</span><div>' + bar(m.late, 'late') + bar(m.leave, 'off') + '</div><span class="small muted"><span>Late ' + m.late + '</span><br><span>Leave ' + n1(m.leave) + '</span></span></div>';
      }).join('') + '<div class="legend"><span><i class="k late"></i>Late days</span><span><i class="k off"></i>Leave days</span></div></div>' : '');
  }

  // Everyone, on the Staff page
  var cache = {}, FRESH = 10 * 60000; // by range: read again after 10 minutes (each read counts towards the day's free limit)
  function teamCard() {
    if (!Biz.can('team')) return lockedCard();
    var all = Store.listEmployees(), t = Biz.today(), on = all.filter(function (e) { return e.status !== 'exited' && !(e.joiningDate > t); }), since = Rules.addDays(t, -90);
    var sum = function (f) { return on.reduce(function (n, e) { return n + (f(e) || 0); }, 0); }, stay = on.length ? sum(function (e) { return e.joiningDate ? Rules.daysBetween(e.joiningDate, t) : 0; }) / on.length / 30.4 : 0;
    return '<section class="card" id="inTeam"><h2>Your team</h2><div class="kpi">' + box('Working', String(on.length)) + box('Salaries a month', esc(U.money(sum(function (e) { return +e.monthlySalary; })))) +
      box('Joined in 90 days', String(all.filter(function (e) { return e.joiningDate >= since && e.joiningDate <= t; }).length)) + box('Left in 90 days', String(all.filter(function (e) { return e.status === 'exited' && e.lastWorkingDay >= since; }).length)) +
      box('Stay on average', stay >= 12 ? r1(stay / 12) + ' years' : Math.round(stay) + ' months') + box('Advances to repay', esc(U.money(sum(function (e) { return Store.advanceOutstanding(e); })))) + '</div>' +
      '<div id="inTeamPick" style="margin-top:12px"></div><div id="inTeamBody"></div></section>';
  }
  function wireTeam() {
    var card = $('#inTeam'); if (!card) { if ($('#inLocked')) wireLocked($('#inLocked')); return; }
    var draw = function (asked) {
      var r = chosen(), key = Biz.ctx().bizId + r.from + r.to, had = cache[key], out = $('#inTeamBody'), my = ++token;
      // A big shop reads this many days only when the owner asks for it
      var many = Store.listEmployees().filter(function (e) { return e.status !== 'exited'; }).length * (Rules.daysBetween(r.from, r.to) + 1) > 500;
      if (had && Date.now() - had.at < FRESH) return show(out, had.rows, r);
      if (many && asked !== true) { out.innerHTML = '<button type="button" class="btn ghost sm" id="inGo">Show attendance for these days</button>'; $('#inGo').addEventListener('click', function () { draw(true); }); return; }
      out.innerHTML = U.skel('rows');
      Biz.periodData(r.from, r.to).then(function (all) {
        var rows = Store.listEmployees().filter(function (e) { return (!e.joiningDate || e.joiningDate <= r.to) && !(e.status === 'exited' && e.lastWorkingDay < r.from); }).map(function (e) {
          var doc = Biz.cache.staff[e.id], l = all.leaves(e.id);
          return { id: e.id, name: e.name, f: figures(input(e, doc, Biz.evaluateWith(e, doc, r.from, r.to, all.attendance(e.id), l), l, r)) };
        }).filter(function (x) { return x.f.days; });
        cache[key] = { at: Date.now(), rows: rows };
        if (my === token && out.isConnected) show(out, rows, r);
      }).catch(function (e) { if (my === token && out.isConnected) out.innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
    };
    picker($('#inTeamPick'), draw); draw();
  }
  function show(out, rows, r) {
    if (!rows.length) { out.innerHTML = '<div class="empty small">No app attendance in these days.</div>'; return; }
    var total = function (k) { return rows.reduce(function (n, x) { return n + x.f[k]; }, 0); }, d = total('days');
    out.innerHTML = '<p class="small muted" style="margin:2px 0 8px">' + esc(U.fmtDate(r.from) + ' → ' + U.fmtDate(r.to)) + '</p><p class="small"><span>Attendance ' + Math.round(total('worked') / d * 100) + '%</span> · <span>Late ' + total('late') + '</span> · <span>Uninformed ' + n1(total('uninformed')) + '</span></p>' +
      '<div class="in-wrap"><table class="in-table"><thead><tr><th scope="col">Name</th><th scope="col">Late</th><th scope="col">Uninformed</th><th scope="col">Informed</th><th scope="col">Half days</th></tr></thead><tbody>' +
      rows.slice().sort(function (a, b) { return (b.f.uninformed * 2 + b.f.late) - (a.f.uninformed * 2 + a.f.late) || a.name.localeCompare(b.name); }).map(function (x) {
        var c = function (n, bad) { return '<td class="' + (n && bad ? bad : n ? '' : 'muted') + '">' + n1(n) + '</td>'; };
        return '<tr><th scope="row"><button type="button" class="link" translate="no" data-in="' + esc(x.id) + '">' + esc(x.name) + '</button></th>' + c(x.f.late, 'amber') + c(x.f.uninformed, 'red') + c(x.f.informed) + c(x.f.half) + '</tr>';
      }).join('') + '</tbody></table></div>';
    $all('[data-in]', out).forEach(function (b) { b.addEventListener('click', function () { App.go('emp', { empId: b.getAttribute('data-in'), tab: 'insights' }); }); });
  }
  function forget() { cache = {}; }
  return { figures: figures, range: range, personTab: personTab, teamCard: teamCard, wireTeam: wireTeam, forget: forget, picker: picker, chosen: chosen };
});
