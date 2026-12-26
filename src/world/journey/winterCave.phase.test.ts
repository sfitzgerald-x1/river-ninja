// The cliff flood can see a low floor behind the line, not the tunnel over it.
// Try the real F input there. The plan is independent of the collision boxes:
// a missing wall must not enlarge the set of legal landings.
import { expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { WINTER_CAVE as C } from './winterCave';

// West and north offsets from the canes. The south face of the lintel is at 2.
const plan = [
  [-2.15, 2.15, 2, 5], // throat
  [-3, 3, 5, 13], // passage
  [3, 8, 7, 13], // bend
  [8, 20, 5, 17], // chamber
  [11, 15, 17, 19.5], // niche
] as const;
const lip = C.z + 2;
const margin = BODY_SIZE.player.radius + 0.01;

function starts(sim: Sim) {
  const points: Vec3[] = [];
  // Both extremes and a grid no more than 2 m apart, including wall seams.
  function axis(a: number, b: number) {
    const n = Math.ceil((b - a - 2 * margin) / 2);
    return Array.from({ length: n + 1 }, (_, i) => a + margin + (i / n) * (b - a - 2 * margin));
  }
  function add(w: number, n: number, y: number = C.floor) {
    const pos = { x: C.x - w, y, z: C.z + n };
    if (sim.physics.isFree(bodyBox({ pos, ...BODY_SIZE.player }))) points.push(pos);
  }
  for (const [a, b, c, d] of plan) for (const w of axis(a, b)) for (const n of axis(c, d)) add(w, n);
  for (const w of [-2.15 + margin, 0, 2.15 - margin]) {
    add(w, 0);
    add(w, 2 - margin);
  }
  // Re-entrant corners, both sides of the two jambs in the passage and niche.
  for (const w of [-2.15, 2.15]) add(w, 5 + margin);
  for (const n of [7, 13]) add(8 + margin, n);
  for (const w of [11, 15]) add(w, 17 - margin);
  for (const s of sim.level.solids) {
    if (s.tag !== 'winter-cave-stone' && s.tag !== 'winter-cave-lamp') continue;
    const { min, max } = s.box;
    const w = C.x - (min.x + max.x) / 2, n = (min.z + max.z) / 2 - C.z;
    add(w, n, max.y);
    for (const x of [C.x - max.x - margin, w, C.x - min.x + margin])
      for (const z of [min.z - C.z - margin, n, max.z - C.z + margin]) add(x, z);
  }
  return points;
}

function attempt(sim: Sim, start: Vec3, yaw: number, jump: boolean) {
  // Reuse only the finished world's spatial index, never a previous player's
  // charge, cooldown, velocity, anchors or air-step allowance.
  sim.events.clear();
  sim.actors.length = 0;
  sim.player = null;
  sim.time = 0;
  const p = createPlayer({ spawn: { ...start }, yaw, combat: createCombatKit().combat, autoRespawn: false });
  sim.add(p);
  p.grantAbility('phase');
  const idle = scriptedInput([], [], [], yaw);
  for (let i = 0; i < 3; i++) sim.step(idle, FIXED_DT);
  if (!p.motor.grounded || Math.hypot(p.pos.x - start.x, p.pos.y - start.y, p.pos.z - start.z) > 0.05) throw Error(`bad start ${JSON.stringify(start)}`);
  if (jump) {
    sim.step(scriptedInput(['jump'], ['jump'], [], yaw), FIXED_DT);
    for (let i = 1; i < 14; i++) sim.step(scriptedInput(['jump'], [], [], yaw), FIXED_DT);
  }
  const charge = p.hud().abilities?.find(a => a.id === 'phase');
  const from = { ...p.pos };
  const label = `${JSON.stringify(from)} yaw ${yaw} ${jump ? 'jump' : 'stand'}`;
  if (!charge?.unlocked || charge.charges !== 1 || p.motor.grounded === jump || p.body.phaseLockT) throw Error(`not ready: ${label}`);
  sim.step(scriptedInput(['forward'], ['ability3'], [], yaw), FIXED_DT);
  const applied = p.body.snapResult === 'applied';
  if (!applied && p.body.phaseBlock !== 'geometry') throw Error(`no directional Phase: ${label} (${p.body.phaseBlock})`);
  let prev = from;
  let breach = '';
  for (let i = 0; i < 150; i++) {
    const { x, y, z } = p.pos;
    if (!sim.physics.isFree(p.bounds())) breach ||= 'inside rock';
    if (z >= lip && !plan.some(([a, b, c, d]) => C.x - x >= a && C.x - x <= b && z - C.z >= c && z - C.z <= d)) breach ||= 'outside cave';
    if (prev.z >= lip && z < lip) {
      const atLip = prev.x + (x - prev.x) * (lip - prev.z) / (z - prev.z);
      if (Math.abs(atLip - C.x) > 2.15 - BODY_SIZE.player.radius + 0.001) breach ||= 'missed mouth';
    }
    if (p.motor.grounded && y > 70) breach ||= 'above shelf';
    if (i >= 8 && p.motor.grounded && Math.hypot(p.vel.x, p.vel.y, p.vel.z) < 0.01) return { applied, breach, end: { x, y, z }, label };
    prev = { x, y, z };
    sim.step(idle, FIXED_DT);
  }
  throw Error(`did not settle: ${label} → ${JSON.stringify(p.pos)} (${p.motor.mode})`);
}

it('seed 1: Phase can leave D5 only through the mouth, standing or jumping', () => {
  const level = buildJourney(1);
  const back = level.solids.find(s => s.tag === 'winter-cave-wall' && s.box.min.z === C.z + 19.5);
  expect(back).toBeDefined();
  const open = new Sim({ ...level, solids: level.solids.filter(s => s !== back) });
  const control = attempt(open, C.niche, 0, false);
  expect(control.applied && control.end.z > C.z + 19.5 && control.breach === 'outside cave', JSON.stringify(control)).toBe(true);

  const sim = new Sim(level);
  const points = [C.niche, ...starts(sim)];
  expect(points.length).toBeGreaterThan(100);
  for (const jump of [false, true]) {
    let applied = 0, exits = 0, highest = -Infinity;
    for (const point of points) for (let i = 0; i < 16; i++) {
      const shot = attempt(sim, point, i * Math.PI / 8, jump);
      if (shot.breach) throw Error(`${shot.breach}: ${shot.label} → ${JSON.stringify(shot.end)}`);
      if (shot.applied) applied++;
      if (shot.applied && point.z >= lip && shot.end.z < lip) exits++;
      highest = Math.max(highest, shot.end.y);
    }
    console.log('D5 Phase', { jump, starts: points.length, attempts: points.length * 16, applied, exits, highest, controlZ: control.end.z });
    expect(exits).toBeGreaterThan(0);
  }
}, 600_000);
