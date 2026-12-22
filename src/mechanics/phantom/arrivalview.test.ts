// ARRIVING IN VIEW (WHITE_ARRIVAL.inView, off by default; the Mechanics Lead's option A): with it on, a white assassin's strike
// opens where the game camera sees it, nearest the centre of the frame; nowhere valid in the frame: a hunter does not strike, any other goes by today's rule.
// Real player, the game's own camera behind him; a hunter of the fixture field, and the same assassin as an ordinary ambusher.
import { NOTICED_AT } from './phantom';
import { afterEach, describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT, type Action } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { PHANTOM } from '../shared/tuning';
import { arrivalRank, arrivalStays, cameraFrame, CHEST, groundTier, inCameraFrame, searchAppearPoint, searchInFrame, WHITE_ARRIVAL } from './appear';
import { segDist } from '../shared/huntGround';
import { HUNT_WAVES } from './hunt';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
afterEach(() => void Object.assign(WHITE_ARRIVAL, { inView: false, marks: 0, onScreen: 0, fallbacks: 0, strikes: new Map(), kept: { lost: 0, waited: 0, noSpot: 0, leaves: 0 } }));

function fight(o: { inView: boolean; hunt: boolean; keys?: Action[]; yaw?: (k: number) => number; seconds?: number; activation?: boolean; aspect?: number; run?: boolean; unseenUntil?: number }) {
  WHITE_ARRIVAL.inView = o.inView;
  const f = huntField({ spacing: o.run ? 9 : 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 0), at(3, 0, 2)] } as B) as B;
  if (!o.hunt) {
    delete f.level.hunts;
    for (const e of f.level.spawns.enemies) {
      delete e.ambush.hunt;
      Object.assign(e.ambush, { radius: 12, at: { ...e.pos } });
    }
  }
  const w = huntWorldReal(f.level, at(5, 0, -11), 0, { activation: o.activation ?? true }) as B, p = w.player, cam = new ThirdPersonCamera();
  p.health.hp = p.health.max = 1e6;
  if (o.unseenUntil) // (until then only places he cannot see may be arrived on)
    for (const h of w.hunters as B[]) {
      const f0 = h.appearFilter.bind(h);
      h.appearFilter = (...a: B[]) => ((g) => (q: B) => g(q) && (k >= o.unseenUntil! || arrivalRank({ ...w.sim.context(inp, FIXED_DT) }, p, q) === null))(f0(...a));
    }
  const open = new Map<number, number>(), marks: { off: number | null; d: number; tick: number; rank: 0 | 1 | null; side: number; lens: number }[] = [], leads: number[] = [], frames: string[] = [];
  let k = 0;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    open.set(e.enemyId, k);
    const ctx = { ...w.sim.context(inp, FIXED_DT) };
    marks.push({ off: inCameraFrame(ctx, p, { x: e.pos.x, y: e.pos.y + CHEST, z: e.pos.z }), d: Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z), tick: k, rank: arrivalRank(ctx, p, e.pos),
      side: Math.abs((((Math.atan2(e.pos.x - p.pos.x, e.pos.z - p.pos.z) - inp.cameraYaw) * 180) / Math.PI + 540) % 360 - 180), lens: Math.hypot(e.pos.x - inp.cameraPos.x, e.pos.y + CHEST - inp.cameraPos.y, e.pos.z - inp.cameraPos.z) });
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
    if (o.aspect) Object.assign(inp, { aspect: o.aspect, fovY: Math.PI / 3 });
    if (k === 30) p.pos.z = -9; // (within reach of their ear / their trigger)
    if (k > 30 && (o.run || k < 60)) inp.move = { x: 0, y: 1 };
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
        expect(m.rank, `tick ${m.tick}: whole figure, no nearer to the lens than he is`).toBe(0);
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
      const rank = arrivalRank(ctx, p, got)!;
      for (let t = 0; t < tier; t++) {
        const q = find((s) => s === t);
        if (q) expect(arrivalRank(ctx, p, q), `a tier ${t} point as well in view, tier ${tier} chosen`).toBeGreaterThan(rank);
      }
      expect(find((q) => q === tier)).toEqual(got);
      const worse = find((q) => q > tier), o = (q: B) => inCameraFrame(ctx, p, { x: q.x, y: q.y + CHEST, z: q.z })!;
      if (worse && o(worse) < o(got)) nearer.n++;
    }
    console.log(`[tiers] chosen: open ground ${seen[0]}, the band ${seen[1]}, elsewhere ${seen[2]}; ${nearer.n} times past a nearer point on worse ground`);
    expect(Math.min(...seen)).toBeGreaterThan(0);
    expect(nearer.n).toBeGreaterThan(0);
  }, 120_000);

  // WHAT IT KNOWS AND WHERE IT APPEARS (the Mechanics Lead): a hunter that has vanished to strike, its belief of where he is set `off`
  // metres aside of him from then on; `ago`: nobody of the hunt has noticed him for that long as it decides.
  const believing = (off: number, inView: boolean, ago = 0) => {
    WHITE_ARRIVAL.inView = inView;
    const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 0)] } as B) as B, w = huntWorldReal(f.level, at(5, 0, -11), 0, { activation: true }) as B, p = w.player, cam = new ThirdPersonCamera();
    p.health.hp = p.health.max = 1e6;
    const h = w.hunters[0], marks: number[] = [];
    let gone = false, lost = 0;
    w.sim.events.on('teleport', (e: B) => e.phase === 'vanish' && !gone && ((gone = true), (h.perceivedTarget = () => ({ x: p.pos.x + off, y: p.pos.y, z: p.pos.z }))));
    const go = h.startVanish;
    if (ago) h.startVanish = function (c: B, to: B) { NOTICED_AT.set(this.noticeKey(), c.time - ago); return go.call(this, c, to); };
    w.sim.events.on('teleportCancelled', () => lost++);
    w.sim.events.on('enemyTelegraph', (e: B) => marks.push(Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z)));
    for (let k = 0; k < 20 * 60 && !(marks.length || lost); k++) {
      const inp = scriptedInput();
      cam.yaw = 0;
      cam.follow(p.pos, FIXED_DT, w.sim.physics);
      Object.assign(inp, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
      if (k === 30) p.pos.z = -9;
      if (k > 30 && k < 60) inp.move = { x: 0, y: 1 };
      w.step(inp);
    }
    expect(gone, 'it vanished to strike').toBe(true);
    return { marks, lost, kept: { ...WHITE_ARRIVAL.kept } };
  };
  it('ON: its belief 12 m off him, he is noticed (or was 0.9 s before it decided): it opens at today’s distances from where he REALLY is; nobody noticed him for 1.1 s: no strike; OFF: as today', () => {
    for (const ago of [0, 0.9]) {
      const on = believing(12, true, ago);
      expect(on.marks.length, `${ago} s`).toBe(1);
      expect(on.marks[0]).toBeGreaterThanOrEqual(PHANTOM.appearDistMin - 0.05);
      expect(on.marks[0]).toBeLessThanOrEqual(PHANTOM.appearDistMax + 0.05);
    }
    const lost = believing(12, true, 1.1);
    expect(lost.marks).toEqual([]);
    expect(lost.kept.lost).toBe(1);
    expect(believing(0, false, 1.1).marks.length).toBe(1);
  }, 120_000);

  it('IT STAYS: of the valid places in view, one still in the frame 0.5 s later is chosen whenever there is one, at a walk, a run and a sprint, whichever way he moves', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 40)] } as B) as B, H = f.level.hunts[0], w = huntWorldReal(f.level, at(5, 0, -20), 0, { activation: true }) as B, p = w.player, r = new Rng(9);
    w.step(scriptedInput());
    const xs = H.bounds.map((q: B) => q.x), zs = H.bounds.map((q: B) => q.z), n = { all: 0, stays: 0, none: 0, still: 0 };
    for (let k = 0; k < 240; k++) {
      const x = r.range(Math.min(...xs) + 9, Math.max(...xs) - 9), z = r.range(Math.min(...zs) + 9, Math.max(...zs) - 9), yaw = r.range(-Math.PI, Math.PI), way = yaw + [0, Math.PI / 2, Math.PI, -Math.PI / 2][k % 4], speed = [2.6, 4.7, 8.5][k % 3];
      Object.assign(p.pos, { x, y: w.sim.physics.groundHeight(x, z, 50).y + 0.01, z });
      Object.assign(p.vel, { x: Math.sin(way) * speed, y: 0, z: Math.cos(way) * speed });
      const inp = scriptedInput([], [], [], yaw);
      inp.cameraPos = { x: x - Math.sin(yaw) * 6.3, y: p.pos.y + 2.6, z: z - Math.cos(yaw) * 6.3 };
      inp.aimDir = { x: Math.sin(yaw) * 0.99, y: -0.15, z: Math.cos(yaw) * 0.99 };
      p.cam = { pos: { ...inp.cameraPos }, yaw };
      const ctx = w.sim.context(inp, FIXED_DT), got = searchInFrame(ctx, null, p, { ...p.pos })?.chosen?.pos;
      if (!got) continue;
      n.all++;
      // (the same frame, looked at from where he and his camera will be)
      const later = () => {
        const d = { x: p.vel.x * 0.5, z: p.vel.z * 0.5 }, was = { pos: { ...p.pos }, cam: p.cam };
        Object.assign(p.pos, { x: was.pos.x + d.x, z: was.pos.z + d.z });
        p.cam = { pos: { x: was.cam.pos.x + d.x, y: was.cam.pos.y, z: was.cam.pos.z + d.z }, yaw };
        const rank = arrivalRank(ctx, p, got);
        Object.assign(p.pos, was.pos);
        p.cam = was.cam;
        return rank;
      };
      expect(arrivalStays(ctx, p, got)).toBe(arrivalRank(ctx, p, got) === 0 && later() === 0);
      if (arrivalStays(ctx, p, got)) n.stays++;
      else {
        n.none++;
        expect(searchInFrame(ctx, null, p, { ...p.pos }, (q) => arrivalStays(ctx, p, q as B)), 'none that stays was free').toBeNull();
      }
    }
    console.log(`[stays] ${n.all} searches in view: chosen place still in frame 0.5 s later ${n.stays}, no such place free ${n.none}`);
    expect(n.stays).toBeGreaterThan(n.all / 2);
  }, 120_000);

  it('every strike is on record: in view or fallen back, its tier, whether it was led', () => {
    WHITE_ARRIVAL.strikes.clear();
    const on = fight({ inView: true, hunt: true });
    expect(WHITE_ARRIVAL.strikes.size).toBeGreaterThan(0);
    for (const q of WHITE_ARRIVAL.strikes.values()) expect(q).toMatchObject({ inView: true, led: false });
    expect(on.stats.marks).toBe(on.marks.length);
  }, 120_000);

  // (Hunt Bench on the lit way, 74beac69: 226 of a running fighter's 249 strikes were led, and all 32 that opened out of his view)
  it('A LED STRIKE is held to the same rule: he runs and turns sharply every 2 s: every strike opens in view, or none does', () => {
    const W = { ...HUNT_WAVES }, seen: { led: boolean; inView: boolean }[] = [];
    HUNT_WAVES.wave = 1000; // (one endless wave: many strikes)
    try {
      // (he turns by 100° to 170° every 2 s, more one way than the other: he stays in the field)
      const yaw = (k: number) => {
        let y = 0;
        for (let q = 1; q <= Math.floor(k / 120); q++) y += (q % 2 ? 1 : 0.6) * (1.75 + (q % 5) * 0.3);
        return y;
      };
      const set = Map.prototype.set.bind(WHITE_ARRIVAL.strikes);
      WHITE_ARRIVAL.strikes.set = (id: number, r: B) => (seen.push({ led: r.led, inView: r.inView }), set(id, r));
      const on = fight({ inView: true, hunt: true, run: true, keys: ['sprint'], yaw, seconds: 90 });
      const n = (f: (q: { led: boolean; inView: boolean }) => boolean) => seen.filter(f).length;
      console.log(`[led] ${seen.length} strikes, ${n((q) => q.led)} led; out of view ${n((q) => !q.inView)} (led ${n((q) => q.led && !q.inView)}); ${JSON.stringify(on.stats.kept)}; warnings ≥ ${Math.min(...on.leads)} ticks`);
      expect(seen.length).toBeGreaterThan(10);
      expect(n((q) => q.led)).toBeGreaterThan(3);
      expect(n((q) => !q.inView)).toBe(0);
      expect(Math.min(...on.leads)).toBeGreaterThanOrEqual(48);
    } finally {
      Object.assign(HUNT_WAVES, W);
    }
  }, 180_000);

  it('NOTHING VALID IN VIEW: no strike opens, the hunter holds; it strikes, in view, within 3 s of the ground before him becoming free', () => {
    const free = 25 * 60, on = fight({ inView: true, hunt: true, seconds: 40, unseenUntil: free });
    const before = on.marks.filter((m) => m.tick < free), after = on.marks.filter((m) => m.tick >= free);
    console.log(`[none] ${before.length} strikes while nothing in view was free; then the first after ${after.length ? ((after[0].tick - free) / 60).toFixed(2) : '-'} s, ${after.length} in all; ${JSON.stringify(on.stats.kept)}`);
    expect(on.stats.kept.noSpot).toBeGreaterThan(0);
    expect(before).toEqual([]);
    expect(after.length).toBeGreaterThan(0);
    expect(after[0].tick - free).toBeLessThanOrEqual(180);
    expect(after.filter((m) => m.rank === null)).toEqual([]);
  }, 120_000);

  it('the frame is the one the game supplies; without one, 60° high and 16:9 wide', () => {
    const f = (i: B) => cameraFrame({ input: i } as B);
    expect((Math.atan(f({}).v) * 360) / Math.PI).toBeCloseTo(60, 6);
    expect(f({}).h / f({}).v).toBeCloseTo(16 / 9, 6);
    expect(f({ fovY: Math.PI / 2, aspect: 0.5 })).toEqual({ v: expect.closeTo(1, 9), h: expect.closeTo(0.5, 9) });
  });

  for (const [name, aspect] of [['wide 21:9', 21 / 9], ['16:9', 16 / 9], ['a tablet, 4:3', 4 / 3], ['a phone upright, 9:19.5', 9 / 19.5]] as const)
    it(`${name}: every strike opens with its whole figure on that screen, never within 3 m of the lens`, () => {
      const on = fight({ inView: true, hunt: true, aspect }), n = (lo: number, hi: number) => on.marks.filter((m) => m.side >= lo && m.side < hi).length;
      console.log(`[frame] ${name}: ${on.marks.length} marks, no nearer than he is ${on.marks.filter((m) => m.rank === 0).length}, nearer ${on.marks.filter((m) => m.rank === 1).length}, not in view ${on.marks.filter((m) => m.rank === null).length}; ahead (within 40°) ${n(0, 40)}, sides ${n(40, 140)}, behind ${n(140, 181)}; nearest to the lens ${Math.min(...on.marks.map((m) => m.lens)).toFixed(1)} m; kept ${JSON.stringify(on.stats.kept)}`);
      expect(on.marks.length).toBeGreaterThan(1);
      expect(on.marks.filter((m) => m.rank === null)).toEqual([]);
      expect(Math.min(...on.marks.map((m) => m.lens))).toBeGreaterThanOrEqual(3 - 1e-6);
    }, 120_000);
});
