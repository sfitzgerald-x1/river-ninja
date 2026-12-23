// @ts-nocheck
// PROBE ONLY: the 62 of 2,304 tries (c6a6477d, holding forward from both run-rocks) in which he stays within 0.75 m for 2 s and is off his feet at least once, far down in the
// gorge. Where is each, what is it by the lead's words (hang, shake, trapped), and is he free when he (a) lets go for 2 s, (b) jumps once with forward still held, (c) turns
// round and walks? FREE: 1.5 m away within 3 s; letting go: on his feet, or away.
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { buildJourney } from '../../ascent/journey';
import { realPlayer } from '../../realTries.testkit';
import { gorgeRocks } from './gorgeFill';
const at = (q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
it('the places far down in the gorge', { timeout: 3_600_000 }, () => {
  const L = buildJourney(1), [W, E] = gorgeRocks(L).map((s) => s.box);
  const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] }), { p } = realPlayer(sim);
  let put = 0;
  sim.events.on('playerReturned', () => void put++);
  const step = (yaw, walk, sprint, jump = false) => {
    const i = emptyInput();
    i.cameraYaw = yaw;
    if (walk) (i.move = { x: 0, y: 1 }), (i.down = { ...i.down, forward: true, sprint, jump }), (i.pressed = { ...i.pressed, jump });
    sim.step(i, FIXED_DT);
  };
  const off = () => !p.body.grounded && p.body.mode !== 'swim' && p.body.mode !== 'ledgeHang';
  /** plays the try up to the moment he counts as held; null: he never does */
  const upTo = (start, yaw, sprint) => {
    p.respawn(start, sim.context(emptyInput(), FIXED_DT));
    let anchor = { ...p.pos }, track = [];
    for (let k = 0; k < 360; k++) {
      step(yaw, true, sprint);
      const q = p.pos;
      if (Math.hypot(q.x - anchor.x, q.y - anchor.y, q.z - anchor.z) > 0.75) (anchor = { ...q }), (track = []);
      else track.push(off());
      if (track.length >= 120 && track.some(Boolean)) {
        const n = track.filter(Boolean).length, flips = track.filter((o, i) => i && o !== track[i - 1]).length;
        return { what: n === track.length ? 'HANG' : flips >= 4 ? 'SHAKE' : 'TRAPPED', n, flips, q: { ...q } };
      }
    }
    return null;
  };
  const list = [], by = {};
  let tries = 0;
  for (const [side, B] of [['west', W], ['east', E]]) for (let i = 0; i < 8; i++) for (let d = 0; d < 72; d++) for (const sprint of [false, true]) {
    const start = { x: (B.min.x + B.max.x) / 2, y: B.max.y + 0.02, z: B.min.z + 1 + ((B.max.z - B.min.z - 2) * i) / 7 }, yaw = (d * Math.PI) / 36;
    tries++;
    const h = upTo(start, yaw, sprint);
    if (!h) continue;
    const free = {};
    for (const how of ['lets go', 'jumps', 'turns']) {
      upTo(start, yaw, sprint);
      const from = { ...p.pos }, was = put;
      let far = 0, stood = 0;
      for (let k = 0; k < 180; k++) {
        if (how === 'lets go') step(yaw, false, false);
        else step(how === 'turns' ? yaw + Math.PI : yaw, true, sprint, how === 'jumps' && k === 0);
        far = Math.max(far, Math.hypot(p.pos.x - from.x, p.pos.y - from.y, p.pos.z - from.z));
        stood = off() ? 0 : stood + 1;
      }
      free[how] = put > was ? 'PUT BACK' : far >= 1.5 || (how === 'lets go' && stood >= 60) ? 'free' : 'NOT FREE';
      const k = `${h.what}, ${how}: ${free[how]}`;
      by[k] = (by[k] ?? 0) + 1;
    }
    list.push(`${side} z ${start.z.toFixed(1)}, ${d * 5}° ${sprint ? 'sprinting' : 'running'}: ${h.what} (${h.n} of 120 ticks off his feet, ${h.flips} changes) at ${at(h.q)}; lets go ${free['lets go']}, jumps ${free.jumps}, turns ${free.turns}`);
  }
  console.log(`G62 ${list.length} of ${tries}; ${Object.entries(by).sort().map(([k, v]) => `${k} ${v}`).join('; ')}`);
  for (const l of list) console.log(`G62 ${l}`);
  expect(tries).toBe(2304);
});
