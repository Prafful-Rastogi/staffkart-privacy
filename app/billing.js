/*
 * billing.js — paid plans, bought through Google Play / the App Store using RevenueCat
 * (@revenuecat/purchases-capacitor). window.Billing
 *
 * What is on sale, its price and the sale text come from the stores and RevenueCat's current offering, so they
 * change there without an app update. Each package is named plan_something (plus_monthly, plus_lifetime):
 * the first word is the plan (Rules.PLANS). The sale text is the offering's metadata: note_en, note_hi.
 *
 * The purchase belongs to the business (RevenueCat app user id = the owner's uid = the
 * business id). After a purchase or restore the server reads the plan from RevenueCat
 * (refreshPlan) and updates businesses/{uid}.plan, so the plan can never be set
 * from the phone alone. RevenueCat's webhook keeps renewals and expiries in step.
 */
window.Billing = (function () {
  'use strict';
  var configuredFor = null;
  var PERIODS = { P1M: 'a month', P1Y: 'a year' };

  function platform() { return (window.Capacitor && Capacitor.getPlatform && Capacitor.getPlatform()) || 'web'; }
  function apiKey() {
    var c = window.APP_CONFIG || {};
    return platform() === 'ios' ? c.revenuecatIosKey : platform() === 'android' ? c.revenuecatAndroidKey : '';
  }
  // Only in the app installed from Google Play / the App Store, once its RevenueCat key is set
  function available() { return !!(Firebase.plugin('Purchases') && Firebase.native() && apiKey()); }

  async function ensureConfigured() {
    var uid = Firebase.uid();
    if (!uid) throw new Error('Please sign in first.');
    var P = Firebase.plugin('Purchases');
    if (configuredFor === uid) return P;
    if (configuredFor) await P.logIn({ appUserID: uid });
    else await P.configure({ apiKey: apiKey(), appUserID: uid });
    configuredFor = uid;
    return P;
  }

  // Ask the server to read the plan from RevenueCat
  async function syncServer() {
    try { return await Firebase.call('refreshPlan', {}); } catch (e) { console.warn('refreshPlan', e && e.message); return null; }
  }

  // What is on sale: { note, renewing, list: [{ tier, price, per, once, productId, pkg }] }.
  // renewing = a monthly or yearly plan of this account will charge again.
  async function offers() {
    var P = await ensureConfigured();
    var cur = (await P.getOfferings()).current || {};
    var subs = (await P.getCustomerInfo()).customerInfo.subscriptionsByProductIdentifier || {};
    return {
      note: (cur.metadata || {})['note_' + I18N.current()] || '',
      renewing: Object.keys(subs).some(function (k) { return subs[k].isActive && subs[k].willRenew; }),
      list: (cur.availablePackages || []).map(function (p) {
        var per = p.product.subscriptionPeriod;
        return { pkg: p, tier: p.identifier.split('_')[0], once: !per, productId: p.product.identifier.split(':')[0],
          price: p.product.priceString, per: per ? PERIODS[per] : 'once, for life' };
      }).filter(function (o) { return o.per && Rules.planRank(o.tier); }) // never a price without its period
    };
  }

  // Returns { ok, message }
  async function buy(offer) {
    try {
      var P = await ensureConfigured();
      var opts = { aPackage: offer.pkg }, later = false;
      // One subscription takes the place of another, so nobody pays for two: a bigger plan at once, for the
      // difference in price; a smaller one when the time already paid for ends. The App Store does this itself.
      var now = (await P.getCustomerInfo()).customerInfo.activeSubscriptions || [];
      if (platform() === 'android' && !offer.once && now.length) {
        later = Rules.planRank(offer.tier) <= Rules.planRank(Biz.planTier());
        opts.storeProductChangeInfo = { oldProductIdentifier: now[0].split(':')[0], replacementMode: later ? 'DEFERRED' : 'CHARGE_PRORATED_PRICE' };
      }
      await P.purchasePackage(opts);
      await syncServer();
      return { ok: true, message: later ? 'Your new plan starts when the one you have now ends.' : 'Thank you! Your new plan is on.' };
    } catch (e) {
      var code = String((e && e.code) || ''); // RevenueCat's PURCHASES_ERROR_CODE
      if (code === '1') return { ok: false, message: '' }; // closed the store's payment sheet
      if (code === '20') return { ok: false, message: 'Payment is pending. Your plan starts as soon as it goes through.' };
      return { ok: false, message: 'Purchase failed: ' + ((e && e.message) || 'please try again.') };
    }
  }

  async function restore() {
    await (await ensureConfigured()).restorePurchases();
    var r = await syncServer();
    return !r ? 'Could not check your plan. Please try again.' : r.tier === 'free' ? 'No plan found for this Google Play or App Store account.' : 'Your plan is back.';
  }

  return { available: available, offers: offers, buy: buy, restore: restore };
})();
