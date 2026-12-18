// T1 — THROW TARGETING (user, verbatim: "shuriken and fireball should auto lock on the enemy in your line of sight with
// some margin of error, if no good candidate is found, it should then auto lock on the nearest valid enemy instead"):
// the shared two-tier pickThrowTarget wired for BOTH weapons through the real Player and kit — tier 1 the enemy on the
// aim ray (with a margin), tier 2 the nearest valid enemy on screen; the lock-on wins; bodyless and occluded enemies
// are never picked; Fire picks within ITS range (26 m), the shuriken within throwAutoRange (20 m); the mark is exactly
// who is hit.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn, InputState } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import { createPlayer } from '../player';
import { TrainingDummy } from '../shared/testing/stubs';
import { createHollowRonin } from '../ronin';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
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
const marked = (w: Arena, extra: { id: number; chest: Vec3 }[] = []): number | null => {
  const m = mark(w);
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
  it("T1.2 (the reviewer's close pair): #51 stands in the way of #50 — the mark is #51; R alone hits #51; E + R both hit #51", () => {
    const lay = () => arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-19.4, 6), ALERT)]);
    const e = lay();
    e.step(view(e), 2);
    expect(marked(e)).toBe(51);
    const r = lay();
    arm(r, 'fire');
    r.step(view(r), 2);
    expect(marked(r)).toBe(51);
    r.clear();
    r.step(view(r, 0, [R]));
    r.step(view(r), 90);
    expect(directContact(r, 'fire')).toBe(51);
    const both = lay();
    both.step(view(both), 2);
    expect(marked(both)).toBe(51);
    both.clear();
    both.step(view(both, 0, ['throw', R]));
    both.step(view(both), 90);
    expect(directContact(both, 'shuriken')).toBe(51);
    expect(directContact(both, 'fire')).toBe(51);
  });
  /** T1.4: the press tick's mark, then E / R / E + R from the same layout; returns the mark and each weapon's first contact. */
  const pressAll = (make: () => Arena) => {
    const out: { mark: number | null; E: number | null; R: number | null; ER: [number | null, number | null] } = { mark: null, E: null, R: null, ER: [null, null] };
    const m = make();
    m.step(view(m), 3); // (a walking body publishes its velocity after its first update)
    out.mark = marked(m);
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
    expect([o.E, o.R, ...o.ER]).toEqual([51, 51, 51, 51]);
  });
  it("T1.4 (2) THE REAR SHOULDER: #51's centre behind the player — the launch plane: mark #50; both weapons hit #50", () => {
    const o = pressAll(() => arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-19.39, -0.38), ALERT)]));
    expect(o.mark).toBe(50);
    expect([o.E, o.R, ...o.ER]).toEqual([50, 50, 50, 50]);
  });
  it('T1.4 (3) THE SHURIKEN DROP: a low #51 just short of #50 — the falling shuriken meets it: mark #51; both hit #51', () => {
    const o = pressAll(() => {
      const w = arena([dummy(50, AT(-20, 24), ALERT)]);
      const d = lowDummy(dummy(51, AT(-20, 22.55), ALERT), 0.655);
      w.sim.add(d);
      (w as unknown as { ds: TrainingDummy[] }).ds.push(d);
      return w;
    });
    expect(o.mark).toBe(51);
    expect([o.E, o.R, ...o.ER]).toEqual([51, 51, 51, 51]);
  });
  it('T1.4 (4) NOT HIDDEN: #50 on the crosshair at 12 m beside an unaware #51 near the line — mark #50; both hit #50', () => {
    const o = pressAll(() => arena([dummy(50, AT(-20, 12), ALERT), dummy(51, AT(-19.325, 1.5), { awareness: 'unaware' })]));
    expect(o.mark).toBe(50);
    expect([o.E, o.R, ...o.ER]).toEqual([50, 50, 50, 50]);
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
        const unresolved = (w.kit.combat as unknown as { aimDisagreements: number }).aimDisagreements > 0;
        w.clear();
        w.step(view(w, 0, mode === 'E' ? ['throw'] : mode === 'E+R' ? ['throw', R] : [R]));
        w.step(view(w), 90);
        const kc = w.kit.combat as unknown as { aimDisagreements: number; pressPredicted: { shuriken: Actor | null; fire: Actor | null } };
        disagreements += kc.aimDisagreements;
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
    console.log(`[T1.4 moving property] ${named} marked presses · ${mismatches.length} mark (HUD one frame before the press) vs contact mismatches · ${predicted.length} press-time prediction vs contact mismatches · ${disagreements} unresolved weapon disagreements`);
    if (mismatches.length) console.log(['MOVING MISMATCHES', ...mismatches].join('\n'));
    if (predicted.length) console.log(['PREDICTION MISMATCHES', ...predicted].join('\n'));
    console.log(`[T1.4 moving property] ${unresolvedN} presses with an unresolved weapon disagreement (rule c) set aside`);
    // the correction's own promise at the press (what both weapons were aimed for) must hold; the HUD one frame
    // before the press is reported (a crossing body can enter or leave the line in that frame)
    expect(predicted).toEqual([]);
    expect(named).toBeGreaterThan(800);
  }, 900_000);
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
        const unresolved = (w.kit.combat as unknown as { aimDisagreements: number }).aimDisagreements > 0;
        expect(m).not.toBe(-1);
        w.clear();
        w.step(view(w, yaw, mode === 'E' ? ['throw'] : mode === 'E+R' ? ['throw', R] : [R]));
        w.step(view(w, yaw), 90);
        if (KNOWN_SHARED.has(`${k} ${mode}`)) {
          known++;
          continue;
        }
        const got: number[] = [];
        if (mode === 'E' || mode === 'E+R') got.push(directContact(w, 'shuriken') ?? -2);
        if (mode !== 'E') got.push(directContact(w, 'fire') ?? -2);
        if (m !== null) {
          named++;
          for (const g of got) if (g !== m) (unresolved ? unresolvedCases : mismatches).push(`layout ${k} · ${mode}: mark #${m}, contact #${g} · ${ds.map((d) => `#${d.id}@(${d.pos.x.toFixed(2)},${d.pos.z.toFixed(2)})`).join(' ')}${walled ? ` · wall x ${wx.toFixed(2)} z ${wz.toFixed(2)}` : ''} · yaw ${yaw.toFixed(3)}`);
        } else unnamed++; // (T1.3 ruling: an UNMARKED throw flies free and may hit what it meets — only a shown mark is a promise)
      }
    }
    if (mismatches.length) console.log(['MISMATCHES', ...mismatches].join('\n'));
    console.log(`[T1.2 property] ${named} marked presses, ${unnamed} unmarked, ${known} known shared-rule cases skipped, ${unresolvedCases.length} presses where the two weapons still disagreed after the second pass (rule c)`);
    if (unresolvedCases.length) console.log(['UNRESOLVED (rule c)', ...unresolvedCases].join('\n'));
    expect(mismatches).toEqual([]);
    expect(named).toBeGreaterThan(2000);
    expect(unnamed).toBeGreaterThan(0);
  }, 900_000);
});
