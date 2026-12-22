import { expect, it } from 'vitest';
import { buildJourney } from './ascent/journey';
import { NORTH_LIFT_OF } from './northLift';
it('the join', () => {
  const L = buildJourney(1) as any; const dy = NORTH_LIFT_OF.get(L)?.dy;
  const caps = L.solids.filter((s: any) => /coping|cap/.test(String(s.tag)) && s.box.min.z > 745 && s.box.max.z < 756);
  console.log('JOIN lift', dy, 'gates', JSON.stringify((L.barredGates ?? []).map((g: any) => [g.id, g.court && [g.court.min?.y ?? g.court[0]?.min.y, g.court.max?.y ?? g.court[0]?.max.y], g.heal && [g.heal.min?.y, g.heal.max?.y]])));
  console.log('JOIN caps at the outer wall', caps.length, caps.length && [Math.min(...caps.map((c: any) => c.box.min.y)), Math.max(...caps.map((c: any) => c.box.max.y))], 'checkpoints', (L.checkpoints ?? []).length);
  const low = L.spawns.enemies.filter((e: any) => e.pos.z > 755 && Math.abs(L.terrain.height(e.pos.x, e.pos.z) - e.pos.y) > 9).map((e: any) => [e.id, e.kind, e.pos.y, +L.terrain.height(e.pos.x, e.pos.z).toFixed(1)]);
  console.log('JOIN enemies far off their ground', JSON.stringify(low).slice(0, 900));
  for (const z of L.zones.filter((q: any) => /closed/.test(String(q.tag)))) console.log('JOIN zone', z.tag, z.box.min.y, z.box.max.y);
  const L2 = buildJourney(1) as any; const flat = (o: any, at: string, out: Map<string, number>) => { for (const k of Object.keys(o ?? {})) { const v = o[k]; if (typeof v === 'number') out.set(at + '.' + k, v); else if (v && typeof v === 'object' && !ArrayBuffer.isView(v)) flat(v, at + '.' + k, out); } return out; };
  const bad: string[] = []; for (const key of Object.keys(L)) { if (key === 'terrain') continue; const a = flat(L[key], key, new Map()), b = flat(L2[key], key, new Map()); for (const [k, v] of b) if (a.get(k) !== v) bad.push(`${k} ${a.get(k)} -> ${v}`); }
  console.log('JOIN second build differs in', bad.length, bad.slice(0, 40).join(' | '));
  expect(dy).toBe(12);
}, 900000);
