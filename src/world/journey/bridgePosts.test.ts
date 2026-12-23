// THE LANTERN POSTS OF THE TWO PLANK BRIDGES (./bridgePosts.ts), seeds 1-3 always; each row against the same level without them.
// 9 is the control: a post pushed into the deck is found by row 3.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT, GRAVITY, type Action, type Level, type Solid } from '../../core/contract';
import { boxContainsXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld, solidOverlaps, type Body } from '../../core/physics';
import { Sim } from '../../core/sim';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { HEAVY, NINJA } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { FOREST_BRIDGES_OF } from '../forestBridges';
import { capStops, realPlayer } from '../realTries.testkit';
import { STRETCH_OF } from '../stretch';
import { BRIDGE_POSTS, BRIDGE_POSTS_OF, BRIDGE_POSTS_ON } from './bridgePosts';
import { FOREST_DESIGN } from './forestHunt.design';

const T = 1_800_000;
type Size = { radius: number; height: number };
const HE: Size = BODY_SIZE.player;
/** (`BODY_SIZE` has no entry for the heavy: his size is in the tuning, where his own module reads it) */
const BIG: Size = { radius: HEAVY.radius, height: HEAVY.height };
const TRAILS = [['J20', 'J22'], ['J22', 'J21'], ['J21', 'B1W'], ['B1W', 'B1E'], ['B1E', 'E1']].map(([a, b]) => ({ name: `${a}-${b}`, pts: FOREST_DESIGN.trails.find((q) => q.a === a && q.b === b)!.pts }));
const at = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
const mid = ({ box: { min, max } }: Solid) => ({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 });
/** from a to b, both included, at most `step` apart */
const span = (a: number, b: number, step: number, n = Math.ceil((b - a) / step - 1e-9)) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
/** the highest ground or deck under a body's footprint: what stands more than a step over the deck (posts, canes) is no floor */
const floor = (ph: PhysicsWorld, x: number, z: number, r: number, top: number) => Math.max(...[-1, 0, 1].flatMap((i) => [-1, 0, 1].map((k) => ph.groundHeight(x + i * r * 0.999, z + k * r * 0.999, top + 0.35).y)));
const fits = (ph: PhysicsWorld, x: number, y: number, z: number, { radius: r, height }: Size) => ph.isFree({ min: { x: x - r, y, z: z - r }, max: { x: x + r, y: y + height, z: z + r } });

/** a deck; u runs along it, v across; `xz` turns (u, v) into (x, z) and back */
interface Deck { id: string; top: number; u0: number; u1: number; v0: number; v1: number; xz: (u: number, v: number) => [number, number]; solid: Solid; posts: Solid[] }
/** row 3: every place where the body's whole footprint lies between the deck's edges, and 1.5 m beyond both ends */
function width(ph: PhysicsWorld, before: PhysicsWorld, d: Deck, b: Size) {
  const shut: string[] = [];
  let [n, taken] = [0, 0];
  for (const u of span(d.u0 - 1.5, d.u1 + 1.5, 0.1)) for (const v of span(d.v0 + b.radius, d.v1 - b.radius, 0.1)) {
    const [x, z] = d.xz(u, v), y = floor(before, x, z, b.radius, d.top) + 0.01;
    n++;
    if (fits(ph, x, y, z, b)) continue;
    const was = fits(before, x, y, z, b);
    if (was) taken++;
    shut.push(`${d.id}: no room for a body of ${b.radius} m at ${at({ x, y, z })}${was ? '' : ' (nor without the posts)'}`);
  }
  return { n, taken, shut };
}

/** the real player on a level */
function walker(level: Level) {
  const sim = new Sim(level);
  const { p } = realPlayer(sim);
  let hurt = 0;
  sim.events.on('playerDamaged', () => { hurt++; });
  const step = (s: InputSpec = {}): void => void sim.step(inp(s), FIXED_DT);
  /** false: the game set him down somewhere else */
  const put = (x: number, y: number, z: number, settle = 10): boolean => {
    p.respawn({ x, y, z }, sim.context(inp(), FIXED_DT));
    const ok = Math.hypot(p.pos.x - x, p.pos.z - z) < 0.05;
    for (let k = 0; k < settle; k++) step();
    return ok;
  };
  /** 1.5 m from where he is, on one of eight bearings, 3 s each at most, one after another as a man looking for the way out tries them */
  const walksAway = (): boolean => {
    const q = { ...p.pos };
    for (let k = 0; k < 8 * 180; k++) {
      step({ yaw: (Math.floor(k / 180) * Math.PI) / 4, down: ['forward'] });
      if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) >= 1.5) return true;
    }
    return false;
  };
  return { sim, p, step, put, walksAway, hurt: () => hurt, returns: () => p.unstuckReturns + p.hazardReturns };
}
const sprint = (k: number, more: Action[] = [], pressed: Action[] = []): InputSpec => ({ down: ['forward', 'sprint', ...more], pressed, held: { sprint: k * FIXED_DT } });
/** the ways he comes at a post; `k`: the tick */
const WAYS: Record<string, (k: number) => InputSpec> = {
  walk: () => ({ down: ['forward'], move: { x: 0, y: 0.45 } }),
  sneak: () => ({ down: ['forward', 'sneak'] }),
  sprint: (k) => sprint(k),
  'sprint-jump': (k) => sprint(k, k >= 6 && k < 30 ? ['jump'] : [], k === 6 ? ['jump'] : []),
  roll: (k) => ({ down: ['forward'], pressed: k % 30 === 0 ? ['dodge'] : [] }),
  slide: (k) => sprint(k, k >= 14 ? ['sneak'] : [], k === 14 ? ['sneak'] : []),
};

describe.each([1, 2, 3])('the lantern posts of the plank bridges, seed %i', (seed) => {
  let on: Level, off: Level, ph: PhysicsWorld, ph0: PhysicsWorld, mine: Solid[], decks: Deck[];
  beforeAll(() => {
    try {
      on = buildJourney(seed);
      BRIDGE_POSTS_ON.on = false;
      off = buildJourney(seed);
    } finally {
      BRIDGE_POSTS_ON.on = true;
    }
    [ph, ph0] = [new PhysicsWorld(on), new PhysicsWorld(off)];
    decks = BRIDGE_POSTS_OF.get(on)!.map(({ deck, ids }) => {
      const solid = on.solids.find((s) => s.id === deck)!, { min, max } = solid.box;
      const xz: Deck['xz'] = max.x - min.x > max.z - min.z ? (u, v) => [u, v] : (u, v) => [v, u];
      const [[u0, v0], [u1, v1]] = [xz(min.x, min.z), xz(max.x, max.z)];
      return { id: FOREST_BRIDGES_OF.get(on)!.find((b) => b.solid === deck)!.id, top: max.y, u0, u1, v0, v1, xz, solid, posts: on.solids.filter((s) => ids.includes(s.id)) };
    });
    mine = decks.flatMap((d) => d.posts);
  }, T);

  it('1. eight posts are new, beside their decks; everything else is the same', () => {
    const C = BRIDGE_POSTS, by = 'the bridge posts';
    expect(BRIDGE_POSTS_OF.has(off)).toBe(false);
    expect(decks.map((d) => d.id)).toEqual(['forest-bridge-lower', 'forest-bridge-brook']);
    expect(mine.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => C.firstId - i));
    expect(new Set(on.solids.map((s) => s.id)).size).toBe(on.solids.length);
    const want = [[68.32, 627.76], [68.32, 632.24], [85.68, 627.76], [85.68, 632.24], [56.51, 617.12], [59.49, 617.12], [56.51, 624.48], [59.49, 624.48]];
    decks.forEach((d, i) => {
      const from = on.solids.indexOf(d.solid) + 1, [sx, sz] = d.xz(C.along, C.across);
      expect(on.solids.slice(from, from + 4)).toEqual(d.posts);
      d.posts.forEach(({ box, id, ...rest }, k) => {
        const [x, z] = want[i * 4 + k], { min, max } = box;
        expect(rest).toEqual({ leg: 4, material: 'wood', tag: C.tag, group: d.solid.group, slideTop: true });
        const [got, due] = [[min.x, max.x, min.z, max.z, min.y, max.y], [x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2, d.top - C.foot, d.top + C.top]];
        got.forEach((g, j) => expect(g, `post ${id}`).toBeCloseTo(due[j], 3));
      });
    });
    expect(on.solids.filter((s) => !mine.includes(s))).toEqual(off.solids);
    expect(on.solids.at(-1)).toEqual(off.solids.at(-1));
    expect(Object.keys(on).sort()).toEqual(Object.keys(off).sort());
    for (const k of Object.keys(off) as (keyof Level)[]) if (k !== 'solids') expect(on[k], `Level.${k}`).toEqual(off[k]);
    const listed = STRETCH_OF.get(on)!.replaced ?? [];
    expect(listed.filter((r) => r.by === by)).toEqual(mine.map((s) => ({ kind: 'solid', id: s.id, by, added: true })));
    expect(listed.filter((r) => r.by !== by)).toEqual(STRETCH_OF.get(off)!.replaced ?? []);
  }, T);

  it('2. they stand in dry ground, clear of every solid, tree and cane', () => {
    const bad: string[] = [];
    for (const s of mine) {
      const { min, max } = s.box;
      for (const x of span(min.x, max.x, 0.05)) for (const z of span(min.z, max.z, 0.05))
        if (ph.terrainHeight(x, z) <= min.y || ph.waterAt(x, z)) bad.push(`post ${s.id}: its foot is free, or in water, at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      for (const q of on.solids) if (q !== s && solidOverlaps(q, s.box)) bad.push(`post ${s.id} stands in solid ${q.id} ${q.tag ?? ''}`);
      for (const d of on.decor) if (['bamboo', 'pine', 'maple', 'blossom', 'rock'].includes(d.kind) && boxContainsXZ(s.box, d.pos.x, d.pos.z)) bad.push(`post ${s.id}: ${d.kind} ${d.id} grows in it`);
    }
    expect(mine.length).toBe(8);
    expect(bad).toEqual([]);
  }, T);

  it("3. the decks' full width is free, for him and for a heavy", () => {
    const got = decks.flatMap((d) => [HE, BIG].map((b) => width(ph, ph0, d, b)));
    const [n, taken] = [got.reduce((sum, g) => sum + g.n, 0), got.reduce((sum, g) => sum + g.taken, 0)];
    console.log(`BRIDGE POSTS 3 seed ${seed}: ${n} places, ${taken} taken by a post`);
    expect(n).toBeGreaterThan(15_000);
    expect(got.flatMap((g) => g.shut)).toEqual([]);
  }, T);

  it('4. he sprints across both ways, in the middle and along the edges, as fast as without them', () => {
    const [w, w0] = [walker(on), walker(off)];
    const bad: string[] = [];
    let n = 0;
    const run = ({ p, put, step, sim }: typeof w, d: Deck, dir: number, v: number) => {
      const [from, to] = dir > 0 ? [d.u0 - 2.5, d.u1 + 2] : [d.u1 + 2.5, d.u0 - 2];
      const [x, z] = d.xz(from, v), [fx, fz] = d.xz(dir, 0);
      const clear = put(x, floor(sim.physics, x, z, HE.radius, d.top) + 0.01, z);
      let [k, least] = [0, Infinity];
      for (; k < 600 && (to - d.xz(p.pos.x, p.pos.z)[0]) * dir > 0; k++) {
        step({ ...sprint(k), yaw: Math.atan2(fx, fz) });
        if (k > 40) least = Math.min(least, p.vel.x * fx + p.vel.z * fz);
      }
      return { t: clear && k < 600 ? k * FIXED_DT : NaN, least };
    };
    for (const d of decks) for (const dir of [1, -1]) for (const v of [(d.v0 + d.v1) / 2, d.v0 + 0.4, d.v1 - 0.4]) {
      const [a, b] = [run(w, d, dir, v), run(w0, d, dir, v)];
      n++;
      // (NaN: he did not arrive; it fails the comparison)
      if (!(Math.abs(a.t - b.t) <= 0.05 + 1e-9) || a.least < 6) bad.push(`${d.id} ${dir > 0 ? 'up' : 'down'} at ${v.toFixed(2)}: ${a.t.toFixed(2)} s, without them ${b.t.toFixed(2)} s; at least ${a.least.toFixed(1)} m/s; he is at ${at(w.p.pos)}`);
    }
    expect(n).toBe(12);
    expect(bad).toEqual([]);
  }, T);

  it('5 and 6. he is never stuck at a post, hurt by it, at rest on it or hanging from it', () => {
    const w = walker(on), { p } = w, stops = capStops(w.sim, p);
    const bad: string[] = [];
    let [tries, wet, unplaced, drops, landed, longest] = [0, 0, 0, 0, 0, 0];
    /** one try, and the way out after it */
    const judge = (name: string, act: () => void) => {
      const [hurt, back] = [w.hurt(), w.returns()];
      act();
      const q = at(p.pos);
      if (!w.walksAway()) bad.push(`${name}: held at ${q}`);
      if (w.returns() > back) bad.push(`${name}: the game put him back, from about ${q}`);
      if (w.hurt() > hurt || p.hp() < p.maxHp()) bad.push(`${name}: it cost him health`);
    };
    for (const d of decks) for (const s of d.posts) {
      const c = mid(s), { min, max } = s.box;
      /** m between his side and the post's, in plan; below 0 he is over it */
      const gap = () => Math.max(min.x - p.pos.x, p.pos.x - max.x, min.z - p.pos.z, p.pos.z - max.z) - HE.radius;
      const room = ([x, z]: [number, number]) => fits(ph, x, floor(ph, x, z, HE.radius, d.top) + 0.01, z, HE);
      // (from 2.5 m away, or as near to that as there is room: across the brook's narrow deck the opposite post stands there; and out of the
      //  water beside the deck, from its near edge, close to the deck and 1.5 m further out)
      const [u, v] = d.xz(c.x, c.z), inward = u < (d.u0 + d.u1) / 2 ? 1 : -1, outward = v < d.v0 ? -1 : 1;
      const starts = [
        ...span(0, 15, 1).map((i) => [2.5, 2.3, 2.1, 1.9, 1.7, 1.5].map((r): [number, number] => [c.x + Math.sin((i * Math.PI) / 8) * r, c.z + Math.cos((i * Math.PI) / 8) * r]).find(room)),
        ...[0.2, 1.5].map((out) => span(1.3, 8.3, 0.1).map((m) => d.xz(u + inward * m, v + outward * out)).find((q) => ph.waterAt(...q) && room(q))),
      ];
      let met = 0;
      for (const start of starts) for (const [name, way] of Object.entries(WAYS)) {
        if (!start || !w.put(start[0], floor(ph, ...start, HE.radius, d.top) + 0.01, start[1])) { unplaced++; continue; }
        const yaw = Math.atan2(c.x - start[0], c.z - start[1]);
        tries++;
        if (ph.waterAt(...start)) wet++;
        judge(`post ${s.id}, ${name} from (${start.map((q) => q.toFixed(1)).join(', ')})`, () => {
          // (until he has pushed at it for half a second, or is past it)
          let touch = 0;
          for (let k = 0; k < 240 && touch < 30; k++) {
            w.step({ yaw, ...way(k) });
            if (touch || (gap() < 0.05 && p.pos.y < max.y)) touch++;
            else if ((p.pos.x - c.x) * Math.sin(yaw) + (p.pos.z - c.z) * Math.cos(yaw) > 1.2) break;
          }
          if (touch) met++;
        });
      }
      if (met < 48) bad.push(`post ${s.id}: only ${met} tries reach it: the row tests too little`);
      for (const over of [0.2, 0.6, 1, 1.5]) for (const i of [-0.5, 0, 0.5]) for (const k of [-0.5, 0, 0.5]) {
        const q = { x: c.x + i * (max.x - min.x), y: max.y + over, z: c.z + k * (max.z - min.z) };
        const name = `let go ${over} m over post ${s.id} at ${at(q)}`;
        drops++;
        judge(name, () => {
          // (put down so low, the game would move him off it: he is let go higher up and then set to his height)
          w.put(q.x, q.y + 2, q.z, 1);
          Object.assign(p.pos, q);
          Object.assign(p.vel, { x: 0, y: 0, z: 0 });
          stops();
          let [still, most] = [0, 0];
          for (let t = 0; t < 240; t++) {
            w.step();
            still = Math.abs(p.pos.y - max.y) < 0.05 && gap() < 0 ? still + 1 : 0;
            most = Math.max(most, still);
          }
          if (stops().includes(s.box)) landed++;
          longest = Math.max(longest, most);
          if (most * FIXED_DT > 1) bad.push(`${name}: ${(most * FIXED_DT).toFixed(1)} s on its top`);
          // (which edge he hangs from is the motor's own, private: read here only)
          if (p.body.mode === 'ledgeHang' && (p.body as unknown as { ledge: { solid: Solid } | null }).ledge?.solid === s) bad.push(`${name}: he still hangs from it after 4 s`);
        });
      }
    }
    console.log(`BRIDGE POSTS 5/6 seed ${seed}: ${tries} tries (${wet} out of the water), ${unplaced} without a start; ${drops} drops, ${landed} on the top, at most ${(longest * FIXED_DT).toFixed(2)} s there; faults ${bad.length}`);
    expect(tries).toBeGreaterThan(700);
    expect(wet).toBeGreaterThanOrEqual(48);
    expect(drops).toBe(288);
    expect(landed).toBeGreaterThan(144);
    expect(bad).toEqual([]);
  }, T);

  it('7. a blade and a heavy walk the trails past them, both ways, and no post stops them', () => {
    const bad: string[] = [];
    let n = 0;
    for (const { name, pts } of TRAILS) for (const size of [BODY_SIZE.ninja, BIG]) for (const line of [pts, [...pts].reverse()]) {
      const [x, z] = line[0];
      const b: Body = { pos: { x, y: ph.terrainHeight(x, z) + 0.3, z }, vel: { x: 0, y: 0, z: 0 }, ...size };
      const hit = new Set<number>();
      let [i, grounded] = [1, false];
      for (let k = 0; k < 1800 && i < line.length; k++) {
        const [dx, dz] = [line[i][0] - b.pos.x, line[i][1] - b.pos.z], far = Math.hypot(dx, dz);
        if (far < 0.2) { i++; continue; }
        Object.assign(b.vel, { x: (dx / far) * 4, y: b.vel.y - GRAVITY * FIXED_DT, z: (dz / far) * 4 });
        const c = ph.moveAndCollide(b, FIXED_DT, { wasGrounded: grounded });
        grounded = c.grounded;
        for (const q of c.walls) if (q.solid?.tag === BRIDGE_POSTS.tag) hit.add(q.solid.id);
      }
      n++;
      if (i < line.length || hit.size) bad.push(`${name}${line === pts ? '' : ' back'}, ${size.radius} m: ${i < line.length ? 'not there' : 'there'}, at ${at(b.pos)}; posts met: ${[...hit].join(', ') || 'none'}`);
    }
    expect(n).toBe(20);
    expect(bad).toEqual([]);
  }, T);

  it('8. every enemy near sees as before; what a watcher beside the bridge would lose is printed', () => {
    // (every 2 m along the trails, a joint of two trails once; on a deck where there is one, else on the ground)
    const spots = new Map<string, Vec3>();
    for (const { pts } of TRAILS) pts.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = pts[i];
      for (const t of span(0, 1, 2 / Math.hypot(bx - ax, bz - az))) {
        const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
        spots.set(`${x.toFixed(2)} ${z.toFixed(2)}`, { x, y: decks.find((d) => boxContainsXZ(d.solid.box, x, z))?.top ?? ph.terrainHeight(x, z), z });
      }
    });
    /** the game's three lines to a body (`canSee`, perception.ts), head, chest and shins: true where nothing is in the way */
    const lines = (w: PhysicsWorld, feet: Vec3, q: Vec3, h: number) => [h - 0.15, h / 2, Math.min(0.35, h / 2)].map((y) => w.lineOfSight({ ...feet, y: feet.y + NINJA.eyeHeight }, { ...q, y: q.y + y }));
    const bad: string[] = [];
    const near = on.spawns.enemies.filter((e) => mine.some((s) => Math.hypot(mid(s).x - e.pos.x, mid(s).z - e.pos.z) <= 70));
    for (const e of near) for (const q of spots.values()) for (const h of [HE.height, CROUCH_HEIGHT])
      if (lines(ph, e.pos, q, h).includes(true) !== lines(ph0, e.pos, q, h).includes(true)) bad.push(`enemy ${e.id} at ${at(e.pos)} sees a body of ${h} m at ${at(q)} otherwise than without the posts`);
    console.log(`BRIDGE POSTS 8 seed ${seed}: ${near.length || 'NO'} enemies within 70 m of a post; ${spots.size} places looked at`);
    const watcher = { x: 75, y: ph.terrainHeight(75, 636), z: 636 };
    for (const [how, h] of [['standing', HE.height], ['crouched', CROUCH_HEIGHT]] as const) {
      const [had, has] = [ph0, ph].map((w) => [...spots.values()].flatMap((q) => lines(w, watcher, q, h)).filter(Boolean).length);
      // (one open line of the three is enough to be seen)
      const seen = [...spots.values()].filter((q) => lines(ph0, watcher, q, h).includes(true)), lost = seen.filter((q) => !lines(ph, watcher, q, h).includes(true));
      console.log(`BRIDGE POSTS 8 seed ${seed}: the made-up watcher at ${at(watcher)}, him ${how}: ${had} lines without the posts, ${had - has} of them hidden by a post; he is seen at ${seen.length} places, ${lost.length} of them lost: ${lost.map(at).join(' ') || '-'}`);
      if (seen.length < 15) bad.push(`${how}: only ${seen.length} places to begin with: the row tests too little`);
      // (NO LIMIT FOR HIM: nobody stands there today. The posts hide the player at 2 to 4 of 22 to 38 places, on seed 1 at two in a row: 2 m of the trail.
      //  Whoever posts hunters here (the hunters' own change) must look at their lines with the posts in)
    }
    expect(spots.size).toBeGreaterThan(30);
    expect(bad).toEqual([]);
  }, T);

  it('9. the control: any post pushed 0.5 m into its deck is found by row 3', () => {
    const missed = decks.flatMap((d) => d.posts.filter((s) => {
      const { min, max } = s.box, [dx, dz] = d.xz(0, d.xz(mid(s).x, mid(s).z)[1] < d.v0 ? 0.5 : -0.5);
      const pushed: Solid = { ...s, box: { min: { ...min, x: min.x + dx, z: min.z + dz }, max: { ...max, x: max.x + dx, z: max.z + dz } } };
      const world = new PhysicsWorld({ ...on, solids: on.solids.map((q) => (q === s ? pushed : q)) });
      return [HE, BIG].some((b) => !width(world, ph0, d, b).taken);
    }));
    expect(mine.length).toBe(8);
    expect(missed.map((s) => s.id)).toEqual([]);
  }, T);
});
