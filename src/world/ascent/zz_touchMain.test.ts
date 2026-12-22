// PROBE ONLY (the lead, b7149360): main's journey, seed 1: every top that sheds him (slideTop, trunk, ward) within 25 m of a seal, a fort's door or a gate; from
// which ground he comes to he can touch it, with the powers he can have there (seals before it open, its own fort's shut)
import { it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { isUnstandableTop } from '../../mechanics/shared/kinematics';
import { CLOSURE_OPTS, reachClosure } from './closure';
import { buildJourney } from './journey';
const f = (v: number) => v.toFixed(1);
it('touch', () => {
  const L = buildJourney(1);
  const hull = (l: readonly Box3[]) => l.reduce((a, b) => box3(Math.min(a.min.x, b.min.x), Math.min(a.min.y, b.min.y), Math.min(a.min.z, b.min.z), Math.max(a.max.x, b.max.x), Math.max(a.max.y, b.max.y), Math.max(a.max.z, b.max.z)));
  const apart = (a: Box3, b: Box3) => Math.hypot(Math.max(a.min.x - b.max.x, b.min.x - a.max.x, 0), Math.max(a.min.z - b.max.z, b.min.z - a.max.z, 0));
  const gap = (b: Box3, x: number, z: number) => Math.hypot(Math.max(b.min.x - x, x - b.max.x, 0), Math.max(b.min.z - z, z - b.max.z, 0));
  const lines: { name: string; b: Box3; fort?: number }[] = [
    ...L.forts.flatMap((q) => [...(q.gate ? [{ name: `fort ${q.id}'s door`, b: q.gate, fort: q.id }] : []), ...(q.seal ?? []).map((b, i) => ({ name: `fort ${q.id}'s seal${i ? ` ${i + 1}` : ''}`, b, fort: q.id }))]),
    ...(L.barredGates ?? []).map((g) => ({ name: `gate ${g.id}`, b: hull(g.bar) })),
  ];
  let id = 990000;
  const wards: Solid[] = L.forts.flatMap((q) => (q.wards ?? []).map((box) => ({ id: ++id, box, material: 'stone' as const, tag: 'ward', group: q.id })));
  const tops = [...L.solids.filter((s) => isUnstandableTop(s)), ...wards];
  const by = new Map<string, number>();
  for (const s of tops) { const k = `${s.tag}${s.slideTop ? ' (slideTop)' : ''}`; by.set(k, (by.get(k) ?? 0) + 1); }
  console.log(`TM ${lines.map((l) => l.name).join(', ')}; tops that shed him: ${[...by].map(([k, n]) => `${n} ${k}`).join(', ')}`);
  for (const F of L.forts) {
    const mine = lines.filter((l) => l.fort === F.id), near = tops.map((s) => ({ s, l: mine.map((l) => ({ l, d: apart(s.box, l.b) })).sort((a, b) => a.d - b.d)[0] })).filter((q) => q.l && q.l.d <= 25);
    if (!near.length) { console.log(`TM fort ${F.id}: no such top within 25 m of its door or seal`); continue; }
    const B = hull([F.bounds, ...near.map((q) => q.s.box)]), dom = { x0: Math.floor(B.min.x - 45), z0: Math.floor(B.min.z - 45), x1: Math.ceil(B.max.x + 45), z1: Math.ceil(B.max.z + 45) };
    CLOSURE_OPTS.phase = F.id >= 4 ? 'always' : 'never';
    const c = { x: (F.courtyard.min.x + F.courtyard.max.x) / 2, z: (F.courtyard.min.z + F.courtyard.max.z) / 2 };
    for (const fight of [false, true]) {
      // in the fight: door, seal and wards shut, he is in the court; before it: the door open, his seal shut, from the road before the fort and from the court
      const own = wards.filter((w) => w.group === F.id), solids = fight ? [...L.solids, ...own] : L.solids, ph = new PhysicsWorld({ ...L, solids });
      const road = (L.paths ?? []).filter((p) => p.main).flatMap((p) => p.points).filter((q) => q.x > dom.x0 && q.x < dom.x1 && q.z > dom.z0 && q.z < F.bounds.min.z);
      const court = { ...c, y: ph.groundHeight(c.x, c.z, F.courtyard.max.y + 1).y }, starts = fight ? [court] : [court, ...road.map((q) => ({ x: q.x, y: q.y, z: q.z }))];
      const cl = reachClosure({ ...L, solids }, dom, starts, [...(F.seal ?? []), ...(fight && F.gate ? [F.gate] : [])]);
      const feet = cl.nodes.filter((n, i) => cl.reached[i] && !(n.solid && isUnstandableTop(n.solid)));
      console.log(`TM fort ${F.id}, ${fight ? 'in the fight' : 'before it'}: ${feet.length} places he stands on`);
      const rows = near.filter((q) => fight || q.s.tag !== 'ward').map(({ s, l }) => {
        const y = s.box.max.y;
        let best: { k: string; rise: number; g: number; p: { x: number; y: number; z: number } } | null = null;
        for (const p of feet) {
          const rise = y - p.y, g = gap(s.box, p.x, p.z);
          if (rise > 6.9 || rise < -30 || g > 33) continue;
          const k = rise <= 2.5 && g <= 20 ? 'A' : rise <= 3.9 ? 'B' : 'C';
          if (!best || k < best.k || (k === best.k && g < best.g - 0.5)) best = { k, rise, g, p };
        }
        const w = s.box.max.x - s.box.min.x, d = s.box.max.z - s.box.min.z;
        return { long: Math.max(w, d), s: `TM   ${best ? best.k : '-'} #${s.id > 990000 ? 'ward' : s.id} ${s.tag} top ${f(y)}, ${f(w)} x ${f(d)} m, x ${f(s.box.min.x)}..${f(s.box.max.x)} z ${f(s.box.min.z)}..${f(s.box.max.z)}, ${f(l.d)} m from ${l.l.name}; ${best ? `from (${f(best.p.x)}, ${f(best.p.y)}, ${f(best.p.z)}): ${f(best.rise)} up, ${f(best.g)} m off` : 'out of his reach from everywhere he stands'}` };
      }).sort((a, b) => b.long - a.long);
      for (const r of rows.slice(0, 24)) console.log(r.s);
      if (rows.length > 24) console.log(`TM   … and ${rows.length - 24} shorter than ${f(rows[24].long)} m`);
    }
  }
}, 3_600_000);
