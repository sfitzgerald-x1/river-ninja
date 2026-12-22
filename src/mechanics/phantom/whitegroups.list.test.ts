// A LIST, not a test (never merged): every enemy group of the built journey that has a phantom in it, and whether it is a white with a
// court, a road's white, a hunter or an ordinary one. Read its [wh] lines.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
it('whites outside the palace', () => {
  const L = buildJourney(1) as any, by = new Map<number, any[]>();
  for (const e of L.spawns.enemies) if (e.class === 'phantom') by.set(e.groupId, [...(by.get(e.groupId) ?? []), e]);
  for (const [g, es] of [...by].sort((a, b) => a[0] - b[0])) {
    const all = L.spawns.enemies.filter((e: any) => e.groupId === g), a = es[0].ambush;
    console.log(`[wh] group ${g}: ${es.length} phantoms of ${all.length} (${all.map((e: any) => e.boss ?? e.class ?? 'blade').join(' ')}), ${!a ? 'ORDINARY' : a.hunt !== undefined ? 'hunter' : a.leash ? 'court' : 'ROAD WHITE'}${a?.pursue ? ' pursues' : ''} at ${es.map((e) => `${e.pos.x.toFixed(0)},${e.pos.z.toFixed(0)}`).join(' ')}`);
  }
  console.log(`[wh] ${by.size} groups in all`);
  expect(by.size).toBeGreaterThan(0);
}, 300000);
