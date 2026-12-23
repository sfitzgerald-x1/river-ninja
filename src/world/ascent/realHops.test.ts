// THE MODEL ACCEPTS EVERY HOP THE REAL PLAYER HAS MADE (src/world/realHops.ts): were it shorter than him, a level he can break out
// of would pass. Each hop is asked as ONE jump (the closure's own edge test), never through a relay.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { airReach, airReachContain } from '../airReach';
import { EARTH_FLIGHT_NEVER, flatHops, levelHops, ONCE_MARGIN, realEarthRise, realReach } from '../realHops';
import { airAcross, CLOSURE_OPTS, REACH, edgeSlack, reachClosure, realLimit } from './closure';
import { buildJourney } from './journey';
import { RONIN_ROOF } from './roninRoof';

afterEach(() => { CLOSURE_OPTS.phase = 'auto'; });

describe('the reach model against the real player', () => {
  it('accepts every flat gap he has crossed, and not just any gap', () => {
    const short = flatHops().filter((h) => airAcross(14, h.rise, h.onto, h.phase) < h.gap).map((h) => `${h.what}: ${h.gap} m, the model stops at ${airAcross(14, h.rise, h.onto, h.phase).toFixed(1)}`);
    expect(short).toEqual([]);
    expect(flatHops().length).toBeGreaterThan(20);
    expect(airAcross(14, 0, 'solid', false)).toBeLessThan(35);
    expect(airAcross(14, 6, 'terrain', true)).toBe(0);
  });

  it('the closure’s limit is EXACTLY the longer of the old tables and the file’s answer, at every height', () => {
    const rises = [...new Set([...flatHops().map((q) => q.rise), 0, REACH.airRise, realEarthRise()])].sort((a, b) => a - b);
    for (const onto of ['solid', 'terrain'] as const) for (const phase of [false, true]) for (let k = -260; k <= 20 * realEarthRise(); k++) {
      const rise = k / 20, r = Math.min(rise, REACH.airRise);
      const table = airReach(14, r, onto, 'max') * REACH.slack, fixture = airReachContain(14, r, onto, phase) * (phase ? REACH.slack : 1);
      // (between two heights the lower landing's limit, its margin with it: an edge 5 cm up is crossed to as from its own height)
      const h = onto === 'solid' ? r : rise, step = rises.filter((q) => q <= h + 1e-9).pop() ?? h;
      const real = Math.max(realLimit(h, onto, phase), realLimit(Math.max(step, Math.min(h, rises[0])), onto, phase));
      expect(airAcross(14, rise, onto, phase), `${onto}, ${phase ? 'with' : 'without'} Phase, ${rise} m up`).toBeCloseTo(Math.max(table, fixture, real), 9);
    }
    expect(airAcross(14, realEarthRise() + 0.01, 'terrain')).toBe(airReach(14, REACH.airRise, 'terrain', 'max') * REACH.slack);
  });

  it('an unmeasured height takes the nearest lower landing’s distance of its own kind, and higher is never farther', () => {
    for (const onto of ['solid', 'terrain'] as const) for (const phase of [false, true]) {
      const own = flatHops().filter((h) => h.onto === onto && h.phase === phase), heights = [...new Set(own.map((h) => h.rise))].sort((a, b) => a - b);
      expect(heights.length).toBeGreaterThan(2);
      for (let k = -400; k < 109; k++) {
        const rise = k / 20, at = heights.filter((h) => h <= rise + 1e-9).pop(), what = `${onto}, ${phase ? 'with' : 'without'} Phase, ${rise} m up`;
        // (bare earth from EARTH_FLIGHT_NEVER up: no flight at all)
        if (onto === 'terrain' && rise >= EARTH_FLIGHT_NEVER) expect(realReach(rise, onto, phase), what).toBe(0);
        else if (at !== undefined) expect(realReach(rise, onto, phase), what).toBeGreaterThanOrEqual(Math.max(...own.filter((h) => h.rise >= at).map((h) => h.gap)));
        expect(realReach((k + 1) / 20, onto, phase), what).toBeLessThanOrEqual(realReach(rise, onto, phase));
      }
    }
    for (let k = -400; k < 109; k++) {
      for (const phase of [false, true]) expect(realReach(k / 20, 'solid', phase)).toBeGreaterThanOrEqual(realReach(k / 20, 'terrain', phase));
      for (const onto of ['solid', 'terrain'] as const) expect(realReach(k / 20, onto, true)).toBeGreaterThanOrEqual(realReach(k / 20, onto, false));
    }
    // (a raised row searched once carries 2 m more, but bare earth never more than the long-searched row under it)
    for (const h of flatHops()) if (h.long) expect(realReach(h.rise, h.onto, h.phase), h.what).toBe(h.gap);
    expect(realReach(2.25, 'terrain', false)).toBe(realReach(2, 'terrain', false));
    expect(realReach(4, 'solid', false)).toBe(22.5 + ONCE_MARGIN);
    // (bare earth LOWER than its first row: the built edge's)
    expect(realReach(-1, 'terrain', false)).toBe(realReach(-1, 'solid', false));
    expect(realReach(0, 'terrain', false)).toBeLessThan(realReach(0, 'solid', false));
  });

  it('THE SEARCH ITSELF looks as far as the limits allow: from one deck to another at the longest gap, level to 20 m down', () => {
    const refused: string[] = [];
    for (const phase of [false, true]) for (const rise of [0, -3, -7, -12, -20]) {
      CLOSURE_OPTS.phase = phase ? 'always' : 'never';
      const gap = Math.floor(airAcross(14, rise, 'solid', phase));
      const deck = (id: number, z0: number, z1: number, y: number): Solid => ({ id, box: box3(-3, y - 1, z0, 3, y, z1), material: 'wood', tag: 'deck' });
      const L = { terrain: terrainFromFn(-20, -40, 1, 41, 141, () => -80), zones: [], rivers: [], decor: [], forts: [], checkpoints: [], spawns: { player: { x: 0, y: 0, z: -8 }, playerYaw: 0, enemies: [] }, solids: [deck(1, -16, 0, 0), deck(2, gap, gap + 12, rise)] } as unknown as Level;
      const cl = reachClosure(L, { x0: -10, z0: -20, x1: 10, z1: 80 }, [{ x: 0.5, y: 0, z: -7.5 }]);
      if (!cl.nodes.some((n, i) => cl.reached[i] && n.solid?.id === 2)) refused.push(`${gap} m, ${-rise} m lower, ${phase ? 'with' : 'without'} Phase`);
    }
    expect(refused).toEqual([]);
  });

  it('accepts every hop he has made on a level', { timeout: 600_000 }, () => {
    // (made before the Hollow Ronin's gatehouse had its coping, #523, and some of them on its roof: asked on the roof as it was)
    const bare = (seed: number): Level => { RONIN_ROOF.on = false; try { return buildJourney(seed); } finally { RONIN_ROOF.on = true; } };
    const built = new Map<number, Level>(), refused: string[] = [];
    for (const h of levelHops()) {
      const L = built.get(h.seed) ?? built.set(h.seed, bare(h.seed)).get(h.seed)!;
      CLOSURE_OPTS.phase = h.phase ? 'always' : 'never';
      const [x, y, z] = h.from, [u, v, w] = h.to, pad = 14;
      const cl = reachClosure(L, { x0: Math.floor(Math.min(x, u) - pad), x1: Math.ceil(Math.max(x, u) + pad), z0: Math.floor(Math.min(z, w) - pad), z1: Math.ceil(Math.max(z, w) + pad) }, []);
      const d = (i: number) => Math.hypot(cl.nodes[i].x - x, cl.nodes[i].z - z);
      const stood = cl.near(x, z, 2.5).filter((i) => Math.abs(cl.nodes[i].y - y) <= 1).sort((a, b) => d(a) - d(b))[0];
      const land = cl.near(u, w, h.within).filter((i) => Math.abs(cl.nodes[i].y - v) <= (h.within > 2 ? 2.5 : 1));
      const from = stood === undefined ? [] : [...new Set([stood, ...cl.walkFrom([cl.nodes[stood]])])];
      const ok = from.some((s) => land.some((t) => { const e = edgeSlack(cl, s, t); return e.h <= 0 && e.rise <= 0 && cl.arcClear(s, t); }));
      if (!from.length || !land.length) refused.push(`seed ${h.seed} ${h.what}: NOT ASKED (${from.length} places to start, ${land.length} to land)`);
      else if (!ok) refused.push(`seed ${h.seed} ${h.what}`);
    }
    expect(refused).toEqual([]);
  });
});
