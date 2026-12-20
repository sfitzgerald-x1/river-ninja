// INSIDE HER SEAL BOX, EVERY STANDABLE PLACE IS HER FLOOR, A WALL TOP OR A PLINTH TOP (the lead's ruling, after the
// gate-nudge sweep found a wedge at her north-east corner on the journey).
//
// Her `sealInside` is her fort's footprint (x −37 … −3; z 0 … 31 today, 216 … 247 on the journey): a player anywhere in it
// counts as inside her fight (her leash, her meteor). So everything a body can rest on inside it must be a place her
// fight answers. A REAL body is dropped at every 0.25 m point of the box's rim — the 0.5 m bands along all four sides and
// the whole 2 m north strip, everything outside her court floor's rectangle — and left to settle (0.5 s), with her gate
// and fire walls down and then solid. Where it comes to rest grounded, it must be:
//   · HER FLOOR: ground within floor + 1.6 m (inside her fire-wall line, joined to her court: the east opening's band and
//     the north strip's east end rise to floor + 1.44 / + 1.51 on the journey — her line and ring reach a body below
//     1.8 m, so those are floor; if any of it ever rises past 1.8 m it becomes a seat her fight cannot hit);
//   · A WALL TOP (her temple walls and their end posts);
//   · A PLINTH TOP.
// The high tops inside the box (the pavilion's roof, the gatehouse and its lintel, the front crown, the strip wall) stand
// ≥ floor + 12, out of reach from anything above (floor + 1.6 + the kit's 6.7 m lip + 0.8 = floor + 9.1).
// THE WEDGE IS GONE (journey only): at (−3.34, 246.76) a 76–80° terrain face rose from 30 to 39.6 between her east and
// north fire walls, and a body placed there with her walls UP was held (y 38.65, not grounded). The terrain coder brought
// those cells (x −4 … −3, z 245.5 … 247) down to her floor (rn/terrain-palace, the lead's option 3): a body placed there
// now comes to rest on her floor with her walls down AND up. Pinned, so a later change cannot bring the wedge back.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { longForm } from '../journey/mode';

const T = { timeout: 1_800_000 };
type Motor = { pos: { x: number; y: number; z: number }; vel?: { x: number; y: number; z: number }; grounded: boolean };
const FLOOR_RISE = 1.6; // (her floor class)
const SEAT = 1.8; // (her line and ring reach a body below this — NOTE: with the low-fire change coming this becomes 0.6 m above
// the terrain under the feet; the margin test is restated then)
const HIGH = 12; // (the named high tops stand at least this over her floor)
const HIGH_TAGS = /^(crimson-pavilion|gatehouse|gatehouse-lintel|palace-crown|palace-wall)$/;

function withWalls(level: Level, up: boolean): Level {
  const l = structuredClone(level);
  if (!up) return l;
  const f = l.forts.find((q) => q.id === 2)!;
  let id = Math.max(...l.solids.map((s) => s.id)) + 1;
  for (const w of [f.gate!, ...((f as { wards?: Box3[] }).wards ?? [])]) l.solids.push({ id: id++, box: structuredClone(w), material: 'stone', tag: 'ward', group: 2 });
  return l;
}

/** Every grounded resting place on the box's rim (real body, 0.25 m grid), classified. */
function survey(level: Level, up: boolean) {
  const f = level.forts.find((q) => q.id === 2)!;
  const S = f.sealInside!, C = f.courtyard;
  const floor = C.min.y + 0.5;
  const l = withWalls(level, up);
  const sim = new Sim(l);
  const p = createPlayer({ spawn: { x: (S.min.x + S.max.x) / 2, y: floor + 1, z: (S.min.z + S.max.z) / 2 }, yaw: 0 });
  sim.add(p);
  const m = (p as unknown as { motor: Motor }).motor;
  const inp = emptyInput();
  const wallTop = new Set(level.solids.filter((s) => (s.tag === 'temple-wall' || s.tag === 'wall-post') && s.group === 102).map((s) => s.id));
  const plinth = new Set(level.solids.filter((s) => s.tag === 'plinth' && s.group === 102).map((s) => s.id));
  const rim = (x: number, z: number) => x < S.min.x + 0.5 || x > S.max.x - 0.5 || z < S.min.z + 0.5 || z > S.max.z - 2;
  const odd: string[] = [];
  let floorHi = { y: -Infinity, at: '' };
  for (let x = S.min.x + 0.125; x < S.max.x; x += 0.25)
    for (let z = S.min.z + 0.125; z < S.max.z; z += 0.25) {
      if (!rim(x, z)) continue;
      let top = sim.physics.terrain.height(x, z);
      for (const s of l.solids) if (x >= s.box.min.x - 0.35 && x <= s.box.max.x + 0.35 && z >= s.box.min.z - 0.35 && z <= s.box.max.z + 0.35 && s.box.max.y < floor + 8) top = Math.max(top, s.box.max.y);
      Object.assign(m.pos, { x, y: top + 0.3, z });
      if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
      for (let k = 0; k < 30; k++) sim.step(inp, FIXED_DT);
      if (!m.grounded || Math.hypot(m.pos.x - x, m.pos.z - z) > 0.4) continue;
      const { x: px, y: py, z: pz } = m.pos;
      if (px < S.min.x || px > S.max.x || pz < S.min.z || pz > S.max.z) continue;
      const under = level.solids.find((s) => px >= s.box.min.x - 0.36 && px <= s.box.max.x + 0.36 && pz >= s.box.min.z - 0.36 && pz <= s.box.max.z + 0.36 && Math.abs(s.box.max.y - py) < 0.08);
      if (under && (wallTop.has(under.id) || plinth.has(under.id))) continue;
      if (!under || under.tag === 'ward') {
        // ground (or her gate's doorway): her floor if within floor + FLOOR_RISE
        if (py - floor <= FLOOR_RISE + 1e-6) {
          if (py > floorHi.y) floorHi = { y: py, at: `(${px.toFixed(2)}, ${py.toFixed(2)}, ${pz.toFixed(2)})` };
          continue;
        }
      }
      odd.push(`${under ? `${under.tag}#${under.id}` : 'terrain'} at (${px.toFixed(2)}, ${py.toFixed(2)}, ${pz.toFixed(2)}) = floor + ${(py - floor).toFixed(2)}`);
    }
  return { odd, floor, floorHi };
}

// (CI time, the lead: by DEFAULT the journey on seed 1 — the launch level, the seed the game ships — with her walls down and
// up, and the wedge pin; today's layout and seeds 2–3 run in the LONG FORM only, `JOURNEY_LONG=1`: the lead's gates and the
// nightly run them)
const CASES: [string, (s: number) => Level, number][] = [['the journey', (s) => buildJourney(s), 1]];
if (longForm()) for (const [n, b] of [['today', (s: number) => buildAscent(s)], ['the journey', (s: number) => buildJourney(s)]] as const) for (const sd of [1, 2, 3]) if (!(n === 'the journey' && sd === 1)) CASES.push([n, b, sd]);

describe("her seal box: every standable place inside it is her floor, a wall top or a plinth top", () => {
  for (const [lname, build, seed] of CASES)
      it(`${lname}, seed ${seed}`, T, () => {
        const level = build(seed);
        const f = level.forts.find((q) => q.id === 2)!;
        const S = f.sealInside!;
        const floor = f.courtyard.min.y + 0.5;
        for (const up of [false, true]) {
          const r = survey(level, up);
          console.log(`seal box ${lname} seed ${seed}, walls ${up ? 'UP' : 'down'}: ${r.odd.length} odd places; her floor's highest standable point ${r.floorHi.at} = floor + ${(r.floorHi.y - floor).toFixed(2)} (seat limit ${SEAT}: margin ${(SEAT - (r.floorHi.y - floor)).toFixed(2)} m)`);
          expect(r.odd, r.odd.slice(0, 6).join('; ')).toEqual([]);
          expect(r.floorHi.y - floor).toBeLessThan(SEAT);
        }
        // the high tops inside the box: ≥ floor + 12 (nobody inside reaches them)
        const high = level.solids.filter((s) => HIGH_TAGS.test(s.tag ?? '') && s.box.max.x > S.min.x && s.box.min.x < S.max.x && s.box.max.z > S.min.z && s.box.min.z < S.max.z);
        expect(high.length).toBeGreaterThan(0);
        for (const s of high) expect(s.box.max.y - floor, `${s.tag} ${s.id}`).toBeGreaterThanOrEqual(HIGH - 1e-6);
      });

  it('the journey: her north-east corner has NO WEDGE (a body placed at the old wedge comes to rest on her floor, her walls down and up)', T, () => {
    const level = buildJourney(1);
    const floor = level.forts.find((q) => q.id === 2)!.courtyard.min.y + 0.5;
    const place = (up: boolean) => {
      const sim = new Sim(withWalls(level, up));
      // (at the old wedge, the body clear of both fire walls: its radius 0.35 inside x −3 and z 247 — a body placed overlapping
      // a fire wall is pushed out through it, which is not a place a player can be)
      const p = createPlayer({ spawn: { x: -3.36, y: 36.7, z: 246.6 }, yaw: 0 });
      sim.add(p);
      const m = (p as unknown as { motor: Motor }).motor;
      for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT);
      return { x: m.pos.x, y: m.pos.y, z: m.pos.z, grounded: m.grounded };
    };
    const down = place(false);
    const held = place(true);
    console.log(`the old wedge: walls down → (${down.x.toFixed(2)}, ${down.y.toFixed(2)}, ${down.z.toFixed(2)}); walls up → (${held.x.toFixed(2)}, ${held.y.toFixed(2)}, ${held.z.toFixed(2)}), grounded ${held.grounded}`);
    expect(Math.abs(down.y - floor)).toBeLessThan(FLOOR_RISE); // (on her floor)
    expect(held.y - floor).toBeLessThan(FLOOR_RISE); // (walls up too: on her floor, not held up in the corner)
    expect(held.grounded).toBe(true);
    const S = level.forts.find((q) => q.id === 2)!.sealInside!;
    for (const r of [down, held]) expect(r.x <= S.max.x && r.z <= S.max.z, `inside her box: (${r.x.toFixed(2)}, ${r.z.toFixed(2)})`).toBe(true);
  });
});
