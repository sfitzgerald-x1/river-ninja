// WHOEVER LINGERS ON THE WAY UP SUMMER's TOWER IS PRESSED, on the finished level (seed 1), in the game's own wiring and main.ts's order of a step: the real player stands on each of its three footholds, strikes nobody and is
// whole again before every step. (Nobody hangs there: one jump from a foothold puts him on the next platform.) From the knight's arrival, or from when another enemy can reach him, there are never 4 s without a warning that can land.
//
// THERE IS NO ROW FOR AN EDGE BESIDE SUMMER's GATE OR SPRING's: the plan has none any more (`GARDEN_PLAN.doors.ledges`, all four lists empty). The last row holds that: the real player finds nothing to hang from there.
// IT ONLY LISTENS: nothing here asks the turn, the squad or a way-finder.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Actor, EnemySpawn, GameEvents, InputState, Level, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { prepareNav } from '../mechanics/enemies';
import type { Player } from '../mechanics/player';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { GARDEN_COMPANY as C, GARDEN_GROUP as G, classOfGroups, placeGardenGroups, seasonOfGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { SCENE_PARTS } from '../world/journey/palace/gardenScenes';
import { palaceLift } from '../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { HeartBattles } from './battles';
import { createGardenGroupsBattle, prepareGardenGroupDoors, type GardenGroupsBattle } from './gardenGroups';
import { GARDEN_SEAL_XZ } from './gardenSeasonSave';
import { components } from './registry';
import { SAVE_VERSION, applySaveToLevel, type RunSave } from './runSave';

const T = 600_000;
/** s he hangs there; s of them at least that have to lie after the arrival, or the row has measured nothing */
const SECS = 65, LEAST = 20;
/** THE BAR: s without a warning */
const MOST = 4;
/** m within which a blade's warning can land; thrown, shot or cast, it can from anywhere */
const BLADE_M = 8;
const FAR_KINDS: ReadonlySet<string> = new Set<GameEvents['enemyTelegraph']['kind']>(['throw', 'shoot', 'fire']);
/** BESIDE HIM: m seen from above, and m of height (a man on the floor below a foothold is 1.7 m under one who hangs over it, a man on the platform 1.9 m above him) */
const BESIDE = 3.5, BESIDE_UP = 2.5;
/** the control: s after the arrival at which everybody is taken out, and s it goes on */
const TAKEN = 2, ALONE = 6;
/** steps after which one who has not got hold again is put back at the place */
const AGAIN = 75;
const KNIGHT: number = C[2].keepers[0];
const HANGS: ReadonlySet<string> = new Set(['ledgeHang', 'shimmy']);
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
const off = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const s1 = (v: number): string => (Number.isFinite(v) ? `${v.toFixed(1)} s` : 'never');
const springWon = (): RunSave => ({
  v: SAVE_VERSION, level: 'journey', seed: 1, shrine: 23, shrines: [23], pose: null, time: 900, kills: 30, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0,
  gardenSeasons: 1,
});
/** the longest stretch without one of `times` between `from` and `to`, both ends included, and when it began */
function longest(times: readonly number[], from: number, to: number): { secs: number; at: number } {
  const marks = [from, ...times.filter((t) => t >= from && t <= to), to];
  return marks.slice(1).reduce((b, t, i) => (t - marks[i] > b.secs ? { secs: t - marks[i], at: marks[i] } : b), { secs: 0, at: from });
}

/** where he takes off, his feet, and which way the edge lies */
interface Place { at: Vec3; yaw: number }

describe("whoever lingers on the way up summer's tower is pressed (seed 1)", () => {
  let built: Level;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { built = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  }, T);

  /** One page of the game, loaded from a save with spring won. (The registry has one combat kit: use a page only until the next is made.) */
  function page() {
    const save = springWon(), level: Level = { ...built, spawns: { ...built.spawns, enemies: structuredClone(built.spawns.enemies) } };
    placeGardenGroups(level);
    // (the garden alone: its people, its battle, its gate)
    level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === G);
    level.battles = level.battles!.filter((b) => b.groupId === G);
    level.barredGates = level.barredGates!.filter((g) => g.id === COURT_GATE.id);
    const lift = palaceLift(level);
    level.spawns.player = { x: P.terrace.view[0], y: P.terrace.top + lift, z: P.terrace.view[1] };
    const setup = prepareGardenGroupDoors(level)!, sim = new Sim(level, { activation: true }), barred = new BarredGates(sim, { opened: save.opened ?? [] });
    const made: { garden: GardenGroupsBattle | null } = { garden: null };
    const spawn = (s: EnemySpawn[]): void => components.spawnSome(sim, level, s);
    const battles = new HeartBattles(level, save, {
      sim, spawn,
      onStep: (out, c) => made.garden?.onStep(out, c),
      onReset: (id) => made.garden?.onReset(id),
      onRewind: () => made.garden?.rewind(),
    });
    applySaveToLevel(level, save);
    const gates = new GateController(sim, { swing: true, extraSolids: () => [...barred.solids(), ...(made.garden?.solids() ?? Object.values(setup.doorSolids).flat())] });
    barred.composeWith(() => gates.refresh());
    const player = components.createPlayer(sim, level) as Player;
    components.spawnEnemies(sim, level);
    prepareNav(sim.physics);
    const garden = (made.garden = createGardenGroupsBattle({ sim, setup, battles, spawn, wonSeasons: 1 }));
    barred.restore();

    const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
    /** `grab`: he is off the edge and jumps at it again, `press` in this step; `soft`: he can be hurt */
    const his: { grab: { yaw: number; press: boolean } | null; soft: boolean } = { grab: null, soft: false };
    /** summer's living, the nearest first */
    const up = (): Actor[] => sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0 && seasonOfGroups(a.id) === 'summer').sort((a, b) => off(a.pos, player.pos) - off(b.pos, player.pos));
    /** HIS PICTURE: he looks at whoever is nearest, and while he jumps, at the edge. The camera stands up to 6 m behind him and is pulled in before a wall, as the game's is */
    const looking = (): InputState => {
      const i = emptyInput(), me = player.pos, q = up()[0]?.pos, eye: Vec3 = { x: me.x, y: me.y + 1.6, z: me.z };
      const yaw = his.grab ? his.grab.yaw : q ? Math.atan2(q.x - me.x, q.z - me.z) : 0, pitch = his.grab || !q ? 0 : Math.atan2(q.y - me.y, Math.max(0.5, flat(q, me)));
      const behind = (m: number): Vec3 => ({ x: me.x - Math.sin(yaw) * m, y: me.y + 1.6 + 0.1 * m, z: me.z - Math.cos(yaw) * m });
      i.cameraYaw = yaw;
      i.cameraPitch = pitch;
      i.cameraPos = behind([6, 5, 4, 3, 2, 1, 0.5].find((m) => sim.physics.lineOfSight(eye, behind(m))) ?? 0);
      i.aimDir = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      // (less than half the stick: with more he would pull himself over the edge)
      if (his.grab) { i.move = { x: 0, y: 0.3 }; i.down.jump = true; i.pressed.jump = his.grab.press; }
      return i;
    };
    /** One fixed step, as main.ts has it. */
    const step = (): void => {
      const raw = looking();
      if (garden.stepEntrance(raw, FIXED_DT).still) return;
      if (his.soft) { player.health.invuln = 0; player.health.hp = player.maxHp(); } else player.health.invuln = 1;
      const si = garden.entrance.filterInput(raw);
      sim.step(si, FIXED_DT);
      battles.step(sim.context(si, FIXED_DT));
      gates.step();
      barred.step();
    };
    const go = (p: Vec3, yaw = 0): void => player.teleport({ ...p }, ctx(), yaw);
    const hangs = (): boolean => { const v = player.view(); return !v.grounded && HANGS.has(v.motorAnim ?? v.anim); };
    const state = () => battles.list().find((b) => b.groupId === G)!.state;
    /** his hands, once before every step: he hangs still, and jumps at the edge again when a blow has thrown him off */
    const holder = (place: Place): (() => void) => {
      let n = 0, jumped = -AGAIN, lost = 0;
      go(place.at, place.yaw);
      return () => {
        n++;
        if (hangs()) { lost = 0; his.grab = null; return; }
        if (++lost % AGAIN === 0) go(place.at, place.yaw);
        const press = player.motor.grounded && n - jumped > 20;
        if (press) jumped = n;
        his.grab = { yaw: place.yaw, press };
      };
    };
    /** he stands still, and is put back when a blow has moved him off */
    const stander = (place: Place): (() => void) => {
      go(place.at, place.yaw);
      return () => { if (player.motor.grounded && off(player.pos, place.at) > 1.2) go(place.at, place.yaw); };
    };
    return { lift, sim, garden, player, his, up, step, go, hangs, state, holder, stander };
  }
  type Page = ReturnType<typeof page>;

  /** on foothold `k`, close before the platform's face: the rim is 2.2 m over it, a jump and a catch */
  function overFoothold(p: Page, k: number): Place {
    const { rect: r, top } = P.tower.footholds[k], { at: [cx, cz], r: R } = P.tower.platforms[k], x = (r.x0 + r.x1) / 2 - cx, z = (r.z0 + r.z1) / 2 - cz, d = Math.hypot(x, z), m = (R + 0.5) / d;
    const at = { x: cx + x * m, y: top + p.lift, z: cz + z * m };
    expect(p.sim.physics.groundHeight(at.x, at.z, at.y + 0.3).y, `foothold ${k + 1} is where the plan has it, ${p.lift} m higher`).toBeCloseTo(at.y, 2);
    return { at: { ...at, y: at.y + 0.02 }, yaw: Math.atan2(-x, -z) };
  }

  /** Summer opens at the seal; he hangs over foothold `k`. `taken`: TAKEN s after the arrival all enemies are taken out, and whoever comes after them. */
  function play(k: number, taken: boolean) {
    const p = page(), { sim, player } = p;
    p.go({ x: GARDEN_SEAL_XZ.x, y: P.floor + p.lift + 0.05, z: GARDEN_SEAL_XZ.z });
    for (let n = 0; n < 60 * 20 && (p.state() !== 'fighting' || p.garden.entrance.active || n < 30); n++) p.step();
    expect([p.state(), p.garden.entrance.active], 'summer is on, and he has control').toEqual(['fighting', false]);
    expect(p.up().some((a) => a.id === KNIGHT), 'the knight is there').toBe(true);

    const place = overFoothold(p, k), hands = p.stander(place), t0 = sim.time, now = (): number => sim.time - t0, warns: number[] = [], by = new Map<string, number>();
    let knightAt = Infinity, otherAt = Infinity, goneAt = Infinity, hung = 0, steps = 0;
    p.his.soft = true;
    sim.events.on('enemyTelegraph', (e) => {
      const him = sim.actors.find((a) => a.id === e.enemyId && a.faction === 'enemy');
      if (!him || !(FAR_KINDS.has(e.kind) || Math.min(off(e.pos, player.pos), off(him.pos, player.pos)) < BLADE_M)) return;
      warns.push(now());
      const who = `${classOfGroups(e.enemyId) ?? e.enemyId} ${e.kind}`;
      by.set(who, (by.get(who) ?? 0) + 1);
      // (whoever has a warning that can land can reach him)
      if (e.enemyId !== KNIGHT) otherAt = Math.min(otherAt, now());
    });
    for (let n = 0; n < 60 * SECS && now() < goneAt + ALONE; n++) {
      if (taken && now() >= Math.min(knightAt, otherAt) + TAKEN) {
        goneAt = Math.min(goneAt, now());
        sim.actors = sim.actors.filter((a) => a.faction !== 'enemy');
      }
      hands();
      p.step();
      steps++;
      if (off(player.pos, place.at) <= 1.5) hung++;
      for (const a of p.up()) if (flat(a.pos, player.pos) <= BESIDE && Math.abs(a.pos.y - player.pos.y) <= BESIDE_UP) {
        if (a.id === KNIGHT) knightAt = Math.min(knightAt, now()); else otherAt = Math.min(otherAt, now());
      }
    }
    const end = now(), from = Math.min(knightAt, otherAt), all = longest(warns, 0, end), hole = from < end ? longest(warns, from, end) : { secs: 0, at: 0 }, faults: string[] = [];
    if (from === Infinity) faults.push('nobody came to him');
    if (hole.secs > MOST + FIXED_DT) faults.push(`${hole.secs.toFixed(2)} s without a warning, from ${hole.at.toFixed(1)} s on`);
    if (end - from < LEAST) faults.push(`only ${s1(Math.max(0, end - from))} looked at after the arrival`);
    if (hung < steps / 2) faults.push(`he was at his place for only ${((100 * hung) / steps).toFixed(0)} % of the time`);
    if (p.state() !== 'fighting') faults.push(`the battle is ${p.state()}`);
    console.log(`STANDS on foothold ${k + 1}${taken ? `, CONTROL, all out at ${s1(goneAt)}` : ''}: the knight beside him ${s1(knightAt)}, another can reach him ${s1(otherAt)} | longest without a warning ${hole.secs.toFixed(2)} s from the arrival on (at ${s1(hole.at)}), `
      + `${all.secs.toFixed(2)} s from the start (at ${s1(all.at)}) | ${warns.length} warnings in ${s1(end)}: ${[...by].map(([w, c]) => `${w} ${c}`).join(', ')} | at his place ${((100 * hung) / steps).toFixed(0)} %`);
    return { faults, goneAt };
  }

  it.each([1, 2, 3])("summer's tower, on foothold %i: from the arrival on never 4 s without a warning that can land", (k) => {
    expect(play(k - 1, false).faults).toEqual([]);
    const control = play(k - 1, true);
    expect(control.goneAt, 'the control: they were there, and were taken out').toBeLessThan(Infinity);
    expect(control.faults.some((f) => f.includes('without a warning')), `the control, all enemies out: ${control.faults.join('; ')}`).toBe(true);
  }, T);

  it("beside summer's gate and beside spring's he finds no edge to hang from; the control: with one there he hangs", () => {
    expect([P.doors.ledges[1], P.doors.ledges[2]], 'an edge is back in the plan: it needs a row of its own above, he is pressed there or it goes').toEqual([[], []]);
    const p = page(), E = SCENE_PARTS.edge, floor = P.floor + p.lift, face = P.berserkerGate.x, wall = P.doors.places.find((d) => d.group === 2)!.at[1];
    /** where the edges were (gardenDoors.test.ts, NO PERCH), their middles along the wall */
    const were = [
      ...[49.8, 58.2].map((x) => ({ name: `summer's, x ${x}`, yaw: Math.PI, before: (m: number): Vec3 => ({ x, y: floor, z: wall + m }), box: box3(x - E.wide / 2, floor + E.up - E.thick, wall, x + E.wide / 2, floor + E.up, wall + E.deep) })),
      ...[876.05, 883.95].map((z) => ({ name: `spring's, z ${z}`, yaw: Math.PI / 2, before: (m: number): Vec3 => ({ x: face - m, y: floor, z }), box: box3(face - E.deep, floor + E.up - E.thick, z - E.wide / 2, face, floor + E.up, z + E.wide / 2) })),
    ];
    /** 3 s of jumps at the wall, from right before it and from where an edge's front would be */
    const caught = (w: (typeof were)[number]): boolean => [0.45, 1.3].some((m) => {
      const q = w.before(m), hands = p.holder({ at: { ...q, y: p.sim.physics.groundHeight(q.x, q.z, q.y + 0.6).y + 0.02 }, yaw: w.yaw });
      for (let n = 0; n < 180; n++) { hands(); p.step(); if (p.hangs()) return true; }
      return false;
    });
    expect(were.filter(caught).map((w) => w.name)).toEqual([]);
    const sills = were.map((w, i): Solid => ({ id: 9_000_000 + i, box: w.box, material: 'stone', tag: E.tag }));
    p.sim.physics.setDynamicSolids([...p.sim.physics.dynamicSolids(), ...sills]);
    expect(were.filter(caught).map((w) => w.name), 'the control').toEqual(were.map((w) => w.name));
  }, T);
});
