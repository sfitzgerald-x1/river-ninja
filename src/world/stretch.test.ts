// THE STRETCH (`stretch.ts`): on the real journey build, by default seed 1, the long form (`JOURNEY_LONG=1`) seeds 1–3 —
// the stretched level against the same build with the stretch off, record by record:
//  - SOUTH OF THE FIRST CUT, BYTE-IDENTICAL: every height row ≤ the cut, and every solid, decor item, zone, spawn,
//    checkpoint, fort, fall and path wholly south of it;
//  - INSIDE EACH MOVED BLOCK, RIGID: every solid's box (never across a cut) and tag, every decor item, zone (one that spans a
//    cut stretches with it: listed), spawn, checkpoint, fall and fort box is the old one moved by its block's dz — ids and
//    order unchanged; every height row is its old row moved (the far fields the same: `stretch.far.test.ts`);
//  - EACH STRIP IS ITS CUT ROW CARRIED NORTH (the valley edges' crest band |x| ≥ 138 excepted: its crest is varied there);
//  - THE CUTS: no solid across any cut used (a seed's cut moved by whole cells is recorded); the long form also builds the
//    12 seeds and lists their cuts — no cut moved on any;
//  - THE GUARD: no enemy group (members, trigger, patrol, watch), fort (its own boxes and points) or checkpoint (and its
//    zones) pulled apart across a cut — a group placed in the post-stretch phase is placed after it;
//  - THE STRETCHED LEVEL's OWN EDGES (what a rigid move cannot prove): the far fields meet the grid — the north field's first
//    row the grid's last, the side fields' posts on the grid's edge vertices — and each other at the north corners; from the
//    valley head's eight eyes (moved: `jz`) the terrain's edge is the skyline on no bearing within the fog; no path-reachable
//    standable ground within 10 m of the level's bounds (sides or north), strips included.
import { describe, expect, it } from 'vitest';
import type { Level, TerrainData } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { dzOf, jz, JOURNEY_STRETCH, STRETCH_OF } from './stretch';
import { FOREST_GROUND_ON, NEW_VALLEY } from './forestGround';
import { PALACE_GROUND_ON } from './palaceGround';
import { NORTH_LIFT } from './northLift';
import { FOREST_HUNT_ON } from './journey/forestHunt';
import { EMPRESS_DEN_ON } from './empressDen';
import { DEN_ON } from './journey/den';
import { CAMPFIRE_GROUND_ON } from './campfireGround';
import { CAMPFIRE_ON } from './journey/campfire';
import { CAMPFIRE_FIGHT, CAMPFIRE_FIGHT_ON } from './journey/campfireFight';
import { DEN_FIGHT, DEN_FIGHT_ON } from './journey/denFight';

// (the stretch alone: the forest's ground — the post-stretch edit — is off here; `forestGround.test.ts` checks it)
FOREST_GROUND_ON.on = false;
// (and without THE NEW VALLEY, `newValley.ts`: a later step on the stretched level, which raises everything north of its cliff by
// 12 m on purpose; `northLift.test.ts` holds it to exactly that. Two groups build the level AS PLAYED too, below: its own edges
// and the prebuilt parity — the journey coder's condition)
// (and without THE HUNTERS' FOREST: it removes, adds and re-draws paths, enemies and rocks on purpose — the journey coder)
NEW_VALLEY.on = NORTH_LIFT.on = FOREST_HUNT_ON.on = false;
function asPlayed<R>(on: boolean, run: () => R): R {
  if (on) FOREST_GROUND_ON.on = NEW_VALLEY.on = NORTH_LIFT.on = FOREST_HUNT_ON.on = true;
  try {
    return run();
  } finally {
    FOREST_GROUND_ON.on = NEW_VALLEY.on = NORTH_LIFT.on = FOREST_HUNT_ON.on = false;
  }
}

/** With the two heart battles that ship, the den's (`denFight.ts`) and the campfire's (`campfireFight.ts`), or without either. */
function withDen<R>(on: boolean, run: () => R): R {
  const switches = [DEN_ON, EMPRESS_DEN_ON, DEN_FIGHT_ON, CAMPFIRE_ON, CAMPFIRE_GROUND_ON, CAMPFIRE_FIGHT_ON], was = switches.map((s) => s.on);
  for (const s of switches) s.on = on;
  try {
    return run();
  } finally {
    switches.forEach((s, i) => (s.on = was[i]));
  }
}
const DEN_TOO = ', with the den, the campfire and their fights';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 2_400_000;

// (the stretch alone: the palace fortress's ground — the post-stretch edit — is off here; `palaceGround.test.ts` checks it)
PALACE_GROUND_ON.on = false;

function both(seed: number): { a: Level; b: Level } {
  JOURNEY_STRETCH.on = false;
  let a: Level;
  try {
    a = buildJourney(seed);
  } finally {
    JOURNEY_STRETCH.on = true;
  }
  return { a, b: buildJourney(seed) };
}

describe('the stretch', () => {
  // Whole-level isolation with the den and its fight is guarded by src/world/palaceOff.test.ts and src/world/journey/denFight.test.ts
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const { a, b } = withDen(false, () => both(seed));
      const rec = STRETCH_OF.get(b)!;
      expect(rec, 'the stretch record').toBeTruthy();
      const cuts = rec.cuts;
      const dz = (z: number) => dzOf(cuts, z);
      // (records a post-stretch job re-placed or removed on purpose: listed by their job; not compared here)
      const re = new Set((rec.replaced ?? []).map((q) => `${q.kind}:${q.id}`));
      const E = 1e-6;
      const z0 = cuts[0].z;
      const bad: string[] = [];
      const note = (s: string) => bad.length < 30 && bad.push(s);
      // (the cuts: none crossed by a solid)
      for (const c of cuts) if (c.across?.length) note(`cut ${c.z} crossed by ${c.across.join(', ')}`);
      for (const c of cuts) for (const s of b.solids) if (s.box.min.z < c.z + dzOf(cuts, c.z) - E && s.box.max.z > c.z + dzOf(cuts, c.z) + c.dz + E) note(`#${s.id} spans the strip at ${c.z}`);
      // (counts and ids)
      if (a.forts.length !== b.forts.length) note(`forts: ${a.forts.length} → ${b.forts.length}`);
      const removedBy = (kind: string) => (rec.replaced ?? []).filter((q) => q.kind === kind && q.removed).length;
      const addedBy = (kind: string) => (rec.replaced ?? []).filter((q) => q.kind === kind && q.added).length;
      if (a.checkpoints.length - removedBy('checkpoint') + addedBy('checkpoint') !== b.checkpoints.length) note(`checkpoints: ${a.checkpoints.length} → ${b.checkpoints.length}`);
      if (a.decor.length - removedBy('decor') + addedBy('decor') !== b.decor.length) note(`decor: ${a.decor.length} → ${b.decor.length}`);
      if (a.zones.length - removedBy('zone') + addedBy('zone') !== b.zones.length) note(`zones: ${a.zones.length} → ${b.zones.length}`);
      if (a.solids.length - rec.natural.filter((n) => n.removed).length - removedBy('solid') + addedBy('solid') !== b.solids.length) note(`solids: ${a.solids.length} → ${b.solids.length}`);
      const onA = new Set<number | string>(a.spawns.enemies.map((e) => e.id));
      const twice = (rec.replaced ?? []).filter((q) => q.kind === 'enemy' && q.added && onA.has(q.id) && !(rec.replaced ?? []).some((r) => r.kind === 'enemy' && r.id === q.id && r.removed)).length;
      expect(twice, 'enemies added on both levels').toBe(0);
      if (a.spawns.enemies.length - removedBy('enemy') + addedBy('enemy') !== b.spawns.enemies.length) note(`enemies ${a.spawns.enemies.length} → ${b.spawns.enemies.length}`);
      // (the ground: row by row)
      const ta = a.terrain;
      const tb = b.terrain;
      const cs = ta.cellSize;
      const C = ta.cols;
      let rowsBad = 0;
      let firstRow = '';
      for (let r = 0; r < tb.rows; r++) {
        const zn = tb.originZ + r * cs;
        // its source row: the unstretched z (a strip row → its cut)
        let zo = zn;
        let acc = 0;
        for (const c of cuts) {
          if (zn <= c.z + acc + E) break;
          if (zn <= c.z + acc + c.dz + E) {
            zo = c.z;
            acc = NaN;
            break;
          }
          acc += c.dz;
        }
        if (!Number.isNaN(acc)) zo = zn - acc;
        const ro = Math.round((zo - ta.originZ) / cs);
        for (let c = 0; c < C; c++) {
          const x = ta.originX + c * cs;
          if (Number.isNaN(acc) && Math.abs(x) >= 138 - E) continue; // (a strip's crest, varied)
          if (ta.heights[ro * C + c] !== tb.heights[r * C + c]) {
            rowsBad++;
            if (!firstRow) firstRow = `(${x}, ${zn}) from (${x}, ${zo}): ${ta.heights[ro * C + c]} → ${tb.heights[r * C + c]}`;
          }
        }
      }
      if (rowsBad) note(`heights: ${rowsBad} vertices not their source row's, first ${firstRow}`);
      // (south of the first cut, the crest band too)
      for (let r = 0; r < ta.rows && ta.originZ + r * cs <= z0 + E; r++) for (let c = 0; c < C; c++) if (ta.heights[r * C + c] !== tb.heights[r * C + c]) { note(`south row ${ta.originZ + r * cs} differs`); break; }
      // (records: moved rigidly by their own block's dz; a box across a cut — never a solid — stretches)
      const v = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }) => p.x === q.x && p.y === q.y && Math.abs(p.z + dz(p.z) - q.z) < 1e-9;
      const box = (p: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }, q: typeof p) =>
        p.min.x === q.min.x && p.min.y === q.min.y && p.max.x === q.max.x && p.max.y === q.max.y && Math.abs(p.min.z + dz(p.min.z + E) - q.min.z) < 1e-9 && Math.abs(p.max.z + dz(p.max.z - E) - q.max.z) < 1e-9;
      const rigid = (p: { min: { z: number }; max: { z: number } }) => dz(p.min.z + E) === dz(p.max.z - E);
      const stretched: string[] = [];
      const natural = new Set(rec.natural.map((n) => n.id));
      const removedIds = new Set(rec.natural.filter((n) => n.removed).map((n) => n.id));
      const bById = new Map(b.solids.map((q) => [q.id, q]));
      a.solids.forEach((s) => {
        const q = bById.get(s.id);
        if (re.has(`solid:${s.id}`)) return;
        if (removedIds.has(s.id)) {
          if (q) note(`natural #${s.id} recorded removed but present`);
          return;
        }
        if (natural.has(s.id)) {
          // (a natural piece across a cut: moved whole by its centre's block)
          const d = dz((s.box.min.z + s.box.max.z) / 2);
          if (!q || q.id !== s.id || Math.abs(q.box.min.z - s.box.min.z - d) > 1e-9 || Math.abs(q.box.max.z - s.box.max.z - d) > 1e-9 || q.box.min.x !== s.box.min.x || q.box.max.y !== s.box.max.y) note(`natural #${s.id} not moved whole`);
          return;
        }
        if (!q || q.id !== s.id || q.tag !== s.tag || q.material !== s.material || !box(s.box, q.box)) note(`solid #${s.id} ${s.tag}`);
        else if (!rigid(s.box)) note(`solid #${s.id} ${s.tag} across a cut`);
      });
      // (records a post-stretch job re-placed or removed on purpose — listed by their job — are not compared: their job checks them)
      const bDecor = new Map(b.decor.map((q) => [q.id, q]));
      const bZones = new Map(b.zones.map((q) => [q.id, q]));
      const bEnemies = new Map(b.spawns.enemies.map((q) => [q.id, q]));
      a.decor.forEach((d) => {
        if (re.has(`decor:${d.id}`)) return;
        const q = bDecor.get(d.id);
        if (!q || q.id !== d.id || q.kind !== d.kind || q.scale !== d.scale || q.yaw !== d.yaw || !v(d.pos, q.pos)) note(`decor #${d.id} ${d.kind}`);
      });
      a.zones.forEach((z) => {
        if (re.has(`zone:${z.id}`)) return;
        const q = bZones.get(z.id);
        if (!q || q.id !== z.id || q.kind !== z.kind || !box(z.box, q.box)) note(`zone #${z.id} ${z.kind}`);
        else if (!rigid(z.box)) stretched.push(`zone #${z.id} ${z.kind}${z.tag ? ' ' + z.tag : ''}`);
      });
      a.spawns.enemies.forEach((e) => {
        if (re.has(`enemy:${e.id}`)) return;
        const q = bEnemies.get(e.id);
        if (!q || q.id !== e.id || !v(e.pos, q.pos)) note(`enemy #${e.id}`);
      });
      if (!v(a.spawns.player, b.spawns.player)) note('the player spawn');
      a.checkpoints.forEach((c) => {
        if (re.has(`checkpoint:${c.id}`)) return;
        const q = b.checkpoints.find((k) => k.id === c.id);
        if (!q || !v(c.pos, q.pos)) note(`checkpoint #${c.id}`);
      });
      (a.falls ?? []).forEach((f, i) => {
        const q = (b.falls ?? [])[i];
        if (!q || !v(f.lip, q.lip) || !v(f.foot, q.foot) || q.drop !== f.drop) note(`fall ${i}`);
      });
      a.forts.forEach((f, i) => {
        const q = b.forts[i];
        if (!q || q.id !== f.id || !box(f.bounds, q.bounds) || !box(f.courtyard, q.courtyard)) note(`fort #${f.id}`);
        else if (!rigid(f.bounds)) stretched.push(`fort #${f.id}'s box`);
      });
      // (paths: their own vertices moved; the vertices inserted at the cuts lie on the cuts' two edges)
      for (const p of a.paths ?? []) {
        if (re.has(`path:${p.id}`)) continue; // (a path a post-stretch job removed or re-drew)
        const q = (b.paths ?? []).find((r) => r.id === p.id && r.surface === p.surface && r.leg === p.leg);
        if (!q) {
          note(`path ${p.id}`);
          continue;
        }
        const own = q.points.filter((pt) => !cuts.some((c) => Math.abs(pt.z - (c.z + dz(c.z))) < 1e-9 || Math.abs(pt.z - (c.z + dz(c.z) + c.dz)) < 1e-9) || p.points.some((o) => v(o, pt)));
        const want = p.points.map((o) => ({ ...o, z: o.z + dz(o.z) }));
        if (own.length !== want.length || own.some((pt, i) => Math.abs(pt.x - want[i].x) > 1e-9 || Math.abs(pt.z - want[i].z) > 1e-9)) note(`path ${p.id}`);
      }
      // (the guard: nothing pulled apart — a group, a fort, a checkpoint and its zones each within one block)
      for (const x of rec.split) note(`the guard: ${x.kind} ${x.id} across blocks ${x.blocks.join('/')}`);
      // (the bounds)
      if (b.bounds.max.z !== a.bounds.max.z + rec.total) note(`bounds ${a.bounds.max.z} → ${b.bounds.max.z}`);
      console.log(
        `STRETCH seed ${seed}: cuts ${cuts.map((c) => `${c.z}${c.movedFrom !== undefined ? ` (from ${c.movedFrom})` : ''} +${c.dz}${c.naturalMoved ? ` [natural moved whole: ${c.naturalMoved.join(', ')}]` : ''}${c.zonesAcross ? ` [zones across: ${c.zonesAcross.join(', ')}]` : ''}${c.groupsAcross ? ` [groups across: ${c.groupsAcross.join(', ')}]` : ''}`).join(', ')}; rows ${ta.rows} → ${tb.rows}; bounds ${a.bounds.max.z} → ${b.bounds.max.z}; ` +
          `records: ${a.solids.length} solids, ${a.decor.length} decor, ${a.zones.length} zones, ${a.spawns.enemies.length} enemies, ${a.checkpoints.length} checkpoints, ${a.forts.length} forts; stretched across a cut: ${stretched.join(', ') || 'none'}; natural pieces moved whole: ${rec.natural.map((n) => `#${n.id} ${n.tag} → block ${n.block}${n.removed ? ' (removed: the wedge-gap rule)' : ''}`).join(', ') || 'none'}; faults ${bad.length}${bad.length ? ': ' + bad.join('; ') : ''}`,
      );
      expect(bad).toEqual([]);
    }, T);

  if (longForm())
    it('the 12 seeds build, every cut clear', () => {
      const out: string[] = [];
      const bad: string[] = [];
      for (let seed = 1; seed <= 12; seed++) {
        const lv = buildJourney(seed);
        const rec = STRETCH_OF.get(lv)!;
        out.push(`${seed}: ${rec.cuts.map((c) => `${c.z}${c.movedFrom !== undefined ? '*' : ''}`).join('/')}${rec.natural.length ? ` natural ${rec.natural.map((n) => `#${n.id}→${n.block}${n.removed ? ' removed' : ''}`).join(' ')}` : ''}`);
        for (const c of rec.cuts) if (c.across?.length) bad.push(`seed ${seed} cut ${c.z}: ${c.across.join(', ')}`);
        for (const c of rec.cuts) if (c.movedFrom !== undefined) bad.push(`seed ${seed} cut ${c.movedFrom} moved to ${c.z}`);
        for (const x of rec.split) bad.push(`seed ${seed}: the guard: ${x.kind} ${x.id} across blocks ${x.blocks.join('/')}`);
      }
      console.log(`STRETCH 12 seeds (cut rows; * moved by whole cells): ${out.join('  ')}`);
      expect(bad).toEqual([]);
    }, 12 * T);
});

const EYES: [string, number, number, number][] = [
  ['the Temple walk shrine', 56, 79.7, 847],
  ['the forecourt', 37, 69.7, 731],
  ["the hall's steps", 0, 79.7, 808],
  ['the far deck', 40, 79.7, 820],
  ['archer tower T1', 4, 71.6, 674],
  ['archer tower T2', 52, 71.6, 672],
  ["rampart 1's east end", 51, 75.6, 745.5],
  ["the east ward's north end", 92, 70.6, 795],
];
const FOG_M = 600;
function sampler(fields: readonly TerrainData[]): (x: number, z: number) => number | null {
  const hfs = fields.map((f) => new Heightfield(f));
  const ext = fields.map((f) => ({ x0: f.originX, z0: f.originZ, x1: f.originX + (f.cols - 1) * f.cellSize, z1: f.originZ + (f.rows - 1) * f.cellSize }));
  return (x, z) => {
    for (let k = 0; k < fields.length; k++) if (x >= ext[k].x0 && x <= ext[k].x1 && z >= ext[k].z0 && z <= ext[k].z1) return hfs[k].height(x, z);
    return null;
  };
}

describe("the stretched level's own edges", () => {
  for (const [seed, valley] of [...SEEDS.map((q) => [q, false] as const), ...SEEDS.map((q) => [q, true] as const)])
    it(`seed ${seed}${valley ? ', as played (the new valley on)' : ''}`, () => {
      const lv = asPlayed(valley, () => buildJourney(seed));
      const t = lv.terrain;
      const cs = t.cellSize;
      const N = t.cols * t.rows;
      const hf = new Heightfield(t);
      const far = lv.farTerrain ?? [];
      const [Fn, Fw, Fe] = far;
      const mx0 = t.originX;
      const mx1 = t.originX + (t.cols - 1) * cs;
      const mz0 = t.originZ;
      const mz1 = t.originZ + (t.rows - 1) * cs;
      // (1) the seams
      let seam = 0;
      let sAt = '';
      const gap = (a: number, b: number, at: string) => {
        if (Math.abs(a - b) > seam) [seam, sAt] = [Math.abs(a - b), at];
      };
      const hn = new Heightfield(Fn);
      for (let x = mx0; x <= mx1 + 1e-9; x += 0.25) gap(hf.height(x, mz1), hn.height(x, mz1), `north (${x}, ${mz1})`);
      const hw = new Heightfield(Fw);
      const he = new Heightfield(Fe);
      for (const [F, h, x, nm] of [[Fw, hw, mx0, 'west'], [Fe, he, mx1, 'east']] as const) {
        for (let r = 0; r < F.rows; r++) {
          const z = F.originZ + r * F.cellSize;
          if (z < mz0 - 1e-9 || z > mz1 + 1e-9) continue;
          gap(hf.height(x, z), h.height(x, z), `${nm} post (${x}, ${z})`);
        }
        if (F.originZ < mz0) gap(hf.height(x, mz0), h.height(x, mz0), `${nm} at the south edge`);
      }
      for (let x = Fn.originX; x <= mx0 + 1e-9; x += 0.25) gap(hw.height(x, mz1), hn.height(x, mz1), `north-west corner (${x})`);
      for (let x = mx1; x <= Fn.originX + (Fn.cols - 1) * Fn.cellSize + 1e-9; x += 0.25) gap(he.height(x, mz1), hn.height(x, mz1), `north-east corner (${x})`);
      // (2) the sight sweep from the eight eyes, moved
      const S = sampler([t, ...far]);
      const edgeAt: string[] = [];
      for (const [nm, ex, ey, ez0] of EYES) {
        const ez = jz(ez0, lv);
        for (let az = 0; az < 360; az += 5) {
          const dx = Math.sin((az * Math.PI) / 180);
          const dzz = Math.cos((az * Math.PI) / 180);
          let best = -90;
          let last = -90;
          let dEnd = 0;
          for (let d = 2; d < 2500; d += 2) {
            const y = S(ex + dx * d, ez + dzz * d);
            if (y === null) {
              dEnd = d - 2;
              break;
            }
            const a = (Math.atan2(y - ey, d) * 180) / Math.PI;
            best = Math.max(best, a);
            last = a;
          }
          if (dEnd <= FOG_M && last >= best - 0.05) edgeAt.push(`${nm} ${az}° (${dEnd} m)`);
        }
      }
      // (3) the flood from every path (the valley head's): no standable reached ground within 10 m of the bounds
      const W = new PhysicsWorld(lv);
      const X = (k: number) => t.originX + (k % t.cols) * cs;
      const Z = (k: number) => t.originZ + Math.floor(k / t.cols) * cs;
      const tan = Math.tan((50 * Math.PI) / 180);
      const Y = new Float32Array(N);
      const ok = new Uint8Array(N);
      for (let k = 0; k < N; k++) {
        const w = W.waterAt(X(k), Z(k));
        const wet = w && w.depth > 0.05;
        Y[k] = wet ? w!.surfaceY : t.heights[k];
        ok[k] = wet || hf.slopeDeg(X(k), Z(k)) <= 50 ? 1 : 0;
      }
      const reach = new Uint8Array(N);
      const q: number[] = [];
      for (const p of lv.paths ?? [])
        for (let i = 1; i < p.points.length; i++) {
          const a = p.points[i - 1];
          const b = p.points[i];
          const L = Math.hypot(b.x - a.x, b.z - a.z);
          for (let s2 = 0; s2 <= L; s2 += 1) {
            const u = L ? s2 / L : 0;
            const k = Math.round((a.z + (b.z - a.z) * u - t.originZ) / cs) * t.cols + Math.round((a.x + (b.x - a.x) * u - t.originX) / cs);
            if (k >= 0 && k < N && !reach[k] && Math.abs(Y[k] - (a.y + (b.y - a.y) * u)) <= 1) {
              reach[k] = 1;
              q.push(k);
            }
          }
        }
      for (let i = 0; i < q.length; i++) {
        const a = q[i];
        if (!ok[a]) continue;
        const c = a % t.cols;
        const r = Math.floor(a / t.cols);
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= t.cols || nr >= t.rows) continue;
          const b = nr * t.cols + nc;
          if (reach[b]) continue;
          const d = Math.hypot(dc, dr) * cs;
          if (Y[b] > Y[a] && (!ok[b] || (Y[b] - Y[a]) / d > tan)) continue;
          reach[b] = 1;
          q.push(b);
        }
      }
      const B = lv.bounds;
      const near: string[] = [];
      let strips = 0;
      const rec = STRETCH_OF.get(lv)!;
      const inStrip = (z: number) => rec.cuts.some((c) => z > c.z + dzOf(rec.cuts, c.z) && z < c.z + dzOf(rec.cuts, c.z) + c.dz);
      for (let k = 0; k < N; k++) {
        if (!reach[k] || !ok[k]) continue;
        if (inStrip(Z(k))) strips++;
        if (Z(k) >= -430 && (Z(k) >= B.max.z - 10 || X(k) <= B.min.x + 10 || X(k) >= B.max.x - 10)) near.push(`(${X(k)}, ${Y[k].toFixed(1)}, ${Z(k)})`);
      }
      console.log(`STRETCHED seed ${seed}: seams worst ${seam.toExponential(2)} m at ${sAt}; the edge on the skyline at ${edgeAt.length} bearings${edgeAt.length ? ': ' + edgeAt.slice(0, 8).join(', ') : ''}; reached standable within 10 m of the bounds ${near.length}${near.length ? ': ' + near.slice(0, 6).join(' ') : ''}; reached cells in the strips ${strips}`);
      expect(seam, `a seam gap at ${sAt}`).toBeLessThan(1e-3);
      expect(edgeAt, 'the edge on the skyline').toEqual([]);
      expect(near, 'reached ground near the bounds').toEqual([]);
    }, T);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// THE STRETCH's ONE RULE (the lead's ruling on Sol's review of #481): the stretched level is main's level with every record
// either IDENTICAL (its block's dz is zero: everything south of the first cut) or RIGIDLY TRANSLATED by its block's dz — an
// enemy by ITS POST's block, every point it carries with it — except the NAMED exceptions: what a post-stretch job re-placed
// or added (its record, `replaced`), a natural piece across a cut (moved whole by its centre's block), a zone or a line that
// spans a cut (stretched with it), the three re-planned areas' own lists. Nothing is deleted; nothing else changes value.
import { arenasOf } from './ascent/arenaKit';
import { crestPines } from '../render/world/crest';
import { parsePrebuilt, prebuiltJson, shippedStretch } from '../game/prebuiltLevel';

const SEEDS12 = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const SEEDS3 = longForm() ? [1, 2, 3] : [1];
/** every field of `Level`, classified: a key not listed here FAILS the invariant (a field added later is never forgotten) */
const LEVEL_FIELDS: Record<string, 'same' | 'records' | 'spawns' | 'lines' | 'rivers' | 'bounds' | 'ground' | 'far' | 'post'> = {
  name: 'same', preview: 'same', backdrop: 'same', retiredShrines: 'same', // (the last: numbers only, no place)
  solids: 'records', zones: 'records', decor: 'records', checkpoints: 'records', forts: 'records', falls: 'records', sections: 'records', routes: 'records', pickups: 'records', finds: 'records', hunts: 'records', growths: 'records', barredGates: 'records',
  // (the heart battles: their ground's boxes and the well move with their block, as whole records. The den's job runs without the stretch too, so main's
  // level has it as well, and it is no 'post')
  battles: 'records',
  // (wall-run guide polylines for curving fences, #741: stay with their fence solids in each block)
  runLines: 'records',
  spawns: 'spawns', paths: 'lines', rivers: 'rivers', bounds: 'bounds',
  // (the grid's rows and the far fields: the rows above, and the terrain coder's far-field rows)
  terrain: 'ground', farTerrain: 'far',
  // (the palace's own, authored in stretched coordinates by its post-stretch job: main's level has none to compare)
  drawn: 'post',
};
const isDirKey = (k: string) => /dir|normal|facing|forward|heading/i.test(k);
/** a deep copy with every point's z and every box's z moved by `d` (directions never move) */
function shift<T>(o: T, d: number, key = ''): T {
  if (!o || typeof o !== 'object' || isDirKey(key)) return o;
  if (Array.isArray(o)) return o.map((e) => shift(e, d, key)) as T;
  const r: Record<string, unknown> = {};
  const p = o as Record<string, unknown>;
  const point = typeof p.x === 'number' && typeof p.z === 'number';
  for (const [k, v] of Object.entries(p)) r[k] = k === 'z' && point ? (v as number) + d : shift(v, k === 'min' || k === 'max' ? d : d, k);
  return r as T;
}
/** an enemy moved by the stretch's rule: its own points by ITS POST's dz, its ambush's trigger by the trigger's own */
function shiftEnemy(e: Level['spawns']['enemies'][number], D: (z: number) => number): Level['spawns']['enemies'][number] {
  const r = shift(e, D(e.pos.z));
  return e.ambush?.at ? { ...r, ambush: { ...r.ambush!, at: shift(e.ambush.at, D(e.ambush.at.z)) } } : r;
}
/** the blocks (old z) a record's own points and boxes lie in */
function blocksOfRec(o: unknown, cuts: { z: number }[]): Set<number> {
  const out = new Set<number>();
  const blk = (z: number) => cuts.filter((c) => z > c.z + 1e-9).length;
  const go = (v: unknown, key = ''): void => {
    if (!v || typeof v !== 'object' || isDirKey(key)) return;
    if (Array.isArray(v)) return v.forEach((e) => go(e, key));
    const q = v as Record<string, unknown>;
    if (q.min && q.max && typeof (q.min as { z?: unknown }).z === 'number') {
      out.add(blk((q.min as { z: number }).z + 1e-6));
      out.add(blk((q.max as { z: number }).z - 1e-6));
    } else if (typeof q.x === 'number' && typeof q.z === 'number') out.add(blk(q.z as number));
    for (const [k, e] of Object.entries(q)) if (k !== 'min' && k !== 'max') go(e, k);
  };
  go(o);
  return out;
}
const canon = (o: unknown): string => JSON.stringify(o, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));

describe("the stretch's one rule: every field of the level classified; every record identical or rigidly translated by its block, exceptions named", () => {
  // (the heart battles are on no other level compared here: their one rule by itself, not the whole level again)
  it(`seed 1${DEN_TOO}: both battles, their ground and wells, are kept as they are, south of the first cut`, () => {
    const { a, b } = withDen(true, () => both(1));
    expect(a.battles?.map((q) => q.groupId).sort((p, q) => p - q)).toEqual([DEN_FIGHT.group, CAMPFIRE_FIGHT.group]);
    expect([...blocksOfRec(a.battles, STRETCH_OF.get(b)!.cuts)], 'south of the first cut').toEqual([0]);
    expect(canon(b.battles)).toBe(canon(a.battles));
  }, T);

  for (const seed of SEEDS12)
    it(`seed ${seed}`, () => {
      const { a, b } = withDen(false, () => both(seed));
      const rec = STRETCH_OF.get(b)!;
      const cuts = rec.cuts;
      const D = (z: number) => dzOf(cuts, z);
      const re = new Set((rec.replaced ?? []).map((q) => `${q.kind}:${q.id}`));
      const natural = new Set(rec.natural.map((n) => n.id));
      const bad: string[] = [];
      const note = (s: string) => bad.length < 40 && bad.push(s);
      const named: string[] = [];
      // (every field classified)
      for (const k of Object.keys(b)) if (!(k in LEVEL_FIELDS)) note(`Level.${k}: not classified by the stretch's rule`);
      for (const k of Object.keys(a)) if (!(k in b)) note(`Level.${k}: lost by the stretch`);
      for (const [k, cls] of Object.entries(LEVEL_FIELDS)) {
        const A = (a as unknown as Record<string, unknown>)[k];
        const B = (b as unknown as Record<string, unknown>)[k];
        if (A === undefined && B === undefined) continue;
        if (cls === 'post') {
          if (A !== undefined) note(`Level.${k}: on the unstretched level too, so it needs a rule of its own`);
        } else if (cls === 'same') {
          if (canon(A) !== canon(B)) note(`Level.${k} changed`);
        } else if (cls === 'bounds') {
          const t = cuts.reduce((s, c) => s + c.dz, 0);
          if (canon(B) !== canon({ min: (A as Level['bounds']).min, max: { ...(A as Level['bounds']).max, z: (A as Level['bounds']).max.z + t } })) note('Level.bounds: not its old box grown by the stretch');
        } else if (cls === 'records') {
          const kind = k === 'solids' ? 'solid' : k === 'zones' ? 'zone' : k === 'decor' ? 'decor' : k === 'checkpoints' ? 'checkpoint' : k;
          const As = (A ?? []) as { id?: number }[];
          const Bs = (B ?? []) as { id?: number }[];
          const byId = new Map(Bs.map((r, i) => [r.id ?? `#${i}`, r]));
          // (records a post-stretch job ADDS: on this branch none — `replaced` lists only moves and removals)
          const addedIds = new Set((rec.replaced ?? []).filter((q) => q.kind === kind && (q as { added?: boolean }).added).map((q) => q.id));
          for (let i = 0; i < As.length; i++) {
            const r = As[i];
            const id = r.id ?? `#${i}`;
            if (re.has(`${kind}:${id}`)) continue; // (a post-stretch job's own: named in `replaced`)
            const q = byId.get(id);
            if (!q) {
              note(`${k} ${id}: DELETED`);
              continue;
            }
            const blocks = blocksOfRec(r, cuts);
            let want: unknown;
            if (blocks.size <= 1) want = shift(r, blocks.size ? D(Math.min(...[...blocks].map((n) => (n ? cuts[n - 1].z + 1 : cuts[0].z - 1)))) : 0);
            else if (kind === 'solid' && natural.has(id as number)) {
              const s = r as unknown as Level['solids'][number];
              want = shift(r, D((s.box.min.z + s.box.max.z) / 2));
              named.push(`solid ${id} (natural, across a cut: by its centre's block)`);
            } else {
              named.push(`${k} ${id} (spans a cut: stretched with it)`);
              continue;
            }
            if (canon(want) !== canon(q)) note(`${k} ${id}: not its old self moved by its block`);
          }
          const oldKeys = new Set(As.map((x, i) => x.id ?? `#${i}`));
          Bs.forEach((r, i) => {
            const id = r.id ?? `#${i}`;
            // (barred gates: the sakura maze's stands before the stretch and moves like any record; the palace's are authored after it, in stretched coordinates, so they are new, and only beyond the first cut)
            if (k === 'barredGates' && !oldKeys.has(id) && (r as unknown as NonNullable<Level['barredGates']>[number]).bar.every((b) => b.min.z > cuts[0].z)) return;
            if (!oldKeys.has(id) && !addedIds.has(r.id as number) && !re.has(`${kind}:${id}`)) note(`${k} ${id}: new, and no job names it`);
          });
        } else if (cls === 'spawns') {
          const SA = A as Level['spawns'];
          const SB = B as Level['spawns'];
          if (canon(shift(SA.player, D(SA.player.z))) !== canon(SB.player) || SA.playerYaw !== SB.playerYaw) note('the player spawn moved');
          const byId = new Map(SB.enemies.map((e) => [e.id, e]));
          // (a group whose trigger and members lie in different blocks: a NAMED split — its job stands its members by the
          // trigger again, `stretch.triggers.test.ts`)
          const across = new Set(SA.enemies.filter((e) => e.ambush?.at && D(e.ambush.at.z) !== D(e.pos.z)).map((e) => e.groupId));
          for (const g of across) named.push(`group ${g} split from its trigger`);
          for (const e of SA.enemies) {
            if (re.has(`enemy:${e.id}`)) continue;
            const q = byId.get(e.id);
            if (!q) {
              note(`enemy ${e.id}: DELETED`);
              continue;
            }
            // (AN ENEMY MOVES AS ONE BODY: every point of its own by its post's dz; its trigger with the road)
            if (canon(shiftEnemy(e, D)) !== canon(q)) note(`enemy ${e.id}: not moved as one body by its post's block`);
          }
        } else if (cls === 'lines' || cls === 'rivers') {
          // (a line split at each cut: its old vertices each moved by its own block, new ones only on a cut or its strip's end)
          const onCut = (z: number) => cuts.some((c) => Math.abs(z - (c.z + D(c.z - 1e-6))) < 1e-6 || Math.abs(z - (c.z + D(c.z - 1e-6) + c.dz)) < 1e-6);
          const As = A as { id?: string; points: { x: number; y: number; z?: number }[] }[];
          const Bs = B as typeof As;
          for (let i = 0; i < As.length; i++) {
            // (a path by its id — the n-th of that id: some legs share one, `brook-bridge` — a river, which has none, by its place)
            const nth = As.slice(0, i).filter((l) => l.id === As[i].id).length;
            const q = As[i].id === undefined ? Bs[i] : Bs.filter((l) => l.id === As[i].id)[nth];
            if (cls === 'lines' && re.has(`path:${As[i].id}`)) continue; // (re-drawn by a later job, on record)
            if (!q) {
              note(`${k} ${As[i].id ?? i}: DELETED`);
              continue;
            }
            const zOf = (p: { y: number; z?: number }) => (cls === 'rivers' ? p.y : (p.z as number));
            const old = As[i].points.map((p) => (cls === 'rivers' ? { ...p, y: p.y + D(p.y) } : { ...p, z: (p.z as number) + D(p.z as number) }));
            const kept = q.points.filter((p) => !onCut(zOf(p)) || old.some((o) => Math.abs(zOf(o) - zOf(p)) < 1e-6 && Math.abs(o.x - p.x) < 1e-6));
            if (canon(kept) !== canon(old)) note(`${k} ${As[i].id ?? i}: an old vertex not moved by its block`);
          }
        }
      }
      console.log(`STRETCH RULE seed ${seed}: ${bad.length ? bad.length + ' faults' : 'every record identical or moved by its block'}; named exceptions ${named.length}${named.length ? ': ' + named.slice(0, 12).join('; ') : ''}`);
      expect(bad).toEqual([]);
    }, T);
});

describe('an enemy moves as one body: every point of its own minus its post equals main’s, its trigger moves with its road (12 seeds in the long form)', () => {
  for (const seed of SEEDS12)
    it(`seed ${seed}`, () => {
      const { a, b } = both(seed);
      const rec = STRETCH_OF.get(b)!;
      const re = new Set((rec.replaced ?? []).filter((q) => q.kind === 'enemy').map((q) => q.id));
      const rel = (e: Level['spawns']['enemies'][number]) => canon(shift({ ...e, pos: undefined, ambush: e.ambush && { ...e.ambush, at: undefined } }, -e.pos.z));
      const bad: string[] = [];
      const byId = new Map(b.spawns.enemies.map((e) => [e.id, e]));
      for (const e of a.spawns.enemies) {
        if (re.has(e.id)) continue;
        const q = byId.get(e.id);
        if (q && rel(e) !== rel(q)) bad.push(`#${e.id} ${e.class ?? e.kind}`);
        const at = e.ambush?.at;
        if (q && at && canon(q.ambush?.at) !== canon(shift(at, dzOf(rec.cuts, at.z)))) bad.push(`#${e.id}: its trigger left its road`);
      }
      expect(bad, 'enemies whose points moved apart from their post').toEqual([]);
    }, T);
});

describe("Sol's review of #481: the seven assertions (rows by owner: the far field — World Terrain; A4's entry — the world coder; the crest — the captain and World Art; the rest — the journey coder)", () => {
  it('review 1/7 (World Terrain): seed 1, the west far field south of the cut identical', () => {
    const { a, b } = both(1);
    expect(new Heightfield(b.farTerrain![1]).height(-194, 631)).toBe(new Heightfield(a.farTerrain![1]).height(-194, 631));
  }, T);
  it('review 2/7 (World Terrain): seed 1, the west far field north of the cut rigid', () => {
    const { a, b } = both(1);
    expect(new Heightfield(b.farTerrain![1]).height(-194, 690)).toBe(new Heightfield(a.farTerrain![1]).height(-194, 646));
  }, T);
  it('review 3/7: seed 1, the watchtower archer #2209 watches [719, 738]', () => {
    const { b } = both(1);
    expect(b.spawns.enemies.find((e) => e.id === 2209)!.watch?.map((p) => p.z)).toEqual([719, 738]);
  }, T);
  it("review 4/7 (the world coder): seed 1, A4's entry at [0, 935]", () => {
    const { b } = both(1);
    expect(arenasOf(b).find((p) => p.stop === 'A4')!.entry).toEqual([0, 935]);
  }, T);
  it('review 5/7 (the captain, World Art): seed 1, the prebuilt level draws every crest pine', () => {
    const { b } = both(1);
    expect(crestPines(parsePrebuilt(prebuiltJson(b)))).toHaveLength(crestPines(b).length);
  }, T);
  for (const id of [1478, 1479])
    it(`review ${id === 1478 ? 6 : 7}/7: seed 10, the south-side rock #${id} kept`, () => {
      const { a, b } = both(10);
      expect(b.solids.find((s) => s.id === id)).toEqual(a.solids.find((s) => s.id === id));
    }, T);
});

describe('prebuilt parity: parsePrebuilt(prebuiltJson(level)) is the fresh level in every classified field', () => {
  for (const [seed, valley, den] of [...SEEDS3.map((q) => [q, false, false] as const), ...SEEDS3.map((q) => [q, true, false] as const), [1, true, true] as const])
    it(`seed ${seed}${valley ? ', as played (the new valley on)' : ''}${den ? DEN_TOO : ''}`, () => {
      const { b } = withDen(den, () => asPlayed(valley, () => both(seed)));
      if (den) expect(b.battles, 'the battles are there to be kept').toHaveLength(2);
      const p = parsePrebuilt(prebuiltJson(b)) as unknown as Record<string, unknown>;
      const f = b as unknown as Record<string, unknown>;
      const lost = Object.keys(LEVEL_FIELDS).filter((k) => f[k] !== undefined && canon(p[k]) !== canon(f[k]));
      console.log(`PREBUILT seed ${seed}: fields that do not survive: ${lost.length ? lost.join(', ') : 'none'}`);
      expect(lost).toEqual([]);
    }, T);
  // (the stretch's own record travels with the prebuilt file — the captain's `rn/core-stretch-prebuilt`: the parser restores
  // `STRETCH_OF` for the parsed level, the crest's only side-channel read; all but `replaced`, the build's own log)
  for (const [seed, valley] of [...SEEDS3.map((q) => [q, false] as const), ...SEEDS3.map((q) => [q, true] as const)])
    it(`seed ${seed}${valley ? ', as played (the new valley on)' : ''}: STRETCH_OF's record survives (the captain's prebuilt file)`, () => {
      const { b } = asPlayed(valley, () => both(seed));
      expect(canon(STRETCH_OF.get(parsePrebuilt(prebuiltJson(b))))).toBe(canon(shippedStretch(STRETCH_OF.get(b)!)));
    }, T);
});
