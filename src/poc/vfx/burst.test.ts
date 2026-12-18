// Integration check for the Ink Fire burst's ink (render/vfx) against combat's own hit query (mechanics): every
// emitted ring arc must lie where combat's targetsInSphere would hit a body, and cover where it would. The render
// code never imports mechanics; this suite is the bridge.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { Actor, GameEvents, Level, SimContext, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { targetsInSphere } from '../../mechanics/shared/hitbox';
import { InkVfx } from '../../render/vfx';

afterEach(() => vi.unstubAllGlobals());

function harness() {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
  vfx.attach(bus); vfx.init(scene, camera);
  return { bus, vfx, ribbons: scene.getObjectByName('Ink ribbons') as T.InstancedMesh };
}
const level = (fn: (x: number, z: number) => number, solids: Solid[] = []) => ({
  backdrop: {}, terrain: terrainFromFn(-10, -10, 0.25, 81, 81, fn), solids, zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] },
} as unknown as Level);

/** Combat's own verdict: would its 3.5 m burst at `at` hit a standard body (0.6 × 1.7 m) standing at (x, z)?
 * `feet` gives the body's real footing (e.g. a platform top); else it stands on the highest support in reach. */
type Feet = (x: number, z: number) => number | number[];
function combatHits(physics: PhysicsWorld, at: Vec3, x: number, z: number, feet?: Feet) {
  // Where a stacked column has several standable layers (a deck over a floor), the ring (one plane) is honest only
  // if combat hits a ninja on EVERY layer whose body would touch the sphere.
  const f = feet ? feet(x, z) : physics.groundHeight(x, z, at.y + 3.5).y, layers = Array.isArray(f) ? f : [f];
  let touched = false;
  for (const g of layers) {
    const box = { min: { x: x - 0.3, y: g, z: z - 0.3 }, max: { x: x + 0.3, y: g + 1.7, z: z + 0.3 } };
    const q = [Math.max(box.min.x, Math.min(at.x, box.max.x)), Math.max(box.min.y, Math.min(at.y, box.max.y)), Math.max(box.min.z, Math.min(at.z, box.max.z))];
    if (Math.hypot(q[0] - at.x, q[1] - at.y, q[2] - at.z) > 3.5) continue;
    touched = true;
    const body = { id: 90, faction: 'enemy', alive: () => true, bounds: () => box } as unknown as Actor;
    if (targetsInSphere({ actors: [body], physics } as unknown as SimContext, at, 3.5, () => true).length !== 1) return false;
  }
  return touched;
}

/** Burst at `at`, then at each listed moment read every ring the burst emitted (its ink ring: width 0.18). */
function emittedRings(lvl: Level, at: Vec3, times: number[]) {
  const physics = new PhysicsWorld(lvl), { bus, vfx, ribbons } = harness();
  vfx.setLevel(lvl); vfx.setPhysics(physics);
  const player = { id: 1, kind: 'ninja', anim: 'idle', pos: { x: -9, y: 0, z: -9 }, yaw: 0, hp: 5, height: 1.7 } as never;
  vfx.update(0, [player], 0);
  bus.emit('throw', { pos: { x: -9, y: 1, z: -9 }, ownerId: 1, projectileId: 7, vel: { x: 1, y: 0, z: 0 }, kind: 'fireBolt' });
  bus.emit('projectileImpact', { pos: at, projectileId: 7, onEntity: false, normal: { x: 0, y: 1, z: 0 } });
  const frames: { r: number; arcs: [number, number][] }[] = [], m = new T.Matrix4(), params = ribbons.geometry.getAttribute('params');
  // Frames at 60 Hz, as in the game: the masks fill outward within a shared per-frame budget.
  let now = 0;
  for (const time of times) {
    while (now < time - 1e-9) { const dt = Math.min(1 / 60, time - now); now += dt; vfx.update(dt, [player], now); }
    const frame = { r: 0, arcs: [] as [number, number][] };
    for (let i = 0; i < ribbons.count; i++) {
      if (Math.abs(Math.abs(params.getW(i)) - 0.18) > 1e-4) continue;
      ribbons.getMatrixAt(i, m);
      if (Math.hypot(m.elements[12] - at.x, m.elements[14] - at.z) > 1e-3) continue;
      frame.r = new T.Vector3().setFromMatrixColumn(m, 0).length();
      frame.arcs.push([params.getY(i), Math.abs(params.getZ(i))]);
    }
    frames.push(frame);
  }
  return { physics, frames };
}

/** Check one frame's ink ring against combat: every drawn angle hits across the ring's band; ≥ 95 % of the
 * angles where combat hits across the band (on all sub-rays of that angle) are drawn. Ring angle θ runs along
 * X·cosθ − Z·sinθ. */
function judge(physics: PhysicsWorld, at: Vec3, r: number, arcs: [number, number][], feet?: Feet) {
  const band = [r * (1 - 0.18), r * (1 + 0.18 * 1.44 * 0.038)];
  const drawn = (theta: number) => arcs.some(([s, a]) => ((((theta - s) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) <= a + 1e-9);
  const hitsAt = (theta: number) => band.every(rr => combatHits(physics, at, at.x + rr * Math.cos(theta), at.z - rr * Math.sin(theta), feet));
  let lies = 0, clear = 0, shown = 0;
  for (let k = 0; k < 720; k++) {
    const theta = (k + 0.5) * Math.PI / 360;
    const hits = hitsAt(theta);
    if (drawn(theta) && !hits) lies++;
    // "Clearly hittable": this angle and its neighbours one sector away (3.75°) all hit, and still hit one cell
    // (0.125 m) further out: the mask is judged on a 3.75° × 0.125 m lattice.
    const clearly = (a: number) => hitsAt(a) && combatHits(physics, at, at.x + (band[1] + 0.125) * Math.cos(a), at.z - (band[1] + 0.125) * Math.sin(a), feet);
    if (hits && clearly(theta) && clearly(theta - 0.0654) && clearly(theta + 0.0654)) { clear++; if (drawn(theta)) shown++; }
  }
  return { lies, clear, shown };
}

describe('Ink Fire burst against combat’s targetsInSphere', () => {
  it('a terrace air burst: ink only out on the terrace it can reach, none on the ground below', () => {
    // 5.5 m above open ground (too far below to hit); a 4 m terrace from 2 m east (bodies on it are in reach).
    const at = { x: 0, y: 5.5, z: 0 };
    const { physics, frames } = emittedRings(level((x) => (x >= 2 ? 4 : 0)), at, [0.15, 0.25, 0.35]);
    expect(combatHits(physics, at, 2.8, 0)).toBe(true); // Sol's body on the terrace
    expect(combatHits(physics, at, -2, 0)).toBe(false); // the ground below is out of the sphere
    let drawnFrames = 0;
    for (const f of frames) {
      if (!f.arcs.length) continue;
      drawnFrames++;
      const { lies, clear, shown } = judge(physics, at, f.r, f.arcs);
      expect(lies).toBe(0);
      if (clear) expect(shown / clear).toBeGreaterThanOrEqual(0.95);
    }
    expect(drawnFrames).toBeGreaterThan(0); // the ring does show, out on the terrace
  });
  it('a palisade’s end: no ink past where the most-blocked ray stops, full ink in the open', () => {
    // A 3.5 m palisade 2 m north of the burst, ending 0.8 m east of it: a sector straddles its end.
    const palisade = { id: 1, box: { min: { x: -6, y: 0, z: -2.3 }, max: { x: 0.8, y: 3.5, z: -2.0 } }, material: 'wood' } as Solid;
    const at = { x: 0, y: 0.5, z: 0 };
    const { physics, frames } = emittedRings(level(() => 0, [palisade]), at, [0.1, 0.2, 0.3, 0.4]);
    expect(combatHits(physics, at, 0, -3.2)).toBe(false); // behind it
    let checked = 0;
    for (const f of frames) {
      if (!f.arcs.length) continue;
      const { lies, clear, shown } = judge(physics, at, f.r, f.arcs);
      expect(lies).toBe(0);
      if (clear) { expect(shown / clear).toBeGreaterThanOrEqual(0.95); checked++; }
    }
    expect(checked).toBeGreaterThan(2);
  });
  it('a stone platform: ink on the ninja standing on its top, where combat hits him', () => {
    // A 2.2 m stone platform from 2.4 m east (a solid, not terrain); the burst at 0.5 m on the ground beside it.
    const platform = { id: 1, box: { min: { x: 2.4, y: 0, z: -2 }, max: { x: 5, y: 2.2, z: 2 } }, material: 'stone' } as Solid;
    const onTop = (x: number, z: number) => (x >= 2.4 && x <= 5 && Math.abs(z) <= 2 ? 2.2 : 0); // the actor's real feet
    const at = { x: 0, y: 0.5, z: 0 };
    const { physics, frames } = emittedRings(level(() => 0, [platform]), at, [0.06, 0.08, 0.1, 0.12, 0.15, 0.2, 0.3, 0.4]);
    expect(combatHits(physics, at, 2.8, 0, onTop)).toBe(true); // Sol's ninja on the platform, 2.8 m away
    let platformShown = 0;
    for (const f of frames) {
      if (!f.arcs.length) continue;
      const { lies, clear, shown } = judge(physics, at, f.r, f.arcs, onTop);
      expect(lies).toBe(0);
      if (clear) expect(shown / clear).toBeGreaterThanOrEqual(0.95);
      // When the ring's band passes 2.8 m, it is there out over the platform (−30° … +30°).
      if (f.r * 0.82 <= 2.8 && f.r >= 2.8) for (let d = -30; d <= 30; d += 1) {
        const theta = (((d * Math.PI / 180) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (f.arcs.some(([s, a]) => ((((theta - s) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) <= a)) platformShown++;
      }
    }
    expect(platformShown).toBeGreaterThan(50);
  });
  it('a deck over a floor, top ninja blocked: no ink there (the one below is hittable, but the ring cannot say which)', () => {
    // A deck 1.9–2.2 m up from 0.7 m east: combat cannot reach a ninja standing on it (the deck is in the way) but
    // hits one standing under it.
    const deck = { id: 1, box: { min: { x: 0.7, y: 1.9, z: -2 }, max: { x: 5, y: 2.2, z: 2 } }, material: 'wood' } as Solid;
    const layers: Feet = (x, z) => (x >= 0.7 && x <= 5 && Math.abs(z) <= 2 ? [2.2, 0] : [0]);
    const at = { x: 0, y: 0.5, z: 0 };
    const { physics, frames } = emittedRings(level(() => 0, [deck]), at, [0.1, 0.15, 0.2, 0.3, 0.4]);
    expect(combatHits(physics, at, 2.8, 0, () => 2.2)).toBe(false); // on top: blocked
    expect(combatHits(physics, at, 2.8, 0, () => 0)).toBe(true); // underneath: hit
    for (const f of frames) {
      if (!f.arcs.length) continue;
      const { lies, clear, shown } = judge(physics, at, f.r, f.arcs, layers);
      expect(lies).toBe(0);
      if (clear) expect(shown / clear).toBeGreaterThanOrEqual(0.95);
    }
  });
  it('a deck over a floor behind a low wall, top ninja hit: no ink claiming the floor below it', () => {
    // A deck 1.9–2.2 m up from 2.2 m east, a 1.3 m wall at x 1.0–1.2: combat hits a ninja on the deck over the
    // wall, not one under the deck behind the wall.
    const deck = { id: 1, box: { min: { x: 2.2, y: 1.9, z: -2 }, max: { x: 5, y: 2.2, z: 2 } }, material: 'wood' } as Solid;
    const wall = { id: 2, box: { min: { x: 1.0, y: 0, z: -3 }, max: { x: 1.2, y: 1.3, z: 3 } }, material: 'stone' } as Solid;
    const layers: Feet = (x, z) => (x >= 2.2 && x <= 5 && Math.abs(z) <= 2 ? [2.2, 0] : [0]);
    const at = { x: 0, y: 0.5, z: 0 };
    const { physics, frames } = emittedRings(level(() => 0, [deck, wall]), at, [0.1, 0.15, 0.2, 0.3, 0.4]);
    expect(combatHits(physics, at, 2.8, 0, () => 2.2)).toBe(true); // on the deck: hit
    expect(combatHits(physics, at, 2.8, 0, () => 0)).toBe(false); // under it, behind the wall: missed
    for (const f of frames) {
      if (!f.arcs.length) continue;
      const { lies } = judge(physics, at, f.r, f.arcs, layers);
      expect(lies).toBe(0);
      // Out over the deck (east), the ring never claims the spot.
      if (f.r * 0.82 <= 2.8 && f.r >= 2.8) {
        expect(f.arcs.some(([s, a]) => ((((0 - s) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) <= a)).toBe(false);
      }
    }
  });
  it('a deep stack (a wall, then many thin slabs over a floor): no ink when the floor below is missed', () => {
    // Sol's repro, deeper than the scan's four supports: a 1.65 m wall at x 1.6–1.7, then eight 2 cm slabs 1.90–2.62 m
    // up from 1.85 m east. Combat
    // hits a ninja on the top slab, misses one on the floor behind the wall: the scan runs out of supports before
    // the floor and must stay dark, never light the spot from the slabs it did examine.
    const wall = { id: 1, box: { min: { x: 1.6, y: 0, z: -3 }, max: { x: 1.7, y: 1.65, z: 3 } }, material: 'stone' } as Solid;
    const slabs = Array.from({ length: 8 }, (_, i) => ({ id: 2 + i, box: { min: { x: 1.85, y: 1.9 + i * 0.1, z: -2 }, max: { x: 5, y: 1.92 + i * 0.1, z: 2 } }, material: 'wood' } as Solid));
    const top = 1.92 + 7 * 0.1;
    const layers: Feet = (x, z) => (x >= 1.85 && x <= 5 && Math.abs(z) <= 2 ? [top, 0] : [0]);
    const at = { x: 0, y: 1.4, z: 0 };
    const { physics, frames } = emittedRings(level(() => 0, [wall, ...slabs]), at, [0.1, 0.15, 0.2, 0.3, 0.4]);
    expect(combatHits(physics, at, 2.8, 0, () => top)).toBe(true); // on the top slab: hit
    expect(combatHits(physics, at, 2.8, 0, () => 0)).toBe(false); // on the floor behind the wall: missed
    for (const f of frames) {
      if (!f.arcs.length) continue;
      expect(judge(physics, at, f.r, f.arcs, layers).lies).toBe(0);
    }
  });
  it('a ridge and a low wall: cut at the ridge, drawn over the low wall', () => {
    const lowWall = { id: 1, box: { min: { x: -1.5, y: 0, z: -1.8 }, max: { x: 1.0, y: 0.5, z: -1.6 } }, material: 'stone' } as Solid;
    const at = { x: 0, y: 0.3, z: 0 };
    const lvl = level((x, z) => (x >= 1.4 && x <= 2.0 && Math.abs(z) < 1.2 ? 2.5 : 0), [lowWall]);
    const { physics, frames } = emittedRings(lvl, at, [0.1, 0.2, 0.3, 0.4]);
    for (const f of frames) {
      if (!f.arcs.length) continue;
      const { lies, clear, shown } = judge(physics, at, f.r, f.arcs);
      expect(lies).toBe(0);
      if (clear) expect(shown / clear).toBeGreaterThanOrEqual(0.95);
    }
    // Late, the ring reaches north over the low wall (combat hits there) and not east behind the ridge.
    const late = frames[frames.length - 1];
    const drawn = (theta: number) => late.arcs.some(([s, a]) => ((((theta - s) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) <= a);
    expect(combatHits(physics, at, 0, -late.r)).toBe(true); expect(drawn(Math.PI / 2)).toBe(true);
    expect(combatHits(physics, at, late.r, 0)).toBe(false); expect(drawn(0)).toBe(false);
  });
});
