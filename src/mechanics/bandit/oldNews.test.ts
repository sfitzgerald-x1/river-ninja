/**
 * OLD NEWS. A battle's runner tells everybody in it once a second where the player is. Bandits took that as news without a time and preferred the
 * squad's last sighting, however old. While a mate sees him that is the same place; the LAST one standing was given his own old place again and
 * again, lost his target 0.6 s after each time and did nothing, the player 0.7 m behind him.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { NinjaClass } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { NO_HIT } from '../shared/damage';
import { BANDIT_TEST, type BanditActor } from './bandit';
import { at, flatLevel, setupReal, spawn } from './testkit';

const f2 = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : 'never');
const rules = (on: boolean): void => void (BANDIT_TEST.news = on);
afterEach(() => rules(true));

interface Inside { aware: string; seen: boolean; heard: boolean; target(ctx: unknown): { at: Vec3 } | null }
const inside = (b: BanditActor): Inside => b as unknown as Inside;

/** He fights the player before him; then the player stands right behind him, still and silent. `reminded`: once a second he is told where. */
function behindHim(cls: NinjaClass, reminded: boolean): { back: number; blind: number; warnings: number; lost: boolean } {
  const w = setupReal([spawn(900, at(0, 0, 0), 0, {}, cls)], at(0, 0, 1.6), flatLevel([]), 0, { autoRespawn: false, check: false });
  const [b] = w.bandits(), p = w.player, warnings = () => w.events('enemyTelegraph').length;
  p.receiveHit = () => ({ ...NO_HIT });
  const tell = (): void => b.notice(w.ctx(), { ...p.pos }, 'group');
  tell();
  // (until he sees him, stands and is not in the middle of a blow)
  for (let i = 0; i < 600 && !(i > 60 && inside(b).seen && b.view().anim !== 'hurt' && (b as unknown as { action: string }).action === 'none'); i++) w.step();
  expect(inside(b).seen, 'he sees him first').toBe(true);
  const yaw = b.view().yaw, spot = at(b.pos.x - Math.sin(yaw) * 0.75, b.pos.y, b.pos.z - Math.cos(yaw) * 0.75);
  Object.assign(p.pos, spot);
  Object.assign(p.vel, at(0, 0, 0));
  const n0 = warnings();
  let back = Infinity, blind = 0, longest = 0, lost = false;
  for (let i = 1; i <= 8 * 60; i++) {
    if (reminded && i % 60 === 0) tell();
    w.step(emptyInput());
    const t = inside(b).target(w.ctx());
    if (!inside(b).seen) lost = true;
    const knows = !!t && distXZ(t.at, p.pos) < 0.3;
    if (knows && back === Infinity) back = i / 60;
    blind = knows ? 0 : blind + 1 / 60;
    longest = Math.max(longest, blind);
  }
  return { back, blind: longest, warnings: warnings() - n0, lost };
}

describe('the last one standing, the player silent behind him', () => {
  for (const cls of ['bandit', 'lieutenant'] as const)
    it(`${cls}: told once a second, he knows where the player is within 1.1 s, and attacks him`, () => {
      const now = behindHim(cls, true);
      rules(false);
      const before = behindHim(cls, true);
      for (const [name, r] of [['now', now], ['before', before]] as const) console.log(`[news] ${cls} ${name}: out of his sight ${r.lost}, knows after ${f2(r.back)} s, longest without ${f2(r.blind)} s, warnings in 8 s ${r.warnings}`);
      expect(now.lost, 'he lost sight of him').toBe(true);
      expect(now.back).toBeLessThanOrEqual(1.1);
      expect(now.blind).toBeLessThanOrEqual(1.1);
      expect(now.warnings).toBeGreaterThanOrEqual(1);
      expect(before.blind, 'the control: as it was, he does not find him in 3 s').toBeGreaterThan(3);
    }, 60_000);
});

describe('nobody hears of the player sooner', () => {
  /** Everything there is to see of them, step by step. */
  const digest = (on: boolean, play: 'sneak' | 'told unaware'): { out: string; levels: Set<string>; told: string } => {
    rules(on);
    // (their backs to him, he comes past 6 m behind them)
    const men = [spawn(900, at(0, 0, 0), 0), spawn(901, at(3, 0, 1), 0), spawn(902, at(-3, 0, 1), 0)];
    const w = setupReal(men, at(-9, 0, -6), flatLevel([]), 0, { autoRespawn: false, check: false });
    const all = w.bandits();
    const levels = new Set<string>();
    let out = '', told = '';
    for (let i = 0; i < 12 * 60; i++) {
      // (told while he knows nothing yet: as before, whatever the switch says)
      if (play === 'told unaware' && i === 120) for (const b of all) if (inside(b).aware !== 'alert') b.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.step({ ...scriptedInput(['sneak'], [], [], Math.PI / 2), move: { x: 0, y: 1 } });
      for (const b of all) levels.add(inside(b).aware);
      if (i === 120) told = all.map((b) => inside(b).aware).join(' ');
      out += all.map((b) => `${inside(b).aware} ${b.pos.x} ${b.pos.z} ${b.view().yaw}`).join('|') + ';';
    }
    return { out, levels, told };
  };
  for (const play of ['sneak', 'told unaware'] as const)
    it(`${play}: step for step as before`, () => {
      const on = digest(true, play), off = digest(false, play);
      console.log(`[news] ${play}: at 2 s ${on.told}, in 12 s ${[...on.levels].join(' ')}; ${on.out === off.out ? 'the same step for step' : 'DIFFERENT'}`);
      expect(on.out).toBe(off.out);
      if (play === 'sneak') expect([...on.levels], 'he came past unnoticed').toEqual(['unaware']);
      else expect(on.told, 'the news reached them').toBe('alert alert alert');
    }, 60_000);
});
