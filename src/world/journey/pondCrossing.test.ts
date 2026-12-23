// THE POND's STONE BRIDGE (./pondCrossing.ts): he runs from the island to the forest gate and back without a jump. Seeds 1-3; 1-12 in the
// long form.
//  a. only its own pieces are new, with ids of their own; everything else is the level without it, ids and all;
//  b. the shape: no step over 0.11 m, no gap, no two faces in one plane, nothing a crouching body fits under;
//  c. the real player walks, runs and sprints across, 100 each way, on his feet and at full speed;
//  d. at an angle and off the side: he is on his feet, walks away, and gets back up;
//  e. nobody is held in the water against its sides, and one jump brings him out of it;
//  f. the control: without the slabs the same run does not get him across.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { MOVE } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { coplanarFaces } from '../ascent/validate';
import { realPlayer } from '../realTries.testkit';
import { STRETCH_OF } from '../stretch';
import { longForm } from './mode';
import { POND_CROSSING, POND_CROSSING_OF, POND_CROSSING_ON, pondStones } from './pondCrossing';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
const E = 1e-6;
const DEG = Math.PI / 180;
/** m: the highest step; the lowest his feet may be between the banks, which is also what counts as up again */
const STEP = 0.11, FLOOR = 20.5;
const GAITS = ['walk', 'run', 'sprint'] as const;
type Gait = (typeof GAITS)[number];

const make = (seed: number, on: boolean): Level => {
  POND_CROSSING_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    POND_CROSSING_ON.on = true;
  }
};
/** forward with this gait's keys; `t`: for how long the sprint key has been down */
const keys = (gait: Gait, yaw: number, t: number): InputSpec =>
  gait === 'walk' ? { yaw, down: ['forward'], move: { x: 0, y: 0.45 } } : gait === 'run' ? { yaw, down: ['forward'] } : { yaw, down: ['forward', 'sprint'], held: { sprint: t } };
const at = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
/** spread evenly over 0 … 1, the same on every run */
const spread = (i: number, step = 0.618034) => (i * step) % 1;

/** the real player on a level, and what the rows do with him */
function walker(level: Level) {
  const sim = new Sim(level);
  const { p } = realPlayer(sim);
  const speed = (): number => Math.hypot(p.vel.x, p.vel.z);
  /** how often the game has put him back, stuck or out of a hazard */
  const returns = (): number => p.unstuckReturns + p.hazardReturns;
  const step = (s: InputSpec = {}): void => void sim.step(inp(s), FIXED_DT);
  /** false: the game set him down somewhere else, so nothing may be read from what follows */
  const put = (q: Vec3, settleFor = 20): boolean => {
    p.respawn(q, sim.context(inp(), FIXED_DT));
    const ok = Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 0.05 && Math.abs(p.pos.y - q.y) < 0.3;
    for (let k = 0; k < settleFor; k++) step();
    return ok;
  };
  /** standing: on the ground and still (running on the water counts as grounded too, but never this slowly) */
  const stands = (): boolean => p.body.grounded && p.body.mode === 'ground' && speed() < 1;
  /** no keys until he stands, `ticks` at most; a swimmer swims towards the crossing */
  const settle = (ticks: number, x0: number): boolean => {
    for (let k = 0; k < ticks && !stands(); k++) step(p.body.mode === 'swim' ? { yaw: x0 > p.pos.x ? Math.PI / 2 : -Math.PI / 2, down: ['forward'] } : {});
    return stands();
  };
  /** 3 m away on one of eight bearings within 1.5 s, one after another as a man looking for the way out tries them */
  const walksAway = (): boolean => {
    const q = { ...p.pos };
    for (let b = 0; b < 8; b++)
      for (let k = 0; k < 90; k++) {
        step(keys('run', (b * Math.PI) / 4, 0));
        if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) >= 3) return true;
      }
    return false;
  };
  return { sim, p, speed, returns, step, put, stands, settle, walksAway };
}

for (const seed of SEEDS)
  describe(`the pond's stone bridge, seed ${seed}`, () => {
    let on: Level;
    let off: Level;
    let mine: Solid[];
    let stones: Solid[];
    let landing: Solid;
    /** the middle line, the two ends, half the width */
    let x0 = 0, south = 0, north = 0;
    const hw = POND_CROSSING.width / 2;
    beforeAll(() => {
      on = make(seed, true);
      off = make(seed, false);
      const ids = new Set(POND_CROSSING_OF.get(on)!.ids);
      mine = on.solids.filter((s) => ids.has(s.id));
      ({ stones, landing } = pondStones(on));
      x0 = (mine[0].box.min.x + mine[0].box.max.x) / 2;
      south = mine[0].box.min.z;
      north = landing.box.min.z;
    }, T);

    it('a. only its own pieces are new, with ids of their own beside the landing; every other record is the same', () => {
      expect(POND_CROSSING_OF.has(off)).toBe(false);
      expect(mine.length).toBe(POND_CROSSING.tops.length);
      expect(on.solids.filter((s) => !mine.includes(s))).toEqual(off.solids);
      // (ids of their own, beside the landing in the list: the level's last solid stays the palace's, and no id after them moves)
      expect(mine.map((s) => s.id)).toEqual(mine.map((_, i) => POND_CROSSING.firstId - i));
      expect(off.solids.some((s) => s.id <= POND_CROSSING.firstId && s.id > POND_CROSSING.firstId - mine.length)).toBe(false);
      const at = on.solids.indexOf(landing) + 1;
      expect(on.solids.slice(at, at + mine.length)).toEqual(mine);
      expect(on.solids.at(-1)).toEqual(off.solids.at(-1));
      expect(Object.keys(on).sort()).toEqual(Object.keys(off).sort());
      for (const k of Object.keys(off) as (keyof Level)[]) if (k !== 'solids') expect(on[k], `Level.${k}`).toEqual(off[k]);
      // (the stretch's list of what the late jobs did: the slabs, one after the other, and nothing else; a later job may write behind them)
      const [a, b] = [STRETCH_OF.get(on)!.replaced ?? [], STRETCH_OF.get(off)!.replaced ?? []];
      const from = a.findIndex((r) => r.by === 'the pond crossing');
      expect(a.slice(from, from + mine.length)).toEqual(mine.map((s) => ({ kind: 'solid', id: s.id, by: 'the pond crossing', added: true })));
      expect([...a.slice(0, from), ...a.slice(from + mine.length)]).toEqual(b);
      expect([...stones, landing]).toEqual([...pondStones(off).stones, pondStones(off).landing]);
      console.log(`POND a seed ${seed}: ${mine.length} slabs, ids ${mine[0].id} … ${mine[mine.length - 1].id}; ${off.solids.length} other solids unchanged`);
    }, T);

    it('b. the shape: no step over 0.11 m, no gap, no shared plane, nothing to creep under', () => {
      const bad: string[] = [];
      const ph = new PhysicsWorld(on);
      let step = 0, low = Infinity;
      for (const dx of [-1.2, 0, 1.2]) {
        const x = x0 + dx;
        let prev = NaN;
        for (let i = 0; i <= 360; i++) {
          const z = -32.5 + i * 0.05;
          const y = ph.groundHeight(x, z, (Number.isNaN(prev) ? ph.terrainHeight(x, z) : prev) + 0.5).y;
          const water = ph.waterAt(x, z);
          const d = Number.isNaN(prev) ? 0 : Math.abs(y - prev);
          step = Math.max(step, d);
          if (d > STEP + E) bad.push(`a step of ${d.toFixed(3)} m at (${x.toFixed(2)}, ${z.toFixed(2)})`);
          if (z > south && z < north) low = Math.min(low, y);
          if (water && y <= water.surfaceY + 0.05) bad.push(`water at (${x.toFixed(2)}, ${z.toFixed(2)})`);
          prev = y;
        }
      }
      if (low < 20.55) bad.push(`the way is only ${low.toFixed(3)} high`);
      mine.forEach((s, i) => {
        const b = s.box;
        if (Math.abs((i + 1 < mine.length ? mine[i + 1].box.min.z : north) - b.max.z) > E) bad.push(`slab ${i}: a gap at its north end`);
        for (const q of stones) if (q.box.max.z > b.min.z + E && q.box.min.z < b.max.z - E && b.min.y > q.box.max.y - POND_CROSSING.bite + E) bad.push(`slab ${i} does not reach into the stone at z ${q.box.min.z}`);
        // (what stands on the bed goes 0.4 m into it, everywhere)
        if (i === 0 || i >= mine.length - POND_CROSSING.rising)
          for (let x = b.min.x; x <= b.max.x + E; x += 0.25) for (let z = b.min.z; z <= b.max.z + E; z += 0.05) if (b.min.y > ph.terrainHeight(x, z) - POND_CROSSING.sink + 0.002) return void bad.push(`slab ${i}: its foot is not 0.4 m in the ground at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      });
      const near = on.solids.filter((s) => s.box.max.x > x0 - 8 && s.box.min.x < x0 + 8 && s.box.max.z > south - 5 && s.box.min.z < north + 8);
      const ids = new Set(mine.map((s) => s.id));
      for (const q of coplanarFaces({ ...on, solids: near })) if (ids.has(q.a) || ids.has(q.b)) bad.push(`#${q.a} and #${q.b} share a plane, ${q.axis} ${q.at}`);
      const gap = POND_CROSSING_OF.get(on)!.gap;
      if (gap >= POND_CROSSING.maxGap) bad.push(`${gap} m under the slabs`);
      console.log(`POND b seed ${seed}: greatest step ${(step * 100).toFixed(1)} cm, lowest ${low.toFixed(3)}, gap under it at most ${gap.toFixed(3)} m; ${mine.map((s) => `${s.box.min.z}…${s.box.max.z}: ${s.box.min.y}…${s.box.max.y}`).join(' | ')}`);
      expect(bad).toEqual([]);
    });

    it('c. he crosses it on his feet and at full speed, 100 each way: walking, running, sprinting', () => {
      const w = walker(on);
      const bad: string[] = [];
      // (what each gait's keys give him on the flat ground north of the landing, along the forest road)
      const flat = {} as Record<Gait, number>;
      for (const g of GAITS) {
        w.put({ x: x0, y: w.sim.physics.groundHeight(x0, north + 1.75, 23).y + 0.01, z: north + 1.75 });
        for (let k = 0; k < 45; k++) w.step(keys(g, 0.074, k * FIXED_DT));
        flat[g] = w.speed();
      }
      expect(flat.run).toBeCloseTo(MOVE.runSpeed, 1);
      expect(flat.sprint).toBeCloseTo(MOVE.sprintSpeed, 1);
      expect(flat.walk).toBeGreaterThan(1);
      const done = { walk: 0, run: 0, sprint: 0 };
      const share = { walk: Infinity, run: Infinity, sprint: Infinity };
      let air = 0;
      for (const way of [1, -1]) for (let i = 0; i < 100; i++) {
        const gait = GAITS[i % 3];
        const start = way > 0 ? south - 3 : north + 3;
        const end = way > 0 ? north : south;
        const x = x0 - 1.2 + 2.4 * spread(i);
        // (every fifth straight; the others up to 20° off, turned back 0.4 m before the edge: at one bearing he would be over it)
        let turn = i % 5 ? (spread(i, 0.381966) * 40 - 20) * DEG : 0;
        const base = way > 0 ? 0 : Math.PI;
        const name = `${gait} ${way > 0 ? 'north' : 'south'} from x ${x.toFixed(2)}, ${(turn / DEG).toFixed(0)}°`;
        if (!w.put({ x, y: w.sim.physics.groundHeight(x, start, 24).y + 0.01, z: start })) bad.push(`${name}: no clear start`);
        const back = w.returns();
        let run = 0, longest = 0, lowest = Infinity, full = NaN, least = Infinity, where = '', arrived = false;
        for (let k = 0; k < 1200 && !arrived; k++) {
          const dx = w.p.pos.x - x0;
          if (Math.abs(dx) > hw - 0.4 && dx * Math.sin(base + turn) > 0) turn = -turn;
          w.step(keys(gait, base + turn, k * FIXED_DT));
          const { z, y } = w.p.pos;
          run = w.p.body.grounded ? 0 : run + 1;
          longest = Math.max(longest, run);
          if (z > south && z < north) lowest = Math.min(lowest, y);
          if (Number.isNaN(full) && w.speed() >= 0.98 * flat[gait]) full = z;
          if (Math.abs(z - full) >= 1 && (end - z) * way > 0 && w.speed() < least) (least = w.speed()), (where = at(w.p.pos));
          arrived = (z - end) * way > 1;
        }
        air = Math.max(air, longest);
        const faults = [
          !arrived && `not across: ${at(w.p.pos)}`,
          longest > 6 && `${longest} ticks in the air`,
          lowest < FLOOR && `his feet at ${lowest.toFixed(2)}`,
          w.returns() > back && 'the game put him back',
          !(least < Infinity) && 'never at full speed',
          least < 0.9 * flat[gait] && `down to ${least.toFixed(2)} m/s of ${flat[gait].toFixed(2)} at ${where}`,
        ].filter(Boolean);
        if (faults.length) bad.push(`${name}: ${faults.join('; ')}`);
        else done[gait]++;
        share[gait] = Math.min(share[gait], least / flat[gait]);
      }
      console.log(`POND c seed ${seed}: across ${GAITS.map((g) => `${g} ${done[g]} (at least ${share[g].toFixed(2)} of ${flat[g].toFixed(2)} m/s)`).join(', ')} of 200; at most ${air} ticks in the air`);
      expect(bad).toEqual([]);
    }, T);

    it('d. sprinting off the side at 35 to 60 degrees: on his feet, away, and up again', () => {
      const w = walker(on);
      const bad: string[] = [];
      let [ok, swam] = [0, 0];
      for (let i = 0; i < 20; i++) {
        const side = i % 2 ? 1 : -1;
        const way = i % 4 < 2 ? 1 : -1;
        const deg = 35 + (25 * i) / 19;
        // (he turns early enough to leave over the side, not over the far end)
        const along = 2 + (north - south - 7.5) * spread(i);
        const turnAt = way > 0 ? south + along : north - along;
        const base = way > 0 ? 0 : Math.PI;
        const yaw = base + way * side * deg * DEG;
        // (he comes along the other edge, so that he crosses the slabs' width at speed)
        const start = { x: x0 - side * 1.1, z: way > 0 ? south - 3 : north + 3 };
        const name = `${way > 0 ? 'north' : 'south'} from z ${turnAt.toFixed(1)}, ${deg.toFixed(0)}° to ${side > 0 ? '+x' : '-x'}`;
        if (!w.put({ ...start, y: w.sim.physics.groundHeight(start.x, start.z, 24).y + 0.01 })) bad.push(`${name}: no clear start`);
        const back = w.returns();
        let left = false;
        for (let k = 0; k < 240 && !left; k++) {
          const turned = (w.p.pos.z - turnAt) * way > 0;
          w.step(keys('sprint', turned ? yaw : base, k * FIXED_DT));
          left = (w.p.pos.x - x0) * side > hw + 0.35;
        }
        if (!left) { bad.push(`${name}: he never left the slabs: ${at(w.p.pos)}`); continue; }
        // (half brake in the air and drop into the shallows; the others let go, and so run on over the water, which is the game's rule at
        //  a sprint: they may sink where it is deep and swim back to the shelf round the stones)
        if (i % 4 === 1 || i % 4 === 2) for (let k = 0; k < 40 && (k < 4 || !w.p.body.grounded); k++) w.step({ yaw, down: ['back'] });
        for (let k = 0; k < 150 && !w.stands() && w.p.body.mode !== 'swim'; k++) w.step();
        if (w.p.body.mode === 'swim') swam++;
        if (!w.settle(600, x0)) { bad.push(`${name}: not on his feet: ${at(w.p.pos)} ${w.p.body.mode}`); continue; }
        const stood = { ...w.p.pos };
        if (!w.walksAway()) { bad.push(`${name}: held at ${at(stood)}`); continue; }
        let up = false;
        for (let k = 0; k < 600 && !up; k++) {
          const q = w.p.pos;
          const to = Math.max(south + 1, Math.min(north - 1, q.z));
          const jump = k % 45;
          w.step({ yaw: Math.atan2(x0 - q.x, to - q.z), down: jump < 20 ? ['forward', 'jump'] : ['forward'], pressed: jump === 0 ? ['jump'] : [] });
          up = w.p.body.grounded && q.y >= FLOOR;
        }
        if (!up) bad.push(`${name}: from ${at(stood)} he does not get up again: ${at(w.p.pos)}`);
        else if (w.returns() > back) bad.push(`${name}: the game put him back`);
        else ok++;
      }
      console.log(`POND d seed ${seed}: ${ok} of 20 off the side, on his feet and up again (${swam} of them swam)`);
      expect(bad).toEqual([]);
    }, T);

    it('e. nobody is held in the water against its sides', () => {
      const w = walker(on);
      const ph = w.sim.physics;
      const bad: string[] = [];
      let [tries, drops, unplaced, ok] = [0, 0, 0, 0];
      /** free of every solid and on the ground, not on one */
      const ground = (x: number, z: number): Vec3 | null => {
        const y = Math.max(...[[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => ph.terrainHeight(x + a * 0.32, z + b * 0.32))) + 0.01;
        return ph.isFree({ min: { x: x - 0.36, y, z: z - 0.36 }, max: { x: x + 0.36, y: y + 1.8, z: z + 0.36 } }) ? { x, y, z } : null;
      };
      /** what is left of his 4 s to stand, then the way out */
      const judge = (name: string, ticks: number, back: number) => {
        const stood = w.settle(240 - ticks, x0);
        const q = { ...w.p.pos };
        if (!stood) bad.push(`${name}: not on his feet after 4 s: ${at(q)} ${w.p.body.mode}`);
        else if (!w.walksAway()) bad.push(`${name}: held at ${at(q)}`);
        else if (w.returns() > back) bad.push(`${name}: the game put him back from ${at(q)}`);
        else ok++;
      };
      for (const side of [1, -1]) for (let z = south + 0.3; z < north; z += 0.5) {
        // (straight at the side, and 45° to it both ways: into the angles with the bank and with the landing)
        for (const deg of [0, 45, -45]) for (const act of ['run', 'sprint', 'dodge', 'jump'] as const) {
          const yaw = -side * (90 + deg) * DEG;
          const from = ground(x0 + side * hw - Math.sin(yaw) * 2.4, z - Math.cos(yaw) * 2.4);
          if (!from || !w.put(from)) { unplaced++; continue; }
          tries++;
          const back = w.returns();
          let k = 0;
          for (; k < 75 && !(w.p.body.grounded && w.p.pos.y > FLOOR && Math.abs(w.p.pos.x - x0) < hw); k++) {
            const s = keys(act === 'sprint' ? 'sprint' : 'run', yaw, k * FIXED_DT);
            const jump = act === 'jump' && k >= 14 && k < 34;
            w.step({ ...s, down: jump ? [...(s.down ?? []), 'jump'] : s.down, pressed: k === 14 && (act === 'dodge' || act === 'jump') ? [act] : [] });
          }
          judge(`${act} at the ${side > 0 ? '+x' : '-x'} side, z ${z.toFixed(1)}, ${deg}°`, k, back);
        }
        // (and dropped from 3 m over the slabs: across the edge, close beside it, a little further out)
        for (const out of [0, 0.36, 0.8]) {
          const q = { x: x0 + side * (hw + out), y: mine[mine.length - 1].box.max.y + 3, z };
          if (!w.put(q, 0)) { unplaced++; continue; }
          drops++;
          judge(`dropped ${out} m beside the ${side > 0 ? '+x' : '-x'} side, z ${z.toFixed(1)}`, 0, w.returns());
        }
      }
      console.log(`POND e seed ${seed}: ${tries} runs, sprints, rolls and jumps into the sides and ${drops} drops, ${ok} free again; ${unplaced} had no clear start`);
      if (unplaced > (tries + drops + unplaced) / 4) bad.push(`${unplaced} tries without a clear start: the row tests too little`);
      expect(bad).toEqual([]);
    }, T);

    it('e. out of the water: standing close to a side or in an angle, one jump brings him up', () => {
      const w = walker(on);
      const ph = w.sim.physics;
      const bad: string[] = [];
      let [n, ok] = [0, 0];
      const spots: number[] = [north - 0.4]; // (the angle with the landing; the bank's is where the water begins)
      for (let z = north - 1; z > south; z -= 1) spots.push(z);
      for (const side of [1, -1]) for (const z of spots) {
        const x = x0 + side * (hw + 0.4);
        const y = ph.terrainHeight(x, z);
        const water = ph.waterAt(x, z);
        if (!water || y > water.surfaceY - 0.05) continue; // (the bank: he walks up)
        for (const deg of [0, 45, -45]) {
          n++;
          const name = `${side > 0 ? '+x' : '-x'} side, z ${z.toFixed(2)}, ${deg}°`;
          if (!w.put({ x, y: y + 0.01, z })) { bad.push(`${name}: no clear start`); continue; }
          const back = w.returns();
          const yaw = -side * (90 + deg) * DEG;
          let up = false;
          for (let k = 0; k < 90 && !up; k++) {
            const over = Math.abs(w.p.pos.x - x0) < hw - 0.3; // (over the slabs he lets go)
            w.step({ yaw, down: [...(over ? [] : ['forward' as const]), ...(k < 20 ? ['jump' as const] : [])], pressed: k === 0 ? ['jump'] : [] });
            const s = w.p.body.groundSolid;
            // (or over the first slab's end onto the island's dry bank, which stands higher than the slab)
            up = w.p.body.grounded && (s ? s.tag === POND_CROSSING.tag || s.id === landing.id : w.p.pos.y >= mine[0].box.max.y && !ph.waterAt(w.p.pos.x, w.p.pos.z));
          }
          if (!up) bad.push(`${name}: one jump does not bring him up: ${at(w.p.pos)} ${w.p.body.mode}`);
          else if (w.returns() > back) bad.push(`${name}: the game put him back`);
          else ok++;
        }
      }
      console.log(`POND e seed ${seed}: out of the water with one jump ${ok} of ${n}`);
      expect(n).toBeGreaterThan(40);
      expect(bad).toEqual([]);
    }, T);

    it('f. the control: without the slabs the same run does not get him to the landing', () => {
      const w = walker(off);
      const across: string[] = [];
      for (let i = 0; i < 10; i++) {
        const x = x0 - 1.2 + (2.4 * i) / 9;
        w.put({ x, y: w.sim.physics.groundHeight(x, south - 3, 24).y + 0.01, z: south - 3 });
        for (let k = 0; k < 600; k++) {
          w.step(keys('run', 0, 0));
          if (w.p.body.grounded && w.p.pos.z > north && w.p.pos.y > landing.box.max.y - 0.05) {
            across.push(`from x ${x.toFixed(2)} after ${(k * FIXED_DT).toFixed(1)} s`);
            break;
          }
        }
      }
      console.log(`POND f seed ${seed}: without the slabs ${across.length} of 10 runs reach the landing`);
      expect(across).toEqual([]);
    }, T);
  });
