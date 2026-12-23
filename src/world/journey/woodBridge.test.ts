// THE WOODEN BRIDGES (./woodBridge.ts): one suite for every bridge, `testWoodBridge(spec)`, on seeds 1-3, each against the same level with the flat
// deck (`WOOD_BRIDGE_ON` off):
//  a. only its own pieces are new, with ids of their own; the old deck keeps its id and place in the list; everything else is unchanged;
//  b. the shape: the old width free between the railings, the rise, no high step, no gap, no hollow, no shared plane;
//  c. the real player walks, sprints, jumps and double-jumps across, both ways, and stops nowhere;
//  d. a blade follows him across, both ways, and does not stall;
//  e. nobody is held along the railings, at a post, at an end, beside the bridge, or on top of a railing or post;
//  f. the level written to a file and read back has every piece, with its group and tag.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Level, type Solid } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { setupReal, spawn } from '../../mechanics/enemies/testkit';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { coplanarFaces } from '../ascent/validate';
import { realPlayer } from '../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../slideTop';
import { STRETCH_OF } from '../stretch';
import { HAMLET_BROOK_BRIDGE, SNOW_BROOK_BRIDGE, WOOD_BRIDGE_IDS, WOOD_BRIDGE_ON, WOOD_BRIDGE_TAGS, WOOD_BRIDGES, type WoodBridgeSpec } from './woodBridge';

const SEEDS = [1, 2, 3];
const T = 1_800_000;
const E = 1e-6;
/** m: the highest step between two treads */
const STEP = 0.09;
const { radius: R, height: H } = BODY_SIZE.player;
const at = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
/** from a to b, both included, at most `step` apart */
const span = (a: number, b: number, step: number, n = Math.max(1, Math.ceil((b - a) / step - 1e-9))) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

const make = (seed: number, on: boolean): Level => {
  const was = WOOD_BRIDGE_ON.on;
  WOOD_BRIDGE_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    WOOD_BRIDGE_ON.on = was;
  }
};
/** both levels of a seed, built once for every bridge */
const built = new Map<number, { on: Level; off: Level }>();
const levels = (seed: number) => {
  if (!built.has(seed)) built.set(seed, { on: make(seed, true), off: make(seed, false) });
  return built.get(seed)!;
};

/** the real player on a level */
function walker(level: Level) {
  const sim = new Sim(level);
  const { p } = realPlayer(sim);
  const step = (s: InputSpec = {}): void => void sim.step(inp(s), FIXED_DT);
  /** false: the game set him down somewhere else, so nothing may be read from what follows */
  const put = (q: Vec3, settle = 10): boolean => {
    p.respawn(q, sim.context(inp(), FIXED_DT));
    const ok = Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 0.05 && Math.abs(p.pos.y - q.y) < 0.3;
    for (let k = 0; k < settle; k++) step();
    return ok;
  };
  /** 1.5 m from where he is, on one of eight bearings, 1.5 s each at most, one after another as a man looking for the way out tries them */
  const walksAway = (): boolean => {
    const q = { ...p.pos };
    for (let k = 0; k < 8 * 90; k++) {
      step({ yaw: (Math.floor(k / 90) * Math.PI) / 4, down: ['forward'] });
      if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) >= 1.5) return true;
    }
    return false;
  };
  /** how often the game has put him back, stuck or out of a hazard */
  const returns = (): number => p.unstuckReturns + p.hazardReturns;
  return { sim, p, step, put, walksAway, returns };
}

export function testWoodBridge(spec: WoodBridgeSpec): void {
  describe.each(SEEDS)(`${spec.name}, seed %i`, (seed) => {
    let on: Level, off: Level, mine: Solid[], old: Solid;
    // (u runs along the bridge, v across it)
    let u0 = 0, u1 = 0, v0 = 0, v1 = 0, top = 0;
    const alongX = spec.axis === 'x';
    const xz = (u: number, v: number) => (alongX ? { x: u, z: v } : { x: v, z: u });
    const uOf = (q: { x: number; z: number }) => (alongX ? q.x : q.z);
    const vOf = (q: { x: number; z: number }) => (alongX ? q.z : q.x);
    const yawTo = (dir: number) => { const f = xz(dir, 0); return Math.atan2(f.x, f.z); };
    const tagged = (...tags: string[]) => mine.filter((s) => tags.includes(s.tag!));
    const treads = () => tagged(WOOD_BRIDGE_TAGS.deck).sort((a, b) => uOf(a.box.min) - uOf(b.box.min));
    const sideOf = (s: Solid) => (vOf(s.box.min) + vOf(s.box.max) < v0 + v1 ? -1 : 1);
    /** the floor under a whole footprint, on the ground or a tread, never on a railing */
    const floor = (ph: PhysicsWorld, u: number, v: number) => {
      const from = top + spec.rise + 0.1;
      return Math.max(...[[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => { const q = xz(u + a * R, v + b * R); return ph.groundHeight(q.x, q.z, from).y; }));
    };
    const free = (ph: PhysicsWorld, q: Vec3) => ph.isFree({ min: { x: q.x - R, y: q.y, z: q.z - R }, max: { x: q.x + R, y: q.y + H, z: q.z + R } });
    const place = (ph: PhysicsWorld, u: number, v: number): Vec3 => ({ ...xz(u, v), y: floor(ph, u, v) + 0.01 });

    beforeAll(() => {
      ({ on, off } = levels(seed));
      const found = off.solids.filter(spec.match);
      expect(found.length, 'flat decks that match').toBe(1);
      old = found[0];
      mine = on.solids.filter((s) => s.group === spec.group);
      const { min, max } = old.box;
      [u0, u1, v0, v1, top] = [uOf(min), uOf(max), vOf(min), vOf(max), max.y];
    }, T);

    it('a. ids: every old one stays, the new ones are its own, and nothing else changes', () => {
      const tags = Object.values(WOOD_BRIDGE_TAGS) as string[];
      // (off: the level without any of it)
      expect(off.solids.filter((s) => s.group === spec.group || tags.includes(s.tag ?? ''))).toEqual([]);
      expect(off.solids.some((s) => s.id <= spec.firstId && s.id > spec.firstId - WOOD_BRIDGE_IDS)).toBe(false);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.map((s) => s.id)).toEqual(mine.map((_, i) => spec.firstId - i));
      expect(mine.at(-1)!.id).toBeGreaterThanOrEqual(spec.firstId - WOOD_BRIDGE_IDS + 1);
      expect(mine.every((s) => tags.includes(s.tag ?? '') && s.leg === spec.leg)).toBe(true);
      expect(on.solids.filter((s) => s.id >= 0).map((s) => s.id)).toEqual(off.solids.filter((s) => s.id >= 0).map((s) => s.id));
      // (the other bridges' pieces and sunk decks are theirs: left out here)
      const theirs = new Set(WOOD_BRIDGES.filter((b) => b.group !== spec.group).map((b) => b.group));
      const decks = new Set(off.solids.filter((s) => WOOD_BRIDGES.some((b) => b.match(s))).map((s) => s.id));
      const rest = (l: Level) => l.solids.filter((s) => s.group !== spec.group && !theirs.has(s.group ?? NaN) && !decks.has(s.id));
      expect(rest(on)).toEqual(rest(off));
      // (the old deck: only its box is another; its pieces follow it in the list)
      const i = on.solids.findIndex((s) => s.id === old.id);
      expect({ ...on.solids[i], box: old.box }).toEqual(old);
      expect(on.solids.slice(i + 1, i + 1 + mine.length)).toEqual(mine);
      expect(on.solids.at(-1)).toEqual(off.solids.at(-1));
      expect(Object.keys(on).sort()).toEqual(Object.keys(off).sort());
      for (const k of Object.keys(off) as (keyof Level)[]) if (k !== 'solids') expect(on[k], `Level.${k}`).toEqual(off[k]);
      // (the stretch's list of what the late jobs did)
      expect((STRETCH_OF.get(on)!.replaced ?? []).filter((r) => r.by === spec.name)).toEqual([
        { kind: 'solid', id: old.id, by: spec.name },
        ...mine.map((s) => ({ kind: 'solid', id: s.id, by: spec.name, added: true })),
      ]);
    }, T);

    it('b. the shape: the old width free, the rise, low steps, no gap, no hollow, no shared plane', () => {
      const ph = new PhysicsWorld(on);
      const bad: string[] = [];
      const deck = treads(), rails = tagged(WOOD_BRIDGE_TAGS.rail), posts = tagged(WOOD_BRIDGE_TAGS.post, WOOD_BRIDGE_TAGS.lamp);
      // the deck: end to end, the whole old width, level with the old one at both ends
      if (spec.rise === 0) expect(deck.length).toBe(1);
      expect([uOf(deck[0].box.min), uOf(deck.at(-1)!.box.max)]).toEqual([u0, u1]);
      let high = 0;
      deck.forEach(({ box }, i) => {
        if (vOf(box.min) !== v0 || vOf(box.max) !== v1) bad.push(`tread ${i}: not as wide as the old deck`);
        if (!i) return;
        if (Math.abs(uOf(box.min) - uOf(deck[i - 1].box.max)) > E) bad.push(`tread ${i}: a gap before it`);
        high = Math.max(high, Math.abs(box.max.y - deck[i - 1].box.max.y));
      });
      expect(high).toBeLessThanOrEqual(STEP);
      expect(deck[0].box.max.y).toBeCloseTo(top, 3);
      expect(deck.at(-1)!.box.max.y).toBeCloseTo(top, 3);
      const rise = Math.max(...deck.map((s) => s.box.max.y)) - top;
      expect(Math.abs(rise - spec.rise)).toBeLessThanOrEqual(0.02);
      // the railings and posts: outside the walked width, slide-off
      const edge = [...rails, ...posts];
      expect(edge.every((s) => s.slideTop === true)).toBe(true);
      expect(deck.some((s) => s.slideTop)).toBe(false);
      for (const s of edge) if (vOf(s.box.max) > v0 + E && vOf(s.box.min) < v1 - E) bad.push(`#${s.id} (${s.tag}) stands in the walked width`);
      if (spec.rail) for (const side of [-1, 1]) {
        const row = rails.filter((s) => sideOf(s) === side).sort((a, b) => uOf(a.box.min) - uOf(b.box.min));
        const inset = spec.posts?.side ?? 0;
        expect(uOf(row[0].box.min)).toBeCloseTo(u0 + inset, 6);
        expect(uOf(row.at(-1)!.box.max)).toBeCloseTo(u1 - inset, 6);
        row.forEach((s, i) => {
          if (i && Math.abs(uOf(s.box.min) - uOf(row[i - 1].box.max)) > E) bad.push(`#${s.id}: a gap in the railing before it`);
          if (Math.abs(vOf(s.box.max) - vOf(s.box.min) - spec.rail!.width) > E) bad.push(`#${s.id}: not ${spec.rail!.width} m wide`);
          // (it follows the arch: as high as asked over the highest tread beside it)
          const beside = Math.max(...deck.filter((d) => uOf(d.box.max) > uOf(s.box.min) + E && uOf(d.box.min) < uOf(s.box.max) - E).map((d) => d.box.max.y));
          if (Math.abs(s.box.max.y - beside - spec.rail!.height) > 0.002) bad.push(`#${s.id}: ${(s.box.max.y - beside).toFixed(3)} m over the deck`);
        });
      } else expect(rails).toEqual([]);
      if (spec.posts) {
        const P = spec.posts;
        expect(posts.length).toBe(4);
        for (const s of posts) {
          const mid = (uOf(s.box.min) + uOf(s.box.max)) / 2, lo = mid < (u0 + u1) / 2;
          expect(mid).toBeCloseTo(lo ? u0 + P.side / 2 : u1 - P.side / 2, 6);
          const lamp = (P.lampCorners as readonly string[]).includes(`${lo ? 'lo' : 'hi'}${sideOf(s) < 0 ? '-' : '+'}`);
          expect(s.tag).toBe(lamp ? WOOD_BRIDGE_TAGS.lamp : WOOD_BRIDGE_TAGS.post);
          expect(s.box.max.y - top).toBeCloseTo(lamp ? P.lampHeight : P.capHeight, 2);
        }
      } else expect(posts).toEqual([]);
      const inner = (side: number) => edge.filter((s) => sideOf(s) === side).map((s) => (side < 0 ? vOf(s.box.max) : vOf(s.box.min)));
      const clear = edge.length ? Math.min(...inner(1)) - Math.max(...inner(-1)) : v1 - v0;
      expect(clear).toBeCloseTo(v1 - v0, 6);
      // in the ground: every foot of an arch, every post; and the old deck wholly under it
      const under = (s: Solid) => {
        let low = Infinity;
        for (const x of span(s.box.min.x, s.box.max.x, 0.1)) for (const z of span(s.box.min.z, s.box.max.z, 0.1)) low = Math.min(low, ph.terrainHeight(x, z));
        return low;
      };
      for (const s of spec.rise > 0 ? mine : posts) if (s.box.min.y > under(s) - 0.35) bad.push(`#${s.id} (${s.tag}): its foot is not in the ground`);
      const sunk = on.solids.find((s) => s.id === old.id)!;
      if (sunk.box.max.y > under(sunk) - 0.55) bad.push(`the old deck's top, ${sunk.box.max.y}, is not under the bed (lowest ${under(sunk).toFixed(3)})`);
      const near = on.solids.filter((s) => s.box.max.x > old.box.min.x - 4 && s.box.min.x < old.box.max.x + 4 && s.box.max.z > old.box.min.z - 4 && s.box.min.z < old.box.max.z + 4);
      const own = new Set([old.id, ...mine.map((s) => s.id)]);
      for (const q of coplanarFaces({ ...on, solids: near })) if (own.has(q.a) || own.has(q.b)) bad.push(`#${q.a} and #${q.b} share a plane, ${q.axis} ${q.at}`);
      // (the level's own rules for slide-off tops: none wider than allowed, nobody's post on one, a way off each)
      bad.push(...slideTopProblems(on).filter((m) => edge.some((s) => m.includes(`solid ${s.id} `))));
      bad.push(...capExitProblems({ ...on, solids: near }, ph));
      console.log(`${spec.name} b seed ${seed}: ${deck.length} treads, ${rails.length} rail pieces, ${posts.length} posts; ${(u1 - u0).toFixed(2)} m long, ${clear.toFixed(2)} m clear, rise ${rise.toFixed(3)}, highest step ${high.toFixed(3)} m`);
      expect(bad).toEqual([]);
    }, T);

    it('c. he walks, sprints, jumps and double-jumps across, both ways, and stops nowhere', () => {
      const [w, w0] = [walker(on), walker(off)];
      const bad: string[] = [];
      const rows: string[] = [];
      const GAITS = ['walk', 'sprint', 'jump', 'double jump'] as const;
      /** `dead`: ticks at under 1 m/s along the bridge, once he is under way */
      const run = (r: typeof w, gait: (typeof GAITS)[number], dir: number, v: number, jumpAt: number) => {
        const from = dir > 0 ? u0 - 2.5 : u1 + 2.5, to = dir > 0 ? u1 + 1.5 : u0 - 1.5;
        const placed = r.put(place(r.sim.physics, from, v));
        const back = r.returns();
        let k = 0, dead = 0, since = -1, jumps = 0;
        for (; k < 600 && (to - uOf(r.p.pos)) * dir > 0; k++) {
          if (gait === 'walk') r.step({ yaw: yawTo(dir), down: ['forward'], move: { x: 0, y: 0.45 } });
          else {
            const leaps = gait !== 'sprint';
            if (leaps && since < 0 && (uOf(r.p.pos) - (dir > 0 ? u0 : u1)) * dir >= jumpAt) since = k;
            const t = since < 0 ? -1 : k - since;
            const press = t === 0 || (gait === 'double jump' && t === 16);
            if (press) jumps++;
            const held = (t >= 0 && t < 12) || (gait === 'double jump' && t >= 16 && t < 28);
            r.step({ yaw: yawTo(dir), down: held ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [], held: { sprint: k * FIXED_DT } });
          }
          if (k > 40 && uOf(r.p.vel) * dir < 1) dead++;
        }
        return { placed, arrived: (to - uOf(r.p.pos)) * dir <= 0, t: k * FIXED_DT, dead, back: r.returns() - back, jumps, pos: at(r.p.pos) };
      };
      // (in the middle and along both railings; the leaps from before the end and from the way up)
      for (const gait of GAITS) for (const dir of [1, -1]) for (const v of [(v0 + v1) / 2, v0 + R + 0.05, v1 - R - 0.05])
        for (const jumpAt of gait === 'jump' || gait === 'double jump' ? [-0.5, (u1 - u0) / 4] : [0]) {
          const [a, b] = [run(w, gait, dir, v, jumpAt), run(w0, gait, dir, v, jumpAt)];
          const name = `${gait} ${dir > 0 ? 'up' : 'down'} at ${v.toFixed(2)}${jumpAt ? `, off at ${jumpAt.toFixed(1)}` : ''}`;
          rows.push(`${name}: ${a.t.toFixed(2)} s (flat ${b.t.toFixed(2)})`);
          if (!a.placed || !b.placed) bad.push(`${name}: no clear start`);
          if (!a.arrived) bad.push(`${name}: not across, at ${a.pos}${b.arrived ? '' : ' (nor on the flat deck)'}`);
          if (a.dead > b.dead) bad.push(`${name}: ${a.dead} ticks at a standstill, on the flat deck ${b.dead}`);
          if (a.back) bad.push(`${name}: the game put him back`);
          if (a.jumps !== (gait === 'jump' ? 1 : gait === 'double jump' ? 2 : 0)) bad.push(`${name}: ${a.jumps} jumps: the row tests something else`);
        }
      console.log(`${spec.name} c seed ${seed}: ${rows.join('; ')}`);
      expect(bad).toEqual([]);
    }, T);

    it('d. a blade follows him across, both ways, and does not stall', () => {
      const bad: string[] = [];
      for (const dir of [1, -1]) {
        const v = (v0 + v1) / 2, near = dir > 0 ? u0 : u1, far = dir > 0 ? u1 : u0;
        const ph = new PhysicsWorld(on);
        // (he starts on the first quarter of the deck, the blade 3 m before its end)
        const w = setupReal([spawn(2990, place(ph, near - dir * 3, v), yawTo(dir), { groupId: 990, class: 'blade' })], place(ph, near + (far - near) / 4, v), on, yawTo(dir));
        const blade = w.ninjas[0];
        const past = (q: Vec3, u: number) => (uOf(q) - u) * dir;
        w.run(0.05);
        blade.notice(w.ctx(), w.player.pos, 'group');
        let still = 0, longest = 0, where = '', across = -1, wasOn = false;
        for (let k = 0; k < 900 && across < 0; k++) {
          w.player.health.invuln = 5;
          // (he runs to 4 m past the far end and waits there)
          w.step(inp(past(w.player.pos, far) < 4 ? { yaw: yawTo(dir), down: ['forward'] } : {}));
          const q = blade.pos;
          if (past(q, near) > -0.5 && past(q, far) < 0.5) {
            wasOn = true;
            still = Math.hypot(blade.vel.x, blade.vel.z) < 0.5 ? still + 1 : 0;
            if (still > longest) [longest, where] = [still, at(q)];
          }
          if (past(q, far) > 0.5) across = k * FIXED_DT;
        }
        const name = dir > 0 ? 'up' : 'down';
        console.log(`${spec.name} d seed ${seed}, ${name}: the blade across after ${across.toFixed(2)} s, longest stand on the bridge ${(longest * FIXED_DT).toFixed(2)} s`);
        if (past(w.player.pos, far) < 1) bad.push(`${name}: the player himself is not across, at ${at(w.player.pos)}`);
        if (across < 0) bad.push(`${name}: the blade is not across after 15 s, at ${at(blade.pos)} (${blade.debug().role}, ${blade.debug().awareness})`);
        if (!wasOn) bad.push(`${name}: he never was on the bridge: the row tests nothing`);
        if (longest > 30) bad.push(`${name}: he stood ${(longest * FIXED_DT).toFixed(2)} s at ${where}`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('e. nobody is held along the railings, at a post, at an end, beside the bridge or on a top', () => {
      const w = walker(on), ph = w.sim.physics;
      const bad: string[] = [];
      let [tries, unplaced, drops] = [0, 0, 0];
      const out = Math.max(spec.rail?.width ?? 0, spec.posts?.side ?? 0);
      /** he stands there, pushes for half a second towards `yaw`, and must get away without the game's help */
      const attempt = (name: string, u: number, v: number, yaw: number) => {
        const q = place(ph, u, v);
        if (!free(ph, q) || !w.put(q)) return void unplaced++;
        tries++;
        const back = w.returns();
        for (let k = 0; k < 30; k++) w.step({ yaw, down: ['forward'] });
        const held = at(w.p.pos);
        if (!w.walksAway()) bad.push(`${name}: held at ${held}`);
        else if (w.returns() > back) bad.push(`${name}: the game put him back, from about ${held}`);
      };
      const toward = (dv: number) => { const f = xz(0, dv); return Math.atan2(f.x, f.z); };
      for (const side of [-1, 1]) {
        const edge = side < 0 ? v0 : v1;
        for (const u of span(u0 - 0.5, u1 + 0.5, 0.5)) {
          attempt(`inside the ${side < 0 ? '-' : '+'} railing at ${u.toFixed(1)}`, u, edge - side * (R + 0.02), toward(side));
          attempt(`outside the ${side < 0 ? '-' : '+'} railing at ${u.toFixed(1)}`, u, edge + side * (out + R + 0.02), toward(-side));
        }
      }
      for (const s of tagged(WOOD_BRIDGE_TAGS.post, WOOD_BRIDGE_TAGS.lamp)) {
        const [cu, cv, half] = [(uOf(s.box.min) + uOf(s.box.max)) / 2, (vOf(s.box.min) + vOf(s.box.max)) / 2, (uOf(s.box.max) - uOf(s.box.min)) / 2];
        let n = 0;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const before = tries, f = xz(-a, -b);
          attempt(`post ${s.id} from (${a}, ${b})`, cu + a * (half + R + 0.03), cv + b * (half + R + 0.03), Math.atan2(f.x, f.z));
          n += tries - before;
        }
        if (n < 3) bad.push(`post ${s.id}: only ${n} tries: the row tests too little`);
      }
      for (const [end, dir] of [[u0, 1], [u1, -1]] as const) for (const v of span(v0 + R + 0.02, v1 - R - 0.02, 0.6)) for (const du of [-0.6, 0, 0.6]) attempt(`the end at ${end.toFixed(1)}, ${du} m`, end + du, v, yawTo(dir));
      // (and let go over the middle of every railing piece and post: off it within 2 s, on his own)
      for (const s of tagged(WOOD_BRIDGE_TAGS.rail, WOOD_BRIDGE_TAGS.post, WOOD_BRIDGE_TAGS.lamp)) {
        const q = { x: (s.box.min.x + s.box.max.x) / 2, y: s.box.max.y + 1.2, z: (s.box.min.z + s.box.max.z) / 2 };
        if (!w.put(q, 0)) { unplaced++; continue; }
        drops++;
        const back = w.returns();
        for (let k = 0; k < 120; k++) w.step();
        const held = at(w.p.pos);
        const over = w.p.pos.x + R > s.box.min.x && w.p.pos.x - R < s.box.max.x && w.p.pos.z + R > s.box.min.z && w.p.pos.z - R < s.box.max.z;
        if (over && Math.abs(w.p.pos.y - s.box.max.y) < 0.05) bad.push(`dropped on #${s.id} (${s.tag}): he rests on it`);
        else if (!w.walksAway()) bad.push(`dropped on #${s.id} (${s.tag}): held at ${held}`);
        else if (w.returns() > back) bad.push(`dropped on #${s.id} (${s.tag}): the game put him back`);
      }
      console.log(`${spec.name} e seed ${seed}: ${tries} places and ${drops} drops, ${unplaced} without a clear start; faults ${bad.length}`);
      if (unplaced > (tries + drops + unplaced) / 3) bad.push(`${unplaced} without a clear start: the row tests too little`);
      expect(bad).toEqual([]);
    }, T);

    it('f. written to a file and read back, the level has every piece, with its group and tag', () => {
      const read = JSON.parse(JSON.stringify(on)) as Level;
      const pieces = read.solids.filter((s) => s.group === spec.group && s.tag?.startsWith('wood-bridge-'));
      expect(pieces).toEqual(mine);
      expect(read.solids.find((s) => s.id === old.id)).toEqual(on.solids.find((s) => s.id === old.id));
    }, T);
  });
}

testWoodBridge(HAMLET_BROOK_BRIDGE);
testWoodBridge(SNOW_BROOK_BRIDGE);

for (const [spec, width] of [[HAMLET_BROOK_BRIDGE, 3.6], [SNOW_BROOK_BRIDGE, 3]] as const) describe(`${spec.name}, as it was ordered`, () => {
  it.each(SEEDS)(`seed %i: ${width.toFixed(2)} m clear, a crown of 0.38 m, its lamps south-east (+x) and north-west (-x)`, (seed) => {
    const mine = levels(seed).on.solids.filter((s) => s.group === spec.group);
    const of = (tag: string) => mine.filter((s) => s.tag === tag);
    const deck = of(WOOD_BRIDGE_TAGS.deck).map((s) => s.box), rails = of(WOOD_BRIDGE_TAGS.rail).map((s) => s.box);
    const mid = (deck[0].min.x + deck[0].max.x) / 2;
    const clear = Math.min(...rails.filter((b) => b.min.x > mid).map((b) => b.min.x)) - Math.max(...rails.filter((b) => b.max.x < mid).map((b) => b.max.x));
    expect(clear).toBeCloseTo(width, 2);
    const tops = deck.map((b) => b.max.y);
    expect(Math.abs(Math.max(...tops) - Math.min(...tops) - 0.38)).toBeLessThanOrEqual(0.02);
    const [a, b] = of(WOOD_BRIDGE_TAGS.lamp).map((s) => s.box).sort((p, q) => p.min.z - q.min.z);
    expect([a.min.x > mid, b.max.x < mid]).toEqual([true, true]);
    expect(of(WOOD_BRIDGE_TAGS.post).length).toBe(2);
  }, T);
});
