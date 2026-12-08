"use client";

import { useEffect, useLayoutEffect, useState } from 'react';
import {
  DEFAULT_MOBILE_BREAKPOINT_PX,
  computeSheetGeometry,
  detectOverlayPresentationMode,
  isDesktopClientRuntime,
  isMobileNativeAppRuntime,
  type OverlayPresentationMode,
} from './overlayMode';

export {
  DEFAULT_MOBILE_BREAKPOINT_PX,
  computeSheetGeometry,
  detectOverlayPresentationMode,
  isDesktopClientRuntime,
  isMobileNativeAppRuntime,
  type OverlayPresentationMode,
};

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function useOverlayPresentationMode(
  override: 'auto' | OverlayPresentationMode = 'auto',
  breakpointPx: number = DEFAULT_MOBILE_BREAKPOINT_PX,
): OverlayPresentationMode {
  const [mode, setMode] = useState<OverlayPresentationMode>(() => {
    if (override !== 'auto') return override;
    return detectOverlayPresentationMode(breakpointPx);
  });

  useIsomorphicLayoutEffect(() => {
    if (override !== 'auto') {
      setMode(override);
      return;
    }
    const sync = () => {
      const next = detectOverlayPresentationMode(breakpointPx);
      setMode((prev) => (prev === next ? prev : next));
    };
    sync();

    window.addEventListener('resize', sync);
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(`(max-width: ${breakpointPx - 1}px)`)
        : null;
    if (mq) {
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', sync);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(sync);
      }
    }
    return () => {
      window.removeEventListener('resize', sync);
      if (mq) {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', sync);
        } else if (typeof mq.removeListener === 'function') {
          mq.removeListener(sync);
        }
      }
    };
  }, [override, breakpointPx]);

  return override !== 'auto' ? override : mode;
}
