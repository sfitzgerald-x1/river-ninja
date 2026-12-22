// THE FOREST LOOP's RUN GAP, ITS NORTH END (seed 1 only; the lead ef470499 — found by the boss coder's bench, reproduced by
// the movement coder): run faces #11 (x −42 … −38.6) and #12 (x −35.4 … −32) ended at z 606.0 where the loop's fill
// embankment rose at ≈ 70° from z 606: a vertical face meeting a steep slope in a V that held a dropped body in the air
// (at (−39.0, 62.77, 606.35)). `applyForestLoop` now raises the row the faces end on flush with their tops, burying the end
// faces; the slot's north slope moves one row south, between the faces' sides. THE PROOF is a real body: dropped every
// 0.25 m over x −43 … −31, z 603 … 609 (`bodySurvey`: 16 headings, a jump, letting go, a held mantle) — never stuck; and
// the movement coder's LOOP (hold forward 1 s, then forward + jump held, jump pressed every 10 ticks, dodge every 30, 11 s)
// from the loop's road facing south and from the slot facing north, every 0.5 m across the gap's width — never HELD (inside
// a 1 m disc over the last 8 s, under 20 % grounded, AND enclosed: fewer than 5 of 8 walk-out headings open). The faces'
// boxes are main's; seeds 2–3 (no run gap) build the same ground as before.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { enclosed } from '../mechanics/player/enclosure';
import { bodySurvey } from './bodySurvey';
import { buildJourney } from './ascent/journey';
import { FOREST_RUN_GAP } from './forestRunGap';
import { longForm } from './journey/mode';
import { FOREST_GROUND_ON, NEW_VALLEY } from './forestGround';
import { NORTH_LIFT } from './northLift';
import { FOREST_HUNT_ON } from './journey/forestHunt';

type Motor = { pos: { x: number; y: number; z: number }; vel?: { x: number; y: number; z: number }; grounded: boolean };
const T = { timeout: 1_800_000 };
// (the shipped forest has no run gap any more — `forestRunGap.ts`, the captain's b702dc27: this file judges main's ground under it)
FOREST_RUN_GAP.out = false;
// (nor is it the new valley's ground: the level as played is held by `forestHang.test.ts`)
FOREST_GROUND_ON.on = NEW_VALLEY.on = NORTH_LIFT.on = FOREST_HUNT_ON.on = false;

function loopHeld(level: Level, starts: { x: number; z: number; yaw: number }[]): string[] {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
  sim.add(p);
  const m = (p as unknown as { motor: Motor }).motor;
  const held: string[] = [];
  for (const st of starts) {
    Object.assign(m.pos, { x: st.x, y: sim.physics.groundHeight(st.x, st.z, 200).y + 0.6, z: st.z });
    if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
    for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
    const xs: number[] = [];
    const zs: number[] = [];
    let grounded = 0;
    let last: { x: number; y: number; z: number } | null = null;
    for (let k = 0; k < 660; k++) {
      const i = emptyInput();
      i.move = { x: 0, y: 1 };
      i.cameraYaw = st.yaw;
      const d = i.down as Record<string, boolean>;
      const pr = i.pressed as Record<string, boolean>;
      if (k >= 60) {
        d.jump = true;
        if ((k - 60) % 10 === 0) pr.jump = true;
        if ((k - 60) % 30 === 0) d.dodge = pr.dodge = true;
      }
      sim.step(i, FIXED_DT);
      if (k >= 180) {
        xs.push(m.pos.x);
        zs.push(m.pos.z);
        if (m.grounded) {
          grounded++;
          last = { ...m.pos };
        }
      }
    }
    const cx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const cz = zs.reduce((a, b) => a + b, 0) / zs.length;
    const r = Math.max(...xs.map((x, i) => Math.hypot(x - cx, zs[i] - cz)));
    if (r > 0.5 || grounded / xs.length >= 0.2) continue;
    const start = last ?? { x: m.pos.x, y: sim.physics.groundHeight(m.pos.x, m.pos.z, m.pos.y + 0.1).y, z: m.pos.z };
    if (enclosed(sim.physics, start)) held.push(`from (${st.x}, ${st.z}) yaw ${st.yaw.toFixed(2)}: at (${m.pos.x.toFixed(2)}, ${m.pos.y.toFixed(2)}, ${m.pos.z.toFixed(2)})`);
  }
  return held;
}

/** THE PIN's REPLAY with the unstuck net's RECOVERY DISABLED (Sol's review of #424): a body put at the pin — (−39, 606.4),
 *  0.6 m over the ground — holding W toward the faces (yaw π: facing −z), and again idle and mashing jump, 6 s each: it must
 *  come to GROUND, never rest in the air, with no recovery to return it. On main it hangs at (−39.0, 62.77, 606.35). */
function pinReplay(level: Level): string[] {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
  sim.add(p);
  (p as unknown as { unstuck: () => boolean }).unstuck = () => false;
  const m = (p as unknown as { motor: Motor }).motor;
  const out: string[] = [];
  for (const how of ['W', 'idle', 'W + jump'] as const)
    for (const [x, z] of [[-39, 606.4], [-40.5, 606.4], [-34, 606.4], [-33, 606.4]]) {
      Object.assign(m.pos, { x, y: sim.physics.groundHeight(x, z, 200).y + 0.6, z });
      if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
      let airborneTail = 0;
      const tail: { x: number; z: number }[] = [];
      for (let k = 0; k < 360; k++) {
        const i = emptyInput();
        i.cameraYaw = Math.PI;
        if (how !== 'idle') i.move = { x: 0, y: 1 };
        if (how === 'W + jump' && k % 10 === 0) {
          (i.down as Record<string, boolean>).jump = true;
          (i.pressed as Record<string, boolean>).jump = true;
        }
        sim.step(i, FIXED_DT);
        if (k >= 240) {
          airborneTail += m.grounded ? 0 : 1;
          tail.push({ x: m.pos.x, z: m.pos.z });
        }
      }
      // (HELD IN THE AIR over the last 2 s: inside a 1 m disc and airborne half of it or more — main's pin; idle and W must
      // simply end grounded; a body jumping along the faces' tops is airborne by its own jumps but travels)
      const spread = Math.max(...tail.map((q) => Math.hypot(q.x - tail[0].x, q.z - tail[0].z)));
      const bad = how === 'W + jump' ? spread < 1 && airborneTail >= 60 : airborneTail > 0;
      if (bad) out.push(`${how} from (${x}, ${z}): airborne ${(airborneTail / 60).toFixed(2)} s of the last 2 s, at (${m.pos.x.toFixed(2)}, ${m.pos.y.toFixed(2)}, ${m.pos.z.toFixed(2)})`);
    }
  if ((p as unknown as { unstuckReturns: number }).unstuckReturns) out.push(`recovery returned him ${(p as unknown as { unstuckReturns: number }).unstuckReturns} times`);
  return out;
}

describe("the forest loop's run gap: no crease at its north end", () => {
  it("seed 1: the pin's replay with the net's recovery disabled: the body grounds (main: it hangs in the air)", T, () => {
    const bad = pinReplay(buildJourney(1));
    console.log(`RUN GAP PIN seed 1: ${bad.length ? bad.join(' | ') : 'grounded every time, no recovery'}`);
    expect(bad).toEqual([]);
  });

  it('seed 1: the run faces end on ground flush with their tops; a real body never stuck there, the loop never held', T, () => {
    const l = buildJourney(1);
    const faces = l.solids.filter((so) => so.tag === 'runnable' && so.box.min.x >= -42.5 && so.box.max.x <= -31.5 && Math.abs(so.box.max.z - 606) < 0.25);
    expect(faces.length, "the run gap's two north faces").toBe(2);
    const top = Math.max(...faces.map((f) => f.box.max.y));
    const hf = l.terrain;
    const H = (x: number, z: number) => hf.heights[Math.round((z - hf.originZ) / hf.cellSize) * hf.cols + Math.round((x - hf.originX) / hf.cellSize)];
    for (let x = -42; x <= -32; x += 2) expect(H(x, 606), `the row the faces end on at x ${x}`).toBeCloseTo(top, 2);
    const s = bodySurvey(l, { x0: -43, x1: -31, z0: 603, z1: 609 }, 0.25);
    const starts: { x: number; z: number; yaw: number }[] = [];
    for (let x = -42.5; x <= -31.5; x += longForm() ? 0.5 : 1) starts.push({ x, z: 609.5, yaw: Math.PI }, { x, z: 603, yaw: 0 });
    const held = loopHeld(l, starts);
    console.log(`RUN GAP seed 1: the faces' top ${top.toFixed(2)}; the row at z 606 ${[-42, -40, -38, -36, -34, -32].map((x) => H(x, 606).toFixed(2)).join(' ')}; ${s.drops} drops, stuck ${s.stuck.length}${s.stuck.length ? ': ' + s.stuck.slice(0, 6).join(' | ') : ''}; the loop: ${starts.length} starts, held ${held.length}${held.length ? ': ' + held.join(' | ') : ''}`);
    expect(s.drops).toBeGreaterThan(400);
    expect(s.stuck).toEqual([]);
    expect(held).toEqual([]);
  });
});
