/*
 * device.js — location, live camera photo, alert sound/vibration, push notifications. window.Device
 */
window.Device = (function () {
  'use strict';
  var UIx = window.UI;

  function native() { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); }
  function plugin(name) { return (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins[name]) || null; }
  function platform() { return (window.Capacitor && Capacitor.getPlatform && Capacitor.getPlatform()) || 'web'; }

  // ---------- location ----------
  function distanceM(lat1, lng1, lat2, lng2) {
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function locErr(code) {
    var e = new Error(code === 'denied'
      ? 'Location permission is off. Allow location for this app in phone Settings, then try again.'
      : code === 'precise' ? 'Precise location is off. In phone Settings → Apps → StaffKart → Location, turn on “Use precise location”, then try again.'
        : code === 'fake' ? 'A fake location app is on. Turn it off, wait one minute, then try again.'
        : code === 'off' ? 'Turn on Location (GPS) on your phone and try again.'
          : 'Could not get your location. Step near a door or window and try again.');
    e.code = code; return e;
  }

  // A phone's first location is often tens of metres off, most of all on old phones and indoors, and
  // gets better over the next seconds. So keep listening: stop at the first location that is `enough`,
  // or a while after the first one that is precise, with the most accurate so far. Until the GPS answers,
  // which can take over half a minute, a phone only knows its cell tower (some 200 m): that is no answer yet.
  // Nor is one just outside the shop, for which enough() says 'near': it may come from the networks around,
  // sound precise and be 80 m off.
  // other(), asked meanwhile, may find another way to tell where they are: { found: … } then. Once asked, it is waited for.
  var PATIENT_MS = 45000, SETTLE_MS = 12000, PRECISE_M = 50;
  function bestFix(watch, enough, other) {
    return new Promise(function (resolve, reject) {
      var best = null, why = 'timeout', over = false, stop = null, timer, settling = false, found = null, looking = false, late = false, settle = window.__EMULATOR__ ? 1500 : SETTLE_MS;
      function end() {
        if (over) return;
        over = true; clearTimeout(timer); clearTimeout(asking); if (stop) stop();
        if (found || best) resolve(found ? { found: found } : best); else reject(locErr(why));
      }
      function timeUp() { if (looking) late = true; else end(); }
      timer = setTimeout(timeUp, PATIENT_MS);
      var asking = other && setTimeout(function () {
        looking = true;
        other().then(function (x) { looking = false; if (x) found = x; if (x || late) end(); }, function (e) { why = (e && e.code) || why; end(); });
      }, settle + 500);
      stop = watch(function (p) {
        if (over) return;
        var fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy == null ? 999 : p.coords.accuracy, at: p.timestamp };
        var ok = enough(fix);
        if (!settling && ok !== 'near' && fix.acc <= PRECISE_M) { settling = true; clearTimeout(timer); timer = setTimeout(timeUp, settle); }
        if (ok && ok !== 'near') { best = fix; end(); } else if (!best || fix.acc < best.acc) best = fix;
      }, function (code) { why = code; if (code === 'denied' || (code === 'off' && !best)) end(); }); // lost again for a moment: the next one may be better
      if (over && stop) stop();
    });
  }

  // enough(pos): is this location good enough to stop at? true, false or 'near'. Without it, any within 10 m is. other: see bestFix
  async function getPosition(enough, other) {
    enough = enough || function (p) { return p.acc <= 10; };
    var geo = plugin('Geolocation');
    if (native() && geo) {
      var perm;
      try {
        perm = await geo.checkPermissions();
        if (perm.location !== 'granted') perm = await geo.requestPermissions({ permissions: ['location'] });
      } catch (e) { throw locErr('off'); } // both only fail when the phone's location is switched off
      // Android 12+: "Approximate" only gives the coarse permission, too rough for the store circle
      if (perm.location !== 'granted') throw locErr(perm.coarseLocation === 'granted' ? 'precise' : 'denied');
      var pos = await bestFix(function (ok, bad) {
        // On a phone this hands back the watch's id itself, not a promise (unlike the other plugin calls)
        var id = geo.watchPosition({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0, interval: 1000, minimumUpdateInterval: 500 },
          function (p, err) { if (p) ok(p); else if (err) bad(/enable|turned off/i.test(err.message || '') ? 'off' : /denied|permission/i.test(err.message || '') ? 'denied' : 'timeout'); });
        return function () { geo.clearWatch({ id: id }).catch(function () { /* already stopped */ }); };
      }, enough, other);
      // Android marks locations made up by a fake-GPS app (older builds of the app cannot ask)
      await noFakes();
      return pos;
    }
    if (!navigator.geolocation) throw locErr('off');
    return bestFix(function (ok, bad) {
      var id = navigator.geolocation.watchPosition(ok, function (err) { bad(err.code === 1 ? 'denied' : err.code === 2 ? 'off' : 'timeout'); },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
      return function () { navigator.geolocation.clearWatch(id); };
    }, enough, other);
  }

  // Roughly where the phone is, to sort jobs by distance: Android's "Approximate" is enough and the GPS stays off
  async function roughPosition() {
    var geo = plugin('Geolocation'), how = { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 }, p;
    if (native() && geo) {
      var perm;
      try { perm = await geo.checkPermissions(); if (perm.coarseLocation !== 'granted') perm = await geo.requestPermissions({ permissions: ['coarseLocation'] }); } catch (e) { throw locErr('off'); }
      if (perm.coarseLocation !== 'granted') throw locErr('denied');
      try { p = await geo.getCurrentPosition(how); } catch (e) { throw locErr(/enable|turned off/i.test(e && e.message) ? 'off' : 'timeout'); }
    } else {
      if (!navigator.geolocation) throw locErr('off');
      p = await new Promise(function (ok, bad) { navigator.geolocation.getCurrentPosition(ok, function (e) { bad(locErr(e.code === 1 ? 'denied' : e.code === 2 ? 'off' : 'timeout')); }, how); });
    }
    return { lat: p.coords.latitude, lng: p.coords.longitude };
  }

  async function noFakes() {
    var check = plugin('LocationCheck'), fake = check ? await check.mocked().catch(function () { return null; }) : null;
    if (fake && fake.mocked) throw locErr('fake');
  }

  // ---------- the shop's own Wi-Fi ----------
  // Every router sends out an id of its own, which a phone nearby hears without being connected. Weaker than
  // this, the phone may be next door: raise it (towards -50) if people check in from outside, lower it for a big shop.
  var WIFI_MIN_DBM = -70, noWifi = false;
  // The routers close by, strongest first: [{ id, name, dbm }]; null when this phone cannot tell
  async function wifiNear() {
    var p = plugin('ShopWifi');
    if (!p) return null;
    // The plugin answers within 8 s. A phone that never does has heard nothing: no one waits for it
    var r = await Promise.race([p.scan(), new Promise(function (ok) { setTimeout(ok, 12000, {}); })]);
    noWifi = r.on === false;
    return (r.list || []).filter(function (x) { return x.dbm >= WIFI_MIN_DBM; }).sort(function (a, b) { return b.dbm - a.dbm; });
  }
  function hasWifi() { return !!plugin('ShopWifi'); }
  // At the last look the phone's Wi-Fi was off, so it could hear no router
  function wifiOff() { return noWifi; }
  // Next to the router of one of these stores? { store, id } or null
  async function shopWifi(stores) {
    var mine = stores.filter(function (s) { return s.wifi && s.wifi.length; });
    if (!mine.length || !hasWifi()) return null;
    await noFakes(); // a phone with a fake-GPS app on gets no other way in either
    var near = await wifiNear().catch(function () { return null; }) || [];
    for (var i = 0; i < near.length; i++) {
      var st = mine.filter(function (s) { return s.wifi.indexOf(near[i].id) >= 0; })[0];
      if (st) return { store: st, id: near[i].id };
    }
    return null;
  }

  // Nearest allowed store and whether we are inside its circle
  // The phone says how far off its location may be (acc): that much is allowed for, up to 50 m.
  // The security rules allow the same.
  var MAX_ACCURACY_M = 150, TOLERANCE_M = 50;
  function checkPremises(pos, stores) {
    var best = null;
    stores.forEach(function (s) {
      var dist = distanceM(pos.lat, pos.lng, s.lat, s.lng);
      if (!best || dist - s.radius < best.dist - best.store.radius) best = { store: s, dist: dist };
    });
    if (!best) return { ok: false, reason: 'No store is set up for you yet. Ask the owner to add the shop location.' };
    if (pos.acc > MAX_ACCURACY_M) {
      return { ok: false, store: best.store, dist: best.dist,
        reason: 'Your phone only knows where you are to within ' + fmtM(pos.acc) + '. Turn on Wi-Fi (you need not connect), step near a door or window and try again.' };
    }
    if (best.dist > best.store.radius + Math.min(pos.acc, TOLERANCE_M)) {
      return { ok: false, near: best.dist <= best.store.radius + MAX_ACCURACY_M, store: best.store, dist: best.dist,
        reason: 'Not in office premises. You are ' + fmtM(best.dist) + ' from ' + best.store.name + ' (must be within ' + fmtM(best.store.radius) + ').' };
    }
    return { ok: true, store: best.store, dist: best.dist };
  }
  function fmtM(m) { m = Math.round(m); return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m'; }

  // ---------- live photo ----------
  /*
   * Opens the front camera inside the app and returns a small JPEG data URL of what the
   * camera sees at that moment (no gallery picking). Attendance: 300x400, about 20-45 KB; the others 360x480.
   */
  // shop: a photo of the person with the shop behind them, kept as the camera sees it so that the board can be read
  // own: a profile photo; every other photo is a proof of attendance, with its date and time written on it
  function stampText() { return UIx.fmtDate(Biz.today()) + ' · ' + UIx.fmtTime(Date.now(), Biz.tz()); }
  function capturePhoto(title, shop, own) {
    return new Promise(function (resolve, reject) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { reject(new Error('This phone does not allow the camera here. Update Android System WebView and try again.')); return; }
      var stream = null, done = false, clock = null;
      function stopStream() { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
      function finish(err, data) {
        if (done) return; done = true; clearInterval(clock); stopStream(); UIx.closeModal();
        if (err) reject(err); else resolve(data);
      }
      UIx.openModal(title || 'Take a live photo',
        '<div class="cam"><video id="camVideo" playsinline autoplay muted></video><div class="cam-guide"></div>' + (own ? '' : '<div class="cam-time" id="camTime" translate="no">' + stampText() + '</div>') + '</div>' +
        '<div class="hint" id="camHint">' + (own ? 'Look at the camera, with your face in the middle.' : shop ? 'Show your face with the shop board or the inside of the shop behind you. The photo is taken now, it cannot be picked from the gallery.'
          : 'Look at the camera. The photo is taken now, it cannot be picked from the gallery.') + '</div>' +
        '<div class="btn-row"><button class="btn ghost" id="camCancel">Cancel</button><button class="btn" id="camSnap" disabled>' + UIx.icon('camera') + 'Capture</button></div>',
        function (m) {
          m._onClose = function () { finish(new Error('cancelled')); };
          if (!own) clock = setInterval(function () { var el = UIx.$('#camTime'); if (el) el.textContent = stampText(); }, 500);
          UIx.$('#camCancel').addEventListener('click', function () { finish(new Error('cancelled')); });
          var video = UIx.$('#camVideo');
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
            .then(function (s) {
              if (done) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
              stream = s; video.srcObject = s;
              var ready = function () { UIx.$('#camSnap').disabled = false; };
              if (video.readyState >= 2) ready(); else video.addEventListener('loadeddata', ready, { once: true });
            })
            .catch(function (e) {
              finish(new Error(/denied|notallowed|permission/i.test((e && (e.name + e.message)) || '')
                ? 'Camera permission is off. Allow the camera for this app in phone Settings, then try again.'
                : 'Could not open the camera (' + ((e && e.name) || 'error') + ').'));
            });
          UIx.$('#camSnap').addEventListener('click', function () {
            try {
              var vw = video.videoWidth || 640, vh = video.videoHeight || 480;
              var small = !shop && !own, W = small ? 300 : 360, H = small ? 400 : 480, target = W / H, srcRatio = vw / vh;
              var sw = srcRatio > target ? vh * target : vw, sh = srcRatio > target ? vh : vw / target;
              var canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
              var g = canvas.getContext('2d');
              if (!shop) { g.translate(W, 0); g.scale(-1, 1); } // mirror like the preview
              g.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
              if (!own) { // along the bottom, below the part Biz.loadFaces cuts out
                var k = W / 360; g.setTransform(k, 0, 0, k, 0, 0);
                g.fillStyle = 'rgba(0, 0, 0, .62)'; g.fillRect(0, 442, 360, 38);
                g.fillStyle = '#fff'; g.font = '700 19px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.fillText(stampText(), 180, 462, 344);
              }
              var data = canvas.toDataURL('image/jpeg', small ? 0.5 : 0.72);
              if (data.length < 2500) throw new Error('The photo came out empty. Try again with more light.');
              finish(null, data);
            } catch (e) { finish(e); }
          });
        }, { sticky: true });
    });
  }

  // ---------- sounds and vibration ----------
  var audioCtx = null, SOUND_KEY = 'staffkart.sound', quiet = 0;
  function soundOn() { return localStorage.getItem(SOUND_KEY) !== 'off'; }
  function setSound(on) { if (on) localStorage.removeItem(SOUND_KEY); else localStorage.setItem(SOUND_KEY, 'off'); }
  function audio() { var AC = window.AudioContext || window.webkitAudioContext; return audioCtx = audioCtx || (AC ? new AC() : null); }
  // An iPhone lets a page sound only after a tap: the app's first one opens it. Asleep between sounds, to spare the battery
  function openSound() { try { if (soundOn() && !audioCtx && audio()) audioCtx.suspend(); } catch (e) { /* no sound */ } }
  // Soft bell notes, one after the other. notes: [[pitch in Hz, starts after so many seconds], …]
  function tune(notes, loud) {
    if (!soundOn()) return;
    try {
      var asked = Date.now(), c = audio(); if (!c) return;
      c.resume().then(function () {
        if (Date.now() - asked > 1500) return; // the phone was not ready: too late to mean anything
        notes.forEach(function (n) {
          var o = c.createOscillator(), g = c.createGain(), at = c.currentTime + n[1];
          o.frequency.value = n[0];
          g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(loud, at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
          o.connect(g); g.connect(c.destination); o.start(at); o.stop(at + 0.55);
        });
        clearTimeout(quiet); quiet = setTimeout(function () { c.suspend(); }, notes[notes.length - 1][1] * 1000 + 900);
      }).catch(function () { /* no sound */ });
    } catch (e) { /* no sound */ }
  }
  function shake(pattern, ms) {
    var h = plugin('Haptics');
    try { if (h && native()) h.vibrate({ duration: ms }); else if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* ignore */ }
  }
  // Something good was saved: checked in or out, accepted, paid
  function joy() { shake(40, 40); tune([[659, 0], [784, 0.09], [1047, 0.18]], 0.16); }
  // The owner's new or cancelled leave
  function alertBuzz() { shake([300, 150, 300, 150, 500], 600); tune([[784, 0], [587, 0.22], [784, 0.7], [587, 0.92]], 0.25); }

  // ---------- push notifications (FCM via @capacitor-firebase/messaging) ----------
  var pushToken = null, tapHandler = null, foregroundHandler = null, pushIssue = null;
  // An iPhone build made with a free Apple ID has no push permission from Apple, so it never gets a
  // token (and may not even report an error): stop waiting after this long.
  var TOKEN_WAIT_MS = 20000;
  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('no push token after ' + ms + ' ms')); }, ms);
      p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }
  // why the last registerPush() returned no token: 'denied' (not allowed in phone Settings),
  // 'build' (this build cannot get notifications) or 'failed' (try again, e.g. no internet)
  function issueFrom(e) {
    var msg = String((e && (e.message || e.errorMessage)) || e || '');
    return /aps-environment|APNS|no push token after/i.test(msg) ? 'build' : 'failed';
  }
  async function registerPush(onTap, onForeground) {
    tapHandler = onTap; foregroundHandler = onForeground;
    var M = plugin('FirebaseMessaging');
    if (!native() || !M) return null;
    pushIssue = null;
    try {
      var perm = await M.checkPermissions();
      if (perm.receive !== 'granted') perm = await M.requestPermissions();
      if (perm.receive !== 'granted') { pushIssue = 'denied'; return null; }
      if (platform() === 'android') {
        await M.createChannel({ id: 'urgent', name: 'Urgent leave requests', description: 'Leave requests from staff', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#DC2626' }).catch(function () {});
        await M.createChannel({ id: 'updates', name: 'Leave updates', description: 'Approvals and other updates', importance: 4, visibility: 1, vibration: true }).catch(function () {});
      }
      if (!registerPush.wired) {
        registerPush.wired = true;
        M.addListener('notificationActionPerformed', function (ev) { if (tapHandler) tapHandler((ev && ev.notification && ev.notification.data) || {}); });
        M.addListener('notificationReceived', function (ev) { if (foregroundHandler) foregroundHandler((ev && ev.notification) || {}); });
        M.addListener('tokenReceived', function (ev) { if (ev && ev.token && ev.token !== pushToken) { pushToken = ev.token; Biz.saveDevice(pushToken, platform()).catch(function () {}); } });
      }
      var r = await withTimeout(M.getToken(), registerPush.waitMs || TOKEN_WAIT_MS);
      pushToken = (r && r.token) || null;
      if (!pushToken) { pushIssue = 'build'; return null; }
      // saved in the background: offline, the write waits for the internet and must not hold this up
      Promise.resolve().then(function () { return Biz.saveDevice(pushToken, platform()); })
        .catch(function (e) { console.warn('push device', e && e.message); });
      return pushToken;
    } catch (e) { pushIssue = issueFrom(e); console.warn('push setup', e && e.message); return null; }
  }
  async function unregisterPush() {
    if (pushToken) await Biz.removeDevice(pushToken);
    var M = plugin('FirebaseMessaging');
    if (M && native()) { try { await M.deleteToken(); } catch (e) { /* ignore */ } }
    pushToken = null;
  }


  // ---------- reminders: set on the phone itself, so they ring without internet and with the app closed ----------
  var REMIND_CHANNEL = 'reminders', reminding = Promise.resolve();
  function reminderPlugin() { return native() ? plugin('LocalNotifications') : null; }
  // { can: this phone app has reminders, ok: notifications are allowed, exact: they may ring to the minute }
  async function reminderState(ask) {
    var L = reminderPlugin(); if (!L) return { can: false, ok: false, exact: false };
    var p = await L.checkPermissions();
    if (ask && p.display !== 'granted') p = await L.requestPermissions();
    var exact = platform() !== 'android' || (await L.checkExactNotificationSetting()).exact_alarm === 'granted';
    return { can: true, ok: p.display === 'granted', exact: exact };
  }
  function allowExact() { return reminderPlugin().changeExactNotificationSetting(); }
  // list: [{ id, title, body, at (ms) }] is all that should be waiting on this phone; one after the other
  function setReminders(list) {
    var L = reminderPlugin(); if (!L) return Promise.resolve();
    reminding = reminding.then(async function () {
      var st = await reminderState(), old = ((await L.getPending()).notifications || []).filter(function (n) { return n.id % 10 < 5 || !list.length; }); // Android also lists what notify() showed
      var next = st.ok ? list.map(function (r) {
        return { id: r.id, title: r.title, body: r.body, schedule: { at: new Date(r.at), allowWhileIdle: true }, channelId: REMIND_CHANNEL, sound: 'bell.wav',
          smallIcon: 'ic_stat_notify', iconColor: '#2F55E4', isExactNotification: st.exact, extra: { key: [r.at, st.exact, r.title, r.body].join('|') } };
      }) : [];
      var keys = function (l) { return l.map(function (n) { return n.id + '|' + ((n.extra || {}).key || ''); }).sort().join('\n'); };
      if (keys(old) === keys(next)) return;
      if (old.length) await L.cancel({ notifications: old.map(function (n) { return { id: n.id }; }) });
      // answered: they have the app open. What notify() showed stays, except after signing out
      if (!next.length) await L.removeAllDeliveredNotifications();
      else {
        var shown = ((await L.getDeliveredNotifications()).notifications || []).map(function (n) { return n.id; }).filter(function (id) { return id % 10 < 5; });
        if (shown.length) await L.removeDeliveredNotificationsById({ ids: shown });
      }
      if (!next.length) return;
      if (platform() === 'android') await L.createChannel({ id: REMIND_CHANNEL, name: 'Check-in and check-out reminders', importance: 4, visibility: 1, sound: 'bell.wav', vibration: true });
      await L.schedule({ notifications: next });
    }).catch(function (e) { console.warn('reminders', e && e.message); });
    return reminding;
  }
  // Shown on the phone right now. id: ends in 5 to 9 (reminders end in 1 to 4)
  function notify(n) {
    var L = reminderPlugin(); if (!L) return Promise.resolve();
    reminding = reminding.then(async function () {
      if (!(await reminderState()).ok) return;
      if (platform() === 'android') await L.createChannel({ id: 'notices', name: 'Messages about your attendance', importance: 4, visibility: 1, vibration: true });
      await L.schedule({ notifications: [{ id: n.id, title: n.title, body: n.body, largeBody: n.body, channelId: 'notices', smallIcon: 'ic_stat_notify', iconColor: '#2F55E4' }] });
    }).catch(function (e) { console.warn('notice', e && e.message); });
    return reminding;
  }
  function onReminderTap(fn) { var L = reminderPlugin(); if (L) L.addListener('localNotificationActionPerformed', function () { fn(); }); }

  // ---------- required update ----------
  // When Google Play has a newer version, nobody may keep using the old one: a full screen that only
  // "Update now" leaves. Play's own update screen opens once per launch (asking again on every return
  // would loop, since closing Play's screen is itself a return). Offline, or not installed from Play
  // (test builds, iPhone), there is nothing to check and the app opens as usual.
  var askedPlay = false;
  function updateWall(show, AU) {
    var w = document.getElementById('updateWall');
    if (!show) { if (w) w.remove(); return; }
    if (w) return;
    w = document.createElement('div');
    w.id = 'updateWall'; w.className = 'update-wall'; w.setAttribute('role', 'dialog');
    w.innerHTML = '<div class="modal"><h3>Update StaffKart</h3>'
      + '<p>A new version is ready. Update to keep using StaffKart.</p>'
      + '<button class="btn" id="updateNow" style="width:100%">Update now</button></div>';
    document.body.appendChild(w);
    w.querySelector('#updateNow').addEventListener('click', function () {
      AU.openAppStore().catch(function () {});
    });
  }
  function checkUpdate() {
    var AU = plugin('AppUpdate');
    if (!AU || !native() || platform() !== 'android') return Promise.resolve(false);
    return AU.getAppUpdateInfo().then(function (i) {
      var due = i.updateAvailability === 2 || i.updateAvailability === 3; // available, or started and not finished
      updateWall(due, AU);
      if (due && !askedPlay && i.immediateUpdateAllowed) {
        askedPlay = true;
        AU.performImmediateUpdate().catch(function () {});
      }
      return due;
    }).catch(function () { return false; });
  }

  // Checking in needs the phone app: a browser's location is easy to make up. (The tests run the phone's screens in a browser)
  function canPunch() { return native() || (!!window.__EMULATOR__ && !window.__TEST_WEB__); }

  // No screenshots and no preview among recent apps while someone's pay shows. Android app only: a browser has no such thing
  var guarded = false;
  function secure(on) {
    var p = plugin('ScreenGuard'); on = !!on;
    if (!p || on === guarded) return;
    guarded = on; p.set({ on: on }).catch(function () { guarded = !on; });
  }
  return { secure: secure,
    canPunch: canPunch, native: native, platform: platform, distanceM: distanceM, getPosition: getPosition, roughPosition: roughPosition, shopWifi: shopWifi, wifiNear: wifiNear, hasWifi: hasWifi, wifiOff: wifiOff, checkPremises: checkPremises,
    fmtM: fmtM, MAX_ACCURACY_M: MAX_ACCURACY_M, capturePhoto: capturePhoto, alertBuzz: alertBuzz, joy: joy, openSound: openSound, soundOn: soundOn, setSound: setSound,
    reminderState: reminderState, allowExact: allowExact, setReminders: setReminders, notify: notify, onReminderTap: onReminderTap,
    registerPush: registerPush, unregisterPush: unregisterPush, checkUpdate: checkUpdate, pushIssue: function () { return pushIssue; }
  };
})();
