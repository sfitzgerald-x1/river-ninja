// EMPRESS-FAIR (the reviewer on 1504e80c, ruled by the lead): EVERY published tell is SETTLED EXACTLY ONCE, by its state —
// delivered (from the one place its shape lights, after admission) or `groundTellCancel` (every other way it stops
// existing) — on the tick before, the tick of and the tick after its ignition. A cancel on the ignition tick is legal when
// nothing was delivered (#409).
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { EMPRESS } from '../shared/tuning';
import type { Pattern } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
type Her = {
  resetFight(ctx: unknown): void;
  die(ctx: unknown): void;
  choose: (...a: unknown[]) => unknown;
  admitFire: (...a: unknown[]) => boolean;
  tellLog: { id: number; how: string }[];
  stats: { tellsDouble: number };
  force: Pattern | null;
};
type Kind = 'fireRing' | 'fireLine' | 'meteor';
type Exit = 'break' | 'refused at release' | 'refused at ignition' | 'her reset' | 'her death' | 'his death';
const PLINTH = { x: -28.75, z: 225.75 }; // the second plinth's deck (a top she marks)

function run(kind: Kind, exit: Exit, k: number): { tells: { id: number; at: number }[]; log: { id: number; how: string }[]; double: number; where: string } {
  const L = level();
  const at = kind === 'meteor' ? PLINTH : { x: -20, z: 226 };
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y: gy, z: at.z }, playerYaw: 0 });
  const E = w.empress as unknown as Her;
  if (kind !== 'meteor') E.force = kind === 'fireRing' ? 'ring' : 'line';
  const tells: { id: number; kind: string; at: number }[] = [];
  w.sim.events.on('groundTell', (e) => e.ownerId === w.empress.id && e.tellId !== undefined && tells.push({ id: e.tellId, kind: e.kind, at: (e.startTime ?? w.sim.time) + (e.dangerStart ?? 0) }));
  const heal = () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
  const step = () => {
    w.step(scriptedInput([], [], [], 0));
    heal();
  };
  w.run(0.05);
  w.engage();
  for (let i = 0; i < 20 * 60 && !tells.some((t) => t.kind === kind); i++) step();
  const t = tells.find((x) => x.kind === kind);
  if (!t) return { tells: [], log: [], double: 0, where: 'no tell' };
  // to the tick before / of / after its ignition, then the exit
  const target = t.at + k / 60;
  if (exit === 'refused at release') {
    const real = E.choose.bind(E);
    E.choose = (...a: unknown[]) => (a[1] === 'ring' ? null : real(...a));
  }
  if (exit === 'refused at ignition') E.admitFire = () => false;
  while (w.sim.time < target - 1e-9) step();
  const ctx = w.ctx();
  if (exit === 'break') for (let n = 0; n < EMPRESS.levitate.breakShurikens; n++) deliverHit(ctx, w.empress, makeHit(w.player, w.empress, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
  else if (exit === 'her reset') E.resetFight(ctx);
  else if (exit === 'her death') E.die(ctx);
  else if (exit === 'his death') w.sim.events.emit('playerDied', { playerId: w.player.id } as never);
  for (let i = 0; i < 60 * 3; i++) w.step(scriptedInput([], [], [], 0));
  return { tells: tells.map((x) => ({ id: x.id, at: x.at })), log: E.tellLog, double: E.stats.tellsDouble, where: `${(w.sim.time - t.at).toFixed(2)} s after its ignition` };
}

const CASES: [Kind, Exit][] = [
  ['fireRing', 'break'],
  ['fireRing', 'refused at release'],
  ['fireRing', 'her reset'],
  ['fireRing', 'her death'],
  ['fireRing', 'his death'],
  ['fireLine', 'refused at ignition'],
  ['fireLine', 'her reset'],
  ['fireLine', 'her death'],
  ['fireLine', 'his death'],
  ['meteor', 'her reset'],
  ['meteor', 'her death'],
  ['meteor', 'his death'],
];

describe('EVERY tell of hers is settled EXACTLY ONCE — every kind, every exit, the tick before / of / after its ignition', () => {
  for (const [kind, exit] of CASES)
    it(`${kind} × ${exit}`, { timeout: 180_000 }, () => {
      const rows: string[] = [];
      for (const k of [-1, 0, 1]) {
        const r = run(kind, exit, k);
        expect(r.tells.length, `${kind} ${exit} k=${k}: ${r.where}`).toBeGreaterThan(0);
        // the tell under test: exactly once; any later tell (she re-engaged and cast again): never twice (it may still be
        // live when the run ends)
        r.tells.forEach((t, i) => {
          const s = r.log.filter((x) => x.id === t.id);
          if (i === 0) expect(s.length, `${kind} ${exit} k=${k}: tell ${t.id} settled ${JSON.stringify(s)}`).toBe(1);
          else expect(s.length, `${kind} ${exit} k=${k}: later tell ${t.id} settled ${JSON.stringify(s)}`).toBeLessThanOrEqual(1);
        });
        expect(r.double).toBe(0);
        const mine = r.log.filter((x) => r.tells.some((t) => t.id === x.id)).map((x) => x.how);
        rows.push(`k=${k}: ${mine.join(',')}`);
      }
      console.log(`[settle] ${kind} × ${exit}: ${rows.join(' · ')}`);
    });
});
export type { Vec3 };

describe("the meteor's tell publishes its BURN's low-fire height (the impact keeps its own full-height rule)", () => {
  it('a meteor groundTell carries hurtHeight 0.6 (the burn on the struck top), dangerStart 1.0 (its impact), burnFor', { timeout: 120_000 }, () => {
    const L = level();
    const probe = court({ level: L, gates: 'swing' });
    const gy = probe.sim.physics.groundHeight(PLINTH.x, PLINTH.z, 60).y;
    const w = court({ level: L, gates: 'swing', playerAt: { x: PLINTH.x, y: gy, z: PLINTH.z }, playerYaw: 0 });
    let got: { hurtHeight?: number; dangerStart?: number; burnFor?: number } | null = null;
    w.sim.events.on('groundTell', (e) => {
      if (e.ownerId === w.empress.id && e.kind === 'meteor' && !got) got = { hurtHeight: e.hurtHeight, dangerStart: e.dangerStart, burnFor: e.burnFor };
    });
    w.run(0.05);
    w.engage();
    for (let i = 0; i < 20 * 60 && !got; i++) {
      w.step(scriptedInput([], [], [], 0));
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
    }
    console.log(`[settle] meteor tell: ${JSON.stringify(got)}`);
    expect(got).not.toBeNull();
    expect(got!.hurtHeight).toBe(0.6);
    expect(got!.dangerStart).toBe(1);
    expect(got!.burnFor).toBeGreaterThan(0);
  });
});

describe('a LETHAL shape is settled once, "delivered", before the damage it causes (a re-entrant silence finds it settled)', () => {
  for (const kind of ['fireRing', 'fireLine', 'meteor'] as Kind[])
    it(`${kind}: a 1-pip real player standing where its first damage lands`, { timeout: 120_000 }, () => {
      const L = level();
      const at = kind === 'meteor' ? PLINTH : { x: -20, z: 226 };
      const probe = court({ level: L, gates: 'swing' });
      const gy = probe.sim.physics.groundHeight(at.x, at.z, 60).y;
      const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y: gy, z: at.z }, playerYaw: 0 });
      const E = w.empress as unknown as Her & { tellBook(): { published: number; delivered: number; cancelled: number; live: number; double: number } };
      if (kind !== 'meteor') E.force = kind === 'fireRing' ? 'ring' : 'line';
      const tells: { id: number; kind: string; a: Vec3; b?: Vec3 }[] = [];
      const cancels: number[] = [];
      w.sim.events.on('groundTell', (e) => e.ownerId === w.empress.id && e.tellId !== undefined && tells.push({ id: e.tellId, kind: e.kind, a: e.a, b: e.b }));
      w.sim.events.on('groundTellCancel', (e) => e.ownerId === w.empress.id && cancels.push(e.tellId));
      const hp = (w.player as unknown as { health: { hp: number; max: number; heal(n: number): void } }).health;
      w.run(0.05);
      w.engage();
      for (let i = 0; i < 20 * 60 && !tells.some((t) => t.kind === kind); i++) {
        w.step(scriptedInput([], [], [], 0));
        hp.heal(5);
      }
      const t = tells.find((x) => x.kind === kind)!;
      expect(t, 'its tell').toBeTruthy();
      // where its first damage lands: on the ring's band (8 m from its centre), in the line's lane, on the marked top
      const spot = kind === 'fireRing' ? { x: t.a.x + 8, z: t.a.z } : kind === 'fireLine' ? { x: (t.a.x + t.b!.x) / 2, z: (t.a.z + t.b!.z) / 2 } : PLINTH;
      Object.assign(w.player.pos, { x: spot.x, y: w.sim.physics.groundHeight(spot.x, spot.z, 60).y, z: spot.z });
      w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
      (w.empress as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos };
      hp.hp = 1;
      for (let i = 0; i < 60 * 3 && w.player.alive(); i++) w.step(scriptedInput([], [], [], 0));
      for (let i = 0; i < 60; i++) w.step(scriptedInput([], [], [], 0));
      const s = E.tellLog.filter((x) => x.id === t.id);
      const book = E.tellBook();
      console.log(`[settle] lethal ${kind}: he ${w.player.alive() ? 'lived' : 'died'}; its settlements ${JSON.stringify(s)}; cancels of it ${cancels.filter((c) => c === t.id).length}; book ${JSON.stringify(book)}`);
      expect(w.player.alive(), 'it killed him').toBe(false);
      expect(s).toEqual([{ id: t.id, how: 'lit' }]);
      expect(cancels.filter((c) => c === t.id).length).toBe(0);
      expect(book.double).toBe(0);
      expect(book.published).toBe(book.delivered + book.cancelled + book.live);
    });
});
