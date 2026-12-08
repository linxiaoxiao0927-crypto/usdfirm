"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Globe,
  Hand,
  Layers,
  Minus,
  Monitor,
  Palette,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  DEFAULT_UI_PREFS,
  MATRIX_ACCENT_HEX_MAP,
  UI_SCALE_OPTIONS,
  type AccentSkinId,
  type UiPrefsState,
  type UiScalePreset,
} from "@/lib/uiPreferences";

type MatrixSurfaceId = "light" | "black" | "gray";
type MatrixAccentId = "blue" | "green" | "orange" | "red" | "purple" | "amber";

interface ShineMightThemeApi {
  getSurface?: () => string;
  setSurface?: (id: string) => void;
  getAccent?: () => string;
  setAccent?: (id: string) => void;
  subscribe?: (fn: (payload: { surface?: string; accentId?: string }) => void) => void;
}

const MATRIX_SURFACES: Array<{
  id: MatrixSurfaceId;
  zh: string;
  en: string;
  bg: string;
  card: string;
}> = [
  { id: "light", zh: "亮白", en: "Light", bg: "#F5F5F7", card: "#FFFFFF" },
  { id: "black", zh: "黑色", en: "Black", bg: "#000000", card: "#121214" },
  { id: "gray", zh: "深灰", en: "Dark Gray", bg: "#1C1C1E", card: "#262629" },
];

const MATRIX_ACCENTS: Array<{
  id: MatrixAccentId;
  zh: string;
  en: string;
  hex: string;
  skinFallback: AccentSkinId;
}> = [
  { id: "blue", zh: "极光蓝", en: "Blue", hex: "#007AFF", skinFallback: "ios_blue" },
  { id: "green", zh: "翡翠绿", en: "Green", hex: "#059669", skinFallback: "emerald" },
  { id: "orange", zh: "活力橙", en: "Orange", hex: "#EA580C", skinFallback: "amber" },
  { id: "red", zh: "绯红", en: "Red", hex: "#DC2626", skinFallback: "amber" },
  { id: "purple", zh: "星云紫", en: "Purple", hex: "#7C3AED", skinFallback: "cyan" },
  { id: "amber", zh: "琥珀金", en: "Amber", hex: "#B45309", skinFallback: "amber" },
];

function readMatrixTheme(defSurface: MatrixSurfaceId, defAccent: MatrixAccentId): {
  surface: MatrixSurfaceId;
  accent: MatrixAccentId;
} {
  if (typeof window === "undefined") {
    return { surface: defSurface, accent: defAccent };
  }
  const api = (window as unknown as { ShineMightTheme?: ShineMightThemeApi }).ShineMightTheme;
  const s = api?.getSurface?.() || document.documentElement.getAttribute("data-matrix-surface") || defSurface;
  const a = api?.getAccent?.() || document.documentElement.getAttribute("data-matrix-accent") || defAccent;
  const surface: MatrixSurfaceId = s === "light" || s === "gray" || s === "black" ? s : defSurface;
  const accent: MatrixAccentId =
    a === "blue" || a === "green" || a === "orange" || a === "red" || a === "purple" || a === "amber"
      ? a
      : defAccent;
  return { surface, accent };
}

interface SofaSettingsCenterProps {
  lang: "zh" | "en";
  onChangeLang: (next: "zh" | "en") => void;
  prefs: UiPrefsState;
  onUpdatePrefs: (next: UiPrefsState) => void;
  wsStatus: "CONNECTING" | "CONNECTED" | "DISCONNECTED";
  onlineClients: number;
  lastEventLabel: string;
  onRefreshNode: () => void;
  appName: string;
  domainPrimary: string;
  domainBackup: string;
  firewallNoteZh: string;
  firewallNoteEn: string;
}

export function SofaSettingsCenter({
  lang,
  onChangeLang,
  prefs,
  onUpdatePrefs,
  wsStatus,
  onlineClients,
  lastEventLabel,
  onRefreshNode,
  appName,
  domainPrimary,
  domainBackup,
  firewallNoteZh,
  firewallNoteEn,
}: SofaSettingsCenterProps) {
  const isZh = lang === "zh";
  const [scaleMenuOpen, setScaleMenuOpen] = useState(false);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [surfaceId, setSurfaceId] = useState<MatrixSurfaceId>(() =>
    readMatrixTheme("black", "blue").surface
  );
  const [accentId, setAccentId] = useState<MatrixAccentId>(() =>
    readMatrixTheme("black", "blue").accent
  );

  useEffect(() => {
    const current = readMatrixTheme("black", "blue");
    setSurfaceId(current.surface);
    setAccentId(current.accent);
    const api = (window as unknown as { ShineMightTheme?: ShineMightThemeApi }).ShineMightTheme;
    api?.subscribe?.((payload) => {
      if (payload?.surface === "light" || payload?.surface === "black" || payload?.surface === "gray") {
        setSurfaceId(payload.surface);
      }
      if (
        payload?.accentId === "blue" ||
        payload?.accentId === "green" ||
        payload?.accentId === "orange" ||
        payload?.accentId === "red" ||
        payload?.accentId === "purple" ||
        payload?.accentId === "amber"
      ) {
        setAccentId(payload.accentId);
      }
    });
  }, []);

  const activeAccentObj =
    MATRIX_ACCENTS.find((a) => a.id === accentId) || MATRIX_ACCENTS[0];

  const handleSelectSurface = (next: MatrixSurfaceId) => {
    setSurfaceId(next);
    const api = (window as unknown as { ShineMightTheme?: ShineMightThemeApi }).ShineMightTheme;
    api?.setSurface?.(next);
  };

  const handleSelectAccent = (next: MatrixAccentId) => {
    setAccentId(next);
    const api = (window as unknown as { ShineMightTheme?: ShineMightThemeApi }).ShineMightTheme;
    api?.setAccent?.(next);
    const accentMeta = MATRIX_ACCENT_HEX_MAP[next];
    if (accentMeta && typeof document !== "undefined") {
      document.documentElement.style.setProperty("--sm-accent", accentMeta.hex);
      document.documentElement.style.setProperty("--sm-accent-soft", accentMeta.soft);
      document.documentElement.style.setProperty("--sm-accent-text", "#FFFFFF");
    }
    const found = MATRIX_ACCENTS.find((a) => a.id === next);
    if (found) {
      onUpdatePrefs({ ...prefs, skin: found.skinFallback });
    }
  };

  const scaleIdx = UI_SCALE_OPTIONS.findIndex(
    (o) => o.value === prefs.scalePct
  );
  const activeScaleOpt =
    UI_SCALE_OPTIONS[scaleIdx >= 0 ? scaleIdx : 2] || UI_SCALE_OPTIONS[2];

  const stepScale = (delta: number) => {
    const nextIdx = Math.min(
      UI_SCALE_OPTIONS.length - 1,
      Math.max(0, (scaleIdx >= 0 ? scaleIdx : 2) + delta)
    );
    onUpdatePrefs({
      ...prefs,
      scalePct: UI_SCALE_OPTIONS[nextIdx].value as UiScalePreset,
    });
  };

  const handleResetLocal = () => {
    try {
      window.sessionStorage.clear();
    } catch {}
    handleSelectSurface("black");
    handleSelectAccent("blue");
    onUpdatePrefs(DEFAULT_UI_PREFS);
    onRefreshNode();
    setCacheNotice(
      isZh
        ? "已清理本地界面缓存，恢复 100% 缩放与黑色 / 极光蓝默认外观"
        : "Local UI preferences restored to 100% scale and Black / Blue defaults."
    );
    window.setTimeout(() => setCacheNotice(null), 3200);
  };

  return (
    <div className="space-y-4 max-w-2xl mx-auto pb-8">
      <div className="flex items-center justify-between px-1 gap-2">
        <div className="min-w-0">
          <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
            <Sparkles
              className="w-5 h-5 shrink-0"
              style={{ color: "var(--sm-accent, #007AFF)" }}
            />
            <span className="truncate">
              {isZh ? "控制中心与显示偏好" : "Settings & Display Control"}
            </span>
          </h2>
          <p className="text-xs text-white/55 mt-0.5 truncate">
            {isZh
              ? "3 纯净中性底色 × 6 校准突出色 · 全局实时同步"
              : "3 Pure Neutral Surfaces × 6 Calibrated Accents · Live Sync"}
          </p>
        </div>
        <span
          className="text-[11px] font-mono px-3 py-1 rounded-full font-bold whitespace-nowrap shrink-0"
          style={{
            backgroundColor: "var(--sm-accent-soft, rgba(0,122,255,0.16))",
            color: "var(--sm-accent, #007AFF)",
          }}
        >
          {isZh ? activeAccentObj.zh : activeAccentObj.en}
        </span>
      </div>

      {/* 1. Appearance Surface & Calibrated Accent Palette */}
      <section className="sm-card rounded-3xl bg-[#121214] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-white flex items-center gap-2">
            <Palette className="w-4 h-4 shrink-0" style={{ color: "var(--sm-accent, #007AFF)" }} />
            <span>{isZh ? "外观底色与突出色调色板" : "Appearance & Accent Palette"}</span>
          </span>
          <span className="text-[11px] text-white/50 whitespace-nowrap shrink-0">
            {isZh ? "实时热切换" : "Instant Switch"}
          </span>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-white/60">
            {isZh ? "外观底色（亮白 / 黑色 / 深灰）" : "Appearance Surface"}
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {MATRIX_SURFACES.map((s) => {
              const active = surfaceId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectSurface(s.id)}
                  className="flex flex-col items-center gap-1.5 p-2 rounded-2xl bg-[#1C1C1E] hover:bg-white/[0.08] transition active:scale-95 whitespace-nowrap shrink-0"
                >
                  <span
                    className="w-full h-11 rounded-xl p-1.5 flex flex-col justify-between transition-all border-2"
                    style={{
                      backgroundColor: s.bg,
                      borderColor: active ? activeAccentObj.hex : "rgba(128,128,128,0.28)",
                    }}
                  >
                    <span className="flex gap-0.5">
                      <span className="w-1 h-1 rounded-full bg-zinc-500/60" />
                      <span className="w-1 h-1 rounded-full bg-zinc-500/60" />
                      <span className="w-1 h-1 rounded-full bg-zinc-500/60" />
                    </span>
                    <span
                      className="h-3.5 rounded flex items-center justify-end px-1"
                      style={{ backgroundColor: s.card }}
                    >
                      <span
                        className="w-4 h-1.5 rounded-full"
                        style={{ backgroundColor: activeAccentObj.hex }}
                      />
                    </span>
                  </span>
                  <span
                    className="text-xs font-semibold"
                    style={active ? { color: activeAccentObj.hex } : undefined}
                  >
                    {isZh ? s.zh : s.en}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="h-px bg-white/[0.08]" />

        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white/60">
              {isZh ? "突出色（按钮与高亮状态）" : "Accent Color"}
            </span>
            <span className="font-semibold" style={{ color: activeAccentObj.hex }}>
              {isZh ? activeAccentObj.zh : activeAccentObj.en}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            {MATRIX_ACCENTS.map((a) => {
              const active = accentId === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  title={isZh ? a.zh : a.en}
                  aria-label={isZh ? a.zh : a.en}
                  onClick={() => handleSelectAccent(a.id)}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform shrink-0 ${
                    active ? "scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#121214]" : "hover:scale-105 opacity-90 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: a.hex }}
                >
                  {active && <Check className="w-4 h-4 text-white" strokeWidth={3} />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. UI & Font Scale (85% - 150%) */}
      <section className="sm-card rounded-3xl bg-[#121214] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-white flex items-center gap-2">
            <Monitor className="w-4 h-4" style={{ color: "var(--sm-accent, #007AFF)" }} />
            <span>{isZh ? "界面与字体缩放" : "UI & Font Scale"}</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepScale(-1)}
              disabled={scaleIdx <= 0}
              aria-label={isZh ? "缩小视图" : "Zoom out"}
              className="w-8 h-8 rounded-full bg-[#1C1C1E] hover:bg-[#262629] disabled:opacity-35 flex items-center justify-center text-white transition active:scale-95 shrink-0"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => stepScale(1)}
              disabled={scaleIdx >= UI_SCALE_OPTIONS.length - 1}
              aria-label={isZh ? "放大视图" : "Zoom in"}
              className="w-8 h-8 rounded-full bg-[#1C1C1E] hover:bg-[#262629] disabled:opacity-35 flex items-center justify-center text-white transition active:scale-95 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setScaleMenuOpen((v) => !v)}
          className="w-full px-4 py-3 rounded-2xl bg-[#1C1C1E] hover:bg-[#262629] flex items-center justify-between text-sm font-medium text-white transition"
        >
          <span>{isZh ? activeScaleOpt.zh : activeScaleOpt.en}</span>
          <ChevronDown
            className={`w-4 h-4 text-white/55 transition-transform ${
              scaleMenuOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {scaleMenuOpen && (
          <div className="rounded-2xl bg-[#1C1C1E] p-1.5 space-y-1">
            {UI_SCALE_OPTIONS.map((opt) => {
              const active = opt.value === prefs.scalePct;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onUpdatePrefs({ ...prefs, scalePct: opt.value });
                    setScaleMenuOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-2.5 text-sm text-left transition ${
                    active
                      ? "bg-[#262629] font-semibold"
                      : "text-white/75 hover:bg-white/[0.06]"
                  }`}
                  style={active ? { color: "var(--sm-accent, #007AFF)" } : undefined}
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {active && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <span>{isZh ? opt.zh : opt.en}</span>
                </button>
              );
            })}
          </div>
        )}

        <p className="text-xs text-white/50 leading-relaxed">
          {isZh
            ? "全局同步缩放资产仪表盘、审计表格、交互表单与底部毛玻璃导航栏。"
            : "Globally scales dashboards, audit ledgers, forms, and the frosted dock navigation."}
        </p>
      </section>

      {/* 3. Language + Gesture + Density Controls */}
      <section className="sm-card rounded-3xl bg-[#121214] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <Globe className="w-4 h-4" style={{ color: "var(--sm-accent, #007AFF)" }} />
              <span>{isZh ? "界面显示语言" : "Display Language"}</span>
            </div>
            <p className="text-xs text-white/50 mt-0.5">
              {isZh
                ? "所有错误码、弹窗与提示 100% 遵循当前语言"
                : "100% locale-strict prompts, alerts, and error codes"}
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-full bg-[#1C1C1E] shrink-0">
            <button
              type="button"
              onClick={() => onChangeLang("zh")}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                isZh ? "text-white" : "text-white/65 hover:text-white"
              }`}
              style={
                isZh ? { backgroundColor: "var(--sm-accent, #007AFF)", color: "#FFFFFF" } : undefined
              }
            >
              中文
            </button>
            <button
              type="button"
              onClick={() => onChangeLang("en")}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                !isZh ? "text-white" : "text-white/65 hover:text-white"
              }`}
              style={
                !isZh ? { backgroundColor: "var(--sm-accent, #007AFF)", color: "#FFFFFF" } : undefined
              }
            >
              EN
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#1C1C1E] p-3.5">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <Hand className="w-4 h-4" style={{ color: "var(--sm-accent, #007AFF)" }} />
              <span>
                {isZh ? "框架左右手势丝滑切页" : "Swipe Gesture Navigation"}
              </span>
            </div>
            <p className="text-xs text-white/50 mt-0.5">
              {isZh
                ? "在主内容区左右滑动即可如原生般顺滑切换视图"
                : "Swipe horizontally across pages for native-grade frame switching"}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.swipeEnabled}
            onClick={() =>
              onUpdatePrefs({ ...prefs, swipeEnabled: !prefs.swipeEnabled })
            }
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
              prefs.swipeEnabled ? "" : "bg-white/15"
            }`}
            style={
              prefs.swipeEnabled
                ? { backgroundColor: "var(--sm-accent, #007AFF)" }
                : undefined
            }
          >
            <span
              className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white transition-transform ${
                prefs.swipeEnabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#1C1C1E] p-3.5">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <Layers
                className="w-4 h-4"
                style={{ color: "var(--sm-accent, #007AFF)" }}
              />
              <span>
                {isZh ? "紧凑卡片排版密度" : "Compact Card Density"}
              </span>
            </div>
            <p className="text-xs text-white/50 mt-0.5">
              {isZh
                ? "开启后缩小卡片内边距，单屏展示更多财务行"
                : "Tighter card padding to surface more telemetry per viewport"}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.compactMode}
            onClick={() =>
              onUpdatePrefs({ ...prefs, compactMode: !prefs.compactMode })
            }
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
              prefs.compactMode ? "" : "bg-white/15"
            }`}
            style={
              prefs.compactMode
                ? { backgroundColor: "var(--sm-accent, #007AFF)" }
                : undefined
            }
          >
            <span
              className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white transition-transform ${
                prefs.compactMode ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </section>

      {/* 4. Sofa Connect Real-Time Node & Cache Recovery */}
      <section className="sm-card rounded-3xl bg-[#121214] p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-white flex items-center gap-2">
            <Radio
              className={`w-4 h-4 ${
                wsStatus === "CONNECTED" ? "text-[#059669]" : "text-amber-500"
              }`}
            />
            <span>
              {isZh ? "Sofa Connect 实时网关节点" : "Sofa Connect Edge Node"}
            </span>
          </span>
          <span
            className={`text-[11px] font-mono px-3 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
              wsStatus === "CONNECTED"
                ? "bg-[#059669]/15 text-[#34D399]"
                : "bg-amber-500/15 text-amber-400"
            }`}
          >
            {wsStatus === "CONNECTED"
              ? isZh
                ? `在线 · ${onlineClients} 节点`
                : `LIVE · ${onlineClients} peers`
              : isZh
              ? "自动重连中"
              : "RECONNECTING"}
          </span>
        </div>

        <div className="rounded-2xl bg-[#1C1C1E] p-3.5 text-xs font-mono space-y-1.5 text-white/75">
          <div className="flex justify-between gap-2">
            <span className="text-white/50">
              {isZh ? "主节点域名" : "Primary Domain"}
            </span>
            <span className="text-white">{domainPrimary}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-white/50">
              {isZh ? "官方双活备域" : "Active Backup"}
            </span>
            <span style={{ color: "var(--sm-accent, #007AFF)" }}>{domainBackup}</span>
          </div>
          {lastEventLabel && (
            <div className="flex justify-between gap-2">
              <span className="text-white/50">
                {isZh ? "最近实时事件" : "Latest Stream"}
              </span>
              <span className="text-zinc-200 truncate">{lastEventLabel}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onRefreshNode}
            className="px-4 py-2.5 rounded-full text-xs font-bold text-white flex items-center justify-center gap-2 transition active:scale-[0.98] whitespace-nowrap shrink-0"
            style={{ backgroundColor: "var(--sm-accent, #007AFF)" }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isZh ? "立即刷新节点快照" : "Sync Edge Snapshot"}</span>
          </button>
          <button
            type="button"
            onClick={handleResetLocal}
            className="px-4 py-2.5 rounded-full bg-[#1C1C1E] hover:bg-rose-600/20 text-xs font-semibold text-rose-400 flex items-center justify-center gap-2 transition active:scale-[0.98] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isZh ? "重置默认设置与缓存" : "Reset UI Defaults"}</span>
          </button>
        </div>

        {cacheNotice && (
          <div
            className="rounded-2xl px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: "var(--sm-accent-soft, rgba(0,122,255,0.16))",
              color: "var(--sm-accent, #007AFF)",
            }}
          >
            {cacheNotice}
          </div>
        )}
      </section>

      {/* 5. Web2.5 Compliance Firewall Card */}
      <section className="rounded-3xl bg-[#121214] border border-white/10 p-5 space-y-2">
        <div
          className="flex items-center gap-2 text-xs font-semibold"
          style={{ color: "var(--sm-accent, #007AFF)" }}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            {isZh
              ? `${appName} · Web2.5 物理合规隔离防火墙`
              : `${appName} · Web2.5 Physical Compliance Firewall`}
          </span>
        </div>
        <p className="text-xs text-white/75 leading-relaxed">
          {isZh ? firewallNoteZh : firewallNoteEn}
        </p>
      </section>
    </div>
  );
}
