// B-RESUME.3: (1) a second LIVE actor with an id already live is REJECTED in every build before it registers anything —
// inert (no handler, no squad, no event, not alive); the original keeps its membership and handlers over 600 ticks. Run
// here as a production build (dev additionally throws: resume2Review's `live same-id` cases). (3) `retire` on a
// VANISHED phantom and on a Ronin mid-evade (bodyless — `alive()` false for the phantom) is the full teardown.
import { afterEach, expect, test, vi } from 'vitest';
import { squadFor } from '../../enemies';
import { at, debugOf, rig, type Body, type Kind } from './resume2Rig';

const handlers = (sim: { events: unknown }): number => {
  const b = sim.events as { handlers: Map<unknown, Set<unknown>>; anyHandlers: Set<unknown> };
  let n = b.anyHandlers.size;
  for (const s of b.handlers.values()) n += s.size;
  return n;
};
afterEach(() => vi.unstubAllEnvs());

const cases: [Kind, number, string][] = [
  ['master', 0, 'Shogun master'],
  ['master', 1, 'heavy (his guard)'],
  ['ronin', 0, 'Hollow Ronin'],
  ['ronin', 1, 'phantom'],
  ['legacy', 0, 'legacy Shogun'],
];
for (const [kind, index, name] of cases)
  test(`PRODUCTION: a live same-id ${name} is inert; the original keeps everything for 600 ticks`, () => {
    vi.stubEnv('PROD', true);
    expect(import.meta.env.PROD).toBeTruthy();
    const w = rig(kind, at(0, 0, -6));
    w.run(30);
    const old = w.group[index];
    const sq = squadFor(w.sim.physics, w.spawns[0].groupId);
    const member = sq.members.get(old.id);
    const before = handlers(w.sim);
    const dup = w.make(w.spawns[index]) as Body;
    const dupState0 = JSON.stringify(debugOf(dup));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      w.sim.add(dup);
      dup.notice(w.ctx(), w.player.pos, 'boss');
      for (let i = 0; i < 600; i++) {
        w.player.heal(w.player.maxHp());
        w.step();
      }
      console.log(`[dup] ${name}: logs ${error.mock.calls.length} alive ${dup.alive()} inert ${(dup as unknown as { inert: boolean }).inert} handlers ${before} → ${handlers(w.sim)} membership kept ${sq.members.get(old.id) === member}`);
      expect(error).toHaveBeenCalledTimes(1);
      expect((dup as unknown as { inert: boolean }).inert).toBe(true);
      expect(dup.alive()).toBe(false);
      expect(JSON.stringify(debugOf(dup))).toBe(dupState0); // it never acted
      expect(sq.members.get(old.id)).toBe(member); // (undefined for a squad-less boss: still nothing of the duplicate)
      expect(handlers(w.sim)).toBe(before); // the duplicate registered nothing
      expect(w.sim.actors.includes(old)).toBe(true);
      // retire on the inert duplicate releases nothing of the original's
      const held = sq.melee.has(old.id) || sq.members.has(old.id);
      (dup as unknown as { retire(c: unknown): void }).retire(w.ctx());
      expect(sq.melee.has(old.id) || sq.members.has(old.id)).toBe(held);
    } finally {
      error.mockRestore();
    }
  });

test('retire on a VANISHED phantom (alive() false, not dead) is the full teardown: its handlers gone, nothing fires after', () => {
  const w = rig('ronin', at(0, 0, -6));
  w.run(30);
  const ph = w.group[1] as unknown as { debug(): { seq: string }; alive(): boolean; dead: boolean; respawned: boolean; gateClosed: boolean; retire(c: unknown): void };
  w.group[0].notice(w.ctx(), w.player.pos, 'boss');
  (w.group[1] as Body).notice(w.ctx(), w.player.pos, 'group');
  expect(w.until(() => ['vanish', 'gone', 'limbo'].includes(ph.debug().seq) && !ph.alive(), 900)).toBe(true);
  expect(ph.dead).toBe(false);
  const before = handlers(w.sim);
  ph.retire(w.ctx());
  expect(before - handlers(w.sim)).toBe(2); // playerRespawn + gate
  const g = ph.gateClosed;
  w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } });
  w.sim.events.emit('gate', { fortId: w.fort, closed: !g });
  expect(ph.respawned).toBe(false);
  expect(ph.gateClosed).toBe(g);
});

test('retire on the Ronin mid-evade (vanished) is the full teardown: his handler gone, bossDisengaged, nothing fires after', () => {
  const w = rig('ronin', at(0, 0, -6));
  w.run(30);
  const r = w.group[0] as unknown as { debug(): { state: string }; retire(c: unknown): void; gateClosed: boolean; bossInfo(): { engaged: boolean } };
  w.group[0].notice(w.ctx(), w.player.pos, 'boss');
  w.run(5);
  w.damage(w.group[0], 5); // poised: he evades (vanishes)
  expect(r.debug().state).toBe('evade');
  const before = handlers(w.sim);
  const dis = w.events('bossDisengaged').length;
  r.retire(w.ctx());
  expect(before - handlers(w.sim)).toBe(2); // gate, and playerDied (announced tells: settled on the tick he dies)
  expect(w.events('bossDisengaged').length).toBe(dis + 1);
  const g = r.gateClosed;
  w.sim.events.emit('gate', { fortId: w.fort, closed: !g });
  expect(r.gateClosed).toBe(g);
});
