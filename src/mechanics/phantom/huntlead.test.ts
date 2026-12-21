// THE HUNT's LED LEAP (a stated rule, the Mechanics Lead's acceptance of 5c0e2184): an awake hunter's leap aims where a
// FAST-MOVING player will be when it lands (his velocity × the leap time, above 8.5 m/s) — a straight sprinter who never
// dodges takes the cut; a STOP, a TURN or a ROLL on the mark clears it (marks and tells unchanged). The real player, a lone
// hunter beside the trail, its FIRST strike: 20 runs each.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { at, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Answer = 'keep' | 'stop' | 'turn' | 'roll';

function firstStrike(answer: Answer, seed: number): { told: boolean; hit: boolean; tellZ: number } {
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(7 + (seed % 5) * 0.4, 0, 10 + (seed % 4) * 3)] });
  const w = huntWorldReal(f.level, at((seed - 10) * 0.05, 0, -60), 0, { activation: true });
  const p = w.player as B;
  const h = w.hunters[0];
  let tellAt = -1;
  let dur = 0;
  let tellZ = NaN;
  let hit = false;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    if (tellAt < 0 && e.enemyId === h.id) {
      tellAt = w.sim.time;
      dur = e.duration;
      tellZ = p.pos.z;
    }
  });
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId === p.id && e.attackerId === h.id && e.damage > 0 && tellAt >= 0 && w.sim.time <= tellAt + 1.5) hit = true;
  });
  for (let n = 0; n < 60 * 20; n++) {
    const t = w.sim.time;
    if (tellAt >= 0 && t > tellAt + 1.5) break;
    const after = tellAt >= 0;
    const down: Action[] = [];
    const pressed: Action[] = [];
    let yaw = 0;
    if (!after || answer === 'keep') down.push('forward', 'sprint');
    else if (answer === 'turn') {
      down.push('forward', 'sprint');
      yaw = Math.PI / 2;
    } else if (answer === 'roll') {
      down.push('forward', 'sprint');
      if (Math.abs(t - (tellAt + Math.max(0.25, dur - 0.3))) < 1e-6 || (t >= tellAt + Math.max(0.25, dur - 0.3) && t < tellAt + Math.max(0.25, dur - 0.3) + 1 / 60 - 1e-9)) {
        down.push('right');
        pressed.push('dodge');
      }
    } // (stop: no input from the mark on)
    w.step(scriptedInput(down, pressed, [], yaw));
  }
  return { told: tellAt >= 0, hit, tellZ };
}

describe('THE HUNT: the led leap (a stated rule)', () => {
  it('a straight sprinter who never dodges takes the cut; a stop, a turn or a roll on the mark clears it — 20 of 20 each', () => {
    const res: Record<Answer, { told: number; hit: number }> = { keep: { told: 0, hit: 0 }, stop: { told: 0, hit: 0 }, turn: { told: 0, hit: 0 }, roll: { told: 0, hit: 0 } };
    for (const a of ['keep', 'stop', 'turn', 'roll'] as Answer[])
      for (let s = 1; s <= 20; s++) {
        const r = firstStrike(a, s);
        if (r.told) res[a].told++;
        if (r.hit) res[a].hit++;
      }
    console.log(`[hunt led leap] ${(['keep', 'stop', 'turn', 'roll'] as Answer[]).map((a) => `${a}: told ${res[a].told}, hit ${res[a].hit}`).join(' · ')}`);
    for (const a of ['keep', 'stop', 'turn', 'roll'] as Answer[]) expect(res[a].told).toBe(20);
    expect(res.keep.hit).toBeGreaterThanOrEqual(15);
    expect([res.stop.hit, res.turn.hit, res.roll.hit]).toEqual([0, 0, 0]);
  }, 600_000);
});
