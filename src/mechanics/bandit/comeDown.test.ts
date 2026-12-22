/**
 * COMING DOWN (the user: "when on a ledge, it looks like barbarians cant come back down"). A bandit's steerer jumps it
 * onto anything up to JUMP_CLEARANCE (≈ 1.82 m); its footing rule refused every drop over 1.5 m, and a player right below
 * the block counted as in reach (a horizontal distance only) — so a block between the two heights took it up and kept it
 * there, the player in plain view at its foot. The rule now (bandit.ts trackLedge): once it has STOOD more than a swing's
 * height above the player it is after for half a second, it may step off a solid by any drop it could jump back up, and
 * take a deeper one (≤ 6 m, the blades' limit) with him within 12 m. Until then, and for hazards, pits he stands across,
 * pushes, patrols, searching and going home, everything is as before.
 */
import { describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { isBandit, type BanditActor } from './bandit';
import { at, flatLevel, setupReal, solid, spawn, zone } from './testkit';

type Held = Actor & { vel?: Vec3; health: { hp: number; max: number; invuln: number } };
/** The player held at a spot (alive, untouched), as he stands in the user's picture. */
function holdAt(p: Held, q: Vec3): void {
  Object.assign(p.pos, q);
  if (p.vel) Object.assign(p.vel, { x: 0, y: 0, z: 0 });
  p.health.hp = p.health.max;
  p.health.invuln = 5;
}
/** Three bandits chase him up onto a 4 × 4 m block `h` m high by themselves; he stands at `foot`: when each is down. */
function upAndDown(h: number, foot: Vec3, secs: number, extra: Parameters<typeof flatLevel>[1] = []) {
  const block = solid(box3(-2, -1, -2, 2, h, 2));
  const w = setupReal([0, 1, 2].map((i) => spawn(900 + i, at(-1.2 + i * 1.2, 0, 6), Math.PI)), at(0, h + 0.01, 0), flatLevel([block], extra), 0, { check: false, autoRespawn: false });
  const p = w.player as unknown as Held;
  const bs = w.bandits();
  w.step();
  for (const b of bs) b.notice(w.ctx(), { ...p.pos }, 'group');
  for (let i = 0; i < 12 * 60; i++) {
    holdAt(p, at(0, h + 0.01, 0));
    w.step();
  }
  const up = bs.filter((b) => b.pos.y > h - 0.1).length;
  const down = new Map<number, number>();
  for (let i = 0; i < secs * 60; i++) {
    holdAt(p, foot);
    w.step();
    for (const b of bs) if (b.pos.y < 0.3 && !down.has(b.id)) down.set(b.id, (i + 1) * FIXED_DT);
  }
  return { up, down: [...down.values()], bs };
}

describe('COMING DOWN: a bandit that got up comes back down after him', () => {
  for (const h of [1.2, 1.6, 1.8])
    for (const [name, foot] of [['at its foot', at(0, 0.01, 2.6)], ['5 m from its middle', at(0, 0.01, 5)]] as const)
      it(`a ${h} m block, the player ${name}: all three climbed it by themselves, and all three come down`, () => {
        const r = upAndDown(h, foot, 10);
        console.log(`[come down] ${h} m, player ${name}: up ${r.up}/3, down ${r.down.length}/3 at ${r.down.map((t) => t.toFixed(1)).join(', ')} s`);
        expect(r.up).toBe(3);
        expect(r.down).toHaveLength(3);
      });

  it("rock #36 on the real journey (1.8 m, the taller round rock #35 beside it: the user's picture): he stands on the tall one, three bandits gather on the block below him, he drops off, they come down", { timeout: 300_000 }, () => {
    const L = (A.buildJourney as (s: number) => Level)(1);
    const sim = new Sim(L, { activation: true });
    const p = components.createPlayer(sim, L) as unknown as Held;
    components.spawnEnemies(sim, L);
    const rock = L.solids.find((s) => s.id === 36)!;
    const top = rock.box.max.y;
    const c = { x: (rock.box.min.x + rock.box.max.x) / 2, y: top, z: (rock.box.min.z + rock.box.max.z) / 2 };
    const bs = [109, 110, 111].map((id) => sim.actors.find((a) => a.id === id)) as BanditActor[];
    expect(bs.every(isBandit)).toBe(true);
    // the ground beside it, on the side away from the tall rock
    const tall = L.solids.find((s) => s.id === 35)!;
    const away = Math.atan2(c.x - (tall.box.min.x + tall.box.max.x) / 2, c.z - (tall.box.min.z + tall.box.max.z) / 2);
    const g = (r: number, off = 0): Vec3 => {
      const x = c.x + Math.sin(away + off) * r;
      const z = c.z + Math.cos(away + off) * r;
      return { x, y: sim.physics.groundHeight(x, z, top + 0.3).y + 0.01, z };
    };
    const step = (q: Vec3) => {
      holdAt(p, q);
      sim.step(emptyInput(), FIXED_DT);
    };
    step(g(4));
    bs.forEach((b, i) => {
      b.springGroup(sim.context(emptyInput(), FIXED_DT));
      Object.assign(b.pos, g(4, (i - 1) * 0.5));
    });
    const ups = new Set<number>();
    const perch = { x: (tall.box.min.x + tall.box.max.x) / 2, y: tall.box.max.y + 0.01, z: (tall.box.min.z + tall.box.max.z) / 2 };
    for (let i = 0; i < 25 * 60; i++) {
      step(perch);
      for (const b of bs) {
        if (i % 60 === 0) b.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
        if (b.pos.y > top - 0.15 && distXZ(b.pos, c) < 1.4) ups.add(b.id);
      }
    }
    const on = bs.filter((b) => b.pos.y > top - 0.15);
    const foot = g(2.2);
    const down = new Map<number, number>();
    for (let i = 0; i < 15 * 60; i++) {
      step(foot);
      for (const b of on) if (b.pos.y < top - 1 && !down.has(b.id)) down.set(b.id, (i + 1) * FIXED_DT);
    }
    console.log(`[come down] rock #36 top ${top.toFixed(2)} at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}): got up ${ups.size}/3, on top when he drops off ${on.length}, down ${down.size} at ${[...down.values()].map((t) => t.toFixed(1)).join(', ')} s; end y ${bs.map((b) => b.pos.y.toFixed(2)).join(' ')}`);
    expect(on.length).toBeGreaterThan(0);
    expect(down.size).toBe(on.length);
  });

  it('a 4 m wall-top (he led it there by a stair): the player on the ground below — it comes down', () => {
    const w = setupReal([spawn(900, at(0, 4.01, 0), 0)], at(0, 0.01, 6), flatLevel([solid(box3(-6, -1, -1, 6, 4, 1))]), 0, { check: false, autoRespawn: false });
    const b = w.bandits()[0];
    w.step();
    expect(b.pos.y).toBeGreaterThan(3.9);
    b.notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 8 * 60 && b.pos.y > 0.3; i++) {
      holdAt(w.player as unknown as Held, at(0, 0.01, 6));
      w.step();
    }
    expect(b.pos.y).toBeLessThan(0.3);
  });
});

describe('COMING DOWN: the review of 1a23aaaa', () => {
  const alone = (h: number, solidBox: ReturnType<typeof box3>, from: Vec3, player: Vec3) => {
    const w = setupReal([spawn(900, from, 0)], player, flatLevel([solid(solidBox)]), 0, { check: false, autoRespawn: false });
    const b = w.bandits()[0];
    w.step();
    expect(b.pos.y).toBeGreaterThan(h - 0.1);
    return { w, b, p: w.player as unknown as Held };
  };

  for (const [name, away] of [['60 m off on the ground', at(0, 0.01, 66)], ['behind it, on the ground', at(0, 0.01, -40)]] as const)
    it(`on a 4 m wall-top, the place it last knew of him on the ground below, he himself ${name}: it does not take a drop it cannot climb back`, () => {
      const { w, b, p } = alone(4, box3(-6, -1, -1, 6, 4, 1), at(0, 4.01, 0), at(0, 0.01, 6));
      b.notice(w.ctx(), { ...w.player.pos }, 'group');
      let low = Infinity;
      for (let i = 0; i < 12 * 60; i++) {
        holdAt(p, away);
        w.step();
        low = Math.min(low, b.pos.y);
      }
      console.log(`[come down] last known spot below, he is ${name}: lowest feet ${low.toFixed(2)} m, ${b.awareness()}`);
      expect(low).toBeGreaterThan(3.9);
    });

  for (const [name, foot] of [['under its middle', at(0, 0.01, 0)], ['under it, 1 m in from its edge', at(0, 0.01, 4)]] as const)
    it(`on a 10 × 10 m deck 2.6 m up, the player ${name}: it finds an edge and comes down`, () => {
      const { w, b, p } = alone(2.6, box3(-5, 2.4, -5, 5, 2.6, 5), at(1, 2.61, 1), foot);
      let t = Infinity;
      for (let i = 0; i < 15 * 60 && t === Infinity; i++) {
        if (i % 30 === 0) b.relay(w.ctx(), { ...p.pos }, w.sim.time); // (its mates below keep telling it where he is)
        holdAt(p, foot);
        w.step();
        if (b.pos.y < 0.3) t = (i + 1) * FIXED_DT;
      }
      console.log(`[come down] deck 2.6 m, he is ${name}: down at ${t.toFixed(1)} s`);
      expect(t).toBeLessThan(10);
    });

  it('a 4 m wall-top, the player right at its foot (its edge hides him): it comes down', () => {
    const { w, b, p } = alone(4, box3(-6, -1, -1, 6, 4, 1), at(0, 4.01, 0), at(0, 0.01, 6));
    b.notice(w.ctx(), { ...w.player.pos }, 'group');
    let t = Infinity;
    for (let i = 0; i < 12 * 60 && t === Infinity; i++) {
      holdAt(p, at(0, 0.01, i < 60 ? 6 : 1.8));
      if (i >= 60 && i % 30 === 0) b.relay(w.ctx(), { ...p.pos }, w.sim.time);
      w.step();
      if (b.pos.y < 0.3) t = (i + 1) * FIXED_DT;
    }
    expect(t).toBeLessThan(10);
  });
});

describe('COMING DOWN: the review of 5dd59506', () => {
  type Peek = { grounded: boolean; ledged: boolean; ledgeT: number; detour: Vec3 | null; vel: Vec3; landingBeside(...a: unknown[]): Vec3 | null };
  const stage = (box: ReturnType<typeof box3>, from: Vec3, him: Vec3) => {
    const w = setupReal([spawn(900, from, 0)], him, flatLevel([solid(box)]), 0, { check: false, autoRespawn: false });
    const b = w.bandits()[0];
    const peek = b as unknown as Peek;
    const step = () => {
      b.relay(w.ctx(), { ...w.player.pos }, w.sim.time);
      holdAt(w.player as unknown as Held, him);
      w.step();
    };
    return { w, b, peek, step };
  };
  /** The longest it stood still with its middle past the edge (z > edge), still held up by the lip; when it was down. */
  const lip = (s: ReturnType<typeof stage>, edge: number) => {
    let run = 0, longest = 0, down = Infinity;
    for (let i = 0; i < 6 * 60 && down === Infinity; i++) {
      s.step();
      if (s.b.pos.y < 0.3) down = (i + 1) * FIXED_DT;
      const held = s.peek.grounded && s.b.pos.y > 1 && s.b.pos.z > edge && Math.hypot(s.peek.vel.x, s.peek.vel.z) < 0.1;
      run = held ? run + FIXED_DT : 0;
      longest = Math.max(longest, run);
    }
    return { longest, down };
  };
  for (const past of [0.37, 0.38, 0.39, 0.4]) {
    it(`a landing ${past} m past a square edge, walked straight to: it never stops on the lip`, () => {
      // the nearest spot beside him lies 1.4 m from him, straight toward it
      const s = stage(box3(-2, -1, -2, 2, 1.6, 2), at(0, 1.61, 1), at(0, 0.01, 2 + past + 1.4));
      const own = s.peek.landingBeside.bind(s.b);
      let first: Vec3 | null = null;
      s.peek.landingBeside = (...a) => {
        const q = own(...a);
        first ??= q;
        return q;
      };
      const r = lip(s, 2);
      console.log(`[come down] landing ${past} m past, direct: spot ${((first as Vec3 | null)?.z ?? NaN) - 2} past; longest on the lip ${r.longest.toFixed(2)} s, down at ${r.down.toFixed(2)} s`);
      expect((first as Vec3 | null)!.z - 2).toBeCloseTo(past, 2);
      expect(r.longest).toBeLessThan(0.1);
      expect(r.down).toBeLessThan(3);
    });
    it(`a landing ${past} m past a square edge, by the detour (he stands under the deck): it never stops on the lip`, () => {
      const z = 5 - (2.5 - past); // (it looks for the edge in 0.5 m steps from where it stands)
      const s = stage(box3(-5, 2.4, -5, 5, 2.6, 5), at(0, 2.61, z), at(0.2, 0.01, z));
      let first: Vec3 | null = null;
      const step = s.step;
      s.step = () => {
        step();
        if (!first && s.peek.detour) first = { ...s.peek.detour };
      };
      const r = lip(s, 5);
      console.log(`[come down] landing ${past} m past, detour: spot ${((first as Vec3 | null)?.z ?? NaN) - 5} past; longest on the lip ${r.longest.toFixed(2)} s, down at ${r.down.toFixed(2)} s`);
      expect((first as Vec3 | null)!.z - 5).toBeCloseTo(past, 2);
      expect(r.longest).toBeLessThan(0.1);
      expect(r.down).toBeLessThan(4);
    });
  }

  it('0.3 s on one perch, a hop, then the next: the half second starts again; a full one on the second perch counts', () => {
    const w = setupReal([spawn(900, at(-0.4, 1.61, 0), 0)], at(0, 0.01, 1.4), flatLevel([solid(box3(-2, -1, -0.6, 0, 1.6, 0.6)), solid(box3(0, -1, -0.6, 2, 1.6, 0.6))]), 0, { check: false, autoRespawn: false });
    const b = w.bandits()[0];
    const peek = b as unknown as Peek;
    const step = () => {
      b.relay(w.ctx(), { ...w.player.pos }, w.sim.time);
      holdAt(w.player as unknown as Held, at(0, 0.01, 1.4));
      w.step();
    };
    for (let i = 0; i < 120 && peek.ledgeT < 0.3 - 1e-6; i++) step();
    expect(peek.ledgeT).toBeCloseTo(0.3, 2);
    expect(peek.ledged).toBe(false);
    peek.vel.y = 6;
    let air = 0;
    do {
      peek.vel.x = 2.5;
      step();
      if (!peek.grounded) air++;
    } while (!peek.grounded && air < 60);
    peek.vel.x = 0;
    expect(air, 'it hopped').toBeGreaterThan(8);
    expect(b.pos.x, 'onto the next perch').toBeGreaterThan(0);
    expect(b.pos.y).toBeGreaterThan(1.5);
    let t = 0;
    while (!peek.ledged && t < 2) {
      step();
      t += FIXED_DT;
    }
    console.log(`[come down] hop: on a ledge ${t.toFixed(2)} s after landing on the second perch`);
    expect(t).toBeGreaterThan(0.4);
    expect(t).toBeLessThan(0.6);
  });
});

describe('COMING DOWN: an ordinary fight is not a ledge', () => {
  it('a bandit in the air (jumping a crate toward him) is never taken for one on a ledge: its way and its drop limit are the ordinary ones', () => {
    const w = setupReal([spawn(900, at(0, 0, 5), Math.PI)], at(0, 0.01, 0), flatLevel([solid(box3(-6, 0, 2, 6, 1.1, 2.8))]), 0, { check: false, autoRespawn: false });
    const b = w.bandits()[0];
    w.step();
    b.notice(w.ctx(), { ...w.player.pos }, 'group');
    const peek = b as unknown as { grounded: boolean; ledged: boolean; dropLimit: number; landingBeside(...a: unknown[]): unknown };
    const own = peek.landingBeside.bind(b);
    let inAir = 0;
    let high = 0;
    peek.landingBeside = (...a) => {
      if (!peek.grounded) inAir++;
      return own(...a);
    };
    for (let i = 0; i < 4 * 60; i++) {
      holdAt(w.player as unknown as Held, at(0, 0.01, 0));
      w.step();
      if (!peek.grounded && b.pos.y > 1) high = Math.max(high, b.pos.y);
      expect(peek.dropLimit).toBe(1.5);
      expect(peek.ledged).toBe(false);
    }
    expect(high, 'it did jump').toBeGreaterThan(1.2);
    expect(inAir).toBe(0);
  });
});

describe('COMING DOWN: what it still refuses', () => {
  const chase = (lvl: ReturnType<typeof flatLevel>, from: Vec3, player: Vec3, secs = 8) => {
    const w = setupReal([spawn(900, from, 0)], player, lvl, 0, { check: false, autoRespawn: false });
    const b = w.bandits()[0];
    w.step();
    b.notice(w.ctx(), { ...w.player.pos }, 'group');
    let low = Infinity;
    for (let i = 0; i < secs * 60; i++) {
      holdAt(w.player as unknown as Held, player);
      w.step();
      low = Math.min(low, b.pos.y);
    }
    return { b, low };
  };

  it('deep water or a kill volume all round the block: it stays up, alive', () => {
    for (const kind of ['deepWater', 'killVolume'] as const) {
      const lvl = flatLevel([solid(box3(-2, -1, -2, 2, 1.7, 2))], [zone(kind, box3(-9, -3, -9, 9, 0.3, 9))]);
      const r = chase(lvl, at(0, 1.71, 0), at(0, 0.01, 12));
      expect(r.low, kind).toBeGreaterThan(1.5);
      expect(r.b.alive()).toBe(true);
    }
  });

  it('a gorge deeper than 6 m, the player at its bottom: it stays on the rim', () => {
    const r = chase(flatLevel([], [], (_x, z) => (z > 4 ? -9 : 0)), at(0, 0, 0), at(0, -8.99, 10));
    expect(r.low).toBeGreaterThan(-0.3);
  });

  it('a 2.5 m pit with the player across it on its own level: it does not walk in', () => {
    const r = chase(flatLevel([], [], (_x, z) => (z > 4 && z < 9 ? -2.5 : 0)), at(0, 0, 0), at(0, 0.01, 12));
    expect(r.low).toBeGreaterThan(-0.3);
  });

  it('a mate or a blow never pushes it off a 1.7 m block; a patroller on a 1.7 m wall never steps off it', () => {
    const w = setupReal([spawn(900, at(0, 1.71, 1.2), 0)], at(0, 1.71, 0), flatLevel([solid(box3(-2, -1, -2, 2, 1.7, 2))]), 0, { check: false, autoRespawn: false });
    const b = w.bandits()[0];
    w.step();
    b.receiveHit({ attackerId: w.player.id, damage: 1, kind: 'swipe', pos: { ...b.pos }, knockback: at(0, 0, 14), heavy: true } as never, w.ctx());
    for (let i = 0; i < 20; i++) {
      holdAt(w.player as unknown as Held, at(0, 1.71, 0));
      w.step();
      expect(b.pos.y).toBeGreaterThan(1.6);
    }
    const pts = [at(-1.5, 1.71, 0), at(1.5, 1.71, 0), at(1.5, 0, 5)];
    const q = setupReal([spawn(901, pts[0], 0, { patrol: pts } as never)], at(50, 0, 50), flatLevel([solid(box3(-2, -1, -2, 2, 1.7, 2))]), 0, { check: false });
    let low = Infinity;
    for (let i = 0; i < 30 * 60; i++) {
      q.step();
      low = Math.min(low, q.bandits()[0].pos.y);
    }
    expect(low).toBeGreaterThan(1.6);
  });
});
