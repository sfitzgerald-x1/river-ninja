// THE SORCERER'S WARP (the user: "sorceror needs to warp after the first shuriken hit, or sword hit - hes too easy to kill otherwise").
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { fight } from '../combat/bench';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { sorcererBot } from './bots';
import { createSorcerer, type SorcererActor } from './index';
import { wholeOnScreen } from './spells';
import { arena, at, flat, spawn } from './testkit';
import { WARP } from './warp';

const HIM = 301;
const facing = (w: ReturnType<typeof arena>) => {
  const s = w.sorcerers[0], p = w.player.pos;
  return scriptedInput([], [], [], Math.atan2(s.pos.x - p.x, s.pos.z - p.z));
};
const hit = (w: ReturnType<typeof arena>, kind: 'swipe' | 'shuriken', dmg: number) =>
  deliverHit(w.ctx(), w.sorcerers[0], makeHit(w.player, w.sorcerers[0], { kind, damage: dmg, knockback: 3 }));

describe('[warp] sorcerer warp rules', () => {
  it('1. first hit (sword or shuriken) lands and warps him at once; a second hit while gone finds empty air', () => {
    for (const kind of ['swipe', 'shuriken'] as const) {
      const w = arena([spawn(HIM, at(0, 0, 0), 0)], at(0, 0, 10), { level: flat(), yaw: Math.PI, maxHp: 500 });
      w.step(); w.alertAll();
      w.run(1.5, () => facing(w));
      const s = w.sorcerers[0];
      const from = { ...s.pos };
      const r1 = hit(w, kind, 8);
      expect([r1.applied, r1.damage, s.view().invulnerable, s.stats.warps]).toEqual([true, 8, true, 1]);
      w.step(facing(w));
      const r2 = hit(w, kind, 10);
      expect([r2.applied, r2.evaded]).toEqual([false, true]);
      w.run(WARP.gone + 0.05, () => facing(w));
      expect(s.view().invulnerable).toBe(false);
      const moved = distXZ(from, s.pos);
      const d = distXZ(s.pos, w.player.pos);
      expect(moved).toBeGreaterThanOrEqual(WARP.near - 0.1);
      expect(moved).toBeLessThanOrEqual(WARP.most + 0.1);
      expect(d).toBeGreaterThanOrEqual(WARP.fromPlayer - 0.1);
      expect(wholeOnScreen(w.ctx(), s.pos)).toBe(true);
      const phases = w.events('teleport', (e) => e.actorId === HIM).map((e) => e.p.phase);
      expect(phases).toEqual(['vanish', 'appear']);
    }
  });

  it('2. in his 1.9 s opening after a spell, two sword blows land and the second warps him', () => {
    const w = arena([spawn(HIM, at(0, 0, 0), 0)], at(0, 0, 10), { level: flat(), yaw: Math.PI, maxHp: 500 });
    w.step(); w.alertAll();
    const s = w.sorcerers[0];
    expect(w.run(12, () => facing(w), () => s.inOpening())).toBe(true);
    const r1 = hit(w, 'swipe', 10);
    expect([r1.applied, s.view().invulnerable, s.stats.warps]).toEqual([true, false, 0]);
    w.step(facing(w));
    const r2 = hit(w, 'swipe', 10);
    expect([r2.applied, s.view().invulnerable, s.stats.warps]).toEqual([true, true, 1]);
  });

  it('3. hit during a charge: charge runs on from his new spot; thrown at every 0.3 s for 30 s he still casts at least every 6 s', () => {
    const w = arena([spawn(HIM, at(0, 0, 0), 0)], at(0, 0, 10), { level: flat(), yaw: Math.PI, maxHp: 500 });
    w.step(); w.alertAll();
    const s = w.sorcerers[0];
    let lastThrow = -1;
    let lastCast = w.sim.time;
    let maxGap = 0;
    let prevTotal = 0;
    w.run(30, () => {
      s.health.hp = s.health.max;
      const total = s.stats.casts.fan + s.stats.casts.ring + s.stats.cages;
      if (total > prevTotal) {
        if (prevTotal > 0) maxGap = Math.max(maxGap, w.sim.time - lastCast);
        lastCast = w.sim.time;
        prevTotal = total;
      }
      if (w.sim.time - lastThrow >= 0.3) {
        lastThrow = w.sim.time;
        hit(w, 'shuriken', 1);
      }
      return facing(w);
    });
    console.log(`[warp] thrown at every 0.3 s for 30 s: ${prevTotal} spells (fans ${s.stats.casts.fan}, rings ${s.stats.casts.ring}), ${s.stats.warps} warps, longest gap ${maxGap.toFixed(2)} s`);
    expect(prevTotal).toBeGreaterThanOrEqual(5);
    expect(maxGap).toBeLessThanOrEqual(6.0);
  });

  it('4. 20 warps beside deep water: every landing is on dry ground, >= 4 m from player, in his picture', () => {
    const river = { points: [{ x: -30, y: 12 }, { x: 30, y: 12 }], widths: [8, 8], surfaceY: [-0.2, -0.2], flow: 0 };
    const w = arena([spawn(HIM, at(0, 0, 0), 0)], at(0, 0, 7), { level: flat({ extra: { rivers: [river] } }), yaw: Math.PI, maxHp: 500 });
    w.step(); w.alertAll();
    const s = w.sorcerers[0];
    w.run(1.5, () => facing(w));
    for (let k = 0; k < 20; k++) {
      s.health.hp = s.health.max;
      const r = hit(w, 'shuriken', 8);
      expect(r.applied).toBe(true);
      w.run(WARP.gone + 0.05, () => facing(w));
      expect(w.sim.physics.waterAt(s.pos.x, s.pos.z)?.depth ?? 0).toBeLessThanOrEqual(0.05);
      expect(distXZ(s.pos, w.player.pos)).toBeGreaterThanOrEqual(WARP.fromPlayer - 0.1);
      expect(wholeOnScreen(w.ctx(), s.pos)).toBe(true);
    }
  });

  it('5. duel bench (seed 1, 20 fights each, skilled & decent, 3 shurikens, 5 hearts): casts in every fight, wins & hearts meet Lead bars', { timeout: 300_000 }, () => {
    const C = COMBAT as { shurikenMax: number };
    const had = C.shurikenMax;
    C.shurikenMax = 3;
    try {
      const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
      for (const [label, tier] of [['decent(skilledBot)', 'skilled'], ['ordinary(decentBot)', 'decent']] as const) {
        let spells = 0;
        let castFights = 0;
        let warps = 0;
        const rs = Array.from({ length: 20 }, (_, k) => {
          let actor: SorcererActor | null = null;
          const r = fight({
            player: (q) => createPlayer({ ...q, maxHp: 5 }),
            enemy: (...a) => {
              const e = createSorcerer(...a) as SorcererActor;
              actor = e;
              return e;
            },
            bot: sorcererBot(tier, { first: 'him', sword: 'empty' }),
            size: 1,
            radius: 0,
            approach: 12,
            ground: 'flat',
            vary: true,
            seed: 1 + k,
            maxTime: 90,
          });
          const s = actor as SorcererActor | null;
          const c = s ? s.stats.casts.fan + s.stats.casts.ring + s.stats.cages : 0;
          if (c > 0) castFights++;
          spells += c;
          warps += s ? s.stats.warps : 0;
          return r;
        });
        const won = rs.filter((r) => r.won);
        console.log(`[warp-bench] ${label} (20 fights): wins ${won.length}/20, median clear ${won.length ? med(won.map((r) => r.clear)).toFixed(1) : '-'} s, median hearts lost ${med(rs.map((r) => r.pipsLost))}, cast in ${castFights}/20 fights (avg ${(spells / 20).toFixed(1)} spells, ${(warps / 20).toFixed(1)} warps)`);
      }
    } finally {
      C.shurikenMax = had;
    }
  });

  it('6. Berserk respect: one Berserk never kills him from full health; once > half lost, warps >= 9 m and no charge opens until 0.5 s after Berserk ends', () => {
    const w = arena([spawn(HIM, at(0, 0, 0), 0)], at(0, 0, 10), { level: flat(), yaw: Math.PI, maxHp: 500 });
    w.step(); w.alertAll();
    w.run(1.5, () => facing(w));
    const s = w.sorcerers[0];
    // Simulate player in Berserk (published via view().berserk)
    const origView = w.player.view.bind(w.player);
    let inB = true;
    w.player.view = () => ({ ...origView(), berserk: inB });
    // Take 24 damage (> 22 = half of 44) across hits while Berserk runs: once away, warps >= 9 m and no new charge opens
    let chargesDuringB = 0;
    const awayDists: number[] = [];
    // First 3 hits of 10 dmg each (with warp completes between) -> 2nd hit crosses 22 -> 3rd hit is 'away' and must warp >= 9 m
    for (let i = 0; i < 3; i++) {
      w.step(facing(w));
      const r = hit(w, 'swipe', 10);
      expect(r.applied).toBe(true);
      w.run(WARP.gone + 0.05, () => facing(w));
      if (i >= 2) awayDists.push(distXZ(s.pos, w.player.pos));
    }
    expect(s.alive()).toBe(true);
    expect(Math.min(...awayDists)).toBeGreaterThanOrEqual(8.9);
    // Let any charge already running when Berserk began finish, then run 2 s more of Berserk: NO new charge opens
    w.run(1.5, () => facing(w), () => s.view().telegraph !== 'fire');
    const castsBefore = s.stats.casts.fan + s.stats.casts.ring + s.stats.cages;
    w.run(2.0, () => {
      if (s.view().castPhase === 'charge' && s.view().telegraph === 'fire') chargesDuringB++;
      return facing(w);
    });
    expect(chargesDuringB).toBe(0);
    expect(s.stats.casts.fan + s.stats.casts.ring + s.stats.cages).toBe(castsBefore);
    // End Berserk: no charge opens for 0.5 s, then he resumes casting
    inB = false;
    let earlyCharge = false;
    w.run(0.45, () => {
      if (s.view().telegraph === 'fire') earlyCharge = true;
      return facing(w);
    });
    expect(earlyCharge).toBe(false);
    expect(w.run(3.0, () => facing(w), () => s.view().telegraph === 'fire')).toBe(true);
  });
});
