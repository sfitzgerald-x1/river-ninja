import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { arenasOf } from './arenas';
import { ascentSites, buildAscent } from './build';
import { ascentOf } from './memo';
import { ascentClosure, sectionProblems, validateAscent } from './validate';

const T = { timeout: 900_000 };
const level = ascentOf(1);
// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

describe('the ascent (buildAscent)', () => {
  it('the validator reads the arenas of the level it is given (build seed 1, build seed 2, validate the seed-1 level)', T, () => {
    const before = validateAscent(level, { order: false });
    const l2 = ascentOf(2);
    expect(arenasOf(l2)).not.toBe(arenasOf(level));
    expect(validateAscent(level, { order: false })).toEqual(before);
  });

  it('THE HARD LINE (reach closure, MOTOR_REACH.air): from each arena\'s floor and approach, seals closed, nothing past the seal is reached; every reachable top on the pad is cover, a deck or a soft wall', T, () => {
    const { problems, table } = ascentClosure(level);
    console.log(`reach closure: ${table.map((r) => `${r.arena}: highest reachable top on the pad ${r.highestOnPad.toFixed(1)} m, ${r.reached} surfaces; the line's top ${r.line ? `${r.line.solid} ${r.line.top.toFixed(2)} over ${r.line.surface} by ${r.line.rise.toFixed(2)} at ${r.line.dist.toFixed(1)} m (slack ${r.line.slack.toFixed(2)})` : 'no landing'}; the far side ${r.slack ? `${r.slack.from} → ${r.slack.to}: ${r.slack.h.toFixed(2)} m across, ${r.slack.rise.toFixed(2)} m of rise` : '—'}`).join(' | ')}`);
    expect(problems).toEqual([]);
  });

  it('THE HARD LINE\'s solids (the measured lip reach): A3\'s gate cut back to the old seal (top 54.88, no lintel) is caught — the standing wall pair 4.2 m over the floor lands on it', T, () => {
    const l: Level = structuredClone(level);
    const A = arenasOf(l).find((a) => a.stop === 'A3')!;
    const f = l.forts.find((ff) => ff.id === A.fortId)!;
    const seal = f.seal![0];
    const span = (s: { box: { min: { x: number; z: number }; max: { x: number; z: number } } }) => s.box.min.x >= seal.min.x - 1.01 && s.box.max.x <= seal.max.x + 1.01 && s.box.min.z >= seal.min.z - 0.01 && s.box.max.z <= seal.max.z + 0.01;
    const parts = l.solids.filter((s) => (s.tag === 'seal-lintel' || s.tag === 'seal-post') && span(s));
    l.solids = l.solids.filter((s) => !parts.includes(s));
    // (the old seal: one door over the whole span, posts included, top 54.88)
    seal.min.x = Math.min(seal.min.x, ...parts.map((s) => s.box.min.x));
    seal.max.x = Math.max(seal.max.x, ...parts.map((s) => s.box.max.x));
    seal.max.y = 54.88;
    const { problems } = ascentClosure(l);
    console.log(`mutation (the old A3 seal): ${problems.filter((p) => p.startsWith('arena A3')).join(' | ')}`);
    // the closure crosses from the wall pair's top onto the door, and the line rule flags the door's top
    expect(problems.some((p) => /arena A3: the reach closure crosses the HARD line .*\(\d+\.\d, 50\.2, [\d.]+\) temple-wall \d+ → \([\d.]+, 54\.9, [\d.]+\) door/.test(p))).toBe(true);
    expect(problems.some((p) => /arena A3: the hard line's door .*within the motor's lip reach/.test(p))).toBe(true);
  });

  it('relief + landform seam: the terrain coder\'s relief is the base and its landform pass runs by default; without it (landforms: null) the bare relief still validates', T, () => {
    const bare = buildAscent(1, { landforms: null });
    expect(bare.terrain.heights).not.toEqual(level.terrain.heights);
    // (without `joints`: the ground the Ronin's door stands on is finished by the landform pass; on the bare relief a gap is left under it)
    expect(validateAscent(bare, { joints: false })).toEqual([]);
    const told = validateAscent(bare, { order: false });
    // (one gap, told twice: the door's foot hangs open, and it meets the step behind it along a level edge only)
    expect(told.length).toBe(2);
    expect(told[0]).toMatch(/^fort 3's door: its floor is open over 4\.00 m/);
    expect(told[1]).toMatch(/^fort 3's door and solid \d+ \(temple-step\) meet only at a level edge/);
    expect(ascentSites().length).toBeGreaterThan(20);
  });
});

describe('the ascent: debug starts (Level.sections)', () => {
  it('a start at every beat, each skipping the bosses behind it; a missing beat, a short skip and a start in the air are caught', T, () => {
    const secs = level.sections ?? [];
    console.log('sections:', secs.map((q) => `${q.id}${q.skip ? `(skip ${q.skip})` : ''}`).join(' '));
    expect(sectionProblems(level)).toEqual([]);
    const c = JSON.parse(JSON.stringify(level)) as Level;
    c.sections = c.sections!.filter((q) => q.id !== 'glade').map((q) => (q.id === 'A3-entry' ? { ...q, skip: 1 } : q));
    const p = sectionProblems(c).join('\n');
    expect(p).toMatch(/section 'glade': missing/);
    expect(p).toMatch(/section 'A3-entry' .* skip 1/);
    c.sections.push({ id: 'floating', name: 'in the air', pos: { x: 0, y: 40, z: -140 }, yaw: 0 });
    expect(validateAscent(c, { order: false }).join('\n')).toMatch(/section 'floating' .*not resting on the ground/);
  });
});
