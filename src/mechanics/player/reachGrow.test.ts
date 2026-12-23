// HOW FAR DOES HE REALLY GET? A search that grows with the real player: from START he owns all the ground he can walk to; from places
// all along its edge he tries the moves outward; wherever he comes to rest on new ground, that ground (and all he can walk to from it)
// is his too, and is launched from in the next round — until a round finds nothing new, or the rounds run out. Then: which GOALS does
// he own, and by which chain. First use: the autumn far bank (2026-12-22, for its owner): northwards past the Hollow Ronin?
//   START='x,z'  GOALS='name:x,z;…'  AREA='z0,z1'  FS=seed  ROUNDS  RUNS (tries a launch)  STEP (m between launches)  WALLX='x0,x1'
// Gates and seals shut, no enemies; kit: Berserk and Fire granted, no Phase; NOSPIN=1 leaves out the spin and air swipe.
// CONTROL: he must own ground that no walk from START reaches (else the search shows nothing), unless the first round truly finds none
// on a level with a 4 m block put beside him: that block must be stood on.
// LOOSE='x0,x1,z0,z1': in this box EVERY place that holds him is his too, also a ledge no walk could use (4 ticks on his feet, or 30 ticks within 0.3 m with his feet on it
//   now and then; and then 20 ticks without a key within 0.5 m), and is launched from at its exact
//   spot, LOOSEX (10) times as often. Without it such ledges are never counted: a search without it says nothing about ways over ledges.
// OWN='x,z;…'  footings he is PLACED on and owns from the start (an exact spot, he must stand there)   KIT=berserk (Berserk alone, running in every second try) or none
// TOPS: ground is kept per square metre with ONE height; a footing at another height (a wall's top in a yard, a roof over a floor, a
// crate) and a ledge no walk can use are kept beside it with their exact (x, y, z), and are launched from exactly there. A try in which
// he is moved farther in one tick than any move can take him, or in which the game returns him, counts for nothing.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, dist3, type Vec3 } from '../../core/math';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../combat';
import { climbRun, plan, sayTally, type Tally } from './forestMoves';
import { inp } from './testkit';
import { FIXED_DT } from '../../core/contract';
import { createPlayer, type Player } from './index';
import { at, env, ground, MAP, put, stands, swims, valley } from './valleyKit';
import type { Level } from '../../core/contract';

const num = (s: string) => s.split(',').map(Number), SEED = Number(env.FS ?? 1), START = num(env.START ?? '100,424') as [number, number], AREA = num(env.AREA ?? '250,600') as [number, number];
const GOALS = (env.GOALS ?? 'the terrace:46,478;behind the fort:46,535;the snow road:22,562;the high shelves:131,276').split(';').map((g) => { const [name, q] = g.split(':'), [x, z] = num(q); return { name, x, z }; });
/** PHASE=1: Phase too. HIGHSIDE=E: the high ground is x > the first number of HIGH, not x < it. */
const PH = env.PHASE === '1', EAST_SIDE = env.HIGHSIDE === 'E';
/** HIGH='xmax,ymin,z0,z1': also a goal — any footing beyond x < xmax above ymin between z0 and z1 */
const HIGH = env.HIGH ? num(env.HIGH) : null;
/** BAND='xmax,y0,y1': every rest on a face in this band is counted, however small the footing (a break half-way up a cliff) */
const BAND = env.BAND ? num(env.BAND) : null;
const ROUNDS = Number(env.ROUNDS ?? 6), TRY = Number(env.RUNS ?? 6), STEP = Number(env.STEP ?? 4);
function rigAt(L: Level): { sim: Sim; p: Player; rage: (yaw: number) => boolean } { const k = createCombatKit(); for (const a of (env.KIT === 'none' ? [] : env.KIT === 'berserk' ? ['berserk'] : ['berserk', 'fire', ...(PH ? ['phase'] : [])]) as ('berserk' | 'fire' | 'phase')[]) k.combat.ab.grant(a); const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 0, y: 300, z: 0 }, yaw: 0, combat: k.combat }); (p as unknown as { unstuck: () => boolean }).unstuck = () => false; sim.add(p); return { sim, p, rage: (yaw) => { k.combat.ab.refill(); sim.step(inp({ yaw, pressed: ['ability1'] }), FIXED_DT); return k.combat.ab.berserkLeft > 0; } }; }
/** The farthest he may move in one tick without a Phase step (m). His fastest move is the fall, 38 m/s (MOVE.maxFallSpeed) = 0.63 m a tick. */
const TICK_MAX = 2.5;
/** The same for a tick with a Phase step in it. The step DOES move him in one tick: up to 6 m across (ABILITY.phase.distance in
 *  shared/tuning.ts; Motor.phaseEnd in motor.ts finds the end, and the motor's step sets his position to it at once). On the ground it
 *  follows walkable ground: 6 m along a 50.74 degree slope rise 7.3 m, 9.5 m in all. So 10 m; and from where the step itself ended
 *  (Motor.phasedTo) the rest of that tick must keep to TICK_MAX, so a throw out of a solid still shows. */
const PHASE_TICK_MAX = 10;

/** What went wrong since begin(): a move too far for one tick, or a return by the game. */
interface Watch { tick: number; jump: { tick: number; from: Vec3; to: Vec3 } | null; returned: boolean; begin: () => void }
/** Watches EVERY tick of this sim, also those between two stages of a climbRun. A respawn lies between two ticks, so it is not seen. */
function watchTicks(sim: Sim, p: Player): Watch {
  const w: Watch = {
    tick: 0,
    jump: null,
    returned: false,
    begin: () => {
      w.tick = 0;
      w.jump = null;
      w.returned = false;
    },
  };
  sim.events.on('playerReturned', () => {
    w.returned = true;
  });
  const plainStep = sim.step.bind(sim);
  sim.step = (input, dt) => {
    const before = { ...p.pos };
    const ctx = plainStep(input, dt);
    w.tick++;
    // the first fault decides; a return is a move by the game, not a throw
    if (w.jump || w.returned) return ctx;
    const phased = p.body.snapResult === 'applied';
    const tooFar = dist3(before, p.pos) > (phased ? PHASE_TICK_MAX : TICK_MAX);
    const afterPhase = phased && dist3(p.body.phasedTo, p.pos) > TICK_MAX;
    if (tooFar || afterPhase) w.jump = { tick: w.tick, from: before, to: { ...p.pos } };
    return ctx;
  };
  return w;
}

/** A footing beside the map of walkable ground: the exact place he rests at, and the solid under him (null = the earth). */
interface Top { x: number; y: number; z: number; id: number; launched: boolean; solid: Solid | null; walked: boolean }
/** What one search has found and counted. */
interface Book {
  tops: Top[]; byKey: Map<string, Top>;
  /** solids whose top has had its further launch places */
  spread: Set<number>;
  id: number; from: Map<number, string>; parent: Map<number, number>;
  /** `lost` and `thrown` count tries */
  further: number; lost: number; thrown: number; shaky: number;
  swam: number; inBand: number; onBand: number; bandAt: string[];
}
interface Searcher { sim: Sim; p: Player; rage: (yaw: number) => boolean; watch: Watch; book: Book }
function makeSearcher(L: Level): Searcher {
  const r = rigAt(L);
  const book: Book = { tops: [], byKey: new Map(), spread: new Set(), id: 0, from: new Map(), parent: new Map(), further: 0, lost: 0, thrown: 0, shaky: 0, swam: 0, inBand: 0, onBand: 0, bandAt: [] };
  return { ...r, watch: watchTicks(r.sim, r.p), book };
}
/** TRACEAT='x,z': prints exactly how he came to rest within 0.6 m of there, and the last steps before every throw, with all keys. */
const TRACEAT = env.TRACEAT ? num(env.TRACEAT) : null;
const steps: string[] = [];
const near2 = (q: Vec3): boolean => !!TRACEAT && Math.hypot(q.x - TRACEAT[0], q.z - TRACEAT[1]) < 0.6;
function traceSteps(S: Searcher): void {
  if (!TRACEAT) return;
  const { sim, p } = S, bare = sim.step.bind(sim), begin = S.watch.begin.bind(S.watch);
  S.watch.begin = () => {
    steps.length = 0;
    begin();
  };
  sim.step = (input, dt) => {
    const o = bare(input, dt), i = input ?? emptyInput(), names = (m: object): string => Object.entries(m).filter(([, v]) => v).map(([k]) => k).join('+');
    steps.push(`${steps.length}: (${p.pos.x.toFixed(4)}, ${p.pos.y.toFixed(4)}, ${p.pos.z.toFixed(4)}) ${p.motor.mode}${stands(p) ? ` on ${p.body.groundSolid ? `#${p.body.groundSolid.id}` : 'earth'}` : ''}${p.body.snapResult === 'applied' ? ' PHASE' : ''} yaw ${i.cameraYaw.toFixed(4)} down ${names(i.down) || '-'} pressed ${names(i.pressed) || '-'}`);
    return o;
  };
}
/** the solids his body is in at this place, by how much on the shallowest side */
function insideOf(S: Searcher, q: Vec3): string {
  const o: string[] = [];
  for (const s of S.sim.context(emptyInput(), FIXED_DT).level.solids) {
    const { min, max } = s.box;
    const dx = Math.min(q.x + 0.35 - min.x, max.x - q.x + 0.35), dz = Math.min(q.z + 0.35 - min.z, max.z - q.z + 0.35), dy = Math.min(q.y + 1.7 - min.y, max.y - q.y);
    if (dx > -0.3 && dz > -0.3 && dy > -0.3) o.push(`#${s.id} ${s.tag ?? s.material} ${dx > 0 && dz > 0 && dy > 0 ? 'IN IT by' : 'beside,'} x ${dx.toFixed(4)} y ${dy.toFixed(4)} z ${dz.toFixed(4)} [x ${min.x.toFixed(2)}..${max.x.toFixed(2)} y ${min.y.toFixed(2)}..${max.y.toFixed(2)} z ${min.z.toFixed(2)}..${max.z.toFixed(2)}]`);
  }
  return o.join('; ') || 'nothing within 0.3 m';
}
/** ' on #id tag' for a solid, nothing for the earth */
const onWhat = (s: Solid | null): string => (s ? ` on #${s.id} ${s.tag ?? s.material}` : '');
const topKey = (x: number, y: number, z: number): string => `${Math.round(x)},${Math.round(z)},${Math.round(y * 2) / 2}`;

/** Sets him down at exactly this place, 4 ticks without a key; true = he is still there. */
function launchAt(S: Searcher, t: Vec3, yaw: number): boolean {
  const { sim, p } = S;
  p.respawn({ x: t.x, y: t.y + 0.02, z: t.z }, sim.context(emptyInput(), FIXED_DT));
  (p.body as unknown as { yaw: number }).yaw = yaw;
  const still = inp({ yaw });
  for (let k = 0; k < 4; k++) sim.step(still, FIXED_DT);
  return Math.hypot(p.pos.x - t.x, p.pos.z - t.z) <= 0.5 && Math.abs(p.pos.y - t.y) <= 0.6;
}
/** True (and counted, the first five printed) when he was thrown since the watch began. */
function wasThrown(S: Searcher, where: string): boolean {
  const j = S.watch.jump;
  if (!j) return false;
  S.book.thrown++;
  if (TRACEAT && near2(j.from)) console.log(`TRACE THROW from ${where}: before it (${j.from.x.toFixed(4)}, ${j.from.y.toFixed(4)}, ${j.from.z.toFixed(4)}), his body: ${insideOf(S, j.from)}\n   ${[...steps.slice(0, 6), '...', ...steps.slice(Math.max(6, j.tick - 14), j.tick + 3)].join('\n   ')}`);
  if (S.book.thrown <= 5) console.log(`GROW THROWN seed ${SEED}: launched from ${where}, tick ${j.tick}: from ${at(j.from)} to ${at(j.to)}, ${dist3(j.from, j.to).toFixed(1)} m in one tick; the try is thrown away`);
  return true;
}
/** Lets him come to a stop without a key, then 20 ticks more: where he rests and on what, or null when the place lets go of him. */
function settle(S: Searcher): { q: Vec3; solid: Solid | null } | null {
  const { sim, p } = S;
  let solid = stands(p) ? p.body.groundSolid : null;
  // he may have arrived at a sprint: running out on a broad top is not being let go
  const touchY = p.pos.y;
  for (let k = 0; k < 30 && Math.hypot(p.vel.x, p.vel.z) > 0.3; k++) {
    sim.step(inp({}), FIXED_DT);
    if (stands(p)) solid = p.body.groundSolid;
  }
  if (Math.abs(p.pos.y - touchY) > 0.6) return null;
  // the check itself; a body that only hangs there is never on its feet
  const rest = { ...p.pos };
  let feet = 0;
  for (let k = 0; k < 20; k++) {
    sim.step(inp({}), FIXED_DT);
    if (!stands(p)) continue;
    feet++;
    solid = p.body.groundSolid;
  }
  if (feet === 0 || dist3(rest, p.pos) > 0.5) return null;
  return { q: { ...p.pos }, solid };
}
/** Up to 8 places on a solid's top: its corners pulled in by 0.4 m, the middles of its long sides, and along a long wall one every 6 m. */
function placesOn(s: Solid): { x: number; z: number }[] {
  const { min, max } = s.box, w = max.x - min.x, d = max.z - min.z;
  const ix = Math.min(0.4, w / 2), iz = Math.min(0.4, d / 2);
  const x0 = min.x + ix, x1 = max.x - ix, z0 = min.z + iz, z1 = max.z - iz;
  const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2, alongX = w >= d;
  const out: { x: number; z: number }[] = [];
  // (on a narrow wall the two corners of an end are one place)
  const offer = (x: number, z: number) => {
    if (out.length < 8 && !out.some((o) => Math.hypot(o.x - x, o.z - z) < 1)) out.push({ x, z });
  };
  for (const x of [x0, x1]) for (const z of [z0, z1]) offer(x, z);
  if (alongX) {
    offer(cx, z0);
    offer(cx, z1);
  } else {
    offer(x0, cz);
    offer(x1, cz);
  }
  // a wall too long for the 8 places left gets them evenly spread, farther apart than 6 m
  const long = Math.max(w, d);
  if (long > 12 && Math.min(w, d) <= 3) {
    const n = Math.min(8 - out.length, Math.floor(long / 6));
    for (let i = 1; i <= n; i++) {
      const f = i / (n + 1);
      if (alongX) offer(x0 + (x1 - x0) * f, cz);
      else offer(cx, z0 + (z1 - z0) * f);
    }
  }
  return out;
}
describe('how far the real player gets', () => {
  it(`seed ${SEED}: from (${START.join(', ')})`, () => {
    // OPEN='Empress:door,Bandit:seal': these stand open, as in the game when the way would be used (a fort's own door shuts only when its fight
    // begins; the seal of a boss who has fallen is gone for good). Every other door and seal is shut; the line below says which.
    const L0 = valley(SEED), L = structuredClone(L0), same = (a: { min: { x: number; z: number }; max: { x: number; z: number } }, b: typeof a) => Math.abs(a.min.x - b.min.x) + Math.abs(a.max.x - b.max.x) + Math.abs(a.min.z - b.min.z) + Math.abs(a.max.z - b.max.z) < 0.01, state: string[] = []; for (const f of L0.forts) for (const [k, bs] of [['door', f.gate ? [f.gate] : []], ['seal', f.seal ?? []]] as const) { if (!bs.length) continue; const o = (env.OPEN ?? '').split(',').some((q) => q && f.name.includes(q.split(':')[0]) && q.endsWith(`:${k}`)); if (o) { const n = L.solids.length; L.solids = L.solids.filter((q) => !(q.tag === 'seal' && bs.some((b) => same(q.box, b)))); expect(n - L.solids.length, `${f.name}'s ${k} was there to open`).toBeGreaterThan(0); } state.push(`${f.name}'s ${k} ${o ? 'OPEN' : 'shut'}`); } console.log(`DOORS seed ${SEED}: ${state.join('; ')}; barred gates in the level ${(L.barredGates ?? []).length}`);
    if (env.BARS !== undefined) { const open = env.BARS.split(',').filter(Boolean).map(Number), shut: number[] = []; for (const g of L.barredGates ?? []) if (!open.includes(g.id)) { shut.push(g.id); g.bar.forEach((b, j) => L.solids.push({ id: 98000 + g.id * 10 + j, box: b, material: 'wood', tag: 'barred-gate', slideTop: true })); } console.log(`BARRED GATES: open ${open.join(', ') || 'none'}; shut with slide-off bars ${shut.join(', ')}`); }
    const G = ground(L, ...AREA), { hf } = G, own = new Map<string, number>(), key = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`, tally: Tally = new Map(); let sd = 101; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
    let start = START; if (env.FORT) { const f = L.forts.find((q) => (q.name ?? '').includes(env.FORT!)); if (!f) throw new Error(`no fort named ${env.FORT}`); const c = f.courtyard; start = [Math.round((c.min.x + c.max.x) / 2), Math.round((c.min.z + c.max.z) / 2)]; console.log(`START inside ${f.name}: court x ${c.min.x.toFixed(1)}…${c.max.x.toFixed(1)} z ${c.min.z.toFixed(1)}…${c.max.z.toFixed(1)}`); START[0] = start[0]; START[1] = start[1]; } if (!G.ok(...start)) { let d = Infinity, c = start; for (let x = START[0] - 6; x <= START[0] + 6; x++) for (let z = START[1] - 6; z <= START[1] + 6; z++) if (G.ok(x, z) && Math.hypot(x - START[0], z - START[1]) < d) { d = Math.hypot(x - START[0], z - START[1]); c = [x, z]; } start = c; } expect(G.ok(...start), 'he can stand at the start').toBe(true);
    const add = (x: number, z: number, id: number): number => { const F = G.flood([[Math.round(x), Math.round(z)]], (a, b) => own.has(key(a, b))); let n = 0; for (let a = MAP.x0; a <= MAP.x1; a++) for (let b = AREA[0]; b <= AREA[1]; b++) if (F.has(a, b) && !own.has(key(a, b))) { own.set(key(a, b), id); n++; } return n; };
    const n0 = add(...start, 0); console.log(`GROW seed ${SEED}: from (${start.join(', ')}) y ${hf.height(...start).toFixed(1)}: ${n0} m² by walking; goals: ${GOALS.map((g) => `${g.name} (${g.x}, ${hf.height(g.x, g.z).toFixed(1)}, ${g.z})${G.ok(g.x, g.z) ? '' : ' [no standing cell there: judged within 3 m]'}`).join('; ')}`); expect(n0).toBeGreaterThan(20);
    const has = (g: { x: number; z: number }): number | null => { for (let r = 0; r <= 3; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const v = own.get(key(g.x + a, g.z + b)); if (v !== undefined && G.ok(g.x + a, g.z + b)) return v; } return null; }; for (const g of GOALS) if (has(g) !== null) console.log(`  ${g.name}: WALKED TO`);
    const S = makeSearcher(L);
    traceSteps(S);
    const B = S.book, LB = env.LOOSE ? num(env.LOOSE) : null;
    // the height a cell of the map stands for: ground() (valleyKit) keeps groundHeight at the cell's centre from 6 m over the earth there,
    // so a deck or a low solid's top when there is one, not the bare earth; the same query here, on the same level
    const cellYs = new Map<string, number>();
    const cellY = (x: number, z: number): number => {
      const k = key(x, z), a = Math.round(x), b = Math.round(z);
      let y = cellYs.get(k);
      if (y === undefined) {
        y = S.sim.physics.groundHeight(a, b, hf.height(a, b) + 6).y;
        cellYs.set(k, y);
      }
      return y;
    };
    const atCellHeight = (q: Vec3): boolean => Math.abs(q.y - cellY(q.x, q.z)) <= 0.8;
    /** a known top or ledge at this place: the same key, or one on the same solid within 1.5 m across and 0.4 m in height */
    const knownTop = (T: Searcher, q: Vec3, solid: Solid | null): boolean => {
      const { byKey } = T.book;
      if (!byKey.size) return false;
      if (byKey.has(topKey(q.x, q.y, q.z))) return true;
      // (two cells each way: places 1.5 m apart can lie two cells apart)
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const c of [-0.5, 0, 0.5]) {
        const t = byKey.get(topKey(q.x + a, q.y + c, q.z + b));
        if (!t || t.solid?.id !== solid?.id) continue;
        if (Math.hypot(t.x - q.x, t.z - q.z) <= 1.5 && Math.abs(t.y - q.y) <= 0.4) return true;
      }
      return false;
    };
    const ownsCell = (q: Vec3): boolean => own.has(key(q.x, q.z)) && atCellHeight(q);
    const addTop = (T: Searcher, q: Vec3, solid: Solid | null, parent: number, say: string, walked: boolean): Top => {
      const t: Top = { x: q.x, y: q.y, z: q.z, id: ++T.book.id, launched: false, solid, walked };
      T.book.tops.push(t);
      T.book.byKey.set(topKey(q.x, q.y, q.z), t);
      T.book.from.set(t.id, say);
      T.book.parent.set(t.id, parent);
      return t;
    };
    /** the further launch places on a top of 4 m2 or more, once for each solid */
    const walkAlong = (T: Searcher, first: Top): void => {
      const s = first.solid;
      if (!s || s.slideTop || T.book.spread.has(s.id)) return;
      const w = s.box.max.x - s.box.min.x, d = s.box.max.z - s.box.min.z;
      const area = s.shape === 'cylinder' ? (Math.PI * Math.min(w, d) ** 2) / 4 : w * d;
      if (area < 4) return;
      T.book.spread.add(s.id);
      for (const c of placesOn(s)) {
        const place = { x: c.x, y: s.box.max.y, z: c.z };
        if (knownTop(T, place, s)) continue;
        // (a low wall may run into a higher one: a place on its top inside that one is no place of his)
        const room = { min: { x: place.x - 0.34, y: place.y + 0.05, z: place.z - 0.34 }, max: { x: place.x + 0.34, y: place.y + 1.65, z: place.z + 0.34 } };
        if (!T.sim.physics.isFree(room)) continue;
        T.watch.begin();
        const there = launchAt(T, place, 0);
        if (!there || T.watch.jump || T.watch.returned) continue;
        if (!stands(T.p) || T.p.body.groundSolid?.id !== s.id) continue;
        const q = { ...T.p.pos };
        addTop(T, q, s, first.id, `${at(q)}${onWhat(s)} [walked along it] from ${at(first)} on ${first.id}`, true);
        T.book.further++;
      }
    };
    /** One try from where he stands (the watch has begun with his launch): the new place he comes to rest at, or null. `earth`: the map's
     *  own cell at its own height, else a top or a ledge. */
    const tryFrom = (T: Searcher, yaw: number, r: number, moves: Tally, where: string): { q: Vec3; solid: Solid | null; earth: boolean } | null => {
      const { sim, p, watch, book } = T;
      let hit = false as boolean, feet = 0, quiet = 0, quietFeet = 0, anchor: Vec3 = { x: 0, y: 0, z: 0 };
      const see = (): boolean => {
        // thrown, or returned by the game: the try is over
        if (watch.jump || watch.returned) return true;
        if (swims(p)) {
          book.swam++;
          return false;
        }
        const q = p.pos, up = stands(p);
        if (BAND && q.x < BAND[0] && q.y > BAND[1] && q.y < BAND[2]) {
          book.inBand++;
          if (up) book.onBand++;
          if (up && book.onBand % 20 === 1 && book.bandAt.length < 12) book.bandAt.push(`${at(q)} from ${where}`);
        }
        // already his
        if (ownsCell(q) || (up && knownTop(T, q, p.body.groundSolid))) {
          feet = quiet = quietFeet = 0;
          return false;
        }
        // in the LOOSE box: 4 ticks on his feet, or 30 ticks within 0.3 m with 3 of them on his feet
        const inBox = !!LB && q.x > LB[0] && q.x < LB[1] && q.z > LB[2] && q.z < LB[3];
        if (inBox) {
          if (dist3(q, anchor) < 0.3) {
            quiet++;
            if (up) quietFeet++;
          } else {
            anchor = { ...q };
            quiet = quietFeet = 0;
          }
        }
        feet = up ? feet + 1 : 0;
        const held = inBox && (feet >= 4 || (quiet >= 30 && quietFeet >= 3));
        // everywhere: on his feet in a cell that can be stood on; at another height than the cell's for 4 ticks, so that a try does not
        // end at every crate he brushes in passing
        const rests = up && G.ok(q.x, q.z) && (atCellHeight(q) || feet >= 4);
        if (!rests && !held) return false;
        hit = true;
        return true;
      };
      climbRun(sim, p, () => yaw, () => plan(rnd, r, PH), moves, see);
      if (wasThrown(T, where) || watch.returned || !hit) return null;
      if (G.ok(p.pos.x, p.pos.z) && atCellHeight(p.pos)) {
        const q = { ...p.pos };
        // (his centre must be over what holds him: the map puts him back by the ground under his centre)
        if (Math.abs(sim.physics.groundHeight(q.x, q.z, q.y + 0.3).y - q.y) > 0.6) return null;
        return { q, solid: p.body.groundSolid, earth: true };
      }
      const rest = settle(T);
      if (wasThrown(T, where) || watch.returned) return null;
      if (!rest) {
        book.shaky++;
        return null;
      }
      if (ownsCell(rest.q) || knownTop(T, rest.q, rest.solid)) return null;
      if (near2(rest.q)) console.log(`TRACE REST from ${where}, yaw ${yaw.toFixed(4)}: (${rest.q.x.toFixed(4)}, ${rest.q.y.toFixed(4)}, ${rest.q.z.toFixed(4)})${onWhat(rest.solid)}; earth ${hf.height(rest.q.x, rest.q.z).toFixed(3)}; his body: ${insideOf(T, rest.q)}\n   ${steps.join('\n   ')}`);
      return { ...rest, earth: G.ok(rest.q.x, rest.q.z) && atCellHeight(rest.q) };
    };
    { const s: Solid = { id: 990031, box: box3(start[0] - 2, hf.height(...start) - 2, start[1] + 2, start[0] + 2, hf.height(...start) + 4, start[1] + 5), material: 'stone', tag: 'audit-block' }, C = makeSearcher({ ...L, solids: [...L.solids, s] }), { sim, p } = C; let n = 0; for (let r = 0; r < 40; r++) { C.watch.begin(); if (!put(sim, p, hf, ...start)) break; let on = false; climbRun(sim, p, () => 0, () => plan(rnd, r, PH), new Map(), () => (on = stands(p) && p.body.groundSolid?.id === s.id)); if (!wasThrown(C, 'the start, beside the audit block') && !C.watch.returned && on) n++; } console.log(`GROW CONTROL: a 4 m block beside the start stood on in ${n} of 40`); expect(n, 'CONTROL').toBeGreaterThan(0); }
    // SELF-CHECK: a wall over ground he owns. Its top must become his, and a launch from it must begin on it. The wall stands in this
    // block's own level only; the search below never sees it.
    {
      // (the search's row of random numbers stays as it was without this check)
      const sdBefore = sd;
      let site: { box: Solid['box']; cells: { x: number; z: number; yaw: number }[]; d: number } | null = null;
      for (let dx = -20; dx <= 20; dx++) for (let dz = -20; dz <= 20; dz++) for (const alongX of [true, false]) {
        const cx = start[0] + dx, cz = start[1] + dz, hx = alongX ? 3 : 0.5, hz = alongX ? 0.5 : 3, d = Math.hypot(dx, dz);
        if (site && d >= site.d) continue;
        if (Math.abs(dx) < hx + 1.5 && Math.abs(dz) < hz + 1.5) continue;
        // every cell under it and round it is his, and nearly level
        let low = Infinity, high = -Infinity, his = true;
        for (let x = Math.floor(cx - hx) - 1; x <= Math.ceil(cx + hx) + 1; x++) for (let z = Math.floor(cz - hz) - 1; z <= Math.ceil(cz + hz) + 1; z++) {
          if (!own.has(key(x, z))) his = false;
          low = Math.min(low, cellY(x, z));
          high = Math.max(high, cellY(x, z));
        }
        if (!his || high - low > 1) continue;
        // nothing else stands there or hangs over it
        if (!S.sim.physics.isFree(box3(cx - hx - 1, high + 0.6, cz - hz - 1, cx + hx + 1, high + 5, cz + hz + 1))) continue;
        // launches from both its long sides, heading at it
        const cells: { x: number; z: number; yaw: number }[] = [];
        for (const side of [1, -1]) for (const far of [2, 3, 4, 5]) {
          const x = alongX ? cx : cx + side * far, z = alongX ? cz + side * far : cz;
          if (own.has(key(x, z)) && Math.abs(cellY(x, z) - high) < 1) cells.push({ x, z, yaw: alongX ? Math.atan2(0, -side) : Math.atan2(-side, 0) });
        }
        if (!cells.length) continue;
        // 3 m of wall, 2.5 m of it over the highest ground there
        const topY = high + 2.5;
        site = { box: box3(cx - hx, Math.min(topY - 3, low - 0.2), cz - hz, cx + hx, topY, cz + hz), cells, d };
      }
      if (!site) throw new Error('AUDIT WALL: no level place for it on his ground within 20 m of the start');
      const wall: Solid = { id: 990032, box: site.box, material: 'stone', tag: 'audit-wall' };
      const A = makeSearcher({ ...L, solids: [...L.solids, wall] });
      let mine: Top | null = null, tries = 0;
      while (tries < 60 && !mine) {
        const c = site.cells[tries % site.cells.length], where = `(${c.x}, ${cellY(c.x, c.z).toFixed(1)}, ${c.z})`;
        tries++;
        A.watch.begin();
        const placed = put(A.sim, A.p, hf, c.x, c.z, c.yaw);
        if (wasThrown(A, where) || !placed) continue;
        const land = tryFrom(A, c.yaw + (rnd() - 0.5) * 0.6, tries, new Map(), where);
        if (land && !land.earth && land.solid?.id === wall.id) mine = addTop(A, land.q, land.solid, 0, `${at(land.q)}${onWhat(land.solid)} [1 m²] from ${where} on 0`, false);
      }
      console.log(`GROW AUDIT WALL seed ${SEED}: 6 x 1 m, top at y ${wall.box.max.y.toFixed(2)}, round (${((wall.box.min.x + wall.box.max.x) / 2).toFixed(1)}, ${((wall.box.min.z + wall.box.max.z) / 2).toFixed(1)}): ${mine ? `its top is his after ${tries} tries, at ${at(mine)}` : `its top is NOT his after ${tries} tries (${A.book.shaky} let go of him)`}`);
      if (!mine) throw new Error('AUDIT WALL: within 60 tries he must own its top');
      A.watch.begin();
      const there = launchAt(A, mine, 0), y = A.p.pos.y;
      const thrown = wasThrown(A, `the audit wall's top ${at(mine)}`);
      walkAlong(A, mine);
      console.log(`GROW AUDIT LAUNCH seed ${SEED}: a launch from its top begins at y ${y.toFixed(3)}, the top is ${wall.box.max.y.toFixed(3)}; ${A.book.further} further launch places along it`);
      expect(there && !thrown, 'AUDIT WALL: he is where the launch put him').toBe(true);
      expect(Math.abs(y - wall.box.max.y), 'AUDIT WALL: a launch from the top begins at its height').toBeLessThan(0.1);
      sd = sdBefore;
    }
    const { sim, p, rage } = S, launched = new Set<string>(), log: string[] = [], highs: number[] = [];
    let raged = 0, ran = 0;
    for (const w of (env.OWN ?? '').split(';').filter(Boolean)) {
      const [x, z] = num(w); let best: { q: Vec3; solid: Solid | null; n: number; say: string } | null = null;
      for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) {
        const qx = x + a * 0.1, qz = z + b * 0.1; S.watch.begin(); put(sim, p, hf, qx, qz); const q0 = { ...p.pos }, how = new Map<string, number>(); let n = 0;
        for (let k = 0; k < 60; k++) { sim.step(inp({}), FIXED_DT); if (stands(p)) n++; const m = `${p.motor.mode}${p.motor.grounded ? ' grounded' : ''}`; how.set(m, (how.get(m) ?? 0) + 1); }
        if (S.watch.jump || S.watch.returned) continue;
        const moved = Math.hypot(p.pos.x - q0.x, p.pos.y - q0.y, p.pos.z - q0.z); if (moved < 0.5 && Math.hypot(q0.x - x, q0.z - z) < 1 && (!best || n > best.n)) best = { q: { ...p.pos }, solid: stands(p) ? p.body.groundSolid : null, n, say: `${at(p.pos)}, moved ${moved.toFixed(2)} m in 1 s without a key, ${[...how].map(([m, v]) => `${m} ${v}`).join(', ')}` };
      }
      console.log(`OWN (${w}): ${best ? `he stays at ${best.say}` : 'NO PLACE WITHIN 0.6 m HOLDS HIM FOR 1 s'}`); if (!best) continue;
      addTop(S, best.q, best.solid, 0, `PLACED at ${best.say}`, false);
    }
    /** a goal is reached on the map as before, or by a top or ledge within 3 m across and 4 m in height of its ground */
    const reached = (g: { x: number; z: number }): { id: number; how: string } | null => {
      const v = has(g);
      if (v !== null) return { id: v, how: 'on walkable ground' };
      const t = B.tops.find((o) => Math.hypot(o.x - g.x, o.z - g.z) <= 3 && Math.abs(o.y - hf.height(g.x, g.z)) <= 4);
      return t ? { id: t.id, how: `on a ${t.solid ? 'top' : 'ledge'} at ${at(t)}${onWhat(t.solid)}` } : null;
    };
    const T0 = Date.now(), TMAX = Number(env.TMAX ?? 420) * 1000; let cut = 0;
    for (let round = 1; round <= ROUNDS && !cut; round++) { let fresh = 0, m2 = 0; const edge: [number, number, number][] = [];
      for (const k of own.keys()) { const [x, z] = num(k); if (launched.has(k) || (x + z * 2) % STEP) continue; for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (!own.has(key(x + dx, z + dz))) { edge.push([x, z, Math.atan2(dx, dz)]); } }
      // the tops and ledges first, each from its exact place, all round; then the edge of the map's ground
      const places: { top: Top | null; cell: [number, number, number] }[] = [];
      for (const t of B.tops) if (!t.launched) places.push({ top: t, cell: [t.x, t.z, 0] });
      for (const e of edge) places.push({ top: null, cell: e });
      let done = 0;
      for (const { top, cell: [x, z, yaw] } of places) {
        if (Date.now() - T0 > TMAX) {
          cut = places.length - done;
          console.log(`GROW CUT OFF by its time limit of ${TMAX / 1000} s in round ${round}: ${cut} of ${places.length} launching places untried`);
          break;
        }
        done++;
        if (top) top.launched = true;
        else launched.add(key(x, z));
        const tries = top ? TRY * Number(env.LOOSEX ?? 10) : TRY;
        for (let r = 0; r < tries; r++) {
          let yw: number, where: string, parent: number;
          S.watch.begin();
          if (top) {
            yw = (rnd() * 2 - 1) * Math.PI;
            where = at(top);
            parent = top.id;
            const there = launchAt(S, top, yw);
            if (wasThrown(S, where)) continue;
            if (!there || S.watch.returned) {
              B.lost++;
              continue;
            }
          } else {
            // from the edge cell itself, or from his ground some way behind it for a run-up
            yw = yaw + (rnd() - 0.5) * 1.6;
            const back = r % 3 === 0 ? 0 : 3 + rnd() * 7;
            const sx = Math.round(x - Math.sin(yw) * back), sz = Math.round(z - Math.cos(yw) * back);
            const use = own.has(key(sx, sz)) ? [sx, sz] : [x, z];
            const there = put(sim, p, hf, use[0], use[1], yw);
            where = `(${use[0]}, ${p.pos.y.toFixed(1)}, ${use[1]})`;
            parent = own.get(key(use[0], use[1])) ?? 0;
            if (wasThrown(S, where) || !there || S.watch.returned) continue;
          }
          ran++;
          if (env.KIT === 'berserk' && r % 2 === 0 && rage(yw)) raged++;
          const land = tryFrom(S, yw, r, tally, where);
          if (!land) continue;
          const { q, solid } = land;
          let id: number, n = 1;
          if (land.earth) {
            id = ++B.id;
            n = add(q.x, q.z, id);
            B.from.set(id, `${at(q)}${onWhat(solid)} [${n} m²] from ${where} on ${parent}`);
            B.parent.set(id, parent);
          } else {
            const t = addTop(S, q, solid, parent, `${at(q)}${onWhat(solid)} [1 m²] from ${where} on ${parent}`, false);
            id = t.id;
            walkAlong(S, t);
          }
          if (HIGH && (EAST_SIDE ? q.x > HIGH[0] : q.x < HIGH[0]) && q.y > HIGH[1] && q.z > HIGH[2] && q.z < HIGH[3]) highs.push(id);
          fresh++;
          m2 += n;
          if (n > 25) log.push(`#${id} ${B.from.get(id)}`);
        }
      }
      const zs = [...own.keys()].map((k) => num(k)[1]); console.log(`GROW round ${round}: ${places.length} launches, ${ran} tries so far; new places ${fresh}, ${m2} m²; he owns ${own.size} m², z ${Math.min(...zs)}…${Math.max(...zs)}; goals owned: ${GOALS.filter((g) => reached(g) !== null).map((g) => g.name).join(', ') || 'none'}`); if (HIGH) console.log(`  footings on the HIGH ground: ${highs.length}`); if (!fresh || highs.length > 5 || (!HIGH && GOALS.every((g) => reached(g) !== null))) break; }
    const chain = (v: number): string => { const o: string[] = []; for (let k = v, n = 0; k > 0 && n < 40; n++) { o.push(`#${k} ${B.from.get(k)}`); k = B.parent.get(k) ?? 0; } return o.reverse().join('\n     '); };
    const firsts = B.tops.filter((t) => !t.walked), loose = firsts.map((t) => ({ q: t, id: t.id }));
    if (LB) console.log(`GROW LEDGES seed ${SEED}: ${loose.length} footings no walk could use (${B.shaky} more let go of him within 20 ticks), Berserk ran in ${raged} tries; the farthest north: ${[...loose].sort((a, b) => b.q.z - a.q.z).slice(0, 14).map((o) => `${at(o.q)} from ${B.from.get(o.id)?.split(' from ')[1] ?? 'PLACED'}`).join('; ')}; the highest: ${[...loose].sort((a, b) => b.q.y - a.q.y).slice(0, 8).map((o) => at(o.q)).join('; ')}`);
    console.log(`GROW ANSWER seed ${SEED}, ${PH ? 'every ability' : 'no Phase'}: his highest ground ${Math.max(...[...own.keys()].map((k) => { const [x, z] = num(k); return hf.height(x, z); })).toFixed(1)} m; ${ran} tries, swimming in ${B.swam} ticks; moves: ${sayTally(tally)}\n  ${GOALS.map((g) => { const v = reached(g)?.id ?? null; return v === null ? `${g.name}: NOT REACHED` : v === 0 ? `${g.name}: walked to` : `${g.name}: REACHED by\n     ${chain(v)}`; }).join('\n  ')}${BAND ? `\n  THE BAND (x < ${BAND[0]}, y ${BAND[1]}…${BAND[2]}): ${B.inBand} ticks passing through it, ${B.onBand} of them on his feet${B.bandAt.length ? `: ${B.bandAt.join('; ')}` : ''}` : ''}${HIGH ? `\n  THE HIGH GROUND (x < ${HIGH[0]}, y > ${HIGH[1]}): ${highs.length ? `REACHED ${highs.length} times, by\n     ${highs.slice(0, 4).map(chain).join('\n   and by\n     ')}` : 'NOT REACHED'}` : ''}\n  larger new grounds:\n  ${log.slice(0, 40).join('\n  ')}`);
    const onSolid = firsts.filter((t) => t.solid).length;
    console.log(`GROW TOPS seed ${SEED}: ${firsts.length} tops and ledges (${onSolid} on solids, ${firsts.length - onSolid} on earth), ${B.further} further launch places by walking on them, lost ${B.lost}, thrown ${B.thrown}`);
    const highest = [...B.tops].sort((a, b) => b.y - a.y).slice(0, 10);
    console.log(`GROW TOPS seed ${SEED}, the ten highest: ${highest.map((t) => `#${t.id} ${at(t)}${onWhat(t.solid)}`).join('; ') || 'none'}`);
    for (const g of GOALS) {
      const v = reached(g);
      if (v) console.log(`GROW GOAL seed ${SEED}: ${g.name} counts as reached ${v.how}`);
    }
    expect(ran).toBeGreaterThan(200);
  }, 3_400_000);
});
