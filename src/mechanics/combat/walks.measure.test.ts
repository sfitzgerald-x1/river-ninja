// MAY THE WHITES FIGHT ON THE WALL-WALKS? (the palace owner, 8542ac1f; the Lead's two conditions.) The palace as built
// (buildJourney(1)), the whites of 502 (the drill yard, W1) and 507 (the garden, W4) with their boxes taking in the walk
// beside their court — set on the level HERE; the level's own change is the owner's. Their first squad is taken off the level,
// so they rise on the first check that sees him in their box; every other enemy is off it too. The bars that would be shut
// during that fight are solid. Real Player, real factories, 999 hearts (every hit is counted, nobody dies).
//   (2) NO PLACE TO REST: 20 stands a place (20 facings, a few cm apart), first landed cut after he is there — standing from
//       the rise, and walking up to it from the floor with the whites already risen.
//   (1) FAIR ON THE WALK: 20 runs of 60 s on the top, a player who only rolls, on every tell; what landed on him, and for
//       every cut of BOTH conditions its cue and its tell; where every arrival and landing stood.
// MEASURE=1 WK=2,1 npx vitest run src/mechanics/combat/walks.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { scriptedInput } from '../../core/input';
import { box3, rightFromYaw, Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { isUnstandableTop, onCapAt } from '../shared/kinematics';
import { landingFor, landingOk, leapClear, strikeReaches } from '../phantom/appear';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
const H = 1.7, R = 0.35;

interface CourtSpec { group: number; leash: Box3; openGroups: number[] }
/** the owner's boxes, and the floor groups already beaten when this court's whites are up (their gates stand open) */
const YARD: CourtSpec = { group: 502, leash: box3(-39.5, 67.5, 788.6, 61.5, 71, 818.5), openGroups: [500] };
const GARDEN: CourtSpec = { group: 507, leash: box3(-28, 67.5, 833, 38, 71, 900), openGroups: [500, 501, 502, 503] };

const RAW = new Map<string, Level>();
function levelFor(c: CourtSpec): Level {
  const key = String(c.group);
  const have = RAW.get(key);
  if (have) return have;
  const L = (A.buildJourney as (s: number) => Level)(1);
  L.spawns.enemies = L.spawns.enemies.filter((e) => e.groupId === c.group);
  if (L.spawns.enemies.length !== 2) throw new Error(`group ${c.group} has ${L.spawns.enemies.length} members`);
  for (const e of L.spawns.enemies) {
    if (!e.ambush?.leash) throw new Error('no leash on the level');
    if (ENV.WK_AUTH) c.leash = e.ambush.leash; // (the level's own box: rn/palace-cand carries the walks)
    else e.ambush.leash = { min: { ...c.leash.min }, max: { ...c.leash.max } };
  }
  let id = 900000;
  let bars = 0;
  for (const g of L.barredGates ?? []) {
    if (g.groups.includes(c.group)) g.court = { min: { ...c.leash.min }, max: { ...c.leash.max } };
    if (g.groups.every((q) => c.openGroups.includes(q))) continue;
    for (const b of g.bar) { L.solids.push({ id: id++, box: b, material: 'wood', tag: 'gate', slideTop: true } as Solid); bars++; }
  }
  // (a trial: the slots beside and behind the moat's north stair filled to its head)
  if (ENV.WK_FILL && c.group === 507) for (const b of [ENV.WK_FILL === 'C' ? box3(-28, 64, 863.9, -22.2, 67.7, 869.9) : box3(-24, 64, 863.9, -22.2, 67.7, 869.6)]) L.solids.push({ id: id++, box: b, material: 'stone', tag: 'trial-fill' } as Solid);
  L.forts = []; // (no boss in this measurement)
  console.log(`WK level ${ENV.SHA ?? ''}: group ${c.group}, box x ${c.leash.min.x}…${c.leash.max.x} z ${c.leash.min.z}…${c.leash.max.z}, ${bars} bar boxes shut; trigger at (${L.spawns.enemies[0].ambush!.at.x}, ${L.spawns.enemies[0].ambush!.at.z}) r ${L.spawns.enemies[0].ambush!.radius}`);
  RAW.set(key, L);
  return L;
}

/** what a body's footprint at `p` rests on: 'merlon', 'cap' (a slide-off top), or the centre support's tag */
function footing(ph: PhysicsWorld, L: Level, p: Vec3): string {
  if (onCapAt(ph as never, p.x, p.y, p.z, R, H)) return 'cap';
  let centre = 'ground';
  for (const [dx, dz] of [[0, 0], [-R, -R], [R, -R], [-R, R], [R, R]]) {
    const x = p.x + dx * 0.95, z = p.z + dz * 0.95;
    for (const s of L.solids) {
      const b = s.box;
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || Math.abs(b.max.y - p.y) > 0.12) continue;
      if (s.tag === 'merlon') return 'merlon';
      if (isUnstandableTop(s as B)) return 'cap';
      if (dx === 0 && dz === 0) centre = s.tag ?? 'solid';
    }
  }
  return centre;
}

interface Cut { t: number; kind: string; tell: number; tellDur: number; cue: number; cueDur: number; at: Vec3; from: Vec3; sinceRoll: number }
interface Run { roseAt: number; readyAt: number; cuts: Cut[]; tells: number; arrivals: { t: number; to: Vec3; on: string; dy: number }[]; badStands: string[]; badSteps: number; letGo: number; end: Vec3; offMax: number; errAtReady: number; minGapTells: number }

type Plan = { kind: 'stand'; at: Vec3; yaw: number; route?: Vec3[]; snap?: Vec3 } | { kind: 'dodge'; at: Vec3; yaw: number; xLo: number; xHi: number };

function run(c: CourtSpec, plan: Plan, seconds: number, trace?: (line: string) => void, onSearch?: (q: B) => void, onStep?: (W: B[]) => void): Run {
  const L0 = levelFor(c);
  const start = plan.kind === 'stand' && plan.route ? plan.route[0] : plan.at;
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: { ...start }, playerYaw: plan.yaw } };
  const sim = new Sim(L);
  const ph = sim.physics as PhysicsWorld;
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[];
  if (W.length !== 2 || W.some((w) => w.groupId !== c.group)) throw new Error(`other enemies on the level: ${W.map((w) => w.groupId).join(',')}`);
  player.health.max = 999;
  player.health.hp = 999;
  const ids = new Set(W.map((w) => w.id));
  // THE GAME's CHASE CAMERA: the arrival search refuses a point he can see, judged from the camera. (An input without one
  // leaves the camera at (0, 0, 0), from which nothing here is in view: arrivals come far too easily.)
  const cam = new ThirdPersonCamera();
  cam.snap(player.pos, plan.yaw);
  const out: Run = { roseAt: -1, readyAt: plan.kind === 'stand' && plan.route ? -1 : 0, cuts: [], tells: 0, arrivals: [], badStands: [], badSteps: 0, letGo: 0, end: { ...player.pos }, offMax: 0, errAtReady: 0, minGapTells: Infinity };
  const tellOf = new Map<number, { t: number; dur: number; kind: string }>();
  const cueOf = new Map<number, { t: number; dur: number }>();
  let lastTell = -99, rollAt = -99;
  const queue: number[] = [];
  sim.events.on('ambush', () => { if (out.roseAt < 0) out.roseAt = sim.time; });
  sim.events.on('teleport', (e: B) => {
    if (!ids.has(e.actorId)) return;
    if (e.phase === 'appear') {
      cueOf.set(e.actorId, { t: sim.time, dur: e.duration });
      out.arrivals.push({ t: sim.time, to: { ...e.to }, on: footing(ph, L, e.to), dy: e.to.y - player.pos.y });
    } else if (W.find((w) => w.id === e.actorId)?.awareness() === 'unaware') out.letGo++;
  });
  sim.events.on('enemyTelegraph', (e: B) => {
    if (!ids.has(e.enemyId)) return;
    out.tells++;
    out.minGapTells = Math.min(out.minGapTells, sim.time - lastTell);
    lastTell = sim.time;
    tellOf.set(e.enemyId, { t: sim.time, dur: e.duration, kind: e.kind });
    queue.push(sim.time + e.duration - 0.15); // (0.65 s into a 0.8 s leap: after it has committed its landing)
  });
  sim.events.on('hit', (e: B) => {
    if (e.targetId !== player.id || !ids.has(e.attackerId) || !(e.damage > 0)) return;
    const tl = tellOf.get(e.attackerId), cu = cueOf.get(e.attackerId);
    const w = W.find((q) => q.id === e.attackerId);
    out.cuts.push({ t: sim.time, kind: tl?.kind ?? 'none', tell: tl ? sim.time - tl.t : NaN, tellDur: tl?.dur ?? NaN, cue: cu ? sim.time - cu.t : NaN, cueDur: cu?.dur ?? NaN, at: { ...player.pos }, from: { ...w.pos }, sinceRoll: sim.time - rollAt });
  });
  const lastY = new Map<number, number>(), badT = new Map<number, number>();
  const lastState = new Map<number, string>(), seenSearch = new Map<number, unknown>();
  let wp = 1;
  const right = rightFromYaw(plan.yaw);
  for (let n = 0; n < Math.round((seconds + 14) / FIXED_DT); n++) {
    const t = sim.time;
    if (out.readyAt >= 0 && out.roseAt >= 0 && t - Math.max(out.readyAt, out.roseAt) >= seconds) break;
    if (plan.kind === 'stand' && out.cuts.some((q) => out.readyAt >= 0 && q.t >= out.readyAt)) break;
    let inp: InputState = scriptedInput([], [], [], plan.yaw);
    if (plan.kind === 'stand' && plan.route && out.readyAt < 0) {
      const g = plan.route[wp];
      const d = Math.hypot(g.x - player.pos.x, g.z - player.pos.z);
      if (d < (wp === plan.route.length - 1 ? 0.22 : 0.5)) { if (++wp >= plan.route.length) { out.readyAt = t; out.errAtReady = d; if (plan.snap) { Object.assign(player.pos, plan.snap); if (player.body?.pos) Object.assign(player.body.pos, plan.snap); } } }
      else inp = scriptedInput(['forward'], [], [], Math.atan2(g.x - player.pos.x, g.z - player.pos.z));
    } else if (plan.kind === 'dodge') {
      const due = queue.findIndex((q) => q <= t + 1e-9);
      if (due >= 0) {
        queue.splice(0, due + 1);
        // along the walk, toward its longer side
        const dir = player.pos.x - plan.xLo > plan.xHi - player.pos.x ? -1 : 1;
        inp = scriptedInput([Math.sign(right.x) === dir ? 'right' : 'left'], ['dodge'], [], plan.yaw);
        rollAt = t;
      } else if (!queue.length && t - rollAt > 0.7) {
        const dx = plan.at.x - player.pos.x, dz = plan.at.z - player.pos.z;
        if (Math.hypot(dx, dz) > 0.6) inp = scriptedInput(['forward'], [], [], Math.atan2(dx, dz));
      }
    }
    cam.yaw = inp.cameraYaw;
    cam.follow(player.pos, FIXED_DT, ph);
    inp.cameraPos = { ...cam.position };
    sim.step(inp, FIXED_DT);
    if (onStep && out.readyAt >= 0 && out.roseAt >= 0) onStep(W);
    if (onSearch) for (const w of W) {
      const q = w.debug().search;
      if (q && q !== seenSearch.get(w.id)) { seenSearch.set(w.id, q); onSearch(q); }
    }
    if (trace) for (const w of W) {
      const d = w.debug();
      const st = `${w.awareness()}/${d.role}/${d.seq}${w.untargetable?.() || w.view().untargetable ? '/PHASED OUT' : ''}`;
      const srch = d.search && d.search !== seenSearch.get(w.id) ? d.search : null;
      if (srch) seenSearch.set(w.id, d.search);
      if (st !== lastState.get(w.id) || srch) {
        lastState.set(w.id, st);
        const why: Record<string, number> = {};
        if (srch) for (const q of srch.candidates) why[q.reason ?? 'OK'] = (why[q.reason ?? 'OK'] ?? 0) + 1;
        trace(`${sim.time.toFixed(2)} #${w.id} ${st} at (${w.pos.x.toFixed(1)}, ${w.pos.y.toFixed(1)}, ${w.pos.z.toFixed(1)}) ${Math.hypot(w.pos.x - player.pos.x, w.pos.z - player.pos.z).toFixed(1)} m knows ${d.lastKnown ? `(${d.lastKnown.x.toFixed(1)}, ${d.lastKnown.y.toFixed(1)}, ${d.lastKnown.z.toFixed(1)})` : '-'} wait ${d.cooldown?.toFixed?.(1)}${srch ? ` SEARCH ${srch.chosen ? `OK (${srch.chosen.pos.x.toFixed(1)}, ${srch.chosen.pos.y.toFixed(1)}, ${srch.chosen.pos.z.toFixed(1)})` : 'NONE'} ${Object.entries(why).map(([k, v]) => `${k} ${v}`).join(' ')}` : ''}`);
      }
    }
    if (out.readyAt >= 0) out.offMax = Math.max(out.offMax, Math.abs(player.pos.y - plan.at.y));
    for (const w of W) {
      const v = w.view();
      if (w.hp() <= 0 || (v.presence ?? 1) < 0.99) { badT.delete(w.id); continue; }
      // (SUPPORTED on it: feet on its top and not moving up or down, for 3 steps running — a leap's arc only passes over)
      const on = Math.abs(w.pos.y - (lastY.get(w.id) ?? 1e9)) < 1e-3 ? footing(ph, L, w.pos) : '';
      lastY.set(w.id, w.pos.y);
      const k = on === 'merlon' || on === 'cap' ? (badT.get(w.id) ?? 0) + 1 : 0;
      badT.set(w.id, k);
      if (k > 0) out.badSteps++;
      if (k === 3) out.badStands.push(`${on} (${w.pos.x.toFixed(1)}, ${w.pos.y.toFixed(1)}, ${w.pos.z.toFixed(1)}) t ${sim.time.toFixed(1)} ${w.debug?.().seq ?? ''}/${w.debug?.().role ?? ''}`);
    }
  }
  out.end = { ...player.pos };
  return out;
}

interface ThrowRun { lost: number; died: boolean; kills: number[]; secs: number; throws: number; thrownHits: number; tells: number; phaseOuts: number; offDeck: number; cutsAt: string[] }
/** THROWS FROM THE TOP (the Lead's row): on the deck, the whites risen; he looks at the nearest white he can see and throws at
 *  every chance (the real supply), rolls along the walk on each warning (`miss` = the share he misses), and walks back to
 *  his place. Seven hearts. Ends when both whites are dead, he is, or after `limit` s. */
function throwRun(c: CourtSpec, home: Vec3, xLo: number, xHi: number, seed: number, miss: number, limit: number): ThrowRun {
  const L0 = levelFor(c);
  // (he starts 6 m along the deck and walks to his place: a court's group that finds him inside its box on its FIRST step
  //  takes it for a reload at a shrine and stays down until he has moved 4 m — in the game he has walked in long before)
  const begin = { ...home, x: home.x - xLo > xHi - home.x ? home.x - 6 : home.x + 6 };
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: begin, playerYaw: 0 } };
  const sim = new Sim(L);
  const ph = sim.physics as PhysicsWorld;
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[];
  player.health.max = 7;
  player.health.hp = 7;
  const ids = new Set(W.map((w) => w.id));
  const rng = new Rng(seed * 7919 + 5);
  const cam = new ThirdPersonCamera();
  cam.snap(player.pos, 0);
  const out: ThrowRun = { lost: 0, died: false, kills: [], secs: limit, throws: 0, thrownHits: 0, tells: 0, phaseOuts: 0, offDeck: 0, cutsAt: [] };
  const queue: number[] = [];
  let rollAt = -99, fire = 0, rose = -1;
  sim.events.on('ambush', () => { if (rose < 0) rose = sim.time; });
  sim.events.on('throw', (e: B) => { if (e.ownerId === player.id) out.throws++; });
  sim.events.on('enemyTelegraph', (e: B) => {
    if (!ids.has(e.enemyId)) return;
    out.tells++;
    if (rng.next() >= miss) queue.push(sim.time + e.duration - 0.15);
  });
  sim.events.on('hit', (e: B) => {
    if (e.attackerId === player.id && ids.has(e.targetId)) { if (e.kind === 'shuriken') out.thrownHits++; if (e.killed) out.kills.push(sim.time - Math.max(0, rose)); }
    if (e.targetId === player.id && ids.has(e.attackerId) && e.damage > 0) { out.lost += e.damage; out.cutsAt.push(`${sim.time.toFixed(1)} s (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)})`); }
  });
  const chest = (a: B): Vec3 => ({ x: a.pos.x, y: a.pos.y + 1.05, z: a.pos.z });
  for (let n = 0; n < Math.round(limit / FIXED_DT); n++) {
    const t = sim.time;
    if (!player.alive()) { out.died = true; out.secs = t; break; }
    if (W.every((w) => w.hp() <= 0)) { out.secs = t - Math.max(0, rose); break; }
    const me = chest(player);
    const seen = W.filter((w) => { const v = w.view(); return w.hp() > 0 && w.awareness() !== 'unaware' && !v.untargetable && (v.presence ?? 1) > 0.9 && ph.lineOfSight(me, chest(w)); })
      .sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z));
    const tg = seen[0];
    const c0 = tg ? chest(tg) : null;
    const yaw = c0 ? Math.atan2(c0.x - me.x, c0.z - me.z) : 0;
    let down: Action[] = [], pressed: Action[] = [], look = yaw;
    const due = queue.findIndex((q) => q <= t + 1e-9);
    if (due >= 0) {
      queue.splice(0, due + 1);
      const dir = player.pos.x - xLo > xHi - player.pos.x ? -1 : 1;
      const r = rightFromYaw(yaw), fw = { x: Math.sin(yaw) };
      down = [Math.abs(r.x) >= Math.abs(fw.x) ? (Math.sign(r.x) === dir ? 'right' : 'left') : Math.sign(fw.x) === dir ? 'forward' : 'back'];
      pressed = ['dodge'];
      rollAt = t;
    } else if (!queue.length && t - rollAt > 0.7) {
      const dx = home.x - player.pos.x, dz = home.z - player.pos.z;
      if (Math.hypot(dx, dz) > 1.2) { look = Math.atan2(dx, dz); down = ['forward']; }
      else if (tg && t >= fire) { pressed = ['throw']; fire = t + 0.32; }
    }
    cam.yaw = look;
    cam.pitch = c0 && look === yaw ? Math.max(-1.1, Math.min(0.7, Math.atan2(c0.y - me.y, Math.hypot(c0.x - me.x, c0.z - me.z)))) : -0.25;
    cam.follow(player.pos, FIXED_DT, ph);
    const inp = scriptedInput(down, pressed, [], look);
    inp.cameraPos = { ...cam.position };
    const a = c0 && look === yaw ? { x: c0.x - cam.position.x, y: c0.y - cam.position.y, z: c0.z - cam.position.z } : { x: Math.sin(look), y: 0, z: Math.cos(look) };
    const l = Math.hypot(a.x, a.y, a.z) || 1;
    inp.aimDir = { x: a.x / l, y: a.y / l, z: a.z / l };
    sim.step(inp, FIXED_DT);
    if (Math.abs(player.pos.y - home.y) > 0.6) out.offDeck += FIXED_DT;
  }
  if (rose < 0) throw new Error(`THE WHITES NEVER ROSE (home (${home.x.toFixed(1)}, ${home.z.toFixed(1)}), he ended at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)})): no result`);
  out.phaseOuts = W.reduce((a, w) => a + (w.perchOuts ?? 0), 0);
  return out;
}

const f = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const feetAt = (c: CourtSpec, x: number, z: number, fromY = 72): Vec3 => ({ x, y: new PhysicsWorld(levelFor(c)).groundHeight(x, z, fromY).y + 0.01, z });

const PH0 = new Map<string, PhysicsWorld>();
const ph0 = (c: CourtSpec): PhysicsWorld => { const k = String(c.group); let p = PH0.get(k); if (!p) PH0.set(k, (p = new PhysicsWorld(levelFor(c)))); return p; };
/** the fairness of every cut and arrival of a set of runs */
function fairness(name: string, rs: Run[]): string {
  const cuts = rs.flatMap((r) => r.cuts), arr = rs.flatMap((r) => r.arrivals);
  const on: Record<string, number> = {};
  for (const a of arr) on[a.on] = (on[a.on] ?? 0) + 1;
  const short = cuts.filter((c) => !(c.tell >= 0.8 - 1.5 * FIXED_DT));
  const noCue = cuts.filter((c) => !(c.cue >= c.cueDur - 1.5 * FIXED_DT));
  const bad = rs.flatMap((r) => r.badStands);
  return `WK FAIR ${name}: ${cuts.length} cuts, warning min ${f(Math.min(...cuts.map((c) => c.tell)), 2)} s, under 0.8 s ${short.length}; without a portal first ${noCue.length}${noCue.length ? ` [${noCue.slice(0, 4).map((c) => `${c.kind}, warned ${f(c.tell, 2)} s, he at (${f(c.at.x)}, ${f(c.at.y)}, ${f(c.at.z)}), it at (${f(c.from.x)}, ${f(c.from.y)}, ${f(c.from.z)})`).join('; ')}]` : ''} (cue min ${f(Math.min(...cuts.map((c) => c.cue)), 2)} of ${f(Math.min(...cuts.map((c) => c.cueDur)), 2)} s) | ${arr.length} arrivals on ${Object.entries(on).map(([k, v]) => `${k} ${v}`).join(', ')} | arrivals on a merlon or slide-off top ${(on.merlon ?? 0) + (on.cap ?? 0)}; stood on one ${bad.length} times, ${f(rs.reduce((a, r) => a + r.badSteps, 0) * FIXED_DT)} s in all${bad.length ? ` (${bad.slice(0, 5).join('; ')})` : ''} | tells ${rs.reduce((a, r) => a + r.tells, 0)}, closest two ${f(Math.min(...rs.map((r) => r.minGapTells)), 2)} s | let go ${rs.reduce((a, r) => a + r.letGo, 0)}`;
}

describe('the whites on the wall-walks', () => {
  it('the level carries both courts’ whites with a leash (the measurement itself runs with MEASURE=1)', { timeout: 600_000 }, () => {
    for (const c of [YARD, GARDEN]) expect(levelFor(c).spawns.enemies).toHaveLength(2);
  });

  it.skipIf(!ENV.MEASURE)('THE WALKS', { timeout: 7_200_000 }, () => {
    const parts = (ENV.WK ?? '2,1').split(',');
    const N = Number(ENV.WK_N ?? 20);
    for (const [c, xs, z0, z1] of [[YARD, [-36, 0, 40], 788.6, 793], [GARDEN, [-26, 0, 25], 833, 837]] as [CourtSpec, number[], number, number][]) {
      // where on the deck can he stand, and is any of it outside the box?
      const ph = new PhysicsWorld(levelFor(c));
      for (const x of xs) {
        const free: number[] = [];
        for (let z = z0; z <= z1; z += 0.05) if (Math.abs(ph.groundHeight(x, z, 72).y - 70.5) < 0.05 && ph.isFree({ min: { x: x - R, y: 70.55, z: z - R }, max: { x: x + R, y: 70.5 + H, z: z + R } })) free.push(z);
        console.log(`WK DECK group ${c.group} x ${x}: he can stand at z ${f(Math.min(...free), 2)}…${f(Math.max(...free), 2)}; the box starts at z ${c.leash.min.z}${free.length && Math.min(...free) < c.leash.min.z ? ' — SOME OF IT IS OUTSIDE THE BOX' : ''}`);
      }
    }
    const yaws = (i: number) => (i / N) * Math.PI * 2;
    const jit = (i: number) => ({ dx: 0.1 * Math.cos(i * 2.4), dz: 0.1 * Math.sin(i * 2.4) });
    const spread = (a: number, b: number) => (i: number) => a + ((b - a) * (i + 0.5)) / N;
    type Place = { name: string; c: CourtSpec; at: (i: number) => [number, number]; route: (p: [number, number]) => [number, number][] };
    const PLACES: Place[] = [
      { name: 'W1 west ramp, middle (−35.5, 794.5)', c: YARD, at: () => [-35.5, 794.5], route: (p) => [[-35.75, 799.5], p] },
      { name: 'W1 west ramp, top (−36.5, 793.5)', c: YARD, at: () => [-36.5, 793.5], route: (p) => [[-35.75, 799.5], [-35.9, 795.5], p] },
      { name: 'W1 top, west run (20 places x −36…23)', c: YARD, at: (i) => [spread(-36, 23)(i), 790], route: (p) => [[6, 798], [6, 794], [6, 790.3], p] },
      { name: 'W1 top, east run (20 places x 33…60.5)', c: YARD, at: (i) => [spread(33, 60.5)(i), 790], route: (p) => [[50, 798], [50, 794], [50, 790.3], p] },
      { name: 'W1 the filled pocket (−38.3, 794.5)', c: YARD, at: () => [-38.3, 794.5], route: (p) => [[-35.75, 799.5], [-35.75, 794], [-35.9, 791], [-38, 791.2], p] },
      { name: 'W4 west flight (−19, 837.5)', c: GARDEN, at: () => [-19, 837.5], route: (p) => [[-19.5, 843], p] },
      { name: 'W4 west flight, foot (−20, 839.5)', c: GARDEN, at: () => [-20, 839.5], route: (p) => [[-19.5, 843], p] },
      { name: 'W4 top, mid-deck (20 places x −27…27)', c: GARDEN, at: (i) => [spread(-27, 27)(i), 834.9], route: (p) => [[-19.5, 843], [-19.5, 838.5], [-19.5, 835], p] },
      { name: 'W4 top, against its south wall (20 places x −27…27)', c: GARDEN, at: (i) => [spread(-27, 27)(i), 833.4], route: (p) => [[-19.5, 843], [-19.5, 838.5], [-19.5, 834.5], p] },
      { name: '(control) the yard’s floor (0, 800)', c: YARD, at: () => [0, 800], route: (p) => [[0, 806], p] },
      { name: '(control) the garden’s floor (12, 850)', c: GARDEN, at: () => [12, 850], route: (p) => [[12, 856], p] },
    ];
    if (parts.includes('R')) {
      // THE REFUSALS at the two worst walk-top places: every arrival search of the stands not struck within 6 s, by reason
      const spots: [string, CourtSpec, (i: number) => [number, number]][] = [['W1 top, east of the sanmon', YARD, (i) => [spread(33, 60.5)(i), 790]], ['W4 top, by its south wall', GARDEN, (i) => [spread(-27, 27)(i), 833.4]]];
      for (const [nm, c, at] of spots) {
        const tally = { slow: {} as Record<string, number>, ok: {} as Record<string, number> };
        const found = { slow: 0, ok: 0 }, searches = { slow: 0, ok: 0 }, n = { slow: 0, ok: 0 };
        for (let i = 0; i < N; i++) {
          const mine: B[] = [];
          const r = run(c, { kind: 'stand', at: feetAt(c, ...at(i)), yaw: yaws(i) }, 20, undefined, (q) => mine.push(q));
          const k = r.roseAt >= 0 && r.cuts[0] && r.cuts[0].t - r.roseAt <= 6 ? 'ok' : 'slow';
          n[k]++;
          for (const q of mine) { searches[k]++; if (q.chosen) found[k]++; for (const cand of q.candidates) { const why = cand.reason ?? 'accepted'; tally[k][why] = (tally[k][why] ?? 0) + 1; } }
        }
        for (const k of ['slow', 'ok'] as const) {
          const tot = Object.values(tally[k]).reduce((a, b) => a + b, 0);
          console.log(`WR ${nm}: ${n[k]} stands ${k === 'slow' ? 'NOT struck within 6 s' : 'struck within 6 s'}: ${searches[k]} searches, ${found[k]} found a point; ${tot} positions: ${Object.entries(tally[k]).sort((a, b) => b[1] - a[1]).map(([w, v]) => `${w} ${v} (${((100 * v) / tot).toFixed(0)}%)`).join(', ')}`);
        }
      }
    }
    if (parts.includes('S') || parts.includes('M')) {
      // WHY THE TOPS ARE SLOW, on the level's own whites (unseen until they rise): he walks 6 m along the deck to his place
      // (a group that finds him in its box on its first step stays down until he has moved 4 m). Per stand: did they rise,
      // is he in their box, how the time to the first cut (or 20 s) divides between what each white is doing, the searches.
      type Spot = [string, CourtSpec, (i: number) => [number, number], number, { from: (i: number) => [number, number]; y: number; put?: Vec3[]; snap?: Vec3; snapDz?: number; snapAt?: (i: number) => Vec3 }?];
      // THE DRY MOAT (the palace owner: a garden fight stood still for 45 s with him on its north stair and both whites on the bank)
      const lane = (i: number) => { const z = spread(838, 862)(i); return z > 852.5 && z < 859.5 ? (i % 2 ? 852 : 860) : z; }; // (clear of the bridge's deck)
      const north = (z: number) => (z > 850 ? z - 6 : z + 6);
      const LOGGED: [number, number] = [-23.6, 866.8];
      const BANK: [number, number][] = [[-23.6, 861.1], [-23, 861.1], [-23.6, 860.3], [-23.6, 842.7], [-23, 842.7], [-23.6, 843.5], [-23.6, 839.3], [-23, 839.3], [-23.6, 838], [-23.6, 846], [-23.6, 850], [-23.6, 863.7]];
      const MOAT: Spot[] = [
        ['the moat, as logged (−23.6, 866.8)', GARDEN, () => [-25, 866.8], 0, { from: () => [-26, 860], y: 67.4, snap: { x: LOGGED[0], y: 66.02, z: LOGGED[1] } }],
        ['the moat, as logged, both whites put where they stood', GARDEN, () => [-25, 866.8], 0, { from: () => [-26, 860], y: 67.4, snap: { x: LOGGED[0], y: 66.02, z: LOGGED[1] }, put: [{ x: -21.5, y: 68, z: 869.2 }, { x: -21.2, y: 67.9, z: 865.7 }] }],
        ['one place on the north stair (−26, 866), 20 facings', GARDEN, () => [-26, 866], 0, { from: () => [-26, 859.8], y: 69 }],
        ['the slot’s north end, put at (−23.6, 868.7)', GARDEN, () => [-25, 867.4], 0, { from: () => [-26, 860], y: 69, snap: { x: -23.6, y: 68, z: 868.7 } }],
        ['the slot’s south end, put at (−23.4, 864.8)', GARDEN, () => [-25, 865.4], 0, { from: () => [-26, 860], y: 69, snap: { x: -23.4, y: 66.6, z: 864.8 } }],
        ['behind the north stair’s head, put at z 868.6', GARDEN, (i) => [spread(-27.4, -23.8)(i), 867.4], 0, { from: () => [-26, 860], y: 69, snapDz: 1.2 }],
        ['the filled end (option C)', GARDEN, (i) => [spread(-27.4, -22.6)(i), 864.5 + ((i * 7) % 20) * 0.25], 0, { from: () => [-20.5, 866], y: 69, snapDz: 0.01 }],
        // (other pockets like the slot? he is put on the bank's foot beside the two stairs, and along the bank between them)
        ['the bank’s foot, beside the stairs and between them', GARDEN, (i) => [-25.6, BANK[i % BANK.length][1]], 0, { from: (i) => [-26, BANK[i % BANK.length][1] > 850 ? 860 : 847], y: 66.5, snapAt: (i) => { const [x, z] = BANK[i % BANK.length]; return { x, y: ph0(GARDEN).groundHeight(x, z, 68).y + 0.3, z }; } }],
        ['the moat’s floor', GARDEN, (i) => [-26, lane(i)], 0, { from: (i) => [-26, north(lane(i))], y: 66.5 }],
        ['the moat’s north stair', GARDEN, (i) => [-26, spread(864.3, 867.7)(i)], 0, { from: () => [-26, 859.8], y: 69 }],
        ['the bank’s stair at z 841', GARDEN, (i) => [spread(-25.1, -22.3)(i), 841], 0, { from: () => [-26, 847.5], y: 69 }],
        ['the bank’s stair at z 862.75', GARDEN, (i) => [spread(-25.1, -22.3)(i), 862.75], 0, { from: () => [-26, 851], y: 69 }],
      ];
      const TOPS: Spot[] = [['W1 top, east of the sanmon', YARD, (i) => [spread(33, 60.5)(i), 790], 47], ['W4 top, by its south wall', GARDEN, (i) => [spread(-27, 27)(i), 833.4], 0], ['W4 top, mid-deck', GARDEN, (i) => [spread(-27, 27)(i), 834.9], 0]];
      if (parts.includes('M')) {
        // what the ground is there: heights round the north stair, '*' = no room for his body
        const ph = new PhysicsWorld(levelFor(GARDEN));
        const g = (x: number, z: number, from: number) => { const y = ph.groundHeight(x, z, from).y; return `${y.toFixed(1)}${ph.isFree({ min: { x: x - R, y: y + 0.42, z: z - R }, max: { x: x + R, y: y + H, z: z + R } }) ? '' : '*'}`; };
        for (const z of [860, 862.75, 864, 865, 866, 866.8, 867.5, 868.5, 870, 872]) console.log(`WS GROUND z ${z}: ${[-28.5, -27.5, -26.5, -25.5, -24.5, -24, -23.6, -23.2, -22.5, -21.5, -20.5, -19].map((x) => `${x}:${g(x, z, 69)}`).join('  ')}`);
      }
      for (const [nm, c, at, midX, own] of [...(parts.includes('S') ? TOPS : []), ...(parts.includes('M') ? MOAT : [])].filter(([n]) => !ENV.WK_ONLY || ENV.WK_ONLY.split('|').some((q) => n.includes(q)))) {
        const agg = { slow: { n: 0, searches: 0, found: 0, share: {} as Record<string, number>, why: {} as Record<string, number> }, ok: { n: 0, searches: 0, found: 0, share: {} as Record<string, number>, why: {} as Record<string, number> } };
        const firsts: string[] = [];
        let neverRose = 0, outBox = 0;
        for (let i = 0; i < N; i++) {
          const [x, z] = at(i);
          const from = own ? feetAt(c, ...own.from(i), 66.5) : feetAt(c, x + (x > midX ? -6 : 6), z), to = feetAt(c, x, z, own?.y ?? 72);
          let put = !own?.put, still = 0, longest = 0;
          const mine: B[] = [];
          const share: Record<string, number> = {};
          // (the bank's stairs are entered from the moat's floor, square on)
          const via = nm.includes('bank') ? [feetAt(c, -26, z, 66.5)] : [];
          const r = run(c, { kind: 'stand', at: to, yaw: yaws(i), route: [from, ...via, to], ...(own?.snapAt ? { snap: own.snapAt(i) } : own?.snap && !ENV.WK_FILL ? { snap: own.snap } : own?.snap ? { snap: { ...own.snap, y: 67.72 } } : own?.snapDz ? { snap: { x, y: 67.9, z: z + own.snapDz } } : {}) }, own ? 45 : 20, undefined, (q) => mine.push(q), (W) => {
            if (!put && W.every((w) => w.awareness() === 'alert' && w.debug().seq === 'none' && (w.view().presence ?? 1) > 0.99)) { put = true; W.forEach((w, k) => { w.pos = { ...own!.put![k] }; w.vel = { x: 0, y: 0, z: 0 }; }); }
            still = put && W.every((w) => w.debug().seq === 'none') ? still + FIXED_DT : 0;
            longest = Math.max(longest, still);
            const busy = W.filter((w) => w.hp() > 0 && w.debug().holdsStrike).length;
            for (const w of W) {
              const d = w.debug();
              const k = `${w.awareness()}/${d.role}/${d.seq}${own && d.fallback ? '/FALLBACK' : ''}${own && d.takeoff ? '/take-off' : ''}${own && d.cooldown > 0 && d.seq === 'none' ? '/cooling' : ''}${w.view().untargetable ? '/PHASED OUT' : ''}${d.seq === 'none' && busy && !d.holdsStrike ? '/other strikes' : ''}`;
              share[k] = (share[k] ?? 0) + 1;
            }
          });
          if (r.roseAt < 0) neverRose++;
          const b = c.leash;
          if (r.end.x < b.min.x || r.end.x > b.max.x || r.end.z < b.min.z || r.end.z > b.max.z) outBox++;
          const t0 = Math.max(r.readyAt, r.roseAt);
          const cut = r.cuts.find((q) => q.t >= t0);
          const first = r.roseAt >= 0 && r.readyAt >= 0 && cut ? cut.t - t0 : Infinity;
          firsts.push(`${nm.includes('floor') || nm.includes('north stair') ? f(z, 0) : f(x, own ? 1 : 0)}:${r.readyAt < 0 ? 'NOT THERE' : r.roseAt < 0 ? 'NEVER ROSE' : f(first)}${own ? `(idle ${f(longest)}${((own.snap || own.snapDz) && i < 4) || own.snapAt ? `, he at ${f(r.end.x, 2)}, ${f(r.end.y, 2)}, ${f(r.end.z, 2)}` : ''})` : ''}`);
          const g = agg[first <= 6 ? 'ok' : 'slow'];
          g.n++;
          g.searches += mine.length;
          for (const q of mine) { if (q.chosen) g.found++; for (const cand of q.candidates) { const why = cand.reason ?? 'accepted'; g.why[why] = (g.why[why] ?? 0) + 1; } }
          for (const [k, v] of Object.entries(share)) g.share[k] = (g.share[k] ?? 0) + v;
        }
        console.log(`WS ${nm}: never rose ${neverRose}/${N}; stood outside their box ${outBox}/${N}; first cut by ${nm.includes('floor') || nm.includes('north stair') ? 'place' : 'x'}: ${firsts.join(' ')}`);
        for (const k of ['slow', 'ok'] as const) {
          const g = agg[k], top = (o: Record<string, number>, m: number) => { const t = Object.values(o).reduce((a, b) => a + b, 0); return Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, m).map(([w, v]) => `${w} ${((100 * v) / t).toFixed(0)}%`).join(', '); };
          console.log(`WS ${nm}: ${g.n} stands ${k === 'slow' ? 'NOT struck within 6 s' : 'struck within 6 s'}: ${g.searches} searches, ${g.found} found; the whites' time: ${top(g.share, 9)} | refusals: ${top(g.why, 9)}`);
        }
      }
    }
    if (parts.includes('X')) {
      // THE FILL's TWO CHECKS, by the real player alone: every way out of the moat still walks, and no new way onto the terrace (72.5)
      const base = levelFor(GARDEN);
      const solo = (at: Vec3, act: (p: B, k: number, yaw0: number) => InputState, steps: number) => {
        const L: Level = { ...base, spawns: { ...base.spawns, player: { ...at }, enemies: [] } };
        const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B;
        p.grantAbility?.('phase');
        const cam = new ThirdPersonCamera();
        cam.snap(p.pos, 0);
        let top = -Infinity;
        for (let k = 0; k < steps; k++) { const i = act(p, k, 0); cam.yaw = i.cameraYaw; cam.follow(p.pos, FIXED_DT, sim.physics as PhysicsWorld); i.cameraPos = { ...cam.position }; sim.step(i, FIXED_DT); if (p.view().grounded) top = Math.max(top, p.pos.y); }
        return { top, end: { ...p.pos } };
      };
      const walk = (way: [number, number][]) => { let w = 0; return (p: B) => { while (w < way.length - 1 && Math.hypot(way[w][0] - p.pos.x, way[w][1] - p.pos.z) < 0.5) w++; const [x, z] = way[w]; return Math.hypot(x - p.pos.x, z - p.pos.z) < 0.3 ? scriptedInput([], [], [], 0) : scriptedInput(['forward'], [], [], Math.atan2(x - p.pos.x, z - p.pos.z)); }; };
      for (const [nm, from, way] of [['the north stair', [-26, 859], [[-26, 863], [-26, 867.7]]], ['the bank’s stair at z 862.75', [-26, 851], [[-26, 862.75], [-22, 862.75]]], ['the bank’s stair at z 841', [-26, 847], [[-26, 841], [-22, 841]]], ['the north stair, then east onto the bank', [-26, 859], [[-26, 863], [-26, 867.6], [-21, 867.6]]]] as [string, [number, number], [number, number][]][]) {
        const r = solo(feetAt(GARDEN, from[0], from[1], 66.5), walk(way), 420);
        console.log(`WX OUT by ${nm}: ended (${f(r.end.x)}, ${f(r.end.y, 2)}, ${f(r.end.z)}), ${r.end.y > 67.3 ? 'OUT' : 'STILL IN THE MOAT'}`);
      }
      {
        // HE FALLS IN at the north end and WALKS: from its floor, and off the edge of the ground beside it, to the garden's floor
        const starts: [string, number, number, number][] = [];
        for (const x of [-27.6, -26.6, -25.6, -24.6]) for (const z of [860.6, 861.4, 862.2, 863, 863.5]) starts.push(['floor', x, z, 66.5]);
        for (const x of [-27.4, -26.4, -25.4, -24.4, -23.4]) starts.push(['off the north edge', x, 865.2, 69]);
        for (const z of [858.5, 860, 861.2]) starts.push(['down the bank', -21.8, z, 69]);
        const stuck: string[] = [];
        let slowest = 0;
        for (const [kind, x, z, y] of starts) {
          let fell = kind === 'floor', w = 0, t = -1, n = 0;
          const r = solo(feetAt(GARDEN, x, z, y), (p) => {
            n++;
            if (!fell) { if (p.pos.y < 66.9 || n > 150) fell = true; return scriptedInput(['forward'], [], [], kind === 'down the bank' ? -Math.PI / 2 : Math.PI); }
            const way: [number, number][] = [[-26, 862.75], [-21.4, 862.75]], [gx, gz] = way[w];
            if (w < 1 && Math.hypot(gx - p.pos.x, gz - p.pos.z) < 0.4) w++;
            if (t < 0 && p.pos.y > 67.7 && p.pos.x > -22.3 && p.view().grounded) t = n * FIXED_DT;
            return scriptedInput(t >= 0 ? [] : ['forward'], [], [], Math.atan2(way[w][0] - p.pos.x, way[w][1] - p.pos.z));
          }, 900);
          if (t < 0) stuck.push(`${kind} (${x}, ${z}) ended (${f(r.end.x)}, ${f(r.end.y)}, ${f(r.end.z)})`); else slowest = Math.max(slowest, t);
        }
        console.log(`WX WALKS OUT from the north end: ${starts.length - stuck.length}/${starts.length} out by the bank's stair, slowest ${f(slowest)} s${stuck.length ? ` | NOT OUT: ${stuck.join('; ')}` : ''}`);
      }
      const from: [string, number, number, number][] = [['stair head', -26, 867.6, 69], ['stair head, east side', -24.4, 867.6, 69], ['the bank', -22, 868, 69], ['the bank by the slope', -23.2, 870.5, 70], ...(ENV.WK_FILL ? [['THE FILL, north end', -23.2, 869, 69], ['THE FILL, middle', -23.2, 866.5, 69], ['THE FILL, south end', -23.2, 864.4, 69]] as [string, number, number, number][] : [])];
      for (const [nm, x, z, y] of from) {
        let best = -Infinity, up = 0, n = 0, how = '';
        for (let a = -100; a <= 40; a += 10) for (const mode of ['jump', 'late double', 'early double', 'double + phase', 'run-up from 2 m']) {
          const yaw = (a * Math.PI) / 180, back = mode.startsWith('run-up') ? 2 : 0;
          const s = feetAt(GARDEN, x - Math.sin(yaw) * back, z - Math.cos(yaw) * back, y);
          if (Math.abs(s.y - feetAt(GARDEN, x, z, y).y) > 1) continue;
          const j0 = back ? 14 : 4, j2 = j0 + (mode === 'early double' ? 10 : 22);
          const r = solo(s, (_p, k) => scriptedInput(['forward', 'sprint', ...(k >= j0 ? ['jump'] : [])] as Action[], k === j0 || (mode !== 'jump' && k === j2) || (mode !== 'jump' && k > j2 && k % 20 === 0) ? ['jump'] : mode.includes('phase') && k === j2 + 12 ? ['phase' as Action] : [], [], yaw), 260);
          n++;
          if (r.top > best) { best = r.top; how = `${mode}, heading ${a}°, ended (${f(r.end.x)}, ${f(r.end.y)}, ${f(r.end.z)})`; }
          if (r.top > 71.9) up++;
        }
        console.log(`WX UP from ${nm} (${x}, ${f(feetAt(GARDEN, x, z, y).y)}, ${z}): stood on the terrace in ${up}/${n} tries; highest footing ${f(best, 2)} (${how})`);
      }
    }
    if (parts.includes('G')) {
      // WHY NO GROUND LEAP reaches him on the north stair: from every standing place 1 … 6 m round him, the planner's own tests
      const L0 = levelFor(GARDEN);
      for (const [hx, hz] of [[-26, 864.6], [-26, 866], [-26, 867], [-26, 867.7], [-26, 855], [-23.2, 866.5]] as [number, number][]) {
        const him = feetAt(GARDEN, hx, hz, 69), L: Level = { ...L0, spawns: { ...L0.spawns, player: him, enemies: [] } };
        const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B;
        for (let k = 0; k < 20; k++) sim.step(scriptedInput([], [], [], 0), FIXED_DT);
        const ctx = (sim as B).context(scriptedInput([], [], [], 0), FIXED_DT), at = { ...p.pos };
        const why: Record<string, number> = {}, ok: string[] = [], ex: Record<string, string> = {};
        for (let r = 1.5; r <= 6; r += 0.5) for (let k = 0; k < 32; k++) {
          const a = (k * Math.PI) / 16, x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r, g = ph0(GARDEN).groundHeight(x, z, at.y + 3);
          const from = { x, y: g.y + 0.001, z };
          const say = (w: string) => { why[w] = (why[w] ?? 0) + 1; ex[w] ??= `(${f(x)}, ${f(g.y)}, ${f(z)})`; };
          if (x < -28 || x > 38 || z < 833 || z > 900) { say('take-off outside the box'); continue; }
          if (!landingOk(ctx, from)) { say('no footing to leap from'); continue; }
          if (!sim.physics.lineOfSight({ x, y: from.y + H * 0.6, z }, { x: at.x, y: at.y + H * 0.6, z: at.z })) { say('no sight of him'); continue; }
          const land = landingFor(ctx, from, at);
          const w = !strikeReaches(ctx, land, at, from) ? `the cut does not reach him from its landing` : !landingOk(ctx, land) ? 'no footing to land on' : !leapClear(ctx, from, land, [p]) ? 'the leap is blocked' : 'CAN STRIKE';
          say(w);
          if (w === 'CAN STRIKE') ok.push(`(${f(x)}, ${f(g.y)}, ${f(z)})`);
        }
        console.log(`WG he stands at (${f(at.x)}, ${f(at.y, 2)}, ${f(at.z)}): ${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w} ${n} e.g. ${ex[w]}`).join(' | ')}${ok.length ? ` || can strike from ${ok.slice(0, 6).join(' ')}` : ' || NOWHERE'}`);
      }
    }
    if (parts.includes('T'))
      for (const [nm, c, x, z, deg] of [['W4 flight', GARDEN, -19, 837.5, 0], ['W4 foot', GARDEN, -20, 839.8, 0], ['W1 east', YARD, 36.4, 790, 36], ['W1 east', YARD, 45, 790, 0], ['W1 west', YARD, -5, 790, 180], ['W4 top', GARDEN, -4.1, 834.9, 144], ['W1 ramp top', YARD, -36.5, 793.5, 252]] as [string, CourtSpec, number, number, number][]) {
        console.log(`WT ===== ${nm} (${x}, ${z}) facing ${deg}°`);
        const r = run(c, { kind: 'stand', at: feetAt(c, x, z), yaw: (deg * Math.PI) / 180 }, 20, (l) => console.log(`WT ${l}`));
        console.log(`WT first cut ${r.cuts[0] ? r.cuts[0].t.toFixed(1) : 'never'}`);
      }
    if (parts.includes('3')) {
      const spots: [string, CourtSpec, number, number, number][] = [['W1 top (west run)', YARD, 790, -34, 22], ['W1 top (east run)', YARD, 790, 34, 59], ['W4 top', GARDEN, 834.9, -26, 26],
        ['(comparison) the yard’s floor', YARD, 800, -20, 22], ['(comparison) the garden’s floor', GARDEN, 850, 6, 26]];
      for (const [nm, c, z, xLo, xHi] of spots.filter(([n]) => !ENV.WK_ONLY || n.includes(ENV.WK_ONLY)))
        for (const miss of [0, 0.2]) {
          const rs = Array.from({ length: N }, (_, i) => throwRun(c, feetAt(c, xLo + ((xHi - xLo) * (i + 0.5)) / N, z), xLo, xHi, i + 1, miss, 120));
          const both = rs.filter((r) => r.kills.length === 2);
          console.log(`WK (3) ${nm}, throws at every chance, ${miss ? 'misses one warning in five' : 'rolls on every warning'}: hearts lost median ${f(med(rs.map((r) => r.lost)))} worst ${Math.max(...rs.map((r) => r.lost))}, died ${rs.filter((r) => r.died).length}/${N} | whites killed ${rs.reduce((a, r) => a + r.kills.length, 0)}/${2 * N}; both in ${both.length}/${N} fights, median ${f(med(both.map((r) => r.secs)))} s (${f(Math.min(...both.map((r) => r.secs)))}…${f(Math.max(...both.map((r) => r.secs)))}); FREE (both dead, no heart lost) ${both.filter((r) => r.lost === 0).length}/${N} | throws ${f(med(rs.map((r) => r.throws)))} a fight, ${f(med(rs.map((r) => r.thrownHits)))} hit; warnings ${f(med(rs.map((r) => r.tells)))} (min ${Math.min(...rs.map((r) => r.tells))}); phase-outs ${f(med(rs.map((r) => r.phaseOuts)))}; off the deck ${f(Math.max(...rs.map((r) => r.offDeck)))} s at most`);
          console.log(`WK (3)   each fight, x: kills at s / hearts lost: ${rs.map((r, i) => `${f(xLo + ((xHi - xLo) * (i + 0.5)) / N, 0)}: ${r.kills.map((k) => f(k)).join('+') || 'none'}/${r.lost}`).join('  ')}`);
        }
    }
    if (parts.includes('2')) {
      const all: Run[] = [];
      for (const P of PLACES.filter((q) => !ENV.WK_ONLY || q.name.includes(ENV.WK_ONLY)))
        for (const how of ['standing there as they rise', 'walks up to it with them risen'] as const) {
          const rs: { r: Run; first: number; x: number; z: number; yaw: number }[] = [];
          let err = '';
          for (let i = 0; i < N; i++) {
            const [x0, z0] = P.at(i);
            const j = P.name.includes('places') ? { dx: 0, dz: 0 } : jit(i);
            const ph = new PhysicsWorld(levelFor(P.c));
            // (a wall-hugger's spot: the nearest free pose north of the one named)
            let z = z0 + j.dz;
            const x = x0 + j.dx;
            for (let k = 0; k < 30; k++, z += 0.05) { const y = ph.groundHeight(x, z, 72).y; if (ph.isFree({ min: { x: x - R, y: y + 0.05, z: z - R }, max: { x: x + R, y: y + H, z: z + R } })) break; }
            const at = feetAt(P.c, x, z);
            const route = how.startsWith('walks') ? P.route([x, z]).map(([a, b], k, arr) => feetAt(P.c, a, b, k === arr.length - 1 ? 72 : 71.5)) : undefined;
            const r = run(P.c, { kind: 'stand', at, yaw: yaws(i), ...(route ? { route } : {}) }, 20);
            if (r.readyAt < 0) { err += `[${i}: never got there, ended (${f(r.end.x)}, ${f(r.end.z)})]`; continue; }
            if (r.roseAt < 0) { err += `[${i}: THEY NEVER ROSE at (${f(x)}, ${f(z)})]`; continue; }
            const t0 = Math.max(r.readyAt, r.roseAt);
            const c = r.cuts.find((q) => q.t >= t0);
            rs.push({ r, first: c ? c.t - t0 : Infinity, x, z, yaw: yaws(i) });
          }
          all.push(...rs.map((q) => q.r));
          const fs = rs.map((q) => q.first), slow = [...rs].sort((a, b) => b.first - a.first)[0];
          const inSix = fs.filter((v) => v <= 6).length, never = fs.filter((v) => !Number.isFinite(v)).length;
          console.log(`WK (2) ${P.name} | ${how} | struck ≤ 6 s ${inSix}/${N}, never in 20 s ${never} | first cut median ${f(med(fs))} slowest ${Number.isFinite(slow?.first ?? NaN) ? f(slow.first) : 'never'}${slow ? ` (x ${f(slow.x)}, z ${f(slow.z, 2)}, facing ${f((slow.yaw * 180) / Math.PI, 0)}°)` : ''} | all ${fs.map((v) => f(v)).join(' ')}${err ? ` | ${err}` : ''}`);
        }
      console.log(fairness('(2) all stands', all));
    }
    if (parts.includes('1')) {
      const runs: [string, CourtSpec, number, number, number][] = [['W1 top, west run', YARD, 790, -34, 22], ['W1 top, east run', YARD, 790, 34, 59], ['W4 top', GARDEN, 834.9, -26, 26]];
      for (const [nm, c, z, xLo, xHi] of runs.filter(([n]) => !ENV.WK_ONLY || n.includes(ENV.WK_ONLY))) {
        const rs = Array.from({ length: N }, (_, i) => run(c, { kind: 'dodge', at: feetAt(c, xLo + ((xHi - xLo) * (i + 0.5)) / N, z), yaw: (i % 2 ? Math.PI : 0) + 0.3 * Math.sin(i * 1.7), xLo, xHi }, 60)); // (facing the court or the wall: his roll runs along the walk)
        const hits = rs.reduce((a, r) => a + r.cuts.length, 0);
        const ev = rs.flatMap((r, i) => r.cuts.map((q) => `run ${i}: t ${f(q.t)} at (${f(q.at.x)}, ${f(q.at.y)}, ${f(q.at.z)}) from (${f(q.from.x)}, ${f(q.from.y)}, ${f(q.from.z)}), ${f(q.sinceRoll, 2)} s after his roll began`));
        console.log(`WK (1) ${nm}: rolls on every tell for 60 s | hit in ${rs.filter((r) => r.cuts.length).length}/${N} runs, ${hits} cuts of ${rs.reduce((a, r) => a + r.tells, 0)} tells | tells a run median ${f(med(rs.map((r) => r.tells)))} min ${Math.min(...rs.map((r) => r.tells))} | left the deck's height by up to ${f(Math.max(...rs.map((r) => r.offMax)))} m in ${rs.filter((r) => r.offMax > 0.6).length} runs | never rose ${rs.filter((r) => r.roseAt < 0).length}${ev.length ? ` | ${ev.slice(0, 8).join(' ; ')}` : ''}`);
        console.log(fairness(`(1) ${nm}`, rs));
      }
    }
  });
});
