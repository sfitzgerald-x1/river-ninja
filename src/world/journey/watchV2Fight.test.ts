// THE FIGHT FOR THE WATCH (watchV2Fight.ts, `WATCH_V2_ON`, on by default) on the finished journey, seed 1: eighteen posts with dry, free footing, the
// camp's open fire and its distance to the lookouts, one sleeping battle the level check accepts, the well on the gallery (locked while one of the
// eighteen lives, one heart, once, kept by the save), the places the other threads ask for (printed), and nothing of it with the switch off.
// NO FIGHTING here: the well's row runs the game's own battle code over stand-ins that only live or die.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Actor, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, forwardFromYaw, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { DRINK_S, HeartBattles, LID_S } from '../../game/battles';
import { arena } from '../../mechanics/sorcerer/testkit';
import { HeartTracker } from '../../game/hearts';
import { applySaveToLevel, parseSave, serializeSave, type RunSave } from '../../game/runSave';
import { battleProblems, battleWarnings, onGround, standsBy } from '../../mechanics/shared/battle';
import { NINJA, PLAYER } from '../../mechanics/shared/tuning';
import { buildJourney, type PostStretchJob } from '../ascent/journey';
import { STRETCH_OF } from '../stretch';
import { HEART_WELL } from './heartWell';
import { WATCH_V2 as W, WATCH_V2_TAGS as T, watchV2Flights, watchV2Routes, watchV2Walk } from './watchV2';
import { WATCH_V2_FIGHT as F, watchV2BayPosts, watchV2FightAfterStretch, watchV2GalleryBox, watchV2StandBy } from './watchV2Fight';
import { RONIN_WAY_WOODS_ON } from './roninWayWoods';
import { WATCH_V2_ON } from './watchV2On';

const LONG = 600_000;
type XZ = { x: number; z: number };

// (by hand once more: saves use these numbers)
const GROUP = 245;
const CAMP = [2140, 2141, 2142, 2143], ARCHERS = [2144, 2145, 2146, 2147, 2148, 2149], REDS = [2150, 2151, 2152, 2153, 2154, 2155], RONIN = 2156, SORCERER = 2157;
const ALL = [...CAMP, ...ARCHERS, ...REDS, RONIN, SORCERER];
const FIRE = { x: 104, z: 443 };
const DECK = 77.6;

const build = (on: boolean): Level => {
  const [was, ronin] = [WATCH_V2_ON.on, RONIN_WAY_WOODS_ON.on];
  WATCH_V2_ON.on = on;
  RONIN_WAY_WOODS_ON.on = false;
  try { return buildJourney(1); } finally { WATCH_V2_ON.on = was; RONIN_WAY_WOODS_ON.on = ronin; }
};
const inRange = ({ id }: { id: number }) => id <= -4900 && id >= -4999;
const flat = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const far = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const at = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const name = (s: Solid) => `${s.tag ?? s.material} ${s.id}`;
/** m in plan from a point to a solid's side */
const toSolid = ({ shape, box: { min, max } }: Solid, p: XZ): number =>
  shape === 'cylinder'
    ? Math.max(0, flat(p, { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 }) - (max.x - min.x) / 2)
    : Math.hypot(Math.max(min.x - p.x, 0, p.x - max.x), Math.max(min.z - p.z, 0, p.z - max.z));

describe('the fight for the watch (seed 1)', () => {
  let off: Level, on: Level, ph: PhysicsWorld;
  const spawn = (id: number): EnemySpawn => on.spawns.enemies.find((e) => e.id === id)!;
  const battle = () => on.battles!.find((b) => b.groupId === GROUP)!;
  beforeAll(() => {
    off = build(false);
    on = build(true);
    ph = new PhysicsWorld(on);
  }, LONG);

  /** the gallery's floor, and m from its middle to the nearest of each kind of thing that stands on it */
  const gallery = () => {
    const { box: { min, max } } = on.solids.find((s) => s.tag === T.gallery)!, axis = { x: W.x, z: W.z };
    const r = (max.x - min.x) / 2;
    const standing = ph.querySolids(box3(W.x - r, DECK + 0.05, W.z - r, W.x + r, DECK + BODY_SIZE.ninja.height, W.z + r)).filter((s) => toSolid(s, axis) < r);
    const least = new Map<string, number>();
    for (const s of standing) least.set(s.tag ?? s.material, Math.min(least.get(s.tag ?? s.material) ?? Infinity, toSolid(s, axis)));
    const rim = [...least].filter(([tag]) => ![T.well, T.post, HEART_WELL.tag, HEART_WELL.roofTag].includes(tag as never));
    return { r: (max.x - min.x) / 2, y: max.y, standing, least, rim, clear: Math.min(...rim.map(([, m]) => m)) };
  };
  /** the nearest natural ground, in plan, as high as each place he may leave from or at most 10 or 20 m lower; a line each */
  const rims = (): string[] => {
    const leave = [
      { what: 'the gallery', y: DECK, from: { x: W.x, z: W.z }, r: W.gallery.r },
      { what: "the roof's peak", y: W.roof.peak, from: { x: W.x, z: W.z }, r: 0 },
      ...ARCHERS.map((id, i) => ({ what: `lookout ${i + 1}`, y: W.landings[i].y, from: spawn(id).pos as XZ, r: 0 })),
    ];
    const cells: Vec3[] = [];
    for (let x = W.x - 90; x <= W.x + 90; x += 1) for (let z = W.z - 90; z <= W.z + 90; z += 1) if (x > on.bounds.min.x && x < on.bounds.max.x) cells.push({ x, y: ph.terrainHeight(x, z), z });
    return leave.map(({ what, y, from, r }) => {
      const near = (drop: number, west: boolean) => {
        const best = cells.filter((c) => c.y >= y - drop && (!west || c.x < 80)).reduce<{ c: Vec3; m: number } | null>((b, c) => { const m = flat(c, from) - r; return !b || m < b.m ? { c, m } : b; }, null);
        return best ? `${best.m.toFixed(1)} m ${at(best.c)}` : 'none within 90 m';
      };
      return `${what} (y ${y}): ${[0, 10, 20].map((d) => `${d} m lower at most: ${near(d, false)}, over the river (x < 80) ${near(d, true)}`).join('; ')}`;
    });
  };

  it('is switched on by default; switched off it changes nothing: no id, no enemy, no battle of it, and its job leaves the level as it was', () => {
    expect(WATCH_V2_ON.on).toBe(true);
    expect([...off.solids, ...off.decor].filter(inRange)).toEqual([]);
    expect(off.spawns.enemies.filter((e) => ALL.includes(e.id) || e.groupId === GROUP)).toEqual([]);
    expect((off.battles ?? []).filter((b) => b.groupId === GROUP)).toEqual([]);
    const copy = structuredClone(off), record = structuredClone(STRETCH_OF.get(off)!), was = structuredClone(record);
    const prev = WATCH_V2_ON.on;
    WATCH_V2_ON.on = false;
    try { watchV2FightAfterStretch(copy, {} as Parameters<PostStretchJob>[1], record); } finally { WATCH_V2_ON.on = prev; }
    expect(copy).toEqual(off);
    expect(record).toEqual(was);
  }, LONG);

  it('has ids of its own, and every other enemy and battle is the one that was there', () => {
    const mine = { solids: on.solids.filter(inRange).map((s) => s.id), decor: on.decor.filter(inRange).map((d) => d.id) };
    console.log(`THE WATCH's FIGHT: solids ${mine.solids.join(', ')}; decor ${mine.decor.join(', ')}; enemies ${ALL[0]} to ${ALL[ALL.length - 1]}, group and well ${GROUP}`);
    expect(mine).toEqual({ solids: [-4903, -4904, -4905, -4906, -4907], decor: [-4900, -4901, -4902, -4908] });
    for (const list of [on.solids, on.decor, on.spawns.enemies]) expect(new Set(list.map((q) => q.id)).size).toBe(list.length);
    const own = on.spawns.enemies.filter((e) => e.groupId === GROUP);
    expect(own.map((e) => e.id)).toEqual(ALL);
    expect(own.map((e) => e.class)).toEqual([...CAMP.map(() => 'blade'), ...ARCHERS.map(() => 'archer'), ...REDS.map(() => 'blade'), 'wanderer', 'sorcerer']);
    expect(on.spawns.enemies.filter((e) => e.groupId !== GROUP)).toEqual(off.spawns.enemies);
    expect(on.battles!.filter((b) => b.groupId !== GROUP)).toEqual(off.battles ?? []);
    expect(on.solids[on.solids.length - 1].id).toBe(off.solids[off.solids.length - 1].id);
    const added = (STRETCH_OF.get(on)?.replaced ?? []).filter((q) => q.by === F.by && q.added);
    expect(added.map((q) => q.id)).toEqual([...mine.solids, ...mine.decor, ...ALL]);
  });

  it('all eighteen stand on their floor, dry, in nothing and clear of each other', () => {
    const bad: string[] = [], { radius: r, height } = BODY_SIZE.ninja;
    for (const id of ALL) {
      const { pos: p } = spawn(id), floor = ph.groundHeight(p.x, p.z, p.y + 0.05);
      if (Math.abs(floor.y - p.y) > 0.05) bad.push(`${id} ${at(p)}: the floor under him is at ${floor.y.toFixed(2)}`);
      if (CAMP.includes(id) ? floor.solid !== null : ![T.landing, T.bay, T.gallery].includes(floor.solid?.tag as never)) bad.push(`${id}: stands on ${floor.solid ? name(floor.solid) : 'the ground'}`);
      if (CAMP.includes(id) && ph.terrain.slopeDeg(p.x, p.z) > 20) bad.push(`${id}: on ${ph.terrain.slopeDeg(p.x, p.z).toFixed(0)} degrees`);
      const water = ph.waterAt(p.x, p.z);
      if (water && water.surfaceY > p.y) bad.push(`${id}: in the water`);
      for (const s of ph.querySolids(box3(p.x - r, p.y + 0.05, p.z - r, p.x + r, p.y + height, p.z + r))) bad.push(`${id} ${at(p)}: in ${name(s)}`);
      for (const other of ALL) if (other > id && far(p, spawn(other).pos) < 4 * r) bad.push(`${id} and ${other}: ${far(p, spawn(other).pos).toFixed(2)} m apart`);
      const box = spawn(id).guardBox;
      if (box && !onGround([box3(box.min.x + r, 0, box.min.z + r, box.max.x - r, 0, box.max.z - r)], p.x, p.z)) bad.push(`${id}: no room in his guard box`);
    }
    expect(bad).toEqual([]);
  });

  it('one battle holds them all, and the level check has nothing against it', () => {
    const { ground, well, ...rules } = battle();
    expect(rules).toEqual({
      groupId: GROUP, gap: 0.4, pressing: { max: 3, within: 6 }, lanes: { far: [...ARCHERS, SORCERER], sep: 1 },
      standBy: watchV2StandBy(),
      wandererLeaps: { id: RONIN, marks: [{ low: { x: 106.2, y: 68.5, z: 523.4 }, high: { x: 97.8, y: 73.0, z: 515.5 } }] },
    });
    expect(well).toEqual({ x: 108, y: DECK, z: 514 });
    // (whoever steals up to the camp from the south is on the ground before he is there: no "Return to the fight")
    expect(Math.min(...ground!.map((b) => b.min.z))).toBe(424);
    expect(onGround(ground!, 99, 432), 'the way up to the camp, (99, 432)').toBe(true);
    console.log(`THE WATCH's GROUND, west edges from z ${ground![0].min.z} up: ${ground!.map((b) => b.min.x.toFixed(2)).join(', ')}. Warnings: ${battleWarnings(on).join(' ') || 'none'}`);
    expect(battleProblems(on)).toEqual([]);
  }, LONG);

  it('each red keeps his lookout and the two the gallery until he comes there or strikes there; and the table for the Mechanics Lead', () => {
    const { standBy, lanes, ground } = battle(), wakes = standBy!, posts = watchV2BayPosts(), top = posts[5].landingBox, floor = watchV2GalleryBox();
    expect(lanes!.far).toEqual([2144, 2145, 2146, 2147, 2148, 2149, 2157]);
    expect(wakes).toEqual([
      ...posts.map((q, i) => ({ id: 2150 + i, on: [q.landingBox, q.stairBox], handsOn: [q.hangBox], also: [2144 + i] })),
      { id: 2156, on: [top, floor], also: [2157] },
      { id: 2157, on: [top, floor], also: [2156] },
    ]);
    for (const { id, on: places } of wakes) for (const q of places!)
      expect(ground!.some((g) => q.min.x < g.max.x && g.min.x < q.max.x && q.min.z < g.max.z && g.min.z < q.max.z), `${id}: ${at(q.min)} to ${at(q.max)} is on the ground`).toBe(true);
    expect(battleProblems(on)).toEqual([]);

    /** whom his feet at `p` wake (as enemies/battle.ts `standsOn` has it: 0.3 m under a box to 0.5 m over it) */
    const stands = (p: Vec3, q: Box3) => onGround([q], p.x, p.z) && p.y >= q.min.y - 0.3 && p.y <= q.max.y + 0.5;
    const woken = (p: Vec3) => wakes.filter((s) => s.on!.some((q) => stands(p, q))).map((s) => s.id);
    posts.forEach((q, i) => {
      const up = i === 5 ? [REDS[i], RONIN, SORCERER] : [REDS[i]], fallen = i === W.broken.flight;
      for (const p of [q.archer, q.red]) expect(woken(p), `lookout ${i + 1}, ${at(p)}`).toEqual(up);
      const way = fallen ? watchV2Walk().steps : watchV2Flights()[i].line;
      // (every place on the way up to it: he is known from 6 m before its end on, and not at the foot of the stair)
      let left = 0;
      for (let k = way.length - 1; k >= 0; k--) {
        if (k < way.length - 1) left += flat(way[k], way[k + 1]);
        if (left <= 6 - 1e-6) expect(woken(way[k]), `${left.toFixed(2)} m below lookout ${i + 1}`).toContain(REDS[i]);
      }
      if (!fallen) expect(woken(way[0]), `the foot of the stair to lookout ${i + 1}`).not.toContain(REDS[i]);
    });
    for (const id of CAMP) expect(woken(spawn(id).pos), `the camp's ${id}`).toEqual([]);

    const deck = gallery(), fire = { ...FIRE, y: ph.terrainHeight(FIRE.x, FIRE.z) }, size = (q: Box3) => `${at(q.min)} to ${at(q.max)}`;
    console.log([
      'THE TABLE FOR THE MECHANICS LEAD, (x, y, z):',
      `top deck: middle (${W.x}, ${deck.y}, ${W.z}), floor ${deck.r.toFixed(2)} m in radius, clear to ${deck.clear.toFixed(2)} m (the rim); on it, m from the middle: ${[...deck.least].map(([tag, m]) => `${tag} ${m.toFixed(2)}`).join(', ')}`,
      `ronin ${at(spawn(RONIN).pos)}, sorcerer ${at(spawn(SORCERER).pos)}; both wake on ${size(top)} and on the gallery's floor ${size(floor)}`,
      ...posts.map((q, i) => `bay ${i + 1}: archer ${ARCHERS[i]} ${at(spawn(ARCHERS[i]).pos)}, red ${REDS[i]} ${at(spawn(REDS[i]).pos)}; landing ${size(q.landingBox)}, stair ${size(q.stairBox)}`),
      `camp alarm ${at(fire)}; its four ${CAMP.map((id) => at(spawn(id).pos)).join(' ')}`,
      'from the tower to the rims:',
      ...rims(),
    ].join('\n  '));
  }, LONG);

  it("the camp's fire burns in the open: 3 m from every tent, crate, trunk and plant", () => {
    const fires = on.decor.filter((d) => d.kind === 'campfire' && flat(d.pos, FIRE) < 9);
    expect(fires.map((d) => ({ x: d.pos.x, z: d.pos.z }))).toEqual([FIRE]);
    expect(ph.waterAt(FIRE.x, FIRE.z)).toBeNull();
    const tents = on.decor.filter((d) => d.tag === 'bandit-tent' && inRange(d)), crates = on.solids.filter((s) => s.tag === 'crate' && inRange(s));
    expect([tents.length, crates.length]).toEqual([2, 3]);
    const close: string[] = [];
    // (a tent to its farthest corner: 2.36 m to either side at scale 1, render/world/architecture.ts)
    for (const d of tents) if (flat(d.pos, FIRE) - Math.SQRT2 * 2.36 * d.scale < 3) close.push(`tent ${d.id}`);
    for (const s of on.solids) if (toSolid(s, FIRE) < 3) close.push(name(s));
    for (const d of on.decor) if (d.id !== fires[0].id && d.kind !== 'mist' && flat(d.pos, FIRE) < 3) close.push(`${d.kind}/${d.tag ?? '-'} ${d.id}`);
    expect(close).toEqual([]);
    const inTents = on.solids.filter((s) => tents.some((d) => toSolid(s, d.pos) < Math.SQRT2 * 2.36 * d.scale));
    expect(inTents.map(name), 'solids in a tent').toEqual([]);
  });

  // THE BRIEF ASKS "under 60 m from the lower lookouts". With the camp at (104, 443) and the tower at (108, 514) only lookout 2, the one that faces the
  // camp, can be: 1 and 3 stand on the tower's west and east sides, over 70 m away. So this row holds what can be true, and prints all six
  it('the camp is 42 m or more from every lookout and under 60 m from the lower one that faces it', () => {
    const fire = { ...FIRE, y: ph.terrainHeight(FIRE.x, FIRE.z) }, spots = [fire, ...CAMP.map((id) => spawn(id).pos)];
    const rows = ARCHERS.map((id) => spots.map((p) => far(p, spawn(id).pos)));
    console.log(`THE CAMP's ALARM is called from round the fire ${at(fire)}; the four at ${CAMP.map((id) => at(spawn(id).pos)).join(' ')}. To the lookouts, fire / nearest / farthest of the four: ${rows.map(([f, ...m], i) => `${i + 1}: ${f.toFixed(1)} / ${Math.min(...m).toFixed(1)} / ${Math.max(...m).toFixed(1)} m`).join('; ')}`);
    expect(Math.min(...rows.flat())).toBeGreaterThanOrEqual(42);
    expect(rows[1][0], 'the fire to lookout 2').toBeLessThan(60);
  });

  it('in every lookout an archer in the bay and a red on its landing, both with their backs to the railing', () => {
    const said: string[] = [];
    watchV2BayPosts().forEach((_, i) => {
      const she = spawn(ARCHERS[i]), he = spawn(REDS[i]);
      expect([she.pos.y, he.pos.y]).toEqual([W.landings[i].y, W.landings[i].y]);
      expect(ph.groundHeight(she.pos.x, she.pos.z, she.pos.y + 0.05).solid?.tag, `lookout ${i + 1}: she is in the bay`).toBe(T.bay);
      expect(ph.groundHeight(he.pos.x, he.pos.z, he.pos.y + 0.05).solid?.tag, `lookout ${i + 1}: he is on the landing`).toBe(T.landing);
      // (straight out over the railing lies outside what they see at their posts)
      const [ox, oz] = [[-1, 0], [0, -1], [1, 0], [0, 1]][i % 4];
      for (const e of [she, he]) {
        const f = forwardFromYaw(e.yaw), off = (Math.acos(Math.max(-1, Math.min(1, f.x * ox + f.z * oz))) * 180) / Math.PI;
        expect(off, `${e.id}: from where he looks to straight out`).toBeGreaterThan(NINJA.visionHalfAngleDeg + 30);
      }
      said.push(`${i + 1}: archer ${at(she.pos)}, red ${at(he.pos)}`);
    });
    console.log(`THE LOOKOUTS: ${said.join('; ')}`);
  });

  it('the gallery is a clear floor of 10 m but for its rim, the block under the eaves, the eight posts and the well; the two stand free on it', () => {
    const { r, y, standing, least, rim, clear } = gallery();
    expect([r, y]).toEqual([expect.closeTo(10.7, 3), DECK]);
    console.log(`THE GALLERY: floor ${r.toFixed(2)} m in radius at y ${DECK}; m from its middle to what stands on it: ${[...least].map(([tag, m]) => `${tag} ${m.toFixed(2)}`).join(', ')}`);
    expect(rim.map(([tag]) => tag).sort()).toEqual([T.band, T.parapet].sort());
    expect(clear).toBeGreaterThanOrEqual(9.25);
    for (const id of [RONIN, SORCERER]) expect(standing.filter((s) => toSolid(s, spawn(id).pos) < BODY_SIZE.ninja.radius).map(name), `${id}`).toEqual([]);
    // (no eave over the sorcerer as he takes off)
    expect(ph.querySolids(box3(spawn(SORCERER).pos.x - 0.3, DECK + 0.05, spawn(SORCERER).pos.z - 0.3, spawn(SORCERER).pos.x + 0.3, DECK + 6, spawn(SORCERER).pos.z + 0.3)).map(name)).toEqual([]);
  });

  // For the movement audit: the nearest natural ground, in plan, as high as the place he leaves from or at most 10 or 20 m lower. No flight is flown here
  it('prints how far it is from the tower to the valley round it', () => {
    const lines = rims();
    console.log(`FROM THE TOWER TO THE RIMS:\n  ${lines.join('\n  ')}`);
    expect(lines.length).toBe(8);
  });

  describe('the well on the gallery', () => {
    /** the game's battle code (game/battles.ts) over eighteen who only live or die, and a player by the well */
    const page = (from: RunSave | null) => {
      const level: Level = { ...on, battles: [structuredClone(battle())], spawns: { ...on.spawns, enemies: structuredClone(ALL.map(spawn)) } };
      const sim = new Sim(level);
      const battles = new HeartBattles(level, from, { sim, spawn: () => undefined });
      const hearts = HeartTracker.of(PLAYER.hearts, from, () => 0, { wells: () => battles.hearts });
      const removed = from ? applySaveToLevel(level, from) : [];
      const hp = new Map(level.spawns.enemies.map((e) => [e.id, 1]));
      const body = (p: Vec3) => ({ kind: 'ninja' as const, pos: { ...p }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, bounds: () => box3(p.x - 0.35, p.y, p.z - 0.35, p.x + 0.35, p.y + 1.7, p.z + 0.35), update: () => undefined, view: () => ({}) });
      for (const e of level.spawns.enemies)
        sim.actors.push({ ...body(e.pos), id: e.id, faction: 'enemy', groupId: GROUP, hp: () => hp.get(e.id)!, maxHp: () => 1, alive: () => hp.get(e.id)! > 0, awareness: () => 'unaware' } as unknown as Actor);
      const stance = { grounded: true };
      const he = { ...body({ x: 108, y: DECK, z: 511.8 }), kind: 'player' as const, id: 1, faction: 'player' as const, hp: () => hearts.maxHp, maxHp: () => hearts.maxHp, alive: () => true, awareness: () => 'unaware' as const, view: () => ({ ...stance }), heal: () => 0 };
      sim.player = he as unknown as Actor;
      sim.actors.unshift(sim.player);
      const seen: string[] = [];
      for (const type of ['wellOpened', 'maxHealthUp', 'wellDrunk'] as const) sim.events.on(type, () => seen.push(type));
      let won = 0;
      /** he holds the key to drink all the while */
      const wait = (s: number, drink = true): number => {
        let drunk = 0;
        for (let i = 0; i < Math.round(s / FIXED_DT); i++) {
          const input = drink ? scriptedInput(['drink']) : emptyInput();
          if (battles.step(sim.context(input, FIXED_DT))) won++;
          if (battles.drink(he as unknown as Parameters<HeartBattles['drink']>[0], input, FIXED_DT, true, () => hearts.grown(0, 'well') ?? hearts.sync(0))) drunk++;
          sim.time += FIXED_DT;
        }
        return drunk;
      };
      const save = (): RunSave => {
        const s: RunSave = { v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 1, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, ...battles.saved(), ...hearts.saved() };
        return parseSave(serializeSave(s), { level: 'journey', seed: 1 })!;
      };
      const line = () => battles.line(he as unknown as Parameters<HeartBattles['line']>[0], null)?.says;
      /** he is at `pos` from now on, on his feet or not */
      const put = (pos: Vec3, grounded: boolean): void => {
        Object.assign(he.pos, pos);
        stance.grounded = grounded;
      };
      const waits = (id: number): boolean => standsBy(sim.physics, { id });
      return { put, waits, battles, hearts, removed, hp, seen, wait, save, line, won: () => won, state: () => battles.list()[0] };
    };
    const FULL = LID_S + DRINK_S + 0.5;

    it('over the cornice: hanging at the gallery’s rim wakes neither of the top’s two, his feet on its floor wake both', () => {
      const p = page(null), two = () => [p.waits(RONIN), p.waits(SORCERER)];
      const [, beam, rim, floor] = watchV2Routes().find((r) => r.name === 'cornice')!.holds;
      const asleep: [string, Vec3, boolean][] = [
        ['on the beam under the rim', { ...beam.on, y: beam.top }, true],
        ['hanging at the rim', { ...rim.from, y: rim.top - BODY_SIZE.player.height }, false],
        ['in the air over the floor', { ...floor.on, y: DECK + 0.2 }, false],
      ];
      p.put(asleep[0][1], true);
      p.wait(0.1, false);
      // (one of the camp falls: the battle begins for all of them, and the two on the gallery stand by)
      p.hp.set(CAMP[0], 0);
      for (const [what, pos, grounded] of asleep) {
        p.put(pos, grounded);
        p.wait(0.5, false);
        expect([p.state().state, ...two()], what).toEqual(['fighting', true, true]);
      }
      // (this place is not on the last landing: the floor alone wakes them)
      expect(onGround([watchV2BayPosts()[5].landingBox], floor.on.x, floor.on.z)).toBe(false);
      p.put({ ...floor.on, y: DECK }, true);
      p.wait(0.1, false);
      expect(two(), 'his feet on the floor').toEqual([false, false]);
    }, LONG);

    it('one closed body, its roof and its mark, over the battle’s well', () => {
      const pieces = on.solids.filter((s) => s.tag?.startsWith(HEART_WELL.tag) && inRange(s));
      expect(pieces.map((s) => s.tag)).toEqual([HEART_WELL.tag, HEART_WELL.roofTag]);
      for (const s of pieces) expect([(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]).toEqual([108, 514]);
      expect(on.decor.filter((d) => d.tag === HEART_WELL.tag && inRange(d)).map((d) => ({ kind: d.kind, pos: d.pos }))).toEqual([{ kind: 'routeMarker', pos: battle().well }]);
    });

    it('each of the eighteen keeps it locked by himself; with the last of them it opens', () => {
      for (const last of ALL) {
        const p = page(null);
        p.wait(0.1);
        expect(p.state().state, 'asleep in its place until somebody is struck or knows of him').toBe('waiting');
        for (const id of ALL) if (id !== last) p.hp.set(id, 0);
        expect(p.wait(FULL), `with ${last} alive`).toBe(0);
        expect([p.won(), p.state().state, p.hearts.maxHp, p.line()]).toEqual([0, 'fighting', PLAYER.hearts.start, { kind: 'well', left: 1 }]);
        p.hp.set(last, 0);
        p.wait(0.1, false);
        expect([p.won(), p.state().state, p.seen], `with ${last} down`).toEqual([1, 'won', ['wellOpened']]);
      }
    }, LONG);

    it('it gives one heart, once, and the save keeps both the victory and the drink', () => {
      const p = page(null);
      p.wait(0.1);
      for (const id of ALL) p.hp.set(id, 0);
      p.wait(LID_S + 0.1, false);
      // (won and saved, not drunk yet: after a load it is open, and nobody of the eighteen is back)
      const before = page(p.save());
      expect([p.save().battles, p.save().wells]).toEqual([[GROUP], undefined]);
      expect([...before.removed].sort((a, b) => a - b)).toEqual(ALL);
      expect([before.state().state, before.wait(FULL), before.hearts.maxHp]).toEqual(['won', 1, PLAYER.hearts.start + 1]);

      expect([p.wait(DRINK_S + 0.5), p.hearts.maxHp]).toEqual([1, PLAYER.hearts.start + 1]);
      p.wait(0.1, false);
      expect([p.wait(FULL), p.hearts.maxHp, p.seen]).toEqual([0, PLAYER.hearts.start + 1, ['wellOpened', 'maxHealthUp', 'wellDrunk']]);

      const s = p.save();
      expect([s.battles, s.wells]).toEqual([[GROUP], [GROUP]]);
      const again = page(s);
      expect([...again.removed].sort((a, b) => a - b)).toEqual(ALL);
      expect([again.state(), again.hearts.maxHp]).toMatchObject([{ state: 'won', drunk: true }, PLAYER.hearts.start + 1]);
      expect([again.wait(FULL), again.hearts.maxHp, again.seen]).toEqual([0, PLAYER.hearts.start + 1, []]);
    }, LONG);
  });

  it('sorcerer 2157 stands on the real gallery at his post and hovers ~3 m above it when alert', () => {
    const sp = spawn(SORCERER);
    const w = arena([sp], { x: sp.pos.x + Math.sin(sp.yaw) * 4, y: DECK, z: sp.pos.z + Math.cos(sp.yaw) * 4 }, { level: on, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    expect(s.pos.y, 'at his post on the gallery, never snapped to ground below').toBeGreaterThanOrEqual(DECK - 0.1);
    expect(s.pos.y).toBeLessThanOrEqual(DECK + 0.5);
    for (let i = 0; i < Math.round(3 / FIXED_DT); i++) w.step();
    expect(s.awareness()).toBe('alert');
    expect(s.pos.y, 'hovers ~3 m above the gallery when alert').toBeGreaterThanOrEqual(DECK + 1.5);
    expect(s.pos.y).toBeLessThanOrEqual(DECK + 5.0);
  }, LONG);
});
