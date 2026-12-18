// Combat against ROUND solids (core `shape: 'cylinder'`: trunks, bamboo stems, posts) and from inside thickets.
// Combat never tests shapes itself — projectiles use physics.raycast, the sword and the targeting use
// physics.lineOfSight / clearPath — so these pin down that every path goes through the round collision.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { throwShuriken, type ShurikenSpec } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { StubPlayer } from '../shared/testing/stubs';
import { ARCHER } from '../shared/tuning';
import { AT, dummy, makeArena } from './testing';

const stub = (o: PlayerOptions) => new StubPlayer(o);
type Arena = ReturnType<typeof makeArena>;

/** A vertical round stem of radius r at (x, z), height h (core cylinder inscribed in its box). */
const stem = (id: number, x: number, z: number, r: number, h: number, y0 = 0): Solid => ({
  id,
  box: box3(x - r, y0, z - r, x + r, y0 + h, z + r),
  material: 'wood',
  tag: 'trunk',
  shape: 'cylinder',
});
const arrow = (pos: Vec3, dir: Vec3, o: Partial<ShurikenSpec> = {}): ShurikenSpec => {
  const l = Math.hypot(dir.x, dir.y, dir.z);
  const v = ARCHER.arrowSpeed / l;
  return {
    kind: 'arrow',
    radius: ARCHER.arrowRadius,
    ownerId: 900,
    faction: 'enemy',
    pos,
    vel: { x: dir.x * v, y: dir.y * v, z: dir.z * v },
    damage: 1,
    hitKind: 'enemyArrow',
    gravity: 0,
    life: 2,
    ...o,
  };
};
const fire = (w: Arena, s: ShurikenSpec) => throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, s);

describe('projectiles vs round stems', () => {
  const AX = { x: -20, z: 6 };
  const R = 0.4;
  const grove = (l: { solids: Solid[] }) => l.solids.push(stem(9500, AX.x, AX.z, R, 6));

  it('an arrow aimed at the axis from any side sticks ON the bark with the radial normal', () => {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const w = makeArena(stub, AT(-26, -8), 0, [], grove);
      const from = { x: AX.x + Math.sin(a) * 6, y: 1.3, z: AX.z + Math.cos(a) * 6 };
      const p = fire(w, arrow(from, { x: AX.x - from.x, y: 0, z: AX.z - from.z }));
      w.clear();
      w.step(emptyInput(), 20);
      const v = p.view();
      expect(v.stuck, `angle ${k}`).toBe(true);
      const ox = v.pos.x - AX.x;
      const oz = v.pos.z - AX.z;
      expect(Math.hypot(ox, oz)).toBeCloseTo(R, 3); // on the circle, not on the box face
      const n = w.events('projectileImpact')[0].normal;
      expect(n.x).toBeCloseTo(ox / R, 3);
      expect(n.z).toBeCloseTo(oz / R, 3);
      expect(n.y).toBeCloseTo(0, 6);
    }
  });

  it("a shot through the box's corner but outside the stem passes it (shuriken and arrow)", () => {
    // a diagonal line 0.5 m from the axis (> R) crosses the corner region of the 0.8 × 0.8 box
    const u = { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 };
    const n = { x: Math.SQRT1_2, z: -Math.SQRT1_2 };
    for (const kind of ['arrow', 'shuriken'] as const) {
      const w = makeArena(stub, AT(-26, -8), 0, [], grove);
      const from = { x: AX.x + n.x * 0.5 - u.x * 5, y: 1.3, z: AX.z + n.z * 0.5 - u.z * 5 };
      const spec = arrow(from, u);
      const p = fire(w, kind === 'arrow' ? spec : { ...spec, kind: undefined, radius: undefined });
      w.clear();
      w.step(emptyInput(), 20);
      expect(w.events('projectileImpact'), kind).toHaveLength(0);
      expect(p.view().pos.x).toBeGreaterThan(AX.x + 2); // flew on past the stem
    }
  });

  it('a body half-hidden behind a stem is hit on its exposed side; one squarely behind it is not', () => {
    for (const [dx, hit] of [
      [0, false],
      [0.55, true],
    ] as const) {
      const w = makeArena(stub, AT(-26, -8), 0, [dummy(50, AT(AX.x + dx, AX.z + 1.2), { hp: 30, awareness: 'alert' })], (l) => l.solids.push(stem(9500, AX.x, AX.z, 0.3, 6)));
      w.settle();
      const p = fire(w, arrow({ x: AX.x + dx * 0.4, y: 1.1, z: AX.z - 6 }, { x: dx * 0.6 / 7.2, y: 0, z: 1 }, { faction: 'player', ownerId: 1 }));
      w.step(emptyInput(), 30);
      expect(w.ds[0].hp() < 30, `dx ${dx}`).toBe(hit);
      expect(p.alive()).toBe(!hit && p.view().stuck);
    }
  });
});

describe('the sword and targeting around round stems', () => {
  it('a swipe does not reach a dummy squarely behind a stem, and does reach one beside it', () => {
    for (const [dx, hit] of [
      [0, false],
      [0.7, true],
    ] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20 + dx, 1.9), { hp: 30, awareness: 'alert' })], (l) => l.solids.push(stem(9500, -20, 1.0, 0.2, 4)));
      w.settle();
      w.clear();
      w.tap('attack');
      w.step(emptyInput(), 20);
      expect(w.events('hit').length > 0, `dx ${dx}`).toBe(hit);
    }
  });

  it('lock-on sees between the stems of a grove but not through one', () => {
    const grove = (l: { solids: Solid[] }) => {
      for (let i = -3; i <= 3; i++) if (i !== 0) l.solids.push(stem(9600 + i + 3, -20 + i * 1.2, 8, 0.25, 6));
      l.solids.push(stem(9610, -17.6, 12, 0.35, 6)); // hides dummy 51
    };
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 14), { hp: 30 }), dummy(51, AT(-17.6, 14.5), { hp: 30 })], grove);
    w.settle();
    w.clear();
    const i = w.input([], ['lock']);
    const c = chestOf(w.p);
    i.cameraPos = { x: c.x, y: c.y + 0.5, z: c.z - 3 };
    w.step(i);
    expect(w.events('lockOn')).toEqual([{ targetId: 50 }]); // through the gap in the grove
    expect(w.sim.physics.lineOfSight(c, chestOf(w.ds[1]))).toBe(false);
  });

  it('a plunge assassination from the top of a round post onto an unaware dummy below', () => {
    const w = makeArena(stub, AT(-20, 6, 3.01), Math.PI / 2, [dummy(50, AT(-18.6, 6), { awareness: 'unaware', hp: 30 })], (l) => l.solids.push(stem(9700, -20, 6, 0.45, 3)));
    w.settle();
    expect(w.p.pos.y).toBeGreaterThan(2.9); // standing on the post's round top
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['interact']));
    let n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });
});

describe('from inside a thicket (zones never block combat: line of sight is solids-only)', () => {
  const thicket = (l: { zones: { id: number; kind: 'thicket'; box: ReturnType<typeof box3> }[] }) => l.zones.push({ id: 9800, kind: 'thicket', box: box3(-24, -1, -3, -16, 5, 5) });

  it('soft targeting turns a swipe toward a target outside the thicket', () => {
    const w = makeArena(stub, AT(-20, 3), 0, [dummy(50, AT(-18.8, 6), { hp: 30, awareness: 'alert' })], thicket as never);
    w.settle();
    expect(w.sim.physics.inZone(w.p.bounds(), 'thicket')).toBe(true);
    expect(w.sim.physics.inZone(w.ds[0].bounds(), 'thicket')).toBe(false);
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 20);
    expect(w.events('hit').map((h) => h.targetId)).toEqual([50]);
  });

  it('lock-on picks a target inside and one outside the thicket', () => {
    for (const z of [2, 8]) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, z), { hp: 30 })], thicket as never);
      w.settle();
      w.clear();
      const i = w.input([], ['lock']);
      const c = chestOf(w.p);
      i.cameraPos = { x: c.x, y: c.y + 0.5, z: c.z - 3 };
      w.step(i);
      expect(w.events('lockOn'), `z ${z}`).toEqual([{ targetId: 50 }]);
    }
  });

  it('the assassination prompt (behind, sneaking) works on a target inside and outside the thicket', () => {
    for (const [pz, inside] of [
      [1.5, true],
      [3.8, false], // the player near the thicket's edge, the dummy just outside it
    ] as const) {
      const w = makeArena(stub, AT(-20, pz), 0, [dummy(50, AT(-20, pz + 1.8), { awareness: 'unaware', yaw: 0, hp: 30 })], thicket as never);
      expect(w.sim.physics.inZone(w.p.bounds(), 'thicket')).toBe(true);
      w.settle();
      w.step(w.input(['sneak']), 10);
      expect(w.sim.physics.inZone(w.ds[0].bounds(), 'thicket'), `inside ${inside}`).toBe(inside);
      expect(w.kit.combat.hud().prompt).toBe('Assassinate');
      w.step(w.input(['sneak'], ['interact']));
      w.step(w.input(['sneak']), 50);
      expect(w.ds[0].alive()).toBe(false);
    }
  });
});
