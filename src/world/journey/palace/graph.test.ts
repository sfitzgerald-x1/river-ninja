// `fortGraph(level)` (I-1 (G)): the palace's spaces and links for the enemies coder — every link joins two known spaces and its
// opening touches both; every wall-walk has a built way up from its own court (`walk` edges; both ends where it runs over 30 m);
// the main way, the walks, the gorge way and the terrace face are paths in the graph; every space is reached from the gate box;
// nothing but his doors' gate enters his hall; today's layout has no palace.
import { describe, expect, it } from 'vitest';
import { buildAscent } from '../../ascent/build';
import { buildJourney } from '../../ascent/journey';
import { fortGraph } from '../../index';
import { longForm } from '../mode';
import { hallIsFirst } from './hallIsFirst';
import { courtStands } from './templeCourt';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 1_800_000 };

describe('fortGraph (I-1 (G))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L = buildJourney(seed);
      const g = fortGraph(L);
      const ids = new Map(g.spaces.map((s) => [s.id, s]));
      expect(ids.size).toBe(g.spaces.length);
      const near = (a: { min: { x: number; z: number }; max: { x: number; z: number } }, b: typeof a, m: number) => a.min.x <= b.max.x + m && b.min.x <= a.max.x + m && a.min.z <= b.max.z + m && b.min.z <= a.max.z + m;
      const bad: string[] = [];
      for (const l of g.links) {
        const A = ids.get(l.a), B = ids.get(l.b);
        if (!A || !B) { bad.push(`${l.a}–${l.b}: unknown space`); continue; }
        if (l.kind === 'climb') continue;
        for (const S of [A, B]) if (!(S.parts ?? [S.box]).some((p) => near(p, l.at, 1.6))) bad.push(`${l.a}–${l.b} (${l.kind}): its opening is not at ${S.id}`);
      }
      expect(bad).toEqual([]);
      // EVERY WALL-WALK HAS A BUILT WAY UP FROM ITS OWN COURT (both ends where it runs over 30 m, but W3 with the hall before the lane)
      const walks = g.links.filter((l) => l.kind === 'walk');
      console.log(`GRAPH seed ${seed}: ${g.spaces.length} spaces, ${g.links.length} links; walks: ${walks.map((l) => `${l.a}→${l.b} x ${l.at.min.x.toFixed(1)}…${l.at.max.x.toFixed(1)} z ${l.at.min.z.toFixed(1)}…${l.at.max.z.toFixed(1)}`).join('; ')}`);
      const own: Record<string, string> = courtStands(L) ? { W1: 'KD', W2: 'KD', W3: 'K3', W5: 'HALL' } : { W1: 'KD', W2: 'KD', W3: 'K3', W4: 'K5', W5: 'HALL' };
      for (const [w, court] of Object.entries(own)) {
        const ups = walks.filter((l) => l.b === w && l.a === court);
        expect(ups.length, `${w} from ${court}`).toBeGreaterThanOrEqual(1);
        const W = ids.get(w)!;
        const span = Math.max(W.box.max.x - W.box.min.x, W.box.max.z - W.box.min.z);
        // (with the hall before the lane W3's west flight is gone: it stood where the hall's way out comes down. One way up is left, at x 16)
        if (span > 30 && !(w === 'W3' && hallIsFirst(L))) {
          const xs = ups.map((l) => (l.at.min.x + l.at.max.x) / 2), zs = ups.map((l) => (l.at.min.z + l.at.max.z) / 2);
          const spread = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
          expect(spread, `${w}'s ways up span its length`).toBeGreaterThan(span / 2);
        }
      }
      // THE WAYS ARE PATHS (consecutive spaces linked; the gorge's K5 → K9 by its `climb`), EVERY SPACE REACHED FROM K0
      const linked = (a: string, b: string, kinds: string[]) => g.links.some((l) => kinds.includes(l.kind) && ((l.a === a && l.b === b) || (l.a === b && l.b === a)));
      const walkable = ['gate', 'door', 'open'];
      for (const [name, way, kinds] of [['main', g.ways.main, walkable], ['gorge', g.ways.gorge, [...walkable, 'climb']], ['terrace', g.ways.terrace, [...walkable, 'climb']]] as [string, string[], string[]][])
        for (let i = 1; i < way.length; i++) expect(linked(way[i - 1], way[i], kinds), `${name}: ${way[i - 1]} → ${way[i]}`).toBe(true);
      const seen = new Set(['K0']), q = ['K0'];
      while (q.length) { const s = q.pop()!; for (const l of g.links) for (const [x, y] of [[l.a, l.b], [l.b, l.a]]) if (x === s && !seen.has(y)) { seen.add(y); q.push(y); } }
      // (the east ward: its brook door is walled up, he only gets in and out by a jump over the water yard's wall: gates.test.ts (11))
      expect(g.spaces.filter((s) => !seen.has(s.id)).map((s) => s.id)).toEqual(['EW']);
      // HIS HALL: entered only by his doors' gate
      expect(g.links.filter((l) => l.a === 'BOSS' || l.b === 'BOSS').map((l) => `${l.a}–${l.b} ${l.kind} ${l.barred?.gate}`)).toEqual(['K8–BOSS gate G8']);
      // THE BARRED GATES (I-2's records): with the garden on, G-COURT replaces G5/G6 (drawbridge & alleys shut by withCourt; G-H is the hall's way out)
      const wantGates = courtStands(L)
        ? ['G-COURT', 'G-D', 'G-H', 'G-SANMON', 'G3', 'G8', 'W1-DOOR', 'W2-DOOR']
        : ['G-D', 'G-H', 'G-SANMON', 'G3', 'G5', 'G6', 'G8', 'W1-DOOR', 'W2-DOOR', ...(hallIsFirst(L) ? [] : ['W4-DOOR'])];
      expect(g.links.filter((l) => l.barred).map((l) => l.barred!.gate).sort()).toEqual(wantGates);
    });
  it("today's layout has no palace", T, () => {
    expect(fortGraph(buildAscent(1)).spaces).toEqual([]);
  });
});
