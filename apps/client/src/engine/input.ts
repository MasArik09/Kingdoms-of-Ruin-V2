export interface InputSnapshot {
  moveX: number;
  moveZ: number;
  dashHeld: boolean;
  dashPressed: boolean;
  interactPressed: boolean;
  attackHeld: boolean;
  attackPressed: boolean;
}

const DASH_CODES = new Set(['Space', 'ShiftLeft', 'ShiftRight']);
const FORM_INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function isFormInputTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  return FORM_INPUT_TAGS.has(target.tagName) || target.isContentEditable;
}

export class InputTracker {
  private readonly heldKeys = new Set<string>();
  private mousePrimaryHeld = false;
  private dashQueued = false;
  private interactQueued = false;
  private attackQueued = false;
  private disposed = false;

  constructor() {
    globalThis.addEventListener('keydown', this.handleKeyDown);
    globalThis.addEventListener('keyup', this.handleKeyUp);
    globalThis.addEventListener('mousedown', this.handleMouseDown);
    globalThis.addEventListener('mouseup', this.handleMouseUp);
    globalThis.addEventListener('blur', this.clearAll);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  consumeSnapshot(): InputSnapshot {
    const rawX =
      (this.isAnyHeld('KeyD', 'ArrowRight') ? 1 : 0) -
      (this.isAnyHeld('KeyA', 'ArrowLeft') ? 1 : 0);
    const rawZ =
      (this.isAnyHeld('KeyS', 'ArrowDown') ? 1 : 0) -
      (this.isAnyHeld('KeyW', 'ArrowUp') ? 1 : 0);

    let moveX = rawX;
    let moveZ = rawZ;
    if (rawX !== 0 && rawZ !== 0) {
      const invSqrt2 = Math.SQRT1_2;
      moveX *= invSqrt2;
      moveZ *= invSqrt2;
    }

    const snapshot: InputSnapshot = {
      moveX,
      moveZ,
      dashHeld: this.isAnyHeld('Space', 'ShiftLeft', 'ShiftRight'),
      dashPressed: this.dashQueued,
      interactPressed: this.interactQueued,
      attackHeld: this.mousePrimaryHeld || this.heldKeys.has('KeyJ'),
      attackPressed: this.attackQueued,
    };

    return snapshot;
  }

  consumeInteractPressed(): boolean {
    if (!this.interactQueued) {
      return false;
    }
    this.interactQueued = false;
    return true;
  }

  consumeAttackPressed(): boolean {
    if (!this.attackQueued) {
      return false;
    }
    this.attackQueued = false;
    return true;
  }

  consumeDashPressed(): boolean {
    if (!this.dashQueued) {
      return false;
    }
    this.dashQueued = false;
    return true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    globalThis.removeEventListener('keydown', this.handleKeyDown);
    globalThis.removeEventListener('keyup', this.handleKeyUp);
    globalThis.removeEventListener('mousedown', this.handleMouseDown);
    globalThis.removeEventListener('mouseup', this.handleMouseUp);
    globalThis.removeEventListener('blur', this.clearAll);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.clearAll();
  }

  private isAnyHeld(...codes: string[]): boolean {
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code !== undefined && this.heldKeys.has(code)) {
        return true;
      }
    }
    return false;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed || isFormInputTarget(event.target)) {
      return;
    }
    const wasHeld = this.heldKeys.has(event.code);
    this.heldKeys.add(event.code);

    if (!wasHeld) {
      if (DASH_CODES.has(event.code)) {
        this.dashQueued = true;
      } else if (event.code === 'KeyE') {
        this.interactQueued = true;
      } else if (event.code === 'KeyJ') {
        this.attackQueued = true;
      }
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (isFormInputTarget(event.target)) {
      return;
    }
    this.heldKeys.delete(event.code);
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (this.disposed || event.button !== 0 || isFormInputTarget(event.target)) {
      return;
    }
    if (!this.mousePrimaryHeld) {
      this.attackQueued = true;
    }
    this.mousePrimaryHeld = true;
  };

  private readonly handleMouseUp = (event: MouseEvent): void => {
    if (event.button === 0) {
      this.mousePrimaryHeld = false;
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.clearAll();
    }
  };

  private readonly clearAll = (): void => {
    this.heldKeys.clear();
    this.mousePrimaryHeld = false;
    this.dashQueued = false;
    this.interactQueued = false;
    this.attackQueued = false;
  };
}
