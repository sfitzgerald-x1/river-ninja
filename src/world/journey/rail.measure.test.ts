// MEASURE ONLY: the footbridge's rails and a real player who leaves the far bank's wood slantwise, by the Mechanics Lead's two questions (2026-12-23).
import { expect, it } from 'vitest';
import { FIXED_DT, type Action } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { farBankTrail } from './farBank';
import { GATES_FORK } from './gatesFork';
type XZ = readonly [number, number];
const TRIES = 20, TWO_S = 120;
it('measure: slantwise at the footbridge, by the Lead’s definitions', () => {
  const B = GATES_FORK.bridge, R = GATES_FORK.rail;
  // the directions the four lines arrive by: their last two points before the bridge (farBank.lines.test.ts)
  const trail = farBankTrail()[0].filter((_, i) => i % 3 === 0);
  const ARRIVE: { name: string; pts: XZ[] }[] = [
    { name: 'slope', pts: [[110, 404], [104, 410], [92, 417]] }, { name: 'middle', pts: [[102, 396], [104, 410], [92, 417]] },
    { name: 'water', pts: [[100, 401], [104, 410], [92, 417]] }, { name: 'trail', pts: [trail[trail.length - 1], [92, 417]] },
    { name: 'straight out of the wood, north of the bridge', pts: [[96, 420], [93, 420]] }, { name: 'straight out of the wood, south of it', pts: [[98, 406], [93, 412]] },
  ];
  // where he is headed: the test's old exit; the place both paths meet; the deck itself, slantwise
  const AIMS: { name: string; at: XZ }[] = [{ name: 'the old exit', at: [70, 421] }, { name: 'the meeting', at: [60, 426] }, { name: 'the deck', at: [82, B.z] }];
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed);
    for (const a of ARRIVE) for (const aim of AIMS) for (const way of ['jumps', 'goes round'] as const) {
      let [touched, held, late, never, river, longest] = [0, 0, 0, 0, 0, 0];
      const worst: string[] = [];
      for (let k = 0; k < TRIES; k++) {
        const rng = new Rng(seed * 1000 + k * 37 + 5);
        const pts = [...a.pts.map(([x, z]): XZ => [x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)]), aim.at];
        const sim = new Sim(L);
        const p = createPlayer({ spawn: { x: pts[0][0], y: sim.physics.groundHeight(pts[0][0], pts[0][1]).y, z: pts[0][1] }, yaw: Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), autoRespawn: false });
        sim.add(p);
        const wait = rng.int(2, 14); // (his reaction to the rail, in steps)
        let [i, first, side, wet, isHeld, round] = [1, -1, 0, false, false, false];
        let done = -1;
        const past: { x: number; z: number; g: boolean; w: boolean }[] = [];
        for (let t = 0; t < 60 * 14; t++) {
          const q = p.pos, dz = q.z - B.z, g = p.motor.grounded;
          const w = sim.physics.waterAt(q.x, q.z), inWater = !!w && q.y < w.surfaceY - 0.2 && !(Math.abs(dz) < B.width / 2 && q.y > 50.5);
          if (inWater && first >= 0) wet = true;
          const along = q.x > B.x0 + R.end - 0.5 && q.x < B.x1 - R.end + 0.5;
          const touch = along && q.y < 51.01 + R.top && Math.abs(Math.abs(dz) - R.v) < R.r + 0.42;
          if (first < 0 && touch) { first = t; side = Math.abs(dz) < R.v ? 1 : -1; } // (1: from the deck, -1: from outside)
          const onDeck = g && q.x > B.x0 && q.x < B.x1 && Math.abs(dz) < R.v - R.r && q.y > 50.9;
          // from outside: standing on the deck or past the bridge; from the deck: off its far end, or over the rail
          if (first >= 0 && done < 0 && (q.x < B.x0 - 0.3 || (side < 0 || aim.name === 'the deck' ? onDeck : Math.abs(dz) > R.v + R.r + 0.3))) done = t;
          // held: 2 s within 0.75 m, off his feet all the while, or ground and air changing four times and more
          past.push({ x: q.x, z: q.z, g, w: inWater });
          if (past.length > TWO_S) past.shift();
          if (past.length === TWO_S && q.x < B.x1 + 3 && q.x > B.x0 - 3 && Math.abs(dz) < 5 && !past.some((r) => r.w) && past.every((r) => Math.hypot(r.x - q.x, r.z - q.z) < 0.75)) {
            const turns = past.filter((r, n) => n > 0 && r.g !== past[n - 1].g).length;
            if (past.every((r) => !r.g) || turns >= 4) isHeld = true;
          }
          if (done >= 0) break;
          while (i < pts.length - 1 && Math.hypot(pts[i][0] - q.x, pts[i][1] - q.z) < 1.8) i++;
          let [tx, tz] = pts[i];
          let press = false;
          if (first >= 0 && t - first >= wait) {
            if (way === 'jumps') press = touch && g && (t - first - wait) % 20 === 0;
            // round the end: from outside to the mouth, from the deck along its middle
            else if (side > 0) [tx, tz] = [B.x0 - 1, B.z];
            // (first out past the rail's end, then in: once past it he does not turn back)
            else {
              round ||= q.x > B.x1 + 0.6 || Math.abs(dz) < 1;
              [tx, tz] = !round ? [B.x1 + 1.4, q.z] : Math.abs(dz) > 1 && q.x < B.x1 + 1.6 && q.x > B.x1 ? [B.x1 + 0.7, B.z] : [B.x1 - 3, B.z];
            }
          }
          const down: Action[] = ['forward', 'sprint'];
          if (press || (!g && p.vel.y > 0)) down.push('jump');
          sim.step(inp({ yaw: Math.atan2(tx - q.x, tz - q.z), down, pressed: press ? ['jump'] : [] }), FIXED_DT);
        }
        if (first < 0) continue;
        touched++;
        if (isHeld) held++;
        if (wet) river++;
        if (done < 0) never++;
        const secs = (done < 0 ? 60 * 14 - first : done - first) * FIXED_DT;
        if (secs > 2) late++;
        longest = Math.max(longest, secs);
        if (isHeld || done < 0 || secs > 2) worst.push(`#${k} ${side > 0 ? 'from the deck' : 'from outside'} ${done < 0 ? 'never' : secs.toFixed(1) + ' s'}${isHeld ? ' HELD' : ''} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
      }
      console.log(`RAIL seed ${seed} ${a.name} -> ${aim.name}, ${way}: touched it ${touched} of ${TRIES}; held ${held}; over 2 s ${late}, never past ${never}; in the river ${river}; longest ${longest.toFixed(2)} s${worst.length ? ' | ' + worst.slice(0, 4).join(' ; ') : ''}`);
    }
  }
  expect(true).toBe(true);
}, 3_000_000);
