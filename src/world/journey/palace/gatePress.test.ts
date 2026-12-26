// EVERY BARRED GATE HOLDS THE REAL PLAYER (the lead's condition for the merge): pressed against both sides of each bar, its side edges and
// its top edge, on the ground and in the air, with and without Phase, he is never beyond the bar's plane, never inside the bar, never held.
// All the bars are shut; the Shogun's own doors behind gate 8 stand open, as they do until his fight begins. No enemies.
// 96 tries a gate = 2 sides × 2 edges × 6 moves × with / without Phase, each twice (GATE_TRIES=1000 for the long form).
// The control: the same tries at a bar 0.8 m narrower than its opening (his body is 0.7 m wide) must get him through, at every gate.
import { describe, expect, it } from 'vitest';
import type { Action, BarredGate, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates } from '../../../core/barredGates';
import { Rng, type Box3, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { createCombatKit } from '../../../mechanics/combat';
import { createPlayer } from '../../../mechanics/player';
import { enclosed } from '../../../mechanics/player/enclosure';
import { inp } from '../../../mechanics/player/testkit';
import { buildJourney } from '../../ascent/journey';
import { ownGates } from './flood.testkit';

const ENV = ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {});
const TRIES = Number(ENV.GATE_TRIES ?? 96);
const R = 0.35, H = 1.7, STEPS = 150, GAP = 0.8;
const MOVES = ['run', 'dash', 'wall-run', 'wall-kick', 'air attack', 'top edge'] as const;
type Axis = 'x' | 'z';
const f1 = (v: number) => v.toFixed(2), at = (p: Vec3) => `(${f1(p.x)}, ${f1(p.y)}, ${f1(p.z)})`;

const LEVEL = (() => { const l = ownGates(buildJourney(1)); l.spawns.enemies = []; return l; })();

/** One opening: `n` the axis through it, `w` the one along it; `o` the shut bar's own box, whatever stands in it. */
function opening(g: BarredGate) {
  const o: Box3 = { min: { ...g.bar[0].min }, max: { ...g.bar[0].max } };
  for (const b of g.bar) for (const k of ['x', 'y', 'z'] as const) { o.min[k] = Math.min(o.min[k], b.min[k]); o.max[k] = Math.max(o.max[k], b.max[k]); }
  const n: Axis = o.max.x - o.min.x < o.max.z - o.min.z ? 'x' : 'z', w: Axis = n === 'x' ? 'z' : 'x';
  // how far the bar runs INTO what stands at each side (posts, jambs): the way itself is that much narrower than the bar (gate 8's beam
  // stands before the doorway and laps its wall by 8 cm)
  const lap: [number, number] = g.id === 8 ? [0.08, 0.08] : [0, 0], c = (o.min[w] + o.max[w]) / 2;
  for (const { box: b } of LEVEL.solids) {
    if (!(['x', 'y', 'z'] as const).every((k) => Math.min(b.max[k], o.max[k]) - Math.max(b.min[k], o.min[k]) > 0.01) || b.max.y - b.min.y < 1) continue;
    if (b.max[w] < c) lap[0] = Math.max(lap[0], b.max[w] - o.min[w]);
    else if (b.min[w] > c) lap[1] = Math.max(lap[1], o.max[w] - b.min[w]);
  }
  return { o, n, w, mid: (o.min[n] + o.max[n]) / 2, lap };
}

interface Tally { starts: [number, number]; beyond: string[]; inside: string[]; held: string[]; byMove: Record<string, number> }

/** `tries` at one gate. `edge`: only this side edge (the control's gap). `stopAt`: enough crossings. */
function press(level: Level, g: BarredGate, tries: number, edge: -1 | 0 | 1 = 0, stopAt = Infinity): Tally {
  const sim = new Sim(level), { o, n, w, mid, lap } = opening(LEVEL.barredGates!.find((q) => q.id === g.id)!), ph = sim.physics;
  new BarredGates(sim, { warn: () => {} }); // (never stepped: with no enemies in the level a step would lift every gate)
  const r = new Rng(0x6a7e + g.id * 977), u = (a: number, b: number) => r.range(a, b), ri = (a: number, b: number) => Math.floor(u(a, b + 1));
  const point = (a: number, b: number, y = 0): Vec3 => (n === 'x' ? { x: a, y, z: b } : { x: b, y, z: a });
  const head = (dn: number, dw: number) => (n === 'x' ? Math.atan2(dn, dw) : Math.atan2(dw, dn));
  const free = (p: Vec3) => ph.isFree({ min: { x: p.x - R, y: p.y + 0.01, z: p.z - R }, max: { x: p.x + R, y: p.y + H, z: p.z + R } });
  /** a place on this side where his whole body is free, in plain sight of the bar */
  const start = (side: number): Vec3 | null => {
    for (let i = 0; i < 300; i++) {
      const p = point(side < 0 ? o.min[n] - u(0.4, 3.6) : o.max[n] + u(0.4, 3.6), u(o.min[w] - 0.6, o.max[w] + 0.6));
      p.y = Math.max(...[[0, 0], [-R, -R], [R, -R], [-R, R], [R, R]].map(([a, b]) => ph.groundHeight(p.x + a, p.z + b, o.min.y + 1.3).y)) + 0.02; // (the highest ground under his feet: the postern's far side slopes)
      const face = point(side < 0 ? o.min[n] - 0.1 : o.max[n] + 0.1, Math.max(o.min[w] + 0.2, Math.min(o.max[w] - 0.2, p[w])), Math.max(o.min.y + 0.8, p.y + 1.2));
      if (p.y > o.min.y - 5 && free(p) && ph.lineOfSight({ ...p, y: p.y + 1.2 }, face)) return p;
    }
    return null;
  };
  const out: Tally = { starts: [0, 0], beyond: [], inside: [], held: [], byMove: {} };
  for (let k = 0; k < tries && out.beyond.length < stopAt; k++) {
    const side = k % 2 ? 1 : -1, e = edge || (k & 2 ? 1 : -1), move = MOVES[(k >> 2) % 6], phase = Math.floor(k / 24) % 2 === 1;
    const s = start(side);
    if (!s) continue;
    out.starts[side < 0 ? 0 : 1]++;
    const kit = createCombatKit();
    if (phase) kit.combat.ab.grant('phase');
    const p = createPlayer({ spawn: s, yaw: 0, combat: kit.combat });
    sim.actors = [];
    sim.add(p);
    const target = e < 0 ? o.min[w] + lap[0] + u(0.36, 0.44) : o.max[w] - lap[1] - u(0.36, 0.44); // his side against the jamb
    const takeOff = ri(0, 14), again = ri(9, 26), hold = ri(4, 26), lean = u(0.15, 0.6), steps = phase ? [ri(3, 40), ri(41, 80), ri(81, 140)] : [];
    const what = `${move}${phase ? ' + Phase' : ''} from ${at(s)}`;
    let was = { ...p.pos }, jumped = -99, jumps = 0, inBar = false, through = false;
    for (let i = 0; i < STEPS && !through; i++) {
      const q = p.pos, dn = -side, dw = target - q[w], near = Math.abs(q[n] - mid) < 1.6;
      // towards the edge; at the bar: straight into it, along it, or off the jamb and back
      let yaw = head(Math.max(0.05, Math.abs(mid - q[n])) * dn, dw);
      if (near && move === 'wall-run') yaw = head(dn * lean, i % 60 < 30 ? e : -e);
      if (near && move === 'wall-kick') yaw = i - jumped < 8 ? head(dn * 0.8, e) : head(dn * 0.8, -e * 0.6);
      if (near && (move === 'dash' || move === 'air attack') && i % 50 > 25) yaw = head(dn, e * lean);
      const down: Action[] = ['forward', 'sprint'], pressed: Action[] = [];
      const wantsJump = move === 'run' ? i % 45 === takeOff : near && (jumps === 0 || i - jumped >= again);
      if (wantsJump || (p.motor.mode === 'ledgeHang' && i - jumped > 6)) { pressed.push('jump'); jumped = i; jumps++; }
      if (i - jumped < (move === 'top edge' ? 30 : hold)) down.push('jump');
      if (move === 'dash' && (i - jumped === 6 || i % 40 === 20)) pressed.push('dodge');
      if (move === 'air attack' && !p.motor.grounded && i % 14 === 5) pressed.push('attack');
      if (steps.includes(i)) { pressed.push('ability3'); if (i > 40 && i <= 80) yaw = head(dn * 0.2, e); } // (through it, along it, through it)
      sim.step(inp({ yaw, down, pressed }), FIXED_DT);
      const c = p.pos;
      if ((was[n] - mid) * (c[n] - mid) <= 0 && was[n] !== c[n]) {
        const t = (mid - was[n]) / (c[n] - was[n]), cw = was[w] + (c[w] - was[w]) * t, cy = was.y + (c.y - was.y) * t;
        if (cw > o.min[w] - R && cw < o.max[w] + R && cy > o.min.y - 1 && cy < o.max.y + 0.05) through = true;
      }
      const b = p.bounds();
      for (const bar of g.bar) if (['x', 'y', 'z'].every((a) => Math.min(b.max[a as Axis], bar.max[a as Axis]) - Math.max(b.min[a as Axis], bar.min[a as Axis]) > 0.02)) inBar = true;
      was = { ...c };
    }
    if (inBar) out.inside.push(`${what}: at ${at(p.pos)}`);
    if (through) { out.beyond.push(`${what}: at ${at(p.pos)}`); out.byMove[move] = (out.byMove[move] ?? 0) + 1; continue; }
    // HELD: the game's own net had to free him, or, boxed in where he comes to rest, he can't leave it by any of four ways with a jump
    for (let i = 0; i < 40; i++) sim.step(inp({}), FIXED_DT);
    let stuck = p.unstuckReturns > 0;
    if (!stuck && enclosed(ph, p.pos)) {
      const h = { ...p.pos };
      stuck = ![head(side, 0), head(0, 1), head(0, -1), head(-side, 0)].some((yaw) => {
        for (let i = 0; i < 45; i++) sim.step(inp({ yaw, down: ['forward', 'jump'], pressed: i === 5 ? ['jump'] : [] }), FIXED_DT);
        return Math.hypot(p.pos.x - h.x, p.pos.z - h.z) > 0.8;
      });
    }
    if (stuck) out.held.push(`${what}: at ${at(p.pos)}`);
  }
  return out;
}

describe('every barred gate holds the real player', () => {
  const gates = LEVEL.barredGates!;
  // (6 and 15 hung in the old alleys, where the Garden of the Four Seasons stands now; 4 is its grille)
  it('the palace has its nine', () => expect(gates.map((g) => g.id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 8, 11, 12, 13]));

  for (const g of gates) {
    const { o, w, lap } = opening(g);
    it(`gate ${g.id}: tries from both sides, none beyond it, none in it, none held`, { timeout: 60_000 + TRIES * 600 }, () => {
      const t = press(LEVEL, g, TRIES);
      console.log(`GATE ${g.id}: ${f1(o.max[w] - o.min[w])} m wide, ${TRIES} tries${lap[0] + lap[1] > 0 ? ` (its ends ${f1(lap[0])} and ${f1(lap[1])} m into the sides)` : ''}: ${t.starts[0]} + ${t.starts[1]} starts; beyond ${t.beyond.length}, in the bar ${t.inside.length}, held ${t.held.length}`);
      expect(Math.min(...t.starts), 'starts on its two sides: he can stand on both').toBeGreaterThanOrEqual(Math.floor(TRIES / 2));
      expect(t.beyond, 'beyond the bar').toEqual([]);
      expect(t.inside, 'inside the bar').toEqual([]);
      expect(t.held, 'held').toEqual([]);
    });
  }

  it(`the control: a bar ${GAP} m narrower than its opening lets him through, at every gate and either edge`, { timeout: 600_000 }, () => {
    const held: string[] = [], say: string[] = [];
    for (const g of gates) for (const e of [-1, 1] as const) {
      const { w } = opening(g), L: Level = { ...LEVEL, barredGates: gates.map((q) => (q.id === g.id ? { ...q, bar: q.bar.map((b) => ({ min: { ...b.min }, max: { ...b.max } })) } : q)) };
      const cut = L.barredGates!.find((q) => q.id === g.id)!;
      const gap = GAP + opening(g).lap[e < 0 ? 0 : 1]; // (of open way, whatever the bar's end is sunk into)
      for (const b of cut.bar) { if (e < 0) b.min[w] = Math.max(b.min[w], opening(g).o.min[w] + gap); else b.max[w] = Math.min(b.max[w], opening(g).o.max[w] - gap); }
      const t = press(L, cut, 96, e, 1);
      say.push(`${g.id}${e < 0 ? '−' : '+'} ${t.beyond.length ? `after ${t.starts[0] + t.starts[1]}` : 'NEVER'}`);
      if (!t.beyond.length) held.push(`gate ${g.id}, the ${e < 0 ? 'low' : 'high'} edge`);
    }
    console.log(`GATE CONTROL, tries until he is through: ${say.join(', ')}`);
    expect(held, 'the narrower bar still held him').toEqual([]);
  });
});
