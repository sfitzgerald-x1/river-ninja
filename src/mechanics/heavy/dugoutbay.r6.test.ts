// THE BLUE KNIGHT's BAY, row 6: THE WHOLE TRIP in one try, on level seeds 1, 2 and 3. From the maze's dead end D5 at a full sprint, north round the hump,
// through the gap, past the living knight (asleep at his post when he starts), to the find, and out the same way. He never strikes. 40 tries per level
// seed, and THE CONTROL: the same 40 without any roll.
// Taken: the game's own pickup (`Finds`: 1 m, and nothing solid between). Out: alive, with the find, 1 m beyond the end of the knight's leash and east of x -46.
import { describe, expect, it } from 'vitest';
import { distXZ, Rng } from '../../core/math';
import { Finds } from '../../game/finds';
import { DUGOUT_PIECES } from '../../world/dugout';
import { COMBAT, HEAVY, PLAYER } from '../shared/tuning';
import { bay, begin, type Bench, counts, D5, decent, DT, GAP, KNIGHT_POST, med, nearFind, ON, type Pass, say, show, T, WAY, type XZ } from './dugoutbay.testkit';

const LEVELS = [1, 2, 3];
const TRIES = 40;
const LIMIT = 60;
const OUT_X = -46;
/** before the find's stone, well inside the pickup's reach */
const AT_FIND: XZ = { x: -69, z: 648 };
const INWARD: readonly XZ[] = [...WAY].reverse().slice(1);
/** where the hump is highest on the way round it: his z here says which side he took */
const HUMP_X = -43;
/** bodies overlap: only a roll does that */
const THROUGH = 0.85;
/** m: within the reach of his cuts */
const REACH = HEAVY.sweep.radius;
/** s of standing before him that count as waiting */
const WAITED = 0.5;

interface Try {
  seed: number;
  plan: string;
  taken: boolean;
  out: boolean;
  died: boolean;
  knightLives: boolean;
  t: number;
  /** s from his first step to the find, and from there to the end */
  tIn: number;
  tOut: number;
  hearts: number;
  heartsIn: number;
  heartsBy: Record<string, number>;
  woke: boolean;
  blows: number;
  blowsBack: number;
  lost: number;
  rolls: number;
  /** the knight in the gap, the player with the find still west of him: how often, and s */
  blocks: number;
  blocked: number;
  /** nearest to him on the way back while he was still to be passed */
  before: number;
  pastIn: string[];
  pastOut: string[];
  /** his z beside the hump on the way in (on the way out the try ends before it) */
  zIn: number;
  /** within 1.2 m of the find, and yet the game did not give it to him */
  missed: boolean;
  at: string;
  knightAt: string;
  stuck: string[];
  returned: string[];
}

/** HOW HE GETS PAST HIM, each time: fed once per step with his direction (-1 in, 1 out). A pass is told when he is 0.5 m beyond him in x */
function passing(b: Bench): (dir: 1 | -1) => string | null {
  const { p, h } = b;
  let side = p.pos.x > h.pos.x ? 1 : -1, near = Infinity, rolled = false, waited = 0;
  let was: XZ = { x: p.pos.x, z: p.pos.z };
  return (dir) => {
    const dx = p.pos.x - h.pos.x, d = distXZ(p.pos, h.pos);
    const speed = Math.hypot(p.pos.x - was.x, p.pos.z - was.z) / DT;
    was = { x: p.pos.x, z: p.pos.z };
    if (side !== dir && d < 6 && speed < 1.5 && p.motor.mode !== 'hurt' && h.awareness() === 'alert') waited += DT;
    if (Math.abs(dx) <= 0.5) {
      near = Math.min(near, d);
      rolled ||= p.motor.mode === 'dodge';
      return null;
    }
    const now = dx > 0 ? 1 : -1;
    let told: string | null = null;
    if (now !== side && now === dir) {
      const how = rolled ? (near < THROUGH ? 'rolled through' : 'rolled past beside him') : 'went round';
      const where = h.pos.x < GAP.x0 ? 'in the bay' : h.pos.x < GAP.x1 ? 'in the gap' : 'before the gap';
      told = `${how}, the knight ${h.awareness() === 'alert' ? '' : 'not yet alert '}${where}${waited >= WAITED ? ', waited first' : ''}`;
    }
    if (now !== side) (side = now), (waited = 0);
    near = Infinity;
    rolled = false;
    return told;
  };
}

function run(levelSeed: number, seed: number, rolls: boolean): Try {
  const { level, knight, ground } = bay(levelSeed);
  const find = level.finds?.find((f) => f.id === DUGOUT_PIECES.find.id);
  if (!find) throw new Error('no find in the level');
  // (the same draws with and without rolls)
  const draw = new Rng(0x06ab + seed * 7919 + levelSeed * 104729);
  const delay = draw.range(0, 1.5);
  const plan = (): Pass => ({ at: draw.range(1, 3.5), side: draw.chance(0.5) ? 1 : -1, rolled: false });
  const wayIn = plan(), wayOut = plan();
  const text = (q: Pass) => `${q.at.toFixed(1)} m ${q.side > 0 ? 'north' : 'south'}`;
  const b = begin({ level, knight, ground, at: D5 });
  const { p, h, s } = b;
  const finds = new Finds([find], COMBAT.shurikenMax, 1);
  let rolled = 0;
  b.sim.events.on('dodge', (e) => void (e.id === p.id && rolled++));
  while (b.t() < delay) b.step();
  const bot = decent(b, new Rng(0x7e57 + seed * 977 + levelSeed * 15485863), { sprint: true, noRoll: !rolls });
  const pass = passing(b), t0 = b.t();
  const pastIn: string[] = [], pastOut: string[] = [];
  let next = 0, taken = false, out = false, close = false, tTaken = NaN, heartsIn = 0, blowsIn = 0;
  let blocks = 0, blocked = 0, inGap = false, before = Infinity, zIn = NaN;
  bot.pass = wayIn;
  while (b.t() < LIMIT && p.alive() && h.alive() && !out) {
    // the way, place by place: the next one as soon as he is within 1 m of its x
    if (!taken) {
      while (next < INWARD.length && p.pos.x <= INWARD[next].x + 1) next++;
      bot.goal = INWARD[next] ?? AT_FIND;
    } else {
      while (next < WAY.length - 1 && p.pos.x >= WAY[next].x - 1) next++;
      bot.goal = WAY[next];
    }
    const x = p.pos.x;
    b.step(bot.act());
    if (!taken && x > HUMP_X && p.pos.x <= HUMP_X) zIn = p.pos.z;
    if (!taken && nearFind(p)) close = true;
    if (!taken && finds.step(p, b.sim.physics, b.sim.events)) {
      taken = true;
      tTaken = b.t();
      heartsIn = s.hearts;
      blowsIn = s.blows;
      next = 0;
      bot.pass = wayOut;
    }
    const told = pass(taken ? 1 : -1);
    if (told) (taken ? pastOut : pastIn).push(told);
    if (taken && p.alive() && p.pos.x < h.pos.x) {
      before = Math.min(before, distXZ(p.pos, h.pos));
      const now = h.pos.x > GAP.x0 && h.pos.x < GAP.x1;
      if (now) blocked += DT;
      if (now && !inGap) blocks++;
      inGap = now;
    } else inGap = false;
    out = taken && p.alive() && p.pos.x > OUT_X && distXZ(p.pos, { ...KNIGHT_POST, y: 0 }) >= HEAVY.guardLeash + 1;
  }
  return {
    seed, plan: `start after ${delay.toFixed(1)} s, rolls planned in ${text(wayIn)}, out ${text(wayOut)}`,
    taken, out, died: !p.alive(), knightLives: h.alive(), t: b.t(), tIn: (taken ? tTaken : b.t()) - t0, tOut: taken ? b.t() - tTaken : NaN,
    hearts: s.hearts, heartsIn: taken ? heartsIn : s.hearts, heartsBy: s.heartsBy, woke: s.woke !== null, blows: s.blows, blowsBack: taken ? s.blows - blowsIn : 0, lost: s.lost, rolls: rolled,
    blocks, blocked, before, pastIn, pastOut, zIn, missed: close && !taken, at: show(p.pos), knightAt: show(h.pos), stuck: s.stuckPlayer, returned: s.returned,
  };
}

const num = (rs: readonly Try[], f: (r: Try) => boolean): number => rs.filter(f).length;
/** of a list that may be empty: the tries it applies to only */
const mid = (a: readonly number[], digits = 1): string => (a.length ? med(a).toFixed(digits) : 'none');
const tally = (list: readonly string[]): string => {
  const o: Record<string, number> = {};
  for (const k of list) o[k] = (o[k] ?? 0) + 1;
  return counts(o);
};
const inTheWay = (r: Try): boolean => r.blocked > 0 || r.before <= REACH;

function summary(name: string, rs: readonly Try[]): void {
  const took = rs.filter((r) => r.taken), out = rs.filter((r) => r.out), died = rs.filter((r) => r.died), shut = rs.filter((r) => r.blocks > 0);
  const by: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.heartsBy)) by[k] = (by[k] ?? 0) + v;
  say(name, `the find taken ${took.length} of ${rs.length}, out alive with it ${out.length}, died ${died.length}, time up ${num(rs, (r) => !r.out && !r.died && r.knightLives)}`);
  say(name, `hearts lost (of ${PLAYER.hearts.start}): ${med(rs.map((r) => r.hearts))} at the median, ${Math.max(...rs.map((r) => r.hearts))} at worst; before the find ${med(rs.map((r) => r.heartsIn))} at the median; each try: ${rs.map((r) => r.hearts).join(' ')}; lost to: ${counts(by)}`);
  say(name, `died at: ${died.map((r) => `${r.at}${r.taken ? ' with the find' : ''}`).join(', ') || 'nobody'}`);
  say(name, `the way in ${mid(took.map((r) => r.tIn))} s at the median (${took.length} tries), the way out ${mid(out.map((r) => r.tOut))} s (${out.length} tries)`);
  say(name, `ON THE WAY BACK the knight blocks the gap in ${shut.length} of ${took.length} tries, ${rs.reduce((a, r) => a + r.blocks, 0)} times, for ${mid(shut.map((r) => r.blocked))} s at the median of those, ${Math.max(0, ...shut.map((r) => r.blocked)).toFixed(1)} s at most; of those tries ${num(shut, (r) => r.out)} came out`);
  say(name, `past him on the way in: ${tally(rs.flatMap((r) => r.pastIn))}`);
  say(name, `past him on the way out: ${tally(rs.flatMap((r) => r.pastOut))}`);
  say(name, `the knight: alive in ${num(rs, (r) => r.knightLives)}, health lost ${Math.max(...rs.map((r) => r.lost)).toFixed(1)} at most, woke in ${num(rs, (r) => r.woke)}, struck in ${num(rs, (r) => r.blows > 0)}, on the way back in ${num(rs, (r) => r.blowsBack > 0)}; ${rs.reduce((a, r) => a + r.blows, 0)} blows begun; in the player's way back (in the gap, or within ${REACH} m before he was past) in ${num(rs, inTheWay)}`);
  const zs = rs.map((r) => r.zIn).filter((z) => !Number.isNaN(z));
  say(name, `${med(rs.map((r) => r.rolls))} rolls at the median (${Math.min(...rs.map((r) => r.rolls))} to ${Math.max(...rs.map((r) => r.rolls))}); beside the hump (x ${HUMP_X}) on the way in never south of z ${zs.length ? Math.min(...zs).toFixed(1) : '?'}; stuck ${num(rs, (r) => r.stuck.length > 0)}, put back ${num(rs, (r) => r.returned.length > 0)}, within 1.2 m of the find and not given it ${num(rs, (r) => r.missed)}`);
}
function failed(name: string, rs: readonly Try[]): void {
  for (const r of rs)
    if (!r.out)
      say(name, `try ${r.seed} NOT OUT: ${r.died ? 'died' : r.knightLives ? 'time up' : 'THE KNIGHT FELL'} at ${r.t.toFixed(1)} s, ${r.at}, the knight at ${r.knightAt}; ${r.plan}; the find ${r.taken ? `taken after ${r.tIn.toFixed(1)} s` : 'not taken'}, ${r.hearts} hearts lost (${r.heartsIn} before the find; ${counts(r.heartsBy)}), ${r.blows} blows begun, ${r.rolls} rolls, he lost ${r.lost.toFixed(0)}, blocked the gap for ${r.blocked.toFixed(1)} s; past him in: ${r.pastIn.join(' / ') || 'never'}; out: ${r.pastOut.join(' / ') || 'never'}${r.stuck.length ? `; STUCK at ${r.stuck.join(' ')}` : ''}${r.returned.length ? `; put back: ${r.returned.join(', ')}` : ''}`);
}

/** the control against the player: in how many fewer tries it comes out, and how many hearts more it loses at the median */
const worse = (rs: readonly Try[], cs: readonly Try[]) => ({ out: num(rs, (r) => r.out) - num(cs, (r) => r.out), hearts: med(cs.map((r) => r.hearts)) - med(rs.map((r) => r.hearts)) });

const done = new Map<number, { rolls: Try[]; none: Try[] }>();
describe.runIf(ON)('the blue knight’s bay, row 6: the whole trip', () => {
  for (const L of LEVELS)
    it(`level seed ${L}: the tries`, () => {
      const all = (rolls: boolean) => Array.from({ length: TRIES }, (_, i) => run(L, i + 1, rolls));
      const rs = all(true), cs = all(false);
      done.set(L, { rolls: rs, none: cs });
      for (const [name, list] of [[`r6 level ${L}`, rs], [`r6 level ${L}, the control without rolls`, cs]] as const) {
        failed(name, list);
        summary(name, list);
      }
      const w = worse(rs, cs);
      say(`r6 level ${L}`, `the control: ${w.out} fewer out (6 is clearly worse: ${w.out >= 6 ? 'YES' : 'no'}), ${w.hearts} hearts more at the median (1 is clearly worse: ${w.hearts >= 1 ? 'YES' : 'no'})`);
    }, T);

  it('all level seeds together', () => {
    const lists = [...done.values()];
    expect(lists.length, 'level seeds that ran').toBe(LEVELS.length);
    summary('r6 in all', lists.flatMap((q) => q.rolls));
    summary('r6 in all, the control without rolls', lists.flatMap((q) => q.none));
  });

  // THE BARS, after every line is out
  for (const L of LEVELS)
    it(`level seed ${L}: the bars`, () => {
      const q = done.get(L);
      if (!q) throw new Error('its tries did not run');
      const { rolls: rs, none: cs } = q;
      // the row did what it says: he never strikes, the control never rolls, the player does
      expect(Math.max(...[...rs, ...cs].map((r) => r.lost)), 'health the knight lost').toBe(0);
      expect(Math.max(...cs.map((r) => r.rolls)), 'rolls in the control').toBe(0);
      expect(num(rs, (r) => r.rolls > 0), 'tries with a roll').toBe(TRIES);
      // a knight who sleeps, never strikes or is never in the way has tested nothing
      expect(num(rs, (r) => r.woke), 'tries in which the knight woke').toBe(TRIES);
      expect(num(rs, (r) => r.blows > 0), 'tries in which he struck').toBeGreaterThan(0);
      expect(num(rs, inTheWay), 'tries in which he was in the way back').toBeGreaterThan(0);
      expect(num(rs, (r) => r.knightLives), 'the knight alive').toBe(TRIES);
      expect(num(rs, (r) => r.out), 'out alive with the find').toBeGreaterThanOrEqual(32);
      expect(med(rs.map((r) => r.hearts)), 'hearts at the median').toBeLessThanOrEqual(2);
      const w = worse(rs, cs);
      expect(w.out >= 6 || w.hearts >= 1, `the control clearly worse (${w.out} fewer out, ${w.hearts} hearts more)`).toBe(true);
    });
});
