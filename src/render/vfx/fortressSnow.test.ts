import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { InkWorldRenderer } from '../world/index';
import { RoofMask } from './snow';

// No canvas in Node. Keep the real palace forms, physics, weather cover and snow bed.
vi.mock('../world/forestCanes', () => ({ forestCanes: () => undefined }));
vi.mock('../world/contact', () => ({ contact: () => ({}) }));
vi.mock('../world/pigment', async importOriginal => ({
  ...await importOriginal<typeof import('../world/pigment')>(), inkField: () => new T.Texture(),
}));

it('keeps falling snow and contact effects outside every roofed fortress storey', async () => {
  const level = buildJourney(1);
  const world = new InkWorldRenderer(), physics = new PhysicsWorld(level), mask = new RoofMask();
  const atlas = new T.Texture<HTMLImageElement>();
  const load = vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    onLoad?.(atlas);
    return atlas;
  });
  const solids = level.solids.filter(s => s.box.max.z >= 740 && s.box.min.z <= 970);
  // The gate's roof is decor, not part of the collision lintel.
  const decor = level.decor.filter(d => d.kind === 'pagoda' && d.pos.z >= 740 && d.pos.z <= 970);
  try {
    world.init({ ...level, solids, decor, pickups: [], forts: level.forts.filter(f => f.id !== 2) },
      new T.Scene(), { shadowMap: {} } as T.WebGLRenderer);
    // The boot loop can draw from the same camera before and after the
    // garden arrives. VFX keeps this cover list, even while it's empty.
    const cover = world.weatherCover();
    mask.setCover(cover);
    const hallRoof = level.drawn!.find(d => d.tag === 'palace-hall-roof')!.box;
    const x = hallRoof.max.x - .25, z = hallRoof.max.z - .25;
    const eye = physics.groundHeight(x, z, hallRoof.min.y).y + 1.6;
    mask.update(physics, x, eye, z, 0);
    await world.gardenChunk;
    mask.update(physics, x, eye, z, 1 / 60);
    expect(mask.covered(x, eye + .2, z), 'first frame under the hall eaves').toBe(1);
    expect(mask.update(physics, x, eye, z, 2 / 60)).toBe(false);
    // Discover rooms independently of the weather entries, including new drawn-only roofs.
    // Descend from each ceiling separately so a balcony never hides the room below it.
    const roofs = [...solids, ...(level.drawn?.filter(d => d.kind === 'roof') ?? []),
      ...cover.map(box => ({ tag: 'eave', box }))];
    const seen = new Set<string>(), sampled = new Set<string>();
    const leaks = new Map<string, number[]>();
    const first = (v: number) => Math.ceil(2 * v - .5) / 2 + .25;
    for (const { box: { min, max }, tag } of roofs) {
      if (max.z < 748 || min.z > 965) continue;
      // Every half-metre texel centre. The shader samples *after* wind, blending
      // four neighbours: even a moving flake can only fade across the edge cell.
      for (let x = first(min.x); x < max.x; x += .5) for (let z = first(min.z); z < max.z; z += .5) {
        const { y, solid } = physics.groundHeight(x, z, min.y);
        if (min.y - y < 1.85 || physics.querySolids(box3(x-.001, y+.01, z-.001, x+.001, y+1.8, z+.001)).length) continue;
        const key = `${x}/${y}/${z}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const name = tag ?? 'untagged';
        sampled.add(name);
        if (solid?.tag) sampled.add(solid.tag);
        if (world.snowOnSurface(x, y, z)) leaks.set(`surface: ${name}`, [x, y, z]);
        mask.update(physics, x, y + 1.6, z, 0);
        for (const h of [.05, .6, 1.2, 1.8]) {
          if (mask.covered(x, y + h, z) < 1) leaks.set(`flakes: ${name}`, [x, y + h, z]);
        }
      }
    }
    console.log(`Fortress snow: ${seen.size} floor contacts, ${seen.size * 4} air samples`);
    expect(Object.fromEntries(leaks)).toEqual({});
    const rooms = world.gardenSeasons() ? ['garden-door-house', 'garden-door-niche'] : ['stair-tower'];
    for (const tag of ['g0-gatehouse-lintel', 'lintel', 'stable-roof', 'palace-hall-roof', ...rooms, 'temple-hall', 'eave']) {
      expect(sampled.has(tag), tag).toBe(true);
    }
    if (solids.some(s => s.tag === 'pagoda-floor')) {
      for (const tag of ['pagoda-floor', 'pagoda-stair', 'pagoda', 'temple-gatehouse']) expect(sampled.has(tag), tag).toBe(true);
    }
    // The Sanmon lintel stops at 787.8 / 790.6. Only the drawn roof can
    // shelter these two points. The open approaches must still take snow.
    for (const [z, dry] of [[784.5, false], [787, true], [791.5, true], [794, false]] as const) {
      const { y } = physics.groundHeight(28, z);
      mask.build(physics, 28, y + 1.6, z);
      expect(mask.covered(28, y + 1.8, z), `Sanmon air z=${z}`).toBe(dry ? 1 : 0);
      expect(world.snowOnSurface(28, y, z), `Sanmon contact z=${z}`).toBe(!dry);
    }
    // Neither porch has a collision slab. Check both even if their weather entries disappear.
    const hall = solids.find(s => s.tag === 'temple-hall' && s.material === 'roof')!.box;
    for (const z of [hall.min.z - 1.25, hall.max.z + 1.25]) {
      const { y } = physics.groundHeight(0, z, hall.min.y);
      mask.build(physics, 0, y + 1.6, z);
      expect(mask.covered(0, y + 1.8, z), `porch z=${z}`).toBe(1);
      expect(world.snowOnSurface(0, y, z)).toBe(false);
    }
    // Open yard, exposed gallery deck, and the bare paving of the temple approach.
    for (const [x, z, snow] of [[-32, 807, true], [0, 829.5, true], [0, 928, false]] as const) {
      const { y } = physics.groundHeight(x, z);
      mask.build(physics, x, y + 1.6, z);
      expect(mask.covered(x, y + 1, z)).toBe(0);
      expect(world.snowOnSurface(x, y, z)).toBe(snow);
    }
  } finally {
    world.dispose(); mask.dispose(); load.mockRestore();
  }
}, 120000);
