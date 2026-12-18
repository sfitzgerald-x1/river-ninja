// E9: regressions from the Empress E8 re-review (at fde414c) — each built from the reviewer's reproduction as reported
// (the probe file had vanished again; fixtures rebuilt from the report).
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { EMPRESS, FIRE } from '../shared/tuning';
import { COURT, empressCourt } from './court';
import type { Pattern } from './empress';
import { court, type Court } from './testkit';

const P = { x: 0, y: 0, z: -1 };
const moved = (w: Court, p: Vec3) => {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  (w.empress as unknown as { prevPlayerPos: Vec3 }).prevPlayerPos = { ...w.player.pos };
};
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const start = (pat: Pattern, o: { at?: Vec3; heavies?: boolean; level?: ReturnType<typeof empressCourt> } = {}) => {
  const w = court({ heavies: o.heavies ?? false, playerAt: o.at ?? P, level: o.level });
  w.empress.force = pat;
  w.step();
  w.engage();
  return w;
};
const act = (w: Court) => w.empress.debug().act;
const mine = (w: Court) => (p: Record<string, unknown>) => p.ownerId === w.empress.id;
const priv = (w: Court) => w.empress as unknown as { poise: number; poiseIdle: number; shurikenHits: number; finalChecked: boolean };

/** The tick (1-based from engage) on which an undisturbed fan's release is DECIDED (the commit publishes on the next). */
function decisionTick(): number {
  const w = start('fan');
  for (let i = 1; i < 600; i++) {
    w.step();
    heal(w);
    if (w.events('throw', mine(w)).length) return i - 1;
  }
  throw new Error('no release');
}

describe('E9 1: the break cutoff is a SIM TICK — the same outcome in either actor order', () => {
  it('a swipe resolving BEFORE her update and a shuriken resolving AFTER it: on the decision tick N both break (nothing published); on N + 1 both are ordinary (five bolts, no break)', () => {
    const N = decisionTick();
    const rows: string[] = [];
    for (const T of [N, N + 1])
      for (const how of ['swipe before her update', 'shuriken after her update'] as const) {
        const w = start('fan');
        for (let i = 1; i < T; i++) {
          w.step();
          heal(w);
        }
        const e = priv(w);
        e.poise = 1; // as the reviewer: a breaking hit either way (poise, and the 4th break hit)
        e.poiseIdle = 0;
        e.shurikenHits = 3;
        if (how === 'swipe before her update') deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 1, knockback: 0, poiseDamage: 5 }));
        else throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: { ...w.empress.pos, y: w.empress.pos.y + 0.9, z: w.empress.pos.z - 0.65 }, vel: { x: 0, y: 0, z: 38 }, damage: 4, hitKind: 'shuriken', poiseDamage: 2 });
        const acts = new Set<string>();
        for (let i = 0; i < 40; i++) {
          w.step();
          heal(w);
          acts.add(act(w));
        }
        const throws = w.events('throw', mine(w)).length;
        rows.push(`tick ${T === N ? 'N' : 'N+1'}, ${how}: breaks ${w.empress.stats.breaks}, throws ${throws}, drop ${acts.has('drop')}`);
        if (T === N) {
          expect(w.empress.stats.breaks).toBe(1);
          expect(throws).toBe(0);
        } else {
          expect(w.empress.stats.breaks).toBe(0);
          expect(throws).toBe(5);
          expect(acts.has('drop')).toBe(false);
        }
      }
    console.log(`E9 1 (decision tick ${N}):\n  ${rows.join('\n  ')}`);
  });
});

describe('E9 2: a reset due at the commit cancels it; his death silences her', () => {
  it('the player beyond the leash before the commit tick: bossDisengaged, and not one throw', () => {
    const N = decisionTick();
    const w = start('fan');
    for (let i = 1; i <= N; i++) {
      w.step();
      heal(w);
    }
    moved(w, { x: 0, y: 0, z: -40 });
    w.run(1);
    const dis = w.log.findIndex((e) => e.type === 'bossDisengaged');
    const throws = w.events('throw', mine(w)).length;
    console.log(`E9 2 leash: disengaged ${dis >= 0}, throws ${throws}`);
    expect(dis).toBeGreaterThanOrEqual(0);
    expect(throws).toBe(0);
  });

  it('his death AFTER her update on the commit tick (a later actor / projectile kills him): nothing of hers after playerDied — no throw, fireZone or enemyFire', () => {
    const N = decisionTick();
    const w = start('fan');
    for (let i = 1; i <= N; i++) {
      w.step();
      heal(w);
    }
    // a foreign projectile that kills him during the commit tick's projectile update (after every actor has updated)
    const pp = w.player.pos;
    throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: 999, faction: 'enemy', pos: { x: pp.x, y: pp.y + 1.0, z: pp.z - 0.6 }, vel: { x: 0, y: 0, z: 38 }, damage: 99, hitKind: 'enemyShuriken' });
    w.run(3);
    const died = w.log.findIndex((e) => e.type === 'playerDied');
    const after = w.log.slice(died + 1);
    const throwsBefore = w.log.slice(0, died).filter((e) => e.type === 'throw' && e.p.ownerId === w.empress.id).length;
    const bad = after.filter((e) => (e.type === 'throw' && e.p.ownerId === w.empress.id) || (e.type === 'fireZone' && e.p.ownerId === w.empress.id) || (e.type === 'hit' && e.p.kind === 'enemyFire'));
    console.log(`E9 2 death: playerDied at log #${died}; her throws before it ${throwsBefore}; her throws / fireZones / enemyFire after it ${bad.length}`);
    expect(died).toBeGreaterThanOrEqual(0);
    expect(bad.length).toBe(0);
  });
});

/** Her touchdowns ('land' events) with what was under / round her at that moment. */
function watchLandings(w: Court) {
  const fire = fireField(w.sim.physics);
  const bad: string[] = [];
  let n = 0;
  w.sim.events.on('land', (e) => {
    if (e.id !== w.empress.id) return;
    n++;
    const p = e.pos;
    const wa = w.sim.physics.waterAt(p.x, p.z);
    const near = w.sim.actors.filter((a) => a !== w.empress && a.alive() && distXZ(a.pos, p) < 2 - 1e-6).length;
    if (wa && wa.depth > FIRE.waterDepth) bad.push('water');
    if (fire.burns(w.ctx(), p, 'player')) bad.push('fire');
    if (near) bad.push(`${near} body < 2 m`);
    if (p.x < COURT.x0 || p.x > COURT.x1 || p.z < COURT.z0 || p.z > COURT.z1) bad.push('out of court');
  });
  return { bad, count: () => n };
}
const toFinalCheck = (w: Court) => {
  for (let i = 0; i < 900 && !(act(w) === 'descend' && priv(w).finalChecked); i++) {
    w.step();
    heal(w);
  }
};

describe('E9 3: touchdown is validated on the step she would touch down — she never accepts a known-bad floor', () => {
  it('a guard moved 1.5 m from her column just after the last-half-metre check: she does not land near him', () => {
    const w = start('fan', { heavies: true });
    const L = watchLandings(w);
    toFinalCheck(w);
    const g = w.heavies[0];
    const spot = { x: w.empress.pos.x + 1.5, y: 0, z: w.empress.pos.z };
    Object.assign(g.pos, spot); // at once: before her next (touchdown) step
    Object.assign(g.vel, { x: 0, y: 0, z: 0 });
    w.run(6, undefined, () => {
      heal(w);
      if (L.count() === 0) {
        Object.assign(g.pos, spot);
        Object.assign(g.vel, { x: 0, y: 0, z: 0 });
      }
      return L.count() > 0;
    });
    console.log(`E9 3 guard: landings ${L.count()}, bad ${JSON.stringify(L.bad)}, refused touchdowns ${w.empress.stats.touchdownsRefused}, landed ${distXZ(w.empress.pos, spot).toFixed(2)} m from his spot`);
    expect(L.count()).toBe(1);
    expect(L.bad).toEqual([]);
    expect(w.empress.stats.touchdownsRefused).toBeGreaterThanOrEqual(1);
  });

  it('a broad patch lit at (0, 0, 9) just after the check: she does not land in it', () => {
    const w = start('fan');
    const L = watchLandings(w);
    toFinalCheck(w);
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { x: 0, y: 0, z: 9 }, radius: 3, duration: 30, hitKind: 'enemyFire' });
    w.run(6, undefined, () => {
      heal(w);
      return L.count() > 0;
    });
    console.log(`E9 3 patch: landings ${L.count()}, bad ${JSON.stringify(L.bad)}, refused touchdowns ${w.empress.stats.touchdownsRefused}, at (${w.empress.pos.x.toFixed(2)}, ${w.empress.pos.z.toFixed(2)})`);
    expect(L.count()).toBe(1);
    expect(L.bad).toEqual([]);
  });

  it('deep water under every local column (x [−9, 9], z [0.9, 15]): she never touches down in it', () => {
    const l = empressCourt({ heavies: false });
    l.zones.push({ id: 9901, kind: 'deepWater', box: box3(-9, -2, 0.9, 9, 0.5, 15) });
    const w = start('fan', { level: l });
    const L = watchLandings(w);
    w.run(12, undefined, () => {
      heal(w);
      return L.count() > 0;
    });
    console.log(`E9 3 deep water: landings ${L.count()}, bad ${JSON.stringify(L.bad)}, refused touchdowns ${w.empress.stats.touchdownsRefused}, air casts ${w.empress.stats.airCasts}, at (${w.empress.pos.x.toFixed(2)}, ${w.empress.pos.z.toFixed(2)})`);
    expect(L.bad).toEqual([]);
  });

  it('a body following underneath her for 10 s: no touchdown, she casts again from the air at ≈ 4 s and every cast cycle after; once he leaves she lands within one descent', () => {
    const w = start('fan');
    const L = watchLandings(w);
    for (let i = 0; i < 900 && act(w) !== 'descend'; i++) {
      w.step();
      heal(w);
    }
    const t0 = w.sim.time;
    const airT: number[] = [];
    let airs = 0;
    let out = 0;
    w.run(10, undefined, () => {
      moved(w, { x: w.empress.pos.x, y: 0, z: w.empress.pos.z });
      heal(w);
      if (w.empress.stats.airCasts > airs) {
        airs = w.empress.stats.airCasts;
        airT.push(w.sim.time - t0);
      }
      const e = w.empress.pos;
      if (e.x < COURT.x0 || e.x > COURT.x1 || e.z < COURT.z0 || e.z > COURT.z1) out++;
    });
    const landsUnder = L.count();
    // he leaves (well clear, in her court)
    moved(w, { x: -12, y: 0, z: -10 });
    const t1 = w.sim.time;
    let landT = -1;
    w.run(6, undefined, () => {
      heal(w);
      if (L.count() > landsUnder && landT < 0) landT = w.sim.time - t1;
      return landT >= 0;
    });
    console.log(`E9 3 body underneath: landings while he followed ${landsUnder}; air casts at ${airT.map((t) => t.toFixed(2)).join(', ')} s; frames outside her court ${out}; after he left she landed in ${landT.toFixed(2)} s; bad ${JSON.stringify(L.bad)}`);
    expect(landsUnder).toBe(0);
    expect(airT.length).toBeGreaterThanOrEqual(1);
    expect(airT[0]).toBeGreaterThan(3.9);
    expect(airT[0]).toBeLessThan(4.2);
    expect(out).toBe(0);
    expect(landT).toBeGreaterThanOrEqual(0);
    expect(landT).toBeLessThanOrEqual(EMPRESS.levitate.charge + 1.6 + 1.0); // at most the rest of a cast in progress + one descent
    expect(L.bad).toEqual([]);
  });
});

describe('E9 4: only a BLADE ends the latch', () => {
  it('a player-attributed hazard hit is refused and leaves her latched; a swipe ends it', () => {
    const l = empressCourt({ heavies: false });
    l.zones.push({ id: 9705, kind: 'deepWater', box: box3(-17, -2, 5.1, 17, 0.5, 7.8) });
    const w = court({ level: l, playerAt: { x: 0, y: 0, z: 4.5 } });
    w.step();
    w.engage();
    w.run(22, undefined, () => {
      moved(w, { x: 0, y: 0, z: 4.5 });
      heal(w);
    });
    expect(w.empress.isLatched()).toBe(true);
    const r = deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'hazard', damage: 5, knockback: 0 }));
    expect(r.applied).toBe(false);
    expect(w.empress.isLatched()).toBe(true);
    const s = deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 5, knockback: 0 }));
    expect(s.applied).toBe(true);
    expect(w.empress.isLatched()).toBe(false);
  });
});

describe('E9 5: phase two’s second charge cue', () => {
  it('lasts exactly until the staged commit publishes the second pattern', () => {
    const w = start('fan');
    w.empress.health.damage(EMPRESS.hp / 2 + 1);
    w.run(8, undefined, () => {
      heal(w);
      return w.events('throw', mine(w)).length >= 10;
    });
    const throws = w.events('throw', mine(w));
    const second = throws[5];
    const cue = w.events('enemyTelegraph', (p) => p.enemyId === w.empress.id && p.kind === 'fire').filter((e) => e.time > throws[0].time && e.time < second.time).at(0)!;
    const f = (x: number) => Math.round(x / dt);
    console.log(`E9 5: second charge cue ${f(cue.p.duration as number)} f; its release ${f(second.time - cue.time)} f later`);
    expect(f(cue.p.duration as number)).toBe(f(second.time - cue.time));
  });
});
