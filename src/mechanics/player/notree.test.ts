// NOTREE (user: "Drop tree climbing: trees are scenery you collide with at the base"): a solid tagged 'trunk' is
// collision only — no climb, ledge grab, mantle, vault, wall run, cling or wall jump; it deflects like a stem; its top is
// not a standing place (a 1.8 m stump is never a launch beside every tree).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const ATTACHED = new Set(['wallRun', 'wallSlide', 'ledgeHang', 'mantle', 'climb']);
/** The world's new trunk: a short column at the base (1.8 m, radius r), not climbable. */
const column = (r = 0.25, h = 1.8, climbable = false): Solid =>
  ({ id: 7001, box: box3(-r, 0, -r, r, h, r), material: 'wood', shape: 'cylinder', tag: 'trunk', ...(climbable ? { climbable: true } : {}) }) as Solid;

/** Sprint at the column from `yaw`, Space `jumpAt` m from its axis (null: never), a double jump `dj` ticks later. */
function attempt(solids: Solid[], yaw: number, jumpAt: number | null, dj: number | null) {
  const r = rig({ x: -Math.sin(yaw) * 9, y: 0, z: -Math.cos(yaw) * 9 }, { yaw, level: flatLevel(solids) });
  const seen = new Set<string>();
  let vault = false;
  let peak = 0;
  let stoodOnTop = 0;
  let jumped = -1;
  const top = solids.length ? solids[0].box.max.y : 0;
  for (let i = 0; i < 150; i++) {
    const d = Math.hypot(r.p.pos.x, r.p.pos.z);
    const press = jumped < 0 && jumpAt !== null && r.p.body.grounded && d <= jumpAt;
    if (press) jumped = i;
    const second = dj !== null && jumped >= 0 && i === jumped + dj;
    const held = jumped >= 0 && r.p.vel.y > 0;
    r.step({ yaw, down: held || press || second ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press || second ? ['jump'] : [] });
    seen.add(r.p.body.mode);
    vault ||= (r.p.body as unknown as { vaulting: boolean }).vaulting;
    peak = Math.max(peak, r.p.pos.y);
    if (solids.length && r.p.body.grounded && r.p.pos.y >= top - 0.05 && Math.hypot(r.p.pos.x, r.p.pos.z) < 0.6) stoodOnTop++;
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  }
  return { seen, vault, peak, stoodOnTop };
}

describe('NOTREE: a trunk column is collision only', () => {
  it('8 directions × 5 jump distances (and a double jump): never attached, never a vault, never standing on its top, no height from it', () => {
    for (let k = 0; k < 8; k++) {
      const yaw = (k * Math.PI) / 4;
      for (const jumpAt of [0.8, 1.4, 2.2, 3.2, 4.4])
        for (const dj of [null, 14]) {
          const a = attempt([column()], yaw, jumpAt, dj);
          const label = `yaw ${k * 45}° jump at ${jumpAt} m dj ${dj}`;
          expect([...a.seen].filter((m) => ATTACHED.has(m)), label).toEqual([]);
          expect(a.vault, label).toBe(false);
          expect(a.stoodOnTop, label).toBe(0);
          const free = attempt([], yaw, jumpAt, dj);
          expect(a.peak, label).toBeLessThanOrEqual(free.peak + 0.05); // (the column adds no height)
        }
    }
  });
  it('a plain sprint at the column (no jump): no vault, no mantle — he collides and slides round it', () => {
    for (let k = 0; k < 8; k++) {
      const a = attempt([column()], (k * Math.PI) / 4, null, null);
      expect([...a.seen].filter((m) => ATTACHED.has(m))).toEqual([]);
      expect(a.vault).toBe(false);
      expect(a.peak).toBeLessThan(0.1);
    }
  });
  it('dropped onto the column\u2019s top: he is not grounded there and slides off within 0.5 s', () => {
    const r = rig({ x: 0, y: 2.2, z: 0 }, { yaw: 0, settle: 0, level: flatLevel([column(0.3)]) } as never);
    let onTop = 0;
    let off = -1;
    for (let i = 0; i < 60; i++) {
      r.step({ yaw: 0 });
      if (r.p.body.grounded && r.p.pos.y > 1.7) onTop++;
      if (off < 0 && r.p.pos.y < 0.1 && r.p.body.grounded) off = i;
    }
    expect(onTop).toBe(0);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThanOrEqual(30);
  });
  it('an old-style tall CLIMBABLE trunk (0.7 m, 8 m, tag trunk): a jump at it never climbs, grabs or mantles', () => {
    const tall = { id: 7002, box: box3(-0.35, 0, -0.35, 0.35, 8, 0.35), material: 'wood', climbable: true, tag: 'trunk' } as Solid;
    for (let k = 0; k < 8; k++)
      for (const jumpAt of [1.0, 2.0]) {
        const a = attempt([tall], (k * Math.PI) / 4, jumpAt, 14);
        expect([...a.seen].filter((m) => ATTACHED.has(m)), `yaw ${k * 45}° jump at ${jumpAt}`).toEqual([]);
      }
  });
});

// ---------------------------------------------------------------------------------------- review of 9bfd4d0
declare const process: { env: Record<string, string | undefined> };
const box = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' }) as Solid;
const trunkAt = (id: number, x: number, z: number, r = 0.3, y0 = 0, h = 1.8): Solid =>
  ({ id, box: box3(x - r, y0, z - r, x + r, y0 + h, z + r), material: 'wood', shape: 'cylinder', tag: 'trunk' }) as Solid;

/** The reviewer's flight (flight.cjs / bound.cjs): a deck (top `deck`) to z 0, a pit, the far deck from z `gap`; trunks
 *  planted in the pit with their tops at the deck's height. Sprint from z −9, jump at z ≥ 0.85 (k 0), double at `dj`,
 *  air dash at `dash`, Space held while rising. True when he stands on the far deck. */
function fly(gap: number, Z: number[], dj: number, dash: number, deck = 1.8) {
  const solids = [box(1, -4, 0, -15, 4, deck, 0), box(2, -5, 0, gap, 5, deck, gap + 20), ...Z.map((z, i) => trunkAt(10 + i, 0, z, 0.3, deck - 1.8))];
  const r = rig({ x: 0, y: deck, z: -9 }, { yaw: 0, settle: 5, level: flatLevel(solids) } as never);
  let jt = -1;
  let prevJump = false;
  for (let i = 0; i < 195; i++) {
    if (jt < 0 && r.p.pos.z >= 0.85) jt = i;
    const k = jt < 0 ? -999 : i - jt;
    const j = k === 0 || k === dj || r.p.body.mode === 'ledgeHang';
    const d = k === dash;
    const held = r.p.vel.y > 0 && prevJump;
    const down: ('forward' | 'sprint' | 'jump' | 'dodge')[] = ['forward', 'sprint'];
    if (j || held) down.push('jump');
    if (d) down.push('dodge');
    const pressed: ('jump' | 'dodge')[] = [];
    if (j) pressed.push('jump');
    if (d) pressed.push('dodge');
    r.step({ yaw: 0, down, pressed });
    prevJump = down.includes('jump');
    if (jt >= 0 && k > 0 && r.p.body.grounded) return r.p.pos.z > gap && r.p.pos.y >= deck - 0.01;
    if (r.p.pos.y < deck - 2 && r.p.body.mode !== 'mantle' && r.p.body.mode !== 'ledgeHang') return false;
  }
  return false;
}
/** The largest gap (of `gaps`) any of the 114 jump / dash pairs crosses. */
function longest(gaps: number[], Z: number[]) {
  let best = 0;
  for (const gap of gaps) {
    let ok = false;
    for (let dj = 38; dj < 57 && !ok; dj++) for (const dash of [63, 70, 75, 80, 85, 90]) if (fly(gap, Z, dj, dash)) { ok = true; break; }
    if (ok) best = Math.max(best, gap);
  }
  return best;
}
describe('NOTREE review (1): a trunk top is no distance source', () => {
  it('the 114 jump / dash pairs: with one or three planted trunks no crossing is longer than the best without + 0.3 m', { timeout: 600_000 }, () => {
    const gaps = process.env.MEASURE ? [24, 24.5, 25, 25.5, 26, 26.5, 27] : [24.5, 25, 26, 27];
    const none = longest(gaps, []);
    const one = longest(gaps, [9.9]);
    const three = longest(gaps, [9.9, 10.5, 11.1]);
    console.info(`NOTREE distance: no trunk ${none} m, one trunk ${one} m, three trunks ${three} m`);
    expect(one).toBeLessThanOrEqual(none + 0.3);
    expect(three).toBeLessThanOrEqual(none + 0.3);
  });
});

describe('NOTREE review (2): never stuck on a top — off within 0.5 s, alive, hurt or dead', () => {
  function offTop(solids: Solid[], state: 'free' | 'hurt' | 'dead' = 'free') {
    const r = rig({ x: 0, y: 2.2, z: 0 }, { yaw: 0, settle: 0, level: flatLevel(solids) } as never);
    (r.p as unknown as { autoRespawn: boolean }).autoRespawn = false;
    let landed = -1;
    let last = -1;
    for (let i = 0; i < 120; i++) {
      if (i === 2 && state !== 'free')
        r.p.receiveHit({ attackerId: 66, kind: 'enemySlash', damage: state === 'dead' ? 99 : 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.p.pos }, heavy: true }, r.sim.context(inp({}), 1 / 60));
      r.step({ yaw: 0 });
      if (r.p.pos.y > 1.7) last = i;
      if (landed < 0 && r.p.pos.y < 1.85) landed = i; // (first contact with the top's height)
      expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
    }
    expect(landed).toBeGreaterThanOrEqual(0); // (he did reach the top's height)
    return last - landed; // ticks on the top after the first contact
  }
  for (const state of ['free', 'hurt', 'dead'] as const)
    it(`a trunk against a wall (${state}): off its top within 0.5 s`, () => {
      expect(offTop([trunkAt(20, 0, 0), box(21, -4, 0, 0.5, 4, 8, 2.5)], state)).toBeLessThanOrEqual(30);
    });
  for (const d of [0.6, 0.8, 0.86, 1.0, 1.1, 1.2])
    it(`two trunks ${d} m apart (centres): off within 0.5 s`, () => {
      expect(offTop([trunkAt(22, -d / 2, 0), trunkAt(23, d / 2, 0)])).toBeLessThanOrEqual(30);
    });
  it('a trunk in a corner (walls on two sides): off within 0.5 s', () => {
    expect(offTop([trunkAt(24, 0, 0), box(25, -4, 0, 0.5, 4, 8, 2.5), box(26, 0.5, 0, -4, 2.5, 8, 4)])).toBeLessThanOrEqual(30);
  });
});

describe('NOTREE review (3): no step-up, snap or grounding onto a trunk top', () => {
  it('a water run past a trunk standing in 1.43–1.65 m water (r 0.18–0.36): never grounded on its top', () => {
    for (const r0 of [0.18, 0.24, 0.3, 0.36])
      for (const water of [1.43, 1.54, 1.65])
        for (const x of [0, 0.1, 0.25, 0.3]) {
          const solids = [trunkAt(30, x, 3, r0), box(31, -4, 0, -15, 4, water, -0.5)];
          const level = (l: Level) => {
            flatLevel(solids)(l);
            l.rivers = [{ points: [{ x: -40, y: 24.5 }, { x: 40, y: 24.5 }], widths: [51, 51], surfaceY: [water, water], flow: 0 }];
          };
          const r = rig({ x: 0, y: water + 0.001, z: -9 }, { yaw: 0, settle: 10, level } as never);
          for (let i = 0; i < 76; i++) {
            r.step({ yaw: 0, down: ['forward', 'sprint'] });
            expect(r.p.body.grounded && r.p.pos.y > 1.75, `r ${r0} water ${water} x ${x} tick ${i}`).toBe(false);
          }
        }
  });
});

// ------------------------------------------------------------------------- the second review (Opus) of 9bfd4d0
describe('NOTREE review (4): no placement grounds him on a top', () => {
  it('teleport onto a 0.3 m trunk top: not grounded, no jumps restored, no ground jump, off within 0.5 s', () => {
    const r = rig({ x: 4, y: 0, z: 0 }, { yaw: 0, level: flatLevel([trunkAt(40, 0, 0)]) });
    r.p.teleport({ x: 0.05, y: 1.8, z: 0 }, r.sim.context(inp({}), 1 / 60));
    expect(r.p.body.grounded).toBe(false);
    expect(r.p.body.mode).not.toBe('ground');
    expect(r.p.body.airJumpAvailable).toBe(false);
    r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] });
    expect(r.p.body.lastJump).not.toBe('ground');
    let last = 0;
    for (let i = 1; i < 60; i++) {
      r.step({ yaw: 0 });
      if (r.p.pos.y > 1.7) last = i;
    }
    expect(last).toBeLessThanOrEqual(30);
  });
  it('the return-pose check refuses a trunk top (a return can never land on one)', () => {
    const r = rig({ x: 4, y: 0, z: 0 }, { yaw: 0, level: flatLevel([trunkAt(41, 0, 0)]) });
    const m = r.p.body as unknown as { placedSafe(c: { x: number; y: number; z: number }, ph: unknown): unknown; safePose(ph: unknown, p: { x: number; y: number; z: number }): unknown };
    expect(m.safePose(r.sim.physics, { x: 0, y: 1.801, z: 0 })).toBeNull();
    expect(m.placedSafe({ x: 0, y: 1.8, z: 0 }, r.sim.physics)).toBeNull();
    expect(m.safePose(r.sim.physics, { x: 3, y: 0.001, z: 0 })).not.toBeNull(); // (the ground beside it is fine)
  });
});

describe('NOTREE review (5): the pinned cases — off every top within 0.5 s', () => {
  function onTops(solids: Solid[], at: { x: number; z: number }, o: { yaw?: number; hold?: boolean; jumpAt?: number; dead?: boolean } = {}) {
    const r = rig({ x: at.x, y: 2.2, z: at.z }, { yaw: o.yaw ?? 0, settle: 0, level: flatLevel(solids) } as never);
    (r.p as unknown as { autoRespawn: boolean }).autoRespawn = false;
    let first = -1;
    let last = -1;
    let slide = 0;
    for (let i = 0; i < 240; i++) {
      if (o.dead && i === 1) r.p.receiveHit({ attackerId: 66, kind: 'enemySlash', damage: 99, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.p.pos }, heavy: true }, r.sim.context(inp({}), 1 / 60));
      const jump = o.jumpAt === i;
      r.step({ yaw: o.yaw ?? 0, down: [...(o.hold ? (['forward'] as const) : []), ...(jump ? (['jump'] as const) : [])], pressed: jump ? ['jump'] : [] });
      if (first < 0 && r.p.pos.y < 1.85) first = i;
      if (r.p.pos.y > 1.7) last = i;
      if (r.p.body.mode === 'wallSlide' && r.p.pos.y > 1.6) slide++;
    }
    return { on: last - first, slide };
  }
  for (const off of [0, 0.01, 0.02])
    it(`two trunks 0.5 m apart, dropped on the line through them (${off} m off it): off within 0.5 s`, () => {
      expect(onTops([trunkAt(50, -0.25, 0), trunkAt(51, 0.25, 0)], { x: 0, z: off }).on).toBeLessThanOrEqual(30);
    });
  it('the same pair, dead: off within 0.5 s', () => {
    expect(onTops([trunkAt(52, -0.25, 0), trunkAt(53, 0.25, 0)], { x: 0, z: 0 }, { dead: true }).on).toBeLessThanOrEqual(30);
  });
  it('the same pair, holding a direction along it: off within 0.5 s', () => {
    expect(onTops([trunkAt(54, -0.25, 0), trunkAt(55, 0.25, 0)], { x: 0, z: 0 }, { yaw: Math.PI / 2, hold: true }).on).toBeLessThanOrEqual(30);
  });
  it('a diagonal pair, with a jump on it: off within 0.5 s of the landing', () => {
    expect(onTops([trunkAt(56, -0.18, -0.18), trunkAt(57, 0.18, 0.18)], { x: 0, z: 0 }, { jumpAt: 20 }).on).toBeLessThanOrEqual(30);
  });
  for (const gap of [0.2, 0.3, 0.45])
    it(`a trunk ${gap} m from a wall: off within 0.5 s, idle or holding toward the wall (no wall slide held up by the top)`, () => {
      const wall = box(58, -4, 0, 0.3 + gap, 4, 8, 3);
      expect(onTops([trunkAt(59, 0, 0), wall], { x: 0, z: 0 }).on).toBeLessThanOrEqual(30);
      const held = onTops([trunkAt(59, 0, 0), wall], { x: 0, z: 0 }, { yaw: 0, hold: true });
      expect(held.on).toBeLessThanOrEqual(30);
      expect(held.slide).toBeLessThanOrEqual(30);
    });
  it('a trunk in a tight corner (0.25 m from two walls): off within 0.5 s', () => {
    expect(onTops([trunkAt(60, 0, 0), box(61, -4, 0, 0.55, 4, 8, 3), box(62, 0.55, 0, -4, 3, 8, 4)], { x: 0, z: 0 }).on).toBeLessThanOrEqual(30);
  });
});

describe('NOTREE review (6): rows of trunks on flat ground add no level reach', () => {
  /** Sprint from z −9, jump at z 0 (+ double at dj, dash at dash): the z where he first touches the GROUND (y < 0.1). */
  function reach(solids: Solid[], dj: number, dash: number) {
    const r = rig({ x: 0, y: 0, z: -9 }, { yaw: 0, level: flatLevel(solids) });
    let jt = -1;
    let prevJump = false;
    for (let i = 0; i < 200; i++) {
      if (jt < 0 && r.p.pos.z >= 0) jt = i;
      const k = jt < 0 ? -999 : i - jt;
      const j = k === 0 || k === dj;
      const held = r.p.vel.y > 0 && prevJump;
      const down: ('forward' | 'sprint' | 'jump' | 'dodge')[] = ['forward', 'sprint'];
      if (j || held) down.push('jump');
      if (k === dash) down.push('dodge');
      r.step({ yaw: 0, down, pressed: [...(j ? (['jump'] as const) : []), ...(k === dash ? (['dodge'] as const) : [])] });
      prevJump = down.includes('jump');
      if (jt >= 0 && k > 2 && r.p.body.grounded && r.p.pos.y < 0.1) return r.p.pos.z;
    }
    return 0;
  }
  it('trunk rows (z 4…20, every 0.8 m and 1.6 m): the best landing no further than without + 0.3 m', () => {
    let none = 0;
    let rows = 0;
    for (const spacing of [0.8, 1.6]) {
      const trunks = Array.from({ length: Math.floor(16 / spacing) }, (_, i) => trunkAt(70 + i, 0, 4 + i * spacing));
      for (const dj of [-1, 20, 30, 40, 50])
        for (const dash of [-1, 30, 50, 70]) {
          none = Math.max(none, reach([], dj, dash));
          rows = Math.max(rows, reach(trunks, dj, dash));
        }
    }
    console.info(`NOTREE level reach: no trunks ${none.toFixed(2)} m, trunk rows ${rows.toFixed(2)} m`);
    expect(rows).toBeLessThanOrEqual(none + 0.3);
  }, 300_000);
});

// ------------------------------------------------------------------- the re-review of 0f560fc (Opus, R5)
describe('NOTREE re-review (1): beside a THIN wall the exit is judged along its whole path', () => {
  const col = (x: number, z: number): Solid => ({ id: 1, box: box3(x - 0.25, 0, z - 0.25, x + 0.25, 1.8, z + 0.25), material: 'wood', shape: 'cylinder', tag: 'trunk' }) as Solid;
  const inputs = ['idle', 'dead', 'hurt', 'forward', 'dodge'] as const;
  for (const t of [0.02, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 1.0])
    for (const tag of [undefined, 'ward'] as const)
      it(`a trunk 0.2 m from a ${t} m ${tag ?? 'plain'} wall, dropped on the line to it: off within 0.5 s, never through it (${inputs.join(' / ')})`, () => {
        for (const how of inputs) {
          const wall = { id: 10, box: box3(-6, 0, 0, 6, 6, t), material: 'stone', ...(tag ? { tag } : {}) } as Solid;
          const r = rig({ x: 0, y: 2.3, z: -0.36 }, { yaw: 0, settle: 0, level: flatLevel([col(0, -0.45), wall]) } as never);
          (r.p as unknown as { autoRespawn: boolean }).autoRespawn = false;
          let landed = -1;
          let off = -1;
          let maxZ = -9;
          for (let i = 0; i < 240; i++) {
            if (i === 1 && (how === 'dead' || how === 'hurt'))
              r.p.receiveHit({ attackerId: 66, kind: 'enemySlash', damage: how === 'dead' ? 99 : 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.p.pos }, heavy: true }, r.sim.context(inp({}), 1 / 60));
            const dodge = how === 'dodge' && i === landed + 1 && landed >= 0;
            r.step({ yaw: 0, down: how === 'forward' ? ['forward'] : dodge ? ['dodge'] : [], pressed: dodge ? ['dodge'] : [] });
            if (landed < 0 && Math.abs(r.p.pos.y - 1.8) < 0.03) landed = i;
            if (landed >= 0 && off < 0 && r.p.pos.y < 1.5) off = i;
            maxZ = Math.max(maxZ, r.p.pos.z);
          }
          expect(landed, how).toBeGreaterThanOrEqual(0);
          expect(off, how).toBeGreaterThanOrEqual(0);
          expect(off - landed, how).toBeLessThanOrEqual(30);
          expect(maxZ - 0.35 > t, `${how}: beyond the wall's far face`).toBe(false);
        }
      });
});

describe('NOTREE re-review (2): the landing after a top reports his real fall, as with no trunk', () => {
  for (const h of [6, 2])
    it(`a ${h} m drop onto a trunk top: the landing impact within 5 % of the same drop with no trunk`, () => {
      const impacts: number[] = [];
      for (const withTrunk of [false, true]) {
        const t = { id: 1, box: box3(-0.25, 0, -0.25, 0.25, 1.8, 0.25), material: 'wood', shape: 'cylinder', tag: 'trunk' } as Solid;
        const r = rig({ x: 0.1, y: h, z: 0 }, { yaw: 0, settle: 0, level: flatLevel(withTrunk ? [t] : []) } as never);
        for (let i = 0; i < 180; i++) r.step({ yaw: 0 });
        const land = r.events('land') as { impact: number }[];
        expect(land.length, `trunk ${withTrunk}`).toBeGreaterThan(0);
        impacts.push(Math.max(...land.map((e) => e.impact)));
      }
      expect(Math.abs(impacts[1] - impacts[0]) / impacts[0], `no trunk ${impacts[0].toFixed(2)}, trunk ${impacts[1].toFixed(2)}`).toBeLessThanOrEqual(0.05);
    });
});

// ------------------------------------------------------------------- the re-review of bdb8ca9 (Opus, R7b / R9)
describe('NOTREE re-review 2 (1): no wall state starts off a top — a slot, holding toward its side wall', () => {
  const col = (id: number, x: number, z: number): Solid => ({ id, box: box3(x - 0.25, 0, z - 0.25, x + 0.25, 1.8, z + 0.25), material: 'wood', shape: 'cylinder', tag: 'trunk' }) as Solid;
  const W = (id: number, b: ReturnType<typeof box3>): Solid => ({ id, box: b, material: 'stone' }) as Solid;
  const IN = {
    left: ['left'],
    leftFwd: ['left', 'forward'],
    leftBack: ['left', 'back'],
    right: ['right'],
    rightFwd: ['right', 'forward'],
    rightBack: ['right', 'back'],
    idle: [],
    fwd: ['forward'],
    back: ['back'],
  } as const;
  const slots = {
    'a 1 m slot': (half: number) => [col(1, 0, 0), W(10, box3(-3, 0, -8, -half, 6, 8)), W(11, box3(half, 0, -8, 3, 6, 8))],
    'a 1 m slot closed at one end': (half: number) => [col(1, 0, 0), W(10, box3(-3, 0, -8, -half, 6, 8)), W(11, box3(half, 0, -8, 3, 6, 8)), W(12, box3(-3, 0, 0.6, 3, 6, 3))],
  };
  for (const width of [0.8, 1.0])
    for (const [name, make] of Object.entries(slots))
      it(`${name.replace('1 m', `${width} m`)}: off the top within 0.5 s under every input, never a wall state on it`, () => {
        for (const [how, keys] of Object.entries(IN)) {
          const r = rig({ x: 0, y: 2.3, z: 0 }, { yaw: 0, settle: 0, level: flatLevel(make(width / 2)) } as never);
          let landed = -1;
          let off = -1;
          let attached = 0;
          for (let t = 0; t < 240; t++) {
            r.step({ yaw: 0, down: [...keys] });
            if (landed < 0 && Math.abs(r.p.pos.y - 1.8) < 0.03) landed = t;
            if (landed >= 0 && off < 0 && r.p.pos.y < 1.5) off = t;
            // (while ON the top: after the landing tick, feet at the top — a slide down the slot wall before reaching the top or
            //  after his footprint is clear of it is allowed: that is the predicate's own definition)
            // (his square footprint over the round top: the square-to-circle distance)
            const over = Math.hypot(Math.max(Math.abs(r.p.pos.x) - 0.35, 0), Math.max(Math.abs(r.p.pos.z) - 0.35, 0)) < 0.25;
            if (landed >= 0 && t > landed && r.p.pos.y > 1.75 && over && ['wallSlide', 'wallRun', 'climb', 'ledgeHang', 'mantle'].includes(r.p.body.mode)) attached++;
            expect(r.sim.physics.isFree(r.p.bounds()), how).toBe(true);
          }
          expect(landed, how).toBeGreaterThanOrEqual(0);
          expect(off, how).toBeGreaterThanOrEqual(0);
          expect(off - landed, how).toBeLessThanOrEqual(30);
          expect(attached, how).toBe(0);
        }
      });
  it('a wall run that legitimately starts from the ground beside a trunk still starts', () => {
    const wall = W(20, box3(1, 0, -4, 1.4, 6, 30));
    const r = rig({ x: 0.3, y: 0, z: -2 }, { yaw: 0, level: flatLevel([wall, col(21, -0.6, 2)]) });
    let ran = false;
    for (let i = 0; i < 90; i++) {
      const press = i === 30;
      r.step({ yaw: 0.6, down: ['forward', 'sprint', ...(press ? (['jump'] as const) : [])], pressed: press ? ['jump'] : [] });
      ran ||= r.p.body.mode === 'wallRun';
    }
    expect(ran).toBe(true);
  });
});

describe('NOTREE re-review 2 (2): a dead body between symmetric obstacles commits to an exit', () => {
  const col = (id: number, x: number, z: number): Solid => ({ id, box: box3(x - 0.25, 0, z - 0.25, x + 0.25, 1.8, z + 0.25), material: 'wood', shape: 'cylinder', tag: 'trunk' }) as Solid;
  const rings = {
    ring4: [col(1, 0, 0), col(2, 0.85, 0), col(3, -0.85, 0), col(4, 0, 0.85), col(5, 0, -0.85)],
    ring8: [col(1, 0, 0), ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => col(2 + k, Math.sin((k * Math.PI) / 4) * 0.85, Math.cos((k * Math.PI) / 4) * 0.85))],
  };
  for (const [name, solids] of Object.entries(rings))
    for (const how of ['dead', 'idle'] as const)
      it(`${name}, ${how}: off the tops within 0.5 s with ≤ 4 speed reversals`, () => {
        const r = rig({ x: 0, y: 2.3, z: 0 }, { yaw: 0, settle: 0, level: flatLevel(solids) } as never);
        (r.p as unknown as { autoRespawn: boolean }).autoRespawn = false;
        if (how === 'dead')
          r.p.receiveHit({ attackerId: 66, kind: 'enemySlash', damage: 99, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.p.pos }, heavy: false }, r.sim.context(inp({}), 1 / 60));
        let landed = -1;
        let off = -1;
        let flips = 0;
        let prev: { x: number; z: number } | null = null;
        for (let t = 0; t < 240; t++) {
          r.step({ yaw: 0 });
          if (landed < 0 && Math.abs(r.p.pos.y - 1.8) < 0.03) landed = t;
          if (landed >= 0 && off < 0 && r.p.pos.y < 1.5) off = t;
          if (landed >= 0 && off < 0) {
            const v = { x: r.p.vel.x, z: r.p.vel.z };
            if (prev && prev.x * v.x + prev.z * v.z < -0.01) flips++;
            prev = v;
          }
        }
        expect(landed).toBeGreaterThanOrEqual(0);
        expect(off).toBeGreaterThanOrEqual(0);
        expect(off - landed).toBeLessThanOrEqual(30);
        expect(flips).toBeLessThanOrEqual(4);
      });
});
