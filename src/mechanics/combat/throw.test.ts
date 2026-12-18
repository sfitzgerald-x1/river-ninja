// C4 — THROW AUTO-TARGET (plan §11.9) wired into the throw path, real player + kit: the shared pickThrowTarget /
// throwAim choose (their own tests cover the pure functions); these cover the wiring, the HUD mark and the keys.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { DEPTH } from './depth';
import { AT, dummy, makeArena, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const throwTarget = (w: Arena) => (w.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;
/** The dummy whose chest is `p` (the HUD mark), else null. */
const whoAt = (w: Arena, p: Vec3 | null) => (p ? (w.ds.find((d) => Math.hypot(chestOf(d).x - p.x, chestOf(d).z - p.z) < 1e-6) ?? null) : null);
/** Input with the camera 3 m behind the chest looking along `yaw` (level). */
const view = (w: Arena, yaw: number, down: string[] = [], pressed: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  const d = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - d.x * 3, y: c.y + 0.4, z: c.z - d.z * 3 };
  i.aimDir = d;
  i.cameraYaw = yaw;
  return i;
};
const D = (deg: number) => (deg * Math.PI) / 180;

/** A dummy moving sideways at a constant speed (a strafing blade). */
class Strafer extends TrainingDummy {
  constructor(
    o: ReturnType<typeof dummy>,
    private vx: number,
  ) {
    super(o);
  }
  override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
    this.vel.x = 0; // the base update must not move it (its own friction / move): the strafe is exactly vx
    this.vel.z = 0;
    super.update(ctx);
    if (!this.alive()) return;
    this.pos.x += this.vx * ctx.dt;
    this.vel.x = this.vx;
    this.vel.z = 0;
  }
}

describe('C4: who a throw goes to (the wiring of pickThrowTarget / throwAim)', () => {
  useDepth(ALL_ON);
  const at = (deg: number, dist: number) => AT(-20 + Math.sin(D(deg)) * dist, Math.cos(D(deg)) * dist);

  it('the nearest eligible enemy within throwAutoRange and the cone; none beyond range, outside the cone or behind', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, at(5, 8)), dummy(51, at(-5, 15))]);
    w.settle();
    w.step(view(w, 0));
    expect(whoAt(w, throwTarget(w))?.id).toBe(50);
    // (T1.4: beyond range ON the crosshair a straight throw WOULD hit it — the first-contact correction marks what is
    // really hit; off the crosshair beyond range nothing is picked and nothing is hit)
    for (const [deg, dist] of [
      [4, COMBAT.throwAutoRange + 3],
      [COMBAT.throwAutoConeDeg + 8, 8],
      [180, 6],
    ]) {
      const v = makeArena(real, AT(-20, 0), 0, [dummy(52, at(deg, dist))]);
      v.settle();
      v.step(view(v, 0));
      expect(throwTarget(v), `${deg}° ${dist} m`).toBeNull();
    }
  });

  it('screen-centre weighting: at equal distance the one nearer the centre; a far centred one can beat a nearer one far off-centre', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, at(40, 10)), dummy(51, at(5, 10))]);
    w.settle();
    w.step(view(w, 0));
    expect(whoAt(w, throwTarget(w))?.id).toBe(51);
    const v = makeArena(real, AT(-20, 0), 0, [dummy(52, at(60, 7)), dummy(53, at(0, 9))]);
    v.settle();
    v.step(view(v, 0));
    expect(whoAt(v, throwTarget(v))?.id).toBe(53); // 9 × 1 < 7 × (1 + 60 / 65)
  });

  it('line of sight from the hand: a hostile behind a wall is never picked', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, at(0, 8)), dummy(51, at(20, 12))], (l) => l.solids.push(wall(9970, -20.8, 0, 4, -19.2, 3, 4.3)));
    w.settle();
    w.step(view(w, 0));
    expect(whoAt(w, throwTarget(w))?.id).toBe(51);
  });

  it('the lock-on wins over the auto pick (mark and hit)', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, at(0, 6)), dummy(51, at(25, 14))]);
    w.settle();
    w.step(view(w, 0));
    expect(whoAt(w, throwTarget(w))?.id).toBe(50);
    // lock the far one (aim at it for the lock pick), then look straight again
    w.step(view(w, D(25), [], ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(51);
    w.step(view(w, 0));
    expect(whoAt(w, throwTarget(w))?.id).toBe(51);
    w.step(view(w, 0, [], ['throw']));
    w.step(view(w, 0), 60);
    expect(w.events('hit').map((h) => h.targetId)).toEqual([51]);
  });

  it('sticky: a camera orbiting slowly across two near-equal candidates switches at most twice in 120 frames', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, at(-10, 10)), dummy(51, at(10, 10.2))]);
    w.settle();
    let last: number | null = null;
    let switches = 0;
    for (let f = 0; f < 120; f++) {
      w.step(view(w, D(-14 + (28 * f) / 119)));
      const id = whoAt(w, throwTarget(w))?.id ?? null;
      if (last !== null && id !== last) switches++;
      last = id;
    }
    expect(last).not.toBeNull();
    expect(switches).toBeLessThanOrEqual(2);
  });

  it('throwTarget is null with no shuriken, on cooldown, or climbing', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, at(0, 8), { hp: 9999 })]);
    w.settle();
    w.step(view(w, 0));
    expect(throwTarget(w)).not.toBeNull();
    w.step(view(w, 0, [], ['throw']));
    expect(throwTarget(w)).toBeNull(); // pending in the hand, then the cooldown
    let n = 0;
    while (throwTarget(w) === null && n++ < 60) w.step(view(w, 0));
    expect(n * FIXED_DT).toBeGreaterThanOrEqual(COMBAT.throwCooldown - 2 * FIXED_DT);
    for (let k = 0; k < COMBAT.shurikenMax; k++) {
      w.step(view(w, 0, [], ['throw']));
      w.step(view(w, 0), Math.ceil(COMBAT.throwCooldown / FIXED_DT) + 2);
    }
    expect(w.kit.combat.hud().shuriken).toBe(0);
    expect(throwTarget(w)).toBeNull();
    // climbing: the hands are busy
    const c = makeArena(real, AT(15, 78.4), 0, [dummy(60, AT(15, 70), { hp: 9999 })]);
    c.settle();
    c.step(c.input(['forward', 'jump'], ['jump']));
    let k = 0;
    while (c.m.mode !== 'climb' && k++ < 90) c.step(c.input(['forward', 'jump']));
    expect(c.m.mode).toBe('climb');
    c.step(view(c, Math.PI, ['forward']));
    expect(throwTarget(c)).toBeNull();
  });
});

describe('C4: leading moving targets, and the mark tells the truth', () => {
  useDepth(ALL_ON);
  /** Hits on a dummy strafing at `vx` m/s, `dist` m ahead, over 8 phase offsets — auto (led) vs the old straight aim. */
  const hits = (dist: number, auto: boolean) => {
    let n = 0;
    for (let k = 0; k < 8; k++) {
      DEPTH.throwAuto = auto;
      const vx = k % 2 ? 6 : -6;
      const w = makeArena(real, AT(-20, 0), 0);
      const s = new Strafer(dummy(50, AT(-20 + (k - 4) * 0.4, dist), { hp: 9999 }), vx);
      w.sim.add(s);
      w.settle(2);
      // the camera looks at the strafer's chest at the press (the old aim: straight at it)
      const c = chestOf(w.p);
      const t = chestOf(s);
      const yaw = Math.atan2(t.x - c.x, t.z - c.z);
      w.step(view(w, yaw, [], ['throw']));
      w.step(view(w, yaw), 90);
      if (w.events('hit').some((h) => h.targetId === 50)) n++;
    }
    DEPTH.throwAuto = true;
    return n;
  };
  it('a strafing blade (6 m/s) at 8 / 14 / 20 m: auto (led) hits at least as often as the old straight aim, and hits at 10 and 18 m', () => {
    const lines: string[] = [];
    for (const d of [8, 10, 14, 18, 20]) {
      const led = hits(d, true);
      const straight = hits(d, false);
      lines.push(`${d} m: led ${led} / 8 · straight ${straight} / 8`);
      expect(led, `${d} m`).toBeGreaterThanOrEqual(straight);
      if (d === 10 || d === 18) expect(led, `${d} m`).toBeGreaterThanOrEqual(6);
    }
    console.log(`[lead hit rate]\n${lines.join('\n')}`);
  });

  it('the mark matches the enemy actually hit in ≥ 95 % of 40 seeded throws', () => {
    const rng = new Rng(7);
    let match = 0;
    for (let k = 0; k < 40; k++) {
      const ds = [0, 1, 2].map((j) => {
        const deg = -50 + rng.next() * 100;
        const dist = 4 + rng.next() * 14;
        return dummy(50 + j, AT(-20 + Math.sin(D(deg)) * dist, Math.cos(D(deg)) * dist), { hp: 9999 });
      });
      const w = makeArena(real, AT(-20, 0), 0, ds);
      w.settle(2);
      w.step(view(w, 0));
      const marked = whoAt(w, throwTarget(w))?.id ?? null;
      w.step(view(w, 0, [], ['throw']));
      w.step(view(w, 0), 90);
      const hit = w.events('hit')[0]?.targetId ?? null;
      if (marked !== null && hit === marked) match++;
    }
    expect(match / 40).toBeGreaterThanOrEqual(0.95);
  });
});

describe('C4: keys — assassinate on attack only (E is the shuriken; interact is not read)', () => {
  useDepth(ALL_ON);
  it('behind an unaware dummy, sneaking: interact does nothing, attack assassinates', () => {
    for (const key of ['interact', 'attack'] as const) {
      const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.6), { awareness: 'unaware', yaw: 0 })]);
      w.settle();
      w.step(w.input(['sneak']), 12);
      expect(w.kit.combat.hud().prompt).toBe('Assassinate');
      w.step(w.input(['sneak'], [key]));
      w.step(w.input(['sneak']), 5);
      expect(w.events('assassinate').length, key).toBe(key === 'attack' ? 1 : 0);
    }
    void emptyInput;
  });
});

describe('R3: stealth throws — an enemy that has not noticed you is auto-targeted only under the crosshair (COMBAT.throwAutoUnawareDeg)', () => {
  useDepth(ALL_ON);
  // the enemies' distraction fixture: a wall at z 20 (x −10…10), an unaware blade patrolling x −6…6 at z 14, the player
  // at the origin (here offset to an open, flat arena)
  const O = { x: 0, z: 0 };
  const flatWorld = (l: Parameters<NonNullable<Parameters<typeof makeArena>[4]>>[0]) => {
    l.solids = [wall(9900, O.x - 10, 0, O.z + 20, O.x + 10, 4, O.z + 21)] as never;
    l.zones = [];
    l.rivers = [];
    l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  };
  const setup = () => {
    const w = makeArena(real, { x: O.x, y: 0, z: O.z }, 0, [], flatWorld);
    const n = createNinja({ id: 900, kind: 'ninja', pos: { x: O.x - 6, y: 0, z: O.z + 14 }, yaw: Math.PI / 2, groupId: 9, patrol: [{ x: O.x - 6, y: 0, z: O.z + 14 }, { x: O.x + 6, y: 0, z: O.z + 14 }] } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.add(n);
    w.step(emptyInput(), 6);
    return { w, n };
  };
  /** Input with the camera ray from the chest through `to`. */
  const aimAt = (w: Arena, to: Vec3, pressed: string[] = []): InputState => {
    const i = w.input([], pressed as never);
    const c = chestOf(w.p);
    const d = { x: to.x - c.x, y: to.y - c.y, z: to.z - c.z };
    const l = Math.hypot(d.x, d.y, d.z);
    i.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
    i.cameraPos = { x: c.x - (d.x / l) * 0.5, y: c.y - (d.y / l) * 0.5, z: c.z - (d.z / l) * 0.5 };
    i.cameraYaw = Math.atan2(d.x, d.z);
    return i;
  };
  const wallPoint = { x: O.x - 2, y: 1.5, z: O.z + 20 };

  it('aimed past the unaware blade at the wall: no mark, the shuriken hits the WALL (a distraction throw)', () => {
    const { w, n } = setup();
    expect(['unaware', 'suspicious']).toContain(n.awareness());
    w.step(aimAt(w, wallPoint));
    expect(throwTarget(w)).toBeNull();
    w.clear();
    w.step(aimAt(w, wallPoint, ['throw']));
    w.step(aimAt(w, wallPoint), 70);
    expect(w.events('hit').filter((h) => h.targetId === 900)).toHaveLength(0);
    expect(w.events('projectileImpact').filter((e) => e.onEntity === false)).toHaveLength(1);
  });

  it('the crosshair on the unaware blade: it is marked and the (led) shuriken hits it', () => {
    const { w, n } = setup();
    w.step(aimAt(w, chestOf(n)));
    expect(whoAt({ ds: [n] } as never, throwTarget(w))?.id).toBe(900);
    w.step(aimAt(w, chestOf(n), ['throw']));
    w.step(aimAt(w, chestOf(n)), 70);
    expect(w.events('hit').filter((h) => h.targetId === 900)).toHaveLength(1);
  });

  it('the same blade once ALERT is auto-targeted from 17° off (the full cone)', () => {
    const { w, n } = setup();
    (n as unknown as { notice(ctx: unknown, at: Vec3, reason: string): void }).notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'group');
    w.step(aimAt(w, wallPoint));
    expect(n.awareness()).toBe('alert');
    expect(whoAt({ ds: [n] } as never, throwTarget(w))?.id).toBe(900);
  });
});

describe('R5 S1: the throw mark on a steadily moving target (the path swept against its predicted box)', () => {
  useDepth(ALL_ON);
  it('a 6 m/s strafer at 8 / 10 / 14 / 18 m: marked exactly when the throw hits it', () => {
    let marked = 0;
    let hit = 0;
    for (const d of [8, 10, 14, 18]) {
      for (let k = 0; k < 8; k++) {
        const w = makeArena(real, AT(-20, 0), 0);
        const s = new Strafer(dummy(50, AT(-20 + (k - 4) * 0.4, d), { hp: 9999 }), k % 2 ? 6 : -6);
        w.sim.add(s);
        w.settle(2);
        const c = chestOf(w.p);
        const t = chestOf(s);
        const yaw = Math.atan2(t.x - c.x, t.z - c.z);
        w.step(view(w, yaw));
        const m = throwTarget(w);
        // (the strafer moves one step after combat computed the mark: within one step's travel)
        if (m && Math.hypot(m.x - chestOf(s).x, m.z - chestOf(s).z) < 6 * FIXED_DT + 1e-6) marked++;
        w.step(view(w, yaw, [], ['throw']));
        w.step(view(w, yaw), 90);
        if (w.events('hit').some((h) => h.targetId === 50)) hit++;
      }
    }
    expect(hit).toBeGreaterThanOrEqual(30);
    expect(marked).toBeGreaterThanOrEqual(hit - 1);
  });
});
