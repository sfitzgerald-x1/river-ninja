// A FALL IS A WALL, on the level the game ships (`buildJourney(1)`): the real player, started in the water under every waterfall there is
// (`Level.falls`), never gets up its face to its crest. He has the powers he can have won by then (`powersAt`) and every move that displaces him
// (`MOVES`: jumps, double jumps, dashes, wall runs, wall kicks, grabs and climbs, spins, and Berserk, Fire and Phase once won).
//  - THE 11.5 m FALL BESIDE THE HOLLOW RONIN's EXIT IS THE WATCH's WATERFALL: one record, its lip on the row z 538, closed by the rock face
//    `watch-cliff` just behind the water. It has a row of its own, so it cannot drop out of the list unseen.
//  - UP is over the channel at the crest's height, less 0.5 m: upstream of the lip in any mode, or held up just before it.
//    A try that first climbs the BANK beside the water past half the drop is another way up, no climb of the face: counted apart and printed.
//  - A STEP IS NO WALL: a fall no higher than one airtime's lift (`LOCAL.liftCap`, 4.5 m) he simply jumps. Those are named in `STEPS`,
//    tried and printed, not judged. A low fall that is not named there fails, so no wall can shrink into a step.
//  - THE RULE BITES: the same tries on the same fall broken on purpose, its crest lowered or a climbable rock set before it, do get him up.
// Same inputs on every run: seeded, counted in ticks, a new game for each try.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type AbilityId, type Action, type Fall, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, boxesOverlap, Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld, riverSample } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer, LOCAL } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { MOVES } from '../valleyMoves.testkit';
import { longForm } from './mode';
import { WATCH_V2_TAGS } from './watchV2';

vi.setConfig({ testTimeout: 600_000, hookTimeout: 600_000 });
/** tries of each move at each fall, and the ticks each lasts */
const TRIES = longForm() ? 12 : 3;
const TICKS = 300;
/** ticks he floats before a try: his double jump and dash come back after 0.5 s of calm water */
const SETTLE = 40;
/** m: what one airtime lifts him at most */
const STEP = LOCAL.liftCap;
const STEPS = [
  { name: "the Bandit King's creek cascade", x: 14.7, z: -104 }, // 2.6 m, its lip at y 6.0
  { name: "the mill brook's drop", x: 9.5, z: 121 }, // 1.8 m, its lip at y 23.2
];

type Move = (typeof MOVES)[string];
const FIRE: Record<string, Move> = {
  'jump + fire': (k) => {
    const pressed: Action[] = k % 70 === 0 || k % 70 === 22 ? ['jump'] : k % 70 === 12 ? ['ability2'] : [];
    return { down: ['forward', 'sprint', 'jump'], pressed };
  },
};
const movesWith = (has: readonly AbilityId[]): [string, Move][] =>
  Object.entries({ ...MOVES, ...(has.includes('fire') ? FIRE : {}) }).filter(([name]) => (has.includes('phase') || !name.includes('phase')) && (has.includes('berserk') || !name.includes('berserk')));

const POWER = { banditKing: 'berserk', dragonEmpress: 'fire', hollowRonin: 'phase' } as const;
/** the powers won south of a fall: each boss whose fort's middle he has passed */
function powersAt(level: Level, f: Fall): AbilityId[] {
  return (Object.keys(POWER) as (keyof typeof POWER)[]).filter((boss) => {
    const id = level.spawns.enemies.find((e) => e.boss === boss)?.id;
    const fort = level.forts.find((q) => q.bossSpawnId === id);
    if (id === undefined || !fort) throw new Error(`no fort of ${boss}`);
    return (fort.bounds.min.z + fort.bounds.max.z) / 2 < f.lip.z;
  }).map((boss) => POWER[boss]);
}

/** m upstream of the lip, and m to the side of the fall's middle */
const along = (f: Fall, p: { x: number; z: number }) => -((p.x - f.lip.x) * f.dir.x + (p.z - f.lip.z) * f.dir.z);
const across = (f: Fall, p: { x: number; z: number }) => Math.abs(-(p.x - f.lip.x) * f.dir.z + (p.z - f.lip.z) * f.dir.x);
const xz = (f: Fall, up: number, side: number) => ({ x: f.lip.x - f.dir.x * up - f.dir.z * side, z: f.lip.z - f.dir.z * up + f.dir.x * side });
const at = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const named = (f: Fall) => `the ${f.drop.toFixed(1)} m fall at ${at(f.lip)}`;

const HELD: readonly string[] = ['ledgeHang', 'climb', 'mantle', 'swim'];
function isUp(f: Fall, p: Vec3, held: boolean): boolean {
  const a = along(f, p);
  return p.y >= f.lip.y - 0.5 && across(f, p) <= f.halfWidth + 1.5 && a <= 12 && (a >= 0.5 || (held && a >= -1.2));
}

/** where he can start: in the pool's own water, 2 to 9 m out from the fall's foot */
function pool(ph: PhysicsWorld, f: Fall): Vec3[] {
  const out: Vec3[] = [];
  for (const d of [2, 3.5, 5, 7, 9])
    for (const s of [0, -0.7, 0.7, -0.35, 0.35]) {
      const x = f.foot.x + f.dir.x * d - f.dir.z * s * f.halfWidth, z = f.foot.z + f.dir.z * d + f.dir.x * s * f.halfWidth;
      const w = ph.waterAt(x, z);
      if (!w || Math.abs(w.surfaceY - f.foot.y) > 1) continue;
      const y = Math.max(w.surfaceY - 0.6, ph.terrainHeight(x, z) + 0.02);
      if (ph.isFree(box3(x - 0.35, y, z - 0.35, x + 0.35, y + 1.7, z + 0.35))) out.push({ x, y, z });
    }
  return out;
}

interface Survey { tries: number; climbs: string[]; byBank: string[]; setBack: number; dry: number; peak: number; peakBy: string }
/** every move, `TRIES` times each, from the water under `f` */
function survey(level: Level, f: Fall, has: readonly AbilityId[]): Survey {
  const bare: Level = { ...level, spawns: { ...level.spawns, enemies: [] } };
  const starts = pool(new PhysicsWorld(bare), f);
  if (!starts.length) throw new Error(`${named(f)}: no water to start in`);
  const out: Survey = { tries: 0, climbs: [], byBank: [], setBack: 0, dry: 0, peak: -Infinity, peakBy: '' };
  movesWith(has).forEach(([name, move], m) => {
    for (let n = 0; n < TRIES; n++) {
      out.tries++;
      const rng = new Rng(7717 + m * 1009 + n * 97);
      const from = starts[(m + n * 7) % starts.length];
      const sim = new Sim(bare);
      const { combat } = createCombatKit();
      for (const id of has) combat.ab.grant(id);
      const aim = xz(f, 8, rng.range(-1, 1) * f.halfWidth);
      const heading = (p: Vec3) => Math.atan2(aim.x - p.x, aim.z - p.z);
      const p = createPlayer({ spawn: { ...from }, yaw: heading(from), combat, maxHp: 999 });
      sim.add(p);
      let back = false;
      sim.events.on('playerReturned', () => { back = true; });
      for (let k = 0; k < SETTLE && !back; k++) sim.step(emptyInput(), FIXED_DT);
      const w = sim.physics.waterAt(p.pos.x, p.pos.z);
      if (!back && !(w && p.pos.y < w.surfaceY)) out.dry++;
      let bank = false;
      for (let k = 0; k < TICKS && !back; k++) {
        const go = move(k, { rng, side: n % 2 ? 1 : -1, grounded: p.motor.grounded, vy: p.vel.y, swim: p.motor.mode === 'swim' });
        sim.step(inp({ yaw: heading(p.pos) + (go.yaw ?? 0), down: go.down, pressed: go.pressed }), FIXED_DT);
        if (back) break;
        const held = p.motor.grounded || HELD.includes(p.motor.mode);
        if (p.pos.y < f.foot.y + 1) bank = false;
        else if (held && across(f, p.pos) > f.halfWidth + 1.5 && p.pos.y > f.foot.y + f.drop / 2) bank = true;
        const how = `${name}, try ${n}, from ${at(from)}: tick ${k}, ${p.motor.mode} at ${at(p.pos)}`;
        if (across(f, p.pos) <= f.halfWidth + 1.5 && !bank && p.pos.y - f.foot.y > out.peak) (out.peak = p.pos.y - f.foot.y), (out.peakBy = how);
        if (isUp(f, p.pos, held)) {
          (bank ? out.byBank : out.climbs).push(how);
          break;
        }
      }
      if (back) out.setBack++;
    }
  });
  return out;
}
const told = (f: Fall, has: readonly AbilityId[], s: Survey) =>
  `${named(f)}, ${has.join(' + ') || 'no power'}: up its face ${s.climbs.length} of ${s.tries}, by the bank ${s.byBank.length}, set back by the water ${s.setBack}; highest ${s.peak.toFixed(2)} m over the pool (${s.peakBy})` +
  [...s.climbs.slice(0, 4).map((c) => `\n    UP: ${c}`), ...s.byBank.slice(0, 2).map((c) => `\n    by the bank: ${c}`)].join('');

describe('a fall is a wall (the finished journey, seed 1; the real player from the water below)', () => {
  let level: Level;
  let watch: Fall;
  const isWatch = (f: Fall) => Math.abs(f.lip.z - 538) < 2 && f.lip.x > 66 && f.lip.x < 92;
  beforeAll(() => {
    level = buildJourney(1);
    watch = level.falls!.find(isWatch)!;
  });

  it("the fall beside the Hollow Ronin's exit is the Watch's: 11.5 m, closed behind the water, and every power is won there", () => {
    expect(level.falls!.filter(isWatch)).toHaveLength(1);
    expect(Math.abs(watch.lip.y - watch.foot.y - 11.5), `${named(watch)}: not 11.5 m`).toBeLessThan(0.6);
    const cliff = level.solids.filter((s) => s.tag === WATCH_V2_TAGS.cliff);
    expect(cliff).toHaveLength(1);
    expect(cliff[0].climbable).toBe(false);
    expect(cliff[0].box.max.y).toBeGreaterThan(watch.lip.y + 20);
    expect(powersAt(level, watch)).toEqual(['berserk', 'fire', 'phase']);
  });

  it("nobody gets up the Watch's fall", () => {
    const has = powersAt(level, watch);
    const s = survey(level, watch, has);
    console.log(`A FALL IS A WALL: ${told(watch, has, s)}`);
    expect(s.dry, 'tries that did not begin in the water').toBe(0);
    expect(s.climbs).toEqual([]);
  });

  it('nobody gets up any other waterfall', () => {
    const bad: string[] = [];
    const rows: string[] = [];
    for (const f of level.falls!.filter((q) => !isWatch(q))) {
      const has = powersAt(level, f);
      const s = survey(level, f, has);
      const step = STEPS.find((q) => Math.hypot(q.x - f.lip.x, q.z - f.lip.z) < 4);
      const low = f.drop <= STEP;
      rows.push(`${told(f, has, s)}${low ? `\n    A STEP, not judged: ${step?.name ?? 'NOT NAMED'}` : ''}`);
      if (s.dry) bad.push(`${named(f)}: ${s.dry} of ${s.tries} tries did not begin in the water`);
      if (low && !step) bad.push(`${named(f)}: no higher than a jump, and not one of the named steps`);
      if (!low) bad.push(...s.climbs.map((c) => `${named(f)}: ${c}`));
    }
    console.log(`A FALL IS A WALL, the other ${rows.length}:\n  ${rows.join('\n  ')}`);
    expect(rows.length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });

  describe("the rule bites: the same tries on the Watch's fall, broken on purpose", () => {
    /** the box over the channel, `a0` … `a1` m upstream of the lip and `side` m to either side (the fall faces along z) */
    const channel = (a0: number, a1: number, side: number, y0: number, y1: number): Box3 => {
      expect(Math.abs(watch.dir.x), 'the fall faces along z').toBeLessThan(1e-6);
      const [p, q] = [xz(watch, a0, -side), xz(watch, a1, side)];
      return box3(Math.min(p.x, q.x), y0, Math.min(p.z, q.z), Math.max(p.x, q.x), y1, Math.max(p.z, q.z));
    };

    it('its crest lowered to 2 m over the pool, the way behind it open: he gets up', () => {
      const crest = watch.foot.y + 2;
      const open = channel(-0.5, 14, watch.halfWidth + 2, crest, 1000);
      const t = level.terrain;
      const heights = Array.from(t.heights);
      for (let r = 0; r < t.rows; r++)
        for (let c = 0; c < t.cols; c++) {
          const [x, z] = [t.originX + c * t.cellSize, t.originZ + r * t.cellSize];
          if (x >= open.min.x && x <= open.max.x && z >= open.min.z && z <= open.max.z) heights[r * t.cols + c] = crest;
        }
      const above = [6, 8, 10, 12].map((a) => xz(watch, a, 0));
      const broken: Level = {
        ...level,
        terrain: { ...t, heights },
        solids: level.solids.filter((s) => !boxesOverlap(s.box, open)),
        zones: level.zones.filter((q) => (q.kind !== 'deepWater' && q.kind !== 'killVolume') || !boxesOverlap(q.box, open)),
        // (the upper river would stand deep over the lowered bed, and he would swim up through it)
        rivers: level.rivers.filter((r) => !above.some((p) => { const s = riverSample(r, p.x, p.z); return !!s && s.dist <= s.halfWidth && s.surfaceY > crest; })),
      };
      const f: Fall = { ...watch, lip: { ...watch.lip, y: crest }, drop: 2 };
      const s = survey(broken, f, powersAt(level, watch));
      console.log(`THE RULE BITES, crest lowered: ${told(f, powersAt(level, watch), s)}`);
      expect(s.climbs.length).toBeGreaterThan(0);
    });

    it('a climbable rock before the water, up to the crest, the cliff still behind it: he gets up', () => {
      const id = Math.max(...level.solids.map((s) => s.id)) + 1;
      const rock = channel(-2.5, 0.2, watch.halfWidth, watch.foot.y - 4, watch.lip.y);
      const broken: Level = { ...level, solids: [...level.solids, { id, box: rock, material: 'rock', climbable: true, tag: 'broken-fall' }] };
      const s = survey(broken, watch, powersAt(level, watch));
      console.log(`THE RULE BITES, a climbable rock: ${told(watch, powersAt(level, watch), s)}`);
      expect(s.climbs.length).toBeGreaterThan(0);
    });
  });
});
