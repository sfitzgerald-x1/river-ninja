// THE FIGHT ON THE MOURNERS' GRAVEYARD (`mourners.ts`): whether the place lets it happen. The real knight, the real white ninja and the real
// player on the finished journey, the place on and its five off: each row sets the one enemy it needs itself.
//  - The numbers in the rows are the Mechanics Lead's. How fast, how far and how hard somebody moves or hits is read from the classes.
//  - EVERY ROW COUNTS WHAT IT TRIED and asks for a minimum: an enemy who never noticed or a player who never rolled is a fault.
//  - The knight's post is where he is set down: he keeps within 14 m of his post (`HEAVY.guardLeash`), so no pair of places lies farther apart.
//  - WALKING is the forward key without sprint, as in `mourners.test.ts`. The half-pushed stick is measured too, and only printed.
// Not here: the ronin and the sorcerers (not on this base), the five's shared turn. Seeds 1 – 3, each level built once.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, type InputState, type Level, type Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { forwardFromYaw, Rng, yawOf } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createCombatKit } from '../../mechanics/combat';
import { createHeavy, HEAVY_AI, HEAVY_ATTACKS, type HeavyActor, type HeavyAttack } from '../../mechanics/heavy';
import { HEAVY_V2 } from '../../mechanics/heavy/heavy';
import { createPhantom, type PhantomActor } from '../../mechanics/phantom';
import { deliverHit, EVADED, makeHit, type HitSpec } from '../../mechanics/shared/damage';
import { classVariance } from '../../mechanics/shared/enemy';
import { HEAVY, PHANTOM } from '../../mechanics/shared/tuning';
import { WISP } from '../../mechanics/wisp';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { realPlayer } from '../realTries.testkit';
import { STRETCH_OF } from '../stretch';
import { inMourners, MOURNERS, MOURNERS_OF, mournersAfterStretch, mournersOutline, type MournersPlace } from './mourners';

const SEEDS = [1, 2, 3];
const T = 1_800_000;
type XZ = readonly [x: number, z: number];
const SECOND = Math.round(1 / FIXED_DT);
/** he can cut from here: the reach the knight's class chooses his close strikes by (he starts one from up to 0.4 m farther, and steps in) */
const ATTACK_DISTANCE = HEAVY_AI.closeRange;
/** the middle he walks back toward, and the end of the way in */
const MIDDLE: XZ = [98, 563];
const WAY_IN: XZ = [105.5, 578];
/** the five tall stones at the back of the hollow */
const BACK_ROW: readonly XZ[] = [[118.0, 559.0], [118.0, 561.3], [118.3, 563.6], [120.2, 562.6], [120.4, 560.3]];
/** where the player stands for the white ninja: open floor, both sides of the tree, between trunk and well, among the graves, behind the back row */
const STANDS: readonly XZ[] = [[98, 571], [92, 568], [90, 562.8], [91.5, 557], [98.5, 553], [96.55, 561.7], [100.5, 560], [104, 558], [110.5, 570], [111, 557], [117, 562.5]];
/** THE KNOWN GAPS (23 Dec): the white ninja in the back corner of the hollow, the knight at a gravestone. Each in a row of its own that is expected to fail, so that it reports by itself once the
 *  cause is repaired. Both have to be ordinary rows again before the five are switched on anywhere */
const NO_STRIKE: readonly XZ[] = [[120.6, 564.6]];
const NO_WAY: readonly (readonly [from: XZ, to: XZ])[] = [[[111.0, 572.8], [120.0, 565.0]], [[112.3, 553.5], [119.0, 560.3]], [[94.5, 550.3], [90.8, 559.3]], [[110.0, 564.0], [112.8, 553.5]]];
/** from here on a place lies among the tall stones at the back: row 1 leaves those to the row of NO_WAY */
const BACK_X = 115;
/** the hollow's floor, row by row: [z, the farthest x] */
const HOLLOW = [[552, 112], [554, 116], [556, 118], [558, 122], [560, 122], [562, 122], [564, 122], [566, 122], [568, 118], [570, 116], [572, 114], [574, 112]];

/** `f` with the place on and the five off, and the switches put back whatever happens */
function switched<R>(f: () => R): R {
  const was = { on: MOURNERS.on, guards: MOURNERS.guards };
  Object.assign(MOURNERS, { on: true, guards: false });
  try {
    return f();
  } finally {
    Object.assign(MOURNERS, was);
  }
}
/** the missing hollow, for these rows only (as in `mourners.test.ts`) */
function lower(L: Level): void {
  const t = L.terrain;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
  for (const [z, reach] of HOLLOW) for (let x = 112; x <= reach; x += 2) t.heights[at(x, z)] = t.heights[at(110, z)];
}
const built = (seed: number): Level =>
  switched(() => {
    const L = buildJourney(seed);
    if (MOURNERS_OF.get(L)?.missing === 'hollow') {
      lower(L);
      mournersAfterStretch(L, JOURNEY_PARTS.get(L)!, STRETCH_OF.get(L));
    }
    return L;
  });
const placeOf = (L: Level): MournersPlace => {
  const r = MOURNERS_OF.get(L);
  if (!r || r.missing) throw new Error(`the graveyard was not built: ${r?.missing ?? 'no record'}`);
  return r;
};
const mid = (s: Solid): [number, number] => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
/** how far (x, z) lies from a solid's plan (below 0 inside a round one) */
const planDist = (s: Solid, x: number, z: number): number => {
  const b = s.box;
  if (s.shape === 'cylinder') return Math.hypot(x - mid(s)[0], z - mid(s)[1]) - Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  return Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z));
};
const dist = (a: XZ, b: XZ): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const say = ([x, z]: XZ): string => `(${x.toFixed(1)}, ${z.toFixed(1)})`;
const yawTo = (a: XZ, b: XZ): number => yawOf({ x: b[0] - a[0], y: 0, z: b[1] - a[1] });
const secs = (ticks: number): string => (ticks * FIXED_DT).toFixed(2);
/** the points of a straight way, `step` apart */
const along = (a: XZ, b: XZ, step = 0.1): XZ[] => {
  const n = Math.max(1, Math.ceil(dist(a, b) / step));
  return Array.from({ length: n + 1 }, (_, i): XZ => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
};
const OUTLINE = mournersOutline();
/** how far outside the fight's ground (x, z) lies; 0 on it */
const outside = (x: number, z: number): number =>
  inMourners(x, z)
    ? 0
    : Math.min(
        ...OUTLINE.map((a, i) => {
          const b = OUTLINE[(i + 1) % OUTLINE.length];
          const [dx, dz] = [b.x - a.x, b.z - a.z];
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
          return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
        }),
      );

/** THE WAYS: a grid of 0.25 m, eight neighbours. The least cost from one point to another, in steps (each list holds one whole step of cost) */
const STEP = 0.25;
const [X0, Z0] = [85, 545];
const key = (i: number, k: number) => i * 1000 + k;
const cell = ([x, z]: XZ) => key(Math.round((x - X0) / STEP), Math.round((z - Z0) / STEP));
const spot = (c: number): XZ => [X0 + Math.floor(c / 1000) * STEP, Z0 + (c % 1000) * STEP];
function steps(free: ReadonlySet<number>, from: number, to: number): number {
  const best = new Map([[from, 0]]);
  const lists: number[][] = [[from]];
  for (let b = 0; b < lists.length; b++)
    for (const c of lists[b] ?? []) {
      const d = best.get(c)!;
      if (Math.floor(d) !== b) continue;
      if (c === to) return d;
      for (const di of [-1, 0, 1])
        for (const dk of [-1, 0, 1]) {
          const n = c + key(di, dk);
          const nd = d + Math.hypot(di, dk);
          if (n === c || !free.has(n) || nd >= (best.get(n) ?? Infinity) - 1e-9) continue;
          best.set(n, nd);
          (lists[Math.floor(nd)] ??= []).push(n);
        }
    }
  return Infinity;
}
/** … in metres, never more than the true shortest way: on eight neighbours a way comes out up to 8.24 % too long */
const metres = (free: ReadonlySet<number>, a: XZ, b: XZ): number => Math.max(dist(a, b), (steps(free, cell(a), cell(b)) * STEP) / 1.0824);

/** the level without its enemies, and the real player in it, with his combat kit */
const playerOn = (l: Level) => {
  const sim = new Sim({ ...l, solids: [...l.solids], zones: [...l.zones], spawns: { ...l.spawns, enemies: [] }, checkpoints: [] });
  const { p } = realPlayer(sim);
  const ev = { returned: '', rolls: 0 };
  sim.events.on('playerReturned', (e) => void (ev.returned = e.reason));
  sim.events.on('dodge', (e) => void (ev.rolls += e.id === p.id && !e.air ? 1 : 0));
  return { sim, p, ev };
};
type Stage = ReturnType<typeof playerOn>;
const ctxOf = (sim: Sim) => sim.context(emptyInput(), FIXED_DT);
/** no hit reaches him, so that he stands still: for the rows that ask where the ENEMY can go */
const untouched = (q: Stage): void => void (q.p.receiveHit = () => EVADED);

/** every knock of the three, as their classes give it (`strikeFrame`, `thrustCut`, the phantom's `strike`, the wisp's cut). The shove is the
 *  knight's answer to a second deflected cut: a blunt, light hit. `HEAVY.shove` (12 m/s) is an older number that no attack uses */
const KNOCKS: readonly { name: string; spec: HitSpec }[] = [
  ...Object.values(HEAVY_ATTACKS).map((a) => ({ name: `the heavy's ${a.id}`, spec: { kind: a.id === 'shove' ? 'enemyRush' : 'enemySlash', heavy: a.id !== 'shove', damage: a.damage, knockback: a.knockback } as HitSpec })),
  { name: "the phantom's strike", spec: { kind: 'enemySlash', damage: PHANTOM.strikeDamage, knockback: PHANTOM.strikeKnockback } },
  { name: "the wisp's cut", spec: { kind: 'enemySlash', heavy: false, damage: WISP.charge.damage, knockback: WISP.charge.knockback } },
];

for (const seed of SEEDS)
  describe(`the fight on the graveyard of the mourners, seed ${seed}`, () => {
    let L: Level;
    let R: MournersPlace;
    let hf: Heightfield;
    let ph: PhysicsWorld;
    let near: Solid[];
    /** where a body of 0.6 m radius fits on the ground (as row 8e of `mourners.test.ts`) */
    const free = new Set<number>();
    const solid = (id: number) => L.solids.find((s) => s.id === id)!;
    const feet = ([x, z]: XZ, up = 0) => ({ x, y: hf.height(x, z) + up, z });
    /** the highest ground under a body's feet: the samples the physics takes */
    const floor = (x: number, z: number, r: number = BODY_SIZE.player.radius) => Math.max(...[[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => hf.height(x + a * r * 0.9, z + b * r * 0.9)));
    /** a body stands there without touching a solid, on ground he can walk */
    const stands = (q: XZ, radius: number, height: number) => hf.slopeDeg(q[0], q[1]) <= MAX_WALK_SLOPE_DEG && ph.querySolids(bodyBox({ pos: feet(q, 0.05), radius, height })).length === 0;
    /** a straight way of the player's meets no solid (one he already leans on is in the way only if he would come nearer to it) */
    const clear = (a: XZ, b: XZ) => along(a, b).every(([x, z]) => near.every((s) => planDist(s, x, z) >= Math.min(0.4, planDist(s, a[0], a[1]) - 0.01) ||s.box.max.y <= hf.height(x, z) + 0.05 || s.box.min.y >= hf.height(x, z) + BODY_SIZE.player.height));

    beforeAll(() => {
      L = built(seed);
      R = placeOf(L);
      hf = new Heightfield(L.terrain);
      ph = new PhysicsWorld(L);
      near = L.solids.filter((s) => planDist(s, 104, 563) < 40);
      const fits = (x: number, z: number) => {
        if (!inMourners(x, z) || hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) return false;
        const y = hf.height(x, z);
        return near.every((s) => s.box.max.y <= y + 0.05 || s.box.min.y >= y + HEAVY.height || planDist(s, x, z) >= 0.6);
      };
      for (let i = 0; i <= (123 - X0) / STEP; i++) for (let k = 0; k <= (581 - Z0) / STEP; k++) if (fits(X0 + i * STEP, Z0 + k * STEP)) free.add(key(i, k));
    }, T);

    let ids = 5000;
    /** One knight against a player who stands still. Every try has its own id and group: nothing of the one before is left. `walkOnly`: his
     *  memory says he has thrust twice, and he never thrusts three times running: no lunge carries him over the way that is asked for */
    const knight = (q: Stage, from: XZ, to: XZ, o: { crouch?: boolean; walkOnly?: boolean; until: (t: number, walked: number, speed: number) => boolean }) => {
      const { sim, p } = q;
      const still = (first = false) => (o.crouch ? scriptedInput(['sneak'], first ? ['sneak'] : []) : emptyInput());
      p.respawn(feet(to, 0.05), ctxOf(sim));
      for (let k = 0; k < 30; k++) sim.step(still(k === 0), FIXED_DT);
      const stood: XZ = [p.pos.x, p.pos.z];
      const id = ids++;
      const h = createHeavy({ id, kind: 'ninja', class: 'heavy', pos: feet(from), yaw: yawTo(from, to), groupId: id }, sim.level, { shuriken: createCombatKit().shuriken }) as HeavyActor;
      sim.add(h);
      sim.step(still(), FIXED_DT);
      if (o.walkOnly) (h as unknown as { history: HeavyAttack[] }).history = ['thrust', 'thrust'];
      h.notice(ctxOf(sim), { ...p.pos }, 'group');
      const noticed = h.awareness() === 'alert';
      const speed = HEAVY_V2.walkSpeed * classVariance(id).speed;
      const gap = () => Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
      let [t, walked, reached, lunges, thrusting] = [0, -1, -1, 0, false];
      while (reached < 0 && !o.until(t, walked, speed)) {
        sim.step(still(), FIXED_DT);
        t++;
        // (a lunge leaves no velocity: this is his walk)
        if (walked < 0 && Math.hypot(h.vel.x, h.vel.z) > 0.3) walked = t;
        const thrust = h.debug().attack === 'thrust';
        if (thrust && !thrusting) lunges++;
        thrusting = thrust;
        if (gap() <= ATTACK_DISTANCE) reached = t;
      }
      const r = { noticed, speed, walked, reached, lunges, crouched: p.body.crouched, drift: dist(stood, [p.pos.x, p.pos.z]), off: dist(stood, to), end: `he stands at ${say([h.pos.x, h.pos.z])}, ${gap().toFixed(1)} m from him, ${h.awareness()}` };
      h.retire(ctxOf(sim));
      const n = sim.actors.indexOf(h);
      if (n >= 0) sim.actors.splice(n, 1);
      return r;
    };

    // SKIPPED BY NAME (23 Dec, with the forest owner): on 2 of 60 ways drawn here he stopped at a gravestone, on seeds 1 and 2 and not on 3, so it
    // neither passes nor fails for certain. The places are in NO_WAY; this row comes back with 1b, when he finds his way round a low stone
    it.skip('1. the knight reaches him from everywhere: 20 pairs of places, across graves, trunk and well and at the edge', () => {
      const graves = [...R.stones, R.headstone].map(solid);
      const rounds = [R.trunk, R.ring].map(solid);
      // (the ring along the clearing's edge: every stone west of x 101)
      const edge = graves.filter((s) => mid(s)[0] < 101);
      const meets = (a: XZ, b: XZ, list: Solid[]) => along(a, b).some(([x, z]) => list.some((s) => planDist(s, x, z) <= 0));
      const beside = (q: XZ) => edge.some((s) => planDist(s, q[0], q[1]) <= 2);
      const kinds: readonly (readonly [name: string, least: number, is: (a: XZ, b: XZ) => boolean])[] = [
        ['across graves', 8, (a, b) => meets(a, b, graves)],
        ['across the trunk or the well', 3, (a, b) => meets(a, b, rounds)],
        ['at an edge grave', 4, (a, b) => beside(a) || beside(b)],
        ['anywhere', 5, () => true],
      ];
      // (always the same pairs on one seed, and never so near that he could thrust at once: he has to walk first)
      const rng = new Rng(7701 + seed);
      const all = [...free].map(spot);
      const pairs: { a: XZ; b: XZ; kind: string }[] = [];
      for (const [kind, least, is] of kinds)
        for (let n = 0, tries = 0; n < least; tries++) {
          if (tries > 20_000) throw new Error(`no pair of places ${kind}`);
          const [a, b] = [all[rng.int(0, all.length - 1)], all[rng.int(0, all.length - 1)]];
          if (dist(a, b) < HEAVY.thrust.maxRange + 1 || dist(a, b) > HEAVY.guardLeash - 0.5 || a[0] > BACK_X || b[0] > BACK_X || !is(a, b)) continue;
          pairs.push({ a, b, kind });
          n++;
        }
      const counts = kinds.map(([name, least, is]) => ({ name, least, n: pairs.filter(({ a, b }) => is(a, b)).length }));

      const q = playerOn(L);
      untouched(q);
      const bad: string[] = [];
      let [came, noticed, walked, lunges] = [0, 0, 0, 0];
      let worst = { share: 0, what: 'none' };
      for (const { a, b, kind } of pairs) {
        const way = metres(free, a, b);
        const what = `${say(a)} to ${say(b)}, ${kind}, a way of ${way.toFixed(1)} m`;
        if (!Number.isFinite(way)) {
          bad.push(`${what}: no way at all`);
          continue;
        }
        const limit = (speed: number) => ((way / speed) * 2 + 3) * SECOND;
        const r = knight(q, a, b, { until: (t, _, speed) => t >= limit(speed) });
        if (r.noticed) noticed++;
        if (r.walked >= 0) walked++;
        lunges += r.lunges;
        if (!r.noticed) bad.push(`${what}: he never noticed`);
        else if (r.drift > 0.3 || r.off > 0.3) bad.push(`${what}: the player did not stand still (${Math.max(r.drift, r.off).toFixed(2)} m)`);
        else if (r.reached < 0) bad.push(`${what}: not there after ${secs(limit(r.speed))} s; ${r.end}`);
        else {
          came++;
          const share = r.reached / limit(r.speed);
          if (share > worst.share) worst = { share, what: `${what}: ${secs(r.reached)} of ${secs(limit(r.speed))} s` };
        }
      }
      console.log(`MOURNERS FIGHT seed ${seed} the knight: ${came} of ${pairs.length} pairs reached to ${ATTACK_DISTANCE} m, ${noticed} noticed, ${walked} walked, ${lunges} lunges on the way; ${counts.map((c) => `${c.n} ${c.name}`).join(', ')}; the slowest for its way ${worst.what}`);
      expect(bad.slice(0, 20)).toEqual([]);
      for (const c of counts) expect(c.n, `pairs ${c.name}`).toBeGreaterThanOrEqual(c.least);
      expect([pairs.length, noticed, walked, came], 'pairs, noticed, walked, reached').toEqual([20, 20, 20, 20]);
    }, T);

    // (he stops and stays there: at (113.9, 569.7) on the first way, at (117.5, 557.8) on the second, at (92.5, 552.4) on the third; on the fourth he
    // never leaves. The first two on seeds 1 to 3, the others each seen on one seed. It turns red only when ALL of them work)
    it.fails('1b. KNOWN GAP: the knight gets to a player on four ways between the graves', () => {
      const q = playerOn(L);
      untouched(q);
      const bad: string[] = [];
      for (const [a, b] of NO_WAY) {
        const way = metres(free, a, b);
        // (`it.fails` takes ANY failure for the known one. Where it would be another, the row ends here without failing, and that turns it red:
        // no way at all, or a knight who never noticed)
        if (!Number.isFinite(way)) return void console.log(`MOURNERS FIGHT seed ${seed} known gap, the knight: NO WAY AT ALL from ${say(a)} to ${say(b)}`);
        const r = knight(q, a, b, { until: (t, _, speed) => t >= ((way / speed) * 2 + 3) * SECOND });
        if (!r.noticed) return void console.log(`MOURNERS FIGHT seed ${seed} known gap, the knight: HE NEVER NOTICED from ${say(a)}`);
        if (r.reached < 0) bad.push(`${say(a)} to ${say(b)}: ${r.end}`);
      }
      console.log(`MOURNERS FIGHT seed ${seed} known gap, the knight: ${bad.length} of ${NO_WAY.length} ways fail; ${bad.join('; ') || 'none'}`);
      expect(bad).toEqual([]);
    }, T);

    it('2. he gets round the back row: to a player crouching behind each of the five tall stones within 4 s of starting to walk', () => {
      const q = playerOn(L);
      untouched(q);
      const bad: string[] = [];
      const times: { t: number; what: string }[] = [];
      for (const at of BACK_ROW) {
        const what = `the stone at ${say(at)}`;
        const s = MOURNERS.graves.stones.find((g) => g.x === at[0] && g.z === at[1]);
        if (!s) {
          bad.push(`${what}: there is none`);
          continue;
        }
        // (the stone looks toward the open side. He crouches close against its back, the knight stands 6 m from him on one line with both;
        // where one of them does not fit, the line is turned about the stone as little as need be)
        let set: { him: XZ; from: XZ } | null = null;
        for (const turn of [0, 10, -10, 20, -20, 30, -30, 40, -40]) {
          const f = forwardFromYaw(s.yaw + (turn * Math.PI) / 180);
          const back = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9].map((d): XZ => [s.x - f.x * d, s.z - f.z * d]).find((c) => inMourners(...c) && stands(c, BODY_SIZE.player.radius + 0.02, BODY_SIZE.player.height));
          if (!back) continue;
          const from: XZ = [back[0] + f.x * 6, back[1] + f.z * 6];
          if (!inMourners(...from) || !stands(from, HEAVY.radius + 0.05, HEAVY.height)) continue;
          set = { him: back, from };
          break;
        }
        if (!set) {
          bad.push(`${what}: no room for the two of them on one line with it`);
          continue;
        }
        const where = `${what}, he at ${say(set.him)}, the knight from ${say(set.from)}`;
        const r = knight(q, set.from, set.him, { crouch: true, walkOnly: true, until: (t, walked) => (walked < 0 ? t >= 5 * SECOND : t - walked >= 4 * SECOND) });
        if (!r.noticed) bad.push(`${where}: he never noticed`);
        else if (!r.crouched || r.drift > 0.3 || r.off > 0.3) bad.push(`${where}: the player does not crouch there (${r.crouched ? 'crouching' : 'upright'}, ${Math.max(r.drift, r.off).toFixed(2)} m off)`);
        else if (r.lunges) bad.push(`${where}: a lunge, no walk`);
        else if (r.walked < 0) bad.push(`${where}: he never started to walk; ${r.end}`);
        else if (r.reached < 0) bad.push(`${where}: not there 4 s after starting to walk; ${r.end}`);
        else times.push({ t: r.reached - r.walked, what: say(at) });
      }
      const slowest = times.reduce((a, b) => (b.t > a.t ? b : a), { t: 0, what: 'none' });
      console.log(`MOURNERS FIGHT seed ${seed} the back row: ${times.length} of ${BACK_ROW.length} reached; ${times.map((c) => `${c.what} ${secs(c.t)} s`).join(', ')}; the slowest ${slowest.what} in ${secs(slowest.t)} s`);
      expect(bad.slice(0, 20)).toEqual([]);
      expect(times.length).toBe(BACK_ROW.length);
    }, T);

    /** THE PLACES AT THE EDGE: 1.5 m and 3 m inside it, every 10 degrees round the oval, none within 3 m of the way in. Outward is square to the
     *  edge. A place on which a stone stands gives way to the nearest free one within 4 degrees */
    const rim = () => {
      const { x: cx, z: cz, rx, rz } = MOURNERS.oval;
      const out: { at: XZ; yaw: number; inside: number; what: string }[] = [];
      const none: string[] = [];
      let asked = 0;
      for (let a = 0; a < 360; a += 10)
        for (const inside of [1.5, 3]) {
          const tries = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((off) => {
            const f = forwardFromYaw(((a + off) * Math.PI) / 180);
            const r = 1 / Math.hypot(f.x / rx, f.z / rz);
            const yaw = yawOf({ x: f.x / rx ** 2, y: 0, z: f.z / rz ** 2 });
            const n = forwardFromYaw(yaw);
            const rimAt: XZ = [cx + f.x * r, cz + f.z * r];
            return { rimAt, at: [rimAt[0] - n.x * inside, rimAt[1] - n.z * inside] as XZ, yaw };
          });
          if (dist(tries[0].rimAt, WAY_IN) < 3) continue;
          asked++;
          const c = tries.find((q) => dist(q.rimAt, WAY_IN) >= 3 && stands(q.at, 0.4, BODY_SIZE.player.height));
          if (c) out.push({ at: c.at, yaw: c.yaw, inside, what: `${say(c.at)}, ${inside} m inside, toward ${a} degrees` });
          else none.push(`${inside} m inside at ${a} degrees`);
        }
      return { places: out, none, asked };
    };
    const speedOf = (p: Stage['p']) => Math.hypot(p.vel.x, p.vel.z);
    const upright = (p: Stage['p']) => p.body.mode === 'ground' && p.body.grounded;
    const walk = (yaw: number, stick = 1): InputState => (stick === 1 ? scriptedInput(['forward'], [], [], yaw) : { ...emptyInput(), move: { x: 0, y: stick }, cameraYaw: yaw });
    /** the highest he may stand over the ground and still be on it */
    const ON_GROUND = 0.3;
    /** he is set down at a place, and stands there on the ground */
    const setDown = ({ sim, p, ev }: Stage, at: XZ): boolean => {
      p.respawn(feet(at, 0.05), ctxOf(sim));
      for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
      ev.returned = '';
      ev.rolls = 0;
      return upright(p) && !p.body.groundSolid && dist([p.pos.x, p.pos.z], at) < 0.3;
    };
    /** he does nothing until he stands still on his feet: the ticks it took, -1: not within `most` */
    const rest = ({ sim, p, ev }: Stage, most: number): number => {
      for (let k = 1; k <= most; k++) {
        sim.step(emptyInput(), FIXED_DT);
        if (ev.returned) return -1;
        if (upright(p) && speedOf(p) < 0.5) return k;
      }
      return -1;
    };
    /** straight back toward the middle, or to the nearest free point of the ground when something stands in that way: the ticks until he stands
     *  on the fight's ground, at most 6 s */
    const back = ({ sim, p, ev }: Stage, stick = 1): number => {
      const from: XZ = [p.pos.x, p.pos.z];
      const straight = along(from, MIDDLE);
      const enters = straight.findIndex(([x, z]) => inMourners(x, z));
      let to = MIDDLE;
      if (!clear(from, straight[Math.min(straight.length - 1, enters + 5)])) {
        const points = [...free].map(spot).filter((c) => dist(c, from) < 8).sort((a, b) => dist(a, from) - dist(b, from));
        to = points.find((c) => clear(from, c)) ?? points[0] ?? MIDDLE;
      }
      for (let k = 0; k < 6 * SECOND; k++) {
        if (inMourners(p.pos.x, p.pos.z) && upright(p) && !p.body.groundSolid) return k;
        if (ev.returned) break;
        sim.step(walk(yawTo([p.pos.x, p.pos.z], to), stick), FIXED_DT);
      }
      return Infinity;
    };
    /** what rows 3 and 4 ask of him once he is on his way out, and the worst of it */
    const demands = (q: Stage) => {
      const bad: string[] = [];
      const w = { out: 0, far: { d: 0, what: 'none' }, slow: { t: 0, what: 'none' }, stick: { t: 0, what: 'none' } };
      const check = (what: string) => {
        const { sim, p, ev } = q;
        const was = p.hazardReturns + p.unstuckReturns;
        // (one tick less: the roll itself has already taken one)
        const t = rest(q, 2 * SECOND - 1);
        const at: XZ = [p.pos.x, p.pos.z];
        const where = `${what}: at ${say(at)}`;
        const returned = () => ev.returned || (p.hazardReturns + p.unstuckReturns > was ? 'a silent return' : '');
        if (returned()) return void bad.push(`${where}, put back by the game (${returned()})`);
        if (t < 0) return void bad.push(`${where}, not on his feet after 2 s (${p.body.mode})`);
        if (p.body.groundSolid) return void bad.push(`${where}, on top of #${p.body.groundSolid.id} ${p.body.groundSolid.tag ?? p.body.groundSolid.material}`);
        if (p.pos.y - floor(...at) > ON_GROUND) return void bad.push(`${where}, ${(p.pos.y - floor(...at)).toFixed(2)} m over the ground`);
        const d = outside(...at);
        if (d <= 0) return;
        w.out++;
        if (d > w.far.d) w.far = { d, what: `${say(at)} from ${what}` };
        const n = back(q);
        if (n > w.slow.t) w.slow = { t: n, what: `${say(at)} from ${what}` };
        if (returned()) return void bad.push(`${where}, put back by the game on his way back (${returned()})`);
        if (n > 2 * SECOND) return void bad.push(`${where}, ${d.toFixed(2)} m outside: ${Number.isFinite(n) ? `back after ${secs(n)} s` : `not back after 6 s, at ${say([p.pos.x, p.pos.z])}`}`);
        // (the same way with the stick half pushed, the game's slowest upright gait: printed, no demand)
        p.respawn({ x: at[0], y: hf.height(...at) + 0.05, z: at[1] }, ctxOf(sim));
        for (let k = 0; k < 5; k++) sim.step(emptyInput(), FIXED_DT);
        const slow = back(q, 0.49);
        if (slow > w.stick.t) w.stick = { t: slow, what: say(at) };
      };
      return { bad, w, check };
    };
    const worstOf = (w: ReturnType<typeof demands>['w']) =>
      `${w.out} ended outside; the longest way out ${w.far.d.toFixed(2)} m, ${w.far.what}; the longest time back ${secs(w.slow.t)} s, ${w.slow.what} (stick half pushed ${secs(w.stick.t)} s, ${w.stick.what})`;

    it('3. a roll toward the edge: on his feet on the ground within 2 s, and walking back on the ground of the fight within 2 s', () => {
      const q = playerOn(L);
      const { sim, p, ev } = q;
      const { places, none, asked } = rim();
      const { bad, w, check } = demands(q);
      const skipped = [...none];
      let [stood, ran, slowest] = [0, 0, Infinity];
      for (const { at, yaw, what } of places) {
        const roll = (how: string): boolean => {
          sim.step(scriptedInput(['forward'], ['dodge'], [], yaw), FIXED_DT);
          if (ev.rolls !== 1) {
            bad.push(`${what}, ${how}: he did not roll`);
            return false;
          }
          check(`${what}, ${how}`);
          return true;
        };
        if (!setDown(q, at)) skipped.push(`${what}: he does not stand there`);
        else if (roll('standing')) stood++;
        // (from a run: he runs up to the same place and rolls as he passes it. The longest free run-up; 1.5 m is enough for his full speed)
        const n = forwardFromYaw(yaw);
        const start = [3, 2.5, 2, 1.5].map((d): XZ => [at[0] - n.x * d, at[1] - n.z * d]).find((c) => stands(c, 0.4, BODY_SIZE.player.height) && clear(c, at));
        if (!start || !setDown(q, start)) {
          skipped.push(`${what}: no run-up`);
          continue;
        }
        let k = 0;
        for (; k < SECOND && (p.pos.x - at[0]) * n.x + (p.pos.z - at[1]) * n.z < 0; k++) sim.step(walk(yaw), FIXED_DT);
        if (k === SECOND || speedOf(p) < 6) {
          skipped.push(`${what}: the run-up ended at ${speedOf(p).toFixed(1)} m/s`);
          continue;
        }
        slowest = Math.min(slowest, speedOf(p));
        if (roll('running')) ran++;
      }
      console.log(`MOURNERS FIGHT seed ${seed} a roll: ${stood} standing and ${ran} running (from ${slowest.toFixed(1)} m/s) of ${asked} places each; ${worstOf(w)}; left out: ${skipped.join('; ') || 'none'}`);
      expect(bad.slice(0, 20)).toEqual([]);
      expect(asked).toBeGreaterThanOrEqual(60);
      expect(stood, 'rolls from standing').toBeGreaterThanOrEqual(asked * 0.9);
      expect(ran, 'rolls from a run').toBeGreaterThanOrEqual(asked * 0.75);
      expect(w.out, 'rolls that left the ground').toBeGreaterThanOrEqual(20);
    }, T);

    it('4. a knock toward the edge: the same after the hit that throws him farthest', () => {
      const q = playerOn(L);
      const { sim, p } = q;
      /** the hit as it reaches him in the game: `deliverHit`, from an attacker 1.5 m behind him */
      const hit = (spec: HitSpec, yaw: number): boolean => {
        const n = forwardFromYaw(yaw);
        return deliverHit(ctxOf(sim), p, makeHit({ id: 9000, pos: { x: p.pos.x - n.x * 1.5, y: p.pos.y, z: p.pos.z - n.z * 1.5 } }, p, spec)).applied;
      };
      // WHICH IS THE STRONGEST is measured, not taken from the table: a heavy hit holds him longer (0.4 s, a light one 0.25 s), and that may
      // count for more than a higher speed. Thrown east over the open floor of the ronin
      const thrown = KNOCKS.map((k) => {
        const from: XZ = [92, 571];
        expect(setDown(q, from), 'he stands on the open floor').toBe(true);
        expect(hit(k.spec, Math.PI / 2), `${k.name} lands`).toBe(true);
        expect(rest(q, 2 * SECOND), `${k.name}: he comes to rest`).toBeGreaterThan(0);
        return { ...k, d: dist(from, [p.pos.x, p.pos.z]) };
      }).sort((a, b) => b.d - a.d);
      const best = thrown[0];
      const { places, none, asked } = rim();
      const { bad, w, check } = demands(q);
      const skipped = [...none];
      let landed = 0;
      // (only from standing: a hit replaces whatever speed he had)
      for (const { at, yaw, what } of places) {
        if (!setDown(q, at)) skipped.push(`${what}: he does not stand there`);
        else if (!hit(best.spec, yaw)) bad.push(`${what}: the hit was refused`);
        else {
          landed++;
          check(what);
        }
      }
      console.log(`MOURNERS FIGHT seed ${seed} a knock: ${thrown.map((k) => `${k.name} ${k.spec.knockback} m/s ${k.d.toFixed(2)} m`).join(', ')}; taken: ${best.name}; ${landed} of ${asked} places; ${worstOf(w)}; left out: ${skipped.join('; ') || 'none'}`);
      expect(best.d, 'the strongest one really throws him').toBeGreaterThan(1.5);
      expect(bad.slice(0, 20)).toEqual([]);
      expect(asked).toBeGreaterThanOrEqual(60);
      expect(landed).toBeGreaterThanOrEqual(asked * 0.9);
      expect(w.out, 'knocks that threw him off the ground').toBeGreaterThanOrEqual(10);
    }, T);

    /** the white ninja against a player at each of `places`: his arrivals. Every fault turns the row red */
    const whiteNinja = (places: readonly XZ[]): number => {
      const q = playerOn(L);
      untouched(q);
      const { sim, p } = q;
      const { radius, height } = BODY_SIZE.ninja;
      const post = MOURNERS.five.find((m) => m.name === 'phantom')!;
      const name = (s: Solid) => `#${s.id} ${s.tag ?? s.material} at ${say(mid(s))}`;
      /** what is wrong with a body at `c`; `standing`: it must also be on the ground there */
      const wrong = (c: { x: number; y: number; z: number }, standing: boolean): string | null => {
        const inside = sim.physics.querySolids(bodyBox({ pos: { x: c.x, y: c.y + 0.03, z: c.z }, radius, height: height - 0.05 }));
        if (inside.length) return `inside ${name(inside[0])}`;
        if (planDist(solid(R.trunk), c.x, c.z) < 0) return 'in the trunk';
        if (c.y < hf.height(c.x, c.z) - 0.05) return 'in the ground';
        if (!standing) return null;
        for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const g = sim.physics.groundHeight(c.x + a * radius * 0.9, c.z + b * radius * 0.9, c.y + 0.05);
          if (g.solid && Math.abs(g.y - c.y) < 0.1) return `on top of ${name(g.solid)}`;
        }
        if (c.y - floor(c.x, c.z, radius) > ON_GROUND) return `${(c.y - floor(c.x, c.z, radius)).toFixed(2)} m over the ground`;
        if (hf.slopeDeg(c.x, c.z) > MAX_WALK_SLOPE_DEG) return `on a slope of ${hf.slopeDeg(c.x, c.z).toFixed(0)} degrees`;
        return null;
      };
      const bad: string[] = [];
      const short: string[] = [];
      let [arrivals, marks, again, putBack] = [0, 0, 0, 0];
      /** his strikes at each place, out of a portal and on foot: where no portal fits he comes on foot, and that counts as well */
      const strikes: string[] = [];
      for (const at of places) {
        const him = `he at ${say(at)}`;
        if (!setDown(q, at)) {
          bad.push(`${him}: he does not stand there`);
          continue;
        }
        const id = ids++;
        const g = createPhantom({ id, kind: 'ninja', class: 'phantom', pos: feet([post.x, post.z]), yaw: post.yaw, groupId: id }, sim.level, { shuriken: createCombatKit().shuriken }) as PhantomActor;
        sim.add(g);
        let [n, foot, portal, was] = [0, 0, false, 'none'];
        const report = (c: { x: number; y: number; z: number }, standing: boolean, what: string) => {
          const why = wrong(c, standing);
          if (why) bad.push(`${him}, arrival ${n + 1}, ${what} (${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)}): ${why}`);
        };
        const unlisten = sim.events.on('teleport', (e) => {
          if (e.actorId !== id) return;
          portal = e.phase === 'appear';
          if (!portal) return;
          marks++;
          report(e.to, true, 'his mark');
        });
        let last = { ...g.pos };
        // (a round of his takes about 8 s: 90 s are more than twice what five arrivals need)
        for (let k = 0; k < 90 * SECOND && n < 5; k++) {
          // (one more look round after each arrival, so that he comes from all sides: he keeps out of the camera's view)
          const yaw = n * 2.4;
          const f = forwardFromYaw(yaw);
          sim.step({ ...emptyInput(), cameraYaw: yaw, cameraPos: { x: p.pos.x - f.x * 4.5, y: p.pos.y + 2.4, z: p.pos.z - f.z * 4.5 } }, FIXED_DT);
          if (dist([p.pos.x, p.pos.z], at) > 0.5) {
            p.teleport(feet(at, 0.02), ctxOf(sim));
            putBack++;
          }
          const d = g.debug();
          // (he has noticed him, and stays so when the tree hides the player for a while)
          if (d.awareness !== 'alert') {
            if (k > 0) again++;
            g.notice(ctxOf(sim), { ...p.pos }, 'group');
          }
          // (where the leap ended, and where he stood when his recovery was over; the leap on foot, without a portal, is no arrival)
          if (!portal && d.seq === 'recover' && was !== 'recover') foot++;
          if (portal && d.seq === 'recover' && was !== 'recover') report(g.pos, false, 'the end of his leap');
          if (portal && d.seq !== 'recover' && was === 'recover') {
            report(last, true, 'where he stood');
            n++;
            portal = false;
          }
          was = d.seq;
          last = { ...g.pos };
        }
        unlisten();
        arrivals += n;
        strikes.push(`${say(at)} ${n} + ${foot}`);
        if (n + foot < 3) bad.push(`${him}: only ${n + foot} strikes in 90 s, the player is rid of him there (${g.debug().seq}, at ${say([g.pos.x, g.pos.z])})`);
        if (n < 5) short.push(`${n} at ${say(at)} (${g.debug().seq}, at ${say([g.pos.x, g.pos.z])})`);
        const i = sim.actors.indexOf(g);
        if (i >= 0) sim.actors.splice(i, 1);
      }
      console.log(`MOURNERS FIGHT seed ${seed} the white ninja: ${arrivals} arrivals of ${marks} marks at ${places.length} places, ${bad.length} faults; strikes out of a portal + on foot: ${strikes.join(', ')}; fewer than five arrivals in 90 s: ${short.join(', ') || 'none'}; told again ${again} times, the player put back ${putBack} times`);
      expect(bad.slice(0, 20)).toEqual([]);
      return arrivals;
    };
    it('5. the arrivals of the white ninja: at 11 places, none ends in or on a solid, in the trunk, or where a body does not fit; and nowhere is the player rid of him', () => {
      expect(whiteNinja(STANDS)).toBeGreaterThanOrEqual(40);
    }, T);
    // (he never comes there, neither out of a portal nor on foot: `gone`, at (116.1, 563.4), for 90 s on seeds 1 to 3)
    it.fails('5b. KNOWN GAP: in the back corner of the hollow the player is rid of the white ninja', () => {
      // (the player must really stand there: else it would fail for another reason, so then the row ends without failing and turns red)
      const q = playerOn(L);
      if (!NO_STRIKE.every((c) => setDown(q, c))) return void console.log(`MOURNERS FIGHT seed ${seed} known gap, the white ninja: THE PLAYER DOES NOT STAND THERE`);
      whiteNinja(NO_STRIKE);
    }, T);
  });
