// EMPRESS-FAIR R3 (the reviewer on 1504e80c, ruled by the lead): her window's counter — her two-cut — answers only a
// player who has STOPPED attacking. "Attacking" is any of his attack poses by family (every swing and its recovery, the
// charge's hold and release, the heavy, the wide slash, a throw, a cast…) plus a 0.25 s grace after. The REAL player
// presses each attack kind in front of her at five moments across her window: her two-cut never starts while one is active.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { EMPRESS_AI, TUNE, type Pattern } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const NOT_ATTACKING = new Set(['idle', 'walk', 'run', 'sprint', 'skid', 'jump', 'doubleJump', 'fall', 'land', 'crouch', 'sit', 'standUp', 'sneak', 'slide', 'wallRun', 'wallRunUp', 'wallSlide', 'wallJump', 'wallCling', 'climb', 'ledgeHang', 'mantle', 'shimmy', 'vault', 'waterSkim', 'swim', 'dodge', 'airDash', 'hurt', 'stagger', 'dead', 'knockdown', 'getUp', 'berserk', 'suspicious', 'alerted', 'launched', 'assassinated', 'finished']);
type Kind = 'light' | 'heavy' | 'charge' | 'wide' | 'throw' | 'cast' | 'none';
/** One input of the attack `kind` on frame `f` after its start (a press, a hold, a side-held press). */
function attackInput(kind: Kind, f: number, yaw: number): InputState {
  const down: Action[] = [];
  const pressed: Action[] = [];
  const released: Action[] = [];
  if (kind === 'light' && f === 0) pressed.push('attack');
  if (kind === 'heavy' && f === 0) pressed.push('heavy');
  if (kind === 'charge') {
    if (f === 0) pressed.push('attack');
    if (f < 50) down.push('attack');
    if (f === 50) released.push('attack');
  }
  if (kind === 'wide' && f < 4) {
    down.push('left');
    if (f === 0) pressed.push('attack');
  }
  if (kind === 'throw' && f === 0) pressed.push('throw');
  if (kind === 'cast' && f === 0) pressed.push('ability2');
  return scriptedInput(down, pressed, released, yaw);
}

function trial(pat: Pattern, kind: Kind, frac: number): { cutWhileAttacking: string | null; attacked: boolean; cut: boolean } {
  const L = level();
  const at = { x: -20, z: 226 };
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y: gy, z: at.z }, playerYaw: 0 });
  const E = w.empress as unknown as { force: Pattern | null; windowUntil: number; windowFrom: number; pos: Vec3; yaw: number; debug(): { act: string } };
  E.force = pat;
  const heal = () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
  w.run(0.05);
  w.engage();
  // to her window (the attack resolved), the player held clear of her fire meanwhile
  for (let i = 0; i < 20 * 60 && !(E.windowUntil > w.sim.time); i++) {
    w.step(scriptedInput([], [], [], 0));
    heal();
  }
  if (!(E.windowUntil > w.sim.time)) return { cutWhileAttacking: 'no window', attacked: false, cut: false };
  E.force = null;
  const W = E.windowUntil - E.windowFrom;
  const t0 = E.windowFrom + W * frac;
  while (w.sim.time < t0 - 1e-9) {
    w.step(scriptedInput([], [], [], 0));
    heal();
  }
  // in front of her, within her two-cut's reach, facing her
  const f = { x: Math.sin(E.yaw), z: Math.cos(E.yaw) };
  const p = { x: E.pos.x + f.x * 1.8, z: E.pos.z + f.z * 1.8 };
  Object.assign(w.player.pos, { x: p.x, y: w.sim.physics.groundHeight(p.x, p.z, 60).y, z: p.z });
  w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
  (w.empress as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos }; // (a placement, not a respawn)
  const yaw = Math.atan2(E.pos.x - p.x, E.pos.z - p.z);
  let lastAttack = -Infinity;
  let attacked = false;
  let cut = false;
  let bad: string | null = null;
  let wasAct = E.debug().act;
  for (let i = 0; i < 60 * 2.5; i++) {
    w.step(attackInput(kind, i, yaw));
    heal();
    const anim = (w.player.view() as { anim: string }).anim;
    if (!NOT_ATTACKING.has(anim)) {
      lastAttack = w.sim.time;
      attacked = true;
    }
    const act = E.debug().act;
    if (act === 'cutTell' && wasAct !== 'cutTell') {
      cut = true;
      if (w.sim.time - lastAttack <= EMPRESS_AI.punish.attackGrace - 1e-9 && !bad) bad = `her cut started at +${(w.sim.time - t0).toFixed(2)} s with his ${anim} (last attack pose ${(w.sim.time - lastAttack).toFixed(2)} s ago)`;
    }
    wasAct = act;
  }
  return { cutWhileAttacking: bad, attacked, cut };
}

describe("R3: her window's counter never answers a player who is attacking", () => {
  it('the control: a player standing in front of her doing nothing IS answered (the counter fires in this rig)', { timeout: 300_000 }, () => {
    const rows: string[] = [];
    let cuts = 0;
    for (const frac of [0.0, 0.25, 0.5]) {
      const r = trial('ring', 'none', frac);
      if (r.cut) cuts++;
      rows.push(`${frac}: ${r.cut ? 'cut' : 'no cut'}`);
    }
    console.log(`[counter] control (doing nothing): ${rows.join(' · ')}`);
    expect(cuts).toBeGreaterThan(0);
  });
  for (const kind of ['light', 'heavy', 'charge', 'wide', 'throw', 'cast'] as Kind[])
    it(`the real player's ${kind} in front of her at five moments across her window`, { timeout: 300_000 }, () => {
      const rows: string[] = [];
      let exercised = 0;
      for (const frac of [0.0, 0.25, 0.5, 0.75, 0.95]) {
        const r = trial('ring', kind, frac);
        if (r.attacked) exercised++;
        rows.push(`${frac}: ${r.cutWhileAttacking ?? (r.cut ? 'cut after he stopped' : 'no cut')}${r.attacked ? '' : ' (no attack pose)'}`);
        expect(r.cutWhileAttacking, `${kind} at ${frac} of the window`).toBeNull();
      }
      console.log(`[counter] ${kind} (window ${TUNE.punishWindow} s): ${rows.join(' · ')}`);
      if (kind !== 'cast') expect(exercised, 'the attack produced an attack pose').toBeGreaterThan(0);
    });
});
