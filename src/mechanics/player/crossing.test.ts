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
import { CROSSING_LEAD_STEPS, CROSSING_STEP_BUDGET } from './crossing';
import { createPlayer } from './index';

const TOP = 20, FACE = 10.7, THICK = 0.3;
const PH: Action = 'ability3';
/** gap: to the far side. lip: its floor above the deck. sheet: the curtain across x (null: none). wall: a sheer wall beside the way over. */
interface Shape { gap: number; lip: number; sheet: [number, number] | null; wall?: boolean }
const PLAIN: Shape = { gap: 14, lip: 0, sheet: [-20, 20] };
const crossingOf = (q: Shape): Crossing => ({
  id: 7,
  power: 'phase',
  near: box3(-2, TOP - 0.5, -8, 2, TOP + 3, 0),
  landing: box3(-2, TOP + q.lip - 0.5, q.gap, 2, TOP + q.lip + 3, q.gap + 22),
  rise: [{ x: 0, y: TOP, z: -1.2 }, { x: 0, y: TOP + 3.8, z: q.gap - 6 }],
  step: { from: { x: 0, y: TOP + 3.8, z: q.gap - 6 }, to: { x: 0, y: TOP + 3.8, z: q.gap + 0.1 } },
  lipY: TOP + q.lip,
  ...(q.sheet ? { curtain: box3(q.sheet[0], 3, FACE, q.sheet[1], TOP + 8, FACE + THICK) } : {}),
});
function level(withCrossing = true, q = PLAIN): Level {
  const L: Level = makeTestLevel(), c = crossingOf(q);
  L.solids.length = 0;
  L.spawns.enemies = [];
  const Q = L as unknown as Record<string, unknown>;
  for (const k of ['zones', 'rivers', 'forts', 'decor', 'checkpoints']) Q[k] = [];
  Q.terrain = terrainFromFn(-60, -60, 5, 25, 25, () => 0);
  Q.zones = [
    ...(c.curtain ? [{ id: 1, kind: 'deepWater', box: { ...c.curtain } }] : []),
    { id: 2, kind: 'deepWater', box: box3(-20, -1, 0.5, 20, 3, q.gap - 0.5) },
  ] as Zone[];
  L.solids.push({ id: 1, box: box3(-2, TOP - 0.5, -29, 2, TOP, 0), material: 'wood' } as Solid, { id: 2, box: box3(-2, -1, q.gap, 2, TOP + q.lip, q.gap + 22), material: 'stone' } as Solid);
  if (q.wall) L.solids.push({ id: 3, box: box3(1.2, 0, 2, 2, TOP + 12, q.gap + 6), material: 'stone' } as Solid);
  if (withCrossing) L.crossings = [c];
  return L;
}
/** What he holds and presses on tick k. */
type Script = (k: number) => { down: Action[]; pressed?: Action[]; yaw?: number };
function start(phase = true, withCrossing = true, q = PLAIN) {
  const kit = createCombatKit();
  if (phase) kit.combat.grantAbility!('phase');
  const sim = new Sim(level(withCrossing, q)), p = createPlayer({ spawn: { x: 0, y: TOP, z: -14 }, yaw: 0, combat: kit.combat });
  sim.add(p);
  const seen = { back: 0, used: 0 };
  sim.events.on('playerReturned', () => { seen.back++; });
  sim.events.on('abilityUsed', () => { seen.used++; });
  return { sim, p, seen, kit };
}
const input = (s: ReturnType<Script>, pressed = s.pressed ?? []): InputState => scriptedInput(s.down, pressed, [], s.yaw ?? 0);
/** Is an attack, a throw or a cast of his running? */
const busy = (w: ReturnType<typeof start>): boolean => { const c = w.kit.combat as unknown as { action: unknown; casting: unknown; throwing: unknown }; return !!(c.action || c.casting || c.throwing); };
/** Did body `a` (feet at a) moved straight to `b` go through the sheet itself? (its box against the sheet's, sampled every 5 mm) */
const through = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, c: NonNullable<Crossing['curtain']>): boolean => {
  for (let i = 0; i <= 1300; i++) { const f = i / 1300, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f; if (x + 0.35 > c.min.x && x - 0.35 < c.max.x && z + 0.35 > c.min.z && z - 0.35 < c.max.z && y + 1.7 > c.min.y && y < c.max.y) return true; }
  return false;
};
/** The contract's test after tick n of the script, by brute force (but for "absent while he attacks"). `seen`: the modes of the flight that worked. */
function oracle(script: Script, n: number, phase = true, q = PLAIN, seen?: Set<string>, from = 0): boolean {
  const C = crossingOf(q);
  for (let k = from; k <= CROSSING_LEAD_STEPS; k++) {
    const w = start(phase, true, q);
    for (let i = 0; i <= n; i++) w.sim.step(input(script(i)), FIXED_DT);
    const held = script(n);
    for (let i = 0; i < k; i++) w.sim.step(input(held, []), FIXED_DT);
    if (w.p.body.grounded || w.seen.back) return false;
    if (w.p.pos.y < C.lipY) continue;
    const used = w.seen.used, at = { ...w.p.pos }, modes = new Set<string>();
    w.sim.step(input({ ...held, down: [...held.down, PH] }, [PH]), FIXED_DT);
    if (w.seen.used === used) continue;
    const to = { ...w.p.body.phasedTo }, c = C.curtain; // (where the power's step itself ended; the rest of the tick is his own movement)
    expect(Math.abs(to.y - at.y), 'the step is level').toBeLessThan(1e-9);
    expect(Math.hypot(to.x - at.x, to.z - at.z)).toBeLessThanOrEqual(6 + 1e-6);
    if (c && (Math.hypot(Math.max(c.min.x - (to.x + 0.35), to.x - 0.35 - c.max.x, 0), Math.max(c.min.z - (to.z + 0.35), to.z - 0.35 - c.max.z, 0)) < 0.3 - 1e-9 || at.z >= FACE + THICK / 2 || to.z <= FACE + THICK / 2 || !through(at, to, c))) continue;
    for (let i = 0; i < 300 && !w.p.body.grounded && !w.seen.back; i++) { w.sim.step(input(held, []), FIXED_DT); modes.add(w.p.body.mode); }
    const e = w.p.pos, b = C.landing;
    if (!w.seen.back && w.p.body.grounded && e.x >= b.min.x && e.x <= b.max.x && e.z >= b.min.z && e.z <= b.max.z && e.y >= b.min.y && e.y <= b.max.y) { for (const m of modes) seen?.add(m); return true; }
  }
  return false;
}
/** Plays a script: the published flag on every tick, and on every tick he is up there from `near`, whether it was his to judge. */
function play(script: Script, ticks: number, phase = true, q = PLAIN) {
  const w = start(phase, true, q), flag: boolean[] = [], air: boolean[] = [], y: number[] = [], attacking: boolean[] = [];
  let most = 0;
  for (let k = 0; k < ticks && !w.seen.back; k++) {
    w.sim.step(input(script(k)), FIXED_DT);
    const v = w.p.view() as { crossingReady?: number };
    expect([undefined, 7]).toContain(v.crossingReady);
    flag.push(v.crossingReady === 7);
    air.push(!w.p.body.grounded && w.p.pos.z > -8 && !w.seen.back);
    y.push(w.p.pos.y);
    attacking.push(busy(w));
    most = Math.max(most, w.p.crossing.steps);
  }
  return { flag, air, most, y, attacking };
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
  const EASY: Shape = { gap: 9, lip: 0, sheet: null };
  const straight = jumper(s, s + 24, sprint);
  /** name, script, does it flare at all (null: not asked), the crossing's shape, a mode the flights that work go through */
  const cases: [string, Script, boolean | null, Shape?, string?][] = [
    ['a sprint, two jumps', straight, true],
    ['a run, two jumps', jumper(r, r + 24, ['forward']), true],
    ['a late second jump', jumper(s, s + 34, sprint), true],
    ['one jump and the air dash', jumper(s, -1, sprint, (k) => (k === s + 16 ? { pressed: ['dodge'] } : {})), true],
    ['turning the camera all through it', jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.15 * Math.sin((k - s) / 6) } : {})), true],
    ['aimed past the landing', jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.6 } : {})), false],
    ['aimed a little past it, then turned back', jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: k < s + 34 ? 0.3 : -0.35 } : {})), null],
    ['a far side 2 m up, still below its lip', jumper(s, s + 24, sprint), true, { gap: 9, lip: 2, sheet: null }],
    ['a sheet that is not in his way', straight, false, { gap: 14, lip: 0, sheet: [3, 20] }],
    ['a sheet he passes the end of', straight, null, { gap: 14, lip: 0, sheet: [0.2, 20] }],
    ['a slow fall onto it, one jump at a run', jumper(r, -1, ['forward']), true, EASY],
    ['a wall run carries him the rest of the way', jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.12 } : {})), true, { gap: 19, lip: 0, sheet: null, wall: true }, 'wallRun'],
    ['the edge caught on the way down', jumper(r, r + 20, ['forward']), true, { gap: 15, lip: 0, sheet: null }, 'ledgeHang'],
  ];
  for (const [name, script, flares, q, mode] of cases)
    it(name, () => {
      const got = play(script, 260, true, q);
      const on = got.air.map((a, k) => (a ? k : -1)).filter((k) => k >= 0), modes = new Set<string>();
      expect(on.length).toBeGreaterThan(20);
      const want = got.flag.map((_, k) => got.air[k] && oracle(script, k, true, q, modes));
      const list = (v: boolean[]) => v.map((f, k) => (f ? k : -1)).filter((k) => k >= 0), late = list(want.map((f, k) => f && !got.flag[k]));
      console.log(`CROSS ${name}: flares on ${list(got.flag).length} ticks of ${list(want).length}${late.length ? ` (dark on ${late.join(', ')})` : ''}, first ${got.flag.indexOf(true)}, lowest ${Math.min(...list(got.flag).map((k) => got.y[k] - TOP)).toFixed(2)} over the deck, most motor steps in one forecast ${got.most}; flights that work: ${[...modes].join(' ')}`);
      expect(list(got.flag.map((f, k) => f && !want[k])), 'never where no press would carry him').toEqual([]);
      expect(late, 'and on every tick one would').toEqual([]);
      if (flares !== null) expect(got.flag.some(Boolean)).toBe(flares);
      expect(got.most, 'motor steps in one forecast').toBeLessThan(CROSSING_STEP_BUDGET + 250);
      if (q?.lip) expect(got.flag.some((f, k) => f && got.y[k] < TOP + q.lip), 'it flares below the lip, before he clears it').toBe(true);
      if (mode) expect([...modes]).toContain(mode);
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
      expect(w.p.pos.z).toBeGreaterThan(PLAIN.gap - 0.35);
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
  it('the marker is taken at the take-off, and gone once he is put anywhere: a respawn or a return into the same flight never flares', () => {
    const fly = (put: boolean) => {
      const w = start();
      for (let k = 0; k <= s + 3; k++) w.sim.step(input(straight(k)), FIXED_DT);
      expect(w.p.body.grounded).toBe(false);
      if (put) w.p.respawn({ x: 0, y: TOP + 3.5, z: 4 }, w.sim.context(input({ down: sprint }), FIXED_DT));
      Object.assign(w.p.body.pos, { x: 0, y: TOP + 3.5, z: 4 });
      Object.assign(w.p.body.vel, { x: 0, y: 2, z: 12.5 });
      let on = 0;
      for (let k = 0; k < 40 && !w.p.body.grounded && !w.seen.back; k++) { w.sim.step(scriptedInput(sprint, [], [], 0), FIXED_DT); if ('crossingReady' in w.p.view()) on++; }
      return on;
    };
    expect(fly(false), 'the flight he took off on').toBeGreaterThan(5);
    expect(fly(true), 'put there by a respawn').toBe(0);
  });
  it('a forecast that ran out of its budget leaves nothing behind: the next one, under a new aim, begins at the immediate press', () => {
    const open = play(straight, 260).flag, lastOn = open.lastIndexOf(true);
    let only0 = 0;
    for (let t = lastOn - 5; t <= lastOn; t++) { // (the end of the window: the later presses no longer work)
      const script = jumper(s, s + 24, sprint, (k) => ({ yaw: k === t - 1 ? 0.6 : 0 })), w = start(); // (one frame aimed past the landing, then back)
      w.p.crossing.budget = 1; // (spent by the immediate press's trial alone)
      for (let k = 0; k < t; k++) w.sim.step(input(script(k)), FIXED_DT);
      expect(w.p.crossing.ranOut, `tick ${t - 1} ran out`).toBe(true);
      w.sim.step(input(script(t)), FIXED_DT);
      const want = oracle(script, t);
      expect('crossingReady' in w.p.view(), `tick ${t}, turned back`).toBe(want);
      if (want && !oracle(script, t, true, PLAIN, undefined, 1)) only0++;
    }
    expect(only0, 'ticks on which only the immediate press works').toBeGreaterThan(0);
  }, 240_000);
  it('put anywhere, or dead: the light is gone from his view at once, before his next step', () => {
    const lit = () => { const w = start(); for (let k = 0; k < 260; k++) { w.sim.step(input(straight(k)), FIXED_DT); if ('crossingReady' in w.p.view()) return w; } throw new Error('never lit'); };
    const ctx = (w: ReturnType<typeof start>) => w.sim.context(input({ down: sprint }), FIXED_DT);
    const a = lit(); a.p.respawn({ x: 0, y: TOP, z: -14 }, ctx(a)); expect('crossingReady' in a.p.view(), 'respawn').toBe(false);
    const b = lit(); b.p.teleport({ x: 0, y: TOP + 2, z: 5 }, ctx(b)); expect('crossingReady' in b.p.view(), 'teleport').toBe(false);
    const c = lit(); (c.p as unknown as { health: { hp: number } }).health.hp = 1;
    c.p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage: 5, knockback: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: TOP + 3, z: 9 } } as never, ctx(c));
    expect(c.p.alive()).toBe(false); expect('crossingReady' in c.p.view(), 'death').toBe(false);
  });
  it('dark while an attack runs, though a press after it would carry him; and the contract test again on every other tick', () => {
    const first = play(straight, 260).flag.indexOf(true);
    let shown = 0, lit = 0;
    for (const at of [first - 12, first - 4, first + 2]) {
      const script = jumper(s, s + 24, sprint, (k) => (k === at ? { pressed: ['attack'] } : {})), got = play(script, 260);
      expect(got.attacking.some(Boolean)).toBe(true);
      for (let k = 0; k < got.flag.length; k++) {
        if (!got.air[k]) continue;
        const works = oracle(script, k);
        if (got.attacking[k]) { expect(got.flag[k], `swipe at ${at}, tick ${k}, attacking`).toBe(false); if (works) shown++; } else { expect(got.flag[k], `swipe at ${at}, tick ${k}`).toBe(works); if (works) lit++; }
      }
    }
    console.log(`CROSS attacking: dark on ${shown} ticks where a press after the swipe would work, lit on ${lit} others`);
    expect(shown, 'ticks the exception is about').toBeGreaterThan(0);
    expect(lit).toBeGreaterThan(0);
  }, 240_000);
  it('the forecast changes nothing: the same jump with and without the crossing is the same, tick for tick', () => {
    const script = jumper(s, s + 24, sprint, (k) => (k > s ? { yaw: 0.1 * Math.sin((k - s) / 5) } : {}));
    const run = (c: boolean) => { const w = start(true, c), out: number[] = []; for (let k = 0; k < 260; k++) { w.sim.step(input(script(k)), FIXED_DT); const v = w.p.view(); out.push(v.pos.x, v.pos.y, v.pos.z, v.vel.x, v.vel.y, v.vel.z, v.animTime); } return { out, has: 'crossingReady' in w.p.view() }; };
    const a = run(true), b = run(false);
    expect(a.out).toEqual(b.out);
    expect(b.has).toBe(false);
  });
  it('what it costs, step by step: the jump with the camera turning, a clean one, and one aimed past the landing', () => {
    const flat = (): number => 0;
    for (const [name, yaw, q, dj] of [['camera turning', (k: number) => 0.15 * Math.sin((k - s) / 6), PLAIN, 24], ['clean', flat, PLAIN, 24], ['aimed past the landing', () => 0.6, PLAIN, 24], ['turned away and back', (k: number) => (k < s + 34 ? 0.3 : -0.35), PLAIN, 24], ['along a wall', () => 0.12, { gap: 19, lip: 0, sheet: null, wall: true }, 24], ['short of the edge', flat, { gap: 17, lip: 0, sheet: null }, 20]] as [string, (k: number) => number, Shape, number][]) {
    const script = jumper(s, s + dj, sprint, (k) => (k > s ? { yaw: yaw(k) } : {}));
    let steps = 0;
    const cost = (c: boolean) => { const worst = new Map<number, number>(); for (let n = 0; n < 12; n++) { const w = start(true, c, q); for (let k = 0; k < s + 110 && !w.seen.back; k++) { const i = input(script(k)), t = performance.now(); w.sim.step(i, FIXED_DT); const d = performance.now() - t; steps = Math.max(steps, w.p.crossing.steps); if (n > 1) worst.set(k, Math.min(worst.get(k) ?? Infinity, d)); } } const v = [...worst].filter(([k]) => k > s).map(([, d]) => d); return { most: Math.max(...v), mean: v.reduce((p, q) => p + q, 0) / v.length }; };
    const a = cost(true), b = cost(false);
    console.log(`CROSS cost in the air per step, ${name}: with the forecast worst ${a.most.toFixed(3)} ms, mean ${a.mean.toFixed(3)} (up to ${steps} motor steps); without ${b.most.toFixed(3)} / ${b.mean.toFixed(3)} ms`);
    }
  });
});
