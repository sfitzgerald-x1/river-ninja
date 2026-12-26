import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { buildJourney } from '../../ascent/journey';
import { COURT_POSTS } from './courtKeepers';
import { doorTag } from './gardenDoors';
import { groupStage, type GardenGroups } from './gardenGroups';
import { GARDEN_PLAN as P } from './gardenPlan';
import { OFF_THE_WALK, springCrowd, type CrowdMember, type GardenCrowd } from './gardenWaves';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = 600000, EYE = 1.5, BOW = 40;
let L: Level, S: GardenGroups, C: GardenCrowd, ph: PhysicsWorld, up: number;
beforeAll(() => {
  const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was; }
  S = groupStage(L)!; C = springCrowd(L)!; ph = new PhysicsWorld(L); up = palaceLift(L);
}, T);
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${(p.y - up).toFixed(1)}, ${p.z.toFixed(1)})`;
const eye = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + EYE, z: p.z });
const bows = () => C.crowd.filter((m) => m.class === 'archer');
/** nothing but the season's own leaves in the way of a body there */
const room = (p: Vec3) => { const q = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => s.tag !== doorTag(1)) }); return q.isFree(box3(p.x - 0.35, p.y + 0.45, p.z - 0.35, p.x + 0.35, p.y + 1.75, p.z + 0.35)); };

describe("spring's crowd", () => {
  it('nine bandits and, since every second archer is left out (OFF_THE_WALK, the captain, 26 Dec), five archers, and no id twice', () => {
    const n = (c: CrowdMember['class']) => C.crowd.filter((m) => m.class === c).length;
    expect([n('bandit'), n('archer')]).toEqual([9, 5]);
    expect(new Set([...C.mains, ...C.crowd.map((m) => m.id)]).size).toBe(16);
    expect([...C.crowd, ...C.refill.members].filter((m) => OFF_THE_WALK.includes(m.id)), 'the four left out are nowhere').toEqual([]);
    // (two of the archers were posts of the battle's first order, whose people `placeGardenGroups` takes away)
    const old = COURT_POSTS.map((p) => p.id);
    expect(L.spawns.enemies.filter((e) => !old.includes(e.id) && [...C.mains, ...C.crowd.map((m) => m.id)].includes(e.id)).map((e) => e.id), 'nobody else has one of these').toEqual([]);
    // (who is there as it opens: the five bows and three bandits on the walk, and the four who storm out of the gate; the last two follow as there is room. The Butcher in his niche is not counted until he is called)
    expect([C.crowd.filter((m) => !m.from && m.class === 'bandit').length, C.crowd.filter((m) => m.from).length]).toEqual([3, 6]);
    expect(C.crowd.filter((m) => !m.from).length + 4).toBeLessThanOrEqual(C.maxAlive);
    expect(C.crowd.slice(0, 12).filter((m) => m.from).map((m) => m.id), 'the four of the gate before the two who follow').toEqual([3094, 3095, 3096, 3097]);
    expect(C.crowd.filter((m) => m.from && m.post.y - up > P.tiers.mid - 0.1).map((m) => m.id), 'two of them run up onto the walk').toEqual([3094, 3095]);
  });
  it('everybody stands on firm ground of spring’s own, with room for a body, at his post and where he comes from', () => {
    const bad: string[] = [];
    for (const m of C.crowd) for (const p of [m.post, ...(m.by ?? []), ...(m.from ? [m.from] : [])]) {
      if (!S.grounds[1].some((g) => p.x >= g.min.x && p.x <= g.max.x && p.z >= g.min.z && p.z <= g.max.z)) bad.push(`${m.id} off the ground at ${show(p)}`);
      if (Math.abs(ph.groundHeight(p.x, p.z, p.y + 0.6).y - p.y) > 0.12) bad.push(`${m.id} in the air at ${show(p)}`);
      if (!room(p)) bad.push(`${m.id} in a solid at ${show(p)}`);
    }
    expect(bad).toEqual([]);
    const tops = bows().map((m) => m.post.y - up);
    expect([tops.filter((y) => Math.abs(y - P.tiers.high) < 0.1).length, tops.filter((y) => Math.abs(y - P.tiers.mid) < 0.1).length], 'on the high stage and on the arms').toEqual([2, 3]);
  });
  it('the refill: one for each of the crowd, of his class and to his post, with a new number, out of the door', () => {
    const R = C.refill, by = new Map(C.crowd.map((m) => [m.id, m]));
    expect([R.members.length, R.for.length, new Set([...R.members.map((m) => m.id), ...C.mains, ...by.keys()]).size]).toEqual([14, 14, 30]);
    R.members.forEach((m, i) => { const first = by.get(R.for[i])!; expect([m.class, m.post, m.yaw], `${m.id}`).toEqual([first.class, first.post, first.yaw]); });
    expect(L.spawns.enemies.filter((e) => R.members.some((m) => m.id === e.id)).map((e) => e.id), 'nobody else has one of these').toEqual([]);
    expect(R.from.every((id) => C.hides.some((h) => h.id === id))).toBe(true);
    for (const m of R.members) for (const p of [m.from!, ...m.by!]) expect(room(p), `${m.id} at ${show(p)}`).toBe(true);
    expect(C.bandits.map((id) => by.get(id)?.class)).toEqual(Array(9).fill('bandit'));
  });
  it('no two archers within 4.5 m of each other, and none on a stair’s head where he comes up', () => {
    const B = bows(), near: string[] = [];
    B.forEach((a, i) => B.slice(i + 1).forEach((b) => { const d = Math.hypot(a.post.x - b.post.x, a.post.z - b.post.z); if (d < 4.5) near.push(`${a.id} and ${b.id}: ${d.toFixed(1)} m`); }));
    for (const s of P.tiers.stairs) { const x = s.rises === '+x' ? s.rect.x1 : s.rect.x0, z = (s.rect.z0 + s.rect.z1) / 2; for (const a of B) if (Math.hypot(a.post.x - x, a.post.z - z) < 1.5) near.push(`${a.id} on the head of ${s.name}`); }
    expect(near).toEqual([]);
  });
  it('hardly a corner of the lawn without a bow over it: four fifths of it are seen, what is not lies near what is, and an archer sees the seal', () => {
    const open: Vec3[] = [], bare: string[] = [], M = P.tiers.decks.map((d) => d.rect);
    for (let x = P.open.x0 + 20; x <= G.x - 4; x += 2) for (let z = 857; z <= P.bounds.z1 - 2; z += 2) {
      const p = { x, y: P.floor + up, z };
      if (!S.grounds[1].some((g) => x >= g.min.x && x <= g.max.x && z >= g.min.z && z <= g.max.z) || Math.abs(ph.groundHeight(x, z, p.y + 0.6).y - p.y) > 0.3 || !room(p)) continue;
      if (!M.some((r) => x > r.x0 - 1 && x < r.x1 + 1 && z > r.z0 - 1 && z < r.z1 + 1)) open.push(p);
    }
    const sees = (m: CrowdMember, p: Vec3) => Math.hypot(m.post.x - p.x, m.post.z - p.z) <= BOW && ph.lineOfSight(eye(m.post), { ...p, y: p.y + 1.2 });
    for (const p of open) if (!bows().some((m) => sees(m, p))) bare.push(show(p));
    const each = bows().map((m) => `${m.id}: ${((100 * open.filter((p) => sees(m, p)).length) / open.length).toFixed(0)} %`);
    console.log(`LAWN ${open.length} places, without a bow ${bare.length}: ${bare.slice(0, 40).join(' ')}\nEACH SEES ${each.join(', ')}`);
    expect(open.length).toBeGreaterThan(150);
    // THREE LIMITS ARE WIDER FOR NOW (the captain, 26 Dec): every second bow of the walk is left out for the garden's opening, OFF_THE_WALK. They go back when the forty after it has decided the walk
    // (1: a fifth, not a tenth. The five who stay leave 60 of 373 spots bare, 16.1 %; the gate's and the wall's people get to every one of them on foot)
    expect(bare.length / open.length).toBeLessThan(0.2);
    const seen = open.filter((p) => bows().some((m) => sees(m, p)));
    // (right at a deck's edge he is under it for every bow up there: there the bandits have him)
    const atDeck = (p: Vec3) => M.some((r) => Math.hypot(Math.max(r.x0 - p.x, p.x - r.x1, 0), Math.max(r.z0 - p.z, p.z - r.z1, 0)) < 2.5);
    // (2: 8.5 m, not 3 m: with the five the furthest bare spot is 8.0 m from one that is seen)
    expect(open.filter((p) => !atDeck(p) && !seen.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 8.5)).map(show), 'far from every spot that is seen').toEqual([]);
    const seal = { x: 31, y: P.floor + up, z: 866 };
    // (3: one bow, not two: of the two who saw it 3125 is out, and 3088 stays)
    expect(bows().filter((m) => sees(m, seal)).length).toBeGreaterThanOrEqual(1);
  }, T);
});
const G = P.berserkerGate;
