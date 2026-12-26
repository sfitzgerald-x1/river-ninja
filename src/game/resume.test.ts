import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { box3, type Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { createPlayer } from '../mechanics/player';
import { BossFights, gatesPassed, SHRINE_CHEST, SHRINE_DY, SHRINE_RADIUS, ShrineTracker, groupActorIds, replaceGroups, retireGroups, type RetiringActor, resolveResumePose, resumePoint, resumeYaw, shrinesOf, validReturnPose } from './resume';

/** Flat ground at y 0 (x, z in −40..40), a kill volume pit at x 10..20, a 3 m crate at x −10. */
function flatLevel(checkpoints: Checkpoint[] = []): Level {
  return {
    terrain: terrainFromFn(-40, -40, 1, 81, 81, () => 0),
    solids: [{ id: 1, box: box3(-12, 0, -2, -8, 3, 2), material: 'wood' }],
    zones: [{ id: 2, kind: 'killVolume', box: box3(10, -5, -5, 20, 0.5, 5) }],
    rivers: [],
    bounds: box3(-40, -10, -40, 40, 60, 40),
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0.5, enemies: [] },
    checkpoints,
    forts: [],
    decor: [],
  } as unknown as Level;
}

describe('a gate built after he had passed there (BarredGate.openFrom)', () => {
  const at = (id: number, z: number) => ({ id, pos: { x: 0, y: 0, z }, shrine: true });
  const level = {
    checkpoints: [at(1, 0), at(94, 10), { id: 7, pos: { x: 0, y: 0, z: 15 } }, at(10, 20), at(11, 30)], retiredShrines: [{ id: 8, to: 1 }, { id: 9, to: 11 }],
    barredGates: [{ id: 23 }, { id: 24, openFrom: 10 }, { id: 25, openFrom: 77 }],
  } as unknown as Level;
  const passed = (shrine: number | null, shrines: number[]) => gatesPassed(level, { shrine, shrines });

  it('open for a run that has reached the first resume point beyond it, or a later one, today or where a retired one leads; shut for every other', () => {
    expect([passed(null, []), passed(1, [1]), passed(94, [1, 94]), passed(8, [1, 8])]).toEqual([[], [], [], []]);
    expect([passed(10, [1, 10]), passed(11, [1, 11]), passed(9, [1, 9]), passed(94, [1, 10, 94])]).toEqual([[24], [24], [24], [24]]);
  });
});

describe('resume pose', () => {
  it('a plain spot on flat ground validates; a spot in / beside a hazard, inside a solid or off the level does not', () => {
    const ph = new PhysicsWorld(flatLevel());
    const ok = validReturnPose(ph, { x: 0, y: 0, z: 0 });
    expect(ok).not.toBeNull();
    expect(ok!.y).toBeCloseTo(0, 1);
    expect(validReturnPose(ph, { x: 15, y: 0, z: 0 })).toBeNull(); // in the kill volume
    expect(validReturnPose(ph, { x: 9.6, y: 0, z: 0 })).toBeNull(); // within the hazard margin
    expect(validReturnPose(ph, { x: -7.9, y: 0, z: 0 })).toBeNull(); // footprint straddles the crate's wall
    expect(validReturnPose(ph, { x: -10, y: 3, z: 0 })).not.toBeNull(); // on top of the crate
    expect(validReturnPose(ph, { x: 39.9, y: 0, z: 0 })).toBeNull(); // the body leaves the bounds
  });

  it('a stored pose that fails falls back to the shrine position; a bad shrine is searched around; else as authored', () => {
    const shrine: Checkpoint = { id: 3, pos: { x: 0, y: 0, z: 5 }, shrine: true, name: 'Hamlet shrine', yaw: 2 };
    const level = flatLevel([shrine]);
    const ph = new PhysicsWorld(level);
    const pt = resumePoint(level, 3, { pos: level.spawns.player, yaw: level.spawns.playerYaw });
    expect(pt).toMatchObject({ shrineId: 3, yaw: 2, name: 'Hamlet shrine' });
    // stored pose valid → used
    const good = resolveResumePose(ph, pt, { x: 1, y: 0, z: 5 }, level.spawns.player);
    expect(good.source).toBe('stored');
    expect(good.pos.x).toBeCloseTo(1);
    // stored pose in the pit → the shrine's own position
    const bad = resolveResumePose(ph, pt, { x: 15, y: 0, z: 0 }, level.spawns.player);
    expect(bad.source).toBe('point');
    expect(bad.pos.x).toBeCloseTo(0);
    expect(bad.pos.z).toBeCloseTo(5);
    // a shrine authored at the pit's edge: the nearest valid pose around it
    const edge = resolveResumePose(ph, { ...pt, pos: { x: 9.8, y: 0, z: 0 } }, null, level.spawns.player);
    expect(edge.source).toBe('point');
    expect(validReturnPose(ph, edge.pos)).not.toBeNull();
    expect(Math.hypot(edge.pos.x - 9.8, edge.pos.z)).toBeLessThanOrEqual(3 + 1e-6);
    // nothing valid within reach (deep inside the pit): never the rejected pose — the level's spawn, validated (#470)
    const pit = resolveResumePose(ph, { ...pt, pos: { x: 15, y: 0, z: 0 } }, null, level.spawns.player);
    expect(pit.source).toBe('spawn');
    expect(validReturnPose(ph, pit.pos)).not.toBeNull();
    // … the previous shrine first when it validates
    const prev = resolveResumePose(ph, { ...pt, pos: { x: 15, y: 0, z: 0 } }, null, level.spawns.player, { x: -5, y: 0, z: 0 });
    expect(prev.source).toBe('previous');
    expect(prev.pos.x).toBeCloseTo(-5);
    // … and if nothing at all validates, the level's player spawn as authored (the level validator guarantees it)
    const none = resolveResumePose(ph, { ...pt, pos: { x: 15, y: 0, z: 0 } }, null, { x: 16, y: 0, z: 0 }, { x: 14, y: 0, z: 0 });
    expect(none.source).toBe('spawnAuthored');
    expect(none.pos).toEqual({ x: 16, y: 0, z: 0 });
    // a valid stored pose far from the shrine's current position (the shrine moved since the save) is stale
    const moved = resolveResumePose(ph, pt, { x: -25, y: 0, z: 5 }, level.spawns.player);
    expect(validReturnPose(ph, { x: -25, y: 0, z: 5 })).not.toBeNull();
    expect(moved.source).toBe('point');
    expect(moved.pos.x).toBeCloseTo(0);
    expect(moved.pos.z).toBeCloseTo(5);
  });

  it('with no shrine reached (or no shrines at all) the resume point is the run spawn', () => {
    const level = flatLevel();
    const spawn = { pos: { x: 2, y: 0, z: 3 }, yaw: 0.7 };
    expect(resumePoint(level, null, spawn)).toEqual({ pos: { x: 2, y: 0, z: 3 }, yaw: 0.7, shrineId: null });
    expect(resumePoint(level, 99, spawn).shrineId).toBeNull(); // unknown id (another level's save)
    // a plain checkpoint is not a resume point
    const plain = flatLevel([{ id: 4, pos: { x: 0, y: 0, z: 0 } }]);
    expect(shrinesOf(plain)).toHaveLength(0);
    expect(resumePoint(plain, 4, spawn).shrineId).toBeNull();
  });

  it('without a yaw the shrine faces the next main-path point', () => {
    const level = flatLevel();
    (level as { paths?: unknown }).paths = [
      { id: 'side', main: false, width: 3, surface: 'earth', points: [{ x: 0, y: 0, z: 0 }, { x: -10, y: 0, z: 0 }] },
      { id: 'road', main: true, width: 3, surface: 'earth', points: [{ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }] },
    ];
    const yaw = resumeYaw(level, { pos: { x: 0.2, y: 0, z: 0.1 } });
    expect(Math.sin(yaw)).toBeCloseTo(1, 1); // facing +X (yaw 0 faces +Z)
    expect(resumeYaw(level, { pos: { x: 0, y: 0, z: 0 }, yaw: -1 })).toBe(-1);
    expect(resumeYaw(flatLevel(), { pos: { x: 0, y: 0, z: 0 } })).toBe(0.5); // no main path: the spawn yaw
  });
});

describe('shrine reach', () => {
  const shrines: Checkpoint[] = [
    { id: 1, pos: { x: 0, y: 0, z: 0 }, shrine: true, name: 'Ford shrine' },
    { id: 2, pos: { x: 50, y: 0, z: 0 }, shrine: true, name: 'Hamlet shrine' },
  ];
  it('within 4 m, alive, grounded and out of a boss fight; each once; the latest is the resume point', () => {
    const t = new ShrineTracker(shrines);
    const at = (x: number, extra: Partial<{ alive: boolean; grounded: boolean }> = {}) => ({ pos: { x, y: 0, z: 0 }, alive: true, grounded: true, ...extra });
    expect(t.step(at(SHRINE_RADIUS + 0.1), false)).toBeNull();
    expect(t.step(at(3, { grounded: false }), false)).toBeNull();
    expect(t.step(at(3, { alive: false }), false)).toBeNull();
    expect(t.step(at(3), true)).toBeNull(); // in a boss fight
    expect(t.step(at(3), false)?.id).toBe(1);
    expect(t.step(at(3), false)).toBeNull(); // once
    expect(t.step(at(49), false)?.id).toBe(2);
    expect(t.last).toBe(2);
    expect(t.step(at(0), false)).toBeNull(); // walking back past the first does not move the resume point
    expect(t.last).toBe(2);
    const r = new ShrineTracker(shrines);
    r.restore(2, [1, 2]);
    expect(r.last).toBe(2);
    expect(r.step(at(0), false)).toBeNull(); // no repeat toast after a reload
  });

  it('activateZones: feet inside a zone reach a far shrine (same alive/grounded/fight rules); others unchanged', () => {
    const fort: Checkpoint = { id: 3, pos: { x: 100, y: 0, z: 0 }, shrine: true, name: 'Fort shrine', activateZones: [box3(20, -1, -2, 24, 3, 2)] };
    const t = new ShrineTracker([...shrines, fort]);
    const at = (x: number, y = 0, extra: Partial<{ alive: boolean; grounded: boolean }> = {}) => ({ pos: { x, y, z: 0 }, alive: true, grounded: true, ...extra });
    expect(t.step(at(19.9), false)).toBeNull(); // just outside the zone, far from every shrine
    expect(t.step(at(22, 5), false)).toBeNull(); // above the zone
    expect(t.step(at(22, 0, { grounded: false }), false)).toBeNull();
    expect(t.step(at(22), true)).toBeNull(); // in a boss fight
    expect(t.step(at(22), false)?.id).toBe(3);
    expect(t.last).toBe(3);
    expect(t.step(at(22), false)).toBeNull(); // once
    expect(t.step(at(98), false)).toBeNull(); // the 4 m rule at the shrine itself: already seen
  });

  // (the user's rule for a resume point: a death never puts him past a barrier he hasn't passed)
  const stand = (x: number, y = 0) => ({ pos: { x, y, z: 0 }, alive: true, grounded: true });
  const stone = (id: number, box: Box3, tag = 'wall'): Solid => ({ id, box, material: 'stone', tag });
  const world = (solids: Solid[] = []) => new PhysicsWorld({ ...flatLevel(shrines), solids });

  it('never through a wall, from either side; over a knee-high one, and round its end, it counts', () => {
    const wall = world([stone(1, box3(1.5, 0, -6, 2, 4, 6))]);
    expect(new ShrineTracker(shrines).step(stand(3), false)?.id).toBe(1); // (the old rule: distance alone)
    expect(new ShrineTracker(shrines, wall).step(stand(3), false)).toBeNull();
    expect(new ShrineTracker(shrines, wall).step(stand(-3), false)?.id).toBe(1);
    expect(new ShrineTracker(shrines, world([stone(1, box3(1.5, 0, -6, 2, 0.6, 6))])).step(stand(3), false)?.id).toBe(1);
    expect(new ShrineTracker(shrines, world([stone(1, box3(1.5, 0, 0.5, 2, 4, 6))])).step(stand(3), false)?.id).toBe(1);
  });

  it('a trunk, a chest-high prop or a rise in the ground between them never hides it', () => {
    const trunk: Solid = { id: 1, box: box3(2, 0, -0.5, 3, 9, 0.5), material: 'wood', tag: 'trunk', shape: 'cylinder' };
    expect(new ShrineTracker(shrines, world([trunk])).step(stand(3.6), false)?.id).toBe(1);
    expect(new ShrineTracker(shrines, world([stone(1, box3(2, 0, -3, 3, 1.5, 3), 'crate')])).step(stand(3.6), false)?.id).toBe(1);
    // a ridge across the way, both feet at its foot, its crest over his head: he walks over it (40°), or he can't (70°)
    const ridge = (h: number) => new PhysicsWorld({ ...flatLevel(shrines), solids: [], terrain: terrainFromFn(-40, -40, 0.25, 321, 321, (x) => Math.max(0, h - (Math.abs(x - 2) * h) / 2)) } as Level);
    expect(ridge(1.8).lineOfSight({ x: 4, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: 0 })).toBe(false); // (it does block a straight look)
    expect(new ShrineTracker(shrines, ridge(1.8)).step(stand(4), false)?.id).toBe(1);
    expect(new ShrineTracker(shrines, ridge(5.5)).step(stand(4), false)).toBeNull();
  });

  it('the lanes to a side never reach round a thin wall he leans on, at any angle, on his side or the shrine\u2019s', () => {
    const leaks: string[] = [];
    for (let deg = -75; deg <= 75; deg += 5)
      for (const x of [0.4, 2, 3.4]) {
        // a wall 3 cm thick and 4 m high through (x, 0), turned by `deg`, built of short posts so that it is really thin
        const a = (deg * Math.PI) / 180, posts: Solid[] = [];
        for (let t = -14; t <= 14; t += 0.02) posts.push(stone(posts.length + 1, box3(x + Math.sin(a) * t - 0.015, 0, Math.cos(a) * t - 0.015, x + Math.sin(a) * t + 0.015, 4, Math.cos(a) * t + 0.015)));
        const ph = world(posts);
        for (const px of [x + 0.36 / Math.cos(a), 3.9]) if ((px - x) * Math.cos(a) >= 0.35 && px <= 4 && new ShrineTracker(shrines, ph).step(stand(px), false)) leaks.push(`wall at ${x} m turned ${deg}°, he at ${px.toFixed(2)}`);
      }
    expect(leaks).toEqual([]);
  });

  for (const [what, solid] of [
    ['a trunk', { id: 1, box: box3(2.5, 0, -0.5, 3.5, 9, 0.5), material: 'wood', tag: 'trunk', shape: 'cylinder' }],
    ['a crate', { id: 1, box: box3(2.9, 0, -2, 3.5, 1.3, 2), material: 'wood', tag: 'crate' }],
  ] as [string, Solid][])
    it(`the REAL player sprinting past, ${what} between the shrine and his road the whole way, takes it`, () => {
      const level = { ...flatLevel(shrines), solids: [solid], zones: [] } as Level, sim = new Sim(level);
      const p = createPlayer({ spawn: { x: 3.95, y: 0, z: -14 }, yaw: 0 }); // (the road runs along z, 3.95 m off)
      sim.add(p);
      const t = new ShrineTracker(shrines, sim.physics);
      let near = 0, hidden = 0, got = 0, fastest = 0;
      for (let i = 0; i < 180; i++) {
        const input = scriptedInput(['forward', 'sprint'], i === 0 ? ['sprint'] : []);
        input.held.sprint = 1;
        sim.step(input, FIXED_DT);
        if (t.step({ pos: p.pos, alive: p.alive(), grounded: p.view().grounded }, false)) got++;
        if (Math.hypot(p.pos.x, p.pos.z) > SHRINE_RADIUS) continue;
        near++;
        fastest = Math.max(fastest, Math.hypot(p.motor.vel.x, p.motor.vel.z));
        if (!sim.physics.lineOfSight({ ...p.pos, y: p.pos.y + SHRINE_CHEST }, { x: 0, y: SHRINE_CHEST, z: 0 })) hidden++;
      }
      expect(near).toBeGreaterThan(1);
      expect(hidden, 'steps hidden from a straight look').toBe(near); // (the one-line rule missed the shrine altogether)
      expect(fastest).toBeGreaterThan(12);
      expect(got).toBe(1);
    });

  it('the REAL player who jumps into its reach takes it the moment he lands there', () => {
    let landed = 0;
    for (let from = -16; from <= -4; from += 0.5) {
      const level = { ...flatLevel(shrines), solids: [], zones: [] } as Level, sim = new Sim(level), p = createPlayer({ spawn: { x: 1.5, y: 0, z: -24 }, yaw: 0 });
      sim.add(p);
      const t = new ShrineTracker(shrines, sim.physics);
      let jumped = false, entered: boolean | null = null, first = -1, got = -1;
      for (let i = 0; i < 260; i++) {
        const jump: boolean = !jumped && p.pos.z >= from;
        const input = scriptedInput(['forward', 'sprint'], [...(i === 0 ? (['sprint'] as const) : []), ...(jump ? (['jump'] as const) : [])]);
        input.held.sprint = 1;
        jumped ||= jump;
        sim.step(input, FIXED_DT);
        const on = p.view().grounded, near = Math.hypot(p.pos.x, p.pos.z) <= SHRINE_RADIUS;
        if (near && entered === null) entered = on;
        if (near && on && first < 0) first = i;
        if (t.step({ pos: p.pos, alive: p.alive(), grounded: on }, false)) got = i;
      }
      if (entered !== false || first < 0) continue; // (he ran in, or flew right over it)
      landed++;
      expect(got, `jump from z ${from}`).toBe(first);
    }
    expect(landed).toBeGreaterThan(3);
  });

  it('never through a shut gate (a dynamic solid); the same step after it opens, it counts', () => {
    const ph = world();
    const t = new ShrineTracker(shrines, ph);
    ph.setDynamicSolids([stone(900_001, box3(1.5, 0, -6, 2, 4, 6), 'gate')]);
    expect(t.step(stand(3), false)).toBeNull();
    ph.setDynamicSolids([]);
    expect(t.step(stand(3), false)?.id).toBe(1);
  });

  it('never from another floor: less than 2 m above or below, and not through a slab', () => {
    const open = world();
    for (const y of [SHRINE_DY, -SHRINE_DY, 5.5, -5.5]) expect(new ShrineTracker(shrines, open).step(stand(3, y), false), `${y} m`).toBeNull();
    const lifted = (y: number) => [{ ...shrines[0], pos: { x: 0, y, z: 0 } }];
    expect(new ShrineTracker(shrines, open).step(stand(3, SHRINE_DY - 0.1), false)?.id).toBe(1); // above it
    expect(new ShrineTracker(lifted(SHRINE_DY - 0.1), open).step(stand(3), false)?.id).toBe(1); // below it, in plain sight
    expect(new ShrineTracker(lifted(SHRINE_DY), open).step(stand(3), false)).toBeNull();
    // on a deck 1.9 m up, he stands under its edge
    expect(new ShrineTracker(lifted(1.9), world([stone(1, box3(-2, 1.6, -6, 6, 1.9, 6))])).step(stand(3), false)).toBeNull();
  });

  it('activateZones need no line and no height: they count as they did', () => {
    const zoned = [{ ...shrines[0], activateZones: [box3(2.5, -1, -1, 3.5, 6, 1)] }];
    const ph = world([stone(1, box3(1.5, 0, -6, 2, 4, 6))]);
    expect(new ShrineTracker(zoned, ph).step(stand(3), false)?.id).toBe(1);
    expect(new ShrineTracker(zoned, ph).step(stand(3, 5), false)?.id).toBe(1);
    expect(new ShrineTracker(zoned, ph).step(stand(3.8), false)).toBeNull(); // just outside the zone: the wall holds
  });

  it('boss fight: an engaged boss, or standing in the courtyard of a living boss', () => {
    const f = new BossFights();
    const forts = [{ id: 1, courtyard: box3(0, 0, 0, 10, 5, 10) }];
    expect(f.inFight({ x: 5, y: 0, z: 5 }, forts, () => true)).toBe(true);
    expect(f.inFight({ x: 5, y: 0, z: 5 }, forts, () => false)).toBe(false); // practice skipped that boss
    expect(f.inFight({ x: 20, y: 0, z: 5 }, forts, () => true)).toBe(false);
    f.engage(1, 500);
    expect(f.inFight({ x: 20, y: 0, z: 5 }, forts, () => true)).toBe(true);
    f.defeat(1);
    expect(f.inFight({ x: 5, y: 0, z: 5 }, forts, () => true)).toBe(false);
    f.engage(1, 500); // a beaten fort never re-engages
    expect(f.engaged.size).toBe(0);
  });
});

describe('fort group respawn', () => {
  it('removes the group members and its runtime reinforcements, never the player or others; the group comes back fresh', () => {
    const actors = [
      { id: 1, faction: 'player' },
      { id: 101, faction: 'enemy', groupId: 1 },
      { id: 500, faction: 'enemy', groupId: 50 },
      { id: 501, faction: 'enemy', groupId: 50 },
      { id: 10_007, faction: 'enemy', groupId: 50 }, // a reinforcement the King called in
      { id: 10_008, faction: 'enemy', groupId: 1 },
    ];
    const ids = groupActorIds(actors, new Set([500, 501, 502]), new Set([50]));
    expect(ids).toEqual([500, 501, 10_007]);
  });

  it('retire is called on EVERY selected member before removal (alive or not); an engaged boss that retires is not disengaged twice', () => {
    const log: string[] = [];
    const mk = (id: number, groupId: number, alive = true, retires = true, faction = 'enemy'): RetiringActor<string> => ({
      id,
      faction,
      groupId,
      alive: () => alive,
      ...(retires ? { retire: (ctx: string) => void log.push(`retire ${id} ${ctx}`) } : {}),
    });
    const actors = [
      mk(1, 0, true, true, 'player'),
      mk(500, 50), // the engaged boss: retires (and emits bossDisengaged itself)
      mk(501, 50),
      mk(502, 50, false), // a dead henchman: retire is a no-op for it, but it is called (idempotent)
      mk(10_007, 50), // a reinforcement
      mk(600, 60, true, false), // an engaged legacy boss WITHOUT retire: the game disengages it
      mk(101, 1), // an ordinary squad: untouched
    ];
    const gone = retireGroups(actors, new Set([500, 501, 502, 600]), new Set([50, 60]), [{ fortId: 1, enemyId: 500 }, { fortId: 2, enemyId: 600 }], 'CTX', {
      release: (id) => void log.push(`release ${id}`),
      emitDisengage: (e) => void log.push(`disengage ${e.fortId}`),
    });
    expect([...gone].sort((a, b) => a - b)).toEqual([500, 501, 502, 600, 10_007]);
    // every retire happens before any removal step (release), with the sim context
    expect(log.filter((l) => l.startsWith('retire'))).toEqual(['retire 500 CTX', 'retire 501 CTX', 'retire 502 CTX', 'retire 10007 CTX']);
    const lastRetire = Math.max(...log.map((l, i) => (l.startsWith('retire') ? i : -1)));
    const firstRelease = log.findIndex((l) => l.startsWith('release'));
    expect(lastRetire).toBeLessThan(firstRelease);
    // the retiring boss disengages itself: the game only disengages the one without retire
    expect(log.filter((l) => l.startsWith('disengage'))).toEqual(['disengage 2']);
    expect(log.some((l) => l.includes(' 1 ') || l.endsWith(' 101') || l === 'retire 1 CTX')).toBe(false);
  });

  it('a vanished phantom (alive() false, HP left) gets retire exactly once before removal; a vanished engaged Ronin is not double-disengaged', () => {
    const log: string[] = [];
    const body = (id: number, groupId: number, hp: number, vanished: boolean) => ({
      id,
      faction: 'enemy',
      groupId,
      hp: () => hp,
      alive: () => !vanished && hp > 0, // bodyless while vanished
      retire: () => void log.push(`retire ${id}`),
    });
    const actors = [body(700, 70, 360, true) /* the Hollow Ronin mid-vanish, engaged */, body(701, 70, 40, true) /* a vanished phantom */, body(702, 70, 40, false)];
    const gone = retireGroups(actors, new Set([700, 701, 702]), new Set([70]), [{ fortId: 3, enemyId: 700 }], null, {
      release: (id) => void log.push(`release ${id}`),
      emitDisengage: (e) => void log.push(`disengage ${e.fortId}`),
    });
    expect([...gone].sort()).toEqual([700, 701, 702]);
    expect(log.filter((l) => l === 'retire 701')).toHaveLength(1);
    expect(log.indexOf('retire 701')).toBeLessThan(log.indexOf('release 701'));
    expect(log.filter((l) => l === 'retire 700')).toHaveLength(1);
    expect(log.some((l) => l.startsWith('disengage'))).toBe(false); // the Ronin has retire: it disengages itself
    // an engaged boss that is no longer in the sim at all: the game's fallback disengage
    const log2: string[] = [];
    retireGroups([], new Set([800]), new Set(), [{ fortId: 4, enemyId: 800 }], null, { release: () => {}, emitDisengage: (e) => void log2.push(`disengage ${e.fortId}`) });
    expect(log2).toEqual(['disengage 4']);
  });

  it('replaceGroups: retire all, remove all, spawn fresh, with no sim step in between', () => {
    const log: string[] = [];
    type A = { id: number; faction: string; groupId?: number; alive(): boolean; retire?(c: null): void; update(): void };
    const mk = (id: number, groupId: number): A => ({
      id,
      faction: id === 1 ? 'player' : 'enemy',
      groupId,
      alive: () => true,
      retire: () => void log.push(`retire ${id}`),
      update: () => void log.push(`step ${id}`), // a sim step would call this
    });
    const host: { actors: A[] } = { actors: [mk(1, 0), mk(500, 50), mk(501, 50), mk(101, 1)] };
    replaceGroups(host, new Set([500, 501]), new Set([50]), [], null, {
      release: (id) => void log.push(`release ${id}`),
      emitDisengage: () => void log.push('disengage'),
      spawnFresh: () => {
        log.push(`spawn (roster ${host.actors.map((a) => a.id).join(',')})`);
        host.actors.push(mk(500, 50), mk(501, 50));
      },
    });
    expect(log).toEqual(['retire 500', 'retire 501', 'release 500', 'release 501', 'spawn (roster 1,101)']);
    expect(log.some((l) => l.startsWith('step'))).toBe(false);
    expect(host.actors.map((a) => a.id)).toEqual([1, 101, 500, 501]);
  });

  it('#470: a slideTop cap lying between the five footprint samples is caught by the settle step (rejected); its unflagged twin is not', () => {
    for (const slideTop of [false, true]) {
      const level = flatLevel();
      level.solids.push({ id: 9, box: box3(0.11, 0, 0.06, 0.27, 0.0015, 0.22), material: 'stone', ...(slideTop ? { slideTop } : {}) } as Level['solids'][number]);
      const ph = new PhysicsWorld(level);
      if (slideTop) expect(validReturnPose(ph, { x: 0, y: 0, z: 0 })).toBeNull();
      else expect(validReturnPose(ph, { x: 0, y: 0, z: 0 })).not.toBeNull();
    }
  });
  it('#470: a shrine authored ON a cap resumes on validated ground beside it, never on the cap or the terrain beneath it', () => {
    const shrine: Checkpoint = { id: 4, pos: { x: 0, y: 1, z: 25 }, shrine: true, yaw: 0 };
    const level = flatLevel([shrine]);
    level.solids.push({ id: 9, box: box3(-0.6, 0, 24.4, 0.6, 1, 25.6), material: 'stone', slideTop: true } as Level['solids'][number]);
    const ph = new PhysicsWorld(level);
    const pt = resumePoint(level, 4, { pos: level.spawns.player, yaw: level.spawns.playerYaw });
    const pose = resolveResumePose(ph, pt, { x: 0, y: 1, z: 25 }, level.spawns.player);
    expect(validReturnPose(ph, pose.pos)).not.toBeNull();
    const onCapColumn = Math.abs(pose.pos.x) < 0.6 + 0.35 && Math.abs(pose.pos.z - 25) < 0.6 + 0.35;
    expect(onCapColumn).toBe(false);
    expect(pose.pos.y).toBeLessThan(0.05);
  });

  it('#470 round 6: validReturnPose refuses a pose over a flagged chip under the footprint\'s corner, edge or centre (25 mm and 0.5 mm); the unflagged level never probes', async () => {
    const { onCap } = await import('../mechanics/shared/kinematics');
    const bad: string[] = [];
    for (const [where, cx, cz] of [['corner', 0.22, 0.22], ['edge', 0.28, 0], ['centre', 0, 0]] as [string, number, number][])
      for (const [h, y0, y1] of [['25 mm', 0, 0.025], ['0.5 mm', -0.01, 0.0005]] as [string, number, number][]) {
        for (const flag of [true, false]) {
          const level = flatLevel();
          level.solids.push({ id: 9, box: box3(cx - 0.04, y0, cz - 0.04, cx + 0.04, y1, cz + 0.04), material: 'stone', ...(flag ? { slideTop: true } : {}) } as Level['solids'][number]);
          const ph = new PhysicsWorld(level);
          const gy = ph.groundHeight(0, 0, 1).y;
          if (flag && validReturnPose(ph, { x: 0, y: gy, z: 0 })) bad.push(`${h} under the ${where}: accepted`);
          if (!flag && onCap(ph, { x: 0, y: gy, z: 0 }, 0.35, 1.7)) bad.push(`${h} under the ${where}, unflagged: the predicate fired`);
        }
      }
    expect(bad).toEqual([]);
  });
});

describe('a resume drops every projectile in flight', () => {
  it('nothing released before the death lands, hurts or updates after the resume', async () => {
    const { Sim } = await import('../core/sim');
    const { makeTestLevel } = await import('../core/testLevel');
    const { emptyInput } = await import('../core/input');
    const { dropInFlightProjectiles } = await import('./resume');
    const sim = new Sim(makeTestLevel());
    let updates = 0;
    const mk = (id: number) => ({
      id,
      alive: () => true,
      update: () => {
        updates++;
      },
      view: () => ({ id, kind: 'shuriken', pos: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: 1 } }) as never,
    });
    sim.projectiles.push(mk(1), mk(2));
    sim.step(emptyInput(), 1 / 60);
    expect(updates).toBe(2); // in flight before the resume
    dropInFlightProjectiles(sim);
    expect(sim.projectiles.length).toBe(0);
    updates = 0;
    sim.step(emptyInput(), 1 / 60);
    expect(updates).toBe(0); // none survives into the new life
    // a projectile spawned in the new life still flies (the spawn hook still feeds the same list)
    sim.context(emptyInput(), 1 / 60).spawnProjectile(mk(3));
    sim.step(emptyInput(), 1 / 60);
    expect(updates).toBe(1);
  });

  it('a real shuriken in flight is CUT (dead to every holder of a reference), not just forgotten', async () => {
    const { Sim } = await import('../core/sim');
    const { makeTestLevel } = await import('../core/testLevel');
    const { Shuriken } = await import('../mechanics/combat/shuriken');
    const { dropInFlightProjectiles } = await import('./resume');
    const sim = new Sim(makeTestLevel());
    const s = new Shuriken(sim.nextId(), { ownerId: 1, faction: 'player', pos: { x: 0, y: 5, z: 0 }, vel: { x: 0, y: 0, z: 20 }, damage: 1, hitKind: 'shuriken' } as never);
    sim.projectiles.push(s);
    const heldElsewhere = [s]; // the combat kit / the archers' pressure registry keep their own references
    expect(s.alive()).toBe(true);
    dropInFlightProjectiles(sim);
    expect(sim.projectiles.length).toBe(0);
    expect(heldElsewhere.filter((p) => p.alive()).length).toBe(0); // pruned by any holder on its next update
  });
});
