// CROSS-PLATFORM DIVERGENCE PROBE (Mechanics Lead, follow-up to PR #216): review21's key-off fingerprint of the
// decent bot's seed-2 fight differs between darwin-arm64 (c89683d4) and linux-x64 (5d5bd136) while every other pinned
// fight matches. This test finds WHERE and WHY:
//  - per tick it hashes the EXACT state (every actor's position and health as raw float64 bits) and, separately, the
//    stream of every transcendental Math call made during that tick (function, argument bits, result bits);
//  - darwin-arm64 asserts both lists equal the committed reference `xplatform.darwin-arm64.json` (regenerate with
//    XPLAT_WRITE=1 after a change that moves this fight);
//  - any other platform is INFORMATIONAL (never fails): it logs the first tick whose math stream and the first tick whose
//    state differ from the reference, the actors that differ there, and every math call of the first differing math tick
//    (function, argument and result bits) — run those inputs on darwin to name the call that differs.
import { describe, expect, it, vi } from 'vitest';
import { BANDIT_KING } from '../shared/tuning';
import { isBandit } from './bandit';
import { fight } from './bots';
import { isKing, KING_TEST } from './king';
import REFERENCE from './xplatform.darwin-arm64.json';

vi.setConfig({ testTimeout: 60_000 });

const PLATFORM = (() => {
  const pr = (globalThis as unknown as { process?: { platform?: string; arch?: string; version?: string } }).process;
  return { key: `${pr?.platform ?? '?'}-${pr?.arch ?? '?'}`, node: pr?.version ?? '?' };
})();
const H = BANDIT_KING.henchmen as { holdInOpenings: boolean };
const FNS = ['sin', 'cos', 'tan', 'atan2', 'atan', 'asin', 'acos', 'exp', 'log', 'pow', 'hypot', 'cbrt', 'expm1', 'log1p', 'log2', 'log10', 'sinh', 'cosh', 'tanh'] as const;

const dv = new DataView(new ArrayBuffer(8));
const bits = (x: number): string => {
  dv.setFloat64(0, x);
  return dv.getUint32(0).toString(16).padStart(8, '0') + dv.getUint32(4).toString(16).padStart(8, '0');
};
class Fnv {
  h = 2166136261 >>> 0;
  mix(s: string): void {
    for (let i = 0; i < s.length; i++) {
      this.h ^= s.charCodeAt(i);
      this.h = Math.imul(this.h, 16777619) >>> 0;
    }
  }
  hex(): string {
    return this.h.toString(16).padStart(8, '0');
  }
}

interface Trace {
  ticks: string[]; // `${stateHash} ${mathHash}` per tick
  actors: string[][]; // per tick, per actor: `${label} ${x} ${y} ${z} ${hp}` (raw bits) — only kept when asked
  calls: string[]; // every math call of `captureTick`
}
/** The decent bot's seed-2 fight, key off (review21's fingerprint fight), with the per-tick hashes. */
function run(captureTick = -1, keepActors = false): Trace {
  const M = Math as unknown as Record<string, (...a: number[]) => number>;
  const orig = new Map(FNS.map((f) => [f, M[f]]));
  let tick = 0;
  let math = new Fnv();
  const out: Trace = { ticks: [], actors: [], calls: [] };
  for (const f of FNS) {
    const o = orig.get(f)!;
    M[f] = (...a: number[]) => {
      const r = o.apply(Math, a);
      const line = `${f}(${a.map(bits).join(',')})=${bits(r)}`;
      math.mix(line);
      if (tick === captureTick) out.calls.push(line);
      return r;
    };
  }
  H.holdInOpenings = false;
  KING_TEST.legacyCamp = true; // review21's fight: the camp before the open-arena ruling
  try {
    fight('decent', 2, {
      camp: 'ascent',
      maxTime: 60,
      onStep: (w) => {
        const st = new Fnv();
        const rows: string[] = [];
        for (const a of w.sim.actors) {
          const label = isKing(a) ? `K${a.currentState()}` : isBandit(a) ? `B${a.id}` : a === w.player ? 'P' : `A${a.id}`;
          const row = `${label} ${bits(a.pos.x)} ${bits(a.pos.y)} ${bits(a.pos.z)} ${bits(a.hp())}`;
          st.mix(row);
          if (keepActors) rows.push(row);
        }
        out.ticks.push(`${st.hex()} ${math.hex()}`);
        if (keepActors) out.actors.push(rows);
        tick++;
        math = new Fnv();
      },
    });
  } finally {
    H.holdInOpenings = true;
    KING_TEST.legacyCamp = false;
    for (const f of FNS) M[f] = orig.get(f)!;
  }
  return out;
}

describe('cross-platform divergence probe (decent seed 2, key off)', () => {
  it(`per-tick state and transcendental-math hashes against the darwin-arm64 reference (this run: ${PLATFORM.key}, node ${PLATFORM.node})`, async () => {
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
    const t = run();
    if (PLATFORM.key === 'darwin-arm64' && env.XPLAT_WRITE === '1') {
      // node's fs, loaded the way the other render tests do (no node types in this project's tsconfig)
      const fs = (await import('node:' + 'fs/promises')) as { writeFile(p: URL, d: string): Promise<void> };
      await fs.writeFile(new URL('./xplatform.darwin-arm64.json', import.meta.url), JSON.stringify({ node: PLATFORM.node, ticks: t.ticks }) + '\n');
      return;
    }
    const ref = REFERENCE as { node: string; ticks: string[] };
    if (PLATFORM.key === 'darwin-arm64') {
      expect(t.ticks.length).toBe(ref.ticks.length);
      expect(t.ticks).toEqual(ref.ticks);
      return;
    }
    // ---- informational on every other platform: report, never fail
    const firstState = t.ticks.findIndex((x, i) => x.split(' ')[0] !== ref.ticks[i]?.split(' ')[0]);
    const firstMath = t.ticks.findIndex((x, i) => x.split(' ')[1] !== ref.ticks[i]?.split(' ')[1]);
    console.log(`[xplatform] ${PLATFORM.key} node ${PLATFORM.node} (reference: darwin-arm64 node ${ref.node}); ticks ${t.ticks.length} vs ${ref.ticks.length}; first STATE difference at tick ${firstState}; first MATH-stream difference at tick ${firstMath}`);
    if (firstMath >= 0) {
      const c = run(firstMath);
      console.log(`[xplatform] the ${c.calls.length} transcendental calls of tick ${firstMath} (fn(argument bits)=result bits) — run these on darwin-arm64 to find the call whose result differs:`);
      for (const line of c.calls.slice(0, 3000)) console.log(`[xplatform-call] ${line}`);
    }
    if (firstState >= 0) {
      const s = run(-1, true);
      console.log(`[xplatform] actors at tick ${firstState} (label x y z hp, raw bits):`);
      for (const row of s.actors[firstState] ?? []) console.log(`[xplatform-actor] ${row}`);
      if (firstState > 0) for (const row of s.actors[firstState - 1] ?? []) console.log(`[xplatform-actor-prev] ${row}`);
    }
    expect(true).toBe(true);
  });
});
