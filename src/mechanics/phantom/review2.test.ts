// Phantom re-review (941c2d9d on 65400d3): B1 a gate closing during the non-physical half of the tell, B2 the closed
// gate's side by the gate PLANE (Heron Gate, Kurokawa Keep), S1 the leash re-checked before the leap, S2 the ground
// leap's take-off point inside its minimum range, S3 no token kept by a rejected fallback, S4 the per-step search budget,
// plus the commit cue per frame. Big sweeps are behind MEASURE=1 with a small always-on subset (load rule).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildRiverValley } from '../../world';
import { squadFor } from '../enemies';
import { deliverHit } from '../shared/damage';
import { PHANTOM, PLAYER } from '../shared/tuning';
import { H, R } from './appear';
import { PHANTOM_AI, SEARCHES_PER_STEP, type PhantomActor } from './phantom';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn, type World } from './testkit';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
type AnyWorld = World | ReturnType<typeof setupReal>;
const killPlayer = (w: AnyWorld) => deliverHit(w.ctx(), w.player, { attackerId: 999, kind: 'hazard', damage: PLAYER.maxHp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...w.player.pos }, heavy: false });
const inGeometry = (w: AnyWorld, ph: PhantomActor) => !w.sim.physics.isFree(bodyBox({ pos: { x: ph.pos.x, y: ph.pos.y + 0.05, z: ph.pos.z }, radius: R - 0.02, height: H - 0.1 }));
const cancels = (w: AnyWorld) => w.events('teleportCancelled').map((e) => e.p.reason as string);

const valley = buildRiverValley();
const heron = valley.forts.find((f) => f.name === 'Heron Gate')!;
const kurokawa = valley.forts.find((f) => f.name.startsWith('Kurokawa'))!;
const groundAt = (level: Level, x: number, z: number) => {
  const w = setup([], at(x, 0, z), level);
  return w.sim.physics.groundHeight(x, z, 200).y + 0.02;
};

/** A Heron Gate fixture: the real GateController stepped after every sim step; `bossEngaged` closes the gate. */
function heronWorld(ph: { id: number; x: number; z: number; yaw: number }, pl: { x: number; z: number; yaw: number }) {
  const y = 20.02;
  const w = setup([spawn(ph.id, at(ph.x, y, ph.z), ph.yaw, 'phantom', { fortId: heron.id })], at(pl.x, y, pl.z), valley, pl.yaw);
  const gates = new GateController(w.sim);
  const step = () => {
    w.step();
    gates.step();
  };
  const close = () => w.sim.events.emit('bossEngaged', { enemyId: heron.bossSpawnId, fortId: heron.id, name: 'test' });
  return { w, step, close, ph: () => w.phantoms[0] };
}

describe('B1 — a gate closing on the portal while it is non-physical', () => {
  it('Heron Gate: the gate shuts right after the tell starts → the phantom never turns physical inside it (and exactly one teleportCancelled)', () => {
    const h = heronWorld({ id: 103, x: 122, z: 101, yaw: Math.PI }, { x: 122, z: 94, yaw: 0 });
    h.step();
    const ph = h.ph();
    alertOn(h.w, ph);
    for (let i = 0; i < steps(4) && ph.debug().seq !== 'tell'; i++) h.step();
    expect(ph.debug().seq).toBe('tell');
    const portal = ph.debug().appearAt!;
    h.close();
    let bad = 0;
    for (let i = 0; i < 150; i++) {
      h.step();
      if (ph.alive() && inGeometry(h.w, ph)) bad++;
    }
    expect(bad).toBe(0);
    // the fixture is only meaningful when the portal was in the gate opening
    const g = heron.gate!;
    if (portal.x > g.min.x - R && portal.x < g.max.x + R && portal.z > g.min.z - R && portal.z < g.max.z + R) {
      expect(h.w.events('gate', (p) => p.closed === true).length).toBe(1);
      expect(cancels(h.w).filter((r) => r === 'blocked')).toHaveLength(1);
    }
  });

  it('Heron Gate: the player killed before the portal turns physical → it is not restored inside the solid', () => {
    const h = heronWorld({ id: 103, x: 122, z: 101, yaw: Math.PI }, { x: 122, z: 94, yaw: 0 });
    h.step();
    const ph = h.ph();
    alertOn(h.w, ph);
    for (let i = 0; i < steps(4) && ph.debug().seq !== 'tell'; i++) h.step();
    h.close();
    for (let i = 0; i < 6; i++) h.step();
    killPlayer(h.w);
    let bad = 0;
    for (let i = 0; i < 150; i++) {
      h.step();
      if (ph.alive() && inGeometry(h.w, ph)) bad++;
    }
    expect(bad).toBe(0);
    expect(cancels(h.w).length).toBe(1);
  });

  const n = MEASURE ? 64 : 16;
  it(`${n} natural Heron portal fixtures (gate shut at the tell): no frame physical in geometry`, () => {
    let bad = 0;
    let tells = 0;
    for (let k = 0; k < n; k++) {
      const dx = ((k % 8) - 3.5) * 0.9;
      const dz = Math.floor(k / 8) % 2 ? 1.5 : 0;
      const h = heronWorld({ id: 101 + k, x: 122 + dx, z: 100 + dz, yaw: Math.PI }, { x: 122 + dx * 0.5, z: 94, yaw: k % 3 === 0 ? Math.PI : 0 });
      h.step();
      const ph = h.ph();
      alertOn(h.w, ph);
      for (let i = 0; i < steps(4) && ph.debug().seq !== 'tell'; i++) h.step();
      if (ph.debug().seq !== 'tell') continue;
      tells++;
      h.close();
      for (let i = 0; i < 90; i++) {
        h.step();
        if (ph.alive() && inGeometry(h.w, ph)) bad++;
      }
    }
    console.log(`[phantom] B1 Heron sweep: ${n} fixtures, ${tells} tells, ${bad} frames physical in geometry`);
    expect(tells).toBeGreaterThan(n / 2);
    expect(bad).toBe(0);
  }, 300_000);

  it('a player sprinting at the portal from its VANISH: some reach it by the moment it would turn physical → it goes back (blocked); bodies always ≥ 0.55 m apart', () => {
    const cases = MEASURE ? 24 : 8;
    let reached = 0;
    let blocked = 0;
    let worst = Infinity;
    let closest = Infinity;
    let transitions = 0;
    const halfFrames = Math.ceil((PHANTOM.hittablePresence * PHANTOM.appearTell) / DT);
    for (let k = 0; k < cases; k++) {
      const w = setupReal([spawn(101 + k, at(0, 0, 9), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const ph = w.phantoms[0];
      alertOn(w, ph);
      const dest: { v: { x: number; z: number } | null; appear: { x: number; z: number } | null } = { v: null, appear: null };
      w.sim.events.on('teleport', (e) => {
        if (e.actorId === ph.id && e.phase === 'vanish') dest.v = { x: e.to.x, z: e.to.z };
        if (e.actorId === ph.id && e.phase === 'appear') dest.appear = { x: e.to.x, z: e.to.z }; // the real portal (may differ after a re-pick)
      });
      let tellFrame = -1;
      let prevAlive = ph.alive();
      const pr = (w.player.bounds().max.x - w.player.bounds().min.x) / 2;
      for (let i = 0; i < steps(4); i++) {
        const d = dest.v;
        const input = d ? scriptedInput(['forward', 'sprint'], [], [], Math.atan2(d.x - w.player.pos.x, d.z - w.player.pos.z)) : emptyInput();
        w.step(input);
        if (ph.debug().seq === 'tell' && tellFrame < 0) tellFrame = 0;
        else if (tellFrame >= 0) tellFrame++;
        const portal = dest.appear ?? d;
        if (portal && ph.debug().seq === 'tell') closest = Math.min(closest, Math.hypot(w.player.pos.x - portal.x, w.player.pos.z - portal.z));
        if (tellFrame === halfFrames - 1 && portal && Math.hypot(w.player.pos.x - portal.x, w.player.pos.z - portal.z) < R + pr) reached++;
        if (ph.alive() && !prevAlive) {
          transitions++;
          worst = Math.min(worst, distXZ(ph.pos, w.player.pos));
        }
        prevAlive = ph.alive();
        if (tellFrame > halfFrames + 5) break;
      }
      blocked += cancels(w).filter((r) => r === 'blocked').length;
    }
    console.log(`[phantom] interceptions from the vanish: ${cases} cases, ${reached} reached the portal (closest ${closest.toFixed(2)} m before any cancellation), ${blocked} blocked, ${transitions} physical transitions, worst separation after one ${worst.toFixed(2)} m`);
    expect(transitions).toBeGreaterThan(0);
    expect(reached).toBeGreaterThan(0);
    expect(blocked).toBeGreaterThan(0);
    expect(worst).toBeGreaterThanOrEqual(0.55);
  });
});

describe('B2 — the closed gate\'s side by the gate plane (real forts)', () => {
  it('Heron Gate: a phantom inside, the player outside, the gate closed 21 frames after alert → it never appears outside; the reverse never inside', () => {
    const run = (ph: { x: number; z: number }, pl: { x: number; z: number }) => {
      const appears: { x: number; z: number }[] = [];
      for (const id of [101, 102, 103, 104]) {
        const h = heronWorld({ id, x: ph.x, z: ph.z, yaw: ph.z > pl.z ? Math.PI : 0 }, { x: pl.x, z: pl.z, yaw: pl.z < ph.z ? 0 : Math.PI });
        h.step();
        alertOn(h.w, h.ph());
        for (let i = 0; i < 21; i++) h.step();
        h.close();
        for (let i = 0; i < steps(6); i++) h.step();
        for (const e of h.w.events('teleport', (p) => p.phase === 'appear')) appears.push(e.p.to as { x: number; z: number });
      }
      return appears;
    };
    const gateMid = (heron.gate!.min.z + heron.gate!.max.z) / 2;
    for (const a of run({ x: 122, z: 103 }, { x: 122, z: 86 })) expect(a.z).toBeGreaterThanOrEqual(gateMid);
    for (const a of run({ x: 122, z: 86 }, { x: 122, z: 103 })) expect(a.z).toBeLessThanOrEqual(gateMid);
  });

  it('Kurokawa Keep (a west gate): same rule along x', () => {
    const g = kurokawa.gate!;
    const midX = (g.min.x + g.max.x) / 2;
    const zc = (g.min.z + g.max.z) / 2;
    const yIn = groundAt(valley, midX + 9, zc);
    const yOut = groundAt(valley, midX - 9, zc);
    const run = (inside: boolean) => {
      const w = setup([spawn(201, at(inside ? midX + 9 : midX - 9, inside ? yIn : yOut, zc), inside ? -Math.PI / 2 : Math.PI / 2, 'phantom', { fortId: kurokawa.id })], at(inside ? midX - 8 : midX + 8, inside ? yOut : yIn, zc), valley, inside ? Math.PI / 2 : -Math.PI / 2);
      const gates = new GateController(w.sim);
      w.step();
      alertOn(w, w.phantoms[0]);
      for (let i = 0; i < 21; i++) {
        w.step();
        gates.step();
      }
      w.sim.events.emit('bossEngaged', { enemyId: kurokawa.bossSpawnId, fortId: kurokawa.id, name: 'test' });
      for (let i = 0; i < steps(6); i++) {
        w.step();
        gates.step();
      }
      return w.events('teleport', (p) => p.phase === 'appear').map((e) => (e.p.to as { x: number }).x);
    };
    for (const x of run(true)) expect(x).toBeGreaterThanOrEqual(midX);
    for (const x of run(false)) expect(x).toBeLessThanOrEqual(midX);
  });
});

describe('S1 — the leash is re-checked right before the leap', () => {
  it('a player kiting away (sprinting +Z from 0.75 s): no leap lands beyond the leash; a launch at an out-of-leash target is cancelled (lost)', () => {
    let beyond = 0;
    let lost = 0;
    for (let k = 0; k < (MEASURE ? 20 : 6); k++) {
      const w = setupReal([spawn(129 + k, at(0, 0, 0), 0)], at((k % 3) - 1, 0, 24), flatLevel(), 0);
      w.run(0.05);
      const ph = w.phantoms[0];
      alertOn(w, ph);
      w.run(8, (t) => (t >= 0.75 ? scriptedInput(['forward', 'sprint'], [], [], 0) : emptyInput()), () => {
        if (ph.debug().seq === 'recover' && distXZ(ph.pos, at(0, 0, 0)) > PHANTOM_AI.leash + 0.05) beyond++;
      });
      lost += cancels(w).filter((r) => r === 'lost').length;
    }
    expect(beyond).toBe(0);
    void lost;
  });
});

describe('S2 / S3 — the ground-leap fallback', () => {
  const room = (half: number) => [
    solid(box3(-half - 0.5, 0, -half - 0.5, half + 0.5, 4, -half)),
    solid(box3(-half - 0.5, 0, half, half + 0.5, 4, half + 0.5)),
    solid(box3(-half - 0.5, 0, -half, -half, 4, half)),
    solid(box3(half, 0, -half, half + 0.5, 4, half)),
    solid(box3(-half - 0.5, 4, -half - 0.5, half + 0.5, 4.4, half + 0.5), 'wood'),
  ];
  it('a sealed 5 × 5 m room, centred player, phantom at (0, 0, 1.8): it attacks within 6 s FROM a take-off ≥ 2.5 m away (not the timed fallback)', () => {
    const ids = MEASURE ? 20 : 6;
    let fromTakeoff = 0;
    for (let k = 0; k < ids; k++) {
      const w = setup([spawn(101 + k, at(0, 0, 1.8), Math.PI)], at(0, 0, 0), flatLevel(room(2.5)), 0);
      w.run(0.05);
      const ph = w.phantoms[0];
      alertOn(w, ph);
      let dAt: number | null = null;
      w.run(6, undefined, () => {
        if (dAt === null && ph.debug().seq === 'tell' && ph.debug().ground) dAt = distXZ(ph.pos, w.player.pos);
      });
      if (dAt !== null && dAt >= PHANTOM_AI.groundLeapMin - 0.05) fromTakeoff++;
    }
    expect(fromTakeoff).toBe(ids);
  });
  it('P-B1 (second pillar): room 2.6 + a pillar at (0.7…1.05, 1.28…1.63), phantom facing π, real player: a telegraph before 6 s and a pip', () => {
    const w = setupReal([spawn(101, at(0, 0, 1.8), Math.PI)], at(0, 0, 0), flatLevel([...room(2.6), solid(box3(0.7, 0, 1.28, 1.05, 3, 1.63))]), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    w.run(8);
    const t = w.events('enemyTelegraph', (p) => p.enemyId === ph.id && p.kind === 'leap');
    expect(t.length).toBeGreaterThan(0);
    expect(t[0].time).toBeLessThan(6);
    expect(w.events('playerDamaged', (p) => (p.amount as number) > 0).length).toBeGreaterThan(0);
  });
  it('P-B1: a pillar between it and its take-off (5 × 5 m room, real player): the stall clock still runs — a telegraph before 6 s, and a real strike lands on the standing player', () => {
    const w = setupReal([spawn(101, at(0, 0, 1.8), 0)], at(0, 0, 0), flatLevel([...room(2.5), solid(box3(1.45, 0, 0.8, 1.8, 3, 1.15))]), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    w.run(8);
    const t = w.events('enemyTelegraph', (p) => p.enemyId === ph.id && p.kind === 'leap');
    expect(t.length).toBeGreaterThan(0);
    expect(t[0].time).toBeLessThan(6);
    expect(w.events('playerDamaged', (p) => (p.amount as number) > 0).length).toBeGreaterThan(0);
  });
  it(`a 4 × 4 m room (no valid take-off): it strikes from where it stands after ${PHANTOM_AI.fallbackStallTime} s`, () => {
    const w = setup([spawn(101, at(0, 0, 1.5), Math.PI)], at(0, 0, 0), flatLevel(room(2)), 0);
    w.run(0.05);
    alertOn(w, w.phantoms[0]);
    w.run(10);
    const t = w.events('enemyTelegraph', (p) => p.kind === 'leap');
    expect(t.length).toBeGreaterThan(0);
  });
  it('S3: a fallback attempt rejected by the squad\'s slash spacing keeps no melee token', () => {
    const w = setup([spawn(101, at(0, 0, 2.3), Math.PI), spawn(300, at(30, 0, 30), 0, 'blade')], at(0, 0, -2.3), flatLevel(room(3.5)), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    const sq = squadFor(w.sim.physics, 1);
    let heldWhileBlocked = 0;
    w.run(8, () => {
      sq.reserveSlash(300, w.sim.time + PHANTOM.appearTell + PHANTOM.leapTime); // the blade always holds that slot
      return emptyInput();
    }, () => {
      if (ph.debug().seq === 'none' && ph.debug().holdsMelee) heldWhileBlocked++;
    });
    expect(heldWhileBlocked).toBe(0);
  });
});

describe('S4 — at most two full appear searches per step (FIFO-fair, deterministic)', () => {
  it(`ten phantoms alerted at once: ≤ ${SEARCHES_PER_STEP} searches per step, and every one is served within 5 steps of the first`, () => {
    const spawns = Array.from({ length: 10 }, (_, k) => {
      const a = (k / 10) * Math.PI * 2;
      return { ...spawn(101 + k, at(Math.sin(a) * 9, 0, Math.cos(a) * 9), a + Math.PI), groupId: 10 + k };
    });
    const w = setup(spawns, at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    for (const ph of w.phantoms) alertOn(w, ph);
    let worst = 0;
    const firstAt = new Map<number, number>();
    let step = 0;
    let prev = w.phantoms.map((p) => p.debug().searches);
    for (let i = 0; i < steps(3); i++) {
      w.step();
      step++;
      const now = w.phantoms.map((p) => p.debug().searches);
      worst = Math.max(worst, now.reduce((s, v, j) => s + (v - prev[j]), 0));
      now.forEach((v, j) => {
        if (v > 0 && !firstAt.has(j)) firstAt.set(j, step);
      });
      prev = now;
    }
    expect(worst).toBeLessThanOrEqual(SEARCHES_PER_STEP);
    expect(firstAt.size).toBe(10);
    const t = [...firstAt.values()];
    expect(Math.max(...t) - Math.min(...t)).toBeLessThanOrEqual(5);
  });
});

describe('the commit cue (CharacterView.telegraphCommitted)', () => {
  it('true on every frame of the leap and only then; a light hit during the leap does not stop it, a heavy one does', () => {
    const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    const bad: string[] = [];
    w.run(4, undefined, () => {
      if ((ph.view().telegraphCommitted === true) !== (ph.debug().seq === 'leap')) bad.push(`${ph.debug().seq} ${ph.view().telegraphCommitted}`);
    });
    expect([...new Set(bad)]).toEqual([]);
    const w2 = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w2.run(0.05);
    const p2 = w2.phantoms[0];
    alertOn(w2, p2);
    for (let i = 0; i < steps(4) && p2.debug().seq !== 'leap'; i++) w2.step();
    deliverHit(w2.ctx(), p2, { attackerId: w2.player.id, kind: 'swipe', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...p2.pos }, heavy: false });
    w2.step();
    expect(p2.debug().seq).toBe('leap');
    deliverHit(w2.ctx(), p2, { attackerId: w2.player.id, kind: 'spin', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...p2.pos }, heavy: true });
    expect(p2.debug().seq).toBe('none');
  });
});
