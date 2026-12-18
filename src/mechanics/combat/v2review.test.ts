// V2 carry-over from the R5 review: the HOLLOW RONIN's limbo releases the lock; a bodyless enemy is never a new lock;
// an ordinary evade keeps it. Real createHollowRonin on its graveyard.
import { describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { createHollowRonin, RONIN_AI } from '../ronin';
import { at, graveyard, roninSpawns } from '../ronin/testkit';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { COMBAT, RONIN } from '../shared/tuning';
import { terrainFromFn } from '../../core/terrain';
import { TrainingDummy } from '../shared/testing/stubs';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };

describe('V2 carry-over: the Hollow Ronin and the lock', () => {
  useDepth(ALL_ON);
  const view = (w: Arena, pressed: string[] = []): InputState => {
    const i = w.input([], pressed as never);
    const c = chestOf(w.p);
    i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
    i.aimDir = { x: 0, y: 0, z: 1 };
    i.cameraYaw = 0;
    return i;
  };
  const setup = () => {
    const w = makeArena(real, at(0, 0, -2), 0, [], (l) => Object.assign(l, graveyard()));
    const r = createHollowRonin(roninSpawns(0)[0], w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.add(r);
    w.step(view(w), 18);
    w.step(view(w, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(r.id);
    r.notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'boss');
    w.step(view(w), 18);
    const res = deliverHit(w.sim.context(emptyInput(), FIXED_DT), r, makeHit(w.p, r, { kind: 'swipe', damage: 10, poiseDamage: 10, knockback: 0 })) as { evaded?: boolean };
    expect(res.evaded).toBe(true);
    return { w, r };
  };

  it('evade with the destination and the return search covered by fire: the lock is released on the reset tick; Q cannot lock him while bodyless', () => {
    const { w, r } = setup();
    const fire = fireField(w.sim.physics);
    for (const c of [(r as unknown as { debug(): { evadeTo: { x: number; y: number; z: number } } }).debug().evadeTo, at(0, 0, 2), at(0, 0, -2)])
      fire.ignite(w.sim.context(emptyInput(), FIXED_DT), { ownerId: 1, faction: 'player', pos: c, radius: 9, duration: 120, hitKind: 'fire' });
    let resetStep = -1;
    for (let k = 0; k < stepAt(RONIN.evade.time + RONIN_AI.unseenLimit + 0.5) && resetStep < 0; k++) {
      w.p.health.invuln = 1;
      w.step(view(w));
      if (w.events('bossDisengaged').length) resetStep = k;
      else expect(w.kit.combat.lock.target?.id, `held through the evade, step ${k}`).toBe(r.id);
    }
    expect(resetStep).toBeGreaterThan(0);
    expect(w.kit.combat.lock.target).toBeNull(); // released on that tick
    expect(w.kit.combat.hud().lockOn).toBeNull();
    for (let k = 0; k < 5; k++) {
      w.p.health.invuln = 1;
      w.step(view(w, ['lock']));
      expect(w.kit.combat.lock.target).toBeNull();
    }
  });

  it('an ordinary evade (no fire): the lock is kept through it and he is locked when he is back', () => {
    const { w, r } = setup();
    let back = false;
    for (let k = 0; k < stepAt(RONIN.evade.time + 2); k++) {
      w.p.health.invuln = 1;
      w.step(view(w));
      expect(w.kit.combat.lock.target?.id, `step ${k}`).toBe(r.id);
      if (k > stepAt(RONIN.evade.time) && (r.view().presence ?? 1) >= 0.5) back = true;
    }
    expect(back).toBe(true);
    expect(w.events('lockOn').filter((e) => e.targetId === null)).toHaveLength(0);
  });
});

describe('V2 carry-over: a kerb, a short landing, then a slope', () => {
  useDepth(ALL_ON);
  it('from (−20, 0.30, −0.43) facing +Z: a 0.30 m kerb ending at z 0, a 0.125 m flat landing, then a 0.35 grade — a full spin travels the same as on flat ground, never airborne', () => {
    const spin = (level?: (l: Level) => void, y = 0) => {
      // (the press swipes first: its free step lands the spin's start at z −0.43)
      const w = makeArena(real, { x: -20, y, z: -0.43 - COMBAT.swipeStepFree[0] }, 0, [], level);
      w.step(emptyInput(), 20);
      w.step(w.input([], ['attack']));
      w.step(w.input(['attack']), stepAt(1.0) + 2);
      const p0 = { ...w.p.pos };
      w.step(w.input([], [], ['attack']));
      let air = 0;
      let n = 0;
      while (w.kit.combat.phase() !== 'idle' && n++ < 120) {
        w.step();
        if (!w.m.grounded) air++;
      }
      return { d: Math.hypot(w.p.pos.x - p0.x, w.p.pos.z - p0.z), air, z0: p0.z };
    };
    const flat = spin();
    const k = spin((l) => {
      l.solids.push({ id: 9960, box: { min: { x: -24, y: 0, z: -6 }, max: { x: -16, y: 0.3, z: 0 } }, material: 'stone' } as never);
      // a fine grid (1/16 m) so the 0.125 m landing is really flat
      l.terrain = terrainFromFn(-30, -10, 0.0625, 321, 401, (_x, z) => (z <= 0.125 ? 0 : -0.35 * (z - 0.125)));
    }, 0.3);
    expect(k.z0).toBeCloseTo(-0.43, 1);
    expect(k.d / flat.d, `spin ${k.d.toFixed(3)} vs flat ${flat.d.toFixed(3)}`).toBeGreaterThanOrEqual(0.95);
    expect(k.air).toBe(0);
  });
});

describe('V2 carry-over: the throw mark on targets moving in any direction (lifetime sweep)', () => {
  useDepth(ALL_ON);
  class Mover extends TrainingDummy {
    constructor(
      o: ReturnType<typeof dummy>,
      private v: { x: number; z: number },
    ) {
      super(o);
    }
    override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
      this.vel.x = 0;
      this.vel.z = 0;
      super.update(ctx);
      if (!this.alive()) return;
      this.pos.x += this.v.x * ctx.dt;
      this.pos.z += this.v.z * ctx.dt;
      this.vel.x = this.v.x;
      this.vel.z = this.v.z;
    }
  }
  it('retreating at 6 m/s from 10 / 14 / 18 m (and approaching / strafing): marked whenever the throw hits', () => {
    let hits = 0;
    let marked = 0;
    let markedMiss = 0;
    for (const d of [10, 14, 18]) {
      for (const v of [{ x: 0, z: 6 }, { x: 0, z: -6 }, { x: 6, z: 0 }, { x: -6, z: 0 }, { x: 4, z: 4 }, { x: -4, z: 4 }]) {
        const w = makeArena(real, AT(-20, 0), 0);
        const t = new Mover(dummy(50, AT(-20, d), { hp: 9999 }), v);
        w.sim.add(t);
        w.step(emptyInput(), 3);
        const c = chestOf(w.p);
        const tc = chestOf(t);
        const yaw = Math.atan2(tc.x - c.x, tc.z - c.z);
        const i = w.input([]);
        i.cameraPos = { x: c.x - Math.sin(yaw) * 3, y: c.y + 0.4, z: c.z - Math.cos(yaw) * 3 };
        i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
        i.cameraYaw = yaw;
        w.step(i);
        const m = (w.kit.combat.hud() as { throwTarget?: unknown }).throwTarget ?? null;
        const ti = { ...i, pressed: { ...i.pressed, throw: true } };
        w.step(ti);
        w.step(i, 90);
        const hit = w.events('hit').some((h) => h.targetId === 50);
        if (hit) hits++;
        if (hit && m) marked++;
        if (!hit && m) markedMiss++;
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(marked).toBe(hits);
    expect(markedMiss).toBe(0);
  });
});
