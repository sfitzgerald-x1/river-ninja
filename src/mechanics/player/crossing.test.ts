// CharacterView.crossingReady against the contract's own test, played out for real: on every step of a jump the oracle replays
// the run to that step, holds his input, presses the power now or on one of the next six steps, and looks where he lands.
import { describe, expect, it } from 'vitest';
import type { Action, Crossing, InputState, Level, Solid, Zone } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { CROSSING_LEAD_STEPS } from './crossing';
import { createPlayer } from './index';

const TOP = 20, GAP = 14, FACE = 10.7, THICK = 0.3;
const PH: Action = 'ability3';
const crossing: Crossing = {
  id: 7,
  power: 'phase',
  near: box3(-2, TOP - 0.5, -8, 2, TOP + 3, 0),
  landing: box3(-2, TOP - 0.5, GAP, 2, TOP + 3, GAP + 22),
  rise: [{ x: 0, y: TOP, z: -1.2 }, { x: 0, y: TOP + 3.8, z: 8 }],
  step: { from: { x: 0, y: TOP + 3.8, z: 8 }, to: { x: 0, y: TOP + 3.8, z: 14.1 } },
  lipY: TOP,
  curtain: box3(-20, 3, FACE, 20, TOP + 8, FACE + THICK),
};
function level(withCrossing = true): Level {
  const L: Level = makeTestLevel();
  L.solids.length = 0;
  L.spawns.enemies = [];
  const Q = L as unknown as Record<string, unknown>;
  for (const k of ['zones', 'rivers', 'forts', 'decor', 'checkpoints']) Q[k] = [];
  Q.terrain = terrainFromFn(-60, -60, 5, 25, 25, () => 0);
  Q.zones = [
    { id: 1, kind: 'deepWater', box: { ...crossing.curtain! } },
    { id: 2, kind: 'deepWater', box: box3(-20, -1, 0.5, 20, 3, GAP - 0.5) },
  ] as Zone[];
  L.solids.push({ id: 1, box: box3(-2, TOP - 0.5, -29, 2, TOP, 0), material: 'wood' } as Solid, { id: 2, box: box3(-2, -1, GAP, 2, TOP, GAP + 22), material: 'stone' } as Solid);
  if (withCrossing) L.crossings = [crossing];
  return L;
}
/** What he holds and presses on tick k. */
type Script = (k: number) => { down: Action[]; pressed?: Action[]; yaw?: number };
function start(phase = true, withCrossing = true) {
  const kit = createCombatKit();
  if (phase) kit.combat.grantAbility!('phase');
  const sim = new Sim(level(withCrossing)), p = createPlayer({ spawn: { x: 0, y: TOP, z: -14 }, yaw: 0, combat: kit.combat });
  sim.add(p);
  const seen = { back: 0, used: 0 };
  sim.events.on('playerReturned', () => { seen.back++; });
  sim.events.on('abilityUsed', () => { seen.used++; });
  return { sim, p, seen };
}
const input = (s: ReturnType<Script>, pressed = s.pressed ?? []): InputState => scriptedInput(s.down, pressed, [], s.yaw ?? 0);
/** The contract's test after tick n of the script, by brute force. */
function oracle(script: Script, n: number, phase = true): boolean {
  for (let k = 0; k <= CROSSING_LEAD_STEPS; k++) {
    const w = start(phase);
    for (let i = 0; i <= n; i++) w.sim.step(input(script(i)), FIXED_DT);
    const held = script(n);
    for (let i = 0; i < k; i++) w.sim.step(input(held, []), FIXED_DT);
    if (w.p.body.grounded || w.seen.back) return false;
    if (w.p.pos.y < TOP) continue;
    const used = w.seen.used, z0 = w.p.pos.z;
    w.sim.step(input({ ...held, down: [...held.down, PH] }, [PH]), FIXED_DT);
    if (w.seen.used === used) continue;
    const z = w.p.pos.z, c = crossing.curtain!;
    if (Math.max(c.min.z - (z + 0.35), z - 0.35 - c.max.z, 0) < 0.3 - 1e-9 || z0 >= FACE + THICK / 2 || z <= FACE + THICK / 2) continue;
    for (let i = 0; i < 300 && !w.p.body.grounded && !w.seen.back; i++) w.sim.step(input(held, []), FIXED_DT);
    const q = w.p.pos, b = crossing.landing;
    if (!w.seen.back && w.p.body.grounded && q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z && q.y >= b.min.y && q.y <= b.max.y) return true;
  }
  return false;
}
/** Plays a script: the published flag on every tick, and on every tick he is up there from `near`, whether it was his to judge. */
function play(script: Script, ticks: number, phase = true) {
  const w = start(phase), flag: boolean[] = [], air: boolean[] = [];
  let most = 0;
  for (let k = 0; k < ticks && !w.seen.back; k++) {
    w.sim.step(input(script(k)), FIXED_DT);
    const v = w.p.view() as { crossingReady?: number };
    expect([undefined, 7]).toContain(v.crossingReady);
    flag.push(v.crossingReady === 7);
    air.push(!w.p.body.grounded && w.p.pos.y >= TOP && w.p.pos.z > -8 && !w.seen.back);
    most = Math.max(most, w.p.crossing.steps);
  }
  return { flag, air, most };
}
const sprint: Action[] = ['forward', 'sprint'];
/** Runs up, jumps on tick a and again on tick b, the jump held. */
const jumper = (a: number, b: number, keys: Action[], more: (k: number) => Partial<ReturnType<Script>> = () => ({})): Script => (k) => ({
  down: k >= a ? [...keys, 'jump'] : keys,
  pressed: k === a || k === b ? ['jump'] : [],
  ...more(k),
});
/** The tick he is about to leave the deck on, by running the script's keys with no jump. */
function edge(keys: Action[], z: number): number {
  const w = start();
  for (let k = 0; k < 600; k++) { w.sim.step(scriptedInput(keys, [], [], 0), FIXED_DT); if (w.p.pos.z >= z) return k; }
  throw new Error('never reached the edge');
}

describe('crossingReady is the contract test, step for step', () => {
  const s = edge(sprint, -1.2), r = edge(['forward'], -0.9);
  const cases: [string, Script, boolean][] = [
    ['a sprint, two jumps', jumper(s, s + 24, sprint), true],
    ['a run, two jumps', jumper(r, r + 24, ['forward']), true],
    ['a late second jump', jumper(s, s + 34, sprint), true],
    ['one jump and the air dash', jumper(s, -1, sprint, (k) => (k === s + 16 ? { pressed: ['dodge'] } : {})), true],
    ['turning the camera all through it', jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.15 * Math.sin((k - s) / 6) } : {})), true],
    ['aimed past the landing', jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.6 } : {})), false],
  ];
  for (const [name, script, flares] of cases)
    it(name, () => {
      const got = play(script, 260);
      const on = got.air.map((a, k) => (a ? k : -1)).filter((k) => k >= 0);
      expect(on.length).toBeGreaterThan(20);
      const want = got.flag.map((_, k) => got.air[k] && oracle(script, k));
      expect(got.flag.map((f, k) => (f ? k : -1)).filter((k) => k >= 0)).toEqual(want.map((f, k) => (f ? k : -1)).filter((k) => k >= 0));
      expect(got.flag.some(Boolean)).toBe(flares);
      console.log(`CROSS ${name}: flares on ${got.flag.filter(Boolean).length} ticks, most motor steps in one forecast ${got.most}`);
    }, 240_000);
  it('it leads the first press that works by 0.1 s, and following it at 0.15 to 0.45 s lands him', () => {
    const script = jumper(s, s + 24, sprint), first = play(script, 260).flag.indexOf(true);
    for (const after of [9, 15, 21, 27]) {
      const w = start();
      for (let k = 0; k < 400 && !w.seen.back; k++) {
        const i = script(k), now = k === first + after;
        w.sim.step(input(now ? { ...i, down: [...i.down, PH] } : i, now ? [PH] : i.pressed), FIXED_DT);
        if (k > first + after && w.p.body.grounded) break;
      }
      expect(w.seen.back, `${after} ticks after the flare`).toBe(0);
      expect(w.p.pos.z).toBeGreaterThan(GAP - 0.35);
    }
    const w = start(); // (pressed on the flare itself, still 0.1 s early: the step does not carry him over)
    for (let k = 0; k < 400 && !w.seen.back; k++) { const i = script(k), now = k === first + 1; w.sim.step(input(now ? { ...i, down: [...i.down, PH] } : i, now ? [PH] : i.pressed), FIXED_DT); if (k > first + 1 && w.p.body.grounded) break; }
    expect(w.seen.back).toBe(1);
  });
  it('never without the power, on the ground, with the stick let go, or on a jump that was not launched from `near`', () => {
    const script = jumper(s, s + 24, sprint);
    expect(play(script, 260, false).flag.some(Boolean)).toBe(false);
    const g = play((k) => ({ down: k < s - 12 ? sprint : [] }), 200);
    expect(g.flag.some(Boolean)).toBe(false);
    const idle = play((k) => (k < s + 5 ? script(k) : { down: ['jump'], pressed: k === s + 24 ? ['jump'] : [] }), 260);
    expect(idle.flag.slice(s + 5).some(Boolean)).toBe(false);
    const w = start(); // (dropped into the same flight from elsewhere)
    w.sim.step(scriptedInput([], [], [], 0), FIXED_DT);
    let on = 0;
    Object.assign(w.p.body.pos, { x: 0, y: TOP + 3.5, z: 6 });
    Object.assign(w.p.body.vel, { x: 0, y: 2, z: 12.5 });
    w.p.body.grounded = false;
    for (let k = 0; k < 40; k++) { w.sim.step(scriptedInput(sprint, [], [], 0), FIXED_DT); if ('crossingReady' in w.p.view()) on++; }
    expect(on).toBe(0);
  });
  it('in the middle of an air swipe it is dark, and it never flares where the press would not carry him', () => {
    const script = jumper(s, s + 24, sprint, (k) => (k === s + 30 ? { pressed: ['attack'] } : {}));
    const got = play(script, 260);
    for (let k = 0; k < got.flag.length; k++) if (got.flag[k]) expect(oracle(script, k), `tick ${k}`).toBe(true);
    expect(got.flag[s + 32]).toBe(false);
  }, 240_000);
  it('the forecast changes nothing: the same jump with and without the crossing is the same, tick for tick', () => {
    const script = jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.1 * Math.sin((k - s) / 5) } : {}));
    const run = (c: boolean) => { const w = start(true, c), out: number[] = []; for (let k = 0; k < 260; k++) { w.sim.step(input(script(k)), FIXED_DT); const v = w.p.view(); out.push(v.pos.x, v.pos.y, v.pos.z, v.vel.x, v.vel.y, v.vel.z, v.animTime); } return { out, has: 'crossingReady' in w.p.view() }; };
    const a = run(true), b = run(false);
    expect(a.out).toEqual(b.out);
    expect(b.has).toBe(false);
  });
  it('what it costs: the jump with the camera turning, against the same jump without the crossing', () => {
    const script = jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.15 * Math.sin((k - s) / 6) } : {}));
    const cost = (c: boolean) => { const worst = new Map<number, number>(); for (let n = 0; n < 12; n++) { const w = start(true, c); for (let k = 0; k < s + 70 && !w.seen.back; k++) { const i = input(script(k)), t = performance.now(); w.sim.step(i, FIXED_DT); const d = performance.now() - t; if (n > 1) worst.set(k, Math.min(worst.get(k) ?? Infinity, d)); } } const v = [...worst].filter(([k]) => k > s).map(([, d]) => d); return { most: Math.max(...v), mean: v.reduce((p, q) => p + q, 0) / v.length }; };
    const a = cost(true), b = cost(false);
    console.log(`CROSS cost in the air per step: with the forecast worst ${a.most.toFixed(3)} ms, mean ${a.mean.toFixed(3)}; without ${b.most.toFixed(3)} / ${b.mean.toFixed(3)} ms`);
    expect(a.most).toBeLessThan(8);
  });
});
