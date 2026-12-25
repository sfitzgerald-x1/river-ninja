// A BATTLE NOBODY HAS STIRRED RESTS (phantom.ts, `lonePost` and `watchBattle`; the Mechanics Lead, 2026-12-25): on the real journey the
// mourners (group 7701: heavy, phantom, wanderer, sorcerer, wraith) may sleep until the player comes, and everything about all five is the
// same on every step as with activation off: while he comes from 150 m, through a fight with them, and when one of them is alerted from afar.
import { describe, expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { Battles } from '../enemies/battle';
import { battleOf, onGround } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const level = buildJourney(1) as Level, GROUP = 7701, SLEEPERS = [7712, 7713, 7714, 7715];
/** Heavy and sorcerer let the clock of their IDLE clip stand while they sleep (as a lone heavy does already): how far his breathing has come
 *  is the one thing not compared, for these classes and in this clip only. */
const seen = (a: B): B => {
  const v = { ...a.view() };
  if (v.anim === 'idle' && /Heavy|Sorcerer/.test(a.constructor.name)) delete v.animTime;
  return v;
};
interface Way { side: number; speed: number; fight?: number; leave?: number; alarm?: { id: number; at: number; what: 'notice' | 'hit' | 'wound' }; /** m from their middle at which he turns round and goes back */ turn?: number; steps?: number; ids?: readonly number[] }

function play(way: Way, activation: boolean) {
  const mine = (e: { id: number; groupId: number }) => (way.ids ? way.ids.includes(e.id) : e.groupId === GROUP);
  const L: Level = { ...level, spawns: { ...level.spawns, enemies: level.spawns.enemies.filter(mine) } };
  const sim = new Sim(L, { activation }), player = components.createPlayer(sim, L) as unknown as Actor & B, runner = new Battles(L);
  components.spawnEnemies(sim, L);
  const five = sim.actors.filter((a) => a !== player) as B[], mid = { x: 0, z: 0 }, updates = new Map<number, number>(), rng = new Rng(9);
  for (const a of five) {
    mid.x += a.pos.x / five.length;
    mid.z += a.pos.z / five.length;
    const up = a.update.bind(a);
    updates.set(a.id, 0);
    a.update = (c: SimContext) => { updates.set(a.id, updates.get(a.id)! + 1); up(c); };
  }
  // (warnings are numbered on from one simulation to the next, and two owners may have the same number: here by their first showing, for each owner)
  const tells = new Map<string, number>();
  const numbered = (p: B): B => {
    if (!p || typeof p.tellId !== 'number') return p;
    const k = `${p.ownerId}:${p.tellId}`;
    if (!tells.has(k)) tells.set(k, tells.size + 1);
    return { ...p, tellId: tells.get(k) };
  };
  const rows: string[] = [], events: string[] = [], noticed = new Map<number, number>(), slept = new Map<number, number>();
  let hits = 0, away = NaN, late = 0, stood = 0, dozed = 0;
  sim.events.onAny((type: string, p: B) => { events.push(`${rows.length} ${type} ${JSON.stringify(numbered(p))}`); if (type === 'hit') hits++; });
  const walk = Math.ceil(146 / way.speed / FIXED_DT), fight = way.fight ?? 0, leave = way.leave ?? 0, steps = way.steps ?? walk + fight + leave, sneak = way.speed < 4;
  for (let k = 0; k < steps; k++) {
    let input = scriptedInput(sneak ? ['forward', 'sneak'] : ['forward', 'sprint'], k === 0 && sneak ? ['sneak'] : [], [], way.side + Math.PI);
    if (k < walk || k >= walk + fight || way.turn !== undefined) {
      const gone = way.speed * k * FIXED_DT, d = way.turn !== undefined ? Math.min(150, Math.max(150 - gone, 2 * way.turn - 150 + gone)) : k < walk ? 150 - gone : 200, x = mid.x + Math.sin(way.side) * d, z = mid.z + Math.cos(way.side) * d, b = L.bounds;
      const px = Math.min(b.max.x - 1, Math.max(b.min.x + 1, x)), pz = Math.min(b.max.z - 1, Math.max(b.min.z + 1, z)), t = sim.physics.terrainHeight(px, pz);
      Object.assign(player.pos, { x: px, y: Math.max(t, sim.physics.groundHeight(px, pz, k && k !== walk + fight ? player.pos.y + 0.6 : t + 0.6).y), z: pz });
      if (sneak || k >= walk) player.vel.x = player.vel.y = player.vel.z = 0;
    } else {
      // (he fights: goes for the nearest, cuts, dodges, throws)
      let near = five[0], best = Infinity;
      for (const a of five) { const d = Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z); if (a.alive() && !a.untargetableNow?.() && d < best) { best = d; near = a; } }
      const press: string[] = [];
      if (best < 4 && rng.next() < 0.15) press.push('attack');
      if (rng.next() < 0.02) press.push('dodge');
      if (best > 5 && rng.next() < 0.03) press.push('throw');
      input = scriptedInput(best > 1.6 ? ['forward'] : [], press as never, [], Math.atan2(near.pos.x - player.pos.x, near.pos.z - player.pos.z));
    }
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    if (way.alarm && k === way.alarm.at) {
      const a = five.find((q) => q.id === way.alarm!.id), c = sim.context(input, FIXED_DT);
      away = Math.hypot(player.pos.x - a.pos.x, player.pos.z - a.pos.z);
      if (way.alarm.what === 'wound') a.health.hp -= 1; // (by whatever: nobody is told of the player by it)
      else if (way.alarm.what === 'notice') a.notice(c, { ...player.pos }, 'hit');
      else deliverHit(c, a, makeHit(player, a, { kind: 'shuriken', damage: 1, knockback: 0 }));
    }
    const was = new Map(updates);
    sim.step(input, FIXED_DT);
    runner.step(sim.context(input, FIXED_DT));
    const on = onGround(battleOf(L, GROUP)!.ground!, player.pos.x, player.pos.z);
    if (on) stood++;
    if (stood && !on && updates.get(7713) === was.get(7713)) dozed++;
    for (const a of five) {
      if (updates.get(a.id) === was.get(a.id)) { slept.set(a.id, (slept.get(a.id) ?? 0) + 1); if (k >= walk + fight) late += +(a.id === 7713); }
      if (!noticed.has(a.id) && a.awareness() !== 'unaware') noticed.set(a.id, k);
    }
    rows.push(JSON.stringify(five.map((a) => [a.id, a.pos, a.vel, a.yaw, a.awareness(), a.meter, a.seq ?? a.act ?? a.action, a.hp(), seen(a)])) + JSON.stringify(runner.reports()));
  }
  return { rows, events, noticed: [...noticed].sort((a, b) => a[0] - b[0]), slept, hits, away, late, stood, dozed, five };
}
function same(way: Way, what: string) {
  const off = play(way, false), on = play(way, true);
  expect([...off.slept], 'nobody sleeps without activation').toEqual([]);
  for (let k = 0; k < off.rows.length; k++) if (on.rows[k] !== off.rows[k]) {
    const a = JSON.parse(off.rows[k].slice(0, off.rows[k].lastIndexOf(']') + 1).replace(/\](null|\[.*)$/, ']')), b = JSON.parse(on.rows[k].slice(0, on.rows[k].lastIndexOf(']') + 1).replace(/\](null|\[.*)$/, ']'));
    for (let i = 0; i < a.length; i++) expect(b[i], `${what}: step ${k}, ${a[i][0]}`).toEqual(a[i]);
    expect(on.rows[k], `${what}: step ${k}`).toBe(off.rows[k]);
  }
  expect(on.events, what).toEqual(off.events);
  expect(on.noticed, what).toEqual(off.noticed);
  return { off, on };
}

describe('the mourners, asleep until he comes', () => {
  for (const [gait, speed] of [['running', 10], ['sneaking', 2.6]] as const)
    it(`he comes ${gait} from 150 m on four sides, then fights them: all five the same on every step`, { timeout: 900_000 }, () => {
      let fought = 0, known = 0;
      for (const side of [0.55, 0.55 + Math.PI / 2, 0.55 + Math.PI, 0.55 - Math.PI / 2]) {
        const { off, on } = same({ side, speed, fight: 900, leave: 600 }, `${gait} from ${side.toFixed(2)}`);
        for (const id of SLEEPERS) expect(on.slept.get(id) ?? 0, `${id} did sleep`).toBeGreaterThan(speed > 4 ? 150 : 600);
        fought += off.hits;
        known += off.noticed.length;
        // the latch: he has known of the player, so he sleeps no more by this rule, though the player is 200 m away
        if (off.noticed.length) expect(on.late, 'phantom asleep after the fight').toBe(0);
        console.log(`[mourners] ${gait} from ${side.toFixed(2)}: noticed ${off.noticed.map(([i, k]) => `${i}@${k}`).join(' ') || 'nobody'}, hits ${off.hits}, slept ${SLEEPERS.map((i) => `${i}:${on.slept.get(i)}`).join(' ')}`);
      }
      expect(known, 'they notice him').toBeGreaterThan(4);
      expect(fought, 'there was a fight').toBeGreaterThan(10);
    });

  for (const id of SLEEPERS) for (const what of ['notice', 'hit'] as const)
    it(`${id} given the alarm from afar (${what}), at 130 m and at 80 m: the same on every step`, { timeout: 600_000 }, () => {
      for (const seconds of [2, 7]) {
        const at = Math.round(seconds / FIXED_DT), { off, on } = same({ side: 0.55, speed: 10, steps: at + 600, alarm: { id, at, what } }, `${id} ${what} after ${seconds} s`);
        expect(on.away).toBeGreaterThan(seconds < 5 ? 110 : 60);
        console.log(`[mourners] ${what} to ${id} at ${off.away.toFixed(0)} m: ${JSON.parse(off.rows[at].replace(/\](null|\[[^\]]*\])$/, ']')).map((q: B) => `${q[0]} ${q[4]}`).join(', ')}`);
      }
    });

  // (the Combat coder, 2026-12-25: a battle may begin with nobody alert yet)
  it('he steps on their ground and off it again: from then on the phantom keeps running, noticed or not', { timeout: 900_000 }, () => {
    const post = level.spawns.enemies.filter((e) => e.groupId === GROUP), mid = { x: post.reduce((n, e) => n + e.pos.x, 0) / post.length, z: post.reduce((n, e) => n + e.pos.z, 0) / post.length };
    for (const side of [0.55, 0.55 + Math.PI / 2, 0.55 + Math.PI, 0.55 - Math.PI / 2]) {
      let edge = 150;
      while (edge > 0 && !onGround(battleOf(level, GROUP)!.ground!, mid.x + Math.sin(side) * edge, mid.z + Math.cos(side) * edge)) edge -= 0.25;
      const turn = edge - 0.75, { on } = same({ side, speed: 2.6, turn, steps: Math.ceil((2 * (150 - turn)) / 2.6 / FIXED_DT) }, `on and off, ${side.toFixed(2)}`);
      console.log(`[mourners] on and off from ${side.toFixed(2)}: edge at ${edge} m, ${on.stood} steps on it, noticed ${on.noticed.map(([i, k]) => `${i}@${k}`).join(' ') || 'nobody'}, slept 7713:${on.slept.get(7713)}, after it ${on.dozed}`);
      expect(on.stood, 'steps on their ground').toBeGreaterThan(5);
      expect(on.slept.get(7713) ?? 0, 'asleep before it').toBeGreaterThan(600);
      expect(on.dozed, 'asleep after it').toBe(0);
    }
  });
  for (const id of SLEEPERS)
    it(`${id} is wounded while they sleep: the same on every step`, { timeout: 600_000 }, () => {
      const at = Math.round(2 / FIXED_DT), { off, on } = same({ side: 0.55, speed: 10, steps: at + 600, alarm: { id, at, what: 'wound' } }, `${id} wounded`);
      expect(on.slept.get(7713) ?? 0, 'asleep before it').toBeGreaterThan(60);
      expect(off.noticed.length, 'the runner tells them').toBeGreaterThan(0);
    });
});
