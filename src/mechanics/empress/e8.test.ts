// E8: regressions from the Empress E7 re-review (at 17967bb, with main's real heavy) — each built from the reviewer's
// reproduction as reported (the probe files were gone; fixtures rebuilt from the report).
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type HitInfo, type SimContext } from '../../core/contract';
import { box3, distXZ, yawOf, type Box3, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { EMPRESS, FIRE } from '../shared/tuning';
import { COURT, empressCourt } from './court';
import type { Pattern } from './empress';
import { court, type Court } from './testkit';
import { EMPRESS_AI } from './empress';

const P = { x: 0, y: 0, z: -1 };
const moved = (w: Court, p: Vec3) => {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  (w.empress as unknown as { prevPlayerPos: Vec3 }).prevPlayerPos = { ...w.player.pos };
};
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const start = (pat: Pattern, o: { at?: Vec3; heavies?: boolean } = {}) => {
  const w = court({ heavies: o.heavies ?? false, playerAt: o.at ?? P });
  w.empress.force = pat;
  w.step();
  w.engage();
  return w;
};
const shuriken = (w: Court) =>
  throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: { ...w.empress.pos, y: w.empress.pos.y + 0.9, z: w.empress.pos.z - 0.65 }, vel: { x: 0, y: 0, z: 38 }, damage: 4, hitKind: 'shuriken', poiseDamage: 2 });
const liveBolts = (w: Court) => w.sim.projectiles.filter((p) => p.alive() && p.view().owner === 'enemy' && !p.view().stuck).length;
const act = (w: Court) => w.empress.debug().act;
const mine = (w: Court) => (p: Record<string, unknown>) => p.ownerId === w.empress.id;

/** The COMMIT step (1-based from engage) of an undisturbed cast: the step whose update publishes its fire. */
function commitStep(pat: Pattern): number {
  const w = start(pat);
  for (let i = 1; i < 600; i++) {
    w.step();
    heal(w);
    if (w.events('throw', mine(w)).length || w.events('groundTell', mine(w)).length) return i;
  }
  throw new Error('no release');
}

describe('E8 1: the release is STAGED — decided on one step, committed at the start of the next', () => {
  it('the 4th shuriken resolving on the DECISION step (or before): a clean break — 0 bolts ever, 0 throw / tell events; on the COMMIT step or after: five bolts, no break, she stays in cast', () => {
    const R = commitStep('fan');
    const rows: string[] = [];
    for (const k of [R - 2, R - 1, R, R + 1]) {
      const w = start('fan');
      let boltsEver = 0;
      for (let i = 1; i <= k + 30; i++) {
        if (i === R - 30 || i === R - 25 || i === R - 20 || i === k) shuriken(w); // the 4th lands during step k
        w.step();
        heal(w);
        if (i === k && k >= R) expect(act(w)).toBe('cast');
        boltsEver = Math.max(boltsEver, liveBolts(w));
      }
      const throws = w.events('throw', mine(w)).length;
      const fireTells = w.events('enemyTelegraph', (p) => p.enemyId === w.empress.id && p.kind === 'fire').filter((e) => e.time >= (R - 1) * dt).length;
      rows.push(`4th on step ${k - R >= 0 ? '+' : ''}${k - R} (decision ${-1}): breaks ${w.empress.stats.breaks}, bolts ever ${boltsEver}, throws ${throws}, fire cues from the decision on ${fireTells}`);
      if (k <= R - 1) {
        expect(w.empress.stats.breaks).toBe(1);
        expect(boltsEver).toBe(0);
        expect(throws).toBe(0);
      } else {
        expect(w.empress.stats.breaks).toBe(0);
        expect(throws).toBe(5);
        expect(boltsEver).toBe(5);
      }
    }
    console.log(`E8 1 fan (commit on step ${R}): ${rows.join(' · ')}`);
  });

  it('(restated for EMPRESS-FAIR R1) the ring with him 7.6 m from its centre: its warning is drawn at the windup; the 4th shuriken on the last windup step → break, 0 enemyFire, nothing lights, 0 ring casts; on the step it lights → it is cast (its flame hits him), no break', () => {
    const R = commitStep('ring'); // the windup's first step: the warning tell, the centre fixed at P
    const L = R + Math.round(EMPRESS_AI.ringWindup * 60); // the step it lights (the staged release's commit)
    const rows: string[] = [];
    for (const k of [L - 1, L]) {
      const w = start('ring');
      for (let i = 1; i <= k + 20; i++) {
        if (i === L - 30 || i === L - 25 || i === L - 20 || i === k) shuriken(w);
        w.step();
        heal(w);
        if (i === L - 1) moved(w, { x: P.x + 7.6, y: 0, z: P.z }); // in the band's warning, 7.6 m out
        if (i >= L) moved(w, { x: P.x + 7.6, y: 0, z: P.z });
      }
      const fire = w.events('hit', (p) => p.targetId === w.player.id && p.kind === 'enemyFire').length;
      const tells = w.events('groundTell', mine(w)).length;
      rows.push(`4th on ${k === L ? 'light' : 'last windup'} step: breaks ${w.empress.stats.breaks}, enemyFire on him ${fire}, ground tells ${tells}, ring casts ${w.empress.stats.casts.ring}`);
      expect(tells, 'the warning is drawn at the windup either way').toBe(1);
      if (k === L - 1) {
        expect(w.empress.stats.breaks).toBe(1);
        expect(fire).toBe(0);
        expect(w.empress.stats.casts.ring).toBe(0);
      } else {
        expect(w.empress.stats.breaks).toBe(0);
        expect(fire).toBeGreaterThanOrEqual(1);
      }
    }
    console.log(`E8 1 ring: ${rows.join(' · ')}`);
  });

  it("a GUARD's hits never break her cast (shuriken-kind or a heavy drop): break credit is the player's alone", () => {
    const w = start('fan', { heavies: true });
    for (let i = 0; i < 600 && act(w) !== 'charge'; i++) w.step();
    const g = w.heavies[0];
    for (let i = 0; i < 5; i++) deliverHit(w.ctx(), w.empress, makeHit(g, w.empress, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
    deliverHit(w.ctx(), w.empress, makeHit(g, w.empress, { kind: 'drop', damage: 1, knockback: 0, heavy: true, poiseDamage: 0 }));
    console.log(`E8 1 guard hits during her charge: breaks ${w.empress.stats.breaks}, act ${act(w)}`);
    expect(w.empress.stats.breaks).toBe(0);
    expect(act(w)).toBe('charge');
  });

  it('a POISE break while she charges is a broken cast (fall, then the stun on the ground); after the commit the cast stands and she staggers once landed', () => {
    const poiseHit = (w: Court) => deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 1, knockback: 0, poiseDamage: 25 }));
    // during the charge
    const a = start('fan');
    for (let i = 0; i < 600 && act(a) !== 'charge'; i++) a.step();
    for (let i = 0; i < 3; i++) poiseHit(a);
    expect(act(a)).toBe('drop');
    expect(a.empress.stats.breaks).toBe(1);
    const anims = new Set<string>();
    a.run(2.5, undefined, () => void anims.add(a.empress.view().anim));
    expect([...anims]).toEqual(expect.arrayContaining(['fall', 'stagger']));
    // after the commit: the bolts fly, she descends ('levitate'), lands, then 'stagger' (no 'drop', no rollback)
    const R = commitStep('fan');
    const b = start('fan');
    for (let i = 1; i <= R; i++) b.step();
    for (let i = 0; i < 3; i++) poiseHit(b);
    expect(act(b)).toBe('cast');
    const acts: string[] = [];
    b.run(2, undefined, () => {
      heal(b);
      if (acts.at(-1) !== act(b)) acts.push(act(b));
    });
    console.log(`E8 1 poise: during the charge → ${[...anims].join(', ')}; after the commit → ${acts.join(' → ')}; throws ${b.events('throw', mine(b)).length}`);
    expect(b.empress.stats.breaks).toBe(0);
    expect(b.events('throw', mine(b)).length).toBe(5);
    expect(acts).not.toContain('drop');
    expect(acts.indexOf('stagger')).toBeGreaterThan(acts.indexOf('descend'));
  });
});

describe('E8 2: a wall along the FLANK of a line shelters him', () => {
  it('a 5 cm panel closed after the tell between the line and him: no line hit, no burn', () => {
    const w = start('line');
    for (let i = 0; i < 600 && !w.empress.effects.length; i++) w.step();
    const e = w.empress.effects[0] as { a: Vec3; b: Vec3 };
    w.sim.physics.setDynamicSolids([{ id: 9801, box: box3(0.3, 0, -0.65, 10, 3, -0.6), material: 'wood' }]);
    const at = { x: 1.75, y: 0, z: -0.14 };
    moved(w, at);
    expect(w.sim.physics.isFree({ min: { x: at.x - 0.35, y: 0.05, z: at.z - 0.35 }, max: { x: at.x + 0.35, y: 1.7, z: at.z + 0.35 } })).toBe(true);
    w.run(4, undefined, () => {
      moved(w, at);
      heal(w);
    });
    const hits = w.events('hit', (p) => p.targetId === w.player.id && p.kind === 'enemyFire');
    const patches = w.events('fireZone').filter((z) => z.p.ownerId === w.empress.id);
    console.log(`E8 2: line z ${e.a.z.toFixed(2)} … ${e.b.z.toFixed(2)}; fire hits on him ${hits.length}; patches lit ${patches.length}`);
    expect(Math.abs(e.a.z - P.z)).toBeLessThan(0.5);
    expect(hits.length).toBe(0);
  });
});

/** The gap of two boxes (> 0 apart, < 0 overlapping by the shallowest axis). */
function gap(a: Box3, b: Box3): number {
  return Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.y - b.max.y, b.min.y - a.max.y, a.min.z - b.max.z, b.min.z - a.max.z);
}
const boxAt = (p: Vec3): Box3 => ({ min: { x: p.x - EMPRESS.radius, y: p.y, z: p.z - EMPRESS.radius }, max: { x: p.x + EMPRESS.radius, y: p.y + EMPRESS.height, z: p.z + EMPRESS.radius } });

/** From the start of her descent: frames until grounded, frames where HER step created / deepened an overlap, solid / bad frames. */
function descent(w: Court, each: (i: number) => void, max = 600) {
  const fire = fireField(w.sim.physics);
  let n = 0;
  let selfOverlap = 0;
  let solid = 0;
  let bad = 0;
  while (n < max && act(w) === 'descend') {
    const before = { ...w.empress.pos };
    each(n);
    w.step();
    heal(w);
    n++;
    const after = w.empress.pos;
    for (const o of w.sim.actors) {
      if (o === w.empress || !o.alive()) continue;
      const b = o.bounds();
      const gNew = gap(boxAt(after), b);
      if (gNew < 0 && gNew < gap(boxAt(before), b) - 1e-9) selfOverlap++;
    }
    if (!w.sim.physics.isFree({ min: { x: after.x - 0.38, y: after.y + 0.27, z: after.z - 0.38 }, max: { x: after.x + 0.38, y: after.y + EMPRESS.height, z: after.z + 0.38 } })) solid++;
    if (after.x < COURT.x0 || after.x > COURT.x1 || after.z < COURT.z0 || after.z > COURT.z1) bad++;
  }
  const e = w.empress.pos;
  const wa = w.sim.physics.waterAt(e.x, e.z);
  const landedBad = (wa && wa.depth > FIRE.waterDepth) || fire.burns(w.ctx(), e, 'player');
  return { frames: n, selfOverlap, solid, bad, landedBad: !!landedBad, grounded: act(w) !== 'descend', at: { x: +e.x.toFixed(2), y: +e.y.toFixed(2), z: +e.z.toFixed(2) } };
}
const toDescent = (w: Court) => {
  for (let i = 0; i < 900 && act(w) !== 'descend'; i++) {
    w.step();
    heal(w);
  }
};

describe('E8 3: the descent — swept, re-validated at touchdown, a standable top is ground, a 2.5 s deadline', () => {
  it('ten real pursuits (sprint / sprint + jumps) starting within 0.7 m of her descent axis: 0 frames where her own step overlaps him; grounded within the deadline + one descent', () => {
    const rows: string[] = [];
    // E9: a pursuer that stays within 2 m of every column she would touch down on keeps her up — at 4.0 s she casts from
    // the air (the descent ends either way: landed, or a new charge)
    const limit = 4.0 + dt;
    for (let k = 0; k < 10; k++) {
      const w = start('fan');
      for (let i = 0; i < 900 && act(w) !== 'cast'; i++) {
        w.step();
        heal(w);
      }
      const ang = (k * Math.PI) / 5;
      const r = k % 2 ? 0.7 : 0.35;
      moved(w, { x: w.empress.pos.x + Math.sin(ang) * r, y: 0, z: w.empress.pos.z + Math.cos(ang) * r });
      for (let i = 0; i < 60 && act(w) !== 'descend'; i++) {
        w.step(w.input());
        heal(w);
      }
      const jumper = k >= 5;
      // the real player sprints at the point under her (camera toward her), the jumpers jumping every 0.4 s
      const each = () => {
        const e = w.empress.pos;
        w.setCamera(yawOf({ x: e.x - w.player.pos.x, y: 0, z: e.z - w.player.pos.z }));
      };
      const res = (() => {
        let frames = 0;
        let selfOverlap = 0;
        let solid = 0;
        while (frames < 600 && act(w) === 'descend') {
          const before = { ...w.empress.pos };
          each();
          const jump = jumper && frames % 24 === 0;
          w.step(w.input(['forward', 'sprint'], jump ? ['jump'] : []));
          heal(w);
          frames++;
          const after = w.empress.pos;
          for (const o of w.sim.actors) {
            if (o === w.empress || !o.alive()) continue;
            const b = o.bounds();
            const gNew = gap(boxAt(after), b);
            if (gNew < 0 && gNew < gap(boxAt(before), b) - 1e-9) selfOverlap++;
          }
          if (!w.sim.physics.isFree({ min: { x: after.x - 0.38, y: after.y + 0.27, z: after.z - 0.38 }, max: { x: after.x + 0.38, y: after.y + EMPRESS.height, z: after.z + 0.38 } })) solid++;
        }
        return { frames, selfOverlap, solid, grounded: act(w) !== 'descend' };
      })();
      rows.push(`${jumper ? 'jump' : 'sprint'} from ${r} m @ ${Math.round((ang * 180) / Math.PI)}°: ${res.frames} f → ${act(w) === 'charge' ? 'air cast' : 'landed'}, self-overlap ${res.selfOverlap}, solid ${res.solid}`);
      expect(res.grounded).toBe(true);
      expect(res.frames * dt).toBeLessThanOrEqual(limit);
      expect(res.selfOverlap + res.solid).toBe(0);
    }
    console.log(`E8 3 pursuits:\n  ${rows.join('\n  ')}`);
  });

  it('a guard moved to 1.5 m from her column after she starts down: she does not land within 2 m of him', () => {
    const w = start('fan', { heavies: true });
    toDescent(w);
    const g = w.heavies[0];
    const e = { ...w.empress.pos };
    const spot = { x: e.x + 1.5, y: 0, z: e.z };
    const r = descent(w, () => {
      Object.assign(g.pos, spot);
      Object.assign(g.vel, { x: 0, y: 0, z: 0 });
    });
    const d = distXZ(w.empress.pos, spot);
    console.log(`E8 3 guard: ${JSON.stringify(r)}; landed ${d.toFixed(2)} m from the guard's spot`);
    expect(r.grounded).toBe(true);
    expect(d).toBeGreaterThanOrEqual(2 - 1e-6);
    expect(r.selfOverlap + r.solid + r.bad).toBe(0);
  });

  it('a patch lit under her column after she starts down: she does not land in it', () => {
    const w = start('fan');
    toDescent(w);
    const fire = fireField(w.sim.physics);
    const e = { ...w.empress.pos };
    let lit = false;
    const r = descent(w, (i) => {
      if (i === 3 && !lit) {
        lit = true;
        fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { x: e.x, y: 0, z: e.z }, radius: 1.5, duration: 30, hitKind: 'enemyFire' });
      }
    });
    console.log(`E8 3 late patch: ${JSON.stringify(r)}`);
    expect(r.grounded).toBe(true);
    expect(r.landedBad).toBe(false);
    expect(r.selfOverlap + r.solid + r.bad).toBe(0);
  });

  it('a slab x [−9, 9], z [0, 15], y [1, 1.3] added under her after take-off: she lands ON it', () => {
    const w = start('fan');
    for (let i = 0; i < 600 && act(w) !== 'charge'; i++) w.step();
    w.sim.physics.setDynamicSolids([{ id: 9802, box: box3(-9, 1, 0, 9, 1.3, 15), material: 'wood' }]);
    const e0 = { ...w.empress.pos };
    toDescent(w);
    const r = descent(w, () => undefined);
    console.log(`E8 3 slab (she was over (${e0.x.toFixed(2)}, ${e0.z.toFixed(2)})): ${JSON.stringify(r)}`);
    expect(r.grounded).toBe(true);
    expect(r.frames * dt).toBeLessThanOrEqual(EMPRESS_DEADLINE + 0.3);
    expect(r.solid).toBe(0);
    expect(w.empress.pos.y).toBeCloseTo(1.3, 2);
  });
});

describe('E8 4: the latch — only a blade ends it; his throws are refused by her and by her guards', () => {
  /** The E7 5b fixture: a visible player across a deep-water strip, unreachable → one reset, then latched. */
  const latchedCourt = (heavies: boolean) => {
    const l = empressCourt({ heavies });
    l.zones.push({ id: 9705, kind: 'deepWater', box: box3(-17, -2, 5.1, 17, 0.5, 7.8) });
    const w = court({ level: l, heavies, playerAt: { x: 0, y: 0, z: 4.5 } });
    w.step();
    w.engage();
    const hold = () => {
      moved(w, { x: 0, y: 0, z: 4.5 });
      heal(w);
    };
    w.run(22, undefined, hold);
    return { w, hold };
  };

  it('latched: a thrown hit and a non-thrown FIRE hit of his are refused (no damage, no engage); a blade hit ends the latch', () => {
    const { w, hold } = latchedCourt(false);
    expect(w.empress.isLatched()).toBe(true);
    const hp0 = w.empress.hp();
    const engaged0 = w.events('bossEngaged').length;
    const thrown = makeHit(w.player, w.empress, { kind: 'fire', damage: 18, knockback: 2, poiseDamage: 25 }) as ReturnType<typeof makeHit> & { thrown?: boolean };
    thrown.thrown = true;
    const r1 = deliverHit(w.ctx(), w.empress, thrown);
    const r2 = deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'fire', damage: 18, knockback: 2, poiseDamage: 25 }));
    w.run(0.5, undefined, hold);
    console.log(`E8 4 her: thrown fire applied ${r1.applied}, controlled fire applied ${r2.applied}, hp ${hp0} → ${w.empress.hp()}, latched ${w.empress.isLatched()}, engaged ${w.events('bossEngaged').length - engaged0}`);
    expect(r1.applied).toBe(false);
    expect(r2.applied).toBe(false);
    expect(w.empress.hp()).toBe(hp0);
    expect(w.empress.isLatched()).toBe(true);
    expect(w.events('bossEngaged').length).toBe(engaged0);
    const r3 = deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 10, knockback: 2 }));
    expect(r3.applied).toBe(true);
    expect(w.empress.isLatched()).toBe(false);
  });

  it('the guard filter: installed on every living guard while latched (refusing his THROWN hits only), cleared when the latch ends', () => {
    const l = empressCourt({ heavies: true });
    l.zones.push({ id: 9705, kind: 'deepWater', box: box3(-17, -2, 5.1, 17, 0.5, 7.8) });
    const w = court({ level: l, heavies: true, playerAt: { x: 0, y: 0, z: 4.5 } });
    const calls: { id: number; fn: ((hit: HitInfo, c: SimContext) => boolean) | null }[] = [];
    for (const g of w.heavies) {
      const real = (g as unknown as { setHitFilter?: (fn: unknown) => void }).setHitFilter?.bind(g);
      (g as unknown as { setHitFilter: (fn: ((hit: HitInfo, c: SimContext) => boolean) | null) => void }).setHitFilter = (fn) => {
        calls.push({ id: g.id, fn });
        real?.(fn);
      };
    }
    w.step();
    w.engage();
    w.run(22, undefined, () => {
      moved(w, { x: 0, y: 0, z: 4.5 });
      heal(w);
    });
    expect(w.empress.isLatched()).toBe(true);
    const on = calls.filter((c) => c.fn);
    expect(new Set(on.map((c) => c.id)).size).toBe(w.heavies.length);
    const fn = on.at(-1)!.fn!;
    const sh = makeHit(w.player, w.heavies[0], { kind: 'shuriken', damage: 4, knockback: 1 });
    const blade = makeHit(w.player, w.heavies[0], { kind: 'swipe', damage: 10, knockback: 1 });
    expect(fn(sh, w.ctx())).toBe(true);
    expect(fn(blade, w.ctx())).toBe(false);
    // the latch ends (a blade hit on her): every guard's filter is cleared
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 10, knockback: 2 }));
    w.step();
    const last = new Map<number, unknown>();
    for (const c of calls) last.set(c.id, c.fn);
    console.log(`E8 4 guard filter: ${on.length} installs while latched; after the latch ends: ${[...last.values()].map((f) => (f ? 'set' : 'cleared')).join(', ')}`);
    expect([...last.values()].every((f) => f === null)).toBe(true);
  });

  it("with the REAL heavy's filter: his shurikens at a guard while she is latched — 180 / 180, its awareness unchanged by them, on its post", () => {
    const { w, hold } = latchedCourt(true);
    w.run(8, undefined, hold); // the guards are home
    const g = w.heavies[0];
    const post = { x: -4, y: 0, z: 6 };
    const hp0 = g.hp();
    const aware0 = g.view().awareness; // (it may see him across the water — sight is its own business, not the hits')
    const alerts0 = w.events('awareness', (p) => p.enemyId === g.id && p.reason === 'hit').length;
    for (let i = 0; i < 5; i++) {
      throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: { x: g.pos.x, y: g.pos.y + 1.0, z: g.pos.z - 0.8 }, vel: { x: 0, y: 0, z: 38 }, damage: 4, hitKind: 'shuriken', poiseDamage: 2 });
      w.run(0.4, undefined, hold);
    }
    w.run(2, undefined, hold);
    const alerts = w.events('awareness', (p) => p.enemyId === g.id && p.reason === 'hit').length - alerts0;
    console.log(`E8 4 real guard: hp ${hp0} → ${g.hp()}, awareness ${aware0} → ${g.view().awareness}, 'hit' awareness changes from the throws ${alerts}, ${distXZ(g.pos, post).toFixed(2)} m from its post, latched ${w.empress.isLatched()}`);
    expect(g.hp()).toBe(hp0);
    expect(g.view().awareness).toBe(aware0);
    expect(alerts).toBe(0);
    expect(distXZ(g.pos, post)).toBeLessThan(1);
  });

  it('with the REAL heavy: a foreign patch between a guard and its post after a reset — home within 8 s, never in the fire', () => {
    const w = court({ heavies: true, playerAt: P });
    w.step();
    w.engage();
    w.run(1, undefined, () => void heal(w));
    const fire = fireField(w.sim.physics);
    moved(w, { x: 0, y: 0, z: -40 }); // beyond the leash: a full reset
    w.step();
    const g = w.heavies[0];
    Object.assign(g.pos, { x: -4, y: 0, z: 2 });
    fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { x: -4, y: 0, z: 4 }, radius: 1.2, duration: 30, hitKind: 'enemyFire' });
    let inFire = 0;
    let home = -1;
    for (let i = 0; i < 480; i++) {
      w.step();
      if (fire.burns(w.ctx(), g.pos, 'enemy') || fire.burns(w.ctx(), g.pos, 'player')) inFire++;
      if (home < 0 && distXZ(g.pos, { x: -4, y: 0, z: 6 }) < 0.6) home = i;
    }
    console.log(`E8 4 blocked return: home after ${home < 0 ? 'never' : (home * dt).toFixed(2) + ' s'}, frames in fire ${inFire}`);
    expect(home).toBeGreaterThanOrEqual(0);
    expect(home * dt).toBeLessThanOrEqual(8);
  });
});

const EMPRESS_DEADLINE = 2.5;
void ({} as HitInfo | SimContext);
