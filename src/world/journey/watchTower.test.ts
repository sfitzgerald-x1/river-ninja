// THE WATCH (watchTower.ts), step 1: what it adds and changes, and THE REAL PLAYER on its stair, its floors, its edges and its fence
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Action, type Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { prepareNav } from '../../mechanics/enemies';
import { setupReal, spawn } from '../../mechanics/enemies/testkit';
import { createPlayer } from '../../mechanics/player';
import { phaseKit } from '../../mechanics/player/jumpkit';
import { inp } from '../../mechanics/player/testkit';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { NINJA } from '../../mechanics/shared/tuning';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { FAR_BANK_DENSE, FAR_BANK_ON, farBankTrail } from './farBank';
import { GATES_FORK_ON } from './gatesFork';
import { longForm } from './mode';
import { evenly } from './smoothWay';
import { WATCH, WATCH_DENSE, WATCH_ON, watchAt, watchBuilt, watchGaps, watchLandingGaps, watchPost, watchRing, watchStairTop, watchTreads } from './watchTower';

type XZ = readonly [number, number];
type Solid = Level['solids'][number];
const C = WATCH.c;
const F = WATCH.floor;
const R = BODY_SIZE.player.radius;
/** the stair's outer edge: beyond it he has left the tower */
const OUT = WATCH.rail.at + WATCH.rail.r;
/** where the two archers stand */
const LOW_POST = watchPost('lower');
const TOP_POST = watchPost('upper');
/** on the wall-walk he stands this far from C: free of the battlements at every heading (further out a corner of his square may meet them);
 *  and on the floor right beside the walk: clear of its inner edge at every heading */
const ON_WALK = TOP_POST.r;
const BESIDE = WATCH.walk.at - WATCH.walk.r - R * Math.SQRT2 - 0.05;
/** an archer's bow: over his feet, and in front of his middle (archer.ts) */
const BOW = { up: 1.35, out: 0.45 };
/** his bow as he aims at `to`: he turns, so it is in front of him on that side (not always out over the meadow) */
const bowAt = (post: { a: number; r: number }, feet: number, to: { x: number; z: number }): Vec3 => {
  const [x, z] = watchAt(post.a, post.r);
  const l = Math.hypot(to.x - x, to.z - z) || 1;
  return { x: x + (BOW.out * (to.x - x)) / l, y: feet + BOW.up, z: z + (BOW.out * (to.z - z)) / l };
};
/** the two stone lanterns of the path to the stair: at its bend, and at the foot */
const WAY_LAMPS: readonly XZ[] = [WATCH.way.bend, watchAt(WATCH.way.lamp.a, WATCH.way.lamp.r)];
const mid = (q: Solid): XZ => [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2];
/** a cap's shorter side (a round piece's diameter) */
const wide = (q: Solid) => Math.min(q.box.max.x - q.box.min.x, q.box.max.z - q.box.min.z);
const off = (p: { x: number; z: number }) => Math.hypot(p.x - C.x, p.z - C.z);
const yawTo = (p: { x: number; z: number }, [x, z]: XZ) => Math.atan2(x - p.x, z - p.z);
const isWatch = (q: { tag?: string }) => (q.tag ?? '').startsWith('watch-');
/** each piece without its id: the Watch changes how many the far bank plants, so later ids are others */
const text = (o: object) => JSON.stringify(Object.entries(o).filter(([k]) => k !== 'id').sort(([a], [b]) => (a < b ? -1 : 1)));
const missing = <Q extends object>(a: readonly Q[], b: readonly Q[]): Q[] => { const has = new Set(b.map(text)); return a.filter((q) => !has.has(text(q))); };
const count = (list: readonly (string | undefined)[]) => JSON.stringify(list.reduce<Record<string, number>>((m, t) => ({ ...m, [t ?? '-']: (m[t ?? '-'] ?? 0) + 1 }), {}));

for (const seed of longForm() ? [1, 2, 3] : [1])
  describe(`the Watch, seed ${seed}`, () => {
    const build = (on: boolean) => { WATCH_ON.on = on; try { return buildJourney(seed); } finally { WATCH_ON.on = true; } };
    const [on, without] = [build(true), build(false)];
    const world = new Sim(on).physics;
    const Y = world.terrainHeight(C.x, C.z);
    const own = on.solids.filter(isWatch);
    const caps = own.filter((q) => q.slideTop);
    const ground = (x: number, z: number) => world.groundHeight(x, z).y;

    /** a player standing at a spot, everything he may suffer counted */
    const stand = (p0: Vec3, yaw: number, combat?: Parameters<typeof createPlayer>[0]['combat']) => {
      const sim = new Sim(on);
      const p = createPlayer({ spawn: p0, yaw, autoRespawn: false, combat });
      sim.add(p);
      const seen = { back: 0, died: false };
      sim.events.on('playerReturned', () => { seen.back++; });
      sim.events.on('playerDied', () => { seen.died = true; });
      const step = (s: Parameters<typeof inp>[0] = {}) => sim.step(inp(s), FIXED_DT);
      for (let t = 0; t < 20; t++) step();
      const hearts = p.health.hp;
      return { sim, p, step, hurt: () => seen.died || seen.back > 0 || p.health.hp < hearts };
    };
    /** on a floor (0 the low one, 1 the top) at heading `a`, `r` m from the middle */
    /** (`lift`: on something that stands on it, so high) */
    const onFloor = (which: 0 | 1, a: number, r: number, yaw: number, lift = 0) => { const [x, z] = watchAt(a, r); return stand({ x, y: Y + (which ? F.top : F.low) + lift + 0.02, z }, yaw); };
    /** the pieces of the stair that hang free: its last treads, their outer wall and the end wall */
    const hanging = own.filter((q) => ['watch-step', 'watch-rail'].includes(q.tag!) && q.box.min.y > Y + F.low);
    const degrees = (q: Solid) => (Math.atan2(mid(q)[0] - C.x, mid(q)[1] - C.z) * 180) / Math.PI;
    const down = (sprint: boolean): Action[] => (sprint ? ['forward', 'sprint'] : ['forward']);

    // ---------------------------------------------------------------------------------------------- 1
    it('switched off, nothing of it is there; on, only trees, plants, the stones, the lost bend and the slow ground change', () => {
      expect(without.solids.filter(isWatch)).toEqual([]);
      expect((without.paths ?? []).filter((p) => p.id.startsWith('watch'))).toEqual([]);
      const boxes = (L: Level) => L.zones.filter((z) => z.tag === 'far-bank').map((z) => [z.box.min.x, z.box.min.z, z.box.max.x, z.box.max.z]);
      expect(boxes(without)).toEqual(FAR_BANK_DENSE.map((b) => [...b]));
      expect(boxes(on)).toEqual(WATCH_DENSE.map((b) => [...b]));

      const lost = missing(without.solids, on.solids);
      const gained = missing(on.solids, without.solids).filter((q) => !isWatch(q));
      console.log(`WATCH 1 seed ${seed}: adds ${own.length} solids ${count(own.map((q) => q.tag))}; else gone ${count(lost.map((q) => q.tag))}, new ${count(gained.map((q) => q.tag))}`);
      expect(own.length).toBeLessThanOrEqual(256);
      const stone = (q: Solid) => q.tag === 'stepping-stone';
      expect(lost.filter((q) => q.tag !== 'trunk' && !(stone(q) && Math.abs(mid(q)[1] - 296) < 0.01))).toEqual([]);
      expect(gained.filter((q) => q.tag !== 'trunk' && !(stone(q) && Math.abs(mid(q)[1] - WATCH.stones.z) < 1.3))).toEqual([]);

      const PLANTS = new Set(['pine', 'maple', 'blossom', 'bamboo', 'grass', 'reeds', 'rock']);
      const things = [missing(without.decor, on.decor), missing(on.decor, without.decor)].map((l) => l.filter((d) => !PLANTS.has(d.kind)));
      console.log(`WATCH 1 seed ${seed}: other decor gone ${count(things[0].map((d) => d.kind))}, new ${count(things[1].map((d) => d.kind))}`);
      // (the last pair of lanterns on the left path stands on its new line)
      expect(things[0].filter((d) => d.kind !== 'stoneLantern')).toEqual([]);
      expect(things[0].length).toBeLessThanOrEqual(2);
      expect(things[1].filter((d) => d.kind === 'lantern').length).toBe(WATCH.lamps.hung.length);
      expect(things[1].filter((d) => d.kind !== 'lantern' && d.kind !== 'stoneLantern')).toEqual([]);
      // (its own paths, and on the meadow and at the foot the two lanterns of the path to the stair)
      expect((on.paths ?? []).filter((p) => p.id.startsWith('watch')).map((p) => [p.id, p.leg, p.width, p.surface])).toEqual([['watch-side-path', 3, WATCH.side.width, 'earth'], ['watch-stair-path', 3, 1.5, 'earth']]);
      const inside = (d: { pos: Vec3 }) => [WATCH.field, WATCH.foot].some((b) => d.pos.x >= b.x0 && d.pos.x <= b.x1 && d.pos.z >= b.z0 && d.pos.z <= b.z1);
      const at2 = ([x, z]: XZ) => `${x.toFixed(2)} ${z.toFixed(2)}`;
      expect(things[1].filter((d) => d.kind === 'stoneLantern' && inside(d)).map((d) => at2([d.pos.x, d.pos.z])).sort()).toEqual(WAY_LAMPS.map(at2).sort());
      expect(missing(without.zones, on.zones).filter((z) => z.tag !== 'far-bank')).toEqual([]);
      expect(on.spawns.enemies).toEqual(without.spawns.enemies);
      expect(on.terrain).toEqual(without.terrain);
      // (what was built before the far bank keeps its id too)
      const first = JOURNEY_PARTS.get(on)!.legs.flatMap((l) => l.late ?? []).find((a) => a.structures.checks.farBank)!.structures.applied!.solids[0];
      const was = new Map(without.solids.filter((q) => q.id < first).map((q) => [q.id, q]));
      for (const q of on.solids) if (q.id < first) expect(q).toEqual(was.get(q.id));
    });

    // ---------------------------------------------------------------------------------------------- 2
    it('the pieces: caps nobody stands on are narrow, floors and treads are footing, no tread is a high step', () => {
      const widest = Math.max(...caps.map(wide));
      expect(widest).toBeLessThanOrEqual(1.5);
      expect(own.filter((q) => q.climbable !== false || q.material !== 'stone' || (q.shape !== 'cylinder' && q.tag !== 'watch-fence'))).toEqual([]);
      const footing = own.filter((q) => ['watch-body', 'watch-floor', 'watch-walk', 'watch-step'].includes(q.tag!));
      expect(footing.filter((q) => q.slideTop)).toEqual([]);
      expect(own.filter((q) => !footing.includes(q) && !q.slideTop).map((q) => q.tag).filter((t) => t !== 'watch-pillar')).toEqual([]);
      // (the wall-walk: one level, and every sill and merlon behind it higher over it than he steps up, 0.4 m)
      const walk = own.filter((q) => q.tag === 'watch-walk');
      expect(new Set(walk.map((q) => q.box.max.y)).size).toBe(1);
      expect(walk[0].box.max.y - Y).toBeCloseTo(F.top + 0.25, 2);
      expect(Y + WATCH.battlement.gap - walk[0].box.max.y).toBeGreaterThanOrEqual(0.44);
      expect(own.some((q) => q.tag === 'watch-stand')).toBe(false);
      // (the footprint: nothing of the tower beyond 8.5 m)
      expect(Math.max(...own.filter((q) => q.tag !== 'watch-fence').map((q) => off({ x: mid(q)[0], z: mid(q)[1] }) + wide(q) / 2))).toBeLessThanOrEqual(8.5);
      const tops = [0, ...watchTreads().map((t) => t.top)];
      const rise = Math.max(...tops.slice(1).map((t, i) => t - tops[i]));
      // (and the level has them: each tread's pieces at its height; the stump has a number for each of its own)
      expect(own.filter((q) => q.tag === 'watch-stump').length).toBe(WATCH.stump.rise.length);
      for (const t of watchTreads())
        for (const r of WATCH.stair.at) {
          const [x, z] = watchAt(t.a, r);
          expect(own.filter((q) => q.tag === 'watch-step' && Math.hypot(mid(q)[0] - x, mid(q)[1] - z) < 0.002 && Math.abs(q.box.max.y - Y - t.top) < 0.002).length).toBe(1);
        }
      // (where the stair arrives: the room between the high pieces on either side)
      const high = caps.filter((q) => q.box.max.y > Y + F.top + 0.1 && off({ x: mid(q)[0], z: mid(q)[1] }) < F.r + 0.2);
      const side = (from: number, to: number) => high.filter((q) => { const a = (Math.atan2(mid(q)[0] - C.x, mid(q)[1] - C.z) * 180) / Math.PI; return (a + 360) % 360 > from && (a + 360) % 360 < to; });
      const door = Math.min(...side(80, 98).flatMap((p) => side(116, 130).map((q) => Math.hypot(mid(p)[0] - mid(q)[0], mid(p)[1] - mid(q)[1]) - wide(p) / 2 - wide(q) / 2)));
      const [fx, fz] = watchAt(watchTreads()[0].a, 5.8);
      console.log(`WATCH 2 seed ${seed}: ${caps.length} caps, the widest ${widest.toFixed(2)} m; the highest step ${rise.toFixed(3)} m; the first tread ${(Y + tops[1] - world.terrainHeight(fx, fz)).toFixed(2)} m over the ground; the way in on top ${door.toFixed(2)} m`);
      expect(rise).toBeLessThanOrEqual(0.27);
      expect(door).toBeGreaterThanOrEqual(1.2);
    });

    // ---------------------------------------------------------------------------------------------- 3
    // up: past the foot, round the stair, in through the wall's gap, to the middle of the top floor
    const round = watchRing(101, -257, 5.8, 0.8).map((a) => watchAt(a, 5.8));
    const up: XZ[] = [...round, watchAt(103.2, 4.4), watchAt(104.7, 3), [C.x, C.z]];
    const climb = (way: readonly XZ[], from: Vec3, sprint: boolean, rng: Rng, arrived: (p: Vec3) => boolean, each: (p: Vec3) => void = () => {}) => {
      const s = stand(from, yawTo(from, way[0]));
      let i = 0;
      for (let t = 0; t < 60 * 40 && !s.hurt(); t++) {
        if (arrived(s.p.pos)) return { ok: true, hurt: false, at: '' };
        while (i < way.length - 1 && Math.hypot(way[i][0] - s.p.pos.x, way[i][1] - s.p.pos.z) < 0.9) i++;
        s.step({ yaw: yawTo(s.p.pos, way[i]) + rng.range(-0.05, 0.05), down: down(sprint) });
        each(s.p.pos);
      }
      return { ok: false, hurt: s.hurt(), at: `(${s.p.pos.x.toFixed(1)}, Y+${(s.p.pos.y - Y).toFixed(1)}, ${s.p.pos.z.toFixed(1)}) before ${i} of ${way.length}` };
    };
    it('THE REAL PLAYER runs and sprints up the stair to the top and down again', () => {
      const bad: string[] = [];
      for (const sprint of [false, true])
        for (const dir of ['up', 'down'] as const) {
          const rng = new Rng(7);
          let done = 0;
          let hurt = 0;
          const where: string[] = [];
          for (let k = 0; k < 60; k++) {
            const [x, z] = dir === 'up' ? watchAt(rng.range(107, 113), rng.range(5.3, 6.3)) : [C.x + rng.range(-1.3, 1.3), C.z + rng.range(-1.3, 1.3)]; // (clear of the wall-walk)
            const r = dir === 'up'
              ? climb(up, { x, y: ground(x, z) + 0.02, z }, sprint, rng, (p) => p.y > Y + F.top - 0.1 && off(p) < 1.2)
              : climb([...up].reverse().slice(1), { x, y: Y + F.top + 0.02, z }, sprint, rng, (p) => Math.hypot(p.x - round[0][0], p.z - round[0][1]) < 1.4 && p.y < world.terrainHeight(p.x, p.z) + 0.6);
            if (r.ok) done++;
            else where.push(r.at);
            if (r.hurt) hurt++;
          }
          console.log(`WATCH 3 seed ${seed}: ${sprint ? 'sprinting' : 'running'} ${dir} ${done} of 60, hurt ${hurt}${where.length ? `; not there: ${where.slice(0, 3).join('; ')}` : ''}`);
          if (done < 58 || hurt) bad.push(`${sprint ? 'sprinting' : 'running'} ${dir}: ${done} of 60, hurt ${hurt}`);
        }
      expect(bad).toEqual([]);
    });

    /** a body pushed from (x, z) at height y along an axis: how far it gets (m) */
    const push = (x: number, y: number, z: number, dx: number, dz: number) => {
      const b = { pos: { x, y: y + 0.01, z }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: BODY_SIZE.player.height };
      let was = true;
      for (let t = 0; t < 60 * 6; t++) {
        Object.assign(b.vel, { x: dx * 2, y: -1, z: dz * 2 });
        was = world.moveAndCollide(b, FIXED_DT, { wasGrounded: was }).grounded;
      }
      return Math.abs((b.pos.x - x) * dx + (b.pos.z - z) * dz);
    };
    /** THE STAIR's CLEAR WIDTH at heading `a` (m): the widest stretch of the line out from C, looked at every 1 cm, on which a body's whole
     *  square stands free, its feet on the highest tread under it (the treads overlap, so the next one is often under him too), plus the
     *  body's own length along that line. Never too much: where the line runs askew to the square, a corner takes more than that length, so
     *  there it says up to 0.15 m less than there is from wall to wall. Along an axis and along a diagonal it is exact to 3 cm */
    const clearWidth = (a: number) => {
      const y = Y + watchStairTop(a);
      const [s, c] = [Math.abs(Math.sin((a * Math.PI) / 180)), Math.abs(Math.cos((a * Math.PI) / 180))];
      let best = 0;
      let run = 0;
      for (let k = 0; k <= 460; k++) {
        const [x, z] = watchAt(a, 3.6 + k * 0.01);
        const square = (y0: number, y1: number) => ({ min: { x: x - R, y: y0, z: z - R }, max: { x: x + R, y: y1, z: z + R } });
        const feet = Math.max(-Infinity, ...world.querySolids(square(y - 0.6, y + 0.6)).filter((q) => q.tag === 'watch-step' && q.box.max.y < y + 0.6).map((q) => q.box.max.y));
        run = Number.isFinite(feet) && world.isFree(square(feet + 0.01, feet + 0.01 + BODY_SIZE.player.height)) ? run + 1 : 0;
        best = Math.max(best, run);
      }
      return best ? (best - 1) * 0.01 + (2 * R) / Math.max(s, c) : 0;
    };
    it('a body has room: the stair at least 2.2 m clear, each floor at least 8 m', () => {
      const T = watchTreads();
      // (where the measure is exact: near an axis or a diagonal. Counted from the ground: treads 19, 26, 43 and 51;
      // and halfway from 1 to 2, 10 to 11, 19 to 20, 42 to 43, 51 to 52)
      const middles = [18, 25, 42, 50].map((i) => T[i].a);
      const between = [0, 9, 18, 41, 50].map((i) => (T[i].a + T[i + 1].a) / 2);
      const stair = [...middles, ...between].map(clearWidth);
      const floors = [F.low, F.top].flatMap((h) => [[1, 0], [0, 1]].map(([dx, dz]) => push(C.x, Y + h, C.z, dx, dz) + push(C.x, Y + h, C.z, -dx, -dz) + 2 * R));
      console.log(`WATCH 3 seed ${seed}: clear width of the stair ${[...middles, ...between].map((a, i) => `${stair[i].toFixed(2)} at ${a.toFixed(1)}°`).join(', ')} (the first ${middles.length} at a tread's middle, the others between two); of the floors ${floors.map((w) => w.toFixed(2)).join(', ')} m`);
      expect(Math.min(...stair)).toBeGreaterThanOrEqual(2.2);
      expect(Math.min(...floors)).toBeGreaterThanOrEqual(8);
    });

    it('footing everywhere between the two walls of the stair, and no step along it over 0.27 m', () => {
      const bad: string[] = [];
      let highest = 0;
      let spots = 0;
      // (from the closed wall's outer face to the outer wall's inner one, 5 cm off both: a spot ON a wall's face finds the wall)
      const [r0, r1] = [WATCH.wall.at + WATCH.wall.r + 0.05, WATCH.rail.at - WATCH.rail.r - 0.05];
      for (let k = 0; r0 + k * 0.1 < r1; k++) {
        const r = r0 + k * 0.1;
        let last: number | null = null;
        for (let a = WATCH.stair.one.from - 3; a >= WATCH.stair.two.to; a--) {
          // (from 3 degrees in: before that lies the first tread's rounded front, 0.22 m over the ground)
          spots++;
          const [x, z] = watchAt(a, r);
          // (looked for from 0.6 m over the stair here: over the next two treads, whose edges reach this far, under the walls' tops)
          const g = world.groundHeight(x, z, Y + watchStairTop(a) + 0.6);
          if (g.solid?.tag !== 'watch-step') bad.push(`${g.solid?.tag ?? 'the ground'} at ${a}°, ${r.toFixed(2)} m`);
          if (last !== null) highest = Math.max(highest, Math.abs(g.y - last));
          if (last !== null && Math.abs(g.y - last) > 0.27) bad.push(`a step of ${(g.y - last).toFixed(2)} m at ${a}°, ${r.toFixed(2)} m`);
          last = g.y;
        }
      }
      console.log(`WATCH 3 seed ${seed}: footing at ${spots} spots of the stair, ${bad.length} bad ${bad.slice(0, 4).join('; ')}; the highest step ${highest.toFixed(3)} m`);
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 4
    it('no roll or dash takes him off a floor, the wall-walk or the landing but by the stair or the way in', () => {
      const bad: string[] = [];
      let tries = 0;
      const starts: { which: 0 | 1; a: number; r: number; lift: number; landing?: boolean }[] = [
        ...([0, 1] as const).flatMap((which) => [[0, 0], [-50, which ? BESIDE : 2.6], [130, 2.6]].map(([a, r]) => ({ which, a, r, lift: 0 }))),
        ...[-42, LOW_POST.a, -78].map((a) => ({ which: 0 as const, a, r: 5.8, lift: 0, landing: true })),
        ...[-85, -67, TOP_POST.a, -33, -15].map((a) => ({ which: 1 as const, a, r: ON_WALK, lift: WATCH.walk.h })),
      ];
      for (const { which, a, r, lift, landing } of starts)
        for (const how of ['roll', 'sprint and roll', 'dash'] as const)
            for (let k = 0; k < 32; k++) {
              tries++;
              const yaw = (k * Math.PI) / 16;
              const s = onFloor(which, a, r, yaw, lift);
              const y = Y + (which ? F.top : F.low);
              // (a dash is an air dash: a hop, and the dash a step later, still lower than the lowest gap. With a full jump first he may
              // clear the edge, and is meant to: the next row)
              if (how === 'sprint and roll') for (let t = 0; t < 12; t++) s.step({ yaw, down: ['forward', 'sprint'] });
              if (how === 'dash') s.step({ yaw, down: ['forward'], pressed: ['jump'] });
              s.step({ yaw, down: ['forward'], pressed: ['dodge'] });
              let left = false;
              for (let t = 0; t < 90 && !left; t++) {
                s.step(t < 30 ? { yaw, down: ['forward'] } : {});
                const p = s.p.pos;
                if (landing) {
                  // (through or over the thin wall. Along the stair he may go where he likes: once beyond a flight's thick wall, he is off it)
                  const beyond = off(p) > WATCH.landingWall.at;
                  left = beyond && heading(p) > -89 && heading(p) < -31;
                  if (beyond) break;
                  continue;
                }
                const onStair = off(p) > F.r - 0.6 && off(p) < OUT && s.p.body.groundSolid?.tag === 'watch-step';
                // (or he goes out where the stair arrives: there the wall's pieces end under the floor)
                const h = ((Math.atan2(p.x - C.x, p.z - C.z) * 180) / Math.PI + 360) % 360;
                if (onStair || (which && h > WATCH.arrival.from - 4 && h < WATCH.arrival.to + 4 && off(p) > F.r)) break;
                left = off(p) > F.r + 0.1 || p.y < y - 0.3;
                // (off the edge of a tread for a step or two: the stair's own ground is under him)
                if (left && off(p) < OUT && world.groundHeight(p.x, p.z, p.y + 0.1).solid?.tag === 'watch-step' && p.y - world.groundHeight(p.x, p.z, p.y + 0.1).y < 1.2) left = false;
              }
              if (left || s.hurt()) bad.push(`${landing ? 'the landing' : lift ? 'the walk' : `floor ${which}`}, ${how} at ${((yaw * 180) / Math.PI).toFixed(0)}° from heading ${a}: at (${s.p.pos.x.toFixed(1)}, Y+${(s.p.pos.y - Y).toFixed(1)}, ${s.p.pos.z.toFixed(1)})`);
            }
      console.log(`WATCH 4 seed ${seed}: ${tries} rolls and dashes, ${bad.length} off a floor ${bad.slice(0, 4).join('; ')}`);
      expect(bad).toEqual([]);
    });

    // THE WALL-WALK behind the battlements
    const WALK_Y = Y + F.top + WATCH.walk.h;
    /** the tag of a solid that holds the point at heading `a`, `r` m from C, `h` over the top floor */
    const inside1 = (a: number, r: number, h: number, tags: readonly string[]) => {
      const [x, z] = watchAt(a, r);
      const y = Y + F.top + h;
      return world.querySolids({ min: { x: x - 1e-4, y: y - 1e-4, z: z - 1e-4 }, max: { x: x + 1e-4, y: y + 1e-4, z: z + 1e-4 } }).some((q) => tags.includes(q.tag!));
    };
    /** at 0.4 m over the floor: the battlements and the closed wall, and nothing of the walk; at 0.1 m: the walk */
    const walled = (a: number, r: number) => inside1(a, r, 0.4, ['watch-parapet', 'watch-wall', 'watch-stump']);
    const walkAt = (a: number, r: number) => inside1(a, r, 0.1, ['watch-walk']);
    it('THE WALL-WALK: one level without a hole, at least 1.5 m deep, no slot at its ends; and the level floor that is left', () => {
      const W = WATCH.walk;
      const face = WATCH.wall.at - WATCH.wall.r;
      const bad: string[] = [];
      // ONE HEIGHT, NO HOLE: every 0.1 m along and across, from 2.55 m out to the battlements' inner face; a point, and a body put down there
      let points = 0;
      let bodies = 0;
      for (let r = 2.55; r <= face + 1e-6; r += 0.1) {
        const n = Math.ceil((84 * Math.PI * r) / 180 / 0.1);
        for (let i = 0; i <= n; i++) {
          const a = -92 + (84 * i) / n;
          const [x, z] = watchAt(a, r);
          const at = `${a.toFixed(1)}°, ${r.toFixed(2)} m`;
          points++;
          const g = world.groundHeight(x, z, WALK_Y + 0.1);
          if (g.solid?.tag !== 'watch-walk' || Math.abs(g.y - WALK_Y) > 0.002) bad.push(`${g.solid?.tag ?? 'the ground'} at ${at}, ${(g.y - WALK_Y).toFixed(3)} m`);
          // (where his square is free of the battlements)
          if (!world.isFree({ min: { x: x - R, y: WALK_Y + 0.01, z: z - R }, max: { x: x + R, y: WALK_Y + BODY_SIZE.ninja.height, z: z + R } })) continue;
          bodies++;
          const b = { pos: { x, y: WALK_Y + 0.05, z }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: BODY_SIZE.ninja.height };
          let c = world.moveAndCollide(b, FIXED_DT, {});
          for (let t = 0; t < 10; t++) { b.vel.y = -1; c = world.moveAndCollide(b, FIXED_DT, { wasGrounded: c.grounded }); }
          if (!c.grounded || c.groundSolid?.tag !== 'watch-walk' || Math.abs(b.pos.y - WALK_Y) > 0.005) bad.push(`a body on ${c.groundSolid?.tag ?? 'nothing'} at ${at}, ${(b.pos.y - WALK_Y).toFixed(3)} m`);
        }
      }
      // (out to the wall itself, whose round pieces leave joints behind the inner face: no crack there)
      for (let a = -92; a <= -8; a += 0.25) for (let r = 3; r < WATCH.wall.at && !walled(a, r); r += 0.01) if (!walkAt(a, r)) bad.push(`a crack at ${a}°, ${r.toFixed(2)} m`);
      // DEEP at every heading: from its inner edge to the first piece of the battlements; and THE FLOOR LEFT, from that edge back across C
      let depth = { d: Infinity, a: 0 };
      let floor = { d: Infinity, a: 0 };
      for (let a = -88; a <= -12; a++) {
        let edge = 2;
        while (edge < face && !walkAt(a, edge)) edge += 0.01;
        let r = edge;
        while (r < WATCH.wall.at && walkAt(a, r + 0.01) && !walled(a, r + 0.01)) r += 0.01;
        if (r - edge < depth.d) depth = { d: r - edge, a };
        let back = 0;
        while (back < F.r && !walled(a + 180, back + 0.01)) back += 0.01;
        if (edge + back < floor.d) floor = { d: edge + back, a };
      }
      // ITS ENDS: beyond the open side, how far along there is a strip of floor 0.1 to 0.7 m wide between the walk and the closed wall
      const slots = ([[-92, -1], [-8, 1]] as const).map(([from, way]) => {
        let along = 0;
        for (let k = 0; k <= 16; k += 0.05) {
          let [seen, strip] = [false, 0];
          for (let r = 2; r < WATCH.wall.at && !walled(from + way * k, r); r += 0.01) if (walkAt(from + way * k, r)) { seen = true; strip = 0; } else if (seen) strip += 0.01;
          if (seen && strip > 0.1 && strip < 0.7) along += (0.05 * Math.PI * face) / 180;
        }
        return along;
      });
      console.log(`WATCH 4 seed ${seed}: the wall-walk: ${own.filter((q) => q.tag === 'watch-walk').length} pieces, ${W.h} m over the floor; ${points} points and ${bodies} bodies on it, ${bad.length} bad ${bad.slice(0, 4).join('; ')}; the least depth ${depth.d.toFixed(2)} m at ${depth.a}°; THE LEVEL FLOOR LEFT ${floor.d.toFixed(2)} m, on the line through C at ${floor.a}°; a slot beside its ends for ${slots.map((l) => l.toFixed(2)).join(' and ')} m`);
      expect(bad).toEqual([]);
      expect(bodies).toBeGreaterThan(300);
      expect(depth.d).toBeGreaterThanOrEqual(1.5);
      expect(floor.d).toBeGreaterThanOrEqual(6.5);
      expect(Math.max(...slots)).toBeLessThan(0.1);
      // (and the upper archer's post is on it, his square free)
      const [ux, uz] = watchAt(TOP_POST.a, TOP_POST.r);
      expect(Y + TOP_POST.y).toBeCloseTo(WALK_Y, 5);
      expect(world.querySolids({ min: { x: ux - R, y: WALK_Y + 0.01, z: uz - R }, max: { x: ux + R, y: WALK_Y + BODY_SIZE.ninja.height, z: uz + R } }).map((q) => q.tag)).toEqual([]);
    });

    /** out over the battlements, or off the top floor */
    const outOver = (p: Vec3) => off(p) > WATCH.wall.at || p.y < Y + F.top - 0.3;
    /** at rest on a battlement: on a slide-off top, or on anything higher than the walk */
    const onSill = (s: ReturnType<typeof stand>) => s.p.motor.grounded && (!!s.p.body.groundSolid?.slideTop || s.p.pos.y > WALK_Y + 0.05);
    const FROMS = [['the walk', ON_WALK, WATCH.walk.h], ['the floor', BESIDE, 0]] as const;
    it('forward held into the battlements for 5 s, walking and sprinting, straight and 35° to either side: never over them, never on a sill', () => {
      const bad: string[] = [];
      let tries = 0;
      let farthest = 0;
      let least = Infinity;
      for (let i = 0; i < 9; i++)
        for (const [from, r, lift] of FROMS)
          for (const how of ['walk', 'sprint'] as const)
            for (const turn of [-35, 0, 35]) {
              tries++;
              const a = -88 + 9.5 * i;
              const yaw = ((a + turn) * Math.PI) / 180;
              const s = onFloor(1, a, r, yaw, lift);
              const name = `${how} from ${from} at ${a}°, turned ${turn}°`;
              if (lift && s.p.body.groundSolid?.tag !== 'watch-walk') bad.push(`${name}: starts on ${s.p.body.groundSolid?.tag ?? 'nothing'}`);
              let reach = 0;
              let wrong = '';
              for (let t = 0; t < 300 && !wrong; t++) {
                s.step(how === 'walk' ? { yaw, move: { x: 0, y: 0.4 } } : { yaw, down: down(true) });
                reach = Math.max(reach, off(s.p.pos));
                wrong = outOver(s.p.pos) ? 'over it' : onSill(s) ? 'on a sill' : '';
              }
              farthest = Math.max(farthest, reach);
              least = Math.min(least, reach);
              if (wrong || s.hurt()) bad.push(`${name}: ${wrong || 'hurt'} at (${s.p.pos.x.toFixed(1)}, Y+${(s.p.pos.y - Y).toFixed(1)}, ${s.p.pos.z.toFixed(1)})`);
            }
      console.log(`WATCH 4 seed ${seed}: forward held for 5 s, ${tries} tries: he gets ${least.toFixed(2)} to ${farthest.toFixed(2)} m from C; ${bad.length} bad ${bad.slice(0, 4).join('; ')}`);
      expect(bad).toEqual([]);
      // (each of them met the wall: else this row shows nothing)
      expect(least).toBeGreaterThan(3.4);
    });

    it("rolls, dashes and a red's knock toward every gap and every merlon, from the walk and from the floor beside it: he never gets out", () => {
      const M = WATCH.battlement;
      const ring = watchRing(WATCH.wall.to - 360, WATCH.wall.from, WATCH.wall.at, M.every);
      const low: readonly number[] = M.gaps;
      const targets = [...watchGaps(), ...ring.filter((_, k) => k > 0 && k < ring.length - 1 && !low.includes(k))];
      const bad: string[] = [];
      const tries = { roll: 0, dash: 0, knock: 0 };
      let farthest = 0;
      let shortest = Infinity;
      for (const g of targets)
        for (const [from, r0, lift] of FROMS)
          for (const how of ['roll', 'dash', 'knock'] as const)
            for (const k of [-2, -1, 0, 1, 2]) {
              tries[how]++;
              // (for a knock on the walk's inner part: there he has 0.65 m or more to fly before the wall)
              const r = how === 'knock' && lift ? 2.9 : r0;
              const a = Math.max(-90, Math.min(-10, g + (lift ? 3 : 6) * k));
              const [x, z] = watchAt(a, r);
              const yaw = yawTo({ x, z }, watchAt(g, WATCH.wall.at)) + 0.06 * k;
              const s = onFloor(1, a, r, how === 'knock' ? yaw + Math.PI : yaw, lift);
              const name = `${how} from ${from} at ${a.toFixed(0)}° toward ${g.toFixed(0)}°`;
              if (lift && s.p.body.groundSolid?.tag !== 'watch-walk') bad.push(`${name}: starts on ${s.p.body.groundSolid?.tag ?? 'nothing'}`);
              const him = { ...s.p.pos };
              if (how === 'knock') {
                // (he faces the red, his back to the battlements; the hit as ninja.ts deals its slash, from 1.5 m)
                const red = { x: him.x - 1.5 * Math.sin(yaw), y: him.y, z: him.z - 1.5 * Math.cos(yaw) };
                const hit = deliverHit(s.sim.context(inp({}), FIXED_DT), s.p, makeHit({ id: 7998, pos: red }, s.p, { kind: 'enemySlash', damage: NINJA.slashDamage, knockback: 7 }));
                if (!hit.applied) bad.push(`${name}: the knock did not land`);
              }
              let out = false;
              let moved = 0;
              for (let t = 0; t < 90 && !out; t++) {
                // (a dash is an air dash: a hop, and the dash a step later. Twice: from the floor he is on the walk by the second)
                const at = t % 45;
                const pressed: Action[] = how === 'roll' && at === 0 ? ['dodge'] : how === 'dash' && at === 0 ? ['jump'] : how === 'dash' && at === 1 ? ['dodge'] : [];
                s.step(how === 'knock' ? {} : { yaw, down: ['forward'], pressed });
                farthest = Math.max(farthest, off(s.p.pos));
                moved = Math.max(moved, Math.hypot(s.p.pos.x - him.x, s.p.pos.z - him.z));
                out = outOver(s.p.pos);
              }
              // (from the floor the walk's edge soon stops him: he flies lower than that)
              if (how === 'knock' && lift) shortest = Math.min(shortest, moved);
              if (out || onSill(s)) bad.push(`${name}: at (${s.p.pos.x.toFixed(1)}, Y+${(s.p.pos.y - Y).toFixed(1)}, ${s.p.pos.z.toFixed(1)})`);
            }
      const all = tries.roll + tries.dash + tries.knock;
      console.log(`WATCH 4 seed ${seed}: ${all} tries outward at ${targets.length} gaps and merlons (${tries.roll} rolls, ${tries.dash} dashes, ${tries.knock} knocks, the shortest on the walk ${shortest.toFixed(2)} m), at most ${farthest.toFixed(2)} m from C, ${bad.length} bad ${bad.slice(0, 4).join('; ')}`);
      expect(all).toBeGreaterThanOrEqual(200);
      expect(bad).toEqual([]);
      // (else the knocks show nothing)
      expect(shortest).toBeGreaterThan(0.3);
    });

    it('THE REAL PLAYER runs up onto the wall-walk and down again, 20 of 20 at 5 places, never held', () => {
      const rng = new Rng(4);
      const rows: string[] = [];
      const bad: string[] = [];
      for (const a0 of [-84, -67, TOP_POST.a, -33, -16]) {
        let done = 0;
        let longest = 0;
        for (let k = 0; k < 20; k++) {
          const a = a0 + rng.range(-3, 3);
          const yaw = (a * Math.PI) / 180 + rng.range(-0.1, 0.1);
          const s = onFloor(1, a, rng.range(0, 0.8), yaw);
          const on1 = (tag: string) => s.p.motor.grounded && s.p.body.groundSolid?.tag === tag;
          let still = 0;
          /** runs on until `there`; false: not within 2 s. (Held: under 1 cm of way in a step, forward pressed, one step after another) */
          const run = (way: number, there: () => boolean) => {
            for (let t = 0; t < 120; t++) {
              if (there()) return true;
              const { x, z } = s.p.pos;
              s.step({ yaw: way, down: ['forward'] });
              still = Math.hypot(s.p.pos.x - x, s.p.pos.z - z) < 0.01 ? still + 1 : 0;
              longest = Math.max(longest, still);
            }
            return false;
          };
          // (up: his middle over it; down: on the level floor, clear of it)
          const up1 = run(yaw, () => on1('watch-walk') && off(s.p.pos) > 2.7 && Math.abs(s.p.pos.y - WALK_Y) < 0.05);
          const down1 = up1 && run(yaw + Math.PI, () => on1('watch-floor') && off(s.p.pos) < 1.9 && Math.abs(s.p.pos.y - Y - F.top) < 0.05);
          if (up1 && down1 && !s.hurt()) done++;
          else bad.push(`${a.toFixed(0)}°, try ${k}: ${up1 ? 'not down' : 'not up'}, at (${s.p.pos.x.toFixed(1)}, Y+${(s.p.pos.y - Y).toFixed(2)}, ${s.p.pos.z.toFixed(1)}) on ${s.p.body.groundSolid?.tag ?? 'nothing'}`);
        }
        rows.push(`${a0}° ${done} of 20, at most ${(longest * FIXED_DT).toFixed(2)} s on one spot`);
        if (longest * FIXED_DT > 0.25) bad.push(`${a0}°: held for ${(longest * FIXED_DT).toFixed(2)} s`);
      }
      console.log(`WATCH 4 seed ${seed}: onto the walk and down again: ${rows.join('; ')}`);
      expect(bad).toEqual([]);
    });

    // (a parapet may stop a jump: then he still stands on the floor he came from, and that is no harm)
    it('a jump off the open side of either floor lands him on the meadow, unhurt, or leaves him on his floor', () => {
      const bad: string[] = [];
      let meadow = 0;
      const stayed: string[] = [];
      let tries = 0;
      for (const [which, headings] of [[0, [-80, -36, -24]], [1, [-80, -65, -50, -35, -20]]] as const)
        for (const a of headings)
          for (const at of [1, 1.6, 2.2]) {
            tries++;
            const yaw = (a * Math.PI) / 180;
            const s = onFloor(which, a + 180, 3.3, yaw);
            let jumped = false;
            let t = 0;
            for (; t < 400; t++) {
              const forward = (s.p.pos.x - C.x) * Math.sin(yaw) + (s.p.pos.z - C.z) * Math.cos(yaw);
              const press = !jumped && forward > at;
              if (jumped && s.p.motor.grounded) break;
              s.step({ yaw, down: ['forward', 'sprint', 'jump'], pressed: press ? ['jump'] : [] });
              if (press) jumped = true;
            }
            for (let k = 0; k < 30; k++) s.step();
            const p = s.p.pos;
            const landed = s.p.motor.grounded && s.p.body.groundSolid === null && off(p) > OUT && !world.waterAt(p.x, p.z);
            // (from the low floor the landing beside it is as good)
            const tag = s.p.body.groundSolid?.tag ?? '';
            const tags = which ? ['watch-floor', 'watch-walk'] : ['watch-body', 'watch-step'];
            const stands = s.p.motor.grounded && tags.includes(tag) && Math.abs(p.y - Y - (which ? F.top : F.low) - (tag === 'watch-walk' ? WATCH.walk.h : 0)) < 0.05;
            if (landed) meadow++;
            else if (stands) stayed.push(`floor ${which}, heading ${a}, from ${at} m`);
            if (!(landed || stands) || s.hurt()) bad.push(`floor ${which}, heading ${a}, from ${at} m: (${p.x.toFixed(1)}, Y+${(p.y - Y).toFixed(1)}, ${p.z.toFixed(1)}) on ${s.p.body.groundSolid?.tag ?? 'the ground'}${s.hurt() ? ', hurt' : ''}`);
          }
      console.log(`WATCH 4 seed ${seed}: ${tries} jumps off the open side, ${meadow} on the meadow, ${stayed.length} still on his floor ${stayed.join('; ')}, ${bad.length} hurt or elsewhere ${bad.slice(0, 4).join('; ')}`);
      expect(bad).toEqual([]);
      expect(meadow).toBeGreaterThanOrEqual(20);
    });

    // ---------------------------------------------------------------------------------------------- 5
    it('jumping and dashing along the parapets, the rail, the wall and the stump, he never rests on one', () => {
      // (the round ones: the fence's boxes are far from here)
      const posts = caps.filter((q) => q.shape === 'cylinder');
      const cap = (p: Vec3) => posts.find((q) => {
        const dx = Math.max(0, Math.abs(mid(q)[0] - p.x) - R);
        const dz = Math.max(0, Math.abs(mid(q)[1] - p.z) - R);
        return p.y > q.box.max.y - 0.05 && p.y < q.box.max.y + 0.15 && Math.hypot(dx, dz) < wide(q) / 2;
      });
      const rows: [string, number, readonly number[]][] = [
        ['the low parapet', WATCH.wall.at, [-86, -75, -70, -55, -13.5]],
        ['the battlements', WATCH.wall.at, [-88, -76, -64, -50, -36, -22, -12]],
        ['the wall', WATCH.wall.at, [0, 20, 36, 60, 80, 220, 250]],
        ['the stump', WATCH.wall.at, [126, 140, 155, 170, 185, 200]],
        ['the rail', WATCH.rail.at, [80, 50, 20, -10, -110, -150, -190, -235]],
        ["the landing's wall", WATCH.landingWall.at, [-38, -45, -56, -62, -75, -82]],
      ];
      const bad: string[] = [];
      for (const [name, at, headings] of rows) {
        let touched = 0;
        let longest = 0;
        let rests = 0;
        let tries = 0;
        const rng = new Rng(11);
        for (const a of headings)
          for (const way of [-1, 1])
            for (const how of ['fall', 'jump', 'dash'] as const) {
              tries++;
              const [x, z] = watchAt(a, at);
              // (the highest piece here, or on the low parapet the highest under the top floor)
              // (the outer wall's pieces stand further apart than the others: up to 0.71 m from the middle of one)
              const near = posts.filter((q) => Math.hypot(mid(q)[0] - x, mid(q)[1] - z) < Math.max(0.5, wide(q) / 2) && (name !== 'the low parapet' || q.box.max.y < Y + F.top - 1));
              const top = Math.max(...near.map((q) => q.box.max.y));
              const s = onFloor(1, 0, 0, 0);
              const yaw = () => Math.atan2(s.p.pos.x - C.x, s.p.pos.z - C.z) + (way * Math.PI) / 2;
              Object.assign(s.p.pos, { x: x + rng.range(-0.1, 0.1), y: top + 0.5, z: z + rng.range(-0.1, 0.1) });
              const v = yaw();
              Object.assign(s.p.vel, { x: Math.sin(v) * 7, y: 0, z: Math.cos(v) * 7 });
              let on1 = 0;
              for (let t = 0; t < 240; t++) {
                const pressed: Action[] = how === 'jump' && t % 9 === 4 ? ['jump'] : how === 'dash' && t % 40 === 6 ? ['dodge'] : [];
                s.step({ yaw: yaw(), down: how === 'jump' ? ['forward', 'jump'] : ['forward'], pressed });
                if (cap(s.p.pos)) { on1++; touched++; } else on1 = 0;
                longest = Math.max(longest, on1);
                if (s.p.motor.grounded && s.p.body.groundSolid?.slideTop) rests++;
              }
            }
        console.log(`WATCH 5 seed ${seed}: ${name}: ${tries} tries, on a cap for ${touched} steps in all, the longest ${(longest * FIXED_DT).toFixed(2)} s, at rest ${rests}`);
        // (they do come down on it: else this row shows nothing)
        if (!touched || rests || longest > 60) bad.push(name);
      }
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 6
    const fence = own.filter((q) => q.tag === 'watch-fence');
    /** a piece's middle line: its two ends, or twice a stake's middle */
    const spine = (q: Solid): [XZ, XZ] => {
      const [x, z] = mid(q);
      const [hx, hz] = [(q.box.max.x - q.box.min.x) / 2, (q.box.max.z - q.box.min.z) / 2];
      if (q.shape === 'cylinder') return [[x, z], [x, z]];
      return hx > hz ? [[x - hx, z], [x + hx, z]] : [[x, z - hz], [x, z + hz]];
    };
    /** the whole fence as one line, from piece to piece */
    const chain: XZ[] = [];
    for (const q of fence) {
      const [a, b] = spine(q);
      const last = chain[chain.length - 1] ?? a;
      const far = (p: XZ) => Math.hypot(p[0] - last[0], p[1] - last[1]);
      chain.push(...(far(a) <= far(b) ? [a, b] : [b, a]));
    }
    /** on the other side of that line from `from`, and 0.4 m or more away from it */
    const past = (from: { x: number; z: number }, p: Vec3) => {
      const turn = (a: XZ, b: XZ, c: XZ) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
      const [f, t]: [XZ, XZ] = [[from.x, from.z], [p.x, p.z]];
      let crossed = false;
      let near = Infinity;
      for (let i = 1; i < chain.length; i++) {
        const [a, b] = [chain[i - 1], chain[i]];
        if (turn(a, b, f) !== turn(a, b, t) && turn(f, t, a) !== turn(f, t, b)) crossed = !crossed;
        const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
        const u = l2 ? Math.max(0, Math.min(1, ((t[0] - a[0]) * (b[0] - a[0]) + (t[1] - a[1]) * (b[1] - a[1])) / l2)) : 0;
        near = Math.min(near, Math.hypot(a[0] + (b[0] - a[0]) * u - t[0], a[1] + (b[1] - a[1]) * u - t[1]));
      }
      return crossed && near > 0.4;
    };

    // (the last one at a corner: the opening between the fence's fourth and fifth run)
    const FENCE_PLACES = [[2, 0.5], [6, 0.3], [6, 0.7], [8, 0.2], [8, 0.9], [4, 0.5]] as const;
    const fencePlace = (i: number, u: number) => { const [a, b] = [WATCH.fence[i], WATCH.fence[i + 1]]; return `(${(a[0] + (b[0] - a[0]) * u).toFixed(1)}, ${(a[1] + (b[1] - a[1]) * u).toFixed(1)})`; };
    /** at such a place, moved `shift` m along the fence: a point ON the fence, and the way from it to the meadow */
    const atFence = (i: number, u: number, shift: number) => {
      const [a, b] = [WATCH.fence[i], WATCH.fence[i + 1]];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // (the meadow's side is to the left of the fence's direction)
      const [nx, nz] = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
      const [x0, z0] = [a[0] + (b[0] - a[0]) * u - nz * shift, a[1] + (b[1] - a[1]) * u + nx * shift];
      // (the boxes do not stand on the line everywhere: from the place where, coming from the meadow, he meets one, as if a stake's
      // middle stood 0.47 m further on)
      const meets = (s: number) => fence.some((q) => x0 + nx * s + R > q.box.min.x && x0 + nx * s - R < q.box.max.x && z0 + nz * s + R > q.box.min.z && z0 + nz * s - R < q.box.max.z);
      let s0 = 4;
      while (s0 > -3 && !meets(s0)) s0 -= 0.02;
      expect(meets(s0), `a piece of the fence before him at place ${i}, ${u}`).toBe(true);
      return { x: x0 + nx * (s0 - 0.47), z: z0 + nz * (s0 - 0.47), nx, nz };
    };
    it('the cliff fence stops a run and a roll; a jump gets over it', () => {
      // (from piece to piece: two boxes' sides, a stake's round one)
      const opening = (p: Solid, q: Solid) => {
        const core = (s: Solid) => (s.shape === 'cylinder' ? { x0: mid(s)[0], x1: mid(s)[0], z0: mid(s)[1], z1: mid(s)[1], r: wide(s) / 2 } : { x0: s.box.min.x, x1: s.box.max.x, z0: s.box.min.z, z1: s.box.max.z, r: 0 });
        const [a, b] = [core(p), core(q)];
        return Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.z0 - b.z1, b.z0 - a.z1)) - a.r - b.r;
      };
      const openings = fence.slice(1).map((q, i) => opening(fence[i], q));
      expect(Math.max(...openings)).toBeLessThan(0.6);
      const low: string[] = [];
      const spreads: string[] = [];
      for (const q of fence) {
        const b = q.box;
        expect(Math.hypot(Math.max(b.min.x - C.x, 0, C.x - b.max.x), Math.max(b.min.z - C.z, 0, C.z - b.max.z)) - OUT).toBeGreaterThanOrEqual(WATCH.stake.offRail);
        // (the ground under it and within 1 m of it on the meadow's side: +x and +z)
        let [least, most, beside] = [Infinity, -Infinity, -Infinity];
        for (let x = b.min.x; x <= b.max.x + 1; x += 0.1)
          for (let z = b.min.z; z <= b.max.z + 1; z += 0.1) {
            const h = world.terrainHeight(x, z);
            beside = Math.max(beside, h);
            if (x <= b.max.x && z <= b.max.z) { least = Math.min(least, h); most = Math.max(most, h); }
          }
        spreads.push((most - least).toFixed(2));
        if (b.max.y < beside + 0.9 - 0.02) low.push(`(${mid(q)[0].toFixed(1)}, ${mid(q)[1].toFixed(1)}): ${(b.max.y - beside).toFixed(2)} m`);
      }
      expect(low).toEqual([]);

      const rng = new Rng(3);
      const rows: string[] = [];
      const bad: string[] = [];
      let jumped = 0;
      for (const [i, u] of FENCE_PLACES) {
        const got = { run: 0, roll: 0, jump: 0 };
        for (let k = 0; k < 8; k++) {
          const { x, z, nx, nz } = atFence(i, u, rng.range(-0.3, 0.3));
          const inside = (p: Vec3) => (p.x - x) * nx + (p.z - z) * nz;
          for (const how of ['run', 'roll', 'jump'] as const) {
            const from = { x: x + nx * 2.4, z: z + nz * 2.4 };
            const yaw = Math.atan2(-nx, -nz);
            const s = stand({ x: from.x, y: ground(from.x, from.z) + 0.02, z: from.z }, yaw);
            let used = false;
            let over = false;
            for (let t = 0; t < 90 && !over; t++) {
              const press = !used && inside(s.p.pos) < (how === 'jump' ? 1.7 : 2);
              s.step({ yaw, down: how === 'jump' ? ['forward', 'jump'] : ['forward'], pressed: press && how !== 'run' ? [how === 'jump' ? 'jump' : 'dodge'] : [] });
              if (press) used = true;
              over = past(from, s.p.pos);
            }
            if (over) got[how]++;
          }
        }
        rows.push(`${fencePlace(i, u)} running ${got.run}, rolling ${got.roll}, jumping ${got.jump}`);
        // (over it by a jump: free, but it need not work everywhere; where the ground falls most, the fence stands high)
        if (got.run || got.roll) bad.push(rows[rows.length - 1]);
        jumped += got.jump;
      }
      if (jumped < 24) bad.push(`only ${jumped} of 48 jumps got over it`);
      console.log(`WATCH 6 seed ${seed}: ${fence.length} pieces, the widest opening ${Math.max(...openings).toFixed(2)} m, the ground under each differs by ${spreads.join(', ')} m; over the fence, of 8 each: ${rows.join('; ')}`);
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 7
    it('from both floors he sees neither the den nor the left path nor the crossing; from the top he sees the meadow', () => {
      const eyes = (h: number) => {
        const out: Vec3[] = [];
        for (let x = -3.5; x <= 3.5; x += 0.5) for (let z = -3.5; z <= 3.5; z += 0.5) if (Math.hypot(x, z) <= 3.7) out.push({ x: C.x + x, y: Y + h, z: C.z + z });
        return out;
      };
      const spot = ([x, z]: XZ): Vec3 => ({ x, y: ground(x, z) + 1, z });
      const den: Vec3[] = [];
      for (const r of [5, 10, 15]) for (let a = 0; a < 360; a += 10) { const [x, z] = [62 + r * Math.sin((a * Math.PI) / 180), 248 + r * Math.cos((a * Math.PI) / 180)]; den.push({ x, y: world.terrainHeight(x, z) + 1, z }); }
      const left = on.paths!.find((p) => p.id === 'gates-fork-left')!.points.map((p) => spot([p.x, p.z]));
      const crossing = on.solids.filter((q) => q.tag === 'stepping-stone' && Math.abs(mid(q)[1] - WATCH.stones.z) < 1.3 && mid(q)[0] > 58 && mid(q)[0] < 84).map((q) => spot(mid(q)));
      const rows: string[] = [];
      for (const [name, h] of [['the low floor', F.low + 1.5], ['the top floor', F.top + 1.5]] as const)
        for (const [what, list] of [['the den', den], ['the left path', left], ['the crossing', crossing]] as const) {
          let seen = 0;
          let first = '';
          for (const e of eyes(h)) for (const q of list) if (Math.hypot(q.x - e.x, q.z - e.z) <= 36 && world.lineOfSight(e, q)) { seen++; first ||= `from (${e.x}, ${e.z}) to (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`; }
          if (seen) rows.push(`${name} sees ${what}: ${seen} lines, ${first}`);
        }
      const spots: Vec3[] = [];
      for (let x = 75; x <= 95; x += 2) for (let z = 285; z <= 295; z += 2) spots.push(spot([x, z]));
      const meadow = spots.filter((q) => eyes(F.top + 1.5).some((e) => world.lineOfSight(e, q))).length;
      console.log(`WATCH 7 seed ${seed}: ${rows.length ? rows.join('; ') : 'no line to the den, the left path or the crossing'}; the meadow from the top ${meadow} of ${spots.length}`);
      expect(spots.length).toBe(66);
      expect(rows).toEqual([]);
      expect(meadow).toBeGreaterThanOrEqual(40);
    });

    // ---------------------------------------------------------------------------------------------- 8
    // (that the river bed is still slower than the road: farBank.test.ts, which runs on the level as it ships)
    it('no slow ground on the meadow, at the tower, on the water beside it, or within 0.5 m of a path', () => {
      const slow = on.zones.filter((z) => z.dense);
      const bad: string[] = [];
      const G = WATCH.field;
      for (const z of slow) {
        const b = z.box;
        const meets = (x0: number, z0: number, x1: number, z1: number) => b.max.x > x0 && b.min.x < x1 && b.max.z > z0 && b.min.z < z1;
        if (meets(G.x0, G.z0, G.x1, G.z1)) bad.push(`zone ${z.id} on the meadow`);
        if (meets(54, 280, 68, 304)) bad.push(`zone ${z.id} on the water`);
        const d = Math.hypot(Math.max(b.min.x - C.x, 0, C.x - b.max.x), Math.max(b.min.z - C.z, 0, C.z - b.max.z));
        if (d < OUT + 0.7) bad.push(`zone ${z.id} at the tower, ${d.toFixed(1)} m from its middle`);
      }
      const lines: [string, readonly XZ[]][] = [
        ...['gates-fork-left', 'watch-side-path', 'watch-stair-path'].map((id): [string, XZ[]] => [id, on.paths!.find((p) => p.id === id)!.points.map((p): XZ => [p.x, p.z])]),
        ...farBankTrail().map((l, i): [string, XZ[]] => [`the trail ${i}`, l]),
      ];
      let points = 0;
      for (const [name, l] of lines)
        for (const [x, z] of evenly(l, 0.25)) {
          points++;
          for (const q of slow) if (x > q.box.min.x - 0.5 && x < q.box.max.x + 0.5 && z > q.box.min.z - 0.5 && z < q.box.max.z + 0.5) bad.push(`${name} (${x.toFixed(1)}, ${z.toFixed(1)}): zone ${q.id}`);
        }
      console.log(`WATCH 8 seed ${seed}: ${slow.length} slow zones against ${lines.length} lines (${points} points): ${bad.length} too near ${bad.slice(0, 4).join('; ')}`);
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 9
    /** the heading of `p` as the stair counts it: +95 at its foot down to −268 at its top; from there to −300 there is no stair. (Its upper end
     *  lies over its foot: up there +95 to +60 are −265 to −300) */
    const heading = (p: Vec3) => { const a = (Math.atan2(p.x - C.x, p.z - C.z) * 180) / Math.PI; return a > WATCH.stair.one.from || (a > 60 && p.y > Y + F.low) ? a - 360 : a; };
    /** the same for a body between the stair's two walls, else null (whoever is there is on it, but for the ground under its free part) */
    const stairAt = (p: Vec3) => (off(p) > F.r && off(p) < OUT && heading(p) >= WATCH.stair.two.to && !(heading(p) < WATCH.stair.hang.from && p.y < Y + F.low) ? heading(p) : null);
    const spotOf = (p: Vec3) => `(${p.x.toFixed(1)}, Y+${(p.y - Y).toFixed(1)}, ${p.z.toFixed(1)}), heading ${heading(p).toFixed(0)}°`;
    let reds = 0;
    /** A REAL RED, alerted once to where the real player is, as a squad-mate's shout does it; from there on it knows what it sees and hears.
     *  `way`: −1 up the stair, +1 down. `drive`: the player's keys, each step. Ends when `done`, or after `seconds` */
    const chase = (red0: Vec3, him0: Vec3, yaw: number, way: 1 | -1, seconds: number, drive: (him: Vec3) => Parameters<typeof inp>[0], done: (red: Vec3, him: Vec3, t: number) => boolean) => {
      // (its id is its seed. Its own group too: all tries run in one world, so that the ways over the whole level are worked out once)
      const id = 7000 + reds++;
      const w = setupReal([spawn(id, red0, yawTo(red0, [him0.x, him0.z]), { class: 'blade', groupId: id })], him0, on, yaw, { autoRespawn: false });
      Object.assign(w.sim, { physics: world });
      const red = w.ninjas[0];
      w.run(0.05);
      red.notice(w.ctx(), w.player.pos, 'group');
      const got = { ok: false, t: 0, passed: new Set<number>(), fell: 0, along: 0, alongT: 0, still: 0, stillAt: 0, lost: false, end: '' };
      let last = stairAt(red.pos);
      let high = red.pos.y;
      let spot: XZ | null = null;
      let since = 0;
      while (!got.ok && got.t < seconds) {
        // (no hit lands on him: he cannot die, and no knock moves him. The enemies' own chase tests do the same)
        w.player.health.invuln = 5;
        w.step(inp(drive(w.player.pos)));
        got.t += FIXED_DT;
        const p = red.pos;
        const a = stairAt(p);
        const alert = red.awareness() === 'alert';
        if (!alert) got.lost = true;
        got.fell = Math.max(got.fell, high - p.y);
        if (red.view().grounded) high = p.y;
        if (a !== null && last !== null && Math.abs(a - last) < 30) {
          if (p.y > world.terrainHeight(p.x, p.z) + 1) for (const h of [-30, -90]) if ((last - h) * (a - h) <= 0) got.passed.add(h);
          // (its speed is what it gains round the tower; steps back count against it. While alert: a search is slower by design)
          if (alert) { got.along += (way * (a - last) * Math.PI * off(p)) / 180; got.alongT += FIXED_DT; }
        }
        last = a;
        // (a standstill: on the stair, and within 0.5 m of one spot)
        if (a === null) spot = null;
        else if (!spot || Math.hypot(p.x - spot[0], p.z - spot[1]) > 0.5) { spot = [p.x, p.z]; since = 0; }
        else if ((since += FIXED_DT) > got.still) { got.still = since; got.stillAt = a; }
        got.ok = done(p, w.player.pos, got.t);
      }
      const d = red.debug();
      got.end = `red ${id} from (${red0.x.toFixed(1)}, ${red0.z.toFixed(1)}) after ${got.t.toFixed(1)} s at ${spotOf(red.pos)}, ${d.awareness}, ${d.role}/${d.action}, he at ${spotOf(w.player.pos)}`;
      red.retire(w.ctx());
      return { ...got, stair: got.passed.size === 2 && got.fell < 1.5 };
    };
    // OPEN, 2026-12-22: the row fails, 0 of 20: the red loses sight of him behind the round wall and goes home; from the top he does not start at all.
    // His route search (enemies/nav.ts) finds no way over the treads; why is the enemies coder's to find. Run it with WATCH_RED=1.
    // NO RED STANDS HERE BEFORE IT PASSES.
    it.runIf((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.WATCH_RED === '1')('A RED follows him up the stair and down it, 20 of 20 each way, and never stands still on it', () => {
      prepareNav(world);
      const rng = new Rng(9);
      const near = ([x, z]: XZ): XZ => { const [a, r] = [rng.range(0, 2 * Math.PI), 0.8 * Math.sqrt(rng.next())]; return [x + r * Math.sin(a), z + r * Math.cos(a)]; };
      const foot = (): Vec3 => { const [x, z] = near(watchAt(110, 5.8)); return { x, y: ground(x, z) + 0.02, z }; };
      const top = (): Vec3 => { const [x, z] = near([C.x, C.z]); return { x, y: Y + F.top + 0.02, z }; };
      const onTop = (p: Vec3) => p.y > Y + F.top - 0.1 && off(p) < F.r;
      const reached = (red: Vec3, him: Vec3) => Math.hypot(red.x - him.x, red.z - him.z) < 2.5 && Math.abs(red.y - him.y) < 1;
      /** 4 m behind him: straight back along the stair's line, or the nearest bearing to that with free, level ground */
      const behind = (him: Vec3): Vec3 => {
        const back = yawTo(him, watchAt(heading(him) + 0.5, off(him)));
        for (let k = 0; k <= 36; k++) {
          const b = back + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 36;
          const [x, z] = [him.x + 4 * Math.sin(b), him.z + 4 * Math.cos(b)];
          const y = ground(x, z) + 0.02;
          if (off({ x, z }) > F.r + R && Math.abs(y - him.y) < 0.6 && world.isFree({ min: { x: x - R, y: y + 0.1, z: z - R }, max: { x: x + R, y: y + BODY_SIZE.ninja.height, z: z + R } })) return { x, y, z };
        }
        throw new Error(`no place 4 m behind (${him.x.toFixed(1)}, ${him.z.toFixed(1)})`);
      };
      const rows: string[] = [];
      const bad: string[] = [];
      for (const how of ['up', 'down', 'behind him'] as const) {
        let [arrived, stairs, drops, lost, along, alongT, latest] = [0, 0, 0, 0, 0, 0, -Infinity];
        let worst = { still: 0, stillAt: 0 };
        for (let k = 0; k < 20; k++) {
          let r: ReturnType<typeof chase>;
          let ok: boolean;
          if (how === 'behind him') {
            const him0 = foot();
            let i = 0;
            let [hisT, redT] = [Infinity, Infinity];
            r = chase(behind(him0), him0, yawTo(him0, up[0]), -1, 20, (p) => {
              while (i < up.length - 1 && Math.hypot(up[i][0] - p.x, up[i][1] - p.z) < 0.9) i++;
              return onTop(p) && off(p) < 1.2 ? {} : { yaw: yawTo(p, up[i]), down: down(false) };
            }, (red, him, t) => {
              if (onTop(him)) hisT = Math.min(hisT, t);
              if (onTop(red)) redT = Math.min(redT, t);
              return hisT < Infinity && redT < Infinity;
            });
            ok = r.ok && redT - hisT <= 4;
            if (r.ok) latest = Math.max(latest, redT - hisT);
          } else {
            r = how === 'up' ? chase(foot(), top(), 0, -1, 12, () => ({}), reached) : chase(top(), foot(), 0, 1, 12, () => ({}), reached);
            // (up there is no other way than the stair; down, a drop will do)
            ok = r.ok && (how === 'down' || r.passed.size === 2);
          }
          if (ok) arrived++;
          else bad.push(`${how}, try ${k}: ${r.end}; passed ${[...r.passed].join('°, ') || 'neither −30 nor −90'}${r.passed.size ? '°' : ''}${r.ok && how === 'behind him' ? ', too late' : ''}`);
          if (ok && how === 'down' && !r.stair) drops++;
          if (r.stair) { stairs++; along += r.along; alongT += r.alongT; }
          if (r.lost) lost++;
          if (r.still > worst.still) worst = r;
          if (r.still > 1) bad.push(`${how}, try ${k}: stood still ${r.still.toFixed(2)} s at heading ${r.stillAt.toFixed(0)}°; ${r.end}`);
        }
        rows.push(`${how} ${arrived} of 20 (by the stair ${stairs}${how === 'down' ? `, by a drop ${drops}` : ''}; no longer alert on the way ${lost}), ${alongT ? (along / alongT).toFixed(2) : '-'} m/s along the stair (chaseSpeed ${NINJA.chaseSpeed}), the longest standstill ${worst.still.toFixed(2)} s at ${worst.stillAt.toFixed(0)}°${how === 'behind him' ? `, on top at most ${latest.toFixed(2)} s after him` : ''}`);
      }
      console.log(`WATCH 9 seed ${seed}: a red ${rows.join('; ')}${bad.length ? `; ${bad.length} bad: ${bad.slice(0, 4).join('; ')}` : ''}`);
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 10
    it('his roll along a flight, up and down, keeps him on the stair and is not stopped', () => {
      type Stood = ReturnType<typeof stand>;
      /** the roll itself: how far he goes (m, over the ground) until it ends; 0: there was none */
      const roll = (s: Stood, yaw: number, each: () => void = () => {}) => {
        let far = 0;
        for (let t = 0; t < 60; t++) {
          const { x, z } = s.p.pos;
          s.step({ yaw, down: ['forward'], pressed: t ? [] : ['dodge'] });
          each();
          if (s.p.motor.mode !== 'dodge') break;
          far += Math.hypot(s.p.pos.x - x, s.p.pos.z - z);
        }
        return far;
      };
      const RUN_UP = 1.5;
      // the same roll on the meadow: the longest of four ways
      const level = [false, true].map((sprint) => Math.max(...[0, 1, 2, 3].map((q) => {
        const [x, z] = [84, 290];
        const yaw = (q * Math.PI) / 2;
        const s = stand({ x, y: ground(x, z) + 0.02, z }, yaw);
        for (let t = 0; sprint && t < 60 && (Math.hypot(s.p.pos.x - x, s.p.pos.z - z) < RUN_UP || !s.p.motor.grounded); t++) s.step({ yaw, down: down(true) });
        return roll(s, yaw);
      })));
      expect(Math.min(...level)).toBeGreaterThan(3);
      const T = watchTreads();
      const one = WATCH.stair.one.n;
      const bad: string[] = [];
      let tries = 0;
      let worst = { part: Infinity, at: '' };
      for (const i of [1, 4, 7, 10, 13, 16, 19, 22, one + 2, one + 5, one + 8, one + 11, one + 14, one + 17, one + 20, one + 23, one + 26, one + 29])
        for (const way of [-1, 1] as const)
          for (const sprint of [false, true]) {
            // (up from the last of these he meets the wall across the stair's end)
            if (way < 0 && T[i].a < WATCH.rail.end.a - 360 + 40) continue;
            tries++;
            const a = T[i].a;
            /** degrees gone past the tread's middle, in his direction */
            const gone = (p: Vec3) => way * (((heading(p) - a + 900) % 360) - 180);
            const a0 = sprint ? a - (way * RUN_UP * 180) / (5.8 * Math.PI) : a;
            const [x, z] = watchAt(a0, 5.8);
            // (his feet on the highest tread under his square: the next one often is)
            const from = Y + (a0 > WATCH.stair.one.from ? 0 : watchStairTop(a0)) + 0.4;
            const feet = Math.max(...[-R, 0, R].flatMap((dx) => [-R, 0, R].map((dz) => world.groundHeight(x + dx, z + dz, from).y)));
            const s = stand({ x, y: feet + 0.02, z }, yawTo({ x, z }, watchAt(a0 + way, 5.8)));
            for (let t = 0; sprint && t < 60 && (gone(s.p.pos) < 0 || !s.p.motor.grounded); t++) s.step({ yaw: yawTo(s.p.pos, watchAt(heading(s.p.pos) + way * 10, 5.8)), down: down(true) });
            // (along the stair where he stands; a roll goes straight on, so the outer wall turns him)
            const yaw = yawTo(s.p.pos, watchAt(heading(s.p.pos) + way * 0.5, off(s.p.pos)));
            const start = heading(s.p.pos);
            let left = '';
            let out = false;
            const look = () => {
              const p = s.p.pos;
              const h = heading(p);
              // (down past the first tread he is on the ground before the stair, its upper end high beside him: that is no way off it)
              if (h < WATCH.stair.hang.from && p.y < Y + F.low) out = true;
              if (out) return;
              const over = h >= WATCH.stair.two.to ? off(p) > WATCH.rail.at || (off(p) > F.r && p.y < Y + watchStairTop(h) - 0.6) : h < WATCH.rail.end.a - 362 && off(p) > F.r; // (the last: beyond the wall at its upper end)
              if (over) left ||= spotOf(p);
            };
            const far = roll(s, yaw, look);
            for (let t = 0; t < 45; t++) { s.step(); look(); }
            const part = far / level[+sprint];
            const name = `tread ${i + 1} (heading ${start.toFixed(0)}°) ${way < 0 ? 'up' : 'down'}${sprint ? ', after a sprint' : ''}`;
            if (part < worst.part) worst = { part, at: name };
            if (left || s.hurt()) bad.push(`${name}: ${left ? `off the stair at ${left}` : 'hurt'}`);
            if (part < 0.7) bad.push(`${name}: ${far ? `${far.toFixed(2)} m, ${(part * 100).toFixed(0)} %` : 'no roll'}, ending at ${spotOf(s.p.pos)}`);
          }
      console.log(`WATCH 10 seed ${seed}: ${tries} rolls along the stair; on the meadow one goes ${level[0].toFixed(2)} m, after a sprint ${level[1].toFixed(2)} m; the shortest here ${(worst.part * 100).toFixed(0)} % of that, from ${worst.at}; ${bad.length} bad ${bad.slice(0, 4).join('; ')}`);
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 11
    it("a red's hardest knock does not carry him over the cliff fence", () => {
      const rng = new Rng(11);
      const rows: string[] = [];
      const bad: string[] = [];
      for (const [i, u] of FENCE_PLACES) {
        let overs = 0;
        let nearest = Infinity;
        for (let k = 0; k < 8; k++) {
          const { x, z, nx, nz } = atFence(i, u, rng.range(-0.3, 0.3));
          const from = { x: x + nx * 1.2, z: z + nz * 1.2 };
          // (he faces the red, his back to the fence)
          const s = stand({ x: from.x, y: ground(from.x, from.z) + 0.02, z: from.z }, Math.atan2(nx, nz));
          const him = { ...s.p.pos };
          // (the hit as ninja.ts deals its slash, from 1.5 m behind him as seen from the fence; its shuriken pushes less, 2.5 m/s)
          const hit = deliverHit(s.sim.context(inp({}), FIXED_DT), s.p, makeHit({ id: 7999, pos: { x: him.x + nx * 1.5, y: him.y, z: him.z + nz * 1.5 } }, s.p, { kind: 'enemySlash', damage: NINJA.slashDamage, knockback: NINJA.slashKnockback }));
          let least = Infinity;
          let over = false;
          for (let t = 0; t < 90 && !over; t++) {
            s.step();
            least = Math.min(least, (s.p.pos.x - x) * nx + (s.p.pos.z - z) * nz);
            over = past(from, s.p.pos);
          }
          nearest = Math.min(nearest, least);
          if (over) overs++;
          const name = `${fencePlace(i, u)}, try ${k}`;
          if (over) bad.push(`${name}: over the fence at (${s.p.pos.x.toFixed(1)}, ${s.p.pos.z.toFixed(1)})`);
          // (else this row shows nothing)
          if (!hit.applied || least > 0.9) bad.push(`${name}: the knock ${hit.applied ? `moved him only to ${least.toFixed(2)} m` : 'did not land'}`);
        }
        rows.push(`${fencePlace(i, u)} ${overs}, nearest ${nearest.toFixed(2)} m`);
      }
      console.log(`WATCH 11 seed ${seed}: knocked at ${NINJA.slashKnockback} m/s from 1.2 m inside the fence, over it of 8 each: ${rows.join('; ')}`);
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 12
    /** a body can stand here: on the meadow's side of the fence, dry, in no solid */
    const roomAt = (x: number, z: number) => {
      const y = world.terrainHeight(x, z);
      return !world.waterAt(x, z) && !past({ x: 90, z: 290 }, { x, y, z }) && !world.querySolids({ min: { x: x - R, y: y + 0.1, z: z - R }, max: { x: x + R, y: y + BODY_SIZE.player.height, z: z + R } }).length;
    };
    it("THE FOOT: at least 2.2 m clear before the first tread, and THE REAL PLAYER gets onto it from the meadow, from the hillside and from behind the tower, under the stair's free part", () => {
      const at = degrees;
      // (what stands on the ground: the free part is the next row's)
      const beside = own.filter((q) => ['watch-rail', 'watch-step'].includes(q.tag!) && !hanging.includes(q));
      // THE WAY IN: from the outer wall's first piece to the nearest piece of the second flight that stands on the ground
      const first = beside.filter((q) => q.tag === 'watch-rail' && at(q) > 85 && at(q) < 96);
      const upper = beside.filter((q) => at(q) > 110 && at(q) < 150);
      expect(first.length).toBe(1);
      const mouth = Math.min(...upper.map((q) => Math.hypot(mid(q)[0] - mid(first[0])[0], mid(q)[1] - mid(first[0])[1]) - wide(q) / 2 - wide(first[0]) / 2));
      // THE GROUND BEFORE THE TREAD: along the stair, from the first tread's front back to what stands behind it, at every radius a body's
      // middle can have between the tower and the outer wall. (Both fronts are round, so it is shorter close to the tower)
      const depth = (r: number) => {
        const on1 = (a: number) => { const [x, z] = watchAt(a, r); return upper.some((q) => Math.hypot(mid(q)[0] - x, mid(q)[1] - z) < wide(q) / 2) ? 'end' : beside.some((q) => Math.hypot(mid(q)[0] - x, mid(q)[1] - z) < wide(q) / 2) ? 'tread' : ''; };
        let front = WATCH.stair.one.from - 2.5;
        let a = front;
        for (; a < 150 && on1(a) !== 'end'; a += 0.05) if (on1(a) === 'tread') front = a;
        return ((a - front) * Math.PI * r) / 180;
      };
      const middle = depth(5.8);
      const depths = Array.from({ length: 18 }, (_, i) => F.r + R + i * 0.1).map((r) => ({ r, d: depth(r) }));
      const least = depths.reduce((m, q) => (q.d < m.d ? q : m));

      const rng = new Rng(12);
      const spot = (pick: () => XZ): XZ => {
        for (let k = 0; k < 400; k++) { const q = pick(); if (roomAt(q[0], q[1])) return q; }
        throw new Error('no free place to start from');
      };
      const headingOf = ([x, z]: XZ) => (Math.atan2(x - C.x, z - C.z) * 180) / Math.PI;
      // (round the tower 0.9 m outside its outer wall, in at the way in, up the first flight and in from the landing)
      const RING = OUT + 0.92;
      const inside: XZ[] = [watchAt(112, 7.9), watchAt(107, 6.2), ...watchRing(101, -34, 5.8, 0.8).map((a) => watchAt(a, 5.8)), watchAt(-34, 4.4), watchAt(-34, 3), [C.x, C.z]];
      // (anything that begins above his middle and that his head is in, or within 5 cm of)
      const H = BODY_SIZE.player.height;
      const over = (p: Vec3) => world.querySolids({ min: { x: p.x - R, y: p.y + H / 2, z: p.z - R }, max: { x: p.x + R, y: p.y + H + 0.05, z: p.z + R } }).find((q) => q.box.min.y > p.y + H / 2);
      const rows: string[] = [];
      const bad: string[] = [];
      for (const [name, pick] of [
        ['the meadow', () => [rng.range(84, 94), rng.range(286, 298)] as const],
        ['the +x side', () => watchAt(rng.range(82, 104), rng.range(9, 9.7))],
        ['behind the tower', () => watchAt(rng.range(165, 200), rng.range(9, 9.5))],
      ] as [string, () => XZ][]) {
        let done = 0;
        for (let k = 0; k < 10; k++) {
          const p0 = spot(pick);
          // (from behind, every other one goes round by the river, the rest by the hillside)
          const byRiver = name === 'behind the tower' && k % 2 === 0;
          const a0 = byRiver ? ((headingOf(p0) + 360) % 360) - 360 : name === 'the meadow' ? headingOf(p0) : (headingOf(p0) + 360) % 360;
          const way = [...watchRing(a0, 112, RING, 0.8).map((a) => watchAt(a, RING)), ...inside];
          let touched = '';
          const sprint = k % 4 > 1;
          const r = climb(way, { x: p0[0], y: ground(...p0) + 0.02, z: p0[1] }, sprint, rng, (p) => Math.abs(p.y - Y - F.low) < 0.1 && off(p) < F.r - 0.6, (p) => { const q = over(p); if (q) touched ||= ` touched ${q.tag ?? 'a solid'} over him at ${spotOf(p)}`; });
          if (r.ok && !r.hurt && !touched) done++;
          else bad.push(`${name}${name === 'behind the tower' ? (byRiver ? ' by the river' : ' by the hillside') : ''}, ${sprint ? 'sprinting' : 'running'} from (${p0[0].toFixed(1)}, ${p0[1].toFixed(1)}): ${r.hurt ? 'hurt ' : ''}${r.at}${touched}`);
        }
        rows.push(`from ${name} ${done} of 10`);
      }
      console.log(`WATCH 12 seed ${seed}: the foot: the way in ${mouth.toFixed(2)} m wide; before the first tread ${middle.toFixed(2)} m on the stair's middle line, the least ${least.d.toFixed(2)} m at ${least.r.toFixed(2)} m from C; onto the low floor ${rows.join(', ')}${bad.length ? `; not there: ${bad.slice(0, 4).join('; ')}` : ''}`);
      expect(mouth).toBeGreaterThanOrEqual(2.2);
      expect(middle).toBeGreaterThanOrEqual(2.2);
      expect(bad).toEqual([]);
    });

    it('THE FREE PART: the last treads and their wall hang 12 m over the foot, and the ground under them is clear', () => {
      const H = BODY_SIZE.player.height;
      const endWall = hanging.filter((q) => Math.abs(wide(q) / 2 - WATCH.rail.end.r) < 0.01);
      const rest = hanging.filter((q) => !endWall.includes(q));
      const upHeading = (q: Solid) => (degrees(q) > 60 ? degrees(q) - 360 : degrees(q));
      // (every piece of treads and outer wall from −226 on, and none of them stands on the ground)
      const due = own.filter((q) => ['watch-step', 'watch-rail'].includes(q.tag!) && !endWall.includes(q) && q.box.max.y > Y + F.low + 1 && upHeading(q) < -226);
      expect(due.length).toBeGreaterThanOrEqual(2 * 8 + 4);
      expect(due.filter((q) => !rest.includes(q)).length).toBe(0);
      expect(rest.filter((q) => q.box.max.y - q.box.min.y > 1.3).map((q) => `${q.tag} at ${upHeading(q).toFixed(0)}°`)).toEqual([]);
      // (the end wall: down to the last tread's underside, no further)
      expect(endWall.length).toBe(WATCH.rail.end.n);
      const lastTread = rest.filter((q) => q.tag === 'watch-step' && Math.abs(q.box.max.y - Y - F.top) < 0.002);
      expect(lastTread.length).toBe(2);
      for (const q of endWall) expect(q.box.min.y).toBeCloseTo(lastTread[0].box.min.y, 2);
      // (both walls beside each of these treads: the tower's closed one, or where the stair arrives the floor's edge, and the outer one 1 m over it)
      for (const t of watchTreads().filter((q) => q.a < WATCH.stair.hang.from)) {
        const [x, z] = watchAt(t.a, WATCH.rail.at - WATCH.rail.r + 0.35);
        expect(rest.some((q) => q.tag === 'watch-rail' && Math.hypot(mid(q)[0] - x, mid(q)[1] - z) < wide(q) / 2 && q.box.max.y - Y - t.top >= 0.999), `the outer wall at ${t.a.toFixed(0)}°`).toBe(true);
        const [u, v] = watchAt(t.a, WATCH.wall.at);
        expect(own.some((q) => /^watch-(wall|stump)$/.test(q.tag!) && Math.hypot(mid(q)[0] - u, mid(q)[1] - v) < wide(q) / 2), `the closed wall at ${t.a.toFixed(0)}°`).toBe(true);
      }
      // AT THE FOOT no piece that stands on the ground fills the same place as one that hangs
      const round1 = own.filter((q) => degrees(q) > 80 && degrees(q) < 110 && ['watch-step', 'watch-rail', 'watch-pier'].includes(q.tag!));
      const both: string[] = [];
      for (const p of round1.filter((q) => !hanging.includes(q)))
        for (const q of round1.filter((o) => hanging.includes(o)))
          if (Math.hypot(mid(p)[0] - mid(q)[0], mid(p)[1] - mid(q)[1]) < (wide(p) + wide(q)) / 2 && p.box.max.y > q.box.min.y) both.push(`${p.tag} at ${degrees(p).toFixed(0)}° and ${q.tag} at ${degrees(q).toFixed(0)}°`);
      expect(both).toEqual([]);
      // THE CLEAR HEIGHT over his feet, at the first tread (+92) and on the ground before it; and room for him there
      const blocked: string[] = [];
      let foot = { h: Infinity, at: '' };
      let all = { h: Infinity, at: '' };
      for (let a = 92; a <= 130; a++)
        for (let r = 4.95; r <= 8.1; r += 0.15) {
          const [x, z] = watchAt(a, r);
          const k = R * 0.9;
          const g = Math.max(...[[0, 0], [-k, -k], [k, -k], [-k, k], [k, k]].map(([dx, dz]) => world.terrainHeight(x + dx, z + dz)));
          const feet = Math.max(g, world.groundHeight(x, z, Y + 1).y);
          const above = world.querySolids({ min: { x: x - R, y: feet + 0.5, z: z - R }, max: { x: x + R, y: feet + 60, z: z + R } }).filter((q) => q.box.min.y > feet + 0.5);
          const lowest = (list: readonly Solid[]) => Math.min(Infinity, ...list.map((q) => q.box.min.y)) - feet;
          const at = `${a}°, ${r.toFixed(2)} m`;
          // (close to the tower that is its own closed wall, which stands out 0.15 m from the lower storey, 6.5 m up)
          if (lowest(above) < all.h) all = { h: lowest(above), at };
          // (the free part alone; from +123 on his square reaches under its lowest tread, 12.03 m over Y)
          const free = lowest(above.filter((q) => hanging.includes(q)));
          if (a <= 122 && free < foot.h) foot = { h: free, at };
          // (his square clear of the first tread's front, of the tower's round side and of the first piece that stands on the ground)
          if (a >= 106 && a <= 126 && r >= F.r + R * Math.SQRT2 && !world.isFree({ min: { x: x - R, y: g + 0.01, z: z - R }, max: { x: x + R, y: g + H, z: z + R } })) blocked.push(at);
        }
      console.log(`WATCH 12 seed ${seed}: the free part: ${rest.length} pieces and ${endWall.length} of the end wall; the free part over the first tread and the ground before it ${foot.h.toFixed(2)} m (at ${foot.at}), the lowest thing of any kind over his feet out to +130 ${all.h.toFixed(2)} m (at ${all.at}); ${blocked.length} spots without room ${blocked.slice(0, 4).join('; ')}`);
      expect(blocked).toEqual([]);
      expect(all.h).toBeGreaterThanOrEqual(3);
      expect(foot.h).toBeGreaterThanOrEqual(12);
    });

    it('THE LANDING: footing out to its thin wall, no way through it, room past the lower archer, and his bow sees nobody on the stair below', () => {
      const L = WATCH.landingWall;
      const low = Y + F.low;
      // FOOTING, level, between 7.0 m and the wall's inner face
      const holes: string[] = [];
      for (let a = -34; a >= -86; a -= 0.5)
        for (let r = 7; r <= L.at - L.r + 1e-6; r += 0.05) {
          const g = world.groundHeight(...watchAt(a, r), low + 0.6);
          if (g.solid?.tag !== 'watch-step' || Math.abs(g.y - low) > 0.005) holes.push(`${g.solid?.tag ?? 'the ground'} at ${a}°, ${r.toFixed(2)} m`);
        }
      // THE WALL: from the first flight's thick wall to the second's, no opening for a body, none under 0.7 m; his openings on top
      const wall = own.filter((q) => ['watch-landing-wall', 'watch-rail', 'watch-pier'].includes(q.tag!) && !hanging.includes(q) && degrees(q) < -27 && degrees(q) > -96 && off({ x: mid(q)[0], z: mid(q)[1] }) > 7.5).sort((p, q) => degrees(q) - degrees(p));
      const apart = (p: Solid, q: Solid) => Math.hypot(mid(p)[0] - mid(q)[0], mid(p)[1] - mid(q)[1]) - (wide(p) + wide(q)) / 2;
      const openings = wall.slice(1).map((q, i) => apart(wall[i], q));
      const thin = wall.filter((q) => q.tag === 'watch-landing-wall');
      const high = thin.filter((q) => q.box.max.y > low + 1);
      const gaps = high.slice(1).map((q, i) => apart(high[i], q)).filter((w) => w > 0.6);
      expect([wall[0].tag, wall[wall.length - 1].tag]).toEqual(['watch-rail', 'watch-rail']);
      expect(Math.min(...wall.map((q) => q.box.max.y - low))).toBeGreaterThanOrEqual(0.699);
      expect(watchLandingGaps().some((a) => Math.abs(a + 62) < 1)).toBe(true);
      expect(gaps.length).toBe(watchLandingGaps().length);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1);
      // THE WAY PAST HIM, from the stair's head along the landing: the least room in plan between whatever stands on the outer side (his body
      // too, a circle) and whatever stands on the tower's side, as high as a body
      const [hx, hz] = watchAt(LOW_POST.a, LOW_POST.r);
      const tall = own.filter((q) => q.box.max.y > low + 0.4 && q.box.min.y < low + BODY_SIZE.player.height);
      const circle = (q: Solid) => ({ x: mid(q)[0], z: mid(q)[1], r: wide(q) / 2, tag: q.tag! });
      const inner = [{ x: C.x, z: C.z, r: F.r, tag: 'the tower' }, ...tall.filter((q) => off({ x: mid(q)[0], z: mid(q)[1] }) < 5 && q.tag !== 'watch-body').map(circle)];
      const outer = tall.filter((q) => q.tag !== 'watch-fence' && degrees(q) < -20 && degrees(q) > -90.5 && off({ x: mid(q)[0], z: mid(q)[1] }) > 7).map(circle);
      const room = (list: typeof inner) => list.flatMap((p) => inner.map((q) => ({ w: Math.hypot(p.x - q.x, p.z - q.z) - p.r - q.r, at: `${p.tag} to ${q.tag}` }))).reduce((m, q) => (q.w < m.w ? q : m));
      const past1 = room([{ x: hx, z: hz, r: BODY_SIZE.ninja.radius, tag: 'his body' }]);
      const along = room(outer);
      // HIS BOW: to a chest on the first flight, wherever on a tread a body can stand. (He sees the flight's end, from tread 17 on: the Mechanics
      //  Lead's yes, 2026-12-23; whether that is fair is for rows with the living archer)
      const seen = watchTreads().slice(0, WATCH.stair.one.n).map((t) => {
        let n = 0;
        for (const da of [-2.4, -1.2, 0, 1.2, 2.4]) for (let r = F.r + R; r <= WATCH.rail.at - WATCH.rail.r - R + 1e-6; r += 0.1) { const [x, z] = watchAt(t.a + da, r); if (world.lineOfSight(bowAt(LOW_POST, low, { x, z }), { x, y: Y + t.top + 1.1, z })) n++; }
        return n;
      });
      // (his square, as the physics takes a body)
      const meets = world.querySolids({ min: { x: hx - R, y: low + 0.01, z: hz - R }, max: { x: hx + R, y: low + BODY_SIZE.ninja.height, z: hz + R } }).map((q) => q.tag);
      console.log(`WATCH 12 seed ${seed}: the landing: ${holes.length} holes ${holes.slice(0, 4).join('; ')}; ${thin.length} thin pieces, the widest opening for a body ${Math.max(...openings).toFixed(2)} m, ${gaps.length} to shoot through at ${watchLandingGaps().map((a) => a.toFixed(0)).join('°, ')}°, ${gaps.map((w) => w.toFixed(2)).join(', ')} m; the lower archer at ${LOW_POST.a.toFixed(0)}°: past his body ${past1.w.toFixed(2)} m (${past1.at}), the least along the landing ${along.w.toFixed(2)} m (${along.at}); his square at ${LOW_POST.r} m ${meets.length ? `meets ${meets.join(', ')}` : 'free'}; his lines to the first flight, tread: lines ${seen.map((n, i) => (n ? `${i + 1}: ${n}` : '')).filter(Boolean).join(', ') || 'none'}`);
      expect(holes).toEqual([]);
      expect(Math.max(...openings)).toBeLessThan(0.6);
      expect(meets).toEqual([]);
      expect(Math.min(past1.w, along.w)).toBeGreaterThanOrEqual(2);
      expect(seen.slice(0, 16).map((n, i) => (n ? `tread ${i + 1}` : '')).filter(Boolean)).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 13
    it('LEAVING THE TOP: 60 jumps off its open side, with a second jump, a dash and Phase at random: no heart lost, no rest on a gate, never held', () => {
      const rng = new Rng(13);
      const G = [WATCH.field, WATCH.foot];
      const got = { meadow: 0, cliff: 0, water: 0, elsewhere: 0 };
      const used = { second: 0, dash: 0, phase: 0 };
      const where: string[] = [];
      const bad: string[] = [];
      let farthest = { d: 0, at: '' };
      let longest = 0;
      for (let k = 0; k < 60; k++) {
        const a = rng.range(-84, -16);
        const yaw = (a * Math.PI) / 180 + rng.range(-0.2, 0.2);
        const [x, z] = watchAt(a + 180, 3);
        const s = stand({ x, y: Y + F.top + 0.02, z }, yaw, phaseKit());
        const from = rng.range(1, 2.6);
        // (steps after the first jump; −1: not this time)
        const second = rng.chance(0.5) ? rng.int(8, 45) : -1;
        const dash = rng.chance(0.7) ? rng.int(8, 80) : -1;
        const phase = rng.chance(0.6) ? rng.int(8, 80) : -1;
        let returned = '';
        s.sim.events.on('playerReturned', (e) => { returned = e.reason; });
        let phased = false;
        s.sim.events.on('abilityUsed', (e) => { if (e.id === 'phase') phased = true; });
        const start = { ...s.p.pos };
        let since = -1; // (steps since the first jump)
        let still = 0;
        let rest = 0;
        let swims = false;
        let hold: Vec3 = { ...s.p.pos };
        let beside = 0;
        let held = 0;
        for (let t = 0; t < 60 * 15 && rest < 30 && !swims && !returned; t++) {
          const p = s.p.pos;
          const gone = (p.x - C.x) * Math.sin(yaw) + (p.z - C.z) * Math.cos(yaw);
          const pressed: Action[] = [];
          if (since < 0 && gone > from) { pressed.push('jump'); since = 0; }
          else if (since >= 0) {
            since++;
            if (since === second) pressed.push('jump');
            if (since === dash) pressed.push('dodge');
            if (since === phase) pressed.push('ability3');
          }
          // (once he has come down he lets go of everything)
          s.step(rest ? {} : { yaw, down: ['forward', 'sprint', ...(since >= 0 && since < 30 ? ['jump' as const] : [])], pressed });
          if (since === second && second > 0) used.second++;
          if (since === dash && dash > 0) used.dash++;
          if (since < 1) continue;
          rest = s.p.motor.grounded ? rest + 1 : 0;
          swims = s.p.motor.mode === 'swim';
          // HELD: off his feet, and within 0.5 m of one spot, or against the tower's side
          if (s.p.motor.grounded || Math.hypot(p.x - hold.x, p.y - hold.y, p.z - hold.z) > 0.5) { hold = { ...p }; still = 0; } else still++;
          beside = !s.p.motor.grounded && off(p) < OUT + R + 0.15 ? beside + 1 : 0;
          held = Math.max(held, still, beside);
        }
        if (phased) used.phase++;
        longest = Math.max(longest, held);
        const p = s.p.pos;
        const tag = s.p.body.groundSolid?.tag ?? (s.p.body.groundSolid ? 'a solid' : 'the ground');
        const place = `(${p.x.toFixed(1)}, Y+${(p.y - Y).toFixed(1)}, ${p.z.toFixed(1)}) on ${tag}`;
        const name = `jump ${k} (heading ${a.toFixed(0)}°, second ${second}, dash ${dash}, Phase ${phase})`;
        const wet = swims || !!world.waterAt(p.x, p.z);
        if (off(p) > farthest.d && !returned) farthest = { d: off(p), at: `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})` };
        if (returned) { got.elsewhere++; where.push(`${name}: put back (${returned})`); }
        else if (wet && s.p.body.groundSolid === null) got.water++;
        else if (past({ x: 90, z: 290 }, p) || p.y < Y - 6) got.cliff++;
        else if (s.p.motor.grounded && s.p.body.groundSolid === null && off(p) > OUT && G.some((b) => p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1)) got.meadow++;
        else { got.elsewhere++; where.push(`${name}: ${place}`); }
        if (since < 0) bad.push(`${name}: never jumped, from (${start.x.toFixed(1)}, ${start.z.toFixed(1)})`);
        // (his hearts, not `hurt()`: being put back by the water costs none)
        if (s.p.health.hp < s.p.health.max) bad.push(`${name}: a heart lost, ${place}`);
        if (/^torii-(post|top)$/.test(tag)) bad.push(`${name}: at rest on a gate, ${place}`);
        if (held * FIXED_DT > 3) bad.push(`${name}: held for ${(held * FIXED_DT).toFixed(1)} s, ${place}`);
        if (rest < 30 && !swims && !returned) bad.push(`${name}: not down after 15 s, ${place}`);
      }
      console.log(`WATCH 13 seed ${seed}: 60 jumps off the top (second jumps ${used.second}, dashes pressed ${used.dash}, Phase ${used.phase}): the farthest ${farthest.d.toFixed(1)} m from C at ${farthest.at}; on the meadow ${got.meadow}, over the cliff ${got.cliff}, in the river ${got.water}, elsewhere ${got.elsewhere} ${where.slice(0, 8).join('; ')}; the longest held ${(longest * FIXED_DT).toFixed(2)} s; ${bad.length} bad ${bad.slice(0, 4).join('; ')}`);
      expect(bad).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- 14
    // (a report for a person to judge: it asserts nothing)
    it('BLIND GROUND AT THE FOOT: where the two archers see him, where he can throw at them, and how much of the meadow each can hit', () => {
      // (the lower one on the landing, at his opening; the upper one on the wall-walk)
      const posts = [
        { name: 'the landing', h: LOW_POST.y, r: LOW_POST.r, a: LOW_POST.a },
        { name: 'the wall-walk', h: TOP_POST.y, r: TOP_POST.r, a: TOP_POST.a },
      ];
      const lift = ([x, z]: XZ, y: number): Vec3 => ({ x, y, z });
      const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      const spots: XZ[] = [];
      for (let x = Math.ceil(C.x - OUT - 15); x <= C.x + OUT + 15; x++)
        for (let z = Math.ceil(C.z - OUT - 15); z <= C.z + OUT + 15; z++)
          if (off({ x, z }) > OUT && off({ x, z }) <= OUT + 15 && [WATCH.field, WATCH.foot].some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) && roomAt(x, z)) spots.push([x, z]);
      const looks = spots.map(([x, z]) => {
        const g = world.terrainHeight(x, z);
        const chest = { x, y: g + 1.1, z };
        const hand = { x, y: g + 1.3, z };
        const seen = posts.map((f) => { const bow = bowAt(f, Y + f.h, chest); return dist(bow, chest) <= 30 && world.lineOfSight(bow, chest); });
        const hits = posts.map((f) => { const him = lift(watchAt(f.a, f.r), Y + f.h + 1.1); return dist(hand, him) <= 26 && world.lineOfSight(hand, him); });
        return { at: `(${x}, ${z})`, seen, hits };
      });
      const floors = posts.map((f, i) => `${f.name} (at ${f.a}°, ${f.r} m) sees ${looks.filter((q) => q.seen[i]).length}, can be thrown at from ${looks.filter((q) => q.hits[i]).length}`);
      const free = looks.filter((q) => !q.seen.some(Boolean) && q.hits.some(Boolean));
      const list = posts.map((f, i) => { const l = free.filter((q) => q.hits[i]); return `at ${f.name} from ${l.length}${l.length ? `: ${l.map((q) => q.at).join(' ')}` : ''}`; });
      console.log(`WATCH 14 seed ${seed}: ${spots.length} spots of the meadow within 15 m of the outer wall: ${floors.join('; ')}; seen from neither ${looks.filter((q) => !q.seen.some(Boolean)).length}, and of these he can throw from ${free.length}: ${list.join('; ')}`);
      // THE MEADOW, every 2 m: what each hits from his post
      const G = WATCH.field;
      const grid: Vec3[] = [];
      for (let x = G.x0; x <= G.x1; x += 2) for (let z = G.z0; z <= G.z1; z += 2) if (off({ x, z }) > OUT && roomAt(x, z)) grid.push({ x, y: world.terrainHeight(x, z) + 1.1, z });
      const each = posts.map((f) => {
        const far = (q: Vec3) => dist(bowAt(f, Y + f.h, q), q);
        const hit = grid.filter((q) => far(q) <= 30 && world.lineOfSight(bowAt(f, Y + f.h, q), q)).sort((p, q) => far(p) - far(q));
        const near = hit[0];
        return `${f.name} ${hit.length}${near ? `, the nearest (${near.x}, ${near.z}), ${far(near).toFixed(1)} m from the bow and ${off(near).toFixed(1)} m from C` : ''}`;
      });
      console.log(`WATCH 14 seed ${seed}: of the meadow's ${grid.length} spots, 2 m apart, each can hit from his post: ${each.join('; ')}`);
    });

    // ---------------------------------------------------------------------------------------------- 15
    it('the reeds near the crossing are low: he looks over them to the tower', () => {
      const N = WATCH.reeds;
      // (the first two beds are the Watch's own; compared with the journey without it, no reed of the other beds is among them)
      const beds = N.beds.slice(0, 2);
      const reeds = missing(on.decor, without.decor).filter((d) => d.kind === 'reeds' && beds.some(([z, half]) => Math.abs(d.pos.z - z) <= half + 1.2));
      const near = reeds.filter((d) => Math.abs(d.pos.z - WATCH.stones.z) < 9);
      const tall = near.filter((d) => d.scale > 0.55);
      console.log(`WATCH 15 seed ${seed}: ${reeds.length} reeds in the new beds, ${near.length} within 9 m of z ${WATCH.stones.z}, the tallest of these at scale ${near.length ? Math.max(...near.map((d) => d.scale)).toFixed(2) : '-'}; ${tall.length} over 0.55`);
      expect(near.length).toBeGreaterThan(0);
      expect(tall.map((d) => `(${d.pos.x}, ${d.pos.z}) ${d.scale}`)).toEqual([]);
    });

    // ---------------------------------------------------------------------------------------------- the switch, the fork's own pieces
    it('without the fork there is no Watch at all: no tower, no meadow, the far bank as with the Watch switched off', () => {
      const noFork = (watch: boolean) => {
        GATES_FORK_ON.on = false;
        WATCH_ON.on = watch;
        try {
          expect(watchBuilt()).toBe(false);
          return buildJourney(seed);
        } finally { GATES_FORK_ON.on = WATCH_ON.on = true; }
      };
      const [asked, plain] = [noFork(true), noFork(false)];
      expect(asked.solids.filter(isWatch)).toEqual([]);
      expect((asked.paths ?? []).filter((p) => p.id.startsWith('watch'))).toEqual([]);
      expect(asked.zones.filter((z) => z.tag === 'far-bank').map((z) => [z.box.min.x, z.box.min.z, z.box.max.x, z.box.max.z])).toEqual(FAR_BANK_DENSE.map((b) => [...b]));
      // (trees where the Watch would have its meadow)
      const G = WATCH.field;
      const wood = asked.solids.filter((q) => q.tag === 'trunk' && mid(q)[0] > G.x0 && mid(q)[0] < G.x1 && mid(q)[1] > G.z0 && mid(q)[1] < G.z1).length;
      console.log(`WATCH switch seed ${seed}: without the fork ${wood} trunks where the meadow would be`);
      expect(wood).toBeGreaterThan(0);
      for (const [a, b] of [[asked, plain], [plain, asked]]) {
        expect(missing(a.solids, b.solids)).toEqual([]);
        expect(missing(a.decor, b.decor)).toEqual([]);
        expect(missing(a.zones, b.zones)).toEqual([]);
        expect(missing(a.paths ?? [], b.paths ?? [])).toEqual([]);
      }
      FAR_BANK_ON.on = false;
      try { expect(watchBuilt()).toBe(false); } finally { FAR_BANK_ON.on = true; }
      expect(watchBuilt()).toBe(true);
    });

    it("the Watch takes nothing of the fork's but what its meadow, its foot and its paths need", () => {
      const at3 = (v: number) => v.toFixed(3);
      /** what the fork built and the finished level no longer has */
      const lost = (L: Level) => {
        const fork = JOURNEY_PARTS.get(L)!.legs.flatMap((l) => l.late ?? []).find((a) => a.structures.checks.stones.some((q) => q.name === "the fork's stones"))!.structures;
        const solidKey = (q: Pick<Solid, 'tag' | 'box'>) => `${q.tag} ${[q.box.min.x, q.box.min.z, q.box.max.x, q.box.max.z].map(at3).join(' ')}`;
        const plantKey = (d: Pick<Level['decor'][number], 'kind' | 'pos'>) => `${d.kind} ${at3(d.pos.x)} ${at3(d.pos.z)}`;
        const [solids, plants] = [new Set(L.solids.map(solidKey)), new Set(L.decor.map(plantKey))];
        return {
          built: fork.solids.length + fork.decor.length,
          list: [
            ...fork.solids.filter((q) => !solids.has(solidKey(q))).map((q) => ({ what: solidKey(q), x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 })),
            ...fork.decor.filter((d) => !plants.has(plantKey(d))).map((d) => ({ what: plantKey(d), x: d.pos.x, z: d.pos.z })),
          ],
        };
      };
      // (what goes without the Watch too is not its doing)
      const before = new Set(lost(without).list.map((q) => q.what));
      const { built, list } = lost(on);
      const gone = list.filter((q) => !before.has(q.what));
      const side = on.paths!.find((p) => p.id === 'watch-side-path')!.points;
      const needed = (q: { x: number; z: number }) =>
        [WATCH.field, WATCH.foot].some((b) => q.x >= b.x0 && q.x <= b.x1 && q.z >= b.z0 && q.z <= b.z1) || side.some((p) => Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z)) <= WATCH.side.trees + 0.002);
      const wrong = gone.filter((q) => !needed(q)).map((q) => q.what);
      console.log(`WATCH fork seed ${seed}: of the fork's ${built} solids and plants the Watch takes ${gone.length}: ${gone.map((q) => q.what).join('; ') || 'none'}; not needed: ${wrong.join('; ') || 'none'}`);
      expect(wrong).toEqual([]);
      // (the red shrub its view from the left path once took)
      expect(on.decor.filter((d) => d.kind === 'maple' && d.tag === 'shrub' && Math.hypot(d.pos.x - 42.35, d.pos.z - 298.59) < 0.05).length).toBe(1);
    });

    // ---------------------------------------------------------------------------------------------- the left path (section 2 of the brief)
    it('the left path: its stones are plain hops, no reed stands on it, and THE REAL PLAYER sprints it and the side path both ways', () => {
      const stones = on.solids.filter((q) => q.tag === 'stepping-stone' && Math.abs(mid(q)[1] - WATCH.stones.z) < 1.3 && mid(q)[0] > 50 && mid(q)[0] < 90).sort((a, b) => mid(a)[0] - mid(b)[0]);
      const apart = stones.slice(1).map((q, i) => Math.hypot(mid(q)[0] - mid(stones[i])[0], mid(q)[1] - mid(stones[i])[1]));
      const step = stones.slice(1).map((q, i) => Math.abs(q.box.max.y - stones[i].box.max.y));
      expect(stones.length).toBeGreaterThanOrEqual(7);
      expect(Math.max(...apart)).toBeLessThanOrEqual(WATCH.stones.most + 0.002);
      expect(Math.max(...step)).toBeLessThanOrEqual(0.1);
      const reeds = on.decor.filter((d) => d.kind === 'reeds' && d.pos.x > 50 && d.pos.x < 100 && d.pos.z > 280 && d.pos.z < 340);
      expect(reeds.filter((d) => Math.abs(d.pos.z - WATCH.stones.z) < WATCH.reeds.offPath && d.pos.x > 60 && d.pos.x < 80)).toEqual([]);
      const failed: string[] = [];
      for (const id of ['gates-fork-left', 'watch-side-path']) {
        const l = on.paths!.find((p) => p.id === id)!.points.map((p): XZ => [p.x, p.z]).filter((_, i, all) => i % 3 === 0 || i === all.length - 1);
        for (const [dir, way] of [['there', l], ['back', [...l].reverse()]] as const) {
          const [x, z] = way[0];
          const s = stand({ x, y: ground(x, z) + 0.02, z }, yawTo({ x, z }, way[1]));
          let i = 1;
          let t = 0;
          for (; t < 60 * 20 && i < way.length && !s.hurt(); t++) {
            if (Math.hypot(way[i][0] - s.p.pos.x, way[i][1] - s.p.pos.z) < 1.4) { i++; continue; }
            s.step({ yaw: yawTo(s.p.pos, way[i]), down: ['forward', 'sprint'] });
          }
          console.log(`WATCH left path seed ${seed}: ${id}, ${dir}: ${(t * FIXED_DT).toFixed(1)} s${i < way.length ? ` STOPPED before ${i} of ${way.length}` : ''}`);
          if (i < way.length) failed.push(`${id}, ${dir}`);
        }
      }
      console.log(`WATCH left path seed ${seed}: ${stones.length} stones, at most ${Math.max(...apart).toFixed(2)} m apart, ${Math.max(...step).toFixed(2)} m of step`);
      expect(failed).toEqual([]);
    });
  }, 900_000);

// ------------------------------------------------------------------------------------------------ 16
describe('the Watch and the budget of leg 3', () => {
  it('on seeds 1, 2 and 3 leg 3 holds at most 1,600 solids; and how much scenery stands round any point of a path', () => {
    const over: string[] = [];
    for (const seed of [1, 2, 3]) {
      const level = buildJourney(seed);
      const solids = level.solids.filter((s) => s.leg === 3).length;
      const most = [60, 140].map((r) => ({ r, n: 0, at: '' }));
      for (const path of level.paths ?? [])
        // (`evenly` rounds the number of steps: asked for 5 m it never gives over 10)
        for (const [x, z] of evenly(path.points.map((p): XZ => [p.x, p.z]), 5)) {
          const n = most.map(() => 0);
          for (const d of level.decor) {
            const d2 = (d.pos.x - x) ** 2 + (d.pos.z - z) ** 2;
            most.forEach((m, i) => { if (d2 <= m.r * m.r) n[i]++; });
          }
          most.forEach((m, i) => { if (n[i] > m.n) Object.assign(m, { n: n[i], at: `${path.id} (${x.toFixed(0)}, ${z.toFixed(0)})` }); });
        }
      console.log(`WATCH 16 seed ${seed}: leg 3 has ${solids} solids of 1600; the most scenery ${most.map((m) => `within ${m.r} m ${m.n}, at ${m.at}`).join('; ')}`);
      if (solids > 1600) over.push(`seed ${seed}: ${solids}`);
    }
    expect(over).toEqual([]);
  }, 1_200_000);
});

// ------------------------------------------------------------------------------------------------ 17
describe('the Watch: the trodden path to the stair, on the level as shipped', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: it is clear and level, its lanterns stand beside it and are seen from the crossing and the meadow, and THE REAL PLAYER runs and sprints it up to the landing`, () => {
      const level = buildJourney(seed);
      const world = new Sim(level).physics;
      const Y = world.terrainHeight(C.x, C.z);
      const path = level.paths!.find((p) => p.id === 'watch-stair-path')!;
      const line = path.points.map((p): XZ => [p.x, p.z]);
      const end = line[line.length - 1];
      const fine = evenly(line, 0.05);
      const heading = (x: number, z: number) => (Math.atan2(x - C.x, z - C.z) * 180) / Math.PI;
      const bad: string[] = [];
      expect(Math.hypot(line[0][0] - 80, line[0][1] - 300)).toBeLessThan(0.01);
      for (const p of path.points) expect(Math.abs(p.y - world.terrainHeight(p.x, p.z))).toBeLessThan(0.01);

      // WHAT STANDS BESIDE IT, from its middle line to the thing's face (not what hangs higher than 2.5 m over it: the stair's free part)
      const [xs, zs] = [line.map((q) => q[0]), line.map((q) => q[1])];
      const round = level.solids.filter((q) => q.box.max.x > Math.min(...xs) - 3 && q.box.min.x < Math.max(...xs) + 3 && q.box.max.z > Math.min(...zs) - 3 && q.box.min.z < Math.max(...zs) + 3);
      const least = { wall: Infinity, fence: Infinity, trunk: Infinity };
      for (const [x, z] of fine) {
        const floor = world.terrainHeight(x, z);
        for (const q of round) {
          const b = q.box;
          if (b.max.y < floor || b.min.y > floor + 2.5) continue;
          const d = q.shape === 'cylinder' ? Math.hypot(mid(q)[0] - x, mid(q)[1] - z) - wide(q) / 2 : Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
          // (the first treads, where it ends)
          const a = heading(...mid(q));
          if (q.tag === 'watch-step' && a > 85 && a < WATCH.stair.one.from && b.max.y < Y + 1 && Math.hypot(end[0] - x, end[1] - z) < 1) continue;
          const kind = q.tag === 'trunk' ? 'trunk' : q.tag === 'watch-fence' ? 'fence' : 'wall';
          if (kind !== 'wall' || isWatch(q)) least[kind] = Math.min(least[kind], d);
          if (d < (kind === 'trunk' ? 1.1 : 0.55)) bad.push(`${q.tag ?? q.material} ${d.toFixed(2)} m from (${x.toFixed(1)}, ${z.toFixed(1)})`);
        }
      }

      // BEHIND THE TOWER: 2 m between the stair's outer wall and the fence (the captain: nobody is caught there running from an arrow)
      const gap = Math.min(...level.solids.filter((q) => q.tag === 'watch-fence').map(({ box: b }) => Math.hypot(Math.max(b.min.x - C.x, 0, C.x - b.max.x), Math.max(b.min.z - C.z, 0, C.z - b.max.z)))) - OUT;
      if (gap < 1.98) bad.push(`only ${gap.toFixed(2)} m between the tower and the fence`);

      // ITS SLOPE along, every half metre
      const half = evenly(line, 0.5);
      const slopes = half.slice(1).map((q, i) => Math.abs(world.terrainHeight(...q) - world.terrainHeight(...half[i])) / Math.hypot(q[0] - half[i][0], q[1] - half[i][1]));
      const steepest = Math.max(...slopes);
      if (steepest > 0.3) { const [x, z] = half[slopes.indexOf(steepest)]; bad.push(`a slope of ${steepest.toFixed(2)} at (${x.toFixed(1)}, ${z.toFixed(1)})`); }

      // ITS LANTERNS (no solid of their own: 0.74 m across as drawn): on dry ground, beside it, in no slow box
      const L = 0.37;
      const lamps = WAY_LAMPS.map(([x, z]) => level.decor.filter((d) => d.kind === 'stoneLantern' && Math.hypot(d.pos.x - x, d.pos.z - z) < 0.01));
      expect(lamps.map((l) => l.length)).toEqual([1, 1]);
      const beside = lamps.map(([{ pos }]) => Math.min(...fine.map(([x, z]) => Math.hypot(pos.x - x, pos.z - z))) - path.width / 2 - L);
      lamps.forEach(([{ pos }], i) => {
        const name = i ? "the foot's lantern" : "the bend's lantern";
        if (beside[i] < 0.4 || beside[i] > 2) bad.push(`${name} ${beside[i].toFixed(2)} m from the path's edge`);
        if (Math.abs(pos.y - world.terrainHeight(pos.x, pos.z)) > 0.01) bad.push(`${name} not on the ground`);
        if ([[0, 0], [L, 0], [-L, 0], [0, L], [0, -L]].some(([dx, dz]) => world.waterAt(pos.x + dx, pos.z + dz))) bad.push(`${name} in the water`);
        for (const { id, box: b, dense } of level.zones) if (dense && pos.x > b.min.x - L && pos.x < b.max.x + L && pos.z > b.min.z - L && pos.z < b.max.z + L) bad.push(`${name} in slow zone ${id}`);
      });

      // THE BEND's LANTERN IS SEEN, 1.5 m over its foot, from 2.2 m over the crossing and over the meadow
      const flame = { ...lamps[0][0].pos, y: lamps[0][0].pos.y + 1.5 };
      for (const [name, x, z] of [['the crossing', 76, 314.8], ['the meadow', 83, 286]] as const) {
        const hit = world.raycast({ x, y: world.groundHeight(x, z).y + 2.2, z }, flame);
        if (hit) bad.push(`from ${name} ${hit.solid ? hit.solid.tag ?? hit.solid.material : 'the ground'} hides the bend's lantern, at (${hit.point.x.toFixed(1)}, ${hit.point.y.toFixed(1)}, ${hit.point.z.toFixed(1)})`);
      }

      // THE REAL PLAYER, along its points and on up the first flight
      const way: XZ[] = [...line, ...watchRing(97, -45, 5.8, 0.8).map((a) => watchAt(a, 5.8))];
      const rng = new Rng(17);
      const rows: string[] = [];
      let still = 0;
      for (const sprint of [false, true]) {
        let done = 0;
        for (let k = 0; k < 10; k++) {
          const [ex, ez] = [line[1][0] - line[0][0], line[1][1] - line[0][1]];
          const shift = rng.range(-0.5, 0.5) / Math.hypot(ex, ez);
          const [x, z] = [line[0][0] + ez * shift, line[0][1] - ex * shift];
          const sim = new Sim(level);
          const p = createPlayer({ spawn: { x, y: world.groundHeight(x, z).y + 0.02, z }, yaw: yawTo({ x, z }, line[1]), autoRespawn: false });
          sim.add(p);
          let hurt = false;
          sim.events.on('playerReturned', () => { hurt = true; });
          sim.events.on('playerDied', () => { hurt = true; });
          for (let t = 0; t < 20; t++) sim.step(inp({}), FIXED_DT);
          const hearts = p.health.hp;
          let [i, there, longest, since] = [0, false, 0, 0];
          let spot: XZ = [p.pos.x, p.pos.z];
          for (let t = 0; t < 60 * 40 && !there && !hurt; t++) {
            while (i < way.length - 1 && Math.hypot(way[i][0] - p.pos.x, way[i][1] - p.pos.z) < 0.9) i++;
            sim.step(inp({ yaw: yawTo(p.pos, way[i]) + rng.range(-0.05, 0.05), down: sprint ? ['forward', 'sprint'] : ['forward'] }), FIXED_DT);
            // (a standstill: within 0.25 m of one spot)
            if (Math.hypot(p.pos.x - spot[0], p.pos.z - spot[1]) > 0.25) { spot = [p.pos.x, p.pos.z]; since = 0; }
            else longest = Math.max(longest, (since += FIXED_DT));
            if (p.health.hp < hearts) hurt = true;
            // (on the landing: past the first flight's last tread, at the low floor's height)
            there = p.motor.grounded && Math.abs(p.pos.y - Y - F.low) < 0.1 && off(p.pos) < OUT && heading(p.pos.x, p.pos.z) < WATCH.stair.one.to - 2 && heading(p.pos.x, p.pos.z) > WATCH.stair.two.from;
          }
          still = Math.max(still, longest);
          if (there && !hurt && longest <= 0.5) done++;
          else bad.push(`${sprint ? 'sprinting' : 'running'}, try ${k}: ${hurt ? 'hurt, ' : ''}${there ? 'there' : `before ${i} of ${way.length}`}, still for ${longest.toFixed(2)} s, at (${p.pos.x.toFixed(1)}, Y+${(p.pos.y - Y).toFixed(1)}, ${p.pos.z.toFixed(1)})`);
        }
        rows.push(`${sprint ? 'sprinting' : 'running'} ${done} of 10`);
      }
      console.log(`WATCH 17 seed ${seed}: the path to the stair, ${line.length} points: from its middle line to the tower ${least.wall.toFixed(2)} m, to the fence ${least.fence.toFixed(2)} m, to a trunk ${Number.isFinite(least.trunk) ? `${least.trunk.toFixed(2)} m` : 'over 3 m'}; the steepest ${steepest.toFixed(2)}; from its edge to the lanterns ${beside.map((d) => d.toFixed(2)).join(' and ')} m; up to the landing ${rows.join(', ')}, the longest standstill ${still.toFixed(2)} s; ${bad.length} bad ${bad.slice(0, 4).join('; ')}`);
      expect(bad).toEqual([]);
    }, 900_000);
});
