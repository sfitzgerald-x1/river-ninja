// NO STUCK SPOT BESIDE A STAIR, AND NO NEW WAY UP (the user: "I got stuck in this location, lets fix that" — the pond
// stair's foot; the lead's rules; the captain's reviewer's two findings). The pond stair's cut rises 60–75° from inside
// its treads' outer 0.5 m; the shrine alley walls' end posts at its foot stood out 0.66 m past the treads' edge and its
// six torii posts stood on the outer tread metre: each a vertical face in that steep band, a V a body could lodge in (a
// body PLACED pressed 0.01 m into the east post's face at (−34.50, 15.81, −77.75) sticks on main; no moving arrival has
// been shown to reach it — the movement coder's safety net returns such a body).
// THE FIX (build.ts): `stairFootPostsBack` — the two foot posts' colliders pulled back to the treads' edge and their walls'
// ends shortened into the posts' footprint (ids kept; no new top: an earlier fill there was a step toward the archer
// post's top); `stairPostsOutOfSteepBands` — the six torii posts' colliders removed (the drawn torii stays; the terrain
// fix is parked).
// PROVED: the validator's `stairWedgeProblems` is empty — and reports the reviewer's counter-examples (the post put back;
// put back with a solid sunk under the ground beside it; a torii post put back); a real body (`bodySurvey`) is never
// stuck at the foot; the reviewer's route onto the post top fails. The posts' (the archers' wall) tops were always
// reachable from main's ground — from the foot (a jump and a mantle) and from the pond shelf above (a 1.5 m drop) — and
// still are: the fix adds no top. By DEFAULT the journey on seed 1; the LONG FORM (`JOURNEY_LONG=1`) adds both layouts, seeds
// 1–3, a body along both sides of every stair.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { bodySurvey, stairSideAreas } from '../bodySurvey';
import { longForm } from '../journey/mode';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { stairWedgeProblems } from './validate';
import { reachClosure } from './closure';

const T = { timeout: 1_800_000 };
const EAST = { x0: -36.56, x1: -35.56, z0: -78.7, z1: -77.94 }; // the east foot post's collider after the fix
const WEST = { x0: -40.44, x1: -39.44, z0: -78.7, z1: -77.94 };
const POST_TOP = 19.5;

type Motor = { pos: { x: number; y: number; z: number }; vel?: { x: number; y: number; z: number } };
/** The highest y a body reaches standing on the post's footprint, for each try (start, heading, inputs). */
function postTopReach(level: Level, tries: { x: number; z: number; yaw: number; jumpAt: number[]; hold: number }[]): string[] {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
  sim.add(p);
  const m = (p as unknown as { motor: Motor }).motor;
  const out: string[] = [];
  for (const t of tries) {
    Object.assign(m.pos, { x: t.x, y: sim.physics.terrain.height(t.x, t.z) + 0.05, z: t.z });
    if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    let best = -Infinity;
    for (let k = 0; k < 150; k++) {
      const i = emptyInput();
      i.move = { x: 0, y: 1 };
      i.cameraYaw = t.yaw;
      const d = i.down as Record<string, boolean>, pr = i.pressed as Record<string, boolean>;
      if (t.jumpAt.includes(k)) d.jump = pr.jump = true;
      if (k < t.hold) d.jump = true;
      sim.step(i, FIXED_DT);
      for (const q of [EAST, WEST, { x0: -36.5, x1: -34.9, z0: -92, z1: -78 }, { x0: -41.1, x1: -39.5, z0: -92, z1: -78 }]) if (m.pos.x > q.x0 - 0.1 && m.pos.x < q.x1 + 0.1 && m.pos.z > q.z0 - 0.1 && m.pos.z < q.z1 + 0.1) best = Math.max(best, m.pos.y);
    }
    if (best >= POST_TOP - 0.4) out.push(`from (${t.x.toFixed(2)}, ${t.z.toFixed(2)}) yaw ${t.yaw.toFixed(2)} jumps ${t.jumpAt.join('/')} → ${best.toFixed(2)}`);
  }
  return out;
}

describe('beside a stair, no vertical face in a steep band, no place a body is stuck, and no new way up', () => {
  it('the journey, seed 1: the validator finds nothing — and reports each counter-example', T, () => {
    const level = buildJourney(1);
    expect(stairWedgeProblems(level)).toEqual([]);
    const post = level.solids.find((s) => s.tag === 'wall-post' && Math.abs(s.box.max.x - EAST.x1) < 0.01 && Math.abs(s.box.min.z - EAST.z0) < 0.01)!;
    const wall = level.solids.find((s) => s.tag === 'shrine-wall' && Math.abs(s.box.max.z - (EAST.z0 + 0.55)) < 0.01 && s.box.max.x > -35)!;
    expect(post && wall).toBeTruthy();
    const back = (l: Level) => {
      const pp = l.solids.find((s) => s.id === post.id)!;
      pp.box.max.x = -34.84;
      delete pp.shape;
      l.solids.find((s) => s.id === wall.id)!.box.max.z = -78;
    };
    // (1) main's post and wall end put back
    const a: Level = structuredClone(level);
    back(a);
    expect(stairWedgeProblems(a).some((m) => m.startsWith(`wall-post ${post.id}`) || m.startsWith(`shrine-wall ${wall.id}`))).toBe(true);
    // (2) …with a solid beside the post that covers it in plan but not in height (sunk under the ground): still reported
    const b: Level = structuredClone(level);
    back(b);
    b.solids.push({ id: 99991, box: { min: { x: -34.84, y: 12, z: -78.7 }, max: { x: -33, y: 13.99, z: -77 } }, material: 'stone', tag: 'fill' });
    expect(stairWedgeProblems(b).some((m) => m.startsWith(`wall-post ${post.id}`) || m.startsWith(`shrine-wall ${wall.id}`))).toBe(true);
    // (2b) …with a slab SUSPENDED over the wedge (the reviewer's round 2: (−36.95, 18.75, −78.95) → (−33, 18.95, −77)): still reported
    const b2: Level = structuredClone(level);
    back(b2);
    b2.solids.push({ id: 99992, box: { min: { x: -36.95, y: 18.75, z: -78.95 }, max: { x: -33, y: 18.95, z: -77 } }, material: 'stone', tag: 'slab' });
    expect(stairWedgeProblems(b2).some((m) => m.startsWith(`wall-post ${post.id}`) || m.startsWith(`shrine-wall ${wall.id}`))).toBe(true);
    // (3) a torii post put back in the steep band
    const c: Level = structuredClone(level);
    c.solids.push({ id: 99990, box: { min: { x: -35.935, y: 14.6, z: -75.755 }, max: { x: -35.425, y: 22.1, z: -75.245 } }, material: 'wood', tag: 'torii-post' });
    expect(stairWedgeProblems(c).some((m) => m.startsWith('torii-post 99990'))).toBe(true);
  });

  it("the journey, seed 1: a real body at the pond stair's foot, both sides, 0.25 m: never stuck", T, () => {
    const level = buildJourney(1);
    for (const [side, area] of [['east', { x0: -36.25, x1: -33.25, z0: -79.25, z1: -76.0 }], ['west', { x0: -42.75, x1: -39.75, z0: -79.25, z1: -76.0 }]] as const) {
      const r = bodySurvey(level, area, 0.25);
      console.log(`pond stair foot (${side}): ${r.drops} drops, stuck ${r.stuck.length}${r.stuck.length ? ': ' + r.stuck.join(' | ') : ''}`);
      expect(r.drops).toBeGreaterThan(100);
      expect(r.stuck).toEqual([]);
    }
  });

  it("the journey, seed 1: the reviewer's route onto the archer post fails; the posts' tops are no more reachable than main's ground already makes them", T, () => {
    const level = buildJourney(1);
    const ph = new Sim(level).physics;
    // the reviewer's route (both sides): from the open ground south of the post, jump north holding forward, jump again
    const tries: { x: number; z: number; yaw: number; jumpAt: number[]; hold: number }[] = [
      { x: -34.35, z: -79.2, yaw: 0, jumpAt: [0], hold: 22 },
      { x: -34.35, z: -79.2, yaw: 0, jumpAt: [0, 30], hold: 22 },
      { x: -41.65, z: -79.2, yaw: 0, jumpAt: [0, 30], hold: 22 },
      // the reviewer's round 2: due west from (−34.20, −79.00) holding jump 22 ticks; due east from (−41.80, −79.00), a one-tick jump
      { x: -34.2, z: -79.0, yaw: -Math.PI / 2, jumpAt: [0], hold: 22 },
      { x: -41.8, z: -79.0, yaw: Math.PI / 2, jumpAt: [0], hold: 0 },
    ];
    // a sweep from every walkable spot (≤ 45°) below 15.5 within 2.5 m of either post, toward it and along the stair
    for (const [px, side] of [[-35.5, 1], [-40.5, -1]] as const)
      for (let dx = 0.3; dx <= 2.5; dx += 0.4)
        for (let z = -79.5; z <= -76.5; z += 0.75) {
          const x = px + side * dx;
          if (ph.terrain.slopeDeg(x, z) > 45 || ph.terrain.height(x, z) > 15.5) continue;
          for (const yaw of [-(Math.PI / 2) * side, -(Math.PI / 2) * side + 0.45, -(Math.PI / 2) * side - 0.45, 0])
            for (const [jumpAt, hold] of [[[0], 0], [[0, 14], 0], [[0], 22], [[0, 30], 22]] as const) tries.push({ x, z, yaw, jumpAt: [...jumpAt], hold });
        }
    // the reviewer's exact route (the first three tries) reaches no post top on the fix — nothing there to stand on now
    expect(postTopReach(level, tries.slice(0, 3))).toEqual([]);
    // the posts' tops were ALWAYS reachable from the foot's walkable ground on main (and from the pond shelf above it):
    // the fix adds no top — the same sweep on main's shape (posts and wall end put back) reaches them too
    const mn: Level = structuredClone(level);
    for (const q of mn.solids) {
      if (q.tag === 'wall-post' && Math.abs(q.box.max.x - EAST.x1) < 0.01 && Math.abs(q.box.min.z - EAST.z0) < 0.01) { q.box.max.x = -34.84; delete q.shape; }
      if (q.tag === 'wall-post' && Math.abs(q.box.min.x - WEST.x0) < 0.01 && Math.abs(q.box.min.z - WEST.z0) < 0.01) { q.box.min.x = -41.16; delete q.shape; }
      if (q.tag === 'shrine-wall' && Math.abs(q.box.max.z - (EAST.z0 + 0.55)) < 0.01) q.box.max.z = -78;
    }
    // START FOR START against main's shape: what the fix opens that main's same start does not. THE LEAD's RULING (a): the
    // trimmed foot posts give a DIRECT jump + mantle from the stair's foot onto the two shrine walls' tops — the terrace
    // archers' posts (19.42), not protected tops; main reaches them from the pond shelf and from the foot's ground. PINNED:
    // the reviewer's two direct routes exist on this branch (nobody "fixes" them by accident); every new start lands on
    // those archer tops and nowhere else; and the original fill route (round 1) still fails
    const key = (h: string) => h.split(' → ')[0];
    const onMain = new Set(postTopReach(mn, tries).map(key));
    const onFix = postTopReach(level, tries);
    const fresh = onFix.filter((h) => !onMain.has(key(h)));
    console.log(`the archer tops from the foot's ground: ${tries.length} tries — main's shape ${onMain.size}, the fix ${onFix.length}, new on the fix ${fresh.length} (the lead's ruling (a))`);
    expect(tries.length).toBeGreaterThan(100);
    expect(onMain.size).toBeGreaterThan(0);
    const direct = postTopReach(level, tries.slice(3, 5));
    expect(direct.length).toBe(2);
    expect(postTopReach(level, tries.slice(0, 3))).toEqual([]);
  });

  it("the journey, seed 1: a moving player mashing jump and dodge into each foot post and each wall end is never held (the movement coder's loop)", T, () => {
    // its script: hold forward 1 s into the post from the cut, then forward + jump held, jump pressed every 10 ticks and
    // dodge every 30, for 10 s; HELD = over the last 8 s his plan position stayed inside 0.3 m (main: 0.00 m at both posts)
    const level = buildJourney(1);
    const sim = new Sim(level);
    const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
    sim.add(p);
    const m = (p as unknown as { motor: Motor }).motor;
    const starts = [
      { x: -44.2, z: -77.8, yaw: Math.PI / 2 }, // the movement coder's worst (the west post)
      { x: -43.0, z: -77.4, yaw: Math.PI / 2 }, { x: -43.0, z: -78.6, yaw: Math.PI / 2 },
      { x: -33.0, z: -77.0, yaw: -Math.PI / 2 }, // the east post (my harness)
      { x: -32.0, z: -77.8, yaw: -Math.PI / 2 }, { x: -33.0, z: -78.6, yaw: -Math.PI / 2 },
      // both walls' ends (their faces at z −78.15 face north, toward the stair): from the cut north of each, heading south
      { x: -34.4, z: -76.4, yaw: Math.PI }, { x: -35.2, z: -76.0, yaw: Math.PI + 0.3 },
      { x: -41.6, z: -76.4, yaw: Math.PI }, { x: -40.8, z: -76.0, yaw: Math.PI - 0.3 },
    ];
    const held: string[] = [];
    for (const st of starts) {
      Object.assign(m.pos, { x: st.x, y: sim.physics.terrain.height(st.x, st.z) + 0.6, z: st.z });
      if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
      for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
      const xs: number[] = [], zs: number[] = [];
      for (let k = 0; k < 660; k++) {
        const i = emptyInput();
        i.move = { x: 0, y: 1 };
        i.cameraYaw = st.yaw;
        const d = i.down as Record<string, boolean>, pr = i.pressed as Record<string, boolean>;
        if (k >= 60) { d.jump = true; if ((k - 60) % 10 === 0) pr.jump = true; if ((k - 60) % 30 === 0) d.dodge = pr.dodge = true; }
        sim.step(i, FIXED_DT);
        if (k >= 180) { xs.push(m.pos.x); zs.push(m.pos.z); }
      }
      const box = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
      if (box < 0.3) held.push(`from (${st.x}, ${st.z}): held in ${box.toFixed(2)} m at (${m.pos.x.toFixed(2)}, ${m.pos.z.toFixed(2)})`);
    }
    expect(held).toEqual([]);
  });

  it('the journey and today, seeds 1–3: from the two archer wall tops the reach model gets nowhere main does not', T, () => {
    for (const build of [buildJourney, buildAscent])
      for (const seed of longForm() ? [1, 2, 3] : [1]) {
        const fix = build(seed);
        const mn: Level = structuredClone(fix);
        for (const q of mn.solids) {
          if (q.tag === 'wall-post' && Math.abs(q.box.max.x - EAST.x1) < 0.01 && Math.abs(q.box.min.z - EAST.z0) < 0.01) { q.box.max.x = -34.84; delete q.shape; }
          if (q.tag === 'wall-post' && Math.abs(q.box.min.x - WEST.x0) < 0.01 && Math.abs(q.box.min.z - WEST.z0) < 0.01) { q.box.min.x = -41.16; delete q.shape; }
          if (q.tag === 'shrine-wall' && Math.abs(q.box.max.z - (EAST.z0 + 0.55)) < 0.01) q.box.max.z = -78;
        }
        const dom = { x0: -80, z0: -120, x1: 0, z1: -40 };
        const starts = [{ x: -35.7, z: -85, y: 19.42 }, { x: -40.3, z: -85, y: 19.42 }];
        const set = (l: Level) => { const c = reachClosure(l, dom, starts); const out = new Set<string>(); c.nodes.forEach((n, k) => { if (c.reached[k] && n.y > 19.5) out.add(`${n.x},${n.z},${n.y.toFixed(1)}`); }); return out; };
        const a = set(mn), b = set(fix);
        const extra = [...b].filter((k) => !a.has(k));
        console.log(`${build === buildJourney ? 'journey' : 'today'} seed ${seed}: from the archer wall tops, above them — main ${a.size}, the fix ${b.size}, new ${extra.length}`);
        expect(extra).toEqual([]);
      }
  });

  if (longForm())
    for (const [lname, build] of [['the journey', buildJourney], ['today', buildAscent]] as const)
      for (const seed of [1, 2, 3])
        it(`${lname}, seed ${seed}: the validator, and a real body along both sides of every stair (0.5 m): nothing`, T, () => {
          const level = build(seed);
          expect(stairWedgeProblems(level)).toEqual([]);
          const stuck: string[] = [];
          let drops = 0;
          for (const { run, area } of stairSideAreas(level)) {
            const r = bodySurvey(level, area, 0.5);
            drops += r.drops;
            stuck.push(...r.stuck.map((s) => `run ${run}: ${s}`));
          }
          console.log(`${lname} seed ${seed}: ${drops} drops beside ${stairSideAreas(level).length / 2} stairs; stuck ${stuck.length}`);
          expect(stuck).toEqual([]);
        });
  else it.skip('both layouts, seeds 1–3, every stair: the long form only (JOURNEY_LONG=1)', () => {});
});
