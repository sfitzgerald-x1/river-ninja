// OVER THE DRILL YARD's WEST WALL: DOES THE HILLSIDE GIVE HIM BACK ON HIS OWN SIDE? (the Mechanics Lead, 2026-12-23) He cannot get up there by
// himself any more, so he stands in the yard first (his last safe ground) and is then SET DOWN on the wall's top (x -40, 83). Test, not game code.
//   WEST=1
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { inp } from './testkit';
import { at, put, rig, stands, valley } from './valleyKit';

it('set down on the west wall he ends on his own side', () => {
  const L = valley(1), hf = new Heightfield(L.terrain), { sim, p } = rig(L, false);
  const ends = new Map<string, number>(), odd: string[] = [];
  let tries = 0, noStart = 0, out = 0, back = 0;
  const lane: string[] = [];
  // (the audit's flight: z 818 north-west; round it every 25 cm; and his control, due west from z 791.5, which comes back to the yard on main too)
  for (let z = 791.5; z <= 820; z += z < 792 ? 25.5 : 0.25) for (const [name, yaw, y] of [z < 792 ? ['CONTROL west', -Math.PI / 2, 1] : ['north-west', -Math.PI / 4, 1]] as [string, number, number][]) {
    if (!put(sim, p, hf, -28, 805, yaw)) { noStart++; continue; }
    for (let k = 0; k < 30; k++) sim.step(inp({ yaw }), FIXED_DT);
    const home = at(p.pos);
    p.pos.x = -40.05; p.pos.y = 83.05; p.pos.z = z;
    sim.step(inp({ yaw }), FIXED_DT);
    if (Math.abs(p.pos.y - 83) > 0.6) { noStart++; continue; }
    tries++;
    let low = p.pos.y, west = false, returned = '', last = { ...p.pos };
    const track: string[] = [];
    let mode = '';
    for (let k = 0; k < 12 * 60; k++) {
      sim.step(inp({ yaw, move: { x: 0, y: returned ? 0 : y } }), FIXED_DT);
      if (p.pos.x < -40.5) west = true;
      if (!returned && Math.hypot(p.pos.x - last.x, p.pos.z - last.z) > 2.5) returned = `${at(last)} to ${at(p.pos)} after ${(k / 60).toFixed(1)} s`;
      last = { ...p.pos };
      low = Math.min(low, p.pos.y);
      const now = `${p.motor.mode}${stands(p) ? '+' : ''}`;
      if (now !== mode || k % 15 === 0 || returned.endsWith(`after ${(k / 60).toFixed(1)} s`)) track.push(`${k}: ${at(p.pos)} ${now}`);
      mode = now;
    }
    console.log(`TRACE ${name}, z ${z}, ${returned || 'no return'}: ${track.slice(0, 45).join(' > ')}`);
    if (west) out++;
    if (returned) back++;
    // the lane behind the shut gate 2 (the Arrow Walk), down on its floor
    if (returned && p.pos.y < 72 && p.pos.z >= 822) lane.push(`${name}, z ${z}: ${returned}`);
    const own = p.pos.x > -39.5 && p.pos.x < 62 && p.pos.z > 788.6 && p.pos.z < 822;
    const key = `${west ? 'went out west' : 'fell into the yard'}, ${returned ? 'given back' : 'not given back'}, ends ${own ? 'IN THE YARD' : 'OUTSIDE IT'}${stands(p) ? '' : ', not standing'}`;
    ends.set(key, (ends.get(key) ?? 0) + 1);
    if ((ends.get(key) ?? 0) <= 2 || (!own && odd.length < 12)) odd.push(`${name}, z ${z}: stood ${home}, ${returned || 'no return'}, lowest ${low.toFixed(1)}, ends ${at(p.pos)} ${p.motor.mode}: ${key}`);
  }
  console.log(`WEST: SET DOWN on the top, ${tries} tries (${noStart} refused); out over the wall ${out}, given back ${back}`);
  for (const [k, n] of ends) console.log(`WEST ${n} x ${k}`);
  for (const o of odd) console.log(`   ${o}`);
  console.log(`WEST given back into the lane past gate 2: ${lane.length} of ${back}: ${lane.join(' ; ')}`);
  expect(tries).toBeGreaterThan(8);
  expect(back, 'given back at all').toBeGreaterThan(0);
  expect(lane, 'given back past the shut gate 2').toEqual([]);
}, 900_000);
