import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/events';
import type { GameEvents, Level } from '../core/contract';
import { atDoor, chapterEnd, closedForts } from './chapter';
import { RunTracker, shareText } from './run';
import { buildAscent } from '../world';

const box = (x: number, y: number, z: number) => ({ min: { x, y, z }, max: { x: x + 2, y: y + 4, z: z + 1 } });

describe('chapter end (a journey with a closed arena can still finish)', () => {
  it('a fort whose boss spawn is missing is closed; its seal[0] is the door', () => {
    const level = { forts: [{ bossSpawnId: 5, entrances: [] }, { bossSpawnId: -1, entrances: [], seal: [box(10, 0, 20), box(10, 0, 40)] }], spawns: { enemies: [{ id: 5 }] } } as unknown as Level;
    expect(closedForts(level)).toEqual([1]);
    const ch = chapterEnd(level)!;
    expect(ch.fortIndex).toBe(1);
    expect(ch.door.min.z).toBe(20);
    expect(atDoor({ x: 11, y: 0, z: 16 }, ch.door)).toBe(true); // 4 m short of the door
    expect(atDoor({ x: 11, y: 0, z: 10 }, ch.door)).toBe(false); // 10 m short
    expect(atDoor({ x: 11, y: 20, z: 19 }, ch.door)).toBe(false); // far above
  });

  it('today\u2019s level has no closed fort: no chapter end', () => {
    expect(chapterEnd(buildAscent(1))).toBeNull();
  });

  it('completeChapter ends the run as completed with the bosses it has; the share text names the next gate', () => {
    const events = new EventBus<GameEvents>();
    const run = new RunTracker(events, () => 1, () => 'https://example.test/game.html', () => 0, 0, { resumeOnDeath: true });
    run.start(0);
    events.emit('bossDefeated', { enemyId: 9, fortId: 0, boss: 'banditKing' });
    run.step(1);
    run.completeChapter();
    const v = run.view();
    expect(v.state).toBe('won');
    expect(v.result?.completed).toBe(true);
    expect(v.result?.bosses).toBe(1);
    const text = shareText(v.result!);
    expect(text).toContain('reached the gates of');
    expect(text).toContain('1/4 bosses');
    run.completeChapter(); // idempotent after the end
    expect(run.view().state).toBe('won');
  });

  it('a full run still shares the all-four text', () => {
    expect(shareText({ time: 300, kills: 40, bosses: 4, completed: true, at: 0, deaths: 0 })).toContain('all four bosses');
  });
});
