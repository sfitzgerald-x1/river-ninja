// B-RESUME.2 for the Hollow Ronin and his phantoms:
//  A2 — a LIVING leash-out changes nothing against main: a damaged phantom keeps its damage (only the player's DEATH
//       re-seats phantoms at full health).
//  B3 — a phantom's queued SHOUT raised just before the player died engages nothing during the death beat (the Ronin stays
//       disengaged, his gate open).
//  C  — `retire(ctx)` on the engaged Ronin and his phantoms mid-sequence: `bossDisengaged` (the gate OPENS), every claim,
//       squad membership and bus handler of theirs released; once the game removes them, 0 damage in the next 10 s.
//       A dead phantom / a beaten Ronin holds no handler (death path); `retire` on them emits nothing.
import { describe, expect, it } from 'vitest';
import type { Actor, Fort, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { at, graveyard, RONIN_ID, roninSpawns, setupReal } from './testkit';

const FAR = at(0, 0, -170);
const FORT = 3;
function arena(): Level {
  const level = graveyard();
  level.bounds = box3(-200, -10, -200, 200, 40, 200);
  level.terrain = terrainFromFn(-200, -200, 2, 201, 201, () => 0);
  const fort: Fort = { id: FORT, name: 'Sunken shrine', bounds: box3(-17, 0, -17, 17, 6, 17), courtyard: box3(-16, 0, -16, 16, 6, 16), entrances: [], bossSpawnId: RONIN_ID, gate: box3(-2, 0, -17.5, 2, 3, -16) };
  level.forts = [fort];
  return level;
}
const handlers = (sim: { events: unknown }): number => {
  const b = sim.events as { handlers: Map<unknown, Set<unknown>>; anyHandlers: Set<unknown> };
  let n = b.anyHandlers.size;
  for (const s of b.handlers.values()) n += s.size;
  return n;
};
type SquadPeek = { melee: Set<number>; throwers: Set<number>; climbers: Set<number>; ringers: Set<number>; slashAt?: Map<number, number>; members: Map<number, unknown> };
const holds = (sq: SquadPeek, id: number) => sq.melee.has(id) || sq.throwers.has(id) || sq.climbers.has(id) || sq.ringers.has(id) || !!sq.slashAt?.has(id);

function rig(playerAt = at(0, 0, -8)) {
  const w = setupReal(roninSpawns(3), playerAt, arena());
  const gates = new GateController(w.sim);
  const actors = [w.ronin, ...w.phantoms] as unknown as Actor[];
  // the handlers they register themselves (their first update)
  const n0 = handlers(w.sim);
  for (const a of actors) a.update(w.ctx());
  const own = handlers(w.sim) - n0;
  const run = (s: number) => {
    for (let k = 0; k < Math.round(s / FIXED_DT); k++) {
      w.step();
      gates.step();
    }
  };
  const count = (type: string, after = -1) => w.log.filter((e) => (e.type as string) === type && e.time >= after - 1e-9).length;
  const teleport = (p: { x: number; y: number; z: number }) => (w.player as unknown as { teleport(p: unknown, c: unknown): void }).teleport(p, w.ctx());
  return { w, gates, actors, own, run, count, teleport };
}
const killPlayer = (r: ReturnType<typeof rig>) => {
  const pl = r.w.player as unknown as { health: { hp: number }; die(c: unknown): void };
  pl.health.hp = 0;
  pl.die(r.w.ctx());
};
const engageAll = (r: ReturnType<typeof rig>) => {
  r.w.ronin.notice(r.w.ctx(), { ...r.w.player.pos }, 'boss');
  for (const ph of r.w.phantoms) ph.notice(r.w.ctx(), { ...r.w.player.pos }, 'group');
};

describe('B-RESUME.2: the Ronin and his phantoms', () => {
  it('A2: a LIVING leash-out heals nothing — a hurt phantom keeps its damage', () => {
    const r = rig();
    const { w } = r;
    engageAll(r);
    r.run(3);
    const ph = w.phantoms[0];
    deliverHit(w.ctx(), ph, makeHit(w.player, ph, { kind: 'drop', damage: 8, poiseDamage: 0, knockback: 0 }));
    const hurt = ph.hp();
    expect(hurt).toBeLessThan((ph as unknown as { health: { max: number } }).health.max);
    // the living player leaves his court for good
    r.teleport(FAR);
    const left = w.sim.time;
    r.run(20);
    console.log(`[A2] living leash-out: Ronin disengaged ${r.count('bossDisengaged', left)} · the hurt phantom ${hurt} → ${ph.hp()}`);
    expect(r.count('bossDisengaged', left)).toBe(1);
    expect(ph.hp()).toBe(hurt);
  });

  it('B3: a phantom shout queued just before the death engages nothing during the death beat', () => {
    const r = rig(FAR); // unseen: every phantom unaware
    const { w } = r;
    r.run(0.5);
    expect(w.phantoms[0].debug().awareness).toBe('unaware');
    // a phantom is ALERTED (its shout to the group is queued), then he dies before it goes off
    w.phantoms[0].notice(w.ctx(), at(0, 0, -6), 'hit');
    expect((w.phantoms[0] as unknown as { shoutIn: number | null }).shoutIn).not.toBeNull();
    killPlayer(r);
    const died = w.sim.time;
    r.run(3); // the death beat
    console.log(`[B3] during the death beat: bossEngaged ${r.count('bossEngaged', died)} gate closed ${r.gates.isClosed(FORT)}`);
    expect(r.count('bossEngaged')).toBe(0);
    expect(r.gates.isClosed(FORT)).toBe(false);
  });

  it('C: retire mid-sequence — bossDisengaged opens the gate, every claim / membership / handler released, 0 damage in the next 10 s', () => {
    const r = rig();
    const { w } = r;
    expect(r.own).toBeGreaterThan(0);
    engageAll(r);
    r.run(2);
    // a phantom mid-sequence (vanishing / reappearing)
    for (let k = 0; k < 600 && !w.phantoms.some((p) => p.debug().seq !== 'none'); k++) {
      w.step();
      r.gates.step();
    }
    const seqs = w.phantoms.map((p) => p.debug().seq);
    expect(r.gates.isClosed(FORT)).toBe(true);
    const sq = squadFor(w.sim.physics, roninSpawns(3)[0].groupId) as unknown as SquadPeek;
    const before = handlers(w.sim);
    const t0 = w.sim.time;
    for (const a of r.actors) (a as unknown as { retire(c: unknown): void }).retire(w.ctx());
    w.sim.actors = w.sim.actors.filter((a) => !r.actors.includes(a)); // the game removes the group
    expect(before - handlers(w.sim)).toBe(r.own);
    expect(r.count('bossDisengaged', t0)).toBe(1);
    expect(r.actors.some((a) => holds(sq, a.id) || sq.members.has(a.id))).toBe(false);
    w.step();
    r.gates.step();
    expect(r.gates.isClosed(FORT)).toBe(false);
    r.run(10);
    console.log(`[C] Ronin group retired (phantom seqs ${seqs.join(',')}): damage after ${w.log.filter((e) => e.type === 'playerDamaged' && e.time > t0).length}`);
    expect(w.log.filter((e) => e.type === 'playerDamaged' && e.time > t0).length).toBe(0);
  });

  it('a dead phantom and a beaten Ronin hold no handler (their death paths); retire on them emits nothing', () => {
    const r = rig();
    const { w } = r;
    engageAll(r);
    r.run(1);
    const before = handlers(w.sim);
    // each through its OWN death path (a phantom's alive() is false while it is bodyless, so hits alone cannot be relied on;
    // a poised Ronin evades)
    for (const a of r.actors) {
      const x = a as unknown as { health: { damage(n: number): unknown }; die(c: unknown, silent?: boolean): void; dead?: boolean };
      if (a === (w.ronin as unknown as Actor) ? a.alive() : !x.dead) {
        x.health.damage(1e6);
        x.die(w.ctx(), false);
      }
    }
    expect(w.ronin.alive()).toBe(false);
    expect(w.phantoms.every((p) => (p as unknown as { dead: boolean }).dead)).toBe(true);
    r.run(0.5);
    expect(before - handlers(w.sim)).toBe(r.own);
    const n = w.log.length;
    for (const a of r.actors) (a as unknown as { retire(c: unknown): void }).retire(w.ctx());
    expect(w.log.length).toBe(n);
  });
});
