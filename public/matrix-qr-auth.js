/**
 * ShineMight OS Matrix QR Auth Runtime v2.0 (Zero-Dependency Self-Contained Vanilla JS)
 *
 * - Built-in pure ISO/IEC 18004 QR Code Matrix & SVG generator (Byte mode, V1-V12, ECC-M)
 * - Exact Dreamina Obsidian Auth Modal in isolated Shadow DOM (#141416 card, #303034 primary,
 *   outlined secondary, #222226 icon row + floating #2C2C2E "使用 沙发 App 扫码登录" tooltip,
 *   #4DA3FF sky-blue legal links, #5E5E66 "ShineMight Pass · 沙发通行证" footer)
 * - Full Tencent/WeChat-grade v2 QR protocol:
 *   PKCE S256 (WebCrypto), RAM-only pollSecret, WebSocket -> SSE -> 25s Long-Polling cascade
 *   with exponential backoff, 120s/60s/30s timers, 2-digit anti-quishing challenge display,
 *   BU-02 Compliance Firewall badge, max 3 idle auto-refreshes, local session persistence
 * - Exposes window.ShineMightAuth = { openLoginModal, openQrLogin, closeModal, getSession, logout, onAuthChange }
 * - Listens for [data-sm-qr-login] / [data-sm-login] clicks and CustomEvent('sm:open-login')
 * - Respects html[data-matrix-auth-ui="custom"] (never injects unsolicited overlays)
 * - Official Chinese brand name: 沙发 / 沙发 SofaYes
 */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__SM_MATRIX_AUTH_INIT__) return;
  window.__SM_MATRIX_AUTH_INIT__ = true;

  var DEFAULT_AUTH_ORIGIN = 'https://auth.shinemight.com';
  var SOFAYES_OAUTH_ORIGIN = 'https://app.sofayes.com';
  var QR_UNSCANNED_TTL_SEC = 120;
  var QR_SCANNED_CONFIRM_TTL_SEC = 60;
  var MAX_AUTO_REFRESH = 3;
  var LONG_POLL_TIMEOUT_MS = 25000;
  var STORAGE_PREFIX = 'sm_matrix_pass_session_';

  var CANONICAL_PROVIDERS = [
    { id: 'wechat', zh: '微信', en: 'WeChat' },
    { id: 'douyin', zh: '抖音', en: 'Douyin' },
    { id: 'apple', zh: 'Apple', en: 'Apple' },
    { id: 'google', zh: 'Google', en: 'Google' },
    { id: 'facebook', zh: 'Facebook', en: 'Facebook' },
    { id: 'tiktok', zh: 'TikTok', en: 'TikTok' },
    { id: 'x', zh: 'X', en: 'X' },
    { id: 'instagram', zh: 'Instagram', en: 'Instagram' },
    { id: 'whatsapp', zh: 'WhatsApp', en: 'WhatsApp' },
    { id: 'github', zh: 'GitHub', en: 'GitHub' },
    { id: 'discord', zh: 'Discord', en: 'Discord' },
    { id: 'weibo', zh: '微博', en: 'Weibo' },
    { id: 'sofayes', zh: '沙发通行证', en: 'SofaYes SSO' },
  ];

  function providerLabel(id, loc) {
    for (var i = 0; i < CANONICAL_PROVIDERS.length; i++) {
      if (CANONICAL_PROVIDERS[i].id === id) {
        return loc === 'en' ? CANONICAL_PROVIDERS[i].en : CANONICAL_PROVIDERS[i].zh;
      }
    }
    return String(id || '');
  }

  function buildOAuthHandoffUrl(providerId, returnTo) {
    var ret =
      returnTo && String(returnTo).trim()
        ? String(returnTo).trim()
        : (window.location && window.location.href) ||
          (config && config.domain ? 'https://' + config.domain : 'https://sofayes.com');
    return (
      SOFAYES_OAUTH_ORIGIN +
      '/?screen=login&oauth=' +
      encodeURIComponent(String(providerId || '')) +
      '&returnTo=' +
      encodeURIComponent(ret)
    );
  }

  /* =========================================================================
   * 1. Script Tag Config Discovery
   * ========================================================================= */
  function readScriptConfig() {
    var cfg = {
      projectId: 'sofayes',
      appName: '沙发 SofaYes',
      appNameEn: 'SofaYes',
      domain: window.location.hostname || 'sofayes.com',
      firewallZone: '',
      authOrigin: DEFAULT_AUTH_ORIGIN,
      apiBase: '',
      termsUrl: 'https://sofayes.com/legal/terms',
      privacyUrl: 'https://sofayes.com/legal/privacy',
    };
    try {
      var cur = document.currentScript;
      var list = cur ? [cur] : [];
      var found = document.querySelectorAll('script[src*="matrix-qr-auth"],script[data-project-id]');
      for (var i = 0; i < found.length; i++) list.push(found[i]);
      for (var j = 0; j < list.length; j++) {
        var el = list[j];
        if (!el || !el.getAttribute) continue;
        var pid = el.getAttribute('data-project-id');
        var an = el.getAttribute('data-app-name');
        var ane = el.getAttribute('data-app-name-en');
        var dom = el.getAttribute('data-domain');
        var fw = el.getAttribute('data-firewall-zone');
        var ao = el.getAttribute('data-auth-origin');
        var ab = el.getAttribute('data-api-base');
        if (pid) cfg.projectId = pid.trim();
        if (an) cfg.appName = an.trim();
        if (ane) cfg.appNameEn = ane.trim();
        if (dom) cfg.domain = dom.trim();
        if (fw !== null && fw.trim()) cfg.firewallZone = fw.trim();
        if (ao) cfg.authOrigin = ao.trim().replace(/\/+$/, '');
        if (ab) cfg.apiBase = ab.trim().replace(/\/+$/, '');
        if (pid) break;
      }
    } catch (_) {}
    if (!cfg.apiBase) {
      cfg.apiBase = cfg.authOrigin + '/v1/qr';
    }
    return cfg;
  }

  var config = readScriptConfig();

  function getLocale() {
    if (typeof modalOverrides === 'object' && modalOverrides && modalOverrides.locale) {
      var ov = String(modalOverrides.locale).trim().toLowerCase();
      if (ov.indexOf('en') === 0) return 'en';
      if (ov.indexOf('zh') === 0) return 'zh';
    }
    var lang = (document.documentElement.lang || '').trim().toLowerCase();
    if (lang.indexOf('en') === 0) return 'en';
    if (lang.indexOf('zh') === 0) return 'zh';
    if (navigator.language && navigator.language.toLowerCase().indexOf('en') === 0) return 'en';
    return 'zh';
  }

  /* =========================================================================
   * 2. 100% Bilingual Locale-Strict Error Dictionary (Zero Raw English Leaks)
   * ========================================================================= */
  var ERROR_MESSAGES = {
    ERR_RATE_LIMITED: {
      zh: '请求过于频繁，请稍后再刷新重试',
      en: 'Too many requests. Please wait a moment and try again.',
    },
    ERR_QR_ORIGIN_FORBIDDEN: {
      zh: '当前来源站点未在沙发生态安全白名单内，已拒绝创建扫码会话',
      en: 'This origin is not in the authorized ShineMight matrix allowlist.',
    },
    ERR_MATRIX_PROJECT_NOT_FOUND: {
      zh: '未找到对应的沙发生态矩阵站点配置',
      en: 'The requested ShineMight matrix project was not found.',
    },
    ERR_QR_INVALID_REQUEST: {
      zh: '扫码认证请求参数无效，请刷新二维码重试',
      en: 'Invalid QR authentication request parameters. Please refresh.',
    },
    ERR_QR_POLL_FORBIDDEN: {
      zh: '轮询凭证校验失败，请重新生成二维码',
      en: 'Session poll secret check failed. Please generate a fresh QR code.',
    },
    ERR_QR_SESSION_NOT_FOUND: {
      zh: '二维码会话已失效或不存在，请刷新重试',
      en: 'QR session was not found or has been cleared. Please refresh.',
    },
    ERR_UNAUTHORIZED: {
      zh: '未授权访问，请先在沙发 App 登录有效账号',
      en: 'Unauthorized. Please sign in to SofaYes App first.',
    },
    ERR_FORBIDDEN: {
      zh: '当前操作未获安全授权，请刷新页面后重试',
      en: 'Access denied for this authentication action. Please refresh and retry.',
    },
    ERR_CONFLICT: {
      zh: '登录状态发生冲突，请刷新后重新发起',
      en: 'Authentication state conflict detected. Please refresh and try again.',
    },
    ERR_MOBILE_MASTER_TOKEN_REQUIRED: {
      zh: '请使用手机「沙发 App」主账号扫码授权，禁止使用站点令牌反向调用',
      en: 'SofaYes App primary account token is required to authorize QR sign-in.',
    },
    ERR_EDGE_UPSTREAM_UNREACHABLE: {
      zh: '边缘认证上游节点暂时不可达，请稍后刷新重试',
      en: 'Authentication edge upstream is temporarily unreachable. Please retry shortly.',
    },
    ERR_QR_SIGNATURE_INVALID: {
      zh: '二维码安全签名校验失败，请刷新二维码重试',
      en: 'QR code security signature verification failed. Please refresh.',
    },
    ERR_QR_EXPIRED: {
      zh: '二维码已过期，请点击刷新后重新使用沙发 App 扫码',
      en: 'QR code expired. Refresh and scan again with SofaYes App.',
    },
    ERR_QR_REVOKED: {
      zh: '本次扫码会话已被撤销，请刷新二维码重新登录',
      en: 'This QR session was revoked. Please refresh to generate a new code.',
    },
    ERR_QR_CONSUMED: {
      zh: '该二维码已被核销使用，请刷新后重新扫码',
      en: 'This QR code has already been used. Please refresh and scan again.',
    },
    ERR_QR_ALREADY_SCANNED: {
      zh: '该二维码已被其他沙发账号扫描锁定，请刷新二维码',
      en: 'This QR code was already scanned by another account. Please refresh.',
    },
    ERR_QR_INVALID_STATE: {
      zh: '当前二维码状态已变更，请刷新后重试',
      en: 'QR session state changed unexpectedly. Please refresh and retry.',
    },
    ERR_QR_SCANNER_MISMATCH: {
      zh: '仅限原扫码的沙发账号完成本次登录确认',
      en: 'Only the original scanning SofaYes account can confirm sign-in.',
    },
    ERR_QR_CHALLENGE_MISMATCH: {
      zh: '2 位安全确认数字不匹配，请在沙发 App 重新选择',
      en: '2-digit security code mismatch. Please retry in SofaYes App.',
    },
    ERR_QR_CHALLENGE_LOCKED: {
      zh: '安全数字连续输错 3 次，本次扫码登录已自动拒绝保护',
      en: 'Security code failed 3 times. Sign-in was denied for your protection.',
    },
    ERR_FIREWALL_ACK_REQUIRED: {
      zh: '请在沙发 App 勾选确认 BU-02 金融合规防火墙独立隔离声明',
      en: 'Please acknowledge the BU-02 Financial Compliance Firewall notice in SofaYes App.',
    },
    ERR_QR_AUTH_CODE_INVALID: {
      zh: '一次性扫码授权码无效，请重新扫码',
      en: 'One-time authorization code is invalid. Please scan again.',
    },
    ERR_QR_AUTH_CODE_EXPIRED: {
      zh: '扫码授权已超过 30 秒核销窗口，请重新扫码',
      en: 'Authorization code expired (30s window). Please scan again.',
    },
    ERR_QR_AUTH_CODE_CONSUMED: {
      zh: '该扫码授权码已被核销，禁止重放，请重新扫码',
      en: 'Authorization code has already been used. Please scan again.',
    },
    ERR_PKCE_MISMATCH: {
      zh: '安全密钥（PKCE）核验不匹配，请刷新二维码重新发起',
      en: 'PKCE security verification failed. Please refresh and try again.',
    },
    ERR_SESSION_NOT_FOUND: {
      zh: '未找到匹配的已授权设备会话，请重新登录',
      en: 'Authorized device session was not found. Please sign in again.',
    },
    ERR_ROUTE_NOT_FOUND: {
      zh: '当前认证服务暂不支持该接口路径，请稍后重试',
      en: 'Authentication endpoint is not available on this server.',
    },
    ERR_SECRET_MISCONFIGURED: {
      zh: '认证节点签名配置异常，已拒绝不安全降级，请稍后重试',
      en: 'Authentication node signing configuration is unavailable.',
    },
    ERR_TRANSPORT_DISCONNECTED: {
      zh: '实时状态连接中断，正在自动切换备用通道',
      en: 'Live status channel disconnected. Switching to fallback transport.',
    },
    ERR_OAUTH_INVALID_REDIRECT: {
      zh: '回调地址未在官方白名单中，请刷新后重试',
      en: 'Invalid OAuth callback URL. Please refresh and try again.',
    },
    ERR_OAUTH_SESSION_NOT_FOUND: {
      zh: '授权会话不存在或已失效，请重新发起登录',
      en: 'Authorization session not found. Please sign in again.',
    },
    ERR_OAUTH_EXPIRED: {
      zh: '授权请求已超时（5 分钟），请重新登录',
      en: 'Authorization request expired. Please try again.',
    },
    ERR_OAUTH_CODE_INVALID: {
      zh: '授权凭证校验失败，请重新登录',
      en: 'Authorization verification failed. Please sign in again.',
    },
    ERR_OAUTH_CODE_EXPIRED: {
      zh: '授权凭证已过期，请重新登录',
      en: 'Authorization code expired. Please sign in again.',
    },
    ERR_OAUTH_CODE_CONSUMED: {
      zh: '该授权链接已被使用，请重新登录',
      en: 'Authorization code already used. Please sign in again.',
    },
    ERR_OAUTH_STATE_MISMATCH: {
      zh: '登录状态校验不一致，请重新发起授权',
      en: 'OAuth state mismatch detected. Please sign in again.',
    },
    ERR_INTERNAL: {
      zh: '边缘认证服务临时繁忙，请点击刷新重试',
      en: 'Edge authentication service is temporarily busy. Please retry.',
    },
    ERR_NETWORK_UNAVAILABLE: {
      zh: '网络连接失败，无法连接沙发通行证边缘认证节点',
      en: 'Network unavailable. Could not reach ShineMight Pass authentication edge.',
    },
    ERR_CRYPTO_UNAVAILABLE: {
      zh: '当前浏览器不支持安全加密接口（WebCrypto），请使用 HTTPS 访问',
      en: 'WebCrypto is unavailable in this browser context. Please open over HTTPS.',
    },
    ERR_AUTO_REFRESH_LIMIT: {
      zh: '二维码长时间未被扫描，请点击下方按钮手动刷新',
      en: 'QR code timed out after auto-refreshes. Click below to refresh manually.',
    },
    ERR_USER_DENIED: {
      zh: '您已在沙发 App 中取消本次扫码登录',
      en: 'Sign-in request was canceled on your SofaYes App.',
    },
    ERR_INVALID_CONTACT: {
      zh: '请输入有效的邮箱地址或手机号码',
      en: 'Please enter a valid email address or phone number.',
    },
    ERR_METHOD_UNCONFIGURED: {
      zh: '该站点暂未开通此快捷渠道，请点击「扫码登录」一步直达',
      en: 'This shortcut is not enabled here yet. Use SofaYes App QR Sign-In instead.',
    },
  };

  function errorCodeFromHttpStatus(status, context) {
    var codeNum = Number(status);
    if (!isFinite(codeNum) || codeNum < 400) return 'ERR_INTERNAL';
    if (codeNum === 401) return 'ERR_UNAUTHORIZED';
    if (codeNum === 403) {
      if (context === 'create') return 'ERR_QR_ORIGIN_FORBIDDEN';
      if (context === 'poll' || context === 'exchange') return 'ERR_QR_POLL_FORBIDDEN';
      return 'ERR_FORBIDDEN';
    }
    if (codeNum === 404) {
      if (context === 'oauth') return 'ERR_OAUTH_SESSION_NOT_FOUND';
      if (context === 'poll' || context === 'exchange') return 'ERR_QR_SESSION_NOT_FOUND';
      return 'ERR_ROUTE_NOT_FOUND';
    }
    if (codeNum === 409) {
      return context === 'oauth' ? 'ERR_CONFLICT' : 'ERR_QR_INVALID_STATE';
    }
    if (codeNum === 410) {
      return context === 'oauth' ? 'ERR_OAUTH_EXPIRED' : 'ERR_QR_EXPIRED';
    }
    if (codeNum === 429) return 'ERR_RATE_LIMITED';
    if (codeNum === 502 || codeNum === 503 || codeNum === 504) return 'ERR_EDGE_UPSTREAM_UNREACHABLE';
    if (codeNum >= 500) return 'ERR_INTERNAL';
    return 'ERR_QR_INVALID_REQUEST';
  }

  function normalizeErrorCode(input, httpStatus, context) {
    var raw = '';
    if (input && typeof input === 'object') {
      raw = String(input.errorCode || input.code || input.message || '');
    } else if (input !== null && input !== undefined) {
      raw = String(input);
    }
    var trimmed = raw.trim();
    var upper = trimmed.toUpperCase();
    if (upper && ERROR_MESSAGES[upper]) return upper;
    if (upper === 'ERR_NETWORK') return 'ERR_NETWORK_UNAVAILABLE';
    if (
      /failed to fetch|networkerror|load failed|network request failed|fetch failed|econnrefused|etimedout|err_network|socket hang up/i.test(
        trimmed
      )
    ) {
      return 'ERR_NETWORK_UNAVAILABLE';
    }
    var httpMatch = trimmed.match(/\bHTTP\s*[:/\-]?\s*(\d{3})\b/i);
    if (httpMatch) {
      return errorCodeFromHttpStatus(Number(httpMatch[1]), context);
    }
    if (typeof httpStatus === 'number' && httpStatus >= 400) {
      return errorCodeFromHttpStatus(httpStatus, context);
    }
    return 'ERR_INTERNAL';
  }

  function mapError(code, locale, httpStatus, context) {
    var loc = locale === 'en' ? 'en' : 'zh';
    var key = normalizeErrorCode(code, httpStatus, context);
    var entry = ERROR_MESSAGES[key] || ERROR_MESSAGES.ERR_INTERNAL;
    return loc === 'en' ? entry.en : entry.zh;
  }

  function firewallLabel(zone, locale) {
    if (!zone) return '';
    var k = String(zone).trim().toUpperCase();
    var map = {
      FIREWALL_ZONE_A_EXCHANGE_MATCHING: {
        zh: 'BU-02 独立合规防火墙 · 交易所撮合舱',
        en: 'BU-02 Isolated Compliance Firewall · Exchange Matching',
      },
      FIREWALL_ZONE_B_STABLECOIN_MINT: {
        zh: 'BU-02 独立合规防火墙 · 稳定币发行舱',
        en: 'BU-02 Isolated Compliance Firewall · Stablecoin Protocol',
      },
      FIREWALL_ZONE_C_PAYMENT_GATEWAY: {
        zh: 'BU-02 独立合规防火墙 · 全球支付网关舱',
        en: 'BU-02 Isolated Compliance Firewall · Payment Gateway',
      },
      FIREWALL_ZONE_E_TREASURY_NETTING: {
        zh: 'BU-02 独立合规防火墙 · 财资清算通证舱',
        en: 'BU-02 Isolated Compliance Firewall · Treasury & Yield',
      },
    };
    var entry = map[k];
    if (entry) return locale === 'en' ? entry.en : entry.zh;
    return locale === 'en'
      ? 'BU-02 Isolated Financial Compliance Firewall'
      : 'BU-02 金融合规防火墙独立隔离舱';
  }

  /* =========================================================================
   * 3. Pure Vanilla JS ISO/IEC 18004 QR Code Generator (Byte Mode, V1-V12, ECC-M)
   * ========================================================================= */
  var QR_SPECS = [
    [1, 21, 26, 16, 10, 1, 16, 0, 0, 0, []],
    [2, 25, 44, 28, 16, 1, 28, 0, 0, 7, [6, 18]],
    [3, 29, 70, 44, 26, 1, 44, 0, 0, 7, [6, 22]],
    [4, 33, 100, 64, 18, 2, 32, 0, 0, 7, [6, 26]],
    [5, 37, 134, 86, 24, 2, 43, 0, 0, 7, [6, 30]],
    [6, 41, 172, 108, 16, 4, 27, 0, 0, 7, [6, 34]],
    [7, 45, 196, 124, 18, 4, 31, 0, 0, 0, [6, 22, 38]],
    [8, 49, 242, 154, 22, 2, 38, 2, 39, 0, [6, 24, 42]],
    [9, 53, 292, 182, 22, 3, 36, 2, 37, 0, [6, 26, 46]],
    [10, 57, 346, 216, 26, 4, 43, 1, 44, 0, [6, 28, 50]],
    [11, 61, 404, 254, 30, 1, 50, 4, 51, 0, [6, 30, 54]],
    [12, 65, 466, 290, 22, 6, 36, 2, 37, 0, [6, 32, 58]],
  ];

  var GF_EXP = new Uint8Array(512);
  var GF_LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsEcc(data, ecCount) {
    var gen = new Uint8Array([1]);
    for (var i = 0; i < ecCount; i++) {
      var next = new Uint8Array(gen.length + 1);
      var root = GF_EXP[i];
      for (var j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], root);
      }
      gen = next;
    }
    var rem = new Uint8Array(ecCount);
    for (var d = 0; d < data.length; d++) {
      var factor = data[d] ^ rem[0];
      for (var k = 0; k < ecCount - 1; k++) {
        rem[k] = rem[k + 1] ^ gfMul(gen[k + 1], factor);
      }
      rem[ecCount - 1] = gfMul(gen[ecCount], factor);
    }
    return rem;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var arr = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) arr.push(c);
      else if (c < 0x800) arr.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else arr.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return new Uint8Array(arr);
  }

  function encodeQrMatrix(text) {
    var bytes = utf8Bytes(text);
    var spec = null;
    for (var s = 0; s < QR_SPECS.length; s++) {
      var sp = QR_SPECS[s];
      var cb = sp[0] <= 9 ? 8 : 16;
      if (4 + cb + bytes.length * 8 <= sp[3] * 8) {
        spec = sp;
        break;
      }
    }
    if (!spec) throw new RangeError('QR payload too long');

    var ver = spec[0], size = spec[1], totalCw = spec[2], dataCw = spec[3];
    var ecPerBlock = spec[4], g1B = spec[5], g1D = spec[6], g2B = spec[7], g2D = spec[8];
    var remBits = spec[9], aligns = spec[10];

    var bits = [];
    function pushBits(v, n) {
      for (var i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
    }
    pushBits(4, 4);
    pushBits(bytes.length, ver <= 9 ? 8 : 16);
    for (var bi = 0; bi < bytes.length; bi++) pushBits(bytes[bi], 8);
    var maxBits = dataCw * 8;
    var tLen = Math.min(4, maxBits - bits.length);
    for (var ti = 0; ti < tLen; ti++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    var dcw = new Uint8Array(dataCw);
    var idx = 0;
    for (var k = 0; k < bits.length; k += 8) {
      var bval = 0;
      for (var m = 0; m < 8; m++) bval = (bval << 1) | bits[k + m];
      dcw[idx++] = bval;
    }
    var pt = 0;
    while (idx < dataCw) {
      dcw[idx++] = pt === 0 ? 0xec : 0x11;
      pt ^= 1;
    }

    var dBlocks = [], eBlocks = [], off = 0;
    for (var b1 = 0; b1 < g1B; b1++) {
      var sl1 = dcw.subarray(off, off + g1D);
      off += g1D;
      dBlocks.push(sl1);
      eBlocks.push(rsEcc(sl1, ecPerBlock));
    }
    for (var b2 = 0; b2 < g2B; b2++) {
      var sl2 = dcw.subarray(off, off + g2D);
      off += g2D;
      dBlocks.push(sl2);
      eBlocks.push(rsEcc(sl2, ecPerBlock));
    }

    var finalCw = new Uint8Array(totalCw);
    var fi = 0;
    var maxDLen = Math.max(g1D, g2D);
    for (var col = 0; col < maxDLen; col++) {
      for (var db = 0; db < dBlocks.length; db++) {
        if (col < dBlocks[db].length) finalCw[fi++] = dBlocks[db][col];
      }
    }
    for (var ec = 0; ec < ecPerBlock; ec++) {
      for (var eb = 0; eb < eBlocks.length; eb++) {
        finalCw[fi++] = eBlocks[eb][ec];
      }
    }

    var mods = [], isFn = [];
    for (var r = 0; r < size; r++) {
      mods[r] = new Array(size).fill(false);
      isFn[r] = new Array(size).fill(false);
    }
    function setFn(rr, cc, dark) {
      if (rr >= 0 && rr < size && cc >= 0 && cc < size) {
        mods[rr][cc] = dark;
        isFn[rr][cc] = true;
      }
    }
    for (var t = 0; t < size; t++) {
      setFn(6, t, t % 2 === 0);
      setFn(t, 6, t % 2 === 0);
    }
    function drawFinder(tr, lc) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var inO = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          var brd = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          var core = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFn(tr + dr, lc + dc, inO && (brd || core));
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (var ai = 0; ai < aligns.length; ai++) {
      for (var aj = 0; aj < aligns.length; aj++) {
        if ((ai === 0 && aj === 0) || (ai === 0 && aj === aligns.length - 1) || (ai === aligns.length - 1 && aj === 0)) continue;
        for (var dr2 = -2; dr2 <= 2; dr2++) {
          for (var dc2 = -2; dc2 <= 2; dc2++) {
            setFn(aligns[ai] + dr2, aligns[aj] + dc2, Math.max(Math.abs(dr2), Math.abs(dc2)) !== 1);
          }
        }
      }
    }

    function fmtBits(mask) {
      var data = mask & 7;
      var rem = data << 10;
      for (var i = 14; i >= 10; i--) if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
      return ((data << 10) | rem) ^ 0x5412;
    }
    function writeFmt(grid, mask) {
      var fb = fmtBits(mask);
      for (var i = 0; i <= 5; i++) {
        grid[8][i] = ((fb >>> (14 - i)) & 1) !== 0;
        isFn[8][i] = true;
      }
      grid[8][7] = ((fb >>> 8) & 1) !== 0; isFn[8][7] = true;
      grid[8][8] = ((fb >>> 7) & 1) !== 0; isFn[8][8] = true;
      grid[7][8] = ((fb >>> 6) & 1) !== 0; isFn[7][8] = true;
      for (var j = 9; j < 15; j++) {
        grid[14 - j][8] = ((fb >>> (14 - j)) & 1) !== 0;
        isFn[14 - j][8] = true;
      }
      for (var m2 = 0; m2 < 7; m2++) {
        grid[size - 1 - m2][8] = ((fb >>> (14 - m2)) & 1) !== 0;
        isFn[size - 1 - m2][8] = true;
      }
      for (var n2 = 7; n2 < 15; n2++) {
        grid[8][size - 15 + n2] = ((fb >>> (14 - n2)) & 1) !== 0;
        isFn[8][size - 15 + n2] = true;
      }
      grid[size - 8][8] = true;
      isFn[size - 8][8] = true;
    }
    writeFmt(mods, 0);

    if (ver >= 7) {
      var vr = ver << 12;
      for (var vi = 17; vi >= 12; vi--) if ((vr >>> vi) & 1) vr ^= 0x1f25 << (vi - 12);
      var vb = (ver << 12) | vr;
      for (var vk = 0; vk < 18; vk++) {
        var vd = ((vb >>> vk) & 1) !== 0;
        var a = size - 11 + (vk % 3);
        var b = Math.floor(vk / 3);
        setFn(b, a, vd);
        setFn(a, b, vd);
      }
    }

    var totalBits = finalCw.length * 8 + remBits;
    var bitIdx = 0;
    var up = true;
    for (var rc = size - 1; rc >= 1; rc -= 2) {
      if (rc === 6) rc = 5;
      for (var st = 0; st < size; st++) {
        var row = up ? size - 1 - st : st;
        for (var dc3 = 0; dc3 < 2; dc3++) {
          var cl = rc - dc3;
          if (isFn[row][cl]) continue;
          var dk = false;
          if (bitIdx < finalCw.length * 8) {
            dk = ((finalCw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
          }
          mods[row][cl] = dk;
          if (bitIdx < totalBits) bitIdx++;
        }
      }
      up = !up;
    }

    function mCond(mk, rr, cc) {
      switch (mk) {
        case 0: return (rr + cc) % 2 === 0;
        case 1: return rr % 2 === 0;
        case 2: return cc % 3 === 0;
        case 3: return (rr + cc) % 3 === 0;
        case 4: return (Math.floor(rr / 2) + Math.floor(cc / 3)) % 2 === 0;
        case 5: return ((rr * cc) % 2) + ((rr * cc) % 3) === 0;
        case 6: return (((rr * cc) % 2) + ((rr * cc) % 3)) % 2 === 0;
        case 7: return (((rr + cc) % 2) + ((rr * cc) % 3)) % 2 === 0;
        default: return false;
      }
    }

    function score(g) {
      var pen = 0, dark = 0;
      for (var r1 = 0; r1 < size; r1++) {
        var rc0 = g[r1][0], rl = 1;
        for (var c1 = 1; c1 < size; c1++) {
          if (g[r1][c1] === rc0) rl++;
          else { if (rl >= 5) pen += 3 + (rl - 5); rc0 = g[r1][c1]; rl = 1; }
        }
        if (rl >= 5) pen += 3 + (rl - 5);
      }
      for (var c2 = 0; c2 < size; c2++) {
        var cc0 = g[0][c2], cl2 = 1;
        for (var r2 = 1; r2 < size; r2++) {
          if (g[r2][c2] === cc0) cl2++;
          else { if (cl2 >= 5) pen += 3 + (cl2 - 5); cc0 = g[r2][c2]; cl2 = 1; }
        }
        if (cl2 >= 5) pen += 3 + (cl2 - 5);
      }
      for (var r3 = 0; r3 < size - 1; r3++) {
        for (var c3 = 0; c3 < size - 1; c3++) {
          var v = g[r3][c3];
          if (v === g[r3][c3 + 1] && v === g[r3 + 1][c3] && v === g[r3 + 1][c3 + 1]) pen += 3;
        }
      }
      for (var r4 = 0; r4 < size; r4++) {
        for (var c4 = 0; c4 < size; c4++) if (g[r4][c4]) dark++;
      }
      pen += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
      return pen;
    }

    var bestG = null, bestP = 1e9;
    for (var mk = 0; mk < 8; mk++) {
      var cand = new Array(size);
      for (var rr = 0; rr < size; rr++) {
        cand[rr] = mods[rr].slice();
        for (var cc = 0; cc < size; cc++) {
          if (!isFn[rr][cc] && mCond(mk, rr, cc)) cand[rr][cc] = !cand[rr][cc];
        }
      }
      writeFmt(cand, mk);
      var sc = score(cand);
      if (sc < bestP) { bestP = sc; bestG = cand; }
    }

    return { version: ver, size: size, modules: bestG };
  }

  function encodeQrToSvg(text, px) {
    var mat = encodeQrMatrix(text);
    var margin = 4;
    var view = mat.size + margin * 2;
    var parts = [];
    for (var r = 0; r < mat.size; r++) {
      var row = mat.modules[r];
      var c = 0;
      while (c < mat.size) {
        if (!row[c]) { c++; continue; }
        var run = 1;
        while (c + run < mat.size && row[c + run]) run++;
        parts.push('M' + (c + margin) + ',' + (r + margin) + 'h' + run + 'v1h-' + run + 'z');
        c += run;
      }
    }
    var bs = Math.max(5, Math.round(mat.size * 0.145));
    var bp = (view - bs) / 2;
    var pad = 0.7;
    var cx = view / 2, cy = view / 2, rad = bs * 0.24;
    var emblem =
      '<rect x="' + (bp - pad).toFixed(2) + '" y="' + (bp - pad).toFixed(2) +
      '" width="' + (bs + pad * 2).toFixed(2) + '" height="' + (bs + pad * 2).toFixed(2) +
      '" rx="' + (rad + 0.45).toFixed(2) + '" fill="#FFFFFF"/>' +
      '<rect x="' + bp.toFixed(2) + '" y="' + bp.toFixed(2) +
      '" width="' + bs.toFixed(2) + '" height="' + bs.toFixed(2) +
      '" rx="' + rad.toFixed(2) + '" fill="#141416"/>' +
      '<path d="M' + (cx - bs * 0.24).toFixed(2) + ',' + (cy - bs * 0.08).toFixed(2) +
      'c0,-' + (bs * 0.18).toFixed(2) + ' ' + (bs * 0.48).toFixed(2) + ',-' + (bs * 0.18).toFixed(2) +
      ' ' + (bs * 0.48).toFixed(2) + ',0v' + (bs * 0.18).toFixed(2) + 'h-' + (bs * 0.48).toFixed(2) +
      'z" fill="#FFFFFF"/>' +
      '<rect x="' + (cx - bs * 0.28).toFixed(2) + '" y="' + (cy + bs * 0.08).toFixed(2) +
      '" width="' + (bs * 0.56).toFixed(2) + '" height="' + (bs * 0.13).toFixed(2) +
      '" rx="' + (bs * 0.06).toFixed(2) + '" fill="#10B981"/>';

    var dim = px || 204;
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + view + ' ' + view +
      '" width="' + dim + '" height="' + dim + '" shape-rendering="crispEdges" style="display:block;width:100%;height:100%;background:#FFFFFF;filter:none;">' +
      '<rect width="' + view + '" height="' + view + '" fill="#FFFFFF"/>' +
      '<path d="' + parts.join('') + '" fill="#090A0F"/>' +
      emblem + '</svg>'
    );
  }

  /* =========================================================================
   * 4. PKCE S256 & Session Storage Helpers
   * ========================================================================= */
  function b64url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function generatePkce() {
    if (!window.crypto || !window.crypto.subtle || !window.crypto.getRandomValues) {
      return Promise.reject(new Error('ERR_CRYPTO_UNAVAILABLE'));
    }
    var rand = new Uint8Array(32);
    window.crypto.getRandomValues(rand);
    var verifier = b64url(rand);
    return window.crypto.subtle
      .digest('SHA-256', utf8Bytes(verifier))
      .then(function (digest) {
        return {
          codeVerifier: verifier,
          codeChallenge: b64url(new Uint8Array(digest)),
          codeChallengeMethod: 'S256',
        };
      });
  }

  var LAST_USER_PREFIX = 'sm_matrix_pass_last_user_';
  var OAUTH_PKCE_PREFIX = 'sm_oauth_pkce_';
  var OAUTH_PKCE_ACTIVE_KEY = 'sm_oauth_pkce_active';

  function storageKey(pid) {
    return STORAGE_PREFIX + String(pid || config.projectId || 'sofayes').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  }

  function lastUserKey(pid) {
    return LAST_USER_PREFIX + String(pid || config.projectId || 'sofayes').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  }

  function getLastUser(pid) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      var raw = window.localStorage.getItem(lastUserKey(pid));
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && (parsed.displayName || parsed.handle || parsed.id) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveLastUser(pid, profile) {
    try {
      if (!profile || typeof window === 'undefined' || !window.localStorage) return;
      var record = {
        id: profile.id || profile.sub || profile.unionId || '',
        unionId: profile.unionId || '',
        handle: profile.handle || '',
        displayName: profile.displayName || profile.handle || '',
        avatar: profile.avatar || '',
        updatedAt: Date.now(),
      };
      if (!record.displayName && !record.handle && !record.id) return;
      window.localStorage.setItem(lastUserKey(pid), JSON.stringify(record));
    } catch (_) {}
  }

  function clearLastUser(pid) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(lastUserKey(pid));
      }
    } catch (_) {}
  }

  function getSession(pid) {
    try {
      var raw = window.localStorage.getItem(storageKey(pid));
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.accessToken && parsed.profile ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession(session) {
    try {
      window.localStorage.setItem(storageKey(session.projectId), JSON.stringify(session));
      if (session && session.profile) saveLastUser(session.projectId, session.profile);
    } catch (_) {}
  }

  var authListeners = [];
  function notifyAuthChange(session) {
    for (var i = 0; i < authListeners.length; i++) {
      try { authListeners[i](session); } catch (_) {}
    }
  }

  function logout(pid) {
    try { window.localStorage.removeItem(storageKey(pid)); } catch (_) {}
    notifyAuthChange(null);
  }

  var oauthUiState = {
    agreeChecked: false,
    showAgreeModal: false,
    pendingAction: null,
    notice: '',
    submitting: false,
  };

  function toBase64Url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    var b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function randomUrlSafe(byteCount) {
    var arr = new Uint8Array(byteCount || 32);
    if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return toBase64Url(arr);
  }

  function generateOAuthPkcePair() {
    var verifier = randomUrlSafe(32);
    if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle && typeof TextEncoder === 'function') {
      var encoded = new TextEncoder().encode(verifier);
      return window.crypto.subtle.digest('SHA-256', encoded).then(function (buf) {
        return { codeVerifier: verifier, codeChallenge: toBase64Url(new Uint8Array(buf)), method: 'S256' };
      });
    }
    if (typeof require === 'function') {
      try {
        var nodeCrypto = require('crypto');
        var ch = nodeCrypto.createHash('sha256').update(verifier).digest('base64url');
        return Promise.resolve({ codeVerifier: verifier, codeChallenge: ch, method: 'S256' });
      } catch (_) {}
    }
    return Promise.resolve({ codeVerifier: verifier, codeChallenge: verifier, method: 'plain' });
  }

  function formatOAuthError(code, isEn, httpStatus) {
    return mapError(code, isEn ? 'en' : 'zh', httpStatus, 'oauth');
  }

  function safeSetSessionStorage(k, val) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(k, val);
      }
    } catch (_) {}
  }

  function safeGetSessionStorage(k) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        return window.sessionStorage.getItem(k);
      }
    } catch (_) {}
    return null;
  }

  function safeRemoveSessionStorage(k) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(k);
      }
    } catch (_) {}
  }

  function ensureOverlayUi(id) {
    if (typeof document === 'undefined' || !document.body) return null;
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      document.body.appendChild(el);
    }
    return el;
  }

  function showHudOverlay(text) {
    var el = ensureOverlayUi('sm-oauth-hud');
    if (!el) return;
    el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,0.64);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);color-scheme:dark;overscroll-behavior:none;box-sizing:border-box;';
    el.innerHTML = '<div style="min-width:136px;max-width:calc(100vw - 40px);padding:18px 22px;border-radius:16px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);display:flex;flex-direction:column;align-items:center;gap:10px;color:#FFFFFF;font-size:13px;line-height:1.45;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;box-sizing:border-box;"><div style="width:24px;height:24px;border-radius:999px;border:2.5px solid rgba(255,255,255,0.18);border-top-color:#00DC6D;animation:sm-spin .8s linear infinite;"></div><div>' + escapeHtml(text) + '</div></div><style>@keyframes sm-spin{to{transform:rotate(360deg)}}</style>';
  }

  function hideHudOverlay() {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('sm-oauth-hud');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function showToastOverlay(text) {
    var el = ensureOverlayUi('sm-oauth-toast');
    if (!el) return;
    el.style.cssText = 'position:fixed;left:50%;top:max(56px,calc(env(safe-area-inset-top,0px) + 16px));transform:translateX(-50%);z-index:2147483647;max-width:calc(100vw - 32px);padding:10px 18px;border-radius:14px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;color-scheme:dark;font-size:13px;font-weight:500;line-height:1.45;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,0.52);box-sizing:border-box;word-break:break-word;';
    el.textContent = text;
    setTimeout(function () {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }, 2600);
  }

  function currentCleanRedirectUri() {
    try {
      var u = new URL(window.location.href);
      u.searchParams.delete('sm_oauth_code');
      u.searchParams.delete('sm_oauth_token');
      u.searchParams.delete('sm_oauth_state');
      u.searchParams.delete('sm_oauth_error');
      return u.toString();
    } catch (_) {
      return typeof window !== 'undefined' && window.location ? String(window.location.href || '') : '';
    }
  }

  function startSofaYesOAuth(intent) {
    var cfg = effectiveConfig();
    var loc = getLocale();
    var isEn = loc === 'en';
    if (oauthUiState.submitting) return Promise.resolve({ ok: false });
    oauthUiState.submitting = true;
    oauthUiState.notice = isEn ? 'Connecting to SofaYes...' : '正在前往 沙发 SofaYes 授权...';
    try { renderModal(); } catch (_) {}

    var state = randomUrlSafe(24);
    var redirectUri = currentCleanRedirectUri();
    return generateOAuthPkcePair().then(function (pkce) {
      var authOrigin = String(cfg.authOrigin || 'https://auth.shinemight.com').replace(/\/+$/, '');
      return fetch(authOrigin + '/v1/oauth/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SM-Locale': loc },
        body: JSON.stringify({
          projectId: cfg.projectId,
          redirectUri: redirectUri,
          state: state,
          codeChallenge: pkce.codeChallenge,
          codeChallengeMethod: pkce.method,
        }),
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { ok: res.ok && data && data.success, status: res.status, data: data };
        });
      }).then(function (resp) {
        oauthUiState.submitting = false;
        if (!resp.ok) {
          var code = normalizeErrorCode((resp.data && resp.data.errorCode) || null, resp.status, 'oauth');
          oauthUiState.notice = formatOAuthError(code, isEn, resp.status);
          try { renderModal(); } catch (_) {}
          return { ok: false, errorCode: code };
        }
        var record = JSON.stringify({
          projectId: cfg.projectId,
          authOrigin: authOrigin,
          authorizeToken: resp.data.authorizeToken,
          state: state,
          codeVerifier: pkce.codeVerifier,
          intent: intent === 'register' ? 'register' : 'login',
          createdAt: Date.now(),
        });
        safeSetSessionStorage(OAUTH_PKCE_PREFIX + cfg.projectId, record);
        safeSetSessionStorage(OAUTH_PKCE_ACTIVE_KEY, record);
        var targetUrl = intent === 'register' && resp.data.registerUrl
          ? resp.data.registerUrl
          : resp.data.authorizeUrl;
        if (typeof window !== 'undefined' && typeof window.__SM_TEST_OAUTH_REDIRECT__ === 'function') {
          window.__SM_TEST_OAUTH_REDIRECT__(targetUrl, resp.data);
        } else if (typeof window !== 'undefined' && window.location && typeof window.location.assign === 'function') {
          window.location.assign(targetUrl);
        }
        return { ok: true, authorizeUrl: targetUrl, authorizeToken: resp.data.authorizeToken };
      });
    }).catch(function (err) {
      oauthUiState.submitting = false;
      var code = normalizeErrorCode(err, 0, 'oauth');
      if (code === 'ERR_INTERNAL') code = 'ERR_NETWORK_UNAVAILABLE';
      oauthUiState.notice = formatOAuthError(code, isEn);
      try { renderModal(); } catch (_) {}
      return { ok: false, errorCode: code };
    });
  }

  function handleOAuthReturnCallback() {
    try {
      if (typeof window === 'undefined' || !window.location || typeof window.location.search !== 'string') return;
      var sp = new URLSearchParams(window.location.search);
      var oauthErr = sp.get('sm_oauth_error');
      var oauthCode = sp.get('sm_oauth_code');
      var oauthToken = sp.get('sm_oauth_token');
      var oauthState = sp.get('sm_oauth_state');
      if (!oauthErr && (!oauthCode || !oauthToken)) return;

      var loc = getLocale();
      var isEn = loc === 'en';
      if (window.history && typeof window.history.replaceState === 'function') {
        try {
          window.history.replaceState({}, document.title || '', currentCleanRedirectUri());
        } catch (_) {}
      }

      var cfg = effectiveConfig();
      var rawStored = safeGetSessionStorage(OAUTH_PKCE_PREFIX + cfg.projectId) || safeGetSessionStorage(OAUTH_PKCE_ACTIVE_KEY);
      var stored = null;
      try { stored = rawStored ? JSON.parse(rawStored) : null; } catch (_) {}
      safeRemoveSessionStorage(OAUTH_PKCE_PREFIX + cfg.projectId);
      safeRemoveSessionStorage(OAUTH_PKCE_ACTIVE_KEY);

      if (oauthErr) {
        showToastOverlay(formatOAuthError(oauthErr, isEn));
        return;
      }

      if (!stored || !stored.codeVerifier || !stored.state || stored.state !== oauthState || (stored.authorizeToken && stored.authorizeToken !== oauthToken)) {
        showToastOverlay(formatOAuthError('ERR_OAUTH_STATE_MISMATCH', isEn));
        return;
      }

      showHudOverlay(isEn ? 'Signing in...' : '正在登录...');
      var authOrigin = String((stored && stored.authOrigin) || cfg.authOrigin || 'https://auth.shinemight.com').replace(/\/+$/, '');
      fetch(authOrigin + '/v1/oauth/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SM-Locale': loc },
        body: JSON.stringify({
          authorizeToken: oauthToken,
          authCode: oauthCode,
          codeVerifier: stored.codeVerifier,
        }),
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          return { ok: res.ok && body && body.success && body.accessToken, status: res.status, body: body };
        });
      }).then(function (resp) {
        hideHudOverlay();
        if (!resp.ok) {
          var code = normalizeErrorCode((resp.body && resp.body.errorCode) || null, resp.status, 'oauth');
          showToastOverlay(formatOAuthError(code, isEn, resp.status));
          return;
        }
        var data = resp.body;
        var session = {
          protocolVersion: data.protocolVersion || '2.0',
          tokenType: data.tokenType || 'Bearer',
          expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : 900,
          issuedAt: Date.now(),
          projectId: data.projectId || cfg.projectId,
          clientId: data.clientId || '',
          aud: data.aud || data.clientId || '',
          domain: data.domain || cfg.domain,
          firewallZone: data.firewallZone !== undefined ? data.firewallZone : cfg.firewallZone,
          unionId: data.unionId || (data.profile && data.profile.unionId) || '',
          scopes: Array.isArray(data.scopes) ? data.scopes : ['openid', 'unionid'],
          jti: data.jti || '',
          idToken: data.idToken || '',
          accessToken: data.accessToken,
          refreshToken: data.refreshToken || '',
          profile: data.profile || {},
        };
        saveSession(session);
        notifyAuthChange(session);
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('shinemight:auth-success', {
            detail: { projectId: session.projectId, session: session, source: 'sofayes-oauth' },
          }));
        }
      }).catch(function (err) {
        hideHudOverlay();
        var code = normalizeErrorCode(err, 0, 'oauth');
        if (code === 'ERR_INTERNAL') code = 'ERR_NETWORK_UNAVAILABLE';
        showToastOverlay(formatOAuthError(code, isEn));
      });
    } catch (_) {}
  }

  var oauthCaptureBound = false;
  function ensureOAuthCaptureGate() {
    if (oauthCaptureBound || typeof document === 'undefined' || !document.addEventListener) return;
    oauthCaptureBound = true;
    document.addEventListener('click', function (ev) {
      var path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      var target = null;
      var inMethods = false;
      var shadowRootRef = null;
      for (var i = 0; i < path.length; i++) {
        var node = path[i];
        if (!node) continue;
        if (!shadowRootRef && typeof node.querySelector === 'function' && node.nodeType === 11) {
          shadowRootRef = node;
        }
        if (!shadowRootRef && node.shadowRoot && typeof node.shadowRoot.querySelector === 'function') {
          shadowRootRef = node.shadowRoot;
        }
        if (typeof node.getAttribute === 'function') {
          if (!target && (node.hasAttribute('data-oauth-act') || node.hasAttribute('data-act'))) {
            target = node;
          }
          if (node.getAttribute('data-sm-methods-view') === '1') {
            inMethods = true;
          }
        }
        if (inMethods && target && shadowRootRef) break;
      }
      if (!inMethods || !target) return;

      var oauthAct = target.getAttribute('data-oauth-act');
      var legacyAct = target.getAttribute('data-act');
      var cfg = effectiveConfig();

      if (oauthAct === 'agree-box') {
        for (var ai = 0; ai < path.length; ai++) {
          var aNode = path[ai];
          if (aNode === target) break;
          if (aNode && aNode.tagName === 'A') return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        oauthUiState.agreeChecked = !oauthUiState.agreeChecked;
        oauthUiState.notice = '';
        renderModal();
        return;
      }
      if (oauthAct === 'agree-cancel') {
        ev.preventDefault();
        ev.stopPropagation();
        oauthUiState.showAgreeModal = false;
        oauthUiState.pendingAction = null;
        renderModal();
        return;
      }
      if (oauthAct === 'agree-confirm') {
        ev.preventDefault();
        ev.stopPropagation();
        oauthUiState.agreeChecked = true;
        oauthUiState.showAgreeModal = false;
        oauthUiState.notice = '';
        var pending = oauthUiState.pendingAction;
        oauthUiState.pendingAction = null;
        renderModal();
        if (typeof pending === 'function') pending(shadowRootRef);
        return;
      }
      if (oauthAct === 'clear-last-user') {
        ev.preventDefault();
        ev.stopPropagation();
        clearLastUser(cfg.projectId);
        renderModal();
        return;
      }

      if (oauthAct === 'login' || oauthAct === 'register') {
        ev.preventDefault();
        ev.stopPropagation();
        if (!oauthUiState.agreeChecked) {
          oauthUiState.pendingAction = function () { startSofaYesOAuth(oauthAct); };
          oauthUiState.showAgreeModal = true;
          renderModal();
          return;
        }
        startSofaYesOAuth(oauthAct);
        return;
      }

      if (legacyAct && !oauthUiState.agreeChecked) {
        var prov = target.getAttribute('data-provider');
        var sel = '[data-act="' + legacyAct + '"]' + (prov ? '[data-provider="' + prov + '"]' : '');
        ev.preventDefault();
        ev.stopPropagation();
        oauthUiState.pendingAction = function (root) {
          setTimeout(function () {
            var docHost =
              typeof document !== 'undefined' && typeof document.getElementById === 'function'
                ? document.getElementById('sm-matrix-auth-host')
                : null;
            var qRoot =
              root ||
              shadow ||
              (hostEl && hostEl.shadowRoot) ||
              (docHost && docHost.shadowRoot) ||
              (typeof document !== 'undefined' ? document : null);
            var replayEl = qRoot && qRoot.querySelector ? qRoot.querySelector(sel) : null;
            if (replayEl && typeof replayEl.click === 'function') replayEl.click();
          }, 0);
        };
        oauthUiState.showAgreeModal = true;
        renderModal();
      }
    }, true);
  }
  ensureOAuthCaptureGate();
  setTimeout(handleOAuthReturnCallback, 0);

  /* =========================================================================
   * 5. Dreamina Obsidian Modal UI (Isolated Shadow DOM) + v2 QR State Engine
   * ========================================================================= */
  var hostEl = null;
  var shadow = null;
  var modalOpen = false;
  var currentView = 'methods';
  var activeRunId = 0;
  var pollSecret = null;
  var codeVerifier = null;
  var activeWs = null;
  var activeEs = null;
  var activeAbort = null;
  var pollTimer = null;
  var wsPingTimer = null;
  var countdownTimer = null;
  var lastVersion = 0;
  var lastStatus = 'PENDING';
  var exchangingCode = null;
  var inlineMessage = '';
  var pendingFirewallOAuth = null;
  var modalOverrides = {};

  var qrState = {
    state: 'LOADING',
    qrToken: null,
    qrSvg: '',
    expiresAtMs: null,
    confirmExpiresAtMs: null,
    secondsRemaining: QR_UNSCANNED_TTL_SEC,
    autoRefreshCount: 0,
    maxAutoRefresh: MAX_AUTO_REFRESH,
    challengeDisplayCode: null,
    firewallZone: config.firewallZone || '',
    scanner: null,
    errorCode: null,
  };

  function teardownQr() {
    activeRunId++;
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    if (wsPingTimer) { clearInterval(wsPingTimer); wsPingTimer = null; }
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    if (activeWs) {
      try { activeWs.onopen = activeWs.onmessage = activeWs.onerror = activeWs.onclose = null; activeWs.close(); } catch (_) {}
      activeWs = null;
    }
    if (activeEs) {
      try { activeEs.close(); } catch (_) {}
      activeEs = null;
    }
    if (activeAbort) {
      try { activeAbort.abort(); } catch (_) {}
      activeAbort = null;
    }
    pollSecret = null;
    codeVerifier = null;
    exchangingCode = null;
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function effectiveConfig() {
    var apiBase = modalOverrides.apiBase || config.apiBase;
    var authBase = modalOverrides.authOrigin || 'https://auth.shinemight.com';
    if (modalOverrides.authOrigin && !modalOverrides.apiBase) {
      authBase = String(modalOverrides.authOrigin).replace(/\/+$/, '');
      apiBase = authBase + '/v1/qr';
    } else if (apiBase) {
      authBase = String(apiBase).replace(/\/v1\/qr\/?$/i, '').replace(/\/+$/, '');
    }
    return {
      projectId: modalOverrides.projectId || config.projectId,
      appName: modalOverrides.appName || config.appName,
      appNameEn: modalOverrides.appNameEn || config.appNameEn || config.appName,
      domain: modalOverrides.domain || config.domain,
      firewallZone: modalOverrides.firewallZone !== undefined ? modalOverrides.firewallZone : config.firewallZone,
      apiBase: apiBase,
      authOrigin: authBase,
      termsUrl: modalOverrides.termsUrl || config.termsUrl,
      privacyUrl: modalOverrides.privacyUrl || config.privacyUrl,
    };
  }

  var SHADOW_CSS = [
    ':host{all:initial;color-scheme:dark;color:#FFFFFF;font-size:14px;line-height:1.45;text-align:left;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue",sans-serif;}',
    '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue",sans-serif;}',
    'input,textarea{user-select:text;-webkit-user-select:text;-webkit-touch-callout:default;}',
    '.backdrop{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,0.74);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);color-scheme:dark;overscroll-behavior:none;animation:smFade .18s cubic-bezier(.22,1,.36,1) both;}',
    '.card{position:relative;width:100%;max-width:392px;min-height:460px;max-height:calc(100dvh - 32px);display:flex;flex-direction:column;background:#141416;color:#FFFFFF;color-scheme:dark;border:1px solid rgba(255,255,255,0.08);border-radius:22px;padding:24px 24px max(20px,env(safe-area-inset-bottom));box-shadow:0 24px 64px rgba(0,0,0,0.72);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:none;-ms-overflow-style:none;animation:smCard .32s cubic-bezier(.22,1.15,.36,1) both;}',
    '.card::-webkit-scrollbar{display:none;}',
    '.grabber{display:none;width:36px;height:4px;border-radius:9999px;background:rgba(255,255,255,0.2);margin:-8px auto 12px;flex-shrink:0;}',
    '@media (max-width:767px){.backdrop{align-items:flex-end;padding:0;}.card{max-width:100%;width:100%;min-height:auto;max-height:calc(100dvh - max(16px,env(safe-area-inset-top)));border-radius:24px 24px 0 0;border-left:none;border-right:none;border-bottom:none;padding:20px 20px max(20px,env(safe-area-inset-bottom));animation:smSheet .34s cubic-bezier(.22,1.12,.36,1) both;}.grabber{display:block;}}',
    '.topbar{display:flex;align-items:center;justify-content:space-between;min-height:32px;gap:8px;flex-shrink:0;}',
    '.brand{display:flex;align-items:center;gap:8px;min-width:0;font-size:14px;font-weight:600;letter-spacing:-0.01em;color:#FFFFFF;}',
    '.brand span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.back-btn{display:inline-flex;align-items:center;gap:6px;margin-left:-8px;padding:6px 8px;border:none;border-radius:10px;background:transparent;color:#A1A1AA;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:color .15s,background .15s;}',
    '.back-btn:hover{color:#FFFFFF;background:rgba(255,255,255,0.06);}',
    '.close-btn{width:32px;height:32px;margin-right:-6px;border:none;border-radius:9999px;background:transparent;color:#A1A1AA;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:color .15s,background .15s;}',
    '.close-btn:hover{color:#FFFFFF;background:rgba(255,255,255,0.08);}',
    '.fw-badge{margin-top:12px;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:10px;background:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.22);color:#FDE68A;font-size:11.5px;line-height:1.35;min-width:0;}',
    '.fw-badge span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.view{display:flex;flex-direction:column;flex:1;min-width:0;animation:smView .26s cubic-bezier(.22,1.12,.36,1) both;}',
    '.title{margin:28px 0 18px;font-size:20px;font-weight:600;letter-spacing:-0.015em;color:#FFFFFF;line-height:1.25;text-align:left;width:100%;}',
    '.title.tight{margin-top:18px;}',
    '.pill-primary,.pill-secondary{position:relative;width:100%;height:46px;padding:0 16px;border-radius:12px;font-size:14px;font-weight:500;display:flex;align-items:center;justify-content:center;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background .15s,transform .14s,border-color .15s;}',
    '.pill-primary{background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;}',
    '.pill-primary:hover{background:#28282D;}',
    '.pill-secondary{margin-top:12px;background:transparent;border:1px solid rgba(255,255,255,0.14);color:#FFFFFF;}',
    '.pill-secondary:hover{background:rgba(255,255,255,0.05);}',
    '.pill-primary:active,.pill-secondary:active{transform:scale(0.985);}',
    '.pill-ico{position:absolute;left:16px;display:flex;align-items:center;}',
    '.icon-row{position:relative;margin-top:48px;display:flex;align-items:center;justify-content:center;gap:10px;}',
    '.ico-btn{width:42px;height:42px;border-radius:10px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:center;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background .15s,transform .14s;}',
    '.ico-btn:hover{background:#28282D;}',
    '.ico-btn:active{transform:scale(0.95);}',
    '.ico-more{height:42px;padding:0 11px;border-radius:10px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background .15s,transform .14s;}',
    '.ico-more:hover{background:#28282D;}',
    '.ico-more:active{transform:scale(0.95);}',
    '.qr-wrap{position:relative;flex-shrink:0;}',
    '.qr-tip-wrap{position:absolute;bottom:calc(100% + 10px);left:50%;transform:translateX(-50%);z-index:2;}',
    '.qr-tip{position:relative;padding:6px 12px;border-radius:8px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:11.5px;font-weight:500;white-space:nowrap;flex-shrink:0;cursor:pointer;box-shadow:0 10px 28px rgba(0,0,0,0.52);animation:smFloat 2.8s ease-in-out infinite;}',
    '.qr-tip:hover{background:#28282D;}',
    '.qr-tip::after{content:"";position:absolute;bottom:-5px;left:50%;width:9px;height:9px;background:#1C1C1E;border-right:1px solid rgba(255,255,255,0.08);border-bottom:1px solid rgba(255,255,255,0.08);transform:translateX(-50%) rotate(45deg);}',
    '.prov-head{margin:18px 0 14px;text-align:left;}',
    '.prov-head-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}',
    '.prov-head h2{margin:0;font-size:19px;font-weight:600;letter-spacing:-0.015em;color:#FFFFFF;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prov-count{padding:2px 8px;border-radius:9999px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#A1A1AA;font-size:11px;font-weight:500;white-space:nowrap;flex-shrink:0;}',
    '.prov-head p{margin:4px 0 0;font-size:12px;color:#A1A1AA;line-height:1.45;}',
    '.prov-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-height:336px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:none;-ms-overflow-style:none;}',
    '.prov-grid::-webkit-scrollbar{display:none;}',
    '.prov-tile{min-width:0;height:42px;padding:0 11px;border-radius:11px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:13px;font-weight:500;display:flex;align-items:center;justify-content:flex-start;gap:9px;cursor:pointer;white-space:nowrap;flex-shrink:0;overflow:hidden;transition:background .15s,transform .14s,border-color .15s;}',
    '.prov-tile:hover{background:#28282D;}',
    '.prov-tile:active{transform:scale(0.975);}',
    '.prov-tile.span2{grid-column:span 2;justify-content:center;background:rgba(16,185,129,0.12);border-color:rgba(52,211,153,0.28);}',
    '.prov-tile.span2:hover{background:rgba(16,185,129,0.2);}',
    '.prov-tile span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.fw-oauth-box{margin-top:14px;width:100%;padding:12px;border-radius:12px;background:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.25);color:#FEF3C7;font-size:12px;line-height:1.5;text-align:left;}',
    '.fw-oauth-box p{margin:0;}',
    '.fw-oauth-actions{margin-top:10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
    '.fw-btn-qr,.fw-btn-go{height:36px;padding:0 10px;border-radius:9px;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;transition:background .15s;}',
    '.fw-btn-qr{background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;}',
    '.fw-btn-qr:hover{background:#28282D;}',
    '.fw-btn-go{background:rgba(251,191,36,0.16);border:1px solid rgba(252,211,77,0.32);color:#FEF3C7;}',
    '.fw-btn-go:hover{background:rgba(251,191,36,0.26);}',
    '.notice{margin-top:14px;width:100%;padding:9px 12px;border-radius:10px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:12px;line-height:1.5;text-align:left;}',
    '.legal{margin-top:20px;font-size:11.5px;line-height:1.58;color:#A1A1AA;text-align:left;}',
    '.legal a{color:#4DA3FF;text-decoration:none;}',
    '.legal a:hover{text-decoration:underline;}',
    '.footer{margin-top:auto;padding-top:22px;display:flex;align-items:center;justify-content:center;gap:6px;font-size:12px;font-weight:500;color:#A1A1AA;flex-shrink:0;}',
    '.sub-title{margin:18px 0 4px;font-size:19px;font-weight:600;letter-spacing:-0.015em;color:#FFFFFF;}',
    '.sub-desc{margin:0 0 18px;font-size:12px;color:#A1A1AA;line-height:1.45;}',
    '.input{width:100%;height:46px;padding:0 14px;border-radius:12px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.12);color:#FFFFFF;font-size:14px;outline:none;transition:border-color .15s;}',
    '.input:focus{border-color:#4DA3FF;}',
    '.input::placeholder{color:#A1A1AA;}',
    '.qr-box{position:relative;margin:0 auto;width:228px;height:228px;padding:12px;border-radius:14px;background:#FFFFFF !important;color:#090A0F;color-scheme:light;isolation:isolate;filter:none;forced-color-adjust:none;display:flex;align-items:center;justify-content:center;box-shadow:0 12px 32px rgba(0,0,0,0.45);overflow:hidden;flex-shrink:0;}',
    '.qr-svg{width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#FFFFFF;filter:none;transition:filter .2s,opacity .2s;}',
    '.qr-svg svg{display:block;width:100%;height:100%;max-width:100%;max-height:100%;filter:none;}',
    '.qr-svg.dim{filter:blur(3px);opacity:0.28;}',
    '.qr-overlay{position:absolute;inset:0;background:rgba(20,20,22,0.92);backdrop-filter:blur(4px);color-scheme:dark;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;text-align:center;}',
    '.qr-overlay p{margin:0 0 14px;font-size:12.5px;line-height:1.5;color:#FFFFFF;}',
    '.qr-refresh{height:36px;padding:0 16px;border-radius:10px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.12);color:#FFFFFF;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap;flex-shrink:0;}',
    '.qr-refresh:hover{background:#28282D;}',
    '.challenge-card{width:100%;padding:24px 20px;border-radius:18px;background:#1C1C1E;border:1px solid rgba(52,211,153,0.28);text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.45);}',
    '.challenge-pill{display:inline-flex;padding:4px 12px;border-radius:9999px;background:rgba(16,185,129,0.14);border:1px solid rgba(52,211,153,0.25);color:#6EE7B7;font-size:11px;font-weight:500;white-space:nowrap;flex-shrink:0;}',
    '.challenge-num{margin-top:16px;font-size:48px;line-height:1;font-weight:700;letter-spacing:0.2em;padding-left:0.2em;color:#FFFFFF;font-variant-numeric:tabular-nums;}',
    '.challenge-desc{margin:12px 0 0;font-size:12px;line-height:1.5;color:#A1A1AA;}',
    '.qr-meta{margin-top:16px;width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:#A1A1AA;}',
    '.qr-meta span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.link-btn{background:none;border:none;padding:0;color:#4DA3FF;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;flex-shrink:0;}',
    '.link-btn:hover{text-decoration:underline;}',
    '.avatar{width:54px;height:54px;border-radius:9999px;border:2px solid #34D399;background:rgba(16,185,129,0.2);color:#6EE7B7;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:600;overflow:hidden;}',
    '.avatar img{width:100%;height:100%;object-fit:cover;}',
    '.spin{width:24px;height:24px;border-radius:9999px;border:2px solid rgba(9,10,15,0.18);border-top-color:#090A0F;animation:smSpin .85s linear infinite;}',
    '.spin.light{border-color:rgba(52,211,153,0.25);border-top-color:#34D399;}',
    '@keyframes smFade{from{opacity:0}to{opacity:1}}',
    '@keyframes smCard{0%{opacity:0;transform:translate3d(0,18px,0) scale(.965)}100%{opacity:1;transform:translate3d(0,0,0) scale(1)}}',
    '@keyframes smSheet{0%{opacity:0;transform:translate3d(0,44px,0)}100%{opacity:1;transform:translate3d(0,0,0)}}',
    '@keyframes smView{0%{opacity:0;transform:translate3d(0,8px,0) scale(.985)}100%{opacity:1;transform:translate3d(0,0,0) scale(1)}}',
    '@keyframes smFloat{0%,100%{transform:translate3d(0,0,0)}50%{transform:translate3d(0,-2.5px,0)}}',
    '@keyframes smSpin{to{transform:rotate(360deg)}}',
  ].join('');

  var ICON_SOFA = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M5.2 10.4C5.2 7.45 7.6 5.4 12 5.4C16.4 5.4 18.8 7.45 18.8 10.4V13.4H5.2V10.4Z" fill="currentColor"/><rect x="3.4" y="12.2" width="17.2" height="4.4" rx="2.2" fill="currentColor"/><circle cx="7.4" cy="18.1" r="1.25" fill="currentColor" opacity="0.72"/><circle cx="16.6" cy="18.1" r="1.25" fill="currentColor" opacity="0.72"/></svg>';
  var ICON_GOOGLE = '<svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>';
  var ICON_MAIL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E5E5EA" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M4.2 6.8L12 12.6L19.8 6.8"/></svg>';
  var ICON_WECHAT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><path d="M9.6 4.5C5.65 4.5 2.5 7.12 2.5 10.35c0 1.84 1.02 3.49 2.63 4.58l-.67 2.04 2.34-1.18c.88.26 1.82.41 2.8.41.31 0 .61-.02.91-.05-.21-.59-.33-1.22-.33-1.88 0-3.09 2.88-5.59 6.45-5.59.22 0 .43.01.64.03C16.56 6.22 13.38 4.5 9.6 4.5Zm-2.45 4.6a.95.95 0 1 1 0-1.9.95.95 0 0 1 0 1.9Zm4.75 0a.95.95 0 1 1 0-1.9.95.95 0 0 1 0 1.9Z" fill="#07C160"/><path d="M16.65 9.65c-3.06 0-5.55 2.06-5.55 4.6 0 2.54 2.49 4.6 5.55 4.6.69 0 1.36-.11 1.97-.3l1.86.93-.52-1.6c1.37-.87 2.24-2.18 2.24-3.63 0-2.54-2.49-4.6-5.55-4.6Zm-1.8 3.68a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6Zm3.6 0a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6Z" fill="#22D975"/></svg>';
  var ICON_DOUYIN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><path d="M14.7 3.6c.68 1.44 1.95 2.43 3.55 2.66v2.77a6.6 6.6 0 0 1-3.48-1.08v6.22a5.25 5.25 0 1 1-4.57-5.2v2.83a2.48 2.48 0 1 0 1.72 2.36V3.6h2.78Z" fill="#25F4EE"/><path d="M16.1 4.8c.68 1.44 1.95 2.43 3.55 2.66v2.77a6.6 6.6 0 0 1-3.48-1.08v6.22a5.25 5.25 0 1 1-4.57-5.2v2.83a2.48 2.48 0 1 0 1.72 2.36V4.8h2.78Z" fill="#FE2C55"/><path d="M15.4 4.2c.68 1.44 1.95 2.43 3.55 2.66v2.77a6.6 6.6 0 0 1-3.48-1.08v6.22a5.25 5.25 0 1 1-4.57-5.2v2.83a2.48 2.48 0 1 0 1.72 2.36V4.2h2.78Z" fill="#FFFFFF"/></svg>';
  var ICON_APPLE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="#F5F5F7" style="flex-shrink:0"><path d="M16.36 12.63c-.03-2.45 2-3.63 2.09-3.69-1.14-1.67-2.92-1.89-3.55-1.92-1.51-.15-2.96.89-3.73.89-.77 0-1.95-.87-3.22-.84-1.65.02-3.18.96-4.03 2.45-1.72 2.98-.44 7.39 1.24 9.81.82 1.18 1.8 2.51 3.09 2.46 1.24-.05 1.71-.8 3.21-.8 1.5 0 1.92.8 3.23.77 1.34-.02 2.18-1.2 2.99-2.39.94-1.38 1.33-2.71 1.35-2.78-.03-.01-2.64-1.01-2.67-3.96ZM13.91 5.42c.68-.83 1.14-1.97 1.01-3.12-.98.04-2.18.65-2.88 1.48-.63.73-1.18 1.9-1.03 3.02 1.1.08 2.22-.55 2.9-1.38Z"/></svg>';
  var ICON_FACEBOOK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><circle cx="12" cy="12" r="10" fill="#1877F2"/><path d="M15.65 15.1l.44-2.88h-2.76v-1.87c0-.79.39-1.56 1.62-1.56h1.26V6.34s-1.14-.2-2.23-.2c-2.28 0-3.77 1.38-3.77 3.88v2.2H7.68v2.88h2.53v6.86a10.1 10.1 0 0 0 3.12 0V15.1h2.32Z" fill="#FFFFFF"/></svg>';
  var ICON_TIKTOK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><rect x="2" y="2" width="20" height="20" rx="5.5" fill="#0B0B0D" stroke="rgba(255,255,255,0.16)" stroke-width="1"/><path d="M14.3 5.7c.54 1.15 1.56 1.94 2.84 2.13v2.2a5.3 5.3 0 0 1-2.78-.86v4.98a4.2 4.2 0 1 1-3.66-4.16v2.26a1.98 1.98 0 1 0 1.38 1.89V5.7h2.22Z" fill="#25F4EE" transform="translate(-0.55,-0.45)"/><path d="M14.3 5.7c.54 1.15 1.56 1.94 2.84 2.13v2.2a5.3 5.3 0 0 1-2.78-.86v4.98a4.2 4.2 0 1 1-3.66-4.16v2.26a1.98 1.98 0 1 0 1.38 1.89V5.7h2.22Z" fill="#FE2C55" transform="translate(0.55,0.45)"/><path d="M14.3 5.7c.54 1.15 1.56 1.94 2.84 2.13v2.2a5.3 5.3 0 0 1-2.78-.86v4.98a4.2 4.2 0 1 1-3.66-4.16v2.26a1.98 1.98 0 1 0 1.38 1.89V5.7h2.22Z" fill="#FFFFFF"/></svg>';
  var ICON_X = '<svg width="16" height="16" viewBox="0 0 24 24" fill="#F5F5F7" style="flex-shrink:0"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  var ICON_INSTAGRAM = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><defs><linearGradient id="sm-rt-ig" x1="3" y1="21" x2="21" y2="3" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FEDA75"/><stop offset="28%" stop-color="#FA7E1E"/><stop offset="56%" stop-color="#D62976"/><stop offset="82%" stop-color="#962FBF"/><stop offset="100%" stop-color="#4F5BD5"/></linearGradient></defs><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="url(#sm-rt-ig)"/><rect x="6" y="6" width="12" height="12" rx="3.4" stroke="#FFFFFF" stroke-width="1.6"/><circle cx="12" cy="12" r="2.9" stroke="#FFFFFF" stroke-width="1.6"/><circle cx="15.8" cy="8.2" r="0.95" fill="#FFFFFF"/></svg>';
  var ICON_WHATSAPP = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><path fill="#25D366" d="M12.04 2C6.54 2 2.08 6.46 2.08 11.96c0 1.76.46 3.47 1.33 4.98L2 22l5.2-1.36a9.92 9.92 0 0 0 4.84 1.24h.01c5.5 0 9.96-4.46 9.96-9.96S17.54 2 12.04 2Z"/><path fill="#FFFFFF" d="M17.36 14.84c-.25-.13-1.48-.73-1.71-.81-.23-.08-.4-.13-.57.12-.17.25-.65.81-.8.98-.15.17-.29.19-.54.06-.25-.13-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.11-.51.11-.11.25-.29.37-.44.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.57-1.37-.78-1.87-.2-.49-.41-.42-.57-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1s.9 2.44 1.03 2.61c.13.17 1.78 2.71 4.31 3.8.6.26 1.07.42 1.44.53.6.19 1.15.16 1.59.1.48-.07 1.48-.6 1.69-1.19.21-.59.21-1.09.15-1.19-.06-.1-.23-.17-.48-.29Z"/></svg>';
  var ICON_GITHUB = '<svg width="18" height="18" viewBox="0 0 24 24" fill="#F5F5F7" style="flex-shrink:0"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.36 6.84 9.71.5.1.68-.22.68-.49 0-.24-.01-1.04-.01-1.88-2.78.62-3.37-1.21-3.37-1.21-.46-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.85.09-.66.35-1.12.64-1.38-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.38 9.38 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .27.18.59.69.49A10.22 10.22 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z"/></svg>';
  var ICON_DISCORD = '<svg width="18" height="18" viewBox="0 0 24 24" fill="#5865F2" style="flex-shrink:0"><path d="M19.73 4.87A18.2 18.2 0 0 0 15.24 3.5a12.5 12.5 0 0 0-.56 1.15 16.8 16.8 0 0 0-5.36 0A12.4 12.4 0 0 0 8.76 3.5a18.2 18.2 0 0 0-4.5 1.37C1.42 9.13.65 13.28 1.03 17.37a18.4 18.4 0 0 0 5.51 2.78c.45-.61.84-1.26 1.18-1.95-.65-.24-1.27-.54-1.85-.89.15-.11.3-.23.45-.35a12.9 12.9 0 0 0 11.36 0c.15.12.3.24.45.35-.58.35-1.2.65-1.85.89.34.69.73 1.34 1.18 1.95a18.3 18.3 0 0 0 5.51-2.78c.45-4.74-.77-8.85-3.24-12.5ZM8.34 14.85c-1.08 0-1.97-.99-1.97-2.21 0-1.22.87-2.21 1.97-2.21 1.11 0 1.99 1 1.97 2.21 0 1.22-.87 2.21-1.97 2.21Zm7.32 0c-1.08 0-1.97-.99-1.97-2.21 0-1.22.87-2.21 1.97-2.21 1.11 0 1.99 1 1.97 2.21 0 1.22-.86 2.21-1.97 2.21Z"/></svg>';
  var ICON_WEIBO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><path fill="#E6162D" d="M10.1 19.6c-4.25 0-7.7-2.06-7.7-4.88 0-1.96 1.62-4.38 4.18-6.4 2.4-1.88 4.92-2.66 5.95-1.66.48.46.49 1.32.15 2.26-.15.42.28.27.56.16 2.15-.84 4.12-.74 4.78.34.34.56.26 1.34-.1 2.16-.14.33.08.43.42.54 1.35.42 2.26 1.24 2.26 2.42 0 2.94-4.25 5.06-10.5 5.06Z"/><ellipse cx="9.8" cy="15.1" rx="3.35" ry="2.35" fill="#FFFFFF"/><circle cx="9.25" cy="15.3" r="1.35" fill="#141416"/><circle cx="8.7" cy="14.75" r="0.42" fill="#FFFFFF"/><path d="M16.2 6.7a3.1 3.1 0 0 1 3.1 3.1M15.9 4.1a5.7 5.7 0 0 1 5.7 5.7" stroke="#FF8200" stroke-width="1.65" stroke-linecap="round"/></svg>';
  var ICON_SOFAYES_SSO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="flex-shrink:0"><path d="M5.2 10.4C5.2 7.45 7.6 5.4 12 5.4C16.4 5.4 18.8 7.45 18.8 10.4V13.4H5.2V10.4Z" fill="#FFFFFF"/><rect x="3.4" y="12.2" width="17.2" height="4.4" rx="2.2" fill="#10B981"/><circle cx="7.4" cy="18.1" r="1.25" fill="#10B981" opacity="0.82"/><circle cx="16.6" cy="18.1" r="1.25" fill="#10B981" opacity="0.82"/></svg>';
  var ICON_MORE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" style="flex-shrink:0"><path d="M12 5v14M5 12h14"/></svg>';
  var PROVIDER_ICONS = {
    wechat: ICON_WECHAT,
    douyin: ICON_DOUYIN,
    apple: ICON_APPLE,
    google: ICON_GOOGLE,
    facebook: ICON_FACEBOOK,
    tiktok: ICON_TIKTOK,
    x: ICON_X,
    instagram: ICON_INSTAGRAM,
    whatsapp: ICON_WHATSAPP,
    github: ICON_GITHUB,
    discord: ICON_DISCORD,
    weibo: ICON_WEIBO,
    sofayes: ICON_SOFAYES_SSO,
  };
  var ICON_QR = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F5F5F7" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.2"/><path d="M14.5 14.5h2v2h-2zM18.5 14.5h2v2h-2zM14.5 18.5h2v2h-2zM18.5 18.5h2v2h-2z" fill="#F5F5F7" stroke="none"/></svg>';
  var ICON_PASS = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"><path d="M4.5 8.2L9.2 12L4.5 15.8V8.2ZM19.5 8.2L14.8 12L19.5 15.8V8.2ZM9.2 12L12 9.4L14.8 12L12 14.6L9.2 12Z"/></svg>';
  var ICON_CLOSE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
  var ICON_BACK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';

  var prevBodyOverflow = null;
  var prevDocOverscroll = null;

  function lockPageScroll() {
    try {
      if (prevBodyOverflow === null && document.body) {
        prevBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
      }
      if (prevDocOverscroll === null && document.documentElement) {
        prevDocOverscroll = document.documentElement.style.overscrollBehavior;
        document.documentElement.style.overscrollBehavior = 'none';
      }
    } catch (_) {}
  }

  function unlockPageScroll() {
    try {
      if (prevBodyOverflow !== null && document.body) {
        document.body.style.overflow = prevBodyOverflow;
        prevBodyOverflow = null;
      }
      if (prevDocOverscroll !== null && document.documentElement) {
        document.documentElement.style.overscrollBehavior = prevDocOverscroll;
        prevDocOverscroll = null;
      }
    } catch (_) {}
  }

  function ensureHost() {
    if (hostEl && shadow) {
      if (document.body && document.body.lastElementChild !== hostEl) {
        document.body.appendChild(hostEl);
      }
      return;
    }
    hostEl = document.createElement('div');
    hostEl.id = 'sm-matrix-auth-host';
    hostEl.setAttribute('data-matrix-auth-modal', '1');
    hostEl.style.cssText = 'position:fixed;inset:0;z-index:2147483647;color-scheme:dark;pointer-events:auto;';
    shadow = hostEl.attachShadow({ mode: 'open' });
    document.body.appendChild(hostEl);
  }

  function renderModal() {
    if (!modalOpen) {
      if (hostEl && hostEl.parentNode) hostEl.parentNode.removeChild(hostEl);
      hostEl = null;
      shadow = null;
      unlockPageScroll();
      return;
    }
    ensureHost();
    lockPageScroll();

    var loc = getLocale();
    var isEn = loc === 'en';
    var cfg = effectiveConfig();
    var appTitle = isEn ? cfg.appNameEn : cfg.appName;
    var fwZone = qrState.firewallZone || cfg.firewallZone;
    var fwText = firewallLabel(fwZone, loc);

    var topLeftHtml =
      currentView === 'methods'
        ? '<div class="brand">' + ICON_SOFA + '<span>' + escapeHtml(appTitle) + '</span></div>'
        : '<button type="button" class="back-btn" data-act="back">' + ICON_BACK + '<span>' + (isEn ? 'Back' : '返回') + '</span></button>';

    var fwHtml = fwText
      ? '<div class="fw-badge"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FCD34D" stroke-width="2"><path d="M12 3l7.5 3.2v5.6c0 4.6-3.1 8.6-7.5 9.9-4.4-1.3-7.5-5.3-7.5-9.9V6.2L12 3z"/></svg><span>' + escapeHtml(fwText) + '</span></div>'
      : '';

    function renderFirewallOAuthNotice() {
      if (!pendingFirewallOAuth) return '';
      var pLabel = providerLabel(pendingFirewallOAuth.providerId, loc);
      var msg = isEn
        ? 'BU-02 Isolated Firewall active: SofaYes App QR Sign-In (with 2-digit security check) is primary. You may also hand off ' + pLabel + ' via SofaYes Auth.'
        : '当前处于 BU-02 金融合规防火墙独立隔离舱，推荐优先使用「沙发 App 扫码（含 2 位安全数字核验）」；如需使用「' + pLabel + '」跨舱授权，请点击下方继续前往。';
      return (
        '<div class="fw-oauth-box">' +
        '<p>' + escapeHtml(msg) + '</p>' +
        '<div class="fw-oauth-actions">' +
        '<button type="button" class="fw-btn-qr" data-act="open-qr">' + (isEn ? 'Use QR Sign-In' : '优先扫码登录') + '</button>' +
        '<button type="button" class="fw-btn-go" data-act="confirm-fw-oauth">' + escapeHtml(isEn ? 'Continue (' + pLabel + ')' : '继续 ' + pLabel) + '</button>' +
        '</div></div>'
      );
    }

    var bodyHtml = '';
    if (currentView === 'methods') {
      ensureOAuthCaptureGate();
      var lastUser = getLastUser(cfg.projectId);
      var sofaBrandSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M5 10.5C5 8.567 6.567 7 8.5 7h7C17.433 7 19 8.567 19 10.5V12h1.2a1.8 1.8 0 0 1 1.8 1.8v2.4a1.8 1.8 0 0 1-1.8 1.8H3.8A1.8 1.8 0 0 1 2 16.2v-2.4A1.8 1.8 0 0 1 3.8 12H5v-1.5Z" fill="#000"/><path d="M7.5 19v1.5M16.5 19v1.5" stroke="#000" stroke-width="2" stroke-linecap="round"/></svg>';
      var sofaBadgeSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M5 10.5C5 8.567 6.567 7 8.5 7h7C17.433 7 19 8.567 19 10.5V12h1.2a1.8 1.8 0 0 1 1.8 1.8v2.4a1.8 1.8 0 0 1-1.8 1.8H3.8A1.8 1.8 0 0 1 2 16.2v-2.4A1.8 1.8 0 0 1 3.8 12H5v-1.5Z" fill="#000"/></svg>';
      var oauthCss =
        '<style>' +
        '.sm-sfy-root{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;color-scheme:dark;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;}' +
        '.sm-sfy-last{margin:4px 0 16px;display:flex;flex-direction:column;align-items:center;gap:6px;}' +
        '.sm-sfy-av-wrap{position:relative;width:76px;height:76px;}' +
        '.sm-sfy-av{width:76px;height:76px;border-radius:999px;object-fit:cover;background:#1C1C1E;border:2px solid rgba(255,255,255,0.12);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-size:26px;font-weight:700;}' +
        '.sm-sfy-badge{position:absolute;right:0;bottom:0;width:24px;height:24px;border-radius:999px;background:#00DC6D;border:2px solid #141416;display:flex;align-items:center;justify-content:center;}' +
        '.sm-sfy-name{font-size:15px;font-weight:600;color:#FFFFFF;display:flex;align-items:center;gap:6px;}' +
        '.sm-sfy-clear{border:none;background:transparent;color:#A1A1AA;font-size:13px;cursor:pointer;padding:2px 4px;white-space:nowrap;flex-shrink:0;}' +
        '.sm-sfy-clear:hover{color:#FFFFFF;}' +
        '.sm-sfy-tag{font-size:12px;color:#A1A1AA;}' +
        '.sm-sfy-primary,.sm-sfy-secondary{width:100%;height:48px;padding:0 16px;border-radius:999px;font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;white-space:nowrap;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;transition:transform .14s,filter .15s,background .15s;-webkit-tap-highlight-color:transparent;}' +
        '.sm-sfy-primary{background:#00DC6D;color:#090A0F;border:none;margin-top:4px;}' +
        '.sm-sfy-primary:hover{filter:brightness(1.06);}' +
        '.sm-sfy-secondary{background:#1C1C1E;color:#FFFFFF;border:1px solid rgba(255,255,255,0.08);margin-top:10px;}' +
        '.sm-sfy-secondary:hover{background:#28282D;}' +
        '.sm-sfy-primary:active,.sm-sfy-secondary:active,.sm-sfy-alt-btn:active{transform:scale(0.985);}' +
        '.sm-sfy-alt-grid{width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px;}' +
        '.sm-sfy-alt-btn{min-width:0;height:42px;padding:0 12px;border-radius:12px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;font-size:13px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;white-space:nowrap;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;transition:background .15s,transform .14s;-webkit-tap-highlight-color:transparent;}' +
        '.sm-sfy-alt-btn:hover{background:#28282D;}' +
        '.sm-sfy-alt-btn span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
        '.sm-sfy-email-row{width:100%;display:flex;align-items:center;justify-content:center;margin:12px 0 4px;}' +
        '.sm-sfy-link{background:transparent;border:none;color:#A1A1AA;font-size:12.5px;font-weight:500;cursor:pointer;padding:6px 10px;border-radius:8px;white-space:nowrap;flex-shrink:0;transition:color .15s,background .15s;}' +
        '.sm-sfy-link:hover{color:#FFFFFF;background:rgba(255,255,255,0.05);}' +
        '.sm-sfy-agree{width:100%;margin-top:14px;display:flex;align-items:flex-start;gap:8px;text-align:left;cursor:pointer;font-size:12px;line-height:1.5;color:#A1A1AA;}' +
        '.sm-sfy-chk{width:16px;height:16px;border-radius:4px;border:1.5px solid rgba(255,255,255,0.34);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px;background:transparent;}' +
        '.sm-sfy-chk.on{background:#00DC6D;border-color:#00DC6D;color:#090A0F;}' +
        '.sm-sfy-agree a{color:#FFFFFF;text-decoration:none;font-weight:500;}' +
        '.sm-sfy-agree a:hover{text-decoration:underline;}' +
        '.sm-sfy-modal-mask{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,0.72);backdrop-filter:blur(4px);color-scheme:dark;overscroll-behavior:none;display:flex;align-items:center;justify-content:center;padding:20px 20px max(20px,env(safe-area-inset-bottom));}' +
        '.sm-sfy-modal{width:100%;max-width:304px;border-radius:18px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);color:#FFFFFF;overflow:hidden;text-align:center;box-shadow:0 20px 56px rgba(0,0,0,0.68);}' +
        '.sm-sfy-modal-bd{padding:20px 18px 16px;}' +
        '.sm-sfy-modal-tt{font-size:16px;font-weight:700;color:#FFFFFF;margin-bottom:10px;}' +
        '.sm-sfy-modal-tx{font-size:13px;line-height:1.6;color:#A1A1AA;}' +
        '.sm-sfy-modal-tx a{color:#00DC6D;text-decoration:none;font-weight:500;}' +
        '.sm-sfy-modal-ft{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid rgba(255,255,255,0.08);}' +
        '.sm-sfy-modal-btn{height:46px;border:none;background:transparent;font-size:14px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;}' +
        '.sm-sfy-modal-btn.no{color:#A1A1AA;border-right:1px solid rgba(255,255,255,0.08);}' +
        '.sm-sfy-modal-btn.yes{color:#00DC6D;}' +
        '</style>';

      var lastUserHtml = '';
      if (lastUser) {
        var display = lastUser.displayName || lastUser.handle || (isEn ? 'SofaYes User' : '沙发用户');
        var initialChar = String(display).slice(0, 1).toUpperCase();
        var avInner = lastUser.avatar
          ? '<img class="sm-sfy-av" src="' + escapeHtml(lastUser.avatar) + '" alt="' + escapeHtml(display) + '" />'
          : '<div class="sm-sfy-av">' + escapeHtml(initialChar) + '</div>';
        lastUserHtml =
          '<div class="sm-sfy-last">' +
          '<div class="sm-sfy-av-wrap">' + avInner + '<span class="sm-sfy-badge">' + sofaBadgeSvg + '</span></div>' +
          '<div class="sm-sfy-name"><span>' + escapeHtml(display) + '</span>' +
          '<button type="button" class="sm-sfy-clear" data-oauth-act="clear-last-user" aria-label="' + (isEn ? 'Remove remembered user' : '清除记录') + '">×</button></div>' +
          '<div class="sm-sfy-tag">' + (isEn ? '(Last signed in)' : '(上次登录)') + '</div>' +
          '</div>';
      }

      var noticeText = oauthUiState.notice || inlineMessage;
      var legalRowHtml = isEn
        ? 'Agree to <a href="' + escapeHtml(cfg.termsUrl) + '" target="_blank" rel="noopener noreferrer">User Agreement</a>, <a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">Privacy Policy</a>, and <a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">Third-Party Sharing List</a>'
        : '同意 <a href="' + escapeHtml(cfg.termsUrl) + '" target="_blank" rel="noopener noreferrer">《用户许可协议》</a>、<a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">《隐私保护指引》</a>、<a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">《第三方信息共享清单》</a>';

      var agreeModalHtml = '';
      if (oauthUiState.showAgreeModal) {
        agreeModalHtml =
          '<div class="sm-sfy-modal-mask">' +
          '<div class="sm-sfy-modal" role="dialog" aria-modal="true">' +
          '<div class="sm-sfy-modal-bd">' +
          '<div class="sm-sfy-modal-tt">' + (isEn ? 'Terms & Privacy Policy' : '用户协议及隐私条款') + '</div>' +
          '<div class="sm-sfy-modal-tx">' +
          (isEn
            ? 'Please read and agree to the <a href="' + escapeHtml(cfg.termsUrl) + '" target="_blank" rel="noopener noreferrer">User Agreement</a>, <a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">Privacy Policy</a>, and <a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">Third-Party Info Sharing List</a>.'
            : '请先阅读并同意<br/><a href="' + escapeHtml(cfg.termsUrl) + '" target="_blank" rel="noopener noreferrer">《用户许可协议》</a><br/><a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">《隐私保护指引》</a><br/><a href="' + escapeHtml(cfg.privacyUrl) + '" target="_blank" rel="noopener noreferrer">《第三方信息共享清单》</a>') +
          '</div></div>' +
          '<div class="sm-sfy-modal-ft">' +
          '<button type="button" class="sm-sfy-modal-btn no" data-oauth-act="agree-cancel">' + (isEn ? 'Decline' : '不同意') + '</button>' +
          '<button type="button" class="sm-sfy-modal-btn yes" data-oauth-act="agree-confirm">' + (isEn ? 'Agree & Continue' : '同意并继续') + '</button>' +
          '</div></div></div>';
      }

      bodyHtml =
        oauthCss +
        '<div class="view sm-sfy-root" data-sm-methods-view="1">' +
        '<h2 class="title' + (fwText ? ' tight' : '') + '">' + escapeHtml(isEn ? 'Sign in to ' + appTitle : '登录 ' + appTitle) + '</h2>' +
        lastUserHtml +
        '<button type="button" class="sm-sfy-primary" data-oauth-act="login" ' + (oauthUiState.submitting ? 'disabled' : '') + '>' + sofaBrandSvg + '<span>' + (isEn ? 'Sign in with SofaYes' : '沙发 (SofaYes) 登录') + '</span></button>' +
        '<button type="button" class="sm-sfy-secondary" data-oauth-act="register" ' + (oauthUiState.submitting ? 'disabled' : '') + '><span>' + (isEn ? 'Register SofaYes Account' : '单独注册 SofaYes 账号') + '</span></button>' +
        '<div class="sm-sfy-alt-grid">' +
        '<button type="button" class="sm-sfy-alt-btn" data-act="open-qr" title="' + (isEn ? 'Continue with SofaYes App' : '使用 沙发 App 扫码登录') + '" aria-label="' + (isEn ? 'Continue with SofaYes App' : '使用 沙发 App 扫码登录') + '">' + ICON_QR + '<span>' + (isEn ? 'QR Sign-In' : '扫码登录') + '</span></button>' +
        '<button type="button" class="sm-sfy-alt-btn" data-act="more-providers" aria-label="' + (isEn ? 'All 13 sign-in providers' : '全部 13 种第三方登录方式') + '">' + ICON_MORE + '<span>' + (isEn ? 'More (13)' : '更多登录方式') + '</span></button>' +
        '</div>' +
        '<div class="sm-sfy-email-row" style="display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:nowrap;">' +
        '<button type="button" class="sm-sfy-link" data-act="email">' + (isEn ? 'Email or phone' : '手机号 / 邮箱登录') + '</button>' +
        (isPasskeyRuntimeSupported()
          ? '<span style="color:rgba(255,255,255,0.18);font-size:11px" aria-hidden="true">|</span>' +
            '<button type="button" class="sm-sfy-link" data-act="passkey" style="color:#34D399">' + (isEn ? 'Passkey Sign-In' : '面容 / 指纹免密') + '</button>'
          : '') +
        '</div>' +
        renderFirewallOAuthNotice() +
        (noticeText ? '<div class="notice">' + escapeHtml(noticeText) + '</div>' : '') +
        '<div class="sm-sfy-agree" data-oauth-act="agree-box" role="checkbox" aria-checked="' + (oauthUiState.agreeChecked ? 'true' : 'false') + '" tabindex="0">' +
        '<span class="sm-sfy-chk' + (oauthUiState.agreeChecked ? ' on' : '') + '">' + (oauthUiState.agreeChecked ? '✓' : '') + '</span>' +
        '<span>' + legalRowHtml + '</span>' +
        '</div>' +
        agreeModalHtml +
        '</div>';
    } else if (currentView === 'providers') {
      var tilesHtml = '';
      for (var pi = 0; pi < CANONICAL_PROVIDERS.length; pi++) {
        var prov = CANONICAL_PROVIDERS[pi];
        var pName = isEn ? prov.en : prov.zh;
        var pIco = PROVIDER_ICONS[prov.id] || ICON_SOFA;
        var spanCls = prov.id === 'sofayes' ? ' span2' : '';
        tilesHtml +=
          '<button type="button" class="prov-tile' + spanCls + '" data-act="provider" data-provider="' + prov.id + '" aria-label="' + escapeHtml(isEn ? 'Continue with ' + prov.en : '使用 ' + prov.zh + ' 登录') + '">' +
          pIco + '<span>' + escapeHtml(pName) + '</span></button>';
      }
      bodyHtml =
        '<div class="view">' +
        '<div class="prov-head">' +
        '<div class="prov-head-row"><h2>' + (isEn ? 'All sign-in providers' : '全部第三方登录方式') + '</h2><span class="prov-count">' + (isEn ? '13 options' : '13 种方式') + '</span></div>' +
        '<p>' + escapeHtml(isEn ? 'Select a connected account to continue to ' + appTitle + '.' : '选择任意第三方账号授权登录 ' + appTitle + '。') + '</p>' +
        '</div>' +
        '<div class="prov-grid">' + tilesHtml + '</div>' +
        renderFirewallOAuthNotice() +
        (inlineMessage ? '<div class="notice">' + escapeHtml(inlineMessage) + '</div>' : '') +
        '</div>';
    } else if (currentView === 'email') {
      bodyHtml =
        '<form class="view" data-act="email-form" novalidate>' +
        '<input type="text" name="_sm_hp" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none" />' +
        '<input type="hidden" name="_sm_ts" value="' + Date.now() + '" />' +
        '<h2 class="sub-title">' + (isEn ? 'Email or phone sign-in' : '邮箱或手机号登录') + '</h2>' +
        '<p class="sub-desc">' + escapeHtml(isEn ? 'Enter your email or phone number for ' + appTitle + '.' : '输入您的邮箱地址或手机号以登录 ' + appTitle + '。') + '</p>' +
        '<input class="input" name="contact" type="text" autocomplete="username" placeholder="' + escapeHtml(isEn ? 'name@example.com or +86 138...' : '输入邮箱或手机号') + '" />' +
        (inlineMessage ? '<div class="notice">' + escapeHtml(inlineMessage) + '</div>' : '') +
        '<button type="submit" class="pill-primary" style="margin-top:16px">' + (isEn ? 'Continue' : '下一步') + '</button>' +
        '<button type="button" class="pill-secondary" data-act="open-qr">' + (isEn ? 'Use SofaYes App QR Sign-In' : '改用「沙发 App」扫码一键登录') + '</button>' +
        '</form>';
    } else {
      var st = qrState.state;
      var blocked = st === 'EXPIRED' || st === 'DENIED' || st === 'ERROR';
      var centerHtml = '';
      if (st === 'CHALLENGE_REQUIRED' && qrState.challengeDisplayCode) {
        centerHtml =
          '<div class="challenge-card">' +
          '<span class="challenge-pill">' + (isEn ? '2-Digit Security Check' : '反钓鱼安全数字核验') + '</span>' +
          '<div class="challenge-num">' + escapeHtml(qrState.challengeDisplayCode) + '</div>' +
          '<p class="challenge-desc">' + (isEn ? 'Tap this exact 2-digit number in your SofaYes App to approve sign-in.' : '请在手机「沙发 App」中点击与上方一致的 2 位数字以确认登录。') + '</p>' +
          '</div>';
      } else {
        var inner = '';
        if (st === 'LOADING' && !qrState.qrSvg) {
          inner = '<div style="display:flex;flex-direction:column;align-items:center;gap:10px"><div class="spin"></div><span style="font-size:11.5px;color:#52525B">' + (isEn ? 'Generating secure QR...' : '正在生成安全二维码...') + '</span></div>';
        } else {
          inner = '<div class="qr-svg' + (blocked || st === 'SCANNED' || st === 'AUTHORIZING' || st === 'AUTHORIZED' ? ' dim' : '') + '">' + qrState.qrSvg + '</div>';
        }
        var ov = '';
        if (st === 'SCANNED') {
          var sName = (qrState.scanner && qrState.scanner.displayName) || (isEn ? 'SofaYes User' : '沙发用户');
          var av = qrState.scanner && qrState.scanner.avatar
            ? '<img src="' + escapeHtml(qrState.scanner.avatar) + '" alt="" />'
            : escapeHtml(sName.slice(0, 1));
          ov = '<div class="qr-overlay"><div class="avatar">' + av + '</div><p style="margin-top:12px;margin-bottom:4px;font-weight:600;color:#FFF">' + escapeHtml(sName) + '</p><p style="margin:0;color:#6EE7B7;font-size:11.5px">' + (isEn ? 'Scanned · Confirm in SofaYes App' : '已扫码 · 请在沙发 App 点击确认') + '</p></div>';
        } else if (st === 'AUTHORIZING' || st === 'AUTHORIZED') {
          ov = '<div class="qr-overlay">' + (st === 'AUTHORIZED' ? '<div class="avatar" style="font-size:22px">✓</div>' : '<div class="spin light"></div>') + '<p style="margin-top:12px;margin-bottom:0;font-weight:500;color:#FFF">' + (st === 'AUTHORIZED' ? (isEn ? 'Signed in with ShineMight Pass' : '沙发通行证授权成功') : (isEn ? 'Verifying PKCE & issuing pass...' : '正在安全核销凭证...')) + '</p></div>';
        } else if (blocked) {
          ov = '<div class="qr-overlay"><p>' + escapeHtml(mapError(qrState.errorCode || 'ERR_QR_EXPIRED', loc)) + '</p><button type="button" class="qr-refresh" data-act="refresh-qr">' + (isEn ? 'Refresh QR Code' : '刷新二维码') + '</button></div>';
        }
        centerHtml = '<div class="qr-box">' + inner + ov + '</div>';
      }

      var statusText =
        st === 'PENDING'
          ? (isEn ? 'Expires in ' + qrState.secondsRemaining + 's' : '有效期剩余 ' + qrState.secondsRemaining + ' 秒')
          : st === 'SCANNED' || st === 'CHALLENGE_REQUIRED'
            ? (isEn ? 'Confirm within ' + qrState.secondsRemaining + 's' : '请在 ' + qrState.secondsRemaining + ' 秒内确认')
            : st === 'LOADING'
              ? (isEn ? 'Connecting edge...' : '连接边缘认证节点...')
              : st === 'AUTHORIZED'
                ? (isEn ? 'Authorized' : '已完成安全登录')
                : (isEn ? 'Session paused' : '会话已暂停');

      bodyHtml =
        '<div class="view">' +
        '<h2 class="sub-title">' + (isEn ? 'Scan with SofaYes App' : '沙发 App 扫码登录') + '</h2>' +
        '<p class="sub-desc">' + escapeHtml(isEn ? 'Open SofaYes App and scan to sign in to ' + appTitle : '打开手机「沙发」App 扫一扫，安全授权登录 ' + appTitle) + '</p>' +
        centerHtml +
        '<div class="qr-meta"><span>' + escapeHtml(statusText) + '</span>' +
        (st === 'PENDING' || blocked ? '<button type="button" class="link-btn" data-act="refresh-qr">' + (isEn ? 'Refresh' : '换一张') + '</button>' : '') +
        '</div></div>';
    }

    var footerLabel = isEn ? 'ShineMight Pass · SofaYes' : 'ShineMight Pass · 沙发通行证';
    shadow.innerHTML =
      '<style>' + SHADOW_CSS + '</style>' +
      '<div class="backdrop" role="dialog" aria-modal="true">' +
      '<div class="card">' +
      '<div class="grabber"></div>' +
      '<div class="topbar">' + topLeftHtml + '<button type="button" class="close-btn" data-act="close" aria-label="' + (isEn ? 'Close' : '关闭') + '">' + ICON_CLOSE + '</button></div>' +
      fwHtml +
      bodyHtml +
      '<div class="footer">' + ICON_PASS + '<span>' + footerLabel + '</span></div>' +
      '</div></div>';

    bindShadowEvents();
  }

  function bindShadowEvents() {
    if (!shadow) return;
    var backdrop = shadow.querySelector('.backdrop');
    var card = shadow.querySelector('.card');
    if (backdrop) {
      backdrop.addEventListener('click', function (ev) {
        if (ev.target === backdrop) closeModal();
      });
    }
    var acts = shadow.querySelectorAll('[data-act]');
    for (var i = 0; i < acts.length; i++) {
      (function (el) {
        var act = el.getAttribute('data-act');
        if (act === 'email-form') {
          el.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var hp = el.querySelector('input[name="_sm_hp"]');
            var tsEl = el.querySelector('input[name="_sm_ts"]');
            var elapsed = tsEl ? Date.now() - Number(tsEl.value || 0) : 9999;
            if ((hp && String(hp.value || '').trim().length > 0) || (elapsed >= 0 && elapsed < 600)) {
              inlineMessage = mapError('ERR_RATE_LIMITED', getLocale());
              renderModal();
              return;
            }
            var inp = el.querySelector('input[name="contact"]');
            var val = inp ? String(inp.value || '').trim() : '';
            var valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val) || /^\+?[0-9][0-9\s-]{6,17}$/.test(val);
            if (!valid) {
              inlineMessage = mapError('ERR_INVALID_CONTACT', getLocale());
              renderModal();
              return;
            }
            var locNow = getLocale();
            var cfgNow = effectiveConfig();
            var botBase = String(cfgNow.apiBase || '').replace(/\/v1\/qr\/?$/, '/v1/bot');
            ensureBotGuardReady(botBase).then(function (bg) {
              var verifyP =
                bg && typeof bg.verifyHuman === 'function'
                  ? bg.verifyHuman({ scenario: 'auth', locale: locNow, botBase: botBase })
                  : Promise.resolve('');
              return verifyP.then(
                function (botTok) {
                  if (typeof modalOverrides.onEmailPhoneSubmit === 'function') {
                    try {
                      modalOverrides.onEmailPhoneSubmit(val, botTok);
                      return;
                    } catch (_) {}
                  }
                  inlineMessage = mapError('ERR_METHOD_UNCONFIGURED', locNow);
                  renderModal();
                },
                function () {
                  inlineMessage = locNow === 'en' ? 'Please complete human verification to continue.' : '请先完成真人安全验证后再继续';
                  renderModal();
                }
              );
            });
          });
          return;
        }
        el.addEventListener('click', function () {
          if (act === 'close') closeModal();
          else if (act === 'back') { teardownQr(); inlineMessage = ''; pendingFirewallOAuth = null; currentView = 'methods'; renderModal(); }
          else if (act === 'more-providers') { inlineMessage = ''; pendingFirewallOAuth = null; currentView = 'providers'; renderModal(); }
          else if (act === 'email') { inlineMessage = ''; pendingFirewallOAuth = null; currentView = 'email'; renderModal(); }
          else if (act === 'passkey') { handlePasskeyModalLogin(); }
          else if (act === 'open-qr') { inlineMessage = ''; pendingFirewallOAuth = null; currentView = 'qr'; renderModal(); startQrSession(0); }
          else if (act === 'refresh-qr') { startQrSession(0); }
          else if (act === 'confirm-fw-oauth') {
            if (pendingFirewallOAuth && pendingFirewallOAuth.handoffUrl && window.location) {
              var dest = pendingFirewallOAuth.handoffUrl;
              if (typeof window.location.assign === 'function') window.location.assign(dest);
              else window.location.href = dest;
            }
          } else if (act === 'provider') {
            var provider = el.getAttribute('data-provider');
            inlineMessage = '';
            pendingFirewallOAuth = null;
            var cb = typeof modalOverrides.onOAuthProvider === 'function'
              ? modalOverrides.onOAuthProvider
              : (typeof modalOverrides.onProviderClick === 'function' ? modalOverrides.onProviderClick : null);
            if (cb) {
              try { cb(provider); return; } catch (_) {
                inlineMessage = mapError('ERR_INTERNAL', getLocale());
                renderModal();
                return;
              }
            }
            var cfgNow = effectiveConfig();
            var fwActive = qrState.firewallZone || cfgNow.firewallZone;
            var handoffUrl = buildOAuthHandoffUrl(provider);
            if (fwActive) {
              pendingFirewallOAuth = { providerId: provider, handoffUrl: handoffUrl };
              renderModal();
              return;
            }
            if (window.location) {
              if (typeof window.location.assign === 'function') window.location.assign(handoffUrl);
              else window.location.href = handoffUrl;
              return;
            }
            inlineMessage = mapError('ERR_METHOD_UNCONFIGURED', getLocale());
            renderModal();
          }
        });
      })(acts[i]);
    }

    // 120Hz GPU-only mobile drag-to-dismiss directly on DOM transform
    if (card && window.innerWidth < 768) {
      var drag = { on: false, sy: 0, ly: 0, lt: 0, v: 0 };
      card.addEventListener('touchstart', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('input,button,a')) return;
        var t = ev.touches[0];
        if (!t) return;
        drag = { on: true, sy: t.clientY, ly: t.clientY, lt: performance.now(), v: 0 };
        card.style.transition = 'none';
      }, { passive: true });
      card.addEventListener('touchmove', function (ev) {
        if (!drag.on) return;
        var t = ev.touches[0];
        if (!t) return;
        var dy = Math.max(0, t.clientY - drag.sy);
        var now = performance.now();
        drag.v = (t.clientY - drag.ly) / Math.max(1, now - drag.lt);
        drag.ly = t.clientY;
        drag.lt = now;
        card.style.transform = 'translate3d(0,' + dy + 'px,0)';
        card.style.opacity = String(Math.max(0.55, 1 - dy / 420));
      }, { passive: true });
      card.addEventListener('touchend', function () {
        if (!drag.on) return;
        drag.on = false;
        var dy = Math.max(0, drag.ly - drag.sy);
        card.style.transition = 'transform .26s cubic-bezier(.22,1.12,.36,1),opacity .22s ease';
        if (dy > 110 || drag.v > 0.65) {
          card.style.transform = 'translate3d(0,120%,0)';
          card.style.opacity = '0';
          setTimeout(closeModal, 180);
        } else {
          card.style.transform = 'translate3d(0,0,0)';
          card.style.opacity = '1';
        }
      }, { passive: true });
    }
  }

  function startCountdown(myRun) {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(function () {
      if (!modalOpen || myRun !== activeRunId) { clearInterval(countdownTimer); return; }
      var st = qrState.state;
      if (st !== 'PENDING' && st !== 'SCANNED' && st !== 'CHALLENGE_REQUIRED') {
        clearInterval(countdownTimer);
        return;
      }
      var dl = st === 'PENDING' ? qrState.expiresAtMs : (qrState.confirmExpiresAtMs || qrState.expiresAtMs);
      if (!dl) return;
      var rem = Math.max(0, Math.ceil((dl - Date.now()) / 1000));
      if (rem !== qrState.secondsRemaining) {
        qrState.secondsRemaining = rem;
        var metaSpan = shadow && shadow.querySelector('.qr-meta span');
        if (metaSpan) {
          var isEn = getLocale() === 'en';
          metaSpan.textContent =
            st === 'PENDING'
              ? (isEn ? 'Expires in ' + rem + 's' : '有效期剩余 ' + rem + ' 秒')
              : (isEn ? 'Confirm within ' + rem + 's' : '请在 ' + rem + ' 秒内确认');
        }
      }
      if (rem <= 0) handleLocalExpiry(myRun);
    }, 1000);
  }

  function handleLocalExpiry(myRun) {
    if (!modalOpen || myRun !== activeRunId) return;
    var wasPending = qrState.state === 'PENDING';
    var nextAuto = qrState.autoRefreshCount + 1;
    if (wasPending && nextAuto <= qrState.maxAutoRefresh) {
      startQrSession(nextAuto);
      return;
    }
    teardownQr();
    qrState.state = 'EXPIRED';
    qrState.secondsRemaining = 0;
    qrState.challengeDisplayCode = null;
    qrState.errorCode = wasPending ? 'ERR_AUTO_REFRESH_LIMIT' : 'ERR_QR_EXPIRED';
    renderModal();
  }

  var botGuardLoadPromise = null;
  function ensureBotGuardReady(botBase) {
    if (window.ShineMightBotGuard && typeof window.ShineMightBotGuard.verifyHuman === 'function') {
      if (typeof window.ShineMightBotGuard.warmup === 'function') {
        window.ShineMightBotGuard.warmup('auth', { botBase: botBase });
      }
      return Promise.resolve(window.ShineMightBotGuard);
    }
    if (botGuardLoadPromise) return botGuardLoadPromise;
    botGuardLoadPromise = new Promise(function (resolve) {
      var settled = false;
      var done = function () {
        if (settled) return;
        settled = true;
        var bg = window.ShineMightBotGuard || null;
        if (bg && typeof bg.warmup === 'function') bg.warmup('auth', { botBase: botBase });
        resolve(bg);
      };
      var tmo = setTimeout(done, 2200);
      try {
        var ex = document.querySelector('script[src*="matrix-bot-guard.js"]');
        if (ex) {
          ex.addEventListener('load', function () { clearTimeout(tmo); done(); }, { once: true });
          ex.addEventListener('error', function () { clearTimeout(tmo); done(); }, { once: true });
          return;
        }
        var s = document.createElement('script');
        s.src = '/matrix-bot-guard.js';
        s.async = true;
        s.defer = true;
        s.setAttribute('data-bot-base', botBase || 'https://auth.shinemight.com/v1/bot');
        s.onload = function () { clearTimeout(tmo); done(); };
        s.onerror = function () { clearTimeout(tmo); done(); };
        (document.head || document.documentElement).appendChild(s);
      } catch (_) {
        clearTimeout(tmo);
        done();
      }
    });
    return botGuardLoadPromise;
  }

  function startQrSession(autoCount) {
    teardownQr();
    var myRun = activeRunId;
    var cfg = effectiveConfig();
    var loc = getLocale();
    var botBase = String(cfg.apiBase || '').replace(/\/v1\/qr\/?$/, '/v1/bot');
    lastVersion = 0;
    lastStatus = 'PENDING';
    qrState = {
      state: 'LOADING',
      qrToken: null,
      qrSvg: '',
      expiresAtMs: null,
      confirmExpiresAtMs: null,
      secondsRemaining: QR_UNSCANNED_TTL_SEC,
      autoRefreshCount: autoCount,
      maxAutoRefresh: MAX_AUTO_REFRESH,
      challengeDisplayCode: null,
      firewallZone: cfg.firewallZone || '',
      scanner: null,
      errorCode: null,
    };
    renderModal();

    Promise.all([generatePkce(), ensureBotGuardReady(botBase)])
      .then(function (pair) {
        var pkce = pair[0];
        var bg = pair[1];
        if (!modalOpen || myRun !== activeRunId) return;
        codeVerifier = pkce.codeVerifier;
        var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        activeAbort = ctrl;

        function postCreate(botTok) {
          var hdrs = { 'Content-Type': 'application/json', 'X-SM-Locale': loc };
          if (botTok) hdrs['X-SM-Bot-Token'] = botTok;
          return fetch(cfg.apiBase + '/create', {
            method: 'POST',
            headers: hdrs,
            body: JSON.stringify({
              projectId: cfg.projectId,
              codeChallenge: pkce.codeChallenge,
              codeChallengeMethod: 'S256',
              clientKind: 'web',
              origin: window.location.origin,
            }),
            signal: ctrl ? ctrl.signal : undefined,
          }).then(function (res) {
            return res.json().catch(function () { return null; }).then(function (body) {
              return { ok: res.ok, status: res.status, body: body };
            });
          });
        }

        return postCreate('').then(function (first) {
          if (
            first &&
            first.status === 403 &&
            first.body &&
            (first.body.errorCode === 'ERR_BOT_CHALLENGE_REQUIRED' ||
              first.body.errorCode === 'ERR_TURNSTILE_REQUIRED' ||
              first.body.errorCode === 'ERR_BOT_VERIFY_FAILED') &&
            bg &&
            typeof bg.openInteractiveModal === 'function'
          ) {
            return bg
              .openInteractiveModal({
                scenario: 'auth',
                mode: first.body.escalateMode || 'slider',
                locale: loc,
                botBase: botBase,
                turnstileSiteKey: first.body.turnstileSiteKey || '',
                forceInteractive: !first.body.turnstileSiteKey,
              })
              .then(function (tok) {
                return postCreate(tok);
              });
          }
          return first;
        });
      })
      .then(function (result) {
        if (!result || !modalOpen || myRun !== activeRunId) return;
        var body = result.body;
        if (!result.ok || !body || !body.success || !body.qrToken || !body.pollSecret) {
          qrState.state = 'ERROR';
          qrState.errorCode = normalizeErrorCode(body && body.errorCode, result.status, 'create');
          renderModal();
          return;
        }
        pollSecret = body.pollSecret;
        var uri = body.qrUniversalUrl || body.qrUri;
        qrState.qrToken = body.qrToken;
        qrState.qrSvg = encodeQrToSvg(uri, 204);
        var expMs = Date.parse(body.expiresAt);
        qrState.expiresAtMs = isFinite(expMs) ? expMs : Date.now() + QR_UNSCANNED_TTL_SEC * 1000;
        qrState.secondsRemaining = Math.max(1, Math.ceil((qrState.expiresAtMs - Date.now()) / 1000));
        qrState.maxAutoRefresh = typeof body.maxAutoRefresh === 'number' ? Math.min(body.maxAutoRefresh, MAX_AUTO_REFRESH) : MAX_AUTO_REFRESH;
        if (body.project && body.project.complianceFirewallZone) {
          qrState.firewallZone = body.project.complianceFirewallZone;
        }
        qrState.state = 'PENDING';
        renderModal();
        startCountdown(myRun);
        connectWs(myRun, cfg.apiBase);
      })
      .catch(function (err) {
        if (!modalOpen || myRun !== activeRunId) return;
        qrState.state = 'ERROR';
        qrState.errorCode =
          err && err.message === 'ERR_CRYPTO_UNAVAILABLE'
            ? 'ERR_CRYPTO_UNAVAILABLE'
            : normalizeErrorCode(err, 0, 'create') === 'ERR_INTERNAL'
              ? 'ERR_NETWORK_UNAVAILABLE'
              : normalizeErrorCode(err, 0, 'create');
        renderModal();
      });
  }

  function qsAuth() {
    var qs = new URLSearchParams();
    if (qrState.qrToken) qs.set('qrToken', qrState.qrToken);
    if (pollSecret) qs.set('pollSecret', pollSecret);
    qs.set('lang', getLocale());
    return qs.toString();
  }

  function connectWs(myRun, apiBase) {
    if (typeof window.WebSocket !== 'function') { connectSse(myRun, apiBase); return; }
    var wsBase = apiBase.replace(/^https:\/\//, 'wss://').replace(/^http:\/\//, 'ws://');
    var settled = false, gotFrame = false;
    function fallback() {
      if (settled || !modalOpen || myRun !== activeRunId) return;
      settled = true;
      if (wsPingTimer) { clearInterval(wsPingTimer); wsPingTimer = null; }
      if (activeWs) { try { activeWs.close(); } catch (_) {} activeWs = null; }
      connectSse(myRun, apiBase);
    }
    try {
      var ws = new WebSocket(wsBase + '/ws?' + qsAuth());
      activeWs = ws;
      var tmo = setTimeout(function () { if (!gotFrame && !settled) fallback(); }, 4500);
      ws.onopen = function () {
        wsPingTimer = setInterval(function () {
          if (ws.readyState === 1) { try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) { fallback(); } }
        }, 20000);
      };
      ws.onmessage = function (ev) {
        if (!modalOpen || myRun !== activeRunId) return;
        gotFrame = true;
        clearTimeout(tmo);
        try {
          var p = JSON.parse(String(ev.data || '{}'));
          if (p.type !== 'pong' && p.status) handleStatus(myRun, p, apiBase);
        } catch (_) {}
      };
      ws.onerror = function () { clearTimeout(tmo); fallback(); };
      ws.onclose = function () {
        clearTimeout(tmo);
        if (wsPingTimer) { clearInterval(wsPingTimer); wsPingTimer = null; }
        if (qrState.state === 'PENDING' || qrState.state === 'SCANNED' || qrState.state === 'CHALLENGE_REQUIRED') fallback();
      };
    } catch (_) { fallback(); }
  }

  function connectSse(myRun, apiBase) {
    if (typeof window.EventSource !== 'function') { startLongPoll(myRun, apiBase, 0); return; }
    var settled = false;
    function fallback() {
      if (settled || !modalOpen || myRun !== activeRunId) return;
      settled = true;
      if (activeEs) { try { activeEs.close(); } catch (_) {} activeEs = null; }
      startLongPoll(myRun, apiBase, 0);
    }
    try {
      var es = new EventSource(apiBase + '/stream?' + qsAuth());
      activeEs = es;
      var onEv = function (ev) {
        if (!modalOpen || myRun !== activeRunId) return;
        try {
          var p = JSON.parse(String(ev.data || '{}'));
          if (p.status) handleStatus(myRun, p, apiBase);
        } catch (_) {}
      };
      es.addEventListener('qr_status', onEv);
      es.onmessage = onEv;
      es.onerror = function () {
        if (qrState.state === 'PENDING' || qrState.state === 'SCANNED' || qrState.state === 'CHALLENGE_REQUIRED') fallback();
      };
    } catch (_) { fallback(); }
  }

  function startLongPoll(myRun, apiBase, failCount) {
    if (!modalOpen || myRun !== activeRunId) return;
    if (qrState.state !== 'PENDING' && qrState.state !== 'SCANNED' && qrState.state !== 'CHALLENGE_REQUIRED') return;
    if (!qrState.qrToken || !pollSecret) return;

    var qs = new URLSearchParams();
    qs.set('qrToken', qrState.qrToken);
    qs.set('lastStatus', lastStatus);
    qs.set('timeoutMs', String(LONG_POLL_TIMEOUT_MS));
    qs.set('lang', getLocale());
    if (lastVersion > 0) qs.set('since', String(lastVersion));

    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activeAbort = ctrl;
    fetch(apiBase + '/poll?' + qs.toString(), {
      method: 'GET',
      headers: { 'X-QR-Poll-Secret': pollSecret, 'X-SM-Locale': getLocale() },
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (!modalOpen || myRun !== activeRunId) return;
          if (!res.ok) {
            var code = normalizeErrorCode(data && data.errorCode, res.status, 'poll');
            if (code === 'ERR_QR_SESSION_NOT_FOUND' || code === 'ERR_QR_EXPIRED') {
              handleLocalExpiry(myRun);
              return;
            }
            if (code === 'ERR_QR_POLL_FORBIDDEN' || code === 'ERR_UNAUTHORIZED' || code === 'ERR_MOBILE_MASTER_TOKEN_REQUIRED') {
              teardownQr();
              qrState.state = 'ERROR';
              qrState.errorCode = code;
              renderModal();
              return;
            }
            throw new Error(code);
          }
          if (data && data.status) handleStatus(myRun, data, apiBase);
          if (qrState.state === 'PENDING' || qrState.state === 'SCANNED' || qrState.state === 'CHALLENGE_REQUIRED') {
            pollTimer = setTimeout(function () { startLongPoll(myRun, apiBase, 0); }, 150);
          }
        });
      })
      .catch(function () {
        if (!modalOpen || myRun !== activeRunId) return;
        if (qrState.state !== 'PENDING' && qrState.state !== 'SCANNED' && qrState.state !== 'CHALLENGE_REQUIRED') return;
        var nextFail = failCount + 1;
        var delay = Math.min(8000, 600 * Math.pow(2, Math.min(nextFail - 1, 4)));
        pollTimer = setTimeout(function () { startLongPoll(myRun, apiBase, nextFail); }, delay);
      });
  }

  function handleStatus(myRun, p, apiBase) {
    if (!modalOpen || myRun !== activeRunId) return;
    if (typeof p.version === 'number' && p.version > lastVersion) lastVersion = p.version;
    lastStatus = p.status;
    if (p.complianceFirewallZone) qrState.firewallZone = p.complianceFirewallZone;
    if (p.scanner) qrState.scanner = p.scanner;
    var cExp = p.confirmExpiresAt ? Date.parse(p.confirmExpiresAt) : NaN;
    if (isFinite(cExp)) qrState.confirmExpiresAtMs = cExp;

    if (p.status === 'SCANNED' || p.status === 'CHALLENGE_REQUIRED') {
      qrState.state = p.status === 'CHALLENGE_REQUIRED' || p.challengeRequired ? 'CHALLENGE_REQUIRED' : 'SCANNED';
      qrState.challengeDisplayCode = p.challengeDisplayCode || null;
      var dl = qrState.confirmExpiresAtMs || qrState.expiresAtMs;
      qrState.secondsRemaining = dl ? Math.max(0, Math.ceil((dl - Date.now()) / 1000)) : QR_SCANNED_CONFIRM_TTL_SEC;
      renderModal();
    } else if (p.status === 'AUTHORIZED' && p.authCode) {
      if (exchangingCode === p.authCode) return;
      exchangingCode = p.authCode;
      var token = qrState.qrToken;
      var secret = pollSecret;
      var verifier = codeVerifier;
      teardownQr();
      var exchangeRun = activeRunId;
      qrState.state = 'AUTHORIZING';
      qrState.challengeDisplayCode = null;
      renderModal();
      exchangeCode(exchangeRun, apiBase, token, p.authCode, secret, verifier);
    } else if (p.status === 'DENIED') {
      teardownQr();
      qrState.state = 'DENIED';
      qrState.errorCode = 'ERR_USER_DENIED';
      renderModal();
    } else if (p.status === 'EXPIRED' || p.status === 'REVOKED') {
      handleLocalExpiry(myRun);
    }
  }

  function exchangeCode(myRun, apiBase, qrToken, authCode, secret, verifier) {
    fetch(apiBase + '/exchange', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-QR-Poll-Secret': secret || '',
        'X-SM-Locale': getLocale(),
      },
      body: JSON.stringify({
        qrToken: qrToken,
        authCode: authCode,
        pollSecret: secret,
        codeVerifier: verifier,
      }),
    })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (body) {
          return { ok: res.ok, status: res.status, body: body };
        });
      })
      .then(function (r) {
        if (!modalOpen || myRun !== activeRunId) return;
        var b = r.body;
        if (!r.ok || !b || !b.success || !b.idToken || !b.accessToken || !b.profile) {
          qrState.state = 'ERROR';
          qrState.errorCode = normalizeErrorCode(b && b.errorCode, r.status, 'exchange');
          renderModal();
          return;
        }
        var cfg = effectiveConfig();
        var session = {
          protocolVersion: b.protocolVersion || '2.0',
          tokenType: 'Bearer',
          expiresIn: typeof b.expiresIn === 'number' ? b.expiresIn : 900,
          issuedAt: Date.now(),
          projectId: b.projectId || cfg.projectId,
          clientId: b.clientId || '',
          aud: b.aud || b.clientId || '',
          domain: b.domain || cfg.domain,
          firewallZone: b.firewallZone || cfg.firewallZone || null,
          unionId: b.unionId || b.profile.unionId,
          scopes: Array.isArray(b.scopes) ? b.scopes : ['openid', 'unionid'],
          jti: b.jti || '',
          idToken: b.idToken,
          accessToken: b.accessToken,
          refreshToken: b.refreshToken || '',
          profile: b.profile,
        };
        saveSession(session);
        qrState.state = 'AUTHORIZED';
        renderModal();
        notifyAuthChange(session);
        try {
          window.dispatchEvent(new CustomEvent('shinemight:auth-success', {
            detail: { projectId: session.projectId, session: session },
          }));
        } catch (_) {}
        if (typeof modalOverrides.onSuccess === 'function') {
          try { modalOverrides.onSuccess(session); } catch (_) {}
        }
        setTimeout(function () {
          if (modalOpen && qrState.state === 'AUTHORIZED') closeModal();
        }, 900);
      })
      .catch(function () {
        if (!modalOpen || myRun !== activeRunId) return;
        qrState.state = 'ERROR';
        qrState.errorCode = 'ERR_NETWORK_UNAVAILABLE';
        renderModal();
      });
  }

  function openLoginModal(opts) {
    modalOverrides = opts && typeof opts === 'object' ? opts : {};
    inlineMessage = '';
    pendingFirewallOAuth = null;
    currentView = modalOverrides.mode === 'qr'
      ? 'qr'
      : modalOverrides.mode === 'providers'
        ? 'providers'
        : 'methods';
    modalOpen = true;
    var cfgNow = effectiveConfig();
    var botBase = String(cfgNow.apiBase || '').replace(/\/v1\/qr\/?$/, '/v1/bot');
    ensureBotGuardReady(botBase);
    renderModal();
    if (currentView === 'qr') startQrSession(0);
  }

  function openQrLogin(opts) {
    var merged = {};
    if (opts && typeof opts === 'object') {
      for (var k in opts) merged[k] = opts[k];
    }
    merged.mode = 'qr';
    openLoginModal(merged);
  }

  function closeModal() {
    teardownQr();
    modalOpen = false;
    inlineMessage = '';
    pendingFirewallOAuth = null;
    renderModal();
  }

  function isPasskeyRuntimeSupported() {
    try {
      return (
        typeof window.PublicKeyCredential === 'function' &&
        typeof navigator !== 'undefined' &&
        Boolean(navigator.credentials) &&
        typeof navigator.credentials.get === 'function'
      );
    } catch (_) {
      return false;
    }
  }

  function pkB64uToBytes(str) {
    var clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    var pad = (4 - (clean.length % 4)) % 4;
    var bin = atob(clean + '==='.slice(0, pad));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function pkBytesToB64u(buf) {
    var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function mapPasskeyRuntimeError(err, loc) {
    var isEn = loc === 'en';
    var name = err && err.name ? String(err.name) : '';
    var msg = err && err.message ? String(err.message) : String(err || '');
    if (name === 'NotAllowedError' || msg === 'ERR_PASSKEY_CANCELLED') {
      return isEn ? 'Biometric / Passkey check cancelled.' : '已取消面容 / 指纹通行密钥验证，请重试';
    }
    if (msg === 'ERR_PASSKEY_NOT_FOUND') {
      return isEn
        ? 'No bound Passkey found on this device yet. Sign in once to enable Passkey.'
        : '本机尚未绑定通行密钥，请先登录一次并在账号安全中开启面容/指纹登录';
    }
    if (msg === 'ERR_PASSKEY_CLONE_DETECTED') {
      return isEn ? 'Passkey counter anomaly detected; please use QR sign-in.' : '检测到密钥状态异常，请改用沙发 App 扫码登录';
    }
    return isEn ? 'Passkey sign-in failed. Please retry or use QR sign-in.' : '面容 / 指纹验证未通过，请重试或改用扫码登录';
  }

  function signInWithPasskey(opts) {
    var cfg = effectiveConfig();
    var loc = (opts && opts.locale) || getLocale();
    if (!isPasskeyRuntimeSupported()) {
      return Promise.reject(new Error('ERR_PASSKEY_UNSUPPORTED'));
    }
    var passkeyBase = String((opts && opts.apiBase) || cfg.apiBase || '')
      .replace(/\/+$/, '')
      .replace(/\/v1\/qr\/?$/, '/v1/passkey');
    var projectId = (opts && opts.projectId) || cfg.projectId;
    var origin = window.location.origin;

    return fetch(passkeyBase + '/login/options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SM-Locale': loc },
      body: JSON.stringify({ projectId: projectId, origin: origin, hintHandle: opts && opts.hintHandle }),
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) { return { ok: r.ok, data: d }; });
      })
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.ok || !res.data.options || !res.data.options.challenge) {
          throw new Error((res.data && res.data.errorCode) || 'ERR_PASSKEY_VERIFY_FAILED');
        }
        var o = res.data.options;
        var pubKey = {
          challenge: pkB64uToBytes(o.challenge),
          rpId: o.rpId,
          timeout: o.timeout || 60000,
          userVerification: o.userVerification || 'preferred',
        };
        if (Array.isArray(o.allowCredentials)) {
          pubKey.allowCredentials = o.allowCredentials.map(function (c) {
            return { id: pkB64uToBytes(c.id), type: 'public-key', transports: c.transports };
          });
        }
        return navigator.credentials.get({ publicKey: pubKey }).then(function (assertion) {
          if (!assertion) throw new Error('ERR_PASSKEY_CANCELLED');
          var resp = assertion.response;
          return fetch(passkeyBase + '/login/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SM-Locale': loc },
            body: JSON.stringify({
              projectId: projectId,
              origin: origin,
              challenge: o.challenge,
              credentialId: pkBytesToB64u(assertion.rawId),
              clientDataJSON: pkBytesToB64u(resp.clientDataJSON),
              authenticatorData: pkBytesToB64u(resp.authenticatorData),
              signature: pkBytesToB64u(resp.signature),
            }),
          });
        });
      })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (b) {
          if (!r.ok || !b || !b.success || !b.idToken || !b.accessToken || !b.profile) {
            throw new Error((b && b.errorCode) || 'ERR_PASSKEY_VERIFY_FAILED');
          }
          var session = {
            protocolVersion: b.protocolVersion || '2.0',
            tokenType: 'Bearer',
            expiresIn: typeof b.expiresIn === 'number' ? b.expiresIn : 900,
            issuedAt: Date.now(),
            projectId: b.projectId || projectId,
            clientId: b.clientId || '',
            aud: b.aud || b.clientId || '',
            domain: b.domain || cfg.domain,
            firewallZone: b.firewallZone || cfg.firewallZone || null,
            unionId: b.unionId || b.profile.unionId,
            scopes: Array.isArray(b.scopes) ? b.scopes : ['openid', 'unionid', 'profile'],
            jti: b.jti || '',
            idToken: b.idToken,
            accessToken: b.accessToken,
            refreshToken: b.refreshToken || '',
            profile: b.profile,
          };
          saveSession(session);
          notifyAuthChange(session);
          try {
            window.dispatchEvent(new CustomEvent('shinemight:auth-success', {
              detail: { projectId: session.projectId, session: session, authMethod: 'passkey' },
            }));
          } catch (_) {}
          return session;
        });
      });
  }

  function registerPasskey(opts) {
    var cfg = effectiveConfig();
    var loc = (opts && opts.locale) || getLocale();
    if (!isPasskeyRuntimeSupported()) {
      return Promise.reject(new Error('ERR_PASSKEY_UNSUPPORTED'));
    }
    var projectId = (opts && opts.projectId) || cfg.projectId;
    var curSession = getSession(projectId);
    var token = (opts && opts.accessToken) || (curSession && curSession.accessToken) || '';
    if (!token) return Promise.reject(new Error('ERR_UNAUTHORIZED'));
    var passkeyBase = String((opts && opts.apiBase) || cfg.apiBase || '')
      .replace(/\/+$/, '')
      .replace(/\/v1\/qr\/?$/, '/v1/passkey');
    var origin = window.location.origin;

    return fetch(passkeyBase + '/register/options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-SM-Locale': loc },
      body: JSON.stringify({ projectId: projectId, origin: origin, deviceLabel: opts && opts.deviceLabel }),
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) { return { ok: r.ok, data: d }; });
      })
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.ok || !res.data.options) {
          throw new Error((res.data && res.data.errorCode) || 'ERR_PASSKEY_VERIFY_FAILED');
        }
        var o = res.data.options;
        var pubKey = {
          challenge: pkB64uToBytes(o.challenge),
          rp: o.rp,
          user: { id: pkB64uToBytes(o.user.id), name: o.user.name, displayName: o.user.displayName },
          pubKeyCredParams: o.pubKeyCredParams,
          timeout: o.timeout || 60000,
          attestation: o.attestation || 'none',
          authenticatorSelection: o.authenticatorSelection || { residentKey: 'preferred', userVerification: 'preferred' },
        };
        if (Array.isArray(o.excludeCredentials)) {
          pubKey.excludeCredentials = o.excludeCredentials.map(function (c) {
            return { id: pkB64uToBytes(c.id), type: 'public-key' };
          });
        }
        return navigator.credentials.create({ publicKey: pubKey }).then(function (cred) {
          if (!cred) throw new Error('ERR_PASSKEY_CANCELLED');
          var resp = cred.response;
          var transports = typeof resp.getTransports === 'function' ? resp.getTransports() : [];
          return fetch(passkeyBase + '/register/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-SM-Locale': loc },
            body: JSON.stringify({
              projectId: projectId,
              origin: origin,
              challenge: o.challenge,
              deviceLabel: opts && opts.deviceLabel,
              credentialId: pkBytesToB64u(cred.rawId),
              clientDataJSON: pkBytesToB64u(resp.clientDataJSON),
              attestationObject: pkBytesToB64u(resp.attestationObject),
              transports: transports,
            }),
          });
        });
      })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          if (!r.ok || !d || !d.ok) throw new Error((d && d.errorCode) || 'ERR_PASSKEY_VERIFY_FAILED');
          return d;
        });
      });
  }

  function resolvePasskeyBase(opts) {
    var cfg = effectiveConfig();
    return String((opts && opts.apiBase) || cfg.apiBase || '')
      .replace(/\/+$/, '')
      .replace(/\/v1\/qr\/?$/, '/v1/passkey');
  }

  function listPasskeys(opts) {
    var cfg = effectiveConfig();
    var loc = (opts && opts.locale) || getLocale();
    var projectId = (opts && opts.projectId) || cfg.projectId;
    var curSession = getSession(projectId);
    var token = (opts && opts.accessToken) || (curSession && curSession.accessToken) || '';
    if (!token) return Promise.reject(new Error('ERR_UNAUTHORIZED'));
    var base = resolvePasskeyBase(opts);
    return fetch(base + '/list?projectId=' + encodeURIComponent(projectId), {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, 'X-SM-Locale': loc },
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          if (!r.ok || !d || !d.ok) throw new Error((d && d.errorCode) || 'ERR_PASSKEY_VERIFY_FAILED');
          return { rpId: d.rpId || window.location.hostname, passkeys: Array.isArray(d.passkeys) ? d.passkeys : [] };
        });
      });
  }

  function renamePasskey(opts) {
    var cfg = effectiveConfig();
    var loc = (opts && opts.locale) || getLocale();
    var projectId = (opts && opts.projectId) || cfg.projectId;
    var curSession = getSession(projectId);
    var token = (opts && opts.accessToken) || (curSession && curSession.accessToken) || '';
    if (!token) return Promise.reject(new Error('ERR_UNAUTHORIZED'));
    var credentialId = String((opts && opts.credentialId) || '').trim();
    var deviceLabel = String((opts && opts.deviceLabel) || '').trim().slice(0, 64);
    if (!credentialId || !deviceLabel) return Promise.reject(new Error('ERR_PASSKEY_INVALID_DATA'));
    var base = resolvePasskeyBase(opts);
    return fetch(base + '/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-SM-Locale': loc },
      body: JSON.stringify({ projectId: projectId, origin: window.location.origin, credentialId: credentialId, deviceLabel: deviceLabel }),
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          if (!r.ok || !d || !d.ok) throw new Error((d && d.errorCode) || 'ERR_PASSKEY_VERIFY_FAILED');
          return d;
        });
      });
  }

  function revokePasskey(opts) {
    var cfg = effectiveConfig();
    var loc = (opts && opts.locale) || getLocale();
    var projectId = (opts && opts.projectId) || cfg.projectId;
    var curSession = getSession(projectId);
    var token = (opts && opts.accessToken) || (curSession && curSession.accessToken) || '';
    if (!token) return Promise.reject(new Error('ERR_UNAUTHORIZED'));
    var credentialId = String((opts && opts.credentialId) || '').trim();
    if (!credentialId) return Promise.reject(new Error('ERR_PASSKEY_INVALID_DATA'));
    var base = resolvePasskeyBase(opts);
    return fetch(base + '/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-SM-Locale': loc },
      body: JSON.stringify({ projectId: projectId, origin: window.location.origin, credentialId: credentialId }),
    })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          if (!r.ok || !d || !d.ok) throw new Error((d && d.errorCode) || 'ERR_PASSKEY_VERIFY_FAILED');
          return d;
        });
      });
  }

  function formatPasskeyTime(iso, isEn) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    if (isEn) {
      var ms = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return ms[d.getMonth()] + ' ' + d.getDate() + ', ' + hh + ':' + mm;
    }
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hh + ':' + mm;
  }

  function openPasskeyManager(opts) {
    var cfg = effectiveConfig();
    var loc = (opts && (opts.locale || opts.lang)) || getLocale();
    var isEn = String(loc).toLowerCase().indexOf('en') === 0;
    var projectId = (opts && opts.projectId) || cfg.projectId;
    var curSession = getSession(projectId);
    var token = (opts && opts.accessToken) || (curSession && curSession.accessToken) || '';

    var old = document.getElementById('sm-passkey-mgr-host');
    if (old && old.parentNode) old.parentNode.removeChild(old);

    var host = document.createElement('div');
    host.id = 'sm-passkey-mgr-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483645;';
    document.body.appendChild(host);
    var shadow = host.attachShadow({ mode: 'open' });

    var items = [];
    var loading = Boolean(token);
    var busy = false;
    var notice = '';
    var noticeOk = false;
    var editingId = '';
    var editingVal = '';
    var confirmRevokeId = '';

    function closeMgr() {
      if (host && host.parentNode) host.parentNode.removeChild(host);
    }

    function esc(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function paint() {
      var listHtml = '';
      if (!token) {
        listHtml = '<div class="empty">' + (isEn
          ? 'Please sign in first to view and manage your bound Passkeys.'
          : '请先登录当前账号，即可查看并管理已绑定的面容 / 指纹通行密钥。') + '</div>';
      } else if (loading) {
        listHtml = '<div class="empty">' + (isEn ? 'Loading bound devices...' : '正在同步已绑定设备...') + '</div>';
      } else if (!items.length) {
        listHtml = '<div class="empty">' + (isEn
          ? 'No Passkeys bound on this domain yet. Tap below to bind Face ID / Touch ID for zero-CAPTCHA sign-in.'
          : '当前站点暂未绑定面容 / 指纹通行密钥，点击下方按钮即可一键绑定，下次免验证码秒登。') + '</div>';
      } else {
        listHtml = items.map(function (it) {
          var isEditing = editingId === it.credentialId;
          var isConfirm = confirmRevokeId === it.credentialId;
          var bodyHtml = isEditing
            ? '<div class="edit-row"><input class="inp" type="text" maxlength="64" value="' + esc(editingVal) + '" data-pk-input="' + esc(it.credentialId) + '" />'
              + '<div class="acts"><button type="button" class="btn-sm ok" data-pk-save="' + esc(it.credentialId) + '">' + (isEn ? 'Save' : '保存') + '</button>'
              + '<button type="button" class="btn-sm" data-pk-cancel="1">' + (isEn ? 'Cancel' : '取消') + '</button></div></div>'
            : '<div class="row-top"><div class="meta"><div class="lbl">' + esc(it.deviceLabel || 'Passkey') + '</div>'
              + '<div class="sub">' + (isEn ? 'Last used: ' : '最近使用：') + esc(formatPasskeyTime(it.lastUsedAt || it.createdAt, isEn)) + '</div></div>'
              + '<div class="acts">'
              + '<button type="button" class="btn-sm" data-pk-edit="' + esc(it.credentialId) + '">' + (isEn ? 'Rename' : '重命名') + '</button>'
              + (isConfirm
                ? '<button type="button" class="btn-sm danger" data-pk-revoke-confirm="' + esc(it.credentialId) + '">' + (isEn ? 'Confirm' : '确认吊销') + '</button>'
                : '<button type="button" class="btn-sm warn" data-pk-revoke="' + esc(it.credentialId) + '">' + (isEn ? 'Revoke' : '吊销') + '</button>')
              + '</div></div>';
          return '<div class="item">' + bodyHtml + '</div>';
        }).join('');
      }

      shadow.innerHTML = ''
        + '<style>'
        + ':host{all:initial;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC",sans-serif;}'
        + '.bg{position:fixed;inset:0;background:rgba(0,0,0,.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);display:flex;align-items:center;justify-content:center;padding:16px;overscroll-behavior:none;}'
        + '.card{width:100%;max-width:440px;max-height:86vh;display:flex;flex-direction:column;background:#121214;border:1px solid rgba(255,255,255,.12);border-radius:22px;color:#fff;box-shadow:0 24px 64px rgba(0,0,0,.72);overflow:hidden;}'
        + '.hd{display:flex;align-items:center;justify-content:space-between;padding:18px 20px 14px;border-bottom:1px solid rgba(255,255,255,.08);}'
        + '.ttl{font-size:16px;font-weight:700;letter-spacing:-.01em;}'
        + '.subhd{font-size:12px;color:#A1A1AA;margin-top:2px;}'
        + '.xbtn{width:32px;height:32px;border-radius:999px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:#E4E4E7;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;-webkit-touch-callout:none;user-select:none;flex-shrink:0;}'
        + '.bd{padding:14px 20px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:10px;}'
        + '.item{background:#1C1C1E;border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:12px 14px;}'
        + '.row-top{display:flex;align-items:center;justify-content:space-between;gap:10px;}'
        + '.meta{min-width:0;flex:1;}'
        + '.lbl{font-size:14px;font-weight:600;color:#F4F4F5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '.sub{font-size:11px;color:#A1A1AA;margin-top:3px;}'
        + '.acts{display:flex;align-items:center;gap:6px;flex-shrink:0;}'
        + '.btn-sm{height:30px;padding:0 11px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#E4E4E7;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;-webkit-touch-callout:none;user-select:none;}'
        + '.btn-sm.ok{background:#10B981;border-color:#10B981;color:#041A12;font-weight:600;}'
        + '.btn-sm.warn{color:#FCA5A5;border-color:rgba(248,113,113,.3);background:rgba(248,113,113,.1);}'
        + '.btn-sm.danger{background:#EF4444;border-color:#EF4444;color:#fff;font-weight:600;}'
        + '.edit-row{display:flex;flex-direction:column;gap:8px;}'
        + '.inp{width:100%;box-sizing:border-box;height:36px;padding:0 12px;border-radius:10px;border:1px solid rgba(16,185,129,.45);background:#09090B;color:#fff;font-size:13px;outline:none;user-select:text;-webkit-user-select:text;}'
        + '.empty{padding:22px 12px;text-align:center;color:#A1A1AA;font-size:13px;line-height:1.55;}'
        + '.msg{font-size:12px;padding:9px 12px;border-radius:10px;line-height:1.45;}'
        + '.msg.ok{background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);color:#6EE7B7;}'
        + '.msg.err{background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.35);color:#FCA5A5;}'
        + '.ft{padding:14px 20px calc(16px + env(safe-area-inset-bottom,0px));border-top:1px solid rgba(255,255,255,.08);display:flex;gap:10px;}'
        + '.cta{flex:1;height:42px;border-radius:12px;border:0;background:#10B981;color:#041A12;font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;-webkit-touch-callout:none;user-select:none;}'
        + '.cta:disabled{opacity:.55;cursor:not-allowed;}'
        + '@media(max-width:767px){.bg{align-items:flex-end;padding:0;}.card{max-width:none;border-radius:22px 22px 0 0;border-bottom:0;}}'
        + '</style>'
        + '<div class="bg" data-pk-bg="1"><div class="card" role="dialog" aria-modal="true">'
        + '<div class="hd"><div><div class="ttl">' + (isEn ? 'Passkey Devices' : '面容 / 指纹通行密钥管理') + '</div>'
        + '<div class="subhd">' + (isEn ? 'Zero-CAPTCHA biometric sign-in · Per-domain hardware isolated' : '已绑设备免验证码秒登 · 按域名硬件密钥隔离') + '</div></div>'
        + '<button type="button" class="xbtn" data-pk-close="1" aria-label="Close">✕</button></div>'
        + '<div class="bd">'
        + (notice ? '<div class="msg ' + (noticeOk ? 'ok' : 'err') + '">' + esc(notice) + '</div>' : '')
        + listHtml
        + '</div>'
        + '<div class="ft">'
        + (token
          ? '<button type="button" class="cta" data-pk-bind="1"' + (busy ? ' disabled' : '') + '>' + (busy ? (isEn ? 'Verifying...' : '正在唤起本机验证...') : (isEn ? '+ Bind This Device' : '+ 绑定当前设备面容 / 指纹')) + '</button>'
          : '<button type="button" class="cta" data-pk-open-login="1">' + (isEn ? 'Sign In First' : '先登录账号') + '</button>')
        + '</div></div></div>';

      var bg = shadow.querySelector('[data-pk-bg]');
      if (bg) bg.addEventListener('click', function (e) { if (e.target === bg) closeMgr(); });
      var xbtn = shadow.querySelector('[data-pk-close]');
      if (xbtn) xbtn.addEventListener('click', closeMgr);
      var openLoginBtn = shadow.querySelector('[data-pk-open-login]');
      if (openLoginBtn) openLoginBtn.addEventListener('click', function () { closeMgr(); openLoginModal(); });
      var bindBtn = shadow.querySelector('[data-pk-bind]');
      if (bindBtn) bindBtn.addEventListener('click', function () {
        if (busy) return;
        busy = true;
        notice = '';
        paint();
        registerPasskey({ projectId: projectId, accessToken: token, locale: loc }).then(
          function () {
            busy = false;
            noticeOk = true;
            notice = isEn ? 'Device Passkey bound successfully.' : '当前设备面容 / 指纹通行密钥已绑定，下次免验证码秒登。';
            refresh();
          },
          function (err) {
            busy = false;
            noticeOk = false;
            notice = mapPasskeyRuntimeError(err, loc);
            paint();
          }
        );
      });
      var editBtns = shadow.querySelectorAll('[data-pk-edit]');
      for (var i = 0; i < editBtns.length; i++) {
        editBtns[i].addEventListener('click', function (ev) {
          var cid = ev.currentTarget.getAttribute('data-pk-edit');
          var found = items.filter(function (x) { return x.credentialId === cid; })[0];
          editingId = cid || '';
          editingVal = (found && found.deviceLabel) || '';
          confirmRevokeId = '';
          paint();
          var inp = shadow.querySelector('[data-pk-input]');
          if (inp) { inp.focus(); inp.select(); }
        });
      }
      var inpEl = shadow.querySelector('[data-pk-input]');
      if (inpEl) inpEl.addEventListener('input', function (ev) { editingVal = ev.target.value; });
      var cancelBtn = shadow.querySelector('[data-pk-cancel]');
      if (cancelBtn) cancelBtn.addEventListener('click', function () { editingId = ''; paint(); });
      var saveBtn = shadow.querySelector('[data-pk-save]');
      if (saveBtn) saveBtn.addEventListener('click', function (ev) {
        var cid = ev.currentTarget.getAttribute('data-pk-save');
        var nextLbl = String(editingVal || '').trim().slice(0, 64);
        if (!nextLbl) return;
        var prevItems = items.slice();
        items = items.map(function (x) { return x.credentialId === cid ? Object.assign({}, x, { deviceLabel: nextLbl }) : x; });
        editingId = '';
        notice = '';
        paint();
        renamePasskey({ projectId: projectId, accessToken: token, credentialId: cid, deviceLabel: nextLbl, locale: loc }).then(
          function () {
            noticeOk = true;
            notice = isEn ? 'Device label updated.' : '设备名称已更新。';
            paint();
          },
          function (err) {
            items = prevItems;
            noticeOk = false;
            notice = mapPasskeyRuntimeError(err, loc);
            paint();
          }
        );
      });
      var revBtns = shadow.querySelectorAll('[data-pk-revoke]');
      for (var j = 0; j < revBtns.length; j++) {
        revBtns[j].addEventListener('click', function (ev) {
          confirmRevokeId = ev.currentTarget.getAttribute('data-pk-revoke') || '';
          editingId = '';
          paint();
        });
      }
      var revConfBtns = shadow.querySelectorAll('[data-pk-revoke-confirm]');
      for (var k = 0; k < revConfBtns.length; k++) {
        revConfBtns[k].addEventListener('click', function (ev) {
          var cid = ev.currentTarget.getAttribute('data-pk-revoke-confirm');
          var prevItems = items.slice();
          items = items.filter(function (x) { return x.credentialId !== cid; });
          confirmRevokeId = '';
          notice = '';
          paint();
          revokePasskey({ projectId: projectId, accessToken: token, credentialId: cid, locale: loc }).then(
            function () {
              noticeOk = true;
              notice = isEn ? 'Passkey revoked.' : '该设备通行密钥已吊销，原设备将无法继续免密登录。';
              paint();
            },
            function (err) {
              items = prevItems;
              noticeOk = false;
              notice = mapPasskeyRuntimeError(err, loc);
              paint();
            }
          );
        });
      }
    }

    function refresh() {
      if (!token) { loading = false; paint(); return; }
      loading = true;
      paint();
      listPasskeys({ projectId: projectId, accessToken: token, locale: loc }).then(
        function (res) {
          loading = false;
          items = res.passkeys || [];
          paint();
        },
        function (err) {
          loading = false;
          noticeOk = false;
          notice = mapPasskeyRuntimeError(err, loc);
          paint();
        }
      );
    }

    refresh();
    return { close: closeMgr, refresh: refresh };
  }

  function handlePasskeyModalLogin() {
    var loc = getLocale();
    inlineMessage = loc === 'en' ? 'Waiting for Face ID / Touch ID...' : '正在唤起本机面容 / 指纹通行密钥...';
    renderModal();
    signInWithPasskey({ locale: loc }).then(
      function (session) {
        if (typeof modalOverrides.onSuccess === 'function') {
          try { modalOverrides.onSuccess(session); } catch (_) {}
        }
        closeModal();
      },
      function (err) {
        inlineMessage = mapPasskeyRuntimeError(err, loc);
        renderModal();
      }
    );
  }

  /* =========================================================================
   * 6. Global Public API & Event Delegation
   * ========================================================================= */
  window.ShineMightAuth = {
    open: openLoginModal,
    openLoginModal: openLoginModal,
    openQrLogin: openQrLogin,
    isPasskeySupported: isPasskeyRuntimeSupported,
    signInWithPasskey: signInWithPasskey,
    registerPasskey: registerPasskey,
    listPasskeys: listPasskeys,
    renamePasskey: renamePasskey,
    revokePasskey: revokePasskey,
    openPasskeyManager: openPasskeyManager,
    startSofaYesOAuth: startSofaYesOAuth,
    handleOAuthReturnCallback: handleOAuthReturnCallback,
    close: closeModal,
    closeModal: closeModal,
    getSession: function (pid) { return getSession(pid); },
    getLastUser: function (pid) { return getLastUser(pid); },
    clearLastUser: function (pid) { return clearLastUser(pid); },
    logout: function (pid) { logout(pid); },
    onAuthChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      authListeners.push(fn);
      return function () {
        var i = authListeners.indexOf(fn);
        if (i >= 0) authListeners.splice(i, 1);
      };
    },
    getConfig: function () { return effectiveConfig(); },
    getProviders: function () { return CANONICAL_PROVIDERS.slice(); },
    buildOAuthHandoffUrl: buildOAuthHandoffUrl,
    encodeQrToSvg: encodeQrToSvg,
    mapError: function (code, locale, httpStatus, context) {
      return mapError(code, locale || getLocale(), httpStatus, context);
    },
    normalizeErrorCode: normalizeErrorCode,
  };
  window.ShineMightQrAuth = window.ShineMightAuth;

  document.addEventListener('keydown', function (ev) {
    if (modalOpen && ev.key === 'Escape') closeModal();
  });

  document.addEventListener('click', function (ev) {
    var target = ev.target;
    if (!target || !target.closest) return;
    var pkMgrTrigger = target.closest('[data-sm-passkey-manage]');
    if (pkMgrTrigger) {
      ev.preventDefault();
      openPasskeyManager();
      return;
    }
    var trigger = target.closest('[data-sm-qr-login],[data-sm-login]');
    if (!trigger) return;
    if (document.documentElement.getAttribute('data-matrix-auth-ui') === 'custom' && !trigger.hasAttribute('data-sm-force')) {
      return;
    }
    ev.preventDefault();
    var mode = trigger.getAttribute('data-sm-qr-login') === 'methods' || trigger.hasAttribute('data-sm-login')
      ? 'methods'
      : 'qr';
    openLoginModal({ mode: mode });
  });

  window.addEventListener('sm:open-login', function (ev) {
    var detail = (ev && ev.detail) || {};
    if (document.documentElement.getAttribute('data-matrix-auth-ui') === 'custom' && !detail.force) {
      return;
    }
    openLoginModal(detail);
  });

  if (typeof MutationObserver !== 'undefined') {
    try {
      new MutationObserver(function () {
        if (modalOpen) renderModal();
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    } catch (_) {}
  }
})();
