// THE SHOGUN's FORTRESS, STEP 2a (fortress.ts): the outer curtain, G0, the water gate, W0's and the yards' walls, and the
// climb's checkpoint moved with them — on the finished level (`buildJourney`), seed 1 by default, seeds 1–3 in the long form.
// The seal (every piece of the curtain meets the next with no strip; its ends meet the rims; its top out of reach from both
// sides), every new top as a standing place (its lip slack to the protected tops), no wedge and no chimney, the road through
// G0 and the sanmon open, nothing standing inside a wall, the checkpoint's rules, and a real body never stuck round the gates,
// the joints and the water gate's banks.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney } from '../ascent/journey';
import { bodySurvey } from '../bodySurvey';
import { loopRecords } from './forestLoop.testkit';
import { FORTRESS_CAPS_OF } from '../fortressCap';
import { COPINGS_OF } from './palace/copings';
import { FORTRESS } from './fortress';
import { lateBlockProblems } from './lateOrder';
import { LEG4 } from './leg4';
import { longForm } from './mode';
import { oz, ozDeep } from './stretch.testkit';
import { STRETCH_OF } from '../stretch';

// (JOURNEY_SEEDS=… runs those seeds — the lead's rule: the shell is proven on the 12-seed build subset before each of its SHAs)
const PICK = ((globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}).JOURNEY_SEEDS;
const SEEDS = PICK ? PICK.split(',').map(Number) : longForm() ? [1, 2, 3] : [1];
const KIT_LIP = 6.7; // Phase's lip reach (the lead's lip rule); protected tops need + 1.5 of slack beyond it
const REACH = 38; // m: the terrain coder's horizontal reach for the curtain's out-of-reach rule
const TAGS = /^(curtain|curtain-tower|g0-gatehouse|g0-gatehouse-lintel|water-gate|barbican-wall|yard-wall)$/;
const plan = (a: Solid['box'], b: Solid['box']) => Math.hypot(Math.max(a.min.x - b.max.x, 0, b.min.x - a.max.x), Math.max(a.min.z - b.max.z, 0, b.min.z - a.max.z));

describe('the fortress shell, step 2a: the curtain, G0, the water gate, W0 and the yards', () => {
  for (const seed of SEEDS) {
    const L: Level = buildJourney(seed);
    const hf = new Heightfield(L.terrain);
    const shell = L.solids.filter((s) => TAGS.test(s.tag ?? ''));
    const tag = (t: string) => shell.filter((s) => s.tag === t);
    // (the curtain's top as it stands on this level: the higher ground raised it with everything else)
    const wallTop = () => ozDeep(FORTRESS.curtain, L).top;
    /** a slide-off cap lies over this ground: no place to stand, however level the ground under it */
    const capped = (x: number, z: number, y: number) => L.solids.some((s) => s.slideTop && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.min.y <= y && s.box.max.y > y + 0.1);
    // (a wall under a coping — `palace/copings.ts`, and the outer wall's, `fortressCap.ts` — is as high as before: its own box ends 0.3 m lower and the coping carries its top)
    // (only a coping that slides him off: without its flag he could stand on it)
    const caps = new Map([...(COPINGS_OF.get(L) ?? []), ...(FORTRESS_CAPS_OF.get(L) ?? [])].flatMap(([cap, wall]) => {
      const c = L.solids.find((q) => q.id === cap);
      return c?.slideTop ? [[wall, c.box.max.y] as const] : [];
    }));
    const topOf = (s: Solid) => caps.get(s.id) ?? s.box.max.y;
    const above = (s: Solid) => s.box.max.y - hf.height((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
    // THE PALACE's records (the world coder's post-stretch job, `palace/`): its additions come after every late block, and its
    // pieces — the reshaped north line and sanmon among them — are judged by the palace's own validator (its slots and chimneys
    // measured from what each piece stands on): skipped here, as agreed with the world coder
    const palaceRecs = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.by === 'the palace' && r.kind === 'solid' && !r.removed);
    const palace = new Set(palaceRecs.map((r) => r.id as number));
    const palaceAdded = new Set(palaceRecs.filter((r) => r.added).map((r) => r.id as number));
    // (but for the barbican's four walls: the palace only cuts their copings off them, their gaps are still judged here)
    const palaceJudges = (s: Solid) => palace.has(s.id) && s.tag !== 'barbican-wall';

    it(`seed ${seed}: its 21 pieces, one contiguous block of late ids (nothing on main renumbers)`, () => {
      expect([tag('curtain').length, tag('curtain-tower').length, tag('g0-gatehouse').length, tag('g0-gatehouse-lintel').length, tag('water-gate').length, tag('barbican-wall').length, tag('yard-wall').length]).toEqual([3, 5, 2, 1, 1, 4, 5]);
      const all = L.solids;
      L.solids = all.filter((q) => !palaceAdded.has(q.id)); // (the palace's post-stretch additions follow every late block)
      try {
        expect(lateBlockProblems(L, shell)).toEqual([]);
      } finally {
        L.solids = all;
      }
      console.log(`FORTRESS 2a seed ${seed}: ${shell.length} pieces, ids ${Math.min(...shell.map((s) => s.id))} … ${Math.max(...shell.map((s) => s.id))}`);
    });

    it(`seed ${seed}: THE SEAL — the curtain's pieces meet with no strip, its ends meet the rims at its top, and nothing standable within ${REACH} m on either side comes within the lip rule of its top`, () => {
      const C = ozDeep(FORTRESS.curtain, L); // (authored in OLD coordinates: read on the stretched level)
      const runs = tag('curtain').sort((a, b) => a.box.min.x - b.box.min.x);
      const posts = tag('g0-gatehouse').sort((a, b) => a.box.min.x - b.box.min.x);
      const wg = tag('water-gate')[0];
      for (const s of [...runs, ...posts, wg, ...tag('g0-gatehouse-lintel')]) expect(topOf(s)).toBe(C.top);
      // the line: run 0 | G0's post | (the door) | G0's post | run 1 | the water gate | run 2 — each butting the next
      expect(runs[0].box.max.x).toBeCloseTo(posts[0].box.min.x, 6);
      expect(posts[1].box.max.x).toBeCloseTo(runs[1].box.min.x, 6);
      expect(runs[1].box.max.x).toBeCloseTo(wg.box.min.x, 6);
      expect(wg.box.max.x).toBeCloseTo(runs[2].box.min.x, 6);
      for (const s of [...runs, ...posts, wg]) { expect(s.box.min.z).toBeLessThanOrEqual(C.z0 + 1e-6); expect(s.box.max.z).toBeCloseTo(C.z1, 6); }
      // its ends: the rim's rock stands at the curtain's top across its thickness just beyond each end, and every ground under
      // the curtain is below its top (nothing buried, no strip between the wall's end and the rock)
      const across = (x: number) => { let lo = Infinity; for (let z = C.z0; z <= C.z1 + 1e-9; z += 0.25) lo = Math.min(lo, hf.height(x, z)); return lo; };
      const xw = runs[0].box.min.x, xe = runs[2].box.max.x;
      expect(across(xw - 0.05)).toBeGreaterThanOrEqual(C.top - 0.05);
      expect(across(xe + 0.05)).toBeGreaterThanOrEqual(C.top - 0.05);
      // out of reach: every standable ground (slope within the walk limit) within REACH m of the curtain's line, between the
      // rims, on either side, lies ≥ KIT_LIP + 1.5 under its top
      let worst = -Infinity, at = '';
      for (let x = xw; x <= xe; x += 1) for (let z = C.z0 - REACH; z <= C.z1 + REACH; z += 1) {
        if (z > C.z0 - 0.01 && z < C.z1 + 0.01) continue;
        if (hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
        const h = hf.height(x, z);
        if (capped(x, z, h)) continue; // (the rock face's crest, under its cap stones)
        if (h > worst) { worst = h; at = `(${x}, ${z})`; }
      }
      console.log(`FORTRESS 2a seed ${seed}: the curtain x ${xw} … ${xe}; the highest standable ground within ${REACH} m ${worst.toFixed(2)} at ${at}: slack ${(C.top - worst - KIT_LIP).toFixed(2)} m`);
      expect(C.top - worst - KIT_LIP).toBeGreaterThanOrEqual(1.5);
    });

    it(`seed ${seed}: EVERY NEW TOP IS A STANDING PLACE — each below the curtain keeps ≥ 1.5 m of lip slack to every protected top within ${REACH} m; every existing standing top near the curtain and G0 reported`, () => {
      const prot = shell.filter((s) => topOf(s) >= wallTop());
      // (both kinds present, so that a height read wrongly cannot leave this row with nothing to check)
      expect(prot.length).toBeGreaterThan(0);
      expect(prot.length).toBeLessThan(shell.length);
      const rows: string[] = [];
      for (const s of shell.filter((s) => topOf(s) < wallTop())) {
        const near = prot.filter((p) => plan(p.box, s.box) <= REACH);
        if (!near.length) continue;
        const slack = Math.min(...near.map(topOf)) - (topOf(s) + KIT_LIP);
        rows.push(`${s.id} ${s.tag} top ${s.box.max.y} → slack ${slack.toFixed(2)}`);
        expect(slack).toBeGreaterThanOrEqual(1.5);
      }
      // (the existing solids within REACH m of the curtain's and G0's tops, as standing places, for the report)
      const old = L.solids.filter((s) => !shell.includes(s) && above(s) > 0.3 && s.box.max.y < wallTop() && prot.some((p) => plan(p.box, s.box) <= REACH));
      const worst = old.sort((a, b) => b.box.max.y - a.box.max.y).slice(0, 4).map((s) => `${s.id} ${s.tag} top ${s.box.max.y.toFixed(2)} (slack ${(wallTop() - s.box.max.y - KIT_LIP).toFixed(2)})`);
      console.log(`FORTRESS 2a seed ${seed}: new tops — ${rows.join('; ')}\n  the highest existing tops within ${REACH} m: ${worst.join('; ') || 'none'}`);
    });

    it(`seed ${seed}: NO WEDGE, NO CHIMNEY — no gap of 0.5–1.4 m between a new piece and any solid taller than 1.2 m, no two tall faces 1–3.5 m apart facing each other`, () => {
      const out: string[] = [];
      // the gap between two boxes (where they face each other), sampled on a lattice: filled if every sample lies in a third solid
      const filled = (A: Solid['box'], B: Solid['box'], a: Solid, b: Solid): boolean => {
        const x0 = Math.max(Math.min(A.max.x, B.max.x), Math.min(A.min.x, B.min.x) === A.min.x ? Math.min(A.max.x, B.min.x) : Math.min(B.max.x, A.min.x));
        void x0;
        const gx0 = Math.min(A.max.x, B.max.x) < Math.max(A.min.x, B.min.x) ? Math.min(A.max.x, B.max.x) : Math.max(A.min.x, B.min.x);
        const gx1 = Math.min(A.max.x, B.max.x) < Math.max(A.min.x, B.min.x) ? Math.max(A.min.x, B.min.x) : Math.min(A.max.x, B.max.x);
        const gz0 = Math.min(A.max.z, B.max.z) < Math.max(A.min.z, B.min.z) ? Math.min(A.max.z, B.max.z) : Math.max(A.min.z, B.min.z);
        const gz1 = Math.min(A.max.z, B.max.z) < Math.max(A.min.z, B.min.z) ? Math.max(A.min.z, B.min.z) : Math.min(A.max.z, B.max.z);
        const y = Math.max(A.min.y, B.min.y) + 0.5;
        for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
          const x = gx0 + ((gx1 - gx0) * i) / 4, z = gz0 + ((gz1 - gz0) * j) / 4;
          if (!L.solids.some((c) => c !== a && c !== b && x >= c.box.min.x - 1e-6 && x <= c.box.max.x + 1e-6 && z >= c.box.min.z - 1e-6 && z <= c.box.max.z + 1e-6 && c.box.min.y <= y && c.box.max.y >= y)) return false;
        }
        return true;
      };
      // NAMED CHIMNEYS, ACCEPTED BY THE LEAD ON THE MOVEMENT CODER's REAL ROWS (`rn/fortress-shell` c5b2997, seeds 1–3, with
      // and without Phase, 60 tries a row) — each tops out at a standing place that already exists and keeps its lip slack to
      // every protected top:
      // - the farmhouse's north face 3.15–3.43 m from the curtain (its roof, 67.6, is the top: 5.7 m of slack to the curtain's
      //   80): the pair leads only to the roof (1–5 of 60); from the roof's ridge and eave the curtain is 0 of 60 (the highest
      //   stood within 6 m of its line 73.44, 6.56 m under its top); the fuzzer between the faces (net off) confines nobody;
      // - a side gate's two jambs (3 m apart, 1 m of face: W0's wall top, 70, is the top: 3.3 m): they lead onto W0's wall top
      //   (12–42 of 60); from there the curtain and G0 are 0 of 60; nobody is held between them (the W + Space loop's longest
      //   air time 0.85–1.28 s; the fuzzer confines nobody).
      // (The sanmon's existing posts, 72.9 — 0.40 m of slack by the model: the real rows reach neither the curtain nor G0 from
      // any post top; the highest stood within 6 m of the curtain's line 70.05, 10 m under its lip: no raise.)
      const chimneyExempt = (a: Solid, b: Solid) => {
        const house = a.tag === 'curtain' && /^(farm-thatch|village-roof)$/.test(b.tag ?? '') ? b : b.tag === 'curtain' && /^(farm-thatch|village-roof)$/.test(a.tag ?? '') ? a : null;
        if (house) return wallTop() - house.box.max.y - KIT_LIP >= 1.5;
        if (a.tag === 'barbican-wall' && b.tag === 'barbican-wall' && Math.abs(a.box.min.x - b.box.min.x) < 1e-6) return wallTop() - a.box.max.y - KIT_LIP >= 1.5;
        return false;
      };
      for (const a of shell) for (const b of L.solids) {
        if (palaceJudges(a) || palaceJudges(b)) continue; // (the palace's validator judges these)
        if (a === b || above(b) <= 1.2 || b.box.max.y < a.box.min.y || b.box.min.y > a.box.max.y) continue;
        const ox = Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x);
        const oz = Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z);
        const gz = Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z);
        const gx = Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x);
        for (const [o, gp] of [[ox, gz], [oz, gx]] as [number, number][]) {
          if (o <= 0.3) continue; // (faces that do not face each other: a corner, not a slot)
          // (a gap another solid fills — G0's posts between its lintel and the curtain, a run between two pieces — is no slot)
          if (gp > 0 && filled(a.box, b.box, a, b)) continue;
          if (gp >= 0.5 && gp <= 1.4) out.push(`${a.id} ${a.tag} — ${b.id} ${b.tag}: a ${gp.toFixed(2)} m slot over ${o.toFixed(2)} m`);
          else if (gp > 1.4 && gp <= 3.5 && above(a) > 3 && above(b) > 3 && !chimneyExempt(a, b)) out.push(`${a.id} ${a.tag} — ${b.id} ${b.tag}: a ${gp.toFixed(2)} m chimney over ${o.toFixed(2)} m`);
        }
      }
      expect(out).toEqual([]);
    });

    it(`seed ${seed}: THE ROAD — no main path of leg 4 runs into a new piece; no spawn, checkpoint or zone stands inside one`, () => {
      const inside = (x: number, z: number, y: number) => shell.find((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.min.y < y + 2.2 && s.box.max.y > y + 0.3);
      const out: string[] = [];
      for (const p of (L.paths ?? []).filter((q) => q.main && q.leg === 4))
        for (let i = 0; i < p.points.length - 1; i++) {
          const a = p.points[i], b = p.points[i + 1];
          const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
          for (let k = 0; k <= n; k++) { const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n; const s = inside(x, z, hf.height(x, z)); if (s) { out.push(`${p.id} at (${x.toFixed(2)}, ${z.toFixed(2)}): ${s.id} ${s.tag}`); break; } }
        }
      for (const e of L.spawns.enemies) { const s = inside(e.pos.x, e.pos.z, e.pos.y); if (s) out.push(`enemy ${e.id}: inside ${s.id} ${s.tag}`); }
      for (const c of L.checkpoints) { const s = inside(c.pos.x, c.pos.z, c.pos.y); if (s) out.push(`checkpoint ${c.name}: inside ${s.id} ${s.tag}`); }
      for (const z of L.zones) { const cx = (z.box.min.x + z.box.max.x) / 2, cz = (z.box.min.z + z.box.max.z) / 2; const s = inside(cx, cz, z.box.min.y); if (s) out.push(`zone ${z.kind}: centred inside ${s.id} ${s.tag}`); }
      expect(out).toEqual([]);
    });

    it(`seed ${seed}: THE CLIMB's CHECKPOINT (a named move, id kept) — ≥ 3 m clear of every solid, ≥ 10 m from every post, its zone over flight 2 on the walker's line, facing up through the sanmon, a body resumed there stands free`, () => {
      const F = LEG4.climbCheckpoint;
      const cp = L.checkpoints.find((c) => c.name === 'the climb')!;
      expect(Math.hypot(cp.pos.x - F.at[0], cp.pos.z - oz(F.at[1], L))).toBeLessThan(1e-6);
      const clear = Math.min(...L.solids.filter((s) => s.box.max.y > cp.pos.y + 0.2 && s.box.min.y < cp.pos.y + 2.5).map((s) => plan(s.box, { min: cp.pos, max: cp.pos })));
      expect(clear).toBeGreaterThanOrEqual(3);
      const post = Math.min(...L.spawns.enemies.map((e) => Math.hypot(e.pos.x - cp.pos.x, e.pos.z - cp.pos.z)));
      expect(post).toBeGreaterThanOrEqual(10);
      const zone = cp.activateZones![0];
      const flight = (L.paths ?? []).find((p) => p.id === 'climb-flight-2')!;
      expect(flight.points.some((q) => q.x >= zone.min.x && q.x <= zone.max.x && q.z >= zone.min.z && q.z <= zone.max.z) || [0.25, 0.5, 0.75].some((t) => { const a = flight.points[0], b = flight.points[flight.points.length - 1]; const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; return x >= zone.min.x && x <= zone.max.x && z >= zone.min.z && z <= zone.max.z; })).toBe(true);
      expect(cp.yaw).toBeCloseTo(Math.atan2(F.toward[0] - F.at[0], oz(F.toward[1], L) - oz(F.at[1], L)), 2);
      // a hazard return: a body resumed at the checkpoint stands there, free, after a second
      const sim = new Sim(structuredClone(L));
      const p = createPlayer({ spawn: { x: cp.pos.x, y: sim.physics.groundHeight(cp.pos.x, cp.pos.z).y, z: cp.pos.z }, yaw: cp.yaw ?? 0 });
      sim.add(p);
      for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT);
      expect(Math.hypot(p.pos.x - cp.pos.x, p.pos.z - cp.pos.z)).toBeLessThan(0.3);
      expect(Math.abs(p.pos.y - sim.physics.groundHeight(cp.pos.x, cp.pos.z).y)).toBeLessThan(0.3);
      console.log(`FORTRESS 2a seed ${seed}: the climb's checkpoint (${cp.pos.x}, ${cp.pos.y.toFixed(2)}, ${cp.pos.z}): ${clear.toFixed(2)} m clear, ${post.toFixed(1)} m from the nearest post`);
    });

    it(`seed ${seed}: a real body is never stuck — round G0's mouth, W0's side gates, the north line at the sanmon, the curtain's ends and the water gate's banks`, { timeout: 600000 }, () => {
      const step = longForm() ? 0.5 : 1;
      const xw = tag('curtain').sort((a, b) => a.box.min.x - b.box.min.x)[0].box.min.x;
      const xe = tag('curtain').sort((a, b) => b.box.max.x - a.box.max.x)[0].box.max.x;
      const areas = [
        { x0: 19, z0: 674, x1: 33, z1: 688 }, // G0's mouth, both sides
        { x0: 10, z0: 695, x1: 18, z1: 705 }, // W0's west side gate
        { x0: 34, z0: 695, x1: 42, z1: 705 }, // W0's east side gate
        { x0: 20, z0: 714, x1: 36, z1: 723 }, // the north line at the sanmon
        { x0: 63, z0: 674, x1: 84, z1: 688 }, // the water gate's banks
        { x0: xw, z0: 675, x1: xw + 6, z1: 686 }, // the curtain's west end
        { x0: xe - 6, z0: 675, x1: xe, z1: 686 }, // its east end
      ].map((a) => ozDeep(a, L)); // (OLD coordinates, read on the stretched level)
      let drops = 0;
      const stuck: string[] = [];
      for (const a of areas) { const r = bodySurvey(L, a, step); drops += r.drops; stuck.push(...r.stuck); }
      console.log(`FORTRESS 2a seed ${seed}: the body survey (${step} m): ${drops} drops, ${stuck.length} stuck${stuck.length ? ': ' + stuck.slice(0, 6).join(' | ') : ''}`);
      expect(stuck).toEqual([]);
    });
  }
});

describe('the late structures\' exemptions are exactly what they add and remove (Sol\'s review of #434)', () => {
  it('seed 1: no zone is exempted that a late structure neither added nor removes — the kill volume near (6, 680) among them; no position-only exemption', { timeout: 600000 }, () => {
    const L = buildJourney(1);
    const rec = loopRecords(L);
    // (the shell's clears carry `zones: false`: they remove no zone; the loop's clears remove only grass / thicket)
    const bad = L.zones.filter((z) => z.kind !== 'grass' && z.kind !== 'thicket' && rec.zone(z));
    expect(bad.map((z) => `${z.kind} (${((z.box.min.x + z.box.max.x) / 2).toFixed(1)}, ${((z.box.min.z + z.box.max.z) / 2).toFixed(1)})`)).toEqual([]);
    const z680 = oz(680, L); // (OLD coordinates, read on the stretched level)
    const near = L.zones.filter((z) => z.box.min.x <= 6 && z.box.max.x >= 6 && z.box.min.z <= z680 && z.box.max.z >= z680);
    for (const z of near) expect(rec.zone(z), `${z.kind} at (6, 680) exempted`).toBe(false);
    // (and no point is exempted by position alone)
    for (const [x, z] of [[6, 680], [26, 684], [50, 700]] as const) expect(rec.cleared(x, oz(z, L))).toBe(false);
    console.log(`FORTRESS exemptions seed 1: ${near.length} zone(s) at (6, 680) — none exempted; ${L.zones.filter((z) => rec.zone(z)).length} zones exempted, all grass / thicket`);
  });
});

describe("checkpoint 19 'the climb' arms by its zone over flight 2's top — through the player's own checkpoint path (Sol's review of #434, #435)", () => {
  const T = { timeout: 600_000 };
  for (const seed of [1, 2, 3])
    for (const x of [23, 26, 29])
      it(`seed ${seed}: a real player walking up flight 2 at x ${x} arms it once on entering the zone; it becomes his respawn point and hazard-return anchor; with his own trail unusable a fall returns him at it`, T, () => {
        const L = buildJourney(seed);
        const cp = L.checkpoints.find((c) => c.name === 'the climb')!;
        expect(cp.shrine ?? false).toBe(false);
        expect(cp.activateZones?.length).toBe(1);
        const Z = (z: number) => oz(z, L); // (OLD coordinates, read on the stretched level)
        const lv: Level = structuredClone(L);
        lv.spawns.enemies = [];
        // (a small kill volume on W0's landing, off every walking line (x 15…18, z 694…698) — for part (c) only)
        const kvY = new Sim(structuredClone(L)).physics.groundHeight(16.5, Z(696)).y;
        lv.zones.push({ id: 99_999, kind: 'killVolume', box: { min: { x: 15, y: kvY - 1, z: Z(694) }, max: { x: 18, y: kvY + 3, z: Z(698) } } } as Level['zones'][number]);
        const sim = new Sim(lv);
        const start = { x, y: sim.physics.groundHeight(x, Z(702)).y, z: Z(702) };
        const p = createPlayer({ spawn: start, yaw: 0 });
        sim.add(p);
        const events: number[] = [];
        sim.events.on('checkpoint', (e) => events.push(e.id));
        for (let t = 0; t < 30; t++) sim.step(emptyInput(), FIXED_DT);
        const r = driveRoute(sim, p, [{ x, z: Z(702) }, { x, z: Z(709) }, { x, z: Z(714.5) }], { legTimeout: 20 });
        for (let t = 0; t < 30; t++) sim.step(emptyInput(), FIXED_DT);
        console.log(`FORTRESS cp19 seed ${seed} x ${x}: ${r.legs} legs (failure ${r.failure}); checkpoint events ${events.join(', ') || 'none'}; at (${p.body.pos.x.toFixed(2)}, ${p.body.pos.y.toFixed(2)}, ${p.body.pos.z.toFixed(2)})`);
        // (a) armed once, by the zone — the walker never comes within the 3 m radius of its pose (33.5, 713)
        expect(events).toEqual([cp.id]);
        // (b) the respawn point and the motor's hazard-return anchor are its own pose
        expect(p.respawnPoint).toEqual(cp.pos);
        expect((p.body as unknown as { checkpoint?: unknown }).checkpoint).toEqual(cp.pos);
        // (c) the hazard return's search tries the shore and the last safe ground first, then this anchor: with his own
        // trail unusable (moved off the map), a fall into the kill plane returns him at checkpoint 19
        const back: { x: number; y: number; z: number }[] = [];
        sim.events.on('playerReturned', (e) => back.push(e.pos));
        // (his feet put straight into the kill volume — `teleport` would reset his trail)
        const body = p.body as unknown as { pos: { x: number; y: number; z: number }; shore: unknown; lastSafe: unknown };
        const off = { x: 1e5, y: 0, z: 1e5 };
        body.pos.x = 16.5;
        body.pos.z = Z(696);
        body.pos.y = kvY;
        body.shore = { ...off };
        body.lastSafe = { ...off };
        for (let t = 0; t < 10 && !back.length; t++) {
          body.shore = { ...off };
          body.lastSafe = { ...off };
          sim.step(emptyInput(), FIXED_DT);
        }
        expect(back.length).toBe(1);
        const d = Math.hypot(back[0].x - cp.pos.x, back[0].z - cp.pos.z);
        console.log(`FORTRESS cp19 seed ${seed} x ${x}: a fall with no trail returns him at (${back[0].x.toFixed(2)}, ${back[0].y.toFixed(2)}, ${back[0].z.toFixed(2)}), ${d.toFixed(2)} m from checkpoint 19`);
        expect(d).toBeLessThanOrEqual(1.5);
      });
});
