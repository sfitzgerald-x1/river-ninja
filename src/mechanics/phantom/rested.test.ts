// THE RESTED POSE (the Mechanics Lead's ruling): an arrival and a strike's landing are judged where physics rests the body —
// on the highest support under its footprint, a rise a walker can step up (MOVE.stepHeight) being support — not at the height
// of the ground under its centre, where on any slope over ~5° and on any flight of steps the uphill part of the body was
// "inside" the hill or the next step. Real fights: one leashed white assassin, a player standing still.
import { describe, expect, it } from 'vitest';
import { box3, Rng, type Vec3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { MOVE, PHANTOM } from '../shared/tuning';
import { checkAppear, H, landingFor, leapClear, R, restedAt, searchAppearPoint, standable } from './appear';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const rad = (d: number) => (d * Math.PI) / 180;

/** arrivals the search finds over 16 facings, and the first tell and hit of a live fight, for a player at (0, 0) */
function row(level: ReturnType<typeof flatLevel>, y: (x: number, z: number) => number, seconds = 12) {
  const w = setup([spawn(901, at(0, y(0, 6), 6), Math.PI, 'phantom', { groupId: 9 })], at(0, y(0, 0) + 0.3, 0), level) as B;
  const p = w.player, ev = { tell: -1, hit: -1, swing: -1, minWarn: Infinity };
  w.sim.events.on('enemyTelegraph', (e: B) => e.enemyId === 901 && (ev.tell = w.sim.time));
  w.sim.events.on('swipe', (e: B) => e.ownerId === 901 && ev.swing < 0 && (ev.swing = w.sim.time));
  w.sim.events.on('hit', (e: B) => {
    if (e.attackerId !== 901 || e.targetId !== p.id || !(e.damage > 0) || ev.hit >= 0) return;
    ev.hit = w.sim.time;
    ev.minWarn = w.sim.time - ev.tell;
  });
  w.run(0.5); // (he comes to rest)
  let found = 0;
  for (let f = 0; f < 16; f++) {
    p.yaw = (f * Math.PI) / 8;
    if (searchAppearPoint(w.ctx(), null, p, { ...p.pos }, 5 + f).chosen) found++;
  }
  p.yaw = 0;
  alertOn(w, w.phantoms[0]);
  for (let i = 0; i < seconds * 60 && ev.hit < 0; i++) w.step();
  return { found, ...ev, w };
}
const plane = (deg: number) => (x: number, z: number) => (x * 0.6 + z * 0.8) * Math.tan(rad(deg));
/** a flight of `n` steps rising along +z through (0, 0), he on its middle step */
function flight(riser: number, tread: number, n = 24): { solids: Solid[]; y: (x: number, z: number) => number } {
  const z0 = -(n / 2) * tread - tread / 2, solids: Solid[] = [];
  for (let k = 0; k < n; k++) solids.push(solid(box3(-6, -1, z0 + k * tread, 6, (k + 1) * riser, z0 + n * tread + 12)));
  return { solids, y: (_x, z) => Math.max(0, Math.min(n, Math.floor((z - z0) / tread) + 1)) * riser };
}
const cell = (r: ReturnType<typeof row>) => `${String(r.found).padStart(2)}/16 ${r.hit >= 0 ? `hit ${r.hit.toFixed(1)}s` : 'no hit'}`;

describe('arrivals and landings at the rested pose', () => {
  it('THE SLOPE SWEEP, 0–50°: he is reached, with the full tell, on every slope whose footprint standable admits (≤ 25° here)', () => {
    const out: string[] = [];
    for (let deg = 0; deg <= 50; deg += 5) {
      const h = plane(deg);
      const r = row(flatLevel([], [], h), h);
      out.push(`${deg}° ${cell(r)}`);
      if (deg <= 25) {
        expect(r.found, `${deg}°: arrivals`).toBeGreaterThan(0);
        expect(r.hit, `${deg}°: hit`).toBeGreaterThan(0);
        expect(r.minWarn).toBeGreaterThanOrEqual(PHANTOM.appearTell - 1e-6);
      }
    }
    console.log(`[rested slope] ${out.join(' · ')}`);
  }, 120_000);

  it('THE STEP SWEEP, risers 0.1–0.6 m × treads 0.3–1.0 m', () => {
    for (const riser of [0.1, 0.2, 0.278, 0.3, 0.4, 0.5, 0.6]) {
      const out: string[] = [];
      for (const tread of [0.3, 0.367, 0.533, 0.7, 1.0]) {
        const f = flight(riser, tread);
        const r = row(flatLevel(f.solids), f.y);
        out.push(`tread ${tread}: ${cell(r)}`);
        if (riser <= 0.3 && tread >= 0.36) {
          expect(r.found, `riser ${riser} tread ${tread}`).toBeGreaterThan(0);
          expect(r.hit, `riser ${riser} tread ${tread}: hit`).toBeGreaterThan(0);
          expect(r.minWarn).toBeGreaterThanOrEqual(PHANTOM.appearTell - 1e-6);
        }
      }
      console.log(`[rested steps] riser ${riser} | ${out.join(' | ')}`);
    }
  }, 240_000);

  describe('still refused', () => {
    const judge = (solids: Solid[], x: number, y: number, z = 5.5, h: (x: number, z: number) => number = () => 0) => {
      const w = setup([spawn(901, at(0, 0, 30), Math.PI, 'phantom', { groupId: 9 })], at(0, 0.01, 0), flatLevel(solids, [], h), Math.PI) as B;
      w.run(0.2);
      return checkAppear(w.ctx(), w.phantoms[0], w.player, { ...w.player.pos }, { x, y: y + 0.001, z }) as string | null;
    };
    it('control: open ground, and the same spot half on a step he could climb', () => {
      expect(judge([], 0, 0)).toBeNull();
      const ledge = solid(box3(0.1, 0, 4, 3, MOVE.stepHeight, 7));
      expect(judge([ledge], 0, MOVE.stepHeight)).toBeNull();
    });
    it('half on a ledge taller than a step: a solid in the body', () => {
      expect(judge([solid(box3(0.1, 0, 4, 3, MOVE.stepHeight + 0.05, 7))], 0, 0)).toBe('solid');
    });
    it('half over a drop, its centre on the edge', () => {
      expect(judge([solid(box3(-3, 0, 4, 0.1, 0.8, 7))], 0, 0.8)).toBe('edge');
    });
    it('its centre over the drop, a corner on the ledge', () => {
      expect(judge([solid(box3(-3, 0, 4, -0.1, 0.8, 7))], 0, 0.8)).toBe('floor');
    });
    it('half on a tree trunk’s top, however low: never support', () => {
      expect(judge([solid(box3(0.1, 0, 4, 3, 0.3, 7), 'wood', 'trunk')], 0, 0)).toBe('solid');
    });
  });

  it('physics agrees: every accepted pose of 3,000 random ones on steps, slopes and kerbs is where the body rests, to 2 cm', () => {
    let s = 7;
    const r = (a: number, b: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), a + ((b - a) * s) / 2 ** 32);
    let ok = 0, raised = 0;
    const wrong: string[] = [];
    for (let k = 0; k < 60; k++) {
      const deg = r(0, 30), h = plane(k % 2 ? deg : 0);
      const solids = Array.from({ length: 8 }, () => {
        const x = r(-6, 6), z = r(-6, 6), a = r(0.3, 2), b = r(0.3, 2);
        return solid(box3(x - a, h(x, z) - 3, z - b, x + a, h(x, z) + r(-0.2, 0.6), z + b));
      });
      const w = setup([], at(0, 60, 40), flatLevel(solids, [], h)) as B, ctx = w.ctx(), ph = ctx.physics;
      for (let i = 0; i < 50; i++) {
        const x = r(-6, 6), z = r(-6, 6), g = ph.groundHeight(x, z, 50).y;
        const land = landingFor(ctx, { x, y: g, z: z + 6 }, { x, y: g, z: z - 1.1 }); // (the landing pose over (x, z))
        if (standable(ctx, land) !== null || !ph.isFree({ min: { x: land.x - R, y: land.y + 0.001, z: land.z - R }, max: { x: land.x + R, y: land.y + H, z: land.z + R } })) continue;
        ok++;
        if (land.y - ph.groundHeight(land.x, land.z, land.y + 0.2).y > 0.02) raised++;
        const q = { ...land }, body = { pos: q, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
        for (let n = 0; n < 60; n++) {
          body.vel.y -= 20 * FIXED_DT;
          ph.moveAndCollide(body, FIXED_DT, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
        }
        if (Math.hypot(q.x - land.x, q.z - land.z) > 0.02 || Math.abs(q.y - land.y) > 0.02) wrong.push(`(${land.x.toFixed(2)}, ${land.y.toFixed(2)}, ${land.z.toFixed(2)}) → (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`);
      }
    }
    console.log(`[rested physics] accepted ${ok} (${raised} of them raised above the ground under the centre), moved by physics ${wrong.length} ${wrong.slice(0, 3).join(' | ')}`);
    expect(ok).toBeGreaterThan(500);
    expect(raised).toBeGreaterThan(50);
    expect(wrong).toEqual([]);
  }, 120_000);

  it('the leap itself reaches a landing on a flight (W4’s: riser 0.278 m, tread 0.367 m), down it and up it', () => {
    const f = flight(0.278, 0.367);
    const w = setup([], at(0, f.y(0, 0) + 0.3, 0), flatLevel(f.solids)) as B;
    w.run(0.5);
    const ctx = w.ctx(), him = { ...w.player.pos };
    for (const z of [5, -5]) {
      const from = { x: 0, y: f.y(0, z) + 0.001, z };
      expect(leapClear(ctx, from, landingFor(ctx, from, him), [w.player]), `from z ${z}`).toBe(true);
    }
  });

  // WHAT HOLDS A BODY UP: whatever physics leaves it on (settledAt), within standable's limits on overhang. He stands 5 m off.
  const place = (solids: Solid[], x = 0, z = 0) => {
    const w = setup([spawn(901, at(30, 0, 30), 0, 'phantom', { groupId: 9 })], at(0, 0.01, -5), flatLevel(solids), Math.PI) as B; // (he looks away: nothing is refused as in his view)
    w.run(0.2);
    const g = w.sim.physics.groundHeight(x, z, 1), p = restedAt(w.ctx(), { x, y: g.y + 0.001, z });
    const why = checkAppear(w.ctx(), null, w.player, { ...w.player.pos }, p, undefined, undefined);
    // (physics, asked independently: does it leave a body put there where it is?)
    const pos = { ...p }, body = { pos, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
    for (let n = 0; n < 60; n++) {
      body.vel.y -= 20 * FIXED_DT;
      w.sim.physics.moveAndCollide(body, FIXED_DT, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    }
    return { y: p.y - 0.001, why, stays: Math.hypot(pos.x - p.x, pos.y - p.y, pos.z - p.z) <= 0.02 };
  };
  // PHYSICS DECIDES (settledAt): no rule about which shapes carry a body, so these rows ask one thing of each: an accepted stance is one
  // physics leaves alone. (Two shape rules went before it; the reviewer's next shape broke each.)
  it('the reviewers’ shapes: a sliver, pads under two corners at 28 and 30 cm, a 28 cm side with a 30 cm stud, lone studs: refused, or at rest where it is put', () => {
    const pad = (x: number, z: number, h: number, a = 0.008) => solid(box3(x - a, -1, z - a, x + a, h, z + a));
    const shapes: [string, B[]][] = [
      ['a 3 × 9 cm rail, 39 cm', [solid(box3(0.18, -1, -0.045, 0.21, 0.39, 0.045))]],
      ['pads 28 / 30 cm under two neighbouring corners', [pad(0.315, -0.315, 0.28), pad(0.315, 0.315, 0.3)]],
      ['a 28 cm kerb under a side, a 30 cm stud opposite', [solid(box3(0.1, -1, -1, 2, 0.28, 1)), pad(-0.16, 0, 0.3)]],
      ['a 9 mm stud', [pad(0.2, 0.1, 0.009)]],
      ['a 22 mm stud', [pad(0.2, 0.1, 0.022)]],
      ['one 39 cm corner', [pad(0.315, -0.315, 0.39)]],
      ['a kerb’s end under one corner', [solid(box3(0.1, -1, 0.1, 3, 0.15, 3))]],
    ];
    for (const [name, q] of shapes) {
      const r = place(q);
      console.log(`[settle] ${name}: ${r.why ?? `stands at ${r.y.toFixed(3)} m`}`);
      if (r.why === null) expect(r.stays, name).toBe(true);
    }
  });
  it('4,000 random floors of pads, studs, rails and kerbs: every stance accepted is one physics leaves where it is', () => {
    const r = new Rng(77);
    let ok = 0, moved = 0;
    for (let n = 0; n < 4000; n++) {
      const q: B[] = [];
      for (let k = 0; k < 1 + Math.floor(r.next() * 4); k++) {
        const x = r.range(-0.6, 0.6), z = r.range(-0.6, 0.6), a = r.next() < 0.5 ? r.range(0.004, 0.03) : r.range(0.03, 0.8), b = r.next() < 0.5 ? a : r.range(0.004, 1);
        q.push(solid(box3(x - a, -1, z - b, x + a, r.range(0.005, 0.42), z + b)));
      }
      const e = place(q);
      if (e.why !== null) continue;
      ok++;
      if (!e.stays) moved++;
    }
    console.log(`[settle] random floors: ${ok} of 4000 accepted, ${moved} moved by physics`);
    expect(moved).toBe(0);
    expect(ok).toBeGreaterThan(400);
  }, 120_000);
  it('LIVE, on ground strewn with such junk: no assassin moves on the ticks after its portal opens, nor drops or slides as its cut lands', () => {
    const r = new Rng(5);
    let marks = 0, lands = 0, worstMark = 0, worstLand = 0;
    for (let n = 0; n < 24; n++) {
      const q: B[] = [];
      for (let k = 0; k < 260; k++) {
        const a = r.range(0, 2 * Math.PI), d = r.range(1.2, 9), x = Math.sin(a) * d, z = Math.cos(a) * d, w0 = r.next() < 0.6 ? r.range(0.004, 0.03) : r.range(0.03, 0.4);
        q.push(solid(box3(x - w0, -1, z - w0, x + w0, r.range(0.01, 0.4), z + w0)));
      }
      const w = setup([spawn(901, at(0, 0.5, 11), Math.PI, 'phantom', { groupId: 9 })], at(0, 0.01, 0), flatLevel(q), (n * Math.PI) / 5) as B, h = w.phantoms[0];
      let opened: B = null, landed: B = null;
      w.sim.events.on('teleport', (e: B) => e.phase === 'appear' && ((opened = { ...e.to }), marks++));
      w.sim.events.on('swipe', (e: B) => e.ownerId === 901 && ((landed = { ...h.pos, k: 0 }), lands++));
      w.run(0.4);
      alertOn(w, h);
      for (let k = 0; k < 900; k++) {
        w.player.hpNow = 6;
        Object.assign(w.player.pos, { x: 0, z: 0 });
        w.step();
        if (opened && h.seq === 'tell') worstMark = Math.max(worstMark, Math.hypot(h.pos.x - opened.x, h.pos.y - opened.y, h.pos.z - opened.z));
        else opened = null;
        if (landed && h.seq === 'recover' && landed.k++ < 20) worstLand = Math.max(worstLand, Math.hypot(h.pos.x - landed.x, h.pos.y - landed.y, h.pos.z - landed.z));
      }
    }
    console.log(`[settle] live on junk: ${marks} portals, the most one moved ${(1000 * worstMark).toFixed(1)} mm; ${lands} cuts, the most a landed body moved ${(1000 * worstLand).toFixed(1)} mm`);
    expect(marks).toBeGreaterThan(20);
    expect(worstMark).toBeLessThanOrEqual(0.0015);
    expect(worstLand).toBeLessThanOrEqual(0.02);
  }, 240_000);
  // THE PALACE GARDEN's PUSH (the combat coder's sweep on c04a7400): a portal at (−21.84, 67.98, 861.63), on the crest of the moat's bank
  // beside the top step of its stair. Put at the height of the ground under its centre, the body was 2 cm inside that step, and physics
  // threw it 47.7 cm aside in two ticks. The bank's profile and the stair's ten steps as they stood, moved to the origin.
  it('the palace garden’s bank beside its stair, (−21.84, 67.98, 861.63): there and for 30 cm about, every stance accepted stays where it is put', () => {
    const bank = [[-3, -3], [-2, -3], [-1, -1.5], [0, 0], [1, -0.15], [2, -0.3], [3, -0.3]];
    const h = (x: number) => {
      const c = Math.max(-3, Math.min(2.999, x)), i = Math.floor(c) + 3;
      return bank[i][1] + (bank[i + 1][1] - bank[i][1]) * (c - bank[i][0]);
    };
    const stair = Array.from({ length: 10 }, (_, k) => solid(box3(-3.3 + 0.33 * k, -4, -0.5, 0, -2.7 + 0.3 * k, 2)));
    const w = setup([spawn(901, at(30, h(30), 30), 0, 'phantom', { groupId: 9 })], at(0.16, h(0.16) + 0.01, -5.4), flatLevel(stair, [], h), Math.PI) as B;
    w.run(0.2);
    const ph = w.sim.physics, ctx = w.ctx();
    const pushed = (q: Vec3) => {
      const body = { pos: { ...q }, vel: { x: 0, y: -20 * FIXED_DT, z: 0 }, radius: R, height: H };
      for (let n = 0; n < 2; n++) ph.moveAndCollide(body, FIXED_DT, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      return Math.hypot(body.pos.x - q.x, body.pos.z - q.z);
    };
    // (the control: at the old height the push is there)
    expect(pushed({ x: 0.16, y: h(0.16) + 0.001, z: -0.37 })).toBeGreaterThan(0.3);
    let kept = 0, worst = 0;
    for (let dx = -0.3; dx <= 0.301; dx += 0.03)
      for (let dz = -0.3; dz <= 0.301; dz += 0.03) {
        const x = 0.16 + dx, z = -0.37 + dz, p = restedAt(ctx, { x, y: ph.groundHeight(x, z, 1).y + 0.001, z });
        if (checkAppear(ctx, null, w.player, { ...w.player.pos }, p) !== null) continue;
        kept++;
        worst = Math.max(worst, pushed(p));
      }
    console.log(`[settle] the garden’s bank: ${kept} of 441 stances accepted, the most one is pushed ${(1000 * worst).toFixed(1)} mm`);
    expect(kept).toBeGreaterThan(100);
    expect(worst).toBeLessThanOrEqual(0.02);
  });
  it('a kerb under a whole side: it stands on the kerb, and physics leaves it there', () => {
    for (const h of [0.05, 0.15, 0.28]) {
      const r = place([solid(box3(0.1, -1, -3, 3, h, 3))]);
      expect(r, `${h} m`).toMatchObject({ why: null, stays: true });
      expect(r.y).toBeCloseTo(h, 6);
    }
  });
  it('the lip of a 39 cm drop: its centre on the slab and a side over the drop, refused; a whole side on the slab and its centre off, it stands there as on a stair', () => {
    const lip = (edge: number) => place([solid(box3(edge, -1, -3, 3, 0.39, 3))]);
    expect(lip(-0.1).why).toBe('edge');
    expect(lip(0.1)).toMatchObject({ why: null, stays: true });
    // (a hairline of its side on the slab: physics holds it there, so it may stand)
    expect(lip(0.34)).toMatchObject({ why: null, stays: true });
  });
  it('a post narrower than the body, 39 cm high, under its centre: refused', () => expect(place([solid(box3(-0.15, -1, -0.15, 0.15, 0.39, 0.15))]).why).toBe('edge'));
  it('a 10 cm gap between two slabs under its centre: it stands across it, all four corners on them, as physics does; one 1 m deep under its centre, refused', () => {
    const slabs = (h: number) => [solid(box3(-3, -1, -3, -0.05, h, 3)), solid(box3(0.05, -1, -3, 3, h, 3))];
    for (const h of [0.25, 0.39]) expect(place(slabs(h)), `${h} m`).toMatchObject({ why: null, stays: true });
    expect(place(slabs(1)).why).not.toBeNull();
  });

  // GENTLE SLOPES (the reviewer's 24 changed traces; the Lead: not a fault): the same strike at the same moment as on main, its
  // pose lifted by the rise of the slope under its footprint. MAIN's figures below were taken on its parent, 41bd1ad7.
  it('0–15°: the mark tick, cut tick and damage of every fight are main’s; its poses are main’s on the flat, and at main’s spot lifted at most 12 cm on a slope', () => {
    const at3 = (q: { x: number; y: number; z: number }) => [q.x, q.y, q.z].map((v) => v.toFixed(4)).join(',');
    const out: string[] = [], poses: string[] = [];
    for (const deg of [0, 5, 10, 14, 15]) {
      const row: string[] = [];
      for (let f = 0; f < 8; f++) {
        const h = plane(deg), yaw = (f * Math.PI) / 4;
        const w = setup([spawn(901, at(0, h(0, 6), 6), Math.PI, 'phantom', { groupId: 9 })], at(0, h(0, 0) + 0.3, 0), flatLevel([], [], h), yaw) as B;
        const ev = { mark: -1, cut: -1, damage: 0, mark3: '', cut3: '' };
        let k = 0;
        w.sim.events.on('teleport', (e: B) => e.phase === 'appear' && ev.mark < 0 && ((ev.mark = k), (ev.mark3 = at3(e.to))));
        w.sim.events.on('swipe', (e: B) => e.ownerId === 901 && ev.cut < 0 && ((ev.cut = k), (ev.cut3 = at3(w.phantoms[0].pos))));
        w.sim.events.on('hit', (e: B) => e.attackerId === 901 && ev.damage === 0 && (ev.damage = e.damage));
        w.run(0.5);
        w.player.yaw = yaw;
        alertOn(w, w.phantoms[0]);
        for (; k < 600 && ev.damage === 0; k++) w.step();
        row.push(`${ev.mark}/${ev.cut}/${ev.damage}`);
        poses.push(`${ev.mark3};${ev.cut3}`);
      }
      out.push(`${deg}° ${row.join(' ')}`);
    }
    console.log(`[gentle] ${out.join(' · ')}`);
    console.log(`[gentle poses] ${poses.join(' ')}`);
    expect(out).toEqual(MAIN_GENTLE.ticks);
    // (on 15° the slope opens more points, so a fight may take another arrival spot than main: named, and nothing else differs)
    const other: string[] = [], lift: number[] = [];
    const main = MAIN_GENTLE.poses.split(' ');
    poses.forEach((q, n) => {
      const [m, c] = [q, main[n]].map((v) => v.split(';').map((u) => u.split(',').map(Number)));
      for (const k of [0, 1]) {
        if (Math.hypot(m[k][0] - c[k][0], m[k][2] - c[k][2]) > 0.002) other.push(`${n}${k ? 'cut' : 'mark'}`);
        else lift.push(Math.abs(m[k][1] - c[k][1]));
        if (n < 8) expect(q, 'the flat').toBe(main[n]);
      }
    });
    console.log(`[gentle] poses at main's spot ${lift.length} of 80, lifted at most ${(100 * Math.max(...lift)).toFixed(1)} cm; another spot: ${other.join(' ') || 'none'}`);
    expect(Math.max(...lift)).toBeLessThanOrEqual(0.12);
    expect(other.filter((q) => parseInt(q, 10) < 32), 'to 14°: every spot is main’s').toEqual([]);
  });
});
const MAIN_GENTLE: { ticks: string[]; poses: string } = {
  ticks: [
    '0° 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1',
    '5° 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1',
    '10° 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1 76/124/1',
    '14° 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1',
    '15° 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1 77/125/1',
  ],
  poses: '-3.1820,0.0010,-3.1820;-0.7778,0.0010,-0.7778 -4.5000,0.0010,-0.0000;-1.1000,0.0010,-0.0000 -3.1820,0.0010,3.1820;-0.7778,0.0010,0.7778 -0.0000,0.0010,4.5000;-0.0000,0.0010,1.1000 3.1820,0.0010,3.1820;0.7778,0.0010,0.7778 4.5000,0.0010,0.0000;1.1000,0.0010,0.0000 3.1820,0.0010,-3.1820;0.7778,0.0010,-0.7778 0.0000,0.0010,-4.5000;0.0000,0.0010,-1.1000 -3.1820,-0.3459,-3.1820;-0.7778,-0.0943,-0.7778 -4.5000,-0.1923,-0.0000;-1.1000,-0.0567,-0.0000 -3.1820,0.0995,3.1820;-0.7778,0.0146,0.7778 -0.0000,0.3588,4.5000;-0.0000,0.0780,1.1000 3.1820,0.4336,3.1820;0.7778,0.0963,0.7778 4.5000,0.2801,0.0000;1.1000,0.0587,0.0000 3.1820,-0.0118,-3.1820;0.7778,-0.0126,-0.7778 0.0000,-0.2711,-4.5000;0.0000,-0.0760,-1.1000 -3.1820,-0.6981,-3.1820;-0.7778,-0.1910,-0.7778 -4.5000,-0.3887,-0.0000;-1.1000,-0.1154,-0.0000 -3.1820,0.1996,3.1820;-0.7778,0.0284,0.7778 -0.0000,0.7222,4.5000;-0.0000,0.1562,1.1000 3.1820,0.8729,3.1820;0.7778,0.1930,0.7778 4.5000,0.5635,0.0000;1.1000,0.1174,0.0000 3.1820,-0.0248,-3.1820;0.7778,-0.0264,-0.7778 0.0000,-0.5474,-4.5000;0.0000,-0.1542,-1.1000 -3.1820,-0.9875,-3.1820;-0.7778,-0.2705,-0.7778 -4.5000,-0.5500,-0.0000;-1.1000,-0.1636,-0.0000 -3.1820,0.2818,3.1820;-0.7778,0.0398,0.7778 -0.0000,1.0208,4.5000;-0.0000,0.2204,1.1000 3.1820,1.2339,3.1820;0.7778,0.2725,0.7778 4.5000,0.7964,0.0000;1.1000,0.1656,0.0000 3.1820,-0.0355,-3.1820;0.7778,-0.0378,-0.7778 0.0000,-0.7744,-4.5000;0.0000,-0.2184,-1.1000 -3.1820,-1.0614,-3.1820;-0.7778,-0.2908,-0.7778 -4.5000,-0.5912,-0.0000;-1.1000,-0.1758,-0.0000 -3.1820,0.3028,3.1820;-0.7778,0.0427,0.7778 -0.0000,1.0969,4.5000;-0.0000,0.2368,1.1000 5.3033,2.1217,5.3033;0.7778,0.2928,0.7778 5.3033,2.1217,5.3033;0.7778,0.2928,0.7778 5.3033,2.1217,5.3033;0.7778,0.2928,0.7778 0.0000,-0.8323,-4.5000;0.0000,-0.2348,-1.1000',
};
