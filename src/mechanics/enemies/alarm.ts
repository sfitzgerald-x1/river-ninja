// What can be wrong with a gate's alarm (EnemySpawn.alarm) in a level, in plain sentences: for the level checks. The rule itself is NinjaActor's.
import type { Level } from '../../core/contract';

export function alarmProblems(level: Pick<Level, 'spawns'>): string[] {
  const out: string[] = [], groups = new Map<number, Set<string>>();
  for (const e of level.spawns.enemies) {
    const key = JSON.stringify(e.alarm?.gates ?? null);
    groups.set(e.groupId, (groups.get(e.groupId) ?? new Set()).add(key));
    if (!e.alarm) continue;
    if (!e.alarm.gates.length) out.push(`enemy ${e.id}: an alarm with no gate never calls him`);
    if ((e.class ?? 'blade') !== 'blade') out.push(`enemy ${e.id}: a gate calls only red ninjas ('blade'), he is '${e.class}'`);
    for (const k of ['ambush', 'guardBox', 'reserve'] as const) if (e[k]) out.push(`enemy ${e.id}: he has an alarm and ${k}; ${k} says where he stays, so the gate does not call him`);
  }
  for (const [id, keys] of groups) if (keys.size > 1) out.push(`group ${id}: every member must carry the same alarm, or only some of them are called`);
  return out;
}
