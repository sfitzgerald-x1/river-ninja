import { it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../../world/ascent/journey';
import { fight } from './bots';
import { TUNE } from './empress';
const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
it.runIf(ENV.MEASURE === '1')('burn trace', { timeout: 3_600_000 }, () => {
  TUNE.hp = 330;
  const L0 = buildJourney(1, { arenas: ['A2'] });
  const her = L0.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  const L: Level = { ...L0, spawns: { ...L0.spawns, enemies: L0.spawns.enemies.filter((s) => s.groupId === her.groupId) } };
  const [a, b] = (ENV.SET ?? '1-40').split('-').map(Number);
  const all: { src: string; inside: boolean; dt: number; n: number }[] = [];
  const deaths: string[] = [];
  for (let s = a; s <= b; s++) {
    type Z = { id: number; pos: { x: number; y: number; z: number }; r: number; t: number; inside: boolean; entry: number | null; src?: string };
    const zones = new Map<number, Z>();
    const ticks: { t: number; z: { src: string; inside: boolean; dt: number }[]; killed: boolean }[] = [];
    let hooked = false;
    const r = fight('decent', s, {
      berserk: true, maxTime: 180, readMeteor: true, useWindow: false, arena: { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } })) } },
      onStep: (w) => {
        const E = w.empress as unknown as { patchSrc: Map<number, string>; id: number };
        const feet = () => {
          const bb = w.player.bounds();
          return { x: (bb.min.x + bb.max.x) / 2, y: bb.min.y, z: (bb.min.z + bb.max.z) / 2 };
        };
        const inZ = (z: Z) => {
          const f = feet();
          return Math.hypot(f.x - z.pos.x, f.z - z.pos.z) <= z.r && f.y - w.sim.physics.terrainHeight(f.x, f.z) <= 0.6 + 1e-6;
        };
        if (!hooked) {
          hooked = true;
          w.sim.events.on('fireZone', (e) => {
            if (e.ownerId !== E.id) return;
            const z: Z = { id: e.id, pos: e.pos, r: e.radius, t: w.sim.time, inside: false, entry: null };
            z.inside = inZ(z);
            if (z.inside) z.entry = w.sim.time;
            zones.set(e.id, z);
          });
          w.sim.events.on('fireZoneEnd', (e) => void zones.delete(e.id));
          w.sim.events.on('hit', (e) => {
            if (e.targetId !== w.player.id || e.attackerId !== E.id || e.kind !== 'enemyFire') return;
            const here = [...zones.values()].filter((z) => inZ(z));
            if (!here.length) return; // a bolt / ring / line, not a burn tick
            ticks.push({ t: w.sim.time, z: here.map((z) => ({ src: E.patchSrc.get(z.id) ?? '?', inside: z.inside, dt: w.sim.time - (z.entry ?? z.t) })), killed: !!e.killed });
          });
        }
        for (const z of zones.values()) {
          const now = inZ(z);
          if (now && z.entry === null) z.entry = w.sim.time;
          if (!now) {
            z.entry = null;
            z.inside = false;
          }
        }
      },
    } as never);
    for (const t of ticks) for (const z of t.z) all.push({ src: z.src, inside: z.inside, dt: z.dt, n: t.z.length });
    if (r.died && (r.killedBy ?? '').includes('burn')) {
      const last = ticks.slice(-3).map((t) => `${t.t.toFixed(2)}${t.killed ? ' KILL' : ''} [${t.z.map((z) => `${z.src} ${z.inside ? 'lit-under' : 'walked-in'} +${z.dt.toFixed(2)}s`).join(' | ')}]`);
      deaths.push(`seed ${s}: ${last.join(' ; ')}`);
    }
  }
  const by: Record<string, { n: number; litUnder: number; walked: number; dts: number[]; multi: number }> = {};
  for (const x of all) {
    const k = x.src;
    by[k] ??= { n: 0, litUnder: 0, walked: 0, dts: [], multi: 0 };
    by[k].n++;
    if (x.inside) by[k].litUnder++;
    else by[k].walked++;
    by[k].dts.push(x.dt);
    if (x.n > 1) by[k].multi++;
  }
  const med = (v: number[]) => [...v].sort((p, q) => p - q)[Math.floor(v.length / 2)] ?? NaN;
  const mn = (v: number[]) => Math.min(...v);
  for (const [k, v] of Object.entries(by)) console.log(`BURN ${k}: ticks ${v.n} · lit under him ${v.litUnder} · walked in ${v.walked} · entry/ignition → tick median ${med(v.dts).toFixed(2)} s, min ${mn(v.dts).toFixed(2)} s · in >1 patch ${v.multi}`);
  for (const d of deaths) console.log(`DEATH ${d}`);
});
