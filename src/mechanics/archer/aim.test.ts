// ARCHER AIM (the lead's ruling after the aim table): (1) the lead is capped at the shared ARCHER.leadSpeedCap 13 m/s
// (it was 9 m/s, under the 12.5 m/s sprint: a sprinter was never hit); (2) A RESPAWN IS KNOWN FROM WHAT HAPPENED —
// the player's `playerRespawn` event or his hazard-return count — never from how far he moved: a Phase step (≈ 6.2 m in
// a tick) no longer reads as a respawn, so a phaser is shot at; a real respawn and a hazard return still reset the
// archer as on main. The distance test stays only for a player that publishes neither signal (a test stub).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action } from '../../core/contract';
import { box3 } from '../../core/math';
import { ARCHER } from '../shared/tuning';
import { arena, archerSpawn, at, flatLevel } from './testkit';

describe('a Phase step is not a respawn', () => {
  it('a sprinting player who Phase-steps every 0.5 s past an alert archer is SHOT AT (the archer never loses him to a "respawn")', () => {
    const w = arena([archerSpawn(300, at(0, 0, 0), 0, { groupId: 3 })], at(-20, 0, 20), { level: flatLevel([]), player: 'real', playerYaw: Math.PI / 2 });
    (w.player as unknown as { grantAbility(id: 'phase'): void }).grantAbility('phase');
    w.setCamera(Math.PI / 2); // running +x, across the archer's view at 20 m
    w.step();
    w.alertAll();
    const a = w.archers[0];
    let steps = 0;
    for (let i = 0; i < Math.round(8 / FIXED_DT); i++) {
      const press: Action[] = i > 0 && i % 30 === 0 ? ['ability3'] : [];
      if (press.length) steps++;
      if (w.player.pos.x > 22) w.setCamera(-Math.PI / 2);
      if (w.player.pos.x < -22) w.setCamera(Math.PI / 2);
      w.step(w.input(['forward', 'sprint', ...press], press));
    }
    console.log(`[aim] phaser: ${steps} step presses, ${w.releases().length} arrows loosed, lost aborts ${a.aborts.lost}, ${a.awareness()}`);
    expect(w.releases().length).toBeGreaterThan(0);
    expect(a.aborts.lost).toBe(0);
  });
  it('a real respawn resets the archer (as on main)', () => {
    const w = arena([archerSpawn(300, at(0, 0, 0), 0, { groupId: 3 })], at(0, 0, 20), { level: flatLevel([]), player: 'real' });
    w.step();
    w.alertAll();
    w.run(0.5);
    expect(w.archers[0].awareness()).toBe('alert');
    const p = w.player as unknown as { respawn(pos: { x: number; y: number; z: number }, ctx: unknown): void };
    p.respawn(at(1, 0, 20), w.ctx()); // (a respawn 1 m off: the distance test would not have caught it)
    w.step();
    expect(w.archers[0].awareness()).not.toBe('alert');
  });
  it('a hazard return resets the archer (as on main), however short the return', () => {
    const kill = { id: 900, kind: 'killVolume' as const, box: box3(2, -1, 18, 4, 2, 22) };
    const w = arena([archerSpawn(300, at(0, 0, 0), 0, { groupId: 3 })], at(0, 0, 20), { level: flatLevel([], [kill]), player: 'real' });
    w.step();
    w.alertAll();
    w.run(0.5);
    expect(w.archers[0].awareness()).toBe('alert');
    const n0 = (w.player as unknown as { hazardReturns: number }).hazardReturns;
    w.player.pos.x = 3; // into the kill volume
    for (let i = 0; i < 5 && (w.player as unknown as { hazardReturns: number }).hazardReturns === n0; i++) w.step();
    expect((w.player as unknown as { hazardReturns: number }).hazardReturns).toBeGreaterThan(n0);
    w.step();
    // the target dropped (searching) on the return — it may re-acquire him at once if it sees him, as on main
    expect(w.events('awareness', (q) => q.enemyId === w.archers[0].id && q.level === 'searching').length).toBeGreaterThan(0);
  });
  it('the lead cap is 13 m/s (a sprint, 12.5 m/s, is led in full)', () => {
    expect(ARCHER.leadSpeedCap).toBe(13);
  });
});
