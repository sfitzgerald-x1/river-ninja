// THE HOLLOW RONIN'S LOCK WINDOW (Sol's round 2 on #436): a visible Ronin whose collision is off (`noBodyContact`) is
// lockable. The reference fights below are still available as opt-in diagnostics, not pass/fail movement pins.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { roninFight } from '../ronin/bots';
import { at, engage, roninSpawns, setupReal } from '../ronin/testkit';
import { PHANTOM } from '../shared/tuning';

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

describe("the Hollow Ronin's lock window", () => {
  const vanishingRonin = () => {
    const w = setupReal(roninSpawns(), at(0, 0, -4));
    w.run(0.05);
    engage(w);
    expect(w.ronin.debugStartAttack('step', w.ctx())).toBe(true);
    // Use the first actual visible, bodyless frame; the exact transition tick is not a lock rule.
    for (let i = 0; i < 60 && !w.ronin.noBodyContact && (w.ronin.view().presence ?? 1) >= PHANTOM.hittablePresence; i++) w.step();
    expect(w.ronin.noBodyContact).toBe(true);
    expect(w.ronin.view().presence ?? 1).toBeGreaterThanOrEqual(PHANTOM.hittablePresence);
    return w;
  };
  const pressQ = (w: ReturnType<typeof vanishingRonin>) => {
    expect(w.events('lockOn')).toEqual([]);
    const input = scriptedInput([], ['lock']);
    input.cameraPos = at(0, 1.5, -7);
    w.step(input);
    return w.events('lockOn').map(({ p }) => p.targetId);
  };
  it('Q acquires the real Ronin while he is still visible but has no body collision', () => {
    const w = vanishingRonin();
    expect(pressQ(w)).toEqual([w.ronin.id]);
  });
  it('Q cannot acquire the same Ronin once he is below the visibility threshold', () => {
    const w = vanishingRonin();
    const presence = () => w.ronin.view().presence ?? 1;
    for (let i = 0; i < 60 && presence() >= PHANTOM.hittablePresence; i++) w.step();
    expect(w.ronin.alive()).toBe(true);
    expect(w.ronin.noBodyContact).toBe(true);
    expect(presence()).toBeLessThan(PHANTOM.hittablePresence);
    expect(pressQ(w)).toEqual([]);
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
