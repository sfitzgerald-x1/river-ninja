// @ts-nocheck
// PROBE ONLY: the sakura maze (snapshot 074cd941, switched on) judged by the search that counts a TOUCH of a shedding top. TOUCH: the three seals, seeds 1 to 3.
// COUNTED: how many shedding tops it touched, and how many near seal 1 (a run in which nothing was touched would prove nothing). LOWER: the control, the
// shedding walls round seal 1 cut down to H over their ground: where he gets past by a touch and not without, the touch is seen to work at this very place.
import { expect, it } from 'vitest';
import { buildJourney } from '../ascent/journey';
import { CLOSURE_OPTS } from '../ascent/closure';
import { ascentOrder } from '../ascent/validate';
import { PhysicsWorld } from '../../core/physics';
const T = { timeout: 3_600_000 }, gap = (a0, a1, b0, b1) => Math.max(0, a0 - b1, b0 - a1);
const judge = (l, mode, first = false) => {
  const was = CLOSURE_OPTS.slideTops;
  CLOSURE_OPTS.slideTops = mode; globalThis.FIRST_STAGE_ONLY = first;
  try { return ascentOrder({ ...l }); } finally { CLOSURE_OPTS.slideTops = was; globalThis.FIRST_STAGE_ONLY = false; } // (a new object: ascentOrder keeps its answer for a level)
};
const seal1 = (l) => l.forts.find((f) => f.id === 1).seal.at(-1);
const from = (l, b) => { const S = seal1(l); return Math.hypot(gap(b.min.x, b.max.x, S.min.x, S.max.x), gap(b.min.z, b.max.z, S.min.z, S.max.z)); };
const nearSeal = (l, r = 30) => {
  const list = l.solids.filter((s) => from(l, s.box) <= r).map(({ box: b, shape, slideTop, climbable }) => JSON.stringify([[b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => Math.round(v * 100) / 100), shape ?? 'box', !!slideTop, !!climbable])).sort();
  let h = 0xcbf29ce484222325n;
  for (const c of list.join('|')) h = ((h ^ BigInt(c.charCodeAt(0))) * 0x100000001b3n) & 0xffffffffffffffffn;
  return `${h.toString(16)}:${list.length}`;
};
const tags = (q) => JSON.stringify(q.reduce((a, n) => ({ ...a, [n.tag ?? '?']: (a[n.tag ?? '?'] ?? 0) + 1 }), {}));
for (const seed of [1, 2, 3])
  it(`seed ${seed}: the three seals`, T, () => {
    const l = buildJourney(seed), S = seal1(l);
    console.log(`PRINT seed ${seed}: the solids within 30 m of seal 1: ${nearSeal(l)}; seal at x ${S.min.x}…${S.max.x}, z ${S.min.z}…${S.max.z}`);
    for (const mode of ['touch', 'none']) {
      const o = judge(l, mode);
      console.log(`TOUCH seed ${seed} ${mode}: ${o.stages.map((s) => `${s.from} -> seal ${s.past}: ${s.surfaces} places, ${s.reached ? `GOT PAST ${s.reached}` : 'nothing past it'}`).join('; ')}`);
      console.log(`COUNTED seed ${seed} ${mode}: ${o.stages.map((s) => { const n = s.touchedTops.filter((q) => from(l, { min: q, max: q }) <= 60); return `seal ${s.past}: ${s.touchedTops.length} tops touched ${tags(s.touchedTops)}${s.past === 1 ? `, within 60 m of it ${n.length} ${tags(n)}` : ''}`; }).join('; ')}`);
      for (const s of o.stages) if (s.reached) console.log(`TOUCH seed ${seed} ${mode} way past seal ${s.past}: ${s.route.slice(Math.max(0, s.crosses - 6), s.crosses + 2).map((q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})${q.on ? ` ${q.on}` : ''}`).join(' > ')}`);
    }
  });
it('the control: the shedding walls round seal 1 cut down', T, () => {
  const l = buildJourney(1), ph = new PhysicsWorld(l), walls = l.solids.filter((s) => s.slideTop && s.shape !== 'cylinder' && s.tag !== 'trunk' && from(l, s.box) <= 90 && (s.tag?.includes('wall') || s.tag?.startsWith('sakura-')));
  const foot = new Map(walls.map(({ id, box: b }) => [id, Math.max(...[b.min.x - 0.6, (b.min.x + b.max.x) / 2, b.max.x + 0.6].flatMap((x) => [b.min.z - 0.6, (b.min.z + b.max.z) / 2, b.max.z + 0.6].map((z) => ph.terrainHeight(x, z))))]));
  console.log(`LOWER: ${walls.length} walls ${tags(walls)}, their tops ${Math.min(...walls.map((s) => s.box.max.y - foot.get(s.id))).toFixed(1)}…${Math.max(...walls.map((s) => s.box.max.y - foot.get(s.id))).toFixed(1)} m over the ground at their foot`);
  const got = [];
  for (const H of [2, 3, 3.5, 4, 4.5, 5, 6]) {
    const m = { ...l, solids: l.solids.map((s) => (foot.has(s.id) ? { ...s, box: { min: s.box.min, max: { ...s.box.max, y: Math.max(s.box.min.y + 0.1, Math.min(s.box.max.y, foot.get(s.id) + H)) } } } : s)) };
    const r = ['touch', 'none'].map((mode) => judge(m, mode, true).stages[0]);
    got.push(!!r[0].reached);
    console.log(`LOWER to ${H} m: touch ${r[0].reached ? 'GETS PAST' : 'nothing past it'} (${r[0].surfaces} places, ${r[0].touchedTops.length} tops touched), none ${r[1].reached ? 'GETS PAST' : 'nothing past it'} (${r[1].surfaces} places)${r[0].reached ? `; touch's way: ${r[0].route.slice(Math.max(0, r[0].crosses - 3), r[0].crosses + 1).map((q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})${q.on ? ` ${q.on}` : ''}`).join(' > ')}` : ''}`);
  }
  expect(got).toContain(true);
});
