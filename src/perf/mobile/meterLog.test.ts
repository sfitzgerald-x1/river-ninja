import { describe, expect, it } from 'vitest';
import { browserName, MeterLog, PARTS, type Picture } from './meterLog';

let at = 0;
const picture = (ms: number, more: Partial<Picture> = {}): Picture => {
  at += ms;
  return { at, ms, work: 6, steps: 1, parts: PARTS.map(() => 1), running: true, finger: false, size: 2, ...more };
};

describe('MeterLog', () => {
  it('tells an even 60 from a rate that jumps between 120 and 60', () => {
    const even = new MeterLog(), jumping = new MeterLog();
    for (let i = 0; i < 100; i++) {
      even.add(picture(16.7));
      jumping.add(picture(i % 2 ? 16.7 : 8.3));
    }
    expect(even.text([])).toContain('jerks 0%');
    expect(even.text([])).toContain('| still 60: 100%');
    expect(jumping.text([])).toContain('jerks 99%');
    expect(jumping.text([])).toContain('| still 120: 50%, 60: 50%');
  });

  it('keeps running apart from standing, and every drawing size apart', () => {
    const log = new MeterLog();
    for (let i = 0; i < 40; i++) {
      log.add(picture(33.3));
      log.add(picture(16.7, { running: false }));
      log.add(picture(25, { size: 1 }));
    }
    const heads = log.text([]).split('\n').filter((l) => l.startsWith('['));
    expect(heads.map((h) => h.slice(0, h.indexOf(']') + 1))).toEqual(['[running, size 2.00]', '[running, size 1.00]', '[other, size 2.00]']);
  });

  it('keeps the even 30 apart, so that both stand side by side in one summary', () => {
    const log = new MeterLog();
    for (let i = 0; i < 40; i++) {
      log.add(picture(33.3, { paced: true }));
      log.add(picture(i % 2 ? 20 : 50));
    }
    const heads = log.text([]).split('\n').filter((l) => l.startsWith('['));
    expect(heads.map((h) => h.slice(0, h.indexOf(']') + 1)).sort()).toEqual(['[running, size 2.00, pace 30]', '[running, size 2.00]']);
  });

  it('forgets the time the game was not on the screen', () => {
    const log = new MeterLog();
    for (let i = 0; i < 40; i++) log.add(picture(16.7));
    log.add(picture(60000));
    log.add(picture(16.7));
    expect(log.now().worst).toBeCloseTo(16.7);
    expect(log.text([])).toContain('/17 ms (median/95%/worst), jerks 0%');
  });

  it('shows the worst picture of the last ten seconds only', () => {
    const log = new MeterLog();
    log.add(picture(200));
    for (let i = 0; i < 300; i++) log.add(picture(16.7));
    expect(log.now().worst).toBeCloseTo(200);
    for (let i = 0; i < 400; i++) log.add(picture(16.7));
    expect(log.now().worst).toBeCloseTo(16.7);
  });

  it('names what the work went to, the rest as other', () => {
    const log = new MeterLog();
    for (let i = 0; i < 40; i++) log.add(picture(16.7, { work: 10, steps: 2, parts: [3, 1, 1, 0.5, 0.5, 2] }));
    expect(log.text([])).toContain('work 10.0 ms (steps 3.0, figures 1.0, world 1.0, effects 0.5, HUD 0.5, drawing 2.0, other 2.0), 2.00 steps');
  });

  it('shows whether the rate changes under a moving finger', () => {
    const log = new MeterLog();
    for (let i = 0; i < 40; i++) log.add(picture(8.3, { finger: true }));
    for (let i = 0; i < 40; i++) log.add(picture(16.7));
    expect(log.text([])).toContain('finger moving 120: 100% | still 60: 100%');
  });

  it('says so when the browser does not report the graphics chip', () => {
    const log = new MeterLog();
    for (let i = 0; i < 40; i++) log.add(picture(16.7));
    expect(log.text([])).toContain('graphics chip not reported');
    log.addGpu(9, 2, true);
    log.addGpu(11, 2, true);
    log.addGpu(50, 1.5, true); // (a size that has drawn nothing yet)
    expect(log.text([])).toContain('graphics chip 10.0 ms');
  });

  it('gives the mean of every minute, for a phone that gets warm', () => {
    const log = new MeterLog();
    for (let i = 0; i < 3700; i++) log.add(picture(16.7));
    for (let i = 0; i < 1800; i++) log.add(picture(33.3));
    const line = log.text([]).split('\n').pop()!;
    expect(line).toMatch(/by minute: 1: 16\.7, 2: \d+\.\d/);
  });
});

describe('browserName', () => {
  const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ';
  it('tells the browsers of a Galaxy phone apart, which all call themselves Chrome', () => {
    expect(browserName(android + 'Chrome/142.0.0.0 Mobile Safari/537.36')).toBe('Chrome 142.0.0.0');
    expect(browserName(android + 'SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36')).toBe('Samsung Internet 29.0');
    expect(browserName('Mozilla/5.0 (Linux; Android 16; SM-S928B Build/X; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0.0.0 Mobile Safari/537.36')).toBe("another app's own window, Chrome 142.0.0.0");
    expect(browserName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1')).toBe('Safari 18.6');
  });
});
