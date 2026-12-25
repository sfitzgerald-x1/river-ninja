import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { sendUsed } from './sendUsed';

describe('sendUsed', () => {
  it('marks exactly the pieces drawn, also when the list grows, shrinks or was never sent', () => {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 100), a = mesh.instanceMatrix, v = a.version;
    for (const n of [3, 80, 12, 100]) {
      sendUsed(a, n);
      expect(a.updateRanges).toEqual([{ start: 0, count: 16 * n }]);
    }
    expect(a.version).toBe(v + 4);
  });

  it('keeps one range for each buffer, whatever three.js did to it in between', () => {
    const [a, b] = [1, 2].map(() => new T.InstancedBufferAttribute(new Float32Array(300), 3));
    sendUsed(a, 10);
    sendUsed(b, 20);
    const kept = a.updateRanges[0];
    kept.start = 7; // (its merging writes into them)
    a.clearUpdateRanges();
    sendUsed(a, 4);
    expect(a.updateRanges[0]).toBe(kept);
    expect([a.updateRanges, b.updateRanges]).toEqual([[{ start: 0, count: 12 }], [{ start: 0, count: 60 }]]);
  });
});
