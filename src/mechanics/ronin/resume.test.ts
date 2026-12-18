// B-RESUME for the Hollow Ronin and his three phantoms: the player dies and resumes 150 m away (`respawn(pos, ctx)` →
// `playerRespawn`). He resets (FULL health, gate OPEN, no latch / lost state); his phantoms drop aggro, release their
// tokens and are RE-SEATED at their posts at full health, unaware; a beaten Ronin stays beaten; the next approach is a
// normal fight (engage, the gate shuts).
import { describe, expect, it } from 'vitest';
import type { Fort, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { box3, distXZ } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { deliverHit, makeHit } from '../shared/damage';
import { RONIN } from '../shared/tuning';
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
function rig() {
  const w = setupReal(roninSpawns(3), at(0, 0, -8), arena());
  const gates = new GateController(w.sim);
  const posts = w.phantoms.map((p) => ({ ...p.pos }));
  const run = (s: number) => {
    for (let k = 0; k < Math.round(s / FIXED_DT); k++) {
      w.step();
      gates.step();
    }
  };
  const count = (type: string, after = -1) => w.log.filter((e) => (e.type as string) === type && e.time >= after - 1e-9).length;
  return { w, gates, posts, run, count };
}
// the lethal path (health to 0, then the player's own death: playerDied) — independent of any mercy window
const killPlayer = (r: ReturnType<typeof rig>) => {
  const pl = r.w.player as unknown as { health: { hp: number }; die(c: unknown): void };
  pl.health.hp = 0;
  pl.die(r.w.ctx());
  expect(r.w.player.alive()).toBe(false);
};
const engageAll = (r: ReturnType<typeof rig>) => {
  r.w.ronin.notice(r.w.ctx(), { ...r.w.player.pos }, 'boss');
  for (const ph of r.w.phantoms) ph.notice(r.w.ctx(), { ...r.w.player.pos }, 'group');
};

describe('B-RESUME: the Hollow Ronin and his phantoms when the player dies and resumes 150 m away', () => {
  it('he resets (full health, gate open); his phantoms drop aggro and are re-seated at full health; the next approach is a normal fight', () => {
    const r = rig();
    const { w } = r;
    engageAll(r);
    r.run(3);
    expect(r.count('bossEngaged')).toBe(1);
    expect(r.gates.isClosed(FORT)).toBe(true);
    // the fight has cost him and them: his health, a hurt phantom, a dead phantom
    (w.ronin as unknown as { health: { hp: number } }).health.hp = RONIN.hp * 0.5;
    const hurtPh = w.phantoms[0];
    deliverHit(w.ctx(), hurtPh, makeHit(w.player, hurtPh, { kind: 'drop', damage: 10, poiseDamage: 0, knockback: 0 }));
    const deadPh = w.phantoms[2];
    for (let k = 0; k < 20 && deadPh.alive(); k++) deliverHit(w.ctx(), deadPh, makeHit(w.player, deadPh, { kind: 'drop', damage: 50, poiseDamage: 0, knockback: 0 }));
    r.run(0.5);
    const died = w.sim.time;
    killPlayer(r);
    r.run(1); // the death beat (before the player's own auto-respawn)
    w.player.respawn(FAR, w.ctx());
    const resumed = w.sim.time;
    r.run(8);
    const phState = w.phantoms.map((p, k) => `${p.id} alive ${p.alive()} hp ${p.hp().toFixed(0)} aware ${p.debug().awareness} seq ${p.debug().seq} from post ${distXZ(p.pos, r.posts[k]).toFixed(1)}`);
    console.log(`[resume] ronin: hp ${w.ronin.hp()} engaged ${w.ronin.bossInfo().engaged} state ${w.ronin.debug().state} gate closed ${r.gates.isClosed(FORT)} disengaged ${r.count('bossDisengaged', died)} hits after resume ${w.log.filter((e) => e.type === 'playerDamaged' && e.time > resumed).length} · ${phState.join(' · ')}`);
    expect(r.count('bossDisengaged', died)).toBe(1);
    expect(w.ronin.hp()).toBe(RONIN.hp);
    expect(w.ronin.bossInfo().engaged).toBe(false);
    expect(r.gates.isClosed(FORT)).toBe(false);
    expect(w.log.filter((e) => e.type === 'playerDamaged' && e.time > resumed).length).toBe(0);
    for (const [k, p] of w.phantoms.entries()) {
      if (!p.alive()) continue;
      expect(p.debug().awareness, `phantom ${p.id}`).toBe('unaware');
      expect(p.hp(), `phantom ${p.id}`).toBe(p.maxHp());
      expect(distXZ(p.pos, r.posts[k]), `phantom ${p.id}`).toBeLessThan(1.5);
    }
    // the next approach: a normal fight
    const eng = r.count('bossEngaged');
    w.player.teleport(at(0, 0, -8), w.ctx());
    for (let k = 0; k < 900 && r.count('bossEngaged') === eng; k++) r.run(FIXED_DT);
    r.run(1);
    expect(r.count('bossEngaged')).toBe(eng + 1);
    expect(r.gates.isClosed(FORT)).toBe(true);
  });

  it('a BEATEN Ronin stays beaten: no engagement after the resume, the gate open', () => {
    const r = rig();
    const { w } = r;
    engageAll(r);
    r.run(2);
    // he is beaten (his own death path: health to 0, then die — what the killing hit does)
    const ro = w.ronin as unknown as { health: { damage(n: number, inv?: number): unknown }; die(c: unknown): void };
    ro.health.damage(RONIN.hp * 10);
    ro.die(w.ctx());
    r.run(0.2);
    expect(w.ronin.alive()).toBe(false);
    killPlayer(r);
    r.run(1);
    w.player.respawn(FAR, w.ctx());
    r.run(1);
    w.player.teleport(at(0, 0, -8), w.ctx());
    r.run(4);
    expect(w.ronin.alive()).toBe(false);
    expect(r.count('bossEngaged')).toBe(1);
    expect(r.count('bossDefeated')).toBe(1);
    expect(r.gates.isClosed(FORT)).toBe(false);
  });
});
