// WHAT IS PLACED IN THE TEMPLE's COURT (seed 1, both switches on for this file's one build): its grille waits for the three keepers by name, its eight stand
// at their posts, nobody is posted in what the court shuts off, three shrines stand in his way, and the main way runs through it on the floor.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { GARRISON } from './garrison';
import { fortGraph, type FortGraph } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { COURT_WAY } from './palace';
import { COURT, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, ENTRANCE_SHRINE, TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000;
// (twice: with the audience hall where it is, and with the hall before the lane, `HALL_FIRST_ON`: the two go live together)
for (const hall of [false, true]) describe(`what is placed in the temple's court (seed 1), ${hall ? 'the hall before the lane' : 'the hall where it was'}`, () => {
  let L: Level, ph: PhysicsWorld, g: FortGraph;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
    HALL_FIRST_ON.on = hall;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    ph = new PhysicsWorld(L);
    g = fortGraph(L);
  }, T);
  const inPalace = (z: number) => z > 740 && z < 965;

  it('gate 4 is the grille: it fills the gatehouse’s opening and waits for the three keepers by name', () => {
    const q = (L.barredGates ?? []).find((b) => b.id === 4)!, G = COURT.gatehouse, B = q.bar[0];
    expect([q.look, q.keepers, q.only, q.groups, q.courtName]).toEqual(['portcullis', true, [3080, 3081, 3084], [530, 531, 532], undefined]);
    const fills = (b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }) => b.min.x <= G.open[0] + 0.01 && b.max.x >= G.open[1] - 0.01 && b.min.y <= 68.05 && b.max.y >= G.head - 0.05 && b.min.z >= G.z0 - 0.01 && b.max.z <= G.z1;
    expect(fills(B)).toBe(true);
    // THE CONTROL: half a metre too narrow, on either side, or half a metre short at the top
    expect([{ ...B, max: { ...B.max, x: B.max.x - 0.5 } }, { ...B, min: { ...B.min, x: B.min.x + 0.5 } }, { ...B, max: { ...B.max, y: B.max.y - 0.5 } }].map(fills)).toEqual([false, false, false]);
    // (its court runs exactly to the bar: whoever stands at the shut grille is in it, whoever is behind is not)
    expect(q.court.max.z).toBeCloseTo(B.min.z, 6);
    // (its court covers every keeper at his post, the pagoda's balcony too, and the sorceress a metre over it)
    for (const id of q.only!) { const e = L.spawns.enemies.find((s) => s.id === id)!, C = q.court; expect([e.pos.x > C.min.x, e.pos.x < C.max.x, e.pos.y > C.min.y, e.pos.y < C.max.y, e.pos.z > C.min.z, e.pos.z < C.max.z], `${id}`).toEqual([true, true, true, true, true, true]); }
    expect(L.spawns.enemies.find((s) => s.id === 3084)!.pos.y + 1).toBeLessThan(q.court.max.y);
  });
  it('the gates on his way are the sanmon, G-D, gate 3, the grille and his doors; those of what the court shuts off are gone', () => {
    const ids = (L.barredGates ?? []).filter((b) => inPalace(b.bar[0].min.z)).map((b) => b.id).sort((a, b) => a - b);
    for (const id of [1, 2, 3, 4, 8]) expect(ids, `gate ${id}`).toContain(id);
    // (gate 5 is the hall's way out: on his way with the hall first, shut off with it otherwise)
    expect(ids.includes(5), 'gate 5').toBe(hall);
    for (const id of [6, 14, 15]) expect(ids, `gate ${id}`).not.toContain(id);
  });
  it('its eight stand at their posts, and nobody is posted where he cannot come', () => {
    const E = L.spawns.enemies;
    for (const p of COURT_POSTS) {
      const e = E.find((s) => s.id === p.id)!;
      expect([e.class, e.groupId], `${p.id}`).toEqual([p.class, p.group]);
      expect(Math.hypot(e.pos.x - p.at[0], e.pos.y - p.at[1], e.pos.z - p.at[2]), `${p.id}: off his post`).toBeLessThan(0.15);
    }
    const inHall = new Set(GARRISON.filter((p) => p.space === 'HALL' || p.space === 'W5').map((p) => p.group));
    const shut = E.filter((s) => s.groupId !== undefined && [505, 506, 507, 508, 509, 510, 511, 512, 516, 517, 519, 521, 522].includes(s.groupId) && !(hall && inHall.has(s.groupId)));
    expect(shut.map((s) => s.id)).toEqual([]);
    expect(E.filter((s) => inHall.has(s.groupId)).length > 0, "the hall's own people").toBe(hall);
    expect(new Set(E.map((s) => s.id)).size, 'every id once').toBe(E.length);
    // (the forecourt's two reds stand back, 16 m from the shrine)
    for (const id of [3033, 3034]) expect(Math.hypot(E.find((s) => s.id === id)!.pos.x - COURT_HEAD_SHRINE.x, E.find((s) => s.id === id)!.pos.z - COURT_HEAD_SHRINE.z)).toBeGreaterThan(16);
  });
  it('three shrines: 22 at the sanmon, 23 in the covered way, 25 at the great stair’s head; 24 is nobody’s', () => {
    const S = (id: number) => L.checkpoints.find((c) => c.id === id);
    expect(S(22)?.shrine).toBe(true);
    expect(S(24)).toBeUndefined();
    for (const [id, at] of [[23, ENTRANCE_SHRINE], [25, COURT_HEAD_SHRINE]] as const) {
      const c = S(id)!;
      expect([c.shrine, Math.hypot(c.pos.x - at.x, c.pos.z - at.z) < 0.01, Math.abs(c.pos.y - at.y) < 0.1], `${id}`).toEqual([true, true, true]);
    }
    expect(S(25)!.activateZones ?? []).toEqual([]);
    // (16 m from every post, the lead's limit. The covered way runs along the lane's back: behind the south wall, 81 high, stand two of the lane's,
    // who neither see him there nor come over it)
    const near = L.spawns.enemies.filter((e) => [S(23)!, S(25)!].some((c) => Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) < 16 && Math.abs(e.pos.y - c.pos.y) < 6));
    expect(near.filter((e) => e.pos.z > 833).map((e) => e.id), 'on his side of the wall').toEqual([]);
    expect(near.map((e) => e.id).sort(), 'behind it').toEqual([3011, 3013]);
    for (const e of near) { const c = S(23)!, up = (q: { x: number; y: number; z: number }) => ({ x: q.x, y: q.y + 1.5, z: q.z }); expect(ph.lineOfSight(up(e.pos), up(c.pos)), `${e.id} sees the shrine`).toBe(false); }
  });
  it('the plan of ways: from the lane into the court and through the grille into his court, and no space that is shut', () => {
    expect(g.ways.main).toEqual(hall ? ['K0', 'KD', 'HALL', 'K3', 'K5', 'K8'] : ['K0', 'KD', 'K3', 'K5', 'K8']);
    const ids = new Set(g.spaces.map((s) => s.id));
    for (const l of g.links) expect([ids.has(l.a), ids.has(l.b)], `${l.a} – ${l.b}`).toEqual([true, true]);
    const court = g.spaces.find((s) => s.id === 'K5')!;
    expect([court.box.min.x, court.box.max.x, court.box.min.z, court.box.max.z]).toEqual([COURT_SPACE.x0, COURT_SPACE.x1, COURT_SPACE.z0, COURT_SPACE.z1]);
    expect(g.links.filter((l) => (l.a === 'K5' && l.b === 'K8') || (l.a === 'K8' && l.b === 'K5')).length).toBe(1);
  });
  it('the main way lies on the floor he walks on, all through the court', () => {
    const path = (L.paths ?? []).find((p) => p.id === 'temple-forecourt')!, bad: string[] = [];
    for (const [x, z] of COURT_WAY) {
      const q = path.points.find((p) => Math.hypot(p.x - x, p.z - z) < 0.01);
      if (!q) { bad.push(`(${x}, ${z}) is not on the path`); continue; }
      const floor = ph.groundHeight(x, z, q.y + 0.3).y;
      if (Math.abs(floor - q.y) > 0.05) bad.push(`(${x}, ${z}): the way at ${q.y.toFixed(2)}, the floor at ${floor.toFixed(2)}`);
    }
    expect(bad).toEqual([]);
    expect((L.paths ?? []).filter((p) => p.id === 'palace-island-loop' || p.id === 'palace-west').map((p) => p.id), 'the ways over the lake').toEqual([]);
  });
});
