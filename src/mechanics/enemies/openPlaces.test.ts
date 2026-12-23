// A PLACE ROUND THE PLAYER NEEDS A CLEAR LINE FROM HIM (TACTICS.openPlaces, tactics.ts `openTo`): no ring slot and no flank point beyond a
// wall, nor straight behind a pillar or a trunk; in the open nothing changes; in the thickest woods the reds still find places.
import { describe, expect, it } from 'vitest';
import type { Level, SimContext, Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { Squad, squadFor, type NinjaActor } from './index';
import { hazardAt } from './steer';
import { ringRadius, slashReach, TACTICS } from './tactics';
import { at, flatLevel, setup, solid, spawn, type World } from './testkit';

/** What the rows read of a red's pincer: it asks `spotOnSurface` last of all, so the point that passes there is the one it takes. */
interface Pincer { spotOnSurface(ctx: SimContext, spot: Vec3, him?: Vec3 | null): boolean; pincerSpot: boolean; pincerNoSpot: number }
const pincer = (n: NinjaActor) => n as unknown as Pincer;
const onFlank = (n: NinjaActor, taken: (q: Vec3) => void): void => {
  const p = pincer(n), ask = p.spotOnSurface.bind(n);
  p.spotOnSurface = (ctx, q, him) => { const ok = ask(ctx, q, him); if (ok) taken({ ...q }); return ok; };
};
const PI = Math.PI;
const withPlaces = <T,>(open: boolean, f: () => T): T => {
  const was = TACTICS.openPlaces;
  TACTICS.openPlaces = open;
  try { return f(); } finally { TACTICS.openPlaces = was; }
};
const alertAll = (w: World): void => { w.run(0.05); for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group'); };
/** The chest-high line, asked without the switch. */
const clear = (phys: PhysicsWorld, him: Vec3, q: Vec3) => phys.lineOfSight({ x: him.x, y: him.y + 1, z: him.z }, { x: q.x, y: q.y + 1, z: q.z });
const polar = (deg: number, r: number): Vec3 => at(Math.sin((deg * Math.PI) / 180) * r, 0, Math.cos((deg * Math.PI) / 180) * r);
/** A squad of standing bodies round a player at the origin; those in `melee` attack, the others ask for a slot. */
const slotsOf = (phys: PhysicsWorld, bodies: Vec3[], melee: number[] = []) => {
  const sq = new Squad(1);
  bodies.forEach((pos, i) => sq.join({ id: i + 1, pos, alive: () => true }));
  sq.share(at(0, 0, 0), 0, 3);
  for (const id of melee) sq.requestMelee(id);
  return bodies.map((_, i) => i + 1).filter((id) => !melee.includes(id)).map((id) => ({ q: sq.ringSlot(id, 0, phys)!, holds: sq.isHolding(id) }));
};

/** The nearest to him a place of the inner ring may be moved up. */
const nearest = () => ringRadius() - TACTICS.exposureMargin - 1e-6;

/** A wall 4 m high and 1 m thick, its near face `d` m from the player at the origin. */
const wall = (d: number): Solid => solid(box3(-20, 0, d, 20, 4, d + 1));

describe('places round the player: a clear line from him', () => {
  it('beyond a wall 1.5 m from him: the ring slot of a red beside two attackers', () => {
    // (the attacker at 100 degrees keeps the ringer at 80 from every place nearer than 40 degrees, and there the ring lies beyond the wall)
    const phys = new PhysicsWorld(flatLevel([wall(1.5)])), ask = () => slotsOf(phys, [polar(100, 2.6), polar(180, 2.6), polar(80, 4)], [1, 2])[0];
    expect(withPlaces(false, ask).q.z, 'without the rule it lies beyond: the row asks something').toBeGreaterThan(2.5);
    const on = withPlaces(true, ask);
    expect(on.q.z).toBeLessThan(1.5);
    expect(on.holds, 'and it has a place').toBe(false);
    expect(Math.hypot(on.q.x, on.q.z), 'not moved up to the front of the wall, into his reach (squad.ts feasible: `this.hidden`)').toBeGreaterThanOrEqual(nearest());
  });
  it('beyond a wall, three reds after him for 10 s: no ring slot and no flank point', () => {
    // (1.5 m from the wall a flank point, 2.65 m from him, would stand IN it: only 0.6 m from it do they fit beyond)
    const run = (open: boolean, d: number) => withPlaces(open, () => {
      const w = setup([-2, 0, 2].map((x, i) => spawn(970 + i, at(x, 0, -6), 0)), at(0, 0, 0), flatLevel([wall(d)]));
      const n = { slots: 0, flanks: 0, slotsBeyond: 0, flanksBeyond: 0 };
      for (const r of w.ninjas) onFlank(r, (q) => { n.flanks++; if (q.z > d) n.flanksBeyond++; });
      alertAll(w);
      const sq = squadFor(w.sim.physics, 1);
      w.run(10, emptyInput(), () => {
        w.player.health.invuln = 5;
        for (const [id, q] of sq.slots) if (!sq.isHolding(id)) { n.slots++; if (q.z > d) n.slotsBeyond++; }
      });
      console.log(`OPEN PLACES wall ${d} m, rule ${open ? 'on' : 'off'}: ${n.slotsBeyond} of ${n.slots} slots and ${n.flanksBeyond} of ${n.flanks} flank points beyond (counted per step)`);
      return n;
    });
    const off = [1.5, 0.6].map((d) => run(false, d)), on = [1.5, 0.6].map((d) => run(true, d));
    expect(off[1].flanksBeyond, 'without the rule a flank point lies beyond: the row asks something').toBeGreaterThan(0);
    expect(Math.max(...off.map((n) => n.slotsBeyond)), 'and a slot does').toBeGreaterThan(0);
    for (const n of on) {
      expect(n.slots, 'places are given').toBeGreaterThan(0);
      expect(n.slotsBeyond).toBe(0);
      expect(n.flanksBeyond).toBe(0);
    }
  });
  it('no slot straight behind a 0.8 m pillar or a trunk 2 m from him', () => {
    const trunk: Solid = { ...solid(box3(1.7, 0, -0.3, 2.3, 1.8, 0.3), 'wood'), shape: 'cylinder', tag: 'trunk' };
    const phys = new PhysicsWorld(flatLevel([solid(box3(-0.4, 0, 1.6, 0.4, 4, 2.4)), trunk])), ask = () => slotsOf(phys, [polar(0, 5.5), polar(90, 5.5)]);
    expect(withPlaces(false, ask).map((s) => clear(phys, at(0, 0, 0), s.q)), 'without the rule both stand behind: the row asks something').toEqual([false, false]);
    const on = withPlaces(true, ask);
    console.log(`OPEN PLACES behind a pillar and a trunk: slots now ${on.map((s) => `${Math.hypot(s.q.x, s.q.z).toFixed(2)} m from him at (${s.q.x.toFixed(2)}, ${s.q.z.toFixed(2)})`).join(' and ')}`);
    expect(on.map((s) => clear(phys, at(0, 0, 0), s.q))).toEqual([true, true]);
    expect(on.map((s) => s.holds)).toEqual([false, false]);
    for (const s of on) expect(Math.hypot(s.q.x, s.q.z), 'nor in front of them, in his reach').toBeGreaterThanOrEqual(nearest());
  });
  it('an outer place hidden by a wall is not moved up onto the inner ring, behind an attacker', () => {
    // GUARDS squad.ts feasible(): the limit is measured from the ring asked for. (Straight at the wall, 5 m from him: beyond it there is room.)
    const phys = new PhysicsWorld(flatLevel([wall(5)]));
    const ask = () => {
      const sq = new Squad(1) as unknown as { share(p: Vec3, t: number, s: number): void; feasible(ph: PhysicsWorld, p: Vec3, placed: Vec3[]): Vec3 | null };
      sq.share(at(0, 0, 0), 0, 3);
      return sq.feasible(phys, at(0, 0, ringRadius() + TACTICS.outerRingStep), []);
    };
    expect(withPlaces(false, ask)!.z, 'without the rule it lies beyond').toBeGreaterThan(6);
    expect(withPlaces(true, ask)).toBeNull();
  });
  it('he stands in a small room: the reds with no place round him come up from far away and wait near it, closed or with a doorway', () => {
    // GUARDS ninja.ts: `this.comingUp`. The room is 4.2 m across, its walls 0.3 m thick and 4 m high; five reds 20 m away.
    const far = ringRadius() + TACTICS.outerRingStep + 0.5, a = 2.1, b = 2.4;
    for (const door of [0, 0.6]) {
      const south = door ? [solid(box3(-b, 0, -b, -door, 4, -a)), solid(box3(door, 0, -b, b, 4, -a))] : [solid(box3(-b, 0, -b, b, 4, -a))];
      const room = [...south, solid(box3(-b, 0, a, b, 4, b)), solid(box3(-b, 0, -a, -a, 4, a)), solid(box3(a, 0, -a, b, 4, a))];
      const w = setup([150, 165, 180, 195, 210].map((deg, i) => spawn(940 + i, polar(deg, 20), ((deg + 180) * Math.PI) / 180)), at(0, 0, 0), flatLevel(room));
      const idle = w.ninjas.map((n) => ({ n, last: { ...n.pos }, t: 0, longest: 0 }));
      let pressing = 0;
      alertAll(w);
      w.run(8, emptyInput(), () => {
        w.player.health.invuln = 5;
        for (const m of idle) {
          if (m.n.awareness() !== 'alert') m.n.notice(w.ctx(), w.player.pos, 'group'); // (they know where he is)
          m.t = distXZ(m.n.pos, w.player.pos) > far && distXZ(m.n.pos, m.last) < 0.004 ? m.t + 1 / 60 : 0;
          m.longest = Math.max(m.longest, m.t);
          m.last = { ...m.n.pos };
        }
        pressing = Math.max(pressing, squadFor(w.sim.physics, 1).melee.size);
      });
      const dist = w.ninjas.map((n) => distXZ(n.pos, w.player.pos));
      console.log(`OPEN PLACES a room ${door ? 'with a doorway' : 'closed'}: after 8 s ${dist.map((d) => d.toFixed(1)).join(', ')} m from him; longest idle farther out than ${far} m: ${Math.max(...idle.map((m) => m.longest)).toFixed(1)} s; at most ${pressing} pressing`);
      expect(Math.max(...dist), door ? 'doorway' : 'closed').toBeLessThanOrEqual(far);
      expect(Math.max(...idle.map((m) => m.longest))).toBeLessThanOrEqual(2);
      expect(pressing, 'coming up is not attacking').toBeLessThanOrEqual(2);
    }
  });
  it('his back to a thin wall, three reds for 20 s: as many cuts as without the rule, and the second attacker is not rooted', () => {
    // GUARDS ninja.ts pincerMelee(): with no flank point it strikes from its own place or comes up to the ring
    const run = (open: boolean) => withPlaces(open, () => {
      const w = setup([-3, 0, 3].map((x, i) => spawn(930 + i, at(x, 0, -14), 0)), at(0, 0, 0), flatLevel([wall(0.6)]));
      const still = w.ninjas.map((n) => ({ n, last: { ...n.pos }, wait: 0, t: 0, longest: 0 }));
      alertAll(w);
      w.run(20, emptyInput(), () => {
        w.player.health.invuln = 5;
        for (const m of still) {
          const wait = pincer(m.n).pincerNoSpot, far = distXZ(m.n.pos, w.player.pos) > ringRadius() + 0.5;
          m.t = wait > m.wait && far && distXZ(m.n.pos, m.last) < 0.004 ? m.t + 1 / 60 : 0;
          m.longest = Math.max(m.longest, m.t);
          m.wait = wait;
          m.last = { ...m.n.pos };
        }
      });
      const cuts = w.events('enemyTelegraph', (e) => e.kind === 'slash').length, rooted = Math.max(...still.map((m) => m.longest));
      console.log(`OPEN PLACES back to a wall, rule ${open ? 'on' : 'off'}: ${cuts} cuts in 20 s, the second attacker rooted far off for at most ${rooted.toFixed(2)} s`);
      return { cuts, rooted };
    });
    const off = run(false), on = run(true);
    expect(on.cuts).toBeGreaterThanOrEqual(off.cuts - 1);
    expect(on.rooted).toBeLessThan(0.3);
  });
  it('with no flank point the second attacker strikes from where it stands, but not from behind a low wall his line does not cross', () => {
    // GUARDS ninja.ts pincerMelee(): `openTo(…, this.pos)` in `here`. The lead stands at z +2.6, the second opposite; every flank point is refused.
    const cuts = (cover: boolean) => {
      const w = setup([spawn(920, at(0, 0, 2.6), PI), spawn(921, at(0, 0, -2.6), 0)], at(0, 0, 0), flatLevel(cover ? [solid(box3(-0.6, 0, -1.5, 0.6, 1.2, -1.1))] : []));
      const [lead, second] = w.ninjas;
      for (const n of w.ninjas) pincer(n).spotOnSurface = () => false;
      alertAll(w);
      let own = 0;
      const sq = squadFor(w.sim.physics, 1);
      w.run(12, emptyInput(), () => {
        w.player.health.invuln = 5;
        Object.assign(lead.pos, at(0, 0, 2.6));
        Object.assign(second.pos, at(0, 0, -2.6));
        if ([...sq.melee][0] === lead.id && second.debug().action === 'windup') own++;
      });
      return own;
    };
    expect(2.6).toBeLessThan(slashReach());
    expect(cuts(false), 'in the open it strikes from there').toBeGreaterThan(0);
    expect(cuts(true), 'behind the low wall it does not').toBe(0);
  });
  it('a gate that opens while he stands still: the places in the gateway count at once', () => {
    // GUARDS squad.ts valid(): `standMemo` is cleared when the gates change
    const phys = new PhysicsWorld(flatLevel()), leaf = solid(box3(-1.5, 0, 4, 1.5, 4, 5));
    phys.setDynamicSolids([leaf]);
    const sq = new Squad(1) as unknown as { share(p: Vec3, t: number, s: number): void; valid(ph: PhysicsWorld, q: Vec3, placed: Vec3[]): Vec3 | null };
    sq.share(at(0, 0, 0), 0, 3);
    const ask = () => sq.valid(phys, at(0, 0, 4.5), []) !== null;
    expect(ask(), 'the leaf stands there').toBe(false);
    phys.setDynamicSolids([]);
    expect(ask(), 'open').toBe(true);
    phys.setDynamicSolids([leaf]);
    expect(ask(), 'shut again').toBe(false);
  });
  it('MEASURED, no expectation: one of three reds starts beyond a long wall 4 m high', () => {
    for (const open of [false, true]) withPlaces(open, () => {
      const w = setup([spawn(910, at(-2, 0, -6), 0), spawn(911, at(2, 0, -6), 0), spawn(912, at(0, 0, 9), PI)], at(0, 0, 0), flatLevel([wall(4)]));
      const m = w.ninjas[2];
      let last = { ...m.pos }, still = 0, longest = 0, beyond = 0, pressed = 0;
      alertAll(w);
      w.run(20, emptyInput(), () => {
        w.player.health.invuln = 5;
        if (m.awareness() !== 'alert') m.notice(w.ctx(), w.player.pos, 'group');
        still = distXZ(m.pos, last) < 0.004 ? still + 1 / 60 : 0;
        longest = Math.max(longest, still);
        if (m.pos.z > 5) beyond += 1 / 60;
        if (m.pos.z > 5 && m.pos.z < 5.5) pressed += 1 / 60;
        last = { ...m.pos };
      });
      console.log(`OPEN PLACES long wall, rule ${open ? 'on' : 'off'}: 20 s, ${beyond.toFixed(1)} s beyond it, ${pressed.toFixed(1)} s of them at its face, longest stand ${longest.toFixed(1)} s, at the end at (${m.pos.x.toFixed(1)}, ${m.pos.z.toFixed(1)})`);
    });
  });
  it('in the open nothing changes: four reds, 20 s, the same places on every step and the same events', () => {
    // (a red's own dice are seeded by its id)
    const run = (open: boolean) => withPlaces(open, () => {
      const w = setup([0, 80, 170, 260].map((deg, i) => spawn(960 + i, polar(deg, 7), ((deg + 180) * Math.PI) / 180)), at(0, 0, 0), flatLevel());
      const steps: string[] = [];
      alertAll(w);
      w.run(20, emptyInput(), () => { w.player.health.invuln = 5; steps.push(JSON.stringify([w.player.pos, ...w.ninjas.map((n) => n.pos)])); });
      return { steps, events: w.log.map((e) => JSON.stringify(e)) };
    });
    const on = run(true), off = run(false);
    expect(on.steps.findIndex((s, i) => s !== off.steps[i]), 'first step that differs').toBe(-1);
    expect(on.events.findIndex((s, i) => s !== off.events[i]), 'first event that differs').toBe(-1);
    expect([on.steps.length, on.events.length]).toEqual([off.steps.length, off.events.length]);
    expect(on.events.some((s) => s.includes('"swipe"')), 'they fought').toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------------------ the thickest woods
type P2 = { x: number; z: number };
/** How many of `list` lie within `r` m of a point. */
const counter = (list: readonly P2[], r: number) => {
  const cells = new Map<string, P2[]>();
  for (const p of list) { const k = `${Math.floor(p.x / r)},${Math.floor(p.z / r)}`, c = cells.get(k); if (c) c.push(p); else cells.set(k, [p]); }
  return (x: number, z: number): number => {
    let n = 0;
    const cx = Math.floor(x / r), cz = Math.floor(z / r);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of cells.get(`${cx + i},${cz + j}`) ?? []) if (Math.hypot(p.x - x, p.z - z) <= r) n++;
    return n;
  };
};
interface Place { name: string; wood: 'bamboo' | 'autumn'; trunks: number; canes: number; pos: Vec3; reds: Vec3[] }
/**
 * The five places with the most trunks within 7 m in each wood, 15 m apart, on ground within 9 m of the road or of an enemy's post where a
 * body stands and three reds have room round it. Bamboo itself is drawn, never solid: the bamboo's trunks are the cherries among its canes
 * (six canes or more within 7 m). The autumn wood is where most of the trunks are leg 3's red maples (decor 'maple' without a tag).
 */
function thickest(L: Level): Place[] {
  const phys = new PhysicsWorld(L), mid = (s: Solid): P2 => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
  const isMaple = counter(L.decor.filter((d) => d.kind === 'maple' && !d.tag).map((d) => d.pos), 0.05), all = L.solids.filter((s) => s.tag === 'trunk').map(mid);
  const trunks = counter(all, 7), maples = counter(all.filter((t) => isMaple(t.x, t.z) > 0), 7), canes = counter(L.decor.filter((d) => d.kind === 'bamboo').map((d) => d.pos), 7);
  const stands = (x: number, y: number, z: number): Vec3 | null => {
    const p = { x, y: phys.groundHeight(x, z, y + 1.5).y, z };
    const ok = Math.abs(p.y - y) <= 2.5 && phys.terrain.normal(x, z).y > 0.8 && !hazardAt(phys, p, 0.3) && phys.isFree(bodyBox({ pos: { ...p, y: p.y + 0.1 }, radius: 0.4, height: 1.6 }));
    return ok ? p : null;
  };
  const cands: Omit<Place, 'reds'>[] = [];
  const add = (name: string, x: number, y: number, z: number): void => {
    const n = trunks(x, z), c = canes(x, z), wood = maples(x, z) * 2 > n ? 'autumn' : c >= 6 ? 'bamboo' : null;
    if (n > 0 && wood) cands.push({ name, wood, trunks: n, canes: c, pos: { x, y, z } });
  };
  for (const p of L.paths ?? []) for (let i = 1; i < p.points.length; i++) {
    const a = p.points[i - 1], b = p.points[i], len = distXZ(a, b), n = Math.max(1, Math.ceil(len / 3));
    if (len < 1e-6) continue;
    for (let k = 0; k <= n; k++) for (const o of [0, 3, -3, 6, -6, 9, -9])
      add(`leg ${p.leg ?? '?'} ${p.id}`, a.x + ((b.x - a.x) * k) / n - ((b.z - a.z) / len) * o, a.y + ((b.y - a.y) * k) / n, a.z + ((b.z - a.z) * k) / n + ((b.x - a.x) / len) * o);
  }
  for (const e of L.spawns.enemies) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) add(`leg ${e.leg ?? '?'} group ${e.groupId}`, e.pos.x + i * 3, e.pos.y, e.pos.z + j * 3);
  cands.sort((a, b) => b.trunks - a.trunks || b.canes - a.canes);
  const out: Place[] = [];
  for (const wood of ['bamboo', 'autumn'] as const) {
    const mine: Place[] = [];
    for (const c of cands) {
      if (mine.length === 5) break;
      if (c.wood !== wood || mine.some((m) => distXZ(m.pos, c.pos) < 15)) continue;
      const pos = stands(c.pos.x, c.pos.y, c.pos.z), reds: Vec3[] = [];
      if (!pos) continue;
      for (const r of [5, 6, 4, 7]) for (let k = 0; k < 12 && reds.length < 3; k++) {
        const a = (((k * 5) % 12) * Math.PI) / 6, q = stands(pos.x + Math.sin(a) * r, pos.y, pos.z + Math.cos(a) * r);
        if (q && reds.every((o) => distXZ(o, q) >= 4)) reds.push(q);
      }
      if (reds.length === 3) mine.push({ ...c, pos, reds });
    }
    console.log(`WOODS ${wood}: ${cands.filter((c) => c.wood === wood).length} points with a trunk within 7 m, ${mine.length} places chosen; ${all.length} trunks on the journey`);
    out.push(...mine);
  }
  return out;
}

const ATTACKS: readonly string[] = ['windup', 'strike', 'recover', 'throwWindup', 'throwRelease'];
describe('places round the player in the thickest woods', () => {
  it('three reds after a player who stands still for 15 s: a place or an attack on 95 % of the steps, none idle over 3 s', { timeout: 120_000 }, () => {
    const L = buildJourney(1), places = thickest(L), bad: string[] = [];
    for (const p of places) {
      // (only the solids near the fight, so each world and its climbing routes are built quickly; the ground and the zones are the journey's)
      const near: Level = { ...L, solids: L.solids.filter((s) => s.box.max.x > p.pos.x - 45 && s.box.min.x < p.pos.x + 45 && s.box.max.z > p.pos.z - 45 && s.box.min.z < p.pos.z + 45) };
      const w = setup(p.reds.map((q, i) => spawn(980 + i, q, Math.atan2(p.pos.x - q.x, p.pos.z - q.z))), p.pos, near);
      const sq = squadFor(w.sim.physics, 1), squad = w.ninjas.map((n) => ({ n, last: { ...n.pos }, noSpot: 0, none: 0, idle: 0, longest: 0 }));
      let steps = 0, placeless = 0, lost = 0;
      alertAll(w);
      w.run(15, emptyInput(), () => {
        w.player.health.invuln = 5;
        steps++;
        for (const m of squad) {
          if (!m.n.alive()) continue;
          if (m.n.awareness() !== 'alert') { lost++; m.n.notice(w.ctx(), w.player.pos, 'group'); } // (they stay alerted)
          const d = m.n.debug(), q = pincer(m.n), attacks = ATTACKS.includes(d.action), rings = d.role === 'ring' && sq.ringers.has(m.n.id), holds = rings && sq.isHolding(m.n.id);
          // the search found none: a ringer holding its footing, or the second attacker with no flank point this step
          if (!attacks && (holds || q.pincerNoSpot > m.noSpot)) { m.none++; placeless++; }
          const place = (rings && !holds) || q.pincerSpot || d.role === 'throw';
          m.idle = !attacks && !place && distXZ(m.n.pos, m.last) < 0.004 ? m.idle + 1 : 0;
          m.longest = Math.max(m.longest, m.idle);
          m.last = { ...m.n.pos };
          m.noSpot = q.pincerNoSpot;
        }
      });
      const name = `${p.wood}, ${p.name} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`, share = squad.map((m) => 1 - m.none / steps), idle = squad.map((m) => m.longest / 60);
      console.log(`WOODS ${name}: ${p.trunks} trunks and ${p.canes} canes within 7 m; no legal place on ${placeless} of ${steps * squad.length} member steps; a place or an attack ${share.map((s) => (s * 100).toFixed(1)).join(' / ')} %; longest idle ${idle.map((s) => s.toFixed(2)).join(' / ')} s; not alert on ${lost}; cuts begun ${w.events('swipe').length}, throws ${w.events('throw').length}`);
      if (Math.min(...share) < 0.95 || Math.max(...idle) > 3) bad.push(name);
    }
    expect(places.map((p) => p.wood), 'five places in each wood').toEqual([...Array<string>(5).fill('bamboo'), ...Array<string>(5).fill('autumn')]);
    expect(bad).toEqual([]);
  });
});
