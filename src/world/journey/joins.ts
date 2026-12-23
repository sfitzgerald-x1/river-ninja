// WHO JOINS LATE (`EnemySpawn.joinsWhenFallen`): a fault in the lists leaves her waiting for ever, and the gate she keeps shut with her.
import type { Level } from '../../core/contract';

/** One line per fault, naming the spawn; empty = every list can come true. */
export function joinsProblems(level: Level): string[] {
  const out: string[] = [];
  const byId = new Map(level.spawns.enemies.map((e) => [e.id, e]));
  for (const e of level.spawns.enemies) {
    if (!e.joinsWhenFallen) continue;
    const bad = (why: string) => out.push(`joins: enemy #${e.id}: ${why}`);
    if (!e.joinsWhenFallen.length) bad('joinsWhenFallen is empty: nobody whose fall brings her in');
    e.joinsWhenFallen.forEach((ids, i) => {
      if (!ids.length) bad(`joinsWhenFallen[${i}] is empty`);
      for (const id of ids) {
        const other = byId.get(id);
        if (id === e.id) bad(`joinsWhenFallen[${i}] waits for her own fall`);
        else if (!other) bad(`joinsWhenFallen[${i}] names #${id}, who is not on this level`);
        // (her gate counts her group: it would count other fighters than she does)
        else if (other.groupId !== e.groupId) bad(`joinsWhenFallen[${i}] names #${id} of group ${other.groupId}, outside her own group ${e.groupId}`);
      }
    });
  }
  return out;
}
