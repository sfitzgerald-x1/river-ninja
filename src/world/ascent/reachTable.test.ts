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
  // THE PINS ARE FRESH BUILDS' (the lead's 1ec2c632): every level built in its own fresh module state — PARENT by the parent's
  // closure (main ce2f6b65) on the parent's fresh builds, one level per process; CROUCH_PINS by this closure on main bb9cc3a4's
  // fresh builds (`reachPins.repin.test.ts`, REACH_REPIN=1, prints both tables: its crouch-off table equals PARENT exactly).
  // ORDER NO LONGER MATTERS: with the terrain coder's pool fix (`landforms.ts` zeroes a reused buffer; `buildPure.test.ts`) a
  // level is its fresh build whatever was built before it in the process, so this test builds in any order. (The earlier pins
  // for the journey's seed 2 were taken after today's seed 2 in one process, from main's order-dependent build: 18,744 /
  // 15,192 / 9,516 surfaces then, 18,748 / 15,202 / 9,516 fresh.)
  it('THE FIRST THREE STRETCHES: the closure reaches EXACTLY the parent\'s surfaces round forts 1–3 (Phase off), both layouts, seeds 1–3', { timeout: 1_800_000 }, () => {
    const was = CLOSURE_OPTS.phase, wasC = CLOSURE_OPTS.crouch;
    CLOSURE_OPTS.phase = 'never';
    CLOSURE_OPTS.crouch = false; // (the parent's body heights: the crouched body, Sol's third re-read, is the only change — pinned below)
    try {
      for (const seed of [1, 2, 3]) {
        const a = reachedPins(buildAscent(seed));
        const j = reachedPins(buildJourney(seed));
        console.log(`REACHED seed ${seed}: today ${JSON.stringify(a)} | journey ${JSON.stringify(j)}`);
        expect(a).toEqual(PARENT.today[seed]);
        expect(j).toEqual({ ...PARENT.journey[seed], 1: CAMP_PINS.standing[seed], 2: WOOD_PINS[seed], 3: RONIN_PINS.standing[seed] });
      }
      // WITH THE CROUCHED BODY (the default): the same domains; every difference from the parent is a crouch-only place
      CLOSURE_OPTS.crouch = true;
      for (const seed of [1, 2, 3]) {
        const a = reachedPins(buildAscent(seed));
        const j = reachedPins(buildJourney(seed));
        console.log(`REACHED (crouch) seed ${seed}: today ${JSON.stringify(a)} | journey ${JSON.stringify(j)}`);
        if (CROUCH_PINS) {
          expect(a).toEqual(CROUCH_PINS.today[seed]);
          expect(j).toEqual({ ...CROUCH_PINS.journey[seed], 1: CAMP_PINS.crouched[seed], 2: WOOD_PINS[seed], 3: RONIN_PINS.crouched[seed] });
        }
      }
    } finally {
      CLOSURE_OPTS.phase = was;
      CLOSURE_OPTS.crouch = wasC;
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
  for (const drop of [0.45, 0.25, 0])
    it(`UNDER A ROOF HE CROUCHES (Sol's re-reads of #451): the real player sneaks under a roof 1.65 m over the ground ${drop ? `and stands where it drops ${drop} m` : 'on a flat floor, crouched'}; the closure has that floor and reaches it, and not past a wall to the roof or under a roof too low to crouch under`, () => {
      // Sol's repro: one roof (underside 1.65 over the entrance), the ground falling `drop` m from z 1 to z 4 under it (0.25 m:
      // 1.90 m of headroom, under the parent's 1.95 m node rule; flat: 1.65 m, crouched only)
      const height = (_x: number, z: number) => -drop * Math.min(1, Math.max(0, (z - 1) / 3));
      const roof = { id: 1, box: box3(-10, 1.65, 0, 10, 1.95, 25), material: 'wood', tag: 'roof' } as Solid;
      const mk = (solids: Solid[]): Level => ({
        terrain: terrainFromFn(-60, -60, 1, 121, 121, height), zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
        spawns: { player: { x: 0, y: 0, z: -3.5 }, playerYaw: 0, enemies: [] }, solids,
      }) as unknown as Level;
      // THE REAL PLAYER: forward + sneak at yaw 0 for 240 steps, then released for 30: grounded past z 4.5 on the floor at −drop
      const r = rig({ x: 0, y: 0, z: -3.5 }, { level: (l) => Object.assign(l, mk([roof]), { name: l.name, bounds: l.bounds, backdrop: l.backdrop }) });
      r.run(240, { down: ['forward', 'sneak'], yaw: 0 });
      r.run(30, {});
      console.log(`CROUCH drop ${drop}: real player (${r.p.pos.x.toFixed(3)}, ${r.p.pos.y.toFixed(3)}, ${r.p.pos.z.toFixed(3)}) grounded ${r.p.motor.grounded}`);
      expect(r.p.motor.grounded).toBe(true);
      expect(r.p.pos.z).toBeGreaterThanOrEqual(4.5);
      expect(Math.abs(r.p.pos.y + drop)).toBeLessThan(0.01);
      // THE CLOSURE, in Sol's domain: a node at z ≥ 4.5 on the floor at −drop exists AND is reached
      const at = (L: Level) => {
        const cl = reachClosure(L, { x0: -2, z0: -8, x1: 2, z1: 15 }, [{ x: 0, y: 0, z: -3.5 }]);
        const ns = cl.nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.z >= 4.5 && Math.abs(n.y + drop) < 0.01);
        return { made: ns.length, reached: ns.some(({ i }) => cl.reached[i]) };
      };
      const open = at(mk([roof]));
      expect(open.made).toBeGreaterThan(0);
      expect(open.reached).toBe(true);
      // a wall from the ground to the roof across the entrance: no way in (the sealed-wall rejection unchanged)
      expect(at(mk([roof, { id: 2, box: box3(-10, -1, 0, 10, 1.65, 0.5), material: 'stone', tag: 'wall' } as Solid])).reached).toBe(false);
      // a roof too low to crouch under (0.9 m over the entrance's ground: under CROUCH_HEIGHT 1.05): no way in
      expect(at(mk([{ ...roof, box: box3(-10, 0.9, 0, 10, 1.2, 25) } as Solid])).reached).toBe(false);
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

/** The parent's reached sets (main ce2f6b65's closure.ts on its FRESH builds, the same domains / starts / gates and seals: `reachedPins`). */
// (the journey's fort 3 re-pinned on seeds 1–3, both tables, 2026-12-22: leg 3's LESSON was taken out at the user's request and its
// dip levelled (journey/lesson.ts). 79 surfaces lost, 71 new on every seed, all at x 21.5 … 33.5, z 430 … 435.5: the two faces'
// tops, the dip, and the level ground now there. Forts 1 and 2 and today's layout did not move.
// Measured again on main 68b72591, whose ledge outside the Ronin's fort had moved fort 3 too: with the lesson back in, main's own pins come out)
// (fort 1 on today's layout re-pinned, 2026-12-23, both tables: the Bandit King's gate (#668) rose 0.5 m and sheds him; main's search still stands on its lintel from behind the seal, so the exact same counts hold with those nodes 0.5 m higher)
const PARENT: { today: Record<number, Record<number, string>>; journey: Record<number, Record<number, string>> } = {"today":{"1":{"1":"d89a785680d88330:18279","2":"93f34c7c63ef41a6:19155","3":"34b48d26d3da1f98:20127"},"2":{"1":"a1634137b1781db5:18277","2":"ca186d0cb8c9d3f2:19040","3":"b0338b963a7577c8:19779"},"3":{"1":"765ad8c6b69fe41c:18252","2":"6302e9db1d0549fd:19099","3":"67953813153db6cd:20134"}},"journey":{"1":{"1":"21d37df13083302f:18685","2":"2c42f7a41918e5e6:15151","3":"6feba6b5256eef4f:9428"},"2":{"1":"e1a00d6809593126:18748","2":"3fd2718ccbcf12a6:15202","3":"3d3c1ebd042058ef:9432"},"3":{"1":"92f0d772e8d005c8:18704","2":"17c1a0403ad09f46:15202","3":"399f0934ea125f7e:9557"}}};
/** THE GATES' WOOD (#482) round the journey's fort 2, in place of both tables' value there (standing and crouched are the same
 *  set): its trunks stand on 43 / 45 / 47 of the parent's 1 m surfaces on seeds 1 / 2 / 3. Nothing new is reached, and no surface
 *  is cut off: every lost one is a cell whose footing a trunk blocks, with at least 4 of its 8 neighbours still reached. (By exact
 *  sample point 30 / 25 / 19 are new: where a trunk covers a cell's centre the closure samples that cell 0.35 m to one side.) */
/** (since the woods round the Empress's castle: their trunks stand on some of these places; `journey/empressWoods.reach.test.ts` proves it
 *  cell by cell, nothing new is reached and nothing is cut off) */
// (leg 3's FAR BANK, farBank.ts, on top of it — the Mechanics Lead's yes, 2026-12-22: 15062 / 15113 / 15104 with the
// far bank alone → 14894 / 14951 / 14950 with both woods on
// seeds 1 / 2 / 3. Nothing newly reached, every lost cell within 0.6 m of a new trunk: farBank.test.ts asserts both. A statement about
// THIS reach model, which is known to jump shorter than the real player: re-pinned with every fort when the model is corrected)
// (leg 3's FORK in the thousand gates, gatesFork.ts, on top of both — World Construction's yes, 2026-12-23: 14894 / 14951 / 14950 before it. It takes
// three gates and some trees away and adds one gate: 18 / 15 / 13 places come and 15 / 13 / 11 go, each where one of those stood or stands, none inside
// her fort: gatesFork.test.ts holds that on seed 1)
// (ground 1 taken again, 2026-12-23: #705 moved two of its trees over the river, for the view of the den. Six places beside their new and old trunks went, four came where
//  they had stood or beside a new one; all on the ground. Measured on main before and after that commit, without the sakura maze)
// (2026-12-23, #716 autumnPatches: 45 / 51 / 41 places lost on seeds 1–3, 0 gained, every lost cell within 0.82 m of a new trunk; World Construction approved)
// (2026-12-23, #745 maple den switched on: clearing cells at x 48..56.5, z 227..264 re-heighted to y 29.90; net -5 on seed 1 = 6 new summer trunks #3581-#3586 minus 1 uncovered rock (-0.5, 31.06, 194.5); nothing new near fort 2)
// (2026-12-24, #776 Empress's court arched bridge + #795 way to the maple wellspring: +25 / +18 / +17 net on seeds 1–3, standing = crouched, 0 past Fort 2's gate:
//  +13 / +13 / +13 from WOOD_BRIDGE_ON along x -22.15..-17.15, z 197..210 (y 28.1..29.2, nearest 5.2 m south of her gate, Movement Audit 0/10,000 over);
//  +10 / +4 / +4 from DEN_WAY_ON where cleared sightline trunks stood (nearest 31.1..31.9 m from her gate);
//  +2 on seed 1: +1 net from FORK_BANK_ON (#788, terrain at (30.5..35.5, 40.3..41.5, 285.5..287.5) & (54.15, 41.29, 300.85), 86–111 m north of her gate) + 1 from #792 autumn climb bend, all ≥ 86 m away)
// (the same counts since #806, whose bridge rails no longer shed him, and with the campfire, after which later solids have other numbers: by place it takes and gives none here, campfire.reach.test.ts)
// Updated for #861 (Summer Town walled village; EMPRESS_COURT_BRIDGE openEdge:true changes 0 places, bit-identical f6b50912da6cc10c:14884 off vs on):
//   Gained / lost apart inside Fort 2's domain (all at z 156.2..163.5, Summer Town's north wall/roofs, >54 m south of Dragon Empress's gate at z 218.0; 0 gained past her gate, 0 ground walled off):
//   seed 1: +105 gained / -91 lost (net +14, 14884); seed 2: +98 / -92 (net +6, 14923); seed 3: +102 / -92 (net +10, 14936). Guards that nothing north of Summer Town opens a new way toward or past the Empress's gate.
const WOOD_PINS: Record<number, string> = { 1: 'f6b50912da6cc10c:14884', 2: 'a141926b69e23725:14923', 3: 'fcbdb29f3f5886d9:14936' };
/** Fort 3 on the journey with the new valley (the Mechanics Lead's 15274e01): its ground up to z 598 lies in the counted area, and the places that came and went are all in the
 *  river bed before the Hollow Ronin's seal. The same standing and crouched.
 *  Taken again on 2026-12-23 after #490 took out the practice walls on his road: on every seed 79 places gone and 71 new, all at
 *  x 21.5 … 33.5, z 430 … 435.5, the same as on main. The 71 are bare ground where the walls and their dip were, the highest at
 *  y 51.76; the nearest lies 53 m before his gatehouse and over 100 m from his seal, so nothing was added near the fort.
 *  Seed 1 updated for #653 (the fork in the thousand gates — World Construction's yes, 2026-12-23): one point at (63.5, 429.5) shifted 0.35 m
 *  aside at the same height, count unchanged at 9,414; seeds 2 and 3 keep the valley's values above. */
// Updated for #804 (mausoleum): under default slideTops:'stand', all +6,102 extra places (z 523.6..620.8, past the Ronin's seal z 538.1..544.3) are reached by standing on the mausoleum's shedding roof; with slideTops:'none', 0 places lie past his seal (seed 1: 9,357 vs 9,414 off). WARNING: the mausoleum roof's slideTop and its 3.83 m flown margin (Movement Audit, 10,000 tries, 0 over) are all that hold that way past the Ronin's seal shut.
// + #877 (Mourners' graveyard): under default slideTops:'stand', +266/-146 (net +120, 15636), +269/-150 (+119, 15635), +250/-139 (+111, 15643), all at x 86.5..121.5, y 61.8..66.5, z 546.5..579.9 (the graveyard hollow, reached in 'stand' only via #804's shedding mausoleum roof); under slideTops:'none', 0 places lie past the Ronin's seal on seeds 1-3.
// + Watch v2 (Map Edition 11, 7536113b): Fort 3's journey basin adds the 33 m Watch tower, spiral stair, 6 lookout bays, 10.7 m gallery, roof & woods (+824 / +831 / +806 standing surfaces on seeds 1–3; crouched adds under-eave/stair spots); 0 places past seal 3 in Arena Audit cee0f40e on 7536113b (seeds 1–3) & Movement Audit 5700bfb15 / 570e98f8.
const RONIN_PINS: { standing: Record<number, string>; crouched: Record<number, string> } = {
  standing: { 1: '47a8d209b3dbc3a7:16460', 2: 'caafea0f953ff14d:16466', 3: 'f17b85a50b40f923:16449' },
  crouched: { 1: '1d06e72a4a401d7c:16478', 2: 'ff601da24685e518:16484', 3: '3c0e6316fa4981e8:16467' },
};
/** THE WOODS BEHIND THE BANDIT CAMP (#502) round the journey's fort 1, in place of both tables' value there: its trunks stand on 32 /
 *  32 / 33 of the parent's surfaces on seeds 1 / 2 / 3. `journey/campWoods.reach.test.ts` proves it cell by cell: nothing new is
 *  reached, nothing is cut off, every lost one is a cell whose footing a trunk blocks. (Counts under the reach model of 2026-12-22.)
 *  THE ROCK NORTH OF THE KING'S ROAD cut back (`kingRock.ts`, 2026-12-23): with it 155 / 145 / 174 of those surfaces go and 151 / 138 / 168 come on seeds
 *  1 / 2 / 3, every one of them on the cut ground or within 1.4 m of it (x -32.5 to -13.5, z -108.5 to -91); switched off, the values before it.
 *  ITS RIDGE LOWERED, so that it is no blade (`crest` and `trim`): 30 / 29 / 30 of them lie at another height or beside where they were, all on the ridge or
 *  within 1.4 m of it, and the counts stay; with the heights before it, the values before it. */
/** THE BANDIT KING'S GATE (#668, 2026-12-23): posts, leaves and lintel rose 0.5 m and shed the player. Main's search still stands on its lintel from behind the seal, so every count stays identical (18,649 / 18,709 / 18,665 standing; 18,653 / 18,713 / 18,669 crouched) with those nodes 0.5 m higher. */
/** THE SAKURA MAZE before the King's fort (2026-12-23): `journey/sakuraMaze.reach.test.ts` proves it place by place against the level without it. Every place that
 *  goes lies under a piece of the maze's, on ground it changes or on a solid it takes away; every one that comes stands on its own pieces, on that ground, where a solid
 *  gave way, or on a top that sheds the real player, where this search still stands. Nothing is left over, standing or crouched; switched off, the values before it:
 *  the woods' and the gate's above.
 *  THE KING'S WALL AT THE RIVER moved onto the hill behind the moat's mouth (2026-12-23, `KING_WALL`): 18 / 17 / 18 places more on seeds 1 / 2 / 3, by the same proof, nothing left over.
 *  THE CAMPFIRE'S CLEARING in the wood behind the King's fort (2026-12-24): `journey/campfire.reach.test.ts` proves it the same way, 503 / 568 / 492 places lost and 348 / 375 / 320 won,
 *  nothing left over. THE MOAT (#807) came right before it, with 183 / 173 / 180 places more (its own ground, fronts and water: World Terrain), and the railed bridge to the King's
 *  fort with it, which takes 23 standing and 17 crouched on every seed; these values hold all three. After #806 (the bridges' rails no longer shed him) every count is the same
 *  and only the fingerprints are new; so it is after #835 (0.2 m less rail at the bridge's low end). */
// + #861 (Summer Town) on main: -45/-52/-56 standing (-45/-52/-56 crouched) all in the northern edge of Fort 1's domain (0 gained, 0 lost within 60 m of Fort 1; 0 past King's seal under slideTops:'none' on seeds 1-3).
// + #821 (sakura watchtower open + watch-beams): -1 standing, +4 crouched on every seed 1-3 (all on/under the tower's crossbeams, 0 past the King's seal).
const CAMP_PINS: Record<'standing' | 'crouched', Record<number, string>> = {
  standing: { 1: '863117ae08828bb8:18270', 2: '02b11f2bb7fed54d:18258', 3: '20047d60ae8c2eaa:18197' },
  crouched: { 1: 'fdbd415bf68fe8ed:18286', 2: 'd5d02d2a263c8fdc:18274', 3: 'a92d1fc59ad45b87:18213' },
};
/** With the crouched body (default): the same domains, Phase off, from fresh builds (as PARENT). EVERY DIFFERENCE FROM THE PARENT IS A CROUCH PLACE (measured, seeds 1–2): round fort 1 the
 *  ground under the toll bridge (#483 / #484 today, #307 / #308 journey; 1.24 … 1.79 m of headroom): + 10 reached, and the six
 *  the parent reached there are the same cells' nodes moved to the cell's centre (the crouched body now fits there) — net + 4;
 *  round fort 2 (today) the ground under the bridges at (− 30, − 57) (#342 … #346; 1.10 … 1.35 m of headroom): + 30; fort 3
 *  and the journey's forts 2–3: unchanged. Nothing the parent reached is lost. */
const CROUCH_PINS: { today: Record<number, Record<number, string>>; journey: Record<number, Record<number, string>> } | null = {"today":{"1":{"1":"e6a19595ce11f1e3:18283","2":"9fb1082e24366104:19185","3":"34b48d26d3da1f98:20127"},"2":{"1":"4e1c7af8add9f72a:18281","2":"9a0e495e05ff8400:19070","3":"b0338b963a7577c8:19779"},"3":{"1":"162fa53596c4ee4f:18256","2":"faf2a7658ec43313:19129","3":"67953813153db6cd:20134"}},"journey":{"1":{"1":"239d5b82103dd43c:18689","2":"2c42f7a41918e5e6:15151","3":"6feba6b5256eef4f:9428"},"2":{"1":"5777bac17140175f:18752","2":"3fd2718ccbcf12a6:15202","3":"3d3c1ebd042058ef:9432"},"3":{"1":"5a3c49a76cea0e75:18708","2":"17c1a0403ad09f46:15202","3":"399f0934ea125f7e:9557"}}};
