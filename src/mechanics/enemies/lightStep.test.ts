// THE LIGHTER STEP (ninja.ts LIGHT_STEP): in a battle with a shared turn, a red who is one of many (fodder), whose turn it is not, steers and plans only on
// every third step. Four things give him the full step, each tested here against the same red without it; and nothing else about him may get slower or worse.
import { describe, expect, it } from 'vitest';
import type { Level, SimContext, Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import type { SharedTurn } from '../shared/turn';
import { LIGHT_STEP, type NinjaActor } from './ninja';
import { at, flatLevel, setup, solid, spawn, type World } from './testkit';

const PI = Math.PI;
const GROUP = 77;
const ATTACKS: readonly string[] = ['windup', 'strike', 'recover', 'throwWindup', 'throwRelease'];

const battleLevel = (solids: Solid[] = []): Level => ({ ...flatLevel(solids), battles: [{ groupId: GROUP, gap: 0.4 }] });
const red = (id: number, pos: Vec3, fodder = true) => spawn(id, pos, PI, { groupId: GROUP, ...(fodder ? { fodder: true } : {}) });
/** All of them settled on their feet, then alert. */
function fight(spawns: ReturnType<typeof red>[], playerAt: Vec3, level: Level = battleLevel()): World {
  const w = setup(spawns, playerAt, level);
  w.run(0.1);
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
  return w;
}
const thinned = (n: NinjaActor): number => n.debug().thinnedSteps;
const turnOf = (n: NinjaActor): SharedTurn => (n as unknown as { squad: { turn: SharedTurn } }).squad.turn;
/** One step in which nothing can hurt or move the player but himself. */
function safeStep(w: World, input = emptyInput()): void {
  w.player.health.invuln = 1;
  w.step(input);
}

/** Per step: which reds were given the lighter step, and which of them really steered. */
function watch(w: World) {
  const light = new Set<number>(), steered = new Set<number>();
  for (const n of w.ninjas) {
    const inner = n as unknown as { needsFullStep(ctx: SimContext): boolean; steer: { seek(...a: unknown[]): unknown } };
    const asks = inner.needsFullStep.bind(n), seek = inner.steer.seek.bind(inner.steer);
    inner.needsFullStep = (ctx) => {
      const full = asks(ctx);
      if (!full) light.add(n.id);
      return full;
    };
    inner.steer.seek = (...a) => {
      steered.add(n.id);
      return seek(...a);
    };
  }
  return { light, steered, clear: () => { light.clear(); steered.clear(); } };
}

describe('who always has the full step', () => {
  it('1: a main red (no fodder), and any red without a shared turn', () => {
    // GUARDS ninja.ts needsFullStep(): `if (!turn || !this.fodder || …) return true;`
    const w = fight([red(7701, at(-4, 0, 20), false), red(7702, at(4, 0, 20)), red(7703, at(0, 0, 22))], at(0, 0, 0));
    for (let i = 0; i < 300; i++) safeStep(w);
    expect(thinned(w.ninjas[0]), 'the main one').toBe(0);
    expect(thinned(w.ninjas[1]), 'one of many beside him').toBeGreaterThan(0);

    const alone = fight([red(7701, at(-4, 0, 20)), red(7702, at(4, 0, 20))], at(0, 0, 0), flatLevel());
    for (let i = 0; i < 300; i++) safeStep(alone);
    expect(alone.ninjas.map(thinned), 'no battle, no turn').toEqual([0, 0]);
  });

  it('1 and 2: he who holds the turn, and anyone in a warning, an attack or a reaction, however far off', () => {
    // GUARDS ninja.ts needsFullStep(): `turn.holds(this.id)` and `this.action !== 'none'`
    const w = fight([0, 1, 2, 3].map((i) => red(7701 + i, at(-6 + 4 * i, 0, 16))), at(0, 0, 0));
    let holding = 0, attacking = 0, afar = 0;
    for (let i = 0; i < 20 * 60; i++) {
      const before = w.ninjas.map((n) => ({ steps: thinned(n), action: n.debug().action, holds: turnOf(n).holds(n.id) }));
      safeStep(w);
      w.ninjas.forEach((n, k) => {
        const b = before[k], action = n.debug().action;
        // (the same at both ends of the step: so it was in the middle of it, where the step is chosen)
        const holds = b.holds && turnOf(n).holds(n.id), busy = action !== 'none' && b.action === action;
        if (!holds && !busy) return;
        expect(thinned(n) - b.steps, `${n.id} at ${w.sim.time.toFixed(2)} s: ${action}${holds ? ', his turn' : ''}`).toBe(0);
        if (holds) holding++;
        if (busy && ATTACKS.includes(action)) {
          attacking++;
          if (distXZ(n.pos, w.player.pos) > LIGHT_STEP.nearDist + 1) afar++;
        }
      });
    }
    expect(holding).toBeGreaterThan(0);
    expect(attacking).toBeGreaterThan(0);
    expect(afar, 'some of them well outside the reach of condition 4').toBeGreaterThan(0);
    expect(w.ninjas.reduce((s, n) => s + thinned(n), 0), 'between their turns they do have the lighter step').toBeGreaterThan(0);
  });

  it('3: anyone standing on something built; the same fight on the ground does thin', () => {
    // GUARDS ninja.ts needsFullStep(): `if (this.onBuiltSolid) return true;`, integrate(): `this.onBuiltSolid = c.groundSolid !== null;`
    const run = (y: number, solids: Solid[]) => {
      const w = fight([0, 1, 2, 3].map((i) => red(7701 + i, at(-6 + 4 * i, y, 14))), at(0, y, 0), battleLevel(solids));
      for (let i = 0; i < 300; i++) {
        safeStep(w);
        for (const n of w.ninjas) expect(n.pos.y, 'nobody has left his floor').toBeGreaterThan(y - 0.5);
      }
      return w.ninjas.map(thinned);
    };
    expect(run(3.6, [solid(box3(-40, 3.3, -40, 40, 3.6, 40), 'wood')])).toEqual([0, 0, 0, 0]);
    for (const n of run(0, [])) expect(n).toBeGreaterThan(0);
  });

  it('4: with the player within 3.5 m, or running at him from 6 m; not with him 5 m off, nor running away', () => {
    // GUARDS ninja.ts needsFullStep(): `d <= LIGHT_STEP.nearDist`, and the rush: the player's velocity on the line to him
    /** 5 s with the player put `d` m in front of the red before every step, running at `speed` toward him (negative: away). */
    const run = (d: number, speed: number) => {
      const w = fight([red(7701, at(0, 0, 10))], at(0, 0, 10 - d)), n = w.ninjas[0], from = thinned(n);
      for (let i = 0; i < 300; i++) {
        Object.assign(w.player.pos, { x: n.pos.x, z: n.pos.z - d });
        Object.assign(w.player.vel, { x: 0, z: speed });
        safeStep(w, speed === 0 ? emptyInput() : scriptedInput(['forward'], [], [], speed > 0 ? 0 : PI));
      }
      return thinned(n) - from;
    };
    // (while he holds the turn or attacks he is at the full step anyway: the pairs show that it is the distance and the run that decide)
    expect(run(3, 0), 'near').toBe(0);
    expect(run(5, 0), 'not near').toBeGreaterThan(0);
    expect(run(6, 8.5), 'running at him').toBe(0);
    expect(run(6, -8.5), 'running away').toBeGreaterThan(0);
  });
});

describe('nine of many, on plain ground, none of them near', () => {
  // three rows of three, 26 to 31 m off: for the first second nobody is near enough to throw, so nobody has the turn
  const nine = (fodder = true) => fight(Array.from({ length: 9 }, (_, i) => red(7701 + i, at(-4 + 4 * (i % 3), 0, 26 + 2.5 * Math.floor(i / 3)), fodder)), at(0, 0, 0));

  it('two steps of three are lighter, at most three steer in one step, and they come on as fast as ever', () => {
    // GUARDS ninja.ts step(): `(stepCountOf(ctx) + this.id) % LIGHT_STEP.stride !== 0`, moveTo(): `if (this.thinned) return this.walkOn(…)`, walkOn(): `this.steer.wish = …`
    const w = nine(), seen = watch(w), from = w.ninjas.map(thinned);
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      seen.clear();
      safeStep(w);
      expect(seen.light.size, `step ${i}: all nine have the lighter step`).toBe(9);
      peak = Math.max(peak, seen.steered.size);
      // (0.4 s they stand, startled; then they run)
      if (i >= 40) for (const n of w.ninjas) expect(Math.hypot(n.vel.x, n.vel.z), `${n.id}, step ${i}`).toBeGreaterThan(5);
    }
    expect(peak).toBe(3);
    expect(w.ninjas.map((n, i) => thinned(n) - from[i])).toEqual(Array(9).fill(40));

    const full = nine(false);
    for (let i = 0; i < 60; i++) safeStep(full);
    expect(full.ninjas.map(thinned)).toEqual(Array(9).fill(0));
    w.ninjas.forEach((n, i) => expect(Math.abs(distXZ(n.pos, w.player.pos) - distXZ(full.ninjas[i].pos, full.player.pos)), `${n.id} against one at the full step`).toBeLessThan(0.5));
  });

  it('and so it stays once they are all round him: of those with the lighter step never more than three steer', () => {
    const w = nine(), seen = watch(w);
    let light = 0, skipped = 0;
    for (let i = 0; i < 10 * 60; i++) {
      seen.clear();
      const from = w.ninjas.map(thinned);
      safeStep(w);
      expect([...seen.steered].filter((id) => seen.light.has(id)).length, `step ${i}`).toBeLessThanOrEqual(3);
      light += seen.light.size;
      w.ninjas.forEach((n, k) => (skipped += thinned(n) - from[k]));
    }
    expect(skipped / light).toBeGreaterThan(0.6);
    expect(skipped / light).toBeLessThan(0.73);
  });

  it('struck on a step that would have been a lighter one: hurt and staggered on that very step', () => {
    // GUARDS ninja.ts needsFullStep(): `this.action !== 'none'` is asked after the blow, and receiveHit() asks nothing of the lighter step
    const w = nine();
    for (let i = 0; i < 48; i++) safeStep(w);
    const from = w.ninjas.map(thinned);
    safeStep(w);
    // whoever steered just now does not on the next step, nor does his fellow three ids on
    const k = w.ninjas.findIndex((n, i) => thinned(n) === from[i]);
    expect(k).toBeGreaterThanOrEqual(0);
    expect(k).toBeLessThan(3);
    const struck = w.ninjas[k], fellow = w.ninjas[k + 3], before = [thinned(struck), thinned(fellow)], hp = struck.health.hp;
    // the blow lands inside the step, in the player's own update, before the reds'
    const update = w.player.update.bind(w.player);
    let landed = false;
    w.player.update = (ctx: SimContext) => {
      update(ctx);
      if (landed) return;
      landed = true;
      deliverHit(ctx, struck, makeHit(w.player, struck, { kind: 'swipe', damage: 5, knockback: 4, heavy: true }));
    };
    safeStep(w);
    expect(landed).toBe(true);
    expect(struck.health.hp).toBe(hp - 5);
    expect(struck.debug().action).toBe('stagger');
    expect(thinned(struck) - before[0], 'the struck one').toBe(0);
    expect(thinned(fellow) - before[1], 'his fellow: it was a lighter step').toBe(1);
  });
});

describe('a built walk above the lawn', () => {
  /**
   * A walk 24 m long and 4 m deep, its floor at 3.6 m, rails all round but for a gap of 4 m, and a stair down from the gap to the lawn between two walls: 12 treads of
   * 0.24 m and a landing at 0.48 m. The rails and walls are slide-off tops, as fences are, so the stair is the one way down.
   */
  const FLOOR = 3.6, RISE = 0.24, TREAD = 0.6, FRONT = 10, STEPS = 12;
  function walk(): Solid[] {
    const rail = (b: ReturnType<typeof box3>): Solid => ({ ...solid(b, 'wood'), slideTop: true });
    const top = FLOOR + 0.9, foot = FRONT - STEPS * TREAD - 1.2;
    const stair = Array.from({ length: STEPS }, (_, i) => solid(box3(-2, 0, FRONT - (i + 1) * TREAD, 2, FLOOR - (i + 1) * RISE, FRONT - i * TREAD), 'wood'));
    return [
      solid(box3(-12, FLOOR - 0.3, FRONT, 12, FLOOR, FRONT + 4), 'wood'),
      ...stair,
      solid(box3(-2, 0, foot, 2, FLOOR - (STEPS + 1) * RISE, foot + 1.2), 'wood'),
      rail(box3(-2.15, 0, foot, -2, top, FRONT)),
      rail(box3(2, 0, foot, 2.15, top, FRONT)),
      rail(box3(-12, FLOOR, FRONT, -2, top, FRONT + 0.15)),
      rail(box3(2, FLOOR, FRONT, 12, top, FRONT + 0.15)),
      rail(box3(-12, FLOOR, FRONT + 3.85, 12, top, FRONT + 4)),
      rail(box3(-12, FLOOR, FRONT + 0.15, -11.85, top, FRONT + 3.85)),
      rail(box3(11.85, FLOOR, FRONT + 0.15, 12, top, FRONT + 3.85)),
    ];
  }

  it('nine of them after a player who runs about on the lawn, 12 s: nobody falls, nobody stands still, all come down by the stair', () => {
    // GUARDS ninja.ts needsFullStep(): `if (this.onBuiltSolid) return true;` (the Lead: nobody steps off a deck or stalls at the head of a stair)
    const w = fight(Array.from({ length: 9 }, (_, i) => red(7701 + i, at(-6 + 1.5 * i, FLOOR, FRONT + 2))), at(6, 0, -8), battleLevel(walk()));
    for (const n of w.ninjas) expect(n.pos.y, `${n.id} begins on the walk`).toBeGreaterThan(FLOOR - 0.1);
    const track = w.ninjas.map((n) => ({ footing: n.pos.y, anchor: { ...n.pos }, since: w.sim.time }));
    const falls: string[] = [], stands: string[] = [];
    let steppedLight = 0;
    for (let i = 0; i < 12 * 60; i++) {
      const from = w.ninjas.map((n) => ({ y: n.pos.y, steps: thinned(n) }));
      // he runs a ring of 6 m round (0, -8): so whoever holds a place round him has to move as well
      const a = Math.atan2(w.player.pos.x, w.player.pos.z + 8) + 0.4;
      safeStep(w, scriptedInput(['forward'], [], [], yawOf({ x: 6 * Math.sin(a) - w.player.pos.x, y: 0, z: 6 * Math.cos(a) - 8 - w.player.pos.z })));
      w.ninjas.forEach((n, k) => {
        const t = track[k], who = `${n.id} at ${w.sim.time.toFixed(2)} s (${n.pos.x.toFixed(1)}, ${n.pos.y.toFixed(1)}, ${n.pos.z.toFixed(1)}) ${n.debug().role}/${n.debug().action}`;
        if (n.view().grounded) {
          if (t.footing - n.pos.y > 1.7) falls.push(`${who}: ${(t.footing - n.pos.y).toFixed(2)} m`);
          t.footing = n.pos.y;
        }
        if (Math.hypot(n.pos.x - t.anchor.x, n.pos.y - t.anchor.y, n.pos.z - t.anchor.z) >= 0.15) Object.assign(t, { anchor: { ...n.pos }, since: w.sim.time });
        else if (w.sim.time - t.since > 4) {
          stands.push(who);
          t.since = w.sim.time;
        }
        if (from[k].y > 0.3 && n.pos.y > 0.3) expect(thinned(n) - from[k].steps, `${who}: the full step on the walk and the stair`).toBe(0);
        else steppedLight += thinned(n) - from[k].steps;
      });
    }
    expect(falls).toEqual([]);
    expect(stands).toEqual([]);
    expect(w.ninjas.filter((n) => n.pos.y < 0.3).length, 'down on the lawn').toBe(9);
    expect(steppedLight, 'and there they do have the lighter step').toBeGreaterThan(0);
  });
});
