import {
  MatrixCrashReporter,
  setActiveCrashReporter,
  type CrashReportOptions,
  type CrashReportResult,
} from './crash';
import {
  collectClientContext,
  extractPageMetadata,
  primeHighEntropyDeviceHints,
} from './device';
import { buildLiveDiagnostics, type DiagnosticLang } from './diagnostics';
import { assignExperimentVariant } from './experiments';
import { assertComplianceFirewall, resolveIngestEndpoint, sanitizeProps, scrubPiiText } from './privacy';
import type {
  CabinMode,
  CrashBreadcrumb,
  CrashKind,
  FinMatrixCabinId,
  MatrixTelemetryConfig,
  TelemetryClientContext,
  TelemetryEventEnvelope,
  TelemetryEventName,
  TelemetryLayer,
  TelemetryLiveSnapshot,
  UnitEconomicsInput,
} from './types';

const DEFAULT_EDGE_BASE = 'https://telemetry.shinemight.com';
const VISITOR_KEY = 'sm_matrix_visitor_v1';
const MAX_LOCAL_HISTORY = 80;
const MAX_QUEUE_LEN = 300;
const SESSION_TTL_MS = 30 * 60 * 1000;

function genId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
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

function describeElement(el: Element | null): string {
  if (!el) return 'unknown';
  const tag = el.tagName.toLowerCase();
  const explicit = el.getAttribute('data-telemetry-id') || el.getAttribute('data-telemetry-cta');
  if (explicit) return scrubPiiText(`${tag}[${explicit}]`, 64);
  const id = el.id ? `#${el.id}` : '';
  const aria = el.getAttribute('aria-label');
  if (aria) return scrubPiiText(`${tag}${id}(${aria})`, 64);
  const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  return scrubPiiText(`${tag}${id}${text ? `:${text}` : ''}`, 64);
}

export class MatrixTelemetryEngine {
  private readonly site: string;
  private readonly bu: string;
  private readonly cabinMode: CabinMode;
  private readonly cabinId?: FinMatrixCabinId;
  private readonly endpoint: string;
  private readonly flushIntervalMs: number;
  private readonly batchSize: number;
  private readonly enableNetwork: boolean;
  private readonly queueKey: string;
  private readonly crashReporter: MatrixCrashReporter | null;

  private matrixVisitorId?: string;
  private sessionId: string;
  private lastActiveTs: number = Date.now();
  private started = false;
  private flushing = false;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private cleanups: Array<() => void> = [];
  private listeners = new Set<() => void>();

  private queue: TelemetryEventEnvelope[] = [];
  private recentEvents: TelemetryEventEnvelope[] = [];
  private deliveredEvents = 0;
  private failedFlushes = 0;
  private totalEvents = 0;
  private activeExperiments: Record<string, string> = {};
  private exposedExperiments = new Set<string>();
  private scrollMilestones = new Set<number>();
  private currentPageRoute: string | null = null;
  private pageVisibleStartTs: number | null = null;
  private accumulatedVisibleMs = 0;
  private routeMaxScrollDepth = 0;
  private pageLeaveEmittedForHide = false;
  private ttfbCaptured = false;

  private metrics: TelemetryLiveSnapshot['metrics'] = {
    pageViews: 0,
    maxScrollDepth: 0,
    rageClicks: 0,
    deadClicks: 0,
    formHesitations: 0,
    ctaHesitations: 0,
    lcpMs: null,
    inpMs: null,
    cls: null,
    ttfbMs: null,
    longTasks: 0,
    fpsDrops: 0,
    jsErrors: 0,
    aiCalls: 0,
    totalTokens: 0,
    totalCostUsd: 0,
    totalRevenueUsd: 0,
    netMarginUsd: 0,
  };

  constructor(config: MatrixTelemetryConfig) {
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
    this.endpoint = resolveIngestEndpoint(
      config.endpoint ?? DEFAULT_EDGE_BASE,
      cabinMode,
      config.cabinId,
    );
    this.flushIntervalMs = config.flushIntervalMs ?? 4000;
    this.batchSize = config.batchSize ?? 15;
    this.enableNetwork =
      config.enableNetwork !== undefined ? config.enableNetwork : !isLocalSyntheticHost();
    this.queueKey =
      cabinMode === 'ISOLATED_CABIN'
        ? `sm_cabin_queue_${config.cabinId}_v1`
        : `sm_matrix_queue_${config.site}_v1`;

    this.sessionId = genId(cabinMode === 'ISOLATED_CABIN' ? `cab_${config.cabinId}` : 'ses');
    if (cabinMode === 'SHARED_MATRIX') {
      this.matrixVisitorId = this.loadOrCreateVisitorId();
    }

    this.crashReporter =
      config.enableCrashReporting === false
        ? null
        : new MatrixCrashReporter({
            site: config.site,
            bu: config.bu,
            cabinMode,
            cabinId: config.cabinId,
            endpoint: config.endpoint ?? DEFAULT_EDGE_BASE,
            release: config.release,
            platform: config.platform,
            appKey: config.appKey,
            sessionId: this.sessionId,
            enableNetwork: this.enableNetwork,
          });
  }

  private loadOrCreateVisitorId(): string {
    if (typeof window === 'undefined') return genId('vis');
    try {
      const existing = window.localStorage.getItem(VISITOR_KEY);
      if (existing) return existing;
      const fresh = genId('vis');
      window.localStorage.setItem(VISITOR_KEY, fresh);
      return fresh;
    } catch {
      return genId('vis');
    }
  }

  private refreshSessionIfExpired(): void {
    const now = Date.now();
    if (now - this.lastActiveTs > SESSION_TTL_MS) {
      this.sessionId = genId(this.cabinMode === 'ISOLATED_CABIN' ? `cab_${this.cabinId}` : 'ses');
      this.scrollMilestones.clear();
    }
    this.lastActiveTs = now;
  }

  private currentRoute(): string {
    if (typeof window === 'undefined') return '/';
    return scrubPiiText(window.location.pathname || '/', 120);
  }

  private currentViewport(): string {
    if (typeof window === 'undefined') return '0x0';
    return `${window.innerWidth}x${window.innerHeight}`;
  }

  public start(): () => void {
    if (this.crashReporter) {
      setActiveCrashReporter(this.crashReporter);
    }
    if (this.started || typeof window === 'undefined') {
      return () => {};
    }
    this.started = true;
    this.ttfbCaptured = false;
    if (this.cabinMode === 'SHARED_MATRIX') {
      void primeHighEntropyDeviceHints();
    }
    this.restoreQueue();
    this.crashReporter?.start();
    this.trackPageView();
    this.attachMicroInteractionWatchers();
    this.attachPerformanceWatchers();
    this.attachErrorWatchers();
    this.attachLifecycleWatchers();

    this.flushTimer = setInterval(() => {
      if (this.queue.length > 0) void this.flush();
    }, this.flushIntervalMs);

    return () => this.stop();
  }

  public stop(): void {
    this.crashReporter?.stop();
    if (!this.started) return;
    this.started = false;
    this.currentPageRoute = null;
    this.pageVisibleStartTs = null;
    this.accumulatedVisibleMs = 0;
    this.routeMaxScrollDepth = 0;
    this.pageLeaveEmittedForHide = false;
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    for (const fn of this.cleanups) {
      try {
        fn();
      } catch {
        // ignore cleanup error
      }
    }
    this.cleanups = [];
  }

  public reportCrash(
    kind: CrashKind,
    errorOrMessage: Error | string | unknown,
    options?: CrashReportOptions,
  ): CrashReportResult | null {
    if (!this.crashReporter) return null;
    return this.crashReporter.reportCrash(kind, errorOrMessage, options);
  }

  public addBreadcrumb(
    crumb: Omit<CrashBreadcrumb, 'ts'> & { ts?: number },
  ): CrashBreadcrumb | null {
    if (!this.crashReporter) return null;
    return this.crashReporter.addBreadcrumb(crumb);
  }

  public getBreadcrumbs(): CrashBreadcrumb[] {
    return this.crashReporter ? this.crashReporter.getBreadcrumbs() : [];
  }

  public async flushCrashes(): Promise<boolean> {
    return this.crashReporter ? this.crashReporter.flushOfflineQueue() : false;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // never let a UI subscriber break telemetry
      }
    }
  }

  public getClientContext(): TelemetryClientContext | null {
    if (this.cabinMode === 'ISOLATED_CABIN') return null;
    return collectClientContext();
  }

  public track(
    layer: TelemetryLayer,
    name: TelemetryEventName,
    props: Record<string, unknown> = {},
    routeOverride?: string,
  ): TelemetryEventEnvelope {
    this.refreshSessionIfExpired();
    const isIsolated = this.cabinMode === 'ISOLATED_CABIN';
    const envelope: TelemetryEventEnvelope = {
      id: genId('evt'),
      ts: Date.now(),
      site: this.site,
      bu: this.bu,
      cabinMode: this.cabinMode,
      ...(this.cabinId ? { cabinId: this.cabinId } : {}),
      layer,
      name,
      route: routeOverride ? scrubPiiText(routeOverride, 120) : this.currentRoute(),
      ...(this.cabinMode === 'SHARED_MATRIX' && this.matrixVisitorId
        ? { matrixVisitorId: this.matrixVisitorId }
        : {}),
      sessionId: this.sessionId,
      viewport: this.currentViewport(),
      props: sanitizeProps(props, isIsolated),
    };

    this.totalEvents += 1;
    this.recentEvents.unshift(envelope);
    if (this.recentEvents.length > MAX_LOCAL_HISTORY) {
      this.recentEvents.length = MAX_LOCAL_HISTORY;
    }

    this.queue.push(envelope);
    if (this.queue.length > MAX_QUEUE_LEN) {
      this.queue.splice(0, this.queue.length - MAX_QUEUE_LEN);
    }
    this.persistQueue();
    this.notify();

    if (this.queue.length >= this.batchSize) {
      this.scheduleIdleFlush();
    }
    return envelope;
  }

  private pauseVisibleDwellClock(): void {
    if (this.pageVisibleStartTs !== null) {
      const delta = Date.now() - this.pageVisibleStartTs;
      if (delta > 0) {
        this.accumulatedVisibleMs += delta;
      }
      this.pageVisibleStartTs = null;
    }
  }

  private resumeVisibleDwellClock(): void {
    if (this.currentPageRoute === null) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.pageVisibleStartTs === null) {
      this.pageVisibleStartTs = Date.now();
    }
    this.pageLeaveEmittedForHide = false;
  }

  private emitPageLeave(reason: 'route_change' | 'visibility_hidden' | 'pagehide'): void {
    if (this.currentPageRoute === null) return;
    this.pauseVisibleDwellClock();
    if (reason === 'pagehide' && this.pageLeaveEmittedForHide && this.accumulatedVisibleMs === 0) {
      return;
    }
    const dwellMs = Math.max(0, Math.min(Math.round(this.accumulatedVisibleMs), 86_400_000));
    const leavingRoute = this.currentPageRoute;
    this.accumulatedVisibleMs = 0;
    if (reason === 'visibility_hidden' || reason === 'pagehide') {
      this.pageLeaveEmittedForHide = true;
    }
    this.track(
      'L5_MATRIX_FLOW',
      'page.leave',
      {
        route: leavingRoute,
        dwellMs,
        maxScrollDepth: this.routeMaxScrollDepth,
        reason,
      },
      leavingRoute,
    );
  }

  public trackPageView(routeOverride?: string): void {
    if (this.currentPageRoute !== null) {
      this.emitPageLeave('route_change');
    }

    const isIsolated = this.cabinMode === 'ISOLATED_CABIN';
    const pageMeta = extractPageMetadata({ routeOverride, site: this.site });
    const route = pageMeta.route;

    this.currentPageRoute = route;
    this.accumulatedVisibleMs = 0;
    this.routeMaxScrollDepth = 0;
    this.pageLeaveEmittedForHide = false;
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      this.pageVisibleStartTs = Date.now();
    } else {
      this.pageVisibleStartTs = null;
    }

    this.metrics.pageViews += 1;
    this.scrollMilestones.clear();
    this.crashReporter?.addBreadcrumb({
      type: 'navigation',
      category: 'page.view',
      message: `Navigated to ${route}`,
      route,
    });

    if (isIsolated) {
      this.track(
        'L5_MATRIX_FLOW',
        'page.view',
        {
          route,
          contentCategory: pageMeta.contentCategory,
        },
        route,
      );
      return;
    }

    this.track(
      'L5_MATRIX_FLOW',
      'page.view',
      {
        route,
        fullUrl: pageMeta.fullUrl,
        pageTitle: pageMeta.pageTitle,
        contentCategory: pageMeta.contentCategory,
        ...(pageMeta.contentId ? { contentId: pageMeta.contentId } : {}),
        referrer: typeof document !== 'undefined' ? scrubPiiText(document.referrer || '', 120) : '',
        referrerDomain: pageMeta.referrerDomain,
        ...(pageMeta.utmSource ? { utmSource: pageMeta.utmSource } : {}),
        ...(pageMeta.utmMedium ? { utmMedium: pageMeta.utmMedium } : {}),
        ...(pageMeta.utmCampaign ? { utmCampaign: pageMeta.utmCampaign } : {}),
      },
      route,
    );
  }

  public trackConversion(
    conversionName: string,
    valueUsd?: number,
    meta?: Record<string, unknown>,
  ): TelemetryEventEnvelope {
    const safeValue =
      typeof valueUsd === 'number' && Number.isFinite(valueUsd) && valueUsd >= 0
        ? Math.round(valueUsd * 100000) / 100000
        : 0;
    if (safeValue > 0) {
      this.metrics.totalRevenueUsd =
        Math.round((this.metrics.totalRevenueUsd + safeValue) * 100000) / 100000;
      this.metrics.netMarginUsd =
        Math.round((this.metrics.totalRevenueUsd - this.metrics.totalCostUsd) * 100000) / 100000;
    }
    return this.track('L4_UNIT_ECON', 'econ.conversion', {
      conversionName: scrubPiiText(conversionName || 'unknown', 80),
      valueUsd: safeValue,
      ...(meta ?? {}),
    });
  }

  /** L3: Zero-latency deterministic A/B experiment assignment */
  public getExperimentVariant<T extends string>(
    experimentKey: string,
    variants: readonly T[],
  ): T {
    const subject = this.matrixVisitorId ?? this.sessionId;
    const chosen = assignExperimentVariant(subject, experimentKey, variants);
    this.activeExperiments[experimentKey] = chosen;
    const dedupeKey = `${experimentKey}:${chosen}`;
    if (!this.exposedExperiments.has(dedupeKey)) {
      this.exposedExperiments.add(dedupeKey);
      this.track('L3_EXPERIMENT', 'experiment.exposure', {
        experimentKey,
        variant: chosen,
      });
    }
    return chosen;
  }

  /** L4: Per-call AI Token & Unit Economics attribution */
  public trackUnitEconomics(input: UnitEconomicsInput): TelemetryEventEnvelope {
    const tokens = (input.inputTokens ?? 0) + (input.outputTokens ?? 0);
    const revenue = input.revenueUsd ?? 0;
    const netMargin = Math.round((revenue - input.costUsd) * 100000) / 100000;

    this.metrics.aiCalls += 1;
    this.metrics.totalTokens += tokens;
    this.metrics.totalCostUsd = Math.round((this.metrics.totalCostUsd + input.costUsd) * 100000) / 100000;
    this.metrics.totalRevenueUsd =
      Math.round((this.metrics.totalRevenueUsd + revenue) * 100000) / 100000;
    this.metrics.netMarginUsd =
      Math.round((this.metrics.totalRevenueUsd - this.metrics.totalCostUsd) * 100000) / 100000;

    return this.track('L4_UNIT_ECON', 'econ.skill_call', {
      skillId: input.skillId,
      model: input.model ?? 'unknown',
      inputTokens: input.inputTokens ?? 0,
      outputTokens: input.outputTokens ?? 0,
      totalTokens: tokens,
      latencyMs: Math.round(input.latencyMs),
      costUsd: input.costUsd,
      revenueUsd: revenue,
      netMarginUsd: netMargin,
      status: input.status ?? 'ok',
      ...(input.meta ?? {}),
    });
  }

  public getLiveSnapshot(lang: DiagnosticLang = 'zh'): TelemetryLiveSnapshot {
    const { healthScore, findings } = buildLiveDiagnostics(this.metrics, lang);
    return {
      site: this.site,
      bu: this.bu,
      cabinMode: this.cabinMode,
      cabinId: this.cabinId,
      endpoint: this.endpoint,
      healthScore,
      totalEvents: this.totalEvents,
      queuedEvents: this.queue.length,
      deliveredEvents: this.deliveredEvents,
      failedFlushes: this.failedFlushes,
      metrics: { ...this.metrics },
      activeExperiments: { ...this.activeExperiments },
      recentEvents: [...this.recentEvents],
      findings,
    };
  }

  private scheduleIdleFlush(): void {
    if (typeof window === 'undefined') return;
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => void })
      .requestIdleCallback;
    if (typeof ric === 'function') {
      ric(() => void this.flush());
    } else {
      setTimeout(() => void this.flush(), 50);
    }
  }

  private buildFlushPayload(batch: TelemetryEventEnvelope[]): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      site: this.site,
      bu: this.bu,
      cabinMode: this.cabinMode,
      ...(this.cabinId ? { cabinId: this.cabinId } : {}),
      events: batch,
    };
    if (this.cabinMode === 'SHARED_MATRIX') {
      payload.context = collectClientContext();
    }
    return payload;
  }

  public async flush(): Promise<boolean> {
    if (!this.enableNetwork || this.flushing || this.queue.length === 0) return false;
    if (typeof fetch !== 'function') return false;

    this.flushing = true;
    const batch = this.queue.splice(0, this.batchSize);
    this.persistQueue();

    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(this.buildFlushPayload(batch)),
        keepalive: true,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.deliveredEvents += batch.length;
      this.notify();
      return true;
    } catch {
      this.failedFlushes += 1;
      // Re-queue up to cap for retry on next flush
      this.queue = [...batch, ...this.queue].slice(0, MAX_QUEUE_LEN);
      this.persistQueue();
      this.notify();
      return false;
    } finally {
      this.flushing = false;
    }
  }

  public flushBeacon(): void {
    if (!this.enableNetwork || this.queue.length === 0) return;
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
    const batch = this.queue.splice(0, this.batchSize);
    const payload = JSON.stringify(this.buildFlushPayload(batch));
    const ok = navigator.sendBeacon(
      this.endpoint,
      new Blob([payload], { type: 'application/json' }),
    );
    if (ok) {
      this.deliveredEvents += batch.length;
    } else {
      this.queue = [...batch, ...this.queue].slice(0, MAX_QUEUE_LEN);
    }
    this.persistQueue();
  }

  private persistQueue(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(this.queueKey, JSON.stringify(this.queue.slice(-100)));
    } catch {
      // ignore quota errors
    }
  }

  private restoreQueue(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(this.queueKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.queue = parsed.slice(-MAX_QUEUE_LEN);
      }
    } catch {
      // ignore corrupted storage
    }
  }

  /** L1: Rage clicks, dead clicks, scroll depth, form & CTA hesitation */
  private attachMicroInteractionWatchers(): void {
    const clickWindow: Array<{ x: number; y: number; ts: number }> = [];

    const onClick = (ev: MouseEvent) => {
      const now = Date.now();
      const target = ev.target instanceof Element ? ev.target : null;
      if (target?.closest('[data-matrix-telemetry-ui="true"]')) return;
      if (target) {
        this.crashReporter?.addBreadcrumb({
          type: 'click',
          category: 'ui.click',
          message: describeElement(target),
        });
      }

      // 1. Rage Click detection (>= 3 clicks within 1s & 40px radius)
      clickWindow.push({ x: ev.clientX, y: ev.clientY, ts: now });
      while (clickWindow.length > 0 && now - clickWindow[0].ts > 1000) {
        clickWindow.shift();
      }
      if (clickWindow.length >= 3) {
        const first = clickWindow[0];
        const clustered = clickWindow.every(
          (pt) => Math.hypot(pt.x - first.x, pt.y - first.y) <= 42,
        );
        if (clustered) {
          clickWindow.length = 0;
          this.metrics.rageClicks += 1;
          this.track('L1_MICRO', 'micro.rage_click', {
            target: describeElement(target),
            x: Math.round(ev.clientX),
            y: Math.round(ev.clientY),
          });
          return;
        }
      }

      // 2. Dead Click detection on non-interactive styled elements
      if (target) {
        const interactive = target.closest(
          'a,button,input,select,textarea,label,[role="button"],[tabindex]',
        );
        if (!interactive) {
          const cursor = window.getComputedStyle(target).cursor;
          if (cursor === 'pointer') {
            this.metrics.deadClicks += 1;
            this.track('L1_MICRO', 'micro.dead_click', {
              target: describeElement(target),
            });
          }
        }
      }
    };

    // 3. Scroll Depth milestones + burst 120Hz FPS sampling (zero idle CPU cost)
    let scrollTicking = false;
    let fpsSampling = false;
    const sampleScrollFps = () => {
      if (fpsSampling) return;
      fpsSampling = true;
      let frames = 0;
      let dropped = 0;
      let last = performance.now();
      const start = last;

      const step = (now: number) => {
        const dt = now - last;
        last = now;
        frames += 1;
        if (dt > 24) dropped += 1; // >24ms misses 60/120Hz budget noticeably
        if (now - start < 700) {
          requestAnimationFrame(step);
        } else {
          fpsSampling = false;
          if (dropped >= 4 && frames > 0) {
            this.metrics.fpsDrops += 1;
            this.track('L2_UX_PERF', 'perf.fps_jank', {
              droppedFrames: dropped,
              totalFrames: frames,
              dropRatioPct: Math.round((dropped / frames) * 100),
            });
          }
        }
      };
      requestAnimationFrame(step);
    };

    const onScroll = () => {
      sampleScrollFps();
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        scrollTicking = false;
        const doc = document.documentElement;
        const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
        const pct = Math.min(100, Math.round((window.scrollY / maxScroll) * 100));
        if (pct > this.routeMaxScrollDepth) {
          this.routeMaxScrollDepth = pct;
        }
        if (pct > this.metrics.maxScrollDepth) {
          this.metrics.maxScrollDepth = pct;
        }
        for (const m of [25, 50, 75, 100]) {
          if (pct >= m && !this.scrollMilestones.has(m)) {
            this.scrollMilestones.add(m);
            this.track('L1_MICRO', 'scroll.depth', { depthPct: m });
          }
        }
      });
    };

    // 4. Form Hesitation (long focus or heavy backspace editing without submit)
    const fieldState = new WeakMap<Element, { focusTs: number; backspaces: number; edits: number }>();
    const onFocusIn = (ev: FocusEvent) => {
      const el = ev.target instanceof Element ? ev.target : null;
      if (!el || !el.matches('input,textarea,select')) return;
      if (el.closest('[data-matrix-telemetry-ui="true"]')) return;
      fieldState.set(el, { focusTs: Date.now(), backspaces: 0, edits: 0 });
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      const el = ev.target instanceof Element ? ev.target : null;
      if (!el) return;
      const st = fieldState.get(el);
      if (!st) return;
      st.edits += 1;
      if (ev.key === 'Backspace' || ev.key === 'Delete') st.backspaces += 1;
    };
    const onFocusOut = (ev: FocusEvent) => {
      const el = ev.target instanceof Element ? ev.target : null;
      if (!el) return;
      const st = fieldState.get(el);
      if (!st) return;
      const dwellMs = Date.now() - st.focusTs;
      const highBackspace = st.backspaces >= 4 && st.edits > 0 && st.backspaces / st.edits >= 0.35;
      if (highBackspace || (dwellMs >= 4500 && st.edits === 0)) {
        this.metrics.formHesitations += 1;
        this.track('L1_MICRO', 'micro.form_hesitation', {
          field: describeElement(el),
          dwellMs,
          backspaces: st.backspaces,
        });
      }
      fieldState.delete(el);
    };

    // 5. CTA Hover-Without-Click Hesitation (> 1200ms hover then mouseleave)
    let hoverTimer: ReturnType<typeof setTimeout> | null = null;
    let hoveredTarget: Element | null = null;
    const onPointerOver = (ev: PointerEvent) => {
      if (ev.pointerType !== 'mouse') return;
      const el = ev.target instanceof Element ? ev.target.closest('button,a,[data-telemetry-cta]') : null;
      if (!el || el.closest('[data-matrix-telemetry-ui="true"]')) return;
      if (el === hoveredTarget) return;
      hoveredTarget = el;
      if (hoverTimer) clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        this.metrics.ctaHesitations += 1;
        this.track('L1_MICRO', 'micro.cta_hover_hesitation', {
          target: describeElement(el),
          hoverMs: 1200,
        });
      }, 1200);
    };
    const onPointerOut = () => {
      hoveredTarget = null;
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    };

    document.addEventListener('click', onClick, { passive: true, capture: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('focusin', onFocusIn, { passive: true });
    document.addEventListener('keydown', onKeyDown, { passive: true });
    document.addEventListener('focusout', onFocusOut, { passive: true });
    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('pointerdown', onPointerOut, { passive: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true });

    this.cleanups.push(() => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerdown', onPointerOut);
      document.removeEventListener('pointerout', onPointerOut);
      if (hoverTimer) clearTimeout(hoverTimer);
    });
  }

  private captureTtfb(): boolean {
    if (this.ttfbCaptured) return true;
    if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
      return false;
    }
    try {
      const navEntries = performance.getEntriesByType('navigation');
      const nav = navEntries?.[0] as
        | (PerformanceNavigationTiming & { activationStart?: number })
        | undefined;
      if (!nav || typeof nav.responseStart !== 'number' || nav.responseStart <= 0) {
        return false;
      }
      const activationStart =
        typeof nav.activationStart === 'number' && Number.isFinite(nav.activationStart)
          ? nav.activationStart
          : 0;
      const ms = Math.round(nav.responseStart - activationStart);
      if (Number.isFinite(ms) && ms > 0 && ms < 120000) {
        this.ttfbCaptured = true;
        this.metrics.ttfbMs = ms;
        this.track('L2_UX_PERF', 'perf.ttfb', { ms });
        return true;
      }
    } catch {
      // ignore unsupported navigation timing API
    }
    return false;
  }

  /** L2: Core Web Vitals (LCP, CLS, INP, TTFB) + Main-thread Long Tasks */
  private attachPerformanceWatchers(): void {
    if (!this.captureTtfb()) {
      const onLoad = () => {
        this.captureTtfb();
      };
      window.addEventListener('load', onLoad, { once: true });
      this.cleanups.push(() => window.removeEventListener('load', onLoad));
    }

    if (typeof PerformanceObserver === 'undefined') return;

    const observeSafe = (type: string, cb: (entries: PerformanceEntry[]) => void) => {
      try {
        const obs = new PerformanceObserver((list) => cb(list.getEntries()));
        obs.observe({ type, buffered: true } as PerformanceObserverInit);
        this.cleanups.push(() => obs.disconnect());
      } catch {
        // unsupported entry type in this browser
      }
    };

    // Web Vitals Spec Guard: discard LCP recorded after the page was hidden
    // (background tabs / sleep resume otherwise emit 30s-105s false spikes),
    // and finalize LCP once on first user input, visibility hide, or pagehide.
    let firstHiddenTime =
      typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 0 : Infinity;
    let pendingLcpMs: number | null = null;
    let lcpFinalized = false;

    const finalizeLcp = () => {
      if (lcpFinalized || pendingLcpMs === null) return;
      lcpFinalized = true;
      this.metrics.lcpMs = pendingLcpMs;
      this.track('L2_UX_PERF', 'perf.lcp', { ms: pendingLcpMs });
    };

    const onHiddenForVitals = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        const nowPerf = typeof performance !== 'undefined' ? performance.now() : 0;
        if (firstHiddenTime === Infinity) {
          firstHiddenTime = nowPerf;
        }
        finalizeLcp();
      }
    };
    const onFirstInputForLcp = () => {
      finalizeLcp();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onHiddenForVitals, { passive: true });
    }
    window.addEventListener('pointerdown', onFirstInputForLcp, { once: true, passive: true, capture: true });
    window.addEventListener('keydown', onFirstInputForLcp, { once: true, passive: true, capture: true });
    window.addEventListener('pagehide', finalizeLcp, { once: true, passive: true });
    const lcpFallbackTimer = setTimeout(finalizeLcp, 6000);
    this.cleanups.push(() => {
      clearTimeout(lcpFallbackTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onHiddenForVitals);
      }
      window.removeEventListener('pointerdown', onFirstInputForLcp, true);
      window.removeEventListener('keydown', onFirstInputForLcp, true);
      window.removeEventListener('pagehide', finalizeLcp);
    });

    observeSafe('largest-contentful-paint', (entries) => {
      if (lcpFinalized) return;
      const last = entries[entries.length - 1];
      if (!last) return;
      if (last.startTime >= firstHiddenTime) return;
      const ms = Math.round(last.startTime);
      if (!Number.isFinite(ms) || ms <= 0 || ms > 30000) return;
      pendingLcpMs = ms;
      this.metrics.lcpMs = ms;
    });

    let clsTotal = 0;
    observeSafe('layout-shift', (entries) => {
      for (const e of entries as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
        if (!e.hadRecentInput && typeof e.value === 'number') {
          clsTotal += e.value;
        }
      }
      const rounded = Math.round(clsTotal * 1000) / 1000;
      if (rounded > 0) {
        this.metrics.cls = rounded;
        this.track('L2_UX_PERF', 'perf.cls', { cls: rounded });
      }
    });

    // Web Vitals Spec INP: only count real user interactions (interactionId > 0)
    // while the tab is visible, ignoring passive hover/mousemove and tab-sleep freezes.
    const interactionMax = new Map<number, number>();
    observeSafe('event', (entries) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      for (const raw of entries) {
        const e = raw as PerformanceEntry & { interactionId?: number };
        const interactionId = typeof e.interactionId === 'number' ? e.interactionId : 0;
        if (interactionId <= 0) continue;
        if (e.duration < 40 || e.duration > 10000) continue;
        const ms = Math.round(e.duration);
        const prev = interactionMax.get(interactionId) ?? 0;
        if (ms <= prev) continue;
        interactionMax.set(interactionId, ms);
        if (interactionMax.size > 200) {
          const firstKey = interactionMax.keys().next().value;
          if (firstKey !== undefined) interactionMax.delete(firstKey);
        }
        if (this.metrics.inpMs === null || ms > this.metrics.inpMs) {
          this.metrics.inpMs = ms;
          this.track('L2_UX_PERF', 'perf.inp', { ms, eventType: e.name });
        }
      }
    });

    observeSafe('longtask', (entries) => {
      for (const e of entries) {
        if (e.duration >= 60) {
          this.metrics.longTasks += 1;
          this.track('L2_UX_PERF', 'perf.long_task', { durationMs: Math.round(e.duration) });
        }
      }
    });
  }

  private attachErrorWatchers(): void {
    const onError = (ev: ErrorEvent) => {
      this.metrics.jsErrors += 1;
      this.track('L2_UX_PERF', 'error.js', {
        message: scrubPiiText(ev.message || 'Unknown error', 180),
        line: ev.lineno || 0,
      });
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      this.metrics.jsErrors += 1;
      const reason =
        ev.reason instanceof Error ? ev.reason.message : String(ev.reason ?? 'Unhandled rejection');
      this.track('L2_UX_PERF', 'error.promise', {
        message: scrubPiiText(reason, 180),
      });
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    this.cleanups.push(() => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    });
  }

  private attachLifecycleWatchers(): void {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        this.emitPageLeave('visibility_hidden');
        this.flushBeacon();
      } else if (document.visibilityState === 'visible') {
        this.resumeVisibleDwellClock();
      }
    };
    const onPageHide = () => {
      this.emitPageLeave('pagehide');
      this.flushBeacon();
    };

    let lastTrackedPath = this.currentRoute();
    const onRouteChange = () => {
      const next = this.currentRoute();
      if (next !== lastTrackedPath) {
        lastTrackedPath = next;
        this.trackPageView(next);
      }
    };

    const origPushState = window.history.pushState.bind(window.history);
    const origReplaceState = window.history.replaceState.bind(window.history);

    window.history.pushState = (...args: Parameters<History['pushState']>) => {
      origPushState(...args);
      onRouteChange();
    };
    window.history.replaceState = (...args: Parameters<History['replaceState']>) => {
      origReplaceState(...args);
      onRouteChange();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('popstate', onRouteChange);
    this.cleanups.push(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('popstate', onRouteChange);
      window.history.pushState = origPushState;
      window.history.replaceState = origReplaceState;
    });
  }
}

let activeEngine: MatrixTelemetryEngine | null = null;

export function initMatrixTelemetry(config: MatrixTelemetryConfig): MatrixTelemetryEngine {
  if (activeEngine) {
    activeEngine.stop();
  }
  activeEngine = new MatrixTelemetryEngine(config);
  activeEngine.start();
  return activeEngine;
}

export function getMatrixTelemetry(): MatrixTelemetryEngine | null {
  return activeEngine;
}
