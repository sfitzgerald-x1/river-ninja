// A HELD LOCK AND THE REAL PHANTOM (the lead's job; the boss coder's "phantoms answer a player on a top"): a member with
// no possible strike PHASES OUT (view `untargetable`): the lock lets go of it in the same update — to another visible
// member, else none — and no throw goes at its last seen place; back by its mark, it can be locked again. An ORDINARY
// vanish (its attack portal) still keeps the lock exactly as before. Real Player and kit, real inputs.
// ONE TICK, NOT THE SAME UPDATE (accepted by the lead): the player updates before the enemies, so a member that turns
// untargetable inside its own update is let go on the player's NEXT update — within one tick. (The stub tests, which
// flip the flag between steps, see it in the same update.)
import { describe, expect, it } from 'vitest';
import type { Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { alertOn, at, flatLevel, setupReal, solid, spawn } from '../phantom/testkit';
import { chestOf } from '../shared/targeting';
import { PHANTOM } from '../shared/tuning';

type W = ReturnType<typeof setupReal>;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const lockOf = (w: W) => ((w.player as B).deps?.combat ?? (w.player as B).combat ?? null) as B;
const combatOf = (w: W): B => {
  const p = w.player as B;
  return p.combat ?? p.opts?.combat ?? p.deps?.combat;
};
const lockId = (w: W): number | null => combatOf(w)?.lock?.target?.id ?? null;
/** The camera behind the player, aimed at `to`; `pressed` actions this step. */
const aimAt = (w: W, to: Vec3, pressed: string[] = [], down: string[] = []): InputState => {
  const c = chestOf(w.player);
  const dx = to.x - c.x;
  const dy = to.y - c.y;
  const dz = to.z - c.z;
  const l = Math.hypot(dx, dy, dz) || 1;
  const i = scriptedInput(down as never, pressed as never, [], Math.atan2(dx, dz));
  i.aimDir = { x: dx / l, y: dy / l, z: dz / l };
  i.cameraPos = { x: c.x - (dx / l) * 3, y: c.y + 0.4, z: c.z - (dz / l) * 3 };
  i.cameraYaw = Math.atan2(dx, dz);
  return i;
};
const visible = (a: Actor) => a.alive() && (a.view().presence ?? 1) >= PHANTOM.hittablePresence && !a.view().untargetable;
const angle = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / ((Math.hypot(a.x, a.y, a.z) || 1) * (Math.hypot(b.x, b.y, b.z) || 1)))));
const deg = (r: number) => (r * 180) / Math.PI;

/** A top `h` high (2 × 2, or 1 × 1 with `small`), the player on it, phantoms on the ground south of it. */
function perch(h: number, members: Vec3[], small = false) {
  const r = small ? 0.5 : 1;
  const level = flatLevel([solid(box3(-r, 0, -r, r, h, r), 'stone', 'rock')]);
  const sp = members.map((p, k) => spawn(9300 + k, p, Math.PI, 'phantom', { groupId: 93 }));
  const w = setupReal(sp, { x: 0, y: h + 0.01, z: small ? 0 : 0.4 }, level);
  const pl = w.player as B;
  pl.health.max = 999;
  pl.health.hp = 999;
  for (const ph of w.phantoms) alertOn(w, ph);
  return w;
}

describe('a held lock and the real phantom', () => {
  const T = { timeout: 600_000 };
  it('(d) the ordinary vanish (its attack portal) KEEPS the lock, and the next throw tracks its arrival', T, () => {
    const w = setupReal([spawn(9400, at(0, 0, 7), Math.PI, 'phantom', { groupId: 94 })], { x: 0, y: 0.01, z: 0 }, flatLevel());
    const pl = w.player as B;
    pl.health.max = 999;
    pl.health.hp = 999;
    const ph = w.phantoms[0] as unknown as Actor;
    alertOn(w, ph);
    let last = chestOf(ph);
    w.step(aimAt(w, last));
    w.step(aimAt(w, last, ['lock']));
    expect(lockId(w)).toBe(ph.id);
    let vanished = false;
    let appeared = false;
    let dropped = false;
    for (let k = 0; k < Math.round(15 / FIXED_DT) && !appeared; k++) {
      if (visible(ph)) last = chestOf(ph);
      w.step(aimAt(w, last));
      const v = ph.view();
      if ((v.presence ?? 1) < PHANTOM.hittablePresence) vanished = true;
      else if (vanished) appeared = true;
      if (lockId(w) !== ph.id) dropped = true;
      expect(v.untargetable ?? false).toBe(false); // (an ordinary vanish is never untargetable)
    }
    expect(vanished && appeared, 'an attack portal happened').toBe(true);
    expect(dropped, 'the lock held through the ordinary vanish').toBe(false);
    // the next throw tracks its arrival: toward its chest where it is NOW (the camera aims elsewhere)
    (combatOf(w) as B).ammo = 9;
    const away = { x: pl.pos.x + 10, y: chestOf(pl).y, z: pl.pos.z };
    const before = w.events('throw').length;
    w.step(aimAt(w, away, ['throw']));
    for (let k = 0; k < 20 && w.events('throw').length === before; k++) w.step(aimAt(w, away));
    const th = w.events('throw').at(-1)!.p as { pos: Vec3; vel: Vec3 };
    const to = chestOf(ph);
    const want = { x: to.x - th.pos.x, y: to.y - th.pos.y, z: to.z - th.pos.z };
    console.log(`[phantomlock] (d) vanish → appear by ${w.sim.time.toFixed(2)} s; lock held; throw ${deg(angle(th.vel, want)).toFixed(1)}° off its chest now`);
    expect(deg(angle(th.vel, want)), 'the throw goes at the phantom after its arrival').toBeLessThan(15);
  });

  it('(b) a perched player holds a lock on the last member; it phases out: the lock lets go that tick, 20 throws over 11 s follow the camera — none at its last seen place; back by its mark it can be locked again', T, () => {
    const w = perch(2.6, [at(0, 0, 6.5)]);
    const ph = w.phantoms[0] as unknown as Actor;
    let last = chestOf(ph);
    w.step(aimAt(w, last));
    w.step(aimAt(w, last, ['lock']));
    expect(lockId(w)).toBe(ph.id);
    // until it phases out (the lock is held; the camera follows it while it can be seen)
    let k = 0;
    for (; k < Math.round(30 / FIXED_DT) && !ph.view().untargetable; k++) {
      if (visible(ph)) last = chestOf(ph);
      w.step(aimAt(w, last));
    }
    expect(ph.view().untargetable, 'it phased out').toBe(true);
    const lastSeen = { ...last };
    // the tick it phases out: the lock already let go (it was the only member)
    w.step(aimAt(w, lastSeen));
    expect(lockId(w)).toBeNull();
    // 20 throws over 11 s with the camera aimed 90° away from its last seen place: every throw follows the camera
    const c0 = chestOf(w.player);
    const side = { x: c0.x + (lastSeen.z - c0.z), y: c0.y, z: c0.z - (lastSeen.x - c0.x) };
    const bad: string[] = [];
    let throws = 0;
    let outTicks = 0;
    let outAlive = 0; // (ticks it is untargetable yet alive(): every other picker filters on alive() / presence)
    for (let s = 0; s < Math.round(11 / FIXED_DT); s++) {
      const press = s % Math.round(0.55 / FIXED_DT) === 0 && throws < 20 && ph.view().untargetable;
      if (press) (combatOf(w) as B).ammo = 9;
      const n0 = w.events('throw').length;
      w.step(aimAt(w, side, press ? ['throw'] : []));
      for (const e of w.events('throw').slice(n0)) {
        const t = e.p as { pos: Vec3; vel: Vec3 };
        if (!ph.view().untargetable) continue;
        throws++;
        const cam = { x: side.x - chestOf(w.player).x, y: side.y - chestOf(w.player).y, z: side.z - chestOf(w.player).z };
        const toLast = { x: lastSeen.x - t.pos.x, y: lastSeen.y - t.pos.y, z: lastSeen.z - t.pos.z };
        if (deg(angle(t.vel, toLast)) < 20 || deg(angle(t.vel, cam)) > 12) bad.push(`t ${w.sim.time.toFixed(2)}: ${deg(angle(t.vel, cam)).toFixed(1)}° from the camera, ${deg(angle(t.vel, toLast)).toFixed(1)}° from its last seen place`);
      }
      expect(lockId(w), 'never relocked while untargetable').not.toBe(ph.id);
      if (ph.view().untargetable) {
        outTicks++;
        if (ph.alive() || (ph.view().presence ?? 1) >= PHANTOM.hittablePresence) outAlive++;
      }
    }
    console.log(`[phantomlock] phase-out at ${(k * FIXED_DT).toFixed(2)} s; ${throws} throws while untargetable; bad ${bad.length}; untargetable ticks ${outTicks}, of them alive() or visible ${outAlive}`);
    expect(throws).toBeGreaterThanOrEqual(10);
    expect(bad).toEqual([]);
    // back by its mark once a strike exists again: he steps down off the top (north, away from it) and waits
    const off = { x: 0, y: 0, z: -6 };
    for (let s = 0; s < Math.round(1.5 / FIXED_DT); s++) w.step(aimAt(w, { ...off, y: chestOf(w.player).y }, [], ['forward']));
    for (let s = 0; s < Math.round(30 / FIXED_DT) && !visible(ph); s++) w.step(aimAt(w, lastSeen));
    expect(visible(ph), 'it came back').toBe(true);
    w.step(aimAt(w, chestOf(ph)));
    w.step(aimAt(w, chestOf(ph), ['lock']));
    expect(lockId(w)).toBe(ph.id);
  });

  it('(c) a lock on a member that phases out while ANOTHER member is visible retargets to that one in the same update', T, () => {
    let seenCase = 0;
    // (a 1 × 1 top — on a wide one the block's own edge hides a member at its foot and the ordinary 2 s loss-of-sight
    // rule can let go first; Q again whenever the lock is off it and it is visible. Layouts where the locked member A
    // phases out while the other, B, is still in sight — B spawned first)
    for (const [ax, az, bx, bz] of [[-2, 6, 2, 6.5], [-3, 8, 3, 9], [-4, 6, 5, 7]]) {
      const sep = `A(${ax}, ${az}) B(${bx}, ${bz})`;
      const w = perch(2.6, [at(bx, 0, bz), at(ax, 0, az)], true);
      const [b, a] = w.phantoms as unknown as Actor[];
      let last = chestOf(a);
      w.step(aimAt(w, last));
      w.step(aimAt(w, last, ['lock']));
      console.log(`[phantomlock] (c) sep ${sep}: locked #${lockId(w)} (wanted #${a.id})`);
      if (lockId(w) !== a.id) continue;
      for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
        if (visible(a)) last = chestOf(a);
        if (lockId(w) === null && visible(a) && k % 10 === 0) w.step(aimAt(w, last, ['lock']));
        const wasLocked = lockId(w) === a.id;
        w.step(aimAt(w, last));
        if (wasLocked && a.view().untargetable) {
          // (it turns untargetable inside ITS update, after the player's in that step: his next update lets go — within
          // one tick)
          const bVisible = visible(b);
          w.step(aimAt(w, last));
          console.log(`[phantomlock] (c) sep ${sep}: #${a.id} out at ${w.sim.time.toFixed(2)}; #${b.id} visible ${bVisible}/${visible(b)}; lock → #${lockId(w)}`);
          if (bVisible && visible(b)) {
            expect(lockId(w)).toBe(b.id);
            seenCase++;
          } else expect(lockId(w)).not.toBe(a.id);
          break;
        }
      }
    }
    console.log(`[phantomlock] (c) cases with the other member visible: ${seenCase}`);
    expect(seenCase).toBe(3);
  });
});
void lockOf;
