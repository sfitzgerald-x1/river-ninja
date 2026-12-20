// THE REAL-BODY SURVEY (the user's stuck spot at the pond stair; the lead's rule): a real player body is set down on a
// grid of ground, left to come to rest, then made to try to leave — 16 walking headings, a jump on four, letting go of a
// hang (sneak) then walking, and holding a heading 1.5 s (a mantle). A body that cannot move 0.5 m by any of them is
// STUCK: a place a player can end and cannot leave. Test support (it drives the player's own motor); used by
// `src/world/ascent/stairWedge.test.ts` and any test that proves a piece of ground (a field of small solids, a stair).
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';

type Motor = { pos: { x: number; y: number; z: number }; vel?: { x: number; y: number; z: number }; grounded: boolean; anim: string };
export interface SurveyArea { x0: number; z0: number; x1: number; z1: number }
export interface SurveyResult { drops: number; stuck: string[] }

/**
 * Survey `area` on a `step` grid (m). A drop starts just over the highest ground or solid top under its footprint (a top
 * up to 4 m over the ground); a start INSIDE a solid is skipped — a body pressed up to 0.05 m into a face is kept: that
 * is how a moving body arrives against one (the user's trap was a body pressed into a post's face on a steep cut).
 */
export function bodySurvey(level: Level, area: SurveyArea, step = 0.5): SurveyResult {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { x: area.x0, y: 1e3, z: area.z0 }, yaw: 0 });
  sim.add(p);
  const m = (p as unknown as { motor: Motor }).motor;
  const put = (x: number, y: number, z: number) => {
    Object.assign(m.pos, { x, y, z });
    if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
  };
  const run = (n: number, yaw?: number, jump = false, letGo = false) => {
    for (let k = 0; k < n; k++) {
      const i = emptyInput();
      if (yaw !== undefined && !(letGo && k < 2)) {
        i.move = { x: 0, y: 1 };
        i.cameraYaw = yaw;
      }
      const down = i.down as Record<string, boolean>, pressed = i.pressed as Record<string, boolean>;
      if (jump && k === 0) down.jump = pressed.jump = true;
      if (letGo && k === 0) down.sneak = pressed.sneak = true;
      sim.step(i, FIXED_DT);
    }
  };
  const stuck: string[] = [];
  let drops = 0;
  for (let x = area.x0; x <= area.x1 + 1e-9; x += step)
    for (let z = area.z0; z <= area.z1 + 1e-9; z += step) {
      let top = sim.physics.terrain.height(x, z);
      for (const s of level.solids) if (x >= s.box.min.x - 0.35 && x <= s.box.max.x + 0.35 && z >= s.box.min.z - 0.35 && z <= s.box.max.z + 0.35 && s.box.max.y < top + 4) top = Math.max(top, s.box.max.y);
      const inside = level.solids.some((q) => {
        const pen = Math.min(x + 0.35 - q.box.min.x, q.box.max.x - (x - 0.35), z + 0.35 - q.box.min.z, q.box.max.z - (z - 0.35));
        return pen > 0.05 && top + 0.4 < q.box.max.y && top + 2.1 > q.box.min.y;
      });
      if (inside) continue;
      put(x, top + 0.4, z);
      run(30);
      drops++;
      const s0 = { ...m.pos }, a0 = m.anim, g0 = m.grounded;
      const away = () => Math.hypot(m.pos.x - s0.x, m.pos.z - s0.z) >= 0.5 || Math.abs(m.pos.y - s0.y) >= 0.5;
      let moved = false;
      for (let h = 0; h < 16 && !moved; h++) { put(s0.x, s0.y, s0.z); run(30, (h / 16) * Math.PI * 2); moved = away(); }
      for (let h = 0; h < 4 && !moved; h++) { put(s0.x, s0.y, s0.z); run(40, (h / 4) * Math.PI * 2, true); moved = away(); }
      for (let h = 0; h < 8 && !moved; h++) { put(s0.x, s0.y, s0.z); run(30); run(60, (h / 8) * Math.PI * 2, false, true); moved = away(); }
      for (let h = 0; h < 16 && !moved; h++) { put(s0.x, s0.y, s0.z); run(30); run(90, (h / 16) * Math.PI * 2); moved = away(); }
      if (!moved) stuck.push(`(${s0.x.toFixed(2)}, ${s0.y.toFixed(2)}, ${s0.z.toFixed(2)}) ${a0}${g0 ? '' : ' airborne'}`);
    }
  return { drops, stuck };
}

/** Every stair's tread run (`temple-step` boxes, ≥ 3 joined) and the two side bands to survey: from 1 m inside each tread
 *  edge to 1.5 m outside it, along the run's length and 1 m past each end. */
export function stairSideAreas(level: Level): { run: number; area: SurveyArea }[] {
  const treads = level.solids.filter((s) => s.tag === 'temple-step');
  const used = new Set<number>();
  const out: { run: number; area: SurveyArea }[] = [];
  for (const t0 of treads) {
    if (used.has(t0.id)) continue;
    const r = [t0];
    used.add(t0.id);
    for (let grew = true; grew; ) {
      grew = false;
      for (const q of treads) if (!used.has(q.id) && r.some((o) => q.box.min.x <= o.box.max.x + 0.05 && q.box.max.x >= o.box.min.x - 0.05 && q.box.min.z <= o.box.max.z + 0.05 && q.box.max.z >= o.box.min.z - 0.05)) { r.push(q); used.add(q.id); grew = true; }
    }
    if (r.length < 3) continue;
    const x0 = Math.min(...r.map((q) => q.box.min.x)), x1 = Math.max(...r.map((q) => q.box.max.x)), z0 = Math.min(...r.map((q) => q.box.min.z)), z1 = Math.max(...r.map((q) => q.box.max.z));
    if (z1 - z0 >= x1 - x0) {
      out.push({ run: t0.id, area: { x0: x0 - 1.5, x1: x0 + 1, z0: z0 - 1, z1: z1 + 1 } }, { run: t0.id, area: { x0: x1 - 1, x1: x1 + 1.5, z0: z0 - 1, z1: z1 + 1 } });
    } else {
      out.push({ run: t0.id, area: { x0: x0 - 1, x1: x1 + 1, z0: z0 - 1.5, z1: z0 + 1 } }, { run: t0.id, area: { x0: x0 - 1, x1: x1 + 1, z0: z1 - 1, z1: z1 + 1.5 } });
    }
  }
  return out;
}
