// NOBODY STANDS ON THE GATE POSTS NEAR THE KNIGHT (leg3.ts, `LEG3.knight`): from their tops a player could throw at him from a place he
// cannot walk to. Every post within 26 m of his ground sheds whoever lands on it; the hidden run along the other gates' tops stays.
// The limits are written out here, not read from `LEG3.knight`.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type Action, type Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { TORII } from '../ascent/kit';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { capStops } from '../realTries.testkit';
import { journeyGatesFork } from './gatesFork';
import { GATE_TOPS, gateTopsRow } from './gateTops';
import { longForm } from './mode';

type XZ = { x: number; z: number };
const GROUND = { x0: 20, z0: 304, x1: 34, z1: 318 };
const SHEDS = 26;
/** how far (x, z) lies from the knight's ground (0 on it) */
const off = (x: number, z: number) => Math.hypot(Math.max(GROUND.x0 - x, 0, x - GROUND.x1), Math.max(GROUND.z0 - z, 0, z - GROUND.z1));
const mid = (b: { min: XZ; max: XZ }): XZ => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
const same = (a: XZ, b: XZ, d = 0.05) => Math.hypot(a.x - b.x, a.z - b.z) < d;
/** the point of a line of points nearest (x, z), and how far along the line it lies */
const nearest = (pts: readonly XZ[], x: number, z: number) => {
  let best = { d: Infinity, s: 0, x: 0, z: 0 };
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const L = Math.hypot(dx, dz);
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (L * L)));
    const q = { x: a.x + dx * t, z: a.z + dz * t };
    const d = Math.hypot(q.x - x, q.z - z);
    if (d < best.d) best = { d, s: s + L * t, ...q };
    s += L;
  }
  return best;
};

for (const seed of longForm() ? [1, 2, 3] : [1])
  describe(`the gate posts near the knight, seed ${seed}`, () => {
    const L = buildJourney(seed);
    const ph = new Sim(L).physics;
    const h = (x: number, z: number) => ph.terrain.height(x, z);
    // Scoped to leg 3 (the thousand gates): excludes Leg 4's snow torii posts at (±3.0, 683.5)
    const posts = L.solids.filter((q) => q.tag === 'torii-post' && q.leg === 3).map((q) => ({ q, ...mid(q.box), y: q.box.max.y, r: (q.box.max.x - q.box.min.x) / 2, sheds: q.slideTop === true }));
    type Post = (typeof posts)[number];
    const shed = posts.filter((q) => q.sheds);
    const fork = journeyGatesFork(JOURNEY_PARTS.get(L)!.ctx).solids.filter((q) => q.tag === 'torii-post').map((q) => mid(q.box));
    const run = gateTopsRow();

    type P = ReturnType<typeof createPlayer>;
    /** the post whose top his feet are level with (to `dy` m) and his body is over */
    const over = (p: P, dy: number, slack = 0): Post | undefined =>
      posts.find((q) => Math.abs(p.pos.y - q.y) < dy && Math.hypot(Math.max(0, Math.abs(p.pos.x - q.x) - 0.35), Math.max(0, Math.abs(p.pos.z - q.z) - 0.35)) < q.r + slack);
    /** the post he stands on, if any */
    const stands = (p: P) => (p.body.grounded ? over(p, 0.15, 0.05) : undefined);
    const name = (q: XZ) => `(${q.x.toFixed(1)}, ${q.z.toFixed(1)})`;
    /** the player in the air at a place. He is made on the ground and then moved there: one made over a post that sheds is put down
     *  beside it before his first step (the motor's placement) and would never touch it */
    const inAir = (ground: XZ, at: XZ & { y: number }, yaw: number, speed: number, level: Level = L) => {
      const sim = new Sim(level);
      const p = createPlayer({ spawn: { x: ground.x, y: h(ground.x, ground.z), z: ground.z }, yaw, autoRespawn: false });
      sim.add(p);
      for (let t = 0; t < 10; t++) sim.step(inp({ yaw }), FIXED_DT);
      const m = p.body as unknown as { pos: object; vel: object; yaw: number; grounded: boolean; setMode(mode: string): void };
      Object.assign(m.pos, at);
      Object.assign(m.vel, { x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed });
      m.yaw = yaw;
      m.grounded = false;
      m.setMode('air');
      return { sim, p };
    };

    // the tunnel's own gates in the road's order (without the fork's gate and the run's new ones), and the posts on each side of it
    const fresh = run.slice(0, GATE_TOPS.road.at.length);
    const gates = L.decor
      .filter((d) => d.kind === 'torii' && d.tag === 'tunnel' && d.leg === 3 && !fresh.some((g) => same(g, d.pos)))
      .sort((a, b) => a.id - b.id)
      .map((d) => ({ x: d.pos.x, z: d.pos.z, posts: [-1, 1].map((k) => posts.find((q) => same(q, { x: d.pos.x + Math.cos(d.yaw) * k * TORII.postX, z: d.pos.z - Math.sin(d.yaw) * k * TORII.postX }))) }))
      .filter((g) => !g.posts.some((q) => q && fork.some((f) => same(f, q))));
    const sides = [0, 1].map((k) => gates.map((g) => g.posts[k]!));

    it('WHICH: every post within 26 m of his ground sheds, none beyond but the fork\'s own; the run on the gate tops is as it was', () => {
      const near = posts.filter((q) => off(q.x, q.z) <= SHEDS);
      const runPosts = run.flatMap((g) => [-1, 1].map((k) => posts.find((q) => same(q, { x: g.x + Math.cos(g.yaw) * k * TORII.postX, z: g.z - Math.sin(g.yaw) * k * TORII.postX }))));
      const beams = L.solids.filter((q) => q.tag === GATE_TOPS.piece.tag);
      console.log(`POSTS which, seed ${seed}: ${shed.length} of ${posts.length} shed; ${near.length} lie within ${SHEDS} m (farthest that sheds ${Math.max(...shed.map((q) => off(q.x, q.z))).toFixed(2)} m, nearest that does not ${Math.min(...posts.filter((q) => !q.sheds).map((q) => off(q.x, q.z))).toFixed(2)} m); the run: ${runPosts.length} posts, ${beams.length} pieces of beam, none sheds`);
      // (2 mm: the boxes are rounded to the millimetre)
      expect(posts.filter((q) => off(q.x, q.z) <= SHEDS - 0.002 && !(q.sheds && q.q.climbable === false)).map(name)).toEqual([]);
      expect(posts.filter((q) => off(q.x, q.z) > SHEDS + 0.002 && q.sheds && !fork.some((f) => same(f, q))).map(name)).toEqual([]);
      expect(shed.length).toBeGreaterThanOrEqual(40);
      expect(fork.length).toBe(2);
      expect(beams.length).toBe(run.length * (Math.round((2 * GATE_TOPS.piece.v) / GATE_TOPS.piece.every) + 1));
      for (const q of [...runPosts.map((p) => p?.q), ...beams]) {
        expect(q).toBeDefined();
        expect(q!.slideTop).toBeUndefined();
        expect(q!.climbable).toBeUndefined();
      }
    });

    it('NO REST: the real player dropped onto each of them, no keys, is never grounded on it, comes down and loses no heart', () => {
      const rng = new Rng(30 + seed);
      const [stood, untouched, held, hurt]: string[][] = [[], [], [], []];
      let n = 0;
      for (const q of shed) {
        const g = gates.reduce((b, c) => (Math.hypot(c.x - q.x, c.z - q.z) < Math.hypot(b.x - q.x, b.z - q.z) ? c : b));
        // (made on the ground in the road, in the middle of the nearest gate; for the fork's two posts, between them)
        const other = fork.find((f) => !same(f, q));
        const from = fork.some((f) => same(f, q)) && other ? { x: (q.x + other.x) / 2, z: (q.z + other.z) / 2 } : g;
        for (let k = 0; k < 4; k++, n++) {
          const { sim, p } = inAir(from, { x: q.x + rng.range(-0.1, 0.1), y: q.y + 0.5, z: q.z + rng.range(-0.1, 0.1) }, rng.range(-Math.PI, Math.PI), 0);
          const hp = p.health.hp;
          let [touched, on, after] = [false, false, 0];
          for (let t = 0; t < 300 && after < 30; t++) {
            sim.step(inp({}), FIXED_DT);
            if (over(p, 0.02) === q) touched = true;
            if (stands(p)) on = true;
            if (p.body.grounded) after++;
          }
          if (on) stood.push(name(q));
          if (!touched) untouched.push(name(q));
          if (p.pos.y > q.y - 1) held.push(name(q));
          if (p.health.hp < hp) hurt.push(name(q));
        }
      }
      console.log(`POSTS no rest, seed ${seed}: ${n} drops on ${shed.length} posts: touched the top ${n - untouched.length}, grounded on it ${stood.length}, still up there at the end ${held.length}, hurt ${hurt.length}`);
      expect(untouched).toEqual([]);
      expect(stood).toEqual([]);
      expect(held).toEqual([]);
      expect(hurt).toEqual([]);
    });

    /** the level without the posts that shed: the same solids in the same order, else nothing changed (THE CONTROL of the row below) */
    const without: Level = { ...L, solids: L.solids.filter((q) => !(q.tag === 'torii-post' && q.slideTop)) };

    it('THE ROW GIVES HIM NOTHING: along the posts at 7 m/s with jumps, dashes or both he never stands on one, and no top helps him on', () => {
      // (the lead's rule: how far he comes is his own jump and dash; the posts must not add to it)
      const ON_ONE = 0.6; // s on a top with jumps alone or dashes alone …
      const ON_MIX = 1.0; // … and with both
      const PER_TOUCH = 0.5; // m farther than without the posts, for each touch
      const AHEAD = 14; // (this only chooses the starts: so far ahead every post is one that sheds)
      type Start = { q: Post; next: Post; line: Post[]; s: number[]; i: number };
      /** one touch of a top: ticks on it without a break, his height as it stopped him, and his highest after it until a move of his own */
      type Touch = { post: Post; ticks: number; last: number; came: number; high: number; own: boolean };

      /** one try. The keys come from its own generator and the tick alone, so with and without the posts he presses the same at the same time */
      const fly = (level: Level, keys: Action[], dir: number, { q, next, line, s, i }: Start, seedOfTry: number) => {
        const rng = new Rng(seedOfTry);
        let yaw = Math.atan2(next.x - q.x, next.z - q.z);
        const { sim, p } = inAir(gates[i], { x: q.x, y: q.y + 0.3, z: q.z }, yaw, 7, level);
        const stops = capStops(sim, p);
        let used = { ground: false, double: false, dash: false };
        sim.events.on('jump', (e) => {
          if (e.id !== p.id) return;
          if (e.kind === 'double') used.double = true;
          else if (e.kind === 'ground') used.ground = true;
        });
        sim.events.on('dodge', (e) => { if (e.id === p.id) used.dash = true; });
        /** what he has left in the air, from the motor itself */
        const left = () => ({ jump: p.body.airJumpAvailable, dash: p.body.airDashAvailable, steps: p.body.airPhaseLeft });
        const wait = Object.fromEntries(keys.map((a) => [a, rng.int(0, 14)])) as Record<string, number>;
        const touches: Touch[] = [];
        const given: string[] = [];
        const beside = new Set<string>(); // (the posts whose side he came against)
        let stood: Post | undefined;
        let far = 0;
        for (let t = 0; t < 300; t++) {
          const me = nearest(line, p.pos.x, p.pos.z).s;
          const ahead = line.filter((_, j) => (s[j] - me) * dir > 0.3);
          const aim = dir > 0 ? ahead[0] : ahead.at(-1);
          if (aim) yaw = Math.atan2(aim.x - p.pos.x, aim.z - p.pos.z);
          const pressed = keys.filter((a) => wait[a]-- <= 0);
          for (const a of pressed) wait[a] = rng.int(7, 15);
          const had = left();
          used = { ground: false, double: false, dash: false };
          sim.step(inp({ yaw, down: keys.includes('jump') ? ['forward', 'jump'] : ['forward'], pressed }), FIXED_DT);
          stood = stands(p);
          const road = nearest(gates, p.pos.x, p.pos.z);
          if (p.pos.y > h(road.x, road.z) + 3) far = Math.max(far, (nearest(line, p.pos.x, p.pos.z).s - s[i]) * dir);
          // (down: on the ground, or in the water, he gets his moves back by right)
          if (stood || p.body.grounded || p.body.mode === 'swim') break;
          for (const o of shed)
            if (p.pos.y < o.y - 0.02 && Math.hypot(Math.max(0, Math.abs(p.pos.x - o.x) - 0.35), Math.max(0, Math.abs(p.pos.z - o.z) - 0.35)) < o.r + 0.02) beside.add(name(o));
          if (used.ground || used.double || used.dash) for (const c of touches) c.own = true;
          const caps = stops();
          for (const post of shed) {
            if (!caps.includes(post.q.box)) continue;
            const c = touches.find((o) => o.post === post && o.last === t - 1);
            if (c) (c.ticks++, (c.last = t));
            else touches.push({ post, ticks: 1, last: t, came: p.pos.y, high: p.pos.y, own: false });
          }
          for (const c of touches) if (!c.own) c.high = Math.max(c.high, p.pos.y);
          const at = touches.at(-1);
          if (!at) continue;
          // (a move spent in this very tick must be gone at its end: one he still has was given back at once)
          const now = left();
          const back = [
            ...(now.jump && (!had.jump || used.double) ? ['his double jump'] : []),
            ...(now.dash && (!had.dash || used.dash) ? ['his dash'] : []),
            ...(now.steps > had.steps ? ['an air step'] : []),
            ...(used.ground ? ['a jump as from the ground'] : []),
          ];
          for (const b of back) given.push(`${b}, ${t - at.last} ticks after post ${name(at.post)} (${p.body.mode})`);
        }
        return { far, touches, given, beside, stood };
      };

      const [stood, given, lifted, long, farther, unlike]: string[][] = [[], [], [], [], [], []];
      const far: Record<string, { on: number; off: number }> = {};
      const longest = { single: 0, mix: 0 };
      let most = { gain: -Infinity, touches: 0 };
      let [n, touched, clear] = [0, 0, 0];
      for (const [way, keys] of [['jumping', ['jump']], ['dashing', ['dodge']], ['both', ['jump', 'dodge']]] as [string, Action[]][]) {
        far[way] = { on: 0, off: 0 };
        for (const dir of [1, -1]) {
          // (a start has its next post close by, and every post he could reach ahead of it is one that sheds)
          const starts = sides.flatMap((line): Start[] => {
            const s = line.map((q) => nearest(line, q.x, q.z).s);
            return line.flatMap((q, i) => {
              const next = line[i + dir];
              if (!q.sheds || !next || Math.abs(s[i + dir] - s[i]) > 3.5) return [];
              return line.every((o, j) => o.sheds || (s[j] - s[i]) * dir <= 0 || (s[j] - s[i]) * dir > AHEAD) ? [{ q, next, line, s, i }] : [];
            });
          });
          expect(starts.length).toBeGreaterThanOrEqual(8);
          for (let k = 0; k < 8; k++, n++) {
            const start = starts[Math.floor(((k + 0.5) * starts.length) / 8)];
            const seedOfTry = (50 + seed) * 1000 + n;
            const a = fly(L, keys, dir, start, seedOfTry);
            const b = fly(without, keys, dir, start, seedOfTry);
            const who = `try ${n}, ${way}, ${dir > 0 ? 'on' : 'back'} from ${name(start.q)}`;
            if (a.stood) stood.push(`${who}: on ${name(a.stood)}`);
            for (const g of a.given) given.push(`${who}: ${g}`);
            const kind = keys.length > 1 ? 'mix' : 'single';
            const limit = kind === 'mix' ? ON_MIX : ON_ONE;
            for (const c of a.touches) {
              if (c.high > c.came + 0.05) lifted.push(`${who}: ${(c.high - c.came).toFixed(2)} m up after post ${name(c.post)}`);
              const secs = c.ticks * FIXED_DT;
              longest[kind] = Math.max(longest[kind], secs);
              if (secs > limit + 1e-9) long.push(`${who}: ${secs.toFixed(2)} s on post ${name(c.post)}, at most ${limit}`);
            }
            const hits = a.touches.length;
            touched += hits;
            far[way].on = Math.max(far[way].on, a.far);
            far[way].off = Math.max(far[way].off, b.far);
            const gain = a.far - b.far;
            if (gain > most.gain) most = { gain, touches: hits };
            const both = `${a.far.toFixed(2)} m with the posts, ${b.far.toFixed(2)} m without`;
            if (gain > PER_TOUCH * hits + 1e-9) farther.push(`${who}: ${both}, ${hits} touches: ${a.touches.map((c) => name(c.post)).join(' ') || 'none'}`);
            // (where he touched neither top nor side the two are alike: they prove the control. A side brushed in passing may slow him, never help him)
            if (hits === 0 && !a.beside.size) {
              if (Math.abs(gain) <= 0.01) clear++;
              else if (gain > 0) unlike.push(`${who}: ${both}, no post touched`);
            }
          }
        }
      }
      const pair = (way: string) => `${way} ${far[way].on.toFixed(1)} / ${far[way].off.toFixed(1)}`;
      console.log(`POSTS row, seed ${seed}: ${n} starts, ${touched} touches, given back ${given.length}, longest on a top ${longest.single.toFixed(2)} s (single) / ${longest.mix.toFixed(2)} s (mix); farthest over 3 m with the posts / without: ${['jumping', 'dashing', 'both'].map(pair).join(', ')}; most gained by a try: ${most.gain.toFixed(2)} m over ${most.touches} touches`);
      expect(n).toBe(48);
      expect(touched).toBeGreaterThan(0); // (else the row has tested nothing)
      expect(stood, 'stood on a post').toEqual([]);
      expect(given, 'a touch gave a move back').toEqual([]);
      expect(lifted, 'higher after a touch than he came, with no move of his own').toEqual([]);
      expect(long, 'too long on a top').toEqual([]);
      expect(farther, `more than ${PER_TOUCH} m a touch farther than without the posts`).toEqual([]);
      expect(clear, 'tries that touched no post and went as without them: they prove the control').toBeGreaterThan(0);
      expect(unlike, 'no post touched, yet farther than without them').toEqual([]);
    });

    it('FROM THE HIDDEN RUN: off its last beam toward the knight, sprinting, jumps and a dash: never on a post that sheds', () => {
      const rng = new Rng(70 + seed);
      const b = run.at(-1)!;
      const y = L.decor.find((d) => d.kind === 'torii' && same(d.pos, b, 0.005))!.pos.y + GATE_TOPS.beam.top;
      const N = 40;
      const stood: string[] = [];
      let [ready, close, reach] = [0, Infinity, 0];
      for (let n = 0; n < N; n++) {
        const to = { x: rng.range(GROUND.x0, GROUND.x1), z: rng.range(GROUND.z0, GROUND.z1) };
        const yaw = Math.atan2(to.x - b.x, to.z - b.z);
        const sim = new Sim(L);
        const p = createPlayer({ spawn: { x: b.x + rng.range(-0.4, 0.4), y: y + 0.03, z: b.z + rng.range(-0.1, 0.1) }, yaw, autoRespawn: false });
        sim.add(p);
        for (let t = 0; t < 20; t++) sim.step(inp({ yaw }), FIXED_DT);
        if (p.body.grounded && p.body.groundSolid?.tag === GATE_TOPS.piece.tag) ready++;
        // (every other one comes off the run at full sprint: the beam is too narrow to reach it from standing)
        if (n % 2) Object.assign(p.vel, { x: Math.sin(yaw) * 12.5, z: Math.cos(yaw) * 12.5 });
        const j1 = rng.int(0, 5);
        const j2 = rng.chance(0.5) ? j1 + rng.int(6, 40) : -1;
        const dash = rng.int(4, 60);
        const from = { ...p.pos };
        let down = 0;
        for (let t = 0; t < 400 && down < 60; t++) {
          const pressed: Action[] = [];
          if (t === j1 || t === j2) pressed.push('jump');
          if (t === dash) pressed.push('dodge');
          sim.step(inp({ yaw, down: ['forward', 'sprint', 'jump'], pressed }), FIXED_DT);
          const on = stands(p);
          if (on?.sheds) stood.push(`try ${n}: on ${name(on)}`);
          if (down === 0) {
            reach = Math.max(reach, Math.hypot(p.pos.x - from.x, p.pos.z - from.z));
            for (const q of shed) if (p.pos.y > q.y - 0.2) close = Math.min(close, Math.hypot(p.pos.x - q.x, p.pos.z - q.z));
          }
          if ((p.body.grounded && p.pos.y < y - 2) || p.body.mode === 'swim') down++;
        }
      }
      console.log(`POSTS from the run, seed ${seed}: ${N} tries (${ready} began standing on the beam), stood on a post that sheds ${stood.length}; farthest before the ground ${reach.toFixed(1)} m; nearest to such a post while over its top ${Number.isFinite(close) ? `${close.toFixed(1)} m` : 'never over one\'s height'}`);
      expect(ready).toBe(N);
      expect(stood).toEqual([]);
    });

    it('OTHER PERCHES within 26 m that see his ground (reported only: a person decides)', () => {
      const spots: { x: number; y: number; z: number }[] = [];
      for (let x = GROUND.x0; x <= GROUND.x1; x += 2) for (let z = GROUND.z0; z <= GROUND.z1; z += 2) spots.push({ x, y: h(x, z) + 1, z });
      const walk = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
      /** the highest walkable ground 0.5 m outside a box (the easiest way up it); the highest of all where none is walkable */
      const beside = (b: { min: XZ; max: XZ }) => {
        let [best, any] = [-Infinity, -Infinity];
        const [x0, z0, x1, z1] = [b.min.x - 0.5, b.min.z - 0.5, b.max.x + 0.5, b.max.z + 0.5];
        const look = (x: number, z: number) => {
          any = Math.max(any, h(x, z));
          if (ph.terrain.normal(x, z).y >= walk) best = Math.max(best, h(x, z));
        };
        const [nx, nz] = [Math.ceil(x1 - x0), Math.ceil(z1 - z0)];
        for (let i = 0; i <= nx; i++) for (const z of [z0, z1]) look(x0 + ((x1 - x0) * i) / nx, z);
        for (let i = 0; i <= nz; i++) for (const x of [x0, x1]) look(x, z0 + ((z1 - z0) * i) / nz);
        return best > -Infinity ? best : any;
      };
      /** places along a side, as far as it lies within reach of his ground: every half metre, on a long one every metre */
      const steps = (a: number, b: number, lo: number, hi: number) => {
        const [p, q] = [Math.max(a, lo - SHEDS), Math.min(b, hi + SHEDS)];
        const n = 2 * Math.ceil((q - p) / (b - a > 4 ? 2 : 1));
        return Array.from({ length: n + 1 }, (_, i) => p + ((q - p) * i) / Math.max(1, n));
      };
      const found: { d: number; line: string }[] = [];
      for (const q of L.solids) {
        if (q.slideTop || q.tag === 'trunk') continue;
        const b = q.box;
        if (b.min.x > GROUND.x1 + SHEDS || b.max.x < GROUND.x0 - SHEDS || b.min.z > GROUND.z1 + SHEDS || b.max.z < GROUND.z0 - SHEDS) continue;
        const top = b.max.y;
        const up = top - beside(b);
        if (up < 1 || up > 8) continue;
        const c = mid(b);
        const r = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
        let best: (XZ & { d: number }) | null = null;
        for (const x of steps(b.min.x, b.max.x, GROUND.x0, GROUND.x1))
          for (const z of steps(b.min.z, b.max.z, GROUND.z0, GROUND.z1)) {
            const d = off(x, z);
            if (d > SHEDS || (best && d >= best.d) || (q.shape === 'cylinder' && Math.hypot(x - c.x, z - c.z) > r)) continue;
            if (!ph.isFree({ min: { x: x - 0.35, y: top + 0.02, z: z - 0.35 }, max: { x: x + 0.35, y: top + 1.72, z: z + 0.35 } })) continue;
            if (spots.some((s) => ph.lineOfSight({ x, y: top + 1.5, z }, s))) best = { x, z, d };
          }
        if (best) found.push({ d: best.d, line: `${q.tag ?? q.material} #${q.id} ${name(best)} ${up.toFixed(1)} m high, ${best.d.toFixed(1)} m off` });
      }
      found.sort((a, b) => a.d - b.d);
      console.log(`POSTS other perches, seed ${seed}: ${found.length}${found.length > 20 ? ', the nearest 20' : ''}: ${found.slice(0, 20).map((q) => q.line).join('; ')}`);
    });
  }, 600_000);
