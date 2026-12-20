// THE THRUST ENDS IN A SLICE (the user: "any rush attacks hold the sword the correct way and end in a slice, rather than
// just a rush with the point of the sword"; the Lead's ruling, HEAVY_V2.thrust.cut). No blade while he lunges; at his
// stop he plants 15 ticks and cuts on tick 5 (k from the stop) DOWN THE OLD THRUST's OWN LINE: its capsule at the stop (chest
// to a 2.65 m reach, radius 0.55, never deeper than main's blade was at that tick), ∩ (the lane ∪ that capsule at the
// predicted stop) — and only a body main's blade would have landed on during the run (rule B, final form:
// boss/shared/runledger; the invariant — the slice never hits anyone main would not have hit — is pinned on a matched-input
// table in slicetable.test.ts). Then 1.1 s of recovery (the player's opening after contact ≥ main's at every distance).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { StubPlayer } from '../shared/testing/stubs';
import { HEAVY } from '../shared/tuning';
import { HEAVY_V2 } from './heavy';
import { at, flatLevel, setup, setupReal, spawn, type World } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const C = HEAVY_V2.thrust.cut;
const hitsOn = (w: World, h: { id: number }, target: number) => w.events('hit', (p) => p.attackerId === h.id && p.targetId === target && (p.damage as number) > 0);

/** A thrust at a player standing `d` m ahead; `each` runs every tick with k (−1 while lunging / winding up). */
function thrust(d: number, o: { real?: boolean; each?: (w: World, h: B, k: number, i: number) => void; extra?: { x: number; z: number }[] } = {}) {
  const w = (o.real ? setupReal : setup)([spawn(301, at(0, 0, d), Math.PI)], at(0, 0, 0), flatLevel(), 0);
  const extras = (o.extra ?? []).map((q) => {
    const s = new StubPlayer({ spawn: at(q.x, 0, q.z), yaw: 0, id: 9000 + w.sim.actors.length });
    w.sim.add(s as never);
    return s;
  });
  w.run(0.05);
  const h = w.heavies[0] as B;
  h.debugStartAttack('thrust', w.ctx());
  let i = 0;
  const log: { i: number; k: number }[] = [];
  w.run(HEAVY.thrust.telegraph + HEAVY.thrust.active + 1.6, undefined, () => {
    const k = h.thrustCutK as number;
    log.push({ i: i, k });
    o.each?.(w, h, k, i++);
  });
  return { w, h, extras, log };
}

describe('the heavy thrust ends in a slice', () => {
  it('no blade while he lunges: a body in the lane takes nothing until the cut, which lands on tick 5 after the stop as the existing cut animation at 5 / 15', () => {
    const hitTicks: number[] = [];
    let animAtContact = '';
    let progressAtContact = -1;
    let stopTick = -1;
    const { w, h } = thrust(4, {
      each: (ww, hh, k, i) => {
        if (stopTick < 0 && k === 1) stopTick = i - 1;
        if (hitsOn(ww, hh, ww.player.id).length > hitTicks.length) hitTicks.push(i);
        if (k === C.contactTick) {
          const v = hh.view();
          animAtContact = v.anim;
          progressAtContact = v.animProgress;
        }
      },
    });
    console.log(`[slice/heavy] stop tick ${stopTick}, hits on ticks ${hitTicks.join(',')}, contact anim ${animAtContact} @ ${progressAtContact.toFixed(3)}`);
    expect(hitsOn(w, h, w.player.id)).toHaveLength(1);
    expect(hitTicks).toEqual([stopTick + C.contactTick]);
    expect(animAtContact).toBe('attack');
    expect(progressAtContact).toBeCloseTo(C.contactTick / C.ticks, 6);
  });

  it('an early stop at a blocker: the blocker is cut (blocking never cancels), a body 1.2 m beside the lane by the blocker is not', () => {
    // the blocker in the lane at 4 m stops him early; a second body beside the lane, outside main's blade
    // (he starts at z 4 and lunges toward the player at z 0: the side body is past the blocker, on his side of it)
    const { w, h, extras } = thrust(4, { extra: [{ x: 1.2, z: -0.9 }] });
    expect(hitsOn(w, h, w.player.id)).toHaveLength(1);
    expect(hitsOn(w, h, extras[0].id)).toHaveLength(0);
  });

  // A GEOMETRY PROBE, NOT A HUMAN SIDESTEP (the heavy reviewer's note): the body is moved sideways on the tick his heading
  // locks (the lunge's first tick) and stands there — the static clearance of the cut, which must be main's (0.90 m from
  // 5 m, 0.85 m from 6.8 m: the cut is the old thrust's own line). A real-input sidestep is the run below.
  it('static clearance from a 5 m start (the body moved at his heading lock): main’s 0.90 m clears, 0.85 m does not', () => {
    const go = (dx: number) => {
      let moved = false;
      const { w, h } = thrust(5, { each: (ww, hh) => { if (!moved && hh.action === 'active') { moved = true; (ww.player as B).pos.x = dx; } } });
      return hitsOn(w, h, w.player.id).length;
    };
    expect(go(0.9)).toBe(0);
    expect(go(0.85)).toBe(1);
  });

  it('from a 6.8 m start: the static clearance (the body moved at his heading lock) is main’s 0.85 m; a player who starts RUNNING sideways 0.3 s into the tell clears it', () => {
    const go = (dx: number) => {
      let moved = false;
      const { w, h } = thrust(6.8, { each: (ww, hh) => { if (!moved && hh.action === 'active') { moved = true; (ww.player as B).pos.x = dx; } } });
      return hitsOn(w, h, w.player.id).length;
    };
    let smallest = -1;
    for (let dx = 0.5; dx <= 2.0001; dx += 0.05) if (go(dx) === 0) { smallest = dx; break; }
    console.log(`[slice/heavy] from 6.8 m the static clearance: ${smallest.toFixed(2)} m`);
    expect(smallest).toBeCloseTo(0.85, 6);
    const w = setupReal([spawn(301, at(0, 0, 6.8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0] as B;
    h.debugStartAttack('thrust', w.ctx());
    let i = 0;
    w.run(HEAVY.thrust.telegraph + HEAVY.thrust.active + 1.2, () => (i++ >= Math.round(0.3 / FIXED_DT) ? scriptedInput(['right'], [], [], 0) : emptyInput()));
    console.log(`[slice/heavy] running sideways from 0.3 s: at x ${w.player.pos.x.toFixed(2)} when it ends; hits ${hitsOn(w, h, w.player.id).length}`);
    expect(hitsOn(w, h, w.player.id)).toHaveLength(0);
  });

  it('a roll begun at the lunge’s first tick (toward him, through him) still covers the contact: invulnerable on the contact tick, no hit (3.5 m and 5 m)', () => {
    for (const d of [3.5, 5]) {
      const w = setupReal([spawn(301, at(0, 0, d), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const h = w.heavies[0] as B;
      h.debugStartAttack('thrust', w.ctx());
      let i = 0;
      const press = Math.round(HEAVY.thrust.telegraph / FIXED_DT);
      let rollAt = -1;
      let contactAt = -1;
      let invAtContact = false;
      w.run(HEAVY.thrust.telegraph + HEAVY.thrust.active + 1.2, () => {
        if (i === press) rollAt = w.sim.time;
        return i++ === press ? scriptedInput(['forward'], ['dodge'], [], 0) : emptyInput();
      }, () => {
        if (contactAt < 0 && h.thrustCutK === C.contactTick) {
          contactAt = w.sim.time;
          invAtContact = !!(w.player as B).view().invulnerable;
        }
      });
      console.log(`[slice/heavy] roll at the lunge's first tick from ${d} m: contact ${(contactAt - rollAt).toFixed(3)} s after the roll began, invulnerable ${invAtContact}, hits ${hitsOn(w, h, w.player.id).length}`);
      expect(hitsOn(w, h, w.player.id)).toHaveLength(0);
    }
  });

  it('the squad’s melee slot is held through the finisher and released when his recovery (1.1 s) begins', () => {
    let heldInCut = true;
    let releasedAtRecover = false;
    let recoverLen = 0;
    thrust(4, {
      each: (_w, h, k) => {
        const d = h.debug();
        if (k >= 1 && h.action === 'active' && !d.holdsMelee) heldInCut = false;
        if (h.action === 'recover') { recoverLen += FIXED_DT; if (!d.holdsMelee) releasedAtRecover = true; }
      },
    });
    expect(heldInCut).toBe(true);
    expect(releasedAtRecover).toBe(true);
    expect(recoverLen).toBeCloseTo(C.recover, 1);
  });
});
