// AN ARCHER ON LOOKOUT SLEEPS UNNOTICED (lookoutSleeps, watchAsleep): on the real journey the archers who watch a route are the same on every
// step with activation on as with it off, asleep or awake: place, heading, the place in their watch, what they know and the whole view. He comes
// from 150 m, at a run and sneaking; he lingers, comes near and goes again; an alarm reaches them in their sleep.
// Each stands with the other lookouts of the same group, the level's other enemies left out (2008's patrolling mate would keep her awake).
import { describe, expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { ACTIVATION, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { onGround } from '../shared/battle';
import { stealthOf } from '../shared/perception';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const level = buildJourney(1) as Level;
const LOOKOUTS = [2008, 2051, 2101, 113, 124, 125];
const spawnOf = (id: number) => level.spawns.enemies.find((e) => e.id === id)!;
const lookoutsOf = (groupId: number) => level.spawns.enemies.filter((e) => e.groupId === groupId && e.class === 'archer' && !!e.watch?.length);
const S = (s: number) => Math.round(s / FIXED_DT);

/** Three ways to come at her, well apart, on which 150 m still lie inside the level's bounds (rad, world yaw from her to him), and he stands on no
 *  battle's ground from 150 to 130 m (no word of one beyond its edge reaches her: the alarms would be refused). */
function sides(id: number): number[] {
  const { pos, yaw } = spawnOf(id), b = level.bounds, open: number[] = [];
  const inBattle = (x: number, z: number) => (level.battles ?? []).some((q) => !!q.ground && onGround(q.ground, x, z));
  for (let k = 0; k < 24; k++) {
    const dir = yaw + (k * Math.PI) / 12, at = (d: number) => [pos.x + Math.sin(dir) * d, pos.z + Math.cos(dir) * d] as const, [x, z] = at(150);
    if (x < b.min.x + 1 || x > b.max.x - 1 || z < b.min.z + 1 || z > b.max.z - 1) continue;
    if (![130, 135, 140, 145, 150].some((d) => inBattle(...at(d)))) open.push(dir);
  }
  expect(open.length, `ways of 150 m to ${id}`).toBeGreaterThanOrEqual(3);
  return [0, 1, 2].map((k) => open[Math.floor((k * open.length) / 3)]);
}

interface Plan {
  id: number;
  /** the way he comes, and how far off he is (m) at a time (s) */
  dir: number;
  far: (t: number) => number;
  seconds: number;
  sneak?: boolean;
  /** before step k (the alarms, his hazard returns) */
  before?: (k: number, w: { g: B; player: B; ctx: () => SimContext }) => void;
  /** in the place of lookout `mate` in the actors' order, before anything of hers on that step */
  atMate?: { mate: number; k: number; act: (mate: B, ctx: SimContext, player: B) => void };
  /** the length of step k (s) */
  dt?: (k: number) => number;
}
function play(p: Plan, activation: boolean) {
  const L: Level = { ...level, spawns: { ...level.spawns, enemies: lookoutsOf(spawnOf(p.id).groupId) } };
  const sim = new Sim(L, { activation }), player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const her = sim.actors.filter((a) => a !== player) as B[], g = her.find((a) => a.id === p.id)!, post = { ...g.pos };
  let updates = 0, slept = 0, noticed = -1, turnedAsleep = 0, quiet = 0, close = 0, t = 0, k = 0;
  const up = g.update.bind(g);
  g.update = (c: SimContext) => { updates++; up(c); };
  if (p.atMate) {
    // (asked by canSleep with activation on, by update with it off: the first of the two on that step is her place in the order)
    const { mate, k: at, act } = p.atMate, m = her.find((a) => a.id === mate)!;
    let done = false;
    const first = (c: SimContext) => { if (k === at && !done) { done = true; act(m, c, player); } };
    const u = m.update.bind(m), s = m.canSleep.bind(m);
    m.update = (c: SimContext) => { first(c); u(c); };
    m.canSleep = (c: SimContext) => { first(c); return s(c); };
  }
  const rows: string[] = [], events: string[] = [], aware: string[] = [];
  sim.events.onAny((type: string, e: B) => events.push(`${k} ${type} ${JSON.stringify(e)}`));
  for (; t < p.seconds - 1e-9; k++) {
    const d = p.far(t), x = post.x + Math.sin(p.dir) * d, z = post.z + Math.cos(p.dir) * d, ground = sim.physics.terrainHeight(x, z);
    // (the ground he comes over, never a roof or a tree; a sneaker has no speed of his own to add, or he would be no sneaker)
    Object.assign(player.pos, { x, y: Math.max(ground, sim.physics.groundHeight(x, z, k ? player.pos.y + 0.6 : ground + 0.6).y), z });
    if (p.sneak) player.vel.x = player.vel.y = player.vel.z = 0;
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    const input = scriptedInput(p.sneak ? ['forward', 'sneak'] : ['forward', 'sprint'], k === 0 && p.sneak ? ['sneak'] : [], [], p.dir + Math.PI);
    p.before?.(k, { g, player, ctx: () => sim.context(input, FIXED_DT) });
    const was = updates, yaw = g.yaw, dt = p.dt?.(k) ?? FIXED_DT;
    sim.step(input, dt);
    t += dt;
    if (updates === was) {
      slept++;
      if (Math.abs(g.yaw - yaw) > 1e-3) turnedAsleep++;
    }
    if (d <= 40) {
      close++;
      if (stealthOf(player).sneaking) quiet++;
    }
    if (noticed < 0 && (g.awareness() !== 'unaware' || g.meter > 0)) noticed = k;
    aware.push(g.awareness());
    rows.push(JSON.stringify(her.map((a) => [a.id, a.pos, a.vel, a.yaw, a.wantYaw, a.awareness(), a.meter, a.watchT, a.scanOwed, a.role, a.playerId, a.prevPlayerPos, a.prevHazardReturns, a.lastCtx.time, [...a.outpostCall], a.view()])));
  }
  return { rows, events, aware, slept, updates, noticed, turnedAsleep, quiet: close ? quiet / close : 0, far: noticed < 0 ? NaN : p.far(noticed * FIXED_DT) };
}
/** The same plan with activation off and on: the same on every step, and she did sleep, but never with it off. */
function both(p: Plan, name: string, sleeps: number) {
  const off = play(p, false), on = play(p, true);
  const k = on.rows.findIndex((r, i) => r !== off.rows[i]);
  if (k >= 0) expect(on.rows[k], `${name}: the first step that differs is ${k}`).toBe(off.rows[k]);
  expect(on.rows.length).toBe(off.rows.length);
  expect(on.events).toEqual(off.events);
  expect(on.noticed).toBe(off.noticed);
  expect(off.slept).toBe(0);
  expect(on.slept, `${name}: steps asleep`).toBeGreaterThan(sleeps);
  return { off, on };
}

describe('the archers on lookout of the journey, asleep far off', () => {
  it('they are what this file takes them for: archers with a watch, in no battle, more than ACTIVATION.full from where he comes', () => {
    for (const id of LOOKOUTS) {
      const e = spawnOf(id);
      expect(e, `${id}`).toBeDefined();
      expect([id, e.class, !!e.watch?.length]).toEqual([id, 'archer', true]);
      expect(level.battles?.some((b) => b.groupId === e.groupId) ?? false).toBe(false);
    }
    expect(ACTIVATION.full).toBeLessThan(80);
  });

  const seen: Record<string, number> = { running: 0, sneaking: 0 };
  let quietest = 0;
  for (const id of LOOKOUTS)
    for (const [gait, speed] of [['running', 10], ['sneaking', 2.6]] as const)
      it(`${id}, he comes ${gait} from 150 m, from three sides: noticed on the same step, and the same on every step`, { timeout: 300_000 }, () => {
        for (const dir of sides(id)) {
          const far = (t: number) => Math.max(4, 150 - speed * t);
          const { off, on } = both({ id, dir, far, seconds: 146 / speed + 3, sneak: speed < 4 }, `${id} ${gait} ${dir.toFixed(2)}`, speed > 4 ? 400 : 1500);
          if (off.noticed >= 0) seen[gait]++;
          if (speed < 4) quietest = Math.max(quietest, off.quiet);
          console.log(`[lookout] ${id} ${gait}, side ${dir.toFixed(2)}: noticed at step ${off.noticed} / ${on.noticed} (${off.far.toFixed(1)} m), updates ${off.updates} / ${on.updates}, steps turned in her sleep ${on.turnedAsleep}`);
        }
      });
  it('and he is noticed on some of those ways, at a run and sneaking, and really sneaks', () => {
    expect(seen.running).toBeGreaterThan(0);
    expect(seen.sneaking).toBeGreaterThan(0);
    expect(quietest).toBeGreaterThan(0.95);
  });

  // (40 s at 130 m, on foot to 80 m, off again to 150 m, and then he comes; some steps of no length and a slow stretch among them, as a hit's stop makes them)
  const linger = (t: number) => (t < 40 ? 130 : t < 52 ? 130 - ((t - 40) * 50) / 12 : t < 68 ? 80 + ((t - 52) * 70) / 16 : Math.max(4, 150 - 10 * (t - 68)));
  for (const id of LOOKOUTS)
    it(`${id}, he lingers at 130 m, comes to 80 m, goes off to 150 m and then comes: the same heading on every step`, { timeout: 300_000 }, () => {
      const dt = (k: number) => (k >= 1000 && k < 1004 ? 0 : k >= 1010 && k < 1040 ? FIXED_DT / 4 : FIXED_DT);
      const { on } = both({ id, dir: sides(id)[1], far: linger, seconds: 85, dt }, `${id} lingers`, S(68));
      // (she turned in her sleep, away from her post and back: a frozen heading would not pass for a watch)
      expect(on.turnedAsleep).toBeGreaterThan(10);
    });

  // (in her watch: she looks along her post, has just begun to turn, looks along the route, has just begun to turn again)
  for (const reason of ['hit', 'noise'] as const)
    for (const id of LOOKOUTS)
      it(`${id}, an alarm (${reason}) from 130 m off at four moments of her watch: the same from that step on`, { timeout: 300_000 }, () => {
        for (const s of [3, 6.05, 12, 18.05]) {
          const at = S(s), far = (t: number) => Math.max(130, 150 - 10 * t);
          const before: Plan['before'] = (k, w) => {
            if (k === at - 60) w.player.hazardReturns++; // (he fell into the water a second ago: no news to one who was awake)
            if (k === at) w.g.notice(w.ctx(), { ...w.player.pos }, reason);
          };
          const { on } = both({ id, dir: sides(id)[0], far, seconds: s + 8, before }, `${id} ${reason} at ${s} s`, at - 30);
          expect(on.aware[at - 1]).toBe('unaware');
          expect(reason === 'hit' ? ['alert', 'searching'] : ['suspicious'], 'she has taken the alarm').toContain(on.aware[at + 2]);
          // (a noise she looks at for a while, then back to her watch and to sleep; one alerted stays awake)
          if (reason === 'noise') expect(on.slept).toBeGreaterThan(at + 60);
          else expect(on.slept).toBeLessThanOrEqual(at);
        }
      });

  // (the mate comes before her in the order of a step: awake, she sees the alarm on that very step, and so she must out of her sleep)
  for (const what of ['hit', 'noise'] as const)
    for (const [mate, id] of [[113, 115], [114, 115], [124, 125]] as const)
      it(`${mate} is alarmed (${what}) in the middle of a step, 140 m off: ${id} of the same group takes it as if awake`, { timeout: 300_000 }, () => {
        const ids = lookoutsOf(spawnOf(id).groupId).map((e) => e.id);
        expect(ids.indexOf(mate)).toBeGreaterThanOrEqual(0);
        expect(ids.indexOf(mate)).toBeLessThan(ids.indexOf(id));
        const { on } = both({ id, dir: sides(id)[0], far: () => 140, seconds: 20, atMate: { mate, k: S(8), act: (m, c, player) => m.notice(c, { ...player.pos }, what) } }, `${id}, ${mate} alarmed`, S(7));
        // (124 calls to 125, 12 m from her; 113 and 114 are too far from 115 to call)
        if (what === 'hit' && id === 125) expect(on.aware).toContain('alert');
      });

  it('asked more than once a step, her watch runs once', () => {
    const L: Level = { ...level, spawns: { ...level.spawns, enemies: lookoutsOf(spawnOf(2051).groupId) } };
    const sim = new Sim(L, { activation: true }), player = components.createPlayer(sim, L) as unknown as Actor & B;
    components.spawnEnemies(sim, L);
    const g = sim.actors.find((a) => a.id === 2051) as B, dir = sides(2051)[0];
    Object.assign(player.pos, { x: g.pos.x + Math.sin(dir) * 130, z: g.pos.z + Math.cos(dir) * 130 });
    player.pos.y = sim.physics.terrainHeight(player.pos.x, player.pos.z);
    const at = { ...player.pos };
    for (let k = 0; k < 120; k++) {
      Object.assign(player.pos, at);
      player.health.invuln = 5;
      sim.step(undefined, FIXED_DT);
    }
    expect(distXZ(player.pos, g.pos)).toBeGreaterThan(ACTIVATION.dormant);
    const c = sim.context(scriptedInput(), FIXED_DT), t = g.watchT;
    expect([g.canSleep(c), g.canSleep(c), g.canSleep(c)]).toEqual(['hold', 'hold', 'hold']);
    expect(g.watchT).toBe(t + FIXED_DT);
    expect(g.atRest(), 'her mates of other classes stay awake by her, as before').toBe(false);
  });
});
