// ON FOOT FIRST (the K3 terrace, found when two unrelated walls left leg 3): a player on a DECK that lies level with the
// ground beside it — its own surface to the route search, whose only link up is the ledge on its low, far side — below a
// blade on a terrace. The blade walks down to him; it does not go past him to climb back up, nor stand at the edge throwing.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { MOVE } from '../shared/tuning';
import { PhysicsWorld } from '../../core/physics';
import { canWalk } from './steer';
import { at, flatLevel, setup, spawn } from './testkit';

const PI = Math.PI;
/** z ≥ 12: a terrace at 6.2; 2 … 11: ground at 3; south of the deck (z < −3): ground at 0. The deck: z −3 … 2, top 3.05. */
const terrace = (): Level => flatLevel([{ id: 1, box: box3(-6, -1, -3, 6, 3.05, 2), material: 'wood' } as Solid], [], (_x, z) => (z >= 12 ? 6.2 : z >= 2 ? 3 : 0));

describe('a player on a deck level with the ground beside it', () => {
  it('the blade on the terrace above comes down on foot and strikes; it is never "covering" on the way', () => {
    const w = setup([spawn(7401, at(0, 6.2, 18), PI)], at(0, 3.1, 0), terrace(), 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let down = -1, struck = -1, threw = 0;
    for (let i = 0; i < 480 && struck < 0; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      if (down < 0 && n.pos.y < 4) down = i / 60;
      if (n.debug().action === 'throwWindup') threw++;
      if (n.debug().action === 'windup') struck = i / 60;
      expect(n.debug().pursuit?.[0]?.kind, `t ${(i / 60).toFixed(2)}`).not.toBe('ledge');
    }
    expect(down).toBeGreaterThan(0);
    expect(down).toBeLessThan(3.5);
    expect(struck).toBeGreaterThan(0);
    expect(struck).toBeLessThan(6);
    expect(threw).toBe(0);
  });
  it('a player it cannot walk to is still climbed to (a 3 m block beside it: the ledge is the way)', () => {
    const w = setup([spawn(7402, at(0, 0, 10), PI)], at(0, 3.05, 0), flatLevel([{ id: 2, box: box3(-3, -1, -3, 3, 3, 3), material: 'stone' } as Solid]), 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let up = false;
    for (let i = 0; i < 600 && !up; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      up = n.pos.y > 2.8;
    }
    expect(up).toBe(true);
  });
  /** What it does until its first wind-up at him: when that is, how often it throws, its route's first link on every step. */
  const watch = (level: Level, from: { x: number; y: number; z: number }, he: { x: number; y: number; z: number }) => {
    const w = setup([spawn(7403, from, PI)], he, level, 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let struck = Infinity, threw = 0, turns = 0, last = '';
    for (let i = 0; i < 720 && struck === Infinity; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      const a = n.debug().action, k = n.debug().pursuit?.length ? 'climb' : 'foot';
      if (a === 'throwWindup') threw++;
      if (a === 'windup') struck = i / 60;
      if (a === 'none' && n.pos.y > 1 && k !== last) { if (last) turns++; last = k; }
    }
    return { struck, threw, turns };
  };
  const deck = (id: number, z0: number, z1: number, x0 = -4, x1 = 4): Solid => ({ id, box: box3(x0, -1, z0, x1, 3, z1), material: 'wood' }) as Solid;
  it('level with him but no ground between: it climbs, and does not first stand in the dip as if there were no way', () => {
    // a natural terrace level with his deck (z −3 … 3), a dip at 0 between them; the red near the terrace's edge. It strikes when
    // it does without the rule (3.1 and 3.9 s); told there is no way up, it stood in the dip first (5.0 s, both)
    for (const [edge, top, by] of [[6, 3, 3.5], [6, 4, 3.5], [7, 3.5, 4.3]] as const) {
      const l = flatLevel([{ ...deck(3, -3, 3), box: box3(-4, -1, -3, 4, top, 3) } as Solid], [], (_x, q) => (q >= edge ? top : 0));
      const dip = watch(l, at(0, top, edge + 0.6), at(0, top + 0.05, 0));
      console.log(`WINDUP dip ${edge - 3} m ${dip.struck.toFixed(2)}`);
      expect(dip.struck, `dip ${edge - 3} m, ${top} m deep`).toBeLessThan(by);
    }
    // two decks of one height
    expect(watch(flatLevel([deck(4, -3, 3), deck(5, 9, 15)]), at(0, 3.05, 12), at(0, 3.05, 0)).struck).toBeLessThan(4.5);
  });
  it('round a wall in the straight line it still goes on foot; a wall too wide to see round leaves the climb', () => {
    const base = (x0: number, x1: number): Level => flatLevel([{ id: 6, box: box3(-6, -1, -3, 6, 3.05, 2), material: 'wood' } as Solid, { id: 7, box: box3(x0, 3, 6, x1, 7, 6.6), material: 'stone' } as Solid], [], (_x, z) => (z >= 2 ? 3 : 0));
    const narrow = base(-1.2, 1.2), wide = base(-20, 20);
    expect(canWalk(new PhysicsWorld(narrow), at(0, 3, 12), at(0, 3.05, 0))).toBe(true);
    expect(canWalk(new PhysicsWorld(wide), at(0, 3, 12), at(0, 3.05, 0))).toBe(false);
    const r = watch(narrow, at(0, 3, 12), at(0, 3.1, 0));
    console.log(`WINDUP wall ${r.struck.toFixed(2)}`);
    expect(r.struck, 'sooner than by the climb (3.1 s)').toBeLessThan(2.6);
    expect(r.turns).toBe(0);
  });

  // ---------------------------------------------------------------- Sol's review of ebd19dc1
  /** A bank of `deg` from the dip (0) up to 3, its foot line turned `turn` degrees from the red's way (−Z); his deck stands beyond it. */
  const bank = (deg: number, turn: number, foot = 8.5) => {
    const g = Math.tan((deg * Math.PI) / 180), c = Math.cos((turn * Math.PI) / 180), q = Math.sin((turn * Math.PI) / 180);
    return (x: number, z: number) => (z >= 12 ? 3 : Math.max(0, Math.min(3, g * ((foot - z) * c + x * q))));
  };
  it('the look agrees with the physics on a bank at any angle: never a yes where a walking body is stopped', () => {
    let yes = 0, no = 0;
    const bad: string[] = [];
    for (const deg of [35, 44, 48, 49, 51, 53, 57, 62]) for (const turn of [0, 15, 30, 45, 60]) {
      const ph = new PhysicsWorld(flatLevel([], [], bank(deg, turn, 4))), from = at(0, 0, 9), to = at(0, 0, -9);
      to.y = ph.groundHeight(to.x, to.z, 10).y;
      if (to.y < 2.9) continue;
      const says = canWalk(ph, from, to), b = { pos: { ...from }, vel: at(0, 0, 0), radius: BODY_SIZE.ninja.radius, height: BODY_SIZE.ninja.height };
      for (let k = 0; k < 600 && b.pos.z > to.z + 0.3; k++) {
        const d = Math.hypot(to.x - b.pos.x, to.z - b.pos.z);
        Object.assign(b.vel, { x: ((to.x - b.pos.x) / d) * 5, y: -2, z: ((to.z - b.pos.z) / d) * 5 });
        ph.moveAndCollide(b, 1 / 60, { stepHeight: MOVE.stepHeight });
      }
      const walks = b.pos.y > 2.8;
      if (says && !walks) bad.push(`${deg}° turned ${turn}°: said yes, stopped at y ${b.pos.y.toFixed(2)}`);
      if (says) yes++; else no++;
      if (deg <= 48 && !says) bad.push(`${deg}° turned ${turn}°: walkable, not confirmed`);
    }
    expect(bad).toEqual([]);
    expect(yes).toBeGreaterThan(8);
    expect(no).toBeGreaterThan(8);
  });
  const flush = (): Solid => ({ id: 8, box: box3(-6, -1, -3, 6, 3.05, 2), material: 'wood' }) as Solid;
  it('a dip whose far bank is too steep, crossed at an angle (53°, 0.375 m up in 0.4 m along the line): the climb stands', () => {
    // (the way round: down into the dip, past the bank's end at |x| 10, up the ledge on the deck's low side, z −3)
    const far = bank(53, 45), l = flatLevel([flush()], [], (x, z) => (z >= 12 ? 3 : Math.abs(x) > 10 || z < -3 ? 0 : far(x, z)));
    // the route up that was found is kept, not thrown away for a walk into the dip
    const w = setup([spawn(7405, at(0, 3, 12.6), PI)], at(0, 3.1, 0), l, 0), n = w.ninjas[0];
    w.run(0.1);
    n.notice(w.ctx(), w.player.pos, 'group');
    const up: number[] = []; // (the steps on which it follows a route)
    for (let i = 0; i < 48; i++) { w.player.health.invuln = 5; w.step(emptyInput()); if (n.debug().pursuit?.length) up.push(i); }
    console.log(`SOL bank route on steps ${up[0]} … ${up.at(-1)} (${up.length} of 48)`);
    expect(up.length, 'it takes the route up it has found').toBeGreaterThan(0);
    expect(canWalk(new PhysicsWorld(l), at(0, 3, 12.6), at(0, 3.05, 0))).toBe(false);
  });
  /** A red at (0, 3, 14) with only his deck before it, on foot; `then` changes something; the first link of its route from then on. */
  const onFoot = (level: Level, then: (w: ReturnType<typeof setup>) => void, each: (w: ReturnType<typeof setup>, i: number) => void = () => {}, steps = 60, all = false) => {
    const w = setup([spawn(7404, at(0, 3, 14), PI)], at(0, 3.1, 0), level, 0), n = w.ninjas[0];
    w.run(0.1);
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 45; i++) { w.player.health.invuln = 5; w.step(emptyInput()); }
    const before = n.debug().pursuit?.[0]?.kind ?? 'foot', z = n.pos.z;
    then(w);
    let climbAt = Infinity;
    for (let i = 0; i < steps && (all || climbAt === Infinity); i++) {
      w.player.health.invuln = 5;
      each(w, i);
      w.step(emptyInput());
      const k = n.debug().pursuit?.[0]?.kind;
      if (k && k !== 'walk' && k !== 'drop') climbAt = (i + 1) / 60;
    }
    return { before, z, climbAt, role: n.debug().role, next: (n.debug().pursuit ?? []).map((q) => q.kind).join('>') };
  };
  const hall = (extra: Solid[] = []): Level => flatLevel([flush(), { id: 9, box: box3(-30, 3, 6, -1.5, 8, 6.6), material: 'stone' } as Solid, { id: 10, box: box3(1.5, 3, 6, 30, 8, 6.6), material: 'stone' } as Solid, ...extra], [], (_x, z) => (z >= 2 ? 3 : 0));
  it('a gate that shuts on its way ends the yes: it goes round to the climb at its next look', () => {
    const r = onFoot(hall(), (w) => w.sim.physics.setDynamicSolids([{ id: 11, box: box3(-1.5, 3, 6, 1.5, 8, 6.6), material: 'wood', dynamic: true } as Solid]));
    console.log(`SOL gate ${JSON.stringify(r)}`);
    expect(r.before).toBe('foot');
    expect(r.z, 'the gate shuts before it is through').toBeGreaterThan(7);
    expect(r.climbAt).toBeLessThan(0.8);
  });
  it('he steps over a seam onto a ledge no one walks to, 1.4 m on: the yes was for the other surface', () => {
    const l = flatLevel([{ id: 8, box: box3(-6, -1, -3, 0, 3.05, 2), material: 'wood' } as Solid, { id: 12, box: box3(0.9, -1, -3, 5, 3.05, 0.9), material: 'stone' } as Solid], [], (_x, z) => (z >= 2 ? 3 : 0));
    const r = onFoot(l, (w) => Object.assign(w.player.pos, { x: 1.3, y: 3.06, z: 0 }), (w) => Object.assign(w.player.pos, { x: 1.3, y: 3.06, z: 0 }));
    console.log(`SOL seam ${JSON.stringify(r)}`);
    expect(r.before).toBe('foot');
    expect(r.climbAt).toBeLessThan(0.8);
  });
  it('stuck on foot in a role that keeps no progress watch (the ring, the throw): the attempt runs out all the same', () => {
    const roles = new Set<string>();
    let pin: { x: number; y: number; z: number } | null = null;
    const r = onFoot(hall(), () => {}, (w) => {
      const n = w.ninjas[0], q = (n as unknown as { squad: { melee: Set<number>; requestMelee(id: number): boolean } }).squad;
      q.requestMelee = () => false; // (both cutting places are others')
      q.melee.delete(n.id);
      Object.assign(n.pos, (pin ??= { ...n.pos })); // (held where it stands)
      roles.add(n.debug().role);
    }, 60 * 8);
    console.log(`SOL stuck ${JSON.stringify(r)} roles ${[...roles].join(' ')}`);
    expect(r.before).toBe('foot');
    expect(roles.has('ring') || roles.has('throw')).toBe(true);
    expect(r.climbAt, '5 s from the last metre it got nearer, seen at its next look').toBeLessThan(6.3);
  });

  // ---------------------------------------------------------------- Sol's review of 9671a6bc: the clock is the attempt's own
  /** Two decks side by side, both flush with the terrace: a step over their seam (x 0) changes his surface, not the way to him. */
  const seam = (): Level => flatLevel([{ id: 8, box: box3(-6, -1, -3, 0, 3.05, 2), material: 'wood' } as Solid, { id: 12, box: box3(0, -1, -3, 6, 3.05, 2), material: 'wood' } as Solid], [], (_x, z) => (z >= 2 ? 3 : 0));
  /** The blade held where it stands, in one role, for `secs`; `each` step he does something. When it first climbs; how often it changes. */
  const held = (level: Level, role: 'ring' | 'throw', secs: number, each: (w: ReturnType<typeof setup>, i: number) => void, place?: (w: ReturnType<typeof setup>, i: number) => { x: number; y: number; z: number }) => {
    const changes: number[] = [], why: string[] = [];
    let fresh = 0;
    const modes: string[] = [], roles = new Set<string>();
    let climbAt = Infinity, pin: { x: number; y: number; z: number } | null = null;
    const r = onFoot(level, () => {}, (w, i) => {
      const n = w.ninjas[0], x = n as unknown as { squad: { melee: Set<number>; requestMelee(id: number): boolean; requestThrow(id: number): boolean }; throwCooldown: number; startThrow(): void };
      x.squad.requestMelee = () => false;
      x.squad.melee.delete(n.id);
      if (role === 'ring') x.squad.requestThrow = () => false;
      else { x.throwCooldown = 0; x.startThrow = () => {}; }
      Object.assign(n.pos, place ? place(w, i) : (pin ??= { ...n.pos }));
      const m = n.debug().pursuit?.length ? 'climb' : 'foot';
      const t = (n as unknown as { footTry: { over: unknown } | null; rejectedLinks: Map<number, number>; noRouteTo: number }), at = (i / 60).toFixed(1);
      if (climbAt < Infinity && t.footTry && !t.footTry.over) fresh++; // (a new attempt on foot after the climb was taken)
      if (m !== modes.at(-1)) { modes.push(m); changes.push(i / 60); why.push(`${at} ${m} (try ${t.footTry ? (t.footTry.over ? 'over' : 'on') : 'none'}, links given up ${t.rejectedLinks.size})`); }
      if (m === 'climb' && climbAt === Infinity) climbAt = i / 60;
      roles.add(n.debug().role);
      each(w, i);
    }, secs * 60, true);
    expect(r.before).toBe('foot');
    expect(roles.has(role), `${[...roles]}`).toBe(true);
    return { climbAt, modes, changes, fresh, why };
  };
  const step = (w: ReturnType<typeof setup>, i: number, every: number, a: number, b: number) => Object.assign(w.player.pos, { x: Math.floor(i / every) % 2 ? b : a, y: 3.06, z: 0 });
  for (const role of ['ring', 'throw'] as const) {
    it(`${role}: he steps back and forth over a seam, or solids come and go: a standing blade's attempt runs out all the same`, () => {
      for (const [what, each] of [
        ['a step over the seam every half second', (w: ReturnType<typeof setup>, i: number) => step(w, i, 30, -0.4, 0.4)],
        ['two metres to and fro', (w: ReturnType<typeof setup>, i: number) => step(w, i, 45, -1, 1)],
        ['a gate far away that opens and shuts', (w: ReturnType<typeof setup>, i: number) => { if (i % 30 === 0) w.sim.physics.setDynamicSolids(i % 60 ? [] : [{ id: 11, box: box3(40, 3, 40, 43, 8, 41), material: 'wood', dynamic: true } as Solid]); }],
      ] as const) {
        const r = held(seam(), role, 8, each);
        console.log(`SOL2 ${role}, ${what}: climbs at ${r.climbAt.toFixed(2)} s, ${r.modes.join(' > ')}`);
        expect(r.climbAt, what).toBeLessThan(6.3);
        expect(r.climbAt, `${what}: not before its time`).toBeGreaterThan(3.5);
        expect(r.modes, what).toEqual(['foot', 'climb']);
      }
    });
    it(`${role}: now on ground it can walk to, now on a ledge it cannot: it takes the climb once and stays with it`, () => {
      const l = flatLevel([{ id: 8, box: box3(-6, -1, -3, 0, 3.05, 2), material: 'wood' } as Solid, { id: 12, box: box3(0.9, -1, -3, 5, 3.05, 0.9), material: 'stone' } as Solid], [], (_x, z) => (z >= 2 ? 3 : 0));
      const r = held(l, role, 10, (w, i) => step(w, i, 40, -0.4, 1.3)); // (on the deck first)
      console.log(`SOL2 ${role}, ledge and deck: ${r.modes.join(' > ')}`);
      expect(r.modes.length, r.modes.join(' > ')).toBeLessThanOrEqual(3);
    });
  }

  // ---------------------------------------------------------------- Sol's review of 5c306c8e: only a new nearest counts
  it('a MOVING ring blade that follows a player who shuttles 4 m sideways, never nearer than 4.5 m: its attempt runs out', () => {
    let x = 0;
    const he = (i: number) => (Math.floor(i / 60) % 2 ? 2 : -2);
    const r = held(seam(), 'ring', 20, (w, i) => Object.assign(w.player.pos, { x: he(i), y: 3.06, z: 0 }), (_w, i) => {
      x += Math.sign(he(i) - x) * Math.min(Math.abs(he(i) - x), 5 / 60);
      return { x, y: 3, z: 4.5 };
    });
    console.log(`SOL3 shuttle: climbs at ${r.climbAt.toFixed(2)} s; ${r.why.join(' > ')}; steps in a new attempt ${r.fresh}`);
    expect(r.climbAt).toBeLessThan(7);
    // (held at 4.5 m it cannot walk to the climb, and gives that LINK up after a while: no route then, but no new attempt either)
    expect(r.fresh, 'no new attempt on foot').toBe(0);
  });
  it('one that does get nearer all the time, a little: 12 s at the most', () => {
    const l = flatLevel([{ id: 8, box: box3(-6, -1, -3, 0, 3.05, 2), material: 'wood' } as Solid, { id: 12, box: box3(0, -1, -3, 6, 3.05, 2), material: 'wood' } as Solid], [], (_x, z) => (z >= 2 ? 3 : 0));
    const r = held(l, 'ring', 16, (w) => Object.assign(w.player.pos, { x: -1, y: 3.06, z: 0 }), (_w, i) => ({ x: -1, y: 3, z: 13 - (i / 60) * 0.6 }));
    console.log(`SOL3 creeping: climbs at ${r.climbAt.toFixed(2)} s`);
    expect(r.climbAt).toBeGreaterThan(10);
    expect(r.climbAt).toBeLessThan(12.7);
  });
  it('he runs 7 m to and fro over the seam: once the climb stands, it stands for 5 s at least', () => {
    const r = held(seam(), 'ring', 24, (w, i) => step(w, i, 60, -3.5, 3.5));
    console.log(`SOL3 far shuttle: ${r.modes.map((m, k) => `${m} ${r.changes[k].toFixed(1)}`).join(' > ')}`);
    expect(r.climbAt).toBeLessThan(7);
    for (let k = 1; k + 1 < r.changes.length; k++) if (r.modes[k] === 'climb') expect(r.changes[k + 1] - r.changes[k]).toBeGreaterThan(4.9);
  });
});
