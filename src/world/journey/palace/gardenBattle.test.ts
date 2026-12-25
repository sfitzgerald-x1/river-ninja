// THE GARDEN's FORMER BATTLE, THE LEVEL's SIDE (`gardenBattle.ts`), seed 1, the finished level. The four groups that fight now are `gardenGroups.ts`, and
// `gardenGroups.test.ts` asks for them: WHAT ONLY THE OLD ORDER OF THE FIGHT NEEDS IS SKIPPED HERE (the acts, the berserker's company).
// What stays holds for the garden itself or for a list the game still reads: the berserker's leap out of his niche, the entrance shrine's peace, the pagoda as a passage, the ronin's bridge, the
// sorceress's way down from the balcony, the places at the lake, and real reds who stand on the garden's walls as their sign and land where the plan says.
import { PAGODA } from './courtPagoda';
import { DOOR_PARTS } from './gardenDoors';
import { beforeAll, describe, expect, it } from 'vitest';
import { barredGateProblems } from '../../../core/barredGates';
import { BODY_SIZE, FIXED_DT, type InputState, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { BERSERKER } from '../../../mechanics/berserker';
import { createCombatKit } from '../../../mechanics/combat';
import { NinjaActor } from '../../../mechanics/enemies';
import { Battles, GARDEN, gardenProblems, type Member } from '../../../mechanics/enemies/battle';
import { WALL_WAVE, WallWave } from '../../../mechanics/enemies/wallWave';
import { battleProblems, onGround } from '../../../mechanics/shared/battle';
import { inShrineQuiet } from '../../../mechanics/shared/shrineQuiet';
import { SORCERER } from '../../../mechanics/sorcerer/spells';
import { GARDEN_WISP } from '../../../mechanics/wisp/battleWisp';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { GARDEN_BATTLE_GROUP, GARDEN_BATTLE_ON, GARDEN_PEOPLE as W, type GardenActs, gardenStage, placeGardenBattle, type GardenStage } from './gardenBattle';
import { GARDEN_PLAN as P } from './gardenPlan';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000, MAN = BODY_SIZE.ninja;
const show = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const body = (p: Vec3, r: number = MAN.radius, h: number = MAN.height) => box3(p.x - r, p.y + 0.05, p.z - r, p.x + r, p.y + h, p.z + r);

describe("the garden's battle on the finished level (seed 1)", () => {
  let built: Level, up: number;
  const fought = (acts: GardenActs): Level => {
    // (THE PAGODA OPEN, as in autumn: this battle knows nothing of its door and shutters)
    const L: Level = { ...built, solids: built.solids.filter((s) => s.tag !== PAGODA.door.tag && s.tag !== PAGODA.shutter.tag), spawns: { ...built.spawns, enemies: [...built.spawns.enemies] } };
    placeGardenBattle(L, acts);
    return L;
  };
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { built = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    up = palaceLift(built);
  }, T);

  it('ships switched off, and a level without it has no stage', () => {
    expect(GARDEN_BATTLE_ON.acts).toBe(0);
    expect(gardenStage(built)).toBeNull();
  });
  // SKIPPED, THE OLD ORDER OF THE FIGHT: one ground for all acts, with the avenue and the berserker's house, which are gone. `gardenGroups.test.ts` asks the same two checks
  // and the gate of the new battle
  describe.skip('the old acts', () => { for (const acts of [2, 3, 4] as const) it(`in ${acts} acts the level check, the runner and the temple's gate have nothing to report`, () => {
    const L = fought(acts), b = L.battles!.find((q) => q.groupId === GARDEN_BATTLE_GROUP)!;
    expect(battleProblems(L)).toEqual([]);
    expect(gardenProblems(b)).toEqual([]);
    const gate = L.barredGates!.find((g) => g.id === 4)!;
    expect(gate.only).toEqual(b.acts!.flatMap((a) => (a.keeper === undefined ? [] : [a.keeper])));
    expect(barredGateProblems({ ...L, barredGates: [gate] })).toEqual([]);
    // (the page's numbers: three on the tower, a wave of four, the berserker's seven, the ronin's four, two and one)
    expect([W.tower.length, W.wave1.length, W.bandits.length, 1, W.walk.length]).toEqual([GARDEN.towerArchers, GARDEN.act1WaveSize, GARDEN.act2.bandits, GARDEN.act2.lieutenants, GARDEN.act2.archers]);
    expect([W.wave3.reds.length, W.wave3.whites.length]).toEqual([GARDEN.act3.reds, GARDEN.act3.whites]);
    expect([W.wave4.reds.length, W.wave4.whites.length]).toEqual([GARDEN.act4.reds, GARDEN.act4.whites]);
    expect(L.spawns.enemies.filter((e) => e.groupId === GARDEN_BATTLE_GROUP).map((e) => e.id).sort()).toEqual([...(acts > 2 ? [W.ronin] : []), W.berserker, ...(acts > 3 ? [W.sorceress] : []), ...W.tower]);
    const S = gardenStage(L)!, all = [...b.waves!.flatMap((w) => w.ids), ...b.acts!.flatMap((a) => a.company ?? [])];
    expect(all.filter((id) => !S.classOf(id))).toEqual([]);
    // (nobody else on the level has one of their ids, and the level it was built from is untouched)
    expect(new Set([...all, ...L.spawns.enemies.map((e) => e.id)]).size).toBe(all.length + L.spawns.enemies.length);
    expect([built.battles?.some((q) => q.groupId === GARDEN_BATTLE_GROUP) ?? false, built.spawns.enemies.some((e) => e.id === W.sorceress)]).toEqual([false, true]);
    // THE CONTROL: one of the wave named twice is reported
    expect(gardenProblems({ ...b, waves: [{ ids: [W.wave1[0], W.wave1[0], W.wave1[1], W.wave1[2]] }, ...b.waves!.slice(1)] })).not.toEqual([]);
  }); });

  it("the entrance shrine's peace is the passage he comes in through and the landing, his jumps with it, and neither the steps down nor anywhere else in the garden", () => {
    const L = fought(3), c = L.checkpoints.find((q) => q.id === 23)!, H = P.terrace, D = H.down, top = H.top + up, foot = P.floor + up;
    const quiet = (x: number, y: number, z: number) => inShrineQuiet(L, { x, y, z }, 0.001);
    expect(c.quiet?.length).toBe(2);
    expect([quiet(c.pos.x, c.pos.y, c.pos.z), quiet(c.pos.x, c.pos.y + 4.5, c.pos.z)], 'at the shrine, and jumping there').toEqual([true, true]);
    // (2 m to spare on every side of where he kneels, the Mechanics Lead)
    for (const dx of [-2, 0, 2]) for (const dz of [-2, 0, 2]) expect(quiet(c.pos.x + dx, c.pos.y, c.pos.z + dz), `${dx}, ${dz} m from the shrine`).toBe(true);
    // (the passage from the garden's south edge on: before it lies gate 3's bar, and in the lane a fight may still be on)
    for (const q of [{ ...H.passage, z0: P.bounds.z0 }, H.quiet]) for (const x of [q.x0 + 0.2, q.x1 - 0.2]) for (const z of [q.z0 + 0.2, q.z1 - 0.2]) for (const y of [foot, top, top + 4]) expect(quiet(x, y, z), `${x}, ${y}, ${z}`).toBe(true);
    // THE STEPS ARE NOT OF IT, from the first tread on: round a fight's ground runs a strip in which he is still pressed, and that may not reach into a shrine's quiet
    for (const x of [D.x0 + 0.2, (D.x0 + D.x1) / 2, D.x1 - 0.2]) for (const z of [D.z0 + 0.3, D.z1 - 0.2]) for (const y of [foot, top]) expect(quiet(x, y, z), `on the steps at ${x}, ${y}, ${z}`).toBe(false);
    // (one step off the last tread, beside the landing on either side, in the lane before the passage, and 14 m off in the open, where every class's circle used to reach)
    for (const [x, z] of [[(D.x0 + D.x1) / 2, D.z1 + 0.3], [H.quiet.x1 + 0.3, H.floor.z1 - 1], [H.floor.x0 - 0.3, H.floor.z1 - 1], [(H.up.x0 + H.up.x1) / 2, H.up.z0 - 0.5], [c.pos.x, c.pos.z + 14]]) expect(quiet(x, foot, z), `${x}, ${z}`).toBe(false);
    // no other shrine names one, and a ground that runs on over the landing is reported (that the four groups' own ground keeps off it: `gardenGroups.test.ts`)
    expect(L.checkpoints.filter((q) => q.quiet).map((q) => q.id)).toEqual([23]);
    const b = L.battles!.find((q) => q.groupId === GARDEN_BATTLE_GROUP)!, F = H.floor;
    const intrudes = (q: Level) => battleProblems(q).filter((m) => m.includes('quiet of shrine 23')).length;
    expect(intrudes({ ...L, battles: [{ ...b, ground: [...b.ground!, box3(F.x0, foot, F.z0, F.x1, top + 3, F.z1)] }] })).toBeGreaterThan(0);
  });

  // THE PAGODA: a passage inside, and its tower ground while an archer lives (the Mechanics Lead). The real player, the runner and nobody who does anything
  const TOWER = { x: P.pagoda[0], z: P.pagoda[1] };
  const visit = (from: [number, number, number]) => {
    const L = fought(2), M: Level = { ...L, spawns: { ...L.spawns, player: { x: TOWER.x + from[0], y: P.floor + up + from[1], z: TOWER.z + from[2] }, enemies: L.spawns.enemies.filter((e) => e.groupId === GARDEN_BATTLE_GROUP) } };
    const battles = new Battles(M), sim = new Sim(M), p = components.createPlayer(sim, M);
    components.spawnSome(sim, M, M.spawns.enemies);
    for (const a of sim.actors) if (a.id !== p.id) a.update = () => {};
    /** the tower's three archers fall (once the battle is on: who falls before it begins is missed, and it starts over) */
    const fell = () => { for (const a of sim.actors) if ((W.tower as readonly number[]).includes(a.id)) a.receiveHit({ attackerId: p.id, kind: 'assassination', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: a.pos, heavy: true }, sim.context(emptyInput(), FIXED_DT)); };
    let within = 0;
    const step = (i: InputState) => {
      sim.step(i, FIXED_DT);
      battles.step(sim.context(i, FIXED_DT));
      if (Math.abs(p.pos.x - TOWER.x) < 5.92 && Math.abs(p.pos.z - TOWER.z) < 4.854 && p.pos.y < 71.5 + up) within += FIXED_DT;
    };
    const out = () => battles.reports().find((r) => r.groupId === GARDEN_BATTLE_GROUP)!.outside;
    const walk = (way: readonly (readonly [number, number])[], sprint: boolean) => {
      for (const [dx, dz] of way) {
        let n = 0;
        for (; n < 1200 && Math.hypot(p.pos.x - TOWER.x - dx, p.pos.z - TOWER.z - dz) > 0.4; n++) {
          const i = looking(p.pos, yawOf({ x: TOWER.x + dx - p.pos.x, y: 0, z: TOWER.z + dz - p.pos.z }));
          i.move = { x: 0, y: 1 }; i.down.forward = true; if (sprint) i.down.sprint = true;
          step(i);
        }
        expect(n, `held at ${show(p.pos)} before (${dx}, ${dz})`).toBeLessThan(1200);
      }
    };
    const wait = (s: number) => { for (let n = Math.round(s / FIXED_DT); n > 0; n--) step(looking(p.pos, 0)); };
    /** the battle is on: without that nothing here would count, and every "costs nothing" would be true */
    const on = () => expect(battles.reports().find((r) => r.groupId === GARDEN_BATTLE_GROUP)!.state).toBe('fighting');
    return { p, step, out, walk, wait, on, fell, within: () => within };
  };
  const UP = [[7.1, 2.67], [-4, 2.67], [-4, 0], [3.9, -2.3], [7.3, -2.3]] as const, DOWN = [[3.9, -2.3], [-4, 0], [-4, 2.67], [7.1, 2.67], [10.5, 2.67]] as const;
  for (const sprint of [false, true]) it(`through the door, up to the archers and back again ${sprint ? 'at a sprint' : 'at a run'} costs him nothing of the ten seconds`, () => {
    const v = visit([11, 0.05, 2.67]);
    v.wait(0.2);
    v.on();
    v.walk(UP, sprint);
    expect(v.p.pos.y, 'he is on the balcony').toBeGreaterThan(P.floor + up + 4.6);
    v.wait(3);
    expect(v.out(), 'up, and 3 s beside the archers').toBeLessThan(0.05);
    v.walk(DOWN, sprint);
    expect(v.out(), 'and down again').toBeLessThan(0.05);
    // THE CONTROL: he was in there each time, and a longer stay is counted
    expect(v.within(), 's inside on both ways').toBeGreaterThan(0.8);
    v.walk([[7.1, 2.67], [4.6, 2.67]], sprint);
    v.wait(4);
    expect(v.out(), 'and staying is not free').toBeGreaterThan(1);
  }, T);
  it('six seconds in the lower room cost three and a half; on the floor under the balcony nothing; on the balcony, its archers dead, every second counts', () => {
    // (the battle begins on its ground: he comes in from outside, and his seconds inside are counted here as the runner has to count them)
    const inside = visit([11, 0.05, 2.67]);
    inside.wait(0.5);
    inside.on();
    inside.walk([[4.6, 2.67], [4.6, -2], [0, -2]], true);
    const been = inside.within();
    expect(been).toBeGreaterThan(0.3);
    expect(inside.out(), 'the first 2.5 s are free').toBeLessThan(0.05);
    inside.wait(6 - been);
    expect(inside.out()).toBeGreaterThan(3.3);
    expect(inside.out()).toBeLessThan(3.7);
    for (const dead of [false, true]) {
      const under = visit([7.7, 0.05, -4]);
      under.wait(0.5);
      under.on();
      if (dead) under.fell();
      under.wait(5);
      under.on();
      expect(under.out(), `under the balcony, archers ${dead ? 'dead' : 'alive'}`).toBeLessThan(0.05);
    }
    // (he comes in over the floor, and the archers fall while he fights: the battle has begun)
    const over = visit([11, 0.05, 2.67]);
    over.wait(0.5);
    over.on();
    over.fell();
    over.walk(UP, true);
    const at = over.out();
    over.wait(4);
    expect(over.out() - at).toBeGreaterThan(3.8);
  }, T);

  /** the level with the berserker's leaves taken out, or standing */
  const world = (L: Level, S: GardenStage, open: boolean) => new PhysicsWorld(open ? { ...L, solids: L.solids.filter((s) => s.tag !== S.gate.tag) } : L);
  // SKIPPED, THE OLD ORDER OF THE FIGHT: the berserker's company and his walk with its two archers. Who comes with him now, from where and on what floor, asks
  // `gardenGroups.test.ts`
  describe.skip("the berserker's old company", () => {
  it('everybody of the company stands free on a floor at both ends of his way, and 1.2 m from the next one', () => {
    const L = fought(3), S = gardenStage(L)!, ph = world(L, S, true), who = S.arrivals[2]!;
    const [, ...rest] = [0, ...who.flatMap((a) => [{ id: a.id, p: a.from }, { id: a.id, p: a.to }, { id: a.id, p: a.out }]), ...S.warps.map((p) => ({ id: W.sorcerer as number, p })), { id: W.berserker as number, p: S.entrances[2]!.to }] as { id: number; p: Vec3 }[];
    const bad = rest.filter(({ p }) => Math.abs(ph.groundHeight(p.x, p.z, p.y + 0.4).y - p.y) > 0.1 || !ph.isFree(body(p))).map(({ id, p }) => `${id} ${show(p)} ground ${ph.groundHeight(p.x, p.z, p.y + 0.4).y.toFixed(2)}`);
    expect(bad).toEqual([]);
    const lands = [...who.map((a) => a.to), S.entrances[2]!.to];
    for (const [i, a] of lands.entries()) for (const c of lands.slice(i + 1)) expect(Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z), `${show(a)} and ${show(c)}`).toBeGreaterThan(1.2);
  });
  it('his people walk straight out through the open gate, and with its leaves shut nobody does', () => {
    const L = fought(2), S = gardenStage(L)!, foot = S.arrivals[2]!.filter((a) => a.class !== 'archer');
    expect(foot.length).toBe(5);
    const free = (ph: PhysicsWorld) => foot.map((a) => Array.from({ length: 101 }, (_, k) => k / 100).every((u) => ph.isFree(body({ x: a.from.x + (a.to.x - a.from.x) * u, y: a.from.y, z: a.from.z + (a.to.z - a.from.z) * u }))));
    expect(free(world(L, S, true))).toEqual(foot.map(() => true));
    expect(free(world(L, S, false))).toEqual(foot.map(() => false));
  });
  });

  const looking = (p: Vec3, yaw: number): InputState => {
    const i = emptyInput(), pitch = 0.1;
    i.cameraYaw = yaw; i.cameraPitch = pitch;
    i.cameraPos = { x: p.x - 4 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 4 * Math.cos(yaw) };
    i.aimDir = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
    i.fovY = Math.PI / 3; i.aspect = 16 / 9;
    return i;
  };
  const mid = (): Vec3 => ({ x: (P.open.x0 + P.open.x1) / 2, y: P.floor + up, z: (P.open.z0 + P.open.z1) / 2 });
  it('the berserker leaps out of his niche over the gate, through nothing, and stands on the ground before it at the end', () => {
    // (THE PLAN's PLACES, not the old battle's: only he himself is taken from that one. The new battle's rows ask for both ends of his leap, not for the leap)
    const N = P.berserkerGate, from: Vec3 = { x: N.walk.stand[0], y: N.walk.top + up, z: N.walk.stand[1] }, to: Vec3 = { x: N.lands[0], y: P.floor + up, z: N.lands[1] };
    const leap = (more: Level['solids']) => {
      const L = fought(2), M: Level = { ...L, solids: [...L.solids.filter((s) => s.tag !== DOOR_PARTS.shutter), ...more], spawns: { ...L.spawns, player: mid(), enemies: L.spawns.enemies.filter((e) => e.id === W.berserker) } };
      const sim = new Sim(M), p = components.createPlayer(sim, M), i = looking(p.pos, yawOf({ x: 1, y: 0, z: 0 }));
      components.spawnSome(sim, M, M.spawns.enemies);
      const him = sim.actors.find((a) => a.id === W.berserker) as Member, secs = him.enter!(sim.context(i, FIXED_DT), from, to), hit: string[] = [];
      let top = -Infinity;
      for (let n = 0; n < secs / FIXED_DT; n++) {
        sim.step(i, FIXED_DT);
        top = Math.max(top, him.pos.y);
        if (!sim.physics.isFree(body({ ...him.pos, y: him.pos.y + 0.05 }, BERSERKER.radius, BERSERKER.height - 0.1))) hit.push(show(him.pos));
      }
      return { secs, hit, top, end: { ...him.pos }, off: Math.hypot(him.pos.x - to.x, him.pos.y - to.y, him.pos.z - to.z) };
    };
    const got = leap([]);
    expect(got.secs).toBeGreaterThan(1);
    expect(got.hit).toEqual([]);
    expect(got.top, 'he leaps from the niche').toBeGreaterThan(from.y);
    expect(got.off, show(got.end)).toBeLessThan(0.6);
    // THE CONTROL: a wall across his way, higher than he leaps, is run into or keeps him from his place
    const x = (from.x + to.x) / 2, stopped = leap([{ id: 990_001, box: box3(x - 0.5, P.floor + up, N.z - 6, x + 0.5, from.y + 12, N.z + 6), material: 'stone', tag: 'control' }]);
    expect(stopped.hit.length > 0 || stopped.off > 0.6, 'a wall across his way').toBe(true);
  }, T);
  it('the ronin walks up onto the crown of his bridge, over nothing but its boards, and draws there', () => {
    const L = fought(3), S = gardenStage(L)!, E = S.entrances[3]!, M: Level = { ...L, spawns: { ...L.spawns, player: mid(), enemies: L.spawns.enemies.filter((e) => e.id === W.ronin) } };
    const sim = new Sim(M), p = components.createPlayer(sim, M), i = looking(p.pos, yawOf({ x: -1, y: 0, z: 0 }));
    components.spawnSome(sim, M, M.spawns.enemies);
    expect(E.to.y, 'to the crown').toBeGreaterThan(P.floor + up + P.bridge.crown - 0.15);
    const him = sim.actors.find((a) => a.id === W.ronin) as Member, secs = him.enter!(sim.context(i, FIXED_DT), E.from, E.to), off: string[] = [];
    expect(secs).toBeGreaterThan(1.9);
    expect(Math.hypot(him.pos.x - E.from.x, him.pos.y - E.from.y, him.pos.z - E.from.z), `he begins at ${show(him.pos)}`).toBeLessThan(0.1);
    for (let n = 0; n < secs / FIXED_DT; n++) {
      sim.step(i, FIXED_DT);
      const g = sim.physics.groundHeight(him.pos.x, him.pos.z, him.pos.y + 0.3);
      if (Math.abs(him.pos.y - g.y) > 0.35 || him.pos.y < E.from.y - 0.3) off.push(show(him.pos));
    }
    expect(off).toEqual([]);
    expect(Math.hypot(him.pos.x - E.to.x, him.pos.y - E.to.y, him.pos.z - E.to.z), show(him.pos)).toBeLessThan(0.5);
  }, T);
  it('the Sorceress comes down from the balcony to the open ground before the pagoda, through nothing, and stands there', () => {
    const L = fought(4), S = gardenStage(L)!, E = S.entrances[4]!, M: Level = { ...L, spawns: { ...L.spawns, player: mid(), enemies: L.spawns.enemies.filter((e) => e.id === W.sorceress) } };
    const sim = new Sim(M), p = components.createPlayer(sim, M), i = looking(p.pos, yawOf({ x: -1, y: 0, z: 0 }));
    components.spawnSome(sim, M, M.spawns.enemies);
    const her = sim.actors.find((a) => a.id === W.sorceress) as Member, hit: string[] = [];
    expect([M.spawns.enemies[0].class, E.from.y - E.to.y > 4]).toEqual(['sorceress', true]);
    const secs = her.enter!(sim.context(i, FIXED_DT), E.from, E.to);
    expect(secs).toBeGreaterThan(1);
    for (let n = 0; n < secs / FIXED_DT; n++) {
      sim.step(i, FIXED_DT);
      if (!sim.physics.isFree(body(her.pos, 0.25, 1.4))) hit.push(show(her.pos));
    }
    expect(hit).toEqual([]);
    expect(Math.hypot(her.pos.x - E.to.x, her.pos.z - E.to.z), show(her.pos)).toBeLessThan(0.6);
    // (she hovers as her class does)
    expect(Math.abs(her.pos.y - E.to.y - SORCERER.height), show(her.pos)).toBeLessThan(0.1);
  }, T);
  it('until her act the Sorceress stays up on the balcony, whatever he does below, and nothing hurts her there', () => {
    const L = fought(4), M: Level = { ...L, spawns: { ...L.spawns, player: mid(), enemies: L.spawns.enemies.filter((e) => e.groupId === GARDEN_BATTLE_GROUP) } };
    expect(M.spawns.enemies.find((e) => e.id === W.sorceress)!.fightAt).toEqual(gardenStage(L)!.entrances[4]!.to);
    expect(built.spawns.enemies.find((e) => e.id === W.sorceress)!.fightAt, 'the level it was built from is untouched').toBeUndefined();
    const battles = new Battles(M), sim = new Sim(M), p = components.createPlayer(sim, M);
    components.spawnSome(sim, M, M.spawns.enemies);
    const her = sim.actors.find((a) => a.id === W.sorceress) as Member, i = looking(p.pos, yawOf({ x: -1, y: 0, z: 0 })), whole = her.hp!();
    let low = Infinity;
    for (let n = 0; n < 10 / FIXED_DT; n++) {
      p.heal?.(p.maxHp());
      sim.step(i, FIXED_DT);
      battles.step(sim.context(i, FIXED_DT));
      low = Math.min(low, her.pos.y);
      if (n % 60 === 30) her.receiveHit({ attackerId: p.id, kind: 'swipe', damage: 50, knockback: { x: 0, y: 0, z: 0 }, pos: her.pos, heavy: false }, sim.context(i, FIXED_DT));
    }
    expect(battles.reports().find((r) => r.groupId === GARDEN_BATTLE_GROUP)!.state).toBe('fighting');
    expect(low, 'her lowest').toBeGreaterThan(83.5);
    expect(her.hp!()).toBe(whole);
  }, T);
  it("act 4's four places for wisps lie at the lake's edge, on ground of the battle, free, and 5 m apart", () => {
    const L = fought(4), S = gardenStage(L)!, ph = new PhysicsWorld(L), b = L.battles!.find((q) => q.groupId === GARDEN_BATTLE_GROUP)!;
    expect(S.wisps.length).toBeGreaterThanOrEqual(GARDEN_WISP.initialCount);
    for (const [k, q] of S.wisps.entries()) {
      expect(ph.isFree(body(q, 0.4, 1.8)), show(q)).toBe(true);
      expect(onGround(b.ground!, q.x, q.z), show(q)).toBe(true);
      expect(Math.abs(q.y - P.floor - up), show(q)).toBeLessThan(1.2);
      for (const c of S.wisps.slice(k + 1)) expect(Math.hypot(q.x - c.x, q.z - c.z), `${show(q)} and ${show(c)}`).toBeGreaterThanOrEqual(GARDEN_WISP.spotGap);
    }
    expect(gardenStage(fought(3))!.wisps).toEqual([]);
  });
  // (in the north of the open ground's middle one place lies on the temple's wall and one on the west wall)
  for (const [name, yaw] of [["the temple's wall and the west wall", 0], ['the south wall', Math.PI]] as const) it(`a wave stands on ${name} as its sign, whatever sheds up there, and lands where the plan says`, () => {
    const L = fought(2), S = gardenStage(L)!, M: Level = { ...L, spawns: { ...L.spawns, player: mid(), enemies: [] } };
    const sim = new Sim(M), p = components.createPlayer(sim, M), i = looking(p.pos, yaw), { shuriken } = createCombatKit();
    // (two at a time, as the runner calls them)
    const wave = new WallWave({ groupId: GARDEN_BATTLE_GROUP, ids: W.wave1.slice(0, 2), points: S.descents.map((d) => ({ top: d.top, floor: d.foot, yaw: d.yaw })) }, (s) => new NinjaActor(s, { shuriken }, M));
    // (where he lands is read in the step he lands in: the first one down goes on while the other still comes)
    const landed = new Map<number, Vec3>();
    for (let n = 0; n < 12 / FIXED_DT && wave.state().phase !== 'down'; n++) {
      wave.step(sim.context(i, FIXED_DT));
      sim.step(i, FIXED_DT);
      for (const m of wave.members) if (m.landedAt !== null && !landed.has(m.ninja.id)) landed.set(m.ninja.id, { ...m.ninja.pos });
    }
    expect(wave.state().phase, `${wave.members.length} on the wall`).toBe('down');
    for (const m of wave.members) {
      const stood = m.leftAt! - wave.state().signAt!, fell = m.landedAt! - m.leftAt!;
      expect(stood, `${m.ninja.id} was off the wall after ${stood.toFixed(2)} s`).toBeGreaterThan(WALL_WAVE.signTime - 0.05);
      expect(fell, `${m.ninja.id} on his way down`).toBeLessThan(WALL_WAVE.descentMax + 0.3);
      const q = landed.get(m.ninja.id)!;
      expect(Math.hypot(q.x - m.point.floor.x, q.z - m.point.floor.z), `${m.ninja.id} landed at ${show(q)}, not ${show(m.point.floor)}`).toBeLessThan(0.7);
    }
  }, T);
});
