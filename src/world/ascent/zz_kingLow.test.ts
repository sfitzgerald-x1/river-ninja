// @ts-nocheck
// PROBE ONLY: the low ground east of the Bandit King's gate, round (-24, -98): he can walk there with the seal shut (the Movement Audit). How high and how far is it from there up to
// the road past the seal, at (-39, -96)? On the bare ground, 0.5 m cells; what he can walk: at most 50 degrees and 0.6 m a cell; the gate itself is shut. And what the search reaches.
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from './journey';
import { CLOSURE_OPTS, reachClosure } from './closure';
for (const seed of [1, 2, 3])
  it(`the low ground beside the King's gate, seed ${seed}`, { timeout: 1_800_000 }, () => {
    const L = buildJourney(seed), ph = new PhysicsWorld(L), B = L.bounds, S = L.forts.find((q) => q.id === 1).seal.at(-1);
    const C = 0.5, x0 = -62, z0 = -114, nx = 124, nz = 100, X = (i) => x0 + (i % nx) * C, Z = (i) => z0 + Math.floor(i / nx) * C;
    const h = [], ok = [];
    for (let i = 0; i < nx * nz; i++) {
      const x = X(i), z = Z(i); h[i] = ph.terrainHeight(x, z);
      ok[i] = ph.terrain.slopeDeg(x, z) <= 50 && !(x > S.min.x - 1.2 && x < S.max.x + 1.2 && z > S.min.z - 0.5 && z < S.max.z + 0.5);
    }
    const flood = (x, z) => {
      let s = -1; for (let i = 0; i < nx * nz; i++) if (ok[i] && (s < 0 || Math.hypot(X(i) - x, Z(i) - z) < Math.hypot(X(s) - x, Z(s) - z))) s = i;
      const got = new Set([s]), q = [s];
      while (q.length) { const i = q.pop(), c = i % nx; for (const j of [c > 0 ? i - 1 : -1, c < nx - 1 ? i + 1 : -1, i - nx, i + nx]) if (j >= 0 && j < nx * nz && ok[j] && !got.has(j) && Math.abs(h[j] - h[i]) <= 0.6) got.add(j), q.push(j); }
      return got;
    };
    const low = flood(-24, -98), road = flood(-39, -96), at = (i) => `(${X(i).toFixed(1)}, ${h[i].toFixed(1)}, ${Z(i).toFixed(1)})`;
    const range = (set) => { const a = [...set]; const f = (g) => `${Math.min(...a.map(g)).toFixed(1)}…${Math.max(...a.map(g)).toFixed(1)}`; return `${a.length} cells, x ${f(X)}, z ${f(Z)}, y ${f((i) => h[i])}`; };
    console.log(`LOW seed ${seed}: the low ground: ${range(low)}; the road past the seal: ${range(road)}; joined on foot: ${[...low].some((i) => road.has(i))}; the low ground before the gate's line too: ${[...low].some((i) => Z(i) < S.min.z)}`);
    // (from the box he named only, up to the road's own ground behind the gate)
    const from = [...low].filter((i) => X(i) >= -33.5 && X(i) <= -4 && Z(i) >= -106 && Z(i) <= -80), to = [...road].filter((i) => Z(i) > S.max.z);
    console.log(`LOW seed ${seed}: ${from.length} low cells in x -33…-4, z -106…-80; ${to.length} cells of the road behind the gate`);
    for (const far of [2, 4, 6, 9, 13, 18, 24]) {
      let best = null; for (const a of from) for (const b of to) { const d = Math.hypot(X(a) - X(b), Z(a) - Z(b)); if (d <= far && (!best || h[b] - h[a] < best.up)) best = { up: h[b] - h[a], a, b, d }; }
      console.log(`LOW seed ${seed}: at most ${far} m away: ${best ? `the least climb ${best.up.toFixed(1)} m, from ${at(best.a)} to ${at(best.b)}, ${best.d.toFixed(1)} m` : 'none'}`);
    }
    for (let z = -106; z <= -80; z += 2) console.log(`LOW seed ${seed} ground at z ${z}: ${Array.from({ length: 14 }, (_, k) => -43 + k * 3).map((x) => `${x}: ${ph.terrainHeight(x, z).toFixed(1)} (${ph.terrain.slopeDeg(x, z).toFixed(0)}°)`).join(', ')}`);
    const near = L.solids.filter((s) => s.box.max.x > -44 && s.box.min.x < -4 && s.box.max.z > -101 && s.box.min.z < -80 && s.tag !== 'trunk');
    console.log(`LOW seed ${seed} solids there, trunks left out (${L.solids.filter((s) => s.tag === 'trunk' && s.box.max.x > -44 && s.box.min.x < -4 && s.box.max.z > -101 && s.box.min.z < -80).length}): ${near.map((s) => `${s.tag ?? s.material} ${s.id} (${((s.box.min.x + s.box.max.x) / 2).toFixed(1)}, ${((s.box.min.z + s.box.max.z) / 2).toFixed(1)}) y ${s.box.min.y.toFixed(1)}…${s.box.max.y.toFixed(1)}${s.slideTop ? ' sheds' : ''}`).join('; ')}`);
    const was = CLOSURE_OPTS.phase; CLOSURE_OPTS.phase = 'never';
    let cl; try { cl = reachClosure(L, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, [{ ...L.spawns.player }], L.forts.flatMap((q) => q.seal ?? [])); } finally { CLOSURE_OPTS.phase = was; }
    const got = cl.nodes.filter((n, i) => cl.reached[i] && n.x > -44 && n.x < -4 && n.z > S.max.z && n.z < -80).sort((a, b) => b.y - a.y);
    const inRoad = got.filter((n) => road.has(Math.round((n.z - z0) / C) * nx + Math.round((n.x - x0) / C)) && !low.has(Math.round((n.z - z0) / C) * nx + Math.round((n.x - x0) / C)));
    console.log(`LOW seed ${seed} the search, no Phase, seal shut: ${got.length} places reached behind the line there; on the road's ground ${inRoad.length}; the highest: ${got.slice(0, 10).map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)}) ${n.solid?.tag ?? 'ground'}`).join(' ')}`);
    expect(from.length).toBeGreaterThan(0); expect(to.length).toBeGreaterThan(0);
  });
