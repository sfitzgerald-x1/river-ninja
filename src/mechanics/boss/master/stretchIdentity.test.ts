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

/** decent seeds 1–3, then skilled seeds 1–3: outcome, time, and the translation-aware hash (main c5394bf3;
 *  decent 2 and skilled 1 taken again after #493, the air spin without its lift: with #493 alone taken out all twelve match the old pins). */
const PINNED = [
  'decent 1: died 39.650 #b38810dc',
  'decent 2: won 109.783 #a2ab2f62',
  'decent 3: won 122.733 #adac73ad',
  'skilled 1: won 107.350 #36d8f327',
  'skilled 2: won 110.517 #b341636b',
  'skilled 3: won 116.583 #5168cb9c',
];

/** THE FIGHT THE PLAYER GETS: the same six with the finished journey's `stage1HpMul` (the user: + 10 % health in his first half, set
 *  on his spawn by the palace). Taken on rn/palace-main (decent 3 and skilled 1 again after #493, as above); nothing but that value separates them from `PINNED` (the first row). */
const WITH_HP = [
  'decent 1: died 41.017 #62662c6c',
  'decent 2: died 125.433 #3f154a41',
  'decent 3: died 113.350 #ea4f40a9',
  'skilled 1: won 117.417 #ec1c5827',
  'skilled 2: won 112.050 #ab4fda54',
  'skilled 3: won 114.500 #9224da31',
];

describe.skipIf(env.BOSS_IDENTITY !== '1')('the Shogun under the stretch: his six fights, positions measured from his spawn', () => {
  /** the six fights against the finished journey's Shogun, his spawn a COPY (`hpMul: false`: without its `stage1HpMul`) */
  const six = (hpMul: boolean): string[] => {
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
      const built = L.spawns.enemies.find((e: B) => e.boss === 'shogun');
      expect(built.stage1HpMul).toBe(1.1); // (the palace sets it: without this the first row would pass if it stopped)
      const spawn = structuredClone(built);
      if (!hpMul) delete spawn.stage1HpMul;
      const RL = { level: L, spawn };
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
      console.log(`[stretch] ${hpMul ? 'with' : 'without'} the + 10 %, the Shogun's spawn (${o.x.toFixed(1)}, ${o.y.toFixed(2)}, ${o.z.toFixed(1)})\n` + out.join('\n'));
      return out;
    } finally {
      (Sim.prototype as B).step = orig;
    }
  };
  it('without the + 10 % they equal main’s pinned values (outcome, time, hash), gates live, no nudge', () => {
    expect(six(false)).toEqual(PINNED);
  }, 900_000);
  it('with it (the fight the player gets) they equal their own pins', () => {
    expect(six(true)).toEqual(WITH_HP);
  }, 900_000);
});
