// Keyboard / mouse (pointer lock) / gamepad input mapped to logical Actions. Owned by the captain.
import type { Action, InputState } from './contract';
import { ACTIONS, FIXED_DT } from './contract';
import type { Vec2, Vec3 } from './math';

// LEFT-HAND ONLY keyboard bindings (the right hand is on the mouse). See contract.ts CONTROL RULE.
const KEYMAP: Record<string, Action> = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ArrowUp: 'forward', // arrows kept only as a convenience for keyboard-only testing
  ArrowDown: 'back',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Space: 'jump',
  ShiftLeft: 'dodge',
  KeyE: 'throw', // shuriken (user: "Maybe e is shuriken"); auto-aims at the nearest eligible enemy
  // assassinate = attack (left click) when the assassination prompt shows; no separate key (user)
  ControlLeft: 'sneak', // hold
  // KeyC toggles sneak (see TOGGLES) — tap once instead of holding a key while steering
  KeyQ: 'lock',
  KeyX: 'ability1', // Berserk (Bandit King's ability)
  KeyR: 'ability2', // Fire (Dragon Empress's ability)
  KeyF: 'ability3', // Phase (Hollow Ronin's ability)
  KeyV: 'drink', // hold, beside an open well
  Tab: 'pause',
  KeyP: 'pause',
  Escape: 'pause',
  F1: 'debug',
};

/** Keys that TOGGLE an action instead of holding it. Pressing dodge / sprint / jump clears a sneak toggle. */
const TOGGLES: Record<string, Action> = { KeyC: 'sneak' };
const CLEARS_SNEAK_TOGGLE: Action[] = ['jump'];

// Standard gamepad mapping button indices.
const PADMAP: Partial<Record<number, Action>> = {
  0: 'jump',
  1: 'dodge',
  2: 'interact',
  3: 'throw',
  4: 'sneak',
  5: 'heavy', // RB: the heavy stroke (B still dodges)
  6: 'sneak',
  7: 'attack',
  8: 'drink', // View / Back, held
  9: 'pause',
  10: 'sprint',
  11: 'lock',
  12: 'forward',
  13: 'back',
  14: 'left',
  15: 'right',
};

const rec = <T>(v: T): Record<Action, T> => Object.fromEntries(ACTIONS.map((a) => [a, v])) as Record<Action, T>;

/** What Input needs from the camera to fill the camera fields of InputState. */
export interface CameraSource {
  yaw: number;
  pitch: number;
  position: Vec3;
  forward(): Vec3;
}

/**
 * Collects raw device input continuously; `sample()` is called once per FIXED simulation step and returns an
 * InputState whose pressed/released edges are valid for exactly that step. Mouse movement is accumulated as look
 * deltas (`takeLook()`), consumed by the camera every rendered frame. Clicking the canvas captures the pointer.
 */
export class Input {
  private raw = rec(false);
  private latchedPress = rec(false);
  private latchedRelease = rec(false);
  private prevDown = rec(false);
  private held = rec(0);
  private padDown = rec(false);
  private padMove: Vec2 = { x: 0, y: 0 };
  private padLook: Vec2 = { x: 0, y: 0 };
  /** Virtual (touch) controls: set by the on-screen joystick / buttons layer (src/ui/touch). */
  private touchDown = rec(false);
  /** Mouse buttons held (attack / throw / lock), merged with keys in refresh(). */
  private mouseHeld = rec(false);
  private touchMove: Vec2 = { x: 0, y: 0 };
  /** Where the stick pointed when a push of it dodged: the dodge goes there, also if the thumb has turned or lifted by the next step. */
  private touchDodgeMove?: Vec2;
  /** The on-screen stick was pushed since the last step, even if it is back at rest by now (`sample().moved`). */
  private touchMoved = false;
  private lookAcc: Vec2 = { x: 0, y: 0 };
  /** Keyboard keys currently held, per action (KEYMAP). */
  private keyHeld: Record<Action, boolean> = rec(false);
  /** Toggled actions (TOGGLES, e.g. C = sneak). */
  private toggled: Record<Action, boolean> = rec(false);
  private wheelAcc = 0;
  private disposers: (() => void)[] = [];
  camera: CameraSource | null = null;
  /** Capture the pointer on canvas click (default true). */
  pointerLock = true;
  /** sim-independent clock (ms) of the last mouse/stick look input — the camera auto-follows when it is stale. */
  lastLookAt = -Infinity;
  /** performance.now() of the last failed pointer-lock request (browsers refuse re-locking for ~1 s after Esc). */
  private lockFailedAt = -Infinity;

  constructor(canvas?: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(window, 'keydown', (e) => {
      const t = TOGGLES[e.code];
      if (t) {
        e.preventDefault();
        if (!e.repeat) this.setToggle(t, !this.toggled[t]);
        return;
      }
      const a = KEYMAP[e.code];
      if (!a) return;
      if (e.code === 'Escape' && this.locked()) return; // Esc releases the pointer first
      e.preventDefault();
      // a held pause key is ONE press: its auto-repeat must not toggle the menu again (e.g. Esc's first keydown spent
      // on releasing the pointer, then a repeat arriving as if new: Sol, #418)
      if (a === 'pause' && e.repeat) return;
      if (CLEARS_SNEAK_TOGGLE.includes(a)) this.setToggle('sneak', false);
      this.keyHeld[a] = true;
      this.refresh(a);
    });
    on(window, 'keyup', (e) => {
      if (TOGGLES[e.code]) return;
      const a = KEYMAP[e.code];
      if (!a) return;
      e.preventDefault();
      this.keyHeld[a] = false;
      this.refresh(a);
    });
    on(window, 'blur', () => {
      for (const a of ACTIONS) {
        this.keyHeld[a] = false;
        this.mouseHeld[a] = false;
        this.toggled[a] = false;
        if (this.touchDown[a]) {
          if (a === 'chargeAttack') this.cancelTouchCharge();
          else {
            this.touchDown[a] = false;
            if (!this.raw[a] && !this.padDown[a]) this.latchedRelease[a] = true;
          }
        }
        this.refresh(a);
      }
      this.touchMove.x = 0;
      this.touchMove.y = 0;
      this.touchDodgeMove = undefined;
    });
    if (canvas) {
      const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const requestLock = () => {
        try {
          const r = canvas.requestPointerLock?.() as Promise<void> | undefined;
          r?.catch?.(() => (this.lockFailedAt = now())); // denied / cooldown after Esc / headless
        } catch {
          this.lockFailedAt = now();
        }
      };
      if (typeof document !== 'undefined') on(document as unknown as HTMLElement, 'pointerlockerror' as keyof WindowEventMap, () => (this.lockFailedAt = now()));
      on(canvas, 'mousedown', (e) => {
        canvas.focus();
        if (this.pointerLock && !this.locked()) {
          requestLock();
          // The first click only captures the mouse — unless capturing keeps failing (browser cooldown after Esc,
          // unsupported, headless): then clicks still fight, so the mouse never feels dead.
          if (now() - this.lockFailedAt > 1500) return;
        }
        const a: Action | null = e.button === 0 ? 'attack' : e.button === 2 ? 'heavy' : e.button === 1 ? 'lock' : null;
        if (!a) return;
        e.preventDefault();
        this.mouseHeld[a] = true;
        this.refresh(a);
      });
      on(window, 'mouseup', (e) => {
        const a: Action | null = e.button === 0 ? 'attack' : e.button === 2 ? 'heavy' : e.button === 1 ? 'lock' : null;
        if (!a) return;
        this.mouseHeld[a] = false;
        this.refresh(a);
      });
      on(window, 'mousemove', (e) => {
        if (!this.locked() && this.pointerLock) return;
        if (!this.pointerLock && !(e.buttons & 1)) return; // drag-to-look when pointer lock disabled
        if (!e.movementX && !e.movementY) return;
        this.lookAcc.x += e.movementX;
        this.lookAcc.y += e.movementY;
        this.lastLookAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      });
      on(canvas, 'wheel', (e) => {
        this.wheelAcc += e.deltaY;
        e.preventDefault();
      }, { passive: false });
      on(canvas, 'contextmenu', (e) => e.preventDefault());
    }
  }

  /** Whether a toggle action (e.g. sneak on C) is currently on. */
  isToggled(a: Action): boolean {
    return this.toggled[a];
  }

  /** Optional touch-controls hook cleared alongside the keyboard sneak toggle (Touch `08b38836`). */
  onClearTouchSneak?: () => void;

  /** Bound callback passed in InputState so sample() allocates no closure per step. */
  private readonly clearSneakFn = (): void => {
    this.clearSneakToggle();
  };

  /** Clear the sneak toggle (called by the player motor when an alerted Shift dodge/sprint or sprint-slide breaks crouch). */
  clearSneakToggle(): void {
    this.setToggle('sneak', false);
    this.onClearTouchSneak?.();
  }

  private setToggle(a: Action, on: boolean): void {
    if (this.toggled[a] === on) return;
    this.toggled[a] = on;
    this.refresh(a);
  }

  private refresh(a: Action): void {
    const v = this.keyHeld[a] || this.mouseHeld[a] || this.toggled[a];
    // Only latch an edge when no other source (pad / touch) already holds the action: a key pressed while a touch
    // button holds the same action must not fire a second press, and releasing it must not release the touch hold.
    const other = this.padDown[a] || this.touchDown[a];
    if (!other) {
      if (v && !this.raw[a]) this.latchedPress[a] = true;
      if (!v && this.raw[a]) this.latchedRelease[a] = true;
    }
    this.raw[a] = v;
  }

  /**
   * Virtual controls (mobile touch layer): which actions its buttons currently hold and the joystick vector
   * (x = strafe right, y = forward, length ≤ 1). Merged with keyboard / gamepad in `sample()` exactly like a pad.
   * `dodgePush`: this dodge was pushed on the stick itself, so it keeps that push's direction.
   */
  setVirtual(down: Partial<Record<Action, boolean>>, move: Vec2, dodgePush = false): void {
    if (dodgePush && down.dodge) this.touchDodgeMove = { ...move };
    for (const a of ACTIONS) {
      const next = !!down[a];
      // latch edges so a tap that presses and releases between two fixed steps still registers (like a key)
      if (next && !this.touchDown[a] && CLEARS_SNEAK_TOGGLE.includes(a)) this.setToggle('sneak', false);
      if (!this.raw[a] && !this.padDown[a] && next !== this.touchDown[a]) {
        if (next) this.latchedPress[a] = true;
        else this.latchedRelease[a] = true;
      }
      this.touchDown[a] = next;
    }
    this.touchMove.x = move.x;
    this.touchMove.y = move.y;
    if (move.x || move.y) this.touchMoved = true;
  }
  /** A held charge that was broken off (touch cancelled, menu, blur, entrance): neither down nor released, so Combat drops the wind-up without a blow. */
  cancelTouchCharge(): void {
    this.touchDown.chargeAttack = this.prevDown.chargeAttack = this.latchedPress.chargeAttack = this.latchedRelease.chargeAttack = false;
    this.held.chargeAttack = 0;
  }
  /** Add a camera look delta in pixels (touch-drag look), like mouse movement under pointer lock. */
  addLook(dx: number, dy: number): void {
    this.lookAcc.x += dx;
    this.lookAcc.y += dy;
    this.lastLookAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  locked(): boolean {
    return typeof document !== 'undefined' && !!document.pointerLockElement;
  }

  /** Accumulated look delta in pixels since the last call (mouse + gamepad right stick scaled). Call once per frame. */
  takeLook(frameDt: number): Vec2 {
    const l = { x: this.lookAcc.x + this.padLook.x * 900 * frameDt, y: this.lookAcc.y + this.padLook.y * 600 * frameDt };
    if (this.padLook.x || this.padLook.y) this.lastLookAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lookAcc = { x: 0, y: 0 };
    return l;
  }
  takeWheel(): number {
    const w = this.wheelAcc;
    this.wheelAcc = 0;
    return w;
  }

  private pollPad(): void {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && Array.from(pads).find((p) => p && p.connected);
    for (const a of ACTIONS) this.padDown[a] = false;
    this.padMove = { x: 0, y: 0 };
    this.padLook = { x: 0, y: 0 };
    if (!pad) return;
    for (const [idx, a] of Object.entries(PADMAP)) {
      const b = pad.buttons[Number(idx)];
      if (b && (b.pressed || b.value > 0.5)) this.padDown[a as Action] = true;
    }
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
    this.padMove = { x: dz(pad.axes[0] ?? 0), y: -dz(pad.axes[1] ?? 0) };
    this.padLook = { x: dz(pad.axes[2] ?? 0), y: dz(pad.axes[3] ?? 0) };
  }

  /** Call once per fixed simulation step. `moved`: the stick is pushed, or was since the last step, however short: that moves nobody (`move`
   *  is what it is NOW), but it breaks off what he does standing still. */
  sample(dt = FIXED_DT): InputState & { moved: boolean; clearSneak?: () => void } {
    this.pollPad();
    const down = rec(false);
    const pressed = rec(false);
    const released = rec(false);
    for (const a of ACTIONS) {
      const d = this.raw[a] || this.padDown[a] || this.touchDown[a];
      down[a] = d;
      pressed[a] = this.latchedPress[a] || (d && !this.prevDown[a]);
      released[a] = this.latchedRelease[a] || (!d && this.prevDown[a]);
      if (pressed[a] && released[a] && !d) {
        // press + release inside one step: pressed now, released next step
        released[a] = false;
        this.latchedRelease[a] = true;
        this.latchedPress[a] = false;
        down[a] = true;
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
    const ky = (down.forward ? 1 : 0) - (down.back ? 1 : 0);
    let move: Vec2 = { x: kx, y: ky };
    for (const m of [this.padMove, this.touchMove]) if (Math.hypot(m.x, m.y) > Math.hypot(move.x, move.y)) move = { ...m };
    if (pressed.dodge && this.touchDodgeMove) move = this.touchDodgeMove;
    this.touchDodgeMove = undefined;
    const ml = Math.hypot(move.x, move.y);
    if (ml > 1) move = { x: move.x / ml, y: move.y / ml };
    const moved = this.touchMoved || !!(move.x || move.y);
    this.touchMoved = false;
    const cam = this.camera;
    return {
      moved,
      down,
      pressed,
      released,
      clearSneak: this.clearSneakFn,
      held: { ...this.held },
      move,
      cameraYaw: cam?.yaw ?? 0,
      cameraPitch: cam?.pitch ?? 0,
      cameraPos: cam ? { ...cam.position } : { x: 0, y: 0, z: 0 },
      aimDir: cam ? cam.forward() : { x: 0, y: 0, z: 1 },
    };
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
  }
}

/** An all-false InputState (tests, AI-driven actors, scripted demos). */
export function emptyInput(): InputState {
  return {
    down: rec(false),
    pressed: rec(false),
    released: rec(false),
    held: rec(0),
    move: { x: 0, y: 0 },
    cameraYaw: 0,
    cameraPitch: 0,
    cameraPos: { x: 0, y: 0, z: 0 },
    aimDir: { x: 0, y: 0, z: 1 },
  };
}

/** Scripted input for unit tests / demos. `move` defaults from the held direction actions. */
export function scriptedInput(down: Action[] = [], pressed: Action[] = [], released: Action[] = [], cameraYaw = 0): InputState {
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
  s.move = { x: (s.down.right ? 1 : 0) - (s.down.left ? 1 : 0), y: (s.down.forward ? 1 : 0) - (s.down.back ? 1 : 0) };
  s.cameraYaw = cameraYaw;
  s.aimDir = { x: Math.sin(cameraYaw), y: 0, z: Math.cos(cameraYaw) };
  return s;
}
