// @ts-nocheck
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
  // THE NET PUTS HIM BACK ON GROUND HE WALKED ON: so before each fall he walks 2 m on firm ground (`respawn` clears his trail), and then his feet are put into the
  // air as they are (`teleport` would clear it too). `net` off: the same without the net, so that the place alone answers.
  const natural = (p as unknown as { unstuck: (c: unknown) => boolean }).unstuck;
  const setNet = (on: boolean) => { (p as unknown as { unstuck: (c: unknown) => boolean }).unstuck = on ? natural : () => false; };
  const firm = L.checkpoints.map((c) => c.pos).sort((a, b) => Math.hypot(a.x - 34, a.z - 540) - Math.hypot(b.x - 34, b.z - 540))[0];
  console.log(`CV2 he walks first at the checkpoint ${at(firm)}`);
  const place = (s: P3, onFoot: boolean) => {
    p.respawn(onFoot ? s : { ...firm, y: firm.y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
    if (onFoot) return;
    for (let k = 0; k < 120; k++) { const i = emptyInput(); i.cameraYaw = k < 60 ? 0 : Math.PI; i.move = { x: 0, y: 1 }; sim.step(i, FIXED_DT); }
    Object.assign(p.body.pos, s);
    Object.assign(p.body.vel, { x: 0, y: 0, z: 0 });
  };
  const starts: P3[] = [{ x: 34.25, y: 64.02, z: 538.75 }];
  for (let x = 31.3; x <= 35.4; x += 0.5) for (let z = 538.6; z <= 542.7; z += 1) starts.push({ x, y: ph.terrainHeight(x, z) + 1.5, z }, { x, y: ph.terrainHeight(x, z) + 6, z });
  const keys: [string, number | null, boolean][] = [['no key', null, false], ...Array.from({ length: 8 }, (_, d): [string, number, boolean] => [`${d * 45}° held`, d, false]), ...Array.from({ length: 8 }, (_, d): [string, number, boolean] => [`${d * 45}° held and jumping`, d, true])];
  let tries = 0;
  for (const net of [true, false]) for (const [name, d, jump] of keys) {
    setNet(net);
    const out: Record<string, number[]> = { ground: [], returned: [], 'still held': [] }, worst: string[] = [];
    starts.forEach((s, n) => {
      tries++;
      place(s, n === 0);
      back = '';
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
    console.log(`CV2 net ${net ? 'on' : 'off'}, ${name}: of ${starts.length}: on his feet ${say(out.ground)}, returned by the game ${say(out.returned)}, STILL HELD after 15 s ${out['still held'].length}${worst.length ? `: ${worst.join(' | ')}` : ''}`);
  }
  expect(tries).toBe(2 * keys.length * starts.length);

  // THE TOP OF GATE 3's GATEHOUSE (the Palace owner's question): off it on to the coping of wall #2847, and how long until he stands or is given back?
  let off = 0;
  for (const net of [true, false]) for (const sprint of [false, true]) {
    setNet(net);
    const res = { ground: [] as number[], returned: [] as number[], held: [] as string[] };
    let onCoping = 0, most = 0, slow = '';
    for (let x = 28.25; x <= 35.8; x += 0.5) for (let z = 831.75; z <= 836.3; z += 0.5) for (let d = 0; d < 16; d++) {
      const s = { x, y: 86.82, z };
      p.respawn(s, sim.context(emptyInput(), FIXED_DT));
      back = '';
      let left = false, t = 0, on = 0, cop = 0, copMost = 0, done = '';
      for (let k = 0; k < 700 && !done; k++) {
        const input = emptyInput();
        if (k < 42) { input.cameraYaw = (d * Math.PI) / 8; input.move = { x: 0, y: 1 }; if (sprint) input.down.sprint = true; }
        sim.step(input, FIXED_DT);
        if (p.pos.y < 86) left = true;
        if (left) t += FIXED_DT;
        if (Math.abs(p.pos.y - 81) < 0.12 && p.pos.z > 831.1 && p.pos.z < 833.4) (cop += FIXED_DT), (copMost = Math.max(copMost, cop)); else cop = 0;
        if (back) done = 'returned';
        on = left && (p.body.grounded || p.body.mode === 'swim') ? on + 1 : 0;
        if (on >= 20) done = 'ground';
        if (!left && k > 120) break;
      }
      if (!left) continue;
      off++;
      if (copMost > 0) onCoping++;
      if (copMost > most) (most = copMost), (slow = `from ${at(s)} towards ${(d * 22.5).toFixed(0)}°, last at ${at(p.pos)}, ${done || 'still there'}`);
      if (done === 'ground') res.ground.push(t); else if (done === 'returned') res.returned.push(t); else if (res.held.length < 6) res.held.push(`${at(s)} towards ${(d * 22.5).toFixed(0)}° at ${at(p.pos)} ${p.body.mode}`);
    }
    const say = (l: number[]) => (l.length ? `${l.length} (${Math.min(...l).toFixed(1)} … ${Math.max(...l).toFixed(1)} s)` : '0');
    console.log(`CV2 gatehouse, net ${net ? 'on' : 'off'}, ${sprint ? 'sprinting' : 'running'}: on his feet ${say(res.ground)}, returned ${say(res.returned)}, still held ${res.held.length}${res.held.length ? `: ${res.held.join(' | ')}` : ''}; on the coping ${onCoping} times, at most ${most.toFixed(2)} s in one go${slow ? ` (${slow})` : ''}`);
  }
  expect(off).toBeGreaterThan(100);
});
