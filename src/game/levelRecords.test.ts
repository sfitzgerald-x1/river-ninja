// RECORDS THAT HANG ON A BUILT LEVEL. The public site does not build its level, it reads a file of it (prebuiltLevel.ts). What a
// build keeps beside the level (a WeakMap keyed by the level or by one of its parts, a list in a module) is not in that file, so
// whoever asks for it after loading gets nothing and falls back in silence: right in every test, wrong on the site. The file
// brings back the records in RESTORED and no others. Two guards, for the code that runs after loading:
//   A. by its imports: nothing it takes from src/world may read any other record;
//   B. by running it on the level as built and on the same level read back: the same answers, and no record asked for in vain.
import * as T from 'three';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BarredGates, courtFloorOf, memberIds } from '../core/barredGates';
import { tunnelHeadroom } from '../core/camera';
import type { Actor, GameEvents, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { EventBus } from '../core/events';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { box3, boxCenter, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { makeTestLevel } from '../core/testLevel';
import { rememberAuthoredZones } from '../mechanics/archer';
import { prepareNav } from '../mechanics/enemies';
import { serveShippedAssets, stubCanvas } from '../perf/headless';
import { InkVfx } from '../render/vfx';
import { InkWorldRenderer } from '../render/world';
import { cemeterySolids } from '../render/world/cemetery';
import { buildJourney } from '../world';
import { chapterEnd } from './chapter';
import { CrossingHints } from './crossingHints';
import { debugSections } from './debugStart';
import { Pickups } from './pickups';
import { parsePrebuilt, prebuiltJson } from './prebuiltLevel';
import { components } from './registry';
import { resumePoint, resumePointsOf, routeFacts, searchReturnPose, shrineInReach } from './resume';
import { fortGroups } from './runSave';
import { ThresholdHeal, type ThresholdPlayer } from './threshold';

/**
 * The levels guard B runs. THE AUTHOR OF A NEW LEVEL adds a line here BEFORE it goes live: `set` turns his switches on and
 * returns what puts them back, e.g.
 *   { name: 'my valley', set: () => { const was = MY_VALLEY.on; MY_VALLEY.on = true; return () => void (MY_VALLEY.on = was); } },
 * They stay set while the level is built, drawn and played.
 */
export const VARIANTS: { name: string; set: () => () => void }[] = [{ name: 'as shipped', set: () => () => {} }];

/** The records the file brings back (parsePrebuilt), as `file#name`. Add one here only together with the code that restores it. */
const RESTORED: readonly string[] = ['src/world/stretch.ts#STRETCH_OF'];

/** Imports allowed to read records: the registry takes the level builders, to BUILD a level where there is no file for it (the
 *  dev server, another seed). Whatever they read, the same build has just written. */
const ALLOWED: Record<string, readonly string[]> = { 'src/game/registry.ts': ['buildAscent', 'buildJourney'] };

// ---- A. by the imports ---------------------------------------------------------------------------------------------------------

type Sources = Record<string, string>;
/** A name taken from another file; '*' = the whole module. */
interface Taken {
  from: string;
  name: string;
}
interface Module {
  ast: ts.SourceFile;
  /** top-level values by name */
  declared: Map<string, ts.Node>;
  imports: Map<string, Taken>;
  /** what `export { a as b }` (no `from`) and `export { a as b } from` give out */
  exported: Map<string, { from?: string; name: string }>;
  stars: string[];
  /** every value taken from another file, a worker's or a late import's too */
  taken: Taken[];
  /** imports whose file is not written out */
  unclear: string[];
}

/** Everything the game ships, by path from the root. A shipping file that imports one left out here fails as unreadable. */
const shipped = (): Sources => {
  const raw = import.meta.glob(
    ['/src/**/*.ts', '!/src/**/*.test.ts', '!/src/**/*.testkit.ts', '!/src/**/*.bench.ts', '!/src/poc/**', '!/src/game/prebuiltBuild.ts'],
    { query: '?raw', import: 'default', eager: true },
  ) as Sources;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.slice(1), v]));
};

const ASSET = /\.(css|json|webp|png|jpe?g|svg|glb|glsl|mp3|ogg|wav|woff2?)$/;
/** The source file `spec` names: null = a package or an asset (no code of ours), undefined = cannot tell. */
function fileOf(src: Sources, from: string, spec: string): string | null | undefined {
  if (!/^[./]/.test(spec)) return null;
  const path = spec.startsWith('/') ? [] : from.split('/').slice(0, -1);
  const bare = spec.replace(/\?.*$/, '');
  for (const part of bare.split('/')) {
    if (part === '..') path.pop();
    else if (part && part !== '.') path.push(part);
  }
  const p = path.join('/');
  return [p, `${p}.ts`, `${p}/index.ts`].find((f) => Object.hasOwn(src, f)) ?? (ASSET.test(bare) ? null : undefined);
}

function boundNames(n: ts.BindingName): string[] {
  if (ts.isIdentifier(n)) return [n.text];
  return n.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : boundNames(e.name)));
}

function parse(file: string, text: string): Module {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
  const m: Module = { ast, declared: new Map(), imports: new Map(), exported: new Map(), stars: [], taken: [], unclear: [] };
  for (const s of ast.statements) {
    if (ts.isImportDeclaration(s)) {
      const from = (s.moduleSpecifier as ts.StringLiteral).text;
      const c = s.importClause;
      if (c?.isTypeOnly) continue;
      const take = (local: string, name: string) => {
        m.imports.set(local, { from, name });
        m.taken.push({ from, name });
      };
      if (!c) m.taken.push({ from, name: '*' });
      if (c?.name) take(c.name.text, 'default');
      const named = c?.namedBindings;
      if (named && ts.isNamespaceImport(named)) take(named.name.text, '*');
      else if (named) for (const e of named.elements) if (!e.isTypeOnly) take(e.name.text, (e.propertyName ?? e.name).text);
    } else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) continue;
      const from = s.moduleSpecifier && (s.moduleSpecifier as ts.StringLiteral).text;
      const give = (as: string, name: string) => {
        m.exported.set(as, { from, name });
        if (from !== undefined) m.taken.push({ from, name });
      };
      if (!s.exportClause) {
        m.stars.push(from!);
        m.taken.push({ from: from!, name: '*' });
      } else if (ts.isNamespaceExport(s.exportClause)) give(s.exportClause.name.text, '*');
      else for (const e of s.exportClause.elements) if (!e.isTypeOnly) give(e.name.text, (e.propertyName ?? e.name).text);
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) for (const n of boundNames(d.name)) m.declared.set(n, d);
    } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) {
      // (an overload has no body: the last declaration, the one with it, stays)
      m.declared.set(s.name.text, s);
    }
  }
  if (/\bimport\s*\(|\bimport\.meta\.(url|glob)/.test(text)) {
    const late = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const a = n.arguments[0];
        if (a && ts.isStringLiteralLike(a)) m.taken.push({ from: a.text, name: '*' });
        else m.unclear.push(n.getText(ast));
      } else if (ts.isNewExpression(n) && n.expression.getText(ast) === 'URL' && n.arguments?.[1]?.getText(ast) === 'import.meta.url') {
        const a = n.arguments[0];
        if (!ts.isStringLiteralLike(a)) m.unclear.push(n.getText(ast));
        else if (/\.[jt]s$/.test(a.text)) m.taken.push({ from: a.text, name: '*' }); // a worker
      } else if (ts.isPropertyAccessExpression(n) && n.getText(ast) === 'import.meta.glob') m.unclear.push('import.meta.glob');
      ts.forEachChild(n, late);
    };
    late(ast);
  }
  return m;
}

/** A top-level value that is empty or open until somebody fills it: a `let`, an empty list, map or object. */
function filledLater(n: ts.Node): boolean {
  if (!ts.isVariableDeclaration(n)) return false;
  if (!(ts.getCombinedNodeFlags(n) & ts.NodeFlags.Const)) return true;
  let v = n.initializer;
  while (v && (ts.isAsExpression(v) || ts.isSatisfiesExpression(v) || ts.isParenthesizedExpression(v))) v = v.expression;
  if (!v) return true;
  if (ts.isArrayLiteralExpression(v)) return !v.elements.length;
  if (ts.isObjectLiteralExpression(v)) return !v.properties.length;
  return ts.isNewExpression(v) && /^(Map|Set)$/.test(v.expression.getText()) && !v.arguments?.length;
}

/**
 * Follow every value import from `main.ts` on, as far as src/world, and there every name an imported value uses, through
 * all of src/world. A name counts wherever it is written (one that a parameter hides too): rather one alarm too many. What cannot
 * be told is a problem as well.
 */
function readByImports(src: Sources, allowed: Record<string, readonly string[]> = {}) {
  const modules = new Map<string, Module>();
  const moduleOf = (file: string): Module => {
    let m = modules.get(file);
    if (!m) modules.set(file, (m = parse(file, src[file])));
    return m;
  };
  const inWorld = (file: string) => file.startsWith('src/world/');
  /** where the value `name`, as `file` exports it, is written */
  const find = (file: string, name: string, tried = new Set<string>()): { file: string; name: string } | null => {
    if (tried.has(`${file}#${name}`)) return null;
    tried.add(`${file}#${name}`);
    const m = moduleOf(file);
    const on = (t: Taken) => {
      const f = fileOf(src, file, t.from);
      return f ? find(f, t.name, tried) : null;
    };
    const out = m.exported.get(name);
    if (out?.from !== undefined) return on({ from: out.from, name: out.name });
    const local = out?.name ?? name;
    if (m.declared.has(local)) return { file, name: local };
    const imported = out && m.imports.get(local);
    if (imported) return on(imported);
    for (const from of m.stars) {
      const hit = on({ from, name });
      if (hit) return hit;
    }
    return null;
  };

  const restored = new Set<string>();
  const recordsBehind = (file: string, name: string): string[] => {
    const found: string[] = [];
    const seen = new Set<string>();
    const follow = (f: string, n: string): void => {
      if (n === '*') return void found.push(`takes all of ${f}, so it cannot be told what it reads: import the names`);
      const at = find(f, n);
      if (!at) return void found.push(`cannot find ${n} in ${f}, so it cannot be told what it reads`);
      if (inWorld(at.file)) visit(at.file, at.name);
    };
    const visit = (f: string, n: string): void => {
      const id = `${f}#${n}`;
      if (seen.has(id)) return;
      seen.add(id);
      if (RESTORED.includes(id)) return void restored.add(id);
      const m = moduleOf(f);
      const top = m.declared.get(n)!;
      const { line } = m.ast.getLineAndCharacterOfPosition(top.getStart(m.ast));
      const where = `${n} (${f}:${line + 1})`;
      if (filledLater(top)) found.push(`reads ${where}, which a build fills and the prebuilt file does not carry`);
      const walk = (x: ts.Node): void => {
        if (ts.isHeritageClause(x) && x.token === ts.SyntaxKind.ImplementsKeyword) return;
        if (ts.isExpressionWithTypeArguments(x)) return walk(x.expression); // (`extends Base` is a value, though it counts as a type)
        if (ts.isTypeNode(x) || ts.isMetaProperty(x)) return;
        if (ts.isPropertyAccessExpression(x)) return walk(x.expression);
        if (ts.isCallExpression(x) && x.expression.kind === ts.SyntaxKind.ImportKeyword)
          found.push(`loads a module in ${where}, so it cannot be told what it reads`);
        if (!ts.isIdentifier(x)) return void ts.forEachChild(x, walk);
        const p = x.parent;
        // the name of a member is no use of a value
        const member = ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isAccessor(p) || ts.isEnumMember(p);
        if (member && p.name === x) return;
        if (ts.isBindingElement(p) && p.propertyName === x) return;
        const imported = m.imports.get(x.text);
        if (m.declared.has(x.text)) visit(f, x.text);
        else if (imported) {
          const from = fileOf(src, f, imported.from);
          if (from === undefined) found.push(`uses ${x.text} from ${imported.from} in ${where}: no such source file`);
          else if (from && inWorld(from)) follow(from, imported.name);
        } else if (x.text === 'WeakMap' || x.text === 'WeakSet') found.push(`reads ${where}, a ${x.text} the prebuilt file does not carry`);
      };
      walk(top);
    };
    follow(file, name);
    return [...new Set(found)];
  };

  const problems: string[] = [];
  const reached = new Set(['src/game/main.ts']);
  // (a Set hands out what is added while it is walked)
  for (const file of reached) {
    const m = moduleOf(file);
    for (const u of m.unclear) problems.push(`${file}: cannot tell what ${u} loads`);
    for (const { from, name } of m.taken) {
      const target = fileOf(src, file, from);
      if (target === null) continue;
      if (target === undefined) problems.push(`${file} imports ${name} from ${from}: no such source file`);
      else if (!inWorld(target)) reached.add(target);
      else if (!allowed[file]?.includes(name))
        for (const why of recordsBehind(target, name)) problems.push(`${file} imports ${name} from ${target}: it ${why}`);
    }
  }
  return { problems, reached, restored };
}

// ---- B. by running both levels ------------------------------------------------------------------------------------------------

type LevelRecord = WeakMap<WeakKey, unknown> | WeakSet<WeakKey>;

/** `level` and every object in it. */
function partsOf(level: Level): Set<WeakKey> {
  const parts = new Set<WeakKey>([level]);
  for (const o of parts) {
    if (Array.isArray(o) && typeof o[0] === 'number') continue; // the heights
    for (const v of Object.values(o)) if (v && typeof v === 'object') parts.add(v as object);
  }
  return parts;
}

/** Build a level and note every WeakMap and WeakSet that has an entry for it, or for a part of it, when the build is done. */
function recording(build: () => Level): { level: Level; records: Set<LevelRecord> } {
  const filled = new Map<LevelRecord, Set<WeakKey>>();
  const note = (r: LevelRecord, key: WeakKey) => {
    const keys = filled.get(r);
    if (keys) keys.add(key);
    else filled.set(r, new Set([key]));
  };
  const { set } = WeakMap.prototype;
  const { add } = WeakSet.prototype;
  let level: Level;
  try {
    WeakMap.prototype.set = function (this: WeakMap<WeakKey, unknown>, key: WeakKey, value: unknown) {
      note(this, key);
      return set.call(this, key, value);
    };
    WeakSet.prototype.add = function (this: WeakSet<WeakKey>, key: WeakKey) {
      note(this, key);
      return add.call(this, key);
    };
    level = build();
  } finally {
    WeakMap.prototype.set = set;
    WeakSet.prototype.add = add;
  }
  const parts = partsOf(level);
  const records = new Set<LevelRecord>();
  for (const [r, keys] of filled) for (const k of keys) if (parts.has(k) && r.has(k)) records.add(r);
  return { level, records };
}

interface Watched<R> {
  value: R;
  /** who asked one of the records for something it has not got */
  inVain: string[];
  /** how often one of them had the answer */
  answered: number;
}
/** Run `consumer` on the level read back, and watch what it asks of `records` about that level and its parts. */
async function watching<R>(records: ReadonlySet<LevelRecord>, loaded: Level, consumer: () => R | Promise<R>): Promise<Watched<R>> {
  const parts = partsOf(loaded);
  const inVain = new Set<string>();
  let answered = 0;
  const { get, has } = WeakMap.prototype;
  const { has: hasIn } = WeakSet.prototype;
  const watched = (r: LevelRecord, key: WeakKey) => records.has(r) && parts.has(key);
  const note = (key: WeakKey, known: boolean) => {
    if (known) return void answered++;
    // the stack: its title, this function, the stand-in below, then who asked
    const asked = (new Error().stack ?? '').split('\n').slice(3, 6).map((l) => l.trim());
    const what = key === loaded ? 'the level' : `a part of it {${Object.keys(key).slice(0, 5).join(', ')}}`;
    inVain.add(`a record of ${what} asked for ${asked.join(' ')}`);
  };
  try {
    WeakMap.prototype.get = function (this: WeakMap<WeakKey, unknown>, key: WeakKey) {
      if (watched(this, key)) note(key, has.call(this, key));
      return get.call(this, key);
    };
    WeakMap.prototype.has = function (this: WeakMap<WeakKey, unknown>, key: WeakKey) {
      const known = has.call(this, key);
      if (watched(this, key)) note(key, known);
      return known;
    };
    WeakSet.prototype.has = function (this: WeakSet<WeakKey>, key: WeakKey) {
      const known = hasIn.call(this, key);
      if (watched(this, key)) note(key, known);
      return known;
    };
    return { value: await consumer(), inVain: [...inVain], answered };
  } finally {
    WeakMap.prototype.get = get;
    WeakMap.prototype.has = has;
    WeakSet.prototype.has = hasIn;
  }
}

/** What a consumer made of a level: the name of each piece and what it is, short enough to print. */
type Pieces = Map<string, string>;

/** The first pieces that differ, by name. */
function differences(built: Pieces, loaded: Pieces): string[] {
  const out: string[] = [];
  const show = (v = '(none)') => v.slice(0, 400);
  for (const k of new Set([...built.keys(), ...loaded.keys()])) {
    const a = built.get(k);
    const b = loaded.get(k);
    if (a !== b) out.push(`${k}\n  built:  ${show(a)}\n  loaded: ${show(b)}`);
  }
  return out.length > 12 ? [...out.slice(0, 12), `… and ${out.length - 12} more`] : out;
}

const F64 = new Float64Array(1);
const BITS = new Uint32Array(F64.buffer);
/** A sum over numbers that any changed, missing or moved one changes. */
class Sum {
  private h = 0x811c9dc5;
  private n = 0;
  constructor(private readonly known = new Map<object, number>()) {}
  private mix(bits: number): void {
    this.h = Math.imul(this.h ^ bits, 0x01000193);
    this.h ^= this.h >>> 15;
  }
  num(v: number): this {
    F64[0] = v + 0; // (−0 is 0)
    this.mix(BITS[0]);
    this.mix(BITS[1]);
    this.n++;
    return this;
  }
  list(a: ArrayLike<number>): this {
    if (a instanceof Float32Array) {
      const bits = new Uint32Array(a.buffer, a.byteOffset, a.length);
      for (let i = 0; i < bits.length; i++) this.mix(bits[i] === 0x80000000 ? 0 : bits[i]);
      this.n += a.length;
    } else for (let i = 0; i < a.length; i++) this.num(a[i]);
    return this;
  }
  /** A uniform's value: numbers, vectors, textures with their bytes, and lists and plain objects of them. */
  value(v: unknown, depth = 0): this {
    if (typeof v === 'number' || typeof v === 'boolean') return this.num(Number(v));
    if (typeof v === 'string') return this.list([...v].map((c) => c.charCodeAt(0)));
    if (!v || typeof v !== 'object' || depth > 4) return this.num(-1);
    if (v instanceof T.Texture) return this.value((v.image as { data?: unknown } | undefined)?.data, depth + 1);
    if (ArrayBuffer.isView(v)) {
      // (a map is shared by many materials: add it up once)
      let s = this.known.get(v);
      if (s === undefined) this.known.set(v, (s = new Sum().list(v as unknown as ArrayLike<number>).h));
      return this.num(s);
    }
    if (Array.isArray(v)) for (const x of v) this.value(x, depth + 1);
    else if ('toArray' in v && typeof v.toArray === 'function') this.value(v.toArray(), depth + 1);
    else if (Object.getPrototypeOf(v) === Object.prototype) for (const x of Object.values(v)) this.value(x, depth + 1);
    return this;
  }
  toString(): string {
    return `${this.n} numbers, sum ${(this.h >>> 0).toString(16)}`;
  }
}

const at = (v: Vec3): string => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;

/** The world and its effects as the game draws them, without a GPU: seen from the start, from every arena and from high above. */
async function drawn(level: Level): Promise<Pieces> {
  const out: Pieces = new Map();
  let target: unknown = null;
  const gpu = {
    shadowMap: { enabled: false, type: 0 },
    capabilities: { getMaxAnisotropy: () => 1 },
    getContext: () => null,
    getRenderTarget: () => target,
    setRenderTarget: (t: unknown) => void (target = t),
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    render: () => {},
  } as unknown as T.WebGLRenderer;
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(60, 16 / 9, 0.1, 6000);
  const events = new EventBus<GameEvents>();
  const clock = () => 0;
  const world = new InkWorldRenderer();
  world.init(level, scene, gpu, events, clock);
  await world.ready; // the forest and the crest pines come with their models
  const vfx = new InkVfx();
  vfx.attach(events, clock);
  vfx.init(scene, cam);
  vfx.setLevel(level);
  vfx.setPhysics(new PhysicsWorld(level));
  vfx.setWeatherCover(world.weatherCover());
  world.weatherCover().forEach((b, i) => out.set(`roof over the snow #${i}`, `${at(b.min)} … ${at(b.max)}`));

  const pieces: { key: string; o: T.Object3D }[] = [];
  const list = () => {
    pieces.length = 0;
    const count = new Map<string, number>();
    scene.traverse((o) => {
      const material = (o as Partial<T.Mesh>).material;
      const key = `${o.type} ${o.name || (Array.isArray(material) ? '' : material?.name) || '-'}`;
      const n = (count.get(key) ?? 0) + 1;
      count.set(key, n);
      pieces.push({ key: `${key} #${n}`, o });
    });
  };
  const { min, max } = level.bounds;
  const middle = { x: (min.x + max.x) / 2, y: 0, z: (min.z + max.z) / 2 };
  const start = level.spawns.player;
  const yaw = level.spawns.playerYaw;
  /** `m` metres ahead of the start and `up` over it */
  const ahead = (m: number, up: number): Vec3 => ({ x: start.x + Math.sin(yaw) * m, y: start.y + up, z: start.z + Math.cos(yaw) * m });
  const views: { name: string; eye: Vec3; look: Vec3; survey?: boolean }[] = [
    { name: 'the start', eye: ahead(-4.5, 2.2), look: ahead(6, 1.2) },
    ...level.forts.map((f) => {
      const { min: a, max: b } = f.courtyard;
      const x = (a.x + b.x) / 2;
      return { name: f.name, eye: { x, y: a.y + 3, z: a.z + 2 }, look: { x, y: a.y + 1.5, z: b.z } };
    }),
    // (everything at once: the whole level lies in this view)
    { name: 'above', eye: { ...middle, y: max.y + 1.2 * Math.max(max.x - min.x, max.z - min.z) }, look: middle, survey: true },
  ];
  views.forEach((v, i) => {
    cam.userData.overview = !!v.survey;
    cam.up.set(0, v.survey ? 0 : 1, v.survey ? 1 : 0);
    cam.position.copy(v.eye);
    cam.lookAt(v.look.x, v.look.y, v.look.z);
    cam.updateMatrixWorld();
    world.update(cam, i * 0.25, 1 / 60, []);
    vfx.update(1 / 60, [], i * 0.25);
    list();
    for (const { key, o } of pieces) {
      if (!(o as Partial<T.Mesh>).geometry) continue;
      let s = o.visible ? 'visible' : 'hidden';
      if (o instanceof T.InstancedMesh) {
        s += `, count ${o.count}, matrices ${new Sum().list(o.instanceMatrix.array.subarray(0, o.count * 16))}`;
        if (o.instanceColor) s += `, colours ${new Sum().list(o.instanceColor.array.subarray(0, o.count * 3))}`;
      }
      out.set(`from ${v.name}: ${key}`, s);
    }
  });

  const shapes = new Map<T.BufferGeometry, string>();
  const paints = new Map<T.Material, string>();
  const known = new Map<object, number>();
  const shapeOf = (g: T.BufferGeometry): string => {
    let s = shapes.get(g);
    if (s !== undefined) return s;
    const p = g.getAttribute('position');
    const box = p && p.count ? new T.Box3().setFromBufferAttribute(p as T.BufferAttribute) : null;
    s = `${box ? `${at(box.min)} … ${at(box.max)}` : 'empty'}${g.index ? `, index ${new Sum().list(g.index.array)}` : ''}`;
    for (const [name, a] of Object.entries(g.attributes)) s += `, ${name} ${new Sum().list('data' in a ? a.data.array : a.array)}`;
    shapes.set(g, s);
    return s;
  };
  const paintOf = (m: T.Material): string => {
    let s = paints.get(m);
    if (s !== undefined) return s;
    const { uniforms, defines, color, map } = m as Partial<T.ShaderMaterial> & { color?: T.Color; map?: T.Texture | null };
    const sum = new Sum(known).value(color).value(map);
    for (const [name, u] of Object.entries(uniforms ?? {})) sum.value(name).value(u.value);
    s = `${m.type} ${JSON.stringify(defines ?? {})} ${sum}`;
    paints.set(m, s);
    return s;
  };
  scene.updateMatrixWorld(true);
  for (const { key, o } of pieces) {
    let s = `at ${at(new T.Vector3().setFromMatrixPosition(o.matrixWorld))}, matrix ${new Sum().list(o.matrixWorld.elements)}`;
    const { geometry, material } = o as Partial<T.Mesh>; // (points and sprites have them too)
    if (geometry) s += `, shape ${shapeOf(geometry)}`;
    if (material) s += `, paint ${[material].flat().map(paintOf).join(' + ')}`;
    out.set(key, s);
  }
  vfx.dispose();
  world.dispose();
  return out;
}

/** m between the points where the ground is asked, and s the world runs at each resume point */
const GRID = 8;
const RUN_S = 0.25;

/** The level as the game and its mechanics see it, wired in main.ts's order: the ground, the gates, the shrines, the people. */
function played(level: Level): Pieces {
  const out: Pieces = new Map();
  const plain = (_key: string, v: unknown) => (v instanceof Set || v instanceof Map ? [...v] : v);
  const put = (piece: string, v: unknown) => void out.set(piece, JSON.stringify(v ?? null, plain));
  rememberAuthoredZones(level);
  put('the end of the chapter', chapterEnd(level));
  const sim = new Sim(level, { activation: true });
  const ph = sim.physics;

  const { min, max } = level.bounds;
  for (let z = min.z + 1; z < max.z; z += GRID) {
    const row = new Sum();
    for (let x = min.x + 1; x < max.x; x += GRID) {
      const g = ph.groundHeight(x, z);
      const w = ph.waterAt(x, z);
      row.num(g.y).num(g.solid?.id ?? -1).num(w?.surfaceY ?? -1).num(w?.depth ?? -1);
      for (const q of ph.zonesAt(box3(x - 0.3, g.y, z - 0.3, x + 0.3, g.y + 1.7, z + 0.3))) row.num(q.id);
      const hit = ph.raycast({ x, y: g.y + 1.2, z }, { x: x + GRID, y: g.y + 1.2, z: z + GRID });
      row.num(hit?.t ?? -1).num(hit?.solid?.id ?? -1);
      const body = { pos: { x, y: g.y, z }, vel: { x: 6, y: 0, z: 3 }, radius: 0.3, height: 1.7 };
      const c = ph.moveAndCollide(body, 0.1, { wasGrounded: true });
      row.num(body.pos.x).num(body.pos.y).num(body.pos.z).num(Number(c.grounded)).num(c.walls.length);
    }
    out.set(`the ground along z ${z}`, `${row}`);
  }

  const cemetery = cemeterySolids(level.solids);
  put('the cemetery', cemetery && [...cemetery].map((s) => s.id));
  const headroom = tunnelHeadroom(level.decor);
  const bars = level.barredGates ?? [];
  const barred = bars.length ? new BarredGates(sim) : null;
  const gates = new GateController(sim, { swing: true, ...(barred ? { extraSolids: () => barred.solids() } : {}) });
  barred?.composeWith(() => gates.refresh());
  put('the shut gates and seals', ph.dynamicSolids());
  for (const g of bars) {
    const floor = courtFloorOf(ph, g.court)(boxCenter(g.court));
    put(`barred gate ${g.id}`, { keepers: memberIds(level, g), floor, open: barred?.isOpen(g.id) });
  }
  put('the forts’ people', fortGroups(level));

  const facts = routeFacts(level, ph);
  const spawn = { pos: level.spawns.player, yaw: level.spawns.playerYaw };
  const stops: { name: string; pos: Vec3 }[] = [];
  for (const c of resumePointsOf(level)) {
    const p = resumePoint(level, c.id, spawn);
    const pose = searchReturnPose(ph, p.pos);
    let reach = '';
    for (const r of [1.5, 3.9])
      for (let k = 0; k < 12; k++) {
        const x = c.pos.x + Math.sin((k * Math.PI) / 6) * r;
        const z = c.pos.z + Math.cos((k * Math.PI) / 6) * r;
        reach += Number(shrineInReach({ x, y: ph.groundHeight(x, z, c.pos.y + 1.5).y, z }, c, ph));
      }
    const lens = headroom?.drop(p.pos.x, p.pos.y + 4, p.pos.z);
    put(`resume point ${c.id}`, { p, pose, reach, lens, standable: facts.standable(c.id), pastBoss: facts.pastBoss(c.id, []) });
    stops.push({ name: `resume point ${c.id}`, pos: pose ?? p.pos });
  }
  put('the debug starts', debugSections(level, ph));

  /** a hurt man standing at `pos` */
  const hurt = (pos: Vec3) => ({ pos, alive: () => true, hp: () => 1, maxHp: () => 3, heal: (pips: number) => pips }) as unknown as ThresholdPlayer;
  const bus = new EventBus<GameEvents>(); // (its own: no gate of the run opens by this)
  const told: unknown[] = [];
  bus.onAny((type, e) => void told.push([type, e]));
  const pickups = Pickups.of(level);
  for (const k of level.pickups ?? []) put(`pickup ${k.id}`, pickups.step(hurt(k.pos), bus));
  const heal = new ThresholdHeal(level, bus, ph);
  for (const g of bars) {
    bus.emit('barredGate', { gateId: g.id, pos: boxCenter(g.court), liftIn: 0 });
    const calm = { grounded: true, spawning: false, inFight: false, beaten: new Set<number>() };
    if (g.heal) put(`the heal at gate ${g.id}`, heal.step(hurt(boxCenter(g.heal)), calm));
  }
  const crossings = new CrossingHints(level.crossings ?? [], bus);
  const standing = { alive: true, grounded: true, swimming: false, pursued: () => false, has: () => false };
  for (const c of level.crossings ?? []) put(`crossing ${c.id}`, [c.near, c.landing].map((b) => crossings.step({ ...standing, pos: boxCenter(b) })));
  put('what the pickups, gates and crossings told', told);

  const player = components.createPlayer(sim, level);
  components.spawnEnemies(sim, level);
  prepareNav(ph);
  const people = (when: string) =>
    sim.actors.forEach((a: Actor, i) => {
      const { id, pos, vel, yaw } = a;
      put(`${when}: ${a.constructor.name} ${i}`, { id, pos, vel, yaw, hp: a.hp(), of: a.maxHp(), aware: a.awareness(), box: a.bounds() });
    });
  people('at load');
  player.receiveHit = () => ({ applied: false, damage: 0, killed: false }); // he sees every stop
  for (const s of stops) {
    player.respawn(s.pos, sim.context(emptyInput(), FIXED_DT));
    for (let t = 0; t < RUN_S; t += FIXED_DT) {
      sim.step(emptyInput(), FIXED_DT);
      barred?.step();
      gates.step();
    }
    people(`${RUN_S} s at ${s.name}`);
  }
  return out;
}

// ---- the rows -----------------------------------------------------------------------------------------------------------------

describe('A. what the shipped code takes from src/world', () => {
  it('reads no record of a build but the restored ones', () => {
    const { problems, reached, restored } = readByImports(shipped(), ALLOWED);
    expect(problems, 'on the public site such a record is empty: carry the value in the Level or in the prebuilt file').toEqual([]);
    // (it did look: the one known reader is among the files, and every restored record is met)
    for (const f of ['render/world/crest', 'game/registry', 'game/prebuiltLevel', 'mechanics/phantom/phantom', 'ui/index', 'core/physics'])
      expect([...reached]).toContain(`src/${f}.ts`);
    expect([...restored]).toEqual(RESTORED);
  }, 30_000);

  it('PROOF: finds a made-up record behind two modules, and names what it cannot read', () => {
    const lift: Sources = {
      'src/world/index.ts': "export * from './lift';\nexport { WIDTH as HALL_WIDTH } from './sizes';",
      'src/world/sizes.ts': 'export const WIDTH = 4;',
      'src/world/lift.ts': `import { LIFT_OF } from './records';
        const read = (l: object) => LIFT_OF.get(l);
        export const liftOf = (l: object) => read(l) ?? 0;
        export interface Lift { dy: number }`,
      'src/world/records.ts': `// a comment
        export const LIFT_OF = new WeakMap<object, number>();
        export const BY_NAME: Record<string, number> = {};
        export const byName = (n: string) => BY_NAME[n];`,
    };
    const main = { 'src/game/main.ts': "import '../render/hall';" };
    const found = (hall: string) => readByImports({ ...lift, ...main, 'src/render/hall.ts': hall }).problems;
    expect(found("import { HALL_WIDTH, type Lift } from '../world';\nexport const w = (l: Lift) => l.dy + HALL_WIDTH;")).toEqual([]);
    expect(found("import { HALL_WIDTH, liftOf } from '../world';\nexport const y = (l: object) => liftOf(l) + HALL_WIDTH;")).toEqual([
      'src/render/hall.ts imports liftOf from src/world/index.ts: it reads LIFT_OF (src/world/records.ts:2), a WeakMap the prebuilt file does not carry',
    ]);
    // a list kept by name is lost just the same
    const byName = found("import { byName } from '../world/records';\nexport const y = byName('hall');");
    expect(byName).toEqual([expect.stringContaining('reads BY_NAME (src/world/records.ts:3)')]);
    // never silent about what it cannot tell
    expect(found("import * as world from '../world';\nexport const y = world;")).toEqual([expect.stringContaining('cannot be told')]);
    expect(found("import { gone } from '../world';\nexport const y = gone;")).toEqual([expect.stringContaining('cannot find gone')]);
    expect(found("import { x } from '../world/nowhere';\nexport const y = x;")).toEqual([expect.stringContaining('no such source file')]);
    expect(found('export const y = (f: string) => import(f);')).toEqual([expect.stringContaining('cannot tell')]);
  });
});

it('PROOF of B: the watch finds a made-up record that was kept for the built level alone', async () => {
  const lift = new WeakMap<object, number>();
  const marked = new WeakSet<object>();
  const kept = new WeakMap<object, number>();
  const unread = new WeakMap<object, number>();
  const { get, set, has } = WeakMap.prototype;
  const { level: built, records } = recording(() => {
    const l = makeTestLevel();
    lift.set(l, 12);
    marked.add(l.solids[0]);
    kept.set(l, 1);
    unread.set(l, 1);
    return l;
  });
  const loaded = JSON.parse(JSON.stringify(built)) as Level;
  kept.set(loaded, 1); // restored, as parsePrebuilt does
  const hall = (l: Level): Pieces => new Map([['the paintings', `y ${lift.get(l) ?? 0}${marked.has(l.solids[0]) ? ', marked' : ''}, ${kept.get(l)}`]]);
  const a = hall(built);
  const { value: b, inVain, answered } = await watching(records, loaded, () => hall(loaded));
  expect(inVain).toEqual([
    expect.stringMatching(/^a record of the level asked for at .*hall/),
    expect.stringMatching(/^a record of a part of it \{id, .*hall/),
  ]);
  expect(answered).toBe(1);
  expect(differences(a, b)).toEqual(['the paintings\n  built:  y 12, marked, 1\n  loaded: y 0, 1']);
  expect([WeakMap.prototype.get, WeakMap.prototype.set, WeakMap.prototype.has]).toEqual([get, set, has]); // all put back
});

describe.each(VARIANTS)('B. the journey read back from its file: $name', ({ set }) => {
  let putBack = () => {};
  let built: Level;
  let loaded: Level;
  let records: Set<LevelRecord>;

  // built once, for both rows
  beforeAll(() => {
    putBack = set();
    ({ level: built, records } = recording(() => buildJourney(1)));
    loaded = parsePrebuilt(prebuiltJson(built));
  }, 60_000);
  afterAll(() => {
    putBack();
    vi.unstubAllGlobals();
  });

  it('is drawn the same, and no record is asked for in vain', async () => {
    stubCanvas();
    vi.stubGlobal('Path2D', class {});
    // the ground's stains are painted in a worker, as in the browser (without one they are painted here, at full size); it never
    // answers, so both levels keep the small preview
    vi.stubGlobal('OffscreenCanvas', class {});
    vi.stubGlobal('Worker', class {
      postMessage() {}
      terminate() {}
    });
    const unserve = await serveShippedAssets(decodeURIComponent(new URL('../../public/', import.meta.url).pathname));
    try {
      const a = await drawn(built);
      const { value: b, inVain, answered } = await watching(records, loaded, () => drawn(loaded));
      expect(inVain).toEqual([]);
      expect(differences(a, b)).toEqual([]);
      // (it did look: the crest pines, which ask for the stretch, stand in the view from above)
      expect(answered).toBeGreaterThan(0);
      expect([...a].filter(([k, v]) => k.startsWith('from above: ') && k.includes('Crest pines') && /count [1-9]/.test(v))).toHaveLength(1);
    } finally {
      unserve();
    }
  }, 60_000);

  it('plays the same, and no record is asked for in vain', async () => {
    const a = played(built);
    const { value: b, inVain } = await watching(records, loaded, () => played(loaded));
    expect(inVain).toEqual([]);
    expect(differences(a, b)).toEqual([]);
    expect([...a.keys()].filter((k) => k.startsWith('at load: ')).length).toBeGreaterThan(built.spawns.enemies.length / 2);
    expect([...a.keys()].some((k) => k.startsWith('resume point '))).toBe(true);
  }, 60_000);
});
