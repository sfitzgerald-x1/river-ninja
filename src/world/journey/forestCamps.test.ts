// THE CAMPS, THE BLUES AND THE LONE RONIN IN THE BAMBOO MAZE on the finished journey (`forestCamps.ts`): who stands where, with the switches
// off and on. The list is written out here again, from the plan, so that a slip in the data fails. Seeds 1 to 3.
// Rows 3 to 8 are measured with all twelve on the level.
import { beforeAll, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { box3, forwardFromYaw, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { STRETCH_OF } from '../stretch';
import { FOREST_CAMPS_OF, placeForestCamps } from './forestCamps';
import { FOREST_CAMPS } from './forestCampsOn';
import { FOREST_HUNT, huntReach, inPolygon } from './forestHunt';

const T = 900_000;
type Rect = { x0: number; x1: number; z0: number; z1: number };
type Man = { id: number; group: number; watch: string; cls: 'blade' | 'heavy' | 'wanderer'; x: number; z: number; to: [number, number]; ground?: Rect };
const LIST: Man[] = [
  { id: 2440, group: 460, watch: 'camp 1', cls: 'blade', x: -24, z: 598, to: [-25, 584] },
  { id: 2441, group: 460, watch: 'camp 1', cls: 'blade', x: -18, z: 594, to: [-14, 609] },
  { id: 2442, group: 461, watch: 'camp 2', cls: 'blade', x: 28, z: 640.5, to: [9, 641] },
  { id: 2443, group: 461, watch: 'camp 2', cls: 'blade', x: 25, z: 643.5, to: [25, 630] },
  { id: 2444, group: 461, watch: 'camp 2', cls: 'blade', x: 28, z: 636.5, to: [42, 641] },
  { id: 2445, group: 462, watch: 'camp 3', cls: 'heavy', x: 95, z: 612.5, to: [90, 628] },
  { id: 2446, group: 462, watch: 'camp 3', cls: 'blade', x: 97, z: 612, to: [92, 625] },
  { id: 2447, group: 463, watch: 'blue 1', cls: 'heavy', x: -8, z: 577, to: [10, 576] },
  { id: 2448, group: 464, watch: 'blue 2', cls: 'heavy', x: 66, z: 630, to: [56, 642] },
  { id: 2449, group: 465, watch: 'ronin 1', cls: 'wanderer', x: 7, z: 593.3, to: [-3, 597], ground: { x0: 1, x1: 20, z0: 590.5, z1: 612 } },
  { id: 2450, group: 466, watch: 'ronin 2', cls: 'wanderer', x: -12.8, z: 645.3, to: [-20, 645], ground: { x0: -22, x1: 8, z0: 634, z1: 657 } },
  { id: 2451, group: 467, watch: 'ronin 3', cls: 'wanderer', x: 59.9, z: 583.1, to: [58, 576], ground: { x0: 47, x1: 73, z0: 566, z1: 604 } },
];
/** calm sight (m) */
const SIGHT = { blade: 16, heavy: 14, wanderer: 18 };
const HALF_ANGLE = 50;
const RONIN = LIST.filter((m) => m.ground) as (Man & { ground: Rect })[];
const WATCHES = [...new Set(LIST.map((m) => m.watch))];

const withSwitches = <R>(on: boolean, short: boolean, run: () => R): R => {
  const was = { ...FOREST_CAMPS };
  try {
    Object.assign(FOREST_CAMPS, { on, roninOnShortWay: short });
    return run();
  } finally {
    Object.assign(FOREST_CAMPS, was);
  }
};
const ours = (e: EnemySpawn) => LIST.some((m) => m.id === e.id || m.group === e.groupId);
const listed = (L: Level) => (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.kind === 'enemy' && LIST.some((m) => m.id === r.id));
const toRect = (r: Rect, x: number, z: number) => Math.hypot(Math.max(0, r.x0 - x, x - r.x1), Math.max(0, r.z0 - z, z - r.z1));
const between = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.z0 - b.z1, b.z0 - a.z1));
const least = <A>(xs: readonly A[], f: (a: A) => number) => Math.min(...xs.map(f));

for (const seed of [1, 2, 3])
  describe(`the camps in the bamboo maze, seed ${seed}`, () => {
    let off: Level;
    let eleven: Level;
    let L: Level;
    let ph: PhysicsWorld;
    let hf: Heightfield;
    const log = (s: string) => console.log(`CAMPS seed ${seed}: ${s}`);
    const spawnOf = (m: Man) => L.spawns.enemies.find((e) => e.id === m.id)!;
    beforeAll(() => {
      off = withSwitches(false, false, () => buildJourney(seed));
      eleven = withSwitches(true, false, () => buildJourney(seed));
      L = withSwitches(true, true, () => buildJourney(seed));
      ph = new PhysicsWorld(L);
      hf = new Heightfield(L.terrain);
    }, T);

    it('1. off: nobody of them, and the call leaves the level alone', () => {
      const found = off.spawns.enemies.filter(ours).map((e) => e.id);
      log(`off: ${off.spawns.enemies.length} enemies, ${found.length} of the list, ${listed(off).length} in the record`);
      expect(found).toEqual([]);
      expect(listed(off)).toEqual([]);
      expect(FOREST_CAMPS_OF.has(off)).toBe(false);
      // (the ronin's own switch counts for nothing without the first)
      const stretch = STRETCH_OF.get(off)!;
      const text = () => JSON.stringify([off, stretch]);
      const before = text();
      withSwitches(false, true, () => placeForestCamps(off, stretch));
      expect(text() === before, 'the level and the record unchanged').toBe(true);
    }, T);

    it('2. on: exactly the list, eleven or twelve; everybody else unchanged; no number taken twice', () => {
      for (const [name, lv, men] of [['without ronin 3', eleven, LIST.filter((m) => m.id !== 2451)], ['with ronin 3', L, LIST]] as const) {
        const got = lv.spawns.enemies.filter(ours);
        log(`on, ${name}: ${got.length} of the list among ${lv.spawns.enemies.length} enemies: ${got.map((e) => `#${e.id} (${e.pos.x}, ${e.pos.y}, ${e.pos.z})`).join(' ')}`);
        expect(men.length).toBe(name === 'with ronin 3' ? 12 : 11);
        expect(got.map((e) => e.id)).toEqual(men.map((m) => m.id));
        got.forEach((e, i) => {
          const m = men[i];
          const { pos, yaw, ...rest } = e;
          const g = m.ground;
          // (these fields and no other: no patrol, no ambush)
          expect(rest).toEqual({ leg: 4, id: m.id, kind: 'ninja', class: m.cls, groupId: m.group, ...(g ? { ground: [box3(g.x0, 50, g.z0, g.x1, 80, g.z1)] } : {}) });
          expect([pos.x, pos.z], `#${m.id}: his post`).toEqual([m.x, m.z]);
          expect(Math.abs(yaw - yawOf({ x: m.to[0] - m.x, y: 0, z: m.to[1] - m.z })), `#${m.id}: the way he faces`).toBeLessThan(0.001);
        });
        expect(JSON.stringify(lv.spawns.enemies.filter((e) => !ours(e))) === JSON.stringify(off.spawns.enemies), 'everybody else unchanged').toBe(true);
        expect(new Set(lv.spawns.enemies.map((e) => e.id)).size, 'every id once').toBe(lv.spawns.enemies.length);
        expect(listed(lv)).toEqual(men.map((m) => ({ kind: 'enemy', id: m.id, by: 'the camps in the bamboo maze', added: true })));
        expect(FOREST_CAMPS_OF.get(lv)).toEqual(men.map(({ id, group, watch }) => ({ id, group, watch })));
      }
      // a number somebody has: an error that names him, and nobody placed
      const one = off.spawns.enemies[0];
      for (const [taken, says] of [[{ ...one, id: 2451 }, /id 2451 .*enemy 2451/], [{ ...one, id: 9998, groupId: 463 }, /group 463 .*enemy 9998/]] as const) {
        const lv: Level = { ...off, spawns: { ...off.spawns, enemies: [taken] } };
        expect(() => withSwitches(true, false, () => placeForestCamps(lv, { ...STRETCH_OF.get(off)!, replaced: [] }))).toThrow(says);
        expect(lv.spawns.enemies.length).toBe(1);
      }
    }, T);

    it('3. room: on the ground, no steeper than 25 degrees, a body stands free; a ronin inside his own ground', () => {
      const bad: string[] = [];
      const lines: string[] = [];
      for (const m of LIST) {
        const { pos } = spawnOf(m);
        const under = ph.groundHeight(pos.x, pos.z, pos.y + 1);
        const gap = Math.abs(pos.y - hf.height(pos.x, pos.z));
        const slope = hf.slopeDeg(pos.x, pos.z);
        // (on a slope a body rests on the highest ground under it, the points `isFree` asks)
        let foot = hf.height(pos.x, pos.z);
        for (const dx of [-0.45, 0.45]) for (const dz of [-0.45, 0.45]) foot = Math.max(foot, hf.height(pos.x + dx, pos.z + dz));
        const body = box3(pos.x - 0.5, foot + 0.02, pos.z - 0.5, pos.x + 0.5, foot + 0.02 + 2.05, pos.z + 0.5);
        lines.push(`#${m.id} ${slope.toFixed(1)}°`);
        if (gap > 0.1 || under.solid) bad.push(`#${m.id}: ${gap.toFixed(2)} m off the ground${under.solid ? `, on #${under.solid.id} ${under.solid.tag ?? ''}` : ''}`);
        if (slope > 25) bad.push(`#${m.id}: ${slope.toFixed(1)}° steep`);
        if (!ph.isFree(body)) bad.push(`#${m.id}: no room, ${ph.querySolids(body).map((s) => `#${s.id} ${s.tag ?? ''}`).join(', ') || 'the ground'}`);
        if (m.ground && toRect(m.ground, pos.x, pos.z) > 0) bad.push(`#${m.id}: his post outside his ground`);
      }
      log(`room: ${lines.join(' ')}; ${bad.length} faults`);
      expect(bad).toEqual([]);
    });

    it('4. the hunt: all inside its bounds, none of them its own; no hunter close to a camp', () => {
      const hunt = L.hunts!.find((q) => q.id === FOREST_HUNT.id)!;
      const hunters = L.spawns.enemies.filter((e) => e.ambush?.hunt === FOREST_HUNT.id);
      const outside = LIST.filter((m) => !inPolygon(hunt.bounds, spawnOf(m).pos.x, spawnOf(m).pos.z)).map((m) => m.id);
      const camps = [{ n: 'J3', x: -21, z: 596, r: 7 }, { n: 'K2', x: 23, z: 638.3, r: 7 }, { n: 'C3', x: 95, z: 612.5, r: 8.5 }].map((c) => ({ ...c, d: least(hunters, (e) => Math.hypot(e.pos.x - c.x, e.pos.z - c.z)) }));
      log(`the hunt: ${outside.length} outside its bounds; ${hunters.length} hunters, the nearest to ${camps.map((c) => `${c.n} ${c.d.toFixed(1)} m (at least ${c.r + 8})`).join(', ')}`);
      expect(hunters.length).toBeGreaterThan(0);
      expect(outside).toEqual([]);
      expect(LIST.filter((m) => spawnOf(m).ambush).map((m) => m.id)).toEqual([]);
      for (const c of camps) expect(c.d, c.n).toBeGreaterThanOrEqual(c.r + 8);
    });

    it('5. the quiet places stay quiet: the glade, the lookout, the way into the dugout, the side of the graveyard', () => {
      const bad: string[] = [];
      const near = { glade: Infinity, crag: Infinity, dugout: Infinity };
      for (const m of LIST) {
        const { x, z } = spawnOf(m).pos;
        const glade = Math.hypot(x + 52.5, z - 614) - 8;
        const crag = toRect({ x0: 51.9, x1: 55.9, z0: 656.5, z1: 660.5 }, x, z);
        const dugout = least([[-37, 650], [-40.5, 652.6], [-44.2, 653.3], [-50, 648]], ([a, b]) => Math.hypot(x - a, z - b));
        near.glade = Math.min(near.glade, glade);
        near.crag = Math.min(near.crag, crag);
        near.dugout = Math.min(near.dugout, dugout);
        if (glade <= SIGHT[m.cls] || (m.cls === 'wanderer' && glade < 25)) bad.push(`#${m.id}: ${glade.toFixed(1)} m from the glade`);
        if (crag < 26) bad.push(`#${m.id}: ${crag.toFixed(1)} m from the lookout`);
        if (dugout < 24) bad.push(`#${m.id}: ${dugout.toFixed(1)} m from the way into the dugout`);
        if (x > 80 && z < 610) bad.push(`#${m.id}: on the side of the graveyard`);
      }
      log(`quiet places: nearest to the glade ${near.glade.toFixed(1)} m, the lookout ${near.crag.toFixed(1)} m, the dugout ${near.dugout.toFixed(1)} m; ${bad.length} faults`);
      expect(bad).toEqual([]);
    });

    it('6. the exit of the Hollow Ronin: no post and no ground of a ronin within 24 m', () => {
      const exit = L.checkpoints.find((c) => c.bossExit === 3);
      log(exit ? `exit #${exit.id} at (${exit.pos.x}, ${exit.pos.z})` : 'NO EXIT');
      if (!exit) throw new Error('no checkpoint with bossExit 3 on this level: nothing to measure from');
      const from = (x: number, z: number) => Math.hypot(x - exit.pos.x, z - exit.pos.z);
      const posts = LIST.map((m) => ({ m, d: from(spawnOf(m).pos.x, spawnOf(m).pos.z) }));
      const grounds = RONIN.map((m) => {
        let d = Infinity;
        for (const b of spawnOf(m).ground!) for (let x = b.min.x; x <= b.max.x + 1e-9; x += 0.5) for (let z = b.min.z; z <= b.max.z + 1e-9; z += 0.5) d = Math.min(d, from(x, z));
        return { m, d };
      });
      log(`from the exit: posts ${posts.map((p) => `#${p.m.id} ${p.d.toFixed(1)}`).join(' ')}; grounds ${grounds.map((p) => `${p.m.watch} ${p.d.toFixed(1)}`).join(', ')}`);
      expect(posts.filter((p) => p.d <= 24).map((p) => p.m.id)).toEqual([]);
      expect(grounds.filter((p) => p.d < 24).map((p) => p.m.id)).toEqual([]);
    });

    it('7. one fight at a time: no place that two calm groups can both see', () => {
      // (wide: the foot of the climb too, which the bounds of the hunt leave out)
      const reach = huntReach(L, true);
      const eyes = LIST.map((m) => {
        const { pos, yaw } = spawnOf(m);
        return { watch: WATCHES.indexOf(m.watch), range: SIGHT[m.cls], eye: { x: pos.x, y: pos.y + 1.6, z: pos.z }, f: forwardFromYaw(yaw) };
      });
      const cos = Math.cos((HALF_ANGLE * Math.PI) / 180);
      const pairs = new Map<string, { n: number; first: string }>();
      WATCHES.forEach((a, i) => WATCHES.slice(i + 1).forEach((b) => pairs.set(`${a} + ${b}`, { n: 0, first: '' })));
      let points = 0;
      for (let x = -62; x <= 116; x++)
        for (let z = 562; z <= 658; z++) {
          // (a bridge's planks count too: the water under the first one is too deep for `huntReach`)
          const g = ph.groundHeight(x, z, hf.height(x, z) + 6);
          const deck = g.solid?.tag === 'bridge';
          if (!deck && !reach.has(x, z)) continue;
          points++;
          const y = deck ? g.y : ph.groundHeight(x, z, hf.height(x, z) + 1).y;
          const seen = new Set<number>();
          for (const e of eyes) {
            const [dx, dz] = [x - e.eye.x, z - e.eye.z];
            const d = Math.hypot(dx, dz);
            if (seen.has(e.watch) || d > e.range || (d > 0.3 && (dx * e.f.x + dz * e.f.z) / d < cos)) continue;
            if ([1.6, 0.9].some((h) => ph.lineOfSight(e.eye, { x, y: y + h, z }))) seen.add(e.watch);
          }
          const by = [...seen].sort((a, b) => a - b);
          by.forEach((a, i) =>
            by.slice(i + 1).forEach((b) => {
              const p = pairs.get(`${WATCHES[a]} + ${WATCHES[b]}`)!;
              if (!p.n++) p.first = `(${x}, ${z})`;
            }),
          );
        }
      log(`seen by two groups, of ${points} points: ${[...pairs].map(([k, p]) => `${k} ${p.n}${p.n ? ` first ${p.first}` : ''}`).join('; ')}`);
      expect(points).toBeGreaterThan(0);
      expect([...pairs].filter(([, p]) => p.n).map(([k, p]) => `${k}: ${p.n}, first ${p.first}`)).toEqual([]);
    }, T);

    it('8. the grounds of the ronin: none overlaps another, none within 16 m of the post of another group', () => {
      const rectOf = (m: Man): Rect => {
        const [b] = spawnOf(m).ground!;
        return { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z };
      };
      const apart = RONIN.flatMap((a, i) => RONIN.slice(i + 1).map((b) => ({ k: `${a.watch} / ${b.watch}`, d: between(rectOf(a), rectOf(b)) })));
      const posts = RONIN.flatMap((r) => LIST.filter((m) => m.group !== r.group).map((m) => ({ k: `${r.watch} to #${m.id} ${m.watch}`, d: toRect(rectOf(r), spawnOf(m).pos.x, spawnOf(m).pos.z) })));
      log(`the ronin grounds: ${apart.map((p) => `${p.k} ${p.d.toFixed(1)} m`).join(', ')}; ${posts.map((p) => `${p.k} ${p.d.toFixed(1)} m`).join(', ')}`);
      expect(apart.filter((p) => p.d <= 0)).toEqual([]);
      expect(posts.filter((p) => p.d < 16)).toEqual([]);
    });
  });
