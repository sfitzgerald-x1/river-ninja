// THE KING'S CHARGE AND WALLS (the mechanics lead's rule): he does not START a charge whose lane, as he decides, ends in
// a solid before the player; a player who moves during the warning still wins his wall stun; and a charge into a solid
// without a way to the player is no progress for his no-progress counts (his court's and the pursuit's).
// His rng is pinned to 0 where he decides for himself: his choice then takes the FIRST attack open to him, and the
// charge stands first — so "no charge" means the charge was not open, never that the draw fell on something else.
import { describe, expect, it, vi } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { BANDIT_KING } from '../shared/tuning';
import type { BanditKing } from './king';
import { at, flatLevel, setup, solid } from './kingkit';

vi.setConfig({ testTimeout: 30_000 });

const K = BANDIT_KING;
const DT = FIXED_DT;

/** What the tests read or set inside him. */
interface Inside {
  rng: { next(): number };
  campTarget: boolean;
  campProg: { d: number; t: number; walked: number } | null;
  campSeen: number;
  pursuitProg: { d: number; adv: number; t: number; full: boolean } | null;
  pursuitSeen: number;
  routeAdvance: number;
  chargeSecond: boolean;
  chargeLaneOk(ctx: unknown, at: Vec3): boolean;
}
const inside = (k: BanditKing) => k as unknown as Inside;

/** The King (his spawn is the middle of a 30 m court) and a player who stands exactly where `spot` says, unhurt. */
function scene(spawnAt: Vec3, playerAt: Vec3, solids: Solid[] = []) {
  const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: { ...spawnAt }, yaw: 0, groupId: 9 }], playerAt, flatLevel(solids), 0, { henchmen: false });
  const spot = { ...playerAt };
  const pin = () => {
    Object.assign(w.player.pos, spot);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    (w.player as unknown as { health: { invuln: number } }).health.invuln = 1;
  };
  const step = () => {
    pin();
    w.step();
  };
  const run = (secs: number) => {
    for (let i = 0; i < Math.round(secs / DT); i++) step();
  };
  /** Steps until `pred` (or `max` s): whether it came. */
  const until = (pred: () => boolean, max = 5) => {
    for (let i = 0; i < Math.round(max / DT) && !pred(); i++) step();
    return pred();
  };
  const tells = (from = 0) => w.events('enemyTelegraph', (p) => p.enemyId === 900).filter((e) => e.time >= from).map((e) => String(e.p.kind));
  run(0.05);
  const k = w.king();
  return { w, k, spot, step, run, until, tells };
}
const firstChoiceIsTheFirstOpen = (k: BanditKing) => {
  inside(k).rng.next = () => 0;
};

/** A square pen round the origin, `h` m tall, closed all round. */
const fence = (h: number): Solid[] => [
  solid(box3(-3.4, 0, -3.4, 3.4, h, -3)),
  solid(box3(-3.4, 0, 3, 3.4, h, 3.4)),
  solid(box3(-3.4, 0, -3, -3, h, 3)),
  solid(box3(3, 0, -3, 3.4, h, 3)),
];
/** The same square of posts, 1.2 m between them: he sees through, his 1.6 m body does not pass. */
const posts = (h: number): Solid[] => {
  const out: Solid[] = [];
  const c = [-3.2, -1.6, 0, 1.6, 3.2];
  for (const x of c) for (const z of c) if (Math.abs(x) === 3.2 || Math.abs(z) === 3.2) out.push(solid(box3(x - 0.2, 0, z - 0.2, x + 0.2, h, z + 0.2)));
  return out;
};

describe('the King starts no charge that ends in a solid before the player', () => {
  // as found: his first attack is the charge into the pen (its lane is clear for chargeMinLaneClear m) — both fail
  it.each([
    ['a fence he sees over', 0, fence(1.2)],
    ['posts he sees between', 1.5, posts(1.6)],
  ])('%s, on every side of the player: 30 s, no charge, and he does something else', (_name, x, solids) => {
    const s = scene(at(x, 0, -11), at(0, 0, 0), solids);
    firstChoiceIsTheFirstOpen(s.k);
    expect(s.w.sim.physics.lineOfSight({ ...s.k.pos, y: s.k.pos.y + 2.34 }, at(0, 1.02, 0))).toBe(true);
    s.run(30);
    const t = s.tells();
    expect(t.filter((kind) => kind === 'rush')).toHaveLength(0);
    expect(s.k.wallStunCount).toBe(0);
    expect(t.length).toBeGreaterThanOrEqual(3);
  });

  // as found: passes (the control; it fails if the rule refuses an open lane)
  it.each([0, 1.5])('the same places without the pen (x %s): his first attack is the charge', (x) => {
    const s = scene(at(x, 0, -11), at(0, 0, 0));
    firstChoiceIsTheFirstOpen(s.k);
    expect(s.until(() => s.tells().length > 0)).toBe(true);
    expect(s.tells()[0]).toBe('rush');
  });

  // as found: passes (it fails if the player's own back wall closes the lane: he is struck before the wall is)
  it('a player with his back to a wall is still charged', () => {
    const s = scene(at(0, 0, -11), at(0, 0, 0), [solid(box3(-4, 0, 0.36, 4, 3, 1))]);
    firstChoiceIsTheFirstOpen(s.k);
    expect(s.until(() => s.tells().length > 0)).toBe(true);
    expect(s.tells()[0]).toBe('rush');
  });

  // as found: passes (it fails if a solid he steps onto, or one beside his lane, counts as a wall)
  it.each([
    ['a 0.3 m block across the lane', box3(-3, 0, -5, 3, 0.3, -4)],
    ['a post 0.2 m beside the lane', box3(1.0, 0, -5, 1.3, 3, -4.7)],
  ])('%s is no wall: he charges, over it or past it, and is not stunned', (_name, b) => {
    const s = scene(at(0, 0, -10), at(0, 0, 0), [solid(b)]);
    firstChoiceIsTheFirstOpen(s.k);
    expect(s.until(() => s.k.currentState() === 'tell')).toBe(true);
    expect(s.tells()).toEqual(['rush']);
    expect(s.until(() => s.k.currentState() === 'charge')).toBe(true);
    expect(s.until(() => s.k.currentState() !== 'charge')).toBe(true);
    expect(s.k.wallStunCount).toBe(0);
    expect(s.k.pos.z).toBeGreaterThan(2);
  });

  // as found: fails (the lane counted as open). A 1 m crate stuns nobody outside his court, but it is a solid and the
  // charge ends at it
  it('outside his court a low crate that would only end the run closes the lane too', () => {
    const s = scene(at(0, 0, -10), at(0, 0, 0), [solid(box3(-2, 0, -5, 2, 1, -4))]);
    inside(s.k).campTarget = false;
    expect(inside(s.k).chargeLaneOk(s.w.ctx(), at(0, 0, 0))).toBe(false);
    expect(inside(s.k).chargeLaneOk(s.w.ctx(), at(9, 0, -10))).toBe(true);
  });

  // as found: the walled case fails (3 m of clear lane were enough for the second charge), the open one passes
  it.each([
    ['a wall across its lane', true],
    ['a clear lane', false],
  ])('enraged, the first charge past the player, then %s', (_name, walled) => {
    const s = scene(at(0, 0, 0), at(0, 0, 10), walled ? [solid(box3(7, 0, -1, 7.6, 3, 14))] : []);
    // (moved south so that the whole first run lies inside his court)
    s.k.pos.z = -9;
    Object.assign(s.spot, at(0, 0, 1));
    s.k.debugSetHpFrac(0.3);
    firstChoiceIsTheFirstOpen(s.k);
    expect(s.until(() => s.k.currentState() === 'charge')).toBe(true);
    expect(s.tells()).toEqual(['rush']);
    Object.assign(s.spot, at(11, 0, 6.3)); // out of the locked lane, level with where the run ends
    expect(s.until(() => s.k.currentState() !== 'charge')).toBe(true);
    expect(s.k.currentState()).toBe('approach'); // the pair's pause: the second charge is pending
    const from = s.w.sim.time;
    s.run(0.8);
    expect(s.tells(from).filter((kind) => kind === 'rush')).toHaveLength(walled ? 0 : 1);
    if (!walled) expect(inside(s.k).chargeSecond).toBe(true);
  });
});

/** The wall the player steps behind during the warning: beside the straight lane, across the turned one. */
const sideWall = (z0: number) => solid(box3(1.2, 0, z0 - 5, 3, 3, z0 - 4.4));

describe('a player who moves during the warning wins the wall stun', () => {
  // as found: passes (it fails if a warning that has begun is called off, or the lane is asked again at its end)
  it('the turned lane ends in a wall: the charge runs, one stun', () => {
    const s = scene(at(0, 0, -10), at(0, 0, 0), [sideWall(0)]);
    firstChoiceIsTheFirstOpen(s.k);
    expect(s.until(() => s.k.currentState() === 'tell')).toBe(true);
    const began = s.w.sim.time;
    Object.assign(s.spot, at(4, 0, 0));
    expect(s.until(() => s.k.currentState() !== 'tell')).toBe(true);
    expect(s.w.sim.time - began).toBeGreaterThan(K.charge.telegraph - 3 * DT);
    expect(s.k.currentState()).toBe('charge');
    expect(s.until(() => s.k.currentState() === 'stun')).toBe(true);
    expect(s.until(() => s.k.currentState() !== 'stun')).toBe(true);
    expect(s.k.wallStunCount).toBe(1);
    expect(s.tells()).toEqual(['rush']);
  });
});

describe('his no-progress counts over a charge into a wall', () => {
  /** He 10 m south of the player at (0, z0), a count of `ran` s with a margin of 0.3 m to its last gain; he charges, the
   *  player goes to `to` during the warning, the charge ends in a wall. The count at the first step after the stun. */
  function count(where: 'court' | 'outside', wall: Solid, z0: number, to: Vec3, ran: number) {
    // outside: his court (30 m round his spawn) lies far south of both
    const s = scene(at(0, 0, where === 'court' ? z0 - 10 : -30), at(0, 0, z0), [wall]);
    const g = inside(s.k);
    if (where === 'outside') s.k.pos.z = z0 - 10;
    const d = distXZ(s.k.pos, s.spot);
    const now = s.w.sim.time;
    if (where === 'court') {
      g.campProg = { d: d + 0.3, t: now - ran, walked: 0.4 };
      g.campSeen = now;
    } else {
      g.pursuitProg = { d: d + 0.3, adv: g.routeAdvance, t: now - ran, full: false };
      g.pursuitSeen = now;
    }
    expect(s.k.debugStartAttack('charge', s.w.ctx())).toBe(true);
    s.step();
    Object.assign(s.spot, to);
    expect(s.until(() => s.k.currentState() === 'stun')).toBe(true);
    expect(s.k.wallStunCount).toBe(1);
    expect(g.campTarget).toBe(where === 'court');
    expect(s.until(() => s.k.currentState() === 'approach')).toBe(true);
    s.step();
    const pr = where === 'court' ? g.campProg : g.pursuitProg;
    expect(pr).not.toBeNull();
    return { ran: s.w.sim.time - pr!.t, margin: pr!.d - distXZ(s.k.pos, s.spot), walked: g.campProg?.walked ?? 0 };
  }

  // as found: both fail (any charge started a fresh count)
  it.each([
    ['court', 0, 1.2],
    ['outside', 20, 1.5],
  ] as const)('%s: the player behind the wall as the charge is launched — the count is as it was', (where, z0, ran) => {
    const r = count(where, sideWall(z0), z0, at(4, 0, z0), ran);
    expect(r.ran).toBeGreaterThan(ran - DT);
    expect(r.ran).toBeLessThan(ran + 4 * DT);
    expect(r.margin).toBeCloseTo(0.3, 1); // the ground the charge covered is not distance won
    if (where === 'court') expect(r.walked).toBeCloseTo(0.4, 1);
  });

  // as found: both pass (they fail if every wall stun keeps the old count)
  it.each([
    ['court', 0, 1.2],
    ['outside', 20, 1.5],
  ] as const)('%s: a clear line to the player, the wall behind him — a fresh count, as today', (where, z0, ran) => {
    const r = count(where, solid(box3(-4, 0, z0 + 2, 4, 3, z0 + 2.6)), z0, at(0, 0, z0), ran);
    expect(r.ran).toBeLessThan(4 * DT);
  });
});
