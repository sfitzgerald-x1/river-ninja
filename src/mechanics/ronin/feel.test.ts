// HE NEVER STALLS OVER A PLAYER HE CANNOT SEE (the bench's timeouts in his real shrine): perched on the shrine's 4.2 m
// deck over a player in the kick lane below it, the deck's edge hid every sight point, his attack gate wanted `seen`, his
// "feels a player right next to him" reached only 3.5 m — and both held their distance to the 180 s cap. An ENGAGED
// player within RONIN_AI.feel (his hold + 1 m, in plan) counts as seen whatever blocks the line. It changes nothing for a
// player he has not engaged, or a phased one; and it never lets him hit through a solid (every attack keeps its own line).
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { RONIN_AI } from './ronin';
import { at, engage, graveyard, RONIN_ID, roninSpawns, setup, solid } from './testkit';

const sturdy = (w: { player: unknown }) => {
  const ph = (w.player as { health: { hp: number; max: number } }).health;
  ph.max = ph.hp = 999;
};
const attacking = (s: string) => s === 'stepVanish' || s === 'stepTell' || s === 'dashWindup' || s === 'dash';

describe('feel: an engaged player close by in plan counts as seen', () => {
  it('THE TRACED SCENE: on a 4.2 m deck over a player 3.8 m away in the lane below its edge, he attacks within 3 s', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-4, 0, 1, 4, 4.2, 4), 'stone', 'deck'));
    const w = setup(roninSpawns(0, at(0, 4.2, 2.5)), at(0, 0, -1.3), level, 0);
    sturdy(w);
    w.run(0.05);
    engage(w);
    expect(RONIN_AI.feel).toBeGreaterThan(3.8);
    let attacked = false;
    for (let i = 0; i < 180 && !attacked; i++) {
      w.step();
      attacked = attacking(w.ronin.debug().state);
    }
    expect(attacked).toBe(true);
  });
  it('a player he has NOT engaged, 3 m away behind a wall he cannot see through: he stays dormant (feel is for an engaged player)', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-4, 0, 0.2, 4, 3, 0.8), 'stone', 'wall'));
    const w = setup(roninSpawns(0, at(0, 0, 2)), at(0, 0, -1), level, Math.PI);
    w.run(3);
    expect(w.ronin.debug().state).toBe('dormant');
    expect(w.events('bossEngaged')).toHaveLength(0);
  });
  it('a PHASED player 3 m away: lost, not felt (no attack but the one lost-strike rule allows)', () => {
    const w = setup(roninSpawns(0, at(0, 0, 2)), at(0, 0, -1), graveyard(), 0);
    sturdy(w);
    w.run(0.05);
    engage(w);
    (w.player as unknown as { stealth(): unknown }).stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 0, phased: true });
    w.run(0.2);
    expect(w.ronin.debug().lostPlayer).toBe(true);
    // (perceive returns before the feel rule for a phased player: `seen` is never set by it)
    expect((w.ronin as unknown as { seen: boolean }).seen).toBe(false);
  });
  it('he never HITS THROUGH A SOLID: a 3 m wall between them at 4 m — every cut or dash that lands has a clear line from where he struck', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-5, 0, 0.7, 5, 3, 1.3), 'stone', 'wall'));
    const w = setup(roninSpawns(0, at(0, 0, 3)), at(0, 0, -1), level, 0);
    sturdy(w);
    w.run(0.05);
    engage(w);
    const lines: boolean[] = [];
    w.sim.events.on('hit', (e) => {
      if (e.attackerId !== RONIN_ID || e.targetId !== w.player.id) return;
      const r = w.ronin.pos;
      const p = w.player.pos;
      lines.push(w.sim.physics.lineOfSight({ x: r.x, y: r.y + 1.2, z: r.z }, { x: p.x, y: p.y + 1.0, z: p.z }));
    });
    w.run(12);
    expect(lines.length).toBeGreaterThan(0); // (he does strike: from his portals on the player's side)
    expect(lines.every((x) => x)).toBe(true);
  });
});
