// RESUME SHRINES (the lead, 18:15 / 18:43; the captain's review): the ascent's shrines (the Sakura shrine past the camp,
// one on each arena's approach — the Sunken shrine before A3 pending the leg-3 rebuild, SHRINE_PENDING_FORTS), by the
// rules (src/world/shrines.ts) on the always-on seeds, with mutation tests; then the REAL player at each, with every
// squad and boss present and the player ghosted: he stands where he resumes, in no zone, and walks on to the next
// arena's entrance. (The river valley carries none: it is being removed — the user's ruling.)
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
import { ascentMainLine, ascentShrineApproaches, SHRINE_MISSES, SHRINE_NAMES } from '../../world/ascent/build';
import { SHRINE_PENDING_FORTS } from '../../world/ascent/validate';
import { OPEN_FORTS } from '../../world/ascent/arenas';
import { chainArc, chainAt, entryArc, SHRINE, shrineProblems } from '../../world/shrines';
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
      expect(shrineProblems(level, new PhysicsWorld(level), ascentMainLine(), ascentShrineApproaches(level), SHRINE_PENDING_FORTS, OPEN_FORTS)).toEqual([]);
      // no plain checkpoint within 8 m of a shrine
      for (const c of sh) for (const p of level.checkpoints.filter((q) => !q.shrine)) expect(Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z)).toBeGreaterThanOrEqual(8);
      for (const c of sh) expect(level.decor.filter((d) => d.kind === 'stoneLantern' && d.tag === SHRINE.markerTag && Math.hypot(d.pos.x - c.pos.x, d.pos.z - c.pos.z) < 4)).toHaveLength(1);
    });

  it('the rules bite (the review\'s mutations): too near a zone, too near water, coverage and hard lines, a plain checkpoint near a shrine', { timeout: 300_000 }, () => {
    const level = buildAscent(1);
    const ch = ascentMainLine();
    const ap = ascentShrineApproaches(level);
    const sh = shrinesOf(level);
    const check = (l: Level) => shrineProblems(l, new PhysicsWorld(l), ch, ap, SHRINE_PENDING_FORTS, OPEN_FORTS).join(' || ');
    const fort = sh.find((c) => c.name === 'Fort shrine')!;
    // a thicket 2.4 m from the Fort shrine's body
    const t = structuredClone(level);
    t.zones.push({ id: 99801, kind: 'thicket', box: box3(fort.pos.x + 0.35 + 2.4, fort.pos.y - 0.5, fort.pos.z - 2, fort.pos.x + 5, fort.pos.y + 4, fort.pos.z + 2), tag: 'bamboo' });
    expect(check(t)).toMatch(/from a thicket zone \(99801/);
    // a wet segment 1.5 m from it
    const w = structuredClone(level);
    w.rivers.push({ points: [{ x: fort.pos.x + 2, y: fort.pos.z - 3 }, { x: fort.pos.x + 2, y: fort.pos.z + 3 }], widths: [1, 1], surfaceY: [fort.pos.y - 0.3, fort.pos.y - 0.3], flow: 0.5 });
    expect(check(w)).toMatch(/1\.50 m from water/);
    // the Sakura shrine replaced by a second Fort shrine 25 cm before the original
    const r = structuredClone(level);
    const sak = r.checkpoints.find((c) => c.name === 'Sakura shrine')!;
    const s0 = chainArc(ch, fort.pos.x, fort.pos.z).s - 0.25;
    const p0 = chainAt(ch, s0);
    Object.assign(sak, { name: 'Fort shrine', pos: { x: p0.x, y: fort.pos.y, z: p0.z } });
    r.checkpoints.sort((a, b) => chainArc(ch, a.pos.x, a.pos.z).s - chainArc(ch, b.pos.x, b.pos.z).s);
    expect(check(r)).toMatch(/approach 'Sakura shrine' .*no shrine/);
    expect(check(r)).toMatch(/approach 'Fort shrine': 2 shrines/);
    // an extra A3 seal between the Fort and Pond shrines
    const x = structuredClone(level);
    const f3 = x.forts.find((f) => f.id === 3)!;
    const pond = sh.find((c) => c.name === 'Pond shrine')!;
    const mid = chainAt(ch, (chainArc(ch, fort.pos.x, fort.pos.z).s + chainArc(ch, pond.pos.x, pond.pos.z).s) / 2);
    f3.seal = [...(f3.seal ?? []), box3(mid.x - 1, 0, mid.z - 1, mid.x + 1, 80, mid.z + 1)];
    expect(check(x)).toMatch(/fort 3's hard line .* lies between it and the next shrine/);
    // a shrine moved onto another approach (the Temple shrine onto A2's)
    const m = structuredClone(level);
    const tem = m.checkpoints.find((c) => c.name === 'Temple shrine')!;
    const a2 = ap.find((a) => a.name === 'Pond shrine')!;
    const q = chainAt(ch, (a2.s0 + a2.s1) / 2);
    tem.pos = { x: q.x, y: tem.pos.y, z: q.z };
    expect(check(m)).toMatch(/'Temple shrine': stands on the approach of 'Pond shrine'/);
    // a plain checkpoint 5 m from a shrine
    const c = structuredClone(level);
    c.checkpoints.push({ id: 99, pos: { x: fort.pos.x + 5, y: fort.pos.y, z: fort.pos.z } });
    expect(check(c)).toMatch(/plain checkpoint 99 5\.0 m away/);
    // a shrine inside a fort box; one in sight of a squad
    const f = structuredClone(level);
    const f1 = f.forts[1]; // (fort 2: fort 1 is the open fort, whose own shrine stands inside it)
    f.checkpoints.find((q2) => q2.name === 'Fort shrine')!.pos = { x: (f1.courtyard.min.x + f1.courtyard.max.x) / 2, y: f1.courtyard.min.y + 0.5, z: (f1.courtyard.min.z + f1.courtyard.max.z) / 2 };
    expect(check(f)).toMatch(/from fort 2's box/);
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
