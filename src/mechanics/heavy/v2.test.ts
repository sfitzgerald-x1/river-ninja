// HEAVY v2 (the lead's approved plan): the volumes come to the steel in reach AND in time; the steps into the swing; the
// thrust from 3.1 m; the closing step; the pivot; a roll breaks his read.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, forwardFromYaw } from '../../core/math';
import { HEAVY } from '../shared/tuning';
import { HEAVY_V2, sweepBearingAt, sweepReachAt, THRUST_MAX, thrustDepthAt, type HeavyActor } from './heavy';
import { at, flatLevel, setup, solid, spawn } from './testkit';
import { deliverHit, makeHit } from '../shared/damage';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const DT = FIXED_DT;
const deg = (d: number) => (d * Math.PI) / 180;
/** A heavy at the origin facing +Z, alert, cooldown held; the stub player at bearing `b` (deg, + toward +X) and `r` m. */
function rig(b: number, r: number) {
  const P = at(Math.sin(deg(b)) * r, 0, Math.cos(deg(b)) * r);
  const w = setup([spawn(301, at(0, 0, 0), 0)], P, flatLevel());
  w.step();
  const h = w.heavies[0] as HeavyActor;
  h.notice(w.ctx(), { ...w.player.pos }, 'group');
  (h as unknown as Any).flourish = 0;
  (h as unknown as Any).cooldown = 99;
  (h as unknown as Any).pivotCd = 99;
  (h as unknown as Any).stepInCd = 99;
  return { w, h, P };
}
/** Start `id` now and run until its recovery; the active tick (0-based) each damaging hit on the player landed on. */
function swing(w: ReturnType<typeof rig>['w'], h: HeavyActor, id: 'sweep' | 'cleave' | 'thrust', fixYaw = false) {
  expect(h.debugStartAttack(id, w.ctx())).toBe(true);
  const ticks: number[] = [];
  let k = -1;
  for (let i = 0; i < 200 && h.debug().action !== 'recover'; i++) {
    const was = w.events('hit', (p) => p.targetId === w.player.id).length;
    // fixYaw: he keeps facing +Z through the tell (as if the player had stepped round after it began), so the player's
    // bearing to his LOCKED facing is the one set up
    if (fixYaw && h.debug().action === 'windup') (h as unknown as Any).yaw = 0;
    w.step();
    if (fixYaw && h.debug().action === 'windup') (h as unknown as Any).yaw = 0;
    if (h.debug().action === 'active') k++;
    if (w.events('hit', (p) => p.targetId === w.player.id).length > was) ticks.push(k);
  }
  return ticks;
}

describe('HEAVY v2: the sweep hits PROGRESSIVELY, one direction (−81° → +80°)', () => {
  it('the profile: bearing and reach follow the renderer (2.52 m at the centre, ≈ 2.1 m at the ends)', () => {
    expect(sweepBearingAt(0)).toBeCloseTo(-81.135, 3);
    expect(sweepBearingAt(1)).toBeCloseTo(80, 6);
    expect(sweepReachAt(0)).toBeGreaterThan(2.5);
    expect(sweepReachAt(-80)).toBeLessThan(2.1);
    expect(sweepReachAt(80)).toBeLessThan(2.2);
  });
  it('a player on the −X side (−60°) is hit on an earlier tick than one on the +X side (+60°); the centre in between', () => {
    const tickAt = (b: number) => {
      const { w, h } = rig(b, 2.0);
      return swing(w, h, 'sweep', true)[0];
    };
    const l = tickAt(-60);
    const c = tickAt(0);
    const r = tickAt(60);
    console.log(`[heavy v2] sweep hit ticks: −60° → ${l}, 0° → ${c}, +60° → ${r}`);
    expect(l).toBeLessThan(c);
    expect(c).toBeLessThan(r);
  });
  it('NO STEEL THAT HAS NOT ARRIVED: across −80° … +80° every hit lands on a tick whose crossed sector reaches the player\'s body', () => {
    for (let b = -80; b <= 80; b += 10) {
      const { w, h, P } = rig(b, 1.9);
      const t = swing(w, h, 'sweep', true);
      // (beyond ±70° his 0.65 m step carries the body out past the blade's end: a miss there is the steel's truth)
      if (Math.abs(b) <= 60) expect(t.length, `bearing ${b}°`).toBe(1);
      if (!t.length) continue;
      const k = t[0];
      // the sector tested on tick k: from tick k−1's bearing (or −85°) to tick k's, ± the blade's width; the body subtends
      // ± atan(radius / distance) about its bearing (measured from where HE stands then)
      const pNow = k * DT + DT >= HEAVY.sweep.active - 1e-9 ? 1 : (k * DT) / HEAVY.sweep.active;
      const pPrev = ((k - 1) * DT) / HEAVY.sweep.active;
      const hi = sweepBearingAt(pNow) + HEAVY_V2.sweep.widthDeg;
      const lo = (k === 0 ? HEAVY_V2.sweep.startDeg : sweepBearingAt(pPrev)) - HEAVY_V2.sweep.widthDeg;
      const rel = (Math.atan2(P.x - h.pos.x, P.z - h.pos.z) * 180) / Math.PI;
      const half = (Math.atan2(0.5, distXZ(h.pos, P)) * 180) / Math.PI;
      expect(rel + half, `bearing ${b}°, tick ${k}`).toBeGreaterThanOrEqual(lo - 1e-6);
      expect(rel - half, `bearing ${b}°, tick ${k}`).toBeLessThanOrEqual(hi + 1e-6);
    }
  });
  it('beyond the steel (+ the 0.65 m step): no hit at 0° from 3.6 m, nor at +80° from 3.1 m', () => {
    for (const [b, r] of [[0, 3.6], [80, 3.1]] as const) {
      const { w, h } = rig(b, r);
      expect(swing(w, h, 'sweep', true), `${b}° at ${r} m`).toHaveLength(0);
    }
  });
});

describe('HEAVY v2: the steps into the swing', () => {
  for (const [id, step] of [['sweep', HEAVY_V2.sweep.step], ['cleave', HEAVY_V2.cleave.step]] as const)
    it(`${id}: ${step} m along his facing over the tell's last ${HEAVY_V2.stepWindow} s, planted by the first active tick; none before`, () => {
      const { w, h } = rig(0, 6); // the player out of reach: a whiff
      const a = id === 'sweep' ? HEAVY.sweep : HEAVY.cleave;
      expect(h.debugStartAttack(id, w.ctx())).toBe(true);
      const z0 = h.pos.z;
      for (let t = 0; t < a.telegraph - HEAVY_V2.stepWindow - 2 * DT; t += DT) w.step();
      expect(h.pos.z - z0).toBeLessThan(0.02);
      while (h.debug().action === 'windup') w.step();
      expect(h.pos.z - z0).toBeCloseTo(step, 1);
      const z1 = h.pos.z;
      while (h.debug().action === 'active') w.step();
      expect(Math.abs(h.pos.z - z1)).toBeLessThan(0.02);
    });
  it('the step stops at his target\'s body + 0.1 m: it never shoves (the player 1.2 m ahead)', () => {
    const { w, h } = rig(0, 1.2);
    const z0 = h.pos.z;
    expect(h.debugStartAttack('sweep', w.ctx())).toBe(true);
    let closest = Infinity;
    while (h.debug().action === 'windup') {
      w.step();
      closest = Math.min(closest, distXZ(h.pos, w.player.pos));
    }
    expect(closest).toBeGreaterThanOrEqual(0.5 + 0.35 + 0.1 - 0.02); // his body + the player's + 0.1 m
    expect(h.pos.z - z0).toBeLessThan(HEAVY_V2.sweep.step);
  });
});

describe('HEAVY v2: the thrust\'s steel grows with the extension; the lunge is cut to 4.1 m', () => {
  it(`the capsule's far end ${HEAVY_V2.thrust.depths[0]} → ${HEAVY_V2.thrust.depths[11]} m; a standing player is hit from at most ${THRUST_MAX.toFixed(2)} m (as before: 5 + 1.75)`, () => {
    expect(thrustDepthAt(0)).toBeCloseTo(2.254, 6);
    expect(thrustDepthAt(1)).toBeCloseTo(2.649, 6);
    expect(THRUST_MAX).toBeCloseTo(HEAVY.thrust.lunge + HEAVY.thrust.reach + HEAVY.thrust.halfWidth, 1);
    for (const [r, hit] of [[6.2, true], [7.3, false]] as const) {
      const { w, h } = rig(0, r);
      const t = swing(w, h, 'thrust');
      expect(t.length > 0, `standing at ${r} m`).toBe(hit);
    }
  });
  it(`he chooses it from ${HEAVY_V2.thrust.minRange} m (no dead band past the cuts)`, () => {
    const { w, h } = rig(0, 3.3);
    (h as unknown as Any).cooldown = 0;
    let tell = '';
    w.sim.events.on('enemyTelegraph', (e) => (tell ||= e.kind));
    for (let i = 0; i < 30 && !tell; i++) w.step();
    expect(tell).toBe('thrust');
  });
});

describe('HEAVY v2: the closing step — when nothing fits, he closes and cuts (no free waiting)', () => {
  it(`a player standing 4.5 m in his front after two thrusts: footwork 'stepIn' (≤ ${HEAVY_V2.stepIn.dist} m), then a cut with its full tell`, () => {
    const { w, h } = rig(0, 4.5);
    (h as unknown as Any).history = ['thrust', 'thrust'];
    (h as unknown as Any).cooldown = 0;
    (h as unknown as Any).stepInCd = 0;
    const z0 = h.pos.z;
    let stepped = false;
    let cut = '';
    w.sim.events.on('enemyTelegraph', (e) => {
      if (!cut && e.enemyId === h.id) cut = e.kind;
    });
    for (let i = 0; i < 240 && !cut; i++) {
      w.step();
      if ((h.view() as { footwork?: string }).footwork === 'stepIn') stepped = true;
    }
    expect(stepped).toBe(true);
    expect(h.pos.z - z0).toBeGreaterThan(0.5);
    expect(['sweep', 'slam']).toContain(cut);
  });
});

describe('HEAVY v2: the cleave is the blade\'s narrow line, falling', () => {
  it(`half-width ${HEAVY_V2.cleave.halfWidth} m: a body whose edge is 0.6 m off his line is spared (it was hit at 0.7)`, () => {
    const { w, h } = rig(0, 2.0);
    // the stub's half-width is its radius: put its EDGE 0.6 m off the line → centre 0.6 + radius
    const pr = (w.player.bounds().max.x - w.player.bounds().min.x) / 2;
    w.player.pos.x = HEAVY_V2.cleave.halfWidth + 0.05 + pr;
    expect(swing(w, h, 'cleave', true)).toHaveLength(0);
  });
  it('a body that is ABOVE the falling blade on the swing\'s last tick is not hit; on the ground it is', () => {
    for (const lift of [0, 1.0]) {
      const { w, h } = rig(0, 2.2);
      (h as unknown as Any).cooldown = 99;
      // keep him out of reach until the last active tick, then put him in the line (on the ground or lifted)
      w.player.pos.z = 7.4; // out of his line's reach (a jump under 6 m: not read as a respawn)
      expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
      while (h.debug().action === 'windup') w.step();
      let hit = false;
      while (h.debug().action === 'active') {
        const last = h.debug().actionT >= HEAVY.cleave.active - 2.5 * DT;
        if (last) {
          const f = forwardFromYaw(h.yaw);
          w.player.pos.x = h.pos.x + f.x * 2.0;
          w.player.pos.z = h.pos.z + f.z * 2.0;
          w.player.pos.y = lift;
        }
        const was = w.events('hit', (p) => p.targetId === w.player.id).length;
        w.step();
        if (w.events('hit', (p) => p.targetId === w.player.id).length > was) hit = true;
      }
      expect(hit, `lift ${lift}`).toBe(lift === 0);
    }
  });
});

describe('HEAVY v2: the pivot and the closing step act only on what he PERCEIVES', () => {
  const hide = (w: ReturnType<typeof rig>['w'], phased: boolean) => {
    (w.player as unknown as Any).stealth = () => ({ sneaking: true, hidden: true, phased, noiseRadius: 0 });
  };
  it('(a) a player who goes STILL-PHASED behind an alert heavy is not pivoted to: no footwork, he turns at his neutral rate toward the last-known point', () => {
    const { w, h } = rig(180, 3.0); // behind him, 3 m
    (h as unknown as Any).pivotCd = 0;
    hide(w, true);
    w.player.pos.x = 1.5; // he moved after vanishing: the live position is no longer the last-known one
    let pivots = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      if ((h.view() as { footwork?: string }).footwork === 'pivot') pivots++;
    }
    expect(pivots).toBe(0);
  });
  it('(b) an UNAWARE heavy never pivots or steps in; an assassination from behind works', () => {
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0, -1.2), flatLevel());
    const h = w.heavies[0] as HeavyActor;
    hide(w, false);
    let fw = 0;
    for (let i = 0; i < 120; i++) {
      w.step();
      if ((h.view() as { footwork?: string }).footwork) fw++;
    }
    expect(h.view().awareness).toBe('unaware');
    expect(fw).toBe(0);
    // the assassination the combat kit delivers from behind an unaware heavy (isAmbushHit: an ambush kill)
    const r = h.receiveHit({ attackerId: w.player.id, kind: 'assassinate', damage: 999, knockback: 0, from: { ...w.player.pos } } as never, w.ctx());
    expect(r.killed).toBe(true);
  });
  it('(c) a player HIDDEN in a thicket behind an alert heavy who moves off silently is not re-faced: no pivot, he turns to the last-known point, not to the player', () => {
    const { w, h } = rig(180, 3.5);
    (h as unknown as Any).pivotCd = 0;
    hide(w, false);
    const lastKnown = { ...w.player.pos };
    // he slips 3.6 m to the side, still hidden and beyond the 2.5 m reveal range
    w.player.pos.x = 3.6;
    let pivots = 0;
    for (let i = 0; i < 90; i++) {
      w.step();
      if ((h.view() as { footwork?: string }).footwork === 'pivot') pivots++;
    }
    expect(pivots).toBe(0);
    const bearingTo = (q: { x: number; z: number }) => Math.abs(Math.atan2(Math.sin(Math.atan2(q.x - h.pos.x, q.z - h.pos.z) - h.yaw), Math.cos(Math.atan2(q.x - h.pos.x, q.z - h.pos.z) - h.yaw))) * (180 / Math.PI);
    expect(bearingTo(lastKnown)).toBeLessThan(15);
    expect(bearingTo(w.player.pos)).toBeGreaterThan(30);
  });
});

describe('HEAVY v2: the ESCORT\'s attack set — beside an engaged boss: sweep and thrust, never the cleave', () => {
  it('the rule: escortAttacks excludes the cleave; a lone heavy (no boss) keeps all three', () => {
    expect(HEAVY_V2.escortAttacks).not.toContain('cleave');
    expect(HEAVY_V2.escortAttacks).toContain('sweep');
    expect(HEAVY_V2.escortAttacks).toContain('thrust');
    const { h } = rig(0, 2);
    expect(h.attackSet()).toBeNull();
    (h as unknown as Any).escortBoss = { id: 999 };
    expect(h.attackSet()).toBe(HEAVY_V2.escortAttacks);
  });
  it('an escort squared up at 2 m in front, 60 choices: never a cleave against a normal player; the cleave available against one he SEES in Berserk', () => {
    const picksAgainst = (berserk: boolean) => {
      const { w, h } = rig(0, 2.0);
      const v0 = w.player.view.bind(w.player);
      (w.player as unknown as Any).view = () => ({ ...v0(), berserk });
      (h as unknown as Any).escortBoss = { id: 999 }; // (set after any step: his update re-reads his boss)
      (h as unknown as Any).seen = true;
      const picks = new Set<string>();
      for (let i = 0; i < 60; i++) {
        (h as unknown as Any).history = [];
        const c = (h as unknown as Any).choose(w.ctx(), w.player, 2.0, 0);
        if (c) picks.add(c);
      }
      return { picks, set: h.attackSet(w.player) };
    };
    const normal = picksAgainst(false);
    expect(normal.picks.has('cleave')).toBe(false);
    expect(normal.picks.has('sweep')).toBe(true);
    expect(normal.set).toBe(HEAVY_V2.escortAttacks);
    const rage = picksAgainst(true);
    expect(rage.set).toBe(HEAVY_V2.escortVsBerserk);
    expect(rage.picks.has('cleave')).toBe(true);
  });
  it('an escort that does NOT see the Berserk player this tick keeps the escort set (no cleave)', () => {
    const { w, h } = rig(0, 2.0);
    (h as unknown as Any).escortBoss = { id: 999 };
    const v0 = w.player.view.bind(w.player);
    (w.player as unknown as Any).view = () => ({ ...v0(), berserk: true });
    (h as unknown as Any).seen = false;
    expect(h.attackSet(w.player)).toBe(HEAVY_V2.escortAttacks);
  });
});

describe('HEAVY v2: from his FRONT a Berserk hit never builds poise; from his flank or back it always does (read live on the tick it connects)', () => {
  const heavyHit = (w: ReturnType<typeof rig>['w'], h: HeavyActor) =>
    deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 16, knockback: 1, heavy: true, poiseDamage: 16 }));
  const setBerserk = (w: ReturnType<typeof rig>['w'], on: boolean) => {
    const proto = Object.getPrototypeOf(w.player) as { view(): object };
    (w.player as unknown as Any).view = () => ({ ...proto.view.call(w.player), berserk: on });
  };
  it('front, neutral, Berserk: the combo\'s heavy third hit lands its damage and builds 0 poise; the tick Berserk ends, it builds poise again', () => {
    const { w, h } = rig(0, 1.6);
    const poise = () => (h as unknown as Any).poise as number;
    setBerserk(w, true);
    const p0 = poise();
    const hp0 = h.hp();
    heavyHit(w, h);
    expect(h.hp()).toBeLessThan(hp0);
    expect(poise()).toBe(p0);
    w.step();
    setBerserk(w, false); // ended on this tick
    heavyHit(w, h);
    expect(poise()).toBeLessThan(p0);
  });
  it('from his FLANK or BACK, Berserk hits build poise exactly as without it', () => {
    for (const b of [90, 180]) {
      const run = (on: boolean) => {
        const { w, h } = rig(b, 1.6);
        setBerserk(w, on);
        const p0 = (h as unknown as Any).poise as number;
        heavyHit(w, h);
        return p0 - ((h as unknown as Any).poise as number);
      };
      expect(run(true), `bearing ${b}°`).toBe(run(false));
      expect(run(true), `bearing ${b}°`).toBeGreaterThan(0);
    }
  });
  it('in his RECOVERY, from the FRONT: a Berserk hit builds 0 poise and lands the same light-armour damage; without Berserk it builds poise', () => {
    const run = (on: boolean) => {
      const { w, h } = rig(0, 6);
      expect(h.debugStartAttack('sweep', w.ctx())).toBe(true);
      while (h.debug().action !== 'recover') w.step();
      w.player.pos.x = h.pos.x;
      w.player.pos.z = h.pos.z + 1.6;
      setBerserk(w, on);
      const p0 = (h as unknown as Any).poise as number;
      const hp0 = h.hp();
      const r = heavyHit(w, h) as { armoured?: string };
      return { poise: p0 - ((h as unknown as Any).poise as number), dmg: hp0 - h.hp(), armoured: r.armoured };
    };
    const on = run(true);
    const off = run(false);
    expect(on.poise).toBe(0);
    expect(off.poise).toBeGreaterThan(0);
    expect(on.dmg).toBeCloseTo(off.dmg, 9);
    expect(on.armoured).toBe('light');
  });
  it('in his STAGGER, from the front: Berserk changes nothing (he is open)', () => {
    const run = (on: boolean) => {
      const { w, h } = rig(0, 1.6);
      (h as unknown as Any).action = 'stagger';
      (h as unknown as Any).actionT = 0;
      setBerserk(w, on);
      const hp0 = h.hp();
      heavyHit(w, h);
      return hp0 - h.hp();
    };
    expect(run(true)).toBeCloseTo(run(false), 9);
  });
});

describe('HEAVY v2 fix pass: standing IN fire, a step may only lead out — never deeper (the reviewer\'s case: patch at z 1, r 1.1)', () => {
  it('the closing step, the sweep step and the cleave step from inside the patch: never end deeper in it than he started', async () => {
    const { fireField } = await import('../shared/fire');
    for (const move of ['stepIn', 'sweep', 'cleave'] as const) {
      const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0, 4.5), flatLevel());
      w.step();
      const h = w.heavies[0] as unknown as Any;
      h.notice(w.ctx(), { ...w.player.pos }, 'group');
      h.flourish = 0;
      h.cooldown = 0;
      h.history = ['thrust', 'thrust'];
      h.grounded = true;
      const ff = fireField(w.sim.physics);
      ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, 1), radius: 1.1, duration: 10, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
      const depth = (q: { x: number; z: number }) => Math.max(0, 1.1 - Math.hypot(q.x, q.z - 1));
      const d0 = depth(h.pos);
      expect(ff.burns(w.ctx(), h.pos, 'player')).toBe(true);
      if (move !== 'stepIn') h.debugStartAttack(move, w.ctx());
      // the step itself (the closing step's footwork / the swing's tell): his ordinary walk is not a step of this rule
      let deepest = d0;
      let start = d0;
      for (let i = 0; i < 75; i++) {
        const stepping = move === 'stepIn' ? !!h.fw : h.action === 'windup';
        if (!stepping) start = depth(h.pos);
        w.step();
        const nowStepping = move === 'stepIn' ? h.fw?.kind === 'stepIn' : h.action === 'windup';
        if (nowStepping && ff.burns(w.ctx(), h.pos, 'player')) deepest = Math.max(deepest, depth(h.pos) - start + d0);
        if (move !== 'stepIn' && h.action !== 'windup') break;
      }
      expect(deepest, move).toBeLessThanOrEqual(d0 + 1e-6);
    }
  });
});

describe('HEAVY v2 fix pass: the fire veto on every move of his own will (a lone heavy walking home)', () => {
  it('a patch ignites on his walk home: he never crosses it (he waits at its edge or goes round)', async () => {
    const { fireField } = await import('../shared/fire');
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(30, 0, -30), flatLevel());
    w.step();
    const h = w.heavies[0] as unknown as Any;
    // displaced from his post, unaware: he walks home along z
    Object.assign(h.pos, { x: 0, y: 0.001, z: 7 });
    const ff = fireField(w.sim.physics);
    let lit = false;
    let burned = 0;
    let home = -1;
    for (let i = 1; i <= 600; i++) {
      if (!lit && h.pos.z < 5.5) {
        ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, 3.6), radius: 0.9, duration: 30, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
        lit = true;
      }
      w.step();
      if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
      if (home < 0 && Math.hypot(h.pos.x, h.pos.z) < 0.6) home = i / 60;
    }
    console.log(`[heavy v2] walk home through a patch lit on his path: lit ${lit}, ticks in fire ${burned}, home at ${home.toFixed(2)} s, ended at (${h.pos.x.toFixed(2)}, ${h.pos.z.toFixed(2)})`);
    expect(lit).toBe(true);
    expect(burned).toBe(0);
    // room to pass: after his fireDetourAfter wait at the edge he goes ROUND it by his wall-follow and gets home
    expect(home).toBeGreaterThan(0);
  });
  it(`a patch filling a doorway on his way home: no way round inside his leash — he waits at its edge (no tick in fire, no oscillation, no creep)`, async () => {
    const { fireField } = await import('../shared/fire');
    // a wall across z = 3.5 with a 1.6 m doorway at x −0.8 … 0.8; the post on the far side
    const wallA = solid(box3(-50, 0, 3.3, -0.8, 3, 3.7)); // (far longer than his 14 m leash: no way round)
    const wallB = solid(box3(0.8, 0, 3.3, 50, 3, 3.7));
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(55, 0, -55), flatLevel([wallA, wallB]));
    w.step();
    const h = w.heavies[0] as unknown as Any;
    Object.assign(h.pos, { x: 0, y: 0.001, z: 7 });
    const ff = fireField(w.sim.physics);
    ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, 3.5), radius: 1.3, duration: 60, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
    let burned = 0;
    const late: { x: number; z: number }[] = [];
    for (let i = 1; i <= 600; i++) {
      w.step();
      if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
      if (i > 420) late.push({ x: h.pos.x, z: h.pos.z });
    }
    const spread = Math.max(...late.map((q) => Math.hypot(q.x - late[0].x, q.z - late[0].z)));
    console.log(`[heavy v2] doorway on fire: ticks in fire ${burned}, at (${h.pos.x.toFixed(2)}, ${h.pos.z.toFixed(2)}), movement over the last 3 s ${spread.toFixed(3)} m`);
    expect(burned).toBe(0);
    expect(h.pos.z).toBeGreaterThan(3.7); // still on his side of the wall
    expect(spread).toBeLessThan(0.05); // waiting: no oscillation, no creep
  });
});

describe('HEAVY v2 fix pass 4: the detour obeys his 14 m bound and owns its vetoed tick; a finished wait leaves nothing behind', () => {
  it('starting on the 14 m edge with a patch on his way home, arriving at walk speed and at his engaged pace: peak ≤ 14.000 m, 0 ticks in fire', async () => {
    const { fireField } = await import('../shared/fire');
    for (const speed of [HEAVY.walkSpeed, HEAVY_V2.walkSpeed])
      for (const start of [13.85, 13.95, 14])
        for (const radius of [1.3, 2.2]) {
          const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0, 130), flatLevel());
          w.step();
          const h = w.heavies[0] as unknown as Any;
          Object.assign(h.pos, at(0, 0.001, start));
          Object.assign(h.vel, { x: 0, y: 0, z: -speed }); // (arriving at that pace)
          const ff = fireField(w.sim.physics);
          ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, start - radius - 0.06), radius, duration: 30, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
          let peak = start;
          let burned = 0;
          for (let i = 0; i < 900; i++) {
            w.step();
            peak = Math.max(peak, Math.hypot(h.pos.x, h.pos.z));
            if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
          }
          expect(peak, `speed ${speed} start ${start} radius ${radius}`).toBeLessThanOrEqual(Math.max(start, 14) + 1e-9);
          expect(burned, `speed ${speed} start ${start} radius ${radius}`).toBe(0);
        }
  });
  it('the reviewer\'s doorway: after the patch burns out he walks home in the time a fresh heavy at his waiting pose takes (± 0.5 s), never beyond 14 m', async () => {
    const { fireField } = await import('../shared/fire');
    const level = () => {
      const l = flatLevel();
      l.solids.push(solid(box3(-30, 0, 3.8, -0.8, 4, 4.2)), solid(box3(0.8, 0, 3.8, 30, 4, 4.2)));
      return l;
    };
    // with the fire: he waits, the patch burns out at 8 s, he walks home
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(55, 0, -55), level());
    w.step();
    const h = w.heavies[0] as unknown as Any;
    Object.assign(h.pos, at(0, 0.001, 8));
    const ff = fireField(w.sim.physics);
    ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, 4), radius: 1.3, duration: 8, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
    let outAt = -1;
    let waitPose: { x: number; z: number } | null = null;
    let homeAt = -1;
    let peak = 0;
    for (let i = 0; i < 1500 && homeAt < 0; i++) {
      w.step();
      ff.update(w.ctx());
      peak = Math.max(peak, Math.hypot(h.pos.x, h.pos.z));
      if (outAt < 0 && ff.views().length === 0) {
        outAt = i;
        waitPose = { x: h.pos.x, z: h.pos.z };
      }
      if (outAt >= 0 && Math.hypot(h.pos.x, h.pos.z) < 0.6) homeAt = i;
    }
    // a fresh heavy at that pose, no fire
    const w2 = setup([spawn(301, at(0, 0, 0), 0)], at(55, 0, -55), level());
    w2.step();
    const f = w2.heavies[0] as unknown as Any;
    Object.assign(f.pos, at(waitPose!.x, 0.001, waitPose!.z));
    let freshHome = -1;
    for (let i = 0; i < 1500 && freshHome < 0; i++) {
      w2.step();
      if (Math.hypot(f.pos.x, f.pos.z) < 0.6) freshHome = i;
    }
    console.log(`[heavy v2] doorway: patch out at ${(outAt / 60).toFixed(2)} s at (${waitPose!.x.toFixed(2)}, ${waitPose!.z.toFixed(2)}); home ${((homeAt - outAt) / 60).toFixed(2)} s later (a fresh heavy: ${(freshHome / 60).toFixed(2)} s); peak ${peak.toFixed(3)} m`);
    expect(homeAt).toBeGreaterThan(0);
    expect(Math.abs((homeAt - outAt) / 60 - freshHome / 60)).toBeLessThanOrEqual(0.5);
    expect(peak).toBeLessThanOrEqual(14);
  });
});

describe('HEAVY v2 fix pass 5: a standing state he enters by choice does not carry him into fire', () => {
  // each rooted state of his will, entered while he walks (3.2 m/s) or closes at his engaged pace (3.6 m/s) with a
  // patch's edge 0.3 m ahead: his velocity is zeroed on entry, and no tick of it is in fire
  const states = ['flourish', 'sweep', 'cleave', 'thrust', 'shove', 'recover', 'stagger'] as const;
  for (const speed of [HEAVY.walkSpeed, HEAVY_V2.walkSpeed])
    for (const st of states)
      it(`${st} entered at ${speed} m/s, 0.3 m short of a patch: velocity zeroed on entry, 0 ticks in fire`, async () => {
        const { fireField } = await import('../shared/fire');
        const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0, 9), flatLevel());
        w.step();
        const h = w.heavies[0] as unknown as Any;
        if (st !== 'flourish') {
          h.notice(w.ctx(), { ...w.player.pos }, 'group');
          h.flourish = 0;
        }
        h.cooldown = 99;
        const ff = fireField(w.sim.physics);
        ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, h.pos.z + 0.3 + 0.9), radius: 0.9, duration: 30, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
        Object.assign(h.vel, { x: 0, y: 0, z: speed });
        if (st === 'flourish') h.notice(w.ctx(), { ...w.player.pos }, 'group');
        else if (st === 'recover') {
          h.debugStartAttack('sweep', w.ctx());
          h.action = 'active';
          h.toRecover(h.attack);
        } else if (st === 'stagger') {
          h.poise = 1;
          deliverHit(w.ctx(), h as never, makeHit(w.player, h as never, { kind: 'swipe', damage: 1, knockback: 0, heavy: true, poiseDamage: 20, pos: at(0, 0, -1) } as never));
        } else expect(h.debugStartAttack(st, w.ctx())).toBe(true);
        expect(Math.hypot(h.vel.x, h.vel.z), `${st}: velocity on entry`).toBe(0);
        let burned = 0;
        for (let i = 0; i < 120; i++) {
          w.step();
          // (the thrust's committed LUNGE keeps its own rule — it stops at fire only for an escort — so for the thrust the
          // tell is what this pins: nothing of his walk carries him in while he winds up)
          if (st === 'thrust' && h.action !== 'windup') break;
          if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
        }
        expect(burned, st).toBe(0);
      });
});
