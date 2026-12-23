// PROBE ONLY: the reach search with the repair after a wall run onto a slide-off top, next to the one before it (`zz_closureOld.ts` = closure.ts of 297e1b66, unchanged). Same levels,
// starts, doors, switches. WITH SUCH TOPS AS ORDINARY ONES ('stand') EVERY entry must be the same; touched only ('touch') the places that go and come are listed. The entries: which places there are, reached, touched, cap, parent, wall, and the hops over a line. The control: one entry changed is seen. Times beside each other.
import { expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import * as fresh from './closure';
import { buildJourney } from './journey';
import * as old from './zz_closureOld';
type Opts = { phase: 'never' | 'always'; slideTops: 'touch' | 'stand'; enemies?: boolean };
type Start = { x: number; y: number; z: number };
type Out = ReturnType<typeof fresh.reachClosure>;
const sum = { old: 0, now: 0, runs: 0 };
/** the first difference, or '' */
function differs(a: Out, b: Out, line: number): string {
  if (a.nodes.length !== b.nodes.length) return `${a.nodes.length} places against ${b.nodes.length}`;
  for (let i = 0; i < a.nodes.length; i++) { const p = a.nodes[i], q = b.nodes[i]; if (p.x !== q.x || p.y !== q.y || p.z !== q.z || p.solid !== q.solid) return `place ${i} is another`; }
  for (const k of ['reached', 'touched', 'cap', 'parent', 'wall'] as const) for (let i = 0; i < a.nodes.length; i++) if (a[k][i] !== b[k][i]) return `${k}[${i}]: ${a[k][i]} against ${b[k][i]} at (${a.nodes[i].x}, ${a.nodes[i].y.toFixed(2)}, ${a.nodes[i].z})`;
  const [h, g] = [a, b].map((c) => c.hopsOver((n) => n.z < line).join(','));
  return h === g ? '' : `the hops over z ${line}`;
}
function both(name: string, L: Level, dom: fresh.Rect, starts: Start[], doors: Box3[], o: Opts, exact: boolean): string {
  const run = (m: typeof fresh | typeof old): { cl: Out; s: number } => {
    const was = { ...m.CLOSURE_OPTS }, t0 = Date.now();
    Object.assign(m.CLOSURE_OPTS, o);
    try { return { cl: m.reachClosure(L, dom, starts, doors, { exact }) as Out, s: (Date.now() - t0) / 1000 }; } finally { Object.assign(m.CLOSURE_OPTS, was); }
  };
  // (which one goes first changes from run to run: the second finds a warm machine)
  const first = sum.runs % 2 ? [run(old), run(fresh)] : [run(fresh), run(old)].reverse();
  const [a, b] = first, n = a.cl.reached.reduce((q, v) => q + v, 0);
  const raw = differs(a.cl, b.cl, (dom.z0 + dom.z1) / 2), bad = o.slideTops === 'stand' ? raw : '';
  if (raw && o.slideTops === 'touch') {
    const say = (q: { x: number; y: number; z: number; solid: Solid | null }) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})${q.solid ? ` ${q.solid.tag ?? 'solid'} ${q.solid.id}` : ''}`;
    for (const [what, p, q] of [['GONE', a.cl, b.cl], ['NEW', b.cl, a.cl]] as const) {
      const l = p.nodes.map((n, i) => ({ n, i })).filter(({ i }) => p.reached[i] && !q.reached[i]);
      console.log(`RUNCAP ${name}, ${exact ? 'exact' : 'rounded'}: ${what} ${l.length} places; touched tops ${p.touched.reduce((m, v) => m + v, 0)} against ${q.touched.reduce((m, v) => m + v, 0)}`);
      for (const { i } of l.slice(0, 3)) console.log(`RUNCAP    ${what}: ${p.route(i).slice(-6).map(say).join(' → ')}`);
    }
  }
  sum.old += a.s; sum.now += b.s; sum.runs++;
  // the control: one entry of a copy changed
  const spoiled = { ...b.cl, parent: Int32Array.from(b.cl.parent) }; spoiled.parent[spoiled.parent.length - 1] ^= 1;
  expect(differs(a.cl, spoiled, (dom.z0 + dom.z1) / 2), 'the control: a changed entry is seen').not.toBe('');
  expect(n, `${name}: the search went somewhere`).toBeGreaterThan(20);
  console.log(`RUNCAP ${name}, tops ${o.slideTops}, Phase ${o.phase}, ${exact ? 'exact' : 'rounded'}: ${n} reached of ${a.cl.nodes.length}; old ${a.s.toFixed(1)} s, new ${b.s.toFixed(1)} s; ${raw ? (bad ? `DIFFERENT: ${raw}` : `differs, as it may: ${raw}`) : 'the same, entry for entry'}`);
  return bad ? `${name}: ${bad}` : '';
}
const T = 5_400_000;
const flat = (solids: Solid[]): Level => ({ terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0), zones: [], rivers: [], decor: [], forts: [], checkpoints: [], spawns: { player: { x: 0, y: 0, z: -15 }, playerYaw: 0, enemies: [] }, solids }) as unknown as Level;
it('the halls of corner.test.ts', { timeout: T }, () => {
  const bad: string[] = [];
  for (const rock of [false, true]) for (const barred of [false, true]) {
    let id = 1;
    const s = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id: id++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', tag: 'wall' }) as Solid;
    const L = flat([s(-19, -1, 0, -5, 8.6, 1), s(5, -1, 0, 19, 8.6, 1), s(-5, 6, 0, 5, 8.6, 1), s(-19, -1, 25, 19, 8.6, 26), s(-19, -1, 1, -18, 8.6, 25), s(18, -1, 1, 19, 8.6, 25), s(-19, 8.6, 0, 19, 9.2, 26), ...(rock ? [s(8, -1, -24, 11, 9.5, -21)] : [])]);
    const start = rock ? { x: 9.5, y: 9.5, z: -22.5 } : { x: 0.5, y: 0, z: -15.5 };
    bad.push(both(`hall, ${rock ? 'rock' : 'ground'}, ${barred ? 'barred' : 'open'}`, L, { x0: -40, z0: -40, x1: 40, z1: 40 }, [start], barred ? [box3(-5, 0, -1, 5, 6, 0)] : [], { phase: 'always', slideTops: 'touch' }, true));
  }
  expect(bad.filter(Boolean)).toEqual([]);
});
for (const seed of [1, 2, 3]) it(`the forts, seed ${seed}`, { timeout: T }, () => {
  const L = buildJourney(seed), bad: string[] = [];
  for (const id of [1, 2, 3, 4]) {
    const f = L.forts.find((q) => q.id === id)!, b = f.bounds;
    const dom = { x0: b.min.x - 75, z0: b.min.z - 75, x1: b.max.x + 75, z1: b.max.z + 75 };
    const starts = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((p) => p.x >= dom.x0 && p.x <= dom.x1 && p.z >= dom.z0 && p.z <= dom.z1).map((p) => ({ x: p.x, y: p.y, z: p.z }));
    const doors = [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])];
    for (const slideTops of ['touch', 'stand'] as const) for (const exact of [false, true]) bad.push(both(`seed ${seed} fort ${id}`, L, dom, starts, doors, { phase: 'never', slideTops }, exact));
    if (seed === 1) bad.push(both(`seed 1 fort ${id}`, L, dom, starts, doors, { phase: 'always', slideTops: 'touch' }, true));
  }
  expect(bad.filter(Boolean)).toEqual([]);
});
it('the whole level before the Ronin’s seal, and the palace, seed 1', { timeout: T }, () => {
  const L = buildJourney(1), B = L.bounds, sealed = L.forts.filter((q) => q.seal?.length), bad: string[] = [];
  const last = sealed[1].seal!, starts = fresh.beyondSeal(last[last.length - 1], L).slice(2, 12).map((p) => ({ x: p.x, y: p.y, z: p.z }));
  bad.push(both('the whole level, stage 3', L, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, starts, sealed.slice(2).flatMap((q) => q.seal!), { phase: 'never', slideTops: 'touch', enemies: true }, true));
  const ph = new PhysicsWorld(L), from = ([[28, 755], [56, 947]] as const).map(([x, z]) => ({ x, z, y: ph.groundHeight(x, z, 85).y }));
  bad.push(both('the palace, all gates shut', L, { x0: B.min.x, z0: 650, x1: B.max.x, z1: B.max.z }, from, (L.barredGates ?? []).flatMap((q) => q.bar), { phase: 'always', slideTops: 'touch' }, true));
  expect(bad.filter(Boolean)).toEqual([]);
});
it('the sum', () => {
  console.log(`RUNCAP in all ${sum.runs} pairs: old ${sum.old.toFixed(0)} s, new ${sum.now.toFixed(0)} s`);
  expect(sum.runs).toBe(4 + 3 * 16 + 4 + 2);
});
