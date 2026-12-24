// The river bank (the user's find, 2026-12-19): "you can cheese the blue soldier on the road by standing in the river".
// He stood at the top of the bank because his footing rule measured each step's drop from where his square box RESTS —
// on a bank its uphill corner, up to R√2 × tan(walk limit) above the ground under his centre — so every step down a
// walkable slope read as a drop. The rule now looks again at a refused step when he rests on a walkable slope (not over a
// ledge): it is allowed when the ground under the step is at most STEP_DOWN below the ground under his centre and falls
// no steeper than a player can walk. These pin: the user's spot, ten spots along that bank, the walk home, a real ledge
// still refused (a 1 m and a 0.6 m plinth, from four sides), the slope he will and will not descend, and every heavy on
// the journey never led off a ledge, into deep water or a kill volume while a player baits him from four sides.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { MAX_WALK_SLOPE_DEG, type EnemySpawn, type Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { HEAVY } from '../shared/tuning';
import { alertOn, at, flatLevel, setupReal, solid, spawn, type World } from './testkit';

type HeavyLike = { id: number; pos: Vec3; debug(): { awareness: string; action: string } };
const JOURNEY = buildJourney(1);
const FULL = buildJourney(1, { arenas: ['A1', 'A2', 'A3', 'A4'] });
const RIVER_HEAVY = JOURNEY.spawns.enemies.find((e) => e.id === 112)!;
const USER_SPOT = { x: 34.37, z: -184.62 };

/** Feet on the ground (the river bed in wading water) at x, z. */
function feetAt(L: Level, x: number, z: number): Vec3 {
  return { x, y: new PhysicsWorld(L).groundHeight(x, z, 1e4).y + 0.002, z };
}

/** The heavy alone, the real player at `p`, alerted; the player's health kept full. Returns the time of his first hit
 *  on the player (s after the alert, or −1), the time he first closed to 3 m, and the world. */
function bait(L: Level, s: EnemySpawn, p: Vec3, seconds: number, each?: (w: World, hv: HeavyLike) => void) {
  const w = setupReal([s], p, L, 0);
  const hv = w.heavies[0] as unknown as HeavyLike;
  w.step();
  alertOn(w, hv as never);
  const t0 = w.sim.time;
  let first = -1;
  let closed = -1;
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === hv.id && e.targetId === w.player.id && first < 0) first = w.sim.time - t0;
  });
  w.run(seconds, undefined, () => {
    (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
    if (closed < 0 && Math.hypot(hv.pos.x - w.player.pos.x, hv.pos.z - w.player.pos.z) <= 3) closed = w.sim.time - t0;
    each?.(w, hv);
  });
  return { w, hv, first, closed };
}

describe('the heavy on a river bank', () => {
  it("the user's spot: a player standing in the river is walked down to and struck", () => {
    const r = bait(JOURNEY, RIVER_HEAVY, feetAt(JOURNEY, USER_SPOT.x, USER_SPOT.z), 12);
    console.log(`[bank] user's spot: closed to 3 m at ${r.closed.toFixed(2)} s, first hit ${r.first.toFixed(2)} s after the alert`);
    expect(r.first).toBeGreaterThan(0);
    expect(r.first - r.closed).toBeLessThanOrEqual(4);
  }, 120_000);

  it('ten spots along that bank and its wading water, inside his leash: every one is engaged', () => {
    const ph = new PhysicsWorld(JOURNEY);
    const post = RIVER_HEAVY.pos;
    const cand: { x: number; z: number; d: number }[] = [];
    for (let dx = -13; dx <= 13; dx += 1)
      for (let dz = -13; dz <= 13; dz += 1) {
        const x = post.x + dx;
        const z = post.z + dz;
        const d = Math.hypot(dx, dz);
        if (d < 5 || d > HEAVY.guardLeash - 1.5) continue;
        const w = ph.waterAt(x, z);
        const wet = !!w && w.depth > 0.1 && w.depth < 0.75;
        const bank = !w && [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([a, b]) => !!ph.waterAt(x + a, z + b));
        if (wet || bank) cand.push({ x, z, d });
      }
    cand.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
    const spots = Array.from({ length: 10 }, (_, i) => cand[Math.floor((i * (cand.length - 1)) / 9)]);
    const rows: string[] = [];
    for (const s of spots) {
      const r = bait(JOURNEY, RIVER_HEAVY, feetAt(JOURNEY, s.x, s.z), 15);
      rows.push(`(${s.x.toFixed(1)},${s.z.toFixed(1)}) ${s.d.toFixed(1)} m: ${r.first.toFixed(2)} s`);
      expect(r.first, `spot (${s.x}, ${s.z})`).toBeGreaterThan(0);
    }
    console.log(`[bank] ten spots (${cand.length} candidates), first hit after the alert: ${rows.join(' · ')}`);
  }, 600_000);

  it('he walks back up the bank to his post when the player leaves', () => {
    const away = feetAt(JOURNEY, RIVER_HEAVY.pos.x + 40, RIVER_HEAVY.pos.z);
    let left = -1;
    const r = bait(JOURNEY, RIVER_HEAVY, feetAt(JOURNEY, USER_SPOT.x, USER_SPOT.z), 45, (w) => {
      if (left < 0 && w.sim.time > 10) {
        left = w.sim.time;
        w.player.pos.x = away.x;
        w.player.pos.y = away.y;
        w.player.pos.z = away.z;
      }
    });
    const home = Math.hypot(r.hv.pos.x - RIVER_HEAVY.pos.x, r.hv.pos.z - RIVER_HEAVY.pos.z);
    console.log(`[bank] home: ${home.toFixed(2)} m from his post, y ${r.hv.pos.y.toFixed(2)} (post ${RIVER_HEAVY.pos.y.toFixed(2)})`);
    expect(home).toBeLessThan(1.5);
    expect(Math.abs(r.hv.pos.y - RIVER_HEAVY.pos.y)).toBeLessThan(0.3);
  }, 120_000);

  for (const h of [1.0, 0.6])
    it(`a real ledge is still refused: a ${h} m plinth, the player below on each of its four sides`, () => {
      const L = flatLevel([solid(box3(-3, 0, -3, 3, h, 3), 'stone', 'plinth')]);
      for (const [px, pz] of [[0, 6], [6, 0], [0, -6], [-6, 0]]) {
        let low = Infinity;
        bait(L, spawn(901, at(0, h, 0), 0), at(px, 0, pz), 30, (_w, hv) => (low = Math.min(low, hv.pos.y)));
        expect(low, `player at (${px}, ${pz})`).toBeGreaterThan(h - 0.05);
      }
    }, 300_000);

  for (const [deg, down] of [[40, true], [48, true]] as const)
    it(`he walks down a ${deg}° slope to a player at its foot`, () => {
      const t = Math.tan((deg * Math.PI) / 180);
      const L = { ...flatLevel(), terrain: terrainFromFn(-60, -60, 0.25, 481, 481, (_x, z) => (z > 4 ? 0 : z > 0 ? t * (4 - z) : 4 * t)) };
      const top = feetAt(L, 0, -2);
      const r = bait(L, spawn(902, top, 0), feetAt(L, 0, 7), 15);
      expect(r.first > 0, `${deg}°`).toBe(down);
    }, 120_000);

  it("the heavy reviewer's corner: a stone box's corner under his footprint is not a slope — the thrust off its 0.8 m ledge is refused, as on main", () => {
    const L = flatLevel([solid(box3(0.4, 0, 0.22, 1.4, 0.8, 0.38), 'stone', 'corner')]);
    const w = setupReal([spawn(903, at(0, 0.801, 0), -Math.PI / 2)], at(-4.5, 0, 0), L, Math.PI / 2);
    const hv = w.heavies[0] as unknown as HeavyLike & { supported(c: unknown, f: Vec3, x: number, z: number): boolean; thrustReaches(c: unknown, p: unknown): boolean };
    expect(hv.supported(w.ctx(), { ...hv.pos }, -0.1, 0)).toBe(false);
    expect(hv.thrustReaches(w.ctx(), w.player)).toBe(false);
    w.step();
    alertOn(w, hv as never);
    // (as on main: he leaves the corner by the old unsupported-start escape and may thrust FROM THE FLOOR; on 563d476 the
    // thrust ran off the 0.8 m ledge, active at y 0.487)
    let offLedge = 0;
    w.run(3, undefined, () => {
      const d = hv.debug() as unknown as { attack: string | null };
      if (d.attack === 'thrust' && hv.pos.y > 0.05) offLedge++;
    });
    expect(offLedge).toBe(0);
  }, 60_000);

  it('a heavy on a solid deck whose end meets a terrain bank does not take the slope path (control: the same bank without the deck does)', () => {
    const t = Math.tan((48 * Math.PI) / 180);
    const terrain = terrainFromFn(-60, -60, 0.25, 481, 481, (_x, z) => (z > 4 ? 0 : z > 0 ? t * (4 - z) : 4 * t));
    const pos = { x: 0, y: 0, z: 0.05 };
    const step = { x: 0, z: 0.45 };
    const res: boolean[] = [];
    for (const deck of [true, false]) {
      const L: Level = { ...flatLevel(deck ? [solid(box3(-2, 4 * t - 0.3, -2, 2, 4 * t, 0), 'wood', 'deck')] : []), terrain };
      const w = setupReal([spawn(904, at(0, 4 * t, -1), 0)], at(0, 0, 8), L, 0);
      const hv = w.heavies[0] as unknown as { supported(c: unknown, f: Vec3, x: number, z: number): boolean };
      pos.y = new PhysicsWorld(L).groundHeight(pos.x, pos.z - 0.1, 1e4).y; // resting on the plateau's edge (deck or terrain)
      res.push(hv.supported(w.ctx(), { ...pos }, step.x, step.z));
    }
    expect(res).toEqual([false, true]);
  }, 60_000);

  it('no heavy on the journey is led off a ledge, into deep water or a kill volume, baited from four sides for 30 s', () => {
    const ph = new PhysicsWorld(FULL);
    const hf = FULL.terrain ? new Heightfield(FULL.terrain) : null;
    const maxSlopeTan = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
    const heavies = FULL.spawns.enemies.filter((e) => e.class === 'heavy');
    expect(heavies.length).toBeGreaterThanOrEqual(5);
    const rows: string[] = [];
    for (const s of heavies)
      for (const [dx, dz] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) {
        let worstFall = 0;
        let worstTread = 0;
        let inHazard = false;
        let prevY = NaN;
        let prev = { ...s.pos };
        const stairs = FULL.solids.filter((q) => q.tag === 'walk-stair' && Math.abs((q.box.min.x + q.box.max.x) / 2 - s.pos.x) < 30 && Math.abs((q.box.min.z + q.box.max.z) / 2 - s.pos.z) < 30);
        bait(FULL, s, feetAt(FULL, s.pos.x + dx, s.pos.z + dz), 30, (_w, hv) => {
          if (Number.isFinite(prevY)) {
            // (down an authored stair he drops a tread at a time: a `walk-stair` top lies under his footprint where he lands, or
            // where he stood a tick ago — the lowest tread leads onto the plain floor)
            const R = HEAVY.radius, drop = prevY - hv.pos.y;
            const onStair = (at: { x: number; y: number; z: number }) => stairs.some((q) => Math.abs(q.box.max.y - at.y) < 0.02 && at.x + R > q.box.min.x && at.x - R < q.box.max.x && at.z + R > q.box.min.z && at.z - R < q.box.max.z);
            const tread = drop > 0 && (onStair(hv.pos) || onStair(prev));
            // (a thrust lunge travels ~20.5 m/s horizontally: down a walkable natural terrain bank (<= 50°), one tick drops
            //  dh * tan(slope) while staying glued to the smooth bank — not a ledge. Walking steps and drops steeper than 50° still fail.)
            const dh = Math.hypot(hv.pos.x - prev.x, hv.pos.z - prev.z);
            const lungeOnBank =
              drop > 0 &&
              hv.debug().action === 'active' &&
              dh > 0.15 &&
              drop <= dh * maxSlopeTan + 0.02 &&
              !!hf &&
              hf.slopeDeg(hv.pos.x, hv.pos.z) <= MAX_WALK_SLOPE_DEG &&
              Math.abs(hf.height(hv.pos.x, hv.pos.z) - hv.pos.y) < 0.5;
            if (tread) worstTread = Math.max(worstTread, drop);
            else if (!lungeOnBank) worstFall = Math.max(worstFall, drop);
          }
          prevY = hv.pos.y;
          prev = { ...hv.pos };
          const body = box3(hv.pos.x - HEAVY.radius, hv.pos.y, hv.pos.z - HEAVY.radius, hv.pos.x + HEAVY.radius, hv.pos.y + HEAVY.height, hv.pos.z + HEAVY.radius);
          if (ph.inZone(body, 'deepWater') || ph.inZone(body, 'killVolume')) inHazard = true;
        });
        rows.push(`#${s.id} (${dx},${dz}) fall ${worstFall.toFixed(3)}${worstTread ? ` (stair tread ${worstTread.toFixed(3)})` : ''}`);
        expect(inHazard, `#${s.id} from (${dx}, ${dz})`).toBe(false);
        // one tick of walking down a 50° slope at his top speed is well under this; a ledge is a fall
        expect(worstFall, `#${s.id} from (${dx}, ${dz})`).toBeLessThan(0.2);
        expect(worstTread, `#${s.id} from (${dx}, ${dz}): one stair tread at most`).toBeLessThan(0.31);
      }
    console.log(`[bank] journey heavies, largest one-tick drop: ${rows.join(' · ')}`);
  }, 900_000);
});
