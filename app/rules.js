/*
 * rules.js — leave-notice, attendance and monthly leave-count rules, and what each plan covers.
 *
 * Pure functions: no DOM, no storage, no clock reads (callers pass "now").
 * UMD like salary.js: window.Rules in the app, require() in Node (Cloud Functions and
 * unit tests), so the phone and the server always reach the same answer.
 *
 * Time model
 *   Every business has a fixed UTC offset in minutes (India = 330, no daylight saving).
 *   Calendar dates are 'YYYY-MM-DD' strings in that local time; instants are epoch ms.
 *
 * Rules (confirmed with the owner, Dec 2026)
 *   - Shift: each staff member's own start/end (default = shop timings, 10:00-20:00).
 *   - Leave must be applied at least `noticeHours` (6) WORKING hours before it starts.
 *     Working hours = that staff member's shift on days the shop is open and not closed.
 *     e.g. 10-8 shift, leave on Wednesday -> apply by Tuesday 2:00 PM.
 *     Applied later -> the day is UNINFORMED.
 *   - Half day: first half starts at shift start, second half at the shift midpoint.
 *   - Daily leave limit (optional, `leaveCap`): at most that many staff away at the same time
 *     on a day. Requests hold places in the order they were applied; a request that finds the
 *     day full is UNINFORMED for that day, unless the owner counts it as informed (waived).
 *   - A rejected leave where the staff still stays away -> UNINFORMED.
 *   - Open day, attendance tracked, no check-in, no leave -> UNINFORMED absence.
 *   - Shop closed (weekly closed day or owner-marked closure) -> nothing counted.
 *   - Fixed weekly off (optional, per staff) -> an informed off, no application needed.
 *   - Late arrival -> a flag; where the owner turned the late rule on (settings.lateRule), every so many
 *     lates in a calendar month make the first of those days an informed half day (markLate).
 *   - The owner is away and staff may not take leave: a leave asked for all the same, after a warning, is of the
 *     kind 'away': its own cut (policy.ownerAwayRate), instead of the informed or uninformed one.
 *   - Never checked out -> the owner decides (flags.decide); until then nothing is cut.
 *   - Leaving early -> absent before the middle of the assigned hours, a half day before their end (dayMarks).
 *   - The owner's correction for a day always wins.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MIN = 60000, DAY = 86400000;

  // Working staff each plan covers, smallest plan first. 'free' = no plan: the free trial or the plan has ended.
  // 'pro' is no longer offered; businesses that have it keep it, and an admin can give it.
  var PLANS = { free: 0, basic: 3, plus: 5, team: 15, grow: 30, max: 50, pro: Infinity };
  // The plans offered: rupees a month (m) and a year (y), and the coming add-on for each employee a month (extra).
  // These hold until an admin saves others in the app (config/plans). Once plans are on sale the stores' prices show.
  var PRICES = { basic: { m: 149, y: 1490 }, plus: { m: 199, y: 1990 }, team: { m: 499, y: 4990 }, grow: { m: 999, y: 9990 },
    max: { m: 1999, y: 19990 }, extra: 20, gst: false };
  // What a plan can have on top of what every plan has; the admin ticks them for each plan (config/plans). Labels: Owner.PLUS
  var FEATURES = ['slips', 'team', 'person', 'bell'];
  // Every plan on offer, from config/plans: each size as it always was (v ''), and the admin's variations of it, with their own
  // name, price and features. Nothing ticked yet = all of them. A plan keeps the features it had when it was bought or given
  function packages(prices) {
    var p = Object.assign({}, PRICES, prices), out = [], known = function (l) { return FEATURES.filter(function (f) { return l.indexOf(f) >= 0; }); };
    var fair = function (n) { return typeof n === 'number' && n >= 1 && n % 1 === 0; };
    Object.keys(PLANS).forEach(function (t) {
      if (!PRICES[t]) return;
      var has = (p.has || {})[t];
      out.push({ tier: t, v: '', name: '', m: p[t].m, y: p[t].y, has: Array.isArray(has) ? known(has) : FEATURES.slice() });
      (Array.isArray(p.more) ? p.more : []).forEach(function (x) {
        if (x && x.tier === t && /^[a-z0-9]{1,12}$/.test(x.v) && fair(x.m) && fair(x.y)) out.push({ tier: t, v: x.v, name: String(x.name || ''), m: x.m, y: x.y, has: known(Array.isArray(x.has) ? x.has : []) });
      });
    });
    return out;
  }
  function packageOf(prices, tier, v) { return packages(prices).filter(function (x) { return x.tier === tier && x.v === (v || ''); })[0] || null; }
  // plan.has is missing on plans from before there was a choice: they have everything
  function planHas(plan, f) { return !!plan && (!Array.isArray(plan.has) || plan.has.indexOf(f) >= 0); }
  function planRank(tier) { return Math.max(0, Object.keys(PLANS).indexOf(tier)); }
  // The plan in force now; expiresMs null = it never ends
  function planTier(tier, expiresMs, nowMs) { return planRank(tier) && (expiresMs == null || expiresMs > nowMs) ? tier : 'free'; }
  // Working staff beyond the plan are paused (blocked); the earliest added stay active.
  // staff: [{ id, status, createdAt (ms), blocked }] -> { activeCount, changes: [{ id, blocked }] }
  function planBlocks(staff, limit) {
    var active = staff.filter(function (s) { return s.status === 'active'; })
      .sort(function (a, b) { return ((a.createdAt || 0) - (b.createdAt || 0)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    var want = {};
    staff.forEach(function (s) { want[s.id] = false; });
    active.forEach(function (s, i) { want[s.id] = i >= limit; });
    return {
      activeCount: active.length,
      changes: staff.filter(function (s) { return !!s.blocked !== want[s.id]; }).map(function (s) { return { id: s.id, blocked: want[s.id] }; })
    };
  }

  var DEFAULTS = {
    tzOffsetMin: 330,                                         // India Standard Time
    openDays: [true, true, true, true, true, true, true],     // Sun..Sat
    openTime: '10:00',
    closeTime: '20:00',
    noticeHours: 6,
    lateGraceMin: 10,
    missingOutGraceMin: 60,
    leaveCap: 0,                                              // staff on leave at once; 0 = no limit
    advanceAfterDays: 0,                                      // no advance in a staff member's first N days
    advanceFromDay: 1,                                        // nor before this day of the month (1 = any day)
    lateRule: []                                              // [{ from, n, grace }]: from that date, every n lates in a month = a half day (n 0 = off)
  };

  // Owner corrections for a day (attendance.ownerStatus)
  var OVERRIDES = {
    present: { label: 'Present', parts: [] },
    half_informed: { label: 'Half day (informed)', parts: [{ kind: 'informed', days: 0.5 }] },
    half_uninformed: { label: 'Half day (uninformed)', parts: [{ kind: 'uninformed', days: 0.5 }] },
    half_away: { label: 'Half day (owner away)', parts: [{ kind: 'away', days: 0.5 }] },
    leave_informed: { label: 'Leave (informed)', parts: [{ kind: 'informed', days: 1 }] },
    leave_uninformed: { label: 'Leave (uninformed)', parts: [{ kind: 'uninformed', days: 1 }] },
    leave_away: { label: 'Leave (owner away)', parts: [{ kind: 'away', days: 1 }] },
    off: { label: 'Day off (not counted)', parts: [] }
  };

  // ---------- small helpers ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isISODate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function dateUTC(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function isoOfUTC(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function addDays(iso, n) { return isoOfUTC(dateUTC(iso) + n * DAY); }
  function weekday(iso) { return new Date(dateUTC(iso)).getUTCDay(); }
  function daysBetween(a, b) { return Math.round((dateUTC(b) - dateUTC(a)) / DAY); }

  function hmToMin(hm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || ''));
    if (!m) return null;
    var h = +m[1], mm = +m[2];
    if (h > 23 || mm > 59) return null;
    return h * 60 + mm;
  }
  function minToHM(min) { min = Math.round(min); return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }

  function settingsOf(s) {
    s = s || {};
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) { out[k] = s[k] != null ? s[k] : DEFAULTS[k]; });
    if (!Array.isArray(out.openDays) || out.openDays.length !== 7) out.openDays = DEFAULTS.openDays.slice();
    if (hmToMin(out.openTime) == null) out.openTime = DEFAULTS.openTime;
    if (hmToMin(out.closeTime) == null || hmToMin(out.closeTime) <= hmToMin(out.openTime)) {
      out.openTime = DEFAULTS.openTime; out.closeTime = DEFAULTS.closeTime;
    }
    out.tzOffsetMin = +out.tzOffsetMin || 0;
    out.noticeHours = Math.max(0, +out.noticeHours || 0);
    out.lateGraceMin = Math.max(0, +out.lateGraceMin || 0);
    out.missingOutGraceMin = Math.max(0, +out.missingOutGraceMin || 0);
    out.leaveCap = Math.max(0, Math.floor(+out.leaveCap || 0));
    out.advanceAfterDays = Math.min(365, Math.max(0, Math.floor(+out.advanceAfterDays || 0)));
    out.advanceFromDay = Math.min(28, Math.max(1, Math.floor(+out.advanceFromDay || 1)));
    out.lateRule = (Array.isArray(out.lateRule) ? out.lateRule : []).filter(function (r) { return r && isISODate(r.from) && +r.n >= 0; }).map(function (r) {
      return { from: r.from, n: Math.min(31, Math.floor(+r.n)), grace: Math.max(0, +r.grace || 0) };
    }).sort(function (a, b) { return a.from < b.from ? -1 : 1; });
    return out;
  }
  // The late rule on a date. Each change is kept with the date it starts, so changing it never changes a day
  // already worked. null: lates are only shown to the owner
  function lateRuleOn(s, iso) {
    var on = (s.lateRule || []).filter(function (r) { return r.from <= iso; }).pop();
    return on && on.n ? on : null;
  }
  // Late from how many minutes after the start of the work
  function graceOn(s, iso) { var r = lateRuleOn(s, iso); return r ? r.grace : s.lateGraceMin; }
  // The owner sets the rule: it counts from tomorrow, never before LATE_RULE_FROM (staff had accepted a rule
  // book that says coming late does not cut pay). Gives the new list for settings.lateRule
  var LATE_RULE_FROM = '2027-01-01';
  function withLateRule(list, todayIso, n, grace) {
    var from = addDays(todayIso, 1); if (from < LATE_RULE_FROM) from = LATE_RULE_FROM;
    return list.filter(function (r) { return r.from < from; }).concat({ from: from, n: n, grace: grace }).slice(-24);
  }

  // Local calendar date / minutes-of-day for an instant
  function localDateOf(ms, tz) { return isoOfUTC(ms + tz * MIN); }
  function localMinOf(ms, tz) { var d = new Date(ms + tz * MIN); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  // Instant for a local date + 'HH:MM' (or minutes)
  function atLocal(iso, hmOrMin, tz) {
    var min = typeof hmOrMin === 'number' ? hmOrMin : hmToMin(hmOrMin);
    return dateUTC(iso) + min * MIN - tz * MIN;
  }

  // closures: array of 'YYYY-MM-DD' | array of {date} | map {date: truthy} | function
  function closureTest(closures) {
    if (typeof closures === 'function') return closures;
    var set = {};
    if (Array.isArray(closures)) closures.forEach(function (c) { var d = typeof c === 'string' ? c : (c && c.date); if (d) set[d] = true; });
    else if (closures && typeof closures === 'object') Object.keys(closures).forEach(function (d) { if (closures[d]) set[d] = true; });
    return function (iso) { return !!set[iso]; };
  }

  // ---------- working calendar ----------
  function shiftOf(staff, s) {
    var st = staff && hmToMin(staff.shiftStart) != null ? staff.shiftStart : s.openTime;
    var en = staff && hmToMin(staff.shiftEnd) != null ? staff.shiftEnd : s.closeTime;
    if (hmToMin(en) <= hmToMin(st)) { st = s.openTime; en = s.closeTime; }
    return { start: st, end: en, startMin: hmToMin(st), endMin: hmToMin(en) };
  }
  function isShopOpen(iso, s, isClosed) { return !!s.openDays[weekday(iso)] && !isClosed(iso); }
  function workInterval(iso, staff, s, isClosed) {
    if (!isShopOpen(iso, s, isClosed)) return null;
    var sh = shiftOf(staff, s);
    return { start: atLocal(iso, sh.startMin, s.tzOffsetMin), end: atLocal(iso, sh.endMin, s.tzOffsetMin) };
  }

  // When a leave part starts: full day / first half at shift start, second half at the midpoint
  function partStartMs(iso, part, staff, s) {
    var sh = shiftOf(staff, s);
    var min = part === 'second' ? Math.round((sh.startMin + sh.endMin) / 2) : sh.startMin;
    return atLocal(iso, min, s.tzOffsetMin);
  }

  /*
   * Latest instant a leave starting at `startMs` may be applied without becoming uninformed:
   * walk back through working time until `noticeHours` of it are covered.
   * Returns null when there is not enough working time in the previous 120 days (then any
   * application is on time).
   */
  function noticeDeadline(startMs, staff, settings, closures) {
    var s = settingsOf(settings), isClosed = closureTest(closures);
    var remaining = s.noticeHours * 60 * MIN;
    if (remaining <= 0) return startMs;
    var iso = localDateOf(startMs, s.tzOffsetMin);
    var cursor = startMs;
    for (var i = 0; i < 120; i++) {
      var iv = workInterval(iso, staff, s, isClosed);
      if (iv) {
        var segEnd = Math.min(iv.end, cursor);
        if (segEnd > iv.start) {
          var avail = segEnd - iv.start;
          if (avail >= remaining) return segEnd - remaining;
          remaining -= avail;
        }
      }
      iso = addDays(iso, -1);
      cursor = Infinity;
    }
    return null;
  }

  // Expand an application into the days/parts it covers
  function leaveParts(leave) {
    var out = [];
    if (!leave || !isISODate(leave.from)) return out;
    if (leave.duration === 'half') {
      out.push({ date: leave.from, part: leave.half === 'second' ? 'second' : 'first' });
      return out;
    }
    var to = isISODate(leave.to) && leave.to >= leave.from ? leave.to : leave.from;
    for (var d = leave.from, g = 0; d <= to && g < 366; d = addDays(d, 1), g++) out.push({ date: d, part: 'full' });
    return out;
  }

  /*
   * Classify a leave application against the notice rule.
   * leave: { from, to, duration: 'full'|'half', half: 'first'|'second', waived }
   * Returns { days: [{ date, part, working, deadline, late, penalty }], anyLate, allLate,
   *           firstDeadline } — `penalty` is late and not waived by the owner.
   */
  function classifyLeave(leave, appliedAtMs, staff, settings, closures) {
    var s = settingsOf(settings), isClosed = closureTest(closures);
    var days = leaveParts(leave).map(function (p) {
      var working = isShopOpen(p.date, s, isClosed);
      var start = partStartMs(p.date, p.part, staff, s);
      var deadline = working ? noticeDeadline(start, staff, s, isClosed) : null;
      var late = working && deadline != null && appliedAtMs > deadline;
      return { date: p.date, part: p.part, working: working, deadline: deadline, late: late, penalty: late && !(leave && leave.waived) };
    });
    var working = days.filter(function (d) { return d.working; });
    return {
      days: days,
      anyLate: working.some(function (d) { return d.late; }),
      allLate: working.length > 0 && working.every(function (d) { return d.late; }),
      firstDeadline: working.length ? working[0].deadline : null
    };
  }

  /*
   * Daily leave limit: who gets the places on each day.
   * Requests that are waiting or approved take places in the order they were applied
   * (earliest appliedAt first; ties by id). A half-day request needs a place in its half, a
   * full day in both halves. A request that finds a half it needs already full is OVER the
   * limit on that date: it takes no place there. One person needs one place per half.
   * leaves: [{ id, empId, from, to, duration, half, status, appliedAt(ms) }]
   * dates: only these dates (optional)
   * Returns { over: { leaveId: [dates] }, taken: { date: { first, second } } }
   */
  function capRanking(leaves, cap, dates) {
    cap = Math.max(0, Math.floor(+cap || 0));
    var want = null;
    if (dates) { want = {}; dates.forEach(function (d) { want[d] = true; }); }
    var byDate = {};
    (leaves || []).forEach(function (l) {
      if (!l || (l.status !== 'pending' && l.status !== 'approved')) return;
      leaveParts(l).forEach(function (p) {
        if (want && !want[p.date]) return;
        (byDate[p.date] = byDate[p.date] || []).push({ l: l, halves: p.part === 'full' ? ['first', 'second'] : [p.part] });
      });
    });
    var over = {}, taken = {};
    Object.keys(byDate).sort().forEach(function (date) {
      var holders = { first: {}, second: {} }, t = { first: 0, second: 0 };
      byDate[date].sort(function (a, b) {
        return ((+a.l.appliedAt || 0) - (+b.l.appliedAt || 0)) || (String(a.l.id) < String(b.l.id) ? -1 : String(a.l.id) > String(b.l.id) ? 1 : 0);
      }).forEach(function (e) {
        var who = e.l.empId || e.l.id;
        var need = e.halves.filter(function (h) { return !holders[h][who]; });
        if (cap > 0 && need.some(function (h) { return t[h] >= cap; })) { (over[e.l.id] = over[e.l.id] || []).push(date); return; }
        need.forEach(function (h) { holders[h][who] = true; t[h]++; });
      });
      taken[date] = t;
    });
    return { over: over, taken: taken };
  }
  // Is a date full for a new request covering `part` ('full' | 'first' | 'second')?
  function capFull(taken, cap, part) {
    if (!(cap > 0) || !taken) return false;
    var halves = part === 'full' ? ['first', 'second'] : [part];
    return halves.some(function (h) { return (+taken[h] || 0) >= cap; });
  }

  /*
   * Most offs in one week (Sunday to Saturday, a row of the calendar): the weeks in which this leave takes the
   * person over it, [{ from, to, offs }]. Their weekly off counts, days the shop is closed do not. Nothing is cut
   * by itself: the staff member is told before asking, and the owner sees it on the request and decides.
   * others: their other leaves [{ id, from, to, duration, half, status }]; cap 0 = no limit
   */
  function weekOver(leave, others, staff, settings, closures, cap) {
    cap = +cap || 0; staff = staff || {};
    if (!(cap > 0)) return [];
    var s = settingsOf(settings), isClosed = closureTest(closures), took = {}, weeks = {}, off = staff.weekOffDay;
    var weekOff = function (d) { return off != null && off !== '' && +off === weekday(d) && !(isISODate(staff.joiningDate) && d < staff.joiningDate); };
    (others || []).filter(function (l) { return l && l.id !== leave.id && (l.status === 'pending' || l.status === 'approved'); }).concat(leave).forEach(function (l) {
      leaveParts(l).forEach(function (p) {
        if (weekOff(p.date)) return; // off anyway
        took[p.date] = Math.min(1, (took[p.date] || 0) + (p.part === 'full' ? 1 : 0.5));
        if (l === leave && isShopOpen(p.date, s, isClosed)) weeks[addDays(p.date, -weekday(p.date))] = true;
      });
    });
    return Object.keys(weeks).sort().map(function (from) {
      var offs = 0;
      for (var i = 0; i < 7; i++) { var d = addDays(from, i); if (isShopOpen(d, s, isClosed)) offs += weekOff(d) ? 1 : took[d] || 0; }
      return { from: from, to: addDays(from, 6), offs: offs };
    }).filter(function (w) { return w.offs > cap; });
  }

  // ---------- one day for one staff member ----------
  /*
   * ctx = {
   *   staff: { joiningDate, lastWorkingDay, status, shiftStart, shiftEnd, weekOffDay, attendanceFrom, pausedFrom, pauses: [{ from, to }] },
   *   settings, closures,
   *   applications: [{ id, from, to, duration, half, status, appliedAt(ms), waived, countAs ('uninformed': the owner's choice), lateDates, capDates, awayDates }],
   *   attendance: { 'YYYY-MM-DD': { inAt(ms), outAt(ms), ownerStatus, ownerNote } },
   *   ownerAway: { 'YYYY-MM-DD': { part: 'full'|'first'|'second', staffOk } },   // the owner's own leave
   *   manualLeaves: [{ date, type: 'informed'|'uninformed', duration: 'full'|'half' }],  // v1.9 log
   *   nowMs
   * }
   * Returns { date, status, parts: [{ kind, days }], flags, source, label, tracked }
   *   status: na | closed | off | present | half | leave | absent | pending | upcoming
   */
  // How much of a leave falls on a day the owner is away and staff may not take leave. Only where the person was
  // warned and still asked (awayDates), and while the owner's leave stands
  function awayPart(a, iso, ownerAway) {
    if (a.app.waived || a.app.countAs || a.app.status === 'rejected' || (a.app.awayDates || []).indexOf(iso) < 0) return 0;
    return awayHit(a.part, (ownerAway || {})[iso]);
  }
  // How much of a day (part: full, first, second) falls in an absence of the owner on which staff may not be away
  function awayHit(part, o) {
    if (!o || o.staffOk) return 0;
    if (part === 'full') return o.part === 'full' ? 1 : 0.5;
    return o.part === 'full' || o.part === part ? 0.5 : 0;
  }
  // The days of a leave as parts of a day
  function leaveCut(a, days) {
    var away = Math.min(days, a.awayDays || 0), out = [];
    if (away) out.push({ kind: 'away', days: away });
    if (days > away) out.push({ kind: a.penalty ? 'uninformed' : 'informed', days: days - away });
    return out;
  }
  function prepare(ctx) {
    if (ctx.__prepared) return ctx;
    var s = settingsOf(ctx.settings);
    var isClosed = closureTest(ctx.closures);
    var staff = ctx.staff || {};
    var byDate = {};
    (ctx.applications || []).forEach(function (a) {
      if (!a || a.status === 'cancelled') return;
      var cls = classifyLeave(a, +a.appliedAt || 0, staff, s, isClosed);
      // The server classifies every application once, when it arrives, with the shift and
      // closures known at that moment. That verdict is kept so a later shift edit cannot
      // turn an on-time application into a late one (or the other way round).
      var fixed = Array.isArray(a.lateDates) ? a.lateDates : null;
      // Days this request is over the daily leave limit (worked out by the server)
      var capped = Array.isArray(a.capDates) ? a.capDates : [];
      cls.days.forEach(function (d) {
        if (!d.working) return;
        var late = fixed ? fixed.indexOf(d.date) >= 0 : d.late;
        var over = capped.indexOf(d.date) >= 0;
        (byDate[d.date] = byDate[d.date] || []).push({ app: a, part: d.part, late: late, over: over, penalty: a.countAs === 'uninformed' || ((late || over) && !a.waived), deadline: d.deadline });
      });
    });
    Object.keys(byDate).forEach(function (iso) { byDate[iso].forEach(function (a) { a.awayDays = awayPart(a, iso, ctx.ownerAway); }); });
    var manual = {};
    (ctx.manualLeaves || []).forEach(function (l) { if (l && l.date) (manual[l.date] = manual[l.date] || []).push(l); });
    return {
      __prepared: true, s: s, isClosed: isClosed, staff: staff, appsByDate: byDate, manual: manual,
      attendance: ctx.attendance || {}, nowMs: ctx.nowMs == null ? Date.now() : ctx.nowMs
    };
  }

  /*
   * From when a check-out counts as a half day and as a full day (ms), both with 10 minutes' grace.
   * Half day: the middle of the hours the owner assigned, the same clock time whenever they came in (but
   * nobody earns it with under 2 hours of work, or a quarter of a short shift). Full day: the end of the
   * shift, or all of its hours, and at least half of them worked. With a half-day leave only the other
   * half is expected, to its end.
   * moving: a check-out from version 96 or before, which said "half of the hours after the check-in".
   * Those days keep what the person was told.
   */
  var EARLY_OUT_GRACE_MIN = 10;
  function dayMarks(iso, inAt, sh, off, tz, moving) {
    var mid = Math.round((sh.startMin + sh.endMin) / 2);
    var from = off === 'first' ? mid : sh.startMin, to = off === 'second' ? mid : sh.endMin;
    var len = (to - from) * MIN, grace = EARLY_OUT_GRACE_MIN * MIN, halfDone = inAt + len / 2;
    var half = moving ? halfDone : Math.max(atLocal(iso, off ? to : mid, tz), inAt + Math.min(120 * MIN, len / 4));
    var full = Math.max(half, halfDone, Math.min(atLocal(iso, to, tz), inAt + len));
    return { halfAt: half - grace, fullAt: full - grace, halfFrom: half, fullFrom: full }; // ...From: what people are told
  }

  /*
   * When a phone reminds its staff member, for the coming `days` days: [{ date, what, at (ms), mark (ms) }].
   * what: 'in' (want.lead minutes before their work starts), 'out' (5 minutes before it ends) and 'late'
   * (15 minutes after, still not checked out). mark: when that work starts or ends. ctx as for evaluateDay; its
   * attendance also says isIn and isOut, which count a photo the owner has not turned down.
   * want: { in, out, absent: bool, lead }. absent: the work is over and they never came
   * (days: how much of the day that is)
   */
  function reminders(ctx0, want, days) {
    var ctx = prepare(ctx0), s = ctx.s, staff = ctx.staff, tz = s.tzOffsetMin, out = [];
    var t = localDateOf(ctx.nowMs, tz), sh = shiftOf(staff, s), mid = Math.round((sh.startMin + sh.endMin) / 2);
    var weekOff = staff.weekOffDay != null && staff.weekOffDay !== '' ? +staff.weekOffDay : -1;
    for (var i = 0, iso = t; i < days; i++, iso = addDays(iso, 1)) {
      var att = ctx.attendance[iso] || {};
      if (att.ownerStatus || !isISODate(staff.attendanceFrom) || iso < staff.attendanceFrom) continue;
      if (staff.status === 'exited' || (isISODate(staff.joiningDate) && iso < staff.joiningDate) || (staff.pausedFrom && iso >= staff.pausedFrom)) continue;
      var off = {};
      (ctx.appsByDate[iso] || []).forEach(function (a) { if (a.app.status !== 'rejected') off[a.part] = true; });
      if (off.full || (off.first && off.second)) off = { all: true };
      var add = function (what, at, mark) { if (at > ctx.nowMs && localDateOf(at, tz) === iso) out.push({ date: iso, what: what, at: at, mark: mark }); };
      var from = atLocal(iso, off.first ? mid : sh.startMin, tz), to = atLocal(iso, off.second ? mid : sh.endMin, tz);
      if (!att.isIn && !off.all && weekOff !== weekday(iso) && isShopOpen(iso, s, ctx.isClosed)) {
        if (want.in) add('in', from - (want.lead || 0) * MIN, from);
        if (want.absent) {
          add('absent', to, to);
          if (out.length && out[out.length - 1].what === 'absent') out[out.length - 1].days = off.first || off.second ? 0.5 : 1;
        }
      }
      // only once they are in: the check-in is made on this phone, which then sets it
      if (want.out && att.isIn && !att.isOut) { add('out', to - 5 * MIN, to); add('late', to + 15 * MIN, to); }
    }
    return out;
  }

  function evaluateDay(iso, ctx0) {
    var ctx = prepare(ctx0), s = ctx.s, staff = ctx.staff;
    var day = { date: iso, status: 'present', parts: [], flags: {}, source: 'auto', label: '', tracked: false, inAt: null, outAt: null };
    var exited = staff.status === 'exited' && isISODate(staff.lastWorkingDay);
    if ((isISODate(staff.joiningDate) && iso < staff.joiningDate) || (exited && iso > staff.lastWorkingDay)) {
      day.status = 'na'; day.label = 'Not employed'; return day;
    }
    var att = ctx.attendance[iso] || {};
    // A check-out keeps the shift it was made under, so changing someone's hours later never changes a past day
    var sh = shiftOf(att.shift ? { shiftStart: att.shift.start, shiftEnd: att.shift.end } : staff, s);
    var mid = Math.round((sh.startMin + sh.endMin) / 2);
    var inAt = +att.inAt || 0, outAt = +att.outAt || 0;
    day.inAt = inAt || null; day.outAt = outAt || null;

    var apps = ctx.appsByDate[iso] || [];
    var active = apps.filter(function (a) { return a.app.status !== 'rejected'; });
    var rejected = apps.filter(function (a) { return a.app.status === 'rejected'; });
    var take = function (a, days) { day.parts = day.parts.concat(leaveCut(a, days)); };
    if (active.length) day.leaveId = active[0].app.id; else if (rejected.length) day.leaveId = rejected[0].app.id;
    var firstHalfOff = active.some(function (a) { return a.part === 'first'; });
    var secondHalfOff = active.some(function (a) { return a.part === 'second'; });

    // Flags (owner decides what to do with them)
    if (inAt) {
      var expectIn = firstHalfOff ? mid : sh.startMin;
      var inMin = localDateOf(inAt, s.tzOffsetMin) === iso ? localMinOf(inAt, s.tzOffsetMin) : 0;
      if (inMin > expectIn + graceOn(s, iso)) day.flags.lateMin = inMin - expectIn;
      if (outAt) {
        var expectOut = secondHalfOff ? mid : sh.endMin;
        var outMin = localDateOf(outAt, s.tzOffsetMin) === iso ? localMinOf(outAt, s.tzOffsetMin) : 24 * 60;
        if (outMin < expectOut) day.flags.earlyMin = expectOut - outMin;
        day.workedMin = Math.max(0, Math.round((outAt - inAt) / MIN));
      } else if (ctx.nowMs > atLocal(iso, sh.endMin, s.tzOffsetMin) + s.missingOutGraceMin * MIN) {
        day.flags.missingOut = true;
      }
    }

    if (att.waiting && !att.ownerStatus) day.flags.waiting = true; // a photo the owner has not answered yet

    // 1) Owner correction always wins
    if (att.ownerStatus && OVERRIDES[att.ownerStatus]) {
      var o = OVERRIDES[att.ownerStatus];
      day.source = 'owner'; day.note = att.ownerNote || '';
      day.parts = o.parts.map(function (p) { return { kind: p.kind, days: p.days }; });
      if (att.ownerStatus === 'off') return mark(day, 'off', o.label);
      if (att.ownerStatus === 'present') return mark(day, 'present', o.label);
      return mark(day, day.parts[0].days === 1 ? 'leave' : 'half', o.label);
    }

    // 2) Shop closed (weekly closed day or owner-marked closure): nothing counted
    if (!isShopOpen(iso, s, ctx.isClosed)) return mark(day, 'closed', ctx.isClosed(iso) ? 'Shop closed' : 'Shop not open');

    // 3) Leave the owner logged by hand (v1.9 Leaves tab)
    var man = ctx.manual[iso];
    if (man && man.length) {
      day.source = 'manual';
      man.forEach(function (l) { day.parts.push({ kind: l.type === 'uninformed' ? 'uninformed' : 'informed', days: l.duration === 'half' ? 0.5 : 1 }); });
      return mark(day, totalOf(day) >= 1 ? 'leave' : 'half', 'Logged by owner');
    }

    // Days the plan did not cover them (Directory.syncAll) are not absences: they could not check in
    var paused = (staff.pausedFrom && iso >= staff.pausedFrom) || (staff.pauses || []).some(function (p) { return iso >= p.from && iso <= p.to; });
    var tracked = isISODate(staff.attendanceFrom) && iso >= staff.attendanceFrom && !paused;
    day.tracked = tracked;
    var dayStart = atLocal(iso, sh.startMin, s.tzOffsetMin);
    var dayEnd = atLocal(iso, sh.endMin, s.tzOffsetMin);

    // 4) Fixed weekly off (tracked days only; before that the owner logged offs by hand): an informed off unless they came in
    if (tracked && !inAt && staff.weekOffDay != null && staff.weekOffDay !== '' && +staff.weekOffDay === weekday(iso)) {
      if (ctx.nowMs < dayStart) return mark(day, 'upcoming', 'Weekly off');
      day.parts.push({ kind: 'informed', days: 1 });
      return mark(day, 'leave', 'Weekly off');
    }

    // 5) Came in: present, or a half-day leave if one was applied. Leaving early (day.cut) makes it a half
    // day or absent, but only for a check-out with its shift: older apps did not warn before the check-out.
    if (inAt) {
      var half = active.filter(function (a) { return a.part !== 'full'; })[0];
      var whole = active.filter(function (a) { return a.part === 'full'; })[0];
      var weekOff = staff.weekOffDay != null && staff.weekOffDay !== '' && +staff.weekOffDay === weekday(iso);
      if (half) take(half, 0.5);
      if (tracked && !(firstHalfOff && secondHalfOff)) {
        var m = dayMarks(iso, inAt, sh, half ? half.part : null, s.tzOffsetMin, outAt && att.shift && !att.shift.fixed);
        day.halfAt = m.halfAt; day.fullAt = m.fullAt; day.halfFrom = m.halfFrom; day.fullFrom = m.fullFrom;
        if (outAt && att.shift) day.cut = half ? (outAt < m.halfAt ? 0.5 : 0) : outAt < m.halfAt ? 1 : outAt < m.fullAt ? 0.5 : 0;
      }
      if (day.cut) {
        // someone who was off anyway loses no more than that day off
        if (whole) take(whole, day.cut); else day.parts.push({ kind: weekOff ? 'informed' : 'uninformed', days: day.cut });
        if (half) return mark(day, 'leave', 'Half day leave, left early');
        if (day.cut === 0.5) return mark(day, 'half', 'Half day, left early');
        return mark(day, whole || weekOff ? 'leave' : 'absent', 'Absent, left early');
      }
      // The day is over and they never checked out: how long they worked is not known, so the owner says what it counts as
      if (tracked && !outAt && !att.waiting && ctx.nowMs >= atLocal(iso, 24 * 60, s.tzOffsetMin)) { day.flags.decide = true; return mark(day, half ? 'half' : 'present', 'No check-out'); }
      return half ? mark(day, 'half', 'Half day leave') : mark(day, 'present', 'Present');
    }

    // 6) Not in (yet)
    if (ctx.nowMs < dayStart) return mark(day, 'upcoming', active.length ? (active[0].part === 'full' ? 'Leave applied' : 'Half day applied') : '');
    if (tracked && ctx.nowMs < dayEnd) return mark(day, 'pending', active.length ? 'On leave today' : 'Not checked in');

    if (active.length) {
      var full = active.filter(function (a) { return a.part === 'full'; })[0];
      if (full) { take(full, 1); return mark(day, 'leave', full.over && full.penalty ? 'Leave, over the daily limit' : 'Leave'); }
      take(active[0], 0.5);
      // Both halves applied for, one by one: a whole day's leave
      var other = active.filter(function (a) { return a.part !== active[0].part; })[0];
      if (other) { take(other, 0.5); return mark(day, 'leave', 'Leave'); }
      if (!tracked) return mark(day, 'half', 'Half day leave');
      // Applied for half a day but did not come at all: the other half is uninformed
      day.parts.push({ kind: 'uninformed', days: 0.5 });
      return mark(day, 'leave', 'Half day applied, did not come');
    }
    if (!tracked) return mark(day, 'present', ''); // before app attendance began: v1.9 behaviour
    day.parts.push({ kind: 'uninformed', days: 1 });
    return mark(day, 'absent', rejected.length ? 'Leave rejected, absent' : 'Absent, no leave applied');
  }

  function totalOf(day) { return day.parts.reduce(function (t, p) { return t + p.days; }, 0); }
  function mark(day, status, label) { day.status = status; day.label = label; return day; }

  /*
   * The late rule, day after day in order. run: { month, all, group }: the lates so far this calendar month, and the
   * days late since the last half day. Only a day that counts as worked in full is counted: a leave, a half day, a
   * weekly off they worked, a day the owner set (Present excuses it) or has yet to decide is not, so no day is ever
   * cut twice.
   * Sets day.lateNo and day.lateOf ("late 2 of 3") and day.lateAll. The last one also gets day.lateDone and
   * day.lateFor: the day that became the half day (day.lateHalf), which is the first of them, so that nobody comes
   * later still because "today is a half day anyway". A first day whose salary was saved by then is passed over.
   */
  function markLate(day, ctx, run) {
    var ym = day.date.slice(0, 7), rule = lateRuleOn(ctx.s, day.date), off = ctx.staff.weekOffDay;
    if (run.month !== ym || !rule) { run.month = ym; run.all = 0; run.group = []; }
    if (!rule || !day.flags.lateMin || !day.tracked || day.source !== 'auto' || day.status !== 'present' || day.parts.length || day.flags.decide) return;
    if (off != null && off !== '' && +off === weekday(day.date)) return;
    run.group.push(day);
    day.lateNo = run.group.length; day.lateOf = rule.n; day.lateAll = ++run.all;
    if (run.group.length < rule.n) return;
    // ponytail: a salary deleted and worked out again after a later one was saved can move the half day; keep the
    // chosen day in the database if that ever happens to someone
    var paid = function (d) { return (ctx.staff.settled || []).some(function (p) { return p.from <= d.date && p.to >= d.date && p.at < day.inAt; }); };
    var half = run.group.filter(function (d) { return !paid(d); })[0] || run.group[0];
    run.group = []; day.lateNo = rule.n; day.lateDone = true; day.lateFor = half.date;
    half.lateHalf = true;
    half.parts.push({ kind: 'informed', days: 0.5 });
    mark(half, 'half', 'Half day, late too often');
  }

  // The last day whose attendance the late rule needs for a range that ends on `to`: a later late in the same month
  // can make an earlier day the half day
  function lateUntil(settings, to) {
    if (!settingsOf(settings).lateRule.some(function (r) { return r.n && r.from <= to; })) return to;
    var p = to.split('-'); return isoOfUTC(Date.UTC(+p[0], +p[1], 0));
  }

  /*
   * Evaluate an inclusive date range for one staff member and total it up in the
   * shape the salary calculation already takes (full/half counts per kind; awayFull and awayHalf only when there are any).
   * The late rule needs the attendance of the whole of the first and the last month as well.
   */
  function evaluateRange(from, to, ctx0) {
    var ctx = prepare(ctx0);
    var days = [], run = {}, d, g, end = lateUntil(ctx.s, to);
    var beside = function (a, b) { for (var x = a; x < b; x = addDays(x, 1)) if ((ctx.attendance[x] || {}).inAt) markLate(evaluateDay(x, ctx), ctx, run); };
    if (ctx.s.lateRule.length) beside(from.slice(0, 8) + '01', from);
    for (d = from, g = 0; d <= to && g < 400; d = addDays(d, 1), g++) { var x = evaluateDay(d, ctx); markLate(x, ctx, run); days.push(x); }
    if (end > to) beside(addDays(to, 1), addDays(end, 1));
    var c = { informedFull: 0, informedHalf: 0, uninformedFull: 0, uninformedHalf: 0 };
    var stats = { present: 0, leave: 0, half: 0, absent: 0, closed: 0, off: 0, pending: 0, upcoming: 0, na: 0, late: 0, lateHalf: 0, earlyExit: 0, missingOut: 0, waiting: 0, decide: 0 };
    days.forEach(function (day) {
      stats[day.status] = (stats[day.status] || 0) + 1;
      if (day.flags.lateMin) stats.late++;
      if (day.lateHalf) stats.lateHalf++;
      if (day.flags.earlyMin) stats.earlyExit++;
      if (day.flags.missingOut) stats.missingOut++;
      if (day.flags.waiting) stats.waiting++;
      if (day.flags.decide) stats.decide++;
      day.parts.forEach(function (p) { var k = p.kind + (p.days === 1 ? 'Full' : 'Half'); c[k] = (c[k] || 0) + 1; });
    });
    var informedDays = c.informedFull + c.informedHalf * 0.5;
    var uninformedDays = c.uninformedFull + c.uninformedHalf * 0.5;
    var awayDays = (c.awayFull || 0) + (c.awayHalf || 0) * 0.5;
    return { days: days, counts: c, stats: stats, informedDays: informedDays, uninformedDays: uninformedDays, awayDays: awayDays, totalLeaveDays: informedDays + uninformedDays + awayDays };
  }

  // One request, day by day, as it counts: [{ date, kind, days, why }]. why: 'away', 'late', 'full' (daily limit),
  // 'set' (the owner chose it) or 'ok'
  function leaveAs(app, ctx0) {
    var by = prepare(Object.assign({}, ctx0, { applications: [app] })).appsByDate, out = [];
    Object.keys(by).sort().forEach(function (iso) {
      by[iso].forEach(function (a) {
        leaveCut(a, a.part === 'full' ? 1 : 0.5).forEach(function (p) {
          out.push({ date: iso, kind: p.kind, days: p.days, why: p.kind === 'away' ? 'away' : app.countAs || app.waived ? 'set' : a.late ? 'late' : a.over ? 'full' : 'ok' });
        });
      });
    });
    return out;
  }

  /*
   * What staying away on a day counts as by the rule book: { status (an OVERRIDES key), why }. days: 1 or 0.5.
   * why: 'away', 'set' (the owner chose it), 'late' (applied too late), 'full' (daily limit), 'rejected', 'none' (no leave asked), 'off' or 'ok'
   */
  function byRuleBook(iso, days, ctx0) {
    var ctx = prepare(ctx0), off = ctx.staff.weekOffDay, apps = ctx.appsByDate[iso] || [];
    var a = apps.filter(function (x) { return x.app.status !== 'rejected'; })[0], kind, why;
    if (a) {
      kind = a.awayDays ? 'away' : a.penalty ? 'uninformed' : 'informed';
      why = a.awayDays ? 'away' : a.app.countAs || a.app.waived ? 'set' : !a.penalty ? 'ok' : a.late ? 'late' : 'full';
    } else if (off != null && off !== '' && +off === weekday(iso)) { kind = 'informed'; why = 'off'; }
    else { kind = 'uninformed'; why = apps.length ? 'rejected' : 'none'; }
    return { status: (days === 1 ? 'leave_' : 'half_') + kind, why: why };
  }

  // ---------- what people type: names, mobile numbers, emails ----------
  // Each check takes what was typed and returns { value } (cleaned, ready to save) or
  // { error, vars } (an English message the app translates). Empty input gives opts.empty as the
  // error, or { value: '' } when opts.optional. The security rules check the same shapes.
  function done(value) { return { value: value, error: '' }; }
  function fail(error, vars) { return { value: null, error: error, vars: vars }; }
  function blank(s, opts) {
    return s ? null : (opts && opts.optional ? done('') : fail((opts && opts.empty) || 'This cannot be empty.'));
  }
  function tidy(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  // A person's name: letters of any script (Hindi too), with spaces, dots, apostrophes, hyphens and "/" (S/O, D/O)
  function checkName(s, opts) {
    s = tidy(s); var max = (opts && opts.max) || 60;
    var b = blank(s, opts); if (b) return b;
    if (/\d/.test(s)) return fail('A name cannot have numbers in it.');
    if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’\/-]*$/u.test(s)) return fail('Use letters only in a name. Spaces, dots and hyphens are fine.');
    if (s.replace(/[^\p{L}\p{M}]/gu, '').length < 2) return fail('Enter the full name, at least 2 letters.');
    if (s.length > max) return fail('Keep the name under {n} letters.', { n: max });
    return done(s);
  }
  // A shop or business name: letters and numbers with simple marks (& . , ' - ( ) / + #)
  function checkBusinessName(s, opts) {
    s = tidy(s); var max = (opts && opts.max) || 80;
    var b = blank(s, opts); if (b) return b;
    if (!/^[\p{L}\p{M}\p{N} &.,'’()\/+#-]+$/u.test(s)) return fail('Use letters, numbers and simple marks like & . - in the name.');
    if (!/\p{L}/u.test(s) || s.length < 2) return fail('Enter the full name, at least 2 characters.');
    if (s.length > max) return fail('Keep the name under {n} characters.', { n: max });
    return done(s);
  }
  // An Indian mobile number: 10 digits starting 6-9. +91, 91 or 0 in front, spaces and dashes are taken out.
  function checkPhone(s, opts) {
    s = String(s == null ? '' : s).trim();
    var b = blank(s, opts); if (b) return b;
    if (/[^\d\s()+-]/.test(s)) return fail('A mobile number has digits only.');
    var d = s.replace(/\D/g, '');
    if (d.length === 12 && d.slice(0, 2) === '91') d = d.slice(2);
    else if (d.length === 11 && d[0] === '0') d = d.slice(1);
    if (d.length !== 10) return fail('A mobile number has 10 digits. This one has {n}.', { n: d.length });
    if (!/^[6-9]/.test(d)) return fail('A mobile number starts with 6, 7, 8 or 9.');
    if (/^(\d)\1{9}$/.test(d)) return fail('Check the number: all its digits are the same.');
    return done(d);
  }
  // An email address, kept in lower case. Common slips in gmail.com are caught.
  var MAIL_SLIPS = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com',
    'gmail.cm': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.in': 'gmail.com', 'gmailcom': 'gmail.com' };
  function checkEmail(s, opts) {
    s = String(s == null ? '' : s).trim().toLowerCase();
    var b = blank(s, opts); if (b) return b;
    if (/\s/.test(s)) return fail('An email cannot have spaces in it.');
    var at = s.split('@');
    if (at.length !== 2 || !at[0] || !at[1]) return fail('An email has one @, like name@gmail.com.');
    if (MAIL_SLIPS[at[1]]) return fail('Did you mean {email}?', { email: at[0] + '@' + MAIL_SLIPS[at[1]] });
    if (s.length > 120 || !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s) || /\.\.|^\.|\.@/.test(s)) {
      return fail('Check the email. It should look like name@gmail.com.');
    }
    return done(s);
  }

  // Days a check-in photo is kept. 90 was the default until 27 Dec 2026, stored in every business, so it counts as
  // "not chosen"; the owner's list of choices leaves it out (Owner, SHOP.photos).
  function photoDays(s) { var n = (s || {}).selfieDays; return !n || n === 90 ? 45 : Math.min(365, n); }

  return {
    photoDays: photoDays,
    checkName: checkName, checkBusinessName: checkBusinessName, checkPhone: checkPhone, checkEmail: checkEmail,
    DEFAULTS: DEFAULTS, OVERRIDES: OVERRIDES, PLANS: PLANS, PRICES: PRICES, FEATURES: FEATURES, packages: packages, packageOf: packageOf, planHas: planHas, planRank: planRank, planTier: planTier, planBlocks: planBlocks,
    settingsOf: settingsOf, lateRuleOn: lateRuleOn, graceOn: graceOn, withLateRule: withLateRule, hmToMin: hmToMin, minToHM: minToHM, addDays: addDays, weekday: weekday,
    daysBetween: daysBetween, localDateOf: localDateOf, localMinOf: localMinOf, atLocal: atLocal,
    shiftOf: shiftOf, partStartMs: partStartMs, noticeDeadline: noticeDeadline,
    leaveParts: leaveParts, classifyLeave: classifyLeave, capRanking: capRanking, capFull: capFull, weekOver: weekOver,
    evaluateDay: evaluateDay, evaluateRange: evaluateRange, lateUntil: lateUntil, byRuleBook: byRuleBook, leaveAs: leaveAs, awayHit: awayHit, reminders: reminders
  };
});
