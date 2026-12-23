// THE JOURNEY, LEG 4 (PLAN-leg4.md, approved with rulings): journeyProblems on seeds 1–3, the lead's per-seed reach asserts,
// the watchtower out of every ground's Phase reach, and the real player on the road.
import { barnArcherProblem, isRoadShrine, towerStands } from './stablesView';
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { longJump, phaseKit, slotChain, wallRun } from '../../mechanics/player/jumpkit';
import { driveRoute } from '../../poc/world/routeDriver';
import { KIT_PHASE, LEG4_JOURNEY } from '../relief';
import type { RoutePoint } from '../riverValley';
import { composeLeg4 } from './compose';
import { baseSeed, finishedMode, cheapOnly, loopSeeds } from './mode';
import { LEG4 } from './leg4';
import { journeyProblems } from './validate';
import { cloneStructures, gorgeOn, lakeOn, oz, ozDeep } from './stretch.testkit';
import { STRETCH_OF } from '../stretch';
import { floodFrom } from './forestHunt';
import { PhysicsWorld } from '../../core/physics';

/** a heavy real-player test: on the finished level's seeds 2 and 3, the long form only (`JOURNEY_LONG=1`; see ./mode.ts) */
const heavy = cheapOnly() ? it.skip : it;
const T = { timeout: 900_000 };
const base = composeLeg4(baseSeed());
// (the layout in OLD coordinates, read on the level: identity on an unstretched one)
const J = ozDeep(LEG4_JOURNEY, base.level);
const G = J.gorge;
/** what waits on the terrain's later steps (the gorge's pit: step 4) — named, printed, not passed silently */
const PENDING = /PENDING the terrain's cut/;
/** the frozen lake's basin and ice paint (the terrain coder's, after the user's ask): printed until cut, never passed silently */
const LAKE_PENDING = /PENDING the terrain's (basin|island)/;
const boxBoxD = (a: Box3, b: Box3) => Math.hypot(Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x), Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z));

describe('the journey, leg 4: journeyProblems', () => {
  if (!loopSeeds().length) it.skip('per-seed: seeds 1–3 run in the seed-1 finished file', () => {});
  for (const seed of loopSeeds())
    it(`seed ${seed}: clean, nothing pending`, T, () => {
      const C = seed === baseSeed() ? base : composeLeg4(seed);
      // ON THE FINISHED LEVEL main ships the skeleton, which HOLDS leg 4's enemies back (nothing spawned beyond the closed
      // court): there the squads' checks use `held` (a squad with NONE of its members on the level is held; one with some
      // is still a problem), and the log says how many leg-4 enemies the level carries — never absent silently
      const fin = finishedMode();
      const all = journeyProblems(C.level, C.structures, C.ctx, { held: fin });
      if (fin) console.log(`JOURNEY leg 4 seed ${seed} (finished level): ${C.level.spawns.enemies.filter((e) => e.leg === 4).length} leg-4 enemies on the level — squads with none held back`);
      const p = all.filter((q) => !PENDING.test(q) && !LAKE_PENDING.test(q));
      const pend = all.filter((q) => PENDING.test(q) || LAKE_PENDING.test(q));
      console.log(`JOURNEY leg 4 seed ${seed}: ${p.length} problems${p.length ? '\n  ' + p.join('\n  ') : ''}${pend.length ? '\n  PENDING: ' + pend.join('; ') : ''}`);
      if (seed === 1) console.log(`JOURNEY leg 4: solids ${C.counts.before.solids} → ${C.counts.after.solids} (+${C.structures.solids.length} − ${C.applied.removed.trunks} trunks), zones ${C.counts.before.zones} → ${C.counts.after.zones}, decor ${C.counts.before.decor} → ${C.counts.after.decor}`);
      expect(p).toEqual([]);
    });
});

describe('the journey, leg 4: the frozen lake (the user\'s garden set-piece)', () => {
  const L = lakeOn(base.structures.checks.lake!, base.level);
  it('one snow-covered sakura on the island, with its trunk column; the lake is ice (ground, no water)', T, () => {
    const trees = base.level.decor.filter((d) => d.tag === 'snow-sakura');
    expect(trees.length).toBe(1);
    const t = trees[0];
    expect(t.kind).toBe('blossom');
    // (at the island's NORTH edge: its square top clear for the squad — the lead's ruling, the world coder's palace loop)
    const top = L.islandTop!;
    expect(t.pos.x).toBeGreaterThan(top.min.x);
    expect(t.pos.x).toBeLessThan(top.max.x);
    expect(top.max.z - t.pos.z).toBeLessThan(1);
    expect(top.max.z - t.pos.z).toBeGreaterThan(0);
    const col = base.level.solids.find((so) => so.tag === 'trunk' && Math.hypot((so.box.min.x + so.box.max.x) / 2 - t.pos.x, (so.box.min.z + so.box.max.z) / 2 - t.pos.z) < 0.01);
    expect(col?.shape).toBe('cylinder');
    const xs = L.outline.map((q) => q[0]);
    const zs = L.outline.map((q) => q[1]);
    console.log(`JOURNEY leg 4 lake: ${(Math.max(...xs) - Math.min(...xs)).toFixed(1)} × ${(Math.max(...zs) - Math.min(...zs)).toFixed(1)} m, island (${L.island.x}, ${L.island.z}) r ${L.island.r}, ice ${L.iceY}, sakura scale ${t.scale}`);
    expect(base.level.decor.filter((d) => d.leg === 4 && ['grass', 'bamboo'].includes(d.kind) && Math.hypot(d.pos.x - L.island.x, d.pos.z - L.island.z) < 8).length).toBe(0);
  });
  it('mutations: a lantern on the ice, a second sakura, a pine in the bamboo leg, the island at the shore — each caught', T, () => {
    const run = (f: (lv: typeof base.level, s: typeof base.structures) => void) => {
      const lv = structuredClone(base.level);
      const sr = STRETCH_OF.get(base.level);
      if (sr) STRETCH_OF.set(lv, sr);
      const s = cloneStructures(base.structures);
      f(lv, s);
      return journeyProblems(lv, s, base.ctx).filter((q) => !LAKE_PENDING.test(q));
    };
    const onIce = { x: L.island.x + 6, y: L.iceY, z: L.island.z };
    expect(run((lv) => lv.decor.push({ kind: 'stoneLantern', pos: onIce, leg: 4 } as never)).some((q) => /stone lantern/.test(q))).toBe(true);
    expect(run((lv) => lv.decor.push({ kind: 'blossom', pos: { ...onIce, x: onIce.x - 12 }, tag: 'snow-sakura', leg: 4 } as never)).some((q) => /exactly one/.test(q))).toBe(true);
    expect(run((lv) => lv.decor.push({ kind: 'pine', pos: { x: 0, y: 68, z: 700 }, leg: 4 } as never)).some((q) => /bamboo only/.test(q))).toBe(true);
    // (the island's footprint moved onto the shore's east vertex: the 3 m of ice is lost where no crossing spans it)
    expect(
      run((_lv, s) => {
        const F = s.checks.lake!.islandFoot!;
        // (the shore's east vertex, far from both crossings — the first vertex is beside the west crossing's bank strip, where
        // the rule rightly admits it; the outline read on the level: the record's own tuples stay in OLD coordinates)
        const [x, z] = L.outline.reduce((a, q) => (q[0] > a[0] ? q : a));
        s.checks.lake!.islandFoot = { min: { ...F.min, x: x - 2, z: z - 2 }, max: { ...F.max, x: x + 2, z: z + 2 } };
      }).some((q) => /island .* from the shore/.test(q)),
    ).toBe(true);
  });
  it('the restated rules (the lead, 2026-12-21): the crossings admit exactly the bridges, the loop and the island; each mutation is caught', T, () => {
    const run = (f: (lv: typeof base.level, s: typeof base.structures) => void) => {
      const lv = structuredClone(base.level);
      const sr = STRETCH_OF.get(base.level);
      if (sr) STRETCH_OF.set(lv, sr);
      const s = cloneStructures(base.structures);
      // (the palace's own two bridges and its loop, where the level has them: this row tries its own)
      lv.solids = lv.solids.filter((q) => q.tag !== 'lake-bridge');
      lv.paths = (lv.paths ?? []).filter((q) => q.id !== 'palace-island-loop');
      f(lv, s);
      return journeyProblems(lv, s, base.ctx).filter((q) => !LAKE_PENDING.test(q) && /the lake/.test(q));
    };
    const X = L.crossings!;
    expect(X.map((c) => c.name)).toEqual(['east bridge', 'west bridge']);
    const [east, west] = X;
    const top = L.islandTop!;
    const y = L.iceY;
    const P = (id: string, pts: [number, number][]) => ({ id, leg: 4, width: 2.6, surface: 'stone', points: pts.map(([x, z]) => ({ x, y, z })) }) as never;
    const B = (id: number, b: { min: { x: number; z: number }; max: { x: number; z: number } }) => ({ id, leg: 4, box: { min: { x: b.min.x, y: y - 0.3, z: b.min.z }, max: { x: b.max.x, y: y + 0.3, z: b.max.z } }, material: 'stone', tag: 'lake-bridge' }) as never;
    const mid = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
    const e0 = east.boxes[0];
    const w0 = west.boxes[0];
    const strip = west.boxes[1];
    const eb = { min: { x: e0.min.x + 3.1, z: e0.min.z }, max: { x: e0.max.x, z: e0.max.z } };
    const wb = { min: { x: w0.min.x + 3.5, z: w0.min.z }, max: { x: w0.max.x - 3.1, z: w0.max.z } };
    // ADMITTED: the two bridges, and the loop: east shore → east bridge → the island's top → west bridge → the bank strip
    const loop: [number, number][] = [[e0.max.x + 4, mid(e0).z], [mid(e0).x, mid(e0).z], [mid(top).x, mid(top).z], [mid(w0).x, mid(w0).z], [mid(strip).x, mid(w0).z], [mid(strip).x, strip.min.z + 0.5]];
    const ok = run((lv) => {
      lv.solids.push(B(900001, eb), B(900002, wb));
      lv.paths = [...(lv.paths ?? []), P('palace-island-loop', loop)];
    });
    console.log(`JOURNEY leg 4 lake (restated): the loop and two bridges → ${ok.length ? ok.join('; ') : 'admitted'}`);
    expect(ok).toEqual([]);
    // CAUGHT: a third bridge (a second in a crossing; one outside every crossing)
    expect(run((lv) => lv.solids.push(B(900001, eb), B(900003, eb))).some((q) => /2 bridges in the east bridge/.test(q))).toBe(true);
    const open = { x: L.island.x, z: top.min.z - 6 };
    expect(run((lv) => lv.solids.push(B(900004, { min: { x: open.x - 2, z: open.z - 1 }, max: { x: open.x + 2, z: open.z + 1 } }))).some((q) => /outside every declared crossing/.test(q))).toBe(true);
    // CAUGHT: a path on the open ice, off every crossing
    expect(run((lv) => (lv.paths = [...(lv.paths ?? []), P('astray', [[open.x - 4, open.z], [open.x + 4, open.z]])])).some((q) => /path astray runs on the ice/.test(q))).toBe(true);
    // CAUGHT: a solid of ours on the open ice
    const [from] = base.structures.applied!.solids;
    expect(run((lv) => lv.solids.push({ id: from, leg: 4, box: { min: { x: open.x - 1, y, z: open.z - 1 }, max: { x: open.x + 1, y: y + 1, z: open.z + 1 } }, material: 'stone' } as never)).some((q) => /stands on the ice/.test(q))).toBe(true);
    // the island's fight: every posted member on the top is admitted; one member on the open ice is caught (fight and post)
    const fight = (pts: { x: number; z: number }[]) => (lv: typeof base.level, s: typeof base.structures) => {
      s.checks.fights = [...s.checks.fights, { key: 'isle', x: mid(top).x, z: mid(top).z }];
      s.squads = [...s.squads, { key: 'isle', members: pts.map((q) => ({ kind: 'ninja', class: 'blade', pos: { x: q.x, y: y + 1.3, z: q.z }, yaw: 0 })) } as never];
      pts.forEach((q, i) => lv.spawns.enemies.push({ id: 990000 + i, leg: 4, kind: 'ninja', class: 'blade', pos: { x: q.x, y: y + 1.3, z: q.z }, yaw: 0, groupId: 999 } as never));
    };
    const onTop = [{ x: top.min.x + 2, z: top.min.z + 2 }, { x: top.max.x - 2, z: top.min.z + 2 }, { x: mid(top).x, z: mid(top).z + 1 }];
    expect(run(fight(onTop))).toEqual([]);
    const astray = run(fight([...onTop.slice(0, 2), open]));
    expect(astray.some((q) => /fight ground isle/.test(q))).toBe(true);
    expect(astray.some((q) => /enemy #990002 posted on the ice/.test(q))).toBe(true);
  });
  it("the palace's own loop and bridges (the world coder's `palace-island-loop`, two `lake-bridge`s), where the head carries them: admitted", T, () => {
    const loop = (base.level.paths ?? []).find((p) => p.id === 'palace-island-loop');
    if (!loop) {
      console.log("JOURNEY leg 4 lake: no 'palace-island-loop' on this head (the palace's): nothing to pin");
      return;
    }
    const bridges = base.level.solids.filter((so) => so.tag === 'lake-bridge');
    const lake = journeyProblems(base.level, base.structures, base.ctx).filter((q) => /the lake/.test(q) && (/palace-island-loop|bridge/.test(q)));
    console.log(`JOURNEY leg 4 lake: the palace's loop (${loop.points.length} points) and ${bridges.length} bridges → ${lake.length ? lake.join('; ') : 'admitted'}`);
    expect(bridges.length).toBe(2);
    expect(lake).toEqual([]);
  });
});

describe('the journey, leg 4: reach (Phase)', () => {
  it('the watchtower archer: his top beyond every ground within 38 m (lip + 0.8); the roofs that reach him are the roof line', T, () => {
    const C = base;
    if (!towerStands(C.level)) {
      // (the new valley: the tower went for the rock face, on record; its archer's post is the barn's board)
      expect(barnArcherProblem(C.level)).toBeNull();
      return;
    }
    const archer = C.structures.squads.find((s) => s.key === 'tower')!.members[0];
    const top = archer.pos.y;
    const phys = new Sim(structuredClone(C.level)).physics;
    let worst = { margin: Infinity, x: 0, z: 0, g: 0 };
    const vshrine = C.level.checkpoints.find(isRoadShrine);
    const walked = vshrine ? floodFrom(phys.terrain, new PhysicsWorld({ terrain: C.level.terrain, solids: [], zones: [], rivers: [...C.level.rivers] } as unknown as Level), vshrine.pos.x, vshrine.pos.z) : null;
    for (let dx = -42; dx <= 42; dx += 1)
      for (let dz = -42; dz <= 42; dz += 1) {
        const x = archer.pos.x + dx;
        const z = archer.pos.z + dz;
        // (from the tower's footprint, as the terrain coder measures it)
        const TW = J.village.tower;
        const d = Math.hypot(Math.max(0, TW.x0 - x, x - TW.x1), Math.max(0, TW.z0 - z, z - TW.z1));
        if (d > 38) continue;
        // (ground a player REACHES only: walkable and joined to the village — the spur's crest and the east wall's rim are no
        // ground anybody stands on)
        if (walked && !walked(x, z)) continue;
        const g = C.level.terrain ? phys.terrain.height(x, z) : 0;
        const margin = top - (g + KIT_PHASE.lip(d));
        if (margin < worst.margin) worst = { margin, x, z, g };
      }
    console.log(`JOURNEY leg 4 tower: archer top ${top.toFixed(2)} at (${archer.pos.x.toFixed(1)}, ${archer.pos.z.toFixed(1)}); worst ground margin ${worst.margin.toFixed(2)} m at (${worst.x.toFixed(0)}, ${worst.z.toFixed(0)}) ground ${worst.g.toFixed(2)}`);
    expect(worst.margin).toBeGreaterThan(0.8);
  });

  it("the entry deck and the stair's top vs the annex and the court: beyond the Phase air reach", T, () => {
    const entry: Box3 = { min: { x: G.entry.x0, y: 0, z: G.stair.z1 - 2 }, max: { x: G.entry.x1, y: G.entry.y, z: G.entry.z1 } };
    for (const [name, r] of [['the annex', J.a4.annex[0]], ["the court", J.a4.pad]] as [string, { x0: number; x1: number; z0: number; z1: number }][]) {
      const d = boxBoxD(entry, { min: { x: r.x0, y: 0, z: r.z0 }, max: { x: r.x1, y: J.Y, z: r.z1 } });
      const air = KIT_PHASE.airAny(0, 'solid');
      console.log(`JOURNEY leg 4: the entry deck / stair top → ${name}: ${d.toFixed(1)} m (Phase air ${air.toFixed(2)}, max ${KIT_PHASE.airMax.toFixed(2)})`);
      expect(d).toBeGreaterThan(KIT_PHASE.airMax);
    }
  });

  it('the pit → the far deck: 8 m up against the Phase lip 6.70 (margin ≥ 1.0), once the pit is cut', T, () => {
    const phys = new Sim(structuredClone(base.level)).physics;
    // (one terrain cell back from the face: the 2 m grid's vertex at the lip is the deck's)
    const floor = Math.max(...[G.x - 1.5, G.x, G.x + 1.5].map((x) => phys.terrain.height(x, G.far.z0 - 2.5)));
    const cut = floor <= G.entry.y - 4;
    console.log(`JOURNEY leg 4 pit: floor at the far face ${floor.toFixed(2)} (${cut ? 'cut' : 'PENDING the terrain step 4'}); margin ${(G.far.y - floor - KIT_PHASE.lip(1)).toFixed(2)}`);
    if (cut) expect(G.far.y - floor - KIT_PHASE.lip(1)).toBeGreaterThanOrEqual(1.0);
  });
});

describe('the journey, leg 4: the real player', () => {
  const rig = (l: Level, at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } => {
    const sim = new Sim(structuredClone(l));
    const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw });
    sim.add(p);
    for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
    return { sim, p };
  };
  if (!loopSeeds().length) it.skip('per-seed: seeds 1–3 run in the seed-1 finished file', () => {});
  for (const seed of loopSeeds())
    it(`seed ${seed}, the road: the great stair's top → the clearing → the brook → the village (its shrine) → the climb → the forecourt → the gorge's entry deck`, T, () => {
      const C = seed === baseSeed() ? base : composeLeg4(seed);
      const route: RoutePoint[] = [];
      // (the new valley: the old road ends at the cliff; the way up it is the trails' own, walked by `forestWay.test.ts`, so this row
      // starts on the raised ground, at the torii before the stables)
      const cliff = STRETCH_OF.get(C.level)?.lift;
      for (const q of C.structures.checks.road) if (q.z <= G.entry.z0 + 2 && (!cliff || q.z > cliff.z + 12)) route.push({ x: q.x, z: q.z });
      const { sim, p } = rig(C.level, route[0], 0);
      // the village shrine stands off the road: its `activateZones` arm it (the driver counts only 4 m; we watch the zones)
      const village = C.level.checkpoints.find(isRoadShrine)!;
      let armed = false;
      const inZone = (q: { x: number; y: number; z: number }) => (village.activateZones ?? []).some((b) => q.x >= b.min.x && q.x <= b.max.x && q.y >= b.min.y && q.y <= b.max.y && q.z >= b.min.z && q.z <= b.max.z);
      const r = driveRoute(sim, p, route, { legTimeout: 40, onStep: (_s, pl) => void (armed ||= inZone(pl.pos)) });
      console.log(`JOURNEY leg 4 road seed ${seed}: ${r.legs}/${route.length - 1} legs, ${(r.steps * FIXED_DT).toFixed(0)} s, village shrine armed ${armed}, failure ${r.failure}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
      expect(r.failure).toBeNull();
      expect(armed || r.shrines.includes(village.id)).toBe(true);
    });
});

// THE GORGE (x 55; the terrain's step 4): with the motor as it stands (no Phase in the player yet: the Phase proofs wait on
// the movement coder's driver pick) — the two-kick chain 5 / 5; no chain 0 / 30 by long jump and by one wall + kit; from the
// pit and the bay 0 reach the far deck; the way back walks out to the forecourt.
describe('the journey, leg 4: the gorge (the real player, no Phase yet)', () => {
  const rig = (l: Level, at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } => {
    const sim = new Sim(structuredClone(l));
    const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw });
    sim.add(p);
    for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
    return { sim, p };
  };
  const W = G.faces.west;
  const runX = W.x1;
  const lip = G.entry.z1;
  const onFar = (q: { z: number; y: number } | null) => !!q && q.z >= G.far.z0 - 0.1 && q.y >= G.far.y - 0.3;
  it('the pit is cut (nothing pending)', T, () => {
    const all = journeyProblems(base.level, base.structures, base.ctx);
    console.log(`JOURNEY leg 4 gorge: pending ${all.filter((q) => PENDING.test(q)).length}`);
    expect(all.filter((q) => PENDING.test(q))).toEqual([]);
  });
  heavy('two kicks cross 5 / 5 (slotChain, the first run on the west face); without the chain 0 / 30 by long jump and 0 / 30 by one wall + double jump + dash', T, () => {
    // (the run starts where the west face starts, at the entry deck's start; the run-in up the stair's top)
    const start = { x: runX + 3.5, z: G.entry.z0 - 5.5 };
    const wall = { from: { x: runX, z: G.entry.z0 + 0.5 }, to: { x: runX, z: W.z1 } };
    let chain = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const { sim, p } = rig(base.level, start, 0);
      const res = slotChain(sim, p, { wall, exchanges: 2, jitter: { ticks: 3, yaw: 0.1, seed } });
      console.log(`JOURNEY leg 4 gorge chain ${seed}: ${res.runs.length} runs (${res.runs.map((r) => r.length.toFixed(1)).join(' / ')} m), first ground ${res.firstGround ? `(${res.firstGround.x.toFixed(1)}, ${res.firstGround.y.toFixed(2)}, ${res.firstGround.z.toFixed(1)})` : 'none'}`);
      if (onFar(res.firstGround)) chain++;
    }
    let jumps = 0;
    let oneWall = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const a = rig(base.level, { x: G.x, z: lip - 4 }, 0);
      longJump(a.sim, a.p, { target: { x: G.x, z: G.far.z0 + 3 }, rise: 0, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (onFar(a.p.pos)) jumps++;
      const b = rig(base.level, start, 0);
      const w = wallRun(b.sim, b.p, { wall, entry: 'sprint', exit: 'jumpOff', target: { x: G.x, z: G.far.z0 + 3 }, double: true, dash: true, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (onFar(w.firstGround) || onFar(b.p.pos)) oneWall++;
    }
    console.log(`JOURNEY leg 4 gorge: the chain ${chain}/5, long jump ${jumps}/30, one wall + double jump + dash ${oneWall}/30`);
    expect(chain).toBe(5);
    expect(jumps).toBe(0);
    expect(oneWall).toBe(0);
  });
  it('the far deck → the doorway: the road walks on, the resume shrine armed by its zone on the far deck', T, () => {
    const shrine = base.level.checkpoints.find((c) => c.name === 'Temple walk shrine')!;
    let armed = false;
    const inZone = (q: { x: number; y: number; z: number }) => (shrine.activateZones ?? []).some((b) => q.x >= b.min.x && q.x <= b.max.x && q.y >= b.min.y && q.y <= b.max.y && q.z >= b.min.z && q.z <= b.max.z);
    const far = base.structures.checks.road.filter((q) => q.z >= G.far.z0 - 0.5);
    const { sim, p } = rig(base.level, { x: G.x, z: G.far.z0 + 2.5 }, -Math.PI / 2);
    const r = driveRoute(sim, p, [{ x: G.x, z: G.far.z0 + 2.5 }, ...far.map((q) => ({ x: q.x, z: q.z }))], { legTimeout: 30, onStep: (_s, pl) => void (armed ||= inZone(pl.pos)) });
    console.log(`JOURNEY leg 4 far deck → doorway: ${r.legs} legs, failure ${r.failure}, shrine armed ${armed}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
    expect(r.failure).toBeNull();
    expect(armed).toBe(true);
    expect(Math.hypot(p.pos.x - J.doorway[0], p.pos.z - oz(J.doorway[2], base.level))).toBeLessThan(2);
  });

  heavy('from the pit (near and far) and the bay no jump reaches the far deck (30 each); a faller walks back by the bay and the ramp to the forecourt', T, () => {
    let reached = 0;
    const tries: { x: number; z: number }[] = [{ x: G.x, z: G.pit.z0 + 6 }, { x: G.x, z: G.pit.z1 - 4 }, { x: (G.bay.x0 + G.bay.x1) / 2, z: (G.bay.z0 + G.bay.z1) / 2 }];
    for (const from of tries)
      for (let seed = 1; seed <= 30; seed++) {
        const a = rig(base.level, { x: from.x + (seed % 3) * 0.5 - 0.5, z: from.z - (seed % 2 ? 0 : 2) }, 0);
        longJump(a.sim, a.p, { target: { x: G.x, z: G.far.z0 + 3 }, rise: G.far.y - a.p.pos.y, standing: seed % 3 === 0, jitter: { ticks: 3, yaw: 0.1, seed } });
        if (onFar(a.p.pos)) reached++;
      }
    console.log(`JOURNEY leg 4 gorge from the pit / bay: ${reached}/90 reach the far deck`);
    expect(reached).toBe(0);
    const back = rig(base.level, { x: G.x, z: oz(790, base.level) }, Math.PI);
    const R = G.ramp;
    const out: RoutePoint[] = [{ x: G.x, z: oz(790, base.level) }, { x: G.x, z: (G.bay.z0 + G.bay.z1) / 2 }, { x: (G.bay.x0 + G.bay.x1) / 2, z: (G.bay.z0 + G.bay.z1) / 2 }, { x: (R.x0 + R.x1) / 2, z: R.zTop - 1 }, { x: (R.x0 + R.x1) / 2, z: R.zFoot + 1 }, { x: (R.x0 + R.x1) / 2, z: R.zFoot - 3 }];
    // (with the palace the ramp's foot comes out into its garden, round the end of the wall that stands across the old line: the
    // palace shrines agent's route, 45 of 45 starts a seed out of the pit with every gate shut; its opening is 2 m, z 842 … 844)
    const palace = base.level.solids.some((q) => q.tag === 'court-wall');
    const way: RoutePoint[] = palace ? [...out.slice(0, 4), { x: 63, z: 843 }, { x: 58, z: 843 }, { x: 47, z: 839 }, { x: 34, z: 845 }] : out;
    const r = driveRoute(back.sim, back.p, way, { legTimeout: 40 });
    console.log(`JOURNEY leg 4 gorge way back: ${r.legs}/${way.length - 1} legs, failure ${r.failure}, at (${back.p.pos.x.toFixed(1)}, ${back.p.pos.y.toFixed(2)}, ${back.p.pos.z.toFixed(1)})`);
    expect(r.failure).toBeNull();
    // (the forecourt; with the palace, its garden's floor)
    expect(back.p.pos.y).toBeGreaterThan((palace ? J.garden.y : J.forecourt.y) - 0.5);
  });
});

// THE GORGE WITH PHASE (the movement coder's drivers, bb62aba; Phase in the kit for the whole leg): the Phase-step chain
// crosses 5 / 5; no chain 0 / 30 by long jump + two air steps and 0 / 30 by one wall + the kit + Phase; from the pit and the
// bay with Phase 0 / 90. (A fall into the pit ends in the hazard return: a crossing is judged by `firstGround` / the landing.)
describe('the journey, leg 4: the gorge WITH PHASE (the real combat kit, Phase granted)', () => {
  const rigP = (l: Level, at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } => {
    const sim = new Sim(structuredClone(l));
    const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw, combat: phaseKit() });
    sim.add(p);
    for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
    return { sim, p };
  };
  const W = G.faces.west;
  const runX = W.x1;
  const lip = G.entry.z1;
  // (the far side: the far deck, its walk, and the fallen bridge's far stub over the lip — 1.2 m out, its top the deck's + 0.03)
  const onFar = (q: { z: number; y: number } | null | undefined) => !!q && q.z >= G.far.z0 - 1.3 && q.z <= G.farExt.z1 + 0.1 && Math.abs(q.y - G.far.y) <= 0.5;
  const start = { x: runX + 3.5, z: G.entry.z0 - 5.5 };
  const wall = { from: { x: runX, z: G.entry.z0 + 0.5 }, to: { x: runX, z: W.z1 } };
  heavy('the Phase-step chain as a player makes it (each run ridden out, a step across, as long as the runs keep coming: three exchanges) 5 / 5; two exchanges reported', T, () => {
    let ok = 0;
    let two = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const b = rigP(base.level, start, 0);
      if (onFar(slotChain(b.sim, b.p, { wall, exchanges: 2, exchange: 'phase', jitter: { ticks: 3, yaw: 0.1, seed } }).firstGround)) two++;
      const { sim, p } = rigP(base.level, start, 0);
      const r = slotChain(sim, p, { wall, exchanges: 3, exchange: 'phase', jitter: { ticks: 3, yaw: 0.1, seed } });
      console.log(`JOURNEY leg 4 phase chain ${seed} (three exchanges): ${r.runs.length} runs (${r.runs.map((q) => q.length.toFixed(1)).join(' / ')} m), first ground ${r.firstGround ? `(${r.firstGround.x.toFixed(1)}, ${r.firstGround.y.toFixed(2)}, ${r.firstGround.z.toFixed(1)})` : 'none'}`);
      if (onFar(r.firstGround)) ok++;
    }
    console.log(`JOURNEY leg 4 phase chain: three exchanges ${ok}/5; two exchanges ${two}/5`);
    expect(ok).toBe(5);
  });
  heavy('WITHOUT a chain, with Phase: long jump + two air steps 0 / 30; one wall + double jump + dash + Phase 0 / 30', T, () => {
    let jumps = 0;
    let oneWall = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const a = rigP(base.level, { x: G.x, z: lip - 4 }, 0);
      const j = longJump(a.sim, a.p, { target: { x: G.x, z: G.far.z0 + 3 }, rise: 0, phase: true, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (j.standing && onFar(j.landed)) jumps++;
      const b = rigP(base.level, start, 0);
      const w = wallRun(b.sim, b.p, { wall, entry: 'sprint', exit: 'jumpOff', target: { x: G.x, z: G.far.z0 + 3 }, double: true, dash: true, phase: true, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (onFar(w.firstGround)) oneWall++;
    }
    console.log(`JOURNEY leg 4 gorge with Phase: long jump + two air steps ${jumps}/30, one wall + kit + Phase ${oneWall}/30`);
    expect(jumps).toBe(0);
    expect(oneWall).toBe(0);
  });
  heavy('from the pit (near, far) and the bay, WITH Phase, no jump reaches the far deck (30 each)', T, () => {
    let reached = 0;
    for (const from of [{ x: G.x, z: G.pit.z0 + 6 }, { x: G.x, z: G.pit.z1 - 4 }, { x: (G.bay.x0 + G.bay.x1) / 2, z: (G.bay.z0 + G.bay.z1) / 2 }])
      for (let seed = 1; seed <= 30; seed++) {
        const a = rigP(base.level, { x: from.x + (seed % 3) * 0.5 - 0.5, z: from.z - (seed % 2 ? 0 : 2) }, 0);
        const j = longJump(a.sim, a.p, { target: { x: G.x, z: G.far.z0 + 3 }, rise: G.far.y - a.p.pos.y, standing: seed % 3 === 0, phase: true, jitter: { ticks: 3, yaw: 0.1, seed } });
        if (j.standing && onFar(j.landed)) reached++;
      }
    console.log(`JOURNEY leg 4 gorge from the pit / bay with Phase: ${reached}/90 reach the far deck`);
    expect(reached).toBe(0);
  });
});

// NO GRAB ONTO A FACE's TOP FROM ANYTHING OF OURS (the terrain coder's catch: the entry stub's posts at 79.15 were 7.35 m under
// the faces' tops at 0.1–2 m, inside the Phase lip 6.70 + 0.8): every top of ours within 10 m of a gorge face stands ≥ 7.5 m
// under the faces' tops (decks and treads included).
describe("the journey, leg 4: nothing of ours under a face's top within the Phase lip", () => {
  it('every top within 10 m of either face: ≥ 7.5 m under the faces\' top', T, () => {
    const g = gorgeOn(base.structures.checks.gorge!, base.level);
    const faceTop = Math.min(g.east.max.y, g.west.max.y);
    const [s0, s1] = base.structures.applied!.solids;
    const near = base.level.solids.filter((q) => q.id >= s0 && q.id < s1 && q.tag !== 'run-rock' && Math.min(...[g.east, g.west].map((F) => Math.hypot(Math.max(F.min.x - q.box.max.x, 0, q.box.min.x - F.max.x), Math.max(F.min.z - q.box.max.z, 0, q.box.min.z - F.max.z)))) <= 10);
    const worst = near.reduce((m, q) => (q.box.max.y > m.box.max.y ? q : m), near[0]);
    console.log(`JOURNEY leg 4 faces: ${near.length} tops of ours within 10 m; the highest ${worst.tag} at ${worst.box.max.y.toFixed(2)} — ${(faceTop - worst.box.max.y).toFixed(2)} m under the faces' top ${faceTop}`);
    for (const q of near) expect(faceTop - q.box.max.y, `${q.tag} #${q.id}`).toBeGreaterThanOrEqual(7.5);
  });
});

describe('the journey, leg 4: held spawns (the skeleton head: nothing spawned beyond the closed court)', () => {
  it('with every leg-4 enemy held back, journeyProblems(…, { held: true }) passes; a leg with SOME enemies but no tower archer still fails', T, () => {
    const lv = structuredClone(base.level);
    if (STRETCH_OF.get(base.level)) STRETCH_OF.set(lv, STRETCH_OF.get(base.level)!);
    const all4 = lv.spawns.enemies.filter((e) => e.leg === 4);
    lv.spawns.enemies = lv.spawns.enemies.filter((e) => e.leg !== 4);
    const held = journeyProblems(lv, base.structures, base.ctx, { held: true }).filter((q) => !PENDING.test(q) && !LAKE_PENDING.test(q));
    console.log(`JOURNEY leg 4 held: ${all4.length} enemies held back, ${held.length} problems${held.length ? '\n  ' + held.join('\n  ') : ''}`);
    expect(held).toEqual([]);
    const lv2 = structuredClone(base.level);
    if (STRETCH_OF.get(base.level)) STRETCH_OF.set(lv2, STRETCH_OF.get(base.level)!);
    // (the finished level is the skeleton's: it carries none of leg 4's enemies, so put the leg's squads back first, as the
    // assembly would apply them, to make a leg with SOME enemies)
    if (!lv2.spawns.enemies.some((e) => e.leg === 4)) {
      let nid = Math.max(0, ...lv2.spawns.enemies.map((e) => e.id)) + 1;
      for (const sq of base.structures.squads) for (const m of sq.members) lv2.spawns.enemies.push({ ...m, id: nid++, groupId: base.structures.applied!.groups[sq.key], leg: 4 });
    }
    if (!towerStands(base.level)) return; // (the new valley: no roof line, so no archer to miss)
    const tower = base.structures.checks.roofLines.find((r) => r.archerOn)!;
    lv2.spawns.enemies = lv2.spawns.enemies.filter((e) => !(e.leg === 4 && e.class === 'archer' && e.pos.y > 70));
    expect(journeyProblems(lv2, base.structures, base.ctx, { held: true }).some((q) => q.includes(`no archer on ${tower.archerOn}`))).toBe(true);
  });
});

describe('the journey, leg 4: the frozen lake on the carved ground (the terrain coder 12f30654)', () => {
  it("the sakura's trunk column stands inside the island's flat top", T, () => {
    const L = lakeOn(base.structures.checks.lake!, base.level);
    const t = base.level.decor.find((d) => d.tag === 'snow-sakura')!;
    const col = base.level.solids.find((so) => so.tag === 'trunk' && Math.hypot((so.box.min.x + so.box.max.x) / 2 - t.pos.x, (so.box.min.z + so.box.max.z) / 2 - t.pos.z) < 0.01)!;
    const rT = (col.box.max.x - col.box.min.x) / 2;
    const T2 = L.islandTop!;
    const inset = Math.min(t.pos.x - rT - T2.min.x, T2.max.x - (t.pos.x + rT), t.pos.z - rT - T2.min.z, T2.max.z - (t.pos.z + rT));
    console.log(`JOURNEY leg 4 lake: the trunk r ${rT.toFixed(2)} at (${t.pos.x.toFixed(2)}, ${t.pos.z.toFixed(2)}), ${inset.toFixed(2)} m inside the island's square top, the tree's foot at ${t.pos.y.toFixed(2)}`);
    expect(inset).toBeGreaterThanOrEqual(0.15);
  });
  if (!loopSeeds().length) it.skip('per-seed: seeds 1–3 run in the seed-1 finished file', () => {});
  for (const seed of loopSeeds())
    it(`seed ${seed}: the real player walks from the garden onto the ice, up the south ramp onto the island's top and back — no step stops him, no slope slides him`, T, () => {
      const C = seed === baseSeed() ? base : composeLeg4(seed);
      const L = lakeOn(C.structures.checks.lake!, C.level);
      const I = L.island;
      const sim = new Sim(structuredClone(C.level));
      // (the square island is the terrain coder's to cut: until its centre stands over the ice, the walk is PENDING — printed)
      const T3 = L.islandTop!;
      if (Math.min(...[[T3.min.x + 0.5, T3.min.z + 0.5], [T3.max.x - 0.5, T3.min.z + 0.5], [T3.min.x + 0.5, T3.max.z - 0.5], [T3.max.x - 0.5, T3.max.z - 0.5], [I.x, I.z]].map(([x, z]) => sim.physics.groundHeight(x, z).y)) < L.iceY + 0.6) {
        console.log(`JOURNEY leg 4 lake walk seed ${seed}: PENDING the terrain's island (its square at (${I.x}, ${I.z}) not cut yet)`);
        return;
      }
      const startZ = Math.min(...L.outline.filter((q) => Math.abs(q[0] - I.x) < 6).map((q) => q[1])) - 3.5;
      const p = createPlayer({ spawn: { x: I.x, y: sim.physics.groundHeight(I.x, startZ).y, z: startZ }, yaw: 0 });
      sim.add(p);
      for (let k = 0; k < 40; k++) sim.step(emptyInput(), FIXED_DT);
      // (drift while standing, after the run's stopping run-out of ≈ 0.45 m has settled: a slope would keep sliding him)
      const hold = (s: number) => {
        for (let k = 0; k < Math.round(0.6 / FIXED_DT); k++) sim.step(emptyInput(), FIXED_DT);
        const a = { ...p.pos };
        for (let k = 0; k < Math.round(s / FIXED_DT); k++) sim.step(emptyInput(), FIXED_DT);
        return Math.hypot(p.pos.x - a.x, p.pos.z - a.z);
      };
      const onIce = { x: I.x, z: I.z - I.r - 6 };
      const r1 = driveRoute(sim, p, [{ x: p.pos.x, z: p.pos.z }, onIce], { legTimeout: 20 });
      const iceY = p.pos.y;
      const slideIce = hold(1.5);
      const r2 = driveRoute(sim, p, [{ x: p.pos.x, z: p.pos.z }, { x: I.x, z: I.z - I.r - 1 }, { x: I.x, z: I.z - 0.3 }], { legTimeout: 20 });
      const topY = p.pos.y;
      const slideTop = hold(1.5);
      const r3 = driveRoute(sim, p, [{ x: p.pos.x, z: p.pos.z }, { x: I.x, z: I.z - I.r - 1 }, onIce, { x: I.x, z: startZ }], { legTimeout: 20 });
      console.log(`JOURNEY leg 4 lake walk seed ${seed}: onto the ice ${r1.failure ?? 'ok'} (y ${iceY.toFixed(2)}, slid ${slideIce.toFixed(3)} m standing 1.5 s); up the ramp ${r2.failure ?? 'ok'} (top y ${topY.toFixed(2)}, slid ${slideTop.toFixed(3)} m); back ${r3.failure ?? 'ok'} (at y ${p.pos.y.toFixed(2)}, z ${p.pos.z.toFixed(1)})`);
      expect(r1.failure).toBeNull();
      expect(Math.abs(iceY - L.iceY)).toBeLessThan(0.1);
      expect(slideIce).toBeLessThan(0.05);
      expect(r2.failure).toBeNull();
      expect(topY).toBeGreaterThan(L.iceY + L.rise[0] - 0.05);
      expect(slideTop).toBeLessThan(0.05);
      expect(r3.failure).toBeNull();
      expect(p.alive()).toBe(true);
    });
});

describe('the journey, leg 4: the pagoda is solid as drawn (the captain\'s review)', () => {
  it('the real player walking at it from each side stops at its ground storey\'s wall; its eaves are ledges; ≥ 50 m from the court', T, () => {
    const parts = base.level.solids.filter((so) => so.tag === 'pagoda');
    const s0 = parts.filter((so) => so.material === 'wood').sort((a, b) => a.box.min.y - b.box.min.y)[0];
    const e0 = parts.filter((so) => so.material === 'roof').sort((a, b) => a.box.max.y - b.box.max.y)[0];
    const cx = (s0.box.min.x + s0.box.max.x) / 2;
    const cz = (s0.box.min.z + s0.box.max.z) / 2;
    const gy = s0.box.max.y - LEG4.pagoda.wallTop;
    const into: string[] = [];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
      const sim = new Sim(structuredClone(base.level));
      // (from open ground: nearer in where something of the palace's stands at the start — its wall west of the pagoda: set down on
      // it, he came along its top onto the ring)
      let away = 1;
      const ground = (k: number) => sim.physics.groundHeight(cx + dx * 11 * k, cz + dz * 9.5 * k).y - sim.physics.terrain.height(cx + dx * 11 * k, cz + dz * 9.5 * k);
      while (away > 0.75 && ground(away) > 0.3) away -= 0.05;
      const sx = cx + dx * 11 * away;
      const sz = cz + dz * 9.5 * away;
      expect(ground(away), 'set down on the ground').toBeLessThan(0.3);
      const p = createPlayer({ spawn: { x: sx, y: sim.physics.groundHeight(sx, sz).y, z: sz }, yaw: 0 });
      sim.add(p);
      for (let k = 0; k < 40; k++) sim.step(emptyInput(), FIXED_DT);
      driveRoute(sim, p, [{ x: p.pos.x, z: p.pos.z }, { x: cx, z: cz }], { legTimeout: 4 });
      const inside = Math.max(s0.box.min.x - p.pos.x, p.pos.x - s0.box.max.x, s0.box.min.z - p.pos.z, p.pos.z - s0.box.max.z);
      into.push(`from ${dx ? (dx > 0 ? '+x' : '−x') : dz > 0 ? '+z' : '−z'}: stopped ${inside.toFixed(2)} m outside the wall`);
      expect(inside, 'stopped at the wall').toBeGreaterThan(-0.05);
    }
    const court = ozDeep({ x0: -22, z0: 806, x1: 22, z1: 862 }, base.level);
    const toCourt = Math.min(...parts.map((so) => Math.hypot(Math.max(0, court.x0 - so.box.max.x, so.box.min.x - court.x1), Math.max(0, court.z0 - so.box.max.z, so.box.min.z - court.z1))));
    const top = Math.max(...parts.map((so) => so.box.max.y));
    console.log(`JOURNEY leg 4 pagoda: centre (${cx.toFixed(1)}, ${cz.toFixed(1)}), ground storey ${(s0.box.max.x - s0.box.min.x).toFixed(2)} × ${(s0.box.max.z - s0.box.min.z).toFixed(2)} m, first eave ${(e0.box.max.x - e0.box.min.x).toFixed(2)} × ${(e0.box.max.z - e0.box.min.z).toFixed(2)} m at +${(e0.box.max.y - gy).toFixed(3)}, top +${(top - gy).toFixed(2)}, ${parts.length} solids, ${toCourt.toFixed(1)} m from the court; ${into.join('; ')}`);
    expect(toCourt).toBeGreaterThanOrEqual(50);
  });
});
