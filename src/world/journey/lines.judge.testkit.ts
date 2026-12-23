// THE FAR BANK IS NOT A FREE WAY PAST THE FIGHTS (the user: "have a few enemies to punish players from just crossing the river to
// avoid fights"). The Mechanics Lead's bar, 2026-12-22: no line across the far bank may be better than the road in BOTH time and hearts
// for the same kind of player. That player is THE REAL ONE holding sprint, never fighting, past every enemy of the stretch; the road's
// two numbers are measured here beside the lines', from the same start to the same place, so a change to the road's fights moves the
// bar with it.
import { FIXED_DT, type Actor, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { slashReach } from '../../mechanics/enemies/tactics';
import { ARCHER, NINJA } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { farBankTrail } from './farBank';
import { GATES_FORK, GATES_FORK_ON } from './gatesFork';
import { GATE_TOPS_ON } from './gateTops';
import { KNIGHT_POSTS_ON } from './leg3';

type XZ = readonly [number, number];
/** HE IS HELD UP when he has come less than `metres` nearer to his next point in `secs`: then he hops and steps aside for `aside` s. (Until 2026-12-23
 *  he did so after 2 s on any stretch, held or not, and swerved on open ground: his own fault, not the wood's) */
const STUCK = { metres: 0.5, secs: 0.5, aside: 0.5 };
const IN: XZ[] = [[22, 286], [34, 292], [46, 294], [58, 294]];
/** the way out: before the fork slantwise through the river, with it over the footbridge */
const OLD_OUT: XZ[] = [[104, 410], [92, 417], [78, 419], [70, 421], [60, 426]];
const NEW_OUT: XZ[] = [[104, 410], [GATES_FORK.bridge.x1 + 1, GATES_FORK.bridge.z], [GATES_FORK.bridge.x0 - 1.5, GATES_FORK.bridge.z], ...GATES_FORK.top.line.slice(1)];
const ROAD: XZ[] = [[22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [31, 336], [35, 344], [40, 352], [46, 364], [49, 372], [54, 382], [58, 392], [60, 400], [36, 401], [14, 402], [7, 404.5], [5, 408], [8, 411.5], [14, 413], [36, 414], [60, 415], [67, 417.5], [69, 421], [66, 424.5], [60, 426]];
const linesOf = (OUT: XZ[]): { name: string; pts: XZ[] }[] => [
  { name: 'up the slope', pts: [...IN, [70, 296], [76, 308], [78, 320], [78, 332], [78, 344], [78, 356], [78, 368], [84, 380], [98, 390], [108, 398], [110, 404], ...OUT] },
  { name: 'up the middle', pts: [...IN, [74, 294], [88, 302], [94, 320], [94, 340], [96.8, 361], [94, 380], [102, 396], ...OUT] },
  { name: 'close to the water', pts: [...IN, [70, 294], [76, 306], [78, 322], [77, 338], [76, 352], [79, 366], [84, 378], [87.5, 388], [94, 389.5], [97, 396], [100, 401], ...OUT] },
  { name: 'the trail', pts: [...IN, ...farBankTrail()[0].filter((_, i) => i % 3 === 0), ...OUT.slice(2)] },
];

/** (with the fork, for one who misses the bridge: through the river close beside it, on the south side, and up to the meeting) */
const REACH: Record<string, number> = { slash: slashReach(), throw: NINJA.throwRangeMax, shoot: ARCHER.maxRange };
const RIVER_OUT: XZ[] = [[104, 410], [93, 412.5], [84, 413.2], [72, 413.6], ...GATES_FORK.top.line.slice(1)];
interface Hit { t: number; group: number; id: number; deck: boolean; river: boolean; cost: number; x: number; z: number; d: number; kind: string; running: { id: number; kind: string; d: number; reach: number; group: number }[] }
function run(L: Level, route: readonly XZ[], seed: number, hearts: number, trace?: (t: number, at: { x: number; y: number; z: number }, to: XZ, sim: Sim, legN: number) => void, watch?: (t: number, at: { x: number; y: number; z: number }, foes: readonly Actor[], level: ReadonlyMap<number, string>) => void) {
  const hits: Hit[] = [];
  const warns: { t: number; end: number; group: number; id: number; kind: string; d: number }[] = [];
  const groupOf = new Map(L.spawns.enemies.map((e) => [e.id, e.groupId as number]));
  const rng = new Rng(seed * 9973 + 7);
  // (each run its own course: every point up to 0.8 m off)
  const pts = route.map(([x, z]): XZ => [x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)]);
  const lv: Level = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((e) => e.leg === 3).map((e) => ({ ...e })) } };
  const sim = new Sim(lv);
  lv.spawns.player = { x: pts[0][0], y: sim.physics.groundHeight(pts[0][0], pts[0][1]).y, z: pts[0][1] };
  lv.spawns.playerYaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const p = components.createPlayer(sim, lv);
  components.spawnEnemies(sim, lv);
  // (the hearts he has by this stretch)
  const { health } = p as unknown as { health: { max: number; hp: number } };
  health.max = health.hp = hearts;
  const level = new Map<number, string>();
  const noticed = new Set<number>();
  let lost = 0;
  let died = false;
  sim.events.on('awareness', (e) => { level.set(e.enemyId, e.level); if (e.level === 'alert') noticed.add(e.enemyId); });
  const blows: string[] = [];
  sim.events.on('playerDamaged', (e) => { lost += e.amount; });
  sim.events.on('playerDied', () => { died = true; });
  sim.events.on('enemyTelegraph', (e) => { warns.push({ t: n * FIXED_DT, end: n * FIXED_DT + e.duration, group: groupOf.get(e.enemyId) ?? -1, id: e.enemyId, kind: e.kind, d: Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) }); });
  const foes = sim.actors.filter((a) => a !== (p as unknown as Actor));
  // (who strikes him: the hit itself names its owner)
  const me = p as unknown as Actor, real = me.receiveHit.bind(me);
  me.receiveHit = (hit, ctx) => {
    const res = real(hit, ctx);
    if (res.applied && res.damage > 0) {
      const a = foes.find((q) => q.id === hit.attackerId);
      const B = GATES_FORK.bridge;
      hits.push({ t: n * FIXED_DT, group: groupOf.get(hit.attackerId) ?? -1, id: hit.attackerId, deck: p.pos.x > B.x0 && p.pos.x < B.x1 && Math.abs(p.pos.z - B.z) < 1.6 && p.pos.y > 50.5, river: p.pos.x > B.x0 - 2 && p.pos.x < B.x1 + 2 && Math.abs(p.pos.z - B.z) < 9 && (sim.physics.waterAt(p.pos.x, p.pos.z)?.surfaceY ?? -Infinity) > p.pos.y + 0.1, cost: res.damage, x: p.pos.x, z: p.pos.z, d: a ? Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) : -1, kind: hit.kind, running: warns.filter((w) => w.end >= n * FIXED_DT).map((w) => { const o = foes.find((q) => q.id === w.id); return { id: w.id, kind: w.kind, group: w.group, d: o ? Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) : Infinity, reach: REACH[w.kind] ?? 0 }; }) });
      blows.push(`${(n * FIXED_DT).toFixed(1)}s (${p.pos.x.toFixed(0)},${p.pos.z.toFixed(0)}) -${res.damage} ${hit.kind} by ${hit.attackerId}${a ? ` from ${Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z).toFixed(0)} m` : ''}`);
    }
    return res;
  };
  let i = 1;
  // (what holds him up, and for how long he pushed against it: STUCK)
  const way: { x: number; z: number }[] = [];
  let [aside, side, press, longest, asides] = [0, 1, 0, 0, 0];
  let most = 0;
  let n = 0;
  for (; n < 60 * 90 && i < pts.length && !died; n++) {
    const dx = pts[i][0] - p.pos.x;
    const dz = pts[i][1] - p.pos.z;
    if (Math.hypot(dx, dz) < 1.8) { i++; way.length = 0; continue; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = inp.down.sprint = true;
    inp.held.sprint = 1;
    // (no headway: a hop and a step to the side that is open; both open, in turn)
    way.push({ x: p.pos.x, z: p.pos.z });
    if (way.length > STUCK.secs * 60) way.shift();
    const gained = Math.hypot(pts[i][0] - way[0].x, pts[i][1] - way[0].z) - Math.hypot(dx, dz);
    if (aside <= 0 && way.length === STUCK.secs * 60 && gained < STUCK.metres) {
      const [fx, fz] = [Math.sin(inp.cameraYaw), Math.cos(inp.cameraYaw)];
      const open = (s: number) => { const [x, z] = [p.pos.x + fx * 0.5 - fz * s, p.pos.z + fz * 0.5 + fx * s]; return !sim.physics.querySolids({ min: { x: x - 0.4, y: p.pos.y + 0.4, z: z - 0.4 }, max: { x: x + 0.4, y: p.pos.y + 1.6, z: z + 0.4 } }).length; };
      const [l, r] = [open(-1), open(1)];
      side = l === r ? -side : r ? 1 : -1;
      aside = STUCK.aside * 60;
      asides++;
      way.length = 0;
      inp.pressed.jump = inp.down.jump = true;
    }
    if (aside-- > 0) inp.move = { x: 0.8 * side, y: 0.6 };
    const from = { x: p.pos.x, z: p.pos.z };
    sim.step(inp, FIXED_DT);
    // (the check on the walker himself, the Mechanics Lead: nearly standing still with something close before him)
    const [ax, az] = [p.pos.x + (dx / Math.hypot(dx, dz)) * 0.45, p.pos.z + (dz / Math.hypot(dx, dz)) * 0.45];
    const still = Math.hypot(p.pos.x - from.x, p.pos.z - from.z) / FIXED_DT < 1.5;
    press = still && sim.physics.querySolids({ min: { x: ax - 0.2, y: p.pos.y + 0.4, z: az - 0.2 }, max: { x: ax + 0.2, y: p.pos.y + 1.6, z: az + 0.2 } }).length ? press + FIXED_DT : 0;
    longest = Math.max(longest, press);
    trace?.(n * FIXED_DT, p.pos, pts[i], sim, aside > 0 ? 150 : 0);
    watch?.(n * FIXED_DT, p.pos, foes, level);
    most = Math.max(most, foes.filter((a) => a.alive() && level.get(a.id) === 'alert' && Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) < 18).length);
  }
  return { secs: n * FIXED_DT, lost, died, noticed: noticed.size, most, arrived: i >= pts.length, longest, asides, blows, hits, warns };
}
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];


/** THE MECHANICS LEAD's count (2026-12-23, 14:14 UTC): the walker who only sprints, against himself with the fork off. It only prints. */
export function judge(on: boolean, hearts: number, river = false, only?: string): void {
  GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = on;
  const L = buildJourney(1);
  const N = 100, tag = `JUDGE fork ${on ? 'ON ' : 'OFF'} ${hearts} hearts${river ? ' THROUGH THE RIVER' : ''}`;
  for (const l of [{ name: 'the road', pts: ROAD }, ...linesOf(river ? RIVER_OUT : on ? NEW_OUT : OLD_OUT)].filter((q) => !only || q.name === only)) {
    const rs = Array.from({ length: N }, (_, k) => ({ k: k + 1, ...run(L, l.pts, k + 1, hearts) }));
    // two groups at once: a hit of one within 1 s of a hit, or of a running warning, of another
    const byHit = (q: (typeof rs)[number]) => q.hits.some((h) => q.hits.some((o) => o.group !== h.group && Math.abs(o.t - h.t) <= 1));
    const byWarning = (q: (typeof rs)[number]) => q.hits.some((h) => q.warns.some((w) => w.group !== h.group && w.t <= h.t + 1 && w.end >= h.t - 1));
    const place = (f: (h: Hit) => boolean) => { const c = rs.map((q) => q.hits.filter(f).reduce((m, h) => m + h.cost, 0)); return `${med(c)} / ${Math.max(...c)} (${c.filter((v) => v > 0).length} walks)`; };
    const two = rs.filter((q) => byHit(q) || byWarning(q)), deck = rs.flatMap((q) => q.hits.filter((h) => h.deck)), dead = rs.filter((q) => q.died);
    console.log(`${tag} ${l.name}: ${med(rs.map((q) => q.secs)).toFixed(1)} s, hearts lost median ${med(rs.map((q) => q.lost))} worst ${Math.max(...rs.map((q) => q.lost))}, deaths ${dead.length} of ${N}, not there ${rs.filter((q) => !q.arrived && !q.died).length}; most coming at once ${Math.max(...rs.map((q) => q.most))}; two groups at once in ${two.length} walks (hit and hit ${rs.filter(byHit).length}, hit and warning ${rs.filter(byWarning).length}); the Lead's pair in ${rs.filter((q) => q.hits.some((h) => q.hits.some((o) => o.group !== h.group && Math.abs(o.t - h.t) <= 1) || h.running.some((w) => w.group !== h.group && w.d <= w.reach))).length} walks; pressing against something at most ${Math.max(...rs.map((q) => q.longest)).toFixed(2)} s, over 1 s in ${rs.filter((q) => q.longest > 1).length} walks (${rs.filter((q) => q.longest > 1).map((q) => q.k).slice(0, 8).join(' ') || 'none'}); stepped aside ${rs.reduce((m, q) => m + q.asides, 0)} times in ${rs.filter((q) => q.asides).length} walks; hits on the deck ${deck.length} in ${rs.filter((q) => q.hits.some((h) => h.deck)).length} walks, ${deck.filter((h) => h.id === 2112).length} by 2112; hearts lost a walk, median / most: on the deck ${place((h) => h.deck)}, in the river beside it ${place((h) => h.river)}`);
    for (const q of dead.slice(0, 25)) console.log(`${tag} ${l.name} DEAD walk ${q.k}: ${q.blows.join(' ; ')}`);
  }
}

/** WHERE two groups are at him at once, and who: one line a walk, the first time (the Lead's bar 2). It only prints. */
export function twoGroups(on: boolean): void {
  GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = on;
  const L = buildJourney(1);
  for (const l of linesOf(on ? NEW_OUT : OLD_OUT)) {
    const tag = `TWO fork ${on ? 'ON ' : 'OFF'} ${l.name}`, where = new Map<string, number>();
    let near = 0;
    for (let k = 1; k <= 100; k++) {
      const q = run(L, l.pts, k, 6);
      const all = q.hits.flatMap((h) => [
        ...q.hits.filter((o) => o.group !== h.group && o.t >= h.t && o.t - h.t <= 1).map((o) => ({ h, by: `hit ${o.id} ${o.kind} from ${o.d.toFixed(0)} m, ${(o.t - h.t).toFixed(2)} s later`, id: o.id, d: o.d })),
        ...q.warns.filter((w) => w.group !== h.group && w.t <= h.t + 1 && w.end >= h.t - 1).map((w) => ({ h, by: `warning ${w.id} ${w.kind} at ${w.d.toFixed(0)} m, runs ${(w.t - h.t).toFixed(2)} to ${(w.end - h.t).toFixed(2)} s from the hit`, id: w.id, d: w.d })),
      ]);
      if (!all.length) continue;
      if (all.some((a) => a.d < 5)) near++;
      const f = all[0], key = `${f.h.id} strikes, ${f.id} too, at z ${Math.round(f.h.z / 10) * 10}`;
      where.set(key, (where.get(key) ?? 0) + 1);
      console.log(`${tag} walk ${k}: ${f.h.t.toFixed(1)} s (${f.h.x.toFixed(0)}, ${f.h.z.toFixed(0)}) hit ${f.h.id} ${f.h.kind} from ${f.h.d.toFixed(0)} m | ${f.by}${all.length > 1 ? ` | and ${all.length - 1} more` : ''}`);
    }
    console.log(`${tag} SUM: ${[...where].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w}: ${n}`).join(' ; ') || 'none'}; the second within 5 m in ${near} walks`);
  }
}

/** THE MECHANICS LEAD's PAIR (2026-12-23, 14:34 UTC): a hit of one group within 1 s of a hit of another, or while a warning of another group is RUNNING
 *  whose owner has him within his own attack's reach at that moment. Beside it my first, looser count. It only prints. */
export function pairs(on: boolean): void {
  GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = on;
  const L = buildJourney(1);
  const name = (id: number) => { const e = L.spawns.enemies.find((q) => q.id === id); return `${e?.class ?? 'blade'} ${id} (group ${e?.groupId}, post ${e?.pos.x.toFixed(0)}, ${e?.pos.z.toFixed(0)})`; };
  console.log(`PAIRS reach: ${Object.entries(REACH).map(([k, v]) => `${k} ${v.toFixed(2)} m`).join(', ')}`);
  for (const l of linesOf(on ? NEW_OUT : OLD_OUT)) {
    const tag = `PAIRS fork ${on ? 'ON ' : 'OFF'} ${l.name}`, where = new Map<string, number>();
    let [loose, sharp, both] = [0, 0, 0];
    for (let k = 1; k <= 100; k++) {
      const q = run(L, l.pts, k, 6);
      const hh = q.hits.flatMap((h) => q.hits.filter((o) => o !== h && o.group !== h.group && o.t >= h.t && o.t - h.t <= 1).map((o) => ({ h, o })));
      const hw = q.hits.flatMap((h) => h.running.filter((w) => w.group !== h.group && w.d <= w.reach).map((w) => ({ h, w })));
      if (hh.length || q.hits.some((h) => q.warns.some((w) => w.group !== h.group && w.t <= h.t + 1 && w.end >= h.t - 1))) loose++;
      if (!hh.length && !hw.length) continue;
      sharp++;
      if (hh.length) both++;
      const at = (hh[0] ?? hw[0]).h, second = hh[0]?.o.id ?? hw[0].w.id, key = `${at.id} + ${second} at (${Math.round(at.x / 5) * 5}, ${Math.round(at.z / 5) * 5})`;
      where.set(key, (where.get(key) ?? 0) + 1);
      for (const { h, o } of hh) console.log(`${tag} walk ${k} HIT AND HIT: ${h.t.toFixed(2)} s at (${h.x.toFixed(1)}, ${h.z.toFixed(1)}) ${name(h.id)} ${h.kind} from ${h.d.toFixed(1)} m; ${o.t.toFixed(2)} s at (${o.x.toFixed(1)}, ${o.z.toFixed(1)}) ${name(o.id)} ${o.kind} from ${o.d.toFixed(1)} m; all his hits: ${q.blows.join(' ; ')}`);
      for (const { h, w } of hw) console.log(`${tag} walk ${k} hit and warning: ${h.t.toFixed(2)} s at (${h.x.toFixed(1)}, ${h.z.toFixed(1)}) ${h.id} ${h.kind} from ${h.d.toFixed(1)} m; ${w.id} warns of a ${w.kind} at ${w.d.toFixed(1)} m`);
    }
    console.log(`${tag} SUM: the Lead's pair in ${sharp} walks of 100 (${both} of them hit and hit), my first count ${loose}; ${[...where].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w}: ${n}`).join(' ; ') || 'none'}`);
  }
}

/** HIS STEPS AT THE BRIDGE's MOUTH: every 0.1 s from x < 97 (z > 410) to x < 88; and for all walks how long he is within 0.5 m of the rail's end. It only prints. */
export function mouth(): void {
  GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = true;
  const L = buildJourney(1);
  const SHOW: Record<string, number[]> = { 'up the slope': [66, 1], 'up the middle': [36, 42, 1], 'close to the water': [9, 44, 1], 'the trail': [1] };
  for (const l of linesOf(NEW_OUT)) {
    const at: number[] = [], through: number[] = [], side: number[] = [];
    for (let k = 1; k <= 100; k++) {
      let [near, first, last, zIn, tick] = [0, -1, -1, NaN, 0];
      const steps: string[] = [];
      run(L, l.pts, k, 6, (t, p, to, sim, leg) => {
        if (p.z < 410 || p.x > 97 || p.x < 86) return;
        if (first < 0) first = t;
        last = t;
        if (Number.isNaN(zIn) && p.x < 91) zIn = p.z;
        const north = Math.hypot(Math.max(90.28 - p.x, 0, p.x - 90.28), Math.max(417.96 - p.z, 0, p.z - 418.26)) < 0.5;
        if (north) near += FIXED_DT;
        if (SHOW[l.name]?.includes(k) && tick++ % 6 === 0 && steps.length < 60) {
          const by = sim.physics.querySolids({ min: { x: p.x - 0.45, y: p.y + 0.3, z: p.z - 0.45 }, max: { x: p.x + 0.45, y: p.y + 1.6, z: p.z + 0.45 } }).map((q) => q.tag).join('/');
          steps.push(`${t.toFixed(1)}:(${p.x.toFixed(1)},${p.z.toFixed(1)})>${to[0].toFixed(1)},${to[1].toFixed(1)}${by ? ` [${by}]` : ''}${leg % 180 > 120 ? ' aside' : ''}`);
        }
      });
      at.push(near); if (first >= 0) through.push(last - first); if (!Number.isNaN(zIn)) side.push(zIn);
      if (steps.length) console.log(`MOUTH ${l.name} walk ${k}: ${steps.join(' ')}`);
    }
    const c = (f: (v: number) => boolean) => at.filter(f).length;
    console.log(`MOUTH ${l.name} SUM: at the north rail's end over 0.2 s in ${c((v) => v > 0.2)} walks, over 0.5 s in ${c((v) => v > 0.5)}, over 1 s in ${c((v) => v > 1)}, longest ${Math.max(...at).toFixed(2)} s; from the wood's edge to x 86: median ${med(through).toFixed(2)} s, longest ${Math.max(...through).toFixed(2)} s; where he crosses x 91: z ${Math.min(...side).toFixed(1)} to ${Math.max(...side).toFixed(1)}, median ${med(side).toFixed(1)}`);
  }
}

/** WHERE HE LOSES HIS LEAD: for each 10 m northward (first time there): the time, how far 2108 (and the pair, and 2112) is behind him, how much of the way was
 *  dense growth, and when each of them noticed him. Medians over 100 walks. It only prints. */
export function chase(on: boolean): void {
  GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = on;
  const L = buildJourney(1);
  const dense = L.zones.filter((z) => z.kind === 'thicket' && z.dense).map((z) => z.box);
  const inDense = (p: { x: number; y: number; z: number }) => dense.some((b) => p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z && p.y > b.min.y - 0.5 && p.y < b.max.y);
  for (const l of linesOf(on ? NEW_OUT : OLD_OUT)) {
    const rows = new Map<number, { t: number[]; d: Record<number, number[]>; slow: number[]; x: number[] }>();
    const seen: Record<number, { t: number; z: number; d: number }[]> = { 2108: [], 2110: [], 2111: [], 2112: [] };
    for (let k = 1; k <= 100; k++) {
      let [zMax, slow, all] = [285, 0, 0];
      const told = new Set<number>();
      run(L, l.pts, k, 6, undefined, (t, p, foes, level) => {
        all++; if (inDense(p)) slow++;
        for (const id of [2108, 2110, 2111, 2112]) if (!told.has(id) && level.get(id) === 'alert') {
          told.add(id);
          const f = foes.find((q) => q.id === id)!;
          seen[id].push({ t, z: p.z, d: Math.hypot(f.pos.x - p.x, f.pos.z - p.z) });
        }
        const z = Math.floor(p.z / 10) * 10;
        if (z <= zMax) return;
        zMax = z;
        const row = rows.get(z) ?? { t: [], d: { 2108: [], 2110: [], 2111: [], 2112: [] }, slow: [], x: [] };
        rows.set(z, row);
        row.t.push(t); row.x.push(p.x); row.slow.push(slow / all);
        for (const id of [2108, 2110, 2111, 2112]) { const f = foes.find((q) => q.id === id); if (f?.alive()) row.d[id].push(Math.hypot(f.pos.x - p.x, f.pos.z - p.z)); }
        [slow, all] = [0, 0];
      });
    }
    const tag = `CHASE fork ${on ? 'ON ' : 'OFF'} ${l.name}`, q = (xs: number[], f: number) => { const c = [...xs].sort((a, b) => a - b); return c.length ? c[Math.min(c.length - 1, Math.floor(c.length * f))] : NaN; };
    for (const [z, w] of [...rows].sort((a, b) => a[0] - b[0])) console.log(`${tag} z ${z}: x ${med(w.x).toFixed(0)}, ${med(w.t).toFixed(1)} s, dense on the last 10 m ${(100 * w.slow.reduce((a, b) => a + b, 0) / w.slow.length).toFixed(0)} %; 2108 at ${q(w.d[2108], 0.1).toFixed(0)} / ${med(w.d[2108]).toFixed(0)} m (nearest tenth / median), 2110 ${med(w.d[2110]).toFixed(0)}, 2111 ${med(w.d[2111]).toFixed(0)}, 2112 ${med(w.d[2112]).toFixed(0)}`);
    for (const id of [2108, 2110, 2111, 2112]) { const e = seen[id]; if (e.length) console.log(`${tag} ${id} notices him in ${e.length} walks: at ${med(e.map((v) => v.t)).toFixed(1)} s, he is at z ${med(e.map((v) => v.z)).toFixed(0)}, ${med(e.map((v) => v.d)).toFixed(0)} m away`); }
  }
}

/** THE WALKS THAT DO NOT ARRIVE: which, where he stays, what stands round him and who is near. It only prints. */
export function lostWalks(name: string): void {
  GATES_FORK_ON.on = GATE_TOPS_ON.on = KNIGHT_POSTS_ON.on = true;
  const L = buildJourney(1), l = linesOf(NEW_OUT).find((q) => q.name === name)!;
  for (let k = 1; k <= 100; k++) {
    const steps: string[] = [];
    let [next, ax, az, still, since] = [0, 0, 0, 0, 0];
    let round = '';
    const q = run(L, l.pts, k, 6, (t, p, to, sim, leg) => {
      if (Math.hypot(p.x - ax, p.z - az) > 3) [ax, az, since] = [p.x, p.z, t];
      if (t - since > still) {
        still = t - since;
        round = `within 3 m of (${ax.toFixed(1)}, ${az.toFixed(1)}) from ${since.toFixed(1)} s for ${still.toFixed(1)} s, next point (${to[0].toFixed(1)}, ${to[1].toFixed(1)}); solids: ${sim.physics.querySolids({ min: { x: ax - 3, y: p.y + 0.3, z: az - 3 }, max: { x: ax + 3, y: p.y + 1.6, z: az + 3 } }).map((o) => `${o.tag ?? o.material} #${o.id} x ${o.box.min.x.toFixed(2)}..${o.box.max.x.toFixed(2)} z ${o.box.min.z.toFixed(2)}..${o.box.max.z.toFixed(2)}`).join(', ')}; actors within 4 m: ${sim.actors.filter((a) => Math.hypot(a.pos.x - p.x, a.pos.z - p.z) < 4 && Math.hypot(a.pos.x - p.x, a.pos.z - p.z) > 0.01).map((a) => a.id).join(' ') || 'none'}`;
      }
      if (t >= next && steps.length < 90) { next = t + (still > 3 ? 0.25 : 2); steps.push(`${t.toFixed(1)}:(${p.x.toFixed(2)},${p.y.toFixed(1)},${p.z.toFixed(2)})${leg > 0 ? ' aside' : ''}`); }
    });
    if (still > 4 || (!q.arrived && !q.died)) console.log(`LOST ${name} walk ${k}: ${q.arrived ? 'arrived' : q.died ? 'died' : 'NOT THERE'} after ${q.secs.toFixed(1)} s, lost ${q.lost}, stepped aside ${q.asides} times; longest stay ${round}`);
    if (!q.arrived && !q.died) console.log(`LOST ${name} walk ${k} STEPS: ${steps.join(' ')}`);
  }
}
