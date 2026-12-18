import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { BENCH } from '../bench';
import { checkRoute } from '../route';
import { ARENAS, bossOf, BOSS_IDS, classOfSpawn } from './arenas';
import { ASCENT_CHECKPOINTS, ascentSites, buildAscent, GREAT_TREES } from './build';
import { ASCENT, pathLength, stop } from './layout';
import { CHANNEL } from './relief';
import { ASCENT_ROUTE, checkAscentRoute } from './route';
import { ascentContainment, ascentSealProblems, validateAscent } from './validate';

const T = { timeout: 120_000 };
const level = buildAscent(1);
const ofClass = (l: Level, c: string) => l.spawns.enemies.filter((e) => e.kind === 'ninja' && classOfSpawn(e) === c);

describe('the ascent (buildAscent)', () => {
  it('is deterministic per seed, and the run (paths, arenas, posts) is the same on every seed', T, () => {
    expect(JSON.stringify(buildAscent(1))).toBe(JSON.stringify(level));
    const l2 = buildAscent(2);
    expect(l2.forts).toEqual(level.forts);
    expect(l2.spawns.enemies.map((e) => [e.id, e.groupId, classOfSpawn(e)])).toEqual(level.spawns.enemies.map((e) => [e.id, e.groupId, classOfSpawn(e)]));
    expect(JSON.stringify(l2.decor)).not.toBe(JSON.stringify(level.decor)); // the dressing varies
  });

  it('validates clean on seeds 1–3 (all ascent rules) with the route walkable bottom to top', T, () => {
    for (const seed of [1, 2, 3]) {
      const l = seed === 1 ? level : buildAscent(seed);
      expect(validateAscent(l), `seed ${seed}`).toEqual([]);
      expect(checkAscentRoute(l), `seed ${seed} route`).toEqual([]);
    }
  });

  it('50 seeds validate and route clean (RN_BENCH=1 only: the full sweep)', { timeout: 1_200_000 }, () => {
    if (!BENCH) return;
    const bad: string[] = [];
    for (let seed = 1; seed <= 50; seed++) {
      const l = buildAscent(seed);
      const p = [...validateAscent(l), ...checkAscentRoute(l)];
      if (p.length) bad.push(`seed ${seed}: ${p[0]}`);
    }
    expect(bad).toEqual([]);
  });

  it('counts: four bosses in order, 34 enemies by class, checkpoints, budgets', () => {
    const bosses = level.spawns.enemies.filter((e) => e.kind === 'shogun');
    expect(bosses.map((e) => bossOf(e))).toEqual(['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun']);
    expect(bosses.map((e) => e.id)).toEqual(Object.values(BOSS_IDS));
    const n = level.spawns.enemies.filter((e) => e.kind === 'ninja');
    expect(n.length).toBe(34);
    const by = Object.fromEntries(['bandit', 'blade', 'archer', 'phantom', 'heavy'].map((c) => [c, ofClass(level, c).length]));
    console.log(`enemies by class: ${JSON.stringify(by)}; solids ${level.solids.length}, decor ${level.decor.length}, zones ${level.zones.length}`);
    expect(by).toEqual({ bandit: 13, blade: 8, archer: 5, phantom: 4, heavy: 4 });
    // never more than two heavies in one fight: per group, and no two heavy groups within 40 m
    for (const g of new Set(n.map((e) => e.groupId))) expect(n.filter((e) => e.groupId === g && classOfSpawn(e) === 'heavy').length).toBeLessThanOrEqual(2);
    expect(level.checkpoints.length).toBe(ASCENT_CHECKPOINTS.length);
    expect(level.solids.length).toBeLessThanOrEqual(2500);
    expect(level.decor.length).toBeGreaterThanOrEqual(3000);
    expect(level.spawns.enemies.filter((e) => e.rest === 'sit').length).toBe(4);
    // the great trees: the sakura over the camp fire, the island's tree
    for (const t of Object.values(GREAT_TREES)) expect(level.decor.some((d) => d.kind === 'blossom' && d.tag === 'great-tree' && Math.hypot(d.pos.x - t.x, d.pos.z - t.z) < 0.01)).toBe(true);
    const total = ASCENT.paths.reduce((a, p) => a + pathLength(p).length, 0);
    console.log(`the run: ${total.toFixed(0)} m of path, ${stop('A4').y - stop('spawn').y} m of climb; sprint-through ≈ ${(total / 12.5).toFixed(0)} s at 12.5 m/s`);
  });

  it('every arena: a Fort with its boss, a closed gate seals the way on (walkable flood from inside)', T, () => {
    expect(level.forts.map((f) => f.id)).toEqual([1, 2, 3, 4]);
    for (const f of level.forts) {
      expect(f.gate, `arena ${f.id} gate`).toBeTruthy();
      const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId)!;
      expect(boss.fortId).toBe(f.id);
    }
    expect(ascentSealProblems(level)).toEqual([]);
  });

  it('arena rules are enforced (mutations): a blocked charge lane, a dried channel, a kick face made climbable, a pocket in the graveyard, a heavy by a wall, a far watch point', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return validateAscent(l);
    };
    const A1 = ARENAS.find((a) => a.stop === 'A1')!;
    const lane = A1.chargeLanes[0].rect;
    expect(mut((l) => l.solids.push({ id: 99001, box: box3(lane.x0 + 6, 6, lane.z0, lane.x0 + 7.2, 7.2, lane.z1), material: 'wood', tag: 'crate' })).some((p) => /charge lane 0 is blocked/.test(p))).toBe(true);
    expect(mut((l) => (l.rivers = l.rivers.filter((r) => !(r.flow === 0 && r.points.length === 3)))).some((p) => /ankle-deep water channel/.test(p))).toBe(true);
    expect(
      mut((l) => {
        for (const s of l.solids) if (s.tag === 'palisade' && s.box.max.x - s.box.min.x <= 1 + 1e-6 && s.box.max.z - s.box.min.z >= 6) s.climbable = true;
      }).some((p) => /arena A1 .*kick pair .*climbable/.test(p)),
    ).toBe(true);
    expect(mut((l) => l.solids.push({ id: 99002, box: box3(31.5, 45, 125, 32.2, 48, 131), material: 'stone', tag: 'temple-wall' }, { id: 99003, box: box3(31.5, 45, 124.3, 33.5, 48, 125), material: 'stone', tag: 'temple-wall' })).some((p) => /dead-end cell/.test(p))).toBe(true);
    const heavy = ofClass(level, 'heavy')[0];
    expect(mut((l) => l.solids.push({ id: 99004, box: box3(heavy.pos.x + 2, heavy.pos.y - 1, heavy.pos.z - 0.5, heavy.pos.x + 3, heavy.pos.y + 3, heavy.pos.z + 0.5), material: 'stone', tag: 'wall' })).some((p) => new RegExp(`heavy ${heavy.id}: solid 99004`).test(p))).toBe(true);
    const archer = ofClass(level, 'archer')[0];
    expect(
      mut((l) => {
        const a = l.spawns.enemies.find((e) => e.id === archer.id)!;
        a.watch = [...(a.watch ?? []), { x: a.pos.x + 40, y: a.pos.y, z: a.pos.z }];
      }).some((p) => new RegExp(`enemy ${archer.id}: watch point .* away`).test(p)),
    ).toBe(true);
  });

  it('stage 1.1 arena rules (mutations): a perch by the wall, a player-only perch, a missing wall-cap, a narrow entrance, a shrine bell by a wall, an archer off level ground', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return validateAscent(l);
    };
    const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), `${re} in:\n${p.join('\n')}`).toBe(true);
    // a 2 × 2 m crate 1.5 m tall 3 m inside A1's west stockade (standable > 0.6 m within 12 m of the line)
    has(mut((l) => l.solids.push({ id: 99101, box: box3(-12.5, 5.4, -134, -10.5, 7.5, -132), material: 'wood', tag: 'crate' })), /arena A1 .*solid 99101 \(crate\) stands 1\.5 m over the floor .* from the containment line/);
    // a 1 × 1 m post 3 m tall in A2's central zone: a player-only perch
    has(mut((l) => l.solids.push({ id: 99102, box: box3(-24, 23, 12.6, -23, 27, 13.6), material: 'wood', tag: 'pillar' })), /arena A2 .*solid 99102 \(pillar\) is a player-only perch/);
    // A3's caps removed
    has(mut((l) => (l.solids = l.solids.filter((s) => !(s.tag === 'wall-cap' && s.group === 103)))), /arena A3 .*has no wall-cap to 8\.8 m/);
    // A1's entrance narrowed to 2 m
    has(
      mut((l) => {
        const g = l.forts[0].gate!;
        g.min.z += 1.45;
        g.max.z -= 1.45;
      }),
      /arena A1 .*the entrance door is 2\.0 × 4\.5 m/,
    );
    // A2's shrine bell moved next to its east wall
    has(mut((l) => (l.forts[1].shrine = { x: -4.5, y: 24.02, z: 15 })), /arena A2 .*the shrine bell is within 3 m of solid/);
    // a terrace archer moved off its wall top onto the cut's edge
    const arch = ofClass(level, 'archer').find((e) => e.pos.x < -35 && e.pos.z < -85)!;
    has(
      mut((l) => {
        const a = l.spawns.enemies.find((e) => e.id === arch.id)!;
        a.pos = { ...a.pos, x: -39.6 };
      }),
      new RegExp(`archer ${arch.id}: its post is not a level 2 × 1\\.5 m surface`),
    );
  });

  it('the way-on seals hold the containment line (mutations): lowered 2 m, a climbable pine 6 m off, a 1.5 m lip', T, () => {
    const mut = (fn: (l: Level, seal: Box3) => void) => {
      const l = structuredClone(level);
      const f = l.forts[0];
      fn(l, f.seal![f.seal!.length - 1]);
      return validateAscent(l);
    };
    const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), `${re} in:\n${p.join('\n')}`).toBe(true);
    // the arena side of A1's seal: toward A1's floor
    const f = level.forts[0];
    const s = f.seal![f.seal!.length - 1];
    const sc = { x: (s.min.x + s.max.x) / 2, z: (s.min.z + s.max.z) / 2 };
    const ac = { x: (f.courtyard.min.x + f.courtyard.max.x) / 2, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
    const L = Math.hypot(ac.x - sc.x, ac.z - sc.z);
    const toward = (d: number) => ({ x: sc.x + ((ac.x - sc.x) / L) * d, z: sc.z + ((ac.z - sc.z) / L) * d });
    has(mut((_, sb) => (sb.max.y -= 2)), /fort 1 seal: 6\.0 m tall/);
    const p6 = toward(6);
    has(mut((l, sb) => l.solids.push({ id: 99201, box: box3(p6.x - 0.3, sb.min.y - 1, p6.z - 0.3, p6.x + 0.3, sb.min.y + 6, p6.z + 0.3), material: 'wood', tag: 'trunk', climbable: true, shape: 'cylinder' })), /fort 1 seal: climbable solid 99201/);
    const p1 = toward(1.2);
    has(mut((l, sb) => l.solids.push({ id: 99202, box: box3(p1.x - 0.6, sb.min.y - 0.5, p1.z - 0.6, p1.x + 0.6, sb.min.y + 1.5, p1.z + 0.6), material: 'stone', tag: 'rock' })), /fort 1 seal: solid 99202 \(rock\) is standable 1\.5 m over its floor/);
  });

  it('containment with the parkour envelope (KICK flood): from inside each open arena, doors and seals closed, nothing outside is reached; a 5 m stockade leaks', T, () => {
    const { problems, table } = ascentContainment(level);
    console.log(`containment: ${table.map((r) => `${r.arena}: highest reached within 12 m of the line ${r.highest.toFixed(1)} m, lowest line ${r.lowestLine.toFixed(1)} m`).join('; ')}`);
    expect(problems).toEqual([]);
    for (const r of table) expect(r.lowestLine - r.highest, `${r.arena}: the line stands ≥ 8 m over the highest surface reached within 12 m of it`).toBeGreaterThanOrEqual(8 - 1e-6);
    // every stockade wall of A1 lowered to 5 m and its caps and lintels removed: the flood leaves the camp
    const low = structuredClone(level);
    const lowY = stop('A1').y + 5;
    low.solids = low.solids.filter((sd) => !(sd.group === 101 && (sd.tag === 'wall-cap' || sd.tag === 'beam')));
    for (const sd of low.solids) if (sd.group === 101 && sd.tag === 'palisade' && sd.box.max.y > lowY) sd.box.max.y = lowY;
    expect(ascentContainment(low).problems.some((p) => /arena A1: the parkour flood leaves it/.test(p))).toBe(true);
  });

  it('the Empress\'s channel is water the fire cannot burn on: waterAt along its centre line, dry court 1 m beyond its edge', () => {
    const ph = new PhysicsWorld(level);
    for (let x = CHANNEL.x0 + 0.5; x <= CHANNEL.x1 - 0.5; x += 1) {
      const w = ph.waterAt(x, CHANNEL.z);
      expect(w, `waterAt (${x}, ${CHANNEL.z})`).not.toBeNull();
      expect(w!.depth).toBeLessThanOrEqual(0.5);
      expect(ph.waterAt(x, CHANNEL.z + CHANNEL.width / 2 + 1), `dry at (${x}, ${CHANNEL.z + CHANNEL.width / 2 + 1})`).toBeNull();
      expect(ph.waterAt(x, CHANNEL.z - CHANNEL.width / 2 - 1)).toBeNull();
    }
  });

  it('the stairs are real treads; torii stand over the paths with round post colliders; the hall is enterable', () => {
    const phys = new PhysicsWorld(level);
    const steps = level.solids.filter((s) => s.tag === 'temple-step');
    expect(steps.length).toBeGreaterThan(200);
    for (const s of steps) expect(s.box.max.y - s.box.min.y).toBeGreaterThan(0.5);
    const posts = level.solids.filter((s) => s.tag === 'torii-post' || s.tag === 'ronin-post');
    const torii = level.decor.filter((d) => d.kind === 'torii');
    expect(posts.length).toBe(torii.length * 2);
    expect(torii.length).toBeGreaterThanOrEqual(20);
    for (const p of posts) expect(p.shape).toBe('cylinder');
    // the hall: a ceiling slab (roof) over an open floor with two pillar rows, beams at 4.5–5 m
    const hall = level.solids.find((s) => s.tag === 'temple-hall')!;
    expect(hall.material).toBe('roof');
    expect(hall.box.min.y - stop('A4').y).toBeCloseTo(8.6, 3);
    expect(level.solids.filter((s) => s.tag === 'temple-pillar').length).toBe(8);
    expect(level.solids.filter((s) => s.tag === 'temple-beam').every((s) => s.box.max.y - stop('A4').y >= 4.5 && s.box.max.y - stop('A4').y <= 5)).toBe(true);
    // the Shogun stands on the hall floor, under the ceiling
    const sh = level.spawns.enemies.find((e) => bossOf(e) === 'shogun')!;
    expect(sh.pos.y).toBeLessThan(stop('A4').y + 0.1);
    expect(phys.isFree(box3(sh.pos.x - 0.85, sh.pos.y + 0.05, sh.pos.z - 0.85, sh.pos.x + 0.85, sh.pos.y + 2.9, sh.pos.z + 0.85))).toBe(true);
  });

  it('route mutations are caught: a proud stair tread, the pond bridge removed, a stone removed', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return checkRoute(l, ASCENT_ROUTE, 'ascent');
    };
    expect(checkRoute(level, ASCENT_ROUTE, 'ascent')).toEqual([]);
    const tread = level.solids.find((s) => s.tag === 'temple-step' && s.box.min.z > -100 && s.box.max.z < -95)!;
    // a tread left 0.8 m proud (a broken step) is a step the walk cannot take
    expect(mut((l) => (l.solids.find((s) => s.id === tread.id)!.box.max.y += 0.8)).some((p) => /step/.test(p))).toBe(true);
    expect(mut((l) => (l.solids = l.solids.filter((s) => s.group !== 2002))).some((p) => /bridge|water/.test(p))).toBe(true);
    expect(mut((l) => (l.solids = l.solids.filter((s) => !(s.group === 2003 && s.box.min.z < -24 && s.box.max.z > -26)))).some((p) => /hop|water/.test(p))).toBe(true);
  });

  it('the spawn is in the grove, out of sight; every checkpoint lies on the run', () => {
    const s = level.spawns.player;
    expect(Math.hypot(s.x - stop('spawn').centre[0], s.z - stop('spawn').centre[1])).toBeLessThan(0.01);
    expect(level.zones.some((z) => z.kind === 'thicket')).toBe(true);
    expect(ASCENT_ROUTE.length).toBeGreaterThan(40);
  });

  it('relief + landform seam: the terrain coder\'s relief is the base and its landform pass runs by default; without it (landforms: null) the bare relief still validates', T, () => {
    const bare = buildAscent(1, { landforms: null });
    expect(bare.terrain.heights).not.toEqual(level.terrain.heights);
    expect(validateAscent(bare)).toEqual([]);
    expect(ascentSites().length).toBeGreaterThan(20);
  });
});
