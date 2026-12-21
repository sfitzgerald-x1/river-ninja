// A CORNERED ARCHER SHOOTS (the lead's ruling): an archer that cannot retreat and has a legal shot at a target beyond its
// jab's reach DRAWS — a full ARCHER.drawTelegraph tell, then the arrow — through the same draw path as any archer (sight
// and its down-cone, line of fire, squad-mates in the lane, the fort's hold, the no-draw zones, the squad's books). A target
// inside jab reach is still jabbed; an archer that CAN retreat still retreats.
// The fixture: the archer on a 1.2 × 1.2 m tower top (no ≥ 1 m retreat anywhere: cornered), the target on a platform of the
// same height across a gap (he is a threat: within retreatWithin, not below perchHeight).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
/** its jab's start reach (main's test: jabRange + jabStartSlack): the rows sit 0.1 m inside and outside it */
const JAB = ARCHER.jabRange + ARCHER_AI.jabStartSlack;
import { arena, archerSpawn, at, flatLevel, solid } from './testkit';

const H = 3; // the tower's and the platform's top
type A = { role: string; shot: string; aborts: Record<string, number> };
function fixture(D: number, o: { towerHalf?: number; shrine?: boolean; targetY?: number; targetX?: number } = {}) {
  const th = o.towerHalf ?? 0.6;
  const solids = [solid(box3(-th, 0, -th, th, H, th))];
  const ty = o.targetY ?? H;
  if (ty > 0) solids.push(solid(box3(-1.5 + (o.targetX ?? 0), 0, D - 0.5, 1.5 + (o.targetX ?? 0), ty, D + 0.5)));
  const L: Level = flatLevel(solids);
  if (o.shrine) L.checkpoints = [{ id: 1, pos: { x: 0, y: H, z: D }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
  const w = arena([archerSpawn(10, at(0, H, 0), 0)], at(o.targetX ?? 0, ty, D), { level: L, player: 'stub' });
  const a = w.archers[0] as unknown as A;
  w.run(0.05);
  w.alertAll();
  return { w, a };
}
/** Run `secs`; the first tick it is cornered, its draw's start and its release (from the events), its jabs. */
function watch(f: ReturnType<typeof fixture>, secs: number) {
  const { w, a } = f;
  let cornered = -1;
  let maxRetreat = 0;
  w.run(secs, w.input(), () => {
    if (cornered < 0 && a.role === 'cornered') cornered = w.sim.time;
    if (a.role === 'retreat') maxRetreat++;
    (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
  });
  const draws = w.events('enemyTelegraph', (p) => p.enemyId === 10 && p.kind === 'shoot').map((e) => e.time);
  const rel = w.releases(10).map((e) => e.time);
  const jabs = w.events('enemyTelegraph', (p) => p.enemyId === 10 && p.kind !== 'shoot').length;
  return { cornered, draws, rel, jabs, retreatTicks: maxRetreat };
}

describe('a cornered archer: jab inside its reach, a full tell then a shot beyond it', () => {
  it(`target ${(JAB - 0.1).toFixed(1)} m away (0.1 m inside its jab's start reach): it jabs, as on main — no draw while he is inside its reach`, () => {
    const f = fixture(JAB - 0.1);
    const { w } = f;
    let drawsInside = 0;
    let wasDrawing = false;
    const r = { cornered: -1 };
    w.run(4, w.input(), () => {
      if (r.cornered < 0 && f.a.role === 'cornered') r.cornered = w.sim.time;
      const drawing = f.a.shot === 'draw';
      const inside = Math.hypot(w.player.pos.x, w.player.pos.z) <= JAB && Math.abs(w.player.pos.y - H) < ARCHER_AI.jabStartDy;
      if (drawing && !wasDrawing && inside) drawsInside++;
      wasDrawing = drawing;
    });
    const tells = w.events('enemyTelegraph', (p) => p.enemyId === 10).map((e) => String(e.p.kind));
    console.log(`[cornered] ${(JAB - 0.1).toFixed(1)} m: cornered at ${r.cornered.toFixed(2)} s, tells ${tells.join(', ')} (a draw only after the jab knocked him out of its reach), draws begun with him inside its reach ${drawsInside}`);
    expect(r.cornered, 'cornered').toBeGreaterThanOrEqual(0);
    expect(tells[0], 'its first move: the jab').toBe('slash');
    expect(drawsInside, 'no draw at a target inside its jab').toBe(0);
  });
  for (const D of [+(JAB + 0.1).toFixed(2), 3, 6])
    it(`target ${D} m away, a clear line: a full ${ARCHER.drawTelegraph} s tell, then the shot, within 1.5 s of becoming cornered`, () => {
      const f = fixture(D);
      const r = watch(f, 4);
      console.log(`[cornered] ${D} m: cornered at ${r.cornered.toFixed(2)} s, first draw ${r.draws[0]?.toFixed(2)} s, release ${r.rel[0]?.toFixed(2)} s; draws ${r.draws.length}, releases ${r.rel.length}`);
      expect(r.cornered, 'cornered').toBeGreaterThanOrEqual(0);
      expect(r.draws.length, 'it draws').toBeGreaterThan(0);
      expect(r.rel.length, 'and looses').toBeGreaterThan(0);
      expect(r.rel[0] - r.draws[0], 'the full tell').toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
      expect(r.rel[0] - r.cornered, 'the shot within 1.5 s of becoming cornered').toBeLessThanOrEqual(1.5 + 1e-6);
    });
  it("a target inside the down-cone's blind foot (on the ground at the tower's foot): no draw — unchanged", () => {
    const f = fixture(1.0, { targetY: 0 });
    const r = watch(f, 4);
    console.log(`[cornered] blind foot: role ${f.a.role}, draws ${r.draws.length}`);
    expect(r.draws.length, 'no draw at its blind foot').toBe(0);
  });
  it('a target in a no-draw zone (a shrine) 3 m away: no draw — the zones respected', () => {
    const f = fixture(3, { shrine: true });
    const r = watch(f, 4);
    console.log(`[cornered] in a shrine's disc: cornered at ${r.cornered.toFixed(2)} s, draws ${r.draws.length}, refused ${(f.a as unknown as { zoneStats: { refused: number } }).zoneStats.refused}`);
    expect(r.cornered).toBeGreaterThanOrEqual(0);
    expect(r.draws.length, 'no draw into a shrine').toBe(0);
  });
  it('an archer that CAN retreat still retreats (a wide top): no draw while it is getting away', () => {
    const f = fixture(3, { towerHalf: 8 });
    // (the target on the archer's own wide top: the platform is inside the tower; he stands 3 m away on it)
    const r = watch(f, 1.0);
    console.log(`[cornered] wide top: retreat ticks ${r.retreatTicks}, cornered at ${r.cornered.toFixed(2)}, draws ${r.draws.length}`);
    expect(r.retreatTicks, 'it retreats').toBeGreaterThan(10);
    expect(r.cornered, 'never cornered').toBeLessThan(0);
    expect(r.draws.length, 'no draw while it retreats').toBe(0);
  });
});
