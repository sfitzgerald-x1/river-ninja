// NO-DRAW ZONES (the lead's rules): (1) a shrine is a rest — no archer draws at a target within ARCHER_AI.noDraw.shrineR m
// (XZ) and shrineDy m (height) of a resume shrine; (2) an archer's field ends at its own group's ground — a POSTED archer
// that is not a fort's post does not draw at a target inside another group's ambush ground (trigger ± radius + margin).
// A draw under way when he steps in is called off (reason 'zone'), its tell withdrawn with the view; an arrow in flight
// flies; a target who steps out gets the full draw again; a player who damaged the archer within answerFor s may be
// answered once per hit with the full tell.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, bladeSpawn, flatLevel } from './testkit';

const N = ARCHER_AI.noDraw;
const SHRINE = at(0, 0, 40);
const ambusher = bladeSpawn(50, at(20, 0, 6), Math.PI, { groupId: 7, ambush: { at: at(20, 0, 0), radius: 3 } });
/** A flat level with a resume shrine at (0, 0, 40) and another group's ambush trigger at (20, 0, 0), radius 3 (its spawn in
 *  the level's spawns, where the archer reads it, as in the game). */
function zoned(): Level {
  const L = flatLevel();
  L.checkpoints = [{ id: 1, pos: { ...SHRINE }, shrine: true, name: 'test shrine' }];
  L.spawns.enemies = [ambusher];
  return L;
}
const IN_SHRINE = at(4, 0, 30); // 10.8 m from the shrine, 30.3 m … (in its disc; 30 m from the archer: in range)
const OUT_SHRINE = at(0, 0, 22); // 18 m from the shrine: outside its disc; 22 m from the archer
type A = { shot: string; inNoDrawZone(c: unknown, p: { x: number; y: number; z: number }): boolean; zoneStats: { refused: number; answers: number }; aborts: Record<string, number>; view(): unknown };
function setup(playerAt: { x: number; y: number; z: number }, extra: Parameters<typeof archerSpawn>[3] = {}) {
  const w = arena([archerSpawn(10, at(0, 0, 0), 0, extra), ambusher], playerAt, { level: zoned() });
  const a = w.archers[0] as unknown as A;
  w.run(0.05);
  w.alertAll();
  return { w, a };
}
const draws = (w: ReturnType<typeof arena>, id = 10) => w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'shoot').length;

describe('NO-DRAW ZONES: the rule at each zone', () => {
  it('a target inside a shrine disc (15 m XZ, ± 6 m height) is never drawn on; just outside it is', () => {
    const inside = setup(at(3, 0, 29)); // 11.4 m from the shrine, 29.2 m from the archer
    inside.w.run(6);
    expect(draws(inside.w)).toBe(0);
    expect(inside.a.zoneStats.refused).toBeGreaterThan(0);
    const out = setup(OUT_SHRINE);
    out.w.run(6);
    expect(draws(out.w)).toBeGreaterThan(0);
  });
  it("a target inside ANOTHER group's ambush ground (its trigger ± radius + margin) is never drawn on by a posted archer", () => {
    const s = setup(at(14, 0, 2)); // 6.3 m from the trigger at (20, 0, 0)
    s.w.run(6);
    expect(draws(s.w)).toBe(0);
    expect(s.a.zoneStats.refused).toBeGreaterThan(0);
  });
  it("a fort's post is exempt from the ambush rule (its fort's own rules govern it) but keeps the shrine rule", () => {
    const amb = setup(at(14, 0, 2), { fortId: 99 });
    expect(amb.a.inNoDrawZone(amb.w.ctx(), at(14, 0, 2))).toBe(false);
    expect(amb.a.inNoDrawZone(amb.w.ctx(), at(4, 0, 38))).toBe(true);
  });
  it('the ambush ground of its OWN group does not stop it (its field is its own group\'s ground)', () => {
    const s = setup(at(14, 0, 2), { groupId: 7 });
    expect(s.a.inNoDrawZone(s.w.ctx(), at(14, 0, 2))).toBe(false);
  });
  it('height: a target 7 m above a shrine (beyond ± 6 m) is drawn on; 5 m above is not; the ambush ground takes 3 + margin', () => {
    const s = setup(at(0, 0, -10));
    expect(s.a.inNoDrawZone(s.w.ctx(), at(2, 5, 40))).toBe(true);
    expect(s.a.inNoDrawZone(s.w.ctx(), at(2, 7, 40))).toBe(false);
    expect(s.a.inNoDrawZone(s.w.ctx(), at(20, 3 + N.ambushMargin - 0.5, 0))).toBe(true);
    expect(s.a.inNoDrawZone(s.w.ctx(), at(20, 3 + N.ambushMargin + 0.5, 0))).toBe(false);
  });
});

describe('NO-DRAW ZONES: at the edges', () => {
  it('a draw under way when he steps into a zone is CALLED OFF (no arrow, its telegraph gone from the view), never loosed late', () => {
    const s = setup(OUT_SHRINE);
    for (let i = 0; i < 6 * 60 && s.a.shot !== 'draw'; i++) s.w.step();
    expect(s.a.shot).toBe('draw');
    Object.assign(s.w.player.pos, at(0, 0, 27)); // into the shrine disc (13 m from it)
    const rel0 = s.w.releases(10).length;
    s.w.step();
    expect(s.a.shot).toBe('none');
    expect(s.a.aborts.zone).toBe(1);
    expect((s.a.view() as { telegraph?: string }).telegraph).toBeUndefined();
    s.w.run(ARCHER.drawTelegraph + 0.5);
    expect(s.w.releases(10).length).toBe(rel0);
  });
  it('an arrow already in flight flies on (the zone stops draws, not arrows)', () => {
    const s = setup(OUT_SHRINE);
    for (let i = 0; i < 8 * 60 && s.a.shot !== 'release'; i++) s.w.step();
    expect(s.a.shot).toBe('release');
    const rel = s.w.releases(10).length;
    Object.assign(s.w.player.pos, at(0, 0, 27));
    s.w.run(1);
    expect(s.w.releases(10).length).toBe(rel); // released before he stepped in, and still counted: nothing withdrawn
    expect(s.a.aborts.zone).toBe(0);
  });
  it('a target who steps OUT of a zone gets the full draw tell, never an instant shot', () => {
    const s = setup(at(0, 0, 28));
    s.w.run(3);
    expect(draws(s.w)).toBe(0);
    Object.assign(s.w.player.pos, OUT_SHRINE);
    const t0 = s.w.sim.time;
    let drawAt = -1;
    let relAt = -1;
    for (let i = 0; i < 6 * 60 && relAt < 0; i++) {
      s.w.step();
      if (drawAt < 0 && s.a.shot === 'draw') drawAt = s.w.sim.time;
      if (s.w.releases(10).length) relAt = s.w.sim.time;
    }
    expect(drawAt).toBeGreaterThan(t0);
    expect(relAt - drawAt).toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
  });
  it('THE ANSWER: a zone-standing player who has just damaged it is answered once per hit, with the full tell; without a hit, nothing', () => {
    const s = setup(IN_SHRINE);
    s.w.run(3);
    expect(draws(s.w)).toBe(0);
    // he hits it from the zone (a shuriken)
    deliverHit(s.w.ctx(), s.w.archers[0], makeHit(s.w.player, s.w.archers[0], { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
    let drawAt = -1;
    let relAt = -1;
    for (let i = 0; i < 6 * 60 && relAt < 0; i++) {
      s.w.step();
      if (drawAt < 0 && s.a.shot === 'draw') drawAt = s.w.sim.time;
      if (s.w.releases(10).length) relAt = s.w.sim.time;
    }
    expect(s.a.zoneStats.answers).toBe(1);
    expect(relAt - drawAt).toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
    // one hit, one answer: no second draw at him while he stays in the zone
    const d1 = draws(s.w);
    s.w.run(6);
    expect(draws(s.w)).toBe(d1);
  });
});

describe('NO-DRAW ZONES on the real levels: which archers change at all', () => {
  const table = (name: string, L: Level) => {
    const rows: string[] = [];
    const changed: number[] = [];
    for (const sp of L.spawns.enemies.filter((e) => e.class === 'archer')) {
      const w = arena([sp], at(sp.pos.x, sp.pos.y, sp.pos.z + 40), { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as A;
      const c = w.ctx();
      // every point within its range (30 m) on a 2 m grid, at the ground: any inside a zone?
      let inZone = 0;
      let total = 0;
      for (let dx = -ARCHER.maxRange; dx <= ARCHER.maxRange; dx += 2)
        for (let dz = -ARCHER.maxRange; dz <= ARCHER.maxRange; dz += 2) {
          if (dx * dx + dz * dz > ARCHER.maxRange * ARCHER.maxRange) continue;
          const x = sp.pos.x + dx;
          const z = sp.pos.z + dz;
          const y = w.sim.physics.groundHeight(x, z, sp.pos.y + 20).y;
          total++;
          if (a.inNoDrawZone(c, { x, y, z })) inZone++;
        }
      rows.push(`${sp.id} g${sp.groupId}${sp.fortId !== undefined ? ' fort' : ''}: ${inZone} of ${total} ground points within its range are in a zone`);
      if (inZone) changed.push(sp.id);
    }
    console.log(`[nodraw] ${name}: ${rows.join(' · ')}`);
    return changed.sort((p, q) => p - q);
  };
  it('the journey (seed 1): only 113, 115, 2008 and 2101 have a zone within their range', () => {
    expect(table('journey', buildJourney(1))).toEqual([113, 115, 2008, 2101]);
  }, 300_000);
  it("today's layout (seed 1): only 113, 115, 125 and 143 (125 and 143: a shrine's disc edge just inside their range)", () => {
    expect(table('today', buildAscent(1))).toEqual([113, 115, 125, 143]);
  }, 300_000);
});
