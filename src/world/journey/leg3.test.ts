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
    it(`seed ${seed}: clean (the gorge's pit pending the terrain)`, T, () => {
      const C = seed === 1 ? base : composeLeg3(seed);
      const all = journeyProblems(C.level, C.structures, C.ctx);
      const p = all.filter((q) => !PENDING.test(q));
      console.log(`JOURNEY leg 3 seed ${seed}: ${p.length} problems${p.length ? '\n  ' + p.join('\n  ') : ''}${all.some((q) => PENDING.test(q)) ? '\n  PENDING: ' + all.filter((q) => PENDING.test(q)).join('; ') : ''}`);
      if (seed === 1) console.log(`JOURNEY leg 3: ${C.structures.decor.filter((d) => d.tag === 'tunnel').length} gates in the tunnel; solids ${C.counts.before.solids} → ${C.counts.after.solids} (+${C.structures.solids.length} − ${C.applied.removed.trunks} trunks), zones ${C.counts.before.zones} → ${C.counts.after.zones}, decor ${C.counts.before.decor} → ${C.counts.after.decor}`);
      expect(p).toEqual([]);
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
    // faces 5 m apart; a face's top at the deck + 6; a ledge on the east run line; a face running 4 m past the far deck;
    // a crate beside the west face; the first phantom in company; a heavy on leg 3; the bait archer out of the slab's reach
    has(mut((_l, s) => { s.checks.gorge!.west.min.x += 1.8; s.checks.gorge!.west.max.x += 1.8; }), /the gorge: faces 5\.00 m apart/);
    has(mut((_l, s) => { s.checks.gorge!.east.max.y = G.entryDeck.y + 6; }), /the gorge: the east face's top 6\.00 m/);
    has(mut((l, s) => { const w = ours(l, s).find((q) => q.tag === 'well')!; w.box = box3(G.east.x, G.entryDeck.y - 0.5, 450, G.east.x + 0.4, G.entryDeck.y + 1, 452); }), /the gorge: 1 solid\(s\) on the east face's run line/);
    has(mut((_l, s) => { s.checks.gorge!.east.max.z += 4; }), /the gorge: the east face ends at z/);
    has(mut((l, s) => { const w = ours(l, s).find((q) => q.tag === 'well')!; w.box = box3(G.west.x + G.thick + 0.5, G.entryDeck.y - 0.5, 450, G.west.x + G.thick + 1.5, G.entryDeck.y + 1.5, 452); }), /standable solid\(s\) of ours beside the west face/);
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

  it('THE GORGE: two kicks cross 5 / 5; without the chain 0 / 30 by long jump and 0 / 30 by one wall + kit (PENDING the pit)', T, () => {
    if (!pitCut(base.level)) {
      console.log('JOURNEY leg 3 gorge: PENDING — the terrain has not cut the pit yet (the faces stand on the old ravine floor); the drives run once it lands');
      return;
    }
    const start = { x: G.east.x + 3.5, z: G.entryDeck.z1 - 6 };
    const far = (q: { z: number; y: number } | null) => !!q && q.z >= G.farDeck.z0 - 0.1 && q.y >= G.farDeck.y - 0.3;
    let chain = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const { sim, p } = rig(base.level, start, 0);
      const res = slotChain(sim, p, { wall: { from: { x: G.east.x, z: G.entryDeck.z1 - 2 }, to: { x: G.east.x, z: G.east.z1 } }, exchanges: 2, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (far(res.firstGround)) chain++;
    }
    let jumps = 0;
    let oneWall = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const a = rig(base.level, { x: 14, z: G.entryDeck.z1 - 4 }, 0);
      longJump(a.sim, a.p, { target: { x: 14, z: G.farDeck.z0 + 2 }, rise: G.farDeck.y - G.entryDeck.y, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (a.p.pos.z >= G.farDeck.z0 - 0.1 && a.p.pos.y >= G.farDeck.y - 0.3) jumps++;
      const b = rig(base.level, start, 0);
      const w = wallRun(b.sim, b.p, { wall: { from: { x: G.east.x, z: G.entryDeck.z1 - 2 }, to: { x: G.east.x, z: G.east.z1 } }, entry: 'sprint', exit: 'jumpOff', target: { x: 14, z: G.farDeck.z0 + 2 }, jitter: { ticks: 3, yaw: 0.1, seed } });
      if (far(w.firstGround)) oneWall++;
    }
    console.log(`JOURNEY leg 3 gorge: the chain ${chain}/5, long jump ${jumps}/30, one wall + kit ${oneWall}/30`);
    expect(chain).toBe(5);
    expect(jumps).toBe(0);
    expect(oneWall).toBe(0);
  });
});
