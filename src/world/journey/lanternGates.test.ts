// NOBODY GETS OUT OF THE HOLLOW RONIN'S COURT OVER A LANTERN (`lanternBodies.ts`), with his gate, his wards and his exit shut: four of the new bodies stand in it, others round it
// within 60 m of his exit. The real player with his best chains of moves, on the finished map (seed 1, built once), with the bodies and without them.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../ascent/journey';
import { CHAINS, chainStep, realPlayer } from '../realTries.testkit';
import { isLanternBody } from './lanternBodies';

const T = 1_200_000;
let L: Level;
beforeAll(() => { L = buildJourney(1); }, T);

describe('the lanterns and the shut court', () => {
  it('from every lantern in his court, and from all over it, nobody gets out while it is shut', () => {
    const f = L.forts.find((q) => q.id === 3)!, C = f.courtyard, B = f.bounds, floor = C.min.y + 0.5;
    const wards = (f as { wards?: Box3[] }).wards ?? [];
    const lamps = L.solids.filter((s) => isLanternBody(s) && s.box.min.x > C.min.x && s.box.max.x < C.max.x && s.box.min.z > C.min.z && s.box.max.z < C.max.z);
    expect(lamps.length, 'the lanterns in his court').toBe(4);
    const out = (p: Vec3) => p.x < B.min.x - 0.5 || p.x > B.max.x + 0.5 || p.z < B.min.z - 0.5 || p.z > B.max.z + 0.5;
    const flights = (l: Level, shut: Box3[]) => {
      const sim = new Sim({ ...l, spawns: { ...l.spawns, enemies: [] }, checkpoints: [] }), ph = sim.physics;
      ph.setDynamicSolids(shut.map((box, i) => ({ id: 990_000 + i, box, material: 'wood' as const, tag: 'gate', slideTop: true })));
      const { p } = realPlayer(sim), rng = new Rng(0x1a47);
      const t = { tries: 0, out: [] as string[], met: 0, highest: -1e9 };
      const starts: { at: Vec3; to: { x: number; z: number }[] }[] = [];
      const put = (x: number, z: number, to: { x: number; z: number }[]) => { const y = ph.groundHeight(x, z, floor + 3).y; if (ph.isFree(box3(x - 0.35, y + 0.1, z - 0.35, x + 0.35, y + 1.75, z + 0.35))) starts.push({ at: { x, y: y + 0.02, z }, to }); };
      // (round each lantern, over it and on in the same line: twelve ways, from two distances)
      for (const s of lamps) { const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]; for (const r of [2.5, 6]) for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; put(x + Math.sin(a) * r, z + Math.cos(a) * r, [{ x, z }, { x, z }]); } }
      // (and from all over the court at its four sides)
      for (let x = C.min.x + 2; x < C.max.x - 1; x += 4) for (let z = C.min.z + 2; z < C.max.z - 1; z += 4) put(x, z, [{ x: C.min.x - 6, z }, { x: C.max.x + 6, z }, { x, z: C.min.z - 6 }, { x, z: C.max.z + 6 }]);
      for (const { at, to } of starts) for (const chain of CHAINS) for (const mark of to) {
        const yaw = Math.atan2(mark.x - at.x, mark.z - at.z) + rng.range(-0.12, 0.12);
        p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
        t.tries++;
        let met = false;
        for (let k = 0; k < 170; k++) {
          chainStep(sim, p, yaw, k, chain);
          t.highest = Math.max(t.highest, p.pos.y);
          met ||= lamps.some(({ box: b }) => p.pos.x > b.min.x - 0.45 && p.pos.x < b.max.x + 0.45 && p.pos.z > b.min.z - 0.45 && p.pos.z < b.max.z + 0.45 && p.pos.y < b.max.y + 0.3);
          if (out(p.pos)) { t.out.push(`from (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}) to (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`); break; }
        }
        if (met) t.met++;
      }
      return t;
    };
    const shut = [f.gate!, ...f.seal!, ...wards];
    const now = flights(L, shut), bare = flights({ ...L, solids: L.solids.filter((s) => !isLanternBody(s)) }, shut), open = flights(L, []);
    const say = (t: ReturnType<typeof flights>) => `${t.tries} tries, ${t.out.length} out, ${t.met} came up against a lantern, highest feet ${t.highest.toFixed(1)}`;
    console.log(`LANTERNS, his court shut, with them: ${say(now)}; without: ${say(bare)}; everything open: ${say(open)}; his wards up to ${Math.max(...wards.map((w) => w.max.y)).toFixed(1)}`);
    expect(now.met, 'he really comes up against them').toBeGreaterThan(100);
    expect(open.out.length, 'the control: with everything open he gets out').toBeGreaterThan(20);
    expect(now.out.slice(0, 5)).toEqual([]);
    expect(now.highest - bare.highest, 'they lift him no higher').toBeLessThan(0.5);
  }, T);
});
