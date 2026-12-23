// PROBE ONLY: beside the Hollow Ronin's exit seal, at about (33.3, 61.5, 540.6), he was still in the air 5 s after a fall. Does he get out, how, and after
// how long: with no key, with each direction held, and jumping? And is there a place beside it he falls in from on foot?
import { expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
type P3 = { x: number; y: number; z: number };
const at = (p: P3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
it('the crevice beside the Ronin’s exit, 15 s each', { timeout: 3_600_000 }, () => {
  const L = buildJourney(1), ph = new PhysicsWorld(L);
  for (const s of L.solids) if (s.box.min.x < 37 && s.box.max.x > 31 && s.box.min.z < 546 && s.box.max.z > 536) console.log(`CV2 solid #${s.id} ${s.tag} ${at(s.box.min)} … ${at(s.box.max)} slideTop ${!!s.slideTop} climbable ${!!s.climbable}`);
  for (const z of [537.75, 538.75, 540.25, 541.75, 543.25, 544.75]) console.log(`CV2 ground z ${z}: ${Array.from({ length: 15 }, (_, i) => ph.terrainHeight(30 + i * 0.5, z).toFixed(1)).join(' ')} (x 30 … 37)`);
  const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] }), p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0 });
  sim.add(p);
  let back = '';
  sim.events.on('playerReturned', (e) => { back = e.reason; });
  const starts: P3[] = [{ x: 34.25, y: 64.02, z: 538.75 }];
  for (let x = 31.3; x <= 35.4; x += 0.5) for (let z = 538.6; z <= 542.7; z += 1) starts.push({ x, y: ph.terrainHeight(x, z) + 1.5, z }, { x, y: ph.terrainHeight(x, z) + 6, z });
  const keys: [string, number | null, boolean][] = [['no key', null, false], ...Array.from({ length: 8 }, (_, d): [string, number, boolean] => [`${d * 45}° held`, d, false]), ...Array.from({ length: 8 }, (_, d): [string, number, boolean] => [`${d * 45}° held and jumping`, d, true])];
  let tries = 0;
  for (const [name, d, jump] of keys) {
    const out: Record<string, number[]> = { ground: [], returned: [], 'still held': [] }, worst: string[] = [];
    starts.forEach((s, n) => {
      tries++;
      back = '';
      p.respawn(s, sim.context(emptyInput(), FIXED_DT));
      // (the first start is a place on foot: he walks off it to the west, as the sweep did)
      let k = 0, on = 0, lo = { ...s }, hi = { ...s }, reason = 'still held';
      for (; k < 900; k++) {
        const input = emptyInput();
        const dir = n === 0 && k < 42 ? 6 : k >= 90 ? d : null;
        if (dir !== null) { input.cameraYaw = (dir * Math.PI) / 4; input.move = { x: 0, y: 1 }; }
        if (jump && k >= 90 && k % 30 === 0) input.pressed = { ...input.pressed, jump: true };
        if (k === 600) (lo = { ...p.pos }), (hi = { ...p.pos });
        sim.step(input, FIXED_DT);
        for (const q of ['x', 'y', 'z'] as const) (lo[q] = Math.min(lo[q], p.pos[q])), (hi[q] = Math.max(hi[q], p.pos[q]));
        if (back) { reason = 'returned'; break; }
        on = p.body.grounded || p.body.mode === 'swim' ? on + 1 : 0;
        if (on >= 20 && k >= 60) { reason = 'ground'; break; }
      }
      out[reason].push((k + 1) * FIXED_DT);
      if (reason === 'still held' && worst.length < 5) worst.push(`${at(s)}: in the last 5 s between ${at(lo)} and ${at(hi)}, ${p.body.mode}`);
    });
    const say = (l: number[]) => (l.length ? `${l.length} (${Math.min(...l).toFixed(1)} … ${Math.max(...l).toFixed(1)} s)` : '0');
    console.log(`CV2 ${name}: of ${starts.length}: on his feet ${say(out.ground)}, returned by the game ${say(out.returned)}, STILL HELD after 15 s ${out['still held'].length}${worst.length ? `: ${worst.join(' | ')}` : ''}`);
  }
  expect(tries).toBe(keys.length * starts.length);
});
