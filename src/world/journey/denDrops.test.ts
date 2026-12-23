// FALLING FROM THE CLIFF INTO THE DEN (den.ts). The cliff beside the clearing belongs to another area, and the player may drop in from it
// (the lead's ruling). den.test.ts proves the great trunk, the well's roof and the gap between them; here is the rest of that rule: the two
// small trunks at the clearing's edge shed him, and the ground between the cliff's foot and the ring holds him nowhere.
// The real player, on the finished level, with no fighters. Seeds 1–3; 1–12 in the long form (`JOURNEY_LONG=1`).
// AT THE CLIFF'S TOP EDGE he stands still at a few places when he pushes straight at the drop, at (69.6, 265.0) and (74.0, 267.3) on seed 3 even at full
// stick: the player's motor, the same without the den and without the growth (traced 2026-12-23; Movement has the case). It is no trap: he walks away
// from there. So such a try counts as `stayed`, not as over; from every one he must get 3 m away on foot, and they stay few.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type InputState, type Level, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { inp } from '../../mechanics/player/testkit';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { EMPRESS_DEN, EMPRESS_DEN_ON } from '../empressDen';
import { capStops, DROP_FROM, realPlayer } from '../realTries.testkit';
import { DEN, DEN_ON } from './den';
import { DEN_FIGHT_ON } from './denFight';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
type Solid = Level['solids'][number];
type P2 = readonly [number, number];
type P3 = { x: number; y: number; z: number };

const TREE = DEN.tree.at;
/** m from the great tree's middle: up to here the ring is kept free (den.ts), and the strip begins */
const RING: number = DEN.rim.keep;
/** m: the longest straight line from the high ground to the ring that still counts as facing the den */
const REACH = 14;
/** m: a rise of less than this is a hill's foot and no cliff (the clearing's own rule) */
const HIGH: number = EMPRESS_DEN.low;
/** m over the ground: higher than this he may neither stand nor hang */
const HELD = 0.6;
const { radius: R, height: TALL } = BODY_SIZE.player;
const FOUR_S = Math.round(4 / FIXED_DT);
/** ticks at rest on the ground after which nothing more can happen to him: he has let go of everything */
const STILL = 20;
/** bearings round the tree: four to a degree, 12 cm apart at the furthest edge */
const TURN = 1440;

const apart = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (s: Solid): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const rad = (s: Solid) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
const at = (p: P2) => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`;
const from = (p: P2, yaw: number, d: number): P2 => [p[0] + d * Math.sin(yaw), p[1] + d * Math.cos(yaw)];
const toTree = (p: P2) => Math.atan2(TREE[0] - p[0], TREE[1] - p[1]);
const bearing = (i: number) => (i * 2 * Math.PI) / TURN;
/** of a list, those at least `step` m from every one already chosen */
const spread = (list: readonly P2[], step: number): P2[] => list.reduce<P2[]>((out, p) => (out.every((q) => apart(p, q) >= step) ? [...out, p] : out), []);
/** the first few only: one bad place gives the same line from every side */
const none = (bad: string[]) => expect(bad.slice(0, 12), `${bad.length} faults, the first of them`).toEqual([]);

function build(seed: number): Level {
  const was = [DEN_ON.on, EMPRESS_DEN_ON.on, DEN_FIGHT_ON.on];
  DEN_ON.on = EMPRESS_DEN_ON.on = true;
  DEN_FIGHT_ON.on = false;
  try { return buildJourney(seed); } finally { [DEN_ON.on, EMPRESS_DEN_ON.on, DEN_FIGHT_ON.on] = was; }
}

/** What a body needs to know about the ground */
function survey(level: Level) {
  const ph = new PhysicsWorld(level);
  const h = (p: P2) => ph.terrainHeight(p[0], p[1]);
  /** the height his feet get there: the highest ground under his whole footprint */
  const feet = ([x, z]: P2) => Math.max(h([x, z]), h([x - R, z - R]), h([x + R, z - R]), h([x - R, z + R]), h([x + R, z + R]));
  /** his body has room there, on that ground and not half up a face */
  const fits = (p: P2) => {
    const y = feet(p) + 0.02;
    return y - h(p) <= HELD && ph.isFree(box3(p[0] - R, y, p[1] - R, p[0] + R, y + TALL, p[1] + R));
  };

  // THE CLIFF, found by walking out from the ring along every bearing: a face is ground steeper than 45° that rises by `HIGH` or more; less
  // than a metre of flatter ground does not part it. `edges`: the first place behind its top where he can stand, REACH m from the ring at most
  const STEP = 0.1;
  const feetOf: number[] = new Array<number>(TURN).fill(0);
  const edges: P2[] = [];
  const foot: P2[] = [];
  let [wet, blocked] = [0, 0];
  for (let i = 0; i < TURN; i++) {
    const a = bearing(i), g = (r: number) => h(from(TREE, a, r));
    let [low, base, top] = [0, 0, 0];
    for (let r = RING; r <= RING + REACH + 1; r += STEP) {
      if (g(r + STEP) - g(r) > STEP) {
        if (!low) [low, base] = [r, g(r)];
        top = r + STEP;
      } else if (low && r - top >= 1) {
        if (g(top) - base >= HIGH) break;
        low = 0;
      }
      // (a kerb before the face is still the ground at its foot)
      if (low && g(r) <= base + 0.3) low = r;
    }
    if (!low || g(top) - base < HIGH || top > RING + REACH) continue;
    // (across the river he falls into the water and swims: that is not the den's side)
    let river = false;
    for (let r = RING; r <= top && !river; r += 0.5) river = ph.waterAt(...from(TREE, a, r)) !== null;
    if (river) { wet++; continue; }
    feetOf[i] = low;
    foot.push(from(TREE, a, low));
    let edge: P2 | null = null;
    for (let r = top; r <= Math.min(top + 1.5, RING + REACH) && !edge; r += STEP) {
      const p = from(TREE, a, r);
      if (ph.terrain.slopeDeg(...p) <= MAX_WALK_SLOPE_DEG && fits(p)) edge = p;
    }
    if (edge) edges.push(edge); else blocked++;
  }

  /** the ground between the ring and the cliff's foot */
  const inStrip = (p: P2) => {
    const r = apart(p, TREE), i = Math.round((Math.atan2(p[0] - TREE[0], p[1] - TREE[1]) / (2 * Math.PI)) * TURN);
    return r >= RING && r <= feetOf[(i + TURN) % TURN];
  };
  return { ph, h, feet, fits, edges, foot, wet, blocked, inStrip };
}

/** the most tries that may end with him still at the cliff's edge, or safely down on another side of the rock (see above; seeds 1–3 on 49534e64: 2 of 19 at worst) */
const STAY = 0.2;

for (const seed of SEEDS)
  describe(`falling into the den, seed ${seed}`, () => {
    let level: Level, S: ReturnType<typeof survey>, rim: { x: number; z: number }[];
    let ticks = 0;
    beforeAll(() => {
      const built = build(seed);
      rim = JOURNEY_PARTS.get(built)!.legs.flatMap((l) => l.late ?? []).flatMap((q) => q.structures.checks.den?.rim ?? []);
      // (a Sim brings nobody to life from the spawns by itself; without them there is nothing to doubt)
      level = { ...built, spawns: { ...built.spawns, enemies: [] } };
      S = survey(level);
      console.log(`DEN DROPS seed ${seed}, the cliff: ${S.foot.length} of ${TURN} bearings meet it, ${S.blocked} without a place to stand at its edge; ${S.wet} more lie across water`);
    }, T);
    afterAll(() => console.log(`DEN DROPS seed ${seed}: ${ticks} ticks in all`));

    /** a level with the real player on it */
    function start(on: Level = level) {
      const sim = new Sim(on);
      const home: P2 = [TREE[0] - 6, TREE[1]];
      const { p } = realPlayer(sim, { x: home[0], y: S.feet(home) + 0.03, z: home[1] });
      const step = (i: InputState) => { sim.step(i, FIXED_DT); ticks++; };
      // (over the highest ground under his whole footprint, as the motor stands him: on a slope his middle is up to 0.9 m above its own ground)
      const up = () => p.pos.y - S.feet([p.pos.x, p.pos.z]);
      const here = (): P2 => [p.pos.x, p.pos.z];
      /** how often the game has put him back, for whatever reason */
      const returns = () => p.unstuckReturns + p.hazardReturns;
      const hanging = () => p.body.mode === 'ledgeHang';
      /** he is put there, still; false: the game moved him to another place (up or down by 0.3 m he only settles onto sloping ground) */
      const put = (q: P3) => {
        p.respawn(q, sim.context(inp(), FIXED_DT));
        return Math.hypot(p.pos.x - q.x, p.pos.z - q.z) <= 0.02 && Math.abs(p.pos.y - q.y) <= 0.3;
      };
      const putOn = (q: P2) => put({ x: q[0], y: S.feet(q) + 0.02, z: q[1] });

      /** is he in the thick growth that slows him? (it stands on most of the cliff's top: no sprint begins in it) */
      const inGrowth = () => denseDepth({ level: on, physics: sim.physics }, p.pos) > 0;
      /** what is wrong with where he is now: he must stand on the ground and get 3 m away on one of eight bearings, within `most` ticks each; from
       *  the river beside the clearing he must get out of the water */
      const stranded = (most = 90): string | null => {
        const end = { ...p.pos }, spot = here();
        if (p.body.mode === 'swim') {
          for (let k = 0; k < 16; k++) {
            p.body.reset(end, sim.physics, 0, true);
            const go = inp({ yaw: (k * Math.PI) / 8, down: ['forward'] }), before = returns();
            for (let i = 0; i < FOUR_S && returns() === before; i++) {
              step(go);
              if (p.body.grounded && !p.body.groundSolid && sim.physics.waterAt(...here()) === null) return null;
            }
          }
          return `in the water at ${at(spot)}, and no way out of it in 4 s`;
        }
        if (!p.body.grounded || p.body.groundSolid) return `${p.body.grounded ? `on ${p.body.groundSolid?.tag ?? 'a solid'}` : `not on his feet (${p.body.mode})`} at ${at(spot)}, ${up().toFixed(2)} m up`;
        let best = 0;
        for (let k = 0; k < 8 && best < 3; k++) {
          p.body.reset(end, sim.physics, 0, true);
          const go = inp({ yaw: (k * Math.PI) / 4, down: ['forward'] }), before = returns();
          for (let i = 0; i < most && best < 3; i++) {
            step(go);
            // (pushing at walls all round, he is rescued by the game in the end: that takes him away, but he did not walk)
            if (returns() !== before) break;
            best = Math.max(best, apart(here(), spot));
          }
        }
        return best < 3 ? `held at ${at(spot)}, ${best.toFixed(1)} m at most` : null;
      };

      /** One body from where he now stands until he lies still below, 4 s after he left the high ground at most, and what is wrong with it.
       *  `steer`: his keys, given whether he is still on his feet up there; absent: he does nothing, and is watched from the first tick.
       *  `over`: he left the high ground and came to rest low down, in the strip or nearer to the tree than he began. */
      const fall = (steer?: (onEdge: boolean, k: number) => InputState): { why: string[]; over: boolean; stayed?: boolean; elsewhere?: boolean; lay: string } => {
        const before = returns(), began = here(), ground = S.h(began), why: string[] = [];
        // (the height of the ground he comes from. At its very edge he stands with half his width over the drop: high over what is under his
        //  middle, and no fault. Once he is `HELD` below that ground he has left it, and from then on the rule holds)
        let high = p.pos.y, left = !steer;
        let since = 0, still = 0, held = 0, first = '';
        // (8 s at the edge at most; but once he is in the air he is followed until 4 s after he left it)
        for (let k = 0; (k < 2 * FOUR_S || left || !p.body.grounded) && since < FOUR_S && still < STILL && returns() === before; k++) {
          step(steer ? steer(p.body.grounded && !left, k) : inp());
          const lift = up();
          if (!left && p.body.grounded && lift <= HELD) high = p.pos.y;
          if (p.pos.y < high - HELD) left = true;
          if (!left) continue;
          since++;
          if ((p.body.grounded || hanging()) && lift > HELD) {
            held++;
            first ||= `${hanging() ? 'hanging' : 'on his feet'} ${lift.toFixed(2)} m up at ${at(here())}`;
          }
          still = p.body.grounded && !p.body.groundSolid && lift <= HELD && Math.hypot(p.vel.x, p.vel.z) < 0.1 ? still + 1 : 0;
        }
        if (held) why.push(`${held} ticks held, the first ${first}`);
        if (returns() !== before) return { why: [...why, 'the game had to put him back'], over: false, lay: 'put back' };
        const low = S.h(here()) <= ground - HIGH, nearer = apart(here(), TREE) < apart(began, TREE) || S.inStrip(here());
        const over = left && p.body.grounded && low && nearer;
        const lay = over ? 'below' : `${!left ? 'never left the edge' : !p.body.grounded ? 'not on his feet' : !low ? 'on high ground' : 'low, but no nearer to the tree'}, at ${at(here())} ${(S.h(here()) - ground).toFixed(1)} m`;
        // (still on the high ground: no fault, but no fall either, and the row counts him so. On a solid at that height he is judged as anywhere)
        if (!left && p.body.grounded && !p.body.groundSolid) {
          // (but nobody may be held up there either; the growth lets him walk slowly)
          const up0 = stranded(FOUR_S);
          if (up0) why.push(`still at the edge, ${up0}`);
          return { why, over: false, stayed: !up0, lay };
        }
        const bad = stranded();
        if (bad) why.push(bad);
        // (`elsewhere`: safely down on another side of the rock: from some places the run-up itself lies over one)
        return { why, over, elsewhere: !over && !bad && !held && left && p.body.grounded && low, lay };
      };
      return { sim, p, step, put, putOn, up, here, returns, hanging, inGrowth, fall };
    }

    it('THE RIM TRUNKS: let go 1.2 m over the top edge of each and beside it, he never stands or hangs up there and ends on the ground', () => {
      expect(rim.length, 'the trees at the edge, by the record').toBe(2);
      const { sim, p, step, put, up, here, returns, hanging } = start();
      const stops = capStops(sim, p);
      const bad: string[] = [];
      let [tried, touched] = [0, 0];
      for (const q of rim) {
        const trunk = level.solids.filter((s) => s.tag === 'trunk' && apart(mid(s), [q.x, q.z]) < 0.01);
        expect(trunk.length, `the trunk at ${at([q.x, q.z])}`).toBe(1);
        const top = trunk[0].box.max.y;
        for (let k = 0; k < 24; k++) {
          // (inside the edge, over it with his middle outside, and clear of it; these trunks are thinner than he is)
          const s = from(mid(trunk[0]), (k * Math.PI) / 12, Math.max(0.05, rad(trunk[0]) + [-0.2, 0.2, 0.6][k % 3]));
          const name = `rim trunk, from ${at(s)}`;
          if (!put({ x: s[0], y: top + DROP_FROM, z: s[1] })) { bad.push(`${name}: no clear start`); continue; }
          tried++;
          const before = returns();
          let held = 0, first = '';
          stops();
          for (let i = 0; i < FOUR_S; i++) {
            step(inp());
            if ((p.body.grounded || hanging()) && up() > HELD) { held++; first ||= `${hanging() ? 'hanging' : 'on his feet'} ${up().toFixed(2)} m up at ${at(here())}`; }
          }
          // (the physics stopped him on this very top: a real touch)
          if (stops().some((b) => b === trunk[0].box)) touched++;
          if (held) bad.push(`${name}: ${held} ticks, the first ${first}`);
          if (!p.body.grounded || p.body.groundSolid || up() > HELD) bad.push(`${name}: not on the ground after 4 s, ${up().toFixed(2)} m up`);
          // (shed by the trunk itself, not carried off by the game's rescue)
          if (returns() !== before) bad.push(`${name}: the game had to put him back`);
        }
      }
      console.log(`DEN DROPS seed ${seed}, the rim trunks: ${tried} drops on ${rim.length} trunks, ${touched} of them met the top`);
      none(bad);
      expect(tried).toBeGreaterThan(0);
      // (two in three begin with part of him over the top: if none ever met it, he was only dropped beside the trunks)
      expect(touched, 'drops that met a top').toBeGreaterThan(0);
    }, T);

    it('FROM THE CLIFF, stepping off: from every metre of the edge that faces the den he comes down to the ground and can walk away', () => {
      const { fall, putOn } = start();
      const bad: string[] = [], missed: string[] = [];
      let [tried, over, stayed, elsewhere, unplaced] = [0, 0, 0, 0, 0];
      for (const q of spread(S.edges, 1)) {
        if (!putOn(q)) { unplaced++; continue; }
        tried++;
        const yaw = toTree(q);
        // (a slow step, the stick half pushed, and let go as soon as nothing is under him: so he comes down close along the face)
        const got = fall((onEdge) => (onEdge ? inp({ yaw, move: { x: 0, y: 0.45 } }) : inp()));
        if (got.over) over++;
        else missed.push(`${at(q)}: ${got.lay}`);
        if (got.stayed) stayed++;
        if (got.elsewhere) elsewhere++;
        for (const w of got.why) bad.push(`stepping off at ${at(q)}: ${w}`);
      }
      console.log(`DEN DROPS seed ${seed}, stepping off: ${tried} starts, ${over} went over and came down on the den's side, ${stayed} stayed at the edge and could walk away, ${elsewhere} came down on another side, ${unplaced} without a clear start${missed.length ? `; not over: ${missed.join(' | ')}` : ''}`);
      none(bad);
      expect(tried).toBeGreaterThan(0);
      expect(over / (tried - stayed - elsewhere), 'the share that really went over, of those who left the edge on this side').toBeGreaterThanOrEqual(0.9);
      expect((stayed + elsewhere) / tried, 'the share that stayed at the edge or came down elsewhere').toBeLessThanOrEqual(STAY);
    }, T);

    it('FROM THE CLIFF, at a sprint, with a jump, with a jump and a dash: to the tree and 25° to each side of it, the same', () => {
      const { p, here, fall, putOn, inGrowth } = start();
      const bad: string[] = [];
      let sprints = 0;
      /** ticks from the jump to the dash, and for which the jump is held: near its highest point */
      const RISE = 20;
      const count: string[] = [];
      let missed: string[] = [];
      let [all, allOver] = [0, 0];
      for (const how of ['sprint', 'sprint and jump', 'sprint, jump and dash'] as const) {
        let [tried, over, stayed, elsewhere, unplaced, short] = [0, 0, 0, 0, 0, 0];
        for (const q of spread(S.edges, 2)) for (const side of [0, -25, 25]) {
          const yaw = toTree(q) + (side * Math.PI) / 180;
          // (a run-up of 4 m behind the edge brings him to full speed; less where a tree or a rise stands in it)
          let back = 0;
          for (let d = 0.25; d <= 4; d += 0.25) {
            const [a, b] = [from(q, yaw, -d), from(q, yaw, 0.25 - d)];
            if (!S.fits(a) || Math.abs(S.feet(a) - S.feet(b)) > 0.25) break;
            back = d;
          }
          if (!putOn(from(q, yaw, -back))) { unplaced++; continue; }
          if (back < 4) short++;
          tried++;
          let jumped = -1, sprinted = false, dashed = false, slowed = false;
          const run0 = here();
          const got = fall((onEdge, k) => {
            sprinted ||= p.body.sprinting;
            slowed ||= onEdge && inGrowth();
            dashed ||= p.body.mode === 'airDash';
            // (he jumps from the edge itself, the last place where he can stand: half a metre before it at the earliest)
            const edge = apart(here(), run0) >= back - 0.5;
            const jump = how !== 'sprint' && jumped < 0 && onEdge && edge;
            if (jump) jumped = k;
            const a = jumped < 0 ? -1 : k - jumped;
            const dash = how === 'sprint, jump and dash' && a === RISE;
            const run = onEdge || dash, hold = a >= 0 && a < RISE;
            return inp({
              yaw,
              down: [...(run ? (['forward', 'sprint'] as const) : []), ...(hold ? (['jump'] as const) : [])],
              pressed: [...(jump ? (['jump'] as const) : []), ...(dash ? (['dodge'] as const) : [])],
              held: { ...(run ? { sprint: (k + 1) * FIXED_DT } : {}), ...(hold ? { jump: a * FIXED_DT } : {}) },
            });
          });
          if (sprinted) sprints++;
          // (a body that never made its move is no try of it; in the growth no sprint begins, and he goes over as fast as it lets him)
          const did = (sprinted || slowed) && (how === 'sprint' || jumped >= 0) && (how !== 'sprint, jump and dash' || dashed);
          if (got.stayed) stayed++;
          if (got.elsewhere) elsewhere++;
          if (got.over && did) over++;
          else missed.push(`${at(q)} ${side}°: ${!did ? `made no ${!sprinted ? 'sprint' : jumped < 0 ? 'jump' : 'dash'}; ` : ''}${got.lay}`);
          for (const w of got.why) bad.push(`${how} over ${at(q)}, ${side}° off the tree: ${w}`);
        }
        count.push(`${how}: ${tried} starts (${short} with a run-up under 4 m, ${unplaced} more without a clear start), ${over} went over, ${stayed} stayed at the edge, ${elsewhere} came down on another side`);
        if (missed.length) console.log(`DEN DROPS seed ${seed}, ${how}, not over: ${missed.join(' | ')}`);
        missed = [];
        all += tried;
        allOver += over;
        if (!tried) bad.push(`${how}: nothing tried`);
        else if (over / (tried - stayed - elsewhere) < 0.9) bad.unshift(`${how}: only ${over} of the ${tried - stayed - elsewhere} who left the edge on this side made the move, went over and came down on the den's side`);
        if ((stayed + elsewhere) / tried > STAY) bad.unshift(`${how}: ${stayed} of ${tried} stayed at the edge, ${elsewhere} came down on another side`);
      }
      console.log(`DEN DROPS seed ${seed}, at speed: ${count.join('; ')}; together ${allOver} of ${all}`);
      none(bad);
      expect(sprints, 'tries that reached a sprint').toBeGreaterThan(0);
    }, T);

    /** the strip's places: every half metre of it, and those as near as his body goes to the cliff's foot and to each solid in it */
    function stripSpots() {
      const open: P2[] = [], tight: P2[] = [];
      let [full, noNear] = [0, 0];
      const far = RING + REACH;
      for (let i = -Math.ceil(far * 2); i <= far * 2; i++) for (let j = -Math.ceil(far * 2); j <= far * 2; j++) {
        const q: P2 = [TREE[0] + i / 2, TREE[1] + j / 2];
        if (!S.inStrip(q)) continue;
        if (S.fits(q)) open.push(q); else full++;
      }
      /** from a point on a face along `yaw`, the first place with room for him */
      const against = (p: P2, yaw: number) => {
        for (let d = 0; d <= 1; d += 0.02) {
          const q = from(p, yaw, d);
          if (S.inStrip(q) && S.fits(q)) { tight.push(q); return; }
        }
        noNear++;
      };
      const foot = spread(S.foot, 0.5);
      for (const p of foot) against(p, toTree(p));
      const footSpots = tight.length;
      let solids = 0;
      for (const s of level.solids) {
        const { min: a, max: b } = s.box, sides: [P2, number][] = [];
        if (Math.max(a.x - TREE[0], TREE[0] - b.x, a.z - TREE[1], TREE[1] - b.z) > far) continue;
        if (s.shape === 'cylinder') {
          const n = Math.max(8, Math.ceil((2 * Math.PI * rad(s)) / 0.5));
          for (let k = 0; k < n; k++) sides.push([from(mid(s), (k * 2 * Math.PI) / n, rad(s)), (k * 2 * Math.PI) / n]);
        } else {
          const line = (lo: number, hi: number) => { const n = Math.ceil((hi - lo) / 0.5); return Array.from({ length: n + 1 }, (_, k) => lo + ((hi - lo) * k) / n); };
          for (const x of line(a.x, b.x)) sides.push([[x, a.z], Math.PI], [[x, b.z], 0]);
          for (const z of line(a.z, b.z)) sides.push([[a.x, z], -Math.PI / 2], [[b.x, z], Math.PI / 2]);
        }
        // (only what stands in his way there: not what lies under the ground or over his head)
        const mine = sides.filter(([q]) => S.inStrip(q) && b.y > S.h(q) + 0.05 && a.y < S.h(q) + TALL);
        if (mine.length) solids++;
        for (const [q, yaw] of mine) against(q, yaw);
      }
      return { open, tight, full, noNear, footSpots, solids };
    }

    it('THE STRIP between the cliff’s foot and the ring: put down on every half metre, against the foot and against every solid, he is held nowhere', () => {
      const { fall, putOn } = start();
      const Q = stripSpots();
      const bad: string[] = [];
      let [tried, moved] = [0, 0];
      for (const q of [...Q.open, ...Q.tight]) {
        // (his body fits, and yet the game puts him elsewhere: then this place is not tested, and that is counted)
        if (!putOn(q)) { moved++; continue; }
        tried++;
        for (const w of fall().why) bad.push(`put down at ${at(q)}: ${w}`);
      }
      console.log(`DEN DROPS seed ${seed}, the strip: ${tried} places tried (${Q.open.length} on the grid, ${Q.footSpots} against the foot, ${Q.tight.length - Q.footSpots} against ${Q.solids} solids); no room at ${Q.full} on the grid and ${Q.noNear} against something; ${moved} where the game set him elsewhere`);
      none(bad);
      expect(tried).toBeGreaterThan(0);
      expect(Q.open.length, 'places on the grid').toBeGreaterThan(0);
      expect(Q.footSpots, "places against the cliff's foot").toBeGreaterThan(0);
    }, T);

    it('THE CONTROL: with four walls round one place of the strip, a body put into them is reported as held, and without them it is not', () => {
      // (1.2 m square inside; 12 m high, for out of one of 5 m he runs up the wall, takes hold of its top and climbs; on level ground with room
      //  for the walls, so that they alone hold him)
      const [half, thick, tall] = [0.6, 0.3, 12];
      const out = half + thick;
      const spot = stripSpots().open.find(([x, z]) => {
        const y = [-out, 0, out].flatMap((a) => [-out, 0, out].map((b) => S.h([x + a, z + b])));
        return Math.max(...y) - Math.min(...y) < 0.4 && S.ph.isFree(box3(x - out, Math.max(...y) + 0.05, z - out, x + out, Math.max(...y) + tall, z + out));
      });
      if (!spot) throw new Error('no place in the strip has room for the pit');
      const [x, z] = spot, y0 = S.h(spot) - 1, y1 = S.h(spot) + tall;
      const id = Math.max(...level.solids.map((s) => s.id)) + 1;
      const walls: Solid[] = [
        box3(x - out, y0, z - out, x - half, y1, z + out), box3(x + half, y0, z - out, x + out, y1, z + out),
        box3(x - half, y0, z - out, x + half, y1, z - half), box3(x - half, y0, z + half, x + half, y1, z + out),
      ].map((box, k) => ({ id: id + k, box, material: 'stone', tag: 'den-drops-pit', climbable: false }));
      const tryOn = (on: Level) => {
        const { fall, putOn } = start(on);
        expect(putOn(spot), 'he is put down there').toBe(true);
        return fall().why;
      };
      const [pit, plain] = [tryOn({ ...level, solids: [...level.solids, ...walls] }), tryOn(level)];
      console.log(`DEN DROPS seed ${seed}, the control at ${at(spot)}: in the pit "${pit.join('; ')}", without it "${plain.join('; ') || 'free'}"`);
      expect(pit.filter((w) => w.startsWith('held at'))).toHaveLength(1);
      expect(plain).toEqual([]);
    }, T);
  });
