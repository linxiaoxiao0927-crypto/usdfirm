"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Globe,
  Monitor,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";

type PlatformTab = "ios" | "android" | "desktop";
type Locale = "zh" | "en";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const QR_SIZE = 29;
const QR_PATH = "M0,0h1v1h-1zM1,0h1v1h-1zM2,0h1v1h-1zM3,0h1v1h-1zM4,0h1v1h-1zM5,0h1v1h-1zM6,0h1v1h-1zM10,0h1v1h-1zM13,0h1v1h-1zM16,0h1v1h-1zM17,0h1v1h-1zM18,0h1v1h-1zM19,0h1v1h-1zM22,0h1v1h-1zM23,0h1v1h-1zM24,0h1v1h-1zM25,0h1v1h-1zM26,0h1v1h-1zM27,0h1v1h-1zM28,0h1v1h-1zM0,1h1v1h-1zM6,1h1v1h-1zM8,1h1v1h-1zM12,1h1v1h-1zM14,1h1v1h-1zM15,1h1v1h-1zM16,1h1v1h-1zM17,1h1v1h-1zM18,1h1v1h-1zM19,1h1v1h-1zM20,1h1v1h-1zM22,1h1v1h-1zM28,1h1v1h-1zM0,2h1v1h-1zM2,2h1v1h-1zM3,2h1v1h-1zM4,2h1v1h-1zM6,2h1v1h-1zM9,2h1v1h-1zM11,2h1v1h-1zM12,2h1v1h-1zM13,2h1v1h-1zM14,2h1v1h-1zM16,2h1v1h-1zM19,2h1v1h-1zM22,2h1v1h-1zM24,2h1v1h-1zM25,2h1v1h-1zM26,2h1v1h-1zM28,2h1v1h-1zM0,3h1v1h-1zM2,3h1v1h-1zM3,3h1v1h-1zM4,3h1v1h-1zM6,3h1v1h-1zM9,3h1v1h-1zM12,3h1v1h-1zM13,3h1v1h-1zM14,3h1v1h-1zM15,3h1v1h-1zM22,3h1v1h-1zM24,3h1v1h-1zM25,3h1v1h-1zM26,3h1v1h-1zM28,3h1v1h-1zM0,4h1v1h-1zM2,4h1v1h-1zM3,4h1v1h-1zM4,4h1v1h-1zM6,4h1v1h-1zM8,4h1v1h-1zM9,4h1v1h-1zM10,4h1v1h-1zM11,4h1v1h-1zM12,4h1v1h-1zM14,4h1v1h-1zM17,4h1v1h-1zM18,4h1v1h-1zM19,4h1v1h-1zM22,4h1v1h-1zM24,4h1v1h-1zM25,4h1v1h-1zM26,4h1v1h-1zM28,4h1v1h-1zM0,5h1v1h-1zM6,5h1v1h-1zM9,5h1v1h-1zM10,5h1v1h-1zM11,5h1v1h-1zM12,5h1v1h-1zM13,5h1v1h-1zM18,5h1v1h-1zM19,5h1v1h-1zM20,5h1v1h-1zM22,5h1v1h-1zM28,5h1v1h-1zM0,6h1v1h-1zM1,6h1v1h-1zM2,6h1v1h-1zM3,6h1v1h-1zM4,6h1v1h-1zM5,6h1v1h-1zM6,6h1v1h-1zM8,6h1v1h-1zM10,6h1v1h-1zM12,6h1v1h-1zM14,6h1v1h-1zM16,6h1v1h-1zM18,6h1v1h-1zM20,6h1v1h-1zM22,6h1v1h-1zM23,6h1v1h-1zM24,6h1v1h-1zM25,6h1v1h-1zM26,6h1v1h-1zM27,6h1v1h-1zM28,6h1v1h-1zM9,7h1v1h-1zM11,7h1v1h-1zM13,7h1v1h-1zM14,7h1v1h-1zM16,7h1v1h-1zM17,7h1v1h-1zM18,7h1v1h-1zM0,8h1v1h-1zM2,8h1v1h-1zM4,8h1v1h-1zM6,8h1v1h-1zM9,8h1v1h-1zM11,8h1v1h-1zM12,8h1v1h-1zM14,8h1v1h-1zM15,8h1v1h-1zM17,8h1v1h-1zM20,8h1v1h-1zM24,8h1v1h-1zM27,8h1v1h-1zM2,9h1v1h-1zM3,9h1v1h-1zM7,9h1v1h-1zM9,9h1v1h-1zM12,9h1v1h-1zM14,9h1v1h-1zM15,9h1v1h-1zM17,9h1v1h-1zM20,9h1v1h-1zM22,9h1v1h-1zM25,9h1v1h-1zM28,9h1v1h-1zM0,10h1v1h-1zM1,10h1v1h-1zM2,10h1v1h-1zM3,10h1v1h-1zM6,10h1v1h-1zM8,10h1v1h-1zM9,10h1v1h-1zM13,10h1v1h-1zM20,10h1v1h-1zM21,10h1v1h-1zM22,10h1v1h-1zM26,10h1v1h-1zM27,10h1v1h-1zM28,10h1v1h-1zM1,11h1v1h-1zM8,11h1v1h-1zM9,11h1v1h-1zM10,11h1v1h-1zM11,11h1v1h-1zM12,11h1v1h-1zM15,11h1v1h-1zM17,11h1v1h-1zM20,11h1v1h-1zM24,11h1v1h-1zM27,11h1v1h-1zM0,12h1v1h-1zM1,12h1v1h-1zM4,12h1v1h-1zM5,12h1v1h-1zM6,12h1v1h-1zM8,12h1v1h-1zM9,12h1v1h-1zM10,12h1v1h-1zM16,12h1v1h-1zM17,12h1v1h-1zM19,12h1v1h-1zM20,12h1v1h-1zM21,12h1v1h-1zM22,12h1v1h-1zM25,12h1v1h-1zM27,12h1v1h-1zM28,12h1v1h-1zM1,13h1v1h-1zM2,13h1v1h-1zM3,13h1v1h-1zM4,13h1v1h-1zM12,13h1v1h-1zM13,13h1v1h-1zM15,13h1v1h-1zM16,13h1v1h-1zM22,13h1v1h-1zM23,13h1v1h-1zM25,13h1v1h-1zM28,13h1v1h-1zM0,14h1v1h-1zM4,14h1v1h-1zM6,14h1v1h-1zM8,14h1v1h-1zM9,14h1v1h-1zM10,14h1v1h-1zM14,14h1v1h-1zM15,14h1v1h-1zM16,14h1v1h-1zM17,14h1v1h-1zM22,14h1v1h-1zM23,14h1v1h-1zM25,14h1v1h-1zM27,14h1v1h-1zM28,14h1v1h-1zM1,15h1v1h-1zM2,15h1v1h-1zM12,15h1v1h-1zM13,15h1v1h-1zM14,15h1v1h-1zM16,15h1v1h-1zM17,15h1v1h-1zM18,15h1v1h-1zM19,15h1v1h-1zM20,15h1v1h-1zM22,15h1v1h-1zM25,15h1v1h-1zM27,15h1v1h-1zM0,16h1v1h-1zM2,16h1v1h-1zM4,16h1v1h-1zM6,16h1v1h-1zM7,16h1v1h-1zM9,16h1v1h-1zM10,16h1v1h-1zM11,16h1v1h-1zM14,16h1v1h-1zM15,16h1v1h-1zM16,16h1v1h-1zM17,16h1v1h-1zM19,16h1v1h-1zM20,16h1v1h-1zM21,16h1v1h-1zM22,16h1v1h-1zM23,16h1v1h-1zM25,16h1v1h-1zM27,16h1v1h-1zM28,16h1v1h-1zM1,17h1v1h-1zM3,17h1v1h-1zM4,17h1v1h-1zM5,17h1v1h-1zM7,17h1v1h-1zM8,17h1v1h-1zM9,17h1v1h-1zM11,17h1v1h-1zM14,17h1v1h-1zM15,17h1v1h-1zM17,17h1v1h-1zM18,17h1v1h-1zM20,17h1v1h-1zM21,17h1v1h-1zM22,17h1v1h-1zM25,17h1v1h-1zM26,17h1v1h-1zM28,17h1v1h-1zM0,18h1v1h-1zM2,18h1v1h-1zM4,18h1v1h-1zM6,18h1v1h-1zM7,18h1v1h-1zM9,18h1v1h-1zM11,18h1v1h-1zM13,18h1v1h-1zM16,18h1v1h-1zM17,18h1v1h-1zM20,18h1v1h-1zM21,18h1v1h-1zM22,18h1v1h-1zM23,18h1v1h-1zM27,18h1v1h-1zM28,18h1v1h-1zM1,19h1v1h-1zM3,19h1v1h-1zM7,19h1v1h-1zM9,19h1v1h-1zM12,19h1v1h-1zM15,19h1v1h-1zM16,19h1v1h-1zM17,19h1v1h-1zM18,19h1v1h-1zM21,19h1v1h-1zM25,19h1v1h-1zM27,19h1v1h-1zM0,20h1v1h-1zM2,20h1v1h-1zM3,20h1v1h-1zM5,20h1v1h-1zM6,20h1v1h-1zM7,20h1v1h-1zM8,20h1v1h-1zM9,20h1v1h-1zM10,20h1v1h-1zM12,20h1v1h-1zM16,20h1v1h-1zM17,20h1v1h-1zM20,20h1v1h-1zM21,20h1v1h-1zM22,20h1v1h-1zM23,20h1v1h-1zM24,20h1v1h-1zM8,21h1v1h-1zM9,21h1v1h-1zM10,21h1v1h-1zM12,21h1v1h-1zM13,21h1v1h-1zM16,21h1v1h-1zM20,21h1v1h-1zM24,21h1v1h-1zM26,21h1v1h-1zM27,21h1v1h-1zM28,21h1v1h-1zM0,22h1v1h-1zM1,22h1v1h-1zM2,22h1v1h-1zM3,22h1v1h-1zM4,22h1v1h-1zM5,22h1v1h-1zM6,22h1v1h-1zM9,22h1v1h-1zM14,22h1v1h-1zM17,22h1v1h-1zM19,22h1v1h-1zM20,22h1v1h-1zM22,22h1v1h-1zM24,22h1v1h-1zM25,22h1v1h-1zM27,22h1v1h-1zM28,22h1v1h-1zM0,23h1v1h-1zM6,23h1v1h-1zM12,23h1v1h-1zM13,23h1v1h-1zM14,23h1v1h-1zM15,23h1v1h-1zM17,23h1v1h-1zM20,23h1v1h-1zM24,23h1v1h-1zM25,23h1v1h-1zM27,23h1v1h-1zM0,24h1v1h-1zM2,24h1v1h-1zM3,24h1v1h-1zM4,24h1v1h-1zM6,24h1v1h-1zM8,24h1v1h-1zM10,24h1v1h-1zM11,24h1v1h-1zM14,24h1v1h-1zM16,24h1v1h-1zM17,24h1v1h-1zM20,24h1v1h-1zM21,24h1v1h-1zM22,24h1v1h-1zM23,24h1v1h-1zM24,24h1v1h-1zM28,24h1v1h-1zM0,25h1v1h-1zM2,25h1v1h-1zM3,25h1v1h-1zM4,25h1v1h-1zM6,25h1v1h-1zM9,25h1v1h-1zM10,25h1v1h-1zM13,25h1v1h-1zM14,25h1v1h-1zM16,25h1v1h-1zM24,25h1v1h-1zM26,25h1v1h-1zM27,25h1v1h-1zM28,25h1v1h-1zM0,26h1v1h-1zM2,26h1v1h-1zM3,26h1v1h-1zM4,26h1v1h-1zM6,26h1v1h-1zM8,26h1v1h-1zM9,26h1v1h-1zM10,26h1v1h-1zM11,26h1v1h-1zM13,26h1v1h-1zM23,26h1v1h-1zM24,26h1v1h-1zM25,26h1v1h-1zM28,26h1v1h-1zM0,27h1v1h-1zM6,27h1v1h-1zM10,27h1v1h-1zM13,27h1v1h-1zM16,27h1v1h-1zM17,27h1v1h-1zM19,27h1v1h-1zM20,27h1v1h-1zM24,27h1v1h-1zM27,27h1v1h-1zM0,28h1v1h-1zM1,28h1v1h-1zM2,28h1v1h-1zM3,28h1v1h-1zM4,28h1v1h-1zM5,28h1v1h-1zM6,28h1v1h-1zM8,28h1v1h-1zM9,28h1v1h-1zM10,28h1v1h-1zM11,28h1v1h-1zM12,28h1v1h-1zM13,28h1v1h-1zM14,28h1v1h-1zM15,28h1v1h-1zM16,28h1v1h-1zM17,28h1v1h-1zM19,28h1v1h-1zM20,28h1v1h-1zM23,28h1v1h-1zM24,28h1v1h-1zM25,28h1v1h-1zM27,28h1v1h-1zM28,28h1v1h-1z";
const CANONICAL_URL = "https://www.usdfirm.com/download";
const BRAND_NAME = "USDFirm";
const BADGE_LABEL = "USDF PROTOCOL";
const ACCENT = "#00DC6D";

const COPY = {
  zh: {
    back: "返回首页",
    langBtn: "EN",
    heroTitle: "USDFirm 稳定币协议与储备公示端",
    heroDesc: "美元稳定币 USDF 底层铸造与销毁协议、多签财资池及实时储备金透明度看板。一键添加到主屏幕随时查验。",
    qrHeading: "手机扫码直达安装",
    qrHint: "使用手机相机或微信扫一扫，直达官方安装页（仅识别当前官网域名）",
    copyBtn: "复制安装链接",
    copiedBtn: "已复制链接",
    installNow: "一键安装应用",
    launchHome: "打开网页版",
    platformTitle: "选择您的设备获取安装指引",
    tabs: { ios: "iOS iPhone", android: "Android 安卓", desktop: "桌面端 Chrome / Edge" },
    steps: {
      ios: [
        "请使用苹果自带 Safari 浏览器打开本页面（微信内请点右上角「···」选择在默认浏览器打开）。",
        "点击底部工具栏正中央的「分享」图标（带向上箭头的方框）。",
        "向下滑动菜单，选择「添加到主屏幕」并点击右上角「添加」，即可桌面一键启动。",
      ],
      android: [
        "建议使用 Chrome、Edge 或系统自带浏览器打开当前官方页面。",
        "点击上方「一键安装应用」，或在浏览器右上角菜单选择「安装应用 / 添加到主屏幕」。",
        "确认安装后，桌面将生成独立图标，享受无地址栏全屏丝滑体验。",
      ],
      desktop: [
        "在 Chrome 或 Edge 浏览器打开本页，点击上方「一键安装应用」。",
        "或直接点击浏览器地址栏右侧的「安装应用」小图标，即刻固定到 Mac / Windows 程序坞。",
        "也可以用手机直接扫描右侧官方二维码完成移动端安装。",
      ],
    },
    domainLabel: "官方认证域名",
    securityNote: "合规防火墙隔离声明：USDFirm 仅负责 USDF 稳定币协议与储备透明度公示，严格物理隔离于二级市场交易撮合与用户钱包托管。",
    androidNotice: "若当前浏览器未弹出自动安装框，请点浏览器右上角菜单选择「安装应用」或「添加到主屏幕」。",
  },
  en: {
    back: "Back to Home",
    langBtn: "中文",
    heroTitle: "USDFirm Stablecoin Protocol",
    heroDesc: "USDF dollar stablecoin mint/burn protocol, multi-sig treasury transparency, and live reserve attestations. Install cleanly as a standalone WebApp.",
    qrHeading: "Scan on Mobile to Install",
    qrHint: "Point your phone camera at this QR code to open the verified install page",
    copyBtn: "Copy Link",
    copiedBtn: "Link Copied",
    installNow: "Install App Now",
    launchHome: "Open Web App",
    platformTitle: "Select Your Device for Quick Setup",
    tabs: { ios: "iOS Safari", android: "Android", desktop: "Desktop Browser" },
    steps: {
      ios: [
        "Open this page in Apple Safari (if in an in-app browser, tap the top-right menu and choose Open in Safari).",
        "Tap the Share button (square with an upward arrow) at the bottom of Safari.",
        "Scroll down and tap 'Add to Home Screen', then tap 'Add' to launch fullscreen anytime.",
      ],
      android: [
        "Open this page in Chrome, Edge, or your device browser.",
        "Tap 'Install App Now' above, or open the browser menu and select 'Install app' / 'Add to Home screen'.",
        "Confirm installation to pin the standalone app icon directly to your home screen.",
      ],
      desktop: [
        "Click 'Install App Now' above in Chrome or Edge to launch in a dedicated app window.",
        "Or click the Install icon on the right side of the browser address bar.",
        "You can also scan the official QR code on the right with your mobile phone.",
      ],
    },
    domainLabel: "Verified Domain",
    securityNote: "Compliance Firewall: USDFirm handles exclusively USDF issuance protocol and reserve transparency, strictly isolated from exchange matching and consumer wallets.",
    androidNotice: "If your browser did not open the prompt automatically, choose 'Install app' or 'Add to Home screen' from the browser menu.",
  },
} as const;

export function DownloadClient({ onBack }: { onBack?: () => void }) {
  const [locale, setLocale] = useState<Locale>("zh");
  const [platform, setPlatform] = useState<PlatformTab>("ios");
  const [copied, setCopied] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showManualHint, setShowManualHint] = useState(false);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      const ua = navigator.userAgent || "";
      if (/Android/i.test(ua)) setPlatform("android");
      else if (/iPhone|iPad|iPod/i.test(ua)) setPlatform("ios");
      else setPlatform("desktop");
    }
    const onBeforeInstall = (ev: Event) => {
      ev.preventDefault();
      setInstallPrompt(ev as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const t = COPY[locale];

  const handleCopy = () => {
    setCopied(true);
    try {
      void navigator.clipboard?.writeText(CANONICAL_URL);
    } catch {
      // Clipboard API unavailable in non-HTTPS test context
    }
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleInstallClick = async () => {
    if (installPrompt) {
      try {
        await installPrompt.prompt();
        await installPrompt.userChoice;
        setInstallPrompt(null);
        return;
      } catch {
        // Fallback to manual setup guidance below
      }
    }
    setShowManualHint(true);
  };

  const handleBackClick = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.href = "/";
    }
  };

  return (
    <div
      className="min-h-screen bg-[#000000] text-white selection:bg-[#00DC6D]/25 selection:text-white pt-[max(env(safe-area-inset-top,0px),16px)] pb-28 [-webkit-tap-highlight-color:transparent]"
      style={{ overscrollBehavior: "none" }}
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-5">
        {/* Compact Top Bar */}
        <header className="flex items-center justify-between gap-3 py-2 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleBackClick}
              className="h-10 px-3 rounded-full bg-[#121214] hover:bg-[#1C1C1E] border border-white/10 text-xs font-semibold text-white/90 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 select-none transition-transform active:scale-95"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{t.back}</span>
            </button>
            <div className="hidden sm:flex items-center gap-2 min-w-0">
              <span className="text-sm font-bold tracking-tight text-white truncate">
                {BRAND_NAME}
              </span>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider whitespace-nowrap shrink-0 border border-white/10 bg-[#1C1C1E]"
                style={{ color: ACCENT }}
              >
                {BADGE_LABEL}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLocale((prev) => (prev === "zh" ? "en" : "zh"))}
            className="h-10 px-3.5 rounded-full bg-[#121214] hover:bg-[#1C1C1E] border border-white/10 text-xs font-semibold text-white/90 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 select-none transition-transform active:scale-95"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: ACCENT }} />
            <span>{t.langBtn}</span>
          </button>
        </header>

        {/* Main Card Grid: Mobile 1-col, Desktop 2-col */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
          <div className="md:col-span-7 rounded-3xl bg-[#121214] border border-white/10 p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1C1C1E] border border-white/10 text-[11px] font-semibold whitespace-nowrap shrink-0" style={{ color: ACCENT }}>
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{BRAND_NAME} · {BADGE_LABEL}</span>
              </div>

              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight text-white">
                {t.heroTitle}
              </h1>

              <p className="text-sm sm:text-base text-white/65 leading-relaxed">
                {t.heroDesc}
              </p>
            </div>

            <div className="space-y-3">
              {/* Max 2 buttons side-by-side on mobile */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="h-12 px-4 rounded-2xl font-bold text-sm text-[#090A0F] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 select-none transition-transform active:scale-[0.98]"
                  style={{ backgroundColor: ACCENT }}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>{t.installNow}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopy}
                  className="h-12 px-4 rounded-2xl bg-[#1C1C1E] hover:bg-white/10 border border-white/10 font-semibold text-sm text-white inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 select-none transition-transform active:scale-[0.98]"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 shrink-0 text-[#00DC6D]" />
                      <span>{t.copiedBtn}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 shrink-0" />
                      <span>{t.copyBtn}</span>
                    </>
                  )}
                </button>
              </div>

              {showManualHint && (
                <div className="rounded-2xl bg-[#1C1C1E] border border-white/10 px-4 py-3 text-xs text-white/75 leading-relaxed">
                  {t.androidNotice}
                </div>
              )}

              <a
                href="/"
                className="w-full h-11 rounded-2xl bg-transparent hover:bg-[#1C1C1E] border border-white/10 text-xs font-semibold text-white/75 hover:text-white inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 select-none transition-colors"
              >
                <span>{t.launchHome}</span>
              </a>
            </div>
          </div>

          {/* Real Scannable QR Code Card */}
          <div className="md:col-span-5 rounded-3xl bg-[#121214] border border-white/10 p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-4">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/70 whitespace-nowrap shrink-0">
              <QrCode className="w-4 h-4 shrink-0" style={{ color: ACCENT }} />
              <span>{t.qrHeading}</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white shadow-xl">
              <svg
                viewBox={`0 0 ${QR_SIZE} ${QR_SIZE}`}
                className="w-44 h-44 sm:w-48 sm:h-48 text-[#090A0F]"
                role="img"
                aria-label={`${BRAND_NAME} Download QR`}
                shapeRendering="crispEdges"
              >
                <rect width={QR_SIZE} height={QR_SIZE} fill="#FFFFFF" />
                <path d={QR_PATH} fill="#090A0F" />
              </svg>
            </div>

            <div className="space-y-1 max-w-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                {t.domainLabel}
              </div>
              <div className="text-xs font-mono text-white/85 break-all">
                {CANONICAL_URL}
              </div>
              <p className="text-[11px] text-white/50 leading-relaxed pt-1">
                {t.qrHint}
              </p>
            </div>
          </div>
        </section>

        {/* Device Specific Instructions */}
        <section className="rounded-3xl bg-[#121214] border border-white/10 p-5 sm:p-7 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="text-base sm:text-lg font-bold text-white">
              {t.platformTitle}
            </h2>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              {(["ios", "android", "desktop"] as const).map((tabId) => {
                const active = platform === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setPlatform(tabId)}
                    className={`h-9 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 select-none border transition-colors ${
                      active
                        ? "bg-white text-[#090A0F] border-white"
                        : "bg-[#1C1C1E] text-white/70 border-white/10 hover:text-white"
                    }`}
                  >
                    {tabId === "desktop" ? (
                      <Monitor className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{t.tabs[tabId]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <ol className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {t.steps[platform].map((step, idx) => (
              <li
                key={idx}
                className="rounded-2xl bg-[#1C1C1E] border border-white/10 p-4 space-y-2"
              >
                <div
                  className="w-6 h-6 rounded-full text-xs font-bold text-[#090A0F] inline-flex items-center justify-center"
                  style={{ backgroundColor: ACCENT }}
                >
                  {idx + 1}
                </div>
                <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
                  {step}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {/* Compliance / Runtime Footer Notice */}
        <footer className="rounded-2xl bg-[#121214] border border-white/10 px-4 py-3.5 flex items-start gap-2.5 text-xs text-white/60 leading-relaxed">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: ACCENT }} />
          <span>{t.securityNote}</span>
        </footer>
      </div>
    </div>
  );
}

export default DownloadClient;
