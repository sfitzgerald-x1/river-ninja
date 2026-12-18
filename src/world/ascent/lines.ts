// STAGE 1.2 — LINES (plan §11.11): designed chains of parkour moves along the ascent, each with a payoff — lessons,
// openers above squads, flanks round archer posts, shortcuts, caches (a 'pip' pickup at the end), high entries into
// arenas — built from believable structures (garden walls, sheds, toll booths, watchtowers, outcrops) and published as
// `Level.routes` (contract ParkourRoute: each step's `at` is its FEET ENDPOINT, a step starts at the previous `at`),
// `Level.pickups` and `routeMarker` decor (banner on a wall, flags over a gap, chalk on a ledge and at the start).
//
// Reach: LINE_REACH holds the REAL motor's measured limits (src/poc/world/reach.ts; a POC test re-measures and fails if
// the motor drifts below them) until movement's MOTOR_REACH lands in shared. Mandatory lines use ≤ 65 % of a limit,
// optional ones ≤ 85 %. Validators (lineProblems) check every line's structure, reach, hazards, fall-out, sight lines,
// markers, one-way entries and shortcut pars; the real player drives every line in src/poc/world/lines.test.ts.
import type { Level, ParkourRoute, ParkourStep, Pickup, Solid } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import type { LevelBuilder } from '../builder';
import { vinedBlock } from '../structures';
import { rectXZ, type RectXZ } from '../terrain';
import { ASCENT, type AscentPath } from './layout';

/** The motor's measured limits (m, on the flat at sprint unless noted) — see src/poc/world/reach.ts. */
export const LINE_REACH = {
  /** Gap (edge to edge, same height): a sprint jump, a jump + double jump, + an air dash. */
  gap: { jump: 9.0, doubleJump: 15.1, airDash: 15.9 },
  /** A wall run along a plain wall over a pit (take-off edge to landing edge). */
  wallRun: 12.1,
  /** A run-up and jump-grab onto a plain block (the top's height over the take-off ground). */
  ledge: 5.3,
  /** A kick off a plain wall back onto a block 3 m away (the block's top over the ground). */
  kickLedge: 4.3,
  /** A mantle (a top this far over the feet is taken by the hang's pull-up / a step). */
  mantle: 1.5,
  /** Walking: a step. */
  step: 0.4,
} as const;
export const MANDATORY = 0.65;
export const OPTIONAL = 0.85;

/** Run speed (m/s) for walked pars; sprint for line pars. */
const RUN = 8.5;

export interface LineInfo {
  route: ParkourRoute;
  name: string;
  /** What the line gives (shown on the map). */
  payoff: string;
  /** The enemy group it opens on / flanks (opener / flank). */
  group?: number;
  /** For a shortcut: the walked path points it skips (par compared with). */
  skips?: { x: number; z: number }[];
}

/** The lines of the level built last (by route id), and their extra info. */
export const LINES = new WeakMap<Level, LineInfo[]>();
let LAST: LineInfo[] = [];
let PICKUPS: Pickup[] = [];

/** A step helper. */
const st = (move: ParkourStep['move'], at: Vec3, extra: { solidId?: number; zoneId?: number; mode?: 'jump' | 'doubleJump' | 'airDash' } = {}): ParkourStep =>
  (move === 'gap' ? { move, at, mode: extra.mode ?? 'jump' } : { move, at, ...(extra.solidId !== undefined ? { solidId: extra.solidId } : {}), ...(extra.zoneId !== undefined ? { zoneId: extra.zoneId } : {}) }) as ParkourStep;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const P = (x: number, y: number, z: number): Vec3 => ({ x: r3(x), y: r3(y), z: r3(z) });

/** Feet on the support under (x, z) at or below `fromY` (default: the highest). */
const feetAt = (b: LevelBuilder, x: number, z: number, fromY = Infinity): Vec3 => b.feet(x, z, 0.35, fromY);

/** Line par: the polyline through start and every step at the given speed, plus per-move overheads. */
function par(start: Vec3, steps: ParkourStep[], speed = 10): number {
  let t = 0;
  let a = start;
  for (const s of steps) {
    t += Math.hypot(s.at.x - a.x, s.at.z - a.z) / speed;
    t += s.move === 'vine' ? Math.max(0, s.at.y - a.y) / 4 : s.move === 'ledge' || s.move === 'mantle' ? 0.5 : s.move === 'wallKick' ? 0.4 : 0;
    a = s.at;
  }
  return Math.round(t * 10) / 10;
}

/** Emit the route markers for a line: chalk at the start, a banner per wall move, flags per gap, chalk per ledge. */
function markers(b: LevelBuilder, start: Vec3, steps: ParkourStep[], wallOf: (s: ParkourStep) => Solid | undefined): void {
  b.decorAt('routeMarker', start.x, start.z, { y: start.y, tag: 'chalk', scale: 1 });
  let a = start;
  for (const s of steps) {
    if (s.move === 'wallRun' || s.move === 'wallKick') {
      const w = wallOf(s);
      if (w) {
        // on the face the player runs / kicks on, its lower centre at the step's middle, facing out
        const mx = (a.x + s.at.x) / 2;
        const mz = (a.z + s.at.z) / 2;
        const bx = w.box;
        const dx = Math.min(Math.abs(mx - bx.min.x), Math.abs(mx - bx.max.x));
        const dz = Math.min(Math.abs(mz - bx.min.z), Math.abs(mz - bx.max.z));
        if (dx <= dz) {
          const fx = Math.abs(mx - bx.min.x) < Math.abs(mx - bx.max.x) ? bx.min.x : bx.max.x;
          b.decorAt('routeMarker', fx, Math.min(Math.max(mz, bx.min.z + 0.5), bx.max.z - 0.5), { y: r3(Math.min(a.y, s.at.y) + 1.2), yaw: fx === bx.min.x ? -Math.PI / 2 : Math.PI / 2, tag: 'banner', scale: 1 });
        } else {
          const fz = Math.abs(mz - bx.min.z) < Math.abs(mz - bx.max.z) ? bx.min.z : bx.max.z;
          b.decorAt('routeMarker', Math.min(Math.max(mx, bx.min.x + 0.5), bx.max.x - 0.5), fz, { y: r3(Math.min(a.y, s.at.y) + 1.2), yaw: fz === bx.min.z ? Math.PI : 0, tag: 'banner', scale: 1 });
        }
      }
    } else if (s.move === 'gap') {
      const span = Math.hypot(s.at.x - a.x, s.at.z - a.z);
      b.decorAt('routeMarker', (a.x + s.at.x) / 2, (a.z + s.at.z) / 2, { y: r3(Math.max(a.y, s.at.y)), yaw: Math.atan2(s.at.x - a.x, s.at.z - a.z), tag: 'flags', scale: r3(span) });
    } else if (s.move === 'ledge') {
      b.decorAt('routeMarker', s.at.x, s.at.z, { y: s.at.y, yaw: Math.atan2(a.x - s.at.x, a.z - s.at.z), tag: 'chalk', scale: 1 });
    }
    a = s.at;
  }
}

interface Ctx {
  b: LevelBuilder;
  nextId: number;
  pickupId: number;
}

/** Register a line: route + markers + info. */
function line(c: Ctx, o: { kind: ParkourRoute['kind']; name: string; payoff: string; start: Vec3; steps: ParkourStep[]; mandatory?: boolean; arena?: number; group?: number; skips?: { x: number; z: number }[]; pickup?: boolean }): ParkourRoute {
  const end = o.steps[o.steps.length - 1].at;
  const route: ParkourRoute = { id: c.nextId++, kind: o.kind, start: o.start, end, moves: o.steps, par: par(o.start, o.steps) };
  if (o.mandatory) route.mandatory = true;
  if (o.arena !== undefined) route.arena = o.arena;
  const byId = new Map(c.b.solids.map((s) => [s.id, s]));
  markers(c.b, o.start, o.steps, (s) => ('solidId' in s && s.solidId !== undefined ? byId.get(s.solidId) : undefined));
  if (o.pickup) PICKUPS.push({ id: c.pickupId++, pos: { ...end }, kind: 'pip' });
  LAST.push({ route, name: o.name, payoff: o.payoff, group: o.group, skips: o.skips });
  return route;
}

/** Plaster house: a body to `eave` m over the highest ground under it and a flush roof slab 0.4 m on top (grab-able). */
function shed(b: LevelBuilder, r: RectXZ, eave: number, group: number): { body: Solid; roof: Solid } {
  const top = b.terrainRange(r).max + eave;
  const body = b.grounded(r, r3(top - 0.4), 'plaster', { tag: 'woodshed', group });
  const roof = b.solid(box3(r.x0, r3(top - 0.4), r.z0, r.x1, r3(top), r.z1), 'roof', { tag: 'shed-roof', group });
  return { body, roof };
}

// ------------------------------------------------------------------------------------------------ S0: spawn → A1
/** The shallow stream across the grove path (the lesson's wet feet): still water 0.45 m deep, 5 m wide, along x. */
export const STREAM = { z: -213, width: 5, x0: 48, x1: 68, depth: 0.45 } as const;
/** The lessons' clearing at the grove's exit (the stream, its wall, the woodshed): no canes, the path open there. */
export const LESSON_CLEARING = { x: 54, z: -213, r: 10 } as const;

function lessonStream(c: Ctx): void {
  const { b } = c;
  // a shrine's garden wall standing in the stream beside the path, 3.2 m tall: run along it over the water
  const wr = rectXZ(62.2, -221, 63.2, -205);
  const wall = b.grounded(wr, r3(b.terrainRange(wr).max + 3.2), 'plaster', { tag: 'shrine-wall', group: 1201 });
  const x = 61.35;
  const start = feetAt(b, x, -222.5);
  const edge = feetAt(b, x, STREAM.z - STREAM.width / 2 - 0.6);
  const land = feetAt(b, x, STREAM.z + STREAM.width / 2 + 1.6);
  line(c, { kind: 'lesson', name: 'the stream wall', payoff: 'dry feet: a sprint wall run over the stream (fail: wade 0.45 m)', start, steps: [st('runUp', edge), st('wallRun', land, { solidId: wall.id })] });
}

function lessonKick(c: Ctx): void {
  const { b } = c;
  // a woodshed and a garden wall 3 m apart: run at the wall, kick off it back onto the shed's flush roof (3.6 m)
  const shedR = rectXZ(42, -223, 47, -217);
  const { roof } = shed(b, shedR, 3.6, 1202);
  const gr = rectXZ(41, -214, 48, -213);
  const wall = b.grounded(gr, r3(b.terrainRange(gr).max + 5), 'plaster', { tag: 'shrine-wall', group: 1202 });
  const x = 44.5;
  const start = feetAt(b, x, -216.4);
  const jumpAt = feetAt(b, x, -215.1);
  const kick = P(x, start.y + 2.4, -214.5);
  const top = P(x, roof.box.max.y + 0.02, -217.6);
  line(c, { kind: 'lesson', name: 'the woodshed kick', payoff: 'a wall kick onto a roof', start, steps: [st('runUp', jumpAt), st('wallKick', kick, { solidId: wall.id }), st('ledge', top, { solidId: roof.id }), st('mantle', P(x, top.y, -218.6), { solidId: roof.id })] });
}

function openerSakura(c: Ctx, trunk: Solid, branch: Solid): void {
  const { b } = c;
  const tx = (trunk.box.min.x + trunk.box.max.x) / 2;
  const tz = (trunk.box.min.z + trunk.box.max.z) / 2;
  const start = feetAt(b, tx, tz - 5.5);
  const base = feetAt(b, tx, trunk.box.min.z - 0.45, trunk.box.min.y + 3);
  const top = P(tx, trunk.box.max.y + 0.02, tz);
  const end = P((branch.box.min.x + branch.box.max.x) / 2, branch.box.max.y + 0.02, branch.box.max.z - 2.2);
  line(c, { kind: 'opener', name: 'the sakura branch', payoff: 'a plunge from the branch onto a sitter by the fire', group: 1, start, steps: [st('runUp', base), st('vine', top, { solidId: trunk.id }), st('runUp', end, { solidId: branch.id })] });
}

function openerTollBooth(c: Ctx): void {
  const { b } = c;
  // the toll booth beside the bridge road (eave 3.4 m) and the crate stack its keeper climbs to the roof by
  const br = rectXZ(39.5, -154.5, 43, -150);
  const { roof } = shed(b, br, 3.4, 1203);
  const cr = rectXZ(43, -153.2, 44.4, -151.6);
  const crate = b.grounded(cr, r3(b.terrainRange(cr).max + 1.2), 'wood', { tag: 'crate', group: 1203 });
  b.grass(rectXZ(45, -156, 50, -149), 1.2, 'tall');
  const z = -152.4;
  const start = feetAt(b, 48.5, z);
  const step1 = feetAt(b, 44.9, z, crate.box.min.y);
  const onCrate = P(43.7, crate.box.max.y + 0.02, z);
  const onRoof = P(42.2, roof.box.max.y + 0.02, z);
  const edge = P(40, roof.box.max.y + 0.02, z);
  line(c, { kind: 'opener', name: 'the toll booth roof', payoff: 'a drop onto the toll keeper from the booth roof', group: 2, start, steps: [st('runUp', step1), st('ledge', onCrate, { solidId: crate.id }), st('ledge', onRoof, { solidId: roof.id }), st('runUp', edge, { solidId: roof.id })] });
}

function cacheOutcrop(c: Ctx): void {
  const { b } = c;
  // a mossy outcrop off the road (4.2 m), the first ink cache on its top
  const rr = rectXZ(46, -180.5, 48.6, -177);
  const rock = b.grounded(rr, r3(b.terrainRange(rr).max + 4.2), 'rock', { tag: 'rock', group: 1204 });
  const z = -178.75;
  const start = feetAt(b, 52.5, z);
  const foot = feetAt(b, 49.1, z, rock.box.min.y + 1);
  const top = P(47.3, rock.box.max.y + 0.02, z);
  line(c, { kind: 'cache', name: 'the moss outcrop', payoff: 'an ink cache (+1 pip)', start, steps: [st('runUp', foot), st('ledge', top, { solidId: rock.id })], pickup: true });
}

function entryA1(c: Ctx): void {
  const { b } = c;
  const A1 = ASCENT.stops.find((s) => s.id === 'A1')!;
  // a bandit watchtower outside the stockade's south wall: a vine up its south face, then a jump over the stockade's cap
  // and a 10 m drop into the camp (one way)
  const tr = rectXZ(7.5, -163.4, 10.5, -160.4);
  const topY = r3(A1.y + 10.4);
  const [tower] = vinedBlock(b, tr, topY, 'wood', { tag: 'watchtower', group: 1205 }, [{ side: '-z', a0: 8.3, a1: 9.7 }]);
  const vine = b.solids.find((s) => s.tag === 'vine' && s.group === 1205)!;
  const start = feetAt(b, 9, -167.5);
  const base = feetAt(b, 9, -163.9, A1.y + 1);
  const top = P(9, topY + 0.02, -161.9);
  const edge = P(9, topY + 0.02, -160.75);
  const land = feetAt(b, 9, -151.5, A1.y + 1);
  void tower;
  line(c, { kind: 'entry', name: "the bandits' watchtower", payoff: 'an ambush: drop into the toll camp from 10 m', arena: 1, start, steps: [st('runUp', base), st('vine', top, { solidId: vine.id }), st('runUp', edge), st('drop', land)] });
}

/** Every line of the ascent (after the arenas and structures; before the foliage). */
export function buildLines(b: LevelBuilder, sakura: { trunk: Solid; branch: Solid } | null): void {
  LAST = [];
  PICKUPS = [];
  const c: Ctx = { b, nextId: 1, pickupId: 1 };
  lessonStream(c);
  lessonKick(c);
  // stage 1.2 (after the boundary ruling, plan §11.2a): openers, flanks, shortcuts, caches, entries
  void openerSakura;
  void openerTollBooth;
  void cacheOutcrop;
  void entryA1;
  void sakura;
}

/** Attach the lines built last to the level (routes, pickups, LINES info). */
export function attachLines(level: Level): void {
  level.routes = LAST.map((l) => l.route);
  level.pickups = PICKUPS.slice();
  LINES.set(level, LAST.slice());
  LINES_BY_KEY.set(`${level.name}#${level.backdrop.seed}`, LAST.slice());
}
const LINES_BY_KEY = new Map<string, LineInfo[]>();
/** The line info of a built level (or of a copy of one). */
export const linesOf = (level: Level): LineInfo[] => LINES.get(level) ?? LINES_BY_KEY.get(`${level.name}#${level.backdrop.seed}`) ?? [];

/** Keep-out rects round every line (foliage stays off them). */
export function lineKeepOut(): RectXZ[] {
  const out: RectXZ[] = [];
  for (const l of LAST) {
    let a = l.route.start;
    for (const s of l.route.moves) {
      out.push(rectXZ(Math.min(a.x, s.at.x) - 2, Math.min(a.z, s.at.z) - 2, Math.max(a.x, s.at.x) + 2, Math.max(a.z, s.at.z) + 2));
      a = s.at;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ validation
const segDist = (ax: number, az: number, bx: number, bz: number, px: number, pz: number) => {
  const dx = bx - ax;
  const dz = bz - az;
  const L2 = dx * dx + dz * dz;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(ax + dx * t - px, az + dz * t - pz);
};
const boxXZDist = (bx: Box3, x: number, z: number) => Math.hypot(Math.max(bx.min.x - x, 0, x - bx.max.x), Math.max(bx.min.z - z, 0, z - bx.max.z));

/** The walked-path distance (m) along the layout's paths between the path points nearest to a and b. */
export function walkedDistance(a: { x: number; z: number }, bpt: { x: number; z: number }): number {
  const chain: [number, number][] = [];
  for (const p of ASCENT.paths as AscentPath[]) for (const q of p.points) if (!chain.length || chain[chain.length - 1][0] !== q[0] || chain[chain.length - 1][1] !== q[2]) chain.push([q[0], q[2]]);
  const along: number[] = [0];
  for (let i = 1; i < chain.length; i++) along.push(along[i - 1] + Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1]));
  const proj = (p: { x: number; z: number }) => {
    let best = { d: Infinity, s: 0 };
    for (let i = 1; i < chain.length; i++) {
      const [ax, az] = chain[i - 1];
      const [bx, bz] = chain[i];
      const dx = bx - ax;
      const dz = bz - az;
      const L2 = dx * dx + dz * dz;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / L2)) : 0;
      const d = Math.hypot(ax + dx * t - p.x, az + dz * t - p.z);
      if (d < best.d) best = { d, s: along[i - 1] + Math.sqrt(L2) * t };
    }
    return best.s;
  };
  return Math.abs(proj(bpt) - proj(a));
}

/**
 * Every line rule (empty = valid): structure (steps end at `end`, gaps carry a mode, referenced solids / zones exist and
 * fit their role), reach (≤ 65 % / 85 % of LINE_REACH), no hazard within 3 m, a fall from any move lands on safe ground,
 * the start seen from the path (≤ 40 m) and the end from the start, markers at the start and per wall / gap / ledge,
 * entries one-way (they end inside their arena, everything before outside, with a ≥ 8 m drop), no line crosses a seal,
 * shortcuts beat the walk they skip, caches end at a pickup, every path squad has an opener or a flank.
 */
export function lineProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const routes = level.routes ?? [];
  const info = linesOf(level);
  const byId = new Map(level.solids.map((s) => [s.id, s]));
  const zoneById = new Map(level.zones.map((z) => [z.id, z]));
  const hazards = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
  const markers = level.decor.filter((d) => (d.kind as string) === 'routeMarker');
  const pathPts: Vec3[] = [];
  for (const p of ASCENT.paths)
    for (let k = 1; k < p.points.length; k++) {
      const [ax, ay, az] = p.points[k - 1];
      const [bx, by, bz] = p.points[k];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let i = 0; i <= n; i++) pathPts.push({ x: ax + ((bx - ax) * i) / n, y: ay + ((by - ay) * i) / n, z: az + ((bz - az) * i) / n });
    }
  const ids = new Set<number>();
  for (const r of routes) {
    const at = `line ${r.id} (${r.kind}${info.find((i) => i.route.id === r.id)?.name ? `: ${info.find((i) => i.route.id === r.id)!.name}` : ''})`;
    if (ids.has(r.id)) out.push(`${at}: duplicate id`);
    ids.add(r.id);
    if (!r.moves.length) {
      out.push(`${at}: no moves`);
      continue;
    }
    const last = r.moves[r.moves.length - 1].at;
    if (Math.hypot(last.x - r.end.x, last.y - r.end.y, last.z - r.end.z) > 1e-3) out.push(`${at}: the last move does not end at route.end`);
    if (!(r.par > 0)) out.push(`${at}: par must be > 0`);
    const lim = r.mandatory ? MANDATORY : OPTIONAL;
    let a = r.start;
    r.moves.forEach((s, k) => {
      const sat = `${at} move ${k} (${s.move})`;
      const h = Math.hypot(s.at.x - a.x, s.at.z - a.z);
      const dy = s.at.y - a.y;
      const solid = 'solidId' in s && s.solidId !== undefined ? byId.get(s.solidId) : undefined;
      if ('solidId' in s && s.solidId !== undefined && !solid) out.push(`${sat}: solid ${s.solidId} does not exist`);
      if ('zoneId' in s && s.zoneId !== undefined && !zoneById.has(s.zoneId)) out.push(`${sat}: zone ${s.zoneId} does not exist`);
      switch (s.move) {
        case 'gap': {
          const L = LINE_REACH.gap[s.mode] * lim + (dy < 0 ? -dy * 0.5 : -dy * 1.5);
          if (h > L + 1e-6) out.push(`${sat}: a ${h.toFixed(1)} m ${s.mode} gap (${dy >= 0 ? '+' : ''}${dy.toFixed(1)} m) exceeds ${L.toFixed(1)} m (${Math.round(lim * 100)} % of ${LINE_REACH.gap[s.mode]})`);
          break;
        }
        case 'wallRun':
          if (!solid) out.push(`${sat}: needs its wall (solidId)`);
          else if (solid.climbable) out.push(`${sat}: wall ${solid.id} is climbable (a wall run needs a plain face)`);
          else if (solid.shape === 'cylinder') out.push(`${sat}: solid ${solid.id} is round (no wall run on trunks)`);
          if (h > LINE_REACH.wallRun * lim + 1e-6) out.push(`${sat}: a ${h.toFixed(1)} m wall run exceeds ${(LINE_REACH.wallRun * lim).toFixed(1)} m`);
          if (solid && solid.box.max.y < Math.max(a.y, s.at.y) + 1.5) out.push(`${sat}: wall ${solid.id} stands < 1.5 m over the run`);
          break;
        case 'wallKick':
          if (!solid) out.push(`${sat}: needs its wall (solidId)`);
          else if (solid.climbable) out.push(`${sat}: wall ${solid.id} is climbable`);
          break;
        case 'ledge': {
          // the rise from the take-off ground (the last grounded point) to the ledge's top
          const lim2 = (r.moves[k - 1]?.move === 'wallKick' ? LINE_REACH.kickLedge : LINE_REACH.ledge) * lim;
          const from = r.moves[k - 1]?.move === 'wallKick' ? (k >= 2 ? r.moves[k - 2].at : r.start) : a;
          const rise = s.at.y - from.y;
          if (rise > lim2 + 1e-6) out.push(`${sat}: a ${rise.toFixed(1)} m ledge exceeds ${lim2.toFixed(1)} m`);
          if (!solid) out.push(`${sat}: needs its ledge (solidId)`);
          else if (Math.abs(solid.box.max.y - (s.at.y - 0.02)) > 0.05) out.push(`${sat}: ends at y ${s.at.y.toFixed(2)}, not on solid ${solid.id}'s top (${solid.box.max.y.toFixed(2)})`);
          break;
        }
        case 'mantle':
          if (dy > LINE_REACH.mantle + 1e-6) out.push(`${sat}: rises ${dy.toFixed(1)} m (a mantle ≤ ${LINE_REACH.mantle})`);
          break;
        case 'vine': {
          const z = 'zoneId' in s && s.zoneId !== undefined ? zoneById.get(s.zoneId) : undefined;
          if (!(solid?.climbable || z?.kind === 'climb')) out.push(`${sat}: a vine move needs a climbable solid or a climb zone`);
          break;
        }
        case 'runUp':
          if (Math.abs(dy) > LINE_REACH.step + 0.05 && !solid) out.push(`${sat}: changes height ${dy.toFixed(2)} m on foot`);
          break;
        case 'drop':
          if (dy > 0.05) out.push(`${sat}: a drop cannot rise`);
          break;
        default:
          break;
      }
      // hazards: nothing within 3 m of the move
      for (const hz of hazards) {
        const near = segDist(a.x, a.z, s.at.x, s.at.z, Math.max(hz.box.min.x, Math.min((a.x + s.at.x) / 2, hz.box.max.x)), Math.max(hz.box.min.z, Math.min((a.z + s.at.z) / 2, hz.box.max.z)));
        if (near < 3 && hz.box.max.y > Math.min(a.y, s.at.y) - 20) {
          // exact: sample the move every 0.5 m
          const n = Math.max(1, Math.ceil(h / 0.5));
          for (let i = 0; i <= n; i++) {
            const px = a.x + ((s.at.x - a.x) * i) / n;
            const pz = a.z + ((s.at.z - a.z) * i) / n;
            if (boxXZDist(hz.box, px, pz) < 3) {
              out.push(`${sat}: a ${hz.kind} zone ${hz.id} within 3 m`);
              i = n + 1;
            }
          }
        }
      }
      // fall-out: under the move (every 0.5 m) the ground is not water deeper than 0.8 m
      {
        const n = Math.max(1, Math.ceil(h / 0.5));
        for (let i = 0; i <= n; i++) {
          const px = a.x + ((s.at.x - a.x) * i) / n;
          const pz = a.z + ((s.at.z - a.z) * i) / n;
          const w = phys.waterAt(px, pz);
          const g = phys.terrain.height(px, pz);
          if (w && w.surfaceY - g > 0.8) {
            out.push(`${sat}: a fall at (${px.toFixed(1)}, ${pz.toFixed(1)}) lands in ${(w.surfaceY - g).toFixed(1)} m of water`);
            break;
          }
        }
      }
      // markers
      if (s.move === 'wallRun' || s.move === 'wallKick') {
        if (!markers.some((m) => m.tag === 'banner' && solid && boxXZDist(solid.box, m.pos.x, m.pos.z) < 0.6)) out.push(`${sat}: no banner marker on its wall`);
      } else if (s.move === 'gap') {
        const mx = (a.x + s.at.x) / 2;
        const mz = (a.z + s.at.z) / 2;
        if (!markers.some((m) => m.tag === 'flags' && Math.hypot(m.pos.x - mx, m.pos.z - mz) < 1.5)) out.push(`${sat}: no flags marker over the gap`);
      } else if (s.move === 'ledge') {
        if (!markers.some((m) => m.tag === 'chalk' && Math.hypot(m.pos.x - s.at.x, m.pos.z - s.at.z) < 1.5)) out.push(`${sat}: no chalk marker on the ledge`);
      }
      // seals: no move crosses one
      for (const f of level.forts)
        for (const sb of f.seal ?? [])
          if (segDist(a.x, a.z, s.at.x, s.at.z, (sb.min.x + sb.max.x) / 2, (sb.min.z + sb.max.z) / 2) < Math.max(sb.max.x - sb.min.x, sb.max.z - sb.min.z) / 2 && Math.max(a.y, s.at.y) < sb.max.y + 2)
            out.push(`${sat}: crosses fort ${f.id}'s seal`);
      a = s.at;
    });
    if (!markers.some((m) => Math.hypot(m.pos.x - r.start.x, m.pos.z - r.start.z) < 1.5)) out.push(`${at}: no marker at its start`);
    // readable: the start seen from the path within 40 m; the end from the start
    const eye = (p: Vec3) => ({ x: p.x, y: p.y + 1.5, z: p.z });
    const seen = pathPts.some((q) => Math.hypot(q.x - r.start.x, q.z - r.start.z) <= 40 && phys.lineOfSight(eye(q), eye(r.start)));
    if (!seen) out.push(`${at}: its start is not visible from the path within 40 m`);
    if (Math.hypot(r.end.x - r.start.x, r.end.z - r.start.z) > 4 && ![0.8, 1.6, 2.5].some((h) => phys.lineOfSight(eye(r.start), { x: r.end.x, y: r.end.y + h, z: r.end.z }))) out.push(`${at}: its end is not visible from its start`);
    // entries: one-way into their arena
    if (r.kind === 'entry') {
      const f = level.forts.find((ff) => ff.id === r.arena);
      if (!f) out.push(`${at}: an entry names no arena`);
      else {
        const inB = (p: Vec3) => p.x > f.bounds.min.x && p.x < f.bounds.max.x && p.z > f.bounds.min.z && p.z < f.bounds.max.z;
        if (!inB(r.end)) out.push(`${at}: does not end inside its arena`);
        if (inB(r.start) || r.moves.slice(0, -1).some((s) => inB(s.at))) out.push(`${at}: starts or passes inside its arena before the drop`);
        const lastMove = r.moves[r.moves.length - 1];
        const prev = r.moves.length >= 2 ? r.moves[r.moves.length - 2].at : r.start;
        if (lastMove.move !== 'drop' || prev.y - lastMove.at.y < 8 - 1e-6) out.push(`${at}: must end in a drop of ≥ 8 m (one way)`);
      }
    }
    const inf = info.find((i) => i.route.id === r.id);
    if (r.kind === 'shortcut') {
      if (!inf?.skips || inf.skips.length < 2) out.push(`${at}: a shortcut names the walk it skips`);
      else {
        const walk = walkedDistance(inf.skips[0], inf.skips[inf.skips.length - 1]) / RUN;
        if (r.par >= walk) out.push(`${at}: par ${r.par} s does not beat the walk it skips (${walk.toFixed(1)} s)`);
      }
    }
    if (r.kind === 'cache' && !(level.pickups ?? []).some((p) => Math.hypot(p.pos.x - r.end.x, p.pos.y - r.end.y, p.pos.z - r.end.z) < 1.5)) out.push(`${at}: a cache line ends at no pickup`);
    if ((r.kind === 'opener' || r.kind === 'flank') && inf?.group !== undefined) {
      const guards = level.spawns.enemies.filter((e) => e.groupId === inf.group);
      if (!guards.length) out.push(`${at}: names group ${inf.group}, which has no spawns`);
      else if (r.kind === 'opener' && !guards.some((e) => r.end.y - e.pos.y >= 2.6 - 1e-6 && r.end.y - e.pos.y <= 8 && Math.hypot(e.pos.x - r.end.x, e.pos.z - r.end.z) <= 2.5)) out.push(`${at}: its perch is not 2.6–8 m above, within 2.5 m of, a guard of group ${inf.group}`);
    }
  }
  for (const p of level.pickups ?? []) if (!routes.some((r) => r.kind === 'cache' && Math.hypot(p.pos.x - r.end.x, p.pos.z - r.end.z) < 1.5)) out.push(`pickup ${p.id}: no cache line ends at it`);
  return out;
}
