// THE CREST ROUND THE SHELF BY THE BANDIT KING's SEAL (`kingShelf.ts`), on the finished journey, against the same level without it:
//  - HEIGHT (the lead): every point of both crests ≥ 9.5 m over every place the reach model gets to within 40 m, the fort's walls and tower
//    included; and the model gets to no stone and to no place on the shelf behind, seeds 4, 5 and 11 by name (there it did);
//  - THE REAL PLAYER leaps at the west crest, 5,000 times a seed from the best places before it: never on the crest or the shelf;
//  - NO FOOTHOLD: nowhere to stand on it, every 6 cm, but under its stones; the real player, dropped along it and run at it from the
//    fort's side, never rests on it and never gets over it;
//  - THE ARENA AUDIT's PLACE B by name: from the parapet (-17.5, 13.0, -118.5) and the merlons (-23.5, 13.8, -126.5) the model came down at
//    x -28.5 … -19.5, z -105.5 … -100.5 (18 m; seeds 1 – 3 together). Nothing there is left to stand on before the crest, the crest is 9.5 m
//    over the take-off on every line to what lies behind it, and the real player's leaps at it end on neither the crest nor the shelf. (Its place A, x -75.5 … -69.5, z -119, belongs to the west side, step 2);
//  - NAMED AND LEFT (the lead, 2026-12-22): the shelf's edge further east. x 30 … 75, z -64 … -56, stands 6.7 … 9.1 m over the highest place he gets
//    to within 40 m, the hillside at about (70, 13, -88) (by the reach model, seeds 1 – 12: 7.9 7.8 7.1 7.8 7.2 8.6 7.5 8.1 8.0 8.0 8.7 6.7): under the
//    guard's 9.5 m, but 29 … 40 m away, and on bare earth he lands nothing 4 m up at any distance. WHAT CLOSES IT: the sakura maze's cut
//    takes that hillside down to 6.2 m, and its ridges. If the maze is not on main when the WEST crest merges, that branch raises this edge.
//    And (-8, 19.6, -54), 9.4 m on seeds 5 and 6, accepted;
//  - NOTHING ELSE MOVES outside its box, ids included; the road, the stairs, the fort and its court not at all;
//  - THE KING FIGHTS THE SAME.
// Seeds 1, 4, 5, 11; JOURNEY_LONG=1: 1 – 12 (the model also 100).
import { describe, expect, it } from 'vitest';
import { type Actor, FIXED_DT, type Level, MAX_WALK_SLOPE_DEG } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { components } from '../game/registry';
import { CLOSURE_OPTS, reachClosure } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { KING_SHELF, KING_SHELF_OF, KING_SHELF_ON } from './kingShelf';
import { capDrops, CHAINS, chainStep, realPlayer } from './realTries.testkit';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 4, 5, 11];
/** the sides that are switched on (`KING_SHELF.west.on`: the west crest can be taken out by itself) */
const SIDES = (['west', 'east'] as const).filter((q) => KING_SHELF[q].on);
const [OVER, NEAR, BODY] = [9.5, 40, 0.35];
const LIP = KING_SHELF.north.lip;
/** the top of the wall across the valley where it runs into the shelf (the sakura coder's line, x 24, z -84 … -58) */
const WALL_TOP = 16.25;
/** where the REAL player stands (`motor.ts`; `realStandable` in `forestGround.ts`) */
function stands(hf: Heightfield, x: number, z: number): boolean {
  if (hf.slopeDeg(x, z) <= 50.74) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (BODY * n.x) / l, z - (BODY * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}
const built = (seed: number, on: boolean): Level => {
  KING_SHELF_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    KING_SHELF_ON.on = true;
  }
};

/** WHAT HE GETS TO on the near side: the reach model from every start before the King's seal, the seal shut (his own door open, as it is before
 *  the fight), no Phase (it comes with the third boss): ground, walls, merlons, the tower */
type Place = { x: number; y: number; z: number; solid: number };
function reached(L: Level): Place[] {
  const f = L.forts.find((q) => q.id === 1)!;
  const seal = f.seal!;
  const line = Math.min(...seal.map((b) => b.min.z));
  const dom = { x0: -132, z0: -230, x1: 100, z1: -20 };
  const starts = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((q) => q.x > dom.x0 && q.x < dom.x1 && q.z > dom.z0 && q.z < line - 1).map((q) => ({ x: q.x, y: q.y, z: q.z }));
  expect(starts.length, 'starts before his seal').toBeGreaterThan(0);
  CLOSURE_OPTS.phase = 'never';
  try {
    const c = reachClosure(L, dom, starts, seal);
    return c.nodes.flatMap((n, i) => (c.reached[i] ? [{ x: n.x, y: n.y, z: n.z, solid: n.solid?.id ?? -1 }] : []));
  } finally {
    CLOSURE_OPTS.phase = 'auto';
  }
}
/** the places of it on the shelf behind either crest, or on a stone */
const onShelf = (P: Place[], caps: Set<number>) =>
  P.filter((q) => caps.has(q.solid) || (q.solid === -1 && ((q.x > -100 && q.x < -46 && q.z > -126 && q.z < -84 && q.y > 13) || (q.x > -33 && q.x < -8 && q.z > -104 && q.z < -60 && q.y > KING_SHELF.shelf))));

// THE MODEL gets to no stone and to no place on the shelf (the lead's first point). WHAT THIS ROW DOES NOT SHOW: with the jump rows it has on this
// branch it gets to none without the crests either; the way up on seeds 4, 5 and 11 is the arena audit's verdict tier's (its newer rows), and so
// is the proof that it is gone (its search, run on this branch's head)
describe('the reach model with his seal shut', () => {
  for (const seed of longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 100] : [1, 4, 5, 11])
    it(`seed ${seed}`, () => {
      const on = built(seed, true);
      const all = KING_SHELF_OF.get(on)!;
      const P = reached(on);
      const over = onShelf(P, new Set([...all.west.caps, ...all.east.caps]));
      const without = onShelf(reached(built(seed, false)), new Set());
      console.log(`KING MODEL seed ${seed}: ${P.length} places reached; on the shelf or a stone ${over.length} (without the crests ${without.length})`);
      expect(over.slice(0, 10), 'places on the shelf or on a stone').toEqual([]);
    }, 1_200_000);
});

describe("the crests round the shelf by the Bandit King's seal", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const off = built(seed, false);
      const on = built(seed, true);
      const all = KING_SHELF_OF.get(on)!;
      expect(all, 'the record').toBeTruthy();
      const bad: string[] = [];
      const note = (s: string) => bad.length < 60 && bad.push(s);
      const hf = new Heightfield(on.terrain);
      const mine = new Set([...all.west.caps, ...all.east.caps]);
      const every = on.solids.filter((s) => mine.has(s.id)).map((s) => s.box);
      const under = (x: number, z: number) => every.some((c) => x > c.min.x - BODY && x < c.max.x + BODY && z > c.min.z - BODY && z < c.max.z + BODY);

      const low = reached(on);
      const sim = new Sim(on);
      const { p, airSpins } = realPlayer(sim, { x: 0, y: 40, z: -110 });
      const TAKEOFF: [string, number, number, number][] = [['parapet', -17.5, 13, -118.5], ['merlon', -23.5, 13.8, -126.5], ['merlon', -23.5, 13.8, -119.5], ['stair block', 9, 14, -119], ['tower', 11, 16, -119]];
      for (const side of SIDES) {
      const E = KING_SHELF[side];
      const rec = all[side];
      const own = new Set(rec.caps);
      const caps = on.solids.filter((s) => own.has(s.id)).map((s) => s.box);
      let least = Infinity;
      let at = '';
      for (const [x, z] of rec.crest)
        for (const { x: a, y, z: b } of low) if (Math.hypot(a - x, b - z) <= NEAR && hf.height(x, z) - y < least) (least = hf.height(x, z) - y), (at = `(${x}, ${hf.height(x, z).toFixed(1)}, ${z}) over (${a.toFixed(0)}, ${y.toFixed(1)}, ${b.toFixed(0)})`);
      expect(least, `the ${side} crest's least height, ${at}`).toBeGreaterThanOrEqual(OVER);

      // NOWHERE TO STAND on the crest, its slope and the rim before it (behind it is shelf)
      const crest = new Set(rec.crest.map(([x, z]) => `${x},${z}`));
      const rim = rec.rim.filter(([, z]) => z <= E.z1);
      let n = 0;
      for (let z = E.z0 - 1; z <= E.z1; z += 0.0625)
        for (let x = E.x0 - 1; x <= E.x1 + 1; x += 0.0625) {
          const y = hf.height(x, z);
          if (y < 12.7 || !stands(hf, x, z) || under(x, z)) continue;
          // (its cell's own corners: a cell with a rim corner is the slope or the face)
          const [cx, cz] = [2 * Math.floor(x / 2), 2 * Math.floor(z / 2)];
          const corners = [[cx, cz], [cx + 2, cz], [cx, cz + 2], [cx + 2, cz + 2]];
          if (!corners.some(([a, b]) => rim.some(([p, q]) => p === a && q === b)) || corners.every(([a, b]) => !crest.has(`${a},${b}`) && hf.height(a, b) > KING_SHELF.shelf)) continue;
          if (n++ < 12) note(`he stands at (${x}, ${y.toFixed(1)}, ${z}), ${hf.slopeDeg(x, z).toFixed(0)}°`);
        }

      let between = Infinity;
      let where = '';
      let lines = 0;
      if (side === 'east') {
      // PLACE B: every place left to stand on the shelf has the crest 9.5 m over the take-off on the straight line to it, from each take-off.
      // (one in FRONT of the crest, on today's rim, has nothing between: that is what the audit's landings were)
      for (let z = -107; z <= E.z1 - 1; z += 0.5)
        for (let x = -33; x <= E.x1 - 1; x += 0.5) {
          const y = hf.height(x, z);
          if (y < 12.7 || !stands(hf, x, z) || under(x, z)) continue;
          for (const [name, tx, ty, tz] of TAKEOFF) {
            const l = Math.hypot(x - tx, z - tz);
            if (l > 45) continue;
            lines++;
            let top = -Infinity;
            for (let d = 0; d <= l; d += 0.25) top = Math.max(top, hf.height(tx + ((x - tx) * d) / l, tz + ((z - tz) * d) / l));
            if (top - ty < between) (between = top - ty), (where = `${name} (${tx}, ${tz}) to (${x}, ${y.toFixed(1)}, ${z})`);
          }
        }
      expect(between, `place B: the crest over the take-off, ${where}`).toBeGreaterThanOrEqual(OVER);

      // THE EDGE FURTHER EAST, named and left: it does not get lower. (Here over the 2 m grid's vertices he could stand on, walked to or not:
      // 7.8 m on the worst seed, 12; the model, with its own nodes between them, has 6.7 there)
      let further = Infinity;
      let furtherAt = '';
      for (let x = 30; x <= 74; x += 2)
        for (let z = -66; z <= -54; z += 2) {
          const y = hf.height(x, z);
          if (y < 19 || !stands(hf, x, z)) continue;
          for (let a = x - 40; a <= x + 40; a += 2)
            for (let b = Math.max(-126, z - 40); b <= z; b += 2) {
              const t = hf.height(a, b);
              if (t < y - 3 && b < -64 && Math.hypot(a - x, b - z) <= NEAR && y - t < further && stands(hf, a, b)) (further = y - t), (furtherAt = `(${x}, ${y.toFixed(1)}, ${z}) over (${a}, ${t.toFixed(1)}, ${b}), ${Math.hypot(a - x, b - z).toFixed(0)} m`);
            }
        }
      console.log(`KING FURTHER EAST seed ${seed}: ${further.toFixed(1)} m, ${furtherAt}`);
      expect(further, `the shelf's edge at x 30 … 75, ${furtherAt}`).toBeGreaterThanOrEqual(7.7);

      }
      // THE REAL PLAYER, dropped along it and run at it from outside
      const near = (x: number, z: number, m = 0) => x >= E.x0 - m && x <= E.x1 + m && z >= E.z0 - m && z <= E.z1 + m;
      const over = (x: number, z: number) => hf.height(x, z) > KING_SHELF.shelf && !near(x, z, 0.01) ;
      let tries = 0;
      const go = (x: number, z: number, vx: number, vz: number) => {
        tries++;
        const top = Math.max(hf.height(x, z), ...caps.filter((c) => x > c.min.x - 2 && x < c.max.x + 2 && z > c.min.z - 2 && z < c.max.z + 2).map((c) => c.max.y));
        p.respawn({ x, y: top + 1, z }, sim.context(emptyInput(), FIXED_DT));
        Object.assign(p.body.vel, { x: vx, y: 0, z: vz });
        for (let k = 0; k < 300; k++) {
          const input = { ...emptyInput(), move: { x: 0, y: vx || vz ? 1 : 0 }, cameraYaw: Math.atan2(vx, vz) } as ReturnType<typeof emptyInput>;
          sim.step(input, FIXED_DT);
          const q = p.pos;
          if (q.y < 12) return;
          const cell = [2 * Math.floor(q.x / 2), 2 * Math.floor(q.z / 2)];
          const onIt = [[0, 0], [2, 0], [0, 2], [2, 2]].some(([a, b]) => rim.some(([c, d]) => c === cell[0] + a && d === cell[1] + b));
          if (p.body.grounded && onIt) return void note(`from (${x.toFixed(1)}, ${z.toFixed(1)}) he is on his feet at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
          if (over(q.x, q.z) && p.body.grounded) return void note(`from (${x.toFixed(1)}, ${z.toFixed(1)}) he is over it at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
        note(`from (${x.toFixed(1)}, ${z.toFixed(1)}) he is still up at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
      };
      for (const [x, z] of rim) {
        // (outwards: away from the crest beside it)
        const c = rec.crest.filter(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - z)) === 2);
        if (!c.length) continue;
        const [ox, oz] = [x - c.reduce((s, q) => s + q[0], 0) / c.length, z - c.reduce((s, q) => s + q[1], 0) / c.length];
        const l = Math.hypot(ox, oz) || 1;
        for (const f of [-1.1, -0.5, 0, 0.5]) {
          go(x + (ox / l) * f, z + (oz / l) * f, 0, 0);
          go(x + (ox / l) * f, z + (oz / l) * f, (-ox / l) * 12.5, (-oz / l) * 12.5);
        }
      }
      // ON EVERY STONE: a real touch, then his double jump and dash (`capDrops`: the lead's rule for such drops). He must not come to rest on
      // the crest or the rim (what he could do from its top is the shelf behind: he gets no foot on it from below)
      const onCrest = (q: { x: number; y: number; z: number }) => q.y > 12.7 && near(q.x, q.z) && [[0, 0], [2, 0], [0, 2], [2, 2]].some(([a, b]) => rim.some(([c, d]) => c === 2 * Math.floor(q.x / 2) + a && d === 2 * Math.floor(q.z / 2) + b));
      // (he comes from the road before the fort: a return ends there again, before the seal)
      const from = on.checkpoints.map((c) => c.pos).filter((q) => q.z < -170).sort((a, b) => b.z - a.z)[0] ?? on.spawns.player;
      const stones = capDrops(sim, p, caps, seed === 1 ? 5 : 2, onCrest, { grid: 1.2, back: { from, ok: (q) => q.z < -101 && q.y < 15 } });
      // REPORTED, not required (the lead): where a body that does come down on a stone ends. One with its moves left can always jump over
      const ends = { idle: [0, 0], moves: [0, 0] };
      for (const c of caps)
        for (const [kind, yaw] of [['idle', 0], ['moves', 0], ['moves', Math.PI / 2], ['moves', Math.PI], ['moves', -Math.PI / 2]] as const) {
          const [x, z] = [(c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2];
          p.respawn({ x, y: Math.max(...every.filter((q) => x > q.min.x - 1 && x < q.max.x + 1 && z > q.min.z - 1 && z < q.max.z + 1).map((q) => q.max.y)) + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
          let still = 0;
          for (let k = 0; k < 360 && still < 10; k++) {
            const input = { ...emptyInput(), cameraYaw: yaw } as ReturnType<typeof emptyInput>;
            const a = kind === 'idle' ? -1 : k - 32;
            if (a >= 0 && a < 60) (input.move = { x: 0, y: 1 }), (input.down = { ...input.down, forward: true, sprint: true, jump: a < 40 });
            input.pressed = { ...input.pressed, jump: a === 0, dodge: a === 12 };
            sim.step(input, FIXED_DT);
            still = p.body.grounded ? still + 1 : 0;
          }
          ends[kind][0]++;
          if (onShelf([{ x: p.pos.x, y: p.pos.y, z: p.pos.z, solid: -1 }], new Set()).length) ends[kind][1]++;
        }
      for (const f of stones.faults) note(f);
      console.log(`KING STONES ${side} seed ${seed}: ${stones.drops} drops, ${stones.touched} touched, ${stones.moves} moves after it, ${stones.footholds.length} footholds, put back ${stones.rescued} times, ${stones.unplaced} with no clear start; ends on the shelf: ${ends.idle[1]} of ${ends.idle[0]} idle, ${ends.moves[1]} of ${ends.moves[0]} with moves; highest ${stones.highest.toFixed(1)}; the highest place he came to rest (${stones.rest.x.toFixed(1)}, ${stones.rest.y.toFixed(1)}, ${stones.rest.z.toFixed(1)}); ${stones.faults.length} faults`);
      if (side === 'east') {
      // (his leaps at place B, from the parapet and the merlon: run-up, jump, double jump, dash, spin, kick)
      let leaps = 0;
      let highest = -Infinity;
      for (const [name, ax, ay, az] of TAKEOFF.slice(0, 2)) {
        const there = on.solids.some((q) => !q.slideTop && Math.abs(q.box.max.y - ay) < 0.15 && ax >= q.box.min.x - 0.6 && ax <= q.box.max.x + 0.6 && az >= q.box.min.z - 0.6 && az <= q.box.max.z + 0.6);
        expect(there, `the ${name} stands where the audit names it`).toBe(true);
        for (let tx = -29; tx <= -19; tx += 0.5)
          for (const [, ...rest] of CHAINS) {
            leaps++;
            const yaw = Math.atan2(tx - ax, -101.5 - az);
            p.respawn({ x: ax, y: ay + 0.05, z: az }, sim.context(emptyInput(), FIXED_DT));
            Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 });
            for (let k = 0; k < 300; k++) {
              // (at full speed from the first tick: no run-up)
              chainStep(sim, p, yaw, k, [1, ...rest]);
              const q = p.pos;
              if (k > 20) highest = Math.max(highest, q.y);
              if (k > 20 && p.body.grounded && q.y > 15) {
                note(`from the ${name} towards (${tx}, -101.5) he is on his feet at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
                break;
              }
              if (k > 60 && q.y < 9) break;
            }
          }
      }
      expect(airSpins(), 'spins that really fired in the air').toBeGreaterThan(leaps / 4);
      console.log(`KING PLACE B seed ${seed}: the crest ≥ ${between.toFixed(2)} m over the take-off on ${lines} lines to the shelf (${where}); ${leaps} leaps from the parapet and the merlon with ${airSpins()} spins in the air, highest ${highest.toFixed(1)}`);
      }
      console.log(`KING SHELF ${side} seed ${seed}: least ${least.toFixed(1)} m, ${at}; rim ${rec.rim.length}, crest ${rec.crest.length} vertices, ${Math.min(...rec.crest.map(([x, z]) => hf.height(x, z))).toFixed(1)} … ${Math.max(...rec.crest.map(([x, z]) => hf.height(x, z))).toFixed(1)} m; ${caps.length} stones, ${rec.hollows} of them in hollows; ${tries} falls and runs`);
      }
      // NOTHING ELSE MOVES
      const t = on.terrain;
      const near = (x: number, z: number, m = 0) => SIDES.some((q) => x >= KING_SHELF[q].x0 - m && x <= KING_SHELF[q].x1 + m && z >= KING_SHELF[q].z0 - m && z <= KING_SHELF[q].z1 + m) || (KING_SHELF.north.on && Math.hypot(x - LIP.x, Math.max(0, z - LIP.z)) <= LIP.r + m && z >= KING_SHELF.north.z0 - m);
      // THE RAISED RIM where the wall across the valley runs into the shelf: 5 m over the wall's top within 10 m of it (the lead). Plain ground, ≤ 0.9 m up
      if (KING_SHELF.north.on) {
        let edge = Infinity;
        let up = 0;
        on.terrain.heights.forEach((h, i) => {
          const [x, z] = [on.terrain.originX + (i % on.terrain.cols) * on.terrain.cellSize, on.terrain.originZ + Math.floor(i / on.terrain.cols) * on.terrain.cellSize];
          if (h < KING_SHELF.shelf || z < KING_SHELF.north.z0 || Math.hypot(x - LIP.x, Math.max(0, z - LIP.z)) > 10) return;
          edge = Math.min(edge, h);
          up = Math.max(up, h - off.terrain.heights[i]);
        });
        console.log(`KING RIM seed ${seed}: ${edge.toFixed(2)} m within 10 m of the wall's end (its top ${WALL_TOP}), raised by at most ${up.toFixed(2)}`);
        expect(edge - WALL_TOP, "the shelf's edge over the wall's top").toBeGreaterThanOrEqual(5);
        expect(up, 'plain ground, no rock').toBeLessThanOrEqual(1);
      }
      let changed = 0;
      t.heights.forEach((h, i) => {
        if (h === off.terrain.heights[i]) return;
        changed++;
        const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
        if (!near(x, z)) note(`height at (${x}, ${z}) moved`);
        // (only where its edge is broken: the corner by the fort, the steps back)
        if (h < off.terrain.heights[i] && !SIDES.some((q) => all[q].cut.includes(i))) note(`lowered at (${x}, ${z})`);
      });
      const has = new Set(on.solids.map((s) => s.id));
      const natural = (s: Level['solids'][number]) => s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'));
      const gone = off.solids.filter((s) => !has.has(s.id) || mine.has(s.id));
      for (const s of gone) if (!natural(s) || !near((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, 4)) note(`solid #${s.id} ${s.tag ?? s.material} gone`);
      const G = new Set(gone.map((s) => s.id));
      const rest = (l: Level) => JSON.stringify(l.solids.filter((s) => !G.has(s.id) && !(l === on && mine.has(s.id))));
      if (rest(off) !== rest(on)) note('another solid changed');
      if (has.size !== on.solids.length) note('two solids with one id');
      console.log(`KING GROUND seed ${seed}: ${changed} vertices changed, ${gone.length} rocks and trees gone`);
      const kept = new Set(on.decor.map((d) => d.id));
      for (const d of off.decor) if (!kept.has(d.id) && !near(d.pos.x, d.pos.z, 4)) note(`decor #${d.id} gone at (${d.pos.x.toFixed(0)}, ${d.pos.z.toFixed(0)})`);
      const was = new Map(off.decor.map((d) => [d.id, JSON.stringify(d)]));
      for (const d of on.decor) if (was.get(d.id) !== JSON.stringify(d) && !near(d.pos.x, d.pos.z, 4)) note(`decor #${d.id} changed`);
      for (const k of ['zones', 'rivers', 'falls', 'paths', 'spawns', 'checkpoints', 'forts', 'pickups', 'sections', 'routes', 'bounds'] as const) if (JSON.stringify(off[k]) !== JSON.stringify(on[k])) note(`the level's ${k} changed`);

      expect(bad).toEqual([]);
    }, 1_200_000);
});

// THE REAL PLAYER AT THE WEST CREST (the lead's first point): 5,000 leaps a seed from the best places the model gets to before it, and by name from
// the three jumps the arena audit's verdict tier made (seeds 4, 5, 11). He gets no foot on the crest or on the shelf behind it
const NAMED: Record<number, [number, number, number, number, number][]> = {
  4: [[-76.5, 14.8, -148.5, -71.5, -121.5]],
  5: [[-76.5, 14.4, -152.5, -71.5, -125.5], [-77.5, 14.5, -152.5, -71.5, -125.5]],
  11: [[-77.5, 12.1, -149.5, -75.5, -125.5]],
};
describe.runIf(KING_SHELF.west.on)('the real player leaps at the west crest', () => {
  for (const seed of [1, 4, 5, 11])
    it(`seed ${seed}`, () => {
      const on = built(seed, true);
      const rec = KING_SHELF_OF.get(on)!.west;
      const hf = new Heightfield(on.terrain);
      const P = reached(on);
      // (from each place he would have to rise least for the distance; the best twelve before each stretch of 6 m)
      const from: [number, number, number, number, number][] = [...(NAMED[seed] ?? [])];
      for (let x0 = -104; x0 < -42; x0 += 6) {
        const c = rec.crest.filter(([x]) => x >= x0 && x < x0 + 6);
        if (!c.length) continue;
        const best = P.map((q) => {
          let m = { cost: Infinity, x: 0, z: 0 };
          for (const [x, z] of c) {
            const d = Math.hypot(x - q.x, z - q.z);
            if (d < 6 || d > 36) continue;
            const cost = hf.height(x, z) - q.y + d * 0.35;
            if (cost < m.cost) m = { cost, x, z };
          }
          return { q, m };
        }).filter((e) => e.m.cost < Infinity).sort((a, b) => a.m.cost - b.m.cost);
        const picked: typeof best = [];
        for (const e of best) if (picked.length < 12 && picked.every((o) => Math.hypot(o.q.x - e.q.x, o.q.z - e.q.z) > 2)) picked.push(e);
        for (const { q, m } of picked) from.push([q.x, q.y, q.z, m.x, m.z]);
      }
      const sim = new Sim({ ...on, spawns: { ...on.spawns, enemies: [] } });
      const { p, airSpins } = realPlayer(sim, { x: 0, y: 40, z: -110 });
      const own = on.solids.filter((q) => rec.caps.includes(q.id)).map((q) => q.box);
      let tries = 0;
      let nearest = Infinity;
      let highest = -Infinity;
      const bad: string[] = [];
      while (tries < 5000)
        for (const [ax, ay, az, bx, bz] of from) {
          const [, ...rest] = CHAINS[tries % CHAINS.length];
          // (spread over ± 14°, and up to 4 m of run at full speed before the edge)
          const yaw = Math.atan2(bx - ax, bz - az) + (((tries * 7) % 15) - 7) * 0.035;
          tries++;
          p.respawn({ x: ax, y: ay + 0.05, z: az }, sim.context(emptyInput(), FIXED_DT));
          Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 });
          const run = 1 + ((tries * 5) % 20);
          for (let k = 0; k < 320; k++) {
            chainStep(sim, p, yaw, k, [run, ...rest]);
            const q = p.pos;
            const c = rec.crest.some(([x, z]) => Math.max(Math.abs(x - q.x), Math.abs(z - q.z)) < 2.5);
            if (c) (highest = Math.max(highest, q.y)), (nearest = Math.min(nearest, ...own.filter((b) => Math.max(b.min.x - q.x, q.x - b.max.x, b.min.z - q.z, q.z - b.max.z) < 1.5).map((b) => b.max.y - q.y)));
            if (p.body.grounded && ((c && q.y > 15) || onShelf([{ x: q.x, y: q.y, z: q.z, solid: -1 }], new Set()).length)) {
              if (bad.length < 12) bad.push(`from (${ax.toFixed(1)}, ${ay.toFixed(1)}, ${az.toFixed(1)}) towards (${bx}, ${bz}) he is on his feet at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
              break;
            }
            if (k > 60 && p.body.grounded) break;
          }
          if (tries >= 5000) break;
        }
      console.log(`KING WEST LEAPS seed ${seed}: ${tries} from ${from.length} places, ${airSpins()} spins in the air; at the crest his feet get to ${highest.toFixed(1)} m, ${nearest.toFixed(1)} m under the nearest stone's top; ${bad.length} on the crest or the shelf`);
      expect(airSpins()).toBeGreaterThan(500);
      expect(bad).toEqual([]);
    }, 1_200_000);
});

// HIS FIGHT DOES NOT CHANGE, on the journey itself: he, his men and the fort's allies against the same player, walking a set course round his
// court (never hurt): every actor's place, health and motion, tick by tick, with the crest and without it.
describe('the Bandit King fights the same with the crest behind his fort', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}`, () => {
      const run = (on: boolean) => {
        const L = built(seed, on);
        const sim = new Sim(L);
        const player = components.createPlayer(sim, L) as unknown as Actor & { health: { invuln: number; hp: number; max: number } };
        components.spawnEnemies(sim, L);
        const king = L.spawns.enemies.find((e) => e.boss === 'banditKing')!.pos;
        const log: string[] = [];
        let seen = 0;
        for (let i = 0; i < 60 * 60; i++) {
          const a = i / 90;
          const [x, z] = [king.x + 5.5 * Math.cos(a), king.z + 5.5 * Math.sin(a)];
          Object.assign(player.pos, { x, y: sim.physics.groundHeight(x, z, king.y + 1.5).y, z });
          player.health.invuln = 5;
          player.health.hp = player.health.max;
          sim.step(emptyInput(), FIXED_DT);
          if (i % 6) continue;
          const near = sim.actors.filter((q) => Math.hypot(q.pos.x - king.x, q.pos.z - king.z) < 60);
          seen = Math.max(seen, near.length);
          log.push(near.map((q) => `${q.id}:${q.pos.x.toFixed(4)},${q.pos.y.toFixed(4)},${q.pos.z.toFixed(4)},${(q as unknown as { view(): { anim: string } }).view().anim}`).join(';'));
        }
        return { text: log.join('\n'), seen, kinds: new Set(log.join(';').split(';').map((q) => q.split(',').pop())).size };
      };
      const [a, b] = [run(false), run(true)];
      console.log(`KING FIGHT seed ${seed}: ${a.text.length} characters of record, ${a.seen} actors, ${a.kinds} motions; ${a.text === b.text ? 'identical' : 'DIFFERENT'}`);
      expect(a.kinds, 'he fights at all').toBeGreaterThan(6);
      expect(a.text === b.text).toBe(true);
    }, 1_200_000);
});
