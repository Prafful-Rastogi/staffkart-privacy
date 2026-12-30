/*
 * storage.js — Local data layer with auto-save.
 * Single source of truth kept in localStorage under one key. A clean API here means
 * a Google Sheets / Drive sync backend can be slotted in later without touching the UI.
 */
window.Store = (function () {
  'use strict';
  var KEY = 'staffkart.db.v1';

  function blankDB() {
    return { meta: { version: 1, currency: '₹' }, employees: [] };
  }

  var seen = null; // the stored book as this tab last read or wrote it
  function load() {
    try {
      var raw = seen = localStorage.getItem(KEY);
      if (!raw) return blankDB();
      var db = JSON.parse(raw);
      if (!db.employees) db.employees = [];
      if (!db.meta) db.meta = { version: 1, currency: '₹' };
      delete db.auth; // v1.9 kept a local password hash here; sign-in is Firebase-only now
      fromOldApp(db);
      return db;
    } catch (e) {
      console.error('Store.load failed', e);
      return blankDB();
    }
  }

  // ---------- A book from the old app (the first version, 1.15.2) ----------
  /*
   * The old app kept every period of employment in `stints`, the current one included: a period
   * opened when the owner confirmed an accepted joining letter, closed when the person left and
   * reopened by "undo exit", so its last period was always the current (or latest) one. Here
   * `stints` holds only the earlier periods, and the current one comes from the joining date and
   * status. So the old app's last period comes out of the list and the earlier ones keep their
   * dates. The old app's periods, with the joining letters accepted, are kept as they were in
   * `oldAppStints`. Running this again changes nothing.
   */
  function isOldAppStint(s) { return !!s && typeof s === 'object' && ('seq' in s || 'acceptedAt' in s || 'letter' in s); }
  function fromOldApp(db) {
    (db.employees || []).forEach(function (emp) {
      var list = emp.stints;
      if (!Array.isArray(list) || !list.some(isOldAppStint)) return;
      var last = -1;
      list.forEach(function (s, i) { if (isOldAppStint(s)) last = i; });
      emp.oldAppStints = (Array.isArray(emp.oldAppStints) ? emp.oldAppStints : []).concat(list.filter(isOldAppStint));
      emp.stints = list.filter(function (s, i) { return i !== last; }).map(function (s) {
        return isOldAppStint(s) ? { joinedAt: s.joinedAt || null, endedAt: s.endedAt || null } : s;
      });
    });
  }

  // Every change stamps the book, always later than the stamp before it (this phone's clock may be
  // behind the other phone's): a stamp newer than the last backup's means something waits to be backed up.
  function stamp(db, touch) {
    if (touch === false) return;
    db.meta = db.meta || {};
    db.meta.updatedAt = Math.max(Date.now(), (+db.meta.updatedAt || 0) + 1);
  }
  function notify() {
    if (window.Firebase) Firebase.schedulePush();
    if (window.Directory) Directory.schedule();
    if (window.Sync) Sync.scheduleAutoPush();
  }

  // Auto-save: every mutation calls save(); debounced write keeps it cheap.
  var saveTimer = null, stored = true;
  function save(db, touch) {
    stamp(db, touch);
    _db = db;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 120);
    notify();
  }
  function saveNow(db, touch) {
    stamp(db, touch);
    _db = db;
    refresh();
    write();
    notify();
  }
  // The book comes first: with no room left on the phone, the copy of the last backup beside it goes
  function write() {
    clearTimeout(saveTimer); saveTimer = null;
    var json = JSON.stringify(_db);
    try {
      try { localStorage.setItem(KEY, json); }
      catch (full) { if (window.Firebase) Firebase.makeRoom(); localStorage.setItem(KEY, json); }
      stored = true; seen = json;
    } catch (e) { stored = false; console.error('Store.save failed', e); }
  }
  // Write a change still waiting for its turn now (the app is going to the background, or the book is
  // backed up). Returns whether the phone has the book as it is now
  function flush() { if (saveTimer) { refresh(); write(); } return stored; }
  /*
   * The website open in two tabs: both keep the book in memory and store it in the same place. What the
   * other tab stored is put together with this one's changes, before this tab writes and as soon as it
   * is there; otherwise the last tab to save would wipe what the other one did.
   */
  function refresh() {
    var raw = null, was = seen, changed;
    try { raw = localStorage.getItem(KEY); } catch (e) { /* no storage */ }
    if (!raw || raw === was) return;
    seen = raw;
    try {
      var theirs = JSON.parse(raw), owner = (theirs.meta && theirs.meta.ownerUid) || null;
      if (owner !== ownerUid()) { if (owner) _db = readBook(raw); return; }  // another account signed in there: never mix
      changed = takeCloud(raw, { base: was, ownerUid: owner, tab: true });
    } catch (e) { console.error('Store.refresh failed', e); return; }
    if (changed.length && window.App && App.afterPull) App.afterPull(changed);
  }
  if (window.addEventListener) window.addEventListener('storage', function (ev) { if (ev.key === KEY) refresh(); });

  var _db = load();
  function db() { return _db; }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // ---------- Employees ----------
  function listEmployees() { return _db.employees.slice(); }
  function getEmployee(id) {
    return _db.employees.filter(function (e) { return e.id === id; })[0] || null;
  }
  function upsertEmployee(emp) {
    var now = new Date().toISOString();
    emp.updatedAt = now;
    if (!emp.id) {
      emp.id = uid();
      emp.createdAt = now;
      emp.advances = emp.advances || [];
      emp.months = emp.months || [];
      emp.notes = emp.notes || [];
      _db.employees.push(emp);
    } else {
      var existing = getEmployee(emp.id);
      if (existing) Object.assign(existing, emp);
    }
    save(_db);
    return emp;
  }
  function deleteEmployee(id) {
    _db.employees = _db.employees.filter(function (e) { return e.id !== id; });
    saveNow(_db);
  }

  // ---------- Advances (credit events) ----------
  // `id`: the request it answers, so the same request approved twice (on two phones) is one advance
  function addAdvance(empId, amount, date, note, id, item) {
    var emp = getEmployee(empId); if (!emp) return null;
    var had = id && emp.advances.filter(function (a) { return a.id === id; })[0];
    if (had) return had;
    var adv = { id: id || uid(), amount: +amount, date: date, note: note || '', ts: new Date().toISOString() };
    if (item) adv.item = String(item).slice(0, 80); // a product from the shop, worth amount
    emp.advances.push(adv);
    save(_db);
    return adv;
  }
  function deleteAdvance(empId, advId) {
    var emp = getEmployee(empId); if (!emp) return;
    emp.advances = emp.advances.filter(function (a) { return a.id !== advId; });
    save(_db);
  }
  // Outstanding = all advances taken − all adjustments recorded across saved months.
  function advanceOutstanding(emp) {
    var taken = (emp.advances || []).reduce(function (s, a) { return s + (+a.amount || 0); }, 0);
    var adjusted = (emp.months || []).reduce(function (s, m) { return s + (+m.advanceAdjust || 0); }, 0);
    return Math.round((taken - adjusted) * 100) / 100;
  }

  // ---------- Monthly salary snapshots ----------
  function saveMonth(empId, month) {
    var emp = getEmployee(empId); if (!emp) return null;
    var now = new Date().toISOString();
    month.updatedAt = now;
    if (!month.id) {
      month.id = uid();
      month.createdAt = now;
      emp.months.push(month);
    } else {
      var existing = emp.months.filter(function (m) { return m.id === month.id; })[0];
      if (existing) Object.assign(existing, month);
      else { month.createdAt = now; emp.months.push(month); }
    }
    // keep months sorted by pay date
    emp.months.sort(function (a, b) { return (a.payDate || '').localeCompare(b.payDate || ''); });
    save(_db);
    return month;
  }
  // Returns the months whose variable pay was released by the deleted month (a final
  // settlement): they count as unpaid again, so their payslips need publishing again.
  function deleteMonth(empId, monthId) {
    var emp = getEmployee(empId); if (!emp) return [];
    emp.months = emp.months.filter(function (m) { return m.id !== monthId; });
    var reopened = clearVariablePaid(emp, function (m) { return m.variablePaidIn === monthId; });
    save(_db);
    return reopened;
  }

  // ---------- Notes / status log ----------
  function addNote(empId, text) {
    var emp = getEmployee(empId); if (!emp) return null;
    var note = { id: uid(), text: text, ts: new Date().toISOString() };
    emp.notes.unshift(note);
    save(_db);
    return note;
  }
  function deleteNote(empId, noteId) {
    var emp = getEmployee(empId); if (!emp) return;
    emp.notes = emp.notes.filter(function (n) { return n.id !== noteId; });
    save(_db);
  }

  // ---------- Leaves log (type: informed|uninformed, duration: half|full, + description) ----------
  function addLeave(empId, leave) {
    var emp = getEmployee(empId); if (!emp) return null;
    if (!emp.leaves) emp.leaves = [];
    var l = {
      id: uid(),
      date: leave.date,
      type: leave.type === 'uninformed' ? 'uninformed' : 'informed',
      duration: leave.duration === 'half' ? 'half' : 'full',
      description: leave.description || '',
      ts: new Date().toISOString()
    };
    emp.leaves.push(l);
    emp.leaves.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }); // newest first
    save(_db);
    return l;
  }
  function deleteLeave(empId, leaveId) {
    var emp = getEmployee(empId); if (!emp) return;
    emp.leaves = (emp.leaves || []).filter(function (l) { return l.id !== leaveId; });
    save(_db);
  }
  // Sum logged leaves that fall inside [startISO, endISO] into calculator counts.
  function leaveCounts(emp, startISO, endISO) {
    var c = { informedFull: 0, informedHalf: 0, uninformedFull: 0, uninformedHalf: 0 };
    (emp.leaves || []).forEach(function (l) {
      if (!l.date || l.date < startISO || l.date > endISO) return;
      var key = (l.type === 'uninformed' ? 'uninformed' : 'informed') + (l.duration === 'half' ? 'Half' : 'Full');
      c[key] += 1;
    });
    return c;
  }

  // ---------- Salary revisions (increment / decrement history) ----------
  function firstOfMonth(iso) { var p = String(iso).split('-'); return p[0] + '-' + p[1] + '-01'; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // Build a salary timeline. If none exists yet, reconstruct it from saved months
  // (so imported staff like Aditya get an accurate 6000 -> 7000 history).
  function ensureSalaryHistory(emp) {
    if (emp.salaryHistory && emp.salaryHistory.length) return emp.salaryHistory;
    var hist = [];
    var months = (emp.months || []).slice().sort(function (a, b) { return (a.periodEnd || '').localeCompare(b.periodEnd || ''); });
    var last = null;
    months.forEach(function (m) {
      var sal = m.monthlySalary != null ? m.monthlySalary : emp.monthlySalary;
      if (sal !== last) {
        hist.push({ id: uid(), effectiveFrom: m.periodEnd ? firstOfMonth(m.periodEnd) : (emp.joiningDate || todayStr()), salary: sal, note: hist.length ? 'Salary revised' : 'Starting salary', ts: new Date().toISOString() });
        last = sal;
      }
    });
    if (!hist.length) hist.push({ id: uid(), effectiveFrom: emp.joiningDate || todayStr(), salary: emp.monthlySalary || 0, note: 'Starting salary', ts: new Date().toISOString() });
    emp.salaryHistory = hist;
    save(_db);
    return hist;
  }

  // The salary in effect on a given reference date (use the period END when calculating a month).
  function effectiveSalary(emp, refISO) {
    var hist = (emp.salaryHistory && emp.salaryHistory.length) ? emp.salaryHistory : ensureSalaryHistory(emp);
    var sorted = hist.slice().sort(function (a, b) { return a.effectiveFrom.localeCompare(b.effectiveFrom); });
    var chosen = sorted[0];
    for (var i = 0; i < sorted.length; i++) { if (sorted[i].effectiveFrom <= refISO) chosen = sorted[i]; }
    return chosen ? chosen.salary : (emp.monthlySalary || 0);
  }

  function reviseSalary(empId, newSalary, effectiveFrom, note) {
    var emp = getEmployee(empId); if (!emp) return null;
    ensureSalaryHistory(emp);
    var prev = effectiveSalary(emp, effectiveFrom);
    var entry = { id: uid(), effectiveFrom: effectiveFrom, salary: +newSalary, prevSalary: prev, note: note || '', ts: new Date().toISOString() };
    emp.salaryHistory.push(entry);
    emp.salaryHistory.sort(function (a, b) { return a.effectiveFrom.localeCompare(b.effectiveFrom); });
    emp.monthlySalary = effectiveSalary(emp, todayStr()); // keep "current" in sync
    save(_db);
    return entry;
  }

  function deleteSalaryRevision(empId, revId) {
    var emp = getEmployee(empId); if (!emp) return;
    emp.salaryHistory = (emp.salaryHistory || []).filter(function (x) { return x.id !== revId; });
    if (emp.salaryHistory.length) emp.monthlySalary = effectiveSalary(emp, todayStr());
    save(_db);
  }

  // ---------- Leaving and coming back (employment history) ----------
  /*
   * Someone who left is taken back on. The period they worked before is kept in `stints`
   * (their employment history; staff see it too) and the record starts again from the new
   * joining date: salary, leave, tenure and variable pay count from there.
   */
  function rejoinEmployee(empId, joinISO) {
    var emp = getEmployee(empId); if (!emp) return null;
    emp.stints = (emp.stints || []).concat([{
      joinedAt: emp.joiningDate || null, endedAt: emp.lastWorkingDay || null,
      noticeProper: !!emp.noticeProper, handover: !!emp.handover
    }]);
    emp.joiningDate = joinISO;
    emp.status = 'active';
    emp.lastWorkingDay = null;
    delete emp.noticeProper; delete emp.noticeGiven; delete emp.handover; delete emp.terminated;
    emp.updatedAt = new Date().toISOString();
    save(_db);
    return emp;
  }
  // An earlier period recorded by mistake
  function removeStint(empId, index) {
    var emp = getEmployee(empId); if (!emp || !emp.stints || !emp.stints[index]) return;
    emp.stints.splice(index, 1);
    save(_db);
  }
  // Every period of employment, oldest first; the last is the current (or latest) one
  function periodsOfEmployment(emp) {
    return (emp.stints || []).map(function (s, i) { return { joinedAt: s.joinedAt || null, endedAt: s.endedAt || null, index: i }; })
      .concat([{ joinedAt: emp.joiningDate || null, endedAt: emp.status === 'exited' ? (emp.lastWorkingDay || null) : null, current: emp.status !== 'exited', latest: true }]);
  }

  // ---------- Variable pay (optional; from version 1.15) ----------
  /*
   * `monthlySalary` stays the FIXED monthly pay, so every existing employee and saved month
   * works as before. `variablePay` is an optional extra earned against a monthly target and
   * handed over every 3, 6 or 12 months (`payoutCycle`). Each saved month keeps its own
   * `variablePay` and `targetPct`, so changing the amount later never rewrites the past.
   */
  function payParts(emp, refISO) {
    var fixed = effectiveSalary(emp, refISO || todayStr());
    var variable = Math.max(0, +(emp.variablePay || 0));
    return {
      fixed: fixed,
      variable: variable,
      total: Math.round((fixed + variable) * 100) / 100,
      hasVariable: variable > 0,
      cycle: Salary.PAYOUT_CYCLES[emp.payoutCycle] ? emp.payoutCycle : 'quarterly'
    };
  }
  // Variable pay now, or in any saved month (its record stays visible after it is turned off)
  function hasVariableHistory(emp) {
    return (+emp.variablePay || 0) > 0 || (emp.months || []).some(function (m) { return (+m.variablePay || 0) > 0; });
  }
  function variableLedger(emp, opts) {
    opts = opts || {};
    return Salary.variableLedger(emp, { asOf: opts.asOf || todayStr(), skipMonthId: opts.skipMonthId, unpaidIn: opts.unpaidIn });
  }
  // Record that the variable earned in these months has been handed over. `paidInMonthId`
  // names the final settlement that released it, so editing or deleting that month undoes it.
  // Returns the months changed (their payslips need publishing again).
  function markVariablePaid(empId, monthIds, paidInMonthId) {
    var emp = getEmployee(empId); if (!emp) return [];
    var now = new Date().toISOString(), changed = [];
    (emp.months || []).forEach(function (m) {
      if (monthIds.indexOf(m.id) < 0 || m.variablePaidOut) return;
      m.variablePaidOut = true;
      m.variablePaidAt = now;
      if (paidInMonthId) m.variablePaidIn = paidInMonthId;
      changed.push(m);
    });
    if (changed.length) save(_db);
    return changed;
  }
  function clearVariablePaid(emp, pick) {
    var changed = [];
    (emp.months || []).forEach(function (m) {
      if (!m.variablePaidOut || !pick(m)) return;
      delete m.variablePaidOut; delete m.variablePaidAt; delete m.variablePaidIn;
      changed.push(m);
    });
    return changed;
  }
  // Undo a payout: the months given (a cycle marked paid by mistake), or everything one final
  // settlement released (it is being recalculated). Returns the months changed.
  function unmarkVariablePaid(empId, monthIds) {
    var emp = getEmployee(empId); if (!emp) return [];
    var changed = clearVariablePaid(emp, function (m) { return monthIds.indexOf(m.id) >= 0 && !m.variablePaidIn; });
    if (changed.length) save(_db);
    return changed;
  }
  function unmarkVariablePaidIn(empId, paidInMonthId) {
    var emp = getEmployee(empId); if (!emp || !paidInMonthId) return [];
    var changed = clearVariablePaid(emp, function (m) { return m.variablePaidIn === paidInMonthId; });
    if (changed.length) save(_db);
    return changed;
  }

  // ---------- Salary policy (editable rules) ----------
  var DEFAULT_POLICY = { freeOffs: 4, noLeaveMultiplier: 2, unusedRate: 1, overLimitRate: 1, uninformedRate: 2, offsCutStart: 6, offsGoneAt: 8, advancePct: 30, weekCap: 2, ownerAwayRate: 1.5 };
  function getPolicy() {
    var p = _db.policy || {};
    var out = {};
    Object.keys(DEFAULT_POLICY).forEach(function (k) { out[k] = p[k] != null ? +p[k] : DEFAULT_POLICY[k]; });
    return out;
  }
  function setPolicy(p) {
    var cur = getPolicy();
    Object.keys(DEFAULT_POLICY).forEach(function (k) { if (p[k] != null && isFinite(+p[k])) cur[k] = +p[k]; });
    _db.policy = cur;
    save(_db);
    return cur;
  }

  // ---------- Whose book this is, and when it last changed ----------
  function ownerUid() { return (_db.meta && _db.meta.ownerUid) || null; }
  function setOwnerUid(uid) { _db.meta = _db.meta || {}; _db.meta.ownerUid = uid; saveNow(_db, false); }
  // A book from the old app has no such stamp, only a time on each record, so its newest record
  // counts: changes the old app made that never reached the cloud then win over an older cloud
  // copy instead of being replaced by it.
  function updatedAt() { return (_db.meta && +_db.meta.updatedAt) || newestRecordAt(_db); }
  function newestRecordAt(db) {
    var best = 0;
    function see(v) { var t = typeof v === 'number' ? v : Date.parse(v || ''); if (t > best) best = t; }
    (db.employees || []).forEach(function (e) {
      see(e.createdAt); see(e.updatedAt);
      ['months', 'advances', 'notes', 'leaves', 'salaryHistory'].forEach(function (k) {
        (Array.isArray(e[k]) ? e[k] : []).forEach(function (r) { if (r) { see(r.createdAt); see(r.updatedAt); see(r.ts); } });
      });
    });
    return best;
  }
  // Forget this device's book
  function reset() { _db = blankDB(); write(); }
  // Another account signs in on this phone: put the current owner's book aside (kept on the
  // phone in case it had changes not yet in the cloud) and bring back this account's, if any.
  function switchOwner(uid) {
    var cur = ownerUid();
    if (cur === uid || (!cur && listEmployees().length)) return false; // theirs already, or nobody's yet (adoptLocalBook)
    if (cur) try { localStorage.setItem(KEY + '.' + cur, JSON.stringify(_db)); } catch (e) { /* ignore */ }
    var stashed = null;
    try { stashed = JSON.parse(localStorage.getItem(KEY + '.' + uid) || 'null'); } catch (e) { stashed = null; }
    if (stashed && Array.isArray(stashed.employees)) { _db = stashed; localStorage.removeItem(KEY + '.' + uid); }
    else if (cur) _db = blankDB();
    else return false;
    write();
    return true;
  }
  // Drop the book put aside for an account, unless it has changes newer than its backup
  function forget(uid, backedUpAt) {
    try {
      var b = JSON.parse(localStorage.getItem(KEY + '.' + uid) || 'null');
      if (b && ((b.meta && +b.meta.updatedAt) || newestRecordAt(b)) > backedUpAt) return false;
    } catch (e) { return false; }
    localStorage.removeItem(KEY + '.' + uid);
    return true;
  }

  // ---------- Two phones of one owner ----------
  // Equal content, whatever order the fields are in
  function canon(v) {
    return JSON.stringify(v, function (k, x) {
      return !x || typeof x !== 'object' || Array.isArray(x) ? x
        : Object.keys(x).sort().reduce(function (o, n) { o[n] = x[n]; return o; }, {});
    });
  }
  function same(a, b) { return a === b || JSON.stringify(a) === JSON.stringify(b) || canon(a) === canon(b); }
  // A list by id; entries that have none (earlier jobs, stores) by their content
  function keyed(list) {
    var out = new Map();
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var k = (x && x.id) || canon(x);
      while (out.has(k)) k += '+';
      out.set(k, x);
    });
    return out;
  }
  var PAYOUT = ['variablePaidOut', 'variablePaidAt', 'variablePaidIn'], MARKS = ['paidStatus', 'updatedAt'].concat(PAYOUT);
  var SAME_DAY = { months: 'payDate', leaves: 'date', salaryHistory: 'effectiveFrom' };
  var ORDER = { months: 'payDate', leaves: 'date', salaryHistory: 'effectiveFrom', advances: 'ts', notes: 'ts', stints: 'joinedAt' };
  var NEWEST_FIRST = { leaves: true, notes: true };
  /*
   * This phone's book and the other phone's (the cloud's copy) put together. `base` is the copy both
   * started from (null: not known). What only one of them added, changed or removed since then counts;
   * where both changed the same detail, the later change does. Something changed on one phone and
   * removed on the other stays, but a person who was deleted stays deleted.
   */
  function mergeBooks(base, mine, theirs, mineIsLater) {
    function timeOf(r) { return Date.parse(r.updatedAt || r.ts || r.createdAt || '') || 0; }
    function later(m, t) { var d = timeOf(m) - timeOf(t); return d ? d > 0 : mineIsLater; }
    function fields(b, m, t, parts) {
      var out = {};
      b = b || {};
      Object.keys(Object.assign({}, t, m)).forEach(function (k) {
        var v = same(m[k], t[k]) || same(m[k], b[k]) ? t[k]
          : same(t[k], b[k]) ? m[k]
          : parts && parts[k] ? parts[k](b[k], m[k], t[k])
          : later(m, t) ? m[k] : t[k];
        if (v !== undefined) out[k] = v;
      });
      return out;
    }
    function list(name, entry) {
      return function (b, m, t) {
        b = keyed(b); m = keyed(m); t = keyed(t);
        var out = [], day = SAME_DAY[name], by = ORDER[name], turn = NEWEST_FIRST[name] ? -1 : 1;
        // On one phone only: added there, or changed there and removed on the other
        function stays(x, k) { return !b.has(k) || (name !== 'employees' && !same(x, b.get(k))); }
        t.forEach(function (x, k) {
          if (m.has(k)) out.push(x && typeof x === 'object' ? (entry || fields)(b.get(k), m.get(k), x) : x);
          else if (stays(x, k)) out.push(x);
        });
        m.forEach(function (x, k) {
          if (t.has(k) || !stays(x, k)) return;
          // The same day on both phones (a month, a leave, a raise) is one entry: the later one
          var twin = day && x[day] ? out.findIndex(function (y) { return y[day] === x[day] && !m.has(y.id); }) : -1;
          if (twin < 0) out.push(x);
          else if (later(x, out[twin])) out[twin] = x;
        });
        if (by) out.sort(function (x, y) { return turn * String(x[by] || '').localeCompare(String(y[by] || '')); });
        return out;
      };
    }
    // What was worked out for a month is one piece: worked out on both phones, the later one counts whole
    function work(r) { r = Object.assign({}, r); MARKS.forEach(function (k) { delete r[k]; }); return r; }
    function month(b, m, t) {
      var out = fields(b, m, t);
      if (same(work(m), work(b)) || same(work(t), work(b))) return out;
      var last = work(later(m, t) ? m : t);
      MARKS.forEach(function (k) { if (out[k] !== undefined) last[k] = out[k]; });
      return last;
    }
    // A final settlement hands over the variable pay of earlier months and leaves its id on them
    // (variablePaidIn): those marks come from the phone whose settlement counts
    function months(b, m, t) {
      var out = list('months', month)(b, m, t);
      m = keyed(m); t = keyed(t);
      function whose(id) {
        var was = m.get(id) || t.get(id);
        if (!was) return null;
        var now = out.filter(function (x) { return x.id === id; })[0] || out.filter(function (x) { return x.payDate === was.payDate; })[0];
        if (!now) return m.has(id) ? t : m;                    // deleted on the other phone
        var a = m.get(now.id), c = t.get(now.id);
        if (!a || !c) return a ? m : t;
        return same(work(a), work(c)) ? null : same(work(now), work(a)) ? m : t;
      }
      return out.map(function (x) {
        var id = (m.get(x.id) || {}).variablePaidIn || (t.get(x.id) || {}).variablePaidIn, from = id && whose(id);
        if (!from) return x;
        var marks = from.get(x.id) || {}, y = Object.assign({}, x);
        PAYOUT.forEach(function (k) { if (marks[k] === undefined) delete y[k]; else y[k] = marks[k]; });
        return y;
      });
    }
    var parts = { months: months };
    ['advances', 'notes', 'leaves', 'salaryHistory', 'stints', 'oldAppStints', 'storeIds'].forEach(function (k) { parts[k] = list(k); });
    function person(b, m, t) {
      var out = fields(b, m, t, parts);
      // Salary histories that differ: the salary now is what the two put together say
      if (!same(m.salaryHistory, t.salaryHistory) && (out.salaryHistory || []).length) out.monthlySalary = effectiveSalary(out, todayStr());
      // Whether someone has left follows from the last working day that counts: the app marks them by itself
      if ((m.lastWorkingDay || null) !== (t.lastWorkingDay || null)) out.status = out.lastWorkingDay && out.lastWorkingDay < todayStr() ? 'exited' : 'active';
      return out;
    }
    // Salary rules never changed before are the standard ones: saving one rule saves them all
    function policy(b, m, t) { return fields(b || DEFAULT_POLICY, m, t); }
    return fields(base, mine, theirs, { employees: list('employees', person), meta: fields, policy: policy });
  }
  // Open screens hold on to the records they show: the same objects get the new content
  function settle(into, from) {
    if (into === from) return into;
    Object.keys(into).forEach(function (k) { if (!(k in from)) delete into[k]; });
    Object.keys(from).forEach(function (k) {
      var old = keyed(into[k]);
      into[k] = !Array.isArray(from[k]) ? from[k] : from[k].map(function (x) {
        var o = x && x.id && old.get(x.id);
        return o ? settle(o, x) : x;
      });
    });
    return into;
  }
  /*
   * Take over the cloud's copy, saved at opts.stamp. Without opts.base nothing on this phone waits to
   * be backed up, and the copy replaces the book; with it (the copy this phone last had in common with
   * the cloud, null: not known) this phone's changes are kept, see mergeBooks. If the cloud does not
   * have everything then, the book gets a stamp of its own. Returns the ids of the staff that are
   * different on this phone now, and 'policy' or 'meta' when the salary rules or settings are.
   */
  function takeCloud(text, opts) {
    var theirs = readBook(text), mineAt = updatedAt(), theirAt = opts.stamp || +theirs.meta.updatedAt || 0;
    var mine = Object.assign({}, _db, { meta: Object.assign({}, _db.meta) });
    [mine, theirs].forEach(function (b) { b.meta.ownerUid = opts.ownerUid; delete b.meta.updatedAt; });
    var next = opts.base === undefined ? theirs : mergeBooks(opts.base && readBook(opts.base), mine, theirs, mineAt > theirAt);
    var waiting = !same(next, theirs), was = keyed(mine.employees), now = keyed(next.employees);
    var changed = Object.keys(Object.assign({}, mine, next)).filter(function (k) { return k !== 'employees' && !same(mine[k], next[k]); });
    was.forEach(function (x, id) { if (!same(x, now.get(id))) changed.push(id); });
    now.forEach(function (x, id) { if (!was.has(id)) changed.push(id); });
    settle(_db, next);
    _db.meta.updatedAt = waiting ? Math.max(mineAt, theirAt) : theirAt;
    if (waiting || !opts.tab) saveNow(_db, waiting); // as the other tab stored it: writing it again would only answer that tab
    return changed;
  }

  // ---------- Backup / restore ----------
  function exportJSON() { return JSON.stringify(_db, null, 2); }
  function readBook(text) {
    var book = JSON.parse(text);
    if (!book || !Array.isArray(book.employees)) throw new Error('Not a valid backup file');
    delete book.auth;
    if (!book.meta) book.meta = { version: 1, currency: '₹' };
    fromOldApp(book);
    return book;
  }
  function importJSON(text) {
    var book = readBook(text);
    // A restored file belongs to whoever is signed in on this device, and is a change like any other:
    // later than the book it replaces
    book.meta.ownerUid = ownerUid() || (window.Firebase && Firebase.uid()) || null;
    book.meta.updatedAt = updatedAt();
    _db = book;
    saveNow(_db);
    return _db;
  }

  return {
    db: db, save: function () { save(_db); }, saveNow: function () { saveNow(_db); },
    flush: flush, refresh: refresh, same: same,
    listEmployees: listEmployees, getEmployee: getEmployee,
    upsertEmployee: upsertEmployee, deleteEmployee: deleteEmployee,
    addAdvance: addAdvance, deleteAdvance: deleteAdvance, advanceOutstanding: advanceOutstanding,
    saveMonth: saveMonth, deleteMonth: deleteMonth,
    addNote: addNote, deleteNote: deleteNote,
    addLeave: addLeave, deleteLeave: deleteLeave, leaveCounts: leaveCounts,
    getPolicy: getPolicy, setPolicy: setPolicy, DEFAULT_POLICY: DEFAULT_POLICY,
    ensureSalaryHistory: ensureSalaryHistory, effectiveSalary: effectiveSalary,
    reviseSalary: reviseSalary, deleteSalaryRevision: deleteSalaryRevision,
    rejoinEmployee: rejoinEmployee, removeStint: removeStint, periodsOfEmployment: periodsOfEmployment,
    payParts: payParts, hasVariableHistory: hasVariableHistory, variableLedger: variableLedger,
    markVariablePaid: markVariablePaid, unmarkVariablePaid: unmarkVariablePaid, unmarkVariablePaidIn: unmarkVariablePaidIn,
    ownerUid: ownerUid, setOwnerUid: setOwnerUid, updatedAt: updatedAt, reset: reset, switchOwner: switchOwner, forget: forget,
    exportJSON: exportJSON, importJSON: importJSON, takeCloud: takeCloud,
    uid: uid
  };
})();
