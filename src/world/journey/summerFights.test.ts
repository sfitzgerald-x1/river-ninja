// The walled village's fights as placed (summerFights.ts): who is there, on what ground, who can see whom, and the walk back from
// the shrine. The fights themselves (the Mechanics Lead's rows) are played with the real player elsewhere.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { ARCHER } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { ownLanternBody } from './lanternBodies';
import { CAMP_ALARM } from './summerAlarm';
import { SUMMER_KEEPERS, TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_WOOD, summerSwitches } from './summerWood';

const F = TOWN_FIGHTS;
const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); });
/** off, or the finished level: the village, its grounds and the wood with its camps (the bridge guard is one of them) */
const build = (on: boolean, seed = 1): Level => { const k = SUMMER_KEEPERS as { on: boolean }, q = SUMMER_WOOD.quiet as { on: boolean }; const [wasK, wasQ] = [k.on, q.on]; k.on = false; q.on = false; const back = summerSwitches(on); undo.push(() => { back(); k.on = wasK; q.on = wasQ; }); return buildJourney(seed); };
const CAMP = [2020, 2021, 2022, 2023];
const SQUAD = [2005, 2007, 2008, 2010];
const WOOD: number[] = SUMMER_WOOD.camps.flatMap((c) => c.who.map(([id]) => id));

/** metres along the road from the point nearest `a` (outside the gate) to the one nearest `b` (inside), and off it at both ends */
function walk(a: readonly number[], b: readonly number[]): number {
  const s = [0];
  for (let k = 1; k < TOWN_ROAD.length; k++) s.push(s[k - 1] + Math.hypot(TOWN_ROAD[k][0] - TOWN_ROAD[k - 1][0], TOWN_ROAD[k][1] - TOWN_ROAD[k - 1][1]));
  const gate = TOWN_ROAD.findIndex(([x, z]) => x > -37 && z > 130);
  const near = (p: readonly number[], lo: number, hi: number) => { let [i, d] = [lo, Infinity]; for (let k = lo; k < hi; k++) { const q = Math.hypot(TOWN_ROAD[k][0] - p[0], TOWN_ROAD[k][1] - p[1]); if (q < d) [i, d] = [k, q]; } return { s: s[i], d }; };
  const [p, q] = [near(a, 0, gate), near(b, gate, TOWN_ROAD.length)];
  return q.s - p.s + p.d + q.d;
}

describe("the walled village's fights, as placed", () => {
  for (const seed of [1, 8]) it(`seed ${seed}: the roster, its ground, its sight lines and the shrines`, () => {
    const was = build(false, seed);
    const l = build(true, seed);
    const ph = new PhysicsWorld(l);
    const by = new Map(l.spawns.enemies.map((e) => [e.id, e]));
    expect(by.size).toBe(l.spawns.enemies.length);
    for (const id of F.out) expect(by.has(id), `${id} left`).toBe(false);
    for (const id of [2020, 2021, 2022, 2023, 2024, ...WOOD]) expect(was.spawns.enemies.some((e) => e.id === id), `${id} is new`).toBe(false);
    expect(CAMP.map((id) => [by.get(id)!.class, by.get(id)!.groupId])).toEqual([['bandit', 205], ['bandit', 205], ['bandit', 205], ['archer', 205]]);
    // (their `letGo` is no border: two rules hang on the field, and its distance is out of reach. A lieutenant in this group would take them home with him)
    for (const id of [2020, 2021, 2022]) expect(by.get(id)!.letGo, `${id} keeps the two rules`).toEqual(F.camp.rules);
    expect(F.camp.rules.post).toBeGreaterThanOrEqual(200);
    expect(l.spawns.enemies.filter((e) => e.groupId === 205).map((e) => e.id).sort((a, b) => a - b)).toEqual(CAMP);
    expect([by.get(F.duel.id)!.class, by.get(F.duel.id)!.groupId]).toEqual(['berserker', 206]);
    expect(l.spawns.enemies.filter((e) => e.groupId === 206)).toHaveLength(1); // (alone: his own group, and nobody shouts to him)
    expect(SQUAD.map((id) => by.get(id)!.groupId)).toEqual([202, 202, 202, 202]);
    // nobody else moved
    const mine = new Set<number>([...CAMP, ...F.out, F.bridgeGuard.id, F.duel.id, ...WOOD]);
    // (one thing more: the last red gate calls the two reds at the pond, `CAMP_ALARM`; but for that they are who they were)
    const called: readonly number[] = CAMP_ALARM.reds;
    for (const id of called) expect(by.get(id)!.alarm, `${id} is called by the gate`).toBeDefined();
    expect(l.spawns.enemies.filter((e) => !mine.has(e.id)).map((e) => (called.includes(e.id) ? { ...e, alarm: undefined } : e))).toEqual(was.spawns.enemies.filter((e) => !mine.has(e.id)));

    const bad: string[] = [];
    for (const id of [...CAMP, F.bridgeGuard.id, F.duel.id]) {
      const p = by.get(id)!.pos;
      if (Math.abs(ph.groundHeight(p.x, p.z, p.y + 0.3).y - p.y) > 0.05) bad.push(`${id} does not stand on the ground`);
      if (!ph.isFree(box3(p.x - 0.35, p.y + 0.42, p.z - 0.35, p.x + 0.35, p.y + 1.75, p.z + 0.35))) bad.push(`${id} stands in something`);
      if (ph.waterAt(p.x, p.z)) bad.push(`${id} stands in water`);
    }
    // sight: eye to chest, both ways the same
    const sees = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => ph.lineOfSight({ x: a.x, y: a.y + 1.6, z: a.z }, { x: b.x, y: b.y + 1.1, z: b.z });
    const duel = { x: F.duel.at[0], y: ph.groundHeight(F.duel.at[0], F.duel.at[1], 40).y, z: F.duel.at[1] };
    const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
    for (const a of CAMP) for (const b of SQUAD) if (far(by.get(a)!.pos, by.get(b)!.pos) < 30) bad.push(`${a} and ${b} stand ${far(by.get(a)!.pos, by.get(b)!.pos).toFixed(0)} m apart`);
    for (const id of [...CAMP, ...SQUAD]) if (far(by.get(id)!.pos, duel) < 30) bad.push(`${id} stands ${far(by.get(id)!.pos, duel).toFixed(0)} m from the berserker`);
    // (nobody on the ground has a line to him at any distance; the archer on her roof looks over the garden's walls, from farther
    //  than any archer watches or shoots: from every corner of his square, 12 × 12 m)
    for (const id of SQUAD) for (const p of [by.get(id)!.pos, ...(by.get(id)!.patrol ?? [])]) if (by.get(id)!.class !== 'archer' && sees(p, duel)) bad.push(`the squad (${id} at ${p.x}, ${p.z}) sees the berserker`);
    for (const [dx, dz] of [[-6, -6], [6, -6], [-6, 6], [6, 6], [0, 0]]) if (far(by.get(2008)!.pos, { x: duel.x + dx, z: duel.z + dz }) <= ARCHER.watchRange) bad.push(`the roof archer reaches the berserker's square at (${duel.x + dx}, ${duel.z + dz})`);
    // from the gate to the rice camp nobody on the road is in his sight inside 24 m (an alert enemy's range)
    const open: string[] = [];
    for (const [x, z] of TOWN_ROAD) {
      if (x < -36 || z < 100 || x > -15) continue;
      const p = { x, y: ph.groundHeight(x, z, 24.6).y, z };
      if (z < 141 && sees(duel, p)) open.push(`(${x}, ${z}) at ${far(p, duel).toFixed(0)} m`);
    }
    if (open.some((q) => Number(/at (\d+) m/.exec(q)![1]) <= 24)) bad.push(`the berserker sees the road at ${open.join('; ')}`);
    // the squad's four at least 3 m apart; the camp's archer has no line to the gateway or the shrine
    for (const a of SQUAD) for (const b of SQUAD) if (a < b && far(by.get(a)!.pos, by.get(b)!.pos) < 3) bad.push(`${a} and ${b} under 3 m apart`);
    const archer = by.get(2023)!.pos;
    for (const [n, x, z] of [['the main gateway', -36, 137.5], ['the shrine', ...F.shrines.outside.at]] as const) if (far(archer, { x, z }) <= ARCHER.watchRange && sees(archer, { x, y: ph.groundHeight(x, z, 25).y, z })) bad.push(`the camp's archer can shoot at ${n}`);

    // the shrine: moved in place, dry, level, nobody of leg 2 within 16 m (as they all stand on the finished level, the bridge guard with them); the leap's checkpoint, no shrine; the walks back
    const leap = l.checkpoints.find((q) => q.name === F.leap.was)!;
    expect([leap.pos.x, leap.pos.z, !!leap.shrine]).toEqual([...F.leap.at, false]);
    const names = l.checkpoints.map((c) => c.name);
    expect(names).not.toContain('Hamlet shrine');
    expect(l.checkpoints.map((c) => c.id)).toEqual(was.checkpoints.map((c) => c.id));
    const leg2 = l.spawns.enemies.filter((e) => e.leg === 2);
    expect(leg2.map((e) => e.id)).toEqual(expect.arrayContaining([...CAMP, ...SQUAD, F.duel.id, ...WOOD]));
    for (const s of Object.values(F.shrines)) {
      const c = l.checkpoints.find((q) => q.name === s.name)!;
      expect(c.shrine).toBe(true);
      if (ph.waterAt(c.pos.x, c.pos.z)) bad.push(`${s.name} stands in water`);
      // (but for its own lantern, by its number: that he gets away from it is played in saveLanterns.test.ts)
      const own = ownLanternBody(l, c), clear = new PhysicsWorld({ ...l, solids: l.solids.filter((q) => q.id !== own) });
      if (!clear.isFree(box3(c.pos.x - 1, c.pos.y + 0.5, c.pos.z - 1, c.pos.x + 1, c.pos.y + 1.9, c.pos.z + 1))) bad.push(`${s.name} is not clear`);
      for (const e of leg2) for (const p of [e.pos, ...(e.patrol ?? [])]) if (far(p, c.pos) < 16) bad.push(`${e.id} within 16 m of ${s.name} at (${p.x}, ${p.z})`);
      if (!l.decor.some((d) => d.tag === 'resume-shrine' && far(d.pos, c.pos) < 4)) bad.push(`${s.name} has no lantern`);
    }
    // the walks back, for every fight past the main gate
    const post = (id: number): number[] => [by.get(id)!.pos.x, by.get(id)!.pos.z];
    const fights: [string, readonly number[]][] = [['camp', F.camp.fire], ...SQUAD.map((id): [string, readonly number[]] => [String(id), post(id)]), ["the squad's fire", [36.5, 102.5]], ['berserker', post(F.duel.id)]];
    const back = Object.fromEntries(fights.map(([n, at]) => [n, Math.round(walk(F.shrines.outside.at, at))]));
    console.log(`seed ${seed}: walks back ${JSON.stringify(back)}; the berserker's lines to the road: ${open.join('; ') || 'none'}`);
    // (printed, not judged: a death takes the world back to the shrine, so the stretch from shrine to shrine is what is measured; the
    //  Mechanics Lead withdrew the 175 m of the old rule, 2026-12-22)
    expect(bad).toEqual([]);
  }, 120_000);
});
