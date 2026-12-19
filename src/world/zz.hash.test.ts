import { it } from 'vitest';
import { createHash } from 'node:crypto';
import { buildAscentPreview } from './relief';
import { ascent1ADraft, ascentJourneyDraft } from './relief.draft';
for (const [n, L] of [['1A', ascent1ADraft()], ['journey', ascentJourneyDraft()]] as const)
  for (const seed of [1, 2, 3, 7, 42])
    it(n + seed, () => {
      const lv = buildAscentPreview(L, seed).level;
      const h = createHash('sha256');
      h.update(Buffer.from(new Float64Array(lv.terrain.heights as ArrayLike<number>).buffer));
      h.update(JSON.stringify({ s: lv.solids, d: lv.decor, z: lv.zones, r: lv.rivers, f: (lv as any).falls }));
      console.log('HASH', n, seed, h.digest('hex').slice(0, 16));
    }, 900000);
