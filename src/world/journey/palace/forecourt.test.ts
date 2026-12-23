// I-1 (v), THE FORECOURT: the lead's rows — nothing standable in his court above 79.0 but floor; the slide-off flag only within
// its fence; every tall piece flush to a wall or ≥ 3 m clear; no slot or chimney; the fighting floor and the patio clear but for
// the named pieces; the patio flush (drawn paving); the eighth barred gate; his hall untouched (`hallSealed` runs on its own).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { box3 } from '../../../core/math';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { capExitProblems, drawnProblems, slideTopProblems } from '../../slideTop';
import { longForm } from '../mode';
import { FORECOURT } from './forecourt';
import { asBuilt } from './lift.testkit';
import { palaceSolids, slots } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const TALL = new Set(['forecourt-screen', 'forecourt-gate-pier', 'forecourt-bell-dome', 'lantern-post', 'trunk']);
// (the west screen's east end reaches x −9.5 into the fighting floor's west edge: the lead's ruling, to hide the FORECOURT shrine)
const NAMED_ON_FLOOR = new Set(['forecourt-gate-pier', 'lantern-post', 'forecourt-lintel', 'forecourt-basin', 'forecourt-screen']);

describe('the forecourt (I-1 (v))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const F = FORECOURT, C = F.court;
      const inK8 = (s: Solid) => { const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2; return cx > C.x0 + 0.6 && cx < C.x1 - 0.6 && cz > C.z0 + 0.6 && cz < C.z1; };
      // NOTHING STANDABLE IN K8 ABOVE 79.0 but its floor (a flagged top or a trunk is no standing place)
      const high = L.solids.filter((s) => inK8(s) && s.slideTop !== true && s.tag !== 'trunk' && s.box.max.y > F.floor + 1.0 + 1e-6);
      expect(high.map((s) => `#${s.id} ${s.tag} ${s.box.max.y}`)).toEqual([]);
      // K8's walls and posts flagged (ids kept); every tall piece flagged
      const walls = L.solids.filter((s) => (s.tag === 'temple-wall' || s.tag === 'wall-post') && s.box.max.y < 81.5 && s.box.max.x > C.x0 - 0.2 && s.box.min.x < C.x1 + 0.2 && s.box.max.z > C.z0 - 0.2 && s.box.min.z < C.z1 + 0.2);
      expect(walls.length).toBeGreaterThanOrEqual(10);
      expect(walls.filter((s) => s.slideTop !== true).map((s) => s.id)).toEqual([]);
      const { mine } = palaceSolids(L);
      const pieces = mine.filter((s) => s.box.min.z > C.z0 - 1 && s.box.max.x > C.x0 && s.box.min.x < C.x1);
      expect(pieces.filter((s) => TALL.has(s.tag ?? '') && s.tag !== 'trunk' && s.slideTop !== true).map((s) => s.id)).toEqual([]);
      // THE FENCE and no anchor on a cap (the level's own validator rows)
      expect(slideTopProblems(L)).toEqual([]);
      // EVERY CAP HAS A WAY OFF (the screens, the piers, the bell, the posts, his court's walls and posts; the pagoda's roofs)
      expect(capExitProblems(L, new PhysicsWorld(L))).toEqual([]);
      // TALL PIECES FLUSH TO A WALL OR ≥ 3 m CLEAR OF IT (the lead's slot rule)
      const gap = (a: Solid, b: Solid) => Math.hypot(Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x, 0), Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z, 0));
      const wallish = L.solids.filter((s) => s.tag === 'temple-wall' && s.box.max.z > C.z0 - 1 && s.box.min.z < C.z1 + 1.5 && s.box.max.x > C.x0 - 1 && s.box.min.x < C.x1 + 1);
      const near: string[] = [];
      for (const p of pieces.filter((s) => TALL.has(s.tag ?? ''))) for (const w of wallish) { const g = gap(p, w); if (g > 0.01 && g < 3 - 1e-6) near.push(`#${p.id} ${p.tag} ${g.toFixed(2)} m from wall #${w.id}`); }
      expect(near).toEqual([]);
      // no slot 0.5–1.4 m, no chimney, among the forecourt's pieces and what stands by them
      const by = L.solids.filter((s) => s.box.max.x > C.x0 - 2 && s.box.min.x < C.x1 + 2 && s.box.max.z > C.z0 - 2 && s.box.min.z < C.z1 + 2);
      expect(slots(L, pieces, by)).toEqual([]);
      // THE FIGHTING FLOOR AND THE PATIO (x −11 … 11, z 911 … 935): no solid but the named pieces (the gate's piers and posts, the
      // fallen lintel, the basin)
      const inFloor = L.solids.filter((s) => s.box.max.x > -11 && s.box.min.x < 11 && s.box.max.z > 911 && s.box.min.z < 934.9 /* (his hall's face, untouched) */ && s.box.max.y > F.floor + 0.05 && s.box.min.y < F.floor + 3);
      expect(inFloor.filter((s) => !NAMED_ON_FLOOR.has(s.tag ?? '')).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      // THE PATIO (drawn paving, flush) and the hall's roof: the drawn records' claims
      const ph = new PhysicsWorld(L);
      expect((L.drawn ?? []).map((d) => d.tag).sort()).toEqual(['forecourt-patio', 'palace-hall-roof']);
      expect(drawnProblems(L, (x, z) => ph.terrainHeight(x, z))).toEqual([]);
      // THE EIGHTH BARRED GATE
      const g = (L.barredGates ?? []).find((q) => q.id === F.gate.id)!;
      expect(g).toBeDefined();
      expect(g.look).toBe('doors');
      expect(g.groups).toEqual([513, 514]);
      expect([g.bar[0].min.x, g.bar[0].max.x, g.bar[0].max.y, g.bar[0].min.z, g.bar[0].max.z]).toEqual([-5.08, 5.08, 84.08, 934, 935]);
      // it meets no wall at an edge only: beside the doorway and over it something solid lies against its back
      for (const [x, y] of [[-5.04, 80], [5.04, 80], [0, 84.04]]) expect(L.solids.some((s) => x > s.box.min.x && x < s.box.max.x && y > s.box.min.y && y < s.box.max.y && s.box.min.z <= 935 && s.box.max.z > 935), `behind the beam at (${x}, ${y})`).toBe(true);
      expect(L.solids.filter((s) => s.tag === 'wall-post' && s.box.min.x < 5.08 && s.box.max.x > -5.08 && s.box.min.z < 935 && s.box.max.z > 934).length, 'posts it runs into').toBe(2);
      // THE FULL HEAL: on this gate, and a player touching the basin (his radius, 0.35 m) from any side stands inside its box
      const h = g.heal!, bs = F.basin, r = 0.36, mx = (bs.x0 + bs.x1) / 2, mz = (bs.z0 + bs.z1) / 2;
      expect(h).toBeDefined();
      for (const [x, z] of [[bs.x0 - r, mz], [bs.x1 + r, mz], [mx, bs.z0 - r], [mx, bs.z1 + r]]) {
        expect(x > h.min.x && x < h.max.x && z > h.min.z && z < h.max.z, `(${x}, ${z}) at the basin is in the heal box`).toBe(true);
        expect(F.floor > h.min.y && F.floor < h.max.y).toBe(true);
      }
      // THE FORECOURT SHRINE (the lead's rows): ≥ 16 m from every post of the five but the west red's (≥ 15.5 m, by name); 3 m of open ground (1.5 m clear of every solid at
      // body height, level floor); HIDDEN FROM ALL FIVE by the game's own sight test (a blade's eye, 1.55 m, to the
      // head, chest and shins of a body at the resume point ± its radius) with 0.5 m to spare: every line still blocked with the
      // whole line (eye and body) shifted sideways by up to 0.5 m in 0.05 m steps — whatever blocks it (the west screen; for the east
      // red, the east pier, the west screen's east end face through the gate's opening, and the west pier, in turn)
      const sh = F.shrine, posts = F.posts.map(([x, z]) => [x, z] as [number, number]);
      expect(Math.min(...posts.slice(1).map(([x, z]) => Math.hypot(x - sh.x, z - sh.z)))).toBeGreaterThanOrEqual(16);
      expect(posts[0]).toEqual([-6, 918]);
      expect(Math.hypot(posts[0][0] - sh.x, posts[0][1] - sh.z)).toBeGreaterThanOrEqual(15.5);
      const atBody = L.solids.filter((s) => s.box.max.y > F.floor + 0.4 && s.box.min.y < F.floor + 1.7);
      const plan = (s: Solid, x: number, z: number) => Math.hypot(Math.max(s.box.min.x - x, x - s.box.max.x, 0), Math.max(s.box.min.z - z, z - s.box.max.z, 0));
      expect(atBody.filter((s) => plan(s, sh.x, sh.z) < 1.5).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      for (const [rx, rz] of posts) {
        const n = Math.hypot(sh.x - rx, sh.z - rz), nx = -(sh.z - rz) / n, nz = (sh.x - rx) / n;
        for (let k = -10; k <= 10; k++) {
          const o = k * 0.05;
          for (const dx of [-0.35, 0, 0.35]) for (const dz of [-0.35, 0, 0.35]) for (const y of [F.floor + 1.55, F.floor + 0.85, F.floor + 0.35]) {
            const eye = { x: rx + nx * o, y: F.floor + 1.55, z: rz + nz * o }, to = { x: sh.x + dx + nx * o, y, z: sh.z + dz + nz * o };
            expect(ph.lineOfSight(eye, to), `red (${rx}, ${rz}) shifted ${o.toFixed(2)} sees (${to.x.toFixed(2)}, ${y}, ${to.z.toFixed(2)})`).toBe(false);
          }
        }
      }
      // THE WAYS FROM THE WEST GAP TO THE PATIO, measured as FREE GROUND AT BODY HEIGHT BETWEEN ALL SOLIDS (everything over the
      // motor's 0.4 m step: the garden's stones, the lintel, the basin, the plinths — not the 0.3 m kerb): the widest way from the strip
      // inside the west gap to the patio through each opening in turn (the screen, the piers and the east screen, and lines between
      // them, closing the other openings), its narrowest point × 2. The west passage (3 m, the flush-or-3 m rule) is not a way here.
      const cuts: Record<string, [number, number, number, number]> = {
        'west passage': [-21.4, 913.5, -18.4, 913.5],
        'screen ↔ west pier': [-9.5, 913.5, -4.2, 916.75],
        "the gate's opening": [-3, 916.75, 3, 916.75],
        'east pier ↔ east screen': [4.2, 916.75, 15.7, 918],
        'east screen ↔ east wall': [16.3, 918, 21.4, 918],
      };
      const blockers = [...atBody, { box: g.bar[0] } as Solid];
      const widths: Record<string, number> = {};
      for (const w of ['screen ↔ west pier', "the gate's opening", 'east pier ↔ east screen'])
        widths[w] = widestWay(blockers, Object.entries(cuts).filter(([k]) => k !== w).map(([, c]) => c), (x, z) => x > -18 && x < -16 && z > 907 && z < 912, (x, z) => x > -11 && x < 11 && z > 922 && z < 933);
      console.log(`FORECOURT seed ${seed} WAYS (free ground): ${Object.entries(widths).map(([k, v]) => `${k} ${v.toFixed(2)} m`).join('; ')}`);
      for (const [k, v] of Object.entries(widths)) expect(v, k).toBeGreaterThanOrEqual(5 - 1e-9);
      // ... AND FROM THE EAST DOORWAY (inside its 5 m mouth) to the patio, every opening open
      widths['east doorway → patio'] = widestWay(blockers, [], (x, z) => x > 19.5 && x < 21.3 && z > 919 && z < 921, (x, z) => x > -11 && x < 11 && z > 922 && z < 933);
      console.log(`FORECOURT seed ${seed} east doorway → patio ${widths['east doorway → patio'].toFixed(2)} m (the doorway itself is 5.0 m)`);
      expect(widths['east doorway → patio']).toBeGreaterThanOrEqual(5 - 0.06);
      // NOTHING TALLER THAN THE MOTOR's STEP WITHIN 2.5 m OF A POSTED RED but the gate's piers (the lead's row, after the lintel at the
      // east red's feet doubled the pressure from the east entry and stalled a red chased round the east pier)
      for (const [rx, rz] of F.posts.filter((p) => p[2] === 513)) {
        const crowd = L.solids.filter((s) => s.tag !== 'forecourt-gate-pier' && s.box.max.y > F.floor + 0.4 && s.box.min.y < F.floor + 1.7 && plan(s, rx, rz) < 2.5);
        expect(crowd.map((s) => `#${s.id} ${s.tag} ${plan(s, rx, rz).toFixed(2)} m from the red at (${rx}, ${rz})`)).toEqual([]);
      }
      // THE COURT IS ENCLOSED BUT FOR ITS TWO ENTRIES (the lead's ruling on the north corners): a body's footprint (0.35 m) flooded
      // from the patio over the court, the bar shut, never leaves it except through the west gap and the east doorway
      expect(escapes(blockers, (x, z) => x < -21.4 && z > 909 && z < 912, (x, z) => x > 21.4 && z > 917.5 && z < 922.5)).toEqual([]);
      // EVERY BAR HAS A WAY OFF (the lead: every barred gate's bar is `slideTop`; the controller makes its solid at I-2): the bar as a
      // flagged solid, the level's way-off row
      {
        const bar = g.bar[0];
        L.solids.push({ id: 999998, box: box3(bar.min.x, bar.min.y, bar.min.z, bar.max.x, bar.max.y, bar.max.z), material: 'wood', tag: 'test-bar', slideTop: true });
        try {
          expect(capExitProblems(L, new PhysicsWorld(L)).filter((q) => q.includes('999998'))).toEqual([]);
        } finally {
          L.solids.pop();
        }
      }
      // THE FIVE's POSTS REACHED ON FOOT FROM BOTH ENTRIES WITH THE BEAM DOWN (its bar a solid): the reds at the gate (∓6, 918), the
      // whites (−4, 932), (0, 931), (4, 932) — from the west gap (S4's top) and from the east doorway (the gorge way); and THE WALK BACK
      // from the east corner's outward landing (a body shed north off its wall, on K9's floor) by the east doorway
      const bar = g.bar[0];
      L.solids.push({ id: 999999, box: box3(bar.min.x, bar.min.y, bar.min.z, bar.max.x, bar.max.y, bar.max.z), material: 'wood', tag: 'test-bar' });
      try {
        const posts: [number, number][] = F.posts.map(([x, z]) => [x, z]);
        const entries: { name: string; way: [number, number][] }[] = [
          { name: 'west gap', way: [[-24, 910.5], [-20, 910.5], [-8, 911], [0, 914], [0, 919]] },
          { name: 'east doorway', way: [[25, 920], [19, 920], [19, 924.5], [14.5, 925], [8, 925]] },
        ];
        {
          const sim = new Sim(L);
          const p = createPlayer({ spawn: { x: 20.2, y: sim.physics.groundHeight(20.2, 937, 80).y, z: 937 }, yaw: Math.PI });
          sim.add(p);
          for (let t = 0; t < 20; t++) sim.step(emptyInput(), FIXED_DT);
          const r = driveRoute(sim, p, [[24, 937], [24, 920], [19, 920], [19, 924.5], [8, 925]].map(([x, z]) => ({ x, z })), { legTimeout: 20 });
          expect(`the east corner's landing → the patio: ${r.failure ?? 'reached'}`).toBe("the east corner's landing → the patio: reached");
        }
        for (const e of entries)
          for (const [px, pz] of posts) {
            const sim = new Sim(L);
            const [x0, z0] = e.way[0];
            const p = createPlayer({ spawn: { x: x0, y: sim.physics.groundHeight(x0, z0, 80).y, z: z0 }, yaw: 0 });
            sim.add(p);
            for (let t = 0; t < 20; t++) sim.step(emptyInput(), FIXED_DT);
            const r = driveRoute(sim, p, [...e.way, [px, pz]].map(([x, z]) => ({ x, z })), { legTimeout: 20 });
            expect(`${e.name} → (${px}, ${pz}): ${r.failure ?? 'reached'}`).toBe(`${e.name} → (${px}, ${pz}): reached`);
          }
      } finally {
        L.solids.pop();
      }
      console.log(`FORECOURT seed ${seed}: ${pieces.length} pieces; K8 walls flagged ${walls.length}; tall pieces ${pieces.filter((s) => TALL.has(s.tag ?? '')).length}`);
    });
});

const crosses = (ax: number, az: number, bx: number, bz: number, [cx, cz, dx, dz]: [number, number, number, number]) => {
  const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return o(ax, az, bx, bz, cx, cz) !== o(ax, az, bx, bz, dx, dz) && o(cx, cz, dx, dz, ax, az) !== o(cx, cz, dx, dz, bx, bz);
};
const planDist = (s: Solid, x: number, z: number) => Math.hypot(Math.max(s.box.min.x - x, x - s.box.max.x, 0), Math.max(s.box.min.z - z, z - s.box.max.z, 0));

/** The widest way from S to P over his court's floor (x −21.4 … 21.4, z 906 … 935, 0.05 m cells) between the blockers in plan, the
 *  cut lines closed: twice the largest clearance a path keeps (cells joined in falling order of clearance until S meets P). */
function widestWay(blockers: Solid[], cut: [number, number, number, number][], S: (x: number, z: number) => boolean, P: (x: number, z: number) => boolean): number {
  const d = 0.05, x0 = -21.4, z0 = 906, nx = Math.round(42.8 / d), nz = Math.round(29 / d);
  const cx = (i: number) => x0 + (i + 0.5) * d, cz = (j: number) => z0 + (j + 0.5) * d;
  const near = blockers.filter((s) => s.box.max.x > x0 - 8 && s.box.min.x < -x0 + 8 && s.box.max.z > z0 - 8 && s.box.min.z < 943);
  const clr = new Float64Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let m = 8;
    for (const s of near) { const q = planDist(s, cx(i), cz(j)); if (q < m) m = q; }
    clr[j * nx + i] = m;
  }
  const order = [...clr.keys()].sort((a, b) => clr[b] - clr[a]);
  const par = new Int32Array(nx * nz).map((_, k) => k), on = new Uint8Array(nx * nz), flag = new Uint8Array(nx * nz);
  const find = (k: number): number => { while (par[k] !== k) { par[k] = par[par[k]]; k = par[k]; } return k; };
  for (const k of order) {
    const i = k % nx, j = (k - i) / nx;
    on[k] = 1;
    flag[k] = (S(cx(i), cz(j)) ? 1 : 0) | (P(cx(i), cz(j)) ? 2 : 0);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i2 = i + di, j2 = j + dj;
      if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= nz) continue;
      const k2 = j2 * nx + i2;
      if (!on[k2] || cut.some((c) => crosses(cx(i), cz(j), cx(i2), cz(j2), c))) continue;
      const r1 = find(k), r2 = find(k2);
      if (r1 !== r2) { par[r2] = r1; flag[r1] |= flag[r2]; }
    }
    if (flag[find(k)] === 3) return 2 * clr[k];
  }
  return 0;
}

/** A body's footprint (0.35 m) flooded from the patio's centre (0.25 m cells, x −26 … 26, z 903 … 940): every cell it reaches
 *  outside his court (x −21.4 … 21.4, z 906 … 935.06) but for the two entries (where it stops). */
function escapes(blockers: Solid[], westGap: (x: number, z: number) => boolean, eastDoor: (x: number, z: number) => boolean): string[] {
  const d = 0.25, x0 = -26, z0 = 903, nx = Math.round(52 / d), nz = Math.round(37 / d);
  const near = blockers.filter((s) => s.box.max.x > x0 - 1 && s.box.min.x < -x0 + 1 && s.box.max.z > z0 - 1 && s.box.min.z < 941);
  const free = (x: number, z: number) => near.every((s) => planDist(s, x, z) >= 0.35);
  const seen = new Uint8Array(nx * nz), out: string[] = [];
  const q: number[] = [Math.round((0 - x0) / d) + Math.round((928 - z0) / d) * nx];
  seen[q[0]] = 1;
  while (q.length) {
    const k = q.pop()!, i = k % nx, j = (k - i) / nx, x = x0 + i * d, z = z0 + j * d;
    const inCourt = x >= -21.4 && x <= 21.4 && z >= 906 && z <= 935.06;
    if (!inCourt) {
      if (westGap(x, z) || eastDoor(x, z)) continue;
      out.push(`(${x.toFixed(2)}, ${z.toFixed(2)})`);
      if (out.length > 5) return out;
      continue;
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i2 = i + di, j2 = j + dj, k2 = j2 * nx + i2;
      if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= nz || seen[k2]) continue;
      if (!free(x0 + i2 * d, z0 + j2 * d)) continue;
      seen[k2] = 1;
      q.push(k2);
    }
  }
  return out;
}
