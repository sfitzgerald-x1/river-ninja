// @ts-nocheck
// PROBE ONLY: the rock beside the Bandit King's gate (the two sides of the temple stairs' cut, up to 21.7), seeds 1 to 3, the seal shut, no Phase.
// 1. EVERY solid within 14 m of the gate, on BOTH sides, of any shape or size: is any of the cut's side built and not earth? 2. The ground's profile across each side.
// 3. Can he stand up there (footings the search knows), and does the search reach any of them, before the gate's line or behind it?
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from './journey';
import { CLOSURE_OPTS, reachClosure } from './closure';
for (const seed of [1, 2, 3])
  it(`the rock beside the King's gate, seed ${seed}`, { timeout: 1_800_000 }, () => {
    const L = buildJourney(seed), ph = new PhysicsWorld(L), B = L.bounds, f = L.forts.find((q) => q.id === 1), S = f.seal.at(-1);
    const own = (s) => ['seal-post', 'seal-lintel'].includes(s.tag);
    const X0 = S.min.x - 1, X1 = S.max.x + 1, off = (b) => Math.hypot(Math.max(b.min.x - X1, 0, X0 - b.max.x), Math.max(b.min.z - S.max.z, 0, S.min.z - b.max.z));
    const near = L.solids.filter((s) => off(s.box) <= 14).sort((a, b) => off(a.box) - off(b.box));
    console.log(`RIM seed ${seed}: gate x ${S.min.x.toFixed(1)}…${S.max.x.toFixed(1)}, z ${S.min.z.toFixed(1)}…${S.max.z.toFixed(1)}; ${near.length} solids of any kind within 14 m, both sides`);
    for (const s of near) {
      const b = s.box, g = Math.min(...[[b.min.x - 0.4, b.min.z - 0.4], [b.max.x + 0.4, b.min.z - 0.4], [b.min.x - 0.4, b.max.z + 0.4], [b.max.x + 0.4, b.max.z + 0.4]].map(([x, z]) => ph.terrainHeight(x, z)));
      console.log(`RIM seed ${seed} solid ${s.id} ${s.tag ?? s.material}${s.shape === 'cylinder' ? ' round' : ''}: x ${b.min.x.toFixed(1)}…${b.max.x.toFixed(1)}, z ${b.min.z.toFixed(1)}…${b.max.z.toFixed(1)}, y ${b.min.y.toFixed(1)}…${b.max.y.toFixed(1)}, ${(b.max.y - g).toFixed(1)} m over its lowest corner, ${off(b).toFixed(1)} m off, ${b.min.z >= S.max.z ? 'BEHIND' : b.max.z <= S.min.z ? 'before' : 'beside'}; slideTop ${!!s.slideTop}, climbable ${s.climbable}${own(s) ? ' (the gate itself)' : ''}`);
    }
    for (const z of [-106, -104, -102, -101, -100, -98, -96])
      console.log(`RIM seed ${seed} ground at z ${z}: ${[-50, -48, -46, -44, -43, -42, -41, -40, -38, -36, -35, -34, -33, -32, -30, -28, -26].map((x) => `${x}: ${ph.terrainHeight(x, z).toFixed(1)} (${ph.terrain.slopeDeg(x, z).toFixed(0)}°)`).join(', ')}`);
    const was = CLOSURE_OPTS.phase; CLOSURE_OPTS.phase = 'never';
    let cl; try { cl = reachClosure(L, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, [{ ...L.spawns.player }], L.forts.flatMap((q) => q.seal ?? [])); } finally { CLOSURE_OPTS.phase = was; }
    const show = (what, test) => {
      const all = cl.nodes.map((n, i) => ({ n, got: !!cl.reached[i] })).filter(({ n }) => test(n)), got = all.filter((q) => q.got), y = all.map((q) => q.n.y);
      console.log(`RIM seed ${seed} ${what}: ${all.length} footings${all.length ? `, y ${Math.min(...y).toFixed(1)}…${Math.max(...y).toFixed(1)}` : ''}; reached ${got.length}${got.length ? `: ${got.sort((a, b) => b.n.y - a.n.y).slice(0, 12).map(({ n }) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)}) ${n.solid?.tag ?? 'ground'}`).join(' ')}` : ''}`);
    };
    const by = (n) => n.x > S.min.x - 20 && n.x < S.max.x + 20 && n.y > 12;
    show('over 12 m, BEFORE the line, within 20 m', (n) => by(n) && n.z <= S.min.z && n.z > S.min.z - 20);
    show('over 12 m, BEHIND the line, within 20 m', (n) => by(n) && n.z > S.min.z && n.z < S.max.z + 20);
    show('any height, BEHIND the line, within 20 m', (n) => n.x > S.min.x - 20 && n.x < S.max.x + 20 && n.z > S.max.z && n.z < S.max.z + 20);
    // (the control: the places right before the door have to be there and reached)
    const door = cl.nodes.filter((n, i) => cl.reached[i] && Math.abs(n.x + 38) < 3 && n.z < S.min.z && n.z > S.min.z - 4);
    console.log(`RIM seed ${seed} control: ${door.length} places reached right before the door`);
    expect(door.length).toBeGreaterThan(0);
  });
