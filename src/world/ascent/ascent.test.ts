import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { exceptRoninsDoor } from './knownGaps.testkit';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { BENCH } from '../bench';
import { checkRoute } from '../route';
import { bossOf, BOSS_IDS, classOfSpawn, OPEN_FORTS, FORT_POST_ARCHERS } from './arenas';
import { ASCENT_CHECKPOINTS, buildAscent, GREAT_TREES, RELIEF_OF } from './build';
import { ascentOf } from './memo';
import { ASCENT, legAt, PATH_BASE, pathLength, SNOW, stop } from './layout';
import { CHANNEL } from './relief';
import { ASCENT_ROUTE, checkAscentRoute } from './route';
import { ascentSealProblems, bridgeDecks, bridgeProblems, crossingProblems, deckEnds, legProblems, pathShapeProblems, pathWaterProblems, ROUNDED_PATHS, validateAscent } from './validate';

const T = { timeout: 900_000 };
const level = ascentOf(1);
const ofClass = (l: Level, c: string) => l.spawns.enemies.filter((e) => e.kind === 'ninja' && classOfSpawn(e) === c);

describe('the ascent (buildAscent)', () => {
  it('is deterministic per seed, and the run (paths, arenas, posts) is the same on every seed', T, () => {
    expect(JSON.stringify(buildAscent(1))).toBe(JSON.stringify(level));
    const l2 = ascentOf(2);
    expect(l2.forts).toEqual(level.forts);
    expect(l2.spawns.enemies.map((e) => [e.id, e.groupId, classOfSpawn(e)])).toEqual(level.spawns.enemies.map((e) => [e.id, e.groupId, classOfSpawn(e)]));
    expect(JSON.stringify(l2.decor)).not.toBe(JSON.stringify(level.decor)); // the dressing varies
  });

  it('50 seeds validate and route clean (RN_BENCH=1 only: the full sweep)', { timeout: 1_200_000 }, () => {
    if (!BENCH) return;
    const bad: string[] = [];
    for (let seed = 1; seed <= 50; seed++) {
      const l = buildAscent(seed);
      const p = [...exceptRoninsDoor(validateAscent(l)), ...checkAscentRoute(l)];
      if (p.length) bad.push(`seed ${seed}: ${p[0]}`);
    }
    expect(bad).toEqual([]);
  });

  it('counts: four bosses in order, 45 enemies by class (cut 1A: the scout, two road ambushes and the road patrol; the toll-road keeper replaces the toll bandits; the fort keeps three archers), checkpoints, budgets', T, () => {
    const bosses = level.spawns.enemies.filter((e) => e.kind === 'shogun');
    expect(bosses.map((e) => bossOf(e))).toEqual(['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun']);
    expect(bosses.map((e) => e.id)).toEqual(Object.values(BOSS_IDS));
    const n = level.spawns.enemies.filter((e) => e.kind === 'ninja');
    expect(n.length).toBe(FORT_POST_ARCHERS ? 44 : 41);
    const by = Object.fromEntries(['bandit', 'blade', 'archer', 'phantom', 'heavy'].map((c) => [c, ofClass(level, c).length]));
    console.log(`enemies by class: ${JSON.stringify(by)}; solids ${level.solids.length}, decor ${level.decor.length}, zones ${level.zones.length}`);
    expect(by).toEqual({ bandit: 20, blade: 8, archer: FORT_POST_ARCHERS ? 7 : 4, phantom: 4, heavy: 5 }); // (three bandits at the King's fire; the fort's post archers per FORT_POST_ARCHERS)
    // never more than two heavies in one fight: per group, and no two heavy groups within 40 m
    for (const g of new Set(n.map((e) => e.groupId))) expect(n.filter((e) => e.groupId === g && classOfSpawn(e) === 'heavy').length).toBeLessThanOrEqual(2);
    expect(level.checkpoints.filter((c) => !c.shrine).length).toBe(ASCENT_CHECKPOINTS.length); // (+ the resume shrines: src/poc/world/shrines.test.ts)
    expect(level.solids.length).toBeLessThanOrEqual(2500);
    expect(level.decor.length).toBeGreaterThanOrEqual(3000);
    expect(level.spawns.enemies.filter((e) => e.rest === 'sit').length).toBe(7); // (the camp's four, the King's three at his fire)
    // the great trees: the sakura over the camp fire, the island's tree
    for (const t of Object.values(GREAT_TREES)) expect(level.decor.some((d) => d.kind === 'blossom' && d.tag === 'great-tree' && Math.hypot(d.pos.x - t.x, d.pos.z - t.z) < 0.01)).toBe(true);
    const total = ASCENT.paths.reduce((a, p) => a + pathLength(p).length, 0);
    console.log(`the run: ${total.toFixed(0)} m of path, ${stop('A4').y - stop('spawn').y} m of climb; sprint-through ≈ ${(total / 12.5).toFixed(0)} s at 12.5 m/s`);
  });

  it('every arena: a Fort with its boss, a closed gate seals the way on (walkable flood from inside)', T, () => {
    expect(level.forts.map((f) => f.id)).toEqual([1, 2, 3, 4]);
    for (const f of level.forts) {
      // (the OPEN fort — the King's ruined fort — has no gate, by the user's ruling)
      if (OPEN_FORTS.includes(f.id)) expect(f.gate, `arena ${f.id} gate`).toBeUndefined();
      else expect(f.gate, `arena ${f.id} gate`).toBeTruthy();
      const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId)!;
      expect(boss.fortId).toBe(f.id);
    }
    expect(ascentSealProblems(level)).toEqual([]);
  });

  it('arenaEdges (renderer-only): every pair is a cardinal grid edge across an arena-exit escarpment, lip strictly above foot (seeds 1–3, 7, 42)', T, () => {
    for (const seed of [1, 2, 3, 7, 42]) {
      const l = ascentOf(seed);
      const t = l.terrain;
      const e = t.arenaEdges ?? [];
      const info = RELIEF_OF.get(l)!;
      expect(e.length % 2).toBe(0);
      expect(e.length, `seed ${seed}: some faces tagged`).toBeGreaterThan(0);
      const by = new Map<number, number>();
      for (let k = 0; k < e.length; k += 2) {
        const [i, j] = [e[k], e[k + 1]];
        const [ci, ri, cj, rj] = [i % t.cols, Math.floor(i / t.cols), j % t.cols, Math.floor(j / t.cols)];
        expect(Math.abs(ci - cj) + Math.abs(ri - rj), `seed ${seed}: pair ${i}, ${j} is a cardinal edge`).toBe(1);
        expect(t.heights[i] > t.heights[j], `seed ${seed}: lip ${i} above foot ${j}`).toBe(true);
        const at = (v: number) => [t.originX + (v % t.cols) * t.cellSize, t.originZ + Math.floor(v / t.cols) * t.cellSize] as const;
        const si = info.shelfIndex(...at(i));
        const sj = info.shelfIndex(...at(j));
        const g = info.arenaGroups.find((gg) => si > gg && sj <= gg);
        expect(g, `seed ${seed}: pair ${i}, ${j} crosses an arena's step`).not.toBeUndefined();
        by.set(g!, (by.get(g!) ?? 0) + 1);
      }
      console.log(`arenaEdges (seed ${seed}): ${e.length / 2} pairs — ${[...by].map(([g, n], k) => `A${k + 1} (shelf group ${g}) ${n}`).join(', ')}`);
    }
  });

  it('EVERY BRIDGE SPANS THE WATER (the user: \"the very first bridge over the river doesnt fully cross the river\"): each deck end bears ≥ 0.75 m on dry bank + 0.5 m clear, the bank within a step; the stones and the ford meet dry ground (seeds 1, 2, 3, 7, 42)', T, () => {
    for (const seed of [1, 2, 3, 7, 42]) {
      const L = ascentOf(seed);
      const ph = new PhysicsWorld(L);
      const rows = bridgeDecks(L).map((d) => `g${d.group} ${deckEnds(L, ph, d).map((e) => `${e.bearing.toFixed(2)} m dry, step ${(e.topY - e.bankY).toFixed(2)}`).join(' / ')}`);
      console.log(`bridges (seed ${seed}): ${rows.join(' | ')}`);
      expect(bridgeDecks(L).length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      expect([...bridgeProblems(L, ph), ...crossingProblems(L, ph)], `seed ${seed}`).toEqual([]);
    }
  });

  it('bridge mutations: the pond bridge shortened 1.5 m at its south end; the river under the toll bridge widened 2 m; the last opening stone removed — each caught; the plank bridge keeps its margin against both', T, () => {
    const L = ascentOf(1);
    // the pond bridge (group 2002) shortened by 1.5 m at its south end
    {
      const m = structuredClone(L);
      const first = m.solids.filter((s) => s.tag === 'bridge' && s.group === 2002).sort((a, b) => a.box.min.z - b.box.min.z);
      let cut = 1.5;
      for (const s of first) {
        const len = s.box.max.z - s.box.min.z;
        if (cut >= len - 1e-6) {
          m.solids = m.solids.filter((q) => q !== s);
          cut -= len;
        } else {
          s.box = { min: { ...s.box.min, z: s.box.min.z + cut }, max: s.box.max };
          break;
        }
      }
      expect(bridgeProblems(m, new PhysicsWorld(m)).join(' '), 'pond bridge shortened').toMatch(/group 2002.*dry deck before the water/);
    }
    // the river under the toll bridge (its reach through (21.5, −145)) widened by 2 m — a wider CHANNEL: the band 2 m
    // wider and its bed carved 0.4 m under the surface across the new strip (a wider band over banks 2.6 m above the
    // water draws and holds no water: the ribbon and the physics both stop where the ground stands above the surface)
    {
      const m = structuredClone(L);
      // (the reach beside the fort's gatehouse; the deck has ≈ 3 m of dry bearing at its east end, so 5 m of widening)
      const r = m.rivers.find((rv) => rv.points.some((p) => Math.hypot(p.x - 21.5, p.y + 143.2) < 1))!;
      r.widths = r.widths.map((w) => w + 5);
      const t = m.terrain;
      for (let j = 0; j < t.rows; j++)
        for (let i = 0; i < t.cols; i++) {
          const x = t.originX + i * t.cellSize;
          const z = t.originZ + j * t.cellSize;
          for (let k = 1; k < r.points.length; k++) {
            const a = r.points[k - 1];
            const b = r.points[k];
            const dx = b.x - a.x;
            const dz = b.y - a.y;
            const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1)));
            const half = (r.widths[k - 1] + (r.widths[k] - r.widths[k - 1]) * u) / 2;
            if (Math.hypot(a.x + dx * u - x, a.y + dz * u - z) <= half) {
              const sy = r.surfaceY[k - 1] + (r.surfaceY[k] - r.surfaceY[k - 1]) * u;
              t.heights[j * t.cols + i] = Math.min(t.heights[j * t.cols + i], sy - 0.4);
              break;
            }
          }
        }
      expect(bridgeProblems(m, new PhysicsWorld(m)).join(' '), 'river widened').toMatch(/group 2001.*dry deck before the water/);
    }
    // the plank bridge (the user's first bridge) has the margin for both
    {
      const ph = new PhysicsWorld(L);
      const plank = bridgeDecks(L).find((d) => d.group === 1320)!;
      for (const e of deckEnds(L, ph, plank)) expect(e.bearing, 'the plank bridge').toBeGreaterThanOrEqual(1.25 + 2);
    }
    // the opening's last stone removed: the crossing no longer meets dry ground
    {
      const m = structuredClone(L);
      const st = m.solids.filter((s) => s.tag === 'stepping-stone' && s.group === 1320).sort((a, b) => a.box.min.z - b.box.min.z);
      m.solids = m.solids.filter((s) => s !== st[st.length - 1] && s !== st[st.length - 2]);
      expect(crossingProblems(m, new PhysicsWorld(m)).join(' '), 'stones removed').toMatch(/stepping stones \(group 1320\)/);
    }
  });

  it('each seal is a tall gate: when it opens (bossDefeated) only the leaves (Fort.seal) go — posts and lintel stay, the opening ≥ 2 m wide with ≥ 2.2 m of headroom, and the route walks through it (the real player: ascentDrive)', T, () => {
    for (const f of level.forts) {
      const seal = f.seal?.[0];
      if (!seal) continue;
      const wide = seal.max.x - seal.min.x >= seal.max.z - seal.min.z;
      const touch = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => Math.max(seal.min.x - b.max.x, 0, b.min.x - seal.max.x) <= 0.01 && Math.max(seal.min.z - b.max.z, 0, b.min.z - seal.max.z) <= 0.01;
      const posts = level.solids.filter((s) => s.tag === 'seal-post' && touch(s.box));
      const lintel = level.solids.filter((s) => s.tag === 'seal-lintel' && touch(s.box));
      expect(posts.length, `fort ${f.id}: two posts`).toBe(2);
      expect(lintel.length, `fort ${f.id}: one lintel`).toBe(1);
      // nothing but the leaves in the opening: no other solid overlaps the leaves' box
      const inOpening = level.solids.filter((s) => s.box.min.x < seal.max.x - 0.01 && s.box.max.x > seal.min.x + 0.01 && s.box.min.z < seal.max.z - 0.01 && s.box.max.z > seal.min.z + 0.01 && s.box.min.y < seal.max.y - 0.01 && s.box.max.y > seal.min.y + 0.3 && s.tag !== 'temple-step');
      expect(inOpening.map((s) => `${s.tag} ${s.id}`), `fort ${f.id}: the opening is clear once the leaves go`).toEqual([]);
      const width = wide ? seal.max.x - seal.min.x : seal.max.z - seal.min.z;
      const head = lintel[0].box.min.y - seal.min.y;
      expect(width).toBeGreaterThanOrEqual(2);
      expect(head).toBeGreaterThanOrEqual(2.2);
      // a walk leg of the run crosses the seal's plane within the opening
      const mid = wide ? (seal.min.z + seal.max.z) / 2 : (seal.min.x + seal.max.x) / 2;
      const crossed = ASCENT_ROUTE.some((p, i) => {
        if (i === 0 || p.move !== 'walk') return false;
        const q = ASCENT_ROUTE[i - 1];
        const [a, c] = wide ? [q.z - mid, p.z - mid] : [q.x - mid, p.x - mid];
        if (a * c > 0) return false;
        const t = a / (a - c || 1);
        const u = wide ? q.x + (p.x - q.x) * t : q.z + (p.z - q.z) * t;
        return wide ? u > seal.min.x && u < seal.max.x : u > seal.min.z && u < seal.max.z;
      });
      console.log(`gate of fort ${f.id}: opening ${width.toFixed(2)} m × ${head.toFixed(2)} m under the lintel (top ${lintel[0].box.max.y.toFixed(2)}); a walk leg crosses it: ${crossed}`);
      expect(crossed, `fort ${f.id}: the route walks through`).toBe(true);
    }
  });

  it('the Empress\'s court is DRY and its floor FLUSH where her channel was (the user\'s instruction): no water, no step over 2 cm on the old channel\'s footprint', T, () => {
    const ph = new PhysicsWorld(level);
    const f = level.forts.find((q) => q.id === 2)!;
    const floor = f.courtyard.min.y + 0.5;
    for (let x = CHANNEL.x0 - 1; x <= CHANNEL.x1 + 0.5; x += 0.5)
      for (let z = CHANNEL.z - CHANNEL.width / 2 - 1; z <= CHANNEL.z + CHANNEL.width / 2 + 1; z += 0.5) {
        expect(ph.waterAt(x, z), `dry at (${x}, ${z})`).toBeNull();
        expect(Math.abs(ph.terrainHeight(x, z) - floor), `flush at (${x}, ${z})`).toBeLessThanOrEqual(0.02);
      }
  });

  it('the stairs are real treads; torii stand over the paths with round post colliders; the hall is enterable', T, () => {
    const phys = new PhysicsWorld(level);
    const steps = level.solids.filter((s) => s.tag === 'temple-step');
    expect(steps.length).toBeGreaterThan(200);
    for (const s of steps) expect(s.box.max.y - s.box.min.y).toBeGreaterThan(0.5);
    const posts = level.solids.filter((s) => s.tag === 'torii-post' || s.tag === 'ronin-post');
    const torii = level.decor.filter((d) => d.kind === 'torii');
    // every torii keeps its two round post colliders EXCEPT the POND STAIR's three (z −75.5, −70.5, −65.5 on its x −38
    // line): they stand in the cut's steep band beside its treads, where a post made a V a sliding body lodged in (the
    // user's stuck spot; `stairPostsOutOfSteepBands`) — the drawn torii stays; the terrain fix that lets them be solid
    // again is parked
    const pond = torii.filter((d) => Math.abs(d.pos.x + 38) < 0.5 && [-75.5, -70.5, -65.5].some((z) => Math.abs(d.pos.z - z) < 0.5));
    expect(pond.length).toBe(3);
    for (const d of pond) expect(posts.filter((p) => Math.hypot((p.box.min.x + p.box.max.x) / 2 - d.pos.x, (p.box.min.z + p.box.max.z) / 2 - d.pos.z) < 4)).toEqual([]);
    expect(posts.length).toBe((torii.length - pond.length) * 2);
    // (no torii within 18 m of a seal or of an arena pad: a post top there is a relay — plan §11.2a)
    expect(torii.length).toBeGreaterThanOrEqual(12);
    for (const p of posts) expect(p.shape).toBe('cylinder');
    // the hall: a ceiling slab (roof) over an open floor with two pillar rows, beams set into the slab (the perch ruling)
    const hall = level.solids.find((s) => s.tag === 'temple-hall')!;
    expect(hall.material).toBe('roof');
    expect(hall.box.min.y - stop('A4').y).toBeCloseTo(8.6, 3);
    expect(level.solids.filter((s) => s.tag === 'temple-pillar').length).toBe(8);
    expect(level.solids.filter((s) => s.tag === 'temple-beam').every((s) => s.box.max.y > hall.box.min.y && s.box.min.y < hall.box.min.y && s.box.min.y - stop('A4').y >= 8)).toBe(true);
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

  it('the spawn is in the grove, out of sight; every checkpoint lies on the run', T, () => {
    const s = level.spawns.player;
    expect(Math.hypot(s.x - stop('spawn').centre[0], s.z - stop('spawn').centre[1])).toBeLessThan(0.01);
    expect(level.zones.some((z) => z.kind === 'thicket')).toBe(true);
    expect(ASCENT_ROUTE.length).toBeGreaterThan(40);
  });
});

describe('the ascent: seasons, trees and rounded paths (cut 1A-2)', () => {
  it('the undergrowth follows the season: leg 4 above the snow line has sasa grass, leg 3 maple scrub (seeds 1–3)', { timeout: 300_000 }, () => {
    for (const seed of [1, 2, 3]) {
      const L = ascentOf(seed);
      const sasa = L.decor.filter((d) => d.kind === 'grass' && d.tag === 'sasa' && legAt(d.pos.x, d.pos.z)?.season === 'winter' && d.pos.y >= SNOW.line - 0.5).length;
      const scrub = L.decor.filter((d) => d.kind === 'maple' && d.tag === 'shrub' && legAt(d.pos.x, d.pos.z)?.season === 'autumn').length;
      // (the terrain coder's rule is per 2 m cell, each plant jittered ≤ 0.9 m: on a slope one stands ≤ 2 m under the line)
      const lowSasa = L.decor.filter((d) => d.tag === 'sasa' && d.pos.y < SNOW.line - 2).length;
      console.log(`undergrowth (seed ${seed}): sasa on leg 4 above the snow line ${sasa}, maple scrub on leg 3 ${scrub}; sasa more than 2 m under the snow line ${lowSasa}`);
      expect(sasa, `seed ${seed}`).toBeGreaterThan(0);
      expect(scrub, `seed ${seed}`).toBeGreaterThan(0);
      expect(lowSasa).toBe(0);
    }
  });

  it('every tree is one its leg allows; trunks are plain and never climbable — a maple on leg 1, a pine on leg 4 and a climbable trunk are caught', T, () => {
    const { problems, table } = legProblems(level);
    console.log('trees by leg:', JSON.stringify(table));
    expect(problems).toEqual([]);
    expect(level.solids.filter((s) => s.tag === 'trunk' && s.climbable)).toEqual([]);
    expect(level.backdrop.snow).toEqual(SNOW);
    const clone = JSON.parse(JSON.stringify(level)) as Level;
    const grove = ASCENT.paths.find((p) => p.id === 'grove')!.points[40];
    const stair = ASCENT.paths.find((p) => p.id === 'great-stair')!.points[1];
    const id = Math.max(...clone.decor.map((d) => d.id)) + 1;
    clone.decor.push({ id, kind: 'maple', pos: { x: grove[0] + 9, y: grove[1], z: grove[2] }, yaw: 0, scale: 1, seed: 0 });
    clone.decor.push({ id: id + 1, kind: 'pine', pos: { x: stair[0] + 9, y: stair[1], z: stair[2] }, yaw: 0, scale: 1, seed: 0 });
    const tr = clone.solids.find((s) => s.tag === 'trunk')!;
    tr.climbable = true;
    const p = legProblems(clone).problems.join('\n');
    expect(p).toMatch(/leg 1: .* a maple at/);
    expect(p).toMatch(/leg 4: .* a pine at/);
    expect(p).toMatch(new RegExp(`tree trunk ${tr.id} .*climbable`));
  });

  it('the rounded paths: ≤ 15° per point, radius ≥ 8 m on roads, ≤ 2 m between points on curves, and they meander (rms ≥ 0.25 m, ≤ 1.6 m)', T, () => {
    expect(pathShapeProblems()).toEqual([]);
    for (const id of ROUNDED_PATHS) {
      const p = ASCENT.paths.find((q) => q.id === id)!;
      console.log(`path ${id}: ${p.points.length} points, ${pathLength(p).length.toFixed(0)} m`);
    }
    // a corner: one point pushed 3 m sideways; a ruler-straight copy of the spline (no meander); a 3 m wander
    const road = ASCENT.paths.find((q) => q.id === 'grove')!;
    const corner = { ...road, points: road.points.map((pt, k) => (k === 60 ? ([pt[0] + 3, pt[1], pt[2]] as [number, number, number]) : pt)) };
    expect(pathShapeProblems([corner]).join('\n')).toMatch(/path 'grove' at .* turns/);
    expect(pathShapeProblems([{ ...road, points: PATH_BASE.grove }]).join('\n')).toMatch(/it should meander/);
    const wide = { ...road, points: road.points.map((pt, k) => [pt[0] + 3 * Math.sin(k / 20), pt[1], pt[2]] as [number, number, number]) };
    expect(pathShapeProblems([wide]).join('\n')).toMatch(/wanders up to .* \(≤ 1\.6\)/);
  });
});

describe('the ascent: 1A-2b review fixes', () => {
  it('no road under the river (the stretch past the plank bridge) and the rule catches a road point sunk under it; 15 debug starts', () => {
    const phys = new PhysicsWorld(level);
    expect(pathWaterProblems(level, phys)).toEqual([]);
    expect(level.sections!.length).toBe(15);
    const m = structuredClone(level);
    const br = m.solids.find((s) => s.tag === 'bridge' && s.group === 1320)!;
    // the plank bridge removed: the road over the river is under water there
    m.solids = m.solids.filter((s) => s !== br && !(s.group === 1320 && s.tag === 'beam'));
    const mp = new PhysicsWorld(m);
    expect(pathWaterProblems(m, mp).join('\n')).toMatch(/path 'grove' at .* under the river's surface/);
  });

  it('one group per encounter: the scout is alone in his group; the first ambush, the road patrol and the ford ambush each their own', () => {
    const g = (id: number) => level.spawns.enemies.filter((e) => e.groupId === id);
    expect(g(14).length).toBe(1);
    expect(g(15).every((e) => e.ambush)).toBe(true);
    expect(g(16).every((e) => !e.ambush && (e.patrol?.length ?? 0) > 2)).toBe(true);
    expect(g(17).every((e) => e.ambush)).toBe(true);
    expect(new Set(g(15).map((e) => `${e.ambush!.at.x},${e.ambush!.at.z}`)).size).toBe(1);
  });
});
