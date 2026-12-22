// #470 round 6: EVERY site that decides "an actor may be placed / may arrive / is supported here" asks the ONE shared
// predicate (`onCap`, core's downward full-footprint probe). For each site: a flagged chip 25 mm tall, and one 0.5 mm
// tall, under the footprint's CORNER, EDGE and CENTRE — between the support samples — and the pose is refused; the
// unflagged twin of each is accepted exactly as before. (The game's resume / debug-start sites: the game suite.)
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, SimContext, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { createArcher } from '../archer';
import { standable as banditStandable, supportedAt } from '../bandit/common';
import { createCombatKit } from '../combat/kit';
import { createShogunMaster } from '../boss/master';
import { supportAt } from '../enemies/nav';
import { createHeavy } from '../heavy';
import { standable as appearStandable } from '../phantom/appear';
import { blinkSpotOk, type Blinker } from '../ronin/blink';
import { onCap, placeOnGround } from '../shared/kinematics';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

type Where = 'corner' | 'edge' | 'centre';
const WHERE: Where[] = ['corner', 'edge', 'centre'];
const HEIGHTS: [string, number, number][] = [['25 mm', 0, 0.025], ['0.5 mm', -0.01, 0.0005]];
/** A 0.08 m chip under a body of radius r standing at the origin: under its corner, its edge's middle or its centre. */
function chip(where: Where, r: number, y0: number, y1: number, flagged: boolean): Solid {
  const c = where === 'centre' ? [0, 0] : where === 'edge' ? [0.8 * r, 0] : [0.62 * r, 0.62 * r];
  return { id: 7501, box: box3(c[0] - 0.04, y0, c[1] - 0.04, c[0] + 0.04, y1, c[1] + 0.04), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid;
}
const world = (s: Solid): Rig => rig({ x: 20, y: 0, z: 20 }, { level: flatLevel([s]) });
const ctxOf = (r: Rig): SimContext => r.sim.context(emptyInput(), FIXED_DT);
const groundY = (r: Rig): number => r.sim.physics.groundHeight(0, 0, 1).y;
/** Each site: (rig, radius) → accepted? */
const SITES: [string, number, (r: Rig, rad: number) => boolean][] = [
  ['the predicate itself (onCap)', 0.35, (r, rad) => !onCap(r.sim.physics, { x: 0, y: groundY(r), z: 0 }, rad, 1.7)],
  ['shared placeOnGround (every class\'s spawn / reset / hunt rest / home)', 0.35, (r, rad) => { const q = placeOnGround(r.sim.physics, { x: 0, y: 1, z: 0 }, rad); return Math.hypot(q.x, q.z) < 1e-9; }],
  // (placedSafe may MOVE the pose to the nearest valid one: accepted = returned where it was asked, refused = null or moved —
  //  and a moved pose is never on a cap)
  ['the player: placedSafe (every return)', 0.35, (r, rad) => { const q = r.p.body.placedSafe({ x: 0, y: groundY(r), z: 0 }, r.sim.physics); if (q && onCap(r.sim.physics, q, rad, 1.7)) throw new Error('placedSafe returned a pose on a cap'); return !!q && Math.hypot(q.x, q.z) < 1e-6; }],
  ['the player: safePose (last safe ground)', 0.35, (r) => r.p.body.safePose(r.sim.physics, { x: 0, y: groundY(r), z: 0 }) !== null],
  // (accepted = reset LEFT him at the requested pose and grounded there; round 7: on a cap he is relocated off it)
  ['the player: Motor.reset (respawn, resume, debug start)', 0.35, (r) => { r.p.body.reset({ x: 0, y: groundY(r) + 0.02, z: 0 }, r.sim.physics, 0); return r.p.body.grounded && Math.hypot(r.p.body.pos.x, r.p.body.pos.z) < 1e-6; }],
  ['the Ronin / the master: blinkSpotOk (evade, portal, string spot, arrival re-checks)', 0.4, (r, rad) => {
    const b: Blinker = { self: r.p, pos: { x: 0, y: 0, z: 6 }, yaw: 0, radius: rad, height: 1.8, chest: 1.2, inArena: () => true, sameSide: () => true };
    return blinkSpotOk(ctxOf(r), b, { x: 0, y: groundY(r) + 0.001, z: 0 });
  }],
  ['the phantom and the hunt: appear standable (appear, landing, rest spot, hunt arrivals)', 0.35, (r) => appearStandable(ctxOf(r), { x: 0, y: groundY(r), z: 0 }) === null],
  ['the bandits and the King: standable (spots, leap landings, vault landings, homes)', 0.35, (r, rad) => banditStandable(r.sim.physics, 0, 0, 0, rad, 1.7) !== null],
  ['the bandits and the King: supportedAt (every voluntary move)', 0.35, (r, rad) => supportedAt(r.sim.physics, { x: -1, y: 0, z: 0 }, 0, 0, rad, 1.7, 0.6)],
  ['the blades: nav supportAt (climb foot and top)', 0.35, (r) => supportAt(r.sim.physics, 0, 0, 0.5).id !== null],
];
/** Class-private footing checks, on a real instance of the class standing at (0, 0, −2). */
const spawnAt = (r: Rig, kind: 'archer' | 'heavy' | 'master') => {
  const kit = createCombatKit();
  const sp = { id: 50, kind: kind === 'master' ? 'shogun' : 'ninja', ...(kind === 'master' ? { boss: 'shogun' } : { class: kind }), pos: { x: 0, y: 0, z: -2 }, yaw: 0, groupId: 9 } as EnemySpawn;
  const make = kind === 'archer' ? createArcher : kind === 'heavy' ? createHeavy : createShogunMaster;
  const e = make(sp, r.sim.level, { shuriken: kit.shuriken } as never);
  r.sim.add(e);
  r.sim.step(emptyInput(), FIXED_DT);
  return e as unknown as Record<string, (...a: unknown[]) => unknown> & { pos: Vec3 };
};
const PRIVATE: [string, number, (r: Rig) => boolean][] = [
  ['the archer: footingOk (its separation push)', 0.35, (r) => { const e = spawnAt(r, 'archer'); (e as unknown as { supportY: number }).supportY = 0; return e.footingOk(r.sim.physics, 0, 0) as boolean; }],
  ['the heavy: supported (every move of its own)', 0.5, (r) => { const e = spawnAt(r, 'heavy'); return e.supported(ctxOf(r), { x: 0, y: 0, z: -0.3 }, 0, 0) as boolean; }],
  ['the master: footOk (his moves; safePoint)', 0.5, (r) => { const e = spawnAt(r, 'master'); e.pos.y = 0; return e.footOk(ctxOf(r), { x: 0, y: groundY(r), z: 0 }) as boolean; }],
];

describe('#470: every placement / arrival / support site refuses a flagged chip under the footprint (and accepts its unflagged twin)', () => {
  for (const [name, rad, ok] of [...SITES, ...PRIVATE.map(([n, rd, f]) => [n, rd, (r: Rig) => f(r)] as [string, number, (r: Rig, rad: number) => boolean])])
    it(name, () => {
      const bad: string[] = [];
      for (const where of WHERE) for (const [h, y0, y1] of HEIGHTS) {
        if (ok(world(chip(where, rad, y0, y1, true)), rad)) bad.push(`${h} under the ${where}: ACCEPTED`);
        // the unflagged twin: the level holds no flagged solid, so the predicate is never even probed (it answers false
        // before any physics) — the site answers exactly as on main, whatever that is (some refuse a 25 mm chip already)
        const twin = world(chip(where, rad, y0, y1, false));
        if (onCap(twin.sim.physics, { x: 0, y: groundY(twin), z: 0 }, rad, 1.7)) bad.push(`${h} under the ${where}, unflagged: the predicate fired`);
        ok(twin, rad); // (it must not throw)
      }
      expect(bad).toEqual([]);
    }, 120_000);
  it("the reviewer's (a): a 25 mm off-centre chip under (0, 0.05, 0): Motor.reset never leaves him there (round 7: relocated off it; nothing refreshed on the chip)", () => {
    const r = world({ id: 7502, box: box3(0.11, 0, 0.06, 0.27, 0.025, 0.22), material: 'stone', slideTop: true } as Solid);
    expect(onCap(r.sim.physics, { x: 0, y: 0.05, z: 0 }, 0.35, 1.7)).toBe(true);
    r.p.body.reset({ x: 0, y: 0.05, z: 0 }, r.sim.physics, 0);
    expect(onCap(r.sim.physics, r.p.body.pos, 0.35, 1.7)).toBe(false);
    expect(Math.hypot(r.p.body.pos.x, r.p.body.pos.z)).toBeGreaterThan(0.2);
  });
});
