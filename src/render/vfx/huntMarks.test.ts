import { describe, expect, it } from 'vitest';
import type { CharacterView, GameEvents, ScreenProjector } from '../../core/contract';
import { cutDistance, DASHES, HuntMarks, reachIn, RUN_SPEED } from './huntMarks';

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

const started = { huntId: 1, state: 'started', awake: 3 } as GameEvents['hunt'];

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
  // #478: the cut's hit volume is a 2 m XZ sector, ±60° about `strikeAim.yaw`, apex at its feet `pos`; the ground warning
  // is that sector grown by √2 × the player's radius all round.
  const PAD = Math.SQRT2 * 0.35;
  /** XZ distance from (x, z) to the sector (apex (ax, az), facing yaw, 2 m, ±60°); 0 inside. */
  const toSector = (x: number, z: number, ax: number, az: number, yaw: number) => {
    const dx = x - ax, dz = z - az, r = Math.hypot(dx, dz);
    let d = Math.atan2(dx, dz) - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) <= Math.PI / 3) return Math.max(0, r - 2);
    let best = Infinity; // (to either side's segment)
    for (const b of [Math.PI / 3, -Math.PI / 3]) {
      const ux = Math.sin(yaw + b), uz = Math.cos(yaw + b), t = Math.max(0, Math.min(2, dx * ux + dz * uz));
      best = Math.min(best, Math.hypot(dx - t * ux, dz - t * uz));
    }
    return best;
  };
  it('its cut: the 2 m ±60° sector at `strikeAim` grown by its pad, exactly — from the CURRENT view; else `leapTo` facing its yaw; never `aim`', () => {
    const m = new HuntMarks(); m.hunt(started); m.appear(appear(), true);
    const outline = (v: CharacterView) => { const r = recorder(); m.draw(r.c, topDown, () => v); return r.pts; };
    expect(outline(view()).filter(p => toSector(p.x, p.y, 8, 3, Math.PI / 2) < 1).length, 'nothing published: no cut drawn').toBe(0);
    const onLine = (p: { x: number; y: number }) => Math.abs(p.y - 3) < 1e-9 && p.x <= 8 + 1e-9 && Math.abs(p.x - (8 - PAD)) > 1e-6; // (the dashed line spot → aim)
    const pts = outline(view({ strikeAim: { pos: { x: 8, y: 0, z: 3 }, yaw: Math.PI / 2 } })).filter(p => Math.hypot(p.x - 2, p.y - 3) > 0.7 && !onLine(p) && toSector(p.x, p.y, 8, 3, Math.PI / 2) < 1);
    expect(pts.length).toBeGreaterThan(60);
    for (const p of pts.filter(q => Math.abs(toSector(q.x, q.y, 8, 3, Math.PI / 2) - PAD) > 1e-6))
      expect.fail(`a cut outline point not on the grown sector: (${p.x.toFixed(3)}, ${p.y.toFixed(3)})`);
    const xs = pts.map(p => p.x), zs = pts.map(p => p.y);
    expect(Math.max(...xs), 'ahead: 2 m + its pad').toBeCloseTo(8 + 2 + PAD, 3);
    expect(Math.min(...xs), 'behind its apex: its pad only').toBeGreaterThan(8 - PAD - 1e-6);
    expect(Math.max(...zs), 'across: ±60° of 2 m, plus its pad').toBeGreaterThan(3 + 2 * Math.sin(Math.PI / 3) + PAD - 0.02);
    const moved = outline(view({ strikeAim: { pos: { x: 9, y: 0, z: 1 }, yaw: 0 } })).filter(p => Math.hypot(p.x - 2, p.y - 3) > 0.7); // (not its spot)
    expect(Math.max(...moved.map(p => p.y)), 're-aimed: drawn where it is NOW, facing +Z').toBeCloseTo(1 + 2 + PAD, 3);
    const leap = outline(view({ leapTo: { x: 8, y: 0, z: 3 }, yaw: Math.PI / 2 }));
    expect(Math.max(...leap.map(p => p.x)), 'leapTo, facing its yaw').toBeCloseTo(8 + 2 + PAD, 3);
    const throwDir = outline(view({ aim: { x: 4, y: 0, z: 4 }, strikeAim: null }));
    expect(throwDir.filter(p => Math.hypot(p.x - 4, p.y - 4) < 2.6 && Math.hypot(p.x - 2, p.y - 3) > 0.7).length, 'never `aim`').toBe(0);
  });
  it('#478: every hunter\'s cut is drawn from its view\'s `strikeAim` — a strike opened ON FOOT (no appear) too, even at presence 0 — for exactly the field\'s life; never twice', () => {
    const m = new HuntMarks();
    const v = (extra: Record<string, unknown>) => ({ id: 6, kind: 'ninja', ninjaClass: 'phantom', hp: 1, presence: 0, ...extra }) as unknown as CharacterView;
    const cutPts = (views: CharacterView[], actor?: (id: number) => CharacterView | undefined) => {
      const r = recorder(); m.draw(r.c, topDown, actor, undefined, undefined, views);
      return r.pts.filter(p => Math.abs(toSector(p.x, p.y, 8, 3, Math.PI / 2) - PAD) < 1e-6).length;
    };
    const aimed = v({ strikeAim: { pos: { x: 8, y: 0, z: 3 }, yaw: Math.PI / 2 } });
    expect(cutPts([aimed]), 'no hunt running').toBe(0);
    m.hunt(started);
    expect(cutPts([aimed]), 'on foot, presence 0: drawn').toBeGreaterThan(60);
    expect(cutPts([v({})]), 'the field cleared: gone').toBe(0);
    expect(cutPts([{ ...aimed, ninjaClass: 'archer' } as CharacterView]), 'not a hunter').toBe(0);
    const once = cutPts([aimed]);
    m.appear({ actorId: 6, phase: 'appear', from: { x: 0, y: 0, z: 9 }, to: { x: 2, y: 0, z: 3 }, duration: 0.5 } as GameEvents['teleport'], true);
    expect(cutPts([aimed], () => aimed), 'a tracked arrival: its cut drawn once, not twice').toBe(once);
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

// The Lead's read of the first proof: louder, low on the ground, strung / taut at a glance, and the player in front.
describe('a cut reads: its weight at any distance, and the player in front of it', () => {
  /** Every stroke drawn, with its dash, width and colour at the time, and any clip. */
  const strokes = () => {
    const out: { dash: number; width: number; color: string; alpha: number }[] = [], clips: string[] = [], arcs: number[][] = [];
    let dash: number[] = [];
    const c = new Proxy({ globalAlpha: 1, lineWidth: 1, strokeStyle: '' } as Record<string, unknown>, {
      get(t, k) {
        if (k === 'setLineDash') return (d: number[]) => { dash = d; };
        if (k === 'stroke') return () => out.push({ dash: dash.length, width: t.lineWidth as number, color: t.strokeStyle as string, alpha: t.globalAlpha as number });
        if (k === 'clip') return (rule?: string) => clips.push(rule ?? 'nonzero');
        if (k === 'arc') return (x: number, y: number, r: number) => arcs.push([x, y, r]);
        return Reflect.get(t, k) ?? (() => {});
      },
      set(t, k, v) { return Reflect.set(t, k, v); },
    }) as unknown as CanvasRenderingContext2D;
    return { c, out, clips, arcs };
  };
  it('an arrival\'s CUT has the same weight at any distance: amber ≥ 6 px over ≥ 10 px of ink while it can still move, red once committed to the leap', () => {
    const m = new HuntMarks(); m.hunt(started);
    const hunter = (telegraphCommitted?: boolean) => ({ id: 6, kind: 'ninja', ninjaClass: 'phantom', hp: 1, telegraph: 'leap', telegraphCommitted,
      strikeAim: { pos: { x: 8, y: 0, z: 3 }, yaw: 0 } }) as unknown as CharacterView;
    const far: ScreenProjector = p => ({ x: 500 + p.x * 4, y: 300 + p.z, visible: true }); // (the whole cut a few px)
    const widest = (v: CharacterView, color: string) => { const r = strokes(); m.draw(r.c, far, undefined, undefined, undefined, [v]); return Math.max(0, ...r.out.filter(s => s.color === color).map(s => s.width)); };
    expect(widest(hunter(), '#e3b21c'), 'amber').toBeGreaterThanOrEqual(6);
    expect(widest(hunter(), '#151515'), 'over its ink').toBeGreaterThanOrEqual(10);
    expect(widest(hunter(), '#d11a14')).toBe(0);
    expect(widest(hunter(true), '#d11a14'), 'committed: red').toBeGreaterThanOrEqual(6);
    expect(widest(hunter(true), '#e3b21c')).toBe(0);
  });
  it('the player draws IN FRONT of a cut beyond him (his silhouette cut out), not of one nearer the camera', () => {
    const m = new HuntMarks(); m.hunt(started);
    const hunter = { id: 6, kind: 'ninja', ninjaClass: 'phantom', hp: 1, telegraph: 'leap', strikeAim: { pos: { x: 3, y: 0, z: 0 }, yaw: 0 } } as unknown as CharacterView;
    const eye = { x: 3, y: 2, z: -8 }, project: ScreenProjector = p => ({ x: p.x * 100, y: -p.y * 100, visible: true });
    const near = { pos: { x: 3, y: 0, z: -4 }, height: 1.8 }; // between the camera and the cut
    let r = strokes(); m.draw(r.c, project, undefined, near, eye, [hunter]);
    expect(r.clips, 'beyond him: clipped').toEqual(['evenodd']);
    expect(r.arcs.slice(0, 2).map(a => [a[0], a[1] + 0]), 'round his head, then his feet').toEqual([[300, -180], [300, 0]]);
    const far = { pos: { x: 3, y: 0, z: 6 }, height: 1.8 }; // the cut between him and the camera
    r = strokes(); m.draw(r.c, project, undefined, far, eye, [hunter]);
    expect(r.clips).toEqual([]);
  });
});

// The Lead's rule for a cut he cannot see: warned at the screen's edge while he could still get into it.
describe('his reach in the time left to a cut', () => {
  // (render never imports mechanics: the motor's source is read as text, so a tuning change fails here)
  const tuning = Object.values(import.meta.glob('../../mechanics/shared/tuning.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
  it('is the motor\'s own sprint speed over it, plus both his dashes chained: the step and the Rush', () => {
    expect(Number(/\bsprintSpeed: ([\d.]+)/.exec(tuning)![1])).toBe(RUN_SPEED);
    const step = Number(/\bdistance: ([\d.]+), \/\/ m in the stick direction/.exec(tuning)![1]);
    expect(step + Number(/a ([\d.]+) m dash THROUGH enemies/.exec(tuning)![1])).toBe(DASHES);
    expect(reachIn(0.8)).toBeCloseTo(23, 9); expect(reachIn(-1)).toBe(DASHES);
  });
  it('measured to the cut\'s padded area: 0 inside it, the true gap ahead, beside and behind', () => {
    const cut = { x: 0, z: 0, yaw: 0 }, pad = Math.SQRT2 * 0.35;
    expect(cutDistance(cut, 0, 1)).toBe(0); expect(cutDistance(cut, 0, -pad / 2)).toBe(0);
    expect(cutDistance(cut, 0, 10)).toBeCloseTo(8 - pad, 9); expect(cutDistance(cut, 0, -10)).toBeCloseTo(10 - pad, 9);
    const side = Math.PI / 3 + Math.PI / 2; // (square off its right-hand side, 1 m along it)
    expect(cutDistance(cut, Math.sin(Math.PI / 3) + 3 * Math.sin(side), Math.cos(Math.PI / 3) + 3 * Math.cos(side))).toBeCloseTo(3 - pad, 9);
  });
});

it('lets go of old strikes: many hunters over a long run leave no growing list', () => {
  const m = new HuntMarks();
  const leap = (enemyId: number) => ({ enemyId, kind: 'leap', duration: 0.8, pos: { x: 0, y: 0, z: 0 } }) as GameEvents['enemyTelegraph'];
  for (let i = 0; i < 1000; i++) m.telegraph(leap(i), i);
  expect(m.cutsKept).toBeLessThanOrEqual(7);
  m.reset();
  expect(m.cutsKept).toBe(0);
});
