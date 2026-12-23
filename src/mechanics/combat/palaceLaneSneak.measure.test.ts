// CROUCHING PAST UNDER THE GALLERY, MEASURED: do the Arrow Walk's two archers (group 504: 3012, 3013) notice a player who sneaks along the
// lane close under them? As built, and with watch points on the lane for the two (`lanewatch` of `palaceCourts.measure.test.ts`).
// The built journey (seed 1), the real player behind the game's camera, only group 504 spawned, the gates of 500 to 503 open: set up as
// `run` in `palaceCourts.measure.test.ts`. He never fights; his hearts are kept full, so an arrow never ends a run before the second archer.
// "Noticed" is by her own senses; an alert she only got by the other's shout (reason `group`) is counted apart, as `told`.
// Rows only under MEASURE=1. PC_SEEDS=20
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, InputState, Level } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../../core/contract';
import { BarredGates } from '../../core/barredGates';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { alongYaw } from '../bandit/botkit';
import { chestOf } from '../shared/targeting';
import { NINJA } from '../shared/tuning';
import { GameEye } from './fighter';

const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const ARCHERS = [3012, 3013], BEHIND = [500, 501, 502, 503], LINES = [826, 826.75, 827.5];
const FROM = -38, TO = 32, LIMIT_S = 120, HELD_S = 1, HOLDS = 6, ASIDE = 0.6;
const WATCH: Record<string, Record<number, number[]>> = { built: {}, lanewatch: { 3012: [-21, -11, 0], 3013: [6, 16, 27] } };
const p1 = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

type Notice = 'suspicious' | 'alert';
interface Moment { t: number; at: Vec3; dist: number; clear: boolean; reason: string }
interface Out { seed: number; end: '' | 'through' | 'stuck' | 'died'; where: string; secs: number; waited: number; holds: string[]; loud: number; first: Record<number, Partial<Record<Notice, Moment>>>; draws: Record<number, number> }

let built: Level | null = null;
const copy = (): Level => structuredClone((built ??= buildJourney(1)));

function run(variant: string, z: number, seed: number): Out {
  const L = copy(), rng = new Rng(seed), x0 = FROM + rng.range(-0.5, 0.5), wait = rng.range(0, 6);
  // (the whole garrison stays in the level's list, as there: the archers' no-draw zones are read from it)
  L.spawns.enemies = L.spawns.enemies.map((e): EnemySpawn => {
    const xs = WATCH[variant][e.id];
    if (xs && e.watch?.length) throw new Error(`${e.id} has watch points already`);
    return xs ? { ...e, watch: xs.map((x) => ({ x, y: 69.4, z: 824.5 })) } : e;
  });
  const spawns = L.spawns.enemies.filter((e) => e.groupId === 504);
  if (spawns.map((e) => e.id).sort().join() !== ARCHERS.join()) throw new Error(`group 504 is ${spawns.map((e) => e.id).join()}`);
  const sim = new Sim(L, { activation: true });
  L.spawns.player = { x: x0, y: sim.physics.groundHeight(x0, z, 69).y, z };
  L.spawns.playerYaw = Math.PI / 2;
  const player = components.createPlayer(sim, L), health = (player as unknown as { health: { hp: number; max: number } }).health;
  const gates = new BarredGates(sim, { opened: (L.barredGates ?? []).filter((g) => g.groups.every((q) => BEHIND.includes(q))).map((g) => g.id), warn: () => {} });
  components.spawnSome(sim, L, spawns);
  gates.restore();
  const archers = sim.actors.filter((a) => ARCHERS.includes(a.id)) as (Actor & { shot?: string })[];
  if (archers.length !== 2 || archers.some((a) => typeof a.shot !== 'string')) throw new Error('the two archers are not there, or have no `shot`');
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);

  const o: Out = { seed, end: '', where: '', secs: 0, waited: 0, holds: [], loud: 0, first: { 3012: {}, 3013: {} }, draws: { 3012: 0, 3013: 0 } };
  sim.events.on('awareness', (e) => {
    const a = archers.find((q) => q.id === e.enemyId);
    if (!a || (e.level !== 'suspicious' && e.level !== 'alert') || o.first[a.id][e.level]) return;
    const p = player.pos, from = { x: a.pos.x, y: a.pos.y + NINJA.eyeHeight, z: a.pos.z };
    o.first[a.id][e.level] = { t: sim.time, at: { ...p }, dist: Math.hypot(a.pos.x - p.x, a.pos.y - p.y, a.pos.z - p.z), clear: sim.physics.lineOfSight(from, chestOf(player)), reason: e.reason ?? '?' };
  });
  // (where he last got on, and when; a hit that throws him back is no solid: the clock starts again)
  const mark = { x: x0, z, t: 0 };
  const here = () => Object.assign(mark, { x: player.pos.x, z: player.pos.z, t: sim.time });
  sim.events.on('hit', (e) => { if (e.targetId === player.id) here(); });
  const drawing = new Map<number, boolean>();
  const step = (i: InputState | null) => {
    sim.step(eye.see(i), FIXED_DT);
    gates.step();
    if (player.alive()) health.hp = health.max;
    for (const a of archers) {
      const on = a.shot === 'draw';
      if (on && !drawing.get(a.id)) o.draws[a.id]++;
      drawing.set(a.id, on);
    }
  };
  while (sim.time < wait) step(null);
  o.waited = sim.time;
  here();

  // the way round a solid: straight to the side, 1.5 m on along there, and back to his line
  let round: { side: number; z: number; x: number; there: boolean } | null = null, last: { x: number; side: number } | null = null;
  const free = (side: number) => {
    const p = player.pos, r = BODY_SIZE.player.radius, q = p.z + side * ASIDE;
    return sim.physics.isFree({ min: { x: p.x - r, y: p.y + 0.1, z: q - r }, max: { x: p.x + r, y: p.y + CROUCH_HEIGHT, z: q + r } });
  };
  while (!o.end) {
    const p = player.pos;
    if (!player.alive()) o.end = 'died';
    else if (p.x >= TO) o.end = 'through';
    else if (sim.time >= LIMIT_S) o.end = 'stuck';
    else if (Math.hypot(p.x - mark.x, p.z - mark.z) >= 0.5) here();
    else if (sim.time - mark.t >= HELD_S) {
      o.holds.push(p1(p));
      if (o.holds.length >= HOLDS) o.end = 'stuck';
      // (away from the gallery first; the other side if he is held at the same place again, or if only that one is free)
      let side: number = last && Math.abs(last.x - p.x) < 2 ? -last.side : -1;
      if (!free(side) && free(-side)) side = -side;
      last = { x: p.x, side };
      round = { side, z: p.z + side * ASIDE, x: p.x + 1.5, there: false };
      here();
    }
    if (o.end) break;
    if (round && !round.there && (p.z - round.z) * round.side >= -0.05) round.there = true;
    if (round?.there && p.x >= round.x) round = null;
    const yaw = round && !round.there ? (round.side < 0 ? Math.PI : 0) : Math.atan2(1.5, (round?.z ?? z) - p.z);
    step(alongYaw(player, yaw, null, ['forward', 'sneak']));
    if (!player.stealth().sneaking) o.loud += FIXED_DT;
  }
  o.where = p1(player.pos);
  o.secs = sim.time;
  return o;
}

const own = (m?: Moment) => !!m && m.reason !== 'group';
const moment = (how: Notice, m?: Moment) => (m ? `${how} ${m.t.toFixed(1)} s (${m.reason}) he at ${p1(m.at)}, ${m.dist.toFixed(1)} m, line ${m.clear ? 'clear' : 'blocked'}` : `${how} -`);
const line = (variant: string, z: number, r: Out) =>
  `PCN2 ${variant} | z ${z} | seed ${r.seed} | ${ARCHERS.map((id) => `${id}: ${moment('suspicious', r.first[id].suspicious)}; ${moment('alert', r.first[id].alert)}; draws ${r.draws[id]}`).join(' | ')} | ${r.end === 'stuck' ? `stuck at ${r.where}` : `${r.end}, not stuck`}${r.holds.length ? `, held up ${r.holds.length}: ${r.holds.join(' ')}` : ''} | ${r.secs.toFixed(1)} s, the first ${r.waited.toFixed(1)} waiting, ${r.loud.toFixed(1)} on his way not sneaking`;
const range = (ms: Moment[]) => (ms.length ? `x ${Math.min(...ms.map((m) => m.at.x)).toFixed(1)}…${Math.max(...ms.map((m) => m.at.x)).toFixed(1)}` : 'x -');
function sum(variant: string, z: number, rs: Out[]): string {
  const of = (id: number) => {
    const by = (how: Notice) => rs.map((r) => r.first[id][how]).filter((m): m is Moment => own(m));
    const s = by('suspicious'), a = by('alert');
    return `${id}: suspicious ${s.length} (${range(s)}), alert ${a.length} (${range(a)}), told ${rs.filter((r) => r.first[id].alert?.reason === 'group').length}`;
  };
  const either = (how: Notice) => rs.filter((r) => ARCHERS.some((id) => own(r.first[id][how]))).length;
  return `PCN2 SUM ${variant} | z ${z} | runs ${rs.length} | either: suspicious ${either('suspicious')}, alert ${either('alert')} | ${ARCHERS.map(of).join(' | ')} | stuck ${rs.filter((r) => r.end === 'stuck').length}, died ${rs.filter((r) => r.end === 'died').length}`;
}

const on = ENV.MEASURE === '1' ? it : it.skip;
describe('the Arrow Walk, sneaking past under its gallery (MEASURE=1)', () => {
  for (const variant of Object.keys(WATCH))
    for (const z of LINES)
      on(`${variant} z ${z}`, { timeout: 7_200_000 }, () => {
        const N = Number(ENV.PC_SEEDS ?? 20), rs: Out[] = [];
        for (let k = 1; k <= N; k++) {
          rs.push(run(variant, z, k));
          console.log(line(variant, z, rs[k - 1]));
        }
        console.log(sum(variant, z, rs));
        expect(rs.length).toBe(N);
        expect(rs.length).toBeGreaterThan(0);
        for (const r of rs) expect(['through', 'stuck'], `seed ${r.seed} ended ${r.end} at ${r.where}`).toContain(r.end);
      });
});
