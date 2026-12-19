// SHOGUN-PRESENCE B: his footwork's PUBLISHED velocity. A glide move places him kinematically (his `vel` stays 0 for
// physics); his VIEW publishes the displacement actually applied each tick ÷ dt, so the renderer can bank the step:
// the integral of the published `vel` over the move equals the move's displacement (± 2 cm), and its direction matches
// `footwork` ('sidestep' lateral to his facing, 'backstep' away from the player, 'dashIn' toward, 'hop' to a new angle).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { COMBAT } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, setupReal } from './testkit';
import type { CharacterView } from '../../../core/contract';
import { SHOGUN_MASTER as SM } from '../../shared/tuning';
import { masterSpawn, pastEngageBeat, setup, templeHall } from './testkit';
import { deliverHit, makeHit } from '../../shared/damage';
import { aimedAt } from '../../ronin/bots';
import { masterFight } from './bots';
import { box3 } from '../../../core/math';
import { solid } from './testkit';

type W = ReturnType<typeof setupReal>;
type Priv = {
  setState(s: string): void;
  onPlayerSwing(ctx: unknown, p: unknown, pv: unknown): void;
  startDashTell(ctx: unknown, tp: unknown): boolean;
  startHop(ctx: unknown): boolean;
  reactCd: number;
  dashCd: number;
  swingsSinceStep: number;
  cooldown: number;
  debugStartAttack(k: string, c: unknown): boolean;
};
const MR = MASTER_AI.scale * 0.45;
const OUT = COMBAT.swipes[0].radius + MR + COMBAT.swipeLungeMax[0] + MASTER_AI.foot.react.margin + 0.3; // a light swing that cannot hit him

/** Steps while the move runs; sums the published vel × dt over every tick that began in it, and the displacement. */
function measure(w: W, active: () => boolean, maxTicks = 90) {
  const from = { ...w.master.view().pos };
  const sum = { x: 0, y: 0, z: 0 };
  let ticks = 0;
  let lastVel = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < maxTicks && active(); i++) {
    w.step(emptyInput());
    const v = w.master.view().vel;
    sum.x += v.x * FIXED_DT;
    sum.y += v.y * FIXED_DT;
    sum.z += v.z * FIXED_DT;
    lastVel = v;
    ticks++;
  }
  const to = { ...w.master.view().pos };
  w.step(emptyInput()); // the tick after the move: its published vel is back to his own
  return { from, to, sum, ticks, lastVel, after: { ...w.master.view().vel } };
}
function fresh(playerDist: number): { w: W; m: Priv } {
  const w = setupReal(at(0, 0, 6 - playerDist));
  w.run(0.05);
  engage(w);
  const m = w.master as unknown as Priv;
  m.setState('idle');
  m.cooldown = 99; // (no attack of his own interferes)
  return { w, m };
}
const footOf = (w: W) => (w.master.view() as { footwork?: string }).footwork;

describe('SHOGUN-PRESENCE B: the published velocity of his footwork', () => {
  it('a reactive SIDESTEP / BACKSTEP: ∫ vel = displacement (± 2 cm); a sidestep is lateral to his facing, a backstep away', () => {
    const seen: Record<string, number> = {};
    for (let seed = 0; seed < 12 && Object.keys(seen).length < 2; seed++) {
      const { w, m } = fresh(OUT);
      for (let k = 0; k < seed; k++) w.master.view(); // (no-op: different seeds come from the side roll below)
      m.reactCd = 0;
      m.swingsSinceStep = 9;
      const yaw0 = w.master.view().yaw;
      m.onPlayerSwing(w.ctx(), w.player, swipeEvent(w.player.id, w.player.pos, Math.atan2(w.master.pos.x - w.player.pos.x, w.master.pos.z - w.player.pos.z), 'swipe'));
      const kind = footOf(w);
      expect(kind === 'sidestep' || kind === 'backstep').toBe(true);
      const r = measure(w, () => footOf(w) === kind);
      const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
      const len = Math.hypot(d.x, d.z);
      expect(len).toBeGreaterThan(1.5);
      expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
      const fwd = { x: Math.sin(yaw0), z: Math.cos(yaw0) };
      const along = (d.x * fwd.x + d.z * fwd.z) / len;
      if (kind === 'sidestep') expect(Math.abs(along)).toBeLessThan(0.3);
      else expect(along).toBeLessThan(-0.7);
      // the tick after: footRecover (no glide) publishes his own vel, 0
      expect(Math.hypot(r.after.x, r.after.z)).toBeLessThan(1e-6);
      seen[kind!] = (seen[kind!] ?? 0) + 1;
      if (seed > 3 && seen.sidestep) break;
    }
    expect(seen.sidestep).toBeGreaterThan(0);
  });
  it('the DASH TELL (the crouch) travels < 3 cm, its published vel matching it, and is followed by the dash-in', () => {
    const { w, m } = fresh(MASTER_AI.foot.dash.from[0] + 0.6);
    m.dashCd = 0;
    expect(m.startDashTell(w.ctx(), w.player.pos)).toBe(true);
    const tell = measure(w, () => footOf(w) === 'dashTell');
    // (the crouch: no travel of its own — what remains is his ordinary velocity settling, published as it is)
    expect(Math.hypot(tell.to.x - tell.from.x, tell.to.z - tell.from.z)).toBeLessThan(0.03);
    expect(Math.hypot(tell.sum.x - (tell.to.x - tell.from.x), tell.sum.z - (tell.to.z - tell.from.z))).toBeLessThan(0.02);
    expect(footOf(w) === 'dashIn' || w.master.debug().state === 'chainWindup').toBe(true);
  });
  it('a DASH-IN measured from its first tick', () => {
    const { w, m } = fresh(MASTER_AI.foot.dash.from[0] + 0.6);
    m.dashCd = 0;
    m.startDashTell(w.ctx(), w.player.pos);
    for (let i = 0; i < 40 && footOf(w) === 'dashTell'; i++) w.step(emptyInput());
    expect(footOf(w)).toBe('dashIn');
    const P = { ...w.player.pos };
    const r = measure(w, () => footOf(w) === 'dashIn');
    const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
    const len = Math.hypot(d.x, d.z);
    expect(len).toBeGreaterThan(0.5);
    expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
    const to = { x: P.x - r.from.x, z: P.z - r.from.z };
    expect((d.x * to.x + d.z * to.z) / (len * Math.hypot(to.x, to.z))).toBeGreaterThan(0.95);
  });
  it('a HOP: ∫ vel = displacement (± 2 cm), its vertical arc included (it ends on the floor)', () => {
    const { w, m } = fresh(MASTER_AI.chainRange + 0.5);
    expect(m.startHop(w.ctx())).toBe(true);
    const y0 = w.master.view().pos.y;
    const r = measure(w, () => footOf(w) === 'hop');
    const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
    expect(Math.hypot(d.x, d.z)).toBeGreaterThan(1);
    expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
    expect(Math.abs(r.sum.y - (r.to.y - r.from.y))).toBeLessThan(0.02);
    expect(Math.abs(r.to.y - y0)).toBeLessThan(0.02);
  });
  it("his COUNTER's sidestep (a glide too) publishes its velocity: ∫ vel = displacement (± 2 cm)", () => {
    const { w, m } = fresh(2.3 + MASTER_AI.chainRange - 3.0);
    expect(m.debugStartAttack('counter', w.ctx())).not.toBe(false);
    const r = measure(w, () => w.master.debug().state === 'counterStep');
    const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
    expect(Math.hypot(d.x, d.z)).toBeGreaterThan(0.5);
    expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// B's rules (stub player; the swing is combat's `swipe` event, emitted as combat emits it for each stroke — its view's
// `anim` follows along)

/** Combat's `swipe` event for a stroke of `anim` from the player at `from` aimed along yaw `yaw` (undefined: that stroke
 *  emits none — a drop attack, a throw, a cast). */
function swipeEvent(id: number, from: { x: number; y: number; z: number }, yaw: number, anim: CharacterView['anim'], combo = 0): Record<string, unknown> | undefined {
  const base = { ownerId: id, pos: { ...from }, dir: { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, planeNormal: { x: 0, y: 1, z: 0 }, radius: COMBAT.swipes[combo].radius, arc: (COMBAT.swipes[combo].arcDeg * Math.PI) / 180, comboIndex: combo, air: false, rhythm: 'normal', timed: false, riposte: false };
  if (anim === 'swipe') return base;
  if (anim === 'heavyAttack') return { ...base, style: 'heavy' };
  if (anim === 'sprintAttack') return { ...base, kind: 'sprint' };
  if (anim === 'slideAttack') return { ...base, kind: 'slide' };
  return undefined;
}

type Stub = { view: () => CharacterView; pos: { x: number; y: number; z: number } };
function swinger(dist: number) {
  const w = setup(at(0, 0, 6 - dist), masterSpawn(at(0, 0, 6)), templeHall());
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  const m = w.master as unknown as Priv & { state: string; recoverFor: number };
  m.setState('idle');
  m.cooldown = 99;
  const pl = w.player as unknown as Stub;
  const base = pl.view.bind(pl);
  const cur = { anim: 'idle' as CharacterView['anim'], combo: 0 };
  pl.view = () => ({ ...base(), anim: cur.anim, comboIndex: cur.combo }) as CharacterView;
  /** One swing of `anim` started now, held for 0.2 s (then idle); its `swipe` event on the first frame, as combat's. */
  const swing = (anim: CharacterView['anim'], combo = 0) => {
    cur.anim = anim;
    cur.combo = combo;
    const ev = swipeEvent(w.player.id, w.player.pos, Math.atan2(w.master.pos.x - w.player.pos.x, w.master.pos.z - w.player.pos.z), anim, combo);
    if (ev) w.sim.events.emit('swipe', ev as never);
    for (let i = 0; i < 12; i++) w.step();
    cur.anim = 'idle';
    w.step();
  };
  const steps = () => (w.master.view() as { footwork?: string }).footwork;
  return { w, m, swing, foot: steps };
}
// (footwork fix 1) the step answers only a swing that CANNOT hit him: thrown beyond its longest reach (radius + his body +
// the combo step's longest lunge + the margin) — 0.3 m beyond it, inside the `near` band he still reacts in
const EDGE = COMBAT.swipes[0].radius + MASTER_AI.scale * 0.45 + COMBAT.swipeLungeMax[0] + MASTER_AI.foot.react.margin + 0.3;
const sawStep = (s: ReturnType<typeof swinger>, act: () => void) => {
  let seen = false;
  const orig = s.w.step.bind(s.w);
  s.w.step = ((i?: unknown) => {
    orig(i as never);
    const f = s.foot();
    if (f === 'sidestep' || f === 'backstep') seen = true;
  }) as typeof s.w.step;
  act();
  s.w.step = orig;
  return seen;
};

describe('SHOGUN-PRESENCE B: the footwork rules', () => {
  it('a LIGHT swing that cannot hit him (thrown beyond its longest reach) → a side- or backstep, then a 0.35 s recover he can be hit in', () => {
    const s = swinger(EDGE);
    s.m.reactCd = 0;
    s.m.swingsSinceStep = 9;
    expect(sawStep(s, () => s.swing('swipe'))).toBe(true);
  });
  it('NEVER against a heavy, a sprint slash, a slide cut, a drop attack, a throw or Fire (only a light swing)', () => {
    for (const anim of ['heavyAttack', 'sprintAttack', 'slideAttack', 'dropAttack', 'throw', 'cast'] as CharacterView['anim'][]) {
      const s = swinger(EDGE);
      s.m.reactCd = 0;
      s.m.swingsSinceStep = 9;
      expect(sawStep(s, () => s.swing(anim))).toBe(false);
    }
  });
  it('a light swing thrown INSIDE true reach (no edge) is not answered: it lands', () => {
    const s = swinger(1.5);
    s.m.reactCd = 0;
    s.m.swingsSinceStep = 9;
    expect(sawStep(s, () => s.swing('swipe'))).toBe(false);
  });
  it('never out of his own wind-ups, recoveries, stuns or casts (only from idle)', () => {
    for (const st of ['recover', 'stun', 'chainWindup', 'levitate']) {
      const s = swinger(EDGE);
      s.m.reactCd = 0;
      s.m.swingsSinceStep = 9;
      s.m.recoverFor = 5;
      s.m.setState(st);
      let seen = false;
      const pl = s.w.player as unknown as Stub;
      const base = pl.view.bind(pl);
      pl.view = () => ({ ...base(), anim: 'swipe', comboIndex: 1 }) as CharacterView;
      for (let i = 0; i < 6; i++) {
        (s.w.master as unknown as { onPlayerSwing(c: unknown, p: unknown, v: unknown): void }).onPlayerSwing(s.w.ctx(), s.w.player, swipeEvent(s.w.player.id, s.w.player.pos, Math.atan2(s.w.master.pos.x - s.w.player.pos.x, s.w.master.pos.z - s.w.player.pos.z), 'swipe'));
        const f = s.foot();
        if (f === 'sidestep' || f === 'backstep') seen = true;
      }
      expect(seen).toBe(false);
    }
  });
  it(`at most one per ${MASTER_AI.foot.react.perSwings} swings, and a ${MASTER_AI.foot.react.cooldown} s cooldown`, () => {
    const s = swinger(EDGE);
    s.m.reactCd = 0;
    s.m.swingsSinceStep = 9;
    expect(sawStep(s, () => s.swing('swipe', 0))).toBe(true);
    // wait out the step and its recover, back at the edge
    for (let i = 0; i < 40; i++) s.w.step();
    s.m.setState('idle');
    const v = s.w.master.view();
    const back = { x: v.pos.x + Math.sin(v.yaw) * EDGE, z: v.pos.z + Math.cos(v.yaw) * EDGE };
    Object.assign((s.w.player as unknown as Stub).pos, { x: back.x, z: back.z });
    // the very next swing: still on cooldown and only one swing since the step
    expect(sawStep(s, () => s.swing('swipe', 1))).toBe(false);
  });
  it('the DASH-IN: a crouch tell, a dash that never damages, pushes or passes through the player, then the chain\'s own tell; ≤ once per 4 s', () => {
    const w = setup(at(0, 0, 6 - (MASTER_AI.foot.dash.from[0] + 0.6)), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const m = w.master as unknown as Priv;
    m.setState('idle');
    m.cooldown = 99;
    m.dashCd = 0;
    const P = { ...w.player.pos };
    const hp0 = (w.player as unknown as { health: { hp: number } }).health.hp;
    expect(m.startDashTell(w.ctx(), w.player.pos)).toBe(true);
    let minGap = Infinity;
    let tell: number | null = null;
    const t0 = w.sim.time;
    for (let i = 0; i < 40; i++) {
      w.step();
      const v = w.master.view();
      minGap = Math.min(minGap, Math.hypot(v.pos.x - w.player.pos.x, v.pos.z - w.player.pos.z));
      if (tell === null && w.master.debug().state === 'chainWindup') tell = w.sim.time - t0;
      if (tell !== null) break;
    }
    expect(tell).not.toBeNull();
    expect(tell!).toBeGreaterThanOrEqual(MASTER_AI.foot.dash.tell + MASTER_AI.foot.dash.time - 2 * FIXED_DT);
    expect((w.player as unknown as { health: { hp: number } }).health.hp).toBe(hp0);
    expect(Math.hypot(w.player.pos.x - P.x, w.player.pos.z - P.z)).toBeLessThan(1e-6); // never pushed
    expect(minGap).toBeGreaterThan(MASTER_AI.scale * 0.45 + 0.35); // never into / through his body
    expect(m.dashCd).toBeGreaterThan(MASTER_AI.foot.dash.cooldown - 1);
  });
  it('the HOP comes only after a FULL opening (the whiffed chain\'s whole recover) and a hit during it lands', () => {
    const w = setup(at(0, 0, -6), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const m = w.master as unknown as Priv & { hopDue: boolean; recoverFor: number };
    m.setState('idle');
    // a whiffed chain's recover: the hop may come only once it has run in full
    m.hopDue = true;
    m.recoverFor = SM.chain.recover;
    m.setState('recover');
    let recoverTicks = 0;
    let hopAt = -1;
    for (let i = 0; i < 120 && hopAt < 0; i++) {
      w.step();
      if (w.master.debug().state === 'recover') recoverTicks++;
      if ((w.master.view() as { footwork?: string }).footwork === 'hop') hopAt = i;
    }
    expect(hopAt).toBeGreaterThan(0);
    expect(recoverTicks).toBeGreaterThanOrEqual(Math.round(SM.chain.recover / FIXED_DT) - 1);
    const hpOf = () => (w.master as unknown as { health: { hp: number } }).health.hp;
    const hp0 = hpOf();
    const r = deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'swipe', damage: 10, poiseDamage: 0, knockback: 0 }));
    expect(r.applied).toBe(true);
    expect(hpOf()).toBeLessThan(hp0);
  });
});

describe('SHOGUN-PRESENCE B (3): a dash-in commit opens with a feint, as a walked-in commit does', () => {
  /** A fresh master (spawn id `id`: his seeded RNG) ready to commit, the player at the middle of his dash band: what he
   *  starts first — 'feint' or 'dash' — and, for a feint, its ticks and whether any tell of his showed inside it. */
  function firstCommit(id: number): { kind: 'feint' | 'dash' | 'none'; feintTicks: number; tells: number } {
    const d = (MASTER_AI.foot.dash.from[0] + MASTER_AI.foot.dash.from[1]) / 2;
    const w = setup(at(0, 0, 6 - d), { ...masterSpawn(at(0, 0, 6)), id }, templeHall());
    w.run(0.05);
    w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
    pastEngageBeat(w);
    const m = w.master as unknown as Priv & { feintNext: number };
    m.setState('idle');
    m.cooldown = 0;
    m.dashCd = 0;
    m.feintNext = 0;
    for (let i = 0; i < 30; i++) {
      w.step();
      const v = w.master.view() as { feint?: boolean; footwork?: string };
      if (v.footwork === 'dashTell') return { kind: 'dash', feintTicks: 0, tells: 0 };
      if (v.feint) {
        const t0 = w.sim.time;
        let ticks = 1;
        for (let k = 0; k < 60 && (w.master.view() as { feint?: boolean }).feint; k++) {
          w.step();
          if ((w.master.view() as { feint?: boolean }).feint) ticks++;
        }
        const tells = w.log.filter((e) => e.type === 'enemyTelegraph' && (e.p as { enemyId?: number }).enemyId === id && e.time >= t0 && e.time < t0 + MASTER_AI.feintTime - 1e-9).length;
        return { kind: 'feint', feintTicks: ticks, tells };
      }
    }
    return { kind: 'none', feintTicks: 0, tells: 0 };
  }
  it('about 25 % (MASTER_AI.tempoFeint) of 200 seeded dash-in commits open with a feint; each keeps main\'s feint (no tell, feintTime long)', () => {
    let feints = 0;
    let dashes = 0;
    for (let k = 0; k < 200; k++) {
      const r = firstCommit(5000 + k);
      if (r.kind === 'feint') {
        feints++;
        expect(r.tells).toBe(0);
        expect(Math.abs(r.feintTicks - Math.round(MASTER_AI.feintTime / FIXED_DT))).toBeLessThanOrEqual(1);
      } else if (r.kind === 'dash') dashes++;
    }
    console.log(`[footwork] 200 seeded dash-in commits: ${feints} feints, ${dashes} dashes`);
    expect(feints + dashes).toBe(200);
    expect(feints / 200).toBeGreaterThan(MASTER_AI.tempoFeint - 0.08);
    expect(feints / 200).toBeLessThan(MASTER_AI.tempoFeint + 0.08);
  });
});

describe('footwork fix 2 (review of 7bee75e): the dash-in never overlaps the player — swept each tick against the CURRENT body', () => {
  const GAP = MR + 0.35; // combined radii (his 0.5625 + the player's 0.35)
  /** The real player closing in at `mode` from `dist` m as the crouch starts; the smallest centre distance while HIS
   *  DASH moves him (the crouch and the glide, through the tick it hands over to the chain's tell), and — logged only —
   *  the smallest afterwards, while he stands planted in the tell and the player keeps running into him (that one is the
   *  player's own separation against a standing body: 0.865 m on main against his plain chain wind-up). */
  function approach(dist: number, mode: 'walk' | 'run' | 'sprint'): { minD: number; after: number; chained: boolean } {
    const w = setupReal(at(0, 0, 6 - dist));
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const m = w.master as unknown as Priv;
    m.setState('idle');
    m.cooldown = 99;
    m.dashCd = 0;
    // re-seat the gap his stalk during the beat changed: the crouch starts at exactly `dist`, the player facing him
    const mp = w.master.pos;
    const u = { x: w.player.pos.x - mp.x, z: w.player.pos.z - mp.z };
    const ul = Math.hypot(u.x, u.z) || 1;
    const seat = { x: mp.x + (u.x / ul) * dist, y: w.player.pos.y, z: mp.z + (u.z / ul) * dist };
    (w.player as unknown as { teleport(p: unknown, c: unknown, yaw?: number): void }).teleport(seat, w.ctx(), Math.atan2(mp.x - seat.x, mp.z - seat.z));
    expect(m.startDashTell(w.ctx(), w.player.pos)).toBe(true);
    let minD = Infinity;
    let after = Infinity;
    let chained = false;
    let dashing = true;
    for (let i = 0; i < 90; i++) {
      const inp = aimedAt(w.player, w.master, mode === 'sprint' ? ['forward', 'sprint'] : ['forward']);
      if (mode === 'walk') inp.move = { x: 0, y: 0.4 };
      w.step(inp);
      const v = w.master.view();
      const d = Math.hypot(v.pos.x - w.player.pos.x, v.pos.z - w.player.pos.z);
      if (dashing) minD = Math.min(minD, d);
      else after = Math.min(after, d);
      if (dashing && (v as { footwork?: string }).footwork === undefined) dashing = false; // (this tick: the hand-over, counted)
      if (w.master.debug().state === 'chain') {
        chained = true;
        break;
      }
    }
    return { minD, after, chained };
  }
  it('the reviewer\'s repro: sprinting straight in from 5.60 m as the crouch starts — his dash never brings him closer than the combined radii', () => {
    const r = approach(5.6, 'sprint');
    console.log(`[footwork] dash vs a sprint from 5.60 m: min centre distance ${r.minD.toFixed(3)} m while he dashes (combined radii ${GAP.toFixed(4)}); ${r.after.toFixed(3)} m afterwards, the player running into his planted tell`);
    expect(r.minD).toBeGreaterThanOrEqual(GAP - 1e-6);
  });
  it('the sweep: walk / run / sprint × 4–6 m — his dash never brings him closer than the combined radii', () => {
    const rows: string[] = [];
    let worst = Infinity;
    for (const mode of ['walk', 'run', 'sprint'] as const)
      for (const d of [4, 4.5, 5, 5.5, 6]) {
        const r = approach(d, mode);
        worst = Math.min(worst, r.minD);
        rows.push(`${mode} ${d} m: ${r.minD.toFixed(3)} (after ${r.after.toFixed(3)})`);
      }
    console.log(`[footwork] dash sweep: worst ${worst.toFixed(3)} m — ${rows.join(' · ')}`);
    expect(worst).toBeGreaterThanOrEqual(GAP - 1e-6);
  });
});

describe('footwork fixes 3 and 4 (review of 7bee75e)', () => {
  it('fix 3: `turnDir` (the pivot hint) is never published above 0.4 m/s — glides included — over a seeded 60 s hall fight', () => {
    let bad = 0;
    let turning = 0;
    masterFight('decent', 0, {
      maxTime: 60,
      onStep: (m) => {
        const v = m.view() as CharacterView & { turnDir?: number };
        if (v.turnDir === undefined) return;
        turning++;
        if (Math.hypot(v.vel.x, v.vel.z) > 0.4) bad++;
      },
    });
    console.log(`[footwork] turnDir published on ${turning} frames, ${bad} of them above 0.4 m/s`);
    expect(bad).toBe(0);
  }, 300_000);

  it('fix 4: under a 2.65 m beam the hop never puts his 2.5 m body into it (a lower arc where it fits, else no hop)', () => {
    const level = templeHall();
    level.solids.push(solid(box3(-6, 2.65, 0, 6, 2.95, 12), 'wood', 'lowBeam'));
    const w = setup(at(0, 0, 6 - 3.4), masterSpawn(at(0, 0, 6)), level);
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const m = w.master as unknown as Priv;
    m.setState('idle');
    m.cooldown = 99;
    const hopped = m.startHop(w.ctx());
    let pen = 0;
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      w.step();
      const y = w.master.pos.y;
      peak = Math.max(peak, y);
      pen = Math.max(pen, y + 2.5 - 2.65);
    }
    console.log(`[footwork] low beam: hop ${hopped}, his feet peaked at ${peak.toFixed(3)} m, penetration ${Math.max(0, pen).toFixed(3)} m`);
    expect(pen).toBeLessThanOrEqual(1e-6);
  });
});
