/*
 * sync.js — optional Google Sheets sync via a Google Apps Script "web app".
 *
 * Why Apps Script (not the Sheets API): for a single user it needs NO OAuth client,
 * NO API keys, NO Google Cloud project. You paste a script into your Sheet, deploy it as a
 * web app, and the app POSTs the whole database to that URL. The script stores the raw JSON
 * AND renders a human-readable "Register" tab you can read like your old Excel.
 *
 * Requests use Content-Type text/plain to stay a "simple" CORS request (no preflight),
 * which Apps Script web apps handle correctly.
 */
window.Sync = (function () {
  'use strict';
  var pushTimer = null;
  var pulling = false;

  // Kept per account: on a shared phone the next owner's book must never go to this owner's sheet
  function key() { return 'staffkart.sync.' + Firebase.uid(); }
  function config() { try { return JSON.parse(localStorage.getItem(key())) || {}; } catch (e) { return {}; } }
  function setConfig(c) { localStorage.setItem(key(), JSON.stringify(c || {})); }
  function isConfigured() { var c = config(); return !!(c.url && c.secret); }
  function lastSynced() { return config().lastSynced || null; }

  async function call(action, data) {
    var c = config();
    if (!c.url || !c.secret) throw new Error('Sheets sync is not set up yet');
    var res;
    try {
      res = await fetch(c.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ secret: c.secret, action: action, data: data })
      });
    } catch (e) {
      throw new Error('Could not reach the Web App URL. Check the URL is correct and deployed for "Anyone".');
    }
    var text = await res.text();
    var out;
    try { out = JSON.parse(text); }
    catch (e) { throw new Error('Unexpected response — check the Web App URL & that it is deployed for "Anyone".'); }
    if (!out.ok) throw new Error(out.error === 'bad secret' ? 'Secret does not match the script' : (out.error || 'Sync failed'));
    if (!c.verified) { c.verified = true; setConfig(c); } // mark connection good after first OK round-trip
    return out;
  }

  async function ping() { return call('ping', null); }

  async function push() {
    var out = await call('save', Store.db());
    var c = config(); c.lastSynced = new Date().toISOString(); setConfig(c);
    return out;
  }

  async function pull() {
    var out = await call('load', null);
    if (out.data && Array.isArray(out.data.employees)) {
      pulling = true;
      try { Store.importJSON(JSON.stringify(out.data)); }
      finally { pulling = false; }
      var c = config(); c.lastSynced = new Date().toISOString(); setConfig(c);
      return true;
    }
    return false; // nothing stored in the sheet yet
  }

  // Debounced auto-push, called by Store.save() after local writes.
  function scheduleAutoPush() {
    if (pulling) return;
    var c = config();
    if (!c.url || !c.secret || c.auto === false) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      push().then(function () {
        if (window.App && App.onSynced) App.onSynced();
      }).catch(function (e) { console.warn('auto-sync failed', e.message); });
    }, 2500);
  }

  return {
    config: config, setConfig: setConfig, isConfigured: isConfigured, lastSynced: lastSynced,
    ping: ping, push: push, pull: pull, scheduleAutoPush: scheduleAutoPush
  };
})();
