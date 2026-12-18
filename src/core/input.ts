// Keyboard / mouse / gamepad input mapped to logical Actions. Owned by the captain.
import type { Action, InputState } from './contract';
import { ACTIONS, FIXED_DT } from './contract';
import type { Vec2 } from './math';

const KEYMAP: Record<string, Action> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  Space: 'jump',
  ShiftLeft: 'dodge',
  ShiftRight: 'dodge',
  KeyL: 'dodge',
  KeyJ: 'attack',
  KeyK: 'throw',
  KeyC: 'sneak',
  ControlLeft: 'sneak',
  ControlRight: 'sneak',
  Escape: 'pause',
  KeyP: 'pause',
  F1: 'debug',
};

// Standard gamepad mapping button indices.
const PADMAP: Partial<Record<number, Action>> = {
  0: 'jump',
  1: 'dodge',
  2: 'attack',
  3: 'throw',
  4: 'sneak',
  6: 'sneak',
  7: 'attack',
  5: 'dodge',
  9: 'pause',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};

const rec = <T>(v: T): Record<Action, T> => Object.fromEntries(ACTIONS.map((a) => [a, v])) as Record<Action, T>;

/**
 * Collects raw device input continuously; `sample()` is called once per FIXED simulation step and
 * returns an InputState whose pressed/released edges are valid for exactly that step
 * (edges that happen between steps are never lost).
 */
export class Input {
  private raw = rec(false); // keyboard+mouse
  private latchedPress = rec(false);
  private latchedRelease = rec(false);
  private prevDown = rec(false);
  private held = rec(0);
  private mouseScreen: Vec2 | null = null;
  private mouseTime = -Infinity;
  private padDown = rec(false);
  private padAxis: Vec2 = { x: 0, y: 0 };
  private padAim: Vec2 | null = null;
  private disposers: (() => void)[] = [];
  /** Convert screen (CSS px relative to canvas) to world. Set by the owner of the camera. */
  screenToWorld: (p: Vec2) => Vec2 = (p) => p;

  constructor(private target: HTMLElement | Window = window, canvas?: HTMLCanvasElement) {
    const kd = (e: KeyboardEvent) => {
      const a = KEYMAP[e.code];
      if (!a) return;
      e.preventDefault();
      if (!this.raw[a]) this.latchedPress[a] = true;
      this.raw[a] = true;
    };
    const ku = (e: KeyboardEvent) => {
      const a = KEYMAP[e.code];
      if (!a) return;
      e.preventDefault();
      if (this.raw[a]) this.latchedRelease[a] = true;
      this.raw[a] = false;
    };
    const blur = () => {
      for (const a of ACTIONS) {
        if (this.raw[a]) this.latchedRelease[a] = true;
        this.raw[a] = false;
      }
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    this.disposers.push(
      () => window.removeEventListener('keydown', kd),
      () => window.removeEventListener('keyup', ku),
      () => window.removeEventListener('blur', blur),
    );
    if (canvas) {
      const mm = (e: MouseEvent) => {
        const r = canvas.getBoundingClientRect();
        this.mouseScreen = { x: e.clientX - r.left, y: e.clientY - r.top };
        this.mouseTime = performance.now();
      };
      const md = (e: MouseEvent) => {
        mm(e);
        const a: Action | null = e.button === 0 ? 'attack' : e.button === 2 ? 'throw' : null;
        if (!a) return;
        e.preventDefault();
        if (!this.raw[a]) this.latchedPress[a] = true;
        this.raw[a] = true;
      };
      const mu = (e: MouseEvent) => {
        const a: Action | null = e.button === 0 ? 'attack' : e.button === 2 ? 'throw' : null;
        if (!a) return;
        if (this.raw[a]) this.latchedRelease[a] = true;
        this.raw[a] = false;
      };
      const cm = (e: Event) => e.preventDefault();
      canvas.addEventListener('mousemove', mm);
      canvas.addEventListener('mousedown', md);
      window.addEventListener('mouseup', mu);
      canvas.addEventListener('contextmenu', cm);
      this.disposers.push(
        () => canvas.removeEventListener('mousemove', mm),
        () => canvas.removeEventListener('mousedown', md),
        () => window.removeEventListener('mouseup', mu),
        () => canvas.removeEventListener('contextmenu', cm),
      );
    }
    void this.target;
  }

  private pollPad(): void {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && Array.from(pads).find((p) => p && p.connected);
    for (const a of ACTIONS) this.padDown[a] = false;
    this.padAxis = { x: 0, y: 0 };
    this.padAim = null;
    if (!pad) return;
    for (const [idx, a] of Object.entries(PADMAP)) {
      const b = pad.buttons[Number(idx)];
      if (b && (b.pressed || b.value > 0.5)) this.padDown[a as Action] = true;
    }
    const dz = (v: number) => (Math.abs(v) < 0.2 ? 0 : v);
    this.padAxis = { x: dz(pad.axes[0] ?? 0), y: dz(pad.axes[1] ?? 0) };
    if (this.padAxis.x < -0.5) this.padDown.left = true;
    if (this.padAxis.x > 0.5) this.padDown.right = true;
    if (this.padAxis.y < -0.5) this.padDown.up = true;
    if (this.padAxis.y > 0.5) this.padDown.down = true;
    const ax = dz(pad.axes[2] ?? 0);
    const ay = dz(pad.axes[3] ?? 0);
    if (Math.hypot(ax, ay) > 0.4) {
      const l = Math.hypot(ax, ay);
      this.padAim = { x: ax / l, y: ay / l };
    }
  }

  /** Call once per fixed simulation step. */
  sample(dt = FIXED_DT): InputState {
    this.pollPad();
    const down = rec(false);
    const pressed = rec(false);
    const released = rec(false);
    for (const a of ACTIONS) {
      const d = this.raw[a] || this.padDown[a];
      down[a] = d;
      pressed[a] = this.latchedPress[a] || (d && !this.prevDown[a]);
      released[a] = this.latchedRelease[a] || (!d && this.prevDown[a]);
      // a press+release inside one step still reads as pressed this step and released next step
      if (pressed[a] && released[a] && !d) {
        released[a] = false;
        this.latchedRelease[a] = true;
        this.latchedPress[a] = false;
        down[a] = true; // treat as held for this one step
        this.prevDown[a] = true;
        this.held[a] += dt;
        continue;
      }
      this.latchedPress[a] = false;
      this.latchedRelease[a] = false;
      this.prevDown[a] = d;
      this.held[a] = d ? this.held[a] + dt : 0;
    }
    const kx = (down.right ? 1 : 0) - (down.left ? 1 : 0);
    const ky = (down.down ? 1 : 0) - (down.up ? 1 : 0);
    const axis = Math.abs(this.padAxis.x) > Math.abs(kx) || Math.abs(this.padAxis.y) > Math.abs(ky) ? { ...this.padAxis } : { x: kx, y: ky };
    const mouseFresh = this.mouseScreen && performance.now() - this.mouseTime < 2000;
    return {
      down,
      pressed,
      released,
      held: { ...this.held },
      axis,
      aimWorld: mouseFresh && this.mouseScreen ? this.screenToWorld(this.mouseScreen) : null,
      aimDir: this.padAim,
    };
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
  }
}

/** An all-false InputState (for tests, AI-driven actors, scripted demos). */
export function emptyInput(): InputState {
  return { down: rec(false), pressed: rec(false), released: rec(false), held: rec(0), axis: { x: 0, y: 0 }, aimWorld: null, aimDir: null };
}

/** Scripted input for unit tests / demos: build an InputState from a set of held actions + edges. */
export function scriptedInput(down: Action[] = [], pressed: Action[] = [], released: Action[] = []): InputState {
  const s = emptyInput();
  for (const a of down) {
    s.down[a] = true;
    s.held[a] = FIXED_DT;
  }
  for (const a of pressed) {
    s.pressed[a] = true;
    s.down[a] = true;
  }
  for (const a of released) s.released[a] = true;
  s.axis = { x: (s.down.right ? 1 : 0) - (s.down.left ? 1 : 0), y: (s.down.down ? 1 : 0) - (s.down.up ? 1 : 0) };
  return s;
}
