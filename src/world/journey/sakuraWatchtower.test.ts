// THE SAKURA CAMP'S WATCHTOWER, OPEN (the Mechanics Lead fc8808a2; the user: "if you can jump and catch a ledge, then it's climbable — not sheer walls with no edges"): its posts and the straight fence
// hold him, no face of it is a climbing wall, and the ledges up its outside (`addWatchBeams`) are never more than 3 m apart. The curved palisade and the carts go on shedding him. And the fight that
// makes it fair: he stands on the tower's top and throws, and within 6 s of his first hit a guard is up there with him or attacks him. Seed 1.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { dist3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { BANDIT_AI } from '../../mechanics/bandit/bandit';
import { isEnemyActor } from '../../mechanics/shared/enemy';
import { chestOf } from '../../mechanics/shared/targeting';
import { ARCHER, COMBAT } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, SAKURA_STEPS_ON, WATCH_BEAMS } from './sakuraMaze';

describe('the sakura camp’s watchtower, seed 1', () => {
  let level: Level;
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_STEPS_ON.on];
    SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = SAKURA_STEPS_ON.on = true;
    try { level = buildJourney(1); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_STEPS_ON.on] = was; }
  }, 600_000);
  const tagged = (tag: string): Solid[] => level.solids.filter((s) => s.tag === tag);

  it('is open, but no climbing wall, with a ledge every 3 m and nothing over its roof; the palisade and the carts still shed him', () => {
    for (const tag of ['camp-watch-post', WATCH_BEAMS.tag]) {
      expect(tagged(tag).length, tag).toBeGreaterThan(0);
      for (const s of tagged(tag)) expect(!s.slideTop && s.climbable !== true, `${tag} ${s.id}`).toBe(true);
    }
    // Kept shedding by flown margins under #3568 king-wall (< 3.60 m: palisade 3.05 m, carts 3.23 m)
    for (const tag of ['camp-watch-palisade', 'camp-watch-cart']) {
      expect(tagged(tag).length, tag).toBeGreaterThan(0);
      for (const s of tagged(tag)) expect(s.slideTop, `${tag} ${s.id} (king-wall margin < 3.60 m)`).toBe(true);
    }
    // Named exception for a drawn route: a wall he runs along; its top sheds him so that the run and the leap work (proved by src/game/sakuraFence.test.ts: "the curve along the trail … a sprint at it becomes a run" and "he runs along it, leaps over the camp's side and comes down on a bandit at the fire"; audit flew it open with 5.64 m to spare)
    expect(tagged('camp-watch-cap').length, 'camp-watch-cap').toBeGreaterThan(0);
    for (const s of tagged('camp-watch-cap'))
      expect(s.slideTop, `camp-watch-cap ${s.id}: a wall he runs along; its top sheds him so that the run and the leap work`).toBe(true);

    // (the height the audit flew from: the roof's top, `roof.top` over the floor)
    const [roof] = tagged('camp-watch-roof'), [floor] = tagged('camp-watch-floor'), top = roof.box.max.y;
    expect(top).toBeCloseTo(floor.box.max.y + S.watch.roof.top, 2);
    const over = level.solids.filter((s) => s.tag === WATCH_BEAMS.tag && s.box.max.y > top + 1e-6);
    expect(over.map((s) => `${s.tag} ${s.id}: ${s.box.max.y.toFixed(2)}`), `over the roof, ${top.toFixed(2)}`).toEqual([]);

    // (the ways up the outside: the front, to the floor and on to the roof; and round the head of the second flight)
    const physics = new PhysicsWorld(level), beams = tagged(WATCH_BEAMS.tag).map((s) => s.box), isFront = (b: Solid['box']) => b.min.z < floor.box.min.z;
    const lowest = (list: readonly Solid['box'][]) => {
      let low = Infinity;
      for (const b of list) for (let i = 0; i <= 20; i++) for (let k = 0; k <= 20; k++) low = Math.min(low, physics.terrainHeight(b.min.x + ((b.max.x - b.min.x) * i) / 20, b.min.z + ((b.max.z - b.min.z) * k) / 20));
      return low;
    };
    const turn = Math.max(...tagged('camp-watch-steps').map((s) => s.box.max.y));
    for (const [name, mine, ends] of [['the front', beams.filter(isFront), [floor.box.max.y, top]], ['the second flight', beams.filter((b) => !isFront(b)), [turn, top]]] as const) {
      expect(mine.length, name).toBeGreaterThan(0);
      const heights = [lowest(mine), ...new Set(mine.map((b) => b.max.y)), ...ends].sort((a, b) => a - b), steps = heights.slice(1).map((y, i) => y - heights[i]);
      console.log(`WATCHTOWER ${name}: ${heights.map((y) => y.toFixed(2)).join(' > ')}, the highest step ${Math.max(...steps).toFixed(2)} m`);
      expect(Math.max(...steps), name).toBeLessThanOrEqual(WATCH_BEAMS.step + 0.05);
    }
  });

  it('he stands on its top and throws: within 6 s of his first hit a guard is up there or attacks him', { timeout: 120_000 }, () => {
    const roof = tagged('camp-watch-roof')[0].box, ids = S.camps.hollow.ids, at: Vec3 = { x: (roof.min.x + roof.max.x) / 2, y: roof.max.y + 0.02, z: (roof.min.z + roof.max.z) / 2 };
    const sim = new Sim(level), p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: -Math.PI / 2 } });
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));
    const guards = sim.actors.filter(isEnemyActor);
    expect(guards.map((g) => g.id).sort((a, b) => a - b)).toEqual([...ids]);

    let hit = Infinity, answer = Infinity, how = 'nobody', thrown = 0, next = 0;
    const answered = (what: string) => { if (answer === Infinity) { answer = sim.time; how = what; } };
    sim.events.on('throw', (e) => { if (e.ownerId === p.id) thrown++; });
    sim.events.on('hit', (e) => {
      if (e.attackerId === p.id && ids.includes(e.targetId)) hit = Math.min(hit, sim.time);
      if (e.targetId === p.id && ids.includes(e.attackerId)) answered(`${e.attackerId} strikes him (${e.kind})`);
    });
    // (an attack that reaches him: a shot or a throw with a free line in range, or a blow from within its reach)
    sim.events.on('enemyTelegraph', (e) => {
      if (!ids.includes(e.enemyId)) return;
      const chest = chestOf(p), ranged = e.kind === 'shoot' || e.kind === 'throw', from = { x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z };
      const reaches = ranged ? dist3(from, chest) <= ARCHER.maxRange && sim.physics.lineOfSight(from, chest) : distXZ(e.pos, p.pos) <= BANDIT_AI.swingStart && Math.abs(e.pos.y - p.pos.y) <= BANDIT_AI.swingDy;
      if (reaches) answered(`${e.enemyId} begins a ${e.kind}`);
    });
    for (const g of guards) g.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'boss');
    expect(guards.every((g) => g.awareness() === 'alert'), 'all of them roused').toBe(true);

    while (sim.time < 30 && sim.time <= hit + 6 && !(hit < Infinity && answer < Infinity)) {
      const from = chestOf(p), living = guards.filter((g) => g.alive()).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos)), mark = living.find((g) => sim.physics.lineOfSight(from, chestOf(g)));
      if (!living.length) break;
      let input = emptyInput();
      if (mark) {
        const c = chestOf(mark), l = dist3(from, c) || 1, u = { x: (c.x - from.x) / l, y: (c.y - from.y) / l, z: (c.z - from.z) / l }, go = p.hud().shuriken > 0 && sim.time >= next;
        input = scriptedInput([], go ? ['throw'] : [], [], yawOf(u));
        input.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
        input.aimDir = u;
        input.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
        if (go) next = sim.time + COMBAT.throwCooldown + 0.02;
      }
      sim.step(input, FIXED_DT);
      // (up there with him: on the roof or the head of the flight beside it. The archer's own floor, 2.2 m under him, is not)
      const up = guards.find((g) => g.alive() && Math.abs(g.pos.y - p.pos.y) <= 1.5 && distXZ(g.pos, p.pos) < 4);
      if (up) answered(`${up.id} is up there`);
      if (answer === Infinity) expect(p.pos.y, 'he still stands on its top').toBeGreaterThan(roof.max.y - 0.1);
    }
    console.log(`WATCHTOWER fight: ${thrown} thrown, first hit at ${hit.toFixed(1)} s, the answer at ${answer.toFixed(1)} s: ${how}`);
    expect(hit, 'he hits one of them').toBeLessThan(30);
    expect(answer, how).toBeLessThanOrEqual(hit + 6);
  });
});
