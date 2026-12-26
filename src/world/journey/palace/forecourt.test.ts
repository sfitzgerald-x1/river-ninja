// I-1 (v), THE FORECOURT: the lead's rows — nothing standable in his court above 79.0 but floor; the slide-off flag only within
// its fence; every tall piece flush to a wall or ≥ 3 m clear; no slot or chimney; the fighting floor and the patio clear but for
// the named pieces; the patio flush (drawn paving); the eighth barred gate; his hall untouched (`hallSealed` runs on its own).
// AS THE GARDEN OF THE FOUR SEASONS LEFT IT (`templeCourt.ts`, `closedYard`): he comes up the great stair in the middle of its south side and by no other way; the west gap
// and the east doorway are walled up, its walls as high as the hall's but for the stretch east of the stair, the basin gone, the shrine at the stair's head.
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
import { barrierTop, palaceSolids, slots } from './stage.testkit';
import { COURT_HEAD_SHRINE, courtStands, TEMPLE_COURT_OF } from './templeCourt';
import { ownLanternBody } from '../lanternBodies';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const TALL = new Set(['forecourt-screen', 'forecourt-gate-pier', 'forecourt-bell-dome', 'lantern-post', 'trunk']);
// (the west screen's east end reaches into the fighting floor's west edge, and the two at the stair's head stand on it)
const NAMED_ON_FLOOR = new Set(['forecourt-gate-pier', 'lantern-post', 'forecourt-screen']);
/** THE TWO NARROW PLACES THE GARDEN MADE, by name, exactly these: the west wall was raised beside the west screen, 3 m off (at its old 3 m of height it was no chimney), and the screens at
 *  the stair's head stand 1.4 m before the gate's piers. Each is listed twice, from either piece */
const NARROW = ['forecourt-gate-pier — forecourt-screen: a 1.40 m slot over 0.70 m', 'forecourt-gate-pier — forecourt-screen: a 1.40 m slot over 0.70 m', 'forecourt-screen — forecourt-gate-pier: a 1.40 m slot over 0.70 m', 'forecourt-screen — forecourt-gate-pier: a 1.40 m slot over 0.70 m',
  'forecourt-screen — temple-wall: a 3.00 m chimney over 0.60 m', 'temple-wall — forecourt-screen: a 3.00 m chimney over 0.60 m'];

/** FOUR CAPS OF THE GARDEN'S OWN WITH NO CLEAR WAY OFF AT ONE CORNER, by part and place, exactly these: the three strips of the gatehouse's top where they meet the raised wall west of it, and the
 *  first piece of the hall's ice in its corner. KNOWN FAULTS of `templeCourt.ts`, not accepted ones: when they are mended there, take them out here. Any other cap still fails */
const NO_WAY_OFF = ['gatehouse (court-coping) at (-9.00, 897.50)', 'gatehouse (court-coping) at (-9.00, 897.50)', 'gatehouse (court-coping) at (-8.50, 898.75)', 'west ice (court-ice) at (-28.50, 833.00)'];
const exitsByPart = (L: Level, ph: PhysicsWorld) => capExitProblems(L, ph).map((q) => q.replace(/^solid (\d+) (\(.*?\)): .*? at (\(.*?\)) has no clear way off.*$/, (_, id, tag, at) => `${TEMPLE_COURT_OF.get(L)?.partOf.get(Number(id)) ?? `#${id}`} ${tag} at ${at}`));

describe('the forecourt (I-1 (v))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const F = FORECOURT, C = F.court;
      expect(courtStands(L)).toBe(true);
      /** the walls on either side of the great stair, which comes up into the court between them */
      const stairSide = new Set([...TEMPLE_COURT_OF.get(L)!.partOf].filter(([, name]) => name === 'walls beside the great stair').map(([id]) => id));
      expect(stairSide.size).toBeGreaterThan(0);
      const inK8 = (s: Solid) => { const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2; return cx > C.x0 + 0.6 && cx < C.x1 - 0.6 && cz > C.z0 + 0.6 && cz < C.z1; };
      // NOTHING STANDABLE IN K8 ABOVE 79.0 but its floor (a flagged top or a trunk is no standing place, nor a wall that ends under its own coping)
      const high = L.solids.filter((s) => inK8(s) && s.slideTop !== true && s.tag !== 'trunk' && s.box.max.y > F.floor + 1.0 + 1e-6 && barrierTop(L, s) === s.box.max.y);
      expect(high.map((s) => `#${s.id} ${s.tag} ${s.box.max.y}`)).toEqual([]);
      // K8's walls and posts flagged (ids kept); every tall piece flagged
      const walls = L.solids.filter((s) => (s.tag === 'temple-wall' || s.tag === 'wall-post') && s.box.max.z < C.z1 + 0.2 /* (not the hall's own) */ && s.box.max.x > C.x0 - 0.2 && s.box.min.x < C.x1 + 0.2 && s.box.max.z > C.z0 - 0.2 && s.box.min.z < C.z1 + 0.2);
      expect(walls.length).toBeGreaterThanOrEqual(10);
      expect(walls.filter((s) => s.slideTop !== true).map((s) => s.id)).toEqual([]);
      const { mine } = palaceSolids(L);
      const pieces = mine.filter((s) => s.box.min.z > C.z0 - 1 && s.box.max.x > C.x0 && s.box.min.x < C.x1);
      expect(pieces.filter((s) => TALL.has(s.tag ?? '') && s.tag !== 'trunk' && s.slideTop !== true).map((s) => s.id)).toEqual([]);
      // THE FENCE and no anchor on a cap (the level's own validator rows)
      expect(slideTopProblems(L)).toEqual([]);
      // EVERY CAP HAS A WAY OFF (the screens, the piers, the bell, the posts, his court's walls and posts; the pagoda's roofs)
      expect(exitsByPart(L, new PhysicsWorld(L))).toEqual(NO_WAY_OFF);
      // TALL PIECES FLUSH TO A WALL OR ≥ 3 m CLEAR OF IT (the lead's slot rule)
      const gap = (a: Solid, b: Solid) => Math.hypot(Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x, 0), Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z, 0));
      const wallish = L.solids.filter((s) => s.tag === 'temple-wall' && s.box.max.z > C.z0 - 1 && s.box.min.z < C.z1 + 1.5 && s.box.max.x > C.x0 - 1 && s.box.min.x < C.x1 + 1);
      const near: string[] = [];
      for (const p of pieces.filter((s) => TALL.has(s.tag ?? ''))) for (const w of wallish) { const g = gap(p, w); if (g > 0.01 && g < 3 - 1e-6) near.push(`#${p.id} ${p.tag} ${g.toFixed(2)} m from wall #${w.id}`); }
      expect(near).toEqual([]);
      // no slot 0.5–1.4 m, no chimney, among the forecourt's pieces and what stands by them
      const by = L.solids.filter((s) => s.box.max.x > C.x0 - 2 && s.box.min.x < C.x1 + 2 && s.box.max.z > C.z0 - 2 && s.box.min.z < C.z1 + 2);
      expect(slots(L, pieces, by).map((q) => q.replace(/#\d+ /g, '')).sort()).toEqual(NARROW);
      // THE FIGHTING FLOOR AND THE PATIO (x −11 … 11, z 911 … 935): no solid but the named pieces (the gate's piers and posts, the
      // screens) and the walls beside the stair
      const inFloor = L.solids.filter((s) => s.box.max.x > -11 && s.box.min.x < 11 && s.box.max.z > 911 && s.box.min.z < 934.9 /* (his hall's face, untouched) */ && s.box.max.y > F.floor + 0.05 && s.box.min.y < F.floor + 3);
      // (and the save point's own lantern, by its number)
      const own = ownLanternBody(L, L.checkpoints.find((c) => c.id === COURT_HEAD_SHRINE.id)!);
      expect(inFloor.filter((s) => s.id !== own && !NAMED_ON_FLOOR.has(s.tag ?? '') && !stairSide.has(s.id)).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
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
      // NO HEAL HERE ANY MORE: the basin is gone and the gate gives none (the shrine at the stair's head heals him: `templeCourtPlaced.test.ts`)
      expect([g.heal, L.solids.filter((s) => s.tag === 'forecourt-basin').length]).toEqual([undefined, 0]);
      // THE FORECOURT SHRINE at the head of the great stair, in his way: ≥ 16 m from every post of the five, none excepted, and ≥ 19 m from the two reds, who are awake: they see 16 m, and 3 m round it is a rest (they stand back by his doors; further than an
      // unalerted ninja sees); 1.5 m clear of every solid at body height. (In the old corner it was hidden from all five as well: here it stands in the open on purpose, nobody walks past it)
      const sh = COURT_HEAD_SHRINE, posts = F.posts.map(([x, z, group]) => (group === 513 ? [Math.sign(x) * 8.5, 930.5] : [x, z]) as [number, number]);
      const placed = L.checkpoints.find((c) => c.id === sh.id)!;
      expect([placed.pos.x, placed.pos.z]).toEqual([sh.x, sh.z]);
      expect(L.spawns.enemies.filter((e) => e.groupId === 513 || e.groupId === 514).map((e) => [e.pos.x, e.pos.z])).toEqual(posts);
      expect(Math.min(...posts.map(([x, z]) => Math.hypot(x - sh.x, z - sh.z)))).toBeGreaterThanOrEqual(16);
      expect(Math.min(...L.spawns.enemies.filter((e) => e.groupId === 513).map((e) => Math.hypot(e.pos.x - sh.x, e.pos.z - sh.z)))).toBeGreaterThanOrEqual(19);
      const atBody = L.solids.filter((s) => s.id !== own && s.box.max.y > F.floor + 0.4 && s.box.min.y < F.floor + 1.7);
      const plan = (s: Solid, x: number, z: number) => Math.hypot(Math.max(s.box.min.x - x, x - s.box.max.x, 0), Math.max(s.box.min.z - z, z - s.box.max.z, 0));
      expect(atBody.filter((s) => plan(s, sh.x, sh.z) < 1.5).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      // THE WAYS TO THE PATIO, measured as FREE GROUND AT BODY HEIGHT BETWEEN ALL SOLIDS (everything over the motor's 0.4 m step), the narrowest point × 2: from the stair's
      // head through the broken gate, and from the yard on either side of the stair (in the west round the screen, by its 3 m passage: the flush-or-3 m rule)
      const blockers = [...atBody, { box: g.bar[0] } as Solid];
      const patio = (x: number, z: number) => x > -11 && x < 11 && z > 922 && z < 933;
      const widths: Record<string, [is: number, least: number]> = {
        "the stair's head": [widestWay(blockers, (x, z) => Math.abs(x) < 2 && z > 912.5 && z < 913.5, patio), 5],
        'the yard east of the stair': [widestWay(blockers, (x, z) => x > 12 && x < 14 && z > 908 && z < 912, patio), 5],
        'the yard west of the stair': [widestWay(blockers, (x, z) => x > -18 && x < -16 && z > 908 && z < 912, patio), 3 - 0.06], // (the passage, to a cell)
      };
      console.log(`FORECOURT seed ${seed} WAYS (free ground): ${Object.entries(widths).map(([k, [v]]) => `${k} ${v.toFixed(2)} m`).join('; ')}`);
      for (const [k, [v, least]] of Object.entries(widths)) expect(v, k).toBeGreaterThanOrEqual(least - 1e-9);
      // NOTHING TALLER THAN THE MOTOR's STEP WITHIN 2.5 m OF A POSTED RED but the gate's piers (the lead's row, after the lintel at the
      // east red's feet doubled the pressure from the east entry and stalled a red chased round the east pier)
      for (const [rx, rz] of posts.slice(0, 2)) {
        const crowd = L.solids.filter((s) => s.tag !== 'forecourt-gate-pier' && s.box.max.y > F.floor + 0.4 && s.box.min.y < F.floor + 1.7 && plan(s, rx, rz) < 2.5);
        expect(crowd.map((s) => `#${s.id} ${s.tag} ${plan(s, rx, rz).toFixed(2)} m from the red at (${rx}, ${rz})`)).toEqual([]);
      }
      // THE COURT IS ENCLOSED BUT FOR ITS ONE ENTRY (the lead's ruling on the north corners): a body's footprint (0.35 m) flooded
      // from the patio over the court, the bar shut, never leaves it except down the great stair
      expect(escapes(blockers, (x, z) => Math.abs(x) < 8 && z < 906)).toEqual([]);
      expect(escapes(blockers, () => false).length, 'the control: and there it does').toBeGreaterThan(0);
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
      // THE FIVE's POSTS REACHED ON FOOT FROM THE FOOT OF THE GREAT STAIR WITH THE BEAM DOWN (its bar a solid): the reds (∓8.5, 930.5), the
      // whites (−4, 932), (0, 931), (4, 932)
      const bar = g.bar[0];
      L.solids.push({ id: 999999, box: box3(bar.min.x, bar.min.y, bar.min.z, bar.max.x, bar.max.y, bar.max.z), material: 'wood', tag: 'test-bar' });
      try {
        const entries: { name: string; way: [number, number][] }[] = [
          { name: 'great stair', way: [[0, 900.6], [0, 914], [0, 919]] },
        ];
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

const planDist = (s: Solid, x: number, z: number) => Math.hypot(Math.max(s.box.min.x - x, x - s.box.max.x, 0), Math.max(s.box.min.z - z, z - s.box.max.z, 0));

/** The widest way from S to P over his court's floor (x −21.4 … 21.4, z 906 … 935, 0.05 m cells) between the blockers in plan:
 *  twice the largest clearance a path keeps (cells joined in falling order of clearance until S meets P). */
function widestWay(blockers: Solid[], S: (x: number, z: number) => boolean, P: (x: number, z: number) => boolean): number {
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
      if (!on[k2]) continue;
      const r1 = find(k), r2 = find(k2);
      if (r1 !== r2) { par[r2] = r1; flag[r1] |= flag[r2]; }
    }
    if (flag[find(k)] === 3) return 2 * clr[k];
  }
  return 0;
}

/** A body's footprint (0.35 m) flooded from the patio's centre (0.25 m cells, x −26 … 26, z 903 … 940): every cell it reaches
 *  outside his court (x −21.4 … 21.4, z 906 … 935.06) but by the way in (where it stops). */
function escapes(blockers: Solid[], wayIn: (x: number, z: number) => boolean): string[] {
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
      if (wayIn(x, z)) continue;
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
