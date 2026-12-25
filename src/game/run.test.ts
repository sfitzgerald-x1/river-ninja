import { describe, expect, it } from 'vitest';
import type { GameEvents, RunResult } from '../core/contract';
import { EventBus } from '../core/events';
import { EndClock, RunTracker, SHARE_REVEAL_S, formatRunTime, levelLink, shareIntentUrl, shareText } from './run';

const PLAYER = 1;
const GAME = 'https://example.test/river-ninja/game.html';
let nextTarget = 50; // each kill a different spawn id (a spawn id counts once)
const kill = (bus: EventBus<GameEvents>, attackerId = PLAYER, targetId = nextTarget++) =>
  bus.emit('hit', { attackerId, targetId, pos: { x: 0, y: 0, z: 0 }, damage: 99, kind: 'swipe', dir: { x: 1, y: 0, z: 0 }, killed: true, heavy: false });
const boss = (bus: EventBus<GameEvents>, id: GameEvents['bossDefeated']['boss']) => bus.emit('bossDefeated', { enemyId: 900, fortId: 1, boss: id });

function run(seconds: number, kills: number) {
  const bus = new EventBus<GameEvents>();
  const ends: GameEvents['runEnd'][] = [];
  bus.on('runEnd', (e) => ends.push(e));
  const t = new RunTracker(bus, () => PLAYER, () => GAME, () => 1000);
  t.start();
  for (let i = 0; i < kills; i++) kill(bus);
  t.step(seconds);
  return { bus, t, ends };
}

describe('RunTracker (four-boss run, share to X)', () => {
  it('a practice start that skipped three forts counts them: beating the Shogun wins', () => {
    const bus = new EventBus<GameEvents>();
    const t = new RunTracker(bus, () => PLAYER, () => GAME, () => 1000);
    t.start(3);
    expect(t.view().bosses).toBe(3);
    boss(bus, 'banditKing'); // already behind: ignored
    expect(t.view().bosses).toBe(3);
    boss(bus, 'shogun');
    t.step(0);
    expect(t.view().state).toBe('won');
    t.start(); // a real restart counts from zero again
    expect(t.view().bosses).toBe(0);
    t.start(99); // clamped: never pre-won
    expect(t.view().bosses).toBe(3);
  });

  it('counts only the player’s kills and runs the clock while running', () => {
    const { bus, t } = run(12.5, 3);
    kill(bus, 77); // an enemy killing something does not count
    expect(t.view()).toMatchObject({ state: 'running', time: 12.5, kills: 3, bosses: 0 });
    expect(t.view().rank).toBeUndefined();
    expect(t.view().shareUrl).toBeUndefined();
  });

  it('defeating the four bosses wins; the clock stops; the end view carries a share link', () => {
    const { bus, t, ends } = run(462.34, 58);
    boss(bus, 'banditKing');
    boss(bus, 'dragonEmpress');
    boss(bus, 'hollowRonin');
    expect(t.view().state).toBe('running');
    boss(bus, 'shogun');
    expect(t.view().state).toBe('running'); // victory is finalised at the end of the step
    t.step(0);
    const v = t.view();
    expect(v).toMatchObject({ state: 'won', rank: null, result: { time: 462.34, kills: 58, bosses: 4, completed: true } });
    expect(ends).toHaveLength(1);
    const u = new URL(v.shareUrl!);
    expect(u.origin + u.pathname).toBe('https://x.com/intent/post');
    expect(u.searchParams.get('url')).toBeNull();
    expect(u.searchParams.get('text')!.split('\n').at(-1)).toBe(GAME); // the link is the bottom row
    expect(u.searchParams.get('text')).toContain('7:42.3');
    expect(u.searchParams.get('text')).toContain('58 kills');
    t.step(5);
    expect(t.view().time).toBe(462.34);
  });

  it('a death ends the run (no deaths allowed); the share names how far you got', () => {
    const { bus, t, ends } = run(90, 1);
    boss(bus, 'banditKing');
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    const v = t.view();
    expect(v).toMatchObject({ state: 'dead', rank: null, result: { completed: false, bosses: 1, kills: 1 } });
    expect(ends[0].rank).toBeNull();
    const text = shareText(v.result!);
    expect(text).toContain('I cut down the Bandit King, then the road to the Dragon Empress claimed me.');
    expect(text).toContain('▰▱▱▱ 1/4 bosses · 1 kill · 1:30.0');
    expect(text).not.toContain('#');
    kill(bus); // nothing counts after the end
    expect(t.view().kills).toBe(1);
  });

  it("the final boss's lethal hit counts as a kill (bossDefeated fires before hit in the same step)", () => {
    const { bus, t } = run(100, 0);
    for (const b of ['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun'] as const) {
      boss(bus, b); // receiveHit emits bossDefeated …
      kill(bus); // … before deliverHit emits the lethal hit
    }
    t.step(1 / 60);
    expect(t.view()).toMatchObject({ state: 'won', kills: 4, bosses: 4 });
  });

  it('only the NEXT boss in order counts; legacy, skipped and duplicate bosses are ignored', () => {
    const { bus, t } = run(10, 0);
    boss(bus, 'shogun'); // skipped ahead: ignored
    bus.emit('bossDefeated', { enemyId: 5, fortId: 1 }); // legacy shogun without a boss id: ignored
    boss(bus, 'banditKing');
    boss(bus, 'banditKing'); // duplicate: ignored
    t.step(0);
    expect(t.view()).toMatchObject({ state: 'running', bosses: 1 });
  });

  it('a death in the same step as the final boss falls takes precedence', () => {
    const { bus, t } = run(100, 0);
    for (const b of ['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun'] as const) boss(bus, b);
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    t.step(1 / 60);
    expect(t.view().state).toBe('dead');
    expect(shareText(t.view().result!)).toContain('I cut down all four bosses, but fell as the Shogun fell.');
  });

  it('with a fall beat, a death freezes the clock and score, then ends the run when the beat runs out', () => {
    const bus = new EventBus<GameEvents>();
    const ends: GameEvents['runEnd'][] = [];
    bus.on('runEnd', (e) => ends.push(e));
    const t = new RunTracker(bus, () => 1, () => 'https://example.test/game.html', () => 0, 2);
    t.start();
    t.step(10);
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    expect(t.falling).toBe(true);
    expect(t.view().state).toBe('running');
    bus.emit('hit', { attackerId: 1, targetId: 9, damage: 1, killed: true, kind: 'swipe', pos: { x: 0, y: 0, z: 0 } } as GameEvents['hit']);
    bus.emit('bossDefeated', { enemyId: 5, fortId: 1, boss: 'banditKing' });
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } }); // a second death event doesn't restart the beat
    t.step(1.5);
    expect(ends).toHaveLength(0);
    expect(t.view()).toMatchObject({ state: 'running', time: 10, kills: 0, bosses: 0 });
    t.step(0.5);
    expect(ends).toHaveLength(1);
    expect(t.falling).toBe(false);
    expect(t.view()).toMatchObject({ state: 'dead', time: 10, kills: 0, bosses: 0, result: { completed: false, time: 10 } });
  });

  it('the share link waits for the end screen: a stalled frame (capped at 0.1 s by the loop) does not reveal it', () => {
    const c = new EndClock();
    c.tick(0.1); // a 650 ms stall arrives as one capped 100 ms frame, exactly what the HUD's fade sees
    expect(c.shareVisible).toBe(false);
    for (let i = 0; i < 4; i++) c.tick(0.1);
    expect(c.shareVisible).toBe(false); // 0.5 s of HUD time
    c.tick(0.1);
    expect(c.elapsed).toBeCloseTo(SHARE_REVEAL_S);
    expect(c.shareVisible).toBe(true);
  });

  it('formats times and encodes the intent', () => {
    expect(formatRunTime(0)).toBe('0:00.0');
    expect(formatRunTime(65.25)).toBe('1:05.3');
    expect(formatRunTime(9.99)).toBe('0:10.0');
    expect(formatRunTime(59.99)).toBe('1:00.0');
    const url = shareIntentUrl({ time: 30, kills: 2, bosses: 4, completed: true, at: 0 }, 'https://a.test/?x=1&y=2');
    const posted = new URL(url).searchParams.get('text')!;
    expect(posted.endsWith('\n\nhttps://a.test/?x=1&y=2')).toBe(true); // the link is the bottom row
    expect(new URL(url).searchParams.get('url')).toBeNull();
  });

  it('share copy: tells the story of the run, scores it, and stays under 280 characters with the link', () => {
    const r = (bosses: number, completed = false) => ({ time: 7 * 60 + 42.3, kills: 58, bosses, completed, at: 0 });
    expect(shareText(r(0))).toContain('The valley claimed me before I ever reached the Bandit King.');
    expect(shareText(r(0))).toContain('▱▱▱▱ 0/4 bosses · 58 kills · 7:42.3');
    expect(shareText(r(3))).toContain('I cut down the Bandit King, the Dragon Empress and the Hollow Ronin, then the road to the Shogun claimed me.');
    const win = shareText(r(4, true));
    expect(win).toContain('I climbed the whole valley and cut down all four bosses. The Shogun fell at 7:42.3.');
    expect(win).toContain('▰▰▰▰ 4/4 bosses · 58 kills · not one death');
    expect(shareText(r(4))).toContain('I cut down all four bosses, but fell as the Shogun fell.');
    // X's weighting (twitter-text v3): a link counts 23; ▰ ▱ count 2; · and newlines 1; this helper counts 🗡️ as 4 (X: 2), so it is conservative
    const LINK = 'https://example.test/river-ninja';
    const weight = (text: string): number => {
      let w = 0;
      for (const part of text.split(LINK)) for (const ch of [...part]) {
        const c = ch.codePointAt(0)!;
        const light = c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037);
        w += light ? 1 : 2;
      }
      return w + 23 * (text.split(LINK).length - 1);
    };
    for (const res of [r(0), r(1), r(2), r(3), r(4), r(4, true)]) {
      const posted = new URL(shareIntentUrl({ ...res, kills: 999, time: 5999.9 }, LINK)).searchParams.get('text')!;
      expect(weight(posted)).toBeLessThanOrEqual(280);
    }
  });
});

describe('levelLink: the shared game link opens the level that was played', () => {
  const base = 'https://example.com/river-ninja/';
  it('a seed-1 run shares the bare link; another seed carries only ?seed', () => {
    expect(levelLink(base, new URLSearchParams(''))).toBe(base);
    expect(levelLink(base, new URLSearchParams('seed=3&yaw=1&test=1&at=A2-entry'))).toBe(`${base}?seed=3`);
    expect(levelLink(`${base}?ref=x`, new URLSearchParams('seed=2'))).toBe(`${base}?ref=x&seed=2`);
    expect(levelLink(`${base}#play`, new URLSearchParams('seed=2'))).toBe(`${base}?seed=2#play`);
  });
  it('a stale level/seed in the base is removed, keeping unrelated params and the fragment', () => {
    expect(levelLink(`${base}?level=ascent&seed=9#play`, new URLSearchParams(''))).toBe(`${base}#play`);
    expect(levelLink(`${base}?ref=x&level=valley`, new URLSearchParams(''))).toBe(`${base}?ref=x`);
  });
});

describe('leaderboard tracking: assassinations, boss splits, and build (Captain bec96b63)', () => {
  const zero = { x: 0, y: 0, z: 0 };
  const kill = (events: EventBus<GameEvents>, targetId: number, kind: 'swipe' | 'assassination' = 'swipe') =>
    events.emit('hit', { attackerId: 1, targetId, pos: zero, damage: 99, kind, dir: zero, killed: true, heavy: kind === 'assassination' });

  it('tracks unique assassinations, boss splits across death + reload + Continue, ignores duplicate kills and runtime actors, and attaches build', () => {
    const events1 = new EventBus<GameEvents>();
    const run1 = new RunTracker(events1, () => 1, () => 'https://example.com/', () => 1_700_000_000_000, 0, { resumeOnDeath: true, build: '3bb6dfa' });
    run1.start();
    run1.step(10);
    // Enemy 12 killed normally, then assassinated later -> never counts as an assassination!
    kill(events1, 12, 'swipe');
    kill(events1, 12, 'assassination');
    // Enemy 13 assassinated twice -> counts once!
    kill(events1, 13, 'assassination');
    kill(events1, 13, 'assassination');
    // Runtime actor (>= 10_000) assassinated -> never counts!
    kill(events1, 10_005, 'assassination');
    // Boss 1: first attempt fails by death -> winning attempt timer starts at second bossEngaged!
    events1.emit('bossEngaged', { enemyId: 500, fortId: 1, name: 'The Bandit King', boss: 'banditKing' });
    run1.step(15); // t = 25
    events1.emit('playerDied', { pos: zero });
    run1.step(5); // t = 30
    events1.emit('bossEngaged', { enemyId: 500, fortId: 1, name: 'The Bandit King', boss: 'banditKing' });
    run1.step(12); // t = 42, winning fight = 12 s
    events1.emit('bossDefeated', { enemyId: 500, fortId: 1, boss: 'banditKing' });
    run1.step(8); // t = 50
    const snap = run1.snapshot();
    expect(snap.kills).toBe(2);
    expect(snap.assassinations).toBe(1);
    expect(snap.splits).toEqual([{ boss: 'banditKing', at: 42, fight: 12 }]);

    // Reload + Continue between Boss 1 and Boss 2
    const events2 = new EventBus<GameEvents>();
    const recorded: RunResult[] = [];
    const run2 = new RunTracker(events2, () => 1, () => 'https://example.com/', () => 1_700_000_000_000, 0, {
      resumeOnDeath: true,
      build: '3bb6dfa',
      board: { record: (r) => { recorded.push(r); return { rank: 1, entries: [r] }; } },
    });
    run2.start();
    run2.restore(snap);
    // Enemy 13 already counted before reload -> assassinated again after reload does not double count
    kill(events2, 13, 'assassination');
    // Fresh enemy 14 assassinated after reload -> counts!
    kill(events2, 14, 'assassination');
    // Boss 2 defeated without a clean bossEngaged -> fight omitted
    run2.step(20); // t = 70
    events2.emit('bossDefeated', { enemyId: 600, fortId: 2, boss: 'dragonEmpress' });
    // Boss 3 & 4 engaged and defeated cleanly
    run2.step(10); // t = 80
    events2.emit('bossEngaged', { enemyId: 700, fortId: 3, name: 'The Hollow Ronin', boss: 'hollowRonin' });
    run2.step(25); // t = 105
    events2.emit('bossDefeated', { enemyId: 700, fortId: 3, boss: 'hollowRonin' });
    run2.step(15); // t = 120
    events2.emit('bossEngaged', { enemyId: 800, fortId: 4, name: 'The Shogun', boss: 'shogun' });
    run2.step(30); // t = 150
    events2.emit('bossDefeated', { enemyId: 800, fortId: 4, boss: 'shogun' });
    run2.step(1); // finalises pending win at t = 151

    const res = run2.view().result!;
    expect(res.completed).toBe(true);
    expect(res.kills).toBe(3);
    expect(res.assassinations).toBe(2);
    expect(res.build).toBe('3bb6dfa');
    expect(res.splits).toEqual([
      { boss: 'banditKing', at: 42, fight: 12 },
      { boss: 'dragonEmpress', at: 70 },
      { boss: 'hollowRonin', at: 105, fight: 25 },
      { boss: 'shogun', at: 150, fight: 30 },
    ]);
    expect(recorded.length).toBe(1);
    expect(recorded[0]).toEqual(res);
  });

  it('old save with 2 bosses beaten and no splits: keeps assassinations absent, records only bosses that fall from now on', () => {
    const events = new EventBus<GameEvents>();
    const run = new RunTracker(events, () => 1, () => 'https://example.com/', () => 1_700_000_000_000, 0, { resumeOnDeath: true });
    run.start();
    run.restore({ time: 80, kills: 10, deaths: 1, bosses: 2, counted: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    expect(run.snapshot()).not.toHaveProperty('assassinations');
    expect(run.snapshot()).not.toHaveProperty('splits');
    // Third boss (hollowRonin) falls after Continue -> exactly one split entry, his!
    events.emit('bossEngaged', { enemyId: 700, fortId: 3, name: 'The Hollow Ronin', boss: 'hollowRonin' });
    run.step(20); // t = 100
    events.emit('bossDefeated', { enemyId: 700, fortId: 3, boss: 'hollowRonin' });
    expect(run.snapshot().splits).toEqual([{ boss: 'hollowRonin', at: 100, fight: 20 }]);
    expect(run.snapshot()).not.toHaveProperty('assassinations');
  });
});

