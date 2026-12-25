// THE WATCH SLEEPS UNTIL HE COMES (archer.ts `lookoutSleeps`, `watchAsleep`; rest.ts `onlyWatches`): on the real journey all eighteen of group 245
// (reds, six lookouts, ronin, sorcerer) and their battle's runner are the same on every step with activation on as with it off, and so is every
// event: while he comes, over the ground, very fast or through the air, as one of them is alerted out of the sleep, and as he only runs past.
//
// NOBODY SLEEPS WITHIN `NEAR` m OF HIM: ACTIVATION.full, core's own limit. `NEED` is what it has to cover: the farthest an unaware one sees (a
// lookout along her route, ARCHER.watchRange) or hears (his loudest noise), and what he closes before a thinned sleeper's next step.
import { describe, expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { ACTIVATION, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2 } from '../../world/journey/watchV2';
import { Battles } from '../enemies/battle';
import { WANDERER } from '../wanderer/tuning';
import { battleOf, onGround } from './battle';
import { deliverHit, makeHit } from './damage';
import { ABILITY, ARCHER, DROP, NINJA, STEALTH } from './tuning';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const level = buildJourney(1) as Level, GROUP = 245, FASTEST = 25;
const spawns = level.spawns.enemies.filter((e) => e.groupId === GROUP), postOf = (id: number): Vec3 => spawns.find((e) => e.id === id)!.pos;
const mid = { x: spawns.reduce((s, e) => s + e.pos.x, 0) / spawns.length, z: spawns.reduce((s, e) => s + e.pos.z, 0) / spawns.length };
const NEAR = ACTIVATION.full;
const SIGHT = Math.max(ARCHER.watchRange, NINJA.visionRange, WANDERER.visionRange), NOISE = Math.max(STEALTH.noiseThicketSprint, STEALTH.noiseSprint, STEALTH.dense.noiseRun, DROP.noise);
const NEED = Math.max(SIGHT, NOISE) + FASTEST * ACTIVATION.thinEvery * FIXED_DT + ABILITY.phase.distance;
const S = (s: number) => Math.round(s / FIXED_DT), rad = (deg: number) => (deg * Math.PI) / 180;

interface Spot { x: number; z: number; /** in the air (absent: on the ground there) */ y?: number }
interface Way {
  /** where he is at time t (s); null: he goes for them himself */
  at: (t: number) => Spot | null;
  seconds: number;
  sneak?: boolean;
  alarm?: { id: number; s: number; what: 'notice' | 'hit' };
}
/** `d` m from `to`, in direction `dir` (rad, world yaw) */
const off = (to: { x: number; z: number }, dir: number, d: number): Spot => ({ x: to.x + Math.sin(dir) * d, z: to.z + Math.cos(dir) * d });
/** From 150 m to 4 m from `to` (their middle, below the gallery), then he goes for the nearest by himself for `fight` s. */
const comes = (dir: number, speed: number, fight: number, to: { x: number; z: number } = mid): Way => ({ at: (t) => (150 - speed * t > 4 ? off(to, dir, 150 - speed * t) : null), seconds: 146 / speed + fight, sneak: speed < 4 });
/** the middle of the four reds, who stand on the ground */
const floor = spawns.filter((e) => e.id >= 2140 && e.id <= 2143), reds = { x: floor.reduce((n, e) => n + e.pos.x, 0) / floor.length, z: floor.reduce((n, e) => n + e.pos.z, 0) / floor.length };

/** All that is compared of one of them. The clip clock of a sleeping sorcerer stands still, and a sleeping red's too (ninja.ts: only the hold advances it): how far his
 *  breathing has come, standing or seated, is the one value left out. Of a lookout nothing is. */
function seen(a: B): string {
  const v = { ...a.view() };
  if (/Sorcerer|Ninja/.test(a.constructor.name) && (v.anim === 'idle' || v.anim === 'sit')) delete v.animTime;
  // (a fallen one sleeps as soon as his body has expired, NINJA.corpseTime: his clip's clock is behind from then on. An older rule than the one this file watches)
  if (!a.alive() && a.corpseExpired?.()) delete v.animTime;
  return JSON.stringify([a.id, a.pos, a.vel, a.yaw, a.awareness(), a.meter, a.seq ?? a.act ?? a.action ?? a.shot, a.hp(), ...(a.watch?.length ? [a.wantYaw, a.watchT] : []), v]);
}

type Run = ReturnType<typeof play>;
/** One run; with `like`, each step is held against the same step of that run. */
function play(way: Way, activation: boolean, name: string, like?: { rows: string[][]; yaws: number[][] }) {
  const L: Level = { ...level, spawns: { ...level.spawns, enemies: spawns } }, sim = new Sim(L, { activation });
  const player = components.createPlayer(sim, L) as unknown as Actor & B, runner = new Battles(L), rng = new Rng(9);
  components.spawnEnemies(sim, L);
  const all = sim.actors.filter((a) => a !== player) as B[], updated = new Set<number>(), tells = new Map<string, number>();
  for (const a of all) { const up = a.update.bind(a); a.update = (c: SimContext) => { updated.add(a.id); up(c); }; }
  // (warnings are numbered on from one simulation to the next: here by their first showing, for each owner)
  const numbered = (p: B): B => {
    if (typeof p?.tellId !== 'number') return p;
    const key = `${p.ownerId}:${p.tellId}`;
    if (!tells.has(key)) tells.set(key, tells.size + 1);
    return { ...p, tellId: tells.get(key) };
  };
  const rows: string[][] = [], yaws: number[][] = [], events: string[] = [], noticed = new Map<number, { k: number; d: number }>(), slept = new Map<number, number>(), last = new Map<number, number>();
  let k = 0, hits = 0, nearest = { id: 0, d: Infinity }, away = NaN, dozing: number[] = [], grounded = false;
  sim.events.onAny((type: string, p: B) => { events.push(`${k} ${type} ${JSON.stringify(numbered(p))}`); if (type === 'hit') hits++; });
  for (; k < S(way.seconds); k++) {
    const spot = way.at(k * FIXED_DT);
    let input;
    if (spot) {
      const { x, z } = spot, next = way.at((k + 1) * FIXED_DT) ?? mid, stands = next.x === x && next.z === z, t = sim.physics.terrainHeight(x, z);
      Object.assign(player.pos, { x, y: spot.y ?? Math.max(t, sim.physics.groundHeight(x, z, grounded ? player.pos.y + 0.6 : t + 0.6).y), z });
      grounded = spot.y === undefined;
      // (a sneaker has no speed of his own to add, or he would be no sneaker; a runner's makes his noise)
      if (way.sneak || stands || !grounded) player.vel.x = player.vel.y = player.vel.z = 0;
      input = scriptedInput([...(stands ? [] : ['forward' as const]), way.sneak ? 'sneak' : 'sprint'], k === 0 && way.sneak ? ['sneak'] : [], [], stands ? 0 : Math.atan2(next.x - x, next.z - z));
    } else {
      // (he fights: goes for the nearest he can get at, cuts, dodges, throws)
      let near = all[0], best = Infinity;
      for (const a of all) { const d = distXZ(a.pos, player.pos) + 4 * Math.abs(a.pos.y - player.pos.y); if (a.alive() && d < best) { best = d; near = a; } }
      const press: ('attack' | 'dodge' | 'throw')[] = [];
      if (best < 4 && rng.next() < 0.15) press.push('attack');
      if (rng.next() < 0.02) press.push('dodge');
      if (best > 5 && rng.next() < 0.03) press.push('throw');
      input = scriptedInput(best > 1.6 ? ['forward', 'sprint'] : [], press, [], Math.atan2(near.pos.x - player.pos.x, near.pos.z - player.pos.z));
    }
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    if (way.alarm && k === S(way.alarm.s)) {
      const a = all.find((q) => q.id === way.alarm!.id), c = sim.context(input, FIXED_DT);
      away = distXZ(player.pos, a.pos);
      dozing = [...last].filter(([, at]) => k - at <= ACTIVATION.thinEvery).map(([id]) => id);
      if (way.alarm.what === 'notice') a.notice(c, { ...player.pos }, 'hit');
      else deliverHit(c, a, makeHit(player, a, { kind: 'shuriken', damage: 1, knockback: 0 }));
    }
    updated.clear();
    sim.step(input, FIXED_DT);
    runner.step(sim.context(input, FIXED_DT));
    for (const a of all) {
      const d = distXZ(a.pos, player.pos);
      if (!updated.has(a.id)) {
        slept.set(a.id, (slept.get(a.id) ?? 0) + 1);
        last.set(a.id, k);
        if (d < nearest.d) nearest = { id: a.id, d };
      }
      if (!noticed.has(a.id) && a.awareness() !== 'unaware') noticed.set(a.id, { k, d });
    }
    const row = [...all.map(seen), JSON.stringify(runner.reports())], yaw = all.map((a) => a.yaw as number);
    if (like) {
      row.forEach((r, i) => { if (r !== like.rows[k][i]) { expect(JSON.parse(r), `${name}: step ${k}`).toEqual(JSON.parse(like.rows[k][i])); expect(r, `${name}: step ${k}`).toBe(like.rows[k][i]); } });
      yaw.forEach((y, i) => { if (all[i].watch?.length && !Object.is(y, like.yaws[k][i])) expect.fail(`${name}: step ${k}, lookout ${all[i].id} faces ${y}, awake ${like.yaws[k][i]}`); });
    } else { rows.push(row); yaws.push(yaw); }
  }
  return { rows, yaws, events, noticed, slept, last, hits, nearest, away, dozing, aware: new Map<number, string>(all.map((a) => [a.id, a.awareness()])) };
}

/** `sleepers`: how many of the eighteen must have slept; `met`: somebody must notice him. */
function same(way: Way, name: string, o: { met?: boolean; sleepers?: number } = {}): { off: Run; on: Run } {
  for (let t = 0; t < way.seconds; t += 0.5) {
    const p = way.at(t), b = level.bounds;
    if (p && (p.x < b.min.x + 1 || p.x > b.max.x - 1 || p.z < b.min.z + 1 || p.z > b.max.z - 1)) expect.fail(`${name}: at ${t} s his way leaves the map`);
  }
  const awake = play(way, false, name), on = play(way, true, name, awake);
  console.log(`[watch] ${name}: ${on.slept.size} slept (steps) ${[...on.slept].map(([i, n]) => `${i}:${n}`).join(' ')}; the nearest asleep ${on.nearest.id} at ${on.nearest.d.toFixed(1)} m (limit ${NEAR}, needed ${NEED.toFixed(1)}); `
    + `first noticed ${[...on.noticed].map(([i, q]) => `${i}@${q.k} (${q.d.toFixed(1)} m)`).join(' ') || 'by nobody'}; hits ${on.hits}`);
  expect(awake.slept.size, 'nobody sleeps without activation').toBe(0);
  expect(on.events, name).toEqual(awake.events);
  expect([...on.noticed], name).toEqual([...awake.noticed]);
  expect(on.slept.size, `${name}: how many slept`).toBeGreaterThanOrEqual(o.sleepers ?? 15);
  expect(on.nearest.d, `${name}: ${on.nearest.id} slept nearer to him than ACTIVATION.full`).toBeGreaterThan(NEAR);
  if (o.met) expect(on.noticed.size, `${name}: somebody notices him`).toBeGreaterThan(0);
  return { off: awake, on };
}

const T = { timeout: 600_000 };
describe('the Watch, asleep until he comes: the same on every step', () => {
  it('is the eighteen this file takes it for, and ACTIVATION.full covers sight, noise and his speed', () => {
    expect([spawns.length, spawns.filter((e) => e.class === 'archer' && !!e.watch?.length).length]).toEqual([18, 6]);
    expect(NEED).toBeLessThan(NEAR);
  });

  // (no line of 150 m from the north-east or the east lies on the map, and one from the north would lead through the tower: that side is c)
  for (const [gait, speed, deg] of [['running', 10, 165], ['running', 10, 300], ['sneaking', 2.6, 300]] as const)
    it(`f) ${gait} from 150 m to the four reds on the ground, side ${deg}, then he fights them for 15 s`, T, () => {
      const { on } = same(comes(rad(deg), speed, 15, reds), `f) ${gait} to the reds, side ${deg}`, { met: true });
      expect(on.hits, 'blows that land').toBeGreaterThan(3);
    });
  for (const [gait, speed] of [['running', 10], ['sneaking', 2.6]] as const) for (const deg of [165, 205, 250, 300])
    it(`a) ${gait} from 150 m, side ${deg}, then he tries to get at them for 15 s`, T, () => void same(comes(rad(deg), speed, 15), `a) ${gait}, side ${deg}`, { met: true }));

  for (const deg of [165, 300])
    it(`b) very fast, ${FASTEST} m/s, side ${deg}`, T, () => void same(comes(rad(deg), FASTEST, 5), `b) very fast, side ${deg}`, { met: true }));

  // (level at 25 m over the gallery, the Watch's highest floor, and over the last 28 m slanting down between her cover and her roof, on to the landing behind her)
  for (const [id, deg] of [[2147, 0], [2148, -90]] as const)
    it(`c) through the air, 25 m over the gallery, down on to the bay of ${id}`, T, () => {
      const her = postOf(id), top = WATCH_V2.gallery.y + 25, low = her.y + 1;
      const at = (t: number): Spot | null => { const d = 150 - 10 * t; return d < -1 ? null : { ...off(her, rad(deg), d), y: low + (top - low) * Math.min(1, Math.max(0, d - 2) / 28) }; };
      same({ at, seconds: 15.1 + 5 }, `c) down on ${id}`, { met: true });
    });

  for (const id of [2142, 2146, 2156, 2157]) for (const what of ['notice', 'hit'] as const)
    it(`d) ${id} is given the alarm (${what}) at 130 m and at 80 m`, T, () => {
      // (he is off the battle's ground there: whoever keeps to its edge takes no word and no star of him, asleep or awake. The next rows are for that)
      for (const m of [130, 80]) {
        const s = (150 - m) / 10, { on } = same({ at: (t) => off(postOf(id), rad(250), 150 - 10 * t), seconds: s + 6, alarm: { id, s, what } }, `d) ${what} to ${id} at ${m} m`);
        expect(Math.abs(on.away - m), 'the distance it was given at').toBeLessThan(1);
        expect(on.dozing, 'asleep until then').toContain(id);
      }
    });

  // (on the battle's own ground, south of the camp and out of its sight, he is still 75 m and more from the tower: there the alarm is taken. The camp's four are
  // near him, awake. He steals up to it over 21 m as the tower sleeps: a sleeper who kept his old place would take that for a respawn, and lose him)
  const south: Spot = { x: 114, z: 425.6 };
  for (const id of [2146, 2153, 2156, 2157]) for (const what of ['notice', 'hit'] as const)
    it(`d) ${id} is given the alarm (${what}) while he stands on their ground: it is taken in that step, and the shout wakes the sleepers`, T, () => {
      expect(onGround(battleOf(level, GROUP)!.ground!, south.x, south.z)).toBe(true);
      const s = 8, { on } = same({ at: (t) => ({ x: south.x, z: south.z - 2.6 * Math.max(0, s - t) }), seconds: s + 1, sneak: true, alarm: { id, s, what } }, `d) ${what} to ${id} from their ground`, { sleepers: 14 });
      expect(on.away).toBeGreaterThan(NEAR);
      expect(on.dozing, 'asleep until then').toContain(id);
      if (what === 'hit') return; // (a guard may turn a star from so far: then nobody learns of it)
      expect(on.last.get(id)!, 'awake from the step of the alarm on').toBeLessThan(S(s));
      expect(on.noticed.get(id)?.k, 'taken in that very step').toBe(S(s));
      const woken = [...on.noticed].filter(([i, q]) => i !== id && on.dozing.includes(i) && q.k <= S(s + NINJA.shoutDelay) + 2).map(([i]) => i);
      expect(woken.length, 'sleepers her shout reached').toBeGreaterThan(0);
      // (asked 1 s after the alarm: later a red with a guard box may let him go again, asleep before or not)
      for (const i of [id, ...woken]) expect(on.aware.get(i), `${i} keeps it`).not.toBe('unaware');
    });

  it('e) he runs past, 70 m off, and away; a minute later he comes', T, () => {
    const x = Math.min(...spawns.map((e) => e.pos.x)) - 70, end = { x, z: mid.z - 130 }, dir = Math.atan2(end.x - mid.x, end.z - mid.z), from = Math.hypot(end.x - mid.x, end.z - mid.z);
    const at = (t: number): Spot => (t < 26 ? { x, z: mid.z + 130 - 10 * t } : t < 86 ? end : off(mid, dir, Math.max(4, from - 10 * (t - 86))));
    const { on } = same({ at, seconds: 86 + from / 10 + 3 }, 'e) past and back');
    expect(Math.min(Infinity, ...[...on.noticed.values()].map((q) => q.k)), 'nobody notices him as he runs past').toBeGreaterThan(S(86));
  });
});
