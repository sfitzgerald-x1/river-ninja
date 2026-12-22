// THE BROKEN BRIDGE (`addBrokenBridge`) as the built valley has it, over the terrain coder's gorge; seed 1, or 1–12 with
// `JOURNEY_LONG=1`:
//  - its lengths are the numbers given, and other numbers move only the two ends; the halves are level and one step from their banks;
//  - nothing solid stands in the gorge beside it;
//  - THE RECORD fits what is built: the hint ground on the east half, the path from the take-off to the step, the step ending past
//    the west half's end and over it;
//  - the REAL player sprints out along each half, down the middle and along both edges: onto it without a stop, at full speed at
//    its end, never through it;
//  - HE GETS ACROSS BOTH WAYS without Phase, by a sprint, a double jump and a dash: the way on is open. The gap alone is NO LOCK:
//    when the wall of spray is in, this row turns round;
//  - A FALL puts him back on the half he left, at most 10 m from its end, facing the gap, unhurt: by a walk off the end, a short jump, and a
//    full sprint.
import { describe, expect, it } from 'vitest';
import type { Action } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { forwardFromYaw } from '../core/math';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { addBrokenBridge, BROKEN_BRIDGE, BROKEN_BRIDGE_OF, FOREST_BRIDGES_OF } from './forestBridges';
import { longForm } from './journey/mode';
import { STRETCH_OF } from './stretch';
import { gorgeEast } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const EAST = gorgeEast(691);
const B = BROKEN_BRIDGE;

describe('the broken bridge', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 1_200_000 }, () => {
      const L = buildJourney(seed);
      L.spawns.enemies = [];
      const b = BROKEN_BRIDGE_OF.get(L)!;
      expect(b).toBeTruthy();
      const bad: string[] = [];
      const say = (m: string) => void (bad.length < 40 && bad.push(m));
      const mine = L.solids.filter((s) => b.solids.includes(s.id));
      if (EAST - b.east.end !== B.reach || b.east.end - b.west.end !== B.gap) say(`the gap runs x ${b.west.end} … ${b.east.end}`);
      if (Math.max(b.steps.west, b.steps.east) > 0.3) say(`steps of ${b.steps.west.toFixed(2)} / ${b.steps.east.toFixed(2)} m onto the halves`);
      if (mine.length !== 4 || mine.some((s) => s.box.max.y !== b.top)) say(`${mine.length} pieces, not all level`);
      const others = L.solids.filter((s) => !mine.includes(s) && s.box.max.x > b.rims.west + 0.1 && s.box.min.x < EAST - 0.1 && s.box.max.z > 686 && s.box.min.z < 698);
      const listed = STRETCH_OF.get(L)!.replaced!.filter((q) => q.kind === 'solid' && q.added && q.by === 'the bridges').map((q) => q.id);
      if (b.solids.some((id) => !listed.includes(id)) || !FOREST_BRIDGES_OF.get(L)!.every((q) => listed.includes(q.solid))) say(`not all pieces are in the stretch's list: ${listed.join(', ')}`);
      if (others.length) say(`beside it stands ${others.map((s) => `${s.tag} #${s.id}`).join(', ')}`);
      {
        const M = { ...L, zones: [...L.zones], decor: [...L.decor], solids: L.solids.filter((s) => !b.solids.includes(s.id)) };
        const other = addBrokenBridge(M, { east: EAST }, { ...B, reach: 6, gap: 20.5 });
        if (other.east.end !== EAST - 6 || other.west.end !== EAST - 26.5 || other.top !== b.top || other.west.bank !== b.west.bank || other.east.bank !== b.east.bank) say('other lengths move more than the two ends');
        expect(() => addBrokenBridge(M, { east: EAST }, { ...B, gap: 40 })).toThrow(/past the west one/);
      }
      // THE RECORD
      const c = b.crossing;
      const inHint = (q: { x: number; y: number; z: number }) => q.x >= c.hint.min.x && q.x <= c.hint.max.x && q.y >= c.hint.min.y && q.y <= c.hint.max.y && q.z >= c.hint.min.z && q.z <= c.hint.max.z;
      if (!inHint(c.takeOff) || c.hint.min.x < b.east.end || c.hint.max.x > b.east.bank) say('the record: the hint ground is not on the east half, or the take-off not in it');
      if (c.path.some((q, k) => k > 0 && q.x >= c.path[k - 1].x)) say('the record: the path turns back');
      if (c.lip.x !== b.west.end || c.step.to.x > c.lip.x - 0.4 || c.step.to.y < c.lip.y) say(`the record: the step ends at (${c.step.to.x}, ${c.step.to.y}), the edge is (${c.lip.x}, ${c.lip.y})`);

      const sim = new Sim(L);
      const p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, maxHp: 999 });
      sim.add(p);
      const returned: { x: number }[] = [];
      sim.events.on('playerReturned', (e) => returned.push({ x: e.pos.x }));
      const put = (x: number, z: number, settle = 10) => {
        p.respawn({ x, y: sim.physics.groundHeight(x, z).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < settle; k++) sim.step(emptyInput(), FIXED_DT);
        returned.length = 0;
      };
      const sides = [
        { name: 'west', dir: -1, start: EAST + 5, half: b.east, goal: b.west.end },
        { name: 'east', dir: 1, start: b.rims.west - 5, half: b.west, goal: b.east.end },
      ];
      const speeds: string[] = [];
      const over: string[] = [];
      const falls: string[] = [];
      for (const { name, dir, start, half, goal } of sides) {
        const yaw = (dir * Math.PI) / 2;
        const out = () => (p.pos.x - half.end) * dir;
        for (const dz of [0, -1.5, 1.5]) {
          // THE RUN OUT
          put(start, 691 + dz);
          let at = 0;
          let k = 0;
          let top = 0;
          const slow: string[] = [];
          for (; k < 400 && out() < 0; k++) {
            sim.step(inp({ yaw, down: ['forward', 'sprint'] as Action[] }), FIXED_DT);
            // (slowed: a loss of speed, wherever he is on his way up to a full sprint)
            const v = p.vel.x * dir;
            top = Math.max(top, v);
            if (v < top - 1) slow.push(`${v.toFixed(1)} m/s at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
            if (out() < -0.4) {
              at = Math.abs(p.vel.x);
              if ((p.pos.x - half.bank) * dir > 1 && p.pos.y < b.top - 0.1) say(`through the deck at x ${p.pos.x.toFixed(1)}`);
            }
          }
          if (k >= 400) say(`going ${name} along z ${691 + dz}: stopped at x ${p.pos.x.toFixed(1)}`);
          else if (slow.length) say(`going ${name} along z ${691 + dz}: slowed for ${slow.length} ticks, ${slow[0]} … ${slow[slow.length - 1]}`);
          speeds.push(at.toFixed(1));
          // ACROSS
          const tally: Record<string, number> = {};
          for (const dash of [false, true])
            for (const vy of [1, -2, -5]) {
              put(start, 691 + dz);
              let jumps = 0;
              let dashed = false;
              let there = false;
              for (let q = 0; q < 500 && !there && !returned.length; q++) {
                const a = jumps === 0 && out() > -0.8;
                const c2 = jumps === 1 && p.vel.y < vy && out() > 1;
                const d = dash && !dashed && jumps === 2 && p.vel.y < -2;
                if (a || c2) jumps++;
                if (d) dashed = true;
                const hang = p.motor.mode === 'ledgeHang';
                sim.step(inp({ yaw, down: ['forward', 'sprint', ...(jumps ? ['jump'] : [])] as Action[], pressed: [...(a || c2 || (hang && q % 10 === 0) ? ['jump'] : []), ...(d ? ['dodge'] : [])] as Action[] }), FIXED_DT);
                there = p.motor.grounded && (p.pos.x - goal) * dir > -0.4 && p.pos.y > b.top - 0.1;
              }
              const key = dash ? 'double jump + dash' : 'double jump';
              tally[key] = (tally[key] ?? 0) + (there ? 1 : 0);
            }
          if (tally['double jump + dash'] < 3) say(`going ${name} along z ${691 + dz}: ${tally['double jump + dash']} of 3 across by a double jump and a dash`);
          over.push(`${name} z ${691 + dz}: ${Object.entries(tally).map(([m, n]) => `${m} ${n}/3`).join(', ')}`);
        }
        // THE FALLS
        for (const what of ['a walk off the end', 'one short jump', 'a full sprint off the end'] as const) {
          // (the sprint is held to the last: on the water he would run on, over any zone that stops under the surface)
          const jump = what === 'one short jump';
          const sprint = what.startsWith('a full sprint');
          put(sprint ? start : half.end - dir * 7, 691, 30);
          const hp = p.hp();
          let ticks = 0;
          let off = 0;
          for (let k = 0; k < 900 && !returned.length; k++) {
            const leap = jump && out() > -1;
            sim.step(inp({ yaw, down: leap ? [] : sprint ? ['forward', 'sprint'] : ['forward'], pressed: leap && !off ? ['jump'] : [] }), FIXED_DT);
            if (leap) off = 1;
            if (out() > 0) ticks++;
          }
          if (!returned.length) {
            say(`going ${name}, ${what}: no return, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)})`);
            continue;
          }
          for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
          const back = -out();
          if (back < 0 || back > 10 || Math.abs(p.pos.y - b.top) > 0.1) say(`going ${name}, ${what}: put back ${back.toFixed(1)} m from the end, at height ${p.pos.y.toFixed(1)}`);
          if (forwardFromYaw(p.yaw).x * dir < 0.7) say(`going ${name}, ${what}: put back facing away`);
          if (p.hp() !== hp) say(`going ${name}, ${what}: it cost him ${hp - p.hp()}`);
          if (ticks > 180) say(`going ${name}, ${what}: ${(ticks / 60).toFixed(1)} s until he was back`);
          falls.push(`${name}, ${what} → ${back.toFixed(1)} m from the end after ${(ticks / 60).toFixed(1)} s`);
        }
      }
      console.log(
        `BROKEN BRIDGE seed ${seed}: west half x ${b.west.bank} … ${b.west.end}, gap ${B.gap} m, east half x ${b.east.end} … ${b.east.bank}, top ${b.top}, ${b.steps.west.toFixed(2)} / ${b.steps.east.toFixed(2)} m over the banks; ` +
          `at the ends he runs ${speeds.join(', ')} m/s\n  across without Phase: ${over.join('; ')}\n  falls: ${falls.join('; ')}; faults ${bad.length}`,
      );
      expect(bad).toEqual([]);
    });
});
