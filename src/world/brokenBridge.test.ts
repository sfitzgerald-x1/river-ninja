// THE BROKEN BRIDGE (`addBrokenBridge`) as the built valley has it, over the terrain coder's gorge; seed 1, or 1–12 with
// `JOURNEY_LONG=1`:
//  - its lengths are the numbers given, and other numbers move only the two ends; the halves are level and one step from their banks;
//  - nothing solid stands in the gorge beside it;
//  - the REAL player sprints out along each half, down the middle and along both edges: onto it without a stop, at full speed at
//    its end, never through it;
//  - HE GETS ACROSS BOTH WAYS without Phase, by a sprint, a double jump and a dash: the way on is open, and nothing stands
//    in the gap: no spray, no record of a crossing that needs a power;
//  - WHAT IS LEFT IN THE GAP: two pieces under the decks, no gap between tops over 3 m;
//  - A FALL puts him back on the half he LEFT, at most 10 m from its end, unhurt, within 2.5 s: off the half and off each piece he has
//    jumped to, from its middle and from its far edge, to both sides, going either way. Never on a piece, never over on the other half.
import { describe, expect, it } from 'vitest';
import type { Action } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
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
      // (what stands in the gap: under the decks, wide enough to land on, no gap over 3 m and none a body wedges in)
      const tops = [[b.east.end, b.east.end], ...b.pieces.map((q) => [q.box.max.x, q.box.min.x]), [b.west.end, b.west.end]];
      const gaps = tops.slice(1).map((q, k) => tops[k][1] - q[0]);
      if (b.pieces.length !== 2 || b.pieces.some((q) => q.box.max.y >= b.top || q.box.max.x - q.box.min.x < 3 || q.box.max.z - q.box.min.z < 3)) say('the pieces in the gap are too high or too small');
      if (gaps.some((g) => g < 1.5 || g > 3)) say(`gaps of ${gaps.map((g) => g.toFixed(1)).join(', ')} m`);
      const others = L.solids.filter((s) => !mine.includes(s) && !b.pieces.some((q) => q.solid === s.id) && s.box.max.x > b.rims.west + 0.1 && s.box.min.x < EAST - 0.1 && s.box.max.z > 686 && s.box.min.z < 698);
      const listed = STRETCH_OF.get(L)!.replaced!.filter((q) => q.kind === 'solid' && q.added && q.by === 'the bridges').map((q) => q.id);
      if ([...b.solids, ...b.pieces.map((q) => q.solid)].some((id) => !listed.includes(id)) || !FOREST_BRIDGES_OF.get(L)!.every((q) => listed.includes(q.solid))) say(`not all pieces are in the stretch's list: ${listed.join(', ')}`);
      if (others.length) say(`beside it stands ${others.map((s) => `${s.tag} #${s.id}`).join(', ')}`);
      {
        const M = { ...L, zones: [...L.zones], decor: [...L.decor], solids: L.solids.filter((s) => !b.solids.includes(s.id) && !b.pieces.some((q) => q.solid === s.id)) };
        const other = addBrokenBridge(M, { east: EAST }, { ...B, reach: 6, gap: 20.5 });
        if (other.east.end !== EAST - 6 || other.west.end !== EAST - 26.5 || other.top !== b.top || other.west.bank !== b.west.bank || other.east.bank !== b.east.bank) say('other lengths move more than the two ends');
        expect(() => addBrokenBridge(M, { east: EAST }, { ...B, gap: 40 })).toThrow(/past the west one/);
      }
      if (L.crossings?.length || L.zones.some((q) => q.tag === 'spray')) say('a crossing that needs a power is still recorded');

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
        // THE FALLS: from the half and from each piece he has jumped to, off both sides, from the top's middle and from its far edge
        // (the nearest he can have stood to the other half): back on the half he LEFT, near its end
        const stops = dir < 0 ? b.pieces : [...b.pieces].reverse();
        const run = (down: Action[], pressed: Action[] = [], y = yaw) => sim.step(inp({ yaw: y, down, pressed }), FIXED_DT);
        const stands = (i: number) => {
          const { min, max } = stops[i].box;
          return p.motor.grounded && Math.abs(p.pos.y - max.y) < 0.1 && p.pos.x > min.x && p.pos.x < max.x;
        };
        /** from the half to the top of piece `last`, jump by jump, from a standing start: he lets go `early` m before a top's middle and
         *  brakes past it. True when he ends standing on it without having fallen on the way */
        const jumpTo = (last: number, early: number) => {
          put(half.end - dir * 4, 691, 30);
          for (let i = 0; i <= last; i++) {
            const from = i ? stops[i - 1].box : null;
            const edge = from ? (dir < 0 ? from.min.x : from.max.x) : half.end;
            const mid = (stops[i].box.min.x + stops[i].box.max.x) / 2;
            let leapt = false;
            for (let k = 0; k < 200; k++) {
              const past = (p.pos.x - mid) * dir;
              const leap = !leapt && p.motor.grounded && (edge - p.pos.x) * dir < 0.6;
              const down: Action[] = past < -early ? ['forward'] : past > 0 && leapt ? ['back'] : [];
              run(leapt || leap ? [...down, 'jump'] : down, leap ? ['jump'] : []);
              if (leap) leapt = true;
              else if (leapt && p.motor.grounded) break;
              if (returned.length || p.motor.mode === 'ledgeHang') return false;
            }
            for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
            if (returned.length || !stands(i)) return false;
          }
          return true;
        };
        for (let onto = 0; onto <= stops.length; onto++)
          for (const far of [false, true])
            for (const [what, turn] of [['left', Math.PI / 2], ['right', -Math.PI / 2]] as const) {
              const name2 = `going ${name}, ${onto ? `piece ${onto}` : 'the half'}, off the ${what} from its ${far ? 'far edge' : 'middle'}`;
              if (onto) {
                if (![0.6, 1.2, 1.8, 2.4, 3, 0].some((early) => jumpTo(onto - 1, early))) {
                  say(`${name2}: he did not get to stand on it in 6 tries`);
                  continue;
                }
              } else put(half.end - dir * 3, 691, 30);
              const box = onto ? stops[onto - 1].box : null;
              const lip = box ? (dir < 0 ? box.min.x : box.max.x) : half.end;
              // (to its far edge, at a creep)
              if (far) for (let k = 0; k < 400 && (lip - p.pos.x) * dir > 0.12; k++) run((lip - p.pos.x) * dir > 0.6 || k % 4 === 0 ? ['forward', 'sneak'] : ['sneak']);
              if (!p.motor.grounded || (lip - p.pos.x) * dir < -0.35) say(`${name2}: he was off it before the fall`);
              const from = p.pos.x;
              const hp = p.hp();
              returned.length = 0;
              let ticks = 0;
              for (let k = 0; k < 420 && !returned.length; k++) {
                run(['forward'], [], yaw + turn);
                if (!p.motor.grounded) ticks++;
              }
              if (!returned.length) {
                say(`${name2}: no return, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
                continue;
              }
              for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
              const back = -out();
              if (back < 0 || back > 10 || Math.abs(p.pos.y - b.top) > 0.1) say(`${name2}: from x ${from.toFixed(1)} put back at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}), ${back.toFixed(1)} m from the end`);
              if (p.hp() !== hp) say(`${name2}: it cost him ${hp - p.hp()}`);
              // (0.7 to 1.4 s; on the south side the big rock stands beside the pier, and who keeps running at it slides down it: 2.2 s)
              if (ticks > 150) say(`${name2}: ${(ticks / 60).toFixed(1)} s until he was back`);
              falls.push(`${name} ${onto || 'half'} ${what} from x ${from.toFixed(1)} → ${back.toFixed(1)} m behind the end, ${(ticks / 60).toFixed(1)} s`);
            }
        // STRAIGHT ON, without a jump: he catches the next edge and pulls himself up, or falls; either way he ends on a half, unhurt
        {
          put(half.end - dir * 4, 691, 30);
          const hp = p.hp();
          for (let k = 0; k < 600 && !returned.length && (p.pos.x - goal) * dir < 1; k++) run(['forward']);
          for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
          const over2 = (p.pos.x - goal) * dir > 0;
          if (Math.abs(p.pos.y - b.top) > 0.1 || (!over2 && out() > 0) || p.hp() !== hp) say(`going ${name}, straight on: at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}), ${hp - p.hp()} lost`);
          falls.push(`${name} straight on without a jump: ${over2 ? 'across' : 'set back on his half'}`);
        }
      }
      console.log(
        `BROKEN BRIDGE seed ${seed}: west half x ${b.west.bank} … ${b.west.end}, gap ${B.gap} m, east half x ${b.east.end} … ${b.east.bank}, top ${b.top}, ${b.steps.west.toFixed(2)} / ${b.steps.east.toFixed(2)} m over the banks; ` +
          `at the ends he runs ${speeds.join(', ')} m/s\n  across without Phase: ${over.join('; ')}\n  falls: ${falls.join('; ')}; faults ${bad.length}`,
      );
      expect(bad).toEqual([]);
    });
});
