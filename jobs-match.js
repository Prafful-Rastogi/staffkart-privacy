/*
 * jobs-match.js: how well a person and a job fit, and the job search. Pure functions, like rules.js:
 * window.JobMatch in the app and on staffkart.in/jobs.html, require() in Node for the tests.
 *
 *   job:    { shop, work, payFrom, payTo, exp, note, area, city, lat, lng, at }
 *   person: { did, years, payFrom, payTo, start, km } (an application), or lat and lng instead of km (someone looking)
 *
 * The points only sort people and jobs; they never hide or refuse anyone.
 */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.JobMatch = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var WORK = { sales: 'Counter sales', helper: 'Helper', cashier: 'Cashier', delivery: 'Delivery', cook: 'Cook', tailor: 'Tailor', cleaner: 'Cleaning', guard: 'Security guard', office: 'Office work', other: 'Other work' };
  // The words people type for each kind of work, in Hindi and in Hindi written with English letters
  var ALSO = {
    sales: 'salesman saleswoman salesgirl shop dukan bechna सेल्स सेल्समैन काउंटर दुकान', helper: 'helpar majdoor mazdoor sahayak हेल्पर सहायक मज़दूर मजदूर', cashier: 'billing cash hisab कैशियर बिलिंग कैश',
    delivery: 'delivery boy rider bike driver डिलीवरी राइडर ड्राइवर', cook: 'chef kitchen rasoiya khana halwai रसोइया कुक हलवाई', tailor: 'darzi darji stitching silai दर्ज़ी दर्जी टेलर सिलाई',
    cleaner: 'cleaner sweeper housekeeping safai सफ़ाई सफाई क्लीनर', guard: 'watchman chowkidar guard गार्ड चौकीदार सिक्योरिटी', office: 'computer accounts data entry daftar ऑफ़िस ऑफिस कंप्यूटर', other: 'अन्य'
  };
  // The same keys are in firestore.rules → validSkills
  var SKILLS = { billing: 'Billing', stock: 'Stock keeping', customers: 'Talking to customers', computer: 'Computer', tally: 'Tally', upi: 'UPI and card payments', bike: 'Rides a bike', car: 'Drives a car', cooking: 'Cooking', stitching: 'Stitching', repair: 'Repairs', packing: 'Packing' };
  var LANGS = { hi: 'Hindi', en: 'English', pa: 'Punjabi', ur: 'Urdu', bn: 'Bengali', gu: 'Gujarati', mr: 'Marathi', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', or: 'Odia', as: 'Assamese' };
  var GOOD = 70, DAY = 864e5, RUNS = 30, MORE = 15; // days a job runs, and once more if nobody applied

  function ms(t) { return t && t.toMillis ? t.toMillis() : +t || 0; }
  // When it could first be seen: a job is often written days before its shop is approved, and the 30 days start then
  function came(j) { return Math.max(ms(j.at), j.until ? ms(j.until) - (RUNS + (j.extended ? MORE : 0)) * DAY : 0); }
  // Jobs keep their place only to about a kilometre, so whole kilometres are all that can be said
  function km(j, p) {
    if (p && p.km != null) return p.km;
    if (!p || p.lat == null || p.lng == null || j.lat == null) return null;
    var r = Math.PI / 180, a = Math.pow(Math.sin((j.lat - p.lat) * r / 2), 2) + Math.cos(p.lat * r) * Math.cos(j.lat * r) * Math.pow(Math.sin((j.lng - p.lng) * r / 2), 2);
    return Math.max(1, Math.round(12742 * Math.asin(Math.sqrt(a))));
  }
  function score(j, p) {
    p = p || {};
    var far = km(j, p);
    return (p.did === j.work ? 40 : 0) +
      (!p.payFrom ? 0 : j.payTo >= p.payFrom ? 25 : j.payTo >= p.payFrom * 0.85 ? 12 : 0) +
      (far == null ? 10 : far <= 2 ? 20 : far <= 5 ? 15 : far <= 10 ? 8 : 0) +
      (p.years >= j.exp ? 10 : 0) +
      (p.start == null ? 0 : p.start <= 7 ? 5 : p.start <= 15 ? 3 : 0);
  }
  function text(j) { return [j.shop, j.area, j.city, j.note, WORK[j.work], ALSO[j.work]].join(' ').toLowerCase(); }
  function given(v) { return v != null && v !== ''; }

  // f: { q, work, payFrom, exp (years they have, at most), km, sort: 'best' | 'near' | 'new' | 'pay' }
  function search(jobs, f, p) {
    f = f || {};
    var words = (f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var newest = function (a, b) { return came(b) - came(a); }, by = {
      best: function (a, b) { return score(b, p) - score(a, p); },
      near: function (a, b) { var x = km(a, p), y = km(b, p); return x == null || y == null ? 0 : x - y; },
      pay: function (a, b) { return b.payTo - a.payTo || b.payFrom - a.payFrom; }
    }[f.sort];
    return jobs.filter(function (j) {
      var far = km(j, p), all = words.length && text(j);
      return (!f.work || j.work === f.work) && (!f.payFrom || j.payTo >= f.payFrom) && (!given(f.exp) || j.exp <= f.exp) && (!f.km || far == null || far <= f.km) &&
        words.every(function (w) { return all.indexOf(w) >= 0; });
    }).sort(function (a, b) { return (by && by(a, b)) || newest(a, b); });
  }
  function fresh(jobs, alert, seenAt) {
    if (!alert) return 0;
    return search(jobs, { work: alert.work, payFrom: alert.payFrom }).filter(function (j) { return came(j) > ms(seenAt); }).length;
  }

  return { WORK: WORK, SKILLS: SKILLS, LANGS: LANGS, GOOD: GOOD, RUNS: RUNS, MORE: MORE, came: came, km: km, score: score, search: search, fresh: fresh };
});
