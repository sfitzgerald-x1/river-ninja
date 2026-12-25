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

  it('keeps the three longest pictures with all they were made of, one for each hitch', () => {
    const log = new MeterLog(), calm = (n: number) => { for (let i = 0; i < n; i++) log.add(picture(20)); };
    calm(100);
    log.add(picture(192, { work: 180, steps: 5, parts: [66, 14, 7, 2, 1, 80] }));
    log.add(picture(150)); // (the same hitch)
    calm(200);
    log.add(picture(90, { work: 15 }));
    calm(200);
    log.add(picture(60));
    calm(200);
    log.add(picture(70, { paced: true }));
    calm(200);
    const lines = log.text([]).split('\n'), at = lines.indexOf('longest pictures:');
    const why = (cause: string) => `    thread busy unknown, memory not cleaned up | probably ${cause}`; // (nobody has told this log anything)
    expect(lines.slice(at + 1, at + 7)).toEqual([
      '  at 2 s: 192 ms (usual then 20), work 180 (steps 66, figures 14, world 7, effects 2, HUD 1, drawing 80, other 10), 5 steps',
      why("the game's own work"),
      expect.stringMatching(/^  at \d+ s: 90 ms \(usual then 20\), work 15 /),
      why('unknown, this browser does not say'),
      expect.stringMatching(/^  at \d+ s: 70 ms .*, pace 30$/),
      why('unknown, this browser does not say'),
    ]);
    expect(lines[at + 7]).toBe('memory cleaned up 0 times');
    expect(lines[at + 8]).toMatch(/^mean picture/);
  });

  it('takes the longer picture of one hitch, also when it comes second', () => {
    const log = new MeterLog();
    for (let i = 0; i < 100; i++) log.add(picture(20));
    log.add(picture(80));
    log.add(picture(140));
    expect(log.text([]).match(/^  at .*$/gm)!.filter((l) => /: (80|140) ms/.test(l))).toEqual([expect.stringContaining(': 140 ms')]);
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

  describe('what probably held a long picture up', () => {
    const long = (o: { work?: number; busy?: [from: number, ms: number, page: number]; cleaned?: number; hears?: boolean; late?: boolean }) => {
      const log = new MeterLog();
      log.hears = o.hears ?? true;
      const tell = () => {
        if (o.busy) log.addBusy({ from: o.busy[0], ms: o.busy[1], page: o.busy[2], script: 'TimerHandler 9' });
        if (o.cleaned !== undefined) log.addCleanUp(o.cleaned);
      };
      const put = (at: number, ms: number, work: number) => log.add({ at, ms, work, steps: 2, parts: [work, 0, 0, 0, 0, 0], running: false, finger: false, size: 2 });
      for (let at = 1033; at < 3000; at += 33) put(at, 33, 20);
      if (!o.late) tell();
      put(3300, 300, o.work ?? 20); // (it stood from 3000 to 3300)
      if (o.late) tell();
      const lines = log.text([]).split('\n');
      return lines[lines.findIndex((l) => l.includes(': 300 ms')) + 1];
    };
    it('names each cause, whether the browser tells of it before or after the picture is counted', () => {
      for (const late of [false, true]) {
        expect(long({ work: 250, busy: [3000, 290, 5], late })).toContain("probably the game's own work");
        expect(long({ busy: [3010, 280, 5], cleaned: 3310, late })).toContain('probably the memory being cleaned up');
        for (const cleaned of [undefined, 3310]) expect(long({ busy: [3010, 280, 240], cleaned, late })).toContain('probably the page being laid out and painted');
        expect(long({ busy: [3010, 280, 5], late })).toBe('    thread busy 280 ms (page 5, longest script TimerHandler 9), memory not cleaned up | probably our thread, outside the picture');
      }
    });
    it('a free thread means it was not us, also if memory was cleaned up beside it, and an old stretch or clean-up is not taken for its cause', () => {
      expect(long({})).toContain('thread busy 0 ms, memory not cleaned up | probably not our thread');
      expect(long({ cleaned: 3200 })).toContain('memory cleaned up | probably not our thread');
      expect(long({ busy: [2500, 400, 5], cleaned: 2900 })).toContain('memory not cleaned up | probably not our thread');
      expect(long({ hears: false })).toContain('thread busy unknown, memory not cleaned up | probably unknown');
    });
  });
});
