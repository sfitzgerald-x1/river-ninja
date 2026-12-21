// (deck stall, Mechanics Lead e2c6c7d9 / a64fc7fb) THE HOLLOW RONIN NEVER STANDS IDLE BEFORE A PLAYER HE CANNOT SEE.
// His attack choice needs sight; a deck's edge hid a player 7.2 m off in plan (beyond `feel`), his walk never steps off a
// drop, and a portal existed (so the unreachable fallback never fired): on main he stood 147 s (enemies coder, seed 85).
// PRESSED (RONIN_AI.pressAfter): idle, engaged, the unseen player inside the seal box → seen for CHOOSING only; a pressed
// cut opens only where the player can see its mark. Every case: his real court (journey seed 1, A3), escorts dead, the
// real Player held still.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { box3 } from '../../core/math';
import { emptyInput, scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { claimTeleportLock, releaseTeleportLock, teleportLockFree, teleportLockHolder } from '../phantom';
import { setupReal } from './testkit';
import { RONIN_AI } from './ronin';
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const FLOOR = 52.0;
/** (Sol, #445: CI time) a plain case runs 12 s, a moving one 7 s: each well past the first pressed start (4.52 s), and the
 *  6 s bound is judged over the whole run (from its start to its end). */
const RUN_S = 12;
const MOVE_S = 7;
/** His throws landed in the two-minute break-line runs (#1973 south, seed 85 west), pinned from 80487c45's play. */
const PINNED_LANDED: number[] = [0, 0];
let LEVEL: Level | null = null;
const level = (): Level => (LEVEL ??= buildJourney(1, { arenas: ['A3'] }));

type Out = { starts: number[]; pressed: number; pressedUnseenMark: number; maxGap: number; firstStart: number; tells: number; hits: number; earlyHits: number; unreachable: boolean; resetAt: number; endPos: Vec3 };

function run(him: Vec3, ply: Vec3, opts: { sneak?: boolean; seconds?: number } = {}): Out {
  const lv = level();
  const boss = lv.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
  const w = setupReal(lv.spawns.enemies.filter((e) => e.groupId === boss.groupId), ply, lv, 0) as B;
  const s = w.sim;
  const gates = new GateController(s, { swing: true });
  const input = emptyInput();
  if (opts.sneak) input.down.sneak = true;
  const step = () => { s.step(input, FIXED_DT); gates.step(); };
  step();
  for (const e of w.phantoms as B[]) e.die(w.ctx(), true);
  const r = w.ronin;
  r.notice(w.ctx(), { ...w.player.pos }, 'boss');
  Object.assign(r.pos, him);
  Object.assign(w.player.pos, ply);
  const t0 = s.time;
  const out: Out = { starts: [], pressed: 0, pressedUnseenMark: 0, maxGap: 0, firstStart: -1, tells: 0, hits: 0, earlyHits: 0, unreachable: false, resetAt: -1, endPos: { x: 0, y: 0, z: 0 } };
  const tellAt: { t: number; d: number }[] = [];
  let vanishTo: Vec3 | null = null;
  s.events.on('teleport', (e: B) => { if (e.actorId === r.id && e.phase === 'vanish') vanishTo = { ...e.to }; });
  s.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === r.id) { out.tells++; tellAt.push({ t: s.time, d: e.duration }); } });
  s.events.on('playerDamaged', () => {
    out.hits++;
    const last = tellAt[tellAt.length - 1];
    if (!last || s.time - last.t < last.d - FIXED_DT - 1e-9) out.earlyHits++;
  });
  s.events.on('bossDisengaged', () => { if (out.resetAt < 0) out.resetAt = s.time - t0; });
  let prev = r.debug().state as string;
  const eyeOf = () => { const b = w.player.bounds(); return { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 }; };
  const n = Math.round((opts.seconds ?? RUN_S) / FIXED_DT);
  for (let i = 0; i < n; i++) {
    vanishTo = null;
    Object.assign(w.player.pos, { x: ply.x, z: ply.z });
    w.player.vel.x = 0; w.player.vel.z = 0;
    w.player.health.hp = w.player.health.max;
    step();
    const st = r.debug().state as string;
    if (st !== prev && (st === 'stepVanish' || st === 'dashWindup')) {
      out.starts.push(s.time - t0);
      if (r.lastStartPressed) {
        out.pressed++;
        if (st === 'stepVanish' && vanishTo && !s.physics.lineOfSight(eyeOf(), { x: (vanishTo as Vec3).x, y: (vanishTo as Vec3).y + 0.3, z: (vanishTo as Vec3).z })) out.pressedUnseenMark++;
      }
    }
    if (r.debug().unreachable) out.unreachable = true;
    prev = st;
  }
  const marks = [0, ...out.starts, (opts.seconds ?? RUN_S)];
  for (let i = 1; i < marks.length; i++) out.maxGap = Math.max(out.maxGap, marks[i] - marks[i - 1]);
  out.firstStart = out.starts.length ? out.starts[0] : -1;
  out.endPos = { ...r.pos };
  return out;
}

/** The court's standable tops, and for each the nearest BLIND pair each way: his spot on the top (centre or an edge
 *  midpoint, 0.5 m in) and a clear floor spot inside the seal beyond `feel` (> 4.8 m in plan, ≤ 12 m) from which both
 *  his eye→chest and eye→head lines are blocked (the stall's geometry); null when the top has none. */
const TOPS = [348, 349, 364, 1979, 1980, 1970, 1973, 1977];
type Pair = { top: Vec3; floor: Vec3; dist: number };
/** Each top's blind-pair search, built ONCE per file (a grid of line tests: the slow part of these cases). */
const BLIND = new Map<number, ReturnType<typeof searchBlindPairs>>();
const blindPairs = (id: number) => { let g = BLIND.get(id); if (!g) BLIND.set(id, (g = searchBlindPairs(id))); return g; };
/** A per-test backstop: every case here is well under it on a quiet machine (loaded CI shards run them one by one). */
const BACKSTOP = 120_000;
function searchBlindPairs(id: number): { size: string; h: number; heOnTop: Pair | null; playerOnTop: Pair | null } {
  const lv = level();
  const sol = lv.solids.find((q) => q.id === id)!;
  const b = sol.box;
  const boss = lv.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
  const fort = lv.forts.find((f) => f.id === boss.fortId)! as B;
  const seal = fort.sealInside ?? fort.courtyard;
  const w = setupReal([], { x: (b.min.x + b.max.x) / 2, y: b.max.y, z: (b.min.z + b.max.z) / 2 }, lv, 0) as B;
  const ph = w.sim.physics;
  const clearFloor = (x: number, z: number) =>
    x > seal.min.x + 0.6 && x < seal.max.x - 0.6 && z > seal.min.z + 0.6 && z < seal.max.z - 0.6 &&
    [-0.4, 0, 0.4].every((dx) => [-0.4, 0, 0.4].every((dz) => Math.abs(ph.groundHeight(x + dx, z + dz, 70).y - FLOOR) < 0.25));
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
  const tops: Vec3[] = [
    { x: cx, y: b.max.y, z: cz },
    { x: cx, y: b.max.y, z: b.min.z + 0.5 }, { x: cx, y: b.max.y, z: b.max.z - 0.5 },
    { x: b.min.x + 0.5, y: b.max.y, z: cz }, { x: b.max.x - 0.5, y: b.max.y, z: cz },
  ];
  // eye heights: his ≈ 1.95 m, a standing player's chest 1.1 / head 1.6
  const blind = (eye: Vec3, at: Vec3) => [1.1, 1.6].every((hgt) => !ph.lineOfSight(eye, { x: at.x, y: at.y + hgt, z: at.z }));
  let heOnTop: Pair | null = null, playerOnTop: Pair | null = null;
  for (const t of tops)
    for (let x = seal.min.x + 0.75; x < seal.max.x; x += 0.5)
      for (let z = seal.min.z + 0.75; z < seal.max.z; z += 0.5) {
        const d = Math.hypot(x - t.x, z - t.z);
        if (d <= 4.8 || d > 12) continue;
        if ((!heOnTop || d < heOnTop.dist) || (!playerOnTop || d < playerOnTop.dist)) {
          if (!clearFloor(x, z)) continue;
          const f = { x, y: FLOOR, z };
          if ((!heOnTop || d < heOnTop.dist) && blind({ x: t.x, y: t.y + 1.95, z: t.z }, f)) heOnTop = { top: t, floor: f, dist: d };
          if ((!playerOnTop || d < playerOnTop.dist) && blind({ x, y: FLOOR + 1.95, z }, t)) playerOnTop = { top: t, floor: f, dist: d };
        }
      }
  return { size: `${(b.max.x - b.min.x).toFixed(1)}×${(b.max.z - b.min.z).toFixed(1)}`, h: b.max.y - FLOOR, heOnTop, playerOnTop };
}

const fmt = (o: Out) => `starts ${o.starts.length} (pressed ${o.pressed}, mark out of view ${o.pressedUnseenMark}) first ${o.firstStart.toFixed(2)} s · max gap ${o.maxGap.toFixed(2)} s · tells ${o.tells} hits ${o.hits} (early ${o.earlyHits}) · unreachable ${o.unreachable} reset ${o.resetAt.toFixed(1)} · ends (${o.endPos.x.toFixed(1)}, ${o.endPos.y.toFixed(2)}, ${o.endPos.z.toFixed(1)})`;
const at = (v: Vec3) => `(${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`;

/** The never-idle rule for one case: a START within 6 s of the last (and of the start), every hit after its full tell, every
 *  pressed mark in the player's view; `blind` cases must actually be pressed (they stood idle on main). */
function expectPressedRule(o: Out, blind: boolean) {
  expect(o.maxGap).toBeLessThanOrEqual(6.0);
  expect(o.earlyHits).toBe(0);
  expect(o.pressedUnseenMark).toBe(0);
  if (blind) expect(o.pressed).toBeGreaterThanOrEqual(1);
}

describe('the Ronin pressed: never idle before an unseen player in his seal', () => {
  it('the seed-85 deck stall, both ways: a pressed cut within 6 s, its mark in his view, its full tell', () => {
    const deck = { x: 51.5, y: 56.2, z: 505.6 }, below = { x: 51.5, y: FLOOR, z: 498.4 };
    const a = run(deck, below);
    const m = run(below, deck);
    console.log(`[deck] seed 85, he on #349 ${at(deck)} / player ${at(below)}: ${fmt(a)}`);
    console.log(`[deck] seed 85 mirror, player on #349 / he below: ${fmt(m)}`);
    expectPressedRule(a, true);
    expectPressedRule(m, true);
  }, BACKSTOP);
  for (const id of TOPS)
  it(`court top #${id}: its nearest blind pair both ways (pressed where blind; unchanged where he sees him)`, () => {
    {
      const g = blindPairs(id);
      const head = `#${id} ${g.size} +${g.h.toFixed(2)} m`;
      for (const [label, pair, flip] of [['HE ON TOP', g.heOnTop, false], ['PLAYER ON TOP', g.playerOnTop, true]] as const) {
        if (!pair) { console.log(`[deck] ${head} ${label}: no blind floor spot beyond feel`); continue; }
        const o = flip ? run(pair.floor, pair.top) : run(pair.top, pair.floor);
        console.log(`[deck] ${head} ${label} ${at(pair.top)} / ${at(pair.floor)} ${pair.dist.toFixed(1)} m: ${fmt(o)}`);
        expectPressedRule(o, false); // (the line test is an estimate of his sight: the rule must hold either way)
      }
    }
  }, BACKSTOP);
  it('the #347 plinth: a player crouched against its far face', () => {
    const o = run({ x: 35, y: FLOOR, z: 507.5 }, { x: 35, y: FLOOR, z: 492.5 }, { sneak: true });
    console.log(`[deck] #347 plinth, player crouched at its south face: ${fmt(o)}`);
    expectPressedRule(o, false);
  }, BACKSTOP);
  for (const id of [...TOPS, 347])
  it(`the Lead’s condition 2, top #${id}: a player on it (centre, edges) always leaves him a portal / dash`, () => {
    const lv = level();
    const boss = lv.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    {
      const b = lv.solids.find((q) => q.id === id)!.box;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const spots = [{ x: cx, z: cz }, { x: cx, z: b.min.z + 0.4 }, { x: cx, z: b.max.z - 0.4 }, { x: b.min.x + 0.4, z: cz }, { x: b.max.x - 0.4, z: cz }];
      const res = spots.map((q) => {
        const w = setupReal(lv.spawns.enemies.filter((e) => e.groupId === boss.groupId), { x: q.x, y: b.max.y, z: q.z }, lv, 0) as B;
        w.sim.step(emptyInput(), FIXED_DT);
        return w.ronin.reachable(w.ctx(), { ...w.player.pos }) ? 'yes' : 'NO';
      });
      console.log(`[deck] reach #${id} top +${(b.max.y - FLOOR).toFixed(2)} m: centre ${res[0]} · edges ${res.slice(1).join(' ')}`);
      expect(res.every((r) => r === 'yes')).toBe(true);
    }
    expect(RONIN_AI.pressAfter).toBe(4.5);
  }, BACKSTOP);

  // ---- (the boss reviewer, be4be20d) A PRESSED MARK MUST BE IN HIS VIEW AT THE TICK IT OPENS, not only when chosen: he
  // may move during the 18-tick vanish. The live eye ray (top of his bounds − 0.15 m) to every pressed appear mark is
  // clear, or nothing opens (the vanish ends where he stood; the next pressed start comes within 6 s).
  type Move = { appears: number; hidden: number; aborted: number; starts: number[]; hits: number; earlyHits: number; maxGap: number };
  /** The real Player at `ply` facing the Ronin at `him`; during every PRESSED vanish (or only the first) he moves along
   *  `dir` (camera yaw), walking or sprinting; otherwise he stands. Ray test: raycast from his live eye (the reviewer's). */
  function moveRun(him: Vec3, ply: Vec3, dir: number | null, opts: { sprint?: boolean; crouch?: boolean; every?: boolean; seconds?: number; throws?: boolean; rehide?: boolean } = {}): Move & { landed: number; pressedStarts: number[]; tiers: Record<string, number> } {
    const lv = level();
    const boss = lv.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const face = Math.atan2(him.x - ply.x, him.z - ply.z);
    const w = setupReal(lv.spawns.enemies.filter((e) => e.groupId === boss.groupId), ply, lv, face) as B;
    const s = w.sim;
    const gates = new GateController(s, { swing: true });
    s.step(emptyInput(), FIXED_DT); gates.step();
    for (const e of w.phantoms as B[]) e.die(w.ctx(), true);
    const r = w.ronin, p = w.player;
    r.notice(w.ctx(), { ...p.pos }, 'boss');
    Object.assign(r.pos, him); Object.assign(p.pos, ply);
    r.yaw = r.wantYaw = Math.atan2(ply.x - him.x, ply.z - him.z);
    const out: Move & { landed: number; pressedStarts: number[]; tiers: Record<string, number> } = { appears: 0, hidden: 0, aborted: 0, starts: [], hits: 0, earlyHits: 0, maxGap: 0, landed: 0, pressedStarts: [], tiers: {} };
    s.events.on('hit', (e: B) => { if (e.attackerId === p.id && e.targetId === r.id && e.damage > 0) out.landed++; });
    const t0 = s.time;
    let inVanish = false, moved = 0, sawAppear = false;
    const tellAt: { t: number; d: number }[] = [];
    s.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === r.id) tellAt.push({ t: s.time, d: e.duration }); });
    s.events.on('playerDamaged', () => { out.hits++; const last = tellAt[tellAt.length - 1]; if (!last || s.time - last.t < last.d - FIXED_DT - 1e-9) out.earlyHits++; });
    s.events.on('teleport', (e: B) => {
      if (e.actorId !== r.id || !r.lastStartPressed) return;
      if (e.phase === 'vanish' && r.debug().state !== 'evade') { inVanish = true; sawAppear = false; }
      if (e.phase === 'appear' && inVanish) {
        out.appears++; sawAppear = true;
        const b = p.bounds();
        const eye = { x: p.pos.x, y: b.max.y - 0.15, z: p.pos.z };
        // judged by the rule the start was planned under: tier 0 its ground mark, tier 2 his arriving body (tier 3: none)
        const view = r.lastPressView as string;
        if (view !== 'any' && s.physics.raycast(eye, { x: e.to.x, y: e.to.y + (view === 'body' ? 1.3 : 0.3), z: e.to.z })) out.hidden++;
      }
    });
    let prev = r.debug().state as string;
    const n = Math.round((opts.seconds ?? MOVE_S) / FIXED_DT);
    for (let i = 0; i < n; i++) {
      const st0 = r.debug().state as string;
      const vanishing = st0 === 'stepVanish' && r.lastStartPressed;
      const go = dir !== null && vanishing && (opts.every || moved === 0 || inVanish && moved === 1);
      const downs: B[] = opts.crouch ? ['sneak'] : [];
      if (go) { downs.push('forward'); if (opts.sprint) downs.push('sprint'); }
      // (rehide) outside a pressed vanish he walks back to his blind spot, and only there stands and throws
      const away = !!opts.rehide && !go && Math.hypot(p.pos.x - ply.x, p.pos.z - ply.z) > 0.6;
      if (away) downs.push('forward');
      // (throws) standing still, he throws at the Ronin every 0.5 s (his camera on him)
      const thr = !!opts.throws && !go && !away && i % 30 === 0 ? ['throw' as B] : [];
      const camYaw = go ? dir! : away ? Math.atan2(ply.x - p.pos.x, ply.z - p.pos.z) : Math.atan2(r.pos.x - p.pos.x, r.pos.z - p.pos.z);
      s.step(scriptedInput(downs, thr, [], camYaw), FIXED_DT);
      gates.step();
      p.health.hp = p.health.max;
      const st = r.debug().state as string;
      if (st !== prev && (st === 'stepVanish' || st === 'dashWindup')) { out.starts.push(s.time - t0); if (r.lastStartPressed) { out.pressedStarts.push(s.time - t0); out.tiers[r.lastPressView] = (out.tiers[r.lastPressView] ?? 0) + 1; } }
      if (prev === 'stepVanish' && st !== 'stepTell' && st !== 'stepVanish' && inVanish) { if (!sawAppear) out.aborted++; }
      if (prev === 'stepVanish' && st !== 'stepVanish') { if (inVanish && go === false && moved === 0) moved = 1; if (inVanish) { inVanish = false; if (moved === 1 && !opts.every) moved = 2; } }
      if (go && moved === 0) moved = 1;
      prev = st;
    }
    const marks = [0, ...out.starts, opts.seconds ?? MOVE_S];
    for (let i = 1; i < marks.length; i++) out.maxGap = Math.max(out.maxGap, marks[i] - marks[i - 1]);
    return out;
  }
  const mfmt = (m: Move) => `starts ${m.starts.length} (first ${m.starts[0]?.toFixed(2) ?? '-'}) · pressed appears ${m.appears}, hidden at open ${m.hidden}, nothing opened ${m.aborted} · hits ${m.hits} (early ${m.earlyHits}) · max gap ${m.maxGap.toFixed(2)} s`;

  for (const [label, o] of [['still', {}], ['walk', {}], ['sprint', { sprint: true }], ['crouch-walk', { crouch: true }]] as const)
  it(`the reviewer’s witness (${label}): #1973, he steps due south during the pressed vanish — the mark is in view when it opens, or nothing opens`, () => {
    const him = { x: 55.65, y: 53.603, z: 513.5 }, ply = { x: 55.6, y: 52.003, z: 504.1 };
    {
      const m = moveRun(him, ply, label === 'still' ? null : Math.PI, o);
      console.log(`[deck] witness ${label}: ${mfmt(m)}`);
      expect(m.hidden).toBe(0);
      expect(m.earlyHits).toBe(0);
      expect(m.maxGap).toBeLessThanOrEqual(6.0);
    }
  }, BACKSTOP);
  // THE SWEEP, one test per blind pair (the seed-85 pair both ways, and #364 / #1979 / #1980 / #1973 he on top)
  const SWEEP: { label: string; pair: () => { him: Vec3; ply: Vec3 } | null }[] = [
    { label: 'seed 85', pair: () => ({ him: { x: 51.5, y: 56.2, z: 505.6 }, ply: { x: 51.5, y: FLOOR, z: 498.4 } }) },
    { label: 'seed 85 mirror', pair: () => ({ him: { x: 51.5, y: FLOOR, z: 498.4 }, ply: { x: 51.5, y: 56.2, z: 505.6 } }) },
    ...[364, 1979, 1980, 1973].map((id) => ({ label: `#${id} he on top`, pair: () => { const g = blindPairs(id).heOnTop; return g ? { him: g.top, ply: g.floor } : null; } })),
  ];
  for (const sw of SWEEP)
  it(`the sweep, ${sw.label}: he moves in 8 directions during the pressed vanish (walk, sprint) — never a hidden mark`, () => {
    const pr = sw.pair();
    expect(pr).not.toBeNull();
    let appears = 0, aborted = 0;
    const tiers: Record<string, number> = {};
    {
      for (let k = 0; k < 8; k++)
        for (const sprint of [false, true]) {
          const m = moveRun(pr!.him, pr!.ply, (k * Math.PI) / 4, { sprint });
          appears += m.appears; aborted += m.aborted;
          for (const [t, n] of Object.entries(m.tiers)) tiers[t] = (tiers[t] ?? 0) + n;
          if (m.hidden || m.earlyHits || m.maxGap > 6.0) console.log(`[deck] sweep FAIL ${sw.label} dir ${k * 45}° ${sprint ? 'sprint' : 'walk'}: ${mfmt(m)}`);
          expect(m.hidden).toBe(0);
          expect(m.earlyHits).toBe(0);
          expect(m.maxGap).toBeLessThanOrEqual(6.0);
        }
    }
    console.log(`[deck] sweep ${sw.label}: 8 directions × walk/sprint: pressed appears ${appears} (every one in view at its open tick), nothing opened ${aborted} · pressed starts by tier: 0 mark ${tiers.mark ?? 0} · 1 dash ${tiers.dash ?? 0} · 2 body ${tiers.body ?? 0} · 3 any ${tiers.any ?? 0}`);
    expect(tiers.any ?? 0).toBe(0); // in his real court the last tier never fires
  }, BACKSTOP);
  it('breaking line during EVERY pressed vanish cannot hold him off: a start within 6 s, always', () => {
    for (const [label, him, ply, dir] of [
      ['#1973, south', { x: 55.65, y: 53.603, z: 513.5 }, { x: 55.6, y: 52.003, z: 504.1 }, Math.PI],
      ['seed 85, west', { x: 51.5, y: 56.2, z: 505.6 }, { x: 51.5, y: FLOOR, z: 498.4 }, -Math.PI / 2],
    ] as const) {
      const m = moveRun(him, ply, dir, { every: true, seconds: 30 });
      console.log(`[deck] every vanish ${label}: ${mfmt(m)}`);
      expect(m.hidden).toBe(0);
      expect(m.maxGap).toBeLessThanOrEqual(6.0);
    }
  }, BACKSTOP);
  // (the boss reviewer could not settle it; the Lead: not a blocker — on main the same player has him idle forever)
  for (const [ri, [label, him, ply, dir]] of ([
    ['#1973, south', { x: 55.65, y: 53.603, z: 513.5 }, { x: 55.6, y: 52.003, z: 504.1 }, Math.PI],
    ['seed 85, west', { x: 51.5, y: 56.2, z: 505.6 }, { x: 51.5, y: FLOOR, z: 498.4 }, -Math.PI / 2],
  ] as const).entries())
  it(`breaking line during EVERY pressed vanish for TWO MINUTES (${label}), back to his blind spot between, throwing there: a start within 6 s, always; his landed throws pinned`, () => {
    {
      const m = moveRun(him, ply, dir, { every: true, seconds: 120, throws: true, rehide: true });
      const pg = [0, ...m.pressedStarts].reduce((g, t, i, a) => (i ? Math.max(g, t - a[i - 1]) : g), 0);
      console.log(`[deck] 2 min ${label}: ${mfmt(m)} · pressed starts ${m.pressedStarts.length} (longest gap to one ${pg.toFixed(2)} s) · his throws landed ${m.landed} (${(m.landed / 2).toFixed(1)} a minute)`);
      expect(m.hidden).toBe(0);
      expect(m.earlyHits).toBe(0);
      expect(m.maxGap).toBeLessThanOrEqual(6.0);
      expect(m.landed).toBe(PINNED_LANDED[ri]);
    }
  }, BACKSTOP);
  it('a pressed FEINT downgraded at its open tick (a decoy out of his view): ONE mark, the full tell, exactly ONE cut, no numeral', () => {
    const lv = level();
    const boss = lv.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const him = { x: 51.5, y: 56.2, z: 505.6 }, ply = { x: 51.5, y: FLOOR, z: 498.4 };
    const w = setupReal(lv.spawns.enemies.filter((e) => e.groupId === boss.groupId), ply, lv, 0) as B;
    const s = w.sim;
    const gates = new GateController(s, { swing: true });
    s.step(emptyInput(), FIXED_DT); gates.step();
    for (const e of w.phantoms as B[]) e.die(w.ctx(), true);
    const r = w.ronin;
    r.notice(w.ctx(), { ...w.player.pos }, 'boss');
    Object.assign(r.pos, him);
    r.phase = 2; // his second half: marked cuts (a step shows its numeral), feints possible
    const fc = RONIN_AI.feintChance;
    (RONIN_AI as B).feintChance = 1;
    let forced = false, appears = 0, swipes = 0, telegraph = -1;
    const marks: B[] = [];
    s.events.on('teleport', (e: B) => { if (forced && e.actorId === r.id && e.phase === 'appear') appears++; });
    s.events.on('groundTell', (e: B) => { if (forced && e.ownerId === r.id && e.kind === 'cutWedge') marks.push(e); });
    s.events.on('enemyTelegraph', (e: B) => { if (forced && e.enemyId === r.id) telegraph = e.duration; });
    s.events.on('swipe', (e: B) => { if (forced && e.ownerId === r.id) swipes++; });
    try {
      for (let i = 0; i < 12 * 60; i++) {
        Object.assign(w.player.pos, { x: ply.x, z: ply.z }); w.player.vel.x = 0; w.player.vel.z = 0;
        w.player.health.hp = w.player.health.max;
        s.step(emptyInput(), FIXED_DT); gates.step();
        if (!forced && r.debug().state === 'stepVanish' && r.lastStartPressed && r.feint) {
          // the player "moved" during the vanish: both decoys out of his view at the open tick, the real one in it
          const real = r.feint.portals[r.feint.realId];
          const own = r.markSeen.bind(r);
          r.markSeen = (c: B, q: Vec3) => (Math.hypot(q.x - real.x, q.z - real.z) < 1e-6 ? own(c, q) : false);
          forced = true;
        }
        if (forced && r.debug().state === 'idle' && swipes > 0) break;
      }
    } finally {
      (RONIN_AI as B).feintChance = fc;
    }
    console.log(`[deck] downgraded feint: forced ${forced} · appears ${appears} · cut wedges ${marks.length} (numeral ${marks.map((m) => m.index ?? 'none').join(',')}) · telegraph ${telegraph.toFixed(3)} s · cuts ${swipes}`);
    expect(forced).toBe(true);
    expect(appears).toBe(1);
    expect(marks.length).toBe(1);
    expect(marks[0].index).toBeUndefined(); // no numeral: a single cut, no string
    expect(Math.round(telegraph * 60)).toBe(36); // the feint's full tell
    expect(Math.round(marks[0].dangerStart * 60)).toBe(36); // (announced: its warning; `duration` adds the lit flare)
    expect(swipes).toBe(1);
  }, BACKSTOP);
  // ---- Sol's review of #445: three regressions, each failing on d2550b53
  /** The seed-85 blind pair, escorts dead, the real Player held still; `prep` adjusts the world before the run. */
  function blindWorld(prep?: (w: B) => void, lv: Level = level(), him = { x: 51.5, y: 56.2, z: 505.6 }, ply = { x: 51.5, y: FLOOR, z: 498.4 }) {
    const boss = lv.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const w = setupReal(lv.spawns.enemies.filter((e) => e.groupId === boss.groupId), ply, lv, 0) as B;
    const s = w.sim;
    const gates = new GateController(s, { swing: true });
    s.step(emptyInput(), FIXED_DT); gates.step();
    for (const e of w.phantoms as B[]) e.die(w.ctx(), true);
    const r = w.ronin;
    r.notice(w.ctx(), { ...w.player.pos }, 'boss');
    Object.assign(r.pos, him);
    Object.assign(w.player.pos, ply);
    prep?.(w);
    const step = (input = emptyInput()) => {
      Object.assign(w.player.pos, { x: ply.x, z: ply.z }); w.player.vel.x = 0; w.player.vel.z = 0;
      w.player.health.hp = w.player.health.max;
      s.step(input, FIXED_DT); gates.step();
    };
    return { w, r, s, step };
  }
  it('(Sol 1) EVERY mark hidden while he is pressed: the court is NOT unreachable — he is never reset (pressed visibility is for planning only)', () => {
    const { w, r, s, step } = blindWorld((w) => { w.ronin.markSeen = () => false; w.ronin.health.hp = 570; });
    let resets = 0;
    s.events.on('bossDisengaged', () => resets++);
    let unreachable = false;
    for (let i = 0; i < 30 * 60; i++) { step(); if (r.debug().unreachable) unreachable = true; }
    console.log(`[deck] all marks hidden 30 s: resets ${resets} · unreachable ${unreachable} · his hp ${r.hp()} · engaged ${r.engaged}`);
    expect(resets).toBe(0);
    expect(unreachable).toBe(false);
    expect(r.hp()).toBe(570);
    expect(r.engaged).toBe(true);
    void w;
  }, BACKSTOP);
  it('(Sol 2) a hidden, unfelt player on a CLEAR DASH LANE: the pressed start is the portal step-strike, never the iai dash', () => {
    // a 2 × 2 m thicket hides him (seen only within 2.5 m); he stands 7 m off (beyond `feel`, inside the dash's reach)
    const base = level();
    const spot = { x: 44, y: FLOOR, z: 491 };
    const lv: Level = { ...base, zones: [...base.zones, { id: 990001, kind: 'thicket', box: box3(spot.x - 1, FLOOR - 0.1, spot.z - 1, spot.x + 1, FLOOR + 3, spot.z + 1), tag: 'test' }] };
    const him = { x: 44, y: FLOOR, z: 498 };
    const { r, step } = blindWorld(undefined, lv, him, spot);
    let first: string | null = null, at = -1, pressed = false;
    let prev = r.debug().state as string;
    for (let i = 0; i < 10 * 60 && first === null; i++) {
      // his walk-in would bring the player inside `feel` (4.6 m): he is held 7 m off until he chooses (the staged choice)
      if (r.debug().state === 'idle') { Object.assign(r.pos, him); r.vel.x = 0; r.vel.z = 0; }
      step();
      const st = r.debug().state as string;
      if (st !== prev && (st === 'stepVanish' || st === 'dashWindup')) { first = st; at = i / 60; pressed = r.lastStartPressed; }
      prev = st;
    }
    console.log(`[deck] hidden on a dash lane: first start ${first} at ${at.toFixed(2)} s (pressed ${pressed})`);
    expect(pressed).toBe(true);
    expect(first).toBe('stepVanish');
  }, BACKSTOP);
  for (const how of ['death', 'retirement'] as const)
    it(`(Sol 3) his ${how} clears the pressed clock`, () => {
      const { w, r, step } = blindWorld();
      for (let i = 0; i < 2 * 60; i++) step();
      const before = r.pressT;
      if (how === 'death') r.die(w.ctx()); else r.retire(w.ctx());
      console.log(`[deck] ${how}: pressed clock ${before.toFixed(2)} s → ${r.pressT}`);
      expect(before).toBeGreaterThan(1.5);
      expect(r.pressT).toBe(0);
    }, BACKSTOP);
  // ---- Sol's re-read of #445 (r2): NO VISIBLE MARK AT PLANNING TIME — the bounded fallback (dash, else a portal where his
  // arriving body is in view, else the ordinary step-strike). Separate from losing sight of a mark during a vanish.
  /** Starts over `secs` with what each was: the state it entered, pressed or not, and the rule it was planned under. */
  function starts(r: B, step: (i?: B) => void, secs: number, input?: () => B) {
    // `idle`: how long he stood idle before this start (the bound is on IDLE time: the press clock never runs in a tell, a
    // recovery or a dash — condition 4)
    const out: { t: number; st: string; pressed: boolean; view: string; idle: number }[] = [];
    let prev = r.debug().state as string;
    let idleSince = 0;
    for (let i = 0; i < secs * 60; i++) {
      step(input?.());
      const st = r.debug().state as string;
      if (st !== prev && st === 'idle') idleSince = i / 60;
      if (st !== prev && (st === 'stepVanish' || st === 'dashWindup')) out.push({ t: i / 60, st, pressed: r.lastStartPressed, view: r.lastPressView, idle: i / 60 - idleSince });
      prev = st;
    }
    return out;
  }
  it('(Sol r2, a) every ground mark rejected, a clear dash lane: he DASHES — ≤ 6 s IDLE before each start (the press clock stops in tells, recoveries and dashes)', () => {
    const base = level();
    const spot = { x: 44, y: FLOOR, z: 491 };
    const lv: Level = { ...base, zones: [...base.zones, { id: 990001, kind: 'thicket', box: box3(spot.x - 1, FLOOR - 0.1, spot.z - 1, spot.x + 1, FLOOR + 3, spot.z + 1), tag: 'test' }] };
    const him = { x: 44, y: FLOOR, z: 498 };
    const { r, step } = blindWorld((w) => { w.ronin.markSeen = () => false; }, lv, him, spot);
    const hold = () => { if (r.debug().state === 'idle') { Object.assign(r.pos, him); r.vel.x = 0; r.vel.z = 0; } };
    const out = starts(r, (i) => { hold(); step(i); }, 12);
    console.log(`[deck] marks rejected, dash lane clear: ${out.map((o) => `${o.st}@${o.t.toFixed(2)} (idle ${o.idle.toFixed(2)} s)${o.pressed ? ` pressed/${o.view}` : ''}`).join(' ')}`);
    expect(out.length).toBeGreaterThan(0);
    expect(out[0].pressed).toBe(true);
    expect(out[0].st).toBe('dashWindup');
    expect(out[0].view).toBe('dash');
    expect(out[0].t).toBeLessThanOrEqual(6);
    expect(Math.max(...out.map((o) => o.idle))).toBeLessThanOrEqual(6);
    expect(out.length).toBeGreaterThanOrEqual(2); // and again: never idle with a strike available
  }, BACKSTOP);
  it('(Sol r2, b) the seed-85 pair, a LOW PARAPET round the crouched player (real sight lines): ≤ 6 s IDLE before each start, and the body that arrives is in his view', () => {
    // a ring of 0.2 m walls 0.8 m from him, their tops just under his crouched eyes: every ground mark beyond is hidden from
    // him; a body's chest above it is not
    const ply = { x: 51.5, y: FLOOR, z: 498.4 };
    const probe = blindWorld(undefined, level(), undefined, ply);
    probe.step(scriptedInput(['sneak'], [], [], 0));
    probe.step(scriptedInput(['sneak'], [], [], 0));
    const eye = probe.w.player.bounds().max.y - 0.15;
    const top = eye - 0.05;
    const base = level();
    const ring: [number, number, number, number][] = [[-1, 0.8, 1, 1.0], [-1, -1.0, 1, -0.8], [0.8, -1, 1.0, 1], [-1.0, -1, -0.8, 1]];
    const lv: Level = { ...base, solids: [...base.solids, ...ring.map(([x0, z0, x1, z1], k) => ({ id: 990100 + k, box: box3(ply.x + x0, FLOOR, ply.z + z0, ply.x + x1, top, ply.z + z1), material: 'stone' as const, tag: 'test-parapet' }))] };
    const { w, r, step } = blindWorld(undefined, lv, undefined, ply);
    const crouched = () => scriptedInput(['sneak'], [], [], Math.atan2(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z));
    // at the open tick of every pressed portal: his chest-height body at the mark in the player's view
    const eyeNow = () => { const b = w.player.bounds(); return { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 }; };
    let opened = 0, hiddenBody = 0, hiddenMarks = 0;
    w.sim.events.on('teleport', (e: B) => {
      if (e.actorId !== r.id || e.phase !== 'appear' || !r.lastStartPressed) return;
      opened++;
      if (!w.sim.physics.lineOfSight(eyeNow(), { x: e.to.x, y: e.to.y + 1.3, z: e.to.z })) hiddenBody++;
      if (!w.sim.physics.lineOfSight(eyeNow(), { x: e.to.x, y: e.to.y + 0.3, z: e.to.z })) hiddenMarks++;
    });
    const out = starts(r, step, 8, crouched);
    console.log(`[deck] parapet round the crouched player (eye ${eye.toFixed(2)} m, wall top ${top.toFixed(2)} m): ${out.map((o) => `${o.st}@${o.t.toFixed(2)} (idle ${o.idle.toFixed(2)} s)${o.pressed ? ` pressed/${o.view}` : ''}`).join(' ')} · pressed opens ${opened} (ground mark hidden ${hiddenMarks}, body hidden ${hiddenBody})`);
    expect(out.length).toBeGreaterThan(0);
    expect(out[0].pressed).toBe(true);
    expect(out[0].t).toBeLessThanOrEqual(6);
    expect(Math.max(...out.map((o) => o.idle))).toBeLessThanOrEqual(6);
    expect(opened).toBeGreaterThan(0);
    expect(hiddenBody).toBe(0);
  }, BACKSTOP);
  // ---- THE TABLE (the Lead's ruling on #445): the pressed choice's predicate, one row per tier — its precondition, what he
  // starts, what the player sees at the open tick — and the two negatives
  it('THE TABLE: a pressed choice by tier (0 mark · 1 dash · 2 body · 3 any) and its negatives', () => {
    const thicketLevel = () => {
      const base = level();
      return { ...base, zones: [...base.zones, { id: 990001, kind: 'thicket', box: box3(43, FLOOR - 0.1, 490, 45, FLOOR + 3, 492), tag: 'test' }] } as Level;
    };
    const parapetLevel = (top: number) => {
      const base = level();
      const c = { x: 51.5, z: 498.4 };
      const ring: [number, number, number, number][] = [[-1, 0.8, 1, 1.0], [-1, -1.0, 1, -0.8], [0.8, -1, 1.0, 1], [-1.0, -1, -0.8, 1]];
      return { ...base, solids: [...base.solids, ...ring.map(([x0, z0, x1, z1], k) => ({ id: 990100 + k, box: box3(c.x + x0, FLOOR, c.z + z0, c.x + x1, top, c.z + z1), material: 'stone' as const, tag: 'test-parapet' }))] } as Level;
    };
    const SEED85 = { him: { x: 51.5, y: 56.2, z: 505.6 }, ply: { x: 51.5, y: FLOOR, z: 498.4 } };
    const LANE = { him: { x: 44, y: FLOOR, z: 498 }, ply: { x: 44, y: FLOOR, z: 491 } };
    type Row = { tier: string; pre: string; lv: () => Level; pair: { him: Vec3; ply: Vec3 }; stub?: (r: B) => void; crouch?: boolean; holdHim?: boolean; want: { st: string; view: string } };
    const rows: Row[] = [
      { tier: '0', pre: 'a portal whose ground mark he sees', lv: level, pair: SEED85, want: { st: 'stepVanish', view: 'mark' } },
      { tier: '1', pre: 'no visible mark; a clear dash lane; he is in the player’s view', lv: thicketLevel, pair: LANE, holdHim: true, stub: (r) => { r.markSeen = () => false; }, want: { st: 'dashWindup', view: 'dash' } },
      { tier: '2', pre: 'no visible mark; no dash (he on the deck); his arriving body in view (a parapet under the crouched eyes)', lv: () => parapetLevel(52.85), pair: SEED85, crouch: true, want: { st: 'stepVanish', view: 'body' } },
      { tier: '3', pre: 'no visible mark, no dash, no body in view', lv: level, pair: SEED85, stub: (r) => { r.markSeen = () => false; r.bodySeen = () => false; }, want: { st: 'stepVanish', view: 'any' } },
      { tier: '¬1', pre: 'NEGATIVE: a visible mark AND a clear dash lane → never the dash', lv: thicketLevel, pair: LANE, holdHim: true, want: { st: 'stepVanish', view: 'mark' } },
      { tier: '¬1b', pre: 'no visible mark, a clear lane, but the player cannot see him → tier 1 skipped (body)', lv: thicketLevel, pair: LANE, holdHim: true, stub: (r) => { r.markSeen = () => false; r.seesHim = () => false; }, want: { st: 'stepVanish', view: 'body' } },
      { tier: '¬3', pre: 'NEGATIVE: tier 3 never while tier 1 or 2 exists (marks hidden, lane clear)', lv: thicketLevel, pair: LANE, holdHim: true, stub: (r) => { r.markSeen = () => false; r.seesHim = () => false; r.dashReaches = () => false; }, want: { st: 'stepVanish', view: 'body' } },
    ];
    const lines: string[] = [];
    for (const row of rows) {
      const { w, r, s, step } = blindWorld((w) => row.stub?.(w.ronin), row.lv(), row.pair.him, row.pair.ply);
      const eyeNow = () => { const b = w.player.bounds(); return { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 }; };
      let sees = '';
      s.events.on('teleport', (e: B) => {
        if (e.actorId !== r.id || e.phase !== 'appear' || !r.lastStartPressed || sees) return;
        const mark = s.physics.lineOfSight(eyeNow(), { x: e.to.x, y: e.to.y + 0.3, z: e.to.z });
        const body = s.physics.lineOfSight(eyeNow(), { x: e.to.x, y: e.to.y + 1.3, z: e.to.z });
        sees = `mark ${mark ? 'seen' : 'hidden'}, body ${body ? 'seen' : 'hidden'}`;
      });
      const input = () => scriptedInput(row.crouch ? ['sneak'] : [], [], [], Math.atan2(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z));
      let first: { st: string; view: string; t: number } | null = null;
      let prev = r.debug().state as string;
      for (let i = 0; i < 8 * 60 && !(first && sees); i++) {
        if (row.holdHim && r.debug().state === 'idle') { Object.assign(r.pos, row.pair.him); r.vel.x = 0; r.vel.z = 0; }
        step(input());
        const st = r.debug().state as string;
        if (!first && st !== prev && (st === 'stepVanish' || st === 'dashWindup') && r.lastStartPressed) {
          first = { st, view: r.lastPressView, t: i / 60 };
          if (st === 'dashWindup') sees = `he ${s.physics.lineOfSight(eyeNow(), { x: r.pos.x, y: r.pos.y + 1.0, z: r.pos.z }) ? 'seen' : 'hidden'} at the dash's start`;
        }
        prev = st;
      }
      lines.push(`  tier ${row.tier.padEnd(3)} | ${row.pre} | starts ${first?.st ?? 'NOTHING'} (${first?.view ?? '-'}) at ${first ? first.t.toFixed(2) : '-'} s | at the open tick: ${sees || '-'}`);
      expect(first, row.pre).not.toBeNull();
      expect(first!.st, row.pre).toBe(row.want.st);
      expect(first!.view, row.pre).toBe(row.want.view);
      if (row.want.view === 'mark') expect(sees).toContain('mark seen');
      if (row.want.view === 'body') expect(sees).toContain('body seen');
      if (row.want.view === 'dash') expect(sees).toContain('he seen');
    }
    console.log(`[deck] THE TABLE (pressed choice):\n${lines.join('\n')}`);
  }, BACKSTOP);
  // ---- Sol's third read of #445: two regressions, each failing on 355fe263
  it('(Sol r3, 1) a clear dash lane, a 1.12 m parapet round the CROUCHED player: no dash wind-up he cannot see — tier 1 is skipped', () => {
    const base = level();
    const c = { x: 44, z: 491 };
    const ring: [number, number, number, number][] = [[-1, 0.8, 1, 1.0], [-1, -1.0, 1, -0.8], [0.8, -1, 1.0, 1], [-1.0, -1, -0.8, 1]];
    const lv = { ...base, solids: [...base.solids, ...ring.map(([x0, z0, x1, z1], k) => ({ id: 990200 + k, box: box3(c.x + x0, FLOOR, c.z + z0, c.x + x1, FLOOR + 1.12, c.z + z1), material: 'stone' as const, tag: 'test-parapet' }))] } as Level;
    const him = { x: 44, y: FLOOR, z: 498 };
    const { w, r, s, step } = blindWorld(undefined, lv, him, { x: c.x, y: FLOOR, z: c.z });
    const eyeNow = () => { const b = w.player.bounds(); return { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 }; };
    let unseenDash = 0, dashes = 0;
    const out: string[] = [];
    let prev = r.debug().state as string;
    for (let i = 0; i < 8 * 60; i++) {
      if (r.debug().state === 'idle') { Object.assign(r.pos, him); r.vel.x = 0; r.vel.z = 0; }
      step(scriptedInput(['sneak'], [], [], Math.atan2(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z)));
      const st = r.debug().state as string;
      if (st !== prev && (st === 'stepVanish' || st === 'dashWindup')) {
        out.push(`${st}@${(i / 60).toFixed(2)}${r.lastStartPressed ? `/${r.lastPressView}` : ''}`);
        if (st === 'dashWindup') { dashes++; if (!s.physics.lineOfSight(eyeNow(), { x: r.pos.x, y: r.pos.y + 1.0, z: r.pos.z })) unseenDash++; }
      }
      prev = st;
    }
    console.log(`[deck] (Sol r3, 1) parapet 1.12 m round the crouched player on the dash lane: ${out.join(' ') || 'no start'} · dashes ${dashes}, unseen at their start ${unseenDash}`);
    expect(unseenDash).toBe(0);
    expect(out.length).toBeGreaterThan(0);
  }, BACKSTOP);
  it('(Sol r3, 2) a plan held back by the lock does not keep its tier: covered, then a body comes into view — it opens on the BODY tier, not the last-resort one', () => {
    const { w, r, step } = blindWorld((w) => { w.ronin.markSeen = () => false; w.ronin.bodySeen = () => false; });
    const sq = r.squad;
    // someone else holds the lock — a stand-in squad member that is sequencing — so his plan waits
    const standIn = { id: 990999, alive: () => true, sequencing: () => true };
    sq.members.set(990999, standIn);
    claimTeleportLock(sq, 990999);
    for (let i = 0; i < 6 * 60; i++) step();
    const waited = r.pressView;
    // the cover opens on one side: an arriving body is in view now; the lock clears
    delete r.bodySeen;
    releaseTeleportLock(sq, 990999);
    sq.members.delete(990999);
    let first: string | null = null;
    let prev = r.debug().state as string;
    for (let i = 0; i < 4 * 60 && !first; i++) {
      step();
      const st = r.debug().state as string;
      if (st !== prev && (st === 'stepVanish' || st === 'dashWindup') && r.lastStartPressed) first = `${st}/${r.lastPressView}`;
      prev = st;
    }
    console.log(`[deck] (Sol r3, 2) planned while the lock was held on tier '${waited}', then the body came into view: first start ${first}`);
    expect(first).toBe('stepVanish/body');
    void w;
  }, BACKSTOP);
  // ---- the Lead's ruling on #445 (the reviewer's live-escort case): the bound NOT COUNTING ticks an escort holds the lock
  /** The seed-85 pair with his THREE ESCORTS ALIVE (they fight the player meanwhile): `warm` ticks of the fight before he is
   *  set on his spot. Per pressed start: idle seconds not counting escort-lock ticks; how many ticks after the first
   *  lock-free tick (while pressed) he started; escorts that TOOK the lock while he was pressed (passed over). */
  function escortRun(him: Vec3, ply: Vec3, opts: { crouch?: boolean; warm?: number; secs?: number } = {}) {
    const lv = level();
    const boss = lv.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const w = setupReal(lv.spawns.enemies.filter((e) => e.groupId === boss.groupId), ply, lv, 0) as B;
    const s = w.sim;
    const gates = new GateController(s, { swing: true });
    const r = w.ronin, p = w.player;
    const sq = () => r.squad;
    const pin = () => { Object.assign(p.pos, { x: ply.x, z: ply.z }); p.vel.x = 0; p.vel.z = 0; p.health.hp = p.health.max; };
    const input = () => scriptedInput(opts.crouch ? ['sneak'] : [], [], [], Math.atan2(r.pos.x - p.pos.x, r.pos.z - p.pos.z));
    s.step(emptyInput(), FIXED_DT); gates.step();
    r.notice(w.ctx(), { ...p.pos }, 'boss');
    Object.assign(r.pos, him); Object.assign(p.pos, ply);
    for (let i = 0; i < (opts.warm ?? 0); i++) { pin(); s.step(input(), FIXED_DT); gates.step(); if (r.debug().state === 'idle') Object.assign(r.pos, him); }
    const out = { pressedStarts: 0, worstIdle: 0, worstDelay: 0, passedOver: 0, escortTicks: 0, worstWall: 0 };
    let idle = 0, held = 0, wall = 0, firstFree = -1, prev = r.debug().state as string;
    for (let i = 0; i < (opts.secs ?? 12) * 60; i++) {
      pin();
      const wasPressed = r.pressed && r.debug().state === 'idle';
      const before = sq() ? teleportLockHolder(sq()) : null;
      s.step(input(), FIXED_DT); gates.step();
      const st = r.debug().state as string;
      const holder = sq() ? teleportLockHolder(sq()) : null;
      const escortHolds = !!sq() && !teleportLockFree(sq(), r.id, false);
      if (wasPressed && holder !== null && holder !== r.id && holder !== before) out.passedOver++;
      if (st === 'idle') { idle += FIXED_DT; wall += FIXED_DT; if (escortHolds) { held += FIXED_DT; out.escortTicks++; } }
      if (r.pressed && !escortHolds && firstFree < 0) firstFree = i;
      if (st !== prev && (st === 'stepVanish' || st === 'dashWindup')) {
        if (r.lastStartPressed) {
          out.pressedStarts++;
          out.worstIdle = Math.max(out.worstIdle, idle - held);
          out.worstWall = Math.max(out.worstWall, wall);
          if (firstFree >= 0) out.worstDelay = Math.max(out.worstDelay, i - firstFree);
        }
        idle = 0; held = 0; wall = 0; firstFree = -1;
      }
      if (st === 'idle' && prev !== 'idle') { idle = 0; held = 0; wall = 0; firstFree = -1; }
      prev = st;
    }
    return out;
  }
  for (const [label, him, ply] of [
    ['seed 85 (he on the deck)', { x: 51.5, y: 56.2, z: 505.6 }, { x: 51.5, y: FLOOR, z: 498.4 }],
    ['seed 85 mirror (the player on the deck)', { x: 51.5, y: FLOOR, z: 498.4 }, { x: 51.5, y: 56.2, z: 505.6 }],
  ] as const)
    for (const crouch of [false, true])
      it(`ESCORTS ALIVE, ${label}, ${crouch ? 'crouching' : 'standing'}: ≤ 6 s IDLE before each pressed start NOT COUNTING ticks an escort holds the teleport lock; he starts on the FIRST lock-free tick`, () => {
        const o = escortRun(him, ply, { crouch });
        console.log(`[deck] escorts alive, ${label}, ${crouch ? 'crouching' : 'standing'}: pressed starts ${o.pressedStarts} · worst idle (escort-lock ticks not counted) ${o.worstIdle.toFixed(2)} s · worst wall-clock idle ${o.worstWall.toFixed(2)} s · escort-held idle ticks ${o.escortTicks} · ticks after the first free one ${o.worstDelay} · passed over ${o.passedOver}`);
        expect(o.pressedStarts).toBeGreaterThan(0);
        expect(o.worstIdle).toBeLessThanOrEqual(6);
        expect(o.worstDelay).toBeLessThanOrEqual(1);
        expect(o.passedOver).toBe(0);
      }, BACKSTOP);
  it('ESCORTS ACTIVELY STRIKING, 20 seeds (staggered fights): while pressed he is NEVER passed over by a second lock', () => {
    let worstIdle = 0, worstWall = 0, worstDelay = 0, passed = 0, starts = 0, held = 0;
    for (let k = 1; k <= 20; k++) {
      const o = escortRun({ x: 51.5, y: 56.2, z: 505.6 }, { x: 51.5, y: FLOOR, z: 498.4 }, { warm: 17 * k, secs: 6.5 });
      worstIdle = Math.max(worstIdle, o.worstIdle); worstWall = Math.max(worstWall, o.worstWall); worstDelay = Math.max(worstDelay, o.worstDelay);
      passed += o.passedOver; starts += o.pressedStarts; held += o.escortTicks;
    }
    console.log(`[deck] escorts striking, 20 seeds: pressed starts ${starts} · escort-held idle ticks ${held} · passed over ${passed} · worst idle (not counting escort-lock ticks) ${worstIdle.toFixed(2)} s · worst wall-clock idle ${worstWall.toFixed(2)} s · worst ticks after the first free one ${worstDelay}`);
    expect(starts).toBeGreaterThan(0);
    expect(passed).toBe(0);
    expect(worstIdle).toBeLessThanOrEqual(6);
    expect(worstDelay).toBeLessThanOrEqual(1);
  }, BACKSTOP);
  it('THREE ESCORTS QUEUED: one holds the lock 1.1 s (past his claim’s 0.5 s, into its old 1 s back-off), another asks for it every tick — while he is pressed no escort takes it ahead of him; he gets it on the first free tick', () => {
    const { r, step } = blindWorld();
    const sq = r.squad;
    // escort A (a stand-in, sequencing) takes the lock just before he is pressed (4.40 s; pressed at 4.50 s) and holds it
    // to 5.50 s — past his claim's priorityMax (0.5 s) and inside the old back-off (1 s); escort B asks for it every tick
    // the way an escort does (respecting priority) and takes it whenever it may
    const A = { id: 990801, alive: () => true, sequencing: () => aHolds };
    const B = { id: 990802, alive: () => true, sequencing: () => bHolds };
    let aHolds = false, bHolds = false, aUntil = -1, bTook = -1, his = -1, freedAt = -1;
    sq.members.set(A.id, A); sq.members.set(B.id, B);
    for (let i = 0; i < 9 * 60 && his < 0; i++) {
      if (i === 264) { aHolds = true; aUntil = 330; claimTeleportLock(sq, A.id); }
      if (aHolds && i >= aUntil) { aHolds = false; releaseTeleportLock(sq, A.id); freedAt = i; }
      if (aUntil >= 0 && !aHolds && !bHolds && teleportLockFree(sq, B.id, true)) { bHolds = true; bTook = i; claimTeleportLock(sq, B.id); }
      const before = r.debug().state;
      step();
      if (before !== 'stepVanish' && r.debug().state === 'stepVanish') his = i;
    }
    console.log(`[deck] three escorts queued: A held the lock until tick ${freedAt}; B took it ${bTook >= 0 ? `at tick ${bTook}` : 'never'}; he started at tick ${his} (${his - freedAt} after it freed)`);
    expect(bTook).toBe(-1);
    expect(his).toBeGreaterThanOrEqual(freedAt);
    expect(his - freedAt).toBeLessThanOrEqual(1);
  }, BACKSTOP);
});
