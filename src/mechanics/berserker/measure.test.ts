// THE BERSERKER's measured fights against the lead's bars (2026-12-22). Off unless MEASURE is set:
//   MEASURE='duel hp=190 chop=1; pair hearts=5 n=80' npx vitest run src/mechanics/berserker/measure.test.ts
// The player is the real one with the real combat kit and the game's camera (combat/fighter.ts): sword and roll only, he
// waits for the blow, and misses one reaction in five. He knows WHEN each blow lands (a rush after its run, a chop
// after its leap) and rolls aside from those two, through the combo. He walks in from the arena's start; everyone begins unaware.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, Rng } from '../../core/math';
import { spamBot } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { ARENA_START, arenaLevel, arenaSpawns, type ArenaName } from './arena';
import { BERSERKER, isBerserker } from './index';
import { setup, type World } from './testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** 'skilled' = the fighter who misses nothing; 'spam' mashes and never dodges; 'bait' = the fighter, but as he springs
 *  back to rush, the player runs to stand before a trunk or wall in the rush's reach and steps aside there. */
type BotKind = 'fighter' | 'spam' | 'skilled' | 'bait';
interface Row {
  arena: ArenaName;
  spawns: EnemySpawn[];
  hearts: number;
}
const blade = (id: number, x: number, z: number): EnemySpawn => ({ id, kind: 'ninja', pos: { x, y: 0, z }, yaw: Math.PI, groupId: 71 });
const ROWS: Record<string, Row> = {
  duel: { arena: 'duel', spawns: arenaSpawns('duel'), hearts: 4 },
  court: { arena: 'court', spawns: arenaSpawns('court'), hearts: 4 },
  court3: { arena: 'court3', spawns: arenaSpawns('court3'), hearts: 4 },
  /** Him beside two reds: no level asks for it (in the village he stands alone). */
  reds: { arena: 'yard', spawns: [arenaSpawns('yard')[0], blade(721, -4, 4), blade(722, 4, 4)], hearts: 5 },
  pair: { arena: 'hall', spawns: arenaSpawns('hall'), hearts: 7 },
};

/** Where to stand to have a solid right behind him on the line of an announced rush, if he can still get there. */
function baitSpot(w: World, foes: Actor[]): { x: number; z: number } | null {
  // from the moment he springs back (a person sees it), and through the rush's warning
  const b = foes.filter(isBerserker).find((a) => a.alive() && (a.view().telegraph === 'rush' || a.view().anim === 'jump' || a.view().anim === 'fall'));
  if (!b) return null;
  const set = b.view().telegraph === 'rush'; // his line is all but fixed now
  const p = w.player.pos;
  let best: { x: number; z: number } | null = null;
  let bestD = set ? 5 : 9;
  for (const sd of w.sim.level.solids) {
    if (sd.box.max.y - sd.box.min.y < 1.5) continue;
    // the face he would meet: the solid's nearest point to the line's middle
    const c = { x: Math.max(sd.box.min.x, Math.min(sd.box.max.x, p.x)), z: Math.max(sd.box.min.z, Math.min(sd.box.max.z, p.z)) };
    const l = Math.hypot(b.pos.x - c.x, b.pos.z - c.z);
    if (l < 3 || l > BERSERKER.rush.maxDistance - 0.5) continue;
    if (set && Math.abs(angleDiff(b.yaw, Math.atan2(c.x - b.pos.x, c.z - b.pos.z))) > 0.45) continue;
    const q = { x: c.x + ((b.pos.x - c.x) / l) * 1.1, z: c.z + ((b.pos.z - c.z) / l) * 1.1 };
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

function fight(row: Row, bot: BotKind, seed: number, berserk = false, maxTime = 120) {
  const rng = new Rng(0xbe2 + seed * 977);
  const jitter = (p: { x: number; y: number; z: number }, r: number) => ({ x: p.x + rng.range(-r, r), y: p.y, z: p.z + rng.range(-r, r) });
  const w = setup(row.spawns.map((s) => ({ ...s, id: s.id + (seed % 90) * 100, pos: jitter(s.pos, 1) })), jitter(ARENA_START[row.arena], 1), arenaLevel(row.arena, []), { real: true, hearts: row.hearts, powers: berserk ? ['berserk'] : [] });
  const foes = w.sim.actors.filter((a) => a !== w.player);
  const eye = new GameEye(w.sim.physics, w.player, 0);
  const swords = spamBot(new Rng(seed));
  const aside = beforeBlow(0.15, 'left');
  const through = beforeBlow();
  const his = fighterBot({
    eye,
    seed,
    physics: w.sim.physics,
    view: viewOf(foes),
    windupWithin: (v) => (v.ninjaClass === 'berserker' ? 12 : 3.2),
    // the blow's own time: a chop lands after its leap; a rush after its run (its strike stays open that long)
    blowAt: ({ view, shownAt, duration, distance }) => shownAt + duration + (view.telegraph === 'slam' ? BERSERKER.chop.flight : view.telegraph === 'rush' ? Math.max(0, distance - 0.9) / BERSERKER.rush.speed : 0),
    notice: (k) => {
      const b = foes.find((a) => a.id === k.id);
      const v = b?.view();
      if (v?.telegraph === 'slash') return through(k);
      if (v?.telegraph !== 'rush' && v?.anim !== 'rush') return aside(k);
      // a rush: he judges it by where they both are NOW (he may be running at him)
      const d = Math.max(0, Math.hypot(k.enemy.pos.x - k.him.pos.x, k.enemy.pos.z - k.him.pos.z) - 0.9);
      return { at: Math.max(k.shownAt + 0.25, Math.max(k.t, k.shownAt + BERSERKER.rush.telegraph) + d / BERSERKER.rush.speed - 0.15 + (k.u * 2 - 1) * 0.04), way: 'left' };
    },
    ...(bot === 'skilled' ? { miss: 0 } : {}),
  });
  const lag = bot === 'skilled' ? 0 : seed % 4;
  const queue: ReturnType<typeof his.decide>[] = [];
  let seenLog = 0;
  // his health lost in each opening, by what opened it, and outside every opening
  const openings: Record<string, number[]> = {};
  let outside = 0;
  let sprung = 0; // his health lost from a spring back until his next wind-up
  const sprang = new Map<number, number>();
  const live = new Map<number, { key: string; sum: number }>();
  const lastHp = new Map<number, number>();
  const watch = () => {
    for (const b of foes.filter(isBerserker)) {
      const d = b.debug();
      const took = (lastHp.get(b.id) ?? b.maxHp()) - b.hp();
      lastHp.set(b.id, b.hp());
      if (b.stats.springs > (sprang.get(b.id) ?? 0) && d.action !== 'tell') sprung += took;
      else sprang.set(b.id, b.stats.springs);
      const key = d.action === 'stun' ? 'wall' : d.action === 'recover' ? (d.attack ?? 'combo') : null;
      const o = live.get(b.id);
      if (o) o.sum += took;
      else if (!key) outside += took;
      if (o && o.key !== key) {
        (openings[o.key] ??= []).push(o.sum);
        live.delete(b.id);
      }
      if (key && !live.has(b.id)) live.set(b.id, { key, sum: o ? 0 : took });
    }
  };
  let trace = 0;
  let raged = false;
  let start: number | null = null;
  while (w.sim.time < maxTime && w.player.alive() && foes.some((a) => a.alive())) {
    const s = senseFor(w.sim, w.player, foes, w.log.slice(seenLog));
    seenLog = w.log.length;
    let input = bot === 'spam' ? swords(s) : his.decide(s);
    const to = bot === 'bait' && !input?.pressed.dodge ? baitSpot(w, foes) : null;
    if (to) input = s.aim({ x: to.x, y: w.player.pos.y + 1, z: to.z }, Math.hypot(to.x - w.player.pos.x, to.z - w.player.pos.z) > 0.4 ? ['forward'] : []);
    // with the Bandit King's power he uses it once, as he first comes within reach
    if (berserk && !raged && foes.some((a) => a.alive() && Math.hypot(a.pos.x - w.player.pos.x, a.pos.z - w.player.pos.z) < 3)) {
      raged = true;
      input = scriptedInput([], ['ability1'], [], eye.cam.yaw);
    }
    queue.push(input);
    w.step(eye.see(queue.length > lag ? queue.shift()! : null));
    watch();
    for (const a of w.sim.actors.filter((x) => x === w.player || foes.includes(x))) for (const v of [a.pos.x, a.pos.y, a.pos.z, a === w.player ? w.player.health.hp : foes.filter(isBerserker).find((b) => b === a)?.hp() ?? 0]) trace = (Math.imul(trace, 31) + Math.round(v * 1e6)) | 0;
    if (start === null && w.events('awareness', (p) => p.level === 'alert').length) start = w.sim.time;
  }
  const bs = foes.filter(isBerserker);
  const sum = (k: 'rush' | 'chop' | 'combo' | 'wallStuns' | 'springs' | 'shortGround' | 'shortFar') => bs.reduce((n, b) => n + b.stats[k], 0);
  const by: Record<string, number> = {};
  const blows: { t: number; id: number; what: string }[] = [];
  for (const e of w.events('hit', (p) => p.targetId === w.player.id && (p.damage as number) > 0)) {
    const a = foes.find((x) => x.id === e.p.attackerId);
    const what = !a || !isBerserker(a) ? 'other' : e.p.kind === 'enemyRush' ? 'rush' : e.p.heavy ? 'chop' : 'combo';
    by[what] = (by[what] ?? 0) + (e.p.damage as number);
    blows.push({ t: e.time, id: e.p.attackerId as number, what });
  }
  const why: Record<string, number> = {};
  for (const k of his.strikes) if (k.why) why[k.why] = (why[k.why] ?? 0) + 1;
  return { seed, won: w.player.alive() && !foes.some((a) => a.alive()), died: !w.player.alive(), lost: Object.values(by).reduce((a, b) => a + b, 0), t: w.sim.time - (start ?? 0), rush: sum('rush'), chop: sum('chop'), combo: sum('combo'), stuns: sum('wallStuns'), springs: sum('springs'), shortGround: sum('shortGround'), shortFar: sum('shortFar'), trace, by, why, openings, outside, sprung, blows, tells: w.events('enemyTelegraph').length, seen: his.strikes.length, leads: his.strikes.filter((k) => k.askedAt !== null).map((k) => k.landsAt - k.askedAt!), waits: his.strikes.filter((k) => k.askedAt !== null).map((k) => k.askedAt! - k.shownAt) };
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
const add = (rs: Record<string, number>[]) => rs.reduce<Record<string, number>>((o, r) => (Object.entries(r).forEach(([k, v]) => (o[k] = (o[k] ?? 0) + v)), o), {});

/** One row: `duel hp=190 chop=1 guard=0.5 pace=0.8,1.2 spring=6 twice=never rec=1.4 hearts=4 bot=spam n=40`; what it leaves out is the game's. */
const BASE = { hp: BERSERKER.hp as number, guard: BERSERKER.guardedTakenMul as number, chop: BERSERKER.chop.damage as number, lo: BERSERKER.decideMin as number, hi: BERSERKER.decideMax as number, spring: BERSERKER.springBack as number, twice: BERSERKER.neverTwice as boolean, rec: BERSERKER.rush.recover as number, lock: BERSERKER.rush.lock as number, turn: BERSERKER.rush.turnRate as number };
function measure(spec: string): string {
  const [name, ...rest] = spec.trim().split(/\s+/);
  const o = Object.fromEntries(rest.map((x) => x.split('='))) as Record<string, string | undefined>;
  const table = BERSERKER as unknown as { hp: number; guardedTakenMul: number; chop: { damage: number }; decideMin: number; decideMax: number; springBack: number; neverTwice: boolean; rush: { recover: number; lock: number; turnRate: number } };
  table.hp = Number(o.hp ?? BASE.hp);
  table.guardedTakenMul = Number(o.guard ?? BASE.guard);
  table.chop.damage = Number(o.chop ?? BASE.chop);
  [table.decideMin, table.decideMax] = o.pace ? o.pace.split(',').map(Number) : [BASE.lo, BASE.hi];
  table.springBack = Number(o.spring ?? BASE.spring);
  table.neverTwice = o.twice ? o.twice === 'never' : BASE.twice;
  table.rush.recover = Number(o.rec ?? BASE.rec);
  table.rush.lock = Number(o.lock ?? BASE.lock);
  table.rush.turnRate = Number(o.turn ?? BASE.turn);
  const row = { ...ROWS[name], ...(o.hearts ? { hearts: Number(o.hearts) } : {}) };
  const n = Number(o.n ?? 60);
  const rs = Array.from({ length: n }, (_, k) => fight(row, (o.bot ?? 'fighter') as BotKind, k + 1, o.power === 'berserk'));
  const m = (k: 'rush' | 'chop' | 'combo' | 'stuns' | 'springs') => (rs.reduce((a, r) => a + r[k], 0) / n).toFixed(1);
  const lost = rs.map((r) => r.lost);
  const share = (x: number) => `${((100 * x) / table.hp).toFixed(0)}%`;
  const opened = ['wall', 'chop', 'combo', 'rush'].map((k) => {
    const v = rs.flatMap((r) => r.openings[k] ?? []);
    return `${k} ${v.length ? `${med(v).toFixed(0)}=${share(med(v))} (most ${share(Math.max(...v))})` : '-'}`;
  });
  return (
    `[row] ${spec} | died ${rs.filter((r) => r.died).length}/${n}${rs.some((r) => !r.won && !r.died) ? ` TIMED OUT ${rs.filter((r) => !r.won && !r.died).length}` : ''} | lost median ${med(lost)} worst ${Math.max(...lost)} unhurt ${lost.filter((x) => x === 0).length} | ` +
    `${med(rs.map((r) => r.t)).toFixed(1)} s (${Math.min(...rs.map((r) => r.t)).toFixed(1)}-${Math.max(...rs.map((r) => r.t)).toFixed(1)}) | rush ${m('rush')} chop ${m('chop')} combo ${m('combo')} stuns ${m('stuns')} springs ${m('springs')} | ` +
    `one opening: ${opened.join(', ')}; outside ${(rs.reduce((a, r) => a + r.outside, 0) / n).toFixed(0)}, after a spring ${(rs.reduce((a, r) => a + r.sprung, 0) / Math.max(1, rs.reduce((a, r) => a + r.springs, 0))).toFixed(0)} each | hearts by ${JSON.stringify(add(rs.map((r) => r.by)))} | sees ${rs.reduce((a, r) => a + r.seen, 0)}/${rs.reduce((a, r) => a + r.tells, 0)}, ${JSON.stringify(add(rs.map((r) => r.why)))} | ${deaths(rs)}`
  );
}

/** `trace duel n=60 flag=mustReach`: each fight without and with that rush switch, compared step by step (every body's place and health). */
function traces(spec: string): string {
  const [name, ...rest] = spec.trim().split(/\s+/);
  const o = Object.fromEntries(rest.map((x) => x.split('='))) as Record<string, string | undefined>;
  const flag = o.flag === 'springToo' ? 'springToo' : 'mustReach';
  const table = BERSERKER.rush as unknown as Record<string, boolean>;
  const set = table[flag];
  const row = { ...ROWS[name], ...(o.hearts ? { hearts: Number(o.hearts) } : {}) };
  const n = Number(o.n ?? 60);
  let same = 0;
  let ground = 0;
  let far = 0;
  const odd: number[] = [];
  for (let k = 1; k <= n; k++) {
    table[flag] = false;
    const was = fight(row, (o.bot ?? 'fighter') as BotKind, k);
    table[flag] = true;
    const now = fight(row, (o.bot ?? 'fighter') as BotKind, k);
    ground += now.shortGround;
    far += now.shortFar;
    if (was.trace === now.trace) same++;
    else if (now.shortGround + now.shortFar === 0) odd.push(k);
  }
  table[flag] = set;
  return `[trace] ${spec} | identical ${same}/${n} | rushes passed up: ${ground} for the ground, ${far} at a player just past a full lane's end | differ with none passed up: ${odd.length ? odd.join(',') : 'none'}`;
}

/** What killed him: the blows of each lost fight, and the shortest gap between blows of two different enemies in any fight. */
function deaths(rs: ReturnType<typeof fight>[]): string {
  let gap = Infinity;
  for (const r of rs) for (let i = 1; i < r.blows.length; i++) if (r.blows[i].id !== r.blows[i - 1].id) gap = Math.min(gap, r.blows[i].t - r.blows[i - 1].t);
  const each = rs.filter((r) => r.died).slice(0, 6).map((r) => `#${r.seed}: ${r.blows.map((b, i) => `${b.what}${b.id % 100}${i ? `+${(b.t - r.blows[i - 1].t).toFixed(1)}` : ''}`).join(' ')}`);
  return `shortest gap between two enemies' blows ${gap === Infinity ? '-' : gap.toFixed(2) + ' s'}${each.length ? `; lost fights ${each.join(' / ')}` : ''}`;
}

describe('measured fights', () => {
  it.runIf(env.MEASURE)('the rows', () => {
    const broken: string[] = [];
    for (const spec of (env.MEASURE ?? '').split(';').filter((x) => x.trim())) {
      try {
        console.log(spec.trim().startsWith('trace ') ? traces(spec.trim().slice(6)) : measure(spec));
      } catch (e) {
        broken.push(`${spec}: ${(e as Error).message}`);
        console.log(`[row] ${spec} | BROKEN ${(e as Error).message}`);
      }
    }
    expect(broken).toEqual([]);
  }, 7_200_000);
});
