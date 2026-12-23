import { describe, expect, it } from 'vitest';
import { EventBus } from './events';

// The bus every rule of the game listens on. These rows pin what it does TODAY, the risky parts included ("today:" in a
// title marks behaviour that is pinned, not endorsed): a change to any of them reaches every listener in the game.

interface Ev {
  hit: { n: number };
  gate: { n: number };
}

function setup() {
  const bus = new EventBus<Ev>();
  const log: string[] = [];
  /** A listener that writes `name` + the payload's number. */
  const say = (name: string) => (e: { n: number }) => void log.push(`${name}${e.n}`);
  return { bus, log, say };
}

/** What the bus holds. No public count exists, so this row alone reads the private fields. */
function held(bus: EventBus<Ev>): { types: number; typed: number; any: number } {
  const b = bus as unknown as { handlers: Map<string, Set<unknown>>; anyHandlers: Set<unknown> };
  let typed = 0;
  for (const set of b.handlers.values()) typed += set.size;
  return { types: b.handlers.size, typed, any: b.anyHandlers.size };
}

describe('EventBus: 1. order', () => {
  it('calls listeners in the order they were added, on every emit', () => {
    const { bus, log, say } = setup();
    bus.on('hit', say('c'));
    bus.on('hit', say('a'));
    bus.on('hit', say('b'));
    bus.emit('hit', { n: 1 });
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['c1', 'a1', 'b1', 'c2', 'a2', 'b2']);
  });

  it('calls onAny listeners after all listeners of the type, in their own order, even when they were added first', () => {
    const { bus, log, say } = setup();
    bus.onAny((type, e) => void log.push(`any1:${type}${e.n}`));
    bus.on('hit', say('a'));
    bus.onAny((type, e) => void log.push(`any2:${type}${e.n}`));
    bus.on('hit', say('b'));
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['a1', 'b1', 'any1:hit1', 'any2:hit1']);
  });

  it('puts a listener that was removed and added again last', () => {
    const { bus, log, say } = setup();
    const a = say('a');
    const offA = bus.on('hit', a);
    bus.on('hit', say('b'));
    offA();
    bus.on('hit', a);
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['b1', 'a1']);
  });
});

describe('EventBus: 2. removing', () => {
  it('removes exactly its own listener; a second call does nothing', () => {
    const { bus, log, say } = setup();
    bus.on('hit', say('a'));
    const offB = bus.on('hit', say('b'));
    bus.on('hit', say('c'));
    bus.on('gate', say('g'));
    offB();
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['a1', 'c1']);
    offB();
    bus.emit('hit', { n: 2 });
    bus.emit('gate', { n: 3 });
    expect(log).toEqual(['a1', 'c1', 'a2', 'c2', 'g3']);
  });

  it('removes one function from one type only, when it listens to two', () => {
    const { bus, log, say } = setup();
    const both = say('x');
    const offHit = bus.on('hit', both);
    bus.on('gate', both);
    offHit();
    bus.emit('hit', { n: 1 });
    bus.emit('gate', { n: 2 });
    expect(log).toEqual(['x2']);
  });

  it('does the same for onAny', () => {
    const { bus, log } = setup();
    const off = bus.onAny(() => void log.push('any1'));
    bus.onAny(() => void log.push('any2'));
    off();
    off();
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['any2']);
  });

  it('today: the same function added twice is one listener, and either returned function removes it', () => {
    const { bus, log, say } = setup();
    const a = say('a');
    const off1 = bus.on('hit', a);
    bus.on('hit', a);
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['a1']);
    off1();
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['a1']);
  });

  it('today: a stale second call does remove the listener if the same function was added again since', () => {
    const { bus, log, say } = setup();
    const a = say('a');
    const stale = bus.on('hit', a);
    stale();
    bus.on('hit', a);
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['a1']);
    stale();
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['a1']);
  });
});

describe('EventBus: 3. a listener that removes itself while it is called', () => {
  it.each(['first', 'middle', 'last'] as const)('the %s one: the others still get the event, each once', (place) => {
    const { bus, log, say } = setup();
    const addSelf = () => {
      const off: () => void = bus.on('hit', (e) => {
        log.push(`self${e.n}`);
        off();
      });
    };
    if (place === 'first') addSelf();
    bus.on('hit', say('a'));
    if (place === 'middle') addSelf();
    bus.on('hit', say('b'));
    if (place === 'last') addSelf();
    bus.emit('hit', { n: 1 });
    const want = { first: ['self1', 'a1', 'b1'], middle: ['a1', 'self1', 'b1'], last: ['a1', 'b1', 'self1'] }[place];
    expect(log).toEqual(want);
    log.length = 0;
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['a2', 'b2']);
  });

  it('several in a row that all remove themselves are each called once', () => {
    const { bus, log, say } = setup();
    for (const name of ['p', 'q', 'r']) {
      const off: () => void = bus.on('hit', (e) => {
        log.push(`${name}${e.n}`);
        off();
      });
    }
    bus.on('hit', say('z'));
    bus.emit('hit', { n: 1 });
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['p1', 'q1', 'r1', 'z1', 'z2']);
  });
});

describe('EventBus: 4. a listener that removes another', () => {
  it('one after it: that one does not get this event any more; the rest do, once', () => {
    const { bus, log, say } = setup();
    let offB = (): void => {};
    bus.on('hit', (e) => {
      log.push(`a${e.n}`);
      offB();
    });
    offB = bus.on('hit', say('b'));
    bus.on('hit', say('c'));
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['a1', 'c1']);
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['a1', 'c1', 'a2', 'c2']);
  });

  it('one before it: that one had this event already and misses the next; nobody is skipped', () => {
    const { bus, log, say } = setup();
    const offA = bus.on('hit', say('a'));
    bus.on('hit', (e) => {
      log.push(`b${e.n}`);
      offA();
    });
    bus.on('hit', say('c'));
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['a1', 'b1', 'c1']);
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['a1', 'b1', 'c1', 'b2', 'c2']);
  });
});

describe('EventBus: 5. a listener that adds one during an emit', () => {
  it('today: the new one gets the SAME event, after all the others, and every later one once', () => {
    const { bus, log, say } = setup();
    let added = false;
    bus.on('hit', (e) => {
      log.push(`a${e.n}`);
      if (added) return;
      added = true;
      bus.on('hit', say('new'));
    });
    bus.on('hit', say('b'));
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['a1', 'b1', 'new1']);
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['a1', 'b1', 'new1', 'a2', 'b2', 'new2']);
  });

  it('today: a listener that removes and re-adds itself is called again in the same emit, for as long as it does so', () => {
    const { bus, log } = setup();
    const CAP = 3; // (without a stop of its own this would never return)
    let calls = 0;
    let off = (): void => {};
    const again = (e: { n: number }): void => {
      log.push(`again${e.n}`);
      if (++calls >= CAP) return;
      off();
      off = bus.on('hit', again);
    };
    off = bus.on('hit', again);
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['again1', 'again1', 'again1']);
  });

  it('today: an onAny added by a listener of the type gets this event; a listener of the type added by an onAny does not', () => {
    const { bus, log, say } = setup();
    let offFirst = (): void => {};
    offFirst = bus.on('hit', () => {
      offFirst();
      const offAny: () => void = bus.onAny((_type, e) => {
        log.push(`any${e.n}`);
        offAny();
        bus.on('hit', say('late'));
      });
    });
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['any1']);
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['any1', 'late2']);
  });
});

describe('EventBus: 6. an emit inside an emit', () => {
  it('of the same type: the inner one reaches everyone first, then the outer one goes on; nobody misses either', () => {
    const { bus, log, say } = setup();
    bus.on('hit', say('a'));
    bus.on('hit', (e) => {
      log.push(`b${e.n}`);
      if (e.n === 1) bus.emit('hit', { n: 2 });
    });
    bus.on('hit', say('c'));
    bus.emit('hit', { n: 1 });
    // c hears 2 BEFORE 1
    expect(log).toEqual(['a1', 'b1', 'a2', 'b2', 'c2', 'c1']);
  });

  it('of another type: delivered whole at once, in the middle of the outer one; onAny hears the inner one first', () => {
    const { bus, log, say } = setup();
    bus.onAny((type, e) => void log.push(`any:${type}${e.n}`));
    bus.on('hit', say('hitA'));
    bus.on('hit', (e) => bus.emit('gate', { n: e.n + 10 }));
    bus.on('hit', say('hitC'));
    bus.on('gate', say('gateA'));
    bus.on('gate', say('gateB'));
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['hitA1', 'gateA11', 'gateB11', 'any:gate11', 'hitC1', 'any:hit1']);
  });

  it('a listener removed inside the inner emit does not get the rest of the outer one', () => {
    const { bus, log, say } = setup();
    let offLast = (): void => {};
    bus.on('hit', () => bus.emit('gate', { n: 2 }));
    bus.on('hit', say('b'));
    offLast = bus.on('hit', say('last'));
    bus.on('gate', () => offLast());
    bus.emit('hit', { n: 1 });
    expect(log).toEqual(['b1']);
  });
});

describe('EventBus: 7. a listener that throws', () => {
  it('everyone still gets the event, onAny too; then the error leaves emit', () => {
    const { bus, log, say } = setup();
    let broken = true;
    bus.on('hit', say('a'));
    bus.on('hit', () => {
      if (broken) throw new Error('listener broke');
    });
    bus.on('hit', say('c'));
    bus.onAny((type, e) => void log.push(`any:${type}${e.n}`));
    expect(() => bus.emit('hit', { n: 1 })).toThrow('listener broke');
    expect(log).toEqual(['a1', 'c1', 'any:hit1']);
    // the bus itself is not damaged: the next emit reaches everyone once
    broken = false;
    bus.emit('hit', { n: 2 });
    expect(log).toEqual(['a1', 'c1', 'any:hit1', 'a2', 'c2', 'any:hit2']);
  });

  it('a throw inside an inner emit costs neither emit a listener', () => {
    const { bus, log, say } = setup();
    bus.on('hit', say('a'));
    bus.on('hit', () => bus.emit('gate', { n: 2 }));
    bus.on('hit', say('c'));
    bus.on('gate', () => {
      throw new Error('inner broke');
    });
    bus.on('gate', say('g'));
    expect(() => bus.emit('hit', { n: 1 })).toThrow('inner broke');
    expect(log).toEqual(['a1', 'g2', 'c1']);
  });

  it('of several errors the first one leaves emit, whatever it is', () => {
    const { bus, log, say } = setup();
    bus.on('hit', () => {
      throw undefined;
    });
    bus.on('hit', () => {
      throw new Error('second');
    });
    bus.on('hit', say('c'));
    let caught: unknown = 'nothing';
    try {
      bus.emit('hit', { n: 1 });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeUndefined();
    expect(log).toEqual(['c1']);
  });
});

describe('EventBus: 8. nothing is held once all are removed', () => {
  const N = 1000;

  it('N listeners added, then all removed', () => {
    const { bus, log, say } = setup();
    const offs: (() => void)[] = [];
    for (let i = 0; i < N; i++) offs.push(bus.on('hit', say('x')), bus.onAny(() => void log.push('any')));
    expect(held(bus)).toEqual({ types: 1, typed: N, any: N }); // (the count does see them)
    for (const off of offs) off();
    // the one empty set per event type stays: bounded by the number of types
    expect(held(bus)).toEqual({ types: 1, typed: 0, any: 0 });
    bus.emit('hit', { n: 1 });
    expect(log).toEqual([]);
  });

  it('N times add one, emit, remove it: never more than the one', () => {
    const { bus, log, say } = setup();
    let most = 0;
    for (let i = 0; i < N; i++) {
      const off = bus.on('hit', say('x'));
      const offAny = bus.onAny(() => {});
      bus.emit('hit', { n: i });
      const h = held(bus);
      most = Math.max(most, h.typed, h.any);
      off();
      offAny();
    }
    expect(most).toBe(1);
    expect(log).toHaveLength(N);
    expect(held(bus)).toEqual({ types: 1, typed: 0, any: 0 });
  });

  it('clear() drops everything at once', () => {
    const { bus, log, say } = setup();
    bus.on('hit', say('a'));
    bus.on('gate', say('g'));
    bus.onAny(() => void log.push('any'));
    bus.clear();
    expect(held(bus)).toEqual({ types: 0, typed: 0, any: 0 });
    bus.emit('hit', { n: 1 });
    bus.emit('gate', { n: 2 });
    expect(log).toEqual([]);
  });
});
