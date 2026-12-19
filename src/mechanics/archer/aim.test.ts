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

// A HAZARD RETURN IS A RESPAWN FOR EVERYTHING OF THE ARCHER's (the enemies reviewer's boundary-water case): the arrow
// loosed before the return is cut and its landing reservation cleared — the next draw is a new shot with its full draw;
// a Phase step, an air dash and a knock do not cut an arrow in flight.
describe('a hazard return cuts the arrow already in flight', () => {
  const live = (w: ReturnType<typeof arena>) => w.kit.projectiles().filter((p) => p.alive() && p.view().kind === 'arrow' && !p.view().stuck);
  const until = (w: ReturnType<typeof arena>, f: () => boolean, sec = 6) => {
    w.run(sec, undefined, f);
    expect(f()).toBe(true);
  };
  it('stepping into boundary water after a release: the pre-return arrow is cut (no hit), and the next draw is not held by it', () => {
    const water = { id: 996, kind: 'deepWater' as const, box: box3(0.47, -1, 17, 4, 2, 23) };
    const w = arena([archerSpawn(322, at(0, 0, 0), 0)], at(0, 0, 20), { level: flatLevel([], [water]), player: 'real' });
    w.step();
    w.alertAll();
    until(w, () => live(w).length === 1);
    const pl = w.player as unknown as { hazardReturns: number };
    w.setCamera(Math.PI / 2);
    w.run(0.35, w.input(['forward', 'sprint']), () => pl.hazardReturns > 0);
    expect(pl.hazardReturns).toBe(1);
    w.step();
    expect(live(w)).toHaveLength(0); // cut
    w.run(0.7);
    expect(w.arrowHits()).toHaveLength(0);
    // the reservation cleared: a new draw follows by the archer's own cooldown, and its arrow is loosed
    const d0 = w.events('enemyTelegraph', (q) => q.kind === 'shoot').length;
    const r0 = w.releases().length;
    w.run(6, undefined, () => w.releases().length > r0);
    console.log(`[aim] water return: old arrow cut; next draw ${w.events('enemyTelegraph', (q) => q.kind === 'shoot').length - d0}, released ${w.releases().length - r0}`);
    expect(w.releases().length).toBeGreaterThan(r0);
  });
  it.each(['phase', 'dash', 'knock'] as const)('a %s while an arrow is in flight does not cut it', (mode) => {
    const w = arena([archerSpawn(323, at(0, 0, 0), 0)], at(-3, 0, 20), { level: flatLevel([]), player: 'real', playerYaw: Math.PI / 2 });
    const p = w.player as unknown as { grantAbility(id: 'phase'): void; receiveHit: (h: unknown, c: unknown) => unknown };
    p.grantAbility('phase');
    w.setCamera(Math.PI / 2);
    w.step();
    w.alertAll();
    until(w, () => live(w).length === 1);
    if (mode === 'phase') w.step(w.input(['forward', 'sprint', 'ability3'], ['ability3']));
    if (mode === 'dash') {
      w.step(w.input(['jump'], ['jump']));
      w.run(0.1);
      w.step(w.input(['forward', 'dodge'], ['dodge']));
    }
    if (mode === 'knock') {
      p.receiveHit({ attackerId: 323, kind: 'enemySlash', damage: 1, knockback: at(450, 0, 0), pos: { ...w.archers[0].pos }, heavy: true }, w.ctx());
      w.step();
    }
    expect(live(w)).toHaveLength(1);
  });
});
