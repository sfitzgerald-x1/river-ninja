// DRAFT — the structures coder's CUT 1A layout points (spawn → first fort), sent before its layout v0.7 lands. The
// terrain is shaped and tested against this copy until `ASCENT` carries the same numbers; then this file is deleted.
import { ASCENT, type AscentLayout } from './ascent/layout';

/** S-bend of the 1A road about the view axis: amplitude 3 m, period 30.5 m (the structures coder's numbers). */
function sBend(): [number, number, number][] {
  const a = [57.98, -272.29];
  const b = [53.7, -242.6];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / L;
  const uz = (b[1] - a[1]) / L;
  const out: [number, number, number][] = [];
  for (let s = 0; s <= L + 1e-6; s += L / 8) {
    const off = 3 * Math.sin((2 * Math.PI * s) / 30.5);
    out.push([+(a[0] + ux * s - uz * off).toFixed(2), +(2 + (0.6 * s) / L).toFixed(2), +(a[1] + uz * s + ux * off).toFixed(2)]);
  }
  return out;
}

export function ascent1ADraft(): AscentLayout {
  const L: AscentLayout = structuredClone(ASCENT);
  L.bounds = { ...L.bounds, z0: -330 };
  const spawn = L.stops.find((s) => s.kind === 'spawn')!;
  spawn.centre = [62, -300];
  spawn.y = 2;
  spawn.pad = { x0: 59, z0: -303, x1: 65, z1: -297 };
  spawn.annex = [];
  const camp = L.stops.find((s) => s.kind === 'camp')!;
  camp.centre = [52, -231];
  camp.y = 3;
  camp.pad = { x0: 40, z0: -243, x1: 64, z1: -219 };
  const grove = L.paths.find((p) => p.id === 'grove')!;
  grove.width = 3.6;
  grove.points = [[63.09, 2, -307.52], [62, 2, -300], ...sBend(), [56.5, 3, -236], [57, 3, -229], [55, 3, -219.5], [64, 3.2, -210], [68, 3.6, -195], [60, 4, -181], [47, 4.4, -173], [42, 4.8, -163]];
  const toll = L.paths.find((p) => p.id === 'toll-road')!;
  toll.points = [[42, 4.8, -163], [38, 5, -156], [34, 6, -145], [16, 6, -145]];
  // the river's tail runs outside the valley's west wall
  const rp = L.river.points;
  const k = rp.findIndex((p) => p[2] <= -190);
  L.river.points = [...rp.slice(0, k + 1), [12, 1.5, -240], [8, 0.8, -290], [4, 0.3, -335]];
  // the squads on the old grove / camp positions follow the camp
  for (const g of L.groups) if (g.stop === 'camp') g.at = [52, -228];
  return L;
}
