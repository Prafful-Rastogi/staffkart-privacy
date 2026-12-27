/*
 * firebase-config.js — which Firebase project and services the app talks to.
 * These identifiers are public by design (they ship inside every copy of the app);
 * the security rules in firestore.rules are what protect the data.
 */
window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAyEeVSOkFz0Z_0u2wSpE5GLCE0yKXNFA8',
  authDomain: 'salary-calculator-d06d7.firebaseapp.com',
  projectId: 'salary-calculator-d06d7',
  storageBucket: 'salary-calculator-d06d7.firebasestorage.app',
  messagingSenderId: '447400465905',
  appId: '1:447400465905:android:92371c9b6e3a23a23fa050'
};

window.APP_CONFIG = {
  // Google sign-in on the phone: the project's "Web client" OAuth ID (Firebase console →
  // Authentication → Sign-in method → Google → Web SDK configuration). Used to build the native
  // Firebase config files (scripts/native-config.mjs).
  googleWebClientId: '447400465905-dgqkqtdobmq36rlr1ttetq783832qpdu.apps.googleusercontent.com',
  // The service in server/ (SETUP.md), without a / at the end: the admin's email code, and payments on the website. Empty = the admin panel stays shut
  adminCodeUrl: 'https://staffkart-admin-code-production.up.railway.app',
  // With Razorpay's live keys in the service (server/) every owner can pay on the website; with its test keys only the testers
  // named there. Set this to true on the same day as the live keys: from then on a free trial that is over stops the shop.
  payOpen: false,
  // Shown in Settings
  appVersion: '2.3.0',
  // Who runs StaffKart and handles complaints (DPDP Rules 2025 rule 9; IT Rules 2011 rule 5(9)).
  // The same details are in the documents in legal/ and on the website.
  legal: {
    operator: 'Prafful Rastogi',
    operatorHi: 'प्रफुल्ल रस्तोगी',
    officer: 'Prafful Rastogi',
    email: 'gadgetzila02@gmail.com',
    phone: '+91 63969 52224',
    address: 'Thakurpur Road, near SBI ATM, Joshi Gali, Dehradun, Uttarakhand 248007, India',
    website: 'https://staffkart.in/',
    // Version of the Terms and Privacy Notice that owners accept and staff acknowledge
    version: '2026-12-24'
  }
};
