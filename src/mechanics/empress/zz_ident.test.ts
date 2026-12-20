import { it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { fight } from './bots';
import { TUNE } from './empress';
const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
function cut(L: Level): Level {
  const her = L.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
it.runIf(ENV.MEASURE === '1')('identity: her first ten fights per frame, a per-tick hash', { timeout: 7_200_000 }, () => {
  TUNE.hp = 330;
  const frames: [string, Level][] = [['journey', cut(buildJourney(1, { arenas: ['A2'] }))], ['today', cut(buildAscent(1))]];
  for (const [name, L] of frames)
    for (let s = 1; s <= 10; s++) {
      let h = 0x811c9dc5;
      let sensed = 0;
      const mix = (v: number) => {
        const q = Math.round(v * 1e5);
        h = Math.imul(h ^ (q & 0xffff), 16777619) >>> 0;
        h = Math.imul(h ^ (q >>> 16), 16777619) >>> 0;
      };
      const r = fight('decent', s, {
        berserk: true, maxTime: 180, readMeteor: ENV.READ === '1', ...(ENV.WINUSE === '0' ? { useWindow: false } : {}), arena: { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } })) } },
        onStep: (w) => {
          sensed = (w.empress as unknown as { stats: { sensedTicks?: number } }).stats.sensedTicks ?? 0;
          for (const a of [w.empress, ...w.heavies, w.player]) { mix(a.pos.x); mix(a.pos.y); mix(a.pos.z); mix(a.alive() ? (a as { hp(): number }).hp() : -1); }
        },
      });
      console.log(`IDENT ${name} seed ${s}: ${r.won ? 'won' : r.died ? 'died' : 'ran out'} at ${r.t.toFixed(3)} s · hash ${h.toString(16)} · sensed ticks ${sensed}`);
    }
});
