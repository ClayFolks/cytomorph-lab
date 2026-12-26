/*!
 * ClayFolks Pro Gate for CytoMorph Lab (CML) - license verifier + Unlock Pro modal + status badge.
 * Combines license-core.js and pro-gate-template.js. Zero dependencies, works offline.
 * Classic script: defines window.ClayFolksLicense and window.ClayFolksPro.
 * Keys are verified offline by checksum; no key list ships with this file.
 */
// Made by Farbod Yekta.
/*!
 * ClayFolks Pro license core - offline key validation (zero dependencies).
 * Works identically in browser JS, Node.js and React Native (pure ES5-safe JS, no crypto APIs).
 * Key format: CF-<CODE>-<XXXX>-<XXXX>-<CCCC>
 *   CODE  = 3-letter product code (SSL, SCR, NGM, RMD, WRA, DLB, RPA, BSA, DDR, LRL, SSM, OSB) or ALL
 *   XXXX  = random chars from ABCDEFGHJKLMNPQRSTUVWXYZ23456789 (no I, O, 0, 1)
 *   CCCC  = checksum of "CF-<CODE>-<XXXX>-<XXXX>" + "|" + product salt, via 32-bit FNV-1a + murmur3 fmix32 finalizer
 * NOTE: client-side checks deter casual sharing only; the salts ship inside the app bundle.
 */
// Made by Farbod Yekta.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.ClayFolksLicense = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  var PRODUCTS = {
    SSL: { slug: 'subscription-slayer', name: 'Subscription Slayer', salt: 'cf-ssl-7Kq2' },
    SCR: { slug: 'scam-radar', name: 'Scam Radar', salt: 'cf-scr-4Xm9' },
    NGM: { slug: 'negotiation-gym', name: 'Negotiation Gym', salt: 'cf-ngm-8Rt3' },
    RMD: { slug: 'rumi-daily', name: 'Rumi Daily', salt: 'cf-rmd-2Wp6' },
    WRA: { slug: 'word-roots-atlas', name: 'Word Roots Atlas', salt: 'cf-wra-5Zn1' },
    DLB: { slug: 'daylight-budget', name: 'Daylight Budget', salt: 'cf-dlb-9Hs4' },
    RPA: { slug: 'real-pay-atlas', name: 'Real Pay Atlas', salt: 'cf-rpa-3Vd8' },
    BSA: { slug: 'bias-arena', name: 'Bias Arena', salt: 'cf-bsa-6Jf2' },
    DDR: { slug: 'door-to-door-race', name: 'Door-to-Door Race', salt: 'cf-ddr-1Lc7' },
    LRL: { slug: 'lease-red-flag-lab', name: 'Lease Red-Flag Lab', salt: 'cf-lrl-4Bq5' },
    SSM: { slug: 'soundscape-mixer', name: 'Soundscape Mixer', salt: 'cf-ssm-8Ny3' },
    OSB: { slug: 'orbit-sandbox', name: 'Orbit Sandbox', salt: 'cf-osb-2Gk6' },
    PFS: { slug: 'promptforge-studio', name: 'PromptForge Studio', salt: 'cf-pfs-5Hw8' },
    CML: { slug: 'cytomorph-lab', name: 'CytoMorph Lab', salt: 'cf-cml-7Qr2' },
    ALL: { slug: 'all-access-pass', name: 'ClayFolks All-Access Pass', salt: 'cf-all-9Tz4' }
  };

  var APP_CODES = ['SSL', 'SCR', 'NGM', 'RMD', 'WRA', 'DLB', 'RPA', 'BSA', 'DDR', 'LRL', 'SSM', 'OSB', 'PFS', 'CML'];

  function fnv1a32(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      // second byte for any non-ASCII (keys are ASCII, this just keeps it defined)
      var hi = str.charCodeAt(i) >>> 8;
      if (hi) { h ^= hi; h = Math.imul(h, 0x01000193) >>> 0; }
    }
    return h >>> 0;
  }

  function fmix32(h) {
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
  }

  function checksum(payload, salt) {
    var h = fmix32(fnv1a32(payload + '|' + salt));
    var out = '';
    for (var i = 0; i < 4; i++) {
      out += ALPHABET.charAt(h & 31);
      h = h >>> 5;
    }
    return out;
  }

  /** Normalize user input: uppercase, strip spaces, unify dash variants, add dashes if missing. */
  function normalize(input) {
    if (input == null) return '';
    var s = String(input).toUpperCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, '');
    if (s.indexOf('-') === -1 && s.length === 17) {
      s = s.slice(0, 2) + '-' + s.slice(2, 5) + '-' + s.slice(5, 9) + '-' + s.slice(9, 13) + '-' + s.slice(13);
    }
    return s;
  }

  var KEY_RE = /^CF-([A-Z]{3})-([A-Z2-9]{4})-([A-Z2-9]{4})-([A-Z2-9]{4})$/;

  /**
   * Parse + verify a key's structure and checksum (regardless of which app it belongs to).
   * Returns { ok, key, code, reason }.
   */
  function inspect(input) {
    var key = normalize(input);
    var m = KEY_RE.exec(key);
    if (!m) return { ok: false, key: key, code: null, reason: 'malformed' };
    var code = m[1];
    if (!PRODUCTS[code]) return { ok: false, key: key, code: code, reason: 'unknown-code' };
    var body = key.slice(0, -5);
    var parts = m[2] + m[3] + m[4];
    for (var i = 0; i < parts.length; i++) {
      if (ALPHABET.indexOf(parts.charAt(i)) === -1) return { ok: false, key: key, code: code, reason: 'malformed' };
    }
    if (checksum(body, PRODUCTS[code].salt) !== m[4]) return { ok: false, key: key, code: code, reason: 'bad-checksum' };
    return { ok: true, key: key, code: code, reason: 'valid' };
  }

  function codeForSlug(slug) {
    for (var c in PRODUCTS) { if (PRODUCTS[c].slug === slug) return c; }
    return null;
  }

  /**
   * Validate a key for one app. app may be a code ('SSM') or slug ('soundscape-mixer').
   * Accepts that app's own code or ALL.
   * Returns { ok, key, code, scope: 'app'|'all'|null, reason }.
   */
  function validate(input, app) {
    var appCode = String(app || '').toUpperCase();
    if (!PRODUCTS[appCode]) appCode = codeForSlug(String(app || ''));
    var r = inspect(input);
    if (!r.ok) return { ok: false, key: r.key, code: r.code, scope: null, reason: r.reason };
    if (r.code === 'ALL') return { ok: true, key: r.key, code: 'ALL', scope: 'all', reason: 'valid-all' };
    if (appCode && r.code === appCode) return { ok: true, key: r.key, code: r.code, scope: 'app', reason: 'valid-app' };
    return { ok: false, key: r.key, code: r.code, scope: null, reason: 'wrong-app' };
  }

  /** Build a key from a code and 8 body chars (used by the local generator and tests). */
  function buildKey(code, body8) {
    code = String(code).toUpperCase();
    if (!PRODUCTS[code]) throw new Error('Unknown code ' + code);
    body8 = String(body8).toUpperCase();
    if (body8.length !== 8) throw new Error('Body must be 8 chars');
    for (var i = 0; i < 8; i++) if (ALPHABET.indexOf(body8.charAt(i)) === -1) throw new Error('Bad char in body');
    var payload = 'CF-' + code + '-' + body8.slice(0, 4) + '-' + body8.slice(4);
    return payload + '-' + checksum(payload, PRODUCTS[code].salt);
  }

  return {
    ALPHABET: ALPHABET,
    PRODUCTS: PRODUCTS,
    APP_CODES: APP_CODES,
    fnv1a32: fnv1a32,
    checksum: checksum,
    normalize: normalize,
    inspect: inspect,
    validate: validate,
    buildKey: buildKey,
    codeForSlug: codeForSlug
  };
});

/*!
 * ClayFolks Pro Gate - reusable template for the 12 ClayFolks web apps (and a Node/React Native-safe core).
 *
 * Usage (browser, plain JS or bundled):
 *   <script src="license-core.js"><\/script>   <!-- defines window.ClayFolksLicense -->
 *   <script src="pro-gate.js"><\/script>       <!-- defines window.ClayFolksPro -->
 *   <script>
 *     var pro = ClayFolksPro.init({
 *       app: 'soundscape-mixer',              // slug or 3-letter code
 *       buyAppUrl: 'https://payhip.com/b/y7GnI',   // $4.99 CytoMorph Lab Pro license
 *       buyAllUrl: 'https://payhip.com/b/YYYY',   // $29.99 All-Access Pass
 *       mount: '#pro-slot',                   // optional element for the status badge + Unlock Pro button
 *       freeLabel: 'Free Tier · ~25% features',
 *       onChange: function (state) { applyGating(!state.unlocked); }
 *     });
 *     if (!pro.isUnlocked()) { ...lock pro features... }
 *     pro.requirePro('Export mix');           // returns true if unlocked, otherwise opens the modal
 *   <\/script>
 *
 * Storage (localStorage, shared by every app on https://clayfolks.github.io because they share one origin):
 *   clayfolks_pro_<slug>  -> the app's own key (or an ALL key entered in that app)
 *   clayfolks_pro_all     -> an ALL key; when present and valid, every ClayFolks app unlocks automatically.
 * React Native: pass { storage: asyncStorageAdapter } with getItem/setItem/removeItem; the license core itself has no DOM needs.
 */
// Made by Farbod Yekta.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory((typeof module === 'object' && module.exports && typeof module.exports.validate === 'function') ? module.exports : root.ClayFolksLicense); }
  else { root.ClayFolksPro = factory(root.ClayFolksLicense); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (License) {
  'use strict';
  if (!License) throw new Error('ClayFolksPro needs license-core.js (ClayFolksLicense)');

  var ALL_KEY = 'clayfolks_pro_all';

  function memoryStorage() {
    var m = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; }
    };
  }

  function safeStorage(custom) {
    if (custom) return custom;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem('__cf_probe', '1');
        localStorage.removeItem('__cf_probe');
        return localStorage;
      }
    } catch (e) { /* private mode / blocked storage */ }
    return memoryStorage();
  }

  function resolveApp(app) {
    var code = String(app || '').toUpperCase();
    if (!License.PRODUCTS[code] || code === 'ALL') code = License.codeForSlug(String(app || ''));
    if (!code || code === 'ALL') throw new Error('Unknown ClayFolks app: ' + app);
    return { code: code, slug: License.PRODUCTS[code].slug, name: License.PRODUCTS[code].name };
  }

  /** Headless controller: validation + persistence, no UI. Works in Node tests and React Native. */
  function createController(opts) {
    opts = opts || {};
    var app = resolveApp(opts.app);
    var store = safeStorage(opts.storage);
    var appKey = 'clayfolks_pro_' + app.slug;
    var listeners = [];

    function readValid(k, expectScope) {
      var v = store.getItem(k);
      if (!v) return null;
      var r = License.validate(v, app.code);
      if (!r.ok) return null;
      if (expectScope && r.scope !== expectScope) return null;
      return r;
    }

    function state() {
      var all = readValid(ALL_KEY, 'all');
      var own = readValid(appKey, null);
      var unlocked = !!(all || own);
      return {
        app: app.slug, code: app.code, unlocked: unlocked,
        via: all ? 'all' : (own ? own.scope : null),
        key: all ? all.key : (own ? own.key : null)
      };
    }

    function emit() { var s = state(); listeners.forEach(function (fn) { try { fn(s); } catch (e) {} }); return s; }

    function activate(input) {
      var r = License.validate(input, app.code);
      if (!r.ok) {
        var msg = {
          'malformed': 'That key does not look right. Keys look like CF-' + app.code + '-XXXX-XXXX-XXXX.',
          'unknown-code': 'That key does not belong to a ClayFolks app.',
          'bad-checksum': 'That key is not valid. Check for typos and try again.',
          'wrong-app': 'That key is for ' + (License.PRODUCTS[r.code] ? License.PRODUCTS[r.code].name : 'another app') + ', not ' + app.name + '. An All-Access Pass key unlocks every app.'
        }[r.reason] || 'That key is not valid.';
        return { ok: false, reason: r.reason, message: msg, state: state() };
      }
      store.setItem(appKey, r.key);
      if (r.scope === 'all') store.setItem(ALL_KEY, r.key);
      return { ok: true, reason: r.reason, scope: r.scope, message: r.scope === 'all' ? 'All-Access Pass accepted. All ClayFolks apps are unlocked in this browser.' : 'Pro unlocked for ' + app.name + '.', state: emit() };
    }

    /** Lock again (testing / "remove license"). Clears this app's key and the All-Access key. */
    function lock() {
      store.removeItem(appKey);
      store.removeItem(ALL_KEY);
      return emit();
    }

    return {
      app: app, storageKeys: { app: appKey, all: ALL_KEY },
      state: state,
      isUnlocked: function () { return state().unlocked; },
      activate: activate,
      lock: lock,
      onChange: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }
    };
  }

  /* ------------------------------- UI ------------------------------- */

  var CSS = [
    '.cfp-badge{display:inline-flex;align-items:center;gap:.4em;font:600 12px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:.45em .75em;border-radius:999px;border:1px solid rgba(148,163,184,.35);background:rgba(148,163,184,.12);color:inherit;cursor:pointer}',
    '.cfp-badge[data-pro="1"]{border-color:rgba(52,211,153,.55);background:rgba(16,185,129,.15)}',
    '.cfp-dot{width:.55em;height:.55em;border-radius:50%;background:#f59e0b;display:inline-block}',
    '.cfp-badge[data-pro="1"] .cfp-dot{background:#10b981}',
    '.cfp-btn{font:600 13px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:.6em 1em;border-radius:10px;border:1px solid transparent;cursor:pointer}',
    '.cfp-btn-primary{background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff}',
    '.cfp-btn-ghost{background:transparent;border-color:rgba(148,163,184,.4);color:inherit}',
    '.cfp-overlay{position:fixed;inset:0;background:rgba(2,6,23,.66);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;z-index:2147483000}',
    '.cfp-overlay[hidden]{display:none}',
    '.cfp-modal{width:100%;max-width:440px;background:#0f172a;color:#e2e8f0;border:1px solid rgba(148,163,184,.25);border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.5);padding:22px;font:400 14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;position:relative}',
    '.cfp-modal h2{margin:0 0 4px;font-size:20px;color:#f8fafc}',
    '.cfp-modal p{margin:.35em 0}',
    '.cfp-brand{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#a5b4fc;font-weight:700}',
    '.cfp-close{position:absolute;top:10px;right:12px;background:transparent;border:0;color:#cbd5e1;font-size:22px;cursor:pointer;line-height:1}',
    '.cfp-plans{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin:14px 0}',
    '.cfp-plan{display:block;text-decoration:none;border:1px solid rgba(148,163,184,.3);border-radius:12px;padding:12px;color:#e2e8f0;background:rgba(30,41,59,.7)}',
    '.cfp-plan strong{display:block;font-size:18px;color:#fff}',
    '.cfp-plan span{font-size:12px;color:#cbd5e1}',
    '.cfp-plan.cfp-best{border-color:#a78bfa}',
    '.cfp-modal label{display:block;font-weight:600;margin:10px 0 6px}',
    '.cfp-modal input{width:100%;box-sizing:border-box;font:600 15px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;padding:.7em .8em;border-radius:10px;border:1px solid rgba(148,163,184,.4);background:#020617;color:#f8fafc}',
    '.cfp-row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}',
    '.cfp-msg{min-height:1.4em;font-size:13px;margin-top:8px}',
    '.cfp-msg[data-kind="err"]{color:#fca5a5}.cfp-msg[data-kind="ok"]{color:#6ee7b7}',
    '.cfp-status{font-size:13px;color:#cbd5e1;margin-top:6px}',
    '@media (max-width:420px){.cfp-plans{grid-template-columns:1fr}}',
    '@media (prefers-reduced-motion:no-preference){.cfp-modal{animation:cfp-in .16s ease-out}}',
    '@keyframes cfp-in{from{transform:translateY(8px);opacity:0}to{transform:none;opacity:1}}'
  ].join('\n');

  function injectCss(doc) {
    if (doc.getElementById('cfp-style')) return;
    var st = doc.createElement('style');
    st.id = 'cfp-style';
    st.textContent = CSS;
    doc.head.appendChild(st);
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /** Full browser widget: badge + Unlock Pro button + accessible modal. */
  function init(opts) {
    opts = opts || {};
    var ctl = createController(opts);
    if (typeof document === 'undefined') return ctl;
    var doc = document;
    injectCss(doc);
    var freeLabel = opts.freeLabel || 'Free Tier · ~25% features';
    var buyApp = opts.buyAppUrl || '';
    var buyAll = opts.buyAllUrl || '';
    var buyBundle = opts.buyBundleUrl || 'https://payhip.com/b/SZ2GI';
    var lastFocus = null;

    var badge = doc.createElement('button');
    badge.type = 'button';
    badge.className = 'cfp-badge';
    badge.setAttribute('aria-haspopup', 'dialog');

    var overlay = doc.createElement('div');
    overlay.className = 'cfp-overlay';
    overlay.hidden = true;
    var titleId = 'cfp-title-' + ctl.app.slug;
    overlay.innerHTML =
      '<div class="cfp-modal" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '">' +
        '<button type="button" class="cfp-close" aria-label="Close">&times;</button>' +
        '<div class="cfp-brand">ClayFolks</div>' +
        '<h2 id="' + titleId + '">Unlock Pro · ' + esc(ctl.app.name) + '</h2>' +
        '<p class="cfp-status" data-cfp="status"></p>' +
        '<div class="cfp-plans">' +
          '<a class="cfp-plan cfp-best" data-cfp="buy-app" target="_blank" rel="noopener noreferrer"' + (buyApp ? ' href="' + esc(buyApp) + '"' : ' aria-disabled="true"') + '><strong>$4.99</strong><span>' + esc(ctl.app.name) + ' Pro license</span></a>' +
          '<a class="cfp-plan" data-cfp="buy-bundle" target="_blank" rel="noopener noreferrer" href="' + esc(buyBundle) + '"><strong>$24.99</strong><span>Bundle 2 · 10 new apps</span></a>' +
          '<a class="cfp-plan" data-cfp="buy-all" target="_blank" rel="noopener noreferrer"' + (buyAll ? ' href="' + esc(buyAll) + '"' : ' aria-disabled="true"') + '><strong>$29.99</strong><span>All-Access Pass · all ClayFolks apps</span></a>' +
        '</div>' +
        '<form data-cfp="form" novalidate>' +
          '<label for="cfp-key-' + ctl.app.slug + '">License key</label>' +
          '<input id="cfp-key-' + ctl.app.slug + '" name="key" autocomplete="off" spellcheck="false" autocapitalize="characters" placeholder="CF-' + ctl.app.code + '-XXXX-XXXX-XXXX" aria-describedby="cfp-msg-' + ctl.app.slug + '">' +
          '<div class="cfp-row">' +
            '<button type="submit" class="cfp-btn cfp-btn-primary">Activate</button>' +
            '<button type="button" class="cfp-btn cfp-btn-ghost" data-cfp="lock">Clear / Lock</button>' +
          '</div>' +
          '<div class="cfp-msg" id="cfp-msg-' + ctl.app.slug + '" role="status" aria-live="polite"></div>' +
        '</form>' +
      '</div>';
    doc.body.appendChild(overlay);

    var q = function (sel) { return overlay.querySelector(sel); };
    var input = overlay.querySelector('input');
    var msg = q('.cfp-msg');

    function paint() {
      var s = ctl.state();
      badge.setAttribute('data-pro', s.unlocked ? '1' : '0');
      badge.innerHTML = '<span class="cfp-dot" aria-hidden="true"></span>' +
        (s.unlocked ? (s.via === 'all' ? 'Pro Unlocked · All-Access' : 'Pro Unlocked') : esc(freeLabel) + ' · <u>Unlock Pro</u>');
      badge.setAttribute('aria-label', s.unlocked ? 'Pro Unlocked. Open license details' : freeLabel + '. Unlock Pro');
      q('[data-cfp="status"]').textContent = s.unlocked
        ? (s.via === 'all' ? 'Pro is unlocked with your All-Access Pass.' : 'Pro is unlocked for ' + ctl.app.name + '.')
        : 'Enter the license key from your Payhip receipt or download. An All-Access Pass key unlocks all ClayFolks apps.';
      return s;
    }

    function open() {
      lastFocus = doc.activeElement;
      overlay.hidden = false;
      paint();
      setTimeout(function () { input.focus(); }, 0);
    }
    function close() {
      overlay.hidden = true;
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    badge.addEventListener('click', open);
    q('.cfp-close').addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Tab') {
        var f = overlay.querySelectorAll('button, a[href], input');
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    q('[data-cfp="form"]').addEventListener('submit', function (e) {
      e.preventDefault();
      var r = ctl.activate(input.value);
      msg.textContent = r.message;
      msg.setAttribute('data-kind', r.ok ? 'ok' : 'err');
      if (r.ok) input.value = '';
      paint();
    });
    q('[data-cfp="lock"]').addEventListener('click', function () {
      ctl.lock();
      input.value = '';
      msg.textContent = 'License cleared. Back to the free tier.';
      msg.setAttribute('data-kind', 'ok');
      paint();
    });

    var mount = opts.mount ? (typeof opts.mount === 'string' ? doc.querySelector(opts.mount) : opts.mount) : null;
    if (mount) mount.appendChild(badge);
    else if (opts.mount !== false) {
      badge.style.position = 'fixed'; badge.style.right = '12px'; badge.style.bottom = '12px'; badge.style.zIndex = '2147482000';
      doc.body.appendChild(badge);
    }

    ctl.onChange(paint);
    ctl.refresh = function () { var st = paint(); if (opts.onChange) opts.onChange(st); return st; };
    if (typeof window !== 'undefined' && window.addEventListener) {
      // another ClayFolks app tab on the same origin may have activated an All-Access key
      window.addEventListener('storage', function (e) { if (e.key === ALL_KEY || e.key === ctl.storageKeys.app) ctl.refresh(); });
    }
    if (opts.onChange) ctl.onChange(opts.onChange);
    paint();

    ctl.badge = badge;
    ctl.open = open;
    ctl.close = close;
    ctl.requirePro = function (featureName) {
      if (ctl.isUnlocked()) return true;
      open();
      if (featureName) { msg.textContent = featureName + ' is a Pro feature.'; msg.setAttribute('data-kind', 'err'); }
      return false;
    };
    return ctl;
  }

  return { init: init, createController: createController, License: License, ALL_STORAGE_KEY: ALL_KEY, memoryStorage: memoryStorage };
});


/* Shared lock-pill styles + small helpers used by the app's Free/Pro gating. */
(function (root) {
  'use strict';
  var doc = root.document;
  if (!doc) return;
  var css = [
    '.cf-lock-pill{display:inline-flex;align-items:center;gap:.25em;font:700 11px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;letter-spacing:.02em;padding:.35em .6em;border-radius:999px;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff!important;border:0;white-space:nowrap;vertical-align:middle;margin-left:.35em;cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.18)}',
    '.cf-locked{position:relative}',
    '.cf-locked-item{opacity:.78}',
    '.cf-lock-panel{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6em;text-align:center;padding:26px 18px;border:1.5px dashed rgba(129,140,248,.7);border-radius:14px;background:rgba(99,102,241,.07);margin:8px 0;min-height:120px}',
    '.cf-lock-panel .cf-lock-ico{font-size:28px;line-height:1}',
    '.cf-lock-panel h3{margin:0;font-size:17px}',
    '.cf-lock-panel p{margin:0;font-size:13.5px;opacity:.85;max-width:46ch}',
    '.cf-lock-panel .cf-unlock-btn{font:700 13px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:.75em 1.2em;border-radius:10px;border:0;cursor:pointer;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff}',
    '.cf-lock-overlay{position:absolute;inset:0;z-index:5;display:flex;align-items:flex-start;justify-content:center;padding-top:28px;border-radius:inherit;background:rgba(128,128,128,.10);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);cursor:pointer}',
    '.cf-lock-overlay .cf-lock-panel{background:rgba(15,23,42,.92);color:#e2e8f0;border-color:rgba(165,180,252,.8);box-shadow:0 12px 30px rgba(0,0,0,.35);max-width:92%}',
    '.cf-lock-note{font-size:13px;opacity:.85;margin:.4em 0}'
  ].join('\n');
  function inject() {
    if (doc.getElementById('cf-gate-style')) return;
    var st = doc.createElement('style');
    st.id = 'cf-gate-style';
    st.textContent = css;
    (doc.head || doc.documentElement).appendChild(st);
  }
  if (doc.head) inject(); else doc.addEventListener('DOMContentLoaded', inject);

  var PILL = '<span class="cf-lock-pill" aria-hidden="true">\uD83D\uDD12 Pro</span>';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  root.ClayFolksGate = {
    pill: PILL,
    /** Locked placeholder panel. */
    panel: function (title, text) {
      return '<div class="cf-lock-panel" data-cf-locked="1" role="button" tabindex="0" aria-label="' + esc(title) + ' is a Pro feature. Unlock Pro">' +
        '<span class="cf-lock-ico" aria-hidden="true">\uD83D\uDD12</span><h3>' + esc(title) + ' ' + PILL + '</h3>' +
        (text ? '<p>' + esc(text) + '</p>' : '') +
        '<button type="button" class="cf-unlock-btn">Unlock Pro</button></div>';
    },
    /** Put a translucent lock overlay over an element (idempotent). */
    overlay: function (el, title, text) {
      if (!el) return;
      var ex = el.querySelector(':scope > .cf-lock-overlay');
      if (ex) return;
      var cs = root.getComputedStyle(el);
      if (cs.position === 'static') el.style.position = 'relative';
      el.classList.add('cf-locked');
      var ov = doc.createElement('div');
      ov.className = 'cf-lock-overlay';
      ov.setAttribute('data-cf-locked', '1');
      ov.innerHTML = root.ClayFolksGate.panel(title, text);
      el.appendChild(ov);
    },
    removeOverlay: function (el) {
      if (!el) return;
      var ex = el.querySelector(':scope > .cf-lock-overlay');
      if (ex) ex.remove();
      el.classList.remove('cf-locked');
    },
    /** Add a lock pill to a tab/button once. */
    markTab: function (el, locked) {
      if (!el) return;
      var p = el.querySelector(':scope > .cf-lock-pill');
      if (locked && !p) el.insertAdjacentHTML('beforeend', PILL);
      if (!locked && p) p.remove();
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* App configuration: slug, code, name and the live Payhip purchase links. */
(function (root) {
  var CONFIG = {
    "slug": "cytomorph-lab",
    "code": "CML",
    "appName": "CytoMorph Lab",
    "buyAppUrl": "https://payhip.com/b/y7GnI",
    "buyAllUrl": "https://payhip.com/b/DQT94",
    "buyBundleUrl": "https://payhip.com/b/SZ2GI",
    "appLicenseListed": true
  };
  root.ClayFolksProConfig = CONFIG;
  if (typeof module === 'object' && module.exports && module.exports) module.exports.CONFIG = CONFIG;
})(typeof globalThis !== 'undefined' ? globalThis : this);
