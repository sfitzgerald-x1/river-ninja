// THE NICHE IN THE CAVE BEHIND THE WATCHTOWER, where the find lies: no slot on the way round its corner; nothing in it to stand on; the corner
// and the foot of the rock hold nobody, whatever he does there; and chased in by the camp's two bandits he takes the find and gets out again.
// The cave's own walk, stones and shelf: sakuraCave.test.ts. JOURNEY_LONG=1: all eight headings at the corner. BOXES=1: the chase.
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../core/contract';
import { BODY_SIZE, FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Rng, type Box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND, CAVE_GROUND_ON } from '../world/caveGround';
import { longForm } from '../world/journey/mode';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { capStops, realPlayer, REST_TICKS } from '../world/realTries.testkit';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { PICKUP_HEIGHT, PICKUP_RADIUS } from './pickups';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
type P2 = readonly [number, number];
type Held = Actor & { health: { hp: number; max: number } };
type Foe = Actor & { notice(c: unknown, at: Vec3, why: string): void };

const build = (seed: number): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = CAVE_GROUND_ON.on = true;
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
};

describe('the niche in the cave behind the watchtower', () => {
  const level = build(1), C = S.cave, FLOOR = CAVE_GROUND.y, { radius: R, height: TALL } = BODY_SIZE.player;
  /** the corner he goes round, the wall across from it, the roof's underside, and the whole cave with its walls in plan */
  const [JX, JZ] = [C.sides[2][2], C.sides[2][1]], SOUTH = C.sides[1][3], ROOF = C.roof[0][4];
  const [X0, X1, Z0, Z1] = [Math.min(...C.sides.map((s) => s[0])), Math.max(...C.sides.map((s) => s[2])), Math.min(...C.sides.map((s) => s[1])), Math.max(...C.sides.map((s) => s[3]))];
  /** on his feet higher than this over the floor he stands on something */
  const HIGH = 0.35;
  const secs = (s: number) => Math.round(s / FIXED_DT), text = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
  const findOf = (lv: Level) => (lv as Level & { finds?: { id: number; pos: Vec3 }[] }).finds!.find((f) => f.id === C.find.id)!.pos;
  /** within a body's reach of the find: the ink caches' own touch */
  const reaches = (f: Vec3, q: Vec3) => Math.hypot(f.x - q.x, f.z - q.z) <= PICKUP_RADIUS && Math.abs(f.y - q.y) <= PICKUP_HEIGHT;
  const body = (q: Vec3): Box3 => ({ min: { x: q.x - R, y: q.y, z: q.z - R }, max: { x: q.x + R, y: q.y + TALL, z: q.z + R } });
  /** the ground that carries him there (physics' five samples) */
  const under = (ph: PhysicsWorld, x: number, z: number) => Math.max(ph.terrainHeight(x, z), ...[-0.9 * R, 0.9 * R].flatMap((a) => [-0.9 * R, 0.9 * R].map((b) => ph.terrainHeight(x + a, z + b))));
  /** his feet `up` over the floor, or as high as the roof lets him (9.0 less his 1.7 m: 0.68 m over the floor); null: no room for him there */
  const start = (ph: PhysicsWorld, x: number, z: number, up: number): Vec3 | null => {
    const roofed = C.roof.some((b) => x > b[0] - R && x < b[2] + R && z > b[1] - R && z < b[3] + R);
    const at = { x, y: Math.min(FLOOR + up, roofed ? ROOF - TALL - 0.02 : Infinity), z };
    return at.y >= under(ph, x, z) + 0.01 && ph.isFree(body(at)) ? at : null;
  };

  it.each([1, 2, 3])('seed %i: not a slot: from the mouth round the corner to the find it is 2.2 m wide across his way', (seed) => {
    const lv = seed === 1 ? level : build(seed), ph = new PhysicsWorld(lv), h = (x: number, z: number) => ph.terrainHeight(x, z), find = findOf(lv);
    /** what is a wall to him here from `low` over the floor to his head, or null. (The rock's grade over 0.1 m: `slopeDeg` takes 2 m and rounds
     *  its foot off) */
    const wall = (x: number, z: number, low: number): string | null => {
      const s = ph.querySolids({ min: { x: x - 0.005, y: FLOOR + low + 0.005, z: z - 0.005 }, max: { x: x + 0.005, y: FLOOR + 1.7, z: z + 0.005 } })[0];
      if (s) return s.tag ?? s.material;
      if (h(x, z) > FLOOR + 0.45) return 'high ground';
      return Math.hypot(h(x + 0.05, z) - h(x - 0.05, z), h(x, z + 0.05) - h(x, z - 0.05)) / 0.1 > 1 ? 'steep ground' : null;
    };
    const free = (x: number, z: number, ax: number, az: number, low: number) => {
      for (let d = 0; d <= 6; d += 0.02) { const by = wall(x + ax * d, z + az * d, low); if (by) return { d: Math.max(0, d - 0.02), by }; }
      return { d: 6, by: 'nothing' };
    };
    // (the middle of the cave to the corner, then round it at the same distance, until he faces north beside the find)
    const from: P2 = [70.4, (JZ + SOUTH) / 2], r = JZ - from[1], straight = JX - from[0], long = straight + (r * Math.PI) / 2, bad: string[] = [];
    let least = { w: Infinity, at: '' }, knee = { w: Infinity, at: '' }, last: Vec3 = { x: 0, y: 0, z: 0 }, n = 0;
    for (let i = 0; i <= Math.ceil(long / 0.1); i++, n++) {
      const s = Math.min(i * 0.1, long), a = Math.max(0, s - straight) / r, dx = Math.cos(a), dz = Math.sin(a);
      const x = s <= straight ? from[0] + s : JX + Math.sin(a) * r, z = s <= straight ? from[1] : JZ - Math.cos(a) * r;
      last = { x, y: FLOOR + 0.02, z };
      if (!ph.isFree(body(last))) bad.push(`no room for a body at ${text(last)}`);
      const across = (low: number) => { const right = free(x, z, -dz, dx, low), left = free(x, z, dz, -dx, low); return { w: right.d + left.d, at: `at (${x.toFixed(2)}, ${z.toFixed(2)}), between ${right.by} and ${left.by}` }; };
      const w = across(0.5), k = across(0.1);
      if (w.w < least.w) least = w;
      if (k.w < knee.w) knee = k;
      if (w.w < 2.2) bad.push(`${w.w.toFixed(2)} m ${w.at}`);
    }
    // (below 0.5 m the find's own stone stands in his way: printed, not judged)
    console.log(`NICHE seed ${seed}, the way in: ${n} places over ${long.toFixed(1)} m, the narrowest ${least.w.toFixed(2)} m ${least.at}; from 0.1 m up ${knee.w.toFixed(2)} m ${knee.at}`);
    expect(reaches(find, last), `the way ends in reach of the find: ${text(last)}`).toBe(true);
    expect(bad).toEqual([]);
  }, 400_000);

  it('nothing to stand on: wherever he comes to rest in it, he is on its floor', () => {
    const sim = new Sim(level), { p } = realPlayer(sim), find = findOf(level), stone = level.solids.find((s) => s.tag === 'cave-stone')!.box, stops = capStops(sim, p), bad: string[] = [];
    let [drops, noRoom, moved, touched, jumps] = [0, 0, 0, 0, 0], top: Vec3 = { x: 0, y: -Infinity, z: 0 };
    /** set him there; false: the game put him elsewhere (beside the stone: a start on a slide-off top is no fall) */
    const put = (at: Vec3) => { p.respawn(at, sim.context(emptyInput(), FIXED_DT)); return Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z) <= 0.02; };
    /** … until he rests (0.5 s on his feet, or hanging), and how high that is */
    const rest = (from: Vec3, what: string, input: (i: number) => InputState) => {
      let still = 0;
      for (let i = 0; i < secs(5) && still < REST_TICKS; i++) { sim.step(input(i), FIXED_DT); still = p.body.grounded || p.body.mode === 'ledgeHang' ? still + 1 : 0; }
      if (still < REST_TICKS) bad.push(`${what} from ${text(from)}: not at rest after 5 s, at ${text(p.pos)}`);
      else if (p.pos.y > FLOOR + HIGH) bad.push(`${what} from ${text(from)}: rests ${(p.pos.y - FLOOR).toFixed(2)} m over the floor at ${text(p.pos)}`);
      if (still >= REST_TICKS && p.pos.y > top.y) top = { ...p.pos };
    };
    for (let i = 0; i <= 22; i++) for (let k = 0; k <= 19; k++) {
      const x = (700 + 2 * i) / 10, z = (-712 + 2 * k) / 10;
      if (z > JZ && x < JX) continue; // (the jamb)
      const at = start(sim.physics, x, z, 2);
      if (!at) { noRoom++; continue; }
      drops++;
      if (!put(at)) moved++;
      rest(at, 'let go', emptyInput);
    }
    // THE FIND'S STONE: under the roof there is no fall of 1.2 m onto it (`DROP_FROM`), so he jumps on it from the floor round it, as a player would;
    // over it he lets the stick go, or holds it
    stops();
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const lets of [true, false]) {
      const off = C.find.side / 2 + R + 0.04, at = a || b ? start(sim.physics, find.x + a * off, find.z + b * off, 0.02) : null;
      if (!at) continue;
      put(at);
      for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
      jumps++;
      let over = false, hit = false;
      rest(at, 'a jump onto the stone', (i) => {
        hit ||= stops().some((s) => Math.abs(s.max.y - stone.max.y) < 0.01);
        const d = Math.hypot(find.x - p.pos.x, find.z - p.pos.z);
        over ||= d < 0.35;
        if (i >= secs(1) || (lets && over)) return emptyInput();
        return inp({ yaw: Math.atan2(-a, -b), down: ['forward', ...(i < 20 ? ['jump' as const] : [])], pressed: i === 0 ? ['jump'] : [] });
      });
      if (hit) touched++;
    }
    console.log(`NICHE rests: ${drops} places (${noRoom} more without room for him, ${moved} where the game set him beside the stone), ${jumps} jumps onto the find's stone, ${touched} touched its top; the highest rest ${(top.y - FLOOR).toFixed(2)} m over the floor at ${text(top)}; faults ${bad.length}${bad.length ? `: ${bad.slice(0, 6).join('; ')}` : ''}`);
    expect(drops).toBeGreaterThan(100);
    expect(touched, 'nobody touched the stone: it is not tested').toBeGreaterThan(0);
    expect(bad.slice(0, 20)).toEqual([]);
  }, 300_000);

  it('the corner and the foot of the rock hold nobody: let go there, sprinting, striking or charging', () => {
    const sim = new Sim(level), { p } = realPlayer(sim), faults: string[] = [], why = new Map<string, number>();
    // x0, z0, x1, z1: the jamb's corner; the rock's foot in the east; the rock's foot in the north
    const lines = [[JX, JZ, JX, JZ], [74, -71, 74.6, -67.6], [71.6, -68, 74.4, -67.4]] as const;
    const near = (x: number, z: number) => lines.some(([x0, z0, x1, z1]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) <= 1.2 + 1e-6);
    // (THE HEADINGS BY TURNS, for the time: `n` of the eight at one place and height, the others at its neighbours. The long form takes all)
    const ways = [['still', 1], ['sprinting', 4], ['striking', 4], ['a charge', 2]] as const, all = longForm();
    let back = '';
    sim.events.on('playerReturned', (e) => { back ||= e.reason; });
    let [places, starts, lower, moved, drops, ticks, longest] = [0, 0, 0, 0, 0, 0, 0];

    const drop = (at: Vec3, way: (typeof ways)[number][0], yaw: number) => {
      sim.step(emptyInput(), FIXED_DT); // (the last try's keys are up)
      p.respawn(at, sim.context(emptyInput(), FIXED_DT));
      if (Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z) > 0.02) { moved++; return; } // (over the find's stone: a placement, no fall)
      drops++;
      back = '';
      let [wedged, worst, still] = [0, 0, 0], mark = { ...p.pos };
      for (let i = 0; i < secs(4); i++, ticks++) {
        const push = way !== 'still' && i < secs(2), beat = i % secs(0.3), hold = secs(0.4);
        sim.step(!push ? emptyInput() : way === 'sprinting' ? inp({ yaw, down: ['forward', 'sprint'] })
          : way === 'striking' ? inp({ yaw, down: ['forward'], pressed: beat === 0 ? ['attack'] : [], released: beat === 1 ? ['attack'] : [] })
          : inp({ yaw, down: ['forward', ...(i < hold ? ['attack' as const] : [])], pressed: i === 0 ? ['attack'] : [], released: i === hold ? ['attack'] : [], held: i < hold ? { attack: i * FIXED_DT } : {} }), FIXED_DT);
        // (off his feet, in whatever state, and yet not moving 3 cm)
        if (!p.body.grounded && Math.hypot(p.pos.x - mark.x, p.pos.y - mark.y, p.pos.z - mark.z) < 0.03) worst = Math.max(worst, ++wedged);
        else (wedged = 0), (mark = { ...p.pos });
        still = p.body.grounded ? still + 1 : 0;
        if (back || (!push && still >= REST_TICKS) || (still > 0 && p.pos.x < X0 - 1)) break; // (put back; at rest; or out through the mouth)
      }
      longest = Math.max(longest, worst);
      const out = p.pos.x < X0 || p.pos.x > X1 || p.pos.z < Z0 || p.pos.z > Z1;
      const bad = back ? `put back (${back})` : worst >= secs(0.5) ? 'held in the air' : !still || (!out && still < REST_TICKS) ? 'not on his feet' : !out && p.pos.y > FLOOR + HIGH ? 'on his feet over the floor' : '';
      if (!bad) return;
      why.set(`${way}: ${bad}`, (why.get(`${way}: ${bad}`) ?? 0) + 1);
      faults.push(`${way} ${((yaw * 180) / Math.PI).toFixed(0)}° from ${text(at)}: ${bad}, ${(worst * FIXED_DT).toFixed(1)} s without moving, at last at ${text(p.pos)}, ${p.body.mode}`);
    };
    for (let i = 0; i <= 29; i++) for (let k = 0; k <= 30; k++) {
      const x = (700 + 2 * i) / 10, z = (-722 + 2 * k) / 10, done: number[] = [];
      if (!near(x, z)) continue;
      for (const [j, up] of [0.3, 0.8, 1.4].entries()) {
        const at = start(sim.physics, x, z, up);
        if (!at) continue;
        if (at.y < FLOOR + up - 1e-6) lower++;
        if (done.some((y) => Math.abs(y - at.y) < 0.01)) continue; // (0.8 and 1.4 m are the same place under the roof)
        done.push(at.y);
        starts++;
        for (const [way, some] of ways) for (let q = 0, n = all ? 8 : some; q < n; q++) drop(at, way, (((i + k + j + (q * 8) / n) % 8) * Math.PI) / 4);
      }
      if (done.length) places++;
    }
    console.log(`NICHE the corner: ${places} places, ${starts} starts (${lower} of the heights asked for lowered to the roof), ${drops} tries (${all ? 'all eight headings' : `headings by turns: ${ways.map(([w, n]) => `${w} ${n}`).join(', ')} of 8`}; ${moved} set aside by the game), ${(ticks * FIXED_DT / 60).toFixed(0)} min of play; the longest in the air without moving ${(longest * FIXED_DT).toFixed(2)} s; faults ${faults.length}${faults.length ? ` (${[...why].map(([w, n]) => `${w} ×${n}`).join(', ')}): ${faults.slice(0, 5).join('; ')}` : ''}`);
    expect(drops).toBeGreaterThan(1000);
    expect(faults.slice(0, 20)).toEqual([]);
  }, longForm() ? 1_800_000 : 360_000);

  describe('from the fire to the find and out again', () => {
    const ARCHER = 2509, BANDITS = [2507, 2508], RUNS = 20, OUT: P2 = [62, -69], find = findOf(level);
    const path = level.paths!.find((q) => q.id === 'sakura-cave-way')!, trail = path.points.map((q): P2 => [q.x, q.z]);
    /** the trail's last 5 m, every 0.1 m or so */
    const end: P2[] = [];
    for (let i = trail.length - 1, left = 5; i > 0 && left > 0; i--) {
      const [a, b] = [trail[i], trail[i - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = 0; s <= Math.min(l, left); s += 0.1) end.push([a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l]);
      left -= l;
    }
    const offEnd = (q: Vec3) => Math.min(...end.map(([x, z]) => Math.hypot(q.x - x, q.z - z)));
    const inCave = (q: Vec3) => q.x > X0 && q.x < X1 && q.z > Z0 && q.z < Z1 && q.y < ROOF;

    /** One run, she always in it and roused, the bandits if `chased`. Unchased he is healed at every step: her arrows are counted, and no run ends
     *  before the find. Chased, he has the hearts the game starts him with. */
    const run = (n: number, chased: boolean) => {
      const rng = new Rng(6001 + n), sim = new Sim(level), [fx, fz] = S.camps.hollow.fire!, ids = [ARCHER, ...(chased ? BANDITS : [])];
      let at: Vec3 = { x: fx, y: sim.physics.terrainHeight(fx, fz), z: fz };
      for (let tries = 0; tries < 50; tries++) {
        const a = rng.range(0, Math.PI * 2), r = rng.range(0, 1), x = fx + Math.sin(a) * r, z = fz + Math.cos(a) * r, y = under(sim.physics, x, z) + 0.02;
        if (sim.physics.isFree(body({ x, y, z }))) { at = { x, y, z }; break; }
      }
      const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: Math.PI / 2 } }) as unknown as Held;
      components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));
      const foes = ids.map((id) => sim.actors.find((a) => a.id === id) as Foe), [she, ...men] = foes, post = { ...she.pos };
      const hits = { way: 0, mouth: 0, find: 0 };
      let [draws, cuts, strayed, nearest, waiting, entered] = [0, 0, 0, Infinity, false, ''];
      // (an arrow that meets him in the mercy after a wound is a `deflect`: it found him all the same)
      const met = (e: { attackerId: number; targetId: number }) => {
        if (e.targetId !== p.id) return;
        if (e.attackerId !== ARCHER) { cuts++; return; }
        hits[waiting || reaches(find, p.pos) ? 'find' : inCave(p.pos) || Math.hypot(p.pos.x - 70.4, p.pos.z + 70) < 1.5 ? 'mouth' : 'way']++;
      };
      sim.events.on('hit', met);
      sim.events.on('deflect', met);
      sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === ARCHER) draws++; });
      const step = (i: InputState) => {
        if (!chased) p.health.hp = p.health.max;
        sim.step(i, FIXED_DT);
        strayed = Math.max(strayed, Math.hypot(she.pos.x - post.x, she.pos.z - post.z));
        for (const m of men) {
          const d = offEnd(m.pos);
          nearest = Math.min(nearest, d);
          if (!entered && (d < path.width / 2 + R || inCave(m.pos))) entered = `${m.id} at ${text(m.pos)}, ${sim.time.toFixed(1)} s`;
        }
      };
      /** along the line until `done`: '', or what went wrong */
      const go = (line: readonly P2[], walks: boolean, done: () => boolean, what: string): string => {
        for (let i = 0, k = 0; i < secs(30); i++) {
          if (!p.alive()) return `killed on the way ${what} at ${text(p.pos)}`;
          if (done()) return '';
          while (k < line.length - 1 && Math.hypot(line[k][0] - p.pos.x, line[k][1] - p.pos.z) < 0.6) k++;
          step(inp({ yaw: Math.atan2(line[k][0] - p.pos.x, line[k][1] - p.pos.z), down: ['forward'], ...(walks ? { move: { x: 0, y: 0.45 } } : {}) })); // (the stick half way: MOVE.walkSpeed)
        }
        return `not ${what} in 30 s: ${text(p.pos)}`;
      };
      step(emptyInput());
      for (const f of foes) f.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
      let bad = go([...trail, [72, -69.7], [72.7, -68.8]], false, () => reaches(find, p.pos), 'in');
      const took = !bad;
      if (took) {
        // (he takes it, 0.5 s, and waits 3 s more. Nothing here gives him the find itself: `src/game/finds.ts` is not in this tree)
        waiting = true;
        for (let i = 0; i < secs(3.5) && p.alive(); i++) step(emptyInput());
        waiting = false;
        bad = p.alive() ? go([[71.9, -69.8], ...[...trail].reverse().filter(([x]) => x > OUT[0] + 1), OUT], true, () => Math.hypot(p.pos.x - OUT[0], p.pos.z - OUT[1]) < 0.6, 'out') : `killed at the find ${text(p.pos)}`;
      }
      return { took, bad: bad && `run ${n}: ${bad}`, hits, draws, cuts, strayed, nearest, entered: entered && `run ${n}: ${entered}`, hp: p.health.hp };
    };
    const rows = (name: string, chased: boolean) => {
      const r = Array.from({ length: RUNS }, (_, n) => run(n, chased)), sum = (f: (q: (typeof r)[number]) => number) => r.reduce((a, q) => a + f(q), 0);
      const bad = r.map((q) => q.bad).filter(Boolean), entered = r.map((q) => q.entered).filter(Boolean), atFind = sum((q) => q.hits.find), draws = sum((q) => q.draws);
      console.log(`NICHE ${name}: at the find ${r.filter((q) => q.took).length}/${RUNS}, out again ${RUNS - bad.length}/${RUNS}; her ${draws} draws met him ${sum((q) => q.hits.way)} times on the way, ${sum((q) => q.hits.mouth)} in the mouth, ${atFind} at the find; she strayed ${Math.max(...r.map((q) => q.strayed)).toFixed(1)} m from her post`
        + (chased ? `; the bandits' blows ${sum((q) => q.cuts)}, his fewest hearts left ${Math.min(...r.map((q) => q.hp))}; in the last 5 m in ${entered.length} runs, the nearest ${Math.min(...r.map((q) => q.nearest)).toFixed(1)} m off its line${entered.length ? `: ${entered.slice(0, 4).join('; ')}` : ''}` : '') + (bad.length ? `; ${bad.slice(0, 6).join('; ')}` : ''));
      return { bad, entered, atFind, draws };
    };

    it('the archer alone: she never hits him at the find, and he gets in and out', () => {
      const r = rows('the archer alone', false);
      expect(r.draws, 'she never drew: nothing is tested').toBeGreaterThan(0);
      expect(r.atFind, 'her arrows at the find').toBe(0);
      expect(r.bad).toEqual([]);
    }, 600_000);

    // WAITS FOR THE BANDITS' CODER: they do not read `EnemySpawn.guardBox` yet, so today they follow him in and this row fails. BOXES=1 runs it;
    // once their change is on main, take the `runIf` away.
    it.runIf(env.BOXES === '1')('chased in by both bandits: neither comes into the last 5 m of the trail, and he gets out in all 20 runs', () => {
      const r = rows('chased in', true);
      expect(r.entered).toEqual([]);
      expect(r.bad).toEqual([]);
      expect(r.atFind, 'her arrows at the find').toBe(0);
    }, 900_000);
  });
});
