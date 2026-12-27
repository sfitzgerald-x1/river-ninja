import type { Action } from '../../core/contract';
import type { Input } from '../../core/input';

export const RADIUS = 48;
const DEAD_ZONE = 6;
const DOUBLE_PUSH_MS = 280;
const HOLD_MS = 200;
const DRAG_PX = 10;
export const abilityButtons = ['ability1', 'ability2', 'ability3'] as const;
export const buttons = ['jump', 'dodge', 'throw', 'sneak', 'lock', 'heavy', ...abilityButtons] as const;
export type Button = (typeof buttons)[number];
export type StickMode = 'classic' | 'dodge' | 'sprint';
type Contacts = ArrayLike<{ identifier: number }>;

function containsId(contacts: Contacts, id: number) {
  for (let i = 0; i < contacts.length; i++) if (contacts[i].identifier === id) return true;
  return false;
}

/** One owner per control, assigned at touch-down and retained across screen boundaries.
 * Coordinates are viewport CSS pixels. Nothing in here needs a render tick. */
export class Gestures {
  readonly down: Partial<Record<Action, boolean>> = {};
  readonly move = { x: 0, y: 0 };
  readonly stick = { id: null as number | null, x: 0, y: 0, dx: 0, dy: 0 };
  private readonly owners = new Map<Button, number>();
  private readonly look = { id: null as number | null, x: 0, y: 0, dragging: false, restart: false };
  private swordHold?: ReturnType<typeof setTimeout>;
  private swordStart = 0;
  /** A contextual blow fires on contact, before the opportunity can expire. */
  private contextual = false;
  contextReady = false;
  get swordHeld() { return this.owners.has('heavy'); }
  private entrance = false;
  private rim = false;
  private pushed = false;
  private doubled = false;
  private lastPush = -Infinity;
  private lastX = 0;
  private lastY = 0;
  private mode: StickMode = 'classic';

  setMode(mode: StickMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.lastPush = -Infinity;
    this.doubled = false;
    this.publish();
  }

  constructor(private input: Pick<Input, 'setVirtual' | 'addLook' | 'cancelTouchCharge'>, private sensitivity: number) {}

  start(id: number, x: number, y: number, role: 'stick' | 'look' | 'restart' | Button, time = performance.now()) {
    if (this.entrance && role !== 'stick') return;
    if (role === 'stick') {
      const s = this.stick;
      if (s.id !== null) return;
      s.id = id;
      s.x = x;
      s.y = y;
      s.dx = s.dy = 0;
    } else if (role === 'look' || role === 'restart') {
      const l = this.look;
      if (l.id !== null) return;
      l.id = id;
      l.x = x;
      l.y = y;
      l.dragging = false;
      // The end screen accepts a tap from either half, never a charge or camera drag.
      l.restart = role === 'restart';
    } else {
      if (this.owners.has(role)) return;
      this.owners.set(role, id);
      // 'heavy' is the existing sword target. Give immediate visual feedback, but
      // never send a speculative light: Combat swings as soon as it sees a press.
      if (role === 'heavy') {
        this.contextual = this.contextReady;
        if (this.contextual) this.tapAttack();
        else {
          this.swordStart = time;
          this.swordHold = setTimeout(() => this.charge(), HOLD_MS);
        }
        return;
      }
      this.down[role] = role === 'sneak' ? !this.down.sneak : true;
      if (role === 'jump') this.down.sneak = false;
      this.publish();
    }
  }

  drag(id: number, x: number, y: number, time: number) {
    const s = this.stick, l = this.look;
    if (s.id === id) {
      const dx = x - s.x, dy = y - s.y;
      const length = Math.hypot(dx, dy);
      const radius = Math.min(length, RADIUS);
      const norm = length || 1;
      s.dx = dx * radius / norm;
      s.dy = dy * radius / norm;
      if (this.entrance) return; // track the thumb without moving, sprinting or counting pushes
      const strength = Math.max(0, radius - DEAD_ZONE) / (RADIUS - DEAD_ZONE);
      this.move.x = dx * strength / norm;
      this.move.y = -dy * strength / norm;
      // A push has to return near neutral (or lift) before it can count again.
      if (strength < 0.15) this.neutral();
      this.rim = strength >= 0.95;
      if (!this.pushed && strength >= 0.45) {
        const quick = time - this.lastPush <= DOUBLE_PUSH_MS;
        const dodge = this.mode === 'dodge' && quick &&
          (dx * this.lastX + dy * this.lastY) >= norm * Math.SQRT1_2 - 1e-8;
        this.doubled = this.mode !== 'dodge' && quick;
        this.lastX = dx / norm;
        this.lastY = dy / norm;
        this.lastPush = dodge ? -Infinity : time; // consume the pair, not a roll on every push
        this.pushed = true;
        if (dodge) {
          this.down.dodge = true;
          this.publish(true);
          this.down.dodge = false;
        }
      }
      this.publish();
    } else if (l.id === id) {
      const dx = x - l.x, dy = y - l.y;
      if (!l.dragging && Math.hypot(dx, dy) < DRAG_PX) return;
      l.dragging = true;
      l.x = x;
      l.y = y;
      if (!l.restart && (dx || dy)) this.input.addLook(dx * this.sensitivity, dy * this.sensitivity);
    }
  }

  private tapAttack() {
    this.down.attack = true;
    this.publish();
    this.down.attack = false;
    this.publish();
  }

  private charge() {
    this.down.chargeAttack = true;
    this.publish();
  }

  end(id: number, x: number, y: number, cancelled: boolean, time = performance.now()) {
    if (this.stick.id === id) {
      this.stick.id = null;
      this.neutral();
      // A new contact moves the floating centre; only a real return arms a dodge.
      if (cancelled || this.mode === 'dodge') this.lastPush = -Infinity;
      this.move.x = this.move.y = 0;
      this.publish();
    } else if (this.look.id === id) {
      // Fast flicks may get only a final position, not a touchmove.
      if (!cancelled) this.drag(id, x, y, 0);
      this.look.id = null;
      if (!cancelled && this.look.restart && !this.look.dragging) this.tapAttack();
    } else {
      for (const button of buttons) {
        if (this.owners.get(button) !== id) continue;
        this.owners.delete(button);
        if (button === 'heavy') {
          clearTimeout(this.swordHold);
          if (this.contextual) return;
          // A slow frame can deliver touchend before the due timer.
          if (!cancelled && !this.down.chargeAttack) {
            if (time - this.swordStart < HOLD_MS) return this.tapAttack();
            this.charge();
          }
          if (cancelled && this.down.chargeAttack) this.input.cancelTouchCharge();
          this.down.chargeAttack = false;
        }
        if (button !== 'sneak') this.down[button] = false;
        this.publish();
      }
    }
  }

  cancelButton(button: Button) {
    const id = this.owners.get(button);
    if (id !== undefined) this.end(id, 0, 0, true);
  }

  /** Recover from dropped ends. An ID in a new start belongs to a different contact,
   * even though it also appears in the live list. Scan only the fixed control slots. */
  reconcile(live: Contacts, starts?: Contacts): boolean {
    let changed = this.cancelStale(this.stick.id, live, starts);
    if (this.cancelStale(this.look.id, live, starts)) changed = true;
    for (const button of buttons) {
      if (this.cancelStale(this.owners.get(button), live, starts)) changed = true;
    }
    return changed;
  }

  private cancelStale(id: number | null | undefined, live: Contacts, starts?: Contacts) {
    if (id == null) return false;
    const reused = starts && containsId(starts, id);
    if (!reused && containsId(live, id)) return false;
    this.end(id, 0, 0, true);
    return true;
  }

  /** Input latches both edges, even when the button is tapped between fixed steps. */
  pause() {
    // The sword may lift before the next HUD update hides the layer.
    this.cancelButton('heavy');
    this.down.pause = true;
    this.publish();
    this.down.pause = false;
    this.publish();
  }

  /** Only a still-live stick can carry across a shot. Never replay the finger that skipped it. */
  setEntrance(active: boolean) {
    if (active === this.entrance) return;
    this.entrance = active;
    const s = this.stick;
    if (active) {
      const id = s.id;
      this.reset();
      s.id = id;
    } else if (s.id !== null) {
      this.drag(s.id, s.x + s.dx, s.y + s.dy, performance.now());
    }
  }

  /** A quiet roll keeps Sneak. Only the motor knows when a dodge actually broke crouch. */
  clearSneak(): boolean {
    if (!this.down.sneak) return false;
    this.down.sneak = false;
    this.publish();
    return true;
  }

  reset() {
    clearTimeout(this.swordHold);
    if (this.down.chargeAttack) this.input.cancelTouchCharge();
    this.down.chargeAttack = false;
    this.look.id = this.stick.id = null;
    this.neutral();
    this.lastPush = -Infinity;
    this.owners.clear();
    this.move.x = this.move.y = 0;
    for (const button of buttons) this.down[button] = false;
    this.down.sprint = this.down.attack = false;
    this.publish();
  }

  private neutral() {
    this.rim = this.pushed = this.doubled = false;
  }

  private publish(dodgePush = false) {
    // A thumb overshooting the rim must not break stealth, even during a quiet roll.
    this.down.sprint = !this.down.sneak && (this.rim || this.doubled);
    this.input.setVirtual(this.down, this.move, dodgePush);
  }
}
