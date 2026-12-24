// THE 60 m BOW: she draws up to ARCHER.maxRange (60 m), and the arrow gets there; the named archers keep their shorter bows; a dead group's
// ground is open to her; from beyond 40 m one archer at a time; and an outpost's archer who sees a man of her own group fight for a second is
// alert too. Distances are feet to feet: her bow is 0.45 m in front of her. Whoever is under test is held on the spot.
import { afterEach, describe, expect, it } from 'vitest';

afterEach(() => ARCHER_AI.longBow.clear());
import type { EnemySpawn, Fort, Level } from '../../core/contract';
import { box3, dist3, distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { flightClear, solveShot } from './ballistics';
import { PRESSURE, turnsInUse } from './pressure';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid, type Arena } from './testkit';

const PI = Math.PI;
const T = { timeout: 120_000 };
const BLADE = 80;
/** Where he stands on the flat level: 60 m and more of it lie north of him. */
const HIM = at(0, 0, -30);

const draws = (w: Arena, id?: number) => w.events('enemyTelegraph', (p) => p.kind === 'shoot' && (id === undefined || p.enemyId === id));
const alertedAt = (w: Arena, id: number) => w.events('awareness', (p) => p.enemyId === id && p.level === 'alert')[0];
const bowOf = (feet: Vec3, to: Vec3): Vec3 => {
  const yaw = yawToward(feet, to);
  return { x: feet.x + Math.sin(yaw) * ARCHER_AI.bowForward, y: feet.y + ARCHER_AI.bowHeight, z: feet.z + Math.cos(yaw) * ARCHER_AI.bowForward };
};
const chestAt = (feet: Vec3): Vec3 => ({ x: feet.x, y: feet.y + 1.02, z: feet.z });
/** Puts everybody named back on his place (x and z), and heals the player. */
const keep = (w: Arena, places: Record<number, Vec3>, him: Vec3) => {
  for (const e of w.enemies) {
    const p = places[e.id];
    if (p && e.hp() > 0) Object.assign(e.pos, { x: p.x, z: p.z });
  }
  Object.assign(w.player.pos, { x: him.x, z: him.z });
  (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
};
/** A posted lookout `d` m north of him, alert and held there. */
function posted(d: number, o: { id?: number; extra?: Partial<EnemySpawn>; level?: Level; long?: boolean } = {}) {
  const id = o.id ?? 4500;
  if (o.long !== false) ARCHER_AI.longBow.add(id);
  const her = at(0, 0, HIM.z + d);
  const w = arena([archerSpawn(id, her, PI, { watch: [at(HIM.x, 1.2, HIM.z)], ...o.extra })], HIM, { level: o.level, player: 'stub' });
  w.run(0.05);
  w.alertAll();
  const run = (s: number, each?: () => boolean | void) =>
    w.run(s, undefined, () => {
      keep(w, { [id]: her }, HIM);
      return each?.();
    });
  return { w, a: w.archers[0], run };
}

describe('1. the arrow at 60 m', () => {
  it('at 45 and 59.9 m she draws with the whole 0.9 s of warning and hits a player who stands there; at 61.5 m she sees him and does not draw', T, () => {
    const rows = [45, 59.9].map((d) => {
      const { w, run } = posted(d);
      run(8, () => w.arrowHits().length > 0);
      const draw = draws(w)[0], loosed = w.releases()[0], hit = w.arrowHits()[0];
      return { d, warned: loosed && draw ? loosed.time - draw.time : NaN, flight: hit && loosed ? hit.time - loosed.time : NaN };
    });
    const out = posted(61.5);
    let blind = 0;
    out.run(10, () => {
      if (out.a.debug().sinceSeen > 0) blind++;
    });
    console.log(`[reach60] flight: ${rows.map((r) => `${r.d} m warned ${r.warned.toFixed(3)} s, hit after ${r.flight.toFixed(3)} s`).join(' · ')} · 61.5 m ${draws(out.w).length} draws in 10 s, unseen on ${blind} steps`);
    for (const r of rows) {
      expect(r.warned, `${r.d} m: the warning`).toBeCloseTo(ARCHER.drawTelegraph, 6);
      expect(r.flight, `${r.d} m: it hits him`).toBeGreaterThan(0);
      expect(r.flight, `${r.d} m: within its life`).toBeLessThan(ARCHER.longBow.arrowLife);
    }
    expect(rows[1].flight).toBeGreaterThan(1.65); // (past the old life of 1.6 s: that arrow never arrived)
    expect(rows[1].flight).toBeLessThan(1.95);
    expect(blind, 'the range alone holds her').toBe(0);
    expect(draws(out.w)).toHaveLength(0);
  });
});

describe('2. the shorter bows, and opt-in longBow by name', () => {
  it('a fort with `shortBows`: 30 m; ordinary / 2101 / 3012–3014 (not in longBow): 40 m; named in longBow draws at 45 m', T, () => {
    const count = (d: number, o: Parameters<typeof posted>[1] = {}) => {
      const { w, run } = posted(d, o);
      run(6);
      return draws(w).length;
    };
    const short = (): Parameters<typeof posted>[1] => {
      const level = flatLevel(), all = box3(-60, -1, -60, 60, 12, 60);
      const fort: Fort = { id: 7, name: 'a fort', bounds: all, courtyard: all, entrances: [], bossSpawnId: 900, shortBows: true };
      level.forts = [fort];
      return { level, extra: { fortId: 7 } };
    };
    const fort = { near: count(29, short()), far: count(33, short()) };
    const named = [2101, 3012, 3013, 3014, 9999].map((id) => ({ id, near: count(39, { id, long: false }), far: count(45, { id, long: false }) }));
    const plain = count(45, { id: 4500, long: true });
    console.log(`[reach60] caps, draws in 6 s: short bows 29 m ${fort.near}, 33 m ${fort.far} · ${named.map((r) => `${r.id} 39 m ${r.near}, 45 m ${r.far}`).join(' · ')} · another at 45 m ${plain}`);
    expect(fort.near).toBeGreaterThan(0);
    expect(fort.far).toBe(0);
    for (const r of named) {
      expect(r.near, `${r.id} at 39 m`).toBeGreaterThan(0);
      expect(r.far, `${r.id} at 45 m`).toBe(0);
    }
    expect(plain).toBeGreaterThan(0);
  });
});

describe("3. a dead group's ground", () => {
  it('at 45 m, he on the ground of group 7: no draw while one of them lives, far off and unaware; once he is dead she draws and shoots', T, () => {
    const level = flatLevel();
    level.spawns.enemies = [bladeSpawn(70, at(HIM.x + 4, 0, HIM.z), 0, { groupId: 7 })]; // (their post: the ground)
    const her = at(0, 0, HIM.z + 45), away = at(70, 0, -70);
    ARCHER_AI.longBow.add(4500);
    const w = arena([archerSpawn(4500, her, PI, { watch: [at(HIM.x, 1.2, HIM.z)] }), bladeSpawn(70, away, PI, { groupId: 7 })], HIM, { level, player: 'stub' });
    const foe = w.enemies.find((e) => e.id === 70)!;
    w.run(0.05);
    const run = (s: number) =>
      w.run(s, undefined, () => {
        keep(w, { 4500: her, 70: away }, HIM);
        w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group'); // (only she is told of him)
      });
    run(8);
    const living = draws(w).length, state = foe.awareness();
    deliverHit(w.ctx(), foe, makeHit(w.player, foe, { kind: 'swipe', damage: 999, knockback: 0 }));
    const dead = foe.hp() <= 0;
    run(8);
    console.log(`[reach60] another group's ground, 45 m: ${living} draws in 8 s while one of them lives (${state}), ${draws(w).length - living} in 8 s once he is dead, ${w.releases().length} loosed`);
    expect(state, 'the ground alone holds her, not a fight').toBe('unaware');
    expect(living).toBe(0);
    expect(dead).toBe(true);
    expect(draws(w).length).toBeGreaterThan(0);
    expect(w.releases().length).toBeGreaterThan(0);
  });
});

describe('4. from beyond 40 m, one at a time', () => {
  /** Two archers of different groups, `d1` and `d2` m from him, for 30 s: most at him at once (drawing, loosing or an arrow in the air), by the events. */
  const two = (d1: number, d2: number) => {
    const spot = (d: number, side: number) => at(HIM.x + Math.sin(side * 0.26) * d, 0, HIM.z + Math.cos(0.26) * d);
    const posts: Record<number, Vec3> = { 4501: spot(d1, 1), 4502: spot(d2, -1) };
    ARCHER_AI.longBow.add(4501); ARCHER_AI.longBow.add(4502);
    const spawns = [4501, 4502].map((id, i) => archerSpawn(id, posts[id], yawToward(posts[id], HIM), { groupId: i + 1, watch: [at(HIM.x, 1.2, HIM.z)] }));
    const w = arena(spawns, HIM, { player: 'stub' });
    w.run(0.05);
    let most = 0, turns = 0, joined = 0, drawn = 0;
    w.run(30, undefined, () => {
      keep(w, posts, HIM);
      w.alertAll();
      const over = new Set(w.events('projectileImpact').map((e) => e.p.projectileId));
      const flying = w.releases().filter((e) => !over.has(e.p.projectileId) && w.sim.time - e.time <= ARCHER.longBow.arrowLife).map((e) => e.p.ownerId as number);
      const busy = new Set([...w.archers.filter((a) => ['draw', 'release'].includes(a.debug().shot)).map((a) => a.id), ...flying]);
      most = Math.max(most, busy.size);
      turns = Math.max(turns, turnsInUse(w.sim.physics, w.sim.actors, w.player.id).length);
      const all = draws(w);
      // a draw begun this step from beyond 40 m, and somebody else at him already
      for (const e of all.slice(drawn)) if (distXZ(posts[e.p.enemyId as number], HIM) > PRESSURE.far.beyond + 1 && [...busy].some((id) => id !== e.p.enemyId)) joined++;
      drawn = all.length;
    });
    return { most, turns, joined, loosed: [4501, 4502].map((id) => w.releases(id).length) };
  };
  it('two at 50 m both shoot within 30 s and are never at him together; at 25 m two share the budget as ever; one at 50 m never joins one at 25 m', T, () => {
    const far = two(50, 50), near = two(25, 25), mixed = two(25, 50);
    const say = (r: typeof far) => `loosed ${r.loosed.join(' / ')}, at him at once ≤ ${r.most}, turns ≤ ${r.turns}, joined from afar ${r.joined}`;
    console.log(`[reach60] two archers, 30 s: 50 m ${say(far)} · 25 m ${say(near)} · 25 and 50 m ${say(mixed)}`);
    for (const n of far.loosed) expect(n).toBeGreaterThan(0);
    expect(far.most).toBe(1);
    expect(far.turns).toBe(1);
    for (const n of near.loosed) expect(n).toBeGreaterThan(0);
    expect(near.most).toBe(PRESSURE.k);
    expect(near.turns).toBe(PRESSURE.k);
    expect(mixed.loosed[0]).toBeGreaterThan(0);
    expect(mixed.joined).toBe(0);
    expect(mixed.turns).toBeLessThanOrEqual(PRESSURE.k);
  });
});

describe("5. the outpost's alarm", () => {
  const her = at(0, 0, 25), man = at(0, 0, -25), him = at(6, 0, -25); // (he stands beside her man, out of her lane)
  /** She stands unaware 50 m from a blade who faces the player. `dies`: s after his alert at which he is killed. */
  const outpost = (o: { group?: number; wall?: boolean; dies?: number; secs?: number } = {}) => {
    const level = flatLevel(o.wall ? [solid(box3(-12, 0, -0.5, 12, 8, 0.5))] : []);
    ARCHER_AI.longBow.add(4500);
    const w = arena([archerSpawn(4500, her, PI), bladeSpawn(BLADE, man, PI / 2, { groupId: o.group ?? 1 })], him, { level, player: 'stub' });
    const foe = w.enemies.find((e) => e.id === BLADE)!;
    let killed = NaN;
    w.run(o.secs ?? 5, undefined, () => {
      keep(w, { 4500: her, [BLADE]: man }, him);
      const seen = alertedAt(w, BLADE);
      if (o.dies !== undefined && seen && !(killed > 0) && w.sim.time - seen.time >= o.dies - 1e-6) {
        deliverHit(w.ctx(), foe, makeHit(w.player, foe, { kind: 'swipe', damage: 999, knockback: 0 }));
        killed = w.sim.time;
      }
    });
    return { w, a: w.archers[0], foe, spotted: alertedAt(w, BLADE), told: alertedAt(w, 4500), killed };
  };
  it('her own man alert for 1.0 s, 50 m off in clear line: she is alert then, and draws from there', T, () => {
    const r = outpost({ secs: 8 });
    const after = r.told && r.spotted ? r.told.time - r.spotted.time : NaN;
    const first = draws(r.w, 4500)[0];
    console.log(`[reach60] outpost: her man alert at ${r.spotted?.time.toFixed(2)} s, she ${after.toFixed(3)} s later (${String(r.told?.p.reason)}); first draw ${first ? (first.time - r.told.time).toFixed(2) : '—'} s after that, from ${distXZ(her, him).toFixed(1)} m`);
    expect(r.spotted, 'the fixture: he spots the player').toBeDefined();
    expect(after).toBeGreaterThanOrEqual(ARCHER_AI.outpostCallDelay - 1e-6);
    expect(after).toBeLessThanOrEqual(ARCHER_AI.outpostCallDelay + 0.05);
    expect(r.told.p.reason).toBe('group');
    expect(first, 'she draws').toBeDefined();
  });
  it('killed 0.5 s after his alert, of another group, or behind a wall: she stays unaware', T, () => {
    const rows = { killed: outpost({ dies: 0.5 }), 'another group': outpost({ group: 7 }), 'a wall between': outpost({ wall: true }) };
    console.log(`[reach60] outpost, 5 s: ${Object.entries(rows).map(([k, r]) => `${k}: she is ${r.a.awareness()}`).join(' · ')}`);
    for (const [k, r] of Object.entries(rows)) {
      expect(r.spotted, `${k}: the fixture: he spots the player`).toBeDefined();
      expect(r.told, k).toBeUndefined();
      expect(r.a.awareness(), k).toBe('unaware');
    }
    expect(rows.killed.killed - rows.killed.spotted.time).toBeLessThan(ARCHER_AI.outpostCallDelay);
    expect(rows.killed.foe.hp()).toBeLessThanOrEqual(0);
    expect(rows['another group'].foe.awareness()).toBe('alert');
    expect(rows['a wall between'].foe.awareness()).toBe('alert');
  });
});

describe('6. the journey, seed 1: the meadow north of the hamlet', () => {
  const HER = 9202, MAN = 9203, GROUP = 202;
  it("she is alerted by her man's fight 50 m off, draws from beyond 40 m with the whole warning, and never at a player in a shrine's quiet circle", { timeout: 600_000 }, () => {
    const L = buildJourney(1);
    const bare: Level = { ...L, checkpoints: [] }; // (the control: the same ground, no shrine on it)
    ARCHER_AI.longBow.add(HER);
    const probe = arena([archerSpawn(HER, at(2.5, 23.9, 160), PI, { groupId: GROUP })], at(2.5, 24, 150), { level: L, player: 'stub' });
    const ph = probe.sim.physics;
    const ground = (x: number, z: number, near: number): Vec3 => at(x, ph.groundHeight(x, z, near + 6).y, z);
    // (moved from the old hamlet meadow, now wooded by the summer maze, to leg 4's open snow ascent — agreed with Archer coder)
    const meadow = ground(-20, 712, 74), lane = ground(0, 668, 75);
    const spawn = (pos: Vec3, to: Vec3) => archerSpawn(HER, pos, yawToward(pos, to), { groupId: GROUP, watch: [{ ...to, y: to.y + 1.2 }] });
    /** Open dry ground a body can stand on, where nothing hides him. */
    const open = (p: Vec3) => {
      const b = box3(p.x - 0.4, p.y + 0.1, p.z - 0.4, p.x + 0.4, p.y + 1.7, p.z + 0.4), water = ph.waterAt(p.x, p.z);
      return ph.isFree(b) && !(water && water.surfaceY > p.y) && !(['thicket', 'grass', 'shadow', 'deepWater', 'killVolume'] as const).some((k) => ph.inZone(b, k));
    };
    /** Can an arrow of hers from `from` reach a man at `p`? */
    const lies = (from: Vec3, p: Vec3) => {
      const bow = bowOf(from, p), c = chestAt(p), shot = solveShot(bow, c);
      return ph.lineOfSight(bow, c) && shot.reachable && flightClear(ph, bow, shot.vel, shot.flight, 0);
    };
    const eye = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + 1.55, z: p.z });

    // --- her man on the road, about 50 m from her, and the player 5 m beside him
    const quietFor = (l: Level) => {
      const q = l === L ? probe : arena([spawn(meadow, lane)], at(2.5, 24, 150), { level: l, player: 'stub' });
      return (p: Vec3) => q.archers[0].inNoDrawZone(q.ctx(), p);
    };
    const quiet = quietFor(L);
    const road: Vec3[] = [];
    for (const path of L.paths ?? [])
      for (let i = 1; i < path.points.length; i++) {
        const a = path.points[i - 1], b = path.points[i], n = Math.max(1, Math.ceil(distXZ(a, b)));
        for (let k = 0; k <= n; k++) {
          const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n, d = Math.hypot(x - meadow.x, z - meadow.z);
          if (d >= 44 && d <= 56) road.push(ground(x, z, a.y + ((b.y - a.y) * k) / n - 4));
        }
      }
    road.sort((p, q) => Math.abs(distXZ(p, meadow) - 50) - Math.abs(distXZ(q, meadow) - 50));
    let fight: { man: Vec3; him: Vec3 } | null = null;
    for (const man of road) {
      if (!open(man) || !ph.lineOfSight(eye(meadow), eye(man))) continue;
      for (let k = 0; k < 16 && !fight; k++) {
        const him = ground(man.x + Math.sin((k * PI) / 8) * 5, man.z + Math.cos((k * PI) / 8) * 5, man.y - 4);
        const d = dist3(bowOf(meadow, him), chestAt(him));
        // (her man well out of her lane: beside him as she sees them, not before or behind)
        const beside = Math.abs(Math.sin(yawToward(meadow, him) - yawToward(meadow, man))) * distXZ(meadow, man);
        if (Math.abs(him.y - man.y) < 1 && d > 43 && d < 58 && beside > 2.5 && open(him) && !quiet(him) && ph.lineOfSight(eye(man), chestAt(him)) && lies(meadow, him)) fight = { man, him };
      }
      if (fight) break;
    }
    expect(fight, 'a place on the road about 50 m off in her clear line').not.toBeNull();
    const { man, him } = fight!;
    const w = arena([spawn(meadow, lane), bladeSpawn(MAN, man, yawToward(man, him), { groupId: GROUP })], him, { level: L, player: 'stub' });
    let from = NaN;
    w.run(20, undefined, () => {
      keep(w, { [HER]: meadow, [MAN]: man }, him);
      if (Number.isNaN(from) && draws(w, HER).length) from = dist3(bowOf(w.archers[0].pos, w.player.pos), chestAt(w.player.pos));
      return w.releases(HER).length > 0;
    });
    const spotted = alertedAt(w, MAN), told = alertedAt(w, HER), loosed = w.releases(HER)[0], draw = draws(w, HER).at(-1);
    console.log(`[reach60] meadow: her man at (${man.x.toFixed(1)}, ${man.z.toFixed(1)}), ${distXZ(man, meadow).toFixed(1)} m off; alert ${told && spotted ? (told.time - spotted.time).toFixed(3) : '—'} s after him; draws from ${from.toFixed(1)} m; warned ${loosed && draw ? (loosed.time - draw.time).toFixed(3) : '—'} s`);
    expect(spotted, 'he spots the player').toBeDefined();
    expect(told, 'she is alerted').toBeDefined();
    expect(told.time - spotted.time).toBeGreaterThanOrEqual(ARCHER_AI.outpostCallDelay - 1e-6);
    expect(told.time - spotted.time).toBeLessThanOrEqual(ARCHER_AI.outpostCallDelay + 0.05);
    expect(from).toBeGreaterThan(40);
    expect(loosed, 'she looses').toBeDefined();
    expect(loosed.time - draw!.time).toBeCloseTo(ARCHER.drawTelegraph, 6);

    // --- a shrine's quiet circle, she from the meadow if she has a line into one, else from open ground 45 m from a shrine
    const shut = quietFor(bare);
    const R = ARCHER_AI.noDraw.shrineR;
    let rest: { her: Vec3; him: Vec3; name: string } | null = null;
    const into = (h: Vec3) => {
      for (const c of L.checkpoints) {
        if (!c.shrine || distXZ(c.pos, h) > ARCHER.longBow.maxRange + R) continue;
        for (let r = R - 1; r >= 1 && !rest; r -= 2)
          for (let k = 0; k < 16 && !rest; k++) {
            const p = ground(c.pos.x + Math.sin((k * PI) / 8) * r, c.pos.z + Math.cos((k * PI) / 8) * r, c.pos.y - 2);
            const d = dist3(bowOf(h, p), chestAt(p));
            if (d > 41 && d < 58 && Math.abs(p.y - c.pos.y) < 4 && quiet(p) && !shut(p) && open(p) && lies(h, p)) rest = { her: h, him: p, name: c.name ?? `shrine ${c.id}` };
          }
        if (rest) return;
      }
    };
    into(meadow);
    for (const c of L.checkpoints) {
      if (!c.shrine) continue;
      for (let k = 0; k < 24 && !rest; k++) {
        const h = ground(c.pos.x + Math.sin((k * PI) / 12) * 45, c.pos.z + Math.cos((k * PI) / 12) * 45, c.pos.y);
        if (open(h)) into(h);
      }
    }
    expect(rest, 'a line of hers into a quiet circle').not.toBeNull();
    const q = rest as unknown as { her: Vec3; him: Vec3; name: string };
    const stand = (level: Level) => {
      const v = arena([spawn(q.her, q.him)], q.him, { level, player: 'stub' });
      let seen = 0;
      v.run(0.05);
      v.run(10, undefined, () => {
        keep(v, { [HER]: q.her }, q.him);
        v.alertAll();
        if (v.archers[0].debug().sinceSeen === 0) seen++;
      });
      return { drawn: draws(v).length, seen };
    };
    const silent = stand(L), control = stand(bare);
    console.log(`[reach60] in the quiet circle of the ${q.name}, she ${distXZ(q.her, meadow) < 1 ? 'on the meadow' : 'on open ground'} ${distXZ(q.her, q.him).toFixed(1)} m off: ${silent.drawn} draws in 10 s (seen on ${silent.seen} steps); the same ground without the shrine ${control.drawn}`);
    expect(silent.seen, 'she has him in sight').toBeGreaterThan(0);
    expect(silent.drawn).toBe(0);
    expect(control.drawn, 'without the shrine she shoots').toBeGreaterThan(0);
  });
});
