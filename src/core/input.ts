/** Keyboard input. Actions are polled (analog-ish) plus edge-triggered events. */

export type Action = 'throttle' | 'brake' | 'leanBack' | 'leanForward';

const KEYMAP: Record<string, Action> = {
  KeyW: 'throttle',
  ArrowUp: 'throttle',
  KeyS: 'brake',
  ArrowDown: 'brake',
  KeyA: 'leanBack',
  ArrowLeft: 'leanBack',
  KeyD: 'leanForward',
  ArrowRight: 'leanForward',
};

export class Input {
  private held = new Set<string>();
  private pressedThisFrame = new Set<string>();
  private releasedThisFrame = new Set<string>();
  /** 0..1 smoothing so keyboard input does not snap. */
  private values: Record<Action, number> = {
    throttle: 0,
    brake: 0,
    leanBack: 0,
    leanForward: 0,
  };
  enabled = true;

  attach(target: Window | HTMLElement = window) {
    target.addEventListener('keydown', (e) => this.onDown(e as KeyboardEvent));
    target.addEventListener('keyup', (e) => this.onUp(e as KeyboardEvent));
    target.addEventListener('blur', () => this.held.clear());
  }

  private onDown(e: KeyboardEvent) {
    if (e.repeat) return;
    // Keep browser shortcuts (devtools, reload) usable.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    if (KEYMAP[code] || code === 'Space' || code === 'Escape' || code === 'KeyR' || code === 'Enter') {
      e.preventDefault();
    }
    if (!this.held.has(code)) this.pressedThisFrame.add(code);
    this.held.add(code);
  }

  private onUp(e: KeyboardEvent) {
    this.held.delete(e.code);
    this.releasedThisFrame.add(e.code);
  }

  wasPressed(code: string): boolean {
    return this.pressedThisFrame.has(code);
  }

  /** Call once per frame after reading. */
  endFrame() {
    this.pressedThisFrame.clear();
    this.releasedThisFrame.clear();
  }

  update(dt: number) {
    const target = (a: Action) => (this.enabled && (this.held.has(a === 'throttle' ? 'KeyW' : a === 'brake' ? 'KeyS' : a === 'leanBack' ? 'KeyA' : 'KeyD') || this.held.has(altKeyFor(a))) ? 1 : 0);
    const rate = 12;
    for (const a of Object.keys(this.values) as Action[]) {
      const t = target(a);
      const v = this.values[a];
      this.values[a] = t > v ? Math.min(t, v + rate * dt) : Math.max(t, v - rate * dt);
    }
  }

  get throttle(): number {
    return this.values.throttle;
  }
  get brake(): number {
    return this.values.brake;
  }
  /** -1 = lean back (lift the front), +1 = lean forward. */
  get lean(): number {
    return this.values.leanForward - this.values.leanBack;
  }

  clear() {
    this.held.clear();
    for (const a of Object.keys(this.values) as Action[]) this.values[a] = 0;
  }
}

function altKeyFor(a: Action): string {
  switch (a) {
    case 'throttle':
      return 'ArrowUp';
    case 'brake':
      return 'ArrowDown';
    case 'leanBack':
      return 'ArrowLeft';
    default:
      return 'ArrowRight';
  }
}
