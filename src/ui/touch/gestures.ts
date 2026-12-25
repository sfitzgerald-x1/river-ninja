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
  private hold?: ReturnType<typeof setTimeout>;
  private swordHold?: ReturnType<typeof setTimeout>;
  private swordStart = 0;
  swordUses = 0;
  get swordHeld() { return this.owners.has('heavy'); }
  private entrance = false;
  private rim = false;
  private pushed = false;
  private doubled = false;
  private lastPush = -Infinity;

  constructor(private input: Pick<Input, 'setVirtual' | 'addLook'>, private sensitivity: number) {}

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
      if (l.restart) return;
      this.hold = setTimeout(() => {
        this.down.attack = true;
        this.publish();
      }, HOLD_MS);
    } else {
      if (this.owners.has(role)) return;
      this.owners.set(role, id);
      // 'heavy' is the existing sword target. Give immediate visual feedback, but
      // never send a speculative light: Combat swings as soon as it sees a press.
      if (role === 'heavy') {
        this.swordStart = time;
        this.swordHold = setTimeout(() => this.commitHeavy(), HOLD_MS);
        return;
      }
      this.down[role] = role === 'sneak' ? !this.down.sneak : true;
      if (role === 'jump' || role === 'dodge') this.down.sneak = false;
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
      if (!this.pushed && strength >= 0.45) {
        this.doubled = time - this.lastPush <= DOUBLE_PUSH_MS;
        this.lastPush = time;
        this.pushed = true;
      }
      this.rim = strength >= 0.95;
      this.publish();
    } else if (l.id === id) {
      const dx = x - l.x, dy = y - l.y;
      if (!l.dragging && Math.hypot(dx, dy) < DRAG_PX) return;
      clearTimeout(this.hold);
      // A committed charge can still be aimed. A look drag never starts one.
      l.dragging = true;
      l.x = x;
      l.y = y;
      if (!l.restart && (dx || dy)) this.input.addLook(dx * this.sensitivity, dy * this.sensitivity);
    }
  }

  private commitHeavy() {
    this.down.heavy = true;
    this.publish();
  }

  end(id: number, x: number, y: number, cancelled: boolean, time = performance.now()) {
    if (this.stick.id === id) {
      this.stick.id = null;
      this.neutral();
      if (cancelled) this.lastPush = -Infinity;
      this.move.x = this.move.y = 0;
      this.publish();
    } else if (this.look.id === id) {
      clearTimeout(this.hold);
      // Fast flicks may get only a final position, not a touchmove.
      if (!cancelled) this.drag(id, x, y, 0);
      if (!cancelled && !this.look.dragging && !this.down.attack) {
        // Input latches both edges, even if the whole tap falls between steps.
        this.down.attack = true;
        this.publish();
      }
      this.look.id = null;
      this.down.attack = false;
      this.publish();
    } else {
      for (const button of buttons) {
        if (this.owners.get(button) !== id) continue;
        this.owners.delete(button);
        if (button === 'heavy') {
          clearTimeout(this.swordHold);
          if (!cancelled) {
            this.swordUses++;
            // A slow frame can deliver touchend before the due timer. Use the
            // event timestamps in that case. Never release a separate canvas hold.
            if (!this.down.heavy && time - this.swordStart >= HOLD_MS) this.commitHeavy();
            if (!this.down.heavy && !this.down.attack) {
              this.down.attack = true;
              this.publish();
              this.down.attack = false;
            }
          }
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

  reset() {
    clearTimeout(this.swordHold);
    clearTimeout(this.hold);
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

  private publish() {
    // A thumb overshooting the rim must not break stealth. Jump/dodge or tap sneak to leave it.
    this.down.sprint = !this.down.sneak && (this.rim || this.doubled);
    this.input.setVirtual(this.down, this.move);
  }
}
