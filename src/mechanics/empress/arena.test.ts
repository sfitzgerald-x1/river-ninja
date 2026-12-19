// HER REAL ARENA (the lead's measurement): the same bots and kit, in the lantern court of `buildAscent(1)` — her real
// spawn, her two guards at the level's posts, the real gate and wards (the game's gate controller), the lantern dais,
// the plinths and the channel — against the bench court (`empressCourt`) on the SAME seeds. MEASURE=1 only; an always-on
// smoke checks the fixture: her and her guards come from the level's spawns by their actual ids, and the bot reads them.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent } from '../../world/ascent/build';
import { fight, type FightOptions, type FightResult } from './bots';
import { TUNE } from './empress';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

let cached: Level | null = null;
/** buildAscent(1) with its enemy spawns cut to her fort's group (her and her two guards); everything else as built. */
export function lanternCourtLevel(): Level {
  if (!cached) {
    const L = buildAscent(1);
    const her = L.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
    cached = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((s) => s.groupId === her.groupId) } };
  }
  return { ...cached, spawns: { ...cached.spawns, enemies: cached.spawns.enemies.map((s) => ({ ...s, pos: { ...s.pos } })) } };
}

const cause = (k: string): string => {
  if (!k) return '?';
  if (k.startsWith('heavy/')) return 'guard ' + (k.slice(6) === 'enemySlash' ? 'cleave' : k.slice(6));
  const a = k.slice(8);
  return 'her ' + (a === 'bolt' ? 'fan' : a === 'enemySlash' ? 'two-cut' : a === 'burn' ? 'ground' : a);
};
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
function line(tag: string, rs: FightResult[]): string {
  const wins = rs.filter((r) => r.won);
  const by: Record<string, number> = {};
  for (const r of rs.filter((r) => r.died)) by[cause(r.killedBy)] = (by[cause(r.killedBy)] ?? 0) + 1;
  const mean = (f: (r: FightResult) => number) => (rs.reduce((s, r) => s + f(r), 0) / rs.length).toFixed(2);
  return `${tag}: won ${wins.length}/${rs.length} · median win ${med(wins.map((r) => r.t)).toFixed(1)} s · deaths ${JSON.stringify(by)} · regen ${mean((r) => r.regenPips)} · berserks ${mean((r) => r.berserks)} · breaks ${mean((r) => r.breaks)} · casts ${mean((r) => r.casts)} · hops/min ${mean((r) => r.hopsPerMin)}`;
}

describe('the Empress in her REAL arena (the lantern court of the ascent)', () => {
  // (an explicit timeout: it builds the whole ascent and runs a 30 s fight — 10–17 s locally, past the default 30 s on a
  // slow CI shard twice; 120 s gives a slow runner headroom. What it asserts is unchanged.)
  it('fixture: her and her two guards are the level\'s own spawns (actual ids), the bot starts inside the gate and fights', { timeout: 120_000 }, () => {
    const L = lanternCourtLevel();
    const ids = L.spawns.enemies.map((s) => `${s.id}:${s.kind}/${s.class ?? s.boss}`);
    expect(L.spawns.enemies.length, ids.join(' ')).toBe(3);
    const r = fight('decent', 1, { arena: L, berserk: true, maxTime: 30 });
    console.log(`[arena smoke] ${ids.join(' ')} · ${JSON.stringify({ t: r.t, won: r.won, died: r.died, casts: r.casts, berserks: r.berserks, shurikens: r.shurikensThrown, hits: r.shurikenHitsOnHer, herHp: r.empressHp, pips: r.pipsLost })}`);
    expect(r.casts, 'she casts at him in her real court').toBeGreaterThan(0);
    expect(r.berserks, 'the bot reads its kit in the real court').toBeGreaterThan(0);
  });
  it.runIf(ENV.MEASURE === '1')('rows: real arena against the bench court, seeds 1–40', { timeout: 14_400_000 }, () => {
    if (ENV.HP) TUNE.hp = Number(ENV.HP); // (her health under test: 330 is the READY pick)
    const kinds = (ENV.KINDS ?? 'decent,skilled').split(',') as ('decent' | 'skilled')[];
    const where = (ENV.WHERE ?? 'arena,bench').split(',');
    for (const kind of kinds)
      for (const w of where) {
        const rs: FightResult[] = [];
        for (let s = 1; s <= 40; s++) {
          const o: FightOptions = { berserk: true, maxTime: 180 };
          if (w === 'arena') o.arena = lanternCourtLevel();
          rs.push(fight(kind, s, o));
        }
        console.log(line(`ARENA hp ${TUNE.hp} ${w} ${kind} seeds 1–40`, rs));
      }
  });
});
