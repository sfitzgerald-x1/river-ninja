// NO SILENT STRIKE OUT OF HIS SIGHT (the Mechanics Lead, 2026-12-22): a white whose warnings are not drawn (`CharacterView.arrivesInView`)
// begins every strike inside the picture of his camera, by the shared arrivalRank — an arrival and a strike on foot alike, whatever its
// search intended. Any other phantom does not publish the field, and its warnings are drawn.
import { afterEach, describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { arrivalRank, WHITE_ARRIVAL } from './appear';
import { at, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
afterEach(() => void Object.assign(WHITE_ARRIVAL, { inView: false, marks: 0, onScreen: 0, fallbacks: 0, strikes: new Map(), kept: { lost: 0, waited: 0, noSpot: 0, leaves: 0 } }));

type Who = 'hunter' | 'road' | 'court' | 'plain';
interface Strike { t: number; says: boolean; seen: boolean }
/** `yaw`: where his camera looks; `places`: which arrival points it may use (default: all) */
function strikes(who: Who, o: { seconds: number; yaw: (t: number) => number; him?: (t: number) => { x: number; z: number }; lone?: B[]; places?: (q: B, seen: boolean, t: number) => boolean }) {
  WHITE_ARRIVAL.inView = true;
  const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: o.lone ?? [at(-4, 0, 7), at(0, 0, 7.5), at(4, 0, 7)] } as B) as B;
  if (who !== 'hunter') {
    delete f.level.hunts;
    for (const e of f.level.spawns.enemies) {
      delete e.ambush.hunt;
      e.groupId = 14;
      Object.assign(e.ambush, { at: at(0, 0, 0), radius: 14 }, who === 'court' ? { leash: box3(-20, -1, -14, 20, 8, 14) } : {});
      if (who === 'plain') delete e.ambush;
    }
  }
  const him = o.him ?? ((t: number) => ({ x: -Math.sin(t * 0.6) * 4, z: -Math.cos(t * 0.6) * 4 }));
  const w = huntWorldReal(f.level, at(him(0).x, 0, him(0).z), 0, { activation: true }) as B, p = w.player, out: Strike[] = [];
  let inp = scriptedInput() as B, t = 0;
  const seen = (q: B) => arrivalRank(w.sim.context(inp, FIXED_DT), p, q) !== null;
  if (o.places) for (const h of w.hunters) { const own = h.appearFilter.bind(h); h.appearFilter = (...a: B[]) => ((g) => (q: B) => g(q) && o.places!(q, seen(q), t))(own(...a)); }
  w.sim.events.on('enemyTelegraph', (e: B) => {
    const h = w.hunters.find((x: B) => x.id === e.enemyId);
    if (h) out.push({ t, says: h.view().arrivesInView === true, seen: seen(e.pos) });
  });
  for (let k = 0; k < o.seconds * 60; k++) {
    t = k / 60;
    const a = o.yaw(t);
    Object.assign(p.pos, him(t));
    p.health.hp = p.health.max = 1e6;
    inp = scriptedInput([], [], [], a);
    inp.cameraPos = { x: p.pos.x - Math.sin(a) * 6.3, y: p.pos.y + 2.6, z: p.pos.z - Math.cos(a) * 6.3 };
    inp.aimDir = { x: Math.sin(a) * 0.99, y: -0.15, z: Math.cos(a) * 0.99 };
    w.step(inp);
  }
  const silent = out.filter((s) => s.says && !s.seen).length;
  return { out, silent, w };
}
const say = (name: string, r: { out: Strike[]; silent: number }) => console.log(`[silent] ${name}: ${r.out.length} strikes, ${r.out.filter((s) => s.says).length} of a white that is not warned of, ${r.silent} of those out of his picture; out of it in all ${r.out.filter((s) => !s.seen).length}`);

describe('no silent strike out of his sight', () => {
  for (const who of ['hunter', 'road', 'court', 'plain'] as Who[])
    it(`${who}: in a fight, his camera turning: every strike is warned of, or opens in his picture`, () => {
      const r = strikes(who, { seconds: 60, yaw: (t) => -t * 0.9 });
      say(who, r);
      expect(r.out.length).toBeGreaterThan(3);
      expect(r.silent).toBe(0);
      expect(r.out.every((s) => s.says === (who === 'hunter' || who === 'road'))).toBe(true);
      // (the fault: a drawing that silences every phantom would leave these unwarned)
      if (who === 'court' || who === 'plain') expect(r.out.filter((s) => !s.seen).length).toBeGreaterThan(0);
    }, 300_000);

  for (const who of ['hunter', 'road'] as Who[])
    it(`${who}: no place in his picture for 25 s: it does not strike; then one is free: it does, in the picture`, () => {
      const r = strikes(who, { seconds: 50, yaw: () => 0, him: () => ({ x: 0, z: -4 }), places: (_q, seen, t) => t > 25 || !seen });
      say(`${who}, nothing in view for 25 s`, r);
      expect(r.silent).toBe(0);
      expect(r.out.filter((s) => s.t < 25).every((s) => s.seen)).toBe(true);
      expect(r.out.filter((s) => s.t > 25).length).toBeGreaterThan(0);
    }, 300_000);

  it('on foot, no arrival anywhere: with it behind his camera no strike begins; he turns to it: it strikes', () => {
    const r = strikes('road', { seconds: 40, lone: [at(0, 0, 3)], yaw: (t) => (t < 20 ? Math.PI : 0), him: () => ({ x: 0, z: -4 }), places: () => false });
    say('on foot', r);
    expect(r.silent).toBe(0);
    expect(r.out.filter((s) => s.t < 20).length).toBe(0);
    expect(r.out.filter((s) => s.t > 20).length).toBeGreaterThan(0);
  }, 300_000);
});
