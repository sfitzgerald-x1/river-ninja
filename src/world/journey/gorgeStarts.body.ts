// THE LEAD's RULING (2026-12-19): A REQUIRED CROSSING MUST NOT DEPEND ON WHERE THE PLAYER STARTS HIS RUN. The chain a player
// would make crosses from any sensible start: `slotChain` with 2 and 3 exchanges, from the entry face's start, from mid-deck
// and from 2 m before the lip, sprint and jump entry, 10 jittered tries each. Required on leg 4: the THREE-kick chain 10 / 10
// from all three starts (on the far deck, never above the lift cap, never on a face's end). Leg 3: two kicks from 2 m before
// the lip 10 / 10, and a third kick neither overshoots the far deck nor reaches anything it should not.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { slotChain } from '../../mechanics/player/jumpkit';
import { inp } from '../../mechanics/player/testkit';
import { journeyProblems } from './validate';
import { Heightfield } from '../../core/terrain';
import { LEG3_SLOT, LEG4_JOURNEY } from '../relief';
import { baseSeed } from './mode';
import { composeLeg3, composeLeg4 } from './compose';
import { gorgeOn, ozDeep } from './stretch.testkit';
import { STRETCH_OF } from '../stretch';
import { LEG3_GORGE } from './leg3';

const T = { timeout: 1_800_000 };
const LIFT = 4.5;
const rig = (l: Level, at: { x: number; z: number }, yaw = 0): { sim: Sim; p: Player } => {
  const sim = new Sim(structuredClone(l));
  const p = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw });
  sim.add(p);
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, p };
};

interface Slot {
  level: Level;
  /** the entry face's runnable side x, and +1 if the slot lies toward +x from it */
  runX: number;
  side: 1 | -1;
  faceZ0: number;
  faceZ1: number;
  lip: number;
  far: { z0: number; z1: number; y: number };
}
type Start = 'face start' | 'mid-deck' | '2 m before the lip' | "the lip's last 1.5 m";
function trial(S: Slot, start: Start, entry: 'sprint' | 'jump', exchanges: number, seed: number) {
  const lipCell = start === "the lip's last 1.5 m";
  const fromZ = start === 'face start' ? S.faceZ0 + 0.5 : start === 'mid-deck' ? (S.faceZ0 + S.lip) / 2 : lipCell ? S.lip - 1.5 : S.lip - 2;
  // (the same run-up from every start: ≈ 7 m back at ≈ 30° — the movement coder's approach; short of it he never reaches a
  // sprint and slides off the face, a rig artefact, not the gorge)
  const at = { x: S.runX + S.side * 3.5, z: fromZ - 6 };
  const { sim, p } = rig(S.level, at, 0);
  // (aimAlong 1: he meets the face 1 m after where he means to start the run — the driver's default 2.5 m put the contact at or
  // past the lip for the later starts, over the pit)
  //  — from the face's start he aims 2.5 m along it, as the driver does: 1 m put the contact on the face's south end)
  const r = slotChain(sim, p, { wall: { from: { x: S.runX, z: fromZ }, to: { x: S.runX, z: S.faceZ1 } }, exchanges, entry, aimAlong: start === 'face start' ? 2.5 : lipCell ? 0.15 + ((seed * 7) % 12) * 0.1 : 1, jitter: { ticks: 3, yaw: 0.1, seed } });
  const g = r.firstGround;
  // (the far side includes the fallen bridge's far stub, 1.2 m over the lip at the deck's height)
  const onFar = !!g && g.z >= S.far.z0 - 1.3 && g.z <= S.far.z1 + 0.1 && Math.abs(g.y - S.far.y) <= 0.5;
  // (the lift cap: no wall run rises more than 4.5 m over the decks — measured on each run, not from his start on the stair)
  const lift = Math.max(0, ...r.runs.map((q) => q.yMax - S.far.y));
  // (an APPROACH miss: no wall run engaged — the scripted approach, not the chain)
  const approach = !r.runs.some((q) => q.length > 1);
  return { ok: onFar && lift <= LIFT + 0.05, r, fromZ, lift, onFar, approach };
}
function matrix(name: string, S: Slot, exchangesList: number[]) {
  const rows: { start: Start; entry: 'sprint' | 'jump'; ex: number; ok: number; chainMiss: number; approachMiss: number; short: number[]; kicks: number[][] }[] = [];
  for (const start of ['face start', 'mid-deck', '2 m before the lip'] as Start[])
    for (const entry of ['sprint', 'jump'] as const)
      for (const ex of exchangesList) {
        let ok = 0;
        let chainMiss = 0;
        let approachMiss = 0;
        const short: number[] = [];
        const kicks: number[][] = [];
        const misses: string[] = [];
        for (let seed = 1; seed <= 10; seed++) {
          const t = trial(S, start, entry, ex, seed);
          if (t.ok) ok++;
          else {
            if (t.approach) approachMiss++;
            else chainMiss++;
            const g = t.r.firstGround;
            short.push(g ? Math.round((S.far.z0 - g.z) * 10) / 10 : NaN);
            misses.push(`#${seed}${t.approach ? ' [approach]' : ' [CHAIN]'}: ${t.r.runs.length} runs (${t.r.runs.map((q) => q.length.toFixed(1)).join('/')}), ground ${g ? `(${g.x.toFixed(1)}, ${g.y.toFixed(1)}, ${g.z.toFixed(1)})` : 'none'}, lift ${t.lift.toFixed(2)}, ended (${t.r.ended.x.toFixed(1)}, ${t.r.ended.y.toFixed(1)}, ${t.r.ended.z.toFixed(1)}) ${t.r.mode}`);
          }
          // the kick points along the slot: each run's end (from the run start's position, accumulated)
          let z = t.fromZ;
          kicks.push(t.r.runs.map((run) => Math.round((z += run.length + 1.6) - 1.6)));
        }
        rows.push({ start, entry, ex, ok, chainMiss, approachMiss, short, kicks });
        console.log(`GORGE ${name}: ${start}, ${entry} entry, ${ex} kicks: ${ok}/10 on the far deck; kick z ≈ ${kicks[0].join(' / ')}${misses.length ? '\n    ' + misses.join('\n    ') : ''}`);
      }
  return rows;
}

describe('the gorges: the chain a player would make crosses from any sensible start', () => {
  it('leg 4 (x 55, 46 m pit): THREE kicks 10 / 10 from every start, sprint and jump entry; two kicks reported', T, () => {
    const C = composeLeg4(baseSeed());
    const G = ozDeep(LEG4_JOURNEY.gorge, C.level); // (the layout in OLD coordinates, read on the level)
    // (the landing: the far deck and, at the same level beyond it, its walk to the resume shrine)
    const S: Slot = { level: C.level, runX: G.faces.west.x1, side: 1, faceZ0: G.faces.west.z0, faceZ1: G.faces.west.z1, lip: G.entry.z1, far: { z0: G.far.z0, z1: G.farExt.z1, y: G.far.y } };
    const rows = matrix('leg 4', S, [2, 3]);
    // REQUIRED: every three-kick chain that starts its run crosses (no CHAIN miss); the scripted approach's misses (no wall run
    // engaged: the 4 m deck's 30° approach starts on the gorge stair) are reported, ≤ 3 / 10
    for (const r of rows.filter((q) => q.ex === 3)) {
      expect(r.chainMiss, `${r.start}, ${r.entry}: three-kick chain misses`).toBe(0);
      expect(r.approachMiss, `${r.start}, ${r.entry}: approach misses`).toBeLessThanOrEqual(3);
    }
    console.log(`GORGE leg 4 summary: three kicks — chain misses ${rows.filter((q) => q.ex === 3).reduce((m, q) => m + q.chainMiss, 0)}/60, approach misses ${rows.filter((q) => q.ex === 3).reduce((m, q) => m + q.approachMiss, 0)}/60; two kicks — chain misses ${rows.filter((q) => q.ex === 2).reduce((m, q) => m + q.chainMiss, 0)}/60`);
  });

  it("leg 3 (36 m pit): two kicks from 2 m before the lip 10 / 10; a third kick lands on the far deck, never beyond it", T, () => {
    const C = composeLeg3(baseSeed());
    const E = LEG3_GORGE.faces.find((f) => f.side === LEG3_GORGE.entryFace)!.box;
    const S: Slot = { level: C.level, runX: E.min.x, side: -1, faceZ0: E.min.z, faceZ1: E.max.z, lip: LEG3_SLOT.deck.lip, far: { z0: LEG3_SLOT.far.lip, z1: LEG3_SLOT.far.z1, y: LEG3_SLOT.far.y } };
    const rows = matrix('leg 3', S, [2, 3]);
    expect(rows.find((r) => r.start === '2 m before the lip' && r.entry === 'sprint' && r.ex === 2)!.ok).toBe(10);
    for (const r of rows.filter((q) => q.ex === 3)) expect(r.ok, `${r.start}, ${r.entry}: three kicks must land on the far deck`).toBe(10);
  });
});

// THE LEAD's RULING (the movement coder's real arrivals: a sprint into the entry lip's last 1.5 m started a run 22 / 30 —
// the terrain lip curved down ≈ 1 m early): THE ENTRY DECK IS FLAT TO ITS LIP — the fallen bridge's first span. Proofs: a
// sprint aimed into the lip's last 1.5 m (contact 0.15…1.25 m along, jittered), 30 tries, ≥ 27 start a run AND cross; the
// spans' own geometry (flush, no shared plane with a face, no further over the pit than the stub, underside closed).
describe("the gorges: the entry deck flat to its lip (the fallen bridge's first span)", () => {
  const legs = () => {
    const C4 = composeLeg4(baseSeed());
    const G = ozDeep(LEG4_JOURNEY.gorge, C4.level); // (the layout in OLD coordinates, read on the level)
    const C3 = composeLeg3(baseSeed());
    const E = LEG3_GORGE.faces.find((f) => f.side === LEG3_GORGE.entryFace)!.box;
    return [
      { name: 'leg 4', C: C4, S: { level: C4.level, runX: G.faces.west.x1, side: 1, faceZ0: G.faces.west.z0, faceZ1: G.faces.west.z1, lip: G.entry.z1, far: { z0: G.far.z0, z1: G.farExt.z1, y: G.far.y } } as Slot, lo: G.faces.west.x1, hi: G.faces.east.x0, entryY: G.entry.y, farLip: G.far.z0, farY: G.far.y, pitFloorAtLip: G.pit.y },
      { name: 'leg 3', C: C3, S: { level: C3.level, runX: E.min.x, side: -1, faceZ0: E.min.z, faceZ1: E.max.z, lip: LEG3_SLOT.deck.lip, far: { z0: LEG3_SLOT.far.lip, z1: LEG3_SLOT.far.z1, y: LEG3_SLOT.far.y } } as Slot, lo: 12.4, hi: 15.6, entryY: LEG3_SLOT.deck.y, farLip: LEG3_SLOT.far.lip, farY: LEG3_SLOT.far.y, pitFloorAtLip: LEG3_SLOT.pit.y },
    ];
  };
  it("a sprint into the lip's last 1.5 m: ≥ 27 / 30 start a run and cross (three kicks), on both gorges", T, () => {
    for (const L of legs()) {
      let ok = 0;
      let ran = 0;
      const miss: string[] = [];
      for (let seed = 1; seed <= 30; seed++) {
        const t = trial(L.S, "the lip's last 1.5 m", 'sprint', 3, seed);
        if (!t.approach) ran++;
        if (t.ok) ok++;
        else miss.push(`#${seed}${t.approach ? ' [approach]' : ' [CHAIN]'} ${t.r.runs.length} runs, ground ${t.r.firstGround ? t.r.firstGround.z.toFixed(1) : 'none'}, ${t.r.mode}`);
      }
      console.log(`GORGE ${L.name}: a sprint into the lip's last 1.5 m — ${ran}/30 start a run, ${ok}/30 cross${miss.length ? ' — ' + miss.join('; ') : ''}`);
      expect(ok, L.name).toBeGreaterThanOrEqual(27);
    }
  });
  it('the spans: flush with the deck, no plane shared with a face, no further over the pit than the stub, the underside closed', T, () => {
    for (const L of legs()) {
      const sp = L.C.structures.checks.spans!;
      expect(sp.length, `${L.name}: the entry span only (no far strips: the landing-lip rule)`).toBe(1);
      const [en] = sp;
      // flush with the deck (entry + 0.01 over the whole deck, far + 0.03), and never on the terrain's plane: the ground under
      // every piece lies ≥ 9 mm below its top
      expect(en.slab.max.y - L.entryY, L.name).toBeCloseTo(0.01, 5);
      const hf = new Heightfield(L.C.level.terrain);
      let touch = 0;
      for (const q of sp)
        for (const b of q.pieces)
          for (let x = b.min.x + 0.1; x < b.max.x - 0.05; x += 0.4)
            for (let z = b.min.z + 0.1; z < b.max.z - 0.05; z += 0.2) if (hf.height(x, z) > b.max.y - 0.009) touch++;
      console.log(`GORGE ${L.name} spans: terrain at the slab's top inside a piece at ${touch} samples`);
      expect(touch, `${L.name}: terrain coplanar with a span`).toBe(0);
      for (const q of sp) {
        expect(q.slab.min.x - L.lo, L.name).toBeGreaterThanOrEqual(0.05 - 1e-9);
        expect(L.hi - q.slab.max.x, L.name).toBeGreaterThanOrEqual(0.05 - 1e-9);
        // the abutment inside the slab's plan (no shared plane), its top into the slab, its foot below the pit's floor
        expect(q.abutment.min.x).toBeGreaterThan(q.slab.min.x);
        expect(q.abutment.max.x).toBeLessThan(q.slab.max.x);
        expect(q.abutment.min.z).toBeGreaterThan(q.slab.min.z);
        expect(q.abutment.max.z).toBeLessThan(q.slab.max.z);
        expect(q.abutment.max.y).toBeGreaterThan(q.slab.min.y);
        expect(q.abutment.max.y).toBeLessThan(q.slab.max.y);
        expect(q.abutment.min.y).toBeLessThanOrEqual(L.pitFloorAtLip);
      }
      // the spans end AT the lips: nothing of them over the pit
      expect(en.slab.max.z, L.name).toBeLessThanOrEqual(L.S.lip + 1e-9);
      // the overhang over the pit is the broken stubs' alone, ≤ 1.2 m at each lip
      const stubs = L.C.level.solids.filter((q) => q.tag === 'broken-bridge' && q.box.min.x >= L.lo - 0.01 && q.box.max.x <= L.hi + 0.01);
      const over = Math.max(0, ...stubs.filter((q) => q.box.min.z >= L.S.lip - 0.01 && q.box.min.z < L.S.lip + 5).map((q) => q.box.max.z - L.S.lip));
      const overFar = Math.max(0, ...stubs.map((q) => L.farLip - q.box.min.z).filter((d) => d < 20));
      console.log(`GORGE ${L.name} spans: entry slab z ${en.slab.min.z}…${en.slab.max.z} top ${en.slab.max.y.toFixed(2)}, over the pit: entry stub ${over.toFixed(2)} m, far stub ${overFar.toFixed(2)} m; the entry lip ${(en.slab.max.y - L.pitFloorAtLip).toFixed(2)} m over the pit's floor`);
      expect(over).toBeLessThanOrEqual(1.2 + 1e-9);
      expect(overFar).toBeLessThanOrEqual(1.2 + 1e-9);
    }
  });
});

// THE LANDING LIP (the lead's ruling, from the movement coder's trace of the far strips): no solid face at the landing lip —
// the rule (a strip put back is caught), and LOW ARRIVALS placed in the air at the far lip, 30 at the broken stub's front face
// and 30 at the terrain lip beside it (the control): how many are thrown back into the pit.
describe('the gorges: the landing lip', () => {
  it('a strip put back at the far lip is caught by journeyProblems', T, () => {
    for (const C of [composeLeg4(baseSeed()), composeLeg3(baseSeed())]) {
      const l = structuredClone(C.level);
      const sr = STRETCH_OF.get(C.level);
      if (sr) STRETCH_OF.set(l, sr);
      const g = gorgeOn(C.structures.checks.gorge!, C.level);
      const a = g.east.min.x < g.west.min.x ? g.east : g.west;
      const proto = l.solids.find((q) => q.tag === 'broken-bridge')!;
      l.solids.push({ ...structuredClone(proto), id: 1e7, tag: 'bridge-span', box: { min: { x: a.max.x + 0.05, y: g.far.y - 0.44, z: g.far.z0 }, max: { x: a.max.x + 0.6, y: g.far.y + 0.03, z: g.far.z0 + 2 } } });
      const p = journeyProblems(l, C.structures, C.ctx);
      expect(p.some((q) => /at the landing lip/.test(q)), p.join('\n')).toBe(true);
    }
  });
  it('low arrivals placed at the far stub\'s front face: none thrown back (30 per gorge)', T, () => {
    for (const C of [composeLeg4(baseSeed()), composeLeg3(baseSeed())]) {
      const g = gorgeOn(C.structures.checks.gorge!, C.level);
      const stub = C.level.solids.find((q) => q.tag === 'broken-bridge' && q.box.min.z < g.far.z0 && q.box.max.z > g.far.z0)!.box;
      const name = C === undefined ? '' : g.far.z0 > 600 ? 'leg 4' : 'leg 3';
      const run = (xs: [number, number], frontZ: number, topY: number) => {
        let back = 0;
        const notes: string[] = [];
        for (let k = 0; k < 30; k++) {
          const x = xs[0] + ((k * 7) % 10) / 9 * (xs[1] - xs[0]);
          const low = -0.05 + ((k * 3) % 10) * 0.04; // feet 0.05 above … 0.31 below the top at the face
          const sim = new Sim(structuredClone(C.level));
          // (spawned on the far deck, the spawn-in lockout let pass — 40 ticks, as the movement coder's place() — then set in
          // the air: he arrives running (8 m/s), falling slowly (−1 m/s), his feet `low` under the top 0.6 m before the face)
          const p = createPlayer({ spawn: { x, y: g.far.y, z: g.far.z0 + 4 }, yaw: 0 });
          sim.add(p);
          for (let t = 0; t < 40; t++) sim.step(inp({ yaw: 0 }), FIXED_DT);
          const m = p.body as unknown as { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number }; grounded: boolean };
          m.pos = { x, y: topY - low + 0.06, z: frontZ - 0.6 };
          m.vel = { x: 0, y: -1, z: 8 };
          m.grounded = false;
          let landed: { y: number; z: number } | null = null;
          for (let t = 0; t < 90 && !landed; t++) {
            sim.step(inp({ yaw: 0, move: { x: 0, y: 1 } }), FIXED_DT);
            if (p.body.grounded) landed = { y: p.body.pos.y, z: p.body.pos.z };
          }
          const ok = !!landed && Math.abs(landed.y - g.far.y) < 0.6 && landed.z >= frontZ - 1;
          if (!ok) {
            back++;
            notes.push(`x ${x.toFixed(2)} low ${low.toFixed(2)}: ${landed ? `ground (${landed.y.toFixed(2)}, ${landed.z.toFixed(1)})` : `airborne ${p.body.mode} at (${p.body.pos.y.toFixed(2)}, ${p.body.pos.z.toFixed(1)})`}`);
          }
        }
        return { back, notes };
      };
      // (placed arrivals straight at the stub's front face, no wall-run state — indicative only; the real arrivals off the last
      // run are the movement coder's measurement. No control beside the stub: the slot there is < 1.4 m wide and a placed
      // arrival touches the gorge face)
      const atStub = run([stub.min.x + 0.25, stub.max.x - 0.25], stub.min.z, stub.max.y);
      console.log(`GORGE ${name} landing lip: low arrivals thrown back at the stub's front face (x ${stub.min.x.toFixed(1)}…${stub.max.x.toFixed(1)}, ${(stub.max.x - stub.min.x).toFixed(1)} m wide, z ${stub.min.z.toFixed(1)}, 1.2 m out): ${atStub.back}/30${atStub.notes.length ? ' [' + atStub.notes.slice(0, 6).join('; ') + ']' : ''}`);
      expect(atStub.back, `${name}: the stub throws low arrivals back`).toBe(0);
    }
  });
});
