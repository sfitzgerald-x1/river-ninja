// THE STREAM BRIDGE (./streamDeck.ts; the user: "I would rather the bridge keep with the path", then "a cobblestone bridge with
// railing", the red lacquered timber): its railings are solid, and must be neither a trap nor a shortcut (the captain, 7f6e4fb2).
// Seeds 1-3; 1-12 in the long form.
//  - the build: the railings add their posts and move nothing; everything else in the level — the stepping stones, the gates' wood, the
//    camp's woods built after it — is as with the old straight deck, ids and all;
//  - THE STONE HE STANDS ON IS THE STONE HE SEES: over the whole lane, sills included, within 3 cm of the drawn surface (Sol on #528);
//  - the walk: 2.8 m clear between the rails, open at both ends; walked, run and sprinted both ways without leaving the ground;
//  - the real player along, into, over and round the rails: without a jump he never goes over, never stops, keeps the speed his
//    heading leaves him; he stands on no rail; nothing holds him at an end or from the stream;
//  - blades cross and fight on it as without railings; no sight line at chest height over it changes.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { setupReal } from '../../mechanics/enemies/testkit';
import { createPlayer } from '../../mechanics/player';
import { MOVE } from '../../mechanics/shared/tuning';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { longForm } from './mode';
import { STREAM_DECK, STREAM_DECK_ON, STREAM_RAIL, STREAM_SILL } from './streamDeck';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
const make = (seed: number, on: boolean, rails: boolean): Level => {
  STREAM_DECK_ON.on = on;
  STREAM_DECK_ON.rails = rails;
  try {
    return buildJourney(seed);
  } finally {
    STREAM_DECK_ON.on = STREAM_DECK_ON.rails = true;
  }
};
const bare = (ss: readonly Solid[]) => ss.map((s) => JSON.stringify({ ...s, id: 0 }));
/** THE IDS ROUND THE BLOCK OF PIECES THE BRIDGE PUT IN. `was`: the level without the block; `start`: the first id it must have, known from OUTSIDE it, never
 *  read off the pieces themselves (Sol on #592: worked out from the posts, a post and the solid after it could swap ids unseen). The block's `n` ids follow
 *  each other without a gap; every solid before it is as it was, every one after it (woods, the palace, whatever comes next) is moved on by all of `n` */
const expectBlock = (was: readonly Solid[], now: readonly Solid[], own: (s: Solid) => boolean, start: number, n: number): void => {
  const inBlock = (s: Solid) => own(s) && s.id >= start;
  expect(now.filter(inBlock).map((s) => s.id), "the block's ids").toEqual(Array.from({ length: n }, (_, k) => start + k));
  const [rest, old] = [now.filter((s) => !own(s)), was.filter((s) => !own(s))];
  expect(rest.length, 'as many other solids').toBe(old.length);
  old.forEach((s, k) => expect(rest[k], `solid #${s.id} ${s.tag ?? ''}`).toStrictEqual(s.id < start ? s : { ...s, id: s.id + n }));
};
/** the same solids, two of them with each other's id */
const swapped = (ss: readonly Solid[], a: number, b: number): Solid[] => ss.map((s) => (s.id === a ? { ...s, id: b } : s.id === b ? { ...s, id: a } : s));
const isRail = (s: Solid) => s.tag === 'bridge-rail';
/** the deck's own pieces, by leg, tag and place (the fork's footbridge further north is tagged `bridge` too) */
const isBridge = (s: Solid) => s.leg === 3 && /^bridge/.test(s.tag ?? '') && s.box.max.z > 320 && s.box.min.z < 360;

for (const seed of SEEDS)
  describe(`the stream bridge, seed ${seed}`, () => {
    let on: Level;
    let plain: Level;
    let D: { cx: number; cz: number; yaw: number; length: number; width: number; tops: [number, number]; top: number };
    let rails: Solid[];
    let f = { x: 0, z: 1 };
    const P = (u: number, v: number) => ({ x: D.cx + f.x * u + f.z * v, z: D.cz + f.z * u - f.x * v });
    const uv = (p: { x: number; z: number }) => ({ u: (p.x - D.cx) * f.x + (p.z - D.cz) * f.z, v: (p.x - D.cx) * f.z - (p.z - D.cz) * f.x });
    const topAt = (u: number) => D.tops[0] + (D.tops[1] - D.tops[0]) * Math.max(0, Math.min(1, u / D.length + 0.5));
    beforeAll(() => {
      on = make(seed, true, true);
      plain = make(seed, true, false);
      // (from the leg's own record: the stretch gives the level a new terrain, and the build's side table is keyed by the old one)
      const br = JOURNEY_PARTS.get(on)!.legs.find((l) => l.leg === 3)!.checks.bridges.find((b) => b.name === 'stream-bridge')!.oriented!;
      D = { ...br, tops: br.tops!, top: br.tops![0] };
      f = { x: Math.sin(D.yaw), z: Math.cos(D.yaw) };
      rails = on.solids.filter((s) => s.tag === 'bridge-rail');
    }, T);

    it('the railings add their posts and move nothing; every other solid and plant is as with the old deck, ids and all', () => {
      expect(plain.solids.filter(isRail)).toEqual([]);
      expect(rails.length).toBeGreaterThan(40);
      // (the posts come straight after the last piece of the deck and its sills)
      const post = 1 + Math.max(...plain.solids.filter(isBridge).map((s) => s.id)), n = rails.length;
      expectBlock(plain.solids, on.solids, isRail, post, n);
      // THE CONTROL (Sol's case): the last post and the first solid after the block swap ids; and one later solid a number too far
      const next = on.solids.find((s) => s.id === post + n)!;
      expect(isBridge(next), 'something else is built after the posts').toBe(false);
      expect(() => expectBlock(plain.solids, swapped(on.solids, post + n - 1, post + n), isRail, post, n)).toThrow(/the block's ids/);
      const last = Math.max(...on.solids.map((s) => s.id));
      expect(() => expectBlock(plain.solids, swapped(on.solids, last, last + 1), isRail, post, n)).toThrow(/solid #/);
      for (const k of Object.keys(plain) as (keyof Level)[]) if (k !== 'solids') expect(on[k], `Level.${k}`).toEqual(plain[k]);
      const old = make(seed, false, false);
      const pick = (L: Level, tag: string) => bare(L.solids.filter((s) => s.tag === tag && s.leg === 3));
      expect(pick(on, 'stepping-stone').length).toBeGreaterThan(0);
      // (the turned deck's own late pieces come straight after the planting before them: its end is on record in the OLD level, which has none of them)
      const late = (L: Level) => JOURNEY_PARTS.get(L)!.legs.flatMap((l) => l.late ?? []).map((q) => q.structures);
      const deck = late(on).findIndex((q) => q.solids.some((x) => x.tag === 'bridge-slice'));
      expect(deck).toBeGreaterThan(0);
      const from = late(old)[deck - 1].applied!.solids[1], m = late(on)[deck].solids.length;
      expectBlock(old.solids, on.solids, isBridge, from, m);
      expect(() => expectBlock(old.solids, swapped(on.solids, from + m - 1, from + m), isBridge, from, m)).toThrow(/the block's ids/);
      // (its plants: the same, but for undergrowth cleared under the turned deck's own footprint, a little wider at two corners)
      const mine = new Set(on.decor.map((d) => d.id));
      const kept = old.decor.filter((d) => mine.has(d.id));
      expect(on.decor.length, 'none added').toBe(kept.length);
      for (let k = 0; k < kept.length; k++) expect(on.decor[k], `decor #${kept[k].id}`).toStrictEqual(kept[k]);
      for (const d of old.decor) if (!mine.has(d.id)) expect(Math.hypot(d.pos.x - D.cx, d.pos.z - D.cz), `${d.kind} #${d.id} gone`).toBeLessThan(8);
      expect(on.decor.filter((d) => d.tag === 'gates-wood').length).toBe(old.decor.filter((d) => d.tag === 'gates-wood').length);
    }, T);

    it('outside the 2.8 m walk, 0.933 m over the deck, open ends, one unbroken row a side; no slot beside them that holds a body', () => {
      expect(rails.length).toBeGreaterThan(40);
      for (const s of rails) {
        const c = uv({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
        expect(Math.abs(c.v) - STREAM_RAIL.r).toBeGreaterThan(STREAM_DECK.width / 2);
        expect(Math.abs(c.u) + STREAM_RAIL.r).toBeLessThan(D.length / 2);
        expect(s.box.max.y - topAt(c.u)).toBeCloseTo(STREAM_RAIL.top, 2);
        expect([s.shape, s.slideTop, s.climbable ?? false]).toEqual(['cylinder', true, false]);
      }
      for (const side of [-1, 1]) {
        const us = rails.map((s) => uv({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 })).filter((q) => Math.sign(q.v) === side).map((q) => q.u).sort((a, b) => a - b);
        for (let i = 1; i < us.length; i++) expect(us[i] - us[i - 1]).toBeLessThanOrEqual(2 * STREAM_RAIL.r + 0.01);
      }
      const slots: string[] = [];
      for (const s of rails)
        for (const o of on.solids) {
          if (/^bridge/.test(o.tag ?? '')) continue;
          const g = Math.hypot(Math.max(s.box.min.x - o.box.max.x, o.box.min.x - s.box.max.x, 0), Math.max(s.box.min.z - o.box.max.z, o.box.min.z - s.box.max.z, 0));
          if (g < 1.4 && Math.min(s.box.max.y, o.box.max.y) - Math.max(s.box.min.y, o.box.min.y) > 0.35) slots.push(`#${o.id} ${o.tag} ${g.toFixed(2)} m`);
        }
      expect([...new Set(slots)]).toEqual([]);
    });

    type Act = 'none' | 'dodge' | 'jump' | 'double';
    const speedOf = { walk: 0, run: MOVE.runSpeed, sprint: MOVE.sprintSpeed } as const;
    const go = (L: Level, u0: number, v0: number, yaw: number, gait: keyof typeof speedOf, act: Act, ticks: number) => {
      const sim = new Sim(L);
      const s0 = P(u0, v0);
      const b = createPlayer({ spawn: { ...s0, y: sim.physics.groundHeight(s0.x, s0.z).y + 0.03 }, yaw });
      sim.add(b);
      const r = { over: false, stood: new Set<string>(), onRail: 0, halt: 0, air: 0, share: Infinity, touched: 0, dip: 0, at: '', sum: 0, u: u0, end: '' };
      const along = Math.abs(Math.cos(yaw - D.yaw));
      let still = 0;
      let dip = 0;
      let touch = 0;
      for (let k = 0; k < ticks; k++) {
        const i = emptyInput();
        i.move = { x: 0, y: gait === 'walk' ? 0.45 : 1 };
        i.cameraYaw = yaw;
        i.down.forward = true;
        if (gait === 'sprint') i.down.sprint = true;
        if (act === 'dodge' && k === 14) i.pressed.dodge = true;
        if ((act === 'jump' || act === 'double') && k === 14) i.pressed.jump = true;
        if ((act === 'jump' || act === 'double') && k >= 14 && k < 26) i.down.jump = true;
        if (act === 'double' && k === 28) i.pressed.jump = true;
        sim.step(i, FIXED_DT);
        const { u, v } = uv(b.pos);
        const sp = Math.hypot(b.vel.x, b.vel.z);
        r.u = u;
        r.end = `u ${u.toFixed(1)} v ${v.toFixed(2)} ${(b.pos.y - topAt(u)).toFixed(2)} ${b.motor.mode}`;
        r.halt = Math.max(r.halt, (still = sp < 0.2 ? still + 1 : 0));
        if (k > 3 && !b.motor.grounded) r.air++;
        if (Math.abs(v) > STREAM_RAIL.v && Math.abs(u) < STREAM_RAIL.u) r.over = true;
        const g = b.body.groundSolid;
        if (b.motor.grounded && g) (r.stood.add(g.tag ?? g.material), g.tag === 'bridge-rail' && r.onRail++);
        // held against the rail for a fifth of a second: his speed along the bridge, of what this heading leaves him
        touch = b.motor.grounded && Math.abs(v) > 0.95 && Math.abs(v) < 1.3 && Math.abs(u) < 3.7 ? touch + 1 : 0;
        if (touch > 12 && speedOf[gait] && act === 'none') {
          const sh = Math.abs(b.vel.x * f.x + b.vel.z * f.z) / (speedOf[gait] * along);
          r.touched++;
          r.sum += sh;
          if (sh < r.share) (r.share = sh), (r.at = `u ${u.toFixed(1)}`);
          r.dip = Math.max(r.dip, (dip = sh < 0.75 ? dip + 1 : 0));
        }
        if (Math.abs(u0) < 4 && Math.abs(u) > 4.05) break;
      }
      return r;
    };

    it('the stone he stands on is the stone he sees: within 3 cm of the drawn deck and sills, over the whole lane', () => {
      const ph = new PhysicsWorld(on);
      let worst = 0;
      let at = '';
      let sill = 0;
      const [hl, run, drop] = [D.length / 2, STREAM_SILL.run, STREAM_SILL.drop];
      // (World Art's surface: the boards level, then a straight fall along the bridge; the ground itself where it stands higher)
      for (let u = -hl - run + 0.08; u <= hl + run - 0.08; u += 0.04)
        for (let v = -1.25; v <= 1.2501; v += 0.05) {
          const q = P(u, v);
          const drawn = Math.max(D.top - drop * Math.max(0, (Math.abs(u) - hl) / run), ph.terrainHeight(q.x, q.z));
          const off = Math.abs(ph.groundHeight(q.x, q.z).y - drawn);
          if (Math.abs(u) > hl && drawn > ph.terrainHeight(q.x, q.z)) sill++;
          if (off > worst) (worst = off), (at = `u ${u.toFixed(2)} v ${v.toFixed(2)}`);
        }
      const n = on.solids.filter((q) => q.tag === STREAM_SILL.tag).length;
      console.log(`STREAM STONE seed ${seed}: walked and drawn at most ${(worst * 100).toFixed(1)} cm apart (${at}), ${sill} samples on open sill; ${n} sill pieces`);
      expect(sill).toBeGreaterThan(40); // (0.13 m² of it lies open on seeds 1–3: the banks cover the rest)
      expect(worst).toBeLessThanOrEqual(0.03);
    }, T);

    it('the deck is level; the higher bank comes up through its end as a slope he walks, and no step is left at either end', () => {
      expect(new Set(on.solids.filter((s) => s.tag === 'bridge-slice' || (s.tag === 'bridge' && Math.abs(s.box.max.y - D.top) < 1e-6 && Math.abs((s.box.min.x + s.box.max.x) / 2 - D.cx) < 3)).map((s) => s.box.max.y)).size).toBe(1);
      const ph = new PhysicsWorld(on);
      let step = 0;
      let slope = 0;
      const edges: string[] = [];
      for (const v of [-1.2, -0.6, 0, 0.6, 1.2]) {
        let prev = NaN;
        let was = '';
        for (let u = -5.25; u <= 5.25; u += 0.05) {
          const g = ph.groundHeight(P(u, v).x, P(u, v).z);
          const y = g.y;
          if (!Number.isNaN(prev)) (step = Math.max(step, Math.abs(y - prev)));
          if (Math.abs(y - prev) > 0.04) edges.push(`u ${u.toFixed(2)} v ${v}: ${(prev - D.top).toFixed(3)} (${was}) → ${(y - D.top).toFixed(3)} (${g.solid?.tag ?? 'ground'})`);
          prev = y;
          was = g.solid?.tag ?? 'ground';
        }
        for (let u = 2.5; u <= 5; u += 0.25) slope = Math.max(slope, (ph.groundHeight(P(u + 0.5, v).x, P(u + 0.5, v).z).y - ph.groundHeight(P(u, v).x, P(u, v).z).y) / 0.5);
      }
      console.log(`STREAM DECK seed ${seed}: level at ${D.top}; the greatest change of height in 5 cm along the way ${(step * 100).toFixed(1)} cm; the far bank at most ${((Math.atan(slope) * 180) / Math.PI).toFixed(0)}°`);
      if (edges.length) console.log(`STREAM DECK seed ${seed} edges over 4 cm, heights from the deck's top: ${edges.join('; ')}`);
      expect(step).toBeLessThan(0.05);
      expect(slope).toBeLessThan(Math.tan((40 * Math.PI) / 180));
    });

    it('walked, run and sprinted down the middle, both ways, he never leaves the ground', () => {
      const bad: string[] = [];
      for (const way of [1, -1]) for (const gait of ['walk', 'run', 'sprint'] as const) for (const v of [-0.7, 0, 0.7]) {
        const r = go(on, -way * 5.5, v, way > 0 ? D.yaw : D.yaw + Math.PI, gait, 'none', gait === 'walk' ? 420 : 150);
        if (r.air || r.halt > 12 || way * r.u < 4) bad.push(`${gait} ${way > 0 ? 'north' : 'south'} v ${v}: ${r.air} ticks in the air, still ${r.halt}, ${r.end}`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('along and into the rails: over only by a jump, no halt, his speed kept, no rail stood on', () => {
      const bad: string[] = [];
      const stood = new Set<string>();
      let n = 0;
      const share = { run: Infinity, sprint: Infinity };
      const mean = { run: 1, sprint: 1 };
      let dip = 0;
      let touched = 0;
      for (const act of ['none', 'dodge', 'jump', 'double'] as const) for (const gait of ['run', 'sprint'] as const) for (const way of [1, -1]) for (const side of [1, -1]) for (const deg of [3, 8, 15, 30, 50, 75, 90]) for (const lag of [0, 1.2]) {
        const r = go(on, -way * (3.4 - lag), side * 0.6, (way > 0 ? D.yaw : D.yaw + Math.PI) + way * side * ((deg * Math.PI) / 180), gait, act, 200);
        n++;
        const label = `${act} ${gait} ${way > 0 ? 'N' : 'S'}${side > 0 ? 'E' : 'W'} ${deg}° from ${lag}: ${r.end}`;
        if (r.over && (act === 'none' || act === 'dodge')) bad.push(`OVER THE SIDE ${label}`);
        if (r.halt > 30 && deg < 60) bad.push(`HALTED ${r.halt} ${label}`);
        if (r.onRail) bad.push(`ON A RAIL ${r.onRail} ${label}`);
        if (r.touched && deg <= 50) {
          touched++;
          share[gait] = Math.min(share[gait], r.share);
          if (r.touched >= 10) mean[gait] = Math.min(mean[gait], r.sum / r.touched); // (an average of a brush of a tick or two says nothing)
          dip = Math.max(dip, r.dip);
        }
        r.stood.forEach((t) => stood.add(t));
      }
      console.log(`STREAM RAILS seed ${seed}: ${rails.length} posts; ${n} tries; along the rail he keeps ${share.run.toFixed(2)} of his heading's speed at least at a run, ${share.sprint.toFixed(2)} at a sprint, on the average of the worst try ${mean.run.toFixed(2)} / ${mean.sprint.toFixed(2)}; under 0.75 for ${dip} ticks at most (${touched} tries); stood on ${[...stood].join(', ')}`);
      expect(bad).toEqual([]);
      expect(touched).toBeGreaterThan(8);
      // (set by what he feels, against the same player along one plain straight wall, 2026-12-22: at 15° a sprint there drops to 0.78 for a
      // moment; past that he climbs it. At a run the rail never costs him a quarter; at a sprint it may for one tick, a sixtieth of a second)
      expect(share.run).toBeGreaterThan(0.75);
      expect(share.sprint).toBeGreaterThan(0.55);
      expect(dip).toBeLessThanOrEqual(1);
      // (the average: a sprint pressed into the plain wall at 15° settles at 0.78, and so it does here)
      expect(mean.run).toBeGreaterThan(0.85);
      expect(mean.sprint).toBeGreaterThan(0.75);
    }, T);

    it('nothing holds him at an open end, beside an end post, or from the stream', () => {
      const bad: string[] = [];
      for (const way of [1, -1]) for (const v of [-2.4, -2, -1.7, -1.5, -1.2, 1.2, 1.5, 1.7, 2, 2.4]) for (const deg of [-20, 0, 20]) for (const gait of ['run', 'sprint'] as const) {
        const r = go(on, -way * 6.5, v, (way > 0 ? D.yaw : D.yaw + Math.PI) + (deg * Math.PI) / 180, gait, 'none', 240);
        if (r.halt > 40) bad.push(`end ${way} v ${v} ${deg}° ${gait}: ${r.end}`);
      }
      for (const u of [-3, -1, 1, 3]) for (const side of [1, -1]) for (const deg of [0, 45, 135, 180]) {
        const r = go(on, u, side * 2.3, D.yaw + (deg * Math.PI) / 180, 'run', 'none', 240);
        if (r.halt > 60) bad.push(`stream u ${u} side ${side} ${deg}°: ${r.end}`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('no sight line at chest height over the bridge changes (an archer shoots over it as before)', () => {
      const a = new PhysicsWorld(on);
      const b = new PhysicsWorld(plain);
      const changed: string[] = [];
      for (const u of [-3.5, -1.75, 0, 1.75, 3.5]) for (const v of [-1, 0, 1]) for (let k = 0; k < 24; k++) for (const R of [6, 14, 26]) {
        const p = P(u, v);
        const to = { ...p, y: topAt(u) + 1.2 };
        const q = { x: p.x + Math.sin((k * Math.PI) / 12) * R, z: p.z + Math.cos((k * Math.PI) / 12) * R };
        const from = { ...q, y: Math.max(topAt(u), b.terrain.height(q.x, q.z)) + 1.4 };
        if (a.lineOfSight(from, to) !== b.lineOfSight(from, to)) changed.push(`(${u}, ${v}) from ${k * 15}° ${R} m`);
      }
      expect(changed).toEqual([]);
    });

    it('two blades cross it to him and fight him on it, as without railings', () => {
      const chase = (L: Level, stand: number) => {
        const from = [P(-11, -0.8), P(-11, 0.8)];
        const ph = new PhysicsWorld(L);
        const at = (q: { x: number; z: number }) => ({ ...q, y: ph.groundHeight(q.x, q.z).y });
        const w = setupReal(from.map((q, i) => ({ id: 9001 + i, kind: 'ninja' as const, groupId: 990, pos: at(q), yaw: D.yaw })), at(P(stand, 0)), L, D.yaw + Math.PI, { autoRespawn: false });
        w.run(0.1);
        for (const n of w.ninjas) n.notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.player.pos }, 'group');
        const t: number[] = [];
        let strikes = 0;
        for (let k = 0; k < 60 * 14; k++) {
          w.player.health.invuln = 5;
          w.step(emptyInput());
          w.ninjas.forEach((n, i) => { if (t[i] === undefined && Math.hypot(n.pos.x - w.player.pos.x, n.pos.z - w.player.pos.z) < 3) t[i] = k / 60; if (n.debug().action === 'windup') strikes++; });
        }
        return { t: [t[0] ?? 99, t[1] ?? 99], strikes };
      };
      for (const stand of [0, 7.5]) {
        const a = chase(on, stand);
        const b = chase(plain, stand);
        console.log(`STREAM RAILS seed ${seed}: blades to him at u ${stand}: ${a.t.map((q) => q.toFixed(1))} s with rails, ${b.t.map((q) => q.toFixed(1))} without; wind-up ticks ${a.strikes} / ${b.strikes}`);
        expect(Math.min(...a.t), 'the first blade reaches him').toBeLessThan(Math.min(...b.t) + 1.5);
        expect(a.strikes).toBeGreaterThan(0);
      }
    }, T);
  });
