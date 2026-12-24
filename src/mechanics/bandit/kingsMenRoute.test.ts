// THE BANDIT KING'S MEN AFTER A RUNNING PLAYER: while he pursues, they follow the planner's route. A search takes several steps, and one who asked for the player's new place on every step
// never got an answer: he walked his old route to its end and stood there for up to 19 s while the player ran round the fort.
import { describe, expect, it } from 'vitest';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { setupReal } from './kingkit';

const level = buildJourney(1);
const spawn = level.spawns.enemies.find((e) => e.boss === 'banditKing')!;
/** Round the fort, outside its walls. */
const ROUND: [number, number][] = [[-28.2, -114], [-28.2, -165], [21.5, -165], [21.5, -114]]; // (from the north-west corner, down the west side first)

describe('the Bandit King\'s men, the player running round his fort', () => {
  it('none of them stands for long', () => {
    const w = setupReal([{ ...spawn }], { x: 0, y: spawn.pos.y, z: -148 }, structuredClone(level), 0, { henchmen: true, check: false });
    const p = w.player, king = w.king(), gates = new GateController(w.sim, { swing: true });
    const on = (x: number, z: number): Vec3 => ({ x, y: w.sim.physics.groundHeight(x, z, 9).y + 0.01, z });
    const step = (at: Vec3) => {
      Object.assign(p.pos, at);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      p.health.hp = p.health.max;
      gates.step();
      w.step(scriptedInput([], [], [], 0));
    };
    for (let i = 0; i < 300; i++) step(on(0, -148));
    let [x, z] = ROUND[0];
    let next = 1;
    const stood = new Map<number, { at: Vec3; s: number }>();
    let longest = { s: 0, at: '' };
    for (let i = 0; i < 45 * 60; i++) {
      let go = 9 / 60;
      while (go > 0) {
        const [tx, tz] = ROUND[next], d = Math.hypot(tx - x, tz - z);
        if (d <= go) { x = tx; z = tz; go -= d; next = (next + 1) % 4; } else { x += ((tx - x) / d) * go; z += ((tz - z) / d) * go; go = 0; }
      }
      step(on(x, z));
      for (const m of king.henchmenList()) {
        const q = stood.get(m.id), d = m.debug();
        if (!q || !m.alive() || d.awareness !== 'alert' || d.action !== 'none' || d.holding || !king.pursuing() || distXZ(m.pos, p.pos) <= 4 || distXZ(q.at, m.pos) >= 0.5) stood.set(m.id, { at: { ...m.pos }, s: 0 });
        else if ((q.s += 1 / 60) > longest.s) longest = { s: q.s, at: `man ${m.id} at (${m.pos.x.toFixed(1)}, ${m.pos.z.toFixed(1)}), ${(i / 60).toFixed(1)} s` };
      }
    }
    expect(stood.size).toBeGreaterThan(0);
    expect(longest.s, longest.at).toBeLessThan(4);
  }, 240_000);
});
