// HOW MANY ENEMIES STAND ON THE WAY TO EACH BOSS (the Mechanics Lead for the captain, 2026-12-23 14:56: the hearts for kills), for a test runner, never merged.
import { expect, it } from 'vitest';
import { buildJourney } from '../../../world/ascent/journey';
import { chainArc, chainOf } from '../../../world/shrines';
import { chainOfLevel } from '../../../world/ascent/closure';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
it.runIf((env.PATHS ?? '').includes('census') || env.ROWS === '1')('enemies on the way to each boss', () => {
  const L = buildJourney(1), ch = chainOf(chainOfLevel(L) as { x: number; y: number; z: number }[]);
  const say = (m: string) => console.log(`[census] ${m}`);
  const doors = (L.forts ?? []).map((f) => {
    const g = f.gate ?? f.courtyard, at = { x: (g.min.x + g.max.x) / 2, z: (g.min.z + g.max.z) / 2 }, boss = L.spawns.enemies.find((e) => e.id === f.bossSpawnId);
    return { id: f.id, name: f.name, boss: (boss as { boss?: string } | undefined)?.boss ?? boss?.kind ?? '?', bossId: f.bossSpawnId, s: chainArc(ch, at.x, at.z).s, yard: f.courtyard };
  }).sort((a, b) => a.s - b.s);
  const all = L.spawns.enemies.map((e) => {
    const a = chainArc(ch, e.pos.x, e.pos.z), fort = doors.find((d) => e.pos.x > d.yard.min.x && e.pos.x < d.yard.max.x && e.pos.z > d.yard.min.z && e.pos.z < d.yard.max.z);
    return { id: e.id, cls: e.class ?? e.kind, group: e.groupId ?? -1, leg: e.leg ?? '-', s: a.s, d: a.d, fort: fort?.id ?? null, boss: doors.some((q) => q.bossId === e.id) };
  }).sort((a, b) => a.s - b.s);
  say(`${all.length} enemies on seed 1, main ${env.ST_BASE ?? '5f4314be'}; the road ${ch[ch.length - 1]!.s.toFixed(0)} m; spawn ids only, nobody who appears later`);
  let from = 0;
  for (const d of doors) {
    const way = all.filter((e) => e.s < d.s && !e.boss && e.fort !== d.id), here = way.filter((e) => e.s >= from), near = (q: typeof way) => q.filter((e) => e.d <= 26).length;
    say(`BOSS ${d.boss} (fort ${d.id}, ${d.name}), door at ${d.s.toFixed(0)} m: on the way to it in all ${way.length} enemies, ${near(way)} within 26 m of the road | since the last boss ${here.length}, ${near(here)} within 26 m | in his court beside him ${all.filter((e) => e.fort === d.id && !e.boss).length}`);
    from = d.s;
  }
  const groups = [...new Set(all.map((e) => e.group))];
  for (const g of groups) {
    const q = all.filter((e) => e.group === g);
    say(`group ${g}: ${q.length} (${q.map((e) => `${e.id} ${e.cls}`).join(', ')}) at ${q[0]!.s.toFixed(0)} to ${q[q.length - 1]!.s.toFixed(0)} m of the road, ${Math.min(...q.map((e) => e.d)).toFixed(0)} m beside it, leg ${q[0]!.leg}${q[0]!.fort === null ? '' : `, in fort ${q[0]!.fort}`}`);
  }
  expect(all.length).toBeGreaterThan(0);
}, 600_000);
