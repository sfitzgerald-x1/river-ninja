// Master M2.1: the correctness review of 48fbdad (fire path with the player IN the exit, hazards not a route; sidestep
// ROUTES; one gate for sword / bolt; a safe phase transition; feints end on interruption; no heading snap; unreachable
// time every step; both reset paths validated; the counter reads the live Berserk flag).
import { describe, expect, it } from 'vitest';
import type { CharacterView, HitInfo } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { box3, distXZ } from '../../../core/math';
import { bodyBox } from '../../../core/physics';
import { deliverHit, makeHit } from '../../shared/damage';
import { fireField } from '../../shared/fire';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { fireLeavesPath } from '../../shared/firepath';
import { MASTER_AI } from './master';
import { at, engage, MASTER_ID, masterSpawn, setup, setupReal, solid, templeHall, zone, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const hit = (w: World, spec: { kind?: string; damage: number; poise?: number; heavy?: boolean }) =>
  deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, heavy: spec.heavy ?? false, knockback: 0 }));
type Priv = {
  debugSetPhase(c: unknown, p: number): void;
  debugStartAttack(k: string, c: unknown): boolean;
  debug(): { state: string; firePatches: number };
  onPlayerBolt(c: unknown, pos: unknown, vel: unknown): void;
  bolts: unknown[];
  state: string;
};
const priv = (w: World) => w.master as unknown as Priv;

function doorwayLevel() {
  const level = templeHall();
  level.forts = [];
  level.solids = [solid(box3(-5, 0, -8, 5, 3, -7.8)), solid(box3(-5, 0, 7.8, 5, 3, 8)), solid(box3(-5.2, 0, -8, -5, 3, 8)), solid(box3(5, 0, -8, 5.2, 3, 8)), solid(box3(-5, 0, -0.1, 1.6, 3, 0.1)), solid(box3(3.4, 0, -0.1, 5, 3, 0.1))];
  return level;
}
const rect = { x0: -5, z0: -8, x1: 5, z1: 8 };

describe('M2.1 review: the fire path', () => {
  it("B2': the player standing IN the 1.8 m doorway — a patch there is refused (the start exemption no longer masks new fire)", () => {
    for (const dz of [-0.2, 0, 0.2]) {
      const w = setup(at(2.5 + dz, 0, dz), masterSpawn(at(0, 0, 5)), doorwayLevel());
      w.run(0.05);
      expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(true);
      expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect, candidate: { pos: at(2.5, 0, 0), radius: M.fire.patchRadius } })).toBe(false);
    }
  });
  it("B2': a U-shaped layout (the only way round passes the player's spot): a patch at the bend is refused", () => {
    const level = doorwayLevel();
    level.solids.push(solid(box3(-0.1, 0, -8, 0.1, 3, 6))); // a spine: the route goes north round its end
    const w = setup(at(-2, 0, 6.8), masterSpawn(at(2, 0, -5)), level);
    w.run(0.05);
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(true);
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect, candidate: { pos: at(0, 0, 7), radius: M.fire.patchRadius } })).toBe(false);
  });
  it("B2': a full-width kill strip is not a route", () => {
    const level = doorwayLevel();
    level.solids = level.solids.slice(0, 4); // no inner wall
    level.zones.push(zone('killVolume', box3(-5, -1, -0.5, 5, 0.5, 0.5)));
    const w = setup(at(0, 0, -5), masterSpawn(at(0, 0, 5)), level);
    w.run(0.05);
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(false);
  });
});

describe('M2.1 review: his steps', () => {
  for (const what of ['pillar', 'fire', 'killVolume'] as const) {
    it(`B-MOTION: a bolt sidestep with a ${what} halfway along its route — his footprint never enters it`, () => {
      const level = templeHall();
      level.forts = [];
      // the obstruction sits just off his centre ray, halfway along BOTH possible sidesteps
      for (const sx of [-1, 1]) {
        const b = box3(sx * 2.0 - 0.3, 0, 5.3, sx * 2.0 + 0.3, 3, 5.9);
        if (what === 'pillar') level.solids.push(solid(b));
        if (what === 'killVolume') level.zones.push(zone('killVolume', box3(b.min.x, -1, b.min.z, b.max.x, 0.6, b.max.z)));
      }
      const w = setup(at(0, 0, -6), masterSpawn(at(0, 0, 5)), level);
      w.run(0.05);
      engage(w);
      if (what === 'fire') for (const sx of [-1, 1]) fireField(w.sim.physics).ignite(w.ctx(), { ownerId: w.player.id, faction: 'player', pos: at(sx * 2.0, 0, 5.6), radius: 0.4, duration: 30, hitKind: 'fire' });
      for (let i = 0; i < 60 && priv(w).state !== 'idle'; i++) w.step();
      priv(w).onPlayerBolt(w.ctx(), at(0, 1, -4), { x: 0, y: 0, z: 20 });
      let bad = 0;
      for (let i = 0; i < steps(1); i++) {
        w.step();
        const box = bodyBox({ pos: w.master.pos, radius: 0.45, height: 2.0 });
        const inner = { min: { ...box.min, y: box.min.y + 0.45 }, max: box.max };
        if (!w.sim.physics.isFree(inner)) bad++;
        if (w.sim.physics.inZone(box, 'killVolume')) bad++;
        if (fireField(w.sim.physics).burns(w.ctx(), w.master.pos, 'enemy')) bad++;
      }
      expect(bad).toBe(0);
    });
  }
});

describe('M2.1 review: gates and transitions', () => {
  it('B-S1: a cut lands, a live bolt one step from contact on the same frame → the bolt fizzles (one delivery)', () => {
    const w = setup(at(0, 0, 3.6), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    w.run(0.5);
    const m = w.master as unknown as { bolts: { p: { view(): { pos: { x: number; y: number; z: number } }; alive(): boolean } }[]; deal(c: unknown, a: unknown, d: number, k: string, kb: number): void };
    // a bolt of his right next to the player…
    const kit = (w.sim as unknown as { shuriken?: unknown }).shuriken;
    void kit;
    priv(w).debugSetPhase(w.ctx(), 2);
    for (let i = 0; i < steps(3) && priv(w).state !== 'idle'; i++) w.step();
    priv(w).debugStartAttack('fire', w.ctx());
    let both = 0;
    const deliveries: number[] = [];
    const real = w.player.receiveHit.bind(w.player);
    (w.player as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo, c: unknown) => {
      const r = real(h, c as never) as { applied: boolean; damage: number };
      if (r.applied && r.damage > 0) deliveries.push(w.sim.time);
      return r;
    };
    for (let i = 0; i < steps(4); i++) {
      // when a bolt is about to reach him, a sword cut of his lands on the same step
      const near = m.bolts.some((b) => b.p.alive() && distXZ(b.p.view().pos, w.player.pos) < 1.5);
      if (near) m.deal(w.ctx(), w.player, 1, 'enemySlash', 0);
      w.step();
    }
    for (let i = 1; i < deliveries.length; i++) if (deliveries[i] - deliveries[i - 1] < MASTER_AI.minHitSpacing - 1e-6) both++;
    expect(both).toBe(0);
  });
  it('S-a: crossing into stage 2 mid-cast (the armour break) cancels his live bolts and quenches his patches (nothing hits during the kneel or the roar)', () => {
    const w = setupReal(at(0, 0, -4), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    priv(w).debugSetPhase(w.ctx(), 2);
    for (let i = 0; i < steps(3) && priv(w).state !== 'idle'; i++) w.step();
    expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
    for (let i = 0; i < steps(3) && priv(w).bolts.length === 0; i++) w.step();
    expect(priv(w).bolts.length).toBeGreaterThan(0);
    // (the stages) the threshold into phase 3 is the armour break: empty stage 1's pool
    (w.master as unknown as { health: { hp: number; max: number } }).health.hp = 5;
    hit(w, { damage: 60, heavy: true });
    const tCross = w.sim.time;
    w.step();
    expect((w.master as unknown as { phase: number }).phase).toBe(3);
    expect(priv(w).bolts.length).toBe(0);
    w.run(MASTER_AI.stages.breakKneel + MASTER_AI.roarTime + 0.3);
    const hits = w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id).filter((e) => e.time > tCross);
    expect(hits.length).toBe(0);
    expect(fireField(w.sim.physics).views().filter((v) => (v as { faction?: string }).faction === 'enemy').length).toBe(0);
  });
  it('S-c: the body never turns more than its turn budget in one frame during a chain (no snap to the final cut heading)', () => {
    const w = setup(at(0, 0, 3.4), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    expect(priv(w).debugStartAttack('chain', w.ctx())).toBe(true);
    let worst = 0;
    let last = w.master.yaw;
    for (let i = 0; i < steps(M.chain.telegraph + 1.2); i++) {
      // the player steps sideways just before each cut
      w.player.pos.x += 0.08;
      w.step();
      const d = Math.abs(Math.atan2(Math.sin(w.master.yaw - last), Math.cos(w.master.yaw - last)));
      worst = Math.max(worst, d);
      last = w.master.yaw;
    }
    expect(worst).toBeLessThanOrEqual(MASTER_AI.turnRate * FIXED_DT + 1e-6);
  });
  for (const phase of [1, 2, 3] as const) {
    it(`S-d: an unreachable player (a narrow pillar top) OUTSIDE his hall's bounds resets the encounter at ${MASTER_AI.unreachableReset} s in phase ${phase}`, () => {
      const level = templeHall();
      level.solids.push(solid(box3(7.4, 0, -8.6, 8.6, 6.0, -7.4), 'stone', 'perch'));
    // (the perch rule) the 20 s reset now applies only to a player OUTSIDE his hall's bounds (inside, the doors are shut:
      // he answers instead) — this fixture's fort bounds stop at x 7.0, so the pillar top (x 7.4–8.6) is outside them
      level.forts[0] = { ...level.forts[0], bounds: { ...level.forts[0].bounds, max: { ...level.forts[0].bounds.max, x: 7.0 } } };
      const w = setup(at(8, 6.0, -8), masterSpawn(), level);
      w.run(0.05);
      engage(w);
      if (phase > 1) priv(w).debugSetPhase(w.ctx(), phase);
      const t0 = w.sim.time;
      w.run(MASTER_AI.unreachableReset + 3);
      const d = w.events('bossDisengaged');
      expect(d.length).toBeGreaterThanOrEqual(1);
      expect(d[0].time - t0).toBeLessThanOrEqual(MASTER_AI.unreachableReset + 2.0); // a roar / a committed action may finish first
    });
    it(`(the perch rule) the same pillar top INSIDE his hall in phase ${phase}: no reset in ${MASTER_AI.unreachableReset + 3} s, and he answers it`, () => {
      const level = templeHall();
      level.solids.push(solid(box3(7.4, 0, -8.6, 8.6, 6.0, -7.4), 'stone', 'perch'));
      const w = setup(at(8, 6.0, -8), masterSpawn(), level);
      w.run(0.05);
      engage(w);
      if (phase > 1) priv(w).debugSetPhase(w.ctx(), phase);
      const hp0 = w.player.hp();
      let lost = 0;
      w.run(MASTER_AI.unreachableReset + 3, undefined, () => {
        lost += Math.max(0, hp0 - w.player.hp());
        (w.player as unknown as { health: { hp: number } }).health.hp = hp0;
      });
      expect(w.events('bossDisengaged').length).toBe(0);
      expect(lost).toBeGreaterThan(0);
    });
  }
  it('S-e: the player dies while he stands in hostile fire → his reset body is NOT left in it', () => {
    const w = setup(at(0, 0, 3.6), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    w.run(0.2);
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: w.player.id, faction: 'player', pos: { ...w.master.pos }, radius: 1.2, duration: 30, hitKind: 'fire' });
    (w.player as unknown as { hp: number }).hp = 0;
    (w.player as unknown as { alive: () => boolean }).alive = () => false;
    w.run(0.2);
    expect(w.events('bossDisengaged').length).toBe(1);
    expect(fireField(w.sim.physics).burns(w.ctx(), w.master.pos, 'enemy')).toBe(false);
  });
  it('S-e: Berserk starting just before two light hits — the counter reads the LIVE flag and does not start', () => {
    const w = setup(at(0, 0, 3.4), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    w.run(0.3);
    const view = w.player.view.bind(w.player);
    (w.player as unknown as { view: () => CharacterView }).view = () => ({ ...view(), berserk: true }) as CharacterView;
    hit(w, { damage: 1 });
    hit(w, { damage: 1 });
    w.step();
    expect(priv(w).state.startsWith('counter')).toBe(false);
  });
});

describe('M2.1 review: burn ticks share the gate', () => {
  it('B-S1: a cut lands, then his burn tick is due on the next steps → the tick is held until the 0.25 s gate opens', () => {
    const w = setup(at(0, 0, -7), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master as unknown as { deal(c: unknown, a: unknown, d: number, k: string, kb: number): void; ignite(c: unknown, at: unknown): void; pathSurvives(): boolean };
    m.pathSurvives = () => true; // (this test is about the tick, not the path rule)
    const deliveries: number[] = [];
    const real = w.player.receiveHit.bind(w.player);
    (w.player as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo, c: unknown) => {
      if (h.damage > 0) deliveries.push(w.sim.time); // every delivery that REACHES the player (before his mercy)
      return real(h, c as never);
    };
    // his patch under the player, a tick about to fall due; a cut lands just before it
    m.ignite(w.ctx(), { ...w.player.pos });
    for (let k = 0; k < 6; k++) {
      w.run(0.37);
      m.deal(w.ctx(), w.player, 1, 'enemySlash', 0);
    }
    let close = 0;
    for (let i = 1; i < deliveries.length; i++) if (deliveries[i] - deliveries[i - 1] < MASTER_AI.minHitSpacing - 1e-6) close++;
    expect(w.events('hit', (p) => p.kind === 'enemyFire' && p.targetId === w.player.id).length).toBeGreaterThan(0); // ticks happened
    expect(deliveries.length).toBeGreaterThan(2);
    expect(close).toBe(0);
  });
});
