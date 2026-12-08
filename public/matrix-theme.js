/**
 * ShineMight OS Universal 3-Surface × 6-Accent Theme Runtime + macOS Appearance Switcher v2.0
 * - Zero dependencies, FOUC-free pre-paint hydration
 * - Only 3 pure neutral surfaces (light / black / gray) + 6 calibrated accents (white text on accent buttons)
 * - Syncs across all matrix sites via shinemight_matrix_surface_v3 & shinemight_matrix_accent_v3
 * - Skipped floating pill automatically if html[data-matrix-theme-ui="custom"]
 */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__SM_MATRIX_THEME_INIT__) return;
  window.__SM_MATRIX_THEME_INIT__ = true;

  var SURFACE_KEY = 'shinemight_matrix_surface_v3';
  var ACCENT_KEY = 'shinemight_matrix_accent_v3';
  var LEGACY_PALETTE_KEY = 'shinemight_matrix_palette_v2';
  var THEME_KEY = 'sofayes_theme_v2';

  var SURFACES = [
    { id: 'light', zh: '亮白', en: 'Light', dark: false, bg: '#F5F5F7', bg2: '#FFFFFF', bg3: '#EAEAEE', fg: '#000000', fg2: '#4B4B52' },
    { id: 'black', zh: '黑色', en: 'Black', dark: true, bg: '#000000', bg2: '#121214', bg3: '#1C1C1E', fg: '#FFFFFF', fg2: '#A1A1AA' },
    { id: 'gray', zh: '深灰', en: 'Dark Gray', dark: true, bg: '#1C1C1E', bg2: '#262629', bg3: '#323236', fg: '#FFFFFF', fg2: '#B4B4BC' },
  ];

  var ACCENTS = [
    { id: 'blue', zh: '极光蓝', en: 'Blue', hex: '#007AFF', hover: '#0066D6' },
    { id: 'green', zh: '翡翠绿', en: 'Green', hex: '#059669', hover: '#047857' },
    { id: 'orange', zh: '活力橙', en: 'Orange', hex: '#EA580C', hover: '#C2410C' },
    { id: 'red', zh: '绯红', en: 'Red', hex: '#DC2626', hover: '#B91C1C' },
    { id: 'purple', zh: '星云紫', en: 'Purple', hex: '#7C3AED', hover: '#6D28D9' },
    { id: 'amber', zh: '琥珀金', en: 'Amber', hex: '#B45309', hover: '#92400E' },
  ];

  var hasOwn = Object.prototype.hasOwnProperty;
  function createMap(entries) {
    var m = Object.create(null);
    if (entries) {
      for (var k in entries) {
        if (hasOwn.call(entries, k)) m[k] = entries[k];
      }
    }
    return m;
  }

  var surfaceById = Object.create(null);
  for (var i = 0; i < SURFACES.length; i++) surfaceById[SURFACES[i].id] = SURFACES[i];
  var accentById = Object.create(null);
  for (var j = 0; j < ACCENTS.length; j++) accentById[ACCENTS[j].id] = ACCENTS[j];

  var LEGACY_MIGRATION = createMap({
    dark: { surface: 'black' },
    teal: { surface: 'black', accent: 'green' },
    purple: { surface: 'black', accent: 'purple' },
    orange: { surface: 'black', accent: 'orange' },
    red: { surface: 'black', accent: 'red' },
    yellow: { surface: 'black', accent: 'amber' },
  });
  var ACCENT_ALIASES = createMap({
    emerald: 'green',
    crimson: 'red',
    violet: 'purple',
    yellow: 'amber',
    teal: 'green',
    cyan: 'blue',
    pink: 'red',
    gold: 'amber',
  });

  function normalizeSurface(id) {
    if (typeof id !== 'string' || !id) return '';
    if (hasOwn.call(surfaceById, id) && surfaceById[id]) return id;
    if (hasOwn.call(LEGACY_MIGRATION, id) && LEGACY_MIGRATION[id]) return LEGACY_MIGRATION[id].surface;
    return '';
  }

  function normalizeAccent(id) {
    if (typeof id !== 'string' || !id) return '';
    if (hasOwn.call(accentById, id) && accentById[id]) return id;
    if (hasOwn.call(ACCENT_ALIASES, id) && ACCENT_ALIASES[id]) return ACCENT_ALIASES[id];
    return '';
  }

  function readDefaults() {
    var defSurface = 'black';
    var defAccent = 'blue';
    try {
      var cur = document.currentScript;
      var els = cur ? [cur] : [];
      var list = document.querySelectorAll('script[data-default-palette],script[data-default-surface],script[data-default-accent]');
      for (var k = 0; k < list.length; k++) els.push(list[k]);
      for (var x = 0; x < els.length; x++) {
        var ds = els[x].getAttribute('data-default-surface') || els[x].getAttribute('data-default-palette');
        var da = els[x].getAttribute('data-default-accent');
        var ns = normalizeSurface(ds);
        if (ns) defSurface = ns;
        if (!da && typeof ds === 'string' && hasOwn.call(LEGACY_MIGRATION, ds) && LEGACY_MIGRATION[ds].accent) {
          defAccent = LEGACY_MIGRATION[ds].accent;
        }
        var na = normalizeAccent(da);
        if (na) defAccent = na;
      }
    } catch (_) {}
    return { surface: defSurface, accent: defAccent };
  }

  var defaults = readDefaults();
  var activeSurface = defaults.surface;
  var activeAccent = defaults.accent;
  var externalSyncApplied = false;
  var listeners = [];

  function resolveInitial() {
    var surface = defaults.surface;
    var accent = defaults.accent;
    try {
      var savedS = window.localStorage.getItem(SURFACE_KEY);
      var savedA = window.localStorage.getItem(ACCENT_KEY);
      if (normalizeSurface(savedS)) surface = normalizeSurface(savedS);
      else {
        var leg = window.localStorage.getItem(LEGACY_PALETTE_KEY);
        if (typeof leg === 'string' && leg) {
          if (normalizeSurface(leg)) surface = normalizeSurface(leg);
          if (hasOwn.call(LEGACY_MIGRATION, leg) && LEGACY_MIGRATION[leg].accent) accent = LEGACY_MIGRATION[leg].accent;
        }
      }
      if (normalizeAccent(savedA)) accent = normalizeAccent(savedA);
    } catch (_) {}
    try {
      var params = new URLSearchParams(window.location.search);
      var qt = params.get('theme');
      var qp = params.get('palette');
      var qs = params.get('surface');
      var qa = params.get('accent');
      if (normalizeSurface(qt)) {
        surface = normalizeSurface(qt);
        if (typeof qt === 'string' && hasOwn.call(LEGACY_MIGRATION, qt) && LEGACY_MIGRATION[qt].accent) accent = LEGACY_MIGRATION[qt].accent;
      }
      if (qp) {
        if (normalizeSurface(qp)) surface = normalizeSurface(qp);
        if (typeof qp === 'string' && hasOwn.call(LEGACY_MIGRATION, qp) && LEGACY_MIGRATION[qp].accent) accent = LEGACY_MIGRATION[qp].accent;
      }
      if (normalizeSurface(qs)) surface = normalizeSurface(qs);
      if (normalizeAccent(qa)) accent = normalizeAccent(qa);
    } catch (_) {}
    return { surface: surface, accent: accent };
  }

  function applyTheme(nextSurface, nextAccent, persist) {
    var sId = normalizeSurface(nextSurface) || normalizeSurface(activeSurface) || defaults.surface;
    var aId = normalizeAccent(nextAccent) || normalizeAccent(activeAccent) || defaults.accent;
    var s = (hasOwn.call(surfaceById, sId) && surfaceById[sId]) || SURFACES[1];
    var a = (hasOwn.call(accentById, aId) && accentById[aId]) || ACCENTS[0];
    activeSurface = s.id;
    activeAccent = a.id;

    var root = document.documentElement;
    var skin = s.dark ? 'dark' : 'light';
    root.setAttribute('data-matrix-surface', s.id);
    root.setAttribute('data-matrix-palette', s.id);
    root.setAttribute('data-matrix-accent', a.id);
    root.setAttribute('data-theme-skin', skin);
    root.style.colorScheme = skin;
    root.style.removeProperty('background-color');
    if (document.body && document.body.style) {
      document.body.style.removeProperty('background-color');
    }
    if (s.dark) {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }

    if (persist) {
      try {
        window.localStorage.setItem(SURFACE_KEY, s.id);
        window.localStorage.setItem(ACCENT_KEY, a.id);
        window.localStorage.setItem(LEGACY_PALETTE_KEY, s.id);
        window.localStorage.setItem(THEME_KEY, skin);
      } catch (_) {}
    }
    try {
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', s.bg);
    } catch (_) {}

    var payload = {
      id: s.id,
      surface: s.id,
      accentId: a.id,
      accent: a.hex,
      dark: s.dark,
      bg: s.bg,
      fg: s.fg,
      surfaceSpec: s,
      accentSpec: a,
    };
    for (var k = 0; k < listeners.length; k++) {
      try { listeners[k](payload); } catch (_) {}
    }
    return payload;
  }

  /* Apply immediately before first paint (zero FOUC) + guard against React/Next.js hydration stripping <html> data-* attributes */
  var init = resolveInitial();
  applyTheme(init.surface, init.accent, false);

  if (typeof MutationObserver !== 'undefined') {
    var _reapplyingAttrs = false;
    try {
      new MutationObserver(function () {
        if (_reapplyingAttrs) return;
        var root = document.documentElement;
        var expectedSkin = (hasOwn.call(surfaceById, activeSurface) && surfaceById[activeSurface] && surfaceById[activeSurface].dark) ? 'dark' : 'light';
        if (
          root.getAttribute('data-matrix-surface') !== activeSurface ||
          root.getAttribute('data-matrix-palette') !== activeSurface ||
          root.getAttribute('data-matrix-accent') !== activeAccent ||
          root.getAttribute('data-theme-skin') !== expectedSkin ||
          (root.style && root.style.backgroundColor)
        ) {
          _reapplyingAttrs = true;
          try {
            applyTheme(activeSurface, activeAccent, false);
          } finally {
            _reapplyingAttrs = false;
          }
        }
      }).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-matrix-surface', 'data-matrix-accent', 'data-theme-skin', 'data-matrix-palette', 'style'],
      });
    } catch (_) {}
  }

  function isAllowedMatrixOrigin(origin) {
    if (!origin || typeof origin !== 'string' || origin === 'null') return false;
    try {
      var u = new URL(origin);
      var host = (u.hostname || '').toLowerCase();
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        if (host === 'localhost' || host === '127.0.0.1') return true;
      }
      if (u.protocol === 'https:') {
        var allowed = ['sofayes.com', 'hmm.sale', 'dezi.life'];
        for (var i = 0; i < allowed.length; i++) {
          var d = allowed[i];
          if (host === d || host.slice(-(d.length + 1)) === '.' + d) return true;
        }
      }
    } catch (_) {}
    return false;
  }

  window.addEventListener('message', function (ev) {
    if (!ev || !isAllowedMatrixOrigin(ev.origin)) return;
    var data = ev.data;
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.type !== 'sm-theme-sync') return;
    var rawS = typeof data.surface === 'string' && data.surface ? data.surface
      : (typeof data.palette === 'string' && data.palette ? data.palette
      : (typeof data.skin === 'string' && data.skin ? data.skin
      : (typeof data.theme === 'string' ? data.theme : '')));
    var nextS = normalizeSurface(rawS);
    var nextA = normalizeAccent(data.accent);
    if (!nextS && !nextA) return;
    externalSyncApplied = true;
    applyTheme(nextS || activeSurface, nextA || activeAccent, Boolean(data.persist));
  });

  /* Cross-tab sync */
  window.addEventListener('storage', function (e) {
    if (e.key === SURFACE_KEY && normalizeSurface(e.newValue)) {
      applyTheme(e.newValue, activeAccent, false);
    } else if (e.key === ACCENT_KEY && normalizeAccent(e.newValue)) {
      applyTheme(activeSurface, e.newValue, false);
    } else if (e.key === LEGACY_PALETTE_KEY && e.newValue) {
      var ns = normalizeSurface(e.newValue);
      var leg = typeof e.newValue === 'string' && hasOwn.call(LEGACY_MIGRATION, e.newValue) ? LEGACY_MIGRATION[e.newValue] : null;
      if (ns || (leg && leg.accent)) {
        applyTheme(ns || activeSurface, (leg && leg.accent) || activeAccent, false);
      }
    }
  });

  window.ShineMightTheme = {
    surfaces: SURFACES,
    accents: ACCENTS,
    palettes: SURFACES,
    getSurface: function () { return activeSurface; },
    setSurface: function (id) { externalSyncApplied = true; return applyTheme(id, activeAccent, true); },
    getAccent: function () { return activeAccent; },
    setAccent: function (id) { externalSyncApplied = true; return applyTheme(activeSurface, id, true); },
    getState: function () { return { surface: activeSurface, accent: activeAccent }; },
    setTheme: function (opts) {
      externalSyncApplied = true;
      if (!opts || typeof opts !== 'object') return applyTheme(activeSurface, activeAccent, true);
      return applyTheme(opts.surface || opts.palette || opts.skin || activeSurface, opts.accent || activeAccent, true);
    },
    getPalette: function () { return activeSurface; },
    setPalette: function (id) {
      externalSyncApplied = true;
      var leg = typeof id === 'string' && hasOwn.call(LEGACY_MIGRATION, id) ? LEGACY_MIGRATION[id] : null;
      var s = normalizeSurface(id) || activeSurface;
      var a = (leg && leg.accent) || activeAccent;
      return applyTheme(s, a, true);
    },
    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        var idx = listeners.indexOf(fn);
        if (idx !== -1) listeners.splice(idx, 1);
      };
    },
  };
  if (!window.MatrixTheme) window.MatrixTheme = window.ShineMightTheme;

  /* Mount Shadow-DOM Topbar Palette Switcher (Auto-docks into site top header/nav Row 1; NEVER bottom-left floating dot) */
  function isHorizontalFlex(el) {
    if (!el || el.nodeType !== 1) return false;
    var cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return cs.display.indexOf('flex') !== -1 && cs.flexDirection !== 'column';
  }

  function findFirstHeaderRow(root, depth) {
    if (!root || depth > 3) return null;
    if (isHorizontalFlex(root) && root.children && root.children.length >= 2) {
      var r = root.getBoundingClientRect();
      if (r.height >= 28 && r.height <= 80 && r.width >= 200) return root;
    }
    var children = root.children || [];
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.closest && child.closest('#sm-matrix-theme-host,[data-matrix-theme-switcher]')) continue;
      var cr = child.getBoundingClientRect();
      if (cr.height < 24 || cr.width < 160) continue;
      var found = findFirstHeaderRow(child, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function findTopbarAnchor() {
    var candidates = document.querySelectorAll('header, [role="banner"], nav');
    var best = null;
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (el.closest && el.closest('#sm-matrix-theme-host,[data-matrix-theme-switcher]')) continue;
      var rect = el.getBoundingClientRect();
      if (rect.width < 220 || rect.height < 28 || rect.height > 156 || rect.top > 90) continue;
      var cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.1) continue;
      if (el.tagName === 'HEADER' || el.getAttribute('role') === 'banner') {
        best = el;
        break;
      }
      if (!best) best = el;
    }
    if (!best) return null;
    var row = findFirstHeaderRow(best, 0) || best;
    // Check if the rightmost child of Row 1 is an action cluster (horizontal flex with buttons/links)
    var last = row.lastElementChild;
    if (last && last !== row && isHorizontalFlex(last)) {
      var lr = last.getBoundingClientRect();
      if (last.children && last.children.length >= 1 && lr.width >= 32 && lr.height <= 64) {
        return last;
      }
    }
    return row;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    try {
      var selfCs = window.getComputedStyle(el);
      if (selfCs.display !== 'contents' && el.getClientRects && el.getClientRects().length === 0) {
        return false;
      }
    } catch (_) {}
    var cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.hasAttribute && cur.hasAttribute('hidden')) return false;
      var ah = cur.getAttribute && cur.getAttribute('aria-hidden');
      if (ah && ah.toLowerCase() === 'true') return false;
      try {
        var cs = window.getComputedStyle(cur);
        if (
          cs.display === 'none' ||
          cs.visibility === 'hidden' ||
          cs.visibility === 'collapse' ||
          parseFloat(cs.opacity) === 0
        ) {
          return false;
        }
      } catch (_) {}
      cur = cur.parentElement;
    }
    return true;
  }

  function findExplicitSettingsMount() {
    var nodes = document.querySelectorAll('[data-matrix-settings-palette-mount="1"],[data-matrix-settings-palette-mount="true"]');
    for (var i = 0; i < nodes.length; i++) {
      if (isElementVisible(nodes[i])) return nodes[i];
    }
    return null;
  }

  function isSettingsRoute() {
    try {
      var p = (window.location && window.location.pathname) || '/';
      if (/(?:^|\/)settings(?:\/|$)/i.test(p)) return true;
      var h = ((window.location && window.location.hash) || '').replace(/^#\/?/, '/').split('?')[0];
      if (h && /(?:^|\/)settings(?:\/|$)/i.test(h)) return true;
    } catch (_) {}
    return false;
  }

  var activeHost = null;
  var activeUnsub = null;
  var activeLangObserver = null;
  var activeDocClick = null;
  var activeKeydown = null;
  var activeReconcileTimers = [];
  var activeBodyObserverTimer = null;
  var _reconcilingSwitcher = false;

  function unmountSwitcher() {
    _reconcilingSwitcher = true;
    try {
      if (activeLangObserver) {
        try { activeLangObserver.disconnect(); } catch (_) {}
        activeLangObserver = null;
      }
      if (typeof activeUnsub === 'function') {
        try { activeUnsub(); } catch (_) {}
        activeUnsub = null;
      }
      if (activeDocClick) {
        try { document.removeEventListener('click', activeDocClick); } catch (_) {}
        activeDocClick = null;
      }
      if (activeKeydown) {
        try { document.removeEventListener('keydown', activeKeydown); } catch (_) {}
        activeKeydown = null;
      }
      if (activeHost && activeHost.parentNode) {
        try { activeHost.parentNode.removeChild(activeHost); } catch (_) {}
      }
      activeHost = null;
      try {
        var strays = document.querySelectorAll('#sm-matrix-theme-host,[data-matrix-theme-switcher="1"]');
        for (var i = 0; i < strays.length; i++) {
          if (strays[i] && strays[i].parentNode) {
            strays[i].parentNode.removeChild(strays[i]);
          }
        }
      } catch (_) {}
    } finally {
      _reconcilingSwitcher = false;
    }
  }

  function mountSwitcher() {
    if (!document.body) return;
    if (document.documentElement.getAttribute('data-matrix-theme-ui') === 'custom') {
      unmountSwitcher();
      return;
    }

    var explicitMount = findExplicitSettingsMount();
    var onSettingsRoute = isSettingsRoute();
    if (!explicitMount && !onSettingsRoute) {
      unmountSwitcher();
      return;
    }

    var targetAnchor = explicitMount || findTopbarAnchor();
    var desiredCss = explicitMount
      ? 'position:relative;display:inline-flex;align-items:center;flex-shrink:0;z-index:50;pointer-events:auto;'
      : targetAnchor
        ? 'position:relative;display:inline-flex;align-items:center;flex-shrink:0;z-index:50;margin-left:6px;pointer-events:auto;'
        : 'position:fixed;right:12px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:2147483000;pointer-events:auto;';
    var desiredParent = explicitMount || targetAnchor || document.body;

    var existing = document.getElementById('sm-matrix-theme-host');
    if (existing && existing === activeHost) {
      _reconcilingSwitcher = true;
      try {
        if (existing.style.cssText !== desiredCss) existing.style.cssText = desiredCss;
        if (existing.parentElement !== desiredParent && !existing.contains(desiredParent)) {
          desiredParent.appendChild(existing);
        }
        var dupes = document.querySelectorAll('#sm-matrix-theme-host,[data-matrix-theme-switcher="1"]');
        for (var di = 0; di < dupes.length; di++) {
          if (dupes[di] !== existing && dupes[di].parentNode) {
            dupes[di].parentNode.removeChild(dupes[di]);
          }
        }
      } finally {
        _reconcilingSwitcher = false;
      }
      return;
    }
    if (existing || activeHost || activeUnsub || activeLangObserver || activeDocClick || activeKeydown) {
      unmountSwitcher();
    }

    var host = document.createElement('div');
    host.id = 'sm-matrix-theme-host';
    host.setAttribute('data-matrix-theme-switcher', '1');
    host.setAttribute('data-no-tap-to-top', 'true');
    host.style.cssText = desiredCss;
    var shadow = host.attachShadow({ mode: 'open' });

    var isEn = (document.documentElement.lang || '').toLowerCase().indexOf('en') === 0;
    var open = false;

    var style = document.createElement('style');
    style.textContent = [
      '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;}',
      '.wrap{position:relative;display:inline-flex;align-items:center;}',
      '.fab{min-width:44px;min-height:44px;height:44px;padding:0 12px;gap:6px;border-radius:9999px;border:1px solid rgba(255,255,255,0.18);background:rgba(28,28,30,0.90);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 2px 10px rgba(0,0,0,0.22);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .16s cubic-bezier(.22,1,.36,1),background .2s,border-color .2s;white-space:nowrap;flex-shrink:0;}',
      '.fab:active{transform:scale(.93);}',
      '.fab.light{background:rgba(255,255,255,0.95);border-color:rgba(0,0,0,0.14);box-shadow:0 2px 10px rgba(0,0,0,0.08);}',
      '.pal-ico{width:15px;height:15px;display:block;flex-shrink:0;}',
      '.dot{width:10px;height:10px;border-radius:9999px;border:1.5px solid rgba(255,255,255,0.88);flex-shrink:0;}',
      '.fab.light .dot{border-color:rgba(0,0,0,0.20);}',
      '.pop{position:fixed;top:56px;right:12px;width:min(324px,calc(100vw - 24px));padding:12px;border-radius:18px;border:1px solid rgba(255,255,255,0.14);background:rgba(24,24,27,0.97);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);box-shadow:0 18px 44px rgba(0,0,0,0.52);color:#FFFFFF;transform-origin:top right;transition:opacity .16s ease,transform .2s cubic-bezier(.22,1,.36,1);opacity:0;transform:scale(.94) translateY(-6px);pointer-events:none;z-index:2147483001;}',
      '.pop.open{opacity:1;transform:scale(1) translateY(0);pointer-events:auto;}',
      '.pop.light{background:rgba(255,255,255,0.98);border-color:rgba(0,0,0,0.12);color:#000000;box-shadow:0 18px 44px rgba(0,0,0,0.16);}',
      '.sec-hd{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:700;opacity:.68;padding:0 2px 7px;}',
      '.surfaces{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;}',
      '.scard{min-height:44px;display:flex;flex-direction:column;align-items:center;gap:5px;padding:0;border:none;background:transparent;color:inherit;font-size:11px;font-weight:600;cursor:pointer;}',
      '.sprev{width:100%;height:44px;border-radius:10px;padding:5px;border:2px solid rgba(128,128,128,0.25);display:flex;flex-direction:column;justify-content:space-between;transition:border-color .16s,transform .14s;}',
      '.scard:active .sprev{transform:scale(.96);}',
      '.sprev-bar{display:flex;gap:3px;align-items:center;}',
      '.sprev-dot{width:4px;height:4px;border-radius:9999px;background:rgba(128,128,128,0.55);}',
      '.sprev-box{height:14px;border-radius:4px;display:flex;align-items:center;justify-content:flex-end;padding:0 4px;}',
      '.sprev-pill{width:16px;height:6px;border-radius:9999px;}',
      '.divider{height:1px;background:rgba(255,255,255,0.10);margin:2px 0 10px;}',
      '.pop.light .divider{background:rgba(0,0,0,0.08);}',
      '.accents{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:2px 0;}',
      '.acdot{width:44px;height:44px;min-width:44px;min-height:44px;border-radius:9999px;border:2px solid transparent;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-size:14px;font-weight:900;transition:transform .14s,box-shadow .16s;padding:0;}',
      '.acdot:active{transform:scale(.9);}',
      '.acdot.on{transform:scale(1.1);box-shadow:0 0 0 2px rgba(255,255,255,0.92);}',
      '.pop.light .acdot.on{box-shadow:0 0 0 2px rgba(0,0,0,0.85);}',
    ].join('');

    var wrap = document.createElement('div');
    wrap.className = 'wrap';
    var pop = document.createElement('div');
    pop.className = 'pop';

    var hd1 = document.createElement('div');
    hd1.className = 'sec-hd';
    pop.appendChild(hd1);

    var surfacesEl = document.createElement('div');
    surfacesEl.className = 'surfaces';
    var sCards = Object.create(null);
    var sPrevs = Object.create(null);
    var sLabels = Object.create(null);
    var sPills = Object.create(null);

    for (var si = 0; si < SURFACES.length; si++) {
      (function (s) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'scard';
        btn.setAttribute('data-surface', s.id);
        var prev = document.createElement('span');
        prev.className = 'sprev';
        prev.style.background = s.bg;
        var bar = document.createElement('span');
        bar.className = 'sprev-bar';
        for (var d = 0; d < 3; d++) {
          var sd = document.createElement('span');
          sd.className = 'sprev-dot';
          bar.appendChild(sd);
        }
        var box = document.createElement('span');
        box.className = 'sprev-box';
        box.style.background = s.bg2;
        var pill = document.createElement('span');
        pill.className = 'sprev-pill';
        box.appendChild(pill);
        prev.appendChild(bar);
        prev.appendChild(box);
        var lb = document.createElement('span');
        btn.appendChild(prev);
        btn.appendChild(lb);
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          applyTheme(s.id, activeAccent, true);
        });
        sCards[s.id] = btn;
        sPrevs[s.id] = prev;
        sLabels[s.id] = { el: lb, zh: s.zh, en: s.en };
        sPills[s.id] = pill;
        surfacesEl.appendChild(btn);
      })(SURFACES[si]);
    }
    pop.appendChild(surfacesEl);

    var div = document.createElement('div');
    div.className = 'divider';
    pop.appendChild(div);

    var hd2 = document.createElement('div');
    hd2.className = 'sec-hd';
    var hd2Label = document.createElement('span');
    var hd2Name = document.createElement('span');
    hd2.appendChild(hd2Label);
    hd2.appendChild(hd2Name);
    pop.appendChild(hd2);

    var accentsEl = document.createElement('div');
    accentsEl.className = 'accents';
    var aBtns = Object.create(null);
    for (var ai = 0; ai < ACCENTS.length; ai++) {
      (function (a) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'acdot';
        b.setAttribute('data-accent', a.id);
        b.style.background = a.hex;
        b.addEventListener('click', function (ev) {
          ev.stopPropagation();
          applyTheme(activeSurface, a.id, true);
        });
        aBtns[a.id] = b;
        accentsEl.appendChild(b);
      })(ACCENTS[ai]);
    }
    pop.appendChild(accentsEl);

    var fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fab';
    fab.setAttribute('data-sm-topbar-palette-btn', '1');
    var icoWrap = document.createElement('span');
    icoWrap.className = 'pal-ico';
    icoWrap.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>';
    var dot = document.createElement('span');
    dot.className = 'dot';
    fab.appendChild(icoWrap);
    fab.appendChild(dot);

    function positionPopover() {
      try {
        var r = fab.getBoundingClientRect();
        var popW = Math.min(324, window.innerWidth - 24);
        var topPos = Math.min(window.innerHeight - 220, Math.max(48, r.bottom + 8));
        var rightPos = Math.max(12, Math.min(window.innerWidth - popW - 12, window.innerWidth - r.right));
        pop.style.top = topPos + 'px';
        pop.style.right = rightPos + 'px';
      } catch (_) {}
    }

    function syncLocale() {
      isEn = (document.documentElement.lang || '').toLowerCase().indexOf('en') === 0;
      hd1.textContent = isEn ? 'Appearance' : '外观底色';
      hd2Label.textContent = isEn ? 'Accent Color' : '突出色';
      fab.setAttribute('aria-label', isEn ? 'Theme Palette' : '外观调色板');
      fab.title = isEn ? 'Appearance & Accent Palette' : '外观底色与突出色调色板';
      for (var id in sLabels) {
        sLabels[id].el.textContent = isEn ? sLabels[id].en : sLabels[id].zh;
      }
      var ac = (hasOwn.call(accentById, activeAccent) && accentById[activeAccent]) || ACCENTS[0];
      hd2Name.textContent = isEn ? ac.en : ac.zh;
    }

    function setOpen(next) {
      open = next;
      if (open) {
        positionPopover();
        pop.classList.add('open');
      } else {
        pop.classList.remove('open');
      }
    }

    function syncUi(state) {
      var isLight = !state.dark;
      var ac = state.accentSpec || (hasOwn.call(accentById, state.accentId) && accentById[state.accentId]) || ACCENTS[0];
      fab.className = isLight ? 'fab light' : 'fab';
      pop.className = (isLight ? 'pop light' : 'pop') + (open ? ' open' : '');
      icoWrap.style.color = ac.hex;
      dot.style.background = ac.hex;
      hd2Name.textContent = isEn ? ac.en : ac.zh;
      hd2Name.style.color = ac.hex;
      for (var sk in sPrevs) {
        sPills[sk].style.background = ac.hex;
        if (sk === state.surface) {
          sPrevs[sk].style.borderColor = ac.hex;
        } else {
          sPrevs[sk].style.borderColor = isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.16)';
        }
      }
      for (var ak in aBtns) {
        if (ak === state.accentId) {
          aBtns[ak].classList.add('on');
          aBtns[ak].textContent = '✓';
        } else {
          aBtns[ak].classList.remove('on');
          aBtns[ak].textContent = '';
        }
      }
    }

    syncLocale();
    if (typeof MutationObserver !== 'undefined') {
      try {
        activeLangObserver = new MutationObserver(syncLocale);
        activeLangObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['lang'],
        });
      } catch (_) {}
    }

    fab.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setOpen(!open);
    });
    activeDocClick = function (ev) {
      if (open && ev.target !== host && !host.contains(ev.target)) setOpen(false);
    };
    activeKeydown = function (ev) {
      if (open && ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('click', activeDocClick);
    document.addEventListener('keydown', activeKeydown);

    wrap.appendChild(fab);
    wrap.appendChild(pop);
    shadow.appendChild(style);
    shadow.appendChild(wrap);

    _reconcilingSwitcher = true;
    try {
      desiredParent.appendChild(host);
    } finally {
      _reconcilingSwitcher = false;
    }
    activeHost = host;
    activeUnsub = window.ShineMightTheme.subscribe(syncUi);
    syncUi(applyTheme(activeSurface, activeAccent, false));
  }

  function scheduleReconcile(immediate) {
    if (immediate) {
      try { mountSwitcher(); } catch (_) {}
    }
    for (var i = 0; i < activeReconcileTimers.length; i++) {
      clearTimeout(activeReconcileTimers[i]);
    }
    activeReconcileTimers = [];
    if (immediate) {
      activeReconcileTimers.push(setTimeout(mountSwitcher, 180));
      activeReconcileTimers.push(setTimeout(mountSwitcher, 600));
    } else {
      if (activeBodyObserverTimer) clearTimeout(activeBodyObserverTimer);
      activeBodyObserverTimer = setTimeout(function () {
        activeBodyObserverTimer = null;
        mountSwitcher();
      }, 60);
    }
  }

  function installRouteWatcher() {
    if (window.__SM_MATRIX_SWITCHER_WATCHER__) return;
    window.__SM_MATRIX_SWITCHER_WATCHER__ = true;

    if (!window.__SM_MATRIX_HISTORY_PATCHED__ && window.history) {
      window.__SM_MATRIX_HISTORY_PATCHED__ = true;
      try {
        var origPush = window.history.pushState;
        if (typeof origPush === 'function') {
          window.history.pushState = function () {
            var res = origPush.apply(this, arguments);
            scheduleReconcile(true);
            return res;
          };
        }
        var origReplace = window.history.replaceState;
        if (typeof origReplace === 'function') {
          window.history.replaceState = function () {
            var res = origReplace.apply(this, arguments);
            scheduleReconcile(true);
            return res;
          };
        }
      } catch (_) {}
    }

    window.addEventListener('popstate', function () { scheduleReconcile(true); });
    window.addEventListener('hashchange', function () { scheduleReconcile(true); });

    if (typeof MutationObserver !== 'undefined') {
      try {
        new MutationObserver(function () {
          scheduleReconcile(true);
        }).observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-matrix-theme-ui'],
        });
      } catch (_) {}

      if (document.body) {
        try {
          new MutationObserver(function (mutations) {
            if (_reconcilingSwitcher) return;
            var hasChildList = false;
            var hasAttr = false;
            for (var i = 0; i < mutations.length; i++) {
              var m = mutations[i];
              var t = m.target;
              var tEl = t && (t.nodeType === 1 ? t : t.parentElement);
              if (tEl && tEl.closest && tEl.closest('#sm-matrix-theme-host,[data-matrix-theme-switcher="1"]')) {
                continue;
              }
              if (m.type === 'childList') {
                hasChildList = true;
                break;
              }
              if (m.type === 'attributes') {
                hasAttr = true;
              }
            }
            if (!hasChildList) {
              if (!hasAttr) return;
              if (
                !isSettingsRoute() &&
                !activeHost &&
                !document.querySelector('[data-matrix-settings-palette-mount="1"],[data-matrix-settings-palette-mount="true"]')
              ) {
                return;
              }
            }
            scheduleReconcile(false);
          }).observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'],
          });
        } catch (_) {}
      }
    }
  }

  /* Mount slightly after initial hydration to avoid any SSR mismatch */
  function scheduleMount() {
    setTimeout(function () {
      if (!externalSyncApplied) {
        var st = resolveInitial();
        applyTheme(st.surface, st.accent, false);
      } else {
        applyTheme(activeSurface, activeAccent, false);
      }
      mountSwitcher();
      installRouteWatcher();
      installTapToTop();
    }, 120);
  }

  /* ── Global iOS-Style Tap-to-Top (Zero-Dependency Delegated Runtime) ── */
  function installTapToTop() {
    var INTERACTIVE_SEL =
      'button,a[href],input,textarea,select,option,label,summary,details,' +
      '[role="button"],[role="link"],[role="tab"],[role="menuitem"],' +
      '[role="switch"],[role="checkbox"],[role="radio"],[role="combobox"],' +
      '[role="searchbox"],[role="slider"],[role="spinbutton"],' +
      '[contenteditable="true"],[contenteditable=""],[data-no-tap-to-top],' +
      '[onclick],video,audio,canvas';
    var HEADING_TAGS = createMap({ H1: 1, H2: 1, H3: 1, H4: 1, P: 1, HEADER: 1 });

    function hasReactHandler(el) {
      try {
        var keys = Object.keys(el);
        for (var i = 0; i < keys.length; i++) {
          if (keys[i].indexOf('__reactProps$') === 0) {
            var p = el[keys[i]];
            if (p && (typeof p.onClick === 'function' || typeof p.onPointerDown === 'function' || typeof p.onMouseDown === 'function' || typeof p.onTouchStart === 'function')) {
              return true;
            }
          }
        }
      } catch (_) {}
      return false;
    }

    function isInteractive(target, boundary) {
      if (!target) return true;
      var node = target.nodeType === 1 ? target : target.parentElement;
      if (!node) return true;
      if (node.closest && node.closest('#sm-matrix-theme-host,[data-matrix-theme-switcher]')) return true;
      var bCur = '';
      try { bCur = boundary ? window.getComputedStyle(boundary).cursor || '' : ''; } catch (_) {}
      while (node && node !== document.body && node !== document.documentElement) {
        if (node.getAttribute && node.getAttribute('data-no-tap-to-top') !== null) return true;
        if (node === boundary) {
          return Boolean(node.matches && node.matches('button,a[href],input,textarea,select,[role="button"],[role="link"],[role="tab"]'));
        }
        var optIn = node.getAttribute && node.getAttribute('data-tap-to-top');
        if (optIn === 'true' || optIn === '') return false;
        if (node.matches && node.matches(INTERACTIVE_SEL)) return true;
        if (hasReactHandler(node)) return true;
        if (!HEADING_TAGS[node.tagName]) {
          try {
            if (window.getComputedStyle(node).cursor === 'pointer' && bCur !== 'pointer') return true;
          } catch (_) {}
        }
        node = node.parentElement;
      }
      return false;
    }

    function winTop() {
      return window.scrollY || window.pageYOffset || document.documentElement.scrollTop || (document.body && document.body.scrollTop) || 0;
    }

    function isVisScrollable(el) {
      if (!el || el.scrollTop <= 0) return false;
      if (el.scrollHeight <= el.clientHeight + 4) return false;
      if (el.getAttribute && (el.getAttribute('data-scroll-aux') === 'true' || el.getAttribute('data-scroll-container') === 'aux')) return false;
      var r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) return false;
      if (r.right <= 0 || r.left >= window.innerWidth || r.bottom <= 0 || r.top >= window.innerHeight) return false;
      var cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
      return cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflowY === 'overlay';
    }

    function pickBest(root, minWR, minHR) {
      var minW = Math.min(260, window.innerWidth * minWR);
      var minH = Math.min(220, window.innerHeight * minHR);
      var best = null, bestScore = -1;
      var all = root.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.scrollTop <= 0 || !isVisScrollable(el)) continue;
        var r = el.getBoundingClientRect();
        if (r.width < minW || r.height < minH) continue;
        var score = r.width * r.height +
          (el.closest && el.closest('[data-ios-subpage="true"],[role="dialog"],[aria-modal="true"]') ? 1e9 : 0) +
          (el.getAttribute('data-scroll-container') === 'primary' || el.tagName === 'MAIN' ? 1e7 : 0);
        if (score > bestScore) { bestScore = score; best = el; }
      }
      return best;
    }

    function findTarget(preferred, origin) {
      if (preferred) {
        var t = preferred === window ? winTop() : preferred.scrollTop;
        return t > 0 ? preferred : null;
      }
      var modal = origin && origin.closest && origin.closest('[role="dialog"],[aria-modal="true"],[data-ios-subpage="true"]');
      if (modal) {
        if (isVisScrollable(modal)) return modal;
        return pickBest(modal, 0.25, 0.2);
      }
      var prims = document.querySelectorAll('[data-scroll-container="primary"]');
      for (var i = prims.length - 1; i >= 0; i--) {
        if (isVisScrollable(prims[i])) return prims[i];
      }
      if (winTop() > 0) return window;
      return document.body ? pickBest(document.body, 0.42, 0.28) : null;
    }

    function scrollToTop(preferred, origin) {
      var t = findTarget(preferred, origin);
      if (!t) return false;
      try {
        t.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (_) {
        if (t === window) window.scrollTo(0, 0);
        else t.scrollTop = 0;
      }
      return true;
    }

    if (!window.ShineMightTapToTop) {
      window.ShineMightTapToTop = { scrollToTop: function (p) { return scrollToTop(p); } };
    }
    if (window.__SM_TAP_TO_TOP_ACTIVE__) return;
    window.__SM_TAP_TO_TOP_ACTIVE__ = true;

    function findHeader(target, clientY) {
      var node = target && (target.nodeType === 1 ? target : target.parentElement);
      var maxBottom = Math.max(150, window.innerHeight * 0.28);
      while (node && node !== document.body && node !== document.documentElement) {
        var attr = node.getAttribute && node.getAttribute('data-tap-to-top');
        if (attr === 'false') return null;
        if (attr !== null) return node;
        var r = node.getBoundingClientRect();
        var topZone = r.top <= 24 && r.height >= 26 && r.height <= 128 && r.bottom <= maxBottom;
        if (topZone && (node.tagName === 'HEADER' || node.getAttribute('role') === 'banner' ||
            (node.classList && (node.classList.contains('top-dock') || node.classList.contains('top-header') || node.classList.contains('topbar'))) ||
            (node.tagName === 'NAV' && r.top <= 20))) {
          return node;
        }
        if (topZone && r.width >= window.innerWidth * 0.5) {
          var pos = window.getComputedStyle(node).position;
          if (pos === 'fixed' || pos === 'sticky') return node;
        }
        node = node.parentElement;
      }
      return clientY >= 0 && clientY <= 24 ? document.body : null;
    }

    var dx = 0, dy = 0, moved = false;
    document.addEventListener('pointerdown', function (e) { dx = e.clientX; dy = e.clientY; moved = false; }, { passive: true, capture: true });
    document.addEventListener('pointermove', function (e) { if (!moved && (Math.abs(e.clientX - dx) > 10 || Math.abs(e.clientY - dy) > 10)) moved = true; }, { passive: true, capture: true });
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || moved || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var sel = window.getSelection && window.getSelection().toString();
      if (sel && sel.trim().length > 0) return;
      var header = findHeader(e.target, e.clientY);
      if (!header || isInteractive(e.target, header)) return;
      if (scrollToTop(null, header)) e.stopPropagation();
    }, false);
  }
  if (!window.__SM_UNIVERSAL_WHEEL_DELEGATED__) {
    window.__SM_UNIVERSAL_WHEEL_DELEGATED__ = true;
    (function () {
      function isAdminPageContext() {
        try {
          var h = (window.location.hostname || '').toLowerCase();
          var p = (window.location.pathname || '').toLowerCase();
          if (h.indexOf('admin.') === 0 || p === '/admin' || p.indexOf('/admin/') === 0) return true;
          if (document.querySelector('[data-testid="admin-sidebar"]')) return true;
        } catch (_) {}
        return false;
      }
      function canElScrollY(el, dy) {
        if (!el || el.nodeType !== 1) return false;
        if (el.scrollHeight <= el.clientHeight + 2) return false;
        var cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        var oy = cs.overflowY;
        if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') return false;
        return dy > 0 ? (el.scrollTop + el.clientHeight < el.scrollHeight - 1) : (el.scrollTop > 1);
      }
      function isRootDocScrollable() {
        var se = document.scrollingElement || document.documentElement;
        if (!se || se.scrollHeight <= se.clientHeight + 2) return false;
        var hs = window.getComputedStyle(document.documentElement);
        var bs = document.body ? window.getComputedStyle(document.body) : null;
        if (hs.overflowY === 'hidden' || (bs && bs.overflowY === 'hidden')) return false;
        return true;
      }
      function findFallbackScrollContainer(scopeRoot, dy) {
        var scope = scopeRoot || document.body;
        if (!scope) return null;
        var prims = scope.querySelectorAll('[data-scroll-container="primary"], #mainColumn, main');
        for (var i = prims.length - 1; i >= 0; i--) {
          if (canElScrollY(prims[i], dy)) {
            var pr = prims[i].getBoundingClientRect();
            if (pr.width >= 200 && pr.height >= 160) return prims[i];
          }
        }
        var candidates = scope.querySelectorAll('*');
        var best = null, bestArea = -1;
        for (var j = 0; j < candidates.length; j++) {
          var el = candidates[j];
          if (el.getAttribute && (el.getAttribute('data-scroll-aux') === 'true' || el.getAttribute('data-scroll-container') === 'aux')) continue;
          if (!canElScrollY(el, dy)) continue;
          var r = el.getBoundingClientRect();
          if (r.width < 220 || r.height < 180) continue;
          if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) continue;
          var area = r.width * r.height + (el.tagName === 'MAIN' ? 1e7 : 0);
          if (area > bestArea) { bestArea = area; best = el; }
        }
        return best;
      }
      window.addEventListener('wheel', function (e) {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.deltaY === 0) return;
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.25) return;
        if (isAdminPageContext()) return;
        var rawTarget = e.target && (e.target.nodeType === 1 ? e.target : e.target.parentElement);
        if (!rawTarget) return;
        if (rawTarget.closest && rawTarget.closest('canvas, input[type="range"], [data-no-universal-scroll]')) return;
        var dy = e.deltaMode === 1 ? e.deltaY * 16 : (e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY);
        var node = rawTarget;
        while (node && node !== document.documentElement) {
          if (canElScrollY(node, dy)) return;
          node = node.parentElement;
        }
        var openModal = (rawTarget.closest && rawTarget.closest('[role="dialog"][aria-modal="true"], .sheet-panel.open, .sm-modal-backdrop.open')) ||
          document.querySelector('[role="dialog"][aria-modal="true"], .sheet-panel.open');
        if (!openModal && isRootDocScrollable()) return;
        var target = findFallbackScrollContainer(openModal || document.body, dy);
        if (!target) return;
        var before = target.scrollTop;
        target.scrollTop = before + dy;
        if (target.scrollTop !== before) {
          e.preventDefault();
        }
      }, { passive: false });
    })();
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    scheduleMount();
  } else {
    document.addEventListener('DOMContentLoaded', scheduleMount, { once: true });
  }
})();
