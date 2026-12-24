// THE WATCH, second version (watchV2.ts, `WATCH_V2_ON`, off by default) on the finished journey, seed 1: what stands there, that its
// bare stone cannot be climbed and its edges can, and that nothing else changes. Then the real player: up the stair, through all six lookouts,
// onto the gallery and onto the roof's peak, never inside a piece of it; up each outside climb without the stair; and not up the bare shaft.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, yawOf, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { BAND_STEP, WATCH_V2 as W, WATCH_V2_TAGS as T, watchV2Climbs, watchV2Flights } from './watchV2';
import { WATCH_V2_ON } from './watchV2On';

const LONG = 600_000;
type XZ = { x: number; z: number };

const build = (on: boolean): Level => {
  const was = WATCH_V2_ON.on;
  WATCH_V2_ON.on = on;
  try { return buildJourney(1); } finally { WATCH_V2_ON.on = was; }
};
const inRange = (s: Solid) => s.id <= W.firstId && s.id >= W.lastId;
const name = (s: Solid) => `${s.tag ?? s.material} #${s.id}`;
/** `u` m out from the axis on landing `k`'s side (1 west, 2 south, 3 east, 4 north ...) */
const out = (k: number, u: number): XZ => {
  const [x, z] = [[0, 1], [-1, 0], [0, -1], [1, 0]][k % 4];
  return { x: W.x + x * u, z: W.z + z * u };
};

describe('the watch, second version (seed 1)', () => {
  let off: Level, on: Level, mine: Solid[], ph: PhysicsWorld;
  beforeAll(() => {
    off = build(false);
    on = build(true);
    mine = on.solids.filter(inRange);
    ph = new PhysicsWorld(on);
  }, LONG);
  const tagged = (tag: string) => mine.filter((s) => s.tag === tag);
  const ground = ({ x, z }: XZ, from: number) => ph.groundHeight(x, z, from).y;

  it('is switched off by default, and then nothing of it exists', () => {
    expect(WATCH_V2_ON.on).toBe(false);
    const tags = new Set<string>(Object.values(T));
    expect(off.solids.filter((s) => inRange(s) || s.group === W.group || tags.has(s.tag ?? '')).map(name)).toEqual([]);
  });

  it('only its bare stone cannot be climbed; every piece has an id of its own from -4000 to -4499, and none sheds him', () => {
    console.log(`THE WATCH: ${mine.length} solids, ids ${W.firstId} to ${Math.min(...mine.map((s) => s.id))}: ${Object.values(T).map((t) => `${t} ${tagged(t).length}`).join(', ')}`);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBe(on.solids.filter((s) => s.group === W.group).length);
    expect(mine.map((s) => s.id).sort((a, b) => b - a)).toEqual(mine.map((_, i) => W.firstId - i));
    expect(mine.filter((s) => s.slideTop).map(name)).toEqual([]);
    expect(tagged(T.shaft).map((s) => s.climbable)).toEqual(W.drums.map(() => false));
    // (with the drums: the footings hidden in them, and the first flight, which is closed down to the ground)
    const bare = (s: Solid) => s.tag === T.shaft || (s.tag === T.footing && s.material === 'stone') || (s.tag === T.stair && s.box.min.y === W.foot);
    expect(mine.filter((s) => s.climbable !== !bare(s)).map(name)).toEqual([]);
  });

  it('has a climb of edges on each side, no two holds more than BAND_STEP apart, with room to stand on each', () => {
    const climbs = watchV2Climbs();
    expect(climbs.map((c) => c.side)).toEqual([1, 2, 3, 4]);
    expect(tagged(T.band).length).toBeGreaterThan(0);
    expect(tagged(T.ledge).length).toBeGreaterThan(0);
    for (const { side, holds } of climbs) {
      let was = ph.terrainHeight(holds[0].from.x, holds[0].from.z);
      for (const [i, h] of holds.entries()) {
        const at = `side ${side}, hold ${i} at ${h.top}`;
        // (the meadow is not quite level: 0.1 m for the first)
        expect(h.top - was, at).toBeLessThanOrEqual(BAND_STEP + (i ? 1e-6 : 0.1));
        was = h.top;
        const hit = ph.groundHeight(h.on.x, h.on.z, h.top + 0.05);
        expect(hit.y, `${at}: its top`).toBeCloseTo(h.top, 2);
        expect(hit.solid && inRange(hit.solid) && hit.solid.climbable && hit.solid.tag !== T.stair, `${at}: ${hit.solid && name(hit.solid)}`).toBe(true);
        const { x, z } = h.on;
        expect(ph.querySolids(box3(x - 0.35, h.top + 0.02, z - 0.35, x + 0.35, h.top + 1.72, z + 0.35)).map(name), `${at}: room to stand`).toEqual([]);
      }
    }
    // each band and each foothold: at least 0.8 m clear of the drum behind it, 1.2 m wide
    for (const { side, holds } of climbs) for (const { pieces: [p, ...more] } of holds) {
      if (!p || more.length) continue;
      const alongX = side % 2 === 1, { min, max } = p.box;
      const outer = alongX ? Math.max(W.x - min.x, max.x - W.x) : Math.max(W.z - min.z, max.z - W.z);
      const inner = alongX ? Math.min(Math.abs(W.x - min.x), Math.abs(max.x - W.x)) : Math.min(Math.abs(W.z - min.z), Math.abs(max.z - W.z));
      const drum = W.drums.find((d) => max.y < d.top - 0.1)?.r ?? W.drums[W.drums.length - 1].r;
      const label = `${p.tag}, side ${side}, top ${max.y}`;
      expect(outer - (max.y > W.gallery.y ? inner : drum), `${label}: deep`).toBeGreaterThanOrEqual(0.8);
      expect(alongX ? max.z - min.z : max.x - min.x, `${label}: wide`).toBeGreaterThanOrEqual(1.2 - 2e-3);
    }
    // under each lookout's lip, out past it: a foothold at most BAND_STEP below its floor, and one at most BAND_STEP below its cover's top
    W.landings.forEach(({ y, r1 }, i) => {
      const lip = r1 + W.bay.deep, tops = (u: number) => ph.groundHeight(out(i + 1, u).x, out(i + 1, u).z, y - 1).y;
      expect(y - tops(r1 - 1), `lookout ${i + 1}`).toBeLessThanOrEqual(BAND_STEP);
      expect(y + W.bay.cover - tops(lip + 1.35), `lookout ${i + 1}`).toBeLessThanOrEqual(BAND_STEP + 1e-6);
    });
  });

  it('moves nothing else: only the trees and plants on its ground go', () => {
    const near = (x: number, z: number) => Math.abs(x - W.x) <= 15.5 && Math.abs(z - W.z) <= 15.5;
    const kept = new Set(on.solids.map((s) => s.id));
    const gone = off.solids.filter((s) => !kept.has(s.id));
    expect(gone.filter((s) => s.tag !== 'trunk' || !near((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)).map(name)).toEqual([]);
    expect(on.solids.filter((s) => !inRange(s))).toEqual(off.solids.filter((s) => kept.has(s.id)));
    const plants = new Set(on.decor.map((d) => d.id));
    expect(off.decor.filter((d) => !plants.has(d.id) && !near(d.pos.x, d.pos.z))).toEqual([]);
    expect(on.decor).toEqual(off.decor.filter((d) => plants.has(d.id)));
    expect(on.solids[on.solids.length - 1].id).toBe(off.solids[off.solids.length - 1].id);
  });

  it('touches no other solid, and its feet are in the ground', () => {
    const others = on.solids.filter((s) => !inRange(s));
    const hits = mine.flatMap((m) => others.filter((s) => s.box.min.x < m.box.max.x && s.box.max.x > m.box.min.x && s.box.min.y < m.box.max.y && s.box.max.y > m.box.min.y && s.box.min.z < m.box.max.z && s.box.max.z > m.box.min.z).map((s) => `${name(m)}: ${name(s)}`));
    expect(hits).toEqual([]);
    for (const s of mine) {
      const { min, max } = s.box;
      let [lo, hi] = [Infinity, -Infinity];
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
        const h = ph.terrainHeight(min.x + ((max.x - min.x) * i) / 8, min.z + ((max.z - min.z) * j) / 8);
        [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
      }
      if (min.y === W.foot) expect(lo, `${name(s)}: its foot hangs free`).toBeGreaterThan(min.y + 0.1);
      // (room for him under everything else, over the cliff in the north too)
      else if (!hidden(s)) expect(min.y - hi, `${name(s)}: over the ground`).toBeGreaterThan(1.8);
    }
  });
  /** (inside the lowest drums, over ground he never stands on) */
  const hidden = (s: Solid) => s.tag === T.shaft || s.tag === T.footing;

  it('tapers from 9 m to 7.5 m and carries a clear, level gallery of 10 m with the well in its middle', () => {
    const drums = tagged(T.shaft).map(({ box: { min, max } }) => ({ r: (max.x - min.x) / 2, x: (min.x + max.x) / 2, z: (min.z + max.z) / 2, y0: min.y, y1: max.y }));
    expect(drums[0].r).toBeCloseTo(9, 3);
    expect(drums[drums.length - 1].r).toBeCloseTo(7.5, 3);
    drums.forEach((d, i) => {
      expect([d.x, d.z]).toEqual([108, 514]);
      if (i) expect([d.y0, d.r < drums[i - 1].r]).toEqual([drums[i - 1].y1, true]);
    });
    const [floor] = tagged(T.gallery);
    expect((floor.box.max.x - floor.box.min.x) / 2).toBeCloseTo(10, 3);
    expect(floor.box.max.y).toBeCloseTo(77.6, 3);
    // (between the well and the rim, 3 m up: nothing but the roof's eight posts)
    const blocks = new Set<string>();
    for (let a = 0; a < 360; a += 3) for (let r = 2; r <= 9.2; r += 0.3) {
      const x = W.x + Math.cos((a * Math.PI) / 180) * r, z = W.z + Math.sin((a * Math.PI) / 180) * r;
      expect(ground({ x, z }, 78)).toBeCloseTo(77.6, 3);
      for (const s of ph.querySolids(box3(x - 0.05, 77.65, z - 0.05, x + 0.05, 80.6, z + 0.05))) blocks.add(s.tag ?? '');
    }
    expect([...blocks]).toEqual([T.post]);
    const [well] = tagged(T.well);
    expect((well.box.max.x - well.box.min.x) / 2).toBeCloseTo(1.5, 3);
    expect(tagged(T.parapet).every((s) => Math.abs(s.box.max.y - s.box.min.y - 0.55) < 2e-3)).toBe(true);
  });

  it('has six lookouts, 4 m deep landings and steps of at most 0.35 m', () => {
    expect(tagged(T.bay).map((s) => s.box.max.y)).toEqual([55, 59.5, 64, 68.5, 73, 77]);
    expect(tagged(T.cover).length).toBe(18);
    for (const l of tagged(T.landing).slice(0, 6)) expect([l.box.max.x - l.box.min.x, l.box.max.z - l.box.min.z].some((v) => Math.abs(v - 4) < 2e-3)).toBe(true);
    for (const { steps } of watchV2Flights()) for (let j = 1; j < steps.length; j++) expect(steps[j].y - steps[j - 1].y).toBeLessThanOrEqual(0.35);
  });

  it('has a solid roof in courses he can walk, from 81.2 m to its peak at 84 m', () => {
    const roof = tagged(T.roof).sort((a, b) => a.box.max.y - b.box.max.y);
    expect(roof[0].box.min.y).toBeCloseTo(81.2, 3);
    expect((roof[0].box.max.x - roof[0].box.min.x) / 2).toBeCloseTo(8.2, 3);
    expect(roof[roof.length - 1].box.max.y).toBeCloseTo(84, 3);
    for (let i = 1; i < roof.length; i++) {
      expect(roof[i].box.min.y).toBeCloseTo(roof[i - 1].box.max.y, 3);
      expect(roof[i].box.max.y - roof[i - 1].box.max.y).toBeLessThanOrEqual(0.4);
    }
  });

  describe('the real player', () => {
    const start = (from: XZ, yaw: number): { sim: Sim; p: Player } => {
      const sim = new Sim({ ...on, spawns: { ...on.spawns, enemies: [] } });
      const p = createPlayer({ spawn: { x: from.x, y: sim.physics.terrainHeight(from.x, from.z) + 0.02, z: from.z }, yaw, autoRespawn: false });
      sim.add(p);
      return { sim, p };
    };
    const where = (p: Player) => `(${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), ${p.body.mode}`;
    /** one tick towards `to` (`stick` 0: he stands); he must not be inside anything afterwards */
    const step = (sim: Sim, p: Player, to: XZ, stick: number, jump: { down?: boolean; press?: boolean } = {}): void => {
      const i = emptyInput();
      i.cameraYaw = yawOf({ x: to.x - p.pos.x, y: 0, z: to.z - p.pos.z });
      i.move = { x: 0, y: stick };
      i.down.forward = stick > 0;
      i.down.jump = !!jump.down;
      i.pressed.jump = !!jump.press;
      sim.step(i, FIXED_DT);
      const { x, y, z } = p.pos, r = 0.35 - 0.02;
      const inside = sim.physics.querySolids(box3(x - r, y + 0.03, z - r, x + r, y + p.body.height - 0.03, z + r)).filter(inRange);
      if (inside.length) throw new Error(`he is inside ${name(inside[0])} at ${where(p)}`);
    };
    const dist = (p: Player, to: XZ) => Math.hypot(p.pos.x - to.x, p.pos.z - to.z);
    const go = (sim: Sim, p: Player, to: XZ, stick: number, near: number): void => {
      for (let k = 0; dist(p, to) > near; k++) {
        if (k > 600) throw new Error(`not at (${to.x.toFixed(2)}, ${to.z.toFixed(2)}) in 10 s: ${where(p)}`);
        step(sim, p, to, stick);
      }
    };
    const WALK = 0.45;

    it('runs up the stair from the ground, looks out of all six bays, stands on the gallery and climbs onto the roof', () => {
      const flights = watchV2Flights();
      const [a, b] = flights[0].line;
      const { sim, p } = start({ x: a.x - (b.x - a.x) * 1.5, z: a.z - (b.z - a.z) * 1.5 }, yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z } as Vec3));
      const hp = p.hp();
      for (let k = 0; k < 20; k++) step(sim, p, a, 0);
      flights.forEach(({ line }, i) => {
        for (const q of line) go(sim, p, q, 1, 1);
        const k = i + 1, { y, r1 } = W.landings[i];
        go(sim, p, out(k, r1 - 1.5), WALK, 0.4);
        go(sim, p, out(k, r1 + 1), WALK, 0.3);
        expect(p.pos.y, `lookout ${k}`).toBeCloseTo(y, 1);
        go(sim, p, out(k, r1 - 1.5), WALK, 0.4);
      });
      // (a slow walk, and he stops outside the roof's edge)
      const south = W.landings.length;
      go(sim, p, out(south, 9.15), 0.3, 0.1);
      for (let k = 0; k < 20; k++) step(sim, p, out(south, 0), 0);
      expect(p.body.grounded).toBe(true);
      expect(p.pos.y, `the gallery: ${where(p)}`).toBeCloseTo(77.6, 1);
      expect(dist(p, W), `clear of the eaves: ${where(p)}`).toBeGreaterThan(W.roof.r + 0.35);

      // up beside the eaves, a second jump at the top of the first, then in to the roof's edge
      let jumps = 0, was = p.pos.y;
      const roof = () => p.body.grounded && p.pos.y >= 81;
      for (let k = 0; k < 240 && !roof(); k++) {
        const press = jumps === 0 || (jumps === 1 && k > 8 && p.pos.y <= was);
        if (press) jumps++;
        was = p.pos.y;
        step(sim, p, out(south, 0), jumps === 2 && p.pos.y > 79.7 || p.pos.y > 81 || p.body.mode !== 'air' && k > 8 ? 1 : 0, { down: true, press });
      }
      expect(roof(), `on the roof: ${where(p)}`).toBe(true);
      for (let k = 0; k < 20; k++) step(sim, p, out(south, 0), 0);
      go(sim, p, W, WALK, 0.3);
      expect(p.pos.y, `the peak: ${where(p)}`).toBeCloseTo(84, 1);
      expect([p.hp(), p.unstuckReturns, p.hazardReturns]).toEqual([hp, 0, 0]);
    }, LONG);

    it.each([[1, 'west'], [2, 'south'], [3, 'east'], [4, 'north']] as const)('climbs the outside from the meadow, hold by hold, without the stair: side %i, the %s', (side: number, _name: string) => {
      const { holds } = watchV2Climbs()[side - 1];
      const { sim, p } = start(holds[0].from, yawOf({ x: W.x - holds[0].from.x, y: 0, z: W.z - holds[0].from.z }));
      const hp = p.hp();
      const noStair = () => {
        const under = sim.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.05);
        if (p.body.grounded && under.solid?.tag === T.stair && p.pos.y - under.y < 0.1) throw new Error(`he is on the stair at ${where(p)}`);
      };
      holds.forEach((h, i) => {
        const at = `side ${side}, hold ${i} at ${h.top}`;
        go(sim, p, h.from, 0.3, 0.1);
        for (let k = 0; k < 15; k++) step(sim, p, W, 0);
        noStair();
        if (h.walk) go(sim, p, h.on, WALK, 0.15);
        else {
          // one plain jump towards it, then press jump once in ledgeHang to mantle up
          for (let k = 0; k < 240 && !(p.body.grounded && p.pos.y > h.top - 0.1); k++) step(sim, p, h.on, 1, { down: true, press: k === 0 || (p.body.mode === 'ledgeHang' && k % 10 === 0) });
        }
        for (let k = 0; k < 15; k++) step(sim, p, W, 0);
        noStair();
        expect(p.body.grounded, `${at}: ${where(p)}`).toBe(true);
        expect(p.pos.y, `${at}: ${where(p)}`).toBeCloseTo(h.top, 1);
      });
      // (the south one ends on the gallery: the way in there has no block to take the eaves from)
      if (side !== W.landings.length % 4) {
        go(sim, p, W, WALK, 0.3);
        expect(p.pos.y, `the peak: ${where(p)}`).toBeCloseTo(84, 1);
      } else expect(p.pos.y).toBeCloseTo(77.6, 1);
      expect([p.hp(), p.unstuckReturns, p.hazardReturns]).toEqual([hp, 0, 0]);
    }, LONG);

    it("does not climb the shaft's bare face", () => {
      // (between the east and the north, where no flight passes under 67 m and there is no band)
      const a = (335 * Math.PI) / 180;
      const from = { x: W.x - Math.sin(a) * 10.4, z: W.z + Math.cos(a) * 10.4 };
      const { sim, p } = start(from, yawOf({ x: W.x - from.x, y: 0, z: W.z - from.z }));
      for (let k = 0; k < 20; k++) step(sim, p, W, 0);
      let up = 0, high = -Infinity;
      const modes = new Set<string>();
      for (let k = 0; k < 1200; k++) {
        const press = p.body.grounded && k % 15 === 0;
        if (press) up = 12;
        step(sim, p, W, 1, { down: up-- > 0, press });
        high = Math.max(high, p.pos.y);
        modes.add(p.body.mode);
      }
      expect([...modes]).not.toContain('climb');
      // (the lowest drum's rim is an edge a jump may just reach: from there no face takes him further)
      expect(high, where(p)).toBeLessThan(W.drums[0].top + 2.5);
      expect([p.unstuckReturns, p.hazardReturns]).toEqual([0, 0]);
    }, LONG);
  });
});
