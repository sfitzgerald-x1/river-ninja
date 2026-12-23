// The user: beating a mini-boss saves the run by itself (Checkpoint.bossExit), and shrines a map update removes
// (Level.retiredShrines). The real player, powers and save, in the order main.ts wires them.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, GameEvents, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';
import { BossPowers } from './bossPowers';
import { carryOver } from './mapEdition';
import { BossFights, ShrineTracker, healAtShrine, resolveResumePose, resumePlayer, resumePoint, resumePointsOf, reachedToday, resumeAt, retiredTo, routeFacts } from './resume';
import { RunTracker } from './run';
import { applySaveToLevel, parseSave, serializeSave, type BeatenFort, type RunSave } from './runSave';
import { bossExitProblems } from './shrineBarriers';

const BEFORE: Checkpoint = { id: 4, pos: { x: 0, y: 0, z: -30 }, shrine: true, name: 'Camp shrine' };
const EXIT: Checkpoint = { id: 5, pos: { x: 0, y: 0, z: 25 }, bossExit: 1, name: 'Beyond the camp', yaw: 0 };
const NEXT: Checkpoint = { id: 6, pos: { x: 0, y: 0, z: 70 }, shrine: true, name: 'Next shrine' };
const KEY = { level: 'test', seed: 0 };
const level = (checkpoints: Checkpoint[] = [BEFORE, EXIT, NEXT], extra: Partial<Level> = {}): Level =>
  ({
    terrain: terrainFromFn(-100, -100, 1, 201, 201, () => 0),
    solids: [], zones: [], rivers: [], decor: [], pickups: [],
    bounds: box3(-100, -10, -100, 100, 60, 100),
    spawns: { player: { x: 0, y: 0, z: -60 }, playerYaw: 0, enemies: [{ id: 900, kind: 'shogun', boss: 'banditKing', pos: { x: 0, y: 0, z: 0 }, yaw: 0, groupId: 90, fortId: 1 }] },
    checkpoints: checkpoints.map((c) => ({ ...c, pos: { ...c.pos } })),
    forts: [{ id: 1, name: 'Camp', bounds: box3(-20, 0, -20, 20, 10, 20), courtyard: box3(-18, 0, -18, 18, 6, 18), entrances: [], bossSpawnId: 900 }],
    ...extra,
  }) as unknown as Level;

/** A page: built from a save (or fresh), as main.ts does. */
function page(saved: RunSave | null = null, lv = level()) {
  const runSpawn = { pos: { ...lv.spawns.player }, yaw: lv.spawns.playerYaw };
  const tracker = new ShrineTracker(resumePointsOf(lv));
  const fights = new BossFights();
  const beaten: BeatenFort[] = [];
  if (saved) {
    applySaveToLevel(lv, saved);
    for (const b of saved.beaten) { beaten.push(b); fights.defeat(b.fortId); }
    tracker.restore(resumeAt(lv, saved, routeFacts(lv, new Sim(lv).physics)), reachedToday(lv, saved.shrines), saved.beaten);
  }
  const point = () => resumePoint(lv, tracker.last, runSpawn);
  const sim = new Sim(lv);
  const start = saved ? resolveResumePose(sim.physics, point(), null, runSpawn.pos).pos : runSpawn.pos;
  const player = createPlayer({ spawn: start, yaw: 0, combat: createCombatKit().combat, autoRespawn: false });
  sim.add(player);
  player.bindEvents(sim.events);
  const powers = new BossPowers(sim.events, () => sim.actors);
  if (saved) powers.resume(saved, player);
  const run = new RunTracker(sim.events, () => player.id, () => '', () => 0, 2.2, { resumeOnDeath: true });
  run.start();
  if (saved) run.restore(saved);
  const heals: GameEvents['heal'][] = [];
  sim.events.on('heal', (e) => heals.push(e));
  sim.events.on('bossDefeated', (e) => {
    if (fights.beaten.has(e.fortId)) return;
    fights.defeat(e.fortId);
    beaten.push({ fortId: e.fortId, boss: e.boss });
    tracker.fell(e.fortId);
  });
  const step = (during?: () => void, down: string[] = []): SimContext => {
    const input = scriptedInput(down as never[]);
    const ctx = sim.step(input, FIXED_DT);
    during?.();
    powers.step(player, () => ctx);
    run.step(FIXED_DT);
    if (tracker.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, false)) healAtShrine(player, sim.events);
    if (run.takeResume()) resumePlayer(player, resolveResumePose(sim.physics, point(), null, runSpawn.pos).pos, ctx);
    return ctx;
  };
  const fall = () => sim.events.emit('bossDefeated', { enemyId: 900, fortId: 1, boss: 'banditKing' } as unknown as GameEvents['bossDefeated']);
  const hurt = (damage: number) => player.receiveHit({ attackerId: 0, kind: 'hazard', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, sim.context(scriptedInput([]), FIXED_DT));
  const save = (): RunSave => {
    const r = run.snapshot();
    return parseSave(serializeSave({ v: 1, ...KEY, shrine: tracker.last, shrines: tracker.reached(), pose: null, time: r.time, kills: r.kills, deaths: r.deaths, bosses: r.bosses, beaten: [...beaten], rung: [], abilities: powers.abilities(), killed: [], counted: r.counted, spent: [], savedAt: 0 }), KEY)!;
  };
  const go = (pos: Vec3) => player.teleport(pos, sim.context(scriptedInput([]), FIXED_DT), 0);
  const steps = (n: number) => { for (let i = 0; i < n; i++) step(); };
  return { lv, sim, player, powers, tracker, heals, step, steps, fall, hurt, save, go };
}
const near = (g: ReturnType<typeof page>, c: Checkpoint) => Math.hypot(g.player.pos.x - c.pos.x, g.player.pos.z - c.pos.z) < 1;
const whole = (g: ReturnType<typeof page>) => g.player.alive() && g.player.hp() === g.player.maxHp();
const atTheBoss = (saved: RunSave | null = null, lv = level()) => {
  const g = page(saved, lv);
  g.go({ ...BEFORE.pos });
  g.steps(3);
  g.go({ x: 0, y: 0, z: -5 });
  g.steps(3);
  return g;
};

describe('a mini-boss’s fall saves the run at his arena’s exit', () => {
  it('a reload in the very step of the fall: at the exit, with the power and full hearts', () => {
    const g = atTheBoss();
    expect(g.tracker.last).toBe(BEFORE.id);
    g.hurt(2);
    g.step(g.fall);
    expect(whole(g)).toBe(true);
    const s = g.save(); // written at the end of that step
    expect(s).toMatchObject({ shrine: EXIT.id, shrines: [BEFORE.id, EXIT.id], beaten: [{ fortId: 1, boss: 'banditKing' }] });
    const b = page(s);
    b.steps(3);
    expect([near(b, EXIT), whole(b), b.powers.abilities()]).toEqual([true, true, ['berserk']]);
  });

  it('a death in the next stretch, and one in the step of the fall itself: back at the exit', () => {
    for (const same of [false, true]) {
      const g = atTheBoss();
      g.step(() => { g.fall(); if (same) g.hurt(99); });
      if (!same) {
        g.go({ x: 0, y: 0, z: 50 });
        g.steps(3);
        g.hurt(99);
      }
      expect(g.player.alive()).toBe(false);
      g.steps(240);
      expect([near(g, EXIT), whole(g), g.powers.abilities()]).toEqual([true, true, ['berserk']]);
    }
  });

  it('it never heals: not when he walks over it before or after the fall, nor after a reload; the next shrine does', () => {
    const g = page();
    g.go({ ...EXIT.pos }); // past the arena by some other way, the boss alive
    g.steps(3);
    expect([g.tracker.last, g.tracker.reached()]).toEqual([null, []]);
    g.step(g.fall);
    const b = page(g.save());
    b.steps(3);
    b.hurt(1);
    b.go({ x: 0, y: 0, z: 40 });
    b.steps(3);
    b.go({ ...EXIT.pos });
    b.steps(3);
    expect([whole(b), b.heals]).toEqual([false, []]);
    b.go({ ...NEXT.pos });
    b.steps(3);
    expect([whole(b), b.tracker.last]).toEqual([true, NEXT.id]);
  });

  it('a save from before this rule, the boss beaten: at the exit when his last shrine lies before the arena, else where he was', () => {
    const old = (shrine: number, shrines: number[]): RunSave => ({ ...page().save(), shrine, shrines, beaten: [{ fortId: 1, boss: 'banditKing' }] });
    expect(page(old(BEFORE.id, [BEFORE.id])).tracker.last).toBe(EXIT.id);
    const on = page(old(NEXT.id, [BEFORE.id, NEXT.id]));
    expect([on.tracker.last, on.tracker.reached()]).toEqual([NEXT.id, [BEFORE.id, NEXT.id, EXIT.id]]);
    const alive: RunSave = { ...page().save(), shrine: BEFORE.id, shrines: [BEFORE.id] };
    expect(page(alive).tracker.last).toBe(BEFORE.id);
  });
});

describe('a save at a shrine that is gone', () => {
  const at = (shrine: number, beaten: BeatenFort[] = []): RunSave => ({ ...page().save(), shrine, shrines: [BEFORE.id, shrine], beaten });

  it('goes where the table says, never to the nearest, through a chain too; and neither heals again', () => {
    const far: Checkpoint = { id: 3, pos: { x: 0, y: 0, z: -60 }, shrine: true };
    const lv = () => level([far, BEFORE, EXIT], { retiredShrines: [{ id: 6, to: 7 }, { id: 7, to: 3 }] });
    const g = page(at(6), lv());
    g.steps(3);
    expect([g.tracker.last, near(g, far)]).toEqual([3, true]);
    g.hurt(1);
    g.go({ x: 0, y: 0, z: -80 });
    g.steps(3);
    g.go({ ...far.pos });
    g.steps(3);
    expect([whole(g), g.heals]).toEqual([false, []]);
  });

  it('the shrine behind an arena retired in favour of its exit; null and an unknown id mean the start of the run', () => {
    expect(page(at(6, [{ fortId: 1, boss: 'banditKing' }]), level([BEFORE, EXIT], { retiredShrines: [{ id: 6, to: 5 }] })).tracker.last).toBe(EXIT.id);
    expect(page(at(6), level([BEFORE], { retiredShrines: [{ id: 6, to: null }] })).tracker.last).toBeNull();
    expect(retiredTo(level([BEFORE]), 77)).toBeUndefined();
    expect(retiredTo(level([BEFORE], { retiredShrines: [{ id: 6, to: 7 }, { id: 7, to: 6 }] }), 6)).toBeUndefined(); // (a circle ends)
  });
});

describe('one choice of the resume point', () => {
  const two = (): Level => {
    const lv = level([BEFORE, EXIT, { ...EXIT, id: 8, bossExit: 2, pos: { x: 0, y: 0, z: 62 } }, NEXT]);
    lv.forts.push({ ...lv.forts[0], id: 2, courtyard: box3(-18, 0, 34, 18, 6, 56), bossSpawnId: 901 });
    return lv;
  };

  it('a step: the last on the route of all it reached, whatever the order; an earlier shrine is reached and heals, but does not take the exit’s place', () => {
    const g = page();
    g.hurt(1);
    g.go({ ...BEFORE.pos });
    g.step(() => g.fall()); // the boss falls (from afar, by burning ground) as he comes to the shrine
    expect([g.tracker.last, g.tracker.reached().sort(), g.save().shrine]).toEqual([EXIT.id, [BEFORE.id, EXIT.id], EXIT.id]);
    for (const order of [[1, 2], [2, 1]]) {
      const t = new ShrineTracker(resumePointsOf(two()));
      for (const f of order) t.fell(f);
      t.step({ pos: { x: 90, y: 0, z: 0 }, alive: false, grounded: true }, false); // (also in the step of his own death)
      expect([order, t.last]).toEqual([order, 8]);
    }
    // the step after: the latest reached counts again, wherever it lies
    const t = new ShrineTracker(resumePointsOf(level()));
    t.fell(1);
    t.step({ pos: { x: 90, y: 0, z: 0 }, alive: true, grounded: true }, false);
    expect(t.step({ pos: { ...BEFORE.pos }, alive: true, grounded: true }, false)?.id).toBe(BEFORE.id);
    expect(t.last).toBe(BEFORE.id);
  });

  it('a load: never an exit he has not earned, by the table or by a damaged save; he still earns it by the fall', () => {
    const lv = () => level([BEFORE, EXIT], { retiredShrines: [{ id: 6, to: 5 }] });
    const run: RunSave = { ...page().save(), shrine: 6, shrines: [BEFORE.id, 6] };
    for (const s of [run, { ...run, shrine: EXIT.id, shrines: [BEFORE.id, EXIT.id] }]) {
      const g = page(s, lv());
      expect([g.tracker.last, g.tracker.reached().includes(EXIT.id)]).toEqual([BEFORE.id, false]);
      g.step(() => g.fall());
      expect(g.tracker.last).toBe(EXIT.id);
    }
    expect(page({ ...run, shrines: [6] }, lv()).tracker.last).toBeNull(); // nothing else reached: the start
    expect(page({ ...run, beaten: [{ fortId: 1, boss: 'banditKing' }] }, lv()).tracker.last).toBe(EXIT.id);
  });

  it('with and without a big update since: the same point, also where the table says the start', () => {
    const route = { standable: () => true, pastBoss: () => false }, news = [{ edition: 2, news: '', changed: {} }];
    for (const [table, beaten, want] of [
      [[{ id: 6, to: null }], [], null], [[{ id: 6, to: 7 }, { id: 7, to: null }], [], null], [[{ id: 6, to: 5 }], [], BEFORE.id],
      [[{ id: 6, to: 5 }], [{ fortId: 1 }], EXIT.id], [[], [], BEFORE.id], [[{ id: 6, to: 4 }], [], BEFORE.id],
    ] as const) {
      const lv = level([BEFORE, EXIT], { retiredShrines: [...table] });
      const s: RunSave = { ...page().save(), shrine: 6, shrines: [BEFORE.id, 6], beaten: [...beaten] };
      expect([resumeAt(lv, s, route), carryOver(s, news, lv, route).shrine], JSON.stringify(table)).toEqual([want, want]);
    }
  });

  it('a plain reload, "Continue", and the reload after it: one choice, never past a living boss, and nothing moves him afterwards (Sol)', () => {
    const news = [{ edition: 2, news: '', changed: {} }], one = { fortId: 1, boss: 'banditKing' as const }, other = { fortId: 2, boss: 'dragonEmpress' as const };
    const EXIT2 = 8, PAST2 = NEXT.id;
    const lv = (table: { id: number; to: number | null }[] = []) => {
      const l = two();
      l.retiredShrines = table;
      l.spawns.enemies.push({ id: 901, kind: 'shogun', boss: 'dragonEmpress', pos: { x: 0, y: 0, z: 45 }, yaw: 0, groupId: 91, fortId: 2 });
      return l;
    };
    const base = page().save();
    for (const [what, s, table, want] of [
      // an unknown last shrine, and one reached once that lies past a living boss
      ['unknown shrine', { shrine: 77, shrines: [BEFORE.id, PAST2, 77], beaten: [] }, [], BEFORE.id],
      ['his own shrine past a living boss', { shrine: PAST2, shrines: [BEFORE.id, PAST2], beaten: [] }, [], BEFORE.id],
      // boss 2 beaten before exits existed, boss 1 alive: not to exit 2
      ['boss 2 beaten, boss 1 alive', { shrine: BEFORE.id, shrines: [BEFORE.id], beaten: [other] }, [], BEFORE.id],
      ['both beaten before exits existed', { shrine: BEFORE.id, shrines: [BEFORE.id], beaten: [one, other] }, [], EXIT2],
      ['boss 1 beaten before exits existed, no shrine yet', { shrine: null, shrines: [], beaten: [one] }, [], EXIT.id],
      // the table says the start: no exit takes its place
      ['the start by the table', { shrine: 77, shrines: [77], beaten: [one] }, [{ id: 77, to: null }], null],
      // an exit he has known and left for an earlier shrine: he stays there
      ['back at an earlier shrine', { shrine: BEFORE.id, shrines: [EXIT.id, BEFORE.id], beaten: [one] }, [], BEFORE.id],
    ] as const) {
      const run = { ...base, ...s, shrines: [...s.shrines], beaten: [...s.beaten] } as RunSave;
      const plain = page(run, lv([...table]));
      expect(plain.tracker.last, `${what}: reload`).toBe(want);
      expect(page(plain.save(), lv([...table])).tracker.last, `${what}: reloaded again`).toBe(want);
      const l = lv([...table]);
      const carried = carryOver(run, news, l, routeFacts(l, new Sim(l).physics));
      expect(carried.shrine, `${what}: Continue`).toBe(want);
      const on = page(carried, lv([...table]));
      expect(on.tracker.last, `${what}: Continue, then boot`).toBe(want);
      expect(page(on.save(), lv([...table])).tracker.last, `${what}: and reloaded`).toBe(want);
    }
  });

  it('a man who joined a fort after he was killed: with its boss alive he stands again, with the boss beaten he is gone; he never counts twice', () => {
    const lv = () => { const l = level(); l.spawns.enemies.push({ id: 119, kind: 'ninja', pos: { x: 5, y: 0, z: 5 }, yaw: 0, groupId: 13, fortId: 1 }, { id: 200, kind: 'ninja', pos: { x: 9, y: 0, z: 60 }, yaw: 0, groupId: 20 }); return l; };
    const old = (beaten: BeatenFort[]): RunSave => ({ ...page().save(), killed: [119, 200], counted: [119, 200], beaten });
    const alive = lv();
    applySaveToLevel(alive, old([]));
    expect(alive.spawns.enemies.map((e) => e.id)).toEqual([900, 119]);
    const beaten = lv();
    applySaveToLevel(beaten, old([{ fortId: 1, boss: 'banditKing' }]));
    expect(beaten.spawns.enemies.map((e) => e.id)).toEqual([]);
    expect(page(old([]), lv()).save().counted).toEqual([119, 200]);
  });

  it('what stands for a retired shrine counts as reached, also when it was not his last', () => {
    expect(reachedToday(level([BEFORE, NEXT], { retiredShrines: [{ id: 70, to: 4 }, { id: 71, to: null }] }), [70, 71, 6])).toEqual([70, 4, 71, 6]);
  });
});

describe('the level check for exits', () => {
  const problems = (exit: Partial<Checkpoint>, extra: Partial<Level> = {}) => bossExitProblems(level([BEFORE, { ...EXIT, ...exit }, NEXT], extra));

  it('a sound exit passes; each fault is named', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ bossExit: 3 }).join()).toContain('no fort 3');
    expect(problems({ pos: { x: 0, y: 0, z: 10 } })).toEqual([]); // in his own arena
    expect(problems({ pos: { x: 0, y: 0, z: -40 } }).join()).toContain('neither in fort 1');
    expect(problems({}, { forts: [...level().forts, { ...level().forts[0], id: 2, courtyard: box3(-9, 0, 22, 9, 6, 40), bossSpawnId: -1 }] }).join()).toContain("in fort 2's arena");
    expect(problems({ shrine: true }).join()).toContain('a shrine too');
    expect(problems({}, { solids: [{ id: 1, box: box3(-4, 0, 21, 4, 3, 29), material: 'stone' }] as Level['solids'] }).join()).toContain('no valid resume pose');
    expect(bossExitProblems(level([EXIT, { ...EXIT, id: 8 }])).join()).toContain('another exit');
    const later = { ...level().forts[0], id: 2, courtyard: box3(-18, 0, 34, 18, 6, 56), bossSpawnId: -1 };
    expect(problems({ pos: { x: 0, y: 0, z: 60 } }, { forts: [...level().forts, later] }).join()).toContain("beyond fort 2's arena");
    expect(bossExitProblems(level([EXIT, BEFORE, NEXT])).join()).toContain('wrong side of resume point 4');
    expect(bossExitProblems(level([BEFORE, NEXT, EXIT])).join()).toContain('wrong side of resume point 6');
    expect(bossExitProblems(level(undefined, { retiredShrines: [{ id: 70, to: 71 }, { id: 71, to: null }] }))).toEqual([]); // a chain may end at the start
  });

  it('a door’s swing, an enemy who sees it, a boss who is no mini-boss, a bad table', () => {
    const lv = level();
    lv.forts[0].gateLeaves = [{ hinge: { x: 1.5, y: 0, z: 25 }, width: 2, height: 4, openYaw: 0, shutYaw: 1 }];
    expect(bossExitProblems(lv).join()).toContain('in the swing');
    const seen = level();
    const foe = (id: number, z: number, extra: object = {}) => ({ id, kind: 'ninja' as const, pos: { x: 0, y: 0, z }, yaw: 0, groupId: 7, ...extra });
    seen.spawns.enemies.push(foe(100, 48), foe(101, 50), foe(102, 60, { class: 'bandit' }), foe(103, 62, { class: 'bandit' }), foe(107, 68, { class: 'archer' }), foe(108, 70, { class: 'archer' }), foe(104, 30, { groupId: 90 }), foe(105, 70, { ambush: { at: { x: 0, y: 0, z: 30 }, radius: 2 } }));
    // 23 m; 25 m; a bandit sees 18 m: 35 m; 37 m; an archer: 43 m; 45 m; the boss's own man; an ambush
    expect(bossExitProblems(seen).map((p) => p.match(/(enemy|ambusher) \d+/)?.[0])).toEqual(['enemy 100', 'enemy 102', 'enemy 107', 'ambusher 105']);
    const shogun = level();
    shogun.spawns.enemies[0].boss = undefined;
    expect(bossExitProblems(shogun).join()).toContain('no mini-boss');
    expect(bossExitProblems(level(undefined, { retiredShrines: [{ id: 4, to: 5 }, { id: 70, to: 71 }] }))).toEqual(['retired resume point 4 is still in the level', 'retired resume point 70: its line ends at no resume point']);
  });
});
