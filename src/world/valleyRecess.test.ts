// THE HOLLOW BEHIND THE GRAVES (`valleyRecess.ts`) on the finished journey, against the same level without it:
//  a. HEIGHTS: the 48 listed vertices and no other, each at the height of x 110 on its own row;
//  b. NOTHING ELSE: what does not stand on an edited cell is identical, ids included; nothing built stands there; the same enemies;
//  c. STANDING: no place to stand more than 1.25 m over the clearing's floor, in the hollow or on the rock round it;
//  d. THE REAL PLAYER, dropped on that rock in nine ways, finds no foothold and gets no move back: he ends on the floor;
//  e. NOT STUCK: from every place in the hollow, whichever way he ran first, he runs out of it;
//  f. THE CONTROL: with a ledge put into the hollow the search of (c) finds it.
// THE FLOOR, here: the height at x 110 on the nearest row, z 552 … 574. Always seeds 1, 2 and 3.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type TerrainData } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { forwardFromYaw } from '../core/math';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { MOURNERS } from './journey/mourners';
import { realStandable } from './forestGround';
import { DROP_FROM, realPlayer } from './realTries.testkit';
import { VALLEY_RECESS, VALLEY_RECESS_OF } from './valleyRecess';

const SEEDS = [1, 2, 3];
const T = 2_400_000;
/** the list as it was ordered, on purpose not read from the step's own data */
const LISTED: readonly (readonly [z: number, xs: readonly number[]])[] = [
  [552, [112]],
  [554, [112, 114, 116]],
  [556, [112, 114, 116, 118]],
  [558, [112, 114, 116, 118, 120, 122]],
  [560, [112, 114, 116, 118, 120, 122]],
  [562, [112, 114, 116, 118, 120, 122]],
  [564, [112, 114, 116, 118, 120, 122]],
  [566, [112, 114, 116, 118, 120, 122]],
  [568, [112, 114, 116, 118]],
  [570, [112, 114, 116]],
  [572, [112, 114]],
  [574, [112]],
];
/** the window of (c); what lies outside it is far from the hollow */
const W = { x0: 106, x1: 130, z0: 546, z1: 582 };
/** m over the floor: the highest place he may stand (c), and from where on a foothold is a fault (d). (c) is the ground under the MIDDLE of his body, at
 *  most 1.12 m, at the rock's foot; his feet rest on the highest ground under his whole width, which in the inner corners of that foot is up to
 *  half a metre more (1.59 m the most, seeds 1 to 3). The rock over it goes on sheer, 15 to 20 m */
const STAND = 1.25;
const UP = STAND + 0.5;
/** half his width */
const R = 0.35;

type At = { x: number; y: number; z: number };
const show = (q: At) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
const deg = (yaw: number) => `${((yaw * 180) / Math.PI).toFixed(0)}°`;
const floorOf = (hf: Heightfield) => (z: number) => hf.height(110, Math.max(552, Math.min(574, 2 * Math.round(z / 2))));
/** every fault counted, the first 30 kept as texts */
const collector = (): { n: number; texts: string[]; note: (s: string) => void } => {
  const texts: string[] = [];
  const f = { n: 0, texts, note };
  function note(s: string): void {
    f.n++;
    if (texts.length < 30) texts.push(s);
  }
  return f;
};

const build = (seed: number, on: boolean): Level => {
  // (the bare hollow: with the graveyard on, its graves, well and tree stand in it. Whether he gets round those is the graveyard's own test)
  const bare = MOURNERS.bare;
  MOURNERS.bare = true;
  VALLEY_RECESS.on = on;
  try {
    return buildJourney(seed);
  } finally {
    MOURNERS.bare = bare;
    VALLEY_RECESS.on = null;
  }
};
// (built once per seed: no test changes a level, the simulations run on their own copy of its lists)
const LEVELS = new Map<number, { off: Level; on: Level }>();
const levels = (seed: number) => {
  let l = LEVELS.get(seed);
  if (!l) LEVELS.set(seed, (l = { off: build(seed, false), on: build(seed, true) }));
  return l;
};

/** (c) every place in the window where he stands, every 0.125 m: how many, the highest over the floor, those over `STAND` */
function standing(t: TerrainData): { places: number; over: number; at: At; high: string[]; count: number } {
  const hf = new Heightfield(t);
  const floor = floorOf(hf);
  const bad = collector();
  let [places, over] = [0, -Infinity];
  let at: At = { x: 0, y: 0, z: 0 };
  for (let i = 0; i <= (W.x1 - W.x0) * 8; i++)
    for (let j = 0; j <= (W.z1 - W.z0) * 8; j++) {
      const [x, z] = [W.x0 + i / 8, W.z0 + j / 8];
      if (!realStandable(hf, x, z)) continue;
      places++;
      const q = { x, y: hf.height(x, z), z };
      const d = q.y - floor(z);
      if (d > over) (over = d), (at = q);
      if (d > STAND) bad.note(`he stands at ${show(q)}, ${d.toFixed(2)} m over the floor`);
    }
  return { places, over, at, high: bad.texts, count: bad.n };
}

/** the level without its enemies, the real player in it, and what the game did to him since `ev.what` was cleared:
 *  'unstuck', 'water', 'hazard' (put back on safe ground) or 'died' */
function simOf(level: Level) {
  const sim = new Sim({ ...level, solids: [...level.solids], zones: [...level.zones], spawns: { ...level.spawns, enemies: [] } });
  const { p } = realPlayer(sim);
  const ev = { what: '' };
  sim.events.on('playerReturned', (e) => void (ev.what = e.reason));
  sim.events.on('playerDied', () => void (ev.what = 'died'));
  return { sim, p, ev };
}

describe('the hollow behind the graves', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: a. the listed vertices, down to the floor, and no other`, () => {
      const { off, on } = levels(seed);
      const [a, b] = [off.terrain, on.terrain];
      expect([b.originX, b.originZ, b.cellSize, b.cols, b.rows, b.heights.length]).toEqual([a.originX, a.originZ, a.cellSize, a.cols, a.rows, a.heights.length]);
      const at = (x: number, z: number) => ((z - a.originZ) / a.cellSize) * a.cols + (x - a.originX) / a.cellSize;
      const want = new Map<number, number>();
      for (const [z, xs] of LISTED) for (const x of xs) want.set(at(x, z), a.heights[at(110, z)]);
      expect(want.size).toBe(48);
      const bad = collector();
      let [changed, most] = [0, 0];
      for (let i = 0; i < a.heights.length; i++) {
        const [was, is, y] = [a.heights[i], b.heights[i], want.get(i)];
        const where = `(${a.originX + (i % a.cols) * a.cellSize}, ${a.originZ + Math.floor(i / a.cols) * a.cellSize})`;
        if (is !== was) {
          changed++;
          most = Math.max(most, was - is);
          if (is > was) bad.note(`raised at ${where}: ${was} → ${is}`);
          if (a.originZ + Math.floor(i / a.cols) * a.cellSize < 550) bad.note(`changed south of z 550 at ${where}`);
          if (y === undefined) bad.note(`changed, but not listed: ${where}, ${was} → ${is}`);
        } else if (y !== undefined) bad.note(`listed, but not changed: ${where}, ${was}`);
        if (y !== undefined && is !== y) bad.note(`not at the floor: ${where} is ${is}, the floor ${y}`);
      }
      // (snow on its floor, as in the clearing; the rock's colour stays on what is steep)
      const hf = new Heightfield(b);
      const deg2 = (i: number) => hf.slopeDeg(b.originX + (i % b.cols) * b.cellSize, b.originZ + Math.floor(i / b.cols) * b.cellSize);
      const paint = b.paint ?? [];
      const flat = [...want.keys()].filter((i) => deg2(i) <= 35);
      const rocky = flat.filter((i) => paint[i] === 2).length;
      const steepSnow = [...want.keys()].filter((i) => deg2(i) > 35 && paint[i] !== 2).length;
      if (rocky || steepSnow || !flat.length) bad.note(`its floor's colour: ${flat.length} flat vertices, ${rocky} of them rock; ${steepSnow} steep ones not rock`);
      console.log(`RECESS seed ${seed} a: its floor: ${flat.length} vertices in the clearing's colour (${[...new Set(flat.map((i) => paint[i]))].join(', ')}), ${want.size - flat.length} steep ones rock; the clearing beside it ${[...new Set(LISTED.map(([z]) => paint[at(110, z)]))].join(', ')}`);
      console.log(`RECESS seed ${seed} a: ${changed} vertices lowered, by at most ${most.toFixed(1)} m; ${bad.n} faults`);
      expect(bad.texts).toEqual([]);
      expect(changed).toBe(48);
      expect([...VALLEY_RECESS_OF.get(on)!.edited].sort((p, q) => p - q)).toEqual([...want.keys()].sort((p, q) => p - q));
      expect(VALLEY_RECESS_OF.has(off), 'built without it').toBe(false);
    }, T);

    it(`seed ${seed}: b. nothing else changes`, () => {
      const { off, on } = levels(seed);
      const t = off.terrain;
      const moved = t.heights.map((h, i) => h !== on.terrain.heights[i]);
      const cell = (v: number, o: number) => Math.floor((v - o) / t.cellSize);
      /** does this footprint touch a cell with a changed vertex? */
      const edited = (x0: number, z0: number, x1: number, z1: number) => {
        for (let r = Math.max(0, cell(z0, t.originZ)); r <= Math.min(t.rows - 2, cell(z1, t.originZ)); r++)
          for (let c = Math.max(0, cell(x0, t.originX)); c <= Math.min(t.cols - 2, cell(x1, t.originX)); c++) if ([0, 1, t.cols, t.cols + 1].some((o) => moved[r * t.cols + c + o])) return true;
        return false;
      };
      const bad = collector();
      const counts: string[] = [];
      const same = <Q>(kind: string, a: readonly Q[], b: readonly Q[], onIt: (q: Q) => boolean) => {
        const [p, q] = [a, b].map((l) => l.filter((s) => !onIt(s)).map((s) => JSON.stringify(s)));
        const [inA, inB] = [new Set(p), new Set(q)];
        for (const s of p) if (!inB.has(s)) bad.note(`${kind} gone or changed: ${s}`);
        for (const s of q) if (!inA.has(s)) bad.note(`${kind} new or changed: ${s}`);
        if (p.length !== q.length) bad.note(`${kind}: ${p.length} → ${q.length}`);
        expect(p.length, `${kind} compared`).toBeGreaterThan(0);
        counts.push(`${p.length} ${kind} compared (on the edited cells ${a.length - p.length} → ${b.length - q.length})`);
      };
      const boxed = (q: { box: { min: At; max: At } }) => edited(q.box.min.x, q.box.min.z, q.box.max.x, q.box.max.z);
      same('solids', off.solids, on.solids, boxed);
      same('decor', off.decor, on.decor, (d) => edited(d.pos.x, d.pos.z, d.pos.x, d.pos.z));
      same('zones', off.zones, on.zones, boxed);
      same('enemies', off.spawns.enemies, on.spawns.enemies, () => false);
      const rec = VALLEY_RECESS_OF.get(on)!;
      console.log(`RECESS seed ${seed} b: ${counts.join(', ')}; ${rec.removed.length} trunks and rocks gone; standing there: ${rec.standing.join(', ') || 'none'}; ${bad.n} faults`);
      expect(bad.texts).toEqual([]);
      expect(rec.standing).toEqual([]);
      expect(JSON.stringify(on.spawns.enemies)).toBe(JSON.stringify(off.spawns.enemies)); // (in the same order too)
    }, T);

    it(`seed ${seed}: c. no place to stand over the floor`, () => {
      const s = standing(levels(seed).on.terrain);
      console.log(`RECESS seed ${seed} c: ${s.places} places to stand, the highest ${s.over.toFixed(2)} m over the floor at ${show(s.at)}; ${s.count} faults`);
      expect(s.places).toBeGreaterThan(0);
      expect(s.high).toEqual([]);
    }, T);

    it(`seed ${seed}: d. the real player dropped on the rock comes down`, () => {
      const { on } = levels(seed);
      const { sim, p, ev } = simOf(on);
      const t = on.terrain;
      const hf = sim.physics.terrain;
      const floor = floorOf(hf);
      const near = on.solids.filter((s) => s.box.max.x > 90 && s.box.min.x < 146 && s.box.max.z > 530 && s.box.min.z < 598).map((s) => s.box);
      /** the highest ground or solid under his whole footprint: between two grid lines the ground is highest at a corner, so the corners
       *  and the points where a grid line crosses his box are all there is to look at */
      const under = (x: number, z: number) => {
        const cuts = (v: number, o: number) => {
          const g = o + Math.ceil((v - R - o) / t.cellSize) * t.cellSize;
          return g < v + R ? [v - R, g, v + R] : [v - R, v + R];
        };
        let y = -Infinity;
        for (const a of cuts(x, t.originX)) for (const b of cuts(z, t.originZ)) y = Math.max(y, hf.height(a, b));
        for (const b of near) if (x + R > b.min.x && x - R < b.max.x && z + R > b.min.z && z - R < b.max.z) y = Math.max(y, b.max.y);
        return y;
      };
      const low = (q: At) => q.y <= floor(q.z) + UP;
      /** THE NATURAL ROCK SHOULDER south of the hollow, z 540, about 88 m up: not touched (a), level enough to stand on, and he gets there only from above: a
       *  drop that starts 27 m over the floor, with a double jump and a dash to the south. Counted, no fault */
      const shoulder = (q: At) => q.z < W.z0 && q.z > 534 && q.x > 112;
      const away = (q: At) => q.x < W.x0 || q.x > W.x1 || q.z < W.z0 || q.z > W.z1;
      const yaws = [0, 1, 2, 3].map((d) => (d * Math.PI) / 2);
      const ways = [{ name: 'still', v: 0, yaw: 0, moves: false }, ...yaws.map((yaw) => ({ name: `at 10 m/s ${deg(yaw)}`, v: 10, yaw, moves: false })), ...yaws.map((yaw) => ({ name: `double jump and dash ${deg(yaw)}`, v: 0, yaw, moves: true }))];
      const bad = collector();
      let [places, drops, touches, doubles, dashes, far, carried, onShoulder, clear] = [0, 0, 0, 0, 0, 0, 0, 0, Infinity];
      let highest = -Infinity;
      const home = { x: 104, y: hf.height(104, 562), z: 562 };
      const drop = (x: number, z: number, w: (typeof ways)[number]): void => {
        const what = `${w.name} at (${x}, ${hf.height(x, z).toFixed(1)}, ${z})`;
        // (moving, he starts as far back as he travels while he falls `DROP_FROM` at 14 m/s, the kit's speed)
        const f = forwardFromYaw(w.yaw);
        const back = (w.v * DROP_FROM) / 14;
        const start = { x: x - f.x * back, y: 0, z: z - f.z * back };
        start.y = Math.max(under(start.x, start.z), under(x, z)) + DROP_FROM;
        clear = Math.min(clear, start.y - under(start.x, start.z), start.y - under(x, z));
        // (HIS LAST SAFE GROUND is the clearing's floor. Then, as in the kit, a moment in the air high over the start, so that no jump off the
        //  ground is left to him; and the height he may grab an edge at counts from the start, not from the clearing)
        p.respawn(home, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
        if (!p.body.grounded || !low(p.pos)) bad.note(`${what}: he does not stand on the clearing's floor first, but at ${show(p.pos)}`);
        Object.assign(p.pos, start, { y: start.y + 12 });
        for (let k = 0; k < 15; k++) sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, start);
        Object.assign(p.vel, w.v ? { x: f.x * w.v, y: -14, z: f.z * w.v } : { x: 0, y: 0, z: 0 });
        (p.body as unknown as { kickBaseY: number }).kickBaseY = start.y;
        // (without moves of his own both are spent beforehand, so that one given back shows)
        if (!w.moves) p.body.airJumpAvailable = p.body.airDashAvailable = false;
        ev.what = '';
        drops++;
        let [touch, rest] = [-1, 0];
        for (let k = 0; k < 480; k++) {
          // (the first tick after the touch: the double jump; ten later, as in the kit, the dash; then he lets go)
          const a = w.moves && touch >= 0 ? k - touch : -1;
          const input = a >= 0 && a <= 90 ? scriptedInput(['forward', 'sprint', ...(a < 40 ? (['jump'] as const) : [])], a === 0 ? ['jump'] : a === 10 ? ['dodge'] : [], [], w.yaw) : { ...emptyInput(), cameraYaw: w.yaw };
          const before = { ...p.pos };
          const [jump0, dash0] = [p.body.airJumpAvailable, p.body.airDashAvailable];
          sim.step(input, FIXED_DT);
          // THE GAME MOVED HIM. No fall hurts him by itself (the player's `die` is called for an enemy's hit and for a kill volume or the level's
          // bottom only), but a zone can put him back on his last safe ground, which is the very floor he should end on, and a death would do the
          // same 1.2 s later. So the drop ENDS here and is judged by where he was the tick before: no fault only on low ground far from the hollow.
          if (ev.what) {
            if (touch >= 0) touches++;
            if (ev.what !== 'unstuck' && away(before) && low(before)) return void carried++;
            return bad.note(`${what}: ${ev.what} at ${show(before)}, after ${k + 1} ticks`);
          }
          const q = p.pos;
          const { grounded, mode } = p.body;
          if (touch < 0 && (grounded || p.body.steepContact || mode !== 'air')) touch = k + 1;
          if (jump0 && !p.body.airJumpAvailable) doubles++;
          if (dash0 && !p.body.airDashAvailable) dashes++;
          if (!low(q) && q.x < W.x1 && !shoulder(q)) {
            const got = [!jump0 && p.body.airJumpAvailable ? 'the double jump' : '', !dash0 && p.body.airDashAvailable ? 'the dash' : ''].filter(Boolean).join(' and ');
            if (grounded || mode === 'ledgeHang' || got) {
              if (touch >= 0) touches++;
              highest = Math.max(highest, q.y - floor(q.z));
              return bad.note(`${what}: ${grounded ? 'on his feet' : mode === 'ledgeHang' ? 'hanging' : 'in the air'} at ${show(q)}, ${(q.y - floor(q.z)).toFixed(2)} m over the floor, after ${k + 1} ticks${got ? `, ${got} given back` : ''}`);
            }
          }
          rest = grounded && low(q) ? rest + 1 : 0;
          if (rest >= 20 && (!w.moves || a > 90)) break; // (down, and his moves are over)
        }
        if (touch >= 0) touches++;
        const q = p.pos;
        if (!low(q) && shoulder(q) && p.body.grounded) return void onShoulder++;
        if (away(q)) far++;
        // (on low ground far away he may also be swimming: the river)
        if (!low(q) || !(p.body.grounded || (away(q) && p.body.mode === 'swim'))) return bad.note(`${what}: he ends at ${show(q)}, ${(q.y - floor(q.z)).toFixed(2)} m over the floor, ${p.body.grounded ? 'on his feet' : p.body.mode}`);
        highest = Math.max(highest, q.y - floor(q.z));
      };
      for (let i = 0; i <= 36; i++)
        for (let j = 0; j <= 58; j++) {
          const [x, z] = [110 + i / 2, 549 + j / 2];
          if (hf.height(x, z) <= floor(z) + UP) continue;
          places++;
          for (const w of ways) drop(x, z, w);
        }
      console.log(`RECESS seed ${seed} d: ${places} places, ${drops} drops from at least ${clear.toFixed(2)} m, ${touches} touches, ${doubles} double jumps, ${dashes} dashes; ${far} end far from the hollow, ${onShoulder} on the natural shoulder south of it, ${carried} are put back from there; the highest he came to his feet ${highest.toFixed(2)} m over the floor; ${bad.n} faults`);
      expect(bad.texts).toEqual([]);
      expect(places).toBeGreaterThan(0);
      expect(drops).toBe(places * ways.length);
      expect(touches).toBeGreaterThan(0);
      expect(doubles).toBeGreaterThan(0);
      expect(dashes).toBeGreaterThan(0);
      expect(clear).toBeGreaterThan(DROP_FROM - 1e-6);
    }, T);

    it(`seed ${seed}: e. he runs out of it again from everywhere`, () => {
      const { sim, p, ev } = simOf(levels(seed).on);
      const hf = sim.physics.terrain;
      const bad = collector();
      let [places, runs, east] = [0, 0, -Infinity];
      for (let x = 111; x <= 122; x++)
        for (let z = 552; z <= 574; z++) {
          // (the hollow's floor: level with x 110 beside it)
          const y = hf.height(x, z);
          if (Math.abs(y - hf.height(110, z)) > 0.05) continue;
          places++;
          for (let d = 0; d < 8; d++) {
            const yaw = (d * Math.PI) / 4;
            const what = `from (${x}, ${z}) first ${deg(yaw)}`;
            p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
            ev.what = '';
            runs++;
            let put = false;
            for (let k = 0; k < 300 && !put; k++) {
              const before = { ...p.pos };
              sim.step(scriptedInput(['forward'], [], [], k < 60 ? yaw : -Math.PI / 2), FIXED_DT);
              if (k < 60) east = Math.max(east, p.pos.x);
              // (put back by the game: a fault, stuck wherever it was, or for another reason before he was out)
              if (ev.what === 'unstuck' || (ev.what && before.x >= 109)) (put = true), bad.note(`${what}: ${ev.what} at ${show(before)}, after ${k + 1} ticks`);
            }
            if (!put && p.pos.x >= 109) bad.note(`${what}: he is still at ${show(p.pos)}, ${p.body.mode}`);
          }
        }
      console.log(`RECESS seed ${seed} e: ${places} places on its floor, ${runs} runs, the farthest east he got x ${east.toFixed(1)}; ${bad.n} faults`);
      expect(bad.texts).toEqual([]);
      expect(places).toBeGreaterThan(0);
      expect(runs).toBe(places * 8);
    }, T);
  }

  it('seed 1: f. the control: a ledge in the hollow is found', () => {
    const { on } = levels(1);
    const t: TerrainData = { ...on.terrain, heights: [...on.terrain.heights] };
    const at = (x: number, z: number) => ((z - t.originZ) / t.cellSize) * t.cols + (x - t.originX) / t.cellSize;
    for (const z of [560, 562, 564]) for (const x of [114, 116]) t.heights[at(x, z)] = t.heights[at(110, z)] + 6;
    const s = standing(t);
    console.log(`RECESS seed 1 f: with a ledge 6 m up ${s.places} places to stand, the highest ${s.over.toFixed(2)} m over the floor at ${show(s.at)}; ${s.count} faults, as there must be`);
    expect(s.places).toBeGreaterThan(0);
    expect(s.count).toBeGreaterThan(0);
    expect(s.over).toBeGreaterThan(5);
  }, T);

  it('g. by itself it follows the graveyard: with that switched off nothing is cut, and the ground is the one from before', () => {
    expect(VALLEY_RECESS.on, 'as the game loads it').toBeNull();
    const was = MOURNERS.on;
    MOURNERS.on = false;
    let game: Level;
    try {
      game = buildJourney(1);
    } finally {
      MOURNERS.on = was;
    }
    expect(VALLEY_RECESS_OF.has(game)).toBe(false);
    expect(JSON.stringify(game.terrain) === JSON.stringify(levels(1).off.terrain), 'the same ground').toBe(true);
  }, T);
});
