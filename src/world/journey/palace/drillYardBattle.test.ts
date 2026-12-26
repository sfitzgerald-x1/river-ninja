// THE DRILL YARD's 36 (drillYardBattle.ts) on the finished level: who stands where, that each can walk to him and he to each, what the gate counts, and an old save.
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../..';
import { BarredGates, courtFloor, memberIds } from '../../../core/barredGates';
import type { EnemySpawn, Level } from '../../../core/contract';
import { box3, forwardFromYaw, type Box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { MAP_EDITIONS, carryOver, currentEdition, unseenEditions } from '../../../game/mapEdition';
import { components } from '../../../game/registry';
import { resolveResumePose, resumePoint, routeFacts } from '../../../game/resume';
import { applySaveToLevel, type RunSave } from '../../../game/runSave';
import { GRID, gentlePlanner } from '../../../mechanics/bandit/groundPath';
import { battleProblems } from '../../../mechanics/shared/battle';
import { inShrineQuiet } from '../../../mechanics/shared/shrineQuiet';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { DRILL_YARD } from './drillYard';
import { YARD_BLOCKS, YARD_DOORSTEP, YARD_GROUP, yardGround } from './drillYardBattle';
import { GARDEN_GROUPS_ON } from './gardenGroups';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = { timeout: 120_000 };
const built = (garden: boolean): Level => {
  const was = [TEMPLE_COURT_GROUND_ON.on, TEMPLE_COURT_ON.on, GARDEN_GROUPS_ON.on];
  TEMPLE_COURT_GROUND_ON.on = TEMPLE_COURT_ON.on = GARDEN_GROUPS_ON.on = garden;
  try { return buildJourney(1); } finally { [TEMPLE_COURT_GROUND_ON.on, TEMPLE_COURT_ON.on, GARDEN_GROUPS_ON.on] = was; }
};
const L = built(true), ph = new PhysicsWorld(L), men = (l: Level): EnemySpawn[] => l.spawns.enemies.filter((e) => e.groupId === YARD_GROUP);
const YARD = men(L), post = (id: number): EnemySpawn => YARD.find((e) => e.id === id)!, blocks = Object.entries(YARD_BLOCKS);
const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const inside = (p: { x: number; z: number }, bs: readonly Box3[]): boolean => bs.some((b) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z);
const gate2 = L.barredGates!.find((g) => g.id === 2)!, OLD_FIVE = [3004, 3005, 3006, 3007, 3008];
/** m over the ground a body of theirs may stand higher or lower than its post (the ground falls a little beside the stable; the dais's edge is 1 m) */
const SLOPE = 0.3;

describe('the drill yard, one battle of 36', () => {
  it('four blocks of nine: a leader in front of eight men of his own class; the five of before kept their numbers, 31 new ones at the end', T, () => {
    expect(YARD.length).toBe(36);
    for (const [name, b] of blocks) {
      const lead = post(b.leader.id), ranks = b.men.ids.map(post);
      expect([lead.class, lead.fodder, lead.hpMul], name).toEqual([b.leader.class, undefined, b.leader.hpMul]);
      expect(ranks.map((e) => [e.class, e.fodder, e.hpMul]), name).toEqual(ranks.map(() => [b.men.class, undefined, undefined]));
      // (before them the way they look; the berserker stands beside his archers' line to the drill posts, towards which they shoot)
      const ahead = forwardFromYaw(ranks[0].yaw);
      for (const e of ranks) expect((lead.pos.x - e.pos.x) * ahead.x + (lead.pos.z - e.pos.z) * ahead.z, `${name}: ${e.id} stands before his leader`).toBeGreaterThan(1);
      expect(ranks.map((e) => e.snowAssassin), `${name}: white only the white assassins`).toEqual(ranks.map(() => (b.men.class === 'phantom' ? true : undefined)));
      for (const e of [lead, ...ranks]) expect([e.ambush, e.patrol, e.rest], `${e.id}: at ease in this first build`).toEqual([undefined, undefined, undefined]);
    }
    const ids = YARD.map((e) => e.id);
    expect(new Set(L.spawns.enemies.map((e) => e.id)).size).toBe(L.spawns.enemies.length);
    expect(ids.filter((id) => id < 3400).sort()).toEqual(OLD_FIVE);
    expect(ids.filter((id) => id >= 3400).sort()).toEqual(Array.from({ length: 31 }, (_, i) => 3400 + i));
    expect([3004, 3005, 3006].map((id) => post(id).class)).toEqual(['blade', 'blade', 'blade']);
    expect([3007, 3008].map((id) => post(id).class)).toEqual(['phantom', 'phantom']);
  });

  it('nobody stands in a solid, over a drop, near the walks’ edges, near the shrine or near another block', T, () => {
    const out: string[] = [], shrine = L.checkpoints.find((c) => c.id === 22)!.pos, { w1, w2 } = DRILL_YARD;
    let walks = Infinity, home = Infinity, apart = Infinity;
    for (const e of YARD) {
      const p = e.pos, r = 0.45;
      if (!ph.isFree(box3(p.x - r, p.y + 0.05, p.z - r, p.x + r, p.y + 2, p.z + r))) out.push(`${e.id} stands in a solid`);
      for (const [dx, dz] of [[0, 0], [-0.4, 0], [0.4, 0], [0, -0.4], [0, 0.4]]) if (Math.abs(ph.groundHeight(p.x + dx, p.z + dz, p.y + 0.5).y - p.y) > SLOPE) out.push(`${e.id} stands over an edge at ${dx}, ${dz}`);
      walks = Math.min(walks, p.z - w1.z1, w2.z0 - p.z);
      home = Math.min(home, flat(p, shrine));
      for (const [, b] of blocks) if (![b.leader.id, ...b.men.ids].includes(e.id)) for (const id of [b.leader.id, ...b.men.ids]) apart = Math.min(apart, flat(p, post(id).pos));
    }
    console.log(`YARD: nearest to a walk's edge ${walks.toFixed(1)} m, to the shrine ${home.toFixed(1)} m, two blocks ${apart.toFixed(1)} m apart`);
    expect(out).toEqual([]);
    expect(walks, 'the Lead: 5 m').toBeGreaterThanOrEqual(5);
    expect(home, 'the captain: about 12 m').toBeGreaterThan(11.9);
    expect(apart).toBeGreaterThan(5.9);
  });

  it('no block looks into another, and nobody at the doorstep or the way in: he sees them before they can see him', T, () => {
    // (m a class sees at ease, and 50 degrees to either side: the page's; a leader's, then a man's)
    const FAR: Record<string, [number, number]> = { A: [18, 16], B: [18, 16], C: [14, 16], D: [18, 18] }, out: string[] = [];
    const sees = (e: EnemySpawn, p: { x: number; z: number }, m: number): boolean => {
      const d = flat(e.pos, p), f = forwardFromYaw(e.yaw);
      return d <= m && ((p.x - e.pos.x) * f.x + (p.z - e.pos.z) * f.z) / d > Math.cos((50 * Math.PI) / 180);
    };
    for (const [name, b] of blocks) for (const [k, id] of [b.leader.id, ...b.men.ids].entries()) {
      const e = post(id), m = FAR[name][k ? 1 : 0];
      for (const q of YARD) if (![b.leader.id, ...b.men.ids].includes(q.id) && sees(e, q.pos, m)) out.push(`${name} ${id} looks at ${q.id}`);
      for (let x = 24; x <= 33; x += 1) for (let z = 783; z <= YARD_DOORSTEP.z1; z += 1) if (sees(e, { x, z }, m)) out.push(`${name} ${id} looks at (${x}, ${z})`);
    }
    expect(out).toEqual([]);
  });

  it('every one of them can walk to him and back: one floor from the doorstep to all 36 posts, and up to both walks', T, () => {
    const { floor: F, w1, w2 } = DRILL_YARD, y = post(3416).pos.y, S = YARD_DOORSTEP;
    const ways = courtFloor(ph, box3(F.x0 + 0.1, y - 0.5, w1.z0 + 0.1, F.x1 - 0.1, y + 4.5, w2.z1 - 0.1), y);
    const door = ways({ x: 28, y: ph.groundHeight(28, S.z1 - 1, y + 1).y, z: S.z1 - 1 });
    expect(door.size).toBeGreaterThan(0);
    const reached = (p: { x: number; y: number; z: number }): boolean => [...ways(p)].some((k) => door.has(k));
    expect(YARD.filter((e) => !reached(e.pos)).map((e) => e.id)).toEqual([]);
    for (const [name, x, z] of [['the north walk', -10, 790.5], ['the north walk, east', 45, 790.5], ['the south walk', 10, 820]] as [string, number, number][])
      expect(reached({ x, y: ph.groundHeight(x, z, y + 4).y, z }), name).toBe(true);
    // (the control: a post up on the stable's roof is not on that floor)
    const roof = ph.groundHeight(-37, 806, y + 6).y;
    expect(roof).toBeGreaterThan(y + 2);
    expect(reached({ x: -37, y: roof, z: 806 })).toBe(false);
  });

  // (a stair can be walked and still be unknown to them: the planner looks at a place every 1.5 m and takes a rise of so much between two; the stair
  // at x 52 missed it by 6 cm, and who stood below it ran 167 m round over the western ramp)
  it('every way up onto the walks is known to their planner, down and up, for every body from 0.35 to 0.5 m: no route longer than twice the straight way', T, () => {
    const { w1, w2 } = DRILL_YARD, mid = ([a, b]: readonly [number, number]): number => (a + b) / 2, deck = (w1.z0 + w1.z1) / 2, deck2 = (w2.z0 + w2.z1) / 2;
    const ways: [string, number, number, number][] = [
      ['the west ramp of the gate gallery', mid(w1.ramp), deck, w1.z1 + 7], ...w1.stairs.map((x): [string, number, number, number] => [`the gate gallery's stair at x ${x}`, x, deck, w1.z1 + 6]),
      ['the ramp of the south walk', w2.ramp, deck2, w2.z0 - 7.5], [`the south walk's stair at x ${w2.stair}`, w2.stair, deck2, w2.z0 - 5.9],
    ];
    const bad: string[] = [], floor = post(3400).pos.y;
    for (const radius of [0.35, 0.4, 0.45, 0.5]) for (const height of [1.7, 1.9]) {
      const plan = gentlePlanner(ph, radius, height, GRID.maxRise, false, 1, true), said: string[] = [];
      for (const [name, x, zUp, zDown] of ways) {
        const up = { x, y: ph.groundHeight(x, zUp, floor + 4).y, z: zUp }, down = { x, y: ph.groundHeight(x, zDown, floor + 1).y, z: zDown };
        expect(up.y - down.y, `${name}: from the walk to the floor`).toBeGreaterThan(2);
        for (const [dir, a, b] of [['down', up, down], ['up', down, up]] as const) {
          const way = plan.path(a, b, 1), pts = Array.isArray(way) ? [a, ...way] : [];
          const len = pts.slice(1).reduce((n, q, k) => n + flat(q, pts[k]), 0), most = 2 * flat(a, b);
          said.push(Array.isArray(way) ? len.toFixed(1) : String(way));
          if (!Array.isArray(way) || len > most) bad.push(`${name}, ${dir}, radius ${radius}, height ${height}: ${Array.isArray(way) ? `${len.toFixed(1)} m` : 'no route'}, at most ${most.toFixed(1)} m`);
        }
      }
      console.log(`YARD WAYS radius ${radius} height ${height}, down/up each: ${said.join(' ')}`);
    }
    expect(bad).toEqual([]);
  });

  it('one battle, begun by the alarm: every post on its ground, both walks too, the doorstep with the shrine outside; the game’s rules find no fault', T, () => {
    const b = L.battles!.filter((q) => q.groupId === YARD_GROUP), shrine = L.checkpoints.find((c) => c.id === 22)!.pos;
    expect(b.length).toBe(1);
    expect(b[0].pressing).toEqual({ max: 4, within: 6 });
    expect(b[0].yard).toEqual({ blocks: blocks.map(([, q]) => ({ leader: q.leader.id, ranks: q.men.ids })), raiseSec: 1.5, waysPerStep: 3 });
    expect(b[0].lanes?.far).toEqual(YARD_BLOCKS.A.men.ids);
    expect([b[0].acts, b[0].standBy, b[0].up, b[0].keeps, b[0].opening]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    const g = yardGround();
    expect(YARD.filter((e) => !inside(e.pos, g)).map((e) => e.id)).toEqual([]);
    expect([inside({ x: -10, z: 790 }, g), inside({ x: 45, z: 790 }, g), inside({ x: 10, z: 820 }, g)]).toEqual([true, true, true]);
    expect([inside(shrine, g), inside({ x: 28, z: 793 }, g), inside({ x: 28, z: 785 }, g)]).toEqual([false, false, false]);
    expect(battleProblems(L)).toEqual([]);
  });

  it('the shrine’s peace is the way in through the sanmon and the doorstep, his jumps with it, and nowhere on the battle’s ground', T, () => {
    const c = L.checkpoints.find((q) => q.id === 22)!, up = post(3416).pos.y, quiet = (x: number, z: number, y = up) => inShrineQuiet(L, { x, y, z }, 0.001);
    expect(c.quiet?.length).toBe(2);
    for (const [x, z] of [[30, 797], [27.5, 794.5], [32.5, 798.5], [24.5, 792], [28, 789], [28, 783]]) for (const y of [0, 4.5]) expect(quiet(x, z, up + y), `(${x}, ${z}), ${y} m up`).toBe(true);
    const bad: string[] = [];
    for (const b of yardGround()) for (let x = b.min.x + 0.25; x < b.max.x; x += 1) for (let z = b.min.z + 0.25; z < b.max.z; z += 1) for (const y of [0, 2.5]) if (quiet(x, z, up + y)) bad.push(`(${x}, ${z}), ${y} m up`);
    expect(bad.slice(0, 6), 'quiet on the battle’s ground').toEqual([]);
  });

  it('the yard’s gate counts all 36 and nobody else, and names the drill yard; its door on the walk goes with it', T, () => {
    for (const id of [2, 13]) {
      const g = L.barredGates!.find((q) => q.id === id)!;
      expect([...memberIds(L, g)].sort()).toEqual(YARD.map((e) => e.id).sort());
      expect(g.courtName).toBe('the drill yard');
    }
    expect(YARD.filter((e) => e.pos.y < gate2.court.min.y || e.pos.y > gate2.court.max.y || !inside(e.pos, [gate2.court])).map((e) => e.id)).toEqual([]);
    expect(L.spawns.enemies.filter((e) => e.groupId === 502)).toEqual([]);
  });

  it('it is the same yard with the garden shut', T, () => {
    const off = built(false);
    expect(men(off)).toEqual(YARD);
    expect(off.battles?.find((b) => b.groupId === YARD_GROUP)).toEqual(L.battles!.find((b) => b.groupId === YARD_GROUP));
  });

  for (const [where, shrine, opened] of [['before the yard, two of the five fallen', 22, []], ['beyond the yard, its gate lifted', 23, [1, 2, 11, 13]]] as [string, number, number[]][])
    it(`a save of the edition before, ${where}: all 36 stand there, an open gate stays open, no kill is lost or counted twice`, T, () => {
      const edition = MAP_EDITIONS.find((e) => e.changed.groups?.includes(YARD_GROUP) && e.edition > 13)!.edition, fallen = opened.length ? OLD_FIVE : [3004, 3007];
      const s0 = {
        v: 1, level: 'journey', seed: 1, edition: edition - 1, shrine, shrines: [1, 10, 22, ...(shrine === 23 ? [23] : [])], pose: null, time: 900, kills: 40, deaths: 2, bosses: 3,
        beaten: [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }],
        rung: [1, 2, 3], abilities: ['berserk', 'phase'], killed: fallen, counted: [...fallen], spent: [], opened, savedAt: 1,
      } as unknown as RunSave;
      const l = structuredClone(L), sim = new Sim(l, { activation: true }), barred = new BarredGates(sim, { opened, warn: () => {}, error: () => {} });
      const s = carryOver(s0, unseenEditions(s0, MAP_EDITIONS), l, routeFacts(l, sim.physics)), point = resumePoint(l, s.shrine, { pos: { ...l.spawns.player }, yaw: 0 });
      const at = resolveResumePose(sim.physics, point, s.pose, l.spawns.player).pos;
      applySaveToLevel(l, s);
      components.createPlayer(sim, l);
      components.spawnEnemies(sim, l);
      barred.restore();
      expect([s.edition, s.shrine]).toEqual([currentEdition(MAP_EDITIONS), shrine]);
      expect(flat(at, point.pos)).toBeLessThan(2);
      expect(men(l).length).toBe(36);
      expect([...memberIds(l, l.barredGates!.find((g) => g.id === 2)!)].length).toBe(36);
      expect(barred.openedIds()).toEqual(opened);
      expect([s.kills, s.counted, s.killed]).toEqual([40, fallen, []]);
    });
});
