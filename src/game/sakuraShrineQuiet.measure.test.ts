// THE QUIET OF THE FORT SHRINE behind the sakura maze's toll gate, in two counts the Mechanics Lead asks for before the maze goes to main. Two of the
// Bandit King's people have a clear line to a player there: the archer 113 on the north-east tower and the bandit 116 at the cook fire.
//   1. unalerted: he comes from the open gate and stays a minute: is anybody alerted, does anybody come?
//   2. alerted: he wakes 113, in half the runs 116 too, and rests at the shrine: does she draw at him there, does anyone woken come?
//   3. the control: near 113 and outside every no-draw zone she does draw. If she does not, rows 1 and 2 show nothing.
// The real enemies and the real player on seed 1, the gate open and its three keepers gone. One summary line a row, `QUIET …`, and up to three runs.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Action, Actor, Awareness, EnemySpawn, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { clamp, dist3, Rng, yawOf, type Box3, type Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { ARCHER_AI, ArcherActor } from '../mechanics/archer';
import { KING_AI } from '../mechanics/bandit/king';
import { inp } from '../mechanics/player/testkit';
import { denseDepth } from '../mechanics/shared/growth';
import { chestOf } from '../mechanics/shared/targeting';
import { ARCHER, BANDIT_KING, COMBAT, NINJA } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), T = { timeout: 3_600_000 };
/** the archer on the north-east tower, the archer on the gatehouse, the bandit at the fire */
const TOWER = 113, GATEHOUSE = 115, BANDIT = 116, NAMED = [TOWER, GATEHOUSE, BANDIT];
/** half his width, his height, a step (the body starts above it, or the next tread would be in the way) */
const R = 0.35, TALL = 1.7, STEP = 0.45;

const ROW = {
  /** m: who is there at all; the Mechanics Lead's bar round the shrine; how near the shrine he stops, and how far out his places are chosen */
  round: 60, quiet: 15, stop: 1.5, spread: 1.25,
  /** m nearer than his own post before somebody posted inside the bar has "come": 115 stands about 14 m from the shrine by her post */
  moved: 1,
  /** s of each stay, and the longest any one walk may take */
  unalerted: 60, alerted: 30, control: 30, walk: 25,
  /** he starts on the maze's side, goes through the gate, and turns the corner of its masonry here */
  gate: { from: [35.5, -145], corner: [29.4, -145] },
  /** where he may throw at 113 from: the ground between the King's court and the bridge, then the deck, by x; z either side of its middle */
  wake: { court: 18, deck: 28, z: [-145, -145.8, -144.2], step: 0.5, most: 5 },
  /** throws from one place, s until a throw has landed or missed, s he waits for a line to her, m kept beyond the King's reach at 116 */
  throws: { tries: 4, lands: 1.5, line: 3, beyond: 0.5 },
  /** m in plan from 113; how many places, how far apart; metres of her range left over */
  near: { want: 12, places: 3, apart: 3, spare: 0.5 },
} as const;
const GAITS = ['walk', 'run', 'sprint'] as const;
type Gait = (typeof GAITS)[number];
const RANK: Record<Awareness, number> = { unaware: 0, suspicious: 1, searching: 2, alert: 3 };

type XZ = { x: number; z: number };
/** what is read of an enemy beyond `Actor`. (The King's `debug` has no meter, and his is never asked for) */
type Foe = Actor & { notice(c: unknown, at: Vec3, why: string): void; debug(): { meter?: number } };

const flat = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const where = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const least = (v: readonly number[]) => v.reduce((a, b) => Math.min(a, b), Infinity);
const most = (v: readonly number[]) => v.reduce((a, b) => Math.max(a, b), 0);
const some = (list: readonly string[], n = 6) => (list.length ? `${list.length}: ${list.slice(0, n).join('; ')}` : 'none');
const m1 = (d: number) => (d === Infinity ? 'nowhere' : `${d.toFixed(1)} m`);
const cls = (e: EnemySpawn) => e.boss ?? e.class ?? (e.kind === 'shogun' ? 'shogun' : 'blade');
const bodyAt = (p: Vec3, h = TALL, from = 0): Box3 => ({ min: { x: p.x - R, y: p.y + from, z: p.z - R }, max: { x: p.x + R, y: p.y + h, z: p.z + R } });
const yawTo = (a: XZ, b: XZ) => Math.atan2(b.x - a.x, b.z - a.z);
const inPlan = (b: Box3, p: XZ) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
/** where on somebody to look or aim: his chest and his head, by height over his feet */
const LINES = [TALL * 0.6, TALL - 0.15];

describe.skipIf(!env.MEASURE)('the Fort shrine behind the sakura maze’s gate: is it quiet?', () => {
  let level: Level, c: Vec3, company: EnemySpawn[], king: EnemySpawn, stands: Vec3[], start: Vec3;
  const spawnOf = (id: number) => company.find((e) => e.id === id)!;
  const nameOf = (id: number) => { const e = company.find((q) => q.id === id); return e ? `${id} ${cls(e)}` : `${id}`; };
  const actorOf = (sim: Sim, id: number) => sim.actors.find((a) => a.id === id) as unknown as Foe;

  /** The level as main.ts wires its gates, all barred gates lifted: nobody is in the sim yet when `restore` asks who holds them. */
  const openWorld = (): Sim => {
    const sim = new Sim(level), barred = new BarredGates(sim, { opened: [] }), seals = new GateController(sim, { swing: true, extraSolids: () => barred.solids() });
    barred.composeWith(() => seals.refresh());
    barred.restore();
    expect(barred.isOpen(S.gateId), 'the toll gate is open').toBe(true);
    return sim;
  };
  /** on the highest floor at or under `y` a body can stand on with its whole height free; null where there is none */
  const floorAt = (ph: PhysicsWorld, x: number, z: number, y: number): Vec3 | null => {
    const g = ph.groundHeight(x, z, y), q = { x, y: g.y, z };
    return !g.solid?.slideTop && ph.isFree(bodyAt(q, TALL, STEP)) ? q : null;
  };

  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
    c = level.checkpoints.find((q) => q.shrine && q.name === 'Fort shrine')!.pos;
    // (the gate opens when its keepers have fallen: with it open they are not there)
    const gone = level.barredGates!.find((g) => g.id === S.gateId)!.only!;
    company = level.spawns.enemies.filter((e) => !gone.includes(e.id) && flat(e.pos, c) <= ROW.round);
    king = company.find((e) => e.boss === 'banditKing')!;
    for (const id of NAMED) expect(company.some((e) => e.id === id), `${id} is within ${ROW.round} m`).toBe(true);
    expect(king, 'the King is there').toBeDefined();
    // (his places round the shrine: scattered over the whole round, no two runs at one place while there is room)
    const ph = openWorld().physics, [x0, z0] = ROW.gate.from;
    start = { x: x0, y: ph.terrainHeight(x0, z0), z: z0 };
    stands = [];
    for (let i = 0; i < 400 && stands.length < RUNS; i++) {
      const r = ROW.spread * Math.sqrt((i * Math.SQRT2 + 0.05) % 1), a = i * 2.39996323, q = floorAt(ph, c.x + Math.sin(a) * r, c.z + Math.cos(a) * r, c.y + 1);
      if (q && Math.abs(q.y - c.y) <= 1 && stands.every((p) => flat(p, q) > 0.12)) stands.push(q);
    }
    expect(stands.length, 'places to stand by the shrine').toBeGreaterThanOrEqual(Math.min(RUNS, 10));
  }, 600_000);

  // ---------------------------------------------------------------- one run: the sim, the player, everybody at his post, and what is seen of them
  interface Alarm { id: number; t: number; reason: string; at: Vec3 }
  interface Draw { id: number; t: number; at: Vec3; off: number; resting: boolean; answer: boolean }
  const begin = (at: Vec3, yaw: number) => {
    const sim = openWorld();
    const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { ...at, y: at.y + 0.01 }, playerYaw: yaw } });
    components.spawnSome(sim, level, company);
    const men = sim.actors.filter((a) => a !== p), posts = new Map(company.map((e) => [e.id, flat(e.pos, c)]));
    const byId = () => new Map<number, number>();
    /** by id: the highest rank and the fullest meter, seconds alert, the nearest to the shrine and to him; whoever came, with his nearest */
    const seen = { rank: new Map<number, Awareness>(), meter: byId(), alertFor: byId(), near: byId(), toHim: byId(), came: byId() };
    const alarms: Alarm[] = [], draws: Draw[] = [], loosed = new Map<number, number>(), answers = new Map<number, number>();
    const state = { resting: false, hearts: 0, king: false, yaw };
    sim.events.on('awareness', (e) => { if (e.level === 'alert') alarms.push({ id: e.enemyId, t: sim.time, reason: e.reason ?? 'no reason given', at: { ...p.pos } }); });
    sim.events.on('bossEngaged', () => { state.king = true; });
    sim.events.on('playerDamaged', (e) => { state.hearts += e.amount; });
    sim.events.on('throw', (e) => { if (e.kind === 'arrow') loosed.set(e.ownerId, (loosed.get(e.ownerId) ?? 0) + 1); });
    sim.events.on('enemyTelegraph', (e) => {
      const a = men.find((q) => q.id === e.enemyId);
      if (e.kind !== 'shoot' || !(a instanceof ArcherActor)) return;
      // (an archer he has just hurt may answer once even in a zone, archer.ts `zoneAllows`: she has counted it before she tells of the draw)
      const answered = a.zoneStats.answers;
      draws.push({ id: a.id, t: sim.time, at: { ...p.pos }, off: flat(p.pos, c), resting: state.resting, answer: answered > (answers.get(a.id) ?? 0) });
      answers.set(a.id, answered);
    });
    const step = (input: InputState) => {
      sim.step(input, FIXED_DT);
      for (const a of men) {
        if (!a.alive()) continue;
        const how = a.awareness(), d = flat(a.pos, c), post = posts.get(a.id) ?? Infinity;
        if (RANK[how] > RANK[seen.rank.get(a.id) ?? 'unaware']) seen.rank.set(a.id, how);
        if (NAMED.includes(a.id)) seen.meter.set(a.id, Math.max(seen.meter.get(a.id) ?? 0, (a as unknown as Foe).debug().meter ?? 0));
        if (how === 'alert') seen.alertFor.set(a.id, (seen.alertFor.get(a.id) ?? 0) + FIXED_DT);
        // (in row 2 only the rest at the shrine counts; row 1 has him resting from the first step)
        if (!state.resting) continue;
        seen.near.set(a.id, Math.min(seen.near.get(a.id) ?? Infinity, d));
        seen.toHim.set(a.id, Math.min(seen.toHim.get(a.id) ?? Infinity, flat(a.pos, p.pos)));
        if (d <= ROW.quiet && (post > ROW.quiet || d < post - ROW.moved)) seen.came.set(a.id, Math.min(seen.came.get(a.id) ?? Infinity, d));
      }
    };
    const pace = (gait: Gait, to: number): InputState => {
      if (gait === 'walk') return inp({ move: { x: 0, y: 0.45 }, yaw: to }); // (the stick half way)
      return gait === 'run' ? inp({ down: ['forward'], yaw: to }) : inp({ down: ['forward', 'sprint'], held: { sprint: 1 }, yaw: to });
    };
    /** On foot to `to`; the last steps at a walk where he is to stop, or he slides past the place. False: he did not get there in time. */
    const go = (to: XZ, gait: Gait, stops: boolean): boolean => {
      const by = stops ? 0.12 : gait === 'walk' ? 0.3 : 0.7;
      for (let i = 0; i < ROW.walk / FIXED_DT && p.alive(); i++) {
        const d = flat(p.pos, to);
        if (d <= by) return true;
        state.yaw = yawTo(p.pos, to);
        step(pace(stops && d < 2.5 ? 'walk' : gait, state.yaw));
      }
      return false;
    };
    /** He stands still, and every few seconds he looks somewhere else. */
    const stay = (secs: number, rng: Rng) => {
      let goal = state.yaw, next = rng.range(2, 5);
      for (let t = 0; t < secs && p.alive(); t += FIXED_DT) {
        if (t >= next) (goal = rng.range(-Math.PI, Math.PI)), (next = t + rng.range(4, 9));
        state.yaw += clamp(goal - state.yaw, -2 * FIXED_DT, 2 * FIXED_DT);
        step(inp({ yaw: state.yaw }));
      }
    };
    return { sim, p, seen, alarms, draws, loosed, state, step, go, stay, foe: (id: number) => actorOf(sim, id) };
  };
  type Run = ReturnType<typeof begin>;
  /** what is kept of a run once it is over: its sim, with the whole level's physics, is let go */
  type Told = Pick<Run, 'alarms' | 'seen' | 'draws' | 'loosed' | 'state'> & { alive: boolean };

  /** in at the gate, a little to one side or the other of its middle */
  const atGate = (rng: Rng): Vec3 => {
    // (put down a little over the ground, which is not quite level there)
    return { x: start.x, y: start.y + 0.1, z: start.z + rng.range(-0.4, 0.4) };
  };
  const corner: XZ = { x: ROW.gate.corner[0], z: ROW.gate.corner[1] };
  const stopped = (r: Run, what: string, arrived: boolean, faults: string[]) => {
    const d = flat(r.p.pos, c);
    if (!arrived || d > ROW.stop) faults.push(`${what}: he ${arrived ? 'stops' : 'does not get to his place, he is'} ${d.toFixed(2)} m from the shrine, at ${where(r.p.pos)}`);
  };

  // ---------------------------------------------------------------- 1
  it('1: unalerted, he comes from the gate and stays a minute', T, () => {
    const runs: { text: string; level: Map<number, Awareness>; meter: Map<number, number>; near: [number, number]; toHim: [number, number] }[] = [];
    const alerted: string[] = [], came: string[] = [], faults: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const rng = new Rng(7001 + n), gait = GAITS[n % GAITS.length], stand = stands[n % stands.length], r = begin(atGate(rng), -Math.PI / 2), what = `run ${n + 1} (${gait})`;
      r.state.resting = true; // (nobody may come while he is on his way either)
      const arrived = r.go(corner, gait, false) && r.go(stand, gait, true);
      r.stay(0.5, rng);
      stopped(r, what, arrived, faults);
      const at = { ...r.p.pos };
      r.stay(ROW.unalerted, rng);
      if (!r.p.alive()) faults.push(`${what}: he falls`);
      alerted.push(...r.alarms.map((a) => `${what}: ${nameOf(a.id)} after ${a.t.toFixed(1)} s by ${a.reason}, him at ${where(a.at)}`));
      came.push(...[...r.seen.came].map(([id, d]) => `${what}: ${nameOf(id)} to ${d.toFixed(1)} m`));
      const nearest = (q: Map<number, number>) => [...q].reduce<[number, number]>((a, b) => (b[1] < a[1] ? b : a), [0, Infinity]), near = nearest(r.seen.near), toHim = nearest(r.seen.toHim);
      const levels = NAMED.map((id) => `${id} ${r.seen.rank.get(id) ?? 'unaware'}, meter ${(r.seen.meter.get(id) ?? 0).toFixed(2)}`).join('; ');
      const text = [`${what}, he stands at ${where(at)}, ${flat(at, c).toFixed(2)} m from it: ${levels}`,
        `nearest to the shrine ${nameOf(near[0])} ${m1(near[1])}, to him ${nameOf(toHim[0])} ${m1(toHim[1])}`].join('; ');
      runs.push({ text, level: r.seen.rank, meter: r.seen.meter, near, toHim });
    }
    for (const q of runs.slice(0, 3)) console.log(`quiet 1 ${q.text}`);
    const highest = (id: number) => runs.map((q) => q.level.get(id) ?? 'unaware').reduce<Awareness>((a, b) => (RANK[b] > RANK[a] ? b : a), 'unaware');
    const closest = (k: 'near' | 'toHim') => { const q = runs.map((l) => l[k]).reduce((a, b) => (b[1] < a[1] ? b : a)); return `${nameOf(q[0])} ${m1(q[1])}`; };
    const highs = NAMED.map((id) => `${nameOf(id)} ${highest(id)} (meter ${most(runs.map((q) => q.meter.get(id) ?? 0)).toFixed(2)} of 1)`);
    console.log([
      `QUIET 1 unalerted | ${runs.length} stands of ${ROW.unalerted} s, ${company.length} enemies within ${ROW.round} m`,
      `highest: ${highs.join(', ')}`,
      `nearest to the shrine ${closest('near')}, to him ${closest('toHim')} (by her post ${GATEHOUSE} stands ${m1(flat(spawnOf(GATEHOUSE).pos, c))} from the shrine)`,
      `alerted ${some(alerted)}`, `came within ${ROW.quiet} m ${some(came)}`, `faults ${some(faults)}`,
    ].join(' | '));
    expect.soft(faults, 'the runs are what they say').toEqual([]);
    expect.soft(alerted, 'alerted').toEqual([]);
    expect.soft(came, `came within ${ROW.quiet} m of the shrine`).toEqual([]);
  });

  // ---------------------------------------------------------------- waking them
  /** his input with the crosshair on `q` */
  const aim = (p: Actor, q: Vec3, pressed: Action[] = []): InputState => {
    const f = chestOf(p), l = dist3(q, f) || 1, u = { x: (q.x - f.x) / l, y: (q.y - f.y) / l, z: (q.z - f.z) / l }, i = inp({ pressed, yaw: yawOf(u) });
    i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 };
    i.aimDir = u;
    i.cameraPitch = Math.asin(clamp(u.y, -1, 1));
    return i;
  };
  /** Where on a body to aim from there: the first of nine points in the open (null: none). Past the auto range nothing corrects the shuriken's fall,
   *  so he aims over the point by it. */
  const markOn = (ph: PhysicsWorld, from: Vec3, b: Box3): Vec3 | null => {
    const mid = { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 }, h = b.max.y - b.min.y, far = Math.max(flat(from, mid), 0.01), sx = (mid.z - from.z) / far, sz = -(mid.x - from.x) / far;
    const q = [0.6, 0.9, 0.2].flatMap((k) => [0, 0.25, -0.25].map((s) => ({ x: mid.x + sx * s, y: b.min.y + h * k, z: mid.z + sz * s }))).find((g) => ph.lineOfSight(from, g));
    if (!q) return null;
    const t = dist3(from, q) / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime;
    return { ...q, y: q.y + (dist3(from, q) > COMBAT.throwAutoRange && t > 0 ? (COMBAT.shurikenGravity * t * t) / 2 : 0) };
  };
  /** Shurikens at somebody until he is alert, one at a time: the first does double harm to one who is unaware, and a second already in the air would kill
   *  the archer. How many it took; 0: he is not alert, or was already. */
  const wakeByThrow = (r: Run, who: Foe): number => {
    const { tries, lands, line } = ROW.throws, awake = () => who.awareness() === 'alert';
    for (let n = 1; n <= tries && !awake() && r.p.alive(); n++) {
      let mark: Vec3 | null = null;
      for (let t = 0; t < line && !mark && !awake(); t += FIXED_DT) {
        mark = r.p.hud().shuriken > 0 ? markOn(r.sim.physics, chestOf(r.p), who.bounds()) : null;
        r.step(aim(r.p, mark ?? chestOf(who), mark ? ['throw'] : []));
      }
      if (!mark) return 0;
      for (let t = 0; t < lands; t += FIXED_DT) {
        if (awake()) return n;
        r.step(aim(r.p, chestOf(who)));
      }
    }
    return 0;
  };
  /** Wakes him from the first of these places that serves. Where no throw does it, he is told as by a hit, and the run says so. */
  const wake = (r: Run, id: number, places: readonly XZ[], gait: Gait): string => {
    const who = r.foe(id);
    for (const q of places) {
      if (who.awareness() === 'alert') break;
      r.go(q, gait, true);
      const n = wakeByThrow(r, who);
      if (n) return `by shuriken ${n} from ${where(r.p.pos)}`;
    }
    if (who.awareness() === 'alert') return `by ${r.alarms.find((a) => a.id === id)?.reason ?? 'nobody knows what'} before he threw`;
    if (!who.alive()) return 'NOT AT ALL: killed';
    who.notice(r.sim.context(emptyInput(), FIXED_DT), { ...r.p.pos }, 'hit');
    return `TOLD, no throw reached her or him, at ${where(r.p.pos)}`;
  };
  /** The places he may throw from. At 113: outside the King's court, for inside it he wakes the King, on the ground before the gatehouse if she can be
   *  hit from any of it, else from the bridge, its far end first. At 116: beyond the metres within which a shout of 116's brings the King. */
  const throwPlaces = () => {
    const r = begin(start, -Math.PI / 2), ph = r.sim.physics;
    r.step(emptyInput());
    const court = level.forts.find((f) => f.bossSpawnId === king.id)!.courtyard, { wake: W, throws } = ROW, chest = chestOf(r.p).y - r.p.pos.y;
    const from = (x0: number, x1: number, id: number, ok: (q: Vec3) => boolean): Vec3[] => {
      const out: Vec3[] = [], b = r.foe(id).bounds();
      for (let x = x0; x <= x1 + 1e-6; x += W.step) for (const z of W.z) {
        const q = floorAt(ph, x, z, c.y + 2);
        if (q && ok(q) && markOn(ph, { ...q, y: q.y + chest }, b)) { out.push(q); break; }
      }
      return out;
    };
    const edge = from(court.max.x + R + 0.1, W.court, TOWER, () => true), deck = from(W.court + W.step, W.deck, TOWER, () => true);
    const bank = from(W.deck - 2, c.x + 1, BANDIT, (q) => flat(q, king.pos) > BANDIT_KING.leash + throws.beyond);
    return { edge: edge.slice(0, W.most), deck: deck.slice(0, W.most), last: deck.slice(-1), bank: bank.slice(0, 1) };
  };

  // ---------------------------------------------------------------- 2
  it('2: alerted, he wakes 113, and 116 in every other run, then rests at the shrine', T, () => {
    const places = throwPlaces(), first = places.edge.length ? places.edge : places.deck, spot = places.edge.length ? 'the edge of the King’s court' : 'the bridge’s far end';
    const runs: { both: boolean; how: Map<number, string>; r: Told; refused: number }[] = [], faults: string[] = [], began: string[] = [], answered: string[] = [], came: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const rng = new Rng(8001 + n), both = n % 2 === 1, stand = stands[n % stands.length], r = begin(atGate(rng), -Math.PI / 2);
      const how = new Map<number, string>(), what = `run ${n + 1}${both ? ', both' : ''}`;
      // (he walks as far as the place he throws from: a sprint over the deck is heard by the archer on the gatehouse)
      if (!r.go(corner, 'walk', false)) faults.push(`${what}: he does not get through the gate`);
      how.set(TOWER, wake(r, TOWER, [...(first.length ? [first[n % first.length]] : []), ...places.last], 'walk'));
      if (both) how.set(BANDIT, wake(r, BANDIT, places.bank.length ? places.bank : [corner], 'run'));
      const arrived = (r.p.pos.x > corner.x || r.go(corner, 'run', false)) && r.go(stand, 'run', true);
      if (r.p.alive()) stopped(r, what, arrived, faults);
      else faults.push(`${what}: he falls on his way to the shrine`);
      const since = r.sim.time;
      r.state.resting = true;
      r.stay(ROW.alerted, rng);
      const her = r.foe(TOWER), refused = her instanceof ArcherActor ? her.zoneStats.refused : 0, woken = new Set(r.alarms.map((a) => a.id));
      const woke = (id: number) => r.alarms.find((a) => a.id === id)?.t ?? Infinity;
      for (const id of how.keys()) if (!woken.has(id)) faults.push(`${what}: ${nameOf(id)} is never alerted`);
      const tell = (d: Draw) => [`${nameOf(d.id)} ${(d.t - woke(d.id)).toFixed(1)} s after her alarm`, `him at ${where(d.at)}`, `${d.off.toFixed(1)} m from it`,
        ...(d.resting ? ['at rest'] : []), ...(d.answer ? ['an ANSWER to his hit'] : [])].join(', ');
      for (const d of r.draws) if (d.id === TOWER && d.off <= ROW.quiet) (d.answer ? answered : began).push(`${what}: ${tell(d)}`);
      for (const [id, d] of r.seen.came) if (woken.has(id)) came.push(`${what}: ${nameOf(id)} to ${d.toFixed(1)} m`);
      const each = [...woken].map((id) => {
        const why = r.alarms.find((a) => a.id === id)!.reason, secs = (r.seen.alertFor.get(id) ?? 0).toFixed(1);
        return `${nameOf(id)} (${why}) for ${secs} s, nearest ${m1(r.seen.near.get(id) ?? Infinity)}`;
      });
      // (every run is printed: the order asks for who, how long and from where run by run)
      console.log([
        `quiet 2 ${what}: ${[...how].map(([id, q]) => `${id} woken ${q}`).join(', ')}`,
        `alerted ${each.join(', ') || 'nobody'}${r.state.king ? ', THE KING IS IN HIS FIGHT' : ''}`,
        `rests from ${since.toFixed(1)} s at ${where(r.p.pos)}`, `draws ${some(r.draws.map(tell), 12)}`,
        `arrows loosed ${[...r.loosed].map(([id, q]) => `${id}: ${q}`).join(', ') || 'none'}`, `hearts lost ${r.state.hearts}${r.p.alive() ? '' : ', HE FALLS'}`,
      ].join(' | '));
      runs.push({ both, how, r: { alarms: r.alarms, seen: r.seen, draws: r.draws, loosed: r.loosed, state: r.state, alive: r.p.alive() }, refused });
    }
    /** what one of them did in the runs that were to wake him or her */
    const apart = (id: number, l: typeof runs): string => {
      const alarmed = l.filter((q) => q.r.alarms.some((a) => a.id === id)), told = l.filter((q) => q.how.get(id)?.startsWith('TOLD')).length;
      const secs = alarmed.map((q) => q.r.seen.alertFor.get(id) ?? 0), mean = alarmed.length ? sum(secs) / secs.length : 0;
      const mine = l.flatMap((q) => q.r.draws.filter((d) => d.id === id)), within = mine.filter((d) => d.off <= ROW.quiet);
      const text = [`${nameOf(id)}: alerted in ${alarmed.length} of ${l.length} (${told} only told), for ${mean.toFixed(1)} s on average`,
        `nearest to the shrine ${m1(least(l.map((q) => q.r.seen.near.get(id) ?? Infinity)))}`, `came in ${l.filter((q) => q.r.seen.came.has(id)).length}`];
      if (id === TOWER) text.push(`draws ${mine.length}, within ${ROW.quiet} m ${within.length} (${within.filter((d) => d.answer).length} of them answers to his hit)`,
        `at him at rest ${mine.filter((d) => d.resting).length}`, `arrows ${sum(l.map((q) => q.r.loosed.get(id) ?? 0))}`, `refused by the zone ${sum(l.map((q) => q.refused))} times`);
      return text.join(', ');
    };
    const post = spawnOf(TOWER).pos, others = [...new Set(runs.flatMap((q) => q.r.alarms.map((a) => a.id)))].filter((id) => id !== TOWER && id !== BANDIT);
    const inRuns = (id: number) => runs.filter((q) => q.r.alarms.some((a) => a.id === id)).length;
    console.log([
      `QUIET 2 alerted | ${runs.length} runs, ${ROW.alerted} s at rest`,
      `${TOWER} is to be woken from ${spot} (${first.length ? `${where(first[0])} …` : 'NO PLACE HAS A LINE TO HER'}; places at the court’s edge ${places.edge.length})`,
      apart(TOWER, runs),
      `her post is ${dist3(post, c).toFixed(1)} m from it, she draws to ${ARCHER.maxRange} m and sees to ${ARCHER.visionRangeAlert} m once alert`,
      apart(BANDIT, runs.filter((q) => q.both)),
      `others alerted ${some(others.map((id) => `${nameOf(id)} in ${inRuns(id)}`))}; the King in his fight in ${runs.filter((q) => q.r.state.king).length}`,
      `hearts lost ${sum(runs.map((q) => q.r.state.hearts))}, he falls in ${runs.filter((q) => !q.r.alive).length}`,
      `draws within ${ROW.quiet} m, no answers, ${some(began)}`, `came ${some(came)}`, `faults ${some(faults)}`,
    ].join(' | '));
    // (soft, and the answers apart: a rule of the archer's own allows her those, and one bar that fails hides none of the others)
    expect.soft(faults, 'the runs are what they say').toEqual([]);
    expect.soft(began, `${TOWER} begins a draw at him within ${ROW.quiet} m of the shrine, unprovoked`).toEqual([]);
    expect.soft(answered, `${TOWER} begins a draw at him within ${ROW.quiet} m of the shrine, in answer to his hit`).toEqual([]);
    expect.soft(came, `somebody alerted comes within ${ROW.quiet} m of the shrine while he rests`).toEqual([]);
  });

  // ---------------------------------------------------------------- 3
  /** Places as near to `ROW.near.want` m from 113 as the level allows, on any floor, from which she can shoot him: in no zone of hers, in her range, with a
   *  line from her eye and from her bow; and where the sleeping King neither has him in his court nor sees him, or the fight there would be the King's. */
  const nearHer = (): Vec3[] => {
    const r = begin(start, -Math.PI / 2), ph = r.sim.physics, reach = Math.floor(ARCHER.maxRange);
    r.step(emptyInput());
    const her = r.foe(TOWER), ctx = r.sim.context(emptyInput(), FIXED_DT), court = level.forts.find((f) => f.bossSpawnId === king.id)!.courtyard;
    if (!(her instanceof ArcherActor)) throw new Error(`${TOWER} is no archer`);
    const eye = { ...her.pos, y: her.pos.y + NINJA.eyeHeight }, his = { ...king.pos, y: king.pos.y + KING_AI.eyeHeight }, found: Vec3[] = [];
    const serves = (q: Vec3): boolean => {
      const d = flat(q, her.pos), chest = { ...q, y: q.y + LINES[0] }, k = ARCHER_AI.bowForward / Math.max(d, 0.01);
      const bow = { x: her.pos.x + (q.x - her.pos.x) * k, y: her.pos.y + ARCHER_AI.bowHeight, z: her.pos.z + (q.z - her.pos.z) * k };
      if (d <= ARCHER.retreatWithin || dist3(bow, chest) > ARCHER.maxRange - ROW.near.spare || inPlan(court, q) || her.inNoDrawZone(ctx, q)) return false;
      if ((Math.atan2(chest.y - eye.y, d) * 180) / Math.PI > NINJA.visionUpDeg - 5 || ph.waterAt(q.x, q.z) || ph.inZone(bodyAt(q), 'thicket') || denseDepth(ctx, q) > 0) return false;
      const kingSees = dist3(his, chest) <= KING_AI.dormantRange + 1 && LINES.some((h) => ph.lineOfSight(his, { ...q, y: q.y + h }));
      return !kingSees && ph.lineOfSight(eye, chest) && ph.lineOfSight(bow, chest);
    };
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      const x = her.pos.x + i, z = her.pos.z + j;
      if (Math.hypot(i, j) > reach) continue;
      // (every floor there, from over her head down to the ground)
      for (let y0 = her.pos.y + 10, k = 0; k < 8; k++) {
        const g = ph.groundHeight(x, z, y0), q = floorAt(ph, x, z, y0);
        if (q && serves(q)) found.push(q);
        if (!g.solid) break;
        y0 = Math.min(g.y, g.solid.box.min.y) - 0.01;
      }
    }
    const off = (q: Vec3) => Math.abs(flat(q, her.pos) - ROW.near.want), out: Vec3[] = [];
    for (const q of found.sort((a, b) => off(a) - off(b))) if (out.length < ROW.near.places && out.every((o) => flat(o, q) >= ROW.near.apart)) out.push(q);
    return out;
  };

  it('3: the control, the same stand near 113 outside every no-draw zone: she draws', T, () => {
    const places = nearHer(), post = spawnOf(TOWER).pos, text: string[] = [];
    let draws = 0;
    places.forEach((q, n) => {
      const rng = new Rng(9001 + n), r = begin(q, yawTo(q, post)), her = r.foe(TOWER);
      r.stay(0.5, rng);
      // (as told by one of her group: she is alert, knows where he is, and has no hit of his to answer)
      if (her.awareness() !== 'alert') her.notice(r.sim.context(emptyInput(), FIXED_DT), { ...r.p.pos }, 'group');
      r.stay(ROW.control, rng);
      const mine = r.draws.filter((d) => d.id === TOWER);
      draws += mine.length;
      text.push([`${where(q)}, ${flat(q, post).toFixed(1)} m from her in plan and ${flat(q, c).toFixed(1)} m from the shrine: ${mine.length} draws`,
        `${r.loosed.get(TOWER) ?? 0} arrows`, `alert ${(r.seen.alertFor.get(TOWER) ?? 0).toFixed(1)} s`,
        `hearts lost ${r.state.hearts}${r.p.alive() ? '' : ', he falls'}${r.state.king ? ', the King is in his fight' : ''}`].join(', '));
    });
    console.log([
      `QUIET 3 control | ${nameOf(TOWER)}, ${places.length} stands of up to ${ROW.control} s, as near to ${ROW.near.want} m as the level allows`,
      text.join(' | ') || 'NO PLACE FOUND', draws ? `she draws, ${draws} times` : 'SHE NEVER DRAWS: rows 1 and 2 show nothing',
    ].join(' | '));
    expect(places.length, 'a place near her outside her no-draw zones').toBeGreaterThan(0);
    expect(draws, 'without a draw here rows 1 and 2 show nothing').toBeGreaterThan(0);
  });
});
