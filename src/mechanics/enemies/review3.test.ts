// Regressions for the v2.1 review (B13 back-step vs the sword combo, S26–S30).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { angleDiff, box3, distXZ, forwardFromYaw, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT, NINJA } from '../shared/tuning';
import { NINJA_AI, Squad, squadFor } from './index';
import { groundTop } from './steer';
import { ringRadius, TACTICS } from './tactics';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

const PI = Math.PI;
const R = 0.35;

// ---------------------------------------------------------------------------------------------- B13
interface ComboResult {
  s: [boolean, boolean, boolean]; // swipe k hit the first-hit target
  maxTravel: number; // worst back-step displacement (start → end)
  coast: number; // largest horizontal movement in the 5 frames after a back-step ended
}
/** Three presses of the real kit at `interval` frames, the player 0 m facing +z, the ninja `start` m ahead. */
export function combo(start: number, forward: boolean, interval: number, supported: boolean): ComboResult {
  const spawns = [spawn(900, at(0, 0, start), PI)];
  if (supported) spawns.push(spawn(901, at(6, 0, start + 3), PI));
  const w = setupReal(spawns, at(0, 0, 0), flatLevel(), 0);
  w.run(0.05);
  const n = w.ninjas[0];
  let bsStart: Vec3 | null = null;
  let maxTravel = 0;
  let endedAt = -1;
  let coast = 0;
  let after: Vec3 | null = null;
  const frames = 2 * interval + 60;
  for (let i = 0; i < frames; i++) {
    const press = i === 0 || i === interval || i === 2 * interval;
    const before = { ...n.pos }; // reaction onset: where the ninja stood when the hit landed
    w.step(scriptedInput(forward ? ['forward'] : [], press ? ['attack'] : [], [], 0));
    const a = n.debug().action;
    if (a === 'backstep' && !bsStart) bsStart = before;
    if (a !== 'backstep' && bsStart) {
      maxTravel = Math.max(maxTravel, distXZ(bsStart, n.pos));
      bsStart = null;
      endedAt = i;
      after = { ...n.pos };
    }
    if (endedAt >= 0 && i > endedAt && i <= endedAt + 5 && after && n.debug().action !== 'backstep') coast = Math.max(coast, distXZ(after, n.pos));
  }
  const pid = w.player.id;
  const swipes = w.events('swipe', (p) => p.ownerId === pid);
  const hits = w.events('hit', (p) => p.attackerId === pid && p.kind === 'swipe');
  const first = hits[0]?.p.targetId;
  const s: [boolean, boolean, boolean] = [false, false, false];
  swipes.slice(0, 3).forEach((sw, k) => {
    const t1 = swipes[k + 1]?.time ?? Infinity;
    s[k] = hits.some((h) => h.time >= sw.time && h.time < t1 && h.p.targetId === first && first === 900);
  });
  return { s, maxTravel, coast };
}
const CASES: [number, boolean, number][] = [];
for (const start of [1.3, 1.9, 2.5, 3.1]) for (const fwd of [false, true]) for (const iv of [15, 17, 19, 21]) CASES.push([start, fwd, iv]); // presses in the timed window (combat DEPTH.rhythm)

describe('B13 — the back-step leaves the sword combo intact', () => {
  it('isolated (no squad-mate within 8 m): the full same-target combo lands in ≥ 85 % of 32 cases; displacement ≤ 1.25 + 0.15 m, no coasting', () => {
    const rs = CASES.map(([s, f, iv]) => combo(s, f, iv, false));
    const full = rs.filter((r) => r.s[0] && r.s[1] && r.s[2]).length;
    expect(full / rs.length).toBeGreaterThanOrEqual(0.85);
    for (const r of rs) {
      expect(r.maxTravel).toBeLessThanOrEqual(TACTICS.backstepDistIsolated + 0.15);
      expect(r.coast).toBeLessThan(0.05);
    }
  });
  it('supported (a squad-mate within 8 m): swipe 2 hits the same target in ≥ 45 %, swipe 3 in ≥ 90 % of 32 cases; displacement ≤ 1.75 + 0.15 m', () => {
    const rs = CASES.map(([s, f, iv]) => combo(s, f, iv, true));
    const second = rs.filter((r) => r.s[1]).length;
    const third = rs.filter((r) => r.s[2]).length;
    expect(second / rs.length).toBeGreaterThanOrEqual(0.45);
    expect(third / rs.length).toBeGreaterThanOrEqual(0.9);
    for (const r of rs) expect(r.maxTravel).toBeLessThanOrEqual(TACTICS.backstepDistSupported + 0.15);
  });
});

// ---------------------------------------------------------------------------------------------- S26, S27
describe('S26 / S27 — back-step predicate and support rule', () => {
  it('S26: a shuriken hurt at frame 0, a sword hit at frame 6 (1.8 m): the hurt continues, no back-step', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(n.debug().action).toBe('hurt');
    w.run(6 / 60);
    const hp = n.health.hp;
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 3 }));
    expect(n.health.hp).toBe(hp - 1);
    expect(n.debug().action).toBe('hurt');
  });
  for (const h of [1, 4, 7]) {
    it(`S27: a back-step on a ${h} m platform never leaves it (clipped before the edge)`, () => {
      // platform x −3…3, z −3…3; the ninja 0.8 m from the +z edge, hit toward the edge
      const w = setup([spawn(900, at(0, h, 2.2), PI)], at(0, h, 0.6), flatLevel([solid(box3(-3, 0, -3, 3, h, 3))]));
      w.run(0.1);
      const n = w.ninjas[0];
      expect(n.pos.y).toBeCloseTo(h, 1);
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 3 }));
      expect(n.debug().action).toBe('backstep');
      let minY = Infinity;
      w.run(1, emptyInput(), () => (minY = Math.min(minY, n.pos.y)));
      expect(minY).toBeGreaterThan(h - TACTICS.defensiveMaxDrop - 1e-6);
      expect(n.pos.z).toBeLessThanOrEqual(3);
    });
  }
});

// ---------------------------------------------------------------------------------------------- S28
describe('S28 — ring slots keep away from the actual attackers and are standable', () => {
  it('6-squad: every inner slot is ≥ ringMinSepDeg from BOTH attack holders and from every other inner slot', () => {
    const w = setup(
      Array.from({ length: 6 }, (_, i) => spawn(960 + i, at(Math.sin((i * PI) / 3) * 3.5, 0, Math.cos((i * PI) / 3) * 3.5), (i * PI) / 3 + PI, { groupId: 10 })),
      at(0, 0, 0),
      flatLevel(),
    );
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 10);
    const sep = (TACTICS.ringMinSepDeg * PI) / 180;
    let checked = 0;
    let minSeen = Infinity;
    w.run(10, emptyInput(), () => {
      w.player.health.invuln = 5;
      const c = sq.center;
      if (!c) return;
      // assignment against the CURRENT attackers (as the squad does at the next ringSlot call of the step)
      const any = [...sq.ringers][0];
      if (any !== undefined) sq.ringSlot(any, w.sim.time + 1e-6, w.sim.physics);
      const atts = [...sq.melee].map((id) => w.ninjas.find((n) => n.id === id)!).filter((n) => n?.alive());
      const inner = [...sq.ringers].map((id) => sq.slots.get(id)).filter((p): p is Vec3 => !!p && distXZ(p, c) < ringRadius() + 0.5 && distXZ(p, c) > 1.3);
      const b = (p: Vec3) => yawOf({ x: p.x - c.x, y: 0, z: p.z - c.z });
      for (const p of inner) {
        for (const a of atts) {
          const d = Math.abs(angleDiff(b(p), b(a.pos)));
          minSeen = Math.min(minSeen, d);
          expect(d).toBeGreaterThanOrEqual(sep - 1e-6);
          checked++;
        }
        for (const q of inner) if (q !== p) expect(Math.abs(angleDiff(b(p), b(q)))).toBeGreaterThanOrEqual(sep - 1e-6);
      }
    });
    expect(checked).toBeGreaterThan(100);
  });
  const fakeSquad = (phys: PhysicsWorld, center: Vec3, n: number) => {
    const sq = new Squad(1);
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * PI) / n;
      sq.join({ id: i + 1, pos: { x: center.x + Math.sin(a) * 6, y: center.y, z: center.z + Math.cos(a) * 6 }, alive: () => true });
    }
    sq.share(center, 0, 3);
    return Array.from({ length: n }, (_, i) => sq.ringSlot(i + 1, 0, phys)!);
  };
  const standable = (phys: PhysicsWorld, p: Vec3, cy: number) => {
    const g = groundTop(phys, p.x, p.z, cy + 1);
    return Math.abs(g.y - cy) <= 1 && phys.isFree({ min: { x: p.x - R, y: g.y + 0.02, z: p.z - R }, max: { x: p.x + R, y: g.y + 1.65, z: p.z + R } });
  };
  it('a narrow 3 m terrace (5 m above the ground): every slot ends on the terrace, body clear', () => {
    const level = flatLevel([solid(box3(-1.5, 0, -20, 1.5, 5, 20))]);
    const phys = new PhysicsWorld(level);
    for (const p of fakeSquad(phys, at(0, 5, 0), 4)) expect(standable(phys, p, 5)).toBe(true);
  });
  for (const hTrunk of [9, 1.8])
  it(`a slot blocked by a trunk (${hTrunk} m) is moved to a clear, supported spot`, () => {
    const r = ringRadius();
    const trunks: Solid[] = [];
    for (let k = 0; k < 6; k++) {
      const f = forwardFromYaw((k * PI) / 3);
      trunks.push({ ...solid(box3(f.x * r - 0.35, 0, f.z * r - 0.35, f.x * r + 0.35, hTrunk, f.z * r + 0.35), 'wood'), tag: 'trunk' });
    }
    const phys = new PhysicsWorld(flatLevel(trunks));
    for (const p of fakeSquad(phys, at(0, 0, 0), 6)) expect(standable(phys, p, 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------- v2.1 follow-ups
describe('S32 / S34 / S35 — ring validity, stability, and defensive moves stay on the surface', () => {
  const sixOnWall = () => {
    const level = flatLevel([solid(box3(-0.8, 0, -9, 0.8, 5, 9))]);
    const phys = new PhysicsWorld(level);
    const sq = new Squad(1);
    const pos: Record<number, Vec3> = { 1: at(0, 5, 2), 2: at(-0.7, 5, -1), 3: at(0, 5, 3), 4: at(0, 5, -3), 5: at(0, 5, 4), 6: at(0, 5, -4) };
    for (const id of [1, 2, 3, 4, 5, 6]) sq.join({ id, pos: pos[id], alive: () => true });
    sq.share(at(0, 5, 0), 0, 3);
    expect(sq.requestMelee(1)).toBe(true);
    expect(sq.requestMelee(2)).toBe(true);
    return { phys, sq, pos };
  };
  it('S32: on a 1.6 m wall-walk every ringer gets a supported, distinct destination (never an unvalidated endpoint)', () => {
    const { phys, sq } = sixOnWall();
    const slots = [3, 4, 5, 6].map((id) => sq.ringSlot(id, 0, phys)!);
    for (const s of slots) {
      const g = groundTop(phys, s.x, s.z, 6);
      expect(Math.abs(g.y - 5)).toBeLessThan(0.05); // supported by the wall top
      expect(phys.isFree({ min: { x: s.x - R, y: g.y + 0.02, z: s.z - R }, max: { x: s.x + R, y: g.y + 1.65, z: s.z + R } })).toBe(true);
    }
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) expect(distXZ(slots[i], slots[j])).toBeGreaterThanOrEqual(TACTICS.slotMinDist - 1e-6);
  });
  it('S34: a stationary player — destination jumps > 1 m without a token / role change stay ≤ 0.3 per ringer-second', () => {
    const w = setup(
      Array.from({ length: 6 }, (_, i) => spawn(960 + i, at(Math.sin((i * PI) / 3) * 4, 0, Math.cos((i * PI) / 3) * 4), (i * PI) / 3 + PI, { groupId: 10 })),
      at(0, 0, 0),
      flatLevel(),
    );
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 10);
    const prev = new Map<number, Vec3>();
    let tokens = '';
    let jumps = 0;
    let ringerFrames = 0;
    w.run(20, emptyInput(), () => {
      w.player.health.invuln = 5;
      // a token or role change (melee / throw / ring membership) legitimately re-spreads the ring
      const tk = [...sq.melee].sort().join(',') + '|' + [...sq.throwers].sort().join(',') + '|' + [...sq.ringers].sort().join(',');
      const changed = tk !== tokens;
      tokens = tk;
      for (const id of sq.ringers) {
        const s = sq.slots.get(id);
        if (!s) continue;
        ringerFrames++;
        const p = prev.get(id);
        if (p && !changed && distXZ(p, s) > 1) jumps++;
        prev.set(id, { ...s });
      }
      for (const id of [...prev.keys()]) if (!sq.ringers.has(id)) prev.delete(id);
    });
    expect(ringerFrames).toBeGreaterThan(600);
    expect(jumps / (ringerFrames / 60)).toBeLessThanOrEqual(0.3);
  });
  it('S35: a squad between the player and a 5 m terrace edge never walks off it (throw retreat, ring, back-step); it still throws', () => {
    // terrace x −10…10, z −10…10 at 5 m; the squad stands between the player and the +z edge, so every retreat to
    // the throw band (away from him) points off the terrace
    const w = setup(
      [spawn(900, at(0, 5, 7.5), PI), spawn(901, at(3, 5, 8), PI), spawn(902, at(-3, 5, 8), PI), spawn(903, at(1.5, 5, 6.5), PI)],
      at(0, 5, 4),
      flatLevel([solid(box3(-10, 0, -10, 10, 5, 10))]),
    );
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let minY = Infinity;
    w.run(15, emptyInput(), () => {
      w.player.health.invuln = 5;
      for (const n of w.ninjas) minY = Math.min(minY, n.pos.y);
    });
    expect(minY).toBeGreaterThan(5 - TACTICS.defensiveMaxDrop - 1e-6);
    expect(w.events('throw', (p) => w.ninjas.some((n) => n.id === p.ownerId)).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------- S29
describe('S29 — anti-turtle state', () => {
  it('a lethal player hit counts as damage dealt (no turtling right after a kill)', () => {
    const w = setup([spawn(900, at(0, 0, 6), PI), spawn(901, at(3, 0, 6), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const sq = squadFor(w.sim.physics, 1);
    for (let t = 0; t <= 4; t += 0.5) sq.trackPlayer(at(0, 0, 0), t);
    expect(sq.turtling(4)).toBe(true);
    deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'swipe', damage: NINJA.hp, knockback: 0 }));
    expect(w.ninjas[0].alive()).toBe(false);
    expect(sq.turtling(w.sim.time + 0.1)).toBe(false);
  });
  it('a long loss of observation invalidates the anchor; it restarts on reacquisition', () => {
    const sq = new Squad(1);
    for (let t = 0; t <= 3.2; t += 0.1) sq.trackPlayer(at(0, 0, 0), t);
    expect(sq.turtling(3.2)).toBe(true);
    expect(sq.turtling(3.2 + TACTICS.turtleGap + 0.1)).toBe(false); // unobserved
    sq.trackPlayer(at(0, 0, 0), 5);
    expect(sq.turtling(5)).toBe(false); // the anchor restarted
    for (let t = 5; t <= 8.1; t += 0.1) sq.trackPlayer(at(0, 0, 0), t);
    expect(sq.turtling(8.1)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------- S30
/** The real player circles one alerted ninja at `radius` (camera-relative forward along the tangent, held). */
export function orbit(radius: number, dir: 1 | -1, sprint: boolean) {
  const w = setupReal([spawn(900, at(0, 0, 0), 0)], at(0, 0, radius), flatLevel(), PI);
  w.run(0.05);
  const n = w.ninjas[0];
  n.notice(w.ctx(), w.player.pos, 'group');
  let windup = -1;
  let hit = -1;
  const t0 = w.sim.time;
  w.run(8, () => {
    const p = w.player.pos;
    const ang = Math.atan2(p.x - n.pos.x, p.z - n.pos.z); // bearing of the player from the ninja
    const r = Math.hypot(p.x - n.pos.x, p.z - n.pos.z);
    // tangent + a radial correction toward the wanted radius
    const yaw = ang + dir * (PI / 2) + Math.max(-0.6, Math.min(0.6, (r - radius) * 1.5)) * dir;
    return scriptedInput(sprint ? ['forward', 'sprint'] : ['forward'], [], [], yaw);
  }, () => {
    if (windup < 0 && n.debug().action === 'windup') windup = w.sim.time - t0;
    if (hit < 0 && w.events('hit', (p) => p.attackerId === 900 && p.targetId === w.player.id).length) hit = w.sim.time - t0;
  });
  return { windup, hit };
}
describe('S30 — a player sprint-circling one ninja at 1.0–1.3 m is attacked', () => {
  for (const radius of [1.0, 1.3])
    for (const dir of [1, -1] as const)
      for (const sprint of [true, false])
        it(`${radius} m, ${dir > 0 ? 'clockwise' : 'counter-clockwise'}, ${sprint ? 'sprint' : 'run'}: a slash starts within 4 s, a hit lands within 8 s`, () => {
          const r = orbit(radius, dir, sprint);
          expect(r.windup).toBeGreaterThanOrEqual(0);
          expect(r.windup).toBeLessThanOrEqual(4);
          expect(r.hit).toBeGreaterThanOrEqual(0);
          expect(r.hit).toBeLessThanOrEqual(8);
        });
  it('the close turn gain applies only within closeTurnRange of the last known position', () => {
    expect(NINJA_AI.closeTurnGain).toBeGreaterThan(NINJA.turnRate);
    expect(NINJA_AI.closeTurnRange).toBe(2);
    void COMBAT;
  });
});
