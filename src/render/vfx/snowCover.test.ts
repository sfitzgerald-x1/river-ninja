import { expect, it, vi } from 'vitest';
import * as T from 'three';
import type { WorldRenderer } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from '../../world/ascent/build';
import { InkWorldRenderer } from '../world/index';
import { InkVfx } from './index';
import type { RoofMask } from './snow';

// Node has no canvas: World Art's own test mocks the same two modules and keeps the real renderer init.
vi.mock('../world/contact', () => ({ contact: () => ({}) }));
vi.mock('../world/pigment', async importOriginal => ({
  ...await importOriginal<typeof import('../world/pigment')>(), inkField: () => new T.Texture(),
}));

// Runs once World Art's renderer publishes `weatherCover` (rn/world-art-weather-cover); skipped before that.
// The real A4 great hall on the built ascent, with World Art's renderer-produced cover (its drawn roofs and eaves) and
// the live physics, wired exactly as the game does: setLevel, setPhysics, setWeatherCover.
it.skipIf(!('weatherCover' in InkWorldRenderer.prototype))('keeps snow from under the real A4 hall’s drawn roofs and eaves, and nowhere else', () => {
  const level = buildAscent(1), world: WorldRenderer = new InkWorldRenderer();
  world.init(level, new T.Scene(), { shadowMap: {} } as T.WebGLRenderer);
  const cover = world.weatherCover!();
  expect(cover.length).toBeGreaterThan(0);
  // VFX paints its brush sheets on a 2D canvas once; Node only needs a shim for that surface.
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  });
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
  vfx.init(scene, camera); vfx.setLevel(level); vfx.setPhysics(new PhysicsWorld(level)); vfx.setWeatherCover(cover);
  vfx.setSnowIntensity(1);
  const mask = (vfx as unknown as { snow: { roof: RoofMask } }).snow.roof;
  let time = 0;
  const at = (x: number, y: number, z: number) => {
    // The camera stands just behind the point, so the mask (24 m round it) is rebuilt over it.
    camera.position.set(x, y + 1.5, z - 3); camera.updateMatrixWorld();
    time += 2; vfx.update(1 / 60, [], time);
    return mask.covered(x, y, z);
  };
  // Just outside the south doors, under the eave (past the collision roof), at head height and up near the eave.
  expect(at(0, 74.5, 243.5)).toBe(1);
  expect(at(0, 81, 243.5)).toBe(1);
  // The open court in front of the hall: open sky.
  for (const z of [238, 240, 241.9]) expect(at(0, 74.5, z), `court z ${z}`).toBe(0);
  // In front of the pagoda: the mask agrees with the published cover (as World Art tightens the eave boxes, this
  // follows them; with 0c66a75 the lowest eave's box still reaches 3.6 cm past this point, z ≥ 281.204, lip 71.34)...
  const published = (x: number, y: number, z: number) =>
    cover.some(b => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && y <= b.max.y);
  expect(Math.round(at(-5, 71, 281.24))).toBe(published(-5, 71, 281.24) ? 1 : 0);
  // ...and a column in front of whichever eave lip is there is open sky.
  const lip = Math.min(...cover.filter(b => -5 >= b.min.x && -5 <= b.max.x && b.min.z > 270 && b.min.z < 290).map(b => b.min.z));
  expect(at(-5, 71, Math.min(lip, 281.24) - 0.6)).toBe(0);
  // Genuinely above every roof of the hall (its upper roof reaches y 98.7 in 0c66a75, so 95 is still inside it): open.
  const ridge = Math.max(...cover.filter(b => b.min.x <= 0 && b.max.x >= 0 && b.min.z <= 255 && b.max.z >= 255).map(b => b.max.y));
  expect(ridge).toBeGreaterThan(89);
  expect(at(0, ridge + 1, 255)).toBe(0);
  world.dispose(); vfx.dispose(); vi.unstubAllGlobals();
}, 120000);
