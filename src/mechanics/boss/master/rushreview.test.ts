// THE BOSS REVIEWER's READ OF e6ba913 (the Shogun's rush slice), its findings pinned with its fixtures (real Ascent hall, the
// real player): dodges that beat main's rush still beat it, at main's ticks, with main's rewards — rule B, final form ("the
// run is main's run with only the damage taken out"; boss/shared/runledger).
//  1a. Phase toward him at 8 m (input tick 29): main refuses its one rush delivery as 'phase' on tick 35 → 0 pips;
//      also 3 m with Phase away (input 35): refused on tick 45 → 0 pips;
//  1b. the north-west corner, 8 m diagonal, a roll toward him on input tick 25: main never reaches him → 0 pips;
//  1c. (reviewerRushMercy.test.ts) mercy spends the rush on tick 43 as on main;
//  2.  a launch roll forward / back keeps all 5 pips AND earns its perfectDodge on main's tick (42 / 46) and the riposte;
//  and the side of the full-run region: from 12 m, a walk left at input 35 — main never hits it → 0 pips.
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn } from '../../../core/contract';
import { scriptedInput as si } from '../../../core/input';
import { forwardFromYaw, type Vec3 } from '../../../core/math';
import { buildAscent } from '../../../world/ascent';
import { at, engage, pastPostRoar, setupReal } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const level = buildAscent(1);
const real = level.spawns.enemies.find((s) => s.boss === 'shogun')!;
const { x, y, z } = real.pos;
const SPOTS: Record<string, [Vec3, number]> = { open: [at(x, y, z - 7), Math.PI], corner: [at(x - 17.58, y, z + 6.58), -Math.PI / 4] };

/** The reviewer's fight: the player at the spot, he `d` m away along its heading, one input on tick `when`. */
function fight(spot: string, d: number, action: 'phase' | 'roll' | 'walk', when: number, dir: 'forward' | 'back' | 'left') {
  const [p0, yaw] = SPOTS[spot];
  const f = forwardFromYaw(yaw);
  const pos = at(p0.x - f.x * d, p0.y, p0.z - f.z * d);
  const spawn: EnemySpawn = { ...real, pos, yaw };
  const w = setupReal({ ...p0 }, spawn, level, yaw + Math.PI);
  const m = w.master as B;
  const p = w.player as B;
  w.run(0.05);
  engage(w);
  if (action === 'phase') p.grantAbility('phase');
  expect(m.debugStartAttack('rush', w.ctx())).toBe(true);
  const t0 = w.sim.time;
  const T = () => Math.round((w.sim.time - t0) * 60);
  const hp0 = p.hp();
  const deliveries: [number, boolean, string | null][] = [];
  const orig = p.receiveHit.bind(p);
  p.receiveHit = (h: B, c: B) => {
    const r = orig(h, c);
    if (h.kind === 'enemyRush') deliveries.push([T(), r.applied, r.evadedBy ?? null]);
    return r;
  };
  let launched = false;
  for (let i = 0; i < 130; i++) {
    const fire = i === when;
    const down: Action[] = action === 'walk' && i >= when ? [dir] : fire ? [dir] : [];
    const press: Action[] = fire ? (action === 'phase' ? ['ability3'] : action === 'roll' ? ['dodge'] : []) : [];
    w.step(si(down, press, [], yaw + Math.PI));
    if (m.debug().state === 'rush') launched = true;
    if (launched && m.debug().state !== 'rush' && m.debug().state !== 'recover') break;
  }
  return { pips: hp0 - p.hp(), deliveries };
}

describe('the boss reviewer’s read of the rush slice: what beat main’s rush still beats it', () => {
  it('1a. Phase toward him at 8 m (tick 29): refused as phase on main’s tick 35, 0 pips; Phase away at 3 m (tick 35): refused on tick 45, 0 pips', () => {
    const a = fight('open', 8, 'phase', 29, 'forward');
    const b = fight('open', 3, 'phase', 35, 'back');
    console.log(`[rushreview] phase 8 m: ${JSON.stringify(a)} · phase 3 m: ${JSON.stringify(b)}`);
    expect(a.pips).toBe(0);
    expect(a.deliveries[0]).toEqual([35, false, 'phase']);
    expect(b.pips).toBe(0);
    expect(b.deliveries[0]).toEqual([45, false, 'phase']);
  });

  it('1b. the corner roll toward him (8 m diagonal, tick 25) stays safe; and from 12 m a walk left at tick 35 — main never hits it — is not cut', () => {
    const c = fight('corner', 8, 'roll', 25, 'forward');
    const s = fight('open', 12, 'walk', 35, 'left');
    console.log(`[rushreview] corner roll: ${JSON.stringify(c)} · 12 m walk left: ${JSON.stringify(s)}`);
    expect(c.pips).toBe(0);
    expect(s.pips).toBe(0);
  });

  it('2. a launch roll forward / back keeps all 5 pips and earns its perfectDodge on main’s tick (42 / 46) and the riposte', () => {
    const got: string[] = [];
    for (const [dir, tick] of [['forward', 42], ['back', 46]] as const) {
      const pos = at(real.pos.x, real.pos.y, real.pos.z - 2);
      const w = setupReal(at(pos.x, pos.y, pos.z - 8), { ...real, pos, yaw: Math.PI }, level);
      const m = w.master as B;
      w.run(0.05);
      engage(w);
      m.debugStartAttack('rush', w.ctx());
      const t0 = w.sim.time;
      let riposte = 0;
      for (let i = 0; i < 117; i++) {
        w.step(i === 36 ? si([dir], ['dodge']) : si());
        const cb = (w.player as B).combat;
        riposte = Math.max(riposte, cb.view?.()?.riposteLeft ?? cb.riposteOpen?.() ?? 0);
      }
      const perfect = w.events('perfectDodge').map((e: B) => Math.round((e.time - t0) * 60));
      got.push(`${dir}: hp ${w.player.hp()}, perfectDodge ${perfect.join(',')}, riposte ${riposte}`);
      expect(w.player.hp()).toBe(5);
      expect(perfect[0]).toBe(tick);
      expect(riposte).toBeGreaterThan(0);
    }
    console.log(`[rushreview] launch rolls: ${got.join(' · ')}`);
  });

  it('3. the stage-2 pair, the boss reviewer’s re-read: a roll on input 36 and a roll 21 ticks after the SECOND rush’s tell (main’s offset: its tell on 66, the roll on 87) — two perfect dodges, all 5 pips', () => {
    const w = setupReal(at(0, 72.02, 256), { ...real, pos: at(0, 72.02, 264), yaw: Math.PI }, level, 0);
    const m = w.master as B;
    const p = w.player as B;
    w.run(0.05);
    engage(w);
    m.debugSetPhase(w.ctx(), 3);
    for (let i = 0; i < 300 && m.breaking; i++) w.step();
    pastPostRoar(w);
    expect(m.debugStartAttack('rush', w.ctx())).toBe(true);
    const t0 = w.sim.time;
    const hp0 = p.hp();
    const tells: number[] = [];
    let prev = '';
    for (let i = 0; i < 180; i++) {
      if (m.debug().state === 'rushWindup' && prev !== 'rushWindup') tells.push(i);
      prev = m.debug().state;
      const second = tells.length >= 2 ? tells[1] + 21 : -1;
      w.step(i === 36 || i === second ? si(['back'], ['dodge']) : si());
      // the pair ends: (in phase 3 a rush runs on into a chain — not part of this pair)
      const st = m.debug().state;
      if (tells.length >= 2 && i > tells[1] && st !== 'rushWindup' && st !== 'rush' && st !== 'recover') break;
    }
    const perfect = w.events('perfectDodge').map((e: B) => Math.round((e.time - t0) * 60));
    console.log(`[rushreview] stage-2 pair: tells ${tells.join(',')}, perfect dodges ${perfect.join(',')}, hp ${p.hp()} of ${hp0}`);
    expect(tells.length).toBeGreaterThanOrEqual(2);
    expect(perfect.length).toBe(2);
    expect(p.hp()).toBe(hp0);
  });
});
