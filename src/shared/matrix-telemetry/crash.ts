import {
  assertComplianceFirewall,
  resolveCrashEndpoint,
  sanitizeProps,
  scrubCrashText,
} from './privacy';
import type {
  CabinMode,
  CrashBreadcrumb,
  CrashKind,
  CrashPlatform,
  CrashReportPayload,
  CrashSeverity,
  FinMatrixCabinId,
  TelemetryPropValue,
} from './types';

const DEFAULT_EDGE_BASE = 'https://telemetry.shinemight.com';
const MAX_BREADCRUMBS = 30;
const MAX_OFFLINE_QUEUE = 20;
const DEDUPE_WINDOW_MS = 10_000;
const RATE_WINDOW_MS = 60_000;
const MAX_REPORTS_PER_MINUTE = 20;

const FATAL_KINDS: ReadonlySet<CrashKind> = new Set([
  'render',
  'blank_screen',
  'webview_terminated',
  'ios_signal',
  'ios_nsexception',
  'ios_metrickit_crash',
  'ios_oom_watchdog',
  'android_uncaught',
  'android_render_gone',
  'android_exit_info',
]);

export interface MatrixCrashReporterConfig {
  site: string;
  bu: string;
  cabinMode?: CabinMode;
  cabinId?: FinMatrixCabinId;
  endpoint?: string;
  release?: string;
  platform?: CrashPlatform;
  appKey?: string;
  sessionId?: string;
  enableNetwork?: boolean;
}

export interface CrashReportOptions {
  severity?: CrashSeverity;
  title?: string;
  stack?: string;
  componentStack?: string;
  route?: string;
  meta?: Record<string, unknown>;
  useBeacon?: boolean;
}

export interface CrashReportResult {
  sent: boolean;
  queued: boolean;
  deduped: boolean;
  throttled: boolean;
  payload: CrashReportPayload;
}

interface NativeBridgeWindow {
  webkit?: {
    messageHandlers?: {
      smCrashBridge?: {
        postMessage?: (msg: unknown) => void;
      };
    };
  };
  SmCrashAndroid?: {
    addBreadcrumb?: (json: string) => void;
  };
}

function isLocalSyntheticHost(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const h = (window.location.hostname || '').toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.endsWith('.local')
  );
}

function detectPlatform(): CrashPlatform {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  const standalone =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);
  if (standalone) return 'pwa';
  if (/iPhone|iPad|iPod/i.test(ua) && Boolean((window as unknown as NativeBridgeWindow).webkit?.messageHandlers?.smCrashBridge)) {
    return 'ios';
  }
  if (/Android/i.test(ua) && Boolean((window as unknown as NativeBridgeWindow).SmCrashAndroid)) {
    return 'android';
  }
  return 'web';
}

function detectOs(): string {
  if (typeof navigator === 'undefined') return '';
  const ua = navigator.userAgent || '';
  const ios = ua.match(/OS (\d+[_.\d]*)/i);
  if (/iPhone|iPad|iPod/i.test(ua) && ios) return `iOS ${ios[1].replace(/_/g, '.')}`;
  const android = ua.match(/Android\s+([0-9.]+)/i);
  if (android) return `Android ${android[1]}`;
  const mac = ua.match(/Mac OS X (\d+[_.\d]*)/i);
  if (mac) return `macOS ${mac[1].replace(/_/g, '.')}`;
  const win = ua.match(/Windows NT ([0-9.]+)/i);
  if (win) return `Windows ${win[1]}`;
  return scrubCrashText(navigator.platform || '', 48);
}

function detectDevice(): string {
  if (typeof navigator === 'undefined') return '';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) {
    const m = ua.match(/Android [^;]+;\s*([^;)]+)/i);
    return m ? scrubCrashText(m[1].trim(), 48) : 'Android';
  }
  if (/Macintosh/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Browser';
}

function sanitizeMeta(
  meta: Record<string, unknown> | undefined,
  isIsolatedCabin: boolean,
): Record<string, TelemetryPropValue> | undefined {
  if (!meta) return undefined;
  const raw = sanitizeProps(meta);
  const out: Record<string, TelemetryPropValue> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (/^(?:matrixvisitorid|visitorid|token|secret|password|cookie|authorization|sm_report_key)$/i.test(k)) {
      continue;
    }
    if (isIsolatedCabin && /^(?:userid|uid|account|wallet|email|phone)$/i.test(k)) {
      continue;
    }
    out[k] = typeof v === 'string' ? scrubCrashText(v, 512) : v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export class MatrixCrashReporter {
  private readonly site: string;
  private readonly bu: string;
  private readonly cabinMode: CabinMode;
  private readonly cabinId?: FinMatrixCabinId;
  private readonly crashEndpoint: string;
  private readonly release: string;
  private readonly platform: CrashPlatform;
  private readonly appKey?: string;
  private readonly sessionId: string;
  private readonly enableNetwork: boolean;
  private readonly queueKey: string;

  private started = false;
  private cleanups: Array<() => void> = [];
  private breadcrumbs: CrashBreadcrumb[] = [];
  private offlineQueue: CrashReportPayload[] = [];
  private recentDedupe = new Map<string, number>();
  private recentReportTimestamps: number[] = [];

  constructor(config: MatrixCrashReporterConfig) {
    const cabinMode: CabinMode = config.cabinMode ?? 'SHARED_MATRIX';
    assertComplianceFirewall({
      site: config.site,
      bu: config.bu,
      cabinMode,
      cabinId: config.cabinId,
    });

    this.site = config.site;
    this.bu = config.bu;
    this.cabinMode = cabinMode;
    this.cabinId = config.cabinId;
    this.crashEndpoint = resolveCrashEndpoint(
      config.endpoint ?? DEFAULT_EDGE_BASE,
      cabinMode,
      config.cabinId,
    );
    this.release = config.release ?? '';
    this.platform = config.platform ?? detectPlatform();
    this.appKey = config.appKey;
    this.sessionId =
      config.sessionId ??
      `crs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.enableNetwork =
      config.enableNetwork !== undefined ? config.enableNetwork : !isLocalSyntheticHost();
    this.queueKey =
      cabinMode === 'ISOLATED_CABIN'
        ? `sm_cabin_crash_queue_${config.cabinId}_v1`
        : `sm_crash_queue_${config.site}_v1`;
  }

  public getEndpoint(): string {
    return this.crashEndpoint;
  }

  public start(): () => void {
    if (this.started || typeof window === 'undefined') {
      return () => {};
    }
    this.started = true;
    this.restoreOfflineQueue();
    if (this.offlineQueue.length > 0) {
      void this.flushOfflineQueue();
    }

    // Capture-phase error listener catches BOTH JS runtime errors AND <img>/<video>/<audio>/<script> resource errors
    const onCaptureError = (ev: Event) => {
      const maybeErr = ev as ErrorEvent;
      const target = ev.target as HTMLElement | null;
      const isResourceTarget =
        target &&
        target !== (window as unknown) &&
        typeof target.tagName === 'string' &&
        /^(?:IMG|VIDEO|AUDIO|SCRIPT|LINK)$/i.test(target.tagName);

      if (isResourceTarget) {
        const tag = target.tagName.toLowerCase();
        const rawUrl =
          (target as HTMLImageElement).src ||
          (target as HTMLLinkElement).href ||
          target.getAttribute('src') ||
          target.getAttribute('href') ||
          '';
        const kind: CrashKind = tag === 'video' || tag === 'audio' ? 'media_error' : 'resource_error';
        const cleanUrl = scrubCrashText(rawUrl, 240);
        this.addBreadcrumb({
          type: 'network',
          category: kind,
          message: `${tag} load failed: ${cleanUrl}`,
          level: 'warn',
        });
        this.reportCrash(kind, `${tag} resource failed: ${cleanUrl || 'unknown'}`, {
          severity: 'warning',
          title: `${tag.toUpperCase()} Resource Load Error`,
          meta: { tag, resourceUrl: cleanUrl },
        });
        return;
      }

      const errObj = maybeErr.error instanceof Error ? maybeErr.error : null;
      const msg = maybeErr.message || errObj?.message || 'Uncaught script error';
      const stack =
        errObj?.stack ||
        (maybeErr.filename
          ? `at ${maybeErr.filename}:${maybeErr.lineno || 0}:${maybeErr.colno || 0}`
          : '');
      this.reportCrash('js_error', errObj || msg, {
        severity: 'error',
        title: errObj?.name || 'Error',
        stack,
        meta: {
          lineno: maybeErr.lineno || 0,
          colno: maybeErr.colno || 0,
        },
      });
    };

    const onRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason;
      const errObj = reason instanceof Error ? reason : null;
      const msg = errObj ? errObj.message : String(reason ?? 'Unhandled promise rejection');
      this.reportCrash('unhandled_rejection', errObj || msg, {
        severity: 'error',
        title: errObj?.name || 'UnhandledRejection',
        stack: errObj?.stack || '',
      });
    };

    const onOnline = () => {
      void this.flushOfflineQueue();
    };

    const onPageHide = () => {
      this.flushOfflineQueueBeacon();
    };

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this.flushOfflineQueueBeacon();
      }
    };

    window.addEventListener('error', onCaptureError, true);
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    this.cleanups.push(() => {
      window.removeEventListener('error', onCaptureError, true);
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    });

    return () => this.stop();
  }

  public stop(): void {
    if (!this.started) return;
    this.started = false;
    for (const fn of this.cleanups) {
      try {
        fn();
      } catch {
        // ignore cleanup error
      }
    }
    this.cleanups = [];
  }

  public addBreadcrumb(
    crumb: Omit<CrashBreadcrumb, 'ts'> & { ts?: number },
  ): CrashBreadcrumb {
    const isIsolated = this.cabinMode === 'ISOLATED_CABIN';
    const entry: CrashBreadcrumb = {
      ts: crumb.ts ?? Date.now(),
      type: crumb.type,
      ...(crumb.category ? { category: scrubCrashText(crumb.category, 48) } : {}),
      message: scrubCrashText(crumb.message, 320),
      ...(crumb.route
        ? { route: scrubCrashText(crumb.route, 120) }
        : typeof window !== 'undefined'
          ? { route: scrubCrashText(window.location.pathname || '/', 120) }
          : {}),
      level: crumb.level ?? 'info',
      ...(!isIsolated && crumb.data
        ? { data: sanitizeMeta(crumb.data as Record<string, unknown>, false) }
        : {}),
    };

    this.breadcrumbs.push(entry);
    if (this.breadcrumbs.length > MAX_BREADCRUMBS) {
      this.breadcrumbs.splice(0, this.breadcrumbs.length - MAX_BREADCRUMBS);
    }

    this.forwardBreadcrumbToNative(entry);
    return entry;
  }

  public getBreadcrumbs(): CrashBreadcrumb[] {
    return [...this.breadcrumbs];
  }

  public clearBreadcrumbs(): void {
    this.breadcrumbs = [];
  }

  public getOfflineQueueLength(): number {
    return this.offlineQueue.length;
  }

  private forwardBreadcrumbToNative(entry: CrashBreadcrumb): void {
    if (typeof window === 'undefined') return;
    const bridgeWin = window as unknown as NativeBridgeWindow;
    try {
      const iosHandler = bridgeWin.webkit?.messageHandlers?.smCrashBridge;
      if (iosHandler && typeof iosHandler.postMessage === 'function') {
        iosHandler.postMessage({ action: 'breadcrumb', breadcrumb: entry });
      }
    } catch {
      // ignore native bridge failures
    }
    try {
      const androidBridge = bridgeWin.SmCrashAndroid;
      if (androidBridge && typeof androidBridge.addBreadcrumb === 'function') {
        androidBridge.addBreadcrumb(JSON.stringify(entry));
      }
    } catch {
      // ignore native bridge failures
    }
  }

  private currentRoute(): string {
    if (typeof window === 'undefined') return '/';
    return scrubCrashText(window.location.pathname || '/', 120) || '/';
  }

  private currentViewport(): string {
    if (typeof window === 'undefined') return '0x0';
    return `${window.innerWidth}x${window.innerHeight}`;
  }

  private shouldDropByClientGuards(dedupeKey: string): { deduped: boolean; throttled: boolean } {
    const now = Date.now();
    // 10s dedupe window
    for (const [k, ts] of this.recentDedupe.entries()) {
      if (now - ts > DEDUPE_WINDOW_MS) this.recentDedupe.delete(k);
    }
    const prevTs = this.recentDedupe.get(dedupeKey);
    if (prevTs && now - prevTs <= DEDUPE_WINDOW_MS) {
      return { deduped: true, throttled: false };
    }

    // 20 reports/minute cap
    while (
      this.recentReportTimestamps.length > 0 &&
      now - this.recentReportTimestamps[0] > RATE_WINDOW_MS
    ) {
      this.recentReportTimestamps.shift();
    }
    if (this.recentReportTimestamps.length >= MAX_REPORTS_PER_MINUTE) {
      return { deduped: false, throttled: true };
    }

    this.recentDedupe.set(dedupeKey, now);
    this.recentReportTimestamps.push(now);
    return { deduped: false, throttled: false };
  }

  public reportCrash(
    kind: CrashKind,
    errorOrMessage: Error | string | unknown,
    options: CrashReportOptions = {},
  ): CrashReportResult {
    const isErr = errorOrMessage instanceof Error;
    const rawMsg = isErr
      ? errorOrMessage.message || errorOrMessage.name || kind
      : typeof errorOrMessage === 'string'
        ? errorOrMessage
        : String(errorOrMessage ?? kind);
    const rawStack = options.stack ?? (isErr ? errorOrMessage.stack || '' : '');
    const cleanMsg = scrubCrashText(rawMsg, 1024);
    const cleanStack = scrubCrashText(rawStack, 16384);
    const cleanCompStack = options.componentStack
      ? scrubCrashText(options.componentStack, 4096)
      : undefined;
    const severity: CrashSeverity =
      options.severity ?? (FATAL_KINDS.has(kind) ? 'fatal' : 'error');
    const title = scrubCrashText(
      options.title ?? (isErr ? errorOrMessage.name || kind : kind),
      160,
    );

    const payload: CrashReportPayload = {
      site: this.site,
      bu: this.bu,
      cabinMode: this.cabinMode,
      ...(this.cabinId ? { cabinId: this.cabinId } : {}),
      platform: this.platform,
      kind,
      severity,
      title,
      message: cleanMsg,
      ...(cleanStack ? { stack: cleanStack } : {}),
      ...(cleanCompStack ? { componentStack: cleanCompStack } : {}),
      route: scrubCrashText(options.route ?? this.currentRoute(), 160) || '/',
      ...(this.release ? { release: this.release } : {}),
      sessionId: this.sessionId,
      os: detectOs(),
      device: detectDevice(),
      viewport: this.currentViewport(),
      ts: Date.now(),
      breadcrumbs: this.getBreadcrumbs(),
      ...(options.meta
        ? { meta: sanitizeMeta(options.meta, this.cabinMode === 'ISOLATED_CABIN') }
        : {}),
    };

    const stackLines = cleanStack
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const firstStackLine =
      stackLines.find(
        (l) => !/^(?:(?:Type|Reference|Syntax|Range|URI|Eval)?Error|Unhandled|Exception):/i.test(l),
      ) ||
      stackLines[0] ||
      '';
    const dedupeKey = `${kind}|${cleanMsg.slice(0, 120)}|${firstStackLine.slice(0, 120)}`;
    const guard = this.shouldDropByClientGuards(dedupeKey);
    if (guard.deduped || guard.throttled) {
      return {
        sent: false,
        queued: false,
        deduped: guard.deduped,
        throttled: guard.throttled,
        payload,
      };
    }

    if (!this.enableNetwork) {
      return { sent: false, queued: false, deduped: false, throttled: false, payload };
    }

    const sentImmediately = this.dispatchImmediate(payload, Boolean(options.useBeacon));
    return {
      sent: sentImmediately,
      queued: !sentImmediately,
      deduped: false,
      throttled: false,
      payload,
    };
  }

  private enqueueOffline(payload: CrashReportPayload): void {
    this.offlineQueue.push(payload);
    if (this.offlineQueue.length > MAX_OFFLINE_QUEUE) {
      this.offlineQueue.splice(0, this.offlineQueue.length - MAX_OFFLINE_QUEUE);
    }
    this.persistOfflineQueue();
  }

  private persistOfflineQueue(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(this.queueKey, JSON.stringify(this.offlineQueue));
    } catch {
      // ignore storage quota errors
    }
  }

  private restoreOfflineQueue(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(this.queueKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.offlineQueue = parsed.slice(-MAX_OFFLINE_QUEUE);
      }
    } catch {
      // ignore corrupted queue
    }
  }

  private buildBody(crashes: CrashReportPayload[]): string {
    return JSON.stringify({
      site: this.site,
      bu: this.bu,
      ...(this.appKey ? { appKey: this.appKey } : {}),
      crashes,
    });
  }

  private dispatchImmediate(payload: CrashReportPayload, preferBeacon: boolean): boolean {
    const body = this.buildBody([payload]);
    const canBeacon =
      typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function';

    if (preferBeacon && canBeacon) {
      const ok = navigator.sendBeacon(
        this.crashEndpoint,
        new Blob([body], { type: 'application/json' }),
      );
      if (ok) return true;
    }

    if (typeof fetch === 'function') {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.appKey) {
        headers['x-crash-app-key'] = this.appKey;
      }
      fetch(this.crashEndpoint, {
        method: 'POST',
        headers,
        body,
        keepalive: true,
      })
        .then((res) => {
          if (!res.ok) this.enqueueOffline(payload);
        })
        .catch(() => {
          this.enqueueOffline(payload);
        });
      return true;
    }

    if (canBeacon) {
      const ok = navigator.sendBeacon(
        this.crashEndpoint,
        new Blob([body], { type: 'application/json' }),
      );
      if (ok) return true;
    }

    this.enqueueOffline(payload);
    return false;
  }

  public async flushOfflineQueue(): Promise<boolean> {
    if (!this.enableNetwork || this.offlineQueue.length === 0) return false;
    if (typeof fetch !== 'function') return false;
    const batch = this.offlineQueue.splice(0, 10);
    this.persistOfflineQueue();
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.appKey) headers['x-crash-app-key'] = this.appKey;
      const res = await fetch(this.crashEndpoint, {
        method: 'POST',
        headers,
        body: this.buildBody(batch),
        keepalive: true,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return true;
    } catch {
      this.offlineQueue = [...batch, ...this.offlineQueue].slice(-MAX_OFFLINE_QUEUE);
      this.persistOfflineQueue();
      return false;
    }
  }

  public flushOfflineQueueBeacon(): void {
    if (!this.enableNetwork || this.offlineQueue.length === 0) return;
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
    const batch = this.offlineQueue.splice(0, 10);
    const ok = navigator.sendBeacon(
      this.crashEndpoint,
      new Blob([this.buildBody(batch)], { type: 'application/json' }),
    );
    if (!ok) {
      this.offlineQueue = [...batch, ...this.offlineQueue].slice(-MAX_OFFLINE_QUEUE);
    }
    this.persistOfflineQueue();
  }
}

let activeCrashReporter: MatrixCrashReporter | null = null;

export function setActiveCrashReporter(reporter: MatrixCrashReporter | null): void {
  activeCrashReporter = reporter;
}

export function getActiveCrashReporter(): MatrixCrashReporter | null {
  return activeCrashReporter;
}

export function reportMatrixCrash(
  kind: CrashKind,
  errorOrMessage: Error | string | unknown,
  options?: CrashReportOptions,
): CrashReportResult | null {
  if (!activeCrashReporter) return null;
  return activeCrashReporter.reportCrash(kind, errorOrMessage, options);
}

export function addMatrixBreadcrumb(
  crumb: Omit<CrashBreadcrumb, 'ts'> & { ts?: number },
): CrashBreadcrumb | null {
  if (!activeCrashReporter) return null;
  return activeCrashReporter.addBreadcrumb(crumb);
}
