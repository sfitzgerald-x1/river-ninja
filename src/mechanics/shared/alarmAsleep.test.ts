// ALERTED OUT OF HIS SLEEP, HE STAYS ALERT. Every class remembers where the player was a step ago and takes a leap of his for a respawn:
// target lost. One who sleeps does not look, so that place grows old, and an alarm given to him directly was lost again in the very same step.
// One of each class, alone on the real journey, alerted at 130 m: the same on every step as one who was awake.
import { expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const level = buildJourney(1) as Level, AT = 180;

function alarm(id: number, activation: boolean, leapAt = Infinity, before?: (a: B, ctx: SimContext) => void) {
  const L: Level = { ...level, battles: undefined, spawns: { ...level.spawns, enemies: level.spawns.enemies.filter((e) => e.id === id) } } as Level;
  const sim = new Sim(L, { activation }), player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const a = sim.actors.find((q) => q.id === id) as B, post = { ...a.pos }, up = a.update.bind(a), rows: string[] = [];
  let n = 0, slept = 0, away = 0;
  a.update = (c: SimContext) => { n++; up(c); };
  for (let k = 0; k < AT + 240; k++) {
    // (he runs across, 130 m off, at 10 m/s)
    // (and from step `leapAt` on he is 30 m farther along: a respawn)
    const x = post.x + (post.x > 0 ? -1 : 1) * 40 + (10 * k * FIXED_DT + (k >= leapAt ? 30 : 0)) * (post.x > 0 ? 1 : -1), z = post.z + (post.z > 300 ? -124 : 124);
    Object.assign(player.pos, { x, z, y: Math.max(sim.physics.terrainHeight(x, z), 0) });
    player.vel.x = player.vel.y = player.vel.z = 0;
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    const input = scriptedInput([], [], [], 0), was = n;
    if (k === AT) {
      away = Math.hypot(x - a.pos.x, z - a.pos.z);
      before?.(a, sim.context(input, FIXED_DT));
      a.notice(sim.context(input, FIXED_DT), { ...player.pos }, 'hit');
    }
    sim.step(input, FIXED_DT);
    if (n === was && k < AT) slept++;
    rows.push(JSON.stringify([a.pos, a.vel, a.yaw, a.awareness(), a.meter]));
  }
  return { rows, slept, away, name: a.constructor.name.replace('Actor', ''), after: [0, 1, 5, 60].map((k) => JSON.parse(rows[AT + k])[3]).join('/') };
}

const one = new Map<string, number>();
for (const e of level.spawns.enemies as B[]) if (!e.boss && !e.patrol?.length && !e.route && !e.watch?.length) { const k = `${e.class ?? 'blade'}`; if (!one.has(k)) one.set(k, e.id); }
for (const id of [112, 101, 2500, 2511]) one.set(`id ${id}`, id);
it.each([...one])('%s (%i) keeps an alarm given to him at 130 m', (kind, id) => {
  const off = alarm(id, false), on = alarm(id, true);
  console.log(`[alarm] ${kind} ${id} ${on.name}: slept ${on.slept} of ${AT}, at ${on.away.toFixed(0)} m, after 0/1/5/60 steps awake ${off.after} | asleep ${on.after}`);
  expect(on.rows.slice(AT)).toEqual(off.rows.slice(AT));
});
it.each([['heavy', 112], ['wanderer', 2250], ['berserker', 2506], ['lieutenant', 2500]] as const)('a real respawn still shakes off the %s (%i), whether he had slept or not', (_kind, id) => {
  const leap = AT + 90, state = (r: { rows: string[] }, k: number) => JSON.parse(r.rows[k])[3];
  const off = alarm(id, false, leap), on = alarm(id, true, leap);
  for (const r of [off, on]) expect([state(r, leap - 1), state(r, leap)]).toEqual(['alert', 'searching']);
  expect(on.slept, 'he had slept').toBeGreaterThan(100);
  expect(on.rows.slice(AT)).toEqual(off.rows.slice(AT));
});

/** Asleep, then woken in one of three ways; two steps after he is alert the player is 100 m farther off, a respawn. */
function woken(id: number, how: 'alarm' | 'mate' | 'near', activation: boolean) {
  const L: Level = { ...level, battles: undefined, spawns: { ...level.spawns, enemies: level.spawns.enemies.filter((e) => e.id === id) } } as Level;
  const sim = new Sim(L, { activation }), player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const a = sim.actors.find((q) => q.id === id) as B, post = { ...a.pos }, up = a.update.bind(a), rows: string[] = [], states: string[] = [];
  let n = 0, slept = 0, alertAt = -1;
  a.update = (c: SimContext) => { n++; up(c); };
  for (let k = 0; k < AT + 900; k++) {
    if (alertAt >= 0 && k > alertAt + 120) break;
    // (he stands 130 m before the guard's face; for `near` he then comes straight at him, 20 m/s, to 6 m)
    const d = (how === 'near' && k > AT ? Math.max(6, 130 - 20 * (k - AT) * FIXED_DT) : 130) + (alertAt >= 0 && k >= alertAt + 2 ? 100 : 0);
    const x = post.x + Math.sin(a.spawnYaw ?? yaw0(id)) * d, z = post.z + Math.cos(a.spawnYaw ?? yaw0(id)) * d;
    Object.assign(player.pos, { x, z, y: Math.max(sim.physics.terrainHeight(x, z), 0) });
    player.vel.x = player.vel.y = player.vel.z = 0;
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    const input = scriptedInput([], [], [], 0), was = n;
    if (k === AT && how !== 'near') a.notice(sim.context(input, FIXED_DT), { ...player.pos }, how === 'mate' ? 'group' : 'hit');
    sim.step(input, FIXED_DT);
    if (n === was && k < AT) slept++;
    if (alertAt < 0 && a.awareness() === 'alert') alertAt = k;
    states.push(a.awareness());
    rows.push(JSON.stringify([a.pos, a.vel, a.yaw, a.awareness(), a.meter]));
  }
  return { rows, slept, alertAt, after: alertAt < 0 ? [] : states.slice(alertAt, alertAt + 4) };
}
const yaw0 = (id: number): number => (level.spawns.enemies.find((e) => e.id === id) as B).yaw ?? 0;

// (the look he missed asleep is forgiven once: at his first look after waking, however he woke, and not a second time)
for (const [kind, id] of [['heavy', 112], ['wanderer', 2250], ['berserker', 2506], ['lieutenant', 2500]] as const)
  it.each(['alarm', 'mate', 'near'] as const)(`${kind} (${id}), woken by %s: a respawn two steps later counts`, (how) => {
    const off = woken(id, how, false), on = woken(id, how, true);
    console.log(`[woken] ${kind} by ${how}: slept ${on.slept}, alert at ${off.alertAt} / ${on.alertAt}, then ${off.after.join(' ')} | ${on.after.join(' ')}`);
    expect(on.slept, 'he had slept').toBeGreaterThan(100);
    expect(off.alertAt, 'he does wake').toBeGreaterThan(0);
    expect(off.after[2]).toBe('searching');
    expect(on.after).toEqual(off.after);
    expect(on.rows.slice(AT)).toEqual(off.rows.slice(AT));
  });

// (the Mechanics Lead: the one enemy who would know where he reappeared)
it.each([['heavy', 112], ['wanderer', 2250], ['berserker', 2506], ['lieutenant', 2500]] as const)('%s (%i): a respawn in the very step of the alarm, asleep as awake: he is lost', (_kind, id) => {
  const off = alarm(id, false, AT), on = alarm(id, true, AT);
  expect(on.slept, 'he had slept').toBeGreaterThan(100);
  expect(JSON.parse(off.rows[AT])[3], 'awake').toBe('searching');
  expect(on.rows.slice(AT)).toEqual(off.rows.slice(AT));
});

// (the Heavies coder) His battle starts over: nothing he knew counts any more, the place he slept through neither.
it('heavy (112), put back (restart) as he sleeps and alerted before he has looked again: he keeps the alarm, wherever the player is by then', () => {
  const restart = (a: B, ctx: SimContext) => a.restart(ctx);
  const off = alarm(112, false, AT, restart), on = alarm(112, true, AT, restart);
  expect(on.slept, 'he had slept').toBeGreaterThan(100);
  expect(JSON.parse(off.rows[AT + 1])[3], 'awake').toBe('alert');
  expect(on.rows.slice(AT)).toEqual(off.rows.slice(AT));
});
