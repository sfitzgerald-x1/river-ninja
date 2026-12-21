// THE HOLLOW RONIN's CEMETERY on the real `buildJourney`, seeds 1–3 (cemetery.ts; the lead's collider ruling):
//  - the pieces: 79 haka, 17 lanterns, 14 jizō, 3 trunk columns and the merged low-wall boxes, ONE CONTIGUOUS BLOCK inside
//    leg 4's recorded late range, every solid built before the late phase below it (nothing on main renumbers; later late
//    structures — the forest loop's palisade, the fortress — may follow it: lateOrder.ts);
//  - inside the field, the lane x 26.5…30 beside his court free, nothing below z 481, nothing in or touching his fort's
//    bounds, seal or wards; his gate stair's approach (x 41, z 484…489) far off;
//  - NO WEDGE: no two solids taller than 1.2 m (ours or the ground's, in or beside the field) stand 0.5–1.4 m apart; no
//    piece stands on ground steeper than the 50° physics walk limit;
//  - THE LIP RULE: the slack of every protected top of his court (its seal and wards when sealed, its walls) over our
//    tallest standing places (Phase's lip 6.70 / 6.57 / 5.24 m within 10 / 20 / 38 m), against main's own ground there.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { CEMETERY } from './cemetery';
import { lateBlockProblems } from './lateOrder';

const T = { timeout: 300_000 };
const C = CEMETERY;
const TAGS = new Set(['haka', 'cemetery-lantern', 'jizo', 'cemetery-wall']);
const built = new Map<number, Level>();
const journeyOf = (seed: number): Level => {
  if (!built.has(seed)) built.set(seed, buildJourney(seed));
  return built.get(seed)!;
};
const inField = (b: Box3, m = 0) => b.max.x > C.field.x0 - m && b.min.x < C.field.x1 + m && b.max.z > C.field.z0 - m && b.min.z < C.field.z1 + m;
/** our pieces: the tagged stones and the three trunk columns we add (the last 'trunk' solids at the trunk data's spots) */
const ours = (L: Level): Solid[] => {
  const lastIds = L.solids.filter((q) => TAGS.has(q.tag ?? '')).map((q) => q.id);
  const from = Math.min(...lastIds);
  return L.solids.filter((q) => q.id >= from && inField(q.box) && (TAGS.has(q.tag ?? '') || q.tag === 'trunk'));
};
const gapXZ = (a: Box3, b: Box3) => Math.max(Math.max(a.min.x - b.max.x, b.min.x - a.max.x), Math.max(a.min.z - b.max.z, b.min.z - a.max.z));
const lip = (d: number) => (d <= 10 ? 6.7 : d <= 20 ? 6.57 : d <= 38 ? 5.24 : -1e9);
const distXZ = (a: Box3, b: Box3) => Math.hypot(Math.max(a.min.x - b.max.x, b.min.x - a.max.x, 0), Math.max(a.min.z - b.max.z, b.min.z - a.max.z, 0));

describe("the Hollow Ronin's cemetery", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the pieces, their ids, the field and his court kept, no wedge`, T, () => {
      const L = journeyOf(seed);
      const hf = new Heightfield(L.terrain);
      const mine = ours(L);
      const by = (t: string) => mine.filter((q) => q.tag === t).length;
      const ids = mine.map((q) => q.id);
      const others = L.solids.filter((q) => !ids.includes(q.id));
      const maxOther = Math.max(...others.map((q) => q.id));
      console.log(`CEMETERY seed ${seed}: ${mine.length} solids (haka ${by('haka')}, lanterns ${by('cemetery-lantern')}, jizō ${by('jizo')}, wall boxes ${by('cemetery-wall')}, trunks ${by('trunk')}); ids ${Math.min(...ids)}…${Math.max(...ids)} (every other solid ≤ ${maxOther}); level solids ${L.solids.length}`);
      expect([by('haka'), by('cemetery-lantern'), by('jizo'), by('trunk')]).toEqual([79, 17, 14, 3]);
      expect(lateBlockProblems(L, mine)).toEqual([]);
      // the field, the lane, z 481, his fort
      const A3 = L.forts[2];
      const guarded: Box3[] = [A3.bounds, ...(A3.seal ?? []), ...(A3.wards ?? [])];
      for (const q of mine) {
        expect(q.box.max.x).toBeLessThanOrEqual(C.field.x1 + 1e-6);
        expect(q.box.min.z).toBeGreaterThanOrEqual(C.field.z0 - 1e-6);
        expect(q.box.min.x).toBeGreaterThanOrEqual(C.field.x0 - 1e-6);
        expect(q.box.max.z).toBeLessThanOrEqual(C.field.z1 + 1e-6);
        for (const g of guarded) expect(gapXZ(q.box, g)).toBeGreaterThan(0);
      }
      // no wedge: tall pieces (over 1.2 m above the ground at their centre), ours and the ground's in / beside the field
      const tall = (q: Solid) => q.box.max.y - hf.height((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2) > 1.2;
      const near = L.solids.filter((q) => inField(q.box, 2) && tall(q));
      const pairs: string[] = [];
      for (const a of mine.filter(tall))
        for (const b of near) {
          if (b.id <= a.id && ids.includes(b.id)) continue;
          if (a.id === b.id) continue;
          const g = gapXZ(a.box, b.box);
          if (g >= 0.5 && g <= 1.4) pairs.push(`${a.tag} ${a.id} – ${b.tag ?? b.material} ${b.id}: ${g.toFixed(2)} m`);
        }
      // no piece on ground steeper than the physics walk limit (50°): its footprint's corners and centre
      const steep: string[] = [];
      for (const q of mine) {
        const pts: [number, number][] = [[q.box.min.x, q.box.min.z], [q.box.max.x, q.box.min.z], [q.box.min.x, q.box.max.z], [q.box.max.x, q.box.max.z], [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2]];
        const s = Math.max(...pts.map(([x, z]) => hf.slopeDeg(x, z)));
        if (s > 50) steep.push(`${q.tag} ${q.id} on ${s.toFixed(0)}°`);
      }
      const tallestTop = (t: string) => Math.max(...mine.filter((q) => q.tag === t).map((q) => q.box.max.y - hf.height((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2)));
      console.log(`CEMETERY seed ${seed}: tall pairs 0.5–1.4 m apart: ${pairs.length}${pairs.length ? ' — ' + pairs.slice(0, 6).join('; ') : ''}; on steep ground: ${steep.length}${steep.length ? ' — ' + steep.join(', ') : ''}; tallest above ground: haka ${tallestTop('haka').toFixed(2)}, lantern ${tallestTop('cemetery-lantern').toFixed(2)}, jizō ${tallestTop('jizo').toFixed(2)}, wall ${tallestTop('cemetery-wall').toFixed(2)}, trunk ${tallestTop('trunk').toFixed(2)}`);
      // (pieces moved TOGETHER, < 0.5 m apart, make one wider standing place: its tallest top above the ground; the lead's note)
      let touchTop = 0;
      let touchN = 0;
      const tallMine = mine.filter(tall);
      for (const a of tallMine)
        for (const b of tallMine)
          if (a.id < b.id && gapXZ(a.box, b.box) < 0.5) {
            touchN++;
            touchTop = Math.max(touchTop, Math.max(a.box.max.y, b.box.max.y) - hf.height(((a.box.min.x + b.box.max.x) / 2), ((a.box.min.z + b.box.max.z) / 2)));
          }
      const leg3 = L.solids.filter((q) => q.leg === 3).length;
      console.log(`CEMETERY seed ${seed}: touching tall pairs (< 0.5 m) ${touchN}, their tallest top ${touchTop.toFixed(2)} m above the ground; leg 3 solids ${leg3} (cap 1,300); level solids ${L.solids.length}`);
      expect(pairs).toEqual([]);
      expect(steep).toEqual([]);
    });

  it('seed 1: THE LIP RULE: every protected top of his court over our tallest standing places, against main\'s ground', T, () => {
    const L = journeyOf(1);
    const hf = new Heightfield(L.terrain);
    const mine = ours(L);
    const A3 = L.forts[2];
    // protected: his seal and wards (solid when sealed) and his court's own solids above its low walls (≥ 56)
    const prot: { what: string; box: Box3 }[] = [
      ...(A3.seal ?? []).map((b, i) => ({ what: `seal ${i}`, box: b })),
      ...(A3.wards ?? []).map((b, i) => ({ what: `ward ${i}`, box: b })),
      ...L.solids.filter((q) => !mine.includes(q) && q.box.max.y >= 56 && gapXZ(q.box, A3.bounds) <= 0).map((q) => ({ what: `${q.tag ?? q.material} ${q.id}`, box: q.box })),
    ];
    const rows: { s: number; line: string; ground: number }[] = [];
    for (const p of prot) {
      let worst = { s: 1e9, q: null as Solid | null, d: 0 };
      for (const q of mine) {
        const d = distXZ(q.box, p.box);
        const s = p.box.max.y - (q.box.max.y + lip(d));
        if (s < worst.s) worst = { s, q, d };
      }
      if (!worst.q) continue;
      // main's own ground at the same spot (the piece's footprint centre): the same reach without the piece
      const cx = (worst.q.box.min.x + worst.q.box.max.x) / 2, cz = (worst.q.box.min.z + worst.q.box.max.z) / 2;
      const g = p.box.max.y - (hf.height(cx, cz) + lip(worst.d));
      rows.push({ s: worst.s, ground: g, line: `${p.what} (top ${p.box.max.y.toFixed(2)}) ← ${worst.q.tag} ${worst.q.id} (top ${worst.q.box.max.y.toFixed(2)}) at ${worst.d.toFixed(1)} m: slack ${worst.s.toFixed(2)} (main's ground there ${g.toFixed(2)})` });
    }
    rows.sort((a, b) => a.s - b.s);
    // (a top main's own ground already reaches — slack < 0 from the ground there — is not a protected top: his court's low
    // walls are reached from the ground today, the lead's note)
    const reached = rows.filter((r) => r.ground < 0);
    const kept = rows.filter((r) => r.ground >= 0);
    console.log(`CEMETERY LIP seed 1: ${prot.length} tops of his court; ${reached.length} already reached from main's ground (${reached.map((r) => r.line.split(' (')[0]).join(', ')}); the tightest three protected:\n  ${kept.slice(0, 3).map((r) => r.line).join('\n  ')}`);
    // a new top may not bring a protected top within reach that main's ground does not: slack ≥ 1.5, or no worse than
    // the ground's own there
    for (const r of kept) if (r.s < 1.5) expect(r.s).toBeGreaterThanOrEqual(Math.min(1.5, r.ground) - 1e-6);
  });
});
