// NOBODY GETS PAST A SHUT GATE OVER THE NEW TORII (`toriiSolid.ts`: posts and a beam where the drawn torii had none). Two of them stand near a boss's gate: the Hollow Ronin's, 7 m
// before his gate, and the first of the three on the pond's stair, 25 m BEHIND the King's seal. The real player with his best chains of moves, on the finished map (seed 1, built once).
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../ascent/journey';
import { CHAINS, chainStep, realPlayer } from '../realTries.testkit';
import { TORII_SOLID as W } from './toriiSolid';

const T = 1_200_000;
let L: Level;
beforeAll(() => { L = buildJourney(1); }, T);

const isNew = (s: Solid) => (s.id <= W.firstId && s.id >= W.lastId) || s.tag === 'ronin-post';
const inside = (p: Vec3, b: Box3, top: number) => p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z && p.y < top;
interface Told { tries: number; past: string[]; met: number; over: number; highest: number }
/** every chain from every start, `aims` times each at one of the marks in turn; `past`: where he got to that he must not */
function flights(l: Level, shut: Box3[], starts: Vec3[], marks: { x: number; z: number }[], aims: number, past: (p: Vec3) => boolean): Told {
  const sim = new Sim({ ...l, spawns: { ...l.spawns, enemies: [] }, checkpoints: [] });
  sim.physics.setDynamicSolids(shut.map((box, i) => ({ id: 990_000 + i, box, material: 'wood' as const, tag: 'gate', slideTop: true })));
  const { p } = realPlayer(sim);
  const pieces = L.solids.filter(isNew);
  const rng = new Rng(0x7031);
  const out: Told = { tries: 0, past: [], met: 0, over: 0, highest: -1e9 };
  for (const at of starts) for (const chain of CHAINS) for (let a = 0; a < aims; a++) {
    const to = marks[a % marks.length], yaw = Math.atan2(to.x - at.x, to.z - at.z) + rng.range(-0.12, 0.12);
    p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
    out.tries++;
    let [met, over] = [false, false];
    for (let k = 0; k < 170; k++) {
      chainStep(sim, p, yaw, k, chain);
      out.highest = Math.max(out.highest, p.pos.y);
      for (const { tag, box: b } of pieces) {
        if (p.pos.x < b.min.x - 0.45 || p.pos.x > b.max.x + 0.45 || p.pos.z < b.min.z - 0.45 || p.pos.z > b.max.z + 0.45) continue;
        met ||= p.pos.y < b.max.y && p.pos.y + 1.7 > b.min.y;
        over ||= tag === 'torii-top' && p.pos.y > b.max.y - 0.15;
      }
      if (past(p.pos)) { out.past.push(`from (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}) to (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`); break; }
    }
    if (met) out.met++;
    if (over) out.over++;
  }
  return out;
}
const free = (l: Level, x0: number, x1: number, z0: number, z1: number, step: number, y: number): Vec3[] => {
  const ph = new Sim(l).physics, out: Vec3[] = [];
  for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) {
    const g = ph.groundHeight(x, z, y + 3).y;
    if (Math.abs(g - y) < 3.5 && !ph.waterAt(x, z) && ph.isFree(box3(x - 0.35, g + 0.1, z - 0.35, x + 0.35, g + 1.75, z + 0.35))) out.push({ x, y: g + 0.02, z });
  }
  return out;
};
const say = (t: Told) => `${t.tries} tries, ${t.past.length} past, ${t.met} came up against a new piece, ${t.over} got onto a beam, highest feet ${t.highest.toFixed(1)}`;

describe('the new torii and the shut gates', () => {
  it("the Hollow Ronin's: from all round the torii before his gate nobody gets into his court while it is shut", () => {
    const f = L.forts.find((q) => q.id === 3)!, g = f.gate!, gx = (g.min.x + g.max.x) / 2;
    const d = L.decor.find((q) => q.kind === 'torii' && q.tag === 'ronin' && Math.hypot(q.pos.x - gx, q.pos.z - g.min.z) < 12)!;
    const wards = (f as { wards?: Box3[] }).wards ?? [];
    const starts = free(L, d.pos.x - 14, d.pos.x + 14, d.pos.z - 16, g.min.z - 1.2, 2, d.pos.y);
    expect(starts.length).toBeGreaterThan(60);
    // (at the torii's middle, at a post of it, over it at the gatehouse, at the walls on either side)
    const marks = [d.pos, { x: d.pos.x - 2.3, z: d.pos.z }, { x: gx, z: g.max.z + 4 }, { x: gx - 9, z: g.max.z }, { x: gx + 9, z: g.max.z }];
    const into = (p: Vec3) => inside(p, f.courtyard, g.max.y + 4);
    const now = flights(L, [g, ...f.seal!, ...wards], starts, marks, 5, into);
    const bare = flights({ ...L, solids: L.solids.filter((s) => !isNew(s)) }, [g, ...f.seal!, ...wards], starts, marks, 5, into);
    const open = flights(L, [...f.seal!], starts, marks, 5, into);
    console.log(`TORII, the Ronin's gate shut, with it: ${say(now)}; without it: ${say(bare)}; the gate open: ${say(open)}; gatehouse top ${Math.max(...L.solids.filter((s) => s.tag?.startsWith('gatehouse') && Math.abs(s.box.min.z - g.min.z) < 3).map((s) => s.box.max.y)).toFixed(1)}`);
    expect(now.met, 'he really comes up against the new posts and the beam').toBeGreaterThan(100);
    expect(now.highest - bare.highest, 'they lift him no higher than he got without them').toBeLessThan(0.5);
    expect(open.past.length, 'the control: through the open gate he gets in').toBeGreaterThan(20);
    expect(now.past.slice(0, 5)).toEqual([]);
  }, T);

  it("the King's: before his shut seal nobody even reaches the torii on the stair behind it", () => {
    const S = L.forts.find((q) => q.id === 1)!.seal!.at(-1)!, sx = (S.min.x + S.max.x) / 2;
    const nearest = Math.min(...L.solids.filter(isNew).filter((s) => s.box.max.z < 0).map((s) => s.box.min.z));
    expect(nearest - S.max.z, 'they stand behind it').toBeGreaterThan(20);
    const starts = free(L, S.min.x - 8, S.max.x + 8, S.min.z - 20, S.min.z - 1.2, 1.5, 8); // (the stair climbs to it from 6 to 10.6 m)
    expect(starts.length).toBeGreaterThan(30);
    const marks = [{ x: sx, z: S.max.z + 10 }, { x: S.min.x - 1, z: S.max.z + 6 }, { x: S.max.x + 1, z: S.max.z + 6 }];
    // (behind it: on the stair, at its height. The bank beside the rock, 10 m east and 4 m lower, is still the fort's outside)
    const beyond = (p: Vec3) => p.z > S.max.z + 0.6 && p.x > S.min.x - 1 && p.x < S.max.x + 1 && p.y > S.min.y - 0.5;
    const [now, open] = [flights(L, L.forts.find((q) => q.id === 1)!.seal!, starts, marks, 3, beyond), flights(L, [], starts, marks, 3, beyond)];
    console.log(`TORII, the King's seal shut: ${say(now)}; open: ${say(open)}`);
    expect(open.past.length, 'the control: with the seal open he gets through').toBeGreaterThan(20);
    expect([now.past.slice(0, 5), now.met]).toEqual([[], 0]);
  }, T);
});
