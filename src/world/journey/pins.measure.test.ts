import { it } from 'vitest';
import { Sim } from '../../core/sim';
import { Rng } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { Finds } from '../../game/finds';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { CLOSURE_OPTS } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { reachedPins, reachFrom } from '../ascent/reachPins.testkit';
import { GATES_FORK_ON } from './gatesFork';
import { GATE_TOPS_ON, gateTopsRow } from './gateTops';
import { KNIGHT_POSTS_ON } from './leg3';
it('pins, and what stands behind them', () => {
  CLOSURE_OPTS.phase = 'never';
  for (const seed of [1, 2, 3]) {
    const set = (v: boolean) => { GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = v; };
    set(false); const off = buildJourney(seed); set(true); const on = buildJourney(seed);
    for (const crouch of [false, true]) {
      CLOSURE_OPTS.crouch = crouch;
      console.log(`PIN seed ${seed} ${crouch ? 'crouched' : 'standing'} off ${JSON.stringify(reachedPins(off))} on ${JSON.stringify(reachedPins(on))}`);
      for (const id of [2, 3]) {
        const cells = (L: typeof on) => { const f = L.forts.find((q) => q.id === id)!, b = f.bounds; const cl = reachFrom(L, { x0: b.min.x - 60, z0: b.min.z - 60, x1: b.max.x + 60, z1: b.max.z + 60 }, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]); return new Set(cl.nodes.filter((_, i) => cl.reached[i]).map((n) => `${n.x},${n.z},${n.y.toFixed(2)},${n.solid ? (n.solid.tag ?? n.solid.material) : 'ground'}`)); };
        const [a, b] = [cells(off), cells(on)]; const more = [...b].filter((k) => !a.has(k)), less = [...a].filter((k) => !b.has(k));
        console.log(`PIN seed ${seed} ${crouch ? 'crouched' : 'standing'} fort ${id} without ids: +${more.length} ${more.slice(0, 40).join(' ')} | -${less.length} ${less.slice(0, 40).join(' ')}`);
      }
    }
    if (seed === 1) {
      const last = gateTopsRow().at(-1)!; const rng = new Rng(31); let n = 0;
      for (let k = 0; k < 400; k++) {
        const [yaw, back, side] = [last.yaw + rng.range(-0.15, 0.15), rng.range(2, 6), rng.range(-1.5, 1.5)];
        const [x, z] = [last.x - Math.sin(yaw) * back + Math.cos(yaw) * side, last.z - Math.cos(yaw) * back - Math.sin(yaw) * side];
        const sim = new Sim(on); const y = sim.physics.groundHeight(x, z, on.finds![0].pos.y - 3).y; const p = createPlayer({ spawn: { x, y, z }, yaw, autoRespawn: false }); sim.add(p);
        const f = new Finds(on.finds!, 3, 1);
        for (let t = 0; t < 90; t++) { sim.step(inp({ yaw, down: ['forward', 'jump'], pressed: rng.chance(0.1) ? ['jump'] : [] }), FIXED_DT); if (f.step(p, sim.physics, sim.events)) { n++; console.log(`FIND taken try ${k}: feet ${(on.finds![0].pos.y - p.pos.y).toFixed(2)} m under it, ${Math.hypot(p.pos.x - last.x, p.pos.z - last.z).toFixed(2)} m off, road ${(p.pos.y - y).toFixed(2)} below`); break; } }
      }
      console.log(`FIND taken ${n} of 400`);
    }
  }
}, 1_800_000);
