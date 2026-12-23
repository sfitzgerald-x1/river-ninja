// THE HUNT's LED LEAP (a stated rule, the Mechanics Lead's acceptance of 5c0e2184): an awake hunter's leap aims where a
// FAST-MOVING player will be when it lands (his velocity × the leap time, above 8.5 m/s) — a straight sprinter who never
// dodges takes the cut; a STOP, a TURN or a ROLL on the mark clears it (marks and tells unchanged). The real player, a lone
// hunter beside the trail, its FIRST strike: 20 runs each.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { FIXED_DT } from '../../core/contract';
import { at, huntField, huntWorld, huntWorldReal, Puppet } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Answer = 'keep' | 'stop' | 'turn' | 'roll' | 'tap' | 'hold';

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
    } else if (answer === 'tap' || answer === 'hold') {
      // a jump on the mark: TAPPED (one frame) or HELD (0.5 s)
      down.push('forward', 'sprint');
      if (t < tellAt + 1 / 60 - 1e-9) pressed.push('jump');
      if (answer === 'hold' && t < tellAt + 0.5) down.push('jump');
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
  // (one test per answer: each well under 30 s on a loaded check server; 120 s backstop)
  for (const a of ['keep', 'stop', 'turn', 'roll'] as Answer[])
    it(a === 'keep' ? 'a straight sprinter who never dodges takes the cut (20 / 20)' : `a ${a.toUpperCase()} on the mark clears it (20 / 20)`, () => {
      let told = 0, hit = 0;
      for (let s = 1; s <= 20; s++) {
        const r = firstStrike(a, s);
        if (r.told) told++;
        if (r.hit) hit++;
      }
      console.log(`[hunt led leap] ${a}: told ${told}, hit ${hit}`);
      expect(told).toBe(20);
      expect(hit).toBe(a === 'keep' ? 20 : 0);
    }, 120_000);
});

// THE LED CUT's GEOMETRY ACROSS SPEEDS (the Lead's ruling on the reviewer's read of d83693bd): a PUPPET holds course at
// an exact constant speed past a lone hunter beside the trail; its first strike.
function ledRun(speed: number, seed: number, side = 0): { told: boolean; hit: boolean; markToCut: number; led: boolean } {
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(6 + (seed % 5) * 0.5, 0, -10 + (seed % 4) * 4)] });
  const pl = new Puppet(at(0, 0, -80));
  let tellAt = -1, x0 = 0, z0 = 0, tz = 0;
  pl.plan = (t) => {
    // (holds course at `speed`; with `side`, from its mark on it steps aside by `side` m over the tell and leap)
    const z = -80 + (t + FIXED_DT) * speed;
    const x = tellAt >= 0 && side ? side * Math.min(1, (t + FIXED_DT - tellAt) / 0.8) : 0;
    return { pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: speed } };
  };
  const w = huntWorld(f.level, pl, { activation: true });
  const h = w.hunters[0];
  let markToCut = NaN, led = false, hit = false;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    if (tellAt >= 0 || e.enemyId !== h.id) return;
    tellAt = w.sim.time;
    x0 = pl.pos.x;
    z0 = pl.pos.z;
    tz = z0 + speed * 0.8; // where he will be when it lands, holding course (the committed point)
    markToCut = Math.hypot(e.pos.x - x0, e.pos.z - tz);
    led = speed >= 8.5;
  });
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId === pl.id && e.attackerId === h.id && tellAt >= 0 && w.sim.time <= tellAt + 1.5) hit = true;
  });
  w.run(14, undefined, () => tellAt >= 0 && w.sim.time > tellAt + 1.5);
  void tz;
  return { told: tellAt >= 0, hit, markToCut, led };
}
describe('THE HUNT: the led cut across speeds (a stated rule)', () => {
  for (const v of [8.5, 9.5, 10.5, 11.5, 12.5])
    it(`holding course at ${v} m/s: the committed cut point within the blade's reach of its mark, and struck — 20 / 20`, () => {
      let told = 0, hit = 0, worst = 0;
      for (let s = 1; s <= 20; s++) {
        const r = ledRun(v, s);
        if (r.told) told++;
        if (r.hit) hit++;
        if (r.told) worst = Math.max(worst, r.markToCut);
      }
      console.log(`[hunt led ${v}] told ${told}, hit ${hit}, the mark at most ${worst.toFixed(2)} m from the committed point`);
      expect(told).toBe(20);
      expect(worst).toBeLessThanOrEqual(2.0 + 1e-6);
      expect(hit).toBe(20);
    }, 120_000);
  it('the clearing answer in METRES: a runner who steps aside from his line by d over the tell and the leap (11.5 m/s) — the d that clears', () => {
    const out: string[] = [];
    let clears = Infinity;
    for (const d of [1.0, 1.5, 2.0, 2.25, 2.5, 2.75, 3.0]) {
      let hit = 0;
      for (let s = 1; s <= 10; s++) if (ledRun(11.5, s, d).hit) hit++;
      out.push(`${d} m: ${hit}/10`);
      if (hit === 0 && clears === Infinity) clears = d;
    }
    console.log(`[hunt led aside] ${out.join(' · ')} → clears from ${clears} m off the committed point`);
    expect(clears).toBeLessThanOrEqual(3.0);
  }, 120_000);
  for (const a of ['tap', 'hold'] as Answer[])
    it(`a ${a === 'tap' ? 'TAPPED' : 'HELD'} jump on the mark (the real player, 20 runs): stated`, () => {
      let told = 0, hit = 0;
      for (let s = 1; s <= 20; s++) {
        const r = firstStrike(a, s);
        if (r.told) told++;
        if (r.hit) hit++;
      }
      console.log(`[hunt led jump] ${a}: told ${told}, hit ${hit}`);
      expect(told).toBe(20);
    }, 120_000);
});
