// THE NEW VALLEY's CLIFF AND HIGHER GROUND (`northLift.ts`), on the finished level:
//  - THE WAY, by a real player walking (forward held, steered from point to point, never jumping): the forest's start → across
//    the river → up the climb → back across → the village (with the gorge: to the broken bridge's end, where walking ends);
//  - THE CLIFF: at every point of it but the climb, its edge stands over the highest ground walked to within 55 m of its foot
//    (the lead's rule: 9.5 m at the least), and nothing south of it that a body stands on rises toward it;
//  - THE LIFT: against the same journey with only this step off, every record north of the line differs by exactly the lift.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT, NORTH_LIFT_OF, northLift, walked } from './northLift';
import { gorgeEast, inGorge, VALLEY_GORGE } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;
export const VALLEY_WAY: [string, number, number][] = [
  ['the start', 22, 566], ['the glade side', 20, 600], ['the west bank', 60, 629], ['the river', 77, 630], ['the east bank', 90, 630],
  ['the climb’s foot', 104, 646], ['the climb', 105, 667], ['the climb’s top', 104, 686], ['the upper east bank', 92, 688], ['the upper river', 76, 691],
  ['the upper west bank', 60, 691], ['toward the village', 30, 690], ['the village', 6, 700],
];

/** (the gorge cuts the way on: over it only by the broken bridge) */
const WAY: typeof VALLEY_WAY = VALLEY_GORGE.on
  ? [...VALLEY_WAY.slice(0, VALLEY_WAY.findIndex((w) => w[0] === 'the upper east bank')), ['the broken bridge’s end', gorgeEast(VALLEY_GORGE.bridge.z) + 2, VALLEY_GORGE.bridge.z]]
  : VALLEY_WAY;

function walkWay(level: Level): { log: string[]; stuck: string | null; seconds: number } {
  const sim = new Sim(structuredClone(level));
  const [, x0, z0] = WAY[0];
  const p = createPlayer({ spawn: { x: x0, y: sim.physics.groundHeight(x0, z0).y, z: z0 }, yaw: 0 });
  sim.add(p);
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  const log: string[] = [];
  let ticks = 0;
  for (const [name, x, z] of WAY.slice(1)) {
    let near = Infinity;
    let still = 0;
    let side = 0;
    while (near > 1.5) {
      const i = emptyInput();
      // (round a cane or a house: a second to one side when he has made no way for a second)
      i.move = side > 0 ? { x: ticks % 240 < 120 ? 1 : -1, y: 0.4 } : { x: 0, y: 1 };
      side = Math.max(0, side - 1);
      i.cameraYaw = Math.atan2(x - p.pos.x, z - p.pos.z);
      sim.step(i, FIXED_DT);
      ticks++;
      const d = Math.hypot(x - p.pos.x, z - p.pos.z);
      if (d < near - 0.05) [near, still] = [d, 0];
      else if (++still % 60 === 0) side = 45;
      if (still > 900) return { log, stuck: `short of ${name}: at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${near.toFixed(1)} m off`, seconds: ticks * FIXED_DT };
    }
    log.push(`${name} (${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(0)}) at ${(ticks * FIXED_DT).toFixed(0)} s`);
  }
  return { log, stuck: null, seconds: ticks * FIXED_DT };
}

describe('the new valley', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: walked from the start to its end`, () => {
      const w = walkWay(buildJourney(seed));
      console.log(`VALLEY WAY seed ${seed}: ${w.log.join(' → ')}${w.stuck ? ` | STUCK ${w.stuck}` : ''}`);
      expect(w.stuck).toBeNull();
    }, T);

  for (const seed of SEEDS)
    it(`seed ${seed}: the cliff`, () => {
      const L = buildJourney(seed);
      const R = NORTH_LIFT_OF.get(L)!;
      expect(R, 'the record').toBeTruthy();
      const G = NORTH_LIFT.river;
      const part = (x: number) => (x < G.x0 + 8 ? 'west' : x > G.x1 - 6 ? 'east bank' : 'river');
      const worst: Record<string, { m: number; x: number; face: number }> = {};
      // (everything he walks on south of the line on the FINISHED ground, the climb's foot included: the movement audit's find)
      const stand = walked(new Heightfield(L.terrain), L.terrain, NORTH_LIFT.z - 2).filter((p) => p.z > NORTH_LIFT.z - NORTH_LIFT.edge.reach - 4);
      const t = L.terrain;
      const H = (x: number, z: number) => t.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)];
      for (const q of R.edge) {
        if (inGorge(q.x, NORTH_LIFT.z)) continue; // (no edge there: `valleyGorge.test`)
        const e = { ...q, y: H(q.x, NORTH_LIFT.z), top: Math.max(...stand.filter((p) => Math.hypot(p.x - q.x, p.z - (NORTH_LIFT.z - 2)) <= NORTH_LIFT.edge.reach).map((p) => p.y)) };
        // (only where the foot is floor: beyond it the valley's own walls stand)
        if (e.foot > e.top + 4) continue;
        const k = part(e.x);
        if (!worst[k] || e.y - e.top < worst[k].m) worst[k] = { m: e.y - e.top, x: e.x, face: e.y - e.foot };
      }
      console.log(`CLIFF seed ${seed}: ${Object.entries(worst).map(([k, v]) => `${k} ≥ ${v.m.toFixed(2)} m over the highest within ${NORTH_LIFT.edge.reach} m (x ${v.x}, its face ${v.face.toFixed(1)} m)`).join('; ')}; zones and boxes across the line: ${R.spanning.join(', ') || 'none'}`);
      for (const [k, v] of Object.entries(worst)) expect(v.m, `${k}, x ${v.x}`).toBeGreaterThanOrEqual(9.5);
    }, T);

  // THE LIFT ITSELF, on a finished level (the whole journey built without it, a copy of it lifted): every number of every
  // record is the old one, but heights north of the line, which are the old ones + the lift — judged here by one rule of its own:
  // a height moves with the z beside it, an enemy's every height with its post
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: every record north of the line differs by exactly the lift, every other not at all`, () => {
      NORTH_LIFT.on = false;
      let a: Level;
      try {
        a = buildJourney(seed);
      } finally {
        NORTH_LIFT.on = true;
      }
      const b = structuredClone(a);
      northLift(b);
      const R = NORTH_LIFT_OF.get(b)!;
      const D = NORTH_LIFT.dy;
      const L = NORTH_LIFT.z;
      const bad: string[] = [];
      const note = (q: string) => bad.length < 25 && bad.push(q);
      let moved = 0;
      let same = 0;
      const spans: string[] = [];
      const near = (p: number, q: number) => Math.abs(p - q) < 1e-9;
      type O = Record<string, unknown>;
      const cmp = (p: unknown, q: unknown, where: string, post: number | null): void => {
        if (typeof p === 'number' || typeof p !== 'object' || p === null) {
          if (typeof p === 'number' ? !near(p, q as number) : p !== q) note(`${where}: ${String(p)} → ${String(q)}`);
          return;
        }
        if (!q || typeof q !== 'object' || Array.isArray(p) !== Array.isArray(q)) return void note(`${where}: gone or another shape`);
        const [P, Q] = [p as O, q as O];
        if (Object.keys(P).join() !== Object.keys(Q).join()) return void note(`${where}: other keys`);
        const box = P.min as O | undefined;
        if (box && P.max && typeof box.z === 'number' && post === null) {
          const [m, M] = [box, P.max as O];
          if ((m.z as number) < L - 1e-6 && (M.z as number) > L + 1e-6) {
            // (a box across the line: whole by its middle, or a zone that keeps its foot and grows)
            spans.push(where);
            const [n, N] = [Q.min as O, Q.max as O];
            const [dl, dh] = [(n.y as number) - (m.y as number), (N.y as number) - (M.y as number)];
            if (!((near(dl, 0) || near(dl, D)) && (near(dh, 0) || near(dh, D)) && dl <= dh + 1e-9)) note(`${where}: a box across the line by ${dl} / ${dh}`);
            for (const k of ['x', 'z']) if (!near(m[k] as number, n[k] as number) || !near(M[k] as number, N[k] as number)) note(`${where}: moved along ${k}`);
            for (const k of Object.keys(P)) if (k !== 'min' && k !== 'max') cmp(P[k], Q[k], `${where}.${k}`, post);
            return;
          }
          // (a box that ends on the line belongs to the side it lies on)
          const north = (m.z as number) >= L - 1e-6;
          for (const k of ['min', 'max']) {
            const [u, v] = [P[k] as O, Q[k] as O];
            const want = (u.y as number) + (north ? D : 0);
            if (!near(v.y as number, want) || !near(u.x as number, v.x as number) || !near(u.z as number, v.z as number)) note(`${where}.${k}: y ${String(u.y)} → ${String(v.y)}, wanted ${want}`);
            else north ? moved++ : same++;
          }
          for (const k of Object.keys(P)) if (k !== 'min' && k !== 'max') cmp(P[k], Q[k], `${where}.${k}`, post);
          return;
        }
        const z = post ?? (typeof P.z === 'number' && typeof P.x === 'number' ? (P.z as number) : null);
        for (const k of Object.keys(P)) {
          if (/dir|normal|facing|forward|heading/i.test(k)) {
            if (JSON.stringify(P[k]) !== JSON.stringify(Q[k])) note(`${where}.${k}: a direction changed`);
          } else if (k === 'y' && typeof P.y === 'number' && typeof P.z === 'number' && z !== null) {
            const want = P.y + (z >= L - 1e-6 ? D : 0);
            if (!near(Q.y as number, want)) note(`${where}: y ${P.y} → ${String(Q.y)}, wanted ${want}`);
            else z >= L - 1e-6 ? moved++ : same++;
          } else cmp(P[k], Q[k], `${where}.${k}`, post);
        }
      };
      // (what stood on the face, the edge and the climb is gone, and only that)
      const kept = <T extends { id: number }>(xs: T[], ys: T[], k: string) => {
        const m = new Map(ys.map((y) => [y.id, y]));
        const gone = xs.filter((x) => !m.has(x.id));
        for (const g of gone) {
          const o = g as unknown as { pos?: { x: number; z: number }; box?: { min: { x: number; z: number }; max: { x: number; z: number } } };
          const [x, zz] = o.pos ? [o.pos.x, o.pos.z] : [(o.box!.min.x + o.box!.max.x) / 2, (o.box!.min.z + o.box!.max.z) / 2];
          const north = x > NORTH_LIFT.shelf.x - 2 && x < NORTH_LIFT.shelf.x1 + 2 ? 689 : NORTH_LIFT.climb.z1 + 2;
          if (zz < NORTH_LIFT.westEnd.corner.z0 - 2 || zz > north || x < NORTH_LIFT.westEnd.rib.x1 - 2 || x > NORTH_LIFT.eastFoot.x1 + 2) note(`${k} ${g.id} at (${x.toFixed(0)}, ${zz.toFixed(0)}) gone`);
        }
        for (const x of xs) if (m.has(x.id)) cmp(x, m.get(x.id), `${k} ${x.id}`, k === 'enemy' ? (x as unknown as { pos: { z: number } }).pos.z : null);
        return gone.length;
      };
      const goneS = kept(a.solids, b.solids, 'solid');
      const goneD = kept(a.decor, b.decor, 'decor');
      kept(a.spawns.enemies, b.spawns.enemies, 'enemy');
      cmp(a.spawns.player, b.spawns.player, 'player', null);
      const listed = new Set(['terrain', 'farTerrain', 'rivers', 'falls', 'solids', 'decor', 'spawns', 'bounds', 'backdrop']);
      for (const k of Object.keys(a)) if (!listed.has(k)) cmp((a as unknown as O)[k], (b as unknown as O)[k], k, null);
      expect(JSON.stringify(b.backdrop)).toBe(JSON.stringify(a.backdrop));
      expect(b.bounds.max.y - a.bounds.max.y).toBe(D);
      // THE GROUND but where the step shaped it; THE WATER; THE FALLS
      const shaped = new Set(R.edited);
      a.terrain.heights.forEach((h, i) => {
        const z = a.terrain.originZ + Math.floor(i / a.terrain.cols) * a.terrain.cellSize;
        if (!shaped.has(i) && !near(b.terrain.heights[i], h + (z >= L - 1e-6 ? D : 0))) note(`ground (${a.terrain.originX + (i % a.terrain.cols) * a.terrain.cellSize}, ${z}): ${h} → ${b.terrain.heights[i]}`);
        // (north of the line only the edge's ease, the cutting and its wall)
        const x = a.terrain.originX + (i % a.terrain.cols) * a.terrain.cellSize;
        const cut = x >= NORTH_LIFT.climb.wall.x0 - 1e-6 && x <= NORTH_LIFT.climb.x1 + 1e-6 && z <= NORTH_LIFT.climb.z1 + 1e-6;
        // (and the lookout's shelf with its run-out)
        const shelf = x > NORTH_LIFT.shelf.x && x <= NORTH_LIFT.shelf.x1 + 1e-6 && z < 687;
        if (shaped.has(i) && z > L + NORTH_LIFT.edge.back + 1e-6 && !cut && !shelf) note(`ground shaped at (${x}, ${z})`);
      });
      const levelAt = (lv: Level, x: number, z: number) => {
        for (const rv of lv.rivers) for (let i = 0; i < rv.points.length; i++) if (near(rv.points[i].x, x) && near(rv.points[i].y, z)) return rv.surfaceY[i];
        return null;
      };
      let wet = 0;
      for (const rv of a.rivers)
        rv.points.forEach((p, i) => {
          const s = levelAt(b, p.x, p.y);
          if (s === null) return Math.abs(p.y - L) > 14 ? note(`the water's point (${p.x}, ${p.y}) gone`) : undefined;
          if (!near(s, rv.surfaceY[i] + (p.y > L ? D : 0))) note(`the water at (${p.x.toFixed(0)}, ${p.y.toFixed(0)}): ${rv.surfaceY[i]} → ${s}`);
          wet++;
        });
      (a.falls ?? []).forEach((f, i) => cmp(f, b.falls![i], `fall ${i}`, null));
      expect(b.falls!.length).toBe((a.falls ?? []).length + 1);
      console.log(`THE LIFT seed ${seed}: ${moved} heights + ${D}, ${same} unchanged, ${wet} water points; ${goneS} natural solids and ${goneD} decor cleared; across the line: ${spans.join(', ') || 'none'}; ${R.edited.length} vertices shaped`);
      expect(bad).toEqual([]);
    }, T);
});
