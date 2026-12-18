// A2 (Sol review of Part A): a dive whose ring MISSED the heavy must not suppress a later dive from the same origin.
import { describe, expect, it } from 'vitest';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

describe('S3 — a missed dive does not block a later one from the same origin', () => {
  it('a dropStart whose ring misses, > 1.5 s later one from the SAME origin that covers it → it evades', () => {
    const w = setup([spawn(301, at(0, 0, 16), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0];
    alertOn(w, h as never);
    w.run(0.5);
    const origin = { x: 3, y: 6, z: 12 };
    w.sim.events.emit('dropStart', { ownerId: w.player.id, from: origin, to: { x: 9, y: 0, z: 12 }, duration: 0.35, radius: 2.2 });
    w.step();
    expect(h.debug().evading).toBe(false); // its ring misses
    w.run(1.6);
    expect(h.debug().action).toBe('none'); // still walking in (no committed strike)
    w.sim.events.emit('dropStart', { ownerId: w.player.id, from: origin, to: { ...h.pos }, duration: 0.35, radius: 2.2 });
    w.step();
    expect(h.debug().evading).toBe(true);
  });
});
