// THE JOURNEY, LEG 3 — `journeyProblems` on seeds 1–3 (every leg 2 rule + the slot gorge's), mutations of the gorge and
// leg 3's own rules, the real player along the road to the gorge's deck, and THE GORGE: movement's `slotChain` (two
// kicks) 5 / 5 jittered; without the chain `longJump` 0 / 30 and one wall + kit 0 / 30. The gorge's pit is the terrain
// coder's cut (in progress): until it lands its proof is PENDING (reported, not passed).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { longJump, slotChain, wallRun } from '../../mechanics/player/jumpkit';
import { driveRoute } from '../../poc/world/routeDriver';
import type { RoutePoint } from '../riverValley';
import { baseSeed, cheapOnly, loopSeeds } from './mode';
import { composeLeg3 } from './compose';
import { LEG3_GORGE, LEG3_LESSON } from './leg3';
import { LEG3_SLOT } from '../relief';
const SLOT_X = LEG3_SLOT.x;
import type { LegStructures } from './types';
import { journeyProblems } from './validate';

/** a heavy real-player test: on the finished level's seeds 2 and 3, the long form only (`JOURNEY_LONG=1`; see ./mode.ts) */
const heavy = cheapOnly() ? it.skip : it;
const T = { timeout: 600_000 };
const base = composeLeg3(baseSeed());
const PENDING = /PENDING the terrain's cut/;
const G = LEG3_GORGE;
/** The pit is cut when the ground between the faces is ≥ 4 m under the entry deck. */
const pitCut = (l: Level) => !journeyProblems(l, base.structures, base.ctx).some((p) => PENDING.test(p));

describe('the journey, leg 3: journeyProblems', () => {
  if (!loopSeeds().length) it.skip('per-seed: seeds 1–3 run in the seed-1 finished file', () => {});
  for (const seed of loopSeeds())
    it(`seed ${seed}: clean, nothing pending`, T, () => {
      const C = seed === baseSeed() ? base : composeLeg3(seed);
      const all = journeyProblems(C.level, C.structures, C.ctx);
      const p = all.filter((q) => !PENDING.test(q));
      console.log(`JOURNEY leg 3 seed ${seed}: ${p.length} problems${p.length ? '\n  ' + p.join('\n  ') : ''}${all.some((q) => PENDING.test(q)) ? '\n  PENDING: ' + all.filter((q) => PENDING.test(q)).join('; ') : ''}`);
      if (seed === 1) console.log(`JOURNEY leg 3: ${C.structures.decor.filter((d) => d.tag === 'tunnel').length} gates in the tunnel; solids ${C.counts.before.solids} → ${C.counts.after.solids} (+${C.structures.solids.length} − ${C.applied.removed.trunks} trunks), zones ${C.counts.before.zones} → ${C.counts.after.zones}, decor ${C.counts.before.decor} → ${C.counts.after.decor}`);
      expect(p).toEqual([]);
      expect(all, 'nothing pending').toEqual([]);
    });

  const mut = (fn: (l: Level, s: LegStructures) => void) => {
    const l = structuredClone(base.level);
    const s = structuredClone(base.structures);
    fn(l, s);
    return journeyProblems(l, s, base.ctx);
  };
  const ours = (l: Level, s: LegStructures) => l.solids.filter((q) => q.id >= s.applied!.solids[0] && q.id < s.applied!.solids[1]);
  const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), p.join('\n')).toBe(true);
  it("mutations: the gorge's and leg 3's rules", T, () => {
    // faces 5 m apart; a face's top at the deck + 6; a ledge on the entry face's run line; a face running 4 m past the far
    // deck; a crate beside the second face; the first phantom in company; a heavy on leg 3; the bait archer out of reach
    const Ex = G.faces.find((f) => f.side === 'east')!.box;
    has(mut((_l, s) => { s.checks.gorge!.west.min.x -= 1.8; s.checks.gorge!.west.max.x -= 1.8; }), /the gorge: faces 5\.00 m apart/);
    has(mut((_l, s) => { s.checks.gorge!.east.max.y = G.entryDeck.y + 6; }), /the gorge: the east face's top 6\.00 m/);
    has(mut((l, s) => { const w = ours(l, s).find((q) => q.tag === 'well')!; w.box = box3(Ex.min.x - 0.4, G.entryDeck.y - 0.5, 450, Ex.min.x, G.entryDeck.y + 1, 452); }), /the gorge: 1 solid\(s\) on the east face's run line/);
    has(mut((_l, s) => { s.checks.gorge!.east.max.z += 4; }), /the gorge: the east face ends at z/);
    has(mut((l, s) => { const Wg = s.checks.gorge!.west; const w = ours(l, s).find((q) => q.tag === 'well')!; w.box = box3(Wg.min.x - 1.5, G.entryDeck.y - 0.5, 450, Wg.min.x - 0.5, Wg.max.y - 7, 452); }), /standable solid\(s\) of ours beside the west face/); // (the face as built and checked — widened on the finished level; the crate's top 7 m under the face's, inside the rule's lift reach 6.65 + 0.8: the journey coder's say-so)
    has(mut((l, s) => { const k1 = l.spawns.enemies.find((e) => e.groupId === s.applied!.groups.K1)!; l.spawns.enemies.push({ ...k1, id: 9990, class: 'blade', pos: { ...k1.pos, x: k1.pos.x + 2 } }); }), /the first phantom is met in a group of 2/);
    has(mut((l, s) => { l.spawns.enemies.find((e) => e.groupId === s.applied!.groups.K2 && e.class === 'blade')!.class = 'heavy'; }), /squad K2: a heavy/);
    // (K3 is the two hidden blades alone now — the lead's ruling: its archer left; a bait archer put back in its group at the
    // old post, with the shortcuts gone, is still caught)
    has(mut((l, s) => { const b = l.spawns.enemies.find((e) => e.groupId === s.applied!.groups.K3)!; l.spawns.enemies.push({ ...b, id: 9991, class: 'archer', ambush: undefined, pos: { x: 48, y: 51, z: 424.6 } }); s.routes = s.routes.filter((r) => r.kind !== 'shortcut'); }), /the ambush's bait is reached by no route/);
  });
});

describe('the journey, leg 3: the real player', () => {
  const rig = (l: Level, at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } => {
    const sim = new Sim(structuredClone(l));
    const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw });
    sim.add(p);
    for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
    return { sim, p };
  };
  if (!loopSeeds().length) it.skip('per-seed: seeds 1–3 run in the seed-1 finished file', () => {});
  for (const seed of loopSeeds())
    it(`seed ${seed}, the road: from past A2's seal through the gates, over the stream, the waystation (its shrine), up the switchbacks to the gorge deck`, T, () => {
      const C = seed === baseSeed() ? base : composeLeg3(seed);
      const road = C.structures.checks.road;
      // (from the road's first point past A2's seal: the cut bends east round the Empress's annex)
      const route: RoutePoint[] = [];
      for (const q of road) if (q.z > 258 && q.z < G.entryDeck.z0 + 2) route.push({ x: q.x, z: q.z });
      route.push({ x: 14, z: G.entryDeck.z0 + 2 });
      const { sim, p } = rig(C.level, route[0], 0.3);
      const r = driveRoute(sim, p, route, { legTimeout: 40 });
      console.log(`JOURNEY leg 3 road seed ${seed}: ${r.legs}/${route.length - 1} legs from (${route[0].x.toFixed(1)}, ${route[0].z.toFixed(1)}), ${(r.steps * FIXED_DT).toFixed(0)} s, shrines ${r.shrines.join(',')}, failure ${r.failure}`);
      expect(r.failure).toBeNull();
      const village = C.level.checkpoints.find((c) => c.name === 'Waystation shrine')!;
      expect(r.shrines).toContain(village.id);
    });

  heavy('THE GORGE: two kicks cross 5 / 5; without the chain 0 / 30 by long jump and 0 / 30 by one wall + double jump + dash', T, () => {
    expect(pitCut(base.level), 'the pit is cut').toBe(true);
    const E = G.faces.find((f) => f.side === G.entryFace)!.box;
    const runX = E.min.x; // the entry face runs on its slot side (x 15.6)
    const lip = G.entryDeck.z1;
    const start = { x: runX - 3.5, z: lip - 6.5 };
    const wall = { from: { x: runX, z: lip - 2 }, to: { x: runX, z: E.max.z } };
    const onFar = (q: { z: number; y: number } | null) => !!q && q.z >= G.farDeck.z0 - 0.1 && q.y >= G.farDeck.y - 0.3;
    let chain = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const { sim, p } = rig(base.level, start, 0);
      const res = slotChain(sim, p, { wall, exchanges: 2, jitter: { ticks: 3, yaw: 0.1, seed } });
      console.log(`JOURNEY gorge chain ${seed}: ${res.runs.length} runs (${res.runs.map((r) => r.length.toFixed(1)).join(' / ')} m), extra ${res.extraRun}, first ground ${res.firstGround ? `(${res.firstGround.x.toFixed(1)}, ${res.firstGround.y.toFixed(2)}, ${res.firstGround.z.toFixed(1)})` : 'none'}, rise ${res.maxRise.toFixed(2)}`);
      if (onFar(res.firstGround)) chain++;
    }
    let jumps = 0;
    let oneWall = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const a = rig(base.level, { x: SLOT_X, z: lip - 4 }, 0);
      longJump(a.sim, a.p, { target: { x: SLOT_X, z: G.farDeck.z0 + 3 }, rise: G.farDeck.y - G.entryDeck.y, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (a.p.pos.z >= G.farDeck.z0 - 0.1 && a.p.pos.y >= G.farDeck.y - 0.3) jumps++;
      const b = rig(base.level, start, 0);
      const w = wallRun(b.sim, b.p, { wall, entry: 'sprint', exit: 'jumpOff', target: { x: SLOT_X, z: G.farDeck.z0 + 3 }, double: true, dash: true, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (onFar(w.firstGround) || (b.p.pos.z >= G.farDeck.z0 - 0.1 && b.p.pos.y >= G.farDeck.y - 0.3)) oneWall++;
    }
    console.log(`JOURNEY gorge: the chain ${chain}/5, long jump ${jumps}/30, one wall + double jump + dash ${oneWall}/30`);
    expect(chain).toBe(5);
    expect(jumps).toBe(0);
    expect(oneWall).toBe(0);
  });

  it('THE LESSON: one kick across the dip, 5 / 5 (in from the east bench, along the north face, onto the bench by the road)', T, () => {
    const Ls = LEG3_LESSON;
    expect(base.structures.solids.filter((q) => q.key === 'lesson-north' || q.key === 'lesson-south')).toHaveLength(2);
    const start = { x: Ls.x1 + 5, z: Ls.south - 1.2 };
    const aim = { x: Ls.x1 - 0.5, z: Ls.north - 0.5 };
    const yaw = Math.atan2(aim.x - start.x, aim.z - start.z);
    let ok = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const { sim, p } = rig(base.level, start, yaw);
      const res = slotChain(sim, p, { wall: { from: { x: Ls.x1, z: Ls.north }, to: { x: Ls.x0, z: Ls.north } }, exchanges: 1, entry: 'sprint', jitter: { ticks: 3, yaw: 0.1, seed } });
      const g = res.firstGround;
      // across: down west of the dip's floor and above it (its west rim slopes from the bench to the floor on the 2 m grid)
      const across = !!g && g.x <= Ls.dip.x0 && g.y >= Ls.dip.floor + 0.8;
      console.log(`JOURNEY lesson ${seed}: ${res.runs.length} runs (${res.runs.map((r) => r.length.toFixed(1)).join(' / ')} m), first ground ${g ? `(${g.x.toFixed(1)}, ${g.y.toFixed(2)}, ${g.z.toFixed(1)})` : 'none'} ${across ? 'ACROSS' : 'in the dip'}`);
      if (across) ok++;
    }
    expect(ok).toBe(5);
  });

  it('the gorge faces are ONE pair of solids (the structures replace the terrain\'s stand-ins; no duplicate boxes)', () => {
    const key = (b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => v.toFixed(3)).join(',');
    const seen = new Map<string, number>();
    for (const q of base.level.solids) seen.set(key(q.box), (seen.get(key(q.box)) ?? 0) + 1);
    const dup = [...seen].filter(([, n]) => n > 1);
    expect(dup.map(([k, n]) => `${k} ×${n}: ${base.level.solids.filter((q) => key(q.box) === k).map((q) => `${q.id} ${q.material}/${q.tag}`).join(' | ')}`), 'duplicate solid boxes').toEqual([]);
    // (the faces as built and checked: unwidened on the composed leg, widened on the finished level — the journey coder's say-so)
    for (const f of [base.structures.checks.gorge!.west, base.structures.checks.gorge!.east]) {
      const hits = base.level.solids.filter((q) => key(q.box) === key(f));
      expect(hits).toHaveLength(1);
      expect(hits[0].material).toBe('rock');
      expect(hits[0].tag).toBe('run-rock');
    }
  });

  heavy("the pit: a faller walks back by the bay and the ramp to the entry deck; from the pit's 46 floor and its deep end no jump reaches the far deck (30 tries each)", T, () => {
    const back = rig(base.level, { x: SLOT_X, z: 444 }, Math.PI);
    const S = LEG3_SLOT;
    const way: RoutePoint[] = [{ x: SLOT_X, z: 444 }, { x: SLOT_X, z: (S.bay.z0 + S.bay.z1) / 2 }, { x: (S.bay.x0 + S.bay.x1) / 2, z: (S.bay.z0 + S.bay.z1) / 2 }, { x: (S.ramp.x0 + S.ramp.x1) / 2, z: S.ramp.zFoot }, { x: (S.ramp.x0 + S.ramp.x1) / 2, z: S.ramp.zTop - 0.5 }, { x: SLOT_X, z: G.entryDeck.z0 + 1 }];
    const r = driveRoute(back.sim, back.p, way, { legTimeout: 30 });
    console.log(`JOURNEY gorge way back: ${r.legs}/${way.length - 1} legs, failure ${r.failure}, at (${back.p.pos.x.toFixed(1)}, ${back.p.pos.y.toFixed(2)}, ${back.p.pos.z.toFixed(1)})`);
    expect(r.failure).toBeNull();
    expect(back.p.pos.y).toBeGreaterThan(G.entryDeck.y - 0.3);
    let reached = 0;
    for (const z0 of [446, G.farDeck.z0 - 4]) {
      for (let seed = 1; seed <= 30; seed++) {
        const a = rig(base.level, { x: SLOT_X, z: z0 - (seed % 2 ? 0 : 3) }, 0);
        longJump(a.sim, a.p, { target: { x: SLOT_X, z: G.farDeck.z0 + 3 }, rise: G.farDeck.y - a.p.pos.y, standing: seed % 3 === 0, jitter: { ticks: 3, yaw: 0.1, seed } });
        if (a.p.pos.z >= G.farDeck.z0 - 0.1 && a.p.pos.y >= G.farDeck.y - 0.3) reached++;
      }
    }
    console.log(`JOURNEY gorge from the pit: ${reached}/60 reach the far deck`);
    expect(reached).toBe(0);
  });
});

describe("the journey, leg 3: the tea house's lanterns stand beside its porch (the captain's review)", () => {
  if (!loopSeeds().length) it.skip('per-seed: seeds 1–3 run in the seed-1 finished file', () => {});
  for (const seed of loopSeeds())
    it(`seed ${seed}: on the ground off the porch, each with a stone column the real player stops at`, () => {
      const C = composeLeg3(seed);
      const porch = C.level.solids.find((so) => so.tag === 'porch' && so.leg === 3 && so.box.min.x > 41 && so.box.max.x < 44 && so.box.min.z < 372 && so.box.max.z > 382)!;
      const lamps = C.level.decor.filter((d) => d.kind === 'stoneLantern' && d.leg === 3 && Math.abs(d.pos.x - 44.4) < 0.01);
      expect(lamps.length).toBe(2);
      const out: string[] = [];
      for (const d of lamps) {
        expect(d.pos.x - 0.37, 'clear of the porch').toBeGreaterThan(porch.box.max.x);
        const col = C.level.solids.find((so) => so.tag === 'lantern' && Math.hypot((so.box.min.x + so.box.max.x) / 2 - d.pos.x, (so.box.min.z + so.box.max.z) / 2 - d.pos.z) < 0.01)!;
        expect(col, 'its column').toBeTruthy();
        const sim = new Sim(structuredClone(C.level));
        const p = createPlayer({ spawn: { x: d.pos.x + 4, y: sim.physics.groundHeight(d.pos.x + 4, d.pos.z).y, z: d.pos.z }, yaw: 0 });
        sim.add(p);
        for (let k = 0; k < 40; k++) sim.step(emptyInput(), FIXED_DT);
        driveRoute(sim, p, [{ x: p.pos.x, z: p.pos.z }, { x: d.pos.x - 3, z: d.pos.z }], { legTimeout: 4 });
        out.push(`(${d.pos.x}, ${d.pos.y.toFixed(2)}, ${d.pos.z}): stopped at x ${p.pos.x.toFixed(2)} (column east face ${col.box.max.x.toFixed(2)})`);
        expect(p.pos.x, 'stopped at the column').toBeGreaterThan(col.box.max.x + 0.2);
      }
      console.log(`JOURNEY leg 3 lanterns seed ${seed}: ${out.join('; ')}`);
    }, 120_000);
});
