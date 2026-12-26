// THE JOURNEY's rules for a leg's structures (`journeyProblems`), the lead's approved list (PLAN-leg2.md + rulings of
// 2026-12-19): budgets; complete buildings; clear of the road and the water; bridges and stones; containment (roof ridges
// are launch points); shrines (quiet, by the road, A2's against the Empress); enemies (classes, spacing, fight grounds,
// sight lines, the fair ambush, the archer reachable by the roof line, no spawn on a trunk); faces; no perch over an
// archer post or a boss court. Each rule returns readable lines; an empty list is a clean leg.
import type { Level, Solid } from '../../core/contract';
import { inPalaceMoatCut } from '../palaceGround';
import { box3, boxesOverlap, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { KIT_PHASE, legBudgetProblems, LEG_BUDGET } from '../relief';
import { dzOf, STRETCH_OF } from '../stretch';
import { chainArc, chainAt, chainOf, shrineSpotProblem, type ChainPt } from '../shrines';
import { HOUSE } from './kit';
import type { JourneyCtx, LegStructures } from './types';

/** The journey's numbers (the lead's and the terrain coder's rules). */
export const JOURNEY_RULES = {
  /** what a leg's structures may add (the leg's relief already spends the rest of LEG_BUDGET) */
  add: { solids: 377, zones: 120, decor: 1000 },
  /** a building's ground: spread under its body (m) */
  footSpread: 0.6,
  /** eaves' corners over the ground (World Art) */
  eaveClear: 2.2,
  /** clear of the road's edge (m) and of water (m) */
  roadClear: 1,
  waterClear: 1,
  /** containment (the terrain coder): > 30 m from a line, or the line's top ≥ 8.2 m over the standable top */
  lineFar: 30,
  lineDrop: 8.2,
  /** bridges: dry bearing + clear at each end, the bank a step from the deck */
  bearing: 0.75,
  bearingClear: 0.5,
  bankStep: 0.4,
  /** stepping stones: edge to edge, the end stones to dry ground */
  stoneGap: 1.2,
  stoneDry: 1.5,
  /** shrines: from the road's edge (the lead's 2.5 m); A2's ≥ 25 m from the court's entrance */
  shrineRoad: 2.5,
  courtShrine: 25,
  /** enemies */
  groupGap: 25,
  fightHalf: 6,
  fightSlope: 10,
  spawnSlope: 30,
  sightMin: 20,
  sightMax: 40,
  ambushClear: 6,
  ambushWater: 6,
  /** a roof line: the first eave from the ground (MOTOR_REACH.jump.ledgeGrab.jump 4.35), eave to eave, rise */
  roofGrab: 4.35,
  roofLeap: 4,
  roofRise: 1,
  /** no perch of ours (standable, > ground + 0.6) within this of a court's box, nor higher than an archer's feet − 1 m
   *  within this of an archer post (bar the roof line that leads to it) */
  courtPerch: 30,
  archerPerch: 15,
  /** WALL_RUN_DESIGN.face (src/mechanics/shared/wallReach.ts on rn/mechanics-lead b26a8f9; inlined until it is on main) */
  face: { minWidth: 1.2, minTopAboveApproach: 3.7, leadIn: 2, runOut: 2 },
  /** the classes a leg may field (heavy only where the leg says) */
  classes: ['blade', 'archer', 'heavy'],
} as const;

const R = JOURNEY_RULES;
const cx = (b: Box3) => (b.min.x + b.max.x) / 2;
const cz = (b: Box3) => (b.min.z + b.max.z) / 2;
const f1 = (v: number) => v.toFixed(1);
const f2 = (v: number) => v.toFixed(2);
const box3c = (x0: number, z0: number, x1: number, z1: number) => box3(x0, 0, z0, x1, 0, z1);
/** XZ distance from a point to a box's footprint (0 inside). */
const boxD = (b: Box3, x: number, z: number) => Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z));
const boxBoxD = (a: Box3, b: Box3) => Math.hypot(Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x), Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z));

export interface JourneyOptions {
  /** squads allowed to field a heavy (default: leg 2's J3; none on leg 3) */
  heavies?: string[];
  /** the classes the leg may field (default: leg 2 blade / archer / heavy; leg 3 blade / archer / phantom) */
  classes?: string[];
  /** SPAWNS HELD BACK (the skeleton head: nothing spawned beyond a closed court — the lead): a squad with NONE of its
   *  members on the level is held, its checks skipped; one with some but not all is still a problem */
  held?: boolean;
}

/** WALL_RUN_DESIGN.required.slotGorge (src/mechanics/shared/wallReach.ts on rn/mechanics-lead c423adb; inlined until main). */
export const SLOT_GORGE = { width: { min: 2.6, max: 4.0 }, pit: { min: 32, max: 43 }, farDeckRise: { min: 0, max: 1 }, deckDepth: 4, topAbove: 8, leadIn: 2, besideClear: 4, pitDepth: 4, terraceY: 54.5, liftCap: 6.65 } as const;

/** Every rule on the composed level `level` (relief + the leg's structures applied by `applyLeg`). */
export function journeyProblems(level: Level, s: LegStructures, ctx: JourneyCtx, opts: JourneyOptions = {}): string[] {
  const out: string[] = [];
  const hf = new Heightfield(level.terrain);
  const phys = new PhysicsWorld(level);
  // (THE STRETCH: the level and most of its records moved north at the cuts; three record shapes the transform does not
  // recognise stay in OLD coordinates — the gorge's deck and pit extents, the lake's outline tuples, the far side's pads —
  // so they are read here through the level's own cuts, an extent that starts ON a cut being north of it, as for a box)
  const SR = STRETCH_OF.get(level);
  const zLo = (z: number) => (SR ? z + dzOf(SR.cuts, z + 1e-6) : z);
  const zHi = (z: number) => (SR ? z + dzOf(SR.cuts, z - 1e-6) : z);
  // (THE HIGHER GROUND: the plan's heights in those same records are the old ones; the points and boxes were raised with the level)
  const upAt = (z: number) => (SR?.lift && z > SR.lift.z - 1e-6 ? SR.lift.dy : 0);
  const span = <T extends { z0: number; z1: number; y?: number; floor?: number }>(o: T): T => {
    const d = upAt(zLo(o.z0));
    return { ...o, z0: zLo(o.z0), z1: zHi(o.z1), ...(o.y !== undefined ? { y: o.y + d } : {}), ...(o.floor !== undefined ? { floor: o.floor + d } : {}) };
  };
  const C0 = s.checks;
  const C: typeof C0 = !SR
    ? C0
    : {
        ...C0,
        ...(C0.gorge ? { gorge: { ...C0.gorge, entry: span(C0.gorge.entry), far: span(C0.gorge.far), pit: span(C0.gorge.pit) } } : {}),
        ...(C0.lake ? { lake: { ...C0.lake, groundY: C0.lake.groundY + upAt(C0.lake.island.z), iceY: C0.lake.iceY + upAt(C0.lake.island.z), outline: C0.lake.outline.map(([x, z]) => [x, z + dzOf(SR.cuts, z)] as [number, number]) } } : {}),
        ...(C0.farSide ? { farSide: C0.farSide.map((f) => ({ ...f, pad: span(f.pad), floor: f.floor + upAt(zLo(f.pad.z0)) })) } : {}),
      };
  const ch = chainOf(C.road);
  if (!s.applied) return ['the leg was not applied (applyLeg) to this level'];
  const [from, to] = s.applied.solids;
  // (and a building a later step added to this leg — the stables' shed — by its own group)
  const later = new Set(C.buildings.map((b) => b.group));
  const ours = level.solids.filter((q) => (q.id >= from && q.id < to) || (q.id >= to && q.leg === s.leg && q.group !== undefined && later.has(q.group)));
  const wet = (x: number, z: number) => !!phys.waterAt(x, z);
  /** distance (m) to the nearest water within `r` (Infinity beyond), on a 0.5 m ring lattice */
  const waterWithin = (x: number, z: number, r: number) => {
    if (wet(x, z)) return 0;
    for (let d = 0.5; d <= r + 1e-9; d += 0.5) for (let a = 0; a < 16; a++) if (wet(x + Math.cos((a * Math.PI) / 8) * d, z + Math.sin((a * Math.PI) / 8) * d)) return d;
    return Infinity;
  };
  const rangeUnder = (b: Box3) => {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i <= 4; i++)
      for (let j = 0; j <= 4; j++) {
        const h = hf.height(b.min.x + ((b.max.x - b.min.x) * i) / 4, b.min.z + ((b.max.z - b.min.z) * j) / 4);
        min = Math.min(min, h);
        max = Math.max(max, h);
      }
    return { min, max };
  };

  // 1. BUDGETS
  for (const p of legBudgetProblems(level)) out.push(`budget: ${p}`);
  if (s.solids.length > R.add.solids) out.push(`budget: the leg's structures add ${s.solids.length} solids (≤ ${R.add.solids})`);
  if (s.zones.length > R.add.zones) out.push(`budget: ${s.zones.length} zones added (≤ ${R.add.zones})`);
  if (s.decor.length > R.add.decor) out.push(`budget: ${s.decor.length} decor added (≤ ${R.add.decor})`);
  void LEG_BUDGET;

  // 2. COMPLETE BUILDINGS (World Art's recipe)
  for (const b of C.buildings) {
    const parts = ours.filter((q) => q.group === b.group);
    const body = parts.find((q) => q.tag !== 'village-roof' && q.tag !== 'porch' && q.tag !== 'waterwheel');
    if (!body) {
      out.push(`building ${b.name}: its body is missing`);
      continue;
    }
    const courses = parts.filter((q) => q.tag === 'village-roof').sort((p, q) => p.box.min.y - q.box.min.y);
    if (courses.length !== HOUSE.courses) out.push(`building ${b.name}: ${courses.length} roof courses (${HOUSE.courses})`);
    const marker = level.decor.some((d) => d.tag === 'village-front' && Math.abs(d.pos.x - cx(body.box)) < 0.05 && Math.abs(d.pos.z - cz(body.box)) < 0.05);
    if (!parts.some((q) => q.tag === 'porch') && !marker) out.push(`building ${b.name}: no porch and no front marker`);
    const g = rangeUnder(body.box);
    if (body.box.min.y > g.min - 0.1) out.push(`building ${b.name}: not buried (base ${f2(body.box.min.y)} over the lowest ground ${f2(g.min)} − 0.1)`);
    if (g.max - g.min > R.footSpread) out.push(`building ${b.name}: its ground spreads ${f2(g.max - g.min)} m (≤ ${R.footSpread})`);
    if (courses[0]) {
      const e = courses[0].box;
      for (const [x, z] of [[e.min.x, e.min.z], [e.max.x, e.min.z], [e.min.x, e.max.z], [e.max.x, e.max.z]]) {
        const clear = e.min.y - hf.height(x, z);
        if (clear < R.eaveClear) out.push(`building ${b.name}: an eave corner ${f2(clear)} m over the ground (≥ ${R.eaveClear})`);
      }
    }
  }

  // 3. CLEAR OF THE ROAD, THE WATER AND THE TREES
  const half = C.roadWidth / 2;
  for (const b of C.buildings) {
    const parts = ours.filter((q) => q.group === b.group && q.tag !== 'village-roof' && q.tag !== 'porch');
    for (const q of parts) {
      if (q.tag === 'waterwheel') continue;
      for (let i = 1; i < ch.length; i++) {
        const d = segBoxD(ch[i - 1], ch[i], q.box);
        if (d < half + R.roadClear) {
          out.push(`building ${b.name}: ${f2(d)} m from the road's centre line (≥ ${half + R.roadClear})`);
          break;
        }
      }
      const corners = [[q.box.min.x, q.box.min.z], [q.box.max.x, q.box.min.z], [q.box.min.x, q.box.max.z], [q.box.max.x, q.box.max.z], [cx(q.box), q.box.min.z], [cx(q.box), q.box.max.z], [q.box.min.x, cz(q.box)], [q.box.max.x, cz(q.box)]];
      const wd = Math.min(...corners.map(([x, z]) => waterWithin(x, z, R.waterClear)));
      if (wd < R.waterClear) out.push(`building ${b.name}: ${f2(wd)} m from water (≥ ${R.waterClear})`);
    }
  }
  const trunks = level.solids.filter((q) => q.tag === 'trunk');
  for (const q of ours) {
    if (q.tag === 'torii-post') continue;
    // (a tree of OUR OWN — the lake's declared sakura — is a trunk, not a structure against one: its column is itself)
    for (const t of trunks) if (t !== q && q.tag !== 'trunk' && boxBoxD(q.box, t.box) < 1 && q.box.max.y > t.box.min.y) {
      out.push(`${q.tag ?? q.material} ${q.id}: ${f2(boxBoxD(q.box, t.box))} m from a tree trunk (≥ 1: nothing is built on or against a tree)`);
      break;
    }
  }

  // 4. BRIDGES AND STONES
  for (const br of C.bridges) {
    const b = br.box;
    const top = b.max.y;
    // (an ORIENTED deck — the stream deck along its road: u along its yaw from its centre, v across it)
    const O = br.oriented;
    const along = O ? ([-O.length / 2, O.length / 2] as const) : br.axis === 'z' ? ([b.min.z, b.max.z] as const) : ([b.min.x, b.max.x] as const);
    const at = (u: number, v: number) => (O ? [O.cx + Math.sin(O.yaw) * u + Math.cos(O.yaw) * v, O.cz + Math.cos(O.yaw) * u - Math.sin(O.yaw) * v] : br.axis === 'z' ? [v, u] : [u, v]) as [number, number];
    const across = O ? [-O.width / 2 + 0.2, 0, O.width / 2 - 0.2] : br.axis === 'z' ? [b.min.x + 0.2, cx(b), b.max.x - 0.2] : [b.min.z + 0.2, cz(b), b.max.z - 0.2];
    let anyWet = false;
    for (let u = along[0]; u <= along[1] + 1e-9; u += 0.25) for (const v of across) if (wet(...at(u, v))) anyWet = true;
    if (!anyWet) out.push(`bridge ${br.name}: no water under it`);
    for (const [end, dir] of [[along[0], 1], [along[1], -1]] as const) {
      for (let k = 0; k * 0.25 <= R.bearing + R.bearingClear + 1e-9; k++) {
        const u = end + dir * k * 0.25;
        for (const v of across) if (wet(...at(u, v))) {
          out.push(`bridge ${br.name}: water ${f2(k * 0.25)} m in from its ${dir > 0 ? 'near' : 'far'} end (≥ ${R.bearing + R.bearingClear} of dry bearing)`);
          break;
        }
      }
      const g = hf.height(...at(end + dir * 0.1, O ? 0 : br.axis === 'z' ? cx(b) : cz(b)));
      const topEnd = O?.tops ? O.tops[dir > 0 ? 0 : 1] : top;
      if (Math.abs(topEnd - g) > R.bankStep) out.push(`bridge ${br.name}: its ${dir > 0 ? 'near' : 'far'} end ${f2(topEnd - g)} m over the bank (a step ≤ ${R.bankStep})`);
    }
  }
  for (const line of C.stones) {
    const b = line.boxes;
    for (let i = 1; i < b.length; i++) {
      const gap = Math.hypot(cx(b[i]) - cx(b[i - 1]), cz(b[i]) - cz(b[i - 1])) - (b[i].max.x - b[i].min.x) / 2 - (b[i - 1].max.x - b[i - 1].min.x) / 2;
      if (gap > R.stoneGap) out.push(`${line.name}: ${f2(gap)} m between stones ${i - 1} and ${i} (≤ ${R.stoneGap})`);
    }
    for (const e of [b[0], b[b.length - 1]]) {
      if (!e) continue;
      let dry = Infinity;
      for (let d = 0; d <= R.stoneDry + 1e-9 && dry === Infinity; d += 0.25) for (let a = 0; a < 16; a++) if (!wet(cx(e) + Math.cos((a * Math.PI) / 8) * d, cz(e) + Math.sin((a * Math.PI) / 8) * d)) dry = d;
      if (dry > R.stoneDry) out.push(`${line.name}: an end stone ${dry === Infinity ? '> ' + R.stoneDry : f2(dry)} m from dry ground (≤ ${R.stoneDry})`);
    }
    if (!b.length) out.push(`${line.name}: no stones`);
  }

  // 5. CONTAINMENT: every standable top of ours > 30 m from a line, or the nearest seal's top ≥ 8.2 m over it
  const gi = ctx.info.grid;
  const containAt = (x: number, z: number) => {
    const c = Math.max(0, Math.min(gi.cols - 1, Math.round((x - gi.originX) / gi.cellSize)));
    const r = Math.max(0, Math.min(gi.rows - 1, Math.round((z - gi.originZ) / gi.cellSize)));
    return ctx.info.containD[r * gi.cols + c];
  };
  for (const q of ours) {
    const d = Math.min(...[[q.box.min.x, q.box.min.z], [q.box.max.x, q.box.min.z], [q.box.min.x, q.box.max.z], [q.box.max.x, q.box.max.z], [cx(q.box), cz(q.box)]].map(([x, z]) => containAt(x, z)));
    if (d > (C.phase ? KIT_PHASE.lipMax : R.lineFar)) continue;
    // (the far-side allowance, pending: a torii post outside the arena's pad + 2 m, its top ≥ the floor + 7.45)
    if (q.tag === 'torii-post' && (C.farSide ?? []).some((f) => boxBoxD(q.box, { min: { x: f.pad.x0, y: 0, z: f.pad.z0 }, max: { x: f.pad.x1, y: 0, z: f.pad.z1 } }) >= 2 && q.box.max.y >= f.floor + f.above)) continue;
    const seal = ctx.seals.reduce<Box3 | null>((m, b) => (!m || boxD(b, cx(q.box), cz(q.box)) < boxD(m, cx(q.box), cz(q.box)) ? b : m), null);
    const lineTop = seal ? seal.max.y : -Infinity;
    if (lineTop - q.box.max.y < R.lineDrop) out.push(`containment: ${q.tag ?? q.material} ${q.id} (top ${f2(q.box.max.y)}) ${f1(d)} m from a line whose top is ${f2(lineTop)} (≥ ${R.lineDrop} under it, or > ${C.phase ? KIT_PHASE.lipMax : R.lineFar} m away)`);
  }

  // 6. SHRINES
  const shrines = level.checkpoints.filter((c) => c.shrine && c.leg === s.leg);
  for (const sh of C.shrines) {
    const cp = shrines.find((c) => c.name === sh.name);
    if (!cp) {
      out.push(`shrine ${sh.name}: no checkpoint`);
      continue;
    }
    const p = shrineSpotProblem(level, phys, ch, cp.pos.x, cp.pos.y, cp.pos.z);
    // (a shrine with activate zones stands off the main line by design: its zones hold the line instead)
    if (p && !(sh.zones?.length && /off the main line/.test(p))) out.push(`shrine ${sh.name}: ${p}`);
    const d = chainArc(ch, cp.pos.x, cp.pos.z).d - half;
    if (sh.zones?.length) {
      // (a shrine off the road: its activateZones each hold a point of the road, and match the checkpoint's)
      const zs = cp.activateZones ?? [];
      if (zs.length !== sh.zones.length) out.push(`shrine ${sh.name}: ${zs.length} activateZones on its checkpoint (${sh.zones.length} declared)`);
      // (the game reads the checkpoint's: the record's must be the same boxes, in the same places)
      const same = (p: Box3, q: Box3 | undefined) => !!q && (['x', 'y', 'z'] as const).every((k) => Math.abs(p.min[k] - q.min[k]) < 1e-6 && Math.abs(p.max[k] - q.max[k]) < 1e-6);
      if (zs.length === sh.zones.length && !zs.every((z, i) => same(z, sh.zones![i]))) out.push(`shrine ${sh.name}: its checkpoint's activateZones are not where the record has them`);
      for (const z of sh.zones) if (!C.road.some((q) => q.x >= z.min.x - 1e-6 && q.x <= z.max.x + 1e-6 && q.z >= z.min.z - 1e-6 && q.z <= z.max.z + 1e-6)) out.push(`shrine ${sh.name}: an activate zone holds no point of the road`);
    } else if (d > R.shrineRoad) out.push(`shrine ${sh.name}: ${f2(d)} m from the road's edge (≤ ${R.shrineRoad})`);
  }
  if (C.court) {
    const last = C.shrines[C.shrines.length - 1];
    if (last) {
      const dg = Math.hypot(last.x - C.court.gate.x, last.z - C.court.gate.z);
      if (dg < R.courtShrine) out.push(`shrine ${last.name}: ${f1(dg)} m from the court's entrance (≥ ${R.courtShrine})`);
      for (const pst of C.court.posts) {
        const d = Math.hypot(pst.x - last.x, pst.z - last.z);
        if (d < pst.reach) out.push(`shrine ${last.name}: the court's post at (${f1(pst.x)}, ${f1(pst.z)}) ${f1(d)} m away (its reach ${pst.reach})`);
        else if (d < 30 && phys.lineOfSight({ x: pst.x, y: pst.y + 1.55, z: pst.z }, { x: last.x, y: hf.height(last.x, last.z) + 1.2, z: last.z })) out.push(`shrine ${last.name}: the court's post at (${f1(pst.x)}, ${f1(pst.z)}) sees it from ${f1(d)} m`);
      }
    }
  }

  // 7. ENEMIES
  const legEnemies = level.spawns.enemies.filter((e) => e.leg === s.leg);
  const heavies = new Set(opts.heavies ?? (s.leg === 2 ? ['J3'] : s.leg === 4 ? ['L2'] : []));
  const classes: readonly string[] = opts.classes ?? (s.leg === 3 ? ['blade', 'archer', 'phantom'] : s.leg === 4 ? ['blade', 'archer', 'phantom', 'heavy'] : R.classes);
  const groupOf = (key: string) => legEnemies.filter((e) => e.groupId === s.applied!.groups[key]);
  const spans: { key: string; s0: number; s1: number; off: number }[] = [];
  for (const sq of s.squads) {
    const es = groupOf(sq.key);
    if (opts.held && es.length === 0) continue;
    // (leg 4's landing squad where the palace's garrison is posted: its blade 2212 holds the gate box in group 500, 2210 and 2211 are retired)
    if (s.leg === 4 && sq.key === 'L2' && es.length === 0 && level.spawns.enemies.some((e) => e.id === 2212 && e.groupId === 500) && !level.spawns.enemies.some((e) => e.id === 2210 || e.id === 2211)) continue;
    if (es.length !== sq.members.length) out.push(`squad ${sq.key}: ${es.length} of its ${sq.members.length} members on the level`);
    if (new Set(es.map((e) => e.groupId)).size > 1) out.push(`squad ${sq.key}: split over groups`);
    for (const e of es) {
      const c = e.class ?? 'blade';
      if (!classes.includes(c)) out.push(`squad ${sq.key}: a ${c} (the leg fields ${classes.join(' / ')})`);
      if (c === 'heavy' && !heavies.has(sq.key)) out.push(`squad ${sq.key}: a heavy (only ${[...heavies].join(', ')} may field one)`);
      // the ground under the spawn: terrain or a solid's top within 0.3 m, never a trunk's top; no water; no steep ground
      const under = level.solids.filter((q) => e.pos.x > q.box.min.x - 0.3 && e.pos.x < q.box.max.x + 0.3 && e.pos.z > q.box.min.z - 0.3 && e.pos.z < q.box.max.z + 0.3 && Math.abs(q.box.max.y - e.pos.y) < 0.3);
      if (under.some((q) => q.tag === 'trunk' || (q.shape === 'cylinder' && q.tag !== 'stepping-stone'))) out.push(`squad ${sq.key}: enemy ${e.id} stands on a trunk's top`);
      const onTerrain = Math.abs(hf.height(e.pos.x, e.pos.z) - e.pos.y) < 0.3;
      if (!onTerrain && !under.length) out.push(`squad ${sq.key}: enemy ${e.id} floats (feet ${f2(e.pos.y)}, ground ${f2(hf.height(e.pos.x, e.pos.z))})`);
      if (onTerrain && !under.length && hf.slopeDeg(e.pos.x, e.pos.z) > R.spawnSlope) out.push(`squad ${sq.key}: enemy ${e.id} on a ${f1(hf.slopeDeg(e.pos.x, e.pos.z))}° slope (≤ ${R.spawnSlope})`);
      if (phys.waterAt(e.pos.x, e.pos.z) && onTerrain) out.push(`squad ${sq.key}: enemy ${e.id} stands in water`);
    }
    const arcs = es.map((e) => chainArc(ch, e.pos.x, e.pos.z));
    if (arcs.length) spans.push({ key: sq.key, s0: Math.min(...arcs.map((a) => a.s)), s1: Math.max(...arcs.map((a) => a.s)), off: Math.min(...arcs.map((a) => a.d)) });
    // the fight ground: 12 × 12 m, ≤ 10°, no solid (ours or the ground's) but stones / the archer's house, no water
    const fg = C.fights.find((f) => f.key === sq.key);
    // (a lone archer's post — every member an archer above the ground — needs no fight ground)
    if (!fg) {
      if (!sq.members.every((m) => m.class === 'archer' && m.pos.y > hf.height(m.pos.x, m.pos.z) + 1)) out.push(`squad ${sq.key}: no fight ground`);
    } else {
      const sq12: Box3 = { min: { x: fg.x - R.fightHalf, y: -1e4, z: fg.z - R.fightHalf }, max: { x: fg.x + R.fightHalf, y: 1e4, z: fg.z + R.fightHalf } };
      let steep = 0;
      let steepAt = '';
      let wetN = 0;
      // (sampled 1 m inside its edges — half a 2 m terrain cell: a square whose edge meets a band's lip or a wall is fine,
      // the edge is a side)
      for (let x = sq12.min.x + 1; x <= sq12.max.x - 1 + 1e-9; x += 0.5)
        for (let z = sq12.min.z + 1; z <= sq12.max.z - 1 + 1e-9; z += 0.5) {
          if (hf.slopeDeg(x, z) > R.fightSlope && hf.slopeDeg(x, z) > steep) {
            steep = hf.slopeDeg(x, z);
            steepAt = ` at (${f1(x)}, ${f1(z)})`;
          }
          if (wet(x, z)) wetN++;
        }
      if (steep) out.push(`squad ${sq.key}: its fight ground has a ${f1(steep)}° slope${steepAt} (≤ ${R.fightSlope})`);
      if (wetN) out.push(`squad ${sq.key}: water on its fight ground (${wetN} m²)`);
      // (at body height: a solid standing from the ground into the 2.2 m over it — eaves overhead do not block a fight)
      // (a rail ≤ 0.3 m thick standing on the square's edge is part of the design: it keeps a knockback on the ground)
      const onEdge = (b: Box3) => Math.min(b.max.x - b.min.x, b.max.z - b.min.z) <= 0.3 + 1e-6 && (b.min.x >= sq12.max.x - 0.3 || b.max.x <= sq12.min.x + 0.3 || b.min.z >= sq12.max.z - 0.3 || b.max.z <= sq12.min.z + 0.3);
      // (measured against the square's own ground at the solid's nearest point inside it: a band's rock flush with it is
      // ground, not a blocker)
      const gIn = (b: Box3) => hf.height(Math.max(sq12.min.x + 1, Math.min(sq12.max.x - 1, cx(b))), Math.max(sq12.min.z + 1, Math.min(sq12.max.z - 1, cz(b))));
      const blockers = level.solids.filter((q) => !onEdge(q.box) && boxesOverlap(q.box, sq12) && q.box.max.y > gIn(q.box) + 0.5 && q.box.min.y < gIn(q.box) + 2.2 && q.tag !== 'stepping-stone');
      if (blockers.length) out.push(`squad ${sq.key}: its fight ground holds ${blockers.length} solid(s) (${[...new Set(blockers.map((q) => q.tag ?? q.material))].join(', ')})`);
      // seen before it is met: from the road 20–40 m away (before it), a member's chest in sight — not an ambush's hides
      if (!fg.stealth && (!fg.ambush || es.some((e) => !e.ambush))) {
        const seen = es.filter((e) => !e.ambush);
        const sMin = Math.min(...seen.map((e) => chainArc(ch, e.pos.x, e.pos.z).s));
        let ok = false;
        for (let a = Math.max(0, sMin - R.sightMax - 10); a < sMin && !ok; a += 1) {
          const p = chainAt(ch, a);
          const y = hf.height(p.x, p.z) + 1.6;
          for (const e of seen) {
            const d = Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
            if (d >= R.sightMin && d <= R.sightMax && phys.lineOfSight({ x: p.x, y, z: p.z }, { x: e.pos.x, y: e.pos.y + 1.2, z: e.pos.z })) {
              ok = true;
              break;
            }
          }
        }
        if (!ok && seen.length) out.push(`squad ${sq.key}: no member seen from the road ${R.sightMin}–${R.sightMax} m before it`);
      }
    }
    // the fair ambush: the hides AHEAD of the trigger, ≥ 6 m from every point of it, the trigger ≥ 6 m from water
    for (const e of es.filter((q) => q.ambush)) {
      const at = e.ambush!.at;
      const d = Math.hypot(e.pos.x - at.x, e.pos.z - at.z) - e.ambush!.radius;
      if (d < R.ambushClear) out.push(`squad ${sq.key}: ambusher ${e.id} ${f2(d)} m from its trigger's edge (≥ ${R.ambushClear})`);
      if (chainArc(ch, e.pos.x, e.pos.z).s <= chainArc(ch, at.x, at.z).s) out.push(`squad ${sq.key}: ambusher ${e.id} is not ahead of its trigger on the road`);
      const w = waterWithin(at.x, at.z, e.ambush!.radius + R.ambushWater);
      if (w < e.ambush!.radius + R.ambushWater && !sq.waive?.ford) out.push(`squad ${sq.key}: its trigger's edge ${f2(w - e.ambush!.radius)} m from water (≥ ${R.ambushWater}: nobody fights in the ford)`);
    }
  }
  spans.sort((a, b) => a.s0 - b.s0);
  // THE PHANTOM's INTRODUCTION (the lead): the first squad on the road with a phantom is that phantom alone
  const withPhantom = spans.map((sp) => ({ sp, es: groupOf(sp.key) })).filter((q) => q.es.some((e) => e.class === 'phantom'));
  if (s.leg === 3 && withPhantom.length && !(withPhantom[0].es.length === 1)) out.push(`squad ${withPhantom[0].sp.key}: the first phantom is met in a group of ${withPhantom[0].es.length} (it is met alone first)`);
  // EVERY ARCHER IS REACHABLE: on a declared roof line, or a declared route ends within 15 m of him at his level
  // (the palace fortress's three, by id, are reached by its own ways, held by its own tests: the gallery's two by the lane's stairs,
  // `graph.test`; the pagoda's by the real player's jump from W4's deck, `garrison.test`)
  // Plus 2509: sakura camp watchtower archer, reached via camp-watch-stair and #821's camp-watch-beam (sakuraWatchtower.test.ts),
  // and Watch v2's 6 lookout archers 2144-2149 (proven reachable via tower stair, fallen flight & outside climbs in watchV2.test.ts)
  // and the drill yard's eight on the south wall-walk, 3401-3408: the real player is with them in 3 to 9 s by the ramp or the stair, and by a wall-run (the Garrison's count, 26 Dec)
  // and the fortress's tall beam hall's six, 3512-3517: up the side stair or either runnable wall (innerMaze.test.ts)
  const PALACE_ARCHERS = new Set([2509, 3012, 3013, 3014, 2144, 2145, 2146, 2147, 2148, 2149, 3401, 3402, 3403, 3404, 3405, 3406, 3407, 3408, 3512, 3513, 3514, 3515, 3516, 3517]);
  for (const e of legEnemies.filter((q) => q.class === 'archer')) {
    const onLine = C.roofLines.some((rl) => rl.archerOn && C.buildings.some((b) => b.name === rl.archerOn && e.pos.x >= b.body.min.x - 1 && e.pos.x <= b.body.max.x + 1 && e.pos.z >= b.body.min.z - 1 && e.pos.z <= b.body.max.z + 1));
    const byRoute = s.routes.some((r) => Math.hypot(r.end.x - e.pos.x, r.end.z - e.pos.z) <= 15 && Math.abs(r.end.y - e.pos.y) <= 0.8);
    const onGround = Math.abs(hf.height(e.pos.x, e.pos.z) - e.pos.y) < 0.3;
    if (!onLine && !byRoute && !onGround && !PALACE_ARCHERS.has(e.id)) out.push(`archer ${e.id}: on a perch no roof line or route of ours reaches`);
    if (onGround && !onLine && !byRoute && s.leg === 3 && C.fights.find((f) => f.key === [...Object.entries(s.applied!.groups)].find(([, g]) => g === e.groupId)?.[0])?.ambush) out.push(`archer ${e.id}: the ambush's bait is reached by no route of ours (the slab's shortcut)`);
  }
  for (let i = 1; i < spans.length; i++) {
    const g = spans[i].s0 - spans[i - 1].s1;
    if (g < R.groupGap && spans[i].off < 30 && spans[i - 1].off < 30) out.push(`squads ${spans[i - 1].key} → ${spans[i].key}: ${f1(g)} m of road apart (≥ ${R.groupGap})`);
  }

  // 8. THE ROOF LINE TO THE ARCHER: the first eave a jump-grab from the ground, eave to eave ≤ 4 m, ≤ 1 m up; the archer
  //    stands on the last house's top course
  for (const rl of C.roofLines) {
    const tops = rl.houses.map((n) => {
      const b = C.buildings.find((q) => q.name === n);
      const roofs = b ? ours.filter((q) => q.group === b.group && q.tag === 'village-roof').sort((p, q) => p.box.min.y - q.box.min.y) : [];
      return { n, eave: roofs[0], ridge: roofs[roofs.length - 1] };
    });
    if (tops.some((t) => !t.eave)) {
      out.push(`${rl.name}: a house without a roof`);
      continue;
    }
    const e0 = tops[0].eave!.box;
    // (from the best side: the highest ground under the eave's edge, where a player stands to jump)
    const grab = e0.max.y - Math.max(...[[e0.min.x, e0.min.z], [e0.max.x, e0.max.z], [e0.min.x, e0.max.z], [e0.max.x, e0.min.z], [cx(e0), e0.min.z], [cx(e0), e0.max.z], [e0.min.x, cz(e0)], [e0.max.x, cz(e0)]].map(([x, z]) => hf.height(x, z)));
    if (grab > R.roofGrab) out.push(`${rl.name}: ${rl.houses[0]}'s eave ${f2(grab)} m over the ground (a jump-grab ≤ ${R.roofGrab})`);
    for (let i = 1; i < tops.length; i++) {
      const a = tops[i - 1].eave!.box;
      const b = tops[i].eave!.box;
      const g = boxBoxD(a, b);
      if (g > R.roofLeap) out.push(`${rl.name}: ${f2(g)} m from ${tops[i - 1].n}'s eave to ${tops[i].n}'s (≤ ${R.roofLeap})`);
      // (with Phase in the kit the step up may be anything its lip reaches from the lower eave, less 0.8 m)
      const rise = C.phase ? KIT_PHASE.lip(g) - 0.8 : R.roofRise;
      if (b.max.y - a.max.y > rise) out.push(`${rl.name}: ${tops[i].n}'s eave ${f2(b.max.y - a.max.y)} m above ${tops[i - 1].n}'s (≤ ${f2(rise)})`);
      if (boxesOverlap(a, b)) out.push(`${rl.name}: ${tops[i - 1].n}'s and ${tops[i].n}'s eaves overlap`);
    }
    if (rl.archerOn) {
      const ridge = tops.find((t) => t.n === rl.archerOn)?.ridge?.box;
      // (on the ridge itself, or on a thin lookout board laid on it: at most 0.2 m)
      const archer = legEnemies.find((e) => e.class === 'archer' && ridge && e.pos.x >= ridge.min.x && e.pos.x <= ridge.max.x && e.pos.z >= ridge.min.z && e.pos.z <= ridge.max.z && e.pos.y > ridge.max.y - 0.1 && e.pos.y < ridge.max.y + 0.2);
      // (held: the skeleton head spawns none of the leg's enemies — a roof line's archer is held with them, not missing)
      if (!archer && !(opts.held && legEnemies.length === 0)) out.push(`${rl.name}: no archer on ${rl.archerOn}'s ridge`);
    }
  }

  // 9. THE FACE (WALL_RUN_DESIGN.face)
  const gap = C.gap;
  if (gap?.face) {
    const F = gap.face;
    const W = R.face;
    if (F.max.x - F.min.x < W.minWidth) out.push(`the gap's face: ${f2(F.max.x - F.min.x)} m thick (≥ ${W.minWidth})`);
    if (F.max.y - gap.road < W.minTopAboveApproach) out.push(`the gap's face: top ${f2(F.max.y - gap.road)} m over the road (≥ ${W.minTopAboveApproach})`);
    if (F.min.z > gap.south.max.z - W.leadIn) out.push(`the gap's face: starts ${f2(gap.south.max.z - F.min.z)} m before the near deck's end (≥ ${W.leadIn})`);
    if (F.max.z < gap.north.min.z + W.runOut) out.push(`the gap's face: ends ${f2(F.max.z - gap.north.min.z)} m past the far deck's start (≥ ${W.runOut})`);
    // nothing on the run line: no solid within 0.5 m of its road side above the road − 0.5 along its length
    const side: Box3 = { min: { x: F.max.x, y: gap.road - 0.5, z: F.min.z }, max: { x: F.max.x + 0.5, y: F.max.y, z: F.max.z } };
    const on = level.solids.filter((q) => !(q.box.min.x === F.min.x && q.box.max.x === F.max.x && q.box.min.z === F.min.z) && boxesOverlap(q.box, side) && q.box.max.y > gap.road + 0.5);
    if (on.length) out.push(`the gap's face: ${on.length} solid(s) on its run line (a pilaster or a return: ${on.map((q) => q.tag ?? q.material).join(', ')})`);
    if (gap.length < 13 || gap.length > 14) out.push(`the gap: ${f2(gap.length)} m deck to deck (the natural line 13–14 m)`);
  }

  // 9b. THE SLOT GORGE (WALL_RUN_DESIGN.required.slotGorge): two straight parallel runnable faces 2.6–4.0 m apart, the pit
  //     32–43 m, decks ≥ 4 m deep and level (far 0–1 m higher), tops ≥ entry + 8, a 2 m lead-in before the lip on the
  //     entry face, both ending at the far deck, nothing on either run line, nothing standable beside, the pit dry and a pit
  const Gz = C.gorge;
  if (Gz) {
    const sz = Gz.sizes ?? {};
    const SG = { ...SLOT_GORGE, ...(sz.pit ? { pit: sz.pit } : {}), ...(sz.width ? { width: sz.width } : {}), ...(sz.reachTop !== undefined ? { terraceY: sz.reachTop } : {}), ...(sz.lift !== undefined ? { liftCap: sz.lift } : {}) };
    // the runnable sides face each other: the lower-x face runs on its max x, the higher-x face on its min x
    const lo = Gz.east.max.x <= Gz.west.min.x ? Gz.east : Gz.west;
    const hi = lo === Gz.east ? Gz.west : Gz.east;
    const eastX = lo.max.x;
    const westX = hi.min.x;
    const w = westX - eastX;
    if (w < SG.width.min || w > SG.width.max) out.push(`the gorge: faces ${f2(w)} m apart (${SG.width.min}–${SG.width.max})`);
    const pit = Gz.far.z0 - Gz.entry.z1;
    if (pit < SG.pit.min || pit > SG.pit.max) out.push(`the gorge: a ${f1(pit)} m pit (${SG.pit.min}–${SG.pit.max})`);
    const rise = Gz.far.y - Gz.entry.y;
    if (rise < SG.farDeckRise.min || rise > SG.farDeckRise.max) out.push(`the gorge: the far deck ${f2(rise)} m above the entry (${SG.farDeckRise.min}–${SG.farDeckRise.max})`);
    if (Gz.entry.z1 - Gz.entry.z0 < SG.deckDepth || Gz.far.z1 - Gz.far.z0 < SG.deckDepth) out.push(`the gorge: a deck shallower than ${SG.deckDepth} m`);
    for (const [n, F] of [['east', Gz.east], ['west', Gz.west]] as const) {
      if (F.max.y - Gz.entry.y < SG.topAbove) out.push(`the gorge: the ${n} face's top ${f2(F.max.y - Gz.entry.y)} m over the entry deck (≥ ${SG.topAbove})`);
      if (Math.abs(F.max.z - Gz.far.z0) > 1.5) out.push(`the gorge: the ${n} face ends at z ${f1(F.max.z)}, not at the far deck (${Gz.far.z0})`);
      if (F.max.x - F.min.x < R.face.minWidth) out.push(`the gorge: the ${n} face ${f2(F.max.x - F.min.x)} m thick (≥ ${R.face.minWidth})`);
      const isLo = F === lo;
      const runX = isLo ? F.max.x : F.min.x;
      const line: Box3 = { min: { x: isLo ? runX : runX - 0.5, y: Gz.entry.y - 1, z: F.min.z }, max: { x: isLo ? runX + 0.5 : runX, y: F.max.y, z: F.max.z } };
      const on = level.solids.filter((q) => !(q.box.min.x === F.min.x && q.box.max.x === F.max.x && q.box.min.z === F.min.z) && boxesOverlap(q.box, line) && q.box.max.y > Gz.entry.y - 1 && !(q.box.min.z >= Gz.far.z0 - 0.01 || q.box.max.z <= Gz.entry.z1 + 0.01));
      if (on.length) out.push(`the gorge: ${on.length} solid(s) on the ${n} face's run line (${on.map((q) => q.tag ?? q.material).join(', ')})`);
      const outer: Box3 = isLo ? { min: { x: F.min.x - SG.besideClear, y: Gz.entry.y - 1, z: F.min.z }, max: { x: F.min.x, y: 1e4, z: F.max.z } } : { min: { x: F.max.x, y: Gz.entry.y - 1, z: F.min.z }, max: { x: F.max.x + SG.besideClear, y: 1e4, z: F.max.z } };
      // (only a piece from which a body reaches the face's top counts: the same reach as the ground check below — `reachTop`;
      // the top switchback's faces, 8.1 m under the widened rocks' tops, reach 62.35 against 63 and rightly pass)
      const beside = ours.filter((q) => boxesOverlap(q.box, outer) && q.box.max.y > Gz.entry.y - 1 && !(q.box.min.x === F.min.x && q.box.max.x === F.max.x) && q.box.max.y + SG.liftCap + 0.8 >= F.max.y);
      if (beside.length) out.push(`the gorge: ${beside.length} standable solid(s) of ours beside the ${n} face that can lift a body to its top (${beside.map((q) => q.tag ?? q.material).join(', ')})`);
    }
    const EF = Gz.entryFace === 'east' ? Gz.east : Gz.west;
    if (EF.min.z > Gz.entry.z1 - SG.leadIn) out.push(`the gorge: the entry face starts ${f2(Gz.entry.z1 - EF.min.z)} m before the lip (≥ ${SG.leadIn})`);
    // the far deck is not mantled from the pit: the floor before its face ≥ 7 m under it
    // (one terrain cell back from the far deck's face: the 2 m grid's vertex at the lip is the deck's, the half cell before it a
    // sheer interpolated slope no one stands on)
    const pitEnd = Math.max(...[eastX + 0.4, (eastX + westX) / 2, westX - 0.4].map((x) => hf.height(x, Gz.far.z0 - 2.5)));
    if (Gz.far.y - pitEnd < 7) out.push(`the gorge: the far deck ${f2(Gz.far.y - pitEnd)} m over the pit's floor at its face (≥ 7: no mantle from the pit)${Gz.far.y - pitEnd < SG.pitDepth ? ' — PENDING the terrain\'s cut' : ''}`);
    let wetN = 0;
    let deepest = -Infinity;
    // (one terrain cell in from each lip: the heightfield's 2 m cells interpolate the lip's drop)
    for (let z = Gz.pit.z0 + 2; z < Gz.pit.z1 - 1; z += 1)
      for (let x = eastX + 0.4; x < westX; x += 0.8) {
        if (wet(x, z)) wetN++;
        deepest = Math.max(deepest, hf.height(x, z));
      }
    if (wetN) out.push(`the gorge: water in its pit (${wetN} samples): the pit is dry (a sprint runs on water)`);
    // no mantle onto a face's top from the ground beside it (the top ≥ the ground within 4 m outside + 7)
    for (const [n, F] of [['east', Gz.east], ['west', Gz.west]] as const) {
      let hi = -Infinity;
      // only ground a player can stand on AND reach counts: no steeper than 40°, and no higher than the highest deck round
      // the gorge + the lift cap + 0.8 (the rim block is neither — "no one's ground" by the terrain's own rule)
      const reachTop = Math.max(Gz.entry.y, Gz.far.y, SG.terraceY) + SG.liftCap + 0.8;
      for (let z = F.min.z; z <= F.max.z; z += 1)
        for (let d = 0.5; d <= SG.besideClear; d += 0.5) {
          const x = F === lo ? F.min.x - d : F.max.x + d;
          const h = hf.height(x, z);
          const gx = (hf.height(x + 0.5, z) - hf.height(x - 0.5, z)) / 1;
          const gz = (hf.height(x, z + 0.5) - hf.height(x, z - 0.5)) / 1;
          if (Math.hypot(gx, gz) > Math.tan((40 * Math.PI) / 180) || h > reachTop) continue;
          hi = Math.max(hi, h);
        }
      if (F.max.y - hi < 7) out.push(`the gorge: the ${n} face's top ${f2(F.max.y - hi)} m over the ground beside it (≥ 7: no mantle onto it)${deepest > Gz.entry.y - SG.pitDepth ? ' — PENDING the terrain\'s cut' : ''}`);
    }
    if (deepest > Gz.entry.y - SG.pitDepth) out.push(`the gorge: no pit yet — its floor reaches ${f2(deepest)} (≤ the entry deck − ${SG.pitDepth} = ${f2(Gz.entry.y - SG.pitDepth)}): PENDING the terrain's cut`);
    // THE LANDING LIP (the lead's ruling 2026-12-19, from the movement coder's trace): at the landing lip of a required
    // crossing no solid's vertical face stands within 0.3 m of the lip line facing the crossing — a body arriving a few cm
    // low must meet the TERRAIN lip, not a box face it wall-slides on (which refuses the finishing Phase step and turns the
    // finishing jump into a wall jump back into the pit). The broken stub's front face stands 1.2 m out (measured by the
    // gorge tests with low arrivals aimed at it).
    {
      const [a, b] = Gz.east.min.x < Gz.west.min.x ? [Gz.east, Gz.west] : [Gz.west, Gz.east];
      const xLo = a.max.x;
      const xHi = b.min.x;
      const lipZ = Gz.far.z0;
      const at = level.solids.filter((q) => Math.abs(q.box.min.z - lipZ) <= 0.3 && q.box.max.x > xLo + 0.01 && q.box.min.x < xHi - 0.01 && q.box.max.y > Gz.far.y - 1.5 && q.box.min.y < Gz.far.y + 1.5);
      if (at.length) out.push(`the gorge: ${at.length} solid face(s) at the landing lip (within 0.3 m of z ${f1(lipZ)}, facing the crossing: ${at.map((q) => q.tag ?? q.material).join(', ')}) — an arrival a little low wall-slides on it`);
    }
  }

  // 9b. THE PHASE PERCH RULE (leg 4): no top of ours gives a way onto a protected surface — within 40 m it stands below the
  // surface's top − KIT_PHASE.lip(d), and the Phase air reach from it (rise = the surface's top − its top) falls short of d
  // (walkways, stair treads, decks and the gorge's own faces excepted: the road and the gorge's rules)
  if (C.protected?.length) {
    const WALK = new Set(['bridge', 'broken-bridge', 'broken-bridge-post', 'bridge-span', 'bridge-abutment', 'stepping-stone', 'temple-step', 'porch', 'kerb']);
    for (const q of ours) {
      if (WALK.has(q.tag ?? '') || (q.tag === 'run-rock' && C.gorge && (q.box === C.gorge.east || q.box === C.gorge.west || (q.box.min.x === C.gorge.east.min.x && q.box.max.x === C.gorge.east.max.x) || (q.box.min.x === C.gorge.west.min.x && q.box.max.x === C.gorge.west.max.x)))) continue;
      for (const pr of C.protected) {
        const d = boxBoxD(q.box, pr.box);
        if (d > KIT_PHASE.lipMax) continue;
        const lip = KIT_PHASE.lip(d);
        const air = KIT_PHASE.airAny(pr.box.max.y - q.box.max.y, 'solid');
        if (q.box.max.y + lip >= pr.box.max.y - 1e-6) out.push(`phase: ${q.tag ?? q.material} ${q.id} (top ${f2(q.box.max.y)}) ${f1(d)} m from ${pr.name}: its lip reach ${f2(lip)} reaches ${f2(pr.box.max.y)}`);
        else if (air >= d) out.push(`phase: ${q.tag ?? q.material} ${q.id} (top ${f2(q.box.max.y)}) ${f1(d)} m from ${pr.name}: the Phase air reach ${f1(air)} m reaches it`);
      }
    }
  }
  // 9c. ENEMY KEEP-OUTS (leg 4: none within 40 m of A4's court walls and the far deck; no fight ground or patrol within 30 m
  // of the gorge's stair, entry deck or way-back ramp)
  for (const k of C.enemyKeepOut ?? []) {
    for (const f of C.fights) if (boxD(k.box, f.x, f.z) < k.d + R.fightHalf) out.push(`squad ${f.key}: its fight ground ${f1(Math.max(0, boxD(k.box, f.x, f.z) - R.fightHalf))} m from ${k.name} (≥ ${k.d})`);
    for (const sq of s.squads)
      for (const m of sq.members)
        for (const p of [m.pos, ...((m as { patrol?: { x: number; z: number }[] }).patrol ?? [])])
          if (boxD(k.box, p.x, p.z) < k.d) out.push(`squad ${sq.key}: a ${m.class} (or its patrol) ${f1(boxD(k.box, p.x, p.z))} m from ${k.name} (≥ ${k.d})`);
  }

  // 10. NO PERCH OVER A COURT OR AN ARCHER POST
  // (a perch: a top over the ground beside it, not a walking surface — decks, stubs, stones and stair treads are the road)
  const WALKS = new Set(['bridge', 'broken-bridge', 'bridge-span', 'bridge-abutment', 'stepping-stone', 'temple-step', 'porch']);
  const standable = ours.filter((q) => !WALKS.has(q.tag ?? '') && q.shape !== 'cylinder' && q.box.max.y > Math.min(...[[q.box.min.x, q.box.min.z], [q.box.max.x, q.box.max.z], [q.box.min.x, q.box.max.z], [q.box.max.x, q.box.min.z]].map(([x, z]) => hf.height(x, z))) + 0.6);
  if (C.court) {
    const wardLine: Box3 = { min: { x: C.court.box.min.x - 0.4, y: -1e4, z: C.court.box.min.z - 0.4 }, max: { x: C.court.box.max.x + 0.4, y: 1e4, z: C.court.box.max.z + 0.4 } };
    // (the stair's last treads may cross the keep-out within the gate's x: the way in — the world coder)
    const inGate = (b: Box3) => b.min.x >= C.court!.gate.x - 2 - 1e-6 && b.max.x <= C.court!.gate.x + 2 + 1e-6;
    for (const q of ours) if (!(q.tag === 'temple-step' && inGate(q.box)) && boxBoxD(q.box, wardLine) < 1.5) out.push(`${q.tag ?? q.material} ${q.id}: ${f2(boxBoxD(q.box, wardLine))} m from the court's ward line (≥ 1.5)`);
    const gorgeFace = (q: Solid) => !!C.gorge && (q.box.max.x === C.gorge.east.max.x || q.box.min.x === C.gorge.west.min.x) && q.tag === 'run-rock';
    for (const q of standable) if (!gorgeFace(q) && boxBoxD(q.box, C.court.box) < R.courtPerch) out.push(`${q.tag ?? q.material} ${q.id}: a perch ${f1(boxBoxD(q.box, C.court.box))} m from the court (≥ ${R.courtPerch})`);
  }
  const lineGroups = new Set(C.roofLines.flatMap((rl) => rl.houses.map((n) => C.buildings.find((b) => b.name === n)?.group)));
  for (const e of legEnemies.filter((q) => q.class === 'archer'))
    for (const q of standable) {
      if (q.group !== undefined && lineGroups.has(q.group)) continue;
      // (the post he stands on is his, not a perch over him)
      if (e.pos.x >= q.box.min.x - 0.1 && e.pos.x <= q.box.max.x + 0.1 && e.pos.z >= q.box.min.z - 0.1 && e.pos.z <= q.box.max.z + 0.1 && Math.abs(q.box.max.y - e.pos.y) < 0.15) continue;
      // (the pagoda over the palace's 3012 and 3014, by id: the Lead's ruling. Over 3014 nothing above his ring can be stood on, `pagodaCap.test`.
      // The ring is no perch over 3012: the garden's south wall screens it, both ways, from sight, shuriken and Ink Fire: `garrison.test.ts` ›
      // "the pagoda's ring is no perch over the gallery's archers …" and "the garden's south wall screens the gallery …")
      if (q.tag === 'pagoda' && (e.id === 3012 || e.id === 3014)) continue;
      const d = boxD(q.box, e.pos.x, e.pos.z);
      if (d < R.archerPerch && q.box.max.y > e.pos.y - 1) out.push(`${q.tag ?? q.material} ${q.id}: a perch ${f1(d)} m from archer ${e.id}, ${f2(q.box.max.y - e.pos.y)} m relative to its feet (none within ${R.archerPerch} m higher than its feet − 1)`);
    }
  // THE FROZEN LAKE (leg 4, the user's garden set-piece): walkable ice — GROUND, no water; clear of every road ± 3 m,
  // checkpoint, fight ground, lantern and keep-out; nothing of ours on the ice but the island's tree; the island ≥ 3 m of
  // ice from the shore; the basin flat at the ice's height, the island rising 0.5–0.8 m, the ice painted 5 (the terrain
  // coder's: PENDING until cut)
  if (C.lake) {
    const Lk = C.lake;
    const poly = Lk.outline;
    const inPoly = (x: number, z: number) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      }
      return c;
    };
    const seg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(px - ax - t * dx, pz - az - t * dz);
    };
    /** signed distance to the shore: negative on the ice */
    const sd = (x: number, z: number) => {
      let d = Infinity;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, seg(x, z, poly[j][0], poly[j][1], poly[i][0], poly[i][1]));
      return inPoly(x, z) ? -d : d;
    };
    const boxSd = (b: Box3) => {
      let d = Infinity;
      for (let x = b.min.x; x <= b.max.x + 1e-9; x += Math.max(0.25, (b.max.x - b.min.x) / 40)) for (let z = b.min.z; z <= b.max.z + 1e-9; z += Math.max(0.25, (b.max.z - b.min.z) / 40)) d = Math.min(d, sd(x, z));
      return d;
    };
    const xs = poly.map((q) => q[0]);
    const zs = poly.map((q) => q[1]);
    const I = Lk.island;
    const inB = (b: Box3, x: number, z: number, e = 0) => x >= b.min.x - e && x <= b.max.x + e && z >= b.min.z - e && z <= b.max.z + e;
    // THE CROSSINGS (the lead's restatement, 2026-12-21): the only corridors where a path may near or cross the ice, and
    // the only places a `lake-bridge` stands; the island's square top is the only place on the ice for a path, a post, a fight
    const crossings = Lk.crossings ?? [];
    const inCross = (x: number, z: number, e = 1e-6) => crossings.some((c) => c.boxes.some((b) => inB(b, x, z, e)));
    const onTop = (x: number, z: number) => !!Lk.islandTop && inB(Lk.islandTop, x, z, 1e-6);
    if (Lk.islandFoot) {
      // (its footprint, sides included, ≥ 3 m of ice from the shore all round — except where a crossing spans the gap)
      const F = Lk.islandFoot;
      let worst = Infinity;
      for (let x = F.min.x; x <= F.max.x + 1e-9; x += 0.5)
        for (let z = F.min.z; z <= F.max.z + 1e-9; z += 0.5) {
          if (x > F.min.x + 1e-9 && x < F.max.x - 1e-9 && z > F.min.z + 1e-9 && z < F.max.z - 1e-9) continue;
          if (!inCross(x, z, 3)) worst = Math.min(worst, -sd(x, z));
        }
      if (worst < 3) out.push(`the lake: the island ${f2(worst)} m of ice from the shore (≥ 3, but beside a declared crossing: within 3 m of its corridor)`);
    } else if (-sd(I.x, I.z) < I.r + 3) out.push(`the lake: the island ${f2(-sd(I.x, I.z) - I.r)} m of ice from the shore (≥ 3)`);
    for (const p of level.paths ?? []) {
      const w = ((p as { width?: number }).width ?? 0) / 2;
      let worst = Infinity;
      let onIce: string | null = null;
      for (let i = 1; i < p.points.length; i++) {
        const a = p.points[i - 1];
        const b = p.points[i];
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
        for (let k = 0; k <= n; k++) {
          const x = a.x + ((b.x - a.x) * k) / n;
          const z = a.z + ((b.z - a.z) * k) / n;
          if (inCross(x, z) || onTop(x, z)) continue; // (a declared crossing, or the island's top)
          const d = sd(x, z);
          // (on the ice: only inside a crossing or on the island's top; on the shore, a road reaching a crossing — within 3 m
          // and its half-width of the corridor — is that crossing's approach)
          if (d < 0) { onIce = onIce ?? `(${f2(x)}, ${f2(z)})`; continue; }
          if (inCross(x, z, 3 + w)) continue;
          worst = Math.min(worst, d - w);
        }
      }
      if (onIce) out.push(`the lake: path ${p.id} runs on the ice at ${onIce} (only inside a declared crossing or on the island's top)`);
      if (worst < 3) out.push(`the lake: path ${p.id} passes ${f2(worst)} m from it (a road ± 3 m, but at a declared crossing or on the island's top)`);
    }
    for (const c of level.checkpoints) if (sd(c.pos.x, c.pos.z) < 3) out.push(`the lake: checkpoint ${c.id}${c.name ? ` (${c.name})` : ''} ${f2(sd(c.pos.x, c.pos.z))} m from it (≥ 3)`);
    // (a fight whose every POSTED member stands on the island's top is the island's fight: its ground may overlap the ice;
    // one island fight may hold several groups. Arrivals during a fight are not posts: the ice is ground)
    const islandFight = (key: string) => {
      const ms = s.squads.filter((q) => q.key === key).flatMap((q) => q.members);
      return ms.length > 0 && ms.every((m) => onTop(m.pos.x, m.pos.z));
    };
    for (const f of C.fights) { const d = boxSd(box3c(f.x - 6, f.z - 6, f.x + 6, f.z + 6)); if (d < 3 && !islandFight(f.key)) out.push(`the lake: fight ground ${f.key} ${f2(d)} m from it (≥ 3, but the island's fight)`); }
    // every enemy POST on the ice stands on the island's top (the island's fight: the blades, the garden's rising whites)
    for (const e of level.spawns.enemies) if (sd(e.pos.x, e.pos.z) < 0 && !onTop(e.pos.x, e.pos.z)) out.push(`the lake: enemy #${e.id} posted on the ice at (${f2(e.pos.x)}, ${f2(e.pos.z)}) (posts on the ice: the island's top only)`);
    for (const k of Lk.keepOut) { const d = boxSd(k.box); if (d < k.d) out.push(`the lake: ${k.name} ${f2(d)} m from it (≥ ${k.d})`); }
    for (const so of level.solids) if (so.tag === 'pagoda') { const d = boxSd(so.box); if (d < 2) out.push(`the lake: the pagoda's collider ${f2(d)} m from it (≥ 2)`); }
    for (const d of level.decor) if (d.kind === 'stoneLantern' && sd(d.pos.x, d.pos.z) < 1.5) out.push(`the lake: a stone lantern at (${f2(d.pos.x)}, ${f2(d.pos.z)}) ${f2(sd(d.pos.x, d.pos.z))} m from it (≥ 1.5)`);
    const onIsle = (x: number, z: number) => (Lk.islandFoot ? inB(Lk.islandFoot, x, z, 0.01) : Math.hypot(x - I.x, z - I.z) <= I.r + 0.01);
    for (const so of ours) if (so.tag !== 'lake-bridge' && boxSd(so.box) < 0 && !(so.tag === 'trunk' && onIsle((so.box.min.x + so.box.max.x) / 2, (so.box.min.z + so.box.max.z) / 2))) out.push(`the lake: solid ${so.id} (${so.tag ?? so.material}) stands on the ice`);
    // the bridges (anyone's): each wholly inside one declared crossing, at most one per crossing
    {
      const per = new Map<string, number>();
      for (const so of level.solids) {
        if (so.tag !== 'lake-bridge') continue;
        const c = crossings.find((q) => q.boxes.some((b) => inB(b, so.box.min.x, so.box.min.z, 0.05) && inB(b, so.box.max.x, so.box.max.z, 0.05)));
        if (!c) out.push(`the lake: bridge ${so.id} outside every declared crossing`);
        else per.set(c.name, (per.get(c.name) ?? 0) + 1);
      }
      for (const [name, n] of per) if (n > 1) out.push(`the lake: ${n} bridges in the ${name} (one per crossing)`);
    }
    for (const d of level.decor) if (d.leg === s.leg && sd(d.pos.x, d.pos.z) < 0 && !inCross(d.pos.x, d.pos.z) && !(onIsle(d.pos.x, d.pos.z) && (d.kind === 'blossom' || d.tag === 'island-rock'))) out.push(`the lake: decor ${d.kind}${d.tag ? ':' + d.tag : ''} of ours on the ice at (${f2(d.pos.x)}, ${f2(d.pos.z)})`);
    // ice, not water; the basin and the island (the terrain coder's: PENDING until cut)
    let wetAt: string | null = null;
    let hi = -Infinity;
    let lo = Infinity;
    let iceCells = 0;
    let painted = 0;
    const T = level.terrain;
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x += 1) for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z += 1) {
      // (the island's foot: its bank and its gentle ramp reach ≤ r + 3.5 out — the ramp's 1.3 m at ≤ 24°)
      if (sd(x, z) > -2 || (Lk.islandFoot ? inB(Lk.islandFoot, x, z, 1.5) : Math.hypot(x - I.x, z - I.z) < I.r + 3.5)) continue;
      if (!wetAt && wet(x, z)) wetAt = `(${x}, ${z})`;
      const h = hf.height(x, z);
      hi = Math.max(hi, h);
      lo = Math.min(lo, h);
    }
    for (let j = 0; j < T.rows; j++) for (let i = 0; i < T.cols; i++) {
      const x = T.originX + i * T.cellSize;
      const z = T.originZ + j * T.cellSize;
      if (sd(x, z) > -1 || (Lk.islandFoot ? inB(Lk.islandFoot, x, z, 1) : Math.hypot(x - I.x, z - I.z) < I.r + 1)) continue;
      // (a vertex the island's foot raises is not ice: the terrain coder paints only the vertices at the ice's height)
      if (T.heights[j * T.cols + i] > Lk.iceY + 0.02) continue;
      iceCells++;
      if (T.paint?.[j * T.cols + i] === 5) painted++;
    }
    if (wetAt) out.push(`the lake: water at ${wetAt} (the lake is ice: ground, no water)`);
    const cut = hi <= Lk.groundY - 0.15;
    if (!cut) out.push(`the lake: no basin yet — the ice reaches ${f2(hi)} (≤ the garden − 0.15 = ${f2(Lk.groundY - 0.15)}): PENDING the terrain's basin`);
    else {
      if (hi - lo > 0.1 || Math.abs(lo - Lk.iceY) > 0.1) out.push(`the lake: the ice spans ${f2(lo)}…${f2(hi)} (flat at ${f2(Lk.iceY)} ± 0.05)`);
      if (Lk.islandTop && Lk.islandFoot) {
        // THE SQUARE ISLAND: flat over its whole top (± 0.15) at the rise; every side down to the ice ≤ 30° (walked up)
        const T = Lk.islandTop;
        const F = Lk.islandFoot;
        let hiT = -Infinity;
        let loT = Infinity;
        for (let x = T.min.x + 0.25; x <= T.max.x - 0.25 + 1e-9; x += 0.5)
          for (let z = T.min.z + 0.25; z <= T.max.z - 0.25 + 1e-9; z += 0.5) {
            const h = hf.height(x, z);
            hiT = Math.max(hiT, h);
            loT = Math.min(loT, h);
          }
        if (loT - Lk.iceY < 0.6) out.push(`the lake: the island's square (${f2(T.min.x)}…${f2(T.max.x)}, ${f2(T.min.z)}…${f2(T.max.z)}) is not cut yet (${f2(loT - Lk.iceY)}…${f2(hiT - Lk.iceY)} m over the ice): PENDING the terrain's island`);
        else {
          if (hiT - Lk.iceY < Lk.rise[0] || hiT - Lk.iceY > Lk.rise[1]) out.push(`the lake: the island rises ${f2(hiT - Lk.iceY)} m over the ice (${Lk.rise[0]}–${Lk.rise[1]})`);
          if (hiT - loT > 0.15) out.push(`the lake: the island's top spans ${f2(hiT - loT)} m over its square (flat ± 0.15)`);
          let worst = 0;
          let where = '';
          const sides: [string, number, number, number, number][] = [
            ['south', 0, -1, T.min.z, F.min.z],
            ['north', 0, 1, T.max.z, F.max.z],
            ['west', -1, 0, T.min.x, F.min.x],
            ['east', 1, 0, T.max.x, F.max.x],
          ];
          for (const [name, ux, uz, from, to] of sides) {
            const run = Math.abs(to - from) + 1;
            const along = uz ? [T.min.x + 0.5, T.max.x - 0.5] : [T.min.z + 0.5, T.max.z - 0.5];
            for (let a = along[0]; a <= along[1] + 1e-9; a += 1)
              for (let r = 0; r < run; r += 0.5) {
                const p0 = uz ? { x: a, z: from + uz * r } : { x: from + ux * r, z: a };
                const p1 = uz ? { x: a, z: from + uz * (r + 0.5) } : { x: from + ux * (r + 0.5), z: a };
                const g = (hf.height(p0.x, p0.z) - hf.height(p1.x, p1.z)) / 0.5;
                if (g > worst) { worst = g; where = name; }
              }
          }
          if (worst > Math.tan((30 * Math.PI) / 180)) out.push(`the lake: the island's ${where} side climbs ${f2((Math.atan(worst) * 180) / Math.PI)}° (≤ 30: walked up from the ice on every side)`);
        }
      }
      let top = -Infinity;
      for (let a = 0; a < 16; a++) for (const r of [0, I.r * 0.4, I.r * 0.7]) top = Math.max(top, hf.height(I.x + Math.cos((a * Math.PI) / 8) * r, I.z + Math.sin((a * Math.PI) / 8) * r));
      if (!Lk.islandTop && (top - Lk.iceY < Lk.rise[0] || top - Lk.iceY > Lk.rise[1])) out.push(`the lake: the island rises ${f2(top - Lk.iceY)} m over the ice (${Lk.rise[0]}–${Lk.rise[1]})`);
      // its flat top (≥ 2 × top across, ± 0.15) for the tree, and ONE gentle side walked up from the ice (≤ 30° in every 0.5 m)
      if (I.top && !Lk.islandTop) {
        let tl = Infinity;
        for (let a = 0; a < 16; a++) for (const r of [0, I.top * 0.5, I.top]) tl = Math.min(tl, hf.height(I.x + Math.cos((a * Math.PI) / 8) * r, I.z + Math.sin((a * Math.PI) / 8) * r));
        if (top - tl > 0.15) out.push(`the lake: the island's top spans ${f2(top - tl)} m over ${2 * I.top} m (flat ± 0.15 for the tree)`);
      }
      if (I.gentle !== undefined && !Lk.islandTop) {
        let worst = 0;
        for (let r = I.r + 1.5; r > (I.top ?? 0); r -= 0.5) {
          const h0 = hf.height(I.x + Math.cos(I.gentle) * r, I.z + Math.sin(I.gentle) * r);
          const h1 = hf.height(I.x + Math.cos(I.gentle) * (r - 0.5), I.z + Math.sin(I.gentle) * (r - 0.5));
          worst = Math.max(worst, (h1 - h0) / 0.5);
        }
        if (worst > Math.tan((30 * Math.PI) / 180)) out.push(`the lake: the island's gentle side climbs ${f2((Math.atan(worst) * 180) / Math.PI)}° (≤ 30: walked up from the ice)`);
      }
      // the shore: walked without a step — no 0.5 m stretch across it steeper than 35°
      let steep = 0;
      for (let i = 0; i < poly.length; i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[(i + 1) % poly.length];
        const L = Math.hypot(bx - ax, bz - az);
        const nx = (bz - az) / L;
        const nz = -(bx - ax) / L;
        for (let t = 0; t <= 1; t += 0.5 / L) for (let o = -3; o < 3; o += 0.5) {
          const px = ax + (bx - ax) * t + nx * o;
          const pz = az + (bz - az) * t + nz * o;
          // (the palace's dry moat: its garden-side face is the garden's edge, not the lake's shore — the terrain coder's
          // `inPalaceMoatCut`, agreed with the journey coder)
          if (inPalaceMoatCut(px, pz) || inPalaceMoatCut(px + nx * 0.5, pz + nz * 0.5)) continue;
          steep = Math.max(steep, Math.abs(hf.height(px + nx * 0.5, pz + nz * 0.5) - hf.height(px, pz)) / 0.5);
        }
      }
      if (steep > Math.tan((35 * Math.PI) / 180)) out.push(`the lake: the shore has a ${f2((Math.atan(steep) * 180) / Math.PI)}° stretch (≤ 35: walked without a step)`);
      if (painted < iceCells) out.push(`the lake: ${painted} of ${iceCells} ice vertices painted 5 (lake ice): PENDING the terrain's basin`);
    }
  }
  // NOTHING HANGS IN THE AIR (the player report: a flag line floating by a ruined bridge): each of a `flags` line's two ends
  // (its span along its facing, centred on it) is TIED: it LIES ON a top (inside a solid's footprint, within 0.1 m of its
  // top — Sol: a cord 0.4 m over its stump still floats), or AGAINST a wall's side (within 0.1 m of it, between its bottom
  // and top), or on the ground (within 0.1 m); a `banner` against the wall behind it
  {
    const boxD = (b: Box3, x: number, y: number, z: number) => Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.y - y, y - b.max.y), Math.max(0, b.min.z - z, z - b.max.z));
    const TIE = 0.1;
    const tie = (b: Box3, x: number, y: number, z: number): number => {
      const out = Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z)); // horizontal, to the footprint
      const onTop = out <= 0.05 ? Math.abs(y - b.max.y) : Infinity; // lying on its top
      const against = y >= b.min.y && y <= b.max.y ? out : Infinity; // against its side
      return Math.min(onTop, against);
    };
    const support = (x: number, y: number, z: number) => Math.min(Math.abs(y - hf.height(x, z)), ...level.solids.map((q) => tie(q.box, x, y, z)));
    for (const d of level.decor) {
      if (d.leg !== s.leg || d.kind !== 'routeMarker') continue;
      const fx = Math.sin(d.yaw ?? 0);
      const fz = Math.cos(d.yaw ?? 0);
      if (d.tag === 'flags') {
        const h = (d.scale ?? 1) / 2;
        for (const k of [-1, 1]) {
          const x = d.pos.x + fx * h * k;
          const z = d.pos.z + fz * h * k;
          const gap = support(x, d.pos.y, z);
          if (gap > TIE) out.push(`flags at (${f2(d.pos.x)}, ${f2(d.pos.y)}, ${f2(d.pos.z)}): its end at (${f2(x)}, ${f2(z)}) hangs ${f2(gap)} m off any post top, wall or ground (≤ ${TIE}: tied, not floating)`);
        }
      } else if (d.tag === 'banner') {
        const gap = Math.min(...level.solids.map((q) => boxD(q.box, d.pos.x - fx * 0.15, d.pos.y + 1.3, d.pos.z - fz * 0.15)));
        if (gap > 0.1) out.push(`banner at (${f2(d.pos.x)}, ${f2(d.pos.y)}, ${f2(d.pos.z)}): no wall behind it (${f2(gap)} m)`);
      }
    }
  }
  // THE LEG's SPECIES: every tree of ours is the leg's kind, but the declared exceptions (one tree each, by tag)
  if (C.species) {
    const SP = C.species;
    const per = new Map<string, number>();
    for (const d of level.decor) {
      if (d.leg !== s.leg || !['pine', 'blossom', 'maple', 'bamboo'].includes(d.kind) || d.tag === 'shrub') continue;
      if (d.tag && SP.exceptions.includes(d.tag)) per.set(d.tag, (per.get(d.tag) ?? 0) + 1);
      else if (d.kind !== SP.kind) out.push(`species: a ${d.kind}${d.tag ? ':' + d.tag : ''} of ours at (${f2(d.pos.x)}, ${f2(d.pos.z)}) (the leg is ${SP.kind} only)`);
    }
    for (const t of SP.exceptions) if ((per.get(t) ?? 0) !== 1) out.push(`species: the declared exception '${t}' is ${per.get(t) ?? 0} trees (exactly one)`);
  }
  return out;
}

function segBoxD(a: ChainPt, b: ChainPt, box: Box3): number {
  // distance from segment a–b to the box's footprint (sampled at 0.5 m)
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  let best = Infinity;
  for (let t = 0; t <= L + 1e-9; t += 0.5) {
    const x = a.x + ((b.x - a.x) * t) / (L || 1);
    const z = a.z + ((b.z - a.z) * t) / (L || 1);
    best = Math.min(best, boxD(box, x, z));
  }
  return best;
}

export type { Solid };
