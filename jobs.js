/*
 * The public jobs pages: jobs.html (the list) and jobs.html?id=… (one job). Read-only, no sign-in; firestore.rules lets
 * anyone read a live job. What a shop wrote goes in as text only (textContent), never as HTML.
 */
(function () {
  'use strict';
  var box = document.getElementById('jobs'); if (!box) return;
  var HI = document.documentElement.lang === 'hi', M = window.JobMatch, KEEP = 5 * 60000, SITE = box.dataset.site;
  var T = function (en, hi) { return HI ? hi : en; }, $ = function (id) { return document.getElementById(id); };
  var WORK = T(M.WORK, { sales: 'काउंटर सेल्स', helper: 'हेल्पर', cashier: 'कैशियर', delivery: 'डिलीवरी', cook: 'रसोइया', tailor: 'दर्ज़ी', cleaner: 'सफ़ाई', guard: 'सिक्योरिटी गार्ड', office: 'ऑफ़िस का काम', other: 'दूसरा काम' });
  var EXP = T({ 0: 'No experience needed', 1: '1 year or more', 3: '3 years or more' }, { 0: 'अनुभव ज़रूरी नहीं', 1: '1 साल या ज़्यादा', 3: '3 साल या ज़्यादा' });
  var DAYS = T(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार']);
  var id = new URLSearchParams(location.search).get('id'), jobs = [], here = null;

  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  function link(cls, text, href) { var a = el('a', cls, text); a.href = href; return a; }
  function add(to) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) to.appendChild(arguments[i]); return to; }
  function rs(n) { return '₹' + n.toLocaleString('en-IN'); }
  function pay(j) { return rs(j.payFrom) + T(' to ', ' से ') + rs(j.payTo); }
  function hm(s) { var p = s.split(':'), h = +p[0]; return (h % 12 || 12) + ':' + p[1] + (h < 12 ? ' AM' : ' PM'); }
  function hours(j) { return hm(j.open) + T(' to ', ' से ') + hm(j.close); }
  function city(j) { return j.city.replace(/(^|\s)\S/g, function (x) { return x.toUpperCase(); }); }
  function art(j) { var p = el('span', 'jpic'); p.setAttribute('aria-hidden', 'true'); p.innerHTML = Art.front(j.art, j.shop); return p; } // Art escapes the name

  // ---------- reading ----------
  function plain(v) {
    if ('integerValue' in v) return +v.integerValue;
    if ('doubleValue' in v) return v.doubleValue;
    if ('timestampValue' in v) return Date.parse(v.timestampValue);
    return 'stringValue' in v ? v.stringValue : 'booleanValue' in v ? v.booleanValue : null;
  }
  function ask(what, body) {
    var root = 'projects/' + box.dataset.project + '/databases/(default)/documents';
    if (what === 'batchGet') body = { documents: [root + body] };
    return fetch('https://firestore.googleapis.com/v1/' + root + ':' + what, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { if (r.status === 403 && what === 'batchGet') return []; if (!r.ok) throw new Error(r.status); return r.json(); }); // 403: a closed job, or Jobs is not switched on in firestore.rules yet
  }
  // ponytail: every visitor reads the whole list (up to 300 jobs), kept 5 minutes per tab. The free Firebase plan allows
  // 50,000 reads a day; with many jobs or visitors, let the service in server/ hand out one shared copy instead
  function load() {
    try { var old = JSON.parse(sessionStorage.getItem('staffkart.jobs')); if (old && Date.now() - old.at < KEEP) return Promise.resolve(old); } catch (e) { /* none kept */ }
    return ask('batchGet', '/config/jobs').then(function (r) {
      var f = r[0] && r[0].found, open = f && f.fields.cities && (f.fields.cities.arrayValue.values || []).length;
      if (!open) return { at: Date.now(), open: false, jobs: [] };
      return ask('runQuery', { structuredQuery: { from: [{ collectionId: 'jobs' }], where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'live' } } }, limit: 300 } }).then(function (rows) {
        return { at: Date.now(), open: true, jobs: rows.filter(function (x) { return x.document; }).map(function (x) { return job(x.document); }) };
      });
    }).then(function (d) { try { sessionStorage.setItem('staffkart.jobs', JSON.stringify(d)); } catch (e) { /* full: read again next time */ } return d; });
  }

  // One job alone: a link shared in a busy group must not read the whole list each time
  function one() {
    try { var old = JSON.parse(sessionStorage.getItem('staffkart.jobs')); if (old && Date.now() - old.at < KEEP) return Promise.resolve(old); } catch (e) { /* none kept */ }
    if (!/^[A-Za-z0-9]{20}$/.test(id)) return Promise.resolve({ jobs: [] });
    return ask('batchGet', '/jobs/' + id).then(function (r) { return { jobs: r[0] && r[0].found ? [job(r[0].found)] : [] }; });
  }
  function job(doc) { var j = { id: doc.name.split('/').pop() }; Object.keys(doc.fields).forEach(function (k) { j[k] = plain(doc.fields[k]); }); return j; }

  // ---------- the list ----------
  function card(j) {
    var a = link('job', null, '?id=' + encodeURIComponent(j.id)), b = el('span', 'jbody'), km = M.km(j, here);
    add(b, el('strong', '', WORK[j.work]), el('span', '', j.shop + ', ' + j.area), el('b', '', pay(j)), el('span', 'hint', hours(j) + ' · ' + EXP[j.exp] + (km == null ? '' : ' · ' + km + T(' km away', ' किमी दूर'))));
    return add(a, art(j), b);
  }
  function empty(title, text) { $('jlist').textContent = ''; add($('jlist'), add(el('div', 'card'), el('h2', '', title), el('p', '', text))); }
  function cards(l) { var g = el('div', 'jgrid'); l.forEach(function (j) { g.appendChild(card(j)); }); $('jlist').textContent = ''; $('jlist').appendChild(g); }
  function list() {
    var l = M.search(jobs, { q: $('jq').value, work: $('jwork').value, payFrom: +$('jpay').value, exp: $('jexp').value === '' ? '' : +$('jexp').value, sort: $('jsort').value }, here);
    $('jcount').textContent = l.length ? T(l.length === 1 ? '1 job' : l.length + ' jobs', l.length + ' नौकरियाँ') : '';
    if (l.length) cards(l); else empty(T('No job fits this search', 'इस खोज में कोई नौकरी नहीं मिली'), T('Change the search, or look again soon. Shops put up jobs any day.', 'खोज बदलें, या जल्दी फिर देखें। दुकानें किसी भी दिन नौकरी डाल सकती हैं।'));
  }
  function showList() {
    Object.keys(WORK).forEach(function (w) { $('jwork').add(new Option(WORK[w], w)); });
    $('jfind').hidden = false; list();
    ['jq', 'jwork', 'jpay', 'jexp'].forEach(function (x) { $(x).addEventListener('input', list); });
    $('jsort').addEventListener('input', function () {
      $('jerr').textContent = '';
      if (this.value !== 'near' || here) return list();
      navigator.geolocation.getCurrentPosition(function (p) { here = { lat: p.coords.latitude, lng: p.coords.longitude }; list(); }, function () {
        $('jsort').value = 'new'; list(); $('jerr').textContent = T('Your location is switched off, so the newest jobs come first.', 'आपकी लोकेशन बंद है, इसलिए सबसे नई नौकरियाँ पहले हैं।');
      }, { maximumAge: 600000, timeout: 15000 });
    });
  }

  // ---------- one job ----------
  function head(tag, attrs, text) { var x = el(tag, '', text); Object.keys(attrs).forEach(function (k) { x.setAttribute(k, attrs[k]); }); document.head.appendChild(x); }
  function iso(ms) { return new Date(ms).toISOString(); }
  function html(s) { return s.replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  // What Google Jobs reads: https://schema.org/JobPosting
  function posting(j) {
    return { '@context': 'https://schema.org', '@type': 'JobPosting', title: WORK[j.work], description: '<p>' + html(j.note) + '</p><p>' + html(hours(j) + '. ' + EXP[j.exp]) + '.</p>', datePosted: iso(j.at), validThrough: iso(j.until),
      employmentType: 'FULL_TIME', totalJobOpenings: j.people, directApply: false, identifier: { '@type': 'PropertyValue', name: 'StaffKart', value: j.id }, hiringOrganization: { '@type': 'Organization', name: j.shop },
      jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', streetAddress: j.area, addressLocality: city(j), addressCountry: 'IN' } },
      baseSalary: { '@type': 'MonetaryAmount', currency: 'INR', value: { '@type': 'QuantitativeValue', minValue: j.payFrom, maxValue: j.payTo, unitText: 'MONTH' } } };
  }
  function others(j) { var l = M.search(jobs, {}).filter(function (x) { return x.id !== id; }).sort(function (a, b) { return j ? (b.work === j.work) - (a.work === j.work) : 0; }).slice(0, 6); $('jmore').hidden = !l.length; if (l.length) cards(l); else empty(T('No other jobs right now', 'अभी और कोई नौकरी नहीं'), T('Look again soon.', 'जल्दी फिर देखें।')); }
  function askOthers(j) {
    var b = el('button', 'btn', T('Show other jobs', 'और नौकरियाँ दिखाएँ')); b.id = 'jothers'; $('jlist').textContent = ''; $('jlist').appendChild(b);
    b.addEventListener('click', function () { b.disabled = true; load().then(function (d) { jobs = open(d); others(jobs.filter(function (x) { return x.id === id; })[0]); }).catch(failed); });
  }
  function open(d) { return d.jobs.filter(function (j) { return j.until > Date.now(); }); }
  function showOne() {
    var j = jobs.filter(function (x) { return x.id === id; })[0], one = $('jone'), back = link('', T('← All jobs', '← सारी नौकरियाँ'), location.pathname.split('/').pop());
    one.hidden = false; askOthers(j);
    if (!j) { head('meta', { name: 'robots', content: 'noindex' }); add(one, el('h2', '', T('This job is no longer open', 'यह नौकरी अब खुली नहीं है')), el('p', '', T('It has been filled or taken down.', 'यह भर गई है या हटा दी गई है।')), back); return; }
    var url = SITE + location.pathname.split('/').pop() + '?id=' + encodeURIComponent(j.id), facts = el('dl', 'jfacts');
    $('jh').textContent = WORK[j.work]; $('jsub').textContent = j.shop + ', ' + j.area + ', ' + city(j); document.title = WORK[j.work] + ', ' + j.shop + ' · StaffKart';
    head('script', { type: 'application/ld+json' }, JSON.stringify(posting(j)));
    [[T('Pay a month', 'महीने का वेतन'), pay(j)], [T('Hours', 'समय'), hours(j)], [T('Weekly off', 'हफ़्ते की छुट्टी'), j.off < 0 ? T('Agreed with you', 'आपसे बात करके तय होगी') : DAYS[j.off]], [T('Experience', 'अनुभव'), EXP[j.exp]], [T('People needed', 'कितने लोग चाहिए'), j.people]]
      .forEach(function (f) { add(facts, add(el('div'), el('dt', '', f[0]), el('dd', '', f[1]))); });
    var apply = link('btn blue', T('Apply free', 'मुफ़्त आवेदन करें'), 'app/?job=' + encodeURIComponent(j.id)), wa = link('btn', T('Share on WhatsApp', 'WhatsApp पर भेजें'), 'https://wa.me/?text=' + encodeURIComponent(WORK[j.work] + ', ' + j.shop + ', ' + pay(j) + '\n' + url));
    apply.id = 'japply'; wa.id = 'jwa'; wa.target = '_blank'; wa.rel = 'noopener';
    add(one, art(j), facts, el('h2', '', T('The work', 'काम')), el('p', 'jnote', j.note), add(el('p', 'warn'), el('b', '', T('Never pay for a job. ', 'नौकरी के लिए कभी पैसे न दें। ')), T(document.createTextNode('No shop on StaffKart may ask you for a fee, deposit or training money.'), document.createTextNode('StaffKart की कोई दुकान आपसे फ़ीस, जमा या ट्रेनिंग का पैसा नहीं माँग सकती।'))),
      add(el('div', 'acts'), apply, wa), el('p', 'hint', T('You sign in with Google to apply. The shop gives its exact address when it opens your contact.', 'आवेदन के लिए Google से साइन इन करें। दुकान आपका संपर्क खोलने पर अपना पूरा पता देती है।')), back);
  }

  // The page's one true address, and the same page in the other language, with the job in them
  if (id) document.querySelectorAll('.langs a, link[rel=alternate]').forEach(function (a) { a.setAttribute('href', a.getAttribute('href').split('?')[0] + '?id=' + encodeURIComponent(id)); });
  head('link', { rel: 'canonical', href: SITE + location.pathname.split('/').pop() + (id ? '?id=' + encodeURIComponent(id) : '') });
  function start() {
    (id ? one() : load()).then(function (d) {
      jobs = open(d);
      if (id) return showOne();
      if (!d.open) return empty(T('Jobs open soon', 'नौकरियाँ जल्दी शुरू होंगी'), T('We are checking the first shops. Look again in a few days.', 'हम पहली दुकानों की जाँच कर रहे हैं। कुछ दिन में फिर देखें।'));
      showList();
    }).catch(failed);
  }
  function failed(e) {
      console.warn('jobs', e && e.message);
      empty(T('The jobs did not load', 'नौकरियाँ नहीं खुलीं'), T('Check your internet and try again.', 'इंटरनेट देखें और फिर कोशिश करें।'));
      var b = el('button', 'btn', T('Try again', 'फिर कोशिश करें')); b.id = 'jagain'; b.addEventListener('click', function () { location.reload(); }); $('jlist').firstChild.appendChild(b);
  }
  start();
})();
