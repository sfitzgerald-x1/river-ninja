// The master VAULTS a low solid only on the move (abilities v2 tree, decent seed 0, 54–60 s: pinned at a brazier's corner
// with the player standing beyond it, his steering's jump hopped him straight up, over and over — vy ≈ 10 m/s every
// ≈ 0.65 s — and an airborne master never commits, so he stood "ready" for 6 s).
import { describe, expect, it } from 'vitest';
import type { SimContext } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { box3, Rng, type Vec3 } from '../../../core/math';
import { CHAIN_RANGE, MASTER_AI, type DashStop } from './master';
import { at, engage, masterSpawn, setup, setupReal, solid, templeHall } from './testkit';

describe('the master vaults only on the move', () => {
  it('pinned at the brazier corner with the player standing 4 m beyond it: no take-off in place over 4 s, and he leaves the corner', () => {
    const w = setup(at(-11.9, 0, -9.3), masterSpawn({ x: -15.85, y: 0, z: -9.72 }, Math.PI / 2), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master;
    const start = { ...m.pos };
    let inPlace = 0;
    let airborne = 0;
    let wasUp = false;
    for (let i = 0; i < 240; i++) {
      w.step(emptyInput());
      const up = m.pos.y > 0.05;
      if (up) airborne++;
      if (up && !wasUp && Math.hypot(m.vel.x, m.vel.z) < 0.5) inPlace++;
      wasUp = up;
    }
    const left = Math.hypot(m.pos.x - start.x, m.pos.z - start.z);
    console.log(`[vault] take-offs in place ${inPlace}, airborne frames ${airborne} of 240, left the corner by ${left.toFixed(2)} m`);
    expect(inPlace).toBe(0);
    expect(left).toBeGreaterThan(1); // he is not pinned there: he goes round (or over) the brazier
  });

  it('(with the footwork) he WALKS ROUND the brazier: within 3 s of the engage beat he is within 2 m of the player, and his first attack is a real one, started within 6 s', () => {
    const w = setup(at(-11.9, 0, -9.3), masterSpawn({ x: -15.85, y: 0, z: -9.72 }, Math.PI / 2), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master;
    let firstTell = -1;
    let tellDist = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === m.id && firstTell < 0) {
        firstTell = w.sim.time;
        tellDist = Math.hypot(m.pos.x - w.player.pos.x, m.pos.z - w.player.pos.z);
      }
    });
    const t0 = w.sim.time;
    let closeAt = -1;
    for (let i = 0; i < 360; i++) {
      w.step(emptyInput());
      if (closeAt < 0 && Math.hypot(m.pos.x - w.player.pos.x, m.pos.z - w.player.pos.z) < 2) closeAt = w.sim.time - t0;
    }
    console.log(`[vault] within 2 m at +${closeAt.toFixed(2)} s; first tell at +${(firstTell - t0).toFixed(2)} s from ${tellDist.toFixed(2)} m`);
    expect(closeAt).toBeGreaterThan(0);
    expect(closeAt).toBeLessThan(1.2 + 3 + 0.5); // the 1.2 s engage beat, then about 3 s round the brazier
    expect(firstTell).toBeGreaterThan(0);
    expect(firstTell - t0).toBeLessThan(6);
    expect(tellDist).toBeLessThan(3.5); // a real attack: not a chain swung into the brazier from 4 m
  });
});

// (review of b36ea0c) the DASH'S OWN COLLISION decides a hand-back — never a ray to the player
describe("a dash-in cut short by a SOLID hands back to his approach; any other dash hands over to the chain", () => {
  type W = ReturnType<typeof setupReal>;
  type Priv = { startDashTell(c: SimContext, p: Vec3): boolean; cooldown: number; grounded: boolean; vaultBlockUntil: number; foot: { from: Vec3; to: Vec3 } | null };
  const priv = (w: W) => w.master as unknown as Priv;
  const fw = (w: W) => (w.master.view() as { footwork?: string }).footwork;
  const blank = () => {
    const l = templeHall();
    l.solids = l.solids.filter((s) => s.tag === 'hall' || s.tag === 'ceiling');
    return l;
  };
  const add = (l: ReturnType<typeof blank>, tag: string, x0: number, z0: number, x1: number, z1: number, h: number) => l.solids.push(solid(box3(x0, 0, z0, x1, h, z1), 'stone', tag));
  const pastBeat = (w: W) => {
    for (let i = 0; i < 200 && fw(w) === 'engage'; i++) w.step();
  };
  const forcedDash = (l: ReturnType<typeof blank>, playerAt: Vec3) => {
    const w = setupReal(playerAt, masterSpawn(at(0, 0, 0), 0), l);
    w.run(0.05);
    engage(w);
    pastBeat(w);
    const p = priv(w);
    p.grounded = true;
    p.cooldown = 0;
    expect(p.startDashTell(w.ctx(), w.player.pos)).toBe(true);
    let out = '';
    for (let i = 0; i < 50; i++) {
      w.step();
      if (w.master.debug().state !== 'foot') {
        out = w.master.debug().state;
        break;
      }
    }
    return { out, blocked: p.vaultBlockUntil > w.sim.time };
  };

  it('a 0.55 m riser he cannot step, with the player on a 0.40 m platform beyond it: hands back (and does not hop); a 0.35 m threshold: chains', () => {
    for (const [h, want] of [[0.55, 'idle'], [0.35, 'chainWindup']] as const) {
      const l = blank();
      add(l, 'riser', -0.8, 0.9, 0.8, 1.2, h);
      add(l, 'platform under the player', -0.8, 4.6, 0.8, 5.5, 0.4);
      const r = forcedDash(l, at(0, 0.4, 5));
      console.log(`[vault] ${h} m riser, player on the platform: ${r.out}, vault blocked ${r.blocked}`);
      expect(r.out).toBe(want);
      expect(r.blocked).toBe(want === 'idle');
    }
  });

  it('a COMPLETED glide beside a pillar: with the player standing he chains (no ray to the player cancels it); with the player sprinting away beyond his reach he hands back (the invariant: no chain from beyond reach)', () => {
    for (const flee of [false, true]) {
      const l = blank();
      add(l, 'near lane pillar', 0.28, 3.6, 1.48, 4.8, 7);
      const w = setupReal(at(0, 0, 5), masterSpawn(at(0, 0, 0), 0), l);
      w.run(0.05);
      engage(w);
      pastBeat(w);
      expect(priv(w).startDashTell(w.ctx(), w.player.pos)).toBe(true);
      let out = '';
      let pin: Vec3 | null = null;
      for (let i = 0; i < 40; i++) {
        w.step(flee && fw(w) === 'dashIn' ? scriptedInput(['forward', 'sprint'], [], [], 0) : undefined);
        if (!pin && fw(w) === 'dashIn') pin = { ...w.master.pos };
        if (w.master.debug().state !== 'foot') {
          out = w.master.debug().state;
          break;
        }
      }
      const travel = pin ? Math.hypot(w.master.pos.x - pin.x, w.master.pos.z - pin.z) : 0;
      const d = Math.hypot(w.master.pos.x - w.player.pos.x, w.master.pos.z - w.player.pos.z);
      console.log(`[vault] completed glide beside a pillar, player ${flee ? 'fleeing' : 'standing'}: ${out}, glide ${travel.toFixed(2)} m, ${d.toFixed(2)} m from the player`);
      expect(travel).toBeGreaterThan(2.1); // (completed: the pillar never cut it)
      expect(out).toBe(d <= CHAIN_RANGE + 1.6 ? 'chainWindup' : 'idle');
      expect(priv(w).vaultBlockUntil > w.sim.time).toBe(false); // (no solid stopped it: no vault block)
    }
  });

  it('a GRAZING pillar on the line of a naturally chosen dash: never a chain started from out of range after a dash it stopped', () => {
    const q = Math.SQRT1_2;
    let dashes = 0;
    let tells = 0;
    let farChains = 0;
    for (const d of [4, 4.5, 5]) for (const a of [0.7, 1, 1.3]) for (const v of [1.29, 1.4, 1.5]) {
      const l = blank();
      const bx = (a + v) * q;
      const bz = (a - v) * q;
      l.solids.push(solid(box3(bx - 0.6, 0, bz - 0.6, bx + 0.6, 7, bz + 0.6), 'stone', 'grazing pillar'));
      const w = setupReal(at(d * q, 0, d * q), masterSpawn(at(0, 0, 0), Math.PI / 4), l);
      w.run(0.05);
      engage(w);
      let was: string | undefined;
      let start: Vec3 | null = null;
      for (let i = 0; i < 330; i++) {
        w.step();
        const now = fw(w);
        if (now === 'dashTell' && was !== now) tells++;
        if (now === 'dashIn' && was !== now) {
          start = { ...w.master.pos };
          dashes++;
        }
        if (was === 'dashIn' && now !== 'dashIn' && start && w.master.debug().state === 'chainWindup' && Math.hypot(w.master.pos.x - w.player.pos.x, w.master.pos.z - w.player.pos.z) > 3.5 && Math.hypot(w.master.pos.x - start.x, w.master.pos.z - start.z) < 0.1) farChains++;
        was = now;
      }
    }
    console.log(`[vault] grazing pillars: ${tells} crouches, ${dashes} dash-ins, ${farChains} chains from beyond 3.5 m after a dash a solid stopped`);
    expect(tells).toBeGreaterThan(5); // (he does choose the dash here: a solid on its route hands back before the glide)
    expect(farChains).toBe(0);
  }, 120_000);
});

// (review of 72c708c) the dash's OWN travel decides, by ONE function: the FIRST thing met along it. A dash-in never
// starts its chain from beyond his first cut's reach and a stride unless it stopped at the player's BODY.
describe('a dash-in hands over by what actually stopped it — one answer, first contact along the step', () => {
  type W = ReturnType<typeof setupReal>;
  type Priv = { startDashTell(c: SimContext, p: Vec3): boolean; cooldown: number; grounded: boolean; vaultBlockUntil: number; lastDashHandOver: { stoppedBy: DashStop; d: number } | null; dashTravel(c: SimContext, from: Vec3, to: Vec3): { moved: Vec3; stoppedBy: DashStop } };
  const priv = (w: W) => w.master as unknown as Priv;
  const fw = (w: W) => (w.master.view() as { footwork?: string }).footwork;
  const LIMIT = CHAIN_RANGE + 1.6; // (his first cut's reach and its longest stride: 4.2 m)
  const blank = () => {
    const l = templeHall();
    l.solids = l.solids.filter((s) => s.tag === 'hall' || s.tag === 'ceiling');
    return l;
  };
  /** A forced dash at the player (optionally sprinting in once the dash starts): its outcome. */
  const dash = (l: ReturnType<typeof blank>, playerAt: Vec3, sprintIn: boolean, from = at(0, 0, 0)) => {
    const w = setupReal(playerAt, masterSpawn(from, Math.atan2(playerAt.x - from.x, playerAt.z - from.z)), l);
    w.run(0.05);
    engage(w);
    for (let i = 0; i < 200 && fw(w) === 'engage'; i++) w.step();
    const p = priv(w);
    p.grounded = true;
    p.cooldown = 0;
    if (!p.startDashTell(w.ctx(), w.player.pos)) return null;
    let start: Vec3 | null = null;
    p.lastDashHandOver = null;
    let out = '';
    for (let i = 0; i < 60; i++) {
      const sprint = sprintIn && fw(w) === 'dashIn';
      w.step(sprint ? scriptedInput(['forward', 'sprint'], [], [], Math.atan2(w.master.pos.x - w.player.pos.x, w.master.pos.z - w.player.pos.z)) : undefined);
      if (!start && fw(w) === 'dashIn') start = { ...w.master.pos };
      if (w.master.debug().state !== 'foot') {
        out = w.master.debug().state;
        break;
      }
    }
    const moved = start ? Math.hypot(w.master.pos.x - start.x, w.master.pos.z - start.z) : 0;
    const d = Math.hypot(w.master.pos.x - w.player.pos.x, w.master.pos.z - w.player.pos.z);
    // (review of 24cee69) the ACTUAL hand-over reason, recorded where the decision is made
    const stoppedBy = (p.lastDashHandOver as { stoppedBy: DashStop } | null)?.stoppedBy ?? 'refused';
    return { out, moved, d, stoppedBy, dashed: !!start, blocked: p.vaultBlockUntil > w.sim.time };
  };

  it('the reviewer\'s riser: 0.51 m across the dash, the player 5 m away — never a chain from where the dash did not move', () => {
    const l = blank();
    l.solids.push(solid(box3(-0.8, 0, 0.9, 0.8, 0.51, 1.2), 'stone', 'riser'));
    const r = dash(l, at(0, 0, 5), false)!;
    console.log(`[vault] 0.51 m riser, player at 5 m: ${r.out}, dash moved ${r.moved.toFixed(2)} m, stopped by ${r.stoppedBy}, ${r.d.toFixed(2)} m from the player`);
    if (r.out === 'chainWindup') {
      expect(r.d).toBeLessThanOrEqual(LIMIT + 1e-6);
      expect(r.moved).toBeGreaterThanOrEqual(0.3);
    }
  });

  it('the reviewer\'s post: a 10 cm post stops the dash before the player\'s body is reached → hands back, never "stopped at a body"', () => {
    // the player sprints in during the dash (body contact needs a player who closes); posts round where contact would be
    let solidFirst = 0;
    for (const off of [-0.7, -0.6, -0.5, 0.5, 0.6, 0.7]) for (const along of [1.4, 1.6, 1.8, 2.0]) {
      const q = Math.SQRT1_2;
      const l = blank();
      const cx = along * q + off * q;
      const cz = along * q - off * q;
      l.solids.push(solid(box3(cx - 0.05, 0, cz - 0.05, cx + 0.05, 2, cz + 0.05), 'stone', 'post'));
      const r = dash(l, at(4.5 * q, 0, 4.5 * q), true);
      if (!r) continue;
      // a post met first — on the preflight (no glide) or mid-glide — hands back with the vault blocked
      if (r.stoppedBy === 'solid' || r.stoppedBy === 'refused') {
        solidFirst++;
        expect(r.out).toBe('idle');
        expect(r.blocked).toBe(true);
      }
      if (r.out === 'chainWindup') expect(r.stoppedBy === 'body' || r.d <= LIMIT + 1e-6).toBe(true);
    }
    console.log(`[vault] posts near the contact point: ${solidFirst} dashes a post stopped first (all handed back)`);
    expect(solidFirst).toBeGreaterThan(0);
  });

  /** A world with the master at the origin facing the player at `pl`, and his private dash resolver. */
  const rig = (l: ReturnType<typeof blank>, pl: Vec3, from = at(0, 0, 0)) => {
    const w = setupReal(pl, masterSpawn(from, Math.atan2(pl.x - from.x, pl.z - from.z)), l);
    w.run(0.05);
    return { w, p: priv(w) };
  };
  it('Sol\'s post (review of 24cee69): a post the footprint meets at 4.0 cm stops a 45° dash before the player\'s body boundary at 7.5 cm → "solid", not "body"; met at 8.1 cm → "body"', () => {
    const q = Math.SQRT1_2;
    const gap = 0.5625 + 0.35 + 0.05; // (his radius + the player's + 0.05 m)
    const pl = at((gap + 0.075) * q, 0, (gap + 0.075) * q); // body contact 7.5 cm along the glide
    const to = at(2.2 * q, 0, 2.2 * q);
    for (const [entry, want] of [[0.04, 'solid'], [0.081, 'body']] as [number, DashStop][]) {
      const l = blank();
      const x0 = 0.5625 + entry * q; // (the footprint's +x face reaches the post's -x face `entry` m along)
      l.solids.push(solid(box3(x0, 0, -0.05, x0 + 0.1, 2, 0.05), 'stone', 'post'));
      const { w, p } = rig(l, pl);
      const r = p.dashTravel(w.ctx(), { ...w.master.pos }, to);
      const along = Math.hypot(r.moved.x, r.moved.z);
      console.log(`[vault] post met at ${(entry * 100).toFixed(1)} cm, body at 7.5 cm: stopped by ${r.stoppedBy} after ${(along * 100).toFixed(1)} cm`);
      expect(r.stoppedBy).toBe(want);
      expect(along).toBeLessThanOrEqual(Math.min(entry, 0.075) + 1e-3);
      expect(along).toBeGreaterThan(Math.min(entry, 0.075) - 0.01);
    }
  });
  it('Sol\'s thin post (review of f2933cd): a post the footprint enters at 4.0 cm and LEAVES at 7.0 cm, before a body boundary at 7.5 cm, stops the dash as "solid" — in the resolver and in the live hand-over (vault blocked)', () => {
    const q = Math.SQRT1_2;
    const gap = 0.5625 + 0.35 + 0.05;
    const pl = at((gap + 0.075) * q, 0, (gap + 0.075) * q);
    const to = at(2.2 * q, 0, 2.2 * q);
    // the footprint's +x face reaches the post's -x face 4.0 cm along; its -z face... the post is crossed by the corner:
    // entry when the +x face passes x0 (4.0 cm along), exit when the -z face passes the post's +z face (7.0 cm along)
    const x0 = 0.5625 + 0.04 * q;
    const zTop = -0.5625 + 0.07 * q;
    const post = () => {
      const l = blank();
      l.solids.push(solid(box3(x0, 0, zTop - 0.1, x0 + 0.3, 2, zTop), 'stone', 'thin post'));
      return l;
    };
    {
      const { w, p } = rig(post(), pl);
      const r = p.dashTravel(w.ctx(), { ...w.master.pos }, to);
      const along = Math.hypot(r.moved.x, r.moved.z);
      console.log(`[vault] thin post (4.0 → 7.0 cm), body at 7.5 cm: stopped by ${r.stoppedBy} after ${(along * 100).toFixed(1)} cm`);
      expect(r.stoppedBy).toBe('solid');
      expect(along).toBeLessThanOrEqual(0.04 + 1e-3);
      expect(along).toBeGreaterThan(0.03);
    }
    // the LIVE glide and hand-over: his dash-in already gliding along the 45° line (the player at contact 7.5 cm ahead, as a
    // player who closed in during the crouch): one tick of the real per-tick resolver, then the real hand-over
    {
      const { w, p } = rig(post(), pl);
      const L = p as unknown as { foot: unknown; setState(s: string): void; stateT: number; grounded: boolean };
      L.grounded = true;
      L.foot = { kind: 'dashIn', from: { ...w.master.pos }, to, dur: MASTER_AI.foot.dash.time, floorY: w.master.pos.y };
      L.setState('foot');
      p.lastDashHandOver = null;
      for (let i = 0; i < 3 && w.master.debug().state === 'foot'; i++) w.step();
      const h = p.lastDashHandOver as { stoppedBy: DashStop; d: number } | null;
      console.log(`[vault] thin post, live glide: ${w.master.debug().state}, hand-over ${h?.stoppedBy}, vault blocked ${p.vaultBlockUntil > w.sim.time}`);
      expect(h?.stoppedBy).toBe('solid');
      expect(w.master.debug().state).not.toBe('chainWindup');
      expect(p.vaultBlockUntil > w.sim.time).toBe(true);
    }
  });
  it('Sol\'s stairs (review of 24cee69): two 0.33 m steps down — the preflight and the glide agree: the full 2.20 m, he ends on the floor, and chains', () => {
    const l = blank();
    l.solids.push(solid(box3(-3, 0, -3, 3, 0.66, 0.8), 'stone', 'landing'));
    l.solids.push(solid(box3(-3, 0, 0.8, 3, 0.33, 1.6), 'stone', 'step'));
    const pl = at(0, 0, 5);
    const { w, p } = rig(l, pl, at(0, 0.66, 0));
    for (let i = 0; i < 30; i++) w.step();
    const from = { ...w.master.pos };
    const r = p.dashTravel(w.ctx(), from, at(0, 0, from.z + 2.2));
    console.log(`[vault] two steps down: preflight from y ${from.y.toFixed(2)}: ${r.stoppedBy}, to z ${r.moved.z.toFixed(2)} y ${r.moved.y.toFixed(2)}`);
    expect(r.stoppedBy).toBe('none');
    expect(r.moved.z - from.z).toBeCloseTo(2.2, 2);
    expect(r.moved.y).toBeCloseTo(0, 2);
    // the live dash (forced): the same answer, then the chain
    const res = dash(l, pl, false, at(0, 0.66, 0));
    console.log(`[vault] two steps down, live: ${res?.out}, moved ${res?.moved.toFixed(2)} m, reason ${res?.stoppedBy}, ${res?.d.toFixed(2)} m from the player`);
    expect(res?.stoppedBy).toBe('none');
    expect(res?.moved).toBeGreaterThan(2.1);
    expect(res?.out).toBe('chainWindup');
  });

  it('SWEEP, 500 placements: one post / riser / pillar (w 0.1–1.5 m, h 0.3–3 m) within 6 m, the player at 3.5–6 m on any bearing — every chain after a dash starts within reach or at the body; none from a dash that moved < 0.3 m', () => {
    const rng = new Rng(0x7a17);
    let chains = 0;
    let handBacks = 0;
    let bodies = 0;
    let preflight = 0;
    const bad: string[] = [];
    for (let i = 0; i < 500; i++) {
      const a = rng.range(0, Math.PI * 2);
      const pd = rng.range(3.5, 6);
      const player = at(Math.sin(a) * pd, 0, Math.cos(a) * pd);
      const wdt = rng.range(0.1, 1.5);
      const h = rng.range(0.3, 3);
      // mostly on or near the dash's line; some anywhere within 6 m
      const near = rng.chance(0.75);
      const t = near ? rng.range(0.6, pd - 0.6) : rng.range(0, 6);
      const b = near ? a + rng.range(-0.35, 0.35) : rng.range(0, Math.PI * 2);
      const cx = Math.sin(b) * t;
      const cz = Math.cos(b) * t;
      if (Math.hypot(cx, cz) < MASTER_AI.foot.dash.maxDist * 0 + 0.9 || Math.hypot(cx - player.x, cz - player.z) < 0.6 + wdt / 2) continue; // (not on either body)
      const l = blank();
      l.solids.push(solid(box3(cx - wdt / 2, 0, cz - wdt / 2, cx + wdt / 2, h, cz + wdt / 2), 'stone', 'sweep'));
      const r = dash(l, player, rng.chance(0.5));
      if (!r) continue;
      if (!r.dashed) {
        if (r.blocked) preflight++; // (a solid on the route: handed back before any glide)
        continue;
      }
      if (r.out === 'chainWindup') {
        chains++;
        if (r.stoppedBy === 'body') bodies++;
        if (r.stoppedBy !== 'body' && (r.d > LIMIT + 1e-6 || r.moved < 0.3 - 1e-6)) bad.push(`#${i} chain from ${r.d.toFixed(2)} m after a ${r.moved.toFixed(2)} m dash (${r.stoppedBy}); post w ${wdt.toFixed(2)} h ${h.toFixed(2)} at (${cx.toFixed(2)}, ${cz.toFixed(2)})`);
      } else handBacks++;
    }
    console.log(`[vault] sweep: ${chains} chains (${bodies} at the body), ${handBacks} hand-backs after a glide, ${preflight} refused on the route (a solid); violations ${bad.length}${bad.length ? '\n  ' + bad.slice(0, 5).join('\n  ') : ''}`);
    expect(bad).toEqual([]);
    expect(chains).toBeGreaterThan(50);
  }, 600_000);
});
