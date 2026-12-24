// THE LOW YARD WALL BESIDE GATE 1 IS NO PLATFORM (`copings.ts`, `copeLowWall`; the Movement Audit's find, 2026-12-23): its top, 71.5, ran up to the
// drill yard's walls (80), and from its end his hands came within 0.3 m of their coping, past the shut gate. Now its last 0.3 m sheds him.
//  - NOTHING LOOKS DIFFERENT, no id moves, the rules for slide-off tops hold, and the top is nowhere level with ground beside it (he would shake there);
//  - NOBODY STANDS ON IT, let fall on it anywhere (the shared drop test); without the coping he does (the control);
//  - WHOEVER SLIDES OFF is before gate 1, on either side; and FROM OUTSIDE HE GETS BACK OVER IT, whatever the run-up, with a jump and a second one: the bank is no pocket.
// How near he comes to the drill yard's walls from what is left to stand on is the Movement Audit's to measure. Seed 1; JOURNEY_LONG=1: seeds 1-3.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { courtCourses } from '../../../render/world/courtCoping';
import { buildJourney } from '../../ascent/journey';
import { capDrops, type Chain, chainStep, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { longForm } from '../mode';
import { COPING, COPINGS_OF, LOW_WALL as W, lowWall } from './copings';
import { PALACE_BY } from './kit';
import { asBuilt } from './lift.testkit';
import { PALACE_STAGES } from './palace';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 3_600_000;
function built(seed: number, on: boolean): Level {
  Object.assign(PALACE_STAGES, { lowWall: on, barbicanWall: false }); // (the barbican wall's coping is built after it: `barbicanWall.test.ts`)
  try { return asBuilt(() => buildJourney(seed)); } finally { Object.assign(PALACE_STAGES, { lowWall: true, barbicanWall: true }); }
}
/** every bar down as the slide-off solid it is, nobody in the level */
function shut(L: Level): Level {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  return { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } };
}
/** the drill yard's south wall begins here, west of the low wall; east of it there is none: the yard's own east wall (x 61.5 to 62.5) runs on north, and
 *  the ground outside it is the open ground he came from */
const NORTH = 787.8;
const inYard = (p: { x: number; z: number }) => p.z > NORTH && p.x < W.x1;
const show = (p: { x: number; y: number; z: number }) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;

for (const seed of SEEDS)
  describe(`the low yard wall beside gate 1, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false), old = lowWall(bare)!;
    const capId = [...COPINGS_OF.get(L)!].find(([, wallId]) => wallId === old.id)![0];
    const wall = L.solids.find((s) => s.id === old.id)!, cap = L.solids.find((s) => s.id === capId)!;

    it('nothing looks different: the wall and its coping are its old outline, drawn as one; no earlier id moves and no other piece changes; the rules hold; no ground beside it is level with it', () => {
      expect(COPINGS_OF.get(L)!.get(cap.id)).toBe(old.id);
      expect([cap.tag, cap.material, cap.slideTop, wall.slideTop]).toEqual([COPING.tag, old.material, true, undefined]);
      expect({ ...wall, box: old.box }).toEqual(old);
      expect(wall.box).toEqual(box3(old.box.min.x, old.box.min.y, old.box.min.z, old.box.max.x, W.top - COPING.high, old.box.max.z));
      expect(cap.box).toEqual(box3(old.box.min.x, W.top - COPING.high, old.box.min.z, old.box.max.x, W.top, old.box.max.z));
      // (everything built before the coping keeps its id and box; stages built after it — e.g. moveHall — keep every piece, shifted by +1 id)
      const at = L.solids.indexOf(cap), noId = (s: Solid) => ({ ...s, id: 0 });
      expect(L.solids.slice(0, at).filter((s) => s.id !== old.id)).toEqual(bare.solids.slice(0, at).filter((s) => s.id !== old.id));
      expect(L.solids.slice(at + 1).map(noId)).toEqual(bare.solids.slice(at).map(noId));
      expect(courtCourses(L.solids).map(noId)).toEqual(courtCourses(bare.solids).map(noId));
      const rec = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.kind === 'solid' && r.by === PALACE_BY);
      expect([rec.some((r) => r.id === cap.id && r.added), rec.some((r) => r.id === old.id)]).toEqual([true, true]);
      expect(slideTopProblems(L)).toEqual([]);
      const ph = new PhysicsWorld(shut(L));
      expect(capExitProblems(L, ph).filter((q) => q.includes(`${cap.id}`))).toEqual([]);
      let gap = Infinity, where = '';
      for (let z = W.z0 + 0.2; z < W.z1; z += 0.2) for (const x of [W.x0 - 0.2, W.x0 - 0.4, W.x1 + 0.2, W.x1 + 0.4]) {
        const g = ph.groundHeight(x, z, W.top + 0.5).y, d = Math.abs(W.top - g);
        if (d < gap) { gap = d; where = show({ x, y: g, z }); }
      }
      console.log(`LOW WALL seed ${seed}: the ground nearest to its top in height is ${gap.toFixed(2)} m off, at ${where}`);
      expect(gap).toBeGreaterThan(0.45);
    }, T);

    it('let go on it anywhere, still and moving, with every air move he has: no foothold, no rest, unhurt (`capDrops`); without the coping he stands there', () => {
      const run = (l: Level) => {
        const sim = new Sim(shut(l)), from = { x: 50, y: 0, z: 770 };
        from.y = sim.physics.groundHeight(from.x, from.z, 66).y;
        return capDrops(sim, realPlayer(sim).p, [cap.box], 17, (q) => q.y > W.top - 0.4, { grid: 1, back: { from, ok: (q) => q.z < NORTH } });
      };
      const r = run(L), c = run(bare);
      console.log(`LOW WALL seed ${seed}: ${r.drops} drops, ${r.touched} touch it, ${r.unplaced} without a clear start, ${r.footholds.length} footholds, ${r.rescued} put back; faults ${r.faults.length}: ${r.faults.slice(0, 3).join(' | ')}; without the coping ${c.footholds.length} footholds in ${c.drops}`);
      expect(r.drops).toBeGreaterThan(100);
      expect(r.touched / r.drops).toBeGreaterThan(0.9);
      expect(r.footholds).toEqual([]);
      expect(r.faults).toEqual([]);
      expect(c.footholds.length).toBeGreaterThan(100);
    }, T);

    it('whoever slides off comes down before gate 1, on either side', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), bad: string[] = [];
      let west = 0, east = 0, north = 0;
      for (let z = W.z0 + 0.6; z < W.z1 - 0.5; z += 0.5) for (const x of [W.x0 + 0.1, W.x0 + 0.4, W.x1 - 0.4, W.x1 - 0.1]) {
        p.respawn({ x, y: W.top + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 600 && !(p.body.grounded && p.pos.y < W.top - 0.4); k++) sim.step(emptyInput(), FIXED_DT);
        const down = show(p.pos), beyond = p.pos.z > NORTH;
        if (!p.body.grounded || p.pos.y > W.top - 0.4 || inYard(p.pos)) bad.push(`from (${x}, ${z.toFixed(1)}): ${down}`);
        else if (p.pos.x < W.x0) west++;
        else east++;
        if (!beyond) continue;
        // (outside, beside the yard's east wall: it is open ground, he walks back south along it)
        north++;
        for (let k = 0; k < 120 && p.pos.z > NORTH - 1; k++) chainStep(sim, p, Math.PI, k, [999, null, null, false, null]);
        if (p.pos.z > NORTH - 1 || p.pos.x < W.x1) bad.push(`from (${x}, ${z.toFixed(1)}): ${down}, and he does not walk back: ${show(p.pos)}`);
      }
      console.log(`LOW WALL seed ${seed}: ${west} come down in the water yard, ${east} outside it, ${north} of them beside the drill yard's east wall`);
      expect(bad).toEqual([]);
      expect(Math.min(west, east)).toBeGreaterThan(20);
    }, T);

    /** the ground beside it on the outside where he comes to the wall, every 2 m */
    const outside = (ph: PhysicsWorld): Vec3[] => {
      const out: Vec3[] = [];
      for (let z = W.z0 + 2; z < W.z1 - 1; z += 2) {
        const at = { x: W.x1 + 2.5, y: ph.groundHeight(W.x1 + 2.5, z, W.top + 0.5).y, z };
        // (elsewhere the ground falls away to the river: he does not come to the wall)
        if (at.y >= W.top - 2.6 - 0.01 && ph.terrain.slopeDeg(at.x, z) <= 45) out.push(at);
      }
      return out;
    };

    it('THE BANK OUTSIDE IS NO POCKET (the lead): from where he came up to the wall, (65, 779), and from every place beside it he is back over it from a standing start, whatever the run-up, with what he has from the journey\'s start and no ability', () => {
      /** he stands still, runs up for `run` ticks, jumps, and jumps again `dj` ticks later (null: not at all): is he on the other side, before gate 1? */
      const over = (sim: Sim, p: ReturnType<typeof realPlayer>['p'], at: Vec3, run: number, dj: number | null): boolean => {
        p.respawn({ ...at, y: at.y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
        for (let k = 0; k < 150 && p.pos.x > W.x0 - 0.5; k++) chainStep(sim, p, -Math.PI / 2, k, [run, dj, null, false, null]);
        for (let k = 0; k < 240 && !p.body.grounded; k++) sim.step(emptyInput(), FIXED_DT);
        return p.pos.x < W.x0 && p.body.grounded && p.pos.z < NORTH;
      };
      // (from the spot, and the twenty run-ups of the lead's first row; the second jump early, at the top and late: he presses when he sees fit)
      const RUNS = [0, ...Array.from({ length: 20 }, (_, n) => 4 + n)], AGAIN = [14, 20, 26];
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), here = { x: 65, y: sim.physics.groundHeight(65, 779, W.top).y, z: 779 }, places = [here, ...outside(sim.physics)], bad: string[] = [], line: string[] = [];
      for (const at of places) {
        const good = RUNS.map((run) => AGAIN.filter((dj) => over(sim, p, at, run, dj)).length);
        good.forEach((n, i) => { if (!n) bad.push(`from ${show(at)} with a run-up of ${RUNS[i]} ticks`); });
        line.push(`${show(at)} ${good.filter((n) => n > 0).length}/${RUNS.length} (every timing ${good.filter((n) => n === AGAIN.length).length})`);
      }
      // (printed, not judged: one plain running jump, the row before the bank went down to 68.9, 20 of 20 then)
      const plain = RUNS.slice(1).filter((run) => over(sim, p, here, run, null)).length;
      console.log(`LOW WALL seed ${seed}: back over it from ${places.length} places: ${line.join(', ')}; with one plain running jump from ${show(here)} ${plain} of 20`);
      expect(places.length).toBeGreaterThan(3);
      expect(bad).toEqual([]);
      // THE CONTROL: the same wall as high as the yard's: nobody gets over it
      const high = shut(L), tall = new Sim({ ...high, solids: high.solids.map((s) => (s.id === wall.id ? { ...s, box: { min: s.box.min, max: { ...s.box.max, y: 80 } } } : s)) }), q = realPlayer(tall).p;
      expect(RUNS.filter((run) => AGAIN.some((dj) => over(tall, q, here, run, dj)))).toEqual([]);
    }, T);

    it('from outside he still gets across: with a jump from the ground beside it, along its whole length', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), ph = sim.physics, lost: string[] = [], line: string[] = [];
      const ways: Chain[] = [8, 14, 20, 26].flatMap((run): Chain[] => [[run, null, null, false, null], [run, 14, null, false, null], [run, 20, 30, false, null]]);
      const places = outside(ph);
      for (const at of places) {
        let over = 0;
        for (const way of ways) {
          p.respawn({ ...at, y: at.y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
          for (let k = 0; k < 150 && p.pos.x > W.x0 - 0.5; k++) chainStep(sim, p, -Math.PI / 2, k, way);
          for (let k = 0; k < 240 && !p.body.grounded; k++) sim.step(emptyInput(), FIXED_DT);
          if (p.pos.x < W.x0 && p.body.grounded && p.pos.z < NORTH) over++;
        }
        line.push(`${show(at)} ${over}/${ways.length}`);
        if (!over) lost.push(show(at));
      }
      console.log(`LOW WALL seed ${seed}: across from ${places.length} places: ${line.join(', ')}`);
      expect(places.length).toBeGreaterThan(2);
      expect(lost).toEqual([]);
    }, T);
  });
