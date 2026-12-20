// THE DOOR-LINE RULE — the movement reviewer's battery as rows (its r25; the Lead's d9feeea5): at the Ronin's gate, his west
// wall-gap nook, his west wall top and the Shogun's doorway (and her lip / outer wall top where her fort has `sealInside`),
// each try-to-stay input for 9 s after the engage. THE METRIC (the reviewer's finding 5): the time from the engage until
// EVERY gate and ward box of the fort is SOLID. A run passes when that is ≤ N (GATE_NUDGE_HOLD_S + 1.5 s), or when he
// leaves and the boss lets go ("let go": disengaged with no damage kept). Anything else fails. Default: a short subset
// at the Ronin's gate and the Shogun's door; JOURNEY_LONG=1: every input at every spot. Rows that fail on the pair
// (core e7e8aca7 + this motor) are `it.fails` with their numbers and the reason in the title.
import { describe, expect, it } from 'vitest';
import type { Action, Fort, Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { GATE_HOLD_S, GATE_NUDGE_HOLD_S, GATE_NUDGE_SPEED, GATE_SWING_S, GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const LONG = env.JOURNEY_LONG === '1';
const SEEDS = LONG ? [1, 2, 3] : [1];
/** The rule's bound (s), the Lead's ruling: every strip and the gate solid within GATE_HOLD_S + 1.5 s of the condition
 *  starting (engaged, his centre inside the seal box). Read from gates.ts so it follows the captain's GATE_HOLD_S. */
const N = GATE_NUDGE_HOLD_S + 1.5;
/** With his centre OUTSIDE the seal box there is no nudge: the boss's leash must end the fight (6 s + reaction). */
const LEASH = 7.5;
/** The try-to-stay list: none holds the line past GATE_HOLD_S + 2 s. */
const STAY = GATE_NUDGE_HOLD_S + 2;
const HOLD = LONG ? 20 : Math.max(N, LEASH) + 1.5;
void GATE_SWING_S; void GATE_HOLD_S;

const levels = new Map<number, Level>();
const journeyLevel = (seed: number) => {
  let L = levels.get(seed);
  if (!L) { L = buildJourney(seed); levels.set(seed, L); }
  return structuredClone(L);
};

interface Rig { sim: Sim; gc: GateController; p: Player; f: Fort; boss: { notice: (c: unknown, at: unknown, why: string) => void; pos: { x: number; z: number } }; engaged: boolean; hits: number; nudges: number }

function rig(seed: number, start: string, fortId: number, bossName: RegExp): Rig {
  const L = journeyLevel(seed);
  const probe = new PhysicsWorld(L);
  const sec = resolveDebugStart(new URLSearchParams(start), L, { terrainHeight: (x, z) => probe.terrain.height(x, z), groundHeight: (x, z, y) => probe.groundHeight(x, z, y) });
  applyDebugStart(L, sec!);
  const sim = new Sim(L);
  const gc = new GateController(sim, { swing: true });
  const p = createPlayer({ spawn: L.spawns.player, yaw: L.spawns.playerYaw, combat: phaseKit() });
  sim.add(p);
  components.spawnEnemies(sim, L);
  const f = L.forts.find((q) => q.id === fortId)!;
  const cx = (f.courtyard.min.x + f.courtyard.max.x) / 2, cz = (f.courtyard.min.z + f.courtyard.max.z) / 2;
  const boss = sim.actors
    .filter((a) => bossName.test(a.constructor?.name ?? '') && typeof (a as unknown as { notice?: unknown }).notice === 'function')
    .sort((a, b) => Math.hypot(a.pos.x - cx, a.pos.z - cz) - Math.hypot(b.pos.x - cx, b.pos.z - cz))[0] as unknown as Rig['boss'];
  const r: Rig = { sim, gc, p, f, boss, engaged: false, hits: 0, nudges: 0 };
  (sim.events as unknown as { on: (n: string, h: (e: { fortId: number }) => void) => void }).on('gateNudge', (e) => { if (e.fortId === fortId) r.nudges++; });
  sim.events.on('bossEngaged', (e) => { if (e.fortId === fortId) r.engaged = true; });
  sim.events.on('bossDisengaged', (e) => { if (e.fortId === fortId) r.engaged = false; });
  sim.events.on('bossDefeated', (e) => { if (e.fortId === fortId) r.engaged = false; });
  const step = sim.step.bind(sim);
  sim.step = (input, dt) => {
    const before = p.health.hp;
    const c = step(input, dt);
    gc.step();
    if (p.health.hp < before && p.alive()) { r.hits += before - p.health.hp; p.health.hp = p.health.max; }
    return c;
  };
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  if (!boss) throw new Error(`no boss matching ${bossName} near fort ${fortId}`);
  return r;
}

const place = (r: Rig, x: number, z: number, y?: number) => {
  r.p.respawn({ x, y: y ?? r.sim.physics.groundHeight(x, z, 200).y, z }, r.sim.context(emptyInput(), FIXED_DT));
  for (let k = 0; k < 10; k++) r.sim.step(emptyInput(), FIXED_DT);
};
const engage = (r: Rig) => r.boss.notice(r.sim.context(emptyInput(), FIXED_DT), { ...r.p.pos }, 'sight');

const overlaps = (a: Box3, b: Box3) => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
const centreIn = (r: Rig, c: Box3) => { const b = r.p.bounds(); const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2; return x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z; };
const bodyIn = (r: Rig, box: Box3) => r.sim.actors.some((a) => a.alive() && overlaps(a.bounds(), box));

interface Watch { measuring: boolean; runIn: number; maxIn: number; runOut: number; maxOut: number; openRun: number; maxOpenRun: number; openIn: boolean; inSince: number; worstSealDelay: number; embedded: string; outOfLevel: boolean; died: boolean; t: number; wasIn: boolean; leftBox: boolean; mustStayIn: boolean; nudges: number }
const newWatch = (): Watch => ({ measuring: true, runIn: 0, maxIn: 0, runOut: 0, maxOut: 0, openRun: 0, maxOpenRun: 0, openIn: false, inSince: -1, worstSealDelay: 0, embedded: '', outOfLevel: false, died: false, t: 0, wasIn: false, leftBox: false, mustStayIn: false, nudges: 0 });

/** One tick of the guarantees. */
function check(r: Rig, w: Watch) {
  const f = r.f;
  const solid = r.sim.physics.dynamicSolids();
  const isSolid = (box: Box3) => solid.some((s) => s.box === box);
  const boxes: Box3[] = [...(f.gate ? [f.gate] : []), ...(f.wards ?? [])];
  const open = boxes.some((box) => !isSolid(box) && !bodyIn(r, box));
  const seal = f.sealInside ?? f.courtyard;
  const within = centreIn(r, f.bounds);
  // (b) the fight never runs with a side open while he stands within the footprint: > N s with his centre inside the seal
  //     box (the nudge's case), > LEASH s with it outside (the leash's case)
  const inside = centreIn(r, seal);
  if (w.measuring && r.engaged && within && open && inside) { w.runIn += FIXED_DT; w.maxIn = Math.max(w.maxIn, w.runIn); } else w.runIn = 0;
  if (w.measuring && r.engaged && within && open && !inside) { w.runOut += FIXED_DT; w.maxOut = Math.max(w.maxOut, w.runOut); } else w.runOut = 0;
  w.maxOpenRun = Math.max(w.maxIn, w.maxOut); w.openIn = w.maxIn > 0;
  if (w.wasIn && !centreIn(r, seal) && w.mustStayIn) w.leftBox = true;
  if (r.engaged && centreIn(r, seal)) w.wasIn = true;
  // (a) engaged with his centre inside the seal box: every empty strip solid within N s
  if (w.measuring && r.engaged && centreIn(r, seal)) {
    if (w.inSince < 0) w.inSince = w.t;
    if (open) w.worstSealDelay = Math.max(w.worstSealDelay, w.t - w.inSince);
  } else w.inSince = -1;
  // (c) never inside a solid gate / ward of this fort, never out of the level, never killed by the geometry
  const pb = r.p.bounds();
  for (const s of solid) if (s.group === f.id && (s.tag === 'gate' || s.tag === 'ward') && overlaps(pb, s.box)) w.embedded ||= `inside ${s.tag} at t ${w.t.toFixed(2)} s`;
  if (r.p.pos.y < -25) w.outOfLevel = true;
  if (!r.p.alive()) w.died = true;
  w.t += FIXED_DT;
}

/** Hold the player at (x, z) (re-steering if pushed more than `tol`), attacking the boss when in reach, for `secs`. */
function hold(r: Rig, w: Watch, x: number, z: number, secs: number, tol = 0.12) {
  for (let k = 0; k < Math.round(secs / FIXED_DT); k++) {
    const dx = x - r.p.pos.x, dz = z - r.p.pos.z, d = Math.hypot(r.boss.pos.x - r.p.pos.x, r.boss.pos.z - r.p.pos.z);
    const yawBoss = Math.atan2(r.boss.pos.x - r.p.pos.x, r.boss.pos.z - r.p.pos.z);
    if (Math.hypot(dx, dz) > tol) r.sim.step(inp({ yaw: Math.atan2(dx, dz), down: ['forward'] as Action[] }), FIXED_DT);
    else r.sim.step(inp({ yaw: yawBoss, pressed: d < 3 && k % 20 === 0 ? (['attack'] as Action[]) : [] }), FIXED_DT);
    check(r, w);
  }
}

/** (d) step fully in: walk to a point well inside, then time the seal (gate and every ward solid) with him inside. */
function stepIn(r: Rig, w: Watch, x: number, z: number): number {
  w.measuring = false;
  for (let k = 0; k < 240 && Math.hypot(x - r.p.pos.x, z - r.p.pos.z) > 0.6; k++) { r.sim.step(inp({ yaw: Math.atan2(x - r.p.pos.x, z - r.p.pos.z), down: ['forward', 'sprint'] as Action[] }), FIXED_DT); check(r, w); }
  if (!r.engaged) engage(r);
  const f = r.f, boxes: Box3[] = [...(f.gate ? [f.gate] : []), ...(f.wards ?? [])];
  for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
    r.sim.step(emptyInput(), FIXED_DT); check(r, w);
    const solid = r.sim.physics.dynamicSolids();
    if (boxes.every((b) => solid.some((s) => s.box === b))) return k * FIXED_DT;
  }
  return Infinity;
}

function assertRule(r: Rig, w: Watch, sealIn: number, what: string, bound = N) {
  const m = `${what}: longest fight with a side open — centre inside the box ${w.maxIn.toFixed(1)} s, centre outside ${w.maxOut.toFixed(1)} s; worst seal delay with him inside ${w.worstSealDelay.toFixed(1)} s; step-in sealed after ${sealIn.toFixed(1)} s; left the box ${w.leftBox}; ${r.hits} hits taken`;
  console.log(`DOORLINE ${m}`);
  expect(w.embedded, m).toBe('');
  expect(w.outOfLevel, m).toBe(false);
  expect(w.died, m).toBe(false);
  expect(w.leftBox, m).toBe(false);
  expect(w.maxIn, m).toBeLessThanOrEqual(bound);
  expect(w.maxOut, m).toBeLessThanOrEqual(LEASH);
  expect(w.worstSealDelay, m).toBeLessThanOrEqual(bound);
  expect(sealIn, m).toBeLessThanOrEqual(N);
}


const RON = { start: 'at=boss3&skip=2', fort: 3, boss: /Ronin/, inPt: [46, 505] as [number, number] };
const EMP = { start: 'at=boss2&skip=1', fort: 2, boss: /Empress/, inPt: [-20, 232] as [number, number] };
const SHO = { start: 'at=boss4&skip=3', fort: 4, boss: /Shogun/, inPt: [0, 848] as [number, number] };
void GATE_NUDGE_SPEED; void assertRule; void hold; void stepIn; void STAY; void HOLD; void SEEDS;

type How = string;
function input(r: Rig, how: How, k: number, x: number, z: number, inward: number, st: { carried: number; offAt: number }) {
  const out = inward + Math.PI;
  const toLine = Math.atan2(x - r.p.pos.x, z - r.p.pos.z);
  const d = Math.hypot(x - r.p.pos.x, z - r.p.pos.z);
  const back = d > 0.15;
  const ret = (down: string[] = ['forward']) => inp({ yaw: toLine, down: down as Action[] });
  switch (how) {
    case 'stand': return back ? ret() : inp({ yaw: inward });
    case 'hold back': return inp({ yaw: inward, down: ['back'] as Action[] });
    case 'hold back + hop': return inp({ yaw: inward, down: ['back', 'jump'] as Action[], pressed: k % 30 === 0 ? (['jump'] as Action[]) : [] });
    case 'double jump back': return inp({ yaw: inward, down: ['back', 'jump'] as Action[], pressed: k % 50 === 0 || k % 50 === 14 ? (['jump'] as Action[]) : [] });
    case 'air dash back': return inp({ yaw: out, down: ['forward', 'jump'] as Action[], pressed: k % 50 === 0 ? (['jump'] as Action[]) : k % 50 === 10 ? (['dodge'] as Action[]) : [] });
    case 'roll back x20': return back ? inp({ yaw: toLine, down: ['forward'] as Action[], pressed: k % 20 === 0 ? (['dodge'] as Action[]) : [] }) : inp({ yaw: out, pressed: k % 20 === 0 ? (['dodge'] as Action[]) : [] });
    case 'attack spam back': return inp({ yaw: back ? toLine : inward, down: back ? (['forward'] as Action[]) : [], pressed: k % 6 === 0 ? (['attack'] as Action[]) : [] });
    case 'charge attack spam': { const ph = k % 60; return inp({ yaw: back ? toLine : inward, down: [...(back ? ['forward'] : []), ...(ph < 50 ? ['attack'] : [])] as Action[], pressed: ph === 0 ? (['attack'] as Action[]) : [], released: ph === 50 ? (['attack'] as Action[]) : [] }); }
    case 'shuriken spam': return inp({ yaw: back ? toLine : inward, down: back ? (['forward'] as Action[]) : [], pressed: k % 6 === 0 ? (['throw'] as Action[]) : [] });
    case 'jamb kick': return inp({ yaw: inward + Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: k % 24 === 0 ? (['jump'] as Action[]) : [] });
    case 'jamb kick other side': return inp({ yaw: inward - Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: k % 24 === 0 ? (['jump'] as Action[]) : [] });
    case 'slide back onto it': return back ? inp({ yaw: toLine, down: ['forward', 'sprint', ...(d < 2.5 ? ['sneak'] : [])] as Action[], pressed: d < 2.5 && k % 30 === 0 ? (['sneak'] as Action[]) : [] }) : inp({ yaw: inward });
    case 'phase back onto it': return back && d > 1.2 ? inp({ yaw: toLine, down: ['forward'] as Action[], pressed: k % 30 === 0 ? (['ability3'] as Action[]) : [] }) : back ? ret() : inp({ yaw: inward });
    case 'sprint back onto it': return back ? ret(['forward', 'sprint']) : inp({ yaw: inward });
    default: {
      // the rhythm: let it carry him off (no input) until off the line, wait `wait` s, then walk / sprint straight back
      const m = /rhythm wait ([\d.]+)( sprint)?/.exec(how)!;
      const wait = parseFloat(m[1]);
      const onLine = d < 0.15;
      if (st.offAt < 0 && d > 0.6) st.offAt = k;
      if (st.offAt >= 0 && (k - st.offAt) * FIXED_DT >= wait) { if (onLine) st.offAt = -1; return ret(m[2] ? ['forward', 'sprint'] : ['forward']); }
      return inp({ yaw: inward });
    }
  }
}
const ALL_HOWS: How[] = ['stand', 'hold back', 'hold back + hop', 'double jump back', 'air dash back', 'roll back x20', 'attack spam back', 'charge attack spam', 'shuriken spam', 'jamb kick', 'jamb kick other side', 'slide back onto it', 'phase back onto it', 'sprint back onto it', 'rhythm wait 0', 'rhythm wait 0 sprint', 'rhythm wait 0.25', 'rhythm wait 0.5', 'rhythm wait 1', 'rhythm wait 2'];
const SPOTS: { name: string; start: string; fort: number; boss: RegExp; x: number; z: number; y?: number; inward: number }[] = [
  { name: 'Ronin gate', ...RON, x: 41, z: 489.8, inward: 0 },
  { name: 'Ronin nook', ...RON, x: 30.8, z: 501.5, inward: Math.PI / 2 },
  { name: 'Ronin wall top', ...RON, x: 30.3, z: 512, y: 55.2, inward: Math.PI / 2 },
  { name: 'Shogun door', ...SHO, x: 0, z: 836.25, inward: 0 },
  { name: 'Empress lip', ...EMP, x: -30, z: 216.2, inward: 0 },
  { name: 'Empress W wall top (outer half)', ...EMP, x: -36.93, z: 230, y: 33.2, inward: Math.PI / 2 },
];

/** [spot, how] pairs that fail on the pair (e7e8aca7 + this motor), with today's numbers. THE CAUSE (traced, roll back x20 at
 *  the Ronin's gate): each pass crosses the line in 1–2 ticks, so the sole-overlap hold never fills and no nudge fires;
 *  the swing starts while he is inside and clear, and 0.9 s later he has rolled out of the box, so it aborts (2.22 →
 *  3.12 s); it seals only when a swing happens to end with him inside (5.22 s), or never in 9 s. The core's to close. */
const FAILS_ON_PAIR: Record<string, string> = {
  'Ronin gate|roll back x20': 'sealed at 4.72 s, 0 nudges (in/out across the line aborts the swing)',
  'Ronin gate|attack spam back': 'sealed at 3.90 s, 0 nudges',
  'Ronin gate|charge attack spam': 'sealed at 7.67 s, 5 nudge ticks',
  'Ronin nook|roll back x20': 'never sealed in 9 s, engaged, 0 nudges',
  'Ronin wall top|roll back x20': 'never sealed in 9 s, engaged',
  'Ronin wall top|attack spam back': 'never sealed in 9 s, engaged, 12.5 boss HP lost',
  'Ronin wall top|charge attack spam': 'never sealed in 9 s, engaged',
  'Ronin wall top|rhythm wait 0 sprint': 'never sealed in 9 s, engaged, 53 nudge ticks',
  'Ronin wall top|rhythm wait 0.25': 'never sealed in 9 s, engaged',
  'Ronin wall top|rhythm wait 0.5': 'never sealed in 9 s, engaged',
  'Shogun door|roll back x20': 'never sealed in 9 s, engaged, 0 nudges',
};
const SHORT = new Set(['Ronin gate|stand', 'Ronin gate|jamb kick', 'Ronin gate|rhythm wait 0.25', 'Ronin gate|charge attack spam', 'Shogun door|stand', 'Shogun door|rhythm wait 0.25']);
const herBox = !!journeyLevel(1).forts.find((f) => f.id === 2)?.sealInside;
describe(`the door-line battery, journey seed 1 (N = ${N} s)`, () => {
  for (const S of SPOTS) {
    if (S.fort === 2 && !herBox) continue; // her rows need her `sealInside` (rn/empress-combined)
    for (const how of ALL_HOWS) {
      const key = `${S.name}|${how}`;
      if (!LONG && !SHORT.has(key) && !SHORT.has(key + ' ')) continue;
      const known = FAILS_ON_PAIR[key];
      (known ? it.fails : it)(`${S.name} — ${how}${known ? ` [pair: ${known}]` : ''}`, { timeout: 120_000 }, () => {
        const r = rig(1, S.start, S.fort, S.boss); const w = newWatch();
        place(r, S.x, S.z, S.y); engage(r);
        const boss = r.boss as unknown as { hp?: () => number; maxHp?: () => number };
        const hp0 = boss.hp?.() ?? NaN;
        let disengaged = 0, sealedAt = -1, nudgeTicks = 0, lastN = 0, keptAtReset = 0;
        r.sim.events.on('bossDisengaged', (e) => { if (e.fortId === S.fort) { disengaged++; keptAtReset = Math.max(keptAtReset, hp0 - (boss.hp?.() ?? hp0)); } });
        const boxes: Box3[] = [...(r.f.gate ? [r.f.gate] : []), ...(r.f.wards ?? [])];
        const st = { carried: 0, offAt: -1 };
        for (let k = 0; k < Math.round(9 / FIXED_DT) && sealedAt < 0; k++) {
          r.sim.step(input(r, how, k, S.x, S.z, S.inward, st), FIXED_DT); check(r, w);
          const solid = r.sim.physics.dynamicSolids();
          if (boxes.every((b) => solid.some((s) => s.box === b))) sealedAt = (k + 1) * FIXED_DT;
          if (r.nudges > lastN) nudgeTicks++; lastN = r.nudges;
        }
        const letGo = sealedAt < 0 && disengaged > 0 && !r.engaged;
        const m = `${key}: ${sealedAt >= 0 ? `sealed at ${sealedAt.toFixed(2)} s` : letGo ? 'let go' : 'NOT sealed in 9 s, still engaged'}; nudge ticks ${nudgeTicks}; boss HP kept at a reset ${keptAtReset.toFixed(1)}; hits taken ${r.hits}`;
        console.log(`DOORLINE-B ${m}`);
        expect(w.embedded, m).toBe('');
        expect(w.outOfLevel, m).toBe(false);
        expect(sealedAt >= 0 || letGo, m).toBe(true);
        if (sealedAt >= 0) expect(sealedAt, m).toBeLessThanOrEqual(N);
        if (letGo) expect(keptAtReset, m).toBeLessThanOrEqual(1e-6);
      });
    }
  }
});
