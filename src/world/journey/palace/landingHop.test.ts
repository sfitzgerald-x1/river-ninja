// ON THE LANDING BEFORE GATE 11's DOOR, AND WHAT IT DOES TO THE ENEMIES (the Mechanics Lead's condition for lowering it): the landing (x 14.5 to 17,
// z 785.8 to 788.6, up a stair from the east) went from 70.5 to 68.9, and so from just above the gate box's court (its top 70.4) to inside it. Behind the
// door five treads go up to the wall walk round it on three sides, a bowl in the walk's deck (x 13.5 to 18.5, z 788.6 to 790.1).
// With the real player, the real enemies and the real gates, on the level as it is (NEW) and with the old landing (OLD, `PALACE_STAGES.lowLanding` off):
//   (1) before a fight he stands on it, walks half down its stair and back, twice: nobody wakes who did not wake with the old one;
//   (2) the same while he rests on it for 60 s;
//   (3) in a fight he goes up onto it and down again: none of the four is dragged out of the court, healed or lost, and no gate moves;
//   (4) he stands on it while the four die: the gates count them right, open after the last, and let him through onto the wall walk;
//   (5) no white of the drill yard behind the door ever arrives on it;
//   (6) no white that comes after him along the wall walk, close to the wall, is stopped at the door's jamb or in the bowl behind it;
//   (7) he gets past the bowl everywhere, both ways: along the wall, through its middle, and beside it on the 1.5 m before the merlon; a heavy beside it.
import { afterAll, describe, expect, it } from 'vitest';
import { BarredGates, LIFT_CLEAR_S } from '../../../core/barredGates';
import type { Actor, EnemySpawn, InputState, Level, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { STEER, type SteerResult } from '../../../mechanics/enemies';
import { isHeavy } from '../../../mechanics/heavy';
import { isPhantom, type PhantomActor } from '../../../mechanics/phantom';
import type { Player } from '../../../mechanics/player';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { HEAVY, NINJA } from '../../../mechanics/shared/tuning';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { DRILL_YARD } from './drillYard';
import { asBuilt } from './lift.testkit';
import { LADDER } from './kit';
import { PALACE_STAGES } from './palace';

const T = { timeout: 1_800_000 };
/** `on` false: the landing at the wall walk's own height, as before; nothing else differs */
function built(on: boolean): Level {
  const was = PALACE_STAGES.lowLanding;
  PALACE_STAGES.lowLanding = on;
  try { return asBuilt(() => buildJourney(1)); } finally { PALACE_STAGES.lowLanding = was; }
}
interface Built { name: 'NEW' | 'OLD'; level: Level; landing: number }
const NEW: Built = { name: 'NEW', level: built(true), landing: DRILL_YARD.w1Door.landing };
const OLD: Built = { name: 'OLD', level: built(false), landing: LADDER.deck };

type Foe = Actor & { groupId?: number; notice(ctx: unknown, at: Vec3, why: string): void };
/** `OLD_RUNS`: of the rows where the old landing is only printed, not judged (3 and 5), to keep the file near 40 minutes of game time */
const RUNS = 20, OLD_RUNS = 5, REST = 60;
const BOX = 500, REDS = 501, WHITES = 502;
/** the gate box's three gates: they lift together */
const GATES = [1, 11, 12];
/** the landing with its stair, seen from above; the landing alone ends at `edge` */
const STAIR = { x0: 14.5, x1: 22, z0: 785.8, z1: 788.6, edge: 17 };
const SPOT = { x: 15.9, z: 786.8 }, FOOT = { x: 24, z: 786.8 }, FLOOR = { x: 20, z: 782 }, WALK = { x: 16, z: 790.8 };
/** a body that moves farther than this in one step has not walked there (a white's leap makes 0.4 m a step at most) */
const JUMPED = 1;
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const onStair = (p: Vec3) => p.x >= STAIR.x0 && p.x <= STAIR.x1 && p.z >= STAIR.z0 && p.z <= STAIR.z1;
/** each run differs: how far into their rounds the enemies are, the way he faces, how long he stays (1 to 5 s, in mixed order) */
const phase = (n: number) => 0.3 + n * 0.1, facing = (n: number) => (n * 2 * Math.PI) / RUNS;
const share = (n: number) => ((n * 7) % RUNS) / (RUNS - 1), stay = (n: number) => 1 + 4 * share(n);
const range = (v: number[]) => (v.length ? `${Math.min(...v).toFixed(1)}…${Math.max(...v).toFixed(1)}` : '—');
const faults = (bad: string[]) => [...new Set(bad)].slice(0, 10);
const courtOf = (b: Built) => b.level.barredGates!.find((g) => g.id === 1)!.court;

let simulated = 0;
afterAll(() => console.log(`LANDING HOP simulated ${(simulated / 60).toFixed(1)} minutes of game time`));

function world(b: Built, at: Vec3, yaw: number, groups: number[], opened: number[]) {
  const L = structuredClone(b.level);
  L.spawns.player = { ...at };
  L.spawns.playerYaw = yaw;
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Player;
  const warnings: string[] = [], watchers: (() => void)[] = [];
  const gates = new BarredGates(sim, { opened, warn: (m) => warnings.push(m) });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e: EnemySpawn) => groups.includes(e.groupId)));
  // (a restored run: judged with its enemies in place, as the game does; a fresh one is never restored)
  if (opened.length) gates.restore();
  // (room to be hit in, filled up again after every step: what is measured is what the enemies do, not how he fares)
  Object.assign(player.health, { max: 99, hp: 97 });
  const raw = sim.step.bind(sim);
  sim.step = (input, dt) => {
    const c = raw(input, dt);
    gates.step();
    simulated += dt;
    if (player.health.hp > 0) player.health.hp = 97;
    for (const f of watchers) f();
    return c;
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const of = (...g: number[]) => (sim.actors as unknown as Foe[]).filter((a) => a.groupId !== undefined && g.includes(a.groupId) && a.hp() > 0);
  const still = (): InputState => {
    const i = emptyInput(), y = player.view().yaw, p = player.pos;
    i.cameraYaw = y;
    i.cameraPos = { x: p.x - 5 * Math.sin(y), y: p.y + 2.2, z: p.z - 5 * Math.cos(y) };
    i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
    return i;
  };
  const wait = (s: number, until?: () => boolean): boolean => {
    for (let n = Math.round(s / FIXED_DT); n > 0; n--) { if (until?.()) return true; sim.step(still(), FIXED_DT); }
    return until?.() ?? true;
  };
  const kill = (a: Foe) => wait(5, () => {
    if (a.hp() > 0) deliverHit(ctx(), a, makeHit(player as unknown as Actor, a, { kind: 'swipe', damage: 9999, knockback: 0, heavy: true }));
    return a.hp() <= 0;
  });
  /** he walks from where he is through these points; what stopped him, or null */
  const go = (points: { x: number; z: number }[], arrive = 0.6): string | null =>
    driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, ...points], { legTimeout: 6, arrive }).failure;
  const onLanding = () => onStair(player.pos) && player.pos.x <= STAIR.edge && Math.abs(player.pos.y - b.landing) < 0.1 && player.motor.grounded;
  /** (knocked down beside the stair he walks round its foot, not into its side) */
  const round = () => (player.pos.z < STAIR.z0 && player.pos.x < STAIR.x1 ? [{ x: 23.5, z: 784 }] : []);
  /** up the stair onto the landing, three tries (they hit him on the way); is he there? */
  const up = (): boolean => {
    for (let k = 0; k < 3 && !onLanding(); k++) {
      go(onStair(player.pos) && player.pos.y > b.landing - 2 ? [SPOT] : [...round(), FOOT, SPOT]);
      wait(0.5, onLanding);
    }
    return onLanding();
  };
  /** down the stair and back to the court's floor, three tries */
  const down = (): string | null => {
    let why: string | null = null;
    for (let k = 0; k < 3; k++) if ((why = go(onStair(player.pos) ? [FOOT, FLOOR] : [...round(), FLOOR])) === null) return null;
    return why;
  };
  return { sim, player, gates, warnings, ctx, of, wait, kill, go, up, down, onLanding, watch: (f: () => void) => void watchers.push(f) };
}
type World = ReturnType<typeof world>;

const landingOf = (b: Built): Vec3 => ({ ...SPOT, y: b.landing });
/** the court's floor at a place clear of the stair (from under the walls' tops) */
const floorAt = (b: Built, p: { x: number; z: number }): Vec3 => ({ ...p, y: new PhysicsWorld(b.level).groundHeight(p.x, p.z, 69).y });
/** who of these is not `unaware` at any step from here on, with where he first was then */
function wakes(w: World, foes: Foe[]): Map<number, string> {
  const out = new Map<number, string>();
  w.watch(() => {
    for (const a of foes) {
      if (out.has(a.id) || a.awareness() === 'unaware') continue;
      out.set(a.id, `${a.id} ${a.awareness()} at ${w.sim.time.toFixed(1)} s, he at ${show(w.player.pos)}`);
    }
  });
  return out;
}
/** awake in NEW and not in OLD, in the same run */
const newly = (now: Map<number, string>, before: Map<number, string>) => [...now].filter(([id]) => !before.has(id)).map(([, what]) => what);
const squad = (w: World, bad: string[], run: string): Foe[] => {
  const four = w.of(BOX);
  if (four.map((a) => a.id).sort((a, b) => a - b).join() !== '2212,3000,3001,3002') bad.push(`${run}: the gate box's squad is ${four.map((a) => a.id).join(', ')}`);
  return four;
};

describe('before a fight: on the landing he wakes nobody whom he did not wake on the old one', () => {
  it('the two levels: the landing at 68.9 inside the court\'s height, the old one at 70.5 above it', () => {
    expect([NEW.landing, OLD.landing]).toEqual([68.9, 70.5]);
    for (const b of [NEW, OLD]) expect(new PhysicsWorld(b.level).groundHeight(SPOT.x, SPOT.z, 72).y, b.name).toBeCloseTo(b.landing, 2);
    expect(courtOf(NEW).max.y).toBeGreaterThan(NEW.landing);
    expect(courtOf(OLD).max.y).toBeLessThan(OLD.landing);
  });

  it('the control: set down in front of the squad he is noticed', T, () => {
    // (4.5 m before 3002, who faces him)
    const bad: string[] = [], w = world(NEW, floorAt(NEW, { x: 26, z: 767.5 }), 0, [BOX], []), up = wakes(w, squad(w, bad, 'control'));
    w.wait(4);
    console.log(`LANDING HOP control: ${up.size} of 4 awake: ${[...up.values()].join('; ')}`);
    expect(bad).toEqual([]);
    expect(up.size).toBeGreaterThan(0);
  });

  it(`(1) he stands there, walks down the stair's upper half and back up, twice: ${RUNS} runs, the same orders on both levels`, T, () => {
    const bad: string[] = [], far: number[] = [];
    let trips = 0;
    /** one run; who woke. (the same orders on both levels, steered by where he is: the two stairs are not equally steep) */
    const run = (b: Built, n: number): Map<number, string> => {
      const w = world(b, landingOf(b), facing(n), [BOX], []), name = `${b.name} run ${n}`, up = wakes(w, squad(w, bad, name));
      w.wait(phase(n));
      for (const trip of [1, 2]) {
        const down = w.go([{ x: 19, z: SPOT.z }], 0.3);
        w.wait(0.3);
        const x = w.player.pos.x;
        far.push(x);
        const back = w.go([SPOT], 0.3);
        w.wait(stay(n) / 2);
        const half = down === null && x >= 18.5 && x <= 20.5, again = back === null && w.onLanding();
        if (half && again) trips++;
        // (with somebody awake on him he may be knocked off his way: that is no fault of the walk)
        else if (!up.size) bad.push(`${name}, trip ${trip}: down to x ${x.toFixed(1)} (${down}), back at ${show(w.player.pos)} (${back})`);
      }
      return up;
    };
    const count = { NEW: 0, OLD: 0 }, runs = { NEW: 0, OLD: 0 }, more: string[] = [];
    for (let n = 0; n < RUNS; n++) {
      const now = run(NEW, n), before = run(OLD, n);
      count.NEW += now.size;
      count.OLD += before.size;
      if (now.size) runs.NEW++;
      if (before.size) runs.OLD++;
      more.push(...newly(now, before).map((s) => `run ${n}: ${s}`));
    }
    console.log([
      `LANDING HOP before a fight: awake NEW ${count.NEW} in ${runs.NEW} of ${RUNS} runs, OLD ${count.OLD} in ${runs.OLD}`,
      `${trips} of ${RUNS * 4} trips down and up, to x ${range(far)}; only in NEW ${more.length} ${more.slice(0, 4).join(' | ')}`,
    ].join('; '));
    expect(faults(bad)).toEqual([]);
    expect(trips, 'trips down the stair and up again').toBeGreaterThanOrEqual(RUNS);
    expect(faults(more)).toEqual([]);
  });

  it(`(2) ${REST} s of rest on the landing, facing 4 ways: nobody wakes who does not on the old one`, T, () => {
    const bad: string[] = [], more: string[] = [], count = { NEW: 0, OLD: 0 };
    let rested = 0;
    for (let k = 0; k < 4; k++) {
      const run = (b: Built): Map<number, string> => {
        const w = world(b, landingOf(b), (k * Math.PI) / 2, [BOX], []), up = wakes(w, squad(w, bad, `${b.name}, way ${k}`));
        w.watch(() => { if (b === NEW && w.onLanding()) rested += FIXED_DT; });
        w.wait(REST);
        if (!up.size && (!w.onLanding() || flat(w.player.pos, SPOT) > 0.6)) bad.push(`${b.name}, way ${k}: he is at ${show(w.player.pos)}`);
        count[b.name] += up.size;
        return up;
      };
      const now = run(NEW), before = run(OLD);
      more.push(...newly(now, before).map((s) => `way ${k}: ${s}`));
    }
    console.log(`LANDING HOP rest: ${REST} s, 4 ways: awake NEW ${count.NEW}, OLD ${count.OLD}; only in NEW ${more.length} ${more.slice(0, 4).join(' | ')}`);
    expect(faults(bad)).toEqual([]);
    expect(rested, 'seconds on the new landing').toBeGreaterThanOrEqual(REST);
    expect(faults(more)).toEqual([]);
  });
});

describe('in a fight: up onto the landing and down again', () => {
  function fight(b: Built, runs: number) {
    const bad: string[] = [], c = courtOf(b), took: number[] = [];
    let before = 0, after = 0, followed = 0, there = 0, worst = 0, beside = 0;
    /** who of the four stood on the landing itself while he was on it, and in which runs; `beside`: their seconds there, added up */
    const stood = new Map<number, Set<number>>();
    const out = (p: Vec3) => Math.max(c.min.x - p.x, p.x - c.max.x, c.min.z - p.z, p.z - c.max.z, 0);
    const start = floorAt(b, FLOOR);
    for (let n = 0; n < runs; n++) {
      const name = `run ${n}`, w = world(b, start, facing(n), [BOX], []), four = squad(w, bad, name);
      const hp = new Map(four.map((a): [number, number] => [a.id, a.hp()])), came = new Set<number>();
      let climbing = false;
      w.watch(() => {
        for (const a of four) {
          const h = a.hp();
          if (h > hp.get(a.id)!) bad.push(`${name}: ${a.id} gained health, at ${show(a.pos)}`);
          hp.set(a.id, h);
          if (h <= 0 || !w.sim.actors.includes(a)) bad.push(`${name}: ${a.id} ${h <= 0 ? 'died' : 'disappeared'}, last at ${show(a.pos)}`);
          worst = Math.max(worst, out(a.pos));
          // (0.2 m over the ground there: on a tread, on the landing, or in a leap over them)
          if (climbing && onStair(a.pos) && a.pos.y > w.sim.physics.terrainHeight(a.pos.x, a.pos.z) + 0.2) came.add(a.id);
          // (the landing alone, feet at its height)
          if (climbing && w.onLanding() && onStair(a.pos) && a.pos.x <= STAIR.edge && Math.abs(a.pos.y - b.landing) < 0.1) {
            beside += FIXED_DT;
            stood.set(a.id, (stood.get(a.id) ?? new Set<number>()).add(n));
          }
        }
        if (climbing && w.onLanding()) there += FIXED_DT;
        for (const g of GATES) if (w.gates.isOpen(g)) bad.push(`${name}: gate ${g} is open`);
      });
      w.wait(phase(n));
      for (const a of four) a.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.wait(2 + 3 * share(n + 3));
      const up = four.filter((a) => a.awareness() !== 'unaware').length;
      if (!up) bad.push(`${name}: nobody is on him when he goes`);
      before += up;
      climbing = true;
      const t0 = w.sim.time;
      if (!w.up()) bad.push(`${name}: he never got onto the landing, at ${show(w.player.pos)}`);
      took.push(w.sim.time - t0);
      w.wait(stay(n));
      const why = w.down();
      if (why !== null) bad.push(`${name}: he never got down: ${why}`);
      after += four.filter((a) => a.awareness() !== 'unaware').length;
      followed += came.size;
      for (const a of four) if (out(a.pos) > 0.5) bad.push(`${name}: ${a.id} ends up ${out(a.pos).toFixed(1)} m outside the court, at ${show(a.pos)}`);
      if (w.warnings.length) bad.push(`${name}: ${w.warnings.join(', ')}`);
    }
    console.log([
      `LANDING HOP fight ${b.name}: ${runs} runs, up in ${range(took)} s, ${there.toFixed(0)} s on the landing`,
      `awake ${before} of ${runs * 4} when he goes up, ${after} when he is down again; ${followed} came onto the stair or the landing`,
      `on the landing itself, while he was on it: ${stood.size} of the four, in ${new Set([...stood.values()].flatMap((r) => [...r])).size} of ${runs} runs, ${beside.toFixed(1)} s in all (${[...stood].sort((p, q) => p[0] - q[0]).map(([id, r]) => `${id} in ${r.size}`).join(', ') || 'nobody'})`,
      `at most ${worst.toFixed(1)} m outside the court at any step; faults ${faults(bad).length} ${faults(bad).slice(0, 3).join(' | ')}`,
    ].join('; '));
    return { bad, before, there };
  }

  it(`(3) all four on him he goes up, stays 1 to 5 s and comes down: none ends up outside the court, healed, dead or gone, and gates 1, 11 and 12 stay shut`, T, () => {
    const now = fight(NEW, RUNS);
    fight(OLD, OLD_RUNS); // (printed to compare; only the level as it is is judged)
    expect(faults(now.bad)).toEqual([]);
    expect(now.before, 'awake when he goes up').toBeGreaterThanOrEqual(RUNS * 2);
    expect(now.there, 'seconds on the landing').toBeGreaterThanOrEqual(RUNS * 0.5);
  });

  it(`(4) he stays up there while the four die: the gates open within ${LIFT_CLEAR_S + 0.5} s of the last death, never before, and he walks through, ${RUNS} of ${RUNS}`, T, () => {
    const bad: string[] = [], lifts: number[] = [], start = floorAt(NEW, FLOOR);
    let through = 0, held = 0;
    for (let n = 0; n < RUNS; n++) {
      const name = `run ${n}`, w = world(NEW, start, facing(n), [BOX], []), four = squad(w, bad, name);
      const open = () => GATES.filter((g) => w.gates.isOpen(g));
      w.watch(() => {
        const left = four.filter((a) => a.hp() > 0);
        if (!left.length) return;
        if (open().length) bad.push(`${name}: gate ${open().join(', ')} open over ${left.map((a) => a.id).join(', ')}`);
        else if (w.onLanding()) held += FIXED_DT;
      });
      w.wait(phase(n));
      for (const a of four) a.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.wait(1);
      if (!w.up()) bad.push(`${name}: he never got onto the landing, at ${show(w.player.pos)}`);
      w.wait(stay(n));
      // (another one last in each run; a blow that threw him off the landing: he goes up again before the next one dies)
      for (let k = 0; k < four.length; k++) {
        const a = four[(k + n) % four.length];
        if (!w.up()) bad.push(`${name}: he does not stand on the landing when ${a.id} is to die, but at ${show(w.player.pos)}`);
        if (!w.kill(a)) bad.push(`${name}: ${a.id} does not die`);
        if (k < four.length - 1) w.wait(0.5);
      }
      const t0 = w.sim.time, there = w.onLanding(), lifted = w.wait(LIFT_CLEAR_S + 0.5, () => open().length === GATES.length);
      // (at the lift over the landing is enough: a last throw still in the air may lift his feet for a moment)
      const at = w.player.pos;
      if (!there || !onStair(at) || at.x > STAIR.edge || at.y < NEW.landing - 0.1) bad.push(`${name}: he is not on the landing from the last death to the lift, but at ${show(w.player.pos)}`);
      if (!lifted) { bad.push(`${name}: open are only [${open().join(', ')}] ${(w.sim.time - t0).toFixed(1)} s after the last death`); continue; }
      lifts.push(w.sim.time - t0);
      const why = w.go([{ x: WALK.x, z: SPOT.z }, WALK], 0.4);
      w.wait(0.4);
      if (why !== null || flat(w.player.pos, WALK) > 1.2 || Math.abs(w.player.pos.y - LADDER.deck) > 0.1) bad.push(`${name}: not on the wall walk but at ${show(w.player.pos)}: ${why}`);
      else through++;
      if (w.warnings.length) bad.push(`${name}: ${w.warnings.join(', ')}`);
    }
    console.log([
      `LANDING HOP gates: shut over the living for ${held.toFixed(0)} s with him on the landing`,
      `${lifts.length} of ${RUNS} opened, ${range(lifts)} s after the last death; ${through} of ${RUNS} through gate 11 onto the wall walk`,
    ].join('; '));
    expect(faults(bad)).toEqual([]);
    expect(held).toBeGreaterThanOrEqual(RUNS);
    expect([lifts.length, through]).toEqual([RUNS, RUNS]);
  });
});

describe('the drill yard\'s whites behind the open door', () => {
  function yard(b: Built, runs: number) {
    const bad: string[] = [], places: Vec3[] = [];
    let rose = 0, early = 0, returns = 0, awake = 0, walked = 0;
    // (the landing and all its stair; under its treads there is only stone)
    const taken = (p: Vec3) => onStair(p) && p.y <= b.landing + 1.5;
    for (let n = 0; n < runs; n++) {
      const name = `run ${n}`, w = world(b, landingOf(b), facing(n), [REDS, WHITES], GATES);
      const reds = w.of(REDS), whites = w.of(WHITES), ids = new Set(whites.map((a) => a.id));
      if (reds.length !== 3 || whites.length !== 2) bad.push(`${name}: ${reds.length} reds and ${whites.length} whites`);
      for (const g of GATES) if (!w.gates.isOpen(g)) bad.push(`${name}: gate ${g} is not open`);
      let cues = 0, came = 0;
      // THE CUE: the first tells of the group's rising, at the middle of its posts; each later one of one white's return, at the place it comes to
      w.sim.events.on('ambush', (e) => {
        if (e.groupId !== WHITES) return;
        if (taken(e.pos)) bad.push(`${name}: a cue on the landing, at ${show(e.pos)}`);
        if (++cues > 1) returns++;
        else if (w.player.pos.z < STAIR.z1) early++;
      });
      // THE ARRIVAL: its portal, first rise, strike or return alike
      w.sim.events.on('teleport', (e) => {
        if (e.phase !== 'appear' || !ids.has(e.actorId)) return;
        came++;
        places.push({ ...e.to });
        if (taken(e.to)) bad.push(`${name}: ${e.actorId} arrives on the landing, at ${show(e.to)}`);
      });
      // ARRIVED OR WALKED: one that is there without having moved step by step from outside (over 1 m in one step) was put there; one that came
      // in shorter steps, after an arrival elsewhere, walked in (or leapt in, striking). The first is a fault, the second is counted
      const last = new Map(whites.map((a): [number, Vec3] => [a.id, { ...a.pos }])), inside = new Set<number>();
      w.watch(() => {
        for (const a of whites) {
          const p = a.pos, q = last.get(a.id)!;
          if (a.hp() > 0 && a.awareness() !== 'unaware') {
            awake += FIXED_DT;
            if (!taken(p)) inside.delete(a.id);
            else if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > JUMPED || !came) bad.push(`${name}: ${a.id} is on the landing, at ${show(p)}, a step after ${show(q)}`);
            else if (!inside.has(a.id)) { inside.add(a.id); walked++; }
          }
          last.set(a.id, { ...p });
        }
      });
      w.wait(phase(n) + stay(n) / 2);
      for (const a of reds) if (!w.kill(a)) bad.push(`${name}: ${a.id} does not die`);
      // (a red's throw may have moved him)
      if (!w.up()) bad.push(`${name}: he is not on the landing when the reds are dead, but at ${show(w.player.pos)}`);
      w.wait(20);
      if (!w.onLanding()) bad.push(`${name}: he does not stand on the landing after 20 s, but at ${show(w.player.pos)}`);
      const why = w.go([{ x: WALK.x, z: SPOT.z }, WALK], 0.4);
      if (why !== null) bad.push(`${name}: he does not come onto the wall walk: ${why}`);
      w.wait(20);
      if (cues && came) rose++;
      if (whites.some((a) => a.hp() <= 0)) bad.push(`${name}: a white died`);
    }
    const where = places.length ? `x ${range(places.map((p) => p.x))}, y ${range(places.map((p) => p.y))}, z ${range(places.map((p) => p.z))}` : 'nowhere';
    console.log([
      `LANDING HOP whites ${b.name}: rose in ${rose} of ${runs} runs, in ${early} of them while he was still on the landing`,
      `${places.length} arrivals at ${where}, ${returns} returns announced; awake for ${awake.toFixed(0)} s in all`,
      `${walked} times one walked onto the landing or its stair; faults ${faults(bad).length} ${faults(bad).slice(0, 3).join(' | ')}`,
    ].join('; '));
    return { bad, rose, awake, arrivals: places.length };
  }

  it('(5) he stands on the landing while the reds die and 20 s more, then 20 s on the wall walk: no white takes the landing or its stair as a place to arrive', T, () => {
    const now = yard(NEW, RUNS);
    yard(OLD, OLD_RUNS); // (printed to compare; only the level as it is is judged)
    expect(faults(now.bad)).toEqual([]);
    expect(now.rose, 'runs in which they rose').toBeGreaterThanOrEqual(10);
    expect(now.arrivals, 'arrivals looked at').toBeGreaterThanOrEqual(20);
    expect(now.awake, 'seconds they were awake').toBeGreaterThan(60);
  });
});

describe('the drill yard\'s whites on the wall walk, past the door in the wall beside it', () => {
  const W1 = DRILL_YARD.w1, DECK = LADDER.deck, BODY = 0.35;
  /** the door with the bowl behind it, 1.5 m either side: past it is from one end to the other; `NOOK`: where the jamb or the bowl would hold one */
  const DOOR = { x0: 13.5, x1: 18.5 }, NOOK = { z0: 788.4, z1: 790.1 };
  /** a fault: less than `STILL` metres in `HELD` seconds */
  const STILL = 0.1, HELD = 1.5;
  /** the body driven by itself: a group of its own; its lanes, metres between its side and the wall (below 0 its goal lies in the wall: it leans on it) */
  const LONE = 990, LANES = [-0.15, 0, 0.15, 0.35, 0.6];
  type Way = 1 | -1;
  type Past = 'foot' | 'leap' | 'teleport' | 'round';
  interface Track { past: Set<Past>; awake: boolean; still: number; at: string }
  type Stills = Map<string, Track>;
  const inNook = (p: Vec3) => p.x >= DOOR.x0 && p.x <= DOOR.x1 && p.z >= NOOK.z0 && p.z <= NOOK.z1;
  /** short of the door, or past it, for one who goes that way */
  const short = (x: number, way: Way) => (way > 0 ? x < DOOR.x0 : x > DOOR.x1), beyond = (x: number, way: Way) => (way > 0 ? x > DOOR.x1 : x < DOOR.x0);
  /** set down on the walk, as near the wall as `gap`, looking the way it is to go */
  const setDown = (a: { pos: Vec3; vel: Vec3; yaw: number }, x: number, gap: number, way: Way, body: number = BODY) => {
    a.pos = { x, y: DECK + 0.002, z: W1.z0 + body + Math.max(gap, 0) + 0.002 };
    a.vel = { x: 0, y: 0, z: 0 };
    a.yaw = (way * Math.PI) / 2;
  };
  /** Watches one white; `begin` starts a new track. HOW IT GOT PAST: short of the door, then past it, with no step over `JUMPED` between: on foot (a
   *  strike's leap told apart); with one: a teleport; off the walk between: round by the yard. IT WANTS TO MOVE: awake, in no sequence (windup, leap, recovery,
   *  teleport), no reaction, not in its start at being alerted, and its steering's last answer is 'moving' in this step or 'blocked' (that one lasts:
   *  having given up it stands there), or it has a velocity command without it. `sent`: the body driven by itself, until it is where it was sent */
  function follow(w: World, a: PhantomActor): (way: Way, sent?: () => boolean) => Track {
    const steer = a['steer'], seek = steer.seek.bind(steer), answer: { said: SteerResult | null; fresh: boolean } = { said: null, fresh: false };
    // (only listened to)
    steer.seek = (...q: Parameters<typeof seek>): SteerResult => {
      const r = seek(...q);
      answer.said = r;
      answer.fresh = true;
      return r;
    };
    let now: { t: Track; way: Way; sent?: () => boolean } | null = null, last: Vec3 = { ...a.pos }, armed = false, jumped = false, leapt = false, left = false, from: Vec3 | null = null, held = 0;
    w.watch(() => {
      const d = a.debug(), p = a.pos, idle = d.seq === 'none' && d.react === 'none' && a['flourish'] <= 0;
      if (!idle || (answer.said === 'moving' && !answer.fresh)) answer.said = null;
      answer.fresh = false;
      // (no body anywhere: judged again from where it comes back)
      if (!now || a.hp() <= 0 || d.seq === 'gone' || d.seq === 'limbo') { from = null; return; }
      const { t, way, sent } = now, awake = a.awareness() !== 'unaware';
      if (awake) t.awake = true;
      if (Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) > JUMPED) jumped = true;
      if (d.seq === 'leap') leapt = true;
      if (p.z > W1.z1 || p.y < NEW.landing - 0.1) left = true;
      last = { ...p };
      if (short(p.x, way)) { armed = true; jumped = leapt = left = false; }
      else if (armed && beyond(p.x, way)) { armed = false; t.past.add(jumped ? 'teleport' : left ? 'round' : leapt ? 'leap' : 'foot'); }
      const wants = awake && idle && (sent ? sent() : answer.said === 'moving' || answer.said === 'blocked' || Math.hypot(a['wish'].x, a['wish'].z) > STEER.stallSpeed);
      if (!wants || !inNook(p)) { from = null; return; }
      if (!from || Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z) >= STILL) { from = { ...p }; held = 0; return; }
      held += FIXED_DT;
      if (held > t.still) { t.still = held; t.at = show(p); }
    });
    return (way, sent) => {
      const t: Track = { past: new Set<Past>(), awake: false, still: 0, at: '' };
      now = { t, way, sent };
      last = { ...a.pos };
      armed = jumped = leapt = left = false;
      from = null;
      return t;
    };
  }
  /** a copy of the level with more solids in it */
  const walled = (b: Built, ...boxes: Box3[]): Built => {
    const id = Math.max(...b.level.solids.map((s) => s.id));
    return { ...b, level: { ...b.level, solids: [...b.level.solids, ...boxes.map((box, k): Solid => ({ id: id + 1 + k, box, material: 'stone', tag: 'test' }))] } };
  };
  /** shut: the gate box's four live, asleep behind the wall, for with none of them the gates would open by themselves */
  const crew = (open: boolean, group: number) => (open ? [group] : [group, BOX]);

  /** THE BODY BY ITSELF: a real white with no ambush, sent along the wall by a noise at the far end, the only thing that makes one walk without its teleports:
   *  its own `investigate`, steering and motor. It would go there at 3.5 m/s: its own speed factor makes that the chase's 7.5 in every other leg. He
   *  stands on the same walk 36 m off, too far to be seen */
  function drive(b: Built, open: boolean, lanes: number[], bad: string[], start = (way: Way): number => (way > 0 ? 11 : 21)): Stills {
    const post: Vec3 = { x: 11, y: DECK, z: 789.2 }, out: Stills = new Map();
    const lone: EnemySpawn = { id: 9990, kind: 'ninja', class: 'phantom', pos: post, yaw: Math.PI / 2, groupId: LONE };
    const with1: Built = { ...b, level: { ...b.level, spawns: { ...b.level.spawns, enemies: [...b.level.spawns.enemies, lone] } } };
    const w = world(with1, { x: -25, y: DECK, z: 790.5 }, -Math.PI / 2, crew(open, LONE), open ? GATES : []), a = w.sim.actors.filter(isPhantom).find((q) => q.id === lone.id);
    if (!a) { bad.push(`${b.name}: no white to drive`); return out; }
    const begin = follow(w, a);
    w.wait(0.5);
    for (const speed of [NINJA.investigateSpeed, NINJA.chaseSpeed]) for (const gap of lanes) for (const way of [1, -1] as const) {
      const name = `driven at ${speed} m/s, ${gap} m off, ${way > 0 ? 'east' : 'west'}`, goal: Vec3 = { x: way > 0 ? 21 : 11, y: DECK, z: W1.z0 + BODY + gap };
      a['variance'].speed = speed / NINJA.investigateSpeed;
      setDown(a, start(way), gap, way);
      const t = begin(way, () => Math.abs(goal.x - a.pos.x) > 0.7);
      a.notice(w.ctx(), goal, 'noise');
      // (having given up it looks round for 3 s, turns unaware and would walk home: that is no pass)
      w.wait(5, () => t.past.size > 0 || a.awareness() === 'unaware');
      if (a.awareness() === 'alert' || a.awareness() === 'searching') bad.push(`${b.name}, ${name}: it has noticed him`);
      if (GATES.some((g) => w.gates.isOpen(g) !== open)) bad.push(`${b.name}, ${name}: the gates are not ${open ? 'open' : 'shut'}`);
      out.set(name, t);
    }
    return out;
  }

  /** THE WHITES THEMSELVES: they rise in the yard at their posts and strike at him on the walk; the first to have a strike and its recovery behind it (then it walks for
   *  2 s or more, before its next teleport) is set down by the wall on the far side of the door, and he runs on along the wall, away from it */
  function chase(b: Built, open: boolean, way: Way, n: number, bad: string[]): { set: boolean; first: Track; all: Track[] } {
    const name = `${b.name} run ${n}`, w = world(b, { x: way > 0 ? 20.5 : 11.5, y: DECK, z: 789 }, (way * Math.PI) / 2, crew(open, WHITES), open ? GATES : []);
    const whites = w.sim.actors.filter(isPhantom).filter((a) => a.groupId === WHITES), begins = whites.map((a) => follow(w, a));
    const none: Track = { past: new Set<Past>(), awake: false, still: 0, at: '' };
    if (whites.length !== 2) { bad.push(`${name}: ${whites.length} whites`); return { set: false, first: none, all: [] }; }
    w.wait(0.3 + share(n) / 2);
    for (const a of whites) a.notice(w.ctx(), { ...w.player.pos }, 'group');
    const all = begins.map((begin) => begin(way));
    const ready = () => whites.findIndex((a) => { const d = a.debug(); return a.awareness() === 'alert' && d.seq === 'none' && d.react === 'none' && !a['rising'] && d.cooldown >= 1.5; });
    w.wait(8, () => ready() >= 0);
    const k = ready();
    if (k >= 0) {
      // (on the deck, half a metre and more before the bowl's edge: `short` of the door, or no pass would be counted)
      setDown(whites[k], way > 0 ? 13 - 1.5 * share(n) : 19 + 1.5 * share(n), 0, way);
      all.push(begins[k](way));
    }
    w.go([{ x: way > 0 ? 23.6 : 3, z: 789 }], 0.3);
    w.wait(2.5);
    if (GATES.some((g) => w.gates.isOpen(g) !== open)) bad.push(`${name}: the gates are not ${open ? 'open' : 'shut'}`);
    if (w.warnings.length) bad.push(`${name}: ${w.warnings.join(', ')}`);
    return { set: k >= 0, first: k >= 0 ? all[all.length - 1] : none, all };
  }
  /** held in the first and not in the second, in the same run */
  const heldOnly = (now: Stills, before: Stills) => [...now].filter(([run, t]) => t.still >= HELD - 1e-6 && !((before.get(run)?.still ?? 0) >= HELD - 1e-6)).map(([run, t]) => `${run}: held ${t.still.toFixed(1)} s at ${t.at}`);
  /** each once: on foot before the rest, for one that went past twice */
  const ways = (ts: Track[]) => {
    const n = { foot: 0, leap: 0, teleport: 0, round: 0, never: 0 };
    for (const t of ts) n[(['foot', 'leap', 'teleport', 'round'] as const).find((k) => t.past.has(k)) ?? 'never']++;
    return n;
  };
  const told = (n: ReturnType<typeof ways>) => `on foot ${n.foot}, in a strike's leap ${n.leap}, by teleport ${n.teleport}, never ${n.never + n.round} (${n.round} of them round by the yard)`;

  /** A HEAVY's lanes, as a white's `LANES`: three along the wall, one through the middle of the bowl's depth (its own middle 0.75 m off the wall), and one
   *  beside the bowl, in the middle of the 1.5 m of deck between it and the merlon. It walks at 3.2 m/s: 10 s are generous for 10 m */
  const HEAVY_LANES = [-0.15, 0, 0.15, 0.25, 1.75], HEAVY_TIME = 10;
  /** HE AND A HEAVY PAST THE BOWL. The heavy is a real one with no ambush, sent like the white in `drive`: by a noise at the far end, with its own `investigate`,
   *  steering and motor, at its own speed; he stands 36 m off, more than twice as far as it sees. Then he himself walks the same lanes, with no heavy there.
   *  A FAULT: not past in the time, or held as in (6), less than `STILL` metres in `HELD` seconds in the nook while it wants to go on.
   *  A HEAVY IS JUDGED BESIDE THE BOWL ONLY: it takes no step that lies more than 0.45 m under its feet (`supported`, heavy.ts), and as broad as it is, that is every
   *  flight whose treads are less than its half-width deep: the bowl like the walk's ordinary stairs. None is posted here. `down`: what it does there, printed only */
  function pastBowl(open: boolean): { legs: number; heavy: number; him: number; still: number; bad: string[]; down: string[] } {
    const out = { legs: 0, heavy: 0, him: 0, still: 0, bad: [] as string[], down: [] as string[] }, state = `gate ${open ? 'open' : 'shut'}`;
    const lone: EnemySpawn = { id: 9991, kind: 'ninja', class: 'heavy', pos: { x: 11, y: DECK, z: 789.2 }, yaw: Math.PI / 2, groupId: LONE };
    const with1: Built = { ...NEW, level: { ...NEW.level, spawns: { ...NEW.level.spawns, enemies: [...NEW.level.spawns.enemies, lone] } } };
    const w = world(with1, { x: -25, y: DECK, z: 790.5 }, -Math.PI / 2, crew(open, LONE), open ? GATES : []), a = w.sim.actors.filter(isHeavy).find((q) => q.id === lone.id);
    if (!a) { out.bad.push(`${state}: no heavy to drive`); return out; }
    let goal: Vec3 = { ...lone.pos }, from: Vec3 | null = null, held = 0, still = 0, at = '';
    w.watch(() => {
      const p = a.pos;
      // (it stops 0.8 m before the place of a noise)
      const wants = a.awareness() !== 'unaware' && a.debug().action === 'none' && Math.abs(goal.x - p.x) > 0.9;
      if (!wants || !inNook(p)) { from = null; return; }
      if (!from || Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z) >= STILL) { from = { ...p }; held = 0; return; }
      held += FIXED_DT;
      if (held > still) { still = held; at = show(p); }
    });
    w.wait(0.5);
    const shutOrOpen = (v: World) => GATES.every((g) => v.gates.isOpen(g) === open);
    for (const gap of HEAVY_LANES) for (const way of [1, -1] as const) {
      const name = `${state}, a heavy ${gap} m off the wall, ${way > 0 ? 'east' : 'west'}`;
      goal = { x: way > 0 ? 21 : 11, y: DECK, z: W1.z0 + HEAVY.radius + gap };
      setDown(a, way > 0 ? 11 : 21, gap, way, HEAVY.radius);
      from = null;
      held = still = 0;
      at = '';
      a.notice(w.ctx(), goal, 'noise');
      // (past: beyond the bowl and up on the walk again)
      const there = () => beyond(a.pos.x, way) && Math.abs(a.pos.y - DECK) < 0.1 && a.pos.z < W1.z1;
      w.wait(HEAVY_TIME, () => there() || a.awareness() === 'unaware');
      out.legs++;
      const beside = W1.z0 + gap > W1.z0 + DRILL_YARD.w1Door.treads * DRILL_YARD.w1Door.tread, told = beside ? out.bad : out.down;
      if (beside) out.still = Math.max(out.still, still);
      if (there()) out.heavy++;
      else told.push(`${name}: not past in ${HEAVY_TIME} s, ${show(a.pos)}`);
      if (still >= HELD - 1e-6) told.push(`${name}: held ${still.toFixed(1)} s at ${at}`);
      if (a.awareness() === 'alert' || a.awareness() === 'searching') out.bad.push(`${name}: it has noticed him`);
      if (!shutOrOpen(w)) out.bad.push(`${name}: the gates are not ${open ? 'open' : 'shut'}`);
    }
    // (and down the walk's ordinary stair at x 6, 2.5 m wide, from the deck to the yard's floor: printed only)
    a.pos = { x: 6, y: DECK + 0.002, z: 790.5 };
    a.vel = { x: 0, y: 0, z: 0 };
    a.yaw = 0;
    goal = { x: 6, y: 68, z: 798 };
    a.notice(w.ctx(), goal, 'noise');
    w.wait(HEAVY_TIME, () => a.pos.z > 796.5 || a.awareness() === 'unaware');
    out.down.push(`${state}, a heavy down the walk's stair at x 6: ${a.pos.z > 796.5 ? 'down' : 'NOT down'}, at ${show(a.pos)}`);
    const h = world(NEW, { x: 11, y: DECK, z: 790.5 }, Math.PI / 2, open ? [] : [BOX], open ? GATES : []);
    for (const gap of HEAVY_LANES) for (const way of [1, -1] as const) {
      // (his middle where the heavy's is, but never into the wall: pressed against it he stops at the shut door's jamb, `lowLanding.test.ts`)
      const z = Math.max(W1.z0 + HEAVY.radius + gap, W1.z0 + BODY + 0.01), name = `${state}, he himself at z ${z.toFixed(2)}, ${way > 0 ? 'east' : 'west'}`;
      h.player.respawn({ x: way > 0 ? 11 : 21, y: DECK + 0.02, z }, h.ctx());
      h.wait(0.3);
      const why = h.go([{ x: way > 0 ? 21 : 11, z }]);
      if (why === null && beyond(h.player.pos.x, way) && Math.abs(h.player.pos.y - DECK) < 0.1) out.him++;
      else out.bad.push(`${name}: not past, ${show(h.player.pos)}: ${why}`);
      if (!shutOrOpen(h)) out.bad.push(`${name}: the gates are not ${open ? 'open' : 'shut'}`);
    }
    return out;
  }

  it('(6) a white that comes after him past the door, close to the wall, gate open and shut, both ways: never held at the jamb or in the bowl where the old walk did not hold it', T, () => {
    const bad: string[] = [], held: string[] = [];
    let foot = 0, awake = 0;
    for (const open of [true, false]) {
      const look = (b: Built) => {
        const lanes = drive(b, open, LANES, bad), runs: ReturnType<typeof chase>[] = [], stills: Stills = new Map(lanes);
        for (let n = open ? 0 : 1; n < RUNS; n += 2) {
          const r = chase(b, open, n % 4 < 2 ? 1 : -1, n, bad);
          runs.push(r);
          r.all.forEach((t, k) => stills.set(`run ${n}, track ${k}`, t));
        }
        return { lanes: ways([...lanes.values()]), legs: lanes.size, runs, past: ways(runs.map((r) => r.first)), stills };
      };
      const now = look(NEW), before = look(OLD), f = heldOnly(now.stills, before.stills);
      for (const [b, r] of [[NEW, now], [OLD, before]] as const) {
        const up = r.runs.filter((q) => q.first.awake).length;
        if (b === NEW) { foot += r.lanes.foot + r.past.foot; awake += up; held.push(...f.map((s) => `gate ${open ? 'open' : 'shut'}, ${s}`)); }
        console.log([
          `LANDING HOP jamb ${b.name}, gate ${open ? 'open' : 'shut'}: ${r.runs.length} runs, a white set down by the wall in ${r.runs.filter((q) => q.set).length}, awake in ${up}`,
          `past the door ${told(r.past)}`,
          `the body driven by itself, ${r.legs} legs: ${told(r.lanes)}`,
          `the longest still at the door ${Math.max(0, ...[...r.stills.values()].map((t) => t.still)).toFixed(1)} s; faults ${b === NEW ? `${f.length} ${f.slice(0, 3).join(' | ')}` : '(compared with)'}`,
        ].join('; '));
      }
    }
    expect(faults(bad)).toEqual([]);
    expect(foot, 'times past the door on foot').toBeGreaterThanOrEqual(10);
    expect(awake, 'runs with the white awake').toBeGreaterThanOrEqual(15);
    expect(faults(held)).toEqual([]);
  });

  it('(6) the control: a wall across the walk at the door, and none gets past on foot; shut in at the door, and it is held', T, () => {
    const bad: string[] = [], top = DECK + 2.5;
    // (2.5 m over the deck: a white jumps 1.8. As far as the walk is wide, merlon and all)
    const across = box3(16.8, NEW.landing, W1.z0, 17, top, W1.z1), crossed = walled(NEW, across);
    // (and with a wall behind it and one beside it: nowhere to go. The gate shut, or the doorway is a way out)
    const cell = walled(NEW, across, box3(14.6, NEW.landing, W1.z0, 14.8, top, W1.z1), box3(14.6, NEW.landing, NOOK.z1, 17, top, NOOK.z1 + 0.2));
    const plain = drive(OLD, false, [0], bad), stopped = ways([...drive(crossed, false, [0], bad).values()]), inside = heldOnly(drive(cell, false, [0], bad, () => 15.8), plain);
    const runs = ([1, -1] as const).map((way, n) => chase(crossed, false, way, n, bad)), past = ways(runs.map((r) => r.first));
    console.log([
      `LANDING HOP jamb control: with no wall the driven body gets past ${told(ways([...plain.values()]))}; with one ${told(stopped)}`,
      `the whites, 2 runs, ${runs.filter((r) => r.set).length} set down: ${told(past)}; shut in: ${inside.length} faults ${inside.slice(0, 2).join(' | ')}`,
    ].join('; '));
    expect(faults(bad)).toEqual([]);
    expect(ways([...plain.values()]).foot, 'past with no wall').toBeGreaterThan(0);
    expect([stopped.foot, past.foot], 'past the wall on foot').toEqual([0, 0]);
    expect(runs.some((r) => r.first.awake), 'a white awake before the wall').toBe(true);
    expect(inside.length, 'faults of one shut in').toBeGreaterThan(0);
  });

  it('(7) gate shut and open, both ways: he gets past the bowl along the wall, through its middle and beside it; a heavy beside it', T, () => {
    const bad: string[] = [];
    for (const open of [false, true]) {
      const r = pastBowl(open);
      bad.push(...r.bad);
      console.log(`LANDING HOP bowl, gate ${open ? 'open' : 'shut'}: a heavy past it in ${r.heavy} of ${r.legs} legs, he himself in ${r.him} of ${r.legs}; the longest a heavy stood still beside it ${r.still.toFixed(1)} s; faults ${r.bad.length} ${r.bad.slice(0, 4).join(' | ')}; NOT JUDGED: ${r.down.join(' | ')}`);
      expect(r.legs).toBe(HEAVY_LANES.length * 2);
    }
    expect(bad).toEqual([]);
  });
});
