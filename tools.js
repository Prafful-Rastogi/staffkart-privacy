/* The free tools on the website. Everything happens in this browser: nothing typed is sent or stored. */
(function () {
  'use strict';
  var S = window.Sums, HI = document.documentElement.lang === 'hi';
  var T = function (en, hi) { return HI ? hi : en; };
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var rs = function (n) { return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 }); };
  var MONTHS = T(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']);
  var DAYS = T(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार']);
  var SHORT = T(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], ['र', 'सो', 'मं', 'बु', 'गु', 'शु', 'श']);

  // The menu closes on a link, on Escape and on a tap beside it (the dimmed page is part of its button)
  var menu = document.querySelector('.menu');
  menu.addEventListener('click', function (e) { if (e.target.closest('a')) menu.open = false; });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });

  // month, year and weekly off lists
  var now = new Date();
  function options(sel, list, chosen) { list.forEach(function (x) { sel.add(new Option(x[1], x[0], x[0] === chosen, x[0] === chosen)); }); }
  $$('[data-months]').forEach(function (s) { options(s, MONTHS.map(function (m, i) { return [i + 1, m]; }), now.getMonth() + 1); });
  $$('[data-years]').forEach(function (s) { var y = now.getFullYear(); options(s, [y - 1, y, y + 1].map(function (n) { return [n, n]; }), y); });
  $$('[data-off]').forEach(function (s) { options(s, DAYS.map(function (d, i) { return [i, d]; }).concat([[-1, T('No weekly off', 'कोई नहीं')]]), 0); });
  if ($('print')) $('print').addEventListener('click', function () { window.print(); });
  $$('form').forEach(function (f) { f.addEventListener('submit', function (e) { e.preventDefault(); }); });

  function error(input, text) { input.setAttribute('aria-invalid', String(!!text)); $(input.id + '-e').textContent = text || ''; }

  // ---------- salary cut ----------
  if ($('cut-tool')) (function () {
    var salary = $('salary'), working = $('working'), absent = $('absent'), own = false, touched = {};
    var SAY = {
      salary: T('Type the monthly salary in rupees, like 15000.', 'महीने की तनख़्वाह रुपयों में लिखिए, जैसे 15000।'),
      working: T('Type a whole number, not more than the days in the month.', 'पूरी संख्या लिखिए, जो महीने के दिनों से ज़्यादा न हो।'),
      half: T('Type days like 2, or 1.5 for one and a half.', 'दिन ऐसे लिखिए: 2, या डेढ़ दिन के लिए 1.5।'),
      many: T('This is more than the working days in the month.', 'यह महीने के काम के दिनों से ज़्यादा है।')
    };
    function show() {
      var y = +$('year').value, m = +$('month').value;
      if (!own) working.value = S.workingDays(y, m, +$('off').value);
      var o = { salary: S.num(salary.value), year: y, month: m, working: S.num(working.value), absent: S.num(absent.value), method: document.querySelector('[name=method]:checked').value };
      var r = S.salaryCut(o), bad = r.errors || {};
      [['salary', salary], ['working', working], ['absent', absent]].forEach(function (f) {
        var id = f[0], i = f[1];
        error(i, bad[id] && (i.value.trim() || touched[id]) ? SAY[bad[id]] : '');
      });
      $('wait').hidden = !r.errors;
      $('steps').textContent = ''; $('warn').hidden = true;
      $('pay').textContent = r.errors ? '–' : rs(r.pay);
      $('cut').textContent = r.errors ? '–' : rs(r.cut);
      $('bar').style.width = r.errors ? '100%' : (r.pay / o.salary * 100) + '%';
      if (r.errors) return;
      var per = rs(Math.round(r.perDay * 100) / 100);
      var days = o.absent + T(o.absent === 1 ? ' day' : ' days', ' दिन');
      [
        T('One day’s pay: ' + rs(o.salary) + ' ÷ ' + r.divisor + ' days = ' + per + '.', 'एक दिन का पैसा: ' + rs(o.salary) + ' ÷ ' + r.divisor + ' दिन = ' + per + '।'),
        T('Cut: ' + days + ' absent × ' + per + ' = ' + rs(r.cut) + ' (paise left out).', 'कटौती: ' + days + ' × ' + per + ' = ' + rs(r.cut) + ' (पैसे छोड़ दिए)।'),
        T('To pay: ' + rs(o.salary) + ' − ' + rs(r.cut) + ' = ' + rs(r.pay) + '.', 'देना है: ' + rs(o.salary) + ' − ' + rs(r.cut) + ' = ' + rs(r.pay) + '।'),
        T('The most allowed: ' + rs(o.salary) + ' × ' + o.absent + ' ÷ ' + o.working + ' working days = ' + rs(r.limit) + '.', 'ज़्यादा से ज़्यादा कटौती: ' + rs(o.salary) + ' × ' + o.absent + ' ÷ ' + o.working + ' काम के दिन = ' + rs(r.limit) + '।')
      ].forEach(function (t) { var li = document.createElement('li'); li.textContent = t; $('steps').appendChild(li); });
      if (r.over) {
        $('warn').hidden = false;
        $('warn').textContent = T('This way of counting cuts ' + rs(r.cut - r.limit) + ' more than the law’s limit. Cut no more than ' + rs(r.limit) + ' and pay at least ' + rs(o.salary - r.limit) + '.',
          'इस तरह गिनने पर क़ानून की हद से ' + rs(r.cut - r.limit) + ' ज़्यादा कटता है। ' + rs(r.limit) + ' से ज़्यादा न काटें और कम से कम ' + rs(o.salary - r.limit) + ' दें।');
      }
    }
    var form = $('cut-tool').querySelector('form');
    form.addEventListener('input', function (e) { if (e.target === working) own = !!working.value; else if (/^(month|year|off)$/.test(e.target.id)) own = false; show(); });
    form.addEventListener('change', show);
    form.addEventListener('focusout', function (e) { if (e.target.id) { touched[e.target.id] = true; show(); } });
    show();
  })();

  // ---------- half day ----------
  if ($('half-tool')) (function () {
    var start = $('start'), end = $('end');
    function clock(min) {
      var h = Math.floor(min / 60), m = ('0' + min % 60).slice(-2), h12 = h % 12 || 12;
      if (!HI) return h12 + ':' + m + (h < 12 ? ' AM' : ' PM');
      return (h < 4 || h >= 20 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : 'शाम') + ' ' + h12 + ':' + m;
    }
    function span(min) {
      var h = Math.floor(min / 60), m = min % 60;
      return [h ? h + T(h === 1 ? ' hour' : ' hours', h === 1 ? ' घंटा' : ' घंटे') : '', m ? m + T(' min', ' मिनट') : ''].join(' ').trim();
    }
    function show() {
      var r = S.halfDay(start.value, end.value);
      var need = T('Choose a time.', 'समय चुनिए।');
      error(start, start.value ? '' : need);
      error(end, !end.value ? need : start.value === end.value ? T('The end time cannot be the same as the start time.', 'ख़त्म होने का समय शुरू के समय जैसा नहीं हो सकता।') : '');
      $('mid').textContent = r ? clock(r.mid) : '–';
      $('one').textContent = r ? clock(r.start) + T(' to ', ' से ') + clock(r.mid) + ' · ' + span(r.first) : '–';
      $('two').textContent = r ? clock(r.mid) + T(' to ', ' से ') + clock(r.end) + (r.overnight ? T(' (ends next day)', ' (अगले दिन ख़त्म)') : '') + ' · ' + span(r.second) : '–';
      $('all').textContent = r ? span(r.len) : '–';
      document.querySelector('.dial').classList.toggle('off', !r);
    }
    $('half-tool').addEventListener('input', show);
    $('half-tool').addEventListener('change', show);
    show();
  })();

  // ---------- attendance sheet ----------
  if ($('sheet-tool')) (function () {
    var MAX = 100, staff = $('staff');
    function build(blank) {
      var names = S.names(staff.value), y = +$('year').value, m = +$('month').value;
      error(staff, names.length > MAX ? T('Only the first ' + MAX + ' names are on the sheet.', 'शीट पर सिर्फ़ पहले ' + MAX + ' नाम आएँगे।') : '');
      names = names.slice(0, MAX);
      while (blank && names.length < 8) names.push('');
      return { y: y, m: m, data: S.sheet({ year: y, month: m, off: +$('off').value, shop: $('shop').value.trim(), staff: names,
        words: { title: T('Attendance: ', 'हाज़िरी: ') + MONTHS[m - 1] + ' ' + y, name: T('Name', 'नाम'), offMark: T('Off', 'छु'), days: SHORT,
          totals: [T('Present', 'आए'), T('Absent', 'नहीं आए'), T('Half', 'हाफ़')] } }) };
    }
    function show() {
      var b = build(true), rows = b.data.rows, table = $('s-table'), off = +$('off').value, n = b.data.days.length;
      $('s-title').textContent = (rows[0][0] ? rows[0][0] + ' · ' : '') + rows[0][1];
      table.textContent = '';
      var head = table.createTHead(), body = table.createTBody();
      rows.slice(1).forEach(function (r, i) {
        var tr = (i < 2 ? head : body).insertRow();
        r.forEach(function (v, c) {
          var cell = document.createElement(i < 2 || !c ? 'th' : 'td');
          cell.textContent = v;
          if (c && c <= n && b.data.days[c - 1].wd === off) cell.className = 'wo';
          else if (c > n) cell.className = 'tot';
          tr.appendChild(cell);
        });
      });
    }
    $('sheet-tool').addEventListener('input', show);
    $('sheet-tool').addEventListener('change', show);
    $('csv').addEventListener('click', function () {
      var b = build(false), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([S.csv(b.data.rows)], { type: 'text/csv;charset=utf-8' }));
      a.download = 'attendance-' + b.y + '-' + ('0' + b.m).slice(-2) + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
    show();
  })();

  // ---------- salary slip ----------
  if ($('slip-tool')) (function () {
    function show() {
      $$('[data-out]').forEach(function (i) { var o = $(i.getAttribute('data-out')); o.textContent = i.value.trim() || o.getAttribute('data-empty') || ''; });
      $('o-month').textContent = MONTHS[$('month').value - 1] + ' ' + $('year').value;
      var sums = { earn: [], cut: [] };
      $('o-earn').textContent = ''; $('o-cut').textContent = '';
      $$('[data-money]').forEach(function (i) {
        var v = S.num(i.value), k = i.getAttribute('data-money'), ok = v >= 0 && v <= 1e8;
        error(i, i.value.trim() && !ok ? T('Type a number, like 1500.', 'अंकों में लिखिए, जैसे 1500।') : '');
        if (!ok || !v) return;
        sums[k].push(v);
        var tr = $('o-' + k).insertRow(), th = document.createElement('th');
        th.scope = 'row'; th.textContent = i.labels[0].textContent; tr.appendChild(th); tr.insertCell().textContent = rs(v);
      });
      var r = S.slip(sums.earn, sums.cut), warn = r.net < 0 ? T('The cuts are more than the money earned. Check the amounts.', 'कटौती कमाई से ज़्यादा है। रक़म जाँच लीजिए।')
        : r.overHalf ? T('The cuts are more than half of the money earned. Section 18(3) of the Code on Wages sets half as the most.', 'कटौती कमाई के आधे से ज़्यादा है। वेतन संहिता की धारा 18(3) में आधा ही सबसे ऊँची हद है।') : '';
      $('warn').hidden = !warn; $('warn').textContent = warn;
      $('o-earned').textContent = rs(r.earned); $('o-deducted').textContent = rs(r.deducted);
      $('o-net').textContent = r.net < 0 ? '–' : rs(r.net);
    }
    $('slip-tool').addEventListener('input', show);
    $('slip-tool').addEventListener('change', show);
    show();
  })();
})();
