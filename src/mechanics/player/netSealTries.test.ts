// @ts-nocheck
// MEASURING ONLY, NEVER MERGED (its helpers are insideNet.test.ts's).
// THE NET's INSIDE TEST (player.ts `insideSolid`): whoever is more than 2 cm deep in a solid for 0.5 s is put back, first along the
// ground he walked. In every row he WALKS in on his own (≥ 3 m: his trail), stands where a player can stand, and only then does a
// solid appear on him; nobody is ever set down in stone that was solid all along.
//
// Two things can get him out, and the rows print them apart: PHYSICS (core's `depenetrate`: out at once along the shortest free
// horizontal way) and THE NET (`unstuckReturns` goes up). The net has work only where physics finds no free way out.
import { describe, expect, it } from 'vitest';
import type { Action, Fort, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, boxesOverlap, Rng, segmentBox, type Box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat/kit';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp, rig, type InputSpec, type Rig } from './testkit';

const T = { timeout: 180_000 };
/** The net's bound: 0.5 s and 2 steps. */
const OUT_STEPS = Math.round(0.5 / FIXED_DT) + 2;
/** The net's own depth (player.ts UNSTUCK_IN_D). */
const DEEP = 0.02;
const ACROSS = [0.2, 0.5, 0.8];

const journey = structuredClone(buildJourney(1)) as Level;
journey.spawns.enemies = [];
/** The boss arenas that HAVE a gate. (The Bandit King's ruined fort, fort 1, has neither gate nor wards.) */
const GATED = journey.forts.filter((f) => f.gate).sort((a, b) => a.id - b.id);

const at = (v: Vec3): string => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
const S = (id: number, b: Box3, extra: Partial<Solid> = {}): Solid => ({ id, box: b, material: 'stone', ...extra });
/** His body 2 cm smaller on every side: touching is not being in. */
const inner = (p: Player): Box3 => {
  const b = p.bounds();
  return box3(b.min.x + DEEP, b.min.y + DEEP, b.min.z + DEEP, b.max.x - DEEP, b.max.y - DEEP, b.max.z - DEEP);
};
const deepIn = (p: Player, b: Box3): boolean => boxesOverlap(inner(p), b);
type Ax = 'x' | 'z';
const thinAxis = (b: Box3): Ax => (b.max.x - b.min.x < b.max.z - b.min.z ? 'x' : 'z');
const middle = (b: Box3, a: Ax): number => (b.min[a] + b.max[a]) / 2;
/** Does the straight way from a to b (at the height of the body's middle) go through the box? */
const through = (a: Vec3, b: Vec3, box: Box3): boolean => segmentBox({ x: a.x, y: a.y + 0.85, z: a.z }, { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, box) !== null;

/** A fresh player as the only body of `sim`. */
function enter(sim: Sim, pos: Vec3, combat?: PlayerCombatModule): Player {
  sim.actors = [];
  sim.projectiles = [];
  sim.player = null;
  const p = createPlayer({ spawn: { ...pos }, yaw: 0, combat });
  sim.add(p);
  for (let k = 0; k < 10; k++) sim.step(inp({}), FIXED_DT);
  return p;
}
/** He walks to (x, z), slowing down as he comes near, and stops. Returns the metres he walked. */
function walkTo(sim: Sim, p: Player, x: number, z: number, max = 600): number {
  let walked = 0;
  for (let k = 0; k < max; k++) {
    const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.04) break;
    const x0 = p.pos.x, z0 = p.pos.z;
    sim.step(inp({ yaw: Math.atan2(dx, dz), down: ['forward'], move: { x: 0, y: Math.min(1, Math.max(0.15, d / 1.2)) } }), FIXED_DT);
    walked += Math.hypot(p.pos.x - x0, p.pos.z - z0);
  }
  for (let k = 0; k < 10; k++) sim.step(inp({}), FIXED_DT);
  return walked;
}
/** Walks to the spot and stands EXACTLY on it (the last centimetres are set). A string: why he could not stand there. */
function standAt(sim: Sim, p: Player, x: number, z: number): string | null {
  const walked = walkTo(sim, p, x, z);
  if (walked < 3) return `walked only ${walked.toFixed(2)} m, at ${at(p.pos)}`;
  if (Math.hypot(x - p.pos.x, z - p.pos.z) > 0.15) return `did not get there: at ${at(p.pos)}`;
  p.pos.x = x;
  p.pos.z = z;
  for (let k = 0; k < 2; k++) sim.step(inp({}), FIXED_DT);
  if (!p.body.grounded) return `not standing at ${at(p.pos)}`;
  if (!sim.physics.isFree(inner(p))) return `in a solid before anything appeared, at ${at(p.pos)}`;
  return null;
}
/** The fort's shut barriers, as core's GateController makes them. */
function barriers(f: Fort, seal = false): Solid[] {
  let id = 900_000;
  return [
    ...(f.gate ? [S(id++, f.gate, { material: 'wood', tag: 'gate', group: f.id })] : []),
    ...(f.wards ?? []).map((b) => S(id++, b, { tag: 'ward', group: f.id })),
    ...(seal ? (f.seal ?? []).map((b) => S(id++, b, { tag: 'seal', group: f.id })) : []),
  ];
}

/** `far`: the farthest return by the net (m, straight line); `death`: the nearest a death could put him from any of those places. */
/** What the rows below look at inside him. */
interface Hidden { trail: Vec3[]; insideT: number; nudgeNext: { x: number; z: number } | null; phased: boolean; vanish: unknown; insideSolid(ctx: unknown, mode: string): boolean }
const hid = (p: Player): Hidden => p as unknown as Hidden;

interface Tally { cases: number; deep: number; physics: number; net: number; bad: string[]; far: number; death: number; up: number; own: number }
/** The limit is about cost (the Lead): a few metres back along ground he has just walked cost him nothing, even when a shrine is nearer. Only a
 *  return that is farther than a death AND farther than this (m) is wrong. */
const TRAIL_FAR = 20;
const apart = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const tally = (): Tally => ({ cases: 0, deep: 0, physics: 0, net: 0, bad: [], far: 0, death: Infinity, up: 0, own: 0 });
/** The highest ground he could have walked to within `far` (m) of `v`, nothing shut: a flood on a 15 cm grid, no step over 0.4 m. */
function highestOnFoot(sim: Sim, v: Vec3, far: number): number {
  const G = 0.15, seen = new Map<string, number>([['0,0', v.y]]), todo: [number, number, number][] = [[0, 0, v.y]];
  let top = v.y;
  while (todo.length) {
    const [i, j, y] = todo.pop()!;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = i + a, z = j + b, key = `${x},${z}`;
      if (Math.hypot(x, z) * G > far || seen.has(key)) continue;
      const g = sim.physics.groundHeight(v.x + x * G, v.z + z * G, y + 0.4);
      if (g.y - y > 0.4 || g.solid?.slideTop) continue;
      seen.set(key, g.y);
      top = Math.max(top, g.y);
      todo.push([x, z, g.y]);
    }
  }
  return top;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
import { Player as PlayerMain } from './playerMain';
describe('the shut seals of the bosses, before the fight: does the net make it easier to get behind one than on main?', () => {
  const STARTS = 24, STEPS = Math.round(20 / FIXED_DT);
  type Move = 'run' | 'jump' | 'dash' | 'roll' | 'phase';
  const MOVES: readonly Move[] = ['run', 'jump', 'dash', 'roll', 'phase'];
  /** One 0.75 s try of a move, step j of it. */
  const press = (m: Move, j: number): { down: Action[]; pressed: Action[] } => {
    const down: Action[] = m === 'jump' || m === 'dash' ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'];
    if (m === 'jump') return { down, pressed: j === 0 || j === 22 ? ['jump'] : [] };
    if (m === 'dash') return { down, pressed: j === 0 ? ['jump'] : j === 12 ? ['dodge'] : [] };
    if (m === 'roll') return { down: ['forward'], pressed: j === 0 ? ['dodge'] : [] };
    if (m === 'phase') return { down, pressed: j === 0 ? ['ability3'] : [] };
    return { down, pressed: [] };
  };
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));


  for (const phase of [true, false])
    it(`${phase ? 'with' : 'without'} Phase: pressed at every seal for 20 s, nothing else shut`, () => {
      const total = { main: [0, 0, 0, 0], net: [0, 0, 0, 0] } as Record<string, number[]>, who: string[] = [];
      for (const f of journey.forts.filter((q) => q.seal?.length)) for (const which of ['main', 'net'] as const) {
        const sim = new Sim(journey), court = f.courtyard, floor = court.min.y + 0.5, seals = barriers(f, true).filter((q) => q.tag === 'seal');
        const centre = { x: (court.min.x + court.max.x) / 2, z: (court.min.z + court.max.z) / 2 };
        let tries = 0, near = 0, back = 0, none = 0;
        const past: string[] = [];
        for (const [si, aim] of seals.entries()) for (let i = 0; i < STARTS; i++) {
          sim.physics.setDynamicSolids(seals);
          const b = aim.box, a = thinAxis(b), l: Ax = a === 'x' ? 'z' : 'x', m = middle(b, a), inward = Math.sign(centre[a] - m) || 1, u = 0.1 + 0.8 * ((0.5 + i * 0.618) % 1);
          let start: Vec3 | null = null;
          for (let q = 1.2 + (i % 4); q < 30 && !start; q += 0.4) {
            const v = { x: 0, y: 0, z: 0 };
            v[a] = (inward > 0 ? b.max[a] : b.min[a]) + inward * q;
            v[l] = b.min[l] + (b.max[l] - b.min[l]) * u;
            v.y = sim.physics.groundHeight(v.x, v.z, Math.max(floor, b.min.y) + 2).y + 0.01;
            const body = box3(v.x - 0.35, v.y, v.z - 0.35, v.x + 0.35, v.y + 1.7, v.z + 0.35);
            if (v.y > b.min.y - 2 && sim.physics.isFree(body) && !sim.physics.inZone(body, 'deepWater') && !sim.physics.inZone(body, 'killVolume')) start = v;
          }
          if (!start) { none++; continue; }
          const p = enter(sim, start, phase ? phaseKit() : createCombatKit().combat);
          if (which === 'main') Object.setPrototypeOf(p, PlayerMain.prototype); // (the same fields; main's methods)
          for (let k = 0; k < 120; k++) sim.step(inp({ yaw: Math.atan2(centre.x - start.x, centre.z - start.z), down: ['forward'] }), FIXED_DT);
          tries++;
          const rng = new Rng(500 * f.id + 50 * si + i), n0 = p.unstuckReturns;
          let move: Move = 'run', off = 0, close = Infinity;
          for (let k = 0; k < STEPS; k++) {
            const j = k % 45, block = Math.floor(k / 180);
            if (j === 0) { move = block < MOVES.length ? MOVES[block] : rng.pick(MOVES); off = rng.range(-0.6, 0.6); }
            const to = { x: clamp(p.pos.x, b.min.x, b.max.x), z: clamp(p.pos.z, b.min.z, b.max.z) };
            to[a] = m - inward * 2;
            const q0 = { ...p.pos }, r0 = p.unstuckReturns;
            sim.step(inp({ yaw: Math.atan2(to.x - p.pos.x, to.z - p.pos.z) + off, ...press(move, j) }), FIXED_DT);
            close = Math.min(close, Math.hypot(p.pos.x - clamp(p.pos.x, b.min.x, b.max.x), p.pos.z - clamp(p.pos.z, b.min.z, b.max.z)));
            const over = (p.pos[a] - m) * inward < 0 && p.pos[l] > b.min[l] && p.pos[l] < b.max[l];
            if (over || seals.some((q) => through(q0, p.pos, q.box))) {
              past.push(`${f.name}, seal ${si}, start ${i}, ${(k * FIXED_DT).toFixed(2)} s, ${move}${p.unstuckReturns > r0 ? ', BY A RETURN' : ''}: ${at(q0)} -> ${at(p.pos)}, seal y ${b.min.y.toFixed(1)}..${b.max.y.toFixed(1)}`);
              break;
            }
          }
          if (close < 0.5) near++;
          back += p.unstuckReturns - n0;
        }
        const t = total[which]; t[0] += tries; t[1] += near; t[2] += back; t[3] += past.length;
        console.log(`SEALTRY ${which} ${phase ? 'with' : 'without'} Phase, ${f.name}: ${seals.length} seals, ${tries} tries (${none} starts with no place), ${near} came up against it, ${back} returns by the net, ${past.length} behind it`);
        for (const q of past.slice(0, 6)) { console.log(`SEALTRY   ${which}: ${q}`); if (which === 'net') who.push(q); }
      }
      console.log(`SEALTRY ALL ${phase ? 'with' : 'without'} Phase [tries, at it, returns, behind]: main ${total.main.join(', ')}; net ${total.net.join(', ')}`);
      expect(total.net[1]).toBeGreaterThan(20);
      expect(total.net[3], who.join('\n')).toBeLessThanOrEqual(total.main[3]);
    }, 1_800_000);
});
