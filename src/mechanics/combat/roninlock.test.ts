// THE HOLLOW RONIN'S LOCK WINDOW (Sol's round 2 on #436): a visible Ronin whose collision is off (`noBodyContact`) is
// lockable exactly as on main — the lock rule never keys on `noBodyContact`. His reference fight (the boss coder's
// journey probe: decent seed 1) with Q pressed at tick 30 and every 4 s — the press at tick 750 meets him visible with
// his collision off — gives main's trace, byte for byte (MAIN pinned from origin/main a1ff734b with this same file;
// 84cbaf80, which refused him there, diverges). `RONIN_Q_SIX=1` runs
// the six reference fights (decent / skilled × seeds 1–3, 180 s) with Q pressed at tick 30 and every 4 s after.
import { AUTO } from './autoTarget';
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { roninFight } from '../ronin/bots';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

function fight(kind: 'decent' | 'skilled', seed: number, maxTime: number, qEvery: number | null) {
  const fortOf = (l: Level) => {
    const boss = l.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const fort = (l.forts ?? []).find((f) => f.id === boss.fortId)!;
    return { boss, fort, gate: fort.gate ?? fort.entrances[0] };
  };
  let h = 2166136261 >>> 0;
  let n = 0;
  let patched = false;
  let lockAt30: number | null = null;
  const r = roninFight(kind, seed, {
    abilities: true,
    maxTime,
    level: () => buildJourney(1, { arenas: ['A1', 'A2', 'A3', 'A4'] }),
    spawns: (l: Level) => {
      const { boss } = fortOf(l);
      return l.spawns.enemies.filter((e: EnemySpawn) => e === boss || (e.class === 'phantom' && e.groupId === boss.groupId));
    },
    start: (l: Level, rng: Rng): Vec3 => {
      const { gate } = fortOf(l);
      const dx = rng.range(-3, 3) * 0.5;
      const dz = rng.range(-8, -5) + 10;
      const x = (gate.min.x + gate.max.x) / 2 + dx;
      const z = gate.max.z + dz;
      return { x, y: new PhysicsWorld(l).groundHeight(x, z, gate.min.y + 1).y + 0.02, z };
    },
    gates: true,
    onStep: (w: B) => {
      n++;
      if (!patched) {
        // Q pressed by the fight's own input on tick 30 (and every qEvery ticks after, when set)
        patched = true;
        const step0 = w.sim.step.bind(w.sim);
        let k = n;
        w.sim.step = (input: B, dt: number) => {
          k++;
          if (k === 30 || (qEvery !== null && k > 30 && (k - 30) % qEvery === 0)) input = { ...input, pressed: { ...input.pressed, lock: true } };
          const q = !!input.pressed?.lock;
          const out = step0(input, dt);
          if (k === 30) lockAt30 = w.player.combat?.lock?.target?.id ?? null;
          if (q && ENV.RONIN_Q_DIAG) {
            const cand = (w.sim.actors as B[]).filter((a) => a !== w.player).map((a) => `${a.id}{al ${a.alive() ? 1 : 0} pf ${typeof a.presence === 'number' ? a.presence.toFixed(2) : '-'} pv ${(a.view().presence ?? 1).toFixed(2)} ut ${a.untargetableNow?.() ? 1 : 0} nb ${a.noBodyContact ? 1 : 0}}`).join(' ');
            console.log(`QDIAG k ${k} lock → ${w.player.combat?.lock?.target?.id ?? null} | ${cand}`);
          }
          return out;
        };
      }
      for (const a of w.sim.actors as B[]) {
        const s = `${a.id}:${a.pos.x.toFixed(5)},${a.pos.y.toFixed(5)},${a.pos.z.toFixed(5)};`;
        for (let q = 0; q < s.length; q++) h = Math.imul(h ^ s.charCodeAt(q), 16777619) >>> 0;
      }
    },
  } as B);
  return { h: h.toString(16), n, r, lockAt30 };
}

/** origin/main's trace (a1ff734b, this same file) for decent seed 1, 30 s, Q at tick 30 and every 4 s: #9d365087.
 *  (84cbaf80, which refused a bodyless Ronin, gives #d546ba43 — its Q at tick 750 met him with his collision off.) */
const MAIN_Q30 = ENV.RONIN_Q30_MAIN ?? '9d365087';

describe("the Hollow Ronin's lock window (main's lock rule, not noBodyContact)", () => {
  it('decent seed 1, Q at tick 30 and every 4 s for 30 s: his trace equals main\u2019s (the Q at tick 750 meets him with his collision off)', { timeout: 900_000 }, () => {
    AUTO.on = false; // (main's trace: attacks picked as they were then)
    const f = fight('decent', 1, 30, 240);
    AUTO.on = true;
    console.log(`RONINQ30 #${f.h} ticks ${f.n} lock@30 ${f.lockAt30}`);
    expect(f.h).toBe(MAIN_Q30);
  });
  it.runIf(ENV.RONIN_Q30_ALL === '1')('the six, 8 s, Q at tick 30 only', { timeout: 3_600_000 }, () => {
    const out: string[] = [];
    for (const kind of ['decent', 'skilled'] as const) for (const seed of [1, 2, 3]) {
      const f = fight(kind, seed, 8, null);
      out.push(`${kind}${seed} #${f.h} lock@30 ${f.lockAt30}`);
    }
    console.log(`RONINQ30ALL ${out.join(' | ')}`);
  });
  it.runIf(!!ENV.RONIN_Q_DIAG)('diag', { timeout: 3_600_000 }, () => {
    const [kind, seed] = ENV.RONIN_Q_DIAG!.split(':');
    const f = fight(kind as 'decent' | 'skilled', Number(seed), 180, 240);
    console.log(`QDIAG done #${f.h}`);
  });
  it.runIf(ENV.RONIN_Q_SIX === '1')('the six reference fights with Q at tick 30 and every 4 s', { timeout: 3_600_000 }, () => {
    const out: string[] = [];
    for (const kind of ['decent', 'skilled'] as const) for (const seed of [1, 2, 3]) out.push(`#${fight(kind, seed, 180, 240).h}`);
    console.log(`RONINQSIX ${out.join(' ')}`);
  });
});
