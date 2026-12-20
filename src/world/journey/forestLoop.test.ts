// THE FOREST LOOP (the user: the snow road through the new loop, the old shortcut closed by bamboo; the lead's ruling (A)):
// on the finished level (`buildJourney`), seed 1 by default, seeds 1–3 in the long form. The two new ambushes F4 / F5 (ids
// 2310–2315, groups 301 / 302, applied late: nothing on main renumbers), F3's named moves (its hides and its fight square),
// the lead's spacing rules, the palisade (its top out of reach, ≥ 1.5 m off the loop road, no wedge gap), and a real body
// never stuck round the palisade and the bench's shelf (the whole loop's length in the long form). The walks that spring
// each group are forestLoopWalk.test.ts.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { loopParts } from './forestLoop.testkit';
import { bodySurvey } from '../bodySurvey';
import { chainArc, chainOf } from '../shrines';
import { dropWithin, FOREST_LOOP, LOOP_LINE } from './forestLoop';
import { LEG4_LOOP_SHELF } from '../relief.draft';
import { FOREST_PURSUIT_PATH, LEG4 } from './leg4';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3] : [1];
/** THE NO-DROP RULE's NAMED EXCEPTIONS (the lead's ruling): F1 and F2, main's own ambushes, pinned per seed at their present
 *  worst drop (m) within 10 m and within 5 m — the trigger's disc, then each hide in order. Every other ambush passes it. */
const EXEMPT: Record<string, Record<number, { trigger: [number, number]; hides: [number, number][] }>> = {
  F1: {
    1: { trigger: [3.11, 2.66], hides: [[0.2, 0.2], [1.47, 0.87], [0.28, 0.11]] },
    2: { trigger: [3.4, 2.73], hides: [[0.28, 0.28], [1.6, 0.91], [0.86, 0.81]] },
    3: { trigger: [3.78, 2.67], hides: [[0.39, 0.39], [2.09, 1.04], [1.17, 1.12]] },
  },
  F2: {
    1: { trigger: [0.91, 0.27], hides: [[2.02, 1.0], [1.69, 1.51], [1.43, 0.53]] },
    2: { trigger: [1.11, 0.39], hides: [[1.95, 0.97], [1.5, 1.32], [1.3, 0.53]] },
    3: { trigger: [1.0, 0.34], hides: [[1.93, 0.92], [1.62, 1.44], [1.24, 0.53]] },
  },
};
const KIT_LIP = 6.7; // Phase's lip reach (the lead's lip rule)


describe('the forest loop: F4 / F5, F3 moved, the palisade, nobody stuck', () => {
  for (const seed of SEEDS) {
    const L = buildJourney(seed);
    const { leg4, loop } = loopParts(L);
    const ch = chainOf(LOOP_LINE.map(([x, y, z]) => ({ x, y, z })));
    const shrine = LEG4.shrines.village;
    const groupOf = (id: number) => L.spawns.enemies.find((e) => e.id === id)!.groupId;
    const f3 = leg4.squads.find((s) => s.key === 'F3')!;
    const f3Group = L.spawns.enemies.find((e) => Math.hypot(e.pos.x - f3.members[0].pos.x, e.pos.z - f3.members[0].pos.z) < 0.01)!.groupId;
    const groups = [
      { key: 'F3', group: f3Group, sq: f3, fight: leg4.checks.fights.find((f) => f.key === 'F3')! },
      ...loop.squads.map((sq) => ({ key: sq.key, group: 0, sq, fight: loop.checks.fights.find((f) => f.key === sq.key)! })),
    ];

    it(`seed ${seed}: F4 and F5 spawn as ninjas 2310–2315 in groups 301 / 302, phantoms, each an ambush of radius ${FOREST_LOOP.radius}; F3 keeps its ids and group`, () => {
      const ids = L.spawns.enemies.filter((e) => e.id >= FOREST_LOOP.ninja && e.id < FOREST_LOOP.ninja + 6);
      expect(ids.map((e) => e.id).sort((a, b) => a - b)).toEqual([2310, 2311, 2312, 2313, 2314, 2315]);
      for (const e of ids) {
        expect(e.class).toBe('phantom');
        expect(e.ambush!.radius).toBe(FOREST_LOOP.radius);
      }
      expect(new Set(ids.slice(0, 3).map((e) => groupOf(e.id)))).toEqual(new Set([FOREST_LOOP.group]));
      expect(new Set(ids.slice(3).map((e) => groupOf(e.id)))).toEqual(new Set([FOREST_LOOP.group + 1]));
      // F3: three phantoms, one group, its hides at the named move's new posts
      const moved = leg4.checks.f3Moved!;
      const f3e = L.spawns.enemies.filter((e) => e.groupId === f3Group);
      expect(f3e).toHaveLength(3);
      for (const [i, h] of moved.to.entries()) expect(Math.hypot(f3e[i].pos.x - h.x, f3e[i].pos.z - h.z)).toBeLessThan(0.01);
      // F3's fight square: moved south (a named move), 12 × 12 kept, its north edge clear of the palisade
      const fm = loop.checks.f3FightMoved!;
      expect(fm.to.z).toBeLessThan(fm.from.z);
      expect(fm.to.z + 6).toBeLessThanOrEqual(loop.checks.palisade!.box.min.z);
      console.log(`FOREST LOOP seed ${seed}: F3 group ${f3Group} ids ${f3e.map((e) => e.id).join(',')} hides ${moved.from.map((h) => `(${h.x.toFixed(1)}, ${h.z.toFixed(1)})`).join(' ')} → ${moved.to.map((h) => `(${h.x.toFixed(1)}, ${h.z.toFixed(1)})`).join(' ')}; fight square (${loop.checks.f3FightMoved?.from.x.toFixed(2)}, ${loop.checks.f3FightMoved?.from.z.toFixed(2)}) → (${loop.checks.f3FightMoved?.to.x.toFixed(2)}, ${loop.checks.f3FightMoved?.to.z.toFixed(2)}); F4 / F5 ${ids.map((e) => `${e.id} g${groupOf(e.id)} (${e.pos.x.toFixed(1)}, ${e.pos.z.toFixed(1)})`).join(', ')}`);
    });

    it(`seed ${seed}: the lead's rules — triggers on the road, F4 / F5's ≥ 24 m from every other group's post; each trigger's edge ≥ 6 m short of its hides; fight grounds ≥ 25.5 m from every other group's post; F4 / F5 ≥ 25 m from the Village shrine and outside the loop`, () => {
      const lines: string[] = [];
      for (const g of groups) {
        const at = g.sq.members[0].ambush!.at;
        const others = groups.filter((o) => o !== g).flatMap((o) => o.sq.members.map((m) => m.pos));
        const near = Math.min(...others.map((p) => Math.hypot(p.x - at.x, p.z - at.z)));
        const edge = Math.min(...g.sq.members.map((m) => Math.hypot(m.pos.x - at.x, m.pos.z - at.z))) - g.sq.members[0].ambush!.radius;
        const fightNear = Math.min(...others.map((p) => Math.hypot(p.x - g.fight.x, p.z - g.fight.z)));
        lines.push(`${g.key}: trigger (${at.x.toFixed(1)}, ${at.z.toFixed(1)}) on the road ${chainArc(ch, at.x, at.z).d.toFixed(2)} m; nearest other post ${near.toFixed(1)} m; hides ${edge.toFixed(1)} m beyond its edge; fight (${g.fight.x.toFixed(1)}, ${g.fight.z.toFixed(1)}) ${fightNear.toFixed(1)} m from the nearest other post`);
        expect(edge).toBeGreaterThanOrEqual(6);
        expect(fightNear).toBeGreaterThanOrEqual(25.5);
        if (g.key !== 'F3') {
          expect(chainArc(ch, at.x, at.z).d).toBeLessThan(0.1);
          expect(near).toBeGreaterThanOrEqual(FOREST_LOOP.triggerPosts);
          for (const p of [at, ...g.sq.members.map((m) => m.pos)]) expect(Math.hypot(p.x - shrine.x, p.z - shrine.z)).toBeGreaterThanOrEqual(FOREST_LOOP.shrineClear);
          // outside the loop (its line closed into a polygon)
          for (const m of g.sq.members) {
            let inside = false;
            for (let i = 0, j = LOOP_LINE.length - 1; i < LOOP_LINE.length; j = i++) {
              const [ax, , az] = LOOP_LINE[i];
              const [bx, , bz] = LOOP_LINE[j];
              if (az > m.pos.z !== bz > m.pos.z && m.pos.x < ((bx - ax) * (m.pos.z - az)) / (bz - az) + ax) inside = !inside;
            }
            expect(inside).toBe(false);
          }
        }
      }
      console.log(`FOREST LOOP seed ${seed}:\n  ${lines.join('\n  ')}`);
    });

    it(`seed ${seed}: the white assassins' pursuit (contract #406) — all 15 forest phantoms (F1–F5) pursue along the forest road's drawn pieces in walking order (${FOREST_PURSUIT_PATH.join(', ')}), each naming exactly one of the level's paths with ≥ 2 points; joined end to end they run the whole forest road, every trigger and hide within 25 m of the line`, () => {
      const forest = L.spawns.enemies.filter((e) => [2200, 2201, 2202, 2203, 2204, 2205, 2206, 2207, 2208, 2310, 2311, 2312, 2313, 2314, 2315].includes(e.id));
      expect(forest).toHaveLength(15);
      const amb = (e: (typeof forest)[number]) => e.ambush!;
      for (const e of forest) {
        expect(amb(e).pursue).toBe(true);
        expect(amb(e).pursuePath).toEqual(FOREST_PURSUIT_PATH);
      }
      const line: { x: number; y: number; z: number }[] = [];
      for (const id of FOREST_PURSUIT_PATH) {
        const ps = (L.paths ?? []).filter((p) => p.id === id);
        expect(ps, id).toHaveLength(1);
        expect(ps[0].points.length).toBeGreaterThanOrEqual(2);
        line.push(...ps[0].points);
      }
      const pc = chainOf(line);
      const far = Math.max(...forest.flatMap((e) => [chainArc(pc, amb(e).at.x, amb(e).at.z).d, chainArc(pc, e.pos.x, e.pos.z).d]));
      expect(far).toBeLessThan(25);
      console.log(`FOREST LOOP seed ${seed}: pursuit line ${FOREST_PURSUIT_PATH.length} pieces, ${line.length} points (${line[0].x}, ${line[0].z}) → (${line[line.length - 1].x}, ${line[line.length - 1].z}); farthest trigger or hide ${far.toFixed(1)} m from it; groups ${[...new Set(forest.map((e) => e.groupId))].join(', ')}`);
    });

    it(`seed ${seed}: THE NO-DROP RULE (the lead's) — no standable ground more than ${FOREST_LOOP.drop.depth} m lower within ${FOREST_LOOP.drop.reach} m of a road ambush's trigger disc or any of its hides: F3, F4, F5 and every future ambush (F1 and F2 exempt by name, pinned at their present drops); F4 / F5's hides ${FOREST_LOOP.hideBeyond} m or less beyond the trigger's edge; F4's hides on the bench's shelf, ${FOREST_LOOP.cutClear} m off its cut faces`, () => {
      const hf = new Heightfield(L.terrain);
      const h = (x: number, z: number) => hf.height(x, z);
      const all = [...leg4.squads.filter((sq) => /^F[1-3]$/.test(sq.key)), ...loop.squads];
      const lines: string[] = [];
      for (const sq of all) {
        const at = sq.members[0].ambush!.at;
        const t = dropWithin(h, at.x, at.z, sq.members[0].ambush!.radius, FOREST_LOOP.drop.reach, h(at.x, at.z)).drop;
        const hs = sq.members.map((m) => dropWithin(h, m.pos.x, m.pos.z, 0, FOREST_LOOP.drop.reach, h(m.pos.x, m.pos.z)).drop);
        lines.push(`${sq.key}: trigger ${t.toFixed(2)} m, hides ${hs.map((d) => d.toFixed(2)).join(' / ')} m`);
        // F1 AND F2 (groups 260 / 261, main's own) ARE EXEMPT BY NAME — the lead's ruling: they stay where they are, PINNED at
        // their present worst drops within 10 m and within 5 m (so neither can deepen or come nearer). Banks, not pits: their
        // worst lies at the 10 m edge (9.8–10.0 m out) and within 5 m at most 2.73 m. The boss coder's fighter rows on
        // d3794e06 (20 seeds, 6 pips): leashed F1 0.00 / F2 0.40 pips, pursuing 0.75 / 0.70, 0 deaths at either.
        const pin = EXEMPT[sq.key]?.[seed];
        if (pin) {
          const t5 = dropWithin(h, at.x, at.z, sq.members[0].ambush!.radius, 5, h(at.x, at.z)).drop;
          const hs5 = sq.members.map((m) => dropWithin(h, m.pos.x, m.pos.z, 0, 5, h(m.pos.x, m.pos.z)).drop);
          expect(t).toBeLessThanOrEqual(pin.trigger[0] + 0.01);
          expect(t5).toBeLessThanOrEqual(pin.trigger[1] + 0.01);
          hs.forEach((d, i) => expect(d).toBeLessThanOrEqual(Math.max(FOREST_LOOP.drop.depth, pin.hides[i][0]) + 0.01));
          hs5.forEach((d, i) => expect(d).toBeLessThanOrEqual(Math.max(FOREST_LOOP.drop.depth, pin.hides[i][1]) + 0.01));
          continue;
        }
        expect(t).toBeLessThanOrEqual(FOREST_LOOP.drop.depth);
        for (const d of hs) expect(d).toBeLessThanOrEqual(FOREST_LOOP.drop.depth);
      }
      for (const sq of loop.squads) {
        const at = sq.members[0].ambush!.at;
        for (const m of sq.members) expect(Math.hypot(m.pos.x - at.x, m.pos.z - at.z) - FOREST_LOOP.radius).toBeLessThanOrEqual(FOREST_LOOP.hideBeyond + 1e-6);
      }
      const sh = LEG4_LOOP_SHELF;
      for (const m of loop.squads.find((sq) => sq.key === 'F4')!.members) {
        expect(m.pos.x).toBeGreaterThanOrEqual(sh.x0 + FOREST_LOOP.cutClear - 1e-6);
        expect(m.pos.x).toBeLessThanOrEqual(sh.x1 + 1e-6);
        expect(m.pos.z).toBeGreaterThanOrEqual(sh.z0 + FOREST_LOOP.cutClear - 1e-6);
        expect(m.pos.z).toBeLessThanOrEqual(sh.z1 + 1e-6);
      }
      console.log(`FOREST LOOP seed ${seed} drops (≤ ${FOREST_LOOP.drop.depth} m within ${FOREST_LOOP.drop.reach} m):\n  ${lines.join('\n  ')}`);
    });

    it(`seed ${seed}: the palisade — 3 solids across the old road's connector, its top out of reach (the highest ground within 10 m + ${KIT_LIP} + 1.5), ≥ 1.5 m off the loop road, no 0.5–1.4 m gap to another solid`, () => {
      const P = loop.checks.palisade!;
      const pal = L.solids.filter((s) => s.tag === 'forest-palisade');
      expect(pal).toHaveLength(3);
      for (const s of pal) expect(s.box.max.y).toBeCloseTo(P.top, 6);
      // the highest ground within 10 m, sampled on the level itself
      const hf = new Heightfield(L.terrain);
      let gMax = -Infinity;
      for (let x = P.box.min.x - 10; x <= P.box.max.x + 10; x += 0.5)
        for (let z = P.box.min.z - 10; z <= P.box.max.z + 10; z += 0.5) {
          const dx = Math.max(P.box.min.x - x, 0, x - P.box.max.x);
          const dz = Math.max(P.box.min.z - z, 0, z - P.box.max.z);
          if (Math.hypot(dx, dz) <= 10) gMax = Math.max(gMax, hf.height(x, z));
        }
      expect(P.top).toBeGreaterThanOrEqual(gMax + KIT_LIP + 1.5 - 0.01);
      for (const s of pal)
        for (let x = s.box.min.x; x <= s.box.max.x + 1e-9; x += 0.25)
          for (const z of [s.box.min.z, s.box.max.z]) expect(chainArc(ch, x, z).d - FOREST_LOOP.half).toBeGreaterThanOrEqual(1.5 - 1e-6);
      const near = L.solids.filter((s) => !pal.includes(s) && s.box.max.y - s.box.min.y > 1.2 && gap(s, P.box) < 1.4);
      for (const s of near) expect(gap(s, P.box) < 0.5).toBe(true);
      console.log(`FOREST LOOP seed ${seed}: palisade x ${P.box.min.x}…${P.box.max.x} z ${P.box.min.z.toFixed(2)}…${P.box.max.z.toFixed(2)} top ${P.top} (ground within 10 m ≤ ${gMax.toFixed(2)}: slack ${(P.top - gMax - KIT_LIP).toFixed(2)} m); ids ${pal.map((s) => s.id).join(',')}; solids within 1.4 m: ${near.map((s) => `${s.id} ${s.tag}`).join(', ') || 'none'}`);
    });

    it(`seed ${seed}: a real body is never stuck round the palisade and on the bench's shelf${longForm() ? ', and along the whole loop' : ''}`, { timeout: 600000 }, () => {
      const P = loop.checks.palisade!.box;
      const areas = [
        { x0: P.min.x - 3, z0: P.min.z - 3, x1: P.max.x + 3, z1: P.max.z + 3 },
        { x0: -64, z0: 592, x1: -46, z1: 616 },
      ];
      if (longForm())
        for (let i = 1; i < LOOP_LINE.length; i++) {
          const [ax, , az] = LOOP_LINE[i - 1];
          const [bx, , bz] = LOOP_LINE[i];
          areas.push({ x0: Math.min(ax, bx) - 4, z0: Math.min(az, bz) - 4, x1: Math.max(ax, bx) + 4, z1: Math.max(az, bz) + 4 });
        }
      let drops = 0;
      const stuck: string[] = [];
      for (const a of areas) {
        const r = bodySurvey(L, a, 0.5);
        drops += r.drops;
        stuck.push(...r.stuck);
      }
      console.log(`FOREST LOOP seed ${seed}: body survey ${areas.length} areas, ${drops} drops, ${stuck.length} stuck${stuck.length ? `: ${stuck.slice(0, 5).join('; ')}` : ''}`);
      expect(stuck).toEqual([]);
    });
  }
});

function gap(s: Solid, b: { min: { x: number; z: number }; max: { x: number; z: number } }): number {
  const dx = Math.max(b.min.x - s.box.max.x, 0, s.box.min.x - b.max.x);
  const dz = Math.max(b.min.z - s.box.max.z, 0, s.box.min.z - b.max.z);
  return Math.hypot(dx, dz);
}

