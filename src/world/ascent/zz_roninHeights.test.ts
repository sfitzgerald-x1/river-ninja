// PROBE ONLY (the lead, 0363df18): is seed 100's high take-off before the Hollow Ronin's seal, over 90 m, on the seeds the game builds too? The order check's own
// third stage: seals 1 and 2 open, 3 shut, Berserk and Fire. Every place he could stand on over 90 m within 45 m of the seal's line, and which of them he comes to.
import { expect, it } from 'vitest';
import { beyondSeal, CLOSURE_OPTS, reachClosure, type CNode } from './closure';
import { buildJourney } from './journey';
import { wayPatches } from './validate';
const f = (v: number) => v.toFixed(1);
const at = (n: CNode) => `(${f(n.x)}, ${f(n.y)}, ${f(n.z)})${n.solid ? ` ${n.solid.tag ?? 'solid'} ${n.solid.id}` : ''}`;
const patches = (l: CNode[]) => wayPatches(l.map((n) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((a, b) => b.n - a.n);
const show = (l: CNode[], k = 10) => { const p = patches(l); return `${l.length} in ${p.length} patch(es)${p.slice(0, k).map((q) => `; ${q.n} at x ${q.x.join('…')}, z ${q.z.join('…')}, y ${q.y.join('…')}`).join('')}`; };
it('the heights before the third seal', { timeout: 7_200_000 }, () => {
  let control = 0;
  for (const seed of [1, 2, 3, 100]) for (const slideTops of ['touch', 'stand'] as const) {
    const l = buildJourney(seed), sealed = l.forts.filter((q) => q.seal?.length), last = sealed[1].seal!;
    const S = sealed[2].seal![sealed[2].seal!.length - 1], line = S.max.z, B = l.bounds;
    const starts = beyondSeal(last[last.length - 1], l).slice(2, 12);
    const was = { ...CLOSURE_OPTS };
    Object.assign(CLOSURE_OPTS, { enemies: true, phase: 'never', slideTops });
    const cl = reachClosure(l, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, starts.map((p) => ({ x: p.x, z: p.z, y: p.y })), sealed.slice(2).flatMap((q) => q.seal!), { exact: true });
    Object.assign(CLOSURE_OPTS, was);
    const near = cl.nodes.map((n, i) => ({ n, i })).filter(({ n, i }) => !cl.cap[i] && n.z <= line && n.z >= line - 45);
    const high = near.filter(({ n }) => n.y > 90), got = high.filter(({ i }) => cl.reached[i]);
    if (seed === 100) control = Math.max(control, high.length);
    expect(near.filter(({ i }) => cl.reached[i]).length, 'the search comes to the ground before the seal').toBeGreaterThan(100);
    console.log(`HIGH seed ${seed}, slide-off tops ${slideTops}, area the whole level: the seal's line z ${f(line)}, its floor y ${f(S.min.y)}; standing places over 90 m within 45 m of it: ${show(high.map((q) => q.n))}`);
    console.log(`HIGH seed ${seed}, slide-off tops ${slideTops}, area the whole level: … REACHED: ${show(got.map((q) => q.n))}`);
    for (const lo of [70, 75, 80, 85]) console.log(`HIGH seed ${seed}, slide-off tops ${slideTops}, area the whole level: over ${lo} m within 45 m, REACHED: ${show(near.filter(({ n, i }) => n.y > lo && cl.reached[i]).map((q) => q.n), 6)}`);
    const top = near.filter(({ i }) => cl.reached[i]).sort((a, b) => b.n.y - a.n.y)[0];
    if (top) console.log(`HIGH seed ${seed}, slide-off tops ${slideTops}, area the whole level: the highest place he comes to there ${at(top.n)}, by ${cl.route(top.i).slice(-14).map(at).join(' → ')}`);
    const anywhere = cl.nodes.filter((n, i) => cl.reached[i] && n.y > 90 && n.z <= line);
    console.log(`HIGH seed ${seed}, slide-off tops ${slideTops}, area the whole level: over 90 m anywhere before the line, REACHED: ${show(anywhere, 6)}`);
    const rocks = l.solids.filter((s) => s.climbable && s.box.max.y - s.box.min.y > 12 && s.box.max.z > line - 170 && s.box.min.z < line);
    console.log(`HIGH seed ${seed}, slide-off tops ${slideTops}, area the whole level: climbable faces over 12 m high within 170 m before the line: ${rocks.map((s) => `${s.tag ?? 'solid'} ${s.id} x ${f(s.box.min.x)}…${f(s.box.max.x)} z ${f(s.box.min.z)}…${f(s.box.max.z)} y ${f(s.box.min.y)}…${f(s.box.max.y)}`).join(' | ') || 'none'}`);
  }
  expect(control, 'the control: the high ground over 90 m on seed 100 is seen as standing places').toBeGreaterThan(0);
});
