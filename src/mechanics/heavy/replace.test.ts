// B-RESUME, the game's side: on a resume the game REMOVES every unbeaten boss's whole group and spawns it fresh from the
// level's spawns (same spawn ids), as at load. Squads are a registry per physics world keyed by group and member id, so a
// FRESH actor with its predecessor's id must not inherit the predecessor's melee / throw / climb tokens, its ring slot,
// its slash reservation or its intervals. (A road heavy pair here; the Ronin and his phantoms share a squad the same way.)
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { squadFor } from '../enemies';
import { createPhantom } from '../phantom';
import { createHollowRonin } from '../ronin';
import { roninSpawns, setup as roninSetup, at as rat } from '../ronin/testkit';
import { stubShuriken } from '../shared/testing/stubs';
import { createHeavy } from './index';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

/** The game's resume: the old group out of the sim, fresh actors from the same spawns in. */
function replace(sim: { actors: Actor[] }, olds: Actor[], fresh: Actor[]): void {
  sim.actors = sim.actors.filter((a) => !olds.includes(a));
  sim.actors.push(...fresh);
}
type SquadPeek = { melee: Set<number>; throwers: Set<number>; climbers: Set<number>; ringers: Set<number>; slashAt?: Map<number, number> };
const holds = (sq: SquadPeek, id: number) => sq.melee.has(id) || sq.throwers.has(id) || sq.climbers.has(id) || sq.ringers.has(id) || !!sq.slashAt?.has(id);

describe('B-RESUME: fresh actors replacing a removed group (same spawn ids)', () => {
  it('heavies: a fresh heavy holds none of its predecessor’s tokens / slots / reservations', () => {
    const spawns = [spawn(301, at(-3, 0, 7), Math.PI), spawn(302, at(3, 0, 7), Math.PI)];
    const w = setup(spawns, at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    for (const h of w.heavies) alertOn(w, h as never);
    w.run(4);
    const sq = squadFor(w.sim.physics, 1) as unknown as SquadPeek;
    const before = spawns.map((s) => holds(sq, s.id));
    expect(before.some(Boolean)).toBe(true); // the fight left something keyed by their ids
    const fresh = spawns.map((s) => createHeavy(s, w.sim.level, { shuriken: stubShuriken }));
    replace(w.sim, w.heavies as unknown as Actor[], fresh);
    w.player.pos = at(0, 0, -150); // the player resumed far away
    w.step();
    const after = spawns.map((s) => holds(sq, s.id));
    console.log(`[replace] heavies: held before ${JSON.stringify(before)} · after the fresh spawn ${JSON.stringify(after)}`);
    expect(after).toEqual([false, false]);
  });

  it('the Ronin and his phantoms: the fresh group holds nothing of the removed one', () => {
    const w = roninSetup(roninSpawns(3), rat(0, 0, -6));
    w.run(0.1);
    w.ronin.notice(w.ctx(), { ...w.player.pos }, 'boss');
    for (const ph of w.phantoms) ph.notice(w.ctx(), { ...w.player.pos }, 'group');
    w.run(5);
    const spawns = roninSpawns(3);
    const sq = squadFor(w.sim.physics, spawns[0].groupId) as unknown as SquadPeek;
    const before = spawns.map((s) => holds(sq, s.id));
    const fresh = spawns.map((s) => (s.kind === 'shogun' ? createHollowRonin(s, w.sim.level, { shuriken: stubShuriken }) : createPhantom(s, w.sim.level, { shuriken: stubShuriken })));
    replace(w.sim, [w.ronin, ...w.phantoms] as unknown as Actor[], fresh);
    w.player.pos = rat(0, 0, -150);
    w.step();
    const after = spawns.map((s) => holds(sq, s.id));
    console.log(`[replace] Ronin + phantoms: held before ${JSON.stringify(before)} · after ${JSON.stringify(after)}`);
    expect(after.every((x) => !x)).toBe(true);
  });
});
