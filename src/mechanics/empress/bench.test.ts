// Bench honesty (always on), the bench standard: a TELL is noticed once per occurrence from its first frame — decent
// 0.25 ± 0.04 s + 0–3 frames (20 % missed), skilled 0–3 frames — and the reaction never comes before the notice; what
// follows an attack he recognised is ANTICIPATED — decent ± 0.08 s, skilled 0–3 frames late (never on the first frame
// of a cue he caused). Three pinned probes: stepping out of burning ground (a tell), throwing at her levitation (a
// tell), punishing her broken-cast stun (anticipated).
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type Action, type InputState } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { fight, type BotKind } from './bots';

const moves = (i: InputState) => (['forward', 'back', 'left', 'right', 'sprint'] as Action[]).some((a) => i.down[a]);
const DECENT = [0.21 - 1e-9, 0.29 + 3 * dt + 1e-9];
const SKILLED = [0, 3 * dt + 1e-9];

/** Run one short fight; returns when `cue` was started / noticed and the first input satisfying `react` at or after it started. */
function probe(kind: BotKind, seed: number, cue: string, react: (i: InputState) => boolean, setup?: Parameters<typeof fight>[2]) {
  let started = -1;
  let noticed = -1;
  let reacted = -1;
  let reactedBefore = false;
  fight(kind, seed, {
    heavies: false,
    maxTime: 8,
    ...setup,
    onNotice: (c, from, at) => {
      if (c === cue && noticed < 0) {
        started = from;
        noticed = at;
      }
    },
    onInput: (w, i) => {
      const t = w.sim.time;
      if (started >= 0 && reacted < 0 && react(i)) reacted = t;
      setup?.onInput?.(w, i);
      void reactedBefore;
    },
  });
  return { started, noticed, reacted, delay: noticed - started, reactAfterNotice: reacted < 0 || reacted >= noticed - 1e-9 };
}

describe('the fairness bench reacts honestly', () => {
  it('stepping out of burning ground: noticed after the reaction time (decent 0.21–0.29 s, skilled ≤ 3 frames), moves only after that', () => {
    const rows: string[] = [];
    for (const [kind, band] of [['decent', DECENT], ['skilled', SKILLED]] as const) {
      // a patch lit under him on the first step
      let lit = false;
      const r = probe(kind, 3, 'burn', moves, {
        onStep: (w) => {
          if (lit) return;
          lit = true;
          fireField(w.sim.physics).ignite(w.ctx(), { pos: { ...w.player.pos, y: 0 }, radius: 2.5, duration: 6, faction: 'enemy', ownerId: 990, hitKind: 'enemyFire' });
        },
      });
      rows.push(`${kind}: burning from ${r.started.toFixed(3)} s, noticed after ${(r.delay / dt).toFixed(1)} frames, first move ${r.reacted < 0 ? 'none' : `${((r.reacted - r.started) / dt).toFixed(1)} frames`}`);
      expect(r.noticed).toBeGreaterThanOrEqual(0);
      expect(r.delay).toBeGreaterThanOrEqual(band[0]);
      expect(r.delay).toBeLessThanOrEqual(band[1]);
      expect(r.reactAfterNotice).toBe(true);
    }
    console.log(`bench burn: ${rows.join('; ')}`);
  });

  it('throwing at her levitation: noticed after the reaction time; no throw / lock press before the notice', () => {
    const rows: string[] = [];
    for (const [kind, band] of [['decent', DECENT], ['skilled', SKILLED]] as const) {
      const r = probe(kind, 5, 'levitate', (i) => !!i.pressed.throw || !!i.pressed.lock);
      rows.push(`${kind}: rise at ${r.started.toFixed(2)} s, noticed after ${(r.delay / dt).toFixed(1)} frames, first throw / lock ${r.reacted < 0 ? 'none' : `${((r.reacted - r.started) / dt).toFixed(1)} frames`}`);
      expect(r.noticed).toBeGreaterThanOrEqual(0);
      expect(r.delay).toBeGreaterThanOrEqual(band[0]);
      expect(r.delay).toBeLessThanOrEqual(band[1]);
      expect(r.reactAfterNotice).toBe(true);
    }
    console.log(`bench levitate: ${rows.join('; ')}`);
  });

  it('punishing her broken-cast stun (he caused it): anticipated — decent 1 frame … 0.08 s, skilled 1–3 frames; no attack press before it', () => {
    const rows: string[] = [];
    for (const [kind, band] of [['decent', [dt - 1e-9, 0.08 + 1e-9]], ['skilled', [dt - 1e-9, 3 * dt + 1e-9]]] as const) {
      let broke = false;
      const r = probe(kind, 7, 'open:drop', (i) => !!i.pressed.attack || !!i.down.attack, {
        onStep: (w) => {
          if (broke || w.empress.debug().act !== 'charge') return;
          broke = true;
          deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', heavy: true, damage: 5, poiseDamage: 0, knockback: 0 }));
        },
      });
      rows.push(`${kind}: open from ${r.started.toFixed(2)} s, noticed after ${(r.delay / dt).toFixed(1)} frames, first attack ${r.reacted < 0 ? 'none' : `${((r.reacted - r.started) / dt).toFixed(1)} frames`}`);
      expect(broke).toBe(true);
      expect(r.noticed).toBeGreaterThanOrEqual(0);
      expect(r.delay).toBeGreaterThanOrEqual(band[0]);
      expect(r.delay).toBeLessThanOrEqual(band[1]);
      expect(r.reactAfterNotice).toBe(true);
    }
    console.log(`bench punish: ${rows.join('; ')}`);
  });
});
