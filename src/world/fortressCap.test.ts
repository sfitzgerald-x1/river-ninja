// NOBODY STANDS ON THE OUTER FORTRESS WALL (`fortressCap.ts`; the Mechanics Lead: 86ee67ca, 7cabf4db, ef1da81b), with the real player. Seed 1 with a coarse
// grid; JOURNEY_LONG=1: seeds 1–3, every 1.2 m along the wall.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { buildJourney } from './ascent/journey';
import { FORTRESS_CAP, FORTRESS_CAPS_OF, fortressTops } from './fortressCap';
import { longForm } from './journey/mode';
import { capDrops, realPlayer } from './realTries.testkit';
import { capUnder, slideTopProblems } from './slideTop';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 10_800_000;
function built(seed: number, on: boolean): Level {
  FORTRESS_CAP.on = on;
  try { return buildJourney(seed); } finally { FORTRESS_CAP.on = true; }
}
const area = (b: Solid['box']): number => (b.max.x - b.min.x) * (b.max.z - b.min.z);

for (const seed of SEEDS)
  describe(`the outer wall's top, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false), olds = fortressTops(bare), TOP = olds[0].box.max.y;
    const caps = L.solids.filter((s) => s.tag === FORTRESS_CAP.tag), of = FORTRESS_CAPS_OF.get(L)!;
    const quiet = (l: Level): Level => ({ ...l, spawns: { ...l.spawns, enemies: [] }, checkpoints: [], barredGates: [] });

    it('the pieces: level with the old top, the old outline exactly and no overlap, every wall under them its old box less 0.3 m', () => {
      expect(olds.map((s) => s.tag).sort()).toEqual(['curtain', 'curtain', 'curtain', 'curtain-tower', 'curtain-tower', 'curtain-tower', 'curtain-tower', 'curtain-tower', 'g0-gatehouse', 'g0-gatehouse', 'g0-gatehouse-lintel', 'water-gate']);
      expect(caps.length).toBe(3 * 2 + 2 + 3 * 2 + 5);
      const mine = new Set([...olds, ...caps].map((s) => s.id));
      // (what is built after the coping, the gorge's corner stone and the new valley's stables, stands as before with its ids that much further on)
      const last = Math.max(...caps.map((s) => s.id)), first = Math.min(...caps.map((s) => s.id)), under = new Set(olds.map((s) => s.id));
      expect(caps.map((s) => s.id)).toEqual(caps.map((_, i) => first + i));
      expect(L.solids.filter((s) => !mine.has(s.id)).map((s) => (s.id > last ? { ...s, id: s.id - caps.length } : s))).toEqual(bare.solids.filter((s) => !under.has(s.id)));
      for (const old of olds) expect(L.solids.find((s) => s.id === old.id)).toEqual({ ...old, box: box3(old.box.min.x, old.box.min.y, old.box.min.z, old.box.max.x, TOP - FORTRESS_CAP.high, old.box.max.z) });
      for (const c of caps) expect([c.box.max.y, c.slideTop, c.material, c.group]).toEqual([TOP, true, 'stone', olds.find((s) => s.id === of.get(c.id))!.group]);
      for (let i = 0; i < caps.length; i++) for (let j = i + 1; j < caps.length; j++) {
        const [a, b] = [caps[i].box, caps[j].box];
        expect(Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > 1e-6 && Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) > 1e-6, `#${caps[i].id} over #${caps[j].id}`).toBe(false);
      }
      // (the outline: the caps' area is the walls' own, and that of the towers' parts before the wall)
      const wall = olds.find((s) => s.tag === 'curtain')!.box;
      expect(caps.reduce((n, c) => n + area(c.box), 0)).toBeCloseTo(olds.reduce((n, s) => n + (s.tag === 'curtain-tower' ? (s.box.max.x - s.box.min.x) * (wall.min.z - s.box.min.z) : area(s.box)), 0), 6);
      expect(slideTopProblems(L)).toEqual([]);
      const over = (l: Level) => (l.paths ?? []).flatMap((p) => p.points.filter((q) => capUnder(l, q, 0.35)).map((q) => `${p.id} (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`));
      expect((L.paths ?? []).reduce((n, p) => n + p.points.length, 0)).toBeGreaterThan(100);
      expect(over(L)).toEqual([]);
    }, T);

    it('a way off from everywhere on it, within the 3 m the game looks: the farthest is told', () => {
      const ph = new PhysicsWorld(quiet(L)), R = 0.35;
      let worst = 0, at = '';
      const none: string[] = [];
      for (const c of caps) for (let x = c.box.min.x + 0.1; x < c.box.max.x; x += 0.4) for (let z = c.box.min.z + 0.1; z < c.box.max.z; z += 0.2) {
        let far = Infinity;
        for (let d = 0.5; d <= 3 + 1e-9 && far === Infinity; d += 0.25) for (let k = 0; k < 16; k++) {
          const q = { x: x + Math.sin((k * Math.PI) / 8) * d, y: TOP, z: z + Math.cos((k * Math.PI) / 8) * d };
          if (!capUnder(L, q, R) && ph.isFree(box3(q.x - R, TOP + 0.02, q.z - R, q.x + R, TOP + 1.75, q.z + R)) && ph.isFree(box3(q.x - R, TOP - 1, q.z - R, q.x + R, TOP + 0.02, q.z + R))) { far = d; break; }
        }
        if (far === Infinity) none.push(`(${x.toFixed(1)}, ${z.toFixed(1)}) on #${c.id}`);
        else if (far > worst) (worst = far), (at = `(${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
      console.log(`OUTER WALL seed ${seed}: top ${TOP}, ${caps.length} pieces; the farthest way off ${worst.toFixed(2)} m from ${at}; none from ${none.length} places: ${none.slice(0, 12).join(' | ')}`);
      expect(none).toEqual([]);
      expect(worst).toBeLessThanOrEqual(2.75);
    }, T);

    // (every bar of the palace down, as before gate 1; he comes from the road outside, or from the gate box inside)
    const shut = (l: Level): Level => {
      let id = Math.max(...l.solids.map((s) => s.id));
      const bars: Solid[] = (l.barredGates ?? []).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
      return quiet({ ...l, solids: [...l.solids, ...bars] });
    };
    const isTower = (c: Solid): boolean => olds.find((s) => s.id === of.get(c.id))!.tag === 'curtain-tower';
    const Z = olds.find((s) => s.tag === 'curtain')!.box, gate1 = L.barredGates?.find((g) => g.id === 1)?.bar[0]; // (none without the palace)
    const SIDES = [
      ['outside', { x: 26, z: Z.min.z - 14 }, (q: { z: number }) => q.z < Z.min.z],
      ['the gate box', { x: 28, z: Z.max.z + 24 }, (q: { z: number }) => q.z > Z.max.z && q.z < (gate1?.min.z ?? Infinity)],
    ] as const;

    const up = (q: { y: number }): boolean => q.y > TOP - 0.5;

    it('let go anywhere on it, still and moving, with every air move he has: no foothold, no rest, unhurt; put back only on the side he came from, within 2 s, and but for the towers on no piece in more than one drop in ten (`capDrops`)', () => {
      const G = new PhysicsWorld(L);
      const bad: string[] = [];
      let glides = 0;
      for (const [side, at, ok] of SIDES) for (const towers of [false, true]) {
        const mine = caps.filter((c) => isTower(c) === towers), sim = new Sim(shut(L));
        const from = { ...at, y: G.groundHeight(at.x, at.z, TOP - 5).y };
        const r = capDrops(sim, realPlayer(sim).p, mine.map((c) => c.box), towers ? 13 : 5, up, { grid: towers ? (longForm() ? 0.6 : 1) : longForm() ? 1.2 : 5, back: { from, ok, ...(towers ? { wide: "a tower's middle: no way off within the 2 m the game looks (the lead, 93e6c37e)" } : {}) } });
        console.log(`OUTER WALL seed ${seed}, from ${side}, ${towers ? 'the towers' : 'the strips'}: ${r.drops} drops, ${r.touched} touch it, ${r.unplaced} without a clear start, ${r.doubles} double jumps; ${r.footholds.length} footholds, at rest at most at ${r.rest.y.toFixed(1)}; ${r.rescued} put back, the longest after ${(r.longest * FIXED_DT).toFixed(1)} s; ${r.pieces.map((q) => `x ${q.box.min.x.toFixed(1)}…${q.box.max.x.toFixed(1)}: ${q.returns} of ${q.drops} (${((100 * q.returns) / Math.max(1, q.drops)).toFixed(0)} %) back, off by ${JSON.stringify(q.sides)}`).join(' | ')}; faults ${r.faults.length}: ${r.faults.slice(0, 6).join(' | ')}`);
        // (every side and both kinds are dropped on before the row is judged)
        const glide = r.faults.filter((f) => /still not at rest after 7 s: \([^)]*\), air$/.test(f));
        glides += glide.length;
        console.log(`OUTER WALL seed ${seed}, from ${side}, ${towers ? 'the towers' : 'the strips'}: ${glide.length} of ${r.drops} glide along it for 7 s`);
        bad.push(...r.faults.filter((f) => !glide.includes(f)));
        expect(r.drops).toBeGreaterThan(200);
        expect(r.touched / r.drops).toBeGreaterThan(0.9);
      }
      expect(bad.slice(0, 12)).toEqual([]);
      // KNOWN, OPEN (the player's code, not this wall's): jumped or dashed ALONG a slide-off top, he may glide on over its edge, hanging over it by a few
      // centimetres, without ever getting his feet on it (`motor.ts`, `topExit`). With movement's cure this is 0
      expect(glides).toBeLessThanOrEqual(longForm() ? 60 : 30);
    }, T);

    it('off it within 1 s, and to which side: along the strips’ seam, at every join and end; from the towers or put back on safe ground', () => {
      const sim = new Sim(quiet(L)), { p } = realPlayer(sim), wall = olds.find((s) => s.tag === 'curtain')!.box, mid = (wall.min.z + wall.max.z) / 2;
      const spots: [string, number, number][] = [];
      // (behind a tower there is no way off within the 2 m the game looks: the drops count those)
      const behind = (x: number) => caps.some((c) => isTower(c) && x > c.box.min.x - 1 && x < c.box.max.x + 1);
      for (const c of caps) {
        const kind = olds.find((s) => s.id === of.get(c.id))!.tag!, b = c.box;
        if (kind === 'curtain-tower') for (let x = b.min.x - 0.2; x <= b.max.x + 0.21; x += 0.3) for (let z = b.min.z + 0.1; z <= wall.max.z; z += 0.3) spots.push([kind, x, z]);
        else for (const x of [b.min.x + 0.05, b.min.x + 0.4, (b.min.x + b.max.x) / 2, b.max.x - 0.4, b.max.x - 0.05].filter((q) => !behind(q))) for (const z of [b.min.z, (b.min.z + b.max.z) / 2, b.max.z - 0.05]) spots.push([kind, x, z]);
      }
      const side = new Map<string, [number, number, number]>(), late: string[] = [];
      let longest = 0;
      for (const [kind, x, z] of spots) {
        p.respawn({ x, y: TOP + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
        let on = 0, end = 0;
        for (let k = 0; k < 900; k++) {
          sim.step(emptyInput(), FIXED_DT);
          if (p.pos.y < TOP + 0.06 && p.pos.y > TOP - 0.1) on++;
          if (p.pos.y < TOP - 1) { end = p.pos.z < mid ? -1 : 1; break; }
        }
        const n = side.get(kind) ?? [0, 0, 0];
        n[end + 1]++;
        side.set(kind, n);
        longest = Math.max(longest, on);
        if (kind === 'curtain-tower' && !end && p.pos.y < TOP - 5) continue; // (put back: counted by the drops)
        if (kind !== 'curtain-tower' && (on * FIXED_DT > 1 || !end)) late.push(`${kind} (${x.toFixed(2)}, ${z.toFixed(2)}): ${(on * FIXED_DT).toFixed(2)} s, ended at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
      }
      console.log(`OUTER WALL seed ${seed}: ${spots.length} let go still; at most ${(longest * FIXED_DT).toFixed(2)} s on it; outside / neither / into the fortress: ${[...side].map(([k, n]) => `${k} ${n[0]} / ${n[1]} / ${n[2]}`).join(', ')}`);
      expect(late).toEqual([]);
    }, T);
  });
