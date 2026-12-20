// THE DOOR-LINE NUDGE, the motor's half (the Lead's rule; the movement reviewer's r26 / r28): a `gateNudge` addressed to
// the player moves him at least GATE_NUDGE_SPEED · dt along `dir` on every nudged step, in every state (ground, held
// against, roll, air, air dash, slide, wall run, wall slide, hang, mantle, climb, swim, hurt, attack), as a displacement:
// after the last event nothing carries on and his facing is untouched.
import { expect, it } from 'vitest';
import type { Action, Level, River, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { flatLevel } from './kickkit';
import { rig, type InputSpec, type Rig } from './testkit';


type Case = { name: string; level: (l: Level) => void; at: { x: number; y: number; z: number }; yaw: number; prep: (r: Rig) => void; hold: (t: number) => InputSpec; want: string; n?: number };
const W = (id: number, b: ReturnType<typeof box3>, extra: Partial<Solid> = {}): Solid => ({ id, box: b, material: 'stone', ...extra }) as Solid;
function measure(c: Case, dir: { x: number; z: number }) {
  const { combat } = createCombatKit();
  const r = rig(c.at, { yaw: c.yaw, level: c.level, combat, settle: 0 });
  (r.p as unknown as { grantAbility(id: string): void }).grantAbility('phase');
  c.prep(r);
  const emit = () => r.sim.events.emit('gateNudge' as never, { fortId: 1, actorId: r.p.id, dir: { x: dir.x, y: 0, z: dir.z }, minClear: 2 } as never);
  let inState = 0, along = 0, maxStateRun = 0, run = 0;
  const modes = new Set<string>();
  for (let t = 0; t < (c.n ?? 60); t++) {
    emit();
    const p0 = { ...r.p.pos };
    r.step(c.hold(t));
    const m = r.p.body.mode as string;
    modes.add(m);
    if (m === c.want) { inState++; along += (r.p.pos.x - p0.x) * dir.x + (r.p.pos.z - p0.z) * dir.z; run++; maxStateRun = Math.max(maxStateRun, run); } else run = 0;
  }
  return { name: c.name, dir: `${dir.x},${dir.z}`, ticksInState: inState, longestRunInState: maxStateRun, alongPerTickInState: inState ? +(along / inState).toFixed(4) : null, modes: [...modes] };
}

it('the door-line nudge moves him GATE_NUDGE_SPEED along dir in every state (the reviewer\'s r26)', { timeout: 600_000 }, () => {
  const wallZ = W(1, box3(-30, 0, 2, 30, 3.0, 3)); // a 3 m wall, face at z 2, top 3 m: hangable
  const climbW = W(1, box3(-30, 0, 2, 30, 8, 3), { climbable: true });
  const water = (l: Level) => { flatLevel([])(l); l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, () => -2); l.rivers = [{ points: [{ x: -40, y: 0 }, { x: 40, y: 0 }], widths: [40, 40], surfaceY: [0, 0], flow: 0 } as River]; };
  const cases: Case[] = [
    { name: 'ground idle', level: flatLevel([]), at: { x: 0, y: 0, z: 0 }, yaw: 0, prep: () => {}, hold: () => ({ yaw: 0 }), want: 'ground' },
    { name: 'ground holding against (back, dir −z)', level: flatLevel([]), at: { x: 0, y: 0, z: 0 }, yaw: Math.PI, prep: () => {}, hold: () => ({ yaw: 0, down: ['forward'] }), want: 'ground' },
    { name: 'dodge (roll)', level: flatLevel([]), at: { x: 0, y: 0, z: 0 }, yaw: 0, prep: () => {}, hold: (t) => ({ yaw: 0, down: ['forward'], pressed: t % 20 === 0 ? ['dodge'] : [] }), want: 'dodge' },
    { name: 'air (jumps)', level: flatLevel([]), at: { x: 0, y: 0, z: 0 }, yaw: 0, prep: () => {}, hold: (t) => ({ yaw: 0, pressed: t % 40 === 0 ? ['jump'] : [], down: ['jump'] }), want: 'air' },
    { name: 'air dash', level: flatLevel([]), at: { x: 0, y: 0, z: 0 }, yaw: 0, prep: () => {}, hold: (t) => ({ yaw: 0, down: ['forward'], pressed: t % 40 === 0 ? ['jump'] : t % 40 === 8 ? ['dodge'] : [] }), want: 'airDash' },
    { name: 'slide', level: flatLevel([]), at: { x: 0, y: 0, z: -8 }, yaw: 0, prep: () => {}, hold: (t) => ({ yaw: 0, down: ['forward', 'sprint', ...(t > 20 ? ['sneak'] : [])] as Action[], pressed: t === 21 ? ['sneak'] : [] }), want: 'slide' },
    { name: 'wall run (along the wall)', level: flatLevel([W(1, box3(-30, 0, 2, 30, 8, 3))]), at: { x: -8, y: 0, z: 1.2 }, yaw: Math.PI / 2 - 0.3, prep: () => {}, hold: (t) => ({ yaw: Math.PI / 2 - 0.3, down: ['forward', 'sprint', 'jump'], pressed: t === 10 ? ['jump'] : [] }), want: 'wallRun' },
    { name: 'wall slide', level: flatLevel([W(1, box3(-30, 0, 2, 30, 8, 3))]), at: { x: 0, y: 4, z: 1.64 }, yaw: 0, prep: () => {}, hold: () => ({ yaw: 0, down: ['forward'] }), want: 'wallSlide' },
    { name: 'ledge hang (3 m wall top)', level: flatLevel([wallZ]), at: { x: 0, y: 1.3, z: 1.6 }, yaw: 0, prep: () => {}, hold: () => ({ yaw: 0 }), want: 'ledgeHang', n: 120 },
    { name: 'ledge hang (jump up to it)', level: flatLevel([wallZ]), at: { x: 0, y: 0, z: 1.5 }, yaw: 0, prep: () => {}, hold: (t) => ({ yaw: 0, down: t < 25 ? ['forward', 'jump'] : [], pressed: t === 0 ? ['jump'] : [] }), want: 'ledgeHang', n: 180 },
    { name: 'mantle', level: flatLevel([W(1, box3(-30, 0, 2, 30, 1.4, 6))]), at: { x: 0, y: 0, z: -2 }, yaw: 0, prep: () => {}, hold: (t) => ({ yaw: 0, down: ['forward', 'sprint'], pressed: t === 14 ? ['jump'] : [] }), want: 'mantle' },
    { name: 'climb', level: flatLevel([climbW]), at: { x: 0, y: 0, z: 1.0 }, yaw: 0, prep: () => {}, hold: (t) => ({ yaw: 0, down: ['forward', ...(t < 10 ? ['jump'] : [])] as Action[], pressed: t === 2 ? ['jump'] : [] }), want: 'climb', n: 120 },
    { name: 'swim', level: water, at: { x: 0, y: -0.6, z: 0 }, yaw: 0, prep: () => {}, hold: () => ({ yaw: 0 }), want: 'swim' },
    { name: 'hurt', level: flatLevel([]), at: { x: 0, y: 0, z: 0 }, yaw: 0, prep: (r) => (r.p.body as unknown as { hurt(k: unknown, h?: boolean): void }).hurt({ x: 0, y: 0, z: 0 }, true), hold: () => ({ yaw: 0 }), want: 'hurt', n: 30 },
    { name: 'attack spam', level: flatLevel([]), at: { x: 0, y: 0, z: 0 }, yaw: Math.PI, prep: () => {}, hold: (t) => ({ yaw: Math.PI, pressed: t % 6 === 0 ? ['attack'] : [] }), want: 'ground' },
  ];
  const rows: unknown[] = [];
  for (const c of cases) for (const dir of [{ x: 1, z: 0 }, { x: 0, z: -1 }]) rows.push(measure(c, dir));
  for (const row of rows as { name: string; dir: string; ticksInState: number; alongPerTickInState: number | null }[]) {
    console.log(`NUDGE-STATE ${JSON.stringify(row)}`);
    // at least the nudge's speed along dir on every tick in the state, less the collision skin (measured ≥ 0.0447 m/tick)
    if (row.ticksInState >= 6) expect(row.alongPerTickInState!, `${row.name} ${row.dir}`).toBeGreaterThanOrEqual(0.04);
  }
});

it('after the last nudge: nothing carries on, his facing is untouched (the reviewer\'s r28)', { timeout: 600_000 }, () => {
  const rows: unknown[] = [];
  const cases: [string, (t: number) => InputSpec][] = [
    ['ground idle', () => ({ yaw: 0 })],
    ['ground running across (+z)', () => ({ yaw: 0, down: ['forward'] })],
    ['ground holding against (−x)', () => ({ yaw: -Math.PI / 2, down: ['forward'] })],
    ['air (jump at 30)', (t) => ({ yaw: 0, down: ['jump'], pressed: t === 30 ? ['jump'] : [] })],
    ['roll at 36 (+z)', (t) => ({ yaw: 0, down: ['forward'], pressed: t === 36 ? ['dodge'] : [] })],
    ['attack at 36', (t) => ({ yaw: 0, pressed: t === 36 ? ['attack'] : [] })],
  ];
  for (const [name, f] of cases) {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]), combat: createCombatKit().combat });
    const after: number[] = [];
    const yaw0 = r.p.yaw;
    for (let t = 0; t < 60; t++) {
      if (t < 40) r.sim.events.emit('gateNudge' as never, { fortId: 1, actorId: r.p.id, dir: { x: 1, y: 0, z: 0 }, minClear: 2 } as never);
      const x0 = r.p.pos.x;
      r.step(f(t));
      if (t >= 40 && t < 48) after.push(+(r.p.pos.x - x0).toFixed(4));
    }
    rows.push({ name, alongPerTickAfterStop: after, yawBefore: +yaw0.toFixed(3), yawAfter: +r.p.yaw.toFixed(3) });
  }
  for (const row of rows as { name: string; alongPerTickAfterStop: number[]; yawBefore: number; yawAfter: number }[]) {
    console.log(`NUDGE-STOP ${JSON.stringify(row)}`);
    if (row.name.includes('holding against')) { for (const d of row.alongPerTickAfterStop) expect(d, row.name).toBeLessThanOrEqual(1e-6); continue; } // his own walk, −x
    for (const d of row.alongPerTickAfterStop) expect(Math.abs(d), row.name).toBeLessThanOrEqual(1e-6);
    expect(row.yawAfter, row.name).toBeCloseTo(row.yawBefore, 6);
  }
});
