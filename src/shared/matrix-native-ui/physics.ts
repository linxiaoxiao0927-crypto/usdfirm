export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass?: number;
  restSpeed?: number;
  restDelta?: number;
  /** When true, stops strictly at target with zero overshoot. */
  clamp?: boolean;
}

export const MATRIX_SPRINGS = {
  snappy: {
    stiffness: 460,
    damping: 36,
    mass: 0.9,
    restSpeed: 0.5,
    restDelta: 0.25,
    clamp: false,
  },
  sheet: {
    stiffness: 380,
    damping: 38,
    mass: 1,
    restSpeed: 0.5,
    restDelta: 0.4,
    clamp: false,
  },
  lightboxOpen: {
    stiffness: 360,
    damping: 36,
    mass: 1,
    restSpeed: 0.4,
    restDelta: 0.002,
    clamp: false,
  },
  lightboxReturn: {
    stiffness: 420,
    damping: 44,
    mass: 1,
    restSpeed: 0.4,
    restDelta: 0.002,
    clamp: true,
  },
} as const satisfies Record<string, SpringConfig>;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function rubberband(offset: number, dimension: number, constant = 0.55): number {
  const safeDim = Math.max(1, Math.abs(dimension));
  const abs = Math.abs(offset);
  const damped = (abs * constant * safeDim) / (abs * constant + safeDim);
  return offset < 0 ? -damped : damped;
}

export interface CoverCropBox {
  scale0: number;
  cropX: number;
  cropY: number;
}

/**
 * Computes uniform scale + symmetric clip-path inset (in fullscreen container px)
 * so an uncropped image box (fullW x fullH) shrinks into (thumbW x thumbH) matching
 * CSS `object-cover` center crop with zero aspect-ratio distortion.
 */
export function computeCoverCropBox(
  thumbW: number,
  thumbH: number,
  fullW: number,
  fullH: number,
): CoverCropBox {
  const tw = Math.max(1, thumbW);
  const th = Math.max(1, thumbH);
  const fw = Math.max(1, fullW);
  const fh = Math.max(1, fullH);

  const scale0 = Math.max(tw / fw, th / fh);
  const visibleW = tw / scale0;
  const visibleH = th / scale0;

  return {
    scale0,
    cropX: Math.max(0, (fw - visibleW) / 2),
    cropY: Math.max(0, (fh - visibleH) / 2),
  };
}

interface PointerSample {
  x: number;
  y: number;
  t: number;
}

const MAX_SAMPLES = 8;
const WINDOW_MS = 100;

export class VelocityTracker {
  private samples: PointerSample[] = [];

  reset(): void {
    this.samples = [];
  }

  addSample(x: number, y: number, t: number = nowMs()): void {
    this.samples.push({ x, y, t });
    const cutoff = t - WINDOW_MS;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length > MAX_SAMPLES) {
      this.samples.splice(0, this.samples.length - MAX_SAMPLES);
    }
  }

  getVelocity(now: number = nowMs()): { vx: number; vy: number } {
    if (this.samples.length < 2) {
      return { vx: 0, vy: 0 };
    }
    const latest = this.samples[this.samples.length - 1];
    if (now - latest.t > 90) {
      return { vx: 0, vy: 0 };
    }
    let first = this.samples[0];
    for (let i = this.samples.length - 2; i >= 0; i--) {
      first = this.samples[i];
      if (latest.t - first.t >= 18) break;
    }
    const dtSec = Math.max(0.008, (latest.t - first.t) / 1000);
    return {
      vx: (latest.x - first.x) / dtSec,
      vy: (latest.y - first.y) / dtSec,
    };
  }
}

export type SpringSubscriber = (value: number, velocity: number) => void;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function scheduleFrame(cb: (t: number) => void): { id: number; isTimeout: boolean } {
  if (typeof requestAnimationFrame === 'function') {
    return { id: requestAnimationFrame(cb), isTimeout: false };
  }
  const id = setTimeout(() => cb(nowMs()), 16) as unknown as number;
  return { id, isTimeout: true };
}

function cancelFrame(handle: { id: number; isTimeout: boolean } | null): void {
  if (!handle) return;
  if (handle.isTimeout) {
    clearTimeout(handle.id);
  } else if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(handle.id);
  }
}

export class SpringValue {
  private current: number;
  private velocity = 0;
  private target: number;
  private frame: { id: number; isTimeout: boolean } | null = null;
  private subscribers = new Set<SpringSubscriber>();
  private runToken = 0;

  constructor(initial: number) {
    this.current = initial;
    this.target = initial;
  }

  get(): number {
    return this.current;
  }

  getVelocity(): number {
    return this.velocity;
  }

  subscribe(fn: SpringSubscriber): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  private emit(): void {
    for (const fn of this.subscribers) {
      fn(this.current, this.velocity);
    }
  }

  set(value: number, resetVelocity = true): void {
    this.stop();
    this.current = value;
    this.target = value;
    if (resetVelocity) {
      this.velocity = 0;
    }
    this.emit();
  }

  stop(): void {
    this.runToken++;
    cancelFrame(this.frame);
    this.frame = null;
  }

  destroy(): void {
    this.stop();
    this.subscribers.clear();
  }

  animateTo(
    target: number,
    config: SpringConfig,
    initialVelocity?: number,
    onRest?: () => void,
  ): void {
    this.runToken++;
    const token = this.runToken;
    cancelFrame(this.frame);
    this.frame = null;

    this.target = target;
    if (initialVelocity !== undefined) {
      this.velocity = initialVelocity;
    }

    const mass = Math.max(0.1, config.mass ?? 1);
    const restSpeed = config.restSpeed ?? 0.5;
    const restDelta = config.restDelta ?? 0.5;
    const clampOvershoot = Boolean(config.clamp);

    if (
      Math.abs(this.target - this.current) <= restDelta &&
      Math.abs(this.velocity) <= restSpeed
    ) {
      this.current = this.target;
      this.velocity = 0;
      this.emit();
      onRest?.();
      return;
    }

    let lastTime = nowMs();

    const step = (now: number) => {
      if (token !== this.runToken) return;

      const dtTotal = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.032);
      lastTime = now;

      const subSteps = Math.max(1, Math.ceil(dtTotal / 0.004));
      const dt = dtTotal / subSteps;

      let settled = false;
      for (let i = 0; i < subSteps; i++) {
        const prev = this.current;
        const displacement = prev - this.target;
        const springForce = -config.stiffness * displacement;
        const dampingForce = -config.damping * this.velocity;
        const accel = (springForce + dampingForce) / mass;

        this.velocity += accel * dt;
        const next = prev + this.velocity * dt;

        if (clampOvershoot && (prev - this.target) * (next - this.target) <= 0) {
          this.current = this.target;
          this.velocity = 0;
          settled = true;
          break;
        }
        this.current = next;
      }

      if (
        !settled &&
        Math.abs(this.target - this.current) <= restDelta &&
        Math.abs(this.velocity) <= restSpeed
      ) {
        this.current = this.target;
        this.velocity = 0;
        settled = true;
      }

      this.emit();

      if (settled) {
        this.frame = null;
        onRest?.();
        return;
      }

      this.frame = scheduleFrame(step);
    };

    this.frame = scheduleFrame(step);
  }
}
