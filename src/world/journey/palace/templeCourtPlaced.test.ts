// WHAT IS PLACED IN THE TEMPLE's GARDEN (seed 1, garden, ground and the hall before the lane on for this file's one build: the garden needs the hall there): its grille waits for the three keepers by name, its eight stand
// at their posts, nobody is posted in what the garden shuts off, three shrines stand in his way, the entrance's on the terrace, each keeps the palace's rules and
// heals him once, and the main way runs through it on the floor. Heights are written as the palace is built; `UP` (`palaceLift`) carries them to the finished level.
import { beforeAll, describe, expect, it } from 'vitest';
import { barredGateProblems } from '../../../core/barredGates';
import { BODY_SIZE, type Level } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { BossFights, healAtShrine, resumeYaw, retiredTo, SHRINE_RADIUS, shrineInReach, ShrineTracker, shrinesOf, validReturnPose } from '../../../game/resume';
import { farPatches, shrineZoneProblems, shutGates } from '../../../game/shrineBarriers';
import { shrineResumeProblems } from '../../ascent/validate';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { ARROW_WALK } from './arrowWalk';
import { GARDEN_PLAN as P } from './gardenPlan';
import { GARRISON } from './garrison';
import { fortGraph, palaceLift, type FortGraph } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { COURT, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, ENTRANCE_SHRINE, TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000;
type P2 = readonly [number, number];
/** a line of points, 0.1 m apart */
const along = (way: readonly P2[]): P2[] => way.slice(1).flatMap(([x1, z1], i) => {
  const [x0, z0] = way[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.1));
  return Array.from({ length: n + 1 }, (_, k): P2 => [x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
});
describe("what is placed in the temple's garden (seed 1), the hall before the lane", () => {
  let L: Level, ph: PhysicsWorld, g: FortGraph, UP: number;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    ph = new PhysicsWorld(L);
    g = fortGraph(L);
    UP = palaceLift(L);
  }, T);
  const inPalace = (z: number) => z > 740 && z < 965;
  const shrine = (id: number) => L.checkpoints.find((c) => c.id === id)!;

  it('gate 4 is the grille: it fills the gatehouse’s opening and waits for the three keepers by name', () => {
    const q = (L.barredGates ?? []).find((b) => b.id === 4)!, G = COURT.gatehouse, B = q.bar[0];
    expect([q.look, q.keepers, q.only, q.groups, q.courtName]).toEqual(['portcullis', true, [3080, 3081, 3084], [530], undefined]);
    const fills = (b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }) => b.min.x <= P.gate.x0 + 0.01 && b.max.x >= P.gate.x1 - 0.01 && b.min.y <= P.floor + UP + 0.05 && b.max.y >= G.head + UP - 0.05 && b.min.z >= P.gate.z - 0.01 && b.max.z <= G.z1;
    expect(fills(B)).toBe(true);
    // THE CONTROL: half a metre too narrow, on either side, or half a metre short at the top
    expect([{ ...B, max: { ...B.max, x: B.max.x - 0.5 } }, { ...B, min: { ...B.min, x: B.min.x + 0.5 } }, { ...B, max: { ...B.max, y: B.max.y - 0.5 } }].map(fills)).toEqual([false, false, false]);
    // (its court is the battle's ground, in the east with the avenue and the berserker's yard, and runs exactly to the bar: whoever stands at the shut grille is in it,
    // whoever is behind is not)
    const C = q.court;
    expect([C.min.x, C.max.x, C.min.z]).toEqual([P.ground.x0, P.berserkerGate.yard.x1, P.ground.z0]);
    expect(C.max.z).toBeCloseTo(B.min.z, 6);
    // (no wall-walk's deck cuts its height)
    expect([C.min.y, C.max.y].map((y) => +(y - UP).toFixed(3))).toEqual([COURT_SPACE.y0, COURT_SPACE.y1]);
    // (it covers every keeper at his post, the pagoda's balcony and the yard too, and the sorceress a metre over it. Its height is the floor's band, by the contract, and
    // the ice lies under that: a keeper counts at any height)
    expect(barredGateProblems({ ...L, barredGates: [q] })).toEqual([]);
    for (const id of q.only!) {
      const e = L.spawns.enemies.find((s) => s.id === id)!, low = id === 3080 ? P.lake.ice + UP - 0.1 : C.min.y;
      expect([e.pos.x > C.min.x, e.pos.x < C.max.x, e.pos.y > low, e.pos.y < C.max.y, e.pos.z > C.min.z, e.pos.z < C.max.z], `${id}`).toEqual([true, true, true, true, true, true]);
    }
    expect(L.spawns.enemies.find((s) => s.id === 3084)!.pos.y + 1).toBeLessThan(C.max.y);
  });
  it('the gates on his way are the sanmon, G-D, gate 3, the grille and his doors; those of what the garden shuts off are gone', () => {
    const ids = (L.barredGates ?? []).filter((b) => inPalace(b.bar[0].min.z)).map((b) => b.id).sort((a, b) => a - b);
    // (gate 5 is the hall's way out)
    for (const id of [1, 2, 3, 4, 5, 8]) expect(ids, `gate ${id}`).toContain(id);
    for (const id of [6, 14, 15]) expect(ids, `gate ${id}`).not.toContain(id);
  });
  it('its eight stand at their posts, and nobody is posted where he cannot come', () => {
    const E = L.spawns.enemies;
    for (const p of COURT_POSTS) {
      const e = E.find((s) => s.id === p.id)!;
      expect([e.class, e.groupId], `${p.id}`).toEqual([p.class, p.group]);
      expect(Math.hypot(e.pos.x - p.at[0], e.pos.y - UP - p.at[1], e.pos.z - p.at[2]), `${p.id}: off his post`).toBeLessThan(0.15);
    }
    expect(E.filter((s) => s.groupId === 530).map((s) => s.id).sort(), 'nobody else in their group').toEqual(COURT_POSTS.map((p) => p.id).sort());
    const inHall = new Set(GARRISON.filter((p) => p.space === 'HALL' || p.space === 'W5').map((p) => p.group));
    const shut = E.filter((s) => s.groupId !== undefined && [505, 506, 507, 508, 509, 510, 511, 512, 516, 517, 519, 521, 522].includes(s.groupId) && !inHall.has(s.groupId));
    expect(shut.map((s) => s.id)).toEqual([]);
    // (by name: the heavy and the two squads whose rooms the garden takes)
    const taken = [3023, 3024, 3025, 3026, 3027, 3028, 3029];
    expect(E.filter((s) => taken.includes(s.id)).map((s) => s.id), 'gone with their rooms').toEqual([]);
    expect(taken.filter((id) => !GARRISON.some((p) => p.id === id)), 'THE CONTROL: the palace without the garden posts every one of them').toEqual([]);
    expect(E.filter((s) => inHall.has(s.groupId)).length, "the hall's own people").toBeGreaterThan(0);
    expect(new Set(E.map((s) => s.id)).size, 'every id once').toBe(E.length);
    // (the forecourt's two reds stand back, 16 m from the shrine)
    for (const id of [3033, 3034]) expect(Math.hypot(E.find((s) => s.id === id)!.pos.x - COURT_HEAD_SHRINE.x, E.find((s) => s.id === id)!.pos.z - COURT_HEAD_SHRINE.z)).toBeGreaterThan(16);
  });
  it('three shrines: 22 at the sanmon, 23 at the entrance, 25 at the great stair’s head; 24 is nobody’s', () => {
    const S = (id: number) => L.checkpoints.find((c) => c.id === id);
    expect(S(22)?.shrine).toBe(true);
    expect(S(24)).toBeUndefined();
    for (const [id, at] of [[23, ENTRANCE_SHRINE], [25, COURT_HEAD_SHRINE]] as const) {
      const c = S(id)!;
      expect([c.shrine, Math.hypot(c.pos.x - at.x, c.pos.z - at.z) < 0.01, Math.abs(c.pos.y - UP - at.y) < 0.1], `${id}`).toEqual([true, true, true]);
    }
    expect([ENTRANCE_SHRINE.x, ENTRANCE_SHRINE.z, COURT_HEAD_SHRINE.x, COURT_HEAD_SHRINE.z], "the plan's places").toEqual([...P.shrines.entrance, ...P.shrines.behindTheGate]);
    expect(S(25)!.activateZones ?? []).toEqual([]);
    // (16 m from every post, the lead's limit, behind the south wall too)
    const near = L.spawns.enemies.filter((e) => [S(23)!, S(25)!].some((c) => Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) < 16 && Math.abs(e.pos.y - c.pos.y) < 6));
    expect(near.map((e) => e.id)).toEqual([]);
  });

  // THE PALACE's RULES FOR A SHRINE's PLACE (`shrines.test.ts` holds its four of today to them), for the two that stand elsewhere with the garden built
  describe('the entrance shrine keeps the palace’s rules for its place (needs the terrace)', () => {
    // (the landing is 1.5 m high, less than a shrine reaches up and down, so it takes him on the lawn beside it as well. That gives nobody anything in the middle of the fight: a shrine is
    //  reached once, and whoever is on the lawn has come over the landing)
    it('it stands on the landing, and whoever has come in over it gets nothing more from it on the lawn below', () => {
      const c = shrine(23), D = P.terrace.floor, lawn: Vec3[] = [];
      expect([c.pos.x > D.x0, c.pos.x < D.x1, c.pos.z > D.z0, c.pos.z < D.z1, Math.abs(c.pos.y - UP - P.terrace.top) < 0.02]).toEqual([true, true, true, true, true]);
      for (let x = c.pos.x - SHRINE_RADIUS; x <= c.pos.x + SHRINE_RADIUS; x += 0.25) for (let z = c.pos.z - SHRINE_RADIUS; z <= c.pos.z + SHRINE_RADIUS; z += 0.25) {
        const y = ph.groundHeight(x, z, c.pos.y + 0.5).y;
        if (y < P.floor + UP + 0.1 && shrineInReach({ x, y, z }, c, ph)) lawn.push({ x, y, z });
      }
      const at = (pos: Vec3) => ({ pos, alive: true, grounded: true });
      const came = new ShrineTracker(shrinesOf(L).filter((q) => q.id === 23), ph), never = new ShrineTracker(shrinesOf(L).filter((q) => q.id === 23), ph);
      expect(came.step(at({ x: (D.x0 + D.x1) / 2, y: P.terrace.top + UP, z: D.z0 + 1 }), false), 'the landing wakes it').toBeTruthy();
      expect(lawn.filter((p) => came.step(at(p), false)).length).toBe(0);
      // THE CONTROL: it would take him down there, had he never come over the landing
      expect(lawn.length).toBeGreaterThan(0);
      expect(never.step(at(lawn[0]), false)).toBeTruthy();
    });
    it('he can stand there, on level floor, and 4 m toward the way on are free', () => {
      const c = shrine(23), pose = validReturnPose(ph, c.pos), yaw = resumeYaw(L, c);
      expect(pose).not.toBeNull();
      expect([Math.hypot(pose!.x - c.pos.x, pose!.z - c.pos.z) < 1e-6, Math.abs(pose!.y - c.pos.y) < 0.02]).toEqual([true, true]);
      for (let a = 0; a < 32; a++) for (const r of [0.5, 1, 1.5]) expect(Math.abs(ph.groundHeight(c.pos.x + Math.cos((a / 16) * Math.PI) * r, c.pos.z + Math.sin((a / 16) * Math.PI) * r, c.pos.y + 1.5).y - c.pos.y), `${r} m round him`).toBeLessThan(0.3);
      for (let d = 0.5; d <= 4; d += 0.5) {
        const x = c.pos.x + Math.sin(yaw) * d, z = c.pos.z + Math.cos(yaw) * d, y = ph.groundHeight(x, z, c.pos.y + 1).y;
        expect(Math.abs(y - c.pos.y), `${d} m ahead`).toBeLessThan(0.45);
        expect(ph.isFree(box3(x - 0.35, y + 0.45, z - 0.35, x + 0.35, y + 1.7, z + 0.35)), `${d} m ahead`).toBe(true);
      }
    });
    // (the level's own rule, `SHRINE_OPEN`: 3 m to every solid; only named shrines have less)
    it('open ground round it, and a way on foot from its zones; the first begins behind gate 3’s bar', () => {
      const c = shrine(23), G = ARROW_WALK.g3, Q = P.terrace;
      expect(shrineResumeProblems({ ...L, checkpoints: [c] })).toEqual([]);
      expect(Math.min(...c.activateZones!.map((b) => b.min.z)), 'none begins before gate 3’s bar, in the lane').toBe(Q.passage.z0 + 1.5);
      // THE CONTROL: a zone from gate 3's passage to the steps' head has its middle at the steps' foot, and from there the same rule finds no way up
      const low = box3(G.passage[0], P.floor + UP - 0.5, P.bounds.z0 + 0.2, G.passage[1], Q.top + UP + 2.4, Q.floor.z0);
      expect(shrineResumeProblems({ ...L, checkpoints: [{ ...c, activateZones: [low] }] }).join(), 'the passage').toContain('not walkable from its activation zone');
    }, T);
    it('he wakes facing the way on, to 60 degrees', () => {
      const c = shrine(23), yaw = resumeYaw(L, c), [x, z] = ENTRANCE_SHRINE.toward, l = Math.hypot(x - c.pos.x, z - c.pos.z);
      expect((Math.sin(yaw) * (x - c.pos.x) + Math.cos(yaw) * (z - c.pos.z)) / l).toBeGreaterThanOrEqual(0.5);
    });
    it('its lantern stands beside him on the ground, 1 to 1.5 m off, never ahead of him, and a metre off the way', () => {
      const c = shrine(23), yaw = resumeYaw(L, c), l = L.decor.filter((q) => q.tag === 'resume-shrine' && Math.hypot(q.pos.x - c.pos.x, q.pos.z - c.pos.z) < 3);
      expect(l.length).toBe(1);
      const dx = l[0].pos.x - c.pos.x, dz = l[0].pos.z - c.pos.z;
      expect(Math.hypot(dx, dz)).toBeGreaterThan(1);
      expect(Math.hypot(dx, dz)).toBeLessThan(1.5);
      expect(dx * Math.sin(yaw) + dz * Math.cos(yaw), 'ahead of him').toBeLessThan(0.5);
      expect(Math.abs(l[0].pos.y - ph.groundHeight(l[0].pos.x, l[0].pos.z, c.pos.y + 1).y)).toBeLessThan(0.01);
      expect(Math.min(...along(P.path).map(([x, z]) => Math.hypot(x - l[0].pos.x, z - l[0].pos.z))), 'off the way').toBeGreaterThan(1);
    });
    it('neither it nor the one behind the gate lies within 5 m of the far side of a wall or a gate, or is taken from there', () => {
      const far = farPatches({ ...L, checkpoints: [shrine(23), shrine(25)] }, 8);
      expect(far.filter((p) => p.dist <= 5 || p.counts).map((p) => `${p.shrineId}: ${p.dist.toFixed(2)} m, ${p.kind}, ${p.by}`)).toEqual([]);
    }, T);
    it('every place in its zones has a short way to it', () => expect(shrineZoneProblems({ ...L, checkpoints: [shrine(23)] })).toEqual([]), T);
  });
  it('a run saved at the old temple walk (21) or the old terrace (24) wakes at a shrine that stands: 25 and 23', () => {
    expect(L.checkpoints.some((c) => c.id === 21 || c.id === 24)).toBe(false);
    expect([retiredTo(L, 21), retiredTo(L, 24)]).toEqual([25, 23]);
  });
  it('whoever comes up the steps from gate 3 wakes the entrance shrine, whichever side he hugs (needs the terrace)', () => {
    const G = ARROW_WALK.g3, Q = P.terrace, r = BODY_SIZE.ninja.radius, missed: string[] = [], high = Q.floor.z0 + r;
    /** does the shrine take him on this way, his feet on the highest floor under them? */
    const takes = (way: readonly P2[]) => {
      const tracker = new ShrineTracker(shrinesOf(L).filter((c) => c.id === 23), ph);
      return along(way).some(([x, z]) => tracker.step({ pos: { x, y: ph.groundHeight(x, z, Q.top + UP + 0.5).y, z }, alive: true, grounded: true }, false));
    };
    for (let k = 0; k <= 10; k++) for (const side of [Q.floor.x0 + r, Q.floor.x1 - r]) {
      const at = (a: number, b: number) => a + r + ((b - a - 2 * r) * k) / 10, x = at(G.passage[0], G.passage[1]), s = at(Q.up.x0, Q.up.x1);
      // (from behind the leaves up the passage and the steps, then hard along the terrace's south edge to either side)
      if (!takes([[x, G.z0 + 1], [x, high], [side, high]])) missed.push(`by the passage at x ${x.toFixed(2)}, then to x ${side}`);
      // (and with his first footing up on the terrace, whatever he jumped on the way)
      if (!takes([[s, high], [side, high]])) missed.push(`first down on the terrace at x ${s.toFixed(2)}, then to x ${side}`);
    }
    expect(missed).toEqual([]);
    // THE CONTROL: with the leaves shut nobody takes it from the lane before them
    const shut = new PhysicsWorld(L);
    shut.setDynamicSolids(shutGates(L));
    const lane = new ShrineTracker(shrinesOf(L).filter((c) => c.id === 23), shut);
    expect(along([[G.passage[0] + r, G.z0 - 1], [G.passage[0] + r, G.z0 - r], [G.passage[1] - r, G.z0 - r]]).some(([x, z]) => lane.step({ pos: { x, y: P.floor + UP, z }, alive: true, grounded: true }, false))).toBe(false);
  });
  it('the entrance shrine and the one behind the gate heal him to full, each once in a run', () => {
    const tracker = new ShrineTracker(shrinesOf(L), ph), healed: string[] = [];
    let hp = 0;
    const he = { alive: () => true, hp: () => hp, maxHp: () => 5, heal: (n: number) => { hp += n; return n; } }, bus = { emit: (_: 'heal', e: { amount: number; source: string }) => void healed.push(`${e.amount} ${e.source}`) };
    /** as the game does it (game/main.ts): he stands there, and whether that counts as a boss's fight is asked as there */
    const stand = (id: number) => {
      const c = shrine(id), fight = new BossFights().inFight(c.pos, L.forts, () => true), at = tracker.step({ pos: c.pos, alive: true, grounded: true }, fight);
      if (at) healAtShrine(he, bus);
      return at?.id ?? null;
    };
    for (const id of [23, 25]) { hp = 2; expect([stand(id), hp], `${id}`).toEqual([id, 5]); }
    for (const id of [23, 25]) { hp = 2; expect([stand(id), hp], `${id} a second time`).toEqual([null, 2]); }
    expect(healed).toEqual(['3 shrine', '3 shrine']);
  });

  it('the plan of ways: from the lane into the garden and through the grille into his court, and no space that is shut', () => {
    expect(g.ways.main).toEqual(['K0', 'KD', 'HALL', 'K3', 'K5', 'K8']);
    const ids = new Set(g.spaces.map((s) => s.id));
    for (const l of g.links) expect([ids.has(l.a), ids.has(l.b)], `${l.a} – ${l.b}`).toEqual([true, true]);
    const court = g.spaces.find((s) => s.id === 'K5')!;
    expect([court.box.min.x, court.box.max.x, court.box.min.z, court.box.max.z], 'with the berserker’s yard').toEqual([P.ground.x0, P.berserkerGate.yard.x1, P.ground.z0, P.ground.z1]);
    expect(g.links.filter((l) => (l.a === 'K5' && l.b === 'K8') || (l.a === 'K8' && l.b === 'K5')).length).toBe(1);
  });
  it('the main way is the plan’s path, and lies on the floor he walks on, all through the garden', () => {
    const path = (L.paths ?? []).find((p) => p.id === 'temple-forecourt')!, bad: string[] = [], line = along(path.points.map((p): P2 => [p.x, p.z]));
    for (const [x, z] of P.path) { const d = Math.min(...line.map((q) => Math.hypot(q[0] - x, q[1] - z))); if (d > 0.3) bad.push(`the way passes (${x}, ${z}) ${d.toFixed(1)} m off`); }
    for (const q of path.points.filter((p) => p.z > P.bounds.z0 && p.z < P.bounds.z1)) {
      const floor = ph.groundHeight(q.x, q.z, q.y + 0.3).y;
      if (Math.abs(floor - q.y) > 0.05) bad.push(`(${q.x}, ${q.z}): the way at ${q.y.toFixed(2)}, the floor at ${floor.toFixed(2)}`);
    }
    expect(bad).toEqual([]);
    expect((L.paths ?? []).filter((p) => p.id === 'palace-island-loop' || p.id === 'palace-west').map((p) => p.id), 'the ways over the lake').toEqual([]);
  });
});
