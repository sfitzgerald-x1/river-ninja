// THE STONE BRIDGE (`addStoneBridge`) as the built valley has it; seed 1, or 1–12 with `JOURNEY_LONG=1`:
//  - two slabs level with their banks, two gaps of 14 m, one platform between them on a pillar that stands in the river's bed; nothing
//    else solid beside or under it;
//  - the REAL player runs out along each slab at full speed, down the middle and along both edges;
//  - HE GETS ACROSS, BOTH WAYS, with one Phase step a gap: right on time, and as the ordinary player (every press up to 0.15 s off)
//    at least 9 times of 10 at the first try; WITHOUT PHASE the ordinary sprinter gets over less than half the time (the captain's
//    measure), because he cannot grab the edges;
//  - A FALL puts him back on the half he CAME FROM, unhurt: off its end, off the platform to every side, going either way;
//  - THE PILLAR gives him no hold and no wall to run along;
//  - THE CUE, played through in one go (the lead's condition): three real falls cost time and no heart, and the hint's line is there
//    on the half he started from after the third, not before.
import { describe, expect, it } from 'vitest';
import type { Action, GameEvents, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Rng } from '../core/math';
import { Heightfield } from '../core/terrain';
import { Sim } from '../core/sim';
import { CrossingHints, footing } from '../game/crossingHints';
import { createPlayer } from '../mechanics/player';
import { phaseKit } from '../mechanics/player/jumpkit';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { addStoneBridge, STONE_BRIDGE, STONE_BRIDGE_OF, STONE_CROSSINGS } from './stoneBridge';
import { leap } from './stoneBridge.testkit';
import { STRETCH_OF } from './stretch';
import { gorgeEast } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const B = STONE_BRIDGE;
const EAST = gorgeEast(B.z);
const TRIES = 50;

function rig(L: Level, hp: number) {
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, maxHp: hp, combat: phaseKit() });
  sim.add(p);
  const st = { back: 0 };
  sim.events.on('playerReturned', () => void st.back++);
  const wait = (n: number) => {
    for (let k = 0; k < n; k++) sim.step(emptyInput(), FIXED_DT);
  };
  const put = (x: number, z = B.z) => {
    p.respawn({ x, y: sim.physics.groundHeight(x, z).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
    wait(20);
    st.back = 0;
  };
  return { sim, p, st, put, wait };
}

describe('the stone bridge', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 1_200_000 }, () => {
      const L = buildJourney(seed);
      L.spawns.enemies = [];
      const b = STONE_BRIDGE_OF.get(L)!;
      expect(b).toBeTruthy();
      const bad: string[] = [];
      const say = (m: string) => void (bad.length < 40 && bad.push(m));
      const P = b.platform.box;
      const deck = P.max.y;

      // THE SHAPE
      const gaps = [b.east.end - P.max.x, P.min.x - b.west.end];
      if (gaps.some((g) => Math.abs(g - B.gap) > 0.01) || EAST - b.east.end !== B.reach) say(`gaps of ${gaps.join(' and ')} m`);
      if (Math.max(b.steps.west, b.steps.east) > 0.3) say(`steps of ${b.steps.west.toFixed(2)} / ${b.steps.east.toFixed(2)} m onto the slabs`);
      const mine = L.solids.filter((s) => b.solids.includes(s.id));
      if (mine.length !== 8 || mine.some((s) => s.material !== 'stone' || s.group !== 9640)) say(`${mine.length} solids, not all stone of one group`);
      const strips = mine.filter((s) => s.tag === 'bridge-crumble');
      if (strips.length !== 4 || strips.some((s) => !s.slideTop || s.box.max.y > b.top - 0.1)) say('not a broken strip under each of the four edges');
      const listed = STRETCH_OF.get(L)!.replaced!.filter((q) => q.kind === 'solid' && q.added).map((q) => q.id);
      if (b.solids.some((id) => !listed.includes(id))) say("not all of it is in the stretch's list");
      const others = L.solids.filter((s) => !mine.includes(s) && s.box.max.x > b.rims.west + 0.1 && s.box.min.x < EAST - 0.1 && s.box.max.z > 686 && s.box.min.z < 696);
      if (others.length) say(`beside it stands ${others.map((s) => `${s.tag} #${s.id}`).join(', ')}`);
      const hf = new Heightfield(L.terrain);
      const Q = b.pillar.box;
      for (const x of [Q.min.x, Q.max.x]) for (const z of [Q.min.z, Q.max.z]) if (Q.min.y > hf.height(x, z) - 0.3) say(`the pillar hangs over the bed at (${x}, ${z})`);
      if (Q.max.y !== P.min.y) say('the pillar does not carry the platform');
      expect(() => addStoneBridge({ ...L, solids: [...L.solids], zones: [...L.zones], decor: [...L.decor], crossings: [] }, { east: EAST }, { ...B, gap: 12 })).toThrow(/second gap/);

      // THE FOUR JUMPS' RECORDS
      const C = L.crossings ?? [];
      const seen = C.map((c) => `${c.id}:${c.chain}:${c.lineAfter}`).join(' ');
      if (seen !== '11:1:3 12:1:3 13:2:3 14:2:3') say(`the crossings are ${seen}`);
      for (const c of C) {
        const { min, max } = c.landing;
        const { to } = c.step;
        if (to.x < min.x || to.x > max.x || to.y < c.lipY) say(`crossing ${c.id}: its step ends at (${to.x}, ${to.y}), not over the landing`);
      }

      const { sim, p, st, put, wait } = rig(L, 999);
      const mid = (P.min.x + P.max.x) / 2;
      const sides = [
        { name: 'west', dir: -1 as const, half: b.east, goal: b.west, on: P.max.x, off: P.min.x },
        { name: 'east', dir: 1 as const, half: b.west, goal: b.east, on: P.min.x, off: P.max.x },
      ];
      const press = (yaw: number, down: Action[]) => sim.step(inp({ yaw, down, pressed: [] }), FIXED_DT);
      const report: string[] = [];
      for (const { name, dir, half, goal, on, off } of sides) {
        const yaw = (dir * Math.PI) / 2;
        const start = half.end - dir * 9;
        // THE RUN OUT: never slowed, never through it
        const speeds: string[] = [];
        for (const dz of [0, -1.5, 1.5]) {
          put(half.bank - dir * 5, B.z + dz);
          let top = 0;
          let at = 0;
          let slow = '';
          let k = 0;
          for (; k < 400 && (half.end - p.pos.x) * dir > 0; k++) {
            press(yaw, ['forward', 'sprint']);
            at = p.vel.x * dir;
            top = Math.max(top, at);
            if (at < top - 1) slow ||= `${at.toFixed(1)} m/s at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})`;
          }
          if (k >= 400 || slow) say(`going ${name} along z ${B.z + dz}: ${slow || `stopped at x ${p.pos.x.toFixed(1)}`}`);
          speeds.push(at.toFixed(1));
        }
        /** the first gap, then up to the platform's near end for his run-up */
        const ontoPlatform = (rng: Rng | null, phase = true) => {
          const r = leap(sim, p, rng, dir, half.end, on, deck, { phase, stop: true, z: B.z });
          if (!r.ok) return r;
          for (let k = 0; k < 200 && (p.pos.x - on) * dir > 0.7; k++) press(-yaw, ['forward', 'sneak']);
          wait(15);
          return r;
        };
        const over = (rng: Rng | null, phase = true): string => {
          put(start, B.z + (rng?.range(-0.5, 0.5) ?? 0));
          const r = ontoPlatform(rng, phase);
          if (!r.ok) return `first gap: ${r.why}`;
          const w = leap(sim, p, rng, dir, off, goal.end, b.top, { phase, stop: false, z: B.z });
          return w.ok ? '' : `second gap: ${w.why}`;
        };
        // ACROSS
        const exact = over(null);
        if (exact) say(`going ${name}, every press on time: ${exact}`);
        const not: string[] = [];
        for (let n = 0; n < TRIES; n++) {
          const why = over(new Rng(7919 * (n + 1) + (dir > 0 ? 1 : 0)));
          if (why) not.push(why);
        }
        if (not.length > TRIES / 10) say(`going ${name}: ${TRIES - not.length} of ${TRIES} ordinary tries across`);
        let bare = 0;
        for (let n = 0; n < TRIES; n++) if (!over(new Rng(104729 * (n + 1) + (dir > 0 ? 1 : 0)), false)) bare++;
        if (bare >= TRIES / 2) say(`going ${name} without Phase: ${bare} of ${TRIES} ordinary tries across`);
        // THE FALLS: off the half's end and off the platform, to both sides from its middle and its far edge, and straight on
        const falls: string[] = [];
        for (const from of ['half', 'platform'] as const)
          for (const far of [false, true])
            for (const [what, turn] of [['left', Math.PI / 2], ['right', -Math.PI / 2], ['straight on', 0]] as const) {
              if (what === 'straight on' && far) continue;
              const where = `going ${name}, off the ${from} ${what} from its ${far ? 'far edge' : 'middle'}`;
              put(from === 'half' ? half.end - dir * 3 : start);
              if (from === 'platform') {
                const r = ontoPlatform(null);
                if (!r.ok) {
                  say(`${where}: never got onto it (${r.why})`);
                  continue;
                }
                for (let k = 0; k < 200 && (mid - p.pos.x) * dir > 0; k++) press(yaw, ['forward', 'sneak']);
              }
              const lip = from === 'half' ? half.end : off;
              // (to its far edge at a creep)
              if (far) for (let k = 0; k < 600 && (lip - p.pos.x) * dir > 0.12; k++) press(yaw, (lip - p.pos.x) * dir > 0.6 || k % 4 === 0 ? ['forward', 'sneak'] : ['sneak']);
              if (!p.motor.grounded) say(`${where}: he was off it before the fall`);
              const hp = p.hp();
              st.back = 0;
              let air = 0;
              for (let k = 0; k < 480 && !st.back; k++) {
                press(yaw + turn, ['forward']);
                if (!p.motor.grounded) air++;
              }
              if (!st.back) {
                say(`${where}: no return, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
                continue;
              }
              wait(20);
              const behind = (half.end - p.pos.x) * dir;
              if (behind < 0 || behind > 10 || Math.abs(p.pos.y - b.top) > 0.1) say(`${where}: put back at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}), ${behind.toFixed(1)} m behind the end`);
              if (p.hp() !== hp) say(`${where}: it cost him ${hp - p.hp()}`);
              if (air > 150) say(`${where}: ${(air / 60).toFixed(1)} s until he was back`);
              falls.push(`${from} ${what} ${behind.toFixed(1)} m / ${(air / 60).toFixed(1)} s`);
            }
        report.push(`${name}: ${speeds.join(', ')} m/s at the end; ${TRIES - not.length} of ${TRIES} across, without Phase ${bare}; falls, m behind the end / s: ${falls.join(', ')}`);
      }

      // THE PILLAR: he comes at each face in the air, running and jumping, from so far down that both his jumps leave him under the
      // platform (its edge he may grab: that is a landing): only the pillar could help him up, and it gives him nothing
      const LOW = 9;
      const modes = new Set<string>();
      let highest = -Infinity;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        for (const slant of [0, 0.6]) {
          // (at its middle, square on and at a slant: a wall run wants to go along the face as well as at it)
          const yaw = Math.atan2(-dx, -dz) + slant;
          const ctx = sim.context(emptyInput(), FIXED_DT);
          p.respawn({ x: (Q.min.x + Q.max.x) / 2 - Math.sin(yaw) * 3, y: P.max.y - LOW, z: B.z - Math.cos(yaw) * 3 }, ctx);
          st.back = 0;
          let high = p.pos.y;
          let met = false;
          for (let k = 0; k < 300 && !st.back; k++) {
            sim.step(inp({ yaw, down: ['forward', 'sprint', 'jump'], pressed: k % 12 === 6 ? ['jump'] : [] }), FIXED_DT);
            const by = p.pos.x > Q.min.x - 0.7 && p.pos.x < Q.max.x + 0.7 && p.pos.z > Q.min.z - 0.7 && p.pos.z < Q.max.z + 0.7;
            if (by && !st.back) {
              met = true;
              modes.add(p.motor.mode);
            }
            if (!st.back) high = Math.max(high, p.pos.y);
          }
          if (!met) say(`the pillar: he never reached its face from (${dx}, ${dz})`);
          if (high > P.min.y - 1.8) say(`the pillar: he got up to ${high.toFixed(1)} from (${dx}, ${dz})`);
          highest = Math.max(highest, high);
        }
      for (const m of modes) if (/wall|ledge|climb|vault|mantle/i.test(m)) say(`the pillar: ${m} on it`);

      // THE CUE, in one go each way
      for (const { name, dir, half, on, off } of sides) {
        const r = rig(L, 5);
        const hints: GameEvents['hint'][] = [];
        r.sim.events.on('hint', (e) => hints.push({ ...e }));
        const H = new CrossingHints(L.crossings!, r.sim.events);
        // (the game's order: the hints' step right after the sim's)
        const step = r.sim.step.bind(r.sim);
        r.sim.step = (...a: Parameters<Sim['step']>) => {
          const ctx = step(...a);
          H.step({ pos: r.p.pos, alive: r.p.alive(), ...footing(r.p.motor), pursued: () => false, has: () => true });
          return ctx;
        };
        const id = (dir < 0 ? STONE_CROSSINGS.west : STONE_CROSSINGS.east)[0];
        r.put(half.end - dir * 9);
        const full = r.p.hp();
        const line = () => hints.filter((h) => h.id === id).at(-1)?.stage ?? 0;
        const lines: number[] = [line()];
        for (const at of ['first', 'second', 'first'] as const) {
          const yaw = (dir * Math.PI) / 2;
          // (up to his run-up, on the half he was put back on)
          for (let k = 0; k < 240 && (half.end - r.p.pos.x) * dir < 7; k++) r.sim.step(inp({ yaw: -yaw, down: ['forward'], pressed: [] }), FIXED_DT);
          r.wait(15);
          if (at === 'second') {
            const w = leap(r.sim, r.p, null, dir, half.end, on, deck, { phase: true, stop: true, z: B.z });
            if (!w.ok) say(`the cue, going ${name}: never got onto the platform (${w.why})`);
          }
          const edge = at === 'first' ? half.end : off;
          const before = r.st.back;
          let jumped = false;
          // (one jump, no second, no Phase: he falls short)
          for (let k = 0; k < 480 && r.st.back === before; k++) {
            const go: boolean = !jumped && r.p.motor.grounded && (edge - r.p.pos.x) * dir < 0.6;
            jumped ||= go;
            r.sim.step(inp({ yaw, down: ['forward', ...(jumped ? ['jump' as const] : [])], pressed: go ? ['jump'] : [] }), FIXED_DT);
          }
          if (r.st.back !== before + 1) say(`the cue, going ${name}: no fall from the ${at} jump, at (${r.p.pos.x.toFixed(1)}, ${r.p.pos.y.toFixed(1)})`);
          r.wait(20);
          if (r.p.hp() !== full) say(`the cue, going ${name}: a fall cost him ${full - r.p.hp()} of ${full}`);
          if ((half.end - r.p.pos.x) * dir < 0 || Math.abs(r.p.pos.y - b.top) > 0.1) say(`the cue, going ${name}: not back on his half but at (${r.p.pos.x.toFixed(1)}, ${r.p.pos.y.toFixed(1)})`);
          lines.push(line());
        }
        if (lines.join() !== '0,0,0,1') say(`the cue, going ${name}: the line after 0, 1, 2, 3 falls: ${lines.join(', ')}`);
        if (hints.some((h) => h.id !== id && h.stage > 0)) say(`the cue, going ${name}: a line at another crossing`);
        report.push(`the cue ${name}: line after 0 / 1 / 2 / 3 falls ${lines.join(' / ')}, hearts ${r.p.hp()} of ${full}`);
      }
      console.log(`STONE BRIDGE seed ${seed}: x ${b.west.bank} … ${b.west.end} | ${P.min.x} … ${P.max.x} | ${b.east.end} … ${b.east.bank}, top ${b.top}, pillar from y ${Q.min.y}\n  ${report.join('\n  ')}\n  the pillar: ${[...modes].join(', ')}, from y ${(P.max.y - LOW).toFixed(1)} never over ${highest.toFixed(1)}; faults ${bad.length}`);
      expect(bad).toEqual([]);
    });
});
