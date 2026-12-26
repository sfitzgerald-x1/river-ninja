// NOBODY GETS OVER THE KING'S WALL AND UP THE SLOPE BEHIND IT, past his shut seal. The touch search (cee0f40e, 2026-12-26) hops over this wall at (23.5, 16.3, -67.5) and up to
// (20.5, 21.1, -62.5) on seeds that nobody plays; on seed 1, the map that is played, it finds no way. So here the real player tries that very place with his best chains of moves, on the
// finished map of seed 1, built once: from both sides of the wall, at it and along it, and dropped onto its top, which sheds him. (The wall butts into a cliff, 8.4 to 21.0 m;
// its top is at 16.25 m.)
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../ascent/journey';
import { CHAINS, chainStep, DROP_FROM, realPlayer } from '../realTries.testkit';

const T = 1_800_000;
/** up on the slope: standing higher than any place he starts from, and than the wall's top */
const UP = 19.5;
let L: Level;
beforeAll(() => { L = buildJourney(1); }, T);

describe("the King's wall by his court", () => {
  it('from both sides, along it and from its top, the real player never gets up on the slope behind it', () => {
    const wall = L.solids.find((s) => s.tag === 'king-wall' && s.box.min.x > 23 && s.box.max.x < 25 && s.box.max.z > -60 && s.box.min.z < -80)!;
    expect(wall, 'the wall').toBeTruthy();
    expect([wall.slideTop, wall.climbable], 'its top sheds him, its face is no hold').toEqual([true, false]);
    const W = wall.box, f = L.forts.find((q) => q.id === 1)!;
    const tries = (l: Level, block?: Solid) => {
      const sim = new Sim({ ...l, spawns: { ...l.spawns, enemies: [] }, checkpoints: [] }), ph = sim.physics;
      ph.setDynamicSolids([...(f.gate ? [f.gate] : []), ...f.seal!].map((box, i) => ({ id: 990_000 + i, box, material: 'wood' as const, tag: 'gate', slideTop: true })));
      const { p } = realPlayer(sim), rng = new Rng(0x6b77), t = { tries: 0, up: [] as string[], touched: 0, onTop: 0, highest: -1e9, fromBelow: -1e9, starts: '' };
      const starts: { at: Vec3; to: { x: number; z: number }[]; drop?: boolean }[] = [], lost: string[] = [];
      const put = (x: number, z: number, from: number, to: { x: number; z: number }[]) => {
        const y = ph.groundHeight(x, z, from).y;
        const high = y >= UP - 1, wet = y < W.max.y - 1 && !!ph.waterAt(x, z), full = !ph.isFree(box3(x - 0.35, y + 0.1, z - 0.35, x + 0.35, y + 1.75, z + 0.35));
        if (high || wet || full) lost.push(`${high ? 'high' : wet ? 'wet' : 'full'}`); else starts.push({ at: { x, y: y + 0.02, z }, to });
      };
      const mid = (W.min.x + W.max.x) / 2;
      // (straight at it, at the place the search names, at the slope, and along the wall both ways)
      for (const xs of [[-2, 1, 4, 7, 10, 13, 16, 19, 21.5], [26.5, 29, 32, 35]]) for (const x of xs) for (let z = W.min.z - 4; z <= W.max.z + 8; z += 3)
        put(x, z, 14, [{ x: mid, z }, { x: 23.5, z: -67.5 }, { x: 20.5, z: -62.5 }, { x: mid + Math.sign(x - mid) * 0.9, z: z + 14 }, { x: mid + Math.sign(x - mid) * 0.9, z: z - 14 }]);
      const below = starts.length;
      // (dropped onto its top, where nobody can stand, as in every row for such tops: `DROP_FROM`)
      for (let z = W.min.z + 1; z < -67; z += 1) starts.push({ at: { x: mid, y: W.max.y + DROP_FROM, z }, drop: true, to: [{ x: 20.5, z: -62.5 }, { x: mid, z: -62.5 }, { x: mid - 5, z: -62.5 }, { x: mid + 5, z: -62.5 }] });
      if (block) for (const x of [20.2, 21.7]) for (const z of [-71, -69.5]) starts.push({ at: { x, y: block.box.max.y + 0.02, z }, to: [{ x, z: -62.5 }] });
      const n = (k: string) => lost.filter((q) => q === k).length;
      t.starts = `${below} starts below, ${starts.length - below} onto its top${block ? ' and on the block' : ''}; left out ${n('high')} too high, ${n('wet')} in water, ${n('full')} in a solid`;
      for (const { at, to, drop } of starts) for (const chain of CHAINS) for (const mark of to) {
        const yaw = Math.atan2(mark.x - at.x, mark.z - at.z) + rng.range(-0.12, 0.12);
        p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
        if (drop) Object.assign(p.pos, at);
        t.tries++;
        let [met, top] = [false, false];
        for (let k = 0; k < 170; k++) {
          chainStep(sim, p, yaw, k, chain);
          t.highest = Math.max(t.highest, p.pos.y);
          if (at.y < W.max.y - 1) t.fromBelow = Math.max(t.fromBelow, p.pos.y);
          const by = p.pos.x > W.min.x - 0.5 && p.pos.x < W.max.x + 0.5 && p.pos.z > W.min.z - 0.5 && p.pos.z < W.max.z + 0.5;
          met ||= by && p.pos.y > at.y + 1;
          top ||= by && p.pos.y > W.max.y - 0.1;
          // (on the slope: his feet at it, whether it holds him or he slides on it)
          if (p.pos.y > UP && p.pos.y - ph.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.5).y < 0.3) { t.up.push(`from (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}) to (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`); break; }
        }
        if (met) t.touched++;
        if (top) t.onTop++;
      }
      return t;
    };
    const now = tries(L);
    // the control: a plain block beside the wall, 3 m under the cliff's edge, and he gets up from there
    const block: Solid = { id: 990_900, material: 'stone', tag: 'control', box: box3(W.min.x - 4, W.min.y, -72, W.min.x, 18, -60) };
    const eased = tries({ ...L, solids: [...L.solids, block] }, block);
    const say = (t: ReturnType<typeof tries>) => `${t.tries} tries, ${t.up.length} up on the slope ${t.up.slice(0, 3).join(' | ')}, ${t.touched} off the wall's face, ${t.onTop} at its top, highest feet ${t.highest.toFixed(1)}, from below ${t.fromBelow.toFixed(1)}; ${t.starts}`;
    const g = new Sim(L).physics;
    console.log(`KINGWALL seed 1: ${say(now)}; the control: ${say(eased)}; ground at (20.5, -62.5) ${g.terrainHeight(20.5, -62.5).toFixed(1)}, (16.5, -55) ${g.terrainHeight(16.5, -55).toFixed(1)}, wall top ${W.max.y}`);
    expect(now.touched, 'he really comes up against it').toBeGreaterThan(300);
    expect(now.onTop, 'and over its top').toBeGreaterThan(50);
    expect(eased.up.length, 'the control: from the block he gets up').toBeGreaterThan(0);
    expect(now.up.slice(0, 5)).toEqual([]);
  }, T);
});
