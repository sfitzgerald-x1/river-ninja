// NO-DRAW ZONES (the lead's rules): (1) a shrine is a rest — no archer draws at a target within ARCHER_AI.noDraw.shrineR m
// (XZ) and shrineDy m (height) of a resume shrine; (2) an archer's field ends at its own group's ground — every archer that
// is not a fort's post, POSTED OR PATROLLING, does not draw at a target inside another group's ambush ground (trigger ±
// radius + margin).
// A draw under way when he steps in is called off (reason 'zone'), its tell withdrawn with the view; an arrow in flight
// flies; a target who steps out gets the full draw again; a player who damaged the archer within answerFor s may be
// answered once per hit with the full tell.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3, Rng, type Box3 } from '../../core/math';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { applySaveToLevel } from '../../game/runSave';
import { ARCHER_AI, rememberAuthoredZones } from './archer';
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
const IN_SHRINE = at(4, 0, 30); // 10.8 m from the shrine, 30.3 m from the archer (in its disc, in range)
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
  it('a shrine that names its own quiet: never drawn on inside its boxes, drawn on outside them, 14.8 m from the shrine', () => {
    const quiet: Box3[] = [box3(-5, -1, 26, 5, 3, 34)];
    const stand = (z: number) => {
      const L = zoned();
      L.checkpoints = L.checkpoints.map((c) => ({ ...c, quiet }));
      const w = arena([archerSpawn(10, at(0, 0, 0), 0), ambusher], at(3, 0, z), { level: L });
      w.run(0.05);
      w.alertAll();
      w.run(6);
      return { drew: draws(w), refused: (w.archers[0] as unknown as A).zoneStats.refused };
    };
    const inside = stand(29);
    expect(inside.drew).toBe(0);
    expect(inside.refused).toBeGreaterThan(0);
    expect(Math.hypot(3, 25.5 - SHRINE.z)).toBeLessThan(N.shrineR);
    expect(stand(25.5).drew).toBeGreaterThan(0);
  });
  it('a shrine without boxes: the old answer (15 m, ± 6 m) at 200 random places round it', () => {
    const { w, a } = setup(OUT_SHRINE);
    const rng = new Rng(7);
    let quiet = 0;
    for (let i = 0; i < 200; i++) {
      const p = at(SHRINE.x + rng.range(-20, 20), SHRINE.y + rng.range(-9, 9), SHRINE.z + rng.range(-20, 20)); // (20 m or more from the other group's trigger: outside its ground)
      const old = Math.hypot(p.x - SHRINE.x, p.z - SHRINE.z) <= N.shrineR && Math.abs(p.y - SHRINE.y) <= N.shrineDy;
      if (old) quiet++;
      expect(a.inNoDrawZone(w.ctx(), p), `${p.x}, ${p.y}, ${p.z}`).toBe(old);
    }
    expect(quiet).toBeGreaterThan(20);
    expect(quiet).toBeLessThan(180);
  });
  it("a target inside ANOTHER group's ambush ground (its trigger ± radius + margin) is never drawn on by a posted archer", () => {
    const s = setup(at(14, 0, 2)); // 6.3 m from the trigger at (20, 0, 0)
    s.w.run(6);
    expect(draws(s.w)).toBe(0);
    expect(s.a.zoneStats.refused).toBeGreaterThan(0);
  });
  it("a COURT's group (its ambush carries a `leash`) keeps its ZONE only from an archer posted inside that box: one outside may answer his hit as on any group's ground, with the full tell; a road ambush in the same place still holds its fire", () => {
    const court = { ...ambusher, ambush: { ...ambusher.ambush!, radius: 40, leash: { min: at(5, -1, -20), max: at(45, 4, 20) } } }; // (the archer at (0, 0, 0) is outside it, the player at (14, 0, 2) inside)
    const own = { ...court, ambush: { ...court.ambush, leash: { min: at(-5, -1, -20), max: at(45, 4, 20) } } }; // (the archer inside it too)
    const road = { ...ambusher, ambush: { ...ambusher.ambush!, radius: 40 } };
    const count = (spawns: Level['spawns']['enemies'], hits = false) => {
      const L = zoned();
      L.spawns.enemies = spawns;
      const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(14, 0, 2), { level: L });
      w.run(0.05);
      w.alertAll();
      if (hits) deliverHit(w.ctx(), w.archers[0], makeHit(w.player, w.archers[0], { kind: 'swipe', damage: 1, knockback: 0, lift: 0 }));
      w.run(6);
      for (const e of w.events('enemyTelegraph', (p) => p.enemyId === 10 && p.kind === 'shoot')) expect(e.p.duration).toBe(ARCHER.drawTelegraph);
      const a = w.archers[0] as unknown as A;
      return { drew: draws(w), refused: a.zoneStats.refused, zone: a.inNoDrawZone(w.ctx(), at(14, 0, 2)) };
    };
    // (he stands 7 m from that group's man, on its ground: the lead's a36d7fe8 holds her there without any zone, until he hits her)
    expect(count([court])).toMatchObject({ drew: 0, zone: false });
    expect(count([court], true).drew).toBeGreaterThan(0);
    const inCourt = count([own]);
    expect(inCourt.drew).toBe(0);
    expect(inCourt.refused).toBeGreaterThan(0);
    const held = count([road]);
    expect(held.drew).toBe(0);
    expect(held.refused).toBeGreaterThan(0);
    // (a road ambush beside a court's keeps its own ground: the court's leash lifts nothing but its own)
    expect(count([court, { ...ambusher, id: 51, groupId: 8 }]).drew).toBe(0);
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

/** THE ORACLE, written by hand (not the production function): is `p` in a shrine disc or another group's ambush ground? */
/** (`post`: the archer's own; a court's leashed group counts only for an archer posted inside its leash box) */
function oracle(L: Level, groupId: number, fortPost: boolean, p: { x: number; y: number; z: number }, post = { x: 0, z: 0 }): boolean {
  const outside = (l: { min: { x: number; z: number }; max: { x: number; z: number } } | undefined) => !!l && !(post.x >= l.min.x && post.x <= l.max.x && post.z >= l.min.z && post.z <= l.max.z);
  for (const c of L.checkpoints) {
    if (!c.shrine) continue;
    if (c.quiet?.length) {
      if (c.quiet.some((b) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z)) return true;
    } else if (Math.hypot(p.x - c.pos.x, p.z - c.pos.z) <= 15 && Math.abs(p.y - c.pos.y) <= 6) {
      return true;
    }
  }
  const hunters = new Set((L.hunts ?? []).map((h) => h.id));
  if (!fortPost) for (const e of L.spawns.enemies) if (e.ambush && !outside(e.ambush.leash) && !(e.ambush.hunt !== undefined && hunters.has(e.ambush.hunt)) && e.groupId !== groupId && Math.hypot(p.x - e.ambush.at.x, p.z - e.ambush.at.z) <= e.ambush.radius + 13 && Math.abs(p.y - e.ambush.at.y) <= 16) return true;
  // a hunt's ground (a closed polygon, edges inside): crossings of a ray to +x, and the edges by distance
  for (const h of L.hunts ?? []) {
    const P = h.bounds;
    let inside = false;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / ((b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1)));
      if (Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.z - (a.z + t * (b.z - a.z))) <= 1e-6) return true;
      if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + ((p.z - a.z) * (b.x - a.x)) / (b.z - a.z)) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

describe('NO-DRAW ZONES: hand-computed points (two per rule, either side of each edge)', () => {
  it('the shrine disc (15 m XZ, ± 6 m) and another group\'s ambush ground (radius 3 + 13 m XZ, 3 + 13 m height)', () => {
    const s = setup(at(0, 0, -10));
    const c = s.w.ctx();
    const pts: [{ x: number; y: number; z: number }, boolean][] = [
      [at(0, 0, 25.5), true], // 14.5 m from the shrine at (0, 0, 40)
      [at(0, 0, 24.5), false], // 15.5 m
      [at(10, 5.5, 40), true], // 10 m away, 5.5 m above
      [at(10, 6.5, 40), false], // 6.5 m above
      [at(20, 0, -15.5), true], // 15.5 m from the trigger at (20, 0, 0) (radius 3 + 13 = 16)
      [at(20, 0, -16.5), false], // 16.5 m
      [at(20, 15.5, 0), true], // 15.5 m above it (3 + 13 = 16)
      [at(20, 16.5, 0), false], // 16.5 m above
    ];
    for (const [p, want] of pts) {
      expect(s.a.inNoDrawZone(c, p), JSON.stringify(p)).toBe(want);
      expect(oracle(zoned(), 1, false, p), `oracle ${JSON.stringify(p)}`).toBe(want);
    }
  });
});

describe('NO-DRAW ZONES: a PATROLLING archer (not only a posted one) — its field ends at its own group\'s ground', () => {
  const patrol = { patrol: [at(0, 0, 0), at(2, 0, 0)] };
  const run = (playerAt: { x: number; y: number; z: number }, extra: Parameters<typeof archerSpawn>[3], off = false) => {
    const was = { ...N };
    if (off) Object.assign(ARCHER_AI.noDraw, { shrineR: -1e9, ambushMargin: -1e9 });
    try {
      const s = setup(playerAt, extra);
      s.w.run(8);
      return draws(s.w);
    } finally {
      Object.assign(ARCHER_AI.noDraw, was);
    }
  };
  it("the reviewer's fixture: a patrol (0,0,0) ↔ (2,0,0), another group's trigger at (20,0,0) radius 3, the player at (8, 0.001, 2) (inside 16 m no-draw, outside 10 m ground): 0 draws", () => {
    expect(run(at(8, 0.001, 2), patrol)).toBe(0);
    expect(run(at(8, 0.001, 2), patrol, true), "(with the rule off it draws: the fixture exercises the rule)").toBeGreaterThan(0);
  });
  it('the same patrol, the player 1 m OUTSIDE the zone: exactly the draws it makes with the rule off (main\'s)', () => {
    const P = at(20, 0.001, 17.1); // 17.1 m from the trigger, 1.1 m outside its 16 m ground
    const on = run(P, patrol);
    const off = run(P, patrol, true);
    expect(on).toBeGreaterThan(0);
    expect(on).toBe(off);
  });
  it("an archer whose own patrol passes THROUGH another group's zone still shoots a target outside every zone", () => {
    const through = { patrol: [at(14, 0, 0), at(26, 0, 0)] };
    const P = at(20, 0.001, -20); // 20 m from the trigger: outside
    expect(run(P, through)).toBeGreaterThan(0);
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
    const proj = () => (s.a as unknown as { arrowProj: { alive(): boolean } | null }).arrowProj;
    expect(proj()?.alive(), 'its arrow is in flight').toBe(true);
    Object.assign(s.w.player.pos, at(0, 0, 27));
    // the arrow stays LIVE after he is in the zone (nothing cuts it), for every step until it lands or hits
    let liveSteps = 0;
    for (let i = 0; i < 60 && proj()?.alive(); i++) {
      s.w.step();
      if (proj()?.alive()) liveSteps++;
    }
    expect(liveSteps, 'still flying the step after he stepped in').toBeGreaterThan(0);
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

describe('NO-DRAW ZONES survive a save reload (the zones are the AUTHORED triggers, not the pruned spawns)', () => {
  // the reviewer's case: journey seed 1, saved with only K3's trigger-bearing blades (2105, 2106) dead — its archer 2104
  // and phantom 2107 still alive; K2's archer 2101, alerted, the player standing still at (36, 47.8, 409.5) on K3's ground
  const k3 = (remember: boolean) => {
    const L = buildJourney(1);
    if (remember) rememberAuthoredZones(L);
    applySaveToLevel(L, { beaten: [], killed: [2105, 2106], spent: [] });
    const spawns = L.spawns.enemies.filter((e) => e.id === 2101);
    const w = arena(spawns, at(36, 47.8, 409.5), { level: L });
    w.run(0.05);
    w.alertAll();
    w.run(8, w.input(), () => void (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5));
    return w.releases(2101).length;
  };
  it('remembered before the save prunes the spawns: 0 arrows from 2101 at a player on K3\'s ground', () => {
    expect(k3(true)).toBe(0);
  }, 120_000);
  it('(the case it guards: a level whose spawns were pruned WITHOUT the snapshot loses the ground — the archer shoots)', () => {
    expect(k3(false)).toBeGreaterThan(0);
  }, 120_000);
});

describe('NO-DRAW ZONES on the real levels: which archers change at all', () => {
  const table = (name: string, L: Level) => {
    const rows: string[] = [];
    const changed: number[] = [];
    const near: number[] = [];
    for (const sp of L.spawns.enemies.filter((e) => e.class === 'archer')) {
      const w = arena([sp], at(sp.pos.x, sp.pos.y, sp.pos.z + 40), { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as A;
      const c = w.ctx();
      // every point within its range (40 m) on a 2 m grid, at the ground: any inside a zone?
      let inZone = 0;
      let inNear = 0; // (of them, within the 30 m of the old bow)
      let total = 0;
      let mismatch = 0;
      for (let dx = -ARCHER.maxRange; dx <= ARCHER.maxRange; dx += 2)
        for (let dz = -ARCHER.maxRange; dz <= ARCHER.maxRange; dz += 2) {
          if (dx * dx + dz * dz > ARCHER.maxRange * ARCHER.maxRange) continue;
          const x = sp.pos.x + dx;
          const z = sp.pos.z + dz;
          const y = w.sim.physics.groundHeight(x, z, sp.pos.y + 20).y;
          total++;
          const mine = a.inNoDrawZone(c, { x, y, z });
          if (mine !== oracle(L, sp.groupId, sp.fortId !== undefined, { x, y, z }, sp.pos)) mismatch++;
          if (mine) inZone++;
          if (mine && dx * dx + dz * dz <= 30 * 30) inNear++;
        }
      rows.push(`${sp.id} g${sp.groupId}${sp.fortId !== undefined ? ' fort' : ''}: ${inZone} of ${total} ground points within its range are in a zone`);
      if (inZone) changed.push(sp.id);
      if (inNear) near.push(sp.id);
      expect(mismatch, `${sp.id}: points where the production test and the hand-written oracle disagree`).toBe(0);
    }
    console.log(`[nodraw] ${name}: ${rows.join(' · ')}`);
    const byId = (p: number, q: number) => p - q;
    return { changed: changed.sort(byId), near: near.sort(byId) };
  };
  it('the journey (seed 1): only 113, 114, 115, 2008, 2101, the maze\'s 2509 and the palace\'s 3013, 3014 and the drill yard\'s eight (3401 to 3408) have a zone within their range (+ 2209 once he stands by the forest hunt)', () => {
    // (3401 to 3408, the drill yard's archers: the doorstep, the quiet the sanmon's shrine names for itself; its old circle, at the edge of 3012's range, is gone)
    // (3013, over the Arrow Walk: the GARDEN GATE shrine's rest circle at the edge of her range; 3014, on the pagoda: the
    // garden's hidden whites, group 507, whose box he is posted in)
    const L = buildJourney(1);
    // the hunters' forest: its hunt bounds come within the village archer 2209's range
    const village = L.hunts?.length && L.spawns.enemies.some((e) => e.id === 2209) ? [2209] : [];
    // (the sakura maze: 114 has the Fort shrine's disc some 38 m off since the shrine stands at the maze's gate; 2509, on the watchtower, has the circle of the white by the
    // hidden shuriken in her camp; Watch v2 bay archers 2144, 2146, 2147, 2148: their 40 m XZ circle reaches north across the 95.5 m waterfall cliff into Leg 4's FOREST_HUNT
    // bounds (z > 540, behind the Hollow Ronin's seal — unreachable from the Watch basin; 0 points on the Watch climb, stairs, bays, or meadow))
    const oldPalace = [3013, 3014].filter((id) => L.spawns.enemies.some((e) => e.id === id));
    const gardenBalcony = [3085, 3086, 3087].filter((id) => L.spawns.enemies.some((e) => e.id === id));
    const drillYard = [3401, 3402, 3403, 3404, 3405, 3406, 3407, 3408];
    expect(table('journey', L).changed).toEqual([113, 114, 115, 124, 125, 2008, 2023, 2051, 2101, ...village, 2144, 2146, 2147, 2148, 2509, ...oldPalace, ...gardenBalcony, ...drillYard]);
  }, 300_000);
  it("today's layout (seed 1): within 30 m only 113, 115, 125 and 143 (125 and 143: a shrine's disc edge just inside it); the 40 m bow adds at most 124 and 131", () => {
    const { changed, near } = table('today', buildAscent(1));
    expect(near).toEqual([113, 115, 125, 143]);
    for (const id of near) expect(changed).toContain(id);
    // 124 stands 12 m behind 125, and 131 looks over the avenue: a shrine's disc may begin between 30 and 40 m from them
    expect(changed.filter((id) => !near.includes(id) && ![124, 131].includes(id))).toEqual([]);
  }, 300_000);
});
