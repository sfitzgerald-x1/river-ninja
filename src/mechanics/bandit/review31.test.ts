// ARENA 1 chase review (c4550893 stack) — the reviewer's probes pinned: he chases back INTO his own court; a free Phase
// step never clears the perch immunity; no leap lands him in water deeper than he wades; a solid face lower than
// pursuit.wallFace is no wall stun; and only a PROVEN none (never a search limit) makes the player unreachable.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Level, type River } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { buildAscent } from '../../world/ascent';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { kingSpawn } from './arena';
import { ascentFort } from './ascent';
import { alongYaw } from './botkit';
import { GRID, GroundPlanner, isPartial, PENDING } from './groundPath';
import { KING_AI, KING_H, KING_R } from './king';
import { at, flatLevel, setupReal, solid } from './kingkit';

vi.setConfig({ testTimeout: 120_000 });

const K = BANDIT_KING;
const opts = { autoRespawn: false, check: false, henchmen: false };
type W = ReturnType<typeof setupReal>;
const keep = (w: W) => {
  w.player.health.hp = w.player.health.max;
};
const run = (w: W, n: number) => {
  for (let i = 0; i < n; i++) {
    keep(w);
    w.step();
  }
};
const placed = (w: W, x: number, y: number, z: number) => {
  Object.assign(w.player.pos, { x, y, z });
  Object.assign(w.player.vel, at(0, 0, 0));
};
const shuriken = (w: W) => deliverHit(w.ctx(), w.king(), { ...makeHit(w.player, w.king(), { kind: 'shuriken', damage: 8, poiseDamage: 0, knockback: 0 }), thrown: true } as never);
/** A flat 180 × 500 m field (the long-wall and water probes). */
const long = (solids: Level['solids'] = []): Level => ({ ...flatLevel(solids), bounds: box3(-90, -50, -100, 90, 70, 400), terrain: terrainFromFn(-90, -100, 1, 181, 501, () => 0) });
const small = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 12, 4) };

describe('ARENA 1 chase review: the blockers', () => {
  it('B1 he chases BACK INTO his own court: out round the closed gate, then the player returns inside — he is in fight range within 12 s', () => {
    const lv = buildAscent(1);
    const fort = lv.forts.find((f) => f.bossSpawnId === 900)!;
    const ksp = lv.spawns.enemies.find((e) => e.id === 900)!;
    const w = setupReal(lv.spawns.enemies.filter((a) => a.groupId === ksp.groupId && (a.id === ksp.id || a.class === 'bandit')), at(ksp.pos.x + 3, ksp.pos.y, ksp.pos.z), lv, 0, { autoRespawn: false, check: false });
    const k = w.king();
    run(w, 120);
    expect(w.events('gate', (e) => e.closed === true)).toHaveLength(1);
    const ext = at(34, w.sim.physics.groundHeight(34, -145, fort.gate!.max.y).y + 0.01, -145);
    w.player.respawn(ext, w.ctx());
    run(w, 1200); // all pursuers out round the closed gate
    expect(distXZ(k.pos, w.player.pos)).toBeLessThan(12);
    const home = at(ksp.pos.x + 7, ksp.pos.y + 0.02, ksp.pos.z + 3);
    w.player.respawn(home, w.ctx());
    let t = -1;
    let moving = 0; // route time: the ticks he spends walking / running (not in a tell, an attack or its recovery)
    for (let i = 0; i < 30 * 60; i++) {
      keep(w);
      w.step();
      if (k.currentState() === 'approach') moving++;
      if (distXZ(k.pos, w.player.pos) <= KING_AI.flurryStart + 0.5) {
        t = (i + 1) * FIXED_DT;
        break;
      }
    }
    console.log(`[review31] back into his court: in fight range after ${t.toFixed(2)} s, ${(moving * FIXED_DT).toFixed(2)} s of it on his route (the rest his attacks on the way)`);
    expect(t).toBeGreaterThan(0);
    expect(moving * FIXED_DT).toBeLessThanOrEqual(12);
  });

  it('B2 a free Phase step on a narrow roof never clears the perch immunity: 0 damage in 18 s of throws', () => {
    const roof = solid(box3(-0.57, 0, 20, 0.57, 5, 42), 'stone');
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0.12, 5.001, 28), { ...flatLevel([roof]), forts: [small] }, 0, opts);
    const k = w.king();
    run(w, 1);
    k.notice(w.ctx(), w.player.pos, 'hit');
    run(w, 360);
    expect(k.cannotReach()).toBe(true);
    w.player.grantAbility('phase');
    const hp0 = k.hp();
    let cleared = 0;
    for (let i = 0; i < 60 * 18; i++) {
      keep(w);
      const yaw = (Math.floor(i / 37) % 2) * Math.PI;
      const yk = Math.atan2(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z);
      w.step(i % 37 === 5 ? alongYaw(w.player, yk, k, [], ['throw']) : scriptedInput(i % 37 === 0 ? ['forward'] : [], i % 37 === 0 ? ['ability3'] : [], [], yaw));
      if (!k.cannotReach()) cleared++;
    }
    const steps = w.events('abilityUsed', (x) => x.id === 'phase').length;
    const throws = w.events('throw', (x) => x.ownerId === w.player.id).length;
    console.log(`[review31] Phase roof: ${steps} Phase steps, ${throws} throws, ${cleared} ticks reachable, King ${hp0} → ${k.hp()}`);
    expect(steps).toBeGreaterThan(5);
    expect(throws).toBeGreaterThan(5);
    expect(cleared).toBe(0);
    expect(k.hp()).toBe(hp0);
  });

  it('B2 (measured) a player stepping between a reachable and an unreachable spot every 0.9 s: damage per minute from the unreachable one', () => {
    const roof = solid(box3(-0.57, 0, 20, 0.57, 5, 42), 'stone');
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0.12, 5.001, 28), { ...flatLevel([roof]), forts: [small] }, 0, opts);
    const k = w.king();
    run(w, 1);
    k.notice(w.ctx(), w.player.pos, 'hit');
    run(w, 360);
    let dmg = 0;
    let thrown = 0;
    let immuneTicks = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const onRoof = Math.floor(i / 54) % 2 === 0;
      if (i % 54 === 0) {
        if (onRoof) placed(w, 0.12, 5.001, 28);
        else placed(w, 2.4, 0.001, 28); // the ground beside the roof: he walks to it
      }
      keep(w);
      w.step();
      if (k.cannotReach()) immuneTicks++;
      if (onRoof && i % 30 === 15) {
        const r = shuriken(w);
        dmg += r.damage;
        thrown++;
      }
    }
    console.log(`[review31] 0.9 s swap: ${thrown} shurikens from the roof in 60 s, ${dmg.toFixed(1)} damage (${dmg.toFixed(1)} a minute), immune ${(immuneTicks / 60).toFixed(1)} s of 60`);
    expect(thrown).toBeGreaterThan(50);
  });

  it('B3 no leap lands him in water deeper than he wades: a forced chop at a player in a 1.5 m river, and a natural fight beside it', () => {
    const river = (z: number, width: number): River => ({ points: [{ x: -89, y: z }, { x: 89, y: z }], widths: [width, width], surfaceY: [1.5, 1.5], flow: 0 });
    const court = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 6, 4) };
    const lv = () => ({ ...long(), forts: [court], rivers: [river(8, 5)] });
    const deepest = (w: W, n: number, pin?: () => void) => {
      let d = 0;
      for (let i = 0; i < n; i++) {
        keep(w);
        pin?.();
        w.step();
        const k = w.king();
        const r = w.sim.physics.waterAt(k.pos.x, k.pos.z);
        if (r && k.view().grounded) d = Math.max(d, r.surfaceY - k.pos.y);
      }
      return d;
    };
    const f = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0, 8), lv(), 0, opts);
    f.step();
    f.king().debugStartAttack('chop', f.ctx());
    const forced = deepest(f, 150);
    const n = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0, 8), lv(), 0, opts);
    n.step();
    n.king().notice(n.ctx(), n.player.pos, 'hit');
    const natural = deepest(n, 600, () => placed(n, 0, 0, 8));
    console.log(`[review31] deepest grounded water: forced chop ${forced.toFixed(3)} m, natural 10 s ${natural.toFixed(3)} m (wadeDepth ${K.pursuit.wadeDepth})`);
    expect(forced).toBeLessThanOrEqual(K.pursuit.wadeDepth + 1e-6);
    expect(natural).toBeLessThanOrEqual(K.pursuit.wadeDepth + 1e-6);
  });

  it(`B3 a charge into a SOLID face lower than pursuit.wallFace (${K.pursuit.wallFace} m) ends in his recovery, not the wall stun`, () => {
    for (const h of [0.35, 0.8, 1.49, 1.5, 1.55]) {
      const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, -40), yaw: 0 }], at(0, 0, -15), flatLevel([solid(box3(-5, 0, -33, 5, h, -32.7))]), 0, opts);
      const k = w.king();
      w.run(0.05);
      expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
      for (let i = 0; i < 180; i++) {
        keep(w);
        w.step();
        if (k.currentState() === 'stun' || k.currentState() === 'recover') break;
      }
      expect(k.currentState(), `${h} m`).toBe(h < K.pursuit.wallFace ? 'recover' : 'stun');
    }
  });
});

describe('ARENA 1 chase review: a search LIMIT is no proof', () => {
  it('the expansion cap is a LIMIT: a partial route toward the searched cell nearest the goal, never "none"', () => {
    const p = new GroundPlanner(new PhysicsWorld(long([solid(box3(-48, 0, 10, 65, 6, 10.25))])), KING_R, KING_H, K.walkMaxDrop, K.pursuit.wadeDepth);
    const grid = GRID as { maxNodes: number };
    const cap = grid.maxNodes;
    grid.maxNodes = 200;
    try {
      const r = p.path(at(0, 0, 0), at(0, 0, 25), KING_AI.perchDy);
      expect(isPartial(r)).toBe(true);
      if (isPartial(r)) expect(r.partial.length).toBeGreaterThan(0);
    } finally {
      grid.maxNodes = cap;
    }
  });
  it('a 25 m gap across a long wall: the search grows its window and finds the three-leg route round the wall (never "none"), and he is not immune', () => {
    const l = long([solid(box3(-48, 0, 10, 65, 6, 10.25))]);
    const p = new GroundPlanner(new PhysicsWorld(l), KING_R, KING_H, K.walkMaxDrop, K.pursuit.wadeDepth);
    let r = p.path(at(0, 0, 0), at(0, 0, 25), KING_AI.perchDy, 0);
    for (let i = 1; i < 300 && r === PENDING; i++) r = p.path(at(0, 0, 0), at(0, 0, 25), KING_AI.perchDy, i * FIXED_DT);
    expect(Array.isArray(r)).toBe(true);
    expect((r as { x: number }[]).some((q) => q.x < -48)).toBe(true); // round the wall's end
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0, 25), l, 0, opts);
    w.step();
    w.king().notice(w.ctx(), w.player.pos, 'hit');
    let immune = 0;
    for (let i = 0; i < 360; i++) {
      keep(w);
      placed(w, 0, 0, 25);
      w.step();
      if (w.king().cannotReach()) immune++;
    }
    const dmg = shuriken(w).damage;
    console.log(`[review31] long wall: a route of ${Array.isArray(r) ? r.length : '-'} cells round the wall; immune ${immune} of 360 ticks; a shuriken after 6 s: ${dmg}`);
    expect(immune).toBe(0);
  });
});
