// The Bandit King HANGING BY AN EDGE (king.ts `hangs`, `treads`): a corner of his body rests on something, and the ground under his middle is deeper below his feet than he walks down. Judged by
// his middle, every step was refused, also back: he stood on the rubble steps north of his fort for up to 72 s. Now such a step is judged by how far his BODY falls.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level, type SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { bodyBox } from '../../core/physics';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_MOAT_ON } from '../../world/banditMoat';
import { BANDIT_KING } from '../shared/tuning';
import { KING_H, KING_R, type BanditKing } from './king';
import { at, flatLevel, setupReal, solid } from './kingkit';

interface Inside {
  wish: { x: number; z: number };
  campTarget: boolean;
  grounded: boolean;
  decideIn: number;
  aimPivotYaw: number | null;
  integrate(ctx: SimContext, kinematic: boolean): void;
  hangs(ctx: SimContext): boolean;
  openPathOk(ctx: SimContext, d: Vec3): boolean;
}
const inside = (king: BanditKing): Inside => king as unknown as Inside;
const LIMIT = BANDIT_KING.walkMaxDrop;
const DIRS = Array.from({ length: 16 }, (_, k) => ({ x: Math.sin((k * Math.PI) / 8), y: 0, z: Math.cos((k * Math.PI) / 8) }));

/** The King in a level, on foot out of his camp, and `put`: his body on a place, at rest there. */
function king(level: Level, spawn: EnemySpawn, playerAt: Vec3) {
  const w = setupReal([{ ...spawn }], playerAt, level, 0, { henchmen: false, check: false }), k = w.king()!, his = inside(k);
  /** `calm`: he begins no attack meanwhile. In the middle of one he is rooted, and no push moves him. */
  const hold = (p: Vec3, s: number, each?: (t: number) => void, calm = false): void => {
    for (let i = 1; i <= Math.round(s * 60); i++) {
      if (calm) his.decideIn = 1;
      Object.assign(w.player.pos, p);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      w.player.health.hp = w.player.health.max;
      w.step(scriptedInput([], [], [], 0));
      each?.(i / 60);
    }
  };
  const put = (p: Vec3): void => {
    Object.assign(k.pos, p);
    Object.assign(k.vel, { x: 0, y: 0, z: 0 });
    his.campTarget = false;
    his.grounded = true;
  };
  /** One step of his body alone with a wish: the height he fell in it if he landed deeper than he stood. */
  const push = (d: Vec3): void => {
    his.wish = { x: d.x * 3, z: d.z * 3 };
    if (d.x || d.z) k.yaw = Math.atan2(d.x, d.z); // (facing his way: he does not creep round a pivot first)
    his.integrate(w.ctx(), false);
    w.sim.time += FIXED_DT;
  };
  return { w, k, his, hold, put, push };
}
/** How often he was pushed, and how often that really moved him (more than 0.3 m): a sweep in which he never moves proves nothing. */
const pushes = { all: 0, moved: 0 };
/** Pushed from `place` toward `d` until he no longer hangs by an edge (3 s at most): his deepest single fall, from the last floor he stood on to the next. A fall is
 *  followed to its end, or until it is too deep: cut off after 0.8 s this was green even with no limit at all, he had not fallen far enough yet. */
function deepestFall(q: ReturnType<typeof king>, place: Vec3, d: Vec3): number {
  expect([q.k.currentState(), q.his.aimPivotYaw], 'on foot, not rooted by an attack').toEqual(['approach', null]);
  q.put(place);
  let floor = place.y, deepest = 0, moved = false;
  pushes.all++;
  for (let i = 0; i < 180; i++) {
    q.push(d);
    if (!moved && distXZ(q.k.pos, place) > 0.3) {
      moved = true;
      pushes.moved++;
    }
    deepest = Math.max(deepest, floor - q.k.pos.y);
    if (deepest > LIMIT + 0.05) return deepest;
    if (!q.his.grounded) continue;
    floor = q.k.pos.y;
    if (!q.his.hangs(q.w.ctx())) break;
  }
  return deepest;
}

describe('the Bandit King hanging by an edge', () => {
  /** The journey with his moat or without it, whichever main has. */
  const fort = (moat: boolean) => {
    const was = BANDIT_MOAT_ON.on;
    BANDIT_MOAT_ON.on = moat;
    const lv = buildJourney(1);
    BANDIT_MOAT_ON.on = was;
    const spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing')!;
    return { lv, spawn, start: { ...spawn.pos, x: spawn.pos.x + 3 } };
  };

  // RED without `treads`: he stands there for as long as the player stays.
  // (on the ground without the moat: with it these places lie otherwise, and he does not hang there)
  it('on the rubble steps north of his fort, the player south of it: off the step within 4 s, and on his way', () => {
    const { lv, spawn, start } = fort(false);
    for (const [x, z] of [[-6.75, -116.4], [-6.18, -116.4], [-6.78, -116.43]]) for (const pz of [-163, -164]) {
      const q = king(lv, spawn, start), ph = q.w.sim.physics;
      q.hold(start, 4);
      const place = at(x, 7.61, z);
      q.put(place);
      expect(q.his.hangs(q.w.ctx()), `he hangs at ${x}, ${z}`).toBe(true);
      let off = Infinity;
      q.hold({ x: -8, y: ph.groundHeight(-8, pz, 9).y + 0.01, z: pz }, 8, (t) => { if (off === Infinity && q.his.grounded && !q.his.hangs(q.w.ctx())) off = t; });
      expect(off, `off the step at ${x}, ${z}, the player at z ${pz}`).toBeLessThanOrEqual(4);
      expect(distXZ(q.k.pos, place), `on his way from ${x}, ${z}, the player at z ${pz}`).toBeGreaterThan(3);
    }
  }, 120_000);

  it('from a ledge 6 m up, a corner of him on it and the rest over the drop: back onto it, never off it', () => {
    const q = king(flatLevel([solid(box3(-12, -1, -12, 0, 6, 12), 'stone')]), { id: 900, kind: 'shogun', boss: 'banditKing', pos: at(30, 0, 0), yaw: 0, groupId: 9 }, at(34, 0, 0));
    q.hold(at(34, 0, 0), 1, undefined, true);
    pushes.all = pushes.moved = 0;
    for (const x of [0.2, 0.5, 0.7]) {
      const place = at(x, 6.01, 0);
      q.put(place);
      expect(q.his.hangs(q.w.ctx()), `he hangs ${x} m out`).toBe(true);
      for (const d of DIRS) {
        expect(deepestFall(q, place, d), `${x} m out, pushed toward ${d.x.toFixed(2)}, ${d.z.toFixed(2)}`).toBeLessThanOrEqual(LIMIT + 0.05);
        q.put(place);
        // (openPathOk looks 1.2 m ahead: along the edge his footprint, 0.98 of KING_R to each side, may still rest on the ledge there)
        if (x + 1.2 * d.x > KING_R * 0.98) expect(q.his.openPathOk(q.w.ctx(), d), `${x} m out, his way off it, toward ${d.x.toFixed(2)}, ${d.z.toFixed(2)}`).toBe(false);
      }
      expect(q.his.openPathOk(q.w.ctx(), at(-1, 0, 0)), `his way back onto it from ${x} m out`).toBe(true);
    }
    expect(pushes.moved, `of ${pushes.all} pushes, back onto the ledge or along it, moved him`).toBeGreaterThan(pushes.all / 4);
  }, 60_000);

  it.each([['as the ground was', false], ['with the moat', true]] as const)('%s, everywhere at his fort where he can hang by an edge (its walls, the causeway, the rubble): never a fall deeper than he walks down', (name, moat) => {
    const { lv, spawn, start } = fort(moat);
    const q = king(lv, spawn, start), ph = q.w.sim.physics, wrong: string[] = [];
    q.hold(start, 4, undefined, true);
    pushes.all = pushes.moved = 0;
    let places = 0, high = 0;
    for (let x = -30; x <= 30; x += 0.9) for (let z = -166; z <= -110; z += 0.9) for (const top of [30, 9]) {
      const floor = (i: number, j: number, from: number): number => ph.groundHeight(x + i * KING_R * 0.98, z + j * KING_R * 0.98, from).y;
      const y = Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => floor(i, j, top)));
      if (!Number.isFinite(y) || y - floor(0, 0, y + 0.4) <= LIMIT + 0.1 || !ph.isFree(bodyBox({ pos: { x, y: y + 0.45, z }, radius: KING_R, height: KING_H - 0.5 }))) continue;
      const place = at(x, y + 0.01, z);
      q.put(place);
      for (let i = 0; i < 6; i++) q.push(at(0, 0, 0));
      if (distXZ(q.k.pos, place) > 0.05 || Math.abs(q.k.pos.y - y) > 0.05 || !q.his.hangs(q.w.ctx())) continue; // (a top he slides off, or no hold)
      places++;
      if (y - floor(0, 0, y + 0.4) > 3) high++;
      for (const d of DIRS) {
        const fall = deepestFall(q, place, d);
        if (fall > LIMIT + 0.05) wrong.push(`(${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}) toward ${d.x.toFixed(1)}, ${d.z.toFixed(1)}: ${fall.toFixed(2)} m`);
      }
    }
    console.log(`king hang, ${name}: ${places} places at his fort where he hangs by an edge, ${high} of them over 3 m up; falls too deep: ${wrong.length}; ${pushes.moved} of ${pushes.all} pushes moved him`);
    expect(wrong.slice(0, 12)).toEqual([]);
    expect(high, 'real cliffs among them').toBeGreaterThan(10);
    expect(pushes.moved, `of ${pushes.all} pushes moved him`).toBeGreaterThan(pushes.all / 4);
  }, 240_000);
});
