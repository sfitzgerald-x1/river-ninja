// THE WAYSTATION VILLAGE (waystationVillage.ts, `WAYSTATION_VILLAGE_ON`) on the finished journey, seeds 1-3: its seven houses, its low fence and its open
// fire keep clear of each other, of every tree and of the guards' places. Then the real player (seed 1): he jumps the fence from both sides,
// and nothing holds him in the alleys between the houses, or between a house and the fence. And with its switch off and on, no solid that stays
// changes its id or its box (Sol on 7130fde1).
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf, type Box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { WAYSTATION_VILLAGE as V, WAYSTATION_VILLAGE_ON } from './waystationVillageOn';

const T = 600_000;
type XZ = { x: number; z: number };
type Run = { name: string; x0: number; z0: number; x1: number; z1: number };

const HOUSE_TAGS = new Set(['teahouse', 'storehouse', 'farm-thatch', 'farm-tile']);
const PLANTS = new Set<string>(['pine', 'maple', 'blossom', 'bamboo', 'grass', 'reeds']);
const FENCE_HIGH = 1.1;
const FENCES: readonly Run[] = [
  { name: 'west', x0: 23.5, z0: 364.0, x1: 23.7, z1: 399.5 },
  { name: 'north-west', x0: 23.5, z0: 399.3, x1: 44.6, z1: 399.5 },
  { name: 'north-east', x0: 54.4, z0: 399.3, x1: 56.4, z1: 399.5 },
  { name: 'east', x0: 64.6, z0: 364.0, x1: 64.8, z1: 389.0 },
  { name: 'south-west', x0: 23.5, z0: 364.0, x1: 43.2, z1: 364.2 },
  { name: 'south-east', x0: 50.0, z0: 364.0, x1: 64.8, z1: 364.2 },
];
const FIRE: XZ = { x: 48.5, z: 384.5 };
const SEATED: XZ = { x: 45.5, z: 392.3 };
const PATROL: readonly XZ[] = [{ x: 50, z: 392 }, { x: 58, z: 393 }];

const mid = (b: Box3): XZ => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
const inVillage = ({ x, z }: XZ) => x >= V.x0 && x <= V.x1 && z >= V.z0 && z <= V.z1;
/** m in plan, from a point to a box and from box to box (0: they touch or overlap) */
const toBox = ({ x, z }: XZ, b: Box3) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
const apart = (a: Box3, b: Box3) => Math.hypot(Math.max(a.min.x - b.max.x, 0, b.min.x - a.max.x), Math.max(a.min.z - b.max.z, 0, b.min.z - a.max.z));
const near = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z) < 0.01;
const nameOf = (s: Solid) => `${s.tag ?? s.material} #${s.id}`;

const housesOf = (l: Level) => l.solids.filter((s) => HOUSE_TAGS.has(s.tag ?? '') && inVillage(mid(s.box)));
const runIs = (b: Box3, f: Run) => Math.max(Math.abs(b.min.x - f.x0), Math.abs(b.min.z - f.z0), Math.abs(b.max.x - f.x1), Math.abs(b.max.z - f.z1)) < 1e-3;
const fenceOf = (l: Level, f: Run): Solid[] => l.solids.filter((s) => s.tag === 'village-fence' && runIs(s.box, f));

// Quick CI audits seed 1 and both real-player cases; Nightly also requires the named structural repeats.
for (const seed of [1, 2, 3])
  describe(`the waystation village, seed ${seed}`, () => {
    let l: Level;
    beforeAll(() => {
      l = buildJourney(seed);
    }, T);

    it('seven houses, and no trunk within 0.5 m of one', () => {
      const houses = housesOf(l);
      expect(houses.length).toBe(7);
      const trunks = l.solids.filter((s) => s.tag === 'trunk');
      expect(houses.flatMap((h) => trunks.filter((t) => apart(h.box, t.box) < 0.5).map((t) => `${nameOf(h)}: ${nameOf(t)}`))).toEqual([]);
    });

    it('its ground is clear: no trunk, and no plant but the kitchen garden\'s', () => {
      const insideFence = (q: { x: number; z: number }) => q.x >= 23.7 && q.x <= 64.6 && q.z >= 364.2 && q.z <= 399.3;
      const trunks = l.solids.filter((s) => s.tag === 'trunk' && insideFence(mid(s.box))).map(nameOf);
      const plants = l.decor.filter((d) => PLANTS.has(d.kind) && d.tag !== 'tall' && insideFence(d.pos)).map((d) => `${d.kind} #${d.id} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`);
      expect([...trunks, ...plants]).toEqual([]);
    });

    it('six runs of fence, 1.1 m over their highest ground, each at least 1.5 m from every house wall', () => {
      const hf = new Heightfield(l.terrain);
      const houses = housesOf(l);
      for (const f of FENCES) {
        const found = fenceOf(l, f);
        expect(found.length, f.name).toBe(1);
        const { box } = found[0];
        let ground = -Infinity;
        for (let x = f.x0; x <= f.x1 + 1e-9; x += 0.1) for (let z = f.z0; z <= f.z1 + 1e-9; z += 0.1) ground = Math.max(ground, hf.height(x, z));
        expect(Math.abs(box.max.y - ground - FENCE_HIGH), `${f.name}: ${(box.max.y - ground).toFixed(2)} m high`).toBeLessThan(0.15);
        // (the south-east run stands exactly 1.5 m from cottage A: room for the rounding)
        for (const h of houses) expect(apart(box, h.box), `${f.name} to ${nameOf(h)}`).toBeGreaterThanOrEqual(1.5 - 1e-6);
      }
    });

    it('the fire burns at least 4 m from every solid and every plant', () => {
      const fires = l.decor.filter((d) => d.kind === 'campfire' && inVillage(d.pos));
      expect(fires.map((d) => [d.pos.x, d.pos.z])).toEqual([[FIRE.x, FIRE.z]]);
      const close = [
        ...l.solids.filter((s) => s.tag !== 'seat' && toBox(FIRE, s.box) < 4).map(nameOf),
        ...l.decor.filter((d) => PLANTS.has(d.kind) && Math.hypot(d.pos.x - FIRE.x, d.pos.z - FIRE.z) < 4).map((d) => `${d.kind} #${d.id}`),
      ];
      expect(close).toEqual([]);
    });

    it('the guards stand clear: the patrol\'s two ends and the resting blade, who faces the fire', () => {
      const seated = l.spawns.enemies.find((e) => e.id === 2103)!;
      expect(near(seated.pos, SEATED)).toBe(true);
      expect(seated.rest).toBe('sit');
      expect(seated.yaw).toBeCloseTo(yawOf({ x: FIRE.x - SEATED.x, y: 0, z: FIRE.z - SEATED.z }), 2);
      const ends = l.spawns.enemies.find((e) => e.id === 2102)!.patrol!;
      expect(ends.length).toBe(PATROL.length);
      expect(ends.every((p, i) => near(p, PATROL[i]))).toBe(true);
      const tight = [seated.pos, ...ends].flatMap((p) => l.solids.filter((s) => s.tag !== 'seat' && toBox(p, s.box) <= 0.6).map((s) => `(${p.x}, ${p.z}): ${nameOf(s)}`));
      expect(tight).toEqual([]);
    });
  });

describe('the waystation village moves no other solid: its switch off and on', () => {
  const build = (seed: number, on: boolean): Level => {
    const was = WAYSTATION_VILLAGE_ON.on;
    WAYSTATION_VILLAGE_ON.on = on;
    try { return buildJourney(seed); } finally { WAYSTATION_VILLAGE_ON.on = was; }
  };
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: every new solid has an id of its own from -2500 down; every other keeps its id and its box, and only trunks on the village's ground go`, () => {
      const off = build(seed, false);
      const on = build(seed, true);
      const before = new Map(off.solids.map((s) => [s.id, s]));
      const after = new Map(on.solids.map((s) => [s.id, s]));
      expect(before.size, 'off: an id used twice').toBe(off.solids.length);
      expect(after.size, 'on: an id used twice').toBe(on.solids.length);

      // (three houses: 6 + 6 + 7 pieces; six runs of fence; nine props)
      const added = on.solids.filter((s) => !before.has(s.id));
      expect(added.filter((s) => s.id > -2500).map(nameOf), 'a new solid above -2500').toEqual([]);
      expect(added.map((s) => s.id).sort((a, b) => b - a)).toEqual(Array.from({ length: 34 }, (_, i) => -2500 - i));

      const gone = off.solids.filter((s) => !after.has(s.id));
      expect(gone.filter((s) => s.tag !== 'trunk' || !inVillage(mid(s.box))).map(nameOf), "gone, and no trunk on the village's ground").toEqual([]);

      const changed = off.solids.filter((s) => after.has(s.id) && JSON.stringify(after.get(s.id)!.box) !== JSON.stringify(s.box));
      expect(changed.map(nameOf), 'another box').toEqual([]);
      // (every other field and the order in the list, too)
      expect(on.solids.filter((s) => before.has(s.id))).toEqual(off.solids.filter((s) => after.has(s.id)));
      console.log(`WAYSTATION VILLAGE seed ${seed}: ${added.length} solids added, ${gone.length} trunks cleared, ${off.solids.length - gone.length} kept as they were`);
    }, T);
});

describe('the waystation village, the real player (seed 1)', () => {
  let level: Level;
  beforeAll(() => {
    const l = buildJourney(1);
    level = { ...l, spawns: { ...l.spawns, enemies: [] } };
  }, T);

  /** he stands at (x, z), `up` m over the ground */
  const place = ({ x, z }: XZ, yaw: number, up = 0): { sim: Sim; p: Player } => {
    const sim = new Sim(level);
    // (the terrain's height: the roofs overhang the alleys)
    const p = createPlayer({ spawn: { x, y: sim.physics.terrainHeight(x, z) + up, z }, yaw, autoRespawn: false });
    sim.add(p);
    return { sim, p };
  };
  const step = (sim: Sim, yaw: number, o: { forward?: boolean; jump?: boolean; pressed?: boolean } = {}): void => {
    const i = emptyInput();
    i.cameraYaw = yaw;
    if (o.forward) {
      i.move = { x: 0, y: 1 };
      i.down.forward = true;
    }
    if (o.jump) i.down.jump = true;
    if (o.pressed) i.pressed.jump = true;
    sim.step(i, FIXED_DT);
  };
  const returns = (p: Player) => p.unstuckReturns + p.hazardReturns;

  /** A run-up of 2.5 m straight at the fence and one jump 1.4 m before it: null when he lands beyond it, else what went wrong */
  const jumpOver = (at: XZ, out: XZ): string | null => {
    const from = { x: at.x + out.x * 2.5, z: at.z + out.z * 2.5 };
    const yaw = yawOf({ x: -out.x, y: 0, z: -out.z });
    const { sim, p } = place(from, yaw);
    const hp = p.hp();
    /** m to the fence's middle line; below 0 he is beyond it */
    const left = () => (p.pos.x - at.x) * out.x + (p.pos.z - at.z) * out.z;
    const say = (why: string) => `(${from.x.toFixed(1)}, ${from.z.toFixed(1)}): ${why} at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), ${p.body.mode}`;
    for (let k = 0; k < 20; k++) step(sim, yaw);
    let jumped = -1;
    for (let k = 0; k < 180; k++) {
      const now = jumped < 0 && left() < 1.4;
      if (now) jumped = k;
      step(sim, yaw, { forward: left() > -0.8, jump: jumped >= 0 && k - jumped < 14, pressed: now });
      if (p.body.mode === 'ledgeHang') return say('hangs from it');
      if (p.hp() < hp || returns(p) > 0) return say('hurt or put back');
      if (left() < -0.5 && p.body.grounded) return null;
    }
    return say('not over it in 3 s');
  };

  it('a) he jumps the west and the south fence, from outside and from inside', () => {
    const west = [368, 376, 392].map((z) => ({ at: { x: 23.6, z }, out: { x: -1, z: 0 } }));
    const south = [27, 53].map((x) => ({ at: { x, z: 364.1 }, out: { x: 0, z: -1 } }));
    const failed = [...west, ...south].flatMap(({ at, out }) => [jumpOver(at, out), jumpOver(at, { x: -out.x, z: -out.z })]).filter((q) => q !== null);
    expect(failed).toEqual([]);
  }, T);

  const ALLEYS: readonly (XZ & { name: string })[] = [
    { name: 'west shed / tea house', x: 32.1, z: 382.5 },
    { name: 'west shed / tea house, by the corner', x: 31, z: 383.6 },
    { name: 'west shed / west fence', x: 24.75, z: 384.5 },
    { name: 'woods-store / east fence', x: 63.65, z: 381 },
    { name: 'woods-store / east fence, its north end', x: 63.65, z: 384 },
    { name: 'cottage C / north-west fence', x: 45.4, z: 398.6 },
    { name: 'cottage C / north-east fence', x: 53.6, z: 398.6 },
  ];
  /** 2 s of one thing (let go, or walking at `yaw`): what held him. 4 m off he is free, and it ends. A shake: thrown back and forth, over 1 cm
   *  a tick each way */
  const twoSeconds = (sim: Sim, p: Player, yaw: number, forward: boolean): string[] => {
    let hangs = 0;
    let shakes = 0;
    let was: Vec3 = { ...p.pos };
    let d = { x: 0, z: 0 };
    const from = { ...p.pos };
    for (let k = 0; k < 2 / FIXED_DT && Math.hypot(p.pos.x - from.x, p.pos.z - from.z) < 4; k++) {
      step(sim, yaw, { forward });
      const e = { x: p.pos.x - was.x, z: p.pos.z - was.z };
      if (Math.hypot(d.x, d.z) > 0.01 && Math.hypot(e.x, e.z) > 0.01 && d.x * e.x + d.z * e.z < 0) shakes++;
      if (p.body.mode === 'ledgeHang') hangs++;
      d = e;
      was = { ...p.pos };
    }
    return [...(hangs ? [`${hangs} ticks hanging`] : []), ...(shakes ? [`${shakes} shakes`] : []), ...(returns(p) ? ['put back'] : []), ...(forward || p.body.grounded ? [] : [`not on his feet (${p.body.mode})`])];
  };

  it('b) dropped or walking in the alleys, nothing holds him', () => {
    const held: string[] = [];
    for (const a of ALLEYS) {
      let ways = 0;
      for (let k = 0; k < 8; k++) {
        const yaw = (k * Math.PI) / 4;
        const { sim, p } = place(a, yaw, 1);
        const dropped = twoSeconds(sim, p, yaw, false);
        const from = { ...p.pos };
        const walked = twoSeconds(sim, p, yaw, true);
        if (Math.hypot(p.pos.x - from.x, p.pos.z - from.z) > 2) ways++;
        held.push(...dropped.map((q) => `${a.name}, dropped: ${q}`), ...walked.map((q) => `${a.name}, walking ${k * 45}°: ${q}`));
      }
      // (an alley has two ends)
      if (ways < 2) held.push(`${a.name}: he gets away in only ${ways} of 8 directions`);
    }
    expect(held).toEqual([]);
  }, T);
});
