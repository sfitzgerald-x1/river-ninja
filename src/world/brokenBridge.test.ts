// THE BROKEN BRIDGE (`addBrokenBridge`) as the built valley has it, over the terrain coder's gorge; seed 1, or 1–12 with
// `JOURNEY_LONG=1`:
//  - its lengths are the numbers given, and other numbers move only the two ends; the halves are level and one step from their banks;
//  - nothing solid stands in the gorge beside it;
//  - THE RECORD (`Level.crossings`) keeps the contract: the take-off on the east half, the rise up to the step, the step level and
//    ending past the spray and clear of it (his own fall takes him on to the west half); the spray's box is a deepWater zone's, 3 m or more from both halves, from the
//    water to 8 m or more over their marked ground, and over the gorge's own boundary water;
//  - the REAL player sprints out along each half, down the middle and along both edges: onto it without a stop, at full speed at
//    its end, never through it;
//  - NOBODY CROSSES WITHOUT PHASE, either way, by a sprint, a double jump and a dash: the spray sets him back on the half he left;
//  - ONE PHASE STEP CROSSES, either way: going west from the top of the jump, where the record has it; going east from the deck's
//    edge, and the jumps after it (the spray stands close to the west half);
//  - A FALL puts him back on the half he left, at most 10 m from its end, facing the gap, unhurt: by a walk off the end, a short jump, a
//    full sprint, and a drop attack in the gap or into the spray.
import { describe, expect, it } from 'vitest';
import type { Action } from '../core/contract';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../core/contract';
import { emptyInput } from '../core/input';
import { forwardFromYaw } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { addBrokenBridge, BROKEN_BRIDGE, BROKEN_BRIDGE_OF, FOREST_BRIDGES_OF, SPRAY_CLEAR } from './forestBridges';
import { longForm } from './journey/mode';
import { STRETCH_OF } from './stretch';
import { gorgeEast } from './valleyGorge';
import { kit } from './valleyMoves.testkit';
import { boundaryZoneProblems } from './water';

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
        const M = { ...L, zones: [...L.zones], decor: [...L.decor], crossings: [], solids: L.solids.filter((s) => !b.solids.includes(s.id)) };
        const other = addBrokenBridge(M, { east: EAST }, { ...B, reach: 5, gap: 21.5 });
        if (other.east.end !== EAST - 5 || other.west.end !== EAST - 26.5 || other.top !== b.top || other.west.bank !== b.west.bank || other.east.bank !== b.east.bank) say('other lengths move more than the two ends');
        expect(() => addBrokenBridge(M, { east: EAST }, { ...B, gap: 40 })).toThrow(/past the west one/);
      }
      // THE RECORD
      const c = b.crossing;
      expect(L.crossings).toEqual([c]);
      type P = { x: number; y: number; z: number };
      const inside = (q: P, box: { min: P; max: P }) => (['x', 'y', 'z'] as const).every((k) => q[k] >= box.min[k] && q[k] <= box.max[k]);
      const C = c.curtain!;
      const spray = L.zones.find((z) => z.tag === 'spray')!;
      expect(spray).toMatchObject({ kind: 'deepWater', box: C });
      if (!STRETCH_OF.get(L)!.replaced!.some((q) => q.kind === 'zone' && q.added && q.id === spray.id)) say("the spray is not in the stretch's list");
      if (!inside(c.rise[0], c.near)) say('the record: the take-off is not on the near side');
      if (c.rise.some((q, k) => k > 0 && q.x >= c.rise[k - 1].x)) say('the record: the rise turns back');
      expect(c.rise[c.rise.length - 1]).toEqual(c.step.from);
      if (c.step.from.y !== c.step.to.y || c.step.to.y < c.lipY ) say(`the record: the step runs from ${c.step.from.y} to ${c.step.to.y} m, the far side at ${c.lipY}`);
      if (c.step.from.x < C.max.x + 0.35 || c.step.to.x > C.min.x - 0.65) say(`the record: the step x ${c.step.from.x} … ${c.step.to.x} is not clear of the spray x ${C.min.x} … ${C.max.x}`);
      if (c.near.min.x - C.max.x < SPRAY_CLEAR - 1e-9 || C.min.x - c.landing.max.x < SPRAY_CLEAR - 1e-9) say('the spray stands too near a half');
      const phys = new PhysicsWorld(L);
      for (let z = C.min.z; z <= C.max.z + 1e-6; z += 0.5) {
        const w = phys.waterAt((C.min.x + C.max.x) / 2, z);
        if (!w || Math.abs(C.min.y - w.surfaceY) > 0.02 || !L.zones.some((q) => q !== spray && q.kind === 'deepWater' && C.min.x >= q.box.min.x && C.max.x <= q.box.max.x && z >= q.box.min.z && z <= q.box.max.z)) say(`the spray stands on no boundary water at z ${z}`);
      }
      if (C.max.y < Math.max(c.near.max.y, c.landing.max.y) + 8) say('the spray is too low');
      for (const [box, floor, what] of [[c.near, c.rise[0].y, 'near side'], [c.landing, c.lipY, 'landing']] as const) if (box.min.y !== floor - 0.5 || box.max.y !== floor + 3) say(`the record: the ${what}'s height band`);
      // (a run that resumes on this side has not crossed; one in the village or behind the wall has)
      const past = (q: P) => c.beyond!.some((g) => inside(q, g));
      if (past(c.rise[0]) || past({ x: 110, y: b.top, z: 690 }) || past({ x: 60, y: 62.5, z: 628 }) || !past({ x: 40, y: b.top, z: 700 })) say('the record: the ground beyond is wrong');
      const crossed = L.checkpoints.filter((q) => past(q.pos)).map((q) => q.id);
      bad.push(...boundaryZoneProblems(L, (x, z) => phys.waterAt(x, z)).filter((m) => /spray|crossing/.test(m)));

      const sim = new Sim(L);
      const p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, maxHp: 999, combat: kit(false, true) });
      let dives = 0;
      sim.events.on('dropStart', () => dives++);
      sim.add(p);
      // (and one who has Phase, in a world of his own)
      const simP = new Sim(L);
      const q = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, maxHp: 999, combat: kit(true, false) });
      simP.add(q);
      let sent = 0;
      simP.events.on('playerReturned', () => sent++);
      /** one step pressed `at` m past the edge: going west after the jumps, going east before them */
      const crosses = (dir: number, start: number, edge: number, goal: number, z: number, at: number): boolean => {
        q.respawn({ x: start, y: simP.physics.groundHeight(start, z).y + 0.02, z }, simP.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 40; k++) simP.step(emptyInput(), FIXED_DT);
        sent = 0;
        let jumps = 0;
        let stepped = false;
        for (let k = 0; k < 600 && !sent; k++) {
          const o = (q.pos.x - edge) * dir;
          const step = !stepped && o >= at;
          const a = !step && jumps === 0 && (dir > 0 ? stepped : o > B.jump.rise[0][0]);
          const c2 = !step && jumps === 1 && q.vel.y < 1;
          if (step) stepped = true;
          if (a || c2) jumps++;
          const hang = q.motor.mode === 'ledgeHang' && k % 10 === 0;
          simP.step(inp({ yaw: (dir * Math.PI) / 2, down: ['forward', 'sprint', ...(jumps ? ['jump'] : [])] as Action[], pressed: [...(a || c2 || hang ? ['jump'] : []), ...(step ? ['ability3'] : [])] as Action[] }), FIXED_DT);
          if (q.motor.grounded && (q.pos.x - goal) * dir > -0.4 && q.pos.y > b.top - 0.1) return true;
        }
        return false;
      };
      const phased: string[] = [];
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
              if (!there && (!returned.length || (returned[0].x - half.end) * dir > 0.5)) say(`going ${name} along z ${691 + dz}: ${returned.length ? `set back on the wrong side, x ${returned[0].x.toFixed(1)}` : 'not set back'}`);
              const key = dash ? 'double jump + dash' : 'double jump';
              tally[key] = (tally[key] ?? 0) + (there ? 1 : 0);
            }
          for (const [m, n] of Object.entries(tally)) if (n) say(`going ${name} along z ${691 + dz}: ${n} of 3 across WITHOUT PHASE by a ${m}`);
          over.push(`${name} z ${691 + dz}: ${Object.entries(tally).map(([m, n]) => `${m} ${n}/3`).join(', ')}`);
        }
        // WITH ONE STEP: where the record has it (going east: at the deck's edge), and every 0.25 m about it
        const at0 = dir < 0 ? b.east.end - c.step.from.x : 0.5;
        for (const dz of [0, -1.5, 1.5]) if (!crosses(dir, start, half.end, goal, 691 + dz, at0)) say(`going ${name} along z ${691 + dz}: one Phase step does not cross`);
        let marks = '';
        for (let at = dir < 0 ? 4 : -3; at <= (dir < 0 ? 15 : 5); at += 0.25) marks += crosses(dir, start, half.end, goal, 691, at) ? '+' : '.';
        phased.push(`${name}, pressed from ${dir < 0 ? 4 : -3} m past the edge: ${marks} (${((marks.split('+').length - 1) * 0.25).toFixed(2)} m, ${(((marks.split('+').length - 1) * 0.25) / 12.5).toFixed(2)} s at a sprint)`);
        // THE FALLS
        for (const what of ['a walk off the end', 'one short jump', 'a full sprint off the end', 'a drop attack in the gap', 'a drop attack into the spray'] as const) {
          // (the sprint is held to the last: on the water he would run on, over any zone that stops under the surface)
          const jump = what === 'one short jump';
          const sprint = what.startsWith('a full sprint') || what.endsWith('into the spray');
          // (the blade in the air, pressed again and again from m past the edge: it takes him straight down)
          const drop = what.startsWith('a drop attack') ? (what.endsWith('into the spray') ? 2.5 : 0.8) : Infinity;
          put(sprint ? start : half.end - dir * 7, 691, 30);
          const hp = p.hp();
          dives = 0;
          let ticks = 0;
          let off = 0;
          for (let k = 0; k < 900 && !returned.length; k++) {
            const leap = (jump || drop < Infinity) && out() > -1;
            const blade = out() > drop && k % 6 === 0;
            sim.step(inp({ yaw, down: leap && !sprint ? [] : sprint ? ['forward', 'sprint'] : ['forward'], pressed: [...(leap && !off ? ['jump'] : []), ...(blade ? ['attack'] : [])] as Action[] }), FIXED_DT);
            if (leap) off = 1;
            if (out() > 0) ticks++;
          }
          // (going east the spray stands 3 m from the edge: he is in it before he can dive)
          if (drop < Infinity && !dives && !(dir > 0 && sprint)) say(`going ${name}, ${what}: he never dived`);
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
        `BROKEN BRIDGE seed ${seed}: checkpoints past the crossing ${crossed.join(', ')}; west half x ${b.west.bank} … ${b.west.end}, gap ${B.gap} m, east half x ${b.east.end} … ${b.east.bank}, top ${b.top}, ${b.steps.west.toFixed(2)} / ${b.steps.east.toFixed(2)} m over the banks; ` +
          `at the ends he runs ${speeds.join(', ')} m/s\n  across without Phase: ${over.join('; ')}\n  with one step: ${phased.join('; ')}\n  falls: ${falls.join('; ')}; faults ${bad.length}`,
      );
      expect(bad).toEqual([]);
    });
});

// THE SPRAY'S ENDS (the forest owner): nobody finds a hold or a footing beside them, and they stand over the gorge's own water
describe("the spray's ends", () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: nothing solid within 2 m of either end, and the gorge's water under and round both`, () => {
      const L = buildJourney(seed);
      const phys = new PhysicsWorld(L);
      const C = BROKEN_BRIDGE_OF.get(L)!.crossing.curtain!;
      const bad: string[] = [];
      let nearest = Infinity;
      let dry = Infinity;
      for (const end of [C.min.z, C.max.z]) {
        for (const q of L.solids) {
          const d = Math.hypot(Math.max(q.box.min.x - C.max.x, 0, C.min.x - q.box.max.x), Math.max(q.box.min.z - end, 0, end - q.box.max.z));
          nearest = Math.min(nearest, d);
          if (d < 2) bad.push(`#${q.id} ${q.tag ?? q.material} is ${d.toFixed(2)} m from the end at z ${end}`);
        }
        for (let x = C.min.x - 8; x <= C.max.x + 8; x += 0.25)
          for (let z = end - 8; z <= end + 8; z += 0.25) {
            const w = phys.waterAt(x, z);
            if (w && Math.abs(w.surfaceY - C.min.y) < 0.02) continue;
            const d = Math.hypot(Math.max(x - C.max.x, 0, C.min.x - x), z - end);
            dry = Math.min(dry, d);
            if (d < 2) bad.push(`no gorge water at (${x.toFixed(2)}, ${z.toFixed(2)}), ${d.toFixed(2)} m from an end`);
          }
      }
      console.log(`SPRAY ENDS seed ${seed}: z ${C.min.z} and ${C.max.z}; nearest solid ${nearest.toFixed(1)} m, nearest ground out of the water ${dry === Infinity ? 'over 8' : dry.toFixed(1)} m; faults ${bad.length}`);
      expect(bad.slice(0, 20)).toEqual([]);
    }, 240_000);
  }
});

// THE GROUND BEYOND (the contract: standing there counts as crossed, at any time): strictly on the far side of the dividing plane,
// clear of `near`, and nobody can stand in it in water; every checkpoint past the gorge lies in it, none before
describe('the ground beyond the crossing', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 600_000 }, () => {
      const L = buildJourney(seed);
      const phys = new PhysicsWorld(L);
      const t = phys.terrain;
      const c = BROKEN_BRIDGE_OF.get(L)!.crossing;
      const plane = (c.curtain!.min.x + c.curtain!.max.x) / 2;
      const bad: string[] = [];
      const deep = L.zones.filter((q) => q.kind === 'deepWater');
      const rows = new Map<number, typeof L.solids>();
      for (const s of L.solids) for (let k = Math.floor(s.box.min.z / 4); k <= Math.floor(s.box.max.z / 4); k++) rows.set(k, [...(rows.get(k) ?? []), s]);
      let poses = 0;
      let lowest = Infinity;
      c.beyond!.forEach((b, n) => {
        if (b.max.x >= plane) bad.push(`box ${n + 1} reaches x ${b.max.x}, the plane is x ${plane}`);
        if (b.min.x <= c.near.max.x && b.max.x >= c.near.min.x && b.min.z <= c.near.max.z && b.max.z >= c.near.min.z) bad.push(`box ${n + 1} meets near`);
        for (let z = b.min.z; z <= Math.min(b.max.z, L.bounds.max.z); z += 1)
          for (let x = Math.max(b.min.x, L.bounds.min.x); x <= b.max.x; x += 1) {
            const g = t.height(x, z);
            const over = (rows.get(Math.floor(z / 4)) ?? []).filter((s) => x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z);
            for (const y of [...(t.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG ? [g] : []), ...over.map((s) => s.box.max.y).filter((h) => h >= g)]) {
              if (y < b.min.y || y > b.max.y || over.some((s) => s.box.min.y < y + 1.8 && s.box.max.y > y + 0.01)) continue;
              poses++;
              lowest = Math.min(lowest, y);
              const w = phys.waterAt(x, z);
              if (w && y < w.surfaceY) bad.push(`box ${n + 1}: in water at (${x}, ${y.toFixed(2)}, ${z})`);
              if (deep.some((q) => x + 0.35 > q.box.min.x && x - 0.35 < q.box.max.x && z + 0.35 > q.box.min.z && z - 0.35 < q.box.max.z && y + 1.8 > q.box.min.y && y < q.box.max.y)) bad.push(`box ${n + 1}: touching deep water at (${x}, ${y.toFixed(2)}, ${z})`);
            }
          }
      });
      const inside = (p: { x: number; y: number; z: number }) => c.beyond!.some((b) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z);
      for (const q of L.checkpoints) if (inside(q.pos) !== (q.pos.z > 660 && q.pos.x < plane)) bad.push(`checkpoint ${q.id} at (${q.pos.x.toFixed(0)}, ${q.pos.z.toFixed(0)}): ${inside(q.pos) ? 'crossed' : 'not crossed'}`);
      console.log(`BEYOND seed ${seed}: ${poses} standing places, the lowest y ${lowest.toFixed(2)}; checkpoints ${L.checkpoints.filter((q) => inside(q.pos)).map((q) => q.id).join(', ')}; faults ${bad.length}`);
      expect(bad.slice(0, 20)).toEqual([]);
    });
});
