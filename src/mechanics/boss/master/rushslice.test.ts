// THE RUSH ENDS IN A SLICE (the user: "any rush attacks hold the sword the correct way and end in a slice, rather than
// just a rush with the point of the sword"; the Lead's ruling, MASTER_AI.rushCut). No blade while he runs; at his stop he
// plants 12 ticks and cuts on tick 5 (k from the stop) a wedge of 2.6 m, ± 60°; the hit is that wedge ∩ (the lane he was
// to run ∪ the wedge at the stop predicted as the run starts). Then 0.75 s of recovery.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { StubPlayer } from '../../shared/testing/stubs';
import { MASTER_AI } from './master';
import { at, engage, MASTER_ID, masterSpawn, setup, setupReal, type World } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const RC = MASTER_AI.rushCut;
const hitsOn = (w: World, target: number) => w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === target && (p.damage as number) > 0);

/** A rush at a player standing `d` m in front of him (he at z 6 facing −z); `each` runs every tick. */
function rush(d: number, o: { real?: boolean; each?: (w: World, m: B, i: number) => void; extra?: { x: number; z: number }[]; input?: (i: number, w: World, m: B) => ReturnType<typeof emptyInput> } = {}) {
  const w = (o.real ? setupReal : setup)(at(0, 0, 6 - d), masterSpawn(at(0, 0, 6)));
  const extras = (o.extra ?? []).map((q, k) => {
    const s = new StubPlayer({ spawn: at(q.x, 0, q.z), yaw: 0, id: 9100 + k });
    w.sim.add(s as never);
    return s;
  });
  w.run(0.05);
  engage(w);
  const m = w.master as B;
  expect(m.debugStartAttack('rush', w.ctx())).toBe(true);
  let i = 0;
  w.run(M.rush.telegraph + M.rush.time + 1.4, (t) => o.input?.(i, w, m) ?? emptyInput(), () => o.each?.(w, m, i++));
  return { w, m, extras };
}

describe('the Shogun rush ends in a slice', () => {
  it('no blade while he runs: the cut lands on tick 5 after the stop, as the existing cut animation (sweep) at 5 / 12; the first planted tick is 1 / 12 at a full and an early stop', () => {
    for (const [d, label] of [[8, 'early (at the player)'], [12, 'full (10 m), the player 2 m past the stop'], [14, 'full (10 m), the player out of reach']] as const) {
      const hitTicks: number[] = [];
      let stopTick = -1;
      let firstPlanted = -1;
      let anim = '';
      let prog = -1;
      const { w } = rush(d, {
        each: (ww, m, i) => {
          if (stopTick < 0 && m.rushCutK === 1) {
            stopTick = i - 1;
            firstPlanted = m.view().animProgress;
          }
          if (hitsOn(ww, ww.player.id).length > hitTicks.length) hitTicks.push(i);
          if (m.rushCutK === RC.contactTick && !anim) {
            anim = m.view().anim;
            prog = m.view().animProgress;
          }
        },
      });
      console.log(`[slice/shogun] ${label}: stop tick ${stopTick}, first planted ${firstPlanted.toFixed(3)}, hits on ${hitTicks.join(',') || '-'}, contact ${anim} @ ${prog.toFixed(3)}`);
      expect(firstPlanted).toBeCloseTo(1 / RC.ticks, 6);
      expect(anim).toBe('sweep');
      expect(prog).toBeCloseTo(RC.contactTick / RC.ticks, 6);
      // 8 m: he stops at the player and cuts; 12 m: the full run ends 2 m short and the cut (2.6 m) reaches him, as today's
      // capsule did; 14 m: beyond 10 m + 2.6 m (+ his body), out of reach
      if (d === 14) expect(hitsOn(w, w.player.id)).toHaveLength(0);
      else expect(hitTicks).toEqual([stopTick + RC.contactTick]);
    }
  });

  it('the hit is the wedge ∩ the lane at an early stop: a blocker is cut (blocking never cancels), a body beside the lane past the blocker is not', () => {
    // blocker at 6 m (z 0) stops him early (≈ z 1); a second body at (1.6, −1.0): inside his actual wedge, outside the lane
    // (radius 1.0) and behind the predicted full-run stop (z −4)
    const { w, extras } = rush(6, { extra: [{ x: 1.6, z: -1.0 }] });
    expect(hitsOn(w, w.player.id)).toHaveLength(1);
    expect(hitsOn(w, extras[0].id)).toHaveLength(0);
  });

  it('a sidestep off the lane completed by his heading lock (0.4 s into the tell) clears it; a half-metre one does not', () => {
    const go = (dx: number) => {
      let moved = false;
      const { w } = rush(8, { each: (ww, m) => { if (!moved && m.debug().state === 'rushWindup' && m.debug().stateT >= 0.4) { moved = true; (ww.player as B).pos.x = dx; } } });
      return hitsOn(w, w.player.id).length;
    };
    expect(go(1.5)).toBe(0);
    expect(go(0.5)).toBe(1);
  });

  it('a roll begun on the run’s first tick still covers the contact (3, 5, 8 m): no hit', () => {
    for (const d of [3, 5, 8]) {
      let rollAt = -1;
      let contactAt = -1;
      let inv = false;
      const press = Math.round(M.rush.telegraph / FIXED_DT);
      const { w } = rush(d, {
        real: true,
        input: (i, ww) => {
          if (i === press) rollAt = ww.sim.time;
          return i === press ? scriptedInput(['forward'], ['dodge'], [], 0) : emptyInput();
        },
        each: (ww, m) => {
          if (contactAt < 0 && m.rushCutK === RC.contactTick) {
            contactAt = ww.sim.time;
            inv = !!(ww.player as B).view().invulnerable;
          }
        },
      });
      console.log(`[slice/shogun] roll at the run's first tick from ${d} m: contact ${(contactAt - rollAt).toFixed(3)} s after the roll began, invulnerable ${inv}, hits ${hitsOn(w, w.player.id).length}`);
      expect(hitsOn(w, w.player.id)).toHaveLength(0);
    }
  });

  it(`after the finisher (${RC.ticks} ticks) his recovery is ${RC.recover} s`, () => {
    let rec = 0;
    rush(8, { each: (_w, m) => { if (m.debug().state === 'recover') rec += FIXED_DT; } });
    expect(rec).toBeGreaterThanOrEqual(RC.recover - FIXED_DT - 1e-9);
  });
});
