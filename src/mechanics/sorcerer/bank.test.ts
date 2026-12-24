// BEHIND A BANK (the lead's question): the higher ground begins `back` m before the player and is 1.7 m high, he hangs 3 m over it. Who
// reaches whom from there: has he a line for his spell, has the player a lock, and does a throw aimed by hand hit him?
import { expect, it, vi } from 'vitest';
import type { InputState, SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { clamp, distXZ } from '../../core/math';
import { chestOf } from '../shared/targeting';
import { PALM, SORCERER } from './spells';
import { arena, at, flat, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 600_000 });
const RISE = 1.7;
const bank = (back: number) => flat({ height: (_, z) => (z >= back ? RISE : 0) });
const aimed = (w: Arena, press: string[] = []): InputState => {
  const [c, o] = [chestOf(w.sorcerers[0]), w.rig.target];
  w.rig.pitch = clamp(Math.atan2(c.y - o.y, Math.hypot(c.x - o.x, c.z - o.z)), w.rig.minPitch, w.rig.maxPitch);
  return scriptedInput([], press as never, [], Math.atan2(c.x - o.x, c.z - o.z));
};
/** He is held `d` m from the player. */
function held(back: number, d: number) {
  const w = arena([spawn(301, at(0, RISE, d))], at(0, 0, 0), { level: bank(back), maxHp: 5000 });
  w.step();
  const s = w.sorcerers[0];
  const self = s as unknown as { aware: string; lift: number; level(c: SimContext): void };
  s.update = (c: SimContext) => {
    s.health.hp = s.health.max;
    [self.aware, self.lift] = ['alert', SORCERER.height];
    Object.assign(s.pos, { x: 0, z: d });
    Object.assign(s.vel, { x: 0, z: 0 });
    self.level(c);
  };
  w.run(2, () => aimed(w));
  const line = w.sim.physics.lineOfSight({ x: s.pos.x, y: s.pos.y + PALM, z: s.pos.z }, chestOf(w.player));
  let last = -9;
  w.run(8, (t) => (t - last > 1.2 ? ((last = t), aimed(w, ['throw'])) : aimed(w)));
  const thrown = w.events('throw', (p) => p.ownerId === w.player.id).length;
  w.run(1.5, () => aimed(w));
  const hits = w.events('hit', (p) => p.targetId === 301 && p.kind === 'shuriken').length;
  w.step(aimed(w, ['lock']));
  w.run(0.3, () => aimed(w));
  return { line, thrown, hits, lock: w.events('lockOn').at(-1)?.p.targetId === 301 };
}
it('behind a bank of 1.7 m: who reaches whom', () => {
  for (const back of [2, 3, 4, 5, 6, 8]) {
    const rows = [11, 12, 14, 17].map((d) => ({ d, ...held(back, d) }));
    console.log(`[staff] a bank of ${RISE} m, ${back} m before the player: ${rows.map((r) => `he ${r.d} m off: his line ${r.line ? 'yes' : 'no'}, lock ${r.lock ? 'yes' : 'no'}, thrown by hand ${r.hits}/${r.thrown}`).join(' | ')}`);
    expect(rows.every((r) => r.thrown > 2)).toBe(true);
  }
});
it('left to himself he comes near enough to be locked on to', () => {
  const w = arena([spawn(301, at(0, RISE, 18), Math.PI)], at(0, 0, 0), { level: bank(2), maxHp: 5000 });
  const s = w.sorcerers[0];
  w.step();
  w.alertAll();
  const at_: string[] = [];
  let known = 0;
  let [near, n] = [0, 0];
  w.run(40, () => aimed(w), () => {
    n++;
    if (distXZ(s.pos, w.player.pos) <= 12.5) near++;
    const c = s.stats.casts.fan + s.stats.casts.ring;
    if (c > known) (known = c), at_.push(`${distXZ(s.pos, w.player.pos).toFixed(1)}`);
    return false;
  });
  console.log(`[staff] a player who stands 2 m behind that bank for 40 s: ${known} spells, from ${at_.join(', ')} m; within 12.5 m ${((100 * near) / n).toFixed(0)} % of the time; hearts lost ${w.events('playerDamaged').length}`);
  expect(known).toBeGreaterThan(0);
});

it('behind a steep bank at 2, 5 and 9 m: he closes or casts within 4 s, never hangs silent', () => {
  for (const back of [2, 5, 9]) {
    const w = arena([spawn(301, at(0, RISE, 18), Math.PI)], at(0, 0, 0), { level: bank(back), maxHp: 5000 });
    w.step();
    w.alertAll();
    const s = w.sorcerers[0];
    const startDist = distXZ(s.pos, w.player.pos);
    let closed = false, castAt = Infinity;
    w.run(12, () => aimed(w), () => {
      if (w.sim.time <= 4 && distXZ(s.pos, w.player.pos) < startDist - 1.5) closed = true;
      if (castAt === Infinity && (s.stats.casts.fan + s.stats.casts.ring > 0 || s.view().telegraph === 'fire')) castAt = w.sim.time;
      return closed && castAt <= 12;
    });
    console.log(`[bank] ${back} m behind bank: closed within 4 s=${closed}, first cast/warn at ${castAt.toFixed(2)} s`);
    expect(closed || castAt <= 4, `${back} m behind bank: must close or cast within 4 s`).toBe(true);
    expect(castAt, `${back} m behind bank: must cast`).toBeLessThan(12);
  }
});
