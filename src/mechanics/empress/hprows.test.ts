// HER HEALTH SCREEN (the lead's ruling (b)): rows on current main + heavy v2, with TUNE.hp set by HP (default 300).
// HPMODE=full: average + skilled on seeds 1–40 / 41–80 / 81–120, the Berserk rush on 0–39 / 40–79 / 80–119, spam 0–19.
// HPMODE=screen: average on seeds 1–40 only.
import { it } from 'vitest';
import { fight, type FightResult } from './bots';
import { TUNE } from './empress';
const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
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
  const regen = rs.reduce((s, r) => s + r.regenPips, 0) / rs.length;
  return `HP${TUNE.hp} ${tag}: won ${wins.length}/${rs.length} · median win ${med(wins.map((r) => r.t)).toFixed(1)} s · deaths ${JSON.stringify(by)} · regen ${regen.toFixed(2)}`;
}
it.runIf(ENV.MEASURE === '1')('her health rows', { timeout: 14_400_000 }, () => {
  TUNE.hp = Number(ENV.HP ?? 300);
  const full = ENV.HPMODE === 'full' || ENV.HPMODE === 'base';
  for (const kind of full ? (['decent', 'skilled'] as const) : (['decent'] as const))
    for (const [a, b] of full ? [[1, 40], [41, 80], [81, 120]] : [[1, 40]]) {
      const rs: FightResult[] = [];
      for (let s = a; s <= b; s++) rs.push(fight(kind, s, { berserk: true, maxTime: 180 }));
      console.log(line(`${kind} seeds ${a}–${b}`, rs));
    }
  if (ENV.HPMODE !== 'full') return;
  for (const [a, b] of [[0, 39], [40, 79], [80, 119]]) {
    const rs: FightResult[] = [];
    for (let s = a; s <= b; s++) rs.push(fight('decent', s, { berserk: true, rush: true, maxTime: 180 } as never));
    console.log(line(`rush seeds ${a}–${b}`, rs));
  }
  const sp: FightResult[] = [];
  for (let s = 0; s < 20; s++) sp.push(fight('spam', s, { berserk: true, kitOnly: true, maxTime: 180 } as never));
  console.log(line('spam seeds 0–19', sp));
});
