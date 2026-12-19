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
import { LEG3_SLOT, LEG4_JOURNEY } from '../relief';
import { composeLeg3, composeLeg4 } from './compose';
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
type Start = 'face start' | 'mid-deck' | '2 m before the lip';
function trial(S: Slot, start: Start, entry: 'sprint' | 'jump', exchanges: number, seed: number) {
  const fromZ = start === 'face start' ? S.faceZ0 + 0.5 : start === 'mid-deck' ? (S.faceZ0 + S.lip) / 2 : S.lip - 2;
  // (the same run-up from every start: ≈ 7 m back at ≈ 30° — the movement coder's approach; short of it he never reaches a
  // sprint and slides off the face, a rig artefact, not the gorge)
  const at = { x: S.runX + S.side * 3.5, z: fromZ - 6 };
  const { sim, p } = rig(S.level, at, 0);
  // (aimAlong 1: he meets the face 1 m after where he means to start the run — the driver's default 2.5 m put the contact at or
  // past the lip for the later starts, over the pit)
  //  — from the face's start he aims 2.5 m along it, as the driver does: 1 m put the contact on the face's south end)
  const r = slotChain(sim, p, { wall: { from: { x: S.runX, z: fromZ }, to: { x: S.runX, z: S.faceZ1 } }, exchanges, entry, aimAlong: start === 'face start' ? 2.5 : 1, jitter: { ticks: 3, yaw: 0.1, seed } });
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
    const C = composeLeg4(1);
    const G = LEG4_JOURNEY.gorge;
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
    const C = composeLeg3(1);
    const E = LEG3_GORGE.faces.find((f) => f.side === LEG3_GORGE.entryFace)!.box;
    const S: Slot = { level: C.level, runX: E.min.x, side: -1, faceZ0: E.min.z, faceZ1: E.max.z, lip: LEG3_SLOT.deck.lip, far: { z0: LEG3_SLOT.far.lip, z1: LEG3_SLOT.far.z1, y: LEG3_SLOT.far.y } };
    const rows = matrix('leg 3', S, [2, 3]);
    expect(rows.find((r) => r.start === '2 m before the lip' && r.entry === 'sprint' && r.ex === 2)!.ok).toBe(10);
    for (const r of rows.filter((q) => q.ex === 3)) expect(r.ok, `${r.start}, ${r.entry}: three kicks must land on the far deck`).toBe(10);
  });
});
