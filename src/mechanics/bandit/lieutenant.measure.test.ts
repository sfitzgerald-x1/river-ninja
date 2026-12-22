// THE LIEUTENANT's measured fights against the lead's bars. Off unless MEASURE is set, rows separated by ';':
//   MEASURE='reader hp=90 n=60; light hp=90 n=20; spam hp=90 n=60' npx vitest run src/mechanics/bandit/lieutenant.measure.test.ts
// THE PLAYER is the real one with the real kit and the game's camera (combat/fighter.ts), the BERSERKER'S BENCH PLAYER: he waits
// for the blow and misses one warning in five. reader = he also answers a raised guard with the heavy stroke, a quarter of a
// second after he sees it; light = he never uses the heavy; spam = he only swings and never dodges.
import { describe, expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { Rng } from '../../core/math';
import { decentBot, hintFor, spamBot, type BotMaker } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, flatLevel, setupReal, spawn } from './testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const THREAT = new Set(['windup', 'attack']);
/** decentBot, with the heavy stroke at a raised guard once he has seen it for 0.25 s. */
const guardPlay = (inner: BotMaker): BotMaker => (rng) => {
  const bot = inner(rng);
  const since = new Map<number, number>();
  return (s) => {
    for (const e of s.enemies) if (e.guard !== 'deflect') since.delete(e.id);
      else if (!since.has(e.id)) since.set(e.id, s.t);
    const i = bot(s);
    const prey = s.enemies.filter((n: CharacterView) => !THREAT.has(n.anim) && s.dist(n) < 3).sort((a, b) => s.dist(a) - s.dist(b))[0];
    const pr = i.pressed as Record<string, boolean>;
    if (prey && pr.attack && prey.guard === 'deflect' && s.t - (since.get(prey.id) ?? s.t) >= 0.25) {
      pr.attack = false;
      pr.heavy = true;
    }
    return i;
  };
};
type Kind = 'reader' | 'light' | 'spam';
function fight(kind: Kind, seed: number, hearts: number, men: number, maxTime = 120) {
  const rng = new Rng(0x11e7 + seed * 977);
  const j = (x: number, z: number) => at(x + rng.range(-1, 1), 0, z + rng.range(-1, 1));
  const id = 9000 + (seed % 90) * 10;
  const w = setupReal([spawn(id, j(0, 11), Math.PI, {}, 'lieutenant'), ...[1, 2].slice(0, men).map((k) => spawn(id + k, j(k === 1 ? -3.5 : 3.5, 10), Math.PI))], j(0, 0), flatLevel(), 0, { check: false, autoRespawn: false });
  const h = w.player as unknown as { health: { hp: number; max: number } };
  h.health.max = h.health.hp = hearts;
  const foes = w.sim.actors.filter((a) => a !== w.player);
  const L = foes.find((a) => a.id === id) as unknown as LieutenantActor;
  const eye = new GameEye(w.sim.physics, w.player, 0);
  const base = decentBot(hintFor());
  const his = fighterBot({ eye, seed, physics: w.sim.physics, view: viewOf(foes), windupWithin: (v) => (v.ninjaClass === 'lieutenant' ? 4 : 3.2), notice: beforeBlow(), swords: kind === 'reader' ? guardPlay(base) : base });
  const mash = spamBot(new Rng(seed));
  const lag = seed % 4;
  const queue: ReturnType<typeof his.decide>[] = [];
  let seen = 0;
  let start: number | null = null;
  let two = 0;
  let fell: number | null = null;
  let left = 0;
  while (w.sim.time < maxTime && w.player.alive() && foes.some((a) => a.alive())) {
    const s = senseFor(w.sim, w.player, foes, w.log.slice(seen));
    seen = w.log.length;
    queue.push(kind === 'spam' ? mash(s) : his.decide(s));
    w.step(eye.see(queue.length > lag ? queue.shift()! : null));
    if (start === null && w.events('awareness', (p) => p.level === 'alert').length) start = w.sim.time;
    if (foes.filter((a) => a.alive() && a.view().anim === 'windup').length > 1) two++;
    if (fell === null && !L.alive()) {
      fell = w.sim.time;
      left = foes.filter((a) => a.alive()).length;
    }
  }
  const by = (e: { p: Record<string, unknown> }) => (e.p.attackerId === id ? (e.p.damage as number) : 0);
  const hits = w.events('hit', (p) => p.targetId === w.player.id && (p.damage as number) > 0);
  const first = (k: number) => (w.events('enemyTelegraph', (p) => p.enemyId === k)[0]?.time ?? Infinity) - (start ?? 0);
  return { died: !w.player.alive(), won: w.player.alive() && !foes.some((a) => a.alive()), t: w.sim.time - (start ?? 0), lost: hits.reduce((a, e) => a + (e.p.damage as number), 0), his: hits.reduce((a, e) => a + by(e), 0), two, fell: (fell ?? w.sim.time) - (start ?? 0), left, men: [1, 2].slice(0, men).map((k) => first(id + k)), ...L.stats };
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
function row(spec: string): string {
  const [kind, ...rest] = spec.trim().split(/\s+/);
  const o = Object.fromEntries(rest.map((x) => x.split('='))) as Record<string, string | undefined>;
  (LIEUTENANT as { hp: number }).hp = Number(o.hp ?? 90);
  const n = Number(o.n ?? 60);
  const men = Number(o.men ?? 2);
  const rs = Array.from({ length: n }, (_, k) => fight(kind as Kind, k + 1, Number(o.hearts ?? 5), men));
  const early = rs.filter((r) => r.men.every((t) => t <= 10)).length;
  return `[row] ${spec} | won ${rs.filter((r) => r.won).length} died ${rs.filter((r) => r.died).length} out of time ${rs.filter((r) => !r.won && !r.died).length} of ${n} | hearts lost median ${med(rs.map((r) => r.lost))} most ${Math.max(...rs.map((r) => r.lost))} (his ${(rs.reduce((a, r) => a + r.his, 0) / n).toFixed(1)} a fight) | fight ${med(rs.map((r) => r.t)).toFixed(1)} s (${Math.min(...rs.map((r) => r.t)).toFixed(0)}-${Math.max(...rs.map((r) => r.t)).toFixed(0)}), he falls at ${med(rs.map((r) => r.fell)).toFixed(1)} s with ${(rs.reduce((a, r) => a + r.left, 0) / n).toFixed(1)} men left | guards median ${med(rs.map((r) => r.guards))}, twice or more in ${rs.filter((r) => r.guards >= 2).length}; broken ${(rs.reduce((a, r) => a + r.breaks, 0) / n).toFixed(1)}, bounces ${(rs.reduce((a, r) => a + r.bounces, 0) / n).toFixed(1)}, reaps ${(rs.reduce((a, r) => a + r.reaps, 0) / n).toFixed(1)}, swings ${(rs.reduce((a, r) => a + r.swings, 0) / n).toFixed(1)} | both men within 10 s in ${early} | steps with two warnings ${rs.reduce((a, r) => a + r.two, 0)}`;
}
describe('the lieutenant, measured', () => {
  it.runIf(!!env.MEASURE)('rows', () => {
    for (const spec of env.MEASURE!.split(';')) console.log(row(spec));
    expect(true).toBe(true);
  }, 0);
});
