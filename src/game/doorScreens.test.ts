import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../core/camera';
import { FIXED_DT, type Fort, type GameEvents, type Level, type Solid } from '../core/contract';
import { EventBus } from '../core/events';
import { GATE_SWING_S, GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { box3, dist3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { createPlayer } from '../mechanics/player';
import { DoorScreens } from './doorScreens';

/** A gate across x -2 … 2 in the south wall (z 0 … 0.5) of a court of 30 × 30 m. */
const GATE = box3(-2, 0, 0, 2, 4, 0.5);
const fort = (id: number, extra: Partial<Fort> = {}): Fort => ({ id, name: `fort ${id}`, bounds: box3(-16, -1, -1, 16, 12, 32), courtyard: box3(-15, 0, 0.5, 15, 10, 30.5), entrances: [], bossSpawnId: 950, gate: GATE, ...extra });

describe('DoorScreens: the gates only the lens takes as shut', () => {
  const setup = (...forts: Fort[]) => {
    const events = new EventBus<GameEvents>(), screens = new DoorScreens(events, forts);
    return { screens, gate: (e: Omit<GameEvents['gate'], 'fortId'>, fortId = 1): void => events.emit('gate', { fortId, ...e }) };
  };

  it('from the moment its leaves begin to shut until it is shut; a gate that opens has none', () => {
    const { screens, gate } = setup(fort(1));
    expect(screens.screens()).toEqual([]);
    gate({ closed: false, closeIn: 0.9 });
    gate({ closed: false, closeIn: 0.9 }); // (said twice: still one)
    expect(screens.screens()).toEqual([GATE]);
    gate({ closed: true });
    expect(screens.screens()).toEqual([]);
    gate({ closed: false });
    expect(screens.screens()).toEqual([]);
  });

  it('a closing broken off: gone at once, and back when it closes again', () => {
    const { screens, gate } = setup(fort(1));
    gate({ closed: false, closeIn: 0.9 });
    gate({ closed: false });
    expect(screens.screens()).toEqual([]);
    gate({ closed: false, closeIn: 0.9 });
    expect(screens.screens()).toEqual([GATE]);
  });

  it('a seal is another door: its events change nothing', () => {
    const { screens, gate } = setup(fort(1));
    gate({ closed: false, closeIn: 0.9, seal: true });
    expect(screens.screens()).toEqual([]);
    gate({ closed: false, closeIn: 0.9 });
    gate({ closed: false, seal: true });
    gate({ closed: true, seal: true });
    expect(screens.screens()).toEqual([GATE]);
  });

  it('two forts do not mix, and the array is the same one every time', () => {
    const other = box3(100, 0, 0, 104, 4, 0.5);
    const { screens, gate } = setup(fort(1), fort(2, { gate: other }));
    const list = screens.screens();
    gate({ closed: false, closeIn: 0.9 }, 2);
    expect(screens.screens()).toEqual([other]);
    gate({ closed: false, closeIn: 0.9 }, 1);
    expect(screens.screens()).toEqual([other, GATE]);
    gate({ closed: true }, 2);
    expect(screens.screens()).toEqual([GATE]);
    gate({ closed: false }, 1);
    expect(screens.screens()).toEqual([]);
    expect(screens.screens()).toBe(list);
  });

  it('a fort without a gate, or one it does not know, is ignored', () => {
    const { screens, gate } = setup(fort(1, { gate: undefined }));
    for (const id of [1, 99]) {
      gate({ closed: false, closeIn: 0.9 }, id);
      expect(screens.screens()).toEqual([]);
      gate({ closed: true }, id);
      expect(screens.screens()).toEqual([]);
    }
  });
});

describe('the lens at a real gate that shuts and opens behind him', () => {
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
    forts: [fort(1)],
    checkpoints: [],
  });

  /** He stands `inside` m from the door's inner face and looks into the court: 480 steps of the fight, 240 after it.
   *  `screened`: with the gate's screen, as in the game. `brokenOff`: the fight ends this many steps after the leaves start to shut. */
  const film = (inside: number, { screened = true, brokenOff = Infinity } = {}) => {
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
    const doorScreens = new DoorScreens(sim.events, sim.level.forts);
    const at = { swing: NaN, shut: NaN, open: NaN };
    sim.events.on('gate', ({ closed, closeIn }) => (at[closed ? 'shut' : closeIn !== undefined ? 'swing' : 'open'] = sim.time));
    cam.snap(player.pos, 0);
    const shot = () => ({ time: sim.time, eye: { ...cam.position }, dist: dist3(cam.position, cam.target) });
    const frames = [shot()];
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: 1, name: 'Shogun' });
    for (let i = 0; i < 720; i++) {
      if (i === 480 || Math.round((sim.time - at.swing) / FIXED_DT) === brokenOff) sim.events.emit('bossDisengaged', { enemyId: 950, fortId: 1 });
      sim.step(emptyInput(), FIXED_DT);
      gates.step();
      cam.follow(player.pos, FIXED_DT, sim.physics, screened ? { screens: doorScreens.screens() } : {});
      frames.push(shot());
    }
    return { at, frames, jump: Math.max(...frames.slice(1).map((f, i) => Math.abs(f.dist - frames[i].dist))) };
  };

  it('is on his side before the leaves are shut and never jumps, neither then nor when they open; without the screen it does', () => {
    for (const inside of [1, 2, 3, 6]) {
      const say = `${inside} m inside`, { at, frames, jump } = film(inside);
      expect(at.shut - at.swing, say).toBeCloseTo(GATE_SWING_S, 1);
      expect(at.open, say).toBeGreaterThan(at.shut);
      const closing = frames.filter((f) => f.time >= at.swing + 0.45 && f.time <= at.shut);
      expect(closing.length, say).toBeGreaterThan(20);
      for (const f of closing) expect(f.eye.z, `${say}, ${f.time.toFixed(2)} s`).toBeGreaterThan(GATE.max.z);
      expect(jump, say).toBeLessThanOrEqual(0.6);
      // (once it is open the lens goes back out to its full distance)
      expect(frames[frames.length - 1].dist, say).toBeGreaterThan(6);
      // (from 6 m it is a jump of 0.607 m: the lens only just reaches the door)
      expect(film(inside, { screened: false }).jump, `${say}, without the screen`).toBeGreaterThan(0.6);
    }
  });

  it('a closing broken off 5 steps in: the lens never comes nearer to him than it was then', () => {
    for (const inside of [1, 2, 3, 6]) {
      const say = `${inside} m inside`, { at, frames } = film(inside, { brokenOff: 5 });
      expect(at.open - at.swing, say).toBeCloseTo(5 * FIXED_DT, 6);
      expect(at.shut, say).toBeNaN();
      const [then, ...after] = frames.filter((f) => f.time >= at.open);
      expect(after.length, say).toBeGreaterThan(200);
      for (const f of after) expect(f.dist, `${say}, ${f.time.toFixed(2)} s`).toBeGreaterThanOrEqual(then.dist - 0.05);
    }
  });
});
