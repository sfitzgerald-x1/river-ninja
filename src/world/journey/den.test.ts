// THE DEN's PLACE (den.ts) on the finished journey, built with it off and on: off, the level has no trace of it; on, only what its record
// names is gone and only its own pieces are new; the great red crown is alone and in sight; the ring round it is free; and the real
// player finds no foothold on the well's roof (the shared drop test) or on the trunk, and from between them always walks away.
// Seeds 1–3; 1–12 in the long form (`JOURNEY_LONG=1`).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { capDrops, DROP_FROM, realPlayer, RETURN_SHARE, type RealPlayer } from '../realTries.testkit';
import { EMPRESS_DEN_ON } from '../empressDen';
import { legBudgetProblems } from '../relief';
import { slideTopProblems } from '../slideTop';
import * as den from './den';
import { DEN_FIGHT_ON } from './denFight';
import { clearRemovesDecor } from './apply';
import { along, EMPRESS_WOODS, EMPRESS_WOODS_TAG, empressOpen, inCrownLane } from './empressWoods';
import { HEART_WELL } from './heartWell';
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
  const was = DEN_ON.on, fight = DEN_FIGHT_ON.on;
  // (its ground is level in both: World Terrain's clearing, empressDen.ts, comes with the den and has a test of its own; the fight has denFight.test.ts)
  const ground = EMPRESS_DEN_ON.on;
  DEN_ON.on = on;
  DEN_FIGHT_ON.on = false;
  EMPRESS_DEN_ON.on = true;
  try { return buildJourney(seed); } finally { DEN_ON.on = was; DEN_FIGHT_ON.on = fight; EMPRESS_DEN_ON.on = ground; }
}

it('is on by default, and switched off builds without the call', () => {
  expect(DEN_ON.on).toBe(true);
  const called = vi.spyOn(den, 'journeyDen');
  DEN_ON.on = false;
  try {
    const plain = buildJourney(1);
    expect(called).not.toHaveBeenCalled();
    expect(JOURNEY_PARTS.get(plain)!.legs.flatMap((l) => l.late ?? []).filter((a) => a.structures.checks.den)).toEqual([]);
    expect([...plain.decor, ...plain.solids].filter((q) => q.tag?.startsWith('den-') || ('cameraTag' in q && q.cameraTag))).toEqual([]);
  } finally {
    DEN_ON.on = true;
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
      // (the bamboo valley's front rib stone takes the first unused number (valleyGorge.ts), and the den frees some: that one stone is compared whole but for its
      //  number, which must have been free without the den or be one the den has freed. A level without the valley has no such stone)
      const rib = (q: Solid) => q.tag === 'gorge-rib' && q.id < own.solids[0];
      const ribs = [off, on].map((l) => l.solids.filter(rib));
      expect(ribs[0].length, 'rib stones with a number from before the den').toBeLessThanOrEqual(1);
      expect(ribs[1].length, 'and with the den').toBe(ribs[0].length);
      for (const { id } of ribs[1]) expect(goneSolids.has(id) || !off.solids.some((q) => q.id === id && !rib(q)), `the rib's number ${id} was free`).toBe(true);
      const unnumbered = (l: readonly Solid[]) => l.map((q) => (rib(q) ? { ...q, id: 0 } : q));
      expect(unnumbered(without(on.solids, own.solids))).toEqual(unnumbered(off.solids.filter((q) => rib(q) || !goneSolids.has(q.id))));
      const wayCleared = (q: Level['decor'][number]) => clearRemovesDecor(own.structure.clear.filter((c) => c.undergrowth), q);
      expect(without(on.decor, own.decor)).toEqual(off.decor.filter((q) => !goneDecor.has(q.id) && !wayCleared(q)));
      for (const k of Object.keys(off) as (keyof Level)[]) if (k !== 'solids' && k !== 'decor') expect(on[k], `Level.${k}`).toEqual(off[k]);
      // (what is named was what its rule says: maples, trunks and round boulders, nothing else)
      for (const s of off.solids) if (goneSolids.has(s.id)) expect(s.tag === 'trunk' || (s.tag === 'rock' && s.shape === 'cylinder'), `solid ${s.id} ${s.tag}`).toBe(true);
      for (const d of off.decor) if (goneDecor.has(d.id)) expect([d.kind, d.tag === 'shrub'], `decor ${d.id}`).toEqual(['maple', false]);
      // (the palace is built after it, so its pieces move up by the den's count: `without` allows for that and for nothing else. Each piece as planted)
      expect(lateFaults(on, own)).toEqual([]);
      expect(legBudgetProblems(on)).toEqual(legBudgetProblems(off));
    }, T);

    it('the great tree and the well are what was ordered; at least 1.4 m between trunk and well, and nothing in it', () => {
      const [ty, wy] = [h(...TREE), h(...WELL)];
      const red = plants.filter((d) => d.tag === DEN.tree.tag);
      expect(red.length).toBe(1);
      expect([red[0].kind, ...place(red[0])]).toEqual(['maple', ...TREE]);
      expect(red[0].scale * EMPRESS_WOODS.lane.maple).toBeCloseTo(27, 6);
      const mark = plants.filter((d) => d.tag === HEART_WELL.tag);
      expect(mark.length).toBe(1);
      expect([...place(mark[0]), mark[0].yaw]).toEqual([...WELL, DEN.well.yaw]);
      const tree = mine.filter((s) => s.cameraTag === 'duel-tree'), well = mine.filter((s) => s.tag?.startsWith('heart-well'));
      expect([tree.length, well.length]).toEqual([1, 2]);
      for (const s of [...tree, ...well]) expect(s).toMatchObject({ shape: 'cylinder', climbable: false });
      const sizes = (s: Solid, y: number) => [rad(s), s.box.min.y - y, s.box.max.y - y].map((v) => Math.round(v * 100) / 100);
      // (a trunk is no place to stand by its tag; the slide-off flag is for the well's two)
      expect([tree[0].tag, tree[0].slideTop]).toEqual(['trunk', undefined]);
      expect(sizes(tree[0], ty)).toEqual([1.5, -0.6, 12]);
      const body = well.find((s) => s.tag === HEART_WELL.tag)!, roof = well.find((s) => s.tag === HEART_WELL.roofTag)!;
      expect([body.material, body.slideTop, roof.material, roof.slideTop]).toEqual(['stone', true, 'roof', true]);
      expect(sizes(body, wy)).toEqual([1.15, -0.6, 2.37]);
      expect(sizes(roof, wy)).toEqual([1.35, 2.37, 3.6]);
      // (closed: the roof begins where the body ends; both middles where the allowlist looks for them)
      expect(roof.box.min.y).toBe(body.box.max.y);
      for (const s of well) expect(apart(mid(s), WELL), `${s.tag}: its middle`).toBeLessThanOrEqual(0.01);
      // (the well's two pieces carry its own tags, not the den's)
      expect(slideTopProblems(on).filter((q) => /den-|heart-well/.test(q))).toEqual([]);
      for (const s of well) expect(apart(mid(s), mid(tree[0])) - rad(s) - rad(tree[0]), `${s.tag} to the trunk`).toBeGreaterThanOrEqual(HEART_WELL.gap);
      const between = { x0: TREE[0] + DEN.tree.r, x1: WELL[0] - HEART_WELL.body.r, z0: WELL[1] - HEART_WELL.body.r, z1: WELL[1] + HEART_WELL.body.r };
      const inIt = on.solids.filter((s) => !tree.includes(s) && !well.includes(s) && s.box.max.x > between.x0 && s.box.min.x < between.x1 && s.box.max.z > between.z0 && s.box.min.z < between.z1);
      expect(inIt.map((s) => `${s.tag} ${s.id} ${at(mid(s))}`)).toEqual([]);
    }, T);

    it('in the lane to its crown stands no maple and no boulder, old or new; each maple taken has its summer tree elsewhere in the wood, or stood where it is thick without it', () => {
      const R = rec();
      const inLane = on.decor.filter((d) => d.kind === 'maple' && d.tag !== 'shrub' && d.scale > DEN.grown && apart(place(d), TREE) > DEN.lane.near && inCrownLane(h, d.pos.x, d.pos.y, d.pos.z, d.scale));
      expect(inLane.map((d) => `#${d.id} ${at(place(d))} ${d.tag ?? ''}`)).toEqual([]);
      const tall = on.solids.filter((s) => s.tag === 'rock' && s.shape === 'cylinder' && s.box.max.y - h(...mid(s)) > DEN.boulder.tall);
      expect(tall.filter((s) => inCrownLane(h, mid(s)[0], s.box.max.y, mid(s)[1], 0)).map((s) => `boulder ${s.id} ${at(mid(s))}`)).toEqual([]);
      expect(tall.filter((s) => along(EMPRESS_WOODS.trail.line, ...mid(s)) - rad(s) < DEN.boulder.trail).map((s) => `boulder ${s.id} ${at(mid(s))} by the trail`)).toEqual([]);
      expect([...R.again.map((q) => q.of), ...R.noPlace].sort((p, q) => p - q)).toEqual(R.maples.map((q) => q.id).sort((p, q) => p - q));
      // (the wood fills every place its rules allow: near some of those taken there is none left. There it must not have thinned)
      const trees = on.decor.filter((d) => d.kind === 'maple' && d.tag !== 'shrub' && d.scale > DEN.grown).map(place);
      const round = R.noPlace.map((id) => { const m = R.maples.find((q) => q.id === id)!; return { id, near: trees.filter((t) => apart(t, [m.x, m.z]) < 10).length }; });
      console.log(`DEN seed ${seed}, no new tree for ${round.map((q) => `#${q.id}: ${q.near} trees within 10 m`).join(', ') || 'none'}`);
      expect(round.filter((q) => q.near < 4)).toEqual([]);
      for (const q of R.again) {
        const old = R.maples.find((m) => m.id === q.of)!;
        expect(apart([q.x, q.z], [old.x, old.z]), `for maple ${old.id}`).toBeLessThanOrEqual(DEN.again.far + 0.01);
        expect(plants.filter((d) => d.tag === EMPRESS_WOODS_TAG && apart(place(d), [q.x, q.z]) < 0.002).length, `for maple ${old.id}`).toBe(1);
      }
    }, T);

    it('the new trees keep the wood’s rules: open ground open, spacing, a trunk each, room for a body; the further ones 4.5 m off any tree', () => {
      const R = rec();
      const fresh = [...R.again, ...R.more].map((q): P2 => [q.x, q.z]);
      expect(R.more.length).toBeLessThanOrEqual(DEN.more);
      expect(plants.filter((d) => d.tag === EMPRESS_WOODS_TAG).length).toBe(fresh.length + R.greened.length + R.rim.length);
      expect(R.rim.length, 'the two trees at the edge').toBe(DEN.rim.at.length);
      const bad: string[] = [];
      for (const p of fresh) {
        if (empressOpen(...p)) bad.push(`${at(p)} in the open ground`);
        const t = mine.filter((s) => s.tag === 'trunk' && apart(mid(s), p) < 0.002);
        if (t.length !== 1) { bad.push(`${at(p)}: ${t.length} trunks`); continue; }
        expect(t[0]).toMatchObject({ shape: 'cylinder', material: 'wood', climbable: false, slideTop: true });
        for (const s of on.solids) if (s !== t[0] && s.box.max.y > t[0].box.min.y + 0.6 && s.box.min.y < t[0].box.max.y && Math.hypot(...nearest(s, p)) - rad(t[0]) < 1.4) bad.push(`${at(p)}: ${s.tag} ${s.id} beside it`);
      }
      // (each replanted maple keeps the wood's own spacing from every summer tree, but for the autumn ones only turned green where they stood)
      const greened = R.greened.map((g) => place(off.decor.find((d) => d.id === g.id)!));
      const summer = on.decor.filter((d) => d.tag === EMPRESS_WOODS_TAG && TREES.includes(d.kind)).map(place).filter((p) => !greened.some((g) => apart(g, p) < 0.002));
      expect(summer.length).toBeGreaterThan(R.again.length);
      for (const q of R.again) for (const p of summer) { const d = apart(p, [q.x, q.z]); if (d > 0.002 && d < EMPRESS_WOODS.tree.space - 0.002) bad.push(`${at([q.x, q.z])}: a summer tree ${d.toFixed(2)} m off`); }
      const trees = on.decor.filter((d) => TREES.includes(d.kind) && d.tag !== 'shrub').map(place);
      for (const q of R.more) for (const p of trees) { const d = apart(p, [q.x, q.z]); if (d > 0.002 && d < DEN.meadow.space - 0.002) bad.push(`${at([q.x, q.z])}: a tree ${d.toFixed(2)} m off`); }
      expect(bad).toEqual([]);
    }, T);

    it("round it the wood is green: within 45 m and below y 40 it is the only maple that is neither summer nor shrub, but for the thousand gates' own", () => {
      const red = on.decor.filter((d) => d.kind === 'maple' && apart(place(d), TREE) < DEN.green.r && d.pos.y < DEN.green.top && !d.tag?.includes('summer') && d.tag !== 'shrub' && d.tag !== 'gates-wood');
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
        if (s.cameraTag === 'duel-tree' || s.tag?.startsWith('heart-well')) continue;
        const [dx, dz] = nearest(s, TREE), d = Math.hypot(dx, dz);
        // (what lies wholly under the ground is no obstacle)
        if (s.box.max.y <= h(TREE[0] + dx, TREE[1] + dz) + 0.05) continue;
        const beyond = Math.hypot(...nearest(s, WELL)) - HEART_WELL.body.r;
        if (d < 12 + DEN.tree.r) bad.push(`${s.tag ?? s.material} ${s.id} ${at(mid(s))}: ${d.toFixed(1)} m from the trunk's middle`);
        else if (beyond < 9) bad.push(`${s.tag ?? s.material} ${s.id} ${at(mid(s))}: ${beyond.toFixed(1)} m from the well's side`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('THE LEVEL RING (the lead, three may be up at once): under 10° for 12 m from the trunk on three quarters of the way round, nowhere under 9; the three posts on level ground', () => {
      const wide: number[] = [];
      for (let k = 0; k < 72; k++) {
        const [s, c] = [Math.sin((k * Math.PI) / 36), Math.cos((k * Math.PI) / 36)];
        // (toward the well the room begins behind it)
        const from = Math.abs(WELL[0] - TREE[0]) * s > 0 && Math.abs(c) * (WELL[0] - TREE[0]) < HEART_WELL.body.r ? WELL[0] - TREE[0] + HEART_WELL.body.r : DEN.tree.r;
        let r = from;
        while (r < 18 && ph.terrain.slopeDeg(TREE[0] + r * s, TREE[1] + r * c) < 10) r += 0.25;
        wide.push(Math.round((r - from) * 10) / 10);
      }
      const n = wide.filter((w) => w >= 12).length, low = Math.min(...wide);
      console.log(`DEN seed ${seed}, the level ring: 12 m and more on ${n} of 72 directions; the least ${low} m at ${wide.indexOf(low) * 5}° (0° = +z, 90° = +x); every 15°: ${wide.filter((_, k) => k % 3 === 0).join(' ')}`);
      for (const [who, p] of [['ronin', [71, 248]], ['sorcerer', [66, 237]], ['berserker', [57, 248]]] as [string, P2][]) expect(ph.terrain.slopeDeg(...p), `${who}: ${at(p)}`).toBeLessThan(10);
      expect(n).toBeGreaterThanOrEqual(54);
      expect(low).toBeGreaterThanOrEqual(9);
    }, T);

    // THE DROP TEST, each part with a player of his own on the finished level
    const up = (q: { x: number; y: number; z: number }) => q.y - h(q.x, q.z);
    const hanging = (p: RealPlayer) => p.body.mode === 'ledgeHang';
    /** on the clearing's own ground, 6 m west of the trunk's middle */
    const home = () => ({ x: TREE[0] - 6, y: h(TREE[0] - 6, TREE[1]) + 0.03, z: TREE[1] });
    function start() {
      const sim = new Sim(on);
      const { p } = realPlayer(sim, home());
      const run = (n: number, i = inp()) => { for (let k = 0; k < n; k++) sim.step(i, FIXED_DT); };
      /** he is put there, still; false: the game moved him to another place */
      const put = (q: { x: number; y: number; z: number }) => {
        p.respawn(q, sim.context(inp(), FIXED_DT));
        return Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z) <= 0.02;
      };
      /** what is wrong with where he is now: he must stand on the ground and get 3 m away on one of eight bearings */
      const stranded = (): string | null => {
        const end = { ...p.pos };
        if (!p.body.grounded || p.body.groundSolid) return `${p.body.grounded ? `on ${p.body.groundSolid?.tag}` : 'not grounded'} at ${at([end.x, end.z])}, ${up(end).toFixed(2)} m up`;
        let best = 0;
        for (let k = 0; k < 8 && best < 3; k++) {
          p.body.reset(end, sim.physics, 0, true);
          const go = inp({ yaw: (k * Math.PI) / 4, down: ['forward'] });
          // (pushing at walls all round, he is put back by the game in the end: that takes him 3 m away, but he did not walk)
          const back = p.unstuckReturns;
          for (let i = 0; i < 90 && best < 3; i++) { run(1, go); if (p.unstuckReturns !== back) break; best = Math.max(best, Math.hypot(p.pos.x - end.x, p.pos.z - end.z)); }
        }
        return best < 3 ? `held at ${at([end.x, end.z])}, ${best.toFixed(1)} m at most` : null;
      };
      return { sim, p, run, put, stranded };
    }
    const FOUR_S = Math.round(4 / FIXED_DT);

    it('THE DROP TEST, the well: on its roof he finds no foothold, still, at speed or with a move left, and the game seldom has to put him back', () => {
      const { sim, p } = start();
      const roof = mine.find((s) => s.tag === HEART_WELL.roofTag)!;
      const got = capDrops(sim, p, [roof.box], 13, (q) => up(q) > 0.6, {
        grid: 0.4,
        // (the grid is the box's: its corners lie outside the round roof)
        skip: (q) => apart([q.x, q.z], WELL) > HEART_WELL.roof.r,
        // (he comes from the clearing, and only its ground is a place to come back to)
        back: { from: home(), ok: (q) => apart([q.x, q.z], TREE) < EMPRESS_WOODS.glade.r && Math.abs(up(q)) <= 0.6 },
      });
      const piece = got.pieces[0];
      console.log(`DEN seed ${seed}, the well's roof: ${got.touched} of ${got.drops} drops touched it (${piece.hits} hits, ${got.unplaced} without a clear start), ${got.moves} moves, ${piece.returns} returns, the longest stuck ${(got.longest * FIXED_DT).toFixed(2)} s; stuck elsewhere: ${got.elsewhere.join('; ') || 'never'}`);
      expect(got.footholds).toEqual([]);
      expect(got.faults).toEqual([]);
      expect(got.touched).toBeGreaterThan(0);
      expect(piece.hits, 'drops that landed on the roof itself').toBeGreaterThan(0);
      expect(piece.returns).toBeLessThanOrEqual(piece.drops * RETURN_SHARE);
    }, T);

    it('THE DROP TEST, the trunk: let go 1.2 m over its top edge and beside it, he never stands or hangs up there and ends on the ground', () => {
      const { p, run, put } = start();
      const y = h(...TREE) + DEN.tree.up + DROP_FROM;
      const bad: string[] = [];
      for (let k = 0; k < 24; k++) {
        // (inside the edge, over it with his middle outside, and clear of it)
        const r = DEN.tree.r + [-0.2, 0.2, 0.6][k % 3], a = (k * Math.PI) / 12;
        const s = { x: TREE[0] + r * Math.sin(a), y, z: TREE[1] + r * Math.cos(a) }, from = `trunk ${at([s.x, s.z])}`;
        if (!put(s)) { bad.push(`${from}: no clear start`); continue; }
        const returns = p.unstuckReturns;
        let held = 0, first = '';
        for (let i = 0; i < FOUR_S; i++) {
          run(1);
          if ((p.body.grounded || hanging(p)) && up(p.pos) > 0.6) { held++; first ||= `${hanging(p) ? 'hanging' : 'on his feet'} ${up(p.pos).toFixed(2)} m up at ${at([p.pos.x, p.pos.z])}`; }
        }
        if (held) bad.push(`${from}: ${held} ticks, the first ${first}`);
        if (!p.body.grounded || p.body.groundSolid || up(p.pos) > 0.6) bad.push(`${from}: not on the ground after 4 s, ${up(p.pos).toFixed(2)} m up`);
        // (with no trunk there, one in three would come straight down inside its circle)
        const out = apart([p.pos.x, p.pos.z], TREE);
        if (out < DEN.tree.r) bad.push(`${from}: he stands ${out.toFixed(2)} m from its middle, inside the trunk`);
        // (shed by the trunk itself, not carried off by the game's rescue)
        if (p.unstuckReturns !== returns) bad.push(`${from}: the game had to put him back`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('THE DROP TEST, between trunk and well: from above, or rolling or sprinting into it, he is on the ground after 4 s and can walk away', () => {
      const { p, run, put, stranded } = start();
      const bad: string[] = [];
      const judge = (from: string, returns: number) => {
        if (p.unstuckReturns !== returns) bad.push(`${from}: the game had to put him back`);
        const why = stranded();
        if (why) bad.push(`${from}: ${why}`);
      };
      // (let go over the roof's height, his body clear of trunk and roof)
      const y = Math.max(h(...TREE) + 4.2, h(...WELL) + HEART_WELL.roof.y1 + 0.6);
      for (let i = 0; i < 3; i++) for (let k = 0; k < 8; k++) {
        const s = { x: TREE[0] + DEN.tree.r + 0.4 + 0.35 * i, y, z: WELL[1] - 1.05 + 0.3 * k }, from = `from above ${at([s.x, s.z])}`;
        if (!put(s)) { bad.push(`${from}: no clear start`); continue; }
        const returns = p.unstuckReturns;
        run(FOUR_S);
        judge(from, returns);
      }
      // (the four diagonals through the gap's middle: each leads him against the trunk or the well, not straight through)
      const gap: P2 = [(TREE[0] + DEN.tree.r + WELL[0] - HEART_WELL.body.r) / 2, WELL[1]];
      for (const [how, off] of [['roll', 3], ['sprint', 5]] as const) for (let k = 0; k < 4; k++) {
        const yaw = Math.PI / 4 + (k * Math.PI) / 2;
        const [x, z] = [gap[0] - Math.sin(yaw) * off, gap[1] - Math.cos(yaw) * off];
        const from = `a ${how} from ${at([x, z])}`;
        put({ x, y: h(x, z) + 0.03, z });
        run(20);
        const returns = p.unstuckReturns;
        let near = Infinity, did = false;
        for (let i = 0; i < FOUR_S; i++) {
          // (one second of it, then he lets go)
          run(1, i >= 60 ? inp() : how === 'roll' ? inp({ yaw, down: ['forward'], pressed: i === 0 ? ['dodge'] : [] }) : inp({ yaw, down: ['forward', 'sprint'], held: { sprint: (i + 1) * FIXED_DT } }));
          near = Math.min(near, apart([p.pos.x, p.pos.z], gap));
          did ||= how === 'roll' ? p.body.mode === 'dodge' : p.body.sprinting;
        }
        if (!did) bad.push(`${from}: he never did`);
        if (near > 1.2) bad.push(`${from}: he came no nearer to the gap's middle than ${near.toFixed(1)} m`);
        judge(from, returns);
      }
      expect(bad).toEqual([]);
    }, T);
  });
