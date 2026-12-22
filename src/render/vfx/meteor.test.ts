import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { METEOR_SLACK, MeteorTell } from './meteor';
import { Stamp, type Batch } from './ink';

function recorder() {
  const stamps: { m: T.Matrix4; color: T.Color; alpha: number; tile: number }[] = [];
  const batch = { add: (m: T.Matrix4, color: T.Color, alpha: number, tile: number) => { stamps.push({ m: m.clone(), color: color.clone(), alpha, tile }); return 0; } };
  return { stamps, batch: batch as unknown as Batch };
}
const camera = new T.PerspectiveCamera();
// A 5 × 3 m top at 4.7 m.
const box = { min: { x: 10, y: 4.7, z: -2 }, max: { x: 15, y: 4.7, z: 1 } };
const meteor = { ownerId: 7, kind: 'meteor' as const, a: { x: 12.5, y: 4.7, z: -0.5 }, box, from: { x: 0, y: 9, z: 0 }, duration: 1, startTime: 3 };
const isFlat = (m: T.Matrix4) => Math.abs(new T.Vector3().setFromMatrixColumn(m, 2).normalize().y) > 0.9;
const corners = (m: T.Matrix4) => [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => new T.Vector3(u, v, 0).applyMatrix4(m));
/** Distance (XZ) from the footprint (0 inside it). */
const outside = (x: number, z: number) => Math.hypot(Math.max(box.min.x - x, 0, x - box.max.x), Math.max(box.min.z - z, 0, z - box.max.z));
const soot = new T.Color('#240f17'), gold = new T.Color('#ffbd42');
const same = (a: T.Color, b: T.Color) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.02;
const mark = (k: number) => {
  const tell = new MeteorTell(), { stamps, batch } = recorder();
  expect(tell.begin(meteor, 0)).toBe(true);
  tell.drawMark(3 + k, k, camera, batch);
  return stamps;
};

describe('the meteor mark', () => {
  it('is a warning, never the fire\'s colours: no scarlet or orange on it until the blast (it cannot burn yet)', () => {
    const scarlet = new T.Color('#e3310b'), orange = new T.Color('#ff6721');
    const fire = (c: T.Color) => {
      const k = (c.g - scarlet.g) / (orange.g - scarlet.g), on = scarlet.clone().lerp(orange, Math.min(1, Math.max(0, k)));
      return k >= -0.05 && k <= 1.05 && Math.abs(c.r - on.r) + Math.abs(c.g - on.g) + Math.abs(c.b - on.b) < 0.05;
    };
    for (const k of [0.05, 0.3, 0.6, 0.8]) expect(mark(k).filter(s => fire(s.color)), `k ${k}`).toHaveLength(0);
  });
  it('covers the top\'s footprint for its warning: the edge inked all round, nothing on the top past the slack', () => {
    for (const k of [0.2, 0.6, 0.95]) {
      const stamps = mark(k);
      for (const s of stamps) if (isFlat(s.m)) for (const c of corners(s.m)) expect(outside(c.x, c.z)).toBeLessThanOrEqual(METEOR_SLACK + 1e-6);
      const bases = stamps.filter(s => s.tile === Stamp.Stroke && same(s.color, soot)).map(s => s.m.clone().invert());
      const inked = (x: number, z: number) => bases.some(inv => {
        const l = new T.Vector3(x, 4.75, z).applyMatrix4(inv);
        return Math.abs(l.x) <= 0.5 && Math.abs(l.y) <= 0.5 * 0.89;
      });
      for (let i = 0; i <= 20; i++) {
        const x = 10 + 5 * i / 20, z = -2 + 3 * i / 20;
        expect(inked(x, -2) && inked(x, 1), `x ${x}`).toBe(true);
        expect(inked(10, z) && inked(15, z), `z ${z}`).toBe(true);
      }
    }
  });
  it('builds toward impact: ink seeps in, embers gather, the gold accent and a heart glow brighten at the end', () => {
    const seep = (stamps: ReturnType<typeof mark>) => Math.max(...stamps.filter(s => s.tile === Stamp.Stroke && !same(s.color, soot) && !same(s.color, gold))
      .map(s => new T.Vector3().setFromMatrixColumn(s.m, 1).length()));
    const embers = (stamps: ReturnType<typeof mark>) => stamps.filter(s => s.tile === Stamp.Bead).length;
    const accent = (stamps: ReturnType<typeof mark>) => Math.max(...stamps.filter(s => same(s.color, gold) && s.tile === Stamp.Stroke)
      .map(s => new T.Vector3().setFromMatrixColumn(s.m, 1).length()));
    const glow = (stamps: ReturnType<typeof mark>) => stamps.filter(s => s.tile === Stamp.Mist).length;
    const a = mark(0.2), b = mark(0.6), c = mark(0.95);
    expect(seep(b)).toBeGreaterThan(seep(a) + 0.3);
    expect(embers(c)).toBeGreaterThan(embers(a));
    expect(accent(c)).toBeGreaterThan(accent(b));
    expect(glow(a) + glow(b)).toBe(0); expect(glow(c)).toBe(1);
  });
  it('announced (litEvent): its blast waits for lit() past its duration, then lands on it; without litEvent the clock, as before', () => {
    const t = new MeteorTell();
    expect(t.begin({ ...meteor, litEvent: true, tellId: 4 }, 0)).toBe(true);
    expect(t.progress(3.9)).toBeCloseTo(0.9, 6);
    expect(t.progress(4.5)).toBeLessThan(1); // past its duration: still the warning
    t.lit(4.6);
    expect(t.progress(4.6)).toBeGreaterThanOrEqual(1); // the blast lands on its event
    expect(t.progress(5.1)).toBeCloseTo(1.5, 6); // and its burn runs from there
    const c = new MeteorTell(); c.begin(meteor, 0);
    expect(c.progress(4)).toBeCloseTo(1, 6);
  });
  it('is a meteor tell only, and needs its footprint', () => {
    const tell = new MeteorTell();
    expect(tell.begin({ ...meteor, kind: 'fireRing' }, 0)).toBe(false);
    expect(tell.begin({ ...meteor, box: undefined }, 0)).toBe(false);
    expect(tell.begin(meteor, 0)).toBe(true); expect(tell.progress(3.5)).toBeCloseTo(0.5);
  });
});

describe('the meteor impact', () => {
  it('flashes gold at once and is gone in a third of a second; its splash stays on the top; flame bursts off it', () => {
    const at = (age: number) => {
      const tell = new MeteorTell(), { stamps, batch } = recorder();
      tell.begin(meteor, 0); tell.drawImpact(age, camera, batch);
      return stamps;
    };
    expect(at(0.02).filter(s => s.tile === Stamp.Star)).toHaveLength(1);
    expect(at(0.4).filter(s => s.tile === Stamp.Star)).toHaveLength(0);
    for (const s of at(0.1)) if (isFlat(s.m)) for (const c of corners(s.m)) expect(outside(c.x, c.z)).toBeLessThanOrEqual(1e-6);
    expect(at(0.1).filter(s => s.tile === Stamp.Rise).length).toBeGreaterThanOrEqual(9);
  });
});

describe('the struck top burning', () => {
  const burn = (age: number, burnFor = 3) => {
    const tell = new MeteorTell(), { stamps, batch } = recorder();
    tell.begin({ ...meteor, burnFor }, 0); tell.drawBurn(age, 4 + age, camera, batch);
    return stamps;
  };
  it('burns over exactly its box: nothing on the top more than 0.1 m past its rim, its whole rectangle washed (corners too)', () => {
    const stamps = burn(1);
    for (const s of stamps) if (isFlat(s.m)) for (const c of corners(s.m)) expect(outside(c.x, c.z)).toBeLessThanOrEqual(0.1 + 1e-6);
    const wash = stamps.filter(s => s.tile === Stamp.Stroke && !same(s.color, soot)).map(s => s.m.clone().invert());
    for (const [x, z] of [[10.2, -1.8], [14.8, -1.8], [10.2, 0.8], [14.8, 0.8], [12.5, -0.5]]) {
      expect(wash.some(inv => { const l = new T.Vector3(x, 4.74, z).applyMatrix4(inv); return Math.abs(l.x) <= 0.5 && Math.abs(l.y) <= 0.5; }), `${x},${z}`).toBe(true);
    }
    // Tongues spread over it (inside its footprint), not a disc of them round its middle.
    const tongues = stamps.filter(s => s.tile === Stamp.Rise).map(s => new T.Vector3().setFromMatrixPosition(s.m));
    expect(tongues.length).toBeGreaterThanOrEqual(12);
    for (const p of tongues) expect(outside(p.x, p.z)).toBe(0);
    expect(Math.max(...tongues.map(p => p.x)) - Math.min(...tongues.map(p => p.x))).toBeGreaterThan(3);
  });
  it('low fire looks low: with hurtHeight 0.6 no tongue of its burn stands taller than it hurts (the impact stays tall)', () => {
    let tongues = 0;
    for (const age of [0.7, 1, 1.7, 2.3]) {
      const tell = new MeteorTell(), { stamps, batch } = recorder();
      tell.begin({ ...meteor, burnFor: 3, hurtHeight: 0.6 }, 0); tell.drawBurn(age, 4 + age, camera, batch);
      for (const s of stamps) {
        if (s.tile !== Stamp.Rise) continue;
        const h = new T.Vector3().setFromMatrixColumn(s.m, 1).length(), w = new T.Vector3().setFromMatrixColumn(s.m, 0).length();
        if (h < 1.5 * w) continue; // a round ember (Bead shares the tile), not a tongue
        tongues++;
        expect(s.m.elements[13] + h / 2 - 4.7).toBeLessThanOrEqual(0.6 + 0.1);
      }
    }
    expect(tongues).toBeGreaterThan(20);
  });
  it('catches for its 0.5 s grace after the blast (rim and a deep-red line, no warm wash, no tongues), then burns, fading out; none without burnFor', () => {
    const tall = (x: { m: T.Matrix4 }) => new T.Vector3().setFromMatrixColumn(x.m, 1).length() > 1.5 * new T.Vector3().setFromMatrixColumn(x.m, 0).length();
    const alpha = (s: ReturnType<typeof burn>) => Math.max(0, ...s.filter(x => x.tile === Stamp.Rise && tall(x)).map(x => x.alpha));
    const warm = (s: ReturnType<typeof burn>) => s.filter(x => x.tile === Stamp.Stroke && !same(x.color, soot) && x.color.g > 0.15).length;
    for (const age of [0.05, 0.3, 0.45]) {
      const s = burn(age);
      expect(s.filter(x => x.tile === Stamp.Rise && tall(x))).toHaveLength(0); // no tongues
      expect(warm(s)).toBe(0); // no fire's wash (the deep-red line is not it)
      expect(s.filter(x => x.tile === Stamp.Stroke).length).toBeGreaterThan(4); // its rim
    }
    expect(alpha(burn(0.6))).toBeLessThan(alpha(burn(1))); // catching fire
    expect(alpha(burn(2.8))).toBeLessThan(alpha(burn(1)));
    expect(burn(3.01)).toHaveLength(0);
    expect(burn(1, 0)).toHaveLength(0);
    const tell = new MeteorTell(); tell.begin({ ...meteor, burnFor: 3 }, 0);
    expect(tell.after).toBe(3);
  });
});

describe('the meteor\'s footprint, at any camera angle and on a narrow wall top', () => {
  // A 0.5 × 13 m wall top, and the 5 × 3 m top; a camera pitched down at each from the side.
  const tops = [box, { min: { x: 20, y: 6, z: -6.5 }, max: { x: 20.5, y: 6, z: 6.5 } }];
  const out = (b: typeof box, x: number, z: number) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
  const cameraFor = (b: typeof box, from: [number, number, number]) => {
    const c = new T.PerspectiveCamera();
    c.position.set(...from); c.lookAt((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2); c.updateMatrixWorld();
    return c;
  };
  // Including the worst: steeply pitched, looking across the box's narrow side (tall tongues lean onto that axis).
  const views = (b: typeof box): [number, number, number][] => {
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, narrowX = b.max.x - b.min.x < b.max.z - b.min.z;
    return [[b.max.x + 6, b.max.y + 7, b.max.z + 3], [b.min.x - 4, b.max.y + 2, b.min.z - 8], [b.min.x - 9, b.max.y + 0.4, cz],
      narrowX ? [b.max.x + 4, b.max.y + 8, cz] : [cx, b.max.y + 8, b.max.z + 4]];
  };
  const run = (b: typeof box, cam: T.PerspectiveCamera, draw: (t: MeteorTell, batch: Batch) => void) => {
    const tell = new MeteorTell(), { stamps, batch } = recorder();
    tell.begin({ ...meteor, box: b, a: { x: (b.min.x + b.max.x) / 2, y: b.max.y, z: (b.min.z + b.max.z) / 2 }, burnFor: 3 }, 0);
    draw(tell, batch);
    return stamps;
  };
  it('every painted corner — flat or camera-facing — stays within the mark\'s slack (0.3 m), the impact\'s and the burn\'s (0.1 m)', () => {
    for (const b of tops) for (const v of views(b)) {
      const cam = cameraFor(b, v);
      for (const [label, slack, draw] of [
        ['mark 0.2', METEOR_SLACK, (t: MeteorTell, x: Batch) => t.drawMark(3.2, 0.2, cam, x)],
        ['mark 0.95', METEOR_SLACK, (t: MeteorTell, x: Batch) => t.drawMark(3.95, 0.95, cam, x)],
        ['impact', 0.1, (t: MeteorTell, x: Batch) => t.drawImpact(0.1, cam, x)],
        ['burn', 0.1, (t: MeteorTell, x: Batch) => t.drawBurn(1, 5, cam, x)],
      ] as const) {
        for (const s of run(b, cam, draw)) {
          // Skip the flash over the top and the embers in the air (Bead shares Rise's tile: embers are the small square ones).
          const sx = new T.Vector3().setFromMatrixColumn(s.m, 0).length(), sy = new T.Vector3().setFromMatrixColumn(s.m, 1).length();
          if (s.tile === Stamp.Star || (s.tile === Stamp.Bead && Math.abs(sx - sy) < 1e-6 && sx < 0.35)) continue;
          for (const c of corners(s.m)) expect(out(b, c.x, c.z), `${label} tile ${s.tile}`).toBeLessThanOrEqual(slack + 1e-6);
        }
      }
    }
  });
  it('brings flame onto the rim early (readable from the floor below by 0.2 s)', () => {
    const rim = mark(0.2).filter(s => s.tile === Stamp.Rise).map(s => new T.Vector3().setFromMatrixColumn(s.m, 1).length());
    expect(rim.length).toBeGreaterThanOrEqual(8);
    expect(rim.filter(h => h >= 0.4).length).toBeGreaterThanOrEqual(rim.length / 2);
  });
});
