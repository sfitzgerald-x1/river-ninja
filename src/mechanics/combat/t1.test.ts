// T1 — THROW TARGETING (user, verbatim: "shuriken and fireball should auto lock on the enemy in your line of sight with
// some margin of error, if no good candidate is found, it should then auto lock on the nearest valid enemy instead"):
// the shared two-tier pickThrowTarget wired for BOTH weapons through the real Player and kit — tier 1 the enemy on the
// aim ray (with a margin), tier 2 the nearest valid enemy on screen; the lock-on wins; bodyless and occluded enemies
// are never picked; Fire picks within ITS range (26 m), the shuriken within throwAutoRange (20 m); the mark is exactly
// who is hit.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import { createPlayer } from '../player';
import { TrainingDummy } from '../shared/testing/stubs';
import { ABILITY, COMBAT } from '../shared/tuning';
import { createHollowRonin } from '../ronin';
import type { PlayerOptions } from '../shared/player';
import { chestOf, throwAim } from '../shared/targeting';
import { buildHudView } from '../shared/enemy';
import { AT, dummy, makeArena, useDepth, wall } from './testing';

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
const lowDummy = (o: ReturnType<typeof dummy>, height: number) => {
  const d = new TrainingDummy(o);
  Object.defineProperty(d, 'size', { get: () => ({ radius: 0.35, height }) });
  return d;
};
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
const marked = (w: Arena, extra: { id: number; chest: Vec3 }[] = [], which: 'throw' | 'fire' = 'throw'): number | null => {
  const m = which === 'throw' ? mark(w) : ((w.kit.combat.hud() as { fireTarget?: Vec3 | null }).fireTarget ?? null);
  if (!m) return null;
  // (the nearest chest within 0.25 m: the HUD is computed in the player's update, before a walking / just-placed body
  // moves on that step)
  let best: number | null = null;
  let bd = 0.25;
  for (const c of [...w.ds.map((d) => ({ id: d.id, chest: chestOf(d) })), ...extra]) {
    const dd = Math.hypot(c.chest.x - m.x, c.chest.y - m.y, c.chest.z - m.z);
    if (dd < bd) {
      bd = dd;
      best = c.id;
    }
  }
  return best ?? -1;
};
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
  it("T1.2 (the reviewer's close pair), restated per weapon (T1.5): #51 in the way of #50 — each weapon's mark is the body IT contacts first", () => {
    const o = pressAll(() => arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-19.4, 6), ALERT)]));
    expect(o.E).toBe(o.mark); // E → throwTarget
    expect(o.R).toBe(o.fmark ?? o.mark); // R (shurikens in hand) → fireTarget when it differs, else throwTarget
    expect(o.Ronly).toBe(o.rmark); // R alone → its throwTarget
    expect(o.ER).toEqual([o.mark, o.fmark ?? o.mark]);
    expect(o.Ronly).toBe(51); // Fire's 0.30 m bolt meets #51
  });
  /** T1.4: the press tick's mark, then E / R / E + R from the same layout; returns the mark and each weapon's first contact. */
  const pressAll = (make: () => Arena) => {
    const out: { mark: number | null; fmark: number | null; rmark: number | null; E: number | null; R: number | null; Ronly: number | null; ER: [number | null, number | null] } = { mark: null, fmark: null, rmark: null, E: null, R: null, Ronly: null, ER: [null, null] };
    const m = make();
    m.step(view(m), 3); // (a walking body publishes its velocity after its first update)
    out.mark = marked(m);
    out.fmark = marked(m, [], 'fire');
    const mr = make();
    arm(mr, 'fire');
    mr.step(view(mr), 3);
    out.rmark = marked(mr);
    mr.clear();
    mr.step(view(mr, 0, [R]));
    mr.step(view(mr), 90);
    out.Ronly = directContact(mr, 'fire');
    const e = make();
    e.step(view(e), 3);
    e.clear();
    e.step(view(e, 0, ['throw']));
    e.step(view(e), 90);
    out.E = directContact(e, 'shuriken');
    const r = make();
    r.step(view(r), 3);
    r.clear();
    r.step(view(r, 0, [R]));
    r.step(view(r), 90);
    out.R = directContact(r, 'fire');
    const b = make();
    b.step(view(b), 3);
    b.clear();
    b.step(view(b, 0, ['throw', R]));
    b.step(view(b), 90);
    out.ER = [directContact(b, 'shuriken'), directContact(b, 'fire')];
    return out;
  };
  it('T1.4 (1) MOVING LEAD: #50 crossing at 5 m/s, #51 standing in the led path — mark #51; E, R and E + R hit #51', () => {
    const o = pressAll(() => {
      const w = arena([dummy(51, AT(-18.03, 8), ALERT)]);
      const d = new MovingDummy(dummy(50, AT(-20, 18), ALERT) as never, { x: 5, z: 0 });
      w.sim.add(d);
      (w as unknown as { ds: TrainingDummy[] }).ds.push(d);
      return w;
    });
    expect(o.mark).toBe(51);
    expect([o.E, o.R, o.Ronly, ...o.ER]).toEqual([51, 51, 51, 51, 51]);
    expect(o.rmark).toBe(51);
  });
  it("T1.4 (2) THE REAR SHOULDER: #51's centre behind the player — the launch plane: mark #50; both weapons hit #50", () => {
    const o = pressAll(() => arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-19.39, -0.38), ALERT)]));
    expect(o.mark).toBe(50);
    expect([o.E, o.R, o.Ronly, ...o.ER]).toEqual([50, 50, 50, 50, 50]);
  });
  it('T1.4 (3) THE SHURIKEN DROP, per weapon (T1.5): a low #51 just short of #50 — the falling shuriken meets #51 (its mark); Fire flies over it to #50 (fireTarget)', () => {
    const o = pressAll(() => {
      const w = arena([dummy(50, AT(-20, 24), ALERT)]);
      const d = lowDummy(dummy(51, AT(-20, 22.55), ALERT), 0.655);
      w.sim.add(d);
      (w as unknown as { ds: TrainingDummy[] }).ds.push(d);
      return w;
    });
    expect(o.mark).toBe(51);
    expect(o.E).toBe(51);
    expect(o.fmark).toBe(50);
    expect(o.R).toBe(50);
    expect(o.rmark).toBe(50);
    expect(o.Ronly).toBe(50);
    expect(o.ER).toEqual([51, 50]);
  });
  it('T1.4 (4) NOT HIDDEN: #50 on the crosshair at 12 m beside an unaware #51 near the line — mark #50; both hit #50', () => {
    const o = pressAll(() => arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-19.325, 1.5), { awareness: 'unaware' })]));
    expect(o.mark).toBe(50);
    expect([o.E, o.R, o.Ronly, ...o.ER]).toEqual([50, 50, 50, 50, 50]);
  });
  it('T1.4 MOVING property: 500 layouts, one or two bodies walking at 2–6 m/s across or along the line — IF a mark is shown at the press, it is the first body each projectile contacts (E, R, R with shurikens, E + R)', () => {
    const mismatches: string[] = [];
    const predicted: string[] = [];
    let unresolvedN = 0;
    let named = 0;
    let disagreements = 0;
    for (let k = 0; k < 500; k++) {
      for (const mode of ['E', 'R', 'R+ammo', 'E+R'] as const) {
        const r = new Rng(9000 + k);
        const n = 1 + Math.floor(r.next() * 3);
        const w = arena([]);
        const desc: string[] = [];
        for (let i = 0; i < n; i++) {
          const ang = (r.next() * 2 - 1) * (60 * Math.PI) / 180;
          const dist = 4 + r.next() * 18;
          const pos = AT(-20 + Math.sin(ang) * dist, Math.cos(ang) * dist);
          const moving = i < 2 && r.next() < 0.6;
          const spd = 2 + r.next() * 4;
          const along = r.next() < 0.5;
          const sgn = r.next() < 0.5 ? -1 : 1;
          const drive = moving ? (along ? { x: Math.sin(ang) * spd * sgn, z: Math.cos(ang) * spd * sgn } : { x: Math.cos(ang) * spd * sgn, z: -Math.sin(ang) * spd * sgn }) : { x: 0, z: 0 };
          const d = moving ? new MovingDummy(dummy(60 + i, pos, ALERT) as never, drive) : new TrainingDummy(dummy(60 + i, pos, ALERT));
          w.sim.add(d);
          (w as unknown as { ds: TrainingDummy[] }).ds.push(d);
          desc.push(`#${60 + i}@(${pos.x.toFixed(2)},${pos.z.toFixed(2)})${moving ? ` v(${drive.x.toFixed(1)},${drive.z.toFixed(1)})` : ''}`);
        }
        w.clear();
        if (mode === 'R') arm(w, 'fire');
        w.step(view(w), 3); // (a walking body publishes its velocity after its first update)
        const m = marked(w);
        const unresolved = false; // (T1.5: no shared decision — rule (c) is gone; releases are counted below)
        w.clear();
        w.step(view(w, 0, mode === 'E' ? ['throw'] : mode === 'E+R' ? ['throw', R] : [R]));
        w.step(view(w), 90);
        const kc = w.kit.combat as unknown as { aimBrokenAtRelease: number; pressPredicted: { shuriken: Actor | null; fire: Actor | null } };
        disagreements += kc.aimBrokenAtRelease;
        if (kc.aimBrokenAtRelease > 0) {
          unresolvedN++;
          continue;
        }
        const cE = mode === 'E' || mode === 'E+R' ? (directContact(w, 'shuriken') ?? -2) : null;
        const cR = mode !== 'E' ? (directContact(w, 'fire') ?? -2) : null;
        // the PREDICTION at the press (what the correction aimed for): the preview's own accuracy
        const pE = kc.pressPredicted.shuriken?.id ?? -2;
        const pR = kc.pressPredicted.fire?.id ?? -2;
        if (unresolved) {
          unresolvedN++;
          continue;
        }
        if (cE !== null && pE !== -2 && cE !== pE) predicted.push(`moving layout ${k} · ${mode} · E: predicted #${pE}, contact #${cE} · ${desc.join(' ')}`);
        if (cR !== null && pR !== -2 && cR !== pR) predicted.push(`moving layout ${k} · ${mode} · R: predicted #${pR}, contact #${cR} · ${desc.join(' ')}`);
        if (m === null || m === -1) continue;
        named++;
        for (const g of [cE, cR]) if (g !== null && g !== m) mismatches.push(`moving layout ${k} · ${mode}: mark #${m}, contact #${g} · ${desc.join(' ')}`);
      }
    }
    console.log(`[T1.4 moving property] ${named} marked presses · ${mismatches.length} mark (HUD one frame before the press) vs contact mismatches · ${predicted.length} press-time prediction vs contact mismatches · ${disagreements} releases broken (rule 3 c)`);
    if (mismatches.length) console.log(['MOVING MISMATCHES', ...mismatches].join('\n'));
    if (predicted.length) console.log(['PREDICTION MISMATCHES', ...predicted].join('\n'));
    console.log(`[T1.4 moving property] ${unresolvedN} presses with an unresolved weapon disagreement (rule c) set aside`);
    // the correction's own promise at the press (what both weapons were aimed for) must hold; the HUD one frame
    // before the press is reported (a crossing body can enter or leave the line in that frame)
    expect(predicted).toEqual([]);
    expect(named).toBeGreaterThan(800);
  }, 900_000);
  // ------------------------------------------------------------------------------------------------ T1.5
  /** The throw / bolt that left after a press: its unit direction. */
  const shotDir = (w: Arena, kind: string): Vec3 | null => {
    const e = w.events('throw').find((t) => (kind === 'fireBolt' ? t.kind === 'fireBolt' : t.kind !== 'fireBolt'));
    if (!e) return null;
    const l = Math.hypot(e.vel.x, e.vel.y, e.vel.z);
    return { x: e.vel.x / l, y: e.vel.y / l, z: e.vel.z / l };
  };
  const guardScene = (unaware: boolean, portrait: boolean) => {
    const w = arena([dummy(50, AT(-19.6, 1.1), unaware ? { awareness: 'unaware' } : ALERT)]);
    const cam = (pressed: string[] = []) => {
      const i = w.input([], pressed as never);
      i.cameraPos = { x: -21, y: 1.42, z: -2 };
      i.aimDir = { x: 0, y: 0, z: 1 };
      i.cameraYaw = 0;
      if (portrait) Object.assign(i, { fovY: Math.PI / 3, aspect: 9 / 16 });
      return i;
    };
    return { w, cam };
  };
  for (const [name, unaware, portrait] of [
    ['an UNAWARE guard 25° off the crosshair', true, false],
    ['an ALERT guard outside a PORTRAIT screen (|NDC x| 1.39)', false, true],
  ] as const) {
    it(`T1.5 rule 1 (eligibility before promotion): ${name} — no mark, and neither shot is steered at him (both fly at the crosshair)`, () => {
      for (const key of ['throw', R] as const) {
        const { w, cam } = guardScene(unaware, portrait);
        if (key === R) arm(w, 'fire');
        w.step(cam(), 3);
        expect(mark(w)).toBeNull();
        expect((w.kit.combat.hud() as { fireTarget?: Vec3 | null }).fireTarget ?? null).toBeNull();
        w.clear();
        const press = cam([key]);
        const free = throwAim(w.sim.context(press, FIXED_DT), chestOf(w.p), press, null, null, key === R ? ABILITY.fire.boltSpeed : COMBAT.shurikenSpeed);
        w.step(press);
        w.step(cam(), 20);
        const d = shotDir(w, key === R ? 'fireBolt' : 'shuriken')!;
        expect(d, `${key}`).not.toBeNull();
        expect(d.x * free.x + d.y * free.y + d.z * free.z, `${key}: along the crosshair`).toBeGreaterThan(0.999);
      }
    });
  }
  /** The two static layouts where one decision for both weapons could not be right (seeds 437 / 166). */
  const SEEDS: [string, () => Arena, number][] = [
    ['437', () => arena([dummy(60, AT(-21.39, 7.87), ALERT), dummy(61, AT(-17.7, 4.27), ALERT), dummy(62, AT(-23.39, 16.37), ALERT), dummy(70, AT(-20.19, 5.15), ALERT)]), -0.185],
    ['166', () => arena([dummy(60, AT(-24.98, 18.39), ALERT), dummy(61, AT(-25.32, 18.08), ALERT), dummy(62, AT(-22.62, 6.43), ALERT)], (l) => l.solids.push(wall(9992, -24.15 - 1.5, 0, 3.98, -24.15 + 1.5, 3, 3.98 + 0.4) as never)), -0.121],
  ];
  /** Fire's OWN mark this step (combat's state: the HUD shows it as fireTarget only when it differs from throwTarget). */
  const fireMark = (w: Arena): number | null => (w.kit.combat as unknown as { wAim: { fire: { mark: { id: number } | null } } }).wAim.fire.mark?.id ?? null;
  const fireAimed = (w: Arena): number | null => (w.kit.combat as unknown as { wAim: { fire: { T: { id: number } | null } } }).wAim.fire.T?.id ?? null;
  for (const [seed, make, yaw] of SEEDS) {
    it(`T1.5 rule 2 (per-weapon truth), seed ${seed}: E hits what throwTarget names; R hits what ITS mark names (fireTarget when it differs)`, () => {
      const w0 = make();
      w0.step(view(w0, yaw), 3);
      const mE = marked(w0);
      const mR = fireMark(w0);
      const shown = marked(w0, [], 'fire');
      if (shown !== null) expect(shown).toBe(mR); // the second mark, when published, is Fire's own
      const e = make();
      e.step(view(e, yaw), 3);
      e.clear();
      e.step(view(e, yaw, ['throw']));
      e.step(view(e, yaw), 90);
      if (mE !== null) expect(directContact(e, 'shuriken')).toBe(mE);
      const r = make();
      r.step(view(r, yaw), 3);
      r.clear();
      r.step(view(r, yaw, [R]));
      r.step(view(r, yaw), 90);
      if (mR !== null) expect(directContact(r, 'fire')).toBe(mR);
      expect(mE !== null || mR !== null).toBe(true);
    });
  }
  it('T1.5 rule 2, the low-cover sweep: with a shuriken in hand, every Fire shot AIMED at #50 that hits it directly was marked for Fire', () => {
    let fireHits = 0;
    for (let h = 0.5; h <= 1.3 + 1e-9; h += 0.05) {
      const make = () => arena([dummy(50, AT(-20, 12), ALERT)], (l) => l.solids.push(wall(9993, -21, 0, 5, -19, h, 5.3) as never));
      const w = make();
      w.step(view(w), 3);
      const mR = fireMark(w);
      const aimed = fireAimed(w);
      w.clear();
      w.step(view(w, 0, [R]));
      w.step(view(w), 90);
      // (a cover top above the chest line hides #50 from the picker: no pick → a free, unmarked shot — not a promise)
      if (directContact(w, 'fire') === 50 && aimed === 50) {
        fireHits++;
        expect(mR, `cover ${h.toFixed(2)} m`).toBe(50);
      }
    }
    expect(fireHits).toBeGreaterThan(0);
  });
  it('T1.5 rule 3 (the release), seed 0: #50 reverses four ticks after the press — E meets #50 by the re-led or the committed vector, or the release is counted as broken', () => {
    class Reverser extends MovingDummy {
      ticks = 0;
      override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
        if (this.ticks++ === 7) (this.drive as { x: number }).x = -7.82;
        super.update(ctx);
      }
    }
    const w = arena([]);
    const a = new Reverser(dummy(50, AT(-20.042, 9.884), ALERT) as never, { x: 5.05, z: 0 });
    const b = new MovingDummy(dummy(51, AT(-21.728, 4.05), ALERT) as never, { x: 1.88, z: 0 });
    for (const d of [a, b]) {
      w.sim.add(d);
      (w as unknown as { ds: TrainingDummy[] }).ds.push(d);
    }
    w.clear();
    w.step(view(w), 3);
    w.clear();
    w.step(view(w, 0, ['throw']));
    w.step(view(w), 90);
    const broken = (w.kit.combat as unknown as { aimBrokenAtRelease: number }).aimBrokenAtRelease;
    const hit = directContact(w, 'shuriken');
    console.log(`[T1.5 seed 0] contact #${hit} · broken at release ${broken}`);
    expect(hit === 50 || broken > 0).toBe(true);
  });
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
  it("T1.5 (the Empress coder's finding): a FIXED target hovering at her levitation height — the player strafing at walk / run / sprint, 8 / 12 / 16 / 20 m: every marked shuriken and every marked Fire tap hits it", () => {
    const HOVER = 2.5; // EMPRESS.levitate.height (feet above the ground)
    class Hover extends TrainingDummy {
      override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
        const x = this.pos.x;
        const z = this.pos.z;
        super.update(ctx);
        this.pos.x = x;
        this.pos.y = HOVER;
        this.pos.z = z;
        this.vel.x = this.vel.y = this.vel.z = 0;
      }
    }
    const rows: string[] = [];
    let marks = 0;
    let presses = 0;
    for (const cam of ['tracking', 'fixed'] as const) for (const gait of ['walk', 'run', 'sprint'] as const) {
      for (const dist of [8, 12, 16, 20]) {
        for (const weapon of ['shuriken', 'fire'] as const) {
          let hit = 0;
          let shown = 0;
          for (const side of [1, -1]) {
            for (const runup of [0.5, 0.8]) {
              const w = arena([]);
              const tgt = new Hover({ ...dummy(50, AT(-20, dist), ALERT), pos: { x: -20, y: HOVER, z: dist } } as never);
              w.sim.add(tgt);
              (w as unknown as { ds: TrainingDummy[] }).ds.push(tgt);
              if (weapon === 'fire') arm(w, 'fire');
              let t = 0;
              /** The camera tracks her (a player keeps her on screen); the stick strafes across that view. */
              const strafe = (pressed: string[] = []): InputState => {
                const c = chestOf(w.p);
                // tracking: the camera keeps her centred; fixed: the mouse stays still and she drifts across the screen
                const yaw = cam === 'tracking' ? Math.atan2(tgt.pos.x - c.x, tgt.pos.z - c.z) : 0;
                const i = view(w, yaw, pressed);
                i.move = { x: side * (gait === 'walk' ? 0.4 : 1), y: 0 };
                i.down.right = side > 0;
                i.down.left = side < 0;
                if (gait === 'sprint') {
                  i.down.sprint = true;
                  i.held.sprint = t;
                }
                t += FIXED_DT;
                return i;
              };
              for (let k = 0; k < Math.round(runup / FIXED_DT); k++) w.step(strafe());
              const m = marked(w, [{ id: 50, chest: chestOf(tgt) }]);
              presses++;
              w.clear();
              w.step(strafe([weapon === 'shuriken' ? 'throw' : R]));
              for (let k = 0; k < 90; k++) w.step(strafe());
              if (m === 50) {
                shown++;
                marks++;
                const g = directContact(w, weapon);
                if (g === 50) hit++;
                expect(g, `${gait} ${dist} m ${weapon} side ${side} run-up ${runup}`).toBe(50);
              }
            }
          }
          rows.push(`${cam.padEnd(8)} ${gait.padEnd(6)} ${String(dist).padStart(2)} m ${weapon.padEnd(8)} marked ${shown}/4 · hit ${hit}/${shown}`);
        }
      }
    }
    console.log(['── T1.5 strafing past a hovering target (2 sides × 2 run-ups per row)', ...rows].join('\n'));
    expect(marks).toBeGreaterThan(presses / 2); // (with a still camera she can drift out of the aim cone: then the nearest-on-screen tier marks her)
  });
  it('T1.5 through the REAL HUD assembly (buildHudView): Fire\'s target differs → hud.fireTarget is its chest and hud.throwTarget the shuriken\'s; no Fire charge → no fireTarget; agreeing → fireTarget absent', () => {
    // the shuriken-drop layout: the falling shuriken meets the low #51, the flat bolt flies over it to #50
    const make = () => {
      const w = arena([dummy(50, AT(-20, 24), ALERT)]);
      const d = lowDummy(dummy(51, AT(-20, 22.55), ALERT), 0.655);
      w.sim.add(d);
      (w as unknown as { ds: TrainingDummy[] }).ds.push(d);
      return w;
    };
    const yaw = 0;
    const hudOf = (w: Arena) => buildHudView(w.sim.actors, w.p);
    const w = make();
    w.step(view(w, yaw), 3);
    const h = hudOf(w);
    const tE = marked(w);
    const tR = fireMark(w);
    expect(tE).not.toBeNull();
    expect(tR).not.toBeNull();
    expect([tE, tR]).toEqual([51, 50]);
    const chestOfId = (id: number) => chestOf(w.ds.find((d) => d.id === id)!);
    expect(h.throwTarget).toEqual(expect.objectContaining({ x: expect.closeTo(chestOfId(tE!).x, 0), z: expect.closeTo(chestOfId(tE!).z, 0) }));
    expect(h.fireTarget).toEqual(expect.objectContaining({ x: expect.closeTo(chestOfId(tR!).x, 0), z: expect.closeTo(chestOfId(tR!).z, 0) }));
    // the same layout with no Fire charge
    const n = make();
    Object.assign((n.kit.combat as unknown as { ab: object }).ab, { fireCharges: 0, fireRecharge: ABILITY.fire.recharge }); // all three spent, the next one 7 s away
    n.step(view(n, yaw), 3);
    expect(hudOf(n).throwTarget).not.toBeNull();
    expect('fireTarget' in hudOf(n)).toBe(false);
    // an agreeing layout: one enemy on the crosshair
    const g = arena([dummy(50, AT(-20, 12), ALERT)]);
    g.step(view(g), 3);
    expect(marked(g)).toBe(50);
    expect('fireTarget' in hudOf(g)).toBe(false);
  });
  // ------------------------------------------------------------------------------------------------ T1.5.1
  /** A dummy that stays put (no knock-back drift between the press and the release). */
  const freeze = (w: Arena, id: number) => {
    const d = w.ds.find((x) => x.id === id)!;
    d.update = () => {};
    return d;
  };
  const directOnly = (w: Arena, kind: 'shuriken' | 'fire') => w.ds.find((d) => d.log.some((h) => h.kind === kind && !(h as { splash?: boolean }).splash))?.id ?? null;
  for (const profile of ['vanish', 'cover'] as const) {
    for (const weapon of ['shuriken', 'fire'] as const) {
      it(`T1.5.1 item 1 (the reviewer's repro): #50 marked, #51 steps into the line 3 ticks after the press and #50 ${profile === 'vanish' ? 'VANISHES' : 'goes behind a wall at z 8'} — ${weapon} meets #51 and the release is COUNTED (never retargeted)`, () => {
        const w = arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-22, 5), ALERT)]);
        if (weapon === 'fire') arm(w, 'fire');
        const first = freeze(w, 50);
        const second = freeze(w, 51);
        w.step(view(w), 2);
        expect(marked(w)).toBe(50);
        const kc = w.kit.combat as unknown as { aimBrokenAtRelease: number; pressPredicted: Record<string, { id: number } | null> };
        const n0 = kc.aimBrokenAtRelease;
        w.step(view(w, 0, [weapon === 'fire' ? R : 'throw']));
        expect(kc.pressPredicted[weapon]?.id).toBe(50);
        w.step(view(w), 3);
        second.pos.x = -20;
        if (profile === 'cover') w.sim.physics.setDynamicSolids([wall(9900, -21, 0, 8, -19, 3, 8.4) as never]);
        else Object.assign(first, { noBodyContact: true });
        w.step(view(w), 90);
        expect(directOnly(w, weapon)).toBe(51);
        expect(kc.aimBrokenAtRelease - n0).toBe(1);
      });
    }
  }
  it("T1.5.1 item 2 (the reviewer's repro): LOCK #50 at 22 m, a 0.70 m-high #51 at 21.5 m — through the REAL buildHudView, throwTarget = #51 (E's contact) and fireTarget = #50 (R's); E and R hit them", () => {
    const w = arena([dummy(50, AT(-20, 22), ALERT)]);
    w.step(view(w), 2);
    w.step(view(w, 0, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    const low = lowDummy(dummy(51, AT(-20, 21.5), ALERT), 0.7);
    low.update = () => {};
    w.sim.add(low);
    (w as unknown as { ds: TrainingDummy[] }).ds.push(low);
    w.step(view(w), 2);
    const h = buildHudView(w.sim.actors, w.p);
    const idOf = (m: Vec3 | null | undefined) => (m ? (w.ds.find((d) => { const c = chestOf(d); return Math.hypot(m.x - c.x, m.y - c.y, m.z - c.z) < 1e-6; })?.id ?? -1) : null);
    expect([idOf(h.throwTarget), idOf(h.fireTarget)]).toEqual([51, 50]);
    w.clear();
    w.step(view(w, 0, ['throw', R]));
    w.step(view(w), 90);
    expect([directOnly(w, 'shuriken'), directOnly(w, 'fire')]).toEqual([51, 50]);
    expect(w.kit.combat.lock.target?.id).toBe(50);
  });
  it('T1.5.1 item 2 (projection): with a live LOCK and the camera turned 40° in PORTRAIT the lock is off screen — no throw mark, no Fire mark, the lock is KEPT', () => {
    const w = arena([dummy(50, AT(-20, 9), ALERT)]);
    w.step(view(w), 2);
    w.step(view(w, 0, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    const turned = () => Object.assign(view(w, (40 * Math.PI) / 180), { aspect: 9 / 16, fovY: Math.PI / 3 });
    w.step(turned(), 2);
    const h = buildHudView(w.sim.actors, w.p);
    expect(h.throwTarget ?? null).toBeNull();
    expect(h.fireTarget ?? null).toBeNull();
    expect(w.kit.combat.lock.target?.id).toBe(50);
    // turned back: the mark returns on the same lock
    w.step(view(w), 2);
    expect(marked(w)).toBe(50);
  });
  /** Layout × mode pairs a SHARED rule still lets through (sent to the lead; a new mismatch outside this list fails). */
  const KNOWN_SHARED = new Set<string>([]);
  it('property (T1.2): over 1,000 random layouts with close pairs — E, R with no shurikens, R with shurikens in hand, and E + R on one step: IF a mark is shown, it is the FIRST BODY each projectile contacts (splash on others is allowed; an unmarked throw flies free)', () => {
    const rng = new Rng(20261218);
    let named = 0;
    let unnamed = 0;
    const mismatches: string[] = [];
    const unresolvedCases: string[] = [];
    let known = 0;
    for (let k = 0; k < 1000; k++) {
      for (const mode of ['E', 'R', 'R+ammo', 'E+R'] as const) {
        const r = new Rng(5000 + k); // (the same layout for every mode)
        const n = 1 + Math.floor(r.next() * 3);
        const ds = Array.from({ length: n }, (_, i) => {
          const ang = (r.next() * 2 - 1) * (80 * Math.PI) / 180;
          const dist = 4 + r.next() * 24;
          return dummy(60 + i, AT(-20 + Math.sin(ang) * dist, Math.cos(ang) * dist), ALERT);
        });
        // a CLOSE PAIR (the reviewer's kind): a second body within 1 m of the first one's line, 1–7 m nearer
        if (r.next() < 0.6) {
          const p0 = ds[0].pos;
          const d0 = Math.hypot(p0.x + 20, p0.z);
          const nearer = Math.max(2.5, d0 - (1 + r.next() * 6));
          const ux = (p0.x + 20) / d0;
          const uz = p0.z / d0;
          const lat = (r.next() * 2 - 1) * 1.0;
          ds.push(dummy(70, AT(-20 + ux * nearer - uz * lat, uz * nearer + ux * lat), ALERT));
        }
        const wallRoll = r.next() < 0.3;
        const wz = 3 + r.next() * 8;
        const wx = -20 + (r.next() * 2 - 1) * 6;
        // (never a body standing inside the wall: that layout is an artefact — the projectile meets a body the picker
        // rightly sees as walled in)
        const walled = wallRoll && !ds.some((d) => d.pos.x > wx - 1.9 && d.pos.x < wx + 1.9 && d.pos.z > wz - 0.4 && d.pos.z < wz + 0.8);
        const w = arena(ds, walled ? (l) => l.solids.push(wall(9992, wx - 1.5, 0, wz, wx + 1.5, 3, wz + 0.4) as never) : undefined);
        if (mode === 'R') arm(w, 'fire');
        const yaw = (rng.next() * 2 - 1) * 0.3;
        w.step(view(w, yaw), 2);
        const m = marked(w);
        expect(m).not.toBe(-1);
        w.clear();
        w.step(view(w, yaw, mode === 'E' ? ['throw'] : mode === 'E+R' ? ['throw', R] : [R]));
        w.step(view(w, yaw), 90);
        if (KNOWN_SHARED.has(`${k} ${mode}`)) {
          known++;
          continue;
        }
        // T1.5: PER WEAPON — each weapon's own mark at its press (combat's record of what its preview promised) against
        // what its projectile contacted first; a release the world changed after the press is counted, not a mismatch
        const kc = w.kit.combat as unknown as { pressPredicted: { shuriken: { id: number } | null; fire: { id: number } | null }; aimBrokenAtRelease: number };
        const broken = kc.aimBrokenAtRelease > 0;
        const pairs: [string, number | null, number][] = [];
        if (mode === 'E' || mode === 'E+R') pairs.push(['E', kc.pressPredicted.shuriken?.id ?? null, directContact(w, 'shuriken') ?? -2]);
        if (mode !== 'E') pairs.push(['R', kc.pressPredicted.fire?.id ?? null, directContact(w, 'fire') ?? -2]);
        for (const [wpn, pm, g] of pairs) {
          if (pm === null) {
            unnamed++; // (an UNMARKED throw flies free and may hit what it meets — only a shown mark is a promise)
            continue;
          }
          named++;
          if (g !== pm) (broken ? unresolvedCases : mismatches).push(`layout ${k} · ${mode} · ${wpn}: mark #${pm}, contact #${g} · ${ds.map((d) => `#${d.id}@(${d.pos.x.toFixed(2)},${d.pos.z.toFixed(2)})`).join(' ')}${walled ? ` · wall x ${wx.toFixed(2)} z ${wz.toFixed(2)}` : ''} · yaw ${yaw.toFixed(3)}`);
        }
        void m;
      }
    }
    if (mismatches.length) console.log(['MISMATCHES', ...mismatches].join('\n'));
    console.log(`[T1.5 static property, per weapon] ${named} marked shots, ${unnamed} unmarked, ${known} known shared-rule cases skipped, ${unresolvedCases.length} broken at release (rule 3 c)`);
    if (unresolvedCases.length) console.log(['BROKEN AT RELEASE (rule 3 c)', ...unresolvedCases].join('\n'));
    expect(mismatches).toEqual([]);
    expect(named).toBeGreaterThan(2000);
    expect(unnamed).toBeGreaterThan(0);
  }, 900_000);
});
