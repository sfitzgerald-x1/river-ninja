// DENSE GROWTH: a 'thicket' zone flagged `dense` (thick bamboo, choked trees) hides him as any thicket does, and slows him. He is eased down to 4.7 m/s inside it (walk 2.6, sneak 2.0), on the ground and in the air below the
// growth's top; nothing he does moves him along faster than the run while it lasts, timings and protection whole. The bar over a
// 60 m strip: 4.7 m/s for any moves without Phase, 5.6 with it (its one exception: 3.3 m, once every 4 s). LONG=1: ten times the tries.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { MOVE } from '../shared/tuning';
import { DENSE_FULL_DEPTH, denseSpeed } from '../shared/growth';
import { TrainingDummy } from '../shared/testing/stubs';
import { createPlayer, type Player } from './index';
import { DENSE_MODES } from './motor';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const CAP = MOVE.dense.run;
const STRIP = 60;
const PHASED = 5.6;
const HEIGHT = 6;
/** The clock starts this far in: the sprint he brings in has gone, so a time is his speed IN the growth. */
const LEAD = 14;
function world(kind: 'dense' | 'thicket' | null, phase = false, edit: (L: Level) => void = () => {}): { sim: Sim; p: Player } {
  const L = makeTestLevel();
  L.solids.length = 0;
  L.spawns.enemies = [];
  const loose = L as unknown as Record<string, unknown>;
  for (const k of ['rivers', 'forts', 'checkpoints']) if (Array.isArray(loose[k])) loose[k] = [];
  L.terrain = terrainFromFn(-30, -40, 2, 31, 101, () => 0);
  L.zones = kind ? [{ id: 1, kind: 'thicket' as const, box: box3(-20, -1, 0, 20, HEIGHT, LEAD + STRIP + 8), ...(kind === 'dense' ? { dense: true } : {}) }] : [];
  edit(L);
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { x: 0, y: 0, z: -12 }, yaw: 0, combat: phase ? phaseKit() : createCombatKit().combat });
  sim.add(p);
  return { sim, p };
}
const speed = (p: Player) => Math.hypot(p.vel.x, p.vel.z);
const put = (w: ReturnType<typeof world>, z: number) => { w.p.respawn({ x: 0, y: 0, z }, w.sim.context(emptyInput(), FIXED_DT)); (w.p.body as unknown as { yaw: number }).yaw = 0; for (let k = 0; k < 4; k++) w.sim.step(inp({}), FIXED_DT); };

type Taps = Partial<Record<Action, { every: number; at: number; hold: number }>>;
/** Seconds from the strip's near edge to its far edge, sprinting in, tapping each key on its own beat. Infinity: not across in 20 s. */
function cross(w: ReturnType<typeof world>, taps: Taps, sprint = true): number {
  put(w, -12);
  let t0 = NaN;
  for (let k = 0; k < 1300; k++) {
    const pressed: Action[] = [], released: Action[] = [], down: Action[] = ['forward', ...(sprint ? (['sprint'] as Action[]) : [])], held: Partial<Record<Action, number>> = {};
    for (const [a, b] of Object.entries(taps) as [Action, NonNullable<Taps[Action]>][]) {
      const q = (k + b.at) % b.every;
      if (q === 0) pressed.push(a);
      if (q < b.hold) { down.push(a); held[a] = q * FIXED_DT; }
      if (q === b.hold) released.push(a);
    }
    w.sim.step(inp({ yaw: 0, down, pressed, released, held }), FIXED_DT);
    if (Number.isNaN(t0) && w.p.pos.z >= LEAD) t0 = k;
    if (w.p.pos.z >= LEAD + STRIP) return (k - t0) * FIXED_DT;
  }
  return Infinity;
}
const SETS: { name: string; keys: Action[]; phase?: boolean; foes?: boolean }[] = [
  { name: 'sprint held', keys: [] },
  { name: 'rolls', keys: ['dodge'] },
  { name: 'hops and double jumps', keys: ['jump'] },
  { name: 'slides and slide jumps', keys: ['sneak', 'jump'] },
  { name: 'jumps, air dashes and rolls', keys: ['jump', 'dodge'] },
  { name: 'sword moves', keys: ['attack', 'heavy'] },
  { name: 'sword moves through a line of enemies', keys: ['attack', 'heavy', 'dodge'], foes: true },
  { name: 'everything but Phase, enemies too', keys: ['jump', 'dodge', 'sneak', 'attack', 'heavy'], foes: true },
  { name: 'everything but Phase', keys: ['jump', 'dodge', 'sneak', 'attack', 'heavy'] },
  { name: 'Phase steps', keys: ['ability3'], phase: true },
  { name: 'everything with Phase', keys: ['jump', 'dodge', 'sneak', 'attack', 'heavy', 'ability3'], phase: true },
];
function fastest(set: (typeof SETS)[number], n: number): { t: number; taps: Taps } {
  let s = 31;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const w = world('dense', set.phase);
  // (they take every hit and stand again: something to lunge at all the way across, beside his line)
  if (set.foes) for (let z = LEAD - 6, i = 0; z < LEAD + STRIP; z += 3, i++) w.sim.add(new TrainingDummy({ id: 50 + i, pos: { x: i % 2 ? 1.1 : -1.1, y: 0, z }, yaw: Math.PI, hp: 1e9 } as ConstructorParameters<typeof TrainingDummy>[0]));
  let best = { t: Infinity, taps: {} as Taps };
  for (let i = 0; i < (set.keys.length ? n : 1); i++) {
    const taps: Taps = {};
    for (const a of set.keys) if (set.keys.length === 1 || rnd() < 0.75) { const every = ri(12, 75); taps[a] = { every, at: ri(0, every), hold: a === 'jump' ? ri(4, 24) : a === 'attack' && rnd() < 0.3 ? ri(20, 45) : ri(1, 8) }; }
    const t = cross(w, taps);
    if (t < best.t) best = { t, taps };
  }
  return best;
}

describe('dense growth slows him', () => {
  const N = env.LONG === '1' ? 1200 : 120;
  for (const set of SETS)
    it(`${set.name}: no faster than ${set.phase ? PHASED : CAP} m/s over ${STRIP} m`, () => {
      const b = fastest(set, N);
      console.log(`DENSE ${set.name}: best ${b.t.toFixed(2)} s (${(STRIP / b.t).toFixed(1)} m/s), the bar ${(STRIP / (set.phase ? PHASED : CAP)).toFixed(2)} s | ${Object.entries(b.taps).map(([a, q]) => `${a} every ${q!.every} held ${q!.hold}`).join(', ')}`);
      expect(b.t, 'he does cross').toBeLessThan(Infinity);
      expect(b.t).toBeGreaterThanOrEqual(STRIP / (set.phase ? PHASED : CAP) - 0.15);
    }, 300_000);

  it('a sprint wades in: about 9 m/s after 0.4 s, near the cap after 1.2 s, never more than 1.0 m/s lost in 0.1 s', () => {
    const w = world('dense');
    put(w, -25);
    const v: number[] = [];
    let at = -1;
    for (let k = 0; k < 400 && (at < 0 || v.length < at + 90); k++) { w.sim.step(inp({ down: ['forward', 'sprint'] }), FIXED_DT); v.push(speed(w.p)); if (at < 0 && w.p.pos.z >= 0) at = v.length - 1; }
    console.log(`DENSE entry ${v[at].toFixed(2)}; after 0.2 s ${v[at + 12].toFixed(2)}, 0.4 s ${v[at + 24].toFixed(2)}, 0.8 s ${v[at + 48].toFixed(2)}, 1.2 s ${v[at + 72].toFixed(2)}`);
    expect(v[at]).toBeGreaterThan(12);
    expect(v[at + 24]).toBeLessThan(9.5);
    expect(v[at + 72]).toBeLessThan(6.1);
    for (let k = at; k + 6 < v.length; k++) expect(v[k] - v[k + 6]).toBeLessThanOrEqual(1.0);
  });
  it('inside: no sprint, a 4.7 m/s run, a slower walk and a slightly slower sneak; outside he sprints again', () => {
    const w = world('dense');
    put(w, 20);
    for (let k = 0; k < 90; k++) { w.sim.step(inp({ down: ['forward', 'sprint'] }), FIXED_DT); expect(speed(w.p)).toBeLessThanOrEqual(CAP + 1e-6); }
    expect(speed(w.p)).toBeCloseTo(CAP, 2);
    const settled = (kind: 'dense' | 'thicket' | null, spec: Parameters<typeof inp>[0]) => { const q = world(kind); put(q, 20); for (let k = 0; k < 150; k++) q.sim.step(inp(spec), FIXED_DT); return speed(q.p); };
    const sneak = { down: ['forward', 'sneak'] as Action[] }, walk = { move: { x: 0, y: 0.4 } };
    console.log(`DENSE gaits inside / outside: sneak ${settled('dense', sneak).toFixed(2)} / ${settled(null, sneak).toFixed(2)}, light stick ${settled('dense', walk).toFixed(2)} / ${settled(null, walk).toFixed(2)}`);
    expect(settled('dense', sneak) / settled(null, sneak)).toBeCloseTo(MOVE.dense.sneak / MOVE.sneakSpeed, 2);
    expect(settled('dense', walk) / settled(null, walk)).toBeCloseTo(MOVE.dense.walk / MOVE.walkSpeed, 2);
    put(w, LEAD + STRIP);
    for (let k = 0; k < 240; k++) w.sim.step(inp({ down: ['forward', 'sprint'] }), FIXED_DT);
    expect(w.p.pos.z).toBeGreaterThan(LEAD + STRIP + 8);
    expect(speed(w.p)).toBeGreaterThan(12);
  });
  it('a roll begun inside travels 2.1 m with the same timing and protection, one begun outside its full distance', () => {
    const roll = (kind: 'dense' | null, z: number) => { const w = world(kind); put(w, z); const safe: number[] = []; const z0 = w.p.pos.z; w.sim.step(inp({ down: ['forward', 'dodge'], pressed: ['dodge'] }), FIXED_DT); let k = 1, end = 0; for (; w.p.motor.mode === 'dodge' && k < 60; k++) { if (w.p.motor.dodgeInvulnerable) safe.push(k); end = w.p.pos.z; w.sim.step(inp({}), FIXED_DT); } return { d: end - z0, k, safe }; };
    const inside = roll('dense', 20), out = roll(null, 20), into = roll('dense', -1);
    console.log(`DENSE roll inside ${inside.d.toFixed(2)} m, outside ${out.d.toFixed(2)} m, from outside in ${into.d.toFixed(2)} m; protected ticks ${inside.safe.length} / ${out.safe.length}`);
    expect(inside.d).toBeGreaterThan(2.0);
    expect(inside.d).toBeLessThan(2.2);
    expect(inside.safe).toEqual(out.safe);
    expect(inside.k).toBe(out.k);
    expect(into.d).toBeCloseTo(out.d, 2);
  });
  it('a sprint never starts in it: from a stand, the sprint keys give the run allowed at that depth, no more', () => {
    for (const depth of [0.2, 1, 3]) {
      const w = world('dense');
      // (along the strip's near side, so his depth stays the same)
      w.p.respawn({ x: -14, y: 0, z: depth }, w.sim.context(emptyInput(), FIXED_DT));
      (w.p.body as unknown as { yaw: number }).yaw = Math.PI / 2;
      const allowed = denseSpeed(MOVE.runSpeed, MOVE.dense.run, depth);
      let top = 0;
      for (let k = 0; k < 150; k++) { w.sim.step(inp({ yaw: Math.PI / 2, down: ['forward', 'sprint'] }), FIXED_DT); expect(w.p.pos.z).toBeCloseTo(depth, 3); top = Math.max(top, speed(w.p)); }
      console.log(`DENSE sprint pressed at ${depth} m: ${top.toFixed(2)} m/s, a run there ${allowed.toFixed(2)}`);
      expect(top).toBeLessThanOrEqual(allowed + 1e-6);
      expect(top).toBeGreaterThan(allowed - 0.1);
    }
  });
  it('a sprint carried in fades along the edge too: skimming 0.5 m deep ends at the run allowed there', () => {
    const w = world('dense');
    w.p.respawn({ x: -19, y: 0, z: -6 }, w.sim.context(emptyInput(), FIXED_DT));
    const v: number[] = [];
    for (let k = 0; k < 320 && w.p.pos.x < 15; k++) { const yaw = w.p.pos.z < 0.45 ? 0.9 : Math.PI / 2; w.sim.step(inp({ yaw, down: ['forward', 'sprint'] }), FIXED_DT); if (w.p.pos.z > 0) v.push(speed(w.p)); }
    console.log(`DENSE skimming the edge: in at ${v[0].toFixed(1)}, after 0.5 s ${v[30].toFixed(1)}, 1 s ${v[60].toFixed(1)}, end ${v.at(-1)!.toFixed(1)} m/s`);
    expect(v[0]).toBeGreaterThan(11);
    for (let k = 0; k + 6 < v.length; k++) expect(v[k] - v[k + 6]).toBeLessThanOrEqual(1.0 + 1e-9);
    expect(v.at(-1)!).toBeLessThan(MOVE.runSpeed);
  });
  it('the contract\'s two lists: limited like running, and not touched', () => {
    expect([...DENSE_MODES].sort()).toEqual(['air', 'ground', 'slide', 'swim', 'wallRun']);
    // a hit's knockback is the same inside as outside, to the step
    const struck = (kind: 'dense' | null) => { const w = world(kind); put(w, 30); const z0 = w.p.pos.z; (w.p.body as unknown as { hurt(k: { x: number; y: number; z: number }, heavy: boolean): void }).hurt({ x: 2, y: 6, z: 14 }, true); const out: string[] = []; for (let k = 0; k < 60 && w.p.motor.mode === 'hurt'; k++) { w.sim.step(inp({}), FIXED_DT); if (w.p.motor.mode === 'hurt') out.push(`${w.p.pos.x.toFixed(6)},${w.p.pos.y.toFixed(6)},${(w.p.pos.z - z0).toFixed(6)}`); } return out; };
    expect(struck('dense').length).toBeGreaterThan(5);
    expect(struck('dense')).toEqual(struck(null));
    // a ledge pulled over and a face climbed take as long and rise as fast
    const up = (kind: 'dense' | null, climbable: boolean) => { const w = world(kind, false, (L) => L.solids.push({ id: 9, box: box3(-6, -1, 30, 6, climbable ? 9 : 3.6, 36), material: 'stone', ...(climbable ? { climbable: true } : {}) } as Solid)); put(w, 28.9); const ys: number[] = []; let mantle = 0, top = 0; for (let k = 0; k < 200; k++) { const j = k === 4 || (w.p.motor.mode === 'ledgeHang' && !climbable); w.sim.step(inp({ down: ['forward', ...(j || w.p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: j ? ['jump'] : [] }), FIXED_DT); if (w.p.motor.mode === 'mantle') mantle++; if (w.p.motor.grounded) top = Math.max(top, w.p.pos.y); if (w.p.motor.mode === 'climb') ys.push(w.p.vel.y); } return { mantle, climb: Math.max(0, ...ys), top }; };
    const ledge = up('dense', false), ledgeOut = up(null, false), face = up('dense', true), faceOut = up(null, true);
    console.log(`DENSE a ledge: ${ledge.mantle} ticks inside, ${ledgeOut.mantle} outside; a climb: ${face.climb.toFixed(2)} m/s inside, ${faceOut.climb.toFixed(2)} outside`);
    expect(ledge.mantle).toBeGreaterThan(0);
    expect(ledge.mantle).toBe(ledgeOut.mantle);
    expect(ledge.top).toBeGreaterThan(3.5);
    expect(face.climb).toBeGreaterThan(1);
    expect(face.climb).toBe(faceOut.climb);
    // a wall run carried in from outside is held like a run
    const wall = (kind: 'dense' | null) => { const w = world(kind, false, (L) => L.solids.push({ id: 9, box: box3(1.2, -1, -6, 2.4, 9, 60), material: 'stone' } as Solid)); w.p.respawn({ x: -3, y: 0, z: -9 }, w.sim.context(emptyInput(), FIXED_DT)); let ran = 0, last = 0; for (let k = 0; k < 200; k++) { w.sim.step(inp({ yaw: 0.45, down: ['forward', 'sprint', ...(k === 30 ? (['jump'] as Action[]) : [])], pressed: k === 30 ? ['jump'] : [] }), FIXED_DT); if (w.p.motor.mode === 'wallRun') { ran++; last = speed(w.p); } } return { ran, last }; };
    const a = wall('dense'), b = wall(null);
    console.log(`DENSE a wall run: ends at ${a.last.toFixed(1)} m/s inside (${a.ran} ticks), ${b.last.toFixed(1)} outside (${b.ran})`);
    expect(a.ran).toBeGreaterThan(0);
    expect(a.last).toBeLessThan(b.last);
  });
  it('a Phase step begun part of the way in is shortened by that depth', () => {
    const w = world('dense', true);
    w.p.respawn({ x: -12, y: 0, z: 1 }, w.sim.context(emptyInput(), FIXED_DT));
    const x = w.p.pos.x;
    for (let k = 0; k < 4; k++) w.sim.step(inp({ yaw: Math.PI / 2 }), FIXED_DT);
    w.sim.step(inp({ yaw: Math.PI / 2, down: ['forward', 'ability3'], pressed: ['ability3'] }), FIXED_DT);
    expect(Math.abs(w.p.pos.x - x - (6 + (3.3 - 6) * (1 / DENSE_FULL_DEPTH)))).toBeLessThan(0.2);
  });
  const PH = 'ability3' as Action;
  const at = (w: ReturnType<typeof world>, x: number, z: number, yaw = 0, y = 0) => { w.p.respawn({ x, y, z }, w.sim.context(emptyInput(), FIXED_DT)); (w.p.body as unknown as { yaw: number }).yaw = yaw; };
  const limit = (p: Player) => (p.body as unknown as { denseV: number }).denseV;
  it('PHASE is judged where it is launched: the very first tick at full depth, and the first tick over the edge', () => {
    let w = world('dense', true);
    /** Presses Phase every tick; each step's length and time. */
    const press = (ticks: number) => { const out: { d: number; t: number }[] = []; for (let k = 0; k < ticks; k++) { const x = w.p.pos.x, z = w.p.pos.z; w.sim.step(inp({ yaw: Math.PI / 2, down: ['forward', PH], pressed: [PH] }), FIXED_DT); const d = Math.hypot(w.p.pos.x - x, w.p.pos.z - z); if (d > 1) out.push({ d, t: k * FIXED_DT }); } return out; };
    at(w, -12, 30, Math.PI / 2); // (8 m from the nearest side; no step before the press: he has just been placed there)
    const deep = press(260);
    // walking in over the edge: the press comes on the first tick after his feet are inside
    w = world('dense', true); // (a new player: the half second between two steps is not running)
    at(w, -10, -0.6);
    let n = 0;
    while (w.p.pos.z <= 0 && n++ < 120) w.sim.step(inp({ down: ['forward'] }), FIXED_DT);
    const depth = w.p.pos.z, z0 = w.p.pos.z;
    w.sim.step(inp({ down: ['forward', PH], pressed: [PH] }), FIXED_DT);
    const first = w.p.pos.z - z0;
    let again = -1;
    for (let k = 1; k < 300 && again < 0; k++) { const x = w.p.pos.x; w.sim.step(inp({ yaw: Math.PI / 2, down: ['forward', PH], pressed: [PH] }), FIXED_DT); if (Math.abs(w.p.pos.x - x) > 1) again = k * FIXED_DT; }
    console.log(`DENSE Phase on the first tick at full depth: ${deep.map((q) => `${q.d.toFixed(2)} m at ${q.t.toFixed(2)} s`).join(', ')}; on the first tick inside (${depth.toFixed(2)} m deep): ${first.toFixed(2)} m, the next after ${again.toFixed(2)} s`);
    expect(deep[0].t).toBe(0);
    expect(deep[0].d).toBeLessThan(3.45);
    expect(deep[1].t).toBeGreaterThan(3.95);
    expect(depth).toBeGreaterThan(0);
    expect(Math.abs(first - (6 - (2.7 * depth) / DENSE_FULL_DEPTH))).toBeLessThan(0.25);
    expect(again).toBeGreaterThan(3.95);
  });
  it('a SPRINT is one he was sprinting outside: dashing in and then pressing sprint is worth nothing', () => {
    const go = (sprint: boolean) => { const w = world('dense'); at(w, 0, -9); const v: number[] = []; let dashed = false, jumped = false; for (let k = 0; k < 140; k++) { const z = w.p.pos.z, pressed: Action[] = []; if (!jumped && z > -4.5) { jumped = true; pressed.push('jump'); } else if (jumped && !dashed && z > -2.2) { dashed = true; pressed.push('dodge'); } const inside = z > 0; w.sim.step(inp({ down: ['forward', ...(jumped && !dashed ? ['jump' as Action] : []), ...(sprint && inside ? ['sprint' as Action] : [])], pressed }), FIXED_DT); if (inside) v.push(speed(w.p)); } expect(dashed).toBe(true); return v; };
    const a = go(true), b = go(false);
    console.log(`DENSE dashed in, sprint pressed inside: ${[0, 12, 24, 48].map((k) => a[k].toFixed(1)).join(', ')} m/s after 0, 0.2, 0.4, 0.8 s; not pressed: ${[0, 12, 24, 48].map((k) => b[k].toFixed(1)).join(', ')}`);
    for (let k = 0; k < 60; k++) expect(a[k]).toBeLessThanOrEqual(b[k] + 0.02);
  });
  it('… nor does a slide outside, the sprint key held: only real sprinting earns the carry', () => {
    const w = world('dense'), b = w.p.body as unknown as { mode: string; clearSprint: number };
    at(w, 25, -36); // (beside the growth, never in it)
    for (let k = 0; k < 20; k++) w.sim.step(inp({ down: ['forward', 'sprint'] }), FIXED_DT);
    let slid = 0, over = 0, was = b.clearSprint;
    expect(was).toBeGreaterThan(0);
    for (let k = 0; k < 90; k++) {
      w.sim.step(inp({ down: ['forward', 'sprint', 'sneak'], pressed: k === 0 ? ['sneak'] : [] }), FIXED_DT);
      if (b.mode === 'slide') { slid++; if (speed(w.p) > MOVE.runSpeed) over++; if (slid > 1) expect(b.clearSprint, `slide tick ${slid}`).toBeLessThanOrEqual(was); } // (he was still sprinting as the first one began)
      was = b.clearSprint;
    }
    expect(slid).toBeGreaterThan(10);
    expect(over, 'faster than a run for part of it').toBeGreaterThan(5);
  });
  it('… nor does a wall run at a run, the sprint key held on the wall', () => {
    const w = world('dense', false, (L) => { L.solids.push({ id: 71, box: box3(27, -1, -40, 28, 12, 60), material: 'plaster' } as Level['solids'][number]); }), b = w.p.body as unknown as { mode: string; clearSprint: number };
    at(w, 24.5, -36, 0.5); // (beside the growth, never in it)
    let on = 0;
    for (let k = 0; k < 160; k++) {
      const wall = b.mode === 'wallRun', near = w.p.pos.x > 25.4;
      w.sim.step(inp({ yaw: 0.5, down: ['forward', ...(near ? ['jump' as Action] : []), ...(wall ? ['sprint' as Action] : [])], pressed: near && on === 0 && k % 12 === 0 ? ['jump'] : [] }), FIXED_DT);
      if (b.mode === 'wallRun') { on++; expect(b.clearSprint, `tick ${on} on the wall`).toBe(0); }
    }
    expect(on, 'he ran on the wall').toBeGreaterThan(30);
  });
  it('… and weaving over the edge does not renew one: after the first stay he is always being slowed as hard as the ease allows', () => {
    const w = world('dense');
    at(w, -19, -8);
    let yaw = 0.95, stays = 0, wasIn = false, soft = 0, sum = 0, n = 0;
    const each: number[] = [];
    for (let k = 0; k < 600 && w.p.pos.x < 19 && stays < 8; k++) {
      const z = w.p.pos.z;
      if (z > 0.7) yaw = Math.PI / 2 + 0.6; else if (z < -0.5 && stays) yaw = Math.PI / 2 - 0.6;
      const v0 = speed(w.p);
      w.sim.step(inp({ yaw, down: ['forward', 'sprint'] }), FIXED_DT);
      const inside = w.p.pos.z > 0, v = speed(w.p);
      if (inside && !wasIn) { stays++; each.push(0); }
      if (inside && wasIn && stays > 1) { sum += v; n++; each[stays - 1] = v; if (v0 > MOVE.runSpeed + 0.2 && v > v0 - 0.8 * 9.8 * FIXED_DT) soft++; }
      if (inside) expect(v0 - v).toBeLessThanOrEqual(9.8 * FIXED_DT + 0.35);
      wasIn = inside;
    }
    console.log(`DENSE weaving: ${stays} stays, ${(sum / Math.max(1, n)).toFixed(2)} m/s on the inside ticks after the first; leaving each at ${each.map((q) => q.toFixed(1)).join(', ')}; ticks not slowed hard ${soft}`);
    expect(stays).toBeGreaterThan(3);
    expect(soft).toBe(0);
  });
  it('the step up a low bank out of a water run keeps the growth\'s limit', () => {
    const w = world('dense', false, (L) => {
      L.terrain = terrainFromFn(-30, -40, 1, 61, 121, (_x, z) => (z <= -4 ? 0.05 : -3));
      (L as unknown as { rivers: unknown[] }).rivers = [{ points: [{ x: 0, y: -5 }, { x: 0, y: 78 }], widths: [58, 58], surfaceY: [0, 0], flow: 0 }];
      L.zones[0].box.min.y = -3;
      L.solids.push({ id: 9, box: box3(-10, -3, 2.2, 10, 0.2, 40), material: 'stone' } as Solid);
    });
    at(w, 0, -20, 0, 0.05);
    const body = w.p.body as unknown as { skimming: boolean };
    let up = -1, over = 0;
    for (let k = 0; k < 200 && w.p.pos.z < 6; k++) { const wet = body.skimming; w.sim.step(inp({ down: ['forward', 'sprint'] }), FIXED_DT); if (w.p.pos.z > 0) over = Math.max(over, speed(w.p) - limit(w.p)); if (wet && !body.skimming && w.p.pos.y > 0.15 && up < 0) up = speed(w.p); }
    console.log(`DENSE up a 0.2 m bank out of a water run: ${up.toFixed(2)} m/s as he steps up; most he is ever over the limit ${over.toFixed(3)}`);
    expect(up).toBeGreaterThan(5);
    expect(over).toBeLessThanOrEqual(1e-6);
  });
  it('on SLOPING ground, up and down: the same limits along the ground plane, Phase included', () => {
    const w = world('dense', true, (L) => { L.terrain = terrainFromFn(-30, -40, 2, 31, 101, (_x, z) => 0.3 * z); L.zones[0].box.min.y = -20; L.zones[0].box.max.y = 60; });
    const v = (yaw: number, down: Action[], ticks = 120) => { at(w, 0, 40, yaw, 12); for (let k = 0; k < ticks; k++) { w.sim.step(inp({ yaw, down }), FIXED_DT); expect(speed(w.p)).toBeLessThanOrEqual(CAP + 1e-6); } return speed(w.p); };
    // (the sneak's own limit eases in with a time constant of 0.4 s: 7 s leaves nothing of it)
    const up = v(0, ['forward', 'sprint']), dn = v(Math.PI, ['forward', 'sprint']), sneak = v(0, ['forward', 'sneak'], 420);
    at(w, 0, 40, 0, 12);
    const z0 = w.p.pos.z;
    w.sim.step(inp({ down: ['forward', PH], pressed: [PH] }), FIXED_DT);
    console.log(`DENSE on a slope of 0.3: up ${up.toFixed(2)}, down ${dn.toFixed(2)}, sneaking up ${sneak.toFixed(2)} m/s; a Phase step ${(w.p.pos.z - z0).toFixed(2)} m`);
    expect(dn).toBeGreaterThan(CAP - 0.3);
    expect(up).toBeGreaterThan(3.5);
    expect(sneak).toBeLessThanOrEqual(MOVE.dense.sneak + 1e-6);
    expect(w.p.pos.z - z0).toBeGreaterThan(2.9);
    expect(w.p.pos.z - z0).toBeLessThan(3.45);
  });
  it('an AIR DASH is held by the depth it is launched at, for its whole length, with the same protection', () => {
    const dash = (kind: 'dense' | null, z: number, yaw: number) => { const w = world(kind); at(w, -10, z, yaw); for (let k = 0; k < 4; k++) w.sim.step(inp({ yaw }), FIXED_DT); w.sim.step(inp({ yaw, down: ['jump'], pressed: ['jump'] }), FIXED_DT); for (let k = 0; k < 8; k++) w.sim.step(inp({ yaw, down: ['jump'] }), FIXED_DT); const a = { ...w.p.pos }; const safe: number[] = []; let n = 0; w.sim.step(inp({ yaw, down: ['forward'], pressed: ['dodge'] }), FIXED_DT); expect(w.p.motor.mode).toBe('airDash'); for (; w.p.motor.mode === 'airDash' && n < 40; n++) { if (w.p.motor.dodgeInvulnerable) safe.push(n); w.sim.step(inp({ yaw, down: ['forward'] }), FIXED_DT); } return { d: Math.hypot(w.p.pos.x - a.x, w.p.pos.z - a.z), safe, n }; };
    const side = Math.PI / 2, deep = dash('dense', 30, side), half = dash('dense', DENSE_FULL_DEPTH / 2, side), into = dash('dense', -0.4, 0), out = dash(null, 30, side);
    console.log(`DENSE air dash: full depth ${deep.d.toFixed(2)} m, half ${half.d.toFixed(2)}, launched outside into it ${into.d.toFixed(2)}, none about ${out.d.toFixed(2)}; ticks ${deep.n} / ${out.n}, protected ${deep.safe.length} / ${out.safe.length}`);
    expect(out.safe.length).toBeGreaterThan(0);
    for (const q of [deep, half, into]) { expect(q.n).toBe(out.n); expect(q.safe).toEqual(out.safe); }
    expect(Math.abs(into.d - out.d)).toBeLessThan(0.1);
    expect(deep.d).toBeLessThan(out.d * 0.4);
    expect(Math.abs(half.d - (deep.d + out.d) / 2)).toBeLessThan(0.15);
  });
  it('a STEALTH KILL is exempt: its snap covers its normal distance at full depth, and the next step is back under the limit', () => {
    const kill = (kind: 'dense' | null) => {
      const w = world(kind);
      at(w, 0, 30);
      const foe = new TrainingDummy({ id: 50, pos: { x: 0, y: 0, z: 32.1 }, yaw: 0, hp: 30, awareness: 'unaware' } as ConstructorParameters<typeof TrainingDummy>[0]);
      w.sim.add(foe);
      let snap = 0, after = 0;
      for (let k = 0; k < 90; k++) {
        const z = w.p.pos.z, hit = foe.pos.z - z < 1.9 && foe.alive() && k > 10;
        w.sim.step(inp({ down: ['forward', 'sneak'], pressed: k === 0 ? ['sneak'] : hit ? ['attack'] : [] }), FIXED_DT);
        const d = Math.abs(w.p.pos.z - z);
        if (snap) { after = speed(w.p); break; }
        if (d > 0.2) snap = d;
      }
      return { snap, after, dead: !foe.alive() };
    };
    const a = kill('dense'), b = kill(null);
    console.log(`DENSE stealth kill: snaps ${a.snap.toFixed(2)} m inside, ${b.snap.toFixed(2)} outside; next step ${a.after.toFixed(2)} m/s`);
    expect(a.dead && b.dead).toBe(true);
    expect(b.snap).toBeGreaterThan(0.2);
    expect(Math.abs(a.snap - b.snap)).toBeLessThan(0.12);
    expect(a.after).toBeLessThanOrEqual(CAP + 1e-6);
  });
  it('a drop assassination\'s plunge and a finisher\'s lunge are exempt too; every other attack\'s drive is limited', () => {
    const drive = (kind: 'dense' | null, anim: string) => {
      const w = world(kind);
      put(w, 30);
      const c = (w.p as unknown as { combat: { update: (...a: unknown[]) => object } }).combat, update = c.update.bind(c);
      let on = true;
      c.update = (...a) => ({ ...update(...a), ...(on ? { setVelXZ: { x: 0, z: 11 }, moveScale: 0, anim: { anim, time: 0, progress: 0 } } : {}) });
      const z = w.p.pos.z;
      for (let k = 0; k < 6; k++) w.sim.step(inp({}), FIXED_DT);
      const d = w.p.pos.z - z;
      on = false;
      w.sim.step(inp({ down: ['forward'] }), FIXED_DT);
      return { d, after: speed(w.p) };
    };
    for (const [anim, exempt] of [['assassinate', true], ['finisher', true], ['swipe', false], ['chargeSpin', false], ['lunge', false]] as const) {
      const a = drive('dense', anim), b = drive(null, anim);
      expect(b.d).toBeGreaterThan(1);
      if (exempt) expect(a.d, anim).toBeCloseTo(b.d, 3);
      else expect(a.d, anim).toBeLessThanOrEqual(CAP * 6 * FIXED_DT + 1e-3);
      expect(a.after, `${anim}: the step after`).toBeLessThanOrEqual(CAP + 1e-6);
    }
  });
  it('Phase in the growth: a 3.3 m step, the next one not before 4 s', () => {
    const w = world('dense', true);
    put(w, 30);
    const steps: { t: number; d: number }[] = [];
    // (8.3 s: he is still inside; out of the far end the step is whole again)
    for (let k = 0; k < 500; k++) { const z = w.p.pos.z; w.sim.step(inp({ down: ['forward', 'ability3'], pressed: ['ability3'] }), FIXED_DT); if (w.p.pos.z - z > 1) steps.push({ t: k * FIXED_DT, d: w.p.pos.z - z }); }
    console.log(`DENSE Phase pressed every tick: ${steps.map((q) => `${q.d.toFixed(2)} m at ${q.t.toFixed(2)} s`).join(', ')}`);
    expect(steps.length).toBe(3);
    for (const q of steps) expect(Math.abs(q.d - 3.3)).toBeLessThan(0.15);
    expect(steps[1].t - steps[0].t).toBeGreaterThanOrEqual(4 - 1e-6);
  });
  it('in the air: slowed below the growth\'s top, free above them; his rise and fall are the same', () => {
    const hop = (kind: 'dense' | 'thicket' | null, y: number) => { const w = world(kind); put(w, 20); w.p.respawn({ x: 0, y, z: 20 }, w.sim.context(emptyInput(), FIXED_DT)); const ys: number[] = []; let top = 0; for (let k = 0; k < 14; k++) { w.sim.step(inp({ down: ['forward', 'sprint'] }), FIXED_DT); ys.push(w.p.pos.y); top = Math.max(top, speed(w.p)); } return { ys, top }; };
    const low = hop('dense', 5), clear = hop(null, 5), high = hop('dense', 12), highClear = hop(null, 12);
    expect(low.ys).toEqual(clear.ys);
    expect(low.top).toBeLessThanOrEqual(CAP + 1e-6);
    expect(clear.top).toBeGreaterThan(CAP);
    expect(high.top).toBe(highClear.top);
  });
  it('clipping a corner at a sprint costs a little, never a stop', () => {
    const clip = (metres: number) => {
      const w = world('dense');
      w.sim.level.zones[0].box.max.z = metres;
      const q = new Sim(w.sim.level), p = createPlayer({ spawn: { x: 0, y: 0, z: -25 }, yaw: 0, combat: createCombatKit().combat });
      q.add(p);
      let low = Infinity, back = 0;
      for (let k = 0; k < 420; k++) { q.step(inp({ down: ['forward', 'sprint'] }), FIXED_DT); if (p.pos.z < 0) continue; low = Math.min(low, speed(p)); if (p.pos.z > metres && speed(p) < MOVE.sprintSpeed - 0.1) back += FIXED_DT; }
      return { low, back };
    };
    const r = [0.5, 1, 2, 4].map((m) => ({ m, ...clip(m) }));
    console.log(`DENSE corner clipped at a sprint: ${r.map((q) => `${q.m} m -> ${q.low.toFixed(1)} m/s, full speed again ${q.back.toFixed(2)} s after leaving`).join('; ')}`);
    expect(r[1].low).toBeGreaterThan(11);
    expect(r[2].low).toBeGreaterThan(10);
  });
  it('a level with none of it, and one with a thicket, move him exactly the same', () => {
    const trace = (kind: 'dense' | 'thicket' | null) => { const w = world(kind); put(w, -12); const out: number[] = []; for (let k = 0; k < 600; k++) { const pr: Action[] = k % 97 === 40 ? ['jump'] : k % 131 === 60 ? ['dodge'] : k % 71 === 5 ? ['attack'] : []; w.sim.step(inp({ down: ['forward', 'sprint', ...pr], pressed: pr }), FIXED_DT); out.push(w.p.pos.x, w.p.pos.y, w.p.pos.z); } return out; };
    expect(trace('thicket')).toEqual(trace(null));
  });
});
