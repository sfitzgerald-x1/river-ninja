// SOL's read of #440 @ e7c68ee3 (the lead's rulings):
// (1) CLASS 2 — THE TWO-CUT HURTS EXACTLY THE WEDGE IT PUBLISHES: a feet centre inside its published 2.8 m (range + 0.4),
//     140° wedge. The reviewer's case: startCut with him 2.00 m in front, his feet centre then held at 3.02 m on the same
//     bearing through the first cut: no pip (it took one on e7c68ee3); 2.79 m: a pip.
// (2) CLASS 3 — ONE LIT PREDICATE for the fire field (shared/fire.ts `isLit`): on the step a pip first becomes possible the
//     zone's view says `lit: true`, on the step before `lit: false`; ages within 1e-9 of `dangerStart` both sides.
// (3) The fan's target marker: her view publishes castPattern 'fan' / castPhase / castT / castAim through the wind-up.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, FireZoneView, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { fireField, isLit } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
const METEOR_BURN = METEOR.burn;
import { METEOR, type Pattern } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const AT = { x: -20, z: 226 };
type Her = { force: Pattern | null; pos: Vec3; yaw: number; prevPlayerPos: unknown; act: string; startCut(ctx: SimContext): boolean; view(): { castPattern?: string; castPhase?: string; castT?: number; castAim?: number } };
function rig() {
  const L = level();
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(AT.x, AT.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: AT.x, y: gy, z: AT.z }, playerYaw: 0 });
  const E = w.empress as unknown as Her;
  const hits: { t: number; kind: string }[] = [];
  w.sim.events.on('hit', (e) => {
    const x = e as { targetId: number; attackerId?: number; kind: string; damage: number };
    if (x.targetId === w.player.id && x.attackerId === w.empress.id && x.damage > 0) hits.push({ t: w.sim.time, kind: x.kind });
  });
  const place = (p: { x: number; z: number }) => {
    Object.assign(w.player.pos, { x: p.x, y: w.sim.physics.groundHeight(p.x, p.z, 60).y, z: p.z });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    E.prevPlayerPos = { ...w.player.pos };
  };
  const step = () => {
    w.step(scriptedInput([], [], [], 0));
    (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
  };
  w.run(0.05);
  w.engage();
  return { w, E, hits, place, step };
}

describe('(1) the two-cut hurts exactly its published wedge (feet centre)', () => {
  for (const [d, want] of [
    [3.02, 0],
    [2.79, 1],
  ] as const)
    it(`startCut with him 2.00 m in front, then his feet centre held ${d} m out on the same bearing through the first cut: ${want ? 'a pip' : 'no pip'}`, { timeout: 300_000 }, () => {
      const { w, E, hits, place, step } = rig();
      for (let i = 0; i < 30; i++) step();
      const f = { x: Math.sin(E.yaw), z: Math.cos(E.yaw) };
      const o = { x: E.pos.x, z: E.pos.z };
      place({ x: o.x + f.x * 2.0, z: o.z + f.z * 2.0 });
      expect(E.startCut(w.ctx()), 'her cut started').toBe(true);
      const n0 = hits.length;
      const end = w.sim.time + EMPRESS.twoCut.telegraph + 0.1;
      while (w.sim.time < end) {
        place({ x: o.x + f.x * d, z: o.z + f.z * d });
        Object.assign(E.pos, { x: o.x, z: o.z }); // (she holds her ground: the reviewer's case measures the published radius)
        step();
      }
      const cuts = hits.slice(n0).filter((h) => h.kind === 'enemySlash').length;
      console.log(`[sol440d] two-cut, feet centre ${d} m out: ${cuts} pip(s)`);
      expect(cuts).toBe(want);
    });
});

describe('(2) one lit predicate: the view says lit on exactly the steps a pip is possible', () => {
  it("a grace patch: `lit` false on the step before its first possible pip, true on that step; isLit at dangerStart ± 1e-9", { timeout: 120_000 }, () => {
    // the predicate itself, at the tolerance
    const p = { born: 1.0, grace: 0.5 };
    expect(isLit(p, 1.5 - 2e-9)).toBe(false);
    expect(isLit(p, 1.5 - 0.5e-9)).toBe(true); // (within the field's 1e-9 tolerance: lit, as able() admits it)
    expect(isLit(p, 1.5 + 1e-9)).toBe(true);
    // in a court: a patch lit under him; per step, the view's `lit` against the first pip of that patch
    const { w, E, hits, step } = rig();
    for (let i = 0; i < 20; i++) step();
    const f = fireField(w.sim.physics);
    const id = (E as unknown as { ignite(ctx: SimContext, pos: Vec3, r: number): number | null }).ignite(w.ctx(), { ...w.player.pos }, 1.5)!;
    expect(id).not.toBeNull();
    const rows: { t: number; lit?: boolean; age: number; dangerStart?: number; pip: boolean }[] = [];
    for (let i = 0; i < 60; i++) {
      const n0 = hits.length;
      step();
      const v = f.views().find((z) => (z as { id: number }).id === id) as (FireZoneView & { id: number }) | undefined;
      if (!v) break;
      rows.push({ t: w.sim.time, lit: v.lit, age: v.age, dangerStart: v.dangerStart, pip: hits.length > n0 });
    }
    const first = rows.findIndex((r) => r.pip);
    expect(first, 'the patch burned him').toBeGreaterThan(0);
    console.log(`[sol440d] lit: step before the first pip lit=${rows[first - 1].lit} (age ${rows[first - 1].age.toFixed(12)}), the first pip's step lit=${rows[first].lit} (age ${rows[first].age.toFixed(12)}), dangerStart ${rows[first].dangerStart}`);
    expect(rows[first].lit, "lit on the step of the first pip").toBe(true);
    expect(rows[first - 1].lit, 'not lit on the step before').toBe(false);
    for (const r of rows) if (r.pip) expect(r.lit, `no pip while drawn unlit (t ${r.t.toFixed(3)})`).toBe(true);
  });
});

describe("(3) the fan's target marker: her view publishes the cast fields through the wind-up", () => {
  it("a forced fan: castPattern 'fan' with castPhase rise → charge (castT 0..1, castAim toward him), then 'release' in her cast pose", { timeout: 300_000 }, () => {
    const { w, E, step } = rig();
    E.force = 'fan';
    const phases: string[] = [];
    let aimOk = true;
    let released = false;
    for (let i = 0; i < 20 * 60 && !released; i++) {
      step();
      const v = E.view();
      if (v.castPattern === 'fan') {
        if (phases.at(-1) !== v.castPhase) phases.push(v.castPhase!);
        if (v.castT === undefined || v.castT < 0 || v.castT > 1) aimOk = false;
        if (v.castPhase === 'release') released = true;
        if (v.castPhase === 'charge' && v.castAim !== undefined) {
          const p = w.player.pos;
          const want = Math.atan2(p.x - E.pos.x, p.z - E.pos.z);
          const dYaw = Math.abs(Math.atan2(Math.sin(v.castAim - want), Math.cos(v.castAim - want)));
          if (dYaw > 0.6) aimOk = false;
        }
      }
    }
    console.log(`[sol440d] fan marker fields: phases ${phases.join(' → ')}; castT and castAim sane ${aimOk}`);
    expect(phases).toEqual(['rise', 'charge', 'release']);
    expect(aimOk).toBe(true);
  });
});
export type { Actor };
void FIXED_DT;

describe('(4) groundTellEnd: exactly one per LIT announced tell, on the step of its last possible damage; none for a cancelled one; none before its lit', () => {
  type Rec = { lit: Map<number, number>; cancelled: Set<number>; ends: { id: number; t: number; seq: number }[]; kinds: Map<number, string>; early: number; hits: { t: number; seq: number }[] };
  const watch = (w: ReturnType<typeof rig>['w']): Rec => {
    const her = w.empress.id;
    const r: Rec = { lit: new Map(), cancelled: new Set(), ends: [], kinds: new Map(), early: 0, hits: [] };
    let seq = 0;
    w.sim.events.on('hit', (e) => {
      const x = e as { attackerId?: number; kind: string };
      if (x.attackerId === her && x.kind === 'enemyFire') r.hits.push({ t: w.sim.time, seq: ++seq });
    });
    w.sim.events.on('groundTell', (e) => void (e.ownerId === her && e.tellId !== undefined && r.kinds.set(e.tellId, e.kind)));
    w.sim.events.on('groundTellLit', (e) => void (e.ownerId === her && r.lit.set(e.tellId, w.sim.time)));
    w.sim.events.on('groundTellCancel', (e) => void (e.ownerId === her && r.cancelled.add(e.tellId)));
    w.sim.events.on('groundTellEnd', (e) => {
      if (e.ownerId !== her) return;
      if (!r.lit.has(e.tellId)) r.early++;
      r.ends.push({ id: e.tellId, t: w.sim.time, seq: ++seq });
    });
    return r;
  };
  const check = (r: Rec, now: number, last: (kind: string, litT: number) => number | null) => {
    let ok = 0;
    for (const [id, t0] of r.lit) {
      const kind = r.kinds.get(id)!;
      const want = last(kind, t0);
      const mine = r.ends.filter((e) => e.id === id);
      if (want === null || now < want + 0.1) continue; // (still live at the run's end)
      expect(mine.length, `${kind} ${id}: one end`).toBe(1);
      expect(Math.abs(mine[0].t - want), `${kind} ${id}: its end on the step of its last possible damage (${want.toFixed(3)} s)`).toBeLessThanOrEqual(1e-6);
      ok++;
    }
    // the ORDER on the retiring step (contract): the end after every damage check and application of hers on that step
    for (const e of r.ends) expect(r.hits.some((h) => Math.abs(h.t - e.t) < 1e-9 && h.seq > e.seq), `end of ${e.id}: no fire hit of hers after it on its step`).toBe(false);
    for (const id of r.cancelled) expect(r.ends.some((e) => e.id === id), `cancelled ${id}: no end`).toBe(false);
    expect(r.early, 'no end before its lit').toBe(0);
    return ok;
  };
  // the step grid: the first step START at or after `t` (steps start at multiples of FIXED_DT here)
  const stepAtOrAfter = (t: number) => Math.ceil((t - 1e-9) / FIXED_DT) * FIXED_DT;
  for (const pat of ['ring', 'line'] as Pattern[])
    it(`her ${pat}s forced 25 s: each lit one ends once, on the step of its last possible damage`, { timeout: 300_000 }, () => {
      const { w, E, step } = rig();
      E.force = pat;
      const r = watch(w);
      while (w.sim.time < 25) step();
      const ok = check(r, w.sim.time, (kind, t0) => (kind === 'fireRing' ? stepAtOrAfter(t0 + EMPRESS.ring.closeTime) : kind === 'fireLine' ? t0 : null));
      console.log(`[sol440d] ${pat}: ${ok} lit, each ended once on time; ${r.cancelled.size} cancelled, none ended`);
      expect(ok).toBeGreaterThan(1);
    });
  it("the meteor: its end on the step of its burn's last possible tick (the next step would expire it)", { timeout: 300_000 }, () => {
    const L0 = level();
    void L0;
    const { w, step, place } = rig();
    // up onto the second plinth's deck: she marks it
    const PL = { x: -28.75, z: 225.75 };
    let top = 0;
    for (const s0 of w.sim.level.solids as { box: { min: Vec3; max: Vec3 } }[]) if (PL.x >= s0.box.min.x && PL.x <= s0.box.max.x && PL.z >= s0.box.min.z && PL.z <= s0.box.max.z) top = Math.max(top, s0.box.max.y);
    const r = watch(w);
    const stay = () => {
      Object.assign(w.player.pos, { x: PL.x, y: top, z: PL.z });
      w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    };
    void place;
    while (w.sim.time < 30 && ![...r.kinds.values()].includes('meteor')) {
      stay();
      step();
    }
    while (w.sim.time < 40) step();
    const ok = check(r, w.sim.time, (kind, t0) => (kind === 'meteor' ? stepAtOrAfter(t0 + METEOR_BURN) - FIXED_DT : null));
    console.log(`[sol440d] meteor: ${ok} lit, each ended once on its burn's last possible step`);
    expect(ok).toBeGreaterThan(0);
  });
  it("hit-stop (Sol: the ring's last damaging step at 5.640 s against its nominal 5.633 s): the end comes on the step it is dropped, off the 1/60 grid", { timeout: 300_000 }, () => {
    const { w, E, step } = rig();
    E.force = 'ring';
    const r = watch(w);
    let shifted = false;
    let dropT = -1;
    const her = w.empress as unknown as { effects: { kind: string }[] };
    while (w.sim.time < 12 && dropT < 0) {
      const lit = [...r.lit.entries()].find(([id]) => r.kinds.get(id) === 'fireRing');
      // a hit-stop-length step in the ring's closing: the step grid moves off 1/60 (as Sol's 5.640 against 5.633)
      if (lit && !shifted && w.sim.time > lit[1] + 0.5) {
        w.sim.step(scriptedInput([], [], [], 0), 0.007);
        shifted = true;
        continue;
      }
      const had = her.effects.some((e) => e.kind === 'ring');
      const t = w.sim.time;
      step();
      if (lit && shifted && had && !her.effects.some((e) => e.kind === 'ring')) dropT = t;
    }
    const lit = [...r.lit.entries()].find(([id]) => r.kinds.get(id) === 'fireRing')!;
    const end = r.ends.find((e) => e.id === lit[0]);
    console.log(`[sol440d] hit-stop: ring lit ${lit[1].toFixed(4)}, nominal close ${(lit[1] + EMPRESS.ring.closeTime).toFixed(4)}, dropped on the step at ${dropT.toFixed(4)}, end at ${end?.t.toFixed(4)}`);
    expect(shifted).toBe(true);
    expect(end, 'its end').toBeTruthy();
    expect(Math.abs(end!.t - dropT), 'the end on the step it is dropped (its last damage check)').toBeLessThanOrEqual(1e-9);
    expect(dropT, 'that step starts at or after the nominal close').toBeGreaterThanOrEqual(lit[1] + EMPRESS.ring.closeTime - 1e-9);
  });
});
