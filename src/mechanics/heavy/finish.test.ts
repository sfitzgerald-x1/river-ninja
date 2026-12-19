// H-FINISH: a heavy is finishable only with its GUARD BROKEN (guardBroken(): today its poise-break stagger, not the
// leg-sweep buckle) at or below REWARD.finisher.heavyHpFrac; a 'finisher' is lethal only from the living player on a
// finishable heavy → executed, the 'finished' pose held REWARD.finisher.duration; otherwise an ordinary non-heavy swipe
// (through its armour), never executed — the streak's tier-3 marker included (a heavy is not fodder).
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type EnemySpawn, type HitInfo, type HitKind, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { byClass } from '../shared/enemy';
import { HEAVY, REWARD } from '../shared/tuning';
import { createHeavy, type HeavyActor } from './heavy';
import { at, spawn } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (x: unknown) => x as Any;
const factory = byClass({ blade: createNinja, heavy: createHeavy });
const FINISHER = 'finisher' as HitKind;

function bigLevel(): Level {
  return {
    name: 'heavy sleep level',
    bounds: box3(-200, -30, -200, 200, 60, 200),
    terrain: terrainFromFn(-200, -200, 2, 201, 201, () => 0),
    solids: [],
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}
function world(spawns: EnemySpawn[], playerAt: Vec3, activation: boolean) {
  const level = bigLevel();
  const sim = new Sim(level, { activation });
  const kit = createCombatKit();
  const player = createPlayer({ spawn: playerAt, yaw: 0, combat: kit.combat });
  sim.add(player);
  const enemies = spawns.map((s) => factory(s, level, { shuriken: kit.shuriken }));
  for (const x of enemies) sim.add(x);
  const heavies = enemies.filter((x) => x.view().ninjaClass === 'heavy') as unknown as HeavyActor[];
  const ctx = () => sim.context(emptyInput(), dt);
  return { sim, player, enemies, heavies, ctx, step: (i: InputState = emptyInput()) => sim.step(i, dt) };
}

describe('H-FINISH: a heavy is finishable only after a guard break at or below heavyHpFrac', () => {
  const setup = () => {
    // HEAVY-GUARD: the player stands at his BACK (his closed front would deflect a light hit) and he is alert (no ambush)
    const w = world([spawn(1501, at(0, 0, 2), 0), spawn(1502, at(5, 0, 2), Math.PI, 'blade')], at(0, 0, 0), false);
    w.step();
    const h = w.heavies[0];
    h.notice(w.ctx(), { ...w.player.pos }, 'group');
    e(h).flourish = 0;
    return { w, h };
  };
  const breakGuard = (w: ReturnType<typeof world>, h: HeavyActor) => {
    e(h).poise = 1;
    deliverHit(w.ctx(), h, { ...makeHit(w.player, h, { kind: 'swipe', damage: 0.001, knockback: 0 }), poiseDamage: 999 } as HitInfo);
    expect(h.debug().action).toBe('stagger');
  };
  const wound = (h: HeavyActor): void => {
    e(h).health.hp = HEAVY.hp * REWARD.finisher.heavyHpFrac;
  };
  const fin = (w: ReturnType<typeof world>, h: HeavyActor, by = w.player as unknown, extra: Partial<HitInfo> = {}) =>
    deliverHit(w.ctx(), h, { ...makeHit(by as never, h, { kind: FINISHER, damage: 7, knockback: 0 }), ...extra } as HitInfo);

  it('valid: guard broken at ≤ heavyHpFrac, the living player → executed, killed, the finished pose held where it was struck', () => {
    const { w, h } = setup();
    wound(h);
    breakGuard(w, h);
    expect(h.finishable()).toBe(true);
    expect((h.view() as { finishable?: boolean }).finishable).toBe(true);
    const p0 = { ...h.pos };
    const r = fin(w, h);
    expect((r as { executed?: boolean }).executed).toBe(true);
    expect(r.killed).toBe(true);
    let held = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      if (h.view().anim === ('finished' as never)) held++;
      expect(h.pos.x).toBe(p0.x);
      expect(h.pos.z).toBe(p0.z);
    }
    expect(held).toBeGreaterThanOrEqual(Math.round(REWARD.finisher.duration / dt) - 2);
  });

  const invalid: [string, (w: ReturnType<typeof world>, h: HeavyActor) => unknown][] = [
    ['guard broken at FULL health', (w, h) => breakGuard(w, h)],
    ['wounded, standing (no guard break)', (_w, h) => wound(h)],
    ['wounded, a leg-sweep buckle (not a guard break)', (w, h) => {
      wound(h);
      deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'legSweep' as HitKind, damage: 0, knockback: 0 }));
      expect(h.debug().action).toBe('stagger');
    }],
    ['wounded, guard broken, a NON-player attacker', (w, h) => {
      wound(h);
      breakGuard(w, h);
      return w.enemies[1];
    }],
    ['wounded, guard broken, a DEAD player', (w, h) => {
      wound(h);
      breakGuard(w, h);
      e(w.player).health.damage(99);
      e(w.player).die(w.ctx());
    }],
    ["wounded, standing, the streak's tier-3 marker (a heavy is not fodder)", (_w, h) => wound(h)],
  ];
  for (const [name, prep] of invalid)
    it(`invalid: ${name} → an ordinary non-heavy swipe (its stated damage through the armour), never executed`, () => {
      const { w, h } = setup();
      const by = prep(w, h);
      const hp0 = h.hp();
      const extra = name.includes('tier-3') ? ({ finisherTier3: true } as Partial<HitInfo>) : {};
      const r = fin(w, h, by ?? w.player, extra);
      expect((r as { executed?: boolean }).executed).toBeUndefined();
      expect(h.alive()).toBe(true);
      expect(hp0 - h.hp()).toBeGreaterThan(0);
      expect(hp0 - h.hp()).toBeLessThanOrEqual(7 * HEAVY.staggeredTaken + 1e-9);
    });
});
