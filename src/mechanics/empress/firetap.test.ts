// FIRE TAP PROBE (MEASURE=1): per Fire tapped at the Empress's noticed levitation — direct hit / splash only / miss,
// press → launch delay, the bolt's aim against her chest at launch, and where the bolt burst against where she was.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { fight } from './bots';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
interface Tap { press: number; act: string; launch?: number; heldFrames: number; aimErrDeg?: number; out?: 'direct' | 'splash' | 'miss'; burstToHer?: number; burstOn?: string }
describe.skipIf(!ENV.MEASURE)('fire tap probe', () => {
  it('per tap', () => {
    const taps: Tap[] = [];
    for (let s = 0; s < Number(ENV.SEEDS ?? 20); s++) {
      let pending: Tap | null = null;
      let holding = 0;
      fight('decent', s, {
        berserk: true,
        fire: 'tap',
        maxTime: 180,
        setup: (w) => {
          const E = w.empress;
          const p = w.real;
          const emp = E as unknown as { receiveHit(h: HitInfo, c: unknown): unknown };
          const orig = emp.receiveHit.bind(emp);
          emp.receiveHit = (h, c) => {
            const t = taps[taps.length - 1];
            if (h.attackerId === p.id && h.kind === 'fire' && t && t.launch !== undefined && !t.out && w.sim.time - t.launch < 1.5)
              t.out = (h as HitInfo & { splash?: boolean }).splash ? 'splash' : 'direct';
            return orig(h, c);
          };
          w.sim.events.on('throw', (e) => {
            if (e.ownerId !== p.id || e.kind !== 'fireBolt' || !pending) return;
            pending.launch = w.sim.time;
            const chest: Vec3 = { x: E.pos.x, y: E.pos.y + 0.9, z: E.pos.z };
            const to = { x: chest.x - e.pos.x, y: chest.y - e.pos.y, z: chest.z - e.pos.z };
            const l1 = Math.hypot(to.x, to.y, to.z) || 1;
            const l2 = Math.hypot(e.vel.x, e.vel.y, e.vel.z) || 1;
            pending.aimErrDeg = (Math.acos(Math.max(-1, Math.min(1, (to.x * e.vel.x + to.y * e.vel.y + to.z * e.vel.z) / (l1 * l2)))) * 180) / Math.PI;
            pending = null;
          });
          w.sim.events.on('projectileImpact' as never, (e: { pos: Vec3; onEntity: boolean; radius?: number }) => {
            const t = taps[taps.length - 1];
            if (!t || t.launch === undefined || t.burstToHer !== undefined || e.radius === undefined) return;
            t.burstToHer = Math.hypot(e.pos.x - E.pos.x, e.pos.y - (E.pos.y + 0.9), e.pos.z - E.pos.z);
            t.burstOn = e.onEntity ? 'entity' : 'world';
          });
        },
        onInput: (w, i, branch) => {
          if (i.down.ability2) holding++;
          if (branch === 'levitateFire' && i.pressed.ability2) {
            pending = { press: w.sim.time, act: w.empress.debug().act, heldFrames: 0 };
            taps.push(pending);
            holding = 1;
          }
          if (taps.length && !i.down.ability2 && holding) {
            taps[taps.length - 1].heldFrames = holding;
            holding = 0;
          }
        },
      });
    }
    for (const t of taps) if (t.launch !== undefined && !t.out) t.out = 'miss';
    const fired = taps.filter((t) => t.launch !== undefined);
    const n = (o: string) => fired.filter((t) => t.out === o).length;
    const delays = fired.map((t) => Math.round((t.launch! - t.press) * 60)).sort((a, b) => a - b);
    const med = (xs: number[]) => (xs.length ? xs[xs.length >> 1] : NaN);
    const aim = fired.map((t) => t.aimErrDeg!).sort((a, b) => a - b);
    const missB = fired.filter((t) => t.out !== 'direct' && t.burstToHer !== undefined).map((t) => t.burstToHer!).sort((a, b) => a - b);
    const actAt = (o: string) => JSON.stringify(fired.filter((t) => t.out === o).reduce((m, t) => ({ ...m, [t.act]: ((m as Record<string, number>)[t.act] ?? 0) + 1 }), {}));
    console.log(
      `FIRETAP taps pressed ${taps.length}, launched ${fired.length} · direct ${n('direct')} splash ${n('splash')} miss ${n('miss')}` +
        ` · press→launch frames median ${med(delays)} (min ${delays[0]}, max ${delays[delays.length - 1]}) · R held frames median ${med(taps.map((t) => t.heldFrames).sort((a, b) => a - b))}` +
        ` · aim error at launch (deg) median ${med(aim).toFixed(1)} p90 ${aim[Math.floor(aim.length * 0.9)]?.toFixed(1)}` +
        ` · non-direct bursts: distance to her chest median ${med(missB).toFixed(2)} m, on ${JSON.stringify(fired.filter((t) => t.out !== 'direct').reduce((m, t) => ({ ...m, [t.burstOn ?? 'none']: ((m as Record<string, number>)[t.burstOn ?? 'none'] ?? 0) + 1 }), {}))}` +
        ` · her act at the press: direct ${actAt('direct')} splash ${actAt('splash')} miss ${actAt('miss')}`,
    );
    expect(true).toBe(true);
  }, 3 * 3600 * 1000);
});
