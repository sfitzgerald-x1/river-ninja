// THE SAKURA MAZE'S TWO NAMED EXCEPTIONS in the world's rules, and what makes each of them safe:
//  - the Fort shrine has 1.5 m of open ground at ONE place (`SHRINE_OPEN_AT`), 3 m anywhere else;
//  - four pieces of the two gates' masonry are slide-off tops wider than 1.5 m (`SLIDE_TOP_ALLOWLIST`), only while the King's wall stands along
//    their middle; and the real player, let go on them on both sides of it, finds no foothold and no rest, and the game never has to put him back.
// Seeds 1 to 3; the drops on seed 1.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildJourney } from '../ascent/journey';
import { shrineResumeProblems } from '../ascent/validate';
import { capDrops, capStops, realPlayer } from '../realTries.testkit';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { SHRINE, waterDistance } from '../shrines';
import { capExitProblems, SLIDE_TOP_ALLOWLIST, slideTopProblems } from '../slideTop';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from './sakuraMaze';

const T = 1_800_000;
const R = 0.35; // (half his footprint)
function built(seed: number, on: boolean): Level {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = on;
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
}
const text = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const isGate = (s: Solid) => s.tag === 'sakura-toll-wall' || s.tag === 'sakura-water-wall';
const entry = (name: string) => SLIDE_TOP_ALLOWLIST.find((a) => a.name === name)!;
const BOULDER = "the round boulder by the bandit lieutenant's camp, seed 1";
/** the four wide pieces: by the entries that allow them */
const wide = (level: Level): Solid[] => level.solids.filter((s) => ["the sakura maze's toll gate", "the sakura maze's water gate"].some((n) => entry(n).is(s, level)));

for (const seed of [1, 2, 3])
  describe(`the sakura maze's exceptions, seed ${seed}`, () => {
    let level: Level, off: Level;
    beforeAll(() => { level = built(seed, true); off = built(seed, false); }, T);
    const shrine = (l: Level) => l.checkpoints.find((c) => c.shrine && c.name === 'Fort shrine')!;
    /** what the rule says of the Fort shrine alone, standing at (x, z) */
    const says = (l: Level, x = shrine(l).pos.x, z = shrine(l).pos.z, more: Solid[] = []) => {
      const y = new PhysicsWorld(l).terrainHeight(x, z) + 0.02;
      return shrineResumeProblems({ ...l, solids: [...l.solids, ...more], checkpoints: [{ ...shrine(l), pos: { x, y, z } }] });
    };

    it('the Fort shrine: 1.5 m of open ground where the maze puts it, 3 m anywhere else', () => {
      const { x, z } = shrine(level).pos;
      expect([x, z]).toEqual([...S.shrines.fort]);
      const water = waterDistance(level, x, z);
      console.log(`SAKURA RULES seed ${seed}: the Fort shrine at (${x}, ${z}): ${(S.toll.x0 - x).toFixed(4)} m from the toll gate, ${water.toFixed(2)} m from the water (at least ${SHRINE.waterClear})`);
      expect(water).toBeGreaterThanOrEqual(SHRINE.waterClear);
      expect(says(level)).toEqual([]);
      const near = (dx: number) => says(level, x + dx, z).filter((q) => q.includes('not on open ground')).join('\n');
      expect(near(0.5), '0.5 m nearer to the wall').toMatch(/\('sakura-toll-wall'\) 1\.00 m away \(≥ 3\)/);
      expect(near(0.08), 'still at its place, but under 1.5 m').toMatch(/\('sakura-toll-wall'\) 1\.42 m away \(≥ 1\.5\)/);
      // (the same name, on the other side of the same wall)
      // (… the maze's trees left out: one may stand nearer than the wall there)
      const bare: Level = { ...level, solids: level.solids.filter((q) => q.tag !== 'trunk') };
      expect(says(bare, S.toll.x1 + 1.6, z).join('\n')).toMatch(/not on open ground[^\n]*\('sakura-toll-wall'\) 1\.60 m away \(≥ 3\)/);
    }, T);

    it('with the maze off nothing changes: the shrine passes at the bridge head, and 1.6 m is not enough there', () => {
      const { x, z } = shrine(off).pos;
      expect([x, z]).toEqual([35, -145]);
      expect(says(off)).toEqual([]);
      const y = shrine(off).pos.y, wall: Solid = { id: 990001, box: box3(x + 1.6, y - 1, z - 1, x + 2.6, y + 3, z + 1), material: 'stone', tag: 'test-wall' };
      expect(says(off, x, z, [wall]).join('\n')).toMatch(/not on open ground[^\n]*\('test-wall'\) 1\.60 m away \(≥ 3\)/);
      expect(wide(off)).toEqual([]);
    }, T);

    /** the solid a report names */
    const named = (l: Level, report: string) => l.solids.find((s) => s.id === Number(report.match(/solid (\d+)/)?.[1]));
    /** what the maze itself has built */
    const ofMaze = (s?: Solid) => !!s && (/^(king-wall|sakura-|camp-watch-|cave-)/.test(s.tag ?? '') || (s.tag === 'trunk' && s.slideTop === true));

    it('the toll gate’s entry is for three pieces, the water gate’s for one; the rules for slide-off tops name nothing the maze has built', () => {
      const [toll, water] = ["the sakura maze's toll gate", "the sakura maze's water gate"].map((n) => level.solids.filter((s) => entry(n).is(s, level)));
      expect(toll.map((s) => s.tag)).toEqual(['sakura-toll-wall', 'sakura-toll-wall', 'sakura-toll-wall']);
      expect(water.map((s) => s.tag)).toEqual(['sakura-water-wall']);
      const tops = slideTopProblems(level), exits = capExitProblems(level, new PhysicsWorld(level));
      console.log(`SAKURA RULES seed ${seed}: slideTopProblems ${tops.length}: ${tops.join(' | ') || 'none'}; capExitProblems ${exits.length}: ${exits.join(' | ') || 'none'}`);
      expect([...tops, ...exits].filter((q) => ofMaze(named(level, q)))).toEqual([]);
    }, T);

    // (a row of its own: these are the valley's boulders, no part of the exceptions, but the maze gives them the flag (`finishSakuraMaze`, `perch`))
    it('… nor a boulder the maze has made a slide-off top', () => {
      const rocks = level.solids.filter((s) => s.tag === 'rock' && s.slideTop);
      console.log(`SAKURA RULES seed ${seed}: boulders with the flag: ${rocks.map((s) => `${s.id}, ${(s.box.max.x - s.box.min.x).toFixed(2)} m across`).join('; ') || 'none'}`);
      expect([...slideTopProblems(level), ...capExitProblems(level, new PhysicsWorld(level))].filter((q) => rocks.includes(named(level, q)!))).toEqual([]);
    }, T);

    if (seed === 1) it('the wide boulder by the lieutenant’s camp: the entry is for that one stone; wider, elsewhere or half a metre on it is reported; and it sheds him from everywhere', () => {
      const is = (q: Solid) => entry(BOULDER).is(q, level), mine = level.solids.filter((q) => SLIDE_TOP_ALLOWLIST.some((e) => e.name === BOULDER && e.is(q, level)));
      expect(mine.map((q) => q.tag)).toEqual(['rock']);
      const [s] = mine, { min, max } = s.box, c = { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 };
      const as = (o: { dx?: number; dz?: number; r?: number }): Solid => { const r = o.r ?? (max.x - min.x) / 2, x = c.x + (o.dx ?? 0), z = c.z + (o.dz ?? 0); return { ...s, box: box3(x - r, min.y, z - r, x + r, max.y, z + r) }; };
      expect(is(as({}))).toBe(true);
      for (const [name, q] of [['1.9 m across', as({ r: 0.95 })], ['half a metre on', as({ dx: 0.5 })], ['20 m on', as({ dz: 20 })], ['climbable', { ...s, climbable: true }], ['no slide-off top', { ...s, slideTop: false }]] as [string, Solid][]) expect(is(q), name).toBe(false);
      for (const q of [as({ r: 0.95 }), as({ dx: 0.5 })]) expect(slideTopProblems({ ...level, solids: level.solids.map((w) => (w === s ? q : w)) }).filter((t) => t.includes(`solid ${s.id} `))).toHaveLength(1);
      // (the shared drop test; and the control: the same stone without the flag, on which he comes to stand)
      const drops = (l: Level) => {
        const sim = new Sim(l), top = (q: Vec3) => q.y > max.y - 0.05 && Math.hypot(q.x - c.x, q.z - c.z) < 0.86 + 0.36 && q.y > sim.physics.terrainHeight(q.x, q.z) + 0.35;
        return capDrops(sim, realPlayer(sim).p, [s.box], 4, top, { grid: 0.2 });
      };
      const r = drops(level), bare = new Sim({ ...level, solids: level.solids.map((w) => (w === s ? { ...s, slideTop: false } : w)) }), { p: q } = realPlayer(bare, { x: c.x, y: max.y + 1.2, z: c.z });
      for (let k = 0; k < 3 / FIXED_DT; k++) bare.step(emptyInput(), FIXED_DT);
      console.log(`SAKURA RULES the boulder: ${r.drops} drops, ${r.touched} touched it, ${r.moves} air moves, put back ${r.rescued} times; faults ${r.faults.length}; without the flag he stands at y ${q.pos.y.toFixed(2)} (its top ${max.y.toFixed(2)})`);
      expect(r.touched).toBeGreaterThan(50);
      expect(r.faults.slice(0, 10)).toEqual([]);
      expect(r.rescued).toBe(0);
      expect(q.pos.y).toBeCloseTo(max.y, 1);
      expect(q.body.grounded).toBe(true);
    }, T);

    it('without the King’s wall on them the four are reported again', () => {
      const four = wide(level).map((s) => s.id), bare: Level = { ...level, solids: level.solids.filter((s) => s.tag !== 'king-wall') };
      expect(four).toHaveLength(4);
      expect(wide(bare)).toEqual([]);
      const told = slideTopProblems(bare).filter((q) => { const s = named(bare, q); return !!s && isGate(s); });
      console.log(`SAKURA RULES seed ${seed}, no King's wall: ${told.join(' | ')}`);
      expect(told.map((q) => named(bare, q)!.id).sort()).toEqual([...four].sort());
    }, T);
  });

describe('the real player let go on the four wide tops, seed 1', () => {
  let level: Level, sim: Sim, p: ReturnType<typeof realPlayer>['p'], four: Solid[], stones: Solid[], returned: string[], stops: ReturnType<typeof capStops>;
  beforeAll(() => {
    level = built(1, true);
    sim = new Sim(level); // (nobody else in it, and the toll gate's bar is not down: it stands under the arch, no part of a top)
    p = realPlayer(sim).p;
    four = wide(level);
    stones = level.solids.filter((s) => isGate(s) || s.tag === 'king-wall');
    stops = capStops(sim, p);
    returned = [];
    sim.events.on('playerReturned', (e) => { returned.push(`${e.reason}, to ${text(e.pos)}`); });
  }, T);
  /** on a stone of the gates or the wall, or hanging from one (his feet then up to 2.2 m under its top), and not on the ground beside it */
  const held = (q: Vec3) => q.y > sim.physics.terrainHeight(q.x, q.z) + 0.35 && stones.some(({ box: b }) => q.x > b.min.x - 0.8 && q.x < b.max.x + 0.8 && q.z > b.min.z - 0.8 && q.z < b.max.z + 0.8 && q.y > b.max.y - 2.2);
  /** some part of him would be in the King's wall */
  const underWall = (q: { x: number; z: number }) => stones.some(({ tag, box: b }) => tag === 'king-wall' && q.x > b.min.x - R && q.x < b.max.x + R && q.z > b.min.z - R && q.z < b.max.z + R);

  /** one fall, both air moves spent (or, with `keep`, his: `input` then learns how many ticks ago he touched a slide-off top, -1 before), until he is on the ground or in the water: where, how, and what is wrong with it; null: the game did not leave him where he was put */
  const letGo = (at: Vec3, input: (tick: number, since: number) => InputState, keep = false): { end: Vec3; how: string; bad: string; touched: boolean } | null => {
    p.respawn(at, sim.context(emptyInput(), FIXED_DT));
    if (Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z) > 0.02) return null;
    p.body.airJumpAvailable = p.body.airDashAvailable = keep;
    const before = returned.length;
    let since = -1;
    stops();
    let bad = '', still = 0, mark = { ...p.pos };
    for (let k = 0; k < 6 / FIXED_DT; k++) {
      sim.step(input(k, since), FIXED_DT);
      since = since >= 0 ? since + 1 : stops().length ? 0 : -1;
      const touched = since >= 0;
      const feet = p.body.grounded || p.body.mode === 'ledgeHang', swims = p.body.mode === 'swim';
      if (returned.length > before) return { end: { ...p.pos }, how: 'put back', bad: `put back: ${returned[before]}`, touched };
      if (feet && (held(p.pos) || !p.body.grounded)) bad ||= `${p.body.grounded ? 'on his feet' : 'hanging'} at ${text(p.pos)}`;
      else if (feet || swims) return { end: { ...p.pos }, how: swims ? 'swims' : 'on the ground', bad, touched };
      else if (!keep && (p.body.airJumpAvailable || p.body.airDashAvailable)) bad ||= `a spent air move given back at ${text(p.pos)}`;
      // (in the air and yet not falling: wedged)
      if (Math.hypot(p.pos.x - mark.x, p.pos.y - mark.y, p.pos.z - mark.z) < 0.03) still++;
      else (still = 0), (mark = { ...p.pos });
      if (still * FIXED_DT > 0.5) bad ||= `held for half a second at ${text(p.pos)}`;
    }
    return { end: { ...p.pos }, how: p.body.mode, bad: bad || `not down after 6 s: ${text(p.pos)}`, touched: since >= 0 };
  };

  it('all over them, on both sides of the wall (`capDrops`): no foothold, no rest, never put back', () => {
    // (each piece as its two shoulders, so that each side has to be landed on by itself)
    const sides = four.flatMap(({ tag, box: b }) => {
      const w = stones.find((q) => q.tag === 'king-wall' && Math.abs(q.box.min.y - b.max.y) < 1e-3 && q.box.min.x < b.max.x && q.box.max.x > b.min.x && q.box.min.z < b.max.z && q.box.max.z > b.min.z)!.box;
      return tag === 'sakura-toll-wall'
        ? [box3(b.min.x, b.min.y, b.min.z, w.min.x, b.max.y, b.max.z), box3(w.max.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z)]
        : [box3(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, w.min.z), box3(b.min.x, b.min.y, w.max.z, b.max.x, b.max.y, b.max.z)];
    });
    expect(sides).toHaveLength(8);
    const before = returned.length, r = capDrops(sim, p, sides, 5, held, { grid: 0.3, skip: underWall });
    console.log(`SAKURA TOPS: ${r.drops} drops, ${r.touched} touch a top, ${r.unplaced} without a clear start, ${r.moves} air moves, ${r.doubles} double jumps; ${r.footholds.length} footholds, ${r.rescued} put back; highest rest ${text(r.rest)}; faults ${r.faults.length}${r.elsewhere.length ? `; stuck elsewhere: ${r.elsewhere.slice(0, 4).join('; ')}` : ''}`);
    for (const q of r.pieces) console.log(`SAKURA TOPS x ${q.box.min.x} to ${q.box.max.x}, z ${q.box.min.z} to ${q.box.max.z}: ${q.drops} drops, ${q.hits} land on it first, off it by ${JSON.stringify(q.sides)}`);
    expect(r.faults.slice(0, 20)).toEqual([]);
    expect(r.footholds).toEqual([]);
    expect(returned.slice(before)).toEqual([]); // (by a zone too, not only when stuck)
    expect(r.touched / r.drops).toBeGreaterThan(0.9);
  }, T);

  it('the inner corners, where the toll gate’s thick masonry meets the thin wall: 40 drops within 0.6 m of each', () => {
    const t = S.toll, wall = stones.find((q) => q.tag === 'king-wall' && Math.abs(q.box.min.y - t.top) < 1e-3 && q.box.min.z < t.open[0] && q.box.max.z > t.open[1])!.box, bad: string[] = [];
    for (const cz of t.wall) for (const [cx, out] of [[wall.min.x, -1], [wall.max.x, 1]]) {
      const ends = new Map<string, number>(), here: string[] = [];
      let [n, touching] = [0, 0];
      // (as near the wall as his body lets him, and from over the masonry to clear of it)
      for (const dx of [0.36, 0.42, 0.48, 0.54]) for (let k = 0; k < 10; k++) {
        const at = { x: cx + out * dx, y: t.top + 1.2, z: cz + Math.sqrt(0.59 ** 2 - dx ** 2) * ((k * 2) / 9 - 1) };
        const turn = n++ % 3, yaw = (Math.floor(n / 3) % 8) * (Math.PI / 4), what = ['no input', `towards ${((yaw * 180) / Math.PI).toFixed(0)}°`, 'attack pressed'][turn];
        if (at.z + R > t.wall[0] && at.z - R < t.wall[1]) touching++;
        const f = letGo(at, (i) => (turn === 0 ? emptyInput() : turn === 1 ? scriptedInput(['forward', 'sprint'], [], [], yaw) : scriptedInput(i % 20 < 3 ? ['attack'] : [], i % 20 === 0 ? ['attack'] : [], i % 20 === 3 ? ['attack'] : [])));
        if (!f) { here.push(`${text(at)}: moved by the game before he fell`); continue; }
        const key = `${f.how} at y ${f.end.y.toFixed(0)}`;
        ends.set(key, (ends.get(key) ?? 0) + 1);
        if (f.bad) here.push(`${text(at)}, ${what}: ${f.bad}`);
      }
      console.log(`SAKURA CORNER (${cx}, ${cz}): ${n} drops, ${touching} of them over the masonry; ${[...ends].map(([k, m]) => `${k} ×${m}`).join(', ')}; faults ${here.length}${here.length ? `: ${here.slice(0, 5).join('; ')}` : ''}`);
      expect(n).toBe(40);
      bad.push(...here);
    }
    expect(bad).toEqual([]);
  }, T);

  it('… and with his double jump unspent, pressed right after the touch, in eight directions (World Construction)', () => {
    const t = S.toll, wall = stones.find((q) => q.tag === 'king-wall' && Math.abs(q.box.min.y - t.top) < 1e-3 && q.box.min.z < t.open[0] && q.box.max.z > t.open[1])!.box, bad: string[] = [];
    let [n, touched] = [0, 0];
    for (const cz of t.wall) for (const [cx, out] of [[wall.min.x, -1], [wall.max.x, 1]]) for (const dx of [0.38, 0.5]) for (const wait of [1, 5, 10]) for (let k = 0; k < 8; k++) {
      const yaw = k * (Math.PI / 4), at = { x: cx + out * dx, y: t.top + 1.2, z: cz + (cz === t.wall[0] ? 0.2 : -0.2) };
      const f = letGo(at, (_, since) => (since < 0 ? emptyInput() : scriptedInput(['forward', 'sprint', ...(since >= wait && since < wait + 18 ? ['jump' as const] : [])], since === wait ? ['jump'] : [], [], yaw)), true);
      n++;
      if (f?.touched) touched++;
      if (!f || f.bad) bad.push(`${text(at)}, ${wait} ticks after the touch, towards ${k * 45}°: ${f ? f.bad : 'moved by the game before he fell'}`);
    }
    console.log(`SAKURA CORNERS, the double jump kept: ${n} falls, ${touched} touched the masonry; faults ${bad.length}${bad.length ? `: ${bad.slice(0, 6).join('; ')}` : ''}`);
    expect(touched, 'he really touches it').toBeGreaterThan(n / 2);
    expect(bad).toEqual([]);
  }, T);

  it('off the water gate he comes down free, into the stream or beside it: where, and how deep it is there (printed)', () => {
    const w = S.water, bad: string[] = [];
    for (const [side, z] of [['the stream’s side he comes from', w.z0 + 0.375], ['the King’s side', w.z1 - 0.375]] as const) {
      const ends: string[] = [], deep: number[] = [];
      for (let x = w.open[0] + 0.1; x < w.open[1]; x += 0.5) {
        const f = letGo({ x, y: w.top + 1.2, z }, () => emptyInput());
        if (!f) { bad.push(`(${x.toFixed(1)}, ${z}): moved by the game before he fell`); continue; }
        const depth = sim.physics.waterAt(f.end.x, f.end.z)?.depth ?? 0;
        deep.push(depth);
        ends.push(`${text(f.end)} ${f.how}, ${depth ? `water ${depth.toFixed(2)} m` : 'dry'}`);
        if (f.bad) bad.push(`(${x.toFixed(1)}, ${z}): ${f.bad}`);
      }
      console.log(`SAKURA WATER GATE, ${side}: ${ends.length} falls, water ${Math.min(...deep).toFixed(2)} to ${Math.max(...deep).toFixed(2)} m deep: ${ends.join('; ')}`);
    }
    const ids = new Set(four.map((s) => s.id)), exits = capExitProblems(level, sim.physics).filter((q) => ids.has(Number(q.match(/solid (\d+)/)?.[1])));
    console.log(`SAKURA WATER GATE: capExitProblems on the four tops: ${exits.join(' | ') || 'nothing'}`); // (asserted above, on every seed)
    expect(bad).toEqual([]);
  }, T);
});
