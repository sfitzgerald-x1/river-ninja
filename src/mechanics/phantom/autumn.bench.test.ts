// THE FAR BANK's LINES, WALKED BY THE FROZEN ORDINARY PLAYER WHO DODGES (`dodges`): the runner's walking plus the frozen player's own rolls, nothing else
// of his. Figures only, the Mechanics Lead judges.   AUTUMN=1 [AUTUMN_N=20] [AUTUMN_BASE=…] npx vitest run src/mechanics/phantom/autumn.bench.test.ts
// IN, OUT, LINES, STUCK and the walking are COPIED from src/world/journey/farBank.lines.test.ts at the commit AUTUMN_BASE (importing it runs its tests).
import { expect, it } from 'vitest';
import { FIXED_DT, moveDirWorld, type Actor, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { rightFromYaw, Rng, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { farBankTrail } from '../../world/journey/farBank';
import { GATES_FORK } from '../../world/journey/gatesFork';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf, type EyeView } from '../combat/fighter';
import { MOVE } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV2, unknown, VERSION } from './stretchPlayersV2.testkit';
type XZ = readonly [number, number];
// ---- the routes (one block: replaced as a whole when the source changes)
const IN: XZ[] = [[22, 286], [34, 292], [46, 294], [58, 294]];
const OUT: XZ[] = [[104, 410], [GATES_FORK.bridge.x1 + 1, GATES_FORK.bridge.z], [GATES_FORK.bridge.x0 - 1.5, GATES_FORK.bridge.z], ...GATES_FORK.top.line.slice(1)];
const LINES: { name: string; pts: XZ[] }[] = [
  { name: 'up the slope', pts: [...IN, [70, 296], [76, 308], [78, 320], [78, 332], [78, 344], [78, 356], [78, 368], [84, 380], [98, 390], [108, 398], [110, 404], ...OUT] },
  { name: 'up the middle', pts: [...IN, [74, 294], [88, 302], [94, 320], [94, 340], [96.8, 361], [94, 380], [102, 396], ...OUT] },
  { name: 'close to the water', pts: [...IN, [70, 294], [76, 306], [78, 322], [77, 338], [76, 352], [79, 366], [84, 378], [87.5, 388], [94, 389.5], [97, 396], [100, 401], ...OUT] },
  { name: 'the trail', pts: [...IN, ...farBankTrail()[0].filter((_, i) => i % 3 === 0), ...OUT.slice(2)] },
];
const STUCK = { metres: 0.5, secs: 0.5, aside: 0.5 };
// ----
for (const l of LINES) l.pts.filter(([x, z]) => x >= 72 && x <= 92 && z >= 414 && z <= 419).reduce((low, [x]) => {
  if (x > low + 1) throw new Error(`${l.name}: the route turns back on the footbridge (x ${low.toFixed(1)}, then ${x.toFixed(1)})`);
  return Math.min(low, x);
}, Infinity);
const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const N = Number(env.AUTUMN_N ?? 20), BASE = env.AUTUMN_BASE ?? 'deec5cd52', HEARTS = 6, LIMIT = 90;
const r2 = (v: number) => Math.round(v * 100) / 100; const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]; const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const STRIKING = new Set<string>(['attack', 'sweep', 'slam', 'thrust', 'shove', 'rush', 'leapStrike', 'shadowStep', 'throw', 'bowRelease', 'cast']);
const DOWNED = new Set<string>(['dead', 'assassinated', 'finished', 'stagger', 'hurt', 'knockdown', 'launched', 'getUp']);
const NOT_WALKING = new Set<string>(['dodge', 'airDash', 'hurt', 'stagger', 'knockdown', 'launched', 'getUp', 'dead']);
const THROWN = new Set<string>(['enemyShuriken', 'enemyArrow', 'enemyFire']);
/** Is the chest of a man with his feet at `p` outside the frame? (the frame only: a trunk before him does not count) */
function offScreen(v: EyeView, p: Vec3): boolean {
  const d = { x: p.x - v.pos.x, y: p.y + 1 - v.pos.y, z: p.z - v.pos.z }, f = v.forward, r = rightFromYaw(v.yaw); const depth = d.x * f.x + d.y * f.y + d.z * f.z, side = d.x * r.x + d.z * r.z, tan = Math.tan((v.fov * Math.PI) / 360);
  const up = Math.hypot(d.x - f.x * depth - r.x * side, d.y - f.y * depth, d.z - f.z * depth - r.z * side);
  return depth <= 0 || Math.abs(side) > depth * tan * v.aspect || up > depth * tan;
}
/** One warning: open from its `enemyTelegraph` until its blow has landed or passed, its projectiles are gone, or it is called off. */
interface Tell { id: number; kind: string; t: number; duration: number; off: boolean; told: boolean; landed: boolean; shots: Set<number>; on: number; state: 'open' | 'over' | 'called off' }

function walk(L: Level, route: readonly XZ[], seed: number) {
  const rng = new Rng(seed * 9973 + 7); const pts = route.map(([x, z]): XZ => [x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)]);
  const lv: Level = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((e) => e.leg === 3).map((e) => ({ ...e })) } };
  const sim = new Sim(lv), phys = sim.physics;
  lv.spawns.player = { x: pts[0][0], y: phys.groundHeight(pts[0][0], pts[0][1]).y, z: pts[0][1] }; lv.spawns.playerYaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const p = components.createPlayer(sim, lv) as unknown as Actor; components.spawnEnemies(sim, lv);
  const { health } = p as unknown as { health: { max: number; hp: number } }; health.max = health.hp = HEARTS;
  const foes = sim.actors.filter((a) => a !== p), who = new Map(lv.spawns.enemies.map((e) => [e.id, e]));
  const eye = new GameEye(phys, p, lv.spawns.playerYaw), him = stretchPlayerV2('ordinary', { eye, seed, physics: phys, view: viewOf(foes) }), lag = lagFrames(seed);
  const level = new Map<number, string>(), noticed = new Set<number>(), tells: Tell[] = [], past = new Map<number, number[]>(), queue: InputState[] = [];
  const near = () => foes.filter((a) => a.alive() && level.get(a.id) === 'alert' && flat(a.pos, p.pos) < 18), groups = (as: { id: number }[]) => new Set(as.map((a) => who.get(a.id)?.groupId)).size;
  const B = GATES_FORK.bridge, deckY = phys.groundHeight((B.x0 + B.x1) / 2, B.z).y;
  const onDeck = () => p.pos.x >= B.x0 && p.pos.x <= B.x1 && p.pos.z >= 414.9 && p.pos.z <= 418.1 && p.pos.y > deckY - 0.5;
  const hits: { t: number; at: number[]; id: number; cls: string; group: number | null; kind: string; damage: number; from: number | null; before: number | 'NONE'; again: boolean; off: boolean | null; groups: number; deck: boolean }[] = [];
  let events: BenchEvent[] = []; let [lost, rolls, died, returned, hitAt] = [0, 0, false, false, -Infinity];
  sim.events.onAny((type, q) => void events.push({ type, p: q as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('awareness', (e) => { level.set(e.enemyId, e.level); if (e.level === 'alert') noticed.add(e.enemyId); });
  sim.events.on('playerDamaged', (e) => { lost += e.amount; }); sim.events.on('playerDied', () => { died = true; }); sim.events.on('playerReturned', () => { returned = true; }); sim.events.on('dodge', (e) => { if (e.id === p.id) rolls++; });
  const callOff = (id: number) => { for (const k of tells) if (k.id === id && k.state === 'open' && !k.shots.size) k.state = 'called off'; };
  sim.events.on('enemyTelegraph', (e) => {
    if (e.duration <= 0) callOff(e.enemyId);
    else tells.push({ id: e.enemyId, kind: e.kind, t: sim.time, duration: e.duration, off: offScreen(eye.view(), e.pos), told: false, landed: false, shots: new Set(), on: sim.time, state: 'open' });
  });
  sim.events.on('teleportCancelled', (e) => { if (e.reason !== 'feint') callOff(e.actorId); }); sim.events.on('throw', (e) => { tells.filter((k) => k.id === e.ownerId && k.state === 'open').pop()?.shots.add(e.projectileId); });
  sim.events.on('hit', (e) => {
    if (e.targetId !== p.id || e.damage <= 0) return; hitAt = sim.time;
    // (its warning: the oldest with something still in the air for a thrown thing, else his latest; one that ended by itself counts for 1 s more)
    const mine = tells.filter((k) => k.id === e.attackerId && k.state !== 'called off' && (k.state === 'open' || sim.time - k.on < 1));
    const k = (THROWN.has(e.kind) ? mine.find((q) => q.shots.size) : undefined) ?? mine[mine.length - 1], w = who.get(e.attackerId), a = foes.find((q) => q.id === e.attackerId);
    hits.push({ t: r2(sim.time), at: [p.pos.x, p.pos.y, p.pos.z].map(r2), id: e.attackerId, cls: w ? (w.class ?? w.boss ?? (w.kind === 'ninja' ? 'blade' : w.kind)) : '?', group: w?.groupId ?? null, kind: e.kind, damage: e.damage, from: a ? r2(flat(a.pos, p.pos)) : null, before: k ? r2(sim.time - k.t) : 'NONE', again: !!k?.landed, off: k ? k.off : null, groups: groups(near()), deck: onDeck() });
    if (k) k.landed = true;
  });
  const free = (x: number, z: number, level0: number) => {
    const b = p.bounds(), h = (b.max.x - b.min.x) / 2, y = phys.groundHeight(x, z, level0 + 0.5).y; if (Math.abs(y - level0) > 0.4) return false;
    const top = Math.max(y, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => phys.terrain.height(x + i * h, z + j * h))) + 0.01; // (a slope: feet on its higher corner)
    return phys.isFree({ min: { x: x - h, y: top, z: z - h }, max: { x: x + h, y: top + b.max.y - b.min.y, z: z + h } });
  };
  const against = (d: Vec3): string => {
    const b = p.bounds(), s = phys.querySolids({ min: { x: b.min.x + d.x * 0.35, y: p.pos.y + 0.1, z: b.min.z + d.z * 0.35 }, max: { x: b.max.x + d.x * 0.35, y: b.max.y, z: b.max.z + d.z * 0.35 } }).sort((q, r) => r.box.max.y - q.box.max.y)[0]; if (s) return s.tag ?? s.material; return foes.some((a) => a.alive() && flat(a.pos, p.pos) < 1.4 && (a.pos.x - p.pos.x) * d.x + (a.pos.z - p.pos.z) * d.z > 0) ? 'an enemy' : 'no solid (the ground?)';
  };
  const way: { x: number; z: number }[] = [], left = (i: number) => pts.slice(i).reduce((m, q, k) => m + (k ? Math.hypot(q[0] - pts[i + k - 1][0], q[1] - pts[i + k - 1][1]) : Math.hypot(q[0] - p.pos.x, q[1] - p.pos.z)), 0);
  let [i, n, aside, side, asides, most, mostGroups, coming, two, twoRun, twoLongest] = [1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]; let [mark, markT, stall, press] = [left(1), 0, 0, 0]; let pressed: { secs: number; at: number[]; against: string } = { secs: 0, at: [], against: '' };
  for (; n < 60 * LIMIT && i < pts.length && !died; n++) {
    // ---- his walking, as in the source
    const dx = pts[i][0] - p.pos.x, dz = pts[i][1] - p.pos.z;
    if (Math.hypot(dx, dz) < 1.8) { i++; way.length = 0; continue; }
    const inp = emptyInput(); inp.cameraYaw = Math.atan2(dx, dz); inp.move = { x: 0, y: 1 }; inp.down.forward = inp.down.sprint = true; inp.held.sprint = 1;
    way.push({ x: p.pos.x, z: p.pos.z }); if (way.length > STUCK.secs * 60) way.shift(); const gained = Math.hypot(pts[i][0] - way[0].x, pts[i][1] - way[0].z) - Math.hypot(dx, dz);
    if (aside <= 0 && way.length === STUCK.secs * 60 && gained < STUCK.metres) {
      const [fx, fz] = [Math.sin(inp.cameraYaw), Math.cos(inp.cameraYaw)];
      const open = (s: number) => { const [x, z] = [p.pos.x + fx * 0.5 - fz * s, p.pos.z + fz * 0.5 + fx * s]; return !phys.querySolids({ min: { x: x - 0.4, y: p.pos.y + 0.4, z: z - 0.4 }, max: { x: x + 0.4, y: p.pos.y + 1.6, z: z + 0.4 } }).length; }; const [l, r] = [open(-1), open(1)];
      side = l === r ? -side : r ? 1 : -1; aside = STUCK.aside * 60; asides++; way.length = 0; inp.pressed.jump = inp.down.jump = true;
    }
    if (aside-- > 0) inp.move = { x: 0.8 * side, y: 0.6 };
    // ---- the frozen player's roll in its place; both go out `lag` steps late
    const a = him.decide(senseFor(sim, p, foes, events)); events = []; queue.push(a?.pressed.dodge ? a : inp);
    const sent = eye.see(queue.length > lag ? queue.shift()! : null), from = { x: p.pos.x, z: p.pos.z }; sim.step(sent, FIXED_DT);
    if (returned) { returned = false; way.length = 0; eye.cam.snap(p.pos, eye.cam.yaw); } // (the water put him back on the bank: the camera goes with him)
    // ---- the counts
    const on = near(), d = moveDirWorld(sent), dl = Math.hypot(d.x, d.z), anim: string = p.view().anim;
    most = Math.max(most, on.length); mostGroups = Math.max(mostGroups, groups(on)); let nearer = 0;
    for (const f of foes) { const h = past.get(f.id) ?? [], now = flat(f.pos, p.pos);
      if (h.length === 30 && now < h[0] && on.includes(f)) nearer++;
      if (h.push(now) > 30) h.shift(); past.set(f.id, h);
    }
    coming = Math.max(coming, nearer); const flying = new Set(sim.projectiles.map((q) => q.id)), striking: Tell[] = [];
    for (const k of tells) {
      if (k.state !== 'open') continue; for (const s of k.shots) if (!flying.has(s)) k.shots.delete(s);
      const f = foes.find((q) => q.id === k.id), v = f && f.hp() > 0 ? f.view() : null, last = !tells.some((q) => q.id === k.id && q.t > k.t);
      if (!k.shots.size && (!v || DOWNED.has(v.anim))) { k.state = k.landed ? 'over' : 'called off'; continue; }
      if (v?.telegraph === k.kind) k.told = true; const warns = last && (sim.time < k.t + k.duration && (!k.told || v?.telegraph === k.kind)), strikes = last && !!v && (v.attackPhase ? v.attackPhase === 'active' : STRIKING.has(v.anim));
      if (k.shots.size || (!k.landed && (warns || strikes))) { k.on = sim.time; striking.push(k); }
      else if (sim.time - k.on > 0.1) k.state = k.landed || sim.time >= k.t + k.duration ? 'over' : 'called off';
    }
    twoRun = groups(striking) >= 2 ? twoRun + 1 : 0; if (twoRun) two++; twoLongest = Math.max(twoLongest, twoRun);
    if (left(i) <= mark - 5) { mark = left(i); markT = sim.time; } stall = Math.max(stall, sim.time - markT);
    const dir = { x: d.x / (dl || 1), y: 0, z: d.z / (dl || 1) }, r = rightFromYaw(yawOf(dir)), slow = ((p.pos.x - from.x) * dir.x + (p.pos.z - from.z) * dir.z) / FIXED_DT < (anim === 'swim' ? MOVE.swimSpeed : MOVE.sprintSpeed) / 4;
    const feet = p.view().grounded ? p.pos.y : phys.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.1).y; const stands = dl > 0.1 && slow && !sent.pressed.dodge && !NOT_WALKING.has(anim) && sim.time - hitAt > 0.4;
    press = stands && [-1, 1].some((s) => free(p.pos.x + r.x * s, p.pos.z + r.z * s, feet)) ? press + FIXED_DT : 0;
    if (press > pressed.secs) pressed = { secs: press, at: [p.pos.x, p.pos.y, p.pos.z].map(r2), against: against(dir) };
  }
  const answered = him.warnings.filter((q) => q.askedAt !== null), offOf = (q: { id: number; kind: string; shownAt: number }) => !!tells.filter((k) => k.id === q.id && k.kind === q.kind && k.t <= q.shownAt + 1e-6).pop()?.off;
  return { row: { seed, secs: r2(n * FIXED_DT), arrived: i >= pts.length, died, lost, noticed: noticed.size, most, mostGroups, coming, two, twoLongest: r2(twoLongest * FIXED_DT), stall: r2(stall), asides, rolls, warnings: him.warnings.length, answered: answered.length, answeredOff: answered.filter(offOf).length, pressed: { ...pressed, secs: r2(pressed.secs) }, marked: pressed.secs > 1 }, hits };
}

it.skipIf(env.AUTUMN !== '1')('the far bank\'s lines, walked by the ordinary player who dodges', () => {
  const L = buildJourney(1), ends: boolean[] = [];
  console.log(`[autumn] base ${BASE}, dodges, ${HEARTS} hearts, ${N} walks a line, fork on, ${VERSION}`);
  for (const l of LINES) {
    unknown.clear(); const ws = Array.from({ length: N }, (_, k) => walk(L, l.pts, k + 1)), rs = ws.map((w) => w.row), hits = ws.flatMap((w) => w.hits);
    for (const w of ws) {
      console.log(`[autumn walk] ${JSON.stringify({ line: l.name, ...w.row })}`);
      for (const h of w.hits) console.log(`[autumn hit] ${JSON.stringify({ line: l.name, seed: w.row.seed, ...h, ...(h.before === 'NONE' ? { note: 'UNANNOUNCED' } : {}) })}`);
      ends.push(w.row.arrived || w.row.died || w.row.secs >= LIMIT - 0.01);
    }
    const max = (f: (r: (typeof rs)[number]) => number) => Math.max(...rs.map(f)), count = (f: (r: (typeof rs)[number]) => boolean) => rs.filter(f).length, of = (f: (h: (typeof hits)[number]) => boolean) => hits.filter(f).length;
    console.log(`[autumn] ${l.name}: ${med(rs.map((r) => r.secs))} s (longest ${max((r) => r.secs)}), hearts lost ${med(rs.map((r) => r.lost))} (worst ${max((r) => r.lost)}), deaths ${count((r) => r.died)} of ${N}, not arrived ${count((r) => !r.arrived && !r.died)}; most on him ${max((r) => r.most)}, most coming at once ${max((r) => r.coming)}; two groups striking at once in ${count((r) => r.two > 0)} walks (longest ${max((r) => r.twoLongest)} s); hits ${hits.length}: unannounced ${of((h) => h.before === 'NONE')}, again on a warning that had already landed ${of((h) => h.again)}, from outside the picture ${of((h) => h.off === true)}, on the deck ${of((h) => h.deck)} (by 2112: ${of((h) => h.deck && h.id === 2112)}); held up over 5 s in ${count((r) => r.stall > 5)} walks; MARKED as pressed over 1 s: ${count((r) => r.marked)} (longest ${max((r) => r.pressed.secs)} s)${rs.filter((r) => r.marked).map((r) => ` [walk ${r.seed}: ${r.pressed.secs} s at ${r.pressed.at.join(', ')} against ${r.pressed.against}]`).join('')}; unknown: ${[...unknown].join(', ') || 'none'}`);
  }
  expect(ends.every(Boolean), 'every walk has an end').toBe(true);
}, 7_200_000);
