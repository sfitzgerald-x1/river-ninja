// The game's side of a heart battle (battles.ts): won or lost, its well, the save, the line. The real player, blades and runner on a
// small level with one battle of three, in the game's order (main.ts). Its ground is x −30 … 30, z 0 … 40; he comes from z < 0.
import { describe, expect, it, vi } from 'vitest';
import type { Action, Actor, Battle, EnemySpawn, GameEvents, HudView, InputState, Level, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, Input, scriptedInput } from '../core/input';
import { box3, boxCenter, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import type { Player } from '../mechanics/player';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { inFrame } from '../mechanics/shared/perception';
import { PLAYER } from '../mechanics/shared/tuning';
import { DRINK_ALERT_M, DRINK_S, DRINK_STILL_M, HeartBattles, LID_S, marked, WELL_M } from './battles';
import mainText from './main.ts?raw';
import { Finds } from './finds';
import { HEARTS_MAX, HeartTracker, enterWithHearts } from './hearts';
import { components } from './registry';
import { ShrineTracker, dropInFlightProjectiles, resolveResumePose, resumePlayer, resumePoint, resumePointsOf } from './resume';
import { RunTracker } from './run';
import { applySaveToLevel, fortGroups, parseSave, provenWins, serializeSave, type BeatenFort, type RunSave } from './runSave';
import { pointOf, resetWorld, takeWorldPoint } from './worldReset';

const KEY = { level: 'ascent', seed: 3 };
const G = 78;
const v = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const SPAWN = v(0, -100), SHRINE = v(0, -60), OUT = v(0, -15), IN = v(0, 5), WELL = v(0, 30), BY_WELL = v(0, 28);
const POSTS: Record<number, Vec3> = { 781: v(0, 12), 782: v(-24, 14), 783: v(24, 14) };
const THREE = [781, 782, 783];
const GROUND = [box3(-30, 0, 0, 30, 0, 40)];
const foe = (id: number, groupId: number, pos: Vec3, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos: { ...pos }, yaw: 0, groupId, ...extra });
const HEART: Battle = { groupId: G, gap: 0.4, ground: GROUND, well: WELL };
const makeLevel = (battle: Partial<Battle> = {}, extra: Partial<Level> = {}, member: Partial<EnemySpawn> = {}): Level =>
  ({
    terrain: terrainFromFn(-150, -150, 2, 151, 151, () => 0),
    solids: [], zones: [], rivers: [], decor: [], forts: [], pickups: [],
    checkpoints: [{ id: 1, pos: { ...SHRINE }, shrine: true, yaw: 0, name: 'Test shrine' }],
    bounds: box3(-150, -20, -150, 150, 60, 150),
    spawns: { player: { ...SPAWN }, playerYaw: 0, enemies: [...THREE.map((id) => foe(id, G, POSTS[id], member)), foe(201, 20, v(100, 100))] },
    battles: [{ ...HEART, ...battle }],
    ...extra,
  }) as unknown as Level;
/** The same level without its battle: three ordinary blades. */
const plainLevel = (): Level => {
  const l = makeLevel();
  delete l.battles;
  return l;
};
const stored = (o: Partial<RunSave> = {}): string =>
  serializeSave({ v: 1, ...KEY, shrine: null, shrines: [], pose: null, time: 90, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, ...o });
const holdV = (...more: Action[]) => scriptedInput(['drink', ...more]);

type Foe = Actor & { groupId?: number; notice(ctx: SimContext, at: Vec3, reason: 'group'): void };
const HEARD = ['wellOpened', 'wellDrunk', 'heal', 'maxHealthUp'] as const;
const AGAIN = ['battleReset', { groupId: G, posts: THREE.map((id) => POSTS[id]) }];

/** One page of the game: from the stored save on. (The registry has one combat kit: use a page only until the next is made.) */
function page(from: string | null = null, level = makeLevel(), killsGive = true) {
  const parsed = parseSave(from, KEY), saved = parsed && provenWins(parsed, level);
  if (from) expect(saved, 'the save loads').not.toBeNull();
  const sim = new Sim(level);
  const beaten: BeatenFort[] = [...(saved?.beaten ?? [])], beatenIds = new Set(beaten.map((b) => b.fortId));
  const groups = fortGroups(level), runSpawn = { pos: { ...level.spawns.player }, yaw: 0 };
  const shrines = new ShrineTracker(resumePointsOf(level), sim.physics);
  /** Members whom no start over brings back. */
  const lost = new Set<number>();
  const battles = new HeartBattles(level, saved, { sim, spawn: (s) => components.spawnSome(sim, level, s.filter((e) => !lost.has(e.id))) });
  let point = pointOf(saved, battles.held);
  if (saved) {
    applySaveToLevel(level, saved);
    shrines.restore(saved.shrine, saved.shrines, saved.beaten);
    level.spawns.player = resolveResumePose(sim.physics, resumePoint(level, shrines.last, runSpawn), null, runSpawn.pos).pos;
  }
  const player = components.createPlayer(sim, level) as Player;
  const finds = Finds.of(level, saved, 0);
  components.spawnEnemies(sim, level);
  prepareNav(sim.physics);
  const spawns = level.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } }));
  const run = new RunTracker(sim.events, () => player.id, () => '', () => 0, 2.2, { resumeOnDeath: true });
  const hearts = HeartTracker.of(PLAYER.hearts, saved, () => 0, { wells: () => battles.hearts, killsGive });
  const killed = new Set(point.killed);
  sim.events.on('hit', (e) => {
    if (!e.killed || e.attackerId !== player.id) return;
    if (e.targetId < 10_000) killed.add(e.targetId);
    const up = hearts.onKills(run.uniqueKills);
    if (up) sim.events.emit('maxHealthUp', up);
  });
  const said: [string, unknown][] = [];
  for (const type of [...HEARD, 'battleReset'] as const) sim.events.on(type, (e: unknown) => said.push([type, e]));
  let spawnT = 0, disk = from;
  const spawn = (reason: GameEvents['playerSpawn']['reason']) => {
    if (reason === 'start') {
      run.start();
      if (saved) run.restore(saved);
    }
    spawnT = 0.85;
    sim.events.emit('playerSpawn', { pos: { ...player.pos }, yaw: 0, reason, duration: spawnT });
    enterWithHearts(hearts, run.uniqueKills, reason, player, sim.events);
  };
  sim.events.on('playerRespawn', () => spawn('respawn'));
  const ctx = (input: InputState = emptyInput()): SimContext => sim.context(input, FIXED_DT);
  const snapshot = (): string =>
    stored({ ...run.snapshot(), shrine: shrines.last, shrines: shrines.reached(), beaten: [...beaten], killed: [...point.killed], ...finds.saved(), ...battles.saved(), ...hearts.saved() });
  const resume = () => {
    const back = resetWorld<SimContext, Actor>(sim, point, spawns, groups, beatenIds, [], ctx(), {
      forget: () => { forgetSquads(sim.physics); forgetWhites(sim.physics); dropInFlightProjectiles(sim); battles.rewind(); },
      shut: () => [], refill: () => [], settle: () => undefined,
      spawn: (s) => components.spawnSome(sim, level, s),
    }, battles.held);
    components.forgetKills(back);
    killed.clear();
    for (const id of point.killed) killed.add(id);
    resumePlayer(player, resolveResumePose(sim.physics, resumePoint(level, shrines.last, runSpawn), null, runSpawn.pos).pos, ctx());
  };
  const step = (input: InputState = emptyInput()) => {
    let due = false, si = input;
    if (spawnT > 0 || run.falling) {
      spawnT = Math.max(0, spawnT - FIXED_DT);
      si = { ...emptyInput(), cameraPos: input.cameraPos, aimDir: input.aimDir, fovY: input.fovY, aspect: input.aspect };
    }
    sim.step(si, FIXED_DT);
    if (battles.any && battles.step(sim.context(si, FIXED_DT))) due = true;
    if (battles.any && battles.drink(player, input, FIXED_DT, spawnT <= 0 && !run.falling, () => hearts.grown(run.uniqueKills, 'well') ?? hearts.sync(run.uniqueKills))) due = true;
    run.step(FIXED_DT);
    const reached = shrines.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, false);
    if (run.takeResume()) resume();
    if (reached) {
      point = takeWorldPoint(sim.actors, killed, groups, beatenIds, [], [], battles.held);
      due = true;
    }
    if (due) disk = snapshot();
  };
  /** He stays whole meanwhile: what the blades do to him is not the matter here. */
  const wait = (seconds: number, input?: InputState) => { for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) { player.heal(99); step(input); } };
  const put = (p: Vec3) => player.teleport(p, ctx(), 0);
  const go = (p: Vec3) => { put(p); step(); };
  const enemy = (id: number) => sim.actors.find((a) => a.id === id) as Foe | undefined;
  /** His blade, from where he stands: from outside the ground it would not reach them. */
  const kill = (...ids: number[]) => { for (const id of ids) expect(deliverHit(ctx(), enemy(id)!, makeHit(player, enemy(id)!, { kind: 'swipe', damage: 9999, knockback: 0 })).killed, `${id} falls`).toBe(true); };
  const fall = () => {
    player.health.invuln = 0;
    player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: v(0, 0), pos: { ...player.pos }, heavy: false }, ctx());
    expect(player.alive()).toBe(false);
  };
  /** The death beat, the world going back, and he out of the ink again. */
  const beat = () => { wait(2.3); expect(player.alive()).toBe(true); wait(1); };
  const living = () => sim.actors.filter((a) => a.faction === 'enemy' && a.id < 1000 && a.hp() > 0).map((a) => a.id).sort((a, b) => a - b);
  const whole = () => THREE.map((id) => { const a = enemy(id); return !!a && a.hp() === a.maxHp() && a.awareness() === 'unaware' && Math.hypot(a.pos.x - POSTS[id].x, a.pos.z - POSTS[id].z) < 0.5; });
  /** A boss, as far as anybody asks him: that he lives, and whether he is in his fight. */
  const king = { on: false };
  const addKing = () => sim.add({
    id: 9001, kind: 'shogun', faction: 'enemy', groupId: 99, pos: v(-100, 100), vel: v(0, 0), yaw: 0, notice: () => undefined, alive: () => true, hp: () => 50, maxHp: () => 50, awareness: () => 'unaware',
    update: () => undefined, bounds: () => box3(-101, 0, 99, -99, 2, 101), view: () => enemy(201)!.view(), receiveHit: () => ({ applied: false, damage: 0, killed: false }),
    bossInfo: () => ({ name: 'K', fortId: 1, engaged: king.on, phase: 1, boss: 'banditKing' }),
  } as unknown as Actor);
  spawn('start');
  wait(1);
  return {
    sim, level, player, battles, finds, run, step, wait, put, go, enemy, kill, fall, beat, living, whole, king, addKing, ctx, snapshot, lost,
    /** He leaves the game alive: no body, no fall. */
    vanish: (id: number) => void sim.actors.splice(sim.actors.indexOf(enemy(id)!), 1),
    disk: () => JSON.parse(disk!) as RunSave, state: () => battles.list()[0].state, line: () => battles.line(player, null),
    /** What was said of these types, as [type, payload]. */
    said: (...types: string[]) => said.filter(([t]) => types.includes(t)), hush: () => void (said.length = 0),
    hp: () => [player.hp(), player.maxHp()],
    /** A boss is beaten (his stand-in falls by `kill`). */
    beaten: (fortId: number, boss: BeatenFort['boss']) => { beatenIds.add(fortId); beaten.push({ fortId, boss }); },
    die: () => { fall(); beat(); },
  };
}
type Page = ReturnType<typeof page>;
const winIt = (p: Page) => { p.go(IN); p.kill(...THREE); p.step(); expect(p.state()).toBe('won'); };
const OPENED = ['wellOpened', { groupId: G, pos: WELL }];

describe('won', () => {
  it('all three fall: the well opens in the step the last one does, saved in that step, and said once', { timeout: 60_000 }, () => {
    const p = page();
    p.go(IN);
    p.kill(781);
    p.wait(0.2);
    p.kill(782);
    p.wait(0.2);
    expect([p.state(), p.said('wellOpened')]).toEqual(['fighting', []]);
    p.kill(783);
    p.step();
    expect([p.state(), p.said('wellOpened'), p.disk().battles, p.disk().wells]).toEqual(['won', [OPENED], [G], undefined]);
    p.wait(2);
    expect(p.said('wellOpened')).toEqual([OPENED]);
  });

  it('the last two in one step: the same, once', { timeout: 60_000 }, () => {
    const p = page();
    p.go(IN);
    p.kill(781);
    p.wait(0.2);
    p.kill(782, 783);
    p.step();
    expect([p.state(), p.disk().battles]).toEqual(['won', [G]]);
    p.wait(2);
    expect(p.said('wellOpened')).toEqual([OPENED]);
  });

  it('then dead before the next shrine: they stay dead, the well stays open, and a reload agrees', { timeout: 60_000 }, () => {
    const p = page();
    winIt(p);
    p.die();
    expect([p.living(), p.state(), p.said('wellOpened').length]).toEqual([[201], 'won', 1]);
    const q = page(p.snapshot());
    expect([q.living(), q.state(), q.said('wellOpened')]).toEqual([[201], 'won', []]);
  });

  it('one of them dies by a kill zone, not by his hand: won all the same, and after a death and in a loaded save none of them is back', { timeout: 60_000 }, () => {
    const p = page();
    p.go(IN);
    p.kill(781, 783);
    const last = p.enemy(782)!;
    last.receiveHit({ attackerId: 0, kind: 'hazard', damage: 9999, knockback: v(0, 0), pos: { ...last.pos }, heavy: false }, p.ctx());
    expect(last.hp()).toBe(0);
    p.step();
    expect([p.state(), p.disk().battles]).toEqual(['won', [G]]);
    p.die();
    expect(p.living()).toEqual([201]);
    const q = page(p.snapshot());
    expect([q.living(), q.state()], 'the battle is there after the load, and won').toEqual([[201], 'won']);
  });

  it('built in the game’s order it knows a battle won in the save; built after the save was applied it says so in the console', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const save = parseSave(stored({ battles: [G], killed: THREE }), KEY)!;
      const build = (first: boolean) => {
        const level = makeLevel(), sim = new Sim(level);
        if (!first) applySaveToLevel(level, save);
        const b = new HeartBattles(level, save, { sim, spawn: () => undefined });
        if (first) applySaveToLevel(level, save);
        return b.list().map((r) => r.state);
      };
      expect([build(true), errors.mock.calls.length]).toEqual([['won'], 0]);
      build(false);
      expect(errors.mock.calls.length).toBe(1);
    } finally {
      errors.mockRestore();
    }
  });

  it('a battle without a well: won and saved, and nothing said of one', { timeout: 60_000 }, () => {
    const p = page(null, makeLevel({ well: undefined }));
    winIt(p);
    expect([p.disk().battles, p.said('wellOpened'), p.battles.wellsFound]).toEqual([[G], [], null]);
  });
});

describe('not won', () => {
  it('he dies in the step in which the last one falls: all three are back, and it can be won afterwards', { timeout: 60_000 }, () => {
    const p = page();
    p.go(IN);
    p.kill(781, 782);
    p.wait(0.2);
    p.kill(783);
    p.fall();
    p.step();
    expect([p.state(), p.battles.saved(), p.said('wellOpened')]).toEqual(['fighting', {}, []]);
    p.beat();
    expect([p.living(), p.whole(), p.state()]).toEqual([[201, ...THREE], [true, true, true], 'waiting']);
    winIt(p);
    expect([p.said('wellOpened'), p.disk().battles]).toEqual([[OPENED], [G]]);
  });

  it('two down, a shrine reached meanwhile, then he dies, or reloads: all three are back, and no save named one as dead', { timeout: 60_000 }, () => {
    const p = page();
    p.go(IN);
    p.kill(781, 782);
    p.wait(0.2);
    p.go(SHRINE);
    expect([p.disk().shrine, p.disk().killed, p.disk().counted]).toEqual([1, [], [781, 782]]);
    const reload = p.snapshot();
    p.die();
    expect([p.living(), p.whole(), p.state(), p.disk().killed]).toEqual([[201, ...THREE], [true, true, true], 'waiting', []]);
    const q = page(reload);
    expect([q.living(), q.whole(), q.state(), q.line()]).toEqual([[201, ...THREE], [true, true, true], 'waiting', null]);
    q.go(BY_WELL);
    expect(q.line()?.says).toEqual({ kind: 'well', left: 3 });
    expect(q.line()?.living.map((m) => m.id), 'each of its guardians is marked').toEqual(THREE);
  });

  it('the marks at a shut well: leaders before the ranks, then the nearest, four at most; one in ambush only as the last', () => {
    const at = (id: number, x: number, ninjaClass?: string, more: { ambush?: boolean; presence?: number } = {}) =>
      ({ id, pos: { x, y: 0, z: 0 }, alive: () => true, hp: () => 10, inAmbush: () => !!more.ambush, view: () => ({ ninjaClass, presence: more.presence ?? 1 }) }) as unknown as Actor;
    const from = { x: 0, y: 25, z: 0 }, ids = (...left: Actor[]) => marked(left, from).map((a) => a.id);
    const squad = [at(1, 2), at(2, 3, 'archer'), at(3, 4), at(4, 5, 'archer'), at(5, 6)];
    expect(ids(...squad, at(9, 60, 'sorceress')), 'she is far below, and marked before the nearer ranks').toEqual([1, 2, 3, 9]);
    expect(ids(at(9, 60, 'sorceress'))).toEqual([9]);
    expect(ids(at(6, 1, 'phantom', { ambush: true }), at(1, 2))).toEqual([1]);
    expect(ids(at(6, 1, 'phantom', { ambush: true }))).toEqual([6]);
    expect(ids(at(7, 1, 'wanderer', { presence: 0 })), 'nobody is there to be marked').toEqual([]);
  });

  it('a reset by 10 s outside: all back and whole, no second heal in the same life; after a death it heals again', { timeout: 120_000 }, () => {
    const p = page();
    const healed = () => p.said('heal').length;
    /** From behind, unseen: 781 looks the other way, and the others stand far off. */
    const stealthKill = () => {
      p.player.health.hp = 2;
      p.put(v(0, POSTS[781].z - 1.8));
      for (let i = 0; i < 15; i++) p.step(scriptedInput(['sneak']));
      p.step(scriptedInput(['sneak'], ['attack']));
      for (let i = 0; i < 120; i++) p.step(scriptedInput(['sneak']));
      expect(p.enemy(781)!.hp(), 'he falls').toBe(0);
    };
    stealthKill();
    expect(healed()).toBe(1);
    p.go(OUT);
    p.wait(10.2);
    expect([p.living(), p.whole(), p.state(), p.said('battleReset')]).toEqual([[201, ...THREE], [true, true, true], 'waiting', [AGAIN]]);
    stealthKill();
    expect([healed(), p.run.uniqueKills]).toEqual([1, 1]);
    p.die();
    expect(p.said('battleReset'), 'not after his death').toEqual([AGAIN]);
    stealthKill();
    expect([healed(), p.run.uniqueKills]).toEqual([2, 1]);
  });

  it('a boss’s fight begins, however far off: it starts over and sleeps, then can be fought and won', { timeout: 60_000 }, () => {
    const p = page();
    p.addKing();
    p.go(IN);
    p.kill(781);
    p.wait(0.2);
    p.king.on = true;
    p.step();
    expect([p.state(), p.living().filter((id) => id !== 201), p.said('battleReset')]).toEqual(['asleep', THREE, [AGAIN]]);
    p.king.on = false;
    p.wait(3.2);
    expect(p.state()).not.toBe('asleep');
    winIt(p);
  });

  it('a member gone from the game alive: told once while he stays away, the well says it waits, one error in the console; then all are back', { timeout: 120_000 }, () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const p = page(), signs = () => p.said('battleReset');
      const says = () => { p.go(BY_WELL); return p.line()?.says; };
      p.go(BY_WELL);
      p.lost.add(782);
      p.vanish(782);
      p.wait(2.5);
      expect([signs(), errors.mock.calls.length], 'not at once').toEqual([[], 0]);
      p.wait(1);
      expect([signs(), errors.mock.calls.length]).toEqual([[AGAIN], 1]);
      expect(says()).toEqual({ kind: 'wellWaits' });
      p.wait(7);
      expect([signs(), p.enemy(782), says()], 'tried again meanwhile, and not told').toEqual([[AGAIN], undefined, { kind: 'wellWaits' }]);
      p.lost.clear();
      p.wait(3.5);
      expect([signs(), p.living()], 'he is back').toEqual([[AGAIN], [201, ...THREE]]);
      expect(says()).toEqual({ kind: 'well', left: 3 });
      p.vanish(783);
      p.wait(3.5);
      expect([signs(), p.living()], 'another time: told again, the error is not').toEqual([[AGAIN, AGAIN], [201, ...THREE]]);
      expect(errors.mock.calls.length).toBe(1);
      winIt(p);
      p.wait(LID_S);
      expect(says()).toEqual({ kind: 'wellOpen', drinking: 0 });
    } finally {
      errors.mockRestore();
    }
  });

  it('he dies in a boss’s fight beside it and comes back in the very step it would wake in: it does wake', { timeout: 60_000 }, () => {
    const p = page();
    p.addKing();
    p.king.on = true;
    p.wait(0.1);
    expect(p.state()).toBe('asleep');
    p.king.on = false;
    p.wait(2.9);
    for (let i = 0; i < 20 && p.state() === 'asleep'; i++) { p.battles.rewind(); p.step(); } // (a rewind before each step until it wakes)
    expect(p.state()).toBe('waiting');
    winIt(p); // (its ground is awake too: his blows land)
  });

  it('a battle without a ground: its members only take turns; who is dead at a save point stays dead after a death and a load, and nothing starts over', { timeout: 120_000 }, () => {
    const make = () => makeLevel({ ground: undefined, well: undefined });
    const p = page(null, make());
    p.go(IN);
    p.kill(781);
    p.go(SHRINE);
    expect([p.disk().killed, p.disk().battles]).toEqual([[781], undefined]);
    p.kill(782);
    p.die();
    p.wait(5);
    expect(p.living(), 'he who fell after the save point stands again').toEqual([201, 782, 783]);
    const q = page(p.snapshot(), make());
    q.wait(5);
    expect([q.living(), q.state(), q.said('battleReset'), p.said('battleReset')]).toEqual([[201, 782, 783], 'waiting', [], []]);
    q.kill(782, 783);
    q.step();
    expect([q.battles.saved(), q.battles.any]).toEqual([{}, true]);
  });

  it('its wisps go with the members, are never saved, and the next attempt has its own', { timeout: 60_000 }, () => {
    const p = page(null, makeLevel({ wisps: { from: v(0, 20) } }));
    const wisps = () => p.sim.actors.filter((a) => a.id >= 10_000 && (a as Foe).groupId === G).length;
    p.go(IN);
    p.kill(781);
    p.wait(1);
    expect(wisps()).toBeGreaterThan(0);
    p.go(OUT);
    let left = -1;
    for (let i = 0; i < 700 && left < 0; i++) { p.wait(FIXED_DT); if (p.state() === 'waiting') left = wisps(); }
    expect([left, p.living()]).toEqual([0, [201, ...THREE]]);
    p.go(IN);
    p.kill(781);
    p.wait(1);
    expect(wisps()).toBeGreaterThan(0);
    p.die();
    expect([wisps(), p.living()]).toEqual([0, [201, ...THREE]]);
  });
});

describe('the screen as it is', () => {
  // A battle that opens lets only one begin whom he sees. All three are held beside him: in a wide picture, but not on an upright phone.
  const AT = v(0, 20);
  const look = (aspect: number): InputState => ({ ...emptyInput(), cameraPos: v(0, 16, 2.2), aimDir: { x: 0, y: 0, z: 1 }, fovY: Math.PI / 3, aspect });
  const PHONE = 0.46, WIDE = 16 / 9;
  /** For each attack begun as it opens: was the attacker inside an upright phone's picture? */
  const begun = (aspect: number): boolean[] => {
    const level = makeLevel({ opening: { quiet: 0.3, alone: 8 } });
    const beside: Record<number, Vec3> = { 781: v(-1.6, 20), 782: v(1.6, 20), 783: v(1.6, 19) };
    for (const e of level.spawns.enemies) if (beside[e.id]) Object.assign(e, { pos: beside[e.id], yaw: beside[e.id].x < 0 ? Math.PI / 2 : -Math.PI / 2 });
    const p = page(null, level), out: boolean[] = [];
    p.sim.events.on('enemyTelegraph', (e) => out.push(inFrame(look(PHONE), boxCenter(p.enemy(e.enemyId)!.bounds()), 1.1)));
    p.put(AT);
    for (const id of THREE) p.enemy(id)!.notice(p.ctx(), { ...AT }, 'group');
    for (let i = 0; i < 6 / FIXED_DT; i++) {
      p.player.heal(99);
      Object.assign(p.player.pos, AT);
      for (const id of THREE) Object.assign(p.enemy(id)!.pos, beside[id]);
      p.step(look(aspect));
    }
    expect(p.state()).toBe('fighting');
    return out;
  };
  it('on a narrow, upright phone nobody outside the picture begins an attack that he begins on a wide screen', { timeout: 60_000 }, () => {
    expect(begun(WIDE), 'on the wide screen one does').toContain(false);
    expect(begun(PHONE)).not.toContain(false);
  });
});

describe('a battle inside the first boss’s fort', () => {
  /** A blade stands in for the King (900) and one for his guard (901); the battle's three stand on his ground and name his fort. */
  const camp = (): Level => {
    const l = makeLevel({}, {}, { fortId: 1 }), whole = box3(-40, -1, -5, 40, 10, 60);
    l.forts = [{ id: 1, name: 'Camp', bounds: whole, courtyard: whole, entrances: [], bossSpawnId: 900, seal: [box3(-2, 0, 60, 2, 4, 61)] }];
    l.spawns.enemies.push(foe(900, 50, v(-70, -90), { boss: 'banditKing', fortId: 1 }), foe(901, 50, v(-74, -90), { fortId: 1 }));
    return l;
  };
  it('beating him removes none of them and counts none as dead: after a death, and in a loaded save', { timeout: 60_000 }, () => {
    const p = page(null, camp());
    p.go(SHRINE);
    p.kill(900);
    p.beaten(1, 'banditKing');
    p.wait(0.2);
    expect(p.living()).toEqual([201, ...THREE, 901]);
    p.die();
    expect(p.living(), 'his guard goes with him').toEqual([201, ...THREE]);
    const q = page(p.snapshot(), camp());
    expect([q.living(), q.whole(), q.state()]).toEqual([[201, ...THREE], [true, true, true], 'waiting']);
    winIt(q);
  });
  it('won before him: they stay dead while he and his guard come back', { timeout: 60_000 }, () => {
    const p = page(null, camp());
    winIt(p);
    p.die();
    expect(p.living()).toEqual([201, 900, 901]);
    expect(page(p.snapshot(), camp()).living()).toEqual([201, 900, 901]);
  });
});

describe('the well through a run', () => {
  const START = PLAYER.hearts.start;
  it('a reload after the win: nobody of them there, the well open; he drinks: one heart more, full, in the right order', { timeout: 60_000 }, () => {
    const won = page();
    winIt(won);
    const p = page(won.snapshot());
    expect([p.living(), p.battles.list()]).toEqual([[201], [{ groupId: G, state: 'won', outside: 0 }]]);
    p.go(BY_WELL);
    expect(p.line()).toMatchObject({ says: { kind: 'wellOpen', drinking: 0 }, gateId: G, living: [], open: false });
    p.player.health.hp = 1;
    p.hush();
    for (let i = 0; i < DRINK_S / FIXED_DT + 1; i++) p.step(holdV());
    expect(p.said(...HEARD)).toEqual([
      ['maxHealthUp', { maxHp: START + 1, kills: 3, nextAt: 10, prevAt: 0, gained: true, source: 'well' }],
      ['heal', { amount: START - 1, source: 'well' }], // (the new heart came filled)
      ['wellDrunk', { groupId: G, pos: WELL, maxHp: START + 1 }],
    ]);
    expect([p.hp(), p.disk().wells, p.line(), p.battles.list()]).toEqual([[START + 1, START + 1], [G], null, [{ groupId: G, state: 'won', outside: 0, drunk: true }]]);
    // it is no save point: after a death he is at the start again, and the heart is still his
    p.die();
    expect([p.hp(), p.disk().shrine, p.player.pos.z < -90]).toEqual([[START + 1, START + 1], null, true]);
    // after a reload the well is empty, full hearts, and nothing is said
    const q = page(p.snapshot());
    expect([q.hp(), q.said('heal', 'wellDrunk', 'wellOpened'), q.said('maxHealthUp').map(([, e]) => (e as { gained: boolean }).gained)]).toEqual([[START + 1, START + 1], [], [false]]);
    q.go(BY_WELL);
    q.wait(2, holdV());
    expect([q.said('wellDrunk'), q.line(), q.hp(), q.battles.wellsFound]).toEqual([[], null, [START + 1, START + 1], 1]);
  });

  it('one battle won, the other half won, then he dies, or reloads: the other is whole and its well locked; what he won stays, drunk or not', { timeout: 120_000 }, () => {
    const G2 = 79, IN2 = v(90, 5), BY_WELL2 = v(90, 28);
    const two = (): Level => {
      const l = makeLevel();
      l.battles!.push({ ...HEART, groupId: G2, ground: [box3(60, 0, 0, 120, 0, 40)], well: v(90, 30) });
      l.spawns.enemies.push(foe(791, G2, v(90, 12)), foe(792, G2, v(80, 14)));
      return l;
    };
    for (const drank of [true, false]) {
      const has = drank ? START + 1 : START;
      const check = (q: Page, how: string) => {
        expect([q.living(), q.battles.list().map((b) => [b.groupId, b.state, !!b.drunk]), q.hp()], how).toEqual([[201, 791, 792], [[G, 'won', drank], [G2, 'waiting', false]], [has, has]]);
        expect(JSON.parse(q.snapshot()), how).toMatchObject({ battles: [G], killed: [], ...(drank ? { wells: [G] } : {}) });
        q.go(BY_WELL);
        expect(q.line()?.says ?? null, how).toEqual(drank ? null : { kind: 'wellOpen', drinking: 0 });
        q.go(BY_WELL2);
        expect(q.line()?.says, how).toEqual({ kind: 'well', left: 2 });
      };
      const p = page(null, two());
      winIt(p);
      p.go(BY_WELL);
      if (drank) p.wait(LID_S + DRINK_S + 0.1, holdV());
      p.go(IN2);
      p.kill(791);
      p.wait(0.2);
      expect(p.battles.list()[1].state).toBe('fighting');
      const saved = p.snapshot();
      p.die();
      check(p, 'after a death');
      check(page(saved, two()), 'after a reload');
    }
  });

  it('won beside it with V held: no drink and no line before the lid is down; then he drinks without letting go. After a load it is down', { timeout: 60_000 }, () => {
    const p = page(), LID = Math.round(LID_S / FIXED_DT), lid = () => p.battles.list()[0].opening, hold = (steps: number) => { for (let i = 0; i < steps; i++) p.step(holdV()); };
    p.go(BY_WELL);
    p.kill(...THREE);
    hold(1);
    expect([p.state(), lid(), p.line(), p.disk().battles]).toEqual(['won', 0, null, [G]]);
    expect(page(JSON.stringify(p.disk())).battles.list(), 'a reload just then').toEqual([{ groupId: G, state: 'won', outside: 0 }]);
    hold(LID / 2);
    expect(lid()).toBeCloseTo(0.5);
    hold(LID / 2 - 1);
    expect([lid()! < 1, p.line(), p.said('wellDrunk')]).toEqual([true, null, []]);
    hold(1);
    expect([lid(), p.line()?.says]).toEqual([undefined, { kind: 'wellOpen', drinking: expect.closeTo(1 / FULL) }]);
    hold(FULL - 2);
    expect(p.said('wellDrunk')).toEqual([]);
    hold(1);
    expect(p.said('wellDrunk').length).toBe(1);
  });

  // main.ts itself, by its text: no test runs it, and `page` above only copies its order.
  it('main.ts: every frame the wells are told how they stand before the light and the world are drawn', () => {
    const at = (what: string) => { expect(mainText.split(what).length, what).toBe(2); return mainText.indexOf(what); };
    const told = Math.max(at('world.setBattles?.('), at('vfx?.setBattles?.('));
    expect([told < at('vfx?.update('), told < at('world.update(')]).toEqual([true, true]);
  });
  it('main.ts: the battles are built before the save takes out the dead; a win and a drink are saved in their step; the button is asked', () => {
    const at = (what: string) => { expect(mainText.split(what).length, what).toBe(2); return mainText.indexOf(what); };
    expect(at('new HeartBattles(')).toBeLessThan(at('applySaveToLevel(level, saved)'));
    expect(at('sim.step(si, stepDt)')).toBeLessThan(at('battles.step(sim.context(si, stepDt))) saveDue = true;'));
    expect(at('battles.step(')).toBeLessThan(at('battles.drink('));
    expect(mainText).toMatch(/battles\.drink\([^\n]*, touch\.takeDrinkTap\(\)\)\) \{\s*saveDue = true;/);
  });

  it('at full health: one heart more and no `heal`', { timeout: 60_000 }, () => {
    const p = page(stored({ battles: [G] }));
    p.go(BY_WELL);
    p.hush();
    p.wait(DRINK_S + 0.1, holdV());
    expect([p.said(...HEARD).map(([t]) => t), p.hp()]).toEqual([['maxHealthUp', 'wellDrunk'], [START + 1, START + 1]]);
  });

  it('a hit he takes and a step he makes break it off; it begins anew', { timeout: 60_000 }, () => {
    const p = page(stored({ battles: [G] }));
    const most = DRINK_S - 0.1;
    p.go(BY_WELL);
    p.wait(most, holdV());
    p.player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 1, knockback: v(0, 0), pos: { ...p.player.pos }, heavy: false }, p.ctx());
    p.wait(most, holdV());
    expect(p.said('wellDrunk'), 'the hit').toEqual([]);
    p.step(holdV('back'));
    p.wait(most, holdV());
    expect(p.said('wellDrunk'), 'the stick').toEqual([]);
    p.wait(1, holdV());
    expect(p.said('wellDrunk').length).toBe(1);
  });

  it('kills on: the win’s last kill is his sixtieth and gives the seventh heart, the well the eighth; the same after a death and a reload (the captain)', { timeout: 60_000 }, () => {
    let p = page(stored({ counted: Array.from({ length: 57 }, (_, i) => 300 + i) }));
    expect(p.hp()).toEqual([6, 6]);
    winIt(p);
    expect(p.player.maxHp()).toBe(7);
    p.go(BY_WELL);
    p.hush();
    p.wait(LID_S + DRINK_S + 0.1, holdV());
    expect(p.said('maxHealthUp', 'wellDrunk')).toEqual([
      ['maxHealthUp', { maxHp: HEARTS_MAX, kills: 60, nextAt: null, prevAt: 60, gained: true, source: 'well' }],
      ['wellDrunk', { groupId: G, pos: WELL, maxHp: HEARTS_MAX }],
    ]);
    expect(p.hp()).toEqual([8, 8]);
    p.die();
    expect(p.hp()).toEqual([8, 8]);
    expect(p.disk()).toMatchObject({ hearts: 7, wells: [G] });
    p = page(p.snapshot());
    expect(p.hp()).toEqual([8, 8]);
  });

  it('kills off: a new run has only its wells, an old one keeps its six; the same after a death and a reload', { timeout: 60_000 }, () => {
    for (const [counted, base] of [[null, START], [30, 6]] as const) {
      const ids = Array.from({ length: counted ?? 0 }, (_, i) => 300 + i);
      let p = page(counted === null ? null : stored({ counted: ids }), makeLevel(), false);
      expect(p.hp()).toEqual([base, base]);
      winIt(p);
      p.go(BY_WELL);
      p.wait(LID_S + DRINK_S + 0.1, holdV());
      expect(p.player.maxHp()).toBe(base + 1);
      p.die();
      expect(p.hp()).toEqual([base + 1, base + 1]);
      expect(p.disk()).toMatchObject({ hearts: base, wells: [G] });
      p = page(p.snapshot(), makeLevel(), false);
      expect(p.hp()).toEqual([base + 1, base + 1]);
    }
  });
});

describe('old and new saves', () => {
  it('one from before the battle was in the map, its people named as dead: they stand, none is won, and the next save names none', { timeout: 60_000 }, () => {
    const p = page(stored({ killed: [201, 781, 782], counted: [201, 781, 782] }));
    expect([p.living(), p.state(), p.battles.saved()]).toEqual([THREE, 'waiting', {}]);
    expect(JSON.parse(p.snapshot())).toMatchObject({ killed: [201], counted: [201, 781, 782] });
  });
  it('one with wells, on a map without battles: they count, stay in the save and touch nothing', { timeout: 60_000 }, () => {
    const p = page(stored({ battles: [G, 90], wells: [90], hearts: 5 }), plainLevel());
    expect([p.living(), p.battles.any, p.battles.list(), p.player.maxHp()]).toEqual([[201, ...THREE], false, [], 6]);
    expect(JSON.parse(p.snapshot())).toMatchObject({ battles: [G, 90], wells: [90], hearts: 5 });
  });
  it('a level without battles: neither `battles` nor `wells` in the save, no list, no count, nothing to ask', { timeout: 60_000 }, () => {
    const p = page(null, plainLevel());
    p.go(IN);
    p.kill(781);
    p.go(SHRINE);
    expect([p.battles.any, p.battles.list(), p.finds.secrets(p.battles.wellsFound), p.battles.mourning(781)]).toEqual([false, [], [], undefined]);
    for (const key of ['battles', 'wells']) expect(p.disk()).not.toHaveProperty(key);
    expect(p.disk().killed, 'an ordinary enemy').toEqual([781]);
  });
});

// ------------------------------------------------------------------ the well alone, with a stand-in for him
function rig(o: { wells?: Vec3[]; won?: number[]; solids?: Solid[]; extra?: Partial<Level>; hearts?: number } = {}) {
  const level = makeLevel({}, { solids: o.solids ?? [], ...o.extra });
  level.battles = (o.wells ?? [WELL]).map((well, i) => ({ ...HEART, groupId: G + i, well }));
  const sim = new Sim(level), said: string[] = [];
  const battles = new HeartBattles(level, { battles: o.won ?? level.battles.map((b) => b.groupId) }, { sim, spawn: () => undefined });
  const hearts = new HeartTracker(PLAYER.hearts, { least: o.hearts, wells: () => battles.hearts });
  for (const type of HEARD) sim.events.on(type, (e: unknown) => said.push(type === 'maxHealthUp' ? `${(e as { gained: boolean }).gained}` : type));
  const him = { pos: { ...BY_WELL }, up: true, grounded: true, hp: 4 };
  const body = {
    pos: him.pos, alive: () => him.up, hp: () => him.hp, maxHp: () => 4, heal: () => 0, view: () => ({ grounded: him.grounded }),
    bounds: () => box3(him.pos.x - 0.35, him.pos.y, him.pos.z - 0.35, him.pos.x + 0.35, him.pos.y + 1.7, him.pos.z + 0.35),
  } as unknown as Parameters<HeartBattles['drink']>[0];
  /** `steps` with this input, a tap in the first of them if asked (true: at the first well); how many wells he emptied. */
  const drink = (steps: number, input: InputState = holdV(), free = true, tap: number | boolean = false) => {
    let n = 0;
    for (let i = 0; i < steps; i++) if (battles.drink(body, input, FIXED_DT, free, () => hearts.grown(0, 'well') ?? hearts.sync(0), i || tap === false ? null : tap === true ? G : tap)) n++;
    return n;
  };
  const near = (metres: number, hp = 1, awareness = 'alert') => sim.actors.push({ id: 900, faction: 'enemy', pos: v(him.pos.x + metres, him.pos.z), hp: () => hp, awareness: () => awareness } as unknown as Actor);
  const line = (gate: HudView['keepers'] = null) => battles.line(body, gate);
  return { battles, sim, him, drink, near, line, said, hearts };
}
const FULL = Math.round(DRINK_S / FIXED_DT);

describe('drinking', () => {
  it('a whole second, not a step less; once', () => {
    const r = rig();
    expect([r.drink(FULL - 1), r.drink(1), r.said]).toEqual([0, 1, ['true', 'wellDrunk']]);
    r.drink(1, emptyInput());
    expect([r.drink(3 * FULL), r.battles.saved()]).toEqual([0, { battles: [G], wells: [G] }]);
  });

  it('what breaks it off costs nothing, and it begins anew: letting go, the stick, moving off, a hit', () => {
    const breaks: Record<string, (r: ReturnType<typeof rig>) => void> = {
      'letting go': (r) => void r.drink(1, emptyInput()),
      'the stick': (r) => void r.drink(1, holdV('left')),
      'moving off': (r) => void (r.him.pos.x += DRINK_STILL_M + 0.01),
      'a hit': (r) => r.sim.events.emit('playerDamaged', { hp: 3, maxHp: 4, amount: 1 }),
      'out of his own will': (r) => void r.drink(1, holdV(), false),
    };
    for (const [name, happens] of Object.entries(breaks)) {
      const r = rig();
      r.drink(FULL - 2);
      happens(r);
      expect([r.drink(FULL - 1), r.said], name).toEqual([0, []]);
      expect(r.drink(2), `${name}: then he drinks`).toBe(1);
    }
    const r = rig(); // (a small shift is none)
    r.drink(FULL - 2);
    r.him.pos.x += DRINK_STILL_M - 0.01;
    expect(r.drink(2)).toBe(1);
  });

  it('one tap on a touch screen: he drinks by himself, a whole second; a second tap meanwhile changes nothing', () => {
    const r = rig(), tap = (steps: number) => r.drink(steps, emptyInput(), true, true), wait = (steps: number) => r.drink(steps, emptyInput());
    expect([tap(1), wait(FULL - 3), tap(1), wait(1), r.said]).toEqual([0, 0, 0, 1, ['true', 'wellDrunk']]);
    expect([tap(2 * FULL), r.battles.saved().wells], 'it is empty').toEqual([0, [G]]);
  });

  it('a tap: whatever breaks it off ends it for good, also in the step of the tap itself; only another tap begins it again', () => {
    type Rig = ReturnType<typeof rig>;
    const press = (a: Action): InputState => { const i = emptyInput(); i.pressed[a] = true; return i; };
    const one = (r: Rig, input: InputState, tap: boolean) => r.drink(1, input, true, tap);
    const breaks: Record<string, (r: Rig, tap: boolean) => void> = {
      'the stick': (r, tap) => void one(r, scriptedInput(['left']), tap),
      'a hit': (r, tap) => { r.sim.events.emit('playerDamaged', { hp: 3, maxHp: 4, amount: 1 }); one(r, emptyInput(), tap); },
      'no will of his own': (r, tap) => void r.drink(1, emptyInput(), false, tap),
      'off the ground': (r, tap) => { r.him.grounded = false; one(r, emptyInput(), tap); r.him.grounded = true; },
      'one alert near him': (r, tap) => { r.near(5); one(r, emptyInput(), tap); r.sim.actors.pop(); },
      ...Object.fromEntries((['jump', 'dodge', 'attack', 'heavy', 'throw', 'interact', 'ability1', 'ability2', 'ability3'] as const).map((a) => [a, (r: Rig, tap: boolean) => void one(r, press(a), tap)])),
    };
    for (const [name, happens] of Object.entries(breaks)) for (const atOnce of [false, true]) {
      const r = rig();
      if (!atOnce) r.drink(FULL - 2, emptyInput(), true, true);
      happens(r, atOnce);
      expect([r.drink(3 * FULL, emptyInput()), r.said], `${name}${atOnce ? ', in the step of the tap' : ''}`).toEqual([0, []]);
      expect(r.drink(FULL, emptyInput(), true, true), `${name}: another tap`).toBe(1);
    }
  });

  it('a deed in the very last step gives no heart with the key held either; held on, it begins anew', () => {
    for (const a of ['jump', 'dodge', 'attack', 'heavy', 'throw', 'interact', 'ability1', 'ability2', 'ability3'] as const) {
      const r = rig(), both = holdV();
      both.pressed[a] = true;
      expect([r.drink(FULL - 1), r.drink(1, both), r.drink(FULL - 1), r.said], a).toEqual([0, 0, 0, []]);
      expect(r.drink(1), `${a}: then he drinks`).toBe(1);
    }
  });

  it('a push of the stick that is over before the next step breaks it off as well, by the real Input; it moves nobody', () => {
    vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
    try {
      for (const key of [false, true]) {
        const r = rig(), real = new Input(), step = () => { const s = real.sample(FIXED_DT); if (key) s.down.drink = true; return s; };
        r.drink(1, step(), true, !key);
        for (let i = 0; i < FULL - 2; i++) r.drink(1, step());
        real.setVirtual({}, { x: 0, y: 1 });
        real.setVirtual({}, { x: 0, y: 0 });
        const push = step();
        expect(push.move, 'at rest again: movement is as it was').toEqual({ x: 0, y: 0 });
        expect([r.drink(1, push), r.drink(1, step()), r.said], key ? 'the key' : 'a tap').toEqual([0, 0, []]);
        for (let i = 0; i < FULL - 2; i++) r.drink(1, step());
        expect(r.drink(1, step()), key ? 'held on, a whole second later' : 'no new tap, no heart').toBe(key ? 1 : 0);
        real.dispose();
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it('a tap belongs to its well: should another open one be nearer by now, he drinks from neither until he taps again', () => {
    const wells = [WELL, v(0, WELL.z - 4.5)]; // (he stands 2 m from the first and 2.5 m from the second)
    const late = rig({ wells });
    expect([late.drink(1, emptyInput(), true, G + 1), late.drink(2 * FULL, emptyInput()), late.said], 'nearer when the step takes the tap').toEqual([0, 0, []]);
    const r = rig({ wells });
    r.drink(FULL - 2, emptyInput(), true, G);
    r.him.pos.z -= DRINK_STILL_M - 0.01;
    expect([r.drink(2 * FULL, emptyInput()), r.said], 'nearer while he drinks').toEqual([0, []]);
    expect([r.drink(FULL, emptyInput(), true, G + 1), r.battles.saved().wells], 'a tap at the nearer one').toEqual([1, [G + 1]]);
  });

  it('a tap where there is nothing to drink is not remembered; the key still works as ever after a tap that was broken off', () => {
    const r = rig();
    r.him.pos.z = WELL.z - WELL_M - 1;
    r.drink(1, emptyInput(), true, true);
    r.him.pos.z = BY_WELL.z;
    expect(r.drink(2 * FULL, emptyInput())).toBe(0);
    r.drink(5, emptyInput(), true, true);
    r.drink(1, scriptedInput(['left']));
    expect([r.drink(FULL - 1), r.drink(1)]).toEqual([0, 1]);
  });

  it('what forbids it', () => {
    const wall: Solid = { id: 1, box: box3(-3, 0, 28.9, 3, 3, 29), material: 'stone' } as Solid;
    const never: Record<string, () => ReturnType<typeof rig>> = {
      locked: () => rig({ won: [] }),
      'too far': () => { const r = rig(); r.him.pos.z = WELL.z - WELL_M - 0.05; return r; },
      'a wall between': () => rig({ solids: [wall] }),
      dead: () => { const r = rig(); r.him.up = false; return r; },
      'in the air': () => { const r = rig(); r.him.grounded = false; return r; },
      'one alert near him': () => { const r = rig(); r.near(DRINK_ALERT_M - 0.5); return r; },
    };
    for (const [name, make] of Object.entries(never)) expect(make().drink(3 * FULL), name).toBe(0);
    for (const [name, near] of Object.entries({ 'an alert one farther off': [DRINK_ALERT_M + 0.5], 'a dead one': [3, 0], 'one who knows nothing': [3, 1, 'unaware'] } as Record<string, [number, number?, string?]>)) {
      const r = rig();
      r.near(...near);
      expect(r.drink(FULL), name).toBe(1);
    }
    const r = rig(); // (somebody notices him while he drinks)
    r.drink(FULL - 2);
    r.near(10);
    expect(r.drink(FULL)).toBe(0);
  });

  it('a well with a rim of stone on its spot is no wall', () => {
    const r = rig({ solids: [{ id: 1, box: box3(-0.6, 0, 29.4, 0.6, 0.9, 30.6), material: 'stone' } as Solid] });
    expect(r.drink(FULL)).toBe(1);
  });

  // (as the finished well is built: one body, closed from under the ground to the roof's underside, and the roof on it)
  it('the well as it is built, closed up to its roof: he drinks from every side; a wall, or a floor over it, is still in the way', () => {
    const at = (r: number, y0: number, y1: number, id: number) => ({ id, box: box3(WELL.x - r, y0, WELL.z - r, WELL.x + r, y1, WELL.z + r), material: 'stone', shape: 'cylinder', climbable: false, slideTop: true }) as Solid;
    const built = [at(1.15, -0.6, 2.37, 1), at(1.35, 2.37, 3.6, 2)];
    for (let k = 0; k < 16; k++) {
      const r = rig({ solids: built }), a = (k * Math.PI) / 8;
      Object.assign(r.him.pos, { x: WELL.x + 2.2 * Math.sin(a), z: WELL.z + 2.2 * Math.cos(a) });
      expect([r.line()?.says?.kind, r.drink(FULL)], `side ${k}`).toEqual(['wellOpen', 1]);
    }
    const wall = { id: 3, box: box3(-3, 0, 28.4, 3, 3, 28.5), material: 'stone' } as Solid;
    expect(rig({ solids: [...built, wall] }).drink(3 * FULL), 'a wall between').toBe(0);
    const r = rig({ solids: [at(0.6, -0.6, 0.9, 1), { id: 3, box: box3(-3, 2.2, 27, 3, 2.4, 33), material: 'wood' } as Solid] });
    r.him.pos.y = 2.4;
    r.him.pos.z = WELL.z - 1;
    expect(r.drink(3 * FULL), 'he stands on a floor over it').toBe(0);
  });

  it('two wells beside each other, the key held through: only the nearer; after letting go the other', () => {
    const r = rig({ wells: [v(1, 28.5), v(-2, 28)] });
    expect([r.drink(4 * FULL), r.battles.saved().wells]).toEqual([1, [G]]);
    r.drink(1, emptyInput());
    expect([r.drink(4 * FULL), r.battles.saved().wells]).toEqual([1, [G, G + 1]]);
  });

  it('never more than eight: the last one fills his hearts and says that nothing was gained', () => {
    const r = rig({ wells: [v(1, 28.5), v(-2, 28)], hearts: 7 });
    r.drink(FULL);
    r.drink(1, emptyInput());
    r.drink(FULL);
    expect([r.said.filter((s) => s !== 'wellDrunk'), r.hearts.maxHp]).toEqual([['true', 'false'], HEARTS_MAX]);
  });
});

describe('the line', () => {
  it('locked: how many are left; shut: by whom; open: how far he has drunk; drunk: none', { timeout: 60_000 }, () => {
    const p = page();
    p.addKing();
    p.go(IN);
    p.kill(781);
    p.go(BY_WELL);
    expect(p.line()).toMatchObject({ gateId: G, says: { kind: 'well', left: 2 }, total: 3, fallen: 1, open: false });
    const seen = p.line()!.living;
    expect(seen.map((m) => m.id), 'the two who are left are marked').toEqual(THREE.filter((id) => id !== 781));
    for (const m of seen) expect(m.pos.y - p.enemy(m.id)!.pos.y, `${m.id}: over his head`).toBeGreaterThan(1.2);
    p.king.on = true;
    p.step();
    expect(p.line()).toMatchObject({ says: { kind: 'wellShut', name: 'the Bandit King' }, living: [] });
    p.king.on = false;
    p.step();
    expect([p.state(), p.line()?.says], 'he has let go of him, and it still sleeps').toEqual(['asleep', { kind: 'well', left: 3 }]);
    const r = rig();
    r.drink(FULL / 2);
    const says = r.line()!.says as { kind: string; drinking: number };
    expect(says.kind).toBe('wellOpen');
    expect(says.drinking).toBeCloseTo(0.5, 5);
    r.drink(FULL);
    expect(r.line()).toBeNull();
  });

  it('open, but somebody alert within 30 m: it says that he cannot drink, for just as long as that is so', () => {
    const r = rig(), OPEN = { kind: 'wellOpen', drinking: 0 };
    expect(r.line()?.says).toEqual(OPEN);
    r.near(DRINK_ALERT_M - 1);
    expect([r.line()?.says, r.drink(FULL)]).toEqual([{ kind: 'wellHunted' }, 0]);
    r.sim.actors.length = 0;
    r.near(DRINK_ALERT_M + 1);
    expect(r.line()?.says, 'too far off').toEqual(OPEN);
    r.sim.actors.length = 0;
    r.near(5, 1, 'suspicious');
    expect(r.line()?.says, 'he only wonders').toEqual(OPEN);
    r.sim.actors.length = 0;
    r.near(5, 0);
    expect([r.line()?.says, r.drink(FULL)], 'he is dead').toEqual([OPEN, 1]);
  });

  it('all members down and wisps still there or to come: it counts those, never "0 left" at a locked well', { timeout: 60_000 }, () => {
    const p = page(null, makeLevel({ wisps: { from: v(0, 20) } }));
    p.go(IN);
    p.kill(...THREE);
    p.go(BY_WELL);
    const wisps = p.battles.list()[0].wisps!;
    const alive = p.sim.actors.filter((a) => a.id >= 10_000 && a.hp() > 0).length;
    expect(p.state()).toBe('fighting');
    expect(p.line()).toMatchObject({ says: { kind: 'well', left: wisps.of - wisps.risen + alive }, total: 3, fallen: 3 });
    expect((p.line()!.says as { left: number }).left).toBeGreaterThan(0);
  });

  it('only within 3 m, with a clear line to it, alive', () => {
    const r = rig();
    r.him.pos.z = WELL.z - WELL_M + 0.05;
    expect(r.line()).not.toBeNull();
    r.him.pos.z = WELL.z - WELL_M - 0.05;
    expect(r.line()).toBeNull();
    r.him.pos.z = BY_WELL.z;
    r.him.up = false;
    expect(r.line()).toBeNull();
    expect(rig({ solids: [{ id: 1, box: box3(-3, 0, 28.9, 3, 3, 29), material: 'stone' } as Solid] }).line()).toBeNull();
  });

  it('one at a time: beside a gate or a seal the nearer speaks', () => {
    const bar = box3(-2, 0, 26.8, 2, 4, 27); // (3 m before the well)
    const extra = { barredGates: [{ id: 7, bar: [bar], court: box3(-5, 0, 0, 5, 4, 26), groups: [40] }], forts: [{ id: 3, seal: [bar] }] } as unknown as Partial<Level>;
    const at = (gateId: number) => ({ gateId, total: 1, fallen: 0, living: [], open: false });
    for (const gate of [at(7), at(-3)]) {
      const r = rig({ extra });
      expect(r.line(gate), 'he stands 1 m from it, 2 m from the well').toBe(gate);
      r.him.pos.z = 29;
      expect(r.line(gate)?.gateId).toBe(G);
      r.him.pos.z = 20;
      expect(r.line(gate), 'away from the well').toBe(gate);
    }
  });
});

describe('the counter', () => {
  it('the wells he has drunk from, of four; the same after a reload', { timeout: 60_000 }, () => {
    const p = page(stored({ battles: [G] }));
    const row = () => p.finds.secrets(p.battles.wellsFound);
    const before = row();
    expect(before).toEqual([{ kind: 'wellspring', found: 0, total: 4 }]);
    expect(row()).toBe(before);
    p.go(BY_WELL);
    p.wait(DRINK_S + 0.1, holdV());
    expect(row()).toEqual([{ kind: 'wellspring', found: 1, total: 4 }]);
    const q = page(p.snapshot());
    expect(q.finds.secrets(q.battles.wellsFound)).toEqual([{ kind: 'wellspring', found: 1, total: 4 }]);
  });
});

describe('return to the fight (battleAway)', () => {
  it('real player: shows from the 2nd s outside, hides on return, shows at once when < 5 s left, and runs out exactly at reset', { timeout: 60_000 }, () => {
    const p = page(null);
    let resets = 0;
    p.sim.events.on('battleReset', () => resets++);
    p.go(IN);
    p.kill(781);
    p.step();
    expect(p.state()).toBe('fighting');
    expect(p.battles.away()).toBeNull();

    // First trip out: silent for the first second, visible from the 2nd second on.
    p.go(OUT);
    p.wait(0.8);
    expect(p.battles.away()).toBeNull();
    p.wait(0.4); // ~1.2 s outside
    const first = p.battles.away();
    expect(first).not.toBeNull();
    expect(first!.of).toBe(10);
    expect(first!.left).toBeGreaterThan(8);
    expect(first!.left).toBeLessThan(9.2);

    // Stepping back inside clears it immediately.
    p.go(IN);
    expect(p.battles.away()).toBeNull();

    // Spend ~5 s more outside (total ~6.2 s, < 5 s remaining), step back in, then out again: appears AT ONCE.
    p.go(OUT);
    p.wait(5.0);
    expect(p.battles.away()!.left).toBeLessThan(5);
    p.go(IN);
    expect(p.battles.away()).toBeNull();
    p.go(OUT);
    p.wait(0.1); // < 1 s on this trip, but < 5 s left of the 10 s attempt budget
    const urgent = p.battles.away();
    expect(urgent).not.toBeNull();
    expect(urgent!.left).toBeLessThan(5);

    // Stay out until the exact step the battle resets: the sign runs out cleanly right as `battleReset` fires.
    let lastLeft = urgent!.left;
    let steps = 0;
    while (resets === 0 && steps < 400) {
      p.wait(1 / 60);
      steps++;
      const cur = p.battles.away();
      if (resets === 0) {
        expect(cur).not.toBeNull();
        expect(cur!.left).toBeLessThanOrEqual(lastLeft + 1e-6);
        lastLeft = cur!.left;
      }
    }
    expect(resets).toBe(1);
    expect(lastLeft).toBeLessThan(0.1);
    expect(p.battles.away()).toEqual({ left: 0, of: 10 });
    p.step();
    expect(p.battles.away()).toBeNull();
  });

  it('with a 4 m warning strip: shows from the first step over the line with stroke held still, and only runs down beyond the strip', { timeout: 60_000 }, () => {
    const p = page(null, makeLevel({ strip: 4, acts: [{ keeper: 781 }] }));
    p.go(IN);
    p.kill(782);
    p.step();
    expect(p.state()).toBe('fighting');
    expect(p.battles.away()).toBeNull();

    // Ground ends at z = 0; z = -2 is inside the 4 m strip -> visible on the VERY FIRST step with warning: true, stroke holds at 10/10 for 2 s
    p.go(v(0, -2));
    p.step();
    expect(p.battles.away()).toEqual({ left: 10, of: 10, warning: true });
    p.wait(2);
    expect(p.battles.away()).toEqual({ left: 10, of: 10, warning: true });

    // Back inside -> gone immediately
    p.go(IN);
    p.step();
    expect(p.battles.away()).toBeNull();

    // Beyond the 4 m strip (z = -6): clock runs down after the 1st s, no warning flag
    p.go(v(0, -6));
    p.wait(1.5);
    const beyond = p.battles.away();
    expect(beyond).not.toBeNull();
    expect(beyond!.of).toBe(10);
    expect(beyond!.left).toBeLessThan(9);
    expect(beyond!.warning).toBeUndefined();
  });
});
