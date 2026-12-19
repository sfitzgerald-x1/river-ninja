// M1 (the Mechanics Lead's ruling on Berserk at double rate): while the player is Berserk within giveGround (7 m) the
// master breaks off at FULL run speed (straight away, else the nearest fan direction that increases his distance on valid
// footing inside his court; none → cornered, he circles), keeps his distance, answers from range from phase 2, and steps
// back in when it ends. A melee wind-up he had started is abandoned; an attack in its active frames and his fire cast go on.
import { describe, expect, it } from 'vitest';
import type { AbilityId, InputState } from '../../../core/contract';
import { distXZ } from '../../../core/math';
import { aimedAt } from '../../ronin/bots';
import { fireField } from '../../shared/fire';
import { ABILITY, SHOGUN_MASTER as M } from '../../shared/tuning';
import { masterFight } from './bots';
import { MASTER_AI, ShogunMaster } from './master';
import { at, engage, masterSpawn, pastEngageBeat, setupReal, templeHall } from './testkit';

type W = ReturnType<typeof setupReal>;
type Priv = { cooldown: number; debugStartAttack(k: string, c: unknown): boolean; debugSetPhase(c: unknown, n: number): void };
const speed = (w: W) => Math.hypot(w.master.vel.x, w.master.vel.z);
const isBerserk = (w: W) => (w.player.view() as { berserk?: boolean }).berserk === true;

/** The real player with Berserk granted, `d` m in front of an engaged master. */
function rig(d: number): W {
  const w = setupReal(at(0, 0, 6 - d), masterSpawn(at(0, 0, 6)), templeHall());
  (w.player as unknown as { combat: { grantAbility?(id: AbilityId): void } }).combat.grantAbility?.('berserk');
  w.run(0.05);
  engage(w);
  return w;
}
/** Light Berserk (ability 1) standing where it is; returns once the view says Berserk. */
function lightBerserk(w: W): void {
  for (let i = 0; i < 30 && !isBerserk(w); i++) w.step(aimedAt(w.player, w.master, [], ['ability1']) as InputState); // (a hurt player presses it once the hit-stun lets him)
  expect(isBerserk(w)).toBe(true);
}

describe('M1: the master breaks off from a Berserk player', () => {
  it(`Berserk lit within ${MASTER_AI.giveGround} m: he gives ground at full run speed; lit beyond it: he does not flee`, () => {
    const near = rig(5);
    (near.master as unknown as Priv).cooldown = 99;
    pastEngageBeat(near); // (the footwork's 1.2 s engage beat: he stands through it by design)
    near.run(0.3);
    lightBerserk(near);
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      near.step(aimedAt(near.player, near.master, []));
      peak = Math.max(peak, speed(near));
    }
    console.log(`[berserk] lit at 5 m: his peak speed in 0.5 s ${peak.toFixed(2)} m/s (run ${M.runSpeed})`);
    expect(peak).toBeGreaterThanOrEqual(0.95 * M.runSpeed);
    const far = rig(9.5);
    (far.master as unknown as Priv).cooldown = 99;
    pastEngageBeat(far);
    far.run(0.3);
    lightBerserk(far);
    const d0 = distXZ(far.player.pos, far.master.pos);
    for (let i = 0; i < 30; i++) far.step(aimedAt(far.player, far.master, []));
    const d1 = distXZ(far.player.pos, far.master.pos);
    console.log(`[berserk] lit at ${d0.toFixed(2)} m: 0.5 s later ${d1.toFixed(2)} m`);
    expect(d1 - d0).toBeLessThan(0.5 * M.runSpeed * 0.5); // no full-speed flight from beyond giveGround
  });

  it('when the Berserk ENDS he steps back in: an attack of his starts within 3 s', () => {
    const w = rig(5);
    lightBerserk(w);
    for (let i = 0; i < 60 * (ABILITY.berserk.duration + 1) && isBerserk(w); i++) w.step(aimedAt(w.player, w.master, []));
    expect(isBerserk(w)).toBe(false);
    const t0 = w.sim.time;
    let started = -1;
    for (let i = 0; i < 180 && started < 0; i++) {
      w.step(aimedAt(w.player, w.master, ['forward']));
      if (/Windup$|^levitate$|^stepVanish$/.test(w.master.debug().state)) started = w.sim.time - t0;
    }
    console.log(`[berserk] after it ends: his first attack starts at +${started.toFixed(2)} s`);
    expect(started).toBeGreaterThanOrEqual(0);
  });

  it('a melee wind-up he had started is abandoned when Berserk lights within reach; a chain already cutting and his fire cast go on', () => {
    const a = rig(2.6);
    const ma = a.master as unknown as Priv;
    expect(ma.debugStartAttack('chain', a.ctx())).toBe(true);
    expect(a.master.debug().state).toBe('chainWindup');
    lightBerserk(a);
    a.step(aimedAt(a.player, a.master, []));
    expect(a.master.debug().state).not.toBe('chainWindup');
    expect(a.master.debug().state).not.toBe('chain');
    const b = rig(2.6);
    const mb = b.master as unknown as Priv;
    expect(mb.debugStartAttack('chain', b.ctx())).toBe(true);
    for (let i = 0; i < 90 && b.master.debug().state !== 'chain'; i++) b.step(aimedAt(b.player, b.master, []));
    expect(b.master.debug().state).toBe('chain');
    lightBerserk(b);
    expect(b.master.debug().state).toBe('chain'); // in its active cuts: it runs out
    const c = rig(5);
    const mc = c.master as unknown as Priv;
    mc.debugSetPhase(c.ctx(), 2);
    for (let i = 0; i < 60 && c.master.debug().state !== 'idle'; i++) c.step(aimedAt(c.player, c.master, []));
    expect(mc.debugStartAttack('fire', c.ctx())).toBe(true);
    const castState = c.master.debug().state;
    lightBerserk(c);
    console.log(`[berserk] his cast (${castState}) after Berserk lights: ${c.master.debug().state}`);
    expect(['levitate', 'cast', 'descend']).toContain(c.master.debug().state);
  });

  it('BERSERK RUSH fights: inside 7 m and not cornered he never stands (< 0.5 m/s) for more than 0.5 s; never in fire, never out of his court; no NEW dash-in at a Berserk player', () => {
    let longest = 0;
    let berserkDashes = 0;
    let dashes = 0;
    let fireFrames = 0;
    let outFrames = 0;
    let berserkFrames = 0;
    let corneredFrames = 0;
    for (const seed of [0, 1, 2, 3, 4]) {
      let run = 0;
      let wasFw: string | undefined;
      masterFight('berserkRush', seed, {
        abilities: { berserk: true, fire: false, phase: false },
        onStep: (m, p) => {
          const fwNow = (m.view() as { footwork?: string }).footwork;
          if (fwNow === 'dashTell' && wasFw !== 'dashTell') {
            dashes++;
            if ((m as unknown as { berserk: boolean }).berserk) berserkDashes++; // (his flag as he perceived it when he chose)
          }
          wasFw = fwNow;
          if ((p.view() as { berserk?: boolean }).berserk !== true || m.debug().state !== 'idle') {
            run = 0;
            return;
          }
          berserkFrames++;
          const dbg = m.debug() as { cornered?: boolean };
          if (dbg.cornered) corneredFrames++;
          const near = distXZ(m.pos, p.pos) < MASTER_AI.giveGround;
          if (near && !dbg.cornered && Math.hypot(m.vel.x, m.vel.z) < 0.5) run += 1 / 60;
          else run = 0;
          longest = Math.max(longest, run);
          const ctx = (m as unknown as { lastCtx: Parameters<typeof m.update>[0] | null }).lastCtx;
          if (ctx && fireField(ctx.physics).burns(ctx, m.pos, 'enemy')) fireFrames++;
          if (!m.inArena(m.pos)) outFrames++;
        },
      });
    }
    console.log(`[berserk] Berserk frames ${berserkFrames} (cornered ${corneredFrames}): longest stand inside 7 m ${longest.toFixed(2)} s, in fire ${fireFrames}, out of the court ${outFrames}; dash crouches ${dashes}, of them at a Berserk player ${berserkDashes}`);
    expect(berserkDashes).toBe(0);
    expect(longest).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(fireFrames).toBe(0);
    expect(outFrames).toBe(0);
  }, 300_000);

  it('with the player never Berserk the rule changes nothing: three seeded 60 s fights equal, per tick, the same fights with M1 switched off (same process)', () => {
    const run = (off: boolean) => {
      ShogunMaster.m1Off = off;
      try {
        const got: string[] = [];
        for (const seed of [0, 1, 2]) {
          let h = 2166136261;
          const mix = (x: number) => {
            h ^= Math.round(x * 1000) & 0xffffffff;
            h = Math.imul(h, 16777619) >>> 0;
          };
          const f = masterFight('decent', seed, { maxTime: 60, abilities: { berserk: false, fire: true, phase: true }, onStep: (m, p) => (mix(m.pos.x), mix(m.pos.z), mix(m.pos.y), mix(p.pos.x), mix(p.pos.z), mix(p.pos.y)) });
          got.push(`${seed}:${f.won ? 'W' : f.died ? 'L' : 'T'}${f.t.toFixed(2)}#${h.toString(16)}`);
        }
        return got;
      } finally {
        ShogunMaster.m1Off = false;
      }
    };
    expect(run(false)).toEqual(run(true));
  }, 300_000);

  it('the reviewer\'s blind pair: Berserk lit, then Phase with the SAME last-known point — the hidden player at 5.80 m or 9.00 m changes nothing (his blind rush survives both)', () => {
    const arm = (close: boolean) => {
      const w = rig(3.9);
      (w.player as unknown as { combat: { grantAbility?(id: AbilityId): void } }).combat.grantAbility?.('phase');
      lightBerserk(w);
      for (let i = 0; i < 281; i++) w.step(aimedAt(w.player, w.master, []));
      Object.assign(w.master.pos, at(0, 0.001, 6));
      Object.assign(w.master.vel, at(0, 0, 0));
      Object.assign(w.player.pos, at(0, 0.001, -3));
      Object.assign(w.player.vel, at(0, 0, 0));
      w.step(aimedAt(w.player, w.master, []));
      (w.master as unknown as Priv).cooldown = 0;
      w.step(aimedAt(w.player, w.master, [], ['ability3']));
      const ok = (w.player as unknown as { stealth(): { phased?: boolean } }).stealth().phased === true && isBerserk(w) && w.master.debug().state === 'rushWindup';
      if (close) Object.assign(w.player.pos, at(0, 0.001, 0.2));
      const t0 = w.sim.time;
      w.step(aimedAt(w.player, w.master, []));
      const next = w.master.debug().state;
      let rush = -1;
      for (let i = 0; i < 130 && rush < 0; i++) {
        w.step(aimedAt(w.player, w.master, []));
        if (w.master.debug().state === 'rush') rush = +(w.sim.time - t0).toFixed(4);
      }
      return { ok, next, rush };
    };
    const far = arm(false);
    const near = arm(true);
    console.log(`[berserk] blind pair: 9.00 m ${JSON.stringify(far)} · 5.80 m ${JSON.stringify(near)}`);
    expect(far.ok && near.ok).toBe(true);
    expect(near).toEqual(far);
    expect(near.rush).toBeGreaterThan(0);
  });

  it('CORNERED in the back corner under a diagonal sprint: one tangent held — at most 4 direction reversals in the Berserk, and he leaves the corner or keeps ≥ 2 m/s', () => {
    const rows: string[] = [];
    let worstFlips = 0;
    let stuck = 0;
    for (const side of [-1, 1])
      for (const [d, rad] of [[1.4, 0.72], [2.4, 0.72], [2.4, 0.92], [3.6, 0.55]] as [number, number][]) {
        const mp = at(side * 17.18, 0, 11.18);
        const pp = at(mp.x - side * d * Math.sin(rad), 0, mp.z - d * Math.cos(rad));
        const w = setupReal(pp, masterSpawn(mp, Math.atan2(pp.x - mp.x, pp.z - mp.z)), templeHall());
        (w.player as unknown as { combat: { grantAbility?(id: AbilityId): void } }).combat.grantAbility?.('berserk');
        w.run(0.05);
        engage(w);
        lightBerserk(w);
        let flips = 0;
        let lastDir: { x: number; z: number } | null = null;
        let dist = 0;
        let ticks = 0;
        for (let i = 0; i < 300 && isBerserk(w); i++) {
          const from = { ...w.master.pos };
          const dd = distXZ(w.player.pos, w.master.pos);
          w.step(aimedAt(w.player, w.master, ['forward', 'sprint'], i % 7 === 0 && dd < 3.45 ? ['attack'] : []));
          dist += distXZ(from, w.master.pos);
          ticks++;
          if (i % 6 === 0) {
            const v = w.master.vel;
            const sp = Math.hypot(v.x, v.z);
            if (sp > 0.5) {
              const dir = { x: v.x / sp, z: v.z / sp };
              if (lastDir && dir.x * lastDir.x + dir.z * lastDir.z < 0) flips++;
              lastDir = dir;
            }
          }
        }
        const left = distXZ(w.master.pos, mp);
        const meanSpeed = dist / Math.max(1e-9, ticks / 60);
        worstFlips = Math.max(worstFlips, flips);
        if (!(left >= 2 || meanSpeed >= 2)) stuck++;
        rows.push(`${side > 0 ? 'NE' : 'NW'} ${d} m ${rad}: flips ${flips}, left ${left.toFixed(2)} m, mean ${meanSpeed.toFixed(2)} m/s`);
      }
    console.log(`[berserk] corner: ${rows.join(' · ')}`);
    expect(worstFlips).toBeLessThanOrEqual(4);
    expect(stuck).toBe(0);
  }, 300_000);
});

// (review of the Ronin pick, applied to the master's counter) a sword hit is a Berserk hit iff Berserk is LIVE at its
// impact: a queued swipe landing on the tick Berserk STARTS draws no counter; on the tick it ENDS it does
describe('the counter reads Berserk at the impact tick', () => {
  const rig = () => {
    const w = setupReal(at(0, 0, 2.3), masterSpawn(at(0, 0, 0), 0), templeHall(), Math.PI);
    const p = w.player;
    (p as unknown as { combat: { grantAbility(id: AbilityId): void } }).combat.grantAbility('berserk');
    w.step();
    engage(w);
    const b = w.master as unknown as { counterHits: number[]; cooldown: number; state: string; stateT: number };
    const hits: number[] = [];
    w.sim.events.on('hit', (e) => {
      if (e.targetId === w.master.id && e.attackerId === p.id && e.damage > 0) hits.push(w.sim.time);
    });
    const step = (pressed: string[] = [], down: string[] = []) => {
      b.cooldown = 50; // (he stays idle and ready to counter: no attack of his own)
      w.step(aimedAt(p, w.master, down as never, pressed as never));
    };
    const reset = () => {
      // both bodies back at the start pose (M1 had him give ground during the Berserk)
      Object.assign(w.master.pos, at(0, 0, 0));
      Object.assign((w.master as unknown as { vel: { x: number; y: number; z: number } }).vel, { x: 0, y: 0, z: 0 });
      Object.assign(p.pos, at(0, 0, 2.3));
    };
    // past the engage beat, ready and idle
    for (let i = 0; i < 90; i++) step();
    return { w, b, hits, step, reset };
  };
  const impactTicks = () => {
    const x = rig();
    x.reset();
    x.step(['attack'], ['attack']);
    for (let i = 1; i < 60; i++) {
      x.step();
      if (x.hits.length) return i;
    }
    throw new Error('no swipe landed');
  };
  const run = (which: 'start' | 'end' | 'none') => {
    const impact = impactTicks();
    const x = rig();
    if (which === 'end') {
      x.step(['ability1']);
      const dur = Math.round(ABILITY.berserk.duration / (1 / 60));
      for (let i = 0; i < dur - impact - 1; i++) x.step();
    }
    let counter = false;
    x.reset();
    x.step(['attack'], ['attack']);
    for (let i = 1; i <= impact; i++) {
      if (i === impact) x.b.counterHits = [x.w.sim.time]; // one light hit already counted: this swing makes two
      x.step(i === impact && which === 'start' ? ['ability1'] : []);
    }
    const st = (x.w.master.debug() as { state: string }).state;
    counter = st === 'counterWindup' || st === 'counterStep';
    const live = ((x.w.player as unknown as { hud(): { abilities?: { id: string; active?: number }[] } }).hud().abilities?.find((a) => a.id === 'berserk')?.active ?? 0) > 0;
    return { counter, landed: x.hits.length, live, view: (x.w.player.view() as { berserk?: boolean }).berserk === true, st };
  };
  it('control (no Berserk): the second light hit draws his counter', () => {
    const r = run('none');
    console.log(`[berserk] counter control: landed ${r.landed}, state ${r.st}`);
    expect(r.landed).toBe(1);
    expect(r.counter).toBe(true);
  });
  it('the swing landing on the tick Berserk STARTS draws no counter', () => {
    const r = run('start');
    console.log(`[berserk] counter, Berserk starts on the impact tick: landed ${r.landed}, live ${r.live}, state ${r.st}`);
    expect(r.landed).toBe(1);
    expect(r.counter).toBe(false);
  });
  it('around the tick Berserk ENDS the counter follows the LIVE state at impact on every tick (the view may still say on)', () => {
    // (a scan: under the abilities kit Berserk doubles the attack rate, so a swing begun inside it lands sooner — each row
    // primes the counted hit on every tick until its swing lands, and reads the live state at that impact)
    const rows: { live: boolean; counter: boolean }[] = [];
    const impact = impactTicks();
    for (const before of [impact + 4, impact + 2, impact + 1, impact, impact - 1, impact - 2, Math.max(1, impact - 4)]) {
      const x = rig();
      x.step(['ability1']);
      const dur = Math.round(ABILITY.berserk.duration / (1 / 60));
      for (let i = 0; i < dur - before - 1; i++) x.step();
      x.reset();
      x.step(['attack'], ['attack']);
      for (let i = 0; i < 60 && !x.hits.length; i++) {
        x.b.counterHits = [x.w.sim.time];
        x.step();
      }
      if (!x.hits.length) continue;
      const st = (x.w.master.debug() as { state: string }).state;
      const live = ((x.w.player as unknown as { hud(): { abilities?: { id: string; active?: number }[] } }).hud().abilities?.find((a) => a.id === 'berserk')?.active ?? 0) > 0;
      rows.push({ live, counter: st === 'counterWindup' || st === 'counterStep' });
    }
    console.log(`[berserk] counter around the end: ${rows.map((r) => `live ${r.live} → ${r.counter ? 'counter' : 'none'}`).join(' · ')}`);
    expect(rows.some((r) => r.live)).toBe(true);
    expect(rows.some((r) => !r.live)).toBe(true);
    for (const r of rows) expect(r.counter).toBe(!r.live);
  });
});
