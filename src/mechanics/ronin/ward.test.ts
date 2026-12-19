// THE WARD CHECK (the Lead's job; the Ronin's ink veil — Fort.wards, solid exactly while his gate is): no destination of his
// may lie inside or beyond a 'ward' solid or within 1 m of one. His are already inside the line (the fort's courtyard, 2 m
// inside the box; the wards rise 0.4 m outside it), so a fight with the wards is a fight without them — pinned per tick on
// three seeds with the real gate controller (core GateController: the wards as live dynamic solids), his phantoms in it.
// The probe: a SLOPPY fort whose courtyard reaches its box (level validators refuse it) and him evading toward the ward.
// (His phantoms' appear spots are the boss coder's: on seed 2 phantom 993 chose one 0.93 m from the ward — reported with a
// diff; asserted here for him only.)
import { describe, expect, it } from 'vitest';
import type { Fort, Level } from '../../core/contract';
import { GateController } from '../../core/gates';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { roninFight } from './bots';
import { at, engage, graveyard, RONIN_ID, roninSpawns, setup, solid } from './testkit';

const FORT = 3;
const BOX = { x0: -16, z0: -16, x1: 16, z1: 16 }; // the arena's box (the wall ring's inner faces)
const WARD_GAP = 0.4; // the wards rise this far outside the box
/** The ward boxes: WARD_GAP outside the box, floor to + 14 m, 0.4 m thick, butt-joined, on all four sides. */
function wards(): Box3[] {
  const o = WARD_GAP;
  const t = 0.4;
  const { x0, z0, x1, z1 } = BOX;
  return [
    box3(x0 - o - t, 0, z0 - o - t, x1 + o + t, 14, z0 - o),
    box3(x0 - o - t, 0, z1 + o, x1 + o + t, 14, z1 + o + t),
    box3(x0 - o - t, 0, z0 - o, x0 - o, 14, z1 + o),
    box3(x1 + o, 0, z0 - o, x1 + o + t, 14, z1 + o),
  ];
}
/** The graveyard with its wall ring GAPPED like his shrine's (a 4 m gap in every side; the south one is the gate) and a
 *  fort record; `sloppy`: a courtyard that reaches the box. */
function shrineLike(withWards: boolean, sloppy = false): Level {
  const l = graveyard();
  l.solids = l.solids.filter((s) => !(s.box.max.y === 3 && (Math.abs(s.box.min.x) === 17 || Math.abs(s.box.max.x) === 17)));
  for (const [x0, z0, x1, z1] of [
    [-17, -17, -2, -16],
    [2, -17, 17, -16],
    [-17, 16, -2, 17],
    [2, 16, 17, 17],
    [-17, -16, -16, -2],
    [-17, 2, -16, 16],
    [16, -16, 17, -2],
    [16, 2, 17, 16],
  ])
    l.solids.push(solid(box3(x0, 0, z0, x1, 3, z1)));
  const m = sloppy ? 0 : 2;
  const fort: Fort = {
    id: FORT,
    name: 'shrine-like graveyard',
    bounds: box3(BOX.x0, -1, BOX.z0, BOX.x1, 4, BOX.z1),
    courtyard: box3(BOX.x0 + m, -0.5, BOX.z0 + m, BOX.x1 - m, 8, BOX.z1 - m),
    entrances: [],
    bossSpawnId: RONIN_ID,
    gate: box3(-2, 0, -17, 2, 3, -16),
    ...(withWards ? { wards: wards() } : {}),
  };
  l.forts = [fort];
  return l;
}
/** Horizontal distance from a point to a box (0 inside it). */
const distToBox = (p: Vec3, b: Box3) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));
const wardDist = (p: Vec3) => Math.min(...wards().map((w) => distToBox(p, w)));
const inside = (p: Vec3) => p.x > BOX.x0 - 1e-6 && p.x < BOX.x1 + 1e-6 && p.z > BOX.z0 - 1e-6 && p.z < BOX.z1 + 1e-6;

describe('the boss ward round the Ronin (ink veil): no destination of his inside, beyond or within 1 m of it', () => {
  for (const seed of [0, 1, 2])
    it(`seed ${seed}: Ronin + 3 phantoms, the decent bot, the real gate controller — per tick identical with and without the wards; every destination of his ≥ 1 m inside the ward line`, () => {
      const run = (withWards: boolean) => {
        const rows: string[] = [];
        const dests: Vec3[] = [];
        let gates: GateController | null = null;
        let warded = 0;
        roninFight('decent', seed, {
          phantoms: 3,
          phantomFortId: FORT,
          maxTime: 40,
          level: () => shrineLike(withWards),
          onSetup: (w) => {
            gates = new GateController(w.sim);
            w.sim.events.on('teleport', (e) => {
              if (e.actorId === RONIN_ID) dests.push({ ...e.to });
            });
          },
          onStep: (w) => {
            gates!.step();
            if (gates!.isWarded(FORT)) warded++;
            const actors = [w.ronin, ...w.phantoms].filter((a) => a.alive());
            rows.push(actors.map((a) => `${a.id}:${a.pos.x.toFixed(4)},${a.pos.y.toFixed(4)},${a.pos.z.toFixed(4)}`).join('|') + `|p:${w.player.pos.x.toFixed(4)},${w.player.pos.z.toFixed(4)},${w.player.hp()}`);
          },
        });
        return { rows, dests, warded };
      };
      const a = run(false);
      const b = run(true);
      expect(a.warded).toBe(0);
      expect(b.warded).toBeGreaterThan(600); // the wards really stood (solid) for most of the fight
      expect(b.rows.length).toBe(a.rows.length);
      expect(a.rows.findIndex((r, i) => r !== b.rows[i])).toBe(-1);
      expect(b.dests.length).toBeGreaterThan(5);
      for (const d of b.dests) {
        expect(inside(d)).toBe(true);
        expect(wardDist(d)).toBeGreaterThanOrEqual(1);
      }
    }, 300_000);

  it('the probe: a SLOPPY fort whose courtyard reaches its box, him beside the ward line, forced to evade toward it 40 times — no destination of his within 1 m of a ward or beyond it', () => {
    const w = setup(roninSpawns(0, at(13.5, 0, 0), -Math.PI / 2), at(10, 0, 0), shrineLike(true, true), Math.PI / 2);
    const gates = new GateController(w.sim);
    const dests: Vec3[] = [];
    w.sim.events.on('teleport', (e) => {
      if (e.actorId === RONIN_ID) dests.push({ ...e.to });
    });
    w.run(0.05);
    engage(w);
    for (let i = 0; i < 30; i++) {
      w.step();
      gates.step();
    }
    expect(gates.isWarded(FORT)).toBe(true);
    let evades = 0;
    for (let k = 0; k < 40; k++) {
      const r = w.ronin;
      // the player on his arena side, so the evade goes away from the arena: toward the ward
      Object.assign(w.player.pos, at(r.pos.x - 2.5, 0, r.pos.z));
      const res = deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 })) as { evaded?: boolean };
      if (res.evaded) evades++;
      for (let i = 0; i < 40; i++) {
        w.step();
        gates.step();
      }
      if (!r.alive()) break;
    }
    expect(evades).toBeGreaterThanOrEqual(8);
    expect(dests.length).toBeGreaterThanOrEqual(16);
    for (const d of dests) {
      expect(inside(d)).toBe(true);
      expect(wardDist(d)).toBeGreaterThanOrEqual(1);
    }
  });
});
