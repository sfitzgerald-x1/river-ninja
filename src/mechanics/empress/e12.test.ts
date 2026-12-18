// E12: from the E11 re-review (the reviewer's kept independent-e11.test.ts, adapted) — the committed recovery is
// bounded, the broken-cast fall sweeps her full body against solids; and the guards' keep-off diagnostic (MEASURE=1).
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
import { fight } from './bots';
import { empressCourt } from './court';
import { court, type Court } from './testkit';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const P = { x: 0, y: 0, z: -1 };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (w: Court) => w.empress as unknown as Any;
const act = (w: Court) => w.empress.debug().act;
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const go = (w: Court, p: Vec3) => {
  w.real.teleport(p, w.ctx(), 0);
  e(w).prevPlayerPos = { ...w.player.pos };
};
const under = (w: Court) => go(w, { ...w.empress.pos, y: 0.001 });
const patch = (w: Court, p: Vec3, r: number, duration = 15) => fireField(w.sim.physics).ignite(w.ctx(), { pos: { ...p, y: 0 }, radius: r, duration, faction: 'enemy', ownerId: 990, hitKind: 'enemyFire' });
const hurt = (w: Court, kind: 'drop' | 'swipe') => deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind, heavy: kind === 'drop', damage: 5, poiseDamage: 0, knockback: 0 }));
function until(w: Court, fn: () => boolean, n = 700, before?: () => void) {
  for (let i = 0; i < n && !fn(); i++) {
    before?.();
    w.step();
    heal(w);
  }
  expect(fn()).toBe(true);
}
function make() {
  const w = court({ level: empressCourt({ heavies: false }), playerAt: P });
  w.empress.force = 'fan';
  w.step();
  w.engage();
  return w;
}
function startAir() {
  const w = make();
  until(w, () => act(w) === 'descend');
  for (const p of w.sim.projectiles) (p as unknown as { cut?: () => void }).cut?.();
  until(w, () => w.empress.stats.airCasts === 1, 400, () => under(w));
  return w;
}
/** The reviewer's input: stand (or sprint to a target), aimed E throws every 27 frames. */
function move(w: Court, target: Vec3, i: number, shoot: boolean) {
  const p = w.player.pos;
  const q = w.empress.pos;
  const d = distXZ(target, p);
  const yaw = Math.atan2(target.x - p.x, target.z - p.z);
  const hold: Action[] = d > 0.25 ? ['forward', 'sprint'] : [];
  const input = scriptedInput(hold, shoot && i % 27 === 1 ? ['throw'] : [], [], yaw);
  input.cameraPos = { ...p, y: p.y + 1.1 };
  const v = { x: q.x - p.x, y: q.y + 0.9 - input.cameraPos.y, z: q.z - p.z };
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  input.aimDir = { x: v.x / l, y: v.y / l, z: v.z / l };
  w.step(input);
  heal(w);
}
const rates = (w: Court, from: number, seconds: number) => {
  const log = w.log.slice(from);
  const dealt = log.filter((x) => x.type === 'hit' && x.p.attackerId === w.player.id && x.p.targetId === w.empress.id).reduce((a, x) => a + Number(x.p.damage), 0);
  const taken = log.filter((x) => x.type === 'hit' && x.p.targetId === w.player.id).reduce((a, x) => a + Number(x.p.damage), 0);
  return { dealt: (dealt * 60) / seconds, taken: (taken * 60) / seconds };
};

describe('E12 1: the recovery with a stun owed is bounded', () => {
  it("the reviewer's fixture (a committed column held by a standing player): she comes down or takes the fallback within 5 s of the break; a minute of it is no better for him than a normal fight", () => {
    const rows: string[] = [];
    for (const shoot of [false, true]) {
      const w = startAir();
      const c = { ...w.empress.pos };
      patch(w, c, 4.5, 8);
      expect(hurt(w, 'drop').applied).toBe(true);
      const g = e(w);
      until(w, () => g.stunOnLanding && g.committed && !g.glideTo && !!g.col, 550, () => {
        const target = g.committed ? (g.glideTo ?? g.col ?? w.empress.pos) : w.empress.pos;
        go(w, { x: target.x, y: 0, z: target.z });
      });
      w.empress.pos = { x: 0, y: w.empress.pos.y, z: 6.5 };
      g.col = { x: 0, y: 0.001, z: 6.5 };
      g.descY0 = w.empress.pos.y;
      g.descT = 0;
      go(w, { x: 0.5, y: 0, z: 6.5 });
      const owedAt = g.stunOwedAt as number;
      const start = w.sim.time;
      const log0 = w.log.length;
      let down = -1;
      let casts = 0;
      const casts0 = Object.values(w.empress.stats.casts).reduce((a, b) => a + b, 0);
      for (let i = 0; i < 3600 && w.empress.alive(); i++) {
        move(w, { ...w.player.pos }, i, shoot);
        if (down < 0 && (w.empress.view().grounded || g.airStun)) down = w.sim.time - owedAt;
        if (g.stunOnLanding) casts = Object.values(w.empress.stats.casts).reduce((a, b) => a + b, 0) - casts0;
      }
      const r = rates(w, log0, w.sim.time - start);
      rows.push(`shoot ${shoot}: down / fallback ${down.toFixed(2)} s after the stun became owed (air stuns ${w.empress.stats.airStuns}); casts while owed ${casts}; per minute: he dealt ${r.dealt.toFixed(0)} HP, took ${r.taken.toFixed(0)} pips`);
      expect(down).toBeGreaterThanOrEqual(0);
      expect(down).toBeLessThanOrEqual(2 * EMPRESS.descent.deadline + 1.0);
      expect(casts).toBe(0);
      if (shoot) {
        // the healed normal-fight control: the same input from his start in a fresh fight
        const v = make();
        const s0 = v.sim.time;
        const l0 = v.log.length;
        for (let i = 0; i < 3600 && v.empress.alive(); i++) move(v, { ...v.player.pos }, i, true);
        const cr = rates(v, l0, v.sim.time - s0);
        rows.push(`control (a normal fight, same input): he dealt ${cr.dealt.toFixed(0)} HP, took ${cr.taken.toFixed(0)} pips per minute`);
        expect(r.dealt).toBeLessThanOrEqual(1.25 * cr.dealt + 1e-9);
      }
    }
    console.log(`E12 1:\n  ${rows.join('\n  ')}`);
  }, 60000);
});

describe('E12 2: the vertical fall sweeps her full body against solids', () => {
  it("the reviewer's corner panel (inserted 3 fall frames after the break, clipping her side): 0 frames inside a solid; a failed touchdown → the recovery", () => {
    const w = startAir();
    w.empress.pos = { x: 16.15, y: 2.501, z: 14.15 };
    e(w).baseY = 0;
    go(w, P);
    expect(hurt(w, 'drop').applied).toBe(true);
    const c = { ...w.empress.pos };
    let solid = 0;
    let fire = 0;
    for (let i = 0; i < 300; i++) {
      if (i === 3) w.sim.physics.setDynamicSolids([{ id: 99887, box: box3(c.x - 1, 1.5, c.z - 0.9, c.x - 0.18, 1.55, c.z + 0.9), material: 'wood' }]);
      w.step();
      heal(w);
      const b = w.empress.bounds();
      if (!w.sim.physics.isFree({ min: { x: b.min.x, y: b.min.y + 0.01, z: b.min.z }, max: b.max })) solid++;
      if (w.empress.view().grounded && fireField(w.sim.physics).burns(w.ctx(), w.empress.pos, 'player')) fire++;
      if (act(w) === 'move') break;
    }
    console.log(`E12 2 panel: frames with her body inside a solid ${solid}; touchdowns refused ${w.empress.stats.touchdownsRefused}; landed at (${w.empress.pos.x.toFixed(2)}, ${w.empress.pos.y.toFixed(2)}, ${w.empress.pos.z.toFixed(2)}); depenetrations ${w.empress.stats.depenetrations}`);
    expect(solid).toBe(0);
    expect(fire).toBe(0);
  });
});

describe.skipIf(!MEASURE)('E12 3 (diagnostic, MEASURE=1): token-less guards inside 4.5 m of the player', () => {
  it('one 60 s fight, the decent bot, both guards', () => {
    const counts = { fire: { n: 0, close: 0 }, quiet: { n: 0, close: 0 } };
    fight('decent', 3, {
      heavies: true,
      maxTime: 60,
      onStep: (w) => {
        const fire = fireField(w.sim.physics);
        const ctx = w.ctx();
        const inAir = w.empress.boltIds().length > 0 || w.empress.effects.length > 0;
        const near = fire.views().some((z) => z.faction === 'enemy' && Math.hypot(z.pos.x - w.player.pos.x, z.pos.z - w.player.pos.z) <= 3 + z.radius);
        const bucket = inAir || near ? counts.fire : counts.quiet;
        for (const h of w.heavies) {
          if (!h.alive()) continue;
          const holds = (h as unknown as { debug(): { holdsMelee: boolean } }).debug().holdsMelee;
          if (holds) continue;
          bucket.n++;
          if (distXZ(h.pos, w.player.pos) < 4.5) bucket.close++;
        }
        void ctx;
      },
    });
    const pct = (b: { n: number; close: number }) => (b.n ? ((100 * b.close) / b.n).toFixed(1) : '—');
    console.log(`E12 3: token-less guard frames inside 4.5 m — her fire in the air / burning within 3 m: ${counts.fire.close} of ${counts.fire.n} (${pct(counts.fire)} %); otherwise ${counts.quiet.close} of ${counts.quiet.n} (${pct(counts.quiet)} %)`);
  }, 120000);
});
