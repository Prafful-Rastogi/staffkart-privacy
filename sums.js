/* The sums behind the free tools on the website. No DOM. window.Sums in the page, require() in the unit test. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sums = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // "15,000", "₹ 15000" and "१५०००" are all 15000; anything else is NaN
  function num(s) {
    s = String(s == null ? '' : s).replace(/[०-९]/g, function (d) { return d.charCodeAt(0) - 2406; }).replace(/[,\s₹]/g, '');
    return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? +s : NaN;
  }
  function monthDays(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }           // m: 1 to 12
  function weekday(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }      // 0 = Sunday
  function workingDays(y, m, off) {                                                      // off: weekday, or -1 for none
    for (var d = 1, n = 0; d <= monthDays(y, m); d++) if (weekday(y, m, d) !== off) n++;
    return n;
  }

  /*
   * A cut for days absent. o: { salary, year, month, working, absent, method: '30' | 'month' | 'working' }
   * The most allowed (Code on Wages 2019, s.20(2)): salary × days absent ÷ days they had to work.
   * Paise are dropped from the cut, so rounding never takes more than the sum says.
   */
  function salaryCut(o) {
    var errors = {}, salary = o.salary, working = o.working, absent = o.absent, days = monthDays(o.year, o.month);
    if (!(salary > 0 && salary <= 1e8)) errors.salary = 'salary';
    if (!(working >= 1 && working <= days && working % 1 === 0)) errors.working = 'working';
    if (!(absent >= 0) || absent * 2 % 1 !== 0) errors.absent = 'half';
    else if (!errors.working && absent > working) errors.absent = 'many';
    if (Object.keys(errors).length) return { errors: errors };
    var divisor = o.method === '30' ? 30 : o.method === 'month' ? days : working;
    var whole = function (x) { return Math.floor(x + 1e-7); };
    var raw = whole(salary * absent / divisor), cut = Math.min(raw, salary), limit = whole(salary * absent / working);
    return { days: days, divisor: divisor, perDay: salary / divisor, cut: cut, pay: salary - cut, limit: limit, over: cut > limit, all: raw > salary };
  }

  function hm(s) { var m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s)); return m ? +m[1] * 60 + +m[2] : NaN; }
  // The half-day time is the middle of the working hours; an end before the start means the next day
  function halfDay(start, end) {
    var a = hm(start), b = hm(end);
    if (isNaN(a) || isNaN(b)) return null;
    var len = (b - a + 1440) % 1440;
    if (!len) return null;
    var first = Math.round(len / 2);
    return { start: a, end: b, len: len, mid: (a + first) % 1440, first: first, second: len - first, overnight: b < a };
  }

  // A cell that starts like a formula is kept as text by the spreadsheet (formula injection)
  function csvCell(v) {
    v = String(v == null ? '' : v);
    if (/^\s*[=+\-@]|^[\t\r]/.test(v)) v = "'" + v;
    return '"' + v.replace(/"/g, '""') + '"';
  }
  // The byte order mark makes Excel read the file as UTF-8, so Hindi names come out right
  function csv(rows) { return '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }

  function names(text) { return String(text || '').split(/\r?\n/).map(function (s) { return s.replace(/\s+/g, ' ').trim(); }).filter(Boolean); }

  // o: { year, month, off, shop, staff: [], words: { title, name, offMark, days: [7], totals: [] } }
  function sheet(o) {
    var n = monthDays(o.year, o.month), w = o.words, days = [], i;
    for (i = 1; i <= n; i++) days.push({ d: i, wd: weekday(o.year, o.month, i) });
    var blank = w.totals.map(function () { return ''; });
    var rows = [[o.shop, w.title], [w.name].concat(days.map(function (x) { return x.d; }), w.totals),
      [''].concat(days.map(function (x) { return w.days[x.wd]; }), blank)];
    o.staff.forEach(function (s) { rows.push([s].concat(days.map(function (x) { return x.wd === o.off ? w.offMark : ''; }), blank)); });
    return { days: days, rows: rows };
  }

  // A salary slip: earnings and deductions are lists of amounts. s.18(3): deductions not above half the wages
  function slip(earn, cut) {
    var sum = function (a) { return Math.round(a.reduce(function (t, x) { return t + x; }, 0) * 100) / 100; };
    var e = sum(earn), d = sum(cut);
    return { earned: e, deducted: d, net: Math.round((e - d) * 100) / 100, overHalf: d > e / 2 };
  }

  return { num: num, monthDays: monthDays, weekday: weekday, workingDays: workingDays, salaryCut: salaryCut, hm: hm, halfDay: halfDay, csvCell: csvCell, csv: csv, names: names, sheet: sheet, slip: slip };
});
