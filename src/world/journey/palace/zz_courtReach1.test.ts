// @ts-nocheck
// PROBE ONLY: THE TEMPLE COURT, on the Garrison's commit, switched on. With the grille shut and every ability he can have there: does the player get behind the
// inner wall, from the entrance platform, from the strip outside the west wall, from the alleys? By the search that counts a touch of a shedding top, and
// without touches. The mechanics lead's conditions for the strip (2c37a712): each closure holds as if the other were not there; the control reaches what lies
// behind; from the strip he always gets back. NOT KNOWN TO THE SEARCH: a wall used out of a glide on a shedding roof (the Movement Audit measures it).
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../../core/physics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { CLOSURE_OPTS, reachClosure } from '../../ascent/closure';
import { buildJourney } from '../../ascent/journey';
import { wayPatches } from '../../ascent/validate';
import { TEMPLE_COURT_OF, TEMPLE_COURT_ON } from './templeCourt';
import { HALL_FIRST_ON } from './hallIsFirst';
const FOOT = "the last stairwell's foot", FILL = "the last stairwell's filling", GAP = 'west gap', T = { timeout: 3_600_000 };
const build = (seed) => {
  TEMPLE_COURT_ON.on = true; TEMPLE_COURT_GROUND_ON.on = true; HALL_FIRST_ON.on = true; // (the court goes live with the hall before the lane)
  try { return buildJourney(seed); } finally { TEMPLE_COURT_ON.on = false; TEMPLE_COURT_GROUND_ON.on = false; HALL_FIRST_ON.on = false; }
};
const pt = (n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ` ${n.solid.tag}${n.solid.slideTop ? ' SHEDS' : ''}` : ''}`;
for (const seed of [1])
  it(`the court, seed ${seed}`, T, () => {
    const L = build(seed), B = L.bounds, part = TEMPLE_COURT_OF.get(L).partOf, name = (s) => (part instanceof Map ? part.get(s.id) : part[s.id]);
    const parts = {}; for (const s of L.solids) { const n = name(s); if (n) (parts[n] ??= []).push(s); }
    console.log(`COURT seed ${seed}: ${Object.entries(parts).map(([n, q]) => `${n} ${q.length}`).join(', ')}`);
    for (const n of ['inner wall', 'west wall', 'gatehouse', FOOT, FILL]) expect(parts[n]?.length, n).toBeGreaterThan(0);
    const wall = parts['inner wall'].map((s) => s.box), z1 = Math.max(...wall.map((b) => b.max.z)), x0 = Math.min(...wall.map((b) => b.min.x)), x1 = Math.max(...wall.map((b) => b.max.x));
    const behind = (n) => n.z > z1 + 0.3 && n.x > x0 && n.x < x1 && n.y > 66;
    const grille = L.barredGates.find((q) => q.id === 4), later = L.barredGates.filter((q) => q.id >= 4).flatMap((q) => q.bar);
    const area = { x0: B.min.x, z0: 740, x1: B.max.x, z1: B.max.z };
    const START = { 'the entrance platform': [0, 838, 76], 'the strip': [-31, 890, 75], 'the alleys': [-45, 878.5, 75] };
    const run = (level, from, mode, bars) => {
      const was = { ...CLOSURE_OPTS };
      Object.assign(CLOSURE_OPTS, { phase: 'always', enemies: true, slideTops: mode });
      const ph = new PhysicsWorld(level), at = Array.isArray(from) ? from : [from];
      try { return reachClosure(level, area, at.map((q) => (typeof q === 'string' ? { x: START[q][0], z: START[q][1], y: ph.groundHeight(START[q][0], START[q][1], START[q][2]).y } : q)), bars, { exact: true }); } finally { Object.assign(CLOSURE_OPTS, was); }
    };
    const without = (...names) => ({ ...L, solids: L.solids.filter((s) => !names.includes(name(s))) });
    const tell = (what, from, mode, cl) => {
      const got = cl.nodes.map((n, i) => ({ n, i })).filter(({ n, i }) => cl.reached[i] && behind(n));
      const P = wayPatches(got.map(({ n }) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((a, b) => b.n - a.n).slice(0, 5).map((w) => `${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}`).join('; ');
      const way = got.length ? cl.route(got.map((q) => ({ ...q, r: cl.route(q.i).length })).sort((a, b) => a.r - b.r)[0].i).slice(-7).map(pt).join(' → ') : '';
      console.log(`COURT seed ${seed}, x ${area.x0}…${area.x1} z ${area.z0}…${area.z1}, ${what}, from ${from}, ${mode}: ${cl.reached.reduce((a, v) => a + v, 0)} places, ${cl.touched.reduce((a, v) => a + v, 0)} shedding tops touched, ${got.length} BEHIND THE INNER WALL${got.length ? `: ${P}; the shortest: ${way}` : ''}`);
      return got.length;
    };
    const bad = [], must = [];
    const levels = [['as built', L], ['without the foot', without(FOOT)], ['without the filling and the gap', without(FILL, GAP)]];
    for (const [what, level] of levels) for (const from of what === 'as built' ? Object.keys(START) : ['the strip']) for (const mode of ['touch', 'none']) if (tell(what, from, mode, run(level, from, mode, later))) bad.push(`${what}, from ${from}, ${mode}`);
    // EVERY STANDING PLACE BEFORE THE WALL, within 55 m of it and over the court's floor: the starts for the Movement Audit's flights (the lead's bar 9cb1c9d6)
    const all = run(L, Object.keys(START), 'none', later), off = (n) => Math.min(...wall.map((b) => Math.hypot(Math.max(b.min.x - n.x, 0, n.x - b.max.x), Math.max(b.min.z - n.z, 0, n.z - b.max.z))));
    const stand = all.nodes.filter((n, i) => all.reached[i] && !behind(n) && n.y > 68.4 && off(n) <= 55);
    for (const w of wayPatches(stand.map((n) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((a, b) => b.y[1] - a.y[1]).slice(0, 40)) {
      const own = stand.filter((n) => n.x >= w.x[0] && n.x <= w.x[1] && n.z >= w.z[0] && n.z <= w.z[1] && n.y >= w.y[0] - 0.05 && n.y <= w.y[1] + 0.05), top = own.reduce((a, b) => (b.y > a.y ? b : a));
      console.log(`COURT seed ${seed}, STAND: ${w.n} places x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}, ${Math.min(...own.map(off)).toFixed(1)} m from the inner wall; on ${[...new Set(own.map((n) => (n.solid ? name(n.solid) ?? n.solid.tag : 'ground')))].slice(0, 5).join(', ')}; highest ${pt(top)}, the wall's top ${(Math.max(...wall.map((b) => b.max.y)) - top.y).toFixed(1)} m over it`);
    }
    // FROM THE ENTRANCE (and so from the court's floor) TO THE STRIP OR THE STOREHOUSE ALLEYS, west of the court's west wall, every gate shut (the lead: their long plain
    // wall only counts as harmless while nobody can stand beside it)
    const xOut = Math.min(...parts['west wall'].map((s) => s.box.min.x)), west = (n) => n.x < xOut - 0.3 && n.x > xOut - 60 && n.z > 834 && n.z < 940 && n.y > 60 && n.y < 100;
    const entry = (what, level, bars) => { let sum = 0; for (const mode of ['touch', 'none']) {
      const cl = run(level, 'the entrance platform', mode, bars), got = cl.nodes.map((n, i) => ({ n, i })).filter(({ n, i }) => cl.reached[i] && west(n)); sum += got.length;
      const way = got.length ? cl.route(got.map((q) => ({ ...q, r: cl.route(q.i).length })).sort((a, b) => a.r - b.r)[0].i).slice(-8).map(pt).join(' → ') : '';
      console.log(`COURT seed ${seed}, ENTRY ${what}, ${mode}: from the entrance platform ${got.length} places west of x ${xOut.toFixed(1)}, z 834…940${got.length ? `: ${wayPatches(got.map(({ n }) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((a, b) => b.n - a.n).slice(0, 6).map((w) => `${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}`).join('; ')}; the shortest: ${way}` : ''}`);
    } return sum; };
    if (entry('as built', L, later)) bad.push('from the entrance to the strip or the alleys');
    // (its control: the west wall away)
    if (entry('CONTROL, the west wall away', without('west wall'), later)) must.push('west wall');
    // THE CONTROLS: the same search, the same starts
    if (tell('CONTROL, foot, filling and gap away', 'the strip', 'none', run(without(FOOT, FILL, GAP), 'the strip', 'none', later))) must.push('stairwell');
    if (tell('CONTROL, the grille open', 'the entrance platform', 'none', run(L, 'the entrance platform', 'none', later.filter((b) => !grille.bar.includes(b))))) must.push('grille');
    // THE STRIP IS NO TRAP: from one place of every patch he reaches there, back to where he came in
    const strip = run(L, 'the strip', 'none', later), xw = Math.min(...parts['west wall'].map((s) => s.box.min.x));
    const own = strip.nodes.filter((n, i) => strip.reached[i] && n.x < xw && n.z > 830), s0 = START['the strip'], stuck = [];
    const reps = wayPatches(own.map((n) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((a, b) => b.n - a.n);
    for (const w of reps.slice(0, 16)) {
      const n = own.find((q) => q.x >= w.x[0] && q.x <= w.x[1] && q.z >= w.z[0] && q.z <= w.z[1] && q.y >= w.y[0] - 0.05 && q.y <= w.y[1] + 0.05);
      const back = run(L, [{ x: n.x, z: n.z, y: n.y }], 'none', later);
      if (!back.nodes.some((q, i) => back.reached[i] && Math.hypot(q.x - s0[0], q.z - s0[1]) < 2)) stuck.push(pt(n));
    }
    console.log(`COURT seed ${seed}, the strip: ${own.length} places west of the wall in ${reps.length} patches, ${Math.min(16, reps.length)} tried; no way back from ${stuck.length}: ${stuck.join(' | ')}`);
    expect(must, 'the controls get behind the wall').toEqual(['west wall', 'stairwell', 'grille']);
    expect(bad).toEqual([]);
    expect(stuck).toEqual([]);
  });
