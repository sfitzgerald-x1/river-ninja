// ARENA 4 (the Shogun's hilltop temple) as a layout-relative module (the movement coder, on loan):
//  · THE PIN — his fight geometry (hall, pillars, beams, braziers, kick pair, his spawn, the fort record) is identical
//    relative to his pad on today's layout and on the journey's (legs 3–4 shifted: JOURNEY_ORIGINS);
//  · THE SEALED HALL ON ANY GROUND — on a deliberately uneven pad the hall's walls, lintel and pillars still meet the
//    ceiling slab exactly (no gap under it, nothing over it);
//  · CONTAINMENT, doors shut — the reach closure from the hall's floor reaches nothing outside it (seeds 1–3), and the
//    REAL player with the whole kit and Phase (two air steps, 6 m, the 0.5 s lockout) never leaves it: 30 tries per wall
//    stretch. A Phase step ends at the first face along its line (it never passes a solid), the hall's walls meet the
//    slab and the doorway is shut: no ward is needed;
//  · THE DRIVE — the real player from the Temple shrine, up the court, through the doors into the hall.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../../mechanics/shared/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { LevelBuilder } from '../builder';
import { JOURNEY_ORIGINS } from '../relief.draft';
import { shiftLegs } from '../relief';
import { A4_HALL_H, buildArena4 } from './arena4';
import { ARENAS, type ArenaInfo } from './arenaKit';
import { arenaFrames } from './arenas';
import { buildAscent } from './build';
import { reachClosure } from './closure';
import { ASCENT, type AscentLayout } from './layout';

const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;

/** Arena 4 alone on `layout`, over terrain `ground(x, z)` (default: flat at the stop's y). */
function buildOn(layout: AscentLayout, ground?: (x: number, z: number, y: number) => number) {
  const frame = arenaFrames(layout).find((f) => f.stop.id === 'A4')!;
  const S = frame.stop;
  const p = S.pad!;
  const terrain = terrainFromFn(p.x0 - 20, p.z0 - 20, 1, Math.ceil(p.x1 - p.x0) + 41, Math.ceil(p.z1 - p.z0) + 41, (x, z) => (ground ? ground(x, z, S.y) : S.y));
  const b = new LevelBuilder('A4 alone', terrain);
  ARENAS.length = 0;
  const fort = buildArena4(b, frame);
  const info = ARENAS.find((a) => a.stop === 'A4')!;
  return { b, fort, info, S, ox: p.x0, oz: p.z0 };
}
/** Everything the fight stands on, relative to the pad's corner and the floor (ids dropped). */
function relative(x: ReturnType<typeof buildOn>) {
  const { b, fort, info, S, ox, oz } = x;
  const bx = (q: Box3) => [q.min.x - ox, q.min.y - S.y, q.min.z - oz, q.max.x - ox, q.max.y - S.y, q.max.z - oz].map(r6);
  const solids = b.solids.map((s: Solid) => ({ tag: s.tag, group: s.group, material: s.material, box: bx(s.box) })).sort((a, c) => JSON.stringify(a).localeCompare(JSON.stringify(c)));
  const decor = b.decor.map((d) => ({ kind: d.kind, tag: d.tag, x: r6(d.pos.x - ox), y: r6(d.pos.y - S.y), z: r6(d.pos.z - oz) })).sort((a, c) => JSON.stringify(a).localeCompare(JSON.stringify(c)));
  const boss = b.enemies.map((e) => ({ kind: e.kind, boss: e.boss, groupId: e.groupId, x: r6(e.pos.x - ox), y: r6(e.pos.y - S.y), z: r6(e.pos.z - oz), yaw: e.yaw }));
  const a: ArenaInfo = info;
  const arena = { ...a, floorY: r6(a.floorY - S.y), entry: a.entry ? [r6(a.entry[0] - ox), r6(a.entry[1] - oz)] : null, kickPairs: a.kickPairs.map((k) => ({ axis: k.axis, lane: [k.lane.x0 - ox, k.lane.z0 - oz, k.lane.x1 - ox, k.lane.z1 - oz].map(r6) })) };
  const f = { name: fort.name, bounds: bx(fort.bounds), courtyard: bx(fort.courtyard), gate: fort.gate ? bx(fort.gate) : null, entrances: fort.entrances.map(bx), leaves: (fort.gateLeaves ?? []).length };
  return { solids, decor, boss, arena, fort: f };
}

describe('arena 4: the pin (his fight, relative to his pad)', () => {
  it("today's layout and the journey's: identical relative to the pad and the floor", () => {
    const journey = shiftLegs(ASCENT, JOURNEY_ORIGINS);
    const today = buildOn(ASCENT);
    const there = buildOn(journey);
    expect(there.S.centre[1] - today.S.centre[1]).toBe(JOURNEY_ORIGINS[3].dz + JOURNEY_ORIGINS[4].dz); // (it really moved)
    expect(there.S.y - today.S.y).toBe(JOURNEY_ORIGINS[3].dy + JOURNEY_ORIGINS[4].dy);
    expect(relative(there)).toEqual(relative(today));
  });
  it("the fight's numbers, pinned (pad offsets; y over the floor)", () => {
    const r = relative(buildOn(ASCENT));
    expect(r.boss).toEqual([{ kind: 'shogun', boss: 'shogun', groupId: 94, x: 22, y: 0.02, z: 47, yaw: 3.142 }]); // (the spawn's yaw is stored to 1 mrad)
    const pillars = r.solids.filter((s) => s.tag === 'temple-pillar').map((s) => [(s.box[0] + s.box[3]) / 2, (s.box[2] + s.box[5]) / 2, s.box[4]]);
    expect(pillars.sort()).toEqual([11.5, 32.5].flatMap((x) => [34, 39, 44, 49].map((z) => [x, z, A4_HALL_H])).sort());
    const slab = r.solids.find((s) => s.tag === 'temple-hall')!;
    expect(slab.box).toEqual([3, A4_HALL_H, 29, 41, A4_HALL_H + 0.6, 55]);
    expect(r.solids.filter((s) => s.tag === 'temple-beam').map((s) => s.box[1])).toEqual([8.15, 8.15, 8.15]); // (set into the ceiling slab: the perch ruling)
    // the four SOLID braziers (the user's ruling, 2026-12-19): 0.8 × 0.8 m, 1.0 m above the floor, the decor on top
    expect(r.decor.filter((d) => d.tag === 'brazier').map((d) => [d.x, d.z]).sort()).toEqual([[37, 32], [37, 50], [7, 32], [7, 50]].sort());
    expect(r.arena.kickPairs).toEqual([{ axis: 'x', lane: [10.9, 34.6, 12.1, 38.4] }]);
    expect(r.arena.entry).toEqual([22, 29]);
    expect(r.arena.roofed).toBe(true);
    expect(r.fort.gate).toEqual([17, 0, 29, 27, 6, 30]);
    expect(r.fort.courtyard).toEqual([4, -0.5, 30, 40, 8, 54]);
  });
});

describe('arena 4: the hall is sealed on any ground', () => {
  it('on a deliberately uneven pad (± 0.9 m) the walls, lintel and pillars meet the slab exactly — no gap, nothing over it', () => {
    const x = buildOn(ASCENT, (px, pz, y) => y + 0.9 * Math.sin(px * 0.7) * Math.cos(pz * 0.45));
    const { b, S } = x;
    const slab = b.solids.find((s) => s.tag === 'temple-hall')!;
    expect(slab.box.min.y).toBe(S.y + A4_HALL_H);
    const hallBox = slab.box;
    const inHall = (s: Solid) => s.box.min.x >= hallBox.min.x - 1e-9 && s.box.max.x <= hallBox.max.x + 1e-9 && s.box.min.z >= hallBox.min.z - 1e-9 && s.box.max.z <= hallBox.max.z + 1e-9;
    const meets = b.solids.filter((s) => inHall(s) && (s.tag === 'temple-wall' || s.tag === 'temple-pillar' || s.tag === 'beam'));
    expect(meets.filter((s) => s.tag === 'temple-wall').length).toBe(5);
    for (const s of meets) {
      expect(s.box.max.y, `${s.tag} top`).toBe(slab.box.min.y);
      // (reaching down into the ground everywhere under it — a grounded solid sinks below the lowest terrain)
      if (s.tag !== 'beam') expect(s.box.min.y, `${s.tag} bottom`).toBeLessThanOrEqual(b.hf.height(s.box.min.x, s.box.min.z) + 1e-9);
    }
    // the slab covers every wall's outer edge (the hall's outline)
    for (const s of meets.filter((q) => q.tag === 'temple-wall')) {
      expect(s.box.min.x).toBeGreaterThanOrEqual(slab.box.min.x - 1e-9);
      expect(s.box.max.x).toBeLessThanOrEqual(slab.box.max.x + 1e-9);
      expect(s.box.min.z).toBeGreaterThanOrEqual(slab.box.min.z - 1e-9);
      expect(s.box.max.z).toBeLessThanOrEqual(slab.box.max.z + 1e-9);
    }
  });
});

// ---------------------------------------------------------------------------------------------------- containment
/** The hall's starts (as hallSealed.test): its floor on a 3 m grid, clear of the pillars. */
function hallStarts(l: Level) {
  const f = l.forts[3];
  const c = f.courtyard;
  const starts: { x: number; z: number; y: number }[] = [];
  for (let x = c.min.x + 1; x < c.max.x; x += 3)
    for (let z = c.min.z + 1; z < c.max.z; z += 3)
      if (!l.solids.some((q) => x > q.box.min.x - 0.5 && x < q.box.max.x + 0.5 && z > q.box.min.z - 0.5 && z < q.box.max.z + 0.5 && q.box.min.y < c.min.y + 2)) starts.push({ x, z, y: c.min.y + 0.5 });
  return starts;
}
describe('arena 4: containment, doors shut', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the reach closure from the hall's floor reaches nothing outside the hall`, { timeout: 300_000 }, () => {
      const l = buildAscent(seed);
      const f = l.forts[3];
      const B = ASCENT.bounds;
      const cl = reachClosure(l, { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1 }, hallStarts(l), [...l.forts.flatMap((q) => q.seal ?? []), f.gate!]);
      const bd = f.bounds;
      expect(cl.nodes.filter((n, i) => cl.reached[i] && (n.x < bd.min.x - 0.5 || n.x > bd.max.x + 0.5 || n.z < bd.min.z - 0.5 || n.z > bd.max.z + 0.5)).length).toBe(0);
    });

  it('the REAL player, whole kit + Phase (two air steps): 30 tries at each wall stretch and the shut doors — never outside the hall', { timeout: 600_000 }, () => {
    const r = escapes(true);
    expect(r.tries).toBe(180);
    expect(r.bad).toEqual([]);
  });
  it('the tries can fail: with the doors OPEN, runs at the doorway leave the hall', { timeout: 600_000 }, () => {
    const r = escapes(false, ['the shut doors']);
    expect(r.bad.length).toBeGreaterThan(5);
  });
});

/** The real player's escape tries at the hall's wall stretches (doors shut, or open for the control): 30 per stretch. */
function escapes(doorsShut: boolean, only?: string[]): { tries: number; bad: string[] } {
    const l = buildAscent(1);
    const f = l.forts[3];
    const y = f.courtyard.min.y + 0.5;
    const slab = l.solids.find((s) => s.tag === 'temple-hall')!.box;
    // the doors shut: the gate as a solid (what the gate controller adds when he engages)
    const shut: Level = doorsShut ? { ...l, solids: [...l.solids, { id: 97000, box: f.gate!, material: 'wood', tag: 'gate' } as Solid] } : l;
    const inner = { x0: slab.min.x + 1, z0: slab.min.z + 1, x1: slab.max.x - 1, z1: slab.max.z - 1 };
    // wall stretches: a target point on each (south west / south east of the doors, the doors, north, west, east)
    const mid = (a: number, c: number) => (a + c) / 2;
    const stretches = [
      { name: 'south, west of the doors', at: { x: inner.x0 + 4, z: inner.z0 } },
      { name: 'south, east of the doors', at: { x: inner.x1 - 4, z: inner.z0 } },
      { name: 'the shut doors', at: { x: mid(inner.x0, inner.x1), z: inner.z0 } },
      { name: 'north', at: { x: mid(inner.x0, inner.x1), z: inner.z1 } },
      { name: 'west', at: { x: inner.x0, z: mid(inner.z0, inner.z1) } },
      { name: 'east', at: { x: inner.x1, z: mid(inner.z0, inner.z1) } },
    ];
    const rng = new Rng(4);
    const bad: string[] = [];
    let tries = 0;
    for (const st of stretches.filter((q) => !only || only.includes(q.name)))
      for (let t = 0; t < 30; t++) {
        tries++;
        // a stand 5–9 m from the stretch toward the hall's middle, a run at it, a jump, a double jump, an air dash and
        // both air Phase steps at varied ticks toward it (and up its face / along it)
        const cx = mid(inner.x0, inner.x1);
        const cz = mid(inner.z0, inner.z1);
        const away = Math.atan2(cx - st.at.x, cz - st.at.z);
        const back = rng.range(5, 9);
        const start = { x: st.at.x + Math.sin(away) * back + rng.range(-2, 2), y, z: st.at.z + Math.cos(away) * back + rng.range(-2, 2) };
        let req: { x: number; z: number } | null = null;
        const combat = {
          update: () => {
            const d = req ? ({ ...FREE, phaseStep: req } as MotorDirective) : FREE;
            req = null;
            return d;
          },
          interrupt: () => {},
          hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
        } as unknown as PlayerCombatModule;
        const sim = new Sim(shut);
        const p = createPlayer({ spawn: start, yaw: 0, combat });
        sim.add(p);
        const yaw = Math.atan2(st.at.x - start.x, st.at.z - start.z) + rng.range(-0.5, 0.5);
        const jumpAt = Math.round(rng.range(8, 30));
        const dj = jumpAt + Math.round(rng.range(4, 30));
        const dash = jumpAt + Math.round(rng.range(6, 40));
        const s1 = jumpAt + Math.round(rng.range(1, 20));
        const s2 = s1 + 31 + Math.round(rng.range(0, 15));
        const stepUp = rng.next() < 0.5; // half the steps along the face instead of into it
        for (let k = 0; k < 240; k++) {
          const i = emptyInput();
          i.cameraYaw = yaw;
          i.move = { x: 0, y: 1 };
          i.down.forward = true;
          i.down.sprint = true;
          if (k === jumpAt || k === dj) {
            i.pressed.jump = true;
            i.down.jump = true;
          }
          if (k > jumpAt && k < jumpAt + 12) i.down.jump = true;
          if (k === dash) i.pressed.dodge = true;
          if (k === s1 || k === s2) req = { x: Math.sin(yaw + (stepUp ? 1.2 : 0)), z: Math.cos(yaw + (stepUp ? 1.2 : 0)) };
          sim.step(i, FIXED_DT);
          const q = p.pos;
          if (q.x < slab.min.x || q.x > slab.max.x || q.z < slab.min.z || q.z > slab.max.z || q.y > slab.min.y) {
            bad.push(`${st.name} #${t}: out at (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)}) tick ${k}`);
            break;
          }
        }
      }
    return { tries, bad };
}


describe('arena 4: the drive', () => {
  it('the real player from the Temple shrine, up the court, through the doors into the hall', { timeout: 300_000 }, () => {
    const l = buildAscent(1);
    const shrine = l.checkpoints.find((c) => c.shrine && c.name === 'Temple shrine')!;
    expect(shrine).toBeDefined();
    const f = l.forts[3];
    const floor = (ASCENT.paths.find((p) => p.id === 'A4-floor')!.points as [number, number, number][]).map(([x, , z]) => ({ x, z }));
    // from the shrine onto the court's walked line (its nearest point and on), then into the hall's middle
    const near = floor.reduce((bi, q, i) => (Math.hypot(q.x - shrine.pos.x, q.z - shrine.pos.z) < Math.hypot(floor[bi].x - shrine.pos.x, floor[bi].z - shrine.pos.z) ? i : bi), 0);
    const hall = f.courtyard;
    const route = [{ x: shrine.pos.x, z: shrine.pos.z }, ...floor.slice(near), { x: (hall.min.x + hall.max.x) / 2, z: (hall.min.z + hall.max.z) / 2 }];
    const sim = new Sim(l);
    const p = createPlayer({ spawn: { ...shrine.pos }, yaw: 0 });
    sim.add(p);
    const res = driveRoute(sim, p, route);
    expect(res.failure).toBeNull();
    expect(res.ok).toBe(true);
    const q = p.pos;
    expect(q.x > hall.min.x && q.x < hall.max.x && q.z > hall.min.z && q.z < hall.max.z).toBe(true);
    expect(Math.abs(q.y - hall.min.y - 0.5)).toBeLessThan(0.1);
    expect(res.damage).toBe(0);
  });
});

// NOTHING ON MAIN IS RENUMBERED (the reviewer, on the braziers: the renderer seeds meshes from solid ids): today's level
// has MAIN's solids with their ids — the only existing ids whose boxes change are the Empress's two south-wall pieces cut
// back at her gatehouse and their two end posts, which move with the walls' ends (head 1) — and the solids added since
// main's level was built are appended after every other: the four braziers (on main), then her gatehouse's posts and
// lintel. Pins: the hash of every solid but the appended ones, ids included, seeds 1–3; the appended ones' ids follow.
// (THE SKELETON: the full terrain merge drops landform rocks — 4b276393 and `dropReachRocks` — which renumbers the
// rocks the landform hook made after them and moves the appended ones down: re-pinned with the count in the commit.)
describe('nothing on main is renumbered', () => {
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
  const withIds = (ss: readonly Solid[]) => {
    const s = ss.map((q) => JSON.stringify([q.id, r6(q.box.min.x), r6(q.box.min.y), r6(q.box.min.z), r6(q.box.max.x), r6(q.box.max.y), r6(q.box.max.z), q.tag ?? '', q.material, q.group ?? null, q.shape ?? '', !!q.climbable])).join('\n');
    let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x01000193) >>> 0; }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0') + ':' + ss.length;
  };
  const LATE = new Set(['brazier', 'gatehouse', 'gatehouse-lintel']);
  const late = (q: Solid) => LATE.has(q.tag ?? '') && (q.tag === 'brazier' || q.group === 102);
  // (re-pinned on purpose: the shrine alley's two mouth posts became steps — their boxes and tag changed, ids kept; and again
  //  when each step's south end came in to z −93.8 (`ALLEY_STEP.south` 1.8), off the gate stairs' cut shoulder's steep band)
  // (re-pinned on purpose, Sol's #455 review: the shrine alley's two mouth steps stop 5 cm inside their walls' outer faces — their
  // boxes only, ids kept)
  // (and again, #455's final read: the steps stand 1.0 m over the alley floor — their boxes only, ids kept)
  // (and the steps 0.9 m wider inward over the treads' edge: their boxes only, ids kept)
  const PIN: Record<number, string> = { 1: 'cf120a05a1dfaad4:942', 2: '9ead8ec2ad308f83:943', 3: '2cd7bd5128d32234:938' };
  // THE SKELETON (the full terrain merge): the landform rocks it drops, by MAIN's ids — dropped after placement, their ids
  // stay unused (the terrain coder's 83e1c171), so every other id still names main's solid
  const DROPPED: Record<number, number[]> = { 1: [17, 18, 27, 28, 29, 30, 956, 958, 959, 962, 963], 2: [23, 24, 27, 28, 29, 946, 947, 948], 3: [27, 28, 29, 30, 31, 32, 943, 944, 951, 952, 953, 954] };
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: main's solids with their ids, then the four braziers, then her gatehouse`, () => {
      const l = buildAscent(seed);
      const rest = l.solids.filter((q) => !late(q));
      const tail = l.solids.filter(late);
      for (const id of DROPPED[seed]) expect(l.solids.some((q) => q.id === id)).toBe(false);
      expect(withIds(rest)).toBe(PIN[seed]);
      expect(tail.map((q) => q.tag)).toEqual(['brazier', 'brazier', 'brazier', 'brazier', 'gatehouse', 'gatehouse', 'gatehouse-lintel']);
      const top = Math.max(...rest.map((q) => q.id));
      expect(tail.map((q) => q.id)).toEqual(tail.map((_, i) => top + 1 + i));
    }, 600_000);
});
