// E-RESUME: the player's death no longer ends the run — the game respawns him at the last shrine (player.respawn +
// restore, then `playerRespawn`). Blades stand down: by the time of the respawn every aggro, token, slot and pursuit is
// dropped, their shurikens in flight are gone, a sprung (unresolved) ambush re-arms, survivors keep their damage and
// walk home unaware; a second approach is a normal encounter (the meter starts from zero).
import { describe, expect, it } from 'vitest';
import type { Actor, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import type { NinjaActor } from './index';
import { at, setupReal, solid, spawn, wideFlat } from './testkit';

const LOG = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.RESUME_LOG;
const PI = Math.PI;
type W = ReturnType<typeof setupReal>;

const OFFENCE = new Set(['windup', 'strike', 'recover', 'throwWindup', 'throwRelease']);
const MANOEUVRE = new Set(['climbJump', 'climb', 'hang', 'mantle', 'hop', 'kick', 'dropOut']);

/** The player dies now (a lethal hit from the first living blade). */
function kill(w: W): void {
  const by = w.ninjas.find((n) => n.alive()) as unknown as Actor;
  w.player.health.invuln = 0;
  w.player.health.hp = 1;
  deliverHit(w.ctx(), w.player, makeHit(by, w.player, { kind: 'swipe', damage: 5, knockback: 0 }));
  expect(w.player.alive(), 'the player died').toBe(false);
  expect(w.events('playerDied').length).toBeGreaterThan(0);
}
/** Everything that must hold by the time of the respawn. */
function stoodDown(w: W, label: string): void {
  for (const n of w.ninjas) {
    if (!n.alive()) continue;
    const d = n.debug();
    expect(d.awareness, `${label}: ${n.id} awareness`).toBe('unaware');
    expect(OFFENCE.has(d.action), `${label}: ${n.id} still attacking (${d.action})`).toBe(false);
    expect(d.meter, `${label}: ${n.id} meter`).toBe(0);
  }
  const sq = w.ninjas[0]['squad']!;
  expect(sq.melee.size + sq.throwers.size + sq.climbers.size + sq.ringers.size, `${label}: tokens / ring`).toBe(0);
  expect(sq.anyStirred(), `${label}: stirred`).toBe(false);
  const own = w.sim.projectiles.filter((p) => p.alive() && w.ninjas.some((n) => n.id === (p as unknown as { spec?: { ownerId?: number } }).spec?.ownerId) && !(p as unknown as { isStuck?: () => boolean }).isStuck?.());
  expect(own.length, `${label}: blade shurikens still in flight`).toBe(0);
}
/** After the respawn: no wind-up / throw before a fresh detection (an 'alert' awareness event after the respawn). */
function noAttackWithoutDetection(w: W, seconds: number, label: string): { firstAlert: number; firstAttack: number } {
  const t0 = w.sim.time;
  let firstAttack = Infinity;
  w.run(seconds, emptyInput(), () => {
    w.player.health.invuln = 5;
    for (const n of w.ninjas) if (n.alive() && (n.debug().action === 'windup' || n.debug().action === 'throwWindup') && firstAttack === Infinity) firstAttack = w.sim.time;
  });
  const alerts = w.events('awareness', (p) => p.level === 'alert').filter((e) => e.time >= t0);
  const firstAlert = alerts.length ? alerts[0].time : Infinity;
  if (firstAttack < Infinity) expect(firstAlert, `${label}: an attack at ${firstAttack.toFixed(2)} s without a fresh detection`).toBeLessThan(firstAttack);
  return { firstAlert: firstAlert - t0, firstAttack: firstAttack - t0 };
}
/** Run until every living blade is home and may sleep (the player far away), ≤ `max` s. */
function untilHome(w: W, max: number): number {
  const t0 = w.sim.time;
  for (let i = 0; i < max / FIXED_DT; i++) {
    w.player.health.invuln = 5;
    w.step(emptyInput());
    if (w.ninjas.filter((n) => n.alive()).every((n) => n.canSleep())) return w.sim.time - t0;
  }
  return Infinity;
}
const squad3 = (c: Vec3, extra = {}) => [spawn(1201, at(c.x, 0, c.z), PI, extra), spawn(1202, at(c.x + 2.5, 0, c.z + 1), PI, extra), spawn(1203, at(c.x - 2.5, 0, c.z + 1.5), PI, extra)];
const alertAll = (w: W) => {
  w.run(0.05);
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
};
const runUntil = (w: W, max: number, pred: () => boolean): boolean => {
  for (let i = 0; i < max / FIXED_DT; i++) {
    w.player.health.invuln = 5;
    w.step(emptyInput());
    if (pred()) return true;
  }
  return false;
};

describe('E-RESUME: the player dies, the game resumes him at a shrine — blades stand down', () => {
  for (const far of [true, false])
    it(`death MID-SWING with a melee token held; resume ${far ? '150 m away' : '25 m away, in sight'}`, () => {
      const w = setupReal(squad3(at(0, 0, 6)), at(0, 0, 0), wideFlat(), 0, { autoRespawn: false });
      alertAll(w);
      const sq = () => w.ninjas[0]['squad']!;
      expect(runUntil(w, 10, () => w.ninjas.some((n) => n.debug().action === 'windup' && sq().melee.has(n.id)))).toBe(true);
      const hpBefore = w.ninjas.map((n) => n['health'].hp);
      kill(w);
      w.run(2);
      stoodDown(w, 'mid-swing');
      expect(w.ninjas.map((n) => n['health'].hp)).toEqual(hpBefore); // (no heal: survivors keep their damage)
      w.player.respawn(far ? at(0, 0, -150) : at(0, 0, -19), w.ctx());
      w.player.restore(w.ctx());
      const meters = w.ninjas.map((n) => n.debug().meter);
      expect(Math.max(...meters), 'the detection meter starts from zero').toBe(0);
      if (!far) {
        // he walks back in toward them (25 m → 6 m over 6 s): a normal encounter — a fresh detection, then attacks
        const t0 = w.sim.time;
        const close = () => {
          const k = Math.min(1, (w.sim.time - t0) / 6);
          w.player.teleport(at(0, 0, -19 + 19 * k), w.ctx());
        };
        const r = (() => {
          let firstAttack = Infinity;
          w.run(10, emptyInput(), () => {
            close();
            w.player.health.invuln = 5;
            for (const n of w.ninjas) if ((n.debug().action === 'windup' || n.debug().action === 'throwWindup') && firstAttack === Infinity) firstAttack = w.sim.time;
          });
          const alerts = w.events('awareness', (p) => p.level === 'alert').filter((e) => e.time >= t0);
          return { firstAlert: alerts.length ? alerts[0].time - t0 : Infinity, firstAttack: firstAttack - t0, reasons: alerts.map((e) => e.p.reason) };
        })();
        if (LOG) console.log(`[resume] mid-swing, resume 25 m, walking back in: fresh alert ${r.firstAlert.toFixed(2)} s (${r.reasons[0]}), first attack ${r.firstAttack.toFixed(2)} s after the respawn`);
        expect(r.firstAlert).toBeLessThan(r.firstAttack);
        expect(r.firstAttack).toBeLessThan(Infinity);
        return;
      }
      const r = noAttackWithoutDetection(w, 1, 'mid-swing');
      if (LOG) console.log(`[resume] mid-swing, resume ${far ? 150 : 25} m: fresh alert ${r.firstAlert.toFixed(2)} s, first attack ${r.firstAttack.toFixed(2)} s after the respawn`);
      if (far) {
        const home = untilHome(w, 40);
        if (LOG) console.log(`[resume] mid-swing, 150 m: all home and asleep-able after ${home.toFixed(2)} s`);
        expect(home).toBeLessThan(40);
      }
    });
  it('death MID-THROW with a shuriken in the air: the shuriken is gone', () => {
    // the player on a 3 m block nobody climbs at once: the throwers throw
    const w = setupReal(squad3(at(0, 0, 9)), at(0, 3, 0), wideFlat([solid(box3(-1.5, 0, -1.5, 1.5, 3, 1.5), 'plaster')]), 0, { autoRespawn: false });
    alertAll(w);
    const thrown = () => w.events('throw', (p) => p.ownerId !== w.player.id);
    expect(runUntil(w, 12, () => thrown().length > 0)).toBe(true);
    const pid = thrown()[0].p.projectileId as number;
    const proj = w.sim.projectiles.find((p) => p.id === pid);
    expect(proj?.alive(), 'in the air when he dies').toBe(true);
    kill(w);
    w.step(emptyInput());
    expect(proj!.alive(), 'gone the step after the death').toBe(false);
    w.run(2, emptyInput(), () => {
      if (LOG && w.ninjas[0].debug().meter > 0) console.log(`[resume dbg] t ${w.sim.time.toFixed(2)} alive ${w.player.alive()} meter ${w.ninjas[0].debug().meter.toFixed(3)} aware ${w.ninjas[0].debug().awareness} hp ${w.player.health.hp}`);
    });
    stoodDown(w, 'mid-throw');
    w.player.respawn(at(0, 0, -150), w.ctx());
    w.player.restore(w.ctx());
    expect(untilHome(w, 40)).toBeLessThan(40);
  });
  it('death during a PURSUIT across the roof (a blade mid-manoeuvre): tokens released, it finishes or drops and goes home', () => {
    const house: Solid[] = [solid(box3(-4, 0, -3, 4, 3.6, 3), 'plaster'), { ...solid(box3(-4.6, 3.6, -3.6, 4.6, 4.1, 3.6), 'roof'), tag: 'roof' }];
    const w = setupReal(squad3(at(0, 0, -12), {}), at(0, 4.1, 0), wideFlat(house), 0, { autoRespawn: false });
    alertAll(w);
    expect(runUntil(w, 12, () => w.ninjas.some((n) => MANOEUVRE.has(n.debug().action)))).toBe(true);
    if (LOG) console.log(`[resume] pursuit: dies while ${w.ninjas.map((n) => n.debug().action).join(' / ')}`);
    kill(w);
    w.run(2);
    stoodDown(w, 'pursuit');
    w.player.respawn(at(0, 0, -150), w.ctx());
    w.player.restore(w.ctx());
    const home = untilHome(w, 40);
    if (LOG) console.log(`[resume] pursuit: all home after ${home.toFixed(2)} s; on the roof: ${w.ninjas.filter((n) => n.pos.y > 3).length}`);
    expect(home).toBeLessThan(40);
    expect(w.ninjas.every((n) => n.pos.y < 1)).toBe(true);
  });
  it('death during a SEARCH', () => {
    const w = setupReal(squad3(at(0, 0, 6)), at(0, 0, 0), wideFlat(), 0, { autoRespawn: false });
    alertAll(w);
    w.run(0.5);
    w.player.teleport(at(80, 0, 80), w.ctx()); // out of sight: they search
    expect(runUntil(w, 15, () => w.ninjas.some((n) => n.debug().awareness === 'searching'))).toBe(true);
    kill(w);
    w.run(2);
    stoodDown(w, 'search');
    w.player.respawn(at(0, 0, -150), w.ctx());
    w.player.restore(w.ctx());
    expect(untilHome(w, 40)).toBeLessThan(40);
  });
  it('death with an AMBUSH half sprung (one found, one rising): the lurkers re-arm in their hides; a second approach springs it again', () => {
    const road = at(0, 0, 0);
    const w = setupReal(
      [spawn(1301, at(-1.2, 0, 4), 0, { groupId: 31, ambush: { at: road, radius: 5 } }), spawn(1302, at(4, 0, 4), 0, { groupId: 31, ambush: { at: road, radius: 5 } })],
      at(0, 0, -40),
      wideFlat(),
      0,
      { autoRespawn: false },
    );
    w.run(0.1);
    w.player.teleport(at(-1.2, 0, 2.6), w.ctx()); // within 2 m of 1301 (FOUND) and inside the trigger: 1302 springs
    expect(runUntil(w, 1, () => w.events('ambush').length > 0)).toBe(true);
    const [a, b] = w.ninjas;
    if (LOG) console.log(`[resume] ambush: phases ${a.ambushPhase()} / ${b.ambushPhase()}`);
    kill(w);
    w.run(2);
    stoodDown(w, 'ambush');
    w.player.respawn(at(0, 0, -150), w.ctx());
    w.player.restore(w.ctx());
    expect(untilHome(w, 40)).toBeLessThan(40);
    expect(a.ambushPhase()).toBe('hidden');
    expect(b.ambushPhase()).toBe('hidden');
    expect(w.ninjas[0]['squad']!.ambushAt).toBeNull();
    // the second approach is a normal encounter: the trigger springs the group again
    const before = w.events('ambush').length;
    w.player.teleport(at(0, 0, -1), w.ctx());
    expect(runUntil(w, 1, () => w.events('ambush').length > before)).toBe(true);
  });
  it('a RESOLVED ambush (its lurkers dead) stays resolved; the reload path (playerRespawn with no death) stands down too', () => {
    const w = setupReal([spawn(1401, at(3, 0, 3), 0, { groupId: 41, ambush: { at: at(0, 0, 0), radius: 4 } }), spawn(1402, at(-6, 0, 8), PI, { groupId: 41 })], at(0, 0, -30), wideFlat(), 0, { autoRespawn: false });
    w.run(0.1);
    w.player.teleport(at(0, 0, 0), w.ctx());
    expect(runUntil(w, 1, () => w.events('ambush').length > 0)).toBe(true);
    deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'assassination', damage: 999, knockback: 0 }));
    w.ninjas[1].notice(w.ctx(), w.player.pos, 'group');
    w.run(0.3);
    // the reload path: playerRespawn at load, no death
    w.sim.events.emit('playerRespawn', { pos: at(0, 0, -150) });
    w.player.teleport(at(0, 0, -150), w.ctx());
    w.run(0.2);
    stoodDown(w, 'reload');
    expect(untilHome(w, 40)).toBeLessThan(40);
    expect(w.ninjas[0].alive()).toBe(false);
    const before = w.events('ambush').length;
    w.player.teleport(at(0, 0, 0), w.ctx());
    w.run(1);
    expect(w.events('ambush').length).toBe(before); // nobody left to spring
  });
});
void ({} as NinjaActor);

describe('E-RESUME.1 (review): one squad-level stand-down per event; no alert on the way home', () => {
  const auto = { autoRespawn: false };
  const killNow = (w: W) => {
    w.player.health.hp = 1;
    w.player.health.invuln = 0;
    expect(deliverHit(w.ctx(), w.player, makeHit(w.ninjas[0] as unknown as Actor, w.player, { kind: 'swipe', damage: 5, knockback: 0 })).killed).toBe(true);
  };
  it('a shrine INSIDE the road trigger: a fresh approach, a live reload and a death + resume each spring the ambush exactly once', () => {
    for (const mode of ['fresh', 'live reload', 'death resume'] as const) {
      const ambush = { at: at(0, 0, 0), radius: 6 };
      const w = setupReal([spawn(2711, at(-3, 0, 4), 0, { groupId: 81, ambush }), spawn(2712, at(3, 0, 4), 0, { groupId: 81, ambush }), spawn(2713, at(0, 0, 5), 0, { groupId: 81, ambush })], at(0, 0, -40), wideFlat(), 0, auto);
      w.run(0.2);
      if (mode === 'death resume') {
        killNow(w);
        w.run(2);
      }
      if (mode === 'fresh') w.player.teleport(at(0, 0, 0), w.ctx());
      else {
        w.player.respawn(at(0, 0, 0), w.ctx());
        w.player.restore(w.ctx());
      }
      w.run(1.5, emptyInput(), () => (w.player.health.invuln = 5));
      const cues = w.events('ambush');
      if (LOG) console.log(`[resume.1] ${mode}: ambush cues ${cues.length}`);
      expect(cues.length, mode).toBe(1);
    }
  });
  it('a blade that dropped from its roof post to pursue climbs home after the death WITHOUT any alert cue', () => {
    for (const height of [1.4, 2.4, 4.1]) {
      const level = wideFlat([solid(box3(-2, 0, -2, 2, height - 0.3, 2), 'plaster'), { ...solid(box3(-2.3, height - 0.3, -2.3, 2.3, height, 2.3), 'roof'), tag: 'roof' }]);
      const w = setupReal([spawn(2721, at(0, height, 0), 0)], at(0, 0, 10), level, 0, auto);
      const n = w.ninjas[0];
      w.run(0.05);
      n.notice(w.ctx(), w.player.pos, 'group');
      let down = false;
      for (let i = 0; i < 900 && !down; i++) {
        w.player.health.invuln = 5;
        w.step(emptyInput());
        down = n.pos.y < 0.2 && n.view().grounded;
      }
      expect(down, `dropped from ${height} m`).toBe(true);
      killNow(w);
      const t = w.sim.time;
      w.run(2);
      w.player.respawn(at(0, 0, -150), w.ctx());
      w.player.restore(w.ctx());
      let home = false;
      for (let i = 0; i < 1200 && !home; i++) {
        w.player.health.invuln = 5;
        w.step(emptyInput());
        home = Math.hypot(n.pos.x - n['post'].x, n.pos.z - n['post'].z) < 1 && Math.abs(n.pos.y - n['post'].y) < 0.3;
      }
      const alerts = w.events('awareness', (p) => p.level === 'alert').filter((e) => e.time >= t);
      if (LOG) console.log(`[resume.1] home climb ${height} m: home ${home}, alert cues after the death ${alerts.length}`);
      expect(home, `home at ${height} m`).toBe(true);
      expect(alerts.length, `alert cues after the death (${height} m)`).toBe(0);
      expect(n.debug().awareness).toBe('unaware');
    }
  });
});
