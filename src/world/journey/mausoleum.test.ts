// THE OLD MAUSOLEUM (./mausoleum.ts), seeds 1-3: only added, its slide-off tops within the level's rules, the way up to the door and back walked
// by the real player, nobody held on its roof, and nothing in the cove disturbed.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Level, type Solid } from '../../core/contract';
import { boxContainsXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld, solidOverlaps } from '../../core/physics';
import { Sim } from '../../core/sim';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { capStops, realPlayer } from '../realTries.testkit';
import { capExitProblems, capUnder, SLIDE_TOP_MAX_WIDTH, slideTopProblems } from '../slideTop';
import { STRETCH_OF } from '../stretch';
import { MAUSOLEUM, MAUSOLEUM_OF, MAUSOLEUM_ON } from './mausoleum';

const T = 1_800_000;
const M = MAUSOLEUM;
const R = BODY_SIZE.player.radius, H = BODY_SIZE.player.height;
const at = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
const inCove = (q: { x: number; z: number }) => q.x >= M.clear.x0 && q.x <= M.clear.x1 && q.z >= M.clear.z0 && q.z <= M.clear.z1;
const mid = ({ box: { min, max } }: Solid) => ({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 });

/** the real player on the level, alone */
function walker(level: Level) {
  const sim = new Sim(level), { p } = realPlayer(sim);
  let hurt = 0;
  sim.events.on('playerDamaged', () => { hurt++; });
  const step = (s: InputSpec = {}): void => void sim.step(inp(s), FIXED_DT);
  const put = (q: Vec3) => p.respawn(q, sim.context(inp(), FIXED_DT));
  /** nothing cost him health, and the game never had to put him back */
  const unharmed = () => hurt === 0 && p.hp() === p.maxHp() && p.unstuckReturns + p.hazardReturns === 0;
  return { sim, p, step, put, unharmed };
}

describe.each([1, 2, 3])("the mausoleum in the Ronin's cemetery cove, seed %i", (seed) => {
  let on: Level, off: Level, ph: PhysicsWorld, mine: Solid[], terraceY: number;
  const of = (tag: string) => mine.filter((s) => s.tag === tag);
  beforeAll(() => {
    try {
      on = buildJourney(seed);
      MAUSOLEUM_ON.on = false;
      off = buildJourney(seed);
    } finally {
      MAUSOLEUM_ON.on = true;
    }
    ph = new PhysicsWorld(on);
    const rec = MAUSOLEUM_OF.get(on)!;
    mine = on.solids.filter((s) => rec.ids.includes(s.id));
    terraceY = rec.terraceY;
  }, T);

  it('1. twenty solids are new; but for what grew in the cove, everything else is the same', () => {
    expect(MAUSOLEUM_OF.has(off)).toBe(false);
    expect(off.solids.some((s) => s.group === M.group)).toBe(false);
    expect(mine.map((s) => s.id)).toEqual(Array.from({ length: 20 }, (_, i) => M.firstId - i));
    expect([M.body, M.porch, M.pillar, M.terrace, M.stair, M.lantern, M.stone].map((q) => of(q.tag).length)).toEqual([4, 1, 2, 1, 6, 2, 4]);
    for (const s of mine) expect(s).toMatchObject({ leg: 3, group: M.group, material: 'stone' });
    expect(new Set(on.solids.map((s) => s.id)).size).toBe(on.solids.length);
    expect(on.solids.at(-1)).toEqual(off.solids.at(-1));

    const all = STRETCH_OF.get(on)!.replaced ?? [], listed = all.filter((r) => r.by === M.by);
    expect(listed.filter((r) => r.added && r.kind === 'solid').map((r) => r.id)).toEqual(mine.map((s) => s.id));
    expect(listed.filter((r) => r.added && r.kind === 'enemy').map((r) => r.id)).toEqual([M.wraith.id]);
    expect(all.filter((r) => r.by !== M.by)).toEqual(STRETCH_OF.get(off)!.replaced ?? []);
    const gone = (kind: string) => new Set(listed.filter((r) => r.kind === kind && r.removed).map((r) => r.id));
    const [solids, decor] = [gone('solid'), gone('decor')];
    console.log(`MAUSOLEUM seed ${seed}: terrace ${terraceY}, ridge ${MAUSOLEUM_OF.get(on)!.ridgeY}; ${decor.size} pieces of decor cleared, ${solids.size} trunks with them`);
    // (a trunk goes only with its tree; no other old solid is touched, none gets another id or place)
    for (const s of off.solids) if (solids.has(s.id)) expect(s.tag === 'trunk' && inCove(mid(s)), `solid ${s.id}`).toBe(true);
    for (const d of off.decor) if (decor.has(d.id)) expect(inCove(d.pos), `decor ${d.id}`).toBe(true);
    expect(on.solids.filter((s) => !mine.includes(s))).toEqual(off.solids.filter((s) => !solids.has(s.id)));
    expect(on.decor).toEqual(off.decor.filter((d) => !decor.has(d.id)));
    for (const k of Object.keys(off) as (keyof Level)[]) if (k !== 'solids' && k !== 'decor' && k !== 'spawns') expect(on[k], `Level.${k}`).toEqual(off[k]);
    expect(on.spawns.enemies.filter((e) => e.id !== M.wraith.id)).toEqual(off.spawns.enemies);
    const w = on.spawns.enemies.find((e) => e.id === M.wraith.id)!;
    expect(w).toBeTruthy(); expect([w.class, w.groupId, w.pos.x, w.pos.z]).toEqual(['wisp', M.group, M.wraith.x, M.wraith.z]); expect(w.ground?.length).toBe(2); expect(w.patrol?.length).toBe(2);
  }, T);

  it("2. its tops keep the level's slide-off rules; the terrace and the stair are floors; no slot behind it", () => {
    for (const s of mine) {
      const { min, max } = s.box, floor = s.tag === M.terrace.tag || s.tag === M.stair.tag;
      expect(s.slideTop, `${s.tag} ${s.id}`).toBe(floor ? undefined : true);
      if (!floor) expect(Math.min(max.x - min.x, max.z - min.z), `${s.tag} ${s.id}`).toBeLessThanOrEqual(SLIDE_TOP_MAX_WIDTH + 1e-9);
    }
    // (the two parts of `validateLevel` that judge such tops)
    expect(slideTopProblems(on)).toEqual([]);
    expect(capExitProblems(on, ph).filter((q) => mine.some((s) => q.includes(`solid ${s.id} `)))).toEqual([]);
    // the roof's strips meet, and at its back the cliff stands over the last one
    const strips = of(M.body.tag);
    strips.slice(1).forEach((s, i) => expect(s.box.min.z).toBe(strips[i].box.max.z));
    const back = strips[3].box, open: string[] = [];
    for (let x = back.min.x; x <= back.max.x + 1e-9; x += 0.25) if (ph.terrainHeight(x, back.max.z) < back.max.y) open.push(`(${x}, ${back.max.z}): the ground is ${ph.terrainHeight(x, back.max.z).toFixed(2)}, the roof ${back.max.y}`);
    expect(open).toEqual([]);
  }, T);

  it('3. he walks from the opening in the cemetery wall up the stair to the door, and back', () => {
    const { p, put, step, unharmed } = walker(on);
    const way = [[-6.3, 521.8], [-9, 528.5], [-9, 535.3]] as const;
    const walk = (line: readonly (readonly [number, number])[]) => {
      for (const [x, z] of line) {
        let k = 0;
        for (; k < 600 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.25; k++) step({ yaw: Math.atan2(x - p.pos.x, z - p.pos.z), down: ['forward'], move: { x: 0, y: 0.6 } });
        expect(k, `on the way to (${x}, ${z}) he is at ${at(p.pos)}`).toBeLessThan(600);
      }
      for (let k = 0; k < 20; k++) step();
    };
    put({ x: way[0][0], y: ph.terrainHeight(...way[0]) + 0.05, z: way[0][1] });
    for (let k = 0; k < 10; k++) step();
    walk(way.slice(1));
    expect(Math.abs(p.pos.y - terraceY), `at the door: ${at(p.pos)}`).toBeLessThan(0.06);
    walk([...way].reverse().slice(1));
    expect(Math.abs(p.pos.y - ph.terrainHeight(p.pos.x, p.pos.z)), `at the opening: ${at(p.pos)}`).toBeLessThan(0.3);
    expect(unharmed()).toBe(true);
  }, T);

  it('4. let go over the roof, the porch, a lantern or a stone, he slides off to the terrace or the ground, unhurt', () => {
    const { sim, p, put, step, unharmed } = walker(on), stops = capStops(sim, p);
    const caps = { ...on, solids: mine };
    const bad: string[] = [], touched = new Set<number>();
    let [drops, covered, longest] = [0, 0, 0];
    for (const s of mine.filter((q) => q.slideTop && q.tag !== M.pillar.tag)) for (const i of [0.06, 0.3, 0.5, 0.7, 0.94]) for (const k of [0.25, 0.5, 0.75]) {
      const { min, max } = s.box, q = { x: min.x + i * (max.x - min.x), y: max.y + 1.2, z: min.z + k * (max.z - min.z) };
      // (no room there: the cliff or a higher strip)
      if (!ph.isFree({ min: { x: q.x - R, y: max.y + 0.02, z: q.z - R }, max: { x: q.x + R, y: q.y + 2 + H, z: q.z + R } })) { covered++; continue; }
      drops++;
      // (put down so low, the game would move him off it: he is let go higher up and then set to his height)
      put({ ...q, y: q.y + 2 });
      Object.assign(p.pos, q);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      stops();
      let [still, most] = [0, 0];
      for (let t = 0; t < 480; t++) {
        step();
        still = capUnder(caps, p.pos, R) ? still + 1 : 0;
        most = Math.max(most, still);
      }
      if (stops().includes(s.box)) touched.add(s.id);
      longest = Math.max(longest, most);
      const name = `${s.tag} ${s.id} from ${at(q)}`;
      if (most * FIXED_DT > 1) bad.push(`${name}: ${(most * FIXED_DT).toFixed(1)} s on a slide-off top`);
      if (!p.body.grounded || p.pos.y > terraceY + 0.1) bad.push(`${name}: after 8 s he is at ${at(p.pos)}, ${p.body.mode}`);
      if (!unharmed()) { bad.push(`${name}: hurt or put back, at ${at(p.pos)}`); break; }
    }
    console.log(`MAUSOLEUM seed ${seed}: ${drops} drops, ${covered} places without room; tops touched: ${[...touched].join(' ')}; at most ${(longest * FIXED_DT).toFixed(2)} s on one`);
    // (the ridge and the rear slope may lie under the cliff; every other top must really have been tried)
    const must = [...of(M.body.tag).slice(0, 2), ...of(M.porch.tag), ...of(M.lantern.tag), ...of(M.stone.tag)];
    expect(must.filter((s) => !touched.has(s.id)).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    expect(bad).toEqual([]);
  }, T);

  it('5. no enemy, checkpoint or old solid is in its way, and the opening in the wall stays clear', () => {
    expect(on.spawns.enemies.filter((e) => inCove(e.pos) && e.id !== M.wraith.id).map((e) => e.id)).toEqual([]);
    expect(on.checkpoints.filter((c) => inCove(c.pos)).map((c) => c.id)).toEqual([]);
    const old = on.solids.filter((s) => !mine.includes(s));
    expect(mine.flatMap((s) => old.filter((q) => solidOverlaps(q, s.box)).map((q) => `${s.tag} ${s.id} stands in solid ${q.id} ${q.tag ?? q.material}`))).toEqual([]);
    expect(on.decor.filter((d) => ['bamboo', 'pine', 'maple', 'blossom', 'rock'].includes(d.kind) && mine.some((s) => boxContainsXZ(s.box, d.pos.x, d.pos.z))).map((d) => `${d.kind} ${d.id}`)).toEqual([]);
    // (the wall's own boxes end 3 mm inside x -7.7 and -4.9)
    const gap = { min: { x: -7.69, y: 50, z: 521.4 }, max: { x: -4.91, y: 58, z: 521.9 } };
    expect(on.solids.filter((s) => solidOverlaps(s, gap)).map((s) => `${s.id} ${s.tag ?? s.material}`)).toEqual([]);
  }, T);
});
