// THE THIN JOURNEY (step S, the lead's conditions i–iv): `buildJourney(seed)` on seeds 1–3 — leg 1 (the King's fort)
// built and valid, the journey coder's leg 2 passing its own rules, leg 3 built with nothing spawning past the Empress's
// CLOSED court, the court walled with its gate shut, the level marked a preview, the checkpoints in route order; and the
// REAL player driven from the start to A2's shut gate (my route to the pond crossing's end, the journey coder's leg 2
// route with its long jump over the cliff road's gap).
import { STABLES_ON } from '../journey/stables';
import { courtStands } from '../journey/palace/courtData';
import { PALACE_SHRINES, shrinesOf } from '../journey/palace/shrines';
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { longJump } from '../../mechanics/player/jumpkit';
import { roninPostProblems } from '../../mechanics/wanderer/placement';
import { driveRoute } from '../../poc/world/routeDriver';
import { SAKURA_MAZE } from '../journey/sakuraMaze';
import { journeyProblems } from '../journey/validate';
import { duplicateIds } from '../validate';
import { CLOSURE_OPTS } from './closure';
import { buildJourney, JOURNEY_CUT, JOURNEY_NAME, JOURNEY_PARTS } from './journey';
import { besidesTheOldLeg } from '../journey/gardenLeg.testkit';
import { ASCENT_ROUTE } from './route';
import { throughSakura } from '../journey/sakuraRoute.testkit';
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
    it(`seed ${seed}: leg 1 valid, legs 2–4 clean, all four bosses live (the Shogun's hall the run's end), a preview`, T, () => {
      const l = buildJourney(seed);
      const phys = new PhysicsWorld(l);
      expect(l.name).toBe(JOURNEY_NAME);
      expect((l as Level & { preview?: boolean }).preview).toBe(true);
      expect(l.forts.map((f) => f.id)).toEqual([1, 2, 3, 4]);
      // the Ronin's court LIVE (HEAD 2): his boss, his door (`gate`, shut on engagement) and his barrier (`wards`), his exit seal
      const f3 = l.forts.find((f) => f.id === 3)!;
      expect(l.spawns.enemies.find((e) => e.id === f3.bossSpawnId)?.boss).toBe('hollowRonin');
      expect(f3.gate).toBeTruthy();
      expect(((f3 as { wards?: unknown[] }).wards ?? []).length).toBeGreaterThanOrEqual(4);
      expect(f3.seal?.length).toBe(1);
      const f4 = l.forts.find((f) => f.id === 4)!;
      expect(fortProblems(l, phys)).toEqual([]);
      expect(teachingHeavyProblems(l, phys)).toEqual([]);
      // (the ronin's posts: asked here too, the finished journey never goes through the whole of `validateLevel`)
      expect(roninPostProblems(l, phys)).toEqual([]);
      expect(duplicateIds(l)).toEqual([]); // (the barred gates' numbers too: a saved run knows its open gates by them)
      // the order check (seals 1, 2 and 3: the King's fort's, the Empress's back gate, the Ronin's exit): nothing past one without passing it
      // (judged without the tops that shed him, with the sakura maze: by default this search stands on them and hops past the King's shut seal, where nobody can stand.
      //  The full proof is arenaRecords.test.ts', on the same seeds: seals 2 and 3 by the stricter default, seal 1 with touches counted. `[]`: past the cache, so this
      //  milder answer never stands in for a strict one. It comes out with `slideTops`, when the newer search is on main: World Construction, df484038)
      const was = CLOSURE_OPTS.slideTops;
      let o: ReturnType<typeof ascentOrder>;
      CLOSURE_OPTS.slideTops = 'none';
      try { o = ascentOrder(l, []); } finally { CLOSURE_OPTS.slideTops = was; }
      expect(o.problems).toEqual([]);
      expect(o.stages.every((q) => q.reached === null)).toBe(true);
      const P = JOURNEY_PARTS.get(l)!;
      expect(journeyProblems(l, P.legs[0], P.ctx)).toEqual([]);
      // legs 3 and 4 stand built and LIVE
      expect(journeyProblems(l, P.legs[1], P.ctx)).toEqual([]);
      expect(besidesTheOldLeg(l, journeyProblems(l, P.legs[2], P.ctx))).toEqual([]);
      // (it lets nothing else through: the same words about another archer, another tree, another shrine stay)
      const others = ['archer 3012: on a perch no roof line or route of ours reaches', 'species: a pine of ours at (1.00, 700.00) (the leg is bamboo only)', 'shrine Sanmon shrine: no checkpoint'];
      expect(besidesTheOldLeg(l, others)).toEqual(others);
      // the Shogun's hall LIVE (HEAD 3): his boss, his doors (`gate`, shut on engagement); no seal — he is the last
      expect(l.spawns.enemies.find((e) => e.id === f4.bossSpawnId)?.boss).toBe('shogun');
      expect(f4.gate).toBeTruthy();
      expect(f4.seal ?? []).toEqual([]);
      expect(l.spawns.enemies.filter((e) => e.boss).map((e) => e.boss)).toEqual(['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun']);
      // the checkpoints in route order: ids 1 … n without 13 (the Waystation shrine's, gone: `Level.retiredShrines`), mine first (south of the cut); the palace's four shrines stand in route order
      // with fresh ids past the last (saves store shrine ids); the three exits (`Checkpoint.bossExit`) stand among them with fixed
      // ids of their own: journey/bossExits.ts
      // (with the Garden of the Four Seasons two are gone: the Terrace's, 24, leads back to the garden gate, the Temple walk's, 21, on to the forecourt)
      const garden = courtStands(l);
      const fresh = new Set(PALACE_SHRINES.map((s) => s.name));
      const walked = l.checkpoints.filter((c) => c.bossExit === undefined);
      const old = walked.filter((c) => !fresh.has(c.name ?? ''));
      // (the Fort shrine behind the sakura maze's gate has a number of its own; its old one leads back before the maze)
      const { was: gone, fort, to: back } = SAKURA_MAZE.shrineIds;
      expect(old.map((c) => c.id)).toEqual(old.map((_, i) => (i + 1 === gone ? fort : i + 1 === 8 ? 94 : i + 1 < 13 ? i + 1 : i + 2)));
      expect([...(l.retiredShrines ?? [])].sort((a, b) => a.id - b.id)).toEqual([{ id: gone, to: back }, { id: 8, to: 91 }, { id: 13, to: 92 }, ...(garden ? [{ id: 21, to: 25 }, { id: 24, to: 23 }] : [])]);
      expect(walked.filter((c) => fresh.has(c.name ?? '')).map((c) => c.id)).toEqual(garden ? [22, 23, 25] : PALACE_SHRINES.map((_, i) => old.length + 2 + i));
      expect(l.checkpoints.filter((c) => c.bossExit !== undefined).map((c) => [c.id, c.bossExit])).toEqual([[91, 1], [92, 2], [93, 3]]);
      const k = l.checkpoints.findIndex((c) => c.pos.z >= JOURNEY_CUT);
      expect(l.checkpoints.slice(0, k).every((c) => c.pos.z < JOURNEY_CUT)).toBe(true);
      expect(l.checkpoints.filter((c) => c.shrine).map((c) => c.name)).toEqual(['Sakura shrine', 'Fort shrine', 'Village gate shrine', 'Spur shrine', 'Gorge shrine', STABLES_ON.on ? 'Stables shrine' : 'Village shrine', ...shrinesOf(l).map((s) => s.name), ...(garden ? [] : ['Temple walk shrine'])]);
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
    const mine = throughSakura(ASCENT_ROUTE.slice(0, end < 0 ? ASCENT_ROUTE.length : end)); // (with the sakura maze on: along its trail)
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
