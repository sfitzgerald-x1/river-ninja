// TEST HELPER: the REAL player for the world's "can he get there" rows, with his real combat kit (no Phase: that is `phaseKit`, the
// movement coder's), and the chains of moves he tries. A player made without `combat` ignores the attack key, and a spin is a HOLD of
// 0.3 s and a release, not a tap: rows that mean "with a spin" count the spins that really fired in the air (`AirSpins`).
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import type { Sim } from '../core/sim';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';

export type RealPlayer = ReturnType<typeof createPlayer>;
/** [ticks of run-up, double jump, dash, wall kicks, attack held from … to]: ticks after take-off; the attack may be held from before it */
export type Chain = readonly [run: number, dj: number | null, dash: number | null, kick: boolean, spin: readonly [number, number] | null];
/** run-up, jump, double jump, dash, kick, and spins let go at the start, the middle and the end of the flight */
export const CHAINS: readonly Chain[] = [
  [0, 14, 30, false, [2, 24]], [18, 30, 18, true, [20, 42]], [30, null, 22, true, [-16, 6]], [18, 40, null, false, [12, 34]], [30, 10, 40, true, [24, 48]],
  [0, 20, 10, true, [28, 50]], [18, null, null, true, [-10, 12]], [30, 8, null, true, [14, 36]], [18, 24, 48, false, [30, 56]], [30, 26, 50, true, null],
];
export function realPlayer(sim: Sim, spawn = { x: 0, y: 100, z: 0 }): { p: RealPlayer; airSpins: () => number } {
  const p = createPlayer({ spawn, yaw: 0, combat: createCombatKit().combat });
  sim.add(p);
  let n = 0;
  sim.events.on('chargeRelease', (e) => {
    // (really in the air: a swimmer is not on his feet either, and a spin in the water moves him nowhere)
    if (e.ownerId === p.id && !p.body.grounded && p.body.mode === 'air') n++;
  });
  return { p, airSpins: () => n };
}
/** one tick of a chain, sprinting towards `yaw`; `k` counts from the start of the run-up. From a ledge he pulls himself up. */
export function chainStep(sim: Sim, p: RealPlayer, yaw: number, k: number, [run, dj, dash, kick, spin]: Chain): void {
  const a = k - run;
  const jump = a === 0 || a === dj || (kick && a > 12 && a % 9 === 0 && !!p.body.wallNormal) || (p.body.mode === 'ledgeHang' && k % 6 === 0);
  const up = a >= 0 && a < 70;
  // (a press asked for before the run-up begins starts with it)
  const from = spin ? Math.max(spin[0], -run) : 0;
  const swing = !!spin && a >= from && a < spin[1];
  const input = { ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: yaw } as ReturnType<typeof emptyInput>;
  input.down = { ...input.down, forward: true, sprint: true, jump: up, attack: swing };
  input.held = { ...input.held, sprint: 1, jump: up ? a * FIXED_DT : 0, attack: swing ? (a - from) * FIXED_DT : 0 };
  input.pressed = { ...input.pressed, jump, dodge: a === dash, attack: !!spin && a === from };
  input.released = { ...input.released, attack: !!spin && a === spin[1] };
  sim.step(input, FIXED_DT);
}

// DROPS ON SLIDE-OFF TOPS: the ONE test every such row uses (the lead's rule, 2026-12-22, from the movement audit; World Terrain's body with
// World Construction's spots and speeds). Set down less than 0.8 m over such a top the game puts him beside it, without his double jump and
// dash, and the row has tested nothing. So he starts `DROP_FROM` over it, must really TOUCH it on the way down, and then uses what he has left,
// 0 to 12 ticks after the touch: double jump, dash, or both, in four directions.
//  HE FAILS THE ROW, whatever the top, by either of two things (the lead, 6481db30), reported apart:
//   A FOOTHOLD, from the first tick: on his feet there (the game then lets him jump as from the ground), hanging from it, or given back a
//       double jump or dash he had spent. An unspent double jump that still works after a touch is none.
//   A REST: 0.5 s and more on his feet or hanging, without being moved off.
//  A PLACED START CAN INVENT A REACH, NEVER HIDE ONE (the lead, daa8e87f): how high an edge he may grab counts from where he was put into the
//  air. So "he holds nowhere" stands; "he gets up there" needs a lawful start before it is believed: on his feet on real ground first.
//  A touch with neither passes. In the drops without a move both air moves are spent beforehand, so that a refund shows.
//  A RETURN (no way off is near enough, and the game puts him back on safe ground) passes only when (the lead, 49b76932)
//   (1) he comes back unhurt on the side he came from, on the ground he last stood on: never past a gate or a seal, into a later court, a
//       closed pocket or out of the level (`back.ok`);
//   (2) within 2 s of getting stuck;
//   (3) and on no single piece in more than one drop in ten, unless the row names the reason (`back.wide`).
export const DROP_FROM = 1.2;
/** ticks: the longest he may be stuck before the game takes him back */
export const STUCK_MAX = 2 / FIXED_DT;
/** the share of the drops on one piece that may end so */
export const RETURN_SHARE = 0.1;
type Box = { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
type At = { x: number; y: number; z: number };
/** ticks on his feet, or hanging, in one go: from here on it is a rest */
export const REST_TICKS = 0.5 / FIXED_DT;
/** a drop that gave him a foothold where `held` says no. `ticks`: the longest he was on his feet or hanging in one go (0: only a refund);
 *  `first`: the tick after the touch on which he could first jump from there or got a move back; `refund`: what he got back */
export interface Foothold { at: At; hang: boolean; ticks: number; first: number; refund: string; rest: boolean }
export interface CapDrops {
  drops: number;
  /** arrivals with no clear start (another solid stands there): not counted as drops; report them */
  unplaced: number;
  /** the least height he started over what was under him (m) */
  clearance: number;
  /** … of them, how many really touched a stone: report it (`touched / drops`) */
  touched: number;
  moves: number;
  /** … and how many got a double jump out of the game */
  doubles: number;
  /** how often the game had to put him back on safe ground, stuck */
  rescued: number;
  /** where the game put him back, and how often (1 m squares) */
  backAt: Map<string, number>;
  /** … the longest he was stuck before it did (ticks), and for each piece its drops and its returns */
  longest: number;
  /** `hits`: how often the first thing that stopped him was THIS stone (Sol on #503: at least one each, or the row fails with its name);
   *  `sides`: where he came off it, or off the top it belongs to, by the side of this stone he fell past (still and moving drops) */
  pieces: { box: Box; drops: number; returns: number; hits: number; sides: Record<'x-' | 'x+' | 'z-' | 'z+', number> }[];
  /** stones no drop can hit from above, as named in `DropOptions.covered`: print them */
  covered: string[];
  /** a body that got stuck far from every stone, on bare ground: no fault of the stone's (unless it costs him a heart),
   *  and not in its share: the place, where he was put back, and whether that is another side than he came from. PRINT IT */
  elsewhere: string[];
  highest: number;
  /** the highest place he came to rest */
  rest: At;
  /** every drop with a foothold where `held` says no (`rest`: he also rests there): each is a fault too */
  footholds: Foothold[];
  faults: string[];
}
export interface DropOptions {
  /** also over the WHOLE top, not its middle only: a grid no wider than this (m), 0.1 m in from its edges and on both sides of every joint;
   *  there he comes down still and at `speed`, and does nothing, or takes each of his moves in turn */
  grid?: number;
  /** m/s, along and across, for the grid's moving arrivals (default 10) */
  speed?: number;
  /** a spot that is no part of the row, a stone's middle too (another solid stands over it, the hillside covers it) */
  skip?: (q: At) => boolean;
  /** a stone that cannot be hit from above at all, by a point on its top, with the reason; one that is hit after all is a fault too */
  covered?: { at: { x: number; z: number }; why: string }[];
  /** Where he comes from. He stands on `from` before every drop, so that is his last safe ground, and `ok` says which places are on that side
   *  of every gate and seal (and may look at where he was stuck). Without it any return is a fault. `wide`: the reason why this top may
   *  give him back more often than one drop in ten (it is named in `SLIDE_TOP_ALLOWLIST`, or he gets from it onto one that is). */
  back?: { from: At; ok: (q: At, stuck: At) => boolean; wide?: string };
}
/** A REAL TOUCH (Sol): the physics stopped HIM on a slide-off top — a `capStop` of his own step (his own position object; the game's probes use
 *  copies), not feet passing at its height. Returns the boxes that stopped him since the last call. */
export function capStops(sim: Sim, p: RealPlayer): () => Box[] {
  const ph = sim.physics, real = ph.moveAndCollide.bind(ph);
  let got: Box[] = [];
  ph.moveAndCollide = (body, dt, opts) => {
    const c = real(body, dt, opts);
    if (c.capStop && body.pos === p.pos) got.push(c.capStop.box);
    return c;
  };
  return () => { const out = got; got = []; return out; };
}
/** was he stuck FAR from every stone (3 m and more) with nothing but the ground about him? */
export function farOnGround(sim: Sim, q: At, caps: readonly Box[]): boolean {
  const near = caps.some((c) => Math.hypot(Math.max(c.min.x - q.x, q.x - c.max.x, 0), Math.max(c.min.z - q.z, q.z - c.max.z, 0)) < 3);
  return !near && !sim.physics.querySolids({ min: { x: q.x - 0.6, y: q.y - 0.3, z: q.z - 0.6 }, max: { x: q.x + 0.6, y: q.y + 1.9, z: q.z + 0.6 } }).length;
}
/** every stone of `caps`, dropped on at its middle; `per`: how many delays (of 13, taken in turn) for each move and direction;
 *  `held`: a place he must not come to rest on. With `grid`, the whole top as well. */
export function capDrops(sim: Sim, p: RealPlayer, caps: readonly Box[], per: number, held: (q: At) => boolean, o: DropOptions = {}): CapDrops {
  const R = 0.35;
  const out: CapDrops = { drops: 0, unplaced: 0, clearance: Infinity, touched: 0, moves: 0, doubles: 0, rescued: 0, backAt: new Map(), longest: 0, pieces: caps.map((box) => ({ box, drops: 0, returns: 0, hits: 0, sides: { 'x-': 0, 'x+': 0, 'z-': 0, 'z+': 0 } })), covered: [], elsewhere: [], highest: -Infinity, rest: { x: 0, y: -Infinity, z: 0 }, footholds: [], faults: [] };
  let turn = 0;
  let last: At = { x: 0, y: 0, z: 0 };
  let before: At = last;
  let stuck: At = last;
  let still0 = 0; // (ticks he has not moved 3 cm)
  let blocked = 0; // (ticks for which a slide-off top has held him with no way off)
  let heldFor = 0;
  let piece = 0;
  sim.events.on('playerReturned', (e) => {
    // (a zone's return, `deepWater` over closed ground: no fault and not in the share, but where he comes back to is judged all the same)
    if (e.reason !== 'unstuck') {
      if (o.back && !o.back.ok({ ...e.pos }, before)) out.faults.push(`from ${where(before)} a zone (${e.reason}) puts him back to ${where(e.pos)}: not where he came from`);
      return;
    }
    const k = `(${e.pos.x.toFixed(0)}, ${e.pos.y.toFixed(0)}, ${e.pos.z.toFixed(0)})`;
    out.rescued++;
    out.backAt.set(k, (out.backAt.get(k) ?? 0) + 1);
    last = { ...e.pos };
    stuck = before;
    // (wedged, he does not move; on a wide top he is shoved about, and the game's own clock says since when no way off is near)
    heldFor = Math.max(still0, blocked);
    out.longest = Math.max(out.longest, heldFor);
  });
  sim.events.on('jump', (e) => { if (e.kind === 'double') out.doubles++; });
  const stops = capStops(sim, p);
  // (a stone of `caps`, or a slice of one)
  const ours = (b: Box) => caps.some((c) => Math.abs(c.max.y - b.max.y) < 0.01 && c.min.x < b.max.x && c.max.x > b.min.x && c.min.z < b.max.z && c.max.z > b.min.z);
  const over = (q: At, b: Box) => q.x > b.min.x - R && q.x < b.max.x + R && q.z > b.min.z - R && q.z < b.max.z + R;
  const where = (q: At) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
  /** one drop onto (x, z); `v`: his speed there, m/s towards `yaw`. False: he never touched a stone; null: no clear start, not counted. */
  const drop = (x: number, z: number, move: 'none' | 'jump' | 'dash' | 'both', yaw: number, wait: number, v: number): boolean | null => {
    // (the highest stone under his whole footprint)
    const top = Math.max(...caps.filter((q) => over({ x, y: 0, z }, q)).map((q) => q.max.y));
    // (at speed he comes down fast, from as far back as he travels on the way: he lands on the spot itself. HE STARTS CLEAR OF WHAT IS UNDER
    //  HIM THERE TOO, a neighbouring stone or the ground, by the same 1.2 m: under 0.8 m the game takes it for a placement, moves him aside at
    //  once and takes his air moves, and what he does then is no fall (World Terrain))
    const under = (px: number, pz: number) => Math.max(...caps.filter((q) => over({ x: px, y: 0, z: pz }, q)).map((q) => q.max.y), ...[[0, 0], [R, R], [-R, R], [R, -R], [-R, -R]].map(([a, b]) => sim.physics.terrainHeight(px + a, pz + b)));
    let high = top + DROP_FROM;
    const from = () => { const back = v ? (v * (high - top)) / 14 : 0; return { x: x - Math.sin(yaw) * back, y: high, z: z - Math.cos(yaw) * back }; };
    let start = from();
    for (let i = 0; i < 4 && under(start.x, start.z) + DROP_FROM > high + 1e-6; i++) (high = under(start.x, start.z) + DROP_FROM), (start = from());
    const clear = start.y - under(start.x, start.z);
    // (another solid in the way there, or no clear start within reach: no drop at all)
    // (nor one from far over the stone: beside a cliff the clear start is up on the cliff, and he lands there and never comes near the stone)
    if (clear < 1 || high - top > 4 || !sim.physics.isFree({ min: { x: start.x - R, y: start.y + 0.02, z: start.z - R }, max: { x: start.x + R, y: start.y + 1.8, z: start.z + R } })) { out.unplaced++; return null; }
    if (o.back) {
      // (he has stood on `from`; then he is in the air, long enough that no jump off the ground is left to him)
      p.respawn(o.back.from, sim.context(emptyInput(), FIXED_DT));
      for (let i = 0; i < 40; i++) sim.step(emptyInput(), FIXED_DT);
      Object.assign(p.pos, start, { y: start.y + 12 });
      for (let i = 0; i < 15; i++) sim.step(emptyInput(), FIXED_DT);
      Object.assign(p.pos, start);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      // (HOW HIGH HE MAY GRAB counts from the last ground he stood on (the motor's `kickBaseY`; an edge at most 6.70 m over it). Without `back`
      //  he is put into the air and it counts from there; the same here, or a hold up there that a man from higher ground has would be missed)
      (p.body as unknown as { kickBaseY: number }).kickBaseY = start.y;
    } else {
      p.respawn(start, sim.context(emptyInput(), FIXED_DT));
      if (Math.hypot(p.pos.x - start.x, p.pos.y - start.y, p.pos.z - start.z) > 0.02) { out.unplaced++; return null; } // (the game moved him: a placement)
    }
    out.clearance = Math.min(out.clearance, clear);
    stops();
    const hp = p.hp();
    if (v) Object.assign(p.vel, { x: Math.sin(yaw) * v, y: -14, z: Math.cos(yaw) * v });
    out.drops++;
    out.pieces[piece].drops++;
    still0 = 0;
    let spot: At = start;
    stops();
    const saved = out.rescued;
    const what = `${move}${v ? ` at ${v} m/s` : ''} ${((yaw * 180) / Math.PI).toFixed(0)}°${move === 'none' ? '' : `, ${wait} ticks after the touch`} at ${where({ x, y: top, z })}`;
    let at = -1;
    let still = 0;
    let foot: Foothold | null = null;
    let feet = 0; // (ticks on his feet or hanging, in one go, where he must not be)
    if (move === 'none') p.body.airJumpAvailable = p.body.airDashAvailable = false;
    let k = 0;
    let off = false;
    for (; k < 420 && still < 20; k++) {
      const a = at < 0 || move === 'none' ? -1 : k - at - wait;
      const input = { ...emptyInput(), cameraYaw: yaw } as ReturnType<typeof emptyInput>;
      if (a >= 0) (input.move = { x: 0, y: 1 }), (input.down = { ...input.down, forward: true, sprint: true, jump: move !== 'dash' && a < 40 });
      input.pressed = { ...input.pressed, jump: (move === 'jump' || move === 'both') && a === 0, dodge: (move === 'dash' && a === 0) || (move === 'both' && a === 10) };
      if (a === 0) out.moves++;
      // (his air moves done, he lets go: where does he come to rest?)
      if (a > 90) (input.move = { x: 0, y: 0 }), (input.down = { ...emptyInput().down });
      before = { ...p.pos };
      if (Math.hypot(before.x - spot.x, before.y - spot.y, before.z - spot.z) < 0.03) still0++; else (still0 = 0), (spot = before);
      blocked = Math.round(p.body.slideTopBlocked / FIXED_DT);
      const [jump0, dash0] = [p.body.airJumpAvailable, p.body.airDashAvailable];
      sim.step(input, FIXED_DT);
      const q = p.pos;
      const by = stops().filter(ours);
      if (by.length && at < 0) {
        at = k + 1;
        // (THIS stone, and he over it: two of `caps` may be slices of one solid)
        const c = caps[piece];
        if (over(q, c) && by.some((b) => Math.abs(c.max.y - b.max.y) < 0.01 && c.min.x < b.max.x && c.max.x > b.min.x && c.min.z < b.max.z && c.max.z > b.min.z)) out.pieces[piece].hits++;
      }
      if (at >= 0 && !off && q.y < top - 1 && out.rescued === saved) {
        off = true;
        const c = caps[piece], d = { 'x-': c.min.x - q.x, 'x+': q.x - c.max.x, 'z-': c.min.z - q.z, 'z+': q.z - c.max.z };
        out.pieces[piece].sides[(Object.keys(d) as (keyof typeof d)[]).reduce((a, b) => (d[b] > d[a] ? b : a))]++;
      }
      if (at >= 0) out.highest = Math.max(out.highest, q.y);
      // (hanging from an edge is rest too: nobody lets go for him)
      still = p.body.grounded || p.body.mode === 'ledgeHang' ? still + 1 : 0;
      const no = held(q);
      feet = no && still > 0 ? feet + 1 : 0;
      const refund = !no ? '' : [!jump0 && p.body.airJumpAvailable ? 'double jump' : '', !dash0 && p.body.airDashAvailable ? 'dash' : ''].filter(Boolean).join(' and ');
      if (feet || refund) {
        foot ??= { at: { ...q }, hang: p.body.mode === 'ledgeHang', ticks: 0, first: at < 0 ? k : k + 1 - at, refund: '', rest: false };
        foot.ticks = Math.max(foot.ticks, feet);
        foot.refund ||= refund;
        foot.rest = foot.ticks >= REST_TICKS;
        if (feet && feet < 180) still = Math.min(still, 19); // (watched for 3 s: does he stay?)
      }
      if (p.body.mode === 'swim') break;
    }
    if (foot) {
      const f = foot as Foothold;
      out.footholds.push(f);
      const how = f.ticks ? `${f.hang ? 'hanging' : 'on his feet'} for ${f.ticks} ticks${f.ticks >= 180 ? ' and more' : ''}` : 'not on his feet';
      out.faults.push(`${what}: ${f.rest ? 'a REST' : 'a FOOTHOLD'} at ${where(f.at)}, ${how}, from tick ${f.first}${f.refund ? `, ${f.refund} given back` : ''}`);
    }
    if (k >= 420) out.faults.push(`${what}: still not at rest after 7 s: ${where(p.pos)}, ${p.body.mode}`);
    if (out.rescued > saved) {
      const far = farOnGround(sim, stuck, caps);
      if (far) out.elsewhere.push(`${where(stuck)}, put back to ${where(last)}${o.back && !o.back.ok(last, stuck) ? ' (NOT where he came from)' : ''} after ${(heldFor * FIXED_DT).toFixed(1)} s`);
      else out.pieces[piece].returns++;
      const why = far ? (p.hp() < hp ? 'hurt' : '') : !o.back ? 'no side is given he may come back to' : !o.back.ok(last, stuck) ? 'not where he came from' : p.hp() < hp ? 'hurt' : heldFor > STUCK_MAX ? `after ${(heldFor * FIXED_DT).toFixed(1)} s` : '';
      if (why) out.faults.push(`${what}: stuck at ${where(stuck)}, the game put him back to ${where(last)}: ${why}`);
    }
    if ((p.body.grounded || p.body.mode === 'ledgeHang') && p.pos.y > out.rest.y) out.rest = { ...p.pos };
    if (at >= 0) out.touched++;
    return at >= 0;
  };
  for (const c of caps) {
    piece = caps.indexOf(c);
    const [x, z] = [(c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2];
    if (o.skip?.({ x, y: c.max.y, z })) continue;
    for (const move of ['jump', 'dash', 'both'] as const)
      for (let d = 0; d < 4; d++)
        for (let n = 0; n < per; n++)
          if (drop(x, z, move, (d * Math.PI) / 2, turn++ % 13, 0) === false) out.faults.push(`no touch from ${DROP_FROM} m over ${where({ x, y: c.max.y, z })}: he is at ${where(p.pos)}`);
  }
  if (o.grid) {
    const line = (a: number, b: number) => {
      const [lo, hi] = b - a > 0.3 ? [a + 0.1, b - 0.1] : [(a + b) / 2, (a + b) / 2];
      const n = Math.max(hi > lo ? 1 : 0, Math.ceil((hi - lo) / o.grid!));
      return Array.from({ length: n + 1 }, (_, i) => (n ? lo + ((hi - lo) * i) / n : lo));
    };
    const moves = ['none', 'none', 'jump', 'none', 'dash', 'none', 'both'] as const; // (doing nothing is the likeliest way to stay on it)
    let [n, missed, first] = [0, 0, ''];
    for (const c of caps) for (const x of line(c.min.x, c.max.x)) for (const z of line(c.min.z, c.max.z)) {
      if (o.skip?.({ x, y: c.max.y, z })) continue;
      piece = caps.indexOf(c);
      for (const [d, v] of [[0, 0], [0, 1], [1, 1], [2, 1], [3, 1]]) {
        n++;
        if (drop(x, z, moves[turn % 7], (d * Math.PI) / 2, turn++ % 13, v * (o.speed ?? 10)) !== false) continue;
        missed++;
        first ||= where({ x, y: c.max.y, z });
      }
    }
    // (a moving arrival may meet a wall beside the stone first; more than one in ten, and the row has not tested the top)
    if (missed > n / 10) out.faults.push(`${missed} of ${n} arrivals over the grid touch no stone, the first at ${first}`);
  }
  // EVERY STONE ITSELF: one that nothing has hit yet is tried all over its top, 0.2 m apart, let go still, until he lands on it
  out.pieces.forEach((q, i) => {
    const c = q.box, named = o.covered?.find((k) => k.at.x > c.min.x && k.at.x < c.max.x && k.at.z > c.min.z && k.at.z < c.max.z);
    const name = `the stone x ${c.min.x.toFixed(2)}…${c.max.x.toFixed(2)}, z ${c.min.z.toFixed(2)}…${c.max.z.toFixed(2)}, top ${c.max.y.toFixed(2)}`;
    piece = i;
    for (let x = c.min.x + 0.05; x < c.max.x && !q.hits; x += 0.2) for (let z = c.min.z + 0.05; z < c.max.z && !q.hits; z += 0.2) if (!o.skip?.({ x, y: c.max.y, z })) drop(x, z, 'none', 0, 0, 0);
    if (named) out.covered.push(`${name}: ${named.why}`);
    if (named && q.hits) out.faults.push(`${name} is named as covered (${named.why}), but he landed on it ${q.hits} times`);
    if (!named && !q.hits) out.faults.push(`${name}: no drop landed on it itself (${q.drops} tried): it is not tested`);
  });
  if (out.unplaced > (out.drops + out.unplaced) / 4) out.faults.push(`${out.unplaced} of ${out.drops + out.unplaced} arrivals have no clear start: the row tests too little`);
  if (o.back && !o.back.wide)
    for (const q of out.pieces) if (q.returns > Math.max(1, q.drops * RETURN_SHARE)) out.faults.push(`the piece x ${q.box.min.x}…${q.box.max.x}, z ${q.box.min.z}…${q.box.max.z}: ${q.returns} of ${q.drops} drops end with the game putting him back (at most one in ten)`);
  return out;
}
