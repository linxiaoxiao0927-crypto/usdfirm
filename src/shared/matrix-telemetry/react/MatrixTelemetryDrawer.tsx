'use client';

import React, { useEffect, useState } from 'react';
import type { DiagnosticLang } from '../diagnostics';
import { getMatrixTelemetry, type MatrixTelemetryEngine } from '../engine';
import type { TelemetryLiveSnapshot } from '../types';

export interface MatrixTelemetryDrawerProps {
  engine?: MatrixTelemetryEngine | null;
  lang?: DiagnosticLang;
  defaultOpen?: boolean;
}

function detectTelemetryModalMode(): boolean {
  if (typeof window === 'undefined') return true;
  const win = window as unknown as {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
    electron?: unknown;
    electronAPI?: unknown;
    ipcRenderer?: unknown;
    process?: { versions?: { electron?: string } };
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    SofaYesNativeBridge?: unknown;
    AndroidBridge?: unknown;
    ReactNativeWebView?: unknown;
  };
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isDesktopClient =
    document.documentElement.dataset.smClient === 'desktop' ||
    Boolean(
      win.__TAURI__ ||
        win.__TAURI_INTERNALS__ ||
        win.electron ||
        win.electronAPI ||
        win.ipcRenderer ||
        win.process?.versions?.electron,
    ) ||
    /Electron\/|Tauri\/|ShineMightDesktop|SofaYesDesktop/i.test(ua);
  if (isDesktopClient) return true;

  const cap = win.Capacitor;
  const capPlat = typeof cap?.getPlatform === 'function' ? String(cap.getPlatform()).toLowerCase() : '';
  const isMobileApp =
    document.documentElement.dataset.smClient === 'app' ||
    Boolean(cap?.isNativePlatform?.() && (capPlat === 'ios' || capPlat === 'android' || !capPlat)) ||
    Boolean(win.SofaYesNativeBridge || win.AndroidBridge || win.ReactNativeWebView) ||
    /SofaYesApp|ShineMightApp/i.test(ua);
  if (isMobileApp) return false;

  return window.innerWidth >= 768;
}

const COPY = {
  zh: {
    title: '全矩阵实时体验与诊断面板',
    subtitle: '六层无感采集 · 零固定月费边缘底座',
    health: '体验健康分',
    close: '关闭',
    flush: '立即同步',
    layerMicro: '微交互犹豫信号',
    layerPerf: '原生流畅度与耗时',
    layerEcon: '算力成本与毛利',
    layerDiag: '智能诊断结论',
    rage: '高频狂点',
    dead: '无效误点',
    formHes: '表单犹豫',
    ctaHes: '按钮犹豫',
    lcp: '首屏耗时',
    inp: '点击响应',
    longTask: '长任务卡顿',
    fpsDrop: '掉帧次数',
    aiCalls: '调用次数',
    tokens: '累计令牌',
    netMargin: '预估净毛利',
    scrollMax: '最深浏览',
    cabinIsolated: '金控独立隔离舱',
    cabinShared: '全矩阵生态协同',
    synced: '已同步',
    queued: '待同步',
    hint: '按 Alt+Shift+T 可随时开关此面板',
  },
  en: {
    title: 'Matrix Live Telemetry & Diagnostics',
    subtitle: '6-Layer Passive Capture · Free-First Edge',
    health: 'Health Score',
    close: 'Close',
    flush: 'Sync Now',
    layerMicro: 'Micro-Interaction Signals',
    layerPerf: '120Hz UX & Performance',
    layerEcon: 'AI Unit Economics',
    layerDiag: 'Live AI Diagnostics',
    rage: 'Rage Clicks',
    dead: 'Dead Clicks',
    formHes: 'Form Hesitation',
    ctaHes: 'CTA Hover Pause',
    lcp: 'LCP',
    inp: 'INP',
    longTask: 'Long Tasks',
    fpsDrop: 'Frame Drops',
    aiCalls: 'Skill Calls',
    tokens: 'Total Tokens',
    netMargin: 'Net Margin',
    scrollMax: 'Max Scroll',
    cabinIsolated: 'Isolated FinMatrix Cabin',
    cabinShared: 'Shared Matrix Flow',
    synced: 'Delivered',
    queued: 'Queued',
    hint: 'Press Alt+Shift+T anytime to toggle',
  },
} as const;

export const MatrixTelemetryDrawer: React.FC<MatrixTelemetryDrawerProps> = ({
  engine,
  lang = 'zh',
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [isModal, setIsModal] = useState<boolean>(true);
  const [snapshot, setSnapshot] = useState<TelemetryLiveSnapshot | null>(null);
  const t = COPY[lang];

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncMode = () => setIsModal(detectTelemetryModalMode());
    syncMode();
    window.addEventListener('resize', syncMode);

    if (new URLSearchParams(window.location.search).get('telemetry') === '1') {
      setOpen(true);
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.altKey && ev.shiftKey && ev.key.toLowerCase() === 't') {
        ev.preventDefault();
        setOpen((prev) => !prev);
      } else if (ev.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', syncMode);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const target = engine ?? getMatrixTelemetry();
    if (!target) return;
    const refresh = () => setSnapshot(target.getLiveSnapshot(lang));
    refresh();
    return target.subscribe(refresh);
  }, [open, engine, lang]);

  if (!open || !snapshot) return null;

  const scoreColor =
    snapshot.healthScore >= 85
      ? '#10b981'
      : snapshot.healthScore >= 65
        ? '#f59e0b'
        : '#ef4444';

  const activeEngine = engine ?? getMatrixTelemetry();

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-matrix-telemetry-ui="true"
      data-matrix-presentation={isModal ? 'modal' : 'sheet'}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        backgroundColor: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: isModal ? 'center' : 'flex-end',
        padding: isModal ? '24px 16px' : 0,
        overscrollBehavior: 'none',
        WebkitTouchCallout: 'none',
        userSelect: 'none',
      }}
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: isModal ? 'min(520px, calc(100vw - 32px))' : 520,
          maxHeight: isModal ? 'min(86dvh, calc(100vh - 48px))' : '88dvh',
          backgroundColor: 'var(--bg-secondary, #121214)',
          color: 'var(--text-primary, #f5f5f7)',
          borderRadius: isModal ? 24 : '24px 24px 0 0',
          border: '1px solid var(--border-color, rgba(255,255,255,0.12))',
          borderBottom: isModal ? '1px solid var(--border-color, rgba(255,255,255,0.12))' : 'none',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: 'var(--glass-shadow, 0 24px 64px rgba(0,0,0,0.72))',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
        }}
      >
        {/* Sticky Header */}
        <div
          style={{
            flexShrink: 0,
            padding: isModal ? '18px 20px 14px' : '12px 18px 12px',
            borderBottom: '1px solid var(--border-color, rgba(255,255,255,0.08))',
            backgroundColor: 'var(--bg-secondary, #121214)',
          }}
        >
          {!isModal && (
            <div
              style={{
                width: 40,
                height: 4,
                borderRadius: 9999,
                backgroundColor: 'rgba(255,255,255,0.22)',
                margin: '0 auto 10px',
              }}
            />
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary, #9ca3af)', marginTop: 2 }}>
                {t.subtitle}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => void activeEngine?.flush()}
                style={{
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  minHeight: 44,
                  minWidth: 44,
                  padding: '6px 14px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxSizing: 'border-box',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  backgroundColor: 'var(--bg-tertiary, #1C1C1E)',
                  color: '#10b981',
                  border: '1px solid rgba(16,185,129,0.35)',
                  cursor: 'pointer',
                }}
              >
                {t.flush}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  minHeight: 44,
                  minWidth: 44,
                  padding: '6px 14px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxSizing: 'border-box',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  backgroundColor: 'var(--bg-tertiary, #1C1C1E)',
                  color: 'var(--text-primary, #e5e7eb)',
                  border: '1px solid var(--border-color, rgba(255,255,255,0.12))',
                  cursor: 'pointer',
                }}
              >
                {t.close}
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
            padding: isModal
              ? '16px 20px 20px'
              : '14px 18px calc(22px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {/* Health & Mode Header */}
          <div
            style={{
              padding: 14,
              borderRadius: 14,
              backgroundColor: 'var(--bg-tertiary, #1C1C1E)',
              border: '1px solid var(--border-color, rgba(255,255,255,0.08))',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary, #9ca3af)' }}>{t.health}</div>
              <div style={{ fontSize: 30, fontWeight: 800, color: scoreColor, lineHeight: 1.15 }}>
                {snapshot.healthScore}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-secondary, #d1d5db)' }}>
              <div
                style={{
                  display: 'inline-block',
                  padding: '3px 10px',
                  borderRadius: 999,
                  backgroundColor:
                    snapshot.cabinMode === 'ISOLATED_CABIN'
                      ? 'rgba(245,158,11,0.15)'
                      : 'rgba(16,185,129,0.15)',
                  color: snapshot.cabinMode === 'ISOLATED_CABIN' ? '#fbbf24' : '#34d399',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                {snapshot.cabinMode === 'ISOLATED_CABIN' ? t.cabinIsolated : t.cabinShared}
              </div>
              <div style={{ marginTop: 6, color: 'var(--text-secondary, #9ca3af)' }}>
                {t.synced} {snapshot.deliveredEvents} · {t.queued} {snapshot.queuedEvents}
              </div>
            </div>
          </div>

          {/* L1 Micro-Interactions */}
          <SectionTitle label={t.layerMicro} />
          <MetricGrid
            items={[
              [t.rage, String(snapshot.metrics.rageClicks)],
              [t.dead, String(snapshot.metrics.deadClicks)],
              [t.formHes, String(snapshot.metrics.formHesitations)],
              [t.ctaHes, String(snapshot.metrics.ctaHesitations)],
            ]}
          />

          {/* L2 120Hz UX & Perf */}
          <SectionTitle label={t.layerPerf} />
          <MetricGrid
            items={[
              [t.lcp, snapshot.metrics.lcpMs !== null ? `${snapshot.metrics.lcpMs}ms` : '--'],
              [t.inp, snapshot.metrics.inpMs !== null ? `${snapshot.metrics.inpMs}ms` : '--'],
              [t.longTask, String(snapshot.metrics.longTasks)],
              [t.fpsDrop, String(snapshot.metrics.fpsDrops)],
            ]}
          />

          {/* L4 Unit Economics */}
          <SectionTitle label={t.layerEcon} />
          <MetricGrid
            items={[
              [t.aiCalls, String(snapshot.metrics.aiCalls)],
              [t.tokens, String(snapshot.metrics.totalTokens)],
              [t.netMargin, `$${snapshot.metrics.netMarginUsd.toFixed(4)}`],
              [t.scrollMax, `${snapshot.metrics.maxScrollDepth}%`],
            ]}
          />

          {/* L6 Live AI Diagnostics */}
          <SectionTitle label={t.layerDiag} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {snapshot.findings.map((f) => (
              <div
                key={f.id}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: 'var(--bg-tertiary, #1C1C1E)',
                  border: `1px solid ${
                    f.severity === 'critical'
                      ? 'rgba(239,68,68,0.4)'
                      : f.severity === 'warning'
                        ? 'rgba(245,158,11,0.35)'
                        : 'rgba(16,185,129,0.35)'
                  }`,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #f9fafb)' }}>
                  {f.title}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-secondary, #9ca3af)',
                    marginTop: 4,
                    lineHeight: 1.5,
                  }}
                >
                  {f.detail}
                </div>
                <div style={{ fontSize: 12, color: '#34d399', marginTop: 6, lineHeight: 1.45 }}>
                  → {f.action}
                </div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 14, fontSize: 11, color: 'var(--text-secondary, #6b7280)', textAlign: 'center' }}>
            {t.hint}
          </div>
        </div>
      </div>
    </div>
  );
};

const SectionTitle: React.FC<{ label: string }> = ({ label }) => (
  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary, #9ca3af)', marginTop: 16, marginBottom: 8 }}>
    {label}
  </div>
);

const MetricGrid: React.FC<{ items: Array<[string, string]> }> = ({ items }) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
    {items.map(([label, val]) => (
      <div
        key={label}
        style={{
          padding: '10px 12px',
          borderRadius: 12,
          backgroundColor: 'var(--bg-tertiary, #1C1C1E)',
          border: '1px solid var(--border-color, rgba(255,255,255,0.08))',
        }}
      >
        <div style={{ fontSize: 11, color: 'var(--text-secondary, #9ca3af)' }}>{label}</div>
        <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary, #f9fafb)', marginTop: 2 }}>
          {val}
        </div>
      </div>
    ))}
  </div>
);
