// The Dragon Empress — behaviour specs with the REAL player + combat kit (unless a test says otherwise).
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Action } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, distXZ, yawOf } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { hazardAt, squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { isMajorEnemy } from '../shared/perception';
import { EMPRESS, FIRE } from '../shared/tuning';
import { CHANNEL, empressCourt } from './court';
import { EMPRESS_AI, type Pattern } from './empress';
import { court, type Court } from './testkit';

vi.setConfig({ testTimeout: 120_000 });

const P0 = { x: 0, y: 0, z: -1 }; // 10 m in front of her post (0, 0, 9)

/** A fight where she only wants `pattern`; the player stands at P0. */
function forced(pattern: Pattern, o: { heavies?: boolean; at?: Vec3 } = {}) {
  const w = court({ heavies: o.heavies ?? false, playerAt: o.at ?? P0 });
  w.empress.force = pattern;
  w.run(0.1);
  w.engage();
  return w;
}
const empressHits = (w: Court, after = 0) => w.events('hit', (p) => p.attackerId === w.empress.id && p.targetId === w.player.id).filter((e) => e.time >= after);
const firstTell = (w: Court, kind = 'fire') => w.events('enemyTelegraph', (p) => p.enemyId === w.empress.id && p.kind === kind);

describe('the cast loop and its tells', () => {
  it('levitation: pos.y rises levitate.height over rise s; telegraph fire of rise + charge; she casts, descends, recovers on the ground', () => {
    const w = forced('fan');
    let maxY = 0;
    const acts: string[] = [];
    w.run(6, () => w.input(), () => {
      maxY = Math.max(maxY, w.empress.pos.y);
      const a = w.empress.debug().act;
      if (acts[acts.length - 1] !== a) acts.push(a);
    });
    expect(maxY).toBeCloseTo(EMPRESS.levitate.height, 1);
    const tel = firstTell(w)[0];
    expect(tel.p.duration).toBeCloseTo(EMPRESS.levitate.rise + EMPRESS.levitate.charge, 6);
    expect(acts.join(' ')).toContain('rise charge cast descend recover');
    expect(w.empress.view().anim === 'levitate' || acts.includes('rise')).toBe(true);
  });

  it('never levitates into a ceiling: a slab 3 m above her caps the hover', () => {
    const level = empressCourt({ heavies: false });
    level.solids.push({ id: 9990, box: box3(-3, 3.2, 6, 3, 3.6, 12), material: 'wood' });
    const w = court({ level, playerAt: P0 });
    w.empress.force = 'fan';
    w.run(0.1);
    w.engage();
    let maxTop = 0;
    w.run(4, () => w.input(), () => {
      maxTop = Math.max(maxTop, w.empress.pos.y + EMPRESS.height);
      expect(w.sim.physics.isFree(bodyBox({ pos: { ...w.empress.pos, y: w.empress.pos.y + 0.02 }, radius: EMPRESS.radius * 0.95, height: EMPRESS.height - 0.04 }))).toBe(true);
    });
    expect(maxTop).toBeLessThanOrEqual(3.2 + 1e-6);
    expect(w.empress.stats.casts.fan).toBe(1);
  });

  it.each(['fan', 'line', 'ring'] as Pattern[])('%s: a player standing still is hit', (pat) => {
    const w = forced(pat);
    w.run(5);
    expect(w.empress.stats.casts[pat]).toBeGreaterThanOrEqual(1);
    expect(empressHits(w).length).toBeGreaterThanOrEqual(1);
  });

  it('line: a 0.5 s ground tell (enemyTelegraph fire 0.5) before it lights; the line is exposed in debug()', () => {
    const w = forced('line');
    let sawTell = false;
    w.run(4, () => w.input(), () => {
      const e = w.empress.debug().effects as { kind: string; tell?: boolean }[];
      if (e.some((x) => x.kind === 'line' && x.tell)) sawTell = true;
    });
    expect(sawTell).toBe(true);
    const tells = firstTell(w);
    expect(tells.some((t) => Math.abs((t.p.duration as number) - EMPRESS.line.telegraph) < 1e-9)).toBe(true);
    // it lit: fireZone patches along it
    expect(w.events('fireZone').length).toBeGreaterThan(5);
  });
});

/** Frames (relative to `ref`) at which pressing / starting `act` avoids every Empress hit until `until`. */
function windowOf(make: () => Court, ref: (w: Court) => number | null, act: (w: Court, k: number) => (frame: number) => ReturnType<Court['input']>, ks: number[], horizon: number, hurt: (w: Court) => boolean = (w) => empressHits(w).length > 0) {
  const ok: number[] = [];
  for (const k of ks) {
    const w = make();
    let frame = 0;
    let base = -1;
    const drive = act(w, k);
    w.run(horizon, () => {
      frame++;
      if (base < 0) {
        const r = ref(w);
        if (r !== null) base = frame;
      }
      return base >= 0 ? drive(frame - base) : w.input();
    });
    if (base >= 0 && !hurt(w)) ok.push(k);
  }
  let best = 0;
  let run = 0;
  for (const k of ks) {
    run = ok.includes(k) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { ok, best };
}

describe('phase 2', () => {
  it('at ≤ 50 % HP: one levitation (1.6 s charge) casts two patterns back to back; bossInfo().phase is 2', () => {
    const w = court({ heavies: false, playerAt: P0 });
    w.run(0.1);
    w.engage();
    w.empress.health.damage(EMPRESS.hp / 2 + 1);
    expect(w.empress.bossInfo().phase).toBe(2);
    const casts = () => w.empress.stats.casts.fan + w.empress.stats.casts.line + w.empress.stats.casts.ring;
    let rises = 0;
    let last = '';
    w.run(8, () => w.input(), () => {
      const a = w.empress.debug().act;
      if (a === 'rise' && last !== 'rise') rises++;
      last = a;
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
      return rises === 1 && a === 'recover';
    });
    expect(rises).toBe(1);
    expect(casts()).toBe(2);
    const tel = firstTell(w).find((t) => Math.abs((t.p.duration as number) - (EMPRESS.levitate.rise + 1.6)) < 1e-9);
    expect(tel).toBeDefined();
  });
});

describe('avoidance windows with the real player (≥ 8 consecutive input frames)', () => {
  it('fan bolts: a sideways dodge roll pressed in a ≥ 8-frame window before impact avoids them', () => {
    // baseline impact frame (standing still), counted from the cast release
    const base = forced('fan');
    let castF = -1;
    let hitF = -1;
    let f = 0;
    base.run(5, () => base.input(), () => {
      f++;
      if (castF < 0 && base.empress.debug().act === 'cast') castF = f;
      if (hitF < 0 && empressHits(base).length) hitF = f;
    });
    expect(hitF).toBeGreaterThan(castF);
    const flight = hitF - castF;
    const ks = Array.from({ length: flight + 1 }, (_, i) => i); // press k frames after the release
    // a sideways roll through the volley, then out of the burning band (the patches the bolts leave behind him) toward her
    const dodge = (w: Court, k: number) => (fr: number) =>
      fr === k ? w.input(['left'], ['dodge']) : fr === k + 1 ? w.input(['left'], [], ['dodge']) : fr > k && fr < k + 24 ? w.input(['left']) : fr >= k + 24 && fr < k + 70 ? w.input(['forward', 'left']) : w.input();
    const boltHit = (w: Court) => w.events('projectileImpact', (p) => p.onEntity === true).length > 0 || empressHits(w).some((e) => e.p.damage === EMPRESS.fan.damage && w.events('projectileImpact').some((i) => Math.abs(i.time - e.time) < 1e-9));
    const bolts = windowOf(() => forced('fan'), (w) => (w.empress.debug().act === 'cast' ? 1 : null), dodge, ks, 5, boltHit);
    const all = windowOf(() => forced('fan'), (w) => (w.empress.debug().act === 'cast' ? 1 : null), dodge, ks, 5);
    console.log(`FAN: release → impact ${flight} frames; a left dodge pressed ${bolts.ok.length ? `${Math.min(...bolts.ok)}–${Math.max(...bolts.ok)}` : 'never'} frames after the release clears the bolts (${bolts.best} consecutive); with the walk out of the burning band no pip at all: ${all.best} consecutive`);
    expect(bolts.best).toBeGreaterThanOrEqual(8);
    expect(all.best).toBeGreaterThanOrEqual(8);
  });

  it('line: stepping off (back, away from her) started anywhere in a ≥ 8-frame window of the 0.5 s tell avoids it', () => {
    const tellFrames = Math.round(EMPRESS.line.telegraph / FIXED_DT);
    const ks = Array.from({ length: tellFrames + 1 }, (_, i) => i);
    const r = windowOf(
      () => forced('line'),
      (w) => ((w.empress.debug().effects as { kind: string; tell?: boolean }[]).some((x) => x.kind === 'line' && x.tell) ? 1 : null),
      (w, k) => (fr) => (fr >= k && fr < k + 40 ? w.input(['back']) : w.input()),
      ks,
      4,
    );
    console.log(`LINE: tell ${tellFrames} frames; starting to step back ${r.ok.length ? `${Math.min(...r.ok)}–${Math.max(...r.ok)}` : 'never'} frames into the tell avoids it (${r.best} consecutive)`);
    expect(r.best).toBeGreaterThanOrEqual(8);
  });

  it('ring: a dodge roll outward through the closing flame, pressed in a ≥ 8-frame window, avoids it', () => {
    const closeFrames = Math.round(EMPRESS.ring.closeTime / FIXED_DT);
    const ks = Array.from({ length: closeFrames }, (_, i) => i);
    const r = windowOf(
      () => forced('ring'),
      (w) => ((w.empress.debug().effects as { kind: string }[]).some((x) => x.kind === 'ring') ? 1 : null),
      (w, k) => (fr) => (fr === k ? w.input(['back'], ['dodge']) : fr === k + 1 ? w.input(['back'], [], ['dodge']) : fr > k && fr < k + 60 ? w.input(['back']) : w.input()),
      ks,
      4,
    );
    console.log(`RING: closes in ${closeFrames} frames; a dodge pressed ${r.ok.length ? `${Math.min(...r.ok)}–${Math.max(...r.ok)}` : 'never'} frames after it appears avoids it (${r.best} consecutive)`);
    expect(r.best).toBeGreaterThanOrEqual(8);
  });

  it('burning ground: a player stepping into a fresh patch has FIRE.graceFirst (≥ 8 frames) to step out', () => {
    expect(Math.round(FIRE.graceFirst / FIXED_DT)).toBeGreaterThanOrEqual(8);
    const w = court({ heavies: false, playerAt: P0 });
    w.run(0.1);
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: w.empress.id, faction: 'enemy', pos: { ...w.player.pos }, radius: 1.8, duration: 4, hitKind: 'enemyFire' });
    let first = -1;
    const t0 = w.sim.time;
    w.run(1.2, () => w.input(), () => {
      if (first < 0 && empressHits(w).length) first = w.sim.time - t0;
    });
    expect(first).toBeGreaterThanOrEqual(FIRE.graceFirst - FIXED_DT);
  });
});

describe('breaks, reach and the punish windows', () => {
  const levitating = (w: Court) => ['rise', 'charge'].includes(w.empress.debug().act);

  it('breakShurikens (4) shuriken hits in one levitation break the cast: she drops, stunned breakStun s (× 1.5 damage)', () => {
    const w = forced('fan');
    w.run(3, () => w.input(), () => w.empress.debug().act === 'charge'); // fully up: the break drops her from her hover height
    expect(levitating(w)).toBe(true);
    for (let i = 0; i < EMPRESS.levitate.breakShurikens; i++) deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: "shuriken", damage: 8, knockback: 1 }));
    expect(w.empress.debug().act).toBe('drop');
    expect(w.empress.stats.breaks).toBe(1);
    // a broken cast: 'fall' while she drops under gravity, 'stagger' once she has landed for the stun
    w.step();
    expect(w.empress.view().anim).toBe('fall');
    w.run(1.0, undefined, () => w.empress.view().anim === 'stagger');
    expect(w.empress.view().anim).toBe('stagger');
    expect(w.empress.view().grounded).toBe(true);
    w.run(0.6);
    expect(w.empress.pos.y).toBeLessThan(0.2);
    const hp = w.empress.hp();
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 10, knockback: 1 }));
    expect(hp - w.empress.hp()).toBeCloseTo(15, 6);
    w.run(EMPRESS.levitate.breakStun);
    expect(w.empress.debug().act).not.toBe('drop');
    expect(w.empress.stats.casts.fan).toBe(0);
  });

  it('a drop attack hit (heavy) breaks the cast at once (his Fire: see e7.test.ts — a direct thrown hit counts two of the four)', () => {
    const w = forced('fan');
    w.run(3, () => w.input(), () => levitating(w));
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', damage: 20, knockback: 2, heavy: true }));
    expect(w.empress.debug().act).toBe('drop');
  });

  it('while levitating she is out of sword reach: a swipe from under her does not connect', () => {
    const w = forced('fan', { at: { x: 0, y: 0, z: 7.6 } });
    w.run(3, () => w.input(), () => w.empress.debug().act === 'charge');
    const hp = w.empress.hp();
    w.setCamera(0);
    w.step(w.input([], ['attack']));
    w.run(0.4);
    expect(w.empress.hp()).toBe(hp);
  });

  it('poise 70 → a 1.5 s stagger; light hits flinch her only on the ground outside casts; a sprint push barely moves her', () => {
    const w = court({ heavies: false, playerAt: P0 });
    w.run(0.1);
    w.engage();
    w.run(0.2);
    const pos0 = { ...w.empress.pos };
    deliverHit(w.ctx(), w.empress, { attackerId: w.player.id, kind: 'sprintSlash' as never, damage: 4, knockback: { x: 0, y: 1, z: 14 }, pos: { ...w.empress.pos }, heavy: false });
    w.run(0.5);
    expect(distXZ(w.empress.pos, pos0)).toBeLessThan(1.5);
    let k = 0;
    while (w.empress.debug().act !== 'stagger' && k++ < 20) deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 1, knockback: 1, poiseDamage: 8 }));
    expect(w.empress.debug().act).toBe('stagger');
    expect(w.empress.stats.staggers).toBe(1);
    // a leg cut on a boss: poise only (no knockdown state)
    const v = court({ heavies: false, playerAt: P0 });
    v.run(0.1);
    v.engage();
    v.run(0.2);
    const p0 = v.empress.debug().poise;
    deliverHit(v.ctx(), v.empress, makeHit(v.player, v.empress, { kind: 'legSweep' as never, damage: 6, knockback: 2, poiseDamage: 20 }));
    v.step();
    expect(v.empress.debug().poise).toBeLessThan(p0);
    expect(String(v.empress.view().anim)).not.toBe('knockdown');
  });
});

describe('area denial rules', () => {
  it('nothing ever lights on water; every fireZone has its fireZoneEnd after defeat / reset; the court never burns > maxBurnFrac', () => {
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: CHANNEL.z } }); // standing IN the channel
    w.run(0.1);
    w.engage();
    const fire = fireField(w.sim.physics);
    let maxCov = 0;
    w.run(20, () => w.input(), () => {
      maxCov = Math.max(maxCov, fire.coverage(w.empress.courtRect, 'enemy'));
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
    });
    for (const e of w.events('fireZone')) {
      const p = e.p.pos as Vec3;
      const wat = w.sim.physics.waterAt(p.x, p.z);
      expect(!!wat && wat.depth > FIRE.waterDepth).toBe(false);
    }
    expect(maxCov).toBeLessThanOrEqual(EMPRESS.maxBurnFrac + 0.02);
    // defeat: every patch ends
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 9999, knockback: 1 }));
    w.step();
    expect(w.events('bossDefeated').length).toBe(1);
    expect(fire.views().length).toBe(0);
    const lit = new Set(w.events('fireZone').map((e) => e.p.id));
    const ended = new Set(w.events('fireZoneEnd').map((e) => e.p.id));
    for (const id of lit) expect(ended.has(id)).toBe(true);
  });

  it('the player in the water channel is safe from the line and the ring (fire never burns a body in water)', () => {
    for (const pat of ['line', 'ring'] as Pattern[]) {
      const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: CHANNEL.z } });
      w.empress.force = pat;
      w.run(0.1);
      w.engage();
      w.run(6);
      expect(w.empress.stats.casts[pat]).toBeGreaterThanOrEqual(1);
      expect(empressHits(w).filter((e) => e.p.kind === 'enemyFire').length).toBe(0);
    }
  });

  it('20 seeded fights (a wandering, healed player): the burn cap always holds and a non-burning path to her exists at every cast', { timeout: 240_000 }, () => {
    let casts = 0;
    let noPath = 0;
    let maxCov = 0;
    let held = 0;
    for (let s = 0; s < 20; s++) {
      const w = court({ heavies: s % 2 === 0, playerAt: { x: (s % 5) * 3 - 6, y: 0, z: -6 + (s % 3) * 3 } });
      w.run(0.1);
      w.engage();
      const fire = fireField(w.sim.physics);
      let k = 0;
      let lastAct = '';
      w.run(40, (t) => {
        k++;
        const keys: Action[][] = [['forward'], ['left'], ['back'], ['right'], []];
        w.setCamera(yawOf({ x: w.empress.pos.x - w.player.pos.x, y: 0, z: w.empress.pos.z - w.player.pos.z }));
        return w.input(keys[Math.floor((t * 0.7 + s) % keys.length)]);
      }, () => {
        maxCov = Math.max(maxCov, fire.coverage(w.empress.courtRect, 'enemy'));
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
        const a = w.empress.debug().act;
        if (a === 'cast' && lastAct !== 'cast') {
          casts++;
          // (a player who has climbed off the court floor — onto a wall top — is not on a route at all)
          if (w.player.pos.y < 1 && !w.empress.pathExists(w.ctx(), [], w.player.pos)) noPath++;
        }
        lastAct = a;
      });
      held += w.empress.stats.held;
      void k;
    }
    console.log(`20 fights: ${casts} casts, max burning ${(maxCov * 100).toFixed(1)} % of the court (cap ${EMPRESS.maxBurnFrac * 100} %), no path at a cast: ${noPath}, casts held by the rules: ${held}`);
    expect(maxCov).toBeLessThanOrEqual(EMPRESS.maxBurnFrac + 0.02);
    expect(noPath).toBe(0);
  });
});

describe('E2: the guards take turns (R1), fire and steel never together (R2), tells for VFX (R6)', () => {
  it('R1: while engaged she holds one of the squad\'s two melee tokens (so at most one guard winds up at a time); released on reset and defeat', () => {
    const w = court({ heavies: true, playerAt: P0 });
    w.run(0.1);
    w.engage();
    w.run(0.2);
    const sq = squadFor(w.sim.physics, 7);
    expect(sq.melee.has(w.empress.id)).toBe(true);
    // over 30 s no two guards are ever in a wind-up / strike at once
    let both = 0;
    w.run(30, () => w.input(), () => {
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
      const busy = w.heavies.filter((h) => h.alive() && (h.view().anim === 'windup' || h.view().anim === 'attack' || !!h.view().telegraph)).length;
      if (busy > 1) both++;
    });
    expect(both).toBe(0);
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 9999, knockback: 1 }));
    w.step();
    expect(sq.melee.has(w.empress.id)).toBe(false);
  });

  it('R2: no guard starts a wind-up from her release until her last fire has landed / lit + 0.5 s (40 s fights, 3 seeds)', () => {
    let starts = 0;
    let inFire = 0;
    for (const seed of [0, 1, 2]) {
      const w = court({ heavies: true, playerAt: { x: -4 + seed * 4, y: 0, z: -2 } });
      w.run(0.1);
      w.engage();
      let busyUntil = -Infinity;
      w.sim.events.on('enemyTelegraph', (e) => {
        if (e.enemyId === w.empress.id) return;
        starts++;
        if (w.sim.time < busyUntil - 1e-9) inFire++;
      });
      w.run(40, () => w.input(Math.floor(w.sim.time) % 3 === 0 ? ['left'] : []), () => {
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
        const act = w.empress.debug().act;
        if (act === 'cast' || w.empress.effects.length > 0 || w.empress.boltIds().length > 0) busyUntil = w.sim.time + EMPRESS_AI.fireTail;
      });
    }
    console.log(`R2: ${starts} guard wind-ups in 3 × 40 s; inside her fire span: ${inFire}`);
    // (restated for EMPRESS-FAIR: her ring's windup is fire in the air too, and her punish window holds her still, so her guards
    // start fewer wind-ups in these 120 s — 3, was 5; the floor only keeps the test from passing vacuously)
    expect(starts).toBeGreaterThanOrEqual(3);
    expect(inFire).toBe(0);
  });

  it('R6 (restated for EMPRESS-FAIR R1 / R2): the line and ring tells go out as groundTell events — fireLine a→b, halfWidth, 0.5 s, dangerStart 0.5; fireRing centre, 8 m, its windup + 1.6 s with dangerStart = the windup; both low fire (hurtHeight)', () => {
    const tells: Record<string, unknown>[] = [];
    for (const pat of ['line', 'ring'] as Pattern[]) {
      const w = forced(pat);
      (w.sim.events as unknown as { on(t: string, f: (e: Record<string, unknown>) => void): void }).on('groundTell', (e) => tells.push(e));
      w.run(4);
    }
    const line = tells.find((t) => t.kind === 'fireLine')!;
    const ring = tells.find((t) => t.kind === 'fireRing')!;
    expect(line.duration).toBeCloseTo(EMPRESS.line.telegraph, 9);
    expect(line.halfWidth).toBeCloseTo(EMPRESS.line.halfWidth + 0.3, 9); // (SOL #440: published as its feet-centre hurt half-width)
    expect(line.b).toBeDefined();
    expect(ring.radius).toBeCloseTo(EMPRESS.ring.outer, 9);
    expect(ring.duration).toBeCloseTo(EMPRESS_AI.ringWindup + EMPRESS.ring.closeTime, 9);
    expect(ring.dangerStart).toBeCloseTo(EMPRESS_AI.ringWindup, 9);
    expect(line.dangerStart).toBeCloseTo(EMPRESS.line.telegraph, 9);
    expect(ring.hurtHeight).toBe(EMPRESS_AI.hurtHeight);
    expect(line.hurtHeight).toBe(EMPRESS_AI.hurtHeight);
    expect(typeof line.startTime).toBe('number');
    expect(typeof ring.startTime).toBe('number');
  });
});

describe('mobility safety, squad, events, stealth rules', () => {
  it('dashes and hops: never into geometry, hazards, ledges or her own fire (per tick); she keeps the band', () => {
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: 4 } });
    w.run(0.1);
    w.engage();
    let bad = 0;
    const dists: number[] = [];
    w.run(30, (t) => {
      // walk at her
      w.setCamera(yawOf({ x: w.empress.pos.x - w.player.pos.x, y: 0, z: w.empress.pos.z - w.player.pos.z }));
      return w.input(t % 6 < 4 ? ['forward'] : []);
    }, () => {
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
      const e = w.empress;
      const act = e.debug().act;
      if (act === 'dash' || act === 'move') {
        // (from a step's clearance above the feet: standing on the channel's sloped bank is not "inside geometry")
        if (!w.sim.physics.isFree(bodyBox({ pos: { ...e.pos, y: e.pos.y + 0.25 }, radius: EMPRESS.radius * 0.9, height: EMPRESS.height - 0.3 }))) bad++;
        if (hazardAt(w.sim.physics, e.pos)) bad++;
      }
      // (her punish window is hers to stand still in — EMPRESS-FAIR R3, 1.4 s on the floor after each cast: the band is kept
      // outside it)
      if (!((e as unknown as { windowUntil: number }).windowUntil > w.sim.time)) dists.push(distXZ(e.pos, w.player.pos));
    });
    const s = w.empress.stats;
    const mean = dists.reduce((a, b) => a + b, 0) / dists.length;
    console.log(`30 s chased: ${s.dashes} dashes, ${s.hops} hops, mean distance ${mean.toFixed(1)} m`);
    // one relentless chaser trajectory (sensitive to timing): 3.8 m v1, 4.4 E2, 3.7 E4, 3.9 E6, 3.4 E6.1 (the rise / descent
    // each start a frame earlier); EMPRESS-FAIR R3: her 1.4 s window is spent STANDING ON THE FLOOR (the reviewer's blocker 3),
    // so a chaser walking at her through it is on her when it ends: outside her windows 4.1 m with the window opened mid-descent
    // → 2.8 m with it grounded (she still dashes out after each)
    expect(mean).toBeGreaterThan(2.4);
    expect(bad).toBe(0);
    expect(s.dashes).toBeGreaterThanOrEqual(1);
  });

  it('with her two heavies: no two hits on the player from different attackers within 0.25 s (burn ticks included: FireSpec.admit)', () => {
    const w = court({ heavies: true, playerAt: { x: 0, y: 0, z: -2 } });
    w.run(0.1);
    w.engage();
    w.run(40, () => w.input(), () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5));
    const fire = new Set(w.events('fireZone').map((e) => e.p.id));
    void fire;
    const hits = w.events('hit', (p) => p.targetId === w.player.id).map((e) => ({ t: e.time, by: e.p.attackerId as number, kind: e.p.kind as string }));
    // burn ticks: enemyFire hits not at a bolt / line / ring moment — approximated as enemyFire hits 1.0 s apart in a series; exempt all enemyFire ticks after the first in a 1 s cadence
    let violations = 0;
    let closest = Infinity;
    for (let i = 0; i < hits.length; i++)
      for (let j = i + 1; j < hits.length; j++) {
        if (hits[i].by === hits[j].by) continue;
        const d = Math.abs(hits[i].t - hits[j].t);
        closest = Math.min(closest, d);
        if (d < 0.25 - 1e-6) violations++;
      }
    console.log(`40 s with heavies: ${hits.length} hits on the player (${hits.filter((h) => h.by === w.empress.id).length} hers), closest gap between two attackers ${closest.toFixed(3)} s, violations ${violations}`);
    expect(violations).toBe(0);
  });

  it('engage / reset / defeat events; boss immune to assassination and stealth AMBUSH (ordinary hit damage from behind & above)', () => {
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: 10.5 } }); // behind her (she faces −z)
    w.run(0.2);
    expect(w.empress.debug().engaged).toBe(false);
    expect(isMajorEnemy(w.empress)).toBe(true);
    expect(w.empress.canBeAssassinatedBy(w.player)).toBe(false);
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 10, knockback: 1 }));
    expect(EMPRESS.hp - w.empress.hp()).toBe(10); // ordinary damage (no AMBUSH ×2)
    // Also verify unaware drop attack from above gets no AMBUSH ×2 multiplier
    const wDrop = court({ heavies: false, playerAt: { x: 0, y: 4, z: 8 } });
    wDrop.run(0.2);
    expect(wDrop.empress.canBeAssassinatedBy(wDrop.player)).toBe(false);
    deliverHit(wDrop.ctx(), wDrop.empress, makeHit(wDrop.player, wDrop.empress, { kind: 'drop', damage: 10, knockback: 1 }));
    expect(EMPRESS.hp - wDrop.empress.hp()).toBe(10);
    expect(w.events('bossEngaged').length).toBe(1);
    expect(w.events('bossEngaged')[0].p.boss).toBe('dragonEmpress');
    // leash: the player walks out of reach → full reset (healed, fire cleared, bossDisengaged)
    const v = court({ heavies: false, playerAt: P0 });
    v.run(0.1);
    v.engage();
    v.run(3);
    (v.player as unknown as { pos: Vec3 }).pos.z = -16;
    v.run(0.2);
    v.player.pos.z; // eslint-like no-op
    // walk further away (beyond the leash)
    v.setCamera(Math.PI);
    v.run(3, () => v.input(['forward', 'sprint']));
    expect(v.events('bossDisengaged').length).toBeGreaterThanOrEqual(1);
    expect(v.empress.hp()).toBe(EMPRESS.hp);
    expect(fireField(v.sim.physics).views().length).toBe(0);
  });

  it('a PHASED player is lost, not gone: she stays engaged, casts ONE ring on his last known position, then hovers low at the court centre', () => {
    const w = court({ heavies: false, playerAt: P0, stub: true });
    w.run(0.1);
    w.engage();
    w.run(5, () => w.input(), () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5));
    const p = w.player as unknown as { stealth(): unknown };
    p.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    const rings0 = w.empress.stats.casts.ring;
    w.run(10, () => w.input(), () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5));
    expect(w.empress.debug().engaged).toBe(true);
    expect(w.empress.stats.casts.ring - rings0).toBe(1);
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(w.empress.debug().act).toBe('hover');
    expect(w.empress.pos.y).toBeGreaterThan(0.5);
    expect(distXZ(w.empress.pos, { x: 0, y: 0, z: 0 })).toBeLessThan(1.5);
  });

  it('determinism: two identical fights give identical logs; per-step cost (printed)', () => {
    const run = () => {
      const w = court({ heavies: true, playerAt: P0 });
      w.run(0.1);
      w.engage();
      const t0 = performance.now();
      w.run(20, (t) => w.input(Math.floor(t) % 2 ? ['left'] : ['right']));
      const ms = ((performance.now() - t0) / (20 * 60)).toFixed(3);
      return { log: JSON.stringify(w.log.map((e) => [e.type, e.time, e.p])), ms };
    };
    const a = run();
    const b = run();
    expect(a.log).toBe(b.log);
    console.log(`cost: ${a.ms} ms / step (whole sim: player + Empress + 2 heavies + fire)`);
  });
});

void EMPRESS_AI;
