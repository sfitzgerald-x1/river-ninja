// The leaves of a boss arena's gate must not hide the player: neither while they swing, nor when he has his back to the shut gate.
// Two things see to it together: the lens glides in while the gate closes (doorScreens.ts), and a leaf that stands between the lens
// and him is drawn see-through (render/world/gate.ts with render/ink/sight.ts). Proved here with the real level, the leaves as they
// are drawn and the real camera, wired as in main.ts, without WebGL.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../core/camera';
import { FIXED_DT, type Level } from '../core/contract';
import { GATE_SWING_S, GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { dist3, type Box3, type Vec2, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { Sight } from '../render/ink/sight';
import { SwingGate } from '../render/world/gate';
import { buildJourney } from '../world/ascent/journey';
import { NORTH_LIFT } from '../world/northLift';
import { DoorScreens } from './doorScreens';

const T = { timeout: 180_000 }; // (the first row to run builds the level)
/** Steps he stands before the fight begins (the lens settles), steps of the fight, and steps after it. The gate waits up to 3 s for
 *  the lens to leave the doorway and swings for 0.9 s, so 8 s of fight leave 4 s of a shut gate. */
const SETTLE = 60, FIGHT = 480, AFTER = 240;
/** The most frames in a row he may be hidden, the least a leaf must be see-through for him not to be, and the lens' largest step (m). */
const HIDDEN_MAX = 6, SEEN = 0.5, JUMP_MAX = 0.6;
/** Heights over his feet (m) that must all be behind one leaf before it covers him. */
const BODY = [0.6, 1.1, 1.6];

interface Pose {
  /** A place by the gate: the fort whose gate is nearest to it. */
  near: { x: number; z: number };
  feet: (gate: Box3) => { x: number; z: number };
  /** Height of his feet; left out, the ground's. */
  y?: number;
  yaw?: number;
  /** The stick while the leaves shut. */
  walk?: Vec2;
  /** The fight ends this many steps after the leaves begin to shut. */
  brokenOff?: number;
}
interface Leaf { covers: boolean; fade: number }
interface Frame { n: number; time: number; feet: Vec3; still: boolean; dist: number; leaves: Leaf[] }

/** the terrace before the Shogun's gate: 78 as the palace is built, and the new valley raises all of it */
const TERRACE = 78 + (NORTH_LIFT.on ? NORTH_LIFT.dy : 0);
const RONIN = { x: 42, z: 490 }, EMPRESS = { x: -20, z: 216 }, SHOGUN = { x: 0, z: 936 };
/** (these gates all stand in their arena's south wall: he is inside them at a greater z, and looks straight in at yaw 0) */
const inside = (m: number) => (g: Box3) => ({ x: (g.min.x + g.max.x) / 2, z: g.max.z + m });
const EMPRESS_FILMS = [1, 2, 3, 6].map((m) => `Empress, ${m} m inside`);
const POSES: Record<string, Pose> = {
  Ronin: { near: RONIN, feet: () => ({ x: 42, z: 491.6 }) },
  // (a slow walk, 1.7 m/s: at a run he would be through the doorway in 0.4 s, and the gate would open again instead of shutting)
  'Shogun, walking backwards': { near: SHOGUN, feet: () => ({ x: 0, z: 939 }), walk: { x: 0, y: -0.49 } },
  'Shogun, back to the gate': { near: SHOGUN, feet: () => ({ x: 0, z: 936.45 }), y: TERRACE },
  'Shogun, back to the gate, turned': { near: SHOGUN, feet: () => ({ x: -3.8, z: 936.4 }), y: TERRACE, yaw: (338 * Math.PI) / 180 },
  ...Object.fromEntries([1, 2, 3, 6].map((m, i) => [EMPRESS_FILMS[i], { near: EMPRESS, feet: inside(m) }])),
  'Empress, broken off': { near: EMPRESS, feet: inside(2), brokenOff: 5 },
};

let built: Level | undefined;
/** The journey without its enemies: built once, a copy for each film. */
const journey = (): Level => {
  if (!built) {
    built = buildJourney(1);
    built.spawns.enemies = [];
  }
  return structuredClone(built);
};

const ray = new THREE.Raycaster();
/** Does this leaf stand between the lens and all of him? Against the mesh, not its box: the free edge is bevelled, and a box would
 *  cover him before the drawn leaf does. Both sides count (the material is double-sided): a lens inside a leaf only meets its far face. */
const covers = (leaf: THREE.Mesh, eye: THREE.Vector3, feet: Vec3): boolean => {
  if (!leaf.visible) return false; // (an open gate draws no leaves)
  leaf.updateMatrixWorld();
  return BODY.every((h) => {
    const way = new THREE.Vector3(feet.x, feet.y + h, feet.z).sub(eye);
    ray.far = way.length();
    ray.set(eye, way.normalize());
    return ray.intersectObject(leaf, false).length > 0;
  });
};

function shoot(name: string) {
  const { near, feet, y, yaw = 0, walk, brokenOff = Infinity } = POSES[name];
  const level = journey(), sim = new Sim(level), cam = new ThirdPersonCamera(), lens = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 4000);
  const away = (g: Box3): number => Math.hypot((g.min.x + g.max.x) / 2 - near.x, (g.min.z + g.max.z) / 2 - near.z);
  const { fort, gate } = level.forts.flatMap((f) => (f.gate ? [{ fort: f, gate: f.gate }] : [])).sort((a, b) => away(a.gate) - away(b.gate))[0];
  const { x, z } = feet(gate);
  const player = createPlayer({ spawn: { x, y: y ?? sim.physics.groundHeight(x, z, gate.min.y + 1).y, z }, yaw });
  sim.add(player);
  // (wired as in main.ts. The barred gates are left out: nothing puts their bars up, as if he had lifted them on his way here)
  const seg = { from: cam.target, to: { x: 0, y: 0, z: 0 } };
  const gates = new GateController(sim, {
    swing: true,
    camera: () => {
      seg.from = cam.target;
      cam.idealEye(seg.to);
      return seg;
    },
  });
  const doorScreens = new DoorScreens(sim.events, level.forts);
  const sight = new Sight(), swing = new SwingGate(gate, fort, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), sight);
  const at = { swing: NaN, shut: NaN, open: NaN };
  sim.events.on('gate', ({ fortId, closed, closeIn, seal }) => {
    if (seal || fortId !== fort.id) return;
    at[closed ? 'shut' : closeIn !== undefined ? 'swing' : 'open'] = sim.time;
    if (closeIn !== undefined) swing.closing(closeIn, sim.time);
    else swing.closed = closed;
  });
  cam.pitch = -0.25;
  cam.distance = 6.5;
  cam.snap(player.pos, yaw);

  const frames: Frame[] = [];
  let last = { ...player.pos };
  for (let n = -SETTLE; n < FIGHT + AFTER; n++) {
    if (n === 0) sim.events.emit('bossEngaged', { enemyId: fort.bossSpawnId, fortId: fort.id, name: fort.name });
    if (n === FIGHT || Math.round((sim.time - at.swing) / FIXED_DT) === brokenOff) sim.events.emit('bossDisengaged', { enemyId: fort.bossSpawnId, fortId: fort.id });
    const shutting = !Number.isNaN(at.swing) && Number.isNaN(at.shut) && Number.isNaN(at.open);
    sim.step({ ...emptyInput(), cameraYaw: cam.yaw, cameraPitch: cam.pitch, cameraPos: { ...cam.position }, aimDir: cam.forward(), move: walk && shutting ? { ...walk } : { x: 0, y: 0 } }, FIXED_DT);
    gates.step();
    const view = player.view();
    cam.follow(view.pos, FIXED_DT, sim.physics, { screens: doorScreens.screens() });
    lens.position.set(cam.position.x, cam.position.y, cam.position.z);
    lens.lookAt(cam.target.x, cam.target.y, cam.target.z);
    lens.updateMatrixWorld();
    swing.update(sim.time);
    sight.update(lens, FIXED_DT, [view]);
    const fades = swing.leaves.map((m) => m.geometry.getAttribute('sightFade').getX(0));
    const pos = { ...view.pos };
    // (n -1 is the last frame before the fight: what the first one is compared with)
    if (n >= -1) frames.push({ n, time: sim.time, feet: pos, still: dist3(pos, last) < 1e-4, dist: dist3(cam.position, cam.target), leaves: swing.leaves.map((m, i) => ({ covers: covers(m, lens.position, pos), fade: fades[i] })) });
    last = pos;
  }
  return { name, at, frames };
}

const films = new Map<string, ReturnType<typeof shoot>>();
/** Every film is shot once: the last row looks at all of them. */
const film = (name: string): ReturnType<typeof shoot> => {
  const f = films.get(name) ?? shoot(name);
  films.set(name, f);
  return f;
};

const opaque = (l: Leaf): boolean => l.covers;
const hides = (l: Leaf): boolean => l.covers && l.fade < SEEN;
/** The longest run of frames in which some leaf does it. */
const longest = (frames: Frame[], does: (l: Leaf) => boolean): Frame[] => {
  let best: Frame[] = [], run: Frame[] = [];
  for (const f of frames) {
    if (f.leaves.some(does)) run.push(f);
    else run = [];
    if (run.length > best.length) best = run;
  }
  return best;
};
/** Which film, which frames (counted from the start of the fight), which leaf, and how see-through it was. */
const tell = ({ name, at }: ReturnType<typeof shoot>, run: Frame[], does: (l: Leaf) => boolean): string => {
  if (!run.length) return `${name}: in no frame`;
  const a = run[0], b = run[run.length - 1], s = (f: Frame): string => (f.time - at.swing).toFixed(2);
  const which = a.leaves.flatMap((_, i) => {
    const by = run.filter((f) => does(f.leaves[i])).map((f) => f.leaves[i].fade);
    return by.length ? [`leaf ${i} in ${by.length} of them, see-through ${Math.min(...by).toFixed(2)} … ${Math.max(...by).toFixed(2)}`] : [];
  });
  return `${name}: ${run.length} in a row, frames ${a.n} … ${b.n} (${s(a)} … ${s(b)} s after the leaves began to shut), ${which.join('; ')}`;
};
const neverHiddenLong = (f: ReturnType<typeof shoot>, frames: Frame[], most = HIDDEN_MAX): void => {
  expect(frames.length, `${f.name}: no frames to look at`).toBeGreaterThan(0);
  const run = longest(frames, hides);
  expect(run.length, `hidden: ${tell(f, run, hides)}`).toBeLessThanOrEqual(most);
};
/** The film shows what it is meant to: the leaves swung once, without a break, and shut. */
const shuts = ({ name, at }: ReturnType<typeof shoot>): void => {
  expect(at.shut - at.swing, `${name}: the gate did not shut in one swing (swing ${at.swing}, shut ${at.shut}, open ${at.open})`).toBeCloseTo(GATE_SWING_S, 1);
};
/** From the first moment of the swing until 0.2 s after the gate is shut, so that a run across that moment is not cut in two. */
const closing = ({ at, frames }: ReturnType<typeof shoot>): Frame[] => frames.filter((f) => f.time >= at.swing && f.time <= at.shut + 0.2);

describe('the leaves of a boss arena’s gate never hide him for long', () => {
  it('the Hollow Ronin’s gate, 1 m inside, while it closes', T, () => {
    const f = film('Ronin'), run = longest(closing(f), opaque);
    shuts(f);
    // the control: were the leaves opaque, he would be gone for a quarter of a second
    expect(run.length, `control, opaque leaves: ${tell(f, run, opaque)}`).toBeGreaterThanOrEqual(15);
    neverHiddenLong(f, closing(f));
  });

  it('the Shogun’s gate, while it closes and he walks backwards towards it', T, () => {
    const f = film('Shogun, walking backwards'), run = longest(closing(f), opaque);
    shuts(f);
    const shut = f.frames.find((q) => q.time >= f.at.shut)!;
    expect(shut.feet.z, `${f.name}: he did not walk`).toBeLessThan(938);
    expect(run.length, `control, opaque leaves: ${tell(f, run, opaque)}`).toBeGreaterThanOrEqual(8);
    neverHiddenLong(f, closing(f));
  });

  it('his back against the Shogun’s shut gate: not in one frame', T, () => {
    const covered: string[] = [];
    let most = 0;
    for (const name of ['Shogun, back to the gate', 'Shogun, back to the gate, turned']) {
      const f = film(name);
      shuts(f);
      const shut = f.frames.filter((q) => q.time >= f.at.shut + 0.2 && q.time <= f.at.shut + 3.2);
      expect(shut.length, `${name}: it did not stay shut for 3 s`).toBeGreaterThanOrEqual(179);
      expect(f.at.open, `${name}: it opened too soon`).toBeGreaterThan(f.at.shut + 3.2);
      neverHiddenLong(f, shut, 0);
      const run = longest(shut, opaque);
      most = Math.max(most, run.length);
      covered.push(tell(f, run, opaque));
    }
    expect(most, `control, opaque leaves: ${covered.join(' | ')}`).toBeGreaterThan(0);
  });

  it('the Dragon Empress’s gate, 1, 2, 3 and 6 m inside, while it closes, is shut and opens', T, () => {
    for (const name of EMPRESS_FILMS) {
      const f = film(name);
      shuts(f);
      expect(f.at.open, `${name}: it never opened`).toBeGreaterThan(f.at.shut);
      neverHiddenLong(f, f.frames.filter((q) => q.time >= f.at.swing));
    }
  });

  it('a closing broken off 5 steps in: the lens never comes nearer to him than it was then, and he is not hidden', T, () => {
    const f = film('Empress, broken off'), { at, frames } = f;
    expect(at.open - at.swing, f.name).toBeCloseTo(5 * FIXED_DT, 6);
    expect(at.shut, f.name).toBeNaN();
    const [then, ...after] = frames.filter((q) => q.time >= at.open);
    expect(after.length, f.name).toBeGreaterThan(200);
    for (const q of after) expect(q.dist, `${f.name}, frame ${q.n}: the lens is nearer than in frame ${then.n}, when the leaves turned back`).toBeGreaterThanOrEqual(then.dist - 0.05);
    neverHiddenLong(f, frames.filter((q) => q.time >= at.swing));
  });

  it('the lens never jumps while he stands still, in any of the films', T, () => {
    for (const name of Object.keys(POSES)) {
      const { frames, at } = film(name);
      let most = 0, say = `${name}: he never stood still`, stood = 0;
      frames.forEach((f, i) => {
        if (i === 0 || !f.still) return;
        stood++;
        const step = Math.abs(f.dist - frames[i - 1].dist);
        if (step <= most) return;
        most = step;
        say = `${name}: frames ${frames[i - 1].n} … ${f.n} (${(f.time - at.swing).toFixed(2)} s after the leaves began to shut), from ${frames[i - 1].dist.toFixed(2)} to ${f.dist.toFixed(2)} m; covering him: ${f.leaves.flatMap((l, k) => (l.covers ? [`leaf ${k}`] : [])).join(', ') || 'no leaf'}`;
      });
      expect(stood, say).toBeGreaterThan(0);
      expect(most, say).toBeLessThanOrEqual(JUMP_MAX);
    }
  });
});
