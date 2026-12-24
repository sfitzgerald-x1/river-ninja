// THE SOUTH POND COBBLESTONE ARCH BRIDGE (group 2002, mirror twin of pond-slab in ./pondCrossing.ts):
//  a. only group 2002's old wooden solids are replaced (negative ids in place); no other solid id moves anywhere;
//  b. the shape: 3.0 m clear walking width, max step <= 0.11 m, no gap, no coplanar faces, real parabolic vault;
//  c. the real player walks, runs, sprints and rolls across at full speed both ways without a hitch;
//  d. enemies (blade ninja and bandit) follow the player across both ways without getting stuck;
//  e. nobody gets stuck under the arch or at the parapets (runs, crouches, and drops from above).
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { MOVE } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { coplanarFaces } from '../ascent/validate';
import { realPlayer } from '../realTries.testkit';
import { POND_CROSSING, POND_SOUTH, POND_SOUTH_OF, POND_SOUTH_ON, pondSouthDeckY, pondSouthSoffitY } from './pondCrossing';

const T = 1_800_000;
const E = 1e-6;
const STEP = 0.11, FLOOR = 20.85;
const GAITS = ['walk', 'run', 'sprint'] as const;
type Gait = (typeof GAITS)[number];

const make = (on: boolean): Level => {
  POND_SOUTH_ON.on = on;
  try {
    return buildJourney(1);
  } finally {
    POND_SOUTH_ON.on = true;
  }
};
const keys = (gait: Gait, yaw: number, t: number): InputSpec =>
  gait === 'walk' ? { yaw, down: ['forward'], move: { x: 0, y: 0.45 } } : gait === 'run' ? { yaw, down: ['forward'] } : { yaw, down: ['forward', 'sprint'], held: { sprint: t } };
const at = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
const spread = (i: number, step = 0.618034) => (i * step) % 1;

function walker(level: Level) {
  const sim = new Sim(level);
  const { p } = realPlayer(sim);
  const speed = (): number => Math.hypot(p.vel.x, p.vel.z);
  const returns = (): number => p.unstuckReturns + p.hazardReturns;
  const step = (s: InputSpec = {}): void => void sim.step(inp(s), FIXED_DT);
  const put = (q: Vec3, settleFor = 20): boolean => {
    p.respawn(q, sim.context(inp(), FIXED_DT));
    const ok = Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 0.05 && Math.abs(p.pos.y - q.y) < 0.3;
    for (let k = 0; k < settleFor; k++) step();
    return ok;
  };
  const stands = (): boolean => p.body.grounded && p.body.mode === 'ground' && speed() < 1;
  const settle = (ticks: number, x0: number): boolean => {
    for (let k = 0; k < ticks && !stands(); k++) step(p.body.mode === 'swim' ? { yaw: x0 > p.pos.x ? Math.PI / 2 : -Math.PI / 2, down: ['forward'] } : {});
    return stands();
  };
  const walksAway = (): boolean => {
    const q = { ...p.pos };
    for (let b = 0; b < 8; b++)
      for (let k = 0; k < 90; k++) {
        step(keys('run', (b * Math.PI) / 4, 0));
        if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) >= 3) return true;
      }
    return false;
  };
  return { sim, p, speed, returns, step, put, stands, settle, walksAway };
}

describe('the south pond cobblestone arch bridge, seed 1', () => {
  let on: Level;
  let off: Level;
  let mine: Solid[];
  let deck: Solid[];
  let x0 = 0, south = 0, north = 0;
  const hw = POND_CROSSING.width / 2;

  beforeAll(() => {
    on = make(true);
    off = make(false);
    const rec = POND_SOUTH_OF.get(on)!;
    const ids = new Set(rec.ids);
    const dIds = new Set(rec.deckIds);
    mine = on.solids.filter((s) => ids.has(s.id));
    deck = on.solids.filter((s) => dIds.has(s.id));
    x0 = (deck[0].box.min.x + deck[0].box.max.x) / 2;
    south = deck[0].box.min.z;
    north = deck[deck.length - 1].box.max.z;
  }, T);

  it('a. only group 2002 is replaced (negative ids in place); no other solid id moves', () => {
    expect(POND_SOUTH_OF.has(off)).toBe(false);
    expect(deck.length).toBe(POND_CROSSING.treads);
    const restOn = on.solids.filter((s) => s.group !== POND_SOUTH.group);
    const restOff = off.solids.filter((s) => s.group !== POND_SOUTH.group);
    expect(restOn).toEqual(restOff);
    expect(mine.every((s) => s.id < 0 && s.group === POND_SOUTH.group)).toBe(true);
    expect(on.solids.at(-1)).toEqual(off.solids.at(-1));
    for (const k of Object.keys(off) as (keyof Level)[]) if (k !== 'solids') expect(on[k], `Level.${k}`).toEqual(off[k]);
    console.log(`SOUTH POND a: ${mine.length} pieces (${deck.length} treads), ${restOff.length} other solids untouched`);
  }, T);

  it('b. the shape: 3.0 m clear width, max step <= 0.11 m, no gap, no coplanar faces, real arch vault', () => {
    const bad: string[] = [];
    const ph = new PhysicsWorld(on);
    let step = 0, low = Infinity, high = -Infinity;
    for (const dx of [-1.2, 0, 1.2]) {
      const x = x0 + dx;
      let prev = NaN;
      for (let i = 0; i <= 380; i++) {
        const z = south - 1.5 + i * 0.05;
        const y = ph.groundHeight(x, z, (Number.isNaN(prev) ? ph.terrainHeight(x, z) : prev) + 0.5).y;
        const water = ph.waterAt(x, z);
        const d = Number.isNaN(prev) ? 0 : Math.abs(y - prev);
        step = Math.max(step, d);
        if (d > STEP + E) bad.push(`a step of ${d.toFixed(3)} m at (${x.toFixed(2)}, ${z.toFixed(2)})`);
        if (z >= south && z <= north) { low = Math.min(low, y); high = Math.max(high, y); }
        if (water && y <= water.surfaceY + 0.05) bad.push(`water at (${x.toFixed(2)}, ${z.toFixed(2)})`);
        prev = y;
      }
    }
    if (low < FLOOR) bad.push(`deck drops to ${low.toFixed(3)}`);
    if (high < POND_CROSSING.bankY + POND_SOUTH.crown - 0.05) bad.push(`crown only ${high.toFixed(3)}`);
    deck.forEach((s, i) => {
      const b = s.box;
      if (Math.abs((i + 1 < deck.length ? deck[i + 1].box.min.z : north) - b.max.z) > E) bad.push(`tread ${i}: gap at north end`);
      if (Math.abs(b.max.x - b.min.x - POND_CROSSING.width) > E) bad.push(`tread ${i}: width ${(b.max.x - b.min.x).toFixed(3)} != ${POND_CROSSING.width}`);
    });
    expect(pondSouthSoffitY(-52)).toBeCloseTo(21.81, 2);
    expect(pondSouthDeckY(-52)).toBeCloseTo(22.25, 2);
    const near = on.solids.filter((s) => s.box.max.x > x0 - 8 && s.box.min.x < x0 + 8 && s.box.max.z > south - 5 && s.box.min.z < north + 5);
    const ids = new Set(mine.map((s) => s.id));
    for (const q of coplanarFaces({ ...on, solids: near })) if (ids.has(q.a) || ids.has(q.b)) bad.push(`#${q.a} and #${q.b} share a plane, ${q.axis} ${q.at}`);
    console.log(`SOUTH POND b: max step ${(step * 100).toFixed(1)} cm, deck ${low.toFixed(2)}..${high.toFixed(2)}`);
    expect(bad).toEqual([]);
  });

  it('c. he walks, runs, sprints and rolls across at full speed both ways without a hitch', () => {
    const w = walker(on);
    const bad: string[] = [];
    const flat = {} as Record<Gait, number>;
    for (const g of GAITS) {
      w.put({ x: x0, y: w.sim.physics.groundHeight(x0, south - 2.5, 24).y + 0.01, z: south - 2.5 });
      for (let k = 0; k < 45; k++) w.step(keys(g, Math.PI, k * FIXED_DT));
      flat[g] = w.speed();
    }
    expect(flat.run).toBeCloseTo(MOVE.runSpeed, 1);
    expect(flat.sprint).toBeCloseTo(MOVE.sprintSpeed, 1);
    const done = { walk: 0, run: 0, sprint: 0 };
    const share = { walk: Infinity, run: Infinity, sprint: Infinity };
    let air = 0;
    for (const way of [1, -1]) for (let i = 0; i < 18; i++) {
      const gait = GAITS[i % 3];
      const start = way > 0 ? south - 3 : north + 3;
      const end = way > 0 ? north : south;
      const x = x0 - 1.0 + 2.0 * spread(i);
      const base = way > 0 ? 0 : Math.PI;
      const name = `${gait} ${way > 0 ? 'north' : 'south'} from x ${x.toFixed(2)}`;
      if (!w.put({ x, y: w.sim.physics.groundHeight(x, start, 24).y + 0.01, z: start })) bad.push(`${name}: no clear start`);
      const back = w.returns();
      let run = 0, longest = 0, lowest = Infinity, full = NaN, least = Infinity, where = '', arrived = false;
      for (let k = 0; k < 1200 && !arrived; k++) {
        w.step(keys(gait, base, k * FIXED_DT));
        const { z, y } = w.p.pos;
        run = w.p.body.grounded ? 0 : run + 1;
        longest = Math.max(longest, run);
        if (z > south && z < north) lowest = Math.min(lowest, y);
        if (Number.isNaN(full) && w.speed() >= 0.98 * flat[gait]) full = z;
        if (Math.abs(z - full) >= 1 && (end - z) * way > 0 && w.speed() < least) (least = w.speed()), (where = at(w.p.pos));
        arrived = (z - end) * way > 1;
      }
      air = Math.max(air, longest);
      const faults = [
        !arrived && `not across: ${at(w.p.pos)}`,
        longest > 8 && `${longest} ticks in the air`,
        lowest < FLOOR && `feet at ${lowest.toFixed(2)}`,
        w.returns() > back && 'the game put him back',
        !(least < Infinity) && 'never at full speed',
        least < 0.85 * flat[gait] && `down to ${least.toFixed(2)} m/s of ${flat[gait].toFixed(2)} at ${where}`,
      ].filter(Boolean);
      if (faults.length) bad.push(`${name}: ${faults.join('; ')}`);
      else done[gait]++;
      share[gait] = Math.min(share[gait], least / flat[gait]);
    }
    for (const way of [1, -1]) {
      const start = way > 0 ? south - 2 : north + 2;
      const end = way > 0 ? north : south;
      const base = way > 0 ? 0 : Math.PI;
      w.put({ x: x0, y: w.sim.physics.groundHeight(x0, start, 24).y + 0.01, z: start });
      const back = w.returns();
      let arrived = false;
      for (let k = 0; k < 600 && !arrived; k++) {
        w.step({ yaw: base, down: ['forward'], pressed: k % 45 === 10 ? ['dodge'] : [] });
        arrived = (w.p.pos.z - end) * way > 1;
      }
      if (!arrived) bad.push(`roll ${way > 0 ? 'north' : 'south'}: did not arrive (${at(w.p.pos)})`);
      if (w.returns() > back) bad.push(`roll ${way > 0 ? 'north' : 'south'}: game put him back`);
    }
    console.log(`SOUTH POND c: across ${GAITS.map((g) => `${g} ${done[g]} (min ${(share[g] * 100).toFixed(0)}%)`).join(', ')}; max air ${air} ticks`);
    expect(bad).toEqual([]);
  }, T);

  it('d. enemies follow him across both ways without getting stuck', () => {
    const bad: string[] = [];
    for (const way of [1, -1]) {
      const l = structuredClone(on);
      const ez = way > 0 ? south - 2.5 : north + 2.5;
      const pz = way > 0 ? south - 0.5 : north + 0.5;
      const targetZ = way > 0 ? north + 3 : south - 3;
      const ph = new PhysicsWorld(l);
      l.spawns.enemies = [
        { id: 99011, kind: 'ninja', class: 'blade', pos: { x: x0 - 0.4, y: ph.groundHeight(x0 - 0.4, ez, 24).y, z: ez }, yaw: way > 0 ? 0 : Math.PI, groupId: 9911 },
        { id: 99012, kind: 'ninja', class: 'bandit', pos: { x: x0 + 0.4, y: ph.groundHeight(x0 + 0.4, ez, 24).y, z: ez }, yaw: way > 0 ? 0 : Math.PI, groupId: 9912 },
      ];
      const sim = new Sim(l);
      const { p } = realPlayer(sim);
      components.spawnEnemies(sim, l);
      const enemies = sim.actors.filter((a) => a.id === 99011 || a.id === 99012);
      p.respawn({ x: x0, y: ph.groundHeight(x0, pz, 24).y + 0.01, z: pz }, sim.context(inp(), FIXED_DT));
      for (let k = 0; k < 900; k++) {
        const moving = (targetZ - p.pos.z) * way > 0.5;
        sim.step(inp(moving ? { yaw: way > 0 ? 0 : Math.PI, down: ['forward'], move: { x: 0, y: 0.65 } } : {}), FIXED_DT);
        if (enemies.every((e) => (e.pos.z - (way > 0 ? north : south)) * way > 0.5)) break;
      }
      for (const e of enemies) {
        if ((e.pos.z - (way > 0 ? north : south)) * way <= 0.5) bad.push(`way ${way > 0 ? 'N' : 'S'} enemy #${e.id} stuck at ${at(e.pos)}`);
      }
    }
    console.log(`SOUTH POND d: enemy chase both ways — ${bad.length} stuck`);
    expect(bad).toEqual([]);
  }, T);

  it('e. nobody gets stuck under the arch or at the parapets', () => {
    const w = walker(on);
    const ph = w.sim.physics;
    const bad: string[] = [];
    let [tries, drops, ok] = [0, 0, 0];
    const judge = (name: string, back: number) => {
      // (at z -54..-52 the pond is 1.65 m deep, so swimming freely >= 3 m out from under the arch counts as unstuck)
      const stood = w.settle(120, x0);
      const q = { ...w.p.pos };
      if (!stood && w.p.body.mode !== 'swim') bad.push(`${name}: not on feet or swimming (${at(q)} ${w.p.body.mode})`);
      else if (!w.walksAway()) bad.push(`${name}: held at ${at(q)} (${w.p.body.mode})`);
      else if (w.returns() > back) bad.push(`${name}: game put him back from ${at(q)}`);
      else ok++;
    };
    for (const z of [-56, -54, -52, -50, -48]) {
      for (const side of [-1, 1]) {
        for (const pace of ['run', 'sneak'] as const) {
          const sx = x0 + side * 3.0;
          const sy = Math.max(ph.terrainHeight(sx, z), 20.0) + 0.01;
          if (!w.put({ x: sx, y: sy, z })) continue;
          tries++;
          const back = w.returns();
          const yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          for (let k = 0; k < 120; k++) {
            w.step({ yaw, down: pace === 'sneak' ? ['forward', 'sneak'] : ['forward'], held: pace === 'sneak' ? { sneak: k * FIXED_DT } : undefined });
          }
          judge(`under arch ${pace} z=${z} from ${side > 0 ? '+x' : '-x'}`, back);
        }
      }
    }
    for (const z of [-59.7, -56, -52, -48, -44.3]) {
      for (const side of [-1, 1]) {
        const dy = ph.groundHeight(x0, z, 25).y + 0.01;
        if (w.put({ x: x0, y: dy, z })) {
          tries++;
          const back = w.returns();
          const yaw = side > 0 ? Math.PI / 4 : -Math.PI / 4;
          for (let k = 0; k < 60; k++) w.step(keys('sprint', yaw, k * FIXED_DT));
          judge(`into parapet z=${z} side=${side}`, back);
        }
        const px = x0 + side * (hw + POND_CROSSING.parapet.thick / 2);
        if (w.put({ x: px, y: pondSouthDeckY(z) + 3.5, z }, 0)) {
          drops++;
          judge(`drop onto parapet z=${z} side=${side}`, w.returns());
        }
      }
    }
    console.log(`SOUTH POND e: ${tries} under-arch/parapet tries + ${drops} parapet drops, ${ok} free`);
    expect(bad).toEqual([]);
  }, T);
});
