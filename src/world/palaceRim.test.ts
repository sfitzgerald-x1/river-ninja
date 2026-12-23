// THE SLOT GORGE's RIM GIVES NO FOOTHOLD (the lead, 2026-12-22; `palaceRim.ts`): from the run-rocks he got up onto it, and it is higher than every wall
// top round it. Seeds 1 – 3 (long form: 12):
//  - THE RULE: nowhere to stand between the rocks' tops and 94.7 within 55 m of a run-rock, searched every 12 cm with the real player's own standing rule
//    (one shelf is named and left: 92.5, x 84 – 86, z 900 – 914, behind 108 m of cliff);
//  - THE REAL PLAYER, 5,000 aimed tries a side from both rocks' tops, without powers and with Phase (he has it here): never on his feet on the rim, never a
//    spent double jump or dash given back there;
//  - LET FALL on the faces he comes down in the gorge, on the rocks or in the east ward, never in the hall's garden in the west. NOT ONE ENDS IN A CRACK behind the
//    rocks: a strip of rock fills them (`journey/palace/gorgeFill.ts`);
//  - THE GORGE's WAY stays: its edges, the ground under the rocks, stair and deck do not change; everything changed is raised;
//  - THE CONTROL (seed 1): with the rim as it was, the same tries get him onto it on both sides.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, MAX_WALK_SLOPE_DEG } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { PALACE_RIM, PALACE_RIM_ON, palaceRimVertex } from './palaceRim';
import { CHAINS, chainStep, realPlayer } from './realTries.testkit';

const P = PALACE_RIM;
const BODY = 0.35;
const SHELF = { x0: 83, x1: 87.5, z0: 898, z1: 916 };
const built = (seed: number, on: boolean): Level => {
  PALACE_RIM_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    PALACE_RIM_ON.on = true;
  }
};
/** where the REAL player stands (`motor.ts`; `realStandable` in `forestGround.ts`) */
function stands(hf: Heightfield, x: number, z: number): boolean {
  if (hf.slopeDeg(x, z) <= 50.74) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (BODY * n.x) / l, z - (BODY * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}
const rockAt = (x: number, z: number) => Math.min(...P.rocks.map((r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1))));
type Side = 'west' | 'east';
const onRim = (side: Side, x: number, y: number) => y > 87.4 && (side === 'west' ? x < 51.4 : x > 58.7);
const TARGETS: Record<Side, [number, number][]> = {
  west: Array.from({ length: 26 }, (_, i): [number, number] => [47 + (i % 3), 864 + 2 * i]),
  east: [...Array.from({ length: 19 }, (_, i): [number, number] => [61 + (i % 4), 878 + 2 * i]), ...Array.from({ length: 10 }, (_, i): [number, number] => [68, 842 + 4 * i])],
};

/** the tries that press Phase, by the room a step has: 9 m and more to the rim's rock along his way, or less. `rock`: no step made, and refused for the rock in front of him */
interface Presses { tries: number; stepped: number; got: number; rock: number }
const EDGE: Record<Side, number> = { west: P.west.x1, east: P.east.x0 };
/** aimed tries from the rocks' tops at one side's rim */
function tries(L: Level, side: Side, phase: boolean, total: number): { feet: string[]; got: number; highest: number; phased: number; garden: string[]; far: Presses; near: Presses } {
  const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
  const { p } = realPlayer(sim);
  if (phase) (p as unknown as { grantAbility(id: 'phase'): void }).grantAbility('phase');
  const feet: string[] = [];
  const garden: string[] = [];
  let [got, highest, phased] = [0, -Infinity, 0];
  // (a real step has a place it goes to; the vanish on the spot has none)
  let made = 0;
  let rock = 0;
  const [far, near]: Presses[] = [{ tries: 0, stepped: 0, got: 0, rock: 0 }, { tries: 0, stepped: 0, got: 0, rock: 0 }];
  sim.events.on('abilityDenied', (e) => void (e.ability === 'phase' && e.reason === 'geometry' && rock++));
  sim.events.on('abilityUsed', (e) => void (e.id === 'phase' && e.to && made++));
  let ask = false;
  const through = { step: (input: InputState, dt: number) => sim.step(ask ? { ...input, pressed: { ...input.pressed, ability3: true }, down: { ...input.down, ability3: true } } : input, dt) } as unknown as Sim;
  for (let n = 0; n < total; n++) {
    const [tx, tz] = TARGETS[side][n % TARGETS[side].length];
    const R = P.rocks[Math.floor(n / TARGETS[side].length) % 2];
    const x = (R.x0 + R.x1) / 2;
    const z = Math.min(R.z1 - 0.5, Math.max(R.z0 + 0.5, tz + (((n * 13) % 29) - 14)));
    const y = sim.physics.groundHeight(x, z, 87.5).y;
    if (Math.abs(y - 86.5) > 0.3) continue;
    const yaw = Math.atan2(tx - x, tz - z) + (((n * 7) % 11) - 5) * 0.03;
    const [, ...rest] = CHAINS[Math.floor(n / 7) % CHAINS.length];
    const at = 8 + ((n * 5) % 60);
    p.respawn({ x, y: y + 0.05, z }, sim.context(emptyInput(), FIXED_DT));
    Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 });
    let [jump, dash] = [p.body.airJumpAvailable, p.body.airDashAvailable];
    let hit = false;
    made = rock = 0;
    // (pressed from tick `at` on until the game lets him, for one step or for both he has in the air: pressed for one tick only it was refused in three tries of four)
    const steps = n % 2 ? 1 : 2;
    for (let k = 0; k < 200; k++) {
      ask = phase && k >= at && made < steps;
      const ax = p.pos.x;
      chainStep(through, p, yaw, k, [1, ...rest]);
      const q = p.pos;
      // (ACROSS the west block into the hall's garden. Back round its south end, to the garden the stair starts from, and on into the upper ward are his own ways)
      if (ax >= 43 && q.x < 43 && q.z > 863 && q.z < 914 && garden.length < 6) garden.push(`from (${x.toFixed(1)}, ${z.toFixed(1)}) he crosses the west block at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
      if (onRim(side, q.x, q.y) && q.y < 95.5) {
        highest = Math.max(highest, q.y);
        const back = (!jump && p.body.airJumpAvailable) || (!dash && p.body.airDashAvailable);
        if (p.body.grounded || back) {
          hit = true;
          if (feet.length < 12) feet.push(`${side}${phase ? ', Phase' : ''}: from (${x.toFixed(1)}, ${z.toFixed(1)}) at (${tx}, ${tz}) ${p.body.grounded ? 'on his feet' : 'a move given back'} at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
          break;
        }
      } else if (onRim(side, q.x, q.y)) {
        hit = true;
        if (feet.length < 12) feet.push(`${side}${phase ? ', Phase' : ''}: from (${x.toFixed(1)}, ${z.toFixed(1)}) over the rim at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        break;
      }
      [jump, dash] = [p.body.airJumpAvailable, p.body.airDashAvailable];
      if (k > 60 && p.body.grounded) break;
    }
    if (hit) got++;
    if (made) phased++;
    if (phase) {
      const across = side === 'east' ? Math.sin(yaw) : -Math.sin(yaw);
      const kind = across < 0.02 || Math.abs(EDGE[side] - x) / across >= 9 ? far : near;
      kind.tries++;
      if (hit) kind.got++;
      if (made) kind.stepped++;
      else if (rock) kind.rock++;
    }
  }
  return { feet, got, highest, phased, garden, far, near };
}

describe("the slot gorge's rim", () => {
  for (const seed of longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3])
    it(`seed ${seed}: nowhere to stand; the real player gets no foothold`, () => {
      const off = built(seed, false);
      const on = built(seed, true);
      const hf = new Heightfield(on.terrain);
      const bad: string[] = [];
      const note = (s: string) => bad.length < 30 && bad.push(s);
      // THE RULE
      let [open, shelf, least] = [0, 0, Infinity];
      for (let x = 10; x <= 112; x += 0.12)
        for (let z = 834; z <= 972; z += 0.12) {
          const y = hf.height(x, z);
          if (y < 83 || y >= P.limit || rockAt(x, z) > P.reach || !stands(hf, x, z)) continue;
          if (x > SHELF.x0 && x < SHELF.x1 && z > SHELF.z0 && z < SHELF.z1) shelf++;
          else open++, (least = Math.min(least, y)), note(`he stands at (${x.toFixed(2)}, ${y.toFixed(1)}, ${z.toFixed(2)})`);
        }
      // THE GROUND: raised only, only where it is named; the gorge's own columns stay
      const t = on.terrain;
      let [n, up, highest] = [0, 0, 0];
      t.heights.forEach((h, i) => {
        const d = h - off.terrain.heights[i];
        if (Math.abs(d) < 1e-9) return;
        const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
        n++;
        up = Math.max(up, d);
        highest = Math.max(highest, h);
        if (d < 0 || !palaceRimVertex(x, z)) note(`(${x}, ${z}) changed by ${d.toFixed(2)}`);
        if (z >= 858 && z <= 918 && x >= 50 && x <= 60) note(`the gorge's own ground at (${x}, ${z}) changed`);
      });
      // (the palace builds after this ground: what stands differently because of it, by name)
      const was = new Map(off.solids.map((q) => [q.id, q]));
      const other = on.solids.filter((q) => JSON.stringify(was.get(q.id)) !== JSON.stringify(q)).map((q) => `#${q.id} ${q.tag ?? q.material}`);
      const gone = off.solids.filter((q) => !on.solids.some((o) => o.id === q.id)).map((q) => `#${q.id} ${q.tag ?? q.material}`);
      for (const q of [...other, ...gone]) if (!/court-|temple-wall|coping|trunk|rock$/.test(q) || /run-rock/.test(q)) note(`${q} is another`);
      // LET FALL on the faces
      const sim = new Sim({ ...on, spawns: { ...on.spawns, enemies: [] } });
      const { p } = realPlayer(sim);
      let back = 0;
      sim.events.on('playerReturned', () => back++);
      const ends: Record<string, number> = {};
      let [falls, cracks] = [0, 0];
      // (each face by itself: 365, 156 and 25 falls on every seed; `least`: how many must start there, and as many must touch the rock they start over)
      const regions = { west: { least: 300, falls: 0, touched: 0 }, east: { least: 120, falls: 0, touched: 0 }, ridge: { least: 20, falls: 0, touched: 0 } };
      const spots: [number, number, keyof typeof regions][] = [];
      for (let z = 864.25; z <= 914; z += 0.5) for (let x = 47; x <= 50; x += 0.5) spots.push([x, z, 'west']);
      for (let z = 878.25; z <= 899; z += 0.5) for (let x = 60; x <= 64; x += 0.5) spots.push([x, z, 'east']);
      for (let z = 840.25; z <= 877; z += 0.5) for (const x of [67.2, 67.7, 68, 68.3, 68.8]) spots.push([x, z, 'ridge']);
      const under = (x: number, z: number) => Math.max(...[-BODY, 0, BODY].flatMap((a) => [-BODY, 0, BODY].map((b) => hf.height(x + a, z + b))));
      for (const [x, z, face] of spots) {
        const y = under(x, z) + 1.2;
        if (y > P.limit + 1.2) continue;
        p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
        if (Math.hypot(p.pos.x - x, p.pos.z - z) > 0.01) continue;
        falls++;
        regions[face].falls++;
        let touched = false;
        const b0 = back;
        // (10 s: two of 2,064 falls slide along the rock and its fill for up to 6.25 s before he stands. At rest for half a second he is done)
        for (let k = 0, feet = 0; k < 600 && back === b0 && !(k >= 240 && feet >= 30); k++) {
          sim.step(emptyInput(), FIXED_DT);
          feet = p.body.grounded ? feet + 1 : 0;
          // (down on the face itself, over the rocks' tops: 86.5)
          if (!touched && p.pos.y > 86.7 && p.pos.y <= under(p.pos.x, p.pos.z) + 0.1) (touched = true), regions[face].touched++;
          if (p.body.grounded && p.pos.y > 87.4 && p.pos.y < P.limit) {
            note(`let fall at (${x}, ${z}) he is on his feet on the rim at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
            break;
          }
        }
        const q = p.pos;
        const inCrack = back > b0 || (!p.body.grounded && q.y < 86.6 && q.y > 71);
        const where = inCrack ? 'a crack behind the rocks' : q.x < 43 && q.y < 84 ? 'the garden' : Math.abs(q.y - 86.5) < 0.2 ? "a rock's top" : q.x > 64 ? 'the east ward' : 'the gorge';
        if (inCrack) cracks++, note(`let fall at (${x}, ${z}) he ends in a crack behind the rocks at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        if (where === 'the garden') note(`let fall at (${x}, ${z}) he comes down in the garden`);
        ends[where] = (ends[where] ?? 0) + 1;
      }
      // THE TRIES
      const total = longForm() && seed > 3 ? 1000 : 5000;
      const lines: string[] = [];
      for (const side of ['west', 'east'] as const)
        for (const phase of [false, true]) {
          const r = tries(on, side, phase, total);
          lines.push(`${side}${phase ? ` with Phase (9 m and more to the rock: ${r.far.tries} tries, ${r.far.stepped} with a real step, ${r.far.got} up; nearer: ${r.near.tries} tries, ${r.near.stepped} with a real step, ${r.near.rock} refused for rock, ${r.near.got} up)` : ''}: ${r.got} of ${total}, feet up to ${r.highest.toFixed(1)}`);
          for (const s of [...r.feet, ...r.garden]) note(s);
          // (a third with a real step is asked where a step has room: with the rock right in front of him Phase cannot help him (the lead, 2026-12-23))
          if (phase) expect(r.far.tries, 'tries with room for a step').toBeGreaterThan(total / 5);
          if (phase) expect(r.far.stepped, 'Phase really stepped').toBeGreaterThan(r.far.tries / 3);
        }
      console.log(`PALACE RIM seed ${seed}: ${n} vertices raised by ≤ ${up.toFixed(1)}, tops ≤ ${highest.toFixed(1)}; standable under ${P.limit}: ${open}${open ? ` (lowest ${least.toFixed(1)})` : ''}, the named shelf ${shelf}; ${falls} falls end in ${JSON.stringify(ends)}`);
      console.log(`PALACE RIM FALLS seed ${seed}: ${Object.entries(regions).map(([k, r]) => `${k} ${r.falls} falls, ${r.touched} touch the rock`).join('; ')}`);
      for (const [k, r] of Object.entries(regions)) {
        expect(r.falls, `${k}: falls`).toBeGreaterThanOrEqual(r.least);
        expect(r.touched, `${k}: falls that touch the rock`).toBeGreaterThanOrEqual(r.least);
      }
      console.log(`PALACE RIM TRIES seed ${seed}: footholds ${lines.join('; ')}`);
      console.log(`PALACE RIM PIECES seed ${seed}: standing differently: ${other.join(', ') || 'none'}; gone: ${gone.join(', ') || 'none'}`);
      expect(bad).toEqual([]);
    }, 1_800_000);

  it('the control, seed 1: on the rim as it was he gets his feet, on both sides', () => {
    const off = built(1, false);
    for (const side of ['west', 'east'] as const) {
      const r = tries(off, side, false, 1000);
      console.log(`PALACE RIM CONTROL seed 1, ${side}: ${r.got} of 1000 on the rim; ${r.feet[0] ?? ''}`);
      expect(r.got, side).toBeGreaterThan(0);
    }
  }, 1_200_000);
});
