// THE LEVEL READ BACK FROM ITS FILE. The public site does not build its level, it reads a file of it (prebuiltLevel.ts). What a build
// keeps beside the level is not in that file, unless parsePrebuilt puts it back. Here the code that runs after loading gets the
// level as built and the same level read back: it must draw and play the same, and ask for no record in vain.
// (levelImports.test.ts guards the same by reading the sources, and is fast. This one is in the slow suite.)
import * as T from 'three';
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
 * The levels compared here. THE AUTHOR OF A NEW LEVEL adds a line here BEFORE it goes live: `set` turns his switches on and
 * returns what puts them back, e.g.
 *   { name: 'my valley', set: () => { const was = MY_VALLEY.on; MY_VALLEY.on = true; return () => void (MY_VALLEY.on = was); } },
 * They stay set while the level is built, drawn and played.
 */
export const VARIANTS: { name: string; set: () => () => void }[] = [{ name: 'as shipped', set: () => () => {} }];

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

it('PROOF: the watch finds a made-up record that was kept for the built level alone', async () => {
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

describe.each(VARIANTS)('the journey read back from its file: $name', ({ set }) => {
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
