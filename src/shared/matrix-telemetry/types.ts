export type CabinMode = 'SHARED_MATRIX' | 'ISOLATED_CABIN';

export type FinMatrixCabinId = 'itisdeal' | 'usdfirm' | 'xpayes' | 'itiscoin';

export type TelemetryLayer =
  | 'L1_MICRO'
  | 'L2_UX_PERF'
  | 'L3_EXPERIMENT'
  | 'L4_UNIT_ECON'
  | 'L5_MATRIX_FLOW'
  | 'L6_DIAGNOSTIC';

export type TelemetryPlatform =
  | 'web'
  | 'h5'
  | 'ios_app'
  | 'android_app'
  | 'pwa'
  | 'miniapp';

export type TelemetryOsFamily =
  | 'iOS'
  | 'iPadOS'
  | 'Android'
  | 'HarmonyOS'
  | 'macOS'
  | 'Windows'
  | 'Linux'
  | 'Other';

export type TelemetryBrowserFamily =
  | 'Safari'
  | 'Chrome'
  | 'Edge'
  | 'WeChat'
  | 'Douyin'
  | 'Firefox'
  | 'WebView'
  | 'Other';

export type TelemetryContentCategory =
  | 'video'
  | 'drama'
  | 'news'
  | 'notes'
  | 'music'
  | 'commerce'
  | 'ai_tool'
  | 'finance'
  | 'social'
  | 'landing'
  | 'download'
  | 'other';

export interface TelemetryClientContext {
  platform: TelemetryPlatform;
  osFamily: TelemetryOsFamily;
  osVersion: string;
  deviceBrand: string;
  deviceModel: string;
  browserFamily: TelemetryBrowserFamily;
  screenRes: string;
  lang: string;
  timezone: string;
}

export type TelemetryEventName =
  | 'page.view'
  | 'page.leave'
  | 'engagement.ping'
  | 'scroll.depth'
  | 'micro.rage_click'
  | 'micro.dead_click'
  | 'micro.form_hesitation'
  | 'micro.cta_hover_hesitation'
  | 'micro.section_dwell'
  | 'perf.lcp'
  | 'perf.cls'
  | 'perf.inp'
  | 'perf.ttfb'
  | 'perf.long_task'
  | 'perf.fps_jank'
  | 'error.js'
  | 'error.promise'
  | 'experiment.exposure'
  | 'econ.skill_call'
  | 'econ.conversion'
  | 'custom.event';

export type TelemetryPropValue = string | number | boolean | null;

export interface TelemetryEventEnvelope {
  id: string;
  ts: number;
  site: string;
  bu: string;
  cabinMode: CabinMode;
  cabinId?: FinMatrixCabinId;
  layer: TelemetryLayer;
  name: TelemetryEventName;
  route: string;
  /** Only populated in SHARED_MATRIX mode; strictly omitted in ISOLATED_CABIN */
  matrixVisitorId?: string;
  /** Ephemeral per-tab/per-cabin session id */
  sessionId: string;
  viewport: string;
  props: Record<string, TelemetryPropValue>;
}

export interface UnitEconomicsInput {
  skillId: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
  costUsd: number;
  revenueUsd?: number;
  status?: 'ok' | 'error';
  meta?: Record<string, TelemetryPropValue>;
}

export interface DiagnosticFinding {
  id: string;
  severity: 'critical' | 'warning' | 'healthy';
  layer: TelemetryLayer;
  title: string;
  detail: string;
  action: string;
}

export interface TelemetryLiveSnapshot {
  site: string;
  bu: string;
  cabinMode: CabinMode;
  cabinId?: FinMatrixCabinId;
  endpoint: string;
  healthScore: number;
  totalEvents: number;
  queuedEvents: number;
  deliveredEvents: number;
  failedFlushes: number;
  metrics: {
    pageViews: number;
    maxScrollDepth: number;
    rageClicks: number;
    deadClicks: number;
    formHesitations: number;
    ctaHesitations: number;
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
    ttfbMs: number | null;
    longTasks: number;
    fpsDrops: number;
    jsErrors: number;
    aiCalls: number;
    totalTokens: number;
    totalCostUsd: number;
    totalRevenueUsd: number;
    netMarginUsd: number;
  };
  activeExperiments: Record<string, string>;
  recentEvents: TelemetryEventEnvelope[];
  findings: DiagnosticFinding[];
}

export type CrashSeverity = 'fatal' | 'error' | 'warning';

export type CrashPlatform =
  | 'web'
  | 'pwa'
  | 'ios'
  | 'android'
  | 'macos'
  | 'windows'
  | 'miniapp'
  | 'unknown';

export type CrashKind =
  | 'js_error'
  | 'unhandled_rejection'
  | 'resource_error'
  | 'render'
  | 'blank_screen'
  | 'media_error'
  | 'network_error'
  | 'webview_terminated'
  | 'ios_signal'
  | 'ios_nsexception'
  | 'ios_metrickit_crash'
  | 'ios_oom_watchdog'
  | 'android_uncaught'
  | 'android_render_gone'
  | 'android_exit_info'
  | 'custom';

export interface CrashBreadcrumb {
  ts: number;
  type: 'navigation' | 'click' | 'console' | 'network' | 'lifecycle' | 'native' | 'custom';
  category?: string;
  message: string;
  route?: string;
  level?: 'info' | 'warn' | 'error';
  data?: Record<string, TelemetryPropValue>;
}

export interface CrashReportPayload {
  site: string;
  bu: string;
  cabinMode: CabinMode;
  cabinId?: FinMatrixCabinId;
  platform: CrashPlatform;
  kind: CrashKind;
  severity: CrashSeverity;
  title: string;
  message: string;
  stack?: string;
  componentStack?: string;
  route: string;
  release?: string;
  sessionId: string;
  os?: string;
  device?: string;
  viewport?: string;
  ts: number;
  breadcrumbs: CrashBreadcrumb[];
  meta?: Record<string, TelemetryPropValue>;
}

export interface MatrixTelemetryConfig {
  site: string;
  bu: 'BU-01' | 'BU-02' | 'BU-03' | 'BU-04' | 'BU-05' | 'BU-06' | 'PLATFORM';
  cabinMode?: CabinMode;
  cabinId?: FinMatrixCabinId;
  /** Defaults to Cloudflare Edge collector or custom endpoint */
  endpoint?: string;
  /** Flush interval in ms (default 4000) */
  flushIntervalMs?: number;
  /** Max batch size before immediate flush (default 15) */
  batchSize?: number;
  /** Enable/disable network shipping (default true; false keeps local snapshot only) */
  enableNetwork?: boolean;
  /** Respect navigator.doNotTrack (default false for first-party UX/perf telemetry) */
  respectDnt?: boolean;
  /** App release / build version for crash regression detection */
  release?: string;
  /** Explicit platform tag (defaults to web/pwa auto-detect) */
  platform?: CrashPlatform;
  /** Optional matrix crash app key (sm_crash_v1_*) */
  appKey?: string;
  /** Enable cloud crash reporting & breadcrumb capture (default true) */
  enableCrashReporting?: boolean;
}
