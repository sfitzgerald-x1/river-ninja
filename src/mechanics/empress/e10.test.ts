// E10: regressions from the Empress E9 re-review (at 5a17d93) — the reviewer's own sources this time
// (independent-e9.test.ts / independent-e9-death.test.ts), adapted.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
import { COURT, empressCourt } from './court';
import type { Pattern } from './empress';
import { court, type Court } from './testkit';

const P = { x: 0, y: 0, z: -1 };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (w: Court) => w.empress as unknown as Any;
const act = (w: Court) => w.empress.debug().act;
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const hp = (w: Court) => (w.player as unknown as { health: { hp: number } }).health.hp;
const toOnePip = (w: Court) => (w.player as unknown as { health: { damage(n: number): void } }).health.damage(Math.max(0, hp(w) - 1));
const go = (w: Court, p: Vec3) => {
  w.real.teleport(p, w.ctx(), 0);
  e(w).prevPlayerPos = { ...w.player.pos };
};
const under = (w: Court) => go(w, { ...w.empress.pos, y: w.sim.physics.terrainHeight(w.empress.pos.x, w.empress.pos.z) });
const make = (pattern: Pattern = 'fan', at = P, level = empressCourt({ heavies: false })) => {
  const w = court({ level, playerAt: at });
  w.empress.force = pattern;
  w.step();
  w.engage();
  return w;
};
const cast = (w: Court) => Object.values(w.empress.stats.casts).reduce((a, b) => a + b, 0);
const mineHits = (w: Court) => w.events('hit', (p) => p.attackerId === w.empress.id && p.targetId === w.player.id);
function until(w: Court, fn: () => boolean, before?: () => void, n = 700) {
  for (let i = 0; i < n && !fn(); i++) {
    before?.();
    w.step();
    heal(w);
  }
  expect(fn()).toBe(true);
}

describe('E10 1: a delivery that silences her ends the pass at once (no crash)', () => {
  it("the reviewer's repro: a 1-pip player killed by the newer of two live phase-two rings — no exception, he dies, nothing of hers after", () => {
    const w = make('ring');
    w.empress.health.damage(EMPRESS.hp / 2 + 1);
    // (EMPRESS-FAIR R1: the second ring is staged at its windup's start; wait for the step before it LIGHTS)
    const lightsNext = () => { const pr = e(w).pendingRelease; return !!pr && (pr.lightAt === undefined || w.sim.time >= pr.lightAt - 1e-9); };
    for (let n = 0; n < 700 && !(e(w).pendingRelease && w.empress.stats.casts.ring === 1 && lightsNext()); n++) {
      w.step();
      heal(w);
    }
    expect(w.empress.stats.casts.ring).toBe(1);
    expect(e(w).pendingRelease?.pat).toBe('ring');
    const c = e(w).pendingRelease.P;
    go(w, { x: c.x + 7.6, y: 0, z: c.z });
    (w.player as unknown as { health: { damage(n: number): void } }).health.damage(4);
    const log0 = w.log.length;
    let error = '';
    let aliveAfter = true;
    try {
      w.step();
      aliveAfter = w.player.alive();
      w.run(1); // until her reset (before any respawn re-engages her)
    } catch (err) {
      error = String(err);
    }
    const died = w.log.findIndex((x) => x.type === 'playerDied');
    const engagedAgain = w.log.findIndex((x, k) => k > died && x.type === 'bossEngaged');
    const upTo = engagedAgain < 0 ? w.log.length : engagedAgain;
    // (the killing delivery's own 'hit' event follows playerDied — deliverHit reports it after receiveHit returns)
    const after = died < 0 ? [] : w.log.slice(died + 1, upTo).filter((x) => (x.type === 'hit' && x.p.attackerId === w.empress.id && x.p.killed !== true) || ((x.type === 'throw' || x.type === 'fireZone') && x.p.ownerId === w.empress.id));
    console.log(`E10 1 two rings: error '${error}', dead after the step ${!aliveAfter}, playerDied at log #${died} (from #${log0}), her hits / throws / patches after it ${after.length}`);
    expect(error).toBe('');
    expect(aliveAfter).toBe(false);
    expect(after.length).toBe(0);
  });

  it('every pattern (phase one and two) and her two-cut run to completion with the player at 1 pip on every delivery: never throws', () => {
    const rows: string[] = [];
    for (const phase of [1, 2])
      for (const pat of ['fan', 'line', 'ring'] as Pattern[]) {
        const w = make(pat);
        if (phase === 2) w.empress.health.damage(EMPRESS.hp / 2 + 1);
        let error = '';
        try {
          w.run(8, undefined, () => {
            if (w.player.alive()) toOnePip(w);
          });
        } catch (err) {
          error = String(err);
        }
        rows.push(`${pat} p${phase}: casts ${cast(w)}, died ${w.events('playerDied').length}, error '${error}'`);
        expect(error).toBe('');
      }
    // her two-cut: the player beside her at 1 pip
    {
      const w = make('fan', { x: 0, y: 0, z: 7.6 });
      let error = '';
      try {
        w.run(6, undefined, () => {
          if (w.player.alive()) {
            toOnePip(w);
            if (distXZ(w.player.pos, w.empress.pos) > 2) go(w, { x: w.empress.pos.x, y: 0, z: w.empress.pos.z - 1.6 });
          }
        });
      } catch (err) {
        error = String(err);
      }
      rows.push(`two-cut: cuts ${w.events('swipe', (p) => p.ownerId === w.empress.id).length}, died ${w.events('playerDied').length}, error '${error}'`);
      expect(error).toBe('');
    }
    console.log(`E10 1 lethal on every delivery:\n  ${rows.join('\n  ')}`);
  });
});

describe('E10 2: the unreachable reset at the commit is authoritative (reachability refreshed first)', () => {
  it("the reviewer's commit fixtures: player across deep water, timer half a step short — cached or refresh-due, nothing is published before bossDisengaged", () => {
    for (const how of ['cached', 'refreshDue'] as const) {
      const w = make();
      until(w, () => !!e(w).pendingRelease);
      w.level.zones.push({ id: 9979, kind: 'deepWater', box: box3(-17, -2, 4, 17, 0.5, 8) });
      e(w).reachable = false;
      e(w).unreachT = 20 - dt / 2;
      e(w).reachCheckAt = w.sim.time + (how === 'cached' ? dt : 0);
      const log = w.log.length;
      w.step();
      const types = w.log.slice(log).filter((x) => ['throw', 'bossDisengaged', 'fireZone', 'enemyTelegraph'].includes(x.type)).map((x) => x.type);
      console.log(`E10 2 ${how}: ${JSON.stringify(types)}`);
      expect(types).toContain('bossDisengaged');
      expect(types.filter((t) => t === 'throw').length).toBe(0);
    }
  });
});

describe('E10 3: no hazardous floor for the fallback or a broken cast', () => {
  it('(a) from a dry column with her post flooded or burning, the 4 s fallback stays over the safe column and casts there', () => {
    for (const mode of ['wetPost', 'burntPost'] as const) {
      const w = make();
      until(w, () => act(w) === 'descend');
      w.empress.pos = { x: 6, y: 2.501, z: 9 };
      e(w).descY0 = 2.501;
      if (mode === 'wetPost') w.level.zones.push({ id: 9938, kind: 'deepWater', box: box3(-1, -2, 8, 1, 0.5, 10) });
      else fireField(w.sim.physics).ignite(w.ctx(), { pos: { x: 0, y: 0, z: 9 }, radius: 2, duration: 20, faction: 'enemy', ownerId: 999, hitKind: 'enemyFire' });
      e(w).descAge = 4 - dt;
      e(w).committed = true;
      const start = { ...w.empress.pos };
      for (let n = 0; n < 66 && !w.empress.stats.airCasts; n++) {
        w.step();
        heal(w);
      }
      const q = w.empress.pos;
      const wet = w.sim.physics.inZone(box3(q.x - 0.1, -0.1, q.z - 0.1, q.x + 0.1, 0.1, q.z + 0.1), 'deepWater');
      const burning = fireField(w.sim.physics).burns(w.ctx(), { ...q, y: 0 }, 'player');
      console.log(`E10 3a ${mode}: travel ${distXZ(q, start).toFixed(2)} m, air casts ${w.empress.stats.airCasts}, over water ${wet}, over fire ${burning}`);
      expect(w.empress.stats.airCasts).toBe(1);
      expect(wet).toBe(false);
      expect(burning).toBe(false);
    }
  });

  it('(b) an air charge broken by a drop hit over a radius-3 patch: the fall drifts to a safe column; the stun starts on safe ground', () => {
    const w = make();
    until(w, () => act(w) === 'descend');
    until(w, () => w.empress.stats.airCasts === 1, () => under(w), 400);
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { pos: { ...w.empress.pos, y: 0 }, radius: 3, duration: 15, faction: 'enemy', ownerId: 999, hitKind: 'enemyFire' });
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', damage: 5, knockback: 0, heavy: true, poiseDamage: 0 }));
    go(w, P);
    let bad = 0;
    let falls = 0;
    let stunStart: Vec3 | null = null;
    for (let i = 0; i < 145; i++) {
      w.step();
      heal(w);
      const v = w.empress.view();
      falls += Number(v.anim === 'fall');
      if (v.grounded && fire.burns(w.ctx(), w.empress.pos, 'player')) bad++;
      if (!stunStart && act(w) === 'drop' && v.grounded) stunStart = { ...w.empress.pos };
    }
    console.log(`E10 3b fire: breaks ${w.empress.stats.breaks}, fall frames ${falls}, grounded frames in fire ${bad}, stun began at ${stunStart ? `(${stunStart.x.toFixed(2)}, ${stunStart.z.toFixed(2)})` : 'never'}`);
    expect(w.empress.stats.breaks).toBe(1);
    expect(bad).toBe(0);
  });

  it('(b) a broken air charge over deep water: she never stands in it — back to hover, down elsewhere, the stun from THAT landing', () => {
    const w = make();
    until(w, () => act(w) === 'descend');
    until(w, () => w.empress.stats.airCasts === 1, () => under(w), 400);
    const c = w.empress.pos;
    w.level.zones.push({ id: 9977, kind: 'deepWater', box: box3(c.x - 5, -2, c.z - 5, c.x + 5, 0.5, c.z + 5) });
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', damage: 5, knockback: 0, heavy: true, poiseDamage: 0 }));
    go(w, { x: -12, y: 0, z: -10 });
    let wetGround = 0;
    let stunAt: Vec3 | null = null;
    for (let i = 0; i < 400 && !stunAt; i++) {
      w.step();
      heal(w);
      const v = w.empress.view();
      const q = w.empress.pos;
      const inWater = w.sim.physics.inZone(box3(q.x - 0.1, -0.1, q.z - 0.1, q.x + 0.1, 0.1, q.z + 0.1), 'deepWater');
      if (v.grounded && inWater) wetGround++;
      if (act(w) === 'drop' && v.grounded && e(w).dropLandedAt !== null) stunAt = { ...q };
    }
    const dry = stunAt ? !w.sim.physics.inZone(box3(stunAt.x - 0.1, -0.1, stunAt.z - 0.1, stunAt.x + 0.1, 0.1, stunAt.z + 0.1), 'deepWater') : false;
    console.log(`E10 3b water: grounded frames in deep water ${wetGround}, stun began at ${stunAt ? `(${stunAt.x.toFixed(2)}, ${stunAt.z.toFixed(2)})` : 'never'} (dry ${dry})`);
    expect(stunAt).not.toBeNull();
    expect(dry).toBe(true);
    expect(wetGround).toBeLessThanOrEqual(1); // the touch itself, then she rises
  });
});

describe('E10 4: an air cast aims at where he stands — the ring on a player beneath her', () => {
  it('a stationary player under her through two air casts is hit; one who rolls out on the ring tell is not', () => {
    // stationary underneath
    const w = make();
    until(w, () => act(w) === 'descend');
    until(w, () => w.empress.stats.airCasts === 1, () => under(w), 400);
    const hits0 = mineHits(w).length;
    until(w, () => w.empress.stats.airCasts === 2, () => under(w), 600);
    w.run(3, undefined, () => void heal(w));
    const tells = w.events('groundTell', (p) => p.ownerId === w.empress.id).map((x) => x.p.kind);
    console.log(`E10 4 under her: air casts ${w.empress.stats.airCasts}, ground tells ${JSON.stringify(tells)}, hits on him ${mineHits(w).length - hits0}`);
    expect(tells.filter((k) => k === 'fireRing').length).toBeGreaterThanOrEqual(2);
    expect(mineHits(w).length - hits0).toBeGreaterThanOrEqual(2);
    // rolls out on the ring's tell: a sweep of reaction starts (frames after the tell)
    const safe: number[] = [];
    for (let k = 0; k < 96; k += 4) {
      const v = make();
      until(v, () => act(v) === 'descend');
      until(v, () => v.empress.stats.airCasts === 1, () => under(v), 400);
      until(v, () => v.events('groundTell', (p) => p.ownerId === v.empress.id).length >= 1, undefined, 200);
      const prior = mineHits(v).length;
      for (let j = 0; j < 160; j++) {
        const a = j - k;
        v.step(a >= 0 && a < 60 ? v.input(['back'], a === 0 ? ['dodge'] : [], a === 1 ? ['dodge'] : []) : v.input());
        heal(v);
        if (mineHits(v).length > prior) break;
      }
      if (mineHits(v).length === prior) safe.push(k);
    }
    console.log(`E10 4 roll out on the ring tell: safe starts (every 4th frame) ${JSON.stringify(safe)}`);
    expect(safe.length).toBeGreaterThan(0);
  }, 60000);
});

void COURT;
