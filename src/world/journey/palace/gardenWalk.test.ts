// Spring's walk in two stages on the finished level (`gardenWalk.ts`), seed 1: side by side and never one over the other, whole on foot, with the berserker's lane free under it, the
// great cherry's hole open, its climbs in steps he can make, and the real player up and down every stair.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf } from '../../../core/math';
import { PhysicsWorld, solidOverlaps } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { GARDEN_PLAN as P, type Rect } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { WALK_PARTS, walkLayout, type Stage, type WalkPier } from './gardenWalk';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = 600_000, EPS = 1e-6, W = P.tiers, K = SCENE_PARTS;
/** the least width of a way, and the highest step from one edge he catches to the next (the ground before the first may slope a few cm toward the river) */
const WIDE = 3, STEP = K.edge.up + 0.05;
type Deck = { on: Stage; rect: Rect };
const DECKS: readonly Deck[] = W.decks;
const STAIRS = W.stairs;

let L: Level, ph: PhysicsWorld, up: number;
beforeAll(() => {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  ph = new PhysicsWorld(L);
  up = palaceLift(L);
}, T);

const f2 = (v: number) => v.toFixed(2);
const show = (r: Rect) => `(${f2(r.x0)}, ${f2(r.z0)}) … (${f2(r.x1)}, ${f2(r.z1)})`;
const rectOf = ({ box: { min, max } }: Solid): Rect => ({ x0: min.x, z0: min.z, x1: max.x, z1: max.z });
const moved = (r: Rect, dx: number, dz: number): Rect => ({ x0: r.x0 + dx, z0: r.z0 + dz, x1: r.x1 + dx, z1: r.z1 + dz });
const overlap = (a: Rect, b: Rect) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS;
const within = (a: Rect, b: Rect) => a.x0 >= b.x0 - EPS && a.x1 <= b.x1 + EPS && a.z0 >= b.z0 - EPS && a.z1 <= b.z1 + EPS;
const near = (a: number, b: number) => Math.abs(a - b) < 0.002;
/** the floor's height of a stage in the finished level */
const height = (on: Stage) => W[on] + up;
const ground = () => P.floor + up;
/** the built treads of one of the plan's stairs */
const treads = (r: Rect) => L.solids.filter((s) => s.tag === 'court-stair' && within(rectOf(s), r));
const boards = (on: Stage) => L.solids.filter((s) => s.tag === K.path.deck && near(s.box.max.y, height(on)));

describe("spring's walk in two stages", () => {
  it('no deck and no stair of one floor lies over one of the other', () => {
    const floor = (on: Stage): Rect[] => [...boards(on), ...STAIRS.filter((s) => s.to === on).flatMap((s) => treads(s.rect))].map(rectOf);
    const crossed = (mid: Rect[], high: Rect[]) => mid.flatMap((a) => high.filter((b) => overlap(a, b)).map((b) => `${show(a)} and ${show(b)}`));
    const mid = floor('mid'), high = floor('high');
    for (const s of STAIRS) expect(treads(s.rect).length, s.name).toBe(Math.ceil((W[s.to] - (s.to === 'high' ? W.mid : P.floor)) / K.riser - EPS));
    // (the platform round the hole is four boards)
    expect([mid.length, high.length].map((n) => n > 0), 'both floors are built').toEqual([true, true]);
    expect([boards('mid').length, boards('high').length]).toEqual([DECKS.filter((d) => d.on === 'mid').length, DECKS.filter((d) => d.on === 'high').length + 3]);
    expect(crossed(mid, high)).toEqual([]);
    // THE CONTROL: the middle deck that touches the high stage, 1 m further north, lies under it
    const touching = DECKS.find((d) => d.on === 'mid' && DECKS.some((q) => q.on === 'high' && near(q.rect.z0, d.rect.z1) && q.rect.x0 < d.rect.x1 && q.rect.x1 > d.rect.x0))!;
    const other = mid.filter((r) => !(within(r, touching.rect) && within(touching.rect, r)));
    expect(other.length).toBe(mid.length - 1);
    expect(crossed([...other, moved(touching.rect, 0, 1)], high).length).toBeGreaterThan(0);
  });

  it('neighbours on one floor share 3 m or more, and every deck is reached on foot from the ground', () => {
    // (the boards are where the plan has them: the floor is found all over every deck, but in the hole)
    const bare: string[] = [], hole = W.hole;
    for (const { on, rect: r } of DECKS)
      for (let x = r.x0 + 0.25; x < r.x1; x += 0.5) for (let z = r.z0 + 0.25; z < r.z1; z += 0.5) {
        if (x > hole.x0 && x < hole.x1 && z > hole.z0 && z < hole.z1) continue;
        // (from the highest rail's top down: a rail or the floor)
        const y = ph.groundHeight(x, z, height(on) + W.rail.high + 0.01).y;
        if (!near(y, height(on)) && !near(y, height(on) + W.rail.high)) bare.push(`${on} (${f2(x)}, ${f2(z)}): ${f2(y)}`);
      }
    expect(bare).toEqual([]);

    /** how much of their edges two rects share; null where they don't touch */
    const share = (a: Rect, b: Rect): number | null => {
      const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), z = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
      return Math.abs(x) < EPS && z > EPS ? z : Math.abs(z) < EPS && x > EPS ? x : null;
    };
    const wide = (a: Deck, b: Deck) => a.on === b.on && (share(a.rect, b.rect) ?? 0) >= WIDE - EPS;
    // (two that touch along less are no narrow way if a third deck joins both of them widely)
    const narrow = (all: readonly Deck[]) => all.flatMap((a, i) => all.slice(0, i).filter((b) => b.on === a.on && (share(a.rect, b.rect) ?? WIDE) < WIDE - EPS && !all.some((c) => c !== a && c !== b && wide(a, c) && wide(b, c))).map((b) => `${show(a.rect)} and ${show(b.rect)}`));
    /** the decks nobody comes to from the ground by these stairs */
    const cut = (all: readonly Deck[], stairs: readonly (typeof STAIRS)[number][]) => {
      const got = new Set<Deck>(), at = (on: Stage, x: number, r: Rect) => all.filter((d) => d.on === on && (near(d.rect.x0, x) || near(d.rect.x1, x)) && d.rect.z0 <= r.z0 + EPS && d.rect.z1 >= r.z1 - EPS);
      for (let n = -1; n < got.size; ) {
        n = got.size;
        for (const { rect: r, rises, to } of stairs) {
          const [foot, head] = rises === '+x' ? [r.x0, r.x1] : [r.x1, r.x0];
          if (to === 'mid' || at('mid', foot, r).some((d) => got.has(d))) for (const d of at(to, head, r)) got.add(d);
        }
        for (const a of [...got]) for (const b of all) if (a.on === b.on && (share(a.rect, b.rect) ?? 0) >= WIDE - EPS) got.add(b);
      }
      return all.filter((d) => !got.has(d)).map((d) => `${d.on} ${show(d.rect)}`);
    };
    expect(narrow(DECKS)).toEqual([]);
    expect(cut(DECKS, STAIRS)).toEqual([]);
    for (const s of STAIRS) expect(s.rect.z1 - s.rect.z0, s.name).toBeGreaterThanOrEqual(WIDE);
    // THE CONTROLS: an arm's second deck 1 m aside shares too little; without the steps between the stages nobody comes to the high one
    const second = DECKS.findIndex((d, i) => d.on === 'mid' && DECKS.some((q, j) => j !== i && q.on === 'mid' && near(q.rect.x1, d.rect.x0) && near(share(q.rect, d.rect) ?? 0, WIDE)));
    expect(second).toBeGreaterThanOrEqual(0);
    const shoved = DECKS.map((d, i) => (i === second ? { ...d, rect: moved(d.rect, 0, 1) } : d)), other = DECKS.map((d, i) => (i === second ? { ...d, rect: moved(d.rect, 0, -1) } : d));
    expect(narrow(shoved).length + narrow(other).length).toBeGreaterThan(0);
    expect(cut(DECKS, STAIRS.filter((s) => s.to === 'mid')).length).toBe(DECKS.filter((d) => d.on === 'high').length);
  });

  it("the berserker's lane is free along its whole length, to both sides and up to his head room", () => {
    const { line, half } = P.lane, y0 = ground() + 0.1, y1 = ground() + WALK_PARTS.laneAir;
    const xs = line.map(([x]) => x), zs = line.map(([, z]) => z), round = box3(Math.min(...xs) - half, y0, Math.min(...zs) - half, Math.max(...xs) + half, y1 - EPS, Math.max(...zs) + half);
    const blocked = (solids: readonly Solid[]) => {
      const all = solids.filter((s) => solidOverlaps(s, round)), out = new Set<string>();
      let looked = 0;
      for (let i = 1; i < line.length; i++) {
        const [ax, az] = line[i - 1], [bx, bz] = line[i], long = Math.hypot(bx - ax, bz - az), [ux, uz] = [(bx - ax) / long, (bz - az) / long], n = Math.ceil(long / 0.2);
        for (let k = 0; k <= n; k++) for (let w = -half; w <= half + EPS; w += half / 10) {
          const x = ax + (ux * long * k) / n - uz * w, z = az + (uz * long * k) / n + ux * w, probe = box3(x - 0.01, y0, z - 0.01, x + 0.01, y1 - EPS, z + 0.01);
          looked++;
          for (const s of all) if (solidOverlaps(s, probe)) out.add(`${s.tag} ${show(rectOf(s))}`);
        }
      }
      expect(looked).toBeGreaterThan(1000);
      return [...out];
    };
    expect(blocked(L.solids)).toEqual([]);
    // THE CONTROLS: a pier just inside its edge, and a beam's end that hangs 0.1 m too low over its middle
    const [[ax, az], [bx, bz]] = [line[1], line[2]], [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
    const post = (x: number, z: number, y: number): Solid => ({ id: -1, tag: 'control', material: 'wood', box: box3(x - 0.4, y, z - 0.4, x + 0.4, y + 3, z + 0.4) });
    expect(blocked([...L.solids, post(mx, mz + half, ground())]).length).toBe(1);
    expect(blocked([...L.solids, post(mx, mz, y1 - 0.1)]).length).toBe(1);
    expect(blocked([...L.solids, post(mx, mz, y1)])).toEqual([]);
  });

  it('the hole for the great cherry is open and as big as planned, 3 m of floor on every side, a rail round it without a gap', () => {
    const h = W.hole, y = height('high');
    /** solids over the trunk's own top, from under the deck to over his head */
    const inside = (r: Rect) => L.solids.filter((s) => s.tag !== WALK_PARTS.trunk && solidOverlaps(s, box3(r.x0 + EPS, P.floor + up + P.trunk + 0.1, r.z0 + EPS, r.x1 - EPS, y + 2, r.z1 - EPS)));
    expect(inside(h).map((s) => `${s.tag} ${show(rectOf(s))}`)).toEqual([]);
    expect(inside(moved(h, 0.1, 0)).length, 'the control: 0.1 m beside it there is wood').toBeGreaterThan(0);
    const [tree] = P.trees.spring.filter(([x, z]) => x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1);
    expect(tree?.[2], 'the tree in it').toBe('great');
    // (its trunk goes on through the hole in one more piece, from its column up past his head, clear of the boards)
    const bole = L.solids.filter((s) => s.tag === WALK_PARTS.trunk);
    expect(bole.length).toBe(1);
    expect([bole[0].box.min.x - h.x0, h.x1 - bole[0].box.max.x, bole[0].box.min.z - h.z0, h.z1 - bole[0].box.max.z].every((d) => d > 0.4), 'beside it').toBe(true);
    expect(bole[0].box.max.y - y).toBeGreaterThan(1.8);

    /** is there floor all over it? */
    const floor = (r: Rect) => {
      for (let x = r.x0 + 0.05; x < r.x1; x += 0.1) for (let z = r.z0 + 0.05; z < r.z1; z += 0.1) if (!boards('high').some((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z)) return false;
      return true;
    };
    const sides = (d: number): Rect[] => [{ ...h, x0: h.x0 - d, x1: h.x0 }, { ...h, x0: h.x1, x1: h.x1 + d }, { ...h, z0: h.z0 - d, z1: h.z0 }, { ...h, z0: h.z1, z1: h.z1 + d }];
    expect(sides(WIDE).map(floor)).toEqual([true, true, true, true]);
    expect(floor(sides(WIDE + 0.2)[2]), 'the control: the platform ends 3 m south of it').toBe(false);

    const rails = L.solids.filter((s) => s.tag === K.path.rail && near(s.box.min.y, y));
    /** the places on a line round the hole, `d` m outside it, where no rail stands */
    const gaps = (d: number, of: readonly Solid[]) => {
      const out: string[] = [], look = (x: number, z: number) => { if (!of.some((s) => x > s.box.min.x - EPS && x < s.box.max.x + EPS && z > s.box.min.z - EPS && z < s.box.max.z + EPS && near(s.box.max.y, y + W.rail.high))) out.push(`(${f2(x)}, ${f2(z)})`); };
      for (let u = -d; u <= h.x1 - h.x0 + d + EPS; u += 0.05) for (const z of [h.z0 - d, h.z1 + d]) look(h.x0 + u, z);
      for (let u = -d; u <= h.z1 - h.z0 + d + EPS; u += 0.05) for (const x of [h.x0 - d, h.x1 + d]) look(x, h.z0 + u);
      return out;
    };
    expect(gaps(W.rail.thick / 2, rails)).toEqual([]);
    const one = rails.find((s) => near(s.box.max.z, h.z0) && s.box.min.x < h.x0 + EPS && s.box.max.x > h.x1 - EPS)!;
    expect(gaps(W.rail.thick / 2, rails.filter((s) => s !== one)).length, 'the control: without its south rail').toBeGreaterThan(20);
  });

  // THE ELEVEN EDGES AT THE LOWER DECK ARE NO PLACE TO REST, SO THEY STAY (the Mechanics Lead, 24 Dec; measured with the real spring group, its nine archers down, 30 s on each, one play, seed 1): the first warning comes
  // after 1.5 to 4 s, from the deck 0.9 m over him. At nine of them there is ONE pause of 4.0 to 6.3 s between two warnings, only at the start of the play, when the test puts him straight back after the first knock: in
  // each the berserker's route to him gets shorter by 12.7 m or more in every 4 s. After that the longest is 1.8 to 3.5 s (on the lawn 1.6 to 2.9 s). NOT LOWER THAN 2.7 m: at 1.3 m nobody on the deck reaches him, and the
  // first warning came after 18 s.
  it('the climbs: no step over 2.7 m, room to stand on each, two or more on different sides of either arm, and none under the high stage', () => {
    const climbs = walkLayout().piers.filter((p) => p.grips.length), wrong: string[] = [];
    const built = (tag: string, r: Rect, top: number) => L.solids.some((s) => s.tag === tag && s.material === 'wood' && near(s.box.max.y, top) && within(rectOf(s), r) && within(r, rectOf(s)));
    const middle = (r: Rect) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
    /** the way out from the deck on this side, along x and z */
    const out = ({ side }: WalkPier) => ({ x: side === 'x0' ? -1 : side === 'x1' ? 1 : 0, z: side === 'z0' ? -1 : side === 'z1' ? 1 : 0 });
    const { radius: R, height: H } = BODY.player, stands = (x: number, y: number, z: number) => ph.isFree(box3(x - R, y + 0.01, z - R, x + R, y + H, z + R));
    /** the highest step of a way up over these edges */
    const highest = (p: WalkPier, tops: readonly number[]) => {
      const o = out(p), c = middle(p.grips[0].box), reach = K.edge.deep / 2 + R, all = [ph.terrainHeight(c.x + o.x * reach, c.z + o.z * reach), ...tops, height(p.on)];
      return Math.max(...all.slice(1).map((y, i) => y - all[i]));
    };
    for (const p of climbs) {
      const what = `${p.on} ${p.side} at ${show(p.box)}`, tops = p.grips.map((g) => g.top + up), o = out(p);
      if (!built(K.path.pier, p.box, height(p.on) - W.thick)) wrong.push(`${what}: no pier`);
      p.grips.forEach((g, i) => {
        const c = middle(g.box), [wide, deep] = [g.box.x1 - g.box.x0, g.box.z1 - g.box.z0].sort((a, b) => b - a);
        if (!built(K.edge.tag, g.box, tops[i])) wrong.push(`${what}: edge ${i} is not built`);
        if (wide < K.edge.wide - 0.002 || deep < K.edge.deep - 0.002) wrong.push(`${what}: edge ${i} is ${f2(wide)} by ${f2(deep)}`);
        if (!stands(c.x, tops[i], c.z)) wrong.push(`${what}: no room on edge ${i}`);
      });
      // (from the last edge through the gap in the rail)
      const last = middle(p.grips[p.grips.length - 1].box), inward = K.edge.deep / 2 + R + 0.05;
      if (!stands(last.x - o.x * inward, height(p.on), last.z - o.z * inward)) wrong.push(`${what}: something stands where he comes up`);
      if (highest(p, tops) > STEP) wrong.push(`${what}: a step of ${f2(highest(p, tops))} m`);
      // THE CONTROL: without its lowest edge every one of them is too high
      if (highest(p, tops.slice(1)) <= STEP) wrong.push(`${what}: its lowest edge is not needed, the measure sees nothing`);
    }
    expect(wrong).toEqual([]);
    // (the stair from the seal comes up between the two arms: what lies south of it leads to the southern one)
    const seal = STAIRS.find((s) => s.to === 'mid' && s.rises === '+x')!.rect;
    const parts: [string, WalkPier[]][] = [['south arm', climbs.filter((p) => p.on === 'mid' && p.box.z1 < seal.z0)], ['north arm', climbs.filter((p) => p.on === 'mid' && p.box.z0 > seal.z1)]];
    expect(climbs.filter((p) => p.on === 'high')).toEqual([]);
    for (const [name, of] of parts) expect(new Set(of.map((p) => p.side)).size, `${name}: ${of.map((p) => `${p.side} ${show(p.box)}`).join('; ')}`).toBeGreaterThanOrEqual(2);
  });

  it('NO PLACE TO REST under the high stage: where its ten edges were the real player is on the lawn within 2 s, nothing else there holds him either, and its two stairs are the way up', () => {
    const were = walkLayout(true).piers.filter((p) => p.on === 'high').flatMap((p) => p.grips), F = ground(), high = DECKS.filter((d) => d.on === 'high').map((d) => d.rect);
    expect(were.length).toBe(10);
    expect(walkLayout().piers.map((p) => p.box), 'every pier stands where it stood').toEqual(walkLayout(true).piers.map((p) => p.box));
    expect(STAIRS.filter((s) => s.to === 'high').map((s) => s.name)).toEqual(['the near steps to the high stage', 'the far steps to the high stage']);
    /** set down there: how high over the ground he is 2 s later */
    const after = (level: Level, x: number, y: number, z: number) => {
      const at = { x, y: y + 0.02, z }, sim = new Sim({ ...level, spawns: { player: at, playerYaw: 0, enemies: [] } }), p = createPlayer({ spawn: at, yaw: 0 });
      sim.add(p);
      for (let k = 0; k < 2 / FIXED_DT; k++) sim.step(emptyInput(), FIXED_DT);
      return p.pos.y - ph.terrainHeight(p.pos.x, p.pos.z);
    };
    const mid = (r: Rect) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
    expect(were.map(({ box, top }) => after(L, mid(box).x, top + up, mid(box).z)).filter((h) => h > 0.4)).toEqual([]);
    const id = Math.max(...L.solids.map((s) => s.id)), back: Level = { ...L, solids: [...L.solids, ...were.map(({ box: q, top }, i): Solid => ({ id: id + 1 + i, tag: K.edge.tag, material: 'wood', box: box3(q.x0, top + up - K.edge.thick, q.z0, q.x1, top + up, q.z1) }))] };
    expect(were.map(({ box, top }) => after(back, mid(box).x, top + up, mid(box).z)).filter((h) => h > 2).length, 'the control: with its edges it holds him').toBe(10);
    // EVERYTHING ELSE under it and 1.2 m round it whose top lies between a step and the stage: not the stages, the stairs and the lower deck's own edges, which stay.
    // (Does the piece itself hold him? The lower deck's rails shed him onto their deck)
    const edges = walkLayout().piers.flatMap((p) => p.grips.map((g) => g.box)), found = (level: Level) => {
      const out = new Set<string>(), w = new PhysicsWorld(level);
      for (const s of level.solids) {
        const r = rectOf(s), y = s.box.max.y;
        if (y < F + 0.6 || y > height('high') - 0.6 || s.tag === K.path.deck || s.tag === 'court-stair' || edges.some((e) => within(r, e) && within(e, r))) continue;
        for (const d of high) for (let x = Math.max(r.x0, d.x0 - 1.2) + 0.1; x < Math.min(r.x1, d.x1 + 1.2); x += 0.5) for (let z = Math.max(r.z0, d.z0 - 1.2) + 0.1; z < Math.min(r.z1, d.z1 + 1.2); z += 0.5)
          if (w.isFree(box3(x - BODY.player.radius, y + 0.01, z - BODY.player.radius, x + BODY.player.radius, y + BODY.player.height, z + BODY.player.radius)) && after(level, x, y, z) > y - ph.terrainHeight(x, z) - 0.3) out.add(`${s.tag} at (${f2(x)}, ${f2(y - up)}, ${f2(z)})`);
      }
      return [...out];
    };
    expect(found(back).length, 'the control: it finds the edges').toBeGreaterThanOrEqual(10);
    expect(found(L)).toEqual([]);
  }, T);

  it('every deck stands on two piers or leans on a neighbour that does', () => {
    const piers = walkLayout().piers, touch = (a: Rect, b: Rect) => a.x0 <= b.x1 + EPS && b.x0 <= a.x1 + EPS && a.z0 <= b.z1 + EPS && b.z0 <= a.z1 + EPS;
    const loose = (of: readonly WalkPier[]) => {
      const n = DECKS.map((_, i) => of.filter((p) => p.deck === i).length);
      return DECKS.flatMap((d, i) => (n[i] >= WALK_PARTS.piers || DECKS.some((q, j) => j !== i && q.on === d.on && n[j] >= WALK_PARTS.piers && touch(d.rect, q.rect)) ? [] : [`${d.on} ${show(d.rect)}: ${n[i]}`]));
    };
    for (const p of piers) expect(within(p.box, DECKS[p.deck].rect), `a pier of ${show(DECKS[p.deck].rect)} at ${show(p.box)}`).toBe(true);
    expect(loose(piers)).toEqual([]);
    expect(loose(piers.filter((p) => p.on === 'mid')).length, 'the control: the high stage without its piers').toBe(DECKS.filter((d) => d.on === 'high').length);
  });

  it('the player from the seal comes up every stair and down it again', () => {
    type Stop = readonly [x: number, z: number, on: Stage | 'ground'];
    const [SEAL, SOUTH, NORTH, NEAR, FAR] = STAIRS.map((s) => s.rect), z = (r: Rect) => (r.z0 + r.z1) / 2;
    const [hub] = DECKS.map((d) => d.rect), hx = (hub.x0 + hub.x1) / 2, h = W.hole, tree = DECKS.find((d) => d.on === 'high' && overlap(d.rect, h))!.rect, pass = (tree.z0 + h.z0) / 2;
    const before: Stop = [SEAL.x0 - 0.7, z(SEAL), 'ground'], plaza = (r: Rect): Stop => [r.x1 + 1.2, z(r), 'ground'], onHub = (r: Rect): Stop => [hx, z(r), 'mid'];
    const headFar: Stop = [FAR.x1 + 1.5, z(FAR), 'high'], footFar: Stop = [FAR.x0 - 2, z(FAR), 'mid'], corner: Stop = [FAR.x1 + 1.5, z(NEAR), 'high'], belowFar: Stop = [FAR.x0 - 2, z(SOUTH), 'mid'];
    /** along the high stage, past the hole on its south side */
    const high: Stop[] = [[NEAR.x1 + 3, z(NEAR), 'high'], [h.x0 - 2, pass, 'high'], [h.x1 + 1.5, pass, 'high'], corner];
    // (round the cover rock that stands between the seal and the stair)
    const aside: Stop = [SEAL.x0 - 0.7, SEAL.z0 - 3, 'ground'], up1: Stop[] = [aside, before, onHub(SEAL)];
    const way: Stop[] = [
      ...up1, onHub(NEAR), ...high, headFar, footFar, belowFar, plaza(SOUTH), // up from the seal, up the near steps, down the far ones, down to the plaza
      belowFar, footFar, headFar, ...[...high].reverse(), onHub(NEAR), // and all of it back
      onHub(NORTH), plaza(NORTH), onHub(NORTH), onHub(SEAL), before, aside, [P.seal.at[0], P.seal.at[1], 'ground'], // the north arm, both ways, and down to the seal
      ...up1, onHub(SOUTH), plaza(SOUTH), // the south arm from end to end
    ];
    /** walks from the seal; '' or where he was held or came out on a wrong floor */
    const walk = (level: Level, stops: readonly Stop[]): string => {
      const sim = new Sim(level), p = createPlayer({ spawn: { x: P.seal.at[0], y: ground() + P.seal.up + 0.02, z: P.seal.at[1] }, yaw: 0 });
      sim.actors = [];
      sim.add(p);
      for (const [x, z1, on] of stops) {
        const most = Math.ceil((60 * (Math.hypot(x - p.pos.x, z1 - p.pos.z) / 4 + 3)));
        let n = 0;
        for (; n < most && Math.hypot(p.pos.x - x, p.pos.z - z1) > 0.35; n++) {
          const i = emptyInput(), yaw = yawOf({ x: x - p.pos.x, y: 0, z: z1 - p.pos.z });
          i.move = { x: 0, y: 1 }; i.down.forward = true;
          i.cameraYaw = yaw;
          i.cameraPos = { x: p.pos.x - 4 * Math.sin(yaw), y: p.pos.y + 2.4, z: p.pos.z - 4 * Math.cos(yaw) };
          i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
          sim.step(i, FIXED_DT);
        }
        const at = `(${f2(p.pos.x)}, ${f2(p.pos.y)}, ${f2(p.pos.z)}) before (${f2(x)}, ${f2(z1)})`, y = on === 'ground' ? ground() : height(on);
        if (n >= most) return `held at ${at}`;
        if (Math.abs(p.pos.y - y) > 0.15) return `at ${at}, not on the floor at ${f2(y)}`;
      }
      return '';
    };
    expect(walk(L, way)).toBe('');
    // THE CONTROL: a wall across the near steps holds him
    const x = (NEAR.x0 + NEAR.x1) / 2, wall: Solid = { id: Math.max(...L.solids.map((s) => s.id)) + 1, tag: 'control', material: 'stone', box: box3(x, height('mid') - 1, NEAR.z0 - 1, x + 0.5, height('high') + 6, NEAR.z1 + 1) };
    expect(walk({ ...L, solids: [...L.solids, wall] }, way)).toMatch(/^held at/);
  }, T);
});
