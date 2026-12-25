// The palace's old fixed-height table went stale when the yard was lifted. Look within a guard leash plus
// 5 m of each post: merlons and temple walls narrower than his diameter, and small rock caps narrower than
// a planner cell plus his diameter. No entry for the wide walkway that replaced the old pair of merlons.
import { beforeAll, expect, it, onTestFinished } from 'vitest';
import { BODY_SIZE, FIXED_DT, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import * as palaceGround from '../../world/palaceGround';
import { gentlePlanner, GRID, isPartial, PENDING } from '../bandit/groundPath';
import { createShuriken } from '../combat';
import { throwShuriken } from '../shared/enemy';
import { LEASH_STRETCH } from '../shared/leashStretch';
import { COMBAT, HEAVY, MOVE } from '../shared/tuning';
import { newWayAsker, wayOnFoot, type WayPlanner } from '../shared/wayOnFoot';
import { H, R } from './heavy';
import { alertOn, setupReal } from './testkit';

// The temple court lands in another piece: until then neither switch exists, and the level is the original layout.
type Switch = { on: boolean } | undefined;
const templeCourt = Object.values(import.meta.glob('../../world/journey/palace/templeCourt.ts', { eager: true }))[0] as { TEMPLE_COURT_ON?: Switch } | undefined;
const COURT_SWITCHES = [templeCourt?.TEMPLE_COURT_ON, (palaceGround as unknown as { TEMPLE_COURT_GROUND_ON?: Switch }).TEMPLE_COURT_GROUND_ON].filter((s) => s !== undefined);

let level: Level, world: PhysicsWorld;
beforeAll(() => { level = buildJourney(1); world = new PhysicsWorld(level); }, 120_000);

// The garden closes K7 and removes its knight. Exercise his actual walls on the
// original layout; the other two posts still use the level as shipped.
function useStairwell() {
  const before = COURT_SWITCHES.map((s) => s.on);
  if (!before.some(Boolean)) return;
  const shipped = { level, world };
  onTestFinished(() => { ({ level, world } = shipped); });
  for (const s of COURT_SWITCHES) s.on = false;
  try { level = buildJourney(1); } finally { COURT_SWITCHES.forEach((s, i) => { s.on = before[i]; }); }
  world = new PhysicsWorld(level);
}

const knight = (id: number) => level.spawns.enemies.find(e => e.id === id && e.class === 'heavy')!;
const centre = ({ box: { min, max } }: Solid): Vec3 => {
  const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
  return { x, y: world.groundHeight(x, z, max.y + 0.05).y, z };
};

// The same question as HeavyActor asks; neither a budget timeout nor a partial route proves refusal.
function route(from: Vec3, to: Vec3) {
  const g = gentlePlanner(world, R, H, Math.max(MOVE.stepHeight, MOVE.snapDown) + 0.05, true);
  const asker = newWayAsker(), plan: WayPlanner = { path(a, b, now) {
    const r = g.path(a, b, 1, now);
    return r === PENDING ? 'unknown' : isPartial(r) ? 'unproven' : r ?? 'none';
  } };
  for (let tick = 0; tick < 6000; tick++) {
    const result = wayOnFoot(asker, plan, from, to, tick * FIXED_DT, GRID.stairRise + 0.1);
    if (result !== 'unknown') return result;
  }
  throw new Error('Unfinished planner search');
}

// A planner cell can span a staircase. A single unbroken rock face is different: walk the actual
// way with the knight's cylinder and his step height, rather than trusting the final waypoint's Y.
function walk(from: Vec3, path: Vec3[]): Vec3 {
  const body = { pos: { ...from }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
  let on = true;
  for (const q of path) {
    const speed = 4, budget = 2 * distXZ(q, body.pos) / speed + 1.5;
    for (let t = 0; distXZ(q, body.pos) > 0.35; t += FIXED_DT) {
      if (t >= budget) return body.pos;
      const k = speed / distXZ(body.pos, q);
      body.vel.x = k * (q.x - body.pos.x);
      body.vel.z = k * (q.z - body.pos.z);
      body.vel.y = on ? -1 : Math.max(-20, body.vel.y - 40 * FIXED_DT);
      on = world.moveAndCollide(body, FIXED_DT, { wasGrounded: on, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown }).grounded;
    }
  }
  return body.pos;
}

function fight(guard: EnemySpawn, top: Vec3, named: boolean) {
  // One cap (1499 today) meets a taller stone on the east. Stand 40 cm west of centre there,
  // not in the overlap where the player's unstuck rescue, rather than the knight, moves him.
  const spot = { ...top, y: top.y + 0.001 };
  const free = () => world.isFree(bodyBox({ pos: spot, ...BODY_SIZE.player }));
  if (!free()) spot.x -= 0.4;
  expect(free()).toBe(true);
  expect(world.groundHeight(spot.x, spot.z, spot.y).y).toBeCloseTo(top.y, 4);
  const w = setupReal([guard], spot, level), h = w.heavies[0], p = w.player;
  const outside = distXZ(guard.pos, spot) > HEAVY.guardLeash;
  let gap = 0, worst = 0, best = Infinity, hits = 0, first = Infinity;
  for (let tick = 0; tick < (named ? 40 : 10) * 60; tick++) {
    Object.assign(p.pos, spot);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
    p.health.invuln = 0;
    // An idle man beyond 14 m is not in his fight. Throw real stars from the outer cap and keep
    // the leash stretched for the whole ten seconds (a deflection counts too).
    if (outside && tick % 240 === 0) {
      const x = h.pos.x - spot.x, y = h.pos.y - spot.y, z = h.pos.z - spot.z;
      const k = COMBAT.shurikenSpeed / Math.hypot(x, y, z);
      throwShuriken(w.ctx(), createShuriken, { ownerId: p.id, faction: 'player', pos: { ...spot, y: spot.y + 1 },
        vel: { x: x * k, y: y * k, z: z * k }, damage: COMBAT.shurikenDamage, poiseDamage: COMBAT.shurikenPoise, hitKind: 'shuriken' });
    }
    if (tick % 60 === 0) alertOn(w, h);
    w.step();
    if (p.health.hp < p.health.max) { hits++; first = Math.min(first, tick * FIXED_DT); }
    const d = distXZ(h.pos, spot);
    if (h.view().telegraph !== undefined || d < best - 2) { gap = 0; best = Math.min(best, d); }
    else worst = Math.max(worst, ++gap);
  }
  console.log('[cap]', spot, { hits, first, warnings: w.events('enemyTelegraph').length, worst: worst * FIXED_DT });
  expect(hits).toBeGreaterThan(0);
  if (outside) expect(first).toBeLessThan(LEASH_STRETCH.after);
  expect(worst * FIXED_DT).toBeLessThan(4);
}

function inTable(s: Solid, tag: string, post: Vec3): boolean {
  if (s.tag !== tag) return false;
  const { min, max } = s.box;
  const width = Math.min(max.x - min.x, max.z - min.z);
  return width < 2 * R + (tag === 'rock' ? GRID.cell : 0) && distXZ(post, centre(s)) <= HEAVY.guardLeash + 5;
}

it('drops the same rock from the table when its cap is one cell wider than the limit', () => {
  const post = knight(3044).pos;
  const rock = level.solids.find(s => inTable(s, 'rock', post))!;
  const { x, z } = centre(rock), half = R + GRID.cell;
  const wide = { ...rock, box: { min: { ...rock.box.min, x: x - half, z: z - half }, max: { ...rock.box.max, x: x + half, z: z + half } } };
  expect(inTable(rock, 'rock', post)).toBe(true);
  expect(inTable(wide, 'rock', post)).toBe(false);
});

it.each([[3020, 'merlon'], [3030, 'temple-wall'], [3044, 'rock']] as [number, string][])(
  '%i: narrow %s tops are not routes or refuges', (id, tag) => {
    if (id === 3030) useStairwell();
    const guard = knight(id), post = guard.pos;
    let checked = 0, namedFight = false;
    for (const s of level.solids) {
      if (!inTable(s, tag, post)) continue;
      const { min, max } = s.box, top = centre(s);
      checked++;
      const named = tag === 'rock' && Math.hypot(top.x + 10.84, top.z - 762.5) < 0.1;
      const up = route(post, top);
      expect(route(top, post), `down from ${s.id}`).toBe('none');
      // Low caps are defined by the drop to the surrounding ground, not by whether the search
      // happened to return a path. Losing an approach must not silently skip its fight.
      const low = tag === 'rock' && [[min.x - 0.05, top.z], [max.x + 0.05, top.z], [top.x, min.z - 0.05], [top.x, max.z + 0.05]]
        .every(([x, z]) => top.y - world.groundHeight(x, z, top.y).y <= GRID.stairRise);
      if (!low) {
        expect(up, `up to ${s.id}`).toBe('none');
        continue;
      }
      if (!Array.isArray(up)) throw new Error(`No approach to low rock ${s.id}: ${up}`);
      const stop = walk(post, up);
      expect(stop.y, `on ${s.id}`).toBeLessThan(top.y - MOVE.stepHeight);
      expect(distXZ(stop, top), `stranded before ${s.id}`).toBeLessThan(2.5);
      fight(guard, top, named);
      namedFight ||= named;
    }
    expect(checked).toBeGreaterThan(0);
    if (tag === 'rock') expect(namedFight).toBe(true);
  }, 120_000,
);
