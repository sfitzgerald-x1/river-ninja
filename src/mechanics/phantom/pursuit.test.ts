// THE WHITE ASSASSINS' PURSUIT (`EnemySpawn.ambush.pursue` / `pursuePath`, the contract text of #406 as the Mechanics
// Lead ruled it). Once its ROAD trigger springs it a pursuing group has no distance leash; it ENDS on (a) shelter (a fort's
// seal / gate box, a resume shrine's reach), (b) a 'hazard' / 'water' return ('unstuck' does not end it), (c) 3 s outside
// the 25 m corridor within the trailing 10 s (cumulative), (d) 10 s since the first completed appear search that found
// nothing, (e) his death — and then its living members go home hidden, re-armed, at their current health. ONE PURSUIT:
// while it lives every other pursuing group's road trigger is SUPPRESSED (not queued) — so a sprinter who never fights is
// chased by the FIRST group only and passes the others; the step the slot frees he is checked against those triggers
// again. A hit on a hidden member wakes a second group as today, on today's leash, never a second pursuit.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { PHANTOM_AI, pursuitAuthoringErrors } from './phantom';
import { box3 } from '../../core/math';
import { at, flatLevel, setup, solid, spawn } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
const level = (extra: Partial<Level> = {}): Level => ({ ...flatLevel(), paths: [ROAD], ...extra });
const pursuer = (id: number, x: number, z: number, g: number, road: { x: number; y: number; z: number }, path: string | null = 'road', pursue = true) =>
  spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: g, ambush: { at: road, radius: 5, ...(pursue ? { pursue: true, ...(path !== null ? { pursuePath: path } : {}) } : {}) } as B });
const trio = (g: number, z: number, path: string | null = 'road', pursue = true) => {
  const road = at(0, 0, z);
  return [pursuer(g * 100 + 1, -6, z + 4, g, road, path, pursue), pursuer(g * 100 + 2, 6, z + 4, g, road, path, pursue), pursuer(g * 100 + 3, 0, z + 9, g, road, path, pursue)];
};
const put = (w: ReturnType<typeof setup>, x: number, z: number, y = 0) => Object.assign((w.player as B).pos, { x, y, z });
const awakeOf = (w: ReturnType<typeof setup>, g: number) => (w.phantoms as B[]).filter((ph) => ph.groupId === g && !ph.dead && ph.awareness() !== 'unaware').length;
const springs = (w: ReturnType<typeof setup>, g: number) => w.events('ambush', (e) => e.groupId === g).length;
const pursuing = (w: ReturnType<typeof setup>, g: number) => (w.phantoms as B[]).some((ph) => ph.groupId === g && !ph.dead && ph.pursuingNow);
/** Steps `s` seconds with the player kept alive (stub hp topped up) and held at (x, z). */
function hold(w: ReturnType<typeof setup>, s: number, x?: number, z?: number, each?: (i: number) => void) {
  for (let i = 0; i < Math.round(s * 60); i++) {
    (w.player as B).health.hp = (w.player as B).health.max;
    if (x !== undefined) put(w, x, z!);
    each?.(i);
    w.step();
  }
}
// (its death, as a kill delivers it: a member inside its portal cannot be hit, so the test kills each directly)
const killGroup = (w: ReturnType<typeof setup>, g: number) => {
  for (const ph of w.phantoms as B[]) if (ph.groupId === g && !ph.dead) ph.die(w.ctx(), false);
};
const rig = (spawns: EnemySpawn[], lvl = level()) => {
  const w = setup(spawns, at(0, 0, -56), lvl, 0);
  w.run(0.3);
  return w;
};

describe('the white assassins: pursuit (ambush.pursue)', () => {
  it('the contract numbers (#406): corridor 25 m, 3 s outside within the trailing 10 s, 10 s with no appear point', () => {
    expect(PHANTOM_AI.pursueCorridor).toBe(25);
    expect(PHANTOM_AI.pursueOutside).toBe(3);
    expect(PHANTOM_AI.pursueWindow).toBe(10);
    expect(PHANTOM_AI.pursueNoGround).toBe(10);
  });

  it('a road-sprung pursuing group has NO distance leash: 40 m from its point and its posts it is still awake and pursuing', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    expect(springs(w, 1)).toBe(1);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 8, 0, 12); // 42 m up the road: beyond the 18 m ambush leash and the 30 m post leash
    expect(awakeOf(w, 1)).toBe(3);
    expect(pursuing(w, 1)).toBe(true);
    // it came to him (its portals arrive near him)
    const near = w.events('teleport', (e: B) => e.phase === 'appear' && Math.hypot(e.to.x, e.to.z - 12) < 8).length;
    console.log(`[pursuit] 42 m from its point: ${awakeOf(w, 1)} awake, ${near} arrivals near him`);
    expect(near).toBeGreaterThan(0);
  });

  it('ONE PURSUIT: a sprinter who never fights is chased by the FIRST group only — the second group’s trigger is suppressed (not queued) and does not spring behind him later', () => {
    const w = rig([...trio(1, -30), ...trio(2, 10)]);
    hold(w, 1.0, 0, -32);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 2, 0, 10); // through group 2's trigger
    expect(springs(w, 2)).toBe(0);
    expect(awakeOf(w, 2)).toBe(0);
    hold(w, 1, 0, 30); // past it
    killGroup(w, 1); // the slot frees with him OUTSIDE group 2's trigger
    hold(w, 2, 0, 30);
    expect(springs(w, 2)).toBe(0); // not queued: it does not spring behind him
    hold(w, 1, 0, 10); // he re-enters
    expect(springs(w, 2)).toBe(1);
    expect(pursuing(w, 2)).toBe(true);
  });

  it('the slot freeing RECHECKS the suppressed triggers at once: standing in group 2’s trigger, the last of group 1 dies → group 2 springs within a step', () => {
    const w = rig([...trio(1, -30), ...trio(2, 10)]);
    hold(w, 1.0, 0, -32);
    hold(w, 1.5, 0, 10);
    expect(springs(w, 2)).toBe(0);
    killGroup(w, 1);
    let steps = 0;
    for (; steps < 5 && springs(w, 2) === 0; steps++) hold(w, 1 / 60, 0, 10);
    console.log(`[pursuit] group 2 sprang ${steps} step(s) after the slot freed`);
    expect(springs(w, 2)).toBe(1);
    expect(steps).toBeLessThanOrEqual(1);
  });

  it('a SECOND group woken by a HIT fights on today’s leash: it does not pursue and does not take the slot', () => {
    const w = rig([...trio(1, -30), ...trio(2, 10)]);
    hold(w, 1.0, 0, -32);
    const hidden = (w.phantoms as B[]).find((ph) => ph.groupId === 2)!;
    deliverHit(w.ctx(), hidden, makeHit(w.player, hidden, { kind: 'shuriken', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    hold(w, 0.5, 0, -32);
    expect(springs(w, 2)).toBe(1);
    expect(awakeOf(w, 2)).toBeGreaterThan(0);
    expect(pursuing(w, 2)).toBe(false);
    expect(pursuing(w, 1)).toBe(true);
  });

  it("ENDS: a 'hazard' or 'water' return ends it — the group goes home hidden at its CURRENT health; 'unstuck' does not", () => {
    for (const reason of ['unstuck', 'hazard', 'water'] as const) {
      const w = rig(trio(1, -30));
      hold(w, 1.0, 0, -32);
      const hurt = (w.phantoms as B[])[0];
      deliverHit(w.ctx(), hurt, makeHit(w.player, hurt, { kind: 'swipe', damage: 5, poiseDamage: 0, heavy: false, knockback: 0 }));
      const hp = hurt.hp();
      hold(w, 0.5, 0, -10);
      w.sim.events.emit('playerReturned', { pos: { ...(w.player as B).pos }, reason });
      hold(w, 0.5, 0, -10);
      if (reason === 'unstuck') expect(pursuing(w, 1)).toBe(true);
      else {
        expect(pursuing(w, 1)).toBe(false);
        expect(awakeOf(w, 1)).toBe(0);
        expect(hurt.hp()).toBe(hp); // road enemies do not heal
      }
    }
  });

  it('ENDS: a resume shrine’s reach (within 4 m); and a player standing in the trigger when it re-arms must leave it before it springs again', () => {
    const w = rig(trio(1, -30), level({ checkpoints: [{ id: 9, pos: at(0, 0, 20), shrine: true, name: 'test shrine' }] }));
    hold(w, 1.0, 0, -32);
    hold(w, 2, 0, 10);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 0.3, 0, 17); // 3 m from the shrine
    expect(pursuing(w, 1)).toBe(false);
    expect(awakeOf(w, 1)).toBe(0);
    // re-arm while he stands in the trigger: it ends by a hazard return there
    hold(w, 0.5, 0, -32);
    expect(springs(w, 1)).toBe(2);
    w.sim.events.emit('playerReturned', { pos: at(0, 0, -32), reason: 'hazard' });
    hold(w, 2, 0, -32); // still inside the trigger after the re-arm
    expect(springs(w, 1)).toBe(2);
    hold(w, 0.5, 0, -22); // out (beyond radius + 1)…
    hold(w, 0.5, 0, -32); // …and back in
    expect(springs(w, 1)).toBe(3);
  });

  it('ENDS: 3 s outside the corridor within the trailing 10 s — CUMULATIVE: stepping over the line and back does not reset it', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    const t0 = w.sim.time;
    let endAt = -1;
    // 0.5 s outside (x 30), 0.5 s inside (x 20), repeated
    for (let i = 0; i < 60 * 12 && endAt < 0; i++) {
      (w.player as B).health.hp = (w.player as B).health.max;
      put(w, Math.floor(i / 30) % 2 === 0 ? 30 : 20, -10);
      w.step();
      if (!pursuing(w, 1)) endAt = w.sim.time - t0;
    }
    console.log(`[pursuit] in / out across the corridor every 0.5 s: ended after ${endAt.toFixed(2)} s`);
    expect(endAt).toBeGreaterThan(5.4);
    expect(endAt).toBeLessThan(6.2);
  });

  it('ENDS: his death', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    w.sim.events.emit('playerDied', { pos: at(0, 0, -32) });
    hold(w, 0.2, 0, -10);
    expect(pursuing(w, 1)).toBe(false);
  });

  it('NO GROUND: on a pillar top with no appear point near him nothing is started; it ends 10 s after the first completed search that found none', () => {
    const w = rig(trio(1, -30), level({ ...flatLevel([solid(box3(-0.6, 0, 9.4, 0.6, 12, 10.6))]), paths: [ROAD] }));
    hold(w, 1.0, 0, -32);
    const swipes = w.events('swipe').length;
    const t0 = w.sim.time;
    let endAt = -1;
    for (let i = 0; i < 60 * 16 && endAt < 0; i++) {
      (w.player as B).health.hp = (w.player as B).health.max;
      put(w, 0, 10, 12);
      w.step();
      if (!pursuing(w, 1)) endAt = w.sim.time - t0;
    }
    console.log(`[pursuit] on the pillar: ended after ${endAt.toFixed(2)} s; swipes meanwhile ${w.events('swipe').length - swipes}`);
    expect(endAt).toBeGreaterThan(PHANTOM_AI.pursueNoGround - 0.1);
    expect(endAt).toBeLessThan(PHANTOM_AI.pursueNoGround + 4);
  });

  it('AUTHORING: a missing, unknown or conflicting path is reported, and the WHOLE group falls back to today’s leash at run time', () => {
    const bad = (path: string | null, mix = false) => {
      const g = trio(1, -30, path);
      if (mix) (g[2].ambush as B).pursuePath = 'other';
      return g;
    };
    const lv = (sp: EnemySpawn[]) => level({ spawns: { ...flatLevel().spawns, enemies: sp } });
    expect(pursuitAuthoringErrors(lv(trio(1, -30)))).toEqual([]);
    expect(pursuitAuthoringErrors(lv(bad(null))).join(' ')).toMatch(/names no pursuePath/);
    expect(pursuitAuthoringErrors(lv(bad('nowhere'))).join(' ')).toMatch(/unknown pursuePath 'nowhere'/);
    expect(pursuitAuthoringErrors(lv(bad('road', true))).join(' ')).toMatch(/conflicting pursuePath/);
    // run time: the conflicting group is leashed — 30 m from its point it lets go
    const w = rig(bad('road', true));
    hold(w, 1.0, 0, -32);
    expect(springs(w, 1)).toBe(1);
    expect(pursuing(w, 1)).toBe(false);
    hold(w, PHANTOM_AI.ambushLetGo + 0.5, 0, 0);
    expect(awakeOf(w, 1)).toBe(0);
  });
});
