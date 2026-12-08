export type OverlayPresentationMode = 'sheet' | 'modal';

export const DEFAULT_MOBILE_BREAKPOINT_PX = 768;

/**
 * Detects desktop native shells (Electron, Tauri, NW.js, macOS/Windows desktop wrappers).
 * Desktop clients MUST always render overlays as centered modals, never mobile bottom drawers.
 */
export function isDesktopClientRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
    __TAURI_IPC__?: unknown;
    electron?: unknown;
    electronAPI?: unknown;
    ipcRenderer?: unknown;
    nw?: unknown;
    process?: { type?: string; versions?: { electron?: string; nw?: string } };
  };

  if (
    typeof document !== 'undefined' &&
    (document.documentElement?.dataset?.smClient === 'desktop' ||
      document.documentElement?.dataset?.platform === 'desktop')
  ) {
    return true;
  }

  if (
    Boolean(win.__TAURI__) ||
    Boolean(win.__TAURI_INTERNALS__) ||
    Boolean(win.__TAURI_IPC__) ||
    Boolean(win.electron) ||
    Boolean(win.electronAPI) ||
    Boolean(win.ipcRenderer) ||
    Boolean(win.nw) ||
    Boolean(win.process?.versions?.electron) ||
    Boolean(win.process?.versions?.nw)
  ) {
    return true;
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /Electron\/|Tauri\/|NW\.js|ShineMightDesktop|SofaYesDesktop/i.test(ua);
}

/**
 * Detects native mobile App shells (Capacitor iOS/Android, native WKWebView / Android WebView).
 * Mobile Apps render bottom drawers (sheets) with 120Hz spring physics.
 */
export function isMobileNativeAppRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (isDesktopClientRuntime()) return false;

  if (
    typeof document !== 'undefined' &&
    (document.documentElement?.dataset?.smClient === 'app' ||
      document.documentElement?.dataset?.platform === 'ios' ||
      document.documentElement?.dataset?.platform === 'android')
  ) {
    return true;
  }

  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
    webkit?: {
      messageHandlers?: Record<string, unknown>;
    };
    SofaYesNativeBridge?: unknown;
    SofaYesNativePhotos?: unknown;
    AndroidBridge?: unknown;
    ReactNativeWebView?: unknown;
  };

  const cap = win.Capacitor;
  if (cap?.isNativePlatform?.()) {
    const plat =
      typeof cap.getPlatform === 'function' ? String(cap.getPlatform()).toLowerCase() : '';
    if (plat === 'ios' || plat === 'android' || !plat) {
      return true;
    }
  }

  if (
    Boolean(win.SofaYesNativeBridge) ||
    Boolean(win.SofaYesNativePhotos) ||
    Boolean(win.AndroidBridge) ||
    Boolean(win.ReactNativeWebView) ||
    Boolean(win.webkit?.messageHandlers?.SofaYesNative)
  ) {
    return true;
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /SofaYesApp|ShineMightApp/i.test(ua);
}

/**
 * Matrix-wide presentation rule:
 * - Desktop Client (Electron/Tauri/desktop wrapper) -> ALWAYS 'modal'
 * - Mobile Native App (Capacitor iOS/Android / native WebView) -> ALWAYS 'sheet'
 * - Web Browser: < 768px (Mobile H5) -> 'sheet'; >= 768px (Desktop Web) -> 'modal'
 */
export function detectOverlayPresentationMode(
  breakpointPx: number = DEFAULT_MOBILE_BREAKPOINT_PX,
): OverlayPresentationMode {
  if (typeof window === 'undefined') return 'modal';
  if (isDesktopClientRuntime()) return 'modal';
  if (isMobileNativeAppRuntime()) return 'sheet';
  return window.innerWidth < breakpointPx ? 'sheet' : 'modal';
}

/**
 * Computes mobile sheet snap geometry guaranteeing:
 * - Every snap's visible height fits strictly within (vh - 24px) safe top clearance
 * - Zero bottom overflow / zero footer clipping at ANY snap point (including initialSnap = 0)
 */
export function computeSheetGeometry(sortedSnaps: number[], viewportHeight: number) {
  const vh = Math.max(240, Math.round(viewportHeight || 844));
  const maxAllowedH = Math.max(220, vh - 24);
  const maxSnap = sortedSnaps[sortedSnaps.length - 1] ?? 0.6;
  const sheetMaxH = Math.min(maxAllowedH, Math.round(vh * maxSnap));
  const offsets = sortedSnaps.map((frac) => {
    const snapH = Math.min(maxAllowedH, Math.round(vh * frac));
    return Math.max(0, sheetMaxH - snapH);
  });
  const lowestSnapY = offsets[0] ?? 0;
  const minSnapHeight = Math.max(180, sheetMaxH - lowestSnapY);
  return {
    vh,
    maxAllowedH,
    sheetMaxH,
    offsets,
    lowestSnapY,
    minSnapHeight,
  };
}
