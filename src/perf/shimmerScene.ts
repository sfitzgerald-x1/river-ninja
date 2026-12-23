// The scene half of the shimmer guard (shimmerScene.test.ts): takes a built world apart into triangles that know who drew
// them, finds those that lie in the same plane (coplanar.ts) and in view, and sums them up by place and by kind.
//
// The names matter as much as the search: a merged mesh of 100 000 triangles says nothing about which plank lies on which
// stone. So every drawing routine is wrapped while the world is built, and notes which triangles it wrote.
//
// Memory: the journey has about 2.6 million triangles. They are counted first and then written into typed arrays once;
// nothing is allocated per triangle and no mesh is copied.
import * as T from 'three';
import type { Vec3 } from '../core/math';
import type { InkWorldRenderer } from '../render/world';
import { Forms } from '../render/world/forms';
import { Hamlet } from '../render/world/hamlet';
import { Waymarks } from '../render/world/waymarks';
import { coplanar, type Overlap, type Soup } from './coplanar';

// ---------------------------------------------------------------------------------------------- names for the triangles

/** Index range [from, to) of a merged geometry, and the routine that wrote it, e.g. `solid(dock)>landing>box`. */
interface Mark {
  from: number;
  to: number;
  routine: string;
}
/** What the wrappers need of a drawing kit: the index list it is writing (`Architecture.indices`, protected there). */
interface Kit {
  indices?: number[];
}
type Routine = (this: Kit, ...args: unknown[]) => unknown;
interface Ledger {
  /** the routines running now, outermost first */
  path: string[];
  /** the marks of the geometry each kit is writing */
  marks: WeakMap<Kit, Mark[]>;
}

/** `geometry.userData` key of the finished marks. */
const DRAWN_BY = 'drawnBy';
/** Routines nested deeper than this are not named: `solid(dock)>landing>box` is enough to find the line. */
const NAME_DEPTH = 3;
/** Not named: they only run the drawing routines they are given, and would use up one of the three levels. */
const UNNAMED = new Set(['constructor', 'mesh', 'markProp']);

/**
 * From now on every drawing routine of Forms, Waymarks, Hamlet and their parents leaves its name and its solid's tag on
 * the triangles it writes. Call it before the world is built. Returns the undo, which restores the original prototypes.
 */
export function nameRoutines(): () => void {
  const ledger: Ledger = { path: [], marks: new WeakMap() };
  const originals: { proto: object; name: string; descriptor: PropertyDescriptor }[] = [];
  for (const proto of kitPrototypes())
    for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(proto))) {
      if (typeof descriptor.value !== 'function' || UNNAMED.has(name)) continue;
      const original = descriptor.value as Routine;
      const value = name === 'geometry' ? handOverMarks(original, ledger) : markTriangles(name, original, ledger);
      originals.push({ proto, name, descriptor });
      Object.defineProperty(proto, name, { ...descriptor, value });
    }
  return () => {
    for (const { proto, name, descriptor } of originals) Object.defineProperty(proto, name, descriptor);
  };
}

/** The prototypes of the three kits and of all their parents, each once. */
function kitPrototypes(): Set<object> {
  const protos = new Set<object>();
  for (const kit of [Forms, Waymarks, Hamlet])
    for (let proto: object = kit.prototype; proto !== Object.prototype; proto = Object.getPrototypeOf(proto) as object) protos.add(proto);
  return protos;
}

/** `geometry()` ends a batch: its marks go with the finished geometry, and the kit starts the next one with none. */
function handOverMarks(original: Routine, { marks }: Ledger): Routine {
  return function (...args) {
    const finished = marks.get(this) ?? [];
    marks.set(this, []);
    const geometry = original.apply(this, args) as T.BufferGeometry;
    geometry.userData[DRAWN_BY] = finished;
    return geometry;
  };
}

function markTriangles(name: string, original: Routine, { path, marks }: Ledger): Routine {
  return function (...args) {
    if (path.length >= NAME_DEPTH) return original.apply(this, args);
    const from = this.indices?.length ?? 0;
    const subject = subjectOf(args[0]);
    path.push(subject ? `${name}(${subject})` : name);
    try {
      return original.apply(this, args);
    } finally {
      const to = this.indices?.length ?? 0;
      if (to > from) {
        const written = marks.get(this) ?? [];
        written.push({ from, to, routine: path.join('>') });
        marks.set(this, written);
      }
      path.pop();
    }
  };
}

/** What a routine was asked to draw: the tag of its solid or decor (of the first one, for a list), else its kind. */
function subjectOf(argument: unknown): string {
  const subject: unknown = Array.isArray(argument) ? argument[0] : argument;
  if (!subject || typeof subject !== 'object') return '';
  const { tag, kind, material } = subject as { tag?: unknown; kind?: unknown; material?: unknown };
  const name = tag ?? kind ?? material;
  return typeof name === 'string' ? name : '';
}

// ------------------------------------------------------------------------------------------------- what the world draws

/** The private fields of InkWorldRenderer (and of its Village and Range) that are read here. The guard needs to know
 *  which part of the renderer owns a mesh, and where ALL the village's houses stand: neither is public. */
interface WorldInside extends Readonly<Record<string, unknown>> {
  root: T.Group;
  rubble: T.Mesh[];
  formMaterial: T.Material | null;
  village?: {
    batches: Map<string, T.InstancedMesh>;
    range: { columns: Map<number, Map<number, { key: string; transform: T.Matrix4 }[]>> };
  };
}

/** The renderer's fields that own meshes. The first one that leads to a mesh names it. (Fields a renderer does not have
 *  are passed over: `bars` and `patio` exist on some branches only.) */
const PARTS = [
  ...['forest', 'grove', 'stems', 'village', 'sky', 'clouds', 'hearth', 'rustle', 'mistBed', 'leaves', 'gates', 'bars'],
  ...['patio', 'rites', 'ponds', 'vineMeshes'],
];
/** Parts that move, are soft-edged or are built of crossing cards: they are not solid surfaces that can lie on another. */
const LEFT_OUT = new Set(['forest', 'grove', 'sky', 'clouds', 'hearth', 'rustle', 'mistBed', 'leaves', 'vineMeshes', 'ponds']);
/** Keys that lead from a part back to the whole scene, which would then all belong to that part. */
const LEADS_BACK = new Set(['sight', 'fade', 'level', 'terrain', 'renderer', 'scene', 'root', 'parent']);
/** How many fields deep a part's meshes are looked for. */
const OWNER_DEPTH = 3;
/** m: a mesh with a larger radius is a backdrop (the sky dome, the painted mountains), not something to stand near. */
const BACKDROP_RADIUS = 900;

/** The world's triangles with the name of whoever drew each: `labels[labelOf[i]]`. */
export interface DrawnFaces extends Soup {
  labels: string[];
  labelOf: Uint32Array;
  /** triangles per mesh name, for the log */
  kept: Record<string, number>;
  /** triangles per reason, for the log */
  leftOut: Record<string, number>;
}

/** One mesh to take in. */
interface Item {
  mesh: T.Mesh;
  name: string;
  /** triangles of one copy */
  faces: number;
  /** how often it stands in the world: more than once for instanced meshes */
  copies: number;
  /** the copies' transforms when the mesh itself does not hold them all */
  placed?: readonly T.Matrix4[];
  twoSided: boolean;
}

/** All solid surfaces of a built world, in world space. */
export function gatherFaces(world: InkWorldRenderer, scene: T.Scene): DrawnFaces {
  scene.updateMatrixWorld(true);
  const { items, kept, leftOut } = listItems(world as unknown as WorldInside, scene);
  const total = items.reduce((sum, item) => sum + item.faces * item.copies, 0);
  const xyz = new Float32Array(total * 9);
  const both = new Uint8Array(total);
  const labelOf = new Uint32Array(total);
  const labels = new Labels();
  let start = 0;
  for (const item of items) {
    const end = start + item.faces * item.copies;
    writeCorners(item, xyz, start * 9);
    if (item.twoSided) both.fill(1, start, end);
    writeLabels(item, labels, labelOf, start);
    start = end;
  }
  return { xyz, both, labels: labels.names, labelOf, kept, leftOut };
}

function listItems(inside: WorldInside, scene: T.Scene): { items: Item[] } & Pick<DrawnFaces, 'kept' | 'leftOut'> {
  const owners = ownersOf(inside, scene);
  const houses = housesOf(inside);
  const radii = new Map<unknown, number>();
  const items: Item[] = [];
  const kept: Record<string, number> = {};
  const leftOut: Record<string, number> = {};
  scene.traverse((object) => {
    const mesh = object as T.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const { index, attributes } = mesh.geometry;
    const faces = (index ? index.count : attributes.position.count) / 3;
    const placed = houses.get(mesh);
    const copies = placed ? placed.length : isInstanced(mesh) ? mesh.count : 1;
    const owner = owners.get(mesh) ?? '';
    // (the village's meshes are hidden until a camera comes near: their houses are known from its own list)
    const reason = !placed && !isShown(mesh) ? 'hidden' : whyLeftOut(mesh, material, owner, radii);
    const name = nameOf(mesh, material, owner, inside);
    const tally = reason ? leftOut : kept;
    tally[reason || name] = (tally[reason || name] ?? 0) + faces * copies;
    if (!reason) items.push({ mesh, name, faces, copies, placed, twoSided: material.side === T.DoubleSide });
  });
  return { items, kept, leftOut };
}

/** Is the mesh itself drawn now? Not e.g. a gate's torn talismans, which lie on one spot until the gate opens. (A MATERIAL
 *  that waits for its painting is no reason to skip: it shows a moment later.) */
function isShown(mesh: T.Object3D): boolean {
  for (let object: T.Object3D | null = mesh; object; object = object.parent) if (!object.visible) return false;
  return true;
}

const isInstanced = (mesh: T.Mesh): mesh is T.InstancedMesh => (mesh as T.InstancedMesh).isInstancedMesh === true;

/** The renderer's shaders are recognised by a uniform only they have. */
const hasUniform = (material: T.Material, name: string): boolean => !!(material as T.ShaderMaterial).uniforms?.[name];

/** Why a mesh is not a solid surface the player sees, or '' when it is one. */
function whyLeftOut(mesh: T.Mesh, material: T.Material, owner: string, radii: Map<unknown, number>): string {
  if (!(mesh.layers.mask & 1) || /shadow/.test(mesh.name)) return 'shadow only';
  if (LEFT_OUT.has(owner)) return owner;
  if (material.transparent) return 'transparent';
  if (hasUniform(material, 'flow')) return 'water';
  return radiusOf(mesh.geometry, radii) > BACKDROP_RADIUS ? 'backdrop' : '';
}

/** Radius over ALL vertices, whatever bounds the renderer set by hand. Remembered per vertex list: the terrain's tiles
 *  share a single large one. */
function radiusOf(geometry: T.BufferGeometry, radii: Map<unknown, number>): number {
  const vertices = geometry.attributes.position;
  let radius = radii.get(vertices);
  if (radius === undefined) {
    geometry.computeBoundingSphere();
    radius = geometry.boundingSphere?.radius ?? 0;
    radii.set(vertices, radius);
  }
  return radius;
}

function nameOf(mesh: T.Mesh, material: T.Material, owner: string, { rubble, formMaterial }: WorldInside): string {
  if (mesh.name || owner) return mesh.name || owner;
  if (mesh.geometry.userData[DRAWN_BY]) return rubble.includes(mesh) ? 'forms detail' : 'forms';
  if (material === formMaterial) return 'form';
  if (hasUniform(material, 'pathMap')) return 'terrain';
  return `${material.type}#${material.id}`; // (the id keeps unnamed neighbours apart; kindOf drops it)
}

/** Which part of the renderer each mesh belongs to. */
function ownersOf(inside: WorldInside, scene: T.Scene): Map<T.Object3D, string> {
  const owners = new Map<T.Object3D, string>();
  const claim = (value: unknown, part: string, depth: number): void => {
    if (!value || typeof value !== 'object' || depth > OWNER_DEPTH) return;
    if (value instanceof T.Object3D) {
      if (value === inside.root || value === scene) return;
      value.traverse((object) => {
        if (!owners.has(object)) owners.set(object, part);
      });
      return;
    }
    if (ArrayBuffer.isView(value) || value instanceof T.Material || value instanceof T.BufferGeometry) return;
    for (const [key, child] of entriesOf(value)) if (!LEADS_BACK.has(String(key))) claim(child, part, depth + 1);
  };
  for (const part of PARTS) claim(inside[part], part, 0);
  return owners;
}

function entriesOf(value: object): [unknown, unknown][] {
  if (value instanceof Map) return [...(value as Map<unknown, unknown>)];
  // (Array.from visits the holes too, as undefined: the renderer keeps some lists by slot number)
  if (Array.isArray(value)) return Array.from(value as unknown[], (child, i): [unknown, unknown] => [i, child]);
  return Object.entries(value);
}

/** Every house of the village by the mesh that draws it. The instanced meshes themselves are filled only near the camera
 *  (and there is none here), so the places come from the village's own list. */
function housesOf({ village }: WorldInside): Map<T.Object3D, T.Matrix4[]> {
  const houses = new Map<T.Object3D, T.Matrix4[]>();
  if (!village) return houses;
  for (const column of village.range.columns.values())
    for (const cell of column.values())
      for (const { key, transform } of cell) {
        const mesh = village.batches.get(key);
        if (!mesh) continue; // (an entry without a key only casts a shadow)
        const transforms = houses.get(mesh);
        if (transforms) transforms.push(transform);
        else houses.set(mesh, [transform]);
      }
  return houses;
}

/** Write the corners of every copy, in world space, from `xyz[out]` on. */
function writeCorners({ mesh, faces, copies, placed }: Item, xyz: Float32Array, out: number): void {
  const { index, attributes } = mesh.geometry;
  const corner = new T.Vector3();
  const toWorld = new T.Matrix4();
  const instance = new T.Matrix4();
  for (let copy = 0; copy < copies; copy++) {
    toWorld.copy(mesh.matrixWorld);
    if (placed) toWorld.multiply(placed[copy]);
    else if (isInstanced(mesh)) {
      mesh.getMatrixAt(copy, instance);
      toWorld.multiply(instance);
    }
    for (let k = 0; k < faces * 3; k++) {
      corner.fromBufferAttribute(attributes.position, index ? index.getX(k) : k).applyMatrix4(toWorld);
      xyz[out++] = corner.x;
      xyz[out++] = corner.y;
      xyz[out++] = corner.z;
    }
  }
}

/** Each different name once, by number. */
class Labels {
  readonly names: string[] = [];
  private readonly ids = new Map<string, number>();
  idOf(name: string): number {
    let id = this.ids.get(name);
    if (id === undefined) {
      id = this.names.push(name) - 1;
      this.ids.set(name, id);
    }
    return id;
  }
}

/** Name the triangles of every copy from `labelOf[start]` on. */
function writeLabels({ mesh, name, faces, copies }: Item, labels: Labels, labelOf: Uint32Array, start: number): void {
  labelOf.fill(labels.idOf(name), start, start + faces);
  // The innermost routine names a triangle: paint the long ranges first and the short ones over them. Where a routine only
  // passes its work on, both ranges are equal and the outer one, noted last, stays on top.
  const marks = (mesh.geometry.userData[DRAWN_BY] as Mark[] | undefined) ?? [];
  const longestFirst = [...marks].sort((p, q) => q.to - q.from - (p.to - p.from));
  for (const { from, to, routine } of longestFirst) labelOf.fill(labels.idOf(`${name}:${routine}`), start + from / 3, start + to / 3);
  for (let copy = 1; copy < copies; copy++) labelOf.copyWithin(start + copy * faces, start, start + faces);
}

// ---------------------------------------------------------------------------------------------------- places and kinds

/** m²: smaller overlaps of two triangles are specks. */
const MIN_PAIR_AREA = 4e-4;
/** m²: a larger overlap whose middle is hidden is also looked at in other points (findViewOfAny). What this still misses:
 *  an overlap smaller than this is judged by its middle alone, and on a larger one a gap in the cover can lie between
 *  the points when it is smaller than their grid (GRID_STEP, wider where GRID_POINTS would not be enough). */
const LARGE = 0.05;
/** m: how far the corners are pulled toward the middle (at most half the way), so that no ray starts on an edge. */
const PULL = 0.05;
/** m: the grid's points are at most this far apart, while GRID_POINTS are enough for that. */
const GRID_STEP = 0.5;
/** Most grid points tried on one overlap. */
const GRID_POINTS = 60;
/** m: corners closer together than this are one, and a grid point closer to an edge lies on it. */
const ON_EDGE = 0.001;
/** m²: smaller places are not worth a look. */
const MIN_PLACE_AREA = 0.01;
/** m: overlaps of the same two routines within a block of this size are one place. Blocks only group overlaps for the
 *  report: which ones count is decided before, and a kind's areas are the same wherever the blocks' edges run. */
const PLACE_SIZE = 16;

/** One spot where a surface of `a` lies on one of `b` (in the order of their names), facing `normal`. */
export interface Place {
  a: string;
  b: string;
  /** m² less than 15 mm apart, in view */
  area: number;
  /** m² less than 1 mm apart, in view */
  tight: number;
  /** the middle of its largest overlap in view */
  at: Vec3;
  normal: Vec3;
}

/** What tells whether anything solid stands between two points (PhysicsWorld, in the game). */
export interface Sight {
  lineOfSight(a: Vec3, b: Vec3): boolean;
}

/** The places in view, and how many overlaps were looked at and found in view, for the log. */
export interface FoundPlaces {
  /** all of them, also those too small to be worth a look: they can be the rest of a patch cut by a block's edge */
  places: Place[];
  overlaps: number;
  overlapsInView: number;
}

/** A place that is still being summed up. */
interface OpenPlace extends Place {
  /** weightOf its largest overlap in view, the one at `at` */
  weight: number;
  /** the view that saw its last overlap: most likely it sees the next one too */
  view: View;
}

/**
 * Find the surfaces that lie in the same plane where a player can see them, and join neighbouring overlaps of the same
 * two names into places. Every overlap is looked at by itself and dropped when it is hidden, BEFORE anything is summed:
 * what is buried in a wall neither adds to a visible place nor hides it. An overlap counts whole as soon as one point of it
 * is in view. The result does not depend on the order in which the triangles are listed (but for the last digits of a sum).
 */
export function findPlaces(faces: DrawnFaces, sight: Sight): FoundPlaces {
  const { labels, labelOf, both } = faces;
  // (by name, as in kindOf: the labels' own numbers follow the order in which the world was drawn)
  const names = [...labels].sort();
  const rankOf = labels.map((label) => names.indexOf(label));
  const open = new Map<string, OpenPlace>();
  let overlaps = 0;
  let overlapsInView = 0;
  // (about 383 000 overlaps on the journey: none of them is kept)
  const lookAt = (overlap: Overlap): void => {
    overlaps++;
    settleSide(overlap, both);
    const p = rankOf[labelOf[overlap.a]];
    const q = rankOf[labelOf[overlap.b]];
    const first = Math.min(p, q);
    const second = Math.max(p, q);
    const key = `${first}|${second}|${spotOf(overlap)}`;
    const place = open.get(key);
    const normal = { x: overlap.nx, y: overlap.ny, z: overlap.nz };
    const view = findViewOfAny(overlap, normal, sight, place?.view);
    if (!view) return;
    overlapsInView++;
    const { area, tight, x, y, z } = overlap;
    const weight = weightOf(overlap);
    if (!place) {
      open.set(key, { a: names[first], b: names[second], area, tight, at: { x, y, z }, normal, weight, view });
      return;
    }
    place.area += area;
    place.tight += tight;
    place.view = view;
    if (comesFirst(weight, overlap, place.weight, place.at)) Object.assign(place, { at: { x, y, z }, normal, weight });
  };
  coplanar(faces, MIN_PAIR_AREA, lookAt, LARGE);
  const places = [...open]
    .sort(([p], [q]) => (p < q ? -1 : 1))
    .map(([, { a, b, area, tight, at, normal }]): Place => ({ a, b, area, tight, at, normal }));
  return { places, overlaps, overlapsInView };
}

/** Two steep surfaces drawn from both sides have no front: coplanar gives them the side of the one it measures on, and the
 *  triangles of one wall can be wound either way. Turn the normal (in place: the overlap is ours) to a side that depends on
 *  the wall's direction only, or one wall would fall into two places. */
function settleSide(overlap: Overlap, both: Uint8Array): void {
  if (!both[overlap.a] || !both[overlap.b] || Math.abs(overlap.ny) > 0.5) return;
  // (0.123: an odd slant, so that no common wall direction lies on the border between the two sides)
  if (overlap.nx + overlap.nz * 0.123 >= 0) return;
  overlap.nx = -overlap.nx;
  overlap.ny = -overlap.ny;
  overlap.nz = -overlap.nz;
}

/** Key of the way an overlap faces and of the block it lies in. */
function spotOf({ x, y, z, nx, ny, nz }: Overlap): string {
  const facing = `${Math.round(nx * 4)},${Math.round(ny * 4)},${Math.round(nz * 4)}`;
  return `${facing}|${Math.floor(x / PLACE_SIZE)},${Math.floor(y / PLACE_SIZE)},${Math.floor(z / PLACE_SIZE)}`;
}

/** Ranks overlaps and places: the largest tight area first; without one, the largest. In whole 1e-8 m², because equal
 *  areas differ in their last digits when they are computed or summed in another order. */
const weightOf = ({ area, tight }: { area: number; tight: number }): number => Math.round((tight + area * 1e-3) * 1e8);

/** Is `at` to be preferred to `best`? The heavier one is; at equal weights the smaller x, then y, then z, never the one
 *  that happened to be found first. */
function comesFirst(weight: number, at: Vec3, bestWeight: number, best: Vec3): boolean {
  if (weight !== bestWeight) return weight > bestWeight;
  if (at.x !== best.x) return at.x < best.x;
  if (at.y !== best.y) return at.y < best.y;
  return at.z < best.z;
}

/** A camera position tried around an overlap (m). */
interface View {
  /** 1: on the side the normal points to, -1: on the other */
  side: 1 | -1;
  dx: number;
  dz: number;
  /** height above a lying surface */
  above: number;
}
const DISTANCES = [
  { away: 4, above: 1.7 },
  { away: 14, above: 3 },
];
const DIRECTIONS = 12;
const VIEWS = ([1, -1] as const).flatMap((side) =>
  Array.from({ length: DIRECTIONS }, (_, i) => (i / DIRECTIONS) * 2 * Math.PI).flatMap((angle) =>
    DISTANCES.map(({ away, above }): View => ({ side, dx: Math.sin(angle) * away, dz: Math.cos(angle) * away, above })),
  ),
);

/** Can a camera at a player's height see this position on a surface facing `normal`? Many overlaps are buried inside a
 *  wall or under a floor. */
export function canBeSeen({ at, normal }: Pick<Place, 'at' | 'normal'>, sight: Sight): boolean {
  return findView(at, normal, sight) !== undefined;
}

/** A view that sees this position, if there is one. `hint` is tried first: it saves rays, but never changes whether a view
 *  is found. */
function findView(at: Vec3, normal: Vec3, sight: Sight, hint?: View): View | undefined {
  if (hint && isSeenFrom(hint, at, normal, sight)) return hint;
  return VIEWS.find((view) => view !== hint && isSeenFrom(view, at, normal, sight));
}

/** A view of an overlap: of its middle or, when that is hidden and the overlap is LARGE (then it has an outline), of any
 *  other point tried on it. The first one in view settles it. */
function findViewOfAny(overlap: Overlap, normal: Vec3, sight: Sight, hint?: View): View | undefined {
  const view = findView(overlap, normal, sight, hint);
  if (view || !overlap.outline) return view;
  const corners = distinctCorners(overlap.outline);
  const viewAmong = (points: readonly Vec3[]): View | undefined => findViewAmong(points, normal, sight, hint);
  return viewAmong(pulledIn(corners, overlap)) ?? viewAmong(gridOn(corners, overlap, normal));
}

function findViewAmong(points: readonly Vec3[], normal: Vec3, sight: Sight, hint?: View): View | undefined {
  for (const point of points) {
    const view = findView(point, normal, sight, hint);
    if (view) return view;
  }
  return undefined;
}

const distance = (p: Vec3, q: Vec3): number => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);

/** The outline's corners without repetitions: clipping can leave the same corner twice. */
function distinctCorners(outline: readonly number[]): Vec3[] {
  const corners: Vec3[] = [];
  for (let k = 0; k < outline.length; k += 3) {
    const corner = { x: outline[k], y: outline[k + 1], z: outline[k + 2] };
    if (corners.every((other) => distance(other, corner) > ON_EDGE)) corners.push(corner);
  }
  return corners;
}

/** The corners, each moved PULL toward the middle. */
function pulledIn(corners: readonly Vec3[], middle: Vec3): Vec3[] {
  return corners.map((corner) => {
    const t = Math.min(0.5, PULL / distance(corner, middle));
    return { x: corner.x + (middle.x - corner.x) * t, y: corner.y + (middle.y - corner.y) * t, z: corner.z + (middle.z - corner.z) * t };
  });
}

/** Points in even rows along the longest edge of a convex outline, at most GRID_POINTS: the step widens until they are. */
function gridOn(corners: readonly Vec3[], { x, y, z, area }: Overlap, normal: Vec3): Vec3[] {
  const nextTo = (i: number): Vec3 => corners[(i + 1) % corners.length];
  const lengths = corners.map((corner, i) => distance(corner, nextTo(i)));
  const longest = lengths.indexOf(Math.max(...lengths));
  const from = corners[longest];
  const to = nextTo(longest);
  // 2D coordinates around the middle: s along the longest edge, t across it
  const s = { x: (to.x - from.x) / lengths[longest], y: (to.y - from.y) / lengths[longest], z: (to.z - from.z) / lengths[longest] };
  const t = { x: normal.y * s.z - normal.z * s.y, y: normal.z * s.x - normal.x * s.z, z: normal.x * s.y - normal.y * s.x };
  const along = (axis: Vec3, p: Vec3): number => (p.x - x) * axis.x + (p.y - y) * axis.y + (p.z - z) * axis.z;
  const flat = corners.map((corner): [number, number] => [along(s, corner), along(t, corner)]);
  for (let step = Math.max(GRID_STEP, Math.sqrt(area / GRID_POINTS)); ; step *= 1.1) {
    const points: Vec3[] = [];
    for (const v of evenly(flat.map(([, across]) => across), step))
      for (const u of evenly(flat.map(([lengthwise]) => lengthwise), step))
        if (isInside(flat, u, v)) points.push({ x: x + s.x * u + t.x * v, y: y + s.y * u + t.y * v, z: z + s.z * u + t.z * v });
    if (points.length <= GRID_POINTS) return points;
  }
}

/** The middles of equal parts, each at most `step` long, of the range the values span. */
function evenly(values: readonly number[], step: number): number[] {
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  const parts = Math.max(1, Math.ceil(span / step));
  return Array.from({ length: parts }, (_, i) => low + ((i + 0.5) / parts) * span);
}

/** Does (u, v) lie inside the convex polygon, off its edges? Inside is, for every edge, the side of the middle (0, 0). */
function isInside(polygon: readonly [number, number][], u: number, v: number): boolean {
  return polygon.every(([pu, pv], i) => {
    const [qu, qv] = polygon[(i + 1) % polygon.length];
    const du = qu - pu;
    const dv = qv - pv;
    const middle = dv * pu - du * pv;
    const point = du * (v - pv) - dv * (u - pu);
    return point * Math.sign(middle) > ON_EDGE * Math.hypot(du, dv);
  });
}

function isSeenFrom({ side, dx, dz, above }: View, at: Vec3, normal: Vec3, sight: Sight): boolean {
  const dy = Math.abs(normal.y) > 0.7 ? above : 0.6;
  if ((dx * normal.x + dy * normal.y + dz * normal.z) * side <= 0.1) return false; // (behind the surface)
  // start a little off the surface, or it hides itself
  const off = 0.06 * side;
  const from = { x: at.x + normal.x * off, y: at.y + normal.y * off, z: at.z + normal.z * off };
  return sight.lineOfSight(from, { x: from.x + dx, y: from.y + dy, z: from.z + dz });
}

/** All places where the same two routines meet. */
export interface Kind {
  /** how many are larger than MIN_PLACE_AREA; 1 when none is */
  places: number;
  /** m² less than 15 mm apart, over all places, also the small ones: from far away this can flicker */
  area: number;
  /** the part of `area` less than 1 mm apart: this can flicker from close by */
  tight: number;
  /** the place with the largest tight area; without one, the largest place */
  at: Vec3;
}

/** Between the two names of a kind. */
export const LIES_ON = ' <> ';

/** The two names without material ids (they change from build to build), always in the same order. */
export function kindOf({ a, b }: Pick<Place, 'a' | 'b'>): string {
  const plain = (name: string): string => name.replace(/#\d+/, '');
  return [plain(a), plain(b)].sort().join(LIES_ON);
}

/** Sum the places by kind; kinds with less than `minArea` m² (under 15 mm apart) in all are dropped. Small places are not
 *  counted, but their areas are: a block's edge can cut a sliver off a patch. */
export function sumKinds(places: readonly Place[], minArea: number): Map<string, Kind> {
  const kinds = new Map<string, Kind & { weight: number }>();
  for (const place of places) {
    const name = kindOf(place);
    const weight = weightOf(place);
    let kind = kinds.get(name);
    if (!kind) kinds.set(name, (kind = { places: 0, area: 0, tight: 0, at: place.at, weight }));
    if (place.area > MIN_PLACE_AREA) kind.places++;
    kind.area += place.area;
    kind.tight += place.tight;
    if (comesFirst(weight, place.at, kind.weight, kind.at)) {
      kind.weight = weight;
      kind.at = place.at;
    }
  }
  for (const kind of kinds.values()) kind.places = Math.max(kind.places, 1);
  return new Map([...kinds].filter(([, kind]) => kind.area >= minArea));
}
