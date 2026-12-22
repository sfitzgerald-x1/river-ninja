// ARRIVING IN VIEW (WHITE_ARRIVAL.inView, off by default; the Mechanics Lead's option A): with it on, a white assassin's strike
// opens where the game camera sees it, nearest the centre of the frame, or — nowhere valid in the frame — by today's rule.
// Real player, the game's own camera behind him; a hunter of the fixture field, and the same assassin as an ordinary ambusher.
import { afterEach, describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT, type Action } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { PHANTOM } from '../shared/tuning';
import { CAMERA_FRAME, CHEST, groundTier, inCameraFrame, searchAppearPoint, searchInFrame, WHITE_ARRIVAL } from './appear';
import { segDist } from '../shared/huntGround';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
afterEach(() => void Object.assign(WHITE_ARRIVAL, { inView: false, marks: 0, onScreen: 0, fallbacks: 0, strikes: new Map() }));

function fight(o: { inView: boolean; hunt: boolean; keys?: Action[]; yaw?: (k: number) => number; seconds?: number; activation?: boolean }) {
  WHITE_ARRIVAL.inView = o.inView;
  const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 0), at(3, 0, 2)] } as B) as B;
  if (!o.hunt) {
    delete f.level.hunts;
    for (const e of f.level.spawns.enemies) {
      delete e.ambush.hunt;
      Object.assign(e.ambush, { radius: 12, at: { ...e.pos } });
    }
  }
  const w = huntWorldReal(f.level, at(5, 0, -11), 0, { activation: o.activation ?? true }) as B, p = w.player, cam = new ThirdPersonCamera();
  p.health.hp = p.health.max = 1e6;
  const open = new Map<number, number>(), marks: { off: number | null; d: number; tick: number }[] = [], leads: number[] = [], frames: string[] = [];
  let k = 0;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    open.set(e.enemyId, k);
    const ctx = { ...w.sim.context(inp, FIXED_DT) };
    marks.push({ off: inCameraFrame(ctx, p, { x: e.pos.x, y: e.pos.y + CHEST, z: e.pos.z }), d: Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z), tick: k });
  });
  w.sim.events.on('swipe', (e: B) => e.ownerId !== p.id && open.has(e.ownerId) && leads.push(k - open.get(e.ownerId)!));
  let inp = scriptedInput();
  for (; k < (o.seconds ?? 40) * 60; k++) {
    const yaw = o.yaw?.(k) ?? 0;
    inp = scriptedInput(o.keys ?? [], [], [], yaw);
    cam.yaw = yaw;
    cam.follow(p.pos, FIXED_DT, w.sim.physics);
    inp.cameraPos = { ...cam.position };
    inp.cameraPitch = cam.pitch;
    inp.aimDir = cam.forward();
    if (k === 30) p.pos.z = -9; // (within reach of their ear / their trigger)
    if (k > 30 && k < 60) inp.move = { x: 0, y: 1 };
    w.step(inp);
    frames.push(`${p.pos.x},${p.pos.z}|${traceOf(w.hunters)}`);
  }
  return { marks, leads, frames, stats: { ...WHITE_ARRIVAL } };
}

describe('a white assassin arriving in view', () => {
  it('off by default', () => expect(WHITE_ARRIVAL.inView).toBe(false));

  for (const hunt of [true, false]) {
    const who = hunt ? 'a hunter of the forest' : 'a road or court ambusher';
    it(`${who}: ON, on open ground every strike opens in the camera's frame, at today's distances, with today's full warning; OFF, none does`, () => {
      const on = fight({ inView: true, hunt }), off = fight({ inView: false, hunt });
      console.log(`[view] ${who}: ON ${on.marks.length} marks, offsets ${on.marks.map((m) => (m.off === null ? 'out' : m.off.toFixed(2))).join(' ')}, ${JSON.stringify(on.stats)} · OFF ${off.marks.length} marks, in frame ${off.marks.filter((m) => m.off !== null).length}`);
      expect(on.marks.length).toBeGreaterThan(1);
      for (const m of on.marks) {
        expect(m.off, `tick ${m.tick}`).not.toBeNull();
        expect(m.d).toBeGreaterThanOrEqual(PHANTOM.appearDistMin - 0.05);
        expect(m.d).toBeLessThanOrEqual(PHANTOM.appearDistMax + 0.05);
      }
      expect(on.stats).toMatchObject({ onScreen: on.stats.marks, fallbacks: 0 });
      expect(Math.min(...on.leads)).toBe(48);
      expect(off.marks.length).toBeGreaterThan(1);
      expect(off.marks.filter((m) => m.off !== null)).toEqual([]);
    }, 120_000);

    it(`${who}: ON while he keeps turning (a full turn in 4 s): chosen again as it opens, still in the frame`, () => {
      const on = fight({ inView: true, hunt, yaw: (k) => (k * Math.PI * 2) / 240 });
      expect(on.marks.length).toBeGreaterThan(1);
      expect(on.marks.filter((m) => m.off === null)).toEqual([]);
    }, 120_000);

    it(`${who}: ON, activation on = off`, () => {
      expect(fight({ inView: true, hunt, activation: false }).frames).toEqual(fight({ inView: true, hunt, activation: true }).frames);
    }, 120_000);
  }

  it('nothing valid in the frame (only ground behind the camera allowed): exactly the point today’s rule chooses', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 40)] } as B) as B;
    const w = huntWorldReal(f.level, at(5, 0, -20), 0, { activation: true }) as B, p = w.player, inp = scriptedInput();
    inp.cameraPos = { x: 5.45, y: 2.6, z: -26.4 };
    inp.aimDir = { x: 0, y: -0.15, z: 0.99 };
    w.step(inp);
    const ctx = w.sim.context(inp, FIXED_DT), behind = (q: B) => q.z < -26.5;
    expect(searchInFrame(ctx, null, p, { ...p.pos })?.chosen).toBeTruthy(); // (the control: allowed anywhere, one is in the frame)
    expect(searchInFrame(ctx, null, p, { ...p.pos }, behind)).toBeNull();
    const off = searchAppearPoint(ctx, null, p, { ...p.pos }, 11, behind);
    WHITE_ARRIVAL.inView = true;
    const on = searchAppearPoint(ctx, null, p, { ...p.pos }, 11, behind);
    expect(off.chosen).toBeTruthy();
    expect(on).toEqual(off);
  });

  it('OPEN GROUND FIRST: the best ground tier with a valid point in the frame, whatever lies nearer its centre; the tiers are exact', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 40)] } as B) as B, H = f.level.hunts[0];
    const w = huntWorldReal(f.level, at(5, 0, -20), 0, { activation: true }) as B, p = w.player, r = new Rng(5);
    w.step(scriptedInput());
    const segs: B[] = [];
    for (const id of H.trails) for (let q = f.level.paths.find((c: B) => c.id === id).points, k = 1; k < q.length; k++) segs.push([q[k - 1], q[k]]);
    const xs = H.bounds.map((q: B) => q.x), zs = H.bounds.map((q: B) => q.z);
    const tierOf = (x: number, z: number) => {
      if ((H.glades ?? []).some((g: B) => Math.hypot(x - g.pos.x, z - g.pos.z) <= g.radius)) return 2;
      let d = Infinity;
      for (const [a, b] of segs) d = Math.min(d, segDist(x, z, a, b) - (H.trailHalf ?? 2.5));
      for (const c of H.clearings ?? []) d = Math.min(d, Math.hypot(x - c.pos.x, z - c.pos.z) - c.radius);
      return d <= 1e-9 ? 0 : d <= 2.5 + 1e-9 ? 1 : 2;
    };
    const seen = [0, 0, 0], nearer = { n: 0 };
    for (let n = 0; n < 300; n++) {
      const x = r.range(Math.min(...xs) + 9, Math.max(...xs) - 9), z = r.range(Math.min(...zs) + 9, Math.max(...zs) - 9), yaw = r.range(-Math.PI, Math.PI);
      Object.assign(p.pos, { x, y: w.sim.physics.groundHeight(x, z, 50).y + 0.01, z });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: x - Math.sin(yaw) * 6.3, y: p.pos.y + 2.6, z: z - Math.cos(yaw) * 6.3 };
      inp.aimDir = { x: Math.sin(yaw) * 0.99, y: -0.15, z: Math.cos(yaw) * 0.99 };
      p.cam = { pos: { ...inp.cameraPos }, yaw };
      const ctx = w.sim.context(inp, FIXED_DT), find = (ok?: (t: number) => boolean) => searchInFrame(ctx, null, p, { ...p.pos }, ok && ((q) => ok(tierOf(q.x, q.z))))?.chosen?.pos ?? null;
      const got = find();
      if (!got) continue;
      const tier = tierOf(got.x, got.z);
      expect(groundTier(ctx, got.x, got.z)).toBe(tier);
      seen[tier]++;
      for (let t = 0; t < tier; t++) expect(find((q) => q === t), `a tier ${t} point was in the frame, tier ${tier} chosen`).toBeNull();
      expect(find((q) => q === tier)).toEqual(got);
      const worse = find((q) => q > tier), o = (q: B) => inCameraFrame(ctx, p, { x: q.x, y: q.y + CHEST, z: q.z })!;
      if (worse && o(worse) < o(got)) nearer.n++;
    }
    console.log(`[tiers] chosen: open ground ${seen[0]}, the band ${seen[1]}, elsewhere ${seen[2]}; ${nearer.n} times past a nearer point on worse ground`);
    expect(Math.min(...seen)).toBeGreaterThan(0);
    expect(nearer.n).toBeGreaterThan(0);
  }, 120_000);

  it('every strike is on record: in view or fallen back, its tier, whether it was led', () => {
    WHITE_ARRIVAL.strikes.clear();
    const on = fight({ inView: true, hunt: true });
    expect(WHITE_ARRIVAL.strikes.size).toBeGreaterThan(0);
    for (const q of WHITE_ARRIVAL.strikes.values()) expect(q).toMatchObject({ inView: true, led: false });
    expect(on.stats.marks).toBe(on.marks.length);
  }, 120_000);

  it('the frame is the game camera’s: 60° high, 16:9 wide', () => {
    expect((Math.atan(CAMERA_FRAME.v) * 360) / Math.PI).toBeCloseTo(60, 6);
    expect(CAMERA_FRAME.h / CAMERA_FRAME.v).toBeCloseTo(16 / 9, 6);
  });
});
