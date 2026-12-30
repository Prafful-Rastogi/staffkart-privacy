/*
 * salary.js — Pure salary calculation engine.
 * No DOM, no storage. Works in both the browser (window.Salary) and Node (module.exports)
 * so the math can be unit-tested headlessly.
 *
 * Policy (from STAFF SALARY & OFF POLICY):
 *   1. 30-day base always. perDay = monthlySalary / 30.
 *   2. 4 free offs/month (week-offs + informed leaves both count).
 *   3. Unused offs paid at single per-day rate.
 *   4. Zero offs all month -> 4 offs paid at DOUBLE rate (8 days). Any off cancels the double.
 *   5. Leaves beyond 4 -> cut. ALL leave counts (informed + uninformed, half = 0.5):
 *        up to 6 leaves: each leave over 4 = 1 day cut;
 *        over 6: the 4 paid offs drop by 2 per extra leave (7 leaves -> 2 offs left -> 5 days cut);
 *        8 or more: no paid offs, every leave day is cut (8 leaves -> 8 days).
 *   6. Uninformed (bina bataye) leave -> 2x cut on top (half-day = 1 day, full-day = 2 days).
 *   - Pay date is 10 days after the 30-day attendance window ends ("10-day advance").
 *   - First month prorated from joining date; exit settles to last working day & clears dues.
 *   - Section 10: no proper 1-month notice/handover -> pending salary withheld.
 *   7. Optional variable pay (from version 1.15): `monthlySalary` is the FIXED
 *      part and the only one attendance touches. The variable part is earned against a
 *      monthly target, set aside, and handed over every 3, 6 or 12 months once a full
 *      year has been served (see VARIABLE PAY below).
 *
 * Chosen leave model (user-confirmed "Shared quota + 2x penalty", 4/6/8 rule added Dec 2026):
 *   - All leaves (informed + uninformed) share the 4 free offs and the 6/8 thresholds.
 *   - Uninformed offs: 2x per-day cut each (always), on top of the shared-quota cut.
 *   - Unused/no-leave bonus is based on TOTAL offs (informed + uninformed): taking any
 *     leave reduces the unused pool; 0 total offs => double bonus.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Salary = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MS_DAY = 24 * 60 * 60 * 1000;
  var QUOTA = 4;            // free offs per month
  var PAY_GAP_DAYS = 10;    // pay date is 10 days after the period ends
  var BASE_DAYS = 30;       // salary is always on a 30-day base
  var OFFS_CUT_START = 6;   // past this many leaves, paid offs start being taken away
  var OFFS_GONE_AT = 8;     // at this many leaves, no paid offs are left

  /*
   * Paid-off allowance for a period with `total` leave days (informed + uninformed).
   * Returns { allowance, paid, unpaid } in days. Example with 4 / 6 / 8:
   *   5 -> unpaid 1 · 6 -> 2 · 6.5 -> 3.5 · 7 -> 5 · 8 -> 8 · 9 -> 9.
   * goneAt <= cutStart switches the wash-out off (each leave over the quota = 1 day).
   */
  function offsBreakdown(total, quota, cutStart, goneAt) {
    total = Math.max(0, total); quota = Math.max(0, quota);
    var start = Math.max(cutStart, quota);
    var allowance = quota;
    if (goneAt > start) {
      if (total >= goneAt) allowance = 0;
      else if (total > start) allowance = quota * (goneAt - total) / (goneAt - start);
    }
    allowance = round2(allowance);
    return { allowance: allowance, paid: round2(Math.min(total, allowance)), unpaid: round2(Math.max(0, total - allowance)) };
  }

  function round2(n) {
    if (!isFinite(n)) return 0;
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  // ---- Date helpers (operate on 'YYYY-MM-DD' strings, no timezone surprises) ----
  function parseISO(iso) {
    if (!iso) return null;
    var p = String(iso).split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function toISO(d) {
    return d.getUTCFullYear() + '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(d.getUTCDate()).padStart(2, '0');
  }
  function addDays(iso, n) {
    var d = parseISO(iso);
    d.setUTCDate(d.getUTCDate() + n);
    return toISO(d);
  }
  // inclusive day count between two ISO dates (a..b), >=0
  function daysInclusive(aISO, bISO) {
    var a = parseISO(aISO), b = parseISO(bISO);
    if (!a || !b) return 0;
    return Math.floor((b - a) / MS_DAY) + 1;
  }

  /*
   * Derive the 30-day attendance window for a given pay date.
   * periodEnd = payDate - 10 days; periodStart = periodEnd - 30 days.
   * e.g. payDate 2026-06-01 -> end 2026-05-22, start 2026-04-22.
   */
  function derivePeriod(payDateISO) {
    var end = addDays(payDateISO, -PAY_GAP_DAYS);
    var start = addDays(end, -(BASE_DAYS - 1)); // 30 inclusive days
    return { periodStart: start, periodEnd: end, payDate: payDateISO };
  }

  function ymdISO(y, monthIndex, day) {
    return toISO(new Date(Date.UTC(y, monthIndex, day)));
  }

  /*
   * Find the normal pay date (on the employee's payable day) whose 30-day cycle
   * CONTAINS the given date. Used for exit settlement so the final salary prorates the
   * open cycle (cycle start -> last working day) instead of inventing a new window that
   * overlaps an already-paid cycle.
   */
  function payDateForCycleContaining(dateISO, payableDay) {
    payableDay = Math.min(payableDay || 10, 28);
    var d = parseISO(dateISO);
    var base = d.getUTCFullYear() * 12 + d.getUTCMonth();
    var fallback = null;
    for (var k = -1; k <= 2; k++) {
      var y = Math.floor((base + k) / 12);
      var mo = ((base + k) % 12 + 12) % 12;
      var pay = ymdISO(y, mo, payableDay);
      var per = derivePeriod(pay);
      if (dateISO >= per.periodStart && dateISO <= per.periodEnd) return pay;
      // gap-day fallback: earliest upcoming cycle that ends on/after the date
      if (per.periodEnd >= dateISO && (!fallback || per.periodEnd < derivePeriod(fallback).periodEnd)) fallback = pay;
    }
    return fallback || addDays(dateISO, PAY_GAP_DAYS);
  }

  /*
   * Is the salary on this pay date the final settlement of someone whose last working day is
   * `lastDayISO`? A salary month settles the days after the previous month's period up to the end
   * of its own: the 30-day periods skip a day after 31-day months and overlap after February, and
   * counted this way every last working day falls in exactly one month.
   */
  function isFinalPay(lastDayISO, payDateISO) {
    if (!lastDayISO || !payDateISO) return false;
    var p = String(payDateISO).split('-');
    var prevPay = ymdISO(+p[0], +p[1] - 2, Math.min(+p[2], 28)); // same day, a month earlier
    return lastDayISO > derivePeriod(prevPay).periodEnd && lastDayISO <= derivePeriod(payDateISO).periodEnd;
  }

  /*
   * How many days the employee is actually paid for in a period.
   * Full month = 30. First month prorates from joining date; exit prorates to last working day.
   * Returns { workedDays, partial, reason }.
   */
  function workedDaysFor(opts) {
    var pStart = opts.periodStart, pEnd = opts.periodEnd;
    var joining = opts.joiningDate || null;
    var lastDay = opts.lastWorkingDay || null;

    var effStart = pStart, effEnd = pEnd, reason = '';
    // First month: started after the period began
    if (joining && parseISO(joining) > parseISO(pStart)) {
      if (parseISO(joining) > parseISO(pEnd)) {
        return { workedDays: 0, partial: true, reason: 'Joined after this period' };
      }
      effStart = joining;
      reason = 'First month (from joining)';
    }
    // Exit: last working day before the period ends
    if (lastDay && parseISO(lastDay) < parseISO(pEnd)) {
      if (parseISO(lastDay) < parseISO(effStart)) {
        return { workedDays: 0, partial: true, reason: 'Left before this period' };
      }
      effEnd = lastDay;
      reason = reason ? 'First & exit month' : 'Exit month (to last working day)';
    }
    var span = daysInclusive(effStart, effEnd);
    var workedDays = Math.min(BASE_DAYS, Math.max(0, span));
    var partial = workedDays < BASE_DAYS;
    return { workedDays: workedDays, partial: partial, reason: partial ? reason : '' };
  }

  /*
   * Main salary calculation.
   * input = {
   *   monthlySalary, workedDays (default 30),
   *   informedDays, uninformedDays,          // leave in DAYS (half = 0.5)
   *   awayDays,                              // leave taken although the owner was away
   *   applyBonus (default true),             // unused-leave reward on/off (off for partial months)
   *   advanceBroughtForward, advanceTakenThisMonth, advanceAdjustThisMonth,
   *   isExit (bool), noticeProper (bool)     // exit settlement / Section 10
   * }
   */
  function calculate(input) {
    // Editable policy — falls back to the documented defaults if not provided.
    var p = input.policy || {};
    var quota = p.freeOffs != null ? num(p.freeOffs) : QUOTA;             // free offs/month
    var noLeaveMult = p.noLeaveMultiplier != null ? num(p.noLeaveMultiplier) : 2; // reward × when 0 offs
    var unusedRate = p.unusedRate != null ? num(p.unusedRate) : 1;        // reward × per unused off
    var overLimitRate = p.overLimitRate != null ? num(p.overLimitRate) : 1; // cut × per informed off over quota
    var uninformedRate = p.uninformedRate != null ? num(p.uninformedRate) : 2; // cut × per uninformed day
    var awayRate = p.ownerAwayRate != null ? num(p.ownerAwayRate) : 1.5; // cut × per leave day taken while the owner is away
    var cutStart = p.offsCutStart != null ? num(p.offsCutStart) : OFFS_CUT_START;
    var goneAt = p.offsGoneAt != null ? num(p.offsGoneAt) : OFFS_GONE_AT;

    var monthly = num(input.monthlySalary);
    var perDay = round2(monthly / BASE_DAYS);
    var workedDays = input.workedDays == null ? BASE_DAYS : num(input.workedDays);
    var informed = Math.max(0, num(input.informedDays));
    var uninformed = Math.max(0, num(input.uninformedDays));
    var away = Math.max(0, num(input.awayDays));
    var totalOffs = round2(informed + uninformed); // what the free offs are used up by
    var allOffs = round2(totalOffs + away);        // what the rewards look at: a leave is a leave
    var applyBonus = input.applyBonus !== false;

    var baseSalary = round2(perDay * workedDays);

    // --- Unused / no-leave bonus (based on total offs) ---
    var unusedBonus = 0, bonusType = 'none';
    if (applyBonus) {
      if (allOffs === 0) {
        unusedBonus = round2(perDay * quota * noLeaveMult); // no-leave reward
        bonusType = 'double';
      } else if (allOffs < quota) {
        unusedBonus = round2(perDay * (quota - allOffs) * unusedRate); // unused reward
        bonusType = 'single';
      }
    }

    // --- Leaves beyond the free offs (all leave counts) with the 6/8 wash-out ---
    var ob = offsBreakdown(totalOffs, quota, cutStart, goneAt);
    var informedExtra = ob.unpaid; // name kept for saved months / payslips
    var informedExtraCut = round2(informedExtra * perDay * overLimitRate);

    // --- Uninformed penalty: per-day × uninformedRate per uninformed day ---
    var uninformedPenalty = round2(uninformed * uninformedRate * perDay);

    // --- Leave taken although the owner was away: its own cut, always, and nothing else for that day ---
    var awayCut = round2(away * awayRate * perDay);

    // --- Advances ---
    var bf = num(input.advanceBroughtForward);
    var taken = num(input.advanceTakenThisMonth);
    var adjust = num(input.advanceAdjustThisMonth);
    // can't adjust more than what's outstanding
    var outstandingBefore = Math.max(0, round2(bf + taken));
    adjust = Math.min(Math.max(0, adjust), outstandingBefore);
    var carryForward = round2(outstandingBefore - adjust);

    // --- Variable pay released (earned against earlier targets, settled now) ---
    var variablePayout = round2(Math.max(0, num(input.variablePayout)));

    // --- Totals ---
    var grossEarned = round2(baseSalary + unusedBonus + variablePayout);
    var totalDeductions = round2(informedExtraCut + uninformedPenalty + awayCut + adjust);
    var netPay = round2(grossEarned - totalDeductions);

    // --- Section 10: withhold on improper exit ---
    var withheld = false, netReleased = netPay;
    if (input.isExit && input.noticeProper === false) {
      withheld = true;
      netReleased = 0;
    }

    // --- Line items for transparent UI display ---
    var lineItems = [];
    lineItems.push(item('Base pay', '+', baseSalary,
      workedDays + ' day' + (workedDays === 1 ? '' : 's') + ' × ₹' + perDay));
    if (unusedBonus > 0) {
      lineItems.push(item(
        bonusType === 'double' ? 'No-leave reward' : 'Unused-leave reward',
        '+', unusedBonus,
        bonusType === 'double'
          ? (quota + ' offs × ₹' + perDay + ' × ' + noLeaveMult)
          : (round2(quota - allOffs) + ' unused × ₹' + perDay + (unusedRate !== 1 ? ' × ' + unusedRate : ''))));
    }
    if (variablePayout > 0) {
      lineItems.push(item('Variable pay released', '+', variablePayout, input.variablePayoutDetail || 'Earned against monthly targets'));
    }
    if (informedExtraCut > 0) {
      lineItems.push(item('Leaves over ' + quota + ' free offs', '-', informedExtraCut,
        totalOffs + ' leave' + (totalOffs === 1 ? '' : 's') +
        (ob.allowance < quota ? ' → paid offs cut to ' + ob.allowance : '') +
        ' → ' + informedExtra + ' day' + (informedExtra === 1 ? '' : 's') + ' × ₹' + perDay +
        (overLimitRate !== 1 ? ' × ' + overLimitRate : '')));
    }
    if (uninformedPenalty > 0) {
      lineItems.push(item('Uninformed leave penalty', '-', uninformedPenalty,
        uninformed + ' day × ' + uninformedRate + ' × ₹' + perDay));
    }
    if (awayCut > 0) {
      lineItems.push(item('Leave while the owner was away', '-', awayCut, away + ' day × ' + awayRate + ' × ₹' + perDay));
    }
    if (adjust > 0) {
      lineItems.push(item('Advance adjusted', '-', adjust, 'Deducted from this salary'));
    }

    return {
      perDay: perDay,
      workedDays: workedDays,
      baseSalary: baseSalary,
      offs: {
        informedDays: informed,
        uninformedDays: uninformed,
        awayDays: away,
        totalOffs: totalOffs,
        freeOffsUsed: ob.paid,
        paidOffsAllowed: ob.allowance,
        informedExtra: informedExtra,
        overQuotaDays: informedExtra,
        quota: quota
      },
      unusedBonus: unusedBonus,
      bonusType: bonusType,
      variablePayout: variablePayout,
      informedExtraCut: informedExtraCut,
      uninformedPenalty: uninformedPenalty,
      awayCut: awayCut,
      advance: {
        broughtForward: round2(bf),
        takenThisMonth: round2(taken),
        adjustedThisMonth: round2(adjust),
        carryForward: carryForward
      },
      grossEarned: grossEarned,
      totalDeductions: totalDeductions,
      netPay: netPay,
      withheld: withheld,
      netReleased: round2(netReleased),
      lineItems: lineItems
    };
  }

  /* ==========================================================================
   * VARIABLE PAY
   *
   * A salary can be split in two: the fixed monthly amount and an optional variable
   * amount earned against a monthly target.
   *   - Attendance never touches the variable: per-day rate, leave cuts and the
   *     unused-off reward all work off the fixed part, so a missed day is never
   *     punished twice.
   *   - Each saved month earns its variable in proportion to the target achieved:
   *     80% of target earns 80% of that month's variable.
   *   - What is earned is not paid with that month. It is set aside and handed over
   *     every 3, 6 or 12 months, counted from the joining month.
   *   - Nothing is payable before a full year's service, and leaving without proper
   *     notice and handover forfeits whatever is still unpaid. Paid stays paid.
   * ========================================================================== */
  var PAYOUT_CYCLES = { quarterly: 3, halfYearly: 6, annual: 12 };
  var VARIABLE_MIN_TENURE_MONTHS = 12;

  // What one month's target achievement earns. `achievedPct` is 0-100.
  function variableEarned(monthlyVariable, achievedPct) {
    var v = num(monthlyVariable);
    if (v <= 0) return 0;
    var pct = Math.max(0, Math.min(100, num(achievedPct)));
    return round2(v * pct / 100);
  }

  // Whole months between two dates; a part month does not count (for the one-year rule)
  function monthsBetween(fromISO, toISO) {
    if (!fromISO || !toISO) return 0;
    var a = parseISO(fromISO), b = parseISO(toISO);
    if (!a || !b || b < a) return 0;
    var m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
    if (b.getUTCDate() < a.getUTCDate()) m -= 1;
    return Math.max(0, m);
  }

  function shiftYM(ym, months) {
    var p = String(ym).split('-');
    var total = (+p[0]) * 12 + (+p[1] - 1) + months;
    return Math.floor(total / 12) + '-' + String((total % 12) + 1).padStart(2, '0');
  }

  // The payout cycle a salary month (YYYY-MM) belongs to, counting from the joining month.
  // Quarterly with a January joiner: Jan-Mar is cycle 1, Apr-Jun cycle 2, and so on.
  function payoutCycleFor(joiningISO, salaryYM, cycleKey) {
    var len = PAYOUT_CYCLES[cycleKey] || PAYOUT_CYCLES.quarterly;
    var jm = String(joiningISO || '').slice(0, 7);
    if (!jm) return null;
    var jp = jm.split('-'), sp = String(salaryYM).split('-');
    var idx = (+sp[0] - +jp[0]) * 12 + (+sp[1] - +jp[1]);
    if (idx < 0) return null;
    var n = Math.floor(idx / len);
    return { number: n + 1, length: len, startMonth: shiftYM(jm, n * len), endMonth: shiftYM(jm, n * len + len - 1) };
  }

  // May this person receive accrued variable pay? A full year served, and a proper exit
  // if they have left. opts: joiningDate, asOf, exited, lastWorkingDay, noticeProper
  function variableEligibility(opts) {
    var exited = !!opts.exited;
    var served = monthsBetween(opts.joiningDate, exited && opts.lastWorkingDay ? opts.lastWorkingDay : opts.asOf);
    var servedYear = served >= VARIABLE_MIN_TENURE_MONTHS;
    var properExit = !exited || !!opts.noticeProper;
    var reasons = [];
    // a last working day still ahead: they are leaving, not gone yet
    var left = opts.lastWorkingDay && opts.asOf && opts.lastWorkingDay > opts.asOf ? 'Leaving' : 'Left';
    if (!servedYear) {
      reasons.push(exited
        ? left + ' after ' + served + ' month' + (served === 1 ? '' : 's') + ', and a full year is required'
        : 'Has served ' + served + ' of ' + VARIABLE_MIN_TENURE_MONTHS + ' months');
    }
    if (!properExit) reasons.push(left + ' without proper notice and handover');
    return { eligible: servedYear && properExit, monthsServed: served, servedFullYear: servedYear, properExit: properExit, reasons: reasons };
  }

  /*
   * Everything earned, paid and still owed: month by month and cycle by cycle.
   * emp: { joiningDate, payoutCycle, months[], status, lastWorkingDay, noticeProper }.
   * A month counts once it is saved with a variable amount; its own `targetPct` decides
   * what it earned. opts.asOf (YYYY-MM-DD) is today; opts.skipMonthId leaves one saved
   * month out (the one being edited); opts.unpaidIn treats months settled in that month
   * as unpaid again, so editing a final settlement does not count them as paid twice.
   */
  function variableLedger(emp, opts) {
    opts = opts || {};
    var asOf = opts.asOf;
    var cycleKey = PAYOUT_CYCLES[emp.payoutCycle] ? emp.payoutCycle : 'quarterly';
    var joinYM = String(emp.joiningDate || '').slice(0, 7);
    var rows = [];
    (emp.months || []).forEach(function (m) {
      if (opts.skipMonthId && m.id === opts.skipMonthId) return;
      var ym = String(m.periodEnd || '').slice(0, 7);
      var monthlyVar = num(m.variablePay);
      if (!ym || monthlyVar <= 0) return;
      // Months before the current joining date belong to an earlier period of employment,
      // settled (paid or forfeited) when that period ended
      if (joinYM && ym < joinYM) return;
      var pct = m.targetPct != null ? num(m.targetPct) : 0;
      var cyc = payoutCycleFor(emp.joiningDate, ym, cycleKey);
      var paid = !!m.variablePaidOut && !(opts.unpaidIn && m.variablePaidIn === opts.unpaidIn);
      rows.push({
        monthId: m.id, month: ym, targetPct: pct, variablePay: monthlyVar,
        earned: variableEarned(monthlyVar, pct),
        cycleNumber: cyc ? cyc.number : null, cycleStart: cyc ? cyc.startMonth : null, cycleEnd: cyc ? cyc.endMonth : null,
        paidOut: paid
      });
    });
    rows.sort(function (a, b) { return a.month.localeCompare(b.month); });
    var byNum = {};
    rows.forEach(function (r) {
      if (r.cycleNumber == null) return;
      var c = byNum[r.cycleNumber] || (byNum[r.cycleNumber] = { number: r.cycleNumber, start: r.cycleStart, end: r.cycleEnd, months: [], earned: 0, paid: 0 });
      c.months.push(r);
      c.earned = round2(c.earned + r.earned);
      if (r.paidOut) c.paid = round2(c.paid + r.earned);
    });
    var nowYM = String(asOf || '').slice(0, 7);
    var cycles = Object.keys(byNum).map(function (k) { return byNum[k]; }).sort(function (a, b) { return a.number - b.number; });
    cycles.forEach(function (c) {
      c.complete = !!nowYM && c.end < nowYM;      // the cycle's last month is over
      c.outstanding = round2(c.earned - c.paid);
      c.due = c.complete && c.outstanding > 0;
    });
    var elig = variableEligibility({
      // a last working day set ahead counts: what is unpaid waits for the final settlement
      joiningDate: emp.joiningDate, asOf: asOf, exited: emp.status === 'exited' || !!emp.lastWorkingDay,
      lastWorkingDay: emp.lastWorkingDay, noticeProper: !!emp.noticeProper
    });
    var outstanding = round2(cycles.reduce(function (t, c) { return t + c.outstanding; }, 0));
    var dueNow = round2(cycles.reduce(function (t, c) { return t + (c.due ? c.outstanding : 0); }, 0));
    return {
      cycleKey: cycleKey, rows: rows, cycles: cycles,
      totalEarned: round2(rows.reduce(function (t, r) { return t + r.earned; }, 0)),
      outstanding: outstanding, dueNow: dueNow, eligibility: elig,
      payable: elig.eligible ? dueNow : 0,
      forfeited: elig.eligible ? 0 : outstanding
    };
  }

  function item(label, sign, amount, detail) {
    return { label: label, sign: sign, amount: amount, detail: detail || '' };
  }
  function num(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  // Rows for Excel. The mark at the start makes Excel read Hindi; text that starts like a formula gets a '
  // in front, so that Excel never runs it. Numbers are written as they are (a minus is only a minus)
  function csv(rows) {
    return '\ufeff' + rows.map(function (r) {
      return r.map(function (v) {
        if (typeof v === 'number') return String(v);
        v = String(v == null ? '' : v);
        if (/^\s*[=+\-@\t\r]/.test(v)) v = "'" + v;
        return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(',');
    }).join('\r\n') + '\r\n';
  }

  return {
    csv: csv,
    QUOTA: QUOTA,
    OFFS_CUT_START: OFFS_CUT_START,
    OFFS_GONE_AT: OFFS_GONE_AT,
    offsBreakdown: offsBreakdown,
    PAY_GAP_DAYS: PAY_GAP_DAYS,
    BASE_DAYS: BASE_DAYS,
    round2: round2,
    addDays: addDays,
    toISO: toISO,
    daysInclusive: daysInclusive,
    derivePeriod: derivePeriod,
    payDateForCycleContaining: payDateForCycleContaining,
    isFinalPay: isFinalPay,
    workedDaysFor: workedDaysFor,
    calculate: calculate,
    PAYOUT_CYCLES: PAYOUT_CYCLES,
    VARIABLE_MIN_TENURE_MONTHS: VARIABLE_MIN_TENURE_MONTHS,
    variableEarned: variableEarned,
    monthsBetween: monthsBetween,
    shiftYM: shiftYM,
    payoutCycleFor: payoutCycleFor,
    variableEligibility: variableEligibility,
    variableLedger: variableLedger
  };
});
