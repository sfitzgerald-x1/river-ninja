// T1 — THROW TARGETING (user, verbatim: "shuriken and fireball should auto lock on the enemy in your line of sight with
// some margin of error, if no good candidate is found, it should then auto lock on the nearest valid enemy instead"):
// the shared two-tier pickThrowTarget wired for BOTH weapons through the real Player and kit — tier 1 the enemy on the
// aim ray (with a margin), tier 2 the nearest valid enemy on screen; the lock-on wins; bodyless and occluded enemies
// are never picked; Fire picks within ITS range (26 m), the shuriken within throwAutoRange (20 m); the mark is exactly
// who is hit.
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import { createPlayer } from '../player';
import { TrainingDummy } from '../shared/testing/stubs';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { AT, dummy, makeArena } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
/** T1.4: a dummy that walks at a constant velocity (it publishes `vel`, so the throw leads it). */
class MovingDummy extends TrainingDummy {
  constructor(o: Parameters<typeof dummy>[2] & { id: number; pos: Vec3 }, readonly drive: { x: number; z: number }) {
    super(o as never);
  }
  override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
    this.vel.x = 0;
    this.vel.z = 0;
    super.update(ctx);
    if (this.alive()) {
      this.pos.x += this.drive.x * ctx.dt;
      this.pos.z += this.drive.z * ctx.dt;
    }
    this.vel.x = this.drive.x;
    this.vel.z = this.drive.z;
  }
}
/** T1.4: a LOW body (the shuriken's drop case). */
type Arena = ReturnType<typeof makeArena>;
type Weapon = 'shuriken' | 'fire';
const R = 'ability2' as Action;
const ALERT = { hp: 999, awareness: 'alert' as const };

const arena = (dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4]) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies, level);
  w.settle();
  w.kit.combat.grantAbility!('fire');
  w.clear();
  return w;
};
/** The camera behind the chest looking along `yaw` (level). */
const view = (w: Arena, yaw = 0, pressed: string[] = []): InputState => {
  const i = w.input([], pressed as never);
  const c = chestOf(w.p);
  const d = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - d.x * 3, y: c.y + 0.4, z: c.z - d.z * 3 };
  i.aimDir = d;
  i.cameraYaw = yaw;
  return i;
};
/** The id of the dummy (or actor) whose chest the mark names, or null. */
/** Arm the weapon: the shuriken (ammo in hand) or Fire (no shuriken: its mark shows). */
const arm = (w: Arena, weapon: Weapon) => {
  if (weapon === 'fire') (w.kit.combat as unknown as { ammo: number }).ammo = 0;
};
/** Press the weapon's key along `yaw` and let the projectile land; returns the id of the DIRECT hit (or null). */
/** The FIRST BODY a projectile of `weapon` contacted: the shuriken's hit, or Fire's DIRECT (non-splash) hit. */
const directContact = (w: Arena, weapon: Weapon): number | null => {
  if (weapon === 'shuriken') {
    const h = w.events('hit').find((x) => x.kind === 'shuriken');
    return h ? (h.targetId as number) : null;
  }
  const d = w.ds.find((x) => x.log.some((h) => h.kind === 'fire' && !(h as { splash?: boolean }).splash));
  return d ? d.id : null;
};

// (split for CI wall time: vitest runs files in parallel; same tests, same bodies)

describe('T1: two-tier throw targeting through the real Player and kit', () => {
  it('T1.5 STRESS (reported, not gated): targets that change motion during the wind-up — per weapon, wrong first body against the press mark, and how much of it rule 3 counted as broken at release', () => {
    type Profile = 'constant' | 'accelerate' | 'reverse' | 'displace';
    class ProfileDummy extends MovingDummy {
      tick = 0;
      constructor(o: never, drive: { x: number; z: number }, readonly profile: Profile, readonly at: number) {
        super(o, drive);
      }
      override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
        const d = this.drive as { x: number; z: number };
        if (this.tick >= this.at && this.profile === 'accelerate' && this.tick < this.at + 4) {
          // the reviewer's burst: + 1.25 m/s per tick along its course for 4 ticks (+ 5 m/s inside the wind-up), then held
          const l = Math.hypot(d.x, d.z) || 1;
          d.x += (d.x / l) * 1.25;
          d.z += (d.z / l) * 1.25;
        }
        if (this.tick === this.at + 4 && this.profile === 'reverse') {
          d.x *= -1.5;
          d.z *= -1.5;
        }
        if (this.tick === this.at + 4 && this.profile === 'displace') {
          const l = Math.hypot(d.x, d.z) || 1;
          this.pos.x += (-d.z / l) * 1.0;
          this.pos.z += (d.x / l) * 1.0;
        }
        this.tick++;
        super.update(ctx);
      }
    }
    const rows: string[] = [];
    for (const profile of ['constant', 'accelerate', 'reverse', 'displace'] as const) {
      let shots = 0;
      let wrong = 0;
      let missed = 0;
      let wrongBroken = 0;
      let broken = 0;
      for (let k = 0; k < 180; k++) {
        for (const mode of ['E', 'R', 'R+ammo'] as const) {
          const r = new Rng(7000 + k);
          const w = arena([]);
          const n = 1 + Math.floor(r.next() * 3);
          for (let i = 0; i < n; i++) {
            const ang = (r.next() * 2 - 1) * (40 * Math.PI) / 180;
            const dist = 5 + r.next() * 14;
            const spd = 2 + r.next() * 4;
            const sgn = r.next() < 0.5 ? -1 : 1;
            const drive = { x: Math.cos(ang) * spd * sgn, z: -Math.sin(ang) * spd * sgn };
            const d = new ProfileDummy(dummy(60 + i, AT(-20 + Math.sin(ang) * dist, Math.cos(ang) * dist), ALERT) as never, drive, profile, 4);
            w.sim.add(d);
            (w as unknown as { ds: TrainingDummy[] }).ds.push(d);
          }
          w.clear();
          if (mode === 'R') arm(w, 'fire');
          w.step(view(w), 3);
          w.clear();
          w.step(view(w, 0, mode === 'E' ? ['throw'] : [R]));
          w.step(view(w), 90);
          const kc = w.kit.combat as unknown as { pressPredicted: { shuriken: { id: number } | null; fire: { id: number } | null }; aimBrokenAtRelease: number };
          const pm = (mode === 'E' ? kc.pressPredicted.shuriken : kc.pressPredicted.fire)?.id ?? null;
          broken += kc.aimBrokenAtRelease;
          if (pm === null) continue;
          shots++;
          const g = directContact(w, mode === 'E' ? 'shuriken' : 'fire');
          if (g !== pm) {
            wrong++;
            if (g === null) missed++;
            if (kc.aimBrokenAtRelease > 0) wrongBroken++;
          }
        }
      }
      rows.push(`${profile.padEnd(10)} ${shots} marked shots · wrong first body ${wrong} (${((100 * wrong) / Math.max(1, shots)).toFixed(2)} %; ${missed} of them hit nothing) · of which counted broken at release ${wrongBroken} · releases broken ${broken}`);
    }
    console.log(['── T1.5 STRESS (180 layouts × E / R / R with shurikens; the target changes motion 4 ticks after the press, inside the wind-up)', ...rows].join('\n'));
    expect(rows).toHaveLength(4);
  }, 900_000);
});
