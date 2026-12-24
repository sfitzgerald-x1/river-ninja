// THE SLOT GORGE's CRACKS ARE FILLED (`gorgeFill.ts`; the Mechanics Lead's two conditions, 104005c5), with the real player: nothing behind a
// run-rock holds him, however he comes there (let fall into it, walking off the rock, over the rim); the fill is no new place to stand or
// rest; the rocks and everything built before are as they were. Each row runs on the level WITHOUT the fill too, where he must be held.
// Seed 1; JOURNEY_LONG=1: seeds 1-3, closer together. (The gorge way itself: `reach.test.ts`, `fullWalk.test.ts`, `k9.test.ts`.)
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { phaseKit } from '../../../mechanics/player/jumpkit';
import { buildJourney } from '../../ascent/journey';
import { capDrops, capStops, CHAINS, chainStep, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { longForm } from '../mode';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
import { asBuilt } from './lift.testkit';
import { PALACE_STAGES } from './palace';

const T = 3_600_000;
const SEEDS = longForm() ? [1, 2, 3] : [1];
const STEP = longForm() ? 1 : 2;
function built(seed: number, on: boolean, up = GORGE_FILL.up): Level {
  const was = GORGE_FILL.up;
  Object.assign(PALACE_STAGES, { gorgeFill: on, outerWall: false, lowWall: false, barbicanWall: false });
  GORGE_FILL.up = up;
  try { return asBuilt(() => buildJourney(seed)); } finally { Object.assign(PALACE_STAGES, { gorgeFill: true, outerWall: true, lowWall: true, barbicanWall: true }); GORGE_FILL.up = was; }
}
const alone = (L: Level): Level => ({ ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] });
type P3 = { x: number; y: number; z: number };
const show = (q: P3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;

/** One player for many tries. HELD: a second without moving 3 cm and without ground, water or an edge in his hands; or the game had to free him. */
function tries(L: Level) {
  const sim = new Sim(alone(L)), { p } = realPlayer(sim), held: string[] = [];
  let freed = 0, n = 0;
  sim.events.on('playerReturned', () => void freed++);
  const go = (what: string, start: P3, vel: P3, input: (k: number) => { yaw: number; walk: boolean; jump?: boolean; hold?: boolean; dash?: boolean }, ticks: number) => {
    // (on the upper ward's floor first: there he last stood)
    p.respawn({ x: 40, y: 78, z: 940 }, sim.context(emptyInput(), FIXED_DT));
    for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
    Object.assign(p.pos, start);
    Object.assign(p.vel, vel);
    const was = freed;
    let spot = { ...p.pos }, still = 0;
    n++;
    for (let k = 0; k < ticks; k++) {
      const { yaw, walk, jump, hold, dash } = input(k), i = { ...emptyInput(), cameraYaw: yaw } as ReturnType<typeof emptyInput>;
      if (walk) (i.move = { x: 0, y: 1 }), (i.down = { ...i.down, forward: true, sprint: hold !== undefined, jump: !!hold });
      i.pressed = { ...i.pressed, jump: !!jump, dodge: !!dash };
      sim.step(i, FIXED_DT);
      const m = Math.hypot(p.pos.x - spot.x, p.pos.y - spot.y, p.pos.z - spot.z) >= 0.03;
      const loose = !p.body.grounded && p.body.mode !== 'swim' && p.body.mode !== 'ledgeHang';
      if (m || !loose) (still = 0), (spot = { ...p.pos }); else still++;
      if (still >= 60 || freed > was) { held.push(`${what}, from ${show(start)}: ${freed > was ? 'the game freed him' : 'held'} at ${show(spot)}`); return; }
    }
  };
  return { go, held, count: () => n };
}

/** SHAKING ON THE SPOT (the Movement Audit's measure): in the last 3 s never more than 1.5 m apart on any axis, off the ground in a tenth of the ticks or more, and
 *  ground and air changing 6 times or more */
const shakes = (all: { q: P3; g: boolean }[]): boolean => {
  const w = all.slice(-180), wide = Math.max(...(['x', 'y', 'z'] as const).map((a) => Math.max(...w.map((o) => o.q[a])) - Math.min(...w.map((o) => o.q[a]))));
  let flips = 0;
  for (let i = 1; i < w.length; i++) if (w[i].g !== w[i - 1].g) flips++;
  return wide < 1.5 && w.filter((o) => !o.g).length >= 18 && flips >= 6;
};

/** THE LEAD'S FINAL WORDS (23 Dec), told apart, for a track with a direction held all the time: some 2 s in which he stays within 0.75 m of where they began, and
 *  HANG: off his feet for all of them; SHAKE: at least four changes between on his feet and off them; TRAPPED: neither, but off his feet for some of them. (That last
 *  one is also what a landing looks like when he then runs on against a wall: so it is told apart, and whoever ends like that must be free once he lets go.)
 *  (Swimming and hanging by his hands are not off his feet.) `still`: the most ticks in the air without moving 3 cm */
interface Words { hang: boolean; shake: boolean; trapped: boolean; still: number }
type Tick = { q: P3; off: boolean };
const apart = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const words = (log: Tick[]): Words => {
  const w: Words = { hang: false, shake: false, trapped: false, still: 0 };
  for (let i = 0; i + 120 <= log.length; i++) {
    const two = log.slice(i, i + 120);
    if (two.some((t) => apart(t.q, two[0].q) > 0.75)) continue;
    const off = two.filter((t) => t.off).length, changes = two.filter((t, k) => k > 0 && t.off !== two[k - 1].off).length;
    if (off === 120) w.hang = true;
    else if (changes >= 4) w.shake = true;
    else if (off > 0) w.trapped = true;
  }
  let spot = log[0].q, n = 0;
  for (const t of log) { if (apart(t.q, spot) >= 0.03 || !t.off) (spot = t.q), (n = 0); else w.still = Math.max(w.still, ++n); }
  return w;
};
const said = (w: Words) => [w.hang && 'HANG', w.shake && 'SHAKE', w.trapped && 'TRAPPED'].filter(Boolean).join(' ') || 'free';

for (const seed of SEEDS)
  describe(`the slot gorge's cracks, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false), ph = new PhysicsWorld(L);
    const fills = L.solids.filter((s) => s.tag === GORGE_FILL.tag), [W, E] = gorgeRocks(L)!.map((s) => s.box);
    const UP = GORGE_FILL.up, TOP = W.max.y + UP;
    /** [side, the rock, its outer face's x, outward] */
    const SIDES = [['west', W, W.min.x, -1], ['east', E, E.max.x, 1]] as const;

    it('two pieces of rock behind the two run-rocks and a corner stone at the east one’s north end, higher than the rocks by more than a step, into the hill; nothing else has changed, and the rules for slide-off tops hold', () => {
      expect(fills.map((s) => [s.material, s.slideTop, s.box.min.x, s.box.max.x, s.box.max.y, s.box.min.z, s.box.max.z])).toEqual([
        ['rock', true, W.min.x - 1.5, W.min.x, W.max.y + UP, W.min.z, W.max.z],
        ['rock', true, E.max.x, 59.7, E.max.y + UP, GORGE_FILL.eastFrom, E.max.z],
        ['rock', true, 59.7, 60.9, E.max.y + UP, E.max.z - 3, E.max.z],
      ]);
      expect(UP).toBeGreaterThan(0.45); // (he steps up 0.4 m)
      const mine = new Set(fills.map((s) => s.id));
      // (piece for piece without its number: the audience hall is built after the fill, so its pieces are numbered three higher with it)
      const plain = (list: typeof L.solids) => list.map((s) => ({ ...s, id: 0 }));
      expect(plain(L.solids.filter((s) => !mine.has(s.id)))).toEqual(plain(bare.solids));
      expect(L.terrain).toEqual(bare.terrain);
      // (no crack behind it instead: the hill meets its outer edge less than a body's half width under its top; at the north end the ground falls away to the deck)
      for (const s of fills.slice(0, 2)) {
        const x = s.box.min.x < 55 ? s.box.min.x - 0.35 : s.box.max.x + 0.35;
        for (let z = s.box.min.z + 0.5; z <= s.box.max.z - 1.75; z += 0.25) expect(ph.terrainHeight(x, z), `the hill at (${x.toFixed(2)}, ${z})`).toBeGreaterThan(s.box.max.y);
      }
      // (the corner stone runs into the cliff: all along its outer edge, to its very end, the ground stands over its top)
      const c = fills[2].box;
      for (let z = c.min.z; z <= c.max.z + 1e-9; z += 0.1) expect(ph.terrainHeight(c.max.x, z), `the cliff at (${c.max.x}, ${z.toFixed(1)})`).toBeGreaterThan(c.max.y);
      expect(slideTopProblems(L)).toEqual([]);
      expect(capExitProblems(L, ph)).toEqual([]);
    }, T);

    it('let fall behind a rock he is held nowhere; without the fill he is', () => {
      const run = (l: Level) => {
        const t = tries(l);
        for (const [side, R, face, d] of SIDES)
          for (let z = R.min.z + 0.25; z < R.max.z; z += STEP / 2) for (const off of [0.2, 0.35, 0.7, 1.1]) for (const v of [0, 6])
            t.go(`a fall ${side}`, { x: face + d * off, y: TOP + 1.6, z }, { x: d * v, y: 0, z: 0 }, () => ({ yaw: 0, walk: false }), 240);
        return t;
      };
      const [on, off] = [run(L), run(bare)];
      console.log(`GORGE seed ${seed}, falls: ${on.held.length} of ${on.count()} held; without the fill ${off.held.length}, e.g. ${off.held.slice(0, 2).join(' | ')}`);
      expect(off.held.length).toBeGreaterThan(on.count() / 10);
      expect(on.held.slice(0, 8)).toEqual([]);
    }, T);

    it('walking off a rock on that side he is held nowhere, 100 tries a side and more; without the fill he is', () => {
      const run = (l: Level) => {
        const t = tries(l);
        for (const [side, R, , d] of SIDES)
          for (let z = R.min.z + 0.6; z < R.max.z - 0.5; z += STEP) for (const a of [-60, -30, 0, 30, 60])
            t.go(`on foot ${side} ${a}°`, { x: (R.min.x + R.max.x) / 2, y: R.max.y + 0.02, z }, { x: 0, y: 0, z: 0 }, (k) => ({ yaw: (d * Math.PI) / 2 + (a * Math.PI) / 180, walk: k >= 10 && k < 130 }), 300);
        return t;
      };
      const [on, off] = [run(L), run(bare)];
      console.log(`GORGE seed ${seed}, on foot: ${on.held.length} of ${on.count()} held; without the fill ${off.held.length}, e.g. ${off.held.slice(0, 2).join(' | ')}`);
      expect(on.count()).toBeGreaterThan(200);
      expect(off.held.length).toBeGreaterThan(on.count() / 10);
      expect(on.held.slice(0, 8)).toEqual([]);
    }, T);

    it('over the rim above, walking and falling towards the gorge, he is held nowhere', () => {
      const t = tries(L), g = new PhysicsWorld(L);
      for (const [side, R, face, d] of SIDES)
        for (let z = Math.max(R.min.z, side === 'east' ? GORGE_FILL.eastFrom : 0) + 0.5; z < R.max.z; z += STEP) for (const off of [2, 3, 4.5]) for (const a of [-40, 0, 40]) {
          const x = face + d * off;
          t.go(`over the rim ${side} ${a}°`, { x, y: g.terrainHeight(x, z) + 1, z }, { x: 0, y: 0, z: 0 }, (k) => ({ yaw: (-d * Math.PI) / 2 + (a * Math.PI) / 180, walk: k >= 5 && k < 150 }), 330);
        }
      console.log(`GORGE seed ${seed}, over the rim: ${t.held.length} of ${t.count()} held`);
      expect(t.held.slice(0, 8)).toEqual([]);
    }, T);

    it('at all four ends of the fill he is held nowhere: every 10 to 20 cm, still and moving four ways', () => {
      const run = (l: Level) => {
        const t = tries(l), g = new PhysicsWorld(l), d = longForm() ? 0.1 : 0.2;
        for (const [x0, x1, end] of [[48.6, 51.8, W.max.z], [58.2, 61.4, E.max.z], [48.6, 51.8, W.min.z], [58.2, 61.4, GORGE_FILL.eastFrom]]) for (let x = x0; x <= x1; x += d) for (let z = end - 1.2; z <= end + 1.2; z += d) {
          const y = Math.max(...[-0.35, 0, 0.35].flatMap((a) => [-0.35, 0, 0.35].map((b) => g.groundHeight(x + a, z + b, 100).y))) + 1.2;
          if (y > 96) continue;
          for (const [vx, vz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) t.go('a fall at the end', { x, y, z }, { x: vx, y: 0, z: vz }, () => ({ yaw: 0, walk: false }), 300);
        }
        return t;
      };
      const on = run(L);
      console.log(`GORGE seed ${seed}, the four ends: ${on.held.length} of ${on.count()} held: ${on.held.slice(0, 5).join(' | ')}`);
      expect(on.count()).toBeGreaterThan(600);
      expect(on.held.slice(0, 8)).toEqual([]);
    }, T);

    it('jumping on purpose from both rocks at the fill’s north-east corner he is held nowhere (the combat coder: 146 of 2,016 tries before the corner stone)', () => {
      const run = (l: Level) => {
        const t = tries(l), aim = { x: 60.05, z: 916.3 };
        for (const [x, zs] of [[57.6, [900, 905, 908, 911, 913, 914, 915, 915.5]], [52.4, [900, 905, 910, 914]]] as const) for (const z of zs) for (const off of [-0.12, -0.06, 0, 0.06, 0.12]) for (const dj of [8, 14, 20, 28]) for (const dash of longForm() ? [0, 12, 30] : [0, 20]) {
          const yaw = Math.atan2(aim.x - x, aim.z - z) + off;
          t.go('a jump at the corner', { x, y: W.max.y + 0.02, z }, { x: 0, y: 0, z: 0 }, (k) => ({ yaw, walk: k >= 6 && k < 120, hold: k >= 6 && k < 60, jump: k === 8 || k === 8 + dj, dash: !!dash && k === 8 + dash }), 360);
        }
        return t;
      };
      const [on, off] = [run(L), run(bare)];
      console.log(`GORGE seed ${seed}, jumps at the corner: ${on.held.length} of ${on.count()} held; without the fill ${off.held.length}; ${on.held.slice(0, 4).join(' | ')}`);
      expect(off.held.length).toBeGreaterThan(20);
      expect(on.held.slice(0, 8)).toEqual([]);
    }, T);

    it('the corner stone, of which only its outer corner lies open: let fall every 5 cm there, with every air move after a real touch, no foothold and nothing given back', () => {
      const sim = new Sim(alone(L)), { p } = realPlayer(sim), stops = capStops(sim, p), c = fills[2].box, faults: string[] = [];
      let [n, mine, freed] = [0, 0, 0];
      sim.events.on('playerReturned', () => void freed++);
      for (let x = c.min.x - 0.3; x <= c.max.x + 1e-9; x += 0.05) for (let z = c.max.z - 1; z <= c.max.z + 0.3 + 1e-9; z += 0.05) {
        const y = Math.max(...[-0.35, 0, 0.35].flatMap((a) => [-0.35, 0, 0.35].map((b) => ph.groundHeight(x + a, z + b, 100).y))) + 1.2;
        if (y > c.max.y + 3) continue;
        for (const [m, move] of (['none', 'jump', 'dash', 'both'] as const).entries()) for (const wait of m ? [0, 5, 10] : [0]) {
          const yaw = (((n * 7) % 8) * Math.PI) / 4;
          p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
          stops();
          n++;
          let at = -1, seen = false, said = '';
          for (let k = 0; k < 300 && !said; k++) {
            const a = at < 0 ? -1 : k - at - wait, i = { ...emptyInput(), cameraYaw: yaw } as ReturnType<typeof emptyInput>;
            if (move !== 'none' && a >= 0 && a < 60) (i.move = { x: 0, y: 1 }), (i.down = { ...i.down, forward: true, sprint: true });
            i.pressed = { ...i.pressed, jump: (move === 'jump' || move === 'both') && a === 0, dodge: (move === 'dash' && a === 0) || (move === 'both' && a === 8) };
            const [j0, d0] = [p.body.airJumpAvailable, p.body.airDashAvailable];
            sim.step(i, FIXED_DT);
            const by = stops(), q = p.pos;
            if (by.length && at < 0) at = k + 1;
            if (by.some((b) => Math.abs(b.min.x - c.min.x) < 0.01 && Math.abs(b.max.x - c.max.x) < 0.01)) seen = true;
            // (over the fill and clear of the run-rock, where he may stand)
            if (Math.abs(q.y - c.max.y) > 0.3 || q.x < E.max.x + 0.36 || q.z > c.max.z + 0.35) continue;
            if (p.body.grounded || p.body.mode === 'ledgeHang') said = 'a foothold';
            else if ((!j0 && p.body.airJumpAvailable) || (!d0 && p.body.airDashAvailable)) said = 'a move given back';
            if (said) faults.push(`${move}, ${wait} after the touch, from ${show({ x, y, z })}: ${said} at ${show(q)}`);
          }
          if (seen) mine++;
        }
      }
      console.log(`GORGE seed ${seed}, the corner stone: ${n} falls, ${mine} touch this stone itself; ${faults.length} footholds, ${freed} put back; ${faults.slice(0, 3).join(' | ')}`);
      expect(mine).toBeGreaterThan(20);
      expect(faults.slice(0, 8)).toEqual([]);
      expect(freed).toBe(0);
    }, T);

    it('holding forward for 6 s on either rock, 72 ways, running and sprinting, he never shakes on the spot; with the fill level with the rocks he does', () => {
      const run = (l: Level) => {
        const sim = new Sim(alone(l)), { p } = realPlayer(sim), bad: string[] = [];
        let n = 0;
        for (const [side, R] of SIDES) for (const z of [R.min.z + 1, 877.6, 890, 900, 908, 912, 914, 915.5]) for (let deg = 0; deg < 360; deg += 5) for (const sprint of [false, true]) {
          p.respawn({ x: (R.min.x + R.max.x) / 2, y: R.max.y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
          for (let i = 0; i < 4; i++) sim.step(emptyInput(), FIXED_DT);
          const log: { q: P3; g: boolean }[] = [];
          for (let k = 0; k < 360; k++) {
            const i = { ...emptyInput(), cameraYaw: (deg * Math.PI) / 180, move: { x: 0, y: 1 } } as ReturnType<typeof emptyInput>;
            i.down = { ...i.down, forward: true, sprint };
            sim.step(i, FIXED_DT);
            log.push({ q: { ...p.pos }, g: p.body.grounded });
          }
          n++;
          if (shakes(log)) bad.push(`${side} ${deg}° ${sprint ? 'sprinting' : 'running'} at ${show(p.pos)}`);
        }
        return { n, bad };
      };
      const [on, flat] = [run(L), run(built(seed, true, 0))];
      console.log(`GORGE seed ${seed}, holding forward: ${on.bad.length} of ${on.n} shake: ${on.bad.slice(0, 5).join(' | ')}; with the fill level ${flat.bad.length}, e.g. ${flat.bad.slice(0, 2).join(' | ')}`);
      expect(flat.bad.length).toBeGreaterThan(20);
      expect(on.bad.slice(0, 8)).toEqual([]);
    }, T);

    it('the higher edge is no step up to the rim: from both rocks, by every chain of moves towards the hill, he stands no higher than with the fill level', () => {
      const run = (l: Level) => {
        const sim = new Sim(alone(l)), { p } = realPlayer(sim);
        let n = 0, top = -Infinity, over = 0, at = '';
        for (const [side, R, , d] of SIDES) for (let z = R.min.z + 1; z < R.max.z; z += longForm() ? 2 : 4) for (const a of [-60, -30, 0, 30, 60]) for (const c of CHAINS) {
          p.respawn({ x: (R.min.x + R.max.x) / 2, y: R.max.y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
          const yaw = (d * Math.PI) / 2 + (a * Math.PI) / 180;
          let high = -Infinity;
          for (let k = 0; k < 240; k++) {
            chainStep(sim, p, yaw, k, c);
            if (p.body.grounded && p.pos.y > high) high = p.pos.y;
          }
          n++;
          if (high > R.max.y + 1) over++;
          if (high > top) (top = high), (at = `${side} from z ${z.toFixed(0)}, ${a}°`);
        }
        return { n, top, over, at };
      };
      const [on, flat] = [run(L), run(built(seed, true, 0))];
      console.log(`GORGE seed ${seed}, up to the rim: he stands at ${on.top.toFixed(2)} at the highest (${on.at}), ${on.over} of ${on.n} more than 1 m over the rock; with the fill level ${flat.top.toFixed(2)} (${flat.at}), ${flat.over}`);
      expect(on.n).toBeGreaterThan(500);
      expect(on.top).toBeLessThanOrEqual(flat.top + 0.1);
      expect(on.over).toBeLessThanOrEqual(flat.over);
    }, T);

    it('off the north end of the east rock, the reviewer’s way: by every chain of moves he neither hangs nor shakes, and he stands free once he lets go', () => {
      // (THE FAULT he found on 32f170ac: chains 5 and 8 from here left him in the air beside the bare cliff for 179 and 178 ticks. It was the drop attack that stalls
      //  beside a steep cliff, cured in the motor by #548, not the fill: with the old height it came more often)
      const track = (l: Level, start: P3, yaw: number, c: (typeof CHAINS)[number] | null) => {
        const sim = new Sim(alone(l)), { p } = realPlayer(sim), log: Tick[] = [];
        p.respawn({ x: 40, y: 78, z: 940 }, sim.context(emptyInput(), FIXED_DT));
        for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, start);
        Object.assign(p.vel, { x: 0, y: 0, z: 0 });
        for (let k = 0; k < 420; k++) {
          if (c) chainStep(sim, p, yaw, k, c);
          else { const i = { ...emptyInput(), cameraYaw: yaw, move: { x: 0, y: 1 } }; i.down = { ...i.down, forward: true }; sim.step(i, FIXED_DT); }
          log.push({ q: { ...p.pos }, off: !p.body.grounded && p.body.mode !== 'swim' && p.body.mode !== 'ledgeHang' });
        }
        // (he lets go: on his feet within a second)
        for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT);
        return { ...words(log), stands: p.body.grounded };
      };
      const from = { x: (E.min.x + E.max.x) / 2, y: E.max.y + 0.02, z: E.max.z - 0.6 }, yaw = Math.PI / 2 - 0.9;
      const all = CHAINS.map((c) => track(L, from, yaw, c));
      // THE CONTROLS: the measure on written tracks, and on the crack behind the rock without the fill, where he does hang
      const written = (off: (k: number) => boolean) => said(words(Array.from({ length: 120 }, (_, k) => ({ q: { x: 0, y: 0, z: 0 }, off: off(k) }))));
      const crack = [880, 890, 900, 910].map((z) => track(bare, { x: E.max.x + 0.35, y: E.max.y + 1.6, z }, Math.PI / 2, null));
      console.log(`GORGE seed ${seed}, the reviewer's way: ${all.map((w, i) => `${i + 1}: ${said(w)} ${w.still}${w.stands ? '' : ' NOT ON HIS FEET after letting go'}`).join(', ')} (ticks still in the air); without the fill, in the crack: ${crack.map((w) => `${said(w)} ${w.still}`).join(', ')}`);
      expect([written(() => true), written((k) => k % 48 >= 24), written((k) => k >= 60), written(() => false)]).toEqual(['HANG', 'SHAKE', 'TRAPPED', 'free']);
      expect(crack.filter((w) => w.hang).length).toBeGreaterThan(0);
      expect(all.map((w) => [w.hang, w.shake, w.stands])).toEqual(CHAINS.map(() => [false, false, true]));
      expect(Math.max(...all.map((w) => w.still))).toBeLessThanOrEqual(30);
    }, T);

    it('and with Phase: no step up to the rim either, counted only where he really took a step', () => {
      const RIM = 94.7; // (the lead: his feet stay under it)
      const run = (l: Level, apart = longForm() ? 2 : 3) => {
        let n = 0, stepped = 0, steps = 0, pressed = 0, top = -Infinity, over = 0, feet = -Infinity, at = '';
        const sim = new Sim(alone(l));
        sim.events.on('abilityUsed', (e) => { if (e.id === 'phase' && e.to) steps++; });
        for (const [side, R, , d] of SIDES) for (let z = R.min.z + 1; z < R.max.z; z += apart) for (const a of [-45, 0, 45]) for (const c of CHAINS) for (const at2 of [[12, 40], [32, 78]]) {
          // (a new player for every try: his Phase is full)
          const p = createPlayer({ spawn: { x: (R.min.x + R.max.x) / 2, y: R.max.y + 0.02, z }, yaw: 0, combat: phaseKit() });
          sim.actors = [];
          sim.add(p);
          const yaw = (d * Math.PI) / 2 + (a * Math.PI) / 180, was = steps;
          let high = -Infinity;
          for (let k = 0; k < 240; k++) {
            const press = at2.includes(k - c[0]);
            if (press) pressed++;
            // (the chain's own tick, with F pressed in it)
            const withPhase = { step: (i: InputState, dt: number) => sim.step(press ? { ...i, pressed: { ...i.pressed, ability3: true } } : i, dt) } as unknown as Sim;
            chainStep(withPhase, p, yaw, k, c);
            feet = Math.max(feet, p.pos.y);
            if (p.body.grounded && p.pos.y > high) high = p.pos.y;
          }
          if (steps === was) continue; // (no step taken: this try says nothing about Phase)
          n += 1;
          stepped += steps - was;
          if (high > R.max.y + 1) over++;
          if (high > top) (top = high), (at = `${side} from z ${z.toFixed(0)}, ${a}°`);
        }
        return { n, stepped, pressed, top, over, feet, at };
      };
      const [on, flat] = [run(L), run(built(seed, true, 0))];
      // (CONTROL: a plain ledge 2.5 m over the rocks, along both of them: the same tries have to find it)
      const ledge = SIDES.map(([, R, , d], i) => ({
        id: 990001 + i, material: 'rock', climbable: true,
        box: { min: { x: d < 0 ? R.min.x - 4.2 : R.max.x + 0.2, y: R.max.y - 1, z: R.min.z }, max: { x: d < 0 ? R.min.x - 0.2 : R.max.x + 4.2, y: R.max.y + 2.5, z: R.max.z } },
      })) as Level['solids'];
      const stair = run({ ...L, solids: [...L.solids, ...ledge] }, 12);
      const line = (r: ReturnType<typeof run>) => `${r.n} tries with ${r.stepped} steps really taken (${r.pressed} presses); he stands at ${r.top.toFixed(2)} at the highest (${r.at}), ${r.over} more than 1 m over the rock, his feet never over ${r.feet.toFixed(2)}`;
      console.log(`GORGE seed ${seed}, up to the rim with Phase: ${line(on)}; with the fill level: ${line(flat)}; the control, a ledge 2.5 m over the rocks: ${line(stair)}`);
      expect(stair.over, 'the control: a ledge he can reach is found').toBeGreaterThan(0);
      expect(on.stepped).toBeGreaterThan(500);
      expect(on.top).toBeLessThanOrEqual(flat.top + 0.1);
      expect(on.over).toBeLessThanOrEqual(flat.over);
      expect(on.feet).toBeLessThan(RIM);
    }, T);

    it('the fill is no place to stand or rest (`capDrops`): no foothold, no rest, nobody put back', () => {
      const sim = new Sim(alone(L));
      // (up there and not on the rock: his footprint over one of the pieces and clear of the rock's own top. Beside the east piece's south end, z 878, he
      //  may brush the rock's edge at full speed)
      const on = (q: P3) => q.y > TOP - 0.5 && q.y < TOP + 0.3 && (q.x < W.min.x - 0.36 || q.x > E.max.x + 0.36)
        && fills.some(({ box: b }) => q.x > b.min.x - 0.35 && q.x < b.max.x + 0.35 && q.z > b.min.z - 0.35 && q.z < b.max.z + 0.35);
      // (where the hill covers a top there is no landing on it. The corner stone, nearly all of it inside the cliff, has a row of its own)
      const buried = (q: P3) => [-0.35, 0, 0.35].some((a) => [-0.35, 0, 0.35].some((b) => ph.terrainHeight(q.x + a, q.z + b) > q.y + 0.4));
      const p = realPlayer(sim).p;
      const r = capDrops(sim, p, fills.slice(0, 2).map((s) => s.box), 13, on, { grid: longForm() ? 0.75 : 2, skip: buried });
      console.log(`GORGE seed ${seed}, drops: ${r.touched} of ${r.drops} touch, ${r.unplaced} without a clear start; ${r.footholds.length} footholds, ${r.rescued} put back; ${r.pieces.map((q) => `hit ${q.hits}, off by ${JSON.stringify(q.sides)}`).join(' | ')}${r.elsewhere.length ? `; stuck elsewhere: ${r.elsewhere.slice(0, 5).join(' | ')}` : ''}`);
      expect(r.faults.slice(0, 8)).toEqual([]);
      expect(r.pieces.map((q) => q.returns)).toEqual([0, 0]);
      expect(r.touched).toBeGreaterThan(r.drops * 0.7);
    }, T);
  });
