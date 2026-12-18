// B-RESUME.4: an id's ownership is released on ACTUAL DEATH (not on a bodyless moment). For each class: the original is
// killed and its corpse stays in the sim; a fresh same-id actor is admitted and fights normally for 600 ticks, while the
// corpse stays a corpse (never rejoins its squad under the id, never acts). A VANISHED (not dead) phantom / a Ronin
// mid-evade still OWNS its id: a fresh one is a duplicate.
import { afterEach, expect, test, vi } from 'vitest';
import type { Actor } from '../../../core/contract';
import { squadFor } from '../../enemies';
import { at, rig, type Body, type Kind, type Rig } from './resume2Rig';

afterEach(() => vi.unstubAllEnvs());
type Priv = { inert: boolean; idDead(): boolean; health: { damage(n: number): unknown }; die(...a: unknown[]): void };
const P = (a: Body) => a as unknown as Priv;
/** The original's ACTUAL death, through its own death path. */
function kill(w: Rig, a: Body, kind: Kind, index: number): void {
  for (let k = 0; k < 40 && !P(a).idDead(); k++) {
    w.damage(a as unknown as Actor, 400, 'drop');
    w.step();
  }
  if (!P(a).idDead()) {
    P(a).health.damage(1e6);
    if (kind === 'master' && index === 1) P(a).die(false);
    else P(a).die(w.ctx(), false);
  }
  expect(P(a).idDead()).toBe(true);
}
const specs: [Kind, number, string][] = [
  ['master', 0, 'Shogun master'],
  ['master', 1, 'heavy'],
  ['ronin', 0, 'Hollow Ronin'],
  ['ronin', 1, 'phantom'],
  ['legacy', 0, 'legacy Shogun'],
];
for (const [kind, index, name] of specs)
  test(`${name}: killed, its corpse left in the sim — a fresh same-id one is admitted and fights; the corpse stays a corpse`, () => {
    const w = rig(kind, at(0, 0, -6));
    w.run(30);
    const old = w.group[index];
    kill(w, old, kind, index);
    w.run(10);
    const fresh = w.make(w.spawns[index]);
    w.sim.add(fresh);
    w.step();
    fresh.notice(w.ctx(), w.player.pos, 'group'); // (alerted like any re-spawned guard that sees the player)
    const t0 = w.frame;
    for (let i = 0; i < 600; i++) {
      w.player.heal(w.player.maxHp());
      w.step();
    }
    const tells = w.log.filter((e) => e.frame >= t0 && e.type === 'enemyTelegraph' && (e.p as { enemyId: number }).enemyId === fresh.id).length;
    const sq = squadFor(w.sim.physics, w.spawns[0].groupId);
    console.log(`[corpse] ${name}: fresh inert ${P(fresh).inert} alive ${fresh.alive()} tells ${tells} · member is fresh ${sq.members.get(fresh.id) === fresh} corpse dead ${P(old).idDead()}`);
    expect(P(fresh).inert).toBe(false);
    expect(fresh.alive() || kind === 'ronin').toBe(true); // (a phantom / the Ronin may be mid-vanish at the end)
    expect(tells).toBeGreaterThan(0); // it fights
    expect(P(old).idDead()).toBe(true);
    expect(w.sim.actors.includes(old)).toBe(true);
    if (kind === 'ronin' || index === 1) expect(sq.members.get(fresh.id)).toBe(fresh); // the corpse never rejoined under the id
  });

for (const [which, label] of [[1, 'a VANISHED phantom'], [0, 'the Ronin mid-evade']] as const)
  test(`${label} still OWNS its id: a fresh same-id one is a duplicate (inert)`, () => {
    vi.stubEnv('PROD', true);
    const w = rig('ronin', at(0, 0, -6));
    w.run(30);
    const a = w.group[which];
    w.group[0].notice(w.ctx(), w.player.pos, 'boss');
    (w.group[1] as Body).notice(w.ctx(), w.player.pos, 'group');
    if (which === 1) expect(w.until(() => !a.alive() && ['vanish', 'gone', 'limbo'].includes((a as unknown as { debug(): { seq: string } }).debug().seq), 900)).toBe(true);
    else {
      w.run(5);
      w.damage(a as unknown as Actor, 5);
      expect((a as unknown as { debug(): { state: string } }).debug().state).toBe('evade');
    }
    expect(P(a).idDead()).toBe(false);
    const dup = w.make(w.spawns[which]);
    w.sim.add(dup);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      w.step();
      expect(P(dup).inert).toBe(true);
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
    }
  });
