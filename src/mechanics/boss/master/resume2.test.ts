// B-RESUME.2 for the Shogun master:
//  A1 — a LIVING leash-out changes nothing against main: a walk home blocked short of his post ends WAITING there (no
//       blink); only the player's DEATH (also after an earlier living leash-out) ends a blocked walk in a blink home.
//  C  — `retire(ctx)` (the game, just before it REMOVES him on a resume): mid-cast with bolts in the air and his fire
//       burning — every bolt cut, every patch quenched, `bossDisengaged` (the gate controller OPENS), every bus handler of
//       his removed: 0 damage to the player in the next 10 s; a fresh master with the same spawn behaves exactly as one in
//       a fresh sim for 600 ticks; `retire` on an idle or a beaten master emits nothing; a beaten master holds no handler.
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { GateController } from '../../../core/gates';
import { emptyInput } from '../../../core/input';
import { box3, distXZ } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { createCombatKit } from '../../combat';
import { createPlayer, type Player } from '../../player';
import { deliverHit, makeHit } from '../../shared/damage';
import { fireField } from '../../shared/fire';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI, type ShogunMaster } from './master';
import { createShogunMaster } from './index';
import { at, masterSpawn, templeHall } from './testkit';

const FAR = at(0, 0, -170);
const FORT = 7;

function world() {
  const level: Level = templeHall();
  level.bounds = box3(-200, -10, -200, 200, 40, 200);
  level.terrain = terrainFromFn(-200, -200, 2, 201, 201, () => 0);
  const sim = new Sim(level);
  const gates = new GateController(sim);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: at(0, 0, -8), yaw: 0, combat: kit.combat, autoRespawn: false }) as Player;
  sim.add(player);
  const deps = { shuriken: kit.shuriken };
  const master = createShogunMaster(masterSpawn(), level, deps) as ShogunMaster;
  sim.add(master);
  const log: { type: string; t: number; p: Record<string, unknown> }[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as string, t: sim.time, p: p as Record<string, unknown> }));
  const step = (i: InputState = emptyInput()) => {
    sim.step(i, FIXED_DT);
    gates.step();
  };
  const run = (s: number) => {
    for (let k = 0; k < Math.round(s / FIXED_DT); k++) step();
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const count = (type: string, after = -1) => log.filter((e) => e.type === type && e.t >= after - 1e-9).length;
  return { sim, gates, player, master, deps, level, step, run, ctx, count, log };
}
type W = ReturnType<typeof world>;
const handlers = (sim: { events: unknown }): number => {
  const b = sim.events as { handlers: Map<unknown, Set<unknown>>; anyHandlers: Set<unknown> };
  let n = b.anyHandlers.size;
  for (const s of b.handlers.values()) n += s.size;
  return n;
};
const kill = (w: W) => {
  const pl = w.player as unknown as { health: { hp: number }; die(c: unknown): void };
  pl.health.hp = 0;
  pl.die(w.ctx());
};
const hisFire = (w: W) => Math.max(w.master.debug().firePatches, fireField(w.sim.physics).views().length);
const hisBolts = (w: W) => w.sim.projectiles.filter((p) => p.alive() && p.view().owner === 'enemy').length;
const hurt = (w: W, m: ShogunMaster, dmg: number) => deliverHit(w.ctx(), m, makeHit(w.player, m, { kind: 'swipe', damage: dmg, poiseDamage: 0, knockback: 0 }));
/** A 2.4 m cage of dynamic walls round `c` (his walk home from inside it is blocked). */
const cage = (c: { x: number; z: number }): Solid[] => {
  const h = 1.2;
  const t = 0.2;
  const mk = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x0, 0, z0, x1, 3, z1), material: 'wood', tag: 'cage' });
  return [mk(9001, c.x - h - t, c.z - h - t, c.x + h + t, c.z - h), mk(9002, c.x - h - t, c.z + h, c.x + h + t, c.z + h + t), mk(9003, c.x - h - t, c.z - h, c.x - h, c.z + h), mk(9004, c.x + h, c.z - h, c.x + h + t, c.z + h)];
};
const blinks = (w: W, after: number) => w.log.filter((e) => e.type === 'teleport' && e.p.actorId === w.master.id && e.p.phase === 'appear' && e.p.duration === 0 && e.t >= after).length;

describe('B-RESUME.2 A1: only a DEATH ends a blocked walk home in a blink', () => {
  it('a LIVING leash-out blocked short of his post waits there (no blink, as on main); the death afterwards blinks him home', () => {
    const w = world();
    const m = w.master;
    m.notice(w.ctx(), { ...w.player.pos }, 'boss');
    w.run(1.5);
    expect(w.count('bossEngaged')).toBe(1);
    // the living player leaves: past his leash
    w.player.teleport(FAR, w.ctx());
    const left = w.sim.time;
    for (let k = 0; k < Math.round((MASTER_AI.leashTime + 2) / FIXED_DT) && w.count('bossDisengaged', left) === 0; k++) w.step();
    expect(w.count('bossDisengaged', left)).toBe(1);
    // his walk home is blocked: a cage round him 10 m from his post
    const c = at(0, 0, -4);
    m.pos = { ...c };
    w.sim.physics.setDynamicSolids(cage(c));
    const t0 = w.sim.time;
    w.run(6);
    console.log(`[A1] living leash-out: state ${m.debug().state} from post ${distXZ(m.pos, masterSpawn().pos).toFixed(2)} m, blinks ${blinks(w, t0)}`);
    expect(blinks(w, t0)).toBe(0);
    expect(distXZ(m.pos, c)).toBeLessThan(1.3); // still inside the cage: waiting where the walk stopped
    // now the player DIES (after the living leash-out): a death resets in full — the blocked walk ends in a blink home
    kill(w);
    const t1 = w.sim.time;
    w.run(4);
    console.log(`[A1] then the death: from post ${distXZ(m.pos, masterSpawn().pos).toFixed(2)} m, blinks ${blinks(w, t1)}`);
    expect(blinks(w, t1)).toBe(1);
    expect(distXZ(m.pos, masterSpawn().pos)).toBeLessThan(2.0);
  });
});

/** He is engaged, mid-cast, bolts in the air and his fire burning (as the B-RESUME fixture builds it). */
function midCast(w: W): void {
  const m = w.master;
  m.notice(w.ctx(), { ...w.player.pos }, 'boss');
  w.run(1.5);
  hurt(w, m, M.hp * 0.4);
  w.run(0.5);
  m.debugStartAttack('fire', w.ctx());
  for (let k = 0; k < 360 && hisBolts(w) === 0; k++) w.step();
  w.player.teleport(at(4, 0, -8), w.ctx());
  for (let k = 0; k < 360 && hisFire(w) === 0; k++) {
    w.step();
    if (hisBolts(w) > 0 && distXZ(w.player.pos, at(4, 0, -8)) < 0.5) w.player.teleport(at(-4, 0, -8), w.ctx());
  }
  // a second cast so bolts are in the air while the first one's fire burns
  for (let k = 0; k < 600 && !(hisBolts(w) > 0 && hisFire(w) > 0); k++) {
    if (m.debug().state === 'idle') m.debugStartAttack('fire', w.ctx());
    w.step();
  }
}

describe('B-RESUME.2 C: the master\u2019s retire', () => {
  it('mid-cast (bolts in the air, his fire burning): all cut / quenched, bossDisengaged opens the gate, his handlers gone — 0 damage in the next 10 s', () => {
    const w = world();
    const m = w.master;
    const n0 = handlers(w.sim);
    m.update(w.ctx()); // his own registrations (first update)
    const own = handlers(w.sim) - n0;
    expect(own).toBeGreaterThan(0);
    midCast(w);
    expect(hisFire(w)).toBeGreaterThan(0);
    expect(w.gates.isClosed(FORT)).toBe(true);
    const bolts = hisBolts(w);
    const before = handlers(w.sim);
    const t0 = w.sim.time;
    m.retire(w.ctx());
    w.sim.actors = w.sim.actors.filter((a) => a !== (m as unknown as Actor)); // the game removes him
    expect(before - handlers(w.sim)).toBe(own);
    expect(hisBolts(w)).toBe(0);
    expect(fireField(w.sim.physics).views().length).toBe(0);
    expect(w.count('bossDisengaged', t0)).toBe(1);
    w.step();
    expect(w.gates.isClosed(FORT)).toBe(false);
    w.run(10);
    console.log(`[C] master retired mid-cast with ${bolts} bolt(s) in the air: damage after ${w.log.filter((e) => e.type === 'playerDamaged' && e.t > t0).length}, gate closed ${w.gates.isClosed(FORT)}`);
    expect(w.log.filter((e) => e.type === 'playerDamaged' && e.t > t0).length).toBe(0);
    // twice: nothing more
    const n = w.log.length;
    m.retire(w.ctx());
    expect(w.log.length).toBe(n);
  });

  it('a fresh master replacing the retired one behaves exactly as one in a fresh sim for 600 ticks', () => {
    const trace = (w: W, m: ShogunMaster) => {
      const out: string[] = [];
      for (let k = 0; k < 600; k++) {
        w.step();
        const d = m.debug();
        out.push(`${d.state} ${m.pos.x.toFixed(4)} ${m.pos.z.toFixed(4)} ${m.hp()} ${d.phase} ${(m as unknown as { engaged: boolean }).engaged} ${m.view().anim}`);
      }
      return out;
    };
    // A: a fight, retire mid-cast, the player resumes far away, the game spawns him fresh
    const a = world();
    midCast(a);
    a.master.retire(a.ctx());
    a.sim.actors = a.sim.actors.filter((x) => x !== (a.master as unknown as Actor));
    a.player.teleport(FAR, a.ctx());
    const fresh = createShogunMaster(masterSpawn(), a.level, a.deps) as ShogunMaster;
    a.sim.add(fresh);
    const ta = trace(a, fresh);
    // B: a fresh sim, the player far away from the start
    const b = world();
    b.player.teleport(FAR, b.ctx());
    const tb = trace(b, b.master);
    const firstDiff = ta.findIndex((x, k) => x !== tb[k]);
    console.log(`[C] fresh vs fresh-sim: first difference at tick ${firstDiff} ${firstDiff >= 0 ? `${ta[firstDiff]} | ${tb[firstDiff]}` : ''}; gate closed ${a.gates.isClosed(FORT)}`);
    expect(firstDiff).toBe(-1);
    expect(a.gates.isClosed(FORT)).toBe(false);
  });

  it('retire on an IDLE master emits nothing and removes his handlers; a BEATEN master holds no handler and retire is a no-op', () => {
    const w = world();
    w.player.teleport(FAR, w.ctx());
    const n0 = handlers(w.sim);
    w.master.update(w.ctx());
    const own = handlers(w.sim) - n0;
    w.run(1);
    let n = w.log.length;
    const before = handlers(w.sim);
    w.master.retire(w.ctx());
    expect(w.log.length).toBe(n);
    expect(before - handlers(w.sim)).toBe(own);
    // beaten
    const v = world();
    const m0 = handlers(v.sim);
    v.master.update(v.ctx());
    const own2 = handlers(v.sim) - m0;
    v.master.notice(v.ctx(), { ...v.player.pos }, 'boss');
    v.run(1.5);
    const pre = handlers(v.sim);
    // (the stages: two pools, the kneel's cap, ×0.5 outside an opening — and his stage-2 counter would kill a player who
    // stands and lands light hits: the player is immune for the kill only)
    const realHit = (v.player as unknown as { receiveHit: unknown }).receiveHit;
    (v.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
    for (let k = 0; k < 160 && v.master.alive(); k++) {
      hurt(v, v.master, 60);
      v.run(0.3);
    }
    (v.player as unknown as { receiveHit: unknown }).receiveHit = realHit;
    expect(v.master.alive()).toBe(false);
    expect(pre - handlers(v.sim)).toBe(own2); // his death path dropped every handler of his
    n = v.log.length;
    v.master.retire(v.ctx());
    expect(v.log.length).toBe(n);
  });
});
