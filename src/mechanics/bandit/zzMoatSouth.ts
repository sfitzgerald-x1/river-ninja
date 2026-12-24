// @ts-nocheck
// PROOF ONLY, never merged: what the moat round the Bandit King's fort (src/world/banditMoat.ts, switched off) does to him and his men.
//   [moat] check  the switch really changes the bench's level
//   [moat] round  a player carried round the fort through the water, then standing still at six places
//   [moat] cost   the ground planner's calls in five of those runs
//   [moat] fight  the bots' fights, the moat off and on
// Every place printed is in WORLD coordinates (the bench's own are shifted by FORT_BENCH_SHIFT).
import { createShuriken } from '../combat';
import { throwShuriken } from '../shared/enemy';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, Rng } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { BANDIT_MOAT, BANDIT_MOAT_ON } from '../../world/banditMoat';
import { BANDIT_KING, COMBAT, MOVE } from '../shared/tuning';
import { BANDIT_AI } from './bandit';
import { BENCH_IDLE_DETOUR_LIMIT, BENCH_IDLE_LIMIT, BENCH_PIN_LIMIT, fight } from './bots';
import { GateController } from '../../core/gates';
import { buildJourney } from '../../world/ascent/journey';
import { GroundPlanner, isPartial, PENDING } from './groundPath';
import { KING_AI } from './king';
import { checkBodies, setupReal } from './kingkit';

/** the journey's own ground: nothing is shifted */
const D = { x: 0, y: 0, z: 0 };
const KING_FOOTING = { on: true, caught: [] };
/** the court's middle, where he starts for each of the six places */
const COURT = { x: 0, z: -140 };
const LONG = 14_400_000;
const DECENT = 120, SKILLED = 40, ROUNDS = 10, COSTED = 5;
/** m/s, as the brief gives them (his own, MOVE's, are printed beside them) */
const DRY_SPEED = 9, WET_SPEED = 6;
const CHASE_S = 1, STAND_S = 0.1, COURT_S = 2, WARM_MAX_S = 15;
/** m under the surface from which a body counts as standing in water */
const WET = 0.05;
const BODY = BODY_SIZE.player;

const side = (on) => (on ? 'on ' : 'off');
const f1 = (n) => n.toFixed(1), f2 = (n) => n.toFixed(2);
const W = (p) => `(${f1(p.x - D.x)}, ${f2(p.y - D.y)}, ${f1(p.z - D.z)})`;
const WXZ = (p) => `(${f1(p.x - D.x)}, ${f1(p.z - D.z)})`;
const say = (row, text) => console.log(`[moat] ${row}: ${text}`);
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
const sum = (a) => a.reduce((s, v) => s + v, 0);
const mean = (a) => (a.length ? sum(a) / a.length : NaN);
/** an error's first line, checkBodies' place in it moved to the world */
const err = (e) =>
  String(e?.message ?? e).split('\n')[0].replace(/at (-?\d+\.\d+), (-?\d+\.\d+), (-?\d+\.\d+)/, (_, x, y, z) => `at ${W({ x: +x, y: +y, z: +z })}`) +
  (e instanceof TypeError || e instanceof ReferenceError ? ` | ${String(e.stack).split('\n').slice(1, 4).map((l) => l.trim()).join(' < ')}` : '');
/** lets the worker answer vitest and send its lines between two long pieces of work */
const breathe = () => new Promise((r) => setTimeout(r, 0));

const built = {};
function benchLevel(on) {
  if (!built[on]) {
    const was = BANDIT_MOAT_ON.on;
    BANDIT_MOAT_ON.on = on;
    try {
      const lv = buildJourney(1), king = lv.spawns.enemies.find((e) => e.boss === 'banditKing');
      // (his own group and his fort's archers, as in his fights)
      lv.spawns.enemies = lv.spawns.enemies.filter((e) => e.groupId === king.groupId || (e.fortId === king.fortId && e.class === 'archer'));
      built[on] = lv;
    } finally {
      BANDIT_MOAT_ON.on = was;
    }
  }
  return structuredClone(built[on]);
}
/** how far (m) a body with its feet at `p` stands under the surface (0: dry) */
const under = (ph, p) => {
  const q = ph.waterAt(p.x, p.z);
  return q ? Math.max(0, q.surfaceY - p.y) : 0;
};

// ------------------------------------------------------------------------------------------------ the two levels
let both = null;
/** the bench's level without and with the moat, and what differs in the ground; throws when nothing does */
function levels() {
  if (!both) {
    const off = benchLevel(false), on = benchLevel(true);
    const a = off.terrain, b = on.terrain;
    const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    let n = 0;
    for (let i = 0; i < a.heights.length; i++) {
      if (a.heights[i] === b.heights[i]) continue;
      n++;
      const x = a.originX + (i % a.cols) * a.cellSize - D.x, z = a.originZ + Math.floor(i / a.cols) * a.cellSize - D.z;
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.z0 = Math.min(box.z0, z);
      box.z1 = Math.max(box.z1, z);
    }
    both = { off, on, n, box, phOff: new PhysicsWorld(off), phOn: new PhysicsWorld(on) };
  }
  return both;
}
const needMoat = () => {
  const L = levels();
  if (!L.n) throw new Error('the switch changes no point of the bench level: nothing to measure');
  return L;
};

// ------------------------------------------------------------------------------------------------ his line round the fort
/** World [x, z], clockwise seen with x to the right and z up: north side eastward (x up), the river southward, south side westward, west side
 *  northward. North: the bed row z -116 and the strip's middle; beside the fronts (z up to -114.8) he goes up the causeway's side, over it at
 *  z -113.5 and down again. East: the river, between the toll bridge's pillars (x 20.3 and 24.7). South and west: the strips' middles. */
const LINE = [
  [-27.4, -116], [-25.5, -115.1], [-23, -115.1], [-20.2, -115.8], [-17.8, -115.8], [-15, -115.1], [-12, -115.2], [-10.3, -115.6],
  [-9.3, -114], [-7.5, -113.6], [-6, -113.5], [2, -113.5], [3.5, -113.6], [5.3, -114],
  [6.3, -115.6], [8, -115.2], [9.6, -114.5], [13, -114.5], [16, -114.6],
  [19, -115.5], [21, -118], [21.1, -122], [21.1, -138], [22.3, -143], [22.3, -147], [21.6, -150], [21, -153], [20.4, -156], [21, -158.7], [22.2, -161], [21.5, -163.3], [19, -164],
  [16.4, -164.9], [8, -165], [-8, -165], [-23, -165], [-26.5, -164.8], [-28.1, -163], [-28.2, -140], [-28.2, -118],
];
/** where the line leaves the water on purpose */
const onCauseway = (p) => {
  const x = p.x - D.x, z = p.z - D.z;
  return z > -118 && x > BANDIT_MOAT.north.causeway[0] - 5 && x < BANDIT_MOAT.north.causeway[1] + 5;
};
/** his feet on the ground at x/z: the highest of terrain and low steps under his footprint, never a bridge's deck over him */
function feetAt(ph, x, z) {
  const t = ph.terrainHeight(x, z);
  let y = t;
  for (const [i, j] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    y = Math.max(y, ph.terrainHeight(x + i * BODY.radius * 0.9, z + j * BODY.radius * 0.9));
    const g = ph.groundHeight(x + i * BODY.radius * 0.98, z + j * BODY.radius * 0.98, t + MOVE.stepHeight);
    if (g.solid) y = Math.max(y, g.y);
  }
  return y + 0.001;
}
const groundAt = (ph, x, z) => ({ x, y: feetAt(ph, x, z), z });
/** as the real player stands there: on the ground, or afloat where it is too deep to wade */
const standAt = (ph, x, z) => {
  const p = groundAt(ph, x, z), q = ph.waterAt(x, z);
  if (q && q.surfaceY - p.y > MOVE.shallowDepth) p.y = q.surfaceY - MOVE.swimFloat;
  return p;
};
const freeAt = (ph, p) => ph.isFree(bodyBox({ pos: { x: p.x, y: p.y + 0.02, z: p.z }, radius: BODY.radius, height: BODY.height }));

/** a closed line through bench points {x, z} */
function closed(pts) {
  const cum = [0];
  for (let i = 0; i < pts.length; i++) cum.push(cum[i] + distXZ(pts[i], pts[(i + 1) % pts.length]));
  const length = cum[pts.length];
  const at = (s0) => {
    const s = ((s0 % length) + length) % length;
    let lo = 0, hi = pts.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (cum[m] <= s) lo = m;
      else hi = m - 1;
    }
    const a = pts[lo], b = pts[(lo + 1) % pts.length], l = cum[lo + 1] - cum[lo] || 1, t = (s - cum[lo]) / l;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ux: (b.x - a.x) / l, uz: (b.z - a.z) / l };
  };
  const every = (d) => Array.from({ length: Math.ceil(length / d) }, (_, k) => at((k * length) / Math.ceil(length / d)));
  return { pts, length, at, every };
}
/** runs of neighbouring points that have a fault, "from … to …" */
function stretches(pts, bad) {
  const out = [];
  let from = null, last = null, n = 0;
  const end = () => {
    if (from) out.push(n === 1 ? WXZ(from) : `${WXZ(from)} to ${WXZ(last)}`);
    from = null;
    n = 0;
  };
  for (const p of pts) {
    if (bad(p)) {
      from ??= p;
      last = p;
      n++;
    } else end();
  }
  end();
  return out.length ? out.join(', ') : 'none';
}

let route = null;
/** the line (the same one for both sides) and the six places; printed the first time */
function track() {
  if (route) return route;
  const { phOff, phOn } = levels();
  const free = (x, z) => freeAt(phOff, groundAt(phOff, x, z)) && freeAt(phOn, groundAt(phOn, x, z));
  const base = closed(LINE.map(([x, z]) => ({ x: x + D.x, z: z + D.z })));
  // a place where something stands: the line steps aside there, as little as it can, near the last step aside
  const moved = [];
  let was = 0;
  const pts = base.every(0.5).map((p) => {
    if (free(p.x, p.z)) {
      was = 0;
      return { x: p.x, z: p.z };
    }
    const tries = Array.from({ length: 32 }, (_, k) => (k % 2 ? -1 : 1) * 0.25 * (1 + (k >> 1))).sort((a, b) => Math.abs(a - was) + Math.abs(a) / 2 - Math.abs(b - was) - Math.abs(b) / 2);
    for (const o of tries) {
      const x = p.x + p.uz * o, z = p.z - p.ux * o;
      if (!free(x, z)) continue;
      was = o;
      moved.push(`${WXZ(p)} by ${f2(o)}`);
      return { x, z };
    }
    moved.push(`${WXZ(p)}: no free place within 4 m`);
    return { x: p.x, z: p.z };
  });
  const line = closed(pts);
  const half = line.every(0.5);
  say('round', `THE LINE, world [x, z]: ${LINE.map(([x, z]) => `[${x}, ${z}]`).join(' ')} and back to the first; ${f1(line.length)} m; the brief's speeds ${DRY_SPEED} m/s dry, ${WET_SPEED} m/s in water (MOVE: run ${MOVE.runSpeed}, sprint ${MOVE.sprintSpeed}, in water x ${MOVE.waterSpeedMul})`);
  say('round', `THE LINE, stepped aside at ${moved.length} of ${pts.length} half metres${moved.length ? `: ${moved.join(', ')}` : ''}`);
  for (const [on, ph] of [[false, phOff], [true, phOn]]) {
    const deep = half.map((p) => ({ p, d: under(ph, groundAt(ph, p.x, p.z)) }));
    const most = deep.reduce((a, b) => (b.d > a.d ? b : a));
    say(
      'round',
      `THE LINE, moat ${side(on)}: not free at ${stretches(half, (p) => !freeAt(ph, groundAt(ph, p.x, p.z)))} | in water ${deep.filter((q) => q.d > WET).length} of ${half.length} half metres, deepest ${f2(most.d)} m at ${WXZ(most.p)}, deeper than he wades (${BANDIT_KING.pursuit.wadeDepth} m) at ${deep.filter((q) => q.d > BANDIT_KING.pursuit.wadeDepth).length}` +
        (on ? ` | dry away from the causeway at ${stretches(half, (p) => !onCauseway(p) && under(ph, groundAt(ph, p.x, p.z)) <= WET)}` : ''),
    );
  }
  // the pool under the river's small fall: its deepest place with room for him
  let pool = null;
  for (let x = 9; x <= 22; x += 0.5)
    for (let z = -112; z <= -104; z += 0.5) {
      const g = groundAt(phOn, x + D.x, z + D.z), d = under(phOn, g);
      if (d > (pool?.d ?? WET) && free(g.x, g.z) && freeAt(phOn, standAt(phOn, g.x, g.z))) pool = { d, x, z };
    }
  const places = [
    ['south -163', -8, -163],
    ['south -164', -8, -164],

  ].map(([name, x, z]) => ({ name, x: x + D.x, z: z + D.z }));
  if (!pool) say('round', 'NO WET, FREE PLACE FOUND IN THE POOL (x 9 to 22, z -112 to -104): it is left out');
  for (const q of places)
    say('round', `PLACE ${q.name}: ` + [[false, phOff], [true, phOn]].map(([on, ph]) => `moat ${side(on)} feet ${W(standAt(ph, q.x, q.z))}, water over the ground ${f2(under(ph, groundAt(ph, q.x, q.z)))} m, ${freeAt(ph, standAt(ph, q.x, q.z)) ? 'free' : 'NOT FREE'}`).join('; '));
  return (route = { line, places });
}

// ------------------------------------------------------------------------------------------------ what the planner costs
let sink = 0;
/** ms a fixed piece of work takes now */
function work() {
  const t0 = performance.now();
  let s = 0;
  for (let i = 1; i <= 300_000; i++) s += Math.sqrt(i) / (i + 1);
  sink += s;
  return performance.now() - t0;
}
/** wraps the planner's two calls until `off()` */
function meterPlanner(clock) {
  const P = GroundPlanner.prototype;
  const kept = { path: P.path, warm: P.warm };
  const rows = {};
  for (const name of ['path', 'warm']) {
    const row = (rows[name] = { ms: [], cells: 0, pending: 0, none: 0, partial: 0, king: 0, top: [] });
    const real = kept[name];
    P[name] = function (...args) {
      const had = this.stats().sampled;
      const t0 = performance.now();
      const r = real.apply(this, args);
      const ms = performance.now() - t0;
      const cells = this.stats().sampled - had;
      const his = this.radius > 0.6; // (the King's body 0.8 m, a man's 0.35 m)
      row.ms.push(ms);
      row.cells += cells;
      if (his) row.king++;
      if (name === 'path') {
        if (r === PENDING) row.pending++;
        else if (r === null) row.none++;
        else if (isPartial(r)) row.partial++;
      }
      if (row.top.length < 5 || ms > row.top[4].ms) {
        row.top.push({ ms, cells, t: clock(), his, work: work() });
        row.top.sort((a, b) => b.ms - a.ms);
        row.top.length = Math.min(5, row.top.length);
      }
      return r;
    };
  }
  return { rows, off: () => Object.assign(P, kept) };
}
const costLine = (r) => {
  const s = [...r.ms].sort((a, b) => a - b);
  if (!s.length) return 'no calls';
  return `${s.length} calls (his ${r.king}, his men's ${s.length - r.king}), sum ${f1(sum(s))} ms, median ${med(s).toFixed(4)}, 99th percentile ${s[Math.min(s.length - 1, Math.floor(s.length * 0.99))].toFixed(3)}, new cells ${r.cells}, pending ${r.pending}, none ${r.none}, partial ${r.partial}; longest ${r.top.map((q) => `${q.ms.toFixed(2)} ms at ${f1(q.t)} s (${q.his ? 'his' : "a man's"}, ${q.cells} new cells; the fixed work right after ${q.work.toFixed(2)} ms)`).join(', ')}`;
};

// ------------------------------------------------------------------------------------------------ the run round the fort
/** the longest time a body made less than 0.5 m while it wanted to move and was more than 4 m from the player */
class Stuck {
  from = null;
  since = 0;
  idle = 0;
  best = { s: 0 };
  update(a, p, t, doing) {
    const wish = a.wish ?? { x: 0, z: 0 };
    const wants = Math.hypot(wish.x, wish.z) > 0.05 || Math.hypot(a.vel.x, a.vel.z) > 0.05;
    this.idle = wants ? 0 : this.idle + FIXED_DT;
    // (a wish of nothing for a moment, between two routes, does not end it)
    if (!a.alive() || distXZ(a.pos, p.pos) <= 4 || this.idle > 0.25) {
      this.from = null;
      return;
    }
    if (!this.from || distXZ(this.from, a.pos) >= 0.5) {
      this.from = { ...a.pos };
      this.since = t;
      return;
    }
    const s = t - this.since;
    if (s > this.best.s) this.best = { s, id: a.id, at: { ...a.pos }, player: { ...p.pos }, t, doing };
  }
}
const stuckText = (b) => (b.s > 0 ? `${f1(b.s)} s until ${f1(b.t)} s at ${W(b.at)}, the player at ${W(b.player)}, ${b.doing}` : '0 s');
const manDoes = (m) => {
  const d = m.debug();
  return `${d.awareness}/${d.action}${d.holding ? '/holding' : ''}`;
};

async function roundRun(seed, on, rule, all) {
  KING_FOOTING.caught.length = 0;
  const cfg = `${on ? 'on ' : 'off'}/${rule ? 'NEW' : 'old'}`, tag = `seed ${seed} moat ${cfg}`;
  const { line, places } = track();
  const lv = benchLevel(on);
  const w = setupReal(lv.spawns.enemies, { ...lv.spawns.player }, lv, 0, { henchmen: true, check: false });
  const ph = w.sim.physics, p = w.player, king = w.king();
  if (!king) throw new Error('no King in the bench level');
  const rng = new Rng(0x30a7 + seed * 977);

  // THE CARRIED PLAYER: the real one, put on his place before and after his own update, so that whoever acts after him sees him exactly there
  const put = { pos: { ...lv.spawns.player }, vx: 0, vz: 0, yaw: 0 };
  const real = p.update.bind(p);
  const pin = () => {
    Object.assign(p.pos, put.pos);
    Object.assign(p.vel, { x: put.vx, y: 0, z: put.vz });
  };
  p.update = (ctx) => {
    p.health.hp = p.health.max;
    pin();
    real(ctx);
    pin();
  };
  const stand = (x, z) => Object.assign(put, { pos: standAt(ph, x, z), vx: 0, vz: 0 });

  // what is counted, afresh for each part
  const fresh = () => ({ hits: 0, hearts: 0, king: 0, men: 0, others: 0, throws: 0 });
  let count = fresh();
  const men = new Set();
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== p.id) return;
    count.hits++;
    count.hearts += e.damage;
    if (e.attackerId === king.id) count.king++;
    else if (men.has(e.attackerId)) count.men++;
    else count.others++;
  });
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId === king.id && e.kind === 'throw') count.throws++;
  });
  // an attack of theirs that can reach him where he stands: a throw, or a blow begun near enough
  let answer = -Infinity, his1 = null, asked = false; // (his1: when the KING's first one began since the player was put on his place)
  w.sim.events.on('enemyTelegraph', (e) => {
    const a = e.enemyId === king.id ? king : king.henchmenList().find((m) => m.id === e.enemyId); if (!a) return;
    const d = distXZ(a.pos, p.pos), dy = Math.abs(a.pos.y - p.pos.y);
    if (e.kind === 'throw' || (a !== king ? d <= 3.5 && dy <= 1.5 : e.kind === 'slash' ? d <= 5 && dy <= 1.2 : e.kind === 'rush' ? d <= 15 && dy <= 1.5 : d <= KING_AI.leapRangeMax + 1.5)) { answer = w.sim.time; if (a === king && asked) his1 ??= w.sim.time; }
  });
  let hurt = { king: 0, men: 0, last: -Infinity };
  w.sim.events.on('hit', (e) => {
    if (e.attackerId !== p.id || e.kind !== 'shuriken') return;
    if (e.targetId === king.id) hurt.king += e.damage; else if (men.has(e.targetId)) hurt.men += e.damage; else return;
    hurt.last = w.sim.time;
  });
  let inside = null, insideN = 0, steps = 0;
  // HE STANDS IDLE: in his fight, on foot, at any distance from the player, not half a metre and no strike begun, whatever he wishes
  const idle = { at: null, t: 0, worst: 0, when: 0, where: null, part: '' };
  let part = 'warm';
  const lazy = new Map(), lazyWorst = { s: 0, when: 0, id: 0, at: null, part: '' };
  const gates = new GateController(w.sim, { swing: true });
  const step = () => {
    gates.step();
    w.step(scriptedInput([], [], [], put.yaw));
    if (!idle.at || part === 'warm' || !king.bossInfo().engaged || distXZ(king.pos, idle.at) >= 0.5 || !['approach', 'hold'].includes(king.currentState()) || !king.alive()) { idle.at = { ...king.pos }; idle.t = w.sim.time; }
    else if (w.sim.time - idle.t > idle.worst) Object.assign(idle, { worst: w.sim.time - idle.t, when: w.sim.time, where: { ...king.pos }, part });
    for (const m of king.henchmenList()) {
      men.add(m.id);
      const there = { ...p.pos }, at0 = { ...m.pos }, his = { ...king.pos }, doing = king.currentState();
      const q = lazy.get(m.id), d = m.debug(), ends = !m.alive() || d.awareness !== 'alert' || d.action !== 'none' || (part !== 'warm' && distXZ(m.pos, p.pos) <= 4), rests = part === 'warm' || d.holding || king.cannotReach();
      // (only a step, an attack or the player beside him ends his stand; told to hold, or between two places, the count rests)
      if (!q || ends || distXZ(q.at, m.pos) >= 0.5) lazy.set(m.id, { at: { ...m.pos }, s: 0 });
      else if (!rests && (q.s += FIXED_DT) > lazyWorst.s) Object.assign(lazyWorst, { s: q.s, when: w.sim.time, id: m.id, at: { ...m.pos }, part, said: `wish ${f1(Math.hypot(m.wish?.x ?? 0, m.wish?.z ?? 0))} m/s, ${manDoes(m)}, knows the player at ${d.lastKnown ? WXZ(d.lastKnown) : 'nowhere'}, the player ${WXZ(there)} ${f1(distXZ(at0, there))} m off, the King ${doing} at ${WXZ(his)}` });
    }
    if (++steps % 30 === 0)
      try {
        checkBodies(w.sim);
      } catch (e) {
        insideN++;
        inside ??= `${f1(w.sim.time)} s ${err(e)}`;
      }
  };
  const forS = (s, each) => {
    for (let i = 0, n = Math.round(s / FIXED_DT); i < n; i++) each(i);
  };

  // 1. far off, until his grids are warm, as in the game; 2. in his court
  stand(lv.spawns.player.x, lv.spawns.player.z);
  while (w.sim.time < WARM_MAX_S && !king.warmed) step();
  const warm = `${king.warmed ? 'warm' : 'NOT WARM'} after ${f1(w.sim.time)} s`;
  const cx = rng.range(-5, 5), cz = COURT.z + rng.range(-10, -7);
  stand(cx, cz);
  const w0 = w.sim.time; while (!king.warmed && w.sim.time < w0 + WARM_MAX_S) step();
  forS(COURT_S, step);
  const engaged = king.bossInfo().engaged; if (seed === 1) say('fig', `court x ${f1(king.courtyard.min.x)}..${f1(king.courtyard.max.x)}, z ${f1(king.courtyard.min.z)}..${f1(king.courtyard.max.z)}; post ${W(king.post)}`);

  // 3. round the fort: each seed starts elsewhere on the line, odd seeds along it, even seeds against it
  const dir = seed % 2 ? 1 : -1;
  let s = ((seed - 1) / ROUNDS) * line.length, went = 0;
  let far = 0, cannot = 0, apart = 0, wet = 0, kingWet = 0, kingDeep = 0, near = Infinity;
  const his = new Stuck(), theirs = new Map();
  part = 'round the fort';
  count = fresh();
  try {
    forS(CHASE_S, () => {
      const q = line.at(s);
      const speed = under(ph, groundAt(ph, q.x, q.z)) > WET ? WET_SPEED : DRY_SPEED;
      s += dir * speed * FIXED_DT;
      went += speed * FIXED_DT;
      const n = line.at(s);
      Object.assign(put, { pos: groundAt(ph, n.x, n.z), vx: n.ux * dir * speed, vz: n.uz * dir * speed, yaw: Math.atan2(n.ux * dir, n.uz * dir) });
      step();
      const d = distXZ(king.pos, p.pos), t = w.sim.time;
      near = Math.min(near, d);
      if (d > 20) far += FIXED_DT;
      if (king.cannotReach()) cannot += FIXED_DT;
      if (!king.bossInfo().engaged) apart += FIXED_DT;
      if (under(ph, p.pos) > WET) wet += FIXED_DT;
      const deep = under(ph, king.pos);
      if (deep > WET) kingWet += FIXED_DT;
      kingDeep = Math.max(kingDeep, deep);
      his.update(king, p, t, king.currentState());
      for (const m of king.henchmenList()) {
        if (!theirs.has(m.id)) theirs.set(m.id, new Stuck());
        theirs.get(m.id).update(m, p, t, manDoes(m));
      }
    });
    say('round', `${tag}: HIS LONGEST STAND: ${stuckText(his.best)} | caught on a detour over 4 s: ${KING_FOOTING.caught.join(', ') || 'never'}`);
    const worst = [...theirs.values()].map((q) => q.best).reduce((a, b) => (b.s > a.s ? b : a), { s: 0 });
    all.push({ cfg, seed, chase: true, hits: count.hits, far, cannot, king: his.best.s, man: worst.s });
    say(
      'round',
      `${tag}: ${CHASE_S} s, ${f1(went)} m ${dir > 0 ? 'along the line' : 'against the line'} | hits ${count.hits} (King ${count.king}, his men ${count.men}, others ${count.others}), hearts ${count.hearts}, his throws ${count.throws} | King over 20 m away ${f1(far)} s, unreachable ${f1(cannot)} s, nearest ${f1(near)} m | in water: player ${f1(wet)} s, King ${f1(kingWet)} s, at most ${f2(kingDeep)} m | STUCK King ${stuckText(his.best)} | STUCK man ${worst.id ?? '-'} ${stuckText(worst)} | ${warm}${engaged ? '' : ', NOT ENGAGED in his court'}${apart ? `, not engaged for ${f1(apart)} s` : ''}${inside ? ` | bodies inside something in ${insideN} looks, first ${inside}` : ''}`,
    );
  } catch (e) {
    say('round', `${tag}: ERROR at ${f1(w.sim.time)} s, the King at ${W(king.pos)}, the player at ${W(p.pos)}: ${err(e)}`);
  }
  await breathe();

  // 4. the six places
  for (const place of places) {
    try {
      part = `standing ${place.name}`;
      // every place from the same start, whatever came before: he fights in his court, and as soon as he is on foot he is put in its middle
      part = 'warm'; stand(cx, cz); for (let i = 0; i < 480 && (i < 60 || !['approach', 'hold'].includes(king.currentState())); i++) step();
      { const o = [-0.4, 0, 0.4], c = groundAt(ph, 18 + o[Math.floor((seed - 1) / 3)] + D.x, -116.3 + o[(seed - 1) % 3] + D.z); Object.assign(king.pos, c); } Object.assign(king.vel, { x: 0, y: 0, z: 0 }); part = `standing ${place.name}`;
      if (!(king.health?.max > 0)) throw new Error('his health is not where the bench looks for it'); king.health.hp = king.health.max; // (or the shurikens of six places kill him in the last)
      count = fresh();
      stand(place.x, place.z); his1 = null; asked = true;
      const t0 = w.sim.time, from = distXZ(king.pos, put.pos), kingFrom = W(king.pos);
      let tKing = null, tMan = null, no = 0, still = 0;
      const states = {};
      forS(STAND_S, () => {
        step();
        const t = w.sim.time - t0, st = king.currentState();
        states[st] = (states[st] ?? 0) + FIXED_DT;
        if (king.cannotReach()) no += FIXED_DT;
        if ((st === 'approach' || st === 'hold') && Math.hypot(king.vel.x, king.vel.z) < 0.3) still += FIXED_DT;
        if (tKing === null && distXZ(king.pos, p.pos) <= KING_AI.flurryStart && Math.abs(king.pos.y - p.pos.y) <= KING_AI.perchDy) tKing = t;
        if (tMan === null && king.henchmenList().some((m) => m.alive() && distXZ(m.pos, p.pos) <= BANDIT_AI.swingStart + 0.05 && Math.abs(m.pos.y - p.pos.y) <= BANDIT_AI.swingDy)) tMan = t;
      });
      asked = false; const row = { cfg, seed, alive: king.alive(), tFirst: his1 === null ? null : his1 - t0, tKing20: tKing, place: place.name, tKing, tMan, hits: count.hits, no, kingLost: 0, menLost: 0, thrown: 0, free: 0, no60: 0, hits60: 0 }; all.push(row);
      const did = Object.entries(states).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${f1(v)}`).join(', ');
      say(
        'round',
        `${tag}, standing ${place.name} ${W(p.pos)}: King ${tKing === null ? 'NEVER there' : `there after ${f1(tKing)} s`} (from ${kingFrom}, ${f1(from)} m), his men ${tMan === null ? 'NEVER there' : `there after ${f1(tMan)} s`} | hits ${count.hits} (King ${count.king}, his men ${count.men}, others ${count.others}) | he: ${did} s, stood waiting ${f1(still)} s, throws ${count.throws}, unreachable ${f1(no)} s, ends at ${W(king.pos)}, ${f1(distXZ(king.pos, p.pos))} m off, ${f2(under(ph, king.pos))} m under water | men end: ${king.henchmenList().filter((m) => m.alive()).map((m) => `${m.id} ${W(m.pos)} ${f1(distXZ(m.pos, p.pos))} m off, ${manDoes(m)}`).join('; ') || 'none alive'}`,
      );
      // …and a minute more, a star every 3.2 s at the nearest of them he can see: how long do his stars cost them health while nothing that can reach him begins?
      hurt = { king: 0, men: 0, last: -Infinity }; answer = w.sim.time; count = fresh(); let since = null;
      forS(67, (i) => {
        if (i % 192 === 0) {
          const from = { x: p.pos.x, y: p.pos.y + 1.3, z: p.pos.z }, foes = [king, ...king.henchmenList()].filter((a) => a.alive()).flatMap((a) => { const h = (a === king ? [1.1, 1.7, 2.3] : [1.1, 1.5]).find((v) => ph.lineOfSight(from, { x: a.pos.x, y: a.pos.y + v, z: a.pos.z })); return h === undefined ? [] : [{ a, at: { x: a.pos.x, y: a.pos.y + h, z: a.pos.z } }]; }) /* whatever of him is in sight */
            .filter((q) => ph.lineOfSight(from, q.at)).sort((u, v) => distXZ(u.a.pos, p.pos) - distXZ(v.a.pos, p.pos))[0];
          if (foes && distXZ(foes.a.pos, p.pos) < 35) {
            const d = { x: foes.at.x - from.x, y: foes.at.y - from.y, z: foes.at.z - from.z }, l = Math.hypot(d.x, d.y, d.z), v = COMBAT.shurikenSpeed / l; row.thrown++; put.yaw = Math.atan2(d.x, d.z);
            throwShuriken(w.ctx(), createShuriken, { ownerId: p.id, faction: 'player', pos: { x: from.x + (d.x / l) * 0.6, y: from.y + (d.y / l) * 0.6, z: from.z + (d.z / l) * 0.6 }, vel: { x: d.x * v, y: d.y * v, z: d.z * v }, damage: COMBAT.shurikenDamage, hitKind: 'shuriken', gravity: 0 });
          }
        }
        const before = hurt.last, was = answer; step(); const t = w.sim.time;
        if (row.tKing20 === null && distXZ(king.pos, p.pos) <= KING_AI.flurryStart && Math.abs(king.pos.y - p.pos.y) <= KING_AI.perchDy) row.tKing20 = t - t0;
        if (king.cannotReach()) row.no60 += FIXED_DT;
        if (answer !== was) since = null; else if (hurt.last !== before && since === null) since = t;
        if (since !== null) row.free = Math.max(row.free, t - since);
      });
      Object.assign(row, { alive: king.alive(), kingLost: hurt.king, menLost: hurt.men, hits60: count.hits });
      say('minute', `${tag}, ${place.name}: ${row.thrown} stars, King lost ${row.kingLost}, his men ${row.menLost}, hits on the player ${row.hits60}; longest FREE LINE ${f1(row.free)} s${row.free >= 10 ? ' OVER 10 S' : ''}; unreachable ${f1(row.no60)} s; the King ends at ${W(king.pos)}, ${f1(distXZ(king.pos, p.pos))} m off, engaged ${king.bossInfo().engaged}`);
    } catch (e) {
      say('round', `${tag}, standing ${place.name}: ERROR at ${f1(w.sim.time)} s, the King at ${W(king.pos)}: ${err(e)}`);
    }
    await breathe();
  }
  all.push({ cfg, seed, idle: idle.worst, lazy: lazyWorst.s });
  say('IDLE', `${tag}: a man's longest idle stand ${f1(lazyWorst.s)} s, until ${f1(lazyWorst.when)} s, ${lazyWorst.part}${lazyWorst.at ? `, man ${lazyWorst.id} at ${W(lazyWorst.at)}, ${lazyWorst.said}` : ''}`);
  say('IDLE', `${tag}: the King's longest idle stand ${f1(idle.worst)} s, until ${f1(idle.when)} s, ${idle.part}${idle.where ? ` at ${W(idle.where)}` : ''}`);
}

// ------------------------------------------------------------------------------------------------ the fights
/** one fight; `other`: the steps of the same fight on the other side, to find the first that differs */
/* (his fights are not played here)
function oneFight(kind, seed, on, other) {
  const steps = [];
  const q = { kingWet: 0, playerWet: 0, kingDeep: 0, playerDeep: 0 };
  let last = null, king = null, differs = null;
  const was = BANDIT_MOAT_ON.on;
  BANDIT_MOAT_ON.on = on;
  try {
    const r = fight(kind, seed, {
      camp: 'fort',
      maxTime: 180,
      audit: false, // (the bench's own limits are printed below: a breach must not cost the line)
      onStep: (w) => {
        last = w;
        king ??= w.king() ?? null;
        const ph = w.sim.physics;
        const mine = under(ph, w.player.pos);
        if (mine > WET) q.playerWet += FIXED_DT;
        q.playerDeep = Math.max(q.playerDeep, mine);
        if (king?.alive()) {
          const d = under(ph, king.pos);
          if (d > WET) q.kingWet += FIXED_DT;
          q.kingDeep = Math.max(q.kingDeep, d);
        }
        const now = new Float64Array(w.sim.actors.length * 4);
        w.sim.actors.forEach((a, i) => now.set([a.id, a.pos.x, a.pos.y, a.pos.z], i * 4));
        if (other && !differs) {
          const then = other[steps.length];
          if (!then) differs = `${f2(w.sim.time)} s (the other fight had ended)`;
          else if (then.length !== now.length) differs = `${f2(w.sim.time)} s (${now.length / 4} bodies, not ${then.length / 4})`;
          else {
            const i = now.findIndex((v, k) => v !== then[k]);
            if (i >= 0) {
              const a = w.sim.actors[i >> 2];
              differs = `${f2(w.sim.time)} s (${a === w.player ? 'the player' : a === king ? 'the King' : `body ${a.id}`} at ${W(a.pos)})`;
            }
          }
        }
        steps.push(now);
      },
    });
    if (other && !differs && other.length !== steps.length) differs = `its end, ${f2(last?.sim.time ?? 0)} s (the other fight went on)`;
    const A = r.audit;
    const flags = [
      A.kingIdleLongest > BENCH_IDLE_LIMIT ? `King idle ${f1(A.kingIdleLongest)} s` : '',
      A.kingIdleDetour > BENCH_IDLE_DETOUR_LIMIT ? `King idle ${f1(A.kingIdleDetour)} s through a detour` : '',
      A.backInLongest > BENCH_PIN_LIMIT ? `bot held outside the court ${f1(A.backInLongest)} s` : '',
      A.freestAsked >= 20 && !A.freestRoom ? 'no escape search found room' : '',
    ].filter(Boolean);
    return { ...q, steps, differs, r, left: last ? last.player.hp() : NaN, flags };
  } catch (e) {
    return { ...q, steps, differs, error: `${err(e)}${last ? `, at ${f1(last.sim.time)} s, the player at ${W(last.player.pos)}${king ? `, the King at ${W(king.pos)}` : ''}` : ''}` };
  } finally {
    BANDIT_MOAT_ON.on = was;
  }
}

*/
export async function stand(configs, rounds = ROUNDS) {
  needMoat(); const all = [];
  for (let seed = 1; seed <= rounds; seed++) for (const [on, rule] of configs) {
    KING_FOOTING.on = rule;
    try { await roundRun(seed, on, rule, all); } catch (e) { say('round', `seed ${seed} moat ${side(on)} rule ${rule}: ERROR ${err(e)}`); } finally { KING_FOOTING.on = true; }
    await breathe();
  }
  for (const [on, rule] of configs) {
    const cfg = `${on ? 'on ' : 'off'}/${rule ? 'NEW' : 'old'}`, c = all.filter((q) => q.cfg === cfg && q.chase);
    say('SUM', `${cfg} round the fort: ${c.length} runs, hits median ${med(c.map((q) => q.hits))}, unreachable median ${f1(med(c.map((q) => q.cannot)))} s, STUCK King median ${f1(med(c.map((q) => q.king)))} s, worst ${f1(Math.max(...c.map((q) => q.king)))} s; a man worst ${f1(Math.max(...c.map((q) => q.man)))} s`);
    { const z = all.filter((q) => q.cfg === cfg && q.idle !== undefined).map((q) => q.idle); say('SUM', `${cfg} IDLE: the King's longest idle stand per run: ${z.map(f1).join(' ')} s; worst ${f1(Math.max(...z))} s, over 10 s in ${z.filter((v) => v > 10).length} of ${z.length} runs`); }
    for (const name of track().places.map((q) => q.name)) {
      const s = all.filter((q) => q.cfg === cfg && q.place === name), k = s.filter((q) => q.tKing !== null), m = s.filter((q) => q.tMan !== null);
      say('SUM', `${cfg} ${name}: King there ${k.length} of ${s.length} (median ${f1(med(k.map((q) => q.tKing)))} s), his men ${m.length} (${f1(med(m.map((q) => q.tMan)))} s), hits in 15 s ${sum(s.map((q) => q.hits))}, unreachable ${f1(sum(s.map((q) => q.no)))} of ${15 * s.length} s | the minute: King lost ${sum(s.map((q) => q.kingLost))}, men ${sum(s.map((q) => q.menLost))}, of ${sum(s.map((q) => q.thrown))} stars; hits on the player ${sum(s.map((q) => q.hits60))}; FREE LINE worst ${f1(Math.max(0, ...s.map((q) => q.free)))} s, over 10 s in ${s.filter((q) => q.free >= 10).length}; unreachable ${f1(sum(s.map((q) => q.no60)))} of ${60 * s.length} s`);
    }
  }
  // THE BARS (lead 6ad69e6d, captain ba5cfb17), each by itself
  const bad = [], bar = (name, ok, text) => { say('BAR', `${ok ? 'ok  ' : 'RED '} ${name}: ${text}`); if (!ok) bad.push(name); };
  const names = track().places.map((q) => q.name), of = (on, name) => all.filter((q) => q.place === name && q.cfg === `${on ? 'on ' : 'off'}/NEW`), n = (a, f) => a.filter(f).length;
  bar('played', all.filter((q) => q.place).length === configs.length * rounds * names.length && all.every((q) => q.alive !== false), `${all.filter((q) => q.place).length} places, the King dead in ${n(all, (q) => q.alive === false)}`);
  for (const name of names.filter((q) => /west|east of/.test(q))) {
    const a = of(false, name), b = of(true, name), need = (k) => Math.ceil(k * rounds);
    const k = [n(a, (q) => q.tKing !== null), n(b, (q) => q.tKing !== null)], m = [n(a, (q) => q.tMan !== null), n(b, (q) => q.tMan !== null)], no = [sum(a.map((q) => q.no + q.no60)), sum(b.map((q) => q.no + q.no60))];
    if (/causeway/.test(name)) { // (the lead, 45995ca9: beside the causeway he may answer from the breach)
      const t = [n(a, (q) => q.tFirst !== null), n(b, (q) => q.tFirst !== null)];
      bar(`1 ${name}`, t[1] >= need(0.7) && t[1] >= t[0] && m[1] >= m[0], `within 15 s: the King's first attack that can reach the player ${t.join(' -> ')} (>= ${need(0.7)}; median ${[a, b].map((v) => f1(med(v.map((q) => q.tFirst).filter((x) => x !== null)))).join(' -> ')} s), his men there ${m.join(' -> ')}; the King himself beside the player ${k.join(' -> ')}`);
    } else if (name === 'west') { // (the lead, 6ab79cef: the moat makes his way two seconds longer)
      const z20 = n(b, (q) => q.tKing20 !== null && q.tKing20 <= 20); bar('1 west', k[1] >= need(0.7) && z20 === rounds && m[1] >= need(0.9) && m[1] >= m[0], `the King there within 15 s ${k.join(' -> ')} (>= ${need(0.7)}), within 20 s ${z20} of ${rounds}, latest ${f1(Math.max(...b.map((q) => q.tKing20 ?? 99)))} s; his men ${m.join(' -> ')} (>= ${need(0.9)})`);
    } else bar(`1 ${name}`, k[1] >= need(0.7) && k[1] >= k[0] && m[1] >= need(0.9) && m[1] >= m[0], `there within 15 s: King ${k.join(' -> ')} (>= ${need(0.7)}), his men ${m.join(' -> ')} (>= ${need(0.9)})`);
    bar(`3 ${name}`, no[1] <= no[0] + 0.05, `"unreachable" ${no.map(f1).join(' -> ')} s`);
  }
  for (const name of names) {
    const a = of(false, name), b = of(true, name);
    bar(`2 ${name}`, n(b, (q) => q.free >= 10) === 0, `his stars land for nothing for 10 s or more in ${n(a, (q) => q.free >= 10)} -> ${n(b, (q) => q.free >= 10)} of ${rounds}, longest ${f1(Math.max(...a.map((q) => q.free)))} -> ${f1(Math.max(...b.map((q) => q.free)))} s`);
    const h = [n(a, (q) => q.hits + q.hits60 > 0), n(b, (q) => q.hits + q.hits60 > 0)];
    if (/causeway/.test(name)) bar(`hit ${name}`, h[1] === rounds, `the player is hit in ${h.join(' -> ')} of ${rounds}, blows ${[a, b].map((q) => sum(q.map((v) => v.hits + v.hits60))).join(' -> ')}`);
  }
  const z = [false, true].map((on) => all.filter((q) => q.idle !== undefined && q.cfg === `${on ? 'on ' : 'off'}/NEW`).map((q) => q.idle));
const over = z[1].filter((v) => v > 10);
  bar('idle', z[1].length === rounds && Math.max(...z[1]) <= 11 && over.length <= 1, `the King's longest idle stand ${z.map((q) => f1(Math.max(...q))).join(' -> ')} s, over 10 s in ${over.length} of ${rounds} (10.6 s in one of ten accepted by name, the captain, fc4991e8; anything beyond is red)`);
  const y = [false, true].map((on) => all.filter((q) => q.lazy !== undefined && q.cfg === `${on ? 'on ' : 'off'}/NEW`).map((q) => q.lazy));
  bar('men', y[1].length === rounds && Math.max(...y[1]) <= 10, `a man's longest idle stand ${y.map((q) => f1(Math.max(...q))).join(' -> ')} s (at most 10: one of them stood 7 minutes under the bridge)`);
  return bad;
}
