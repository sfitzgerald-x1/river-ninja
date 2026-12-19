// A9 — what one BERSERK WINDOW deals (MEASURE=1): a 500-HP dummy, the real Player and kit, 5 s from the X press, by
// verb — mash light, mash heavy, throws, Fire taps, one level-3 Fire — and the same 5 s without Berserk.
//   MEASURE=1 npx vitest run src/mechanics/combat/a9.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { ABILITY } from '../shared/tuning';
import { AT, dummy, makeArena, useDepth } from './testing';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = env.MEASURE === '1';
const real = (o: PlayerOptions) => createPlayer(o);
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
type Verb = 'light' | 'heavy' | 'throws' | 'fireTaps' | 'fireL3';

function windowDamage(verb: Verb, berserk: boolean): { damage: number; killedAt: number | null } {
  const at = verb === 'light' || verb === 'heavy' ? 1.6 : 9;
  const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, at), { hp: 500, awareness: 'alert' })]);
  w.settle();
  for (const id of ['berserk', 'fire'] as const) w.kit.combat.grantAbility!(id);
  if (verb !== 'throws') (w.kit.combat as unknown as { ammo: number }).ammo = 0;
  const d = w.ds[0];
  const view = (down: string[] = [], pressed: string[] = []): InputState => {
    const i = w.input(down as never, pressed as never);
    const c = chestOf(w.p);
    const t = chestOf(d);
    const dx = t.x - c.x;
    const dz = t.z - c.z;
    const l = Math.hypot(dx, dz) || 1;
    i.cameraPos = { x: c.x - (dx / l) * 3, y: c.y + 0.4, z: c.z - (dz / l) * 3 };
    i.aimDir = { x: dx / l, y: 0, z: dz / l };
    i.cameraYaw = Math.atan2(dx, dz);
    return i;
  };
  if (berserk) w.step(view([], ['ability1' as Action]));
  w.clear();
  const hp0 = d.hp();
  const n = Math.round(ABILITY.berserk.duration / FIXED_DT);
  let holdUntil = -1;
  let killedAt: number | null = null;
  for (let k = 0; k < n; k++) {
    const far = Math.hypot(d.pos.x - w.p.pos.x, d.pos.z - w.p.pos.z) > 1.9;
    const move = (verb === 'light' || verb === 'heavy') && far ? ['forward'] : [];
    let i: InputState;
    if (verb === 'light') i = view(move, k % 4 === 0 ? ['attack'] : []);
    else if (verb === 'heavy') i = view(move, k % 7 === 0 ? ['heavy'] : []);
    else if (verb === 'throws') i = view([], ['throw']);
    else if (verb === 'fireTaps') i = view([], k % 2 === 0 ? ['ability2'] : []);
    else {
      // ONE level-3 Fire: hold R until the hold passes level 3's time (at the current attack rate), then release
      if (k === 0) holdUntil = Math.ceil((ABILITY.fire.levelTimes[1] / (berserk ? ABILITY.berserk.attackRate : 1)) / FIXED_DT) + 2;
      i = k === 0 ? view(['ability2'], ['ability2']) : k < holdUntil ? view(['ability2']) : view();
    }
    w.step(i);
    if (killedAt === null && !d.alive()) killedAt = (k + 1) * FIXED_DT;
  }
  w.step(view(), 60); // let the last projectiles land (their damage counts: thrown inside the window)
  return { damage: hp0 - Math.max(0, d.hp()), killedAt };
}

describe('A9: one Berserk window on a 500-HP dummy', () => {
  useDepth(ALL_ON);
  it.runIf(MEASURE)('damage by verb, with and without Berserk', () => {
    const lines = ['── A9 · one Berserk window (5 s from the X press) on a 500-HP dummy — damage (with Berserk / without)'];
    for (const verb of ['light', 'heavy', 'throws', 'fireTaps', 'fireL3'] as const) {
      const b = windowDamage(verb, true);
      const p = windowDamage(verb, false);
      lines.push(`${verb.padEnd(10)} ${b.damage.toFixed(1).padStart(6)}${b.killedAt !== null ? ` (dead at ${b.killedAt.toFixed(2)} s)` : ''} / ${p.damage.toFixed(1).padStart(6)}${p.killedAt !== null ? ` (dead at ${p.killedAt.toFixed(2)} s)` : ''}`);
    }
    console.log(lines.join('\n'));
    expect(lines.length).toBe(6);
  }, 600_000);
});
