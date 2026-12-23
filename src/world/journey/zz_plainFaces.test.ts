// @ts-nocheck
// PROBE ONLY: WHERE THE REACH SEARCH's LIMIT CAN HIDE A WAY. The real player runs along ONE plain wall twice in a flight and is 4.5 m over his footing after 42 m,
// without Phase (the Movement Audit); the search allows 31 m by a wall. So: every plain face near a seal's line that is long enough to carry him past it. Faces as
// the search takes them (no cylinder, trunk, vine, nothing that sheds him), joined along one line where the gap between two is at most 7 m (a kick and a dash carry him over).
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { beyondSeal } from '../ascent/closure';
const GAP = 7, NEAR = 55, LONG = 12; // (55 m: the mechanics lead's radius)
for (const seed of [1, 2, 3])
  it(`plain faces near the seals, seed ${seed}`, { timeout: 1_200_000 }, () => {
    const l = buildJourney(seed), ph = new PhysicsWorld(l), sealed = [2, 1, 3].map((id) => l.forts.find((f) => f.id === id)).filter((f) => f?.seal?.length); // (the Dragon Empress's first: the captain, d206f368)
    console.log(`FACES seed ${seed}: main, ${l.solids.filter((s) => s.tag?.startsWith('sakura-')).length} pieces of the sakura maze`);
    const lines = new Map();
    for (const s of l.solids) {
      if (s.shape === 'cylinder' || s.tag === 'trunk' || s.tag === 'vine' || s.slideTop) continue;
      const b = s.box;
      if (b.max.y - b.min.y < 2) continue;
      for (const axis of ['x', 'z']) {
        const [a0, a1] = [b.min[axis], b.max[axis]], o = axis === 'x' ? 'z' : 'x';
        if (a1 - a0 < 1) continue;
        for (const n of [-1, 1]) {
          const p = n < 0 ? b.min[o] : b.max[o], key = `${axis}${n}${Math.round(p * 5)}`;
          (lines.get(key) ?? lines.set(key, { axis, n, p, q: [] }).get(key)).q.push({ a0, a1, s });
        }
      }
    }
    let shown = 0;
    for (const f of sealed) {
      const S = f.seal.at(-1), past = beyondSeal(S, l), c = { x: (S.min.x + S.max.x) / 2, z: (S.min.z + S.max.z) / 2 }, d = { x: past[3].x - c.x, z: past[3].z - c.z };
      const on = Math.abs(d.x) > Math.abs(d.z) ? 'x' : 'z', sign = Math.sign(d[on]), line = sign > 0 ? S.max[on] : S.min[on], beyond = (v) => (v - line) * sign;
      const found = [];
      for (const L of lines.values()) {
        const q = [...L.q].sort((a, b) => a.a0 - b.a0), runs = [];
        for (const e of q) { const r = runs.at(-1); if (r && e.a0 <= r.a1 + GAP) (r.a1 = Math.max(r.a1, e.a1)), r.s.push(e.s); else runs.push({ a0: e.a0, a1: e.a1, s: [e.s] }); }
        for (const r of runs) {
          if (r.a1 - r.a0 < LONG) continue;
          // how near it comes to the seal's line, and on which side its ends lie
          const ends = L.axis === on ? [beyond(r.a0), beyond(r.a1)] : [beyond(L.p), beyond(L.p)], lo = Math.min(...ends), hi = Math.max(...ends);
          if (lo > 0 || hi < -NEAR) continue; // (all of it past the line, or too far before it)
          // the ground at its foot, on its open side
          const mid = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => r.a0 + (r.a1 - r.a0) * t).map((a) => (L.axis === 'x' ? [a, L.p + L.n * 0.6] : [L.p + L.n * 0.6, a])), g = mid.map(([x, z]) => ph.terrainHeight(x, z)), top = Math.max(...r.s.map((s) => s.box.max.y));
          if (top - Math.min(...g) < 2) continue; // (buried)
          // the highest place at its foot he could take off from: any top or ground within his launch band (2.3 m), at least 2.5 m under the wall's own top
          let foot = -Infinity;
          for (let a = r.a0 - 2; a <= r.a1 + 2; a += 0.5) for (const o of [0.6, 1.4, 2.2]) { const [x, z] = L.axis === 'x' ? [a, L.p + L.n * o] : [L.p + L.n * o, a]; foot = Math.max(foot, ph.groundHeight(x, z, top - 2.5).y); }
          if (top - foot < 2.5) foot = top - 2.5;
          const tags = [...new Set(r.s.map((s) => s.tag ?? s.material))].slice(0, 5).join(', ');
          found.push({ hi, text: `${L.axis === on ? (hi > 0 ? 'RUNS ACROSS THE LINE' : `ends ${(-hi).toFixed(1)} m before it`) : `lies across his way ${(-hi).toFixed(1)} m before it`}: along ${L.axis} ${r.a0.toFixed(1)}…${r.a1.toFixed(1)} (${(r.a1 - r.a0).toFixed(0)} m), face at ${L.axis === 'x' ? 'z' : 'x'} ${L.p.toFixed(1)}, open to ${L.n > 0 ? '+' : '-'}; ground ${Math.min(...g).toFixed(1)}…${Math.max(...g).toFixed(1)}, top ${top.toFixed(1)}, ${(top - foot).toFixed(1)} m over the highest footing beside it (${foot.toFixed(1)}); ${r.s.length} pieces: ${tags}` });
        }
      }
      found.sort((a, b) => b.hi - a.hi);
      console.log(`FACES seed ${seed}, seal ${f.id} (${on} ${line.toFixed(1)}, on toward ${sign > 0 ? '+' : '-'}${on}): ${found.length} plain faces of ${LONG} m or more that reach within ${NEAR} m before the line`);
      for (const q of found.slice(0, 60)) console.log(`FACES seed ${seed}, seal ${f.id}: ${q.text}`);
      shown += found.length;
    }
    expect(sealed.length).toBe(3);
    expect(shown).toBeGreaterThan(0);
  });
