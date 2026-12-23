import { it, vi } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const S = vi.hoisted(() => ({ on: null as any, all: [] as any[], real: null as any })); // eslint-disable-line @typescript-eslint/no-explicit-any
vi.mock('./appear', async (orig) => {
  const m = (await orig()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  S.real = m;
  return { ...m, searchAppearPoint: (...a: any[]) => S.on(m.searchAppearPoint, a) }; // eslint-disable-line @typescript-eslint/no-explicit-any
});
const WRAP = (globalThis as B).process?.env?.WRAP === '1';
const P = (globalThis as B).process, cpu = () => { const u = P.threadCpuUsage(); return (u.user + u.system) / 1000; };
it('the dear steps of the whites', async () => {
  const { PhantomActor } = await import('./phantom');
  const L: Level = buildJourney(1);
  let own = 0, depth = 0, step: B[] = [], extra = 0;
  const lines = new Map<string, number>();
  S.on = (real: B, a: B[]) => {
    const t = cpu(), s = real(...a), ms = cpu() - t, t2 = cpu();
    // (what the same search would take, checking the places best first and stopping at the first good one)
    const rng = new Rng((Math.imul(a[4], 2654435761) ^ 0x9e3779b9) >>> 0), order = s.candidates.map((c: B) => ({ c, score: c.category * 10 + rng.next() })).sort((x: B, y: B) => x.score - y.score);
    let looked = 0, same = true, got: B = null;
    for (const o of order) { looked++; if (S.real.checkAppear(a[0], a[1], a[2], a[3], o.c.pos, undefined, a[5]) === null) { got = o.c; break; } }
    const lazy = cpu() - t2;
    same = got === s.chosen;
    const why: Record<string, number> = {};
    for (const c of s.candidates) why[c.reason ?? 'ok'] = (why[c.reason ?? 'ok'] ?? 0) + 1;
    const at = (new Error().stack ?? '').split('\n').find((l) => /phantom\.ts/.test(l))?.replace(/.*phantom\.ts[^:]*:(\d+).*/, '$1') ?? '?', by = (new Error().stack ?? '').split('\n').filter((l) => /PhantomActor\./.test(l)).slice(0, 1).map((l) => l.trim().split(' ')[1]).join('');
    step.push({ id: a[1].id, ms, n: s.candidates.length, found: !!s.chosen, looked, lazy, same, why, by: `${by}:${at}` });
    extra += cpu() - t2;
    return s;
  };
  const parts = new Map<string, number>(), pr = PhantomActor.prototype as B;
  for (const n of Object.getOwnPropertyNames(pr)) {
    const d = Object.getOwnPropertyDescriptor(pr, n)!;
    if (n === 'constructor' || n === 'update' || typeof d.value !== 'function') continue;
    const f = d.value;
    pr[n] = function (this: B, ...a: B[]) { const t = WRAP ? performance.now() : 0, out = f.apply(this, a); if (WRAP) parts.set(n, (parts.get(n) ?? 0) + performance.now() - t); return out; };
  }
  const proto = PhantomActor.prototype as B, real = proto.update;
  proto.update = function (this: B, ctx: B) { if (depth++) { real.call(this, ctx); depth--; return; } const t = cpu(), e = extra; real.call(this, ctx); own += cpu() - t - (extra - e); depth--; };
  for (const [name, x0, z0, x1, z1, groups] of [['forest', -20, 600, -6, 640, [260, 261, 262, 301, 302]], ['drill yard', 20, 795, -20, 800, [502]]] as const)
    for (const gait of ['sneak', 'run', 'sprint'] as const) {
      const all = L.spawns.enemies.filter((e) => (groups as readonly number[]).includes(e.groupId as number)), sim = new Sim(L, { activation: true }), g = sim.physics.groundHeight(x0, z0).y;
      const p = components.createPlayer(sim, { ...L, spawns: { ...L.spawns, player: { x: x0, y: g + 0.05, z: z0 } } } as Level) as unknown as Actor & B;
      components.spawnSome(sim, L, all);
      let to = 1;
      const steps: { k: number; ms: number; s: B[]; top: string }[] = [];
      let hash = 2166136261, events = 0;
      const mix = (v: number) => { const q = Math.round(v * 1e6); hash = Math.imul(hash ^ (q | 0), 16777619) >>> 0; };
      const emit = (sim.events as B).emit.bind(sim.events);
      (sim.events as B).emit = (t: string, e: B) => { events++; for (let q = 0; q < t.length; q++) mix(t.charCodeAt(q)); return emit(t, e); };
      for (let k = 0; k < 90 * 60; k++) {
        p.health.hp = p.health.max;
        const [tx, tz] = to ? [x1, z1] : [x0, z0];
        if (Math.hypot(p.pos.x - tx, p.pos.z - tz) < 2) to = 1 - to;
        const i = scriptedInput(gait === 'sprint' ? ['forward', 'sprint'] : gait === 'sneak' ? ['forward', 'sneak'] : ['forward'], [], [], Math.atan2(tx - p.pos.x, tz - p.pos.z));
        own = 0; step = []; parts.clear();
        sim.step(i, FIXED_DT);
        for (const a of sim.actors as B[]) { mix(a.pos.x); mix(a.pos.y); mix(a.pos.z); mix(a.yaw); mix(a.hp?.() ?? 0); for (const c of String(a.awareness?.() ?? '')) mix(c.charCodeAt(0)); }
        mix((sim.projectiles as B)?.length ?? 0);
        if (k > 300) steps.push({ k, ms: own, s: step, top: own > 3 && !step.length ? [...parts].sort((a, b) => b[1] - a[1]).slice(0, 9).map(([n, v]) => `${n} ${v.toFixed(1)}`).join(', ') : '' });
      }
      const q = steps.flatMap((s) => s.s), sum = (f: (s: B) => number, l = q) => l.reduce((a, s) => a + f(s), 0), med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
      const f = q.filter((s) => s.found), none = q.filter((s) => !s.found), dear = [...steps].sort((a, b) => b.ms - a.ms);
      console.log(`DEAR ${name} | ${gait} | ${steps.length} steps, over 3 ms ${steps.filter((s) => s.ms > 3).length}, over 8 ms ${steps.filter((s) => s.ms > 8).length} | searches ${q.length} on ${steps.filter((s) => s.s.length).length} steps, two or more on one step ${steps.filter((s) => s.s.length > 1).length} (by two whites ${steps.filter((s) => new Set(s.s.map((x) => x.id)).size > 1).length}) | of the time of the steps over 3 ms the searches are ${(100 * sum((s) => s.ms, steps.filter((s) => s.ms > 3).flatMap((s) => s.s)) / Math.max(1e-9, steps.filter((s) => s.ms > 3).reduce((a, s) => a + s.ms, 0))).toFixed(0)} %`);
      console.log(`SAME ${name} | ${gait} | hash ${hash.toString(16)} over 5400 steps, ${events} events`);
      console.log(`SPOTS ${name} | ${gait} | a search ${med(q.map((s) => s.ms)).toFixed(2)} ms, dearest ${Math.max(0, ...q.map((s) => s.ms)).toFixed(1)}; of that finding the spots ${med(q.map((s) => Math.max(0, s.ms - s.lazy))).toFixed(2)}`);
      if (WRAP) for (const d of steps.filter((s) => s.top).sort((a, b) => b.ms - a.ms).slice(0, 5)) console.log(`OTHER ${name} | ${gait} | step ${d.k}: ${d.ms.toFixed(1)} ms without a search: ${d.top}`);
      console.log(`DEAR ${name} | ${gait} | steps over 3 ms without a search: ${steps.filter((s) => s.ms > 3 && !s.s.length).length}, dearest ${Math.max(0, ...steps.filter((s) => !s.s.length).map((s) => s.ms)).toFixed(1)} ms`);
      console.log(`DEAR ${name} | ${gait} | found ${f.length}: median ${med(f.map((s) => s.ms)).toFixed(2)} ms, dearest ${Math.max(0, ...f.map((s) => s.ms)).toFixed(1)}, places ${med(f.map((s) => s.n))}; best first it would look at ${med(f.map((s) => s.looked))} (at most ${Math.max(0, ...f.map((s) => s.looked))}), checks ${med(f.map((s) => s.lazy)).toFixed(2)} ms, dearest ${Math.max(0, ...f.map((s) => s.lazy)).toFixed(1)} | nothing found ${none.length}: median ${med(none.map((s) => s.ms)).toFixed(2)} ms, dearest ${Math.max(0, ...none.map((s) => s.ms)).toFixed(1)}, places ${med(none.map((s) => s.n))}, all checks again ${med(none.map((s) => s.lazy)).toFixed(2)} ms | the same place every time: ${q.every((s) => s.same)}`);
      for (const d of dear.slice(0, 6)) console.log(`DEAR   step ${d.k}: ${d.ms.toFixed(1)} ms; ${d.s.map((s) => `#${s.id} ${s.by} ${s.ms.toFixed(1)} ms, ${s.n} places, ${s.found ? `found, best first after ${s.looked} (${s.lazy.toFixed(1)} ms)` : 'nothing'} ${JSON.stringify(s.why)}`).join(' || ') || 'no search'}`);
      for (const s of q) lines.set(s.by, (lines.get(s.by) ?? 0) + s.ms);
    }
  console.log(`DEAR by caller (ms in all): ${[...lines].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')}`);
}, 3_600_000);
