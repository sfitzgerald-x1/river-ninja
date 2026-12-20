// WISPS (the Lead's ruled kit): the count (the dead escorts rise after his breath, a free one if none is dead, a later
// kill rises 3 s after it, each once, ≤ maxAlive at once), every rise marked first, the MARKED CHARGE (a harmless dash,
// one live cut tick, only inside the drawn wedge, called off by a kill before it lights), its place among his attacks
// (never during his string, feint or beat), their end (his death, a disengage, the player's death) and that they are
// never a kill.
import { describe, expect, it } from 'vitest';
import type { HitInfo, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { deliverHit, makeHit } from '../shared/damage';
import { RONIN_AI } from '../ronin/ronin';
import { at, engage, graveyard, roninSpawns, setupReal, type World } from '../ronin/testkit';
import { ghostSpotOk, WISP, WispActor } from './wisp';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
type Tell = { kind: string; ownerId: number; a: { x: number; y: number; z: number }; b?: { x: number; y: number; z: number }; radius?: number; halfAngleDeg?: number; halfWidth?: number; duration: number; dangerStart?: number; tellId?: number; yaw?: number; startTime?: number };

/** A real player standing at (0, 0, −2); the Ronin (and `phantoms` escorts) engaged; `kill` escorts dead before his half.
 *  Then the real BEAT: a hit in his recovery takes him to exactly half. Returns at the beat's first tick. */
function toBeat(phantoms = 0, kill = 0) {
  const w = setupReal(roninSpawns(phantoms), at(0, 0, -2), graveyard(), 0);
  w.run(0.05);
  engage(w);
  const r = w.ronin;
  const ctx = () => w.ctx();
  for (let k = 0; k < kill; k++) (w.phantoms[k] as unknown as { die(c: SimContext, silent: boolean): void }).die(ctx(), false);
  const tells: (Tell & { t: number })[] = [];
  const cancels: { ownerId: number; tellId: number; t: number }[] = [];
  const dmg: { t: number; amount: number }[] = [];
  const hits: { attackerId: number; targetId: number; killed: boolean; t: number }[] = [];
  w.sim.events.on('groundTell', (e) => tells.push({ ...(e as unknown as Tell), t: w.sim.time }));
  w.sim.events.on('groundTellCancel', (e) => cancels.push({ ...e, t: w.sim.time }));
  w.sim.events.on('playerDamaged', (e) => dmg.push({ t: w.sim.time, amount: e.amount }));
  w.sim.events.on('hit', (e) => hits.push({ attackerId: e.attackerId, targetId: e.targetId, killed: e.killed, t: w.sim.time }));
  const rh = (r as unknown as { health: { hp: number; max: number } }).health;
  rh.hp = rh.max * 0.55;
  if (!r.debugStartAttack('step', ctx())) throw new Error('no step-strike');
  for (let i = 0; i < steps(3) && r.debug().state !== 'recover'; i++) w.step();
  const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
  ph.hp = ph.max;
  dmg.length = 0;
  deliverHit(ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 500, poiseDamage: 0, heavy: false, knockback: 3 }));
  if (r.debug().state !== 'beat') throw new Error('no beat');
  const beatAt = w.sim.time;
  const wisps = () => w.sim.actors.filter((a): a is WispActor => a instanceof WispActor);
  return { w, r, tells, cancels, dmg, hits, beatAt, wisps, wispTells: () => tells.filter((t) => t.kind === 'wispStrike'), rises: () => tells.filter((t) => t.kind === 'wispRise') };
}
/** Keep the player at full health and his Ronin from acting (the wisp's own tests): the Ronin's step-strikes cost pips
 *  the wisp tests do not measure. */
function healEachStep(w: World): void {
  const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
  ph.hp = ph.max;
}
const ARM = RONIN_AI.beat.time + RONIN_AI.beat.breath;

describe('WISPS: THE COUNT', () => {
  it('NONE DEAD: one FREE wisp rises once the breath is over — its rise marked (a 1.0 m disc) 1.2 s before it can act; untouchable while its presence is below 0.5', () => {
    const s = toBeat(0, 0);
    for (let i = 0; i < steps(ARM) - 1; i++) s.w.step();
    expect(s.wisps().length).toBe(0);
    for (let i = 0; i < 3 && !s.wisps().length; i++) s.w.step();
    expect(s.wisps().length).toBe(1);
    expect(s.rises().length).toBe(1);
    const rise = s.rises()[0];
    expect(rise.radius).toBe(WISP.rise.markRadius);
    expect(rise.duration).toBe(WISP.rise.time);
    // (the beat's 60th tick ends it; the breath is his cooldown from that tick: the rises begin with his first attack's chance)
    expect(rise.t - s.beatAt).toBeGreaterThanOrEqual(ARM - DT - 1e-9);
    s.w.step();
    const wsp = s.wisps()[0];
    expect(wsp.view().ninjaClass).toBe('wisp');
    expect(wsp.view().summonedBy).toBe(s.r.id);
    expect(wsp.fromPhantom).toBeNull();
    // the rise: untouchable below presence 0.5, never acting (no charge) before WISP.rise.time
    for (let i = 0; wsp.currentSeq() === 'rise'; i++) {
      const pres = wsp.view().presence ?? 1;
      const res = deliverHit(s.w.ctx(), wsp, makeHit(s.w.player, wsp, { kind: 'shuriken' as HitInfo['kind'], damage: 1, heavy: false, knockback: 0 }));
      if (pres < 0.5 - 1e-9) expect(res.applied).toBe(false);
      if (res.applied) break;
      s.w.step();
      expect(s.wispTells().length).toBe(0);
    }
    expect(distXZ(rise.a, s.w.player.pos)).toBeGreaterThanOrEqual(WISP.coven.minFromPlayer - 1e-6);
  });

  it('TWO DEAD BEFORE HIS HALF: both rise after the breath, in turn, 0.75 s apart, from where they fell', () => {
    const s = toBeat(3, 2);
    const fell = [{ ...s.w.phantoms[0].pos }, { ...s.w.phantoms[1].pos }];
    for (let i = 0; i < steps(ARM + 1.5); i++) {
      healEachStep(s.w);
      s.w.step();
    }
    const rises = s.rises();
    expect(rises.length).toBe(2);
    expect(rises[1].t - rises[0].t).toBeCloseTo(WISP.coven.spacing, 6);
    for (const r of rises) expect(Math.min(...fell.map((f) => distXZ(f, r.a)))).toBeLessThan(0.01);
    expect(s.r.coven.stats.free).toBe(0);
  });

  it('AT MOST maxAlive AT ONCE: three dead → two rise, the third waits until one is gone; with maxAlive 1, one at a time', () => {
    for (const max of [2, 1]) {
      const s = toBeat(3, 3);
      s.r.coven.maxAlive = max;
      for (let i = 0; i < steps(ARM + 4); i++) {
        healEachStep(s.w);
        s.w.step();
        expect(s.r.coven.active().length).toBeLessThanOrEqual(max);
      }
      expect(s.rises().length).toBe(max);
      // kill one: the next rises (≥ spacing later)
      const first = s.wisps().find((x) => x.alive())!;
      deliverHit(s.w.ctx(), first, makeHit(s.w.player, first, { kind: 'swipe' as HitInfo['kind'], damage: 10, heavy: false, knockback: 0 }));
      for (let i = 0; i < steps(1.5); i++) {
        healEachStep(s.w);
        s.w.step();
      }
      expect(s.rises().length).toBe(max + 1);
    }
  });

  it('A LATER KILL rises 3.0 s after its death; the free wisp counted as the FIRST phantom killed after it (≤ 3 a fight)', () => {
    const s = toBeat(3, 0);
    for (let i = 0; i < steps(ARM + 0.1); i++) s.w.step();
    expect(s.rises().length).toBe(1); // the free one
    const kill = (k: number) => (s.w.phantoms[k] as unknown as { die(c: SimContext, silent: boolean): void }).die(s.w.ctx(), false);
    kill(0); // credited to the free wisp: no rise
    for (let i = 0; i < steps(4); i++) {
      healEachStep(s.w);
      s.w.step();
    }
    expect(s.rises().length).toBe(1);
    // free the slot count (maxAlive 2 leaves room): the second kill rises 3.0 s after it
    kill(1);
    const killedAt = s.w.sim.time;
    for (let i = 0; i < steps(3.2); i++) {
      healEachStep(s.w);
      s.w.step();
    }
    expect(s.rises().length).toBe(2);
    expect(s.rises()[1].t - killedAt).toBeGreaterThanOrEqual(WISP.coven.laterDelay - DT - 1e-9);
    expect(s.rises()[1].t - killedAt).toBeLessThanOrEqual(WISP.coven.laterDelay + DT + 1e-9);
  });
});

/** Up to a wisp's first charge tell (the Ronin kept from attacking: his cooldown pinned). */
function toCharge(phantoms = 0, kill = 0) {
  const s = toBeat(phantoms, kill);
  // (his cooldown pinned, and his body kept out of the wisp's lane: a body in the lane stops a dash, its own test below)
  const hold = () => {
    (s.r as unknown as { cooldown: number }).cooldown = 99;
    if (s.r.debug().state === 'idle') Object.assign(s.r.pos, { x: 13, z: 13 });
  };
  for (let i = 0; i < steps(ARM + 8) && !s.wispTells().length; i++) {
    hold();
    healEachStep(s.w);
    s.w.step();
  }
  const tell = s.wispTells()[0];
  if (!tell) throw new Error('no charge');
  return { ...s, tell, hold };
}

describe('WISPS: THE MARKED CHARGE', () => {
  it('its windup publishes the lane a → b (b 1.2 m short of the player) and the cut wedge at b, dangerStart = windup + dash + 5 ticks (never under 1.0 s); NO damage on any dash tick; the cut lands on its one live tick, only from dangerStart', () => {
    const s = toCharge();
    const t = s.tell;
    const wsp = s.wisps()[0];
    expect(t.ownerId).toBe(wsp.id);
    expect(t.b).toBeDefined();
    const len = distXZ(t.a, t.b!);
    expect(len).toBeGreaterThanOrEqual(WISP.charge.minLen - 1e-6);
    expect(len).toBeLessThanOrEqual(WISP.charge.maxLen + 1e-6);
    expect(distXZ(t.b!, s.w.player.pos)).toBeCloseTo(WISP.charge.short, 1);
    expect(t.radius).toBe(WISP.charge.radius);
    expect(t.halfAngleDeg).toBe(WISP.charge.halfAngleDeg);
    expect(t.halfWidth).toBe(WISP.radius);
    expect(t.tellId).toBeGreaterThan(0);
    expect(t.dangerStart).toBeCloseTo(Math.max(WISP.charge.windup + len / WISP.charge.speed + WISP.charge.plantTicks * DT, WISP.charge.minWarning), 9);
    expect(t.dangerStart).toBeGreaterThanOrEqual(1.0 - 1e-9);
    // a player standing still: no pip before dangerStart; exactly one at the cut
    s.dmg.length = 0;
    const end = t.t + t.dangerStart! + 0.5;
    while (s.w.sim.time < end) {
      s.hold();
      s.w.step();
    }
    expect(s.dmg.length).toBe(1);
    expect(s.dmg[0].amount).toBe(WISP.charge.damage);
    expect(s.dmg[0].t).toBeGreaterThanOrEqual(t.t + t.dangerStart! - 1e-9);
    expect(s.dmg[0].t).toBeLessThanOrEqual(t.t + t.dangerStart! + WISP.charge.holdMax + DT + 1e-9);
    expect(wsp.stats.landed).toBe(1);
  });

  it('a WALK begun 0.4 s into the windup clears the drawn wedge: no pip', () => {
    const s = toCharge();
    const t = s.tell;
    const yaw = Math.atan2(t.b!.x - t.a.x, t.b!.z - t.a.z) + Math.PI / 2; // sideways to the lane
    while (s.w.sim.time < t.t + 0.4) {
      s.hold();
      s.w.step();
    }
    s.dmg.length = 0;
    while (s.w.sim.time < t.t + t.dangerStart! + 0.5) {
      s.hold();
      s.w.step(scriptedInput(['forward'], [], [], yaw));
    }
    expect(s.dmg.length).toBe(0);
  });

  it('A BODY IN THE LANE stops the dash (it passes through nobody); the cut lands from the stop, never beyond the drawn wedge', () => {
    const s = toCharge();
    const t = s.tell;
    const wsp = s.wisps()[0];
    // the Ronin (a body) put in the middle of the lane once the dash starts
    while (wsp.currentSeq() === 'windup') {
      s.hold();
      s.w.step();
    }
    const mid = { x: (t.a.x + t.b!.x) / 2, y: 0, z: (t.a.z + t.b!.z) / 2 };
    Object.assign(s.r.pos, mid);
    s.dmg.length = 0;
    let minGap = Infinity;
    while (s.w.sim.time < t.t + t.dangerStart! + 0.5) {
      (s.r as unknown as { cooldown: number }).cooldown = 99;
      Object.assign(s.r.pos, mid);
      s.w.step();
      minGap = Math.min(minGap, distXZ(wsp.pos, s.r.pos));
    }
    expect(minGap).toBeGreaterThanOrEqual(WISP.radius + 0.35 - 0.05);
    expect(distXZ(wsp.pos, t.b!)).toBeGreaterThan(1);
    // the player stands where he stood: inside the drawn wedge, but not inside the stop's — nothing lands
    expect(s.dmg.length).toBe(0);
  });

  it('a SHURIKEN in the windup dissolves it and calls the charge off (groundTellCancel with its tellId, strictly before it lights); nothing lands', () => {
    const s = toCharge();
    const wsp = s.wisps()[0];
    s.hold();
    s.w.step();
    const res = deliverHit(s.w.ctx(), wsp, makeHit(s.w.player, wsp, { kind: 'shuriken' as HitInfo['kind'], damage: 1, heavy: false, knockback: 0 }));
    expect(res.applied).toBe(true);
    expect(res.killed).toBe(false); // never a kill
    expect(s.cancels).toEqual([{ ownerId: wsp.id, tellId: s.tell.tellId!, t: s.w.sim.time }]);
    expect(s.w.sim.time).toBeLessThan(s.tell.t + s.tell.dangerStart!);
    s.dmg.length = 0;
    for (let i = 0; i < steps(2); i++) {
      s.hold();
      s.w.step();
    }
    expect(s.dmg.length).toBe(0);
    expect(s.wisps().length).toBe(0); // dissolved and gone
    expect(wsp.stats.killedBy).toBe('shuriken');
  });

  it('its END (b) is never a forbidden place: in his court, clear of his gate, on real ground, no hazard — over 30 s of charges', () => {
    const s = toBeat(3, 3);
    const hold = () => ((s.r as unknown as { cooldown: number }).cooldown = 99);
    for (let i = 0; i < steps(ARM + 30); i++) {
      hold();
      healEachStep(s.w);
      s.w.step();
    }
    expect(s.wispTells().length).toBeGreaterThan(3);
    const host = s.r;
    for (const t of s.wispTells()) {
      expect(t.dangerStart!).toBeGreaterThanOrEqual(1.0 - 1e-9); // the wedge on the ground ≥ 1.0 s before it can hurt
      expect(host.wispInCourt(t.b!)).toBe(true);
      expect(ghostSpotOk(s.w.ctx(), host, t.b!)).toBe(true);
    }
  });

  it('one wisp winds up or dashes at a time', () => {
    const s = toBeat(3, 3);
    const hold = () => ((s.r as unknown as { cooldown: number }).cooldown = 99);
    for (let i = 0; i < steps(ARM + 25); i++) {
      hold();
      healEachStep(s.w);
      s.w.step();
      expect(s.wisps().filter((x) => x.charging()).length).toBeLessThanOrEqual(1);
    }
  });
});

describe('WISPS AND HIS ATTACKS', () => {
  it('no windup starts while his string or feint is live or during the beat; no wisp cut lands within the slash spacing of one of his', () => {
    const s = toBeat(3, 3);
    const quietTicks: number[] = [];
    const cuts: { t: number; owner: number }[] = [];
    s.w.sim.events.on('swipe', (e) => cuts.push({ t: s.w.sim.time, owner: e.ownerId }));
    for (let i = 0; i < steps(ARM + 40); i++) {
      healEachStep(s.w);
      const before = s.wispTells().length;
      s.w.step();
      // (he updates before his wisps each step: his state after the step is what the wisp saw when it decided)
      if (s.wispTells().length > before && s.r.wispQuiet()) quietTicks.push(i);
    }
    expect(quietTicks).toEqual([]);
    const his = cuts.filter((c) => c.owner === s.r.id).map((c) => c.t);
    const theirs = cuts.filter((c) => c.owner !== s.r.id && c.owner !== s.w.player.id).map((c) => c.t);
    for (const t of theirs) for (const h of his) expect(Math.abs(t - h)).toBeGreaterThanOrEqual(0.25 - 1e-9);
  });
});

describe('WISPS: THEIR END', () => {
  it('his DEATH dissolves every wisp (no corpse; a charge not lit is called off)', () => {
    const s = toBeat(3, 2);
    for (let i = 0; i < steps(ARM + 2); i++) {
      healEachStep(s.w);
      s.w.step();
    }
    expect(s.r.coven.active().length).toBe(2);
    (s.r as unknown as { health: { hp: number } }).health.hp = 0;
    (s.r as unknown as { die(c: SimContext): void }).die(s.w.ctx());
    for (let i = 0; i < steps(WISP.dissolve + 0.1); i++) s.w.step();
    expect(s.wisps().length).toBe(0);
  });
  it('his DISENGAGE (the player dead) dissolves them and forgets the count', () => {
    const s = toBeat(3, 2);
    for (let i = 0; i < steps(ARM + 2); i++) {
      healEachStep(s.w);
      s.w.step();
    }
    expect(s.r.coven.active().length).toBe(2);
    const ph = s.w.player as unknown as { receiveHit(h: unknown, c: unknown): void; maxHp(): number };
    ph.receiveHit(makeHit({ id: 9999, pos: at(30, 0, 30) }, s.w.player, { kind: 'enemySlash', damage: 99, heavy: false, knockback: 0 }), s.w.ctx());
    for (let i = 0; i < steps(1); i++) s.w.step();
    expect(s.r.coven.active().length).toBe(0);
    expect(s.r.coven.armed()).toBe(false);
  });
  it('NEVER A KILL: a hit that dissolves a wisp reports killed: false', () => {
    const s = toBeat(0, 0);
    for (let i = 0; i < steps(ARM + WISP.rise.time + 0.2); i++) {
      healEachStep(s.w);
      s.w.step();
    }
    const wsp = s.wisps()[0];
    expect(wsp.alive()).toBe(true);
    s.hits.length = 0;
    deliverHit(s.w.ctx(), wsp, makeHit(s.w.player, wsp, { kind: 'swipe' as HitInfo['kind'], damage: 10, heavy: false, knockback: 0 }));
    expect(s.hits.filter((h) => h.targetId === wsp.id).map((h) => h.killed)).toEqual([false]);
    expect(wsp.alive()).toBe(false);
  });
  it('a REAL THROWN SHURIKEN at a risen wisp hits it and dissolves it (it has a body while it can be hit)', () => {
    const s = toBeat(0, 0);
    for (let i = 0; i < steps(ARM + WISP.rise.time + 0.3); i++) {
      healEachStep(s.w);
      (s.r as unknown as { cooldown: number }).cooldown = 99;
      s.w.step();
    }
    const wsp = s.wisps()[0];
    expect(wsp.alive()).toBe(true);
    const p = s.w.player;
    let hit = false;
    s.w.sim.events.on('hit', (e) => {
      if (e.targetId === wsp.id && e.kind === 'shuriken') hit = true;
    });
    for (let i = 0; i < steps(1.5) && !hit; i++) {
      (s.r as unknown as { cooldown: number }).cooldown = 99;
      const yaw = Math.atan2(wsp.pos.x - p.pos.x, wsp.pos.z - p.pos.z);
      const inp = scriptedInput([], i === 0 ? ['throw'] : [], [], yaw);
      const c = { x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z };
      inp.cameraPos = { x: c.x - Math.sin(yaw) * 3, y: c.y + 1, z: c.z - Math.cos(yaw) * 3 };
      const t = { x: wsp.pos.x, y: wsp.pos.y + 1.0, z: wsp.pos.z };
      const d = { x: t.x - inp.cameraPos.x, y: t.y - inp.cameraPos.y, z: t.z - inp.cameraPos.z };
      const l = Math.hypot(d.x, d.y, d.z);
      inp.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
      s.w.step(inp);
    }
    expect(hit).toBe(true);
    expect(wsp.alive()).toBe(false);
    expect(wsp.stats.killedBy).toBe('shuriken');
  });
  it('the bench switch: coven.on false — no wisp ever rises', () => {
    const s = toBeat(3, 3);
    s.r.coven.on = false;
    for (let i = 0; i < steps(ARM + 5); i++) {
      healEachStep(s.w);
      s.w.step();
    }
    expect(s.rises().length).toBe(0);
  });
});
