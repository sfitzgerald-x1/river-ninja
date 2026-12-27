import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { Battles } from './battle';
import { squadFor } from './squad';
import { at, flatLevel, setup, spawn } from './testkit';

it('summer: a short knight turn cannot shorten the later caster’s warp quiet; his fall cancels only the cast rest', () => {
  const level = flatLevel(), box = box3(-20, -1, -20, 20, 8, 20), knight = 3110, caster = 3105;
  level.battles = [{ groupId: 1, gap: 0.4, ground: [box], lanes: { far: [caster], sep: 1.5 },
    acts: [{ keeper: knight, mains: [knight, caster], ends: 'all', caster,
      later: [{ ids: [caster], when: { kind: 'engagedOn', id: knight, box, anywaySec: 1 } }],
      casterHold: { caster, whileAlive: knight, box, rest: 10 } }] }];
  level.spawns.enemies = [spawn(knight, at(2, 0, 0), 0), spawn(caster, at(0, 0, 10), 0)];
  const w = setup(level.spawns.enemies, at(0, 0, 0), level), battles = new Battles(level);
  w.player.grounded = true;
  const turn = squadFor(w.sim.physics, 1).turn!;
  for (let f = 0; f <= 19 * 60; f++) {
    const time = f * FIXED_DT;
    if (f === 60) turn.begin(knight, time, time + 1);
    if (f === 72) turn.end(knight, time);
    if (f === 240 || f === 1020) turn.begin(caster, time, time + 3);
    if (f === 360 || f === 1080) turn.end(caster, time);
    if (f === 1140) w.ninjas[0].health.hp = 0;
    const out = battles.step({ ...w.ctx(), time });
    if (f === 60) expect(out.arrivals?.some(a => a.caster === caster)).toBe(true);
    // Called at 60, landed at 61; his original 90 frames of quiet still run to 151.
    if (f === 72 || f === 150 || f === 959 || f === 1139) expect(turn.heldBack(caster, time), `held at ${f}`).toBe(true);
    if (f === 151 || f === 960 || f === 1140) expect(turn.heldBack(caster, time), `free at ${f}`).toBe(false);
  }
});
