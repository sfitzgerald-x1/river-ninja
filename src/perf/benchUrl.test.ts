import { describe, expect, it } from 'vitest';
import { benchUrl } from './benchUrl.mjs';

const base = 'http://127.0.0.1:5189/';
const levelOf = (url: string) => new URL(url).searchParams.get('level');

describe('bench URL: the artifact label is the level the page really plays', () => {
  it('the journey by default', () => {
    const r = benchUrl({ base, speed: 9 });
    expect(r.level).toBe('journey');
    expect(levelOf(r.url)).toBeNull();
    expect(r.url).toBe('http://127.0.0.1:5189/pages/perf.html?run=1&speed=9');
  });
  it('--query level=ascent selects AND labels the ascent (the reviewer\'s case)', () => {
    const r = benchUrl({ base, speed: 9, extra: 'level=ascent&at=A2-entry&hold=10' });
    expect(r.level).toBe('ascent');
    expect(levelOf(r.url)).toBe('ascent');
    expect(new URL(r.url).searchParams.get('at')).toBe('A2-entry');
  });
  it('--level ascent sets it; --level journey with no query level stays the journey', () => {
    expect(benchUrl({ base, speed: 9, level: 'ascent' })).toMatchObject({ level: 'ascent' });
    expect(levelOf(benchUrl({ base, speed: 9, level: 'ascent' }).url)).toBe('ascent');
    expect(benchUrl({ base, speed: 9, level: 'journey', extra: 'hold=5' })).toMatchObject({ level: 'journey' });
  });
  it('a query level the game does not know plays (and labels) the journey, as the game does', () => {
    expect(benchUrl({ base, speed: 9, extra: 'level=valley' }).level).toBe('journey');
  });
  it('--level and a disagreeing --query level are refused; agreeing ones are fine', () => {
    expect(() => benchUrl({ base, speed: 9, level: 'journey', extra: 'level=ascent' })).toThrow(/disagree/);
    expect(() => benchUrl({ base, speed: 9, level: 'ascent', extra: 'level=journey' })).toThrow(/disagree/);
    expect(benchUrl({ base, speed: 9, level: 'ascent', extra: 'level=ascent' }).level).toBe('ascent');
    expect(() => benchUrl({ base, speed: 9, level: 'valley' })).toThrow(/journey or ascent/);
  });
  it('foliage and later query keys merge into the one URL', () => {
    const r = benchUrl({ base, speed: 30, foliage: 2, extra: 'speed=60&unlimited=1' });
    const q = new URL(r.url).searchParams;
    expect([q.get('speed'), q.get('foliage'), q.get('unlimited')]).toEqual(['60', '2', '1']);
  });
});
