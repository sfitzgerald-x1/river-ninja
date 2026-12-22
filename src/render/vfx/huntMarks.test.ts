import { describe, expect, it } from 'vitest';
import type { CharacterView, GameEvents, ScreenProjector } from '../../core/contract';
import { HuntMarks } from './huntMarks';

/** A 2D context that records every path point drawn, and whether anything was filled or stroked. */
const recorder = () => {
  const pts: { x: number; y: number }[] = [];
  let paints = 0;
  const c = new Proxy({ pts, globalAlpha: 1 } as Record<string, unknown>, {
    get(t, k) {
      if (k === 'moveTo' || k === 'lineTo') return (x: number, y: number) => pts.push({ x, y });
      if (k === 'fill' || k === 'stroke') return () => { paints++; };
      return Reflect.get(t, k) ?? (() => {});
    },
    set(t, k, v) { return Reflect.set(t, k, v); },
  }) as unknown as CanvasRenderingContext2D;
  return { c, pts, painted: () => paints };
};
/** Straight down: screen x = world x, screen y = world z (metres), every point in front. */
const topDown: ScreenProjector = p => ({ x: p.x, y: p.z, visible: true });

// The boss coder's chain (the trial's stand-in 'fireLine'): a → b on the ground, half-width 0.3, lit at 0.8 s, ended
// at 1.05 s; cancelled if called off before it is taut.
const chain = (tellId = 1, ownerId = 7) => ({ ownerId, kind: 'fireLine', a: { x: 0, y: 0, z: 0 }, b: { x: 6, y: 0, z: 0 }, halfWidth: 0.3,
  hurtHeight: 0.7, duration: 1.05, dangerStart: 0.8, tellId, litEvent: true, startTime: 0 }) as GameEvents['groundTell'];
const started = { huntId: 1, state: 'started', awake: 3 } as GameEvents['hunt'];

describe('the hunt\'s chain line drawn over the canes (the 2D overlay)', () => {
  it('is drawn at its true place and reach: the outline spans a → b and ± its half-width, both ends included', () => {
    const m = new HuntMarks(); m.hunt(started);
    expect(m.tell(chain(), true)).toBe(true);
    const r = recorder(); m.draw(r.c, topDown);
    expect(r.painted()).toBeGreaterThan(0);
    const xs = r.pts.map(p => p.x), ys = r.pts.map(p => p.y);
    expect(Math.min(...xs)).toBeCloseTo(0, 6); expect(Math.max(...xs)).toBeCloseTo(6, 6); // its two ends
    expect(Math.min(...ys)).toBeCloseTo(-0.3, 6); expect(Math.max(...ys)).toBeCloseTo(0.3, 6); // its width
  });
  it('follows the floor under it (sampled once, when it opens), just above it', () => {
    const m = new HuntMarks(); m.hunt(started);
    m.tell(chain(), true, (x) => ({ y: 0.5 * x, normal: { x: 0, y: 1, z: 0 } }));
    const ys: number[] = [], xs: number[] = [];
    const side: ScreenProjector = p => { xs.push(p.x); ys.push(p.y); return { x: p.x, y: -p.y, visible: true }; };
    m.draw(recorder().c, side);
    for (let i = 0; i < xs.length; i++) expect(ys[i] - 0.5 * xs[i]).toBeCloseTo(0.03, 6);
  });
  it('from its tell until its end: stronger once lit; on its end drawn on that frame, gone from the next', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    const drawn = () => { const r = recorder(); m.draw(r.c, topDown); return r.painted() > 0; };
    m.update(); expect(drawn()).toBe(true); m.drawn();
    m.lit(7, 1); m.update(); expect(drawn()).toBe(true); m.drawn();
    m.ended(7, 1); m.update(); expect(drawn(), 'the frame carrying its end').toBe(true); m.drawn();
    m.update(); expect(drawn()).toBe(false); expect(m.count).toBe(0);
  });
  it('a CANCEL withdraws it on that very frame (the step the hunt withdraws it)', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    m.update(); m.drawn();
    m.cancel(7, 1); m.update();
    const r = recorder(); m.draw(r.c, topDown); expect(r.painted()).toBe(0);
    m.cancel(7, 99); // (another tell's cancel changes nothing)
  });
  it('only a hunter\'s line during a hunt; the hunt ending clears it; one tell id never confused with another', () => {
    const m = new HuntMarks();
    expect(m.tell(chain(), true), 'no hunt running').toBe(false);
    m.hunt(started);
    expect(m.tell(chain(2, 9), false), 'not a phantom').toBe(false);
    expect(m.tell({ ...chain(3), kind: 'fireRing' } as GameEvents['groundTell'], true), 'not a line').toBe(false);
    m.tell(chain(1), true); m.tell(chain(4), true); expect(m.count).toBe(2);
    m.cancel(7, 4); expect(m.count).toBe(1);
    m.hunt({ huntId: 1, state: 'ended', reason: 'left', awake: 0 } as GameEvents['hunt']);
    expect(m.active).toBe(false); expect(m.count).toBe(0);
  });
  it('a section behind the camera is not drawn (never a stripe flipped through the screen)', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    const r = recorder(); m.draw(r.c, p => ({ x: p.x, y: p.z, visible: p.x < 3 }));
    expect(r.pts.length).toBeGreaterThan(0);
    for (const p of r.pts) expect(p.x).toBeLessThan(3);
  });
});

// A hunter's marked arrival (the boss coder): `teleport` 'appear' (to = its feet) and the 'leap' enemyTelegraph; the cut
// lands 0.8 s on at its aim (to be published as `aim`; in the leap `leapTo`), a 2 m strike radius round it.
describe('a hunter\'s arrival drawn over the canes: its spot and its cut', () => {
  const appear = (actorId = 5) => ({ actorId, phase: 'appear', from: { x: 9, y: 0, z: 9 }, to: { x: 2, y: 0, z: 3 }, duration: 0.5 }) as GameEvents['teleport'];
  const view = (extra: Record<string, unknown> = {}) => ({ id: 5, kind: 'ninja', ninjaClass: 'phantom', hp: 1, telegraph: 'leap', pos: { x: 2, y: 0, z: 3 }, ...extra }) as unknown as CharacterView;
  const near = (pts: { x: number; y: number }[], cx: number, cz: number, r: number) => pts.filter(p => Math.abs(Math.hypot(p.x - cx, p.y - cz) - r) < 1e-6).length;
  it('its spot: a ring on the floor round where it appears, at its true place', () => {
    const m = new HuntMarks(); m.hunt(started);
    expect(m.appear(appear(), true)).toBe(true);
    const r = recorder(); m.draw(r.c, topDown, () => view());
    expect(near(r.pts, 2, 3, 0.6)).toBeGreaterThan(20);
  });
  it('its cut: round where it lands, from the CURRENT view — `aim` with its reach, else `leapTo` at 2 m — and a line to it', () => {
    const m = new HuntMarks(); m.hunt(started); m.appear(appear(), true);
    let r = recorder(); m.draw(r.c, topDown, () => view());
    expect(near(r.pts, 8, 3, 2), 'nothing published: no cut drawn').toBe(0);
    r = recorder(); m.draw(r.c, topDown, () => view({ leapTo: { x: 8, y: 0, z: 3 } }));
    expect(near(r.pts, 8, 3, 2), 'its leap: round leapTo, 2 m').toBeGreaterThan(20);
    r = recorder(); m.draw(r.c, topDown, () => view({ aim: { x: 7, y: 0, z: 5 }, aimReach: 1.5 }));
    expect(near(r.pts, 7, 5, 1.5), 'aim, at its published reach').toBeGreaterThan(20);
    r = recorder(); m.draw(r.c, topDown, () => view({ aim: { x: 9, y: 0, z: 1 }, aimReach: 1.5 }));
    expect(near(r.pts, 9, 1, 1.5), 're-aimed: drawn where it is NOW').toBeGreaterThan(20);
    expect(near(r.pts, 7, 5, 1.5)).toBe(0);
  });
  it('until its strike resolves: drawn on the frame of its strike, gone from the next', () => {
    const m = new HuntMarks(); m.hunt(started); m.appear(appear(), true);
    const v = view();
    m.update(); m.follow(() => v); m.drawn();
    m.struck(5); m.update(); m.follow(() => ({ ...v, telegraph: undefined }) as CharacterView);
    expect(m.arriving, 'its strike\'s frame').toBe(1); m.drawn();
    m.update(); expect(m.arriving).toBe(0);
  });
  it('withdrawn on that frame: cancelled or vanished, its tell dropped with no strike, or the hunter dead or gone', () => {
    for (const how of ['withdraw', 'dropped', 'dead', 'gone'] as const) {
      const m = new HuntMarks(); m.hunt(started); m.appear(appear(), true);
      m.update(); m.follow(() => view()); m.drawn();
      m.update();
      if (how === 'withdraw') m.withdraw(5);
      else m.follow(() => how === 'dropped' ? view({ telegraph: undefined }) : how === 'dead' ? view({ hp: 0 }) : undefined);
      expect(m.arriving, how).toBe(0);
    }
  });
  it('not before its view catches up (the appear arrives before the view telegraphs); never outside a hunt or for a non-phantom', () => {
    const m = new HuntMarks();
    expect(m.appear(appear(), true), 'no hunt').toBe(false);
    m.hunt(started);
    expect(m.appear(appear(), false), 'not a phantom').toBe(false);
    m.appear(appear(), true); m.follow(() => view({ telegraph: undefined })); expect(m.arriving, 'its view not yet telegraphing').toBe(1);
  });
});
