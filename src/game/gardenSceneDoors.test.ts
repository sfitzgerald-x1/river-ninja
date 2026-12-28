// A GATE IN A SCENE IS SHUT, OR SOMEBODY IS THERE (the user, 2026-12-27: "the summer scene with the knight will show the doors open with no ninjas there"): every season's entrance on the finished level (seed 1), in the game's own
// wiring and order of a step (`main.ts`), seen to its end, skipped before and after its people are called, and seen again after a death. And whoever was called with it is in the fight, however it ended.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import { FIXED_DT, type EnemySpawn, type Level } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { forwardFromYaw } from '../core/math';
import { Sim } from '../core/sim';
import type { BattleStep } from '../mechanics/enemies/battle';
import { prepareNav } from '../mechanics/enemies';
import type { Player } from '../mechanics/player';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { GARDEN_GROUP as G, placeGardenGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import { HeartBattles } from './battles';
import { createGardenGroupsBattle, prepareGardenGroupDoors, type GardenGroupsBattle, type Season } from './gardenGroups';
import { GARDEN_SEAL_XZ } from './gardenSeasonSave';
import { components } from './registry';

const T = { timeout: 600_000 }, SEASONS: readonly Season[] = [1, 2, 3, 4], NAMES: Record<Season, string> = { 1: 'spring', 2: 'summer', 3: 'autumn', 4: 'winter' };

describe("the garden's gates in its scenes", () => {
  let built: Level;
  beforeAll(() => { built = buildJourney(1); }, T.timeout);

  function page(g: Season) {
    const level: Level = { ...built, spawns: { ...built.spawns, enemies: structuredClone(built.spawns.enemies) } };
    placeGardenGroups(level);
    level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === G);
    level.battles = level.battles!.filter((b) => b.groupId === G);
    level.barredGates = level.barredGates!.filter((b) => b.id === COURT_GATE.id);
    level.spawns.player = { x: GARDEN_SEAL_XZ.x, y: P.floor + palaceLift(level) + 0.05, z: GARDEN_SEAL_XZ.z };
    const setup = prepareGardenGroupDoors(level)!, sim = new Sim(level, { activation: true }), barred = new BarredGates(sim, { opened: [] }), called = new Set<number>();
    const made: { garden: GardenGroupsBattle | null } = { garden: null };
    const spawn = (s: EnemySpawn[]): void => components.spawnSome(sim, level, s);
    const onStep = (out: BattleStep, c: Parameters<GardenGroupsBattle['onStep']>[1]): void => {
      if (out.entrance?.length) for (const a of out.arrivals ?? []) for (const id of a.ids) if (id !== a.caster) called.add(id);
      made.garden?.onStep(out, c);
    };
    const battles = new HeartBattles(level, { battles: [], wells: [] }, { sim, spawn, onStep, onReset: (id) => made.garden?.onReset(id), onRewind: () => made.garden?.rewind() });
    const gates = new GateController(sim, { swing: true, extraSolids: () => [...barred.solids(), ...(made.garden?.solids() ?? Object.values(setup.doorSolids).flat())] });
    barred.composeWith(() => gates.refresh());
    const player = components.createPlayer(sim, level) as Player;
    components.spawnEnemies(sim, level);
    prepareNav(sim.physics);
    // (`placed`: main.ts has nobody to tell while the garden is being made, and its page never came up when it was told)
    const garden = (made.garden = createGardenGroupsBattle({ sim, setup, battles, spawn, wonSeasons: g - 1, placed: () => { if (!made.garden) throw new Error('placed, while the garden is being made'); } }));
    barred.restore();
    /** `skip`: he presses jump in this step */
    const step = (skip = false): void => {
      const i = emptyInput(), p = player.pos, f = forwardFromYaw(0);
      i.cameraPos = { x: p.x - f.x * 4, y: p.y + 2.2, z: p.z - f.z * 4 };
      i.aimDir = { ...f };
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      i.pressed.jump = i.down.jump = skip;
      if (garden.stepEntrance(i, FIXED_DT).still) return;
      player.health.invuln = 1;
      const si = garden.entrance.filterInput(i);
      sim.step(si, FIXED_DT);
      battles.step(sim.context(si, FIXED_DT));
      gates.step();
      barred.step();
    };
    return { setup, sim, player, garden, battles, step, called };
  }
  type Page = ReturnType<typeof page>;

  /** The scene from its first step on, skipped `skipAt` s into it. What stood open with nobody there, and who was called and is not in the fight. */
  function scene(p: Page, g: Season, skipAt = Infinity): string[] {
    const { sim, garden, setup: { stage } } = p, bad: string[] = [];
    for (let n = 0; !garden.entrance.active && n < 20 / FIXED_DT; n++) p.step();
    expect(garden.entrance.active, 'its scene begins').toBe(true);
    const until = garden.entrance.current!.duration;
    if (skipAt < Infinity) garden.entrance.seen.add(garden.entrance.current!.id); // (only a scene he knows can be skipped)
    for (let n = 0; garden.entrance.active && n < 20 / FIXED_DT; n++) {
      const t = garden.entrance.progress * until;
      for (const d of SEASONS) if (garden.doorState(d) === true) {
        const { inside, out, yaw } = stage.doors[d], f = forwardFromYaw(yaw);
        // (in the room, in the gate, or come out of it and before it: winter's two stand 11 m off)
        const there = sim.actors.some((a) => {
          const k = (a.pos.x - inside.x) * f.x + (a.pos.z - inside.z) * f.z, l = Math.abs((a.pos.x - inside.x) * f.z - (a.pos.z - inside.z) * f.x);
          return a.faction === 'enemy' && a.hp() > 0 && k > -4 && k < (out.x - inside.x) * f.x + (out.z - inside.z) * f.z + 12 && l < 8;
        });
        if (!there) bad.push(`${t.toFixed(1)} s: ${NAMES[d]}'s gate stands open with nobody there`);
      }
      p.step(t >= skipAt && n % 2 === 0);
    }
    expect(garden.entrance.active, 'its scene ends').toBe(false);
    for (let n = 0; n < 2; n++) p.step();
    const lost = [...p.called].filter((id) => !sim.actors.some((a) => a.id === id));
    if (lost.length) bad.push(`called with the scene and not in the fight: ${lost.join(', ')}`);
    p.called.clear();
    return [...new Set(bad)];
  }

  for (const g of SEASONS) it(`${NAMES[g]}: no gate stands open in its scene with nobody there, and whoever is called comes: seen, skipped early and late, and after a death`, T, () => {
    const all: Record<string, string[]> = {};
    const p = page(g);
    all.seen = scene(p, g);
    p.battles.rewind();
    p.player.teleport({ ...p.sim.level.spawns.player }, p.sim.context(emptyInput(), FIXED_DT), 0);
    // (the level's own come back as a death brings them: the keepers of the seasons to come)
    const gone = p.sim.level.spawns.enemies.filter((e) => !p.sim.actors.some((a) => a.id === e.id));
    components.spawnSome(p.sim, p.sim.level, gone);
    p.garden.settle();
    all['after a death'] = scene(p, g);
    for (const at of [0.9, 3.8]) all[`skipped at ${at} s`] = scene(page(g), g, at);
    expect(all).toEqual({ seen: [], 'after a death': [], 'skipped at 0.9 s': [], 'skipped at 3.8 s': [] });
  });

  // (the user, 2026-12-27: the eight are to be seen in the gate. The captain: in every way in, also at 20 pictures a second; his two guards on the tower from its first picture on, and the knight from the chest up at least)
  const EIGHT = [3090, 3091, 3092, 3093, 3279, 3280, 3281, 3282], TOWER = [3110, 3222, 3223];
  /** Summer's scene through the game's own lens, `every` steps from one picture to the next. */
  function pictures(p: Page, every: number): string[] {
    const { sim, garden } = p, ph = sim.physics, bad = new Set<string>(), cam = { position: { ...p.player.pos }, target: { ...p.player.pos }, yaw: 0, fov: 60 };
    const sees = (q: { x: number; y: number; z: number }): boolean => {
      const c = cam.position, f = { x: cam.target.x - c.x, y: cam.target.y - c.y, z: cam.target.z - c.z }, l = Math.hypot(f.x, f.y, f.z), h = Math.hypot(f.x, f.z);
      const d = { x: q.x - c.x, y: q.y - c.y, z: q.z - c.z }, deep = (d.x * f.x + d.y * f.y + d.z * f.z) / l, side = (d.x * f.z - d.z * f.x) / h, high = (d.y * h - ((d.x * f.x + d.z * f.z) / h) * f.y) / l, t = Math.tan((cam.fov * Math.PI) / 360);
      return deep > 0.1 && Math.abs(high) < deep * t && Math.abs(side) < (deep * t * 16) / 9 && !ph.raycast(c, q);
    };
    const man = (id: number) => sim.actors.find((a) => a.id === id && a.hp() > 0);
    /** is he seen from `low` m over his feet up? */
    const whole = (id: number, low: number, high: number): boolean => { const a = man(id); return !!a && [0, 0.5, 1].every((u) => sees({ x: a.pos.x, y: a.pos.y + low + (high - low) * u, z: a.pos.z })); };
    for (let n = 0; !garden.entrance.active && n < 20 / FIXED_DT; n++) p.step();
    const { duration, shots } = garden.entrance.current!;
    expect(shots?.length, 'the gate has its shot').toBe(4);
    let gate = 0;
    for (let n = 0; garden.entrance.active && n < 20 / FIXED_DT; n++, p.step()) {
      const t = garden.entrance.progress * duration, sh = shots!.findIndex((q) => t < q.until - 1e-9);
      for (const id of TOWER) {
        const a = man(id);
        if (!a) bad.add(`shot ${sh + 1}: ${id} is not on the tower`);
        else if (Math.abs(a.pos.y - ph.groundHeight(a.pos.x, a.pos.z, a.pos.y + 0.5).y) > 0.02) bad.add(`shot ${sh + 1}: ${id}'s feet are not on the stone`);
      }
      if (n % every) continue;
      garden.entrance.applyCamera(cam, ph, sim.level.bounds);
      if (sh === 0) { for (const id of [3222, 3223]) if (!whole(id, 1.1, 1.7)) bad.add(`shot 1: guard ${id} is not seen`); }
      if ((sh === 1 || sh === 2) && !whole(3110, 0.5, 1.95)) bad.add(`shot ${sh + 1}: the knight is hidden above the knee`);
      if (sh === 3 && garden.doorState(2) === true) {
        gate++;
        const n8 = EIGHT.filter((id) => whole(id, 0.9, 1.7)).length;
        if (n8 < 8 && t > 5) bad.add(`the gate's shot, ${t.toFixed(2)} s: ${n8} of the eight are seen`);
        if (!EIGHT.some((id) => whole(id, 0.9, 1.7))) bad.add(`the gate's shot, ${t.toFixed(2)} s: the gate is open and none of the eight is seen`);
      }
    }
    expect(gate * every * FIXED_DT, 's the gate is seen open').toBeGreaterThan(2);
    return [...bad];
  }

  it("summer: the guards on the tower from its first picture on, the knight never behind the battlement, all eight in the gate's shot: at 60 and at 20 pictures a second, and after a death", T, () => {
    const all: Record<string, string[]> = { '20 pictures a second': pictures(page(2), 3) };
    const p = page(2);
    all['60 pictures a second'] = pictures(p, 1);
    p.battles.rewind();
    p.player.teleport({ ...p.sim.level.spawns.player }, p.sim.context(emptyInput(), FIXED_DT), 0);
    components.spawnSome(p.sim, p.sim.level, p.sim.level.spawns.enemies.filter((e) => !p.sim.actors.some((a) => a.id === e.id)));
    p.garden.settle();
    all['after a death'] = pictures(p, 1);
    expect(all).toEqual({ '20 pictures a second': [], '60 pictures a second': [], 'after a death': [] });
  });

  // (the user, 2026-12-28, on autumn's pagoda being shut in spring and summer: "no reason for the pagoda to have this state ever". The shutters hid the Lady too, who waited on its balcony)
  it('the pagoda stands open in every season, with the garden won and after a death, and the Lady is nowhere to be seen before autumn', T, () => {
    const all: Record<string, string[]> = {}, [px, pz] = P.pagoda;
    const look = (p: Page, before: boolean): string[] => {
      const ph = p.sim.physics, y = P.floor + palaceLift(p.sim.level), bad: string[] = [];
      const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => ({ min: { x: px + x0, y: y + y0, z: pz + z0 }, max: { x: px + x1, y: y + y1, z: pz + z1 } });
      if (!ph.isFree(box(5.2, 0.2, 1.7, 7, 2.2, 3.4))) bad.push('its door is shut');
      for (const [n, b] of [['east', box(9.2, 5.8, -3, 9.8, 9, 3)], ['west', box(-9.8, 5.8, -3, -9.2, 9, 3)], ['north', box(-3, 5.8, 7.8, 3, 9, 8.4)], ['south', box(-3, 5.8, -8.4, 3, 9, -7.8)]] as const) if (!ph.isFree(b)) bad.push(`its balcony is shut to the ${n}`);
      const she = p.sim.actors.find((a) => a.id === 3084);
      if (before) {
        if (!she) bad.push('the Lady is not in the garden at all');
        else for (const [x, z, h] of [[7, 5, 6.3], [-2, 0, 6.3], [2.5, 0.5, 1.6], [15, 14, 1.6], [41.5, 31.5, 1.6]]) if (ph.lineOfSight({ x: px + x, y: y + h, z: pz + z }, { x: she.pos.x, y: she.pos.y + 1.4, z: she.pos.z })) bad.push(`the Lady is seen from (${x}, ${z})`);
      }
      if (before && she) { const { x, z } = p.setup.stage.doors[3].inside; if (Math.hypot(she.pos.x - x, she.pos.z - z) > 0.6) bad.push("the Lady is not behind autumn's gate"); }
      // (her class fights by the place she was made at: moved behind the gate, she did not cast once in 90 s)
      const post = (she as unknown as { post?: { x: number; y: number; z: number } } | undefined)?.post;
      if (she && !(post && Math.abs(post.x - px - 8.7) < 0.1 && Math.abs(post.z - pz - 7.3) < 0.1 && post.y > y + 4)) bad.push("the Lady's post is not the pagoda's balcony");
      return bad;
    };
    for (const g of [1, 2, 3, 4, 5] as const) {
      const p = page(g as Season), n = g === 5 ? 'won' : NAMES[g];
      all[n] = look(p, g < 3);
      for (let k = 0; k < 2 / FIXED_DT; k++) p.step();
      all[`${n}, begun`] = look(p, g < 3);
      p.battles.rewind();
      p.garden.settle();
      all[`${n}, after a death`] = look(p, g < 3);
    }
    expect(Object.fromEntries(Object.entries(all).filter(([, bad]) => bad.length))).toEqual({});
  });
});
