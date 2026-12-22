// THE DEN's PLACE (den.ts) on the finished journey, built with it off and on: off, the level has no trace of it; on, only what its record
// names is gone and only its own pieces are new; the great red crown is alone and in sight; the ring round it is free; and the real
// player, put down on the trunk, the well, its roof or between them, always ends on the ground and walks away.
// Seeds 1–3; 1–12 in the long form (`JOURNEY_LONG=1`).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { legBudgetProblems } from '../relief';
import * as den from './den';
import { along, EMPRESS_WOODS, EMPRESS_WOODS_TAG, empressOpen, inCrownLane } from './empressWoods';
import { lateFaults, lateOwn, within, without } from './latePieces.testkit';
import { longForm } from './mode';

const { DEN, DEN_ON } = den;
const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
type Solid = Level['solids'][number];
type Plant = Level['decor'][number];
type P2 = readonly [number, number];
const TREE = DEN.tree.at, WELL = DEN.well.at;
const mid = (s: Solid): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const rad = (s: Solid) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
const apart = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const place = (d: Plant): P2 => [d.pos.x, d.pos.z];
/** the point of a solid's plan nearest to `p`, as an offset from `p` */
const nearest = (s: Solid, p: P2): P2 => {
  if (s.shape === 'cylinder') {
    const [x, z] = mid(s), d = apart([x, z], p), k = d > rad(s) ? (d - rad(s)) / d : 0;
    return [(x - p[0]) * k, (z - p[1]) * k];
  }
  return [Math.max(s.box.min.x, Math.min(p[0], s.box.max.x)) - p[0], Math.max(s.box.min.z, Math.min(p[1], s.box.max.z)) - p[1]];
};
const at = (p: P2) => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`;
const TREES = ['maple', 'pine', 'blossom', 'bamboo'];

function build(seed: number, on: boolean): Level {
  const was = DEN_ON.on;
  DEN_ON.on = on;
  try { return buildJourney(seed); } finally { DEN_ON.on = was; }
}

it('it is off by default, and then the level is built without the call', () => {
  expect(DEN_ON.on).toBe(false);
  const called = vi.spyOn(den, 'journeyDen');
  try {
    const plain = buildJourney(1);
    expect(called).not.toHaveBeenCalled();
    expect(JOURNEY_PARTS.get(plain)!.legs.flatMap((l) => l.late ?? []).filter((a) => a.structures.checks.den)).toEqual([]);
    expect([...plain.decor, ...plain.solids].filter((q) => q.tag?.startsWith('den-') || ('cameraTag' in q && q.cameraTag))).toEqual([]);
  } finally {
    called.mockRestore();
  }
}, T);

for (const seed of SEEDS)
  describe(`the den's place, seed ${seed}`, () => {
    let off: Level, on: Level, own: ReturnType<typeof lateOwn>, ph: PhysicsWorld;
    let mine: Solid[], plants: Plant[];
    const h = (x: number, z: number) => ph.terrain.height(x, z);
    const rec = () => own.structure.checks.den!;
    beforeAll(() => {
      off = build(seed, false);
      on = build(seed, true);
      own = lateOwn(on, (q) => q.checks.den !== undefined);
      ph = new PhysicsWorld(on);
      mine = on.solids.filter((q) => within(q, own.solids));
      plants = on.decor.filter((q) => within(q, own.decor));
    }, T);

    it('only its own pieces are new and only what its record names is gone; the rest is as it was, ids and all; the budgets are as before', () => {
      const R = rec();
      const noStone = R.boulders.filter((b) => !off.solids.some((s) => s.id === b.id));
      console.log(`DEN seed ${seed}: ${JSON.stringify(R.counts)}; no place for ${R.noPlace.length}; replacements at most ${Math.max(0, ...R.again.map((q) => q.off)).toFixed(1)} m off; the last of the further trees had ${R.more.at(-1)?.room ?? '-'} m round it; ${noStone.length} boulders named that the assembly had dropped`);
      const goneSolids = new Set([...R.boulders.map((q) => q.id), ...[...R.maples, ...R.greened].flatMap((q) => q.trunk ?? [])]);
      const goneDecor = new Set([...R.maples, ...R.greened].map((q) => q.id));
      expect(without(on.solids, own.solids)).toEqual(off.solids.filter((q) => !goneSolids.has(q.id)));
      expect(without(on.decor, own.decor)).toEqual(off.decor.filter((q) => !goneDecor.has(q.id)));
      for (const k of Object.keys(off) as (keyof Level)[]) if (k !== 'solids' && k !== 'decor') expect(on[k], `Level.${k}`).toEqual(off[k]);
      // (what is named was what its rule says: maples, trunks and round boulders, nothing else)
      for (const s of off.solids) if (goneSolids.has(s.id)) expect(s.tag === 'trunk' || (s.tag === 'rock' && s.shape === 'cylinder'), `solid ${s.id} ${s.tag}`).toBe(true);
      for (const d of off.decor) if (goneDecor.has(d.id)) expect([d.kind, d.tag === 'shrub'], `decor ${d.id}`).toEqual(['maple', false]);
      // (the last structure of all, and each piece as planted)
      expect(Math.max(...on.solids.map((q) => q.id))).toBe(own.solids[1] - 1);
      expect(Math.max(...on.decor.map((q) => q.id))).toBe(own.decor[1] - 1);
      expect(lateFaults(on, own)).toEqual([]);
      expect(legBudgetProblems(on)).toEqual(legBudgetProblems(off));
    }, T);

    it('the great tree and the well are what was ordered; at least 1.4 m between trunk and well, and nothing in it', () => {
      const [ty, wy] = [h(...TREE), h(...WELL)];
      const red = plants.filter((d) => d.tag === DEN.tree.tag);
      expect(red.length).toBe(1);
      expect([red[0].kind, ...place(red[0])]).toEqual(['maple', ...TREE]);
      expect(red[0].scale * EMPRESS_WOODS.lane.maple).toBeCloseTo(27, 6);
      const mark = plants.filter((d) => d.tag === DEN.well.tag);
      expect(mark.length).toBe(1);
      expect([...place(mark[0]), mark[0].yaw]).toEqual([...WELL, DEN.well.yaw]);
      const tree = mine.filter((s) => s.cameraTag === 'duel-tree'), well = mine.filter((s) => s.tag?.startsWith('den-well'));
      expect([tree.length, well.length]).toEqual([1, 4]);
      for (const s of [...tree, ...well]) expect(s).toMatchObject({ shape: 'cylinder', climbable: false, slideTop: true });
      const sizes = (s: Solid, y: number) => [rad(s), s.box.min.y - y, s.box.max.y - y].map((v) => Math.round(v * 100) / 100);
      expect(tree[0].tag).toBe('trunk');
      expect(sizes(tree[0], ty)).toEqual([1.5, -0.6, 12]);
      const ring = well.find((s) => s.tag === DEN.well.tag)!, roof = well.find((s) => s.tag === DEN.well.roofTag)!;
      expect([sizes(ring, wy)[0], sizes(ring, wy)[2]]).toEqual([1.15, 1.05]);
      expect(sizes(roof, wy)).toEqual([1.35, 2.37, 3.6]);
      const posts = well.filter((s) => s.tag === DEN.well.postTag);
      for (const s of posts) {
        expect(sizes(s, wy)).toEqual([0.14, 0.83, 2.57]);
        // (in the well's own frame: 0.975 m along its x, 0 along its z)
        const [dx, dz] = [mid(s)[0] - WELL[0], mid(s)[1] - WELL[1]], [c, q] = [Math.cos(DEN.well.yaw), Math.sin(DEN.well.yaw)];
        expect(Math.abs(dx * c - dz * q)).toBeCloseTo(0.975, 2);
        expect(dx * q + dz * c).toBeCloseTo(0, 2);
      }
      expect(apart(mid(posts[0]), mid(posts[1]))).toBeCloseTo(1.95, 2);
      for (const s of well) expect(apart(mid(s), mid(tree[0])) - rad(s) - rad(tree[0]), `${s.tag} to the trunk`).toBeGreaterThanOrEqual(DEN.well.gap);
      const between = { x0: TREE[0] + DEN.tree.r, x1: WELL[0] - DEN.well.ring.r, z0: WELL[1] - DEN.well.ring.r, z1: WELL[1] + DEN.well.ring.r };
      const inIt = on.solids.filter((s) => !tree.includes(s) && !well.includes(s) && s.box.max.x > between.x0 && s.box.min.x < between.x1 && s.box.max.z > between.z0 && s.box.min.z < between.z1);
      expect(inIt.map((s) => `${s.tag} ${s.id} ${at(mid(s))}`)).toEqual([]);
    }, T);

    it('in the lane to its crown stands no maple and no boulder, old or new; each maple taken has its summer tree within 25 m', () => {
      const R = rec();
      const inLane = on.decor.filter((d) => d.kind === 'maple' && d.tag !== 'shrub' && d.scale > DEN.grown && apart(place(d), TREE) > DEN.lane.near && inCrownLane(h, d.pos.x, d.pos.y, d.pos.z, d.scale));
      expect(inLane.map((d) => `#${d.id} ${at(place(d))} ${d.tag ?? ''}`)).toEqual([]);
      const tall = on.solids.filter((s) => s.tag === 'rock' && s.shape === 'cylinder' && s.box.max.y - h(...mid(s)) > DEN.boulder.tall);
      expect(tall.filter((s) => inCrownLane(h, mid(s)[0], s.box.max.y, mid(s)[1], 0)).map((s) => `boulder ${s.id} ${at(mid(s))}`)).toEqual([]);
      expect(tall.filter((s) => along(EMPRESS_WOODS.trail.line, ...mid(s)) - rad(s) < DEN.boulder.trail).map((s) => `boulder ${s.id} ${at(mid(s))} by the trail`)).toEqual([]);
      expect(R.noPlace).toEqual([]);
      expect(R.again.map((q) => q.of)).toEqual(R.maples.map((q) => q.id));
      for (const [i, q] of R.again.entries()) {
        const old = R.maples[i];
        expect(apart([q.x, q.z], [old.x, old.z]), `for maple ${old.id}`).toBeLessThanOrEqual(DEN.again.far + 0.01);
        expect(plants.filter((d) => d.tag === EMPRESS_WOODS_TAG && apart(place(d), [q.x, q.z]) < 0.002).length, `for maple ${old.id}`).toBe(1);
      }
    }, T);

    it('the new trees keep the wood’s rules: open ground open, spacing, a trunk each, room for a body; the further ones 4.5 m off any tree', () => {
      const R = rec();
      const fresh = [...R.again, ...R.more].map((q): P2 => [q.x, q.z]);
      expect(R.more.length).toBeLessThanOrEqual(DEN.more);
      expect(plants.filter((d) => d.tag === EMPRESS_WOODS_TAG).length).toBe(fresh.length + R.greened.length);
      const bad: string[] = [];
      for (const p of fresh) {
        if (empressOpen(...p)) bad.push(`${at(p)} in the open ground`);
        const t = mine.filter((s) => s.tag === 'trunk' && apart(mid(s), p) < 0.002);
        if (t.length !== 1) { bad.push(`${at(p)}: ${t.length} trunks`); continue; }
        expect(t[0]).toMatchObject({ shape: 'cylinder', material: 'wood', climbable: false, slideTop: true });
        for (const s of on.solids) if (s !== t[0] && s.box.max.y > t[0].box.min.y + 0.6 && s.box.min.y < t[0].box.max.y && Math.hypot(...nearest(s, p)) - rad(t[0]) < 1.4) bad.push(`${at(p)}: ${s.tag} ${s.id} beside it`);
      }
      const trees = on.decor.filter((d) => TREES.includes(d.kind) && d.tag !== 'shrub').map(place);
      for (const q of R.more) for (const p of trees) { const d = apart(p, [q.x, q.z]); if (d > 0.002 && d < DEN.meadow.space - 0.002) bad.push(`${at([q.x, q.z])}: a tree ${d.toFixed(2)} m off`); }
      expect(bad).toEqual([]);
    }, T);

    it('round it the wood is green: within 45 m and below y 40 it is the only maple that is neither summer nor shrub', () => {
      const red = on.decor.filter((d) => d.kind === 'maple' && apart(place(d), TREE) < DEN.green.r && d.pos.y < DEN.green.top && !d.tag?.includes('summer') && d.tag !== 'shrub');
      expect(red.map((d) => `${d.tag ?? 'autumn'} ${at(place(d))}`)).toEqual([`${DEN.tree.tag} ${at(TREE)}`]);
      // (each one greened is the same tree on the same trunk)
      for (const g of rec().greened) {
        const was = off.decor.find((d) => d.id === g.id)!, now = plants.filter((d) => apart(place(d), place(was)) < 0.002);
        expect(now.length, `for maple ${g.id}`).toBe(1);
        expect({ ...now[0], id: 0, leg: 0, tag: '' }).toEqual({ ...was, id: 0, leg: 0, tag: '' });
        expect(now[0].tag).toBe(EMPRESS_WOODS_TAG);
        const [a, b] = [off.solids.find((s) => s.id === g.trunk), mine.find((s) => s.tag === 'trunk' && apart(mid(s), place(was)) < 0.002)];
        expect(!a, `maple ${g.id}: a trunk as before`).toBe(!b);
        if (a && b) for (const e of ['min', 'max'] as const) for (const k of ['x', 'y', 'z'] as const) expect(b.box[e][k], `maple ${g.id}, trunk ${e}.${k}`).toBeCloseTo(a.box[e][k], 2);
      }
    }, T);

    it('the ring (the lead): 12 m from the trunk’s foot, 13.5 from its middle, free of solids but for the well, and 9 m clear beyond the well', () => {
      const bad: string[] = [];
      for (const s of on.solids) {
        if (s.cameraTag === 'duel-tree' || s.tag?.startsWith('den-well')) continue;
        const [dx, dz] = nearest(s, TREE), d = Math.hypot(dx, dz);
        // (what lies wholly under the ground is no obstacle)
        if (s.box.max.y <= h(TREE[0] + dx, TREE[1] + dz) + 0.05) continue;
        const beyond = Math.hypot(...nearest(s, WELL)) - DEN.well.ring.r;
        if (d < 12 + DEN.tree.r) bad.push(`${s.tag ?? s.material} ${s.id} ${at(mid(s))}: ${d.toFixed(1)} m from the trunk's middle`);
        else if (beyond < 9) bad.push(`${s.tag ?? s.material} ${s.id} ${at(mid(s))}: ${beyond.toFixed(1)} m from the well's side`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('THE DROP TEST: put down on the trunk, the ring, the roof or between trunk and well, he is on the ground after 4 s and can walk away', () => {
      const [ty, wy] = [h(...TREE), h(...WELL)];
      const turn = (k: number) => (k * Math.PI) / 12;
      const round = (c: P2, r: readonly number[], y: number) => Array.from({ length: 24 }, (_, k) => ({ x: c[0] + r[k % r.length] * Math.sin(turn(k)), y, z: c[1] + r[k % r.length] * Math.cos(turn(k)) }));
      const spots = {
        trunk: round(TREE, [0.3, 0.9, 1.4], ty + DEN.tree.up + 0.05),
        // (the roof is wider than the ring and 1.32 m over it: standing, he is in the roof wherever he is on the ring)
        ring: round(WELL, [0.2, 0.7, 1.1], wy + DEN.well.ring.top + 0.02),
        roof: round(WELL, [0.2, 0.7, 1.25], wy + DEN.well.roof.y1 + 0.05),
        // (let go over the roof's height, his body clear of both)
        corner: [0, 1, 2].flatMap((i) => Array.from({ length: 8 }, (_, k) => ({ x: TREE[0] + DEN.tree.r + 0.4 + 0.35 * i, y: Math.max(ty, wy) + 4.2, z: WELL[1] - 1.05 + 0.3 * k }))),
      };
      const sim = new Sim(on);
      const home = { x: TREE[0] - 6, y: h(TREE[0] - 6, TREE[1]) + 0.03, z: TREE[1] };
      const p = createPlayer({ spawn: home, yaw: 0 });
      sim.add(p);
      const run = (n: number, i = inp()) => { for (let k = 0; k < n; k++) sim.step(i, FIXED_DT); };
      const bad: string[] = [];
      for (const [name, list] of Object.entries(spots)) {
        expect(list.length).toBe(24);
        const returns = p.unstuckReturns;
        for (const s of list) {
          p.body.reset(home, sim.physics, 0, true);
          run(20);
          Object.assign(p.pos, s);
          Object.assign(p.vel, { x: 0, y: 0, z: 0 });
          run(Math.round(4 / FIXED_DT));
          const end = { ...p.pos }, from = `${name} ${at([s.x, s.z])}`;
          if (!p.body.grounded || p.body.groundSolid) { bad.push(`${from}: ${p.body.grounded ? `on ${p.body.groundSolid?.tag}` : 'not grounded'} at ${at([end.x, end.z])}, ${(end.y - h(end.x, end.z)).toFixed(2)} m up`); continue; }
          let best = 0;
          for (let k = 0; k < 8 && best < 3; k++) {
            p.body.reset(end, sim.physics, 0, true);
            const go = inp({ yaw: (k * Math.PI) / 4, down: ['forward'] });
            for (let i = 0; i < 90 && best < 3; i++) { run(1, go); best = Math.max(best, Math.hypot(p.pos.x - end.x, p.pos.z - end.z)); }
          }
          if (best < 3) bad.push(`${from}: held at ${at([end.x, end.z])}, ${best.toFixed(1)} m at most`);
        }
        console.log(`DEN seed ${seed}, dropped on the ${name}: ${p.unstuckReturns - returns} of his returns were the game's own rescue`);
        // (shed by the slide-off tops themselves, not carried off by the game's rescue; on the ring only the roof's own body puts him there)
        if (name !== 'ring') expect(p.unstuckReturns - returns, `rescues from the ${name}`).toBe(0);
      }
      expect(bad).toEqual([]);
    }, T);
  });
