// THE SAVE POINTS' OWN LANTERNS ARE SOLID TOO (`lanternBodies.ts`), 1.1 to 2.6 m beside where he wakes. The rule for the open ground there leaves out that one piece
// (`shrineResumeProblems`), so here it is played, on the finished level of seed 1, built once: from every save point the real player gets away in every direction, the way he looks
// when he wakes is free of it, and he is never stuck beside it.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Checkpoint, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../ascent/journey';
import { shrineResumeProblems } from '../ascent/validate';
import { bodySurvey } from '../bodySurvey';
import { ownLanternBody } from './lanternBodies';

const T = 900_000;
let L: Level, points: Checkpoint[];
beforeAll(() => { L = buildJourney(1); points = L.checkpoints.filter((c) => c.shrine); }, T);
const own = (c: Checkpoint): Solid => L.solids.find((s) => s.id === ownLanternBody(L, c))!;
/** degrees, -180 … 180 */
const deg = (a: number) => ((((a * 180) / Math.PI) % 360) + 540) % 360 - 180;

/** how far he gets in one second from `c`, running at each of 16 headings from the way he looks there, and in two seconds if he steps aside after a quarter of one */
function away(l: Level, c: Checkpoint): { straight: number[]; round: number[] } {
  const sim = new Sim({ ...l, spawns: { ...l.spawns, enemies: [] } }, { activation: true });
  const p = components.createPlayer(sim, l) as unknown as { pos: { x: number; y: number; z: number }; respawn(at: object, ctx: object): void };
  const go = (yaw: number, side: number) => {
    p.respawn({ ...c.pos }, sim.context(emptyInput(), FIXED_DT));
    for (let n = 0; n < (side ? 120 : 60); n++) {
      const i = emptyInput();
      i.cameraYaw = yaw + (side && n > 15 && n < 40 ? side * 1.3 : 0); i.move = { x: 0, y: 1 }; i.down.forward = true;
      sim.step(i, FIXED_DT);
    }
    return Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z);
  };
  const headings = Array.from({ length: 16 }, (_, k) => (c.yaw ?? 0) + (k * Math.PI) / 8);
  return { straight: headings.map((h) => go(h, 0)), round: headings.map((h) => Math.max(go(h, 1), go(h, -1))) };
}

describe('the save points and their lanterns', () => {
  it('each has its own lantern, solid, and the open-ground rule leaves out that one and nothing else', () => {
    expect(points.length).toBeGreaterThanOrEqual(9);
    expect(points.filter((c) => !own(c)).map((c) => c.name)).toEqual([]);
    expect(shrineResumeProblems(L)).toEqual([]);
    // the control: a second lantern, the same piece with another number, 1 m off each point, and the rule is broken at every one of them
    const more = points.map((c, i): Solid => ({ ...own(c), id: 990_000 + i, box: { min: { x: c.pos.x + 0.55, y: c.pos.y - 0.4, z: c.pos.z - 0.45 }, max: { x: c.pos.x + 1.45, y: c.pos.y + 1.95, z: c.pos.z + 0.45 } } }));
    expect(shrineResumeProblems({ ...L, solids: [...L.solids, ...more] }).filter((t) => t.includes('not on open ground')).length).toBe(points.length);
  });

  it('from every one of them he gets away in every direction, the way he looks is free, and he is never stuck', () => {
    const bad: string[] = [];
    for (const c of points) {
      const s = own(c), bare = { ...L, solids: L.solids.filter((q) => q !== s) };
      const at = deg(Math.atan2((s.box.min.x + s.box.max.x) / 2 - c.pos.x, (s.box.min.z + s.box.max.z) / 2 - c.pos.z) - (c.yaw ?? 0));
      const [now, was] = [away(L, c), away(bare, c)];
      now.straight.forEach((d, k) => {
        const h = deg((k * Math.PI) / 8);
        // (no more than a graze: straight ahead he comes as far as without it, less half a metre)
        if (k === 0 && d < was.straight[0] - 0.5) bad.push(`${c.name}: the way he looks, ${d.toFixed(1)} m of ${was.straight[0].toFixed(1)}`);
        // (straight at the lantern it stops him, and he steps round it)
        if (Math.max(d, now.round[k]) < Math.min(3, was.straight[k], was.round[k]) - 0.3) bad.push(`${c.name}: at ${h.toFixed(0)}° only ${Math.max(d, now.round[k]).toFixed(1)} m`);
      });
      const stuck = bodySurvey(L, { x0: c.pos.x - 1.6, x1: c.pos.x + 1.6, z0: c.pos.z - 1.6, z1: c.pos.z + 1.6 }, 0.4);
      bad.push(...stuck.stuck.map((t) => `${c.name}: stuck at ${t}`));
      console.log(`SAVE ${c.id} ${c.name}: lantern at ${at.toFixed(0)}°; ahead ${now.straight[0].toFixed(1)} m of ${was.straight[0].toFixed(1)}; least straight ${Math.min(...now.straight).toFixed(1)} of ${Math.min(...was.straight).toFixed(1)}, stepping aside ${Math.min(...now.round).toFixed(1)} of ${Math.min(...was.round).toFixed(1)}; stuck ${stuck.stuck.length} of ${stuck.drops}`);
    }
    expect(bad).toEqual([]);
  }, T);
});
