"use client";

import React, { useEffect, useRef } from 'react';
import { SpringValue, VelocityTracker, clamp } from './physics';

export interface SpringSwipeBackOptions {
  enabled?: boolean;
  onBack: () => void;
  edgeWidthPx?: number;
  allowFullSurface?: boolean;
  thresholdRatio?: number;
  velocityThresholdPx?: number;
}

const COMMIT_SPRING = {
  stiffness: 420,
  damping: 34,
  mass: 0.85,
  clamp: true,
  restDelta: 2,
  restSpeed: 8,
} as const;

const CANCEL_SPRING = {
  stiffness: 460,
  damping: 40,
  mass: 0.85,
  clamp: false,
  restDelta: 0.5,
  restSpeed: 1.0,
} as const;

function shouldIgnoreSwipeTarget(target: EventTarget | null, root: HTMLElement | null, relX: number): boolean {
  let cur = target instanceof HTMLElement ? target : null;
  while (cur && cur !== root) {
    const tag = cur.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || cur.isContentEditable) {
      return true;
    }
    if (cur.getAttribute('role') === 'slider' || cur.getAttribute('data-no-swipe-back') === 'true') {
      return true;
    }
    if (relX > 24 && cur.scrollWidth > cur.clientWidth + 4 && cur.scrollLeft > 2) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function triggerHapticSelection(): void {
  try {
    const wk = (window as unknown as {
      webkit?: { messageHandlers?: { sofayesHaptic?: { postMessage: (p: any) => void } } };
    }).webkit;
    if (wk?.messageHandlers?.sofayesHaptic) {
      wk.messageHandlers.sofayesHaptic.postMessage({ style: 'selection' });
      return;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(8);
    }
  } catch {
    // Ignore unsupported haptic bridges.
  }
}

export function useSpringSwipeBack<T extends HTMLElement = HTMLDivElement>({
  enabled = true,
  onBack,
  edgeWidthPx = 48,
  allowFullSurface = false,
  thresholdRatio = 0.28,
  velocityThresholdPx = 420,
}: SpringSwipeBackOptions) {
  const containerRef = useRef<T | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const springRef = useRef<SpringValue | null>(null);
  const velocityRef = useRef<VelocityTracker>(new VelocityTracker());
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const gestureRef = useRef<{
    active: boolean;
    locked: boolean;
    startX: number;
    startY: number;
    baseOffsetX: number;
    lastX: number;
    width: number;
    hapticFired: boolean;
  }>({
    active: false,
    locked: false,
    startX: 0,
    startY: 0,
    baseOffsetX: 0,
    lastX: 0,
    width: 375,
    hapticFired: false,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !enabled) return;

    const applyTransform = (x: number, width: number) => {
      const cx = clamp(x, 0, width);
      const progress = clamp(cx / Math.max(1, width), 0, 1);
      el.style.transition = 'none';
      el.style.transform = `translate3d(${cx}px, 0, 0)`;
      el.style.boxShadow =
        cx > 1 ? `-16px 0 40px rgba(0, 0, 0, ${(0.55 * (1 - progress * 0.45)).toFixed(3)})` : '';
      if (backdropRef.current) {
        backdropRef.current.style.opacity = String((0.45 * (1 - progress)).toFixed(3));
      }
    };

    const startGesture = (clientX: number, clientY: number, target: EventTarget | null) => {
      const rect = el.getBoundingClientRect();
      const relX = clientX - rect.left;
      if (!allowFullSurface && (relX < 0 || relX > edgeWidthPx)) return;
      if (shouldIgnoreSwipeTarget(target, el, relX)) return;

      const curX = springRef.current ? springRef.current.get() : 0;
      springRef.current?.destroy();
      springRef.current = null;
      velocityRef.current.reset();
      velocityRef.current.addSample(clientX, clientY);

      gestureRef.current = {
        active: true,
        locked: curX > 1,
        startX: clientX,
        startY: clientY,
        baseOffsetX: curX,
        lastX: clientX,
        width: rect.width || window.innerWidth || 375,
        hapticFired: curX / Math.max(1, rect.width || 375) >= thresholdRatio,
      };
    };

    const moveGesture = (clientX: number, clientY: number, ev: Event) => {
      const g = gestureRef.current;
      if (!g.active) return;
      velocityRef.current.addSample(clientX, clientY);
      const dx = g.baseOffsetX + (clientX - g.startX);
      const dy = clientY - g.startY;
      g.lastX = clientX;

      if (!g.locked) {
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
          g.active = false;
          return;
        }
        if (dx > 8 && dx > Math.abs(dy) * 1.1) {
          g.locked = true;
          el.style.willChange = 'transform';
        } else {
          return;
        }
      }

      if (ev.cancelable) ev.preventDefault();
      const cx = clamp(dx, 0, g.width);
      applyTransform(cx, g.width);
      const progress = cx / Math.max(1, g.width);
      if (progress >= thresholdRatio && !g.hapticFired) {
        g.hapticFired = true;
        triggerHapticSelection();
      } else if (progress < thresholdRatio - 0.06 && g.hapticFired) {
        g.hapticFired = false;
      }
    };

    const endGesture = () => {
      const g = gestureRef.current;
      if (!g.active) return;
      g.active = false;
      if (!g.locked) return;

      const curX = clamp(g.baseOffsetX + (g.lastX - g.startX), 0, g.width);
      const { vx } = velocityRef.current.getVelocity();
      const shouldCommit = curX >= Math.min(96, g.width * thresholdRatio) || (curX > 24 && vx >= velocityThresholdPx);

      const spring = new SpringValue(curX);
      springRef.current = spring;
      spring.subscribe((x) => applyTransform(x, g.width));

      if (shouldCommit) {
        spring.animateTo(g.width, COMMIT_SPRING, Math.max(0, vx), () => {
          if (springRef.current === spring) {
            springRef.current.destroy();
            springRef.current = null;
          }
          onBackRef.current();
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (el.isConnected) {
                el.style.transition = '';
                el.style.transform = '';
                el.style.boxShadow = '';
                el.style.willChange = '';
              }
            });
          });
        });
      } else {
        spring.animateTo(0, CANCEL_SPRING, vx, () => {
          if (springRef.current === spring) {
            springRef.current.destroy();
            springRef.current = null;
          }
          el.style.transition = '';
          el.style.transform = '';
          el.style.boxShadow = '';
          el.style.willChange = '';
        });
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) startGesture(e.touches[0].clientX, e.touches[0].clientY, e.target);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) moveGesture(e.touches[0].clientX, e.touches[0].clientY, e);
    };
    const onTouchEnd = () => endGesture();
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button === 0) startGesture(e.clientX, e.clientY, e.target);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') moveGesture(e.clientX, e.clientY, e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') endGesture();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });

    return () => {
      springRef.current?.destroy();
      springRef.current = null;
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [enabled, edgeWidthPx, allowFullSurface, thresholdRatio, velocityThresholdPx]);

  return { containerRef, backdropRef };
}

export interface InteractiveSwipeBackProps {
  enabled?: boolean;
  onBack: () => void;
  edgeWidthPx?: number;
  allowFullSurface?: boolean;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
  children: React.ReactNode;
}

export function InteractiveSwipeBack({
  enabled = true,
  onBack,
  edgeWidthPx = 48,
  allowFullSurface = false,
  className,
  style,
  testId,
  children,
}: InteractiveSwipeBackProps) {
  const { containerRef } = useSpringSwipeBack<HTMLDivElement>({
    enabled,
    onBack,
    edgeWidthPx,
    allowFullSurface,
  });

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      data-ios-subpage="true"
      className={className}
      style={{
        willChange: 'transform',
        ...style,
      }}
    >
      {children}
    </div>
  );
}
