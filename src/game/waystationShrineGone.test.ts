// THE WAYSTATION SHRINE IS GONE (id 13; the captain and the lead, 2026-12-23), and a run saved there loses nothing by it. The lead's two steps, on
// seeds 1 – 3, with the real player and save on the finished journey, in the order main.ts wires them:
//   1. THE LOAD: the save loads whole, and he stands at the Empress's exit (92), which counts as reached like 13 itself: neither heals again;
//   2. THE DEATH: he walks the square where the shrine stood, dies there, and wakes at the exit, not at the old place.
// With the switch off the shrine is back, and nothing else differs.
import { describe, expect, it } from 'vitest';
import type { GameEvents, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import type { createPlayer } from '../mechanics/player';
import { PLAYER } from '../mechanics/shared/tuning';
import { buildJourney } from '../world';
import { LANTERN_BODIES_ON } from '../world/journey/lanternBodies';
import { inShort, levelDiff } from '../world/featureOnly.testkit';
import { WAYSTATION_SHRINE_GONE } from '../world/journey/leg3';
import { BossPowers } from './bossPowers';
import { Finds } from './finds';
import { HeartTracker, enterWithHearts } from './hearts';
import { MAP_EDITIONS, carryOver, currentEdition, unseenEditions } from './mapEdition';
import rows from './mapRosters/shrines.json';
import { components } from './registry';
import { ShrineTracker, healAtShrine, previousShrinePos, reachedToday, resolveResumePose, resumeAt, resumePlayer, resumePoint, resumePointsOf, retiredTo, routeFacts } from './resume';
import { RunTracker } from './run';
import { applySaveToLevel, fortGroups, heldBattles, levelShape, parseSave, persistableKilled, provenWins, resumePoseOf, serializeSave, type RunSave } from './runSave';
import { bossExitProblems, retiredShrineProblems, type FormerPoint } from './shrineBarriers';

const T = { timeout: 600_000 };
const GONE = 13, EXIT = 92;
/** where the shrine stood */
const OLD = { x: 43.5, y: 43.1, z: 361 };
const FORMER: FormerPoint[] = (rows as unknown as [number, string, number, number, number][]).map(([id, , x, y, z]) => ({ id, pos: { x, y, z } }));
const FALL_BEAT = 2.2;
type Player = ReturnType<typeof createPlayer>;

/** `bodies`: the lanterns' bodies, which take their lanterns' numbers; off where two levels are compared */
const build = (seed: number, gone = true, bodies = true): Level => {
  const was = [WAYSTATION_SHRINE_GONE.on, LANTERN_BODIES_ON.on];
  WAYSTATION_SHRINE_GONE.on = gone;
  LANTERN_BODIES_ON.on = bodies;
  try {
    return buildJourney(seed);
  } finally {
    [WAYSTATION_SHRINE_GONE.on, LANTERN_BODIES_ON.on] = was;
  }
};
const cache = new Map<number, Level>();
const journey = (seed: number): Level => cache.get(seed) ?? cache.set(seed, build(seed)).get(seed)!;
const off = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);

/** A run whose last shrine is 13: two bosses down, five men of the road dead, a find, six hearts, its own clock and score. */
function oldSave(L: Level, seed: number): RunSave {
  const road = L.spawns.enemies.filter((e) => e.pos.z < OLD.z).map((e) => e.id);
  const killed = persistableKilled(road, fortGroups(L), new Set(), heldBattles(L, new Set())).slice(0, 5);
  return {
    v: 1, level: 'journey', seed, shrine: GONE, shrines: [1, 3, 8, 10, EXIT, GONE], pose: { ...OLD, yaw: 0.7 }, shape: levelShape(L),
    time: 754.5, kills: 12.5, deaths: 2, bosses: 2, beaten: [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }], rung: [], abilities: ['berserk', 'fire'],
    killed, counted: [...killed], spent: [], opened: [], savedAt: 0, edition: currentEdition(MAP_EDITIONS), finds: (L.finds ?? []).slice(0, 1).map((f) => f.id), startShurikens: 3, hearts: 6,
  };
}

/** A page: the stored save, loaded into its own copy of the built level. */
function page(built: Level, seed: number, stored: string) {
  const L = structuredClone(built);
  const sim = new Sim(L);
  const parsed = parseSave(stored, { level: 'journey', seed });
  expect(parsed, 'the save is read').not.toBeNull();
  const own = provenWins(parsed!, L);
  const route = routeFacts(L, sim.physics);
  const saved = carryOver(own, unseenEditions(own, MAP_EDITIONS), L, route);
  const runSpawn = { pos: { ...L.spawns.player }, yaw: L.spawns.playerYaw };
  const hidden = L.finds?.length ?? 0;
  const tracker = new ShrineTracker(resumePointsOf(L), sim.physics);
  applySaveToLevel(L, saved);
  tracker.restore(resumeAt(L, saved, route), reachedToday(L, saved.shrines), saved.beaten);
  /** his place at the last resume point; `stored`: a pose he may have there */
  const place = (stored: RunSave['pose']) => {
    const pt = resumePoint(L, tracker.last, runSpawn);
    return { pt, ...resolveResumePose(sim.physics, pt, stored, runSpawn.pos, previousShrinePos(L, pt.shrineId)) };
  };
  const start = place(tracker.last === saved.shrine ? resumePoseOf(saved, L) : null);
  L.spawns.player = start.pos;
  L.spawns.playerYaw = start.pt.yaw;
  const player = components.createPlayer(sim, L) as Player;
  const powers = new BossPowers(sim.events, () => sim.actors);
  powers.resume(saved, player);
  const run = new RunTracker(sim.events, () => player.id, () => '', () => 0, FALL_BEAT, { resumeOnDeath: true });
  run.start();
  run.restore(saved);
  const finds = Finds.of(L, saved, hidden);
  const hearts = HeartTracker.of(PLAYER.hearts, saved, () => powers.count);
  sim.events.on('maxShurikenUp', (e) => components.setShurikenMax(e.shurikenMax, e.gained));
  const spawn = (reason: GameEvents['playerSpawn']['reason']) => {
    enterWithHearts(hearts, run.uniqueKills, reason, player, sim.events);
    sim.events.emit('maxShurikenUp', { shurikenMax: finds.max, gained: false });
  };
  sim.events.on('playerRespawn', () => spawn('respawn'));
  spawn('start');
  const shrineHeals: GameEvents['heal'][] = [];
  sim.events.on('heal', (e) => { if (e.source === 'shrine') shrineHeals.push(e); });
  const lit: number[] = [];
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const steps = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      const c = sim.step(emptyInput(), FIXED_DT);
      run.step(FIXED_DT);
      const s = tracker.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, false);
      if (s) {
        lit.push(s.id);
        healAtShrine(player, sim.events);
      }
      if (run.takeResume()) resumePlayer(player, place(null).pos, c);
    }
  };
  const go = (p: { x: number; y: number; z: number }) => player.teleport({ ...p }, ctx(), 0);
  const hurt = (damage: number) => player.receiveHit({ attackerId: 0, kind: 'hazard', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, ctx());
  return { L, saved, start, player, powers, run, finds, tracker, lit, shrineHeals, steps, go, hurt };
}

describe('the Waystation shrine is gone', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: its number is unused, its entry leads to the Empress's exit and is sound, every later number stays`, T, () => {
      const L = journey(seed);
      expect(L.checkpoints.filter((c) => c.id === GONE || c.name === 'Waystation shrine')).toEqual([]);
      expect(L.checkpoints.filter((c) => c.pos.z > 246 && c.pos.z < 480).map((c) => [c.id, c.name])).toEqual([[11, 'the gates'], [12, 'the crossing'], [14, 'the gorge deck'], [15, 'Gorge shrine']]);
      // (the sakura maze retires one of its own, the Fort shrine's old number)
      expect((L.retiredShrines ?? []).filter((r) => r.id === GONE)).toEqual([{ id: GONE, to: EXIT }]);
      expect(retiredTo(L, GONE)).toBe(EXIT);
      expect(retiredShrineProblems(L, FORMER)).toEqual([]);
      expect(bossExitProblems(L)).toEqual([]);
      // the square: the marker lantern went, the waystation's three lanterns, its well and its debug start did not
      expect(L.decor.filter((d) => d.tag === 'resume-shrine' && off(d.pos, OLD) < 4)).toEqual([]);
      expect(L.decor.filter((d) => d.tag === 'village-lamp' && off(d.pos, OLD) < 25).length).toBe(3);
      expect(L.solids.filter((s) => s.tag === 'well' && s.leg === 3).length).toBe(1);
      expect(L.sections?.some((s) => s.id === 'leg3-waystation')).toBe(true);
    });

    it(`seed ${seed}: a run saved at it loads whole at the Empress's exit; he dies in the old square and wakes at the exit`, T, () => {
      const built = journey(seed), save = oldSave(built, seed);
      expect([save.killed.length, save.finds!.length], 'the save has dead and a find to keep').toEqual([5, 1]);
      const exit = built.checkpoints.find((c) => c.id === EXIT)!;
      expect(exit.name).toBe("The Dragon Empress's fall");
      expect(off(exit.pos, { x: -11, z: 246 })).toBeLessThan(0.01);
      expect(Math.abs(exit.pos.y - 30)).toBeLessThan(0.5);

      // STEP 1, THE LOAD
      const g = page(built, seed, serializeSave(save));
      expect(g.saved, 'nothing of the save is lost or changed').toMatchObject(save);
      // (old Hamlet shrine 8 now retires to 91, The Bandit King's fall, so reachedToday appends 91 right after 8)
      expect(reachedToday(g.L, [1, 3, 8, 10, EXIT, GONE])).toEqual([1, 3, 8, 91, 10, EXIT, GONE]);
      expect(reachedToday(g.L, [1, 3, 8, 10, GONE]), 'a save from before the exits').toEqual([1, 3, 8, 91, 10, GONE, EXIT]);
      expect(g.tracker.last).toBe(EXIT);
      expect(g.tracker.reached()).toEqual(expect.arrayContaining([1, 3, 8, 10, EXIT, GONE]));
      expect([g.start.source, g.start.pt.shrineId, g.start.pt.name]).toEqual(['point', EXIT, exit.name]); // (never the pose stored at 13)
      expect(off(g.player.pos, exit.pos)).toBeLessThan(1);
      expect(g.run.snapshot()).toEqual({ time: save.time, kills: save.kills, deaths: save.deaths, bosses: save.bosses, counted: [...save.counted].sort((a, b) => a - b) });
      expect(g.powers.abilities()).toEqual(save.abilities);
      expect([g.player.hp(), g.player.maxHp()]).toEqual([6, 6]);
      expect([g.player.hud().shuriken, g.player.hud().shurikenMax]).toEqual([4, 4]); // (three to begin with, and the one he found)
      const ids = new Set(g.L.spawns.enemies.map((e) => e.id));
      expect(save.killed.filter((id) => ids.has(id)), 'dead who stand again').toEqual([]);
      expect(g.L.finds?.some((f) => save.finds!.includes(f.id)), 'his find lies there again').toBe(false);
      g.steps(0.5);

      // STEP 2, THE DEATH: hurt, on the old spot: nothing lights and nothing heals him
      g.go(OLD);
      g.steps(0.2);
      g.hurt(1);
      g.steps(1);
      expect(off(g.player.pos, OLD), 'he stands where the shrine stood').toBeLessThan(1);
      expect([g.lit, g.shrineHeals, g.player.hp()]).toEqual([[], [], 5]);
      expect(resumePoint(g.L, g.tracker.last, { pos: OLD, yaw: 0 })).toMatchObject({ shrineId: EXIT, name: exit.name, pos: exit.pos });
      g.hurt(99);
      expect(g.player.alive()).toBe(false);
      g.steps(FALL_BEAT + 0.5);
      expect([g.player.alive(), g.player.hp(), g.run.snapshot().deaths]).toEqual([true, 6, save.deaths + 1]);
      expect(off(g.player.pos, exit.pos), 'he wakes at the exit').toBeLessThan(1);
      expect(off(g.player.pos, OLD)).toBeGreaterThan(100);
      expect([g.lit, g.shrineHeals]).toEqual([[], []]);

      // … and the save he then writes loads there again
      const next = page(built, seed, serializeSave({ ...g.saved, shrine: g.tracker.last, shrines: g.tracker.reached(), pose: null }));
      expect(next.tracker.last).toBe(EXIT);
      expect(off(next.player.pos, exit.pos)).toBeLessThan(1);
    });

    it(`seed ${seed}: with the switch off it stands again under its number, and nothing else differs but decor numbers`, T, () => {
      const on = build(seed, true, false), was = build(seed, false, false);
      const shrine = was.checkpoints.find((c) => c.id === GONE)!;
      expect([shrine.name, shrine.shrine]).toEqual(['Waystation shrine', true]);
      expect(off(shrine.pos, OLD)).toBeLessThan(0.01);
      expect(retiredTo(was, GONE)).toBe(GONE);
      expect(resumePoint(was, GONE, { pos: was.spawns.player, yaw: 0 }).shrineId).toBe(GONE);
      expect(inShort(levelDiff({ ...was, decor: [] }, { ...on, decor: [] }))).toEqual(['checkpoints +0 -1 ~0', 'retiredShrines +1 -0 ~0']);
      // (the decor without its numbers: what is built after the marker lantern moves up by one, and resume-shrine lanterns take their seed from the count; no save names decor)
      const bare = (l: Level) => l.decor.filter((d) => !(d.tag === 'resume-shrine' && off(d.pos, OLD) < 4)).map((d) => JSON.stringify({ ...d, id: 0, seed: d.tag === 'resume-shrine' ? 0 : d.seed }));
      const [before, now] = [bare(was), bare(on)];
      expect([was.decor.length, before.length]).toEqual([on.decor.length + 1, now.length]);
      expect(now.filter((d, i) => d !== before[i]).slice(0, 5)).toEqual([]);
    });
  }
});
