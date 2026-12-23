// "HE HAS JUST APPEARED" (shared/arrival.ts, the lead's rule): after a death, a load or a boss's exit no archer begins a draw at the
// player until he has moved 3 m from the spot or has begun an attack.
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { ARRIVAL_MOVE, justArrived } from '../shared/arrival';
import { ARCHER } from '../shared/tuning';
import { arena, archerSpawn, at } from './testkit';

type W = ReturnType<typeof arena>;
const SPOT = at(0, 0, 18);
const draws = (w: W) => w.events('enemyTelegraph', (p) => p.kind === 'shoot').length;
/** An alert archer 18 m from the player, who appears (again) at SPOT in the way named. */
const WAYS: Record<string, (w: W) => void> = {
  'a death: he comes back (the player’s own respawn)': (w) => w.player.respawn({ ...SPOT }, w.ctx()),
  'a loaded game, or a start (playerSpawn alone)': (w) => w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'start', duration: 0 }),
  'a death as the game plays it, at a shrine or a boss’s exit (respawn, then playerSpawn)': (w) => {
    w.player.respawn({ ...SPOT }, w.ctx());
    w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'respawn', duration: 0.6 });
  },
};
function appeared(way: (w: W) => void): W {
  const w = arena([archerSpawn(10, at(0, 0, 0), 0)], SPOT);
  w.run(0.05);
  way(w);
  w.run(0.7);
  w.alertAll();
  return w;
}

describe('JUST APPEARED: no draw begins at him', () => {
  for (const [name, way] of Object.entries(WAYS))
    it(name, () => {
      const w = appeared(way);
      w.run(8, emptyInput(), () => void w.alertAll());
      expect(draws(w), 'he stands where he appeared for 8 s').toBe(0);
      expect(justArrived(w.ctx())).toBe(true);
      // under way: he walks off, and she shoots as ever
      w.run(4, w.input(['left']), () => void w.alertAll());
      expect(Math.hypot(w.player.pos.x - SPOT.x, w.player.pos.z - SPOT.z)).toBeGreaterThan(ARRIVAL_MOVE);
      expect(draws(w)).toBeGreaterThan(0);
      // coming back to the spot protects him no more
      expect(justArrived(w.ctx())).toBe(false);
      for (const e of w.events('enemyTelegraph', (p) => p.kind === 'shoot')) expect(e.p.duration).toBe(ARCHER.drawTelegraph);
    }, 60_000);

  it('a loaded game: playerSpawn goes out before any enemy’s first step, and still counts (the player listens from the moment he is bound)', () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], SPOT);
    (w.player as { bindEvents?: (e: typeof w.sim.events) => void }).bindEvents!(w.sim.events); // as registry.ts does, right after he is made
    w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'start', duration: 0 });
    w.run(8, emptyInput(), () => void w.alertAll());
    expect(draws(w)).toBe(0);
    w.run(4, w.input(['left']), () => void w.alertAll());
    expect(draws(w)).toBeGreaterThan(0);
  }, 60_000);

  it('an attack of his ends it on the spot, for everyone: a sword stroke in the air, a throw', () => {
    for (const key of ['attack', 'throw'] as const) {
      const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
      expect(justArrived(w.ctx())).toBe(true);
      w.step(w.input([], [key]));
      w.step(w.input([], [], [key]));
      w.run(1);
      expect(justArrived(w.ctx()), key).toBe(false);
      w.run(5, emptyInput(), () => void w.alertAll());
      expect(draws(w), key).toBeGreaterThan(0);
    }
  }, 60_000);

  it('holding Ink Fire ends it too, before the bolt is let go: he cannot stand there and charge under protection', () => {
    const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
    w.player.grantAbility!('fire');
    w.run(0.1);
    w.step(w.input(['ability2'], ['ability2']));
    w.run(0.4, w.input(['ability2']));
    expect((w.player.hud() as { fireCharge?: unknown }).fireCharge, 'he is holding the charge').toBeDefined();
    expect(w.events('abilityUsed', (p) => p.id === 'fire').length, 'nothing let go yet').toBe(0);
    expect(justArrived(w.ctx())).toBe(false);
  }, 60_000);

  it('a stroke of an enemy’s does not end it, nor does he by turning on the spot; an ordinary fight (nobody announced him) never has it', () => {
    const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
    w.sim.events.emit('swipe', { ownerId: 77, pos: at(0, 1, 0), dir: at(0, 0, 1), planeNormal: at(0, 1, 0), radius: 2, arc: 2, comboIndex: 0, air: false });
    expect(justArrived(w.ctx())).toBe(true);
    const plain = arena([archerSpawn(10, at(0, 0, 0), 0)], SPOT);
    plain.run(0.05);
    expect(justArrived(plain.ctx())).toBe(false);
  }, 60_000);
});

describe('JUST APPEARED on the journey (seed 1)', () => {
  it('at every shrine and every mini-boss’s exit an archer could see within 44 m: 20 arrivals each, no draw before he moves', () => {
    const L = buildJourney(1);
    const archers = L.spawns.enemies.filter((e) => e.class === 'archer');
    const rows: string[] = [];
    for (const c of L.checkpoints) {
      if (!c.shrine && c.bossExit === undefined) continue;
      const near = archers.filter((a) => Math.hypot(a.pos.x - c.pos.x, a.pos.y - c.pos.y, a.pos.z - c.pos.z) <= 44);
      if (!near.length) continue;
      const w = arena(near, { ...c.pos }, { level: L });
      w.run(0.05);
      let seen = 0;
      for (let i = 0; i < 20; i++) {
        w.player.respawn({ ...c.pos }, w.ctx());
        w.run(4, emptyInput(), () => {
          w.alertAll();
          if (w.archers.some((a) => (a as unknown as { seen: boolean }).seen)) seen++;
        });
      }
      rows.push(`${c.shrine ? 'shrine' : 'boss exit'} ${c.name ?? c.id} (${c.pos.x.toFixed(0)}, ${c.pos.z.toFixed(0)}): archers ${near.map((a) => a.id).join(', ')}; he was in view on ${seen} of 4800 steps; draws ${draws(w)}`);
      expect(draws(w), rows[rows.length - 1]).toBe(0);
    }
    for (const r of rows) console.log(`[arrival] ${r}`);
    expect(rows.length).toBeGreaterThan(0);
  }, 300_000);
});
