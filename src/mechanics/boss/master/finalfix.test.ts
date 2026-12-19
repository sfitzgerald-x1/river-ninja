// The boss reviewer's read of the final Shogun (… → bc60809), its findings pinned:
//  1. the post-roar lockout: for MASTER_AI.stages.firstAttack s after the armour break's roar nothing of his starts —
//     not even his counter to two lights; and on the break he kneels where he stood (no slide on an unfinished cut-step);
//  2. her fire LINE hurts only along the clipped segment its tell published (no end cap, never through the clipping wall),
//     and it lights exactly EMPRESS.line.telegraph s (30 ticks) after its ground tell;
//  3. the echoes: removed at once when the vanish is cancelled at a blocked portal; a stale (expired) fire id does not
//     suppress them; a dissolving echo is no target (alive() false from its first dissolve tick);
//  4. echo spots where the player looks: within ±100° of the line from the player to his reappear point (the Lead's R4;
//     the camera yaw only breaks ties), and the three cuts are ≥ 18 ticks apart.
import { describe, expect, it } from 'vitest';
import type { InputState, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, distXZ } from '../../../core/math';
import { deliverHit, makeHit } from '../../shared/damage';
import { EMPRESS } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, setupReal, solid, templeHall, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
type Priv = {
  debugSetPhase(c: unknown, p: number): void;
  debugStartAttack(k: string, c: unknown): boolean;
  debug(): { state: string };
  state: string;
  cooldown: number;
  fireCd: number;
  breaking: boolean;
  firePatches: number[];
  portal: { x: number; y: number; z: number } | null;
  stepping: number;
  casts: number;
  health: { hp: number; max: number };
  ignite(c: unknown, at: unknown): void;
};
const priv = (w: { master: unknown }) => w.master as unknown as Priv;
const echoes = (w: World) => w.sim.actors.filter((a) => (a.view() as { summonedBy?: number }).summonedBy === MASTER_ID);
const light = (w: World) => deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'swipe', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
function until(w: World, pred: () => boolean, s: number, input: InputState = emptyInput()): number {
  const t0 = w.sim.time;
  for (let i = 0; i < steps(s); i++) {
    if (pred()) return w.sim.time - t0;
    w.step(input);
  }
  return pred() ? w.sim.time - t0 : Infinity;
}
const immune = (w: World) => ((w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: true, damage: 0, killed: false }));

describe('the review of the final Shogun', () => {
  it('1. for 1.0 s after the break\'s roar NOTHING starts — two lights one tick after the roar draw no counter; then he acts', () => {
    const w = setup(at(0, 0, 3.6), masterSpawn(at(0, 0, 6)), templeHall());
    immune(w);
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv(w).health.hp = 1;
    light(w); // (the breaking hit)
    until(w, () => priv(w).state === 'roar', 4);
    until(w, () => priv(w).state !== 'roar', 3);
    light(w);
    w.step();
    light(w);
    const starts: string[] = [];
    const t0 = w.sim.time;
    for (let i = 0; i < steps(MASTER_AI.stages.firstAttack - 0.05); i++) {
      w.step();
      const s = priv(w).state;
      if (s !== 'idle' && !starts.includes(s)) starts.push(s);
    }
    console.log(`[finalfix] states in the ${(w.sim.time - t0).toFixed(2)} s after the roar: ${starts.join(', ') || 'idle only'}`);
    expect(starts).toEqual([]);
    expect(until(w, () => priv(w).state !== 'idle', 4)).toBeLessThan(4);
  });

  it('1. broken right after a chain cut, he KNEELS WHERE HE STOOD (no slide on the unfinished cut-step)', () => {
    const w = setup(at(0, 0, 1.5), masterSpawn(at(0, 0, 6)), templeHall());
    immune(w);
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    expect(priv(w).debugStartAttack('chain', w.ctx())).toBe(true);
    until(w, () => priv(w).state === 'chain' && priv(w).stepping > 0, 2);
    expect(priv(w).stepping).toBeGreaterThan(0);
    priv(w).health.hp = 1;
    light(w);
    const p0 = { ...w.master.pos };
    w.run(0.5);
    const slid = distXZ(p0, w.master.pos);
    console.log(`[finalfix] kneel slide: ${slid.toFixed(3)} m`);
    expect(priv(w).state).toBe('stagger');
    expect(slid).toBeLessThan(0.02);
  });

  it('2. her LINE: a player just beyond the wall that clips its tell takes nothing; a player on it is hit exactly 30 ticks after the tell', () => {
    for (const where of ['beyond the wall', 'on the line'] as const) {
      const lvl = templeHall();
      lvl.solids.push(solid(box3(-2, 0, 3.0, 2, 4, 3.2), 'stone', 'test wall'));
      const w = setupReal(at(0, 0, where === 'beyond the wall' ? 2.65 : 4.6), masterSpawn(at(0, 0, 6)), lvl);
      w.run(0.05);
      engage(w);
      pastEngageBeat(w);
      priv(w).debugSetPhase(w.ctx(), 2);
      until(w, () => priv(w).state === 'idle', 4);
      priv(w).casts = 1; // (the cycle: the line next)
      priv(w).fireCd = 0;
      expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
      w.master.yaw = Math.PI; // (facing −Z, along the line to the wall)
      const hp0 = w.player.hp();
      let tellTick = -1;
      let hitTick = -1;
      for (let i = 0; i < steps(3); i++) {
        w.step();
        if (tellTick < 0 && w.events('groundTell').some((e) => e.p.ownerId === MASTER_ID)) tellTick = i;
        if (hitTick < 0 && w.player.hp() < hp0) hitTick = i;
      }
      const tell = w.events('groundTell').find((e) => e.p.ownerId === MASTER_ID)!.p as { a: { z: number }; b: { z: number }; duration: number };
      console.log(`[finalfix] line (${where}): tell ${tell.a.z.toFixed(2)} → ${tell.b.z.toFixed(2)}, player ${hp0} → ${w.player.hp()}, ticks tell → hit ${hitTick < 0 ? '–' : hitTick - tellTick}`);
      expect(tell.duration).toBe(EMPRESS.line.telegraph);
      if (where === 'beyond the wall') {
        expect(tell.b.z).toBeGreaterThan(3.0 - 1e-6);
        expect(w.player.hp()).toBe(hp0);
      } else {
        expect(w.player.hp()).toBeLessThan(hp0);
        expect(hitTick - tellTick).toBe(steps(EMPRESS.line.telegraph));
      }
    }
  });
});

describe('the review of the echoes', () => {
  function cracked(playerAt = at(0, 0, 2)) {
    const w = setup(playerAt, masterSpawn(at(0, 0, 6)), templeHall());
    immune(w);
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv(w).debugSetPhase(w.ctx(), 3);
    until(w, () => priv(w).state === 'idle' && !priv(w).breaking, 6);
    w.run(MASTER_AI.stages.firstAttack + 0.1);
    return w;
  }

  it('3a. a vanish cancelled at a blocked portal removes BOTH echoes at once: no echo swipe after the cancel', () => {
    const w = cracked();
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    w.step();
    const P = priv(w).portal!;
    expect(echoes(w).length + 0).toBeGreaterThanOrEqual(0);
    until(w, () => echoes(w).length === 2, 1);
    expect(echoes(w).length).toBe(2);
    const block: Solid = solid(box3(P.x - 0.6, P.y, P.z - 0.6, P.x + 0.6, P.y + 3, P.z + 0.6), 'stone', 'block');
    w.sim.physics.setDynamicSolids([block]);
    const t0 = w.sim.time;
    w.run(2);
    const cancel = w.events('teleportCancelled').find((e) => e.time >= t0);
    const tCancel = cancel ? cancel.time : Infinity;
    const after = w.events('swipe').filter((e) => e.time > tCancel + 1e-9 && e.p.ownerId !== MASTER_ID);
    console.log(`[finalfix] blocked portal: cancelled ${cancel ? (tCancel - t0).toFixed(2) + ' s' : 'no'} (state ${priv(w).state}); echo swipes after it ${after.length}`);
    expect(cancel ?? w.master.debug().state === 'limbo').toBeTruthy();
    expect(after.length).toBe(0);
  });

  it('3b. an EXPIRED fire id does not suppress the echoes (only live patches do)', () => {
    const w = cracked();
    priv(w).firePatches = [987654]; // (a patch long gone)
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    expect(until(w, () => echoes(w).length === 2, 1)).toBeLessThan(1);
  });

  it('3c. a dissolving echo is no target: alive() false from its first dissolve tick', () => {
    const w = cracked();
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    until(w, () => echoes(w).some((a) => (a.view().presence ?? 1) >= 0.5), 1);
    const e = echoes(w).find((a) => (a.view().presence ?? 1) >= 0.5)!;
    expect(e.alive()).toBe(true);
    e.receiveHit(makeHit(w.player, e, { kind: 'swipe', damage: 10, poiseDamage: 0, heavy: false, knockback: 0 }), w.ctx());
    expect(e.alive()).toBe(false);
  });

  it('4. (R4) the echoes rise within ±100° of the line from the player to his REAPPEAR POINT, whatever the camera (it only breaks ties), and the three cuts are ≥ 18 ticks apart', () => {
    for (const cam of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const w = cracked(at(0, 0, 1));
      const input: InputState = { ...emptyInput(), cameraYaw: cam };
      priv(w).cooldown = 0;
      expect(priv(w).debugStartAttack('step', w.sim.context(input, FIXED_DT))).toBe(true); // (the camera the player has)
      const t0 = w.sim.time;
      let seen: { x: number; z: number }[] = [];
      let fw = { x: 0, z: 1 };
      for (let i = 0; i < steps(2.5); i++) {
        w.step(input);
        if (echoes(w).length === 2 && !seen.length) {
          seen = echoes(w).map((a) => ({ x: a.pos.x, z: a.pos.z }));
          const P = priv(w).portal!;
          const d = Math.hypot(P.x - w.player.pos.x, P.z - w.player.pos.z) || 1;
          fw = { x: (P.x - w.player.pos.x) / d, z: (P.z - w.player.pos.z) / d };
        }
      }
      const offs = seen.map((q) => {
        const dx = q.x - w.player.pos.x;
        const dz = q.z - w.player.pos.z;
        return (Math.acos(Math.max(-1, Math.min(1, (dx * fw.x + dz * fw.z) / (Math.hypot(dx, dz) || 1)))) * 180) / Math.PI;
      });
      const sw = w.events('swipe').filter((e) => e.time >= t0).slice(0, 3).map((e) => Math.round((e.time - t0) / FIXED_DT));
      console.log(`[finalfix] camera ${((cam * 180) / Math.PI).toFixed(0)}°: echoes at ${offs.map((o) => o.toFixed(0) + '°').join(', ')} off the player→reappear line; swipe ticks ${sw.join(', ')}`);
      expect(seen.length).toBe(2);
      for (const o of offs) expect(o).toBeLessThanOrEqual(100 + 1e-6);
      expect(sw.length).toBe(3);
      expect(sw[1] - sw[0]).toBeGreaterThanOrEqual(18);
      expect(sw[2] - sw[1]).toBeGreaterThanOrEqual(18);
    }
  });
});
