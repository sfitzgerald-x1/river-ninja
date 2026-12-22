// #470 round 6, second commit: (1) onCapAt's BROAD PHASE (no physics probe unless a flagged box is under the footprint
// within the probe's reach; follows a flagged piece that moves; nothing on an unflagged level); (2) the ten sites the
// first table covered only by "the same predicate", each driven through its own function (or the smallest real scenario)
// so that DELETING its one `onCap` call fails its row: the site's accepted pose in a clean world, then a 25 mm and a 0.5 mm
// flagged chip under that pose's corner, edge and centre: never accepted on the chip; the unflagged twin: the predicate
// never probes physics.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, SimContext, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { GroundPlanner } from '../bandit/groundPath';
import { createShogunMaster } from '../boss/master';
import { MR, MH } from '../boss/master/master';
import { createCombatKit } from '../combat/kit';
import { empressCourt } from '../empress/court';
import { H as EH, R as ER } from '../empress/empress';
import { court } from '../empress/testkit';
import { CAP_PROBES, onCap } from '../shared/kinematics';
import { ghostSpotOk, WISP, type WispHost } from '../wisp/wisp';
import { flatLevel } from './kickkit';
import { BODY_R, STAND_HEIGHT } from './motor';
import { rig } from './testkit';

type Fn = (...a: unknown[]) => unknown;
const priv = (o: unknown) => o as Record<string, Fn> & Record<string, unknown>;
type Where = 'corner' | 'edge' | 'centre';
const WHERE: Where[] = ['corner', 'edge', 'centre'];
const HEIGHTS: [string, number, number][] = [['25 mm', 0, 0.025], ['0.5 mm', -0.01, 0.0005]];
let nextId = 7700;
/** A 0.08 m chip at feet height `at.y` under the footprint (radius r) centred at `at`: under its corner, edge or centre. */
function chipAt(at: Vec3, where: Where, r: number, y0: number, y1: number, flagged: boolean): Solid {
  const [ox, oz] = where === 'centre' ? [0, 0] : where === 'edge' ? [0.8 * r, 0] : [0.62 * r, 0.62 * r];
  const x = at.x + ox, z = at.z + oz;
  return { id: nextId++, box: box3(x - 0.04, at.y + y0, z - 0.04, x + 0.04, at.y + y1, z + 0.04), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid;
}

/** One site: build a world with `extra` solids; `site` returns the pose it accepts there (null = refused). */
interface Site<W> {
  name: string;
  r: number;
  h: number;
  build(extra: Solid[]): W;
  phys(w: W): PhysicsWorld;
  site(w: W, ref: Vec3 | null): Vec3 | null;
}
function check<W>(s: Site<W>): void {
  it(s.name, () => {
    const ref = s.site(s.build([]), null);
    expect(ref, 'the scenario reaches the site: a clean world accepts a pose').not.toBeNull();
    const bad: string[] = [];
    for (const where of WHERE)
      for (const [h, y0, y1] of HEIGHTS) {
        const w = s.build([chipAt(ref!, where, s.r, y0, y1, true)]);
        if (!onCap(s.phys(w), ref!, s.r, s.h)) bad.push(`${h} under the ${where}: the chip is not under the reference pose (the scenario is wrong)`);
        const got = s.site(w, ref);
        if (got && onCap(s.phys(w), got, s.r, s.h)) bad.push(`${h} under the ${where}: ACCEPTED a pose on the chip (${got.x.toFixed(2)}, ${got.y.toFixed(3)}, ${got.z.toFixed(2)})`);
        const twin = s.build([chipAt(ref!, where, s.r, y0, y1, false)]);
        const n0 = CAP_PROBES.n;
        s.site(twin, ref);
        if (CAP_PROBES.n !== n0) bad.push(`${h} under the ${where}, unflagged: the predicate probed physics`);
      }
    expect(bad).toEqual([]);
  }, 120_000);
}

// ---------------------------------------------------------------- the player
const playerWorld = (at: Vec3, extra: Solid[]) => {
  const r = rig(at, { level: flatLevel(extra) });
  r.sim.step(emptyInput(), FIXED_DT);
  return r;
};
type PR = ReturnType<typeof playerWorld>;
const phaseEnd: Site<PR> = {
  name: '4 the player: phaseEnd (a Phase step ending over a chip)',
  r: BODY_R,
  h: STAND_HEIGHT,
  build: (extra) => playerWorld({ x: 0, y: 0, z: -6 }, extra),
  phys: (w) => w.sim.physics,
  site: (w) => (priv(w.p.body).phaseEnd({ x: 0, z: 1 }, w.sim.physics, w.sim.context(emptyInput(), FIXED_DT)) as Vec3 | null) ?? null,
};
const STEP = () => ({ id: 7690, box: box3(-1, 0, 0.3, 1, 0.2, 1.5), material: 'stone' }) as Solid;
const skimStepUp: Site<PR> = {
  name: "5 the player: the motor's own step-up (skimStepUp onto a 0.2 m lip with a chip on it)",
  r: BODY_R,
  h: STAND_HEIGHT,
  // (the chips go in after his warm-up step — a chip at the lip's height inside his standing box would push him off the
  //  spawn — and at the lip's top, a hair under his feet: a 25 mm chip there is inside his body's box, so the site's own
  //  clearance check refuses it too; the 0.5 mm chip is refused by the cap probe alone)
  build: (extra) => {
    const w = playerWorld({ x: 0, y: 0, z: 0 }, [STEP()]);
    for (const c of extra) {
      c.box.min.y -= 0.001;
      c.box.max.y -= 0.001;
      w.sim.physics.addSolid(c);
    }
    return w;
  },
  phys: (w) => w.sim.physics,
  site: (w) => {
    const m = priv(w.p.body);
    const from = { ...w.p.body.pos };
    return m.skimStepUp(from, { x: 0, z: 6 }) ? { ...w.p.body.pos } : null;
  },
};

// ---------------------------------------------------------------- the master, the bandit planner, the wisp
const masterWorld = (extra: Solid[]) => {
  const r = rig({ x: 20, y: 0, z: 20 }, { level: flatLevel(extra) });
  const kit = createCombatKit();
  const sp = { id: 50, kind: 'shogun', boss: 'shogun', pos: { x: 0, y: 0, z: -3 }, yaw: 0, groupId: 9 } as EnemySpawn;
  const m = createShogunMaster(sp, r.sim.level, { shuriken: kit.shuriken } as never);
  r.sim.add(m);
  r.sim.step(emptyInput(), FIXED_DT);
  return { r, m };
};
type MW = ReturnType<typeof masterWorld>;
const dashFoot: Site<MW> = {
  name: "14 the master: dashFoot (a footprint on his dash's line)",
  r: MR,
  h: MH,
  build: masterWorld,
  phys: (w) => w.r.sim.physics,
  site: (w) => {
    const ctx = w.r.sim.context(emptyInput(), FIXED_DT);
    const res = priv(w.m).dashFoot(ctx, 0, 0, 0);
    return res === 'none' ? { x: 0, y: priv(w.m).dashFootY as unknown as number, z: 0 } : null;
  },
};
const flatWorld = (extra: Solid[]) => rig({ x: 20, y: 0, z: 20 }, { level: flatLevel(extra) });
type FW = ReturnType<typeof flatWorld>;
const plannerCell: Site<FW> = {
  name: "19 the bandits' and the King's planner: cell() (a route cell over a chip)",
  r: 0.35 * 0.95,
  h: 1.7,
  build: flatWorld,
  phys: (w) => w.sim.physics,
  site: (w) => {
    const c = new GroundPlanner(w.sim.physics, 0.35, 1.7, 0.6).cell(0, 0);
    return c.ok ? { x: c.x, y: c.y, z: c.z } : null;
  },
};
const HOST = { wispInCourt: () => true } as unknown as WispHost;
const wisp: Site<FW> = {
  name: "30 the wisp: ghostSpotOk (planting / rising over a chip)",
  r: WISP.radius,
  h: WISP.height,
  build: flatWorld,
  phys: (w) => w.sim.physics,
  site: (w) => {
    const p = { x: 0, y: w.sim.physics.groundHeight(0, 0, 1).y, z: 0 };
    return ghostSpotOk(w.sim.context(emptyInput(), FIXED_DT), HOST, p) ? p : null;
  },
};

// ---------------------------------------------------------------- the Empress (her real court)
const empressWorld = (extra: Solid[]) => {
  const level = empressCourt();
  level.solids.push(...extra);
  const c = court({ level, playerAt: { x: 0, y: 0, z: -12 } });
  c.step();
  return c;
};
type EW = ReturnType<typeof empressWorld>;
const CANDIDATES: [number, number][] = [[6, -4], [-6, -4], [8, 6], [-8, 6], [0, -8], [10, -2]];
/** A point-check of hers: in a clean court, the first candidate it accepts; then that same point. */
const empressPoint = (name: string, ok: (w: EW, ctx: SimContext, p: Vec3) => Vec3 | null): Site<EW> => ({
  name,
  r: ER,
  h: EH,
  build: empressWorld,
  phys: (w) => w.sim.physics,
  site: (w, ref) => {
    const ctx = w.ctx();
    const pts = ref ? [[ref.x, ref.z] as [number, number]] : CANDIDATES;
    for (const [x, z] of pts) {
      const got = ok(w, ctx, { x, y: w.sim.physics.groundHeight(x, z, 2).y, z });
      if (got) return got;
    }
    return null;
  },
});
const landingOk = empressPoint('24 the Empress: landingOk (her glide target)', (w, ctx, p) => (priv(w.empress).landingOk(ctx, p) ? p : null));
const touchOk = empressPoint('25 the Empress: touchOk (her touchdown)', (w, ctx, p) => (priv(w.empress).touchOk(ctx, p) ? p : null));
const dropColumnOk = empressPoint('26 the Empress: dropColumnOk (her drop destination)', (w, ctx, p) => (priv(w.empress).dropColumnOk(ctx, p.x, p.z, p.y + 3) as Vec3 | null) ?? null);
const footSafe = empressPoint('27 the Empress: footSafe (a dash step)', (w, ctx, p) => (priv(w.empress).footSafe(ctx, p, p.y) ? p : null));
const P = { x: 0, y: 0, z: -5 };
const tryHop: Site<EW> = {
  name: "28a the Empress: tryHop (a hop onto the pillar top, with a chip on it)",
  r: ER,
  h: EH,
  build: empressWorld,
  phys: (w) => w.sim.physics,
  site: (w) => (priv(w.empress).tryHop(w.ctx(), P) ? { ...(priv(w.empress).hopTo as unknown as Vec3) } : null),
};
const hopDown: Site<EW> = {
  name: "28b the Empress: hopDown (from a pillar top down to the floor, over a chip)",
  r: ER,
  h: EH,
  build: empressWorld,
  phys: (w) => w.sim.physics,
  site: (w) => {
    const e = w.empress as unknown as { pos: Vec3 };
    e.pos = { x: -4, y: 3, z: 10 }; // (on the pillar at (−4, 10), top 3)
    return priv(w.empress).hopDown(w.ctx(), P) ? { ...(priv(w.empress).hopTo as unknown as Vec3) } : null;
  },
};

describe('#470: the ten sites, each through its own function: deleting its onCap call fails its row', () => {
  for (const s of [phaseEnd, skimStepUp] as Site<PR>[]) check(s);
  check(dashFoot);
  for (const s of [plannerCell, wisp]) check(s);
  for (const s of [landingOk, touchOk, dropColumnOk, footSafe, tryHop, hopDown]) check(s);
});

describe("#470: onCapAt's broad phase", () => {
  const CAP = () => ({ id: 7801, box: box3(-0.5, 0, -0.5, 0.5, 1, 0.5), material: 'stone', slideTop: true }) as Solid;
  it('one flagged cap: 10,000 poses not over it probe nothing and answer false; poses over it within reach probe and answer true', () => {
    const w = flatWorld([CAP()]);
    const ph = w.sim.physics;
    let n0 = CAP_PROBES.n;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < 10_000; i++) {
      let x = 0, z = 0;
      while (Math.abs(x) < 1.0 && Math.abs(z) < 1.0) { x = rnd() * 40; z = rnd() * 40; }
      expect(onCap(ph, { x, y: ph.groundHeight(x, z, 5).y, z }, 0.35, 1.7)).toBe(false);
    }
    expect(CAP_PROBES.n - n0).toBe(0);
    // over it, feet on its top (1.0) and a little above: probed, true; far above its top (out of reach): no probe, false
    n0 = CAP_PROBES.n;
    for (const [x, z] of [[0, 0], [0.3, -0.2], [-0.6, 0.6]]) expect(onCap(ph, { x, y: 1.0, z }, 0.35, 1.7)).toBe(true);
    expect(CAP_PROBES.n - n0).toBe(3);
    n0 = CAP_PROBES.n;
    expect(onCap(ph, { x: 0, y: 4, z: 0 }, 0.35, 1.7)).toBe(false);
    expect(CAP_PROBES.n - n0).toBe(0);
  });
  it('a flagged DYNAMIC piece (a lifting bar) moved away and back: the answer follows it on the same step; removed: false', () => {
    const w = flatWorld([]);
    const ph = w.sim.physics;
    const bar = { id: 7802, box: box3(-0.5, 0, -0.5, 0.5, 1, 0.5), material: 'wood', slideTop: true } as Solid;
    ph.setDynamicSolids([bar]);
    const at = { x: 0, y: 1, z: 0 };
    expect(onCap(ph, at, 0.35, 1.7)).toBe(true);
    for (const k of ['min', 'max'] as const) bar.box[k].x += 10; // (moved in place, as a lift moves)
    expect(onCap(ph, at, 0.35, 1.7)).toBe(false);
    expect(onCap(ph, { x: 10, y: 1, z: 0 }, 0.35, 1.7)).toBe(true);
    for (const k of ['min', 'max'] as const) bar.box[k].x -= 10;
    expect(onCap(ph, at, 0.35, 1.7)).toBe(true);
    ph.setDynamicSolids([]);
    expect(onCap(ph, at, 0.35, 1.7)).toBe(false);
  });
  it('a flagged STATIC piece added at runtime (addSolid) is seen on the next call', () => {
    const w = flatWorld([]);
    const ph = w.sim.physics;
    expect(onCap(ph, { x: 3, y: 1, z: 3 }, 0.35, 1.7)).toBe(false);
    ph.addSolid({ id: 7803, box: box3(2.5, 0, 2.5, 3.5, 1, 3.5), material: 'stone', slideTop: true } as Solid);
    expect(onCap(ph, { x: 3, y: 1, z: 3 }, 0.35, 1.7)).toBe(true);
  });
});
