// Test-only: a deterministic fingerprint of a no-boss gate fight (two heavies + two blades), to prove the escort
// footwork leaves heavies without a boss in their squad exactly as they were. Both traces (stub and real player) end
// before the player's first death (≈ 5.5 s in this fight): they would otherwise pin every class's post-death behaviour.
import { FIXED_DT } from '../../core/contract';
import { at, gateLevel, setup, setupReal, spawn } from './testkit';

export function gateFightHash(real: boolean, seconds = 20): string {
  const spawns = [spawn(301, at(-2, 0.4, 7.5), Math.PI), spawn(302, at(2, 0.4, 7.5), Math.PI), spawn(401, at(-4, 0, 3), Math.PI, 'blade'), spawn(402, at(4, 0, 3), Math.PI, 'blade')];
  const w = real ? setupReal(spawns, at(0, 0, -2), gateLevel(), 0) : setup(spawns, at(0, 0, -2), gateLevel(), 0);
  w.run(0.05);
  for (const e of w.enemies) (e as unknown as { notice(c: unknown, a: unknown, r: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
  let h = 2166136261 >>> 0;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  };
  // the trace ENDS before the step the player first dies: what every class does after a player's death (B-RESUME /
  // E-RESUME stand-downs) is not what this fingerprint is for — positions and events up to the last step he was alive
  const n = Math.round(seconds / FIXED_DT);
  let cut = w.log.length;
  for (let i = 0; i < n; i++) {
    w.step();
    if (!w.player.alive()) break;
    for (const e of w.heavies) mix(`${e.pos.x.toFixed(4)},${e.pos.z.toFixed(4)},${e.yaw.toFixed(4)};`);
    cut = w.log.length;
  }
  for (const e of w.log.slice(0, cut)) mix(`${e.type}@${e.time.toFixed(4)}`);
  return h.toString(16);
}
