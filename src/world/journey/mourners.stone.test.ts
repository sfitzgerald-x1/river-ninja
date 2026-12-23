// A MEASUREMENT, NOT A TEST (never merged): where may the tall stone at (118.3, 563.6) stand so that nobody is safe from the white ninja at the
// back of the hollow? Every half metre of it, five tries for each place, each try another man (id: his speed, cooldown and dice). It prints,
// and fails only when it measured nothing. The helpers are those of `mourners.sweep.test.ts`.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { forwardFromYaw } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createCombatKit } from '../../mechanics/combat';
import { createPhantom, type PhantomActor } from '../../mechanics/phantom';
import { EVADED } from '../../mechanics/shared/damage';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { realPlayer } from '../realTries.testkit';
import { STRETCH_OF } from '../stretch';
import { inMourners, MOURNERS, MOURNERS_OF, mournersAfterStretch, type Gravestone } from './mourners';

const SEED = 1;
const T = 1_800_000;
type XZ = readonly [x: number, z: number];
const SECOND = Math.round(1 / FIXED_DT);
const [TRIES, WHITE_SECONDS] = [5, 30];
const STONE: XZ = [118.3, 563.6];
/** the places he was never struck at so far, on the grid or not */
const KNOWN: readonly XZ[] = [[120, 559], [120, 561], [121, 564], [120.6, 564.6]];

/** `to`: where the stone stands; null: it is gone */
interface Layout { name: string; stones: (list: readonly Gravestone[]) => readonly Gravestone[]; to: XZ | null }
const layout = (name: string, to: XZ | null): Layout => ({
  name,
  to,
  stones: (list) => {
    const s = list.find((g) => g.x === STONE[0] && g.z === STONE[1]);
    if (!s) throw new Error('no such stone');
    return to ? list.map((g) => (g === s ? { ...g, x: to[0], z: to[1] } : g)) : list.filter((g) => g !== s);
  },
});
const LAYOUTS: readonly Layout[] = [
  layout('as it is', STONE),
  layout('gone', null),
  ...([[118.5, 564.3], [118.2, 564.5], [118.8, 564.1], [117.7, 563.6], [117.7, 563.2], [118.5, 563.3]] as XZ[]).map((to) => layout(`at (${to[0]}, ${to[1]})`, to)),
];

// ---------------------------------------------------------------- the level (as in the fight's test)
/** the hollow's floor, row by row: [z, the farthest x] */
const HOLLOW = [[552, 112], [554, 116], [556, 118], [558, 122], [560, 122], [562, 122], [564, 122], [566, 122], [568, 118], [570, 116], [572, 114], [574, 112]];
/** `f` with the place on, the five off and the layout's stones, and everything put back whatever happens */
function switched<R>(layout: Layout, f: () => R): R {
  const was = { on: MOURNERS.on, guards: MOURNERS.guards };
  const graves = MOURNERS.graves as { stones: readonly Gravestone[] };
  const list = graves.stones;
  try {
    graves.stones = layout.stones(list);
    Object.assign(MOURNERS, { on: true, guards: false });
    return f();
  } finally {
    graves.stones = list;
    Object.assign(MOURNERS, was);
  }
}
/** the missing hollow, where World Terrain's is not on this branch */
function lower(L: Level): void {
  const t = L.terrain;
  const i = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
  for (const [z, reach] of HOLLOW) for (let x = 112; x <= reach; x += 2) t.heights[i(x, z)] = t.heights[i(110, z)];
}
const built = (layout: Layout): Level =>
  switched(layout, () => {
    const L = buildJourney(SEED);
    if (MOURNERS_OF.get(L)?.missing === 'hollow') {
      lower(L);
      mournersAfterStretch(L, JOURNEY_PARTS.get(L)!, STRETCH_OF.get(L));
    }
    const r = MOURNERS_OF.get(L);
    if (!r || r.missing) throw new Error(`the graveyard was not built: ${r?.missing ?? 'no record'}`);
    return L;
  });

const dist = (a: XZ, b: XZ): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const say = ([x, z]: XZ): string => `(${x.toFixed(1)}, ${z.toFixed(1)})`;

describe('one stone at the back of the hollow, and who is safe behind it', () => {
  for (const lay of LAYOUTS)
    it(lay.name, () => {
      const began = Date.now();
      const print = (line: string) => console.log(`STONE ${lay.name}: ${line}`.slice(0, 900));
      const L = built(lay);
      const hf = new Heightfield(L.terrain);
      const feet = ([x, z]: XZ, up = 0) => ({ x, y: hf.height(x, z) + up, z });
      if (lay.to) {
        const under = [-0.22, 0.22].flatMap((a) => [-0.31, 0.31].map((b) => hf.height(lay.to![0] + a, lay.to![1] + b)));
        print(`the ground under it: ${hf.slopeDeg(...lay.to).toFixed(0)} degrees, ${(Math.max(...under) - Math.min(...under)).toFixed(2)} m from its lowest to its highest corner`);
      }
      const sim = new Sim({ ...L, solids: [...L.solids], zones: [...L.zones], spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });
      const { p } = realPlayer(sim);
      const cuts = new Set<number>();
      p.receiveHit = (hit) => (cuts.add(hit.attackerId), EVADED);
      const ctx = () => sim.context(emptyInput(), FIXED_DT);
      const his = (): XZ => [p.pos.x, p.pos.z];
      const setDown = (q: XZ): void => {
        p.respawn(feet(q, 0.05), ctx());
        for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
      };
      const stands = (q: XZ) => hf.slopeDeg(...q) <= MAX_WALK_SLOPE_DEG && sim.physics.querySolids(bodyBox({ pos: feet(q, 0.05), radius: BODY_SIZE.player.radius + 0.02, height: BODY_SIZE.player.height })).length === 0;
      const grid: XZ[] = [...KNOWN];
      for (let x = 114; x <= 122; x += 0.5) for (let z = 555; z <= 570; z += 0.5) if (!KNOWN.some((q) => q[0] === x && q[1] === z)) grid.push([x, z]);
      const places = grid.map((at, n) => ({ at, n })).filter(({ at }) => {
        if (!inMourners(...at) || !stands(at)) return false;
        setDown(at);
        return p.body.mode === 'ground' && p.body.grounded && !p.body.groundSolid && dist(his(), at) < 0.3;
      });
      const post = MOURNERS.five.find((m) => m.name === 'phantom')!;
      const missed = new Map<number, string[]>();
      let [strikes, uncut, slowest] = [0, 0, 0];
      for (const { at, n } of places)
        for (let t = 0; t < TRIES; t++) {
          setDown(at);
          const id = 20_000 + n * TRIES + t;
          const g = createPhantom({ id, kind: 'ninja', class: 'phantom', pos: feet([post.x, post.z]), yaw: post.yaw, groupId: id }, sim.level, { shuriken: createCombatKit().shuriken }) as PhantomActor;
          sim.add(g);
          // (he looks another way in each try: the white ninja keeps out of the camera's view)
          const yaw = t * 2.4;
          const f = forwardFromYaw(yaw);
          let [first, was] = [-1, 'none'];
          for (let k = 0; k < WHITE_SECONDS * SECOND && first < 0; k++) {
            sim.step({ ...emptyInput(), cameraYaw: yaw, cameraPos: { x: p.pos.x - f.x * 4.5, y: p.pos.y + 2.4, z: p.pos.z - f.z * 4.5 } }, FIXED_DT);
            if (dist(his(), at) > 0.5) p.teleport(feet(at, 0.02), ctx());
            const d = g.debug();
            if (d.awareness !== 'alert') g.notice(ctx(), { ...p.pos }, 'group');
            if (d.seq === 'recover' && was !== 'recover') first = k + 1;
            was = d.seq;
          }
          if (first < 0) missed.set(n, [...(missed.get(n) ?? []), `${say([g.pos.x, g.pos.z])} ${g.debug().seq}`]);
          else {
            strikes++;
            slowest = Math.max(slowest, first);
            if (!cuts.has(id)) uncut++;
          }
          g.retire(ctx());
          const i = sim.actors.indexOf(g);
          if (i >= 0) sim.actors.splice(i, 1);
        }
      const bad = places.filter((c) => missed.has(c.n)).sort((a, b) => missed.get(b.n)!.length - missed.get(a.n)!.length);
      const all = bad.filter((c) => missed.get(c.n)!.length === TRIES).length;
      print(`${places.length} places, ${TRIES} tries each: ${bad.length} places with a try without any strike in ${WHITE_SECONDS} s, ${all} of them in every try; ${strikes} strikes, the slowest after ${(slowest * FIXED_DT).toFixed(1)} s, ${uncut} that did not reach him`);
      print(`the known places: ${KNOWN.map((q) => { const c = places.find((k) => k.at === q); return `${say(q)} ${c ? `${missed.get(c.n)?.length ?? 0} of ${TRIES} missed` : 'nobody stands there'}`; }).join(', ')}`);
      for (const c of bad.slice(0, 20)) print(`no strike at ${say(c.at)}: ${missed.get(c.n)!.length} of ${TRIES} tries; he last at ${missed.get(c.n)!.join(', ')}`);
      print(`took ${((Date.now() - began) / 1000).toFixed(0)} s`);
      expect(places.length, 'places').toBeGreaterThanOrEqual(80);
      expect(strikes, 'strikes').toBeGreaterThan(0);
    }, T);
});
