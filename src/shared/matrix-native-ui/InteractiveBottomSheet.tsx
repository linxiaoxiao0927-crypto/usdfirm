"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MATRIX_SPRINGS,
  SpringValue,
  VelocityTracker,
  clamp,
  lerp,
  rubberband,
  type SpringConfig,
} from './physics';
import {
  computeSheetGeometry,
  useOverlayPresentationMode,
  type OverlayPresentationMode,
} from './platformMode';

export { computeSheetGeometry };

export interface InteractiveBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Viewport height fractions in (0, 1], e.g. [0.55, 0.9]. Applies in mobile/app sheet mode. */
  snapPoints?: number[];
  initialSnap?: number;
  onSnapChange?: (snapIndex: number) => void;
  maxBlurPx?: number;
  maxWidth?: number;
  /**
   * Presentation override:
   * - 'auto' (default): bottom drawer on H5 (<768px) & Mobile App; centered modal dialog on Desktop Web & Desktop Client.
   * - 'modal': force centered modal dialog.
   * - 'sheet': force bottom drawer.
   */
  presentation?: 'auto' | OverlayPresentationMode;
  testId?: string;
  closeButtonTestId?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const SHEET_OPEN_SPRING: SpringConfig = {
  stiffness: 520,
  damping: 38,
  mass: 0.85,
  restSpeed: 4,
  restDelta: 0.8,
  clamp: true,
};

const SHEET_EXIT_SPRING: SpringConfig = {
  stiffness: 520,
  damping: 40,
  mass: 0.8,
  restSpeed: 8,
  restDelta: 1.5,
  clamp: true,
};

const MODAL_OPEN_SPRING: SpringConfig = {
  stiffness: 480,
  damping: 38,
  mass: 0.85,
  restSpeed: 0.02,
  restDelta: 0.004,
  clamp: true,
};

const MODAL_EXIT_SPRING: SpringConfig = {
  stiffness: 540,
  damping: 42,
  mass: 0.8,
  restSpeed: 0.02,
  restDelta: 0.004,
  clamp: true,
};

function getLiveViewportHeight(): number {
  if (typeof window === 'undefined') return 844;
  const vv = window.visualViewport?.height;
  const ih = window.innerHeight;
  if (typeof vv === 'number' && vv > 120) {
    return Math.round(vv);
  }
  return ih > 0 ? Math.round(ih) : 844;
}

export function InteractiveBottomSheet({
  open,
  onClose,
  title,
  subtitle,
  snapPoints = [0.55, 0.9],
  initialSnap = 0,
  onSnapChange,
  maxBlurPx = 16,
  maxWidth = 520,
  presentation = 'auto',
  testId,
  closeButtonTestId,
  children,
  footer,
}: InteractiveBottomSheetProps) {
  const presentationMode = useOverlayPresentationMode(presentation);
  const isModal = presentationMode === 'modal';

  const [rendered, setRendered] = useState(open);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.body : null,
  );
  const [closeAriaLabel, setCloseAriaLabel] = useState<string>('关闭');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const springRef = useRef<SpringValue | null>(null);
  const unsubSpringRef = useRef<(() => void) | null>(null);
  const velocityRef = useRef<VelocityTracker>(new VelocityTracker());
  const closingRef = useRef<boolean>(false);
  const notifiedCloseRef = useRef<boolean>(false);
  const closeTimeoutRef = useRef<number | null>(null);
  const lastSheetHeightRef = useRef<number>(-1);
  const activeSnapIdxRef = useRef<number>(initialSnap);
  const enterLockRef = useRef<{ height: number; targetY: number } | null>(null);
  const openRef = useRef<boolean>(open);
  openRef.current = open;
  const isModalRef = useRef<boolean>(isModal);
  isModalRef.current = isModal;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const finishCloseRef = useRef<() => void>(() => {});

  const sortedSnaps = useMemo(() => {
    const clean = snapPoints
      .map((s) => clamp(s, 0.25, 0.96))
      .sort((a, b) => a - b);
    return clean.length > 0 ? clean : [0.6];
  }, [snapPoints]);

  const getGeometry = () => computeSheetGeometry(sortedSnaps, getLiveViewportHeight());

  const gestureRef = useRef<{
    active: boolean;
    pointerId: number;
    startY: number;
    startSheetY: number;
    fromBody: boolean;
    draggingSheet: boolean;
  }>({
    active: false,
    pointerId: -1,
    startY: 0,
    startSheetY: 0,
    fromBody: false,
    draggingSheet: false,
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      setPortalTarget((prev) => prev ?? document.body);
      const syncLang = () => {
        const lang = (document.documentElement.lang || '').toLowerCase();
        setCloseAriaLabel(lang.startsWith('en') ? 'Close' : '关闭');
      };
      syncLang();
      const observer = new MutationObserver(syncLang);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['lang'],
      });
      return () => observer.disconnect();
    }
  }, []);

  const clearCloseTimer = () => {
    if (closeTimeoutRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  };

  const notifyParentClosed = () => {
    if (notifiedCloseRef.current) return;
    notifiedCloseRef.current = true;
    onCloseRef.current();
  };

  const finishClose = () => {
    clearCloseTimer();
    if (!closingRef.current) return;
    closingRef.current = false;
    enterLockRef.current = null;
    unsubSpringRef.current?.();
    unsubSpringRef.current = null;
    springRef.current?.stop();
    setRendered(false);
    notifyParentClosed();
  };
  finishCloseRef.current = finishClose;

  const applyBackdropStyle = (openness: number, maxOpacity: number) => {
    const backdrop = backdropRef.current;
    if (!backdrop) return;
    const clamped = clamp(openness, 0, 1);
    backdrop.style.opacity = String(clamped * maxOpacity);
    if (maxBlurPx > 0) {
      const blur = Math.round(clamped * Math.min(maxBlurPx, 12));
      const filterVal = blur > 0 ? `blur(${blur}px)` : 'none';
      backdrop.style.backdropFilter = filterVal;
      (backdrop.style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter =
        filterVal;
    }
  };

  const syncModalDomForProgress = (progress: number) => {
    const sheet = sheetRef.current;
    const p = clamp(progress, 0, 1.08);
    if (sheet) {
      const scale = lerp(0.95, 1, p);
      const ty = lerp(14, 0, p);
      sheet.style.height = 'auto';
      sheet.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      sheet.style.opacity = String(clamp(p, 0, 1));
    }
    applyBackdropStyle(p, 0.64);
    if (closingRef.current && p <= 0.015) {
      finishCloseRef.current();
    }
  };

  /**
   * Mobile / App bottom-sheet geometry driver:
   * - For y <= lowestSnapY (any visible snap height), adjusts height directly to exact visible viewport height
   *   with translateY = 0 so ZERO content and ZERO footer pixels are ever pushed below the bottom of the screen.
   * - For y > lowestSnapY (dismiss drag / slide-out) or enter slide-in, holds constant height and uses pure GPU translate3d.
   */
  const syncSheetDomForY = (
    y: number,
    geom: ReturnType<typeof computeSheetGeometry>,
  ) => {
    const sheet = sheetRef.current;
    const { sheetMaxH, lowestSnapY, minSnapHeight, maxAllowedH } = geom;

    if (sheet) {
      sheet.style.opacity = '1';
      const enterLock = enterLockRef.current;
      if (enterLock) {
        if (lastSheetHeightRef.current !== enterLock.height) {
          sheet.style.height = `${enterLock.height}px`;
          lastSheetHeightRef.current = enterLock.height;
        }
        const slideY = Math.max(0, Math.round((y - enterLock.targetY) * 100) / 100);
        sheet.style.transform = `translate3d(0, ${slideY}px, 0)`;
      } else if (y <= lowestSnapY) {
        const visibleHeight = clamp(Math.round(sheetMaxH - y), minSnapHeight, maxAllowedH);
        if (lastSheetHeightRef.current !== visibleHeight) {
          sheet.style.height = `${visibleHeight}px`;
          lastSheetHeightRef.current = visibleHeight;
        }
        sheet.style.transform = 'translate3d(0, 0px, 0)';
      } else {
        if (lastSheetHeightRef.current !== minSnapHeight) {
          sheet.style.height = `${minSnapHeight}px`;
          lastSheetHeightRef.current = minSnapHeight;
        }
        const translateY = Math.round((y - lowestSnapY) * 100) / 100;
        sheet.style.transform = `translate3d(0, ${translateY}px, 0)`;
      }
    }

    const denom = Math.max(1, sheetMaxH - lowestSnapY);
    const openness = clamp(1 - (y - lowestSnapY) / denom, 0, 1);
    applyBackdropStyle(openness, 0.72);
    if (closingRef.current && (y >= sheetMaxH - 1 || openness <= 0.01)) {
      finishCloseRef.current();
    }
  };

  const animateClose = (releaseVy = 0) => {
    if (closingRef.current) return;
    closingRef.current = true;
    enterLockRef.current = null;
    gestureRef.current.active = false;
    gestureRef.current.draggingSheet = false;

    if (containerRef.current) {
      containerRef.current.style.pointerEvents = 'none';
      containerRef.current.setAttribute('data-closing', 'true');
    }

    notifyParentClosed();

    clearCloseTimer();
    if (typeof window !== 'undefined') {
      closeTimeoutRef.current = window.setTimeout(() => {
        finishCloseRef.current();
      }, 360);
    }

    if (isModalRef.current) {
      if (!springRef.current) {
        springRef.current = new SpringValue(1);
      }
      const spring = springRef.current;
      unsubSpringRef.current?.();
      unsubSpringRef.current = spring.subscribe((p) => syncModalDomForProgress(p));
      spring.animateTo(0, MODAL_EXIT_SPRING, 0, () => {
        finishCloseRef.current();
      });
      return;
    }

    const geom = getGeometry();
    if (!springRef.current) {
      springRef.current = new SpringValue(geom.lowestSnapY);
    }
    const spring = springRef.current;
    unsubSpringRef.current?.();
    unsubSpringRef.current = spring.subscribe((y) => syncSheetDomForY(y, geom));
    spring.animateTo(geom.sheetMaxH, SHEET_EXIT_SPRING, releaseVy, () => {
      finishCloseRef.current();
    });
  };

  useLayoutEffect(() => {
    if (open) {
      clearCloseTimer();
      closingRef.current = false;
      notifiedCloseRef.current = false;
      if (containerRef.current) {
        containerRef.current.style.pointerEvents = 'auto';
        containerRef.current.removeAttribute('data-closing');
      }
      setRendered(true);
    } else if (rendered && !closingRef.current) {
      animateClose(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Open animation & seamless re-layout when switching between modal <-> sheet
  useLayoutEffect(() => {
    if (!rendered || !open || !portalTarget) return;

    lastSheetHeightRef.current = -1;
    enterLockRef.current = null;
    if (containerRef.current) {
      containerRef.current.style.pointerEvents = 'auto';
      containerRef.current.removeAttribute('data-closing');
    }

    unsubSpringRef.current?.();
    springRef.current?.destroy();

    if (isModal) {
      const spring = new SpringValue(0);
      springRef.current = spring;
      unsubSpringRef.current = spring.subscribe((p) => syncModalDomForProgress(p));
      syncModalDomForProgress(0);
      const rafId = requestAnimationFrame(() => {
        if (!closingRef.current && openRef.current && isModalRef.current) {
          spring.animateTo(1, MODAL_OPEN_SPRING, 0);
        }
      });
      return () => cancelAnimationFrame(rafId);
    }

    const geom = getGeometry();
    const safeIdx = clamp(initialSnap, 0, geom.offsets.length - 1);
    activeSnapIdxRef.current = safeIdx;
    const targetY = geom.offsets[safeIdx] ?? 0;
    const targetHeight = clamp(
      Math.round(geom.sheetMaxH - targetY),
      geom.minSnapHeight,
      geom.maxAllowedH,
    );
    enterLockRef.current = { height: targetHeight, targetY };

    const spring = new SpringValue(geom.sheetMaxH);
    springRef.current = spring;
    unsubSpringRef.current = spring.subscribe((y) => syncSheetDomForY(y, geom));
    syncSheetDomForY(geom.sheetMaxH, geom);

    const rafId = requestAnimationFrame(() => {
      if (!closingRef.current && openRef.current && !isModalRef.current) {
        spring.animateTo(targetY, SHEET_OPEN_SPRING, 0, () => {
          enterLockRef.current = null;
          syncSheetDomForY(targetY, getGeometry());
        });
      }
    });
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered, open, portalTarget, isModal]);

  // Keep mobile sheet height synced on viewport resize / keyboard open-close / orientation flip
  useEffect(() => {
    if (!rendered || !open || isModal || typeof window === 'undefined') return;
    const handleViewportResize = () => {
      if (closingRef.current || gestureRef.current.active || isModalRef.current) return;
      enterLockRef.current = null;
      lastSheetHeightRef.current = -1;
      const geom = getGeometry();
      const idx = clamp(activeSnapIdxRef.current, 0, geom.offsets.length - 1);
      const targetY = geom.offsets[idx] ?? 0;
      if (springRef.current) {
        unsubSpringRef.current?.();
        unsubSpringRef.current = springRef.current.subscribe((y) =>
          syncSheetDomForY(y, geom),
        );
        springRef.current.set(targetY, true);
      } else {
        syncSheetDomForY(targetY, geom);
      }
    };

    window.addEventListener('resize', handleViewportResize);
    window.visualViewport?.addEventListener('resize', handleViewportResize);
    return () => {
      window.removeEventListener('resize', handleViewportResize);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered, open, isModal, sortedSnaps]);

  useEffect(() => {
    if (!rendered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (closingRef.current) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        animateClose(0);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
      unsubSpringRef.current?.();
      springRef.current?.destroy();
    };
  }, []);

  if (!portalTarget || !rendered) {
    return null;
  }

  const beginDrag = (clientY: number, pointerId: number, fromBody: boolean) => {
    if (isModal || closingRef.current) return;
    enterLockRef.current = null;
    const currentY = springRef.current?.get() ?? 0;
    springRef.current?.stop();
    velocityRef.current.reset();
    velocityRef.current.addSample(0, clientY);

    gestureRef.current = {
      active: true,
      pointerId,
      startY: clientY,
      startSheetY: currentY,
      fromBody,
      draggingSheet: !fromBody,
    };
  };

  const moveDrag = (clientY: number, pointerId: number) => {
    if (isModal) return;
    const g = gestureRef.current;
    if (!g.active || g.pointerId !== pointerId || closingRef.current) return;

    const dy = clientY - g.startY;
    velocityRef.current.addSample(0, clientY);

    if (g.fromBody && !g.draggingSheet) {
      const scrollTop = bodyRef.current?.scrollTop ?? 0;
      if (scrollTop <= 0 && dy > 6) {
        g.draggingSheet = true;
        g.startY = clientY;
        g.startSheetY = springRef.current?.get() ?? 0;
      } else {
        return;
      }
    }

    const geom = getGeometry();
    const rawY = g.startSheetY + (clientY - g.startY);
    const nextY = rawY < 0 ? -rubberband(-rawY, geom.sheetMaxH * 0.25, 0.35) : rawY;

    if (!springRef.current) {
      springRef.current = new SpringValue(nextY);
    }
    unsubSpringRef.current?.();
    unsubSpringRef.current = springRef.current.subscribe((y) => syncSheetDomForY(y, geom));
    springRef.current.set(nextY, true);
  };

  const endDrag = (pointerId: number) => {
    if (isModal) return;
    const g = gestureRef.current;
    if (!g.active || g.pointerId !== pointerId) return;
    g.active = false;
    if (!g.draggingSheet || closingRef.current) return;

    const { vy } = velocityRef.current.getVelocity();
    const currentY = springRef.current?.get() ?? 0;
    const geom = getGeometry();
    const projectedY = currentY + vy * 0.16;

    const shouldDismiss =
      (currentY >= geom.lowestSnapY - 8 && vy > 650) ||
      vy > 1250 ||
      projectedY > geom.lowestSnapY + geom.vh * sortedSnaps[0] * 0.42;

    if (shouldDismiss) {
      animateClose(vy);
      return;
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    geom.offsets.forEach((offset, idx) => {
      const dist = Math.abs(projectedY - offset);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });

    activeSnapIdxRef.current = bestIdx;
    const targetY = geom.offsets[bestIdx] ?? 0;
    onSnapChange?.(bestIdx);
    if (springRef.current) {
      unsubSpringRef.current?.();
      unsubSpringRef.current = springRef.current.subscribe((y) => syncSheetDomForY(y, geom));
      springRef.current.animateTo(targetY, MATRIX_SPRINGS.sheet, vy);
    }
  };

  return createPortal(
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      data-matrix-sheet="true"
      data-matrix-presentation={presentationMode}
      data-ios-bottom-sheet-overlay={isModal ? undefined : 'true'}
      data-closing={closingRef.current ? 'true' : undefined}
      data-testid={testId}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9900,
        overscrollBehavior: 'none',
        display: 'flex',
        justifyContent: 'center',
        alignItems: isModal ? 'center' : 'flex-end',
        padding: isModal ? '24px 16px' : 0,
        pointerEvents: closingRef.current ? 'none' : 'auto',
      }}
    >
      <div
        ref={backdropRef}
        onClick={() => animateClose(0)}
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: '#000000',
          opacity: 0,
          willChange: 'opacity',
        }}
      />

      <div
        ref={sheetRef}
        onClick={(e) => e.stopPropagation()}
        style={
          isModal
            ? {
                position: 'relative',
                width: '100%',
                maxWidth: `min(${maxWidth}px, calc(100vw - 32px))`,
                height: 'auto',
                maxHeight: 'min(86dvh, calc(100vh - 48px))',
                backgroundColor: 'var(--bg-secondary, #121214)',
                color: 'var(--text-primary, #ffffff)',
                border: '1px solid var(--border-color, rgba(255, 255, 255, 0.12))',
                borderRadius: '24px',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                overscrollBehavior: 'none',
                willChange: 'transform, opacity',
                boxShadow: 'var(--glass-shadow, 0 28px 80px rgba(0, 0, 0, 0.48))',
              }
            : {
                position: 'relative',
                width: '100%',
                maxWidth: `${maxWidth}px`,
                backgroundColor: 'var(--bg-secondary, #121214)',
                color: 'var(--text-primary, #ffffff)',
                borderTop: '1px solid var(--border-color, rgba(255, 255, 255, 0.12))',
                borderLeft: '1px solid var(--border-color, rgba(255, 255, 255, 0.12))',
                borderRight: '1px solid var(--border-color, rgba(255, 255, 255, 0.12))',
                borderTopLeftRadius: '24px',
                borderTopRightRadius: '24px',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                overscrollBehavior: 'none',
                willChange: 'transform',
                boxShadow: 'var(--glass-shadow, 0 -20px 60px rgba(0, 0, 0, 0.32))',
              }
        }
      >
        <div
          onPointerDown={
            isModal
              ? undefined
              : (e) => {
                  if (
                    e.target instanceof HTMLElement &&
                    e.target.closest('button, a, input, select, textarea, [data-no-sheet-drag]')
                  ) {
                    return;
                  }
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  beginDrag(e.clientY, e.pointerId, false);
                }
          }
          onPointerMove={isModal ? undefined : (e) => moveDrag(e.clientY, e.pointerId)}
          onPointerUp={
            isModal
              ? undefined
              : (e) => {
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // Ignore already-released pointer.
                  }
                  endDrag(e.pointerId);
                }
          }
          onPointerCancel={isModal ? undefined : (e) => endDrag(e.pointerId)}
          style={{
            touchAction: isModal ? 'auto' : 'none',
            paddingTop: isModal ? '18px' : '10px',
            paddingBottom: isModal ? '14px' : '12px',
            paddingLeft: isModal ? '20px' : '18px',
            paddingRight: isModal ? '20px' : '18px',
            backgroundColor: 'var(--bg-secondary, #121214)',
            borderBottom: '1px solid var(--border-color, rgba(255, 255, 255, 0.10))',
            flexShrink: 0,
            cursor: isModal ? 'default' : 'grab',
          }}
        >
          {!isModal && (
            <div
              data-matrix-sheet-grabber="true"
              style={{
                width: '40px',
                height: '4px',
                borderRadius: '9999px',
                backgroundColor: 'color-mix(in oklab, var(--text-secondary, #9ca3af) 45%, transparent)',
                margin: '0 auto 12px',
              }}
            />
          )}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              {title && (
                <div
                  style={{
                    fontSize: isModal ? '16px' : '15px',
                    fontWeight: 800,
                    color: 'var(--text-primary, #ffffff)',
                    lineHeight: 1.3,
                  }}
                >
                  {title}
                </div>
              )}
              {subtitle && (
                <div
                  style={{
                    fontSize: isModal ? '12px' : '11px',
                    color: 'var(--text-secondary, #9ca3af)',
                    marginTop: '2px',
                  }}
                >
                  {subtitle}
                </div>
              )}
            </div>
            <button
              type="button"
              data-testid={closeButtonTestId}
              data-no-sheet-drag="true"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                animateClose(0);
              }}
              aria-label={closeAriaLabel}
              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/80"
              style={{
                width: '40px',
                height: '40px',
                minWidth: '40px',
                minHeight: '40px',
                borderRadius: '9999px',
                backgroundColor: 'var(--bg-tertiary, #1C1C1E)',
                border: '1px solid var(--border-color, rgba(255, 255, 255, 0.12))',
                color: 'var(--text-primary, #ffffff)',
                fontSize: '18px',
                lineHeight: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                cursor: 'pointer',
                touchAction: 'manipulation',
              }}
            >
              ×
            </button>
          </div>
        </div>

        <div
          ref={bodyRef}
          data-matrix-sheet-body="true"
          data-matrix-no-scrollbar={isModal ? undefined : '1'}
          onPointerDown={
            isModal
              ? undefined
              : (e) => {
                  if (e.button !== 0) return;
                  beginDrag(e.clientY, e.pointerId, true);
                }
          }
          onPointerMove={isModal ? undefined : (e) => moveDrag(e.clientY, e.pointerId)}
          onPointerUp={isModal ? undefined : (e) => endDrag(e.pointerId)}
          onPointerCancel={isModal ? undefined : (e) => endDrag(e.pointerId)}
          style={{
            flex: isModal ? '1 1 auto' : '1 1 0%',
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
            padding: isModal ? '18px 20px' : '16px 18px',
            paddingBottom: isModal
              ? footer
                ? '18px'
                : '22px'
              : footer
                ? '16px'
                : 'max(env(safe-area-inset-bottom, 0px), 28px)',
          }}
        >
          {children}
        </div>

        {footer && (
          <div
            data-matrix-sheet-footer="true"
            style={{
              flexShrink: 0,
              padding: isModal ? '14px 20px' : '12px 18px',
              paddingBottom: isModal
                ? '14px'
                : 'max(env(safe-area-inset-bottom, 0px), 16px)',
              backgroundColor: 'var(--bg-secondary, #121214)',
              borderTop: '1px solid var(--border-color, rgba(255, 255, 255, 0.10))',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    portalTarget,
  );
}
