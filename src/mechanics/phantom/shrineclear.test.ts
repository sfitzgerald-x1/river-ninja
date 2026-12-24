// NO WHITE ASSASSIN ARRIVES WITHIN 3 m OF A RESUME SHRINE (the Mechanics Lead's ruling, from the palace owner's measure: he
// stands 2–6 m from the forecourt's shrine and 28 of 110 arrivals came within 3 m of it, the nearest at 0.9 m).
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, Rng } from '../../core/math';
import { nearShrine, searchAppearPoint, SHRINE_CLEAR, WHITE_ARRIVAL } from './appear';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const C0 = SHRINE_CLEAR.clear;
afterEach(() => {
  SHRINE_CLEAR.clear = C0;
  WHITE_ARRIVAL.inView = false;
});
const SHRINE = at(5, 0, -10);

/** he stands `d` m from the shrine at 8 bearings, 12 s each, two assassins on him: how near the shrine every strike opened. He
 *  looks away from it, so arrivals out of his view fall round it — or AT it when they arrive in view, for the same reason. */
function stand(hunt: boolean, d: number, shrine: { pos: B; shrine?: boolean } | null) {
  const near: number[] = [], frames: string[] = [];
  for (let b = 0; b < 8; b++) {
    const out = (b * Math.PI) / 4, me = at(SHRINE.x + Math.sin(out) * d, 0, SHRINE.z + Math.cos(out) * d), a = WHITE_ARRIVAL.inView ? out + Math.PI : out;
    const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, -12), at(9, 0, -6)] } as B) as B;
    if (shrine) f.level.checkpoints = [{ ...shrine, radius: 4 }];
    if (!hunt) {
      delete f.level.hunts;
      for (const e of f.level.spawns.enemies) {
        delete e.ambush.hunt;
        Object.assign(e.ambush, { radius: 14, at: { ...e.pos } });
      }
    }
    const w = huntWorldReal(f.level, me, a, { activation: true }) as B, p = w.player;
    p.health.hp = p.health.max = 1e6;
    w.sim.events.on('teleport', (e: B) => e.phase === 'appear' && near.push(Math.hypot(e.to.x - SHRINE.x, e.to.z - SHRINE.z)));
    for (let k = 0; k < 12 * 60; k++) {
      const inp = scriptedInput(k < 6 ? ['forward'] : [], [], [], a);
      inp.cameraPos = { x: p.pos.x - Math.sin(a) * 6.3, y: p.pos.y + 2.6, z: p.pos.z - Math.cos(a) * 6.3 };
      if (k > 6) Object.assign(p.pos, { x: me.x, z: me.z }); // (their cuts push him: held on his spot)
      w.step(inp);
      if (k % 20 === 0) frames.push(traceOf(w.hunters));
    }
  }
  return { near, frames };
}

describe('no arrival within 3 m of a resume shrine', () => {
  for (const hunt of [true, false]) for (const inView of [false, true]) {
    it(`${hunt ? 'hunters' : 'road and court ambushers'}, arriving in view ${inView ? 'on' : 'off'}: he stands 2, 4 and 6 m from it — none; without the rule, some`, () => {
      WHITE_ARRIVAL.inView = inView;
      const all: number[] = [], before: number[] = [];
      for (const d of [2, 4, 6]) {
        SHRINE_CLEAR.clear = C0;
        all.push(...stand(hunt, d, { pos: SHRINE, shrine: true }).near);
        SHRINE_CLEAR.clear = 0;
        before.push(...stand(hunt, d, { pos: SHRINE, shrine: true }).near);
      }
      console.log(`[shrine] ${hunt ? 'hunters' : 'ambushers'}, in view ${inView}: ${all.length} arrivals, nearest ${Math.min(...all).toFixed(2)} m, within 3 m ${all.filter((x) => x < 3).length}; without the rule ${before.length}, nearest ${Math.min(...before).toFixed(2)} m, within 3 m ${before.filter((x) => x < 3).length}`);
      expect(all.length).toBeGreaterThan(20);
      expect(all.filter((x) => x < 3)).toEqual([]);
      expect(before.filter((x) => x < 3).length).toBeGreaterThan(0);
    }, 120_000);
  }

  it('no resume shrine (none, a plain checkpoint, or one far off): identical with the rule and without', () => {
    for (const c of [null, { pos: SHRINE }, { pos: at(80, 0, 80), shrine: true }]) {
      SHRINE_CLEAR.clear = C0;
      const on = stand(true, 4, c).frames;
      SHRINE_CLEAR.clear = 0;
      expect(stand(true, 4, c).frames).toEqual(on);
    }
  }, 120_000);

  it('a shrine that names its own quiet: refused in its boxes, and nowhere else, however near the shrine', () => {
    const refused = (dz: number) => {
      const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 40)] } as B) as B;
      f.level.checkpoints = [{ pos: { ...SHRINE }, radius: 4, shrine: true, quiet: [box3(SHRINE.x - 3, -1, SHRINE.z + dz - 3, SHRINE.x + 3, 3, SHRINE.z + dz + 3)] }];
      const w = huntWorldReal(f.level, at(SHRINE.x, 0, SHRINE.z - 5), 0, { activation: true }) as B;
      w.step(scriptedInput());
      const r = searchAppearPoint(w.sim.context(scriptedInput(), FIXED_DT), null, w.player, { ...w.player.pos }, 3, (q) => Math.hypot(q.x - SHRINE.x, q.z - SHRINE.z) < 2.9);
      return r.candidates.some((c) => c.reason === 'shrine');
    };
    expect(refused(0)).toBe(true);
    expect(refused(40)).toBe(false);
    const ctx = { level: { checkpoints: [{ pos: SHRINE, shrine: true, quiet: [box3(8, -1, -14, 14, 3, -6)] }] } } as B;
    expect(nearShrine(ctx, at(13, 0, -10))).toBe(true); // 8 m from the shrine, in its box
    expect(nearShrine(ctx, { ...SHRINE })).toBe(false);
  });

  it('a shrine without boxes: the old answer at 200 random places round it (nearer than 3 m, ± 6 m), its very edge outside', () => {
    const ctx = { level: { checkpoints: [{ pos: SHRINE, shrine: true }, { pos: at(8, 0, -10) }] } } as B;
    const rng = new Rng(19);
    let near = 0;
    for (let i = 0; i < 200; i++) {
      const p = at(SHRINE.x + rng.range(-4, 4), SHRINE.y + rng.range(-8, 8), SHRINE.z + rng.range(-4, 4));
      const old = Math.hypot(p.x - SHRINE.x, p.z - SHRINE.z) < 3 && Math.abs(p.y - SHRINE.y) <= 6;
      if (old) near++;
      expect(nearShrine(ctx, p), `${p.x}, ${p.y}, ${p.z}`).toBe(old);
    }
    expect(near).toBeGreaterThan(20);
    expect(near).toBeLessThan(180);
    expect(nearShrine(ctx, at(SHRINE.x, SHRINE.y, SHRINE.z + 3))).toBe(false);
  });

  it('a roof over the shrine is still the shrine; one 7 m over it is not', () => {
    for (const [y, shut] of [[5, true], [7, false]] as const) {
      const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 40)] } as B) as B;
      f.level.checkpoints = [{ pos: { ...SHRINE, y: -y }, radius: 4, shrine: true }]; // (the ground here is y above the shrine)
      const w = huntWorldReal(f.level, at(SHRINE.x, 0, SHRINE.z - 5), 0, { activation: true }) as B;
      w.step(scriptedInput());
      const r = searchAppearPoint(w.sim.context(scriptedInput(), FIXED_DT), null, w.player, { ...w.player.pos }, 3, (q) => Math.hypot(q.x - SHRINE.x, q.z - SHRINE.z) < 2.9);
      expect(r.candidates.some((c) => c.reason === 'shrine')).toBe(shut);
    }
  });
});
