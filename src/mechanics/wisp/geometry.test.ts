// WISPS — the review of 9310edb: (1) a mark resolves only by the wisp's own update; a hit on the contact tick processed
// before that update cancels it; (2) THE ONE PREDICATE chargeIsClear: the cut's whole wedge on free court floor and the
// body swept clear along the whole lane — checked here against an INDEPENDENT dense checker (the reviewer's semantics:
// every solid by its box, wedge points on a 31 × 81 polar grid, the lane in 0.035 m sub-steps) in his journey court.
import { describe, expect, it } from 'vitest';
import type { GameEvents, HitInfo, InputState, Level } from '../../core/contract';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { distXZ, forwardFromYaw, type Box3, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent';
import { deliverHit, makeHit } from '../shared/damage';
import { aimedAt } from '../ronin/bots';
import { setupReal } from '../ronin/testkit';
import { chargeIsClear, ghostMove, ghostSpotOk, isWisp, WISP, type WispActor } from './wisp';

const Q = scriptedInput([]);
const levels = new Map<number, Level>();
function court(seed: number, px = 46, pz = 499) {
  const l0 = levels.get(seed) ?? buildJourney(seed);
  levels.set(seed, l0);
  const boss = l0.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
  const f = l0.forts.find((q) => q.id === boss.fortId)!;
  const escorts = l0.spawns.enemies.filter((e) => e.groupId === boss.groupId && e.class === 'phantom');
  const w = setupReal([boss, ...escorts], { x: px, y: boss.pos.y + 0.01, z: pz }, { ...l0, forts: [f] });
  const gates = new GateController(w.sim, { swing: true });
  const p = w.player as unknown as { health: { hp: number; max: number } };
  p.health.max = 6;
  p.health.hp = 6;
  const step = (i: InputState = Q) => {
    p.health.hp = p.health.max;
    w.step(i);
    gates.step();
  };
  const place = (x: number, z: number) => {
    const y = w.ctx().physics.groundHeight(x, z, boss.pos.y + 1.2).y + 0.001;
    w.player.teleport({ x, y, z }, w.ctx(), 0);
  };
  const seal = f.sealInside ?? f.bounds;
  return { ...w, f, boss, gates, step, place, seal, wisps: () => w.sim.actors.filter(isWisp) as WispActor[] };
}
type Court = ReturnType<typeof court>;
const hush = (c: Court) => ((c.ronin as unknown as { cooldown: number }).cooldown = 1e5);
function toBeat(c: Court) {
  c.step();
  c.ronin.notice(c.ctx(), { ...c.player.pos }, 'hit');
  expect(c.ronin.debugBeat(c.ctx())).toBe(true);
}
function until<T>(c: Court, read: () => T | undefined, max = 900): T {
  for (let i = 0; i < max; i++) {
    const a = read();
    if (a !== undefined) return a;
    hush(c);
    c.step();
  }
  throw new Error('state not reached');
}

/** THE INDEPENDENT CHECKER (the reviewer's semantics): a published charge a → b along `yaw` — its wedge (31 radii × 81
 *  angles) inside the seal box, on floor within 0.8 m of b, in no solid's BOX between b + 0.8 and b + its height; its
 *  lane in 0.035 m sub-steps: its 0.35 m body box (from hover clearance up) in no solid's box. Returns the faults. */
function dense(c: Court, a: Vec3, b: Vec3, yaw: number): string[] {
  const out: string[] = [];
  const ph = c.ctx().physics;
  const solids = () => [...c.sim.level.solids, ...ph.dynamicSolids()];
  const inSeal = (p: Vec3) => p.x >= c.seal.min.x && p.x <= c.seal.max.x && p.z >= c.seal.min.z && p.z <= c.seal.max.z;
  const R = WISP.charge.radius;
  const half = (WISP.charge.halfAngleDeg * Math.PI) / 180;
  const near = solids().filter((s) => s.box.max.x > b.x - R - 0.2 && s.box.min.x < b.x + R + 0.2 && s.box.max.z > b.z - R - 0.2 && s.box.min.z < b.z + R + 0.2);
  for (let ri = 0; ri <= 30; ri++)
    for (let i = 0; i <= 80; i++) {
      const th = yaw + (2 * i / 80 - 1) * half;
      const p = { x: b.x + Math.sin(th) * (R * ri) / 30, y: b.y, z: b.z + Math.cos(th) * (R * ri) / 30 };
      if (!inSeal(p)) out.push(`wedge outside the seal at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
      const g = ph.groundHeight(p.x, p.z, b.y + 0.8001);
      if (!Number.isFinite(g.y) || Math.abs(g.y - b.y) > 0.8001) out.push(`wedge off the floor at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
      const s = near.find((q) => p.x > q.box.min.x && p.x < q.box.max.x && p.z > q.box.min.z && p.z < q.box.max.z && q.box.min.y <= b.y + WISP.height && q.box.max.y > b.y + 0.8 + 1e-7);
      if (s) out.push(`wedge in ${s.tag ?? 'a solid'} ${s.id} at ${p.x.toFixed(3)},${p.z.toFixed(3)}`);
      if (ri === 0) break;
    }
  const len = distXZ(a, b);
  const f = forwardFromYaw(yaw);
  let gy = a.y;
  for (let d = 0; d <= len + 1e-6; d += 0.035) {
    const x = a.x + f.x * Math.min(d, len);
    const z = a.z + f.z * Math.min(d, len);
    const g = ph.groundHeight(x, z, gy + 0.85);
    const y = Number.isFinite(g.y) ? g.y : gy;
    if (!inSeal({ x, y, z })) out.push(`lane outside the seal at ${x.toFixed(2)},${z.toFixed(2)}`);
    const s = solids().find((q) => q.box.max.y > y + 0.80001 && q.box.min.y < y + WISP.height - 0.05 && q.box.min.x < x + 0.34999 && q.box.max.x > x - 0.34999 && q.box.min.z < z + 0.34999 && q.box.max.z > z - 0.34999);
    if (s) {
      out.push(`lane body clips ${s.tag ?? 'a solid'} ${s.id} at ${x.toFixed(3)},${z.toFixed(3)}`);
      break;
    }
    gy = y;
  }
  return out;
}

describe('WISPS — the review of 9310edb', () => {
  it('ITEM 1: a sword kill on the contact tick (the hit processed before the wisp\'s update) CANCELS the mark; the tick either side: exactly one of {cut delivered, mark cancelled} — never neither', () => {
    const seen = new Map<number, string>();
    for (let k = 2; k <= 7; k++) {
      const c = court(1);
      c.step();
      for (const i of [0, 1]) (c.phantoms[i] as unknown as { die(x: unknown, s: boolean): void }).die(c.ctx(), false);
      toBeat(c);
      const a = until(c, () => c.wisps().find((x) => x.currentSeq() === 'hover'));
      c.place(45.6, 500.5);
      const g = c.ctx().physics.groundHeight(45.6, 492.3, c.boss.pos.y + 1.2);
      Object.assign(a.pos, { x: 45.6, y: g.y, z: 492.3 });
      const m = until(c, () => (a.currentSeq() === 'windup' ? a.tell() ?? undefined : undefined));
      const cancels: number[] = [];
      const swipes: number[] = [];
      let hitTick = -1;
      c.sim.events.on('groundTellCancel', (e: GameEvents['groundTellCancel']) => e.ownerId === a.id && e.tellId === m.tellId && cancels.push(c.sim.time));
      c.sim.events.on('swipe', (e: GameEvents['swipe']) => e.ownerId === a.id && swipes.push(c.sim.time));
      c.sim.events.on('hit', (e: GameEvents['hit']) => e.targetId === a.id && e.attackerId === c.player.id && hitTick < 0 && (hitTick = c.sim.time));
      const dueTick = Math.ceil((m.at + m.dangerStart) * 60 - 1e-8);
      const pressAt = (dueTick - k) / 60;
      let pressed = false;
      for (let n = 0; n < 200; n++) {
        if (!pressed && c.sim.time >= pressAt - 1e-8) {
          c.place(m.b.x + 0.52, m.b.z + 1.1);
          pressed = true;
          c.step(aimedAt(c.player, a, [], ['attack']));
        } else {
          hush(c);
          c.step();
        }
      }
      const rel = hitTick < 0 ? 'no hit' : String(Math.round(hitTick * 60) - dueTick);
      // the invariant on every run: the mark is either delivered (its one cut) or cancelled — exactly one
      expect(cancels.length + swipes.length, `press ${k} ticks before: hit at ${rel}`).toBe(1);
      if (rel === '0') {
        expect(cancels.length).toBe(1);
        expect(swipes.length).toBe(0);
      }
      if (!seen.has(Number(rel))) seen.set(Number(rel), `${cancels.length ? 'cancelled' : 'cut'}`);
    }
    // the reviewer's ordering (a real sword hit on the contact tick, before the wisp's update) and the tick before it
    expect(seen.get(0)).toBe('cancelled');
    expect(seen.get(-1)).toBe('cancelled');
    // the tick AFTER the contact (no sword timing lands exactly there: a direct hit): the cut was delivered, no cancel
    {
      const c = court(1);
      c.step();
      for (const i of [0, 1]) (c.phantoms[i] as unknown as { die(x: unknown, s: boolean): void }).die(c.ctx(), false);
      toBeat(c);
      const a = until(c, () => c.wisps().find((x) => x.currentSeq() === 'hover'));
      c.place(45.6, 500.5);
      const g = c.ctx().physics.groundHeight(45.6, 492.3, c.boss.pos.y + 1.2);
      Object.assign(a.pos, { x: 45.6, y: g.y, z: 492.3 });
      const m = until(c, () => (a.currentSeq() === 'windup' ? a.tell() ?? undefined : undefined));
      const cancels: number[] = [];
      const swipes: number[] = [];
      c.sim.events.on('groundTellCancel', (e: GameEvents['groundTellCancel']) => e.ownerId === a.id && e.tellId === m.tellId && cancels.push(c.sim.time));
      c.sim.events.on('swipe', (e: GameEvents['swipe']) => e.ownerId === a.id && swipes.push(c.sim.time));
      const dueTick = Math.ceil((m.at + m.dangerStart) * 60 - 1e-8);
      while (Math.round(c.sim.time * 60) < dueTick + 1) {
        hush(c);
        c.step();
      }
      expect(swipes.length).toBe(1);
      deliverHit(c.ctx(), a, makeHit(c.player, a, { kind: 'swipe' as HitInfo['kind'], damage: 10, heavy: false, knockback: 0 }));
      expect(a.currentSeq()).toBe('dissolve');
      expect(cancels.length).toBe(0);
    }
  }, 120_000);

  it('ITEM 2: the reviewer\'s native cases are refused — the two wedges in the temple wall, the clipped lanes, and the swept-body clips between clear endpoints', () => {
    // [seed, a.x, a.y, a.z, b.x, b.z, yaw] — from its bank (published by 9310edb)
    const tells: [number, number, number, number, number, number, number][] = [
      [1, 44.147, 52, 498.7364, 54.7794, 500.0967, 1.443548], [1, 44.4989, 52, 497.8364, 54.841, 500.0029, 1.36429],
      [2, 40.6623, 52, 501.7831, 45.9956, 510.0605, 0.57237], [2, 44.3858, 52, 503.2176, 39.4641, 508.8171, -0.721057],
      [2, 46.889, 52, 502.0268, 40.1537, 500.0808, -1.852071], [3, 48.7678, 52, 500.2245, 42.4029, 509.575, -0.597656],
      [3, 44.2381, 52, 505.675, 44.0391, 498.1957, -3.115001], [3, 48.7673, 52, 500.2238, 42.5029, 509.4437, -0.596794],
      [3, 45.7658, 52, 505.0205, 44.7692, 497.9505, -3.001542], [3, 48.7829, 52, 500.2402, 42.2418, 509.5612, -0.611901],
      [1, 45.6064, 52, 502.4258, 52.2753, 497.8498, 2.172169], [1, 49.521, 52, 505.2441, 48.15, 501.3768, -2.800891],
      [2, 44.2135, 52, 505.6153, 47.9487, 501.1679, 2.443005], [2, 46.4943, 52, 505.5288, 44.1185, 498.0207, -2.835128],
      [1, 56.3535, 52, 507.9093, 47.736, 511.169, -1.209165], [1, 42.4573, 52, 501.4552, 39.4417, 504.7385, -0.74293],
    ];
    // [seed, from.x, y, from.z, to.x, to.z] — actual steps whose body clipped a pillar / wall corner between clear ends
    const clips: [number, number, number, number, number, number][] = [
      [1, 43.27538, 52, 504.48598, 43.31899, 504.46153], [2, 48.68282, 52, 505.24962, 48.63608, 505.26739],
      [3, 48.67052, 52, 505.24387, 48.63878, 505.28251], [2, 56.35167, 52, 500.28818, 56.33845, 500.23996],
      [3, 56.36833, 52, 500.26232, 56.32446, 500.23834], [2, 48.64038, 52, 505.28314, 48.66768, 505.24125],
      [1, 56.35353, 52, 507.90932, 56.10411, 508.00367], [3, 48.68594, 52, 500.24261, 48.64346, 500.26899],
      [3, 48.7677534346423, 52, 500.22449015822997, 48.617698507339064, 500.44493205511696],
    ];
    for (const seed of [1, 2, 3]) {
      const c = court(seed);
      toBeat(c); // (his wards up, as in the fight)
      for (let i = 0; i < 30; i++) c.step();
      for (const t of tells.filter((q) => q[0] === seed)) {
        const a = { x: t[1], y: t[2], z: t[3] };
        expect(chargeIsClear(c.ctx(), c.ronin, a, t[6], distXZ(a, { x: t[4], y: 52, z: t[5] })), `tell from ${a.x},${a.z}`).toBeNull();
      }
      for (const q of clips.filter((x) => x[0] === seed)) expect(ghostMove(c.ctx(), c.ronin, { x: q[1], y: q[2], z: q[3] }, q[4], q[5]), `step from ${q[1]},${q[3]}`).toBeNull();
    }
  }, 120_000);

  it('ITEM 2, THE TABLE: his journey court on seeds 1–3, charges sampled along every wall, round every object in the court and in every corner: every charge chargeIsClear accepts passes the independent dense checker (0 wedge points in a solid or off the floor or outside the seal, 0 swept-body clips)', () => {
    let candidates = 0;
    let accepted = 0;
    const faults: string[] = [];
    for (const seed of [1, 2, 3]) {
      const c = court(seed);
      toBeat(c);
      for (let i = 0; i < 30; i++) c.step();
      const s = c.seal;
      const y0 = c.boss.pos.y;
      const starts: Vec3[] = [];
      // along every wall (0.4 / 0.8 / 1.2 m in from the seal's face), every 0.75 m
      for (const inset of [0.4, 1.0, 1.8]) {
        for (let x = s.min.x + inset; x <= s.max.x - inset; x += 1.5) starts.push({ x, y: y0, z: s.min.z + inset }, { x, y: y0, z: s.max.z - inset });
        for (let z = s.min.z + inset; z <= s.max.z - inset; z += 1.5) starts.push({ x: s.min.x + inset, y: y0, z }, { x: s.max.x - inset, y: y0, z });
      }
      // round every solid inside the court (plinths, pillars, decks, graves, the temple's walls): rings at 0.5–1.5 m
      const inside = c.sim.level.solids.filter((q) => q.box.max.x > s.min.x && q.box.min.x < s.max.x && q.box.max.z > s.min.z && q.box.min.z < s.max.z);
      for (const q of inside) {
        const cx = (q.box.min.x + q.box.max.x) / 2;
        const cz = (q.box.min.z + q.box.max.z) / 2;
        const hx = (q.box.max.x - q.box.min.x) / 2;
        const hz = (q.box.max.z - q.box.min.z) / 2;
        if (hx > 6 || hz > 6) continue; // (the court's floor slab / big walls are covered by the wall pass)
        for (const d of [0.5, 1.2])
          for (let k = 0; k < 6; k++) {
            const th = (k / 6) * 2 * Math.PI;
            starts.push({ x: cx + Math.sin(th) * (hx + d), y: y0, z: cz + Math.cos(th) * (hz + d) });
          }
      }
      for (const [x, z] of [
        [s.min.x, s.min.z],
        [s.max.x, s.min.z],
        [s.max.x, s.max.z],
        [s.min.x, s.max.z],
      ])
        for (const d of [0.6, 1.0, 1.5, 2.2]) starts.push({ x: x + Math.sign(46 - x) * d, y: y0, z: z + Math.sign(505 - z) * d });
      for (const st of starts) {
        const g = c.ctx().physics.groundHeight(st.x, st.z, y0 + 1.2);
        if (!Number.isFinite(g.y)) continue;
        const a = { x: st.x, y: g.y, z: st.z };
        if (!ghostSpotOk(c.ctx(), c.ronin, a)) continue;
        for (let k = 0; k < 8; k++)
          for (const len of [3.5, 7, 10.5]) {
            const yaw = ((k + 0.37 * seed) / 8) * 2 * Math.PI;
            candidates++;
            const b = chargeIsClear(c.ctx(), c.ronin, a, yaw, len);
            if (!b) continue;
            accepted++;
            for (const f of dense(c, a, b, yaw)) faults.push(`seed ${seed} from ${a.x.toFixed(2)},${a.z.toFixed(2)} yaw ${yaw.toFixed(2)} len ${len}: ${f}`);
          }
      }
    }
    console.log(`TABLE candidates ${candidates} accepted ${accepted} faults ${faults.length}`);
    for (const f of faults.slice(0, 12)) console.log('FAULT', f);
    expect(faults.slice(0, 5)).toEqual([]);
    expect(candidates).toBeGreaterThanOrEqual(2000);
    expect(accepted).toBeGreaterThan(200);
  }, 900_000); // (the Lead's CI margin: 57 s here at one worker, 102 s for the file at two; a CI runner 2.2–2.6× slower)
});

export const _unused: Box3 | null = null;
