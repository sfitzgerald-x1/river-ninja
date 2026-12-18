// Fort gate controller (owned by the captain). One owner for PhysicsWorld.setDynamicSolids.
// With `swing` (the game), a gate shuts BEHIND the player, never on him or in his face (user: "the doors just clip shut, which is awkward"):
//  1. wait: after bossEngaged, until no living body is within CLEAR_M of the gate box (horizontally) and the camera's
//     line to the player doesn't cross it, or until HOLD_S has passed (then only "nobody inside the gate box");
//  2. swing: emit `gate` { closed: true, closeIn } and let the renderer swing the leaves for `Fort.gateCloseTime`
//     (default 0.9 s); the leaves are NOT solid during the swing;
//  3. solid: at the end of the swing, once no living body overlaps the gate box, it becomes a dynamic solid and `gate`
//     { closed: true } is emitted. On bossDefeated / bossDisengaged it opens (`gate` { closed: false }) from any phase.
// Run arenas: each fort's `seal` boxes are solid from construction (level load) until that fort's boss is defeated,
// then removed for good (`gate` event with seal: true).
import type { Fort, Solid } from './contract';
import { segmentBox, type Box3, type Vec3 } from './math';
import type { Sim } from './sim';

/** How far (m, horizontally) every body must be from the gate box before the leaves start to swing. */
export const GATE_CLEAR_M = 2.5;
/** Seconds after engage when the wait gives up on the clearance and camera checks (the doorway itself must still be empty). */
export const GATE_HOLD_S = 3;
/** Default swing time when a fort doesn't give `gateCloseTime`. */
export const GATE_SWING_S = 0.9;

export interface GateControllerOptions {
  /** The swing behaviour above (wait for a clear doorway and camera line, swing, then solid). The game turns it on.
   *  Off (default: tests and POC pages): the legacy close: solid as soon as nobody overlaps the gate box, one
   *  `gate { closed: true }` event, no swing. */
  swing?: boolean;
  /** The rendering camera's world position (the game passes its camera rig), so a gate never closes between the
   *  camera and the player. Absent = not checked. Only used with `swing`. */
  camera?: () => Vec3 | null;
}

type Phase = { kind: 'wait'; since: number } | { kind: 'swing'; until: number };

export class GateController {
  private phases = new Map<number, Phase>();
  private closed = new Map<number, Solid>();
  private sealed = new Map<number, Solid[]>();
  private nextSolidId = 900_000;
  private readonly seg = { x: 0, y: 0, z: 0 };

  constructor(
    private readonly sim: Sim,
    private readonly opts: GateControllerOptions = {},
  ) {
    const ev = sim.events;
    for (const f of sim.level.forts)
      if (f.seal?.length)
        this.sealed.set(f.id, f.seal.map((box) => ({ id: this.nextSolidId++, box, material: 'stone', tag: 'seal', group: f.id })));
    if (this.sealed.size) this.apply();
    ev.on('bossEngaged', (e) => {
      const f = this.fort(e.fortId);
      if (f?.gate && !this.closed.has(f.id) && !this.phases.has(f.id)) this.phases.set(f.id, { kind: 'wait', since: this.sim.time });
    });
    const open = (fortId: number) => {
      const phase = this.phases.get(fortId);
      this.phases.delete(fortId);
      const wasSolid = this.closed.delete(fortId);
      if (wasSolid) this.apply();
      // the renderer was told the leaves are closing / closed: swing them open again
      if (wasSolid || phase?.kind === 'swing') ev.emit('gate', { fortId, closed: false });
    };
    ev.on('bossDefeated', (e) => {
      open(e.fortId);
      if (this.sealed.delete(e.fortId)) {
        this.apply();
        ev.emit('gate', { fortId: e.fortId, closed: false, seal: true });
      }
    });
    ev.on('bossDisengaged', (e) => open(e.fortId));
  }

  /** Call once per sim step (after Sim.step). */
  step(): void {
    if (!this.phases.size) return;
    const now = this.sim.time;
    for (const [id, phase] of [...this.phases]) {
      const f = this.fort(id);
      if (!f?.gate) {
        this.phases.delete(id);
        continue;
      }
      if (phase.kind === 'wait' && !this.opts.swing) {
        // legacy close: solid the moment the doorway is empty
        if (this.bodyIn(f.gate, 0)) continue;
        this.phases.delete(id);
        this.closed.set(id, { id: this.nextSolidId++, box: f.gate, material: 'wood', tag: 'gate', group: f.id });
        this.apply();
        this.sim.events.emit('gate', { fortId: id, closed: true });
        continue;
      }
      if (phase.kind === 'wait') {
        const held = now - phase.since >= GATE_HOLD_S - 1e-9;
        const ready = held ? !this.bodyIn(f.gate, 0) : !this.bodyIn(f.gate, GATE_CLEAR_M) && !this.cameraCrosses(f.gate);
        if (!ready) continue;
        const swing = f.gateCloseTime ?? GATE_SWING_S;
        this.phases.set(id, { kind: 'swing', until: now + swing });
        this.sim.events.emit('gate', { fortId: id, closed: true, closeIn: swing });
        continue;
      }
      if (now < phase.until - 1e-9 || this.bodyIn(f.gate, 0)) continue; // still swinging, or someone in the doorway: wait
      this.phases.delete(id);
      this.closed.set(id, { id: this.nextSolidId++, box: f.gate, material: 'wood', tag: 'gate', group: f.id });
      this.apply();
      this.sim.events.emit('gate', { fortId: id, closed: true });
    }
  }

  /** Solid (the swing has finished and the leaves block). */
  isClosed(fortId: number): boolean {
    return this.closed.has(fortId);
  }

  /** Engaged but not yet solid: waiting for the doorway to clear, or the leaves swinging. */
  isClosing(fortId: number): boolean {
    return this.phases.has(fortId);
  }

  /** Is this run arena's way onward still sealed (its boss not yet defeated)? */
  isSealed(fortId: number): boolean {
    return this.sealed.has(fortId);
  }

  /** Any living body within `margin` (horizontally) of the box? */
  private bodyIn(box: Box3, margin: number): boolean {
    for (const a of this.sim.actors) {
      if (!a.alive()) continue;
      const b = a.bounds();
      if (
        b.min.x < box.max.x + margin &&
        b.max.x > box.min.x - margin &&
        b.min.z < box.max.z + margin &&
        b.max.z > box.min.z - margin &&
        b.min.y < box.max.y &&
        b.max.y > box.min.y
      )
        return true;
    }
    return false;
  }

  /** Does the camera's line to the player's chest cross the gate box? */
  private cameraCrosses(box: Box3): boolean {
    const cam = this.opts.camera?.();
    if (!cam) return false;
    const pl = this.sim.actors.find((a) => a.faction === 'player' && a.alive());
    if (!pl) return false;
    const b = pl.bounds();
    const tx = (b.min.x + b.max.x) / 2;
    const ty = b.min.y + (b.max.y - b.min.y) * 0.7;
    const tz = (b.min.z + b.max.z) / 2;
    this.seg.x = tx - cam.x;
    this.seg.y = ty - cam.y;
    this.seg.z = tz - cam.z;
    const hit = segmentBox(cam, this.seg, box);
    return hit !== null && hit.t >= 0 && hit.t <= 1;
  }

  private apply(): void {
    const list: Solid[] = [];
    for (const s of this.sealed.values()) list.push(...s);
    list.push(...this.closed.values());
    this.sim.physics.setDynamicSolids(list);
  }

  private fort(id: number): Fort | undefined {
    return this.sim.level.forts.find((f) => f.id === id);
  }
}

