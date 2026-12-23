// THE BLIND WHITE's CURE, COUNTED from outside (the Lead's order of 2026-12-22; the boss coder's condition): a court's white that is
// SEARCHING, on its feet and with no strike under way, while he stands in its clear line and is not hidden (cover, thick growth, Phase).
//   holds: the steps on which that is so (the Lead's count)    acts: those with 1.0 s of it within the last 6 s, when the cure would send
//   it away (the boss coder's count; after a fight's first such step the cure would have changed the fight)
// Nothing in the game is touched. PC_BLIND=1: `const b = blindCount(sim, player)` before the fight, `b?.step()` after every step, `b?.print(label)`.
import { FIXED_DT, type Actor } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Sim } from '../../core/sim';
import { CHEST } from '../phantom/appear';
import { PhantomActor } from '../phantom/phantom';
import { clearPath } from '../shared/hitbox';
import { stealthOf } from '../shared/perception';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;

export function blindCount(sim: Sim, p: Actor): { step(): void; print(label: string): void } | null {
  if ((globalThis as B).process?.env?.PC_BLIND !== '1') return null;
  const seen = new Map<number, number[]>(), who = new Map<number, { holds: number; acts: number; first: number; firstHold: number }>();
  let steps = 0, searching = 0;
  return {
    step() {
      steps++;
      const whites = sim.actors.filter((a) => a instanceof PhantomActor && (a as B).ambush?.leash) as B[];
      if (!whites.length) return;
      const ctx = sim.context(emptyInput(), FIXED_DT), t = sim.time;
      for (const h of whites) {
        if (!p.alive() || h.awareness() === 'unaware' || h.seq !== 'none' || !h.nearHome(p.pos)) { seen.set(h.id, []); continue; }
        const l = seen.get(h.id) ?? [];
        if (h.awareness() === 'searching' && h.alive()) {
          searching++;
          if (!stealthOf(p).hidden && clearPath(ctx, { x: p.pos.x, y: p.pos.y + CHEST, z: p.pos.z }, h.bounds())) {
            l.push(t);
            const w = who.get(h.id) ?? { holds: 0, acts: 0, first: -1, firstHold: t };
            w.holds++;
            who.set(h.id, w);
          }
        }
        while (l.length && l[0] < t - 6) l.shift();
        seen.set(h.id, l);
        if (l.length >= 60) { const w = who.get(h.id)!; w.acts++; if (w.first < 0) w.first = t; }
      }
    },
    print(label) {
      const s = (k: 'holds' | 'acts') => [...who.values()].reduce((a, w) => a + w[k], 0);
      // (with the cure in the file: `blindOuts`, the times it sent a white away)
      const has = (sim.actors.filter((a) => a instanceof PhantomActor) as B[]).filter((h) => h.blindOuts !== undefined), outs = has.length ? has.reduce((a, h) => a + h.blindOuts, 0) : null;
      console.log(`PCB ${label} | holds ${s('holds')} acts ${s('acts')} | sent away by the cure ${outs === null ? '-' : outs} | searching ${searching} of ${steps} steps |${[...who].map(([id, w]) => ` #${id} holds ${w.holds} from ${w.firstHold.toFixed(2)} s, acts ${w.acts}${w.first < 0 ? '' : ` from ${w.first.toFixed(2)} s`}`).join(';')}`);
    },
  };
}
