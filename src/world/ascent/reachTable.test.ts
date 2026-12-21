// THE VALIDATORS' REACH TABLE (the lead's ruling (a), rn/world-reach-table): containment takes the larger of the shared
// table (best of 400; `MOTOR_REACH.air` without Phase, `.airPhase` with it, mirrored in src/world/airReach.ts) and the
// movement coder's fixture (rn/movement-maze-fixtures @ 15c9633e, NEVER distances). Phase applies from the Hollow Ronin's
// bell (fort 3's `shrine`) on both layouts. Sol's #451 review: the roof cap passes BELOW hanging obstacles; Phase from the
// bell, not the fort's edge; the hard line's Phase lip by the launch's height over the line's foot; the first three
// stretches pinned by the closure's REACHED SETS against the parent (main ce2f6b65), not by distances alone.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { airReach, airReachPhase, fixtureNever, lipContain, lipReach, lipReachPhase } from '../airReach';
import { buildAscent } from './build';
import { airAcross, CLOSURE_OPTS, phaseZ, REACH, reachClosure } from './closure';
import { reachedPins } from './reachPins.testkit';
import { buildJourney } from './journey';
import { rig } from '../../mechanics/player/testkit';

describe('the reach table', () => {
  // FIRST IN THE FILE, building in the parent script's order (today 1, journey 1, today 2, journey 2, …): `landforms.ts`'s
  // scratch POOL is reused across builds without being cleared, so a build depends on the one before it in the process (main
  // too: journey seed 2 built after today's seed 2 differs in 621 trunk boxes and ~11,600 decor records) — the parent's pins
  // were taken in this order; re-pin both when the pool is cleared per build
  it('THE FIRST THREE STRETCHES: the closure reaches EXACTLY the parent\'s surfaces round forts 1–3 (Phase off), both layouts, seeds 1–3', { timeout: 1_800_000 }, () => {
    const was = CLOSURE_OPTS.phase;
    CLOSURE_OPTS.phase = 'never';
    try {
      for (const seed of [1, 2, 3]) {
        const a = reachedPins(buildAscent(seed));
        const j = reachedPins(buildJourney(seed));
        console.log(`REACHED seed ${seed}: today ${JSON.stringify(a)} | journey ${JSON.stringify(j)}`);
        expect(a).toEqual(PARENT.today[seed]);
        expect(j).toEqual(PARENT.journey[seed]);
      }
    } finally {
      CLOSURE_OPTS.phase = was;
    }
  });
  it('WITHOUT Phase the closure reach is exactly the old one (legs 1–3 cannot move): the fixture never exceeds the shared table × the slack', () => {
    for (let r10 = -120; r10 <= 45; r10++) {
      const rise = r10 / 10;
      for (const onto of ['solid', 'terrain'] as const)
        for (const run of [0, 0.5, 2, 14]) {
          const ru = run >= REACH.runMin ? 14 : 0;
          expect(airAcross(run, rise, onto, false)).toBe(airReach(ru, Math.min(rise, REACH.airRise), onto, 'max') * REACH.slack);
        }
    }
  });
  it('WITH Phase the closure reach is at least the shared Phase row and the fixture, × the slack where the shared row governs', () => {
    for (let r10 = -120; r10 <= 40; r10++) {
      const rise = r10 / 10;
      for (const onto of ['solid', 'terrain'] as const) {
        const a = airAcross(14, rise, onto, true);
        expect(a).toBeGreaterThanOrEqual(airReachPhase(Math.min(rise, REACH.airRise), onto, 'max') * REACH.slack - 1e-9);
        expect(a).toBeGreaterThanOrEqual(airAcross(14, rise, onto, false) - 1e-9);
        if (onto === 'solid') expect(a).toBeGreaterThanOrEqual(fixtureNever(Math.min(rise, REACH.airRise), true) - 1e-9);
      }
    }
    expect(airAcross(14, 0, 'solid', true)).toBeCloseTo(34.99 * 1.05, 2);
  });
  it('the containment lip is the shared lip (and with Phase its launch-0 row) or the fixture where larger: + 4.5 m at 20 m, never 7 m', () => {
    for (const d of [0, 2, 5, 10, 15, 20, 25, 30, 35]) {
      expect(lipContain(d, false)).toBeGreaterThanOrEqual(lipReach(d));
      expect(lipContain(d, true)).toBeGreaterThanOrEqual(Math.max(lipReach(d), lipReachPhase(0, d)));
      expect(lipContain(d, true)).toBeLessThan(7);
    }
    expect(lipContain(20, false)).toBeCloseTo(4.5, 6);
  });
  it("the hard line's Phase lip is read by the launch's height over the line's foot (Sol: 35 m from 2 m below the foot → 7.24 m)", () => {
    expect(lipContain(35, true, -2)).toBeCloseTo(7.24, 6);
    expect(lipContain(35, true, 0)).toBeCloseTo(Math.max(lipReach(35), lipReachPhase(0, 35)), 6);
    for (const rel of [-4, -2, 0, 2, 4, 6]) for (const d of [0, 5, 10, 20, 30, 35]) expect(lipContain(d, true, rel)).toBeGreaterThanOrEqual(lipReachPhase(rel, d) - rel - 1e-9);
  });
  it("Phase starts at the Hollow Ronin's BELL (fort 3's shrine) on both layouts: today z 144.5", () => {
    const j = buildJourney(1);
    const a = buildAscent(1);
    const fa = a.forts.find((f) => f.id === 3)!;
    const fj = j.forts.find((f) => f.id === 3)!;
    expect(fa.shrine).toBeDefined();
    expect(phaseZ(a)).toBe(fa.shrine!.z);
    expect(phaseZ(a)).toBeCloseTo(144.5, 6);
    expect(phaseZ(j)).toBe(fj.shrine ? fj.shrine.z : fj.bounds.max.z);
    console.log(`Phase from z ${phaseZ(j)} (journey; fort 3 ${fj.bounds.min.z}…${fj.bounds.max.z}) / ${phaseZ(a)} (today; fort 3 ${fa.bounds.min.z}…${fa.bounds.max.z})`);
  });
  it("UNDER A ROOF HE CROUCHES (Sol's re-read of #451): the real player sneaks under a roof 1.65 m over the ground and stands where it drops away; the closure reaches the same place, and not past a wall to the roof or under a roof too low to crouch under", () => {
    // Sol's repro: one roof (underside 1.65 over the entrance), the ground falling 0.45 m from z 1 to z 4 under it
    const height = (_x: number, z: number) => -0.45 * Math.min(1, Math.max(0, (z - 1) / 3));
    const roof = { id: 1, box: box3(-10, 1.65, 0, 10, 1.95, 25), material: 'wood', tag: 'roof' } as Solid;
    const mk = (solids: Solid[]): Level => ({
      terrain: terrainFromFn(-60, -60, 1, 121, 121, height), zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
      spawns: { player: { x: 0, y: 0, z: -3.5 }, playerYaw: 0, enemies: [] }, solids,
    }) as unknown as Level;
    // THE REAL PLAYER: forward + sneak at yaw 0 for 240 steps, then released for 30: grounded and standing past z 4.5
    const r = rig({ x: 0, y: 0, z: -3.5 }, { level: (l) => Object.assign(l, mk([roof]), { name: l.name, bounds: l.bounds, backdrop: l.backdrop }) });
    r.run(240, { down: ['forward', 'sneak'], yaw: 0 });
    r.run(30, {});
    console.log(`CROUCH real player: (${r.p.pos.x.toFixed(3)}, ${r.p.pos.y.toFixed(3)}, ${r.p.pos.z.toFixed(3)}) grounded ${r.p.motor.grounded}`);
    expect(r.p.motor.grounded).toBe(true);
    expect(r.p.pos.z).toBeGreaterThanOrEqual(4.5);
    expect(Math.abs(r.p.pos.y + 0.45)).toBeLessThan(0.01);
    // THE CLOSURE, in Sol's domain: a reached node at z ≥ 4.5 on the ground at − 0.45
    const reached = (L: Level) => {
      const cl = reachClosure(L, { x0: -2, z0: -8, x1: 2, z1: 15 }, [{ x: 0, y: 0, z: -3.5 }]);
      return cl.nodes.some((n, i) => cl.reached[i] && n.z >= 4.5 && Math.abs(n.y + 0.45) < 0.01);
    };
    expect(reached(mk([roof]))).toBe(true);
    // a wall from the ground to the roof across the entrance: no way in (the sealed-wall rejection unchanged)
    expect(reached(mk([roof, { id: 2, box: box3(-10, -1, 0, 10, 1.65, 0.5), material: 'stone', tag: 'wall' } as Solid]))).toBe(false);
    // a roof too low to crouch under (0.9 m over the entrance's ground: under CROUCH_HEIGHT 1.05): no way in
    expect(reached(mk([{ ...roof, box: box3(-10, 0.9, 0, 10, 1.2, 25) } as Solid]))).toBe(false);
  });
  it('an OPEN roof over the landing: the flight passes BELOW a hanging beam (Sol\'s fixture); a wall to the roof still stops it', () => {
    // a 1 m launch ledge, a 6 m pit (20 m deep: no way round or out), the landing ground beyond; an open-sided roof over the
    // pit and the landing (underside 3.0), a beam hanging from it over the pit (underside 2.2)
    const terrain = terrainFromFn(-10, -10, 1, 40, 21, (x) => (x > 4 && x < 10 ? -20 : 0));
    const mk = (extra: Solid[]): Level => ({
      terrain, zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
      spawns: { player: { x: 0, y: 1, z: 0 }, playerYaw: 0, enemies: [] },
      solids: [
        { id: 1, box: box3(-4, -1, -3, 4, 1, 3), material: 'stone' } as Solid,
        { id: 2, box: box3(6, 3.0, -8, 26, 3.3, 8), material: 'wood', tag: 'roof' } as Solid,
        ...extra,
      ],
    }) as unknown as Level;
    const landed = (L: Level) => {
      const cl = reachClosure(L, { x0: -6, z0: -6, x1: 26, z1: 6 }, [{ x: 0, y: 1, z: 0 }]);
      return cl.nodes.some((n, i) => cl.reached[i] && n.x >= 12 && Math.abs(n.z) <= 1 && Math.abs(n.y) < 0.2);
    };
    expect(landed(mk([]))).toBe(true);
    expect(landed(mk([{ id: 3, box: box3(7.5, 2.2, -8, 8, 3.0, 8), material: 'wood', tag: 'beam' } as Solid]))).toBe(true);
    // a wall from the pit's floor to the roof (a hall walled to its roof): no flight
    expect(landed(mk([{ id: 3, box: box3(7.5, -20, -8, 8, 3.0, 8), material: 'stone', tag: 'wall' } as Solid]))).toBe(false);
  });
});

/** The parent's reached sets (main ce2f6b65's closure.ts, the same domains / starts / gates and seals: `reachedPins`). */
const PARENT: { today: Record<number, Record<number, string>>; journey: Record<number, Record<number, string>> } = {"today":{"1":{"1":"e0bcb8f3618c9765:18279","2":"93f34c7c63ef41a6:19155","3":"34b48d26d3da1f98:20127"},"2":{"1":"d40762b0a3b457fa:18277","2":"ca186d0cb8c9d3f2:19040","3":"b0338b963a7577c8:19779"},"3":{"1":"5e4aa4a3e4ed7e81:18252","2":"6302e9db1d0549fd:19099","3":"67953813153db6cd:20134"}},"journey":{"1":{"1":"21d37df13083302f:18685","2":"2c42f7a41918e5e6:15151","3":"59878a6ed225b65c:9440"},"2":{"1":"61e01ad4161a1022:18744","2":"8147fa208453dda6:15192","3":"21a52dcfcc265b59:9516"},"3":{"1":"92f0d772e8d005c8:18704","2":"17c1a0403ad09f46:15202","3":"0bb5cebb333e3b69:9581"}}};
