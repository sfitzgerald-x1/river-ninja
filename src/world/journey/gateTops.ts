// THE RUN ON THE GATE TOPS (leg 3's late structure; the user, 2026-12-22: a hidden shuriken "somewhere else up the mountain"; on the run
// from gate to gate along the tops of the thousand gates: "Yes, build it ... yeah thats a dope idea").
//
// Up by the guard tower beside the last gate (gateTower.ts; with it switched off, by crates just before the waystation's square), then back toward the red bridge from beam to beam; the find lies on the last one, which
// every player has walked under. The tunnel goes on for three gates after its last five, and on this stretch alone the TOP
// beams are solid, across their whole width and no deeper than they are drawn (everywhere else a gate's beams are only drawn).
// Running, he needs one jump: a gate is left out near the start. A miss drops him on the road, unhurt.
import { box3 } from '../../core/math';
import type { PostStretchJob } from '../ascent/journey';
import { TORII } from '../ascent/kit';
import { GATE_TOWER_ON } from './gateTower';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures } from './types';

export const GATE_TOPS_ON = { on: true };

export const GATE_TOPS = {
  /** the tunnel's last five gates as leg 3 builds them, from the red bridge on (x, z; gateTops.test.ts holds them to the built ones) */
  old: { yaw: 0.559, at: [[36.558, 346.494], [37.406, 347.85], [38.254, 349.207], [39.102, 350.564], [39.95, 351.921]] as [number, number][] },
  /** the new ones on up the road, one every 1.6 m from (40, 352); the second is left out: the one real jump. None beyond the fourth: he starts again at the
   *  waystation's shrine (43.5, 361), and nothing solid may stand within 3 m of it (journeyA4.test.ts); its square stays free of gates */
  road: { from: [40, 352], to: [46, 364], every: 1.6, at: [1, 3, 4] },
  /** World Art's top beam (its `sweep`): its top in the middle, its width, how its tips rise (`lift` × (2v / width)⁴) */
  beam: { top: 5.08, width: 7.24, lift: 0.48 },
  /** its collision: round pieces as deep as the drawn beam (0.69 m), this far apart, out to `v` m from the middle. No axis-aligned box can
   *  follow a turned beam; round ones leave its edge straight to 6 cm. The tag is what the camera looks past (the movement coder) */
  piece: { r: 0.345, every: 0.4, v: 3.4, thick: 0.2, tag: 'torii-top' },
  /** the way up when the guard tower is switched off, at the last gate by the waystation, on the side away from the well: [off the road's line, along it, size, on the one before] */
  crates: [[3.2, -0.3, 1.25, false], [3.15, -0.35, 1, true], [3.9, 0.55, 1.1, false]] as [number, number, number, boolean][],
  /** THE HIDDEN SHURIKEN, in the middle of the last beam. Its id is fixed for good (a save keeps it); the marker is what World Art lays its
   *  cloth by, and stays when he has taken it */
  find: { id: 703, marker: 'find-beam' },
} as const;

/** every gate of the run, from the waystation down to the red bridge: x, z, heading */
export function gateTopsRow(): { x: number; z: number; yaw: number }[] {
  const { old, road } = GATE_TOPS;
  const [dx, dz] = [road.to[0] - road.from[0], road.to[1] - road.from[1]];
  const L = Math.hypot(dx, dz);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const fresh = road.at.map((k) => ({ x: r3(road.from[0] + (dx / L) * road.every * k), z: r3(road.from[1] + (dz / L) * road.every * k), yaw: r3(Math.atan2(dx, dz)) }));
  return [...fresh].reverse().concat([...old.at].reverse().map(([x, z]) => ({ x, z, yaw: old.yaw })));
}

export function journeyGateTops(ctx: JourneyCtx): LegStructures {
  const G = GATE_TOPS;
  const P = new Parts(ctx.terrain, 3, 0);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const row = gateTopsRow();
  row.forEach(({ x, z, yaw }, i) => {
    const [cx, cz] = [Math.cos(yaw), -Math.sin(yaw)];
    if (i < G.road.at.length) {
      P.decor('torii', x, z, { yaw, scale: 1, tag: 'tunnel' });
      const r = TORII.postD / 2;
      for (const side of [-1, 1]) {
        const [px, pz] = [x + cx * side * TORII.postX, z + cz * side * TORII.postX];
        const g = P.range(px - r, pz - r, px + r, pz + r);
        P.solid(box3(px - r, g.min - 0.6, pz - r, px + r, g.max + TORII.postH, pz + r), 'wood', { tag: 'torii-post', shape: 'cylinder' });
      }
      P.clear(x - 4.2, z - 4.2, x + 4.2, z + 4.2, { trees: true, undergrowth: false, zones: false });
    }
    const B = G.piece;
    for (let v = -B.v; v <= B.v + 1e-6; v += B.every) {
      const [bx, bz] = [x + cx * v, z + cz * v];
      const top = th(x, z) + G.beam.top + G.beam.lift * Math.abs((2 * v) / G.beam.width) ** 4;
      P.solid(box3(bx - B.r, top - B.thick, bz - B.r, bx + B.r, top, bz + B.r), 'wood', { tag: B.tag, shape: 'cylinder' });
    }
  });
  const end = row[row.length - 1];
  P.decor('routeMarker', end.x, end.z, { y: th(end.x, end.z) + G.beam.top, yaw: end.yaw, tag: G.find.marker });
  // the crates, only while the guard tower (the way up instead) is switched off
  if (GATE_TOWER_ON.on) return P.out;
  const g = row[0];
  let under = 0;
  for (const [off, on, size, stacked] of G.crates) {
    const [x, z] = [g.x + Math.cos(g.yaw) * off + Math.sin(g.yaw) * on, g.z - Math.sin(g.yaw) * off + Math.cos(g.yaw) * on];
    const h = size / 2;
    const base = stacked ? under : P.range(x - h, z - h, x + h, z + h).min - 0.1;
    P.solid(box3(x - h, base, z - h, x + h, base + size, z + h), 'wood', { tag: 'crate' });
    under = base + size;
    P.clear(x - 1.5, z - 1.5, x + 1.5, z + 1.5, { trees: true, undergrowth: true, zones: false });
  }
  return P.out;
}

/** THE HIDDEN SHURIKEN lies exactly where its marker ends up: the marker goes through the stretch with the beam, a find has no way through it */
export const gateTopsFindAfterStretch: PostStretchJob = (level) => {
  const { id, marker } = GATE_TOPS.find;
  const at = level.decor.find((d) => d.kind === 'routeMarker' && d.tag === marker);
  if (!at) throw new Error('the run on the gate tops: the marker of its find is not there');
  level.finds = [...(level.finds ?? []), { id, kind: 'shuriken', pos: { ...at.pos } }];
};
