// @ts-nocheck
import { it } from 'vitest';
import { PhysicsWorld } from '../../../core/physics';
import { CLOSURE_OPTS, reachClosure } from '../../ascent/closure';
import { buildJourney } from '../../ascent/journey';
import { wayPatches } from '../../ascent/validate';
import { fortGraph } from './graph';
it('the palace, touch and go, without one kind of top', { timeout: 7_200_000 }, () => {
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed), B = L.bounds, ph = new PhysicsWorld(L), g = fortGraph(L), gates = L.barredGates;
    const open = [1, 2, 3], shut = gates.filter((q) => !open.some((i) => gates.find((m) => m.id === i).groups.join() === q.groups.join()));
    const hall = g.spaces.find((s) => s.id === 'HALL').box;
    console.log(`GUARD seed ${seed}: the level's bounds x ${B.min.x}…${B.max.x}, z ${B.min.z}…${B.max.z}; the audience hall x ${hall.min.x}…${hall.max.x}, z ${hall.min.z}…${hall.max.z}; bars shut: ${shut.map((q) => q.id).join(', ')}`);
    const starts = [[28, 755], [56, 947]].map(([x, z]) => ({ x, z, y: ph.groundHeight(x, z, 85).y }));
    const base = new Set();
    for (const [slide, untouched] of [['none', undefined], ['touch', 'pagoda'], ['touch', 'court-coping']]) {
      CLOSURE_OPTS.untouched = untouched;
      CLOSURE_OPTS.phase = 'always'; CLOSURE_OPTS.slideTops = slide;
      const t0 = Date.now(), cl = reachClosure(L, { x0: B.min.x, z0: 690, x1: B.max.x, z1: B.max.z }, starts, shut.flatMap((q) => q.bar), { exact: true });
      CLOSURE_OPTS.phase = 'auto'; CLOSURE_OPTS.slideTops = 'touch';
      const inS = (n) => g.spaces.filter((s) => (s.parts ?? [s.box]).some((b) => n.x > b.min.x && n.x < b.max.x && n.z > b.min.z && n.z < b.max.z && n.y + 0.05 > b.min.y && n.y + 0.05 < b.max.y)).map((s) => s.id);
      const spaces = new Set(cl.nodes.flatMap((n, i) => (cl.reached[i] ? inS(n) : [])));
      const off = (n) => Math.hypot(Math.max(hall.min.x - n.x, 0, n.x - hall.max.x), Math.max(hall.min.z - n.z, 0, n.z - hall.max.z));
      const hill = cl.nodes.map((n, i) => ({ n, i })).filter(({ n }) => !n.solid && !inS(n).length && ((n.y > 74 && n.x < hall.max.x && off(n) < 60) || (n.x < -40.5 && n.z > 788.6 && n.z < 870)));
      const got = hill.filter(({ i }) => cl.reached[i]);
      const P = (q) => wayPatches(q.map(({ n }) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((a, b) => b.n - a.n).slice(0, 10).map((w) => `${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}`).join('; ');
      console.log(`GUARD seed ${seed}, slide-off tops ${slide === 'none' ? 'nothing to him (lower bound)' : slide === 'touch' ? `TOUCHED IN FLIGHT, but for every ${untouched}` : 'STOOD ON (upper bound)'}: ${cl.reached.reduce((a, v) => a + v, 0)} places, ${((Date.now() - t0) / 1000).toFixed(0)} s; spaces ${[...spaces].sort().join(' ')}; hall ${spaces.has('HALL') ? 'REACHED' : 'not reached'}`);
      console.log(`GUARD    hillside (over 74 m within 60 m of the hall, and all ground west of x -40.5, z 788.6 to 870): ${hill.length} standing places, ${got.length} REACHED; all: ${P(hill)}`);
      if (got.length) {
        console.log(`GUARD    reached: ${P(got)}`);
        const first = got.sort((a, b) => cl.route(a.i).length - cl.route(b.i).length)[0], top = [...got].sort((a, b) => b.n.y - a.n.y)[0];
        for (const [w, q] of [['shortest way', first], ['to the highest', top]]) console.log(`GUARD    ${w}: ${cl.route(q.i).map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ` #${n.solid.id} ${n.solid.tag}` : ''}`).join(' → ')}`);
      }
      if (slide === 'none') spaces.forEach((q) => base.add(q));
      const say = (i) => cl.route(i).map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ` #${n.solid.id} ${n.solid.tag}${n.solid.slideTop ? ' SHEDS' : ''}` : ''}`).join(' → ');
      for (const q of spaces) if (slide !== 'none' && !base.has(q)) { const i = cl.nodes.findIndex((n, k) => cl.reached[k] && inS(n).includes(q)); console.log(`GUARD    ONLY WITH THIS: ${q}, by ${say(i)}`); }
      if (slide === 'touch') { const by = new Map(); cl.nodes.forEach((n, k) => { if (cl.touched[k] && n.solid) by.set(n.solid.id, [n.solid, (by.get(n.solid.id)?.[1] ?? 0) + 1]); }); console.log(`GUARD    tops touched: ${by.size}: ${[...by.values()].map(([q, n]) => `#${q.id} ${q.tag} x ${q.box.min.x.toFixed(1)}…${q.box.max.x.toFixed(1)} z ${q.box.min.z.toFixed(1)}…${q.box.max.z.toFixed(1)} top ${q.box.max.y.toFixed(1)} (${n})`).join(' | ')}`); }
      // THE WALLS ON THAT SIDE (the lead, 35c29b85: 8.2 m over the highest foothold within 40 m on the garden's side)
      const walls = L.solids.filter((q) => ['court-wall', 'yard-wall', 'lintel', 'gatehouse', 'stair-tower'].includes(q.tag) && q.box.max.y > 76 && q.box.max.x > -42.5 && q.box.min.x < -28 && q.box.min.z > 780 && q.box.max.z < 880);
      for (const q of walls) {
        const top = q.box.max.y + (L.solids.some((c) => c.tag === 'court-coping' && Math.abs(c.box.min.y - q.box.max.y) < 0.01 && c.box.min.x < q.box.max.x && c.box.max.x > q.box.min.x && c.box.min.z < q.box.max.z && c.box.max.z > q.box.min.z) ? 0.3 : 0);
        const say2 = [26, 40, 55].map((far) => { let hi = null; cl.nodes.forEach((n, i) => { if (!cl.reached[i] || n.x < -40.5) return; const d = Math.hypot(Math.max(q.box.min.x - n.x, 0, n.x - q.box.max.x), Math.max(q.box.min.z - n.z, 0, n.z - q.box.max.z)); if (d <= far && (!hi || n.y > hi.n.y)) hi = { n, d }; }); return hi ? `within ${far} m (${hi.n.x.toFixed(1)}, ${hi.n.y.toFixed(1)}, ${hi.n.z.toFixed(1)})${hi.n.solid ? ` #${hi.n.solid.id} ${hi.n.solid.tag}` : ' ground'}, ${hi.d.toFixed(1)} m off: ${(top - hi.n.y).toFixed(2)} m` : `within ${far} m none`; });
        if (slide === 'touch') console.log(`GUARD    wall #${q.id} ${q.tag} x ${q.box.min.x}…${q.box.max.x} z ${q.box.min.z}…${q.box.max.z} top ${top.toFixed(1)}: ${say2.join(' | ')}`);
      }
      const h0 = cl.nodes.findIndex((n, i) => cl.reached[i] && inS(n).includes('HALL'));
      if (h0 >= 0) console.log(`GUARD    into the hall: ${cl.route(h0).map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ` #${n.solid.id} ${n.solid.tag}` : ''}`).join(' → ')}`);
    }
  }
  CLOSURE_OPTS.untouched = undefined;
});
