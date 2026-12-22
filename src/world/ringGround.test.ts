// THE GROUND ROUND THE SUMMER VILLAGE's RING (`ringGround.ts`), on the finished journey with the ring built:
//  - NOTHING TO LEAP FROM: walked from the right bank's floor and from the meadow south of the south wall, no ground over 24.5 m within
//    40 m of the ring, sampled every half metre by the motor's own standing rule;
//  - THE HILL IS THE WALL on every row; the floor's width; the bridge's landing level at 22.5;
//  - NOTHING ELSE MOVES: heights change inside the two strips and the landing only; off, the level is what it was.
// Seed 1; JOURNEY_LONG=1: 1 – 12.
import { describe, expect, it } from 'vitest';
import { MAX_WALK_SLOPE_DEG, type Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { FALLS_HILL_ON } from './fallsHill';
import { longForm } from './journey/mode';
import { SUMMER_TOWN_ON, townRuns } from './journey/summerTown';
import { RING_GROUND, RING_GROUND_LAST, RING_GROUND_ON } from './ringGround';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const G = RING_GROUND;
const REACH = 40;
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
const built = (seed: number, ground: boolean): Level => {
  SUMMER_TOWN_ON.on = FALLS_HILL_ON.on = true;
  RING_GROUND_ON.on = ground;
  try {
    return buildJourney(seed);
  } finally {
    SUMMER_TOWN_ON.on = FALLS_HILL_ON.on = RING_GROUND_ON.on = false;
  }
};

describe("the ground round the summer village's ring", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const off = built(seed, false);
      const on = built(seed, true);
      const open = [...RING_GROUND_LAST.open];
      const bad: string[] = [];
      const note = (s: string) => bad.length < 40 && bad.push(s);
      for (const o of open) note(`no hill behind the floor: ${o}`);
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
      const now = new Map(on.solids.map((q) => [q.id, q.tag ?? q.material]));
      const natural = (q: Level['solids'][number]) => q.tag === 'trunk' || (q.material === 'rock' && (q.tag === undefined || q.tag === 'rock'));
      for (const q of off.solids) if (!natural(q) && now.get(q.id) !== (q.tag ?? q.material)) note(`#${q.id} ${q.tag ?? q.material} is ${now.get(q.id) ?? 'gone'} with the ground on`);
      // (4) nothing else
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
        if (!inBank && !inSouth) note(`changed outside the strips at (${x}, ${z})`);
        if (d > 0 && Math.max(Math.abs(x - L.x), Math.abs(z - L.z)) > L.half + L.ease) note(`raised at (${x}, ${z}) by ${d.toFixed(2)}`);
      });
      console.log(`RING GROUND seed ${seed}: ${cells} vertices, down by ${(-deepest).toFixed(1)} m at most; the highest he walks to within ${REACH} m of the ring: right bank ${bank.top.toFixed(2)} (${bank.cells} places), south ${south.top.toFixed(2)} (${south.cells}); the right bank's floor ${rows.join(', ')}; cleared ${JSON.stringify(RING_GROUND_LAST.cleared).slice(0, 300)}`);
      expect(bad).toEqual([]);
    }, 1_200_000);
});
