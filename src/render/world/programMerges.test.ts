import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { GameEvents, River, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createInkMaterial, type InkOptions } from '../ink/material';
import { blankMap, paintedMap } from './blankMap';
import { crownEnd, crownShadow, crownWidth, reduceCrown } from './crown';
import { kingWall } from './kingWall';
import { LooseCover } from './looseCover';
import { Pond } from './pond';
import { ambushRustle } from './rustle';
import { drawSakuraGates } from './sakuraGates';
import { mountains } from './sky';
import { sprig } from './sprig';
import { drawStables } from './stables';
import { Stem, StemBatches } from './stems';
import { Village } from './village';

// Merges 1–6 of the shader audit. The programs are counted by three's own
// renderer and cache key; only the WebGL context under it is a stub, so no
// GLSL is compiled here. Pixels are the host's A/B, not this file's.

/** Journey programs at boot, measured on the host before the merges. Not reproducible in Node. */
const BOOT_BEFORE = 179, BOOT_AFTER = 162;

function stubContext() {
  const ids = new Map<string, number>(), names = new Map<number, string>();
  const parameters: Record<string, unknown> = {
    VERSION: 'WebGL 2.0', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', VENDOR: 'stub', RENDERER: 'stub',
    SCISSOR_BOX: [0, 0, 1, 1], VIEWPORT: [0, 0, 1, 1],
  };
  const methods: Record<string, (...args: never[]) => unknown> = {
    getContextAttributes: () => ({ alpha: false, antialias: false, depth: true, stencil: false }),
    getExtension: () => null,
    getSupportedExtensions: () => [],
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: (id: number) => parameters[names.get(id) ?? ''] ?? 1024,
    getProgramParameter: () => 0,
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
  };
  return new Proxy({} as Record<string, unknown>, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in target) return target[key];
      if (methods[key]) return methods[key];
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) {
        if (!ids.has(key)) { ids.set(key, ids.size + 1); names.set(ids.size, key); }
        return ids.get(key);
      }
      return key.startsWith('create') ? () => ({}) : () => null;
    },
  });
}

function makeRenderer() {
  const canvas = { width: 1, height: 1, style: {}, addEventListener() {}, removeEventListener() {} };
  return new T.WebGLRenderer({
    canvas: canvas as unknown as HTMLCanvasElement,
    context: stubContext() as unknown as WebGL2RenderingContext,
  });
}

const camera = new T.PerspectiveCamera();
function compile(renderer: T.WebGLRenderer, meshes: readonly T.Object3D[]) {
  const scene = new T.Scene();
  scene.add(...meshes);
  renderer.compile(scene, camera);
  return [...renderer.info.programs!];
}
/** Programs a fresh renderer builds for these meshes. */
const count = (meshes: readonly T.Object3D[]) => compile(makeRenderer(), meshes).length;

type Delta = { before: number; after: number };
const total = (rows: readonly Delta[]): Delta => rows.reduce(
  (sum, row) => ({ before: sum.before + row.before, after: sum.after + row.after }), { before: 0, after: 0 });

const batch = (geometry: T.BufferGeometry, material: T.Material) => new T.InstancedMesh(geometry, material, 1);
/** Put back the normals a merge removed, unshared. */
function withNormals(geometry: T.BufferGeometry) {
  const g = geometry.clone();
  return g.setAttribute('normal', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
}

function crown(leafy: boolean) {
  const { leaf, branch } = sprig(268, false);
  return reduceCrown(leafy ? leaf : branch, leafy);
}

/** Merge 1: six ink washes and three depth programs of the light-only tier. */
function crowns(): Delta {
  const map = new T.Texture();
  const ink = (nature: InkOptions['nature'], defines: Record<string, number> = {}) => {
    const material = createInkMaterial({ color: '#fff', side: T.DoubleSide, nature });
    material.map = map; material.alphaTest = nature === 'bark' ? 0 : .33;
    material.defines = { ...material.defines, INK_CROWN_END: crownEnd, INK_CROWN_WIDTH: crownWidth, ...defines };
    return material;
  };
  const washes = [ink('bark'), ink('bloom', { FROST: 1 }), ink('summer'), ink('maple', { INK_WINTER_VEIL: 1 }),
    ink('bark', { INK_SAKURA: 1 }), ink('bloom', { INK_SAKURA: 1 })];
  const compare = (materials: readonly T.Material[], extra: readonly T.Object3D[] = []): Delta => {
    const tiers = (old: boolean) => materials.flatMap(material => {
      const reduced = crown(material.alphaTest > 0), shadow = crownShadow(reduced);
      if (old) shadow.deleteAttribute('normal');
      return [batch(reduced, material), batch(shadow, material)];
    });
    return { before: count([...tiers(true), ...extra]), after: count([...tiers(false), ...extra]) };
  };
  const depth = (alphaTest: number) => new T.MeshDepthMaterial({ map, alphaTest, side: T.DoubleSide });
  return total([
    compare(washes),
    compare([depth(0)], [new T.DirectionalLight()]), // bark, lit
    compare([depth(.33)], [new T.DirectionalLight()]), // leaves, lit
    compare([depth(.33)]), // leaves, after a render that saw no lights
  ]);
}

const terrain = new Heightfield(terrainFromFn(0, -192, 2, 64, 96, () => 5));
const wall: Solid = { id: 0, material: 'stone', tag: 'king-wall', box: box3(27, 3, -104, 28.5, 17, -84), group: 901, slideTop: true };
const drawWall = () => kingWall([wall], terrain)!.mesh;
function lateAtlas() {
  let arrive!: (map: T.Texture<HTMLImageElement>) => void, fail!: (error: Error) => void;
  const pending = new Promise<T.Texture<HTMLImageElement>>((resolve, reject) => { arrive = resolve; fail = reject; });
  vi.spyOn(T.TextureLoader.prototype, 'loadAsync').mockReturnValue(pending);
  return { arrive, fail };
}
const atlasMaterials = {
  rampart() {
    const mesh = drawWall();
    const { ready } = drawSakuraGates([], mesh.material);
    return { mesh: mesh as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>, ready };
  },
  stables() {
    const { meshes: [mesh], ready } = drawStables(new Set(), new T.BufferGeometry());
    new LooseCover().bind(mesh.material); // as InkWorldRenderer does
    return { mesh, ready };
  },
};

/** Merge 2: compiled at boot, then again once the atlas is in. */
async function atlases(): Promise<Delta> {
  const rows: Delta[] = [];
  for (const make of Object.values(atlasMaterials)) {
    const run = async (old: boolean) => {
      const { arrive } = lateAtlas(), { mesh, ready } = make(), renderer = makeRenderer();
      if (old) mesh.material.map = null;
      compile(renderer, [mesh]);
      arrive(new T.Texture<HTMLImageElement>());
      await ready;
      return compile(renderer, [mesh]).length;
    };
    rows.push({ before: await run(true), after: await run(false) });
  }
  return total(rows);
}

function stemCasters() {
  const tree = (id: number, bamboo: boolean) => new Stem({ id, tag: 'trunk', material: bamboo ? 'bamboo' : 'wood', box: box3(-.1, 0, 7, .1, 6, 7.2) });
  const { meshes } = new StemBatches([tree(0, false), tree(1, true)], new T.MeshBasicMaterial(), new T.Vector3(0, 1, 0));
  const find = (name: string) => meshes.find(m => m.name === name)!;
  return { stem: find('stem-shadow'), canes: find('canes-shadow') };
}
function villageCaster() {
  const level = makeTestLevel();
  level.solids = []; level.decor = [];
  const material = new T.ShaderMaterial({ vertexColors: true, side: T.DoubleSide });
  const barn: Solid = { id: 1, leg: 4, group: 7, material: 'wood', tag: 'stable-barn', box: box3(0, 0, 0, 8, 4, 6) };
  const [box] = new Village(level, material, [], undefined, new Set([barn])).meshes;
  expect(box.name).toBe('village-shadow');
  return { box, material };
}
/** Merge 3: the box casters take the program of the batches beside them. */
function casters(): Delta {
  const { stem, canes } = stemCasters(), { box, material } = villageCaster();
  const facade = new T.BufferGeometry(); // Forms welds position and four-byte colour, no normals
  facade.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(9), 3));
  facade.setAttribute('color', new T.Uint8BufferAttribute(new Uint8Array(12), 4, true));
  return total([
    { before: count([batch(withNormals(stem.geometry), stem.material as T.Material), canes]), after: count([stem, canes]) },
    { before: count([batch(facade, material), batch(withNormals(box.geometry), material)]), after: count([batch(facade, material), box]) },
  ]);
}

function journeyBelts() {
  const level = makeTestLevel();
  level.farTerrain = [level.terrain];
  return mountains(level);
}
/** Merge 4: a literal per belt became one uniform. */
function belts(): Delta {
  const old = journeyBelts();
  old.forEach((belt, i) => { belt.material.customProgramCacheKey = () => `wash-${i}`; });
  return { before: count(old), after: count(journeyBelts()) };
}

/** Merge 5: the ambush leaves carry the flecks' instance colours. */
function leaves(): Delta {
  const make = () => ambushRustle(new EventBus<GameEvents>(), []);
  const old = make(), now = make();
  old.mesh.instanceColor = null;
  return { before: count([old.mesh, old.flecks]), after: count([now.mesh, now.flecks]) };
}

function shoreline() {
  const river: River = { points: [{ x: 0, y: 0 }, { x: 0, y: 10 }], widths: [10, 10], surfaceY: [0, 0], flow: 0 };
  const pond = new Pond(river, new T.Texture());
  const hut = new T.Mesh(new T.BoxGeometry()), rock = new T.Mesh(new T.BoxGeometry().deleteAttribute('normal'));
  hut.position.set(1, 3, 4); rock.position.set(-2, 1, 6);
  rock.geometry.setDrawRange(3, 12);
  for (const mesh of [hut, rock]) pond.shore(mesh);
  const proxies = (pond.warmExtra().scene.children[0] as T.Group).children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[];
  return { pond, sources: [hut, rock], proxies: [...proxies] };
}
/** Merge 6: banks with and without normals reflect through one program. */
function banks(): Delta {
  const { sources, proxies } = shoreline();
  return { before: count(proxies.map((p, i) => new T.Mesh(sources[i].geometry, p.material))), after: count(proxies) };
}

const merges: { name: string; saves: number; measure(): Delta | Promise<Delta> }[] = [
  { name: '1 light-only crowns', saves: 9, measure: crowns },
  { name: '2 atlas materials', saves: 2, measure: atlases },
  { name: '3 shadow boxes', saves: 2, measure: casters },
  { name: '4 mountain belts', saves: 2, measure: belts },
  { name: '5 ambush leaves', saves: 1, measure: leaves },
  { name: '6 pond banks', saves: 1, measure: banks },
];

afterEach(() => { vi.restoreAllMocks(); });

it.each(merges)('merge $name saves exactly $saves programs', async ({ saves, measure }) => {
  const { before, after } = await measure();
  expect(before - after).toBe(saves);
});

it(`takes the measured journey boot from ${BOOT_BEFORE} to ${BOOT_AFTER} programs`, async () => {
  let saved = 0;
  for (const { measure } of merges) {
    const { before, after } = await measure();
    saved += before - after;
  }
  expect(BOOT_BEFORE - saved).toBe(BOOT_AFTER);
});

it('1: borrows the painted normals and keeps the light-only silhouette', () => {
  for (const leafy of [true, false]) {
    const reduced = crown(leafy), shadow = crownShadow(reduced);
    expect(shadow.attributes.normal).toBe(reduced.attributes.normal);
    expect(shadow.attributes.position).toBe(reduced.attributes.crownTarget);
    expect(shadow.index).toBe(reduced.index);
  }
  // A kit without normals still gets a drawable caster, not an undefined buffer.
  const bare = crown(true);
  bare.deleteAttribute('normal');
  expect(Object.keys(crownShadow(bare).attributes)).toEqual(['position', 'uv']);
});

it('2: the placeholder is one opaque white sRGB texel, so it multiplies by exactly 1 and passes both cutouts', () => {
  const map = blankMap();
  expect(Array.from(map.image.data as unknown as Uint8Array)).toEqual([255, 255, 255, 255]);
  expect([map.image.width, map.image.height]).toEqual([1, 1]);
  expect(map.colorSpace).toBe(T.SRGBColorSpace);
  expect(map.version).toBeGreaterThan(0); // uploaded on first use
  expect(paintedMap({ map })).toBeNull();
  const atlas = new T.Texture();
  expect(paintedMap({ map: atlas })).toBe(atlas);
  expect(paintedMap({ map: null })).toBeNull();
  expect(paintedMap()).toBeNull();
});

it.each(['rampart', 'stables'] as const)('2: a late atlas joins the %s without a new program and frees the placeholder', async name => {
  const { arrive } = lateAtlas(), { mesh, ready } = atlasMaterials[name](), renderer = makeRenderer();
  const { material } = mesh, blank = material.map!, freed = vi.fn(), version = material.version;
  blank.addEventListener('dispose', freed);
  expect(paintedMap(material)).toBeNull();
  const [program, ...more] = compile(renderer, [mesh]);
  expect(more).toHaveLength(0);
  // Frames go by before the image is decoded.
  for (let i = 0; i < 3; i++) expect(compile(renderer, [mesh])).toEqual([program]);
  expect(freed).not.toHaveBeenCalled();
  const atlas = new T.Texture<HTMLImageElement>();
  arrive(atlas);
  await ready;
  expect(material.map).toBe(atlas);
  expect(atlas.colorSpace).toBe(T.SRGBColorSpace);
  expect(material.version).toBeGreaterThan(version);
  expect(freed).toHaveBeenCalledOnce();
  const now = compile(renderer, [mesh]);
  expect(now).toHaveLength(1);
  expect(now[0]).toBe(program);
});

it.each(['rampart', 'stables'] as const)('2: the %s keeps its placeholder when the atlas fails, and drops one that comes too late', async name => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failed = lateAtlas(), kept = atlasMaterials[name](), blank = kept.mesh.material.map;
  failed.fail(new Error('offline'));
  await kept.ready;
  expect(warn).toHaveBeenCalledOnce();
  expect(kept.mesh.material.map).toBe(blank);

  const late = lateAtlas(), left = atlasMaterials[name](), atlas = new T.Texture<HTMLImageElement>();
  const freed = vi.fn(), released = vi.fn();
  left.mesh.material.map!.addEventListener('dispose', freed);
  atlas.addEventListener('dispose', released);
  left.mesh.material.dispose();
  expect(freed).toHaveBeenCalledOnce();
  late.arrive(atlas);
  await left.ready;
  expect(released).toHaveBeenCalledOnce();
  expect(left.mesh.material.map).not.toBe(atlas);
});

it('3: the casters lose only the normals', () => {
  const { stem } = stemCasters(), { box } = villageCaster();
  const cylinder = new T.CylinderGeometry(.47, .5, 1, 8).translate(0, .5, 0), cube = new T.BoxGeometry().translate(0, .5, 0);
  for (const [mesh, shape] of [[stem, cylinder], [box, cube]] as const) {
    expect(mesh.geometry.hasAttribute('normal')).toBe(false);
    expect(mesh.geometry.attributes.position.array).toEqual(shape.attributes.position.array);
    expect(mesh.geometry.index!.array).toEqual(shape.index!.array);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.layers.isEnabled(0)).toBe(false); // never painted
  }
});

it('4: one source for three belts, each with the tint its literal had', () => {
  const shaders = journeyBelts().map(({ material }) => {
    const shader = { uniforms: {} as Record<string, T.IUniform>, vertexShader: '', fragmentShader: 'void main(){\n#include <opaque_fragment>\n}' };
    material.onBeforeCompile(shader as unknown as T.WebGLProgramParametersWithUniforms, {} as T.WebGLRenderer);
    return shader;
  });
  expect(shaders.map(s => s.uniforms.beltTint.value)).toEqual([.61, .704, .798]);
  expect(new Set(shaders.map(s => s.fragmentShader)).size).toBe(1);
  expect(shaders[0].fragmentShader).toContain('uniform float beltTint;');
  expect(shaders[0].fragmentShader).toContain('min(.975,beltTint+');
  // The ascent has no far fields: no tint, and its own key.
  const [plain] = mountains(makeTestLevel());
  expect(plain.material.customProgramCacheKey()).not.toBe(journeyBelts()[0].material.customProgramCacheKey());
});

it('5: the leaves stay white through a whole ambush', () => {
  const bus = new EventBus<GameEvents>(), { mesh, update } = ambushRustle(bus, []);
  update(1);
  bus.emit('ambush', { groupId: 3, pos: { x: 0, y: 0, z: 0 }, duration: .6 });
  let peak = 0;
  for (let i = 1; i <= 36; i++) {
    update(1 + i / 60);
    peak = Math.max(peak, mesh.count);
    expect(mesh.instanceColor!.array.every(v => v === 1)).toBe(true);
  }
  expect(peak).toBeGreaterThan(0);
  expect(mesh.instanceColor!.count).toBe(mesh.instanceMatrix.count);
});

it('6: the banks mirror the same live buffers and release only their own shell', () => {
  const { pond, sources, proxies } = shoreline();
  expect(proxies).toHaveLength(2);
  const kept = vi.fn(), freed = vi.fn();
  proxies.forEach((proxy, i) => {
    const source = sources[i], g = source.geometry;
    expect(Object.keys(proxy.geometry.attributes)).toEqual(['position']);
    expect(proxy.geometry.attributes.position).toBe(g.attributes.position);
    expect(proxy.geometry.index).toBe(g.index);
    expect(proxy.geometry.boundingBox).toBe(g.boundingBox);
    expect(proxy.geometry.drawRange).toEqual(g.drawRange);
    expect(proxy.position).toEqual(source.position);
    g.addEventListener('dispose', kept);
    proxy.geometry.addEventListener('dispose', freed);
  });
  pond.dispose();
  expect(freed).toHaveBeenCalledTimes(2);
  expect(kept).not.toHaveBeenCalled();
});
