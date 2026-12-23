// GATE 1's TOP SHEDS TO EITHER SIDE; WHAT KEEPS THE PLAYER OFF IT IS ITS HEIGHT (80 m; the highest place he can stand on within 40 m before it: 71.5 m). The lead,
// f45be53b. The lintel and the four round posts end in slide-off pieces (`copings.ts`, `capGate1`): nobody stands there or jumps on from there.
// Seed 1; JOURNEY_LONG=1: seeds 1–3, a finer grid.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, MAX_WALK_SLOPE_DEG, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { courtCourses } from '../../../render/world/courtCoping';
import { buildJourney } from '../../ascent/journey';
import { capDrops, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { longForm } from '../mode';
import { NORTH_LIFT_OF } from '../../northLift';
import { COPING, GATE1, GATE1_CAPS_OF, gate1Tops } from './copings';
import { asBuilt } from './lift.testkit';
import { PALACE_STAGES } from './palace';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 10_800_000;
function built(seed: number, on: boolean): Level {
  // (the gorge's fill and the outer wall's pieces are built after these: left out on both sides, so only gate 1's tops differ)
  Object.assign(PALACE_STAGES, { gate1Tops: on, gorgeFill: false, outerWall: false, lowWall: false, barbicanWall: false });
  try { return asBuilt(() => buildJourney(seed)); } finally { Object.assign(PALACE_STAGES, { gate1Tops: true, gorgeFill: true, outerWall: true, lowWall: true, barbicanWall: true }); }
}
/** every bar down as the slide-off solid it is, nobody in the level */
function shut(L: Level): Level {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  return { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } };
}
/** the places he can stand on before the gate (south of its front face), within `far` m of its top's outline: a 1 m grid, ground and tops, his body free */
function places(L: Level, far: number): { x: number; y: number; z: number; d: number; what: string }[] {
  const ph = new PhysicsWorld(shut(L)), G = GATE1, out: ReturnType<typeof places> = [];
  for (let x = G.x0 - far + 0.5; x < G.x1 + far; x++) for (let z = G.z0 - far + 0.5; z < G.z0; z++) {
    const d = Math.hypot(Math.max(G.x0 - x, x - G.x1, 0), G.z0 - z);
    if (d > far) continue;
    const tops: [number, string][] = ph.terrain.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG ? [[ph.terrainHeight(x, z), 'ground']] : [];
    for (const s of ph.querySolids(box3(x - 0.35, -1e4, z - 0.35, x + 0.35, 1e4, z + 0.35))) if (!isUnstandableTop(s)) tops.push([s.box.max.y, `#${s.id} ${s.tag ?? s.material}`]);
    for (const [y, what] of tops) if (ph.isFree(box3(x - 0.3, y + 0.1, z - 0.3, x + 0.3, y + 1.05, z + 0.3)) && ph.terrainHeight(x, z) < y + 0.1) out.push({ x, y, z, d, what });
  }
  return out;
}

for (const seed of SEEDS)
  describe(`gate 1's top, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false);
    const dy = NORTH_LIFT_OF.get(L)?.dy ?? 0; // (the new valley raises the whole palace)
    const caps = [...(GATE1_CAPS_OF.get(L) ?? [])].map(([c, b]) => ({ cap: L.solids.find((s) => s.id === c)!, base: L.solids.find((s) => s.id === b)! }));

    it('nothing looks different: the lintel and the four posts and their caps are their old outlines, drawn as one, no id has moved, and the rules for slide-off tops hold', () => {
      const olds = gate1Tops(bare, dy);
      expect(olds.map((s) => s.tag).sort()).toEqual(['lintel', 'temple-gate-post', 'temple-gate-post', 'temple-gate-post', 'temple-gate-post']);
      expect(caps.length).toBe(5);
      for (const old of olds) {
        const { cap, base } = caps.find((q) => q.base.id === old.id)!;
        expect({ ...base, box: old.box }).toEqual(old);
        expect([cap.tag, cap.material, cap.shape, cap.group, cap.slideTop]).toEqual([COPING.tag, old.material, old.shape, old.group, true]);
        expect(box3(base.box.min.x, base.box.min.y, base.box.min.z, cap.box.max.x, cap.box.max.y, cap.box.max.z)).toEqual(old.box);
        expect([cap.box.min.x, cap.box.min.z, base.box.max.x, base.box.max.z, cap.box.min.y]).toEqual([old.box.min.x, old.box.min.z, old.box.max.x, old.box.max.z, base.box.max.y]);
      }
      const mine = new Set(caps.map((q) => q.cap.id)), changed = new Set(olds.map((s) => s.id));
      // (what is built after them, the new valley's stables, stands as before with its ids that much further on)
      const last = Math.max(...mine);
      expect(L.solids.filter((s) => !mine.has(s.id) && !changed.has(s.id)).map((s) => (s.id > last ? { ...s, id: s.id - mine.size } : s))).toEqual(bare.solids.filter((s) => !changed.has(s.id)));
      const drawn = courtCourses(L.solids);
      for (const old of olds) expect(drawn.find((s) => s.id === old.id)).toEqual(old);
      expect(drawn.some((s) => mine.has(s.id))).toBe(false);
      expect(slideTopProblems(L)).toEqual([]);
      expect(capExitProblems(L, new PhysicsWorld(L)).filter((q) => [...mine].some((id) => q.includes(`${id}`)))).toEqual([]);
    }, T);

    it('let go on it anywhere, still and moving, with every air move he has: no foothold, no rest, unhurt; put back by the game only to where he last stood (`capDrops`)', () => {
      const sim = new Sim(shut(L)), from = { x: 28, y: 0, z: 776 };
      from.y = sim.physics.groundHeight(from.x, from.z, 75 + dy).y;
      const r = capDrops(sim, realPlayer(sim).p, caps.map((q) => q.cap.box), 17, (q) => q.y > 79 + dy, { grid: longForm() ? 0.5 : 1, back: { from, ok: (q) => q.z < GATE1.z0 } });
      console.log(`GATE 1 TOP seed ${seed}: ${r.drops} drops, ${r.touched} touch it, ${r.unplaced} without a clear start, ${r.doubles} double jumps, ${r.footholds.length} footholds, ${r.rescued} put back; faults ${r.faults.length}: ${r.faults.slice(0, 5).join(' | ')}`);
      expect(r.drops).toBeGreaterThan(100);
      expect(r.touched / r.drops).toBeGreaterThan(0.9);
      expect(r.faults).toEqual([]);
    }, T);

    it("gate 1's top sheds to either side; what keeps the player off it is its height (80 m; highest standing place within 40 m 71.5 m)", () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), lintel = caps.find((q) => q.base.tag === 'lintel')!.cap.box;
      let before = 0, inside = 0, other = 0;
      for (let x = lintel.min.x + 0.2; x < lintel.max.x; x += 0.4) for (let z = lintel.min.z + 0.1; z < lintel.max.z; z += 0.2) {
        p.respawn({ x, y: GATE1.top + dy + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 600 && !(p.body.grounded && p.pos.y < 79 + dy); k++) sim.step(emptyInput(), FIXED_DT);
        if (!p.body.grounded || p.pos.y > 79 + dy) other++;
        else if (p.pos.z < (GATE1.z0 + GATE1.z1) / 2) before++;
        else inside++;
      }
      console.log(`GATE 1 TOP seed ${seed}: let go still over the lintel: ${before} come down before the gate, ${inside} inside the drill yard, ${other} neither`);
      expect(other).toBe(0);
      expect(before).toBeGreaterThan(0);
      expect(inside).toBeGreaterThan(0); // (reported, allowed by the lead)
    }, T);

    it('a second opinion on the lock, printed: the highest place he can stand on before the gate (the guard itself is row (1e) in gates.test.ts)', () => {
      const all = places(L, 40), top = (within: number) => all.filter((q) => q.d <= within).reduce((a, q) => (q.y > a.y ? q : a)), say = (q: (typeof all)[number]) => `(${q.x.toFixed(1)}, ${q.y.toFixed(2)}, ${q.z.toFixed(1)}) ${q.what}`;
      console.log(`GATE 1 TOP seed ${seed}: ${all.length} places; the highest within 40 m ${say(top(40))}; within 8 m ${say(top(8))}; by the 8.2 m rule the top must be at ${(top(40).y + 8.2).toFixed(2)}`);
      expect(all.length).toBeGreaterThan(500);
    }, T);
  });
