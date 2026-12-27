/*
 * i18n.js — English or Hindi, chosen on the first screen and in Settings. window.I18N
 *
 *  - t(en, vars): text the code writes for both languages ("Send to {biz}" -> "{biz} को भेजें").
 *  - Everything else is put into Hindi as it is drawn: each piece of text on screen (and the
 *    placeholder, aria-label and title of each element) is looked up in the dictionary (hi.js):
 *    exactly, then with its numbers as # ("Free for up to # staff"), then as a pattern whose {0}
 *    stands for any text (a name, a date). Text inside translate="no", text boxes and the staff's own
 *    writing is left as it is. Screens are written in English as before; nothing reads text back.
 */
window.I18N = (function () {
  'use strict';
  var KEY = 'staffkart.lang';
  var lang = null;
  try { lang = localStorage.getItem(KEY); } catch (e) { /* private mode */ }
  if (lang !== 'en' && lang !== 'hi') lang = null;

  var HI = {}, NUM = {}, PAT = [];
  var NUMRE = /\d+(?:[.,]\d+)*/g;
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // Dictionary entries: plain, with # for numbers, or with {name} for any text
  function add(dict) {
    Object.keys(dict).forEach(function (en) {
      var hi = dict[en];
      HI[en] = hi;
      if (/\{\w+\}/.test(en)) {
        var names = [];
        var re = '^' + en.split(/(\{\w+\})/).map(function (part) {
          var m = /^\{(\w+)\}$/.exec(part);
          if (m) { names.push(m[1]); return '(.+?)'; }
          return esc(part).replace(/#/g, '(\\d+(?:[.,]\\d+)*)');
        }).join('') + '$';
        PAT.push({ re: new RegExp(re), names: names, en: en, hi: hi });
      } else if (en.indexOf('#') >= 0) NUM[en] = hi;
    });
    memo.clear();
  }

  function chosen() { return !!lang; }
  function current() { return lang || 'en'; }
  function isHi() { return lang === 'hi'; }

  function fill(s, vars) {
    return vars ? s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }) : s;
  }
  // Text written in the code: the Hindi when Hindi is on and there is one
  function t(en, vars) { return fill(isHi() && HI[en] != null ? HI[en] : en, vars); }
  // Both languages, Hindi first when Hindi is on (for documents everyone must understand)
  function both(en, vars) { var h = HI[en] != null ? fill(HI[en], vars) : null, e = fill(en, vars); return h ? (isHi() ? [h, e] : [e, h]) : [e]; }

  // ---------- putting drawn text into Hindi ----------
  var memo = new Map();
  function numbersIn(hiTpl, nums) {
    var i = 0;
    return /#\d/.test(hiTpl) ? hiTpl.replace(/#(\d)/g, function (m, k) { return nums[+k - 1] != null ? nums[+k - 1] : m; })
      : hiTpl.replace(/#/g, function () { return nums[i++] != null ? nums[i - 1] : '#'; });
  }
  function lookup(core, deep) {
    if (HI[core] != null && !/\{\w+\}/.test(core)) return HI[core];
    var nums = [], k = core.replace(NUMRE, function (m) { nums.push(m); return '#'; });
    if (nums.length && NUM[k] != null) return numbersIn(NUM[k], nums);
    if (!deep) return null;
    for (var i = 0; i < PAT.length; i++) {
      var p = PAT[i], m = p.re.exec(core);
      if (!m) continue;
      var vars = {}, n = 0, numVals = [];
      // groups come in order of appearance: {names} and # numbers mixed
      var order = p.en.match(/\{\w+\}|#/g) || [];
      for (var j = 0; j < order.length; j++) {
        var val = m[j + 1];
        if (order[j] === '#') numVals.push(val);
        else { var inner = lookup(val.trim(), false); vars[p.names[n++]] = inner != null ? val.replace(val.trim(), inner) : val; }
      }
      return numbersIn(fill(p.hi, vars), numVals);
    }
    return null;
  }
  function tr(text) {
    var core = text.trim();
    if (!core || !/[A-Za-z]/.test(core)) return null;
    var r;
    if (memo.has(core)) r = memo.get(core);
    else {
      r = lookup(core, true);
      if (memo.size > 4000) memo.clear();
      memo.set(core, r);
    }
    if (r == null) return null;
    var at = text.indexOf(core);
    return text.slice(0, at) + r + text.slice(at + core.length);
  }

  var ATTRS = ['placeholder', 'aria-label', 'title'];
  function rejected(el) {
    return el.nodeType === 1 && (el.getAttribute('translate') === 'no' || el.tagName === 'TEXTAREA' ||
      el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.isContentEditable);
  }
  function insideRejected(el) {
    for (; el && el.nodeType === 1; el = el.parentNode) if (rejected(el)) return true;
    return false;
  }
  function textNode(n) { var r = tr(n.data); if (r != null && r !== n.data) n.data = r; }
  function attrs(el) {
    // A choice without its own value keeps the English one (the code reads values, never labels)
    if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', el.textContent);
    for (var i = 0; i < ATTRS.length; i++) {
      var v = el.getAttribute(ATTRS[i]);
      if (v) { var r = tr(v); if (r != null && r !== v) el.setAttribute(ATTRS[i], r); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return textNode(root);
    if (root.nodeType !== 1) return;
    if (root.tagName === 'TEXTAREA') return attrs(root); // its placeholder, never what was typed
    if (rejected(root)) return;
    attrs(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (n.nodeType === 1 && n.tagName === 'TEXTAREA') attrs(n);
        return n.nodeType === 1 && rejected(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    for (var n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) textNode(n); else attrs(n); }
  }
  // Runs before the page is painted (a microtask), so English never shows
  var observer = new MutationObserver(function (list) {
    if (!isHi()) return;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m.type === 'childList') {
        if (insideRejected(m.target)) continue;
        for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
      } else if (m.type === 'characterData') {
        if (!insideRejected(m.target.parentNode)) textNode(m.target);
      } else if (!insideRejected(m.target.tagName === 'TEXTAREA' ? m.target.parentNode : m.target)) attrs(m.target);
    }
  });

  // Month and day names are used by the date helpers (UI.fmtDate, the calendars…)
  var NAMES = {
    en: { MON: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      DOW: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      DAYS: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
    hi: { MON: ['जन॰', 'फ़र॰', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुल॰', 'अग॰', 'सित॰', 'अक्टू॰', 'नव॰', 'दिस॰'],
      DOW: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
      DAYS: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'] }
  };
  function apply() {
    var U = window.UI, names = NAMES[current()];
    if (U) ['MON', 'DOW', 'DAYS'].forEach(function (k) { if (U[k]) U[k].splice.apply(U[k], [0, U[k].length].concat(names[k])); });
    document.documentElement.lang = current();
    if (isHi() && document.body) walk(document.body);
  }
  function set(l) {
    lang = l === 'hi' ? 'hi' : 'en';
    try { localStorage.setItem(KEY, lang); } catch (e) { /* private mode */ }
    apply();
  }

  if (document.body) observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  apply();

  return { add: add, t: t, both: both, set: set, chosen: chosen, current: current, isHi: isHi, apply: apply, tr: tr };
})();
