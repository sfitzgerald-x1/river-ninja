// ARCHER POSTS (test-only, never merged): can the player answer this archer from the main road, and can he get up to her?
// The setting is stretches.bench.test.ts's (the journey, seed 1, the beaten fort open); its small pieces are copied, for importing it runs it.
// Run: POST=2101|124|125 npx vitest run --maxWorkers=1 --testTimeout=0 src/mechanics/phantom/archerposts.bench.test.ts
import { expect, it } from 'vitest';
import type { Action, InputState, Level, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import * as CAMERA from '../../core/camera';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { dist3, distXZ, yawOf, type Box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { applySaveToLevel } from '../../game/runSave';
import { chainOfLevel } from '../../world/ascent/closure';
import { buildJourney } from '../../world/ascent/journey';
import { chainArc, chainAt, chainOf, type ChainPt } from '../../world/shrines';
import { ARCHER_AI } from '../archer';
import { GameEye, senseFor } from '../combat/fighter';
import { buildHudView } from '../shared/enemy';
import { isUnstandableTop } from '../shared/kinematics';
import { MOTOR_REACH } from '../shared/motorReach';
import { ARCHER, COMBAT, MOVE } from '../shared/tuning';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;

const EMPRESS = { title: "Empress's exit -> Gorge shrine", at: [-11, 30, 246], to: 15, beaten: [1, 2] };
const KING = { title: "King's exit -> Hamlet shrine", at: [-42, 6, -114.5], to: 8, beaten: [1] };
const POSTS: Record<string, { group: number; road: typeof KING }> = { 2101: { group: 231, road: EMPRESS }, 124: { group: 4, road: KING }, 125: { group: 4, road: KING } };
const ID = Number(env.POST), P = POSTS[env.POST ?? ''];
if (env.POST && !P) throw new Error(`no archer '${env.POST}': POST=${Object.keys(POSTS).join('|')}`);

// the probe's own settings (what the bodies can do comes from the tuning and the reach tables)
const NEAR = 24, FAR = 40, SPOTS = 12, SHOTS = 5;
// STAR RULE, the Mechanics Lead 2026-12-23 10:53
const DRAWS = 6, DRAW_TIME = 40, DRAW_AFTER = 0.25; // aim 'draw': warnings and s at most, and s from a warning's first step to his throw
const LOCK_POST = 2101, LOCK_AT = [190, 194, 198, 202, 205], LOCK_STARS = 3, LOCK_EVERY = 0.6; // the lock's mark: m along the road, stars, s between them
const CELL = 0.5; // m, the flood fill's grid
const LIFT = 0.02; // m the body boxes are held above what they stand on
const LOOK = 1.2; // m above the road's own height from which its ground is looked for
const OFF_LINE = 3; // m the ground may lie from the road's own height; beyond, the line is in the air there (the gap, the slot gorge)
const HALF = 60; // m, half the side of the flood fill's square round her (more if the road is farther)
const { radius: R, height: H } = BODY_SIZE.player;
const RAMP = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

const say = (m: string) => console.log(`[post] ${m}`);
const f1 = (v: number) => v.toFixed(1);
const at = (p: Vec3) => `(${f1(p.x)}, ${f1(p.y)}, ${f1(p.z)})`;
const what = (s: Solid | null | undefined) => (s ? `solid '${s.tag ?? s.material}'` : 'terrain');
/** targeting.ts chestOf, for a body that is not there */
const chest = (p: Vec3, kind: 'player' | 'ninja'): Vec3 => ({ x: p.x, y: p.y + BODY_SIZE[kind].height * 0.6, z: p.z });
/** his standing body with its feet at p, stretched up to stand at `top` as well */
const body = (p: Vec3, top = p.y): Box3 => ({ min: { x: p.x - R, y: p.y + LIFT, z: p.z - R }, max: { x: p.x + R, y: top + LIFT + H, z: p.z + R } });

/** The height of his feet standing (or swimming) at x/z on the ground `g`, or null: too steep, no footing, no room, or water that takes him back. */
function stand(ph: PhysicsWorld, x: number, z: number, g: { y: number; solid: Solid | null }): number | null {
  const b = ph.level.bounds;
  if (x < b.min.x + R || x > b.max.x - R || z < b.min.z + R || z > b.max.z - R) return null;
  const surface = ph.waterAt(x, z)?.surfaceY ?? -Infinity;
  let y = g.y;
  if (surface - g.y > MOVE.shallowDepth) y = surface - MOVE.swimFloat;
  else {
    if (g.solid ? isUnstandableTop(g.solid) : ph.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) return null;
    // (the body rests on the highest ground under its corners)
    for (const [i, k] of [[-R, -R], [R, -R], [-R, R], [R, R]]) y = Math.max(y, ph.groundHeight(x + i, z + k, g.y + MOVE.stepHeight).y);
    if (y - g.y > Math.max(MOVE.stepHeight, g.solid ? 0 : RAMP * R * Math.SQRT2)) return null;
  }
  const box = body({ x, y, z });
  return ph.isFree(box) && !ph.inZone(box, 'deepWater') && !ph.inZone(box, 'killVolume') ? y : null;
}

// ---------------------------------------------------------------- the level and the road
/** The level as he finds it on this stretch, with her alone in it. */
function levelOf(base: Level): Level {
  const L = structuredClone(base);
  const beaten = P.road.beaten.map((id) => ({ fortId: id, boss: (L.spawns.enemies.find((e) => e.id === (L.forts.find((f) => f.id === id) as B).bossSpawnId) as B)?.boss }));
  applySaveToLevel(L, { beaten: beaten as B, killed: [], spent: [] });
  L.spawns.enemies = L.spawns.enemies.filter((e) => e.id === ID);
  return L;
}
/** `m`: metres from the stretch's start; `free`: his body has room there; `d`: chest to chest */
interface RoadPt { m: number; pos: Vec3; free: boolean; d: number; clear: boolean }
function roadOf(ch: ChainPt[], ph: PhysicsWorld, s0: number, s1: number, her: Vec3): { road: RoadPt[]; inAir: number } {
  const road: RoadPt[] = [];
  let inAir = 0, last = -Infinity;
  for (let s = s0; s <= s1; s++) {
    const q = chainAt(ch, s), k = Math.max(1, ch.findIndex((c) => c.s >= s)), a = ch[k - 1], b = ch[k];
    const line = a.y + ((b.y - a.y) * (s - a.s)) / Math.max(1e-6, b.s - a.s);
    const g = ph.groundHeight(q.x, q.z, Math.max(line, last) + LOOK), y = stand(ph, q.x, q.z, g);
    last = g.y;
    if (Math.abs(g.y - line) > OFF_LINE) { inAir++; continue; }
    const pos = { x: q.x, y: y ?? g.y, z: q.z }, from = chest(pos, 'player'), to = chest(her, 'ninja');
    road.push({ m: Math.round(s - s0), pos, free: y !== null, d: dist3(from, to), clear: ph.lineOfSight(from, to) });
  }
  return { road, inAir };
}

// ---------------------------------------------------------------- the throws
type Aim = 'bench' | 'crosshair' | 'held' | 'draw';
/** The last six for aim 'draw': her warnings, stars evaded, draws broken, arrows loosed, s from a warning's first step to its star's arrival at
 *  her, warnings he had no star for. */
interface Thrown { thrown: number; hits: number; deflects: number; stops: string[]; fell: boolean; died: boolean; lost: number; moved: number; warnings: number; evaded: number; broken: number; arrows: number; arrivals: number[]; empty: number }
interface Stage { sim: Sim; gates: GateController; player: B; her: B; eye: GameEye; restPitch: number }
/** A fresh sim: he stands at `spot` with SHOTS shurikens and looks toward her post. */
function stageAt(base: Level, spot: RoadPt, post: Vec3): Stage {
  const L = levelOf(base), yaw = yawOf({ x: post.x - spot.pos.x, y: 0, z: post.z - spot.pos.z });
  L.spawns.player = { ...spot.pos, y: spot.pos.y + LIFT };
  L.spawns.playerYaw = yaw;
  (COMBAT as B).shurikenMax = SHOTS; // (read as his combat is made)
  const sim = new Sim(L, { activation: true }), gates = new GateController(sim);
  const player = components.createPlayer(sim, L) as B;
  components.spawnSome(sim, L, L.spawns.enemies);
  const her = sim.actors.find((a) => a.id === ID) as B;
  const eye = new GameEye(sim.physics, player, yaw), follow = eye.cam.follow.bind(eye.cam);
  (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes: CAMERA.cameraPasses });
  return { sim, gates, player, her, eye, restPitch: eye.cam.pitch };
}
/** Turns `i`'s camera so that the crosshair is where the throw goes at her chest, raised by the shuriken's drop past the auto-target's range; it is
 *  put on the far end of the aim ray, for the throw leaves his chest toward what the camera's ray meets. */
function crosshair(i: InputState, { player, her, eye, restPitch }: Stage): InputState {
  const from = chest(player.pos, 'player'), to = chest(her.pos, 'ninja'), d = dist3(from, to), c = eye.cam.position;
  if (d > COMBAT.throwAutoRange) to.y += (COMBAT.shurikenGravity / 2) * Math.max(0, d / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime) ** 2;
  const k = (COMBAT.aimRange - dist3(c, from)) / dist3(from, to);
  const v = { x: from.x + (to.x - from.x) * k - c.x, y: from.y + (to.y - from.y) * k - c.y, z: from.z + (to.z - from.z) * k - c.z };
  i.cameraYaw = yawOf(v);
  i.cameraPitch = Math.atan2(v.y, Math.hypot(v.x, v.z)) - restPitch; // (GameEye adds the rest pitch)
  return i;
}
/** What a star that ended at `p` struck, and how far from her that is. */
function stopAt({ sim, her }: Stage, p: Vec3): string {
  const near = (d: number): Vec3 => ({ x: p.x + d, y: p.y + d, z: p.z + d });
  return `${what(sim.physics.querySolids({ min: near(-0.05), max: near(0.05) })[0])} ${f1(dist3(p, chest(her.pos, 'ninja')))} m from her`;
}
/** One fresh sim: he stands at `spot` and throws SHOTS shurikens at her (aim 'draw': one into each of her warnings); she knows of him from the start. */
function throwFrom(base: Level, spot: RoadPt, post: Vec3, aim: Aim): Thrown {
  const stage = stageAt(base, spot, post), { sim, gates, player, her, eye } = stage;
  const o: Thrown = { thrown: 0, hits: 0, deflects: 0, stops: [], fell: false, died: false, lost: 0, moved: 0, warnings: 0, evaded: 0, broken: 0, arrows: 0, arrivals: [], empty: 0 };
  // STAR RULE, the Mechanics Lead 2026-12-23 10:53: `open` is her last warning, until he has thrown into it; `into` the one of his last throw
  const w = { open: null as { at: number } | null, into: null as { at: number } | null, counts: false, aborts: her.aborts.hit as number }, starOf = new Map<number, { at: number }>();
  if (aim === 'draw') {
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== ID || !(e.duration > 0)) return;
      w.counts = o.warnings < DRAWS; // (one that begins as the last star flies out is not looked at)
      w.open = w.counts ? { at: sim.time } : null;
      if (w.counts) o.warnings++;
    });
    sim.events.on('throw', (e) => {
      if (e.ownerId === ID && e.kind === 'arrow' && w.counts) o.arrows++;
      if (e.ownerId === player.id && w.into) starOf.set(e.projectileId, w.into);
    });
    sim.events.on('projectileImpact', (e) => {
      const into = starOf.get(e.projectileId);
      if (into && e.onEntity) o.arrivals.push(sim.time - into.at);
    });
    // (her own count goes up only if the hit found her in a draw, which is over with it)
    sim.events.on('hit', (e) => { if (e.targetId === ID && her.aborts.hit > w.aborts) (w.aborts = her.aborts.hit), o.broken++; });
  }
  const mine = new Set<number>();
  sim.events.on('throw', (e) => { if (e.ownerId === player.id) mine.add(e.projectileId), o.thrown++; });
  sim.events.on('hit', (e) => { if (e.attackerId === player.id && e.targetId === ID && e.damage > 0) o.hits++; });
  sim.events.on('deflect', (e) => { if (e.attackerId === player.id && e.targetId === ID) o.deflects++; });
  sim.events.on('projectileImpact', (e) => {
    if (!mine.has(e.projectileId) || e.onEntity) return;
    o.stops.push(stopAt(stage, e.pos));
  });
  const step = (i: B) => {
    if (aim === 'held') Object.assign(her.vel, { x: 0, y: 0, z: 0 }); // (a hit's push would stay in it and lead his next throw astray)
    sim.step(eye.see(i), FIXED_DT);
    gates.step();
    o.moved = Math.max(o.moved, dist3(her.pos, post));
    o.died ||= !player.alive(); // (he would get up again by himself)
  };
  const look = (pressed: string[]) => {
    const s = senseFor(sim, player, [her], []);
    const i = s.aim({ x: her.pos.x, y: her.pos.y + 1.1, z: her.pos.z }, [], pressed);
    return aim === 'bench' ? i : crosshair(i, stage);
  };
  for (let k = 0; k < 10; k++) step(null);
  const hp = player.hp();
  her.notice(sim.context(emptyInput(), FIXED_DT), player.pos, 'group');
  if (aim === 'held') her.canSleep = () => 'hold'; // (the Sim's own way to skip an actor's updates: she stands, and can be hit)
  let last = sim.time;
  const end = sim.time + (aim === 'draw' ? DRAW_TIME : 15);
  /** aim 'draw': is it time to throw into her warning? Asked once a step. */
  const intoDraw = (): boolean => {
    if (!w.open || sim.time - w.open.at < DRAW_AFTER - 1e-9) return false;
    const into = w.open;
    w.open = null;
    if (player.hud().shuriken <= 0) return o.empty++, false;
    w.into = into;
    return true;
  };
  while ((aim === 'draw' ? o.warnings < DRAWS || w.open : o.thrown < SHOTS) && her.alive() && player.alive() && sim.time < end) {
    const now = aim === 'draw' ? intoDraw() : sim.time - last > 0.45 && player.hud().shuriken > 0; // (the bench's rhythm)
    if (now) last = sim.time;
    step(look(now ? ['throw'] : []));
  }
  for (let t = 0; t < COMBAT.shurikenLife + 0.2; t += FIXED_DT) step(null); // (the last ones fly out)
  o.fell = !her.alive();
  o.lost = hp - Math.max(0, player.hp());
  o.evaded = her.starGuard?.n ?? 0;
  return o;
}

// ---------------------------------------------------------------- STAR RULE, the Mechanics Lead 2026-12-23 10:53: the lock's mark
interface LockStar { mark: string; id: number | null; at: number; end: string | null; reached: boolean }
/** What the lock's mark says, from the view the HUD draws it from: HudView.lockOutOfReach, absent while a throw would reach (src/ui/lockMark.ts). */
function markOf({ sim, player }: Stage): 'no lock' | 'in reach' | 'OUT OF REACH' {
  const v = buildHudView(sim.actors, player);
  return !v.lockOn ? 'no lock' : v.lockOutOfReach ? 'OUT OF REACH' : 'in reach';
}
/** One fresh sim: he looks at her, locks on (Q; again every half second while there is no lock, 3 s at most) and throws LOCK_STARS stars. */
function lockFrom(base: Level, spot: RoadPt, post: Vec3): { mark: string; stars: LockStar[]; died: boolean } {
  const stage = stageAt(base, spot, post), { sim, gates, player, her, eye } = stage, stars: LockStar[] = [];
  const now = { struck: false, evaded: 0, died: false, lockAt: -Infinity };
  sim.events.on('throw', (e) => {
    const s = stars[stars.length - 1];
    if (e.ownerId === player.id && s && s.id === null) (s.id = e.projectileId), (s.at = sim.time);
  });
  sim.events.on('hit', (e) => { if (e.attackerId === player.id && e.targetId === ID) now.struck = true; });
  sim.events.on('projectileImpact', (e) => {
    const s = stars.find((q) => q.id === e.projectileId);
    if (!s) return;
    // (the hit, or her evasion, has just been told in this same step)
    const n = her.starGuard?.n ?? 0;
    s.reached = e.onEntity;
    s.end = e.onEntity ? (now.struck ? 'landed on her' : n > now.evaded ? 'evaded by her' : 'turned off by her') : `${sim.time - s.at >= COMBAT.throwLife ? 'fell short, ' : ''}${stopAt(stage, e.pos)}`;
    now.struck = false;
    now.evaded = n;
  });
  const step = (pressed: Action[] | null) => {
    const i = pressed && crosshair(senseFor(sim, player, [her], []).aim({ x: her.pos.x, y: her.pos.y + 1.1, z: her.pos.z }, [], pressed), stage);
    sim.step(eye.see(i), FIXED_DT);
    gates.step();
    now.died ||= !player.alive();
  };
  /** he keeps looking at her, and locks on again whenever there is no lock */
  const watch = () => {
    const press = markOf(stage) === 'no lock' && sim.time - now.lockAt >= 0.5;
    if (press) now.lockAt = sim.time;
    step(press ? ['lock'] : []);
  };
  for (let k = 0; k < 10; k++) step(null);
  her.notice(sim.context(emptyInput(), FIXED_DT), player.pos, 'group');
  for (let t = 0; t < 0.5; t += FIXED_DT) step([]);
  for (let t = 0; t < 3 && markOf(stage) === 'no lock' && !now.died; t += FIXED_DT) watch();
  step([]);
  const mark = markOf(stage);
  for (let k = 0; k < LOCK_STARS && !now.died; k++) {
    stars.push({ mark: markOf(stage), id: null, at: sim.time, end: null, reached: false });
    step(['throw']);
    for (let t = FIXED_DT; t < LOCK_EVERY - 1e-9 && !now.died; t += FIXED_DT) watch();
  }
  for (let t = 0; t < 3; t += FIXED_DT) step(null); // (a spent star falls for up to 1.6 s more)
  return { mark, stars, died: now.died };
}
function lockMarks(base: Level, road: RoadPt[], post: Vec3): void {
  say(`5 THE LOCK'S MARK UNDER HER ROOF: he looks at her, locks on, and throws ${LOCK_STARS} stars ${LOCK_EVERY} s apart, a fresh sim each; the mark is HudView.lockOutOfReach (absent: in reach), as he throws the first`);
  const wrong: number[] = [];
  let tried = 0;
  for (const m of LOCK_AT) {
    const q = road.find((p) => p.m === m);
    if (!q || !q.free) { say(`5   ${m} m along: NOT TRIED, ${q ? 'no room for him to stand there' : 'no road point there'}`); continue; }
    tried++;
    const r = lockFrom(base, q, post), left = r.stars.filter((s) => s.id !== null);
    if (r.mark === 'in reach' && left.length && !left.some((s) => s.reached)) wrong.push(m);
    say(`5   ${m} m along, ${f1(q.d)} m from her, the line chest to chest ${q.clear ? 'clear' : 'blocked'}: ${r.mark === 'no lock' ? 'NOT LOCKED, no mark' : `locked, the mark says '${r.mark}'`} | ${r.stars.map((s, k) => `star ${k + 1}${s.mark === r.mark ? '' : ` (now: ${s.mark})`}: ${s.id === null ? 'never left his hand' : (s.end ?? 'no event of its end')}`).join('; ') || 'no star'}${r.died ? ' | HE DIED' : ''}`);
  }
  say(`5 the mark says 'in reach' while no star reached her: at ${wrong.length} of ${tried} points${wrong.length ? ` (${wrong.join(', ')} m along)` : ''}`);
}

// ---------------------------------------------------------------- the ways up
interface Place extends Vec3 { ix: number; iz: number; solid: boolean; from: number; how: string }
interface Move { name: string; reach: number; can(a: Place, b: Place, d: number): boolean }
type Gap = Record<'-2' | '-1' | '0' | '1' | '2', { comfortable: number }>;
/** Metres he crosses to a place `rise` higher: the measured gap at the next higher step of the table; above its last one (2 m) it falls evenly to 0 at `top`. */
function gapAt(t: Gap, rise: number, top: number): number {
  if (rise > top) return -1;
  if (rise > 2) return (t['2'].comfortable * (top - rise)) / (top - 2);
  return t[String(Math.max(-2, Math.ceil(rise)) || 0) as keyof Gap].comfortable;
}
function waysUp(ph: PhysicsWorld, post: Vec3, road: RoadPt[], half: number): string {
  // every place in the square where he can stand, at every height
  const N = 2 * Math.ceil(half / CELL) + 1, x0 = post.x - ((N - 1) / 2) * CELL, z0 = post.z - ((N - 1) / 2) * CELL;
  const places: Place[] = [], cols: number[][] = [], open = new Uint16Array(N * N);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const x = x0 + ix * CELL, z = z0 + iz * CELL, col: number[] = [];
    for (let from = Infinity; ; ) {
      const g = ph.groundHeight(x, z, from), y = stand(ph, x, z, g);
      if (y !== null) col.push(places.push({ x, y, z, ix, iz, solid: g.solid !== null, from: -1, how: '' }) - 1);
      if (!g.solid) break;
      from = g.y - 0.01;
    }
    open[cols.push(col) - 1] = col.length;
  }
  const free = (p: Vec3, top = p.y) => ph.isFree(body(p, top));
  /** up at a, level across, down at b: just over the higher of the two, or as high as the jump goes */
  const flies = (a: Place, b: Place, d: number, apex: number) => [Math.max(a.y, b.y), a.y + apex].some((h) => {
    if (h < Math.max(a.y, b.y) || !ph.lineOfSight({ x: a.x, y: h + H / 2, z: a.z }, { x: b.x, y: h + H / 2, z: b.z }) || !free(a, h) || !free(b, h)) return false;
    for (let k = CELL; k < d; k += CELL) if (!free({ x: a.x + ((b.x - a.x) * k) / d, y: h, z: a.z + ((b.z - a.z) * k) / d })) return false;
    return true;
  });
  const { gap, landOn, ledgeGrab } = MOTOR_REACH.jump;
  const jump = (name: string, t: Gap, top: number, apex: number, solidOnly = false): Move => ({
    name, reach: Math.max(...Object.values(t).map((g) => g.comfortable)),
    can: (a, b, d) => (b.solid || !solidOnly) && d <= gapAt(t, b.y - a.y, top) && flies(a, b, d, apex),
  });
  const walk: Move = {
    name: 'walk', reach: CELL * 1.5,
    can: (a, b, d) => {
      const dy = b.y - a.y;
      return dy < -MOVE.stepHeight ? free(b, a.y) : dy <= MOVE.stepHeight || (!a.solid && !b.solid && dy <= d * RAMP);
    },
  };
  /** beside a face, from what a jump reaches to where his hands reach the top: something to climb at every half metre */
  const climb: Move = {
    name: 'climb', reach: CELL * 3,
    can: (a, b) => {
      if (b.y - a.y <= landOn.jump.comfortable || !free(a, b.y)) return false;
      const end = b.solid ? b.y - H - MOVE.ledgeReachUp : b.y - MOVE.stepHeight;
      for (let y = b.solid ? a.y + landOn.jump.comfortable : Math.min(end, a.y + landOn.jump.comfortable); y <= end; y += CELL) {
        const q = body({ x: a.x, y, z: a.z });
        q.min.x -= CELL; q.min.z -= CELL; q.max.x += CELL; q.max.z += CELL;
        if (!ph.inZone(q, 'climb') && !ph.querySolids(q).some((s) => s.climbable && !isUnstandableTop(s))) return false;
      }
      return true;
    },
  };
  const single = jump('jump', gap.run, landOn.jump.comfortable, landOn.jump.comfortable);
  const double = jump('double jump', gap.sprintDouble, landOn.double.comfortable, landOn.double.comfortable);
  const grab = jump('ledge grab', gap.sprintDouble, ledgeGrab.double.comfortable, landOn.double.comfortable, true);
  const passes: { name: string; label: string; moves: Move[] }[] = [
    { name: 'on foot', label: 'on foot', moves: [walk] },
    { name: 'with a jump (single)', label: 'jump', moves: [walk, single] },
    { name: 'with a jump (double)', label: 'jump (double)', moves: [walk, single, double] },
    { name: 'with a climb', label: 'climb', moves: [walk, single, double, grab, climb] },
  ];
  say(`4 ways up: A GEOMETRIC ESTIMATE, not the motor: flood fill, grid ${CELL} m, ${f1(half)} m to each side of her, ${places.length} places to stand, from the road; goal: within 2 m (plan) and 1 m (height) of her feet`);
  say(`4   limits: step ${MOVE.stepHeight} m, slope ${MAX_WALK_SLOPE_DEG} deg, drops of any depth; the comfortable values of MOTOR_REACH.jump: lands on ${landOn.jump.comfortable} m (single) / ${landOn.double.comfortable} m (double), ledge grab ${ledgeGrab.double.comfortable} m (double, solids only), level gap ${gap.run['0'].comfortable} m (run) / ${gap.sprintDouble['0'].comfortable} m (sprint + double); climb: any height beside climbable solids or 'climb' zones; no dash, wall run or wall kicks (the full kit's highest measured lip: ${Math.max(...MOTOR_REACH.lip.rise)} m)`);
  const isGoal = (p: Vec3) => distXZ(p, post) <= 2 && Math.abs(p.y - post.y) <= 1;
  say(`4   places to stand at the goal: ${places.filter(isGoal).length}${places.some(isGoal) ? '' : ' (THE GRID HAS NONE: "not reached" below says nothing)'}`);

  const order: number[] = [];
  let goal = -1, label = 'none found', by = '';
  const visit = (id: number, from: number, how: string) => {
    const p = places[id];
    p.from = from; p.how = how;
    open[p.iz * N + p.ix]--;
    order.push(id);
    if (goal < 0 && isGoal(p)) goal = id;
  };
  for (const q of road) {
    const ix = Math.round((q.pos.x - x0) / CELL), iz = Math.round((q.pos.z - z0) / CELL);
    if (!q.free || ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
    for (const id of cols[iz * N + ix]) if (!places[id].how && Math.abs(places[id].y - q.pos.y) <= 1) visit(id, -1, 'road');
  }
  expect(order.length, 'places of the road in the flood fill').toBeGreaterThan(0);
  for (const pass of passes) {
    if (goal >= 0 && by) { say(`4   ${pass.name}: reached (the way ${by})`); continue; }
    const reach = Math.max(...pass.moves.map((m) => m.reach)), n = Math.ceil(reach / CELL), around: { dx: number; dz: number; d: number }[] = [];
    for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
      const d = Math.hypot(dx, dz) * CELL;
      if (d > 0 && d <= reach) around.push({ dx, dz, d });
    }
    around.sort((a, b) => a.d - b.d);
    for (let i = 0; i < order.length && goal < 0; i++) {
      const a = places[order[i]];
      for (const o of around) {
        const ix = a.ix + o.dx, iz = a.iz + o.dz;
        if (ix < 0 || iz < 0 || ix >= N || iz >= N || !open[iz * N + ix]) continue;
        for (const id of cols[iz * N + ix]) {
          if (places[id].how) continue;
          const m = pass.moves.find((q) => o.d <= q.reach && q.can(a, places[id], o.d));
          if (m) visit(id, order[i], m.name);
        }
      }
    }
    if (goal < 0) {
      const p = order.map((id) => places[id]).reduce((b, q) => (dist3(q, post) < dist3(b, post) ? q : b));
      say(`4   ${pass.name}: NOT reached; ${order.length} places reached, the nearest ${at(p)}: ${f1(distXZ(p, post))} m from her in plan, rise still missing ${f1(post.y - p.y)} m`);
      continue;
    }
    by = pass.name; label = pass.label;
    const way: Place[] = [];
    for (let id = goal; id >= 0; id = places[id].from) way.unshift(places[id]);
    let length = 0, rise = 0, drop = 0;
    const leaps: string[] = [];
    way.slice(1).forEach((p, i) => {
      const dy = p.y - way[i].y;
      length += dist3(p, way[i]); rise = Math.max(rise, dy); drop = Math.max(drop, -dy);
      if (p.how !== 'walk') leaps.push(`${p.how} ${at(way[i])} -> ${at(p)}, ${f1(distXZ(p, way[i]))} m across, ${dy >= 0 ? '+' : ''}${dy.toFixed(2)} m`);
    });
    const shown = [...new Set(Array.from({ length: 10 }, (_, k) => Math.round((k * (way.length - 1)) / 9)))];
    say(`4   ${pass.name}: REACHED; a way of ${f1(length)} m (the first found, not the shortest), highest single rise ${rise.toFixed(2)} m, deepest drop ${drop.toFixed(2)} m`);
    say(`4     along it: ${shown.map((k) => at(way[k])).join(' ')}`);
    if (leaps.length) say(`4     not walked: ${leaps.slice(0, 10).join(' | ')}${leaps.length > 10 ? ` | and ${leaps.length - 10} more` : ''}`);
  }
  return label;
}

(P ? it : it.skip)(`archer ${env.POST ?? ''}: from the road, and up to her`, () => {
  const base = buildJourney(1), ch = chainOf(chainOfLevel(base) as Vec3[]);
  const L = levelOf(base), spawn = L.spawns.enemies[0];
  expect(spawn, `archer ${ID} is on the level`).toBeDefined();
  expect([spawn.class, spawn.groupId]).toEqual(['archer', P.group]);
  const shrine = L.checkpoints.find((c) => c.id === P.road.to && c.shrine);
  if (!shrine) throw new Error(`no shrine ${P.road.to} on this level`);
  const sim = new Sim(L);
  new GateController(sim); // (puts the seals that still stand into the world)
  const ph = sim.physics, s0 = chainArc(ch, P.road.at[0], P.road.at[2]).s, s1 = chainArc(ch, shrine.pos.x, shrine.pos.z).s;
  const under = ph.groundHeight(spawn.pos.x, spawn.pos.z, spawn.pos.y + MOVE.stepHeight), post = { x: spawn.pos.x, y: under.y, z: spawn.pos.z };
  const { road, inAir } = roadOf(ch, ph, s0, s1, post);
  expect(road.length, 'metres of road').toBeGreaterThan(0);

  const near = road.reduce((b, q) => (distXZ(q.pos, post) < distXZ(b.pos, post) ? q : b)), plan = distXZ(near.pos, post);
  say(`1 archer ${ID}, group ${spawn.groupId}, on ${P.road.title} (${f1(s1 - s0)} m; ${inAir} m of the line over a gap, left out): post ${at(spawn.pos)}, stands on ${what(under.solid)} at ${under.y.toFixed(2)}, terrain there ${ph.terrainHeight(post.x, post.z).toFixed(2)}${spawn.watch ? `, a posted lookout: by her own choice she keeps to this surface within ${ARCHER_AI.postRadius} m of it` : ''}${spawn.patrol ? ', patrols' : ''}`);
  say(`1 nearest road point ${at(near.pos)}, ${f1(near.m)} m along: ${f1(plan)} m in plan, ${f1(dist3(near.pos, post))} m straight; she stands ${f1(post.y - near.pos.y)} m above it`);

  const clear = road.filter((q) => q.clear);
  say(`2 sight, chest to chest, she at her post, a point each metre: ${clear.length} of ${road.length} m clear`);
  for (let i = 0; i < clear.length; ) {
    let j = i;
    while (j + 1 < clear.length && clear[j + 1].m - clear[j].m < 1.5) j++;
    const ds = clear.slice(i, j + 1).map((q) => q.d);
    say(`2   clear from ${clear[i].m} to ${clear[j].m} m: nearest ${f1(Math.min(...ds))} m, farthest ${f1(Math.max(...ds))} m`);
    i = j + 1;
  }
  const metres = (lo: number, hi: number) => clear.filter((q) => q.d > lo && q.d <= hi).length, shot = metres(-1, ARCHER.maxRange);
  say(`2 metres of road with a clear line: within ${NEAR} m ${metres(-1, NEAR)}, ${NEAR} to ${FAR} m ${metres(NEAR, FAR)}, beyond ${FAR} m ${metres(FAR, Infinity)}`);
  say(`2 she can shoot him from her post on ${shot} m of road (a clear line and within ${ARCHER.maxRange} m; no-draw zones and whether she has noticed him are not counted)`);
  expect(clear.length, 'road points with a clear line').toBeGreaterThan(0);

  // spread evenly over the clear part, the nearest point always among them; told from the nearest on
  const can = clear.filter((q) => q.free && q.d <= FAR), n = Math.min(SPOTS, can.length), picks = Array.from({ length: n }, (_, k) => Math.round((k * (can.length - 1)) / Math.max(1, n - 1)));
  if (n) {
    const best = can.reduce((b, q, k) => (q.d < can[b].d ? k : b), 0);
    picks[picks.reduce((b, k, i) => (Math.abs(k - best) < Math.abs(picks[b] - best) ? i : b), 0)] = best;
  }
  const spots = [...new Set(picks)].map((k) => can[k]).sort((a, b) => a.d - b.d);
  say(`3 throws from ${spots.length} of ${can.length} road points, ${SHOTS} shurikens each, a fresh sim each, she knows of him from the start (hits fewer than ${SHOTS} with FELL: she died of them)`);
  say(`3   bench = aimed as stretches.bench does (beyond the auto-target's ${COMBAT.throwAutoRange} m its camera looks under her); crosshair = on her, raised for the drop; held = crosshair, her updates skipped (canSleep 'hold'); draw = crosshair, but one star ${DRAW_AFTER} s after the first step of each warning of hers, at most ${DRAWS} warnings or ${DRAW_TIME} s (not in the SUMMARY)`);
  const hitWithin = { near: false, far: false };
  for (const q of spots) for (const aim of ['bench', 'crosshair', 'held', 'draw'] as const) {
    const r = throwFrom(base, q, post, aim), gone = r.thrown - r.hits - r.deflects - r.stops.length;
    if (aim === 'draw') {
      // STAR RULE, the Mechanics Lead 2026-12-23 10:53
      const s = [...r.arrivals].sort((a, b) => a - b), mid = s.length ? `${((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2).toFixed(2)} s` : 'none arrived';
      say(`3   ${q.m} m along, ${f1(q.d)} m from her, draw: warnings ${r.warnings}, throws ${r.thrown}, landed ${r.hits}, evaded ${r.evaded}, stopped by ${r.stops.join('; ') || 'nothing'}${gone ? `, ${gone} without an event` : ''}${r.empty ? `, no star in hand ${r.empty} times` : ''} | draws broken ${r.broken}, arrows that left all the same ${r.arrows} | from the warning's start to the star's arrival, median ${mid} | ${r.fell ? 'she FELL' : 'she did not fall'}${r.died ? ' | HE DIED' : ''} | she was up to ${f1(r.moved)} m from her post, he lost ${r.lost} hearts`);
      continue;
    }
    if (r.hits && aim !== 'held') hitWithin[q.d <= NEAR ? 'near' : 'far'] = true;
    say(`3   ${q.m} m along, ${f1(q.d)} m from her, ${aim}: throws ${r.thrown}, hits ${r.hits}${r.fell ? ' FELL' : ''}, deflects ${r.deflects}, stopped by ${r.stops.join('; ') || 'nothing'}${gone ? `, ${gone} without an event` : ''} | she was up to ${f1(r.moved)} m from her post, he lost ${r.lost} hearts`);
  }

  const label = waysUp(ph, post, road, Math.max(HALF, plan + 20));
  if (ID === LOCK_POST) lockMarks(base, road, post);
  const answer = (hit: boolean, inBand: (q: RoadPt) => boolean) => (hit ? 'yes' : spots.some(inBand) ? 'no' : can.some(inBand) ? 'not tried' : 'no (no point to throw from)');
  say(`SUMMARY ${ID}: nearest road point ${f1(plan)} m | hit from the road within ${NEAR} m: ${answer(hitWithin.near, (q) => q.d <= NEAR)}, ${NEAR} to ${FAR} m: ${answer(hitWithin.far, (q) => q.d > NEAR)} | way up: ${label} | she can shoot him on ${shot} m of road`);
}, 3_600_000);
