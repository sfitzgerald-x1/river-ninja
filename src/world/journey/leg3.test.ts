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
import { composeLeg3 } from './compose';
import { LEG3_GORGE } from './leg3';
import { LEG3_SLOT } from '../relief';
const SLOT_X = LEG3_SLOT.x;
import type { LegStructures } from './types';
import { journeyProblems } from './validate';

const T = { timeout: 600_000 };
const base = composeLeg3(1);
const PENDING = /PENDING the terrain's cut/;
const G = LEG3_GORGE;
/** The pit is cut when the ground between the faces is ≥ 4 m under the entry deck. */
const pitCut = (l: Level) => !journeyProblems(l, base.structures, base.ctx).some((p) => PENDING.test(p));

describe('the journey, leg 3: journeyProblems', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: clean, nothing pending`, T, () => {
      const C = seed === 1 ? base : composeLeg3(seed);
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
    const W = G.faces.find((f) => f.side === 'west')!.box;
    const Ex = G.faces.find((f) => f.side === 'east')!.box;
    has(mut((_l, s) => { s.checks.gorge!.west.min.x -= 1.8; s.checks.gorge!.west.max.x -= 1.8; }), /the gorge: faces 5\.00 m apart/);
    has(mut((_l, s) => { s.checks.gorge!.east.max.y = G.entryDeck.y + 6; }), /the gorge: the east face's top 6\.00 m/);
    has(mut((l, s) => { const w = ours(l, s).find((q) => q.tag === 'well')!; w.box = box3(Ex.min.x - 0.4, G.entryDeck.y - 0.5, 450, Ex.min.x, G.entryDeck.y + 1, 452); }), /the gorge: 1 solid\(s\) on the east face's run line/);
    has(mut((_l, s) => { s.checks.gorge!.east.max.z += 4; }), /the gorge: the east face ends at z/);
    has(mut((l, s) => { const w = ours(l, s).find((q) => q.tag === 'well')!; w.box = box3(W.min.x - 1.5, G.entryDeck.y - 0.5, 450, W.min.x - 0.5, G.entryDeck.y + 1.5, 452); }), /standable solid\(s\) of ours beside the west face/);
    has(mut((l, s) => { const k1 = l.spawns.enemies.find((e) => e.groupId === s.applied!.groups.K1)!; l.spawns.enemies.push({ ...k1, id: 9990, class: 'blade', pos: { ...k1.pos, x: k1.pos.x + 2 } }); }), /the first phantom is met in a group of 2/);
    has(mut((l, s) => { l.spawns.enemies.find((e) => e.groupId === s.applied!.groups.K2 && e.class === 'blade')!.class = 'heavy'; }), /squad K2: a heavy/);
    has(mut((_l, s) => { s.routes = s.routes.filter((r) => r.kind !== 'shortcut'); }), /the ambush's bait is reached by no route/);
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
  it('the road: from past A2 through the gates, over the stream, the waystation (its shrine), up the switchbacks to the gorge deck', T, () => {
    const road = base.structures.checks.road;
    const route: RoutePoint[] = [{ x: -6, z: 261 }];
    for (const q of road) if (q.z > 262 && q.z < G.entryDeck.z0 + 2) route.push({ x: q.x, z: q.z });
    route.push({ x: 14, z: G.entryDeck.z0 + 2 });
    const { sim, p } = rig(base.level, route[0], 0.3);
    const r = driveRoute(sim, p, route, { legTimeout: 40 });
    console.log(`JOURNEY leg 3 road: ${r.legs}/${route.length - 1} legs, ${(r.steps * FIXED_DT).toFixed(0)} s, shrines ${r.shrines.join(',')}, failure ${r.failure}`);
    expect(r.failure).toBeNull();
    const village = base.level.checkpoints.find((c) => c.name === 'Waystation shrine')!;
    expect(r.shrines).toContain(village.id);
  });

  it('THE GORGE: two kicks cross 5 / 5; without the chain 0 / 30 by long jump and 0 / 30 by one wall + double jump + dash', T, () => {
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

  it("the pit: a faller walks back by the bay and the ramp to the entry deck; from the pit's 46 floor and its deep end no jump reaches the far deck (30 tries each)", T, () => {
    const back = rig(base.level, { x: SLOT_X, z: 444 }, Math.PI);
    const S = LEG3_SLOT;
    const way: RoutePoint[] = [{ x: SLOT_X, z: 444 }, { x: SLOT_X, z: (S.bay.z0 + S.bay.z1) / 2 }, { x: (S.bay.x0 + S.bay.x1) / 2, z: (S.bay.z0 + S.bay.z1) / 2 }, { x: (S.ramp.x0 + S.ramp.x1) / 2, z: S.ramp.zFoot }, { x: (S.ramp.x0 + S.ramp.x1) / 2, z: S.ramp.zTop + 0.5 }, { x: SLOT_X, z: G.entryDeck.z0 + 1 }];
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
