// ROW (iii) of the no-draw zones (the lead's ruling): round a SHRINE on the real journey (buildJourney seed 1): archer 2008
// (leg 2) by the Hamlet shrine and fort post 115 by the Fort shrine. 20 placements each of the REAL player standing still
// (healed): odd seeds inside the shrine's disc, even seeds outside it but within the archer's range; the archer alerted to
// him; 8 s each. It must shoot a player outside a disc and never one inside.
// MEASURE=1 [ZONES=0 (the rule off)]
import { expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena } from './testkit';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

it.runIf(ENV.MEASURE === '1')('the shrine rows: 2008 at the Hamlet shrine, 115 at the Fort shrine', { timeout: 3_600_000 }, () => {
  const R0 = ARCHER_AI.noDraw.shrineR; // (placement by the rule's disc as built, also with the rule off)
  if (ENV.ZONES === '0') Object.assign(ARCHER_AI.noDraw, { shrineR: -1e9, ambushMargin: -1e9 });
  const L0 = buildJourney(1);
  for (const [id, shrineName] of [[2008, 'Hamlet shrine'], [115, 'Fort shrine']] as const) {
    const sp = L0.spawns.enemies.find((e) => e.id === id)!;
    const shrine = L0.checkpoints.find((c) => c.name === shrineName)!;
    const L: Level = { ...L0, spawns: { ...L0.spawns, enemies: [sp] } };
    const rows = { inside: { n: 0, drawn: 0, arrows: 0, hits: 0, line: 0 }, outside: { n: 0, drawn: 0, arrows: 0, hits: 0, line: 0 } };
    for (let s = 1; s <= 20; s++) {
      const rng = new Rng(s * 131 + id);
      const inside = s % 2 === 1;
      // a ground point: inside → within 0.85 × the disc of the shrine; outside → 1.15–1.6 × the disc from it, and within the
      // archer's range (re-drawn until both hold)
      let P = { x: 0, y: 0, z: 0 };
      for (let k = 0; k < 200; k++) {
        const a = rng.next() * Math.PI * 2;
        const r = inside ? R0 * 0.85 * Math.sqrt(rng.next()) : R0 * (1.15 + 0.45 * rng.next());
        const x = shrine.pos.x + Math.sin(a) * r;
        const z = shrine.pos.z + Math.cos(a) * r;
        P = { x, y: 0, z };
        if (Math.hypot(x - sp.pos.x, z - sp.pos.z) <= ARCHER.maxRange - 3) break;
      }
      const w0 = arena([sp], { ...P }, { level: L });
      P.y = w0.sim.physics.groundHeight(P.x, P.z, shrine.pos.y + 4).y;
      const w = arena([{ ...sp, pos: { ...sp.pos } }], P, { level: L });
      const a = w.archers[0] as unknown as { shot: string };
      w.run(0.05);
      w.alertAll();
      const row = inside ? rows.inside : rows.outside;
      row.n++;
      let drew = false;
      let sawLine = false;
      const heal = () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
      for (let i = 0; i < 8 * 60; i++) {
        w.step();
        heal();
        if (a.shot === 'draw') drew = true;
        const bow = { x: w.archers[0].pos.x, y: w.archers[0].pos.y + 1.5, z: w.archers[0].pos.z };
        if (!sawLine && w.sim.physics.lineOfSight(bow, { x: w.player.pos.x, y: w.player.pos.y + 1.2, z: w.player.pos.z })) sawLine = true;
      }
      if (drew) row.drawn++;
      if (sawLine) row.line++;
      row.arrows += w.releases(id).length;
      row.hits += w.arrowHits().length;
    }
    console.log(`SHRINE ${id} at the ${shrineName} (zones ${ENV.ZONES === '0' ? 'OFF' : 'on'}): inside the disc ${JSON.stringify(rows.inside)} · outside ${JSON.stringify(rows.outside)}`);
    if (ENV.ZONES !== '0') {
      expect(rows.inside.arrows).toBe(0);
      expect(rows.outside.arrows).toBeGreaterThan(0);
    }
  }
});
