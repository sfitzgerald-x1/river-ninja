// T1 — THROW TARGETING (user, verbatim: "shuriken and fireball should auto lock on the enemy in your line of sight with
// some margin of error, if no good candidate is found, it should then auto lock on the nearest valid enemy instead"):
// the shared two-tier pickThrowTarget wired for BOTH weapons through the real Player and kit — tier 1 the enemy on the
// aim ray (with a margin), tier 2 the nearest valid enemy on screen; the lock-on wins; bodyless and occluded enemies
// are never picked; Fire picks within ITS range (26 m), the shuriken within throwAutoRange (20 m); the mark is exactly
// who is hit.
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, InputState } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import { createPlayer } from '../player';
import { createHollowRonin } from '../ronin';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { AT, dummy, makeArena, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
type Weapon = 'shuriken' | 'fire';
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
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
const mark = (w: Arena): Vec3 | null => (w.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;
/** The id of the dummy (or actor) whose chest the mark names, or null. */
const marked = (w: Arena, extra: { id: number; chest: Vec3 }[] = []): number | null => {
  const m = mark(w);
  if (!m) return null;
  for (const c of [...w.ds.map((d) => ({ id: d.id, chest: chestOf(d) })), ...extra]) if (Math.hypot(c.chest.x - m.x, c.chest.y - m.y, c.chest.z - m.z) < 1e-6) return c.id;
  return -1;
};
/** Arm the weapon: the shuriken (ammo in hand) or Fire (no shuriken: its mark shows). */
const arm = (w: Arena, weapon: Weapon) => {
  if (weapon === 'fire') (w.kit.combat as unknown as { ammo: number }).ammo = 0;
};
/** Press the weapon's key along `yaw` and let the projectile land; returns the id of the DIRECT hit (or null). */
const fire = (w: Arena, weapon: Weapon, yaw = 0): number | null => {
  w.clear();
  w.step(view(w, yaw, [weapon === 'fire' ? R : 'throw']));
  w.step(view(w, yaw), 90);
  const kind = weapon === 'fire' ? 'fire' : 'shuriken';
  const first = w.events('hit').find((h) => h.kind === kind);
  return first ? (first.targetId as number) : null;
};

describe('T1: two-tier throw targeting through the real Player and kit', () => {
  useDepth(ALL_ON);
  for (const weapon of ['shuriken', 'fire'] as const) {
    it(`${weapon}: an enemy in the AIM cone beats a nearer one outside it`, () => {
      // 50 on the crosshair at 12 m; 51 at 6.4 m but 39° off (outside 9° + atan(1.2 / 6.4))
      const w = arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-16, 5), ALERT)]);
      arm(w, weapon);
      w.step(view(w), 2);
      expect(marked(w)).toBe(50);
      expect(fire(w, weapon)).toBe(50);
    });
    it(`${weapon}: an empty aim cone falls back to the NEAREST valid enemy on screen`, () => {
      // 51 at 11.3 m, 45° off; 52 at 16.3 m, 42° off — neither in tier 1: the nearer one
      const w = arena([dummy(51, AT(-12, 8), ALERT), dummy(52, AT(-31, 12), ALERT)]);
      arm(w, weapon);
      w.step(view(w), 2);
      expect(marked(w)).toBe(51);
      expect(fire(w, weapon)).toBe(51);
    });
    it(`${weapon}: an enemy behind a wall is skipped in BOTH tiers`, () => {
      // tier 1: 50 on the crosshair behind a wall → 51 (in the open, 37° off) instead
      const w1 = arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-14, 8), ALERT)], (l) => l.solids.push(wall(9990, -21.5, 0, 6, -18.5, 3, 6.4) as never));
      arm(w1, weapon);
      w1.step(view(w1), 2);
      expect(marked(w1)).toBe(51);
      expect(fire(w1, weapon)).toBe(51);
      // tier 2: the nearer 52 (45°) behind a wall → the farther 53 (on screen, in the open)
      const w2 = arena([dummy(52, AT(-14, 6), ALERT), dummy(53, AT(-30, 11), ALERT)], (l) => l.solids.push(wall(9991, -17.2, 0, 2.6, -16.8, 3, 4) as never));
      arm(w2, weapon);
      w2.step(view(w2), 2);
      expect(marked(w2)).toBe(53);
      expect(fire(w2, weapon)).toBe(53);
    });
    it(`${weapon}: a vanished (bodyless) REAL Hollow Ronin is skipped — the mark moves to the next valid enemy`, () => {
      const w = arena([dummy(51, AT(-17.4, 10), ALERT)]);
      const r = createHollowRonin({ id: 951, kind: 'shogun', boss: 'hollowRonin', pos: AT(-20, 9), yaw: Math.PI, groupId: 99 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
      r.update = () => {};
      Object.assign(r, { state: 'idle', presence: 1 });
      w.sim.add(r);
      arm(w, weapon);
      w.step(view(w), 2);
      expect(marked(w, [{ id: 951, chest: chestOf(r) }])).toBe(951); // with a body, on the crosshair: him
      Object.assign(r, { state: 'evade', presence: 0 });
      w.step(view(w), 2);
      expect(marked(w, [{ id: 951, chest: chestOf(r) }])).toBe(51);
      expect(fire(w, weapon)).toBe(51);
    });
    it(`${weapon}: the LOCK-ON overrides both tiers`, () => {
      // lock 51 (off to the right), then look straight at 50: the lock still owns the throw
      const w = arena([dummy(50, AT(-20, 10), ALERT), dummy(51, AT(-14, 9), ALERT)]);
      arm(w, weapon);
      const yaw51 = Math.atan2(6, 9);
      w.step(view(w, yaw51), 2);
      w.step(view(w, yaw51, ['lock']));
      w.step(view(w, yaw51));
      expect(w.events('lockOn').at(-1)?.targetId).toBe(51);
      w.step(view(w, 0), 2);
      expect(marked(w)).toBe(51);
      expect(fire(w, weapon, 0)).toBe(51);
    });
  }
  it("T1.1 (the reviewer's fixture): ONE pick for both weapons — R alone hits the marked enemy, and E + R on one step hit the same one", () => {
    // #50 on the crosshair at 24 m (AIM tier, angle first), #51 at 10 m but 37° off
    const lay = () => arena([dummy(50, AT(-20, 24), ALERT), dummy(51, AT(-14, 8), ALERT)]);
    const r = lay();
    r.step(view(r), 2);
    const m = marked(r);
    expect(m).toBe(50);
    arm(r, 'fire');
    r.step(view(r), 2);
    expect(marked(r)).toBe(m); // the same pick whichever weapon would act
    expect(fire(r, 'fire')).toBe(m);
    const both = lay();
    both.step(view(both), 2);
    both.clear();
    both.step(view(both, 0, ['throw', R]));
    both.step(view(both), 90);
    const ids = new Set(both.events('hit').filter((h) => h.kind === 'shuriken' || h.kind === 'fire').map((h) => h.targetId));
    expect([...ids]).toEqual([m]);
  });
  it('property: over 200 random layouts × both weapons (Fire with and without shurikens in hand), whoever the mark names on the press tick is who is hit — with no mark, nobody within the weapon\'s range is hit', () => {
    const rng = new Rng(20261218);
    let named = 0;
    let unnamed = 0;
    for (let k = 0; k < 200; k++) {
      for (const weapon of ['shuriken', 'fire', 'fireWithAmmo'] as const) {
        const range = COMBAT.throwAutoRange; // (T1.1: one auto-target range for both weapons)
        const r = new Rng(1000 + k); // (the same layout for both weapons)
        const n = 1 + Math.floor(r.next() * 4);
        const ds = Array.from({ length: n }, (_, i) => {
          const ang = (r.next() * 2 - 1) * (80 * Math.PI) / 180;
          const dist = 4 + r.next() * 24;
          return dummy(60 + i, AT(-20 + Math.sin(ang) * dist, Math.cos(ang) * dist), ALERT);
        });
        const walled = r.next() < 0.4;
        const wz = 3 + r.next() * 8;
        const wx = -20 + (r.next() * 2 - 1) * 6;
        const w = arena(ds, walled ? (l) => l.solids.push(wall(9992, wx - 1.5, 0, wz, wx + 1.5, 3, wz + 0.4) as never) : undefined);
        if (weapon === 'fire') arm(w, 'fire'); // ('fireWithAmmo': R pressed with shurikens in hand — the mark is the shuriken's)
        const yaw = (rng.next() * 2 - 1) * 0.3;
        w.step(view(w, yaw), 2);
        const m = marked(w);
        expect(m).not.toBe(-1); // (the mark is always some dummy's chest)
        const hit = fire(w, weapon === 'shuriken' ? 'shuriken' : 'fire', yaw);
        if (m !== null) {
          named++;
          expect(hit, `layout ${k} · ${weapon}`).toBe(m);
        } else {
          unnamed++;
          if (hit !== null) {
            const d = w.ds.find((x) => x.id === hit)!;
            expect(Math.hypot(d.pos.x + 20, d.pos.z), `layout ${k} · ${weapon}: unmarked hit inside range`).toBeGreaterThan(range - 1);
          }
        }
      }
    }
    expect(named).toBeGreaterThan(300); // (the property is exercised: most layouts have a mark)
    expect(unnamed).toBeGreaterThan(0);
  }, 300_000);
});
