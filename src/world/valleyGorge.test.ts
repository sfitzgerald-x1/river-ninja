// THE GORGE (`valleyGorge.ts`) on the finished level:
//  - THE RIMS: the widths it promises, row by row and on the slant, the same on every seed; both rims 9.5 m or more over the water;
//  - NOTHING TO STAND ON inside it, on its walls, on the knife beside the climb, or at either end; boundary water rim to rim;
//  - NO WAY ACROSS: a flood of hops at the shared table's reach, without Phase and with it, from the climb's top over the whole
//    east bank, never lands on the west side, nor on the knife (the lead: 9.5 m over the highest place on either climb line);
//  - NOTHING ELSE MOVES: against the same level with only this step off.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { capDrops, realPlayer } from './realTries.testkit';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { lipReach, lipReachPhase } from './airReach';
import { buildJourney } from './ascent/journey';
import { realStandable } from './forestGround';
import { longForm } from './journey/mode';
import { NORTH_LIFT, NORTH_LIFT_OF } from './northLift';
import { JOURNEY_STRETCH, STRETCH_OF } from './stretch';
import { gorgeEast, inGorge, VALLEY_GORGE, VALLEY_GORGE_OF } from './valleyGorge';
import { VALLEY_RIVER_OF } from './valleyRiver';
import { VALLEY_HILLSIDE } from './valleyHillside';
import { rockRow, VALLEY_ROCK } from './valleyRock';
import { dropsHeld } from './valleyDrops';
import { boundaryZoneProblems } from './water';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;
const G = VALLEY_GORGE;
/** the movement audit's longest crossing on paper: a slide jump, a double jump, a dash, both Phase steps, two floats */
const LONGEST = 39.4;
/** the highest ledge World Construction's rocks may have in the climb's opening */
const LEDGE = 75.2;
const FLOOR = 9.5;

describe('the gorge above the cliff', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: its rims, its floor and the way across`, () => {
      const level = buildJourney(seed);
      const R = VALLEY_GORGE_OF.get(level)!;
      expect(R, 'the record').toBeTruthy();
      const hf = new Heightfield(level.terrain);
      const world = new PhysicsWorld(level);
      const zones = level.zones.filter((z) => z.kind === 'deepWater' && z.tag === G.tag);
      const zoned = (x: number, z: number) => zones.some((q) => x >= q.box.min.x && x <= q.box.max.x && z >= q.box.min.z && z <= q.box.max.z);
      const bad: string[] = [];
      const note = (s: string) => bad.length < 300 && bad.push(s);

      // THE RIMS
      const rows: number[] = [];
      for (let z = G.z0; z <= G.z1; z += 2) rows.push(z);
      const launch = rows.filter((z) => z > G.knife.z1);
      let slant = Infinity;
      for (const a of launch) for (const b of rows) slant = Math.min(slant, Math.hypot(gorgeEast(a) - G.west, a - b));
      expect(slant, 'from any place on the east rim to the west one').toBeGreaterThan(LONGEST);
      let deep = Infinity;
      for (const z of rows)
        for (const x of [G.west, gorgeEast(z)]) {
          const m = hf.height(x, z) - R.water;
          if (m < deep) deep = m;
          if (m < FLOOR) note(`the rim (${x}, ${z}) stands ${m.toFixed(2)} m over the water`);
        }

      // NOTHING TO STAND ON, AND WATER RIM TO RIM (every half metre, the knife too)
      const K = G.knife.at;
      const caps = level.solids.filter((s) => s.slideTop && s.tag === G.cap.tag).map((s) => s.box);
      expect(caps.length, 'the cap stone').toBe(1);
      for (let z = G.z0 - 1; z <= G.z1 + 0.99; z += 0.5) {
        const e = gorgeEast(Math.max(G.z0, Math.floor(z / 2) * 2));
        for (let x = G.west + 0.5; x <= (z <= G.knife.z1 ? K[K.length - 1][0] + 1.5 : e - 0.5); x += 0.5) {
          const w = world.waterAt(x, z);
          if (w && w.depth >= 0.8) {
            if (z > G.z0 + 1.5 && x > G.west + 1.5 && x < e - 1.5 && !zoned(x, z)) note(`water out of the zone at (${x}, ${z})`);
            continue;
          }
          // (on the knife's crest its cap stone lies over the ground: a body there is on the cap, and slides off)
          if (caps.some((c) => x > c.min.x - 0.35 && x < c.max.x + 0.35 && z > c.min.z - 0.35 && z < c.max.z + 0.35 && c.max.y > hf.height(x, z) + 0.3)) continue;
          if (realStandable(hf, x, z) && z >= G.z0) note(`he stands at (${x}, ${hf.height(x, z).toFixed(1)}, ${z})${w ? `, ${w.depth.toFixed(2)} m of water` : ''}`);
        }
        const mid = world.waterAt((G.west + e) / 2, z);
        if (z >= G.z0 && z < G.z1 && (!mid || Math.abs(mid.surfaceY - R.water) > 0.01)) note(`no water at the middle, z ${z}`);
      }
      // (what is built there is the fortress wall's, no more)
      for (const s of R.standing) if (!/^(curtain|curtain-tower|fortress-coping|water-gate) #/.test(s)) note(`stands in the gorge: ${s}`);

      // THE BRIDGE's BANKS: flat to its ends, at one height, and walked onto from both sides
      for (let z = G.bank.z0; z <= G.bank.z1; z += 0.5)
        for (let d = 0; d <= G.bank.flat; d += 0.5)
          for (const [x, y] of [[G.west - d, G.bank.y], [gorgeEast(G.bridge.z) + d, G.bank.y - G.near.drop]]) if (Math.abs(hf.height(x, z) - y) > 0.01) note(`the bridge's bank at (${x}, ${z}) stands at ${hf.height(x, z).toFixed(2)}`);
      for (let z = G.bank.z0 - 2; z <= G.bank.z1 + 2; z += 0.5)
        for (let d = 2; d <= G.bank.flat + G.bank.ease + 2; d += 0.5)
          // (on the near side as far as the bank and the shrine's pad go: beyond them the hill is a face on purpose; on the far
          // side to the foot of the rock face: its own test holds the way past it)
          for (const x of [G.west - d, ...(d <= G.bank.flat && z >= G.bank.z0 ? [gorgeEast(G.bridge.z) + d] : [])]) if (hf.slopeDeg(x, z) > 30 && !(VALLEY_ROCK.on && x <= G.west && z > rockRow(2 * Math.floor((x - 1) / 2)) - 3.01)) note(`${hf.slopeDeg(x, z).toFixed(0)}° on the way to the bridge at (${x}, ${z})`);

      // THE SHRINE's PAD: level all over, joined to the bridge's bank, the hill behind it too steep to stand on
      const Q = G.pad;
      for (let z = Q.z0; z <= Q.z1; z += 0.5) for (let x = Q.x0; x <= Q.x1; x += 0.5) if (Math.abs(hf.height(x, z) - (Q.y - G.near.drop)) > 0.01) note(`the shrine's pad at (${x}, ${z}) stands at ${hf.height(x, z).toFixed(2)}`);
      for (let z = Q.z0 + 1; z <= Q.z1 - 1; z += 0.5) if (realStandable(hf, Q.x1 + 1, z)) note(`he stands on the hill's face behind the pad, z ${z}`);

      // NO WAY IN UNDER THE FORTRESS WALL: all along it, inside its thickness, the ground closes on the foot of what stands there
      for (let x = G.west; x <= gorgeEast(G.z1); x += 0.5) {
        const over = level.solids.filter((s) => ['curtain', 'curtain-tower', 'water-gate'].includes(s.tag ?? '') && x >= s.box.min.x && x <= s.box.max.x && s.box.min.z <= 750.01 && s.box.max.z >= 751.9);
        const foot = Math.min(...over.map((s) => s.box.min.y));
        if (!over.length) note(`no wall over x ${x}`);
        else if (Math.min(hf.height(x, 750), hf.height(x, 751), hf.height(x, 751.9)) < foot + 0.3) note(`open under the wall at x ${x}: its foot ${foot.toFixed(1)}, the ground ${hf.height(x, 751).toFixed(1)}`);
      }

      // THE KNIFE holds no one: the real player, dropped along its crest and on both sides of its cap stone, comes down
      const kc = caps[0];
      const spots: [number, number][] = [];
      for (let z = G.z0 + 1; z <= G.knife.z1; z += 1.5) for (const x of [kc.min.x - 1, kc.min.x - 0.45, (kc.min.x + kc.max.x) / 2, kc.max.x + 0.45, kc.max.x + 1]) spots.push([x, z]);
      for (const h of dropsHeld(level, spots, G.cap.y1 + 1.5, 80, [104, 690])) note(h);
      // (and with a real touch of the stone, then his double jump and dash, every 1.5 m along it: `capDrops`, the lead's rule for such drops)
      const slices = Array.from({ length: Math.floor((kc.max.z - kc.min.z) / 1.5) }, (_, k) => ({ min: { ...kc.min, z: kc.min.z + 1.5 * k }, max: { ...kc.max, z: kc.min.z + 1.5 * (k + 1) } }));
      const onto = new Sim(level);
      const stones = capDrops(onto, realPlayer(onto).p, slices, seed === 1 ? 5 : 2, (q) => q.y > 80 && q.x > kc.min.x - 3 && q.x < kc.max.x + 3 && q.z < kc.max.z + 2);
      for (const f of stones.faults) note(f);
      console.log(`KNIFE STONE seed ${seed}: ${stones.drops} drops, ${stones.touched} touched, ${stones.moves} moves after it; highest ${stones.highest.toFixed(1)}; the highest place he came to rest (${stones.rest.x.toFixed(1)}, ${stones.rest.y.toFixed(1)}, ${stones.rest.z.toFixed(1)}); ${stones.faults.length} faults`);

      // NOTHING HANGS OVER IT OR STANDS IN IT but the crossing's own decks (the lead: an old ford's stepping stones were a way across on
      // seeds 9, 11 and 12): any solid reaching in over the cut, rim to rim, from the cliff's line to the fortress wall's face
      const OWN = /^(bridge-span|bridge-pillar|bridge-crumble|curtain|curtain-tower|fortress-coping|water-gate|gorge-rib|gorge-cap)$/;
      for (const q of level.solids) {
        const { min, max } = q.box;
        if (max.z <= G.z0 + 0.5 || min.z >= G.z1 + 0.9 || OWN.test(q.tag ?? '')) continue;
        // (the rock face's end stone lies on the rim, 0.7 m out over the edge: it slides him off)
        if (q.slideTop && q.tag === VALLEY_ROCK.cap.tag && max.x < G.west + 1) continue;
        for (let z = Math.max(G.z0 + 0.5, min.z); z <= Math.min(G.z1 + 0.9, max.z) + 1e-9; z += Math.max(0.5, Math.min(2, (max.z - min.z) / 2)))
          if (max.x > G.west + 0.3 && min.x < gorgeEast(z) - 0.3) {
            note(`${q.tag ?? q.material} #${q.id} over the gorge at (${((min.x + max.x) / 2).toFixed(1)}, ${max.y.toFixed(1)}, ${z.toFixed(1)})`);
            break;
          }
      }

      // THE BOUNDARY WATER, by the water's own rule: over the surface by half a metre and more, and bank to bank
      for (const p of boundaryZoneProblems({ ...level, zones }, (x, z) => world.waterAt(x, z))) note(p);

      // NO CREVICE HOLDS HIM: beside a tower's side, wherever the gap to the ground is no wider than a body, rock fills it
      let ribs = 0;
      for (const s of level.solids) {
        const b = s.box;
        if (s.tag === G.rib.tag) ribs++;
        if (s.tag !== 'curtain-tower' || b.max.x < G.west || b.min.x > gorgeEast(G.z1)) continue;
        for (const [side, dir] of [[b.min.x, -1], [b.max.x, 1]])
          for (let z = b.min.z + 0.25; z < 749; z += 0.5)
            for (let y = 62; y <= b.max.y - 1; y += 0.5) {
              let gap = 0;
              while (gap < 1.2 && hf.height(side + dir * gap, z) < y) gap += 0.05;
              if (gap < 0.3 || gap > 0.85) continue;
              const x = side + dir * 0.15;
              if (!level.solids.some((q) => q !== s && x > q.box.min.x && x < q.box.max.x && y > q.box.min.y && y < q.box.max.y && z > q.box.min.z && z < q.box.max.z)) note(`a crevice ${gap.toFixed(2)} m wide beside tower #${s.id} at (${x.toFixed(2)}, ${y}, ${z})`);
            }
      }
      if (ribs !== G.rib.tops.length) note(`${ribs} rib stones beside the towers (${G.rib.tops.length} at x 60)`);

      // THE FLOOD
      type Node = { x: number; z: number; y: number; k: string };
      const N: Node[] = [];
      // (south of the fortress wall: it stands 18 m over both banks from rock to rock, z 749 … 752)
      for (let z = 640; z < 749; z += 2)
        for (let x = 0; x <= 136; x += 2) {
          if (z >= G.z0 && inGorge(x, z)) continue;
          const w = world.waterAt(x, z);
          if (w && w.depth > 0.05) N.push({ x, z, y: w.surfaceY, k: ' water' });
          else if (realStandable(hf, x, z)) N.push({ x, z, y: hf.height(x, z), k: '' });
        }
      for (const s of level.solids) {
        const { min, max } = s.box;
        // (the stone bridge is the way over that is meant: `stoneBridge.test`; here, every other)
        if (/^bridge-span/.test(s.tag ?? '') || s.slideTop) continue;
        if (s.tag === 'trunk' || max.x < 0 || min.x > 136 || max.z < 640 || min.z > 752 || max.y > 200 || max.x - min.x < 0.5 || max.z - min.z < 0.5) continue;
        for (let x = min.x + 0.25; x <= max.x; x += Math.max(2, (max.x - min.x) / 20)) {
          const z = (min.z + max.z) / 2;
          // (a top with another stone lying on it — a slide-off cap — is inside the stone, no place to stand)
          if (level.solids.some((q) => q !== s && x > q.box.min.x && x < q.box.max.x && z > q.box.min.z && z < q.box.max.z && q.box.min.y < max.y + 0.05 && q.box.max.y > max.y + 0.05)) continue;
          N.push({ x, z, y: max.y, k: ` #${s.id} ${s.tag ?? s.material}` });
        }
      }
      const cells = new Map<string, number[]>();
      N.forEach((n, i) => {
        const k = `${Math.floor(n.x / 8)},${Math.floor(n.z / 8)}`;
        const c = cells.get(k);
        if (c) c.push(i);
        else cells.set(k, [i]);
      });
      const out: string[] = [];
      for (const phase of [false, true]) {
        const lip = (d: number) => (phase ? lipReachPhase(0, d) : lipReach(d));
        const from = new Map<number, number>();
        const q: number[] = [];
        N.forEach((n, i) => {
          if (Math.hypot(n.x - 105, n.z - 688) < 4) (from.set(i, -1), q.push(i));
        });
        expect(q.length, "the climb's top").toBeGreaterThan(0);
        for (let h = 0; h < q.length; h++) {
          const a = N[q[h]];
          for (let ox = -5; ox <= 5; ox++)
            for (let oz = -5; oz <= 5; oz++)
              for (const j of cells.get(`${Math.floor(a.x / 8) + ox},${Math.floor(a.z / 8) + oz}`) ?? []) {
                if (from.has(j)) continue;
                const b = N[j];
                const d = Math.hypot(b.x - a.x, b.z - a.z);
                if (d > (phase ? 35 : 25) || b.y - a.y > lip(d)) continue;
                const top = Math.max(a.y + lip(d) + 1.5, b.y + 1.5);
                let open = true;
                for (let s = 0.5; open && s < d - 1.5; s++) if (hf.height(a.x + ((b.x - a.x) * s) / d, a.z + ((b.z - a.z) * s) / d) > top) open = false;
                if (open) (from.set(j, q[h]), q.push(j));
              }
        }
        const way = (i: number) => {
          const c: string[] = [];
          for (let k = i; k >= 0 && c.length < 12; k = from.get(k)!) c.unshift(`(${N[k].x.toFixed(0)}, ${N[k].y.toFixed(1)}, ${N[k].z.toFixed(0)})${N[k].k}`);
          return c.join(' → ');
        };
        const kit = phase ? 'Phase' : 'base';
        // (down the cliff to the low ground and round is no way across: he comes up again by the climb)
        const over = q.find((i) => N[i].x <= G.west && N[i].z >= G.z0);
        expect(over === undefined ? null : way(over), `${kit}: across the gorge`).toBeNull();
        if (!phase) continue;
        // THE KNIFE: out of reach from every place he gets to, at its own distance; and 9.5 m over either climb line
        const S = q.map((i) => N[i]);
        let least = { m: Infinity, at: '' };
        for (let z = G.z0; z <= G.knife.z1; z += 2)
          for (const n of S) {
            const [x, y] = K[2];
            const d = Math.hypot(n.x - x, n.z - z);
            if (d > 35) continue;
            const m = y - n.y - lip(d);
            if (m < least.m) least = { m, at: `(${n.x}, ${n.y.toFixed(1)}, ${n.z})${n.k}` };
          }
        const C = NORTH_LIFT.climb;
        let line = LEDGE;
        for (let z = C.z0; z <= C.z1 + 4; z += 2) for (let x = Math.max(C.x0, z > G.knife.z1 ? gorgeEast(z) : 0); x <= C.x1; x += 2) line = Math.max(line, hf.height(x, z));
        const side = K[K.length - 1][1] - line;
        // (and through it: from every row of the climb, at the height a jump takes him to, against one step of Phase in the open)
        let thick = { t: Infinity, z: 0 };
        for (let z = G.z0; z <= G.knife.z1; z += 2) {
          const y = Math.max(LEDGE, hf.height(C.x0 + 2, z)) + lip(0);
          let t = 0;
          for (let x = C.x0 as number; x > G.west; x -= 0.1) if (hf.height(x, z) > y) t += 0.1;
          if (t < thick.t) thick = { t, z };
        }
        out.push(`the knife ${thick.t.toFixed(1)} m thick where a jump reaches (z ${thick.z})`);
        expect(thick.t, `the knife's thickness, z ${thick.z}`).toBeGreaterThan(6);
        out.push(`the knife ${least.m.toFixed(2)} m past his reach (from ${least.at}), ${side.toFixed(2)} m over the climb's lines`);
        expect(least.m, `the knife's crest, from ${least.at}`).toBeGreaterThan(0);
        expect(side, "the knife's side over the climb's lines").toBeGreaterThanOrEqual(FLOOR);
        // THE HIGH LAUNCH: every place he gets to, against the west rim's ground straight over the water
        let high = { m: Infinity, at: '' };
        for (const n of S) {
          if (n.x <= G.west || n.z < G.z0) continue;
          for (const z of rows) {
            const drop = Math.max(0, n.y - hf.height(G.west, z));
            const m = Math.hypot(n.x - G.west, n.z - z) - (LONGEST + drop * 0.65);
            if (m < high.m) high = { m, at: `(${n.x.toFixed(0)}, ${n.y.toFixed(1)}, ${n.z.toFixed(0)})${n.k} to z ${z}` };
          }
        }
        out.push(`the longest jump falls ${high.m.toFixed(1)} m short (${high.at})`);
        expect(high.m, `the longest jump on paper, ${high.at}`).toBeGreaterThan(0);
      }
      console.log(`GORGE seed ${seed}: ${slant.toFixed(1)} m across at the least; the rims ≥ ${deep.toFixed(2)} m over the water; ${out.join('; ')}; ${R.removed.length} trunks and rocks gone; standing: ${R.standing.join(', ') || 'none'}; wall pieces carried down: ${R.footed.join(', ')}`);
      expect(bad).toEqual([]);
    }, T);

  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: nothing else moves`, () => {
      // (the rock face stands on the gorge and goes with it: off on both sides, its own test compares it)
      G.on = VALLEY_ROCK.on = VALLEY_HILLSIDE.on = false;
      let a: Level;
      let b: Level;
      try {
        a = buildJourney(seed);
        G.on = true;
        b = buildJourney(seed);
      } finally {
        G.on = VALLEY_ROCK.on = VALLEY_HILLSIDE.on = true;
      }
      const R = VALLEY_GORGE_OF.get(b)!;
      const near = (x: number, z: number) => z > (G.near.drop > 0 ? NORTH_LIFT.climb.z0 - 1 : G.z0 - 4) && z < G.z1 + 3 && x > G.west - G.bank.flat - G.bank.ease - 1 && x < (G.near.drop > 0 ? G.near.x2 + 1 : gorgeEast(z) + 14);
      const cut = new Set(R.edited);
      const bed = new Set([a, b].flatMap((l) => VALLEY_RIVER_OF.get(l) ?? []));
      const moved: string[] = [];
      a.terrain.heights.forEach((h, i) => {
        // (the lower river's bed, `valleyRiver.ts`, goes on up to the gorge's own water: where that is depends on the gorge)
        if (h !== b.terrain.heights[i] && !cut.has(i) && !bed.has(i)) moved.push(`ground ${i}`);
      });
      for (const i of cut) {
        const x = a.terrain.originX + (i % a.terrain.cols) * a.terrain.cellSize;
        const z = a.terrain.originZ + Math.floor(i / a.terrain.cols) * a.terrain.cellSize;
        if (!near(x, z)) moved.push(`cut at (${x}, ${z})`);
      }
      // (the hunt that runs after this step is laid on the new ground: below the cliff every piece is as it was)
      const spot = (o: unknown) => {
        const q = o as { pos?: { x: number; z: number }; box?: { min: { x: number; z: number }; max: { x: number; z: number } } };
        return q.pos ? [q.pos.x, q.pos.z] : [(q.box!.min.x + q.box!.max.x) / 2, (q.box!.min.z + q.box!.max.z) / 2];
      };
      for (const k of ['solids', 'decor'] as const) {
        // (by what they are, not by id: the broken bridge's pieces shift the ids of what is built after them)
        const what = (o: object) => JSON.stringify({ ...o, id: 0 });
        const m = new Set((b[k] as object[]).map(what));
        // (the hunt's own pieces are not held to that: its trail is one smoothed curve from end to end, over the gorge too)
        const hunts = new Set((STRETCH_OF.get(a)?.replaced ?? []).filter((q) => q.added && q.by !== 'the gorge' && `${q.kind}s`.startsWith(k.slice(0, 5))).map((q) => q.id));
        for (const o of a[k] as { id: number }[]) {
          const [x, z] = spot(o);
          if (z < G.z0 - 12 && !hunts.has(o.id) && !m.has(what(o))) moved.push(`${k} ${o.id} at (${x.toFixed(0)}, ${z.toFixed(0)}) changed`);
        }
      }
      // (the fortress wall's pieces carried down: their undersides, and nothing else of them)
      for (const id of R.footed) {
        const [p, q] = [a, b].map((l) => l.solids.find((s) => s.id === id)!);
        expect(['curtain', 'curtain-tower']).toContain(q.tag);
        expect(q.box.min.y).toBe(G.footing.y);
        expect(p.box.min.y).toBeGreaterThan(G.footing.y);
        expect({ ...q, box: { min: { ...q.box.min, y: p.box.min.y }, max: q.box.max } }).toEqual(p);
      }
      expect(R.footed.length, 'the wall over the cut').toBeGreaterThan(0);
      expect(JSON.stringify(b.farTerrain)).toBe(JSON.stringify(a.farTerrain));
      expect(moved.slice(0, 20)).toEqual([]);
    }, T);
});

describe('without the stretch', () => {
  it('the journey builds with none of the new valley in it (`newValley.ts`, one gate)', () => {
    JOURNEY_STRETCH.on = false;
    try {
      const L = buildJourney(1);
      expect([NORTH_LIFT_OF.has(L), VALLEY_GORGE_OF.has(L), L.zones.some((z) => z.tag === G.tag)]).toEqual([false, false, false]);
    } finally {
      JOURNEY_STRETCH.on = true;
    }
  }, T);
});
