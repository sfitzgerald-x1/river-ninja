// Fort gate controller (owned by the captain). One owner for PhysicsWorld.setDynamicSolids.
// With `swing` (the game), a gate shuts BEHIND the player, never on him or in his face (user: "the doors just clip shut, which is awkward"):
//  1. wait: after bossEngaged, until the player is inside the courtyard, nobody is in the doorway, and (until HOLD_S
//     has passed) no living body is within CLEAR_M of the gate box and the camera rig's collision segment doesn't cross it;
//  2. swing: emit `gate` { closed: false, closeIn } and let the renderer swing the leaves for `Fort.gateCloseTime`
//     (default 0.9 s); the leaves are NOT solid during the swing, and `closed` stays false for every listener;
//  3. solid: at the end of the swing the same checks run again; if they pass, the gate becomes a dynamic solid and
//     `gate` { closed: true } is emitted. If they fail (the player backed out, someone stepped into the doorway, the
//     camera swung outside before HOLD_S) the swing is aborted: `gate` { closed: false } (swing back open) and the wait
//     resumes. On bossDefeated / bossDisengaged it opens (`gate` { closed: false }) from any phase.
// Wards: a fort's `wards` boxes are solid exactly while its gate is solid (added in the same step, removed with it).
// The gate never starts (or completes) its swing while a body is inside a ward box, so a ward never turns solid on anyone.
// Run arenas: each fort's `seal` boxes are solid from construction (level load) until that fort's boss is defeated,
// then removed for good (`gate` event with seal: true).
import type { Fort, Solid } from './contract';
import { segmentBox, type Box3, type Vec3 } from './math';
import type { Sim } from './sim';

/** How far (m, horizontally) every body must be from the gate box before the leaves start to swing. */
export const GATE_CLEAR_M = 2.5;
/** Seconds after engage when the wait gives up on the clearance and camera checks (the doorway itself must still be
 *  empty and the player inside the courtyard). */
export const GATE_HOLD_S = 3;
/** Default swing time when a fort doesn't give `gateCloseTime`. */
export const GATE_SWING_S = 0.9;

export interface GateControllerOptions {
  /** The swing behaviour above. The game turns it on. Off (default: tests and POC pages): the legacy close: solid as
   *  soon as nobody overlaps the gate box, one `gate { closed: true }` event, no swing. */
  swing?: boolean;
  /** The camera rig's collision segment, look-at point → unobstructed eye (ThirdPersonCamera.target → idealEye), so
   *  a gate never becomes solid across it (the rig would snap in). Absent = not checked. Only used with `swing`. */
  camera?: () => { from: Vec3; to: Vec3 } | null;
}

type Phase = { kind: 'wait'; since: number } | { kind: 'swing'; since: number; until: number };

export class GateController {
  private phases = new Map<number, Phase>();
  private closed = new Map<number, Solid[]>();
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
    for (const [id, phase] of this.phases) {
      const f = this.fort(id);
      if (!f?.gate) {
        this.phases.delete(id);
        continue;
      }
      if (!this.opts.swing) {
        // legacy close: solid the moment the doorway is empty
        if (this.bodyIn(f.gate, 0) || this.wardOccupied(f)) continue;
        if (f.wards?.length && !this.playerInside(f)) continue; // never ward a player out (preview pages included)
        this.makeSolid(f, f.gate);
        continue;
      }
      if (phase.kind === 'swing' && now < phase.until - 1e-9) continue; // leaves still swinging
      const held = now - phase.since >= GATE_HOLD_S - 1e-9;
      const clear =
        this.playerInside(f) &&
        !this.bodyIn(f.gate, 0) &&
        !this.wardOccupied(f) &&
        (held || (!this.bodyIn(f.gate, GATE_CLEAR_M) && !this.cameraCrosses(f.gate)));
      if (phase.kind === 'wait') {
        if (!clear) continue;
        const swing = f.gateCloseTime ?? GATE_SWING_S;
        this.phases.set(id, { kind: 'swing', since: phase.since, until: now + swing });
        this.sim.events.emit('gate', { fortId: id, closed: false, closeIn: swing });
        continue;
      }
      if (clear) {
        this.makeSolid(f, f.gate);
        continue;
      }
      // blocked at the end of the swing: swing back open and keep waiting (never solid on anyone or across the camera)
      this.phases.set(id, { kind: 'wait', since: phase.since });
      this.sim.events.emit('gate', { fortId: id, closed: false });
    }
  }

  private makeSolid(f: Fort, box: Box3): void {
    this.phases.delete(f.id);
    const solids: Solid[] = [{ id: this.nextSolidId++, box, material: 'wood', tag: 'gate', group: f.id }];
    for (const w of f.wards ?? []) solids.push({ id: this.nextSolidId++, box: w, material: 'stone', tag: 'ward', group: f.id });
    this.closed.set(f.id, solids);
    this.apply();
    this.sim.events.emit('gate', { fortId: f.id, closed: true });
  }

  /** Solid (the swing has finished and the leaves block). */
  isClosed(fortId: number): boolean {
    return this.closed.has(fortId);
  }

  /** Engaged but not yet solid: waiting for the doorway to clear, or the leaves swinging. */
  isClosing(fortId: number): boolean {
    return this.phases.has(fortId);
  }

  /** Are this fort's wards up (solid)? True exactly while the gate is solid and the fort has wards. */
  isWarded(fortId: number): boolean {
    return (this.closed.get(fortId)?.length ?? 0) > 1;
  }

  /** Is this run arena's way onward still sealed (its boss not yet defeated)? */
  isSealed(fortId: number): boolean {
    return this.sealed.has(fortId);
  }

  /** Is any living body inside one of the fort's ward boxes? Like the doorway, the gate (and with it the wards) never
   *  turns solid on a body: core's push-out picks the shortest axis and knows nothing about which side is the arena, so
   *  a body caught in a ward at activation could be ejected outside it or left embedded. The swing waits (and the end of
   *  the swing re-checks) until every body is off the ward line, airborne ones included. Not relaxed by GATE_HOLD_S. */
  private wardOccupied(f: Fort): boolean {
    for (const w of f.wards ?? []) if (this.bodyIn(w, 0)) return true;
    return false;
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

  /** Is the player (if any) inside the fort (horizontally): its `sealInside` box, else its courtyard? A gate never shuts
   *  with him outside. */
  private playerInside(f: Fort): boolean {
    const pl = this.player();
    if (!pl) return true;
    const b = pl.bounds();
    const x = (b.min.x + b.max.x) / 2;
    const z = (b.min.z + b.max.z) / 2;
    const c = f.sealInside ?? f.courtyard;
    return x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z;
  }

  /** Does the camera rig's collision segment cross the gate box? */
  private cameraCrosses(box: Box3): boolean {
    const seg = this.opts.camera?.();
    if (!seg) return false;
    this.seg.x = seg.to.x - seg.from.x;
    this.seg.y = seg.to.y - seg.from.y;
    this.seg.z = seg.to.z - seg.from.z;
    const hit = segmentBox(seg.from, this.seg, box);
    return hit !== null && hit.t >= 0 && hit.t <= 1;
  }

  private player() {
    for (const a of this.sim.actors) if (a.faction === 'player' && a.alive()) return a;
    return null;
  }

  private apply(): void {
    const list: Solid[] = [];
    for (const s of this.sealed.values()) list.push(...s);
    for (const c of this.closed.values()) list.push(...c);
    this.sim.physics.setDynamicSolids(list);
  }

  private fort(id: number): Fort | undefined {
    return this.sim.level.forts.find((f) => f.id === id);
  }
}

