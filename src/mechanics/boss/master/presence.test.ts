// SHOGUN-PRESENCE — TIP INVARIANCE (the Lead's ruling): at 1.25× his reach grows by REACH_DELTA, and every stand-off
// tied to it moves by the same amount, so the blade's far edge lands where it lands at 1.0× RELATIVE TO THE PLAYER, and
// the player's answers keep their windows. With the real player and kit, for each attack: the distance from the
// player's position at the tell's first frame to the blade's far edge at the hit; and the ROLL WINDOWS (contiguous
// frames of the tell in which starting a roll back / left / right / through him avoids the hit). The 1.0× values were
// measured with this same file on `rn/boss` (MASTER_AI.chainRange 3.0 → delta 0) and are pinned below.
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI, MR } from './master';
import { at, engage, MASTER_ID, setupReal } from './testkit';

const DELTA = MASTER_AI.chainRange - 3.0; // his reach delta (0 at 1.0×)
type Priv = { debugStartAttack(k: string, c: unknown): boolean; debugSetPhase?(c: unknown, ph: number): void };
type W = ReturnType<typeof setupReal>;
type Sw = { pos: { x: number; z: number }; dir: { x: number; z: number }; radius: number; comboIndex: number; time: number };
const swipes = (w: W): Sw[] => w.events('swipe', (p) => p.ownerId === MASTER_ID).map((e) => ({ ...(e.p as unknown as Sw), time: e.time }));
/** How far the blade's far edge reaches PAST the player along the cut's line (signed: < 0 = it stops short of him). */
const edgeDist = (s: Sw, P: { x: number; z: number }) => (s.pos.x + s.dir.x * s.radius - P.x) * s.dir.x + (s.pos.z + s.dir.z * s.radius - P.z) * s.dir.z;

/** A scenario: the player at `dist` m in front of him (+ the delta), the attack forced, roll inputs at a frame offset. */
interface Scenario {
  name: string;
  dist: number;
  attack: string;
  phase?: number;
  tell: number;
  /** which of his swipes is the hit measured (comboIndex) */
  combo: number;
}
const SCENARIOS: Scenario[] = [
  { name: 'chain cut 1', dist: 2.4, attack: 'chain', tell: M.chain.telegraph, combo: 0 },
  { name: 'chain cut 2', dist: 2.4, attack: 'chain', tell: M.chain.telegraph + M.chain.gaps[0], combo: 1 },
  { name: 'chain cut 3', dist: 2.4, attack: 'chain', tell: M.chain.telegraph + M.chain.gaps[0] + M.chain.gaps[1], combo: 2 },
  { name: 'counter', dist: 2.3, attack: 'counter', tell: M.counter.sidestep + M.counter.telegraph, combo: 0 },
  { name: 'shadow-step strike', dist: 6, attack: 'step', phase: 3, tell: 0, combo: 0 },
];
function start(sc: Scenario): { w: W; P: { x: number; z: number }; t0: number } {
  const w = setupReal(at(0, 0, 6 - (sc.dist + DELTA)));
  w.run(0.05);
  engage(w);
  if (sc.phase) (w.master as unknown as Priv).debugSetPhase?.(w.ctx(), sc.phase);
  (w.master as unknown as { echoesOn: boolean }).echoesOn = false; // (the plain shadow step: its geometry, not P3's echoes)
  const P = { x: w.player.pos.x, z: w.player.pos.z };
  const t0 = w.sim.time;
  expect((w.master as unknown as Priv).debugStartAttack(sc.attack, w.ctx())).not.toBe(false);
  return { w, P, t0 };
}
function tipOf(sc: Scenario): number {
  const { w, P, t0 } = start(sc);
  w.run(2.5);
  const s = swipes(w).filter((q) => q.time >= t0 && q.comboIndex === sc.combo)[0];
  expect(s).toBeDefined();
  expect(s.radius).toBeCloseTo(M.chain.range, 6); // (X5) every cut's reach is main's — no view or event publishes another
  return edgeDist(s, P);
}
function rollWindow(sc: Scenario, dirn: 'back' | 'left' | 'right' | 'forward'): number {
  // the hit frame of an undisturbed run (frames after the tell starts)
  const ref = start(sc);
  ref.w.run(2.5);
  const s0 = swipes(ref.w).filter((q) => q.time >= ref.t0 && q.comboIndex === sc.combo)[0];
  const hitFrame = Math.round((s0.time - ref.t0) / FIXED_DT);
  const ok: number[] = [];
  for (let k = 0; k <= 40; k++) {
    const { w, t0 } = start(sc);
    let i = 0;
    const input = (): InputState => (i++ === hitFrame - k ? scriptedInput([dirn], ['dodge']) : emptyInput());
    for (let f = 0; f < hitFrame + 20; f++) w.step(input());
    const s = swipes(w).filter((q) => q.time >= t0 && q.comboIndex === sc.combo)[0];
    const hit = !!s && w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id).some((e) => Math.abs(e.time - s.time) < 1e-6);
    if (!hit) ok.push(k);
  }
  let best = 0;
  let run = 0;
  for (let k = 0; k <= 40; k++) {
    run = ok.includes(k) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** The RUSH (no swipe event): the player 8 m in front; frames (from its tell's first frame) in which starting a roll in
 *  `dirn` avoids its hit, longest contiguous run. */
function rushWindow(dirn: 'back' | 'left' | 'right'): number {
  const sc: Scenario = { name: 'rush', dist: 8 - DELTA, attack: 'rush', tell: M.rush.telegraph, combo: 0 };
  const hitAt = (w: W, t0: number) => w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id).find((e) => e.time >= t0)?.time;
  const ref = start(sc);
  ref.w.run(2);
  const h0 = hitAt(ref.w, ref.t0);
  expect(h0).toBeDefined();
  const hitFrame = Math.round((h0! - ref.t0) / FIXED_DT);
  const ok: number[] = [];
  for (let k = 0; k <= 50; k++) {
    const { w, t0 } = start(sc);
    let i = 0;
    for (let f = 0; f < hitFrame + 30; f++) w.step(i++ === hitFrame - k ? scriptedInput([dirn], ['dodge']) : emptyInput());
    if (hitAt(w, t0) === undefined) ok.push(k);
  }
  let best = 0;
  let run = 0;
  for (let k = 0; k <= 50; k++) {
    run = ok.includes(k) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

// the 1.0× values (rn/boss, this file) — tip distance in m, roll windows in frames
const BASE_TIP: Record<string, number> = { 'chain cut 1': 1.746, 'chain cut 2': 2.334, 'chain cut 3': 2.34, counter: -0.12, 'shadow-step strike': 0.869 }; // (signed: how far past the player)
const BASE_ROLL: Record<string, number> = { 'chain cut 1 / back': 28, 'chain cut 1 / left': 17, 'chain cut 1 / right': 17, 'chain cut 1 / forward': 28, 'counter / back': 35, 'shadow-step strike / forward (away)': 39, 'rush / back': 19, 'rush / left': 43, 'rush / right': 43 };
// RESTATED for THE SLICE (MASTER_AI.rushCut, the Lead's ruling with B): the rush no longer cuts while he runs — it cuts at
// his stop, and a body the old point-first capsule touched while rolling is spared — so its roll windows are the cut's,
// all WIDER than main's point-first rush (was back 13, left 32, right 32 frames): a roll on the launch still beats it, and
// so does a later one
// the one window that is not kept: a roll TOWARD / through him out of the shadow step meets his 0.11 m wider body sooner
// (the body is multiplicative by the Lead's ruling) — 24 frames at 1.0×, 21 at 1.25×
const TOWARD_MIN = 22; // (X5: within 2 frames of main's 24)

// X2 (the Lead's ruling): only his BODY is 1.25×; every cut's REACH and every stand-off is main's, centre to centre
// (DELTA = 0). So every tip lands where main's does relative to the player (± 5 cm) — the chain's cuts less his contact
// growth, since its close-in ends at body contact — every swipe's radius is main's, and
// every roll window is main's ± 2 frames. (The bisection: this fight's dodge margin is ~0.1 m of blade reach from his centre.)
describe('SHOGUN-PRESENCE X2: body 1.25×, every distance main\'s (1.25× against 1.0×)', () => {
  it('the blade lands where main\'s does relative to the player (± 5 cm), every swipe radius is main\'s, the roll windows are kept (± 2 frames)', () => {
    const tips: Record<string, number> = {};
    for (const sc of SCENARIOS) tips[sc.name] = tipOf(sc);
    const rolls: Record<string, number> = {};
    for (const d of ['back', 'left', 'right', 'forward'] as const) rolls[`chain cut 1 / ${d}`] = rollWindow(SCENARIOS[0], d);
    rolls['counter / back'] = rollWindow(SCENARIOS[3], 'back');
    // (the shadow step opens BEHIND the player: 'back' rolls toward / through him, 'forward' rolls away)
    rolls['shadow-step strike / back (toward him)'] = rollWindow(SCENARIOS[4], 'back');
    rolls['shadow-step strike / forward (away)'] = rollWindow(SCENARIOS[4], 'forward');
    for (const d of ['back', 'left', 'right'] as const) rolls[`rush / ${d}`] = rushWindow(d);
    console.log(`[presence] delta ${DELTA.toFixed(3)} · TIP ${JSON.stringify(Object.fromEntries(Object.entries(tips).map(([k, v]) => [k, +v.toFixed(3)])))} · ROLL ${JSON.stringify(rolls)}`);
    // the chain's close-in ends at body CONTACT, which his bigger body moves out by his radius growth: its three cuts stop
    // that much shorter of a player standing at contact; the counter and the shadow-step strike land where main's do
    const CONTACT_GROWTH = MR - M.radius;
    for (const [k, v] of Object.entries(BASE_TIP)) expect(Math.abs(tips[k] - (v - DELTA - (k.startsWith('chain') ? CONTACT_GROWTH : 0)))).toBeLessThanOrEqual(0.05);
    for (const [k, v] of Object.entries(BASE_ROLL)) expect(Math.abs(rolls[k] - v)).toBeLessThanOrEqual(2);
    expect(rolls['shadow-step strike / back (toward him)']).toBeGreaterThanOrEqual(TOWARD_MIN);
  });
});

describe('SHOGUN-PRESENCE: his size in the view', () => {
  it('publishes height 2.5 and his scaled body radius 0.5625 (= his bounds), not the legacy BODY_SIZE.shogun', () => {
    const w = setupReal(at(0, 0, -3));
    w.run(0.05);
    const v = w.master.view();
    const b = w.master.bounds();
    expect(v.height).toBeCloseTo(2.5, 9);
    expect(v.radius).toBeCloseTo(0.5625, 9);
    expect(v.radius).toBeCloseTo((b.max.x - b.min.x) / 2, 9);
    expect(v.height).toBeCloseTo(b.max.y - b.min.y, 9);
  });
});
