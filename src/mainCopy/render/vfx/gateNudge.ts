import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import { Stamp, type Batch } from './ink';

// The door line's push, made visible (the Lead: a forced move must READ, never an invisible hand): while the core walks a
// player off a boss's gate or ward line (`gateNudge`, every tick it pushes), ink brush chevrons sweep under his feet along
// the inward axis, a quiet brush on the ground — no HUD text — fading out within NUDGE_FADE s of the last nudge.

/** Seconds the sweep takes to fade out after the last nudge. */
export const NUDGE_FADE = 0.2;
/** Chevrons in the sweep, each two brush arms. */
export const NUDGE_CHEVRONS = 3;
/** A nudge may be stamped up to this far ahead of the render clock (s): the game emits it after `sim.step()` has advanced
 *  the sim clock, so the event clock reads a tick past the frame it is drawn in. Such a nudge has just started. */
export const NUDGE_LEAD = 2 / 60;
/** Its age at `time`, with a nudge stamped a little ahead counting as just started (age 0); NaN when far ahead. */
const ageAt = (time: number, last: number) => { const a = time - last; return a >= 0 ? a : a >= -NUDGE_LEAD - 1e-6 ? 0 : NaN; };
const ink = new T.Color('#1b1315'), paper = new T.Color('#f2ecdc'), up = new T.Vector3(0, 1, 0);

/** At most two bodies pushed at once (one player; room for a second), fixed slots: no allocation per frame. */
export class GateNudge {
  private slots = Array.from({ length: 2 }, () => ({ actor: -1, last: -Infinity, dir: new T.Vector3(0, 0, 1) }));
  private m = new T.Matrix4(); private p = new T.Vector3(); private scale = new T.Vector3();
  private along = new T.Vector3(); private across = new T.Vector3(); private side = new T.Vector3(); private arm = new T.Vector3();

  /** A nudge at sim time `time`: this body is being walked inward along `dir`. */
  push(e: GameEvents['gateNudge'], time: number) {
    let slot = this.slots[0];
    for (const s of this.slots) { if (s.actor === e.actorId) { slot = s; break; } if (s.last < slot.last) slot = s; }
    const l = Math.hypot(e.dir.x, e.dir.z);
    if (!(l > 1e-6)) return;
    slot.actor = e.actorId; slot.last = time; slot.dir.set(e.dir.x / l, 0, e.dir.z / l);
  }
  clear() { for (const s of this.slots) { s.actor = -1; s.last = -Infinity; } }
  /** How many slots are showing at `time` (tests). */
  active(time: number) { let n = 0; for (const s of this.slots) if (s.actor >= 0 && ageAt(time, s.last) <= NUDGE_FADE) n++; return n; }

  /** The sweep under each pushed body's feet: chevrons travelling inward along `dir`, fading after the last nudge. */
  draw(time: number, views: readonly CharacterView[], decals: Batch) {
    for (const s of this.slots) {
      const age = ageAt(time, s.last);
      if (s.actor < 0 || !(age <= NUDGE_FADE)) continue;
      let v: CharacterView | undefined;
      for (const w of views) if (w.id === s.actor) { v = w; break; }
      if (!v || v.hp <= 0) continue;
      // Full while the nudges arrive (one per tick), then out over NUDGE_FADE.
      const fade = age <= 1 / 30 ? 1 : 1 - (age - 1 / 30) / (NUDGE_FADE - 1 / 30);
      const d = s.dir, sideX = -d.z, sideZ = d.x;
      for (let k = 0; k < NUDGE_CHEVRONS; k++) {
        const phase = (time * 2.2 + k / NUDGE_CHEVRONS) % 1, u = -0.2 + 1.4 * phase; // from his feet to ahead of him, inward
        const a = fade * Math.sin(Math.PI * phase);
        if (a <= 0.02) continue;
        const tipX = v.pos.x + d.x * u, tipZ = v.pos.z + d.z * u, y = v.pos.y + 0.045;
        for (let sg = 0; sg < 2; sg++) {
          const sgn = sg ? -1 : 1;
          // An arm from the tip back and out at 45°: the chevron points the way he is pushed.
          this.arm.set(-d.x + sgn * sideX, 0, -d.z + sgn * sideZ).normalize();
          this.p.set(tipX + this.arm.x * 0.26, y, tipZ + this.arm.z * 0.26);
          this.along.copy(this.arm); this.across.crossVectors(up, this.along).normalize(); this.side.copy(up);
          this.m.makeBasis(this.along, this.across, this.side).scale(this.scale.set(0.55, 0.13, 1)).setPosition(this.p);
          decals.add(this.m, ink, 0.95 * a, Stamp.Brush);
          this.p.y += 0.002;
          this.m.makeBasis(this.along, this.across, this.side).scale(this.scale.set(0.46, 0.04, 1)).setPosition(this.p);
          decals.add(this.m, paper, 0.7 * a, Stamp.Brush);
        }
      }
    }
  }
}
