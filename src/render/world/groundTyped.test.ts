import * as T from 'three';
import { expect, it } from 'vitest';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world';
import { escarpments } from './escarpment';
import { gateBridge } from './forms';
import * as gardenArt from './gardenBundle';
import { ground } from './ground';
import { groundPlain } from './groundPlain.testkit';
import { moatBanks } from './moatBanks';
import { WalkingPaths } from './paths';
import { terrainBlocks, terrainTiles } from './tiles';

type Floor = ReturnType<typeof ground>;
const material = new T.MeshBasicMaterial();

/** Compares bytes: toEqual would let -0 pass for 0, and is slow on millions of elements. */
function sameArray(a: ArrayBufferView, b: ArrayBufferView, what: string) {
  if (a.constructor !== b.constructor || a.byteLength !== b.byteLength)
    throw Error(`${what}: ${a.constructor.name} of ${a.byteLength} bytes, not ${b.constructor.name} of ${b.byteLength}`);
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) throw Error(`${what}: byte ${i} is ${x[i]}, not ${y[i]}`);
}

function sameGeometry(a: T.BufferGeometry, b: T.BufferGeometry, what: string) {
  const names = Object.keys(b.attributes);
  expect(Object.keys(a.attributes), what).toEqual(names);
  for (const name of [...names, 'index']) {
    const x = (name === 'index' ? a.index : a.attributes[name]) as T.BufferAttribute;
    const y = (name === 'index' ? b.index : b.attributes[name]) as T.BufferAttribute;
    expect([x.itemSize, x.normalized, x.count], `${what} ${name}`).toEqual([y.itemSize, y.normalized, y.count]);
    sameArray(x.array, y.array, `${what} ${name}`);
  }
  expect(a.drawRange, what).toEqual(b.drawRange);
}

const bounds = ({ boundingBox, boundingSphere }: T.BufferGeometry) => new Float64Array([
  ...boundingBox!.min.toArray(), ...boundingBox!.max.toArray(), ...boundingSphere!.center.toArray(), boundingSphere!.radius]);

/** Tiles share the attributes of their floor, which are compared once: here only what each tile has of its own. */
function sameTiles(a: Floor[], b: Floor[], typed: Floor, what: string) {
  expect(a.length, what).toBe(b.length);
  a.forEach((tile, i) => {
    const g = tile.geometry, h = b[i].geometry, name = `${what} ${i}`;
    for (const key of Object.keys(typed.geometry.attributes)) expect(g.attributes[key] === typed.geometry.attributes[key], name).toBe(true);
    sameArray(g.index!.array, h.index!.array, `${name} index`);
    expect(g.drawRange, name).toEqual(h.drawRange);
    sameArray(bounds(g), bounds(h), `${name} bounds`);
    tile.updateMatrixWorld();
    expect(tile.matrixWorld.equals(new T.Matrix4()), `${name} stays in world coordinates`).toBe(true);
  });
}

// The two looks differ only in the material, which ground() hands to the mesh unread: one pass proves both.
it('builds the whole journey bit for bit as plain arrays did, with the garden and without', () => {
  const level = buildJourney(1), crossing = gateBridge(level);
  const { mask } = escarpments(level, new WalkingPaths(level.paths, level.solids));
  const scarp = moatBanks(level.terrain, mask) ?? mask;
  const counts = [true, false].map(garden => {
    // The arguments of InkWorldRenderer, once with the garden's drawing and once before it has arrived.
    const cherry = level.decor.find(d => d.kind === 'blossom' && d.tag === 'snow-sakura');
    const args: Parameters<typeof ground> = [level.terrain, material, crossing?.solids ?? level.solids, level.rivers, scarp,
      garden ? gardenArt.gardenRidge(level) : cherry?.pos, crossing?.deck, garden ? gardenArt : undefined];
    const typed = ground(...args), plain = groundPlain(...args), what = garden ? 'garden' : 'no garden';
    expect(Object.keys(plain.geometry.attributes)).toEqual(['position', 'color', 'paintMix', 'ice', 'damp', 'normal']);
    sameGeometry(typed.geometry, plain.geometry, what);
    const tiles = terrainTiles(plain, 80);
    expect(tiles.length).toBeGreaterThan(1);
    sameTiles(terrainTiles(typed, 80), tiles, typed, `${what} tile`);
    const now = terrainBlocks(typed, 80), before = terrainBlocks(plain, 80);
    sameTiles(now.map(b => b.mesh), before.map(b => b.mesh), typed, `${what} block`);
    sameTiles(now.flatMap(b => b.tiles), before.flatMap(b => b.tiles), typed, `${what} view`);
    return plain.geometry.attributes.position.count;
  });
  // Coverage guard: both passes actually subdivided the grid beyond raw heightfield vertices.
  expect(counts[0]).toBeGreaterThan(level.terrain.heights.length);
  expect(counts[1]).toBeGreaterThan(level.terrain.heights.length);
}, 120_000);

it.each([[255, 257, 16], [256, 256, 32]])('keeps the index of a %i × %i grid at %i bits, as for a plain array', (cols, rows, bits) => {
  const data = terrainFromFn(0, 0, 2, cols, rows, () => 0);
  const typed = ground(data, material).geometry;
  expect(typed.index!.array.BYTES_PER_ELEMENT * 8).toBe(bits);
  sameGeometry(typed, groundPlain(data, material).geometry, 'grid');
});
