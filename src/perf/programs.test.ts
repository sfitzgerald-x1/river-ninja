import { describe, expect, it } from 'vitest';
import { Probe } from './probe';
import { buildReport } from './report';
import { DrawPrograms, ProgramFrames } from './programs';

// Programs stand in for three's WebGLProgram: identity matters, the key is a field.
const prog = (key: string, type = 'MeshDepthMaterial') => ({ cacheKey: key, type, name: '' });
const A = prog('a');
const B = prog('b');
const C = prog('c');
const D = prog('d');

describe('new programs are found by identity, not by cache growth', () => {
  it("eviction and creation in the same frame: [A,B] → [B,C] creates C (growth 0); [A,B] → [B,C,D] creates C and D (growth 1)", () => {
    const f = new ProgramFrames();
    expect(f.next([A, B])).toBeNull(); // the first frame only records the cache
    expect(f.next([B, C])).toEqual({ created: [{ key: 'c', label: 'MeshDepthMaterial' }], net: 0 });
    const g = new ProgramFrames();
    g.next([A, B]);
    expect(g.next([B, C, D])).toEqual({ created: [{ key: 'c', label: 'MeshDepthMaterial' }, { key: 'd', label: 'MeshDepthMaterial' }], net: 1 });
  });
  it('an unchanged cache creates nothing (and allocates nothing: the same frozen result)', () => {
    const f = new ProgramFrames();
    f.next([A, B]);
    const r1 = f.next([A, B]);
    const r2 = f.next([A, B]);
    expect(r1).toEqual({ created: [], net: 0 });
    expect(r2).toBe(r1);
  });
  it('the probe reports the created program and the net growth separately, through endFrame', () => {
    const p = new Probe(64);
    const frame = (programs: unknown[]) => {
      p.endFrame(16, { programs, memory: { textures: 0 } });
    };
    frame([A, B]);
    frame([B, C]); // the reviewer's case: evict A, create C, cache length unchanged
    frame([B, C, D]);
    const ev = p.events.filter((e) => e.kind === 'program');
    expect(ev.map((e) => [e.added, e.net, e.keys])).toEqual([
      [1, 0, ['c']],
      [1, 1, ['d']],
    ]);
  });
});

describe('draw-time attribution: the key and the object that drew it, recorded together', () => {
  it('records a program the first time a draw uses it, once, with who drew it; cached programs are not a draw', () => {
    const d = new DrawPrograms();
    d.beginRender([A, B]);
    d.afterDraw(A, () => 'tree [MeshLambertMaterial]'); // already in the cache: not created by this draw
    d.afterDraw(C, () => 'Scene>Group>CherryBlossom_5-near [MeshDepthMaterial, shadow pass] instanced×3');
    d.afterDraw(C, () => 'another user');
    expect(d.created()).toEqual([{ key: 'c', label: 'MeshDepthMaterial', object: 'Scene>Group>CherryBlossom_5-near [MeshDepthMaterial, shadow pass] instanced×3' }]);
    expect(d.createdPrograms()).toEqual([C]);
  });
  it('a program evicted and recreated with the same key is a new object, caught again; the next render starts empty', () => {
    const d = new DrawPrograms();
    d.beginRender([A, B]);
    const again = prog('a'); // A evicted, recreated: same key, new program
    d.beginRender([B]);
    expect(d.created()).toEqual([]);
    d.afterDraw(again, () => 'bark');
    expect(d.created().map((c) => [c.key, c.object])).toEqual([['a', 'bark']]);
  });
  it('the who() callback runs only for a created program (no per-draw string building)', () => {
    const d = new DrawPrograms();
    d.beginRender([A]);
    let calls = 0;
    for (let i = 0; i < 100; i++) d.afterDraw(A, () => String(++calls));
    expect(calls).toBe(0);
  });
});

describe('the window report: created programs and the NET cache change (evictions in any frame counted)', () => {
  const run = (caches: unknown[][]) => {
    const p = new Probe(64);
    for (const programs of caches) p.endFrame(16, { programs, memory: { textures: 0 } });
    // the window: every frame after the first (the cache just before it is the first frame's)
    return buildReport(p, 1, caches.length, 'test', () => '');
  };
  it("[A,B] → [B] → [B,C]: one creation, net change 0 (the eviction-only frame counts)", () => {
    expect(run([[A, B], [B], [B, C]]).programs).toEqual({ created: 1, net: 0 });
  });
  it('[A,B] → [B,C,D]: two creations, net +1', () => {
    expect(run([[A, B], [B, C, D]]).programs).toEqual({ created: 2, net: 1 });
  });
  it('[A,B] → [B,C]: one creation, net 0; nothing changing: 0 / 0', () => {
    expect(run([[A, B], [B, C]]).programs).toEqual({ created: 1, net: 0 });
    expect(run([[A, B], [A, B], [A, B]]).programs).toEqual({ created: 0, net: 0 });
  });
});

describe('the net baseline survives a window longer than the ring', () => {
  it('[A] before the window, then [A,B] for a full ring (36,000 frames, 10 min at 60 fps): net +1 with the baseline taken at window open; unknown (not 0) without it', () => {
    const p = new Probe(); // the page's default capacity
    expect(p.capacity).toBe(36_000);
    p.endFrame(16, { programs: [A], memory: { textures: 0 } });
    const from = p.count;
    const before = p.lastProgramCount; // read when the window opens
    expect(before).toBe(1);
    for (let i = 0; i < p.capacity; i++) p.endFrame(16, { programs: [A, B], memory: { textures: 0 } });
    const to = p.count;
    expect(buildReport(p, from, to, 'long', () => '', 2, before).programs).toEqual({ created: 1, net: 1 });
    // the pre-window frame's ring slot has been overwritten: without the baseline the net change is unknown, never a wrong 0
    expect(buildReport(p, from, to, 'long', () => '').programs.net).toBeNull();
  });
});
