// Test-only: the ronin's measured fights with the combat coder's shared fighter (combat/fighter.ts: the game's camera, one
// reaction in five missed). Nothing in the game imports this file.
import type { AbilityId, CharacterView, EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { arena, flatLevel, solid } from '../archer/testkit';
import { box3, type Vec3 } from '../../core/math';
import { decentBot, hintFor, spamBot, type BotMaker } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf, type Notice } from '../combat/fighter';
import { WANDERER, WANDERER_ROW, WandererActor } from './index';

/** His own clearing (12 × 16 m) with trunks at its edge. */
export function clearing(): Level {
  const trunk = (x: number, z: number) => solid(box3(x - 0.35, 0, z - 0.35, x + 0.35, 7, z + 0.35), 'wood', { tag: 'trunk', shape: 'cylinder' });
  const out = [];
  for (let z = -8; z <= 8; z += 2.5) out.push(trunk(-6.4, z), trunk(6.4, z + 1));
  for (let x = -5; x <= 5; x += 2.5) out.push(trunk(x, -8.6), trunk(x + 1, 8.6));
  return flatLevel(out);
}

/** The heavy button into a raised guard (what the key hint teaches); everything else is `inner`'s. */
export const guardBreaker =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    return (s) => {
      const i = bot(s);
      const near = s.enemies.reduce<CharacterView | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
      const pr = i.pressed as Record<string, boolean>;
      if (near && pr.attack && near.guard === 'deflect') {
        pr.attack = i.down.attack = false;
        pr.heavy = i.down.heavy = true;
      }
      return i;
    };
  };

export type Fighter = 'reader' | 'lights' | 'masher';
export interface FightOptions {
  seed: number;
  scene: 'alone' | 'reds';
  hearts: number;
  /** hearts already lost at the start */
  down?: number;
  powers?: AbilityId[];
  who: Fighter;
  hp: number;
  slash: number;
  way?: Parameters<typeof beforeBlow>[1];
  seconds?: number;
}
export interface FightRow {
  won: boolean;
  died: boolean;
  time: number;
  lost: number;
  blocks: number;
  /** of the player's blows that met him, the share he blocked */
  blockRate: number;
  breaks: number;
  heavies: number;
  draws: number;
  /** draws whose opening was hit at least once */
  punished: number;
  drawHits: number;
  cuts: number;
  thrown: number;
  thrownHits: number;
  openings: number[];
}

export function fight(o: FightOptions): FightRow {
  Object.assign(WANDERER_ROW, { hp: o.hp, drawDamage: o.slash });
  const turn = o.seed * 2.399963;
  const jitter = { x: Math.sin(turn) * 1.5, z: Math.cos(turn) };
  const start: Vec3 = { x: jitter.x, y: 0.01, z: -5.5 };
  const S = (id: number, cls: 'wanderer' | 'blade', x: number, z: number): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: { x, y: 0, z }, yaw: Math.PI, groupId: 9 });
  const w = arena(o.scene === 'alone' ? [S(50, 'wanderer', 0, 5 + jitter.z)] : [S(50, 'wanderer', 0, 6), S(61, 'blade', -3, 4.5), S(62, 'blade', 3, 4.5)], start, { level: clearing() });
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  health.max = o.hearts;
  health.hp = o.hearts - (o.down ?? 0);
  const begin = health.hp;
  for (const a of o.powers ?? []) w.player.grantAbility?.(a);
  const r = w.enemies[0] as WandererActor;
  w.run(0.1);
  w.alertAll();
  const eye = new GameEye(w.sim.physics, w.player, 0);
  // the cut: he waits for the blow. The draw: he answers the LANE, which shows once his line is fixed, 0.25 s ± 0.04 later —
  // not a guess from where the settle began (he keeps walking meanwhile, so the blade arrives sooner than that)
  const cut = beforeBlow(0.15, 'in');
  const notice: Notice = o.who === 'masher' ? () => null : (k) => (k.enemy.anim === 'windup' && rushing(k.id) ? { at: k.shownAt + WANDERER.draw.lockAt + 0.25 + (k.u * 2 - 1) * 0.04, way: o.way ?? 'left' } : cut(k));
  const rushing = (id: number) => id === r.id && (r.debug().action === 'drawTell' || r.debug().action === 'lunge');
  const swords = o.who === 'masher' ? spamBot : o.who === 'lights' ? decentBot(hintFor()) : guardBreaker(decentBot(hintFor()));
  const bot = fighterBot({
    eye, seed: o.seed, physics: w.sim.physics, view: viewOf(w.enemies), notice, swords,
    windupWithin: (v) => (v.ninjaClass === 'wanderer' && v.telegraph === 'rush' ? 12 : 3.2),
    blowAt: (k) => (k.view.telegraph === 'rush' ? k.shownAt + k.duration + (k.distance - 1) / 26 : k.shownAt + k.duration),
  });
  const row: FightRow = { won: false, died: false, time: 0, lost: 0, blocks: 0, blockRate: 0, breaks: 0, heavies: 0, draws: 0, punished: 0, drawHits: 0, cuts: 0, thrown: 0, thrownHits: 0, openings: [] };
  let seen = w.log.length;
  let landed = 0;
  let hitThisOpening = false;
  const t0 = w.sim.time;
  while (w.sim.time - t0 < (o.seconds ?? 90)) {
    const events = w.log.slice(seen);
    seen = w.log.length;
    for (const e of events) {
      const p = e.p as { targetId?: number; attackerId?: number; kind?: string; guard?: boolean; damage?: number; ownerId?: number; style?: string };
      if (e.type === 'swipe' && p.ownerId === w.player.id && p.style === 'heavy') row.heavies++;
      if (e.type === 'hit' && p.targetId === r.id) {
        landed++;
        if (r.debug().action === 'spent' && !hitThisOpening) {
          hitThisOpening = true;
          row.punished++;
        }
      }
      if (e.type === 'hit' && p.targetId === w.player.id && p.attackerId === r.id && (p.damage ?? 0) > 0) {
        if (p.kind === 'enemyRush') row.drawHits++;
        if (p.kind === 'enemyShuriken') row.thrownHits++;
      }
    }
    if (r.debug().action !== 'spent') hitThisOpening = false;
    if (!w.player.alive()) {
      row.died = true;
      break;
    }
    if (w.enemies.every((e) => !e.alive())) {
      row.won = true;
      break;
    }
    // the recovery of his cut keeps the 'attack' pose; to the player's eye it is a recovery
    const sense = senseFor(w.sim, w.player, w.enemies, events);
    sense.enemies = sense.enemies.map((v) => (v.ninjaClass === 'wanderer' && v.attackPhase === 'recovery' ? { ...v, anim: 'recover' as const } : v));
    const input = eye.see(bot.decide(sense));
    w.sim.step(input, FIXED_DT);
  }
  row.time = w.sim.time - t0;
  row.lost = begin - Math.max(0, w.player.hp());
  row.blocks = r.stats.blocks;
  row.blockRate = r.stats.blocks / Math.max(1, r.stats.blocks + landed);
  row.breaks = r.stats.breaks;
  row.draws = r.stats.draws;
  row.cuts = r.stats.cuts;
  row.thrown = r.stats.throws;
  row.openings = r.stats.openings;
  return row;
}

const at = (xs: number[], q: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : NaN);
export function summary(name: string, rows: FightRow[]): string {
  const n = rows.length;
  const sum = (f: (r: FightRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const per = (f: (r: FightRow) => number) => (sum(f) / n).toFixed(1);
  const times = rows.filter((r) => r.won).map((r) => r.time);
  const open = rows.flatMap((r) => r.openings);
  return `${name.padEnd(44)} deaths ${sum((r) => +r.died)}/${n} won ${sum((r) => +r.won)} · lost median ${at(rows.map((r) => r.lost), 0.5)} worst ${at(rows.map((r) => r.lost), 1)} · win time median ${at(times, 0.5).toFixed(0)} (${at(times, 0.1).toFixed(0)}–${at(times, 0.9).toFixed(0)}) s · per fight: draws ${per((r) => r.draws)} (hit him ${per((r) => r.drawHits)}, punished ${per((r) => r.punished)}) cuts ${per((r) => r.cuts)} blocks ${per((r) => r.blocks)} = ${((100 * sum((r) => r.blockRate)) / n).toFixed(0)} % breaks ${per((r) => r.breaks)} heavies ${per((r) => r.heavies)} throws ${per((r) => r.thrown)} (landed ${per((r) => r.thrownHits)}) · openings median ${at(open, 0.5).toFixed(2)} s (${at(open, 0.1).toFixed(2)}–${at(open, 0.9).toFixed(2)})`;
}
