/**
 * ShineMight OS Full-Matrix App Store & In-App Satisfaction Rating Runtime v1.0
 * (Zero-Dependency Self-Contained Vanilla JS · Shadow DOM Isolated)
 *
 * - Apple Dark Glassmorphism (#000000 / #121214 / #1C1C1E, border-white/10, emerald/gold glow)
 * - Mobile-First (<768px Bottom Sheet with grabber, GPU transform drag-to-dismiss + velocity check,
 *   safe-area insets) & Desktop Centered Glass Modal, 120Hz spring physics
 * - Full multi-round cancel/snooze timing state machine (R1: 14d/+4 or 7d on version bump,
 *   R2: 45d/+8 + explicit opt-out, R3: 180d mute, Opt-out: permanent auto-mute, Completed: 180d or major bump)
 * - Cross-Modal Mutex (`sm_engagement_modal_lock_v1`) shared with `matrix-notifications` (same-session & 24h guard)
 * - Strict BU-02 FinMatrix Compliance Firewall isolation (`data-firewall-zone`, isolated cabin namespace & endpoint)
 * - Two-Path Sentiment Routing: 4-5★ -> Native iOS/Android Review Bridge or Store URL / Praise Note;
 *   1-3★ -> Seamless In-App Satisfaction Feedback Sheet with real POST + offline outbox retry
 * - 100% Locale-Strict (zh/en) · Official brand names: 沙发 / 沙发 SofaYes, 沙发音乐 SofaMusic
 * - Exposes window.ShineMightRating
 */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__SM_MATRIX_RATING_INIT__) return;
  window.__SM_MATRIX_RATING_INIT__ = true;

  var DAY_MS = 24 * 60 * 60 * 1000;
  var SESSION_GAP_MS = 30 * 60 * 1000;
  var MIN_ACTIVE_SESSIONS = 3;
  var MIN_DAYS_SINCE_FIRST_VISIT = 2;
  var MIN_POSITIVE_MOMENTS = 2;
  var CROSS_MODAL_MUTEX_KEY = 'sm_engagement_modal_lock_v1';
  var CROSS_MODAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;
  var COOLDOWN_R1_DAYS = 14;
  var COOLDOWN_R1_VERSION_BUMP_DAYS = 7;
  var COOLDOWN_R1_ADDITIONAL_SESSIONS = 4;
  var COOLDOWN_R2_DAYS = 45;
  var COOLDOWN_R2_ADDITIONAL_SESSIONS = 8;
  var SUPPRESS_R3_DAYS = 180;
  var SUPPRESS_COMPLETED_DAYS = 180;
  var DEFAULT_TELEMETRY_ORIGIN = 'https://telemetry.shinemight.com';
  var MAX_OUTBOX = 25;

  var FINMATRIX_SET = {
    xpayes: true,
    itisdeal: true,
    usdfirm: true,
    itiscoin: true,
    asdcoin: true,
  };

  var SENSITIVE_PATH_RE =
    /\/(checkout|pay|payment|cashier|withdraw|deposit|sign|trade\/confirm|kyc|onboarding)(\/|$|\?)/i;

  function cleanSeg(val) {
    return String(val || 'default')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
  }

  function genId(prefix) {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return prefix + '_' + window.crypto.randomUUID().slice(0, 12);
      }
    } catch (_) {}
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* =========================================================================
   * 1. Script Tag Config Discovery & BU-02 Isolation Setup
   * ========================================================================= */
  var LIVE_CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;

  function resolveDefaultConsoleOrigin() {
    try {
      var host = (window.location && window.location.hostname) || '';
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return 'http://127.0.0.1:3001';
      }
    } catch (_) {}
    return 'https://app.sofayes.com';
  }

  function readScriptConfig() {
    var cfg = {
      projectId: 'sofayes',
      appName: '沙发 SofaYes',
      appNameEn: 'SofaYes',
      domain: (window.location && window.location.hostname) || 'sofayes.com',
      appVersion: '1.0.0',
      bu: 'BU-01',
      firewallZone: '',
      iosStoreUrl: '',
      androidStoreUrl: '',
      betaUrl: '',
      feedbackEndpoint: '',
      consoleOrigin: resolveDefaultConsoleOrigin(),
    };
    try {
      var cur = document.currentScript;
      var list = cur ? [cur] : [];
      var found = document.querySelectorAll('script[src*="matrix-rating"],script#shinemight-matrix-rating');
      for (var i = 0; i < found.length; i++) list.push(found[i]);
      for (var j = 0; j < list.length; j++) {
        var el = list[j];
        if (!el || !el.getAttribute) continue;
        var pid = el.getAttribute('data-project-id');
        if (pid) cfg.projectId = pid.trim();
        var an = el.getAttribute('data-app-name');
        if (an) cfg.appName = an.trim();
        var ane = el.getAttribute('data-app-name-en');
        if (ane) cfg.appNameEn = ane.trim();
        var dom = el.getAttribute('data-domain');
        if (dom) cfg.domain = dom.trim();
        var ver = el.getAttribute('data-app-version');
        if (ver) cfg.appVersion = ver.trim();
        var bu = el.getAttribute('data-bu');
        if (bu) cfg.bu = bu.trim().toUpperCase();
        var fw = el.getAttribute('data-firewall-zone');
        if (fw !== null && fw.trim()) cfg.firewallZone = fw.trim();
        var ios = el.getAttribute('data-ios-store-url');
        if (ios) cfg.iosStoreUrl = ios.trim();
        var andr = el.getAttribute('data-android-store-url');
        if (andr) cfg.androidStoreUrl = andr.trim();
        var beta = el.getAttribute('data-beta-url');
        if (beta) cfg.betaUrl = beta.trim();
        var ep = el.getAttribute('data-feedback-endpoint');
        if (ep) cfg.feedbackEndpoint = ep.trim();
        var co = el.getAttribute('data-console-origin');
        if (co !== null) {
          var coTrim = co.trim();
          if (coTrim === 'same-origin' || coTrim === 'self' || coTrim === '/') {
            cfg.consoleOrigin =
              window.location && window.location.origin && window.location.origin !== 'null'
                ? window.location.origin
                : '';
          } else if (coTrim) {
            cfg.consoleOrigin = coTrim.replace(/\/+$/, '');
          }
        }
        if (pid) break;
      }
    } catch (_) {}

    var pidKey = cleanSeg(cfg.projectId).replace(/-web$|-app$/, '');
    var isCabin = cfg.bu === 'BU-02' || Boolean(cfg.firewallZone) || Boolean(FINMATRIX_SET[pidKey]);
    cfg.isolatedCabin = isCabin;
    if (isCabin && !cfg.firewallZone) {
      cfg.firewallZone = 'FIREWALL_ZONE_ISOLATED_' + pidKey.toUpperCase();
    }
    if (!cfg.feedbackEndpoint) {
      cfg.feedbackEndpoint = isCabin
        ? DEFAULT_TELEMETRY_ORIGIN + '/ingest/cabin/' + pidKey
        : DEFAULT_TELEMETRY_ORIGIN + '/ingest/matrix';
    }
    return cfg;
  }

  var config = readScriptConfig();
  var sessionId = genId(config.isolatedCabin ? 'cab_' + cleanSeg(config.projectId) : 'ses');

  var stateStorageKey = config.isolatedCabin
    ? 'sm_rating_cabin_' + cleanSeg(config.firewallZone) + '_' + cleanSeg(config.projectId) + '_v1'
    : 'sm_rating_state_' + cleanSeg(config.projectId) + '_v1';

  var outboxStorageKey = config.isolatedCabin
    ? 'sm_rating_outbox_cabin_' + cleanSeg(config.firewallZone) + '_' + cleanSeg(config.projectId) + '_v1'
    : 'sm_rating_outbox_' + cleanSeg(config.projectId) + '_v1';

  /* =========================================================================
   * 2. Locale Detection & 100% Locale-Strict Bilingual Copy Catalog
   * ========================================================================= */
  var forcedLocale = null;

  function detectLocale() {
    if (forcedLocale === 'zh' || forcedLocale === 'en') return forcedLocale;
    try {
      var lang = (document.documentElement.lang || '').trim().toLowerCase();
      if (lang.indexOf('en') === 0) return 'en';
      if (lang.indexOf('zh') === 0) return 'zh';
      if (navigator.language && navigator.language.toLowerCase().indexOf('en') === 0) return 'en';
    } catch (_) {}
    return 'zh';
  }

  function displayAppName(loc) {
    return loc === 'en' ? (config.appNameEn || config.appName) : config.appName;
  }

  var COPY = {
    zh: {
      closeAria: '关闭评分弹框',
      starHint: '轻触星级即可评分',
      firewallNotice: 'BU-02 合规隔离舱 · 本次满意度数据仅保存在当前独立域内，绝不跨舱共享',
      stars: [
        { stars: 1, emoji: '😣', label: '很不满意' },
        { stars: 2, emoji: '😕', label: '体验一般' },
        { stars: 3, emoji: '🙂', label: '还可以改进' },
        { stars: 4, emoji: '😊', label: '很顺手' },
        { stars: 5, emoji: '🤩', label: '超级喜欢' },
      ],
      rounds: {
        1: {
          badge: '体验反馈',
          title: '喜欢 {appName} 吗？',
          subtitle: '点亮星星告诉我们真实感受，你的每一条建议都在让产品变得更顺手。',
          quickPos: '很满意',
          quickImp: '还可以改进',
          snooze: '以后再说',
          optOut: null,
          prominentOptOut: false,
        },
        2: {
          badge: '体验回访',
          title: '好久不见，最近用得顺手吗？',
          subtitle: '又陪伴你走过了一段时光，这次愿意花 10 秒告诉我们使用感受吗？',
          quickPos: '用得很满意',
          quickImp: '有地方可优化',
          snooze: '稍后再说',
          optOut: '不再提醒',
          prominentOptOut: false,
        },
        3: {
          badge: '轻提示',
          title: '最后一次轻轻打扰',
          subtitle: '我们很珍惜你的真实体验；如果现在不方便，点击「不再提醒」即可彻底静默。',
          quickPos: '给出好评',
          quickImp: '提点建议',
          snooze: '先放一放',
          optOut: '不再提醒',
          prominentOptOut: true,
        },
      },
      store: {
        badge: '感谢认可',
        title: '太棒了！谢谢你喜欢 {appName}',
        iosNativeSub: '将直接唤起苹果系统原生评分弹窗，无需离开当前页面。',
        androidNativeSub: '将直接唤起应用内商店评分弹窗，几秒即可完成鼓励。',
        webSub: '你的五星鼓励能帮更多朋友发现我们，花 5 秒在应用商店点亮好评吧。',
        desktopSub: '很高兴为你带来顺手体验！你可以前往移动商店支持我们，或直接留下一句赞美寄语。',
        iosCta: '前往 App Store 评分',
        androidCta: '前往 Google Play 评分',
        betaCta: '打开内测反馈通道',
        desktopPraiseCta: '留下赞美寄语',
        desktopStoreCta: '打开移动商店页面',
        praisePlaceholder: '告诉我们你最喜欢的功能或细节（选填）...',
        praiseSubmit: '发送赞美寄语',
        betaNotice: '应用商店页面正在准备中，将为你打开内测体验通道。',
        skip: '下次再去',
      },
      feedback: {
        badge: '站内改进直通车',
        title: '告诉我们哪里还可以做得更好',
        subtitle: '你的真实建议会直达产品与研发团队，无需跳转到外部商店。',
        tagsLabel: '最影响体验的方面（可多选）',
        tags: [
          { id: 'performance', label: '性能流畅度' },
          { id: 'ui_layout', label: '界面排版' },
          { id: 'feature_request', label: '功能建议' },
          { id: 'content_reco', label: '内容推荐' },
          { id: 'network_stability', label: '网络稳定性' },
          { id: 'other', label: '其他问题' },
        ],
        detailPh: '具体遇到的问题或期待新增的功能（哪怕一句话也很有帮助）...',
        contactLabel: '联系方式（选填，便于修复后回访）',
        contactPh: '沙发账号 / 邮箱 / 微信（可留空）',
        submit: '提交改进建议',
        submitting: '正在提交...',
        back: '重选星级',
      },
      done: {
        storeTitle: '感谢你的五星支持！',
        storeSub: '你的鼓励是 {appName} 持续打磨 120Hz 丝滑体验的最大动力。',
        deliveredTitle: '已收到你的宝贵建议',
        deliveredSub: '反馈已直达产品团队，我们会认真跟进并在后续版本持续优化。',
        queuedTitle: '反馈已安全暂存本地',
        queuedSub: '当前网络暂不可达，已加入本地待发队列，联网后将自动送达产品团队。',
        praiseTitle: '收到你的温暖赞美！',
        praiseSub: '你的寄语已转达给团队成员，祝你每天使用都顺心舒畅。',
        btn: '完成',
      },
      errors: {
        ERR_EMPTY_FEEDBACK: '请至少选择一个标签或写下一句具体建议，方便我们精准改进。',
        ERR_STORE_URL_UNAVAILABLE: '应用商店页面正在准备中，欢迎直接留下赞美寄语支持团队。',
      },
    },
    en: {
      closeAria: 'Close rating prompt',
      starHint: 'Tap a star to rate',
      firewallNotice: 'BU-02 Isolated Compliance Cabin · Feedback stays strictly within this cabin and is never cross-shared',
      stars: [
        { stars: 1, emoji: '😣', label: 'Frustrating' },
        { stars: 2, emoji: '😕', label: 'Needs work' },
        { stars: 3, emoji: '🙂', label: 'Room to grow' },
        { stars: 4, emoji: '😊', label: 'Really good' },
        { stars: 5, emoji: '🤩', label: 'Love it' },
      ],
      rounds: {
        1: {
          badge: 'Quick Feedback',
          title: 'Enjoying {appName}?',
          subtitle: 'Tap a star to share how it feels—every note helps us polish your experience.',
          quickPos: 'Loving it',
          quickImp: 'Can be better',
          snooze: 'Maybe later',
          optOut: null,
          prominentOptOut: false,
        },
        2: {
          badge: 'Gentle Check-In',
          title: "How's {appName} treating you?",
          subtitle: "We've spent a little more time together—got 10 seconds to share how it feels?",
          quickPos: 'Feeling great',
          quickImp: 'Needs polish',
          snooze: 'Remind me later',
          optOut: "Don't ask again",
          prominentOptOut: false,
        },
        3: {
          badge: 'Final Check-In',
          title: 'One last quick check-in',
          subtitle: 'Your perspective matters—if now is not a good time, tap "Don\'t ask again" to silence this for good.',
          quickPos: 'Share a rating',
          quickImp: 'Send suggestions',
          snooze: 'Skip for now',
          optOut: "Don't ask again",
          prominentOptOut: true,
        },
      },
      store: {
        badge: 'Thank You',
        title: 'Awesome! So glad you love {appName}',
        iosNativeSub: 'Opens the native Apple review sheet right here without leaving the app.',
        androidNativeSub: 'Opens Google Play In-App Review smoothly right inside the app.',
        webSub: 'A quick store rating helps more people discover us—it only takes 5 seconds.',
        desktopSub: 'Thrilled you are enjoying the experience! Leave a quick note for the team or open the mobile store page.',
        iosCta: 'Rate on App Store',
        androidCta: 'Rate on Google Play',
        betaCta: 'Open Beta Feedback Hub',
        desktopPraiseCta: 'Leave a kind note',
        desktopStoreCta: 'Open Mobile Store',
        praisePlaceholder: 'Tell us what you enjoyed most (optional)...',
        praiseSubmit: 'Send Kind Note',
        betaNotice: 'Store listing is in beta—opening our beta feedback hub instead.',
        skip: 'Maybe next time',
      },
      feedback: {
        badge: 'Direct Product Feedback',
        title: 'How can we make this better?',
        subtitle: 'Your honest note goes straight to our product team—no store redirect needed.',
        tagsLabel: 'What stood out most? (Select any)',
        tags: [
          { id: 'performance', label: 'Speed & Smoothness' },
          { id: 'ui_layout', label: 'Layout & Design' },
          { id: 'feature_request', label: 'Feature Ideas' },
          { id: 'content_reco', label: 'Content & Picks' },
          { id: 'network_stability', label: 'Connection & Sync' },
          { id: 'other', label: 'Something Else' },
        ],
        detailPh: 'Share what felt off or what you wish existed—even one line helps...',
        contactLabel: 'Contact handle (optional, for follow-up)',
        contactPh: 'SofaYes ID / Email (optional)',
        submit: 'Send Feedback',
        submitting: 'Sending...',
        back: 'Change stars',
      },
      done: {
        storeTitle: 'Thank you for your support!',
        storeSub: 'Your encouragement keeps {appName} pushing for an even smoother experience.',
        deliveredTitle: 'Feedback received',
        deliveredSub: 'Your note reached our product team directly. We review every single submission.',
        queuedTitle: 'Saved to local outbox',
        queuedSub: 'You appear offline right now—we queued your note and will deliver it automatically once online.',
        praiseTitle: 'Thank you for the kind words!',
        praiseSub: 'We passed your note along to the team. Wishing you a great day ahead.',
        btn: 'Done',
      },
      errors: {
        ERR_EMPTY_FEEDBACK: 'Please pick at least one topic tag or write a brief note so we know how to help.',
        ERR_STORE_URL_UNAVAILABLE: 'Store listing is not live yet—feel free to leave a quick note for the team below.',
      },
    },
  };

  function fmt(tpl, loc) {
    return String(tpl || '').replace(/\{appName\}/g, displayAppName(loc));
  }

  /* =========================================================================
   * 3. Storage, Semver, Cross-Modal Mutex & Timing State Machine
   * ========================================================================= */
  var memFallback = {};
  function storeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return Object.prototype.hasOwnProperty.call(memFallback, key) ? memFallback[key] : null;
    }
  }
  function storeSet(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_) {
      memFallback[key] = String(val);
    }
  }
  function storeRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (_) {
      delete memFallback[key];
    }
  }

  function parseSemver(v) {
    if (!v) return null;
    var m = String(v).trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (!m) return null;
    return { major: parseInt(m[1], 10) || 0, minor: parseInt(m[2] || '0', 10) || 0, patch: parseInt(m[3] || '0', 10) || 0 };
  }

  function compareUpgrade(fromV, toV) {
    var a = parseSemver(fromV), b = parseSemver(toV);
    if (!a || !b) return 'none';
    if (b.major > a.major) return 'major';
    if (b.major < a.major) return 'none';
    if (b.minor > a.minor) return 'minor';
    if (b.minor < a.minor) return 'none';
    if (b.patch > a.patch) return 'patch';
    return 'none';
  }

  function createFreshState(now) {
    return {
      schemaVersion: 1,
      phase: 'IDLE',
      firstVisitAtMs: now,
      lastActiveAtMs: now,
      activeSessions: 1,
      positiveMoments: 0,
      positiveMomentLog: [],
      roundsPrompted: 0,
      lastPromptedAtMs: null,
      lastDismissedAtMs: null,
      lastDismissAction: null,
      sessionsAtLastDismiss: 0,
      versionAtLastDismiss: null,
      optedOutAtMs: null,
      completedAtMs: null,
      completedOutcome: null,
      versionAtCompletion: null,
      lastSelectedStars: null,
      lastStoreChannel: null,
      appVersion: config.appVersion || '1.0.0',
    };
  }

  function loadState() {
    var now = Date.now();
    try {
      var raw = storeGet(stateStorageKey);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.schemaVersion === 1 && typeof parsed.firstVisitAtMs === 'number') {
          var merged = createFreshState(parsed.firstVisitAtMs);
          for (var k in parsed) {
            if (Object.prototype.hasOwnProperty.call(parsed, k)) merged[k] = parsed[k];
          }
          merged.appVersion = config.appVersion || merged.appVersion || '1.0.0';
          return merged;
        }
      }
    } catch (_) {}
    var fresh = createFreshState(now);
    storeSet(stateStorageKey, JSON.stringify(fresh));
    return fresh;
  }

  var state = loadState();

  function saveState(next) {
    state = next;
    storeSet(stateStorageKey, JSON.stringify(next));
  }

  function recordSessionStart() {
    var now = Date.now();
    if (now - state.lastActiveAtMs >= SESSION_GAP_MS) {
      state.activeSessions = (state.activeSessions || 1) + 1;
    }
    state.lastActiveAtMs = Math.max(state.lastActiveAtMs || 0, now);
    state.appVersion = config.appVersion || state.appVersion;
    saveState(state);
  }

  function readMutexLock() {
    try {
      var raw = storeGet(CROSS_MODAL_MUTEX_KEY);
      if (!raw) return null;
      if (/^\d+$/.test(raw.trim())) return { source: 'push_permission', shownAtMs: Number(raw.trim()) };
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return null;
      var ts =
        typeof obj.shownAtMs === 'number'
          ? obj.shownAtMs
          : typeof obj.timestamp === 'number'
            ? obj.timestamp
            : typeof obj.lastShownAt === 'number'
              ? obj.lastShownAt
              : null;
      if (ts === null) return null;
      return {
        source: obj.source || 'push_permission',
        sessionId: obj.sessionId || '',
        shownAtMs: ts,
        projectId: obj.projectId || '',
        firewallZone: obj.firewallZone || '',
      };
    } catch (_) {
      return null;
    }
  }

  function touchMutexLock() {
    var payload = {
      source: 'app_rating',
      sessionId: sessionId,
      shownAtMs: Date.now(),
      projectId: config.projectId,
    };
    if (config.firewallZone) payload.firewallZone = config.firewallZone;
    storeSet(CROSS_MODAL_MUTEX_KEY, JSON.stringify(payload));
  }

  function checkDnd() {
    try {
      if (window.location && SENSITIVE_PATH_RE.test(window.location.pathname || '')) {
        return { blocked: true, reason: 'SENSITIVE_FLOW_ROUTE' };
      }
      var active = document.activeElement;
      if (active) {
        var tag = (active.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
          return { blocked: true, reason: 'ACTIVE_TEXT_INPUT' };
        }
      }
      if (document.querySelector('[data-sm-error-screen], [data-error-boundary="true"]')) {
        return { blocked: true, reason: 'ERROR_SCREEN_VISIBLE' };
      }
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [data-sm-modal-open="true"]')) {
        return { blocked: true, reason: 'OTHER_MODAL_OPEN' };
      }
      if (window.__SM_MATRIX_AUTH_MODAL_OPEN__ || window.__SM_MATRIX_PUSH_MODAL_OPEN__) {
        return { blocked: true, reason: 'MATRIX_MODAL_OPEN' };
      }
    } catch (_) {}
    return { blocked: false };
  }

  function inferVisualRound() {
    if (state.phase === 'COOLDOWN_R1') return 2;
    if (state.phase === 'COOLDOWN_R2') return 3;
    return 1;
  }

  function evaluateEligibility(opts) {
    opts = opts || {};
    var now = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
    var ver = opts.appVersion || config.appVersion || state.appVersion || '1.0.0';

    if (opts.force) {
      return { eligible: true, round: opts.round || inferVisualRound(), reason: 'MANUAL_FORCE' };
    }

    var dnd = opts.skipDnd ? { blocked: false } : checkDnd();
    if (dnd.blocked) {
      return { eligible: false, round: null, reason: 'DND_BLOCKED', dndReason: dnd.reason };
    }

    var lock = readMutexLock();
    if (lock) {
      var differentCabin =
        lock.firewallZone && config.firewallZone && lock.firewallZone !== config.firewallZone;
      if (!differentCabin) {
        if (lock.sessionId && lock.sessionId === sessionId) {
          return {
            eligible: false,
            round: null,
            reason: 'CROSS_MODAL_SAME_SESSION',
            nextEligibleAtMs: lock.shownAtMs + CROSS_MODAL_COOLDOWN_MS,
          };
        }
        var lockElapsed = now - lock.shownAtMs;
        if (lockElapsed >= 0 && lockElapsed < CROSS_MODAL_COOLDOWN_MS) {
          return {
            eligible: false,
            round: null,
            reason: 'CROSS_MODAL_24H_COOLDOWN',
            nextEligibleAtMs: lock.shownAtMs + CROSS_MODAL_COOLDOWN_MS,
          };
        }
      }
    }

    if (state.phase === 'OPTED_OUT') {
      return { eligible: false, round: null, reason: 'OPTED_OUT' };
    }

    if (state.phase === 'COMPLETED') {
      var completedAt = state.completedAtMs || state.lastActiveAtMs || now;
      if (compareUpgrade(state.versionAtCompletion, ver) === 'major') {
        return { eligible: true, round: 1, reason: 'ELIGIBLE_MAJOR_UPGRADE_REVISIT', acceleratedByVersionUpgrade: true };
      }
      var compUntil = completedAt + SUPPRESS_COMPLETED_DAYS * DAY_MS;
      if (now < compUntil) {
        return { eligible: false, round: null, reason: 'COMPLETED_COOLDOWN', nextEligibleAtMs: compUntil };
      }
      return { eligible: true, round: 1, reason: 'ELIGIBLE_POST_COMPLETION_RESET' };
    }

    if (state.phase === 'SUPPRESSED_LONG_TERM') {
      var disAt = state.lastDismissedAtMs || state.lastActiveAtMs || now;
      var supUntil = disAt + SUPPRESS_R3_DAYS * DAY_MS;
      if (now < supUntil) {
        return { eligible: false, round: null, reason: 'SUPPRESSED_LONG_TERM', nextEligibleAtMs: supUntil };
      }
      return { eligible: true, round: 1, reason: 'ELIGIBLE_POST_SUPPRESSION_RESET' };
    }

    if (state.phase === 'COOLDOWN_R1') {
      var dis1 = state.lastDismissedAtMs || state.lastActiveAtMs || now;
      var up = compareUpgrade(state.versionAtLastDismiss, ver);
      var accel = up === 'major' || up === 'minor';
      var reqDays1 = accel ? COOLDOWN_R1_VERSION_BUMP_DAYS : COOLDOWN_R1_DAYS;
      var unlock1 = dis1 + reqDays1 * DAY_MS;
      var addSess1 = Math.max(0, (state.activeSessions || 1) - (state.sessionsAtLastDismiss || 0));
      if (now < unlock1 || addSess1 < COOLDOWN_R1_ADDITIONAL_SESSIONS) {
        return {
          eligible: false,
          round: null,
          reason: 'COOLDOWN_R1',
          nextEligibleAtMs: unlock1,
          additionalSessionsNeeded: Math.max(0, COOLDOWN_R1_ADDITIONAL_SESSIONS - addSess1),
          acceleratedByVersionUpgrade: accel,
        };
      }
      return {
        eligible: true,
        round: 2,
        reason: accel ? 'ELIGIBLE_ROUND_2_VERSION_ACCELERATED' : 'ELIGIBLE_ROUND_2',
        acceleratedByVersionUpgrade: accel,
      };
    }

    if (state.phase === 'COOLDOWN_R2') {
      var dis2 = state.lastDismissedAtMs || state.lastActiveAtMs || now;
      var unlock2 = dis2 + COOLDOWN_R2_DAYS * DAY_MS;
      var addSess2 = Math.max(0, (state.activeSessions || 1) - (state.sessionsAtLastDismiss || 0));
      if (now < unlock2 || addSess2 < COOLDOWN_R2_ADDITIONAL_SESSIONS) {
        return {
          eligible: false,
          round: null,
          reason: 'COOLDOWN_R2',
          nextEligibleAtMs: unlock2,
          additionalSessionsNeeded: Math.max(0, COOLDOWN_R2_ADDITIONAL_SESSIONS - addSess2),
        };
      }
      return { eligible: true, round: 3, reason: 'ELIGIBLE_ROUND_3' };
    }

    var daysSinceFirst = (now - (state.firstVisitAtMs || now)) / DAY_MS;
    var okSess = (state.activeSessions || 1) >= MIN_ACTIVE_SESSIONS;
    var okMoments = daysSinceFirst >= MIN_DAYS_SINCE_FIRST_VISIT && (state.positiveMoments || 0) >= MIN_POSITIVE_MOMENTS;
    if (!okSess && !okMoments) {
      return {
        eligible: false,
        round: null,
        reason: 'USAGE_THRESHOLD_NOT_MET',
        additionalSessionsNeeded: Math.max(0, MIN_ACTIVE_SESSIONS - (state.activeSessions || 1)),
      };
    }

    return { eligible: true, round: 1, reason: 'ELIGIBLE_ROUND_1' };
  }

  /* =========================================================================
   * 4. Platform Detection, Native Bridge & Real Feedback Outbox
   * ========================================================================= */
  function detectPlatform() {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.sofayesReview && typeof window.webkit.messageHandlers.sofayesReview.postMessage === 'function') {
        return 'ios_native';
      }
      if (window.SofaAndroid && typeof window.SofaAndroid.requestInAppReview === 'function') {
        return 'android_native';
      }
      var ua = (navigator && navigator.userAgent) || '';
      var isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
      var isAndroid = /Android/i.test(ua);
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.InAppReview && typeof window.Capacitor.Plugins.InAppReview.requestReview === 'function') {
        return isIos ? 'ios_native' : 'android_native';
      }
      if (isIos) return 'ios_web';
      if (isAndroid) return 'android_web';
    } catch (_) {}
    return 'desktop_web';
  }

  function invokeNativeReview(stars, loc) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.sofayesReview && typeof window.webkit.messageHandlers.sofayesReview.postMessage === 'function') {
        window.webkit.messageHandlers.sofayesReview.postMessage({
          action: 'requestReview',
          projectId: config.projectId,
          rating: stars,
          locale: loc,
        });
        return { invoked: true, channel: 'ios_skstore' };
      }
      if (window.SofaAndroid && typeof window.SofaAndroid.requestInAppReview === 'function') {
        window.SofaAndroid.requestInAppReview(JSON.stringify({ projectId: config.projectId, rating: stars, locale: loc }));
        return { invoked: true, channel: 'android_play_review' };
      }
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.InAppReview && typeof window.Capacitor.Plugins.InAppReview.requestReview === 'function') {
        window.Capacitor.Plugins.InAppReview.requestReview();
        return { invoked: true, channel: 'capacitor' };
      }
    } catch (_) {}
    return { invoked: false, channel: 'none' };
  }

  function loadOutbox() {
    try {
      var raw = storeGet(outboxStorageKey);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveOutbox(list) {
    storeSet(outboxStorageKey, JSON.stringify(list.slice(-MAX_OUTBOX)));
  }

  function postFeedbackEnvelope(endpoint, envelope) {
    if (typeof fetch !== 'function') return Promise.resolve(false);
    var headers = {
      'Content-Type': 'application/json',
      'X-ShineMight-Site': config.projectId,
    };
    if (config.firewallZone) headers['X-ShineMight-Firewall-Zone'] = config.firewallZone;
    return fetch(endpoint, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ events: [envelope] }),
      keepalive: true,
    })
      .then(function (res) { return Boolean(res && res.ok); })
      .catch(function () { return false; });
  }

  function ssGet(key) {
    try { return window.sessionStorage ? window.sessionStorage.getItem(key) : null; } catch (_) { return null; }
  }
  function ssSet(key, val) {
    try { if (window.sessionStorage) window.sessionStorage.setItem(key, val); } catch (_) {}
  }

  function isSafeHttpUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    var trimmed = raw.trim();
    return /^https?:\/\//i.test(trimmed);
  }

  function applyLiveStoreLinks(data) {
    if (!data || !data.storeLinks || typeof data.storeLinks !== 'object') return;
    var sl = data.storeLinks;
    var changed = false;
    if (isSafeHttpUrl(sl.iosAppStoreUrl)) {
      config.iosStoreUrl = sl.iosAppStoreUrl.trim();
      changed = true;
    }
    if (isSafeHttpUrl(sl.androidPlayUrl)) {
      config.androidStoreUrl = sl.androidPlayUrl.trim();
      changed = true;
    }
    if (isSafeHttpUrl(sl.betaUrl)) {
      config.betaUrl = sl.betaUrl.trim();
      changed = true;
    }
    if (changed && modalOpen && activeView === 'store') {
      render();
    }
  }

  function fetchLivePublicConfig(forceRefresh) {
    if (!config.consoleOrigin) return;
    var cacheKey =
      'sm_rating_pubcfg_' +
      cleanSeg(config.projectId) +
      (config.firewallZone ? '_' + cleanSeg(config.firewallZone) : '') +
      '_v1';
    if (!forceRefresh) {
      var cachedRaw = ssGet(cacheKey);
      if (cachedRaw) {
        try {
          var cached = JSON.parse(cachedRaw);
          if (cached && typeof cached.fetchedAtMs === 'number' && Date.now() - cached.fetchedAtMs < LIVE_CONFIG_CACHE_TTL_MS) {
            applyLiveStoreLinks(cached.data);
            return;
          }
        } catch (_) {}
      }
    }
    if (typeof fetch !== 'function') return;
    try {
      var qs = '?projectId=' + encodeURIComponent(config.projectId);
      if (config.firewallZone) qs += '&firewallZone=' + encodeURIComponent(config.firewallZone);
      var url = config.consoleOrigin + '/api/matrix/engagement/public-config' + qs;
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 2500) : null;
      var isSameOrigin = Boolean(window.location && window.location.origin && url.indexOf(window.location.origin + '/') === 0);
      fetch(url, { method: 'GET', mode: isSameOrigin ? 'same-origin' : 'cors', signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) { return res && res.ok ? res.json() : null; })
        .then(function (json) {
          if (json && json.ok) {
            applyLiveStoreLinks(json);
            ssSet(cacheKey, JSON.stringify({ fetchedAtMs: Date.now(), data: json }));
          }
        })
        .catch(function () {})
        .then(function () { if (timer) clearTimeout(timer); });
    } catch (_) {}
  }

  function reportConsoleFeedback(payload) {
    if (!config.consoleOrigin || typeof fetch !== 'function') return Promise.resolve(false);
    var url = config.consoleOrigin + '/api/matrix/engagement/feedback';
    var headers = {
      'Content-Type': 'application/json',
      'X-ShineMight-Site': config.projectId,
    };
    if (config.firewallZone) headers['X-ShineMight-Firewall-Zone'] = config.firewallZone;
    return fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload),
      keepalive: true,
    })
      .then(function (res) { return Boolean(res && res.ok); })
      .catch(function () { return false; });
  }

  function flushOutbox() {
    var list = loadOutbox();
    if (!list.length) return Promise.resolve({ sent: 0, remaining: 0 });
    var remaining = [];
    var sent = 0;
    var chain = Promise.resolve();
    list.forEach(function (item) {
      chain = chain.then(function () {
        return postFeedbackEnvelope(item.endpoint || config.feedbackEndpoint, item.payload).then(function (ok) {
          if (ok) sent++;
          else remaining.push({ id: item.id, createdAtMs: item.createdAtMs, attempts: (item.attempts || 1) + 1, endpoint: item.endpoint, payload: item.payload });
        });
      });
    });
    return chain.then(function () {
      saveOutbox(remaining);
      return { sent: sent, remaining: remaining.length };
    });
  }

  /* =========================================================================
   * 5. Apple Dark Glassmorphism Shadow DOM UI (120Hz Spring + Mobile Sheet)
   * ========================================================================= */
  var hostEl = null;
  var shadow = null;
  var modalOpen = false;
  var isManualOpen = false;
  var activeRound = 1;
  var activeView = 'rate'; /* 'rate' | 'store' | 'feedback' | 'done' */
  var selectedStars = 0;
  var hoveredStars = 0;
  var selectedTags = {};
  var commentDraft = '';
  var contactDraft = '';
  var praiseDraft = '';
  var showDesktopPraiseForm = false;
  var submitting = false;
  var inlineError = '';
  var doneVariant = 'delivered'; /* 'store' | 'delivered' | 'queued' | 'praise' */
  var autoPromptTimer = null;

  var SHADOW_CSS = [
    '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","PingFang SC","Helvetica Neue",sans-serif;}',
    'input,textarea{user-select:text;-webkit-user-select:text;-webkit-touch-callout:default;}',
    '.backdrop{position:fixed;inset:0;z-index:2147483250;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,0.74);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);overscroll-behavior:none;animation:smRtFade .2s cubic-bezier(.22,1,.36,1) both;}',
    '.card{position:relative;width:100%;max-width:416px;max-height:calc(100dvh - 32px);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;background:linear-gradient(180deg,#161619 0%,#121214 100%);color:#F5F5F7;border:1px solid rgba(255,255,255,0.10);border-radius:22px;padding:20px 22px calc(20px + env(safe-area-inset-bottom,0px));box-shadow:0 28px 72px rgba(0,0,0,0.82),inset 0 1px 0 rgba(255,255,255,0.08);will-change:transform,opacity;animation:smRtSpring .38s cubic-bezier(.22,1.18,.36,1) both;}',
    '.aura{position:absolute;top:-54px;left:50%;transform:translateX(-50%);width:240px;height:110px;border-radius:9999px;background:radial-gradient(ellipse at center,rgba(16,185,129,0.22) 0%,rgba(251,191,36,0.12) 45%,transparent 75%);pointer-events:none;filter:blur(10px);}',
    '.grabber-zone{display:none;padding:2px 0 12px;margin-top:-6px;cursor:grab;touch-action:none;}',
    '.grabber{width:38px;height:4px;border-radius:9999px;background:rgba(255,255,255,0.22);margin:0 auto;}',
    '@media (max-width:767px){:host(:not([data-desktop-client="1"])) .backdrop{align-items:flex-end;padding:0;}:host(:not([data-desktop-client="1"])) .card{max-width:100%;max-height:90dvh;border-radius:26px 26px 0 0;border-bottom:none;padding:14px 20px calc(22px + env(safe-area-inset-bottom,0px));animation:smRtSheet .4s cubic-bezier(.22,1.14,.36,1) both;}:host(:not([data-desktop-client="1"])) .grabber-zone{display:block;}}',
    '.topbar{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:30px;}',
    '.pill-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.28);color:#6EE7B7;font-size:11.5px;font-weight:600;letter-spacing:0.01em;white-space:nowrap;flex-shrink:0;}',
    '.pill-badge.gold{background:rgba(251,191,36,0.12);border-color:rgba(251,191,36,0.32);color:#FDE68A;}',
    '.close-btn{width:32px;height:32px;border:none;border-radius:9999px;background:rgba(255,255,255,0.06);color:#A1A1AA;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background .15s,color .15s,transform .14s;}',
    '.close-btn:hover{background:rgba(255,255,255,0.12);color:#FFF;}',
    '.close-btn:active{transform:scale(0.92);}',
    '.fw-bar{position:relative;z-index:2;margin-top:12px;padding:7px 11px;border-radius:10px;background:rgba(251,191,36,0.07);border:1px solid rgba(251,191,36,0.22);color:#FDE68A;font-size:11px;line-height:1.4;}',
    '.body{position:relative;z-index:2;margin-top:14px;animation:smRtMorph .28s cubic-bezier(.22,1.14,.36,1) both;}',
    '.title{margin:0;font-size:19px;font-weight:600;letter-spacing:-0.015em;color:#FFFFFF;line-height:1.3;}',
    '.sub{margin:8px 0 0;font-size:13.5px;line-height:1.55;color:#A1A1AA;}',
    '.star-wrap{margin:18px 0 8px;padding:14px 12px;border-radius:16px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);display:flex;flex-direction:column;align-items:center;gap:10px;}',
    '.stars{display:flex;align-items:center;justify-content:center;gap:8px;}',
    '.star-btn{width:44px;height:44px;border:none;border-radius:12px;background:transparent;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:transform .22s cubic-bezier(.22,1.4,.36,1),background .15s;}',
    '.star-btn:hover{transform:scale(1.14);background:rgba(251,191,36,0.08);}',
    '.star-btn:active{transform:scale(0.92);}',
    '.star-btn.lit svg{fill:#FBBF24;stroke:#FBBF24;filter:drop-shadow(0 0 8px rgba(251,191,36,0.55));}',
    '.star-btn svg{width:30px;height:30px;fill:transparent;stroke:#52525B;stroke-width:1.7;transition:fill .18s,stroke .18s,filter .18s;}',
    '.star-caption{min-height:20px;font-size:12.5px;font-weight:500;color:#D4D4D8;display:flex;align-items:center;gap:6px;}',
    '.quick-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;}',
    '.btn{height:44px;padding:0 16px;border-radius:12px;font-size:13.5px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:transform .16s cubic-bezier(.22,1.25,.36,1),background .15s,border-color .15s,opacity .15s;}',
    '.btn:active{transform:scale(0.97);}',
    '.btn[disabled]{opacity:0.55;cursor:not-allowed;}',
    '.btn-emerald{background:linear-gradient(135deg,#10B981 0%,#059669 100%);border:1px solid rgba(16,185,129,0.5);color:#022C22;box-shadow:0 8px 24px rgba(16,185,129,0.24);}',
    '.btn-emerald:hover{filter:brightness(1.06);}',
    '.btn-gold{background:linear-gradient(135deg,#FBBF24 0%,#F59E0B 100%);border:1px solid rgba(251,191,36,0.55);color:#1C1200;box-shadow:0 8px 24px rgba(251,191,36,0.24);}',
    '.btn-gold:hover{filter:brightness(1.05);}',
    '.btn-surface{background:#1C1C1E;border:1px solid rgba(255,255,255,0.12);color:#F5F5F7;}',
    '.btn-surface:hover{background:#27272A;}',
    '.btn-ghost{background:transparent;border:1px solid rgba(255,255,255,0.10);color:#A1A1AA;}',
    '.btn-ghost:hover{background:rgba(255,255,255,0.05);color:#F5F5F7;}',
    '.btn-full{width:100%;}',
    '.footer-actions{margin-top:14px;display:flex;align-items:center;justify-content:center;gap:10px;}',
    '.footer-actions .btn{flex:1;height:40px;font-size:13px;font-weight:500;}',
    '.link-btn{border:none;background:transparent;color:#71717A;font-size:12.5px;padding:6px 10px;border-radius:8px;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:color .15s,background .15s;}',
    '.link-btn:hover{color:#E4E4E7;background:rgba(255,255,255,0.05);}',
    '.tags-label{margin:14px 0 8px;font-size:12px;font-weight:500;color:#A1A1AA;}',
    '.tags-grid{display:flex;flex-wrap:wrap;gap:8px;}',
    '.tag-pill{padding:7px 12px;border-radius:9999px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.10);color:#D4D4D8;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background .15s,border-color .15s,color .15s,transform .14s;}',
    '.tag-pill:active{transform:scale(0.95);}',
    '.tag-pill.active{background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.55);color:#6EE7B7;}',
    '.field{width:100%;margin-top:10px;padding:11px 13px;border-radius:12px;background:#000000;border:1px solid rgba(255,255,255,0.12);color:#F5F5F7;font-size:13.5px;line-height:1.45;outline:none;transition:border-color .15s;}',
    '.field:focus{border-color:rgba(16,185,129,0.65);}',
    'textarea.field{min-height:82px;resize:none;}',
    '.contact-lbl{margin:10px 0 0;font-size:11.5px;color:#71717A;}',
    '.err-box{margin-top:10px;padding:9px 12px;border-radius:10px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.32);color:#FCA5A5;font-size:12px;line-height:1.4;}',
    '.notice-box{margin-top:10px;padding:9px 12px;border-radius:10px;background:rgba(16,185,129,0.09);border:1px solid rgba(16,185,129,0.24);color:#A7F3D0;font-size:12px;line-height:1.4;}',
    '.stack{display:flex;flex-direction:column;gap:10px;margin-top:16px;}',
    '.done-hero{width:54px;height:54px;border-radius:16px;margin:8px auto 14px;display:flex;align-items:center;justify-content:center;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.35);font-size:26px;}',
    '.center{text-align:center;}',
    '@keyframes smRtFade{from{opacity:0}to{opacity:1}}',
    '@keyframes smRtSpring{from{opacity:0;transform:translate3d(0,18px,0) scale(0.95)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}',
    '@keyframes smRtSheet{from{opacity:0;transform:translate3d(0,100%,0)}to{opacity:1;transform:translate3d(0,0,0)}}',
    '@keyframes smRtMorph{from{opacity:0;transform:translate3d(0,8px,0)}to{opacity:1;transform:translate3d(0,0,0)}}',
  ].join('');

  function ensureShadow() {
    if (hostEl && shadow) return;
    hostEl = document.getElementById('sm-matrix-rating-host');
    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = 'sm-matrix-rating-host';
      document.body.appendChild(hostEl);
    }
    var isDesktopClient = Boolean(
      window.__TAURI__ ||
        window.__TAURI_INTERNALS__ ||
        window.electron ||
        window.electronAPI ||
        window.ipcRenderer ||
        (typeof navigator !== 'undefined' && /Electron\/|Tauri\/|ShineMightDesktop|SofaYesDesktop/i.test(navigator.userAgent || '')) ||
        document.documentElement.dataset.smClient === 'desktop'
    );
    if (isDesktopClient) {
      hostEl.setAttribute('data-desktop-client', '1');
    } else {
      hostEl.removeAttribute('data-desktop-client');
    }
    shadow = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
  }

  function starSvg() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"/></svg>';
  }

  function closeSvg() {
    return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>';
  }

  function commitDismiss(action) {
    if (!isManualOpen || state.phase !== 'OPTED_OUT') {
      if (state.phase !== 'OPTED_OUT' && state.phase !== 'COMPLETED') {
        var nextPhase = activeRound === 1 ? 'COOLDOWN_R1' : activeRound === 2 ? 'COOLDOWN_R2' : 'SUPPRESSED_LONG_TERM';
        state.phase = nextPhase;
        state.lastDismissedAtMs = Date.now();
        state.lastDismissAction = action;
        state.sessionsAtLastDismiss = state.activeSessions || 1;
        state.versionAtLastDismiss = config.appVersion || state.appVersion;
        saveState(state);
      }
    }
    if (action === 'snooze') {
      reportConsoleFeedback({
        projectId: config.projectId,
        bu: config.bu,
        firewallZone: config.firewallZone || undefined,
        stars: selectedStars || null,
        route: 'snooze',
        tags: [],
        comment: '',
        appVersion: config.appVersion || '1.0.0',
        locale: detectLocale(),
        platform: detectPlatform(),
      });
    }
    closeModal();
  }

  function commitOptOut() {
    state.phase = 'OPTED_OUT';
    state.optedOutAtMs = Date.now();
    saveState(state);
    reportConsoleFeedback({
      projectId: config.projectId,
      bu: config.bu,
      firewallZone: config.firewallZone || undefined,
      stars: selectedStars || null,
      route: 'opt_out',
      tags: [],
      comment: '',
      appVersion: config.appVersion || '1.0.0',
      locale: detectLocale(),
      platform: detectPlatform(),
    });
    closeModal();
  }

  function closeModal() {
    modalOpen = false;
    window.__SM_MATRIX_RATING_MODAL_OPEN__ = false;
    if (shadow) shadow.innerHTML = '';
  }

  function handleStarPick(stars) {
    selectedStars = stars;
    hoveredStars = 0;
    inlineError = '';
    state.lastSelectedStars = stars;
    state.lastActiveAtMs = Date.now();
    saveState(state);

    if (stars >= 4) {
      activeView = 'store';
      showDesktopPraiseForm = false;
    } else {
      activeView = 'feedback';
    }
    render();
  }

  function handleStoreGo(useSecondary) {
    var loc = detectLocale();
    var platform = detectPlatform();
    if (!useSecondary && (platform === 'ios_native' || platform === 'android_native')) {
      var res = invokeNativeReview(selectedStars || 5, loc);
      if (res.invoked) {
        state.phase = 'COMPLETED';
        state.completedAtMs = Date.now();
        state.completedOutcome = 'rated_store';
        state.versionAtCompletion = config.appVersion || state.appVersion;
        state.lastStoreChannel = res.channel;
        saveState(state);
        reportConsoleFeedback({
          projectId: config.projectId,
          bu: config.bu,
          firewallZone: config.firewallZone || undefined,
          stars: selectedStars || 5,
          route: 'store',
          tags: [],
          comment: '',
          appVersion: config.appVersion || '1.0.0',
          locale: loc,
          platform: platform,
        });
        doneVariant = 'store';
        activeView = 'done';
        render();
        return;
      }
    }

    var targetUrl = '';
    if (platform === 'ios_web' || platform === 'ios_native') {
      targetUrl = config.iosStoreUrl || config.betaUrl || '';
    } else if (platform === 'android_web' || platform === 'android_native') {
      targetUrl = config.androidStoreUrl || config.betaUrl || '';
    } else {
      targetUrl = config.iosStoreUrl || config.androidStoreUrl || config.betaUrl || '';
    }

    if (!targetUrl) {
      inlineError = COPY[loc].errors.ERR_STORE_URL_UNAVAILABLE;
      showDesktopPraiseForm = true;
      render();
      return;
    }

    try {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    } catch (_) {}

    state.phase = 'COMPLETED';
    state.completedAtMs = Date.now();
    state.completedOutcome = 'rated_store';
    state.versionAtCompletion = config.appVersion || state.appVersion;
    state.lastStoreChannel = targetUrl;
    saveState(state);
    reportConsoleFeedback({
      projectId: config.projectId,
      bu: config.bu,
      firewallZone: config.firewallZone || undefined,
      stars: selectedStars || 5,
      route: 'store',
      tags: [],
      comment: '',
      appVersion: config.appVersion || '1.0.0',
      locale: loc,
      platform: platform,
    });
    doneVariant = 'store';
    activeView = 'done';
    render();
  }

  function handleSubmitFeedback(kind) {
    if (submitting) return;
    var loc = detectLocale();
    var isPraise = kind === 'praise_note';
    var chosenTags = [];
    for (var k in selectedTags) {
      if (selectedTags[k]) chosenTags.push(k);
    }
    var text = isPraise ? praiseDraft.trim() : commentDraft.trim();

    if (!isPraise && chosenTags.length === 0 && !text) {
      inlineError = COPY[loc].errors.ERR_EMPTY_FEEDBACK;
      render();
      return;
    }

    submitting = true;
    inlineError = '';
    render();

    var now = Date.now();
    var envelope = {
      schema: 'sm_matrix_rating_feedback_v1',
      eventName: isPraise ? 'rating_praise_submitted' : 'rating_feedback_submitted',
      site: config.projectId,
      domain: config.domain,
      bu: config.bu,
      cabinMode: config.isolatedCabin ? 'ISOLATED_CABIN' : 'SHARED_MATRIX',
      firewallZone: config.firewallZone || undefined,
      appVersion: config.appVersion || '1.0.0',
      platform: detectPlatform(),
      locale: loc,
      round: activeRound,
      stars: selectedStars || (isPraise ? 5 : 3),
      tags: isPraise ? [] : chosenTags,
      comment: text.slice(0, 1000),
      contact: contactDraft.trim().slice(0, 120) || undefined,
      submittedAtMs: now,
    };

    var consolePayload = {
      projectId: config.projectId,
      bu: config.bu,
      firewallZone: config.firewallZone || undefined,
      stars: selectedStars || (isPraise ? 5 : 3),
      route: isPraise ? 'praise_note' : 'in_app_feedback',
      tags: isPraise ? [] : chosenTags,
      comment: text.slice(0, 1000),
      contact: contactDraft.trim().slice(0, 120) || undefined,
      appVersion: config.appVersion || '1.0.0',
      locale: loc,
      platform: detectPlatform(),
    };

    Promise.all([
      postFeedbackEnvelope(config.feedbackEndpoint, envelope),
      reportConsoleFeedback(consolePayload),
    ]).then(function (results) {
      var ok = Boolean((results && results[0]) || (results && results[1]));
      submitting = false;
      state.phase = 'COMPLETED';
      state.completedAtMs = now;
      state.completedOutcome = isPraise ? 'praise_note' : 'submitted_feedback';
      state.versionAtCompletion = config.appVersion || state.appVersion;
      saveState(state);

      if (ok) {
        doneVariant = isPraise ? 'praise' : 'delivered';
      } else {
        var box = loadOutbox();
        box.push({ id: genId('fbk'), createdAtMs: now, attempts: 1, endpoint: config.feedbackEndpoint, payload: envelope });
        saveOutbox(box);
        doneVariant = 'queued';
      }
      activeView = 'done';
      render();
    });
  }

  function attachSheetSwipe(cardEl) {
    if (!cardEl) return;
    var grabber = cardEl.querySelector('.grabber-zone');
    if (!grabber) return;
    var startY = 0;
    var lastY = 0;
    var lastT = 0;
    var dragging = false;

    grabber.addEventListener('pointerdown', function (e) {
      dragging = true;
      startY = e.clientY;
      lastY = startY;
      lastT = Date.now();
      cardEl.style.transition = 'none';
      if (grabber.setPointerCapture) {
        try { grabber.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });

    grabber.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dy = Math.max(0, e.clientY - startY);
      lastY = e.clientY;
      lastT = Date.now();
      cardEl.style.transform = 'translate3d(0,' + dy + 'px,0)';
    });

    function finishDrag() {
      if (!dragging) return;
      dragging = false;
      var dy = Math.max(0, lastY - startY);
      var dt = Math.max(16, Date.now() - lastT);
      var velocity = dy / dt;
      if (dy > 96 || (dy > 40 && velocity > 0.55)) {
        commitDismiss('dismiss');
      } else {
        cardEl.style.transition = 'transform .32s cubic-bezier(.22,1.18,.36,1)';
        cardEl.style.transform = 'translate3d(0,0,0)';
      }
    }

    grabber.addEventListener('pointerup', finishDrag);
    grabber.addEventListener('pointercancel', finishDrag);
  }

  function render() {
    if (!modalOpen) return;
    ensureShadow();
    var loc = detectLocale();
    var c = COPY[loc];
    var rCopy = c.rounds[activeRound] || c.rounds[1];
    var platform = detectPlatform();

    var badgeText = rCopy.badge;
    var badgeGold = false;
    if (activeView === 'store') { badgeText = c.store.badge; badgeGold = true; }
    else if (activeView === 'feedback') { badgeText = c.feedback.badge; }
    else if (activeView === 'done') { badgeText = c.store.badge; badgeGold = true; }

    var bodyHtml = '';

    if (activeView === 'rate') {
      var lit = hoveredStars || selectedStars;
      var starInfo = lit >= 1 && lit <= 5 ? c.stars[lit - 1] : null;
      var starsHtml = '';
      for (var s = 1; s <= 5; s++) {
        starsHtml +=
          '<button type="button" class="star-btn' + (s <= lit ? ' lit' : '') +
          '" data-star="' + s + '" aria-label="' + s + ' / 5">' + starSvg() + '</button>';
      }

      var footerHtml = '';
      if (rCopy.optOut) {
        if (rCopy.prominentOptOut) {
          footerHtml =
            '<div class="footer-actions">' +
            '<button type="button" class="btn btn-surface" data-act="opt-out">' + escapeHtml(rCopy.optOut) + '</button>' +
            '<button type="button" class="btn btn-ghost" data-act="snooze">' + escapeHtml(rCopy.snooze) + '</button>' +
            '</div>';
        } else {
          footerHtml =
            '<div class="footer-actions">' +
            '<button type="button" class="btn btn-ghost" data-act="snooze">' + escapeHtml(rCopy.snooze) + '</button>' +
            '<button type="button" class="btn btn-ghost" data-act="opt-out">' + escapeHtml(rCopy.optOut) + '</button>' +
            '</div>';
        }
      } else {
        footerHtml =
          '<div class="footer-actions">' +
          '<button type="button" class="link-btn" data-act="snooze">' + escapeHtml(rCopy.snooze) + '</button>' +
          '</div>';
      }

      bodyHtml =
        '<h2 class="title">' + escapeHtml(fmt(rCopy.title, loc)) + '</h2>' +
        '<p class="sub">' + escapeHtml(fmt(rCopy.subtitle, loc)) + '</p>' +
        '<div class="star-wrap">' +
          '<div class="stars" role="radiogroup">' + starsHtml + '</div>' +
          '<div class="star-caption">' +
            (starInfo ? '<span>' + starInfo.emoji + '</span><span>' + escapeHtml(starInfo.label) + '</span>' : escapeHtml(c.starHint)) +
          '</div>' +
        '</div>' +
        '<div class="quick-row">' +
          '<button type="button" class="btn btn-emerald" data-quick="5">' + escapeHtml(rCopy.quickPos) + '</button>' +
          '<button type="button" class="btn btn-surface" data-quick="3">' + escapeHtml(rCopy.quickImp) + '</button>' +
        '</div>' +
        footerHtml;
    } else if (activeView === 'store') {
      var subText = c.store.webSub;
      var primaryBtnText = c.store.iosCta;
      var hasStoreLink = Boolean(config.iosStoreUrl || config.androidStoreUrl);
      var isBetaOnly = !hasStoreLink && Boolean(config.betaUrl);

      if (platform === 'ios_native') {
        subText = c.store.iosNativeSub;
        primaryBtnText = c.store.iosCta;
      } else if (platform === 'android_native') {
        subText = c.store.androidNativeSub;
        primaryBtnText = c.store.androidCta;
      } else if (platform === 'android_web') {
        primaryBtnText = isBetaOnly ? c.store.betaCta : c.store.androidCta;
      } else if (platform === 'ios_web') {
        primaryBtnText = isBetaOnly ? c.store.betaCta : c.store.iosCta;
      } else {
        subText = c.store.desktopSub;
        primaryBtnText = c.store.desktopPraiseCta;
      }

      var praiseBlock = '';
      if (platform === 'desktop_web' && showDesktopPraiseForm) {
        praiseBlock =
          '<textarea class="field" id="sm-rt-praise" placeholder="' + escapeHtml(c.store.praisePlaceholder) + '">' + escapeHtml(praiseDraft) + '</textarea>' +
          '<div class="stack">' +
            '<button type="button" class="btn btn-gold btn-full" data-act="submit-praise"' + (submitting ? ' disabled' : '') + '>' + escapeHtml(submitting ? c.feedback.submitting : c.store.praiseSubmit) + '</button>' +
          '</div>';
      } else if (platform === 'desktop_web') {
        praiseBlock =
          '<div class="stack">' +
            '<button type="button" class="btn btn-gold btn-full" data-act="toggle-praise">' + escapeHtml(c.store.desktopPraiseCta) + '</button>' +
            (hasStoreLink || config.betaUrl
              ? '<button type="button" class="btn btn-surface btn-full" data-act="go-store-secondary">' + escapeHtml(c.store.desktopStoreCta) + '</button>'
              : '') +
          '</div>';
      } else {
        praiseBlock =
          (isBetaOnly ? '<div class="notice-box">' + escapeHtml(c.store.betaNotice) + '</div>' : '') +
          '<div class="stack">' +
            '<button type="button" class="btn btn-gold btn-full" data-act="go-store">' + escapeHtml(primaryBtnText) + '</button>' +
          '</div>';
      }

      bodyHtml =
        '<h2 class="title">' + escapeHtml(fmt(c.store.title, loc)) + '</h2>' +
        '<p class="sub">' + escapeHtml(subText) + '</p>' +
        (inlineError ? '<div class="err-box">' + escapeHtml(inlineError) + '</div>' : '') +
        praiseBlock +
        '<div class="footer-actions">' +
          '<button type="button" class="link-btn" data-act="back-rate">' + escapeHtml(c.feedback.back) + '</button>' +
          '<button type="button" class="link-btn" data-act="snooze">' + escapeHtml(c.store.skip) + '</button>' +
        '</div>';
    } else if (activeView === 'feedback') {
      var tagsHtml = '';
      for (var t = 0; t < c.feedback.tags.length; t++) {
        var tg = c.feedback.tags[t];
        var isOn = Boolean(selectedTags[tg.id]);
        tagsHtml +=
          '<button type="button" class="tag-pill' + (isOn ? ' active' : '') +
          '" data-tag="' + tg.id + '">' + escapeHtml(tg.label) + '</button>';
      }
      bodyHtml =
        '<h2 class="title">' + escapeHtml(c.feedback.title) + '</h2>' +
        '<p class="sub">' + escapeHtml(c.feedback.subtitle) + '</p>' +
        '<div class="tags-label">' + escapeHtml(c.feedback.tagsLabel) + '</div>' +
        '<div class="tags-grid">' + tagsHtml + '</div>' +
        '<textarea class="field" id="sm-rt-comment" placeholder="' + escapeHtml(c.feedback.detailPh) + '">' + escapeHtml(commentDraft) + '</textarea>' +
        '<div class="contact-lbl">' + escapeHtml(c.feedback.contactLabel) + '</div>' +
        '<input class="field" id="sm-rt-contact" type="text" value="' + escapeHtml(contactDraft) + '" placeholder="' + escapeHtml(c.feedback.contactPh) + '" />' +
        (inlineError ? '<div class="err-box">' + escapeHtml(inlineError) + '</div>' : '') +
        '<div class="stack">' +
          '<button type="button" class="btn btn-emerald btn-full" data-act="submit-feedback"' + (submitting ? ' disabled' : '') + '>' + escapeHtml(submitting ? c.feedback.submitting : c.feedback.submit) + '</button>' +
        '</div>' +
        '<div class="footer-actions">' +
          '<button type="button" class="link-btn" data-act="back-rate">' + escapeHtml(c.feedback.back) + '</button>' +
          '<button type="button" class="link-btn" data-act="snooze">' + escapeHtml(rCopy.snooze) + '</button>' +
        '</div>';
    } else {
      var dTitle = c.done.deliveredTitle;
      var dSub = c.done.deliveredSub;
      var dIcon = '✨';
      if (doneVariant === 'store') { dTitle = c.done.storeTitle; dSub = fmt(c.done.storeSub, loc); dIcon = '🌟'; }
      else if (doneVariant === 'queued') { dTitle = c.done.queuedTitle; dSub = c.done.queuedSub; dIcon = '📥'; }
      else if (doneVariant === 'praise') { dTitle = c.done.praiseTitle; dSub = c.done.praiseSub; dIcon = '💚'; }

      bodyHtml =
        '<div class="center">' +
          '<div class="done-hero">' + dIcon + '</div>' +
          '<h2 class="title">' + escapeHtml(dTitle) + '</h2>' +
          '<p class="sub">' + escapeHtml(dSub) + '</p>' +
          '<div class="stack">' +
            '<button type="button" class="btn btn-emerald btn-full" data-act="close-done">' + escapeHtml(c.done.btn) + '</button>' +
          '</div>' +
        '</div>';
    }

    shadow.innerHTML =
      '<style>' + SHADOW_CSS + '</style>' +
      '<div class="backdrop" role="dialog" aria-modal="true">' +
        '<div class="card">' +
          '<div class="aura"></div>' +
          '<div class="grabber-zone"><div class="grabber"></div></div>' +
          '<div class="topbar">' +
            '<span class="pill-badge' + (badgeGold ? ' gold' : '') + '">' + escapeHtml(badgeText) + '</span>' +
            '<button type="button" class="close-btn" data-act="dismiss" aria-label="' + escapeHtml(c.closeAria) + '">' + closeSvg() + '</button>' +
          '</div>' +
          (config.isolatedCabin ? '<div class="fw-bar">' + escapeHtml(c.firewallNotice) + '</div>' : '') +
          '<div class="body">' + bodyHtml + '</div>' +
        '</div>' +
      '</div>';

    bindShadowEvents();
  }

  function bindShadowEvents() {
    if (!shadow) return;
    var backdrop = shadow.querySelector('.backdrop');
    var card = shadow.querySelector('.card');
    attachSheetSwipe(card);

    if (backdrop) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) {
          if (activeView === 'done') closeModal();
          else commitDismiss('dismiss');
        }
      });
    }

    var starBtns = shadow.querySelectorAll('[data-star]');
    for (var i = 0; i < starBtns.length; i++) {
      (function (btn) {
        var val = parseInt(btn.getAttribute('data-star'), 10);
        btn.addEventListener('mouseenter', function () {
          hoveredStars = val;
          render();
        });
        btn.addEventListener('mouseleave', function () {
          hoveredStars = 0;
          render();
        });
        btn.addEventListener('click', function () {
          handleStarPick(val);
        });
      })(starBtns[i]);
    }

    var quickBtns = shadow.querySelectorAll('[data-quick]');
    for (var q = 0; q < quickBtns.length; q++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          handleStarPick(parseInt(btn.getAttribute('data-quick'), 10));
        });
      })(quickBtns[q]);
    }

    var tagBtns = shadow.querySelectorAll('[data-tag]');
    for (var t = 0; t < tagBtns.length; t++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-tag');
          selectedTags[id] = !selectedTags[id];
          inlineError = '';
          render();
        });
      })(tagBtns[t]);
    }

    var commentEl = shadow.getElementById('sm-rt-comment');
    if (commentEl) {
      commentEl.addEventListener('input', function (e) {
        commentDraft = e.target.value;
      });
    }
    var contactEl = shadow.getElementById('sm-rt-contact');
    if (contactEl) {
      contactEl.addEventListener('input', function (e) {
        contactDraft = e.target.value;
      });
    }
    var praiseEl = shadow.getElementById('sm-rt-praise');
    if (praiseEl) {
      praiseEl.addEventListener('input', function (e) {
        praiseDraft = e.target.value;
      });
    }

    var actBtns = shadow.querySelectorAll('[data-act]');
    for (var a = 0; a < actBtns.length; a++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var act = btn.getAttribute('data-act');
          if (act === 'dismiss') {
            if (activeView === 'done') closeModal();
            else commitDismiss('dismiss');
          } else if (act === 'snooze') {
            commitDismiss('snooze');
          } else if (act === 'opt-out') {
            commitOptOut();
          } else if (act === 'close-done') {
            closeModal();
          } else if (act === 'back-rate') {
            activeView = 'rate';
            inlineError = '';
            render();
          } else if (act === 'go-store') {
            handleStoreGo(false);
          } else if (act === 'go-store-secondary') {
            handleStoreGo(true);
          } else if (act === 'toggle-praise') {
            showDesktopPraiseForm = true;
            render();
          } else if (act === 'submit-praise') {
            handleSubmitFeedback('praise_note');
          } else if (act === 'submit-feedback') {
            handleSubmitFeedback('in_app_feedback');
          }
        });
      })(actBtns[a]);
    }
  }

  /* =========================================================================
   * 6. Public API & Event Wiring
   * ========================================================================= */
  function openModal(opts) {
    opts = opts || {};
    var evalRes = evaluateEligibility({ force: Boolean(opts.force), round: opts.round });
    if (!evalRes.eligible) return { opened: false, evaluation: evalRes };

    isManualOpen = Boolean(opts.force);
    activeRound = opts.round || evalRes.round || 1;
    activeView = 'rate';
    selectedStars = 0;
    hoveredStars = 0;
    selectedTags = {};
    commentDraft = '';
    contactDraft = '';
    praiseDraft = '';
    showDesktopPraiseForm = false;
    inlineError = '';
    submitting = false;
    modalOpen = true;
    window.__SM_MATRIX_RATING_MODAL_OPEN__ = true;

    state.roundsPrompted = (state.roundsPrompted || 0) + 1;
    state.lastPromptedAtMs = Date.now();
    saveState(state);

    if (!isManualOpen) {
      touchMutexLock();
    }

    render();
    return { opened: true, round: activeRound, evaluation: evalRes };
  }

  function scheduleGentleAutoCheck() {
    if (modalOpen) return;
    if (autoPromptTimer) clearTimeout(autoPromptTimer);
    autoPromptTimer = setTimeout(function () {
      autoPromptTimer = null;
      if (modalOpen) return;
      var check = evaluateEligibility();
      if (check.eligible) {
        openModal({ force: false, round: check.round });
      }
    }, 1200);
  }

  function recordPositiveMomentApi(reason, weight) {
    var w = typeof weight === 'number' && isFinite(weight) && weight > 0 ? Math.min(5, Math.round(weight)) : 1;
    var now = Date.now();
    state.positiveMoments = (state.positiveMoments || 0) + w;
    state.lastActiveAtMs = Math.max(state.lastActiveAtMs || 0, now);
    state.positiveMomentLog = (state.positiveMomentLog || []).concat([
      { reason: String(reason || 'positive_interaction').slice(0, 64), weight: w, atMs: now },
    ]).slice(-20);
    saveState(state);
    scheduleGentleAutoCheck();
    return state;
  }

  recordSessionStart();
  flushOutbox();
  fetchLivePublicConfig(false);

  window.addEventListener('online', function () {
    flushOutbox();
  });

  window.addEventListener('sm:positive-moment', function (ev) {
    var d = (ev && ev.detail) || {};
    recordPositiveMomentApi(d.reason || 'custom_event', d.weight || 1);
  });

  window.addEventListener('sm:open-rating', function (ev) {
    var d = (ev && ev.detail) || {};
    openModal({ force: d.force !== false, round: d.round });
  });

  document.addEventListener('click', function (ev) {
    var target = ev.target;
    if (!target || !target.closest) return;
    var trigger = target.closest('[data-sm-open-rating]');
    if (trigger) {
      ev.preventDefault();
      openModal({ force: true });
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (modalOpen && ev.key === 'Escape') {
      if (activeView === 'done') closeModal();
      else commitDismiss('dismiss');
    }
  });

  window.ShineMightRating = {
    open: openModal,
    close: function () {
      if (activeView === 'done') closeModal();
      else commitDismiss('dismiss');
    },
    recordPositiveMoment: recordPositiveMomentApi,
    evaluate: evaluateEligibility,
    getState: function () {
      return JSON.parse(JSON.stringify(state));
    },
    resetForDebug: function () {
      storeRemove(stateStorageKey);
      storeRemove(outboxStorageKey);
      state = createFreshState(Date.now());
      saveState(state);
      return JSON.parse(JSON.stringify(state));
    },
    setLocale: function (loc) {
      if (loc === 'zh' || loc === 'en') {
        forcedLocale = loc;
        if (modalOpen) render();
      }
    },
    getLocale: detectLocale,
    flushOutbox: flushOutbox,
    refreshLiveConfig: function () { fetchLivePublicConfig(true); },
    getConfig: function () {
      return JSON.parse(JSON.stringify(config));
    },
  };
})();
