// THE THIN JOURNEY (step S, the lead's conditions i–iv): `buildJourney(seed)` on seeds 1–3 — leg 1 (the King's fort)
// built and valid, the journey coder's leg 2 passing its own rules, leg 3 built with nothing spawning past the Empress's
// CLOSED court, the court walled with its gate shut, the level marked a preview, the checkpoints in route order; and the
// REAL player driven from the start to A2's shut gate (my route to the pond crossing's end, the journey coder's leg 2
// route with its long jump over the cliff road's gap).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { longJump } from '../../mechanics/player/jumpkit';
import { driveRoute } from '../../poc/world/routeDriver';
import { journeyProblems } from '../journey/validate';
import { buildJourney, JOURNEY_CUT, JOURNEY_NAME, JOURNEY_PARTS } from './journey';
import { ASCENT_ROUTE } from './route';
import { ascentOrder, fortProblems, teachingHeavyProblems } from './validate';

const T = { timeout: 1_200_000 };

describe('the thin journey (preview)', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: every leg's own debug start survives the assembly (\`?at=\` on the journey)`, T, () => {
      const l = buildJourney(seed);
      const P = JOURNEY_PARTS.get(l)!;
      const declared = P.legs.flatMap((s) => s.sections.map((q) => q.id));
      expect(declared.length).toBeGreaterThan(0);
      const have = new Set((l.sections ?? []).map((q) => q.id));
      expect(declared.filter((id) => !have.has(id))).toEqual([]);
    });
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: leg 1 valid, leg 2 clean, the Empress live, leg 3 quiet past the Ronin's closed court, a preview`, T, () => {
      const l = buildJourney(seed);
      const phys = new PhysicsWorld(l);
      expect(l.name).toBe(JOURNEY_NAME);
      expect((l as Level & { preview?: boolean }).preview).toBe(true);
      expect(l.forts.map((f) => f.id)).toEqual([1, 2, 3, 4]);
      // the Shogun's hall: a SEAL-ONLY FORT too (the skeleton: leg 4 and his temple stand to look at, nothing of him spawned)
      expect(l.forts.find((f) => f.id === 4)!.bossSpawnId).toBe(-1);
      // the Ronin's court: a SEAL-ONLY FORT (no boss, no gate, its door = seal[0]: the captain's chapter end)
      const f3 = l.forts.find((f) => f.id === 3)!;
      expect(f3.bossSpawnId).toBe(-1);
      expect(f3.gate).toBeUndefined();
      expect(fortProblems(l, phys)).toEqual([]);
      expect(teachingHeavyProblems(l, phys)).toEqual([]);
      // the order check (seals 1, 2 and 3: the King's fort's, the Empress's back gate, the Ronin's shell's exit): nothing past one without passing it
      const o = ascentOrder(l);
      expect(o.problems).toEqual([]);
      expect(o.stages.every((q) => q.reached === null)).toBe(true);
      const P = JOURNEY_PARTS.get(l)!;
      expect(journeyProblems(l, P.legs[0], P.ctx)).toEqual([]);
      // leg 3 stands built, its squads held back past the closed court (by design): only those findings
      const leg3 = journeyProblems(l, P.legs[1], P.ctx).filter((p) => !/^squad \w+: 0 of its \d+ members on the level$/.test(p) && !/no archer on/.test(p));
      expect(leg3).toEqual([]);
      // leg 4 stands built beyond the Ronin's sealed court, its squads held back: only those findings, and the frozen lake's
      // basin (PENDING the terrain coder's basin; the journey coder's own validator names it so)
      const leg4 = journeyProblems(l, P.legs[2], P.ctx).filter((p) => !/^squad \w+: 0 of its \d+ members on the level$/.test(p) && !/no archer on/.test(p) && !/PENDING the terrain's basin/.test(p));
      expect(leg4).toEqual([]);
      // the Ronin's closed court: its gate shut under a gatehouse, nothing alive beyond it; the King and the Empress the only bosses
      const gate = { box: f3.seal![0] };
      expect(l.solids.some((s) => s.tag === 'gatehouse-lintel' && s.box.min.z <= gate.box.max.z + 0.5 && s.box.max.z >= gate.box.min.z - 0.5)).toBe(true);
      expect(l.spawns.enemies.filter((e) => e.pos.z > gate.box.min.z)).toEqual([]);
      expect(l.spawns.enemies.filter((e) => e.boss).map((e) => e.boss)).toEqual(['banditKing', 'dragonEmpress']);
      // the checkpoints in route order: ids 1 … n, mine first (south of the cut)
      expect(l.checkpoints.map((c) => c.id)).toEqual(l.checkpoints.map((_, i) => i + 1));
      const k = l.checkpoints.findIndex((c) => c.pos.z >= JOURNEY_CUT);
      expect(l.checkpoints.slice(0, k).every((c) => c.pos.z < JOURNEY_CUT)).toBe(true);
      expect(l.checkpoints.filter((c) => c.shrine).map((c) => c.name)).toEqual(['Sakura shrine', 'Fort shrine', 'Hamlet shrine', 'Spur shrine', 'Waystation shrine', 'Gorge shrine', 'Village shrine', 'Temple walk shrine']);
      console.log(`journey seed ${seed}: ${l.solids.length} solids, ${l.decor.length} decor, ${l.spawns.enemies.length} enemies; checkpoints ${l.checkpoints.map((c) => `${c.id}${c.shrine ? `:${c.name}` : ''}`).join(' ')}`);
    });

  it('the REAL player from the start to the Empress\'s front gate (seed 1): the fort, the pond, the forest, the gap, the spur', T, () => {
    const l = buildJourney(1);
    const P = JOURNEY_PARTS.get(l)!;
    const G = P.legs[0].checks.gap!;
    const sim = new Sim(l);
    const player = createPlayer({ spawn: l.spawns.player, yaw: l.spawns.playerYaw });
    sim.add(player);
    // my route to the pond crossing's end (the ascent's, which the journey keeps exactly there)
    const end = ASCENT_ROUTE.findIndex((q) => q.z >= JOURNEY_CUT - 0.6);
    const mine = ASCENT_ROUTE.slice(0, end < 0 ? ASCENT_ROUTE.length : end);
    const r0 = driveRoute(sim, player, mine, { legTimeout: 30 });
    console.log(`journey drive, mine: ${r0.legs}/${mine.length - 1} legs, ${(r0.steps * FIXED_DT).toFixed(0)} s, failure ${r0.failure}`);
    expect(r0.failure).toBeNull();
    // the journey's leg 2: from the forest gate along its road to the gap's near deck
    const road = P.legs[0].checks.road;
    const before = [{ x: player.pos.x, z: player.pos.z }, { x: -29.5, z: -10 }, ...road.filter((p) => p.z > -10 && p.z < G.south.min.z - 1).map((p) => ({ x: p.x, z: p.z }))];
    const cx = (G.south.min.x + G.south.max.x) / 2;
    before.push({ x: cx, z: G.south.min.z + 0.5 }, { x: cx, z: G.south.max.z - 4 });
    const r1 = driveRoute(sim, player, before, { legTimeout: 30 });
    console.log(`journey drive, leg 2 to the gap: ${r1.legs}/${before.length - 1} legs, failure ${r1.failure}`);
    expect(r1.failure).toBeNull();
    const j = longJump(sim, player, { target: { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 }, rise: 0, onto: 'solid' });
    console.log(`journey drive, the gap: landed (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)}) standing ${j.standing}`);
    expect(player.pos.z).toBeGreaterThan(G.north.min.z - 0.1);
    // on to the court: the spur, the court approach, the bridge — to 1.5 m before the shut gate
    const gate = { box: l.forts.find((f) => f.id === 2)!.gate! };
    const gx = (gate.box.min.x + gate.box.max.x) / 2;
    const after = [{ x: player.pos.x, z: player.pos.z }, ...road.filter((p) => p.z > G.north.max.z && p.z < gate.box.min.z - 2).map((p) => ({ x: p.x, z: p.z })), { x: gx, z: gate.box.min.z - 1.5 }];
    const r2 = driveRoute(sim, player, after, { legTimeout: 30 });
    console.log(`journey drive, on to the shut gate: ${r2.legs}/${after.length - 1} legs, failure ${r2.failure}; at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)}); shrines ${[...r0.shrines, ...r1.shrines, ...r2.shrines].join(',')}`);
    expect(r2.failure).toBeNull();
    expect(Math.hypot(player.pos.x - gx, player.pos.z - (gate.box.min.z - 1.5))).toBeLessThan(2);
  });
});
