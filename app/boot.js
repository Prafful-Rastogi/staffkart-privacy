/*
 * boot.js — start-up: sign-in state, live updates, the Android back button.
 */
(function () {
  'use strict';

  // From "Apply" on the website: ?job=… is kept until they have signed in (App.openLink)
  var job = new URLSearchParams(location.search).get('job');
  if (job != null) { Jobs.linkTo(job); history.replaceState(null, '', location.pathname); }

  // Live data changed: redraw screens that only show it; urgent pop-up for new leave requests
  Biz.onChange(function (what) {
    App.onData(what);
    Staff.watchDecisions(what);
  });

  // Signed out somewhere else (account deleted, password changed on another phone…)
  Firebase.onAuth(function (u) {
    if (!u && ['login', 'ask', 'boot'].indexOf(App.state.route) < 0) { Biz.clear(); Device.setReminders([]); App.go('login'); }
  });

  var Cap = window.Capacitor;
  var CapApp = Cap && Cap.Plugins && Cap.Plugins.App;
  if (CapApp && Cap.isNativePlatform && Cap.isNativePlatform()) {
    // Android back button: close a pop-up, else go back one step; on the first screen a second press
    // within 2 seconds puts the app away (App.hardwareBack)
    CapApp.addListener('backButton', function () {
      if (document.getElementById('updateWall')) { CapApp.minimizeApp().catch(function () {}); return; }
      App.hardwareBack(function () { CapApp.minimizeApp().catch(function () { CapApp.exitApp(); }); });
    });
    // iPhone: a swipe from the left edge goes back one step, as in other iPhone apps
    if (Cap.getPlatform && Cap.getPlatform() === 'ios') App.watchEdgeSwipe();
    // Back from the background: refresh time-based labels ("not checked in", deadlines…), and back up
    // changes that never reached the cloud
    CapApp.addListener('resume', function () {
      Device.checkUpdate();
      if (Firebase.isSignedIn() && !document.querySelector('.modal-back')) App.onData('day');
      Firebase.catchUp();
    });
    // Going to the background, where the phone may close the app: save and back up now
    CapApp.addListener('pause', function () { Store.flush(); Firebase.flushBackup(); });
  }
  // The same in a browser, and a second chance on the phone
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { Store.flush(); Firebase.flushBackup(); }
    else Firebase.catchUp();
  });
  // Back online: back up what was changed offline
  window.addEventListener('online', function () { Firebase.catchUp(); });

  Device.checkUpdate();
  // Tapped a reminder: to the check-in and check-out screen, unless they are in the middle of something
  Device.onReminderTap(function () {
    if (Biz.ctx().role === 'staff' && App.state.route !== 'staffHome' && !document.querySelector('.modal-back')) App.go('staffHome');
  });

  Firebase.ready().then(function (user) {
    if (!user) { Device.setReminders([]); App.go('login'); return; }
    return App.afterSignIn();
  }).catch(function (e) {
    console.error('boot', e);
    App.go('login');
  });
})();
