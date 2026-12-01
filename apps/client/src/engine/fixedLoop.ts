export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DELTA = 0.1;

export interface FixedLoopCallbacks {
  onFixedUpdate: (dt: number) => void;
  onRender: (alpha: number) => void;
}

export class FixedLoop {
  private readonly callbacks: FixedLoopCallbacks;
  private rafId: number | null = null;
  private running = false;
  private lastTimestampMs = 0;
  private accumulator = 0;

  constructor(callbacks: FixedLoopCallbacks) {
    this.callbacks = callbacks;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.accumulator = 0;
    this.lastTimestampMs = performance.now();
    this.rafId = globalThis.requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    if (this.rafId !== null) {
      globalThis.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.running) {
      return;
    }

    const rawDeltaSec = Math.max(0, (nowMs - this.lastTimestampMs) * 0.001);
    this.lastTimestampMs = nowMs;

    const clampedDelta = Math.min(rawDeltaSec, MAX_FRAME_DELTA);
    this.accumulator += clampedDelta;

    while (this.accumulator >= FIXED_DT) {
      this.callbacks.onFixedUpdate(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }

    const alpha = Math.min(Math.max(this.accumulator / FIXED_DT, 0), 0.999999);
    this.callbacks.onRender(alpha);

    this.rafId = globalThis.requestAnimationFrame(this.tick);
  };
}
