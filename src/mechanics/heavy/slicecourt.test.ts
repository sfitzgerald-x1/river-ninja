// THE SLICE IN HER COURT (the Lead's ruling on the heavy reviewer's admission finding): the guard's thrust beside the
// Empress, her fire's contact delivered through production deliverHit at set ticks around it (it goes through her real
// contact gate: one stamp per squad, 0.25 s between DIFFERENT strikers), the real player rolling / jumping / walking:
// total pips lost (her fire + the guard) on the slice ≤ main's on every input. BASE (slicecourt.base.ts) is the slice's
// parent (main 5f128889) on the same inputs; regenerate it by running this file there with an empty BASE and
// SLICE_DUMP=1. And: a stationary player beside her with no fire live takes the guard's 2 pips at stop + 5 ticks (the
// conditional attempt's own stamp never refuses its own cut: her gate admits the same striker).
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { HEAVY_V2 } from './heavy';
import { BASE } from './slicecourt.base';
import { engage, level, rig, scriptedInput } from './reviewer-slice-court-kit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
type Act = { id: string; at: (i: number) => [Action[], Action[]] };
const none: [Action[], Action[]] = [[], []];
const ACTS: Act[] = [{ id: 'stand', at: () => none }];
for (const t of [12, 18, 24]) for (const d of ['back', 'left', 'right'] as const) ACTS.push({ id: `roll-${d}@${t}`, at: (i) => (i === t ? [[d], ['dodge']] : i > t ? [[d], []] : none) });
for (const t of [12, 20]) ACTS.push({ id: `jump@${t}`, at: (i) => (i === t ? [['jump'], ['jump']] : i > t && i < t + 24 ? [['jump'], []] : none) });
for (const d of ['back', 'left'] as const) ACTS.push({ id: `walk-${d}@12`, at: (i) => (i >= 12 ? [[d], []] : none) });
const SPOTS = { plinth: { x: -34.2, y: 30.001, z: 228 }, open: { x: -20, y: 30.001, z: 232 } } as const;

/** The journey's court, built ONCE per file (a template; every input gets a fresh sim on it) — rebuilding the journey per
 *  input timed the table out under load. */
let LEVEL: ReturnType<typeof level> | null = null;
/** One input: the guard `d` m north of the player, her fire's contact at loop tick `fireAt` (or never). */
function court(spot: keyof typeof SPOTS, d: number, fireAt: number, act: Act) {
  const L = (LEVEL ??= level());
  const p0 = SPOTS[spot];
  const w = rig(L, p0) as B;
  engage(w);
  const E = w.E;
  const h = w.heavies[0];
  const p = w.player;
  Object.assign(h.pos, { x: p0.x, y: p0.y, z: p0.z + d });
  h.yaw = Math.PI;
  Object.assign(E.pos, { x: p0.x + 6, y: p0.y, z: p0.z });
  E.baseY = p0.y;
  E.setAct('move');
  E.castCd = 999;
  E.cutCd = 999;
  E.dashCd = 999;
  E.hold = 999;
  w.heavies[1].standDown(w.ctx());
  E.effects = [];
  E.deliveries = [];
  const hp0 = p.hp();
  if (!h.debugStartAttack('thrust', w.ctx())) return { started: false, pips: 0, guardHits: [] as number[], stop: -1 };
  const old = E.update;
  let ii = 0;
  E.update = function (c: B) {
    old.call(this, c);
    if (ii === fireAt) deliverHit(c, p, makeHit(this, p, { kind: 'enemyFire', damage: 1, knockback: 0, heavy: false }));
  };
  const li = w.log.length;
  let stop = -1;
  for (ii = 0; ii < 120; ii++) {
    const [down, pressed] = act.at(ii);
    w.step(scriptedInput(down, pressed, [], 0));
    if (stop < 0 && h.thrustCutK === 1) stop = ii - 1;
  }
  const guardHits = w.log.slice(li).filter((e: B) => e.type === 'hit' && e.p.targetId === p.id && e.p.attackerId === h.id && (e.p.damage as number) > 0).map((e: B) => ii - Math.round((w.sim.time - e.time) * 60));
  return { started: true, pips: hp0 - p.hp(), guardHits, stop };
}

describe('the slice in her court', () => {
  it('a stationary player beside her, no fire live: the guard’s cut lands its 2 pips at stop + 5 ticks', () => {
    const r = court('open', 4, -1, ACTS[0]);
    console.log(`[slicecourt] stationary, no fire: pips ${r.pips}, guard hits on ${r.guardHits.join(',')}, stop ${r.stop}`);
    expect(r.pips).toBe(2);
    expect(r.guardHits).toEqual([r.stop + HEAVY_V2.thrust.cut.contactTick]);
  });

  it('THE INVARIANT in her court (336 inputs: two spots, 3.5–7 m, her fire at four ticks, stand / rolls / jumps / walks): slice pips ≤ main pips', () => {
    const rows: { key: string; pips: number }[] = [];
    for (const spot of ['plinth', 'open'] as const)
      for (const d of [3.5, 5, 7])
        for (const fireAt of [30, 34, 38, 42])
          for (const act of ACTS) {
            const r = court(spot, d, fireAt, act);
            rows.push({ key: `${spot}|${d}|${fireAt}|${act.id}`, pips: r.pips });
          }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((globalThis as any).process?.env?.SLICE_DUMP) console.log('COURTROWS ' + JSON.stringify(rows));
    if (!Object.keys(BASE).length) return;
    let worse = 0;
    let fewer = 0;
    for (const r of rows) {
      const b = BASE[r.key];
      expect(b, r.key).toBeDefined();
      if (r.pips > b) worse++;
      if (r.pips < b) fewer++;
    }
    console.log(`[slicecourt] ${rows.length} inputs: slice worse than main ${worse}, fewer ${fewer}`);
    expect(worse).toBe(0);
  }, 1_800_000);
});
