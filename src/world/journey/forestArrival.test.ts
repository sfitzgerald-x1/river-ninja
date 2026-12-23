// NO PLACE INSIDE THE BOUNDS WHERE NO HUNTER CAN ARRIVE (the lead's level rule, from the boss reviewer's read: a player on the
// floor of a walled hollow is never struck if the hunt's arrival search finds no appear point). `forestTops` covers the
// tops; this is its other half. On a 1 m grid of every cell a body can stand on or wade (`huntReach`: the walker's floor,
// between the open edges) inside the hunt's bounds and outside its glades, the hunt's OWN arrival search
// (the boss coder's `huntArrivalExists(level, at)`, `rn/phantom-ambush-hunt` b8e43637) finds an appear point: zero
// unanswerable cells but the KNOWN ones below, each named by seed and position (the lead's ruling, 2026-12-22). A cell where a solid crowds the body's footprint counts only if a real body placed there stands (the
// motor's test, as the movement coder's placed stands): D6's 0.40 m slit is no place to stand (the lead's ruling).
// Seeds 1–3 by default; the other nine in the long form (`JOURNEY_LONG=1`), which is where the known cells are checked.
// Skips, saying so, on a head without that export (the lead assembles the forest head with both).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import type { Vec3 } from '../../core/math';
import { checkAppear, edgeToleranceFor, HUNT_EDGE_TOLERANCE } from '../../mechanics/phantom/appear';
import { HUNT } from '../../mechanics/phantom/hunt';
import { createPlayer } from '../../mechanics/player';
import { PHANTOM } from '../../mechanics/shared/tuning';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { FOREST_HUNT, huntReach, inPolygon } from './forestHunt';
import { longForm } from './mode';

const phantom = (await import('../../mechanics/phantom/phantom')) as Record<string, unknown>;
const arrive = phantom.huntArrivalExists as ((level: Level, at: Vec3) => boolean) | undefined;
const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
/** THE KNOWN UNANSWERABLE CELLS (the lead's ruling): steep ground, AWAITING THE HUNT's APPEAR-CHECK FIX. Exactly these: any
 *  other cell fails its seed, and so does one of these once it is answered (or is no longer a place to stand): take it off. */
const KNOWN: { seed: number; x: number; y: number; z: number }[] = [
  { seed: 9, x: 35, y: 67.65, z: 603 },
  { seed: 11, x: -45, y: 68.47, z: 566 },
];
/**
 * THE SAME ANSWER, SOONER. `huntArrivalExists` is "the hunt's randomised pass, OR any point of its own bands" (`arrivalSweep`:
 * every 0.1 m × 1°, every ground level, each by `checkAppear`). Neighbouring cells are mostly answered from the same bearing
 * and distance, so before the shipped search runs, the band points that answered the last few cells are tried, then a coarse
 * pick of the bands: each is a point of that same sweep, tested by the same check. One accepted = the sweep would accept it;
 * none = the shipped search decides, whole. No cell is skipped and no answer can change (`ARRIVAL_CHECK=1` proves it: every
 * cell asked both ways).
 */
const RINGS: [number, boolean][] = [];
for (let r: number = HUNT.closeRing[0]; r <= HUNT.closeRing[HUNT.closeRing.length - 1] + 1e-9; r += 0.1) RINGS.push([r, true]);
const FAR = RINGS.length;
for (let r: number = PHANTOM.appearDistMin; r <= PHANTOM.appearDistMax + 1e-9; r += 0.1) RINGS.push([r, false]);
const COARSE: [number, number][] = [];
for (let i = FAR; i < RINGS.length; i += 10) for (let k = 0; k < 360; k += 15) COARSE.push([i, k]);
type Probe = (this: { appearFilter(): Parameters<typeof checkAppear>[6]; arrivalProbe: unknown }, ctx: Parameters<typeof checkAppear>[0], p: Parameters<typeof checkAppear>[2]) => boolean;
const quick = { on: true, hits: [] as [number, number][] };
if (arrive) {
  const proto = (phantom.PhantomActor as { prototype: { arrivalProbe: Probe; arrivalSweep(ctx: unknown, p: unknown): boolean } }).prototype;
  const shipped = proto.arrivalProbe;
  proto.arrivalProbe = function (ctx, p) {
    const point = ([i, k]: [number, number], filter: Parameters<typeof checkAppear>[6]) => {
      const [r, atMark] = RINGS[i];
      const a = (k * Math.PI) / 180;
      const x = p.pos.x + Math.sin(a) * r;
      const z = p.pos.z + Math.cos(a) * r;
      let last = Infinity;
      for (const top of [p.pos.y + 6.5, p.pos.y + 4, p.pos.y + 2, p.pos.y + 0.5, p.pos.y - 1, p.pos.y - 2.5]) {
        const g = ctx.physics.groundHeight(x, z, top + 0.05).y;
        if (!Number.isFinite(g) || Math.abs(g - last) < 0.05) continue;
        last = g;
        if (checkAppear(ctx, this as never, p, p.pos, { x, y: g + 0.001, z }, undefined, filter, { allowView: true, atMark }) === null) return true;
      }
      return false;
    };
    // (`huntControllerFor` is set up by the shipped pass: the first cell of a level goes through it whole)
    if (quick.on && (this as unknown as { hc: unknown }).hc) {
      const role = (this as unknown as { hRole: string }).hRole;
      (this as unknown as { hRole: string }).hRole = 'striker';
      try {
        const filter = this.appearFilter();
        const hit = edgeToleranceFor(HUNT_EDGE_TOLERANCE, () => quick.hits.find((q) => point(q, filter)) ?? COARSE.find((q) => point(q, filter)));
        if (hit) {
          quick.hits = [hit, ...quick.hits.filter((q) => q !== hit)].slice(0, 8);
          return true;
        }
      } finally {
        (this as unknown as { hRole: string }).hRole = role;
      }
    }
    return shipped.call(this, ctx, p);
  };
}
const CHECK = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ARRIVAL_CHECK;
const cell = (q: { x: number; y: number; z: number }) => `(${q.x}, ${q.y.toFixed(2)}, ${q.z})`;

describe('every standable or wadeable cell inside the hunt is one a hunter can arrive for (the lead\'s rule)', () => {
  if (!arrive) {
    it.skip('the hunt\'s arrival search (`huntArrivalExists`, rn/phantom-ambush-hunt) is not on this head: skipped until the forest head carries both', () => {});
    return;
  }
  for (const seed of SEEDS)
    it(`seed ${seed}: no unanswerable cell (1 m) but the known ones`, { timeout: 1_800_000 }, () => {
      const tb = performance.now();
      const L = buildJourney(seed);
      const built = performance.now() - tb;
      const hunt = L.hunts!.find((h) => h.id === FOREST_HUNT.id)!;
      const reach = huntReach(L);
      const phys = new PhysicsWorld(L);
      // (a place he can STAND — the motor's own test, as the movement coder's placed stands: where a solid overlaps the body's
      // footprint (r 0.35 m) above the ground, a real body is placed there and must be grounded on that ground after 4 ticks;
      // a cell where it is not (inside D6's 0.40 m slit, a wedge between boxes) is no place to stand and is skipped, and listed)
      const sim = new Sim(structuredClone(L));
      const body = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
      sim.add(body);
      const R = 0.35;
      const crowded = (x: number, z: number, y: number) =>
        L.solids.find((so) => so.box.max.y > y + 0.05 && so.box.min.y < y + 1.7 && Math.hypot(Math.max(so.box.min.x - x, 0, x - so.box.max.x), Math.max(so.box.min.z - z, 0, z - so.box.max.z)) < R);
      const stands = (x: number, y: number, z: number) => {
        body.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 4; k++) sim.step(emptyInput(), FIXED_DT);
        return body.motor.grounded && Math.hypot(body.pos.x - x, body.pos.z - z) < 0.3 && Math.abs(body.pos.y - y) < 0.3;
      };
      const skipped: string[] = [];
      const bad: string[] = [];
      const differ: string[] = [];
      quick.hits = [];
      let n = 0;
      const t0 = performance.now();
      const xs = hunt.bounds.map((p) => p.x);
      const zs = hunt.bounds.map((p) => p.z);
      for (let x = Math.ceil(Math.min(...xs)); x <= Math.max(...xs); x++)
        for (let z = Math.ceil(Math.min(...zs)); z <= Math.max(...zs); z++) {
          if (!reach.has(x, z) || !inPolygon(hunt.bounds, x, z)) continue;
          if ((hunt.glades ?? []).some((g) => Math.hypot(x - g.pos.x, z - g.pos.z) <= g.radius)) continue;
          const top = phys.groundHeight(x, z);
          if (!Number.isFinite(top.y)) continue;
          const by = crowded(x, z, top.y);
          // (a gap narrower than the body — TWO solids each inside the footprint by more than 0.1 m, as at the bottom of D6's
          // 0.40 m slit — is no place to stand whatever a body placed there does: the motor does not push a body out of boxes
          // on both sides, and no player can get in; one solid alone is the motor's own test, as before)
          const deep =
            L.solids.filter((so) => so.box.max.y > top.y + 0.05 && so.box.min.y < top.y + 1.7 && Math.hypot(Math.max(so.box.min.x - x, 0, x - so.box.max.x), Math.max(so.box.min.z - z, 0, z - so.box.max.z)) < R - 0.1).length >= 2;
          if (by && (deep || !stands(x, top.y, z))) {
            skipped.push(`(${x}, ${top.y.toFixed(2)}, ${z}) by ${by.tag ?? by.material ?? 'solid'} #${by.id}`);
            continue;
          }
          n++;
          const ok = arrive(L, { x, y: top.y, z });
          if (CHECK) {
            quick.on = false;
            if (arrive(L, { x, y: top.y, z }) !== ok) differ.push(cell({ x, y: top.y, z }));
            quick.on = true;
          }
          if (!ok) bad.push(cell({ x, y: top.y, z }));
        }
      const ms = performance.now() - t0;
      const notSlit = skipped.filter((q) => !/spur-slit/.test(q));
      console.log(`ARRIVAL seed ${seed}: skipped ${skipped.length} cells where no body stands (${skipped.length - notSlit.length} in D6's slit${notSlit.length ? '; OTHERS: ' + notSlit.join(' ') : ''})`);
      console.log(`ARRIVAL seed ${seed}: ${n} cells, ${bad.length} unanswerable; build ${(built / 1000).toFixed(1)} s, sweep ${(ms / 1000).toFixed(1)} s (${((ms / Math.max(1, n)) * 1000).toFixed(0)} µs a call)${bad.length ? ': ' + bad.slice(0, 30).join(' ') : ''}`);
      if (CHECK) console.log(`ARRIVAL seed ${seed}: asked both ways, ${differ.length} answers differ`);
      expect(differ, 'cells the shortcut answers differently from the shipped search').toEqual([]);
      const known = KNOWN.filter((q) => q.seed === seed).map(cell);
      expect(bad.filter((q) => !known.includes(q)).slice(0, 30), 'unanswerable cells not on the known list').toEqual([]);
      expect(known.filter((q) => !bad.includes(q)), 'known cells now answered (or no place to stand): take them off the list').toEqual([]);
    });
});
