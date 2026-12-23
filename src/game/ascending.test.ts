import { describe, expect, it } from 'vitest';
import {
  ANSWER_LOOKS, ANSWER_MS, AscendingCount, FIRST_TRIES, HIDDEN_MS, HOLD_MS, PING_MS, REJOIN_MS, RETRY_MAX_MS, RETRY_MS,
  ascendingLabel, ascendingRows, bodyShift, counterUrl, inkShift, readCount, type CounterSocket,
} from './ascending';

/** A fake page: sockets the test opens, answers and drops; a clock with timers; the page's visibility. */
function rig(opts: { refuse?: boolean } = {}) {
  const s = { t: 0, visible: true, random: 0.5, refuse: !!opts.refuse, asked: 0 };
  type Fake = CounterSocket & { sent: string[]; closed: boolean };
  const sockets: Fake[] = [];
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let ids = 0;
  const c = new AscendingCount('wss://page.test/game/ascending', {
    open: () => {
      s.asked += 1;
      if (s.refuse) throw new Error('no sockets here');
      const f: Fake = { onopen: null, onmessage: null, onclose: null, onerror: null, sent: [], closed: false,
        send(d) { this.sent.push(d); }, close() { this.closed = true; } };
      sockets.push(f);
      return f;
    },
    visible: () => s.visible,
    now: () => s.t,
    setTimeout: (fn, ms) => { timers.push({ at: s.t + ms, fn, id: ++ids }); return ids; },
    clearTimeout: (h) => { const i = timers.findIndex((x) => x.id === h); if (i >= 0) timers.splice(i, 1); },
    random: () => s.random,
  });
  /** Let `ms` pass, running each timer as its time comes. */
  const pass = (ms: number) => {
    const end = s.t + ms;
    for (;;) {
      const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      timers.splice(timers.indexOf(next), 1);
      s.t = next.at;
      next.fn();
    }
    s.t = end;
  };
  /** The page's thread is held for `ms`: no timer runs meanwhile. Once it is free, the timers that came due run
   *  (each once: what they set waits its own time) before anything the test does next, such as a waiting answer. */
  const held = (ms: number) => {
    s.t += ms;
    for (const due of timers.filter((x) => x.at <= s.t).sort((a, b) => a.at - b.at || a.id - b.id)) {
      if (!timers.includes(due)) continue;
      timers.splice(timers.indexOf(due), 1);
      due.fn();
    }
  };
  const last = () => sockets[sockets.length - 1];
  const say = (f: Fake, data: unknown) => f.onmessage?.({ data });
  const see = (v: boolean) => { s.visible = v; c.visibilityChanged(); };
  return { s, c, sockets, timers, pass, held, last, say, see };
}

describe('the words', () => {
  it('one ninja, several ninjas, thousands with a comma', () => {
    expect(ascendingLabel(1)).toBe('1 ninja ascending');
    expect(ascendingLabel(2)).toBe('2 ninjas ascending');
    expect(ascendingLabel(1204)).toBe('1,204 ninjas ascending');
  });
  it('its two halves, for a narrow phone that sets them as two rows', () => {
    expect(ascendingRows(1)).toEqual(['1 ninja', 'ascending']);
    expect(ascendingRows(1204)).toEqual(['1,204 ninjas', 'ascending']);
    for (const n of [1, 2, 12, 999, 1000, 99_999]) expect(ascendingRows(n).join(' ')).toBe(ascendingLabel(n));
  });
  it('a count is a whole number from 1 to 99,999 written in digits; anything else is not one', () => {
    expect(readCount('1')).toBe(1);
    expect(readCount('99999')).toBe(99_999);
    for (const bad of ['0', '100000', '-3', '1.5', '07', ' 7', '7\n', '1e3', '', 'pong', '<b>7</b>', 7, null, undefined, {}])
      expect(readCount(bad)).toBeNull();
  });
});

describe('level with the button: words centred by their letters\' bodies, not by their boxes', () => {
  it('bodies already centred stay where they are', () => {
    expect(bodyShift(18, 42, 30)).toBe(0);
  });
  it('moves the middle of the bodies (the first row\'s top to the last row\'s baseline) to the centre', () => {
    expect(bodyShift(17, 41, 30)).toBe(1); // their middle is at 29: one down
    expect(bodyShift(20, 44, 30)).toBe(-2); // at 32: two up
    expect(bodyShift(25.5, 34, 30, 4)).toBe(0.25); // one row, a fine screen
  });
  it('answers in whole device pixels, so the letters stay sharp', () => {
    expect(bodyShift(17, 40.7, 30, 1)).toBe(1); // 1.15 on a coarse screen
    expect(bodyShift(17, 40.7, 30, 2)).toBe(1);
    expect(bodyShift(17, 40.4, 30, 2)).toBe(1.5); // 1.3 on a 2x phone
    expect(bodyShift(17, 40.4, 30, 3)).toBeCloseTo(4 / 3, 10); // and on a 3x one
    expect(bodyShift(18, 42.1, 30, 2)).toBe(0); // never a "-0"
  });
  it('is nothing when a browser gives no measure', () => {
    expect(bodyShift(Number.NaN, 41, 30)).toBe(0);
    expect(bodyShift(17, undefined as unknown as number, 30)).toBe(0);
    expect(bodyShift(17, 41, 30, 0)).toBe(1);
  });
  it('a row\'s ink is brought to end on the line\'s edge, each row by its own last letter', () => {
    expect(inkShift(325, 325)).toBe(0);
    expect(inkShift(324.1, 325, 2)).toBe(1); // an s that stops 0.9 short of the edge: one right
    expect(inkShift(325.6, 325, 2)).toBe(-0.5); // a g that reaches 0.6 past it: half a pixel left
    expect(inkShift(324.1, 325, 3)).toBeCloseTo(1, 10);
    expect(inkShift(Number.NaN, 325, 2)).toBe(0);
  });
});

describe('the address: the build option, resolved against the page, never another host', () => {
  it('a relative option gives a socket address beside the page', () => {
    expect(counterUrl('./ascending', 'https://play.test/river-ninja/')).toBe('wss://play.test/river-ninja/ascending');
    expect(counterUrl('./ascending', 'https://play.test/river-ninja/?seed=4#top')).toBe('wss://play.test/river-ninja/ascending');
    expect(counterUrl('ascending', 'http://127.0.0.1:4173/game.html')).toBe('ws://127.0.0.1:4173/ascending');
  });
  it('no option: no address', () => {
    expect(counterUrl(undefined, 'https://play.test/river-ninja/')).toBeNull();
    expect(counterUrl('', 'https://play.test/river-ninja/')).toBeNull();
  });
  it('an option that would leave the page’s own origin is refused', () => {
    for (const other of ['https://elsewhere.test/ascending', '//elsewhere.test/ascending', 'wss://play.test/river-ninja/ascending',
      'http://play.test/river-ninja/ascending', 'https://play.test:8443/ascending', 'javascript:alert(1)', 'data:text/plain,1'])
      expect(counterUrl(other, 'https://play.test/river-ninja/')).toBeNull();
    expect(counterUrl('./ascending', 'file:///home/game.html')).toBeNull();
    expect(counterUrl('./ascending', 'not an address')).toBeNull();
  });
});

describe('AscendingCount', () => {
  it('opens nothing until the game runs, then one socket; the count it says is the line', () => {
    const { c, sockets, last, say } = rig();
    expect(sockets.length).toBe(0);
    c.start();
    c.start();
    expect(sockets.length).toBe(1);
    expect(c.count).toBeNull();
    last().onopen?.();
    say(last(), '12');
    expect(c.count).toBe(12);
    say(last(), '13');
    expect(c.count).toBe(13);
  });

  it('a message that is not a count changes nothing', () => {
    const { c, last, say } = rig();
    c.start();
    say(last(), '4');
    for (const odd of ['pong', '0', '1000000', 'four', '', 4]) say(last(), odd);
    expect(c.count).toBe(4);
  });

  it('sends the keep-alive word on its beat and nothing else', () => {
    const { c, last, say, pass } = rig();
    c.start();
    last().onopen?.();
    say(last(), '2');
    pass(PING_MS * 3 + 5);
    expect(last().sent).toEqual(['ping', 'ping', 'ping']);
  });

  it('a page not in view at the start waits until it is seen', () => {
    const { s, c, sockets, see } = rig();
    s.visible = false;
    c.start();
    expect(sockets.length).toBe(0);
    see(true);
    expect(sockets.length).toBe(1);
  });

  it('out of view for a short while keeps its place; for HIDDEN_MS it leaves, and comes back when seen', () => {
    const { c, sockets, last, say, see, pass } = rig();
    c.start();
    say(last(), '5');
    see(false);
    pass(HIDDEN_MS - 1);
    see(true);
    pass(HIDDEN_MS * 2);
    expect(sockets.length).toBe(1);
    expect(last().closed).toBe(false);
    expect(c.count).toBe(5);
    see(false);
    pass(HIDDEN_MS);
    expect(last().closed).toBe(true);
    expect(c.count).toBeNull();
    pass(3_600_000);
    expect(sockets.length).toBe(1); // nothing happens while hidden
    see(true);
    expect(sockets.length).toBe(2);
    say(last(), '6');
    expect(c.count).toBe(6);
  });

  it('a counter that never answers is asked FIRST_TRIES times, each wait longer, then only at the longest wait', () => {
    const { s, c, sockets, last, pass } = rig();
    c.start();
    const opened: number[] = [0];
    for (let i = 1; i < FIRST_TRIES; i++) {
      last().onerror?.();
      last().onclose?.(); // a browser fires both: one failure, not two
      expect(sockets.length).toBe(i);
      pass(RETRY_MS * 2 ** (i - 1) - 1);
      expect(sockets.length).toBe(i);
      pass(1);
      expect(sockets.length).toBe(i + 1);
      opened.push(s.t);
    }
    expect(opened).toEqual([0, RETRY_MS, RETRY_MS * 3]);
    // it has never answered: from here it is asked at the longest wait, and not for the last time
    for (let i = 0; i < 4; i++) {
      const n = sockets.length;
      last().onclose?.();
      pass(RETRY_MAX_MS - 1);
      expect(sockets.length).toBe(n);
      pass(1);
      expect(sockets.length).toBe(n + 1);
    }
    expect(c.count).toBeNull();
    s.random = 0; // the shortest wait a page can draw: three quarters of the longest
    const n = sockets.length;
    last().onclose?.();
    pass(RETRY_MAX_MS * 0.75 - 1);
    expect(sockets.length).toBe(n);
    pass(1);
    expect(sockets.length).toBe(n + 1);
  });

  it('a counter that is not there costs a page in view a bounded number of tries a day, and a page out of view none', () => {
    const { s, c, sockets, last, pass, see } = rig();
    s.random = 0; // every wait the shortest it can be
    c.start();
    const day = 24 * 3_600_000;
    for (const end = s.t + day; s.t < end; pass(1000)) if (!last().closed) last().onclose?.(); // each try refused within a second
    expect(sockets.length).toBeGreaterThan(FIRST_TRIES + 100); // it has not stopped asking
    expect(sockets.length).toBeLessThanOrEqual(FIRST_TRIES + Math.ceil(day / (RETRY_MAX_MS * 0.75)));
    see(false);
    const n = sockets.length;
    if (!last().closed) last().onclose?.();
    pass(day);
    expect(sockets.length).toBe(n);
    see(true); // back in view: asked again, once
    expect(sockets.length).toBe(n + 1);
    expect(c.count).toBeNull();
    // and when at last it answers, the line is there
    last().onmessage?.({ data: '5' });
    expect(c.count).toBe(5);
  });

  it('a page held up past ANSWER_MS does not throw away an answer that is waiting', () => {
    const { c, sockets, last, say, held, pass } = rig();
    c.start();
    last().onopen?.();
    held(ANSWER_MS * 1.5); // 15 s with the thread held; the answer arrived meanwhile and waits behind the late timer
    expect(last().closed).toBe(false);
    say(last(), '2');
    expect(c.count).toBe(2);
    pass(ANSWER_MS * 6);
    expect(sockets.length).toBe(1);
    expect(last().closed).toBe(false);
  });

  it('held up again and again, the page still hears the answer: the verdict takes ANSWER_LOOKS separate turns', () => {
    const { c, sockets, last, say, held } = rig();
    c.start();
    for (let i = 0; i < ANSWER_LOOKS - 1; i++) held(ANSWER_MS * 1.2); // nine long holds in a row, a late timer after each
    expect(last().closed).toBe(false);
    say(last(), '7');
    expect(c.count).toBe(7);
    expect(sockets.length).toBe(1);
    // and with no answer at all the limit is still a limit: the last look gives the socket up
    const silent = rig();
    silent.c.start();
    for (let i = 0; i < ANSWER_LOOKS - 1; i++) silent.held(ANSWER_MS * 1.2);
    expect(silent.last().closed).toBe(false);
    silent.held(ANSWER_MS * 1.2);
    expect(silent.last().closed).toBe(true);
    expect(silent.c.count).toBeNull();
  });

  it('a socket that opens and says no count within ANSWER_MS is closed and counts as a failure', () => {
    const { c, sockets, last, pass } = rig();
    c.start();
    last().onopen?.();
    pass(ANSWER_MS - 1);
    expect(sockets[0].closed).toBe(false);
    pass(1);
    expect(sockets[0].closed).toBe(true);
    expect(sockets.length).toBe(1);
    pass(RETRY_MS);
    expect(sockets.length).toBe(2);
  });

  it('where a socket cannot even be made, the same rule: the first tries, then the longest wait; no line, no throw', () => {
    const { s, c, sockets, pass } = rig({ refuse: true });
    expect(() => c.start()).not.toThrow();
    pass(RETRY_MS * 3);
    expect(s.asked).toBe(FIRST_TRIES);
    pass(RETRY_MAX_MS - 1);
    expect(s.asked).toBe(FIRST_TRIES);
    pass(1);
    expect(s.asked).toBe(FIRST_TRIES + 1);
    pass(24 * 3_600_000);
    expect(s.asked).toBe(FIRST_TRIES + 1 + 144);
    expect(sockets.length).toBe(0);
    expect(c.count).toBeNull();
  });

  it('a working socket that drops: the last count is held, the page rejoins after its own short wait', () => {
    const { s, c, sockets, last, say, pass } = rig();
    c.start();
    say(last(), '40');
    s.random = 0; // the shortest wait
    last().onclose?.();
    expect(c.count).toBe(40);
    pass(REJOIN_MS[0] - 1);
    expect(sockets.length).toBe(1);
    pass(1);
    expect(sockets.length).toBe(2);
    say(last(), '39');
    expect(c.count).toBe(39);
    s.random = 0.999999; // the longest
    last().onclose?.();
    pass(REJOIN_MS[1] - 100);
    expect(sockets.length).toBe(2);
    pass(100);
    expect(sockets.length).toBe(3);
  });

  it('a held count goes after HOLD_MS if the counter stays away; the page keeps asking, never faster than RETRY_MAX_MS allows', () => {
    const { s, c, sockets, last, say, pass } = rig();
    c.start();
    say(last(), '7');
    last().onclose?.();
    pass(REJOIN_MS[1]);
    expect(sockets.length).toBe(2);
    last().onclose?.();
    expect(c.count).toBe(7);
    pass(HOLD_MS);
    expect(c.count).toBeNull();
    // it answered once, so it is asked for as long as the page is in view: with ever longer waits, capped
    const gaps: number[] = [];
    for (let i = 0; i < 8; i++) {
      const n = sockets.length, from = s.t;
      last().onclose?.();
      for (let k = 0; k < 2000 && sockets.length === n; k++) pass(1000);
      expect(sockets.length).toBe(n + 1);
      gaps.push(s.t - from);
    }
    expect(gaps).toEqual([4, 8, 16, 20, 20, 20, 20, 20].map((x) => x * RETRY_MS));
    s.random = 0;
    const n = sockets.length;
    last().onclose?.();
    pass(RETRY_MAX_MS * 0.75 - 1);
    expect(sockets.length).toBe(n);
    pass(1);
    expect(sockets.length).toBe(n + 1);
  });

  it('coming back into view does not jump a wait that a failure set', () => {
    const { c, sockets, last, see, pass } = rig();
    c.start();
    last().onclose?.();
    see(false);
    pass(1000);
    see(true);
    expect(sockets.length).toBe(1);
    pass(RETRY_MS - 1000);
    expect(sockets.length).toBe(2);
  });

  it('stop closes the socket and nothing opens again', () => {
    const { c, sockets, last, say, see, pass, timers } = rig();
    c.start();
    say(last(), '3');
    c.stop();
    expect(last().closed).toBe(true);
    expect(c.count).toBeNull();
    expect(timers.length).toBe(0);
    see(false);
    see(true);
    pass(3_600_000);
    expect(sockets.length).toBe(1);
  });

  it('no timer outlives a page that stops or leaves: while it waits for an answer, between tries, out of view', () => {
    const waiting = rig();
    waiting.c.start();
    waiting.pass(ANSWER_MS * 0.35); // some looks in
    expect(waiting.timers.length).toBe(1);
    waiting.c.stop();
    expect(waiting.timers.length).toBe(0);
    const between = rig();
    between.c.start();
    for (let i = 0; i < FIRST_TRIES + 1; i++) { between.last().onclose?.(); between.pass(RETRY_MAX_MS * 2); }
    between.last().onclose?.(); // waiting out the longest wait
    expect(between.timers.length).toBe(1);
    between.c.stop();
    expect(between.timers.length).toBe(0);
    const hidden = rig();
    hidden.c.start();
    hidden.see(false);
    hidden.pass(HIDDEN_MS); // given up unanswered, or left: either way the socket is closed and nothing is set
    expect(hidden.last().closed).toBe(true);
    expect(hidden.timers.length).toBe(0);
  });
});
