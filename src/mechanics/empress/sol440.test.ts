// SOL's review of #440 (the Empress's fairness build, 702ca838): three promises pinned. Each case fails on 702ca838.
// (1) NOTHING OF HERS LANDS INSIDE AN OPENING (her counter included), and the meteor gives one too.
// (2) ONE RULE FOR EVERY AREA: a body is hurt only when its FEET CENTRE is inside the shape she PUBLISHED — probed from both
//     sides of each published edge (the lane, the ring's band, the meteor's mark).
// (3) A RESET DUE ON A TICK RESOLVES BEFORE ANY DAMAGE OF HERS THAT TICK: his respawn on a line's ignition tick takes no
//     pip, and the line's tell is cancelled, not delivered.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { EMPRESS } from '../shared/tuning';
import type { Pattern } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
type Her = { force: Pattern | null; windowUntil: number; windowFrom: number; pos: Vec3; yaw: number; prevPlayerPos: unknown; tellLog: { id: number; how: string }[]; meteorState(): { box: Box3; impactAt: number } | null };
type Tell = { id: number; kind: string; at: number; a: Vec3; b?: Vec3; radius?: number; halfWidth?: number; box?: Box3 };
const AT = { x: -20, z: 226 };
const PLINTH = { x: -28.75, z: 225.75 }; // the second plinth's deck (a top she marks)

function rig(at = AT) {
  const L = level();
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y: gy, z: at.z }, playerYaw: 0 });
  const E = w.empress as unknown as Her;
  const tells: Tell[] = [];
  w.sim.events.on('groundTell', (e) => {
    if (e.ownerId !== w.empress.id || e.tellId === undefined) return;
    tells.push({ id: e.tellId, kind: e.kind, at: (e.startTime ?? w.sim.time) + (e.dangerStart ?? 0), a: { ...e.a }, b: e.b && { ...e.b }, radius: e.radius, halfWidth: e.halfWidth, box: e.box && { min: { ...e.box.min }, max: { ...e.box.max } } });
  });
  const hits: { t: number; kind: string; applied: boolean }[] = [];
  w.sim.events.on('hit', (e) => {
    const x = e as { targetId: number; attackerId?: number; kind: string; damage: number };
    if (x.targetId === w.player.id && x.attackerId === w.empress.id) hits.push({ t: w.sim.time, kind: x.kind, applied: x.damage > 0 });
  });
  const heal = () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
  const place = (p: { x: number; z: number }, y?: number) => {
    Object.assign(w.player.pos, { x: p.x, y: y ?? w.sim.physics.groundHeight(p.x, p.z, 60).y, z: p.z });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    E.prevPlayerPos = { ...w.player.pos }; // (a placement, not a respawn)
  };
  const step = () => {
    w.step(scriptedInput([], [], [], 0));
    heal();
  };
  w.run(0.05);
  w.engage();
  return { w, E, tells, hits, place, step, heal };
}

describe('SOL #440 (1): nothing of hers lands inside an opening', () => {
  for (const pat of ['ring', 'fan'] as Pattern[])
    it(`after her ${pat}: a player standing in front of her, doing nothing, takes nothing until the opening ends`, { timeout: 300_000 }, () => {
      const { w, E, hits, place, step } = rig();
      E.force = pat;
      for (let i = 0; i < 20 * 60 && !(E.windowUntil > w.sim.time); i++) step();
      expect(E.windowUntil > w.sim.time, 'her opening came').toBe(true);
      E.force = null;
      const from = E.windowFrom, until = E.windowUntil;
      const f = { x: Math.sin(E.yaw), z: Math.cos(E.yaw) };
      place({ x: E.pos.x + f.x * 1.8, z: E.pos.z + f.z * 1.8 });
      const n0 = hits.length;
      while (w.sim.time < until + 1.5) step();
      const inside = hits.slice(n0).filter((h) => h.t >= from - 1e-9 && h.t < until - 1e-9);
      const after = hits.slice(n0).filter((h) => h.t >= until - 1e-9);
      console.log(`[sol440] (1) ${pat}: opening ${from.toFixed(2)}–${until.toFixed(2)} s; her hits inside ${inside.map((h) => `${h.kind} +${(h.t - from).toFixed(2)}`).join(', ') || 'none'}; after it ${after.length}`);
      expect(inside, 'her hits inside the opening').toEqual([]);
      expect(after.length, 'her counter still answers once the opening ends').toBeGreaterThan(0);
    });
  it('the meteor resolves into an opening: she is still and reachable after its impact', { timeout: 300_000 }, () => {
    const L0 = rig(PLINTH);
    const { w, E, step } = L0;
    let impact = -1;
    for (let i = 0; i < 20 * 60 && impact < 0; i++) {
      const m = E.meteorState();
      step();
      if (m && !E.meteorState()) impact = w.sim.time;
    }
    expect(impact, 'a meteor fell').toBeGreaterThan(0);
    let opened = -1;
    // (the impact's own step began one tick before the time read after it: the opening may start on that step)
    if (E.windowUntil > w.sim.time && E.windowFrom >= impact - 1 / 60 - 1e-9) opened = E.windowFrom;
    for (let i = 0; i < 3 * 60 && opened < 0; i++) {
      step();
      if (E.windowUntil > w.sim.time && E.windowFrom >= impact - 1 / 60 - 1e-9) opened = E.windowFrom;
    }
    console.log(`[sol440] (1) meteor: impact ${impact.toFixed(2)} s, her opening from ${opened >= 0 ? opened.toFixed(2) : '—'}`);
    expect(opened, 'an opening after the meteor').toBeGreaterThanOrEqual(impact - 1 / 60 - 1e-9);
    expect(opened - impact, 'the opening follows the impact itself (her feet already on the floor), not a later cast').toBeLessThan(1.0);
  });
});

/** Distance (XZ) from p to the segment a–b. */
function segDist(a: Vec3, b: Vec3, p: { x: number; z: number }): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

describe("SOL #440 (2): a body is hurt only with its feet centre inside the published shape — each edge from both sides", () => {
  for (const side of [-1, 1])
    it(`the lane: feet centre 0.03 m ${side < 0 ? 'inside' : 'outside'} its published half-width`, { timeout: 300_000 }, () => {
      const { w, E, tells, hits, place, step } = rig();
      E.force = 'line';
      for (let i = 0; i < 20 * 60 && !tells.some((t) => t.kind === 'fireLine'); i++) step();
      E.force = null;
      const t = tells.find((x) => x.kind === 'fireLine')!;
      const hw = t.halfWidth!;
      // across the lane at its middle, on the far side from her
      const m = { x: (t.a.x + t.b!.x) / 2, z: (t.a.z + t.b!.z) / 2 };
      const L = Math.hypot(t.b!.x - t.a.x, t.b!.z - t.a.z);
      const n = { x: -(t.b!.z - t.a.z) / L, z: (t.b!.x - t.a.x) / L };
      const off = hw + side * 0.03;
      const p = { x: m.x + n.x * off, z: m.z + n.z * off };
      const n0 = hits.length;
      while (w.sim.time < t.at + 0.4) {
        place(p);
        step();
      }
      const got = hits.slice(n0).filter((h) => h.kind === 'enemyFire').length;
      console.log(`[sol440] (2) lane: published half-width ${hw.toFixed(2)} m; feet at ${segDist(t.a, t.b!, p).toFixed(3)} m: ${got} hit(s)`);
      expect(got, side < 0 ? 'hurt inside the published lane' : 'never hurt outside the published lane').toBe(side < 0 ? 1 : 0);
    });
  for (const side of [-1, 1])
    it(`the ring: feet centre 0.03 m ${side < 0 ? 'inside' : 'outside'} its published radius (its reach is capped at the radius: the hurt footprint is the disc it sweeps)`, { timeout: 300_000 }, () => {
      const { w, E, tells, hits, place, step } = rig();
      E.force = 'ring';
      for (let i = 0; i < 20 * 60 && !tells.some((t) => t.kind === 'fireRing'); i++) step();
      E.force = null;
      const t = tells.find((x) => x.kind === 'fireRing')!;
      const edge = t.radius!; // (the contract: every reach sample is capped at `radius`; nothing beyond it is ever live)
      // away from her, on the open side: the direction from her to the centre
      const d0 = Math.hypot(t.a.x - E.pos.x, t.a.z - E.pos.z) || 1;
      const u = { x: (t.a.x - E.pos.x) / d0, z: (t.a.z - E.pos.z) / d0 };
      const r = edge + side * 0.03;
      const p = { x: t.a.x + u.x * r, z: t.a.z + u.z * r };
      const n0 = hits.length;
      while (w.sim.time < t.at + 0.5) {
        place(p);
        step();
      }
      const got = hits.slice(n0).filter((h) => h.kind === 'enemyFire').length;
      console.log(`[sol440] (2) ring: published radius ${edge.toFixed(2)} m (band half-width ${t.halfWidth!.toFixed(2)}); feet at ${r.toFixed(2)} m: ${got} hit(s)`);
      expect(got, side < 0 ? 'hurt inside the published band' : 'never hurt outside the published band').toBe(side < 0 ? 1 : 0);
    });
  for (const side of [-1, 1])
    it(`the meteor's mark: feet centre 0.03 m ${side < 0 ? 'inside' : 'outside'} its published box`, { timeout: 300_000 }, () => {
      const { w, tells, hits, place, step } = rig(PLINTH);
      for (let i = 0; i < 20 * 60 && !tells.some((t) => t.kind === 'meteor'); i++) step();
      const t = tells.find((x) => x.kind === 'meteor')!;
      const B = t.box!;
      // beside the mark's +x edge, at its middle, at the top's height (held there through the impact)
      const p = { x: B.max.x + side * 0.03, z: (B.min.z + B.max.z) / 2 };
      const n0 = hits.length;
      while (w.sim.time < t.at + 0.1) {
        place(p, B.max.y);
        step();
      }
      const got = hits.slice(n0).filter((h) => h.kind === 'enemyFire').length;
      console.log(`[sol440] (2) meteor: published box x ${B.min.x.toFixed(2)}…${B.max.x.toFixed(2)}; feet at x ${p.x.toFixed(2)}: ${got} hit(s) at the impact`);
      expect(got, side < 0 ? 'struck inside the published mark' : 'never struck outside the published mark').toBe(side < 0 ? 1 : 0);
    });
});

describe('SOL #440 (3): a reset due on a tick resolves before any damage of hers that tick', () => {
  it("his respawn on a line's ignition tick: no pip that tick, and its tell is cancelled, not delivered", { timeout: 300_000 }, () => {
    const rows: string[] = [];
    let exercised = 0;
    for (const k of [-1, 0]) {
      const { w, E, tells, hits, place, step } = rig();
      E.force = 'line';
      for (let i = 0; i < 20 * 60 && !tells.some((t) => t.kind === 'fireLine'); i++) step();
      E.force = null;
      const t = tells.find((x) => x.kind === 'fireLine')!;
      const L = Math.hypot(t.b!.x - t.a.x, t.b!.z - t.a.z);
      const u = { x: (t.b!.x - t.a.x) / L, z: (t.b!.z - t.a.z) / L };
      // in the lane, 7 m from its far end
      const p1 = { x: t.b!.x - u.x * 15, z: t.b!.z - u.z * 15 };
      const p2 = { x: t.b!.x - u.x * 7.5, z: t.b!.z - u.z * 7.5 };
      while (w.sim.time < t.at + k / 60 - 1e-9) {
        place(p1);
        step();
      }
      const before = E.tellLog.filter((l) => l.id === t.id).map((l) => l.how);
      if (before.length) {
        rows.push(`${k}: already ${before.join(',')}`);
        continue;
      }
      // the respawn: he reappears 7.5 m along the lane (a jump past respawnJump), on this very tick
      Object.assign(w.player.pos, { x: p2.x, y: w.sim.physics.groundHeight(p2.x, p2.z, 60).y, z: p2.z });
      const n0 = hits.length;
      step();
      const onTick = hits.slice(n0).filter((h) => h.kind === 'enemyFire').length;
      for (let i = 0; i < 60; i++) step();
      const how = E.tellLog.filter((l) => l.id === t.id).map((l) => l.how);
      rows.push(`${k}: pips on the reset tick ${onTick}; its tell ${how.join(',') || 'unsettled'}`);
      exercised++;
      expect(onTick, `k ${k}: no pip on the reset tick`).toBe(0);
      expect(how, `k ${k}: its tell is cancelled once, never delivered`).toEqual(['cancel']);
    }
    console.log(`[sol440] (3) ${rows.join(' · ')}`);
    expect(exercised).toBeGreaterThan(0);
  });
});
void EMPRESS;

describe('SOL #440 (3b): every tell she publishes with litEvent is settled by exactly ONE event — groundTellLit or groundTellCancel', () => {
  it('ring, line and meteor through a 40 s fight each: published = lit + cancelled, none twice; each groundTellLit comes on the step its danger starts', { timeout: 300_000 }, () => {
    const rows: string[] = [];
    for (const [what, at] of [['ring', AT], ['line', AT], ['meteor', PLINTH]] as const) {
      const { w, E, step } = rig(at);
      if (what !== 'meteor') E.force = what;
      const pub = new Map<number, number>(); // tellId → its danger start
      const settled = new Map<number, string[]>();
      const late: string[] = [];
      w.sim.events.on('groundTell', (e) => {
        if (e.ownerId === w.empress.id && e.litEvent && e.tellId !== undefined) pub.set(e.tellId, (e.startTime ?? w.sim.time) + (e.dangerStart ?? 0));
      });
      w.sim.events.on('groundTellLit', (e) => {
        if (e.ownerId !== w.empress.id) return;
        settled.set(e.tellId, [...(settled.get(e.tellId) ?? []), 'lit']);
        const due = pub.get(e.tellId);
        if (due === undefined || Math.abs(w.sim.time - due) > 1 / 60 + 1e-6) late.push(`${e.tellId}: lit at ${w.sim.time.toFixed(3)} s, its danger at ${due?.toFixed(3)}`);
      });
      w.sim.events.on('groundTellCancel', (e) => {
        if (e.ownerId === w.empress.id) settled.set(e.tellId, [...(settled.get(e.tellId) ?? []), 'cancel']);
      });
      // a fight: he stands, is healed, and is moved off once a minute (a few resets / leash exits in it)
      for (let i = 0; i < 40 * 60; i++) step();
      E.force = null;
      for (let i = 0; i < 4 * 60; i++) step();
      let lit = 0, cancelled = 0, twice = 0, live = 0;
      for (const id of pub.keys()) {
        const s = settled.get(id) ?? [];
        if (s.length > 1) twice++;
        else if (s[0] === 'lit') lit++;
        else if (s[0] === 'cancel') cancelled++;
        else live++;
      }
      rows.push(`${what}: published ${pub.size} = lit ${lit} + cancelled ${cancelled} + live ${live}; twice ${twice}; off its danger tick ${late.length}`);
      expect(twice, `${what}: settled twice`).toBe(0);
      expect(late, `${what}: groundTellLit on its danger step`).toEqual([]);
      expect(lit + cancelled + live).toBe(pub.size);
      expect(lit, `${what}: some lit`).toBeGreaterThan(0);
    }
    console.log(`[sol440] (3b) ${rows.join(' · ')}`);
  });
});

describe("SOL #440 re-read (1): the meteor's opening opens on its impact step, and no burn of hers hurts him inside it", () => {
  it('after a meteor: no cast begins on the impact step, the opening starts at the impact, and standing back on the burning top inside the opening costs nothing', { timeout: 300_000 }, () => {
    const { w, E, hits, place, step } = rig(PLINTH);
    const H = E as unknown as Her & { debug(): { act: string } };
    let impact = -1;
    let box: Box3 | null = null;
    for (let i = 0; i < 20 * 60 && impact < 0; i++) {
      const m = E.meteorState();
      if (m) box = m.box;
      step();
      if (m && !E.meteorState()) impact = w.sim.time;
    }
    expect(impact, 'a meteor fell').toBeGreaterThan(0);
    const actAtImpact = H.debug().act;
    const from = E.windowFrom, until = E.windowUntil;
    // back onto the struck top's middle, held there through the opening (after the burn's own 0.5 s grace)
    const top = { x: (box!.min.x + box!.max.x) / 2, z: (box!.min.z + box!.max.z) / 2 };
    const n0 = hits.length;
    const acts = new Set<string>();
    while (w.sim.time < until - 1e-9) {
      if (w.sim.time >= impact + 0.55) place(top, box!.max.y);
      step();
      acts.add(H.debug().act);
    }
    const burnsInside = hits.slice(n0).filter((h) => h.t < until - 1e-9 && h.kind === 'enemyFire').length;
    console.log(`[sol440] re-read (1): impact ${impact.toFixed(3)} s, her act then '${actAtImpact}', opening ${from.toFixed(3)}–${until.toFixed(3)} s, her acts in it ${[...acts].join(',')}, burns on him inside it ${burnsInside}`);
    expect(Math.abs(from - impact), 'the opening starts on the impact step (its step began one tick before the time read after it)').toBeLessThanOrEqual(1 / 60 + 1e-6);
    expect(['rise', 'charge', 'cast', 'dash'].includes(actAtImpact), `no new action on the impact step (${actAtImpact})`).toBe(false);
    expect(burnsInside, 'no burn of hers inside her opening').toBe(0);
  });
});

describe('SOL #440 re-read (2): a resume replaces her with the same owner id — her tell ids never repeat', () => {
  it('the real replacement (retire, remove, a fresh Empress with the same spawn): every (ownerId, tellId) is published once and settled once', { timeout: 300_000 }, async () => {
    const { createDragonEmpress } = await import('./empress');
    const { w, E, step } = rig();
    const pub: string[] = [];
    const settled = new Map<string, string[]>();
    w.sim.events.on('groundTell', (e) => e.tellId !== undefined && pub.push(`${e.ownerId}:${e.tellId}`));
    w.sim.events.on('groundTellLit', (e) => settled.set(`${e.ownerId}:${e.tellId}`, [...(settled.get(`${e.ownerId}:${e.tellId}`) ?? []), 'lit']));
    w.sim.events.on('groundTellCancel', (e) => settled.set(`${e.ownerId}:${e.tellId}`, [...(settled.get(`${e.ownerId}:${e.tellId}`) ?? []), 'cancel']));
    E.force = 'ring';
    // her first ring's warning, then the resume replaces her mid-warning (its tell cancelled)
    for (let i = 0; i < 20 * 60 && !pub.length; i++) step();
    const old = w.empress as unknown as { retire(ctx: unknown): void; id: number };
    old.retire(w.ctx());
    w.sim.actors.splice(w.sim.actors.indexOf(w.empress as never), 1);
    const spawn = w.sim.level.spawns.enemies.find((s) => s.id === old.id)!;
    const fresh = createDragonEmpress({ ...spawn, pos: { ...spawn.pos } }, w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.add(fresh);
    (fresh as unknown as { force: Pattern | null }).force = 'ring';
    for (let i = 0; i < 2; i++) step();
    fresh.notice(w.ctx(), { ...w.player.pos }, 'sight');
    for (let i = 0; i < 20 * 60 && pub.length < 3; i++) step();
    const dup = pub.filter((k, i) => pub.indexOf(k) !== i);
    const twice = [...settled].filter(([, v]) => v.length > 1).map(([k, v]) => `${k}: ${v.join(',')}`);
    console.log(`[sol440] re-read (2): published ${pub.join(' ')}; settled twice ${twice.join(' · ') || 'none'}`);
    expect(pub.length, 'the successor published tells').toBeGreaterThanOrEqual(2);
    expect(dup, 'no (ownerId, tellId) published twice').toEqual([]);
    expect(twice, 'none settled twice').toEqual([]);
  });
});
