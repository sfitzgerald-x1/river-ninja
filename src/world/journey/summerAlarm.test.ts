// THE ALARM AT THE POND CAMP (summerFights.ts `CAMP_ALARM`), on the built level: the real player on the real stairs, the two real reds at their
// fire. The rule itself: mechanics/enemies/gateAlarm.test.ts. Every printed row starts with `ALARM`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { alarmProblems } from '../../mechanics/enemies';
import { buildJourney } from '../ascent/journey';
import { CAMP_ALARM as A } from './summerFights';
import { summerSwitches } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const T = 1_200_000;
const [GX, GZ] = A.gate;
const [X0, Y0, Z0, X1, Y1, Z1] = A.box;
const REDS = A.reds as readonly number[];
const inBox = (p: Vec3) => p.x >= X0 && p.x <= X1 && p.z >= Z0 && p.z <= Z1 && p.y >= Y0 && p.y <= Y1;
const far = (a: Vec3, x: number, z: number) => Math.hypot(a.x - x, a.z - z);

for (const seed of [1, 8])
  describe(`the camp's alarm, seed ${seed}`, () => {
    let L: Level;
    let back = (): void => undefined;
    beforeAll(() => { back = summerSwitches(true); L = buildJourney(seed); }, T);
    afterAll(() => back());

    function world(x: number, z: number, up: boolean) {
      const l = structuredClone(L);
      l.spawns.player = { x, y: new PhysicsWorld(l).groundHeight(x, z, 24).y, z };
      l.spawns.playerYaw = up ? 0 : Math.PI;
      const sim = new Sim(l, { activation: true });
      const player = components.createPlayer(sim, l) as unknown as Actor & B;
      components.spawnSome(sim, l, l.spawns.enemies.filter((e) => REDS.includes(e.id)));
      const reds = sim.actors.filter((a) => a !== player) as (Actor & B)[];
      let calls = 0;
      sim.events.on('gateAlarm', () => void calls++);
      const step = (i: InputState) => { i.cameraYaw = l.spawns.playerYaw; sim.step(i, FIXED_DT); };
      /** which way he goes from here on; and set down at (x, z), as after a way round that takes him out of their sight */
      const turn = (north: boolean) => { l.spawns.playerYaw = north ? 0 : Math.PI; };
      const put = (px: number, pz: number) => player.respawn({ x: px, y: sim.physics.groundHeight(px, pz, 24).y, z: pz }, sim.context(emptyInput(), FIXED_DT));
      return { sim, player, reds, step, turn, put, calls: () => calls };
    }
    /** through the gate, 2.5 m past it (or 25 s); was he in the box, was he ever in the air there */
    function through(w: ReturnType<typeof world>, keys: Parameters<typeof scriptedInput>[0], up: boolean) {
      let [inside, air] = [0, 0];
      for (let k = 0; k < 25 / FIXED_DT && (up ? w.player.pos.z < Z1 + 2.5 : w.player.pos.z > Z0 - 2.5); k++) {
        w.step(scriptedInput(keys));
        if (inBox(w.player.pos)) { inside++; if (!w.player.view().grounded) air++; }
      }
      return { inside, air, past: up ? w.player.pos.z >= Z1 + 2.5 : w.player.pos.z <= Z0 - 2.5 };
    }

    it('set as the rule wants it: both reds the same box, one red gate in it, no save point, no edge over 0.3 m', () => {
      expect(alarmProblems(L)).toEqual([]);
      const mine = L.spawns.enemies.filter((e) => e.alarm);
      expect(mine.map((e) => e.id).sort()).toEqual([...REDS]);
      expect(new Set(mine.map((e) => e.groupId)).size).toBe(1);
      const gates = L.decor.filter((d) => d.kind === 'torii' && d.pos.x > X0 && d.pos.x < X1 && d.pos.z > Z0 && d.pos.z < Z1);
      expect(gates.map((d) => [d.pos.x, d.pos.z])).toEqual([[GX, GZ]]);
      const all = L.decor.filter((d) => d.kind === 'torii' && Math.abs(d.pos.x - GX) < 3 && Math.abs(d.pos.z - GZ) < 25).map((d) => d.pos.z);
      expect(Math.max(...all), 'the last of them').toBe(GZ);
      expect(L.checkpoints.filter((c) => inBox(c.pos))).toEqual([]);
      const ph = new PhysicsWorld(L);
      let edge = 0;
      for (let x = X0 + 0.4; x <= X1 - 0.4; x += 0.5) for (let z = Z0; z < Z1; z += 0.05) edge = Math.max(edge, Math.abs(ph.groundHeight(x, z + 0.05, 24).y - ph.groundHeight(x, z, 24).y));
      console.log(`ALARM seed ${seed}: the highest edge in the box ${edge.toFixed(2)} m; from the gate to the reds ${mine.map((e) => far(e.pos, GX, GZ).toFixed(1)).join(' and ')} m`);
      expect(edge).toBeLessThanOrEqual(0.3);
    }, T);

    it('the stone bridge over the pond, on this map: clear of the new trees, and he crosses it both ways without leaving his feet', () => {
      const on = L.solids.filter((s) => s.tag === 'trunk' && s.box.max.x > -31.5 - 1.5 && s.box.min.x < -28.5 + 1.5 && s.box.max.z > -31.3 - 1.5 && s.box.min.z < -15.1 + 1.5);
      expect(on.map((s) => s.box)).toEqual([]);
      for (const keys of [['forward'], ['forward', 'sprint']] as const) for (const north of [true, false]) for (const x of [-30.6, -30, -29.4]) {
        const w = world(x, north ? -33 : -13.5, north);
        for (let i = 0; i < 6; i++) w.step(emptyInput());
        let [air, low, k] = [0, Infinity, 0];
        for (; k < 8 / FIXED_DT && (north ? w.player.pos.z < -13.5 : w.player.pos.z > -33); k++) {
          w.step(scriptedInput([...keys]));
          if (!w.player.view().grounded) air++;
          low = Math.min(low, w.player.pos.y);
        }
        const what = `${keys.join(' + ')}, ${north ? 'north' : 'south'} from x ${x}`;
        expect(north ? w.player.pos.z >= -13.5 : w.player.pos.z <= -33, `${what}: he is across, at (${w.player.pos.x.toFixed(1)}, ${w.player.pos.z.toFixed(1)})`).toBe(true);
        expect(air, `${what}: steps in the air`).toBe(0);
        expect(low, `${what}: his lowest`).toBeGreaterThan(20.4);
      }
    }, T);

    for (const up of [true, false])
      it(`he sneaks ${up ? 'up' : 'down'} the stairs through it: nobody is called, 20 of 20`, () => {
        let air = 0;
        for (let k = 0; k < 20; k++) {
          const w = world(GX - 1.8 + (k % 7) * 0.6, up ? Z0 - 1.6 - k * 0.03 : Z1 + 1.6 + k * 0.03, up);
          for (let i = 0; i < 30; i++) w.step(scriptedInput(['sneak']));
          const r = through(w, ['forward', 'sneak'], up);
          expect([r.inside > 0, r.past], `run ${k}: he went through`).toEqual([true, true]);
          air += r.air;
          for (let i = 0; i < 2 / FIXED_DT; i++) w.step(scriptedInput(['sneak']));
          expect(w.calls(), `run ${k}`).toBe(0);
          expect(w.reds.map((n) => n.awareness()), `run ${k}`).toEqual(['unaware', 'unaware']);
        }
        console.log(`ALARM seed ${seed}: sneaking ${up ? 'up' : 'down'}: 0 of 20 called; steps in the air inside the box: ${air}`);
      }, T);

    for (const pace of ['run', 'sprint'] as const)
      it(`he goes through at a ${pace}: both are called once and reach him past the gate; if he is gone, they come as far as the head of the stairs`, () => {
        const [came, near]: number[][][] = [[[], []], [[], []]];
        for (let k = 0; k < 20; k++) for (const stays of [true, false]) {
          const w = world(GX - 1.8 + (k % 7) * 0.6, Z0 - 2 - k * 0.05, true);
          for (let i = 0; i < 6; i++) w.step(emptyInput());
          const r = through(w, pace === 'run' ? ['forward'] : ['forward', 'sprint'], true);
          expect([r.inside > 0, r.past], `run ${k}: he went through`).toEqual([true, true]);
          expect(w.calls(), `run ${k}`).toBe(1);
          expect(w.reds.map((n) => n.awareness()), `run ${k}`).toEqual(['alert', 'alert']);
          // he waits just past the gate: both must reach him. Or he is gone, far down the road: both must come as far as the head of the stairs
          if (stays) w.player.health.max = w.player.health.hp = 99;
          const gone = () => { if (!stays) Object.assign(w.player.pos, { x: 42, y: 40, z: -230 }); };
          gone();
          const [at, best] = [[-1, -1], [Infinity, Infinity]];
          const t0 = w.sim.time;
          for (let i = 0; i < 20 / FIXED_DT && at.some((t) => t < 0); i++) {
            w.step(emptyInput());
            gone();
            w.reds.forEach((n, j) => {
              const d = stays ? far(n.pos, w.player.pos.x, w.player.pos.z) : far(n.pos, GX, GZ);
              best[j] = Math.min(best[j], d);
              if (at[j] < 0 && d < (stays ? 3 : 6)) at[j] = w.sim.time - t0;
            });
          }
          const stuck = w.reds.flatMap((n, j) => (at[j] < 0 ? [`${n.id} came no nearer than ${best[j].toFixed(1)} m, now at (${n.pos.x.toFixed(1)}, ${n.pos.z.toFixed(1)}), ${n.awareness()}`] : []));
          expect(stuck, `run ${k}, ${stays ? 'he waits there' : 'he is gone'}`).toEqual([]);
          at.forEach((t, j) => (stays ? came : near)[j].push(t));
        }
        const text = (a: number[][]) => a.map((c) => `${Math.min(...c).toFixed(1)} to ${Math.max(...c).toFixed(1)}`).join(' and ');
        console.log(`ALARM seed ${seed}: at a ${pace}: called 20 of 20; on him, who waits past the gate, after ${text(came)} s; at the head of the stairs, when he is gone, after ${text(near)} s`);
      }, T);

    // (the user: "as soon as you enter ... unless you are in stealth": on every visit, the captain 2026-12-23. What is counted is the gate's own call,
    //  `gateAlarm`: a red on his way home may notice him with his own eyes)
    it('he gets away, both go home, and he comes in at a run again: both are called again; and what he does with both already after him uses nothing up', () => {
      const homes: number[] = [];
      const home = (w: ReturnType<typeof world>, what: string) => {
        const posts = w.reds.map((n) => L.spawns.enemies.find((e) => e.id === n.id)!.pos);
        const t = w.sim.time;
        // (far down the road: nobody sees or hears him)
        for (let i = 0; i < 180 / FIXED_DT; i++) {
          w.step(emptyInput());
          Object.assign(w.player.pos, { x: 42, y: 40, z: -230 });
          if (w.reds.every((n, j) => n.awareness() === 'unaware' && far(n.pos, posts[j].x, posts[j].z) < 1.5)) break;
        }
        expect(w.reds.map((n, j) => [n.awareness(), far(n.pos, posts[j].x, posts[j].z) < 1.5]), what).toEqual([['unaware', true], ['unaware', true]]);
        homes.push(w.sim.time - t);
        for (let i = 0; i < 3 / FIXED_DT; i++) { w.step(emptyInput()); Object.assign(w.player.pos, { x: 42, y: 40, z: -230 }); }
      };
      const inAgain = (w: ReturnType<typeof world>, x: number) => {
        w.turn(true);
        w.put(x, Z0 - 2.5);
        for (let i = 0; i < 6; i++) w.step(emptyInput());
        const r = through(w, ['forward'], true);
        expect([r.inside > 0, r.past]).toEqual([true, true]);
      };
      for (let k = 0; k < 5; k++) {
        const x = GX - 1.6 + k * 0.8;
        // in at a run, away, in again, twice
        const w = world(x, Z0 - 2.5, true);
        w.player.health.max = w.player.health.hp = 99;
        inAgain(w, x);
        expect(w.calls(), `visit 1, run ${k}`).toBe(1);
        for (const visit of [2, 3]) {
          home(w, `after visit ${visit - 1}, run ${k}`);
          inAgain(w, x);
          expect(w.calls(), `visit ${visit}, run ${k}`).toBe(visit);
          expect(w.reds.map((n) => n.awareness()), `visit ${visit}, run ${k}`).toEqual(['alert', 'alert']);
        }
        // both after him, he runs out down the stairs with them in sight: no call, and the next visit still has its own
        const v = world(x, Z1 + 3, false);
        v.player.health.max = v.player.health.hp = 99;
        for (let i = 0; i < 6; i++) v.step(emptyInput());
        for (const n of v.reds) n.notice(v.sim.context(emptyInput(), FIXED_DT), { ...v.player.pos }, 'group');
        for (let i = 0; i < 10 / FIXED_DT && Math.min(...v.reds.map((n) => far(n.pos, v.player.pos.x, v.player.pos.z))) > 6; i++) v.step(emptyInput());
        expect(v.reds.map((n) => n.awareness()), `both are after him, run ${k}`).toEqual(['alert', 'alert']);
        const out = through(v, ['forward'], false);
        expect([out.inside > 0, out.past], `he ran out through the gate, run ${k}`).toEqual([true, true]);
        expect(v.calls(), `out with both behind him, run ${k}`).toBe(0);
        home(v, `after the way out, run ${k}`);
        inAgain(v, x);
        expect(v.calls(), `in again, run ${k}`).toBe(1);
      }
      console.log(`ALARM seed ${seed}: called on visits 1, 2 and 3 in 5 of 5; out with both after him no call in 5 of 5, and called on the next visit; both home and calm after ${Math.min(...homes).toFixed(0)} to ${Math.max(...homes).toFixed(0)} s`);
    }, T);
  });
