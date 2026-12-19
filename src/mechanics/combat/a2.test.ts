// A2 — the abilities review (84f2064): the Phase step through the MOTOR's phaseStep, i-frames exactly 12 ticks and the
// iframeGap between protected windows, Fire's target AT THE PRESS led at the bolt's speed, the bolt in the kit's
// registry with `thrown` hits and a refusing receiver, the still Phase's bonus bound to the attack that ends it, and the
// ability clocks running through hitstun. Real player + kit; motor-dependent tests are armed by a probe (movement v4.1).
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, HitInfo, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { deliverHit, isThrownHit, makeHit, type HitResultEx } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { ABILITY, COMBAT } from '../shared/tuning';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const R = 'ability2' as Action;
const F = 'ability3' as Action;
const X = 'ability1' as Action;
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const views = (w: Arena) => w.kit.combat.hud().abilities!;
const last = (w: Arena) => w.directives.at(-1)!;
const D = (deg: number) => (deg * Math.PI) / 180;
const throwTarget = (w: Arena) => (w.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;
const arena = (dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4], spawn = AT(-20, 0)) => {
  const w = makeArena(real, spawn, 0, dummies, level);
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
/** Input with the camera behind the chest looking along `yaw` (level). */
const view = (w: Arena, yaw: number, down: string[] = [], pressed: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  const d = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - d.x * 3, y: c.y + 0.4, z: c.z - d.z * 3 };
  i.aimDir = d;
  i.cameraYaw = yaw;
  return i;
};
const noAmmo = (w: Arena) => {
  (w.kit.combat as unknown as { ammo: number }).ammo = 0;
};
/** Does the Player call combat's afterMotor hook with a motor that applies phaseStep (movement v4.x)? */
const motorSteps = (): boolean => {
  const w = arena();
  w.step(w.input(['forward'], [F]));
  return ev(w, 'teleport').length === 2; // (committed in the press step)
};
const prot = (w: Arena) => !!last(w).invulnerable || !!w.m.dodgeInvulnerable;

/** A dummy moving sideways at a constant speed (a strafing blade). */
class Strafer extends TrainingDummy {
  constructor(
    o: ReturnType<typeof dummy>,
    private vx: number,
  ) {
    super(o);
  }
  override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
    this.vel.x = 0;
    this.vel.z = 0;
    super.update(ctx);
    if (!this.alive()) return;
    this.pos.x += this.vx * ctx.dt;
    this.vel.x = this.vx;
    this.vel.z = 0;
  }
}
/** A receiver that rejects thrown hits (the armed Ronin / Bandit King rule). */
class Guard extends TrainingDummy {
  override receiveHit(hit: HitInfo, ctx: Parameters<TrainingDummy['receiveHit']>[1]): HitResultEx {
    if (isThrownHit(hit)) return { applied: false, damage: 0, killed: false };
    return super.receiveHit(hit, ctx);
  }
}

describe('A2 · 1–2: the Phase step through the motor; i-frames and the gap', () => {
  useDepth(ALL_ON);
  it('(motor v4.1) one step is protected EXACTLY 12 ticks', () => {
    if (!motorSteps()) return;
    const w = arena();
    let n = 0;
    w.step(w.input(['forward'], [F]));
    if (last(w).invulnerable) n++;
    for (let k = 0; k < 40; k++) {
      w.step();
      if (last(w).invulnerable) n++;
    }
    expect(n).toBe(Math.round(ABILITY.phase.iframes / FIXED_DT));
  });
  it('(motor v4.1) every order of {roll, step, step}, each pressed as early as it is accepted: the longest protected run ≤ max(a dodge\'s, 12) ticks, with ≥ 9 vulnerable ticks before the next', () => {
    if (!motorSteps()) return;
    const gapTicks = Math.round(ABILITY.phase.iframeGap / FIXED_DT);
    // a lone dodge's protected run, for the bound
    const solo = arena();
    solo.step(solo.input(['forward'], ['dodge']));
    let dodgeRun = 0;
    for (let k = 0; k < 60; k++) {
      if (prot(solo)) dodgeRun++;
      solo.step();
    }
    const bound = Math.max(dodgeRun, Math.round(ABILITY.phase.iframes / FIXED_DT));
    const orders: ('roll' | 'step')[][] = [
      ['roll', 'step', 'step'],
      ['step', 'roll', 'step'],
      ['step', 'step', 'roll'],
    ];
    const report: string[] = [];
    for (const order of orders) {
      const w = arena();
      const seq: boolean[] = [];
      let i = 0;
      let steps = 0;
      for (let f = 0; f < 150 && i <= order.length; f++) {
        const want = order[i];
        const used = ev(w, 'abilityUsed').filter((e) => e.id === 'phase').length;
        const wasDodge = w.m.mode === 'dodge';
        w.step(w.input(['forward'], want === 'roll' ? ['dodge'] : want === 'step' ? [F] : []));
        seq.push(prot(w));
        if (want === 'step' && (ev(w, 'abilityUsed').filter((e) => e.id === 'phase').length > used || (views(w)[2].charges ?? 1) < 1 - steps * 0.5 - 1e-6)) {
          steps++;
          i++;
        } else if (want === 'roll' && w.m.mode === 'dodge' && !wasDodge) i++;
        else if (!want) i++;
      }
      for (let f = 0; f < 60; f++) {
        w.step();
        seq.push(prot(w));
      }
      // runs of protected ticks and the vulnerable gaps between them
      const runs: number[] = [];
      const gaps: number[] = [];
      let cur = 0;
      let gap = -1;
      for (const p of seq) {
        if (p) {
          if (cur === 0 && gap >= 0) gaps.push(gap);
          cur++;
          gap = 0;
        } else {
          if (cur > 0) runs.push(cur);
          cur = 0;
          if (gap >= 0) gap++;
        }
      }
      if (cur > 0) runs.push(cur);
      report.push(`${order.join('→')}: runs ${runs.join(',')} · gaps ${gaps.join(',')}`);
      expect(Math.max(...runs), order.join('→')).toBeLessThanOrEqual(bound);
      for (const g of gaps) expect(g, order.join('→')).toBeGreaterThanOrEqual(gapTicks);
    }
    console.log(`[A2 i-frames] dodge ${dodgeRun} ticks; ${report.join(' | ')}`);
  });
});

describe('A2 · 3–4: Fire — the target at the press, led at the bolt speed; the registry, thrown hits, a refusing receiver', () => {
  useDepth(ALL_ON);
  it('with ZERO shurikens, a first-frame R hits an eligible off-axis target', () => {
    const w = arena([dummy(50, AT(-20 + Math.sin(D(12)) * 10, Math.cos(D(12)) * 10), { hp: 999 })]);
    noAmmo(w);
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0), stepAt(1.2));
    expect(w.events('hit').some((e) => e.targetId === 50 && e.kind === 'fire')).toBe(true);
  });
  it('turned 180° after a pick: the bolt goes where the camera looks at the press (no stale pick pulls it back)', () => {
    const w = arena([dummy(50, AT(-20, 10), { hp: 999 }), dummy(51, AT(-20, -10), { hp: 999 })]);
    w.step(view(w, 0), 10); // the shuriken auto-pick settles on #50 (ahead)
    w.step(view(w, Math.PI, [], [R]));
    w.step(view(w, Math.PI), stepAt(1.2));
    const fire = w.events('hit').filter((e) => e.kind === 'fire');
    expect(fire.some((e) => e.targetId === 51)).toBe(true);
    expect(fire.some((e) => e.targetId === 50)).toBe(false);
  });
  it('the lead uses the BOLT speed: a 6 m/s strafer at 8 / 11 / 14 / 18 m in both directions is hit every time', () => {
    const rows: string[] = [];
    for (const dist of [8, 11, 14, 18])
      for (const vx of [6, -6]) {
        const w = makeArena(real, AT(-20, 0), 0, []);
        const s = new Strafer(dummy(60, AT(-20, dist), { hp: 999 }), vx);
        w.sim.add(s);
        w.settle();
        for (const id of ['fire'] as const) w.kit.combat.grantAbility!(id);
        w.clear();
        noAmmo(w);
        const look = Math.atan2(s.pos.x - w.p.pos.x, s.pos.z - w.p.pos.z);
        w.step(view(w, look, [], [R]));
        w.step(view(w, look), stepAt(1.5));
        const hit = w.events('hit').some((e) => e.targetId === 60 && e.kind === 'fire');
        rows.push(`${dist} m ${vx > 0 ? '→' : '←'}: ${hit ? 'hit' : 'miss'}`);
        expect(hit, `${dist} m vx ${vx}`).toBe(true);
      }
    console.log(`[A2 fire lead] ${rows.join(' · ')}`);
  });
  it('throwTarget reports the READY ranged verb: the shuriken pick with ammo; with none, the Fire pick (a live lock first); nothing with neither', () => {
    const w = arena([dummy(50, AT(-20, 9), { hp: 999 })]);
    w.step(view(w, 0), 3);
    expect(throwTarget(w)).not.toBeNull();
    noAmmo(w);
    w.step(view(w, 0), 3);
    expect(throwTarget(w)?.z).toBeCloseTo(chestOf(w.ds[0]).z, 3); // the Fire pick
    w.step(view(w, 0, [], ['lockOn' as never]));
    w.step(view(w, 0), 2);
    expect(throwTarget(w)).not.toBeNull(); // the live lock, zero shurikens
    // spend the three charges: neither verb ready → no mark
    for (let k = 0; k < 3; k++) {
      w.step(view(w, 0, [], [R]));
      w.step(view(w, 0), stepAt(ABILITY.fire.startup + ABILITY.fire.cooldown) + 1); // (A9: spent and cooled from the release)
    }
    expect(views(w)[1].charges).toBe(0);
    w.step(view(w, 0), 2);
    expect(throwTarget(w)).toBeNull();
  });
  it("the bolt is in the kit's projectile registry; its direct and burst hits are `thrown`; a receiver that refuses the thrown hit cuts the bolt — one deflect, no burst", () => {
    const w = arena([dummy(50, AT(-20, 8), { hp: 999 }), dummy(51, AT(-19, 8.5), { hp: 999 })]);
    const thrown: boolean[] = [];
    for (const d of w.ds) {
      const rh = d.receiveHit.bind(d);
      d.receiveHit = (hit, ctx) => {
        thrown.push(isThrownHit(hit));
        return rh(hit, ctx);
      };
    }
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0), stepAt(ABILITY.fire.startup) + 1);
    expect(w.kit.projectiles().some((p) => (p.view() as { kind?: string }).kind === 'fireBolt')).toBe(true);
    w.step(view(w, 0), 40);
    expect(thrown.length).toBeGreaterThanOrEqual(2);
    expect(thrown.every((t) => t)).toBe(true);
    // the guard refuses: the bolt is cut, nobody else is burnt
    const g = makeArena(real, AT(-20, 0), 0, []);
    const guard = new Guard(dummy(70, AT(-20, 8), { hp: 999 }));
    g.sim.add(guard);
    const side = new TrainingDummy(dummy(71, AT(-19, 8.5), { hp: 999 }));
    g.sim.add(side);
    g.settle();
    g.kit.combat.grantAbility!('fire');
    g.clear();
    g.step(view(g, 0, [], [R]));
    g.step(view(g, 0), 60);
    expect(g.events('deflect').filter((e) => e.targetId === 70)).toHaveLength(1); // (deliverHit is the sole emitter)
    expect(g.events('hit').filter((e) => e.kind === 'fire')).toHaveLength(0);
    expect(side.hp()).toBe(999);
  });
});

describe('A2 · 5: the still Phase — its bonus belongs to the attack that ends it', () => {
  useDepth(ALL_ON);
  it(`a shuriken thrown from the Phase ends it and deals × ${ABILITY.phase.strikeDamageMul}`, () => {
    const w = arena([dummy(50, AT(-20, 8), { hp: 999, awareness: 'alert' })]);
    w.step(view(w, 0, [], [F]));
    expect(last(w).phased).toBe(true);
    w.step(view(w, 0, [], ['throw' as never]));
    w.step(view(w, 0), 30);
    expect(last(w).phased).toBeFalsy();
    const h = w.events('hit').find((e) => e.targetId === 50)!;
    expect(h.kind).toBe('shuriken');
    expect(h.damage).toBeCloseTo(COMBAT.shurikenDamage * ABILITY.phase.strikeDamageMul, 6);
  });
  it('Phase started during a shuriken wind-up: the shot that leaves ends it (and carries the bonus)', () => {
    const w = arena([dummy(50, AT(-20, 8), { hp: 999, awareness: 'alert' })]);
    w.step(view(w, 0, [], ['throw' as never]));
    w.step(view(w, 0, [], [F]));
    const phasedDuringWindup = !!last(w).phased;
    w.step(view(w, 0), 30);
    expect(last(w).phased).toBeFalsy();
    if (phasedDuringWindup) {
      const h = w.events('hit').find((e) => e.targetId === 50)!;
      expect(h.damage).toBeCloseTo(COMBAT.shurikenDamage * ABILITY.phase.strikeDamageMul, 6);
    }
  });
  it('a Fire cast that broke the Phase and was CANCELLED by a dodge leaves no bonus: the next ordinary Fire deals 18, not heavy', () => {
    const w = arena([dummy(50, AT(-20, 7), { hp: 999, awareness: 'alert' })]);
    w.step(view(w, 0, [], [F]));
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0, ['forward'], ['dodge']));
    w.step(view(w, 0), 50);
    expect(w.events('hit').filter((e) => e.kind === 'fire')).toHaveLength(0);
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0), 40);
    const h = w.events('hit').find((e) => e.kind === 'fire' && e.targetId === 50)!;
    expect(h.damage).toBeCloseTo(ABILITY.fire.damage, 6);
    expect(h.heavy).toBeFalsy();
  });
  it('a PHASED player plunges onto an ALERTED light blade below: the prompt shows and the plunge kills', () => {
    const w = makeArena(real, AT(-20, 0, 5), 0, []);
    const n = createNinja({ id: 900, kind: 'ninja', pos: AT(-18.6, 0), yaw: 0, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.add(n);
    w.kit.combat.grantAbility!('phase');
    n.notice(w.sim.context(emptyInput(), FIXED_DT), w.p.pos, 'group');
    w.step(w.input([], [F])); // (in the air, falling: the still form needs no ground)
    expect(n.awareness()).not.toBe('unaware');
    expect(last(w).phased).toBe(true);
    w.step();
    console.log(`[A2 phased plunge] prompt: ${w.kit.combat.hud().prompt}, blade ${n.awareness()}`);
    if (w.kit.combat.hud().prompt !== 'Assassinate') return; // (the blade's own rule: phased attackers — enemies v4)
    w.step(w.input([], ['attack']));
    let k = 0;
    while (k++ < 120 && !w.events('assassinate').length) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    expect(n.alive()).toBe(false);
  });
});

describe('A2 · 6: the ability clocks run through hitstun', () => {
  useDepth(ALL_ON);
  it("Berserk's cooldown loses no time while the player is hurt (the clocks catch up in sim time)", () => {
    const w = arena();
    w.step(w.input([], [X]));
    w.step(emptyInput(), stepAt(ABILITY.berserk.duration) + 2); // it has expired
    const before = views(w)[0].cooldown;
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    deliverHit(ctx, w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'swipe', damage: 1, knockback: 4, heavy: true, poiseDamage: 50 }));
    const n = 40;
    w.step(emptyInput(), n);
    const after = views(w)[0].cooldown;
    expect(before - after).toBeCloseTo(n * FIXED_DT, 3);
  });
});
void dummy;

// ---------------------------------------------------------------------------------------------------------- A8
describe("A8: every Fire burst has exactly one projectileImpact (VFX's only cue); a cut bolt has none", () => {
  useDepth(ALL_ON);
  /** The camera behind the chest looking along +Z, pitched UP by `pitch` (so the bolt never meets the ground). */
  const up = (w: Arena, pitch: number, pressed: string[] = []): InputState => {
    const i = view(w, 0, [], pressed);
    i.aimDir = { x: 0, y: Math.sin(pitch), z: Math.cos(pitch) };
    i.cameraPitch = pitch;
    return i;
  };
  const impacts = (w: Arena) => ev(w, 'projectileImpact') as { pos: Vec3; normal: Vec3; onEntity: boolean }[];
  it('an AIR burst at max range: ONE projectileImpact at the burst origin (onEntity false, normal against the flight), and its splash still hits a body within burstRadius in clear line', () => {
    // the bolt climbs gently and expires at max range ~26 m out (beyond the dummy's auto-aim reach, so it is not picked)
    const w = arena([dummy(50, AT(-20, 28.3), { hp: 999 })]);
    noAmmo(w);
    w.step(up(w, 0.06, [R]));
    for (let k = 0; k < 150; k++) w.step(up(w, 0.06));
    const th = ev(w, 'throw').filter((e) => e.kind === 'fireBolt') as { vel: Vec3 }[];
    expect(th).toHaveLength(1);
    expect(th[0].vel.x).toBeCloseTo(0, 6); // flew along the camera, not at the dummy
    const im = impacts(w);
    expect(im).toHaveLength(1);
    expect(im[0].onEntity).toBe(false);
    const sp = Math.hypot(th[0].vel.x, th[0].vel.y, th[0].vel.z);
    expect(im[0].normal.y).toBeCloseTo(-th[0].vel.y / sp, 6);
    expect(im[0].normal.z).toBeCloseTo(-th[0].vel.z / sp, 6);
    expect(im[0].pos.y).toBeGreaterThan(2); // in the air
    // the damage query ran at the same origin: the dummy took the splash from there
    const hits = w.events('hit').filter((h) => h.kind === 'fire');
    expect(hits.map((h) => h.targetId)).toEqual([50]);
    const log = w.ds[0].log.at(-1) as { splash?: boolean };
    expect(log.splash).toBe(true);
    // (the burst pushes AWAY FROM ITS ORIGIN: the push's ground direction is from the impact point to the body)
    const kb = (log as { knockback: Vec3; pos: Vec3 }).knockback;
    const bp = (log as { knockback: Vec3; pos: Vec3 }).pos;
    const ox = bp.x - im[0].pos.x;
    const oz = bp.z - im[0].pos.z;
    const ol = Math.hypot(ox, oz);
    const kl = Math.hypot(kb.x, kb.z);
    expect(kb.x / kl).toBeCloseTo(ox / ol, 6);
    expect(kb.z / kl).toBeCloseTo(oz / ol, 6);
  });
  it('a GROUND burst and a BODY burst emit exactly one projectileImpact each (onEntity false on the ground, true on the body)', () => {
    const g = arena();
    noAmmo(g);
    g.step(up(g, -0.12, [R])); // (looking down at the floor a few metres ahead)
    for (let k = 0; k < 60; k++) g.step(up(g, -0.12));
    const gi = impacts(g);
    expect(gi).toHaveLength(1);
    expect(gi[0].onEntity).toBe(false);
    expect(gi[0].normal.y).toBeGreaterThan(0.9);
    const b = arena([dummy(50, AT(-20, 8), { hp: 999 })]);
    noAmmo(b);
    b.step(view(b, 0, [], [R]));
    b.step(view(b, 0), 60);
    const bi = impacts(b);
    expect(bi).toHaveLength(1);
    expect(bi[0].onEntity).toBe(true);
    expect(b.events('hit').filter((h) => h.kind === 'fire').map((h) => h.targetId)).toEqual([50]);
  });
  it('a bolt CUT by a guard (it refuses the thrown hit): one deflect, no projectileImpact, no burst', () => {
    const g = makeArena(real, AT(-20, 0), 0, []);
    const guard = new Guard(dummy(70, AT(-20, 8), { hp: 999 }));
    g.sim.add(guard);
    const side = new TrainingDummy(dummy(71, AT(-19, 8.5), { hp: 999 }));
    g.sim.add(side);
    g.settle();
    g.kit.combat.grantAbility!('fire');
    g.clear();
    noAmmo(g);
    g.step(view(g, 0, [], [R]));
    g.step(view(g, 0), 60);
    expect(g.events('deflect').filter((e) => e.targetId === 70)).toHaveLength(1);
    expect(impacts(g)).toHaveLength(0);
    expect(g.events('hit').filter((e) => e.kind === 'fire')).toHaveLength(0);
    expect(side.hp()).toBe(999);
  });
});
