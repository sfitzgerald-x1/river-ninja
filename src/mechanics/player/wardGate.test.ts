// WARD through core's REAL GateController (#253): a fort with `wards`, the boss engaged with the player 2.5 m inside the
// gate — the wards go solid on the step the gate does (dynamic solids tagged 'ward'), and a wall run, a grab and a Phase
// step at one fail against core's actual solid; the boss stands down, the gate opens, the wards (and that face) are gone.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { GateController } from '../../core/gates';
import { box3 } from '../../core/math';
import { createCombatKit } from '../combat/kit';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const ATTACHED = new Set(['wallRun', 'wallSlide', 'ledgeHang', 'mantle', 'climb']);
const FORT = 7;
/** A fort: gate across x −2…2 at z 0…0.5, courtyard z 0.5…20; one ward along x 3…3.4 (z 1…16, 5 m tall). */
const level = (l: Level) => {
  flatLevel([])(l);
  l.forts = [
    {
      id: FORT,
      gate: box3(-2, 0, 0, 2, 5, 0.5),
      courtyard: box3(-6, 0, 0.5, 6, 10, 20),
      bounds: box3(-8, -1, -2, 8, 12, 22),
      entrances: [],
      wards: [box3(3, 0, 1, 3.4, 5, 16)],
    } as unknown as Level['forts'][number],
  ];
};
function setup() {
  const kit = createCombatKit();
  const r = rig({ x: 0, y: 0, z: 3 }, { yaw: Math.PI / 2, combat: kit.combat, level }); // 2.5 m inside the gate
  (r.p as unknown as { grantAbility(id: string): void }).grantAbility('phase');
  const gates = new GateController(r.sim);
  const wards = () => r.sim.physics.dynamicSolids().filter((s) => s.tag === 'ward');
  return { r, gates, wards };
}

describe('WARD through the real GateController', () => {
  it('the wards go solid on the step the gate does; a wall run, a grab and a Phase step at one all fail; opening removes them', () => {
    const { r, gates, wards } = setup();
    expect(wards()).toEqual([]);
    r.sim.events.emit('bossEngaged', { enemyId: 41, fortId: FORT, name: 'test' });
    r.step({ yaw: Math.PI / 2 });
    gates.step();
    expect(gates.isClosed(FORT)).toBe(true);
    expect(gates.isWarded(FORT)).toBe(true);
    expect(wards().length).toBe(1);
    // a sprint-jump along the ward's face (the reach.ts along-run, angled 20° into it) and a jump straight at it
    const seen = new Set<string>();
    for (const [yaw, jumpAt] of [[Math.PI / 2 - 0.35, 1.2], [Math.PI / 2, 1.4]] as const) {
      r.p.teleport({ x: 0, y: 0, z: 4 + (yaw === Math.PI / 2 ? 6 : 0) }, r.sim.context(inp({}), 1 / 60));
      let jumped = false;
      for (let i = 0; i < 120; i++) {
        const press = !jumped && r.p.body.grounded && 3 - r.p.pos.x <= jumpAt;
        if (press) jumped = true;
        r.step({ yaw, down: press || (jumped && r.p.vel.y > 0) ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
        gates.step();
        seen.add(r.p.body.mode);
        expect(r.p.pos.x).toBeLessThanOrEqual(3 - 0.35 + 1e-6); // he collides with it
      }
    }
    expect([...seen].filter((m) => ATTACHED.has(m))).toEqual([]);
    // a Phase step at it: ends at its face
    r.p.teleport({ x: 0, y: 0, z: 8 }, r.sim.context(inp({}), 1 / 60));
    for (let i = 0; i < 40; i++) {
      r.step({ yaw: Math.PI / 2 });
      gates.step();
    }
    r.step({ yaw: Math.PI / 2, down: ['forward', 'ability3'], pressed: ['ability3'] });
    gates.step();
    expect(r.p.pos.x).toBeLessThanOrEqual(3 - 0.35 + 1e-6);
    // the boss stands down: the gate opens and the ward (its face) is gone — he walks through where it stood
    r.sim.events.emit('bossDisengaged', { enemyId: 41, fortId: FORT } as never);
    r.step({ yaw: Math.PI / 2 });
    gates.step();
    expect(gates.isWarded(FORT)).toBe(false);
    expect(wards()).toEqual([]);
    for (let i = 0; i < 90; i++) {
      r.step({ yaw: Math.PI / 2, down: ['forward'] });
      gates.step();
    }
    expect(r.p.pos.x).toBeGreaterThan(3.4 + 0.35);
  });
});
