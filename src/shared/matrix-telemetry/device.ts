import { scrubPiiText } from './privacy';
import type {
  TelemetryBrowserFamily,
  TelemetryClientContext,
  TelemetryContentCategory,
  TelemetryOsFamily,
  TelemetryPlatform,
} from './types';

export interface DeviceEnvInput {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  matchMediaStandalone?: boolean;
  innerWidth?: number;
  innerHeight?: number;
  screenWidth?: number;
  screenHeight?: number;
  devicePixelRatio?: number;
  language?: string;
  timezone?: string;
  origin?: string;
  pathname?: string;
  search?: string;
  protocol?: string;
  referrer?: string;
  title?: string;
  hasCapacitorNative?: boolean;
  capacitorPlatform?: string;
  hasIosCrashBridge?: boolean;
  hasAndroidCrashBridge?: boolean;
  isMiniProgram?: boolean;
  highEntropyModel?: string;
  highEntropyPlatformVersion?: string;
}

export interface OsInfo {
  osFamily: TelemetryOsFamily;
  osVersion: string;
}

export interface DeviceInfo {
  deviceBrand: string;
  deviceModel: string;
}

export interface PageMetadata {
  route: string;
  fullUrl: string;
  pageTitle: string;
  referrerDomain: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  contentCategory: TelemetryContentCategory;
  contentId?: string;
}

interface HighEntropyHints {
  model: string;
  platformVersion: string;
}

interface NavigatorWithHints {
  userAgent?: string;
  platform?: string;
  language?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  userAgentData?: {
    mobile?: boolean;
    platform?: string;
    getHighEntropyValues?: (
      hints: string[],
    ) => Promise<{ model?: string; platformVersion?: string }>;
  };
}

interface ExtendedWindow {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
  };
  webkit?: {
    messageHandlers?: {
      smCrashBridge?: { postMessage?: (msg: unknown) => void };
    };
  };
  SmCrashAndroid?: {
    addBreadcrumb?: (json: string) => void;
  };
  __wxjs_environment?: string;
  tt?: { miniProgram?: unknown };
  matchMedia?: (query: string) => { matches: boolean };
  innerWidth?: number;
  innerHeight?: number;
  devicePixelRatio?: number;
  screen?: { width?: number; height?: number };
  location?: {
    origin?: string;
    pathname?: string;
    search?: string;
    protocol?: string;
  };
}

let cachedHighEntropy: HighEntropyHints | null = null;
let highEntropyPromise: Promise<HighEntropyHints | null> | null = null;

export function resetDeviceHintCache(): void {
  cachedHighEntropy = null;
  highEntropyPromise = null;
}

export function primeHighEntropyDeviceHints(): Promise<HighEntropyHints | null> {
  if (cachedHighEntropy) return Promise.resolve(cachedHighEntropy);
  if (highEntropyPromise) return highEntropyPromise;
  if (typeof navigator === 'undefined') return Promise.resolve(null);

  const nav = navigator as unknown as NavigatorWithHints;
  const getter = nav.userAgentData?.getHighEntropyValues;
  if (typeof getter !== 'function') return Promise.resolve(null);

  highEntropyPromise = getter
    .call(nav.userAgentData, ['model', 'platformVersion'])
    .then((res) => {
      cachedHighEntropy = {
        model: typeof res?.model === 'string' ? scrubPiiText(res.model.trim(), 64) : '',
        platformVersion:
          typeof res?.platformVersion === 'string'
            ? scrubPiiText(res.platformVersion.trim(), 32)
            : '',
      };
      return cachedHighEntropy;
    })
    .catch(() => null);

  return highEntropyPromise;
}

function readBrowserEnv(override?: DeviceEnvInput): Required<DeviceEnvInput> {
  const win = (typeof window !== 'undefined' ? window : undefined) as ExtendedWindow | undefined;
  const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
    | NavigatorWithHints
    | undefined;
  const doc = typeof document !== 'undefined' ? document : undefined;

  let matchMediaStandalone = false;
  if (override?.matchMediaStandalone !== undefined) {
    matchMediaStandalone = override.matchMediaStandalone;
  } else if (win && typeof win.matchMedia === 'function') {
    try {
      matchMediaStandalone = Boolean(win.matchMedia('(display-mode: standalone)').matches);
    } catch {
      matchMediaStandalone = false;
    }
  }

  let capPlatform = '';
  let hasCapacitorNative = false;
  if (override?.capacitorPlatform !== undefined) {
    capPlatform = override.capacitorPlatform;
  } else if (win?.Capacitor && typeof win.Capacitor.getPlatform === 'function') {
    try {
      capPlatform = String(win.Capacitor.getPlatform() || '').toLowerCase();
    } catch {
      capPlatform = '';
    }
  }
  if (override?.hasCapacitorNative !== undefined) {
    hasCapacitorNative = override.hasCapacitorNative;
  } else if (win?.Capacitor) {
    try {
      hasCapacitorNative =
        typeof win.Capacitor.isNativePlatform === 'function'
          ? Boolean(win.Capacitor.isNativePlatform())
          : capPlatform === 'ios' || capPlatform === 'android';
    } catch {
      hasCapacitorNative = false;
    }
  }

  let timezone = '';
  if (override?.timezone !== undefined) {
    timezone = override.timezone;
  } else {
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      timezone = '';
    }
  }

  const ua = override?.userAgent ?? nav?.userAgent ?? '';
  const hasIosCrashBridge =
    override?.hasIosCrashBridge ??
    Boolean(win?.webkit?.messageHandlers?.smCrashBridge);
  const hasAndroidCrashBridge =
    override?.hasAndroidCrashBridge ?? Boolean(win?.SmCrashAndroid);
  const isMiniProgram =
    override?.isMiniProgram ??
    Boolean(
      win?.__wxjs_environment === 'miniprogram' ||
        win?.tt?.miniProgram ||
        /miniProgram|ToutiaoMicroApp|BytedanceMicroApp/i.test(ua),
    );

  // Trigger non-blocking high-entropy client hints cache in real browser sessions
  if (!override && !cachedHighEntropy && !highEntropyPromise && nav?.userAgentData?.getHighEntropyValues) {
    void primeHighEntropyDeviceHints();
  }

  return {
    userAgent: ua,
    platform: override?.platform ?? nav?.platform ?? '',
    maxTouchPoints: override?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0,
    standalone: override?.standalone ?? Boolean(nav?.standalone),
    matchMediaStandalone,
    innerWidth: override?.innerWidth ?? win?.innerWidth ?? 0,
    innerHeight: override?.innerHeight ?? win?.innerHeight ?? 0,
    screenWidth: override?.screenWidth ?? win?.screen?.width ?? win?.innerWidth ?? 0,
    screenHeight: override?.screenHeight ?? win?.screen?.height ?? win?.innerHeight ?? 0,
    devicePixelRatio: override?.devicePixelRatio ?? win?.devicePixelRatio ?? 1,
    language: override?.language ?? nav?.language ?? '',
    timezone,
    origin: override?.origin ?? win?.location?.origin ?? '',
    pathname: override?.pathname ?? win?.location?.pathname ?? '/',
    search: override?.search ?? win?.location?.search ?? '',
    protocol: override?.protocol ?? win?.location?.protocol ?? '',
    referrer: override?.referrer ?? doc?.referrer ?? '',
    title: override?.title ?? doc?.title ?? '',
    hasCapacitorNative,
    capacitorPlatform: capPlatform,
    hasIosCrashBridge,
    hasAndroidCrashBridge,
    isMiniProgram,
    highEntropyModel: override?.highEntropyModel ?? cachedHighEntropy?.model ?? '',
    highEntropyPlatformVersion:
      override?.highEntropyPlatformVersion ?? cachedHighEntropy?.platformVersion ?? '',
  };
}

export function detectClientPlatform(override?: DeviceEnvInput): TelemetryPlatform {
  const env = readBrowserEnv(override);
  const ua = env.userAgent;

  // 1. Native app containers (Capacitor & ShineMight native crash bridges)
  if (env.hasCapacitorNative) {
    if (env.capacitorPlatform === 'ios') return 'ios_app';
    if (env.capacitorPlatform === 'android') return 'android_app';
  }
  if (env.hasIosCrashBridge) return 'ios_app';
  if (env.hasAndroidCrashBridge) return 'android_app';
  if (/^(?:capacitor|ionic|app):$/i.test(env.protocol)) {
    if (/Android/i.test(ua)) return 'android_app';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios_app';
  }

  // 2. WeChat / Douyin MiniPrograms
  if (env.isMiniProgram) return 'miniapp';

  // 3. Installed Standalone PWA
  if (env.matchMediaStandalone || env.standalone) return 'pwa';

  // 4. Mobile Web / H5 (mobile UA, iPadOS touch, or touch narrow viewport)
  const isMobileUa =
    /Android|iPhone|iPod|iPad|Mobile|HarmonyOS|OpenHarmony|HMOS|MicroMessenger|BytedanceWebview|aweme|TikTok/i.test(
      ua,
    );
  const isTouchNarrow =
    env.maxTouchPoints > 0 && env.innerWidth > 0 && env.innerWidth < 768;
  const isIpadDesktopUa = /Macintosh/i.test(ua) && env.maxTouchPoints > 1;
  if (isMobileUa || isTouchNarrow || isIpadDesktopUa) {
    return 'h5';
  }

  return 'web';
}

export function detectOsInfo(override?: DeviceEnvInput): OsInfo {
  const env = readBrowserEnv(override);
  const ua = env.userAgent;
  const highVer = env.highEntropyPlatformVersion;

  // HarmonyOS / OpenHarmony must precede Android/Linux checks
  const hm = ua.match(/(?:HarmonyOS|OpenHarmony|HMOS)[/\s]*([0-9.]+)?/i);
  if (hm) {
    return { osFamily: 'HarmonyOS', osVersion: hm[1] || highVer || '' };
  }

  // iPadOS (explicit iPad or iPadOS 13+ desktop-class Safari UA with multi-touch)
  if (/iPad/i.test(ua)) {
    const m = ua.match(/OS (\d+[_.\d]*)/i);
    return { osFamily: 'iPadOS', osVersion: m ? m[1].replace(/_/g, '.') : '' };
  }
  if (/Macintosh/i.test(ua) && env.maxTouchPoints > 1) {
    const m = ua.match(/Version\/([0-9.]+)/i);
    return { osFamily: 'iPadOS', osVersion: m ? m[1] : '' };
  }

  // iOS
  if (/iPhone|iPod/i.test(ua)) {
    const m = ua.match(/OS (\d+[_.\d]*)/i);
    return { osFamily: 'iOS', osVersion: m ? m[1].replace(/_/g, '.') : '' };
  }

  // Android
  const android = ua.match(/Android[/\s]*([0-9.]+)?/i);
  if (android) {
    const ver = highVer || android[1] || '';
    return { osFamily: 'Android', osVersion: ver };
  }

  // macOS
  if (/Macintosh|Mac OS X/i.test(ua)) {
    const m = ua.match(/Mac OS X (\d+[_.\d]*)/i);
    const uaVer = m ? m[1].replace(/_/g, '.') : '';
    // Chrome freezes macOS UA version at 10.15.7; prefer high-entropy platformVersion
    const ver = highVer && (!uaVer || uaVer === '10.15.7') ? highVer : uaVer;
    return { osFamily: 'macOS', osVersion: ver };
  }

  // Windows
  const win = ua.match(/Windows NT ([0-9.]+)/i);
  if (win) {
    const nt = win[1];
    if (nt === '10.0') {
      const major = parseInt(highVer.split('.')[0] || '', 10);
      return { osFamily: 'Windows', osVersion: Number.isFinite(major) && major >= 13 ? '11' : '10' };
    }
    const ntMap: Record<string, string> = { '6.3': '8.1', '6.2': '8', '6.1': '7' };
    return { osFamily: 'Windows', osVersion: ntMap[nt] ?? nt };
  }
  if (/Windows/i.test(ua)) {
    return { osFamily: 'Windows', osVersion: highVer || '' };
  }

  // Linux / ChromeOS
  if (/Linux|CrOS|Ubuntu|Fedora|X11/i.test(ua)) {
    return { osFamily: 'Linux', osVersion: highVer || '' };
  }

  return { osFamily: 'Other', osVersion: '' };
}

interface AndroidModelRule {
  pattern: RegExp;
  brand: string;
  label?: string;
}

const ANDROID_MODEL_RULES: ReadonlyArray<AndroidModelRule> = [
  // Google Pixel
  { pattern: /\b(Pixel\s+[0-9a-zA-Z\s+]+?)(?:\s*$)/i, brand: 'Google' },

  // Samsung exact flagships & series prefixes
  { pattern: /^SM-S938/i, brand: 'Samsung', label: 'Galaxy S25 Ultra' },
  { pattern: /^SM-S936/i, brand: 'Samsung', label: 'Galaxy S25+' },
  { pattern: /^SM-S931/i, brand: 'Samsung', label: 'Galaxy S25' },
  { pattern: /^SM-S928/i, brand: 'Samsung', label: 'Galaxy S24 Ultra' },
  { pattern: /^SM-S926/i, brand: 'Samsung', label: 'Galaxy S24+' },
  { pattern: /^SM-S921/i, brand: 'Samsung', label: 'Galaxy S24' },
  { pattern: /^SM-S918/i, brand: 'Samsung', label: 'Galaxy S23 Ultra' },
  { pattern: /^SM-S916/i, brand: 'Samsung', label: 'Galaxy S23+' },
  { pattern: /^SM-S911/i, brand: 'Samsung', label: 'Galaxy S23' },
  { pattern: /^SM-S908/i, brand: 'Samsung', label: 'Galaxy S22 Ultra' },
  { pattern: /^SM-F956/i, brand: 'Samsung', label: 'Galaxy Z Fold6' },
  { pattern: /^SM-F946/i, brand: 'Samsung', label: 'Galaxy Z Fold5' },
  { pattern: /^SM-F741/i, brand: 'Samsung', label: 'Galaxy Z Flip6' },
  { pattern: /^SM-F731/i, brand: 'Samsung', label: 'Galaxy Z Flip5' },
  { pattern: /^SM-S\d+/i, brand: 'Samsung', label: 'Galaxy S' },
  { pattern: /^SM-G\d+/i, brand: 'Samsung', label: 'Galaxy S/G' },
  { pattern: /^SM-F\d+/i, brand: 'Samsung', label: 'Galaxy Z' },
  { pattern: /^SM-A\d+/i, brand: 'Samsung', label: 'Galaxy A' },
  { pattern: /^SM-N\d+/i, brand: 'Samsung', label: 'Galaxy Note' },
  { pattern: /^SM-[TX]\d+/i, brand: 'Samsung', label: 'Galaxy Tab' },
  { pattern: /\bSAMSUNG\b|^SM-/i, brand: 'Samsung' },

  // Huawei exact flagships & series prefixes
  { pattern: /^ALN-/i, brand: 'Huawei', label: 'Mate 60 Pro' },
  { pattern: /^BRA-/i, brand: 'Huawei', label: 'Mate 60' },
  { pattern: /^ALT-/i, brand: 'Huawei', label: 'Mate X5' },
  { pattern: /^HBP-/i, brand: 'Huawei', label: 'Pura 70 Ultra' },
  { pattern: /^HBN-/i, brand: 'Huawei', label: 'Pura 70 Pro' },
  { pattern: /^ADY-/i, brand: 'Huawei', label: 'Pura 70' },
  { pattern: /^CFS-|^PLR-/i, brand: 'Huawei', label: 'Mate 70' },
  { pattern: /^MNA-/i, brand: 'Huawei', label: 'P60 Pro' },
  { pattern: /^CET-/i, brand: 'Huawei', label: 'Mate 50 Pro' },
  { pattern: /^(?:NOH|NOP|ELS|ANA|TAS|LIO|OCE|JAD|VOG|ELE|BAL|GLA|LNA|DCO|GRL|PCE|VLI)-/i, brand: 'Huawei' },
  { pattern: /\bHUAWEI\b|\bMate\s*\d|\bPura\s*\d/i, brand: 'Huawei' },

  // Honor
  { pattern: /^BVL-/i, brand: 'Honor', label: 'Magic6 Pro' },
  { pattern: /^PGT-/i, brand: 'Honor', label: 'Magic5 Pro' },
  { pattern: /^PTP-/i, brand: 'Honor', label: 'Magic7' },
  { pattern: /^FCP-|^VER-/i, brand: 'Honor', label: 'Magic V' },
  { pattern: /^(?:ELP|MGI|REA|NTH|MAG|LGE|ALI|BKO)-|\bHONOR\b/i, brand: 'Honor' },

  // Xiaomi & Redmi
  { pattern: /^24129PN74/i, brand: 'Xiaomi', label: 'Xiaomi 15' },
  { pattern: /^2410DPN6C/i, brand: 'Xiaomi', label: 'Xiaomi 15 Pro' },
  { pattern: /^23116PN5B/i, brand: 'Xiaomi', label: 'Xiaomi 14' },
  { pattern: /^23127PN0C/i, brand: 'Xiaomi', label: 'Xiaomi 14 Pro' },
  { pattern: /^24031PN0D/i, brand: 'Xiaomi', label: 'Xiaomi 14 Ultra' },
  { pattern: /^2211133/i, brand: 'Xiaomi', label: 'Xiaomi 13' },
  { pattern: /^2210132/i, brand: 'Xiaomi', label: 'Xiaomi 13 Pro' },
  { pattern: /^2304FPN6D/i, brand: 'Xiaomi', label: 'Xiaomi 13 Ultra' },
  { pattern: /^23113RKC6/i, brand: 'Xiaomi', label: 'Redmi K70' },
  { pattern: /^23117RK66/i, brand: 'Xiaomi', label: 'Redmi K70 Pro' },
  { pattern: /^24117RK2C/i, brand: 'Xiaomi', label: 'Redmi K80' },
  { pattern: /^23090RA98/i, brand: 'Xiaomi', label: 'Redmi Note 13 Pro+' },
  { pattern: /\bRedmi\b|^\d{5,7}R[A-Z0-9]+$/i, brand: 'Xiaomi' },
  { pattern: /\bXiaomi\b|\bMi\s+\d|\bMIX\b|^\d{5,7}(?:PN|MN|CP|BP|DP)[A-Z0-9]+$|^M2[01]\d{2}/i, brand: 'Xiaomi' },

  // OnePlus (check before generic OPPO)
  { pattern: /^PJZ110|^CPH265[35]/i, brand: 'OnePlus', label: 'OnePlus 13' },
  { pattern: /^PJD110|^CPH258[13]/i, brand: 'OnePlus', label: 'OnePlus 12' },
  { pattern: /^PHB110|^CPH244[79]/i, brand: 'OnePlus', label: 'OnePlus 11' },
  { pattern: /^PJE110/i, brand: 'OnePlus', label: 'OnePlus Ace 3' },
  { pattern: /^PHK110/i, brand: 'OnePlus', label: 'OnePlus Ace 2' },
  { pattern: /\bOnePlus\b|^(?:NE221|LE21|IN20|KB20|PGP110)/i, brand: 'OnePlus' },

  // OPPO & realme
  { pattern: /^PKB110/i, brand: 'OPPO', label: 'Find X8' },
  { pattern: /^PKC110/i, brand: 'OPPO', label: 'Find X8 Pro' },
  { pattern: /^PHY110/i, brand: 'OPPO', label: 'Find X7 Ultra' },
  { pattern: /^PHZ110/i, brand: 'OPPO', label: 'Find X7' },
  { pattern: /^PGEM10/i, brand: 'OPPO', label: 'Find X6 Pro' },
  { pattern: /^PHN110/i, brand: 'OPPO', label: 'Find N3' },
  { pattern: /\bOPPO\b|^CPH\d{4}|^P[A-Z]{2,3}\d{2,3}/i, brand: 'OPPO' },
  { pattern: /^RMX\d{4}|\brealme\b/i, brand: 'realme' },

  // iQOO (check before generic vivo)
  { pattern: /^V2408A/i, brand: 'iQOO', label: 'iQOO 13' },
  { pattern: /^V2307A/i, brand: 'iQOO', label: 'iQOO 12' },
  { pattern: /^V2324A/i, brand: 'iQOO', label: 'iQOO Neo9' },
  { pattern: /\biQOO\b/i, brand: 'iQOO' },

  // vivo
  { pattern: /^V2415A/i, brand: 'vivo', label: 'vivo X200 Pro' },
  { pattern: /^V2405A/i, brand: 'vivo', label: 'vivo X200' },
  { pattern: /^V2366GA/i, brand: 'vivo', label: 'vivo X100 Ultra' },
  { pattern: /^V2309A/i, brand: 'vivo', label: 'vivo X100' },
  { pattern: /^V2337A/i, brand: 'vivo', label: 'vivo X Fold3' },
  { pattern: /^V2227A/i, brand: 'vivo', label: 'vivo X90' },
  { pattern: /\bvivo\b|^V\d{4}[A-Z]{1,2}$|^PD\d{4}/i, brand: 'vivo' },
];

function extractRawAndroidModel(ua: string): string {
  const paren = ua.match(/\(([^)]+)\)/);
  if (!paren) return '';
  const tokens = paren[1]
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  // Prefer token explicitly containing Build/
  const buildTok = tokens.find((t) => /\bBuild\//i.test(t));
  if (buildTok) {
    return buildTok.replace(/\s*Build\/.*$/i, '').trim();
  }

  // Otherwise pick the segment after Android version that is not boilerplate
  const androidIdx = tokens.findIndex((t) => /Android|HarmonyOS|OpenHarmony/i.test(t));
  if (androidIdx >= 0) {
    for (let i = androidIdx + 1; i < tokens.length; i += 1) {
      const candidate = tokens[i];
      if (/^(?:wv|u|linux|mobile|k|[a-z]{2}(?:-[a-z]{2})?)$/i.test(candidate)) continue;
      return candidate;
    }
  }
  return '';
}

function resolveAndroidBrandModel(rawModel: string): DeviceInfo {
  const clean = scrubPiiText(rawModel.trim(), 48);
  if (!clean || clean === 'K') {
    return { deviceBrand: 'Android', deviceModel: 'Android (Reduced UA)' };
  }
  for (const rule of ANDROID_MODEL_RULES) {
    if (rule.pattern.test(clean)) {
      const model = rule.label ? `${rule.label} (${clean})` : clean;
      return { deviceBrand: rule.brand, deviceModel: model };
    }
  }
  return { deviceBrand: 'Android', deviceModel: clean };
}

const IPHONE_SCREEN_CLASSES: Readonly<Record<string, string>> = {
  '440x956@3': 'iPhone 16 Pro Max class',
  '402x874@3': 'iPhone 16 Pro class',
  '430x932@3': 'iPhone 14/15/16 Plus/Pro Max class',
  '393x852@3': 'iPhone 14 Pro/15/16 class',
  '428x926@3': 'iPhone 12/13/14 Pro Max/Plus class',
  '390x844@3': 'iPhone 12/13/14 class',
  '414x896@3': 'iPhone XS/11 Pro Max class',
  '414x896@2': 'iPhone XR/11 class',
  '375x812@3': 'iPhone X/XS/11 Pro/mini class',
  '414x736@3': 'iPhone 6/7/8 Plus class',
  '375x667@2': 'iPhone SE/6/7/8 class',
  '320x568@2': 'iPhone SE 1st/5 class',
};

export function detectDeviceInfo(override?: DeviceEnvInput): DeviceInfo {
  const env = readBrowserEnv(override);
  const { osFamily } = detectOsInfo(override);

  if (osFamily === 'iOS') {
    const w = Math.min(env.screenWidth, env.screenHeight);
    const h = Math.max(env.screenWidth, env.screenHeight);
    const dpr = Math.max(1, Math.round(env.devicePixelRatio || 1));
    if (w > 0 && h > 0) {
      const sig = `${w}x${h}@${dpr}`;
      const cls = IPHONE_SCREEN_CLASSES[sig];
      return {
        deviceBrand: 'Apple',
        deviceModel: cls ? `iPhone (${sig}x · ${cls})` : `iPhone (${sig}x)`,
      };
    }
    return { deviceBrand: 'Apple', deviceModel: 'iPhone' };
  }

  if (osFamily === 'iPadOS') {
    const w = Math.min(env.screenWidth, env.screenHeight);
    const h = Math.max(env.screenWidth, env.screenHeight);
    const dpr = Math.max(1, Math.round(env.devicePixelRatio || 1));
    return {
      deviceBrand: 'Apple',
      deviceModel: w > 0 && h > 0 ? `iPad (${w}x${h}@${dpr}x)` : 'iPad',
    };
  }

  if (osFamily === 'Android' || osFamily === 'HarmonyOS') {
    const candidate =
      env.highEntropyModel && env.highEntropyModel !== 'K'
        ? env.highEntropyModel
        : extractRawAndroidModel(env.userAgent);
    if (!candidate && osFamily === 'HarmonyOS') {
      return { deviceBrand: 'Huawei', deviceModel: 'HarmonyOS Device' };
    }
    const resolved = resolveAndroidBrandModel(candidate);
    if (osFamily === 'HarmonyOS' && resolved.deviceBrand === 'Android') {
      return { deviceBrand: 'Huawei', deviceModel: resolved.deviceModel };
    }
    return resolved;
  }

  if (osFamily === 'macOS') {
    return { deviceBrand: 'Apple', deviceModel: 'Mac' };
  }
  if (osFamily === 'Windows') {
    return { deviceBrand: 'PC', deviceModel: 'Windows PC' };
  }
  if (osFamily === 'Linux') {
    return { deviceBrand: 'PC', deviceModel: 'Linux PC' };
  }

  return { deviceBrand: 'Unknown', deviceModel: 'Unknown' };
}

export function detectBrowserFamily(override?: DeviceEnvInput): TelemetryBrowserFamily {
  const env = readBrowserEnv(override);
  const ua = env.userAgent;
  const platform = detectClientPlatform(override);

  if (/MicroMessenger/i.test(ua)) return 'WeChat';
  if (/BytedanceWebview|aweme|TikTok|ToutiaoMicroApp|BytedanceMicroApp/i.test(ua)) return 'Douyin';
  if (/Edg\/|EdgA\/|EdgiOS\//i.test(ua)) return 'Edge';
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox';

  // Native app shells or Android/iOS embedded WebView
  const isAndroidWv = /Android/i.test(ua) && /;\s*wv\)/i.test(ua);
  const isIosWv =
    /iPhone|iPad|iPod/i.test(ua) &&
    /AppleWebKit/i.test(ua) &&
    !/Safari\//i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS/i.test(ua);
  if (platform === 'ios_app' || platform === 'android_app' || isAndroidWv || isIosWv) {
    return 'WebView';
  }

  if (/Chrome\/|CriOS\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'Other';
}

export function detectScreenRes(override?: DeviceEnvInput): string {
  const env = readBrowserEnv(override);
  const w = Math.round(env.screenWidth || env.innerWidth || 0);
  const h = Math.round(env.screenHeight || env.innerHeight || 0);
  return `${w}x${h}`;
}

export function collectClientContext(override?: DeviceEnvInput): TelemetryClientContext {
  const env = readBrowserEnv(override);
  const platform = detectClientPlatform(override);
  const { osFamily, osVersion } = detectOsInfo(override);
  const { deviceBrand, deviceModel } = detectDeviceInfo(override);
  const browserFamily = detectBrowserFamily(override);
  const screenRes = detectScreenRes(override);

  return {
    platform,
    osFamily,
    osVersion,
    deviceBrand,
    deviceModel,
    browserFamily,
    screenRes,
    lang: scrubPiiText(env.language || '', 24),
    timezone: scrubPiiText(env.timezone || '', 48),
  };
}

const GENERIC_SEGMENTS = new Set([
  'new',
  'edit',
  'list',
  'all',
  'index',
  'search',
  'category',
  'categories',
  'popular',
  'trending',
  'latest',
  'settings',
  'create',
  'explore',
  'discover',
  'home',
  'feed',
]);

const ROUTE_CATEGORY_PATTERNS: ReadonlyArray<{
  category: TelemetryContentCategory;
  re: RegExp;
}> = [
  { category: 'video', re: /^\/(?:video|videos|watch|shorts|reel|reels|cut|clip|clips)(?:\/|$)/i },
  { category: 'drama', re: /^\/(?:drama|dramas|episode|episodes|series|novel|novels|story|stories|chapter)(?:\/|$)/i },
  { category: 'news', re: /^\/(?:news|article|articles|press|headline|blog|digest)(?:\/|$)/i },
  { category: 'notes', re: /^\/(?:notes|note|post|posts|moment|moments|topic|topics)(?:\/|$)/i },
  { category: 'music', re: /^\/(?:music|track|tracks|song|songs|album|albums|playlist|playlists|artist|audio)(?:\/|$)/i },
  { category: 'commerce', re: /^\/(?:shop|store|mall|product|products|item|items|sku|cart|checkout|order|orders|sale|deals)(?:\/|$)/i },
  { category: 'ai_tool', re: /^\/(?:ai|tool|tools|studio|agent|agents|prompt|generate|workflow|gpu|compute|tax|setup|hire|jobs|ads)(?:\/|$)/i },
  { category: 'finance', re: /^\/(?:trade|exchange|market|markets|swap|wallet|pay|treasury|mint|stake|yield)(?:\/|$)/i },
  { category: 'social', re: /^\/(?:im|messages|dm|friends|match|dating|profile|u|user|users|community|circle)(?:\/|$)/i },
  { category: 'download', re: /^\/(?:download|downloads|beta|install|get|release|releases)(?:\/|$)/i },
];

const SITE_CATEGORY_FALLBACKS: ReadonlyArray<{
  category: TelemetryContentCategory;
  re: RegExp;
}> = [
  { category: 'video', re: /video|cut/i },
  { category: 'drama', re: /drama|novel/i },
  { category: 'news', re: /news/i },
  { category: 'notes', re: /notes/i },
  { category: 'music', re: /music/i },
  { category: 'commerce', re: /hmm|sheng|lookplum|trelry|skomolr|persntrny|dezi|dcdy|commerce/i },
  { category: 'finance', re: /itisdeal|usdfirm|xpayes|itiscoin|asdcoin/i },
  { category: 'social', re: /marrychat|xmyall|-im$/i },
  { category: 'ai_tool', re: /taxyes|setupyes|uptoyes|fitjob|aiads|idles|ieternal|xallin|ainfrai|xteacher|alledu|ailedu/i },
];

function extractContentIdFromPath(pathname: string): string | undefined {
  const match = pathname.match(
    /^\/(?:video|videos|watch|shorts|reel|drama|dramas|episode|novel|novels|story|news|article|articles|notes|note|post|posts|moment|moments|music|track|tracks|song|songs|album|playlist|product|products|item|items|sku|tool|agent|user|users|u|profile)\/([a-zA-Z0-9._-]{1,64})(?:\/|$)/i,
  );
  if (!match) return undefined;
  const candidate = match[1];
  if (GENERIC_SEGMENTS.has(candidate.toLowerCase())) return undefined;
  return scrubPiiText(candidate, 64);
}

export function inferContentCategory(
  pathname: string,
  search = '',
  site = '',
): { contentCategory: TelemetryContentCategory; contentId?: string } {
  const cleanPath = (pathname || '/').split(/[?#]/)[0] || '/';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const screen = (params.get('screen') || '').toLowerCase();

  let contentId = extractContentIdFromPath(cleanPath);
  if (!contentId) {
    for (const key of ['contentId', 'videoId', 'dramaId', 'trackId', 'postId', 'itemId', 'productId']) {
      const val = params.get(key);
      if (val && /^[a-zA-Z0-9._-]{1,64}$/.test(val)) {
        contentId = scrubPiiText(val, 64);
        break;
      }
    }
  }

  for (const rule of ROUTE_CATEGORY_PATTERNS) {
    if (rule.re.test(cleanPath)) {
      return { contentCategory: rule.category, ...(contentId ? { contentId } : {}) };
    }
  }

  if (screen) {
    if (/video|watch|cut/.test(screen)) return { contentCategory: 'video', ...(contentId ? { contentId } : {}) };
    if (/drama|novel/.test(screen)) return { contentCategory: 'drama', ...(contentId ? { contentId } : {}) };
    if (/news/.test(screen)) return { contentCategory: 'news', ...(contentId ? { contentId } : {}) };
    if (/moment|note/.test(screen)) return { contentCategory: 'notes', ...(contentId ? { contentId } : {}) };
    if (/music|audio|song/.test(screen)) return { contentCategory: 'music', ...(contentId ? { contentId } : {}) };
    if (/shop|mall|commerce/.test(screen)) return { contentCategory: 'commerce', ...(contentId ? { contentId } : {}) };
    if (/im|chat|match|social|friend/.test(screen)) return { contentCategory: 'social', ...(contentId ? { contentId } : {}) };
    if (/download|beta/.test(screen)) return { contentCategory: 'download', ...(contentId ? { contentId } : {}) };
  }

  if (/^\/(?:$|home\/?$|about\/?$|pricing\/?$|features\/?$|contact\/?$)/i.test(cleanPath)) {
    return { contentCategory: 'landing', ...(contentId ? { contentId } : {}) };
  }

  if (site) {
    for (const rule of SITE_CATEGORY_FALLBACKS) {
      if (rule.re.test(site)) {
        return { contentCategory: rule.category, ...(contentId ? { contentId } : {}) };
      }
    }
  }

  return { contentCategory: 'other', ...(contentId ? { contentId } : {}) };
}

export function extractReferrerDomain(referrer: string): string {
  if (!referrer) return '';
  try {
    const u = new URL(referrer);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return scrubPiiText(u.hostname.toLowerCase(), 120);
  } catch {
    return '';
  }
}

export function buildSanitizedFullUrl(origin: string, pathname: string): string {
  // Strictly strip query strings and hash fragments to prevent secret token leakage
  const rawPath = (pathname || '/').split(/[?#]/)[0] || '/';
  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const cleanPath = scrubPiiText(normalizedPath, 160);
  if (!origin || origin === 'null') return cleanPath;
  const cleanOrigin = origin.replace(/\/+$/, '');
  return scrubPiiText(`${cleanOrigin}${cleanPath}`, 240);
}

export function extractPageMetadata(options?: {
  routeOverride?: string;
  site?: string;
  env?: DeviceEnvInput;
}): PageMetadata {
  const env = readBrowserEnv(options?.env);
  const rawOverride = options?.routeOverride;
  let pathname = env.pathname || '/';
  let search = env.search || '';

  if (rawOverride) {
    const qIdx = rawOverride.indexOf('?');
    const hIdx = rawOverride.indexOf('#');
    const cutIdx =
      qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx;
    pathname = cutIdx >= 0 ? rawOverride.slice(0, cutIdx) || '/' : rawOverride;
    if (qIdx >= 0) {
      const endSearch = hIdx > qIdx ? hIdx : rawOverride.length;
      search = rawOverride.slice(qIdx, endSearch);
    }
  }

  const route = scrubPiiText(pathname || '/', 120);
  const fullUrl = buildSanitizedFullUrl(env.origin, pathname);
  const pageTitle = scrubPiiText((env.title || '').trim(), 120);
  const referrerDomain = extractReferrerDomain(env.referrer);

  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const utmSource = params.get('utm_source')
    ? scrubPiiText(params.get('utm_source')!.trim(), 64)
    : undefined;
  const utmMedium = params.get('utm_medium')
    ? scrubPiiText(params.get('utm_medium')!.trim(), 64)
    : undefined;
  const utmCampaign = params.get('utm_campaign')
    ? scrubPiiText(params.get('utm_campaign')!.trim(), 64)
    : undefined;

  const { contentCategory, contentId } = inferContentCategory(pathname, search, options?.site);

  return {
    route,
    fullUrl,
    pageTitle,
    referrerDomain,
    ...(utmSource ? { utmSource } : {}),
    ...(utmMedium ? { utmMedium } : {}),
    ...(utmCampaign ? { utmCampaign } : {}),
    contentCategory,
    ...(contentId ? { contentId } : {}),
  };
}
