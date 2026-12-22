// THE CLIMB's QUICK LINE, with the real player on the built journey: up in one go and in time, a fall from anywhere on it back
// on the slope, and no foothold that threatens the cliff's edge. Seed 1; JOURNEY_LONG=1: seeds 1–3.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { rig } from '../mechanics/player/testkit';
import { phaseKit } from '../mechanics/player/jumpkit';
import { buildJourney } from './ascent/journey';
import { CLIMB_ROCKS, CLIMB_ROCKS_OF } from './climbRocks';
import { longForm } from './journey/mode';
import { STRETCH_OF } from './stretch';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 900_000;
/** the top of the climb: past it he is on the raised ground */
const TOP = 684;
const FROM = 650;
interface Run { time: number; wall: number; stall: number; vault: number; end: { x: number; y: number; z: number }; grounded: boolean; line: string[] }
interface Script { jumpAt: number; leave: number; kick: number; yaw: number; stopAt?: number }
export const BEST: Script = { jumpAt: 2.4, leave: 0.9, kick: 669, yaw: 0.35 };

/** `stopAt`: he lets go of everything at that z (a fall), then walks on north after a second, round the rock if he is before it */
export function climb(L: Level, s: Script | null, phase = false): Run {
  const C = CLIMB_ROCKS.step;
  // (the whole rock's outline: he walks round this after a fall)
  const out = { x1: Math.max(...CLIMB_ROCKS.boulder.map((b) => b.x1)), z0: Math.min(...CLIMB_ROCKS.boulder.map((b) => b.z0)), z1: Math.max(...CLIMB_ROCKS.boulder.map((b) => b.z1)) };
  const hf = new Heightfield(L.terrain);
  const x0 = s ? 100.5 : 107;
  const r = rig({ x: x0, y: hf.height(x0, 636), z: 636 }, {
    yaw: 0,
    ...(phase ? { combat: phaseKit() } : {}),
    level: (l) => Object.assign(l, { ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [] }),
  });
  const p = r.p;
  const m = p.motor;
  const top = L.solids.find((q) => q.id === CLIMB_ROCKS_OF.get(L)!.step)!.box.max.y;
  let [t0, t1, wall, stall, vault] = [-1, -1, 0, 0, 0];
  let [jumped, left, kicked, let0] = [false, false, false, -1];
  let last = '';
  const line: string[] = [];
  for (let i = 0; i < 1500; i++) {
    if (t0 < 0 && p.pos.z >= FROM) t0 = i;
    if (p.pos.z >= TOP && m.grounded) { t1 = i; break; }
    const pressed: Action[] = [];
    let yaw = 0;
    let still = false;
    if (s) {
      if (s.stopAt !== undefined && let0 < 0 && p.pos.z >= s.stopAt) let0 = i;
      still = let0 >= 0 && i < let0 + 60;
      if (let0 >= 0 && p.pos.z < out.z1 && p.pos.y < top - 0.3 && p.pos.x < out.x1 + 0.6) yaw = p.pos.z >= C.z0 ? 0.4 : p.pos.z > out.z0 - 0.45 ? Math.PI : Math.PI / 2; // (before it: a step back out of the notch in its front, then round it)
      if (let0 < 0) {
        if (!jumped && m.grounded && p.pos.z >= C.z0 - s.jumpAt) pressed.push('jump'), (jumped = true);
        const onStep = jumped && m.grounded && p.pos.y > top - 0.2 && p.pos.z >= C.z0 - 0.4 && p.pos.z <= C.z1 + 0.4;
        if (!left && (onStep || p.pos.z > C.z0 + 0.3)) {
          yaw = -s.yaw;
          if (onStep && p.pos.z >= C.z1 - s.leave) pressed.push('jump'), (left = true);
        }
        if (left && wall === 0 && !m.grounded) yaw = -s.yaw;
        if (m.mode === 'wallRun' && left) {
          wall++;
          if (!kicked && p.pos.z >= s.kick) pressed.push('jump'), (kicked = true);
        }
      }
    }
    // (up on the slope he bears for the lit way's own end at (105, 685): west of x 102 the gorge begins at z 685)
    if (!still && m.grounded && p.pos.z > C.z1 + 6 && p.pos.x < 104.5) yaw = Math.atan2(105 - p.pos.x, Math.max(1.5, 685 - p.pos.z));
    r.step({ yaw, down: still ? [] : ['forward', 'sprint', ...(pressed.length || (!m.grounded && p.vel.y > 0 && let0 < 0) ? (['jump'] as Action[]) : [])], pressed });
    if (t0 >= 0) {
      if (m.mode === 'mantle') vault++;
      else if (Math.hypot(p.vel.x, p.vel.z) < 6) stall++;
    }
    if (m.mode + m.grounded !== last) (last = m.mode + m.grounded), line.push(`${((i - Math.max(0, t0)) / 60).toFixed(2)} ${m.mode}${m.grounded ? '' : '~'} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) ${Math.hypot(p.vel.x, p.vel.z).toFixed(1)}`);
  }
  return { time: t1 < 0 ? NaN : (t1 - t0) / 60, wall: wall / 60, stall: stall / 60, vault: vault / 60, end: { ...p.pos }, grounded: m.grounded, line };
}

describe('the climb’s quick line', () => {
  for (const seed of SEEDS)
    describe(`seed ${seed}`, () => {
      const L = buildJourney(seed);
      const hf = new Heightfield(L.terrain);
      const rec = CLIMB_ROCKS_OF.get(L)!;
      const box = (id: number) => L.solids.find((q) => q.id === id)!.box;

      it('stands where it should: recorded, flush to the wall, low enough to be reached, far under the edge', () => {
        const added = new Set((STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.kind === 'solid' && q.added && q.by === CLIMB_ROCKS.by).map((q) => q.id));
        expect([...added].sort()).toEqual([rec.face, rec.cap, rec.step, ...rec.boulder].sort());
        const [f, s] = [box(rec.face), box(rec.step)];
        expect(s.min.x).toBe(f.max.x);
        // (the rock round it: each piece lower than the flat top, touching it or the wall, and never in his line)
        for (const b of rec.boulder.map(box)) {
          expect(b.max.y).toBeLessThan(s.max.y - 0.3);
          expect(Math.max(b.min.x - s.max.x, s.min.x - b.max.x, b.min.z - s.max.z, s.min.z - b.max.z)).toBeLessThanOrEqual(1e-6);
          expect(b.min.z < s.min.z - 1e-6 && b.min.x < 100.95 && b.max.x > 100.05).toBe(false);
        }
        // (≤ 2 m over the ground on every side: a white assassin's blade reaches him on it)
        for (let x = s.min.x + 0.5; x <= s.max.x; x += 0.5) expect(s.max.y - hf.height(x, s.min.z - 0.3)).toBeLessThanOrEqual(2);
        for (let z = s.min.z; z <= s.max.z; z += 0.5) expect(s.max.y - hf.height(s.max.x + 0.3, z)).toBeLessThanOrEqual(2);
        // (the cliff's edge over every standing place beside it: the rock's top and the slope, > 6.7 m — the lead's rule)
        let stand = s.max.y;
        for (let z = f.min.z; z <= f.max.z; z += 0.5) for (let x = 98.5; x <= 111.5; x += 1) stand = Math.max(stand, hf.height(x, z));
        let edge = Infinity;
        for (let z = f.min.z; z <= f.max.z; z += 0.5) edge = Math.min(edge, hf.height(96, z));
        const c = box(rec.cap);
        console.log(`CLIMB seed ${seed}: skin top ${c.max.y}, rock top ${s.max.y}, highest standing place beside the skin ${stand.toFixed(2)} (the cliff's edge ${(edge - stand).toFixed(2)} m over it)`);
        expect(edge - stand).toBeGreaterThan(6.7);
        // (THE SKIN ends low, in a slide-off piece over the whole of it: no edge to pull himself up by, no top to stand on; the bare
        //  cliff behind it stands higher all along)
        expect([c.min.x, c.max.x, c.min.z, c.max.z, c.min.y]).toEqual([f.min.x, f.max.x, f.min.z, f.max.z, f.max.y]);
        expect(L.solids.filter((q) => q.box.max.x > 96 && q.box.min.x < 98 && q.box.max.z > 654 && q.box.min.z < 684 && q.box.max.y > s.max.y && !q.slideTop && q.id !== rec.face)).toEqual([]);
        expect(L.solids.find((q) => q.id === rec.cap)!.slideTop).toBe(true);
        expect(c.max.y - stand).toBeLessThan(3.6);
        for (let z = c.min.z; z <= c.max.z; z += 0.5) expect(hf.height(c.min.x, z), `behind the skin at z ${z}`).toBeGreaterThan(c.max.y);
        // (nothing else crowds it, and the lit slope is clear)
        const near = L.solids.filter((q) => q.id !== rec.face && q.id !== rec.cap && q.id !== rec.step && !rec.boulder.includes(q.id) && q.box.max.x > 96 && q.box.min.x < 112 && q.box.max.z > 654 && q.box.min.z < 684);
        expect(near.map((q) => `#${q.id} ${q.tag}`)).toEqual([]);
      });

      it('up in one go: a vault, a wall-run, a kick, the top — with ordinary jitter, and within a second of the slope', () => {
        const slope = climb(L, null);
        const best = climb(L, BEST);
        console.log(`CLIMB seed ${seed}: slope ${slope.time.toFixed(2)} s; rocks ${best.time.toFixed(2)} s, wall-run ${best.wall.toFixed(2)} s, vault ${best.vault.toFixed(2)} s, under 6 m/s ${best.stall.toFixed(2)} s | ${best.line.join(' > ')}`);
        const all: string[] = [];
        let ok = 0;
        let n = 0;
        for (const jumpAt of [1.6, 2.4, 3.2]) for (const leave of [0.4, 0.9, 1.6]) for (const kick of [667.5, 669, 670]) for (const yaw of [0.3, 0.45]) {
          const q = climb(L, { jumpAt, leave, kick, yaw });
          n++;
          // (clean: he runs the wall, loses no speed, and is up within a second of the slope)
          if (q.wall >= 0.15 && q.time < slope.time + 1 && q.stall < 0.1) ok++;
          else all.push(`${jumpAt}/${leave}/${kick}/${yaw}: ${q.time.toFixed(2)} s, wall ${q.wall.toFixed(2)}, stall ${q.stall.toFixed(2)}`);
        }
        console.log(`CLIMB seed ${seed}: ${ok} of ${n} jittered tries clean${all.length ? '; others: ' + all.slice(0, 12).join(' | ') : ''}`);
        expect(best.wall).toBeGreaterThan(0.25);
        expect(best.time).toBeLessThan(slope.time + 1);
        expect(ok / n).toBeGreaterThanOrEqual(0.9);
      }, T);

      it('a fall from anywhere on it lands on the slope or at its foot, and he walks on to the top', () => {
        const bad: string[] = [];
        for (const phase of [false, true]) for (let z = 657; z <= 675; z += 0.75) {
          const q = climb(L, { ...BEST, stopAt: z }, phase);
          if (Number.isNaN(q.time)) bad.push(`let go at z ${z}${phase ? ' (Phase)' : ''}: ended (${q.end.x.toFixed(1)}, ${q.end.y.toFixed(1)}, ${q.end.z.toFixed(1)})`);
        }
        expect(bad).toEqual([]);
      }, T);
    });
});
