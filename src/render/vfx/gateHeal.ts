// The full heal before the Shogun's doors (`gateHeal`; the user was told: "the basin's water turns to ink and rises, the
// lanterns flare and his hearts refill"). The world renderer draws the basin, its water's colour and the lamps' steady
// light; this is what moves: ink rising off the water for RISE s, thinning, and one flare at every lamp near it. The hearts
// are the HUD's (src/ui/rewards.ts). Places come from the level's own solids by tag ('forecourt-basin', 'lantern-post');
// the event carries only the heal box's centre. One slot (a level has at most one such gate): a second heal starts it again.
import type { GameEvents, Level } from '../../core/contract';
import type { Rng, Vec3 } from '../../core/math';

/** Off the water: the first splash at its rim, a strand rising, a bead off it; at a lamp: an ember off its flare. */
export const enum HealPuff { Splash, Strand, Bead, Ember }
export type HealPuffSink = (x: number, y: number, z: number, kind: HealPuff, strength: number) => void;

/** Seconds the ink rises; between two strands of it; from the splash to the lamps' flare (the ink is up by then). */
export const RISE = 1.8;
const STRAND_EVERY = 0.03, FLARE_AT = 0.25;
/** A lamp's flare: seconds up to its full light, and in all. */
const FLARE_UP = 0.1, FLARE = 0.75;
/** Solids farther than this (m, XZ) from the heal are another place's. */
const NEAR = 20;
/** The water under the basin's rim (m), its edge inside the box, and a lamp's centre under its post's top (as drawn). */
const WATER_DROP = 0.04, WATER_INSET = 0.12, LAMP_DROP = 0.6;

type Water = { x: number; y: number; z: number; hx: number; hz: number };

export class GateHeal {
  private basins: Water[] = [];
  private lamps: Vec3[] = [];
  private on = false; private start = 0; private next = 0; private splashed = false; private flared = false;
  private at: Vec3 = { x: 0, y: 0, z: 0 };
  private water: Water = { x: 0, y: 0, z: 0, hx: 0.6, hz: 0.6 };

  setSolids(solids: Level['solids'] | undefined) {
    this.basins.length = this.lamps.length = 0;
    for (const { tag, box: b } of solids ?? []) {
      const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
      if (tag === 'forecourt-basin') this.basins.push({ x, y: b.max.y - WATER_DROP, z, hx: (b.max.x - b.min.x) / 2 - WATER_INSET, hz: (b.max.z - b.min.z) / 2 - WATER_INSET });
      else if (tag === 'lantern-post') this.lamps.push({ x, y: b.max.y - LAMP_DROP, z });
    }
  }
  clear() { this.on = false; }
  get active() { return this.on; }

  begin(e: GameEvents['gateHeal'], time: number) {
    this.on = true; this.start = this.next = time; this.splashed = this.flared = false;
    this.at.x = e.pos.x; this.at.y = e.pos.y; this.at.z = e.pos.z;
    // Its basin: the nearest one; none (a fake event): the ink rises where the heal is.
    const w = this.water; w.x = e.pos.x; w.y = e.pos.y + 0.05; w.z = e.pos.z; w.hx = w.hz = 0.6;
    let best = NEAR;
    for (const b of this.basins) { const d = Math.hypot(b.x - e.pos.x, b.z - e.pos.z); if (d < best) { best = d; Object.assign(w, b); } }
  }

  /** Each lamp's flare this frame: `strength` 0..1, up fast and down slow. Nothing before or after it. */
  eachFlare(time: number, fn: (x: number, y: number, z: number, strength: number) => void) {
    const t = time - this.start - FLARE_AT;
    if (!this.on || t < 0 || t >= FLARE) return;
    const k = t < FLARE_UP ? (t + 0.02) / (FLARE_UP + 0.02) : 1 - (t - FLARE_UP) / (FLARE - FLARE_UP);
    for (const l of this.lamps) if (Math.hypot(l.x - this.at.x, l.z - this.at.z) <= NEAR) fn(l.x, l.y, l.z, k);
  }
  step(time: number, rand: Rng, puff: HealPuffSink) {
    if (!this.on) return;
    const t = time - this.start, w = this.water;
    if (t < 0) return; // (stamped a tick ahead of the frame: it starts on the next)
    if (!this.splashed) {
      this.splashed = true;
      for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * Math.PI; puff(w.x + w.hx * Math.cos(a), w.y, w.z + w.hz * Math.sin(a), HealPuff.Splash, 1); }
    }
    if (!this.flared && t >= FLARE_AT) {
      this.flared = true;
      for (const l of this.lamps) {
        if (Math.hypot(l.x - this.at.x, l.z - this.at.z) > NEAR) continue;
        for (let i = 0; i < 7; i++) puff(l.x, l.y, l.z, HealPuff.Ember, 1);
      }
    }
    const end = Math.min(time, this.start + RISE);
    while (this.next <= end) {
      const k = 1 - (this.next - this.start) / RISE; // (thinning)
      const x = w.x + rand.range(-w.hx, w.hx), z = w.z + rand.range(-w.hz, w.hz);
      puff(x, w.y, z, HealPuff.Strand, k);
      if (rand.next() < 0.6) puff(x, w.y, z, HealPuff.Bead, k);
      this.next += STRAND_EVERY;
    }
    if (t >= RISE) this.on = false;
  }
}
