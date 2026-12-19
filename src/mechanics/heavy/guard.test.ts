// HEAVY-GUARD — the view surface (the first step-2 commit, so Characters and VFX can be booked): what his view publishes
// for his front (`guard`: 'deflect' in neutral / 'heavy' in a wind-up or swing / 'light' in his recovery / 'open'
// staggered or dead), the arc's half-angle (`guardArcDeg`), and a broken guard (`guardBroken`).
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { HEAVY_GUARD, type HeavyActor, type HeavyGuardLevel } from './heavy';
import { at, flatLevel, setupReal, spawn } from './testkit';

type GuardView = { guard?: HeavyGuardLevel; guardArcDeg?: number; guardBroken?: boolean };
const gv = (h: HeavyActor) => h.view() as ReturnType<HeavyActor['view']> & GuardView;

describe('HEAVY-GUARD: the view surface', () => {
  it("his front's level follows what he is doing: neutral 'deflect', wind-up / swing 'heavy', recovery 'light', a broken guard 'open' + guardBroken", () => {
    const w = setupReal([spawn(301, at(0, 0, 3), Math.PI)], at(0, 0, 0), flatLevel());
    const h = w.heavies[0];
    w.step();
    expect(gv(h).guard).toBe('deflect');
    expect(gv(h).guardArcDeg).toBe(HEAVY_GUARD.arcDeg);
    expect(gv(h).guardBroken).toBe(false);
    expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
    expect(gv(h).guard).toBe('heavy');
    const seen = new Set<string>();
    for (let i = 0; i < 240 && h.debug().action !== 'none'; i++) {
      w.step();
      seen.add(`${h.debug().action}:${gv(h).guard}`);
    }
    expect(seen.has('active:heavy')).toBe(true);
    expect(seen.has('recover:light')).toBe(true);
    (h as unknown as { poise: number }).poise = 1;
    deliverHit(w.ctx(), h, { ...makeHit(w.player, h, { kind: 'swipe', damage: 0.001, knockback: 0 }), poiseDamage: 999 } as HitInfo);
    expect(h.debug().action).toBe('stagger');
    expect(gv(h).guard).toBe('open');
    expect(gv(h).guardBroken).toBe(true);
  });

  it(`inFront: ± ${HEAVY_GUARD.arcDeg}° of his facing in plan`, () => {
    const w = setupReal([spawn(301, at(0, 0, 0), 0)], at(0, 0, -5), flatLevel());
    const h = w.heavies[0];
    const deg = (a: number) => at(Math.sin((a * Math.PI) / 180) * 3, 0, Math.cos((a * Math.PI) / 180) * 3);
    expect(h.inFront(deg(0))).toBe(true);
    expect(h.inFront(deg(HEAVY_GUARD.arcDeg - 1))).toBe(true);
    expect(h.inFront(deg(-HEAVY_GUARD.arcDeg + 1))).toBe(true);
    expect(h.inFront(deg(HEAVY_GUARD.arcDeg + 1))).toBe(false);
    expect(h.inFront(deg(90))).toBe(false);
    expect(h.inFront(deg(180))).toBe(false);
  });
});
