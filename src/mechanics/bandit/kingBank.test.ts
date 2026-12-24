// The Bandit King's STEP ASIDE from a bank (king.ts `wayAside`, `integrate`): a bank too steep to walk is a wall to one EDGE of his body, while his planner and his footing go by
// the ground under his MIDDLE. Pushing for KING_AI.heldAfter s with only the ground holding him, he steps aside for KING_AI.asideFor s. kingWade.test.ts has the case that found it.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level, type SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_MOAT_ON } from '../../world/banditMoat';
import { BANDIT_KING } from '../shared/tuning';
import { KING_AI, KING_R, type BanditKing } from './king';
import { at, flatLevel, setup, setupReal, solid, zone, type World } from './kingkit';

/** What these rows read and set of him. */
interface Inside {
  wish: { x: number; z: number };
  aside: { x: number; z: number; until: number } | null;
  campTarget: boolean;
  decideIn: number;
  state: string;
  aimPivotYaw: number | null;
  integrate(ctx: SimContext, kinematic: boolean): void;
  excludeStalledLeg(ctx: SimContext): void;
}
const inside = (king: BanditKing): Inside => king as unknown as Inside;
const RUN = BANDIT_KING.pursuit.runSpeed;
const f2 = (n: number) => n.toFixed(2);

// ------------------------------------------------------------------ the ground
type Side = 1 | -1;
/** 1.7 m up per metre from x = -1 on, and only from x = 0 on where z < 0: walking along it he meets its beginning (z -1 to 0) with one edge of his body. */
const bank = (x: number, z: number) => Math.min(5, 1.7 * Math.max(0, x + (z >= 0 ? 1 : 0)));
/** His lane along it: his middle on flat ground, the corner of his footprint 0.22 m over the bank's foot. */
const LANE = -1.5;
/** The hazards of row 2 begin here, 0.5 m beside his middle on the side away from the bank. */
const EDGE = -2;
type Beside = 'free ground' | 'a drop of 3 m' | 'deep water' | 'a hazard zone';

/** The bank on his +x side (side 1) or, mirrored, on his -x side (side -1); beside the lane, from z -12 to 30, what `beside` says. */
function bankLevel(side: Side, beside: Beside = 'free ground'): Level {
  const drop = beside === 'a drop of 3 m';
  // (his whole body keeps out of a zone, so it begins his radius farther out: the limit for his middle is EDGE here too)
  const [a, b] = [side * -12, side * (EDGE - KING_R)];
  const zones = beside === 'a hazard zone' ? [zone('killVolume', box3(Math.min(a, b), -1, -12, Math.max(a, b), 3, 30))] : [];
  const level = flatLevel([], zones, (x, z) => (drop && side * x <= EDGE - 1 && z >= -12 ? -3 : bank(side * x, z)));
  // (1.5 m of water over the flat bed, so that nothing but its depth stops him)
  if (beside === 'deep water') level.rivers = [{ points: [{ x: side * (EDGE - 3), y: -12 }, { x: side * (EDGE - 3), y: 30 }], widths: [6, 6], surfaceY: [1.5, 1.5], flow: 0 }];
  return level;
}

// ------------------------------------------------------------------ driving him
const kingAt = (pos: Vec3): EnemySpawn => ({ id: 900, kind: 'shogun', boss: 'banditKing', pos, yaw: 0, groupId: 9 });

/** One step of the whole simulation with the player held where he is put, unhurt. */
function stepHeld(w: World, player: Vec3): void {
  Object.assign(w.player.pos, player);
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  w.player.health.hp = w.player.health.max;
  w.step(scriptedInput([], [], [], 0));
}
function put(king: BanditKing, pos: Vec3): void {
  Object.assign(king.pos, pos);
  Object.assign(king.vel, { x: 0, y: 0, z: 0 });
  king.yaw = 0;
}
/** The King engaged at x, z -25, away from everything these rows look at, and then put on his place, facing +z. */
function engaged(level: Level, x: number, place: Vec3) {
  const w = setup([kingAt(at(x, 0, -25))], at(x, 0, -20), level, 0, { henchmen: false, check: false });
  const king = w.king();
  const his = inside(king);
  for (let i = 0; i < 60; i++) {
    his.decideIn = 1; // (no attack: he is on foot when he is put on his place)
    stepHeld(w, at(x, 0, -20));
  }
  expect(king.bossInfo().engaged).toBe(true);
  expect(king.currentState()).toBe('approach');
  put(king, place);
  return { w, king, his };
}

/** His body alone, no planner and no attack: `push` is one step of `integrate` with a wish. `begun`: where each step aside began. */
function bodyOnly(level: Level, x: number, place: Vec3) {
  const { w, king, his } = engaged(level, x, place);
  his.campTarget = false; // (as in every pursuit out of his camp)
  const begun: Vec3[] = [];
  const push = (wx: number, wz: number): void => {
    const before = his.aside;
    his.wish = { x: wx, z: wz };
    his.integrate(w.ctx(), false);
    w.sim.time += FIXED_DT;
    if (his.aside && his.aside !== before) begun.push({ ...king.pos });
  };
  return { king, his, begun, push };
}
const steps = (s: number) => Math.round(s / FIXED_DT);

describe('the Bandit King steps aside from a bank that holds one edge of his body', () => {
  // RED without `rooted` and `aimPivotYaw` where integrate ends a step aside: it would go on in the attack that has begun.
  it.each([
    ['a warning', (his: Inside): void => { his.state = 'tell'; }],
    ['the turn onto an attack\'s target', (his: Inside): void => { his.aimPivotYaw = 1; }],
  ] as const)('%s that begins in the middle of a step aside ends it at once, and none begins while it lasts', (_name, begin) => {
    const { his, begun, push } = bodyOnly(bankLevel(1), LANE, at(LANE, 0.01, -2.5));
    for (let i = 0; i < steps(3) && !his.aside; i++) push(0, RUN);
    expect(his.aside, 'he steps aside').not.toBeNull();
    push(0, RUN);
    expect(his.aside, 'and goes on with it').not.toBeNull();
    begin(his);
    push(0, RUN);
    expect(his.aside, 'over in that very step').toBeNull();
    for (let i = 0; i < steps(1); i++) push(0, RUN);
    expect(begun).toHaveLength(1);
  }, 30_000);

  // (the whole run: whatever he does there, no step aside is ever open in an attack, and his body stands in his warnings)
  it('on his way to a player beside the causeway, the moat on: never a step aside in an attack, and his body stands in a warning', () => {
    const was = BANDIT_MOAT_ON.on;
    let level: Level;
    try {
      BANDIT_MOAT_ON.on = true;
      level = buildJourney(1);
    } finally {
      BANDIT_MOAT_ON.on = was;
    }
    const spawn = level.spawns.enemies.find((e) => e.boss === 'banditKing')!;
    const camp = { ...spawn.pos, x: spawn.pos.x + 3 };
    const w = setupReal([{ ...spawn }], camp, level, 0, { henchmen: false, check: false });
    const king = w.king();
    const his = inside(king);
    const ground = (x: number, z: number): Vec3 => ({ x, y: w.sim.physics.groundHeight(x, z, 40).y + 0.01, z });
    for (let i = 0; i < 4 * 60; i++) stepHeld(w, camp);
    expect(king.bossInfo().engaged).toBe(true);
    Object.assign(king.pos, ground(18, -116.3));
    Object.assign(king.vel, { x: 0, y: 0, z: 0 });
    const warning = () => ['tell', 'retell'].includes(king.currentState());
    // how far his body's own step carries him in a warning (the flurry's step-in is another thing: runTell and runRetell place him, before integrate)
    const own = his.integrate.bind(king);
    let moved = 0;
    his.integrate = (ctx, kinematic) => {
      const from = { ...king.pos };
      own(ctx, kinematic);
      if (warning()) moved += distXZ(from, king.pos);
    };
    const player = ground(-10, -115.7);
    const wrong: string[] = [];
    let asides = 0, warned = 0, last = his.aside;
    for (let i = 1; i <= 30 * 60; i++) {
      stepHeld(w, player);
      const state = king.currentState();
      if (his.aside && !['approach', 'hold', 'return'].includes(state)) wrong.push(`${f2(i / 60)} s: aside in '${state}'`);
      if (his.aside && his.aside !== last) asides++;
      last = his.aside;
      if (warning()) warned++;
    }
    console.log(`king bank 1: ${asides} steps aside, ${f2(warned / 60)} s of warnings, his body moved ${moved.toFixed(4)} m in them`);
    expect(asides, 'he steps aside at least once').toBeGreaterThan(0);
    expect(warned, 'he warns at least once').toBeGreaterThan(0);
    expect(wrong).toEqual([]);
    expect(moved, 'm his body moved in warnings').toBeLessThan(1e-3);
  }, 120_000);

  // RED without the footing guard of integrate (supportedAt, stepTooDeep) on the way he really goes: 0.4 s aside at his run is 1 m, and the edge is 0.5 m off.
  describe.each([1, -1] as const)('the bank on his side %i', (side) => {
    it.each(['a drop of 3 m', 'deep water', 'a hazard zone'] as const)('%s on the other: he steps toward it and never over its edge', (beside) => {
      const { king, begun, push } = bodyOnly(bankLevel(side, beside), side * LANE, at(side * LANE, 0.01, -2.5));
      let least = Infinity;
      for (let i = 0; i < steps(3); i++) {
        push(0, RUN);
        least = Math.min(least, side * king.pos.x - EDGE);
      }
      console.log(`king bank 2, side ${side}, ${beside}: ${begun.length} steps aside, nearest ${f2(least)} m from the edge, z ${f2(king.pos.z)}`);
      expect(begun.length, 'steps aside').toBeGreaterThan(0);
      expect(least, 'he did go toward it (from 0.5 m)').toBeLessThan(0.3);
      // (5 cm: the drop is a slope of 3 m in one metre, and its first centimetres are no drop yet)
      expect(least, 'm his middle keeps from the edge').toBeGreaterThan(-0.05);
    }, 30_000);

    // RED without the step aside: he stands at the bank's beginning for good.
    it('free ground on the other: he comes away and gets on', () => {
      const { king, begun, push } = bodyOnly(bankLevel(side), side * LANE, at(side * LANE, 0.01, -2.5));
      for (let i = 0; i < steps(3); i++) push(0, RUN);
      const on = begun.length ? king.pos.z - begun[0].z : 0;
      console.log(`king bank 2, side ${side}, free ground: ${begun.length} steps aside, the first at z ${begun.length ? f2(begun[0].z) : '-'}, then ${f2(on)} m on`);
      expect(begun.length, 'steps aside').toBeGreaterThan(0);
      expect(on, 'm he gets on after it').toBeGreaterThan(2);
    }, 30_000);
  });

  // RED without `!c.walls.some((q) => q.solid)` in integrate: along the wall, or back from the bank, there is a free way at 90 degrees.
  it('not against anything solid: a wall across his way, alone and together with the bank', () => {
    const flat = bodyOnly(flatLevel([solid(box3(-12, -1, -0.5, 12, 5, 0.5))]), 0, at(0, 0.01, -2.5));
    let asides = 0;
    for (let i = 0; i < steps(3); i++) {
      flat.push(0, RUN);
      if (flat.his.aside) asides++;
    }
    // the wall before him and the bank beside him, he pushes into the corner between them
    const level = bankLevel(1);
    level.solids = [solid(box3(-12, -1, 0.5, 12, 7, 1.5))];
    const both = bodyOnly(level, LANE, at(-1.9, 0.01, -0.35));
    let asidesBoth = 0;
    for (let i = 0; i < steps(3); i++) {
      both.push(RUN * Math.sin(Math.PI / 6), RUN * Math.cos(Math.PI / 6));
      if (both.his.aside) asidesBoth++;
    }
    console.log(`king bank 3: the wall alone, z ${f2(flat.king.pos.z)}; with the bank, x ${f2(both.king.pos.x)}, z ${f2(both.king.pos.z)}; steps with an aside ${asides} and ${asidesBoth}`);
    expect(flat.king.pos.z, 'he stands against the wall').toBeCloseTo(-0.5 - KING_R, 1);
    expect(both.king.pos.z, 'he stands against the wall').toBeCloseTo(0.5 - KING_R, 1);
    // (without the bank he would have slid some 13 m along the wall)
    expect(both.king.pos.x, 'and against the bank').toBeLessThan(-1.3);
    expect(asides).toBe(0);
    expect(asidesBoth).toBe(0);
  }, 30_000);

  describe('no to and fro in a pocket', () => {
    /** The bank before him (z 2) and on both sides (x -1 and 1): some 0.3 m of play either way, and no way on. */
    function pocket() {
      const level = flatLevel([], [], (x, z) => (z < -5 ? 0 : Math.min(5, 1.7 * Math.max(0, Math.abs(x) - 1, z - 2))));
      const b = bodyOnly(level, 0, at(0, 0.01, 0));
      const excluded = vi.spyOn(b.his, 'excludeStalledLeg').mockImplementation(() => undefined);
      const forward = () => b.push(0, BANDIT_KING.walkSpeed);
      /** He pushes until `done`, 8 s at most. */
      const until = (done: () => boolean) => {
        for (let i = 0; i < steps(8) && !done(); i++) forward();
      };
      /** …until his last allowed step aside there is over. */
      const tried = () => until(() => b.begun.length >= KING_AI.asideTries && !b.his.aside);
      const rest = (s: number) => {
        for (let i = 0; i < steps(s); i++) b.push(0, 0);
      };
      return { ...b, excluded, until, tried, rest };
    }

    // RED without KING_AI.asideTries: he would step from side to side for as long as he pushes.
    it('after his tries at one place the next time asks for another way, and no step aside begins', () => {
      const p = pocket();
      p.until(() => p.excluded.mock.calls.length > 0);
      const spread = Math.max(...p.begun.map((q) => distXZ(q, p.begun[0])));
      console.log(`king bank 4: ${p.begun.length} steps aside within ${f2(spread)} m, then ${p.excluded.mock.calls.length} leg closed`);
      expect(p.excluded).toHaveBeenCalledTimes(1);
      expect(p.begun.length).toBe(KING_AI.asideTries);
      expect(spread, 'm between them').toBeLessThan(KING_AI.asideNear);
      expect(p.his.aside).toBeNull();
      // (no other way there: he goes on pushing. RED if the count begins again once the leg is closed: he would step from side to side after all)
      for (let i = 0; i < steps(KING_AI.stallTime - 0.5); i++) p.push(0, BANDIT_KING.walkSpeed);
      expect(p.begun.length, 'steps aside while he goes on pushing').toBe(KING_AI.asideTries);
      expect(p.excluded, 'the leg is closed once').toHaveBeenCalledTimes(1);
    }, 30_000);

    // RED without the time in `asideAt` (KING_AI.stallTime): the first push after the long rest would close the leg as well.
    it('a short rest goes on counting, one longer than stallTime begins again', () => {
      const short = pocket();
      short.tried();
      short.rest(1);
      short.until(() => short.excluded.mock.calls.length > 0);
      const long = pocket();
      long.tried();
      expect(long.excluded).not.toHaveBeenCalled();
      long.rest(KING_AI.stallTime + 0.5);
      long.until(() => long.excluded.mock.calls.length > 0);
      console.log(`king bank 4: steps aside before the leg is closed: ${short.begun.length} with a short rest, ${long.begun.length} with a long one`);
      expect(short.excluded).toHaveBeenCalledTimes(1);
      expect(short.begun.length).toBe(KING_AI.asideTries);
      expect(long.excluded).toHaveBeenCalledTimes(1);
      expect(long.begun.length).toBe(2 * KING_AI.asideTries);
    }, 30_000);
  });

  // RED without the step aside: his planner's way runs straight up the lane, and he stands at the bank's beginning until his pursuit counts as stalled (KING_AI.stallTime).
  it('he gets on: a player 15 m along the bank is reached, and he never stands for long', () => {
    const { w, king, his } = engaged(bankLevel(1), LANE, at(LANE, 0.01, -2));
    const player = at(LANE, 0, 13);
    let there = Infinity, stood = { ...king.pos }, since = 0, longest = 0, asides = 0, last = his.aside;
    for (let i = 1; i <= 15 * 60 && there === Infinity; i++) {
      his.decideIn = 1; // (no attack on the way: a charge would carry him past the bank, and this row is about his walking)
      stepHeld(w, player);
      const t = i / 60;
      if (his.aside && his.aside !== last) asides++;
      last = his.aside;
      if (distXZ(king.pos, stood) >= 0.5) [stood, since] = [{ ...king.pos }, t];
      longest = Math.max(longest, t - since);
      if (distXZ(king.pos, player) < 3.5) there = t;
    }
    console.log(`king bank 5: there after ${f2(there)} s, stood ${f2(longest)} s at most, ${asides} steps aside`);
    expect(asides, 'the bank does hold him').toBeGreaterThan(0);
    expect(there, 's until he is at the player').toBeLessThan(15);
    expect(longest, 's he stood').toBeLessThanOrEqual(1.5);
  }, 60_000);
});
