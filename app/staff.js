/*
 * staff.js: what staff see after signing in with Google: today's check-in / check-out
 * (live photo + location inside the store), applying for leave with the deadline and the
 * daily leave limit shown before they send it, their leaves, their attendance calendar and
 * payslips. Home, Leave, Attendance, Payslips and Settings sit in the bottom bar. window.Staff
 */
window.Staff = (function () {
  'use strict';
  var U = window.UI, $ = U.$, $all = U.$all, esc = U.esc;
  function A() { return window.App; }
  var CATEGORY = { personal: 'Personal', medical: 'Medical', emergency: 'Emergency', other: 'Other' };

  function me() { return Biz.cache.myStaff || null; }
  function bizName() { return (Biz.cache.biz && Biz.cache.biz.name) || (me() && me().bizName) || Biz.savedBizName() || 'Your shop'; }
  function myStores() {
    var s = me() || {}, ids = Array.isArray(s.storeIds) ? s.storeIds : [];
    return Biz.cache.stores.filter(function (st) { return st.active !== false && (!ids.length || ids.indexOf(st.id) >= 0); });
  }
  function shift() { return Rules.shiftOf(me() || {}, Biz.settings()); }
  function canWork() { var s = me(); return !!(s && s.status === 'active' && !s.blocked); }
  function firstName() { var n = (me() && me().name) || Firebase.displayName() || ''; return n.split(/\s+/)[0]; }
  function storeName(id) { var st = Biz.cache.stores.filter(function (x) { return x.id === id; })[0]; return st ? st.name : 'Store'; }

  // ================= NOTICE TO STAFF (once per login and business, before they start) =================
  function photoDays() { return Rules.photoDays(Biz.settings()); }
  function legal() { return (window.APP_CONFIG && APP_CONFIG.legal) || {}; }
  // The notice to staff in English and Hindi: what the business sees about them (also in the rule book)
  function noticeParts(name, days) {
    var b = esc(name), L = legal();
    return {
      en: '<p class="small" style="margin-top:0">' + b + ' uses StaffKart for attendance, leave and salary. ' + b + ' can see:</p><ul class="small notice-list">' +
      '<li>Your name, phone or email, shift and the stores you work at.</li>' +
      '<li>When you check in or out: the time, the store, your phone’s location at that moment (or, if it is weak, the shop’s Wi-Fi near your phone) and a photo you take. If you leave early, the reason you give. Your location is not collected at any other time.</li>' +
      '<li>Your leave requests and the reasons you write. Only write health details you are happy for ' + b + ' to see.</li>' +
      '<li>Your attendance, salary (including any variable pay) and payslips.</li>' +
      '<li>When you accepted the rule book and how long you read it.</li></ul>' +
      '<p class="small">' + b + ' decides how this is used. StaffKart (run by ' + esc(L.operator || '') + ') keeps it for ' + b + ' on Google Cloud servers. To give support, the StaffKart team can see your work details (name, phone, email, employer, shift, stores, and joining and leaving dates), but not your attendance, photos, leave or salary. Check-in photos are deleted after ' + days + ' days.</p>' +
      '<p class="small">Something wrong? Profile → My record shows your record and lets you ask ' + b + ' to correct it. You can also write to StaffKart’s Grievance Officer at ' + esc(L.email || '') + '.</p>',
      hi: '<p class="small" style="margin-top:0">' + b + ' हाज़िरी, छुट्टी और वेतन के लिए StaffKart इस्तेमाल करता है। ' + b + ' ये देख सकता है:</p><ul class="small notice-list">' +
      '<li>आपका नाम, फ़ोन या ईमेल, शिफ़्ट और आप किस स्टोर में काम करते हैं।</li>' +
      '<li>चेक-इन या चेक-आउट के समय: समय, स्टोर, उस पल आपके फ़ोन की लोकेशन (या, वह कमज़ोर हो तो, आपके फ़ोन के पास दुकान का वाई-फ़ाई) और आपकी खींची फ़ोटो। बाकी किसी समय आपकी लोकेशन नहीं ली जाती। जल्दी जाने पर आपकी बताई वजह भी।</li>' +
      '<li>आपकी छुट्टी की अर्ज़ियाँ और उनमें लिखी वजह। सेहत की वही बात लिखें जो आप ' + b + ' को बताना चाहें।</li>' +
      '<li>आपकी हाज़िरी, वेतन (कोई वेरिएबल पे हो तो वह भी) और सैलरी स्लिप।</li>' +
      '<li>आपने नियम-पुस्तिका कब स्वीकार की और उसे कितनी देर पढ़ा।</li></ul>' +
      '<p class="small">इस जानकारी का इस्तेमाल कैसे हो, यह ' + b + ' तय करता है। StaffKart (संचालक: ' + esc(L.operatorHi || L.operator || '') + ') इसे ' + b + ' के लिए Google Cloud के सर्वर पर रखता है। मदद देने के लिए StaffKart की टीम आपके काम का विवरण (नाम, फ़ोन, ईमेल, मालिक का व्यापार, शिफ़्ट, स्टोर, जुड़ने और छोड़ने की तारीखें) देख सकती है, पर आपकी हाज़िरी, फ़ोटो, छुट्टी या वेतन नहीं। चेक-इन की फ़ोटो ' + days + ' दिन बाद मिटा दी जाती हैं।</p>' +
      '<p class="small">कुछ ग़लत है? Profile → My record में अपना रिकॉर्ड देखें और ' + b + ' से उसे सुधारने को कहें। आप StaffKart के शिकायत अधिकारी को ' + esc(L.email || '') + ' पर भी लिख सकते हैं।</p>'
    };
  }
  function noticeGate() {
    var n = noticeParts(bizName(), photoDays());
    var en = '<div data-lang="en" translate="no">' + n.en + '</div>', hi = '<div data-lang="hi" hidden lang="hi" translate="no">' + n.hi + '</div>';
    U.openModal('Before you start', '<div class="seg" style="margin-bottom:12px"><button class="active" data-set-lang="en">English</button><button data-set-lang="hi" lang="hi">हिंदी</button></div>' +
      en + hi +
      '<label class="check-row" style="margin:14px 0 4px"><input type="checkbox" class="cb" id="snAdult" /><span>I am 18 years or older<br><span class="small muted" lang="hi">मेरी उम्र 18 साल या उससे ज़्यादा है</span></span></label>' +
      '<p class="small muted" style="margin:8px 0 0">Under 18? StaffKart is not for you: tell ' + esc(bizName()) + ' and sign out. The full notice is in Profile.</p>' +
      '<div class="err" id="snErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="snOut">Sign out</button><button class="btn" id="snOk" disabled>OK, continue</button></div>',
      function (m) {
        $all('[data-set-lang]', m).forEach(function (btn) {
          btn.addEventListener('click', function () {
            var lang = btn.getAttribute('data-set-lang');
            $all('[data-set-lang]', m).forEach(function (x) { x.classList.toggle('active', x === btn); });
            $all('[data-lang]', m).forEach(function (x) { x.hidden = x.getAttribute('data-lang') !== lang; });
          });
        });
        $('#snAdult').addEventListener('change', function () { $('#snOk').disabled = !$('#snAdult').checked; });
        $('#snOut').addEventListener('click', function () { U.closeModal(); A().logout(); });
        $('#snOk').addEventListener('click', function () {
          if (!$('#snAdult').checked) return;
          // kept on this phone at once; the record in the cloud follows (and waits for the internet if needed)
          Biz.markNoticeRead().catch(function (e) { console.warn('notice', e && e.message); });
          U.closeModal();
        });
      }, { sticky: true });
  }

  // Before the first check-in on this phone: why the app needs the location and the camera
  function disclosureKey() { return 'staffkart.disclosure.punch.' + Firebase.uid(); }
  function punchDisclosure() {
    if (localStorage.getItem(disclosureKey())) return Promise.resolve(true);
    var b = esc(bizName());
    return new Promise(function (resolve) {
      U.openModal('Location and photo', '<p class="small" style="margin-top:0">To record your attendance, StaffKart reads your phone’s location <strong>once</strong> when you tap Check in or Check out, to confirm you are at the store, and asks you to take a photo. If the location is weak, it looks for the shop’s Wi-Fi nearby. ' +
        'Both are sent to ' + b + ' with the time.</p>' +
        '<p class="small">Your location is <strong>never</strong> collected at other times or in the background. Photos are deleted after ' + photoDays() + ' days.</p>' +
        (I18N.isHi() ? '' : '<p class="small muted" lang="hi">हाज़िरी के लिए, चेक-इन और चेक-आउट पर एक बार आपके फ़ोन की लोकेशन ली जाती है और एक फ़ोटो खींची जाती है। दोनों समय के साथ ' + b + ' को भेजे जाते हैं। बाकी समय लोकेशन नहीं ली जाती।</p>') +
        '<p class="small">Next, your phone may ask you to allow location and camera.</p>' +
        '<div class="btn-row"><button class="btn ghost" id="pdNo">Not now</button><button class="btn" id="pdOk">Continue</button></div>',
        function (m) {
          m._onClose = function () { resolve(false); };
          $('#pdNo').addEventListener('click', function () { U.closeModal(); });
          $('#pdOk').addEventListener('click', function () { localStorage.setItem(disclosureKey(), '1'); m._onClose = null; U.closeModal(); resolve(true); });
        });
    });
  }

  // ================= MORE THAN ONE EMPLOYER =================
  function renderChooseBiz() {
    var app = $('#app'), list = Biz.ctx().matches || [];
    app.innerHTML = U.appbar('Choose your shop') +
      '<div class="screen"><p class="small muted" style="margin-top:0">More than one business has added ' + esc(Firebase.email()) + '. Where do you work now?</p>' +
      list.map(function (m, i) {
        return '<div class="card choice" data-pick="' + i + '" role="button" tabindex="0"><div class="choice-ico">' + U.icon('store') + '</div><div style="flex:1;min-width:0"><div class="choice-title">' + esc(m.staff.bizName || 'Business') + '</div>' +
          '<div class="small muted">as ' + esc(m.staff.name || '') + (m.staff.status !== 'active' ? ' · left' : '') + '</div></div>' + U.chev() + '</div>';
      }).join('') + '<div class="err" id="cbErr"></div></div>';
    $all('[data-pick]').forEach(function (el) {
      el.addEventListener('click', function () {
        var m = list[+el.getAttribute('data-pick')];
        Biz.useStaffRecord(m).then(function () { A().startRole(); A().go('staffHome'); })
          .catch(function (e) { $('#cbErr').textContent = U.errText(e); });
      });
    });
  }

  // ================= JOINING: your details, invitations, the rule book =================
  var GENDERS = [['male', 'Male'], ['female', 'Female'], ['other', 'Other'], ['unsaid', 'Prefer not to say']];
  function genderLabel(g) { var x = GENDERS.filter(function (p) { return p[0] === g; })[0]; return x ? x[1] : '—'; }

  // A photo (of a letter or a resume) is made smaller (JPEG, at most 1600 px); a PDF is kept as it is, up to 600 KB
  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (file.type === 'application/pdf') {
        if (file.size > 600 * 1024) return reject(new Error(I18N.t('This PDF is too big (over 600 KB). Take a photo of it instead.')));
        var r = new FileReader();
        r.onload = function () { resolve({ name: file.name, type: 'application/pdf', data: r.result }); };
        r.onerror = function () { reject(new Error(I18N.t('Could not read this file.'))); };
        return r.readAsDataURL(file);
      }
      if (!/^image\//.test(file.type)) return reject(new Error(I18N.t('Choose a photo or a PDF.')));
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var data = c.toDataURL('image/jpeg', 0.75);
        if (data.length > 880000) data = c.toDataURL('image/jpeg', 0.5);
        if (data.length > 880000) return reject(new Error(I18N.t('This photo is too big. Choose a smaller one.')));
        resolve({ name: (file.name || 'letter').replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', data: data });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error(I18N.t('Could not open this photo. Choose a JPG or PNG.'))); };
      img.src = url;
    });
  }

  // A profile photo is a small square. The person moves and zooms the picture under a round frame, then saves:
  // save(photo) is given { name, type, data } and may return a promise, which closes the pop-up when it is done.
  function cropPhoto(src, save) {
    var img = new Image();
    img.src = src;
    return img.decode().catch(function () { throw new Error(I18N.t('Could not open this photo. Choose a JPG or PNG.')); }).then(function () {
      var fit = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), pic = document.createElement('canvas');
      var w = pic.width = Math.max(1, Math.round(img.naturalWidth * fit)), h = pic.height = Math.max(1, Math.round(img.naturalHeight * fit)), n = Math.min(w, h);
      pic.getContext('2d').drawImage(img, 0, 0, w, h);
      // what is in the middle of the frame, and how close; it starts at the upper part of a tall picture, where the face is
      var x = w / 2, y = (h - n) / 4 + n / 2, zoom = 1, MAX = 4, fingers = {};
      U.openModal('Move and crop', '<div class="crop" id="cropBox" tabindex="0" role="group" aria-label="Drag the photo to move it"></div>' +
        '<label class="field"><span>Zoom</span><input type="range" id="cropZoom" min="1" max="' + MAX + '" step="0.01" value="1" /></label>' +
        '<div class="hint">Drag the photo so your face is inside the circle.</div><div class="err" id="cropErr"></div>' +
        '<div class="btn-row"><button class="btn ghost" id="cropNo">Cancel</button><button class="btn" id="cropSave">Save photo</button></div>', function () {
        var box = $('#cropBox'), slide = $('#cropZoom');
        var scale = function () { return box.clientWidth / n * zoom; }; // screen pixels for one of the picture's
        var draw = function () {
          var half = n / zoom / 2, k = scale();
          x = Math.min(w - half, Math.max(half, x)); y = Math.min(h - half, Math.max(half, y)); // never past an edge
          pic.style.transform = 'translate(' + (box.clientWidth / 2 - x * k) + 'px,' + (box.clientWidth / 2 - y * k) + 'px) scale(' + k + ')';
          slide.value = zoom; slide.style.setProperty('--fill', (zoom - 1) / (MAX - 1) * 100 + '%');
        };
        // closer or further, keeping what is at (dx, dy) from the middle where it is
        var zoomTo = function (z, dx, dy) {
          var was = scale(); zoom = Math.min(MAX, Math.max(1, z)); var is = scale();
          x += dx / was - dx / is; y += dy / was - dy / is;
        };
        var hold = function () { // the middle of the fingers on it, and how far apart they are
          var f = Object.keys(fingers).map(function (id) { return fingers[id]; }), r = box.getBoundingClientRect(), a = f[0], b = f[1] || a;
          return { x: (a.x + b.x) / 2 - r.left - r.width / 2, y: (a.y + b.y) / 2 - r.top - r.height / 2, far: Math.hypot(a.x - b.x, a.y - b.y) };
        };
        box.appendChild(pic);
        new ResizeObserver(draw).observe(box); // the first time too
        box.addEventListener('pointerdown', function (e) {
          if (Object.keys(fingers).length > 1) return;
          box.setPointerCapture(e.pointerId); fingers[e.pointerId] = { x: e.clientX, y: e.clientY };
        });
        box.addEventListener('pointermove', function (e) {
          if (!fingers[e.pointerId]) return;
          var was = hold(); fingers[e.pointerId] = { x: e.clientX, y: e.clientY };
          var is = hold(), k = scale();
          x -= (is.x - was.x) / k; y -= (is.y - was.y) / k;
          if (was.far && is.far) zoomTo(zoom * is.far / was.far, is.x, is.y);
          draw();
        });
        ['pointerup', 'pointercancel'].forEach(function (t) { box.addEventListener(t, function (e) { delete fingers[e.pointerId]; }); });
        box.addEventListener('keydown', function (e) {
          var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
          e.preventDefault(); x -= d[0] * n / zoom / 20; y -= d[1] * n / zoom / 20; draw();
        });
        slide.addEventListener('input', function () { zoomTo(+slide.value, 0, 0); draw(); });
        $('#cropNo').addEventListener('click', U.closeModal);
        $('#cropSave').addEventListener('click', function () {
          var btn = this, out = document.createElement('canvas'), size = n / zoom;
          out.width = out.height = 240;
          var g = out.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 240, 240); // behind a see-through picture
          g.drawImage(pic, x - size / 2, y - size / 2, size, size, 0, 0, 240, 240);
          U.busy(btn, true, 'Saving…');
          Promise.resolve().then(function () { return save({ name: 'photo.jpg', type: 'image/jpeg', data: out.toDataURL('image/jpeg', 0.8) }); })
            .then(function () { if (btn.isConnected) U.closeModal(); }, function (e) { U.busy(btn, false); if (btn.isConnected) $('#cropErr').textContent = U.errText(e); });
        });
      }, { sticky: true });
    });
  }
  // From the camera or the gallery, then cropped; save(false) removes the one there is
  function pickPhoto(has, save, fail) {
    U.openModal('Profile photo', '<input type="file" id="ppFile" accept="image/*" hidden />' +
      '<button class="btn" id="ppCam">' + U.icon('camera') + 'Take a photo</button><button class="btn secondary" id="ppGal" style="margin-top:10px">' + U.icon('upload') + 'Choose from gallery</button>' +
      (has ? '<button class="btn text danger" id="ppDel" style="margin-top:10px">Remove photo</button>' : '') + '<button class="btn ghost" id="ppNo" style="margin-top:10px">Cancel</button>', function () {
      $('#ppNo').addEventListener('click', U.closeModal);
      $('#ppCam').addEventListener('click', function () {
        Device.capturePhoto('Profile photo', false, true).then(function (x) { return cropPhoto(x, save); }).catch(function (e) { if (e.message !== 'cancelled') fail(e); });
      });
      $('#ppGal').addEventListener('click', function () { $('#ppFile').click(); });
      $('#ppFile').addEventListener('change', function () {
        var f = this.files[0]; if (!f) return;
        var url = URL.createObjectURL(f);
        U.closeModal();
        cropPhoto(url, save).catch(fail).finally(function () { URL.revokeObjectURL(url); });
      });
      if (has) $('#ppDel').addEventListener('click', function () {
        var btn = this; U.busy(btn, true);
        Promise.resolve().then(function () { return save(false); }).then(function () { if (btn.isConnected) U.closeModal(); }, function (e) { if (btn.isConnected) U.closeModal(); fail(e); });
      });
    });
  }
  // Someone whose details are saved already: their photo is saved by itself, straight away
  function keepPhoto(photo) {
    var c = Biz.ctx();
    return Biz.saveProfile(null, { photo: photo }).then(function () {
      if (c.profile) c.profile.photoAt = photo ? Date.now() : null;
      U.toast(photo ? 'Photo saved' : 'Photo removed');
    });
  }

  // A staff member's details: who they are, where they live, their past jobs (each with its letter) and
  // a resume. Given once before joining and kept up to date; the businesses they join see them.
  function fileRow(slot, name) {
    return '<div class="file-row" data-file="' + slot + '"><input type="file" id="pfFile-' + slot + '" accept="image/*,application/pdf" hidden />' +
      (name ? '<span class="small one-line" translate="no">' + U.icon('file') + ' ' + esc(name) + '</span><button type="button" class="btn text sm" data-fdel>Remove</button>'
        : '<button type="button" class="btn ghost sm" data-fadd>' + U.icon('upload') + (slot === 'resume' ? 'Add your resume' : 'Add the letter') + '</button>') + '</div>';
  }
  function renderProfile() {
    var app = $('#app'), c = Biz.ctx();
    if (c.profile === undefined) { // staff who joined: their details are read once
      app.innerHTML = U.appbar('My details', { back: true }) + '<div class="screen">' + U.skel() + '</div>';
      A().wireBar();
      Biz.myProfile().then(function (x) { c.profile = x || null; }, function () { c.profile = null; })
        .then(function () { if (A().state.route === 'staffProfile') renderProfile(); });
      return;
    }
    var p = c.profile || {}, a = p.address || {}, joined = c.role === 'staff', editing = !!c.profile || joined;
    var exp = p.fresher === true ? 'fresher' : p.fresher === false ? 'exp' : '';
    var parts = (p.name || Firebase.displayName() || '').trim().split(/\s+/);
    var first = p.firstName != null ? p.firstName : parts[0] || '', last = p.lastName != null ? p.lastName : parts.slice(1).join(' ');
    // Past jobs; each keeps its letter's slot (job1-job3), so removing a job removes only its own letter.
    // Someone who filled the older form starts with their last workplace.
    var jobs = (p.jobs || []).map(function (j) { return Object.assign({}, j); });
    if (!jobs.length && p.lastWorkplace) jobs.push({ shop: p.lastWorkplace, slot: 1 });
    var files = {}; // slot -> a new file, or false: remove the saved one
    if (p.letter) files.letter = false; // the older form's single letter goes when these details are saved
    var cities = function (st) { return India.cities(st); };
    var cityKnown = !a.city || cities(a.state).indexOf(a.city) >= 0;
    var input = function (id, val, more) { return '<input id="' + id + '" value="' + esc(val == null ? '' : val) + '"' + (more || '') + ' />'; };
    app.innerHTML = U.appbar('My details', { back: true }) +
      '<div class="screen"><p class="small muted" style="margin-top:0">The business you join sees these details. Only your first name, age and mobile number are needed now: add the rest any time in Profile → My details.</p>' +
      '<div class="photo-row" id="pfPhoto"></div>' +
      '<h2 class="section">About you</h2><div class="card">' +
      '<div class="grid2">' + U.field('First name', input('pfFirst', first, ' autocomplete="given-name" maxlength="40"')) +
      U.field('Last name (optional)', input('pfLastName', last, ' autocomplete="family-name" maxlength="40"')) + '</div>' +
      U.field('Father’s name (optional)', input('pfFather', p.fatherName, ' maxlength="80"')) +
      '<div class="grid2">' + U.field('Age', input('pfAge', p.age, ' type="number" inputmode="numeric" min="18" max="100" placeholder="e.g. 24"')) +
      U.field('Gender (optional)', '<select id="pfGender"><option value="">Choose…</option>' + GENDERS.map(function (g) {
        return '<option value="' + g[0] + '"' + (p.gender === g[0] ? ' selected' : '') + '>' + g[1] + '</option>';
      }).join('') + '</select>') + '</div>' +
      U.field('Mobile number', '<div class="prefixed"><span>+91</span>' + input('pfPhone', p.phone, ' type="tel" inputmode="numeric" maxlength="18" autocomplete="tel-national" placeholder="10-digit mobile number"') + '</div>') +
      '</div>' +
      '<h2 class="section">Address (optional)</h2><div class="card">' +
      U.field('House, street and area', '<textarea id="pfLine" rows="2" maxlength="200" placeholder="e.g. 12, Gandhi Nagar, near the bus stand">' + esc(a.line || '') + '</textarea>') +
      U.field('State', '<select id="pfState"><option value="">Choose…</option>' + India.states().map(function (st) {
        return '<option value="' + esc(st) + '"' + (a.state === st ? ' selected' : '') + '>' + esc(st) + '</option>';
      }).join('') + '</select>') +
      '<div class="grid2">' + U.field('City / district', '<select id="pfCity" translate="no"></select>') +
      U.field('PIN code', input('pfPin', a.pin, ' inputmode="numeric" maxlength="6" autocomplete="postal-code" placeholder="6 digits"')) + '</div>' +
      '<div id="pfCityOther"' + (cityKnown ? ' hidden' : '') + '>' + U.field('City name', input('pfCityName', cityKnown ? '' : a.city, ' maxlength="60"')) + '</div>' +
      '</div>' +
      '<h2 class="section">Work experience (optional)</h2><div class="card">' +
      '<div class="seg" id="pfExp"><button type="button" data-exp="fresher"' + (exp === 'fresher' ? ' class="active"' : '') + '>Fresher</button>' +
      '<button type="button" data-exp="exp"' + (exp === 'exp' ? ' class="active"' : '') + '>I have experience</button></div>' +
      '<div id="pfJobs"' + (exp === 'exp' ? '' : ' hidden') + '></div></div>' +
      '<h2 class="section">Resume (optional)</h2><div class="card"><div id="pfResume"></div><div class="hint">A photo or PDF of your resume (CV).</div></div>' +
      '<div class="err" id="pfErr"></div>' +
      '<div class="save-bar"><button class="btn" id="pfSave">' + (editing ? 'Save' : 'Save and continue') + '</button></div></div>';
    A().wireBar();
    var err = function (m, vars) { $('#pfErr').textContent = m ? I18N.t(m, vars) : ''; if (m) $('#pfErr').scrollIntoView({ block: 'center' }); };

    function drawCities(fresh) {
      var st = $('#pfState').value, list = cities(st), cur = fresh ? '' : cityKnown ? a.city : '__other';
      $('#pfCity').disabled = !st;
      $('#pfCity').innerHTML = '<option value="">' + esc(I18N.t('Choose…')) + '</option>' +
        list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') +
        (st ? '<option value="__other"' + (cur === '__other' ? ' selected' : '') + '>' + esc(I18N.t('Other city')) + '</option>' : '');
      $('#pfCityOther').hidden = $('#pfCity').value !== '__other';
    }
    drawCities();
    $('#pfState').addEventListener('change', function () { drawCities(true); });
    $('#pfCity').addEventListener('change', function () { $('#pfCityOther').hidden = this.value !== '__other'; });
    $all('#pfPhone, #pfPin').forEach(function (el) { el.addEventListener('input', function () { el.value = el.value.replace(/\D/g, ''); }); });

    // The profile photo: the one just picked, else the saved one
    function drawPhoto(saved) {
      var box = $('#pfPhoto'); if (!box) return;
      var pic = files.photo ? files.photo.data : files.photo === false ? '' : saved;
      box.innerHTML = U.avatar((first + ' ' + last).trim(), pic, 'xl') + '<button type="button" class="btn ghost sm" id="pfPic">' + U.icon('camera') + (pic ? 'Change photo' : 'Add a profile photo') + '</button><div class="hint">Your employer sees it next to your name.</div>';
      $('#pfPic').addEventListener('click', function () {
        err('');
        pickPhoto(!!pic, function (x) {
          if (c.profile) return keepPhoto(x).then(function () { drawPhoto(x ? x.data : ''); });
          files.photo = x; drawPhoto(saved); // the first time: together with the details
        }, function (e) { err(e.message); });
      });
    }
    drawPhoto('');
    if (p.photoAt) Biz.fileOf(Firebase.uid(), 'photo').then(function (f) { if (f) drawPhoto(Biz.picture(f.data) || ''); }, function () { /* offline: their initials */ });

    // The file boxes: the resume and each job's letter
    function savedName(slot) {
      if (files[slot]) return files[slot].name;
      if (files[slot] === false) return '';
      if (slot === 'resume') return (p.resume && p.resume.name) || '';
      var j = jobs.filter(function (x) { return 'job' + x.slot === slot; })[0];
      return (j && j.letter && j.letter.name) || '';
    }
    function wireFiles(root) {
      $all('.file-row', root).forEach(function (row) {
        var slot = row.getAttribute('data-file'), picker = row.querySelector('input[type=file]');
        var redraw = function () { row.outerHTML = fileRow(slot, savedName(slot)); wireFiles(root); };
        if (row.querySelector('[data-fadd]')) row.querySelector('[data-fadd]').addEventListener('click', function () { picker.click(); });
        if (row.querySelector('[data-fdel]')) row.querySelector('[data-fdel]').addEventListener('click', function () { files[slot] = false; redraw(); });
        picker.addEventListener('change', function () {
          var f = picker.files[0]; if (!f) return;
          err('');
          readFile(f).then(function (x) { files[slot] = x; redraw(); }, function (e) { err(e.message); });
        });
      });
    }
    $('#pfResume').innerHTML = fileRow('resume', savedName('resume'));
    wireFiles($('#pfResume'));

    // Past jobs, up to 3
    function readJobs() {
      $all('#pfJobs .job').forEach(function (el, i) {
        $all('[data-j]', el).forEach(function (f) { jobs[i][f.getAttribute('data-j')] = f.value.trim(); });
      });
    }
    function drawJobs() {
      var box = $('#pfJobs');
      box.innerHTML = jobs.map(function (j, i) {
        return '<div class="job"><div class="row between"><strong>Job ' + (i + 1) + '</strong>' +
          (jobs.length > 1 ? '<button type="button" class="btn text sm danger" data-jdel="' + i + '">Remove</button>' : '') + '</div>' +
          U.field('Sector', '<select data-j="sector">' + Owner.categoryOptions(j.sector) + '</select>') +
          U.field('Shop or company name', '<input data-j="shop" maxlength="120" value="' + esc(j.shop || '') + '" />') +
          U.field('From', '<input data-j="from" type="month" value="' + esc(j.from || '') + '" />') +
          U.field('To', '<input data-j="to" type="month" value="' + esc(j.to || '') + '" />') +
          U.field('Your duties there', '<textarea data-j="duties" rows="3" maxlength="500" placeholder="e.g. Sales at the counter, billing and stock">' + esc(j.duties || '') + '</textarea>') +
          U.field('Experience letter (optional)', fileRow('job' + j.slot, savedName('job' + j.slot))) + '</div>';
      }).join('') +
        (jobs.length < 3 ? '<button type="button" class="btn secondary sm" id="pfAddJob">' + U.icon('plus') + 'Add another job</button>' : '');
      wireFiles(box);
      $all('[data-jdel]', box).forEach(function (b) {
        b.addEventListener('click', function () {
          readJobs();
          var j = jobs.splice(+b.getAttribute('data-jdel'), 1)[0];
          if (j.letter || files['job' + j.slot]) files['job' + j.slot] = j.letter ? false : undefined;
          drawJobs();
        });
      });
      if ($('#pfAddJob')) $('#pfAddJob').addEventListener('click', function () {
        readJobs();
        var used = jobs.map(function (x) { return x.slot; });
        jobs.push({ slot: [1, 2, 3].filter(function (n) { return used.indexOf(n) < 0; })[0] });
        drawJobs();
      });
    }
    function showExp() {
      if (exp === 'exp' && !jobs.length) jobs.push({ slot: 1 });
      $('#pfJobs').hidden = exp !== 'exp';
      if (exp === 'exp') drawJobs();
    }
    showExp();
    $all('#pfExp [data-exp]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (exp === 'exp') readJobs();
        exp = b.getAttribute('data-exp');
        $all('#pfExp [data-exp]').forEach(function (x) { x.classList.toggle('active', x === b); });
        showExp();
      });
    });

    var checks = [['#pfFirst', Rules.checkName, { empty: 'Enter your first name.', max: 40 }], ['#pfLastName', Rules.checkName, { optional: true, max: 40 }],
      ['#pfFather', Rules.checkName, { optional: true, max: 80 }], ['#pfPhone', Rules.checkPhone, { empty: 'Enter your 10-digit mobile number.' }]];
    U.liveCheck(checks);
    $('#pfSave').addEventListener('click', function () {
      if (exp === 'exp') readJobs();
      var v = function (id) { return $(id).value.trim(); };
      var ok = U.checkFields(checks);
      if (!ok) return err('Check the fields marked in red.');
      var age = parseInt(v('#pfAge'), 10), phone = ok['#pfPhone'], st = v('#pfState'), pin = v('#pfPin');
      var city = v('#pfCity') === '__other' ? v('#pfCityName') : v('#pfCity');
      var month = U.todayISO().slice(0, 7);
      var hasAddr = !!(v('#pfLine') || st || pin);
      var e = !(age > 0) ? 'Enter your age.' : age < 18 ? 'StaffKart is for people aged 18 or older.' : age > 100 ? 'Enter your age in years.'
        : !hasAddr ? '' // the address is optional, but given in full when given
        : !v('#pfLine') ? 'Enter your house, street and area.' : !st ? 'Choose your state.' : !city ? 'Choose your city.'
        : !/^[1-9]\d{5}$/.test(pin) ? 'Enter your 6-digit PIN code.' : '';
      if (e) return err(e);
      if (hasAddr && !India.pinOk(pin, st)) return err('This PIN code is not in {state}. Check the PIN code or the state.', { state: I18N.t(st) });
      if (exp === 'exp') {
        for (var i = 0; i < jobs.length; i++) {
          var j = jobs[i], n = { n: i + 1 };
          e = !j.sector ? 'Job {n}: choose the sector.' : !j.shop ? 'Job {n}: enter the shop or company name.'
            : !j.from || !j.to ? 'Job {n}: enter when you started and when you left.' : j.from > j.to ? 'Job {n}: the start is after the end.'
            : j.to > month ? 'Job {n}: the end is in the future.' : !j.duties ? 'Job {n}: write your duties there.' : '';
          if (e) return err(e, n);
        }
      }
      var prof = { name: (ok['#pfFirst'] + ' ' + ok['#pfLastName']).trim(), firstName: ok['#pfFirst'], age: age, phone: phone };
      if (ok['#pfLastName']) prof.lastName = ok['#pfLastName'];
      if (ok['#pfFather']) prof.fatherName = ok['#pfFather'];
      if (v('#pfGender')) prof.gender = v('#pfGender');
      if (hasAddr) prof.address = { line: v('#pfLine'), city: city, state: st, pin: pin };
      if (exp) prof.fresher = exp === 'fresher';
      if (exp === 'exp') {
        prof.jobs = jobs.map(function (j) {
          var o = { sector: j.sector, shop: j.shop, from: j.from, to: j.to, duties: j.duties, slot: j.slot }, f = files['job' + j.slot];
          if (f) o.letter = { name: f.name, type: f.type }; else if (f !== false && j.letter) o.letter = j.letter;
          return o;
        });
      } else ['job1', 'job2', 'job3'].forEach(function (slot) { // a fresher keeps no letters
        files[slot] = (p.jobs || []).some(function (j) { return 'job' + j.slot === slot && j.letter; }) ? false : undefined;
      });
      if (files.resume) prof.resume = { name: files.resume.name, type: files.resume.type };
      else if (files.resume !== false && p.resume) prof.resume = p.resume;
      var btn = $('#pfSave'); U.busy(btn, true);
      Biz.saveProfile(prof, files).then(function () {
        prof.photoAt = files.photo ? Date.now() : files.photo === false ? null : p.photoAt || null;
        Biz.ctx().profile = prof;
        U.toast(I18N.t('Details saved'));
        A().go(joined ? 'staffSettings' : 'invites');
      }).catch(function (x) { err(U.errText(x)); U.busy(btn, false); });
    });
  }

  // Businesses that added this Gmail and are waiting for the person to join, or how to get invited
  var pickedInvite = null;
  function openInvite(m) { pickedInvite = m; A().go('ruleBook'); }
  function renderInvites() {
    var app = $('#app'), c = Biz.ctx(), list = c.invites || [], joined = c.role === 'staff';
    app.innerHTML = U.appbar(joined ? 'Invitations' : 'Join your workplace', { back: joined }) + '<div class="screen">' +
      (list.length ? '<p class="small muted" style="margin-top:0">' + esc(I18N.t('Read the rule book of the business to join it.')) + '</p>' +
        list.map(function (m, i) {
          return '<div class="card choice" data-inv="' + i + '" role="button" tabindex="0"><div class="choice-ico">' + U.icon('store') + '</div>' +
            '<div style="flex:1;min-width:0"><div class="choice-title" translate="no">' + esc(m.staff.bizName || 'Business') + '</div>' +
            '<div class="small muted">' + esc(I18N.t('Invited you as {name}', { name: m.staff.name || '' })) + '</div></div>' + U.chev() + '</div>';
        }).join('')
        : '<div class="card"><div class="empty"><div class="big">' + U.icon('mail') + '</div><div>' + esc(I18N.t('No invitation yet')) + '</div>' +
          '<div class="small">' + I18N.t('Ask your employer to add your Gmail in StaffKart (their staff list → your name → Edit → Gmail): {email}. Then tap Check again.', { email: '<strong translate="no">' + esc(Firebase.email()) + '</strong>' }) + '</div></div>' +
          '<button class="btn" id="ivAgain">' + U.icon('refresh') + 'Check again</button></div>') +
      '<div id="ivSeek"></div><div class="err" id="ivErr"></div></div>';
    A().wireBar(); if (!joined) Jobs.seekEntry('#ivSeek');
    $all('[data-inv]').forEach(function (el) {
      el.addEventListener('click', function () { pickedInvite = list[+el.getAttribute('data-inv')]; A().go('ruleBook'); });
    });
    if ($('#ivAgain')) $('#ivAgain').addEventListener('click', function () { U.busy($('#ivAgain'), true); A().afterSignIn(); });
  }

  // The rule book: read it for 2 minutes, accept it, and join. Only time with it open on screen counts,
  // and that time is saved with the acceptance for the owner to see.
  var RULES_WAIT = window.__EMULATOR__ && window.__TEST_RULES_WAIT__ != null ? window.__TEST_RULES_WAIT__ : 120000;
  var readMs = {}; // how long each rule book has been read: coming back carries on from there
  var rbTimer = null;
  function renderRuleBook() {
    var app = $('#app'), m = pickedInvite;
    if (!m) return A().go('invites');
    var key = m.bizId + '/' + m.empId, name = m.staff.bizName || 'Business';
    clearInterval(rbTimer);
    app.innerHTML = U.appbar('Rule book', { back: true }) + '<div class="screen">' +
      '<div class="seg" id="rbLang" translate="no"><button data-rblang="en"' + (I18N.isHi() ? '' : ' class="active"') + '>English</button><button data-rblang="hi" lang="hi"' + (I18N.isHi() ? ' class="active"' : '') + '>हिंदी</button></div>' +
      '<div id="rbBody">' + U.skel() + '</div></div>';
    A().wireBar();
    $all('[data-rblang]').forEach(function (b) { b.addEventListener('click', function () { I18N.set(b.getAttribute('data-rblang')); renderRuleBook(); }); });
    Biz.rulebookOf(m.bizId).then(function (rb) {
      if (A().state.route !== 'ruleBook' || pickedInvite !== m) return;
      if (!rb) {
        $('#rbBody').innerHTML = '<div class="card warn">' + esc(I18N.t('{biz} has not published its rule book yet. Ask them to open StaffKart once, then try again.', { biz: name })) + '</div>';
        return;
      }
      var lastTick = Date.now();
      $('#rbBody').innerHTML = ruleBookHTML(rb, { staffName: m.staff.name, payDay: m.staff.payableDay }) +
        '<div class="card" translate="no">' +
        '<label class="check-row"><input type="checkbox" class="cb" id="rbAgree" /><span>' + both('I am 18 or older. I have read these rules and the notice to staff, and I accept them.') + '</span></label>' +
        '<div class="err" id="rbErr"></div>' +
        '<button class="btn" id="rbJoin" disabled>' + esc(I18N.t('Accept and join')) + '</button>' +
        '<div class="small muted" id="rbWait" style="text-align:center;margin-top:8px"></div></div>';
      function tick() {
        if (A().state.route !== 'ruleBook' || !$('#rbJoin')) { clearInterval(rbTimer); return; }
        var now = Date.now();
        // the timer sleeps while the app is in the background: a long gap is not reading
        if (document.visibilityState !== 'hidden') readMs[key] = (readMs[key] || 0) + Math.min(2000, now - lastTick);
        lastTick = now;
        var left = Math.max(0, RULES_WAIT - (readMs[key] || 0)), sec = Math.ceil(left / 1000);
        var mmss = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
        $('#rbWait').innerHTML = left > 0 ? both('Keep reading: you can accept in {time}.', { time: mmss }) : both('Tick the box above, then tap Accept and join.');
        $('#rbJoin').disabled = left > 0 || !$('#rbAgree').checked;
      }
      $('#rbAgree').addEventListener('change', tick);
      tick();
      rbTimer = setInterval(tick, 1000);
      $('#rbJoin').addEventListener('click', async function () {
        var sure = await U.confirmBox('Are you sure you read everything?', 'If there is a disagreement later about something written here, it will be treated as your mistake.', 'Yes, I read everything');
        var btn = $('#rbJoin');
        if (!sure || !btn) return;
        U.busy(btn, true);
        Biz.joinBusiness(m, (readMs[key] || 0) / 1000).then(function () {
          clearInterval(rbTimer); pickedInvite = null; delete readMs[key];
          A().startRole(); A().go('staffHome');
          U.toast(I18N.t('Welcome to {biz}', { biz: name }));
        }).catch(function (e) { $('#rbErr').textContent = U.errText(e); U.busy(btn, false); });
      });
    }).catch(function (e) {
      if ($('#rbBody')) $('#rbBody').innerHTML = '<div class="card warn">' + esc(U.errText(e)) + '</div>';
    });
  }
  // English and Hindi, the reader's language first
  // The rule book is shown in the language the person reads the app in (a switch at its top)
  function both(en, vars) { return '<span>' + I18N.both(en, vars)[0] + '</span>'; }
  function pair(en, hi, cls) {
    return '<div class="' + (cls || '') + '"' + (I18N.isHi() ? ' lang="hi"' : '') + '>' + (I18N.isHi() ? hi : en) + '</div>';
  }
  var DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DAYS_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];
  // rb: the published rule book (Biz.rulebookData); o: { staffName, payDay, preview }
  function ruleBookHTML(rb, o) {
    o = o || {};
    var s = Rules.settingsOf(rb.settings), name = esc(rb.bizName || ''), extra = rb.extra || '';
    var open = s.openDays.every(Boolean), dEn = open ? 'every day' : DAYS_EN.filter(function (d, i) { return s.openDays[i]; }).join(', ');
    var dHi = open ? 'हर दिन' : DAYS_HI.filter(function (d, i) { return s.openDays[i]; }).join(', ');
    var payDay = Math.floor(+o.payDay) || 0;
    var hours = U.fmtHM(s.openTime) + ' – ' + U.fmtHM(s.closeTime), grace = s.lateGraceMin;
    var en = A().buildRules(rb.policy, { settings: s, variable: rb.variable, lang: 'en' });
    var hi = A().buildRules(rb.policy, { settings: s, variable: rb.variable, lang: 'hi' });
    var who = o.staffName ? esc(o.staffName) : '';
    return '<div translate="no">' +
      '<div class="card rb-head">' + pair('Read this document first', 'पहले यह दस्तावेज़ पढ़ें', 'rb-title') +
      (o.preview ? pair('Staff read this and accept it before they can join ' + name + '.', 'कर्मचारी ' + name + ' से जुड़ने से पहले इसे पढ़कर स्वीकार करते हैं।', 'small')
        : pair(name + ' has invited you to join' + (who ? ' as ' + who : '') + '. These are ' + name + '’s rules. Read them: you can accept them and join after 2 minutes.',
          name + ' ने आपको' + (who ? ' ' + who + ' के रूप में' : '') + ' जुड़ने का न्योता दिया है। ये ' + name + ' के नियम हैं। इन्हें पढ़ें: 2 मिनट बाद आप इन्हें स्वीकार करके जुड़ सकेंगे।', 'small')) + '</div>' +
      '<div class="card rule"><div class="rule-num">' + U.icon('clock') + '</div><div class="rule-body">' +
      pair('Working days and hours', 'काम के दिन और समय', 'rule-title') +
      pair('The shop is open ' + dEn + ', ' + hours + '. Check in within ' + grace + ' minutes of your shift start; later is marked late.' + (payDay ? ' Your salary is paid on the ' + payDay + U.ord(payDay) + ' of each month.' : ''),
        'दुकान ' + dHi + ' खुली रहती है, ' + hours + '। शिफ़्ट शुरू होने के ' + grace + ' मिनट के अंदर चेक-इन करें; उसके बाद आना देर से आना माना जाता है।' + (payDay ? ' आपका वेतन हर महीने की ' + payDay + ' तारीख को मिलता है।' : ''), 'small') +
      '</div></div>' +
      en.map(function (r, i) {
        var h = hi[i];
        return '<div class="card rule"><div class="rule-num">' + r.n + '</div><div class="rule-body">' +
          pair(esc(r.title), esc(h.title), 'rule-title') + pair(esc(r.body), esc(h.body), 'small') +
          (r.ex ? pair(esc('e.g. ' + r.ex), esc('जैसे ' + h.ex), 'rule-ex') : '') + '</div></div>';
      }).join('') +
      (extra ? '<div class="card"><h2>' + pair('Other rules of ' + name, name + ' के अन्य नियम', '') + '</h2><div class="small" style="white-space:pre-wrap">' + esc(extra) + '</div></div>' : '') +
      '<div class="card"><h2>' + pair('What ' + name + ' can see about you', name + ' आपके बारे में क्या देख सकता है', '') + '</h2>' +
      (function () { var n = noticeParts(rb.bizName || '', Rules.photoDays(rb.settings)); return I18N.isHi() ? '<div lang="hi">' + n.hi + '</div>' : n.en; })() +
      '</div></div>';
  }

  // ================= HOME =================
  function leavesCovering(t) {
    return (Biz.cache.myLeaves || []).filter(function (l) { return (l.status === 'approved' || l.status === 'pending') && l.from <= t && (l.to || l.from) >= t; });
  }
  function nextLeave(t) {
    return (Biz.cache.myLeaves || []).filter(function (l) { return (l.status === 'approved' || l.status === 'pending') && l.from > t; })
      .sort(function (a, b) { return a.from.localeCompare(b.from); })[0];
  }

  // The shift as a ring, open at the bottom: f of it has passed (0 to 1), with a dot where the half day is reached
  var ARC = 2 * Math.PI * 45 * .75;
  function ring(f, half, mid, labels) {
    var a = (135 + 270 * (half || 0)) * Math.PI / 180, clamp = Math.max(0, Math.min(1, f || 0));
    return '<div class="ring"><svg class="arc" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(135 50 50)"><circle class="track" cx="50" cy="50" r="45" stroke-dasharray="' + ARC + ' 999"/>' +
      '<circle class="gone" id="stArc" cx="50" cy="50" r="45" stroke-dasharray="' + clamp * ARC + ' 999"' + (clamp ? '' : ' style="opacity:0"') + '/></g>' +
      (half > 0 && half < 1 ? '<circle class="half" cx="' + (50 + 45 * Math.cos(a)) + '" cy="' + (50 + 45 * Math.sin(a)) + '" r="2.2"/>' : '') + '</svg>' + mid + (labels || '') + '</div>';
  }
  // How much of the shift has passed at `at` (ms)
  function shiftPart(at) {
    var sh = shift(), t = Biz.today(), tz = Biz.tz(), from = Rules.atLocal(t, sh.startMin, tz), to = Rules.atLocal(t, sh.endMin, tz);
    return to > from ? (at - from) / (to - from) : 0;
  }
  // Today: { cls: how the screen looks ('' = plain, 'dark work' | 'dark end' | 'dark cut'), html }
  function todayView() {
    var s = me(), t = Biz.today(), tz = Biz.tz(), sh = shift();
    var wait = { html: '<div class="card"><span class="card-title">' + U.icon('attendance') + 'Today · ' + esc(U.fmtDay(t)) + '</span>' +
      U.skel('day', 'Connecting… your day shows here once the phone is online.') + '</div>' };
    if (!s) return wait;
    if (s.status !== 'active' && s.exitReason) {
      return { html: '<div class="card warn" id="stTerm">' + esc(bizName() + ' ended your job on ' + U.fmtDate(s.lastWorkingDay) + '. Reason: ' + s.exitReason) + '</div>' +
        '<div class="small muted" style="margin:-4px 0 12px">' + esc(s.accessUntil ? 'You can still see your leaves and payslips until ' + U.fmtDate(Rules.localDateOf(Biz.ms(s.accessUntil), tz)) + '.' : 'You can still see your leaves and payslips.') + '</div>' };
    }
    if (s.status !== 'active') {
      return { html: '<div class="card warn">' + esc(bizName()) + ' has marked you as left' + (s.lastWorkingDay ? ' (last day ' + esc(U.fmtDate(s.lastWorkingDay)) + ')' : '') +
        '. You can still see your leaves and payslips' + (s.accessUntil ? ' until ' + esc(U.fmtDate(Rules.localDateOf(Biz.ms(s.accessUntil), tz))) : '') + '.</div>' };
    }
    if (s.blocked) {
      return { html: '<div class="card warn">Attendance and leave are paused for you. Please ask your employer.</div>' };
    }
    // Not "Not checked in yet" before today's record has come from the server
    if (!Biz.cache.todayLoaded) return wait;
    var closed = Biz.isClosedDay(t);
    var att = Biz.cache.myToday || {};
    var cover = leavesCovering(t);
    var hours = esc(U.fmtHM(sh.start) + ' – ' + U.fmtHM(sh.end));
    if (closed && !att.checkIn) {
      var why = Biz.cache.closures[t] && Biz.cache.closures[t].reason;
      return { html: '<div class="card done"><span class="tick">' + U.icon('calOff') + '</span><div class="today-state">Shop closed today' + (why ? ' (' + esc(why) + ')' : '') + '. No attendance needed.</div></div>' };
    }
    if (!s.attendanceFrom) {
      return { html: '<div class="card"><span class="card-title">' + U.icon('attendance') + 'Today · ' + esc(U.fmtDay(t)) + '</span><div class="small muted" style="margin-top:6px">' + esc(bizName()) + ' has not turned on app attendance for you yet. You can still apply for leave.</div></div>' };
    }
    var time = function (k) { return esc(U.fmtTime(Biz.askedAt(k), tz)); };
    var mine = U.avatar(s.name || firstName(), Biz.face(Biz.ctx().empId), 'mid');
    var labels = function (half) {
      return '<span class="mark from">' + esc(U.fmtHM(sh.start)) + '</span><span class="mark to">' + esc(U.fmtHM(sh.end)) + '</span>' + (half ? '<span class="mark top">Half day · ' + esc(U.fmtTime(half, tz)) + '</span>' : '');
    };
    var askedIn = att.askIn && !att.checkIn, waitsOut = att.askOut && !att.checkOut && att.askOutOk == null, cls = '', top, say, acts = '';
    var out = waitsOut ? '<div class="day-chip short">Your check-out photo (' + time(att.askOut) + ') is waiting for your employer.</div>'
      : (att.askOut && !att.checkOut ? '<div class="day-chip bad">Your employer did not accept your check-out photo.</div>' : '') +
        '<button class="btn big" id="stOut">' + U.icon('camera') + 'Check out</button>' + (att.askOut ? '' : askBtn('out'));
    if (askedIn && att.askInOk == null) {
      top = ring(0, 0, mine);
      say = '<div class="today-state" id="stWait">' + 'Waiting for your employer</div><p>Your check-in photo was sent. If they accept it, you came in at ' + time(att.askIn) + '.</p>';
      acts = att.checkOut ? '' : out;
    } else if (!att.checkIn) {
      top = '<div class="ring"><span class="halo"></span><button class="mid go" id="stIn">' + U.icon('camera') + 'Check in</button></div>';
      say = (askedIn ? '<div class="day-chip bad">Your employer did not accept your check-in photo.</div>' : '') + '<div class="today-state">Not checked in yet</div>' +
        '<p>Your shift: <span>' + hours + '</span></p>' + (!Device.canPunch() ? '' : '<p>Be inside ' + esc(myStores().map(function (x) { return x.name; }).join(' or ') || 'the shop') + '. You will take a live photo.</p>');
      acts = askedIn ? '' : askBtn('in');
    } else if (!att.checkOut) {
      // where the half day is on the ring; with a half-day leave it is where the work ends anyway
      var now = Biz.myDay(Date.now()), half = now.halfFrom < Rules.atLocal(t, sh.endMin, tz) && !cover.length ? now.halfFrom : 0;
      cls = 'dark work';
      top = ring(shiftPart(Date.now()), half ? shiftPart(half) : 0, mine, labels(half));
      say = '<div class="fig" id="stWorked">' + worked() + '</div><div class="today-state">Checked in at ' + esc(U.fmtTime(Biz.ms(att.checkIn.at), tz)) + '<span> · ' + esc(storeName(att.checkIn.storeId)) + '</span></div>' +
        '<div class="small" id="stNow">' + nowLine() + '</div>';
      acts = retakeBtn('in') + out;
    } else {
      var inAt = Biz.ms(att.checkIn.at), outAt = Biz.ms(att.checkOut.at), cut = Biz.myDay().cut;
      cls = cut ? 'dark cut' : 'dark end';
      top = ring(cut ? shiftPart(outAt) : 1, 0, '<span class="mid mark-end">' + U.icon(cut ? 'clock' : 'check') + '</span>', labels());
      say = '<div class="today-state">' + (cut ? cut === 1 ? 'Marked absent today' : 'Marked as a half day today' : 'Today’s work is done') + '</div>' +
        '<p><span>' + esc(U.fmtTime(inAt, tz) + ' – ' + U.fmtTime(outAt, tz)) + '</span> · <span>' + esc(U.fmtMins(Math.max(0, outAt - inAt) / 60000)) + '</span></p>';
      acts = retakeBtn('out');
    }
    var late = lateToday();
    if (late) say += '<div class="day-chip short" id="stLate"><span>' + esc(lateTitle(late.flags.lateMin)) + (I18N.isHi() ? '।' : '.') + '</span> <span style="font-weight:400">' + esc(lateText(late)) + '</span></div>';
    if (cover.length) say += '<p>' + (cover[0].duration === 'half' ? 'Half-day leave today' : 'On leave today') + (cover[0].status === 'pending' ? ' (waiting for approval)' : '') + '.</p>';
    if (att.ownerStatus) say += '<p>Your employer set today as: ' + esc((Rules.OVERRIDES[att.ownerStatus] || {}).label || att.ownerStatus) + (att.ownerNote ? ' (“' + esc(att.ownerNote) + '”)' : '') + '</p>';
    if (s.attendanceFrom > t) say += '<p>App attendance counts from ' + esc(U.fmtDate(s.attendanceFrom)) + '.</p>';
    if (!Device.canPunch()) {
      if (!att.checkIn && !askedIn) top = ring(0, 0, mine);
      if (!att.checkOut) say += '<div class="day-chip" id="stWeb">' + (att.checkIn || askedIn ? 'Check out from the StaffKart app on your phone.' : 'Check in from the StaffKart app on your phone.') + '</div>';
      return { cls: cls, html: top + '<div class="say">' + say + '</div>' };
    }
    return { cls: cls, html: top + '<div class="say">' + say + '</div><div class="acts"><div class="err" id="stErr" role="alert">' + noteHtml() + '</div>' + acts + '</div>' };
  }
  function worked() { return esc(U.fmtMins(Math.max(0, Date.now() - Biz.ms(Biz.cache.myToday.checkIn.at)) / 60000)); }

  // Said on Home only once the hours are done; what leaving earlier counts as is said when they tap Check out
  function nowLine() {
    var day = Biz.myDay(Date.now());
    return day.source === 'owner' || !day.fullAt || day.cut ? '' : '<span class="day-chip done">Your working hours are complete. You can check out.</span>';
  }
  // What a check-out right now counts as, in one line. A time after the shift's end is no longer possible, so it is not promised
  function earlyLine(day, half) {
    var tz = Biz.tz(), end = Rules.atLocal(day.date, shift().endMin, tz);
    var till = function (ms, text) { return ms <= end ? ' ' + text + ' ' + U.fmtTime(ms, tz) + '.' : ''; };
    if (half) return 'Check out now: the rest of today is leave too.' + till(day.halfFrom, 'Stay until');
    return day.cut === 1 ? 'Check out now: absent.' + till(day.halfFrom, 'Half day from') : 'Check out now: half day.' + till(day.fullFrom, 'Full day from');
  }
  // A wrong photo can be taken again for 30 seconds after it is sent
  var RETAKE_MS = 30000, lastShot = null, homeTimer = null;
  function retakeLeft(which) { return lastShot && lastShot.which === which ? Math.ceil((lastShot.at + RETAKE_MS - Date.now()) / 1000) : 0; }
  function retakeText(which) { return 'Wrong photo? Take it again (' + retakeLeft(which) + ')'; }
  function retakeBtn(which) {
    return retakeLeft(which) > 0 ? '<button class="btn ghost sm" id="stRetake" data-which="' + which + '" style="margin-top:10px"><span>' + retakeText(which) + '</span></button>' : '';
  }
  async function retake(which) {
    if (punching) return;
    punching = true;
    var note = punchSay;
    try {
      var photo = await Device.capturePhoto('Take the photo again');
      await Biz.retakePhoto(which, photo);
      lastShot = null; note('');
      if ($('#stRetake')) $('#stRetake').remove();
      U.toast('Photo changed');
    } catch (e) {
      if (e && e.message === 'cancelled') return;
      note(/permission-denied|insufficient/i.test(String((e && (e.code || e.message)) || '')) ? 'The time to change the photo is over. Your first photo is kept.' : U.errText(e));
    } finally { punching = false; }
  }
  function tickHome() {
    var b = $('#stRetake'), now = $('#stNow');
    if (!b && !now) { clearInterval(homeTimer); return; }
    if (b && b.getAttribute('data-which')) {
      var w = b.getAttribute('data-which');
      if (retakeLeft(w) > 0) b.firstChild.textContent = retakeText(w); else b.remove();
    }
    if (now && Date.now() - (now._at || 0) > 20000) {
      now._at = Date.now(); now.innerHTML = nowLine();
      if (Biz.cache.myToday && Biz.cache.myToday.checkIn) $('#stWorked').innerHTML = worked();
      var f = Math.max(0, Math.min(1, shiftPart(Date.now())));
      $('#stArc').setAttribute('stroke-dasharray', f * ARC + ' 999'); $('#stArc').style.opacity = f ? '' : 0;
    }
  }

  // A small burst round the ring after a check-in or a check-out
  function sparks() {
    var box = $('.ring'); if (!box) return;
    for (var i = 0; i < 16; i++) {
      var s = document.createElement('i'), a = i / 16 * 2 * Math.PI, far = 120 + i * 37 % 60;
      s.className = 'spark'; s.style.background = ['#fff', '#F5A524', '#A9BEFF'][i % 3]; box.appendChild(s);
      var m = U.move(s, [{ transform: 'translate(-50%, -50%)', opacity: 1 }, { transform: 'translate(' + Math.cos(a) * far + 'px, ' + Math.sin(a) * far + 'px) rotate(' + i * 40 + 'deg)', opacity: 0 }], { duration: 760, easing: 'cubic-bezier(.1,.7,.3,1)' });
      if (m) m.onfinish = s.remove.bind(s); else s.remove();
    }
  }
  function renderHome() {
    var app = $('#app'), t = Biz.today();
    var nl = nextLeave(t), v = todayView();
    var pending = (Biz.cache.myLeaves || []).filter(function (l) { return l.status === 'pending'; }).length;
    var off = Object.keys(Biz.cache.closures || {}).filter(function (x) { return x > t; }).sort()[0];
    app.innerHTML = '<div class="day ' + (v.cls || '') + '">' + U.appbar('Hi ' + firstName(), { hello: true, sub: bizName(), pic: Biz.face(Biz.ctx().empId) }) +
      '<div class="day-in">' + v.html + '<div class="day-more"><div id="stNews"></div>' + resignCard() +
      (canWork() ? '<button class="btn secondary" data-go="staffLeaves">' + U.icon('calPlus') + 'Apply for leave</button>' : '') +
      (nl ? '<div class="card small"><span class="card-title">' + U.icon('leave') + 'Next leave</span><div class="row between" style="margin-top:6px"><strong>' + esc(Owner.datesText(nl)) + '</strong>' + Owner.statusBadge(nl) + '</div></div>' : '') +
      (off && canWork() ? '<div class="card small"><span class="card-title">' + U.icon('calOff') + '<span>' + esc('Shop closed on ' + U.fmtDay(off)) + '</span></span>' + (Biz.cache.closures[off].reason ? '<div class="muted" style="margin-top:4px">' + esc(Biz.cache.closures[off].reason) + '</div>' : '') + '</div>' : '') +
      '<div id="stRemind"></div>' +
      (pending ? '<p class="small" style="text-align:center">' + pending + ' request' + (pending === 1 ? ' is' : 's are') + ' waiting for ' + esc(bizName()) + '’s answer.</p>' : '') +
      '</div></div></div>';
    Biz.loadFaces().then(function (more) { if (more) A().onData('faces'); });
    $all('[data-go]', app).forEach(function (b) { b.addEventListener('click', function () { A().go(b.getAttribute('data-go')); }); });
    if ($('#stIn')) $('#stIn').addEventListener('click', function () { punch('in'); });
    if ($('#stOut')) $('#stOut').addEventListener('click', function () { punch('out'); });
    if ($('#stAsk')) $('#stAsk').addEventListener('click', function () { ask($('#stAsk').getAttribute('data-which'), $('#stAsk')); });
    if ($('#stRetake')) $('#stRetake').addEventListener('click', function () { retake($('#stRetake').getAttribute('data-which')); });
    if (saying) say(saying.which, saying.label);
    remindCard();
    if (canWork()) newsCards();
    clearInterval(homeTimer);
    homeTimer = setInterval(tickHome, 1000);
  }

  // ================= REMINDERS (set on this phone; when: Rules.reminders) =================
  function remindKey() { return 'staffkart.remind.' + Firebase.uid(); }
  // What they chose; until then only the check-out one, where the phone already allows notifications
  function remindWant() {
    try { return JSON.parse(localStorage.getItem(remindKey())) || { in: false, out: true, lead: 10, none: true }; } catch (e) { return { in: false, out: true, lead: 10, none: true }; }
  }
  function remindSave(w) { try { localStorage.setItem(remindKey(), JSON.stringify(w)); } catch (e) { /* no room: asked again */ } }
  var REMIND_ID = { in: 1, out: 2, late: 3, absent: 4 }, remindTimer = null;
  function remindText(r) {
    var tz = Biz.tz(), v = { biz: bizName(), time: U.fmtTime(r.mark, tz) };
    return r.what === 'in' ? [I18N.t('Time to check in'), I18N.t('Your work at {biz} starts at {time}.', v)]
      : r.what === 'absent' ? [I18N.t('You have not checked in today'), absentText(r.days)]
      : r.what === 'out' ? [I18N.t('Time to check out'), I18N.t('Your work ends at {time}. Check out before you leave the shop.', v)]
        : [I18N.t('Did you forget to check out?'), I18N.t('Your work ended at {time}. Open StaffKart and check out.', v)];
  }
  // Called whenever something it depends on changes: attendance, leaves, hours, closed days, the language
  function remind() {
    clearTimeout(remindTimer);
    remindTimer = setTimeout(function () {
      if (Biz.ctx().role !== 'staff') return;
      var list = canWork() || !me() ? Biz.myReminders(Object.assign({ absent: true }, remindWant())) : [];
      if (!list) return; // not loaded yet: what is set stays
      Device.setReminders(list.map(function (r) {
        var x = remindText(r); return { id: noteId(r.date, REMIND_ID[r.what]), title: x[0], body: x[1], at: r.at };
      }));
      if (canWork()) rulesNews();
    }, 400);
  }
  function noteId(date, n) { return Date.parse(date) / 864e5 * 10 + n; }

  // ================= WHAT THE RULE BOOK SAYS ABOUT A LATE DAY OR AN ABSENCE =================
  // Told once, by itself: a late day at the check-in (on Home and as a notification), an uninformed leave by a
  // notification when the working hours end and by a card on Home the next time the app is opened.
  function hiText(s) { return I18N.isHi() && I18N.tr(s) || s; }
  function daysText(n) { return hiText(n + (n === 1 ? ' day' : ' days')); }
  function cutFor(days) { return Math.round(days * Biz.policy().uninformedRate * 100) / 100; }
  function absentText(days) {
    var cut = cutFor(days);
    return cut ? I18N.t('If you are not on leave, this counts as an uninformed leave. Pay cut: {c}.', { c: daysText(cut) }) : I18N.t('If you are not on leave, this counts as an uninformed leave.');
  }
  function lateRule() { return Biz.settings().lateRule.slice(-1)[0]; } // the one that is on, or comes next
  // What a late day means: { lateDone, lateFor, lateNo, lateOf, lateAll } as Rules.markLate sets them
  function lateText(d) {
    var next = lateRule(), left = d.lateOf - d.lateNo, v = next && { date: hiText(U.fmtDate(next.from)), n: next.n };
    if (d.lateDone || d.lateHalf) return d.lateOf === 1 ? I18N.t('Each late day counts as a half-day leave here: a half day is marked.')
      : I18N.t('You were late on {n} days this month, so {day} is marked as a half-day leave. The count now starts again.', { n: d.lateAll, day: hiText(U.fmtDay(d.lateFor || d.date)) });
    if (d.lateNo) return left === 1 ? I18N.t('If you are late on 1 more day this month, a half-day leave will be marked.') : I18N.t('If you are late on {n} more days this month, a half-day leave will be marked.', { n: left });
    if (next && next.n && next.from > Biz.today()) return next.n === 1 ? I18N.t('Please come on time. From {date}, each late day counts as a half-day leave.', v) : I18N.t('Please come on time. From {date}, every {n} late days in a month count as a half-day leave.', v);
    return I18N.t('Please come on time. Your employer can see when you come late.');
  }
  function lateTitle(min) { return I18N.t('You came {d} late', { d: hiText(U.fmtMins(min)) }); }
  // Today, when they came late and the month before it is counted; null otherwise
  function lateToday() {
    var d = Biz.cache.myToday && Biz.cache.myToday.checkIn && Biz.myDay();
    return d && d.flags.lateMin && d.tracked && d.source === 'auto' && !d.counting ? d : null;
  }
  // Kept on this phone: since when it tells, the days told, what still waits for OK, the late rule they have seen
  function newsKey() { return 'staffkart.news.' + (Firebase.uid() || '') + '.' + (Biz.ctx().bizId || ''); }
  function newsRead() {
    var n = null; try { n = JSON.parse(localStorage.getItem(newsKey()) || 'null'); } catch (e) { /* start afresh */ }
    return n && n.from ? n : { from: Biz.today(), told: {}, list: [], rule: '' };
  }
  function newsSave(n) { try { localStorage.setItem(newsKey(), JSON.stringify(n)); } catch (e) { /* no room: told again next time */ } }
  function rulesNews() {
    var t = Biz.today(), n = newsRead(), late = lateToday(), days;
    if (late && !n.told[t]) {
      n.told[t] = 1;
      Device.notify({ id: noteId(t, 7), title: lateTitle(late.flags.lateMin), body: lateText(late) });
    }
    // Once a day: the days since the last look
    if (n.looked !== t && t > n.from && (days = Biz.myDays())) {
      var all = {};
      days.forEach(function (d) {
        var un = d.parts.reduce(function (s, p) { return s + (p.kind === 'uninformed' ? p.days : 0); }, 0), ym = d.date.slice(0, 7);
        all[ym] = (all[ym] || 0) + un;
        if (d.date < n.from || d.date >= t || n.told[d.date]) return;
        // someone who left early has accepted that at the check-out
        if (un && !d.inAt) n.list.push({ date: d.date, days: un, all: all[ym] });
        else if (d.lateNo && (d.lateDone || !d.lateHalf)) n.list.push({ date: d.date, min: d.flags.lateMin, lateNo: d.lateNo, lateOf: d.lateOf, lateAll: d.lateAll, lateDone: d.lateDone, lateFor: d.lateFor }); // a day that became the half day is told with the last late
        else return;
        n.told[d.date] = 1;
      });
      n.looked = t; n.list = n.list.slice(-10);
      Object.keys(n.told).forEach(function (d) { if (d < Rules.addDays(t, -40)) delete n.told[d]; });
    }
    newsSave(n);
    newsCards();
  }
  function newsCards() {
    var box = $('#stNews'); if (!box) return;
    var n = newsRead(), r = lateRule(), key = r && r.n ? JSON.stringify(r) : '', h = '';
    var card = function (k, title, body) { return '<div class="card warn small" data-news="' + k + '"><strong>' + esc(title) + '</strong><div style="margin-top:4px">' + body + '</div><button class="btn ghost sm" style="width:auto;margin-top:10px">OK</button></div>'; };
    var stop = I18N.isHi() ? '। ' : '. ';
    if (n.list.length) h += card('days', I18N.t('From your attendance'), n.list.map(function (x) {
      var cut = x.days ? cutFor(x.days) : 0;
      return '<p style="margin:6px 0">' + esc(hiText(U.fmtDay(x.date)) + ': ' + (x.days ? I18N.t('uninformed leave.') + (cut ? ' ' + I18N.t('Pay cut: {c}.', { c: daysText(cut) }) : '') + ' ' + I18N.t('Uninformed this month: {c}.', { c: daysText(x.all) })
        : lateTitle(x.min) + stop + lateText(x))) + '</p>';
    }).join('') + '<p class="muted" style="margin:6px 0 0">' + esc(I18N.t('Ask for leave on time so that it counts as informed. If something here is wrong, ask your employer to correct the day.')) + '</p>');
    if (key && n.rule !== key) h += card('rule', I18N.t('Rule about coming late'), esc((r.n === 1 ? I18N.t('From {date}, coming more than {g} minutes after your shift starts is a late day. Each late day counts as a half-day leave.', { date: hiText(U.fmtDate(r.from)), g: r.grace })
      : I18N.t('From {date}, coming more than {g} minutes after your shift starts is a late day. Every {n} late days in a month count as a half-day leave.', { date: hiText(U.fmtDate(r.from)), g: r.grace, n: r.n }))));
    var answered = (Biz.cache.myCorrections || []).filter(function (x) { return (n.asks || []).indexOf(x.id) >= 0 && answerText('myCorrections', x); });
    if (answered.length) h += card('asks', 'Answers from your employer', answered.map(function (x) {
      return '<p style="margin:6px 0">' + esc(answerText('myCorrections', x)) + '</p>' + replyLine(x);
    }).join(''));
    box.innerHTML = h;
    $all('[data-news] .btn', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var now = newsRead();
        var which = b.parentNode.getAttribute('data-news');
        if (which === 'rule') now.rule = key; else if (which === 'asks') now.asks = []; else now.list = [];
        newsSave(now); newsCards();
      });
    });
  }
  // On Home until they set it or say no
  function remindCard() {
    Device.reminderState().then(function (st) {
      var box = $('#stRemind'); if (!box || !st.can || !canWork() || !Biz.canBell() || !remindWant().none) return;
      box.innerHTML = '<div class="card small"><span class="card-title">' + U.icon('bell') + 'Never forget to check out</span><div class="muted" style="margin-top:4px">Your phone can ring when it is time to check in and check out.</div>' +
        '<div class="btn-row" style="margin-top:10px"><button class="btn ghost sm" id="rmNot">Not now</button><button class="btn sm" id="rmSet">Set a reminder</button></div></div>';
      $('#rmNot').addEventListener('click', function () { remindSave(Object.assign(remindWant(), { none: false })); box.innerHTML = ''; });
      $('#rmSet').addEventListener('click', remindModal);
    }).catch(function () { /* no card */ });
  }
  // The alarm comes with some paid plans. The phone app says nothing about plans (Billing)
  function noBell() { return Billing.shown() ? 'Your employer’s plan does not include the alarm. Ask your employer about it.' : 'The alarm is not turned on for your shop. Ask your employer about it.'; }
  function remindSummary() {
    if (!Biz.canBell()) return 'Not turned on for your shop';
    var w = remindWant();
    return w.in && w.out ? 'For check-in and check-out' : w.in ? 'For check-in' : w.out ? 'For check-out' : 'Off';
  }
  function remindModal() {
    if (!Biz.canBell()) return U.toast(noBell());
    var w = remindWant(), first = w.none, sh = shift();
    Device.reminderState().then(function (st) {
      if (!st.can) return U.toast('Reminders work in the StaffKart app on your phone.');
      U.openModal('Reminders', '<p class="small" style="margin-top:0">Set it once. Your phone rings a bell on every working day.</p>' +
        '<label class="row between" style="margin:14px 0"><span><strong>Remind me to check in</strong><span class="hint" style="display:block">' + esc('Your shift starts at ' + U.fmtHM(sh.start) + '.') + '</span></span><input type="checkbox" id="rmIn"' + (w.in || first ? ' checked' : '') + ' /></label>' +
        U.field('Ring', '<select id="rmLead">' + [[0, 'When my shift starts'], [5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before']].map(function (o) {
          return '<option value="' + o[0] + '"' + (w.lead === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>') +
        '<label class="row between" style="margin:14px 0"><span><strong>Remind me to check out</strong><span class="hint" style="display:block">' + esc('5 minutes before ' + U.fmtHM(sh.end) + ', and 15 minutes after it if you forgot.') + '</span></span><input type="checkbox" id="rmOut"' + (w.out ? ' checked' : '') + ' /></label>' +
        '<div class="hint">It does not ring when you are on leave, on your weekly off or when the shop is closed. On a half day the times change by themselves.</div>' +
        '<div class="err" id="rmErr" role="alert"></div>' +
        '<div class="btn-row"><button class="btn ghost" id="rmNo">Cancel</button><button class="btn" id="rmSave">Save</button></div>', function () {
          $('#rmNo').addEventListener('click', U.closeModal);
          $('#rmSave').addEventListener('click', function () {
            var next = { in: $('#rmIn').checked, out: $('#rmOut').checked, lead: +$('#rmLead').value }, btn = this;
            U.busy(btn, true);
            Device.reminderState(next.in || next.out).then(function (now) {
              if ((next.in || next.out) && !now.ok) {
                U.busy(btn, false);
                $('#rmErr').textContent = 'Notifications are off for StaffKart. Turn them on in phone Settings → Apps → StaffKart → Notifications, then save again.';
                return;
              }
              remindSave(next); remind(); U.closeModal(); U.toast('Reminders saved');
              if (A().state.route === 'staffHome') renderHome(); else if (A().state.route === 'staffSettings') renderSettings();
              // Android may hold back an alarm for some minutes unless the person allows exact ones
              if ((next.in || next.out) && !now.exact) U.confirmBox('Ring on time?', 'Your phone may ring some minutes late. To ring on time, allow “Alarms & reminders” for StaffKart on the next screen.', 'Allow', false, 'Not now')
                .then(function (ok) { if (ok) Device.allowExact().then(remind, function () { /* rings, maybe a little late */ }); });
            }, function (e) { U.busy(btn, false); $('#rmErr').textContent = U.errText(e); });
          });
        });
    }).catch(function (e) { U.toast(U.errText(e)); });
  }

  // ================= CHECK IN / OUT =================
  var punching = false;
  // The last check-in problem stays on screen for 2 minutes, even if the screen refreshes
  var lastPunchMsg = { text: '', at: 0 };
  function noteHtml() { return !lastPunchMsg.text || Date.now() - lastPunchMsg.at > 120000 ? '' : [].concat(lastPunchMsg.text).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(' '); }
  // m: what to say, or a list of sentences
  function punchSay(m) { lastPunchMsg = { text: m || '', at: Date.now() }; if ($('#stErr')) $('#stErr').innerHTML = noteHtml(); }
  function punchErr(e, which) {
    var code = String((e && (e.code || e.message)) || '');
    if (/permission-denied|insufficient/i.test(code)) {
      return 'Could not save your ' + (which === 'in' ? 'check-in' : 'check-out') + '. Make sure your phone’s date and time are set to automatic and you are inside the shop, then try again. If it keeps failing, tell your employer.';
    }
    if (/unavailable|offline|network|failed-precondition/i.test(code)) return 'No internet. Attendance needs internet so the time is recorded correctly. Try again when connected.';
    if (U.busyErr(e)) return which === 'in' ? 'Your check-in was not saved: StaffKart is busy right now. Try again in a few minutes. If it keeps failing, tell your employer.'
      : 'Your check-out was not saved: StaffKart is busy right now. Try again in a few minutes. If it keeps failing, tell your employer.';
    return U.errText(e);
  }
  // Leaving before the working hours are done: say what the day will count as, and ask why. Gives what goes
  // with the check-out, { left, leftNote }; {} when the hours are done; null when they stay at work
  // Kept while the check-out has not gone through, so a second try does not ask again; never for the next person on this phone, or another day
  var leaving = {};
  // Shown with the reason Medical, here and in the leave form
  var MEDICAL = 'Your employer may ask you for a medical certificate or the doctor’s prescription. Choose Medical only if that is the real reason.';
  function medicalNote(id, on) { return '<div class="card warn small" id="' + id + '" role="status"' + (on ? '' : ' hidden') + ' style="margin:8px 0">' + MEDICAL + '</div>'; }
  function confirmEarly() {
    var now = Date.now(), day = Biz.myDay(now), whose = Biz.ctx().empId + '_' + Biz.today();
    if (!day.cut) return Promise.resolve({});
    if (leaving.whose !== whose) leaving = { whose: whose };
    var worked = 'You have worked ' + U.fmtMins(Math.max(0, now - day.inAt) / 60000) + ' today.';
    var half = day.parts.length > 1; // the other half is already a leave
    var hours = 'Your shift: ' + U.fmtHM(shift().start) + ' – ' + U.fmtHM(shift().end) + '.';
    var kind = day.parts[day.parts.length - 1].kind === 'uninformed' ? 'It counts as uninformed: your salary is cut as the rule book says.' : '';
    return new Promise(function (resolve) {
      U.openModal('Your working hours are not complete', '<div class="day-chip short" id="lfSay">' + esc(earlyLine(day, half)) + '</div>' +
        '<p class="small">' + [worked, hours, kind, 'In an emergency, tell your employer: they can change the day.'].filter(Boolean)
        .map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(' ') + '</p>' +
        '<strong id="lfAsk">Why are you leaving early?</strong><div class="chips wrap" role="group" aria-labelledby="lfAsk">' + Object.keys(CATEGORY).map(function (k) {
          return '<button type="button" class="chip" data-left="' + k + '" aria-pressed="' + (leaving.left === k) + '">' + CATEGORY[k] + '</button>'; }).join('') + '</div>' + medicalNote('lfMed', leaving.left === 'medical') +
        U.field('Tell your employer more (optional)', '<input id="lfNote" maxlength="200" placeholder="e.g. Doctor’s appointment" value="' + esc(leaving.leftNote || '') + '" />') +
        '<label class="check-row"><input type="checkbox" class="cb" id="lfRead" /><span>I have read this and I accept it</span></label>' +
        '<div class="err" id="lfErr" role="alert"></div>' +
        '<div class="btn-row"><button class="btn ghost" id="cfNo">Stay at work</button><button class="btn danger" id="cfYes">Check out anyway</button></div>', function (m) {
        m._onClose = function () { resolve(null); };
        $all('[data-left]', m).forEach(function (b) {
          b.addEventListener('click', function () { leaving.left = b.getAttribute('data-left'); $('#lfMed').hidden = leaving.left !== 'medical'; $('#lfErr').textContent = ''; $all('[data-left]', m).forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
        });
        $('#lfRead').addEventListener('change', function () { $('#lfErr').textContent = ''; });
        $('#cfNo').addEventListener('click', function () { U.closeModal(); });
        $('#cfYes').addEventListener('click', function () {
          if (!leaving.left) { $('#lfErr').textContent = 'Choose why you are leaving early.'; return; }
          if (!$('#lfRead').checked) { $('#lfErr').textContent = 'Tick the box to say you have read and accept this.'; return; }
          leaving.leftNote = $('#lfNote').value.trim();
          m._onClose = null; U.closeModal(); resolve({ left: leaving.left, leftNote: leaving.leftNote });
        });
      });
    });
  }
  // After three tries where the phone could not place them (location off or a fake one is no try), they can
  // send a photo to the employer, who decides. The first try's time is what counts.
  var TRIES = 3, TRIES_KEY = 'staffkart.tries';
  function triesOf(which) {
    var t = null; try { t = JSON.parse(localStorage.getItem(TRIES_KEY) || 'null'); } catch (e) { /* none */ }
    return t && t.k === Biz.ctx().empId + '_' + Biz.today() + '_' + which ? t : null;
  }
  function countTry(which, last, began) {
    var t = triesOf(which) || { k: Biz.ctx().empId + '_' + Biz.today() + '_' + which, n: 0, at: began };
    t.n++; t.last = last;
    try { localStorage.setItem(TRIES_KEY, JSON.stringify(t)); } catch (e) { /* no room: counted afresh */ }
    return t.n;
  }
  function askBtn(which) {
    var t = triesOf(which);
    return !t || t.n < TRIES ? '' : '<button class="btn secondary" id="stAsk" data-which="' + which + '" style="margin-top:10px">' + U.icon('camera') + 'Send a photo to your employer</button>' +
      '<div class="hint">The app could not confirm where you are. Take a photo with the shop behind you: your employer decides if it counts.</div>';
  }
  async function ask(which, btn) {
    if (punching) return;
    var t = triesOf(which); if (!t) return;
    punching = true;
    try {
      var left = which === 'out' ? await confirmEarly() : {};
      if (!left) return;
      if (!(await punchDisclosure())) return;
      var photo = await Device.capturePhoto(which === 'in' ? 'Check in · photo for your employer' : 'Check out · photo for your employer', true);
      U.busy(btn, true, 'Sending…');
      await Biz.askPunch(which, Object.assign({ photo: photo, waited: (Date.now() - t.at) / 1000 }, t.last, left));
      leaving = {};
      localStorage.removeItem(TRIES_KEY); lastPunchMsg = { text: '', at: 0 };
      U.toast('Photo sent to your employer');
      if (A().state.route === 'staffHome') renderHome();
    } catch (e) {
      if (!(e && e.message === 'cancelled')) punchSay(punchErr(e, which));
    } finally { punching = false; if (btn && btn.isConnected) U.busy(btn, false); }
  }
  // What the button says meanwhile; Home puts it back when it is drawn again in between
  var saying = null;
  function say(which, label) {
    saying = label ? { which: which, label: label } : null;
    U.busy($(which === 'in' ? '#stIn' : '#stOut'), !!label, label);
    if ($('#stAsk')) $('#stAsk').disabled = !!label; // it would do nothing while a try is running
  }
  async function punch(which) {
    if (punching) return;
    var err = punchSay;
    err('');
    punching = true;
    try {
      if (!Biz.cache.storesLoaded) { say(which, 'Loading…'); await Biz.storesReady(8000); }
      var stores = myStores();
      if (!stores.length) { err('No store location is set up for you yet. Ask your employer to add the shop location.'); return; }
      var left = which === 'out' ? await confirmEarly() : {};
      if (!left) return;
      if (!(await punchDisclosure())) return;
      say(which, 'Finding your location…');
      var pos = null, chk = { ok: false }, lost = null, wifi = null, looked = false, began = Date.now();
      try {
        // Slow to find them: the shop's Wi-Fi may tell sooner than the GPS does
        pos = await Device.getPosition(function (p) { var c = Device.checkPremises(p, stores); return c.ok || (c.near && 'near'); }, function () {
          looked = true; say(which, 'Still looking. Stand near a door or window…');
          return Device.shopWifi(stores);
        });
        wifi = pos.found || null;
        chk = wifi ? { ok: true, store: wifi.store } : Device.checkPremises(pos, stores);
      } catch (e) { if (!e || e.code !== 'timeout') throw e; lost = e; }
      if (!chk.ok && !looked) {
        say(which, 'Looking for the shop’s Wi-Fi…');
        wifi = await Device.shopWifi(stores);
        if (wifi) chk = { ok: true, store: wifi.store };
      }
      if (!chk.ok) {
        var n = countTry(which, lost ? { why: 'none' } : { why: pos.acc > 150 ? 'weak' : 'away', acc: pos.acc, dist: chk.dist, storeId: chk.store && chk.store.id }, began);
        var no = [lost ? lost.message : chk.reason], turned = (Biz.cache.myToday || {})[which === 'in' ? 'askIn' : 'askOut'];
        if (Device.wifiOff() && stores.some(function (s) { return s.wifi && s.wifi.length; })) no.push('Your phone’s Wi-Fi is off. Turn it on (you need not connect), so that the app can find the shop’s Wi-Fi.');
        err(no.concat(turned ? 'If you are inside the shop, ask your employer to mark today for you.'
          : n < TRIES ? 'If you are inside the shop, try again: after 3 tries you can send your employer a photo.'
            : 'If you are inside the shop, tap “Send a photo to your employer” below.'));
        if (n >= TRIES && A().state.route === 'staffHome') { // now with the button to send a photo, which a small phone has below the screen
          renderHome();
          if ($('#stAsk')) $('#stAsk').scrollIntoView({ block: 'center' });
        }
        return;
      }
      say(which, 'Opening camera…');
      var photo = await Device.capturePhoto(which === 'in' ? 'Check in · ' + chk.store.name : 'Check out · ' + chk.store.name);
      say(which, 'Saving…');
      await Biz.punch(which, Object.assign(wifi ? { storeId: chk.store.id, wifi: wifi.id, photo: photo }
        : { storeId: chk.store.id, lat: pos.lat, lng: pos.lng, acc: pos.acc, dist: chk.dist, photo: photo }, left));
      leaving = {};
      localStorage.removeItem(TRIES_KEY);
      lastShot = { which: which, at: Date.now() };
      Device.joy();
      U.toast(which === 'in' ? 'Checked in' : 'Checked out');
      if (A().state.route === 'staffHome') { renderHome(); sparks(); }
    } catch (e) {
      if (!(e && e.message === 'cancelled')) err(e && e.code && /^(denied|off|timeout|precise|fake)$/.test(e.code) ? e.message : punchErr(e, which));
    } finally {
      punching = false;
      say(which);
    }
  }

  // ================= LEAVE: ask for days, and what was asked before =================
  var applyWatch = null; // live day counts for the dates being applied for
  var sentLeave = null, sending = false; // the request just sent, shown in place of the form
  function stopApplyWatch() { if (applyWatch) { try { applyWatch.stop(); } catch (e) { /* ignore */ } applyWatch = null; } }
  function leaveClosed() { stopApplyWatch(); sentLeave = null; sending = false; } // the screen was left
  function renderMyLeaves() {
    var app = $('#app'), kind = [I18N.isHi(), canWork(), !!sentLeave, bizName()].join();
    // A live answer redraws only the list: a request being written stays as it is
    if ($('#lvList') && $('#lvList').getAttribute('data-kind') === kind) { leaveList(); if ($('#alPreview')) $('#alPreview').dispatchEvent(new Event('refresh')); return; }
    app.innerHTML = U.appbar('Leave') + '<div class="screen"><div id="lvAsk"></div><h2 class="section">Your requests</h2><div id="lvList" data-kind="' + esc(kind) + '"></div></div>';
    A().wireBar();
    if (!canWork()) $('#lvAsk').remove();
    else if (sentLeave) {
      $('#lvAsk').innerHTML = '<div class="card done"><span class="tick">' + U.icon('check', 'draw') + '</span><div><strong>Sent to your employer</strong><div class="small muted">' + esc(Owner.datesText(sentLeave)) + '</div></div></div>' +
        '<button class="btn ghost" id="alMore">Ask for another day</button>';
      $('#alMore').addEventListener('click', function () { sentLeave = null; renderMyLeaves(); });
    } else leaveForm($('#lvAsk'));
    leaveList();
  }
  function leaveForm(root) {
    stopApplyWatch();
    var t = Biz.today(), next = Rules.addDays(t, 1);
    var who = Biz.ctx().empId, st = A().state.leaveForm;
    // What was being written stays while they look around, but is never shown to the next person on this phone
    if (!st || st.who !== who) st = A().state.leaveForm = { who: who, duration: 'full', from: next, to: next, half: 'first', category: 'personal', reason: '' };
    if (st.from < t) { st.from = next; st.to = next; } // left open since yesterday
    var ym = st.from.slice(0, 7), open = false; // open: the first day is chosen, the next tap is the last day
    root.innerHTML = '<h2 class="sec" style="margin-top:4px">Which days?</h2><div class="card" id="alDays"></div>' +
      U.seg('data-dur', [['full', 'Full day'], ['first', 'First half'], ['second', 'Second half']], st.duration === 'full' ? 'full' : st.half) +
      '<div class="chips" role="group" aria-label="Type">' + Object.keys(CATEGORY).map(function (k) { return '<button type="button" class="chip" data-cat="' + k + '" aria-pressed="' + (st.category === k) + '">' + CATEGORY[k] + '</button>'; }).join('') + '</div>' + medicalNote('alMed', st.category === 'medical') +
      U.field('Reason', '<textarea id="alReason" maxlength="500" rows="2" placeholder="e.g. Family function in village">' + esc(st.reason) + '</textarea>') +
      '<div id="alPreview" role="status"></div><div class="save-bar"><div class="err" id="alErr" role="alert"></div><button class="btn" id="alSend"></button></div>' +
      '<div class="hint">Every leave counts toward your ' + Biz.policy().freeOffs + ' monthly offs (2 half days = 1 day).' +
      (Biz.settings().leaveCap > 0 ? ' At most ' + Biz.settings().leaveCap + ' staff can be on leave on the same day: the first to apply gets it.' : '') +
      (Biz.policy().weekCap > 0 ? ' <span>Most offs in one week: ' + Biz.policy().weekCap + ', with your weekly off counted.</span>' : '') + '</div>';
    function read() { // what is asked for now, in the form Biz.applyLeave saves
      var f = { duration: st.duration, from: st.from, to: st.to, category: st.category, reason: st.reason.trim() };
      if (st.duration === 'half') { f.to = f.from; f.half = st.half; }
      return f;
    }
    function month() {
      var b = Owner.monthBounds(ym), f = read(), h = '', shut = false;
      for (var i = 0; i < Rules.weekday(b.from); i++) h += '<div class="d n"></div>';
      for (var d = b.from; d <= b.to; d = Rules.addDays(d, 1)) {
        var on = d >= f.from && d <= f.to;
        h += '<button type="button" class="d ' + (on ? 'sel' : d < t ? 'past' : offDay(d) ? 'o' : 'u') + (d === t ? ' today' : '') + '" data-date="' + d + '" aria-pressed="' + on + '" aria-label="' + esc(U.fmtDay(d)) + '"' + (d < t ? ' disabled' : '') + '>' + (+d.slice(8)) + (d >= t && Rules.awayHit('full', Biz.cache.ownerAway[d]) ? '<i class="flag"></i>' : '') + '</button>';
        if (d >= t && Rules.awayHit('full', Biz.cache.ownerAway[d])) shut = true;
      }
      $('#alDays').innerHTML = '<div class="row between"><button type="button" class="icon-btn dark" id="lcPrev" aria-label="Previous month"' + (ym <= t.slice(0, 7) ? ' disabled' : '') + '>' + U.icon('chevLeft') + '</button><strong>' + U.monthLabel(ym) + '</strong><button type="button" class="icon-btn dark" id="lcNext" aria-label="Next month">' + U.icon('chev') + '</button></div>' +
        '<div class="cal-head">' + U.DOW.map(function (x) { return '<div>' + x[0] + '</div>'; }).join('') + '</div><div class="cal pick">' + h + '</div>' +
        (shut ? '<div class="legend"><span><i class="flag"></i>Employer away: no leave</span></div>' : '') +
        '<div class="picked" id="alPicked"><strong>' + esc(Owner.datesText(f)) + '</strong>' + (st.duration === 'full' ? '<span class="small muted">' + (open ? 'Tap the last day' : 'Tap the first day, then the last day') + '</span>' : '') + '</div>';
      $('#lcPrev').addEventListener('click', function () { ym = Rules.addDays(ym + '-01', -1).slice(0, 7); month(); });
      $('#lcNext').addEventListener('click', function () { ym = Rules.addDays(b.to, 1).slice(0, 7); month(); });
      $all('[data-date]').forEach(function (x) {
        x.addEventListener('click', function () {
          var d = x.getAttribute('data-date');
          if (st.duration === 'full' && open && d >= st.from) { st.to = d; open = false; }
          else { st.from = st.to = d; open = st.duration === 'full'; }
          month(); preview();
          $('[data-date="' + d + '"]').focus({ preventScroll: true });
        });
      });
    }
    function offDay(d) { var s = me() || {}; return Biz.isClosedDay(d) || (s.weekOffDay != null && s.weekOffDay !== '' && +s.weekOffDay === Rules.weekday(d)); }
    $all('[data-dur]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-dur');
        st.duration = v === 'full' ? 'full' : 'half'; if (v !== 'full') { st.half = v; st.to = st.from; } open = false;
        U.setSeg('data-dur', v); month(); preview();
      });
    });
    $all('[data-cat]', root).forEach(function (b) {
      b.addEventListener('click', function () { st.category = b.getAttribute('data-cat'); $('#alMed').hidden = st.category !== 'medical'; $all('[data-cat]', root).forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
    });
    $('#alReason').addEventListener('input', function () { st.reason = this.value; });
    var check = null;
    // How many staff are already on leave on the chosen days (only when the owner set a daily
    // limit), kept live while this screen is open: the server counts each request as it arrives
    var taken = null, takenKey = '';
    function rangeKey(f) { return f.from + '_' + f.to; }
    function watchTaken(f) {
      var key = rangeKey(f);
      if (applyWatch && applyWatch.key === key) return;
      stopApplyWatch();
      taken = null; takenKey = '';
      if (!(Biz.settings().leaveCap > 0) || !f.from || f.from < t || Rules.daysBetween(f.from, f.to) > 30) return;
      var w = { key: key, stop: null };
      w.stop = Biz.watchLeaveDays(f.from, f.to, function (map) {
        if (applyWatch !== w) return;
        if (!$('#alPreview')) { stopApplyWatch(); return; } // screen closed
        taken = map; takenKey = map ? key : ''; // null = could not read (offline): the server still applies the limit
        show();
      });
      applyWatch = w;
    }
    function show() {
      if (sending) return;
      var f = read();
      check = checkLeave(f, takenKey === rangeKey(f) ? taken : null);
      $('#alPreview').innerHTML = check.html;
      var b = $('#alSend');
      b.disabled = !check.canSend;
      b.parentNode.classList.toggle('still', !check.canSend); // next to the reason why not
      b.textContent = b.dataset.orig = f.duration === 'half' ? 'Ask for a half day' : check.n > 1 ? 'Ask for ' + check.n + ' days' : 'Ask for 1 day';
    }
    function preview() { watchTaken(read()); show(); }
    month(); preview();
    $('#alPreview').addEventListener('refresh', show); // an earlier request was answered: it may no longer clash
    var timer = setInterval(function () { if (!$('#alPreview')) { clearInterval(timer); return; } preview(); }, 30000); // deadlines move with the clock
    $('#alSend').addEventListener('click', async function () {
      var f = read(), b = $('#alSend');
      if (Biz.settings().leaveCap > 0 && f.from >= t) {
        // the latest counts from the server, in case the live copy is behind
        U.busy(b, true, 'Checking…'); sending = true;
        var fresh = await Biz.leaveDaysFor(f.from, f.to).catch(function () { return null; });
        sending = false;
        if (!b.isConnected) return;
        U.busy(b, false);
        if (fresh && rangeKey(read()) === rangeKey(f)) { taken = fresh; takenKey = rangeKey(f); }
      }
      f = read(); show();
      if (!check.canSend) return;
      var send = function () {
        U.busy(b, true, 'Sending…'); sending = true;
        Biz.applyLeave(f).then(function () {
          sending = false; A().state.leaveForm = null; stopApplyWatch();
          U.toast('Leave request sent');
          if (!b.isConnected) return;
          sentLeave = f; renderMyLeaves(); window.scrollTo(0, 0);
        }).catch(function (e) {
          sending = false;
          if (!b.isConnected) return;
          U.busy(b, false);
          $('#alErr').textContent = /unavailable|offline|network/i.test(String(e && (e.code || e.message))) ? 'No internet. Your request was not sent. Try again when connected.' : U.errText(e);
        });
      };
      // Any day that will be marked uninformed: say which and why, and ask before sending
      if (check.away.length) {
        f.awayDates = check.away;
        U.confirmBox('Your employer is not available. Do you still want this leave?', [check.awayText, check.lateText, check.fullText].filter(Boolean)
          .map(function (t) { return I18N.isHi() && I18N.tr(t) || t; }).join(' '), 'Yes, ask for it', true, 'No').then(function (ok) { if (ok) send(); });
      } else if (check.late || check.full) {
        U.confirmBox((check.partly ? 'Part of this leave' : 'This leave') + ' will be marked uninformed',
          [check.lateText, check.fullText, 'Are you sure you want to send the request?'].filter(Boolean)
            .map(function (t) { return I18N.isHi() && I18N.tr(t) || t; }).join(' '), 'Send request', true)
          .then(function (ok) { if (ok) send(); });
      } else send();
    });
  }

  // What the rules say about this request right now. `taken` (optional) = staff already on leave
  // per day, { date: { first, second } }, for the daily leave limit.
  function checkLeave(f, taken) {
    var t = Biz.today(), tz = Biz.tz();
    if (!f.from) return { canSend: false, html: '' };
    if (f.from < t) return { canSend: false, html: '<div class="card warn">Pick today or a later date. For a day already gone, talk to your employer.</div>' };
    if (Rules.daysBetween(f.from, f.to) > 30) return { canSend: false, html: '<div class="card warn">One request can cover up to 31 days.</div>' };
    var clash = (Biz.cache.myLeaves || []).filter(function (l) {
      return (l.status === 'pending' || l.status === 'approved') && l.from <= f.to && (l.to || l.from) >= f.from &&
        !(f.duration === 'half' && l.duration === 'half' && l.from === f.from && l.half !== f.half);
    })[0];
    if (clash) return { canSend: false, html: '<div class="card warn">You already asked for ' + esc(Owner.datesText(clash)) + ' (' + esc(clash.status) + '). Cancel that one first to change it.</div>' };
    var cls = Rules.classifyLeave(f, Date.now(), me() || {}, Biz.cache.biz && Biz.cache.biz.settings, Biz.closureList());
    var working = cls.days.filter(function (d) { return d.working; });
    if (!working.length) return { canSend: false, html: '<div class="card">The shop is closed on ' + (cls.days.length === 1 ? 'that day' : 'those days') + '. No leave needed.</div>' };
    var closed = cls.days.length - working.length;
    // Days the owner is away and allows no leave: asked for only with a clear yes, and then cut in their own way
    var hit = function (d) { return Rules.awayHit(d.part, Biz.cache.ownerAway[d.date]); };
    var away = working.filter(hit), awayCut = Math.round(away.reduce(function (s, d) { return s + hit(d); }, 0) * Biz.policy().ownerAwayRate * 100) / 100;
    var rest = function (d) { return hit(d) < (d.part === 'full' ? 1 : 0.5); };
    var days = f.duration === 'half' ? 'Half day' : working.length + ' working day' + (working.length === 1 ? '' : 's') + (closed ? ' (' + closed + ' closed day' + (closed === 1 ? '' : 's') + ' not counted)' : '');
    var late = working.filter(function (d) { return d.late && rest(d); });
    // Daily leave limit: days already taken by staff who applied earlier
    var cap = Biz.settings().leaveCap, part = f.duration === 'half' ? f.half : 'full';
    var full = cap > 0 && taken ? working.filter(function (d) { return rest(d) && Rules.capFull(taken[d.date], cap, part); }) : [];
    var html, lateText = '', fullText = '', partly = false;
    var week = Rules.weekOver(f, Biz.cache.myLeaves, me(), Biz.settings(), Biz.closureList(), Biz.policy().weekCap).map(function (w) {
      return '<div class="small row-ic" data-week style="margin-top:4px">' + U.icon('alert') + '<span>' + esc('Offs from ' + U.fmtDay(w.from) + ' to ' + U.fmtDay(w.to) + ': ' + w.offs + ' with this leave, more than the ' + Biz.policy().weekCap + ' allowed. You can still ask: your employer decides.') + '</span></div>';
    }).join('');
    if (full.length) {
      fullText = 'Day full on ' + full.map(function (d) { return U.fmtDay(d.date); }).join(', ') + ': ' + cap + ' staff ' + (cap === 1 ? 'is' : 'are') +
        ' already on leave (the most allowed), so ' + (full.length === 1 ? 'it counts' : 'they count') + ' as uninformed (' + Biz.policy().uninformedRate + '-day cut each), even with a reason, unless your employer allows it.';
    }
    if (late.length) {
      lateText = 'Too late for ' + late.map(function (d) { return U.fmtDay(d.date); }).join(', ') + ': it needed ' + Biz.settings().noticeHours +
        ' working hours’ notice, so ' + (late.length === 1 ? 'it counts' : 'they count') + ' as uninformed (' + Biz.policy().uninformedRate + '-day cut each) unless your employer waives it.';
    }
    if (late.length || full.length) {
      var bad = {}; late.concat(full).forEach(function (d) { bad[d.date] = true; });
      partly = Object.keys(bad).length < working.length;
      html = '<div class="card warn"><strong>' + esc(days) + '</strong>' +
        (lateText ? '<div class="small row-ic" style="margin-top:4px">' + U.icon('alert') + '<span>' + esc(lateText) + '</span></div>' : '') +
        (fullText ? '<div class="small row-ic" style="margin-top:4px">' + U.icon('users') + '<span>' + esc(fullText) + '</span></div>' : '') +
        (partly ? '<div class="small" style="margin-top:4px">The other days are fine.</div>' : '') + week + '</div>';
    } else {
      var dl = cls.firstDeadline;
      html = '<div class="card ' + (week ? 'warn' : 'ok') + '"><strong>' + esc(days) + '</strong><div class="small row-ic" style="margin-top:4px">' + U.icon('checkCircle') + '<span>On time' +
        (dl ? '. Apply before ' + esc(U.fmtWhen(dl, tz)) + ' for it to count as informed.' : '.') + '</span></div>' +
        (cap > 0 && taken ? '<div class="small row-ic" style="margin-top:4px">' + U.icon('users') + '<span>Within the daily leave limit (' + cap + ' staff a day).</span></div>' : '') + week + '</div>';
    }
    var awayText = '';
    if (away.length) {
      awayText = 'Your employer is away on ' + away.map(function (d) { return U.fmtDay(d.date); }).join(', ') + ', so you cannot take leave then. If you still take it, ' + awayCut + ' day’s pay is cut, even if you have free offs left.';
      var warn = '<div class="card alert" id="alAway" style="cursor:default"><strong>Your employer is away</strong><div class="small row-ic" style="margin-top:4px">' + U.icon('alert') + '<span>' + esc(awayText) + '</span></div></div>';
      html = late.length || full.length || working.some(rest) ? warn + html : warn;
    }
    return { canSend: true, away: away.map(function (d) { return d.date; }), awayText: awayText, n: working.length, late: late.length > 0, lateText: lateText, full: full.length > 0, fullText: fullText, partly: partly, html: html };
  }

  // ================= MY LEAVES =================
  function leaveList() {
    var t = Biz.today(), tz = Biz.tz(), box = $('#lvList');
    var list = Biz.cache.myLeaves || [];
    box.innerHTML = list.length ? list.map(function (l) {
        var v = Owner.verdict(l, me() || {});
        var canCancel = (l.status === 'pending' || l.status === 'approved') && l.from >= t;
        return '<div class="card leave"><div class="row between"><strong>' + esc(Owner.datesText(l)) + '</strong>' + Owner.statusBadge(l) + '</div>' +
          '<div class="small muted">' + esc(CATEGORY[l.category] || 'Leave') + ' · applied ' + esc(U.fmtWhen(Biz.ms(l.appliedAt), tz)) + '</div>' +
          (l.reason ? '<div class="small quote">“' + esc(l.reason) + '”</div>' : '') +
          '<div style="margin-top:6px">' + Owner.penaltyBadges(l, v) + '</div>' +
          ((l.awayDates || []).length && !l.waived && !l.countAs && l.status !== 'cancelled' && l.status !== 'rejected' ? '<div class="small" style="margin-top:6px">You asked for this although your employer is away: ' + Biz.policy().ownerAwayRate + ' day’s pay is cut for each day you take.</div>' : '') +
          (v.over.length && l.status !== 'cancelled' ? '<div class="small" style="margin-top:6px">' + esc(Owner.overText(v)) +
            (l.waived ? ' Your employer allowed it.' : ' It counts as uninformed unless your employer allows it.') + '</div>' : '') +
          (l.ownerNote ? '<div class="small" style="margin-top:6px">' + (l.status === 'rejected' ? 'Reason from your employer: ' : 'Note from your employer: ') + esc(l.ownerNote) + '</div>' : '') +
          (l.status === 'rejected' ? '<div class="small red" style="margin-top:4px">Rejected: if you stay away on these days they count as uninformed.</div>' : '') +
          (canCancel ? '<button class="btn ghost sm" data-cancel="' + esc(l.id) + '" style="width:auto;margin-top:8px">Cancel request</button>' : '') +
          '</div>';
      }).join('') : !Biz.cache.myLeavesLoaded ? U.skel('', 'Connecting… your leave requests show here once the phone is online.')
        : U.empty('leave', 'No leave requests yet', '');
    $all('[data-cancel]').forEach(function (b) {
      b.addEventListener('click', function () {
        U.confirmBox('Cancel this request?', 'Your employer will see that you cancelled it.', 'Cancel request', true).then(function (ok) {
          if (!ok) return;
          Biz.cancelLeave(b.getAttribute('data-cancel')).then(function () { U.toast('Request cancelled'); }).catch(function (e) { U.toast(U.errText(e)); });
        });
      });
    });
  }

  // Tell staff about their employer's answers: live while the app is open, and on the next open for
  // those that came while it was closed (with no server there is no push). What this phone has shown
  // is kept per sign-in and business, so each answer is told once.
  function seenKey() { return 'staffkart.seen.' + (Firebase.uid() || '') + '.' + (Biz.ctx().bizId || ''); }
  function answerText(what, x) {
    if (what === 'myCorrections') {
      if (x.status !== 'done' && x.status !== 'declined') return null;
      return (x.field === 'slip' ? 'Your employer answered: ' : x.status === 'done' ? 'Your employer corrected: ' : 'Your employer did not correct: ') + Owner.askTitle(x);
    }
    if (what === 'myRequests') {
      if (x.status !== 'approved' && x.status !== 'declined') return null;
      if (x.kind === 'resign') return x.status === 'approved' ? 'Your resignation was accepted' : 'Your resignation was not accepted';
      return 'Your advance of ' + U.money(x.amount) + (x.status === 'approved' ? ' was approved' : ' was not approved');
    }
    var when = Owner.datesText(x);
    if (x.status === 'approved' || x.status === 'rejected') return 'Your leave for ' + when + ' was ' + x.status;
    if (x.status === 'cancelled' && !x.cancelledAt) return 'Your employer cancelled your leave for ' + when;
    return null;
  }
  function watchDecisions(what) {
    if (!/^my(Leaves|Requests|Corrections)$/.test(what) || Biz.ctx().role !== 'staff') return;
    var list = Biz.cache[what];
    if (!Biz.cache[what + 'Loaded']) return;
    var seen = {};
    try { seen = JSON.parse(localStorage.getItem(seenKey()) || '{}') || {}; } catch (e) { /* start afresh */ }
    var mine = seen[what] || null, next = {}, news = [];
    (list || []).forEach(function (x) {
      var now = x.status + (x.waived ? '+waived' : '');
      next[x.id] = now;
      var was = mine && mine[x.id];
      if (!was || was === now) return;   // never seen here (a new phone): nothing to tell
      if (what === 'myLeaves' && was === x.status && x.waived) news.push('Your leave for ' + Owner.datesText(x) + ' now counts as informed');
      else if (was.split('+')[0] !== x.status) {
        var t = answerText(what, x); if (!t) return;
        news.push(t);
        // also a card on Home until they tap OK: the answer itself is behind the day or the payslip
        if (what === 'myCorrections') { var n = newsRead(); n.asks = (n.asks || []).concat(x.id).slice(-10); newsSave(n); }
      }
    });
    if (what === 'myCorrections') newsCards();
    seen[what] = next;
    try { localStorage.setItem(seenKey(), JSON.stringify(seen)); } catch (e) { /* no room: told again next time */ }
    if (news.length) U.toast(news.length === 1 ? news[0] : news.length + ' answers from your employer: ' + news.join('. '));
  }

  // ================= NOTIFICATIONS =================
  // Behind the bell: what to know now, then every answer and payslip, newest first. The number on the bell is what came
  // since they last looked (kept on this phone)
  function bellKey() { return 'staffkart.bell.' + (Firebase.uid() || '') + '.' + (Biz.ctx().bizId || ''); }
  function bellAt() { var t = +localStorage.getItem(bellKey()); if (!t) { t = Date.now(); try { localStorage.setItem(bellKey(), t); } catch (e) { /* no room */ } } return t; }
  function answers() {
    var c = Biz.cache, out = [], add = function (what, ico, to) {
      (c[what] || []).forEach(function (x) { var t = answerText(what, x); if (t) out.push({ at: Biz.ms(x.decidedAt) || 0, text: t, note: x.ownerNote || x.reply || '', ico: ico, to: to }); });
    };
    add('myLeaves', 'leave', 'staffLeaves'); add('myRequests', 'handCoins', 'staffPayslips'); add('myCorrections', 'edit', 'staffAttendance');
    return out;
  }
  function unseen() {
    var at = bellAt(), pay = ((me() || {}).settled || []).filter(function (p) { return p.at > at; }).length;
    return answers().filter(function (x) { return x.at > at; }).length + pay + newsRead().list.length;
  }
  function renderNotices() {
    var app = $('#app'), t = Biz.today(), was = bellAt(), away = Object.keys(Biz.cache.ownerAway).filter(function (d) { return d >= t; }).sort();
    try { localStorage.setItem(bellKey(), Date.now()); } catch (e) { /* no room */ }
    app.innerHTML = U.appbar('Notifications', { back: true }) + '<div class="screen"><div id="stNews"></div>' +
      (away.length ? '<div class="card small" id="ntAway"><strong>Your employer is away</strong>' + away.slice(0, 14).map(function (d) {
        var o = Biz.cache.ownerAway[d];
        return '<div class="list-row"><span>' + esc(U.fmtDay(d)) + '</span><span>' + (o.part === 'full' ? '' : '<span>' + (o.part === 'first' ? '1st half' : '2nd half') + '</span> · ') + '<span>' + (o.staffOk ? 'You can take leave' : 'No leave') + '</span></span></div>';
      }).join('') + '</div>' : '') + '<div id="ntAll"></div></div>';
    A().wireBar(); newsCards();
    var draw = function (slips) {
      var box = $('#ntAll'); if (!box) return;
      var list = answers().concat((slips || []).map(function (m) {
        return { at: Biz.ms(m.updatedAt) || 0, text: (m.paidStatus === 'Paid' ? 'Salary paid: ' : 'Payslip ready: ') + A().monthLabel(A().salaryMonthForPayDate(m.payDate)), note: '', ico: 'receipt', to: 'staffPayslips' };
      })).sort(function (a, b) { return b.at - a.at; }).slice(0, 40);
      box.innerHTML = list.length ? '<div class="card list">' + list.map(function (x, i) {
        return U.listBtn('data-nt="' + i + '"', x.ico, esc(x.text), (x.note ? '<span translate="no">' + esc(x.note) + '</span><br>' : '') + (x.at ? '<span>' + esc(U.fmtWhen(x.at, Biz.tz())) + '</span>' : ''), x.at > was ? U.badge('New', 'blue') : '');
      }).join('') + '</div>' : away.length || $('#stNews').innerHTML ? '' : U.empty('bell', 'Nothing new', 'Answers from your employer and new payslips show here.');
      $all('[data-nt]', box).forEach(function (b) { b.addEventListener('click', function () { A().go(list[+b.getAttribute('data-nt')].to); }); });
    };
    draw(); Biz.myPayslips().then(draw, function () { /* no internet: the answers still show */ });
  }

  // ================= MY ATTENDANCE =================
  // Only the answer for the month on screen is drawn (see the owner's calendar)
  var maToken = 0;
  function renderMyAttendance() {
    var app = $('#app'), st = A().state, my = ++maToken;
    var ym = st.myAttMonth || Biz.today().slice(0, 7);
    app.innerHTML = U.appbar('My days') + '<div class="screen">' +
      '<div class="card"><div class="row between"><button class="icon-btn dark" id="maPrev" aria-label="Previous month">' + U.icon('chevLeft') + '</button><strong>' + U.monthLabel(ym) + '</strong><button class="icon-btn dark" id="maNext" aria-label="Next month">' + U.icon('chev') + '</button></div>' +
      '<div id="maCal">' + U.skel('cal') + '</div><div id="maSum"></div></div>' +
      '<div class="hint">Leaves your employer logs by hand are not shown here.</div></div>';
    A().wireBar();
    function shiftMonth(n) { var p = ym.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1 + n, 1)); st.myAttMonth = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); renderMyAttendance(); }
    $('#maPrev').addEventListener('click', function () { shiftMonth(-1); });
    $('#maNext').addEventListener('click', function () { shiftMonth(1); });
    var mb = Owner.monthBounds(ym);
    Biz.myAttendance(mb.from, mb.to).then(function (att) {
      if (!$('#maCal') || my !== maToken) return;
      var leaves = Biz.cache.myLeaves || [];
      var res = Biz.evaluateWith({}, me() || {}, mb.from, mb.to, att, leaves);
      $('#maCal').innerHTML = Owner.calendar(res.days, ym, Biz.today());
      $('#maSum').innerHTML = Owner.sums(res);
      $all('[data-day]', $('#maCal')).forEach(function (b) {
        b.addEventListener('click', function () {
          var date = b.getAttribute('data-day');
          dayModal(res.days.filter(function (x) { return x.date === date; })[0], att[date] || {});
        });
      });
    }).catch(function (e) { if ($('#maCal') && my === maToken) $('#maCal').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
  }
  function dayModal(day, att) {
    var tz = Biz.tz(), fl = day.flags || {}, canAsk = day.date <= Biz.today() && day.status !== 'na' && !askWaiting('day', day.date);
    var line = function (label, p) {
      if (!p) return '';
      return '<div class="list-row"><div><strong>' + label + ' ' + esc(U.fmtTime(Biz.ms(p.at), tz)) + '</strong><div class="small muted">' + esc(p.asked ? 'Photo accepted by your employer' : storeName(p.storeId) + ' · ' + (p.wifi ? 'by shop Wi-Fi' : Device.fmtM(p.dist || 0) + ' away')) + '</div></div>' +
        '<button class="btn ghost sm" style="width:auto" data-photo="' + esc(p.photo) + '">Photo</button></div>';
    };
    var flags = [];
    if (fl.lateMin) flags.push(U.fmtMins(fl.lateMin) + ' late');
    if (day.lateNo) flags.push('late ' + day.lateNo + ' of ' + day.lateOf);
    if (fl.earlyMin) flags.push('left ' + U.fmtMins(fl.earlyMin) + ' early');
    if (fl.missingOut) flags.push('no check-out');
    if (fl.waiting) flags.push('photo waiting for your employer');
    U.openModal(U.fmtDay(day.date), U.kv('Status', day.label || day.status) +
      (fl.decide ? U.kv('Counts as', 'Waiting for your employer') : day.parts.length ? U.kv('Counts as', Owner.partsText(day)) : '') +
      (flags.length ? U.kv('Flags', flags.map(function (x) { return I18N.isHi() && I18N.tr(x) || x; }).join(', ')) : '') + line('In', att.checkIn) + line('Out', att.checkOut) +
      (att.checkOut && att.checkOut.left ? '<div class="small" translate="no" style="margin-top:6px">' + esc(Owner.leftText(att.checkOut)) + '</div>' : '') +
      (att.ownerNote ? '<div class="small muted" style="margin-top:6px">Employer’s note: ' + esc(att.ownerNote) + '</div>' : '') +
      asksAbout('day', day.date) +
      (canAsk ? '<button class="btn secondary" id="mdFix" style="margin-top:10px">' + U.icon('edit') + 'Ask to correct this day</button>' : '') +
      '<button class="btn ghost" id="mdClose" style="margin-top:10px">Close</button>', function (m) {
      if (canAsk) $('#mdFix').addEventListener('click', function () { askDayModal(day); });
      $all('[data-photo]', m).forEach(function (b) { b.addEventListener('click', function () { Owner.showPhoto(b.getAttribute('data-photo')); }); });
      $('#mdClose').addEventListener('click', U.closeModal);
    });
  }

  // ================= ASKING ABOUT A DAY OR A PAYSLIP =================
  // Their requests for one day (kind 'day') or one payslip ('slip', by its pay date), with the answers
  function asksFor(kind, date) { return Biz.cache.myCorrections.filter(function (c) { return c.field === kind && c.date === date; }); }
  function askWaiting(kind, date) { return asksFor(kind, date).some(function (c) { return c.status === 'pending'; }); }
  function askBadge(c) {
    return c.status === 'done' ? U.badge(c.field === 'slip' ? 'Answered' : 'Corrected', 'active') : c.status === 'declined' ? U.badge('Not accepted', 'exited') : U.badge('Waiting', 'due');
  }
  function askWanted(c) { return c.field === 'slip' ? '<div class="small" translate="no" style="margin-top:4px">' + esc('“' + c.wanted + '”') + '</div>' : '<div class="small" style="margin-top:4px">' + esc('Should be: ' + c.wanted) + '</div>'; }
  // The app's own words in an answer follow the language ("Changed to …", what a day counts as); the rest is as it was written
  function replyLine(c) {
    if (!c.reply) return '';
    var line = function (h) { return '<div class="small" style="margin-top:4px">' + h + '</div>'; }, own = function (t) { return '<span translate="no">' + esc(t) + '</span>'; };
    if (/^Changed to “/.test(c.reply)) return line(esc(bizName() + ': ' + c.reply));
    var m = c.field === 'day' && c.status === 'done' ? /^(.*?)( · [^]*)?$/.exec(c.reply) : null;
    return line(m ? own(bizName() + ': ') + '<span>' + esc(m[1]) + '</span>' + own(m[2] || '') : own(bizName() + ': ' + c.reply));
  }
  function asksAbout(kind, date) {
    return asksFor(kind, date).map(function (c) {
      return '<div class="card" data-my-ask="' + esc(c.id) + '" style="padding:12px 14px;margin:10px 0 0"><div class="row between"><strong>' + (kind === 'slip' ? 'Your question' : 'You asked to correct this day') + '</strong>' + askBadge(c) + '</div>' +
        askWanted(c) + (c.note ? '<div class="small muted" translate="no">' + esc(c.note) + '</div>' : '') + replyLine(c) + '</div>';
    }).join('');
  }
  function askDayModal(day) {
    // the same names the owner chooses from; nobody asks for a cut
    var opts = ['present', 'half_informed', 'leave_informed', 'off'].map(function (k) { var l = Rules.OVERRIDES[k].label; return '<option value="' + l + '">' + l + '</option>'; }).join('');
    U.openModal('Ask to correct this day', '<p class="small" style="margin-top:0">' + esc(U.fmtDay(day.date)) + '</p><div class="hint">' + esc('It shows: ' + (day.label || day.status)) + '</div>' +
      U.field('What it should be', '<select id="adWanted">' + opts + '</select>') +
      U.field('Why', '<textarea id="adNote" maxlength="300" placeholder="e.g. My phone was dead, I came at 9:30"></textarea>') +
      '<div class="hint">' + esc(bizName()) + ' checks it and answers. You will see the answer on this day.</div>' +
      '<div class="err" id="adErr" role="alert"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="adCancel">Cancel</button><button class="btn" id="adSend">Send</button></div>', function () {
      $('#adCancel').addEventListener('click', U.closeModal);
      $('#adSend').addEventListener('click', function () {
        var note = $('#adNote').value.trim();
        if (!note) { $('#adErr').textContent = 'Write why, so that your employer can check it.'; return; }
        sendAsk(this, $('#adErr'), { field: 'day', date: day.date, current: U.fmtDay(day.date) + ': ' + (day.label || day.status), wanted: $('#adWanted').value, note: note });
      });
    });
  }
  function askSlipModal(m) {
    U.openModal('Ask about this payslip', '<p class="small" style="margin-top:0">' + esc(Owner.askTitle({ field: 'slip', date: m.payDate })) + '</p>' +
      U.field('Your question', '<textarea id="aqText" maxlength="200" placeholder="e.g. Why was one day cut?"></textarea>') +
      '<div class="hint">' + esc(bizName()) + ' answers in writing. You will see the answer under this payslip.</div>' +
      '<div class="err" id="aqErr" role="alert"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="aqCancel">Cancel</button><button class="btn" id="aqSend">Send</button></div>', function () {
      $('#aqCancel').addEventListener('click', U.closeModal);
      $('#aqSend').addEventListener('click', function () {
        var text = $('#aqText').value.trim();
        if (!text) { $('#aqErr').textContent = 'Write your question.'; return; }
        // owners on version 101 or before see only "Shows" and "Should be": this says which payslip it is
        sendAsk(this, $('#aqErr'), { field: 'slip', date: m.payDate, current: Owner.askTitle({ field: 'slip', date: m.payDate }), wanted: text });
      });
    });
  }
  function sendAsk(btn, err, f) {
    U.busy(btn, true);
    Biz.askCorrection(f).then(function () { U.closeModal(); U.toast('Sent to ' + bizName()); })
      .catch(function (e) { U.busy(btn, false); err.textContent = U.errText(e); });
  }

  // ================= PAYSLIPS =================
  var slipAt = 0; // which payslip is on top; 0 = the latest
  function renderPayslips() {
    var app = $('#app');
    app.innerHTML = U.appbar('My pay') + '<div class="screen"><div id="psList">' + U.skel() + '</div></div>';
    A().wireBar();
    Biz.myPayslips().then(function (list) {
      if (!$('#psList')) return;
      // Variable pay (for staff who have it): what is set aside for them and when it is paid
      var withVar = list.filter(function (m) { return m.variablePay > 0; });
      var setAside = withVar.filter(function (m) { return !m.variablePaidOut; }).reduce(function (t, m) { return t + (+m.variableEarned || 0); }, 0);
      var cycle = { quarterly: 'every 3 months', halfYearly: 'every 6 months', annual: 'once a year' }[(withVar[0] || {}).payoutCycle] || 'every 3 months';
      var head = withVar.length ? '<div class="card"><div class="kpi"><div class="box"><div class="k">Variable pay set aside</div><div class="v">' + esc(U.money(Math.round(setAside * 100) / 100)) + '</div></div></div>' +
        '<div class="hint" style="margin-top:8px">Earned against your monthly target and paid ' + cycle + ', once you have worked a full year. Leaving without proper notice and handover means what is still unpaid is not paid. This adds up the payslips shared with you.</div></div>' : '';
      var at = Math.min(slipAt, Math.max(0, list.length - 1)), m = list[at], state = function (x) { return x.withheld ? 'Withheld' : x.paidStatus === 'Paid' ? 'Paid' : x.paidStatus === 'Partially paid' ? 'Partially paid' : 'Not paid yet'; };
      var month = function (x) { return A().monthLabel(A().salaryMonthForPayDate(x.payDate)); }, name = (me() && me().name) || Firebase.displayName();
      // A browser cannot stop screenshots as the phone app does, so without the download only the total shows there
      var get = Biz.canDownload(), full = get || !Billing.shown();
      $('#psList').innerHTML = (m ? '<div data-slip="' + at + '">' + (full ? A().slipHTML(name, bizName(), m, state(m), A().drawn('my' + m.payDate) ? '' : ' print')
            : '<div class="card" id="psShort">' + U.kv(month(m), U.money(m.withheld ? 0 : m.netPay || 0)) + U.kv('Status', state(m)) + '<p class="hint">Open the StaffKart app on your phone to see the full payslip.</p></div>') +
          '<button class="btn secondary" data-pdf' + (get ? '' : ' disabled aria-describedby="psWhy"') + '>' + U.icon(get ? 'download' : 'lock') + 'Download payslip</button>' +
          (get ? '' : '<p class="hint" id="psWhy">' + (Billing.shown() ? 'Your employer’s plan does not include downloading payslips. Ask your employer about it.' : 'Downloading payslips is not turned on for your shop. Ask your employer about it.') + '</p>') + asksAbout('slip', m.payDate) +
          (askWaiting('slip', m.payDate) ? '' : '<button class="btn ghost" id="psQ" style="margin-top:10px">' + U.icon('info') + 'Ask about this payslip</button>') + '</div>' : U.empty('receipt', 'No payslips shared yet', 'They appear here when your employer saves your salary.')) +
        (list.length > 1 ? '<h2 class="section">Your payslips</h2><div class="card pay-list" style="padding:4px 16px">' + list.map(function (x, i) {
          return '<button class="pay-main" data-ps="' + i + '" aria-pressed="' + (i === at) + '"><span class="pay-in"><b>' + esc(month(x)) + '</b><span class="small muted">' + state(x) + '</span></span><span class="pay-amt"><b>' + esc(U.money(x.withheld ? 0 : x.netPay || 0)) + '</b></span>' + U.chev() + '</button>';
        }).join('') + '</div>' : '') + '<div style="height:14px"></div>' + advanceCard() + head;
      if (m) $('[data-pdf]').addEventListener('click', function () { if (Biz.canDownload()) A().payslipPDF({ name: name }, m); });
      if ($('#psQ')) $('#psQ').addEventListener('click', function () { askSlipModal(m); });
      $all('[data-ps]').forEach(function (b) { b.addEventListener('click', function () { slipAt = +b.getAttribute('data-ps'); renderPayslips(); window.scrollTo(0, 0); }); });
      wireRequests($('#psList'));
      if ($('#psAsk')) $('#psAsk').addEventListener('click', askAdvanceModal);
    }).catch(function (e) { if ($('#psList')) $('#psList').innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
  }

  // ================= ADVANCES (on the payslips screen) =================
  // What the employer gave them, what is still to be cut from salary, and asking for more: up to
  // 30% of their salary, less what they still owe. Shown while the employer shares advances.
  function advanceCard() {
    var mine = me() || {}, on = mine.advanceOutstanding != null;
    var asks = (Biz.cache.myRequests || []).filter(function (r) { return r.kind === 'advance'; });
    if (!on && !asks.length) return '';
    var room = Biz.advanceRoom();
    var given = (on && Array.isArray(mine.advances) ? mine.advances.slice() : [])
      .sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    var wait = Biz.advanceWait(mine);
    var ask = !on || !canWork() ? ''
      : wait ? '<div class="hint" id="psWait" style="margin-top:10px">' + esc(wait.date ? I18N.t('You can ask for an advance from {date}.', { date: U.fmtDate(wait.date) }) : I18N.t('You can ask for an advance from day # of each month.').replace('#', wait.day)) + '</div>'
      : room > 0 ? '<button class="btn" id="psAsk" style="margin-top:12px">' + U.icon('handCoins') + 'Ask for an advance</button>'
      : '<div class="hint" style="margin-top:10px">' + (!Biz.policy().advancePct ? 'Your employer does not take requests for advances in the app.' : mine.advanceLimit > 0 ? 'Your requests waiting for an answer use up what you can ask for now.' : 'You can ask for an advance again once you owe less than ' + Biz.policy().advancePct + '% of your salary.') + '</div>';
    return '<div class="card" id="psAdv"><span class="card-title">' + U.icon('handCoins') + 'Advance</span>' +
      (on ? '<div class="kpi" style="margin-top:10px"><div class="box"><div class="k">Still to repay</div><div class="v" id="psOwed">' + esc(U.money(+mine.advanceOutstanding || 0)) + '</div></div>' +
        '<div class="box"><div class="k">You can ask for</div><div class="v" id="psRoom">' + esc(U.money(room)) + '</div></div></div>' : '') +
      ask +
      (asks.length ? '<div style="margin-top:8px">' + asks.map(requestRow).join('') + '</div>' : '') +
      (given.length ? '<div style="margin-top:8px">' + given.map(function (a) {
        return '<div class="list-row"><span class="small muted">' + esc('Advance on ' + U.fmtDate(a.date)) + (a.item ? '<br>' + esc('Product: ' + a.item) : '') + '</span><strong>' + esc(U.money(+a.amount || 0)) + '</strong></div>';
      }).join('') + '</div>' : '') +
      '<div class="hint" style="margin-top:8px">Up to ' + Biz.policy().advancePct + '% of your salary, less what you still owe. Each payslip shows how much advance was cut from that month’s salary.</div></div>';
  }
  // A request sent from the app: waiting, approved or not; one not approved can be withdrawn
  var REQ_STATE = { pending: ['Waiting', 'due'], approved: ['Approved', 'active'], declined: ['Not approved', 'exited'] };
  function requestRow(r) {
    var st = REQ_STATE[r.status] || REQ_STATE.pending, sent = Biz.ms(r.createdAt);
    var what = r.kind === 'resign' ? 'Resigned · last day ' + U.fmtDate(r.lastWorkingDay) : 'Asked for ' + U.money(r.amount);
    return '<div class="list-row" data-req="' + esc(r.id) + '"><div style="min-width:0"><div><strong>' + esc(what) + '</strong></div>' +
      (r.form === 'product' ? '<div class="small">' + esc('Product: ' + r.item) + '</div>' : '') +
      '<div class="small muted">' + esc((sent ? 'Sent ' + U.fmtWhen(sent, Biz.tz()) : 'Sending…') + (r.note ? ' · “' + r.note + '”' : '')) + '</div>' +
      (r.reply ? '<div class="small">' + esc('Reply: ' + r.reply) + '</div>' : '') +
      (r.status !== 'approved' ? '<button class="btn ghost sm" data-withdraw-req="' + esc(r.id) + '" style="width:auto;margin-top:6px">' + (r.status === 'pending' ? 'Withdraw' : 'Remove') + '</button>' : '') +
      '</div>' + U.badge(st[0], st[1]) + '</div>';
  }
  function wireRequests(root) {
    $all('[data-withdraw-req]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-withdraw-req');
        var r = (Biz.cache.myRequests || []).filter(function (x) { return x.id === id; })[0];
        var title = r && r.status === 'pending' ? (r.kind === 'resign' ? 'Withdraw your resignation?' : 'Withdraw this request?') : 'Remove this request?';
        U.confirmBox(title, r && r.status === 'pending' ? bizName() + ' will no longer see it.' : 'It goes from your list.', r && r.status === 'pending' ? 'Withdraw' : 'Remove', true).then(function (ok) {
          if (!ok) return;
          Biz.withdrawRequest(id).then(function () { U.toast(r && r.status === 'pending' ? 'Withdrawn' : 'Removed'); }).catch(function (e) { U.toast(U.errText(e)); });
        });
      });
    });
  }
  function askAdvanceModal() {
    var room = Biz.advanceRoom();
    U.openModal('Ask for an advance', '<p class="small" style="margin-top:0">You can ask for up to <strong>' + esc(U.money(room)) + '</strong>: ' + Biz.policy().advancePct + '% of your salary, less what you still owe and what you have already asked for.</p>' +
      '<div class="seg" id="aaForm"><button type="button" class="active" data-form="cash">Cash</button><button type="button" data-form="product">A product</button></div>' +
      '<label class="field" id="aaItemRow" hidden><span>Which product</span><input id="aaItem" maxlength="80" placeholder="e.g. Phone cover, earphones" /></label>' +
      '<label class="field"><span id="aaAmtLabel">Amount (₹)</span><input id="aaAmt" type="number" inputmode="numeric" min="1" max="' + room + '" placeholder="e.g. ' + Math.min(room, 2000) + '" /></label>' +
      '<label class="field"><span>What it is for (optional)</span><input id="aaNote" maxlength="200" placeholder="e.g. rent, medical" /></label>' +
      '<div class="err" id="aaErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="aaCancel">Cancel</button><button class="btn" id="aaSend">Send request</button></div>', function () {
        var form = 'cash';
        $all('#aaForm [data-form]').forEach(function (b) {
          b.addEventListener('click', function () {
            form = b.getAttribute('data-form');
            $all('#aaForm [data-form]').forEach(function (x) { x.classList.toggle('active', x === b); });
            $('#aaItemRow').hidden = form !== 'product';
            $('#aaAmtLabel').textContent = I18N.t(form === 'product' ? 'Product value (₹)' : 'Amount (₹)');
          });
        });
        $('#aaCancel').addEventListener('click', U.closeModal);
        $('#aaSend').addEventListener('click', function () {
          var amt = Math.round(+$('#aaAmt').value), max = Biz.advanceRoom(), btn = this, item = $('#aaItem').value.trim();
          if (form === 'product' && !item) { $('#aaErr').textContent = I18N.t('Write which product you are taking.'); return; }
          if (!(amt > 0)) { $('#aaErr').textContent = 'Enter the amount you need.'; return; }
          if (amt > max) { $('#aaErr').textContent = 'You can ask for up to ' + U.money(max) + '.'; return; }
          U.busy(btn, true, 'Sending…');
          Biz.askAdvance(amt, $('#aaNote').value.trim(), form, item).then(function () { U.closeModal(); U.toast('Sent to ' + bizName()); })
            .catch(function (e) { U.busy(btn, false); $('#aaErr').textContent = U.errText(e); });
        });
      });
  }

  // ================= RESIGNING =================
  // A month's notice from today: the last working day is shown straight away, and the employer
  // is asked to accept it
  function myResignation() {
    return (Biz.cache.myRequests || []).filter(function (r) { return r.kind === 'resign' && r.status !== 'declined'; })[0] || null;
  }
  function resignCard() {
    var r = myResignation();
    if (!r) return '';
    var ok = r.status === 'approved';
    return '<div class="card" id="stResign"><span class="card-title">' + U.icon('exit') + 'Your last working day</span>' +
      '<div class="row between" style="margin-top:6px"><strong>' + esc(U.fmtDate(r.lastWorkingDay)) + '</strong>' + U.badge(ok ? 'Accepted' : 'Waiting', ok ? 'active' : 'due') + '</div>' +
      '<div class="small muted" style="margin-top:4px">' + esc(ok ? 'Your resignation was accepted. Hand over your work before you go to get your full final salary.' : 'You resigned with a month’s notice. Waiting for ' + bizName() + ' to accept.') + '</div></div>';
  }
  function resignModal() {
    var day = Biz.resignDate();
    U.openModal('Resign', '<p style="margin-top:0">Your last working day will be <strong id="rsDay">' + esc(U.fmtDate(day)) + '</strong>, a month’s notice from today.</p>' +
      '<p class="small muted">' + esc(bizName()) + ' is told and accepts it. Work until then and hand over your work to get your full final salary.</p>' +
      '<label class="field"><span>Message to your employer (optional)</span><input id="rsNote" maxlength="200" /></label>' +
      '<div class="err" id="rsErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="rsCancel">Cancel</button><button class="btn danger" id="rsSend">Resign</button></div>', function () {
        $('#rsCancel').addEventListener('click', U.closeModal);
        $('#rsSend').addEventListener('click', function () {
          var btn = this;
          U.busy(btn, true, 'Sending…');
          Biz.resign($('#rsNote').value.trim()).then(function () { U.closeModal(); U.toast('Resignation sent. Last working day ' + U.fmtDate(day)); })
            .catch(function (e) { U.busy(btn, false); $('#rsErr').textContent = U.errText(e); });
        });
      });
  }

  // ================= SETTINGS =================
  function renderSettings() {
    var app = $('#app'), s = me() || {};
    var others = (Biz.ctx().matches || []).length > 1;
    var name = s.name || Firebase.displayName() || '';
    app.innerHTML = U.appbar('Profile', { back: true }) + '<div class="screen">' +
      '<div class="card profile-head"><div class="row">' + U.avatar(name || bizName(), Biz.face(Biz.ctx().empId), 'xl') +
      '<div style="min-width:0;flex:1" translate="no"><div class="choice-title">' + esc(name || '—') + '</div><div class="small muted one-line">' + esc(Firebase.email()) + '</div></div>' +
      '<div><button class="btn ghost sm" id="ssPic"></button><div class="hint">Your employer sees it next to your name.</div></div></div>' +
      '<div style="margin-top:12px">' + U.kv('Works at', bizName()) + U.kv('Shift', U.fmtHM(shift().start) + ' – ' + U.fmtHM(shift().end)) + '</div></div>' +
      '<div id="ssProfiles"></div><div id="pcSlot"></div>' +
      '<h2 class="section">You</h2><div class="card list">' +
      U.listBtn('data-go="staffProfile"', 'user', 'My details', 'Photo, name, address, mobile and work experience') +
      U.listBtn('data-go="staffDetails"', 'idCard', 'My record at ' + esc(bizName()), 'What ' + esc(bizName()) + ' has on record, and asking to correct it') +
      U.listBtn('id="ssJobs"', 'briefcase', 'Where you have worked', 'Your joining and leaving dates') +
      (myResignation() ? U.listBtn('id="ssResign"', 'exit', 'Resigned', 'Last working day ' + U.fmtDate(myResignation().lastWorkingDay) + (myResignation().status === 'approved' ? ', accepted' : ', waiting for ' + bizName()))
        : canWork() ? U.listBtn('id="ssResign"', 'exit', 'Resign', 'A month’s notice: see your last working day straight away') : '') +
      '</div>' +
      '<h2 class="section">App</h2><div class="card list">' +
      U.listBtn('id="ssRemind"' + (Biz.canBell() ? '' : ' data-locked'), Biz.canBell() ? 'bell' : 'lock', 'Set a reminder to check in and check out', remindSummary()) +
      U.listBtn('id="ssLang"', 'note', 'Language', I18N.isHi() ? 'हिंदी' : 'English') +
      A().soundRow() +
      U.listBtn('id="ssRules"', 'book', 'Rule book', 'The rules of ' + esc(bizName()) + ' you accepted') +
      ((Biz.ctx().invites || []).length ? U.listBtn('data-go="invites"', 'mail', 'Invitations', 'Other businesses that added your Gmail') : '') +
      (others ? U.listBtn('id="ssSwitch"', 'store', 'Switch business') : '') +
      U.listBtn('data-legal="staff-notice"', 'info', 'What your employer can see', 'Attendance photos, location and leave') +
      '</div>' +
      '<div id="ssSeek"></div><h2 class="section">Help &amp; legal</h2><div class="card list">' + A().legalRows() + '</div>' +
      '<h2 class="section">Account</h2><div class="card list">' + U.listBtn('id="ssOut"', 'logout', 'Sign out') +
      U.listBtn('data-go="account"', 'shield', 'Account and privacy', 'Delete my account') + '</div>' +
      A().versionLine() +
      '</div>';
    A().wireBar();
    A().wireLegalLinks(app);
    if (Firebase.profiles().length) Admin.profiles('#ssProfiles');
    if ($('#ssSwitch')) $('#ssSwitch').addEventListener('click', function () { Biz.stop(); A().go('chooseBiz'); });
    $('#ssJobs').addEventListener('click', jobsModal);
    if ($('#ssResign')) $('#ssResign').addEventListener('click', function () {
      var r = myResignation();
      if (!r) return resignModal();
      if (r.status === 'approved') return U.toast('Accepted. Talk to ' + bizName() + ' to change it.');
      U.confirmBox('Withdraw your resignation?', 'You stay on. ' + bizName() + ' will no longer see it.', 'Withdraw', true).then(function (ok) {
        if (ok) Biz.withdrawRequest(r.id).then(function () { U.toast('Resignation withdrawn'); }).catch(function (e) { U.toast(U.errText(e)); });
      });
    });
    // Their photo, set right here (a tap on the picture does the same)
    var c = Biz.ctx(), hasPic = function () { return !!(c.profile && c.profile.photoAt); };
    var drawPic = function () { if ($('#ssPic')) $('#ssPic').innerHTML = U.icon('camera') + (hasPic() ? 'Change photo' : 'Add a profile photo'); };
    drawPic();
    $all('#ssPic, .profile-head .avatar').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!c.profile) return A().go('staffProfile'); // joined before details were asked for, or not read yet
        pickPhoto(hasPic(), function (x) { return keepPhoto(x).then(function () { if (A().state.route === 'staffSettings') renderSettings(); }); }, function (e) { U.toast(U.errText(e)); });
      });
    });
    // How much of their details they have given (read once for staff who joined)
    var bar = function (p) {
      drawPic();
      var el = $('#pcSlot'); if (!el || !p) return;
      el.innerHTML = U.profileBar([p.firstName || p.name, p.lastName, p.fatherName, p.age, p.gender, p.phone, p.address, p.fresher != null || p.jobs], 'staffProfile');
      if ($('#pcBar')) $('#pcBar').addEventListener('click', function () { A().go('staffProfile'); });
    };
    if (c.profile !== undefined) bar(c.profile);
    else Biz.myProfile().then(function (x) { c.profile = x || null; bar(c.profile); }, function () { /* offline: no bar */ });
    $all('[data-go]', app).forEach(function (b) { b.addEventListener('click', function () { A().go(b.getAttribute('data-go')); }); });
    $('#ssLang').addEventListener('click', function () { A().langModal(); });
    $('#ssRemind').addEventListener('click', remindModal);
    $('#ssRules').addEventListener('click', rulesModal);
    Jobs.seekEntry('#ssSeek');
    $('#ssOut').addEventListener('click', function () { A().logout(); });
  }
  function rulesModal() {
      U.openModal('Rule book', '<div id="rbView">' + U.skel() + '</div><button class="btn" id="rbClose">Close</button>', function () {
        $('#rbClose').addEventListener('click', U.closeModal);
        Biz.rulebookOf(Biz.ctx().bizId).then(function (rb) {
          if (!$('#rbView')) return;
          $('#rbView').innerHTML = rb ? ruleBookHTML(rb, { staffName: (me() || {}).name, payDay: (me() || {}).payableDay, preview: true })
            : '<div class="card warn">' + esc(I18N.t('{biz} has not published its rule book yet.', { biz: bizName() })) + '</div>';
        }).catch(function (e) { if ($('#rbView')) $('#rbView').innerHTML = '<div class="card warn">' + esc(U.errText(e)) + '</div>'; });
      });
  }

  // ================= MY DETAILS (see what is on record; ask to correct it) =================
  var FIELD_LABEL = { name: 'Name', phone: 'Mobile number', joiningDate: 'Joining date', shift: 'Shift', weekOff: 'Weekly off', other: 'Something else' };
  var DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function currentValue(field) {
    var s = me() || {};
    if (field === 'name') return s.name || '';
    if (field === 'phone') return s.phone || '';
    if (field === 'joiningDate') return s.joiningDate ? U.fmtDate(s.joiningDate) : '';
    if (field === 'shift') return U.fmtHM(shift().start) + ' – ' + U.fmtHM(shift().end);
    if (field === 'weekOff') return s.weekOffDay == null ? 'None' : DOW[s.weekOffDay];
    return '';
  }
  function renderDetails() {
    var app = $('#app'), s = me() || {};
    var stores = Array.isArray(s.storeIds) && s.storeIds.length ? s.storeIds.map(storeName).join(', ') : 'Any of the stores';
    var earlier = Array.isArray(s.stints) ? s.stints : [];
    app.innerHTML = U.appbar('My record', { back: true }) + '<div class="screen">' +
      '<div class="card"><h2>Your record at ' + esc(bizName()) + '</h2>' +
      U.kv('Name', s.name || '—') +
      U.kv('Gmail you sign in with', Firebase.email() || s.email || '—') +
      U.kv('Mobile number', s.phone || 'Not given') +
      U.kv('Joining date', s.joiningDate ? U.fmtDate(s.joiningDate) : 'Not set') +
      (earlier.length ? U.kv('Earlier periods here', earlier.map(function (p) { return (p.joinedAt ? U.fmtDate(p.joinedAt) : '?') + ' – ' + (p.endedAt ? U.fmtDate(p.endedAt) : '?'); }).join('; ')) : '') +
      (s.status === 'exited' ? U.kv('Last working day', s.lastWorkingDay ? U.fmtDate(s.lastWorkingDay) : '—') : '') +
      U.kv('Shift', currentValue('shift')) +
      U.kv('Weekly off', currentValue('weekOff')) +
      U.kv('Can check in at', stores) +
      U.kv('App attendance', s.attendanceFrom ? 'From ' + U.fmtDate(s.attendanceFrom) : 'Off') +
      U.kv('Salary paid on', (s.payableDay || 10) + U.ord(s.payableDay || 10) + ' of the month') +
      '<div class="hint">' + esc(bizName()) + ' keeps this record. If something is wrong or missing, ask them to correct it. Your salary amounts are on your payslips.</div>' +
      '<button class="btn" id="mdAsk" style="margin-top:12px">' + U.icon('edit') + 'Ask to correct something</button></div>' +
      '<h2 class="section">Your requests</h2><div id="mdAsks">' + U.skel() + '</div>' +
      '<h2 class="section">What is held about you</h2><div class="card"><ul class="small notice-list" style="margin:0">' +
      '<li>The record above.</li>' +
      '<li>Each check-in and check-out: the time, the store and your phone’s location at that moment, and why you left early if you did. Your location is not collected at any other time.</li>' +
      '<li>Check-in photos, deleted after ' + photoDays() + ' days.</li>' +
      '<li>Your leave requests, the reasons you wrote and the decisions on them.</li>' +
      '<li>Payslips ' + esc(bizName()) + ' shares with you, and the salary records behind them.</li>' +
      '<li>This phone’s notification address, if you turned notifications on.</li></ul>' +
      '<p class="small" style="margin-bottom:0">Other staff cannot see any of it. After you leave, you can still see your leaves and payslips for ' + Biz.EXIT_ACCESS_DAYS + ' days.</p>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn ghost sm" data-legal="staff-notice">What your employer can see</button><button class="btn ghost sm" data-legal="privacy">Privacy policy</button></div></div>' +
      '</div>';
    A().wireBar();
    A().wireLegalLinks(app);
    $('#mdAsk').addEventListener('click', askModal);
    loadAsks();
  }
  function loadAsks() {
    var box = $('#mdAsks'), list = Biz.cache.myCorrections; if (!box) return;
    if (!list.length && !Biz.cache.myCorrectionsLoaded) return; // still being read: drawn again when it is here
    box.innerHTML = list.length ? list.map(function (c) {
      var when = c.createdAt && c.createdAt.toMillis ? U.fmtDate(new Date(c.createdAt.toMillis() + Biz.settings().tzOffsetMin * 60000).toISOString().slice(0, 10)) : '';
      return '<div class="card" style="padding:12px 14px"><div class="row between"><strong>' + esc(FIELD_LABEL[c.field] || Owner.askTitle(c)) + '</strong>' + askBadge(c) + '</div>' + askWanted(c) +
        (c.note ? '<div class="small muted" translate="no">' + esc(c.note) + '</div>' : '') + replyLine(c) +
        '<div class="small muted" style="margin-top:4px">' + esc(when ? 'Asked on ' + when : '') + '</div>' +
        (c.status === 'pending' ? '<button class="btn text sm" data-withdraw="' + esc(c.id) + '" style="width:auto;margin-top:4px">Withdraw</button>' : '') +
        '</div>';
    }).join('') : '<div class="card"><div class="small muted">No requests yet.</div></div>';
    $all('[data-withdraw]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        U.confirmBox('Withdraw this request?', 'Your employer will no longer see it.', 'Withdraw', true).then(function (ok) {
          if (!ok) return;
          Biz.withdrawCorrection(b.getAttribute('data-withdraw')).then(function () { U.toast('Request withdrawn'); })
            .catch(function (e) { U.toast(U.errText(e)); });
        });
      });
    });
  }
  function askModal() {
    var opts = Object.keys(FIELD_LABEL).map(function (k) { return '<option value="' + k + '">' + FIELD_LABEL[k] + '</option>'; }).join('');
    U.openModal('Ask to correct something', '' +
      U.field('What is wrong', '<select id="akField">' + opts + '</select>') +
      '<div class="hint" id="akNow"></div>' +
      U.field('What it should be', '<input id="akWanted" maxlength="200" placeholder="The correct value" />') +
      U.field('Anything else ' + bizName() + ' should know (optional)', '<textarea id="akNote" maxlength="300"></textarea>') +
      '<div class="hint">' + esc(bizName()) + ' is told and makes the change. You will see the answer here.</div>' +
      '<div class="err" id="akErr"></div>' +
      '<div class="btn-row"><button class="btn ghost" id="akCancel">Cancel</button><button class="btn" id="akSend">Send</button></div>', function () {
      function now() { var v = currentValue($('#akField').value); $('#akNow').textContent = v ? 'It shows: ' + v : ''; }
      $('#akField').addEventListener('change', function () { now(); U.fieldMsg($('#akWanted'), ''); }); now();
      $('#akWanted').addEventListener('input', function () { U.fieldMsg(this, ''); });
      $('#akCancel').addEventListener('click', U.closeModal);
      $('#akSend').addEventListener('click', function () {
        var field = $('#akField').value, wanted = $('#akWanted').value.trim();
        if (!wanted) { $('#akErr').textContent = 'Write what it should be.'; return; }
        var chk = field === 'name' ? Rules.checkName(wanted) : field === 'phone' ? Rules.checkPhone(wanted) : null;
        if (chk && chk.error) { U.fieldMsg($('#akWanted'), I18N.t(chk.error, chk.vars)); $('#akErr').textContent = ''; return; }
        if (chk) wanted = chk.value;
        var btn = this; btn.disabled = true;
        Biz.askCorrection({ field: field, current: currentValue(field), wanted: wanted, note: $('#akNote').value.trim() })
          .then(function () { U.closeModal(); U.toast('Sent to ' + bizName()); })
          .catch(function (e) { btn.disabled = false; $('#akErr').textContent = U.errText(e); });
      });
    });
  }

  // Employment history: every business that has your Gmail on its staff list, with the dates
  function jobsModal() {
    U.openModal('Where you have worked', '<div id="jbList">' + U.skel() + '</div><button class="btn ghost" id="jbClose" style="margin-top:10px">Close</button>', function () {
      $('#jbClose').addEventListener('click', U.closeModal);
      Biz.myJobs().then(function (jobs) {
        var box = $('#jbList'); if (!box) return;
        var day = function (ms) { return new Date(ms).toISOString().slice(0, 10); };
        box.innerHTML = jobs.length ? jobs.map(function (j) {
          var open = j.status !== 'active' && j.accessUntil && j.accessUntil > Date.now();
          return '<div class="card" style="padding:12px 14px"><div class="row between"><strong>' + esc(j.bizName || 'A business') + '</strong>' +
            (j.status === 'active' ? U.badge('Working here', 'active') : U.badge('Left', '')) + '</div>' +
            j.periods.slice().reverse().map(function (p) {
              return '<div class="small muted" style="margin-top:4px">' + esc((p.joinedAt ? U.fmtDate(p.joinedAt) : 'Joining date not set') + ' – ' + (p.endedAt ? U.fmtDate(p.endedAt) : p.current ? 'now' : 'left')) + '</div>';
            }).join('') +
            (j.status !== 'active' ? '<div class="small" style="margin-top:6px">' + esc(open ? 'Your leaves and payslips stay open until ' + U.fmtDate(day(j.accessUntil)) + '.' : 'Your access to leaves and payslips here has ended.') + '</div>' : '') +
            '</div>';
        }).join('') + '<div class="hint">Each business shows here for as long as it keeps your record in StaffKart.</div>'
          : U.empty('briefcase', 'Nothing to show', 'No business has your Gmail on its staff list.');
      }).catch(function (e) { var box = $('#jbList'); if (box) box.innerHTML = '<div class="empty small">' + esc(U.errText(e)) + '</div>'; });
    });
  }

  return { unseen: unseen, renderNotices: renderNotices,
    renderChooseBiz: renderChooseBiz, renderHome: renderHome, renderMyLeaves: renderMyLeaves,
    renderMyAttendance: renderMyAttendance, renderPayslips: renderPayslips, renderSettings: renderSettings, renderDetails: renderDetails,
    remind: remind, remindModal: remindModal, rulesModal: rulesModal, readFile: readFile, watchDecisions: watchDecisions, checkLeave: checkLeave, punch: punch, leaveClosed: leaveClosed, noticeGate: noticeGate,
    renderProfile: renderProfile, renderInvites: renderInvites, openInvite: openInvite, renderRuleBook: renderRuleBook, ruleBookHTML: ruleBookHTML, genderLabel: genderLabel
  };
})();
