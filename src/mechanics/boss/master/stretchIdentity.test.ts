// THE SHOGUN UNDER THE STRETCH (the captain's ruling on `rn/terrain-stretch`: TRANSLATION-AWARE hashes, not a re-pin).
// The stretch moves his court, hall and fortress + 100 m north rigidly (old z > 722); the fight is the same fight. So his
// reference fights are hashed with every position measured FROM HIS OWN SPAWN (the fort's origin): the same numbers on
// main and on the stretched level. Pinned below are main's (c5394bf3) values; the stretch (b33ab4f9) gives them
// byte-identically, with the same outcomes and times. Long form only (six fights): BOSS_IDENTITY=1.
//   BOSS_IDENTITY=1 npx vitest run src/mechanics/boss/master/stretchIdentity.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import { GateController } from '../../../core/gates';
import { Sim } from '../../../core/sim';
import { buildJourney } from '../../../world/ascent/journey';
import { masterFight } from './bots';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;

/** decent seeds 1–3, then skilled seeds 1–3: outcome, time, and the translation-aware hash (main c5394bf3). */
const PINNED = [
  'decent 1: died 39.650 #b38810dc',
  'decent 2: won 113.217 #82f0c064',
  'decent 3: won 122.733 #adac73ad',
  'skilled 1: won 122.333 #e25a169a',
  'skilled 2: won 110.517 #b341636b',
  'skilled 3: won 116.583 #5168cb9c',
];

describe.skipIf(env.BOSS_IDENTITY !== '1')('the Shogun under the stretch: his six fights, positions measured from his spawn', () => {
  it('equal main’s pinned values (outcome, time, hash), gates live, no nudge', () => {
    // the real gate controller on every Sim these fights build (as the game runs it), counting gate nudges
    let nudges = 0;
    const gcs = new WeakMap<object, GateController>();
    const orig = Sim.prototype.step;
    (Sim.prototype as B).step = function (this: B, i: B, dt: B) {
      if (!gcs.has(this)) {
        gcs.set(this, new GateController(this, { swing: true }));
        this.events.on('gateNudge' as B, () => nudges++);
      }
      const r = orig.call(this, i, dt);
      gcs.get(this)!.step();
      return r;
    };
    try {
      const L = buildJourney(1, { arenas: ['A4'] }) as B;
      const RL = { level: L, spawn: L.spawns.enemies.find((e: B) => e.boss === 'shogun') };
      const o = RL.spawn.pos;
      const out: string[] = [];
      for (const kind of ['decent', 'skilled'] as const)
        for (const seed of [1, 2, 3]) {
          let h = 2166136261 >>> 0;
          nudges = 0;
          const f: B = masterFight(kind, seed, {
            realLevel: RL,
            abilities: { berserk: true, fire: true, phase: true },
            onStep: (m: B, p: B) => {
              const s = `${(m.pos.x - o.x).toFixed(5)},${(m.pos.y - o.y).toFixed(5)},${(m.pos.z - o.z).toFixed(5)},${(p.pos.x - o.x).toFixed(5)},${(p.pos.y - o.y).toFixed(5)},${(p.pos.z - o.z).toFixed(5)},${p.hp()},${m.hp()};`;
              for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0;
            },
          } as B);
          out.push(`${kind} ${seed}: ${f.won ? 'won' : f.died ? 'died' : 'timeout'} ${(f.t ?? f.time ?? 0).toFixed(3)} #${h.toString(16)}`);
          expect(nudges).toBe(0);
        }
      console.log(`[stretch] the Shogun's spawn (${o.x.toFixed(1)}, ${o.y.toFixed(2)}, ${o.z.toFixed(1)})\n` + out.join('\n'));
      expect(out).toEqual(PINNED);
    } finally {
      (Sim.prototype as B).step = orig;
    }
  }, 900_000);
});
