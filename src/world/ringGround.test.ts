// THE GROUND ROUND THE SUMMER VILLAGE's RING (`ringGround.ts`), on the finished journey with the ring built:
//  - NOTHING TO LEAP FROM: walked from the right bank's floor and from the meadow south of the south wall, no ground over 24.5 m within
//    40 m of the ring, sampled every half metre by the motor's own standing rule;
//  - INSIDE, by the back wall's end: nowhere to stand over 26 m within 40 m of that wall, every 6 cm (x 40 – 80, z 112 – 152); and the REAL
//    player, dropped along the strip and the hill above it from 1.2 m, rests nowhere over 27.5 m there (the lead);
//  - THE HILL IS THE WALL on every row; the floor's width; the bridge's landing level at 22.5;
//  - NOTHING ELSE MOVES: heights change inside the three strips and the landing only; off, the level is what it was.
//  - EVERY ROW OF THE RING HAS ITS HILL (`open` is empty): seeds 1 and 8 always.
// Seed 1; JOURNEY_LONG=1: 1 – 12.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { SUMMER_TOWN_ON, townRuns } from './journey/summerTown';
import { RONIN_LEDGE } from './roninLedge';
import { summerSwitches } from './journey/summerWood';
import { RING_GROUND, RING_GROUND_LAST, RING_GROUND_ON, isBlade } from './ringGround';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const G = RING_GROUND;
const REACH = 40;
/** the back wall as the summer coder has it now (z 157, x -22 … 36, top 34.8) */
const backWall = (x: number, z: number) => Math.hypot(x - Math.max(-22, Math.min(36, x)), z - 157);
/** where the REAL player stands: the walk limit (50.74° walking), or a rounded lip (`forestGround.ts` on the stretch) */
function stands(hf: Heightfield, x: number, z: number): boolean {
  if (hf.slopeDeg(x, z) <= 50.74) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (0.35 * n.x) / l, z - (0.35 * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}
const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); });
/** the cliff by the falls camp always; the ring's ground and the village as asked (never the village without the ground: it throws) */
const built = (seed: number, ground: boolean, town: boolean): Level => {
  undo.push(summerSwitches(true, false));
  RING_GROUND_ON.on = ground;
  SUMMER_TOWN_ON.on = town;
  return buildJourney(seed);
};

describe("the ground round the summer village's ring", () => {
  for (const seed of longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 8])
    it(`seed ${seed}: every row of the floor has its hill behind it`, () => {
      RING_GROUND_LAST.open = ['no ring ground was built'];
      built(seed, true, true);
      console.log(`RING OPEN seed ${seed}: ${RING_GROUND_LAST.open.join(', ') || 'none'}`);
      expect(RING_GROUND_LAST.open).toEqual([]);
    }, 240_000);

  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      // (the ground's own work is read from the two levels without the village, which cannot stand without it: the village changes no height)
      const off = built(seed, false, false);
      const bare = built(seed, true, false);
      const on = built(seed, true, true);
      const open = [...RING_GROUND_LAST.open];
      const bad: string[] = [];
      const note = (s: string) => bad.length < 40 && bad.push(s);
      for (const o of open) note(`no hill behind the floor: ${o}`);
      // NO BLADE left standing by the cut (`relief.journey` holds it on seeds 1 – 3; seeds 6 and 11 had one of their own)
      const C = on.terrain.cols;
      const moved = (i: number) => Math.abs(on.terrain.heights[i] - off.terrain.heights[i]) > 0.02;
      for (let i = C + 1; i < on.terrain.heights.length - C - 1; i++)
        if ([-1, 0, 1].some((c) => [-C, 0, C].some((r) => moved(i + c + r))) && isBlade(on.terrain.heights, on.terrain, i) && !isBlade(off.terrain.heights, off.terrain, i))
          note(`a blade of rock at (${on.terrain.originX + (i % C) * on.terrain.cellSize}, ${on.terrain.originZ + Math.floor(i / C) * on.terrain.cellSize})`);
      const hf = new Heightfield(on.terrain);
      const runs = townRuns().map((r) => r.run);
      const dist = (x: number, z: number) => Math.min(...runs.map(([a, b, c, d]) => Math.hypot(Math.max(Math.min(a, c) - x, 0, x - Math.max(a, c)), Math.max(Math.min(b, d) - z, 0, z - Math.max(b, d)))));
      const walls = on.solids.filter((s) => s.tag === 'town-wall' || s.tag === 'town-tower').map((s) => s.box);
      const walled = (x: number, z: number) => walls.some((b) => x > b.min.x - 0.35 && x < b.max.x + 0.35 && z > b.min.z - 0.35 && z < b.max.z + 0.35);
      // (1) the walk, both strips
      const walk = (x0: number, z0: number, box: [number, number, number, number]) => {
        const seen = new Set<string>([`${x0},${z0}`]);
        const q: [number, number][] = [[x0, z0]];
        let top = -Infinity;
        let n = 0;
        while (q.length) {
          const [x, z] = q.pop()!;
          const y = hf.height(x, z);
          if (dist(x, z) <= REACH) {
            top = Math.max(top, y);
            if (y > G.foothold && n++ < 12) note(`he stands at (${x}, ${y.toFixed(1)}, ${z}), ${dist(x, z).toFixed(0)} m from the ring`);
          }
          for (const [a, b] of [[x + 0.5, z], [x - 0.5, z], [x, z + 0.5], [x, z - 0.5]]) {
            const k = `${a},${b}`;
            if (seen.has(k) || a < box[0] || a > box[2] || b < box[1] || b > box[3] || walled(a, b) || !stands(hf, a, b)) continue;
            seen.add(k);
            q.push([a, b]);
          }
        }
        return { top, n, cells: seen.size };
      };
      const bank = walk(-54, 100, [-90, 36, -36, 146.5]);
      const south = walk(30, 78, [4, 36, 96, 83.5]);
      // (and no ledge on the face behind either floor, up to the 9.5 m an earth face must rise here (the lead): whether he walks to it or not)
      for (const [x0, z0, x1, z1] of [[G.bank.limit, G.bank.z0 - G.bank.ease, G.bank.southX0, G.bank.z1], [G.south.x0, G.south.z0, G.south.limit, G.south.z1]])
        for (let x = x0; x <= x1; x += 0.25)
          for (let z = z0; z <= z1; z += 0.25) {
            const y = hf.height(x, z);
            if (y > G.foothold && y < G.foothold + 9.5 && dist(x, z) <= REACH && !walled(x, z) && stands(hf, x, z)) note(`a ledge at (${x}, ${y.toFixed(1)}, ${z}), ${dist(x, z).toFixed(0)} m from the ring`);
          }
      // (1b) inside, by the back wall's end
      let inside = -Infinity;
      let steps = 0;
      for (let x = 40; x <= 80; x += 0.0625)
        for (let z = 112; z <= 152; z += 0.0625) {
          if (backWall(x, z) > REACH) continue;
          const y = hf.height(x, z);
          if (y > 45 || walled(x, z) || !stands(hf, x, z)) continue;
          inside = Math.max(inside, y);
          if (y > G.inside.foothold && steps++ < 8) note(`inside: he stands at (${x}, ${y.toFixed(2)}, ${z}), ${backWall(x, z).toFixed(0)} m from the back wall`);
        }
      const sim = new Sim({ ...on, spawns: { ...on.spawns, enemies: [] } });
      const p = createPlayer({ spawn: { x: 40, y: 30, z: 130 }, yaw: 0 });
      sim.add(p);
      let drops = 0;
      let rest = -Infinity;
      for (let z = G.inside.z0; z <= 151; z += seed === 1 ? 1 : 2.5)
        for (let x = 46; x <= 78; x += seed === 1 ? 1 : 2.5) {
          if (backWall(x, z) > REACH || hf.height(x, z) > 45 || walled(x, z)) continue;
          p.respawn({ x, y: hf.height(x, z) + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
          drops++;
          let still = 0;
          let k = 0;
          for (; k < 480 && still < 20; k++) {
            sim.step(emptyInput(), FIXED_DT);
            still = p.body.grounded && Math.hypot(p.body.vel.x, p.body.vel.z) < 0.2 ? still + 1 : 0;
          }
          if (still >= 20 && backWall(p.pos.x, p.pos.z) <= REACH) rest = Math.max(rest, p.pos.y);
          if (p.pos.y > 27.5 && backWall(p.pos.x, p.pos.z) <= REACH) note(`inside: dropped at (${x}, ${z}) he is at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) after ${(k / 60).toFixed(1)} s`);
        }
      // (2) the landing
      const L = G.landing;
      for (let z = L.z - 3; z <= L.z + 3; z += 0.5) for (let x = L.x - 3; x <= L.x + 3; x += 0.5) if (Math.abs(hf.height(x, z) - L.y) > 0.25) note(`the bridge's landing at (${x}, ${z}) stands at ${hf.height(x, z).toFixed(2)}`);
      // (3) the floor's width: from the river side's first dry column under 24.5 to the wall
      const width = (H: Heightfield, z: number) => {
        let w = 0;
        for (let x = -52; x >= -84; x -= 0.5) if (H.height(x, z) <= G.foothold && H.slopeDeg(x, z) <= 30) w += 0.5;
        return w;
      };
      const was = new Heightfield(off.terrain);
      const rows: string[] = [];
      for (let z = 60; z <= 144; z += 12) rows.push(`z ${z}: ${width(was, z)} → ${width(hf, z)}`);
      // (no solid renumbered: clearing the highest-numbered rock or tree would shift every id the journey's own pieces take after it)
      const now = new Map(bare.solids.map((q) => [q.id, q.tag ?? q.material]));
      // (the stones on the ridge outside the Hollow Ronin's fort, `roninLedge.ts`, take unused ids, and which are free depends on the ground: they
      // are compared by their boxes instead, below; World Terrain)
      const natural = (q: Level['solids'][number]) => q.tag === RONIN_LEDGE.stone.tag || q.tag === 'trunk' || (q.material === 'rock' && (q.tag === undefined || q.tag === 'rock'));
      for (const q of off.solids) if (!natural(q) && now.get(q.id) !== (q.tag ?? q.material)) note(`#${q.id} ${q.tag ?? q.material} is ${now.get(q.id) ?? 'gone'} with the ground on`);
      const caps = (l: Level) => l.solids.filter((q) => q.tag === RONIN_LEDGE.stone.tag).map(({ box: { min: a, max: b } }) => [a.x, a.y, a.z, b.x, b.y, b.z].map((v) => v.toFixed(3)).join(' ')).sort();
      const [capsOff, capsOn] = [caps(off), caps(bare)];
      console.log(`RING CAPS seed ${seed}: ${capsOff.length} stones on the Ronin's ridge without the ground, ${capsOn.length} with it`);
      expect(capsOff.length, 'stones on the Ronin\u2019s ridge').toBeGreaterThan(0);
      expect(capsOn, 'the same stones, to the millimetre').toEqual(capsOff);
      // (4) nothing else, and the village none of it
      expect(on.terrain.heights.every((h, i) => h === bare.terrain.heights[i]), 'the village changes no height').toBe(true);
      const t = on.terrain;
      let cells = 0;
      let deepest = 0;
      t.heights.forEach((h, i) => {
        const d = h - off.terrain.heights[i];
        if (d === 0) return;
        cells++;
        deepest = Math.min(deepest, d);
        const x = t.originX + (i % t.cols) * t.cellSize;
        const z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
        const inBank = z >= G.bank.z0 - G.bank.ease && z <= G.bank.z1 && x <= (z < G.bank.southOf ? G.bank.southX0 : G.bank.x0) && x >= G.bank.limit;
        const inSouth = z >= G.south.z0 - G.south.ease && z <= G.south.z1 && x >= G.south.x0 && x <= G.south.limit;
        const inside = z > G.inside.z0 - G.inside.ease && z <= G.inside.z1 && x >= G.inside.x0 && x <= G.inside.x1;
        if (!inBank && !inSouth && !inside) note(`changed outside the strips at (${x}, ${z})`);
        if (d > 0 && Math.max(Math.abs(x - L.x), Math.abs(z - L.z)) > L.half + L.ease) note(`raised at (${x}, ${z}) by ${d.toFixed(2)}`);
      });
      console.log(`RING INSIDE seed ${seed}: the highest he can stand within ${REACH} m of the back wall ${inside.toFixed(2)}; ${drops} drops, he rests at ${rest.toFixed(2)} at most`);
      console.log(`RING GROUND seed ${seed}: ${cells} vertices, down by ${(-deepest).toFixed(1)} m at most; the highest he walks to within ${REACH} m of the ring: right bank ${bank.top.toFixed(2)} (${bank.cells} places), south ${south.top.toFixed(2)} (${south.cells}); the right bank's floor ${rows.join(', ')}; cleared ${JSON.stringify(RING_GROUND_LAST.cleared).slice(0, 300)}`);
      expect(bad).toEqual([]);
    }, 1_200_000);
});
