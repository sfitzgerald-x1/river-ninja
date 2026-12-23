// THE GAME's FIRST BRIDGE (./firstBridge.ts): it looks nicer, and nothing about playing changes. Seeds 1-3; 1-12 in the long form.
//  a. only its four lantern posts are new; everything else is the level without it, ids, order and flags too: deck and side boards are solid as they were;
//  b. the way over it exactly as high as without it; the posts beside the boards' ends, 1.1 m further out, in nobody's way;
//  c. the real player walks, runs and sprints across, 100 each way, on his feet and at full speed; 1428 sprints onto it at every angle, none
//     slowed; and jumps, double jumps and dashes at every place of the way, straight and up to 20 degrees off, none stopped dead; nor from
//     beside the middle without steering back, where the old bridge lets him through. The control of the last
//     two: the 24 planks of an arch it once had, laid back on by `stepped`;
//  d. along the side boards he gets on as on the old bridge, try by try; nobody rests on a post or is held beside one (with a control that holds him);
//  e. dropped into the water beside it, he gets out;
//  f. the real enemies near it cross as they did; and the two hidden blades fight a man on its deck as they did: as often, with no longer a pause;
//  g. what the enemies near it see of the way: every line that opens or closes is printed, and none may on the approach;
//  h. the drawing finds every piece of it, in the built level and in the public page's, read from its file.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { parsePrebuilt, prebuiltJson } from '../../game/prebuiltLevel';
import { components } from '../../game/registry';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { isEnemyActor } from '../../mechanics/shared/enemy';
import { MOVE } from '../../mechanics/shared/tuning';
import { firstBridge } from '../../render/world/firstBridge';
import { buildJourney } from '../ascent/journey';
import { ascentWaterRunProblems, bridgeDecks, bridgeProblems, coplanarFaces } from '../ascent/validate';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { realPlayer } from '../realTries.testkit';
import { slideTopProblems } from '../slideTop';
import { STRETCH_OF } from '../stretch';
import { FIRST_BRIDGE, FIRST_BRIDGE_OF, FIRST_BRIDGE_ON, firstBridgeParts, type FirstBridge } from './firstBridge';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
const E = 1e-6;
const DEG = Math.PI / 180;
/** m: half his width */
const R = 0.35;
const GAITS = ['walk', 'run', 'sprint'] as const;
type Gait = (typeof GAITS)[number];

const make = (seed: number, on: boolean): Level => {
  const was = FIRST_BRIDGE_ON.on;
  FIRST_BRIDGE_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    FIRST_BRIDGE_ON.on = was;
  }
};
/** THE CONTROL of row c: the level with the arch of solid planks the bridge once had. 24 of them with `flat` = 1, as they were, 0.5 m long, in the
 *  middle of the deck; `flat` is how many are left out at each end, so 0 begins it one plank earlier. Their tops: a sine over those laid, 0.35 m high */
const stepped = (level: Level, flat: number): Level => {
  const { min, max } = firstBridgeParts(level).deck.box;
  const [length, crown, n] = [0.5, 0.35, 26 - 2 * flat];
  const from = (min.z + max.z - n * length) / 2;
  const planks = Array.from({ length: n }, (_, i): Solid => {
    const top = Math.round((max.y + crown * Math.sin((Math.PI * (i + 1)) / (n + 1))) * 1000) / 1000;
    return { box: box3(min.x, max.y, from + i * length, max.x, top, from + (i + 1) * length), material: 'wood', tag: 'bridge', group: FIRST_BRIDGE.group, id: -2251 - i, leg: 1 };
  });
  return { ...level, solids: [...level.solids, ...planks] };
};
/** forward with this gait's keys; `t`: for how long the sprint key has been down. (Walk: 0.45, well under the half stick at which he begins to run;
 *  at 0.5 itself the rounding of a turned stick chose his pace) */
const keys = (gait: Gait, yaw: number, t: number): InputSpec =>
  gait === 'walk' ? { yaw, down: ['forward'], move: { x: 0, y: 0.45 } } : gait === 'run' ? { yaw, down: ['forward'] } : { yaw, down: ['forward', 'sprint'], held: { sprint: t } };
/** the same with a jump at the start of every `every` ticks, held for its rise */
const hopping = (s: InputSpec, k: number, every: number): InputSpec =>
  k % every < 20 ? { ...s, down: [...(s.down ?? []), 'jump'], pressed: k % every === 0 ? ['jump'] : [] } : s;
const at = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
/** spread evenly over 0 … 1, the same on every run */
const spread = (i: number, step = 0.618034) => (i * step) % 1;
/** from `a` to `b`, both included, at most `step` apart */
const line = (a: number, b: number, step: number): number[] => {
  const n = Math.max(1, Math.ceil((b - a) / step - E));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
};

/** the real player on a level, and what the rows do with him */
function walker(level: Level, home: Vec3) {
  const sim = new Sim(level);
  const { p } = realPlayer(sim);
  const speed = (): number => Math.hypot(p.vel.x, p.vel.z);
  /** how often the game has put him back, stuck or out of a hazard */
  const returns = (): number => p.unstuckReturns + p.hazardReturns;
  const step = (s: InputSpec = {}): void => void sim.step(inp(s), FIXED_DT);
  /** a start on the ground; false: the game set him down somewhere else, so nothing may be read from what follows */
  const put = (q: Vec3, settleFor = 20): boolean => {
    p.respawn(q, sim.context(inp(), FIXED_DT));
    const ok = flat(p.pos, q) < 0.05 && Math.abs(p.pos.y - q.y) < 0.3;
    for (let k = 0; k < settleFor; k++) step();
    return ok;
  };
  /** onto a top that sheds him: `respawn` would set him down beside it, so he stands on the deck first and is then moved */
  const place = (q: Vec3): void => {
    put(home, 5);
    Object.assign(p.pos, q);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
  };
  const swims = (): boolean => p.body.mode === 'swim';
  const stands = (): boolean => p.body.grounded && p.body.mode === 'ground' && speed() < 1;
  return { sim, p, speed, returns, step, put, place, swims, stands };
}
type Walker = ReturnType<typeof walker>;

for (const seed of SEEDS)
  describe(`the game's first bridge, seed ${seed}`, () => {
    let on: Level;
    let off: Level;
    let B: FirstBridge;
    let mine: Solid[];
    /** its tops, which shed him: the posts' */
    let caps: Solid[];
    let deck: Solid;
    let boards: Solid[];
    /** the deck's middle line, its two ends, half its width, its top; the boards' outer faces' distance from the middle */
    let x0 = 0, south = 0, north = 0, hw = 0, top = 0, out = 0;
    let home: Vec3;
    /** the road's middle at `z` */
    const roadX = (z: number): number => {
      let best = x0, d = Infinity;
      for (const path of on.paths ?? [])
        for (let k = 1; k < path.points.length; k++) {
          const [a, b] = [path.points[k - 1], path.points[k]];
          if ((a.z - z) * (b.z - z) > 0 || a.z === b.z) continue;
          const x = a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z);
          if (Math.abs(x - x0) < d) (d = Math.abs(x - x0)), (best = x);
        }
      return best;
    };
    beforeAll(() => {
      on = make(seed, true);
      off = make(seed, false);
      B = FIRST_BRIDGE_OF.get(on)!;
      const ids = new Set(B.ids);
      mine = on.solids.filter((s) => ids.has(s.id));
      caps = mine.filter((s) => s.slideTop);
      ({ deck, boards } = firstBridgeParts(off));
      const b = deck.box;
      [x0, south, north, hw, top] = [(b.min.x + b.max.x) / 2, b.min.z, b.max.z, (b.max.x - b.min.x) / 2, b.max.y];
      out = Math.max(...boards.map((s) => Math.max(s.box.max.x - x0, x0 - s.box.min.x)));
      home = { x: x0, y: top + 0.02, z: (south + north) / 2 };
    }, T);

    it('a. only its four posts are new; every other record is the same, the deck and the side boards too', () => {
      expect(FIRST_BRIDGE_OF.has(off)).toBe(false);
      expect(B.posts.length).toBe(4);
      const d = levelDiff(off, on);
      expect(Object.keys(d), inShort(d).join(' | ')).toEqual(['solids']);
      expect(d.solids).toEqual({ added: mine, removed: [], changed: [] });
      expect(mine.map((s) => s.id)).toEqual(mine.map((_, i) => FIRST_BRIDGE.id - i));
      for (const s of mine) expect([s.group, s.leg, s.material]).toEqual([FIRST_BRIDGE.group, 1, 'wood']);
      for (const s of caps) expect([s.slideTop, s.climbable]).toEqual([true, false]);
      expect(caps.length).toBe(4);
      // (right behind its own group; the level's last solid stays the last)
      const behind = off.solids.map((s) => s.group).lastIndexOf(FIRST_BRIDGE.group) + 1;
      expect(on.solids.slice(behind, behind + mine.length)).toEqual(mine);
      expect(on.solids[on.solids.length - 1]).toEqual(off.solids[off.solids.length - 1]);
      const [a, b] = [STRETCH_OF.get(on)!.replaced ?? [], STRETCH_OF.get(off)!.replaced ?? []];
      const by = 'the first bridge';
      expect(a.filter((q) => q.by === by)).toEqual(mine.map((s) => ({ kind: 'solid', id: s.id, by, added: true })));
      expect(a.filter((q) => q.by !== by)).toEqual(b);
      // (the level's own checks say nothing they do not say without it, and see one bridge)
      const checks = (l: Level) => { const ph = new PhysicsWorld(l); return [...bridgeProblems(l, ph), ...ascentWaterRunProblems(l, ph), ...slideTopProblems(l)]; };
      const [now, was] = [checks(on), new Set(checks(off))];
      expect(now.filter((q) => !was.has(q))).toEqual([]);
      expect(bridgeDecks(on).filter((q) => q.group === FIRST_BRIDGE.group).map((q) => q.ids.length)).toEqual([1]);
      console.log(`FIRST BRIDGE a seed ${seed}: ${B.posts.length} posts, ids ${B.ids[0]} … ${B.ids[B.ids.length - 1]}; ${off.solids.length} other solids as before; the checks: ${was.size} old remarks, no new one`);
    }, T);

    it('b. the shape: the way exactly as high as without it, no shared plane, the posts beside the boards\' ends', () => {
      const bad: string[] = [];
      const [now, was] = [new PhysicsWorld(on), new PhysicsWorld(off)];
      let samples = 0;
      for (const x of [x0 - hw + 0.5, x0, x0 + hw - 0.5]) {
        let prev = top;
        for (const z of line(south - 2, north + 2, 0.05)) {
          const [y, y0] = [now, was].map((ph) => ph.groundHeight(x, z, prev + 0.5).y);
          samples++;
          if (y !== y0) bad.push(`${y} m high at (${x.toFixed(2)}, ${z.toFixed(2)}), ${y0} without it`);
          prev = y0;
        }
      }
      const near = (a: number, b: number) => Math.abs(a - b) < E;
      boards.forEach((s, side) => {
        const b = s.box;
        const near3 = (u: number, v: number) => Math.abs(u - v) < 0.002;
        const [p, q] = B.posts.slice(2 * side, 2 * side + 2);
        if (!near(p.min.z, b.min.z) || !near(q.max.z, b.max.z)) bad.push(`the posts of side ${side} do not stand at the board's ends`);
        // (1.1 m further out than the board, so that he flies past them in a jump at an angle: row c; and nothing else stands there)
        const away = Math.sign(b.min.x + b.max.x - 2 * x0);
        for (const o of [p, q]) {
          if (!near3(o.min.x, b.min.x + 1.1 * away) || !near3(o.max.x, b.max.x + 1.1 * away)) bad.push(`a post of side ${side} at x ${o.min.x} … ${o.max.x}, the board at ${b.min.x} … ${b.max.x}`);
          for (const w of off.solids) if (w.group !== FIRST_BRIDGE.group && w.box.min.x < o.max.x && w.box.max.x > o.min.x && w.box.min.y < o.max.y && w.box.max.y > o.min.y && w.box.min.z < o.max.z && w.box.max.z > o.min.z) bad.push(`a post of side ${side} stands in ${w.tag ?? w.material} #${w.id}`);
        }
        for (const o of [p, q]) for (const x of line(o.min.x, o.max.x, 0.1)) for (const z of line(o.min.z, o.max.z, 0.1)) if (o.min.y > now.terrainHeight(x, z) - 0.29) bad.push(`a post's foot shows at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      });
      const round = on.solids.filter((s) => s.box.max.x > x0 - 10 && s.box.min.x < x0 + 10 && s.box.max.z > south - 5 && s.box.min.z < north + 5);
      const ids = new Set(B.ids);
      for (const q of coplanarFaces({ ...on, solids: round })) if (ids.has(q.a) || ids.has(q.b)) bad.push(`#${q.a} and #${q.b} share a plane, ${q.axis} ${q.at}`);
      console.log(`FIRST BRIDGE b seed ${seed}: ${samples} samples of the way; the posts at x ${B.posts.map((o) => `${o.min.x} … ${o.max.x}`).join(', ')}`);
      expect(bad).toEqual([]);
    }, T);

    it('c. he crosses it on his feet and at full speed, 100 each way: walking, running, sprinting', () => {
      const w = walker(on, home);
      const bad: string[] = [];
      // (what each gait's keys give him on the flat road: the level deck of the bridge as it was)
      const flatSpeed = {} as Record<Gait, number>;
      const before = walker(off, { ...home, y: top + 0.01 });
      for (const g of GAITS) {
        before.put({ x: x0, y: top + 0.01, z: south + 1 });
        for (let k = 0; k < 45; k++) before.step(keys(g, 0, k * FIXED_DT));
        flatSpeed[g] = before.speed();
      }
      expect(flatSpeed.run).toBeCloseTo(MOVE.runSpeed, 1);
      expect(flatSpeed.sprint).toBeCloseTo(MOVE.sprintSpeed, 1);
      expect(flatSpeed.walk).toBeGreaterThan(1);
      const done = { walk: 0, run: 0, sprint: 0 };
      const share = { walk: Infinity, run: Infinity, sprint: Infinity };
      let air = 0;
      for (const way of [1, -1]) for (let i = 0; i < 100; i++) {
        const gait = GAITS[i % 3];
        const [start, end] = way > 0 ? [south - 3, north] : [north + 3, south];
        const x = x0 - 1.6 + 3.2 * spread(i);
        // (every fifth straight; the others up to 15° off, turned back before the side board: along it is row d)
        let turn = i % 5 ? (spread(i, 0.381966) * 30 - 15) * DEG : 0;
        const base = way > 0 ? 0 : Math.PI;
        const name = `${gait} ${way > 0 ? 'north' : 'south'} from x ${x.toFixed(2)}, ${(turn / DEG).toFixed(0)}°`;
        if (!w.put({ x, y: w.sim.physics.groundHeight(x, start, top + 1).y + 0.01, z: start })) bad.push(`${name}: no clear start`);
        const back = w.returns();
        let run = 0, longest = 0, full = NaN, least = Infinity, where = '', arrived = false;
        for (let k = 0; k < 1200 && !arrived; k++) {
          const dx = w.p.pos.x - x0;
          if (Math.abs(dx) > hw - 0.7 && dx * Math.sin(base + turn) > 0) turn = -turn;
          w.step(keys(gait, base + turn, k * FIXED_DT));
          const { z } = w.p.pos;
          run = w.p.body.grounded ? 0 : run + 1;
          longest = Math.max(longest, run);
          if (Number.isNaN(full) && w.speed() >= 0.98 * flatSpeed[gait]) full = z;
          if (Math.abs(z - full) >= 1 && (end - z) * way > 0 && w.speed() < least) (least = w.speed()), (where = at(w.p.pos));
          arrived = (z - end) * way > 1;
        }
        air = Math.max(air, longest);
        const faults = [
          !arrived && `not across: ${at(w.p.pos)}`,
          longest > 6 && `${longest} ticks in the air`,
          w.returns() > back && 'the game put him back',
          !(least < Infinity) && 'never at full speed',
          least < 0.9 * flatSpeed[gait] && `down to ${least.toFixed(2)} m/s of ${flatSpeed[gait].toFixed(2)} at ${where}`,
        ].filter(Boolean);
        if (faults.length) bad.push(`${name}: ${faults.join('; ')}`);
        else done[gait]++;
        share[gait] = Math.min(share[gait], least / flatSpeed[gait]);
      }
      console.log(`FIRST BRIDGE c seed ${seed}: across ${GAITS.map((g) => `${g} ${done[g]} (at least ${share[g].toFixed(2)} of ${flatSpeed[g].toFixed(2)} m/s)`).join(', ')} of 200; at most ${air} ticks in the air`);
      expect(bad).toEqual([]);
    }, T);

    // (THE FIRST SHAPE HAD THIS: the road comes down to the bridge from the south, and a sprinting man not yet settled on the deck met the first
    //  plank's front, a few cm high, as a wall: from 12.5 to 3.2 m/s in one tick. One of the 200 above found it by luck; so: every angle, every place)
    it('c. sprinting onto it at every angle and from every place, no edge stops him; the old arch begun one plank earlier does', () => {
      const slowed = (l: Level): string[] => {
        const w = walker(l, home);
        const out: string[] = [];
        for (const way of [1, -1]) for (let deg = -20; deg <= 20; deg += 2.5) for (let k = 0; k <= 20; k++) for (const from of [3, 4.1]) {
          const x = x0 - 1.6 + 0.16 * k, z = way > 0 ? south - from : north + from;
          const base = way > 0 ? 0 : Math.PI;
          let turn = deg * DEG, full = false, least = Infinity, where = '';
          w.put({ x, y: w.sim.physics.groundHeight(x, z, top + 1).y + 0.01, z });
          for (let t = 0; t < 260 && (w.p.pos.z - z) * way < 18; t++) {
            const dx = w.p.pos.x - x0;
            if (Math.abs(dx) > hw - 0.7 && dx * Math.sin(base + turn) > 0) turn = -turn;
            w.step(keys('sprint', base + turn, t * FIXED_DT));
            if (w.speed() >= 0.98 * MOVE.sprintSpeed) full = true;
            else if (full && (w.p.pos.z - z) * way < 17 && w.speed() < least) (least = w.speed()), (where = at(w.p.pos));
          }
          if (!full || least < 0.9 * MOVE.sprintSpeed) out.push(`${way > 0 ? 'north' : 'south'} from x ${x.toFixed(2)}, ${deg}°: ${full ? `down to ${least.toFixed(2)} m/s at ${where}` : 'never at full speed'}`);
        }
        return out;
      };
      const bad = slowed(on);
      console.log(`FIRST BRIDGE c seed ${seed}: 1428 sprints onto it at every angle, ${bad.length} slowed`);
      expect(bad).toEqual([]);
      if (seed !== SEEDS[0]) return;
      const caught = slowed(stepped(on, 0)).length;
      console.log(`FIRST BRIDGE c the control, the old arch begun one plank earlier: ${caught} slowed`);
      expect(caught).toBeGreaterThan(20);
    }, T);

    // (in the air he steps up nothing, not even 1 cm: the front of a plank of the old arch stopped him dead)
    it('c. jumping across it, at every place of the way, nothing stops him dead, nor on the old bridge; the old arch does', () => {
      const KINDS = [
        { name: 'run, jump', gait: 'run', every: 0.05, second: -1, dash: -1 },
        { name: 'sprint, jump', gait: 'sprint', every: 0.05, second: -1, dash: -1 },
        { name: 'sprint, double jump', gait: 'sprint', every: 0.1, second: 24, dash: -1 },
        { name: 'sprint, jump and dash', gait: 'sprint', every: 0.1, second: -1, dash: 16 },
      ] as const;
      /** ticks a jump is held; m of run-up to it (about 3 m bring him to a full sprint) */
      const HOLD = 12, RUN_UP = 4.1;
      const stopped = (l: Level, angles: readonly number[]) => {
        const w = walker(l, home);
        const seen: string[] = [];
        w.sim.events.on('jump', (e) => { if (e.id === w.p.id) seen.push(e.kind); });
        /** he stopped dead; and tries that did not do what they should, so that they test nothing */
        const [bad, void_]: [string[], string[]] = [[], []];
        const count = KINDS.map(() => ({ tries: 0, bad: 0 }));
        KINDS.forEach((kind, n) => {
          // (from 3 m before the deck: from there he comes down on it. At an angle every fourth place)
          for (const way of [1, -1]) for (const deg of angles) for (const s of line(-3, north - south, kind.every * (deg ? 4 : 1))) {
            const z = way > 0 ? south + s : north - s;
            const base = way > 0 ? 0 : Math.PI;
            const from = z - way * RUN_UP;
            const name = `${kind.name}, ${way > 0 ? 'north' : 'south'} at ${deg}° from z ${z.toFixed(2)}`;
            count[n].tries++;
            if (!w.put({ x: x0, y: w.sim.physics.groundHeight(x0, from, top + 1).y + 0.01, z: from }, 5)) { void_.push(`${name}: no clear start`); continue; }
            seen.length = 0;
            let turn = deg * DEG, k = -1, landed = 0, dashed = false, dead = '';
            // (k: ticks since the jump, -1 before it. To half a second after he is down again)
            for (let t = 0; t < 300 && landed < 30 && !dead; t++) {
              const dx = w.p.pos.x - x0;
              if (Math.abs(dx) > hw - 0.7 && dx * Math.sin(base + turn) > 0) turn = -turn;
              if (k >= 0 || (w.p.pos.z - z) * way >= 0) k++;
              const press: ('jump' | 'dodge')[] = k === 0 || (k > 0 && k === kind.second) ? ['jump'] : k > 0 && k === kind.dash ? ['dodge'] : [];
              const held = (k >= 0 && k < HOLD) || (kind.second > 0 && k >= kind.second && k < kind.second + HOLD);
              const go = keys(kind.gait, base + turn, t * FIXED_DT);
              const was = w.speed();
              w.step({ ...go, down: [...(go.down ?? []), ...(held ? (['jump'] as const) : [])], pressed: press });
              if (k < 0) continue;
              const q = w.p.pos;
              dashed ||= w.p.body.mode === 'airDash';
              const onIt = Math.abs(q.x - x0) < hw && q.z > south && q.z < north && q.y > top - 0.05;
              // (a front takes all of it; the end of a dash cuts 16 m/s to 9.6 by itself)
              if (onIt && was > 1 && w.speed() < 0.5 * was) dead = `from ${was.toFixed(2)} to ${w.speed().toFixed(2)} m/s at ${at(q)}, tick ${k}`;
              landed = k > 0 && (w.p.body.grounded || w.swims()) ? landed + 1 : 0;
            }
            if (dead) { count[n].bad++; bad.push(`${name}: ${dead}`); continue; }
            const want = kind.second > 0 ? 'ground,double' : 'ground';
            if (seen.join() !== want || dashed !== kind.dash > 0) void_.push(`${name}: jumps ${seen.join() || 'none'}, ${dashed ? 'a' : 'no'} dash`);
          }
        });
        return { bad, void_, text: KINDS.map((kind, n) => `${kind.name} ${count[n].bad} of ${count[n].tries}`).join(', ') };
      };
      const ANGLES = [0, 10, -10, 20, -20];
      const now = stopped(on, ANGLES);
      console.log(`FIRST BRIDGE c seed ${seed}: stopped dead in a jump: ${now.text}`);
      expect(now.bad).toEqual([]);
      expect(now.void_, 'tries that test nothing').toEqual([]);
      const was = stopped(off, seed === SEEDS[0] ? ANGLES : [0]);
      console.log(`FIRST BRIDGE c seed ${seed}: the same on the old bridge${seed === SEEDS[0] ? '' : ', straight on'}: ${was.text}`);
      expect(was.bad, 'on the old bridge').toEqual([]);
      expect(was.void_, 'on the old bridge, tries that test nothing').toEqual([]);
      if (seed !== SEEDS[0]) return;
      const old = stopped(stepped(on, 1), [0]);
      console.log(`FIRST BRIDGE c the control, the old arch, straight on: ${old.text}`);
      expect(old.bad.length).toBeGreaterThan(20);
    }, T);

    // (from the middle he never reached the posts: he was turned back before the side. Seen from where a player may really come: beside the middle, at an angle,
    //  without steering back. The old bridge stops him too, at the ends of its side boards; what counts is what it does not)
    it('c. jumping onto it from beside the middle, at an angle, without steering back: nothing stops him, with any part of him over the bridge, that did not before', () => {
      const loose = (l: Level) => {
        const w = walker(l, home);
        let jumped = false;
        w.sim.events.on('jump', (e) => { if (e.id === w.p.id && e.kind === 'ground') jumped = true; });
        const got: { name: string; way: number; dead: string; void_: boolean }[] = [];
        for (const way of [1, -1]) for (const dx of line(-1.95, 1.95, 0.3)) for (const deg of [-20, -10, -5, 0, 5, 10, 20]) for (const when of line(-2.5, 1.5, 0.5)) for (const gait of ['run', 'sprint'] as const) {
          const end = way > 0 ? south : north;
          const yaw = (way > 0 ? 0 : Math.PI) + deg * DEG;
          const q = { x: x0 + dx, y: 0, z: end - way * 4.5 };
          const name = `${gait}, ${way > 0 ? 'north' : 'south'} at ${deg}° from x ${q.x.toFixed(2)}, jump ${when} m past the end`;
          jumped = false;
          let dead = '', k = -1;
          const ok = w.put({ ...q, y: w.sim.physics.groundHeight(q.x, q.z, top + 2).y + 0.01 }, 10);
          for (let i = 0; ok && i < 145 && (w.p.pos.z - end) * way < 15.5 && !dead; i++) {
            if (k >= 0 || (w.p.pos.z - end) * way >= when) k++;
            const go = keys(gait, yaw, i * FIXED_DT);
            const [was, air] = [w.speed(), !w.p.body.grounded && !w.swims()];
            w.step({ ...go, down: [...(go.down ?? []), ...(k >= 0 && k < 12 ? (['jump'] as const) : [])], pressed: k === 0 ? ['jump'] : [] });
            const p = w.p.pos;
            const over = Math.abs(p.x - x0) < out + R && p.z > south - 0.75 && p.z < north + 0.75;
            if (jumped && air && over && was > 3 && w.speed() < 0.5 * was) dead = `from ${was.toFixed(1)} to ${w.speed().toFixed(1)} m/s at ${at(p)}`;
          }
          got.push({ name, way, dead, void_: !ok || !jumped });
        }
        return got;
      };
      const [now, was] = [loose(on), loose(off)];
      /** the tries stopped in `r` with any part of him over the deck or a side board, but not on the old bridge */
      const fresh = (r: typeof now) => r.filter((q, i) => q.dead && !q.void_ && !was[i].void_ && !was[i].dead);
      const say = (way: number) => `${now.filter((q) => q.way === way && !q.void_).length} tries, ${fresh(now).filter((q) => q.way === way).length} newly stopped`;
      console.log(`FIRST BRIDGE c seed ${seed}: from beside the middle, unsteered: north ${say(1)}; south ${say(-1)}; ${now.filter((q) => q.dead).length} stopped in all, ${was.filter((q) => q.dead).length} on the old bridge`);
      expect(fresh(now).map((q) => `${q.name}: ${q.dead}`)).toEqual([]);
      for (const r of [now, was]) for (const way of [1, -1]) expect(r.filter((q) => q.way === way && !q.void_).length / r.filter((q) => q.way === way).length, 'the share of tries with a clear start and a jump').toBeGreaterThan(0.8);
      if (seed !== SEEDS[0]) return;
      // THE CONTROL: the posts 0.25 m from the boards and before their ends, as they once stood
      const back = FIRST_BRIDGE.postOut - 0.25;
      const close = loose({ ...on, solids: on.solids.map((s) => { if (!B.ids.includes(s.id)) return s; const { min, max } = s.box; const [d, e] = [min.x > x0 ? -back : back, min.z < home.z ? -FIRST_BRIDGE.post : FIRST_BRIDGE.post]; return { ...s, box: box3(min.x + d, min.y, min.z + e, max.x + d, max.y, max.z + e) }; }) });
      console.log(`FIRST BRIDGE c the control, the posts 0.25 m out: ${fresh(close).length} newly stopped`);
      expect(fresh(close).length).toBeGreaterThan(5);
    }, T);

    it('d. along and into the side boards he gets on as on the old bridge, try by try', () => {
      const [r0, r1] = [boards[0].box.min.z, boards[0].box.max.z];
      const tries = (l: Level) => {
        const w = walker(l, home);
        const got: { name: string; how: string; halt: number; back: boolean }[] = [];
        for (const side of [1, -1]) for (const jump of [false, true]) for (let i = 0; i < (jump ? 20 : 40); i++) {
          const way = i % 4 < 2 ? 1 : -1;
          const gait = i % 2 ? 'sprint' : 'run';
          const deg = 5 + (35 * i) / (jump ? 19 : 39);
          const yaw = (way > 0 ? 0 : Math.PI) + way * side * deg * DEG;
          const q = { x: x0 + side * (hw - 0.4 - 0.8 * spread(i)), y: 0, z: way > 0 ? r0 + 0.5 : r1 - 0.5 };
          const name = `${jump ? 'jump, ' : ''}${gait} ${way > 0 ? 'north' : 'south'} at ${deg.toFixed(0)}° into the ${side > 0 ? '+x' : '-x'} board`;
          if (!w.put({ ...q, y: w.sim.physics.groundHeight(q.x, q.z, top + 0.8).y + 0.01 })) { got.push({ name, how: 'no clear start', halt: 0, back: false }); continue; }
          const back = w.returns();
          const beyond = () => (w.p.pos.x - x0) * side > hw + 0.05;
          let how = 'held', still = 0, halt = 0;
          for (let k = 0; k < 360 && how === 'held'; k++) {
            w.step(jump && k >= 14 && k < 90 ? hopping(keys(gait, yaw, k * FIXED_DT), k - 14, 90) : keys(gait, yaw, k * FIXED_DT));
            still = w.speed() < 0.2 ? still + 1 : 0;
            halt = Math.max(halt, still);
            if (beyond()) how = 'over the side';
            else if (way > 0 ? w.p.pos.z > north : w.p.pos.z < south) how = 'along it';
          }
          for (let k = 0; k < 240 && !w.stands() && !w.swims(); k++) w.step();
          if (!w.stands() && !w.swims()) how = 'held';
          got.push({ name, how, halt, back: w.returns() > back });
        }
        return got;
      };
      const [now, was] = [tries(on), tries(off)];
      const bad = now.flatMap((a, i) => {
        const b = was[i];
        return [
          a.how !== b.how && ['held', 'no clear start'].includes(a.how) && `${a.how}, ${b.how} on the old bridge`,
          a.halt > b.halt + 5 && `stopped for ${a.halt} ticks, ${b.halt} on the old bridge`,
          a.back && !b.back && 'the game put him back',
        ].filter(Boolean).map((why) => `${a.name}: ${why}`);
      });
      const say = (r: typeof now) => ['along it', 'over the side', 'held', 'no clear start'].map((how) => `${r.filter((q) => q.how === how).length} ${how}`).join(', ');
      console.log(`FIRST BRIDGE d seed ${seed}: into the side boards: ${say(now)}; on the old bridge: ${say(was)}`);
      expect(bad).toEqual([]);
    }, T);

    /** From `q`, 4 s with the forward key towards `yaw` (null: no key), then without a key: '' or what holds him. A swimmer is not held (row e
     *  gets him out); once he is on the ground 2.5 m from the bridge, he is free. */
    const heldAt = (w: Walker, q: Vec3, yaw: number | null): string => {
      w.place(q);
      const back = w.returns();
      const foot = () => w.p.body.grounded || w.swims();
      const trail: { pos: Vec3; foot: boolean }[] = [];
      let air = 0, stood = false;
      for (let k = 0; k < 240; k++) {
        w.step(yaw === null ? {} : keys('run', yaw, 0));
        const { pos } = w.p;
        const f = foot();
        stood ||= f;
        air = f ? 0 : air + 1;
        trail.push({ pos: { ...pos }, foot: f });
        const s = w.p.body.grounded ? w.p.body.groundSolid : null;
        if (w.returns() > back) return `the game put him back from ${at(trail[Math.max(0, k - 1)].pos)}`;
        if (s?.slideTop) return `on his feet on #${s.id} at ${at(pos)}`;
        if (air >= 120) return `2 s without ground at ${at(pos)} ${w.p.body.mode}`;
        if (k >= 120 && Math.hypot(flat(pos, trail[k - 120].pos), pos.y - trail[k - 120].pos.y) < 0.1 && trail.slice(-120).filter((t) => !t.foot).length > 60) return `2 s in one place, off the ground, at ${at(pos)}`;
        if (f && (yaw === null || Math.abs(pos.x - x0) > out + 2.5 || pos.z < south - 2.5 || pos.z > north + 2.5)) break;
      }
      if (!stood) return `never off it: ${at(w.p.pos)}`;
      for (let k = 0; k < 120 && !w.stands() && !w.swims(); k++) w.step();
      if (w.returns() > back) return 'the game put him back once he let go';
      return w.stands() || w.swims() ? '' : `not standing 2 s after he let go: ${at(w.p.pos)} ${w.p.body.mode}`;
    };

    it('d. nobody rests on a lantern post, and nobody is held between a post and a side board', () => {
      const w = walker(on, home);
      const ph = w.sim.physics;
      const bad: string[] = [];
      let [tries, blocked] = [0, 0];
      const tops = [...caps, ...boards];
      // (over each post and round it, every 0.2 m, 0.4 m out from it on each side: the gap to the board's end is in there)
      const spots = caps.flatMap(({ box: { min, max } }) => line(min.x - 0.4, max.x + 0.4, 0.2).flatMap((x) => line(min.z - 0.4, max.z + 0.4, 0.2).map((z) => ({ x, z }))));
      for (const { x, z } of spots) {
        // (the highest top under his whole body carries him; beside them the deck or the ground, at its highest under him)
        const floor = [-R, 0, R].flatMap((dx) => [-R, 0, R].map((dz) => ph.groundHeight(x + dx, z + dz, top + 0.5).y));
        const y = Math.max(...floor, ...tops.filter((s) => s.box.max.x > x - R && s.box.min.x < x + R && s.box.max.z > z - R && s.box.min.z < z + R).map((s) => s.box.max.y));
        for (const drop of [0.01, 2]) {
          const q = { x, y: y + drop, z };
          if (!ph.isFree(box3(x - R, q.y, z - R, x + R, q.y + 1.8, z + R))) { blocked++; continue; }
          for (const yaw of [null, ...Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8)]) {
            tries++;
            const fault = heldAt(w, q, yaw);
            if (fault) bad.push(`${drop > 1 ? 'dropped on' : 'put on'} ${at({ x, y, z })}, ${yaw === null ? 'no key' : `forward at ${(yaw / DEG).toFixed(0)}°`}: ${fault}`);
          }
        }
      }
      if (blocked) bad.push(`${blocked} of ${2 * spots.length} places on and round the posts are not free: not tested`);
      // THE CONTROL: a pit 0.8 m wide, closed on all sides, round a post's top. Every try in it must be a fault
      const b = B.posts[1];
      const c = { x: (b.min.x + b.max.x) / 2, y: b.max.y, z: (b.min.z + b.max.z) / 2 };
      const wall = (k: number, ax: number, az: number, bx: number, bz: number): Solid => ({ id: 9_900_000 + k, material: 'stone', climbable: false, box: box3(c.x + ax, c.y - 1.2, c.z + az, c.x + bx, c.y + 9, c.z + bz) });
      const pit = [wall(0, -0.8, -0.8, -0.4, 0.8), wall(1, 0.4, -0.8, 0.8, 0.8), wall(2, -0.4, -0.8, 0.4, -0.4), wall(3, -0.4, 0.4, 0.4, 0.8)];
      const trap = walker({ ...on, solids: [...on.solids, ...pit] }, home);
      const free: string[] = [];
      for (const drop of [0.01, 2]) for (const yaw of [null, ...Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8)]) if (!heldAt(trap, { ...c, y: c.y + drop }, yaw)) free.push(`${drop} m, ${yaw}`);
      console.log(`FIRST BRIDGE d seed ${seed}: ${tries} tries from ${spots.length} places on and round its posts, ${bad.length} faults; the control holds him in ${34 - free.length} of 34`);
      expect(free, 'the control: tries in the closed pit that found nothing').toEqual([]);
      expect(bad).toEqual([]);
    }, T);

    it('e. dropped into the water beside it, he is out within 10 s', () => {
      const w = walker(on, home);
      const ph = w.sim.physics;
      const bad: string[] = [];
      let [drops, wet, slowest] = [0, 0, 0];
      const body = (q: Vec3) => box3(q.x - R, q.y + 0.02, q.z - R, q.x + R, q.y + 1.8, q.z + R);
      /** dry, walkable, free ground in plain sight, the nearest first, at least 3 m from each other */
      const banks = (q: Vec3): Vec3[] => {
        const found: Vec3[] = [];
        for (let r = 1; r <= 12; r += 0.5) for (let b = 0; b < 24; b++) {
          const [x, z] = [q.x + Math.sin((b * Math.PI) / 12) * r, q.z + Math.cos((b * Math.PI) / 12) * r];
          const p = { x, y: ph.terrainHeight(x, z), z };
          if (ph.waterAt(x, z) || ph.terrain.slopeDeg(x, z) > 40 || !ph.isFree(body({ ...p, y: p.y + 0.3 })) || found.some((f) => flat(f, p) < 3)) continue;
          if (ph.lineOfSight({ ...q, y: q.y + 1 }, { ...p, y: p.y + 1 })) found.push(p);
        }
        return found;
      };
      const dry = () => { const u = ph.waterAt(w.p.pos.x, w.p.pos.z); return w.p.body.grounded && w.p.body.mode === 'ground' && (!u || w.p.pos.y > u.surfaceY + 0.02); };
      for (const side of [1, -1]) for (const z of line(south + 0.6, north - 0.6, 0.5)) {
        // (beside a lantern post as far out from it as from the side board elsewhere)
        const x = x0 + side * (out + 0.5 + (B.posts.some((p) => z > p.min.z - R && z < p.max.z + R) ? FIRST_BRIDGE.postOut : 0));
        const u = ph.waterAt(x, z);
        const name = `the ${side > 0 ? '+x' : '-x'} side, z ${z.toFixed(1)}`;
        const start = { x, y: (u ? u.surfaceY : ph.terrainHeight(x, z)) + 3, z };
        if (!w.put(start, 0)) { bad.push(`${name}: no clear start`); continue; }
        drops++;
        if (u) wet++;
        const back = w.returns();
        for (let k = 0; k < 90 && !w.p.body.grounded && !w.swims(); k++) w.step();
        // (the banks he sees; then the ground beside the bridge's two ends)
        const ways = [...banks(w.p.pos), ...[south - 1, north + 1].map((e) => ({ x, y: ph.terrainHeight(x, e), z: e }))];
        let go = 0, still = 0, k = 0, up = 0, mark = { ...w.p.pos };
        // (up: on dry ground, or on the bridge, for ten ticks together)
        for (; k < 600 && up < 10; k++) {
          const q = w.p.pos, to = ways[go % ways.length];
          w.step(up ? {} : hopping({ yaw: Math.atan2(to.x - q.x, to.z - q.z), down: ['forward'] }, k, 45));
          up = dry() ? up + 1 : 0;
          if (k % 60 === 59) {
            const moved = Math.hypot(flat(q, mark), q.y - mark.y);
            still = moved < 0.1 ? still + 1 : 0;
            if (moved < 0.5 || flat(q, to) < 0.5) go++; // (no way on there: the next one)
            if (still >= 2 && !up) break;
            mark = { ...q };
          }
        }
        slowest = Math.max(slowest, k);
        if (up < 10) bad.push(`${name}: ${still >= 2 ? 'held' : 'not out after 10 s'} at ${at(w.p.pos)} ${w.p.body.mode}`);
        else if (w.returns() > back) bad.push(`${name}: the game put him back`);
      }
      console.log(`FIRST BRIDGE e seed ${seed}: ${drops} drops beside it, ${wet} into water, out after at most ${(slowest * FIXED_DT).toFixed(1)} s; ${bad.length} faults`);
      expect(wet).toBeGreaterThan(10);
      expect(bad).toEqual([]);
    }, T);

    it('f. the enemies near it cross as before: 2300 and 2301 northward, 101 southward', () => {
      const bad: string[] = [];
      const rows: string[] = [];
      /** s until he is over the far end; `by`: how he passed the middle */
      const cross = (level: Level, id: number, way: 1 | -1, dx: number): { t: number; by: string; end: string } => {
        // (himself, from his own post, but not lying in wait: a hidden one is deaf until the player steps into his circle, south of the bridge)
        const { ambush: _hidden, ...post } = level.spawns.enemies.find((e) => e.id === id)!;
        const one: EnemySpawn = post;
        const l: Level = { ...level, spawns: { ...level.spawns, enemies: [one] } };
        const sim = new Sim(l);
        const player = components.createPlayer(sim, l) as unknown as Actor & { health: { invuln: number; hp: number; max: number } };
        components.spawnEnemies(sim, l);
        const foe = sim.actors.filter(isEnemyActor).find((a) => a.id === id)!;
        const z = way > 0 ? north + 15 : south - 15;
        const x = roadX(z) + dx;
        const bait = { x, y: sim.physics.groundHeight(x, z, top + 6).y + 0.01, z };
        let by = 'not at the middle';
        for (let k = 0; k < 60 / FIXED_DT; k++) {
          Object.assign(player.pos, bait);
          Object.assign(player.vel, { x: 0, y: 0, z: 0 });
          player.health.invuln = 5;
          player.health.hp = player.health.max;
          // (told again every second where he is, as by a comrade who sees him)
          if (k % 60 === 1) foe.notice(sim.context(emptyInput(), FIXED_DT), { ...bait }, 'boss');
          const was = foe.pos.z;
          sim.step(emptyInput(), FIXED_DT);
          if ((was - home.z) * (foe.pos.z - home.z) <= 0) by = Math.abs(foe.pos.x - x0) < hw && foe.pos.y > top - 0.05 ? 'over the deck' : `beside it at ${at(foe.pos)}`;
          if ((foe.pos.z - (way > 0 ? north : south)) * way > 0.5) return { t: k * FIXED_DT, by, end: at(foe.pos) };
        }
        return { t: Infinity, by, end: at(foe.pos) };
      };
      for (const [id, way] of [[2300, 1], [2301, 1], [101, -1]] as const) {
        // (one run is chance, and five were too: a blade that touches a side board loses 3 s, on either bridge. 31 places to run to, their means compared)
        const many = (l: Level) => line(-3, 3, 0.2).map((dx) => cross(l, id, way, dx));
        const mean = (r: { t: number; by: string; end: string }[]) => ({ t: r.reduce((m, q) => m + q.t, 0) / r.length, by: r[15].by, end: r.find((q) => q.t === Infinity)?.end ?? '' });
        const [now, was] = [many(on), many(off)];
        const [a, b] = [mean(now), mean(was)];
        const worst = (r: { t: number }[]) => Math.max(...r.map((q) => q.t)).toFixed(1);
        rows.push(`#${id} ${a.t.toFixed(2)} s ${a.by} (without it ${b.t.toFixed(2)} s ${b.by}); the slowest ${worst(now)} s (${worst(was)} s)`);
        if (a.t === Infinity) bad.push(`#${id} does not get across: ${a.end}`);
        if (b.t === Infinity) bad.push(`#${id} does not get across the old bridge either, so the row tests nothing: ${b.end}`);
        else if (a.t > b.t + 0.5) bad.push(`#${id} takes ${(a.t - b.t).toFixed(1)} s longer`);
      }
      console.log(`FIRST BRIDGE f seed ${seed}: ${rows.join('; ')}`);
      expect(bad).toEqual([]);
    }, T);

    // (seeds 1 to 3 only, in the long form too: 60 fights a seed, and the ground here is the same on all)
    (seed <= 3 ? it : it.skip)('f. the two hidden blades fight a man on its deck as before: 2300 and 2301 together, as often and with no longer a pause', () => {
      const IDS = [2300, 2301];
      const RUNS = 30, SECONDS = 25;
      /** their warnings, their hits on him, and s: the first warning on average, and the longest time without one (from the start and to the end too) */
      const fight = (level: Level) => {
        let [warnings, hits, first, pause] = [0, 0, 0, 0];
        for (let i = 0; i < RUNS; i++) {
          // (not lying in wait, as above)
          const both = level.spawns.enemies.filter((e) => IDS.includes(e.id)).map(({ ambush: _hidden, ...post }): EnemySpawn => post);
          const l: Level = { ...level, spawns: { ...level.spawns, enemies: both } };
          const sim = new Sim(l);
          const player = components.createPlayer(sim, l) as unknown as Actor & { health: { hp: number; max: number } };
          components.spawnEnemies(sim, l);
          const foes = sim.actors.filter(isEnemyActor).filter((a) => IDS.includes(a.id));
          expect(foes.map((a) => a.id).sort()).toEqual(IDS);
          let last = 0, seen = 0;
          sim.events.on('enemyTelegraph', (e) => {
            if (!IDS.includes(e.enemyId)) return;
            warnings++;
            if (!seen++) first += sim.time / RUNS;
            pause = Math.max(pause, sim.time - last);
            last = sim.time;
          });
          sim.events.on('hit', (e) => { if (IDS.includes(e.attackerId) && e.targetId === player.id) hits++; });
          // (up to 1 m from the deck's middle, along and across)
          const [x, z] = [x0 + 2 * spread(i, 0.754878) - 1, home.z + 2 * spread(i, 0.56984) - 1];
          const post = { x, y: sim.physics.groundHeight(x, z, top + 0.5).y + 0.001, z };
          for (let k = 0; k < SECONDS / FIXED_DT; k++) {
            // (he really stands: held 1 cm over the deck on every tick he was in the air for the game, which kept putting him back)
            Object.assign(player.pos, { x, z }, k === 0 || Math.abs(player.pos.y - post.y) > 0.3 ? { y: post.y } : {});
            Object.assign(player.vel, { x: 0, z: 0 });
            // (full health, but NOT the row above's `invuln`: with it no blow would land, and there would be no hit to count)
            player.health.hp = player.health.max;
            if (k % 60 === 1) for (const foe of foes) foe.notice(sim.context(emptyInput(), FIXED_DT), { ...post }, 'boss');
            sim.step(emptyInput(), FIXED_DT);
          }
          pause = Math.max(pause, sim.time - last);
        }
        return { warnings, hits, first, pause };
      };
      const [now, was] = [fight(on), fight(off)];
      const say = (r: typeof now) => `${r.warnings} warnings, ${r.hits} hits, the first warning after ${r.first.toFixed(1)} s, the longest pause ${r.pause.toFixed(1)} s`;
      console.log(`FIRST BRIDGE f seed ${seed}: the two blades against a man on the deck, ${RUNS} times ${SECONDS} s: ${say(now)}; on the old bridge: ${say(was)}`);
      expect(was.warnings, 'on the old bridge they do not fight either, so the row tests nothing').toBeGreaterThan(RUNS);
      expect(now.warnings).toBeGreaterThanOrEqual(0.9 * was.warnings);
      expect(now.pause).toBeLessThanOrEqual(was.pause + 2);
    }, T);

    it('h. the drawing finds all of it in the public page\'s level too, which is read from a file; without it the old bridge keeps its old look', () => {
      // (what a build keeps beside the level is not in that file: the pieces themselves must be enough)
      const page = parsePrebuilt(prebuiltJson(on));
      expect(FIRST_BRIDGE_OF.has(page)).toBe(false);
      const want = [deck.id, ...boards.map((s) => s.id), ...B.ids].sort((a, b) => a - b);
      for (const l of [on, page]) expect([...(firstBridge(l.solids)?.parts ?? [])].map((s) => s.id).sort((a, b) => a - b)).toEqual(want);
      expect(firstBridge(off.solids)).toBeUndefined();
    }, T);

    it('g. what the enemies near it see of the way: on the approach exactly as much as before; what changes on the bridge is printed', () => {
      const [now, was] = [new PhysicsWorld(on), new PhysicsWorld(off)];
      const approach: string[] = [];
      const bridge: string[] = [];
      let [lines, opened, closed] = [0, 0, 0];
      const foes = on.spawns.enemies.filter((e) => flat(e.pos, home) <= 45);
      for (const e of foes) {
        const eye = { x: e.pos.x, y: now.groundHeight(e.pos.x, e.pos.z, e.pos.y + 0.5).y + 1.6, z: e.pos.z };
        for (const z of line(south - 10, north + 10, 1)) {
          const onIt = z >= south && z <= north;
          const x = onIt ? x0 : roadX(z);
          for (const [name, h] of [['standing', 1.6], ['crouching', 0.9]] as const) {
            const sees = (ph: PhysicsWorld) => ph.lineOfSight(eye, { x, y: ph.groundHeight(x, z, top + 1.5).y + h, z });
            const [a, b] = [sees(now), sees(was)];
            lines++;
            if (a === b) continue;
            if (a) opened++;
            else closed++;
            (onIt ? bridge : approach).push(`#${e.id} ${a ? 'now sees' : 'no longer sees'} him ${name} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
          }
        }
      }
      console.log(`FIRST BRIDGE g seed ${seed}: ${foes.length} enemies within 45 m (${foes.map((e) => e.id).join(', ')}), ${lines} lines: ${opened} open, ${closed} close; on the approach: ${approach.join('; ') || 'none'}; on the bridge: ${bridge.join('; ') || 'none'}`);
      expect(foes.length).toBeGreaterThan(0);
      expect(approach).toEqual([]);
    }, T);
  });
