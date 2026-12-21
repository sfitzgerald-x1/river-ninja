// THE FOREST LOOP BENCH (the white assassins' pursuit, `ambush.pursue`): a FIGHTER walks the loop's own pursuit line (the
// joined `Level.paths` its pursuing spawns name in `pursuePath`), fights each group where it comes and goes on — with the
// pursuit ON and OFF (the same groups, leashed). It must FINISH the loop: a walk that neither finishes nor dies fails the
// run, and so does one that makes no progress along the line for 10 s while no enemy is awake (a bench bot that cannot
// walk the level measures the bot, not the enemies). Long form only: FOREST_BENCH=1 (it needs a level with the forest
// loop's pursuing groups; a level without them FAILS — FOREST_BENCH_ALLOW_NONE=1 skips explicitly).
//   FOREST_BENCH=1 [P_SWITCH=0|1] [P_N=20] [P_PIPS=6] npx vitest run src/mechanics/phantom/forestloop.bench.test.ts
import { expect, it } from 'vitest';
import type { Action, EnemySpawn } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { forwardFromYaw, rightFromYaw, Rng } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { setupReal, TESTKIT } from './testkit';
import { attackVanish, IdleMeter, type IdleEvent } from './idlemeter';
import { PHANTOM_AI } from './phantom';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
// (E-SLEEP) P_ACT=1: core's actor activation on (sleepers thinned / paused far from the player); HASH lines compare it
TESTKIT.activation = env.P_ACT === '1';
/** FNV-1a over the player's position every step: activation on must give the same walk, tick for tick. */
const hashPos = (h: number, q: { x: number; y: number; z: number }) => { const s = `${q.x.toFixed(5)},${q.y.toFixed(5)},${q.z.toFixed(5)};`; for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0; return h; };
const RUN = env.FOREST_BENCH === '1';
const KILLALL = env.P_KILLALL === '1';
/** Line points ahead of his progress that count (progress, and the walkable route's goal: the same window). */
const AHEAD = 25;

/** A walkable route on a 0.5 m grid (±40 m around `from`) from `from` to the first
 *  cell `goal` accepts — the bench bot's way back to the line out of a pit (the run gap) it cannot climb: up a solid's step
 *  ≤ 0.4 m (the motor's step), up terrain ≤ the walk slope (48° of MAX_WALK_SLOPE_DEG 50°), down a drop ≤ 3 m. */
function walkRoute(ph: B, from: Vec3, goal: (x: number, z: number, y: number) => boolean): Vec3[] | null {
  const S = 0.5, R = 80, N = 2 * R + 1;
  const gx = (i: number) => from.x + (i - R) * S, gz = (j: number) => from.z + (j - R) * S;
  const hAt = new Float64Array(N * N).fill(NaN);
  const onSolid = new Uint8Array(N * N);
  const h = (i: number, j: number) => {
    const k = i * N + j;
    if (Number.isNaN(hAt[k])) { const g = ph.groundHeight(gx(i), gz(j), from.y + 12); hAt[k] = Number.isFinite(g.y) ? g.y : -Infinity; onSolid[k] = g.solid ? 1 : 0; }
    return hAt[k];
  };
  // the motor's climb limits: onto or along a SOLID a step of ≤ 0.4 m; on TERRAIN the walk slope (≤ 48° of 50°: ≤ 0.55 m per cell)
  const upMax = (a: number, b: number) => (onSolid[a] || onSolid[b] ? 0.4 : Math.tan((48 * Math.PI) / 180) * S);
  const prev = new Int32Array(N * N).fill(-1);
  const q: number[] = [R * N + R];
  prev[R * N + R] = R * N + R;
  for (let qi = 0; qi < q.length; qi++) {
    const k = q[qi], i = Math.floor(k / N), j = k % N, y = h(i, j);
    if (qi > 0 && goal(gx(i), gz(j), y)) {
      const out: Vec3[] = [];
      for (let c = k; c !== R * N + R; c = prev[c]) out.push({ x: gx(Math.floor(c / N)), y: h(Math.floor(c / N), c % N), z: gz(c % N) });
      return out.reverse();
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= N || b >= N || prev[a * N + b] >= 0) continue;
      const ya = h(a, b);
      if (!Number.isFinite(ya) || ya - y > upMax(k, a * N + b) || y - ya > 3) continue; // (up: the motor's limits; down: a drop of ≤ 3 m)
      // and a body fits there (the player's: radius 0.35 + a margin, 1.7 m tall)
      const bx = gx(a), bz = gz(b), r = 0.45;
      if (!ph.isFree({ min: { x: bx - r, y: ya + 0.1, z: bz - r }, max: { x: bx + r, y: ya + 1.7, z: bz + r } })) continue;
      prev[a * N + b] = k;
      q.push(a * N + b);
    }
  }
  return null;
}

it.skipIf(!RUN)('forest loop bench: the fighter finishes the loop; pursuit on vs off', () => {
  const ON = env.P_SWITCH !== '0';
  const PIPS = Number(env.P_PIPS ?? 6);
  const N = Number(env.P_N ?? 20);
  const L = buildJourney(1) as B;
  const pursuers = L.spawns.enemies.filter((e: B) => e.class === 'phantom' && e.ambush?.pursue);
  // (Sol, round 5: a level without the forest loop's pursuing groups FAILS the bench instead of passing silently;
  //  FOREST_BENCH_ALLOW_NONE=1 skips it explicitly)
  if (!pursuers.length && env.FOREST_BENCH_ALLOW_NONE === '1') return;
  expect(pursuers.length, 'no pursuing spawns on this level: run the bench on the forest loop branch (or FOREST_BENCH_ALLOW_NONE=1)').toBeGreaterThan(0);
  const ids: string[] = Array.isArray(pursuers[0].ambush.pursuePath) ? pursuers[0].ambush.pursuePath : [pursuers[0].ambush.pursuePath];
  const groups = [...new Set<number>(pursuers.map((e: B) => e.groupId))].sort((a, b) => a - b);
  // the pursuit's own line: the named paths joined end to end, densified to 1 m
  const raw: Vec3[] = ids.flatMap((id) => (L.paths as B[]).find((q) => q.id === id)!.points as Vec3[]);
  const line: Vec3[] = [];
  for (let i = 0; i + 1 < raw.length; i++) {
    const a = raw[i], b = raw[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
    for (let k = 0; k < n; k++) line.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  line.push(raw[raw.length - 1]);
  const endI = line.length - 1;
  if (!ON) L.spawns.enemies = L.spawns.enemies.map((e: B) => (e.ambush?.pursue ? { ...e, ambush: { at: e.ambush.at, radius: e.ambush.radius } } : e));
  const spawns: EnemySpawn[] = L.spawns.enemies.filter((e: B) => e.class === 'phantom' && e.ambush && groups.includes(e.groupId));
  const rows: string[] = [];
  let deaths = 0, finished = 0, stuckRuns = 0, maxIdle = 0, idleAt = '', maxLone = 0, loneExcess = -Infinity, loneAt = '';
  const keepIdle = (m: IdleMeter) => {
    if (m.maxGroup > maxIdle) { maxIdle = m.maxGroup; idleAt = m.maxGroupAt; }
    if (m.maxLone > maxLone) maxLone = m.maxLone;
    if (m.loneExcess > loneExcess) { loneExcess = m.loneExcess; loneAt = m.maxLoneAt; }
  };
  let awakeTime = 0, strikesAt = 0, hitsLanded = 0, minStartGap = Infinity, minStartAt = '';
  const deathTrace: string[] = [];
  const returns: Record<string, number> = {};
  const returnAt: string[] = [];
  let perchOutsAll = 0;
  const perchAt: string[] = [];
  const perGroup: { pips: number; len: number; n: number; deaths: number }[] = [];
  const pipsL: number[] = [], times: number[] = [];
  for (let seed = env.P_ONLY ? Number(env.P_ONLY) : 1; seed <= (env.P_ONLY ? Number(env.P_ONLY) : N); seed++) {
    let trail = 2166136261 >>> 0;
    const w = setupReal(spawns, { ...line[0], y: line[0].y + 0.05 }, L) as B;
    const p = w.player;
    // (the Lead: a bench bot plays the game the player plays) the player wired as src/game's registry wires it: bound to the
    // sim's events (its unstuck net and hazard returns are in player.ts and always on); health fixed at the row's pips
    (p as { bindEvents?: (events: unknown) => void }).bindEvents?.(w.sim.events);
    w.sim.events.on('playerReturned', (e: B) => { returns[e.reason] = (returns[e.reason] ?? 0) + 1; if (e.reason === 'unstuck') returnAt.push(`seed ${seed} t ${w.sim.time.toFixed(1)} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`); });
    p.health.max = PIPS;
    p.health.hp = PIPS;
    // (a lever, sized here before any default changes) P_PHP: every pursuing assassin's health
    if (env.P_PHP) for (const q of w.phantoms as B[]) if (q.ambush?.pursue) { q.health.max = Number(env.P_PHP); q.health.hp = Number(env.P_PHP); }
    const rng = new Rng(0xf0e57 + seed * 131);
    const rolls: number[] = [];
    const phIds = new Set((w.phantoms as B[]).map((q) => q.id));
    const met = new Set<number>();
    const order: number[] = [];
    const gStart = new Map<number, number>(), gEnd = new Map<number, number>(), gPips = new Map<number, number>();
    w.sim.events.on('ambush', (e: B) => { met.add(e.groupId); if (!order.includes(e.groupId)) { order.push(e.groupId); gStart.set(e.groupId, w.sim.time); } });
    const grpOf = new Map((w.phantoms as B[]).map((q) => [q.id, q.groupId]));
    w.sim.events.on('hit', (e: B) => {
      if (e.targetId === p.id && phIds.has(e.attackerId) && e.damage > 0) {
        const g = grpOf.get(e.attackerId)!; gPips.set(g, (gPips.get(g) ?? 0) + e.damage); hitsLanded++;
        if (env.P_HITLOG) {
          const a = (w.phantoms as B[]).find((q) => q.id === e.attackerId);
          const n = w.ctx().physics.terrain.normal(p.pos.x, p.pos.z);
          console.log(`HIT t ${w.sim.time.toFixed(2)} grp ${g} #${e.attackerId} dmg ${e.damage} · him (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)}) slope ${(Math.acos(n.y) * 180 / Math.PI).toFixed(0)}° hp left ${p.hp()} anim ${p.view?.().anim} · attacker dy ${a ? (a.pos.y - p.pos.y).toFixed(2) : '?'} d ${a ? Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z).toFixed(1) : '?'} ${a?.ground ? 'ground-leap' : 'portal'} · awake ${(w.phantoms as B[]).filter((q) => !q.dead && q.awareness() !== 'unaware').map((q) => '#' + q.id).join(' ')}`);
        }
      }
    });
    w.sim.events.on('enemyTelegraph', (e: B) => { if (phIds.has(e.enemyId)) strikesAt++; });
    // (the death trace) each attacker's last tell; each hit on him with its warning, spacing, reach and footing
    const tellAt = new Map<number, number>();
    w.sim.events.on('enemyTelegraph', (e: B) => { if (phIds.has(e.enemyId)) tellAt.set(e.enemyId, w.sim.time); });
    const hitRec: string[] = [];
    let lastHitT = -Infinity;
    const pipsAt = new Map<number, number>(); // (his pips when each group first woke)
    w.sim.events.on('ambush', (e: B) => { if (!pipsAt.has(e.groupId)) pipsAt.set(e.groupId, p.hp()); });
    let lastHitGrp: number | null = null;
    w.sim.events.on('hit', (e: B) => { if (e.targetId === p.id && phIds.has(e.attackerId) && e.damage > 0) lastHitGrp = grpOf.get(e.attackerId) ?? null; });
    w.sim.events.on('hit', (e: B) => {
      if (e.targetId !== p.id || !phIds.has(e.attackerId) || !(e.damage > 0)) return;
      const a = (w.phantoms as B[]).find((q) => q.id === e.attackerId);
      const warn = w.sim.time - (tellAt.get(e.attackerId) ?? -Infinity);
      const since = w.sim.time - lastHitT;
      lastHitT = w.sim.time;
      const dy = a ? a.pos.y - p.pos.y : 0;
      const phys = w.ctx().physics;
      const r = rightFromYaw(Math.atan2((a?.pos.x ?? p.pos.x) - p.pos.x, (a?.pos.z ?? p.pos.z + 1) - p.pos.z));
      const room = [1, -1].some((sd) => { const x = p.pos.x + r.x * 2 * sd, z = p.pos.z + r.z * 2 * sd; const g = phys.groundHeight(x, z, p.pos.y + 1.5).y; return Math.abs(g - p.pos.y) < 0.6 && phys.isFree({ min: { x: x - 0.35, y: g + 0.1, z: z - 0.35 }, max: { x: x + 0.35, y: g + 1.7, z: z + 0.35 } }); });
      const ok = warn >= 0.8 - 1e-6 && since >= 0.25 && Math.abs(dy) <= 2 && room;
      hitRec.push(`t ${w.sim.time.toFixed(2)} grp ${grpOf.get(e.attackerId)} #${e.attackerId} · tell ${Number.isFinite(warn) ? warn.toFixed(2) + ' s' : 'none'} before · ${Number.isFinite(since) ? since.toFixed(2) + ' s' : 'first'} after the last hit · attacker dy ${dy.toFixed(1)} · room to move ${room ? 'yes' : 'NO'} → ${ok ? 'dodgeable (warned)' : 'NOT a plain warned hit'}`);
    });
    // (the cadence ruling) strike STARTS by different LIVING members of a pursuing group: their closest gap
    const lastStart = new Map<number, { t: number; id: number }>();
    const startAt = (id: number) => {
      const q = (w.phantoms as B[]).find((x) => x.id === id);
      if (!q || !q.pursuingNow) return;
      const prev = lastStart.get(q.groupId);
      if (prev && prev.id !== id) {
        const pq = (w.phantoms as B[]).find((x) => x.id === prev.id);
        if (pq && !pq.dead && w.sim.time - prev.t < minStartGap) { minStartGap = w.sim.time - prev.t; minStartAt = `seed ${seed} t ${w.sim.time.toFixed(2)} #${prev.id} → #${id}`; }
      }
      lastStart.set(q.groupId, { t: w.sim.time, id });
    };
    // (an ATTACK start only: a retreat vanish — the group letting go — is no start; Sol, PR #427)
    const seqOf = (id: number) => (w.phantoms as B[]).find((x) => x.id === id)?.seq ?? 'none';
    w.sim.events.on('teleport', (e: B) => { if (e.phase === 'vanish' && phIds.has(e.actorId) && attackVanish(seqOf(e.actorId))) startAt(e.actorId); });
    w.sim.events.on('enemyTelegraph', (e: B) => { if (phIds.has(e.enemyId) && (w.phantoms as B[]).find((x) => x.id === e.enemyId)?.ground) startAt(e.enemyId); });
    // (the no-idle measure) his landed hit on a pursuing member is an exchange going on, not an idle group
    const meter = new IdleMeter();
    // the meter's progress events: an attempt starting (a portal's vanish), an arrival (its appear), a tell, a strike, a hit
    // landed on him — by any phantom
    // (the meter keeps only the measured group's)
    const idleEvents: IdleEvent[] = [];
    w.sim.events.on('teleport', (e: B) => {
      if (!phIds.has(e.actorId)) return;
      if (e.phase === 'vanish' && !attackVanish(seqOf(e.actorId))) return; // (a retreat vanish is no attempt)
      idleEvents.push({ kind: e.phase === 'vanish' ? 'start' : 'arrive', actorId: e.actorId }); // (an attempt starting / an arrival)
    });
    w.sim.events.on('enemyTelegraph', (e: B) => { if (phIds.has(e.enemyId)) idleEvents.push({ kind: 'tell', actorId: e.enemyId }); });
    // (the game cancelling an attempt — not his hit, not a death: those are the 'interrupt' and the member's removal)
    w.sim.events.on('teleportCancelled', (e: B) => { if (phIds.has(e.actorId) && e.reason !== 'hit' && e.reason !== 'death') idleEvents.push({ kind: 'cancelled', actorId: e.actorId }); });
    w.sim.events.on('swipe', (e: B) => { if (phIds.has(e.ownerId)) idleEvents.push({ kind: 'strike', actorId: e.ownerId }); });
    w.sim.events.on('hit', (e: B) => {
      if (e.targetId === p.id && phIds.has(e.attackerId) && e.damage > 0) idleEvents.push({ kind: 'hit', actorId: e.attackerId });
      if (e.attackerId === p.id && phIds.has(e.targetId) && e.damage > 0) idleEvents.push({ kind: 'interrupt', actorId: e.targetId }); // (his hit on a member)
    });
    w.sim.events.on('enemyTelegraph', (e: B) => {
      if (!phIds.has(e.enemyId) || rng.next() < 0.2) return; // (it misses one tell in five)
      rolls.push(w.sim.time + Math.max(0.25 + rng.range(-0.04, 0.04), e.duration - 0.3 + rng.range(-0.05, 0.05)));
    });
    // progress: the farthest line index he has been within 3 m of
    let prog = 0, progAt = 0, stuck = false, lastAtk = -9, lastThrow = -9, side = 1, unstickUntil = -1, lastFoe = -9;
    let route: Vec3[] | null = null, routeAt = -9, lastPos = { ...p.pos }, stillFor = 0, fightSince = -1, unreachSince = -1;
    const hp0 = p.hp();
    let n = 0, airStill = 0, airAt = { ...p.pos }, unsticks = 0, edgeHolds = 0;
    let lastG: number | null = null;
    for (; n < 60 * 240 && p.alive(); n++) {
      const t = w.sim.time;
      // his projection onto the line (searched near his progress), and progress
      let best = prog, bd = Infinity;
      for (let i = Math.max(0, prog - 15); i <= Math.min(endI, prog + AHEAD); i++) {
        const d = Math.hypot(line[i].x - p.pos.x, line[i].z - p.pos.z);
        if (d < bd) { bd = d; best = i; }
      }
      if (bd < 3 && best > prog) { prog = best; progAt = t; }
      if (prog >= endI - 1) break; // FINISHED (the loop's end, the Village shrine's side)
      const awake = (w.phantoms as B[]).filter((q) => !q.dead && q.awareness() !== 'unaware');
      if (awake.length) awakeTime += 1 / 60;
      for (const g of order) if (!gEnd.has(g) && !(w.phantoms as B[]).some((q) => q.groupId === g && !q.dead && q.awareness() !== 'unaware')) gEnd.set(g, t);
      lastG = order.length ? order[order.length - 1] : null;
      if (!awake.length && t - progAt > 10) {
        stuck = true;
        if (env.P_ONLY) {
          const r = walkRoute(w.ctx().physics, p.pos, (x, z, y) => { for (let i = prog; i <= Math.min(endI, prog + AHEAD); i++) if (Math.hypot(line[i].x - x, line[i].z - z) < 1.5 && Math.abs(line[i].y - y) < 1.2) return true; return false; });
          console.log(`STUCKDBG pos (${p.pos.x.toFixed(2)},${p.pos.y.toFixed(2)},${p.pos.z.toFixed(2)}) grounded ${p.view?.().grounded} anim ${p.view?.().anim} · route now ${r ? r.length + ' cells → ' + r.slice(0, 6).map((q) => `(${q.x.toFixed(1)},${q.y.toFixed(1)},${q.z.toFixed(1)})`).join(' ') : 'NONE'} · line[${prog}..] ${line.slice(prog, prog + 4).map((q) => `(${q.x.toFixed(1)},${q.y.toFixed(1)},${q.z.toFixed(1)})`).join(' ')}`);
        }
        break;
      }
      // the no-idle measure (pursuit): the IdleMeter (forward progress only: the measured group's arrivals, tells, strikes, hits)
      const pur = awake.filter((q) => q.pursuingNow);
      meter.frame(
        t,
        pur.map((q) => ({ id: q.id, seq: q.seq, seqT: q.seqT, cooldown: Math.max(0, q.untilVanish ?? 0), held: !!q.perchWait, noStrike: (q.noStrikeT ?? 0) > 0, sees: w.ctx().physics.lineOfSight({ x: q.pos.x, y: q.pos.y + 1.1, z: q.pos.z }, { x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z }) })),
        !!p.view?.().grounded,
        idleEvents.splice(0),
        `seed ${seed} t ${t.toFixed(2)}: ${pur.map((q) => `#${q.id} ${q.seq} d ${Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z).toFixed(1)} role ${q.role}`).join(' | ')}`,
      );
      if (env.P_LATE && t > Number(env.P_LATE) && Math.round(t * 60) % 60 === 0 && t < Number(env.P_LATE) + 35) console.log(`LATE t ${t.toFixed(1)} unst ${unsticks} airStill ${airStill.toFixed(1)} prog ${prog}/${endI} him (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)}) ${p.view?.().anim} g ${p.view?.().grounded} · ` + awake.map((q: B) => `#${q.id} ${q.seq}/${q.role} ${q.awareness()} d ${Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z).toFixed(1)} dy ${(q.pos.y - p.pos.y).toFixed(1)} purs ${q.pursuingNow}`).join(' | '));
      // a foe it can fight: awake, present, within 12 m, reachable (height within 2 m); one out of reach gets shurikens
      let foe: B = null, fd = Infinity;
      for (const q of awake) {
        if ((q.view().presence ?? 1) < 0.5) continue;
        const d = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
        if (d < 12 && d < fd) { fd = d; foe = q; }
      }
      // a fight with a LEASHED group lasts at most 25 s before it walks on (one that will not come is left behind); a
      // PURSUING group always comes to him: it is fought until it is dead
      const leashedOnly = awake.length > 0 && !awake.some((q) => q.pursuingNow);
      if (leashedOnly && fightSince < 0) fightSince = t;
      if (!leashedOnly) fightSince = -1;
      const givenUp = !KILLALL && fightSince >= 0 && t - fightSince > 25;
      if (givenUp) foe = null;
      // reachable: its height within 2 m of his, and ON THE ROAD — ground under it no more than 1.5 m below the line there
      // (the fighter never chases one down into a pit beside the road: one there gets shurikens)
      const lineY = line[best].y;
      const foeGround = foe ? w.ctx().physics.groundHeight(foe.pos.x, foe.pos.z, foe.pos.y + 0.5).y : NaN;
      const reach = foe && Math.abs(foe.pos.y - p.pos.y) < 2 && foeGround > lineY - 1.5;
      // a foe that has stayed out of reach for 4 s no longer steers him (he goes back to the line; it may follow)
      if (foe && !reach) { if (unreachSince < 0) unreachSince = t; } else unreachSince = -1;
      if (foe && !reach && t - unreachSince > 4) foe = null;
      // KILLALL (the like-for-like row): with the groups leashed, he walks to a living awake member that will not come
      if (KILLALL && !foe && awake.length) {
        let k: B = null, kd = Infinity;
        for (const q of awake) { const d = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z); if (d < kd && (q.view().presence ?? 1) >= 0.5) { kd = d; k = q; } }
        if (k && kd < 40) { foe = k; fd = kd; }
      }
      if (foe && reach) lastFoe = t; // (only a foe it can fight holds it there: one out of reach gets shurikens on the way)
      // a group is awake and one was in sight lately: it holds its ground and lets them come (fights it where it comes)
      const reachNow = foe && Math.abs(foe.pos.y - p.pos.y) < 2;
      const holdGround = !foe && !givenUp && awake.length > 0 && t - lastFoe < 10;
      // no progress is expected only while it is actually FIGHTING (a foe it can reach, or holding for one): an awake
      // enemy it cannot reach (above it on a face) does not stop it routing back to the line
      if ((foe && (reach || (KILLALL && reachNow))) || holdGround) progAt = t;
      // off the line with no progress (a pit it cannot climb): a walkable route back to a line point ahead of its progress
      if (!foe && !holdGround && t - progAt > 1.5 && !route && t - routeAt > 2) {
        routeAt = t;
        route = walkRoute(w.ctx().physics, p.pos, (x, z, y) => {
          for (let i = prog; i <= Math.min(endI, prog + AHEAD); i++) if (Math.hypot(line[i].x - x, line[i].z - z) < 1.5 && Math.abs(line[i].y - y) < 1.2) return true;
          return false;
        });
      }
      if (route) {
        while (route.length && Math.hypot(route[0].x - p.pos.x, route[0].z - p.pos.z) < 0.8) route.shift();
        if (!route.length || foe || t - routeAt > 20) route = null;
      }
      const look = route ? route[Math.min(route.length - 1, 1)] : line[Math.min(endI, best + 3)];
      stillFor = Math.hypot(p.pos.x - lastPos.x, p.pos.z - lastPos.z) < 0.02 ? stillFor + 1 / 60 : 0;
      lastPos = { ...p.pos };
      const tgt = foe && (reach || (KILLALL && reachNow)) ? foe.pos : look;
      let yaw = Math.atan2(tgt.x - p.pos.x, tgt.z - p.pos.z);
      const down: Action[] = [], pressed: Action[] = [];
      const ri = rolls.findIndex((r) => r <= t && r > t - 0.05);
      if (ri >= 0) {
        rolls.splice(ri, 1);
        side = -side;
        // (a fighter does not roll off an edge: a side whose ground 3 m out drops more than 1.2 m is refused; both → back)
        const dropAt = (sd: number) => {
          const f = forwardFromYaw(yaw), r = rightFromYaw(yaw), fx = f.x, fz = f.z, rx = r.x, rz = r.z;
          const dx = (fx + sd * rx) / Math.SQRT2, dz = (fz + sd * rz) / Math.SQRT2;
          const g = w.ctx().physics.groundHeight(p.pos.x + dx * 3, p.pos.z + dz * 3, p.pos.y + 1.5).y;
          return p.pos.y - g > 1.2;
        };
        if (dropAt(side)) side = -side;
        if (dropAt(side)) down.push('back');
        else down.push(side > 0 ? 'right' : 'left', 'forward');
        pressed.push('dodge');
      } else if (foe && reach && fd < 2.3) {
        if (t - lastAtk > 0.3) { pressed.push('attack'); lastAtk = t; }
      } else if (foe && !reach && fd < 12 && t - lastThrow > 0.5) {
        yaw = Math.atan2(foe.pos.x - p.pos.x, foe.pos.z - p.pos.z);
        pressed.push('throw');
        lastThrow = t;
      } else if (holdGround) {
        /* waits for them to come */
      } else {
        down.push('forward');
        if (route && stillFor > 1 && Math.round(t * 60) % 30 === 0) pressed.push('jump'); // (no headway along its route)
        // no progress for 1.5 s on the line (nothing to fight): sidestep and jump out of it
        if (!foe && !route && t - progAt > 1.5 && t > unstickUntil) unstickUntil = t + 0.6;
        if (t < unstickUntil) { down.push(side > 0 ? 'right' : 'left'); if (Math.round(t * 60) % 20 === 0) pressed.push('jump'); }
        if (t >= unstickUntil && unstickUntil > 0 && t - unstickUntil < 0.05) side = -side;
      }
      // (a fighter does not charge a foe off an edge: while fighting, no step forward when the ground 1.5 m ahead drops
      //  more than 1.2 m — it holds and throws instead)
      if (foe && p.view?.().grounded && down.includes('forward')) {
        const f = forwardFromYaw(yaw);
        const g = w.ctx().physics.groundHeight(p.pos.x + f.x * 1.5, p.pos.z + f.z * 1.5, p.pos.y + 1.5).y;
        if (p.pos.y - g > 1.2) {
          for (let k = down.length - 1; k >= 0; k--) if (down[k] === 'forward' || down[k] === 'left' || down[k] === 'right') down.splice(k, 1);
          if (t - lastThrow > 0.6) { pressed.push('throw'); lastThrow = t; }
          edgeHolds++;
        }
      }
      // (a fighter stuck in the air on a face — the motor's slide / cling at one point — lets go and pushes off: back + jump)
      if (!p.view?.().grounded && Math.hypot(p.pos.x - airAt.x, p.pos.y - airAt.y, p.pos.z - airAt.z) < 0.6) airStill += 1 / 60;
      else { airStill = 0; airAt = { ...p.pos }; }
      if (airStill > 1.5) {
        down.length = 0; pressed.length = 0;
        down.push('back');
        if (Math.round(airStill * 60) % 30 === 0) pressed.push('jump');
        if (airStill > 3) { airStill = 0; airAt = { ...p.pos }; unsticks++; }
      }
      w.step(scriptedInput(down, pressed, [], yaw));
      trail = hashPos(trail, p.pos);
    }
    console.log(`HASH seed ${seed} #${trail.toString(16)}`);
    meter.finish(`seed ${seed} end`);
    keepIdle(meter);
    const dead = !p.alive();
    if (dead) {
      const gi = lastHitGrp !== null ? order.indexOf(lastHitGrp) + 1 : 0;
      deathTrace.push(`seed ${seed}: died to group ${lastHitGrp} (the ${gi}${gi === 1 ? 'st' : gi === 2 ? 'nd' : gi === 3 ? 'rd' : 'th'} met) · his pips when it woke ${lastHitGrp !== null ? pipsAt.get(lastHitGrp) : '?'} · its last three hits:\n    ` + hitRec.slice(-3).join('\n    '));
    }
    const done = !dead && !stuck && prog >= endI - 1;
    if (dead) deaths++;
    if (done) { finished++; times.push(n / 60); }
    if (stuck || (!dead && !done)) stuckRuns++;
    pipsL.push(dead ? hp0 : hp0 - p.hp());
    const kills = (w.phantoms as B[]).filter((q) => q.dead).length;
    order.forEach((g, i) => {
      const f = (perGroup[i] ??= { pips: 0, len: 0, n: 0, deaths: 0 });
      f.pips += gPips.get(g) ?? 0; f.len += (gEnd.get(g) ?? w.sim.time) - gStart.get(g)!; f.n++;
      if (dead && g === lastG) f.deaths++;
    });
    { const po = (w.phantoms as B[]).reduce((n: number, q: B) => n + (q.perchOuts ?? 0), 0); perchOutsAll += po; if (po) perchAt.push(`seed ${seed}: ${po}`); }
    rows.push(`seed ${seed}: ${dead ? 'DIED' : done ? 'finished' : stuck ? `STUCK at line ${prog}/${endI} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})` : `TIMEOUT at line ${prog}/${endI}`} ${(n / 60).toFixed(1)} s · pips ${dead ? hp0 : hp0 - p.hp()} · groups met ${met.size}/${groups.length} · kills ${kills}/${spawns.length}`);
  }
  const s = [...pipsL].sort((x, y) => x - y);
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)] : NaN);
  console.log(`FOREST pursuit ${ON ? 'ON' : 'OFF'}${KILLALL ? ' (kills all)' : ''}${env.P_PHP ? ` · pursuer hp ${env.P_PHP}` : ''} · fighter · ${PIPS} pips · line ${line.length} pts (${ids.join(' + ')})\n${rows.join('\n')}\nFOREST TOTAL finished ${finished}/${N} · deaths ${deaths}/${N} · neither ${stuckRuns} · pips median ${N % 2 ? s[(N - 1) / 2] : (s[N / 2 - 1] + s[N / 2]) / 2} mean ${(pipsL.reduce((x, y) => x + y, 0) / N).toFixed(2)} · time to finish median ${med(times).toFixed(1)} s · longest gap between attempts (2+ living) ${maxIdle.toFixed(2)} s${idleAt ? ` (${idleAt})` : ''} · the last living member: longest ${maxLone.toFixed(2)} s, most over its own bound ${Number.isFinite(loneExcess) ? loneExcess.toFixed(2) : '-'} s${loneAt ? ` (${loneAt})` : ''}`);
  // the bot can walk the level: every walk FINISHES or DIES (none stuck, none timed out); with the groups leashed it finishes
  // ≥ 90 % (with the pursuit on, deaths are the measurement, not a bot failure)
  console.log(`FOREST BY GROUP (in the order met) ${perGroup.map((f, i) => `#${i + 1}: pips ${(f.pips / f.n).toFixed(2)} · fight ${(f.len / f.n).toFixed(1)} s · deaths ${f.deaths} (n ${f.n})`).join(' | ')}`);
  console.log(`FOREST PRESSURE while a group is awake: ${(strikesAt / Math.max(awakeTime, 1e-9) * 60).toFixed(1)} strike starts / min · ${(hitsLanded / Math.max(strikesAt, 1)).toFixed(2)} hits landed per strike start · awake ${awakeTime.toFixed(0)} s`);
  expect(stuckRuns).toBe(0);
  if (!ON) expect(finished).toBeGreaterThanOrEqual(Math.ceil(N * 0.9));
  // (the Lead's bound, by group size: ≤ 3.0 s between attempts while two or more live; the last ≤ its cooldown + 1.5 s)
  if (deathTrace.length) console.log('FOREST DEATHS\n  ' + deathTrace.join('\n  '));
  console.log(`FOREST PHASE-OUTS (no free kills: a member with no strike of any kind phased out): ${perchOutsAll}${perchAt.length ? ' · ' + perchAt.join(' | ') : ''}`);
  console.log(`FOREST RETURNS playerReturned: ${JSON.stringify(returns)}${returnAt.length ? ' · unstuck at ' + returnAt.slice(0, 8).join(' | ') : ''}`);
  console.log(`FOREST CADENCE closest strike starts by different living members of a pursuing group: ${Number.isFinite(minStartGap) ? minStartGap.toFixed(2) + ' s (' + minStartAt + ')' : '-'} · strike starts / min ${(strikesAt / Math.max(awakeTime, 1e-9) * 60).toFixed(1)}${env.P_RATE_REF ? ` against the leashed ${env.P_RATE_REF}` : ''}`);
  if (ON) expect(maxIdle).toBeLessThanOrEqual(3.0);
  if (ON) expect(loneExcess).toBeLessThanOrEqual(0);
  // (the cadence ruling) starts by different living members of a pursuing group ≥ pursueStartGap apart, in every fight; and,
  // given the leashed row's rate on the same groups (P_RATE_REF, strike starts / min), the pursuing rate within ±10 %
  if (ON) expect(minStartGap).toBeGreaterThanOrEqual(PHANTOM_AI.pursueStartGap - 1e-6);
  if (ON && env.P_RATE_REF) expect(Math.abs((strikesAt / Math.max(awakeTime, 1e-9) * 60) / Number(env.P_RATE_REF) - 1)).toBeLessThanOrEqual(0.1);
}, 0);
