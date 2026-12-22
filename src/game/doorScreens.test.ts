import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera, type Screen } from '../core/camera';
import { FIXED_DT, type Fort, type GameEvents, type Level, type Solid } from '../core/contract';
import { EventBus } from '../core/events';
import { GATE_SWING_S, GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { angleDiff, box3, dist3, smoothstep, type Box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { createPlayer } from '../mechanics/player';
import { COURT_NEAREST_M, COURT_REACH_M, DoorScreens } from './doorScreens';

/** A gate across x -2 … 2 in the south wall (z 0 … 0.5) of a court of 30 × 30 m. */
const GATE = box3(-2, 0, 0, 2, 4, 0.5);
const fort = (id: number, extra: Partial<Fort> = {}): Fort => ({ id, name: `fort ${id}`, bounds: box3(-16, -1, -1, 16, 12, 32), courtyard: box3(-15, 0, 0.5, 15, 10, 30.5), entrances: [], bossSpawnId: 950, gate: GATE, ...extra });
/** The two screens of a gate in a south wall: its own box, and the one that reaches north into the court. */
const pair = (gate: Box3): Screen[] => [{ box: gate }, { box: { min: gate.min, max: { ...gate.max, z: gate.max.z + COURT_REACH_M } }, nearest: COURT_NEAREST_M }];

describe('DoorScreens: the gates only the lens takes as shut', () => {
  const setup = (...forts: Fort[]) => {
    const events = new EventBus<GameEvents>(), clock = { now: 10 }, screens = new DoorScreens(events, forts, () => clock.now);
    return { clock, screens, gate: (e: Omit<GameEvents['gate'], 'fortId'>, fortId = 1): void => events.emit('gate', { fortId, ...e }) };
  };

  it('swing, then shut: from the first event to the second, however long that takes', () => {
    const { clock, screens, gate } = setup(fort(1));
    expect(screens.screens()).toEqual([]);
    gate({ closed: false, closeIn: 0.9 });
    expect(screens.screens()).toEqual(pair(GATE));
    clock.now += 5; // (the controller may hold the leaves at the end of their swing)
    expect(screens.screens()).toEqual(pair(GATE));
    gate({ closed: true });
    expect(screens.screens()).toEqual([]);
  });

  it('an aborted swing: for the time the leaves take to swing back, then gone', () => {
    const { clock, screens, gate } = setup(fort(1));
    gate({ closed: false, closeIn: 0.9 });
    clock.now += 0.5;
    gate({ closed: false });
    clock.now += GATE_SWING_S - 0.01;
    expect(screens.screens()).toEqual(pair(GATE));
    clock.now += 0.02;
    expect(screens.screens()).toEqual([]);
  });

  it("shut, then opened: for the fort's own swing time", () => {
    const { clock, screens, gate } = setup(fort(1, { gateCloseTime: 1.5 }));
    gate({ closed: true });
    clock.now += 60;
    gate({ closed: false });
    clock.now += 1.49;
    expect(screens.screens()).toEqual(pair(GATE));
    clock.now += 0.02;
    expect(screens.screens()).toEqual([]);
  });

  it('opened twice: the second event starts nothing anew, neither during the swing nor after it, nor at a gate that never shut', () => {
    const { clock, screens, gate } = setup(fort(1));
    gate({ closed: false });
    expect(screens.screens()).toEqual([]);
    gate({ closed: true });
    gate({ closed: false });
    clock.now += 0.5;
    gate({ closed: false });
    expect(screens.screens()).toEqual(pair(GATE));
    clock.now += GATE_SWING_S - 0.49;
    expect(screens.screens()).toEqual([]);
    gate({ closed: false });
    expect(screens.screens()).toEqual([]);
  });

  it('a seal is another door: its events change nothing', () => {
    const { screens, gate } = setup(fort(1));
    gate({ closed: true });
    gate({ closed: false, seal: true });
    expect(screens.screens()).toEqual([]);
    gate({ closed: false, closeIn: 0.9 });
    gate({ closed: false, seal: true });
    gate({ closed: true, seal: true });
    expect(screens.screens()).toEqual(pair(GATE));
  });

  it('two forts do not mix, and the array is the same one every time', () => {
    const other = box3(100, 0, 0, 104, 4, 0.5);
    const { clock, screens, gate } = setup(fort(1), fort(2, { gate: other }));
    const list = screens.screens();
    gate({ closed: false, closeIn: 0.9 }, 2);
    expect(screens.screens()).toEqual(pair(other));
    gate({ closed: false, closeIn: 0.9 }, 1);
    expect(screens.screens()).toEqual([...pair(GATE), ...pair(other)]);
    gate({ closed: true }, 2);
    expect(screens.screens()).toEqual(pair(GATE));
    gate({ closed: false }, 1);
    clock.now += GATE_SWING_S + 0.01;
    expect(screens.screens()).toEqual([]);
    expect(screens.screens()).toBe(list);
  });

  it('the deeper screen reaches into the court, on whichever of its four sides the gate is', () => {
    const courtyard = box3(-15, 0, -15, 15, 10, 15);
    const sides: [string, Box3, Box3][] = [
      ['south', box3(-2, 0, -15.5, 2, 4, -15), box3(-2, 0, -15.5, 2, 4, -15 + COURT_REACH_M)],
      ['north', box3(-2, 0, 15, 2, 4, 15.5), box3(-2, 0, 15 - COURT_REACH_M, 2, 4, 15.5)],
      ['west', box3(-15.5, 0, -2, -15, 4, 2), box3(-15.5, 0, -2, -15 + COURT_REACH_M, 4, 2)],
      ['east', box3(15, 0, -2, 15.5, 4, 2), box3(15 - COURT_REACH_M, 0, -2, 15.5, 4, 2)],
    ];
    for (const [side, box, deep] of sides) {
      const { screens, gate } = setup(fort(1, { gate: box, courtyard }));
      gate({ closed: false, closeIn: 0.9 });
      expect(screens.screens(), side).toEqual([{ box }, { box: deep, nearest: COURT_NEAREST_M }]);
    }
  });

  it('a fort without a gate, or one it does not know, is ignored', () => {
    const { screens, gate } = setup(fort(1, { gate: undefined }));
    for (const id of [1, 99]) {
      gate({ closed: false, closeIn: 0.9 }, id);
      expect(screens.screens()).toEqual([]);
      gate({ closed: true }, id);
      gate({ closed: false }, id);
      expect(screens.screens()).toEqual([]);
    }
  });
});

describe('the lens at a real gate that shuts and opens behind him', () => {
  type Leaf = NonNullable<Fort['gateLeaves']>[number];
  // hinged at the opening's jambs on the gate's court side face; open they point into the court (+Z), shut at each other
  const LEAVES: Leaf[] = [
    { hinge: { x: GATE.min.x, y: 0, z: GATE.max.z }, width: 2, height: 4, openYaw: 0, shutYaw: Math.PI / 2 },
    { hinge: { x: GATE.max.x, y: 0, z: GATE.max.z }, width: 2, height: 4, openYaw: 0, shutYaw: -Math.PI / 2 },
  ];
  /** Does the leaf, turned by `amount` (0 open … 1 shut), cut the line from a to b? A flat upright rectangle. */
  const cuts = ({ hinge, width, height, openYaw, shutYaw }: Leaf, amount: number, a: Vec3, b: Vec3): boolean => {
    const yaw = openYaw + angleDiff(openYaw, shutYaw) * amount, sin = Math.sin(yaw), cos = Math.cos(yaw);
    const side = (p: Vec3): number => (p.x - hinge.x) * cos - (p.z - hinge.z) * sin;
    const from = side(a), to = side(b);
    if (from * to >= 0) return false;
    const t = from / (from - to), y = a.y + (b.y - a.y) * t - hinge.y;
    const along = (a.x + (b.x - a.x) * t - hinge.x) * sin + (a.z + (b.z - a.z) * t - hinge.z) * cos;
    return along >= 0 && along <= width && y >= 0 && y <= height;
  };

  const wall = (id: number, box: Solid['box']): Solid => ({ id, box, material: 'stone', tag: 'fort-wall' });
  const level = (): Level => ({
    ...makeTestLevel(),
    bounds: box3(-50, -10, -50, 50, 50, 50),
    terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0),
    // the south wall, left and right of the gate and over it
    solids: [wall(1, box3(-15, 0, 0, -2, 8, 0.5)), wall(2, box3(2, 0, 0, 15, 8, 0.5)), wall(3, box3(-2, 4, 0, 2, 8, 0.5))],
    zones: [],
    rivers: [],
    decor: [],
    forts: [fort(1, { gateLeaves: LEAVES })],
    checkpoints: [],
  });

  /** He stands `inside` m from the door's inner face and looks into the court: 480 steps of the fight, 240 after it.
   *  `use`: both screens of the gate as in the game, only the gate's own box, or none. */
  const film = (inside: number, use: 'both' | 'own' | 'none') => {
    const sim = new Sim(level()), cam = new ThirdPersonCamera(), player = createPlayer({ spawn: { x: 0, y: 0, z: GATE.max.z + inside }, yaw: 0 });
    sim.add(player);
    // (wired as in main.ts)
    const seg = { from: cam.target, to: { x: 0, y: 0, z: 0 } };
    const gates = new GateController(sim, {
      swing: true,
      camera: () => {
        seg.from = cam.target;
        cam.idealEye(seg.to);
        return seg;
      },
    });
    const doorScreens = new DoorScreens(sim.events, sim.level.forts, () => sim.time);
    const at = { swing: NaN, shut: NaN, open: NaN };
    sim.events.on('gate', ({ closed, closeIn }) => (at[closed ? 'shut' : closeIn !== undefined ? 'swing' : 'open'] = sim.time));
    cam.snap(player.pos, 0);
    const shot = () => ({ time: sim.time, eye: { ...cam.position }, feet: { ...player.pos }, dist: dist3(cam.position, cam.target) });
    const frames = [shot()];
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: 1, name: 'Shogun' });
    for (let i = 0; i < 720; i++) {
      if (i === 480) sim.events.emit('bossDisengaged', { enemyId: 950, fortId: 1 });
      sim.step(emptyInput(), FIXED_DT);
      gates.step();
      const screens = doorScreens.screens();
      cam.follow(player.pos, FIXED_DT, sim.physics, use === 'none' ? {} : { screens: use === 'both' ? screens : screens.filter((s) => s.nearest === undefined) });
      frames.push(shot());
    }
    // how far the leaves have turned (as render/world/gate.ts does it), and the frames in which one leaf cuts all three lines to him
    const amount = (time: number): number => (time >= at.open ? 1 - smoothstep(0, GATE_SWING_S, time - at.open) : time >= at.shut ? 1 : smoothstep(0, GATE_SWING_S, time - at.swing));
    const hidden = frames.filter(({ time, eye, feet }) => LEAVES.some((leaf) => [0.6, 1.1, 1.6].every((h) => cuts(leaf, amount(time), eye, { ...feet, y: feet.y + h }))));
    return { at, frames, hidden, jump: Math.max(...frames.slice(1).map((f, i) => Math.abs(f.dist - frames[i].dist))) };
  };

  it('stays on his side while the leaves move and never jumps; without the screens it does', () => {
    for (const inside of [1, 2, 3, 6]) {
      const say = `${inside} m inside`, { at, frames, jump } = film(inside, 'both');
      expect(at.shut - at.swing, say).toBeCloseTo(GATE_SWING_S, 1);
      expect(at.open, say).toBeGreaterThan(at.shut);
      const closing = frames.filter((f) => f.time >= at.swing + 0.45 && f.time <= at.shut), opening = frames.filter((f) => f.time >= at.open && f.time < at.open + GATE_SWING_S);
      expect(closing.length, say).toBeGreaterThan(20);
      expect(opening.length, say).toBeGreaterThan(50);
      for (const f of [...closing, ...opening]) expect(f.eye.z, `${say}, ${f.time.toFixed(2)} s`).toBeGreaterThan(GATE.max.z);
      expect(jump, say).toBeLessThanOrEqual(0.6);
      // (from 6 m it is a jump of 0.607 m: the lens only just reaches the door)
      expect(film(inside, 'none').jump, `${say}, without the screens`).toBeGreaterThan(0.6);
    }
  });

  it("no leaf ever passes between the lens and him, 3 m and 6 m inside; with only the gate's own box as a screen one does", () => {
    for (const inside of [3, 6]) {
      const say = `${inside} m inside`, { at, hidden } = film(inside, 'both'), own = film(inside, 'own');
      expect(at.open, say).toBeGreaterThan(at.shut);
      expect(own.hidden.filter((f) => f.time >= own.at.swing && f.time < own.at.shut).length, `${say}, only the gate's own box`).toBeGreaterThanOrEqual(5);
      expect(hidden.map((f) => f.time.toFixed(3)), say).toEqual([]);
    }
  });

  it('2 m inside the lens never comes nearer to him than the shut gate itself leaves it', () => {
    const { at, frames } = film(2, 'both'), solid = frames.filter((f) => f.time >= at.shut && f.time < at.open);
    expect(solid.length).toBeGreaterThan(60);
    // (the last of them: the lens has long come to rest)
    const left = solid[solid.length - 1].dist;
    for (const f of frames) expect(f.dist, `${f.time.toFixed(2)} s`).toBeGreaterThanOrEqual(left - 0.05);
  });
});
