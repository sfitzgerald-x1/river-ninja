// THE GATE KEEPERS, PLAYED (summerFights.ts `SUMMER_KEEPERS`): the real player, the real enemies, the level of seed 1 with the keepers on. The
// built level itself: summerKeepers.test.ts. Every printed row starts with `KEPT`.
// The players are the Hunt Bench's frozen ones (phantom/stretchPlayersV2.testkit.ts), imported as they are. JUDGED: the knight against the decent
// player, the gate, the saves, and that nobody wakes a man who comes back at the shrine. PRINTED ONLY: every row with the lieutenant, the
// knight's with the ordinary player (nobody has frozen those players for them yet), and what follows a man who sprints to the shrine.
// A run that gets nowhere for 60 s is STUCK: counted apart, never as a loss.
// The rows of twenty with JOURNEY_LONG=1; without it two runs a row, printed and not judged, so that the file proves itself.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, type Actor, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { BarredGates, LIFT_CLEAR_S } from '../../core/barredGates';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { previousShrinePos, resolveResumePose, resumeAt, resumePlayer, resumePoint, resumePointsOf, routeFacts, ShrineTracker } from '../../game/resume';
import { applySaveToLevel, levelShape, parseSave, provenWins, resumePoseOf, serializeSave, type RunSave } from '../../game/runSave';
import type { BenchEvent } from '../../mechanics/combat/bench';
import { GameEye, senseFor, viewOf } from '../../mechanics/combat/fighter';
import { lagFrames } from '../../mechanics/phantom/standardPlayers.copy.testkit';
import { stretchPlayerV2 } from '../../mechanics/phantom/stretchPlayersV2.testkit';
import { COMBAT, NINJA } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { longForm } from './mode';
import { worldRewind } from './palace/rewind.testkit';
import { SUMMER_KEEPERS as K, TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN } from './summerTown';
import { LEFT_PATH, SUMMER_WOOD, summerSwitches } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type XZ = readonly [number, number];
const T = 3_600_000;
const LONG = longForm();
// (to measure another gap for both camps' border, or another seed: KEPT_GAP=6 KEPT_SEED=8)
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const GAP = Number(ENV.KEPT_GAP ?? NaN);
const SEED = Number(ENV.KEPT_SEED ?? 1);
if (Number.isFinite(GAP)) (K.lieutenant.letGo as { gap: number }).gap = GAP;
const N = LONG ? 20 : 2;
const GATE = SUMMER_TOWN.gates.main;
const [L, H] = [K.lieutenant.id, K.knight.id];
const MEN = [2040, 2042];
const SECOND = SUMMER_WOOD.quiet.second.id;
const KEY = { level: 'journey', seed: SEED };

const keep = K as { on: boolean };
const quiet = SUMMER_WOOD.quiet as { on: boolean };
const AMMO = COMBAT as unknown as { shurikenMax: number };
const were = { keep: keep.on, quiet: quiet.on, ammo: AMMO.shurikenMax };
let back = (): void => undefined;
let PLAIN: Level;
let FOUR: Level;
let OLD: Level;
beforeAll(() => {
  back = summerSwitches(true);
  const build = (on: boolean, four: boolean) => { keep.on = on; quiet.on = four; return buildJourney(SEED); };
  OLD = build(false, false);
  FOUR = build(true, true);
  PLAIN = build(true, false);
  AMMO.shurikenMax = 3;
}, T);
afterAll(() => { back(); keep.on = were.keep; quiet.on = were.quiet; AMMO.shurikenMax = were.ammo; });

const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const xz = (p: XZ) => ({ x: p[0], z: p[1] });
const say = (p: { x: number; z: number }) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
const med = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)] ?? NaN;
/** vitest's worker must answer its master now and then */
const breathe = () => new Promise((done) => setTimeout(done, 0));

/** The real player at `at`, those of `ids` at their posts, the gate's controller. */
function world(from: Level, ids: (e: EnemySpawn) => boolean, at: Vec3, yaw: number, hearts = 4) {
  const l = structuredClone(from);
  l.spawns.player = { ...at };
  l.spawns.playerYaw = yaw;
  const spawns = l.spawns.enemies.filter(ids);
  const sim = new Sim(l, { activation: true });
  const gates = new BarredGates(sim, { opened: [], warn: () => {}, error: () => {} });
  const player = components.createPlayer(sim, l) as unknown as Actor & B;
  player.health.max = player.health.hp = hearts;
  player.health.heal = () => {}; // (no heart comes back by waiting)
  components.spawnSome(sim, l, spawns);
  const foes = sim.actors.filter((a) => a !== player);
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => void log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  const by = (id: number): Actor & B => sim.actors.find((a) => a.id === id)!;
  const step = (i: InputState) => { sim.step(i, FIXED_DT); gates.step(); };
  const wake = (id: number) => by(id).notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');
  const kill = (id: number) => {
    const a = by(id);
    const prev = { ...player.pos };
    Object.assign(player.pos, { x: a.pos.x, y: a.pos.y, z: a.pos.z - 2 });
    try { a.receiveHit({ attackerId: player.id, kind: 'heavy', damage: 9999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); } finally { Object.assign(player.pos, prev); }
    expect(a.hp(), `enemy ${id}`).toBe(0);
  };
  return { l, sim, gates, player, foes, spawns, log, by, step, wake, kill };
}
type World = ReturnType<typeof world>;
const onGround = (l: Level, x: number, z: number): Vec3 => ({ x, y: new PhysicsWorld(l).groundHeight(x, z, 40).y, z });
const wait = (w: World, seconds: number, each: () => boolean | void = () => undefined): void => { for (let k = 0; k < seconds / FIXED_DT; k++) { w.step(emptyInput()); if (each() === true) return; } };

/** He holds forward (and sprint) along `pts`; held up by a trunk he steps round it and jumps. */
function run(w: World, pts: readonly XZ[], sprint: boolean, maxS: number, each: () => boolean | void = () => undefined): { there: boolean; secs: number } {
  let [i, still, n] = [0, 0, 0];
  let mark = { x: w.player.pos.x, z: w.player.pos.z };
  for (; i < pts.length && n * FIXED_DT < maxS && w.player.alive(); n++) {
    const [dx, dz] = [pts[i][0] - w.player.pos.x, pts[i][1] - w.player.pos.z];
    if (Math.hypot(dx, dz) < 1.2) { i++; n--; continue; }
    if (far(w.player.pos, mark) > 0.6) [mark, still] = [{ x: w.player.pos.x, z: w.player.pos.z }, 0];
    else still++;
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    if (sprint) { inp.down.sprint = true; inp.held.sprint = n * FIXED_DT; }
    if (still > 20) {
      inp.move = { x: still % 240 < 120 ? 0.8 : -0.8, y: 0.6 };
      if (still % 60 === 30) inp.pressed.jump = inp.down.jump = true;
    }
    w.step(inp);
    if (each() === true) break;
  }
  return { there: i >= pts.length, secs: n * FIXED_DT };
}

/** THE CROSSHAIR ON A MAN, as a player at the mouse holds it. Up to COMBAT.throwAutoRange (24 m) the game picks the target itself; beyond it a star flies
 *  where the crosshair points, and `BotSense.aim` turns him to the man but leaves the camera tilted down: the star would strike the ground before
 *  him. `eye.cam` rests at `rest` when it is made. He holds over him by what a star drops on the way */
function crosshair(eye: GameEye, rest: number, inp: InputState, at: Vec3): InputState {
  const c = eye.cam.position;
  const flat = Math.hypot(at.x - c.x, at.z - c.z);
  const fall = Math.max(0, flat / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime);
  inp.cameraYaw = Math.atan2(at.x - c.x, at.z - c.z);
  inp.cameraPitch = Math.atan2(at.y + 0.5 * COMBAT.shurikenGravity * fall * fall - c.y, flat) - rest;
  return inp;
}

/** Has his CROSSHAIR a clear line to `at` when he stands at `p` and holds it there? The camera looks over his shoulder: a trunk that is out of his
 *  hand's way may stand in its way, and then the star flies into the trunk (a player steps aside) */
function sights(ph: PhysicsWorld, p: Vec3, at: Vec3): boolean {
  const eye = new GameEye(ph, { pos: { ...p } } as unknown as Actor, Math.atan2(at.x - p.x, at.z - p.z));
  const rest = eye.cam.pitch;
  for (let k = 0; k < 40; k++) eye.see(crosshair(eye, rest, emptyInput(), at));
  return ph.lineOfSight({ ...eye.cam.position }, at);
}
/** how near any star of his is to the middle of a man right now, m */
const starTo = (w: World, man: Vec3): number => (w.sim.projectiles as unknown as { view(): { owner: string; stuck?: boolean; pos: Vec3 } }[]).map((q) => q.view()).filter((v) => v.owner === w.player.faction && !v.stuck)
  .reduce((m, v) => Math.min(m, Math.hypot(v.pos.x - man.x, v.pos.y - man.y - 1, v.pos.z - man.z)), Infinity);
/** (the Mechanics Lead, 2026-12-23: a row in which he throws from beyond 24 m says where his crosshair points, and is red if no star comes near its man) */
const NEAR = 3;

// ---------------------------------------------------------------------------------------------------------------- the fights
interface Fight { end: 'won' | 'died' | 'stuck'; lost: number; secs: number; joined: string }
/** One keeper, awake, against one of the frozen players. `joins`: who may not come in while the fight is within 14 m of the post */
function duel(from: Level, id: number, who: 'decent' | 'ordinary', seed: number, at: Vec3, joins: number | null = null): Fight {
  const post = from.spawns.enemies.find((e) => e.id === id)!.pos;
  const yaw = Math.atan2(post.x - at.x, post.z - at.z);
  const w = world(from, (e) => e.id === id || e.id === joins, at, yaw);
  if (w.player.hud().shuriken !== 3) throw new Error(`he has ${w.player.hud().shuriken} shurikens, not 3`);
  const { sim, player, log } = w;
  const one = w.by(id);
  const eye = new GameEye(sim.physics, player, yaw);
  const him = stretchPlayerV2(who, { eye, seed, physics: sim.physics, view: viewOf([one]) });
  const lag = lagFrames(seed);
  const queue: (InputState | null)[] = [];
  w.step(eye.see(null));
  w.wake(id);
  let [seen, moved, joined] = [0, sim.time, ''];
  const over = (end: Fight['end']): Fight => ({ end, secs: sim.time, joined, lost: log.filter((e) => e.type === 'playerDamaged').reduce((a, e) => a + (e.p.amount as number), 0) });
  for (;;) {
    const events = log.slice(seen);
    seen = log.length;
    if (events.some((e) => e.type === 'hit' && (e.p.damage as number) > 0)) moved = sim.time;
    if (!player.alive()) return over('died');
    if (one.hp() <= 0) return over('won');
    if (sim.time - moved > 60 || sim.time > 300) return over('stuck');
    if (joins !== null && !joined && far(player.pos, xz(K.knight.at)) <= 14 && w.by(joins).awareness() !== 'unaware') joined = `at ${sim.time.toFixed(1)} s, he at ${say(player.pos)}`;
    queue.push(him.decide(senseFor(sim, player, [one], events)));
    w.step(eye.see(queue.length > lag ? queue.shift()! : null));
  }
}
const row = (rs: Fight[]) => {
  const n = (e: Fight['end']) => rs.filter((r) => r.end === e).length;
  const fought = rs.filter((r) => r.end !== 'stuck');
  return { won: n('won'), stuck: n('stuck'), lost: med(fought.map((r) => r.lost)), text: `won ${n('won')} of ${rs.length}, died ${n('died')}, stuck ${n('stuck')}; hearts lost at the median ${med(fought.map((r) => r.lost))}; seconds at the median ${med(fought.map((r) => r.secs)).toFixed(0)}` };
};

describe('each keeper alone, 4 hearts and 3 shurikens', () => {
  // (from where the way to him comes in: the road before the camp; the trail past the fork)
  const FROM: Record<number, XZ> = { [L]: [-31.2, 51], [H]: [9.4, 60.6] };
  for (const [id, what] of [[H, 'the knight'], [L, 'the lieutenant']] as const) for (const who of ['decent', 'ordinary'] as const) {
    // (the Hunt Bench, 2026-12-23: the lieutenant counts with both players, the knight with the decent one; the ordinary one against the knight not yet)
    const judged = id === L || who === 'decent';
    it(`${what}, the ${who} player${judged ? '' : ' (printed only)'}`, async () => {
      const rs: Fight[] = [];
      for (let seed = 1; seed <= N; seed++) {
        const rng = new Rng(0x6b31 + seed * 131);
        rs.push(duel(PLAIN, id, who, seed, onGround(PLAIN, FROM[id][0] + rng.range(-0.6, 0.6), FROM[id][1] + rng.range(-0.6, 0.6))));
        await breathe();
      }
      const r = row(rs);
      console.log(`KEPT ${what}, ${who}, ${judged && LONG ? 'judged' : 'printed only'}: ${r.text} (asked: ${who === 'decent' ? 'at least 16 of 20, at most 2 hearts' : 'at least 10 of 20'})`);
      expect(rs.length).toBe(N);
      if (!judged || !LONG) return;
      expect(r.won).toBeGreaterThanOrEqual(who === 'decent' ? 16 : 10);
      if (who === 'decent') expect(r.lost).toBeLessThanOrEqual(2);
    }, T);
  }

  it("the knight's fight anywhere within 14 m of his post: the second sentry never joins", async () => {
    const ph = new PhysicsWorld(FOUR);
    const rs: Fight[] = [];
    const from: string[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const rng = new Rng(0x2f17 + seed * 977);
      // (anywhere on open ground there: the trail, his ring, the clearing's mouth and the wood between)
      let at: Vec3 | null = null;
      for (let k = 0; k < 400 && !at; k++) {
        const [a, d] = [rng.range(-Math.PI, Math.PI), rng.range(3, 13.5)];
        const p = { x: K.knight.at[0] + Math.sin(a) * d, y: 0, z: K.knight.at[1] + Math.cos(a) * d };
        p.y = ph.terrainHeight(p.x, p.z);
        if (standable(ph, p) && ph.lineOfSight({ ...p, y: p.y + 1.5 }, { x: K.knight.at[0], y: ph.terrainHeight(...K.knight.at) + 1.5, z: K.knight.at[1] })) at = p;
      }
      if (!at) throw new Error('no place to begin the fight');
      from.push(say(at));
      rs.push(duel(FOUR, H, 'decent', seed, at, SECOND));
      await breathe();
    }
    const joined = rs.flatMap((r, k) => (r.joined ? [`#${k + 1} ${r.joined}`] : []));
    console.log(`KEPT the knight's fight with ${SECOND} on his round, from ${from.join(' ')}: ${row(rs).text}; he joins in ${joined.length} of ${rs.length}${joined.length ? `: ${joined.join('; ')}` : ''}`);
    expect(joined).toEqual([]);
  }, T);
});

function standable(ph: PhysicsWorld, p: Vec3): boolean {
  const r = BODY_SIZE.player.radius;
  return ph.terrain.normal(p.x, p.z).y >= Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180) && !ph.waterAt(p.x, p.z) && ph.isFree(box3(p.x - r, p.y + 0.45, p.z - r, p.x + r, p.y + BODY_SIZE.player.height, p.z + r));
}

// ---------------------------------------------------------------------------------------------------------------- the first bandit camp
/** Two of its three men moved to their fire (the user, 2026-12-23: "there should be a small campsite here if there is going to be a fire"). The captain: the
 *  fight stays the same, or they go back a step. Always 20 fights: a comparison of two says nothing */
describe('wood camp 1, its men by their fire', () => {
  const MEN1: readonly number[] = SUMMER_WOOD.camps.find((c) => c.key === 'wood camp 1')!.who.map(([id]) => id);
  const WAS: Record<number, XZ> = { 2043: [-44.6, 9], 2044: [-38.2, 13.6] };
  const before = (): Level => {
    const l = structuredClone(PLAIN);
    const [fx, fz] = SUMMER_WOOD.camps.find((c) => c.key === 'wood camp 1')!.fire;
    for (const e of l.spawns.enemies) if (WAS[e.id]) { e.pos = onGround(l, ...WAS[e.id]); e.yaw = Math.atan2(fx - e.pos.x, fz - e.pos.z); }
    return l;
  };
  const from = TOWN_ROAD.findIndex(([, z]) => z > -4);
  /** the same without their border (`letGo`) */
  const free = (): Level => {
    const l = structuredClone(PLAIN);
    for (const e of l.spawns.enemies) if (MEN1.includes(e.id)) delete e.letGo;
    return l;
  };

  // HE RUNS PAST THEM (the Mechanics Lead, 2026-12-23): three seconds after he gets to the second camp none of the three is still after him, each is home or on his
  // way, in at least 18 of 20 at a run and at a sprint; and later all are home and whole. (With a gap of 8 m one man came along at a run in 6 of 20)
  it('a player who runs or sprints through: at the second camp none of them is still after him; they go home', async () => {
    const start = TOWN_ROAD.findIndex(([, z]) => z > -16);
    const end = TOWN_ROAD.findIndex(([, z]) => z > 46);
    const bad: string[] = [];
    for (const [what, l] of [['without the border', free()], ['NOW', PLAIN]] as const) for (const sprint of [false, true]) {
      const [near, most, home]: number[][] = [[], [], []];
      let [there, woke, along, most1] = [0, 0, 0, 0];
      const stray: string[] = [];
      for (let seed = 1; seed <= 20; seed++) {
        const rng = new Rng(0x2e07 + seed * 131);
        const aside = rng.range(-1, 1);
        const w = world(l, (e) => MEN1.includes(e.id), onGround(l, TOWN_ROAD[start][0] + aside, TOWN_ROAD[start][1]), 0, 99);
        const post = (id: number) => w.spawns.find((e) => e.id === id)!.pos;
        let [awake, away] = [false, 0];
        const look = () => { for (const id of MEN1) { awake ||= w.by(id).awareness() === 'alert'; away = Math.max(away, far(w.by(id).pos, post(id))); } };
        if (run(w, TOWN_ROAD.slice(start + 1, end + 1).map(([x, z]): XZ => [x + aside * 0.6, z]), sprint, 90, look).there) there++;
        // (three seconds later: when a sprinter gets there they are hardly past their 20 m, and the rule gives them a second before they turn)
        wait(w, 3, look);
        const after = MEN1.filter((id) => w.by(id).awareness() === 'alert' && !(w.by(id) as unknown as { goingHome: boolean }).goingHome);
        if (after.length) along++;
        most1 = Math.max(most1, after.length);
        // (he stands at the second camp for ten seconds: does one of them come?)
        let best = Infinity;
        wait(w, 10, () => { look(); best = Math.min(best, ...MEN1.map((id) => far(w.by(id).pos, w.player.pos))); });
        near.push(best); most.push(away); if (awake) woke++;
        const t0 = w.sim.time;
        const calm = (id: number) => far(w.by(id).pos, post(id)) < 2 && w.by(id).awareness() === 'unaware' && w.by(id).hp() >= w.by(id).health.max;
        wait(w, 90, () => MEN1.every(calm));
        if (MEN1.every(calm)) home.push(w.sim.time - t0); else stray.push(`#${seed} ${MEN1.filter((id) => !calm(id)).map((id) => `${id} at ${say(w.by(id).pos)}, ${w.by(id).awareness()}, ${w.by(id).hp()} health`).join(', ')}`);
        await breathe();
      }
      const close = near.filter((q) => q <= 20).length;
      console.log(`KEPT past camp 1 at a ${sprint ? 'sprint' : 'run'}, ${what}: there in ${there} of 20, they woke in ${woke}; still after him there in ${along}, at most ${most1} of the three; the nearest of them at the second camp ${med(near).toFixed(0)} m off at the median, ${Math.min(...near).toFixed(0)} at the least, within 20 m in ${close}; at most ${Math.max(...most).toFixed(0)} m from their posts; home, calm and whole in ${home.length}, after ${med(home).toFixed(0)} s at the median; not: ${stray.slice(0, 3).join('; ') || 'none'}`);
      if (what === 'NOW' && (there < 20 || woke < 20 || along > 2 || home.length < 18)) bad.push(`${sprint ? 'sprint' : 'run'}: there ${there}, woke ${woke}, still after him ${along} (${most1}), home ${home.length}`);
    }
    expect(bad).toEqual([]);
  }, T);

  it('printed only: other distances for their border: who is still after him when he comes to the second camp', async () => {
    const start = TOWN_ROAD.findIndex(([, z]) => z > -16);
    const end = TOWN_ROAD.findIndex(([, z]) => z > 46);
    for (const [post, gap] of [[20, 8], [15, 8], [20, 4], [15, 4], [20, 2], [15, 2], [20, 0], [25, 0]] as const) for (const sprint of [false, true]) {
      const l = structuredClone(PLAIN);
      for (const e of l.spawns.enemies) if (MEN1.includes(e.id)) e.letGo = { post, gap };
      const [away, struck, close]: number[][] = [[], [], []];
      const who: number[] = [];
      const near0: number[] = [];
      const trail: string[] = [];
      const kinds: string[] = [];
      let runs = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const rng = new Rng(0x2e07 + seed * 131);
        const aside = rng.range(-1, 1);
        const w = world(l, (e) => MEN1.includes(e.id), onGround(l, TOWN_ROAD[start][0] + aside, TOWN_ROAD[start][1]), 0, 99);
        const post_ = (id: number) => w.spawns.find((e) => e.id === id)!.pos;
        let most = 0;
        const past = new Map<number, number>(); // (when each was first more than 20 m from his post)
        run(w, TOWN_ROAD.slice(start + 1, end + 1).map(([x, z]): XZ => [x + aside * 0.6, z]), sprint, 90, () => { for (const id of MEN1) { const q = far(w.by(id).pos, post_(id)); most = Math.max(most, q); if (q > 20 && !past.has(id)) past.set(id, w.sim.time); } });
        const gap0 = Math.min(...MEN1.map((id) => far(w.by(id).pos, w.player.pos)));
        near0.push(gap0);
        wait(w, 3);
        const after = MEN1.filter((id) => w.by(id).awareness() === 'alert' && !(w.by(id) as unknown as { goingHome: boolean }).goingHome);
        if (after.length) { runs++; who.push(...after); close.push(Math.min(...after.map((id) => far(w.by(id).pos, w.player.pos)))); }
        // THE MAN WHO COMES ALONG (the Mechanics Lead): from 20 m off his post to the second camp, what does he do?
        for (const id of after) {
          const t0 = past.get(id) ?? w.sim.time;
          const his = w.log.filter((e) => e.time >= t0 && (e.p.enemyId === id || e.p.attackerId === id || e.p.sourceId === id));
          const begun = his.filter((e) => e.type === 'enemyTelegraph').length;
          const hits = his.filter((e) => e.type === 'hit' || e.type === 'playerDamaged').length;
          trail.push(`#${seed} ${id}: ${(w.sim.time - t0).toFixed(1)} s, ${begun} begun, ${hits} hit`);
          kinds.push(...his.map((e) => e.type));
        }
        away.push(most);
        struck.push(w.log.filter((e) => e.type === 'playerDamaged').length);
        await breathe();
      }
      const n = (id: number) => who.filter((q) => q === id).length;
      console.log(`KEPT camp 1's border ${post} / ${gap}, at a ${sprint ? 'sprint' : 'run'}: three seconds after he has come to the second camp somebody is still after him in ${runs} of 20 (${MEN1.map((id) => `${id} ${n(id)}`).join(', ')}), ${close.length ? `the nearest ${Math.min(...close).toFixed(1)} to ${Math.max(...close).toFixed(1)} m from him` : 'nobody'}; when he came the nearest was ${Math.min(...near0).toFixed(1)} to ${Math.max(...near0).toFixed(1)} m behind him; at most ${Math.max(...away).toFixed(0)} m from their posts; struck on the way ${med(struck)} times at the median, ${Math.max(...struck)} at most; those who came along, past 20 m: ${trail.join(' | ') || 'none'} (events: ${[...new Set(kinds)].map((k) => `${k} ${kinds.filter((q) => q === k).length}`).join(', ') || 'none'})`);
    }
  }, T);

  it('the fight, before and after, with their border and without, 4 hearts and 3 shurikens', async () => {
    const got: Record<string, ReturnType<typeof row>> = {};
    for (const who of ['decent', 'ordinary'] as const) for (const [what, l] of [['BEFORE', before()], ['WITHOUT', free()], ['NOW', PLAIN]] as const) {
      const rs: Fight[] = [];
      for (let seed = 1; seed <= 20; seed++) {
        const rng = new Rng(0x1c41 + seed * 131);
        const [x, z] = TOWN_ROAD[from + 2];
        const w = world(l, (e) => MEN1.includes(e.id), onGround(l, x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)), 0);
        const foes = MEN1.map((id) => w.by(id));
        const eye = new GameEye(w.sim.physics, w.player, 0);
        const him = stretchPlayerV2(who, { eye, seed, physics: w.sim.physics, view: viewOf(foes) });
        const lag = lagFrames(seed);
        const queue: (InputState | null)[] = [];
        w.step(eye.see(null));
        w.wake(MEN1[0]);
        let [seen, moved, end] = [0, w.sim.time, null as Fight['end'] | null];
        while (!end) {
          const events = w.log.slice(seen);
          seen = w.log.length;
          if (events.some((e) => e.type === 'hit' && (e.p.damage as number) > 0)) moved = w.sim.time;
          if (!w.player.alive()) end = 'died';
          else if (foes.every((f) => f.hp() <= 0)) end = 'won';
          else if (w.sim.time - moved > 60 || w.sim.time > 300) end = 'stuck';
          else {
            queue.push(him.decide(senseFor(w.sim, w.player, foes, events)));
            w.step(eye.see(queue.length > lag ? queue.shift()! : null));
          }
        }
        rs.push({ end, secs: w.sim.time, joined: '', lost: w.log.filter((e) => e.type === 'playerDamaged').reduce((a, e) => a + (e.p.amount as number), 0) });
        await breathe();
      }
      got[`${who} ${what}`] = row(rs);
      console.log(`KEPT camp 1, ${who}, ${what}: ${row(rs).text}`);
    }
    for (const who of ['decent', 'ordinary']) for (const then of ['BEFORE', 'WITHOUT']) {
      expect(Math.abs(got[`${who} NOW`].won - got[`${who} ${then}`].won), `${who}: fights won, ${then} and now`).toBeLessThanOrEqual(3);
      expect(Math.abs(got[`${who} NOW`].lost - got[`${who} ${then}`].lost), `${who}: hearts lost at the median, ${then} and now`).toBeLessThanOrEqual(1);
    }
  }, T);

  it('how near he is when the first of them notices him, up the road from out of sight: at a run at 10 m at the latest', async () => {
    // (he starts where nobody can see him and never stops: a player who stands and waits is seen meanwhile, and the men are at him before he runs)
    const start = TOWN_ROAD.findIndex(([, z]) => z > -16);
    for (const sneak of [false, true]) for (const [what, l] of [['BEFORE', before()], ['NOW', PLAIN]] as const) {
      const at: number[] = [];
      const said: string[] = [];
      let [unseen, early] = [0, 0];
      for (let seed = 1; seed <= 20; seed++) {
        const rng = new Rng(0x51d3 + seed * 131);
        const aside = rng.range(-1, 1);
        const [x0, z0] = TOWN_ROAD[start];
        const w = world(l, (e) => MEN1.includes(e.id), onGround(l, x0 + aside, z0), 0, 99);
        const foes = MEN1.map((id) => w.by(id));
        const near = () => Math.min(...foes.map((f) => far(f.pos, w.player.pos)));
        const up = () => foes.filter((f) => f.awareness() !== 'unaware');
        wait(w, 0.2);
        if (up().length) early++;
        let first = -1;
        for (let i = start + 1, k = 0; i < TOWN_ROAD.length && TOWN_ROAD[i][1] < 26 && first < 0 && k < 60 / FIXED_DT; k++) {
          const [dx, dz] = [TOWN_ROAD[i][0] + aside - w.player.pos.x, TOWN_ROAD[i][1] - w.player.pos.z];
          if (Math.hypot(dx, dz) < 1.2) { i++; continue; }
          const inp = emptyInput();
          inp.cameraYaw = Math.atan2(dx, dz);
          inp.move = { x: 0, y: 1 };
          inp.down.forward = true;
          if (sneak) inp.down.sneak = true;
          w.step(inp);
          if (up().length) {
            first = near();
            said.push(`${up().map((f) => f.id).join('+')} ${first.toFixed(1)} m, he at (${w.player.pos.x.toFixed(1)}, ${w.player.pos.z.toFixed(1)})`);
          }
        }
        if (first < 0) unseen++; else at.push(first);
        await breathe();
      }
      const late = at.filter((q) => q < 10).length;
      console.log(`KEPT camp 1 notices him ${sneak ? 'sneaking' : 'at a run'}, ${what}: the nearest man ${at.length ? `${med(at).toFixed(1)} m off at the median, ${Math.min(...at).toFixed(1)} to ${Math.max(...at).toFixed(1)}` : 'never'}; nearer than 10 m in ${late} of 20, never in ${unseen}; seen before he set off in ${early}; ${said.slice(0, 6).join(' | ')}`);
      expect(early, 'he starts out of sight').toBe(0);
      if (!sneak && what === 'NOW') expect(late + unseen, "a runner is noticed at 10 m at the latest, 20 of 20 (the captain's bar)").toBe(0);
    }
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- over the river
describe('the lieutenant over the river (printed only)', () => {
  it('THE THROWER: a minute of shurikens from the far bank', async () => {
    const ph = new PhysicsWorld(PLAIN);
    const post = PLAIN.spawns.enemies.find((e) => e.id === L)!.pos;
    const chest = { x: post.x, y: post.y + 1.1, z: post.z };
    const wet = (p: Vec3) => { for (let t = 0.02; t < 1; t += 0.02) if (ph.waterAt(p.x + (chest.x - p.x) * t, p.z + (chest.z - p.z) * t)) return true; return false; };
    const all: Vec3[] = [];
    for (let i = 1; i <= 40; i++) for (let j = -40; j <= 40; j++) {
      const p = { x: Math.round(post.x) + i, y: 0, z: Math.round(post.z) + j };
      p.y = ph.terrainHeight(p.x, p.z);
      if (far(p, post) <= 40 && standable(ph, p) && wet(p) && ph.lineOfSight({ ...p, y: p.y + 1.5 }, chest)) all.push(p);
    }
    // (he sees over the bank's edge from places where his hand does not reach over it: a star starts at the chest and drops half a metre on the way)
    const hand = (p: Vec3) => ph.lineOfSight({ ...p, y: p.y + 1.1 }, { ...post, y: post.y + 1 }) && ph.lineOfSight({ ...p, y: p.y + 1.1 }, { ...post, y: post.y + 0.4 });
    const free = all.filter(hand);
    console.log(`KEPT the far bank, within 40 m of the lieutenant: he sees him from ${all.length} places, and a level throw gets there from ${free.length}${free.length ? '' : ': the row throws in an arc instead, aiming up to 1.6 m over him'}`);
    // (up to three, the nearest first, 6 m apart)
    const spots: Vec3[] = [];
    let looked = 0;
    for (const p of (free.length ? free : all).sort((a, b) => far(a, post) - far(b, post))) if (spots.length < 3 && spots.every((q) => far(p, q) >= 6)) {
      looked++;
      // (and the star's whole way is clear, a hand's width to either side and up to where he holds over him: a trunk beside the line caught every one)
      const [sx, sz] = [(post.z - p.z) / far(p, post), -(post.x - p.x) / far(p, post)];
      const wide = [-0.35, 0, 0.35].every((q) => [1, 1.5, 2].every((up) => ph.lineOfSight({ x: p.x + sx * q, y: p.y + 1.1, z: p.z + sz * q }, { x: post.x + sx * q, y: post.y + up, z: post.z + sz * q })));
      if (wide && sights(ph, p, { ...post, y: post.y + 1 })) spots.push(p);
    }
    console.log(`KEPT the far bank: ${spots.length} places taken, where his crosshair reaches the lieutenant too, of ${looked} looked at`);
    if (!spots.length) console.log('KEPT the thrower: no place on the far bank with a clear line to the lieutenant within 40 m; the row is empty');
    const wide: string[] = [];
    // (the same runs without his border, printed only, tell whether it is the border or the perch rule that takes him away again)
    const free0 = structuredClone(PLAIN);
    for (const e of free0.spawns.enemies) if (e.id === L || MEN.includes(e.id)) delete e.letGo;
    for (const border of [true, false]) for (const at of spots) {
      const tag = border ? '' : ' WITHOUT HIS BORDER,';
      let [hit, answered, killed, closest] = [0, 0, 0, Infinity];
      const lost: number[] = [];
      const onTheWay: number[] = [];
      const took: number[] = [];
      for (let seed = 1; seed <= N; seed++) {
        const w = world(border ? PLAIN : free0, (e) => e.id === L || MEN.includes(e.id), at, Math.atan2(post.x - at.x, post.z - at.z), 99);
        const eye = new GameEye(w.sim.physics, w.player, w.l.spawns.playerYaw);
        const rest = eye.cam.pitch;
        const one = w.by(L);
        const rng = new Rng(0x51d3 + seed * 977);
        let [next, seen, first, answer, bare, way, tick] = [0.5 + rng.range(0, 1), 0, -1, -1, 0, 0, 0];
        const trace: string[] = [];
        let was = '';
        while (w.sim.time < 60 && one.hp() > 0) {
          const s = senseFor(w.sim, w.player, [one], w.log.slice(seen));
          seen = w.log.length;
          const mark = s.enemies[0];
          const go = !!mark && s.t >= next && s.ammo > 0;
          if (go) next = s.t + COMBAT.throwCooldown + rng.range(0.02, 0.2);
          const [n, up, near] = [w.log.length, one.view().guard === 'deflect', far(one.pos, w.player.pos) < 8]; // (nearer than 8 m it is the fight that follows, not the far bank)
          const over = free.length ? 0 : rng.range(0, 1.6);
          const aim = mark && { ...s.chest(mark), y: s.chest(mark).y + over };
          w.step(eye.see(aim ? crosshair(eye, rest, s.aim(aim, [], go ? ['throw'] : []), aim) : null));
          closest = Math.min(closest, starTo(w, one.pos));
          for (const e of w.log.slice(n)) if (e.type === 'hit' && e.p.targetId === L && e.p.kind === 'shuriken' && (e.p.damage as number) > 0) {
            if (first < 0) first = w.sim.time;
            if (!up && !near) bare += e.p.damage as number; // (he was neither at him nor behind his guard)
            if (!up && !near && answer < 0) way += e.p.damage as number; // (of it, before he was first at him or behind his guard)
          }
          if (first >= 0 && answer < 0 && (one.view().guard === 'deflect' || far(one.pos, w.player.pos) < 4)) answer = w.sim.time;
          // (what he does, second by second, from the first hit on)
          if (first >= 0) {
            const v = one as unknown as { goingHome: boolean; letGoT: number; letGoKept: number; besieged(): Vec3 | null; siege: Vec3 | null; vain: boolean; guardUp: boolean; belowAt: Vec3 | null; action: string; seen: boolean; lastKnown: Vec3 | null };
            const at2 = (q: Vec3 | null) => (q ? say(q) : '-');
            const state = [one.awareness(), v.action, v.seen ? 'sees him' : 'sees him not', v.goingHome ? 'GOING HOME' : '', v.letGoT > 0 ? 'letting go' : '', v.letGoKept > w.sim.time ? 'kept by a hit' : '', v.besieged() ? 'BESIEGED' : '', v.siege ? 'siege' : '', v.vain ? 'in vain' : '', v.belowAt ? 'below' : '', v.guardUp ? 'guard up' : ''].filter(Boolean).join(', ');
            if (state !== was || w.sim.time >= tick) {
              was = state;
              tick = w.sim.time + 1;
              const [g, h] = [w.sim.physics.terrainHeight(one.pos.x, one.pos.z), w.sim.physics.terrainHeight(w.player.pos.x, w.player.pos.z)];
              trace.push(`${(w.sim.time - first).toFixed(1)} s ${say(one.pos)} ${far(one.pos, w.player.pos).toFixed(1)} m off in plan, he ${one.pos.y.toFixed(1)} (ground ${g.toFixed(1)}), the thrower ${w.player.pos.y.toFixed(1)} (ground ${h.toFixed(1)}), ${far(one.pos, post).toFixed(0)} m from his post, ${one.hp()} hp, last known ${at2(v.lastKnown)}, letGoT ${v.letGoT.toFixed(1)}: ${state}`);
            }
          }
        }
        if (seed <= 2) {
          const n: Record<string, number> = {};
          for (const e of w.log) {
            const k = e.type === 'hit' && e.p.kind === 'shuriken' ? `hit on ${e.p.targetId} for ${e.p.damage}` : /shuriken|throw|star|stuck|deflect|guard/i.test(e.type) ? e.type : '';
            if (k) n[k] = (n[k] ?? 0) + 1;
          }
          // what his stars came to rest in, or on whom
          const mine = new Set(w.log.filter((e) => e.type === 'throw' && e.p.ownerId === w.player.id).map((e) => e.p.projectileId));
          for (const e of w.log) if (e.type === 'projectileImpact' && mine.has(e.p.projectileId)) {
            const q = e.p.pos as Vec3;
            const s = w.l.solids.find(({ box: b }) => q.x > b.min.x - 0.3 && q.x < b.max.x + 0.3 && q.y > b.min.y - 0.3 && q.y < b.max.y + 0.3 && q.z > b.min.z - 0.3 && q.z < b.max.z + 0.3);
            const k = `${e.p.onEntity ? 'on somebody' : s ? s.tag ?? s.material : 'the ground'} at ${say(q)}, ${(q.y - w.sim.physics.terrainHeight(q.x, q.z)).toFixed(1)} m up, ${far(q, at).toFixed(0)} m from him`;
            n[k] = (n[k] ?? 0) + 1;
          }
          console.log(`KEPT the thrower at ${say(at)}${tag} #${seed}: ${JSON.stringify(n)}; at the end the lieutenant at ${say(one.pos)}, ${one.awareness()}, ${one.hp()} health; stars left ${w.player.hud().shuriken}`);
        }
        if (first >= 0) hit++;
        if (one.hp() <= 0) killed++;
        if (first >= 0 && answer >= 0 && answer - first <= 4) answered++;
        if (first >= 0) took.push(answer >= 0 ? answer - first : Infinity);
        lost.push(bare);
        onTheWay.push(way);
        if (seed === 1) console.log(`KEPT the thrower at ${say(at)}${tag} #1, the lieutenant second by second: ${trace.join(' | ')}`);
        await breathe();
      }
      if (hit === 0 && closest > NEAR) wide.push(`${say(at)}: ${closest.toFixed(1)} m`);
      console.log(`KEPT the thrower at ${say(at)}${tag}, ${far(at, post).toFixed(0)} m off, his crosshair on the lieutenant's chest: the nearest star passed ${closest.toFixed(1)} m from its middle; struck in ${hit} of ${N}, dead in ${killed} (asked: never), there or guarded within 4 s in ${answered} (asked: 18 of 20), after ${took.map((t) => t.toFixed(1)).join(' ')} s; health lost before he was at him or behind his guard: median ${med(onTheWay)}, most ${Math.max(...onTheWay)}; over the whole minute, from beyond 8 m and past his guard: median ${med(lost)}, most ${Math.max(...lost)} (asked: never over 32)`);
    }
    expect(spots.length).toBeLessThanOrEqual(3);
    expect(wide, 'places from which no star came near him').toEqual([]);
  }, T);

  // THE RUNNER: straight across the river, the hard case (about 30 of its 55 m lie in slow growth, which holds him as it holds them), and by the road and the
  // stepping stones, the way a player takes. `letGo` in the config is judged; the other values are printed beside it
  for (const way of ['straight', 'over the stones'] as const) it(`THE RUNNER from his camp toward the knight, ${way}: the lieutenant goes home`, async () => {
    const PATH = LEFT_PATH as readonly XZ[];
    const last = PATH[PATH.length - 1];
    const a = TOWN_ROAD.findIndex(([, z]) => z > 56);
    const b = TOWN_ROAD.reduce((m, q, k) => (far(xz(q as XZ), xz(last)) < far(xz(TOWN_ROAD[m] as XZ), xz(last)) ? k : m), 0);
    const fork = PATH.reduce((m, q, k) => (far(xz(q), { x: 5, z: 59 }) < far(xz(PATH[m]), { x: 5, z: 59 }) ? k : m), 0);
    const round: XZ[] = [...(TOWN_ROAD.slice(a, b + 1) as readonly XZ[]), ...PATH.slice(fork).reverse()].filter((_, k) => k % 2 === 0);
    const sweep = [K.lieutenant.letGo, ...[25, 30, 35].map((post) => ({ post, gap: 8 }))];
    const bad: string[] = [];
    for (const letGo of sweep) {
      const l = structuredClone(PLAIN);
      for (const e of l.spawns.enemies) if (e.id === L || MEN.includes(e.id)) e.letGo = { ...letGo };
      for (const sprint of [false, true]) {
        let [close, there] = [0, 0];
        const [nearest, turned, home, gaps]: number[][] = [[], [], [], []];
        const stray: string[] = [];
        for (let seed = 1; seed <= (letGo === K.lieutenant.letGo ? N : 2); seed++) {
          const rng = new Rng(0x7a05 + seed * 131);
          const start = way === 'straight' ? onGround(l, -36.8 + rng.range(-0.8, 0.8), 53.1 + rng.range(-0.5, 0.5)) : onGround(l, TOWN_ROAD[a][0], TOWN_ROAD[a][1]);
          const w = world(l, (e) => e.id === L || MEN.includes(e.id), start, Math.PI / 2, 99);
          w.step(emptyInput());
          for (const id of [L, ...MEN]) w.wake(id);
          const post = w.spawns.find((e) => e.id === L)!.pos;
          let [best, most, back] = [Infinity, 0, -1];
          let passed = false;
          const look = () => {
            const p = w.by(L).pos;
            best = Math.min(best, far(p, xz(K.knight.at)));
            most = Math.max(most, far(p, post));
            if (back < 0 && most > 8 && far(p, post) < 2) back = w.sim.time;
            if (!passed && way === 'straight' && w.player.pos.x > -4) { passed = true; gaps.push(far(p, w.player.pos)); }
          };
          const z = rng.range(50, 58);
          const pts: XZ[] = way === 'straight' ? [[-18, z], [-4, z], [5, 59], [16, 63]] : [...round, [5, 59], [16, 63]];
          if (run(w, pts, sprint, 90, look).there) there++;
          if (way === 'straight') gaps.push(far(w.by(L).pos, w.player.pos));
          wait(w, 20, look); // (he stands by the knight's post: does the lieutenant come?)
          nearest.push(best); turned.push(most); if (back >= 0) home.push(back);
          // (all three at home again, calm and whole, a minute later at the latest)
          wait(w, 60, () => [L, ...MEN].every((id) => far(w.by(id).pos, w.spawns.find((e) => e.id === id)!.pos) < 2 && w.by(id).awareness() === 'unaware'));
          const late = [L, ...MEN].filter((id) => far(w.by(id).pos, w.spawns.find((e) => e.id === id)!.pos) >= 2 || w.by(id).hp() < w.by(id).health.max);
          if (late.length) stray.push(`#${seed} ${late.map((id) => `${id} at ${say(w.by(id).pos)}, ${w.by(id).awareness()}, ${w.by(id).hp()} health`).join(', ')}`);
          if (best <= 20) close++;
          await breathe();
        }
        const mine = letGo === K.lieutenant.letGo;
        console.log(`KEPT the runner ${way} at a ${sprint ? 'sprint' : 'run'}, letGo ${letGo.post} / ${letGo.gap}${mine && LONG ? ', judged' : ', printed only'}: there in ${there} of ${nearest.length}; the lieutenant within 20 m of the knight's post in ${close} (asked: at most 2 of 20), nearest at the median ${med(nearest).toFixed(0)} m; at most ${med(turned).toFixed(0)} m from his own post at the median, ${Math.max(...turned).toFixed(0)} at the worst; ${stray.length ? `NOT HOME AND WHOLE: ${stray.slice(0, 3).join('; ')}; ` : 'all three home and whole; '}he is home again in ${home.length}${home.length ? ` after ${med(home).toFixed(0)} s` : ''}${gaps.length ? `; the player ahead of him past the river ${gaps.filter((_, k) => k % 2 === 0).map((g) => g.toFixed(1)).slice(0, 6).join(' ')}, by the knight ${gaps.filter((_, k) => k % 2 === 1).map((g) => g.toFixed(1)).slice(0, 6).join(' ')} m` : ''}`);
        if (mine && close > 2) bad.push(`${sprint ? 'sprint' : 'run'}: ${close} of ${N}`);
      }
    }
    if (LONG) expect(bad).toEqual([]);
  }, T);

  it('printed only: a player who keeps the lieutenant within 8 m of him on purpose, straight across the river', async () => {
    const nearest: number[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const w = world(PLAIN, (e) => e.id === L || MEN.includes(e.id), onGround(PLAIN, -36.8, 53.1), Math.PI / 2, 99);
      w.step(emptyInput());
      for (const id of [L, ...MEN]) w.wake(id);
      let best = Infinity;
      const pts: XZ[] = [[-18, 54], [-4, 54], [5, 59], [16, 63]];
      for (let i = 0, k = 0; i < pts.length && k < 90 / FIXED_DT; k++) {
        const [dx, dz] = [pts[i][0] - w.player.pos.x, pts[i][1] - w.player.pos.z];
        if (Math.hypot(dx, dz) < 1.4) { i++; continue; }
        const inp = emptyInput();
        // (he waits for him whenever he is more than 6 m ahead)
        if (far(w.by(L).pos, w.player.pos) < 6) { inp.cameraYaw = Math.atan2(dx, dz); inp.move = { x: 0, y: 1 }; inp.down.forward = true; }
        w.step(inp);
        best = Math.min(best, far(w.by(L).pos, xz(K.knight.at)));
      }
      nearest.push(best);
      await breathe();
    }
    console.log(`KEPT the player who takes him along on purpose, printed only: the lieutenant's nearest to the knight's post ${nearest.map((q) => q.toFixed(0)).join(' ')} m`);
    expect(nearest.length).toBe(N);
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- the edge of the border
// WHAT THE GAP DOES THERE (the Mechanics Lead and the captain, 2026-12-23), printed: the table that chooses it compares KEPT_GAP=8, 6 and 4
describe('beyond the border', () => {
  const GAPS = K.lieutenant.letGo;
  const homeward = (a: Actor): boolean => (a as unknown as { goingHome: boolean }).goingHome;
  /** Each man, and the road away from him: the lieutenant's back toward the first camp, 2043's on toward the second */
  const away = (id: number): XZ[] => {
    const post = PLAIN.spawns.enemies.find((e) => e.id === id)!.pos;
    const k = TOWN_ROAD.reduce((m, q, j) => (far(xz(q as XZ), post) < far(xz(TOWN_ROAD[m] as XZ), post) ? j : m), 0);
    const pts = (id === L ? TOWN_ROAD.slice(0, k + 1).reverse() : TOWN_ROAD.slice(k)) as readonly XZ[];
    return pts.filter((q) => far(xz(q), post) > 4 && far(xz(q), post) < 60);
  };
  const toward = (w: World, x: number, z: number, sprint = false): InputState => {
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(x - w.player.pos.x, z - w.player.pos.z);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    if (sprint) { inp.down.sprint = true; inp.held.sprint = 1; }
    return inp;
  };
  /** He draws the man after him along the road, never more than 4.5 m ahead, until the man is 23 m from his post */
  const drawOut = (id: number, seed: number, men: readonly number[] = []) => {
    const pts = away(id);
    const rng = new Rng(0x3f19 + seed * 131);
    const [x, z] = pts[0];
    const w = world(PLAIN, (e) => e.id === id || men.includes(e.id), onGround(PLAIN, x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)), 0, 99);
    const one = w.by(id);
    const post = { ...w.spawns.find((e) => e.id === id)!.pos };
    w.step(emptyInput());
    for (const q of [id, ...men]) w.wake(q);
    let i = 1;
    for (let n = 0; n < 90 / FIXED_DT && far(one.pos, post) < 23 && i < pts.length; n++) {
      if (far(w.player.pos, xz(pts[i])) < 1.2) { i++; continue; }
      w.step(far(one.pos, w.player.pos) < 4.5 ? toward(w, ...pts[i]) : emptyInput());
    }
    return { w, one, post, pts, i, rng, out: far(one.pos, post) >= 23 };
  };

  for (const [id, what] of [[L, 'the lieutenant'], [2043, 'a bandit of the first camp']] as const) it(`HE FOLLOWS HIM HOME, ${what}, a metre more than the gap behind him, and goes for him on arrival`, async () => {
    let [out, went, onWay, free, turned, never] = [0, 0, 0, 0, 0, 0];
    for (let seed = 1; seed <= N; seed++) {
      const { w, one, post, pts, i, out: ok } = drawOut(id, seed);
      if (ok) out++;
      for (let n = 0, k = i; n < 12 / FIXED_DT && !homeward(one) && k < pts.length; n++) { if (far(w.player.pos, xz(pts[k])) < 1.2) { k++; continue; } w.step(toward(w, ...pts[k], true)); }
      wait(w, 6, () => homeward(one));
      if (!homeward(one)) { never++; continue; }
      went++;
      let met = false;
      for (let n = 0; n < 60 / FIXED_DT && far(one.pos, post) > 2.5; n++) {
        if (!homeward(one) && one.awareness() === 'alert') { met = true; break; }
        w.step(far(one.pos, w.player.pos) > GAPS.gap + 1 ? toward(w, one.pos.x, one.pos.z) : emptyInput());
      }
      if (met) { onWay++; continue; }
      let end = '';
      for (let n = 0; n < 15 / FIXED_DT && !end; n++) {
        if (one.awareness() === 'unaware' && far(one.pos, w.player.pos) < 2.5) end = 'free';
        else if (!homeward(one) && one.awareness() === 'alert') end = 'turned';
        else w.step(toward(w, one.pos.x, one.pos.z));
      }
      if (end === 'free') free++; else if (end === 'turned') turned++; else never++;
      await breathe();
    }
    console.log(`KEPT follows home, ${what}, gap ${GAPS.gap}, seed ${SEED}: drawn out ${out} of ${N}, let go ${went}; noticed him on the way ${onWay}, turned on him on arrival ${turned}, UNAWARE WITH HIM IN REACH ${free} (asked: never), neither ${never}`);
    expect(out + went).toBeGreaterThan(0);
  }, T);

  it('HE HOLDS THE LINE: a minute exactly the gap away from the lieutenant beyond his border, throwing', async () => {
    const [begun, turns, stars, behind, lost, near]: number[][] = [[], [], [], [], [], []];
    for (let seed = 1; seed <= N; seed++) {
      const { w, one, rng } = drawOut(L, seed);
      const eye = new GameEye(w.sim.physics, w.player, Math.atan2(one.pos.x - w.player.pos.x, one.pos.z - w.player.pos.z));
      const [t0, hp0, n0] = [w.sim.time, one.hp(), w.log.length];
      let [seen, next, was, flips, star, back, sum, steps] = [n0, w.sim.time + rng.range(0, 1), homeward(one), 0, 0, 0, 0, 0];
      while (w.sim.time - t0 < 60 && one.hp() > 0) {
        const s = senseFor(w.sim, w.player, [one], w.log.slice(seen));
        seen = w.log.length;
        const mark = s.enemies[0];
        const go = !!mark && s.t >= next && s.ammo > 0;
        if (go) next = s.t + 3.2;
        const inp = mark ? s.aim(s.chest(mark), [], go ? ['throw'] : []) : emptyInput();
        const d = far(one.pos, w.player.pos);
        const want = GAPS.gap + 0.1;
        inp.move = { x: 0, y: d < want - 0.15 ? -1 : d > want + 0.25 ? 1 : 0 };
        w.step(eye.see(inp));
        sum += d; steps++;
        for (const e of w.log.slice(seen)) if (e.type === 'hit' && e.p.targetId === L && e.p.kind === 'shuriken' && (e.p.damage as number) > 0) {
          star++;
          const facing = Math.sin(one.yaw) * (w.player.pos.x - one.pos.x) + Math.cos(one.yaw) * (w.player.pos.z - one.pos.z);
          if (facing < 0) back++;
        }
        if (homeward(one) !== was) { was = homeward(one); flips++; }
      }
      begun.push(w.log.slice(n0).filter((e) => e.type === 'enemyTelegraph' && e.p.enemyId === L).length);
      turns.push(flips); stars.push(star); behind.push(back); lost.push(hp0 - one.hp()); near.push(sum / Math.max(1, steps));
      await breathe();
    }
    console.log(`KEPT holds the line, gap ${GAPS.gap}, seed ${SEED}: ${N} runs of a minute, on average ${med(near).toFixed(1)} m off; attacks he begins ${med(begun)} at the median (${Math.min(...begun)} to ${Math.max(...begun)}); he turns round ${med(turns)} times; stars that hurt him ${med(stars)}, in the back ${med(behind)} (at most ${Math.max(...behind)}); health lost ${med(lost)} at the median, ${Math.max(...lost)} at most`);
    expect(begun.length).toBe(N);
  }, T);

  for (const who of ['decent', 'ordinary'] as const) it(`AN HONEST FIGHT with the lieutenant and his two men 23 m from his post, the ${who} player, who steps back as he does everywhere`, async () => {
    // (his men too: one who waits for his turn stands 4.6 to 4.75 m off)
    const rs: Fight[] = [];
    const left: number[] = [];
    const gave: number[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const { w, one } = drawOut(L, seed, MEN);
      const { sim, player, log } = w;
      const foes = [one, ...MEN.map((q) => w.by(q))];
      player.health.max = player.health.hp = 4;
      const eye = new GameEye(sim.physics, player, Math.atan2(one.pos.x - player.pos.x, one.pos.z - player.pos.z));
      const him = stretchPlayerV2(who, { eye, seed, physics: sim.physics, view: viewOf(foes) });
      const lag = lagFrames(seed);
      const queue: (InputState | null)[] = [];
      const [t0, n0] = [sim.time, log.length];
      const was = new Map(foes.map((f) => [f.id, homeward(f)]));
      let [seen, moved, goes, longest, end] = [n0, sim.time, 0, 0, null as Fight['end'] | null];
      while (!end) {
        const events = log.slice(seen);
        seen = log.length;
        if (events.some((e) => e.type === 'hit' && (e.p.damage as number) > 0)) moved = sim.time;
        if (!player.alive()) end = 'died';
        else if (foes.every((f) => f.hp() <= 0)) end = 'won';
        else if (sim.time - moved > 60 || sim.time - t0 > 300) end = 'stuck';
        else {
          queue.push(him.decide(senseFor(sim, player, foes, events)));
          w.step(eye.see(queue.length > lag ? queue.shift()! : null));
          for (const f of foes) { const h = f.hp() > 0 && homeward(f); if (h && !was.get(f.id)) goes++; was.set(f.id, h); }
          longest = Math.max(longest, far(one.pos, player.pos));
        }
      }
      rs.push({ end, secs: sim.time - t0, joined: '', lost: log.slice(n0).filter((e) => e.type === 'playerDamaged').reduce((a, e) => a + (e.p.amount as number), 0) });
      left.push(longest); gave.push(goes);
      await breathe();
    }
    console.log(`KEPT an honest fight beyond the border, ${who}, gap ${GAPS.gap}, seed ${SEED}: ${row(rs).text}; ONE OF THE THREE GAVE UP in the middle of it in ${gave.filter((q) => q > 0).length} of ${N} (${gave.reduce((a, q) => a + q, 0)} times in all); the two at most ${med(left).toFixed(1)} m apart at the median, ${Math.max(...left).toFixed(1)} at the most`);
    expect(rs.length).toBe(N);
  }, T);
});

describe('the knight, the other way round', () => {
  it("THE RUNNER from the knight's post toward the lieutenant's camp: the knight does not come along", async () => {
    const post = PLAIN.spawns.enemies.find((e) => e.id === L)!.pos;
    for (const sprint of [false, true]) {
      let [close, there] = [0, 0];
      const nearest: number[] = [];
      for (let seed = 1; seed <= N; seed++) {
        const rng = new Rng(0x2e61 + seed * 131);
        const w = world(PLAIN, (e) => e.id === H, onGround(PLAIN, 14.5 + rng.range(-0.8, 0.8), 62.4 + rng.range(-0.5, 0.5)), -Math.PI / 2, 99);
        w.step(emptyInput());
        w.wake(H);
        let best = Infinity;
        const look = () => { best = Math.min(best, far(w.by(H).pos, post)); };
        const z = rng.range(50, 58);
        if (run(w, [[5, 59], [-4, z], [-18, z], [-36.8, 53.1]], sprint, 60, look).there) there++;
        wait(w, 15, look); // (he stands by the camp: does the knight come?)
        nearest.push(best);
        if (best <= 20) close++;
        await breathe();
      }
      console.log(`KEPT the runner from the knight at a ${sprint ? 'sprint' : 'run'}: he gets across in ${there} of ${N}; the knight comes within 20 m of the lieutenant's post in ${close} (asked: at most 2 of 20), nearest at the median ${med(nearest).toFixed(0)} m`);
      if (LONG) { expect(there).toBeGreaterThan(N / 2); expect(close).toBeLessThanOrEqual(2); }
    }
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- the gate and the saves
const RED_GATE: XZ = SUMMER_WOOD.sight.from;
const crossed = (w: World) => { const M = SUMMER_TOWN.main; const y = SUMMER_TOWN.bridge.top + 1; const z = (M.z0 + M.z1) / 2; return w.sim.physics.lineOfSight({ x: M.x - 2, y, z }, { x: M.x + 2, y, z }); };
const keepersIn = (e: EnemySpawn) => [L, H, ...MEN].includes(e.id);

describe('the gate', () => {
  it('shut with neither, one or the other down; open once both are, in either order; a living bandit does not hold it', () => {
    for (const order of [[L, H], [H, L]]) {
      const w = world(PLAIN, keepersIn, onGround(PLAIN, ...RED_GATE), 0, 99);
      w.gates.restore();
      const state = () => [w.gates.isOpen(GATE), crossed(w)];
      wait(w, LIFT_CLEAR_S + 1);
      expect(state(), 'neither').toEqual([false, false]);
      w.kill(order[0]);
      wait(w, LIFT_CLEAR_S + 2);
      expect(state(), `only ${order[0]}`).toEqual([false, false]);
      w.kill(order[1]);
      wait(w, LIFT_CLEAR_S + 2);
      expect(MEN.map((id) => w.by(id).hp() > 0), 'his bandits live').toEqual([true, true]);
      expect(state(), `${order[0]}, then ${order[1]}`).toEqual([true, true]);
    }
    console.log('KEPT the gate: shut with neither and with either one down, open with both in either order, two bandits alive');
  }, T);
});

/** a run saved on `level` at the resume point `shrine` (null: none yet), with these dead */
function saved(level: Level, shrine: number | null, killed: number[], opened: number[] = []): RunSave {
  const points = resumePointsOf(level);
  const k = points.findIndex((c) => c.id === shrine);
  const at = k < 0 ? null : points[k];
  const beaten = at ? level.forts.filter((f) => at.pos.z > f.courtyard.max.z || f.id === at.bossExit).map((f) => ({ fortId: f.id })) : [];
  const s: RunSave = {
    v: 1, ...KEY, shrine, shrines: points.slice(0, k + 1).map((c) => c.id), pose: at && { ...at.pos, yaw: 0 }, shape: levelShape(level), time: 600, kills: killed.length, deaths: 1, bosses: 0, beaten,
    rung: [], abilities: [], killed, counted: killed, spent: [], opened, savedAt: 0,
  };
  return provenWins(parseSave(serializeSave(s), KEY)!, level); // (through the store, as every load)
}
/** the page's load, in main.ts's order: the bars, the resume point, the dead out, the player, who stands, the gates */
function load(s: RunSave, who: (e: EnemySpawn) => boolean) {
  const l = structuredClone(PLAIN);
  const sim = new Sim(l, { activation: true });
  const gates = new BarredGates(sim, { opened: s.opened ?? [], warn: () => {}, error: () => {} });
  const route = routeFacts(l, sim.physics);
  const all = l.spawns.enemies.map((e) => ({ ...e }));
  const start = { pos: { ...l.spawns.player }, yaw: l.spawns.playerYaw };
  applySaveToLevel(l, s);
  const last = resumeAt(l, s, route);
  const pt = resumePoint(l, last, start);
  const pose = resolveResumePose(sim.physics, pt, last !== null && last === s.shrine ? resumePoseOf(s, l) : null, start.pos, previousShrinePos(l, pt.shrineId));
  const player = components.createPlayer(sim, l);
  components.spawnSome(sim, l, l.spawns.enemies.filter(who));
  resumePlayer(player, pose.pos, sim.context(emptyInput(), FIXED_DT));
  gates.restore();
  const step = (n: number) => { for (let k = 0; k < n; k++) { sim.step(emptyInput(), FIXED_DT); gates.step(); } };
  return { l, sim, gates, player, last, pt, pose, step, all, start };
}
const living = (sim: Sim) => sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0).map((a) => a.id);

describe('the saves', () => {
  it('one has fallen: loaded again, the gate is shut and the other still holds it', () => {
    for (const [dead, other] of [[L, H], [H, L]]) {
      const r = load(saved(PLAIN, null, [dead]), keepersIn);
      r.step(180);
      expect(r.gates.isOpen(GATE)).toBe(false);
      expect(living(r.sim)).toContain(other);
      expect(living(r.sim)).not.toContain(dead);
    }
  }, T);

  it('both have fallen and the shrine is reached: open, both still fallen, after a load and after a death in the village', () => {
    const c = PLAIN.checkpoints.find((q) => q.id === K.shrine.id)!;
    const near = (e: EnemySpawn) => keepersIn(e) || far(e.pos, c.pos) < 70;
    const w = world(PLAIN, near, onGround(PLAIN, ...RED_GATE), 0, 99);
    w.gates.restore();
    const rewind = worldRewind({ sim: w.sim, level: w.l, player: w.player, gates: w.gates, spawns: w.spawns, runSpawn: { pos: w.l.spawns.player, yaw: 0 } });
    w.kill(L);
    w.kill(H);
    wait(w, LIFT_CLEAR_S + 1);
    expect(w.gates.isOpen(GATE)).toBe(true);
    // he walks through the gateway: the zone behind the bar lights the shrine, nothing before it does
    const tracker = new ShrineTracker(resumePointsOf(w.l), w.sim.physics);
    const reached: { id: number; x: number }[] = [];
    const M = SUMMER_TOWN.main;
    const z = (M.z0 + M.z1) / 2;
    resumePlayer(w.player, { x: M.x - 6, y: w.sim.physics.groundHeight(M.x - 6, z, 27).y, z }, w.sim.context(emptyInput(), FIXED_DT));
    run(w, [[M.x + 9, z]], false, 10, () => {
      const s = tracker.step({ pos: w.player.pos, alive: w.player.alive(), grounded: w.player.motor.grounded }, false);
      if (s) { reached.push({ id: s.id, x: w.player.pos.x }); rewind.take(); }
    });
    expect(reached.map((q) => q.id)).toEqual([K.shrine.id]);
    expect(reached[0].x).toBeGreaterThan(M.x + K.gate.bar);
    // a death in the village
    const { pose } = rewind.rewind(K.shrine.id);
    wait(w, 2);
    expect(far(pose.pos, c.pos)).toBeLessThan(3.5);
    expect([w.gates.isOpen(GATE), crossed(w)]).toEqual([true, true]);
    expect(living(w.sim).filter((id) => id === L || id === H)).toEqual([]);
    // and a load of the same save
    const r = load(saved(PLAIN, K.shrine.id, [...rewind.point.killed], [...rewind.point.opened]), near);
    r.step(120);
    expect(r.last).toBe(K.shrine.id);
    expect(far(r.pose.pos, c.pos)).toBeLessThan(3.5);
    expect(r.gates.isOpen(GATE)).toBe(true);
    expect(living(r.sim).filter((id) => id === L || id === H)).toEqual([]);
    console.log(`KEPT the saves: the shrine lights at x ${reached[0].x.toFixed(1)}, behind the bar at ${M.x}; after a death he stands at ${say(pose.pos)}, after a load at ${say(r.pose.pos)}, the gate open, both keepers fallen`);
  }, T);

  it("a run saved at the River shrine's old id comes back before the gate, on open ground, the gate shut", () => {
    const old = OLD.checkpoints.find((c) => c.name === TOWN_FIGHTS.shrines.outside.name)!;
    const r = load(saved(OLD, old.id, []), keepersIn);
    r.step(120);
    const p = r.pose.pos;
    expect(r.last).not.toBeNull();
    // With fort 1 beaten (required to reach Leg 2's River shrine) and BOSS_EXITS_ON (#668), retired id 8 resolves to 91 ('The Bandit King's fall', bossExit 1), before the shut summer gate.
    expect(r.last).toBe(PLAIN.checkpoints.find((c) => c.bossExit === 1)!.id);
    expect(p.x < SUMMER_TOWN.main.x || p.z < SUMMER_TOWN.main.z0, 'before the gate').toBe(true);
    expect(r.sim.physics.isFree(box3(p.x - 0.35, p.y + 0.1, p.z - 0.35, p.x + 0.35, p.y + 1.7, p.z + 0.35))).toBe(true);
    expect(r.gates.isOpen(GATE)).toBe(false);
    console.log(`KEPT an old save at ${old.id}: he comes back at ${r.last} '${r.pt.name}', ${say(p)}, the gate shut`);
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- at the new shrine
describe('at the shrine behind the gate', () => {
  const village = (e: EnemySpawn) => far(e.pos, xz(K.shrine.at)) < 90 && e.pos.z > 84;

  it('he comes back there and stands still for a minute: nobody of the village notices him', async () => {
    const noticed: string[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const r = load(saved(PLAIN, K.shrine.id, [L, H], [GATE]), village);
      expect(living(r.sim).length).toBeGreaterThan(5);
      // (a load is the same every time, so the runs differ in how much longer than the minute he stands: up to 10 s)
      const steps = Math.round((60 + new Rng(0x1c4b + seed * 977).range(0, 10)) / FIXED_DT);
      for (let k = 0; k < steps; k++) {
        r.step(1);
        const up = r.sim.actors.filter((a) => a.faction === 'enemy' && a.awareness() !== 'unaware');
        if (!up.length) continue;
        noticed.push(`#${seed} ${up.map((a) => `${a.id} ${a.awareness()} from ${far(a.pos, r.player.pos).toFixed(0)} m`).join(', ')} after ${(k * FIXED_DT).toFixed(1)} s`);
        break;
      }
      await breathe();
    }
    console.log(`KEPT standing at the shrine for a minute: unnoticed in ${N - noticed.length} of ${N}${noticed.length ? `; ${noticed.join('; ')}` : ''}`);
    expect(noticed).toEqual([]);
  }, T);

  it('printed only: he sprints past everybody, the gate open, and stands at the shrine for 20 s: the first blow', async () => {
    const [sx, sz] = K.shrine.at;
    const gateAt = TOWN_ROAD.findIndex(([x, z]) => x > -35.5 && z > 130);
    const from = TOWN_ROAD.findIndex(([, z]) => z > RED_GATE[1]);
    const way: XZ[] = [...TOWN_ROAD.slice(from, gateAt + 1).filter((_, i) => i % 2 === 0), [-35, 137.5], [sx, sz]];
    for (let seed = 1; seed <= N; seed++) {
      const at = onGround(PLAIN, way[0][0], way[0][1]);
      // (both keepers have fallen, or the gate would not stand open; everybody else of the leg is in)
      const w = world(PLAIN, (e) => (e.leg === 2 && ![L, H].includes(e.id as never)), at, 0, 99);
      w.gates.restore();
      wait(w, LIFT_CLEAR_S + 1 + new Rng(0x33a1 + seed * 131).range(0, 6));
      const open = w.gates.isOpen(GATE);
      const blows = () => w.log.filter((e) => e.type === 'hit' && e.p.targetId === w.player.id && (e.p.damage as number) > 0);
      const r = run(w, way, true, 90);
      const [t0, before] = [w.sim.time, blows().length];
      wait(w, 20);
      const first = blows()[before];
      const awake = w.foes.filter((a) => a.hp() > 0 && a.awareness() !== 'unaware').map((a) => a.id);
      const whose = first && w.l.spawns.enemies.find((e) => e.id === first.p.attackerId);
      console.log(`KEPT the sprint #${seed}: the gate ${open ? 'open' : 'SHUT'}, ${r.there ? `there in ${r.secs.toFixed(1)} s` : `NOT THERE after ${r.secs.toFixed(1)} s, at ${say(w.player.pos)}`}, ${before} blows on the way; at the shrine the first ${first ? `after ${(first.time - t0).toFixed(1)} s by ${first.p.attackerId} (${whose?.class ?? '?'}, ${first.p.kind})` : 'never lands in 20 s'}; awake then: ${awake.join(', ') || 'nobody'}`);
      expect(open).toBe(true);
      await breathe();
    }
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- the three reds before the gate
// (the Mechanics Lead, 2026-12-23: nobody strikes a player who rests at a shrine, and nobody alert comes within 15 m of it after him)
describe('the three reds before the open gate, all three alive', () => {
  const REDS: readonly number[] = SUMMER_WOOD.camps.find((c) => c.key === K.reds.camp)!.who.map(([id]) => id);
  const S = xz(K.shrine.at);
  const RING = 15;
  /** both keepers have fallen, the gate stands open; the reds and the player are the only ones about */
  const open = (at: Vec3, seed: number, hearts = 99): World => {
    const w = world(PLAIN, (e) => e.id === L || e.id === H || REDS.includes(e.id), at, -Math.PI / 2, hearts);
    w.gates.restore();
    w.kill(L);
    w.kill(H);
    wait(w, LIFT_CLEAR_S + 2 + new Rng(0x33a1 + seed * 131).range(0, 6));
    if (!w.gates.isOpen(GATE)) throw new Error('the gate is shut');
    return w;
  };
  /** what of theirs reached him, or came down, within the ring from `t` on */
  const inRing = (w: World, t: number) => {
    const theirs = new Set(w.log.filter((e) => e.type === 'throw' && REDS.includes(e.p.ownerId as number)).map((e) => e.p.projectileId));
    return {
      blows: w.log.filter((e) => e.type === 'hit' && e.time >= t && REDS.includes(e.p.attackerId as number) && e.p.targetId === w.player.id && (e.p.damage as number) > 0 && far(e.p.pos as Vec3, S) <= RING).length,
      stars: w.log.filter((e) => e.type === 'projectileImpact' && e.time >= t && theirs.has(e.p.projectileId) && far(e.p.pos as Vec3, S) <= RING).length,
    };
  };

  it('he sprints past them to the shrine: no blow and no shuriken within 15 m of it', async () => {
    const gateAt = TOWN_ROAD.findIndex(([x, z]) => x > -35.5 && z > 130);
    const from = TOWN_ROAD.findIndex(([, z]) => z > 104);
    const way: XZ[] = [...TOWN_ROAD.slice(from, gateAt + 1).filter((_, i) => i % 2 === 0), [-35, 137.5], [S.x, S.z]];
    let [there, woke, blows, stars, came, outside] = [0, 0, 0, 0, 0, 0];
    // (the Lead: a star that left the hand while he was still outside the ring may land after he has run in; none may be thrown at him inside it)
    let unfair = 0;
    const fell: string[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const w = open(onGround(PLAIN, way[0][0], way[0][1]), seed);
      let [up, close] = [false, false];
      const look = () => {
        up ||= REDS.some((id) => w.by(id).awareness() === 'alert');
        close ||= REDS.some((id) => far(w.by(id).pos, S) <= RING);
      };
      const path: { t: number; at: Vec3 }[] = [];
      if (run(w, way, true, 60, () => { look(); path.push({ t: w.sim.time, at: { ...w.player.pos } }); }).there) there++;
      wait(w, 20, look);
      const r = inRing(w, 0);
      // (where each star within the ring came down, and where he was when it left the hand)
      for (const e of w.log) if (e.type === 'projectileImpact' && far(e.p.pos as Vec3, S) <= RING) {
        const t = w.log.find((q) => q.type === 'throw' && q.p.projectileId === e.p.projectileId && REDS.includes(q.p.ownerId as number));
        if (!t) continue;
        const was = path.reduce((a, b) => (Math.abs(b.t - t.time) < Math.abs(a.t - t.time) ? b : a));
        if (far(was.at, S) <= RING) unfair++;
        fell.push(`#${seed} ${t.p.ownerId} from ${say(t.p.pos as Vec3)} at him at ${say(was.at)}, down at ${say(e.p.pos as Vec3)}, ${far(e.p.pos as Vec3, S).toFixed(1)} m from the shrine`);
      }
      blows += r.blows; stars += r.stars;
      outside += w.log.filter((e) => e.type === 'hit' && e.p.targetId === w.player.id && (e.p.damage as number) > 0).length - r.blows;
      if (up) woke++;
      if (close) came++;
      await breathe();
    }
    console.log(`KEPT past the three reds at a sprint, the gate open: there in ${there} of ${N}, they woke in ${woke}; within 15 m of the shrine ${blows} blows, a red in ${came}, ${unfair} shurikens thrown at him there (asked: none), ${stars} came down there in all; on the way before it he is struck ${outside} times in all${fell.length ? `; ${fell.join('; ')}` : ''}`);
    if (LONG) { expect(there).toBe(N); expect(woke, 'a run past sleeping men proves nothing').toBeGreaterThan(N / 2); expect([blows, unfair, came]).toEqual([0, 0, 0]); }
  }, T);

  it('he rests at the shrine for a minute, the three alert outside: not struck, none of them inside the gate', async () => {
    let [struck, inside, near] = [0, 0, Infinity];
    for (let seed = 1; seed <= N; seed++) {
      const w = open(onGround(PLAIN, S.x, S.z), seed);
      for (const id of REDS) w.wake(id);
      expect(REDS.map((id) => w.by(id).awareness())).toEqual(REDS.map(() => 'alert'));
      let came = false;
      const t = w.sim.time;
      wait(w, 60, () => {
        for (const id of REDS) { const p = w.by(id).pos; near = Math.min(near, far(p, S)); came ||= p.x > SUMMER_TOWN.main.x; }
      });
      if (w.log.some((e) => e.type === 'hit' && e.time >= t && e.p.targetId === w.player.id && (e.p.damage as number) > 0)) struck++;
      if (came) inside++;
      await breathe();
    }
    console.log(`KEPT resting at the shrine for a minute, the three alert outside: struck in ${struck} of ${N}, one of them inside the gate in ${inside} (asked: none); the nearest any came to the shrine ${near.toFixed(1)} m`);
    if (LONG) expect([struck, inside]).toEqual([0, 0]);
  }, T);

  // INSIDE THE GATE: the timber stacks on their bank hide them (`K.reds.stacks`), and the arch of the gate's bridge helps. Whoever moves the men, the
  // stacks or the bridge runs it again. ON TOP OF THE BRIDGE he looks over the stacks, and stands within the 18 m they throw
  for (const inside of [true, false]) it(inside ? 'from inside the gate he throws at them for a minute: none dies without having thrown back' : 'from the top of the bridge he throws at them for a minute: they answer, none dies without having thrown', async () => {
    const ph = new PhysicsWorld(PLAIN);
    const M = SUMMER_TOWN.main;
    const men = REDS.map((id) => PLAIN.spawns.enemies.find((e) => e.id === id)!.pos);
    // (alert, they come to the edge of their ground: he may stand anywhere he can aim at a man at his post, or at one standing there)
    const [, bz0, bx1, bz1] = K.reds.box;
    const edge: Vec3[] = [];
    for (let z = bz0 + 0.5; z < bz1; z += 1) { const q = { x: bx1 - 0.3, y: ph.terrainHeight(bx1 - 0.3, z), z }; if (standable(ph, q)) edge.push(q); }
    const marks = [...men, ...edge].map((q) => ({ ...q, y: q.y + 1 }));
    const all: { at: Vec3; sees: boolean }[] = [];
    // (the gateway of `ph` is barred, so the lines are asked with the bar taken out)
    const open1 = structuredClone(PLAIN);
    const bars = open1.barredGates!.find((g) => g.id === GATE)!.bar;
    const mid = (a: number, b: number) => (a + b) / 2;
    open1.solids = open1.solids.filter(({ box: b }) => {
      const [x, y, z] = [mid(b.min.x, b.max.x), mid(b.min.y, b.max.y), mid(b.min.z, b.max.z)];
      return !bars.some((q) => x > q.min.x && x < q.max.x && y > q.min.y && y < q.max.y && z > q.min.z && z < q.max.z);
    });
    const sight = new PhysicsWorld(open1);
    const B = SUMMER_TOWN.bridge;
    const [X0, X1, Z0, Z1] = inside ? [M.x + 1, -12, M.z0 - 4, M.z1 + 4] : [-50, -43, M.z0 + 0.8, M.z1 - 0.8];
    for (let x = X0; x <= X1; x += 0.5) for (let z = Z0; z <= Z1; z += 0.5) {
      const p = { x, y: ph.groundHeight(x, z, B.top + 1).y, z };
      if (standable(ph, p)) all.push({ at: p, sees: marks.some((q) => sight.lineOfSight({ ...p, y: p.y + 1.1 }, q) && sights(sight, p, q)) });
    }
    const clear = all.filter((p) => p.sees);
    const from = clear.length ? clear : all;
    let [thrown, hits, dead, mute, back, closest] = [0, 0, 0, 0, 0, Infinity];
    const off: number[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const rng = new Rng(0x51d3 + seed * 977);
      const w = open(rng.pick(from).at, seed);
      const eye = new GameEye(w.sim.physics, w.player, w.l.spawns.playerYaw);
      const rest = eye.cam.pitch;
      for (const id of REDS) w.wake(id);
      const t = w.sim.time;
      let [next, seen, silent] = [t + rng.range(0, 1), w.log.length, false];
      const gone = new Set<number>();
      while (w.sim.time - t < 60 && w.player.alive() && gone.size < REDS.length) {
        const living = REDS.filter((id) => w.by(id).hp() > 0).map((id) => w.by(id));
        const s = senseFor(w.sim, w.player, living, w.log.slice(seen));
        seen = w.log.length;
        if (s.ammo <= 0) w.player.combat.refill(); // (the bell's own refill, without its hearts)
        const marks = s.enemies.filter((v) => w.sim.physics.lineOfSight(s.chest(s.me), s.chest(v)) && w.sim.physics.lineOfSight({ ...eye.cam.position }, s.chest(v))).sort((a, b) => s.dist(a) - s.dist(b));
        const mark = marks[0] ?? s.enemies[0];
        const go = marks.length > 0 && s.t >= next && s.ammo > 0;
        if (go) { next = s.t + COMBAT.throwCooldown + rng.range(0.02, 0.2); off.push(s.dist(mark)); }
        w.step(eye.see(mark ? crosshair(eye, rest, s.aim(s.chest(mark), [], go ? ['throw'] : []), s.chest(mark)) : null));
        for (const id of REDS) if (!gone.has(id)) closest = Math.min(closest, starTo(w, w.by(id).pos));
        for (const id of REDS) if (!gone.has(id) && w.by(id).hp() <= 0) {
          gone.add(id);
          if (!w.log.some((e) => e.type === 'throw' && e.p.ownerId === id)) silent = true;
        }
      }
      thrown += w.log.filter((e) => e.type === 'throw' && e.p.ownerId === w.player.id).length;
      hits += w.log.filter((e) => e.type === 'hit' && e.p.attackerId === w.player.id && e.p.kind === 'shuriken' && REDS.includes(e.p.targetId as number)).length;
      back += w.log.filter((e) => e.type === 'throw' && REDS.includes(e.p.ownerId as number)).length;
      dead += gone.size;
      if (silent) mute++;
      await breathe();
    }
    console.log(`KEPT throwing at the three from ${inside ? 'inside the gate' : 'the top of the bridge'} for a minute: ${clear.length} of ${all.length} places there see one at his post or at the edge of their ground, all three alert as it begins; ${thrown} thrown, his crosshair on the chest of the nearest he sees, the nearest star ${closest.toFixed(1)} m from one; he throws from ${off.length ? `${Math.min(...off).toFixed(1)} to ${Math.max(...off).toFixed(1)}` : 'no'} m, median ${med(off).toFixed(1)} (a red throws up to ${NINJA.throwRangeMax} m); ${hits} hit, ${dead} dead in ${N} runs, they threw back ${back}; ONE DEAD WITHOUT HAVING THROWN in ${mute} (asked: ${inside ? 'at most 2 of 20' : 'none'})${thrown ? '' : '; HE NEVER HAD A LINE'}`);
    if (thrown) expect(closest, 'stars that never came near a man prove nothing').toBeLessThanOrEqual(NEAR);
    if (inside) expect(clear.map((q) => say(q.at)), 'places inside from which he can aim at one').toEqual([]);
    if (LONG) expect(mute).toBeLessThanOrEqual(2);
  }, T);

  // THE ROOFS inside the gate, from which part of their ground is seen. They shed him (`slideTop`); but a touch gives him his double jump back. So: a man who
  // slides, and one who hops and steers for the same spot for as long as it holds him, both throwing as fast as the game lets them
  for (const hops of [false, true]) it(`from the roofs inside the gate he throws at them, ${hops ? 'hopping to stay up' : 'sliding off'}`, async () => {
    const M = SUMMER_TOWN.main;
    const low = SUMMER_TOWN.bridge.top + 2;
    const at0 = onGround(PLAIN, S.x, S.z);
    const ph = open(at0, 1).sim.physics; // (the gate stands open in it)
    const [x0, z0, , z1] = K.reds.box;
    const own: Vec3[] = [];
    for (let x = x0 + 0.5; x < K.reds.stacks.x[0] - 0.3; x += 1.5) for (let z = z0 + 0.5; z < z1; z += 1.5) own.push({ x, y: ph.terrainHeight(x, z) + 1, z });
    const seen: Vec3[] = [];
    let all = 0;
    for (let x = M.x + 1; x <= -10; x += 0.5) for (let z = 127; z <= 156; z += 0.5) for (const y of new Set([30, 40].map((from) => ph.groundHeight(x, z, from).y))) {
      if (y < low || y > M.head || !ph.isFree(box3(x - 0.35, y + 0.1, z - 0.35, x + 0.35, y + 1.7, z + 0.35))) continue;
      all++;
      if (own.some((q) => ph.lineOfSight({ x, y: y + 1.1, z }, q))) seen.push({ x, y, z });
    }
    let [runs, thrown, hits, dead, mute, back, closest] = [0, 0, 0, 0, 0, 0, Infinity];
    const [up, off, each]: number[][] = [[], [], []];
    for (let k = 0; k < seen.length; k += LONG ? 1 : 3) {
      const p = seen[k];
      const w = open(at0, k + 1);
      for (const id of REDS) w.wake(id);
      w.player.respawn({ ...p, y: p.y + 0.05 }, w.sim.context(emptyInput(), FIXED_DT));
      const eye = new GameEye(w.sim.physics, w.player, -Math.PI / 2);
      const rest = eye.cam.pitch;
      const t = w.sim.time;
      let [next, from, above, n, silent] = [t, w.log.length, 0, 0, false];
      let stars = 0; // (that left his hand up there)
      const gone = new Set<number>();
      // (till he is down among the houses, 12 s at most)
      for (; w.sim.time - t < 12 && w.player.pos.y > low - 1 && gone.size < REDS.length; n++) {
        const s = senseFor(w.sim, w.player, REDS.filter((id) => w.by(id).hp() > 0).map((id) => w.by(id)), w.log.slice(from));
        from = w.log.length;
        if (s.ammo <= 0) w.player.combat.refill();
        const mark = s.enemies.filter((v) => w.sim.physics.lineOfSight(s.chest(s.me), s.chest(v))).sort((a, b) => s.dist(a) - s.dist(b))[0] ?? s.enemies[0];
        const go = !!mark && s.t >= next && s.ammo > 0 && w.sim.physics.lineOfSight(s.chest(s.me), s.chest(mark));
        if (go) { next = s.t + COMBAT.throwCooldown + 0.02; off.push(s.dist(mark)); }
        const i = mark ? crosshair(eye, rest, s.aim(s.chest(mark), [], go ? ['throw'] : []), s.chest(mark)) : emptyInput();
        if (hops) {
          const [dx, dz] = [p.x - w.player.pos.x, p.z - w.player.pos.z];
          const a = Math.atan2(dx, dz) - i.cameraYaw;
          if (Math.hypot(dx, dz) > 0.2) i.move = { x: -Math.sin(a), y: Math.cos(a) };
          i.pressed.jump = n % 14 === 0;
          i.down.jump = n % 14 < 8;
        }
        w.step(eye.see(i));
        if (w.player.pos.y > low) above += FIXED_DT;
        stars = w.log.filter((e) => e.time >= t && e.type === 'throw' && e.p.ownerId === w.player.id).length;
        for (const id of REDS) if (!gone.has(id)) {
          closest = Math.min(closest, starTo(w, w.by(id).pos));
          if (w.by(id).hp() > 0) continue;
          gone.add(id);
          if (!w.log.some((e) => e.type === 'throw' && e.p.ownerId === id)) silent = true;
        }
      }
      // (what is still in the air comes down)
      wait(w, 4, () => { for (const id of REDS) if (w.by(id).hp() > 0) closest = Math.min(closest, starTo(w, w.by(id).pos)); });
      for (const id of REDS) if (w.by(id).hp() <= 0 && !gone.has(id)) { gone.add(id); if (!w.log.some((e) => e.type === 'throw' && e.p.ownerId === id)) silent = true; }
      const mine = w.log.filter((e) => e.time >= t);
      thrown += mine.filter((e) => e.type === 'throw' && e.p.ownerId === w.player.id).length;
      hits += mine.filter((e) => e.type === 'hit' && e.p.attackerId === w.player.id && e.p.kind === 'shuriken' && REDS.includes(e.p.targetId as number)).length;
      back += mine.filter((e) => e.type === 'throw' && REDS.includes(e.p.ownerId as number)).length;
      dead += gone.size; if (silent) mute++;
      runs++; up.push(above); each.push(stars);
      await breathe();
    }
    console.log(`KEPT on the roofs inside the gate, ${hops ? 'hopping' : 'sliding'}: ${seen.length} of ${all} spots up there see some of the three reds' ground; ${runs} runs from them: up there ${up.length ? `${med(up).toFixed(1)} s at the median, ${Math.max(...up).toFixed(1)} at the longest; ${med(each)} stars in that time at the median, ${Math.max(...each)} at the most` : 'never'}; ${thrown} thrown in all, his crosshair on the chest of a red he has a line to${off.length ? `, from ${Math.min(...off).toFixed(0)} to ${Math.max(...off).toFixed(0)} m` : ''}, the nearest star ${closest.toFixed(1)} m from one; ${hits} hit, ${dead} dead, they threw back ${back}; one dead without having thrown in ${mute}`);
    expect(all, 'no roof was found').toBeGreaterThan(0);
    if (thrown) expect(closest, 'stars that never came near a man prove nothing').toBeLessThanOrEqual(NEAR);
    expect(mute * 10, 'dead without having thrown: at most 2 of 20').toBeLessThanOrEqual(runs);
  }, T);

  it('the timber stacks: he slides off their tops everywhere, is not held between them and the river, and the road to the bridge is as wide as before', async () => {
    const { x: [x0, x1], z, h } = K.reds.stacks;
    const [za, zb] = [z[0], z[z.length - 1]];
    const held: string[] = [];
    let [drops, longest] = [0, 0];
    const over = (q: number) => h[Math.max(0, z.findIndex((e) => e > q) - 1)]; // (each stack its own height)
    for (let q = za + 0.2; q < zb; q += LONG ? 0.25 : 1) for (const x of [x0 + 0.1, (x0 + x1) / 2, x1 - 0.1]) for (const keys of ['none', 'along', 'back along'] as const) {
      const under = new PhysicsWorld(PLAIN).terrainHeight(x, q);
      const w = world(PLAIN, () => false, { x, y: under + over(q) + 1.2, z: q }, 0, 99);
      drops++;
      let up = 0;
      for (let k = 0; k < 4 / FIXED_DT; k++) {
        const i = emptyInput();
        if (keys !== 'none') { i.cameraYaw = keys === 'along' ? 0 : Math.PI; i.move = { x: 0, y: 1 }; i.down.forward = i.down.sprint = true; i.held.sprint = k * FIXED_DT; }
        w.step(i);
        // (up there: his feet nearer to the top than to the ground, and over the stacks or against them)
        const p = w.player.pos;
        if (p.y - w.sim.physics.terrainHeight(p.x, p.z) > 2.6 - 0.8 && p.x > x0 - 0.6 && p.x < x1 + 0.6 && p.z > za - 0.6 && p.z < zb + 0.6) up += FIXED_DT;
      }
      longest = Math.max(longest, up);
      if (up > 1.5) held.push(`${say({ x, z: q })} ${keys}: ${up.toFixed(1)} s`);
      if (drops % 40 === 0) await breathe();
    }
    // between the stacks and the river: he walks out to the bridge's foot
    const out: string[] = [];
    let walks = 0;
    const ph = new PhysicsWorld(PLAIN);
    for (let q = za + 0.5; q < zb; q += 1.5) {
      const at = { x: x1 + 0.6, y: ph.terrainHeight(x1 + 0.6, q), z: q };
      if (!standable(ph, at)) continue;
      walks++;
      const w = world(PLAIN, () => false, at, 0, 99);
      if (!run(w, [[x1 + 0.6, zb + 0.6], [x1 - 0.2, zb + 2]], false, 15).there) out.push(`${say(at)}, he got to ${say(w.player.pos)}`);
    }
    // the road's four metres before the bridge: free, as wide as the bridge
    const M = SUMMER_TOWN.main;
    const narrow = PLAIN.solids.filter((q) => q.tag === 'log-pile' && q.box.max.x > -60 && q.box.min.x < -53 && q.box.max.z > M.z0 - 0.5 && q.box.min.z < M.z1 + 0.5);
    console.log(`KEPT the timber stacks: ${drops} drops on their tops, up there ${longest.toFixed(1)} s at the longest (asked: 1.5); held in ${held.length}${held.length ? `: ${held.slice(0, 6).join('; ')}` : ''}; between them and the river ${walks} starts, not out in ${out.length}${out.length ? `: ${out.slice(0, 4).join('; ')}` : ''}`);
    expect(narrow.map((q) => q.box)).toEqual([]);
    expect(walks).toBeGreaterThan(3);
    expect(held).toEqual([]);
    expect(out).toEqual([]);
  }, T);

  it('printed only: the fight with the three, before the stacks and with them, 4 hearts and 3 shurikens', async () => {
    // before: the same built level without the stacks, their ground and their posts as they were
    const BEFORE = structuredClone(PLAIN);
    const st = K.reds.stacks;
    BEFORE.solids = BEFORE.solids.filter((q) => !(q.tag === 'log-pile' && q.box.min.x > st.x[0] - 0.1 && q.box.max.x < st.x[1] + 0.1 && q.box.min.z > st.z[0] - 0.1));
    expect(PLAIN.solids.length - BEFORE.solids.length).toBe(st.z.length - 1);
    for (const e of BEFORE.spawns.enemies) if (REDS.includes(e.id)) {
      e.guardBox!.max.z = 142;
      e.pos = { ...OLD.spawns.enemies.find((q) => q.id === e.id)!.pos };
    }
    for (const who of ['decent', 'ordinary'] as const) for (const [what, l] of [['BEFORE the stacks', BEFORE], ['WITH them', PLAIN]] as const) {
      const rs: Fight[] = [];
      for (let seed = 1; seed <= N; seed++) {
        const rng = new Rng(0x3d17 + seed * 131);
        const at = onGround(l, -59.4 + rng.range(-0.8, 0.8), 119.5 + rng.range(-0.8, 0.8));
        const w = world(l, (e) => REDS.includes(e.id), at, 0);
        const foes = REDS.map((id) => w.by(id));
        const eye = new GameEye(w.sim.physics, w.player, 0);
        const him = stretchPlayerV2(who, { eye, seed, physics: w.sim.physics, view: viewOf(foes) });
        const lag = lagFrames(seed);
        const queue: (InputState | null)[] = [];
        w.step(eye.see(null));
        w.wake(REDS[0]);
        let [seen, moved, end] = [0, w.sim.time, null as Fight['end'] | null];
        while (!end) {
          const events = w.log.slice(seen);
          seen = w.log.length;
          if (events.some((e) => e.type === 'hit' && (e.p.damage as number) > 0)) moved = w.sim.time;
          if (!w.player.alive()) end = 'died';
          else if (foes.every((f) => f.hp() <= 0)) end = 'won';
          else if (w.sim.time - moved > 60 || w.sim.time > 300) end = 'stuck';
          else {
            queue.push(him.decide(senseFor(w.sim, w.player, foes, events)));
            w.step(eye.see(queue.length > lag ? queue.shift()! : null));
          }
        }
        rs.push({ end, secs: w.sim.time, joined: '', lost: w.log.filter((e) => e.type === 'playerDamaged').reduce((a, e) => a + (e.p.amount as number), 0) });
        await breathe();
      }
      console.log(`KEPT the fight with the three reds, ${who}, ${what}, printed only: ${row(rs).text}`);
      expect(rs.length).toBe(N);
    }
  }, T);
});

// THE OLD HOUSES' ROOFS hold him, and from the high ones he may leave the village over the south wall (the Mechanics Lead, 2026-12-23: accepted by name). So
// they must be no shooting stand: in a minute of throwing from there, over the wall or inside it, nobody who is aware of him dies without having begun an answer
// (at most 2 of 20). A FIRST STRIKE is counted apart (the Lead): struck unaware and dead within 1.5 s, as from any other place in the game; it costs two stars of three
describe("from the village's three high roofs", () => {
  const ROOFS = [['the bell tower', [25, 88, 32, 94]], ['the lodging house', [34.5, 87, 43.5, 99]], ['the teahouse', [10, 89.5, 18, 98.5]]] as const;
  for (const [name, [x0, z0, x1, z1]] of ROOFS) it(`${name}: a minute of throwing at whoever he sees`, async () => {
    const ph = new PhysicsWorld(FOUR);
    const spots: Vec3[] = [];
    for (let x = x0; x <= x1; x += 0.5) for (let z = z0; z <= z1; z += 0.5) {
      const p = { x, y: ph.groundHeight(x, z, 45).y, z };
      if (p.y > 26.5 && standable(ph, p)) spots.push(p);
    }
    expect(spots.length, 'he can stand up there').toBeGreaterThan(0);
    const folk = FOUR.spawns.enemies.filter((e) => far(e.pos, spots[0]) < 60);
    const eye1 = (p: Vec3) => ({ ...p, y: p.y + 1.1 });
    const sees = (p: Vec3) => folk.filter((e) => ph.lineOfSight(eye1(p), { ...e.pos, y: e.pos.y + 1 }) && sights(ph, p, { ...e.pos, y: e.pos.y + 1 })).map((e) => e.id);
    // (from the places that see most people at their posts, the highest first)
    const best = spots.map((p) => ({ p, ids: sees(p) })).sort((a, b) => b.ids.length - a.ids.length || b.p.y - a.p.y).slice(0, 6);
    let [thrown, hits, dead, mute, closest, driven] = [0, 0, 0, 0, Infinity, 0];
    const said: string[] = [];
    const strikes: string[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const rng = new Rng(0x7f21 + seed * 611);
      const at = rng.pick(best).p;
      const w = world(FOUR, (e) => folk.some((f) => f.id === e.id), at, rng.range(-Math.PI, Math.PI), 99);
      const eye = new GameEye(w.sim.physics, w.player, w.l.spawns.playerYaw);
      const rest = eye.cam.pitch;
      let [next, seen, silent] = [rng.range(0.3, 1), 0, false];
      const gone = new Set<number>();
      /** the first hit on each, and how far off he was then */
      const struck = new Map<number, { t: number; d: number; unaware: boolean }>();
      const came = new Set<number>();
      while (w.sim.time < 60 && w.player.alive()) {
        const living = w.foes.filter((f) => f.hp() > 0);
        if (!living.length) break;
        const q = senseFor(w.sim, w.player, living, w.log.slice(seen));
        seen = w.log.length;
        if (q.ammo <= 0) w.player.combat.refill();
        const marks = q.enemies.filter((v) => w.sim.physics.lineOfSight(q.chest(q.me), q.chest(v)) && w.sim.physics.lineOfSight({ ...eye.cam.position }, q.chest(v))).sort((a, b) => q.dist(a) - q.dist(b));
        const mark = marks[0];
        const go = !!mark && q.t >= next && q.ammo > 0;
        if (go) next = q.t + COMBAT.throwCooldown + rng.range(0.02, 0.2);
        const asleep = new Set(living.filter((f) => f.awareness() === 'unaware').map((f) => f.id));
        w.step(eye.see(mark ? crosshair(eye, rest, q.aim(q.chest(mark), [], go ? ['throw'] : []), q.chest(mark)) : null));
        for (const f of living) {
          closest = Math.min(closest, starTo(w, f.pos));
          const h = struck.get(f.id);
          if (!h && w.log.slice(seen).some((e) => e.type === 'hit' && e.p.targetId === f.id && (e.p.damage as number) > 0)) struck.set(f.id, { t: w.sim.time, d: far(f.pos, w.player.pos), unaware: asleep.has(f.id) });
          if (h && far(f.pos, w.player.pos) < h.d - 3) came.add(f.id);
          // (or he had come before the first star: he stands 3 m nearer than his post does. The squad's man climbs up to him)
          const post = folk.find((e) => e.id === f.id)!.pos;
          if (far(f.pos, w.player.pos) < far(post, w.player.pos) - 3) came.add(f.id);
          if (f.hp() <= 0 && !gone.has(f.id)) {
            gone.add(f.id);
            const began = came.has(f.id) || w.log.some((e) => (e.type === 'throw' && e.p.ownerId === f.id) || (e.type === 'enemyTelegraph' && e.p.enemyId === f.id) || (e.type === 'deflect' && e.p.targetId === f.id));
            const s1 = struck.get(f.id);
            const first = !s1 ? asleep.has(f.id) : s1.unaware && w.sim.time - s1.t <= 1.5;
            if (!began && first) strikes.push(`${f.id}`);
            else if (!began) { silent = true; said.push(`#${seed} ${f.id} from ${say(at)}, ${struck.get(f.id)?.d.toFixed(0) ?? '?'} m off, ${(w.sim.time - (struck.get(f.id)?.t ?? w.sim.time)).toFixed(1)} s after the first hit`); }
          }
        }
        if (w.player.pos.y < at.y - 2.5) { driven++; break; } // (off the roof: that is over)
      }
      thrown += w.log.filter((e) => e.type === 'throw' && e.p.ownerId === w.player.id).length;
      hits += w.log.filter((e) => e.type === 'hit' && e.p.attackerId === w.player.id && e.p.kind === 'shuriken').length;
      dead += gone.size;
      if (silent) mute++;
      await breathe();
    }
    console.log(`KEPT from ${name}: ${spots.length} places to stand, up to ${Math.max(...spots.map((q) => q.y)).toFixed(1)} m; the best sees ${best[0].ids.length} at their posts (${best[0].ids.join(' ') || 'nobody'}); ${thrown} thrown, ${hits} hit, the nearest star ${closest.toFixed(1)} m from one; ${dead} dead in ${N} runs, he was off the roof in ${driven}; ${strikes.length} first strikes${strikes.length ? ` (${[...new Set(strikes)].map((q) => `${q}: ${strikes.filter((v) => v === q).length}`).join(', ')})` : ''}; ONE AWARE OF HIM DEAD WHO HAD BEGUN NO ANSWER in ${mute} (asked: at most 2 of 20)${said.length ? `: ${said.slice(0, 10).join('; ')}` : ''}`);
    if (thrown) expect(closest, 'stars that never came near a man prove nothing').toBeLessThanOrEqual(NEAR);
    if (LONG) expect(mute).toBeLessThanOrEqual(2);
  }, T);
});

