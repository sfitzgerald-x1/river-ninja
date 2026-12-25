// A LONE GUARD SLEEPS UNNOTICED (`lonePost`; the Mechanics Lead, 2026-12-25): on the real journey the two phantoms who stand alone at
// their posts, 2100 and 2107, notice the player on the very step they do with activation off — he comes from 150 m, once at a run and
// once sneaking — and everything about them is the same on every step of the way: place, state and the whole view.
import { describe, expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { stealthOf } from '../shared/perception';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const level = buildJourney(1) as Level;

/** He comes straight at guard `id` from 150 m along `side` (rad from the guard's front), carried over the ground, to 4 m from him and stands. */
function approach(id: number, speed: number, side: number, activation: boolean, at: number | null = null, what: 'hit' | 'notice' = 'hit') {
  const L: Level = { ...level, spawns: { ...level.spawns, enemies: level.spawns.enemies.filter((e) => e.id === id) } };
  const sim = new Sim(L, { activation }), player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const g = sim.actors.find((a) => a.id === id) as B, post = { ...g.pos }, dir = g.yaw + side;
  let updates = 0, slept = 0, noticed = -1, quiet = 0, close = 0, away = NaN, applied: boolean | null = null;
  const up = g.update.bind(g);
  g.update = (c: SimContext) => { updates++; up(c); };
  const rows: string[] = [], events: string[] = [];
  sim.events.onAny((type: string, p: B) => events.push(`${rows.length} ${type} ${JSON.stringify(p)}`));
  const steps = Math.ceil((146 / speed + 3) / FIXED_DT), sneak = speed < 4;
  for (let k = 0; k < steps; k++) {
    const d = Math.max(4, 150 - speed * k * FIXED_DT), x = post.x + Math.sin(dir) * d, z = post.z + Math.cos(dir) * d;
    // (kept to the level's bounds: the far end of some lines lies outside)
    const b = L.bounds, px = Math.min(b.max.x - 1, Math.max(b.min.x + 1, x)), pz = Math.min(b.max.z - 1, Math.max(b.min.z + 1, z));
    // (the ground he comes from, never a roof or a tree over it; a sneaker has no speed of his own to add, or he would be no sneaker; a runner's makes his noise)
    Object.assign(player.pos, { x: px, y: Math.max(sim.physics.terrainHeight(px, pz), sim.physics.groundHeight(px, pz, k ? player.pos.y + 0.6 : sim.physics.terrainHeight(px, pz) + 0.6).y), z: pz });
    if (sneak) player.vel.x = player.vel.y = player.vel.z = 0;
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    const input = scriptedInput(sneak ? ['forward', 'sneak'] : ['forward', 'sprint'], k === 0 && sneak ? ['sneak'] : [], [], dir + Math.PI);
    if (k === at) {
      away = Math.hypot(player.pos.x - g.pos.x, player.pos.z - g.pos.z);
      const c = sim.context(input, FIXED_DT);
      if (what === 'notice') g.notice(c, { ...player.pos }, 'hit');
      else applied = deliverHit(c, g, makeHit(player, g, { kind: 'shuriken', damage: 1, knockback: 0 })).applied;
    }
    const was = updates;
    sim.step(input, FIXED_DT);
    if (updates === was) slept++;
    if (d <= 40) {
      close++;
      if (stealthOf(player).sneaking) quiet++;
    }
    if (noticed < 0 && (g.awareness() !== 'unaware' || g.meter > 0)) noticed = k;
    rows.push(JSON.stringify([g.pos, g.vel, g.yaw, g.awareness(), g.meter, g.seq, g.view()]));
  }
  return { rows, events, slept, noticed, updates, away, applied, quiet: quiet / close, at: noticed < 0 ? NaN : Math.max(4, 150 - speed * noticed * FIXED_DT) };
}

describe('the lone guards of the journey, asleep far off', () => {
  for (const id of [2100, 2107])
    for (const [gait, speed] of [['running', 10], ['sneaking', 2.6]] as const)
      it(`${id}, he comes ${gait} from 150 m: noticed on the same step, and the same on every step`, { timeout: 300_000 }, () => {
        let seen = 0, quietest = 0;
        for (const side of [0, Math.PI / 2, Math.PI]) {
          const off = approach(id, speed, side, false), on = approach(id, speed, side, true);
          expect(on.noticed).toBe(off.noticed);
          expect(on.events).toEqual(off.events);
          for (let k = 0; k < off.rows.length; k++) if (on.rows[k] !== off.rows[k]) expect(on.rows[k], `side ${side.toFixed(1)}, step ${k}`).toBe(off.rows[k]);
          if (speed > 4) expect(off.quiet).toBe(0);
          quietest = Math.max(quietest, off.quiet);
          expect(off.slept).toBe(0);
          expect(on.slept, 'he did sleep').toBeGreaterThan(speed > 4 ? 200 : 800);
          if (off.noticed >= 0) seen++;
          console.log(`[lone guard] ${id} ${gait}, side ${side.toFixed(1)}: noticed at step ${off.noticed} / ${on.noticed} (${off.at.toFixed(1)} m), sneaking ${(100 * off.quiet).toFixed(0)} %, updates ${off.updates} / ${on.updates}`);
        }
        expect(seen, 'he is noticed on some of the ways').toBeGreaterThan(0);
        // (he really sneaks: all of the last 40 m on one way at least; on others a ledge or a step breaks it off here and there)
        if (speed < 4) expect(quietest).toBeGreaterThan(0.95);
      });

  it('a star from 100 m, while he sleeps, is refused as ever (beyond his leash): the same from that step on', { timeout: 300_000 }, () => {
    for (const id of [2100, 2107]) {
      const at = Math.round(5 / FIXED_DT), off = approach(id, 10, 0, false, at), on = approach(id, 10, 0, true, at);
      expect([on.applied, off.applied]).toEqual([false, false]);
      expect(on.events).toEqual(off.events);
      expect(on.rows).toEqual(off.rows);
      expect(on.slept).toBeGreaterThan(100);
    }
  });

  // (the Combat coder's case: the player has gone far more than a "jump", 6 m, since the guard last looked)
  for (const [where, seconds] of [['130 m off, not updated at all', 2], ['80 m off, every fourth step', 7]] as const)
    it(`alerted out of his sleep, ${where}: he stays alert, the same on every step`, { timeout: 300_000 }, () => {
      for (const id of [2100, 2107]) {
        // (a line that ends on another battle's ground will not do: nobody is told of a player beyond its edge, awake or asleep. The Watch's lies in front of 2107)
        const at = Math.round(seconds / FIXED_DT), far = seconds < 5 ? 120 : 60;
        const lines = [0, Math.PI / 2, Math.PI, -Math.PI / 2].map((side) => ({ side, off: approach(id, 10, side, false, at, 'notice') }));
        const line = lines.find(({ off }) => off.away > far && JSON.parse(off.rows[at])[3] === 'alert');
        expect(line, `${id}: a line on which one who is awake takes the alarm`).toBeDefined();
        const { side, off } = line!, on = approach(id, 10, side, true, at, 'notice');
        expect(on.away).toBeGreaterThan(far);
        expect(JSON.parse(on.rows[at])[3]).toBe('alert');
        expect(JSON.parse(on.rows[at + 2])[3]).toBe('alert');
        expect(on.events).toEqual(off.events);
        expect(on.rows).toEqual(off.rows);
        expect(on.slept).toBeGreaterThan(60);
      }
    });
});
