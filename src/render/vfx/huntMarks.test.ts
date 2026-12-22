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
    const band = r.pts.filter(p => Math.abs(p.y + 16) > 1e-9); // (top-down, a stake projects to a point: its 16 px floor stands up the screen)
    const xs = band.map(p => p.x), ys = band.map(p => p.y);
    expect(Math.min(...xs)).toBeCloseTo(0, 6); expect(Math.max(...xs)).toBeCloseTo(6, 6); // its two ends
    expect(Math.min(...ys)).toBeCloseTo(-0.3, 6); expect(Math.max(...ys)).toBeCloseTo(0.3, 6); // its width
  });
  it('follows the floor under it (sampled once, when it opens), just above it', () => {
    const m = new HuntMarks(); m.hunt(started);
    m.tell(chain(), true, (x) => ({ y: 0.5 * x, normal: { x: 0, y: 1, z: 0 } }));
    const ys: number[] = [], xs: number[] = [];
    const side: ScreenProjector = p => { xs.push(p.x); ys.push(p.y); return { x: p.x, y: -p.y, visible: true }; };
    m.draw(recorder().c, side);
    // nothing under the floor; its band's corners just above it (the chain and its stakes stand over it)
    let onFloor = 0;
    for (let i = 0; i < xs.length; i++) { const d = ys[i] - 0.5 * xs[i]; expect(d).toBeGreaterThan(0.03 - 1e-6); if (Math.abs(d - 0.03) < 1e-6) onFloor++; }
    expect(onFloor).toBeGreaterThan(40);
  });
  it('its two ends are staked upright, at its true ends (readable from a low camera, where the band is edge-on)', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    const tops: { x: number; y: number; z: number }[] = [];
    m.draw(recorder().c, p => { if (Math.abs(p.y - 0.58) < 1e-6) tops.push({ ...p }); return { x: p.x, y: -p.y, visible: true }; });
    expect(tops).toHaveLength(2);
    expect(tops.map(t => [t.x, t.z])).toEqual([[0, 0], [6, 0]]);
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
  it('the \'chain\' kind (#479): kept whoever\'s view is known and with no hunt event seen; nothing of it over its hurtHeight', () => {
    const m = new HuntMarks();
    expect(m.tell({ ...chain(), kind: 'chain', hurtHeight: 0.3 } as GameEvents['groundTell'], false)).toBe(true);
    expect(m.drawing).toBe(true); expect(m.pending(7)).toBe(true); expect(m.pending(8)).toBe(false);
    for (const lit of [false, true]) {
      if (lit) m.lit(7, 1);
      let top = 0;
      m.draw(recorder().c, p => { top = Math.max(top, p.y); return { x: p.x, y: -p.y, visible: true }; });
      expect(top).toBeGreaterThan(0.2); expect(top).toBeLessThanOrEqual(0.3 + 1e-9);
    }
  });
  it.each(['before', 'after'] as const)('a LIT chain whose hunt ends on its last step (its end %s the hunt\'s): still drawn on that frame, gone from the next; an unlit one goes with the hunt', order => {
    const m = new HuntMarks(); m.hunt(started);
    m.tell({ ...chain(1), kind: 'chain' } as GameEvents['groundTell'], true); m.tell({ ...chain(2), kind: 'chain' } as GameEvents['groundTell'], true);
    m.lit(7, 1); m.update(); m.drawn();
    const over = () => m.hunt({ huntId: 1, state: 'ended', reason: 'died', awake: 0 } as GameEvents['hunt']);
    if (order === 'before') { m.ended(7, 1); over(); } else { over(); m.ended(7, 1); }
    m.update(); expect(m.count).toBe(1); expect(m.drawing).toBe(true);
    const r = recorder(); m.draw(r.c, topDown); expect(r.painted()).toBeGreaterThan(0); m.drawn();
    m.update(); expect(m.count).toBe(0); expect(m.drawing).toBe(false);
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
describe('the chain reads: its weight, its height, strung against taut, and the player in front of it', () => {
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
  it('strung (its warning) and taut (lit: it trips) differ at a glance: dashed and lighter, against solid with a heavy bright core', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    const strung = strokes(); m.draw(strung.c, topDown);
    m.lit(7, 1);
    const taut = strokes(); m.draw(taut.c, topDown);
    expect(strung.out.some(s => s.dash > 0), 'strung: dashed').toBe(true);
    expect(taut.out.some(s => s.dash > 0), 'taut: never dashed').toBe(false);
    const core = (r: typeof taut) => Math.max(...r.out.filter(s => s.color === '#d11a14').map(s => s.width), 0);
    expect(core(taut), 'taut: a heavy bright red core').toBeGreaterThanOrEqual(3.5);
    expect(core(strung)).toBe(0);
  });
  it('never a hairline: its band carries a ground stroke of at least 9 px, and the chain is at least 4.5 px of ink', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    const r = strokes(); m.draw(r.c, topDown);
    expect(Math.max(...r.out.map(s => s.width))).toBeGreaterThanOrEqual(9);
    expect(r.out.filter(s => s.width >= 4.5 && s.color === '#151515').length).toBeGreaterThan(0);
  });
  it('STRUNG has its weight from its first frame at ANY distance (the Lead: he decides ten metres off): an amber band ≥ 10 px over its ink, stakes ≥ 16 px', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    const far: ScreenProjector = p => ({ x: 500 + p.x * 4, y: 300 - p.y * 4 + p.z * 1, visible: true }); // (the whole chain a few px)
    const r = strokes(); const segs: number[][] = [];
    const c = new Proxy(r.c as unknown as Record<string, unknown>, {
      get(t, k) {
        if (k === 'moveTo') return (x: number, y: number) => { segs.push([x, y]); };
        if (k === 'lineTo') return (x: number, y: number) => { segs[segs.length - 1]?.push(x, y); };
        return Reflect.get(t, k);
      },
    }) as unknown as CanvasRenderingContext2D;
    m.draw(c, far);
    const gold = r.out.filter(s => s.color === '#e3b21c');
    expect(Math.max(...gold.map(s => s.width)), 'its amber band').toBeGreaterThanOrEqual(10);
    expect(gold.some(s => s.dash > 0), 'strung: dashed').toBe(true);
    expect(r.out.some(s => s.color === '#151515' && s.width >= 14), 'over its ink').toBe(true);
    const stakes = segs.filter(s => s.length === 4 && Math.abs(s[0] - s[2]) < 1e-6 && s[3] < s[1]).map(s => s[1] - s[3]);
    expect(stakes.length, 'both stakes').toBeGreaterThanOrEqual(2);
    for (const h of stakes.slice(-2)) expect(h, 'a stake on screen').toBeGreaterThanOrEqual(16 - 1e-6);
    m.lit(7, 1);
    const t = strokes(); m.draw(t.c, far);
    expect(t.out.some(s => s.color === '#e3b21c'), 'taut: no amber').toBe(false);
    expect(Math.max(...t.out.filter(s => s.color === '#d11a14').map(s => s.width)), 'taut: its red band').toBeGreaterThanOrEqual(10);
  });
  it('low on the ground: the chain hangs at shin height over its line, with ticks down to the snow', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true); m.lit(7, 1);
    const seen: { x: number; y: number }[] = [];
    m.draw(recorder().c, p => { seen.push({ x: p.x, y: p.y }); return { x: p.x, y: -p.y, visible: true }; });
    const chainPts = seen.filter(q => Math.abs(q.y - 0.38) < 1e-6); // taut: 0.35 m over its 0.03 m-lifted line
    expect(chainPts.length).toBeGreaterThan(10);
    expect(Math.max(...seen.map(q => q.y)), 'nothing above its stakes').toBeLessThanOrEqual(0.58 + 1e-6);
  });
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
  it('the player draws IN FRONT of a chain beyond him (his silhouette cut out), not of one nearer the camera', () => {
    const m = new HuntMarks(); m.hunt(started); m.tell(chain(), true);
    const eye = { x: 3, y: 2, z: -8 }, project: ScreenProjector = p => ({ x: p.x * 100, y: -p.y * 100, visible: true });
    const near = { pos: { x: 3, y: 0, z: -4 }, height: 1.8 }; // between the camera and the chain
    let r = strokes(); m.draw(r.c, project, undefined, near, eye);
    expect(r.clips, 'beyond him: clipped').toEqual(['evenodd']);
    expect(r.arcs.slice(0, 2).map(a => [a[0], a[1] + 0]), 'round his head, then his feet').toEqual([[300, -180], [300, 0]]);
    const far = { pos: { x: 3, y: 0, z: 6 }, height: 1.8 }; // the chain between him and the camera
    r = strokes(); m.draw(r.c, project, undefined, far, eye);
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
