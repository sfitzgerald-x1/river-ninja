// THE PIECES THE MECHANICS LEAD FREED AT ONCE (the user: "everything should be easy to climb"): he may climb and stand on each of them.
// And those that wait for their flights, or stay shut, still shed him.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { DRILL_YARD } from './palace/drillYard';
import { SAKURA_HIDDEN } from './sakuraHidden';
import { SAKURA_MAZE } from './sakuraMaze';
import { EMPRESS_COURT_BRIDGE, HAMLET_BROOK_BRIDGE, SNOW_BROOK_BRIDGE } from './woodBridge';

type Is = (s: Solid) => boolean;
const near = ({ box: { min, max } }: Solid, x: number, z: number) => Math.hypot((min.x + max.x) / 2 - x, (min.z + max.z) / 2 - z) < 0.1;
const tagged = (tag: string): Is => (s) => s.tag === tag;
const edgeOf = (group: number): Is => (s) => s.group === group && /^wood-bridge-(rail|post|lamp)$/.test(s.tag ?? '');

const FREE: { what: string; is: Is; count?: number }[] = [
  { what: "the snow village's roofs", is: (s) => s.tag === 'village-roof' && s.leg === 4 && s.box.min.z >= 700 && s.box.max.z <= 735, count: 15 },
  { what: "the stables' carts", is: tagged('stable-cart'), count: 3 },
  { what: "the fork's rails", is: tagged('fork-rail'), count: 2 },
  { what: 'the find stones', is: tagged('find-stone') },
  { what: "the hidden path's standing stones", is: (s) => s.tag === 'rock' && SAKURA_HIDDEN.stones.at.some(([x, z]) => near(s, x, z)), count: 7 },
  { what: "the boulder by the lieutenant's camp", is: (s) => s.tag === 'rock' && near(s, SAKURA_MAZE.perch.open[0], SAKURA_MAZE.perch.open[1]), count: 1 },
  { what: "the forest bridges' posts", is: tagged('forest-bridge-post'), count: 8 },
  { what: "the pond bridges' parapets", is: tagged('pond-parapet') },
  { what: "the pond bridges' posts", is: tagged('pond-post'), count: 8 },
  { what: "the hamlet bridge's rails, posts and lamps", is: edgeOf(HAMLET_BROOK_BRIDGE.group) },
  { what: "the snow brook bridge's rails, posts and lamps", is: edgeOf(SNOW_BROOK_BRIDGE.group) },
];
const HELD: { what: string; is: Is }[] = [
  ...['camp-watch-palisade', 'camp-watch-cap', 'heart-well-roof', 'forecourt-screen'].map((tag) => ({ what: tag, is: tagged(tag) })),
  // (the outer wall's only: the merlons of the inner decks never shed him)
  { what: "the outer wall's merlons", is: (s) => s.tag === 'merlon' && Math.abs(s.box.max.z - DRILL_YARD.w1.z1) < 0.01 },
  { what: "the Empress's bridge's rails and lamps", is: edgeOf(EMPRESS_COURT_BRIDGE.group) },
];

describe('the pieces freed for climbing, seed 1', () => {
  let level: Level;
  beforeAll(() => { level = buildJourney(1); }, 600_000);

  it.each(FREE)('$what: free to climb and to stand on', ({ is, count }) => {
    const got = level.solids.filter(is);
    if (count === undefined) expect(got.length).toBeGreaterThan(0);
    else expect(got).toHaveLength(count);
    expect(got.filter((s) => s.climbable === false || s.slideTop).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
  });

  it.each(HELD)('$what: still shed him', ({ is }) => {
    const got = level.solids.filter(is);
    expect(got.length).toBeGreaterThan(0);
    expect(got.filter((s) => s.slideTop !== true).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
  });
});
