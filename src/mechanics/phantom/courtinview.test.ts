// ARRIVALS IN VIEW DO NOT REACH A COURT's WHITES BY DEFAULT (the Mechanics Lead, 2026-12-22): WHITE_ARRIVAL.inView governs the hunters and the
// road's ambushers; a white with a court of its own (`ambush.leash`) only with the second switch, WHITE_ARRIVAL.courts, on too
// (courtview.test.ts). With `courts` off it fights, withdraws and returns step for step as its court was measured.
import { afterEach, describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { WHITE_ARRIVAL } from './appear';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';
import { solid } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
afterEach(() => void (WHITE_ARRIVAL.inView = false));
const TOP = 3.5;

/** 25 s of a fight round a pillar, 45 s out of reach on it, 15 s down again; his camera behind him, turning with him */
function fight(inView: boolean, court: boolean, activation: boolean, plain = false) {
  WHITE_ARRIVAL.inView = inView;
  const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(-4, 0, 7), at(0, 0, 7.5), at(4, 0, 7)] } as B) as B;
  delete f.level.hunts;
  f.level.solids.push(solid(box3(-1, 0, -1, 1, TOP, 1)));
  for (const e of f.level.spawns.enemies) {
    delete e.ambush.hunt;
    e.groupId = 14;
    Object.assign(e.ambush, { at: at(0, 0, 0), radius: 14 }, court ? { leash: box3(-20, -1, -12, 20, 8, 12) } : {});
  }
  if (plain) for (const e of f.level.spawns.enemies) delete e.ambush;
  const w = huntWorldReal(f.level, at(0, 0, -4), 0, { activation }) as B, p = w.player, frames: string[] = [];
  let away = 0, opens = 0;
  w.sim.events.on('teleport', (e: B) => void (e.phase === 'appear' && opens++));
  for (let k = 0; k < 85 * 60; k++) {
    const t = k / 60, u = t * 0.6, up = t >= 25 && t < 70, a = up ? 0.3 * t : -u;
    const q = up ? at(0.6, TOP + 0.001, 0) : at(-Math.sin(u) * 4, 0, -Math.cos(u) * 4);
    Object.assign(p.pos, up ? q : { x: q.x, z: q.z }, t >= 70 && t < 70.02 ? { y: 0 } : {});
    p.health.hp = p.health.max = 1e6;
    const inp = scriptedInput([], [], [], a) as B;
    inp.cameraPos = { x: p.pos.x - Math.sin(a) * 6.3, y: p.pos.y + 2.6, z: p.pos.z - Math.cos(a) * 6.3 };
    w.step(inp);
    if (court && w.hunters.some((h: B) => h.withdrawn())) away++;
    frames.push(traceOf(w.hunters));
  }
  return { frames, away, opens };
}

describe('the switch does not reach a court’s whites while `courts` is off', () => {
  it('WHITE_ARRIVAL.courts is off by default', () => expect(WHITE_ARRIVAL.courts).toBe(false));

  for (const activation of [false, true])
    it(`a fight, a withdrawal and their returns: identical with \`inView\` on and off, \`courts\` off (activation ${activation ? 'on' : 'off'}); the same ambushers with no court are not`, () => {
      expect(WHITE_ARRIVAL.courts).toBe(false); // (on, the same fight differs: courtview.test.ts)
      const off = fight(false, true, activation), on = fight(true, true, activation);
      const roadOff = fight(false, false, activation), roadOn = fight(true, false, activation);
      const first = on.frames.findIndex((x, i) => x !== off.frames[i]), road = roadOn.frames.findIndex((x, i) => x !== roadOff.frames[i]);
      console.log(`[court in view] activation ${activation}: ${off.opens} portals, a white away on ${off.away} steps, first difference at step ${first}; with no court ${roadOff.opens} portals, first difference at ${road}`);
      expect(first).toBe(-1);
      expect(off.away).toBeGreaterThan(60);
      expect(off.opens).toBeGreaterThan(3);
      expect(road).toBeGreaterThan(0);
    }, 600_000);

  it('nor an ordinary phantom (no `ambush`: the Hollow Ronin\u2019s escorts, a squad\u2019s own): identical on and off', () => {
    const off = fight(false, false, true, true), on = fight(true, false, true, true);
    expect(off.opens).toBeGreaterThan(3);
    expect(on.frames.findIndex((x, i) => x !== off.frames[i])).toBe(-1);
  }, 600_000);
});
