// THE KING'S FORT: each archer post's own way up, driven with the REAL player (the lead's fort brief, item a): from the
// court floor to the post — the NE tower's broken stair, the north breach's broken stair along the wall-walks to the
// west walk's landing, the vine on the gatehouse's south stub, and the fallen SW tower section as the west walk's
// second way — 30 jittered tries each (start ± 0.5 m, facing ± 0.4 rad), every one standing on the post at the end.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { buildAscent } from '../../world/ascent';
import type { RoutePoint } from '../../world';
import { driveRoute } from './routeDriver';

const level = buildAscent(1);
const FLOOR = 6;
const P = (x: number, z: number, move: RoutePoint['move'] = 'walk'): RoutePoint => ({ x, z, move });

/** The posts' ways up: [start on the court floor, …legs], the post (x, z, top over the floor). */
export const FORT_ROUTES: { name: string; post: { x: number; z: number; top: number }; route: RoutePoint[] }[] = [
  {
    name: "the NE tower's broken stair",
    post: { x: 12.5, z: -121.2, top: 10 },
    route: [P(6, -127), P(9.3, -125.6), P(9.3, -123.4, 'jumpUp'), P(9.3, -122.2, 'jumpUp'), P(9.3, -120.8, 'jumpUp'), P(8.2, -119.3, 'jumpUp'), P(9.4, -119.1, 'jumpUp'), P(10.9, -120.4, 'jumpUp'), P(12.5, -121.2)],
  },
  {
    name: "the north breach's broken stair to the west walk",
    post: { x: -22, z: -134, top: 6 },
    route: [P(-4, -128), P(-6.7, -124.2), P(-6.7, -122, 'jumpUp'), P(-6.7, -121, 'jumpUp'), P(-6.7, -120.3, 'jumpUp'), P(-7.6, -119.3, 'jumpUp'), P(-17, -119.3), P(-20.5, -121.5), P(-22.7, -126.5), P(-22.7, -131), P(-22, -134)],
  },
  {
    name: "the vine on the gatehouse's south stub",
    post: { x: 15, z: -148.4, top: 7.5 },
    route: [P(10, -149), P(12.9, -150), P(14.9, -150, 'climb'), P(15, -148.4)],
  },
  {
    name: 'the fallen SW tower section to the west walk',
    post: { x: -22, z: -134, top: 6 },
    route: [P(-10, -127), P(-16.6, -124.6), P(-17.6, -132), P(-17.6, -142.5), P(-20, -144.6), P(-20, -147.2, 'jumpUp'), P(-20, -150.7, 'jumpUp'), P(-20, -154.2, 'jumpUp'), P(-20, -157.5, 'jumpUp'), P(-22.7, -155, 'jumpUp'), P(-22.7, -138), P(-22, -134)],
  },
];

describe("the King's fort: every archer post's way up, with the real player", () => {
  for (const R of FORT_ROUTES)
    it(`${R.name}: 30 jittered tries, all on the post`, { timeout: 900_000 }, () => {
      const rng = new Rng(4100 + R.name.length);
      const fails: string[] = [];
      const times: number[] = [];
      for (let k = 0; k < 30; k++) {
        const lv = structuredClone(level);
        lv.spawns.enemies = [];
        const sim = new Sim(lv);
        const s = { x: R.route[0].x + (rng.next() - 0.5), z: R.route[0].z + (rng.next() - 0.5) };
        const n = R.route[1];
        const yaw = Math.atan2(n.x - s.x, n.z - s.z) + (rng.next() - 0.5) * 0.8;
        const player = createPlayer({ spawn: { x: s.x, y: sim.physics.groundHeight(s.x, s.z, FLOOR + 1).y + 0.02, z: s.z }, yaw });
        sim.add(player);
        for (let t = 0; t < 20; t++) sim.step(emptyInput(), FIXED_DT);
        const r = driveRoute(sim, player, [{ ...R.route[0], x: s.x, z: s.z }, ...R.route.slice(1)], { legTimeout: 15, arrive: 0.8 });
        const p = player.motor.pos;
        const onPost = Math.hypot(p.x - R.post.x, p.z - R.post.z) < 1.2 && Math.abs(p.y - (FLOOR + R.post.top)) < 0.3 && player.motor.mode === 'ground';
        if (!r.ok || !onPost) fails.push(`try ${k}: ${r.failure ?? `ended at (${p.x.toFixed(1)}, ${(p.y - FLOOR).toFixed(2)}, ${p.z.toFixed(1)})`}`);
        else times.push(r.steps * FIXED_DT);
      }
      times.sort((a, b) => a - b);
      console.log(`fort route — ${R.name}: ${30 - fails.length}/30 on the post${times.length ? `, ${times[0].toFixed(1)}–${times[times.length - 1].toFixed(1)} s (median ${times[times.length >> 1].toFixed(1)} s)` : ''}${fails.length ? `; ${fails.slice(0, 3).join(' | ')}` : ''}`);
      expect(fails).toEqual([]);
    });
});
