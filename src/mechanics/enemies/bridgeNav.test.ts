// Winter's arch alone: one may walk under the crown on the ice as well as over it on the planks.
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3, clamp, distXZ, yawOf } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { NINJA } from '../shared/tuning';
import { GROUND, navFor, surfaceAt } from './nav';
import { at, flatLevel, setup, spawn } from './testkit';

const ice = at(-8, 78.9, 869.2), crown = at(5, 81.6, 873);
function crossing(tag: string, inAct = false) {
  const level = flatLevel();
  level.bounds = box3(-60, 40, 810, 60, 120, 930);
  if (inAct) level.battles = [{ groupId: 1, gap: 0.4, ground: [level.bounds], acts: [{ company: [42] }] }];
  level.terrain = terrainFromFn(-60, 810, 2, 61, 61, (x, z) => {
    const t = clamp((Math.hypot((x + 3) / 17.5, (z - 873) / 9.6) - 0.72) / 0.28, 0, 1);
    return ice.y + 1.1 * t * t * (3 - 2 * t);
  });
  const mm = (m: number) => Math.round(m * 1000) / 1000;
  const edge = (i: number) => mm(862 + 22.5 * i / 31);
  for (let i = 0; i < 31; i++) {
    const id = 1 + 3 * i, z = edge(i), end = edge(i + 1), y = mm(crown.y - 1.58 * ((i - 15) / 15) ** 2);
    level.solids.push({ id, material: 'wood', tag, box: box3(3, y - 0.3 > 80 ? y - 0.3 : 79.4, z, 7, y, end) });
    for (const [side, x] of [3, 6.8].entries()) level.solids.push({
      id: id + 1 + side, material: 'wood', tag: 'garden-bridge-rail', slideTop: true, box: box3(x, y, z, x + 0.2, y + 0.7, end),
    });
  }
  // A relayed sighting, not a fight: the player has left, so there's no body on the crown.
  const w = setup([spawn(42, { ...ice }, yawOf(at(crown.x - ice.x, 0, crown.z - ice.z)))], at(40, 80, 865), level);
  const phys = w.sim.physics, nav = navFor(phys), target = surfaceAt(phys, crown);
  function reach(limit: number) {
    const red = w.ninjas[0];
    red.notice(w.ctx(), crown, 'group');
    for (let frame = 1; frame * FIXED_DT <= limit; frame++) {
      w.step();
      if (red.view().grounded && surfaceAt(phys, red.pos) === target && distXZ(red.pos, crown) < 1) return frame * FIXED_DT;
    }
    return Infinity;
  }
  return { nav, target, reach, jumps: () => w.events('jump') };
}

it('only the two bank faces gain walk pairs, after every existing link; the red reaches the crown rather than the ice below', () => {
  const old = crossing('plain'), deck = crossing('garden-bridge');
  expect(deck.nav.links.slice(0, old.nav.links.length)).toEqual(old.nav.links);
  const added = deck.nav.links.slice(old.nav.links.length);
  const onto = added.filter(l => l.from === GROUND);
  expect(new Set(onto.map(l => l.to))).toEqual(new Set([1, 91])); // first and last planks
  expect(added).toHaveLength(2 * onto.length);
  for (const l of onto) {
    expect(l.kind).toBe('walk');
    expect(l.normal.x).toBe(0);
    expect(added).toContainEqual(expect.objectContaining({ kind: 'walk', from: l.to, to: GROUND, start: l.end, end: l.start }));
  }
  const route = deck.nav.route(ice, GROUND, crown, deck.target)!;
  expect(route.map(l => l.kind)).toEqual(Array(16).fill('walk'));
  expect(old.nav.route(ice, GROUND, crown, old.target)).toBeNull();
  const bank = route[0].start, limit = (distXZ(ice, bank) + distXZ(bank, crown)) / NINJA.chaseSpeed + 2;
  expect(old.reach(limit)).toBe(Infinity);
  expect(deck.reach(limit)).toBeLessThanOrEqual(limit);
  expect(deck.jumps()).toHaveLength(0);
});

it('inside an act a relayed sighting still takes the red onto the empty crown', () => {
  const deck = crossing('garden-bridge', true);
  expect(deck.reach(5.5)).toBeLessThanOrEqual(5.5);
  expect(deck.jumps()).toHaveLength(0);
});
