// @ts-nocheck
// PROBE ONLY: Sol's hold at the slot gorge's north end (on 32f170ac), on several shapes of the fill, with whatever motor this checkout has.
//  (1) HANGING: from the last 8 m of both run-rocks' tops, every chain of moves in 24 directions (and Sol's own yaw): the longest he is in the air without
//      moving 3 cm, not swimming, not at an edge. Sol: 179 ticks from the east rock's middle at z 915.4, yaw π/2 − 0.9, chain 5.
//  (2) SHAKING: holding forward 72 ways for 6 s from 8 places on each rock, running and sprinting: within 0.75 m for 2 s and off his feet at least once (the lead).
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { buildJourney } from '../../ascent/journey';
import { chainStep, CHAINS, realPlayer } from '../../realTries.testkit';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
const at = (q) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
it('Sol’s approach on five shapes of the fill', { timeout: 7_200_000 }, () => {
  const L = buildJourney(1), [W, E] = gorgeRocks(L).map((s) => s.box), top = E.max.y;
  const own = L.solids.filter((s) => s.tag === GORGE_FILL.tag);
  for (const s of own) console.log(`SOL piece #${s.id} ${at(s.box.min)} … ${at(s.box.max)}`);
  for (const z of [914, 916, 918, 920, 922, 923, 924]) console.log(`SOL ground z ${z}: ${Array.from({ length: 13 }, (_, i) => new Sim(L).physics.terrainHeight(57 + i * 0.5, z).toFixed(1)).join(' ')} (x 57 … 63)`);
  const high = (s, up) => ({ ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, top + up, s.box.max.z) });
  const east = own.find((s) => s.box.min.x >= E.max.x - 0.01 && s.box.min.x < E.max.x + 0.1);
  /** the east piece as an edge `w` wide beside the rock at `up`, and the rest level with the rock */
  const edge = (w, up) => [high({ ...east, box: { min: { ...east.box.min }, max: { ...east.box.max, x: E.max.x + w } } }, up), high({ ...east, id: 990001, box: { min: { ...east.box.min, x: E.max.x + w }, max: { ...east.box.max } } }, 0)];
  const west = own.find((s) => s.box.max.x < E.min.x), corner = own.find((s) => s !== east && s !== west);
  const shapes = {
    'as built, all 0.6 up': own,
    'level with the rocks': own.map((s) => high(s, 0)),
    'east level, the rest 0.6 up': [west, high(east, 0), corner],
    'east: an edge of 0.3 m 0.6 up, the rest of it and the corner level': [west, ...edge(0.3, 0.6), high(corner, 0)],
    'east: an edge of 0.6 m 0.6 up, the rest of it and the corner level': [west, ...edge(0.6, 0.6), high(corner, 0)],
    'all 0.45 up': own.map((s) => high(s, 0.45)),
  };
  let n = 0;
  for (const [name, pieces] of Object.entries(shapes)) {
    const M = { ...L, solids: [...L.solids.filter((s) => !own.includes(s)), ...pieces], spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] };
    const sim = new Sim(M), { p } = realPlayer(sim);
    let put = 0;
    sim.events.on('playerReturned', () => void put++);
    const hang = (start, yaw, chain) => {
      p.respawn(start, sim.context(emptyInput(), FIXED_DT));
      let spot = { ...p.pos }, still = 0, most = 0, where = null;
      for (let k = 0; k < 420; k++) {
        chainStep(sim, p, yaw, k, CHAINS[chain]);
        const q = p.pos;
        if (Math.hypot(q.x - spot.x, q.y - spot.y, q.z - spot.z) >= 0.03) (spot = { ...q }), (still = 0);
        else if (!p.body.grounded && p.body.mode !== 'swim' && p.body.mode !== 'ledgeHang') { if (++still > most) (most = still), (where = { ...q }); }
        else still = 0;
      }
      n++;
      return { most, where };
    };
    const sol = CHAINS.map((_, c) => hang({ x: (E.min.x + E.max.x) / 2, y: top + 0.02, z: 915.4 }, Math.PI / 2 - 0.9, c));
    console.log(`SOL ${name}: Sol's start and yaw, ticks hanging by chain 1 … ${CHAINS.length}: ${sol.map((r) => r.most).join(' ')}; the longest at ${at(sol.reduce((a, b) => (b.most > a.most ? b : a)).where ?? { x: 0, y: 0, z: 0 })}`);
    // (for movement: the ground under his middle and the four corners of his footprint, 0.315 m out, where Sol's chains hang longest)
    const foot = (q) => [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => sim.physics.terrainHeight(q.x + i * 0.315, q.z + j * 0.315).toFixed(2)).join(' ');
    for (const [c, r] of sol.entries()) if (r.most > 30) console.log(`SOL ${name}: chain ${c + 1} hangs ${r.most} ticks at (${r.where.x.toFixed(3)}, ${r.where.y.toFixed(3)}, ${r.where.z.toFixed(3)}); ground under middle, -x-z, +x-z, -x+z, +x+z: ${foot(r.where)}`);
    const all = [];
    let tries = 0;
    for (const [side, B] of [['west', W], ['east', E]]) for (let z = B.max.z - 8; z <= B.max.z - 0.1; z += 0.4) for (let c = 0; c < CHAINS.length; c++) for (let d = 0; d < 24; d++) {
      const start = { x: (B.min.x + B.max.x) / 2, y: B.max.y + 0.02, z }, yaw = (d * Math.PI) / 12, r = hang(start, yaw, c);
      tries++;
      if (r.most > 30) all.push({ ...r, what: `${side} z ${z.toFixed(1)}, ${d * 15}°, chain ${c + 1}: ${r.most} ticks at ${at(r.where)}` });
    }
    all.sort((a, b) => b.most - a.most);
    console.log(`SOL ${name}: ${all.length} of ${tries} hang over 0.5 s; put back ${put} times; the longest: ${all.slice(0, 6).map((r) => r.what).join(' | ') || 'none'}`);
    const bad = [];
    let held = 0;
    for (const [side, B] of [['west', W], ['east', E]]) for (let i = 0; i < 8; i++) for (let d = 0; d < 72; d++) for (const sprint of [false, true]) {
      const start = { x: (B.min.x + B.max.x) / 2, y: B.max.y + 0.02, z: B.min.z + 1 + ((B.max.z - B.min.z - 2) * i) / 7 };
      p.respawn(start, sim.context(emptyInput(), FIXED_DT));
      held++;
      let anchor = { ...p.pos }, near = 0, off = false;
      for (let k = 0; k < 360; k++) {
        const input = emptyInput();
        input.cameraYaw = (d * Math.PI) / 36;
        input.move = { x: 0, y: 1 };
        input.down = { ...input.down, forward: true, sprint };
        sim.step(input, FIXED_DT);
        const q = p.pos;
        if (Math.hypot(q.x - anchor.x, q.y - anchor.y, q.z - anchor.z) > 0.75) (anchor = { ...q }), (near = 0), (off = false);
        else near++, (off ||= !p.body.grounded && p.body.mode !== 'swim');
        if (near >= 120 && off) { bad.push(`${side} z ${start.z.toFixed(1)}, ${d * 5}° ${sprint ? 'sprinting' : 'running'} at ${at(q)}`); break; }
      }
    }
    console.log(`SOL ${name}: holding forward, ${bad.length} of ${held} held within 0.75 m for 2 s: ${bad.slice(0, 4).join(' | ') || 'none'}`);
  }
  expect(n).toBeGreaterThan(1000);
});
