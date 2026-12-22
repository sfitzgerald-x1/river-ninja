// #470 (Sol's final read): a slideTop cap level with the ordinary deck beside it is still not footing. The ground probe used to
// keep whichever solid the level listed first, so a player on the flagged side of the seam stayed grounded there.
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { capUnder } from '../../world/slideTop';
import { validateLevel } from '../../world/validate';
import { flatLevel } from '../phantom/testkit';
import { BODY_R } from './motor';
import { rig } from './testkit';

const deck: Solid = { id: 1, box: box3(-3, 0, -2, 0, 1.6, 2), material: 'stone' };
const cap: Solid = { id: 2, box: box3(0, 0, -2, 1.2, 1.6, 2), material: 'stone', slideTop: true };
const seam = (solids: Solid[], x: number) => {
  const level = flatLevel(solids, [{ id: 1, kind: 'killVolume', box: box3(-60, -29, -60, 60, -15, 60) }]);
  level.spawns.player = { x, y: 0.01, z: -3.5 };
  expect(validateLevel(level)).toEqual([]);
  const r = rig(level.spawns.player, { level: (l) => { Object.assign(l, level); } });
  r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
  r.run(20, { down: ['forward', 'jump'] });
  r.run(30, { down: ['jump'] });
  r.run(120);
  return { level, r };
};

for (const [name, solids] of [['deck listed first', [deck, cap]], ['cap listed first', [cap, deck]]] as const) {
  it(`a jump onto a level seam never rests over the flagged side (${name})`, () => {
    for (const x of [-0.3, -0.15, 0, 0.15, 0.3, 0.5]) {
      const { level, r } = seam([...solids], x);
      expect(capUnder(level, r.p.pos, BODY_R), `x ${x} → ${JSON.stringify(r.p.pos)}`).toBeNull();
    }
  });
}

it('the deck itself stays footing right up to the seam, and an unflagged neighbour changes nothing', () => {
  const on = seam([deck, cap], -1.2);
  expect(on.r.p.pos.y).toBeCloseTo(1.6, 1); // (2 s after landing: at rest on the deck, not falling past it)
  expect(Math.abs(on.r.p.vel.y)).toBeLessThan(0.5);
  const plain = seam([deck, { ...cap, slideTop: undefined }], 0.15);
  expect(plain.r.p.pos.y).toBeCloseTo(1.6, 1);
});

it('three tops within a millimetre: the player never rests over the flagged one, in any of the six orders', () => {
  const a: Solid = { id: 1, box: box3(-3, 0, -2, -0.15, 1.6009, 2), material: 'stone' };
  const b: Solid = { id: 2, box: box3(-0.15, 0, -2, 0, 1.6004, 2), material: 'stone' };
  const c: Solid = { id: 3, box: box3(0, 0, -2, 1.2, 1.6, 2), material: 'stone', slideTop: true };
  for (const solids of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) {
    const { level, r } = seam(solids, 0.15);
    expect(capUnder(level, r.p.pos, BODY_R), `${solids.map((s) => s.id)} → ${JSON.stringify(r.p.pos)}`).toBeNull();
  }
});

it('ground level with the cap at one corner of the footprint does not make it footing (Sol: terrain 1.625 beside a cap at 1.625)', () => {
  const level = flatLevel([{ id: 1, box: box3(0, 0, -2, 1.2, 1.625, 2), material: 'stone', slideTop: true }], [{ id: 1, kind: 'killVolume', box: box3(-60, -29, -60, 60, -15, 60) }], (x: number) => (x <= 0 ? 1.625 : 1.375));
  level.spawns.player = { x: 0.15, y: 1.626, z: -3.5 };
  expect(validateLevel(level)).toEqual([]);
  const r = rig(level.spawns.player, { level: (l) => { Object.assign(l, level); } });
  r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
  r.run(20, { down: ['forward', 'jump'] });
  r.run(30, { down: ['jump'] });
  r.run(240);
  expect(capUnder(level, r.p.pos, BODY_R), JSON.stringify(r.p.pos)).toBeNull();
});
