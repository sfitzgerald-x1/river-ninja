// THE PAVILION IS A CAP (the last containment review's tightest line: 0.26 m on seed 3): its roof is no landing — its
// top stands ≥ 2 m above what the measured lip reach (`lipReach` + LINE_TOP_MARGIN) grants from every surface the
// whole-map closure reaches past seal 1 (edge to edge). Mutation: the old 12.6 m pavilion fails.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { LINE_TOP_MARGIN, lipContain } from '../airReach';
import { buildAscent } from './build';
import { beyondSeal, reachClosure } from './closure';
import { ASCENT } from './layout';

function pavilionSlack(l: Level): { slack: number; from: string } {
  const pav = l.solids.find((s) => s.tag === 'crimson-pavilion')!;
  const sealed = l.forts.filter((f) => f.seal?.length);
  const B = ASCENT.bounds;
  const starts = beyondSeal(sealed[0].seal![sealed[0].seal!.length - 1]).slice(2, 12);
  const cl = reachClosure(l, { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1 }, starts.map((p) => ({ x: p.x, z: p.z, y: p.y })), sealed.flatMap((f) => f.seal!));
  const b = pav.box;
  let worst = { slack: Infinity, from: '' };
  cl.nodes.forEach((n, i) => {
    if (!cl.reached[i] || (n.x >= b.min.x && n.x <= b.max.x && n.z >= b.min.z && n.z <= b.max.z)) return;
    const d = Math.hypot(Math.max(b.min.x - n.x, 0, n.x - b.max.x), Math.max(b.min.z - n.z, 0, n.z - b.max.z));
    const slack = b.max.y - (n.y + lipContain(d, n.z > cl.phaseZ) + LINE_TOP_MARGIN);
    if (slack < worst.slack) worst = { slack, from: `(${n.x.toFixed(1)}, ${n.y.toFixed(2)}, ${n.z.toFixed(1)}) ${d.toFixed(1)} m off` };
  });
  return worst;
}

describe('the Empress pavilion is a cap', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: its roof stands ≥ 2 m beyond the lip reach from every reached surface`, { timeout: 300_000 }, () => {
      const w = pavilionSlack(buildAscent(seed));
      console.log(`pavilion (seed ${seed}): slack ${w.slack.toFixed(2)} m, tightest from ${w.from}`);
      expect(w.slack).toBeGreaterThanOrEqual(2);
    });
  it('the rule bites: the old 12.6 m pavilion', { timeout: 300_000 }, () => {
    const l = structuredClone(buildAscent(1));
    const pav = l.solids.find((s) => s.tag === 'crimson-pavilion')!;
    pav.box = box3(pav.box.min.x, pav.box.min.y, pav.box.min.z, pav.box.max.x, pav.box.max.y - 2.5, pav.box.max.z);
    expect(pavilionSlack(l).slack).toBeLessThan(2);
  });
});
