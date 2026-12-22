// IS THERE DEAD GROUND IN A WHITE ASSASSINS' COURT? (the palace owner; the Lead's rule: nowhere he can stand there is dead ground,
// struck within about 6 s in 20 of 20.) The palace as built (buildJourney(1)), one white group at its own posts with its own box and
// its reds gone, the bars of the gates still to be opened solid. EVERY PLACE HE CAN STAND in the box and 1 m round it: each 1 m
// cell, every level a body fits on (no slide-off top), a third of a metre looked at so that a narrow pocket is not stepped over.
//   PASS 1: he is put there, two facings half a turn apart, the group told where he is (as the gate's stall alert does); real Player,
//           the game's chase camera, no input; to his first cut or PASS1 s.
//   PASS 2: every place that missed in pass 1: 20 facings, to LATE s. Struck within WITHIN s how often, never how often.
// The dead places are joined into patches; for each: can he walk in (the palace's walking flood), and get out by a walk or a jump.
// MEASURE=1 CS=502,507,514,517 npx vitest run src/mechanics/combat/courtsweep.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { BarredGates, courtFloor } from '../../core/barredGates';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { Flood } from '../../world/journey/palace/flood.testkit';
import { isUnstandableTop, onCapAt } from '../shared/kinematics';
import { clearPath } from '../shared/hitbox';
import { MOVE } from '../shared/tuning';
import { APPEAR, searchAppearPoint } from '../phantom/appear';
import * as PH from '../phantom/phantom';
import { GameEye } from './fighter';
// (CS_HIDDEN=1: the boss coder's refinement switched on: a post in his clear line gives way to one that is not)
if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CS_HIDDEN) (PH as unknown as { COURT_RETURN: { hidden: boolean } }).COURT_RETURN.hidden = true;
if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CS_MEND) (PH as unknown as { COURT_RETURN: { mend: boolean } }).COURT_RETURN.mend = true;
if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CS_NOHOLD) (PH as unknown as { COURT_RETURN: { hold: boolean } }).COURT_RETURN.hold = false;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
const H = 1.7, R = 0.35;
const K2 = Number(ENV.CS_K2 ?? 8);
const WITHIN = 6.5, PASS1 = 7, LATE = Number(ENV.CS_LATE ?? 20);
/** THE LEAD's DEFINITION (8f90693a), a 20 s stand passes if (A) the first strike BEGINS (its warning) within WITHIN s when the whites were
 *  unseen, within UP s when they were up already; or none comes at all and every white's time in his clear line is at most LINE s in
 *  all; and (B) per white, in any stretch over UP s in which it begins no strike, its time in his clear line is at most LINE s. */
const UP = 9, LINE = 2.5;
/** the grid, m. (1 m stepped over the garden moat's slot: its dead part is under a metre long.) */
const G = Number(ENV.CS_GRID ?? 0.5);
/** lets the runner print what has been logged so far (a test that never waits holds it all back) */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
const f = (v: number, d = 1) => v.toFixed(d);

interface Place { x: number; y: number; z: number; ci: number; ck: number }
/** `exposed`: the longest unbroken time some white stood where he could see or hit it (alive, a body, not untargetable) while no strike of
 *  theirs was under way (THE LEAD's RULE 749bb718: he is struck within 6.5 s, or there is no white he can see or hit) */
interface Stand { sight: number; tell: number; line: number; first: number; end: Vec3; searches: number; exposed: number; at: Vec3 | null }

function courtLevel(group: number): Level {
  const L = (A.buildJourney as (s: number) => Level)(1);
  L.spawns.enemies = L.spawns.enemies.filter((e) => e.groupId === group).map((e) => ({ ...e }));
  const reds = L.spawns.enemies[0].ambush!.armAfter ?? [];
  const from = Math.min(group, ...reds);
  let id = 900000, shut: number[] = [];
  for (const g of L.barredGates ?? []) {
    if (g.groups.every((q) => q < from)) continue;
    shut = [...shut, g.id];
    for (const b of g.bar) L.solids.push({ id: id++, box: b, material: 'wood', tag: 'gate', slideTop: true } as Solid);
  }
  L.forts = []; // (no boss in this measurement)
  const b = L.spawns.enemies[0].ambush!.leash!;
  console.log(`CS group ${group}: ${L.spawns.enemies.length} whites, box x ${b.min.x}…${b.max.x} z ${b.min.z}…${b.max.z}; gates shut: ${shut.join(' ') || 'none'}`);
  return L;
}

/** every place a body comes to rest over (x, z), highest first: let down by the game's own physics onto the ground and onto every solid
 *  top there, so that a man wedged on a steep bank beside a stair counts as standing (he does: the garden moat's slot) */
function restsAt(ph: PhysicsWorld, near: Solid[], x: number, z: number, lo: number, hi: number): Vec3[] {
  const ys = [ph.terrain.height(x, z), ...near.filter((s) => x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z && !isUnstandableTop(s as B)).map((s) => s.box.max.y)];
  const out: Vec3[] = [];
  for (const y of ys.sort((a, b) => b - a)) {
    if (y < lo || y > hi) continue;
    let up = -1;
    for (let u = 0.02; u < 1.2; u += 0.1) if (ph.isFree({ min: { x: x - R, y: y + u, z: z - R }, max: { x: x + R, y: y + u + H, z: z + R } })) { up = u; break; }
    if (up < 0) continue;
    const b = { pos: { x, y: y + up, z }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
    let on = false;
    for (let k = 0; k < 150; k++) { b.vel = { x: 0, y: -6, z: 0 }; on = ph.moveAndCollide(b, FIXED_DT, { wasGrounded: k > 0, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown }).grounded; }
    const q = b.pos;
    if (!on || q.y < lo || Math.hypot(q.x - x, q.z - z) > 1.6 || onCapAt(ph as never, q.x, q.y, q.z, R, H)) continue;
    if (!out.some((o) => Math.abs(o.y - q.y) < 0.5)) out.push({ ...q });
  }
  return out;
}

function stand(L0: Level, at: Vec3, yaw: number, seconds: number): Stand {
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: at.x, y: at.y + 0.02, z: at.z }, playerYaw: yaw } };
  const sim = new Sim(L);
  const p = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[];
  p.health.max = p.health.hp = 999;
  const ids = new Set(W.map((w) => w.id));
  let tell = Infinity, sight = Infinity;
  const lines = new Map<number, number>();
  sim.events.on('enemyTelegraph', (e) => { if (tell === Infinity && ids.has(e.enemyId)) tell = sim.time; });
  let first = -1;
  sim.events.on('hit', (e) => { if (first < 0 && e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) first = sim.time; });
  const eye = new GameEye(sim.physics as PhysicsWorld, p, yaw), arr = new Arrivals(sim, W, p);
  for (let k = 0; k < 6; k++) sim.step(eye.see(null), FIXED_DT);
  const t0 = sim.time;
  W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  let searches = 0, last: unknown = null, exposed = 0, run = 0, expAt: Vec3 | null = null;
  for (let k = 0; k < seconds / FIXED_DT && first < 0; k++) {
    sim.step(eye.see(null), FIXED_DT); arr.step();
    for (const w of W) { const q = w.debug?.()?.search; if (q && q !== last) { last = q; searches++; } }
    const v = W.map((w) => ({ w, v: w.view() })), out = v.filter((q) => q.w.alive() && !q.v.untargetable), striking = v.some((q) => q.v.anim === 'windup' || q.v.anim === 'portal' || q.v.anim === 'leapStrike');
    run = out.length && !striking ? run + FIXED_DT : 0;
    if (run > exposed) { exposed = run; expAt = { ...out[0].w.pos }; }
    if (seconds > PASS1 && out.length) { const c = sim.context(emptyInput(), FIXED_DT), eyeAt = { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }; for (const q of out) if (clearPath(c, eyeAt, q.w.bounds())) { sight = Math.min(sight, sim.time); lines.set(q.w.id, (lines.get(q.w.id) ?? 0) + FIXED_DT); } }
  }
  const end = { ...p.pos };
  if (first >= 0) { sim.step(eye.see(null), FIXED_DT); arr.step(); } // (the step after the landing that hit him: its first tick)
  return { sight: sight - t0, tell: tell - t0, line: Math.max(0, ...lines.values()), first: first < 0 ? Infinity : first - t0, end, searches, exposed, at: expAt };
}

/** HE RESTS WHERE THEY CANNOT REACH HIM: wounded, `seconds` of it, the game's own gate controller running. Until they strike him (then
 *  it was no rest); hearts won back, whether the court's gate opened, and how long its whites were withdrawn */
function rest(L0: Level, group: number, at: Vec3, yaw: number, seconds: number, log?: string[]): { struck: number; back: number; opened: number; away: number; gone: number; hits: number } {
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: at.x, y: at.y + 0.02, z: at.z }, playerYaw: yaw } };
  const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[], ids = new Set(W.map((w) => w.id)), gate = (L.barredGates ?? []).find((q) => q.groups.includes(group));
  const said = new Map<string, string>(), tally = new Map<string, number>();
  p.health.max = 999; p.health.hp = 500;
  let struck = -1, opened = -1, away = 0, hits = 0, gone = 0;
  if (log) sim.events.onAny((type, e: B) => { if (['ambush', 'teleport', 'teleportCancelled', 'enemyTelegraph', 'swipe', 'hit'].includes(type)) log.push(`${f(sim.time, 2)} EVENT ${type}${e.phase ? ` ${e.phase}` : ''}${e.reason ? ` ${e.reason}` : ''} #${e.actorId ?? e.enemyId ?? ''}${e.pos ? ` at (${f(e.pos.x, 2)}, ${f(e.pos.y, 2)}, ${f(e.pos.z, 2)})` : ''}`); });
  let struckAt = -1, awareAt = -1;
  sim.events.on('hit', (e: B) => { if (e.targetId === p.id && e.damage > 0) struckAt = sim.time; });
  const box9 = L0.spawns.enemies[0].ambush!.leash!;
  const since = new Map<number, number>();
  let both = 0, bothAt = -1, bothFrom = -1;
  sim.events.on('hit', (e) => { if (e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) { hits++; if (struck < 0) struck = sim.time; } });
  const gates = new BarredGates(sim, { warn: (m) => { if (log) log.push(`${f(sim.time, 2)} GATE SAYS: ${m}`); }, error: () => {} }), eye = new GameEye(sim.physics as PhysicsWorld, p, yaw), arr = new Arrivals(sim, W, p);
  for (let k = 0; k < 6; k++) { sim.step(eye.see(null), FIXED_DT); gates.step(); }
  const t0 = sim.time;
  W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  let hp = p.health.hp, back = 0;
  for (let k = 0; k < seconds / FIXED_DT; k++) {
    sim.step(eye.see(null), FIXED_DT); gates.step(); arr.step();
    if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 0.5 || Math.abs(p.pos.y - at.y) > 0.8) { Object.assign(p.pos, { x: at.x, y: at.y + 0.02, z: at.z }); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); } // (a cut knocks him off it: he rests there again)
    { const none = !W.some((w) => w.alive() && !w.view().untargetable); if (none) { if (bothAt < 0) bothAt = sim.time - t0; if (sim.time - t0 - bothAt > both) { both = sim.time - t0 - bothAt; bothFrom = bothAt; } } else bothAt = -1; }
    // (THE BOUND: how long one white stays withdrawn at a stretch, from its withdrawal to its body's return)
    for (const w of W) { if (w.withdrawn?.()) { if (!since.has(w.id)) since.set(w.id, sim.time); gone = Math.max(gone, sim.time - since.get(w.id)!); } else since.delete(w.id); }
    if (W.some((w) => w.awareness() !== 'unaware' || w.withdrawn?.())) awareAt = sim.time;
    if (log && (k % 30 === 0 || p.health.hp > hp)) log.push(`${f(sim.time - t0, 2)} HE at (${f(p.pos.x, 2)}, ${f(p.pos.y, 2)}, ${f(p.pos.z, 2)})${p.health.hp > hp ? ` WINS BACK ${f(p.health.hp - hp)}; last cut ${struckAt < 0 ? 'never' : `${f(sim.time - struckAt)} s ago`}; last time any white was not unaware ${awareAt < 0 ? 'never' : `${f(sim.time - awareAt)} s ago`}; whites now: ${W.map((w) => `#${w.id} ${w.awareness()} ${w.seq}${w.withdrawn?.() ? ' WITHDRAWN' : ''} ${f(Math.hypot(w.pos.x - p.pos.x, w.pos.z - p.pos.z))} m off`).join(', ')}` : ''}; court ${p.pos.x >= box9.min.x && p.pos.x <= box9.max.x && p.pos.z >= box9.min.z && p.pos.z <= box9.max.z ? 'inside' : 'OUTSIDE'}`);
    if (p.health.hp > hp) back += p.health.hp - hp;
    hp = p.health.hp;
    if (W.every((w) => !w.alive() || w.view().untargetable)) away += FIXED_DT;
    if (gate && opened < 0 && gates.isOpen(gate.id)) opened = sim.time - t0;
    if (log) for (const w of W) {
      const v = w.view(), d = w.debug?.() ?? {}, line = w.alive() && !v.untargetable && clearPath(sim.context(emptyInput(), FIXED_DT), { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }, w.bounds());
      const now = `${w.awareness()} ${d.role ?? ''}/${w.seq} ${v.anim}${v.untargetable ? ' gone' : ''}${w.withdrawn?.() ? ' WITHDRAWN' : ''}${line ? ' IN LINE' : ''}`, key = `s${w.id}`, st = said.get(key);
      if (st !== now || k % 1800 === 0) { said.set(key, now); log.push(`${f(sim.time - t0, 2)} #${w.id} ${now} at (${f(w.pos.x)}, ${f(w.pos.y)}, ${f(w.pos.z)}), ${f(Math.hypot(w.pos.x - p.pos.x, w.pos.z - p.pos.z))} m off`); }
      const b0 = `${w.awareness()} ${d.role ?? ''}/${w.seq} ${v.anim}`; tally.set(`#${w.id} ${b0}`, (tally.get(`#${w.id} ${b0}`) ?? 0) + FIXED_DT);
    }
  }
  if (log) log.unshift(`NO WHITE ON ITS FEET for at most ${f(both, 2)} s at a stretch, from ${f(bothFrom, 2)} s`);
  if (log) log.unshift(`time in each state: ${[...tally].sort((q, r) => r[1] - q[1]).slice(0, 14).map(([k, n]) => `${k} ${f(n)} s`).join('; ')}`);
  return { struck: struck < 0 ? -1 : struck - t0, back, opened, away, gone, hits };
}

/** THE FIRST TICK OF EVERY ARRIVAL (the palace owner; none may move over 5 cm): how far a white's body is from where it was put, the
 *  worse of the step it is put there on and the next one: its portal's mark (against the published place), and its landing after the
 *  leap (against the planned landing; against where it came down if its leap was stopped short). A tracker is fed after every sim step; `PUSH` keeps the worst and every one over 5 cm. */
const PUSH = { mark: 0, land: 0, side: 0, down: 0, over: [] as string[] };
class Arrivals {
  private was = new Map<number, string>(); private due = new Map<number, { at: Vec3; kind: 'mark' | 'land' }>();
  constructor(private sim: Sim, private W: B[], private him: Actor) {}
  step(): void {
    for (const w of this.W) {
      const seq = w.seq as string, old = this.was.get(w.id) ?? 'none', d = this.due.get(w.id);
      if (d) { this.due.delete(w.id); if (seq === (d.kind === 'mark' ? 'tell' : 'recover')) this.see(w, d.at, d.kind); }
      if (seq === 'tell' && old !== 'tell' && w.appearAt && !w.ground) { // (a strike begun on foot is no arrival)
        PUSH.mark++; const at = { ...w.appearAt }; this.see(w, at, 'mark'); this.due.set(w.id, { at, kind: 'mark' }); }
      if (seq === 'recover' && old === 'leap' && !w.ground) { PUSH.land++; const at = w.leapStopped || !w.leapTo ? { ...w.pos } : { ...w.leapTo }; this.see(w, at, 'land'); this.due.set(w.id, { at, kind: 'land' }); }
      this.was.set(w.id, seq);
    }
  }
  private see(w: B, at: Vec3, kind: string): void {
    const side = Math.hypot(w.pos.x - at.x, w.pos.z - at.z), down = Math.abs(w.pos.y - at.y);
    PUSH.side = Math.max(PUSH.side, side); PUSH.down = Math.max(PUSH.down, down);
    if (side <= 0.05 && down <= 0.05) return;
    const g = (this.sim.physics as PhysicsWorld).groundHeight(at.x, at.z, at.y + 0.1);
    PUSH.over.push(`${kind} at (${f(at.x, 3)}, ${f(at.y, 3)}, ${f(at.z, 3)}), at ${f(this.sim.time, 3)} s its body at (${f(w.pos.x, 3)}, ${f(w.pos.y, 3)}, ${f(w.pos.z, 3)}), he at (${f(this.him.pos.x, 3)}, ${f(this.him.pos.y, 3)}, ${f(this.him.pos.z, 3)}): ${f(side * 100)} cm sideways, ${f((at.y - w.pos.y) * 100)} cm down, on ${g.solid ? `${g.solid.tag} ${g.solid.id}` : 'ground'}; he stood ${f(Math.hypot(this.him.pos.x - w.pos.x, this.him.pos.z - w.pos.z), 2)} m away`);
  }
}

/** THE WHITES ARE UP ALREADY (`stand` begins with them unseen, and on a court's rule they rise only from a real place: it can never
 *  show one standing there idle): he fights at `from`, the nearest place where they reach him, until every one has a body or has
 *  struck; then he is at `at`, and they are told so once, as his walk there would. From then on: his next cut, and how long without a
 *  break a white stood with a clear line to him (he sees it, his throw reaches it) while none was striking. null: not all rose. */
/** THE LEAD's RULE: a place counts only if the real player, set down there and left alone, is still within 0.5 m of it after 3 s */
function staysAt(L0: Level, q: Vec3): { ok: boolean; end: Vec3 } {
  const L: Level = { ...L0, spawns: { ...L0.spawns, enemies: [], player: { x: q.x, y: q.y + 0.02, z: q.z }, playerYaw: 0 } }, sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B, eye = new GameEye(sim.physics as PhysicsWorld, p, 0);
  for (let k = 0; k < 180; k++) sim.step(eye.see(null), FIXED_DT);
  return { ok: Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z) <= 0.5, end: { ...p.pos } };
}
/** how often he had to be put back on his place in `risen`: a place that needs it all the time is none he can stand on */
const PUT = { n: 0 };
function risen(L0: Level, from: Vec3, at: Vec3, yaw: number, seconds: number, log?: string[]): { first: number; open: number; total: number; at: Vec3 | null; body: number; after: number; up: boolean; away: boolean; tell: number; why: string; stretch: number; lineIn: number; sight: number; far: boolean; gwhy: string; gap: number; gline: number; iwhy: string; iline: number } | null {
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: from.x, y: from.y + 0.02, z: from.z }, playerYaw: yaw } };
  const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[], ids = new Set(W.map((w) => w.id)), rose = new Set<number>();
  p.health.max = p.health.hp = 999;
  let hit = -1;
  sim.events.on('hit', (e) => { if (hit < 0 && e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) hit = sim.time; });
  let eye = new GameEye(sim.physics as PhysicsWorld, p, yaw); const arr = new Arrivals(sim, W, p);
  for (let k = 0; k < 6; k++) sim.step(eye.see(null), FIXED_DT);
  W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  const shown = (w: B) => w.alive() && !w.view().untargetable;
  for (let k = 0; k < 15 / FIXED_DT && !(rose.size === W.length && W.some(shown)); k++) { sim.step(eye.see(null), FIXED_DT); arr.step(); for (const w of W) if (shown(w)) rose.add(w.id); }
  if (rose.size < W.length || !W.some(shown)) return null;
  Object.assign(p.pos, { x: at.x, y: at.y + 0.02, z: at.z }); Object.assign(p.vel, { x: 0, y: 0, z: 0 });
  eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
  sim.step(eye.see(null), FIXED_DT);
  const t0 = sim.time;
  for (const w of W) if (shown(w)) w.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  hit = -1;
  let run = 0, open = 0, total = 0, where: Vec3 | null = null, body = 0, after = 0, away = false, up = false;
  let sight = Infinity; // (THE LEAD: every clock starts when he and a risen white first have a clear line to each other)
  const tells = new Map<number, number[]>(W.map((w) => [w.id, []])), cum = new Map<number, number[]>(W.map((w) => [w.id, [0]]));
  // THE LEAD's FINAL PART B (737684f5): in a stretch over UP s in which nobody begins a strike, a white may be in his clear line for LINE s,
  // not counting the last 4 s before the next strike begins, nor up to 2.5 s in all of its OWN ANNOUNCED strikes and their recoveries (a
  // strike counts when its full 0.8 s warning was given and it leapt)
  const steps = new Map<number, { on: boolean; seg: number }[]>(W.map((w) => [w.id, []])), segOk = new Set<number>(), segOf = new Map<number, number>();
  let segs = 0;
  sim.events.on('enemyTelegraph', (e: B) => { if (steps.has(e.enemyId)) { segOf.set(e.enemyId, e.duration >= 0.8 - 1e-6 ? ++segs : 0); } });
  sim.events.on('enemyTelegraph', (e) => { tells.get(e.enemyId)?.push(sim.time - t0); });
  const said = new Map<number, string>();
  if (log) sim.events.onAny((type, e: B) => { if (['ambush', 'teleport', 'teleportCancelled', 'enemyTelegraph', 'swipe', 'hit'].includes(type)) log.push(`${f(sim.time - t0, 2)} ${type}${e.phase ? ` ${e.phase}` : ''}${e.reason ? ` ${e.reason}` : ''} #${e.actorId ?? e.enemyId ?? e.ownerId ?? e.attackerId ?? ''}`); });
  for (let k = 0; k < seconds / FIXED_DT; k++) {
    sim.step(eye.see(null), FIXED_DT); arr.step();
    if (log && k % 6 === 0) log.push(`${f(sim.time - t0, 2)} HE at (${f(p.pos.x, 2)}, ${f(p.pos.y, 2)}, ${f(p.pos.z, 2)})`);
    if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 0.35) (PUT.n++, Object.assign(p.pos, { x: at.x, y: at.y + 0.02, z: at.z })); // (a cut knocks him off it: he stands there again)
    const c = sim.context(emptyInput(), FIXED_DT), v = W.map((w) => ({ w, v: w.view() })), out = v.filter((q) => q.w.alive() && !q.v.untargetable);
    const striking = v.some((q) => q.v.anim === 'windup' || q.v.anim === 'portal' || q.v.anim === 'leapStrike');
    for (const q of v) { const l = cum.get(q.w.id)!, on = q.w.alive() && !q.v.untargetable && clearPath(c, { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }, q.w.bounds()); l.push(l[l.length - 1] + (on ? FIXED_DT : 0)); const sq = q.w.seq as string, own = sq === 'tell' || sq === 'leap' || sq === 'recover'; if (!own) segOf.set(q.w.id, 0); const g = segOf.get(q.w.id) ?? 0; if (g && sq === 'leap') segOk.add(g); steps.get(q.w.id)!.push({ on, seg: g }); }
    if (sight === Infinity && W.some((w) => { const l = cum.get(w.id)!; return l[l.length - 1] > 0; })) sight = sim.time - t0;
    if (hit < 0 && out.length) body += FIXED_DT;
    const seen = striking ? undefined : out.find((q) => clearPath(c, { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }, q.w.bounds()));
    run = seen ? run + FIXED_DT : 0;
    if (seen && hit < 0) { total += FIXED_DT; if (sim.time - t0 > WITHIN) after += FIXED_DT; }
    if (hit < 0) up = out.length > 0; if (!out.length) away = true;
    if (log) for (const q of v) {
      const line = q.w.alive() && !q.v.untargetable && clearPath(c, { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }, q.w.bounds()), now = `${q.w.seq} ${q.v.anim} ${q.w.awareness()}${q.v.untargetable ? ' gone' : ''}${q.w.withdrawn() ? ' WITHDRAWN' : ''}${line ? ' IN LINE' : ''}`;
      if (said.get(q.w.id) !== now) { said.set(q.w.id, now); log.push(`${f(sim.time - t0, 2)} #${q.w.id} ${now} at (${f(q.w.pos.x)}, ${f(q.w.pos.y)}, ${f(q.w.pos.z)})`); }
    }
    if (run > open && hit < 0) { open = run; where = { ...seen!.w.pos }; }
  }
  const tell = Math.min(Infinity, ...[...tells.values()].flat());
  let why = '', stretch = 0, lineIn = 0;
  for (const w of W) {
    const l = cum.get(w.id)!, marks = [0, ...tells.get(w.id)!, seconds], upTo = (t: number) => l[Math.min(l.length - 1, Math.max(0, Math.round(t / FIXED_DT)))];
    if (tell === Infinity && l[l.length - 1] > LINE) why ||= `(A) no strike at all, #${w.id} ${f(l[l.length - 1])} s in his line`;
    for (let i = 1; i < marks.length; i++) {
      const len = marks[i] - marks[i - 1], on = upTo(marks[i]) - upTo(marks[i - 1]);
      if (len > stretch) stretch = len;
      if (len > UP) { lineIn = Math.max(lineIn, on); if (on > LINE) why ||= `(B) #${w.id} no strike of its own for ${f(len)} s from ${f(marks[i - 1])} s, ${f(on)} s of it in his line`; }
    }
  }
  // (part B by the GROUP, my proposal to the Lead: whites strike one at a time and the others wait their turn in plain sight)
  let gwhy = '', gap = 0, gline = 0, iwhy = '', iline = 0;
  {
    const from0 = Math.min(sight, seconds), all = [from0, ...[...tells.values()].flat().filter((t) => t > from0).sort((q, r) => q - r), seconds];
    for (let i = 1; i < all.length; i++) {
      const len = all[i] - all[i - 1], on = Math.max(...W.map((w) => { const l = cum.get(w.id)!, upTo = (t: number) => l[Math.min(l.length - 1, Math.max(0, Math.round(t / FIXED_DT)))]; return upTo(all[i]) - upTo(all[i - 1]); }));
      gap = Math.max(gap, len);
      const z = i < all.length - 1 ? all[i] - 4 : all[i], still = Math.max(...W.map((w) => { const r = steps.get(w.id)!.slice(Math.round(all[i - 1] / FIXED_DT), Math.max(0, Math.round(z / FIXED_DT))).filter((q) => q.on), own = r.filter((q) => segOk.has(q.seg)).length * FIXED_DT; return r.length * FIXED_DT - Math.min(2.5, own); }));
      if (len > UP) { iline = Math.max(iline, still); if (still > LINE) iwhy ||= `nobody began a strike for ${f(len)} s, one ${f(still, 2)} s idle in his line`; }
      if (len > UP) { gline = Math.max(gline, on); if (on > LINE) gwhy ||= `(B before) nobody began a strike for ${f(len)} s from ${f(all[i - 1])} s, one ${f(on)} s of it in his line`; }
    }
    const late = tell - from0, most = Math.max(...W.map((w) => { const l = cum.get(w.id)!; return l[l.length - 1]; }));
    if (tell === Infinity && most > LINE) gwhy ||= `(A) no strike at all, one ${f(most)} s in his line`;
    if (tell === Infinity && !iwhy) { const m = Math.max(...W.map((w) => steps.get(w.id)!.filter((q) => q.on).length * FIXED_DT)); if (m > LINE) iwhy = `(A) no strike at all, one ${f(m)} s in his line`; }
    if (late > UP && tell < Infinity) iwhy = `(A) the first strike began only ${f(late)} s after first sight`;
    if (late > UP && tell < Infinity) gwhy = `(A) the first strike began only ${f(late)} s after first sight${gwhy ? `; ${gwhy}` : ''}`;
  }
  if (tell > UP && tell < Infinity) why = `(A) the first strike began only at ${f(tell)} s${why ? `; ${why}` : ''}`;
  return { tell, sight, far: Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) > 5, why, stretch, lineIn, gwhy, gap, gline, iwhy, iline, first: hit < 0 ? Infinity : hit - t0, open, total, at: where, body, after, up, away };
}

/** HE THROWS EVERYTHING FROM WHERE THEY CANNOT REACH HIM (the Lead's row): brought up at `from` as in `risen`, then at `at` for `seconds`:
 *  whenever a white is up and in his clear line he throws (the real supply, a throw every 0.32 s) and casts Ink Fire, never dodges, and
 *  is put back on his place if something moves him off it. Seven hearts, his own healing, the real gate controller. Ends when every
 *  white is dead, he is, or the time is up. */
function siege(L0: Level, group: number, from: Vec3, at: Vec3, yaw: number, wait: number, seconds: number) {
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: from.x, y: from.y + 0.02, z: from.z }, playerYaw: yaw } };
  const sim = new Sim(L), ph = sim.physics as PhysicsWorld, p = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[], ids = new Set(W.map((w) => w.id)), rose = new Set<number>();
  p.combat?.grantAbility?.('fire');
  p.health.max = p.health.hp = 999;
  const gates = new BarredGates(sim, { warn: () => {}, error: () => {} }), gate = (L.barredGates ?? []).find((q) => q.groups.includes(group));
  let eye = new GameEye(ph, p, yaw);
  for (let k = 0; k < 6; k++) sim.step(eye.see(null), FIXED_DT);
  W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  const shown = (w: B) => w.alive() && !w.view().untargetable;
  for (let k = 0; k < 15 / FIXED_DT && !(rose.size === W.length && W.some(shown)); k++) { sim.step(eye.see(null), FIXED_DT); for (const w of W) if (shown(w)) rose.add(w.id); }
  if (rose.size < W.length) return null;
  const put = () => { Object.assign(p.pos, { x: at.x, y: at.y + 0.02, z: at.z }); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); };
  put(); eye = new GameEye(ph, p, yaw); sim.step(eye.see(null), FIXED_DT);
  for (const w of W) if (shown(w)) w.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  p.health.max = p.health.hp = 7;
  const t0 = sim.time, kills: number[] = [], hitLog: string[] = [], cueLog: string[] = [], dead: string[] = [], backAt = new Map<number, number>();
  let lost = 0, throws = 0, casts = 0, hits = 0, ups = 0, tells = 0, moved = 0, opened = -1, next = t0 + wait, face = yaw;
  sim.events.on('hit', (e: B) => { if (e.attackerId === p.id && ids.has(e.targetId)) {
      hits++; if (e.killed) kills.push(sim.time - t0);
      const w = W.find((q) => q.id === e.targetId)!; if (e.killed) dead.push(`#${w.id} (post ${f(w.post.x)}, ${f(w.post.y)}, ${f(w.post.z)})`);
      const v = w.view(), d = w.debug?.() ?? {}, b = backAt.get(w.id);
      hitLog.push(`${f(sim.time - t0, 2)} s #${w.id} by ${e.kind}, ${f(e.damage, 0)} damage, ${f(Math.max(0, w.hp()), 0)} left${e.killed ? ' DEAD' : ''}; it was ${d.role ?? ''}/${w.seq} ${v.anim}, presence ${f(v.presence ?? 1)}, ${b === undefined ? 'not back since' : `${f(sim.time - b, 2)} s after its cue`}, ${f(Math.hypot(w.pos.x - p.pos.x, w.pos.z - p.pos.z))} m off, ${f(Math.hypot(w.pos.x - w.post.x, w.pos.z - w.post.z))} m from its post`);
    } if (e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) lost += e.damage; });
  sim.events.on('throw', (e: B) => { if (e.ownerId === p.id) throws++; });
  sim.events.on('abilityUsed', (e: B) => { if (e.ownerId === p.id) casts++; });
  sim.events.on('ambush', (e: B) => { ups++; if (e.pos) { const w = W.reduce((a, q) => (Math.hypot(q.post.x - e.pos.x, q.post.z - e.pos.z) < Math.hypot(a.post.x - e.pos.x, a.post.z - e.pos.z) ? q : a)); backAt.set(w.id, sim.time); cueLog.push(`${f(sim.time - t0)} s (${f(Math.hypot(w.post.x - e.pos.x, w.post.z - e.pos.z))} m from #${w.id}'s post, ${clearPath(sim.context(emptyInput(), FIXED_DT), { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }, { min: { x: e.pos.x - R, y: e.pos.y, z: e.pos.z - R }, max: { x: e.pos.x + R, y: e.pos.y + H, z: e.pos.z + R } }) ? 'in his line' : 'hidden'})`); } /* (the cue names no white: the one whose post is nearest) */ });
  sim.events.on('enemyTelegraph', (e: B) => { if (ids.has(e.enemyId)) tells++; });
  const box = L.spawns.enemies[0].ambush!.leash!;
  let t = 0, empty = 0, emptyMax = 0;
  for (; t < seconds && p.alive() && W.some((w) => w.hp() > 0); t = sim.time - t0) {
    const upNow = W.some((w) => w.hp() > 0 && shown(w) && w.pos.x >= box.min.x && w.pos.x <= box.max.x && w.pos.z >= box.min.z && w.pos.z <= box.max.z);
    empty = upNow ? 0 : empty + FIXED_DT; emptyMax = Math.max(emptyMax, empty);
    const me = { x: p.pos.x, y: p.pos.y + 1.05, z: p.pos.z };
    const tg = W.filter((w) => w.hp() > 0 && shown(w) && (w.view().presence ?? 1) > 0.5 && ph.lineOfSight(me, { x: w.pos.x, y: w.pos.y + 1.05, z: w.pos.z })).sort((q, r) => Math.hypot(q.pos.x - me.x, q.pos.z - me.z) - Math.hypot(r.pos.x - me.x, r.pos.z - me.z))[0];
    const press: Action[] = [];
    if (tg) { face = Math.atan2(tg.pos.x - me.x, tg.pos.z - me.z); if (sim.time >= next) { press.push(throws % 4 === 3 || p.hud?.().shuriken === 0 ? 'ability2' : 'throw'); next = sim.time + 0.32; } }
    const i = scriptedInput([], press, [], face);
    if (tg) i.cameraPitch = Math.atan2(tg.pos.y + 1.05 - me.y, Math.hypot(tg.pos.x - me.x, tg.pos.z - me.z));
    const inp = eye.see(i), c = inp.cameraPos;
    if (tg && c) { const a = { x: tg.pos.x - c.x, y: tg.pos.y + 1.05 - c.y, z: tg.pos.z - c.z }, l = Math.hypot(a.x, a.y, a.z) || 1; inp.aimDir = { x: a.x / l, y: a.y / l, z: a.z / l }; }
    sim.step(inp, FIXED_DT); gates.step();
    if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 0.6 || p.pos.y < at.y - 0.6) { moved++; put(); }
    if (gate && opened < 0 && gates.isOpen(gate.id)) opened = sim.time - t0;
  }
  return { kills, lost, died: !p.alive(), secs: t, throws, casts, hits, ups, tells, moved, opened, hitLog, cueLog, dead, emptyMax, first: kills[0] ?? NaN, second: kills[1] ?? NaN, all: W.every((w) => w.hp() <= 0) };
}

/** HE COMES DOWN (the Lead's row 5): brought up at `from`, he rests at `at` for `wait` seconds, throwing nothing, then walks `path` to its
 *  end and stands there. From his first step: the first clear line to a risen white, the first strike begun, the first cut */
function comeDown(L0: Level, from: Vec3, at: Vec3, path: Vec3[], yaw: number, wait: number, seconds: number) {
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: from.x, y: from.y + 0.02, z: from.z }, playerYaw: yaw } };
  const sim = new Sim(L), ph = sim.physics as PhysicsWorld, p = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[], ids = new Set(W.map((w) => w.id)), rose = new Set<number>();
  p.health.max = p.health.hp = 999;
  let eye = new GameEye(ph, p, yaw);
  for (let k = 0; k < 6; k++) sim.step(eye.see(null), FIXED_DT);
  W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  const shown = (w: B) => w.alive() && !w.view().untargetable;
  for (let k = 0; k < 15 / FIXED_DT && !(rose.size === W.length && W.some(shown)); k++) { sim.step(eye.see(null), FIXED_DT); for (const w of W) if (shown(w)) rose.add(w.id); }
  if (rose.size < W.length) return null;
  Object.assign(p.pos, { x: at.x, y: at.y + 0.02, z: at.z }); Object.assign(p.vel, { x: 0, y: 0, z: 0 });
  eye = new GameEye(ph, p, yaw); sim.step(eye.see(null), FIXED_DT);
  for (const w of W) if (shown(w)) w.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  let cut = Infinity, tell = Infinity, sight = Infinity, i = 0, down = Infinity, early = 0, go = false, late = '';
  sim.events.on('hit', (e: B) => { if (e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) { if (!go) early++; else if (cut === Infinity) cut = sim.time; } });
  sim.events.on('enemyTelegraph', (e: B) => { if (go && tell === Infinity && ids.has(e.enemyId)) tell = sim.time; });
  for (let k = 0; k < wait / FIXED_DT; k++) sim.step(eye.see(null), FIXED_DT);
  const upAt = W.filter(shown).length;
  go = true;
  const t0 = sim.time;
  for (let k = 0; k < seconds / FIXED_DT && cut === Infinity; k++) {
    while (i < path.length && Math.hypot(path[i].x - p.pos.x, path[i].z - p.pos.z) < 0.35) i++;
    if (i >= path.length && down === Infinity) down = sim.time;
    sim.step(eye.see(i < path.length ? scriptedInput(['forward'], [], [], Math.atan2(path[i].x - p.pos.x, path[i].z - p.pos.z)) : null), FIXED_DT);
    if (sight === Infinity) { const c = sim.context(emptyInput(), FIXED_DT), e = { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }; if (W.some((w) => shown(w) && clearPath(c, e, w.bounds()))) sight = sim.time; }
    if (!late && sim.time - Math.min(sight, t0 + 20) > 9) late = W.map((w) => `#${w.id} ${w.view().alert ?? ''} ${w.debug?.().role ?? ''}/${w.seq} ${w.view().anim}${w.withdrawn?.() ? ' WITHDRAWN' : ''} at (${f(w.pos.x)}, ${f(w.pos.y)}, ${f(w.pos.z)}), ${f(Math.hypot(w.pos.x - p.pos.x, w.pos.z - p.pos.z))} m off`).join('; ');
  }
  return { late, sight: sight - t0, tell: tell - t0, cut: cut - t0, down: down - t0, early, upAt, end: { ...p.pos } };
}

/** the stands in which he was not struck in time although a white stood exposed */
const fails = (r: Stand) => (r.tell < Infinity ? r.tell - r.sight > WITHIN : r.line > LINE);
const expo = (rs: Stand[]) => { const b = rs.filter(fails), m = b.reduce<Stand | null>((a, r) => (!a || r.line > a.line ? r : a), null); return { expN: b.length, exp: m?.line ?? 0, expAt: m?.at ?? null }; };
/** he tries to leave: 24 headings, walking, and three ways with the jump (one held jump, a double, jumps again and again for 5 s, which
 *  is how a wall is climbed); out = 4 m away, or standing 1.5 m higher than he was */
function exits(L0: Level, at: Vec3): { walk: number; jump: number; best: string } {
  const out = { walk: 0, jump: 0, best: '' };
  let top = -Infinity;
  for (const how of ['walk', 'held', 'double', 'again'] as const) for (let k = 0; k < 24; k++) {
    const yaw = (k * Math.PI) / 12, L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: at.x, y: at.y + 0.02, z: at.z }, playerYaw: yaw, enemies: [] } };
    const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B, eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
    let free = false;
    for (let n = 0; n < (how === 'walk' ? 150 : 300) && !free; n++) {
      const press = how === 'held' ? n === 7 : how === 'double' ? n === 7 || n === 29 : how === 'again' ? n % 14 === 7 : false;
      const i: InputState = how === 'walk' ? scriptedInput(['forward'], [], [], yaw) : scriptedInput(['forward', ...(n > 6 ? ['jump' as const] : [])], press ? ['jump'] : [], [], yaw);
      sim.step(eye.see(i), FIXED_DT);
      const g = p.view().grounded;
      if (g) top = Math.max(top, p.pos.y);
      free = Math.hypot(p.pos.x - at.x, p.pos.z - at.z) >= 4 || (g && p.pos.y > at.y + 1.5);
      if (free && !out.best) out.best = `${how}, heading ${k * 15}°, to (${f(p.pos.x)}, ${f(p.pos.y)}, ${f(p.pos.z)}) in ${f(n * FIXED_DT)} s`;
    }
    if (free) out[how === 'walk' ? 'walk' : 'jump']++;
  }
  if (!out.best) out.best = `NEVER OUT, highest footing ${f(top)}`;
  return out;
}

/** WHICH RULE WOULD HAVE TO GIVE? He stands at a place, eight facings, the game's camera behind him; both whites, awake, run their own
 *  arrival search with one rule changed at a time. An arrival = either of them finds one. */
const RULES: [string, { view?: boolean; drop?: number; up?: number; box?: boolean }][] = [
  ['as it is', {}],
  ['places he can see allowed', { view: true }],
  ['3 m below him allowed, the strike still 2 m up', { drop: 3 }],
  ['3 m below him allowed, the strike 3 m up too', { drop: 3, up: 3 }],
  ['both: seen, and 3 m below with the strike 3 m up', { view: true, drop: 3, up: 3 }],
  ['(only to compare) places outside their box allowed', { box: true }],
];
function countRules(L0: Level, places: Vec3[]): void {
  const AP = APPEAR as unknown as { dropMax: number; strikeUp: number }, keep = { ...AP };
  const every = RULES.map(() => 0), any = RULES.map(() => 0), stands = RULES.map(() => 0), still: string[][] = RULES.map(() => []);
  for (const at of places) {
    const ok = RULES.map(() => 0);
    for (let k = 0; k < 8; k++) {
      const yaw = (k * Math.PI) / 4, L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: at.x, y: at.y + 0.02, z: at.z }, playerYaw: yaw } };
      const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B;
      components.spawnEnemies(sim, L);
      p.health.max = p.health.hp = 999;
      const W = sim.actors.filter((a) => a.faction === 'enemy') as B[], eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
      for (let n = 0; n < 6; n++) sim.step(eye.see(null), FIXED_DT);
      W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
      sim.step(eye.see(null), FIXED_DT);
      RULES.forEach(([, r], i) => {
        // (the camera the search judges by: the game's, or for `view` one that stands far in front of him looking away: it sees nothing)
        const cam = { ...eye.cam.position };
        p.camera = () => ({ pos: r.view ? { x: cam.x + Math.sin(yaw) * 5000, y: cam.y, z: cam.z + Math.cos(yaw) * 5000 } : cam, yaw });
        const ctx = sim.context(emptyInput(), FIXED_DT);
        AP.dropMax = r.drop ?? keep.dropMax; AP.strikeUp = r.up ?? keep.strikeUp;
        try {
          if (W.some((w, j) => !!searchAppearPoint(ctx, w, p as never, { ...p.pos }, w.id * 1000 + j, r.box ? undefined : w.appearFilter()).chosen)) ok[i]++;
        } finally { AP.dropMax = keep.dropMax; AP.strikeUp = keep.strikeUp; delete p.camera; }
      });
    }
    ok.forEach((n, i) => { stands[i] += n; if (n === 8) every[i]++; if (n > 0) any[i]++; if (n === 0) still[i].push(`(${f(at.x)}, ${f(at.y)}, ${f(at.z)})`); });
  }
  RULES.forEach(([nm], i) => console.log(`CR ${nm}: an arrival from every facing at ${every[i]} of ${places.length} places, from some at ${any[i]}, from none at ${still[i].length}; ${stands[i]} of ${places.length * 8} stands${still[i].length && still[i].length <= 14 ? ` | none: ${still[i].join(' ')}` : ''}`));
}

describe.runIf(ENV.MEASURE)('DEAD GROUND in the white courts', () => {
  it('every standing place', { timeout: 36_000_000 }, async () => {
    for (const group of (ENV.CS ?? '502,507,514,517').split(',').map(Number)) {
      const t00 = Date.now();
      const L = courtLevel(group), ph = new PhysicsWorld(L), amb = L.spawns.enemies[0].ambush!, b = amb.leash!;
      const near = L.solids.filter((s) => s.box.max.x > b.min.x - 2 && s.box.min.x < b.max.x + 2 && s.box.max.z > b.min.z - 2 && s.box.min.z < b.max.z + 2);
      // NAMED SPOTS (CS_SPOTS=x,y,z;…), 20 facings each; and the battlement stones he can still stand on, wall by wall, those just
      // outside the whites' box too (W2's south edge begins where the drill yard's box ends)
      const line = (nm: string, at: Vec3[], k: number) => {
        const rs = at.flatMap((q) => Array.from({ length: k }, (_, i) => stand(L, q, (i * 2 * Math.PI) / k, LATE)));
        const fs = rs.map((r) => r.first).filter((v) => v < Infinity), e = expo(rs);
        console.log(`CN group ${group} ${nm}: ${at.length} places, ${rs.length} stands: struck within ${WITHIN} s ${rs.filter((r) => r.first <= WITHIN).length}, never in ${LATE} s ${rs.length - fs.length}, slowest hit ${fs.length ? f(Math.max(...fs)) : '-'} s; FAULTS by the Lead's definition ${e.expN}, most time in his line in one ${f(e.exp)} s; he came to rest at (${f(rs[0].end.x)}, ${f(rs[0].end.y)}, ${f(rs[0].end.z)}); inside their box ${at.filter((q) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z).length}/${at.length}`);
      };
      if (ENV.CS_SPOTS) for (const q of ENV.CS_SPOTS.split(';')) { const [x, y, z] = q.split(',').map(Number); line(`the spot (${x}, ${y}, ${z})`, [{ x, y: ph.groundHeight(x, z, y + 0.6).y, z }], 20); }
      {
        const walls = new Map<string, Vec3[]>();
        for (const q of L.solids) {
          if (q.tag !== 'merlon' || isUnstandableTop(q as B) || q.box.max.x < b.min.x - 1.5 || q.box.min.x > b.max.x + 1.5 || q.box.max.z < b.min.z - 1.5 || q.box.min.z > b.max.z + 1.5) continue;
          const alongX = q.box.max.x - q.box.min.x > q.box.max.z - q.box.min.z, k = alongX ? `along z ${f((q.box.min.z + q.box.max.z) / 2)}` : `along x ${f((q.box.min.x + q.box.max.x) / 2)}`;
          walls.set(k, [...(walls.get(k) ?? []), { x: (q.box.min.x + q.box.max.x) / 2, y: q.box.max.y, z: (q.box.min.z + q.box.max.z) / 2 }]);
        }
        for (const [k, at] of walls) line(`battlement stones ${k}, y ${f(at[0].y)}`, at, 4);
        if (!walls.size) console.log(`CN group ${group}: no battlement stone he can stand on`);
        await breathe();
      }
      if (ENV.CS_NAMED) continue; // (only the named places)
      if (ENV.CS_DROP) {
        // THE POCKET AT W1's WEST END: the real player goes west off the deck, walking, running and with a jump
        const ins: Vec3[] = [], how: Record<string, string> = {};
        let n = 0;
        for (const mode of ['walk', 'sprint', 'jump']) {
          let k = 0, t = 0;
          for (let z = 789; z <= 791.8; z += 0.2) for (const a of [-120, -105, -90, -75, -60]) {
            const yaw = (a * Math.PI) / 180, at = { x: -36, y: 70.52, z }, L2: Level = { ...L, spawns: { ...L.spawns, player: at, playerYaw: yaw, enemies: [] } };
            const sim = new Sim(L2), p = components.createPlayer(sim, L2) as unknown as Actor & B, eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
            for (let q = 0; q < 150; q++) sim.step(eye.see(scriptedInput(mode === 'sprint' ? ['forward', 'sprint'] : ['forward'], mode === 'jump' && q === 12 ? ['jump'] : [], [], yaw)), FIXED_DT);
            t++; n++;
            if (p.pos.x < -36.9 && p.pos.y < 69.2 && p.view().grounded) { k++; ins.push({ ...p.pos }); }
          }
          how[mode] = `${k}/${t}`;
        }
        console.log(`CD off W1's west end: ends in the pocket walking ${how.walk}, running ${how.sprint}, jumping ${how.jump}`);
        for (const at of [ins[0], ins[Math.floor(ins.length / 2)], ins[ins.length - 1]].filter(Boolean)) { const ex = exits(L, at); console.log(`CD in the pocket at (${f(at.x, 2)}, ${f(at.y, 2)}, ${f(at.z, 2)}): out walking ${ex.walk}/24, jumping ${ex.jump}/72 (${ex.best})`); }
        continue;
      }
      // CALIBRATION (the Lead: the definition must find no fault in ordinary fights on the court's open floor before it judges a wall):
      // CS_CAL places on the whites' own floor, 1.5 m clear round him, whites up; one facing each
      if (ENV.CS_CAL) {
        const y0 = L.spawns.enemies[0].pos.y, pts: Vec3[] = [];
        for (let i = 0; pts.length < Number(ENV.CS_CAL) && i < 20000; i++) {
          const x = b.min.x + ((i * 0.7548776662) % 1) * (b.max.x - b.min.x), z = b.min.z + ((i * 0.5698402910) % 1) * (b.max.z - b.min.z), y = ph.groundHeight(x, z, y0 + 0.4).y;
          if (Math.abs(y - y0) < 0.3 && ph.isFree({ min: { x: x - 1.5, y: y + 0.45, z: z - 1.5 }, max: { x: x + 1.5, y: y + 2, z: z + 1.5 } })) pts.push({ x, y, z });
        }
        const rs = pts.map((q, i) => { const o = [...pts].filter((r) => Math.hypot(r.x - q.x, r.z - q.z) > 2).sort((r, t) => Math.hypot(r.x - q.x, r.z - q.z) - Math.hypot(t.x - q.x, t.z - q.z))[0]; return { q, r: risen(L, o, q, ((i * 0.618034) % 1) * 2 * Math.PI, 20) }; });
        const ok = rs.filter((r) => r.r), worst = [...ok].sort((q, r) => r.r!.stretch - q.r!.stretch), bad = ok.filter((r) => r.r!.why), ls = ok.filter((r) => r.r!.stretch > UP).map((r) => r.r!.lineIn);
        console.log(`CC group ${group} CALIBRATION on the open floor: ${ok.length} stands (${rs.length - ok.length} not raised, ${ok.filter((r) => r.r!.far).length} moved over 5 m): per white (withdrawn) FAULTS ${bad.length}; first strike began after at most ${f(Math.max(...ok.map((r) => r.r!.tell)))} s; one white's longest stretch without a strike of its own ${f(worst[0]?.r?.stretch ?? 0)} s (median ${f(worst[Math.floor(worst.length / 2)]?.r?.stretch ?? 0)}); stretches over ${UP} s in ${ls.length} stands, most time in his line in one ${f(Math.max(0, ...ls))} s`);
        { const g = ok.filter((r) => r.r!.gwhy), gs = ok.map((r) => r.r!.gap).sort((q, r) => q - r); console.log(`CC group ${group} BY THE GROUP: FAULTS ${g.length}, without its own strike ${ok.filter((r) => r.r!.iwhy).length}; longest time in which nobody began a strike ${f(gs[gs.length - 1])} s (median ${f(gs[Math.floor(gs.length / 2)])}), over ${UP} s in ${gs.filter((q) => q > UP).length} stands, most time in his line in one ${f(Math.max(0, ...ok.map((r) => r.r!.gline)))} s`); for (const r of g.slice(0, 20)) console.log(`CC group ${group} (${f(r.q.x)}, ${f(r.q.y)}, ${f(r.q.z)}): ${r.r!.gwhy}`); }
        if (!ENV.CS_QUIET) for (const r of bad.slice(0, 20)) console.log(`CC group ${group} (${f(r.q.x)}, ${f(r.q.y)}, ${f(r.q.z)}): ${r.r!.why}`);
        await breathe();
        continue;
      }
      // CAN HE STAY THERE BY HIMSELF? (CS_HOLDS=x,y,z;…): let down on each place alone, no input, 2 s: he stays within 0.35 m, or slides off
      if (ENV.CS_HOLDS) {
        let yes = 0;
        const off: string[] = [], all = ENV.CS_HOLDS.split(';');
        for (const [i, w] of all.entries()) {
          const [x, y, z] = w.split(',').map(Number), r = staysAt(L, { x, y, z });
          if (r.ok) { yes++; console.log(`CHL ${w}`); } else off.push(`(${w}) → (${f(r.end.x)}, ${f(r.end.y)}, ${f(r.end.z)})`);
          if (i % 40 === 0) await breathe();
        }
        console.log(`CHS group ${group}: he can stay by himself at ${yes} of ${all.length} places; slides off ${off.length}: ${off.slice(0, 40).join(' ')}`);
        continue;
      }
      // ONE STAND WITH THE WHITES UP, traced: CS_ONE=x,y,z,yaw,fromX,fromY,fromZ (the longest one of a run prints all seven)
      if (ENV.CS_ONE) {
        const [x, y, z, yaw, fx, fy, fz] = ENV.CS_ONE.split(',').map(Number), lg: string[] = [], pp0 = PUT.n, r = risen(L, { x: fx, y: fy, z: fz }, { x, y, z }, yaw, 20, lg);
        { // (can he stand there with nobody about? let down on it alone, no input, 5 s: where he ends)
          const L2: Level = { ...L, spawns: { ...L.spawns, enemies: [], player: { x, y: y + 0.02, z }, playerYaw: yaw } }, s2 = new Sim(L2), p2 = components.createPlayer(s2, L2) as unknown as Actor & B, e2 = new GameEye(s2.physics as PhysicsWorld, p2, yaw), way: string[] = [];
          for (let k = 0; k < 300; k++) { s2.step(e2.see(null), FIXED_DT); if (k === 5 || k === 29 || k === 59 || k === 299) way.push(`${f((k + 1) / 60)} s (${f(p2.pos.x, 2)}, ${f(p2.pos.y, 2)}, ${f(p2.pos.z, 2)})`); }
          console.log(`CO put back ${PUT.n - pp0} times in 20 s; alone on the spot, no input: ${way.join(' → ')}; on ${s2.physics.groundHeight(p2.pos.x, p2.pos.z, p2.pos.y + 0.2).solid?.tag ?? 'ground'}`); }
        console.log(`CO group ${group} at (${x}, ${y}, ${z}) facing ${yaw}: ${r ? `${r.first === Infinity ? 'never struck in 20 s' : `struck after ${f(r.first)} s`}; by the group: ${r.gwhy || 'passes'}; per white: ${r.why || 'passes'}; first sight ${f(r.sight, 2)} s; ${r.away ? 'all gone at some time' : 'NEVER ALL GONE'}` : 'they did not both rise'}\n${lg.map((l) => `CST ${l}`).join('\n')}`);
        continue;
      }
      if (ENV.CS_COUNT) { countRules(L, ENV.CS_COUNT.split(';').map((q) => { const [x, y, z] = q.split(',').map(Number); return { x, y, z }; })); continue; }
      const places: Place[] = [], slid: Vec3[] = [];
      const only = ENV.CS_BOX?.split(',').map(Number);
      for (let x0 = Math.floor(b.min.x); x0 < b.max.x; x0 += G) for (let z0 = Math.floor(b.min.z); z0 < b.max.z; z0 += G) {
        if (only && (x0 < only[0] || x0 > only[1] || z0 < only[2] || z0 > only[3])) continue;
        const had: number[] = [];
        for (const [dx, dz] of [[0.5, 0.5], [0.17, 0.5], [0.83, 0.5], [0.5, 0.17], [0.5, 0.83], [0.17, 0.17], [0.83, 0.17], [0.17, 0.83], [0.83, 0.83]])
          for (const q of restsAt(ph, near, x0 + dx * G, z0 + dz * G, b.min.y - 4, b.max.y + 3)) if (q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z) if (Math.hypot(q.x - x0 - dx * G, q.z - z0 - dz * G) > 0.35 ? !slid.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 0.7 * G && Math.abs(o.y - q.y) < 0.4) : !had.some((y) => Math.abs(y - q.y) < 0.7)) { if (Math.hypot(q.x - x0 - dx * G, q.z - z0 - dz * G) > 0.35) slid.push(q); else had.push(q.y); places.push({ ...q, ci: Math.floor(q.x / G), ck: Math.floor(q.z / G) }); }
      }
      // the walking flood from the reds' and whites' own floor: which of the places can he walk to
      const F = new Flood({ ...L, solids: L.solids.filter((s) => s.id < 900000) });
      const seed = L.spawns.enemies.map((e) => F.start(e.pos.x, e.pos.z)), reached = [...F.reach(seed, L.solids.filter((s) => s.id >= 900000).map((s) => s.box))].map((n) => F.at[n]);
      const key = (x: number, z: number) => `${Math.floor(x)},${Math.floor(z)}`, byCell = new Map<string, Vec3[]>();
      for (const q of reached) byCell.set(key(q.x, q.z), [...(byCell.get(key(q.x, q.z)) ?? []), q]);
      const walkable = (p: { x: number; y: number; z: number }) => [-1, 0, 1].some((i) => [-1, 0, 1].some((k) => (byCell.get(key(p.x + i, p.z + k)) ?? []).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.6 && Math.abs(q.y - p.y) < 0.6)));
      const N = places.length;
      console.log(`CS group ${group}: ${N} standing places, ${places.filter(walkable).length} of them walked to; ${f((Date.now() - t00) / 1000, 0)} s to list`);
      if (group === 507) {
        // THE SWEEP's OWN TEST: the slot of the garden fight that stood still (he rests at (-23.6, 66.07, 867.24)) must be on the list
        const d = (q: Place) => Math.hypot(q.x + 23.6, q.y - 66.07, q.z - 867.24), n = places.reduce((a, q) => (d(q) < d(a) ? q : a));
        console.log(`CS group 507: nearest listed place to the moat's slot: (${f(n.x, 2)}, ${f(n.y, 2)}, ${f(n.z, 2)}), ${f(d(n), 2)} m off`);
      }
      await breathe();
      const reached1 = new Set<Place>(), t1 = Date.now(), miss: { p: Place; one: Stand[] }[] = [], times: number[] = [];
      const step = Number(ENV.CS_EVERY ?? 1);
      let done = 0;
      // (the deep part after a first look: CS_MISS=x,y,z;… are the places that missed there; every other place was hit)
      if (ENV.CS_MISS) {
        const pts = ENV.CS_MISS.split(';').map((q) => q.split(',').map(Number)), taken = new Set<Place>();
        let lost = 0;
        for (const [x, y, z] of pts) { const n = places.reduce((a, q) => (Math.hypot(q.x - x, q.y - y, q.z - z) < Math.hypot(a.x - x, a.y - y, a.z - z) ? q : a)); if (Math.hypot(n.x - x, n.y - y, n.z - z) > 0.3) lost++; else if (!taken.has(n)) { taken.add(n); miss.push({ p: n, one: [] }); } }
        for (const q of places) if (!taken.has(q)) reached1.add(q);
        console.log(`CS group ${group} DEEP: ${miss.length} places from the first look's ${pts.length} misses, ${lost} not found on this level`);
      }
      for (let i = 0; i < (ENV.CS_MISS || ENV.CS_FINDUP || ENV.CS_RESTS || ENV.CS_SIEGE || ENV.CS_TRACES || ENV.CS_ONE || ENV.CS_DOWN || ENV.CS_HOLDS ? 0 : N); i += step) {
        const p = places[i], a = ((i * 0.618034) % 1) * 2 * Math.PI, rs = [stand(L, p, a, PASS1)]; // (one facing; the places beside it look other ways)
        done++;
        times.push(...rs.map((r) => r.first));
        if (rs.some((r) => r.first < Infinity)) reached1.add(p);
        if (ENV.CS_ALL || rs.some((r) => r.first > WITHIN)) miss.push({ p, one: rs }); // (CS_ALL: every place gets the 20 facings)
        if (done % 250 === 0) { console.log(`CS group ${group} … ${done} of ${Math.ceil(N / step)} places, ${miss.length} missed, ${f((Date.now() - t1) / 1000, 0)} s`); await breathe(); }
      }
      times.sort((q, r) => q - r);
      console.log(`CS group ${group} PASS 1: ${done} places, ${miss.length} missed; first cut median ${f(times[Math.floor(times.length / 2)] ?? NaN)} s; ${f((Date.now() - t1) / 1000, 0)} s to run, ${f((Date.now() - t1) / Math.max(1, times.length), 0)} ms a stand`);
      await breathe();
      // THE LEAD's ROW (CS_SIEGE=x,y,z;… with a CS_BOX round them): everything thrown from a resting place, 20 fights of 5 minutes each
      if (ENV.CS_SIEGE) {
        // CS_SIEGE=auto with CS_RLIST=x,y,z,never;…: a wall-walk top with a clear line to every post, then the worst two of the rest, 10 m apart
        let spots = ENV.CS_SIEGE.split(';').filter((q) => q !== 'auto').map((q) => q.split(',').map(Number));
        if (ENV.CS_SIEGE === 'auto') {
          const r = ENV.CS_RLIST!.split(';').map((q) => q.split(',').map(Number)), c = new Sim(L).context(emptyInput(), FIXED_DT), floorY = L.spawns.enemies[0].pos.y;
          const sees = (q: number[]) => L.spawns.enemies.filter((e) => clearPath(c, { x: q[0], y: q[1] + 0.9, z: q[2] }, { min: { x: e.pos.x - R, y: e.pos.y, z: e.pos.z - R }, max: { x: e.pos.x + R, y: e.pos.y + H, z: e.pos.z + R } })).length, all = L.spawns.enemies.length;
          r.sort((q, o) => o[3] - q[3]);
          const top = r.filter((q) => q[1] > floorY + 1.8), first = top.find((q) => sees(q) === all) ?? r.find((q) => sees(q) === all);
          for (const q of [...(first ? [first] : []), ...r]) if (spots.length < 3 && spots.every((o) => Math.hypot(o[0] - q[0], o[2] - q[2]) > 10)) spots.push(q);
          console.log(`CG group ${group}: ${top.filter((q) => sees(q) === all).length} of ${top.length} resting places on the tops have a clear line to every post; chosen: ${spots.map((q) => `(${q.slice(0, 3).join(', ')}) not struck from ${q[3]} of 20 facings, sees ${sees(q)} of ${all} posts`).join(' | ')}`);
        }
        for (const q of spots) {
          const [x, y, z] = q, near6 = places.filter((r) => { const d = Math.hypot(r.x - x, r.y - y, r.z - z); return d >= 2.5 && d <= 6; }), froms: Place[] = [];
          for (let k = 0; k < near6.length && froms.length < 6; k += Math.max(1, Math.floor(near6.length / 40))) if (stand(L, near6[k], k, PASS1).first < Infinity) froms.push(near6[k]);
          if (!froms.length) { console.log(`CG (${x}, ${y}, ${z}): no place near it where they reach him: not run`); continue; }
          const rs = Array.from({ length: Number(ENV.CS_N ?? 20) }, (_, k) => siege(L, group, froms[Math.floor(((k * 0.618034) % 1) * froms.length)], { x, y, z }, (k * Math.PI) / 10, (k % 5) * 0.13, 300)), ok = rs.flatMap((r) => (r ? [r] : []));
          const md = (v: number[]) => { const a = [...v].sort((r, o) => r - o); return a.length ? a[Math.floor(a.length / 2)] : NaN; };
          console.log(`CG group ${group} from (${x}, ${y}, ${z}): ${ok.length} fights (${rs.length - ok.length} not raised) | every white dead in ${ok.filter((r) => r.all).length}, after a median of ${f(md(ok.filter((r) => r.all).map((r) => r.secs)))} s (${f(Math.min(...ok.filter((r) => r.all).map((r) => r.secs)))}…${f(Math.max(...ok.filter((r) => r.all).map((r) => r.secs)))}); FOR NOTHING (all dead, no heart lost) ${ok.filter((r) => r.all && r.lost === 0).length} | whites killed ${ok.reduce((a, r) => a + r.kills.length, 0)} of ${ok.length * L.spawns.enemies.length}; hearts lost median ${f(md(ok.map((r) => r.lost)))} most ${f(Math.max(...ok.map((r) => r.lost)))}; he died in ${ok.filter((r) => r.died).length} | a fight: ${f(md(ok.map((r) => r.throws)), 0)} shurikens, ${f(md(ok.map((r) => r.casts)), 0)} Ink Fire, ${f(md(ok.map((r) => r.hits)), 0)} hits; cues ${f(md(ok.map((r) => r.ups)), 0)}, strikes begun ${f(md(ok.map((r) => r.tells)), 0)}; longest time to kill both by fight: ${ok.map((r) => (r.all ? f(r.secs, 0) : '-')).join(' ')}; hearts lost by fight: ${ok.map((r) => f(r.lost, 0)).join(' ')}; moved off his place ${f(md(ok.map((r) => r.moved)), 0)} times; gate opened with one alive in ${ok.filter((r) => r.opened >= 0 && !r.all).length}`);
          console.log(`CGE longest time without a living white on its feet in the court, by fight: ${ok.map((r) => f(r.emptyMax)).join(' ')}; within 40 s in ${ok.filter((r) => r.emptyMax <= 40).length} of ${ok.length}`);
          { const t = new Map<string, number>(); for (const r of ok) { const k = r.dead.join(' then ') || 'none'; t.set(k, (t.get(k) ?? 0) + 1); } console.log(`CGW who dies, by fight: ${[...t].map(([k, n]) => `${k}: ${n}`).join(' | ')}`); }
          console.log(`CGK first kill at: ${ok.map((r) => f(r.first, 0)).join(' ')} | second at: ${ok.map((r) => f(r.second, 0)).join(' ')}`);
          for (const r of ok.slice(0, 5)) console.log(`CGC return cues: ${r.cueLog.join(', ') || 'none'}`);
          for (const l of (ok[0]?.hitLog ?? []).slice(0, 40)) console.log(`CGH ${l}`);
          await breathe();
        }
        continue;
      }
      // HE COMES DOWN (CS_DOWN=x,y,z): the way over the standing places from there to the court's floor, 20 fights
      if (ENV.CS_DOWN) {
        const [x, y, z] = ENV.CS_DOWN.split(',').map(Number), floorY = L.spawns.enemies[0].pos.y;
        const near1 = (q: { x: number; y: number; z: number }) => places.reduce((a, o) => (Math.hypot(o.x - q.x, o.y - q.y, o.z - q.z) < Math.hypot(a.x - q.x, a.y - q.y, a.z - q.z) ? o : a));
        const s0 = near1({ x, y, z }), prev = new Map<Place, Place | null>([[s0, null]]), queue: Place[] = [s0], goals: Place[] = [];
        while (queue.length && goals.length < 200) {
          const a = queue.shift()!;
          if (Math.abs(a.y - floorY) < 0.15 && Math.hypot(a.x - x, a.z - z) > 5) goals.push(a);
          for (const o of places) if (!prev.has(o) && Math.hypot(o.x - a.x, o.z - a.z) < 0.8 && Math.abs(o.y - a.y) <= 0.6) { prev.set(o, a); queue.push(o); }
        }
        if (!goals.length) { console.log(`CD (${ENV.CS_DOWN}): no walked way down to the floor over the standing places`); continue; }
        const near6 = places.filter((r) => { const d = Math.hypot(r.x - x, r.y - y, r.z - z); return d >= 2.5 && d <= 6; }), froms: Place[] = [];
        for (let k = 0; k < near6.length && froms.length < 5; k += Math.max(1, Math.floor(near6.length / 40))) if (stand(L, near6[k], k, PASS1).first < Infinity) froms.push(near6[k]);
        const rs: NonNullable<ReturnType<typeof comeDown>>[] = [];
        let not = 0;
        for (let k = 0; k < 20 && froms.length; k++) {
          const g = goals[(k * 37) % goals.length], path: Vec3[] = [];
          for (let q: Place | null = g; q; q = prev.get(q)!) path.unshift({ x: q.x, y: q.y, z: q.z });
          const r = comeDown(L, froms[k % froms.length], s0, path, k * 0.9, 20 + k * 2.3, 40);
          if (!r) { not++; continue; }
          rs.push(r);
          console.log(`CDR ${k}: rested ${f(20 + k * 2.3)} s (${r.early} cuts there, ${r.upAt} whites up when he left), down at (${f(g.x, 1)}, ${f(g.y, 1)}, ${f(g.z, 1)}) after ${f(r.down)} s, ended (${f(r.end.x, 1)}, ${f(r.end.y, 1)}, ${f(r.end.z, 1)}); first sight ${f(r.sight)} s, strike begun ${f(r.tell)} s, cut ${f(r.cut)} s${r.late ? ` | 9 s after first sight (or 29 s after he left): ${r.late}` : ''}`);
          await breathe();
        }
        console.log(`CD (${ENV.CS_DOWN}): ${rs.length} walks (${not} not raised): cut within 9 s of first sight in ${rs.filter((r) => r.cut - r.sight <= 9).length}; strike begun within 9 s in ${rs.filter((r) => r.tell - r.sight <= 9).length}; never cut in 40 s ${rs.filter((r) => r.cut === Infinity).length}; no sight of a white at all ${rs.filter((r) => r.sight === Infinity).length}; the floor reached ${rs.filter((r) => r.down < Infinity).length}`);
        continue;
      }
      // NAMED RESTS TRACED (CS_TRACES=x,y,z;…): the first facing in which he is not struck in 20 s, then 215 s
      if (ENV.CS_TRACES) {
        for (const w of ENV.CS_TRACES.split(';')) {
          const [x, y, z] = w.split(',').map(Number), near1 = places.reduce((a, q) => (Math.hypot(q.x - x, q.y - y, q.z - z) < Math.hypot(a.x - x, a.y - y, a.z - z) ? q : a));
          let yaw = ENV.CS_TRACEYAW ? Number(ENV.CS_TRACEYAW) : -1;
          for (let k = 0; k < 20 && yaw < 0; k++) if (rest(L, group, near1, (k * Math.PI) / 10, 20).struck < 0) yaw = (k * Math.PI) / 10;
          if (!ENV.CS_TRACEYAW && yaw < 0) { console.log(`CU TRACE (${w}): struck from every facing within 20 s: no rest any more`); continue; }
          const lg: string[] = [], r = rest(L, group, near1, yaw, 215, lg);
          console.log(`CU TRACE (${f(near1.x, 2)}, ${f(near1.y, 2)}, ${f(near1.z, 2)}) facing ${f(yaw, 2)}: struck ${r.struck < 0 ? 'never' : `at ${f(r.struck)} s`} (${r.hits} times in 215 s), whites all gone ${f(r.away)} s, one away at most ${f(r.gone, 2)} s, hearts back ${f(r.back)}, gate ${r.opened < 0 ? 'shut' : `OPENED at ${f(r.opened)} s`}\n${[...lg.slice(0, Number(ENV.CS_LINES ?? 46)), ...lg.filter((l, i) => i >= Number(ENV.CS_LINES ?? 46) && l.includes('GATE SAYS')).slice(0, 6)].map((l) => `CUT ${l}`).join('\n')}`);
          await breathe();
        }
        continue;
      }
      // WHERE DO THEY STAY UP AND NEVER STRIKE? (CS_FINDUP=x,y,z;… the resting places) the first facing in which he is not struck in 20 s; those where the whites are hardly ever gone meanwhile, the first three traced for 215 s
      if (ENV.CS_FINDUP) {
        const found: { q: Vec3; yaw: number; away: number }[] = [], list = ENV.CS_FINDUP.split(';').map((w) => w.split(',').map(Number));
        for (const [n, [x, y, z]] of list.entries()) {
          for (let k = 0; k < 20; k++) { const yaw = (k * Math.PI) / 10, r = rest(L, group, { x, y, z }, yaw, 20); if (r.struck < 0) { if (r.away < 5) found.push({ q: { x, y, z }, yaw, away: r.away }); break; } }
          if (n % 25 === 0) await breathe();
        }
        console.log(`CU group ${group}: at ${found.length} of ${list.length} resting places the whites are gone for under 5 s of the 20: ${found.slice(0, 40).map((q) => `(${f(q.q.x, 2)}, ${f(q.q.y, 2)}, ${f(q.q.z, 2)}) facing ${f(q.yaw, 2)}, gone ${f(q.away)} s`).join(' | ')}`);
        await breathe();
        for (const q of found.slice(0, 3)) { const lg: string[] = [], r = rest(L, group, q.q, q.yaw, 215, lg); console.log(`CU TRACE (${f(q.q.x, 2)}, ${f(q.q.y, 2)}, ${f(q.q.z, 2)}) facing ${f(q.yaw, 2)}: ${r.struck < 0 ? 'never struck' : `struck at ${f(r.struck)} s`} in 215 s, gone ${f(r.away)} s, gate ${r.opened < 0 ? 'shut' : `OPENED at ${f(r.opened)} s`}\n${lg.slice(0, 160).map((l) => `CUT ${l}`).join('\n')}`); await breathe(); }
        continue;
      }
      // THE RESTS AGAIN (CS_RESTS=x,y,z;…): 215 s each, four facings, the real gate
      if (ENV.CS_RESTS) {
        const rows: { q: Vec3; r: ReturnType<typeof rest> }[] = [];
        for (const w of ENV.CS_RESTS.split(';')) { const [x, y, z] = w.split(',').map(Number); for (let k = 0; k < Number(ENV.CS_FACES ?? 1); k++) rows.push({ q: { x, y, z }, r: rest(L, group, { x, y, z }, ((rows.length * 0.618034) % 1) * 2 * Math.PI, 215) }); if (rows.length % 20 === 0) { console.log(`CS group ${group} … ${rows.length} rests`); await breathe(); } }
        const whole = rows.filter((w) => w.r.struck < 0);
        console.log(`CS group ${group} RESTS AGAIN: ${rows.length} rests of 215 s at ${rows.length / Number(ENV.CS_FACES ?? 1)} places: the longest one white was away at a stretch ${f(Math.max(...rows.map((w) => w.r.gone)), 2)} s (over 31.3 s in ${rows.filter((w) => w.r.gone > 31.3).length}, over 32.5 s in ${rows.filter((w) => w.r.gone > 32.5).length}); strikes on him a rest: median ${f([...rows].map((w) => w.r.hits).sort((q, r) => q - r)[Math.floor(rows.length / 2)], 0)}; never struck in ${whole.length}, struck in ${rows.length - whole.length}; hearts won back in ${rows.filter((w) => w.r.back > 0).length} (most ${f(Math.max(0, ...rows.map((w) => w.r.back)))}); the gate opened in ${rows.filter((w) => w.r.opened >= 0).length}`);
        for (const w of rows.filter((q) => q.r.back > 0 || q.r.opened >= 0 || q.r.gone > 32.5).slice(0, 40)) console.log(`CS group ${group} REST FAULT at (${f(w.q.x)}, ${f(w.q.y)}, ${f(w.q.z)}): ${f(w.r.back)} won back, gate opened at ${f(w.r.opened)} s, struck at ${f(w.r.struck)} s, a white away ${f(w.r.gone, 1)} s`);
        continue;
      }
      // THE KNOWN HOLE (CS_HOLE=x,y,z with a CS_BOX round it): brought up at every place they reach 3 to 5 m off, four facings each: which rule sees it
      if (ENV.CS_HOLE) {
        const [x, y, z] = ENV.CS_HOLE.split(',').map(Number), froms = [...reached1].filter((r) => { const d = Math.hypot(r.x - x, r.y - y, r.z - z); return d >= 3 && d <= 5; }), rs = froms.flatMap((o) => [0, 1, 2, 3].map((k) => ({ o, r: risen(L, o, { x, y, z }, 4.4 + (k * Math.PI) / 2, 20) }))), ok = rs.filter((r) => r.r);
        const g = ok.filter((r) => r.r!.gwhy), one = ok.filter((r) => r.r!.why), old = ok.filter((r) => r.r!.first > WITHIN && r.r!.after > 0.5);
        console.log(`CH the hole (${x}, ${y}, ${z}) from ${froms.length} places: ${ok.length} stands (${rs.length - ok.length} not raised, ${ok.filter((r) => r.r!.far).length} moved over 5 m): FAULTS by the group ${g.length}, not counting a white's own strike and recovery ${ok.filter((r) => r.r!.iwhy).length}, per white ${one.length}, by my first rule ${old.length}; seen by my first rule and not by the group ${old.filter((r) => !r.r!.gwhy).length}`);
        for (const r of g.slice(0, 6)) console.log(`CH from (${f(r.o.x, 2)}, ${f(r.o.y, 2)}, ${f(r.o.z, 2)}): ${r.r!.gwhy}`);
        for (const r of old.filter((q) => !q.r!.gwhy).slice(0, 6)) console.log(`CH MISSED by the group rule, from (${f(r.o.x, 2)}, ${f(r.o.y, 2)}, ${f(r.o.z, 2)}): longest without a strike ${f(r.r!.gap)} s, ${f(r.r!.gline)} s in line, first strike ${f(r.r!.tell)} s`);
        await breathe();
        continue;
      }
      // THE FIRST LOOK ONLY (the palace owner's split; the default for a whole court): the places that missed, one per line, and the
      // arrivals' first ticks. The deep part (CS_DEEP=1, or a box) goes on from here.
      if (!ENV.CS_DEEP && !only) {
        const cells = new Map<string, number>();
        for (const { p } of miss) { const k = `${Math.floor(p.x / 5) * 5},${Math.floor(p.z / 5) * 5},${Math.floor(p.y / 2) * 2}`; cells.set(k, (cells.get(k) ?? 0) + 1); }
        console.log(`CS group ${group} FIRST LOOK: ${miss.length} of ${done} places missed (${f((100 * miss.length) / Math.max(1, done))} %), ${miss.filter(({ one }) => one[0].first < Infinity).length} of them struck late; by 5 m squares (x, z, height: count): ${[...cells].sort((q, r) => r[1] - q[1]).slice(0, 30).map(([k, n]) => `${k}: ${n}`).join(' | ')}`);
        console.log(`CS group ${group} FIRST TICK of every arrival: ${PUSH.mark} portal marks, ${PUSH.land} landings; the most ${f(PUSH.side * 100, 2)} cm sideways, ${f(PUSH.down * 100, 2)} cm up or down; over 5 cm: ${PUSH.over.length}`);
        for (const q of [...new Set(PUSH.over)].slice(0, 60)) console.log(`CS group ${group} PUSHED ${q}`);
        PUSH.mark = PUSH.land = PUSH.side = PUSH.down = 0; PUSH.over.length = 0;
        for (const { p } of miss) console.log(`CSM ${group} ${f(p.x, 3)} ${f(p.y, 3)} ${f(p.z, 3)}`);
        await breathe();
        expect(done).toBeGreaterThan(0);
        continue;
      }
      // (a cell's neighbours look into the same hole: 20 facings each)
      const bad: { hole: number; p: Place; in6: number; never: number; slow: number; end: Vec3; exp: number; expN: number; expAt: Vec3 | null }[] = [];
      for (const { p } of miss) {
        const rs = Array.from({ length: K2 }, (_, k) => stand(L, p, (k * 2 * Math.PI) / K2, LATE));
        const in6 = rs.filter((r) => r.first <= WITHIN).length, never = rs.filter((r) => r.first === Infinity).length;
        await breathe();
        if (never < K2) reached1.add(p);
        if (in6 < K2) bad.push({ hole: rs.findIndex((r) => r.first === Infinity), p, in6, never, slow: Math.max(...rs.filter((r) => r.first < Infinity).map((r) => r.first), 0), end: rs[0].end, ...expo(rs) });
      }
      // patches: places in touching cells at like heights
      const left = new Set(bad), patches: (typeof bad)[] = [];
      while (left.size) {
        const [s] = left, patch = [s];
        left.delete(s);
        for (let i = 0; i < patch.length; i++) for (const q of [...left]) if (Math.abs(q.p.ci - patch[i].p.ci) <= 1 && Math.abs(q.p.ck - patch[i].p.ck) <= 1 && Math.abs(q.p.y - patch[i].p.y) < 1.3) { patch.push(q); left.delete(q); }
        patches.push(patch);
      }
      // CAN HE BE TRAPPED? (the palace owner) Every piece of floor he can stand on, joined where he can walk both ways (a step at most
      // between places side by side); a piece where the whites reach him nowhere, from no facing tried; and his ways off it
      {
        const at = new Map<string, Place[]>();
        for (const q of places) { const k = `${q.ci},${q.ck}`; at.set(k, [...(at.get(k) ?? []), q]); }
        const piece = new Map<Place, number>(), pieces: Place[][] = [];
        for (const q0 of places) {
          if (piece.has(q0)) continue;
          const mine = [q0], id = pieces.length;
          piece.set(q0, id);
          for (let i = 0; i < mine.length; i++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const r of at.get(`${mine[i].ci + dx},${mine[i].ck + dz}`) ?? []) if (!piece.has(r) && Math.abs(r.y - mine[i].y) <= MOVE.stepHeight + 0.05) { piece.set(r, id); mine.push(r); }
          pieces.push(mine);
        }
        const dead = pieces.filter((m) => step === 1 && !m.some((q) => reached1.has(q)));
        console.log(`CS group ${group} PIECES of floor: ${pieces.length} (the largest ${pieces.map((m) => m.length).sort((a, c) => c - a).slice(0, 6).join(', ')} places); the whites reach him nowhere on ${dead.length}`);
        for (const m of dead) {
          const tries = [m[0], m[Math.floor(m.length / 2)], m[m.length - 1]].filter((q, i, l) => l.indexOf(q) === i).map((q) => ({ q, ex: exits(L, q) }));
          const off = tries.every(({ ex }) => ex.walk + ex.jump > 0), xs = m.map((q) => q.x), zs = m.map((q) => q.z);
          console.log(`CS group ${group} DEAD PIECE${off ? '' : ' WITH NO WAY OFF'}: ${m.length} places, x ${f(Math.min(...xs))}…${f(Math.max(...xs))} z ${f(Math.min(...zs))}…${f(Math.max(...zs))} y ${f(m[0].y)}, on ${ph.groundHeight(m[0].x, m[0].z, m[0].y + 0.2).solid?.tag ?? 'ground'}, ${m.some(walkable) ? 'walked or dropped to' : 'not walked to'}; ways off: ${tries.map(({ q, ex }) => `from (${f(q.x)}, ${f(q.z)}) walking ${ex.walk}/24, jumping ${ex.jump}/72, ${ex.best}`).join(' | ')}`);
          await breathe();
        }
      }
      // CUT OFF: a place whose floor shares nothing with the whites' own: there the gate's stalled rule would open it (after 90 + 60 s)
      const gate = (L.barredGates ?? []).find((q) => q.groups.includes(group));
      if (gate) {
        const fl = courtFloor(new PhysicsWorld({ ...L, solids: L.solids.filter((q) => q.id < 900000) }), gate.court), theirs = new Set(L.spawns.enemies.flatMap((e) => [...fl(e.pos)]));
        const alone = places.filter((q) => { const his = [...fl(q)]; return his.length > 0 && !his.some((k) => theirs.has(k)); });
        const rest = alone.filter((q) => bad.some((r) => r.p === q && r.never > 0));
        console.log(`CS group ${group} CUT OFF from the whites' floor (gate ${gate.id}): ${alone.length} places, ${rest.length} of them places to rest${rest.length ? `: ${rest.slice(0, 24).map((q) => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`).join(' ')}` : ''}`);
      }
      // THE WHITES UP ALREADY: every place that missed, 8 facings (20 where one stood in his line for over 3 s), and one in CS_RISEN of the rest
      {
        const t3 = Date.now(), good = [...reached1].filter((q) => !miss.some((m) => m.p === q)), near3 = (q: Place): Place[] => {
          // (the boss coder: what happens hangs on where he was when they rose) up to four places they reach, 2.5 to 6 m off, each on another side of him; else the nearest
          const out: Place[] = [], ds = good.map((r) => ({ r, d: Math.hypot(r.x - q.x, r.y - q.y, r.z - q.z), side: Math.floor(((Math.atan2(r.x - q.x, r.z - q.z) + Math.PI) / (Math.PI / 2)) % 4) })).filter((r) => r.d > 1.5).sort((a, c) => Math.abs(a.d - 4) - Math.abs(c.d - 4));
          for (let k = 0; k < 4; k++) { const n = ds.find((r) => r.side === k && r.d >= 2.5 && r.d <= 6); if (n) out.push(n.r); }
          return out.length ? out : ds.length ? [ds.reduce((a, r) => (r.d < a.d ? r : a)).r] : [];
        };
        let n = 0, none = 0, late = 0, never = 0, worst = 0, sum = 0, stillUp = 0, neverAway = 0, bad2 = 0, farN = 0, gOld = 0, gPl = 0, idleBad = 0, idleMost = 0, any = 0, half = 0, three = 0; const faults: string[] = []; const outs: number[] = []; let top: { from: Place; q: Place; yaw: number; total: number } | null = null;
        const missed = new Set(miss.map((m) => m.p)), every = Number(ENV.CS_RISEN ?? 4), rest0 = places.filter((q) => !missed.has(q)), only1 = ENV.CS_ONLYUP?.split(';').map((q) => q.split(',').map(Number)), list0 = [...missed, ...(ENV.CS_MISS ? Array.from({ length: Math.min(300, rest0.length) }, (_, i) => rest0[Math.floor((((i + 1) * 0.7548776662) % 1) * rest0.length)]) : rest0.filter((q, i) => i % every === 0))]; const list = only1 ? list0.filter((q) => only1.some(([x, y, z]) => Math.hypot(q.x - x, q.y - y, q.z - z) < 0.02)) : list0.filter((q) => staysAt(L, q).ok); if (!only1) console.log(`CS group ${group} HE SLIDES OFF: ${list0.length - list.length} of ${list0.length} places taken out of the stands with the whites up`); // (CS_ONLYUP: a re-count of named places, brought up from the same spots as before)
        for (const [li, q] of list.entries()) {
          const froms = near3(q);
          if (!froms.length) { none++; continue; }
          let turn = 0;
          const put0 = PUT.n;
          const k0 = missed.has(q) ? 8 : 1, rs: NonNullable<ReturnType<typeof risen>>[] = [];
          const go = (yaw: number) => { const from = froms[turn++ % froms.length], r = risen(L, from, q, yaw, 20); if (r) { rs.push(r); if (r.far) farN++; if (r.iwhy) idleBad++; if (r.gwhy) idleMost = Math.max(idleMost, r.iline); if (r.iwhy && (!top || r.iline > top.total)) top = { from, q, yaw, total: r.iline }; } else none++; };
          for (let k = 0; k < k0; k++) go(k0 === 1 ? ((li * 0.618034) % 1) * 2 * Math.PI : (k * Math.PI) / 4);
          if (rs.some((r) => r.iwhy || (only1 && r.gwhy))) for (let k = 0; k < 20; k++) go((k * Math.PI) / 10);
          n += rs.length;
          const l = rs.filter((r) => r.first > WITHIN), m = l.reduce<(typeof rs)[number] | null>((a, r) => (!a || r.open > a.open ? r : a), null);
          late += l.length; never += rs.filter((r) => r.first === Infinity).length;
          for (const r of l) { outs.push(r.open); sum = Math.max(sum, r.after); if (r.after > 0.02) any++; if (r.after > 0.5) half++; if (r.after > 3) three++; if (r.first === Infinity && r.up) stillUp++; if (r.first === Infinity && !r.away) neverAway++; }
          if (m) worst = Math.max(worst, m.open);
          
          { gOld += rs.filter((r) => r.gwhy).length; if (rs.some((r) => r.gwhy)) gPl++; const b = rs.filter((r) => r.iwhy); if (b.length) { const w = b.reduce((a, r) => (r.iline > a.iline ? r : a)); bad2 += b.length; faults.push(`(${f(q.x, 2)}, ${f(q.y, 2)}, ${f(q.z, 2)}) ${b.length}/${rs.length} stands: ${w.iwhy}; never all gone in ${b.filter((r) => !r.away).length}; put back on his place ${PUT.n - put0} times in ${rs.length} stands`); } }
          if (li % 50 === 0) await breathe();
        }
        outs.sort((q, r) => q - r);
        console.log(`CS group ${group} WHITES UP ALREADY: ${list.length} places (${list.filter((q) => missed.has(q)).length} that missed, ${list.filter((q) => !missed.has(q)).length} that hit), ${n} stands, ${none} not raised, ${farN} moved him over 5 m from where he stood before; struck later than ${WITHIN} s in ${late}, not in 20 s in ${never}; in those a white stood in his line without striking for at most ${f(worst)} s at a stretch (median ${f(outs[Math.floor(outs.length / 2)] ?? 0)}), AFTER ${WITHIN} s still in his line, not striking: any at all in ${any} stands, over 0.5 s in ${half}, over 3 s in ${three}, most ${f(sum)} s; of the ${never} never struck, a white still up at 20 s in ${stillUp}, never all gone in ${neverAway}; FAULTS by the Lead's definition: ${faults.length} places, ${bad2} stands; by the rule before (own strikes counted): ${gPl} places, ${gOld} stands, most IDLE in his line in any of those ${f(idleMost, 2)} s; ${f((Date.now() - t3) / 1000, 0)} s to run`);
        for (const q of faults.slice(0, 60)) console.log(`CS group ${group} EXPOSED ${q}`);
        const t = top as { from: Place; q: Place; yaw: number; total: number } | null;
        if (t) { const lg: string[] = []; risen(L, t.from, t.q, t.yaw, 20, lg); console.log(`CS group ${group} THE WORST FAULT: he at (${f(t.q.x, 2)}, ${f(t.q.y, 2)}, ${f(t.q.z, 2)}), facing ${f(t.yaw, 2)}, brought up from (${f(t.from.x, 2)}, ${f(t.from.y, 2)}, ${f(t.from.z, 2)}), ${f(t.total)} s\n${lg.slice(0, 90).map((l) => `CST ${l}`).join('\n')}`); }
        await breathe();
      }
      // WHILE HE RESTS: the worst place of every patch, every cut-off one, and others spread over the list, up to CS_REST
      if (ENV.CS_REST !== '0') {
        const holes = bad.filter((q) => q.never > 0), cap = Number(ENV.CS_REST ?? 60), pick = new Set(patches.map((m) => m.filter((q) => q.never > 0).sort((q, r) => r.never - q.never)[0]).filter(Boolean));
        for (let i = 0; i < holes.length && pick.size < cap; i += Math.max(1, Math.floor(holes.length / cap))) pick.add(holes[i]);
        const rows: { q: (typeof bad)[number]; r: ReturnType<typeof rest> }[] = [], t2 = Date.now();
        for (const q of pick) { rows.push({ q, r: rest(L, group, q.p, (q.hole * 2 * Math.PI) / K2, 215) }); await breathe(); }
        const whole = rows.filter((w) => w.r.struck < 0), say = (w: (typeof rows)[number]) => `(${f(w.q.p.x)}, ${f(w.q.p.y)}, ${f(w.q.p.z)})`;
        console.log(`CS group ${group} RESTS: ${rows.length} of ${holes.length} resting places tried for 215 s with the real gate: ${whole.length} never struck, ${rows.length - whole.length} struck after all (first at ${f(Math.min(...rows.filter((w) => w.r.struck >= 0).map((w) => w.r.struck), Infinity))} s, last at ${f(Math.max(...rows.map((w) => w.r.struck)))} s); the longest one white was away ${f(Math.max(0, ...rows.map((w) => w.r.gone)), 2)} s (over 32.5 s in ${rows.filter((w) => w.r.gone > 32.5).length}); hearts won back at ${rows.filter((w) => w.r.back > 0).length} (most ${f(Math.max(0, ...rows.map((w) => w.r.back)))}); the gate opened at ${rows.filter((w) => w.r.opened >= 0).length}; all whites gone for ${whole.length ? `${f(Math.min(...whole.map((w) => w.r.away)), 0)}…${f(Math.max(...whole.map((w) => w.r.away)), 0)} s` : '-'} of it; ${f((Date.now() - t2) / 1000, 0)} s to run`);
        for (const w of rows.filter((q) => q.r.back > 0 || q.r.opened >= 0)) console.log(`CS group ${group} REST FAULT at ${say(w)}: ${f(w.r.back)} won back, gate opened at ${f(w.r.opened)} s, whites gone ${f(w.r.away, 0)} s`);
        await breathe();
      }
      patches.sort((q, r) => Math.max(...r.map((k) => k.never)) - Math.max(...q.map((k) => k.never)) || r.length - q.length);
      if (K2 === 0) { console.log(`CS group ${group} FIRST TICK of every arrival: ${PUSH.mark} portal marks, ${PUSH.land} landings; the most ${f(PUSH.side * 100, 2)} cm sideways, ${f(PUSH.down * 100, 2)} cm up or down; over 5 cm: ${PUSH.over.length}`); for (const q of [...new Set(PUSH.over)].slice(0, 40)) console.log(`CS group ${group} PUSHED ${q}`); PUSH.mark = PUSH.land = PUSH.side = PUSH.down = 0; PUSH.over.length = 0; continue; }
      console.log(`CS group ${group} THE RULE, whites unseen at first: places with a fault by the Lead's definition (a first strike begun after ${WITHIN} s, or none and over ${LINE} s in his line): ${bad.filter((q) => q.expN > 0).length}; places to rest (not struck in ${LATE} s from some facing, no white exposed): ${bad.filter((q) => q.never > 0 && q.expN === 0).length}\nCS group ${group} PASS 2: ${bad.length} places not struck within ${WITHIN} s from every one of ${K2} facings, in ${patches.length} patches; ${bad.filter((q) => q.never === K2).length} never struck from any facing in ${LATE} s`);
      patches.forEach((patch, i) => {
        const w = patch.reduce((q, r) => (r.never > q.never || (r.never === q.never && r.in6 < q.in6) ? r : q)), xs = patch.map((q) => q.p.x), zs = patch.map((q) => q.p.z), ys = patch.map((q) => q.p.y);
        const all20 = Array.from({ length: 20 }, (_, k) => stand(L, w.p, (k * Math.PI) / 10, LATE));
        w.in6 = all20.filter((r) => r.first <= WITHIN).length; w.never = all20.filter((r) => r.first === Infinity).length; Object.assign(w, expo(all20)); w.slow = Math.max(0, ...all20.filter((r) => r.first < Infinity).map((r) => r.first));
        const ex = exits(L, w.p), walk = patch.filter((q) => walkable(q.p)).length;
        console.log(`CS group ${group} patch ${i + 1}: ${patch.length} places, x ${f(Math.min(...xs))}…${f(Math.max(...xs))} z ${f(Math.min(...zs))}…${f(Math.max(...zs))} y ${f(Math.min(...ys))}…${f(Math.max(...ys))} | worst (${f(w.p.x, 2)}, ${f(w.p.y, 2)}, ${f(w.p.z, 2)}): within ${WITHIN} s ${w.in6}/20, never in ${LATE} s ${w.never}/20, slowest hit ${f(w.slow)} s; faults in ${w.expN}/20, longest ${f(w.exp)} s${w.expAt ? ` at (${f(w.expAt.x)}, ${f(w.expAt.y)}, ${f(w.expAt.z)})` : ''}; he came to rest at (${f(w.end.x)}, ${f(w.end.y)}, ${f(w.end.z)}) on ${ph.groundHeight(w.end.x, w.end.z, w.end.y + 0.2).solid?.tag ?? 'ground'} | walked to ${walk}/${patch.length}; leaves it walking ${ex.walk}/24 headings, jumping ${ex.jump}/72 (${ex.best})`);
      });
      if (ENV.CS_SOLIDS) { const [x0, x1, z0, z1] = ENV.CS_SOLIDS.split(',').map(Number); for (const q of L.solids) if (q.box.max.x > x0 && q.box.min.x < x1 && q.box.max.z > z0 && q.box.min.z < z1) console.log(`CSS ${q.id} ${q.tag} x ${f(q.box.min.x, 2)}…${f(q.box.max.x, 2)} y ${f(q.box.min.y, 2)}…${f(q.box.max.y, 2)} z ${f(q.box.min.z, 2)}…${f(q.box.max.z, 2)}${q.slideTop ? ' slide' : ''}`); for (let z = z0; z <= z1; z += 0.5) console.log(`CSG z ${f(z)}: ${Array.from({ length: Math.round((x1 - x0) * 2) + 1 }, (_, i) => f(ph.terrain.height(x0 + i / 2, z))).join(' ')}`); }
      console.log(`CS group ${group} FIRST TICK of every arrival: ${PUSH.mark} portal marks, ${PUSH.land} landings; the most ${f(PUSH.side * 100, 2)} cm sideways, ${f(PUSH.down * 100, 2)} cm up or down; over 5 cm: ${PUSH.over.length}`);
      for (const q of [...new Set(PUSH.over)].slice(0, 60)) console.log(`CS group ${group} PUSHED ${q}`);
      PUSH.mark = PUSH.land = PUSH.side = PUSH.down = 0; PUSH.over.length = 0;
      for (const q of bad) console.log(`CSP ${group} ${f(q.p.x, 2)} ${f(q.p.y, 2)} ${f(q.p.z, 2)} in6 ${q.in6} never ${q.never} slow ${f(q.slow)} exposed ${q.expN} longest ${f(q.exp)}`);
      expect(done + miss.length).toBeGreaterThan(0);
    }
  });
});
