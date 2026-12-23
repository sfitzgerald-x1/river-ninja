// EVERY SEED BUILDS (the lead's rule: the builder never throws for a placement it cannot make; a level build fails only through
// validators and tests). `buildJourney` on a fixed CI subset — the seeds that threw on main (10, 13, 20, 22, 100) among them —
// and in the LONG FORM (`JOURNEY_LONG=1`) on seeds 1–200 and 1000:
//  - it builds without throwing;
//  - `journeyProblems` for legs 2, 3 and 4: 0 on seeds 1–3; on other seeds LISTED, not yet required (the lead's scoping for
//    this branch: leg 2's seed-dependent ground is its own follow-up);
//  - on seeds 1–3 the search's FIRST pass places F4 and F5 (nothing omitted: byte-identical to main);
//  - every PLACED forest-loop ambush (F3, F4, F5) keeps its rules: the no-drop rule (2 m within 10 m of its trigger's disc and of
//    each hide, exact on the heightfield), its trigger ≥ 24 m from every other group's post, its hides outside the loop;
//  - an OMITTED group is recorded (`checks.forestOmitted`) — the journey's enemy count is then per seed (listed);
//  - a walker on the loop road springs each placed loop group exactly once (CI: one edge; long form: both).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Heightfield } from '../../core/terrain';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { applySaveToLevel } from '../../game/runSave';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { composeLeg2, composeLeg3, composeLeg4 } from './compose';
import { dropWithin, FOREST_LOOP } from './forestLoop';
import { longForm, setFinishedMode } from './mode';
import { journeyProblems } from './validate';

/** LEG 3's ROSTER, by spawn id (Sol's round 2 on #425): id → class, group, post (x, z; the height follows the ground). A save
 *  keys its kills by spawn id (`applySaveToLevel`) and credits its heart pips by them: an id must never move to another enemy.
 *  2104 (K3's archer, removed) is RETIRED: no enemy may carry it — a save from before that killed it must remove nothing. */
const LEG3_ROSTER: Record<number, string> = {
  2100: 'phantom g230 (27.0, 311.0)',
  2101: 'archer g231 (38.0, 390.5)',
  2102: 'blade g231 (50.0, 392.0)',
  2103: 'blade g231 (44.0, 394.5)',
  2105: 'blade g232 (40.0, 430.5)',
  2106: 'blade g232 (48.0, 430.5)',
  2107: 'phantom g233 (-3.0, 401.5)',
  // (the far bank and the gates' entry, farBank.ts; 2109 is kept for the ronin)
  2108: 'blade g234 (87.0, 312.0)',
  2110: 'blade g236 (95.5, 386.0)',
  2111: 'blade g236 (98.5, 386.5)',
  2112: 'blade g237 (100.0, 418.5)',
  2113: 'blade g238 (1.7, 267.8)',
  2114: 'blade g238 (8.2, 279.9)',
  2115: 'blade g238 (15.0, 281.0)',
};
/** LEG 2's ROSTER, by spawn id: J1 (group 201) is the guard 2002 and one hidden blade 2003 — its second ambusher 2004 is
 *  RETIRED (the lead's ruling); J2 keeps 2005… (its first member's id explicit), J3 2009 / 2010. */
const LEG2_ROSTER: Record<number, string> = {
  2000: 'blade g200 (-65.3, -51.3)',
  2001: 'blade g200 (-65.3, -53.7)',
  2002: 'blade g201 (-5.5, 55.5)',
  2003: 'blade g201 (6.5, 64.0)',
  2005: 'blade g202 (28.0, 106.0)',
  2006: 'blade g202 (35.0, 116.2)',
  2007: 'blade g202 (37.8, 101.8)',
  2008: 'archer g202 (22.5, 113.5)',
  2009: 'heavy g203 (-8.0, 144.5)',
  2010: 'blade g203 (-11.0, 146.5)',
};
const RETIRED = [2004, 2104];

const CI = [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000];
// (JOURNEY_SEEDS=59,127 runs just those seeds — for a fix's own check)
const PICK = ((globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}).JOURNEY_SEEDS;
const SEEDS = PICK ? PICK.split(',').map(Number) : longForm() ? [...Array.from({ length: 200 }, (_, i) => i + 1), 1000] : CI;
const T = { timeout: 3_600_000 };
const PENDING = /PENDING/;

describe('every journey seed builds, its validators clean, its forest ambushes placed by the rules or omitted and recorded', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}`, T, () => {
      let L: Level;
      expect(() => { L = buildJourney(seed); }).not.toThrow();
      L = buildJourney(seed);
      const parts = JOURNEY_PARTS.get(L)!;
      const leg4 = parts.legs[2];
      const loop = leg4.late?.find((a) => !!a.structures.checks.palisade)?.structures;
      const omitted = [...(leg4.checks.forestOmitted ?? []), ...(loop?.checks.forestOmitted ?? [])];
      // the validators, legs 2–4
      setFinishedMode(true, seed);
      const probs: string[] = [];
      for (const C of [composeLeg2(seed), composeLeg3(seed), composeLeg4(seed)]) probs.push(...journeyProblems(C.level, C.structures, C.ctx, { held: true }).filter((q) => !PENDING.test(q)).map((q) => `leg ${C.structures.leg}: ${q}`));
      setFinishedMode(true, 1);
      // the placed forest-loop groups and their rules
      const hf = new Heightfield(L.terrain);
      const placed = [...leg4.squads.filter((s) => s.key === 'F3'), ...(loop?.squads ?? [])];
      const groupOf = (sq: (typeof placed)[number]) => L.spawns.enemies.find((e) => Math.hypot(e.pos.x - sq.members[0].pos.x, e.pos.z - sq.members[0].pos.z) < 0.01)!.groupId;
      const rule: string[] = [];
      for (const sq of placed) {
        const g = groupOf(sq);
        const at = sq.members[0].ambush!.at;
        const R = sq.members[0].ambush!.radius;
        const tDrop = dropWithin(hf, at.x, at.z, R, FOREST_LOOP.drop.reach, hf.height(at.x, at.z)).drop;
        if (tDrop > FOREST_LOOP.drop.depth) rule.push(`${sq.key}: its trigger drops ${tDrop.toFixed(2)} m within ${FOREST_LOOP.drop.reach} m`);
        for (const m of sq.members) {
          const d = dropWithin(hf, m.pos.x, m.pos.z, 0, FOREST_LOOP.drop.reach, hf.height(m.pos.x, m.pos.z)).drop;
          if (d > FOREST_LOOP.drop.depth) rule.push(`${sq.key}: a hide at (${m.pos.x.toFixed(1)}, ${m.pos.z.toFixed(1)}) drops ${d.toFixed(2)} m`);
        }
        if (sq.key !== 'F3') {
          const near = L.spawns.enemies.filter((e) => e.groupId !== g).reduce((b, e) => Math.min(b, Math.hypot(e.pos.x - at.x, e.pos.z - at.z)), Infinity);
          if (near < FOREST_LOOP.triggerPosts - 0.01) rule.push(`${sq.key}: its trigger ${near.toFixed(1)} m from another group's post`);
        }
      }
      console.log(`SEEDS ${seed}: ${L.spawns.enemies.length} enemies; forest ${placed.map((s) => s.key).join(' ')} (passes ${(loop?.checks.forestPlaced ?? []).map((q) => `${q.key}:${q.pass}`).join(' ')})${omitted.length ? `; OMITTED ${omitted.map((o) => `${o.key} (${o.why.slice(0, 120)})`).join(', ')}` : ''}; problems ${probs.length}${probs.length ? '\n  ' + probs.join('\n  ') : ''}${rule.length ? '\n  ' + rule.join('\n  ') : ''}`);
      if (seed <= 3) {
        expect(probs).toEqual([]);
        expect(omitted).toEqual([]);
        expect((loop?.checks.forestPlaced ?? []).map((q) => `${q.key}:${q.pass}`)).toEqual(['F4:1', 'F5:1']);
        // leg 3's roster, by id
        const rosterOf = (leg: number) => Object.fromEntries(L.spawns.enemies.filter((e) => e.leg === leg).map((e) => [e.id, `${(e as { class?: string }).class ?? e.kind} g${e.groupId} (${e.pos.x.toFixed(1)}, ${e.pos.z.toFixed(1)})`]));
        expect(rosterOf(2)).toEqual(LEG2_ROSTER);
        expect(rosterOf(3)).toEqual(LEG3_ROSTER);
        for (const id of RETIRED) expect(L.spawns.enemies.some((e) => e.id === id), `retired id ${id} carried by an enemy`).toBe(false);
        // a LEGACY save (from before K3's archer left) that killed 2104 and 2106: only 2106 goes; 2104 maps to nothing
        const lv = structuredClone(L);
        const removed = applySaveToLevel(lv, { beaten: [], killed: [2104, 2106], spent: [] });
        expect(removed).toEqual([2106]);
        expect(lv.spawns.enemies.length).toBe(L.spawns.enemies.length - 1);
        // a LEGACY save (from before J1's second ambusher left) that killed 2004 and 2003: only 2003 goes; 2004 maps to nothing
        const lv2 = structuredClone(L);
        expect(applySaveToLevel(lv2, { beaten: [], killed: [2004, 2003], spent: [] })).toEqual([2003]);
        expect(lv2.spawns.enemies.length).toBe(L.spawns.enemies.length - 1);
      } else if (probs.length) console.log(`SEEDS ${seed} OTHER PROBLEMS (listed, not yet required): ${probs.join(' | ')}`);
      expect(rule).toEqual([]);
      // a walker on the loop road springs each placed loop group exactly once (CI: one edge; long form: both — and only on the
      // seeds the walk is affordable for: the CI subset)
      if (!CI.includes(seed)) return;
      const road = leg4.checks.road;
      const all = [...leg4.squads.filter((s) => /^F[1-3]$/.test(s.key)), ...(loop?.squads ?? [])].map(groupOf);
      for (const sq of placed)
        for (const off of longForm() ? [-1.6, 1.6] : [1.6]) {
          const g = groupOf(sq);
          const at = sq.members[0].ambush!.at;
          const near = road.reduce((b, q, i) => (Math.hypot(q.x - at.x, q.z - at.z) < Math.hypot(road[b].x - at.x, road[b].z - at.z) ? i : b), 0);
          const arc = (i: number, j: number) => { let d = 0; for (let n = Math.min(i, j); n < Math.max(i, j); n++) d += Math.hypot(road[n + 1].x - road[n].x, road[n + 1].z - road[n].z); return d; };
          let i0 = near; while (i0 > 0 && arc(i0, near) < 25) i0--;
          let i1 = near; while (i1 < road.length - 1 && arc(near, i1) < 20) i1++;
          const route = road.slice(i0, i1 + 1).map((q, n, a) => {
            const b = a[Math.min(n + 1, a.length - 1)], c = a[Math.max(n - 1, 0)];
            const L2 = Math.hypot(b.x - c.x, b.z - c.z) || 1;
            return { x: q.x + ((b.z - c.z) / L2) * off, z: q.z - ((b.x - c.x) / L2) * off };
          });
          const lv: Level = structuredClone(L);
          lv.spawns.enemies = lv.spawns.enemies.filter((e) => !all.includes(e.groupId) || e.groupId === g);
          const sim = new Sim(lv);
          const springs: number[] = [];
          sim.events.on('ambush', (e) => springs.push(e.groupId));
          const p = createPlayer({ spawn: { x: route[0].x, y: sim.physics.groundHeight(route[0].x, route[0].z).y, z: route[0].z }, yaw: 0 });
          sim.add(p);
          components.spawnEnemies(sim, sim.level);
          for (let t = 0; t < 30; t++) sim.step(emptyInput(), FIXED_DT);
          driveRoute(sim, p, route, { legTimeout: 20 });
          for (let t = 0; t < 120; t++) sim.step(emptyInput(), FIXED_DT);
          console.log(`SEEDS ${seed} walk ${sq.key} (${off} m): springs ${springs.join(', ') || 'none'}`);
          expect(springs.filter((x) => x === g)).toHaveLength(1);
        }
    });
  }
});
