/**
 * ShineMight OS Unified Dual-Engine Anti-Bot Frontend Runtime v2.0 (window.ShineMightBotGuard)
 * - Layer 1 (Primary): Silent Cloudflare Turnstile Managed pre-warm (0 friction for normal users)
 * - Layer 2 (Fallback & Escalation): Self-hosted 120Hz Apple Dark Glassmorphism interactive checks
 *   1) `slider`: Raster PNG jigsaw puzzle + GPU-only translate3d drag + human trajectory verification
 *   2) `click_order`: Raster PNG rotated characters tapped in exact sequence (zh / en)
 *   3) `icon_qa`: Raster PNG semantic icon collage answering a localized category prompt
 * - Zero dependencies, Shadow-DOM isolated, Safe Area Inset aware, 100% locale-strict (zh / en)
 */
(function (root) {
  if (root.__smBotGuardLoaded && root.ShineMightBotGuard && root.ShineMightBotGuard.version === '2.0.0') {
    return;
  }
  root.__smBotGuardLoaded = true;

  var doc = root.document;
  var DEFAULT_AUTH_BOT_BASE = 'https://auth.shinemight.com/v1/bot';

  function readScriptAttr(name) {
    try {
      var cur = doc && doc.currentScript;
      if (cur && cur.getAttribute) {
        var v = cur.getAttribute(name);
        if (v) return v.trim();
      }
      var list = doc ? doc.querySelectorAll('script[src*="matrix-bot-guard"]') : [];
      for (var i = list.length - 1; i >= 0; i--) {
        var val = list[i].getAttribute(name);
        if (val) return val.trim();
      }
    } catch (e) {}
    return '';
  }

  var DEFAULT_BOT_BASE = (readScriptAttr('data-bot-base') || DEFAULT_AUTH_BOT_BASE).replace(/\/+$/, '');

  var state = {
    challengeCache: null,
    challengeFetchedAt: 0,
    inflightChallenge: null,
    inflightProof: null,
    lastToken: '',
    lastTokenAt: 0,
    turnstileScriptPromise: null,
    warmed: false,
  };

  function detectLocale(overrideLocale) {
    if (overrideLocale === 'en' || overrideLocale === 'zh') return overrideLocale;
    try {
      var m = (doc.cookie || '').match(/(?:^|;\s*)(?:NEXT_LOCALE|locale|sm_locale)=([^;]+)/i);
      if (m) {
        var v = decodeURIComponent(m[1]).toLowerCase();
        if (v.indexOf('en') === 0) return 'en';
        if (v.indexOf('zh') === 0) return 'zh';
      }
      var lang = ((doc.documentElement && doc.documentElement.lang) || root.navigator.language || 'zh').toLowerCase();
      return lang.indexOf('en') === 0 ? 'en' : 'zh';
    } catch (e) {
      return 'zh';
    }
  }

  function getCopy(locale) {
    var isEn = locale === 'en';
    return isEn
      ? {
          badge: 'Human Security Check',
          title: 'Quick Verification',
          subtitle: 'Confirm you are human to keep your account safe.',
          loading: 'Preparing verification...',
          verifying: 'Verifying...',
          passed: 'Verified',
          cancelled: 'Verification cancelled',
          failed: 'Verification failed, please try again',
          networkErr: 'Network error, please refresh and retry',
          sliderHint: 'Slide right to align the puzzle',
          sliderHold: 'Aligning puzzle...',
          clickHint: 'Tap targets in exact order',
          iconHint: 'Tap all matching icons',
          reset: 'Reset',
          refresh: 'New puzzle',
          switchMode: 'Switch check',
          cancel: 'Cancel',
          confirm: 'Verify',
          modeSlider: 'Slide Puzzle',
          modeClick: 'Tap Order',
          modeIcon: 'Icon Match',
          turnstilePrompt: 'Please tap the security box below',
        }
      : {
          badge: '真人安全验证',
          title: '请完成安全验证',
          subtitle: '为保护您的账号免受恶意脚本登录攻击，请完成一步真人验证。',
          loading: '正在加载安全验证...',
          verifying: '正在核验...',
          passed: '验证已通过',
          cancelled: '已取消验证',
          failed: '验证未通过，请重试',
          networkErr: '网络波动，请点击刷新重试',
          sliderHint: '向右拖动滑块完成拼图',
          sliderHold: '松手完成拼图对齐',
          clickHint: '请按提示顺序依次点击文字',
          iconHint: '请点击图中所有符合条件的图标',
          reset: '重选',
          refresh: '换一题',
          switchMode: '换种验证',
          cancel: '取消',
          confirm: '确认验证',
          modeSlider: '滑块拼图',
          modeClick: '顺序点选',
          modeIcon: '图标问答',
          turnstilePrompt: '请轻触下方安全验证框以继续',
        };
  }

  function resolveEndpoints(opts) {
    var o = opts || {};
    var base = String(o.botBase || o.challengeBase || DEFAULT_BOT_BASE).replace(/\/+$/, '');
    var challengeUrl = o.challengeUrl || (base + '/challenge');
    var interactiveCreateUrl = o.interactiveCreateUrl || (base + '/interactive/create');
    var interactiveVerifyUrl = o.interactiveVerifyUrl || (base + '/interactive/verify');
    return {
      base: base,
      challengeUrl: challengeUrl,
      interactiveCreateUrl: interactiveCreateUrl,
      interactiveVerifyUrl: interactiveVerifyUrl,
    };
  }

  function loadTurnstileScript(timeoutMs) {
    if (root.turnstile) return Promise.resolve(true);
    if (state.turnstileScriptPromise) return state.turnstileScriptPromise;
    state.turnstileScriptPromise = new Promise(function (resolve) {
      var settled = false;
      var finish = function (ok) {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      var timer = setTimeout(function () {
        finish(false);
      }, timeoutMs || 2500);
      try {
        var s = doc.createElement('script');
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true;
        s.defer = true;
        s.onload = function () {
          clearTimeout(timer);
          finish(Boolean(root.turnstile));
        };
        s.onerror = function () {
          clearTimeout(timer);
          finish(false);
        };
        (doc.head || doc.documentElement).appendChild(s);
      } catch (e) {
        clearTimeout(timer);
        finish(false);
      }
    });
    return state.turnstileScriptPromise;
  }

  async function fetchChallengeMeta(challengeUrl, forceFresh) {
    var now = Date.now();
    if (!forceFresh && state.challengeCache && now - state.challengeFetchedAt < 45000) {
      return state.challengeCache;
    }
    if (!forceFresh && state.inflightChallenge) return state.inflightChallenge;
    var url = challengeUrl || (DEFAULT_BOT_BASE + '/challenge');
    state.inflightChallenge = fetch(url, {
      credentials: url.indexOf('http') === 0 && root.location && url.indexOf(root.location.origin) !== 0 ? 'omit' : 'include',
      cache: 'no-store',
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (d) {
        state.challengeCache = d;
        state.challengeFetchedAt = Date.now();
        return d;
      })
      .catch(function () {
        return null;
      })
      .finally(function () {
        state.inflightChallenge = null;
      });
    return state.inflightChallenge;
  }

  async function solvePow(powObj) {
    if (!powObj || !powObj.challenge || !root.crypto || !root.crypto.subtle) {
      throw new Error('ERR_BOT_VERIFY_FAILED');
    }
    var enc = new TextEncoder();
    var diff = Math.max(12, Math.min(20, Number(powObj.diff || 16)));
    var ch = String(powObj.challenge);
    for (var n = 0; n < 1500000; n++) {
      if (n > 0 && n % 2000 === 0) {
        await new Promise(function (r) { setTimeout(r, 0); });
      }
      var buf = await root.crypto.subtle.digest('SHA-256', enc.encode(ch + ':' + n));
      var u8 = new Uint8Array(buf);
      var bits = 0;
      for (var i = 0; i < u8.length; i++) {
        if (u8[i] === 0) bits += 8;
        else {
          bits += Math.clz32(u8[i]) - 24;
          break;
        }
      }
      if (bits >= diff) {
        return 'pow.' + ch + '|' + n;
      }
    }
    throw new Error('ERR_BOT_VERIFY_FAILED');
  }

  function nextMode(cur) {
    if (cur === 'slider') return 'click_order';
    if (cur === 'click_order') return 'icon_qa';
    return 'slider';
  }

  var MODAL_STYLES =
    ':host{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:flex-end;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 14px calc(max(14px,env(safe-area-inset-bottom)) + 8px);background:rgba(0,0,0,0.76);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);overscroll-behavior:none;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","Helvetica Neue",sans-serif;color-scheme:dark;}' +
    '@media(min-width:640px){:host{align-items:center;}}' +
    '@keyframes smPopIn{0%{opacity:0;transform:translate3d(0,26px,0) scale(0.96);}70%{opacity:1;transform:translate3d(0,-3px,0) scale(1.01);}100%{opacity:1;transform:translate3d(0,0,0) scale(1);}}' +
    '@keyframes smShake{0%,100%{transform:translate3d(0,0,0);}20%{transform:translate3d(-7px,0,0);}45%{transform:translate3d(7px,0,0);}70%{transform:translate3d(-4px,0,0);}88%{transform:translate3d(3px,0,0);}}' +
    '@keyframes smPinPop{0%{opacity:0;transform:translate(-50%,-50%) scale(0.35);}70%{opacity:1;transform:translate(-50%,-50%) scale(1.12);}100%{opacity:1;transform:translate(-50%,-50%) scale(1);}}' +
    '@keyframes smSpin{to{transform:rotate(360deg);}}' +
    '.card{width:min(100%,388px);background:#121214;border:1px solid rgba(255,255,255,0.10);border-radius:24px;padding:18px 18px 16px;box-shadow:0 28px 72px rgba(0,0,0,0.88);color:#F5F5F7;animation:smPopIn 340ms cubic-bezier(0.22,1.1,0.36,1) both;box-sizing:border-box;}' +
    '.card.shake{animation:smShake 360ms cubic-bezier(0.36,0.07,0.19,0.97);}' +
    '.top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;}' +
    '.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.30);color:#34D399;font-size:11.5px;font-weight:600;white-space:nowrap;flex-shrink:0;}' +
    '.top-acts{display:flex;align-items:center;gap:6px;flex-shrink:0;}' +
    '.icon-btn{width:32px;height:32px;border-radius:999px;border:1px solid rgba(255,255,255,0.10);background:#1C1C1E;color:#D4D4D8;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;font-size:14px;transition:background 140ms ease,color 140ms ease;padding:0;flex-shrink:0;}' +
    '.icon-btn:hover{background:#2A2A2E;color:#FFFFFF;}' +
    '.title{margin:0 0 4px;font-size:17px;font-weight:600;letter-spacing:-0.015em;color:#FFFFFF;text-align:left;}' +
    '.prompt{margin:0 0 12px;font-size:13px;line-height:1.45;color:#D4D4D8;text-align:left;min-height:20px;}' +
    '.prompt strong{color:#34D399;font-weight:700;}' +
    '.stage-wrap{position:relative;width:100%;border-radius:16px;overflow:hidden;background:#0A0A0C;border:1px solid rgba(255,255,255,0.10);touch-action:none;box-sizing:border-box;}' +
    '.stage-wrap.slider-aspect{aspect-ratio:2/1;}' +
    '.stage-wrap.click-aspect{aspect-ratio:16/9;}' +
    '.bg-img{display:block;width:100%;height:100%;object-fit:fill;pointer-events:none;-webkit-user-drag:none;}' +
    '.piece-img{position:absolute;left:0;top:0;pointer-events:none;will-change:transform;filter:drop-shadow(0 3px 8px rgba(0,0,0,0.75));-webkit-user-drag:none;}' +
    '.pin{position:absolute;width:26px;height:26px;border-radius:999px;background:#10B981;border:2px solid #FFFFFF;color:#052E16;font-size:12.5px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(16,185,129,0.55);pointer-events:none;transform:translate(-50%,-50%);animation:smPinPop 240ms cubic-bezier(0.22,1.2,0.36,1) both;}' +
    '.overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(0,0,0,0.62);backdrop-filter:blur(4px);font-size:13px;font-weight:600;color:#F5F5F7;opacity:0;pointer-events:none;transition:opacity 180ms ease;}' +
    '.overlay.show{opacity:1;pointer-events:auto;}' +
    '.overlay.ok{background:rgba(6,78,59,0.78);color:#A7F3D0;}' +
    '.spin{width:22px;height:22px;border:2.5px solid rgba(16,185,129,0.22);border-top-color:#10B981;border-radius:50%;animation:smSpin 0.8s linear infinite;}' +
    '.track{position:relative;margin-top:12px;height:46px;border-radius:999px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.10);overflow:hidden;touch-action:none;display:flex;align-items:center;justify-content:center;}' +
    '.track-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:linear-gradient(90deg,rgba(16,185,129,0.22),rgba(16,185,129,0.44));pointer-events:none;will-change:width;}' +
    '.track-fill.err{background:linear-gradient(90deg,rgba(239,68,68,0.22),rgba(239,68,68,0.44));}' +
    '.track-label{position:relative;z-index:1;font-size:12.5px;font-weight:500;color:#A1A1AA;pointer-events:none;white-space:nowrap;}' +
    '.thumb{position:absolute;left:3px;top:3px;width:40px;height:40px;border-radius:999px;background:#F5F5F7;color:#09090B;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:700;cursor:grab;box-shadow:0 4px 14px rgba(0,0,0,0.45);z-index:2;touch-action:none;will-change:transform;}' +
    '.thumb:active{cursor:grabbing;background:#FFFFFF;}' +
    '.thumb.ok{background:#10B981;color:#052E16;}' +
    '.thumb.err{background:#EF4444;color:#FFFFFF;}' +
    '.status-bar{margin-top:10px;min-height:18px;font-size:12px;line-height:1.4;color:#A1A1AA;text-align:left;}' +
    '.status-bar.err{color:#FCA5A5;}' +
    '.status-bar.ok{color:#34D399;font-weight:600;}' +
    '.footer-acts{margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
    '.btn{display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:#1C1C1E;color:#E5E5EA;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background 140ms ease,transform 120ms ease;}' +
    '.btn:hover{background:#2A2A2E;}' +
    '.btn:active{transform:scale(0.97);}' +
    '.btn-primary{background:#10B981;border-color:#10B981;color:#052E16;}' +
    '.btn-primary:hover{background:#34D399;}' +
    '.ts-slot{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:92px;gap:10px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:16px;}';

  function openInteractiveModal(opts) {
    var o = opts || {};
    var locale = detectLocale(o.locale);
    var copy = getCopy(locale);
    var ep = resolveEndpoints(o);
    var scenario = String(o.scenario || 'auth');
    var currentMode = o.mode === 'click_order' || o.mode === 'icon_qa' ? o.mode : 'slider';
    var failCount = 0;

    return new Promise(function (resolve, reject) {
      var host = doc.createElement('div');
      host.setAttribute('data-sm-bot-guard-modal', '1');
      var shadow = host.attachShadow({ mode: 'open' });
      var style = doc.createElement('style');
      style.textContent = MODAL_STYLES;

      var card = doc.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<div class="top">' +
        '  <span class="badge"><span aria-hidden="true">🛡</span><span>' + copy.badge + '</span></span>' +
        '  <div class="top-acts">' +
        '    <button type="button" class="icon-btn refresh-btn" title="' + copy.refresh + '" aria-label="' + copy.refresh + '">↻</button>' +
        '    <button type="button" class="icon-btn close-btn" title="' + copy.cancel + '" aria-label="' + copy.cancel + '">✕</button>' +
        '  </div>' +
        '</div>' +
        '<h3 class="title">' + copy.title + '</h3>' +
        '<p class="prompt">' + copy.loading + '</p>' +
        '<div class="stage-container"></div>' +
        '<div class="status-bar"></div>' +
        '<div class="footer-acts">' +
        '  <button type="button" class="btn switch-btn">' + copy.switchMode + '</button>' +
        '  <button type="button" class="btn reset-btn" style="display:none">' + copy.reset + '</button>' +
        '</div>';

      shadow.appendChild(style);
      shadow.appendChild(card);
      doc.body.appendChild(host);

      var cleaned = false;
      var activeChallenge = null;
      var busy = false;
      var clickPoints = [];
      var turnstileWidgetId = null;

      var promptEl = card.querySelector('.prompt');
      var stageContainer = card.querySelector('.stage-container');
      var statusEl = card.querySelector('.status-bar');
      var refreshBtn = card.querySelector('.refresh-btn');
      var closeBtn = card.querySelector('.close-btn');
      var switchBtn = card.querySelector('.switch-btn');
      var resetBtn = card.querySelector('.reset-btn');

      function setStatus(text, kind) {
        statusEl.textContent = text || '';
        statusEl.className = 'status-bar' + (kind ? ' ' + kind : '');
      }

      function triggerShake() {
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
      }

      function close(err, token) {
        if (cleaned) return;
        cleaned = true;
        try {
          if (turnstileWidgetId !== null && root.turnstile) {
            root.turnstile.remove(turnstileWidgetId);
          }
        } catch (e) {}
        doc.removeEventListener('keydown', onKeyDown);
        if (host.parentNode) host.parentNode.removeChild(host);
        if (err) reject(err);
        else resolve(token);
      }

      function onKeyDown(ev) {
        if (ev.key === 'Escape') close(new Error('ERR_BOT_CANCELLED'));
      }
      doc.addEventListener('keydown', onKeyDown);

      closeBtn.addEventListener('click', function () {
        close(new Error('ERR_BOT_CANCELLED'));
      });

      refreshBtn.addEventListener('click', function () {
        if (busy) return;
        loadChallenge(currentMode);
      });

      switchBtn.addEventListener('click', function () {
        if (busy) return;
        currentMode = nextMode(currentMode);
        loadChallenge(currentMode);
      });

      async function submitVerify(payload, onUiReset) {
        if (busy || !activeChallenge) return;
        busy = true;
        setStatus(copy.verifying, '');
        var ov = stageContainer.querySelector('.overlay');
        if (ov) {
          ov.className = 'overlay show';
          ov.innerHTML = '<div class="spin"></div><span>' + copy.verifying + '</span>';
        }
        try {
          var res = await fetch(ep.interactiveVerifyUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-SM-Locale': locale,
            },
            body: JSON.stringify(Object.assign({
              challengeToken: activeChallenge.challengeToken,
              failCount: failCount,
              locale: locale,
            }, payload)),
          });
          var data = await res.json().catch(function () { return null; });
          if (data && data.ok && data.botToken) {
            setStatus(copy.passed, 'ok');
            if (ov) {
              ov.className = 'overlay show ok';
              ov.innerHTML = '<span style="font-size:28px">✓</span><span>' + copy.passed + '</span>';
            }
            var thumb = stageContainer.querySelector('.thumb');
            if (thumb) thumb.className = 'thumb ok';
            state.lastToken = data.botToken;
            state.lastTokenAt = Date.now();
            setTimeout(function () {
              close(null, data.botToken);
            }, 220);
            return;
          }

          failCount += 1;
          triggerShake();
          var errMsg = (data && data.message) || copy.failed;
          setStatus(errMsg, 'err');
          if (typeof onUiReset === 'function') onUiReset();
          var nextM = (data && data.escalateMode) || currentMode;
          currentMode = nextM;
          busy = false;
          setTimeout(function () {
            if (!cleaned) loadChallenge(currentMode);
          }, 560);
        } catch (err) {
          busy = false;
          triggerShake();
          setStatus(copy.networkErr, 'err');
          if (ov) ov.className = 'overlay';
          if (typeof onUiReset === 'function') onUiReset();
        }
      }

      function renderSliderUi(ch) {
        resetBtn.style.display = 'none';
        promptEl.textContent = ch.prompt || copy.sliderHint;

        var pieceYPercent = ((Number(ch.pieceY || 0) / Number(ch.height || 160)) * 100).toFixed(3);
        var pieceWPercent = ((Number(ch.pieceSize || 52) / Number(ch.width || 320)) * 100).toFixed(3);

        stageContainer.innerHTML =
          '<div class="stage-wrap slider-aspect">' +
          '  <img class="bg-img" alt="puzzle background" src="' + ch.bgImage + '" />' +
          '  <img class="piece-img" alt="puzzle piece" src="' + ch.pieceImage + '" style="top:' + pieceYPercent + '%;width:' + pieceWPercent + '%;transform:translate3d(0px,0,0);" />' +
          '  <div class="overlay"></div>' +
          '</div>' +
          '<div class="track">' +
          '  <div class="track-fill"></div>' +
          '  <span class="track-label">' + copy.sliderHint + '</span>' +
          '  <div class="thumb" role="slider" tabindex="0" aria-label="' + copy.sliderHint + '">→</div>' +
          '</div>';

        var stage = stageContainer.querySelector('.stage-wrap');
        var pieceEl = stageContainer.querySelector('.piece-img');
        var track = stageContainer.querySelector('.track');
        var fill = stageContainer.querySelector('.track-fill');
        var label = stageContainer.querySelector('.track-label');
        var thumb = stageContainer.querySelector('.thumb');

        var dragging = false;
        var startClientX = 0;
        var currentDx = 0;
        var maxThumbTravel = 240;
        var maxPieceTravel = 260;
        var trail = [];

        function computeBounds() {
          var trackW = track.getBoundingClientRect().width || 320;
          var stageW = stage.getBoundingClientRect().width || 320;
          var pieceRatio = Number(ch.pieceSize || 52) / Number(ch.width || 320);
          maxThumbTravel = Math.max(40, trackW - 46);
          maxPieceTravel = Math.max(40, stageW * (1 - pieceRatio));
        }

        function resetVisual() {
          thumb.className = 'thumb err';
          fill.className = 'track-fill err';
          setTimeout(function () {
            thumb.style.transition = 'transform 280ms cubic-bezier(0.22,1.15,0.36,1)';
            pieceEl.style.transition = 'transform 280ms cubic-bezier(0.22,1.15,0.36,1)';
            fill.style.transition = 'width 280ms cubic-bezier(0.22,1.15,0.36,1)';
            thumb.style.transform = 'translate3d(0px,0,0)';
            pieceEl.style.transform = 'translate3d(0px,0,0)';
            fill.style.width = '0px';
            thumb.className = 'thumb';
            fill.className = 'track-fill';
            label.textContent = copy.sliderHint;
          }, 220);
        }

        thumb.addEventListener('pointerdown', function (ev) {
          if (busy) return;
          ev.preventDefault();
          computeBounds();
          dragging = true;
          startClientX = ev.clientX;
          currentDx = 0;
          trail = [{ x: 0, y: Math.round(ev.clientY), t: Math.round(performance.now()) }];
          thumb.style.transition = 'none';
          pieceEl.style.transition = 'none';
          fill.style.transition = 'none';
          label.textContent = copy.sliderHold;
          setStatus('', '');
          try {
            thumb.setPointerCapture(ev.pointerId);
          } catch (e) {}
        });

        thumb.addEventListener('pointermove', function (ev) {
          if (!dragging || busy) return;
          ev.preventDefault();
          var rawDx = ev.clientX - startClientX;
          currentDx = Math.max(0, Math.min(maxThumbTravel, rawDx));
          var ratio = maxThumbTravel > 0 ? currentDx / maxThumbTravel : 0;
          var piecePx = ratio * maxPieceTravel;
          var canonicalX = ratio * (Number(ch.width || 320) - Number(ch.pieceSize || 52));

          thumb.style.transform = 'translate3d(' + currentDx.toFixed(1) + 'px,0,0)';
          pieceEl.style.transform = 'translate3d(' + piecePx.toFixed(1) + 'px,0,0)';
          fill.style.width = (currentDx + 23).toFixed(1) + 'px';

          if (trail.length < 180) {
            trail.push({
              x: Number(canonicalX.toFixed(1)),
              y: Number(ev.clientY.toFixed(1)),
              t: Math.round(performance.now()),
            });
          }
        });

        function finishDrag(ev) {
          if (!dragging) return;
          dragging = false;
          try {
            if (ev && ev.pointerId !== undefined) thumb.releasePointerCapture(ev.pointerId);
          } catch (e) {}
          var ratio = maxThumbTravel > 0 ? currentDx / maxThumbTravel : 0;
          var canonicalX = Number((ratio * (Number(ch.width || 320) - Number(ch.pieceSize || 52))).toFixed(1));
          if (canonicalX < 18) {
            resetVisual();
            return;
          }
          if (trail.length === 0 || Math.abs(trail[trail.length - 1].x - canonicalX) > 0.5) {
            trail.push({
              x: canonicalX,
              y: ev ? Number(ev.clientY.toFixed(1)) : 0,
              t: Math.round(performance.now()),
            });
          }
          submitVerify({ x: canonicalX, trail: trail }, resetVisual);
        }

        thumb.addEventListener('pointerup', finishDrag);
        thumb.addEventListener('pointercancel', finishDrag);
      }

      function renderClickOrIconUi(ch) {
        clickPoints = [];
        resetBtn.style.display = 'inline-flex';
        var expected = Number(ch.expectedCount || (ch.targets ? ch.targets.length : 2));

        if (ch.mode === 'click_order' && Array.isArray(ch.targets)) {
          promptEl.innerHTML =
            (locale === 'en' ? 'Tap in exact order: ' : '请按顺序依次点击：') +
            '<strong>' + ch.targets.join(' → ') + '</strong>';
        } else {
          promptEl.textContent = ch.prompt || copy.iconHint;
        }

        stageContainer.innerHTML =
          '<div class="stage-wrap click-aspect" style="cursor:crosshair">' +
          '  <img class="bg-img" alt="verification challenge" src="' + ch.bgImage + '" />' +
          '  <div class="pins-layer"></div>' +
          '  <div class="overlay"></div>' +
          '</div>';

        var stage = stageContainer.querySelector('.stage-wrap');
        var pinsLayer = stageContainer.querySelector('.pins-layer');

        function renderPins() {
          pinsLayer.innerHTML = '';
          for (var i = 0; i < clickPoints.length; i++) {
            var p = clickPoints[i];
            var pin = doc.createElement('div');
            pin.className = 'pin';
            pin.style.left = ((p.x / Number(ch.width || 320)) * 100).toFixed(2) + '%';
            pin.style.top = ((p.y / Number(ch.height || 180)) * 100).toFixed(2) + '%';
            pin.textContent = ch.mode === 'click_order' ? String(i + 1) : '✓';
            pinsLayer.appendChild(pin);
          }
        }

        resetBtn.onclick = function () {
          if (busy) return;
          clickPoints = [];
          renderPins();
          setStatus('', '');
        };

        stage.addEventListener('pointerdown', function (ev) {
          if (busy) return;
          ev.preventDefault();
          var rect = stage.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          var cx = ((ev.clientX - rect.left) / rect.width) * Number(ch.width || 320);
          var cy = ((ev.clientY - rect.top) / rect.height) * Number(ch.height || 180);

          // In icon_qa mode, tapping an already selected icon unselects it
          if (ch.mode === 'icon_qa') {
            for (var i = 0; i < clickPoints.length; i++) {
              var dist = Math.hypot(clickPoints[i].x - cx, clickPoints[i].y - cy);
              if (dist < 24) {
                clickPoints.splice(i, 1);
                renderPins();
                return;
              }
            }
          }

          if (clickPoints.length >= expected) return;
          clickPoints.push({
            x: Number(cx.toFixed(1)),
            y: Number(cy.toFixed(1)),
            t: Math.round(performance.now()),
          });
          renderPins();

          if (clickPoints.length === expected) {
            submitVerify({ points: clickPoints }, function () {
              clickPoints = [];
              renderPins();
            });
          }
        });
      }

      async function loadChallenge(mode) {
        if (cleaned) return;
        busy = true;
        activeChallenge = null;
        setStatus('', '');
        promptEl.textContent = copy.loading;
        stageContainer.innerHTML =
          '<div class="stage-wrap slider-aspect"><div class="overlay show"><div class="spin"></div><span>' +
          copy.loading +
          '</span></div></div>';

        // If Turnstile was explicitly requested and siteKey is available, render Turnstile inside modal
        if (mode === 'turnstile' && o.turnstileSiteKey) {
          var loaded = await loadTurnstileScript(2500);
          if (loaded && root.turnstile) {
            busy = false;
            promptEl.textContent = copy.turnstilePrompt;
            stageContainer.innerHTML = '<div class="ts-slot"><div class="ts-box"></div></div>';
            var tsBox = stageContainer.querySelector('.ts-box');
            turnstileWidgetId = root.turnstile.render(tsBox, {
              sitekey: o.turnstileSiteKey,
              theme: 'dark',
              action: scenario,
              callback: function (tok) {
                setStatus(copy.passed, 'ok');
                state.lastToken = 'ts.' + tok;
                state.lastTokenAt = Date.now();
                setTimeout(function () {
                  close(null, 'ts.' + tok);
                }, 150);
              },
              'error-callback': function () {
                currentMode = 'slider';
                loadChallenge('slider');
              },
            });
            return;
          }
          currentMode = 'slider';
          mode = 'slider';
        }

        try {
          var url =
            ep.interactiveCreateUrl +
            '?mode=' + encodeURIComponent(mode) +
            '&locale=' + encodeURIComponent(locale) +
            '&scenario=' + encodeURIComponent(scenario);
          var res = await fetch(url, {
            method: 'GET',
            headers: { 'X-SM-Locale': locale },
            cache: 'no-store',
          });
          var data = await res.json().catch(function () { return null; });
          if (!data || !data.ok || !data.challengeToken) {
            throw new Error((data && data.message) || copy.networkErr);
          }
          activeChallenge = data;
          currentMode = data.mode || mode;
          busy = false;
          if (currentMode === 'slider') {
            renderSliderUi(data);
          } else {
            renderClickOrIconUi(data);
          }
        } catch (err) {
          busy = false;
          setStatus((err && err.message) || copy.networkErr, 'err');
        }
      }

      loadChallenge(o.turnstileSiteKey && !o.forceInteractive ? 'turnstile' : currentMode);
    });
  }

  async function trySilentTurnstile(siteKey, scenario) {
    var loaded = await loadTurnstileScript(2500);
    if (!loaded || !root.turnstile) return null;
    return new Promise(function (resolve) {
      var box = doc.createElement('div');
      box.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden;';
      doc.body.appendChild(box);
      var settled = false;
      var wid = null;
      var finish = function (val) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          if (wid !== null && root.turnstile) root.turnstile.remove(wid);
        } catch (e) {}
        if (box.parentNode) box.parentNode.removeChild(box);
        resolve(val);
      };
      var timer = setTimeout(function () {
        finish(null);
      }, 2800);
      try {
        wid = root.turnstile.render(box, {
          sitekey: siteKey,
          theme: 'dark',
          execution: 'execute',
          appearance: 'interaction-only',
          action: scenario || 'auth',
          callback: function (token) {
            finish('ts.' + token);
          },
          'error-callback': function () {
            finish(null);
          },
        });
        root.turnstile.execute(wid);
      } catch (e) {
        finish(null);
      }
    });
  }

  /**
   * Primary verification helper:
   * 1. Tries silent Turnstile Managed when configured & not forcing interactive.
   * 2. On CN timeout / unconfigured Turnstile / high-risk escalation:
   *    - If `interactiveOnFallback !== false`: opens 120Hz interactive slider/click_order/icon_qa modal.
   *    - Otherwise falls back to silent WebCrypto PoW (low-risk background preflight only).
   */
  async function getProof(scenario, opts) {
    var options = opts || {};
    var now = Date.now();
    if (!options.forceFresh && state.lastToken && now - state.lastTokenAt < 35000) {
      return state.lastToken;
    }
    if (!options.forceFresh && state.inflightProof) return state.inflightProof;

    var ep = resolveEndpoints(options);
    state.inflightProof = (async function () {
      var ch = await fetchChallengeMeta(ep.challengeUrl, Boolean(options.forceFresh));
      if (!options.forceInteractive && ch && ch.turnstileSiteKey) {
        var tsTok = await trySilentTurnstile(ch.turnstileSiteKey, scenario || 'auth');
        if (tsTok) {
          state.lastToken = tsTok;
          state.lastTokenAt = Date.now();
          return tsTok;
        }
      }

      if (options.forceInteractive || options.interactiveOnFallback) {
        return openInteractiveModal({
          scenario: scenario || 'auth',
          mode: options.mode || 'slider',
          locale: options.locale,
          botBase: ep.base,
          interactiveCreateUrl: options.interactiveCreateUrl,
          interactiveVerifyUrl: options.interactiveVerifyUrl,
          turnstileSiteKey: options.forceInteractive ? '' : ch && ch.turnstileSiteKey,
          forceInteractive: Boolean(options.forceInteractive || !ch || !ch.turnstileSiteKey),
        });
      }

      if (ch && ch.pow) {
        var powTok = await solvePow(ch.pow);
        state.lastToken = powTok;
        state.lastTokenAt = Date.now();
        return powTok;
      }

      return openInteractiveModal({
        scenario: scenario || 'auth',
        mode: options.mode || 'slider',
        locale: options.locale,
        botBase: ep.base,
        forceInteractive: true,
      });
    })().finally(function () {
      state.inflightProof = null;
    });

    return state.inflightProof;
  }

  /**
   * High-level login / OTP human verification helper (always completes Turnstile OR 120Hz interactive check).
   */
  function verifyHuman(opts) {
    var o = Object.assign({ interactiveOnFallback: true, forceFresh: true }, opts || {});
    return getProof(o.scenario || 'auth', o);
  }

  function warmup(scenario, opts) {
    if (state.warmed) return;
    state.warmed = true;
    var ep = resolveEndpoints(opts);
    fetchChallengeMeta(ep.challengeUrl, false)
      .then(function (ch) {
        if (ch && ch.turnstileSiteKey) {
          return loadTurnstileScript(2500);
        }
        return false;
      })
      .catch(function () {});
    if (scenario) {
      root.__smBotGuardLastScenario = scenario;
    }
  }

  function isSafeRetryRequest(url, init) {
    var method = String((init && init.method) || 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD') return true;
    var hdrs = (init && init.headers) || {};
    var hasIdem =
      (typeof hdrs.get === 'function' && (hdrs.get('idempotency-key') || hdrs.get('x-idempotency-key'))) ||
      Boolean(hdrs['Idempotency-Key'] || hdrs['idempotency-key'] || hdrs['X-Idempotency-Key']);
    if (hasIdem) return true;
    var u = String(url || '');
    return /\/(?:v1\/qr\/create|v1\/oauth\/create|auth\/login|auth\/register|orders\/lookup)(?:$|\?)/.test(u);
  }

  async function fetchWithGuard(url, init, scenario, opts) {
    var reqInit = Object.assign({}, init || {});
    var headers = new Headers(reqInit.headers || {});
    if (!headers.has('X-SM-Bot-Token')) {
      try {
        var proof = await getProof(scenario || 'auth', opts);
        if (proof) headers.set('X-SM-Bot-Token', proof);
      } catch (e) {}
    }
    reqInit.headers = headers;
    var res = await root.fetch(url, reqInit);
    if (res.status !== 403) return res;

    var cloned = res.clone();
    var payload = null;
    try {
      payload = await cloned.json();
    } catch (e) {}

    var code = payload && payload.errorCode;
    if (
      code !== 'ERR_TURNSTILE_REQUIRED' &&
      code !== 'ERR_BOT_CHALLENGE_REQUIRED' &&
      code !== 'ERR_BOT_VERIFY_FAILED' &&
      code !== 'ERR_BOT_INTERACTIVE_EXPIRED'
    ) {
      return res;
    }
    if (!isSafeRetryRequest(url, reqInit)) {
      return res;
    }
    var freshToken = await openInteractiveModal({
      scenario: scenario || 'auth',
      mode: (payload && payload.escalateMode) || 'slider',
      botBase: (opts && opts.botBase) || DEFAULT_BOT_BASE,
      turnstileSiteKey: payload && payload.turnstileSiteKey,
      forceInteractive: true,
    });
    var retryHeaders = new Headers(reqInit.headers || {});
    retryHeaders.set('X-SM-Bot-Token', freshToken);
    reqInit.headers = retryHeaders;
    return root.fetch(url, reqInit);
  }

  function attachToForm(formEl, scenario) {
    if (!formEl || formEl.dataset.smGuardAttached === '1') return;
    formEl.dataset.smGuardAttached = '1';
    if (!formEl.querySelector('input[name="_sm_hp"]')) {
      var hp = doc.createElement('input');
      hp.type = 'text';
      hp.name = '_sm_hp';
      hp.tabIndex = -1;
      hp.autocomplete = 'off';
      hp.setAttribute('aria-hidden', 'true');
      hp.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
      formEl.appendChild(hp);
    }
    if (!formEl.querySelector('input[name="_sm_ts"]')) {
      var ts = doc.createElement('input');
      ts.type = 'hidden';
      ts.name = '_sm_ts';
      ts.value = String(Date.now());
      formEl.appendChild(ts);
    }
    formEl.addEventListener(
      'focusin',
      function () {
        warmup(scenario || 'auth');
      },
      { once: true, passive: true }
    );
  }

  // Silent passive warmup on first user interaction with forms/login triggers
  if (doc) {
    doc.addEventListener(
      'pointerdown',
      function (ev) {
        var t =
          ev.target && ev.target.closest
            ? ev.target.closest('[data-sm-login],[data-sm-qr-login],form,button[type="submit"]')
            : null;
        if (t) warmup('auth');
      },
      { passive: true, capture: true }
    );
  }

  root.ShineMightBotGuard = {
    version: '2.0.0',
    warmup: warmup,
    getProof: getProof,
    verifyHuman: verifyHuman,
    openChallengeModal: openInteractiveModal,
    openInteractiveModal: openInteractiveModal,
    fetchWithGuard: fetchWithGuard,
    attachToForm: attachToForm,
  };
})(typeof window !== 'undefined' ? window : globalThis);
