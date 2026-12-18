// RESUME SHRINES (the lead, 18:15 / 18:43): the ascent's shrines (the Sakura shrine past the camp, one on each arena's
// approach — the Sunken shrine before A3 pending the leg-3 rebuild, see SHRINE_PENDING_FORTS) and the valley's one,
// by the rules (src/world/shrines.ts) on the always-on seeds; then the REAL player at each, with every squad and boss
// present and the player ghosted: he stands where he resumes, in no zone, and walks on to the next arena's entrance.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, boxesOverlap } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createShogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { spawnEnemies } from '../../mechanics/shared/enemy';
import { ASCENT_ROUTE, buildAscent } from '../../world/ascent';
import { ascentMainLine, SHRINE_MISSES, SHRINE_NAMES } from '../../world/ascent/build';
import { SHRINE_PENDING_FORTS } from '../../world/ascent/validate';
import { buildRiverValley, valleyMainLine, VALLEY_SHRINE_MISSES } from '../../world/riverValley';
import { chainArc, entryArc, SHRINE, shrineProblems } from '../../world/shrines';
import { driveRoute } from './routeDriver';

const EXPECT = SHRINE_NAMES.filter((n) => n !== 'Sunken shrine');
const shrinesOf = (l: Level) => l.checkpoints.filter((c) => c.shrine);

describe('resume shrines', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`the ascent, seed ${seed}: ${EXPECT.join(', ')} — by every rule; only the Sunken shrine is pending`, { timeout: 120_000 }, () => {
      const level = buildAscent(seed);
      const sh = shrinesOf(level);
      console.log(`shrines (seed ${seed}): ${sh.map((c) => `${c.id} '${c.name}' (${c.pos.x.toFixed(1)}, ${c.pos.y.toFixed(2)}, ${c.pos.z.toFixed(1)}) arc ${chainArc(ascentMainLine(), c.pos.x, c.pos.z).s.toFixed(0)}`).join(' | ')}; pending: ${SHRINE_MISSES.join(' | ')}`);
      expect(sh.map((c) => c.name)).toEqual(EXPECT);
      expect(SHRINE_MISSES.length).toBe(1);
      expect(SHRINE_MISSES[0]).toMatch(/^Sunken shrine/);
      expect(shrineProblems(level, new PhysicsWorld(level), ascentMainLine(), EXPECT.length, SHRINE_PENDING_FORTS)).toEqual([]);
      for (const c of sh) expect(level.decor.filter((d) => d.kind === 'stoneLantern' && d.tag === SHRINE.markerTag && Math.hypot(d.pos.x - c.pos.x, d.pos.z - c.pos.z) < 4)).toHaveLength(1);
    });

  it('the rules bite: a shrine inside a fort box, one in sight of a squad, one out of route order', { timeout: 120_000 }, () => {
    const level = buildAscent(1);
    const ch = ascentMainLine();
    const phys = new PhysicsWorld(level);
    const sh = shrinesOf(level);
    const moved = (i: number, to: { x: number; y: number; z: number }) => {
      const l = structuredClone(level);
      const c = l.checkpoints.find((q) => q.id === sh[i].id)!;
      c.pos = to;
      return shrineProblems(l, new PhysicsWorld(l), ch, EXPECT.length, SHRINE_PENDING_FORTS);
    };
    const f1 = level.forts[0];
    expect(moved(1, { x: (f1.courtyard.min.x + f1.courtyard.max.x) / 2, y: f1.courtyard.min.y, z: (f1.courtyard.min.z + f1.courtyard.max.z) / 2 }).join(' ')).toMatch(/from fort 1's box/);
    const bandit = level.spawns.enemies.find((e) => e.id === 112)!;
    expect(moved(1, { x: bandit.pos.x + 6, y: bandit.pos.y, z: bandit.pos.z }).join(' ')).toMatch(/enemy 112/);
    const l = structuredClone(level);
    const [a, b] = [l.checkpoints.find((q) => q.id === sh[0].id)!, l.checkpoints.find((q) => q.id === sh[1].id)!];
    [a.pos, b.pos] = [b.pos, a.pos];
    expect(shrineProblems(l, new PhysicsWorld(l), ch).join(' ')).toMatch(/out of route order/);
    void phys;
  });

  it('the valley: one Fort shrine before its fort, by every rule', { timeout: 120_000 }, () => {
    const level = buildRiverValley(1);
    const sh = shrinesOf(level);
    console.log(`valley shrine: ${sh.map((c) => `${c.id} '${c.name}' (${c.pos.x.toFixed(1)}, ${c.pos.y.toFixed(2)}, ${c.pos.z.toFixed(1)})`).join(' | ')}; misses: ${VALLEY_SHRINE_MISSES.join(' | ') || 'none'}`);
    expect(sh.map((c) => c.name)).toEqual(['Fort shrine']);
    expect(shrineProblems(level, new PhysicsWorld(level), valleyMainLine(), 1)).toEqual([]);
  });

  it('the REAL player at each ascent shrine (squads and bosses present, the player ghosted): he stands, in no zone, at full health, and walks on to the next arena\'s entrance', { timeout: 600_000 }, () => {
    const level = buildAscent(1);
    const ch = ascentMainLine();
    const entries = level.forts.map((f) => ({ f, s: entryArc(ch, f.bounds)! })).sort((a, b) => a.s - b.s);
    for (const c of shrinesOf(level)) {
      const lv = structuredClone(level);
      const sim = new Sim(lv);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: c.pos, yaw: c.yaw ?? 0, combat: kit.combat });
      sim.add(player);
      spawnEnemies(lv, { ninja: createNinja, shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
      sim.player = null;
      for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT);
      const p = { ...player.motor.pos };
      const grounded = player.motor.grounded;
      const body = box3(p.x - 0.35, p.y, p.z - 0.35, p.x + 0.35, p.y + 1.8, p.z + 0.35);
      const zones = lv.zones.filter((z) => boxesOverlap(z.box, body)).map((z) => `${z.kind} ${z.id}`);
      const s = chainArc(ch, c.pos.x, c.pos.z).s;
      const next = entries.find((e) => e.s > s)!;
      const pts = [{ x: c.pos.x, z: c.pos.z }, ...ASCENT_ROUTE.filter((q) => { const a = chainArc(ch, q.x, q.z); return a.s > s + 1 && a.s <= next.s + 2 && a.d < 6; })];
      const r = driveRoute(sim, player, pts, { legTimeout: 30 });
      console.log(`shrine '${c.name}': settled at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) ${grounded ? 'grounded' : 'AIRBORNE'}, moved ${Math.hypot(p.x - c.pos.x, p.z - c.pos.z).toFixed(2)} m, zones [${zones.join(', ')}]; to fort ${next.f.id}'s entrance: ${r.legs}/${pts.length - 1} legs ${r.failure ?? 'ok'}, hp ${player.hp()}/${player.maxHp()}`);
      expect(grounded).toBe(true);
      expect(Math.hypot(p.x - c.pos.x, p.z - c.pos.z)).toBeLessThan(0.3);
      expect(zones).toEqual([]);
      expect(r.failure).toBeNull();
      expect(player.hp()).toBe(player.maxHp());
    }
  });
});
