// THE JOURNEY, LEG 2 — `journeyProblems` clean on seeds 1–3, and one mutation per rule caught (the lead's approved list,
// 2026-12-19).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { composeLeg2, type ComposedLeg } from './compose';
import type { JourneyCtx, LegStructures } from './types';
import { journeyProblems } from './validate';

const T = { timeout: 300_000 };
const base = composeLeg2(1);

describe('the journey, leg 2: journeyProblems', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: clean`, T, () => {
      const C = seed === 1 ? base : composeLeg2(seed);
      const p = journeyProblems(C.level, C.structures, C.ctx);
      console.log(`JOURNEY seed ${seed}: ${p.length} problems${p.length ? '\n  ' + p.join('\n  ') : ''}`);
      expect(p).toEqual([]);
    });

  /** A mutated copy: `fn` edits the level / structures / ctx; returns the problems. */
  const mut = (fn: (l: Level, s: LegStructures, c: JourneyCtx, C: ComposedLeg) => void) => {
    const l = structuredClone(base.level);
    const s = structuredClone(base.structures);
    const c = { ...base.ctx, info: { ...base.ctx.info } };
    fn(l, s, c, base);
    return journeyProblems(l, s, c);
  };
  const ours = (l: Level, s: LegStructures) => l.solids.filter((q) => q.id >= s.applied!.solids[0] && q.id < s.applied!.solids[1]);
  const group = (s: LegStructures, name: string) => s.checks.buildings.find((b) => b.name === name)!.group;
  const squad = (l: Level, s: LegStructures, key: string) => l.spawns.enemies.filter((e) => e.groupId === s.applied!.groups[key]);
  const moveBox = (b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }, dx: number, dy: number, dz: number) => {
    b.min.x += dx; b.max.x += dx; b.min.y += dy; b.max.y += dy; b.min.z += dz; b.max.z += dz;
  };
  const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), p.join('\n')).toBe(true);

  it('mutations: one per rule', T, () => {
    // 1 budget: 300 more solids
    has(mut((_l, s) => { for (let i = 0; i < 300; i++) s.solids.push({ ...s.solids[0] }); }), /budget: the leg's structures add 4\d\d solids/);
    // 2 complete buildings: H2 loses its top course
    has(mut((l, s) => { const g = group(s, 'H2'); const top = ours(l, s).filter((q) => q.group === g && q.tag === 'village-roof').sort((a, b) => b.box.max.y - a.box.max.y)[0]; l.solids = l.solids.filter((q) => q !== top); }), /building H2: 4 roof courses/);
    // 3 the road: H2's body moved 10 m onto the lane
    has(mut((l, s) => { const g = group(s, 'H2'); for (const q of ours(l, s)) if (q.group === g) moveBox(q.box, 10, 0, 0); }), /building H2: .* from the road's centre line/);
    // 3 the water: the mill moved 3 m north, into the brook
    has(mut((l, s) => { const g = group(s, 'M'); for (const q of ours(l, s)) if (q.group === g && q.tag !== 'waterwheel') moveBox(q.box, 0, 0, 3); }), /building M: .* from water/);
    // 3 trees: a trunk 0.5 m from the well
    has(mut((l, s) => { const w = ours(l, s).find((q) => q.tag === 'well')!.box; l.solids.push({ id: 99901, tag: 'trunk', material: 'wood', shape: 'cylinder', box: box3(w.max.x + 0.5, w.min.y, w.min.z, w.max.x + 1.2, w.max.y + 5, w.min.z + 0.7) }); }), /well .* from a tree trunk/);
    // 4 bridges: the court bridge shortened 1.5 m at its south end
    has(mut((_l, s) => { s.checks.bridges.find((b) => b.name === 'court-bridge')!.box.min.z += 1.5; }), /bridge court-bridge: water .* from its near end/);
    // 4 stones: a middle ford stone removed
    has(mut((_l, s) => { const b = s.checks.stones[0].boxes; b.splice(Math.floor(b.length / 2), 1); }), /the ford stones: .* between stones/);
    // 5 containment: every vertex near a line, one roof course raised to 34 m
    has(mut((l, s, c) => { c.info = { ...c.info, containD: new Float32Array(c.info.containD.length).fill(10) }; const g = group(s, 'H4'); ours(l, s).filter((q) => q.group === g && q.tag === 'village-roof')[4].box.max.y = 34; }), /containment: village-roof .* from a line/);
    // 6 shrines: a J2 blade 8 m from the Hamlet shrine; the Hamlet shrine 5 m off the road
    has(mut((l, s) => { const e = squad(l, s, 'J2')[1]; e.pos = { x: 16, y: 23.5, z: 87 }; }), /shrine Hamlet shrine: enemy \d+ .*(detection reach|sees it)/);
    has(mut((l) => { const c = l.checkpoints.find((q) => q.name === 'Hamlet shrine')!; c.pos.x -= 5; }), /shrine Hamlet shrine: .*(from the road's edge|off the main line)/);
    // 6 the court: its entrance moved to 10 m from the Spur shrine
    has(mut((_l, s) => { s.checks.court!.gate = { x: -22, z: 199 }; }), /Spur shrine: .* from the court's entrance/);
    // 7 enemies: a heavy in J1; J3 moved next to J2; a crate on J3's fight ground; an ambusher behind its trigger; a heavy
    //   on a trunk's top
    has(mut((l, s) => { squad(l, s, 'J1')[0].class = 'heavy'; }), /squad J1: a heavy/);
    has(mut((l, s) => { for (const e of squad(l, s, 'J3')) { e.pos.x = 33; e.pos.z = 127; e.pos.y = 23.6; } }), /squads J2 → J3: .* of road apart/);
    has(mut((l, s) => { const w = ours(l, s).find((q) => q.tag === 'well')!.box; moveBox(w, -8 - w.min.x, 24.1 - 0.3 - w.min.y, 141 - w.min.z); }), /squad J3: its fight ground holds/);
    has(mut((l, s) => { const e = squad(l, s, 'J1').find((q) => q.ambush)!; e.pos = { x: -6, y: 21, z: 52 }; }), /squad J1: ambusher \d+ (is not ahead|.* from its trigger's edge)/);
    has(mut((l, s) => { const e = squad(l, s, 'J3')[0]; l.solids.push({ id: 99902, tag: 'trunk', material: 'wood', shape: 'cylinder', box: box3(e.pos.x - 0.4, e.pos.y - 3, e.pos.z - 0.4, e.pos.x + 0.4, e.pos.y, e.pos.z + 0.4) }); }), /squad J3: enemy \d+ stands on a trunk's top/);
    // 8 the roof line: H3 moved 9 m west (its eave out of a leap)
    has(mut((l, s) => { const g = group(s, 'H3'); for (const q of ours(l, s)) if (q.group === g) moveBox(q.box, 9, 0, 0); }), /the east roof line: .* from H2's eave to H3's/);
    // 9 the face: a pilaster on its run line
    has(mut((l, s) => { const F = s.checks.gap!.face!; const f = ours(l, s).find((q) => q.tag === 'village-fence')!; f.box = box3(F.max.x, s.checks.gap!.road - 0.2, (F.min.z + F.max.z) / 2, F.max.x + 0.3, s.checks.gap!.road + 2, (F.min.z + F.max.z) / 2 + 0.3); }), /the gap's face: 1 solid\(s\) on its run line/);
    // 10 perches: the well raised beside the archer; the court moved to the bridge
    has(mut((l, s) => { const a = l.spawns.enemies.find((e) => e.groupId === s.applied!.groups.J2 && e.class === 'archer')!; const w = ours(l, s).find((q) => q.tag === 'well')!.box; moveBox(w, a.pos.x + 8 - w.min.x, 0, a.pos.z - w.min.z); w.max.y = a.pos.y + 0.5; }), /well \d+: a perch .* from archer/);
    has(mut((_l, s) => { const br = s.checks.bridges.find((b) => b.name === 'court-bridge')!.box; s.checks.court!.box.min.z = br.max.z + 0.5; }), /from the court's ward line/);
  });
});

describe('the journey: nothing hangs in the air (the player report: a flag line floating by a ruined bridge)', () => {
  it("the gap's flag line is strung post to post; a line hung mid-gap and a banner off its wall are caught", T, () => {
    const L = base.level;
    const flags = L.decor.filter((d) => d.leg === 2 && d.kind === 'routeMarker' && d.tag === 'flags');
    expect(flags.length).toBe(1);
    const f = flags[0];
    const posts = L.solids.filter((q) => q.leg === 2 && q.tag === 'broken-bridge-post');
    expect(posts.length).toBe(2);
    console.log(`JOURNEY leg 2 gap flags: (${f.pos.x.toFixed(2)}, ${f.pos.y.toFixed(2)}, ${f.pos.z.toFixed(2)}) span ${(f.scale ?? 1).toFixed(2)} m between posts ${posts.map((q) => `(${((q.box.min.x + q.box.max.x) / 2).toFixed(2)}, ${((q.box.min.z + q.box.max.z) / 2).toFixed(2)}) top ${q.box.max.y.toFixed(2)}`).join(' and ')}`);
    expect(journeyProblems(L, base.structures, base.ctx).filter((q) => /hangs|no wall/.test(q))).toEqual([]);
    const run = (mut: (lv: Level) => void) => { const lv = structuredClone(L); mut(lv); return journeyProblems(lv, base.structures, base.ctx).filter((q) => /hangs|no wall/.test(q)); };
    // the old line: 1 m at the gap's middle
    expect(run((lv) => { const d = lv.decor.find((q) => q.id === f.id)!; d.scale = 1; }).length).toBeGreaterThan(0);
    // Sol: the cord 0.4 m over its stumps (the first fix) — still floating
    expect(run((lv) => { const d = lv.decor.find((q) => q.id === f.id)!; d.pos = { ...d.pos, y: d.pos.y + 0.4 }; }).length).toBe(2);
    // each end lies on its stump's top
    for (const p of posts) expect(Math.abs(p.box.max.y - f.pos.y)).toBeLessThanOrEqual(0.1);
    // a banner 3 m off its wall
    expect(run((lv) => { const b = lv.decor.find((q) => q.leg === 2 && q.kind === 'routeMarker' && q.tag === 'banner')!; b.pos = { ...b.pos, x: b.pos.x + 3 }; }).length).toBeGreaterThan(0);
  });
});
