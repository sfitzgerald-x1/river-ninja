// PROOF ONLY, never to be merged. The Bandit King's fights three ways on ONE tree: as today (nobody prepares him), prepared before his first step, and a King who finds the map built by another
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent';
import { PhysicsWorld } from '../../core/physics';
import { fight, type BotKind } from './bots';
import { BanditKing, makeBanditKing } from './king';
type Row = { hash: string; how: string; hp: number; engaged: number; ms: number };
const rows: Record<string, Map<string, Row>> = { today: new Map(), prepared: new Map(), reused: new Map() };
const proto = BanditKing.prototype as unknown as { update(ctx: unknown): void; prepare(ctx: unknown): void };
const own = proto.update;
let how: 'today' | 'prepared' | 'reused' = 'today';
let ms = 0;
const seen = new WeakSet<object>();
proto.update = function (this: any, ctx: any) {
  if (!seen.has(this)) {
    seen.add(this);
    if (how === 'prepared') { const t = performance.now(); proto.prepare.call(this, ctx); ms = performance.now() - t; }
    if (how === 'reused') { const other = makeBanditKing({ id: this.id, kind: 'shogun', boss: 'banditKing', pos: { ...this.pos }, yaw: this.yaw, groupId: this.groupId } as never, ctx.level, { shuriken: null as never }); (other as any).prepare(ctx); }
  }
  own.call(this, ctx);
};
const one = (kind: string, s: number, camp: 'fort' | undefined, way: typeof how) => {
  how = way; ms = 0;
  let h = 2166136261 >>> 0, steps = 0, hp = 0;
  const add = (v: number) => { h ^= Math.round(v * 1e6) | 0; h = Math.imul(h, 16777619) >>> 0; };
  let engaged = -1;
  const r = fight(kind as BotKind, s, { ...(camp ? { camp } : {}), maxTime: 180, onStep: (w) => {
    steps++;
    for (const a of w.sim.actors) { add(a.pos.x); add(a.pos.y); add(a.pos.z); add(a.yaw); add(a.hp()); }
    if (engaged < 0 && (w.sim.actors.find((a) => a instanceof BanditKing) as any)?.currentState?.() !== 'dormant') engaged = w.sim.time;
    hp = (w.player as any).health.hp;
  } });
  rows[way].set(`${camp ?? 'court'}/${kind}/${s}`, { hash: `${h.toString(16)}/${steps}`, how: r.won ? 'W' : r.died ? 'D' : 'T', hp, engaged, ms });
};
it.skip('fights (run 51202718418 on 517ab69c)', () => {
  for (const way of ['today', 'prepared'] as const) {
    for (let s = 1; s <= 120; s++) one('decent', s, 'fort', way);
    for (let s = 1; s <= 40; s++) one('skilled', s, 'fort', way);
    for (let s = 1; s <= 20; s++) one('decent', s, undefined, way);
  }
  for (let s = 1; s <= 30; s++) one('decent', s, 'fort', 'reused');
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const { today, prepared, reused } = rows;
  for (const g of ['fort/decent/', 'fort/skilled/', 'court/decent/']) {
    const keys = [...today.keys()].filter((k) => k.startsWith(g));
    const sum = (m: Map<string, Row>) => {
      const v = keys.map((k) => m.get(k)!);
      return `${v.filter((r) => r.how === 'W').length} wins, ${v.filter((r) => r.how === 'T').length} out of time, ${med(v.filter((r) => r.how === 'W').map((r) => r.hp))} hearts left`;
    };
    const differ = keys.filter((k) => today.get(k)!.hash !== prepared.get(k)!.hash);
    const at = keys.map((k) => today.get(k)!.engaged);
    console.log(`[path map] ${g} n ${keys.length} | today ${sum(today)} | prepared ${sum(prepared)} | differ ${differ.length}: ${differ.map((k) => `${k.split('/')[2]} ${today.get(k)!.how}${prepared.get(k)!.how}`).join(', ')} | engaged at ${Math.min(...at).toFixed(1)}-${Math.max(...at).toFixed(1)} s`);
  }
  const same = [...reused].filter(([k, r]) => r.hash === prepared.get(k)!.hash).length;
  console.log(`[path map] a King who finds the map built fights as the prepared one in ${same} of ${reused.size} | build, median ${med([...prepared.values()].map((r) => r.ms)).toFixed(0)} ms on the bench`);
  expect(same).toBe(reused.size);
}, 0);
it('load', () => {
  for (let k = 0; k < 5; k++) {
    const lv = buildJourney(1);
    const phys = new PhysicsWorld(lv);
    const e = lv.spawns.enemies.find((x) => x.boss === 'banditKing')!;
    const king = makeBanditKing(e, lv, { shuriken: null as never });
    const t = performance.now();
    (king as any).prepare({ physics: phys, level: lv, time: 0, dt: 1 / 60, actors: [], events: { emit() {} } });
    console.log(`[path map] load, the journey: ${(performance.now() - t).toFixed(0)} ms ${(king as any).planner.stats().sampled}+${(king as any).henchPlanner.stats().sampled} cells`);
  }
}, 0);
