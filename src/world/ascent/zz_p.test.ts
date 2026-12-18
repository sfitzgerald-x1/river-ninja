import { test } from 'vitest';
import { buildAscent } from './build';
import { validateAscent, ascentSealProblems } from './validate';
import { checkAscentRoute } from './route';
test('p', () => {
  let t = performance.now();
  const l = buildAscent(1);
  console.log('BUILD', (performance.now() - t).toFixed(0), 'solids', l.solids.length, 'decor', l.decor.length, 'zones', l.zones.length, 'deep', l.zones.filter((z) => z.kind === 'deepWater').length);
  for (const f of l.forts) console.log('F', f.id, JSON.stringify(f.gate), JSON.stringify(f.seal), JSON.stringify(f.shrine));
  t = performance.now();
  const p = validateAscent(l);
  console.log('VALIDATE', (performance.now() - t).toFixed(0), p.length);
  for (const q of p.slice(0, 40)) console.log('P', q);
  for (const q of checkAscentRoute(l).slice(0, 20)) console.log('R', q);
  for (const q of ascentSealProblems(l)) console.log('S', q);
}, 300000);
