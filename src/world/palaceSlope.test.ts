// THE HILLSIDE OUTSIDE THE PALACE's WEST WALLS (`palaceSlope.ts`), on the finished journey, against the same level without it:
//  - THE RULE (the lead): nowhere to stand on it within 40 m of a court's outer wall higher than that wall's coping less 8.2 m: every 12 cm,
//    by the motor's own rule, right up to the walls;
//  - ONLY THE HILL: nothing raised; no height changed inside the walls or outside the rows; every record but the plants and rocks that
//    stood on it keeps its id and place; the palace's walls that run on into the hill by themselves may grow: listed;
//  - NO WALL HANGS: the ground beside each stands over its foundation;
//  - THE REAL PLAYER, let fall on it every 2 m from 1.5 m over whatever is highest under him: his feet come down nowhere over the rule.
//  - THE GATES (the lead): in each of three states (gate 1 open; 1 and 2; 1 to 3) the reach model, started all over the hillside, gets into no
//    court, yard or wall-walk;
//  - NOBODY IS TRAPPED: on foot there is no way off the strip, so the palace's own late build lays a return over it (`STRIP`, `deepWater`: no
//    harm). Tried here in the test's own copy of the level: from every place he is back where he came from within 2 s.
// Seeds 1 – 3; JOURNEY_LONG=1: 1 – 12.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, MAX_WALK_SLOPE_DEG } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { CLOSURE_OPTS, reachClosure } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { HILLSIDE } from './journey/palace/hillsideReturn';
import { PALACE_SLOPE as S, PALACE_SLOPE_OF, PALACE_SLOPE_ON, slopeLimit } from './palaceSlope';
import { CHAINS, chainStep, realPlayer } from './realTries.testkit';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const BODY = 0.35;
/** where the REAL player stands (`motor.ts`; `realStandable`) */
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
const built = (seed: number, on: boolean): Level => {
  PALACE_SLOPE_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    PALACE_SLOPE_ON.on = true;
  }
};
/** outside the courts on the west side (the walls' own feet are not) */
/** the outer faces of the walls on that side, by row */
const face = (z: number) => (z >= 869 ? -58 : z >= 833 ? -42 : z >= 823.5 ? -41 : -40.5);
const outside = (x: number, z: number) => x < face(z) && !S.walls.some((w) => x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1);

/** THE RETURN over the strip, from the walls' outer faces to the rock: the boxes the palace owner lays (y 60 … 76: over the highest ground he can
 *  walk to out there, under every coping) */
const STRIP: [string, [number, number, number, number], [number, number, number]][] = [
  ['beside the drill yard', [-90, 788.6, -40.5, 822], [-36, 68, 806]],
  ['beside the lane', [-90, 822, -41, 833], [-36, 68, 827]],
  ['beside the hall', [-90, 833, -42, 869], [-36, 68, 850]],
  ['beside the alleys and the north-west yard', [-90, 869, -58, 935], [-52, 72.5, 890]],
];
/** the level without the zones that give him back out there */
const withoutReturn = (level: Level): Level => {
  const zones = level.zones.filter((z) => z.tag !== HILLSIDE.tag);
  expect(zones.length, 'the return zones are in the level').toBe(level.zones.length - HILLSIDE.strips.length);
  return { ...level, zones };
};
describe("the strip outside the palace's west walls", () => {
  // THE CONTROL (seed 1): the same search, with the west walls taken out of the level. From the hillside it must get into the courts, and from the courts out
  // onto the hillside, or the rows below would hold nothing
  it('the control, seed 1: without the west walls the search does get in and out', () => {
    const on = built(1, true);
    const hf = new Heightfield(on.terrain);
    const inWall = (b: Level['solids'][number]['box']) => S.walls.some((w) => (b.min.x + b.max.x) / 2 > w.x0 - 0.3 && (b.min.x + b.max.x) / 2 < w.x1 + 0.3 && (b.min.z + b.max.z) / 2 > w.z0 - 0.3 && (b.min.z + b.max.z) / 2 < w.z1 + 0.3);
    const dry = withoutReturn(on);
    const open: Level = { ...dry, solids: dry.solids.filter((q) => !inWall(q.box)) };
    const hill = (q: { x: number; y: number; z: number }) => q.x < face(q.z) - 2 && q.z > 790 && q.z < 934 && q.y < 77;
    const court = (q: { x: number; y: number; z: number }) => q.y > 60 && q.z > 790 && q.z < 934 && q.x > face(q.z) + 2;
    const at: { x: number; y: number; z: number }[] = [];
    for (let z = 792; z <= 932; z += 4) for (let x = -88; x <= -44; x += 4) if (outside(x, z) && hf.height(x, z) <= 76 && stands(hf, x, z)) at.push({ x, y: hf.height(x, z), z });
    CLOSURE_OPTS.phase = 'never';
    try {
      const got = (L: Level, from: typeof at, to: typeof hill) => { const c = reachClosure(L, { x0: -100, z0: 770, x1: 40, z1: 960 }, from, []); return { places: c.reached.filter(Boolean).length, there: c.nodes.filter((n, i) => c.reached[i] && to(n)).length }; };
      const home = [{ x: -36, y: 68, z: 806 }, { x: -36, y: 68, z: 850 }, { x: -52, y: 72.5, z: 890 }];
      const [inn, out, zoned] = [got(open, at, court), got(open, home, hill), got(on, at, court)];
      console.log(`SLOPE CONTROL seed 1: ${dry.solids.length - open.solids.length} pieces of the west walls out: from ${at.length} starts on the hillside ${inn.there} places in the courts of ${inn.places}; from the courts ${out.there} on the hillside of ${out.places}; with the return zones left in, the walls standing, the search gets to ${zoned.places} places`);
      expect(inn.there, 'into the courts').toBeGreaterThan(100);
      expect(out.there, 'onto the hillside').toBeGreaterThan(100);
    } finally {
      CLOSURE_OPTS.phase = 'auto';
    }
  }, 1_200_000);
  for (const seed of SEEDS)
    it(`seed ${seed}: shut gates stay shut, and he is brought back`, () => {
      const on = built(seed, true);
      const hf = new Heightfield(on.terrain);
      const bad: string[] = [];
      const note = (q: string) => bad.length < 30 && bad.push(q);
      const starts: { x: number; y: number; z: number }[] = [];
      let top = -Infinity;
      for (let z = 790; z <= 934; z += 2)
        for (let x = -88; x <= -42.5; x += 2) {
          if (!outside(x, z) || !stands(hf, x, z) || slopeLimit(x, z) < hf.height(x, z)) continue;
          if (hf.height(x, z) > 76) continue; // (a ledge up in the rock, no way there: the row above)
          // (clear of every wall: on the rows right at one, the model's only place in that metre is the wall's TOP, and a start there is no start on
          // the hillside)
          if (on.solids.some(({ box: b }) => b.max.y > hf.height(x, z) + 1 && b.min.y < hf.height(x, z) + 2 && x > b.min.x - 1.6 && x < b.max.x + 1.6 && z > b.min.z - 1.6 && z < b.max.z + 1.6)) continue;
          starts.push({ x, y: hf.height(x, z), z });
          top = Math.max(top, hf.height(x, z));
        }
      // (1) THE GATES (he comes here with Phase, from the Ronin: with it and without it are both his own kit)
      // WITHOUT THE RETURN ZONES: the model makes no place inside one, so with them in the level every start out here is gone and the search looks at
      // nothing (the test budget coder's find, 2026-12-23: green for nothing since the zones came in with #487). The walls and the ground have to hold alone
      const dry = withoutReturn(on);
      const G = on.barredGates!;
      // (behind gate 1: the first court's south wall stands at z 787.8 – 788.6; before it is the way in)
      const inCourt = (q: { x: number; y: number; z: number }) => q.y > 60 && q.z > 788.6 && q.z < 936 && q.x > face(q.z);
      const got: string[] = [];
      // (what closes the strip: the walls in the east, the hill's rock in the west, its cliff before z 790, the rock behind z 935: the model gets
      // to nothing beyond them)
      const beyond = (q: { x: number; y: number; z: number }) => q.x < -90 || q.z < 786 || q.z > 936;
      let out = 0;
      // (345 to 382 on seeds 1 to 12. With none, 0 places from 0 starts would pass the check in the loop: the palace owner found that on the raised valley)
      if (starts.length < 300) note(`only ${starts.length} places to start from on the hillside: this row has looked at too little`);
      for (const open of [[1], [1, 2], [1, 2, 3]]) {
        const bars = G.filter((g) => !open.includes(g.id)).flatMap((g) => g.bar);
        for (const phase of ['never', 'always'] as const) {
          CLOSURE_OPTS.phase = phase;
          try {
            const c = reachClosure(dry, { x0: -100, z0: 770, x1: 40, z1: 960 }, starts, bars);
            const places = c.reached.filter(Boolean).length;
            if (places < starts.length) note(`gates ${open.join(', ')} open${phase === 'always' ? ', with Phase' : ''}: the search got to ${places} places from ${starts.length} starts: it has looked at nothing`);
            const stray = c.nodes.filter((n, i) => c.reached[i] && c.parent[i] < 0 && n.y > 77);
            if (stray.length) note(`${stray.length} starts not on the ground: (${stray[0].x}, ${stray[0].y}, ${stray[0].z})`);
            const inside = c.nodes.filter((n, i) => c.reached[i] && inCourt(n));
            out = Math.max(out, c.nodes.filter((n, i) => c.reached[i] && beyond(n)).length);
            got.push(`${open.join('+')}${phase === 'always' ? ' with Phase' : ''}: ${inside.length} of ${places} places from ${starts.length} starts`);
            for (const n of inside.slice(0, 3)) note(`gates ${open.join(', ')} open${phase === 'always' ? ', with Phase' : ''}: from the hillside the model gets to (${n.x}, ${n.y.toFixed(1)}, ${n.z}) ${n.solid ? `#${n.solid.id} ${n.solid.tag}` : ''}`);
          } finally {
            CLOSURE_OPTS.phase = 'auto';
          }
        }
      }
      if (out) note(`the model leaves the strip: ${out} places beyond its sides`);
      // (and the other way: from everywhere before gate 1, all gates shut, nothing on the strip or on the rock round it)
      const before = [...on.checkpoints.map((c) => c.pos)].filter((q) => q.z > 690 && q.z < 786 && q.x > -100 && q.x < 100);
      if (!before.length) note('no start before gate 1');
      for (const phase of ['never', 'always'] as const) {
      CLOSURE_OPTS.phase = phase;
      try {
        const c = reachClosure(dry, { x0: -110, z0: 690, x1: 100, z1: 960 }, before.map((q) => ({ x: q.x, y: q.y, z: q.z })), G.flatMap((g) => g.bar));
        const places = c.reached.filter(Boolean).length;
        if (places < 5000) note(`from before gate 1${phase === 'always' ? ' with Phase' : ''}: the search got to ${places} places only`); // (19,900 on 2026-12-22)
        const onto = c.nodes.filter((n, i) => c.reached[i] && n.x < -40.5 && n.z > 770 && n.z < 940);
        got.push(`from before gate 1${phase === 'always' ? ' with Phase' : ''} (${before.length} starts, ${places} places) onto the hillside: ${onto.length}`);
        for (const n of onto.slice(0, 3)) note(`from before gate 1${phase === 'always' ? ' with Phase' : ''} the model gets onto the hillside: (${n.x}, ${n.y.toFixed(1)}, ${n.z})`);
      } finally {
        CLOSURE_OPTS.phase = 'auto';
      }
      }
      // (2) THE RETURN
      const id = Math.max(...on.zones.map((q) => q.id));
      const zones = [...on.zones, ...STRIP.map(([, [x0, z0, x1, z1]], i) => ({ id: id + 1 + i, kind: 'deepWater', tag: 'test-strip', box: { min: { x: x0, y: 60, z: z0 }, max: { x: x1, y: 76, z: z1 } } }) as Level['zones'][number])];
      const sim = new Sim({ ...on, zones, spawns: { ...on.spawns, enemies: [] } });
      const { p } = realPlayer(sim);
      let slowest = 0;
      let tried = 0;
      for (const q of starts) {
        const [name, , home] = STRIP.find(([, [x0, z0, x1, z1]]) => q.x >= x0 && q.x <= x1 && q.z >= z0 && q.z <= z1) ?? STRIP[3];
        const from = { x: home[0], y: sim.physics.groundHeight(home[0], home[2], home[1] + 1).y + 0.02, z: home[2] };
        p.respawn(from, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
        const hp = p.health.hp;
        // (he comes over the wall: put into the air over the strip, his last safe ground is where he stood)
        Object.assign(p.pos, { x: q.x, y: q.y + 6, z: q.z });
        Object.assign(p.body.vel, { x: 0, y: -4, z: 0 });
        tried++;
        let k = 0;
        for (; k < 240 && Math.hypot(p.pos.x - from.x, p.pos.z - from.z) > 3; k++) sim.step(emptyInput(), FIXED_DT);
        // (from the touch: the 6 m he falls first take about 0.8 s)
        slowest = Math.max(slowest, k);
        if (k >= 170) note(`${name}: from (${q.x}, ${q.y.toFixed(1)}, ${q.z}) he is not back after ${(k / 60).toFixed(1)} s: (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
        if (p.health.hp < hp) note(`${name}: the return from (${q.x}, ${q.z}) cost him health`);
      }
      console.log(`SLOPE STRIP seed ${seed}: ${starts.length} places to stand out there, the highest ${top.toFixed(1)}; courts reached with gates open ${got.join('; ')}; ${tried} brought back, the slowest ${(slowest / 60).toFixed(2)} s with the fall`);
      expect(bad).toEqual([]);
    }, 1_200_000);
});

// THE TWO FLIGHTS the movement audit's real player made from the old hillside (afd932c7, seed 1), by name: up to (-61, 77.9, 830.6) and from
// (-63, 79.2, 831) over the hall's west wall to (-29.8, 68, 844.2); from (-45, 75.1, 804) into the lane at (-30.8, 68, 827.8). Now 5,000
// aimed leaps at each, from the best places left out there (no return over the strip here: the ground by itself)
const FLIGHTS: [string, number, number, number][] = [['the audience hall', -29.8, 844.2, 81], ['the lane behind gate 2', -30.8, 827.8, 80]];
describe('the two flights over the west walls', () => {
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}`, () => {
      const whole = built(seed, true);
      // (the zone that gives him back out there is the second lock, `hillsideReturn.test.ts`: here the walls have to hold without it)
      const on = withoutReturn(whole);
      const hf = new Heightfield(on.terrain);
      const P: { x: number; y: number; z: number }[] = [];
      for (let z = 790; z <= 934; z += 1) for (let x = -80; x <= -41.5; x += 0.5) if (outside(x + BODY + 0.05, z) && hf.height(x, z) <= 76 && stands(hf, x, z) && !S.walls.some((w) => x > w.x0 - 0.5 && x < w.x1 + 0.5 && z > w.z0 - 0.5 && z < w.z1 + 0.5)) P.push({ x, y: hf.height(x, z), z });
      const sim = new Sim({ ...on, spawns: { ...on.spawns, enemies: [] }, solids: [...on.solids, ...on.barredGates!.filter((g) => g.id !== 1).flatMap((g) => g.bar.map((box, i) => ({ id: 910_000 + g.id * 10 + i, box, material: 'wood', tag: 'gate', slideTop: true }) as Level['solids'][number]))] });
      const { p, airSpins } = realPlayer(sim);
      const bad: string[] = [];
      for (const [name, tx, tz, coping] of FLIGHTS) {
        // (least rise for the distance to the wall, 40 places at least 2 m apart)
        const from: typeof P = [];
        for (const q of [...P].sort((a, b) => coping - a.y + 0.35 * Math.hypot(a.x - tx, a.z - tz) - (coping - b.y + 0.35 * Math.hypot(b.x - tx, b.z - tz)))) if (from.length < 40 && from.every((o) => Math.hypot(o.x - q.x, o.z - q.z) >= 2)) from.push(q);
        let highest = -Infinity;
        let into = 0;
        for (let n = 0; n < 5000; n++) {
          const q = from[n % from.length];
          const [, ...rest] = CHAINS[Math.floor(n / from.length) % CHAINS.length];
          const yaw = Math.atan2(tx - q.x, tz - q.z) + (((n * 7) % 17) - 8) * 0.04;
          p.respawn({ x: q.x, y: q.y + 0.05, z: q.z }, sim.context(emptyInput(), FIXED_DT));
          Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 });
          for (let k = 0; k < 300; k++) {
            chainStep(sim, p, yaw, k, [1 + ((n * 5) % 20), ...rest]);
            if (!outside(p.pos.x, p.pos.z)) {
              if (p.body.grounded || p.pos.y < coping - 4) {
                into++;
                if (bad.length < 10) bad.push(`${name}: from (${q.x}, ${q.y.toFixed(1)}, ${q.z}) he gets in at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
                break;
              }
            } else if (p.pos.x > -50) highest = Math.max(highest, p.pos.y);
            if (k > 60 && p.body.grounded) break;
          }
        }
        console.log(`SLOPE FLIGHTS seed ${seed}: ${name}: 5000 leaps from ${from.length} places (the highest ${Math.max(...from.map((q) => q.y)).toFixed(1)}), ${into} get in; before the wall his feet get to ${highest.toFixed(1)}, its coping ${coping}; ${airSpins()} spins in the air`);
      }
      expect(bad).toEqual([]);
    }, 1_200_000);
});

describe("the hillside outside the palace's west walls", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const [off, on] = [built(seed, false), built(seed, true)];
      const rec = PALACE_SLOPE_OF.get(on)!;
      expect(rec, 'the record').toBeTruthy();
      expect(PALACE_SLOPE_OF.has(off)).toBe(false);
      const bad: string[] = [];
      const note = (s: string) => bad.length < 60 && bad.push(s);
      for (const z of rec.open) note(`no hill steep enough behind the floor at z ${z}`);
      const hf = new Heightfield(on.terrain);
      // (1) THE RULE
      const tooHigh = (H: Heightfield, step: number, tell: boolean) => {
        let n = 0;
        for (let z = 780; z <= 975; z += step)
          for (let x = -98; x <= -41.9; x += step) {
            const L = slopeLimit(x, z);
            if (L === Infinity || !outside(x, z)) continue;
            // (his feet stand on the highest ground under his whole body: at the foot of a face that is more than the ground at his middle)
            const y = Math.max(H.height(x, z), ...[-0.315, 0.315].flatMap((a) => [-0.315, 0.315].map((q) => H.height(x + a, z + q))));
            // (the ridge itself, over 90 m, is nobody's way: the palace owner left it out, and nothing below leads there: the strip's row)
            if (y <= L || y > 90 || !stands(H, x, z)) continue;
            n++;
            if (tell && n <= 12) note(`he can stand at (${x.toFixed(2)}, ${y.toFixed(1)}, ${z.toFixed(2)}), over ${L.toFixed(1)}`);
          }
        return n;
      };
      const before = tooHigh(new Heightfield(off.terrain), 0.5, false);
      const after = tooHigh(hf, 0.125, true);
      // (2) ONLY THE HILL
      const t = on.terrain;
      let deepest = 0;
      let cells = 0;
      t.heights.forEach((h, i) => {
        const d = h - off.terrain.heights[i];
        if (d === 0) return;
        cells++;
        deepest = Math.min(deepest, d);
        const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
        if (d > 0) note(`raised at (${x}, ${z}) by ${d.toFixed(2)}`);
        if (x < S.limit || x > S.from.south || z < S.z0 || z > S.z1 + S.ease || (z >= S.from.z && x > S.from.north)) note(`changed at (${x}, ${z})`);
      });
      const gone = new Set(rec.removed.solids);
      const was = new Map(off.solids.map((s) => [s.id, s]));
      const now = new Map(on.solids.map((s) => [s.id, s]));
      const grown: string[] = [];
      for (const [id, a] of was) {
        const b = now.get(id);
        if (!b) {
          if (!gone.has(id)) note(`solid #${id} ${a.tag ?? a.material} gone`);
          continue;
        }
        if (JSON.stringify(a) === JSON.stringify(b)) continue;
        const west = a.box.min.x < -38 && b.box.min.x < -38 && a.tag === b.tag;
        const d = [b.box.min.x - a.box.min.x, b.box.min.y - a.box.min.y, b.box.max.x - a.box.max.x, b.box.max.y - a.box.max.y, b.box.min.z - a.box.min.z, b.box.max.z - a.box.max.z];
        if (west && d[0] <= 1e-9 && d[1] <= 1e-9 && d.slice(2).every((q) => Math.abs(q) < 1e-9)) grown.push(`#${id} ${a.tag}: ${d[0] < 0 ? `${(-d[0]).toFixed(1)} m longer in the west, to x ${b.box.min.x.toFixed(1)}` : ''}${d[1] < 0 ? ` its foot ${(-d[1]).toFixed(1)} m deeper` : ''}`);
        else note(`solid #${id} ${a.tag ?? a.material} changed: ${JSON.stringify(a.box)} → ${JSON.stringify(b.box)}`);
      }
      for (const id of now.keys()) if (!was.has(id)) note(`solid #${id} ${now.get(id)!.tag} is new`);
      const plant = new Map(off.decor.map((d) => [d.id, d]));
      let lost = 0;
      for (const d of off.decor) if (!on.decor.some((q) => q.id === d.id)) lost++;
      for (const d of on.decor) {
        const a = plant.get(d.id);
        if (!a) note(`decor #${d.id} is new`);
        else if (JSON.stringify({ ...a, pos: { ...a.pos, y: 0 } }) !== JSON.stringify({ ...d, pos: { ...d.pos, y: 0 } })) note(`decor #${d.id} changed`);
      }
      expect(lost).toBe(rec.removed.decor);
      for (const k of ['zones', 'rivers', 'falls', 'paths', 'spawns', 'checkpoints', 'forts', 'pickups', 'sections', 'routes', 'bounds'] as const) if (JSON.stringify(off[k]) !== JSON.stringify(on[k])) note(`the level's ${k} changed`);
      if (rec.spawns.length) note(`enemies on it: ${rec.spawns.join(', ')}`);
      // (3) NO WALL HANGS
      let least = Infinity;
      for (const s of on.solids) {
        if (!['court-wall', 'yard-wall', 'stair-tower', 'gatehouse'].includes(s.tag ?? '') || s.box.min.x > -38 || s.box.max.z < 785 || s.box.min.z > 940) continue;
        const { min, max } = s.box;
        for (let x = min.x; x <= Math.min(max.x, -38) + 1e-6; x += 0.5) for (let z = min.z; z <= max.z + 1e-6; z += 0.5) least = Math.min(least, hf.height(x, z) - min.y);
      }
      if (least < 0.2) note(`a wall's foundation shows: the ground ${least.toFixed(2)} m over it`);
      // (4) THE REAL PLAYER, without the return zones: with them in the level each fall is given back in the air, and since #487 not one had come down (his feet's
      // highest was -Infinity): this row, too, was green for nothing
      const sim = new Sim({ ...withoutReturn(on), spawns: { ...on.spawns, enemies: [] } });
      const { p } = realPlayer(sim);
      let falls = 0;
      let moved = 0;
      let highest = -Infinity;
      let landed = 0;
      for (let z = S.z0 - 4; z <= S.z1 + 6; z += seed === 1 ? 1 : 2)
        for (let x = -84; x <= -42.5; x += seed === 1 ? 1 : 2) {
          if (!outside(x, z)) continue;
          const under = on.solids.filter((s) => x > s.box.min.x - BODY && x < s.box.max.x + BODY && z > s.box.min.z - BODY && z < s.box.max.z + BODY).map((s) => s.box.max.y);
          if (under.some((y) => y > 60)) continue; // (over a wall: the copings' own rows)
          const y = Math.max(...[-BODY, 0, BODY].flatMap((a) => [-BODY, 0, BODY].map((b) => hf.height(x + a, z + b)))) + 1.5;
          if (y > 91.5) continue; // (the ridge)
          p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
          if (Math.hypot(p.pos.x - x, p.pos.y - y, p.pos.z - z) > 0.01) {
            moved++;
            continue;
          }
          falls++;
          let down = false;
          for (let k = 0; k < 420; k++) {
            sim.step(emptyInput(), FIXED_DT);
            if (p.body.grounded && outside(p.pos.x, p.pos.z)) {
              if (!down) (down = true), landed++;
              const L = slopeLimit(p.pos.x, p.pos.z);
              highest = Math.max(highest, p.pos.y);
              // (1 – 2 ticks on the way down the face are a touch; he may not be able to jump from there all the same)
              if (L !== Infinity && p.pos.y > L + 0.05) {
                note(`from (${x}, ${z}) he is on his feet at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), over ${L.toFixed(1)}`);
                break;
              }
              if (Math.hypot(p.body.vel.x, p.body.vel.z) < 0.1) break;
            }
          }
        }
      console.log(`SLOPE seed ${seed}: ${cells} vertices, down by ${(-deepest).toFixed(1)} m at most; too high before ${before} (every 0.5 m), after ${after} (every 12 cm); floor back to x ${Math.min(...rec.floor.map((q) => q[1]))} … ${Math.max(...rec.floor.map((q) => q[1]))}; ${rec.seated} plants set down, ${rec.removed.decor} gone, rocks and trees gone ${rec.removed.solids.length}; walls ${least.toFixed(2)} m in the ground at least; ${falls} falls (${moved} moved by the game, not counted), ${landed} came down on the hillside, highest on his feet ${highest.toFixed(1)}`);
      if (!falls) note('the real player was let fall nowhere: the row has tested nothing');
      if (landed < falls / 2) note(`only ${landed} of ${falls} falls came down on the hillside: the row has tested nothing`);
      console.log(`SLOPE WALLS seed ${seed}: ${grown.join('; ') || 'none changed'}`);
      expect(bad).toEqual([]);
    }, 1_200_000);
});
