// THE FLAT ROCK NORTH OF THE BANDIT KING's ROAD (`kingRock.ts`), cut back from his fort: whoever stood on it was one step from past his shut seal.
//  - THE GROUND (seeds 1 to 3; the long form 1 to 12): only its own points, by name: lower at the front and behind it, higher on the ridge beside the pillar, which is no blade, and along the rock's edge over low ground (`rim`); the road and the pillar, but for its named corner, keep their heights;
//    the nearest place to stand is 20 m and more from the fort's parapet, and no ground of the cut lies at the walk limit;
//  - THE SEARCH, the King's seal shut, from before the toll bridge, from behind the fort AND from the freshly cut ground: nobody on the rock or past the seal;
//  - THE REAL PLAYER (seed 1; long 1 to 3), without powers, from the parapet, the walls and every standing place round it: never on the rock, his feet at
//    least 3 m under it wherever he comes near;
//  - THE CONTROL: the rock as it was, its old front still there, but 6 m lower: the same tries do get him up, so they can see a way.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildAscent } from './ascent/build';
import { CLOSURE_OPTS, reachClosure } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { KING_ROCK, KING_ROCK_LAST, KING_ROCK_ON, kingRockRim } from './kingRock';
import { CHAINS, chainStep, realPlayer } from './realTries.testkit';
import { terrainRibs } from './relief';

type At = { x: number; y: number; z: number };
const show = (q: At) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const BOX = KING_ROCK.box;
/** the fort's north parapet, x -18 to -6 and 2 to 10, z -118, its top at 13 */
const fromParapet = (x: number, z: number) => Math.min(Math.hypot(Math.max(-18 - x, 0, x + 6), z + 118), Math.hypot(Math.max(2 - x, 0, x - 10), z + 118));
const ROCK = { x0: -30, x1: -10, z0: -109, z1: -78 };
const DOM = { x0: -132, z0: -230, x1: 125, z1: -20 };
/** the ground behind the shut seal */
const past = (q: At) => q.x > -46 && q.x < -28 && q.z > -99 && q.z < -90 && q.y < 16;
const LEAST = 3;
/** on the ground the cut leaves: at its front, and in the two bays behind it */
const cutStarts = (hf: Heightfield): [number, number][] => {
  const at: [number, number][] = [[-24, -103], [-18, -103], [-23, -97]];
  // (the corner in the east is dug on some seeds only)
  return hf.height(...KING_ROCK.corner) < 10 ? [...at, [-15.5, -97]] : at;
};
/** the ridge beside the pillar as it stands, 4 to 8 m from the seal's line: the lead wants every point of it named */
const crestOf = (level: Level): At[] => {
  const hf = new Heightfield(level.terrain);
  return KING_ROCK.crest.map(([x, z]) => ({ x, y: hf.height(x, z), z }));
};

function built(seed: number, on: boolean, build: (seed: number) => Level = buildJourney): Level {
  const was = KING_ROCK_ON.on;
  KING_ROCK_ON.on = on;
  try {
    return build(seed);
  } finally {
    KING_ROCK_ON.on = was;
  }
}
const king = (level: Level) => level.forts.find((q) => q.id === 1)!;
/** what the player can start from: before the toll bridge, behind the fort, and on the ground the cut leaves */
function starts(level: Level): At[] {
  const hf = new Heightfield(level.terrain);
  const ground = [[-7.9, -164.5], ...cutStarts(hf)].map(([x, z]) => ({ x, y: hf.height(x, z), z }));
  return [...level.checkpoints.filter((c) => c.bossExit === undefined).map((c) => c.pos).filter((q) => q.x > 24 && q.x < 60 && q.z > -200 && q.z < -110).map((q) => ({ x: q.x, y: q.y, z: q.z })), ...ground];
}
function search(level: Level) {
  CLOSURE_OPTS.phase = 'never';
  try {
    const c = reachClosure(level, DOM, starts(level), [...(king(level).seal ?? [])]);
    const reached = c.nodes.filter((_, i) => c.reached[i]);
    // (every place on the rock, reached or not)
    const rock = c.nodes.filter((n) => !n.solid && n.y > 13 && n.x > ROCK.x0 && n.x < ROCK.x1 && n.z > ROCK.z0 && n.z < ROCK.z1);
    return { reached, rock };
  } finally {
    CLOSURE_OPTS.phase = 'auto';
  }
}
/** the same level with what is left of the rock `drop` m lower */
function lowered(level: Level, drop: number): Level {
  const t = level.terrain, heights = Array.from(t.heights);
  for (let z = ROCK.z0 + 1; z < ROCK.z1; z += 2)
    for (let x = BOX.x0; x <= BOX.x1; x += 2) {
      const i = Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
      if (heights[i] > KING_ROCK.rock) heights[i] -= drop;
    }
  // (the trunks on it stay behind: they are no part of the question)
  const onRock = (q: Level['solids'][number]) => q.box.max.x > ROCK.x0 && q.box.min.x < ROCK.x1 && q.box.max.z > ROCK.z0 && q.box.min.z < ROCK.z1 && q.box.min.y > KING_ROCK.rock;
  return { ...level, terrain: { ...t, heights }, solids: level.solids.filter((q) => !onRock(q)) };
}

interface Tries { tries: number; off: number; got: number; ways: string[]; under: number; at: string; places: number; crest: number[] }
/** the real player's aimed tries: from the places in `from`, those with the least to climb for their distance first, at the rock's places */
function tries(level: Level, rock: At[], from: At[], total: number, places: number, crest: At[] = []): Tries {
  const sim = new Sim({ ...level, spawns: { ...level.spawns, enemies: [] }, solids: [...level.solids, ...(king(level).seal ?? []).map((box, i) => ({ id: 970_000 + i, box, material: 'wood' as const, tag: 'seal' }))] });
  const { p } = realPlayer(sim);
  let returned = false;
  sim.events.on('playerReturned', () => void (returned = true));
  const cell = (x: number, z: number) => `${Math.floor(x)} ${Math.floor(z)}`;
  const top = new Map<string, number[]>();
  const near = new Map<string, number>();
  for (const g of rock) {
    top.set(cell(g.x, g.z), [...(top.get(cell(g.x, g.z)) ?? []), g.y]);
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) near.set(cell(g.x + a, g.z + b), Math.min(near.get(cell(g.x + a, g.z + b)) ?? Infinity, g.y));
  }
  const onCrest = (q: At) => crest.some((g) => Math.hypot(g.x - q.x, g.z - q.z) < 1.5 && Math.abs(g.y - q.y) < 1.6);
  const up = (q: At) => onCrest(q) || [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => (top.get(cell(q.x + a, q.z + b)) ?? []).some((y) => Math.abs(y - q.y) < 1.6)));
  const ranked = from
    .filter((n) => !up(n) && !past(n))
    .map((a) => ({ a, goals: [...rock, ...crest].map((g) => ({ g, d: Math.hypot(g.x - a.x, g.z - a.z), v: g.y - a.y + 0.35 * Math.hypot(g.x - a.x, g.z - a.z) })).filter((q) => q.d >= 2.5).sort((q, r) => q.v - r.v).slice(0, 40).concat(crest.filter((g) => Math.hypot(g.x - a.x, g.z - a.z) >= 2.5).map((g) => ({ g, d: Math.hypot(g.x - a.x, g.z - a.z), v: Infinity }))) }))
    .filter((q) => q.goals.length)
    .sort((q, r) => q.goals[0].v - r.goals[0].v);
  const S: typeof ranked = [];
  for (const q of ranked) if (S.length < places && S.every((o) => Math.hypot(o.a.x - q.a.x, o.a.z - q.a.z) > 2)) S.push(q);
  const out: Tries = { tries: 0, off: 0, got: 0, ways: [], under: Infinity, at: '', places: S.length, crest: crest.map(() => Infinity) };
  for (let n = 0; S.length && out.tries < total && n < 2 * total; n++) {
    const { a, goals } = S[n % S.length], round = Math.floor(n / S.length), { g } = goals[(round * 7) % goals.length];
    p.respawn({ x: a.x, y: a.y + 0.06, z: a.z }, sim.context(emptyInput(), FIXED_DT));
    returned = false;
    for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
    // (only from where he really stands)
    if (returned || !p.body.grounded || Math.hypot(p.pos.x - a.x, p.pos.z - a.z) > 0.5 || Math.abs(p.pos.y - a.y) > 0.8 || up(p.pos)) continue;
    out.tries++;
    const [, ...rest] = CHAINS[round % CHAINS.length], run = round % 3 === 2 ? 18 : 1;
    const yaw = Math.atan2(g.x - p.pos.x, g.z - p.pos.z) + (((round * 5) % 13) - 6) * 0.03;
    // (his full sprint on the spot, more than he has from a small place: it can only help him)
    if (run === 1) Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 });
    let left = false;
    for (let k = 0; k < 280 && !returned; k++) {
      chainStep(sim, p, yaw, k, [run, ...rest]);
      const q = p.pos;
      if (!left && k >= run && k <= run + 3 && !p.body.grounded && p.body.vel.y > 3) (left = true), out.off++;
      const y = near.get(cell(q.x, q.z));
      if (left && y !== undefined && y - q.y < out.under) (out.under = y - q.y), (out.at = `${show(q)} from ${show(a)}`);
      if (left) crest.forEach((g, i) => { if (Math.hypot(g.x - q.x, g.z - q.z) < 3) out.crest[i] = Math.min(out.crest[i], g.y - q.y); });
      if (left && (p.body.grounded || p.body.mode === 'ledgeHang') && up(q)) {
        out.got++;
        if (out.ways.length < 8) out.ways.push(`from ${show(a)}, chain ${round % CHAINS.length}: ${p.body.mode} at ${show(q)}`);
        break;
      }
      if (k > run + 60 && p.body.grounded) break;
    }
  }
  return out;
}
const told = (r: Tries) => `${r.places} take-offs, ${r.tries} tries, ${r.off} really off the ground, ${r.got} on the rock; his feet ${r.under === Infinity ? 'never near it' : `at best ${r.under.toFixed(2)} m under it, ${r.at}`}${r.crest.length ? `; under the ridge's points ${r.crest.map((u) => (u === Infinity ? 'never near' : u.toFixed(2))).join(', ')}` : ''}`;

describe('the rock north of the Bandit King’s road', () => {
  it('the one-stage level, built right after a journey, has neither the cut nor its faces', () => {
    built(1, true);
    expect(KING_ROCK_LAST.points.length, 'the journey has the cut').toBeGreaterThan(10);
    const on = built(1, true, buildAscent);
    expect(KING_ROCK_LAST.points).toEqual([]);
    const off = built(1, false, buildAscent);
    expect(on.terrain.heights).toEqual(off.terrain.heights);
    expect(on.terrain.arenaEdges).toEqual(off.terrain.arenaEdges);
  }, 600_000);

  for (const seed of longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3])
    it(`seed ${seed}: its front is gone, and nobody gets onto it or past the seal`, () => {
      const [off, on] = [built(seed, false), built(seed, true)];
      const bad: string[] = [];
      const note = (q: string) => bad.length < 30 && bad.push(q);
      // THE GROUND
      const rim = KING_ROCK.rim, onRim = (x: number, z: number) => x >= rim.x0 && x <= rim.x1 && z >= rim.z0 && z <= rim.z1;
      const t = on.terrain, hf = new Heightfield(t);
      let cut = 0;
      t.heights.forEach((h, i) => {
        const d = h - off.terrain.heights[i];
        if (Math.abs(d) < 1e-9) return;
        cut++;
        const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
        const inBox = x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;
        // (dug: the front and the three points behind it; raised: only the ridge beside the pillar, and no higher than named)
        const right = d < 0 ? inBox || [...KING_ROCK.back, KING_ROCK.corner].some(([a, b]) => a === x && b === z) || KING_ROCK.trim.some(([a, b, y]) => a === x && b === z && h >= y - 1e-6) : KING_ROCK.crest.some(([a, b, y]) => a === x && b === z && h <= y + 1e-6) || (onRim(x, z) && Math.abs(h - kingRockRim(t, i)) < 1e-6);
        if (!right) note(`(${x}, ${z}) changed by ${d.toFixed(2)}`);
      });
      if (cut < 10) note(`only ${cut} points cut`);
      // THE RIM: beside low ground the rock stands `over` higher than it, everywhere in the box: an enemy can be lured along its foot, and off him the player's feet
      // come higher than alone. The control: the ground without the edit has places where it does not
      const thin = (l: Level) => {
        const out: string[] = [];
        l.terrain.heights.forEach((h, i) => {
          const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize], want = onRim(x, z) && h > KING_ROCK.rock ? kingRockRim(l.terrain, i) : -Infinity;
          if (want > h + 0.05 + 1e-6) out.push(`(${x}, ${z}) at ${h.toFixed(1)}, wanted ${want.toFixed(1)}`);
        });
        return out;
      };
      // (what grows on the raised edge goes up with it: every plant, tree and loose rock there is still there, as far from the ground under it as before)
      const h0 = new Heightfield(off.terrain), lifted = (x: number, z: number) => onRim(x, z) && hf.height(x, z) - h0.height(x, z) > 0.3 && [0, 1].every((a) => [0, 1].every((b) => {
        const i = (Math.floor((z - t.originZ) / t.cellSize) + b) * t.cols + Math.floor((x - t.originX) / t.cellSize) + a;
        return t.heights[i] >= off.terrain.heights[i] - 1e-9; // (no corner of its cell is dug)
      }));
      let grown = 0;
      const plants = new Map(on.decor.map((d) => [d.id, d]));
      for (const d of off.decor) {
        if (!lifted(d.pos.x, d.pos.z)) continue;
        grown++;
        const n = plants.get(d.id);
        if (!n || n.pos.x !== d.pos.x || n.pos.z !== d.pos.z) note(`${d.kind} ${d.id} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) is gone from the raised edge`);
        else if (Math.abs(n.pos.y - hf.height(d.pos.x, d.pos.z) - (d.pos.y - h0.height(d.pos.x, d.pos.z))) > 0.05) note(`${d.kind} ${d.id} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) did not go up with the edge`);
      }
      const stands = new Map(on.solids.map((q) => [q.id, q]));
      for (const q of off.solids) {
        const [x, z] = [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2];
        if (q.tag !== 'trunk' || !lifted(x, z)) continue;
        grown++;
        const n = stands.get(q.id);
        if (!n || Math.abs(n.box.min.y - q.box.min.y - (hf.height(x, z) - h0.height(x, z))) > 0.05) note(`the trunk ${q.id} at (${x.toFixed(1)}, ${z.toFixed(1)}) did not go up with the edge`);
      }
      if (seed === 1 && !grown) note('nothing grows on the raised edge: the check looks at nothing');
      for (const q of thin(on)) note(`the rock's edge is too low over the ground beside it: ${q}`);
      if (thin(off).length < 3) note('the control: the old edge is nowhere too low');
      // THE RIDGE IS NO BLADE (relief.journey.test.ts asks it of the whole ground, but at night only). The control: the heights of #615, three blades
      const ridge = [...KING_ROCK.crest, ...KING_ROCK.trim];
      const blades = (l: Level) => terrainRibs(l, (x, z) => !ridge.some(([a, b]) => a === x && b === z)).map((q) => `(${q.x}, ${q.z}) ${q.drop.toFixed(1)} m`);
      const old = Array.from(t.heights);
      for (const [x, z, y] of [[-30, -98, 23.3], [-30, -96, 20.6], [-28, -96, 20.2], [-26, -96, 19.8]]) old[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = y;
      for (const q of blades(on)) note(`a blade at ${q}`);
      if (blades({ ...on, terrain: { ...t, heights: old } }).length < 2) note('the control: the old ridge is no blade either');
      // THE FACES: every step of 5.5 m and more beside a point it moved is in the renderer's list, lip first, once: only there does it set the stones
      const edges = t.arenaEdges ?? [], pairs = new Map<string, number>();
      for (let k = 0; k < edges.length; k += 2) pairs.set(`${edges[k]} ${edges[k + 1]}`, (pairs.get(`${edges[k]} ${edges[k + 1]}`) ?? 0) + 1);
      let faces = 0;
      t.heights.forEach((h, i) => {
        if (Math.abs(h - off.terrain.heights[i]) < 1e-9) return;
        for (const j of [i - 1, i + 1, i - t.cols, i + t.cols]) {
          const [lip, foot] = h > t.heights[j] ? [i, j] : [j, i];
          if (t.heights[lip] - t.heights[foot] < 5.5) continue;
          faces++;
          if (pairs.get(`${lip} ${foot}`) !== 1) note(`the face ${lip} over ${foot} is in the renderer's list ${pairs.get(`${lip} ${foot}`) ?? 0} times`);
        }
      });
      if (faces < 8) note(`only ${faces} faces beside the cut`);
      let [nearest, limit] = [Infinity, 0];
      for (let z = ROCK.z0; z <= ROCK.z1; z += 0.25)
        for (let x = ROCK.x0 + 0.1; x <= ROCK.x1; x += 0.25) {
          const [y, s] = [hf.height(x, z), hf.slopeDeg(x, z)];
          if (y > 13 && s <= 53.7) nearest = Math.min(nearest, fromParapet(x, z));
          if (z < BOX.z1 + 4 && y < 13 && Math.abs(s - 50.74) < 3 && Math.abs(new Heightfield(off.terrain).height(x, z) - y) > 0.01) limit++;
        }
      if (nearest < 20) note(`a place to stand ${nearest.toFixed(1)} m from the parapet`);
      // THE SEARCH
      const { reached, rock } = search(on);
      const [there, behind] = [reached.filter((n) => rock.includes(n)), reached.filter(past)];
      if (reached.length < 5000) note(`the search got to ${reached.length} places only`);
      if (rock.length < 50) note(`only ${rock.length} places on the rock to look for`);
      const crest = crestOf(on), onRidge = reached.filter((n) => n.y > 13 && crest.some((g) => Math.hypot(g.x - n.x, g.z - n.z) < 2));
      // (a start the search drops without a word proves nothing)
      for (const [x, z] of cutStarts(hf)) if (!reached.some((n) => !n.solid && Math.hypot(n.x - x, n.z - z) < 1.5)) note(`the search has no place at its start (${x}, ${z}) on the cut`);
      for (const n of [...there, ...behind, ...onRidge].slice(0, 5)) note(`the search gets to ${show(n)}`);
      console.log(`KING ROCK seed ${seed}: ${cut} points moved, ${grown} plants and trunks lifted with the edge, the nearest place to stand ${nearest.toFixed(1)} m from the parapet, ${limit} samples of the cut within 3° of the walk limit; the seal shut: ${reached.length} places, ${onRidge.length} on the ridge (its points ${crest.map((g) => g.y.toFixed(1)).join(', ')}), ${there.length} on the rock (${rock.length} places), ${behind.length} past the seal`);
      expect(bad).toEqual([]);
    }, 1_200_000);

  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: the real player stays 3 m under it, and would get up if it were lower`, () => {
      const on = built(seed, true);
      const { reached, rock } = search(on);
      // (a top that sheds him is no place to start from)
      const round = reached.filter((n) => !n.solid?.slideTop && n.x > -70 && n.x < 24 && n.z > -140 && n.z < -70);
      const fort = round.filter((n) => /^fort-|^stair$/.test(n.solid?.tag ?? ''));
      const crest = crestOf(on), bay = round.filter((n) => !n.solid && n.y < 10 && n.x > BOX.x0 && n.x < BOX.x1 + 2 && n.z > BOX.z0 && n.z < BOX.z1 + 4);
      const rows = [['the parapet, the walls and the tower', tries(on, rock, fort, 5000, 40, crest)], ['every standing place round it', tries(on, rock, round, 5000, 150, crest)], ['the ground the cut leaves', tries(on, rock, bay, 2000, 30, crest)]] as const;
      for (const [name, r] of rows) console.log(`KING ROCK TRIES seed ${seed}, from ${name}: ${told(r)}`);
      for (const [name, r] of rows) {
        expect(r.tries, `${name}: tries from where he stood`).toBeGreaterThan(name === 'the ground the cut leaves' ? 1800 : 4500);
        expect(r.off, `${name}: really off the ground`).toBeGreaterThan(name === 'the ground the cut leaves' ? 1200 : 3000);
        expect(r.ways, name).toEqual([]);
        expect(r.under, `${name}: his feet under the rock, m`).toBeGreaterThanOrEqual(LEAST);
        expect(Math.min(...r.crest), `${name}: his feet under the ridge beside the pillar, m`).toBeGreaterThanOrEqual(LEAST);
      }
      // (the rock as it was, with its old front, 6 m lower, from the six places nearest to it: most of the others are too far for any flight)
      const off = built(seed, false);
      const c = tries(lowered(off, 6), search(off).rock.map((g) => ({ x: g.x, y: g.y - 6, z: g.z })), fort, 600, 6);
      console.log(`KING ROCK CONTROL seed ${seed}, the old rock 6 m lower: ${told(c)}`);
      expect(c.got, 'the control, of 600 tries on the old rock 6 m lower: he gets onto it').toBeGreaterThan(30);
    }, 1_800_000);
});
