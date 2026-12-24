import { describe, expect, it } from 'vitest';
import { LEASH_STRETCH, LeashStretch, outOfAnswer } from './leashStretch';

const BASE = 14; // a heavy's guard leash

describe('struck from beyond his leash, he comes', () => {
  it('unstruck, his leash is his own', () => {
    const s = new LeashStretch();
    expect(s.leash(0, BASE)).toBe(BASE);
    expect(s.stretched(0)).toBe(false);
  });

  it('a blow from inside his leash counts and stretches nothing', () => {
    const s = new LeashStretch();
    expect(s.struck(1, BASE - 0.1, BASE)).toBe(true);
    expect(s.struck(1, BASE, BASE)).toBe(true); // (on the leash's end is inside it)
    expect(s.leash(1.1, BASE)).toBe(BASE);
  });

  it('a blow from beyond his leash counts, and for 6 s his leash is twice as long', () => {
    const s = new LeashStretch();
    expect(s.struck(10, BASE + 0.1, BASE)).toBe(true);
    expect(s.leash(10, BASE)).toBe(BASE * LEASH_STRETCH.factor);
    expect(s.leash(10 + LEASH_STRETCH.after - 0.01, BASE)).toBe(BASE * LEASH_STRETCH.factor);
    expect(s.leash(10 + LEASH_STRETCH.after, BASE)).toBe(BASE);
  });

  it('every such blow begins the 6 s again; a blow from inside does not', () => {
    const s = new LeashStretch();
    s.struck(0, 20, BASE);
    s.struck(5, 20, BASE);
    expect(s.stretched(10.9)).toBe(true);
    expect(s.stretched(11)).toBe(false);
    const t = new LeashStretch();
    t.struck(0, 20, BASE);
    t.struck(5, 3, BASE);
    expect(t.stretched(5.9)).toBe(true);
    expect(t.stretched(6)).toBe(false);
  });

  it('a blow from beyond the stretched leash costs him nothing and stretches nothing', () => {
    const s = new LeashStretch();
    expect(outOfAnswer(BASE * 2, BASE)).toBe(false);
    expect(outOfAnswer(BASE * 2 + 0.1, BASE)).toBe(true);
    expect(s.struck(0, BASE * 2 + 0.1, BASE)).toBe(false);
    expect(s.stretched(0.1)).toBe(false);
    // (nor does it keep a stretch alive that an earlier blow began)
    s.struck(1, 20, BASE);
    expect(s.struck(6, 40, BASE)).toBe(false);
    expect(s.stretched(6.9)).toBe(true);
    expect(s.stretched(7)).toBe(false);
  });

  it('his reach counts: a player a step past the stretched leash, in front of a guard at its end, can be answered, so his blows land', () => {
    const REACH = 3.5;
    const s = new LeashStretch();
    // (without a reach given, a step past twice the leash is out of answer, as before)
    expect(outOfAnswer(BASE * 2 + 1, BASE)).toBe(true);
    expect(outOfAnswer(BASE * 2 + 1, BASE, REACH)).toBe(false);
    expect(s.struck(0, BASE * 2 + 1, BASE, REACH)).toBe(true);
    expect(s.stretched(0.1)).toBe(true);
    // (beyond his reach from the leash's end nothing of his answers)
    expect(outOfAnswer(BASE * 2 + REACH + 0.1, BASE, REACH)).toBe(true);
    expect(s.struck(1, BASE * 2 + REACH + 0.1, BASE, REACH)).toBe(false);
  });

  it('put back, there is no stretch', () => {
    const s = new LeashStretch();
    s.struck(0, 20, BASE);
    s.reset();
    expect(s.leash(0.1, BASE)).toBe(BASE);
  });

  it('each guard has his own: one struck does not stretch another', () => {
    const a = new LeashStretch(), b = new LeashStretch();
    a.struck(0, 20, BASE);
    expect(a.stretched(1)).toBe(true);
    expect(b.stretched(1)).toBe(false);
  });
});
