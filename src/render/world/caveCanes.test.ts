import { expect, it } from 'vitest';
import { FOREST_DESIGN } from '../../world/journey/forestHunt.design';
import { CaneMotion } from './caneMotion';
import { restLean, TRAIL_HALF } from './forestFloor';
import { caveCanes } from './caveCanes';

it('does not show the D5 opening anywhere on the J13 spur, including both verges', () => {
  const { roots, curtain } = caveCanes();
  // Lower bound on the opaque shaft at ANY height from the snow to 4 m.
  // As in forestCanes: shortest edge-pruned culm, maximum taper and lean.
  // No leaf cards, foreground thicket, cliffs, player or snow mist counted.
  const shafts: { x: number; z: number; radius: number }[] = [];
  for (let i = 0; i < curtain; i += 4) {
    const r = roots[i + 3],
      h = (6.6 + 5.8 * ((r * 17.3) % 1)) * 0.74,
      t = (70.5 - roots[i + 1]) / h;
    const lean = restLean(r);
    expect(t).toBeLessThan(1);
    const radius = (0.054 + 0.061 * r) * (1 - 0.42 * t) - Math.hypot(lean.x, lean.z) * t;
    shafts.push({ x: roots[i], z: roots[i + 2], radius });
  }
  // The solid angle subtended by each pair overlaps all the way up. This
  // closes the U to BOTH jambs, including between successive sampled eyes.
  for (let i = 1; i < shafts.length; i++) {
    const a = shafts[i - 1],
      b = shafts[i];
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(a.radius + b.radius);
  }
  const path = FOREST_DESIGN.trails.find((t) => t.a === 'J13' && t.b === 'D5')!.pts;
  let eyes = 0;
  function check(x: number, z: number) {
    // Project the conservative widths as angles from this eye. Demand one
    // continuous covered interval across the whole 4.3 m opening.
    const arcs = shafts
      .map((s) => {
        const dx = s.x - x,
          dz = s.z - z,
          angle = Math.atan2(dx, dz),
          w = Math.atan2(s.radius, Math.hypot(dx, dz));
        return { lo: angle - w, hi: angle + w };
      })
      .sort((a, b) => a.lo - b.lo);
    let stop = Math.atan2(-39.15 - x, 658 - z);
    for (const a of arcs) if (a.lo <= stop) stop = Math.max(stop, a.hi);
    expect(stop, `uncovered from ${x},${z}`).toBeGreaterThan(Math.atan2(-34.85 - x, 658 - z));
    eyes++;
  }
  for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i - 1],
      dx = path[i][0] - x,
      dz = path[i][1] - z,
      len = Math.hypot(dx, dz),
      n = Math.ceil(len * 10);
    for (let j = 0; j <= n; j++)
      for (const lateral of [-TRAIL_HALF, 0, TRAIL_HALF])
        check(x + (dx * j) / n - (dz / len) * lateral, z + (dz * j) / n + (dx / len) * lateral);
  }
  const d = FOREST_DESIGN.nodes.find((n) => n.id === 'D5')!;
  for (let i = 0; i < 360; i++) check(d.x + d.r * Math.cos((i * Math.PI) / 180), d.z + d.r * Math.sin((i * Math.PI) / 180));
  console.log('D5 covered eyes', eyes);
});

it('parts the same screen on contact and springs back behind the player', () => {
  const { roots, curtain } = caveCanes();
  const motion = new CaneMotion(roots);
  const p = { pos: { x: -37, y: 66.5, z: 651 }, vel: { x: 0, y: 0, z: 4 }, anim: 'run' as const };
  let moved = 0;
  for (let j = 0; j < 132; j++) {
    p.pos.z += 4 / 60;
    motion.update(p, undefined, 1 / 60);
    for (let i = 0; i < curtain; i += 4) {
      const dx = motion.offset.array[i],
        dz = motion.offset.array[i + 1];
      moved = Math.max(moved, Math.hypot(dx, dz));
      expect(Math.hypot(roots[i] + dx - p.pos.x, roots[i + 2] + dz - p.pos.z)).toBeGreaterThan(0.73);
    }
  }
  expect(moved).toBeGreaterThan(0.8);
  for (let i = 0; i < 240; i++) motion.update(undefined, undefined, 1 / 60);
  for (let i = 0; i < curtain; i += 4) expect(Math.hypot(motion.offset.array[i], motion.offset.array[i + 1])).toBeLessThan(0.01);
});
