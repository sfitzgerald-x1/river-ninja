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
import { FORT_ROUTES } from '../../world/ascent/arenas';
import type { RoutePoint } from '../../world';
import { driveRoute } from './routeDriver';

const level = buildAscent(1);
const FLOOR = 6;
const ROUTES = FORT_ROUTES.map((R) => ({ name: R.name, post: R.post, route: R.legs.map(([x, z, move]): RoutePoint => ({ x, z, move })) }));

describe("the King's fort: every archer post's way up, with the real player", () => {
  for (const R of ROUTES)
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
