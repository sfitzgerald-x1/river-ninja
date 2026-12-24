// MEASURE ONLY (FB=1): the fights round the gates and on the far bank, with the shared fighter (rn/combat-fighter).
import { it } from 'vitest';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import type { BenchEvent } from '../../mechanics/combat/bench';
import { denseDepth } from '../../mechanics/shared/growth';
import { fighterBot, GameEye, onSeenLeap, senseFor, viewOf } from '../../mechanics/combat/fighter';
import { sees } from '../../mechanics/phantom/seen.testkit';
import { buildJourney } from '../ascent/journey';
import { FAR_BANK_ON, farBankTrail } from './farBank';
type XZ = readonly [number, number];
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const ROAD: XZ[] = [[-5, 252], [-2, 261], [5, 274], [22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [31, 336], [35, 344], [40, 352]];
const FAR: XZ[] = [[22, 286], [34, 292], [46, 294], [58, 294], [70, 296], [76, 308], [78, 320], [78, 332], [78, 344], [78, 356], [78, 368], [84, 380], [98, 390], [108, 398], [110, 404], [108, 412], [98, 416], [88, 418], [78, 419], [70, 421], [60, 426]];
/** the careful way: up on the slope, ≥ 16 m from every post, out by the bank past the wood's north end */
const CAREFUL: XZ[] = [[22, 286], [34, 292], [46, 294], [58, 290], [72, 284], [96, 292], [112, 304], [118, 320], [118, 346], [118, 372], [119, 392], [118, 410], [117, 430], [104, 436], [92, 434], [82, 428], [72, 423], [60, 426]];
const WATER: XZ[] = [[22, 286], [46, 294], [58, 294], [70, 294], [76, 306], [78, 322], [77, 338], [76, 352], [79, 366], [84, 378], [87, 392], [100, 401], [104, 410], [92, 417], [78, 419], [70, 421], [60, 426]];
const MIDDLE: XZ[] = [[22, 286], [46, 294], [58, 294], [74, 294], [88, 302], [94, 320], [94, 340], [94, 360], [94, 380], [102, 396], [105, 410], [92, 418], [78, 419], [70, 421], [60, 426]];
/** THE STRIP between the hillside growth (x <= 20) and the waystation's yard: off the road beside the gates, and leaving the road just short of the bridge; and the road itself to the same place */
const STRIP: XZ[] = [[22, 286], [14, 299], [14.5, 311], [14.5, 322], [16, 335], [19, 346], [27, 354], [29, 366], [28, 378], [25, 390], [18, 398], [14, 402]];
const STRIP2: XZ[] = [[22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [29, 336], [28, 344], [28, 354], [29, 366], [28, 378], [25, 390], [18, 398], [14, 402]];
const ROADTO: XZ[] = [[22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [31, 336], [35, 344], [40, 352], [46, 364], [49, 372], [54, 382], [58, 392], [60, 400], [36, 401], [14, 402]];
/** UP THE BANK between the two levels of the switchback, from the crossing (main's own ground), and the road's own loop there */
const UPBANK: XZ[] = [[54, 382], [58, 392], [60, 400], [64.5, 401.5], [64.5, 404], [62, 409], [60, 415]];
const UPSTRAIGHT: XZ[] = [[54, 382], [58, 392], [60, 400], [60, 407], [60, 415]];
const LOOP: XZ[] = [[54, 382], [58, 392], [60, 400], [36, 401], [14, 402], [7, 404.5], [5, 408], [8, 411.5], [14, 413], [36, 414], [60, 415]];
/** beside the houses and through the new growth, hugging its edges */
const HUG: XZ[] = [[22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [29, 336], [28, 344], [30, 354], [30, 364], [26, 372], [26, 386], [24, 392], [18, 398], [14, 402]];
interface Opt {
  /** what he presses when he has moved under 0.5 m in half a second */
  out?: 'dodge' | 'jump' | 'side';
  /** he goes round the old rock line at x 88-92, z 392-403 instead of running at a point behind it */
  round?: boolean;
  /** at the crossing's bank: a jump and a double jump */
  bank?: boolean; L: Level; ids: number[]; hearts: number; seed: number; route: readonly XZ[]; mode: 'fight' | 'run' | 'leave' | 'sneak'; leave?: readonly XZ[]; secs?: number }
interface Out { died: boolean; won: boolean; lost: number; secs: number; noticed: number[]; most: number; letGo: number | null; left: number; why: Why }
/** why a runner is or is not hit: per enemy step while alert, and each throw and cut */
interface Why { slashTold: number; throwTold: number; threw: number; hitBy: Record<string, number>; intoSolid: number; steps: number; clear: number; inRange: number; clearInRange: number; inGrowth: number; nearest: Record<number, number>; firstAt: Record<number, number>; inFull: number[]; inOpen: number[]; him: number[]; himSettled: number[] }
function play(given: Opt): Out {
  const rng = new Rng(given.seed * 9973 + 7);
  // (each run takes its own course: every point of a runner's route up to 0.8 m off, so 60 runs are not a few courses repeated)
  const o: Opt = given.mode === 'run' ? { ...given, route: given.route.map(([x, z]) => [x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)] as const as XZ) } : given;
  const lv: Level = { ...o.L, spawns: { ...o.L.spawns, enemies: o.L.spawns.enemies.filter((e) => o.ids.includes(e.id)).map((e) => ({ ...e })) } };
  const [x0, z0] = [o.route[0][0] + rng.range(-0.6, 0.6), o.route[0][1] + rng.range(-0.6, 0.6)];
  const sim = new Sim(lv);
  lv.spawns.player = { x: x0, y: sim.physics.groundHeight(x0, z0).y, z: z0 };
  lv.spawns.playerYaw = Math.atan2(o.route[1][0] - x0, o.route[1][1] - z0);
  const p = components.createPlayer(sim, lv) as B;
  components.spawnEnemies(sim, lv);
  const foes = sim.actors.filter((a) => o.ids.includes(a.id)) as Actor[];
  // (hearts: the run's max and full)
  const h = p.health ?? p;
  if (typeof p.setMaxHp === 'function') p.setMaxHp(o.hearts);
  else if (h && 'max' in h) { h.max = o.hearts; h.hp = o.hearts; }
  const events: BenchEvent[] = [];
  const noticed = new Set<number>();
  const level = new Map<number, string>();
  let lost = 0;
  let firstAlert = -1;
  let n = 0;
  for (const type of ['dodge', 'teleport', 'enemyTelegraph', 'teleportCancelled', 'hit'] as const) sim.events.on(type as never, ((q: unknown) => events.push({ type, p: q, time: sim.time } as never)) as never);
  sim.events.on('awareness', (e) => { level.set(e.enemyId, e.level); if (e.level === 'alert') { noticed.add(e.enemyId); if (firstAlert < 0) firstAlert = n; } });
  sim.events.on('playerDamaged', (e) => (lost += e.amount));
  const why: Why = { slashTold: 0, throwTold: 0, threw: 0, hitBy: {}, intoSolid: 0, steps: 0, clear: 0, inRange: 0, clearInRange: 0, inGrowth: 0, nearest: {}, firstAt: {}, inFull: [], inOpen: [], him: [], himSettled: [] };
  let fullFor = 0;
  let hitAt = -999;
  sim.events.on('hit', (e) => { if (e.targetId === p.id) hitAt = n; });
  const was = new Map<number, { x: number; z: number }>();
  const flying = new Set<number>();
  sim.events.on('enemyTelegraph', (e) => { if (e.kind === 'slash') why.slashTold++; else if (e.kind === 'throw') why.throwTold++; });
  sim.events.on('throw', (e) => { if (e.ownerId !== p.id) { why.threw++; flying.add(e.projectileId); } });
  sim.events.on('projectileImpact', (e) => { if (flying.has(e.projectileId) && !e.onEntity) why.intoSolid++; });
  sim.events.on('hit', (e) => { if (e.targetId === p.id && e.damage > 0) why.hitBy[e.kind] = (why.hitBy[e.kind] ?? 0) + 1; });
  const watch = () => {
    // (m/s over the ground this step: an alerted red's and his own, where the growth is at full depth and where there is none)
    const pace = (id: number, q: { x: number; z: number }) => { const w = was.get(id); was.set(id, { x: q.x, z: q.z }); return w ? Math.hypot(q.x - w.x, q.z - w.z) * 60 : 0; };
    const his = pace(p.id, p.pos);
    if (denseDepth(sim, p.pos) >= 2.5) { why.him.push(his); fullFor++; if (fullFor > 60 && n - hitAt > 60) why.himSettled.push(his); } else fullFor = 0;
    for (const a of foes) { const v = pace(a.id, a.pos); if (!a.alive() || level.get(a.id) !== 'alert' || v < 0.5) continue; const d = denseDepth(sim, a.pos); if (d >= 2.5) why.inFull.push(v); else if (d <= 0) why.inOpen.push(v); }
    for (const a of foes) {
      if (!a.alive()) continue;
      const d = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
      why.nearest[a.id] = Math.min(why.nearest[a.id] ?? Infinity, d);
      if (level.get(a.id) !== 'alert') continue;
      why.firstAt[a.id] ??= d;
      why.steps++;
      const see = sim.physics.lineOfSight({ x: a.pos.x, y: a.pos.y + 1.55, z: a.pos.z }, { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z });
      const range = d >= 8 && d <= 18;
      if (see) why.clear++;
      if (range) why.inRange++;
      if (see && range) why.clearInRange++;
      if (denseDepth(sim, a.pos) > 1) why.inGrowth++;
    }
  };
  const eye = new GameEye(sim.physics, p, lv.spawns.playerYaw);
  const bot = fighterBot({ eye, seed: o.seed, physics: sim.physics, view: viewOf(foes), notice: onSeenLeap(sees as never) });
  const lag = o.seed % 4;
  const ROCKS = lv.solids.filter((b) => b.material === 'rock' && b.box.min.x > 87 && b.box.max.x < 93 && b.box.min.z > 391 && b.box.max.z < 404).map((b) => b.box);
  const queue: (InputState | null)[] = [];
  let i = 1;
  let stuck = 0;
  let most = 0;
  let letGo: number | null = null;
  let leaving = false;
  const walk = (pts: readonly XZ[], how: 'run' | 'sprint' | 'sneak'): InputState | null => {
    while (i < pts.length && Math.hypot(pts[i][0] - p.pos.x, pts[i][1] - p.pos.z) < 1.8) { i++; stuck = 0; }
    if (i >= pts.length) return null;
    const inp = emptyInput();
    let to: XZ = pts[i];
    if (o.round) {
      let through = false;
      for (let u = 0; u <= 1; u += 0.02) { const x = p.pos.x + (to[0] - p.pos.x) * u; const z = p.pos.z + (to[1] - p.pos.z) * u; if (ROCKS.some((b) => x > b.min.x - 0.45 && x < b.max.x + 0.45 && z > b.min.z - 0.45 && z < b.max.z + 0.45)) { through = true; break; } }
      if (through) to = p.pos.z > 390.8 ? [Math.min(89.2, p.pos.x), 390.2] : [93.8, 390];
    }
    inp.cameraYaw = Math.atan2(to[0] - p.pos.x, to[1] - p.pos.z);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    if (how === 'sprint') { inp.down.sprint = true; inp.held.sprint = 1; }
    if (how === 'sneak') { inp.down.sneak = true; inp.held.sneak = 1; }
    if (++stuck % 180 > 120) inp.move = { x: stuck % 360 > 180 ? 0.8 : -0.8, y: 0.6 };
    if (how === 'sprint' && stuck % 90 === 60) inp.pressed.jump = inp.down.jump = true;
    return inp;
  };
  const track: number[][] = [];
  let bankT = 0;
  let bankAt = -1;
  let bankGap = 0;
  let held = 0;
  const cuts: { n: number; x: number; y: number; z: number; by: number; kind: string }[] = [];
  sim.events.on('hit', (e) => { if (e.targetId === p.id && e.damage > 0) cuts.push({ n, x: p.pos.x, y: p.pos.y, z: p.pos.z, by: e.attackerId, kind: e.kind }); });
  const tell = (how: string) => {
    const c0 = cuts[0]; const q = p.pos;
    let still = 0; for (let k = track.length - 1; k >= 0 && Math.hypot(track[k][0] - q.x, track[k][2] - q.z) < 1.5; k--) still++;
    const before = c0 ? track[Math.max(0, c0.n - 60)] : null;
    const solids = lv.solids.map((b) => ({ b, d: Math.hypot(Math.max(b.box.min.x - q.x, 0, q.x - b.box.max.x), Math.max(b.box.min.z - q.z, 0, q.z - b.box.max.z)) })).filter((v) => v.d < 2.5 && v.b.box.max.y > q.y + 0.3 && v.b.box.min.y < q.y + 1.8).sort((a, b) => a.d - b.d).slice(0, 5);
    console.log(`TRACE ${o.out ?? (o.ids.length ? 'plain' : 'no enemies')} seed ${o.seed} ${how}; stopped ${(held / 60).toFixed(1)} s in all; at ${(n / 60).toFixed(1)} s, (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}), heading for point ${i} ${JSON.stringify(o.route[i])}; within 1.5 m of there for the last ${(still / 60).toFixed(1)} s; moved ${before && c0 ? Math.hypot(before[0] - c0.x, before[2] - c0.z).toFixed(1) : '-'} m in the second before the first hit; hits ${cuts.map((c) => `${(c.n / 60).toFixed(1)}s ${c.kind} by ${c.by} at (${c.x.toFixed(1)}, ${c.z.toFixed(1)})`).join(', ')}; water ${sim.physics.waterAt(q.x, q.z) ? 'yes' : 'no'}; growth ${denseDepth(sim, q).toFixed(1)} m; solids ${solids.map((v) => `#${v.b.id} ${v.b.tag ?? v.b.material} ${v.d.toFixed(2)} m`).join(', ') || 'none within 2.5 m'}; foes ${foes.filter((a) => a.alive()).map((a) => `${a.id} ${Math.hypot(a.pos.x - q.x, a.pos.z - q.z).toFixed(1)} m`).join(', ')}`);
  };
  const max = 60 * (o.secs ?? 90);
  for (; n < max; n++) {
    const awake = foes.filter((a) => a.alive() && (level.get(a.id) === 'alert' || level.get(a.id) === 'searching'));
    const near = awake.filter((a) => level.get(a.id) === 'alert' && Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) < 18);
    most = Math.max(most, near.length);
    let input: InputState | null;
    if (o.mode === 'fight') {
      const d = awake.length ? bot.decide(senseFor(sim, p, awake, events)) : walk(o.route, 'run');
      if (awake.length) { queue.push(d); input = queue.length > lag ? queue.shift()! : null; } else { queue.length = 0; input = d; }
    } else if (o.mode === 'leave') {
      if (!leaving && firstAlert >= 0 && n > firstAlert + 90) { leaving = true; i = 0; }
      if (leaving) { input = walk(o.leave!, 'run'); if (!input && letGo === null) letGo = -1; }
      else if (firstAlert >= 0) { queue.push(bot.decide(senseFor(sim, p, awake, events))); input = queue.length > lag ? queue.shift()! : null; } else input = walk(o.route, 'run');
      if (leaving && (letGo === null || letGo < 0) && !foes.some((a) => a.alive() && level.get(a.id) === 'alert')) { letGo = (n - firstAlert - 90) * FIXED_DT; }
    } else input = walk(o.route, o.mode === 'sneak' ? 'sneak' : 'sprint');
    if (o.mode === 'run' && track.length > 30) {
      const [a, b] = [track[track.length - 1], track[track.length - 31]];
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.5) {
        held++;
        if (o.out && input) {
          const side = Math.floor(n / 40) % 2 ? 1 : -1;
          if (o.out === 'side') input.move = { x: side, y: 0 };
          if (o.out === 'dodge' && n % 20 === 0) { input.move = { x: side, y: 0 }; input.pressed.dodge = input.down.dodge = true; }
          if (o.out === 'jump' && n % 20 === 0) input.pressed.jump = input.down.jump = true;
        }
      }
    }
    if (o.bank && input) {
      // (as in the 100 tries: running at it, a jump and a second one 8-25 steps later, again every 1.5 s)
      if (bankAt < 0) { bankAt = rng.int(12, 34); bankGap = rng.int(8, 26); }
      if (p.pos.z > 399 && p.pos.y < 47.2) { const c = bankT++ % 90; if (c === bankAt || c === bankAt + bankGap) input.pressed.jump = true; input.down.jump = true; input.move = { x: 0, y: 1 }; }
    }
    events.length = 0;
    sim.step(eye.see(input), FIXED_DT);
    if (o.mode === 'run') watch();
    if (o.mode === 'run') track.push([p.pos.x, p.pos.y, p.pos.z, i]);
    if (p.hud().hp <= 0 && o.mode === 'run') tell('DIED');
    if (p.hud().hp <= 0) return { died: true, won: false, lost, secs: n * FIXED_DT, noticed: [...noticed], most, letGo, left: foes.filter((a) => a.alive()).length, why };
    if (o.mode === 'fight' && foes.every((a) => !a.alive())) break;
    if (o.mode === 'run' && i >= o.route.length && (held > 30)) tell('ran through');
    if ((o.mode === 'run' || o.mode === 'sneak') && i >= o.route.length) break;
    if (o.mode === 'leave' && letGo !== null && letGo >= 0) break;
  }
  return { died: false, won: foes.every((a) => !a.alive()), lost, secs: n * FIXED_DT, noticed: [...noticed], most, letGo, left: foes.filter((a) => a.alive()).length, why };
}
const diag = (rs: Out[]): string => {
  const sum = (f: (w: Why) => number) => rs.reduce((a, r) => a + f(r.why), 0);
  const n = rs.length;
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(0)} %` : '-');
  const ids = [...new Set(rs.flatMap((r) => Object.keys(r.why.nearest)))].map(Number).sort((a, b) => a - b);
  const kinds: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.why.hitBy)) kinds[k] = (kinds[k] ?? 0) + v;
  return `per run: cuts begun ${(sum((w) => w.slashTold) / n).toFixed(2)}, throws begun ${(sum((w) => w.throwTold) / n).toFixed(2)}, thrown ${(sum((w) => w.threw) / n).toFixed(2)}, stopped by a trunk or the ground ${(sum((w) => w.intoSolid) / n).toFixed(2)}, hits ${JSON.stringify(kinds)} | while alert (${(sum((w) => w.steps) / n / 60).toFixed(1)} enemy-seconds a run): sees him ${pct(sum((w) => w.clear), sum((w) => w.steps))}, within throwing range 8-18 m ${pct(sum((w) => w.inRange), sum((w) => w.steps))}, both ${pct(sum((w) => w.clearInRange), sum((w) => w.steps))}, itself in the slow growth ${pct(sum((w) => w.inGrowth), sum((w) => w.steps))} | nearest / distance when first alert: ${ids.map((i) => `${i}: ${med(rs.map((r) => r.why.nearest[i])).toFixed(1)} / ${rs.some((r) => r.why.firstAt[i] !== undefined) ? med(rs.filter((r) => r.why.firstAt[i] !== undefined).map((r) => r.why.firstAt[i])).toFixed(1) : '-'} m`).join(', ')}`;
};
const paces = (rs: Out[]): string => {
  const f = (name: string, xs: number[]) => { xs.sort((a, b) => a - b); const q = (u: number) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(u * xs.length))].toFixed(1) : '-'); return `${name} median ${q(0.5)}, 95th ${q(0.95)}, top ${q(1)} m/s, over 4.8 in ${xs.length ? ((100 * xs.filter((v) => v > 4.8).length) / xs.length).toFixed(1) : '-'} % of ${(xs.length / 60).toFixed(0)} s`; };
  return [f('alerted reds in full growth', rs.flatMap((r) => r.why.inFull)), f('alerted reds in the open', rs.flatMap((r) => r.why.inOpen)), f('the player in full growth', rs.flatMap((r) => r.why.him)), f('the player more than 1 s in, no hit in the last second', rs.flatMap((r) => r.why.himSettled))].join(' | ');
};
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
function row(name: string, runs: number, make: (seed: number) => Opt): void {
  const rs = Array.from({ length: runs }, (_, k) => play(make(k + 1)));
  const who = new Map<number, number>();
  for (const r of rs) for (const id of r.noticed) who.set(id, (who.get(id) ?? 0) + 1);
  if (make(1).mode === 'run') { console.log(`WHY ${name}: ${diag(rs)}`); console.log(`PACE ${name}: ${paces(rs)}`); }
  const gone = rs.filter((r) => r.letGo !== null && r.letGo >= 0);
  console.log(`ROW ${name}: ${runs} runs | deaths ${rs.filter((r) => r.died).length} | won ${rs.filter((r) => r.won).length} | hearts lost median ${med(rs.map((r) => r.lost))}, worst ${Math.max(...rs.map((r) => r.lost))} | ${med(rs.map((r) => r.secs)).toFixed(1)} s median | on him at once: most ${Math.max(...rs.map((r) => r.most))} | noticed by ${[...who].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(' ') || 'nobody'}${make(1).mode === 'leave' ? ` | let go ${gone.length}/${runs}, after ${gone.length ? med(gone.map((r) => r.letGo!)).toFixed(1) : '-'} s` : ''}`);
}
it.runIf(ENV.FB === '1')('the rows', () => {
  const L = buildJourney(1);
  FAR_BANK_ON.on = false;
  const L0 = buildJourney(1);
  FAR_BANK_ON.on = true;
  const three = [2113, 2114, 2115];
  const gates = [...three, 2100];
  const far = [2108, 2110, 2111, 2112];
  const near = [...gates, 2101, 2102, 2103];
  const N = Number(ENV.FB_N ?? 1);
  const only = ENV.FB_ROWS?.split(',');
  const R = (k: string, name: string, runs: number, make: (s: number) => Opt) => { if (!only || only.includes(k)) row(`${k} ${name}`, Math.max(1, Math.round(runs * N)), make); };
  // (one run traced: does he keep the hearts asked for?)
  const chk = play({ L, ids: three, hearts: 6, seed: 1, route: ROAD, mode: 'fight' });
  console.log('CHECK one fight', JSON.stringify(chk));
  R('A6', 'the entry three, 6 hearts', 60, (seed) => ({ L, ids: three, hearts: 6, seed, route: ROAD.slice(0, 4), mode: 'fight' }));
  R('A4', 'the entry three, 4 hearts', 100, (seed) => ({ L, ids: three, hearts: 4, seed, route: ROAD.slice(0, 4), mode: 'fight' }));
  R('B6', 'the white at (27, 311), 6 hearts', 60, (seed) => ({ L, ids: [2100], hearts: 6, seed, route: ROAD.slice(3), mode: 'fight' }));
  R('B4', 'the white at (27, 311), 4 hearts', 100, (seed) => ({ L, ids: [2100], hearts: 4, seed, route: ROAD.slice(3), mode: 'fight' }));
  R('B4old', 'the white, 4 hearts, WITHOUT the far bank', 100, (seed) => ({ L: L0, ids: [2100], hearts: 4, seed, route: ROAD.slice(3), mode: 'fight' }));
  R('C', 'runs past the three and the white to the crossing, 6 hearts', 60, (seed) => ({ L, ids: near, hearts: 6, seed, route: ROAD, mode: 'run', secs: 30 }));
  R('D', 'leaves the three through the slowed wood, 6 hearts', 60, (seed) => ({ L, ids: three, hearts: 6, seed, route: ROAD.slice(0, 4), mode: 'leave', leave: [[24, 284], [38, 292], [45, 306], [46, 322], [58, 330], [58, 338]], secs: 60 }));
  R('Erun', 'RUNS the far bank (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: FAR, mode: 'run', secs: 90 }));
  R('Ewater', 'RUNS the far bank close by the water (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: WATER, mode: 'run', round: true, secs: 90 }));
  R('S10', 'THE STRIP, off the road all the way, NO ENEMIES', 4, (seed) => ({ L, ids: [], hearts: 6, seed, route: STRIP, mode: 'run', secs: 60 }));
  R('S1', 'THE STRIP, off the road all the way, the road\'s enemies', 40, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: STRIP, mode: 'run', secs: 60 }));
  R('S20', 'THE STRIP, off the road just short of the bridge, NO ENEMIES', 4, (seed) => ({ L, ids: [], hearts: 6, seed, route: STRIP2, mode: 'run', secs: 60 }));
  R('S2', 'THE STRIP, off the road just short of the bridge, the road\'s enemies', 40, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: STRIP2, mode: 'run', secs: 60 }));
  R('SR0', 'THE ROAD to the same place, NO ENEMIES', 4, (seed) => ({ L, ids: [], hearts: 6, seed, route: ROADTO, mode: 'run', secs: 60 }));
  R('SR', 'THE ROAD to the same place, the road\'s enemies', 40, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: ROADTO, mode: 'run', secs: 60 }));
  R('S30', 'HUGS the new growth past the houses, NO ENEMIES', 4, (seed) => ({ L, ids: [], hearts: 6, seed, route: HUG, mode: 'run', secs: 40 }));
  R('S3', 'HUGS the new growth past the houses, the road\'s enemies', 20, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: HUG, mode: 'run', secs: 40 }));
  R('U10', 'UP THE BANK at the crossing, past the falls rocks, NO ENEMIES', 4, (seed) => ({ L, ids: [], hearts: 6, seed, route: UPBANK, mode: 'run', secs: 40 }));
  R('U1', 'UP THE BANK at the crossing, past the falls rocks, the road\'s enemies', 20, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: UPBANK, mode: 'run', secs: 40 }));
  R('U20', 'STRAIGHT UP THE BANK at the crossing, NO ENEMIES', 4, (seed) => ({ L, ids: [], hearts: 6, seed, route: UPSTRAIGHT, mode: 'run', secs: 40 }));
  R('U2', 'STRAIGHT UP THE BANK at the crossing, the road\'s enemies', 20, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: UPSTRAIGHT, mode: 'run', secs: 40 }));
  R('U30', 'THE LOOP of the switchback, NO ENEMIES', 4, (seed) => ({ L, ids: [], hearts: 6, seed, route: LOOP, mode: 'run', secs: 40 }));
  R('U3', 'THE LOOP of the switchback, the road\'s enemies', 20, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: LOOP, mode: 'run', secs: 40 }));
  R('V10', 'UP THE BANK with a double jump, from the yard, NO ENEMIES', 12, (seed) => ({ L, ids: [], hearts: 6, seed, route: UPSTRAIGHT, mode: 'run', secs: 40, bank: true }));
  R('V1', 'UP THE BANK with a double jump, from the yard, the road\'s enemies', 40, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: UPSTRAIGHT, mode: 'run', secs: 40, bank: true }));
  R('V20', 'THE LOOP, from the yard, NO ENEMIES', 12, (seed) => ({ L, ids: [], hearts: 6, seed, route: LOOP, mode: 'run', secs: 40 }));
  R('V2', 'THE LOOP, from the yard, the road\'s enemies', 40, (seed) => ({ L, ids: [2100, 2101, 2102, 2103, 2105, 2106, 2107], hearts: 6, seed, route: LOOP, mode: 'run', secs: 40 }));
  R('Ewater0', 'NO ENEMIES: runs the far bank close by the water (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: [], hearts: 6, seed, route: WATER, mode: 'run', secs: 90 }));
  R('Ewaterdodge', 'DODGES when stopped: runs the far bank close by the water (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: WATER, mode: 'run', out: 'dodge', secs: 90 }));
  R('Ewaterround', 'GOES ROUND the rocks: runs the far bank close by the water (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: WATER, mode: 'run', round: true, secs: 90 }));
  R('Ewaterjump', 'JUMPS when stopped: runs the far bank close by the water (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: WATER, mode: 'run', out: 'jump', secs: 90 }));
  R('Ewaterside', 'STEPS ASIDE when stopped: runs the far bank close by the water (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: WATER, mode: 'run', out: 'side', secs: 90 }));
  R('Emid', 'RUNS the far bank up the middle (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: MIDDLE, mode: 'run', secs: 90 }));
  R('Etrail', 'sprints the trail (no ronin yet), 6 hearts', 60, (seed) => ({ L, ids: far, hearts: 6, seed, route: farBankTrail()[0].filter((_, i) => i % 4 === 0), mode: 'run', secs: 60 }));
  R('Esneak', 'SNEAKS the far bank by the careful way (no ronin yet), 6 hearts', 20, (seed) => ({ L, ids: far, hearts: 6, seed, route: CAREFUL, mode: 'sneak', secs: 200 }));
}, 7_200_000);
