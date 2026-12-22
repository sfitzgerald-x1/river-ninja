// THE LIEUTENANT's measured fights against the lead's bars. Off unless MEASURE is set, rows separated by ';':
//   MEASURE='reader hp=90 n=60; light hp=90 n=20; spam hp=90 n=60' npx vitest run src/mechanics/bandit/lieutenant.measure.test.ts
// THE PLAYER is the real one with the real kit and the game's camera (combat/fighter.ts), the BERSERKER'S BENCH PLAYER: he waits
// for the blow and misses one warning in five. reader = he also answers a raised guard with the heavy stroke, a quarter of a
// second after he sees it; light = he never uses the heavy; spam = he only swings and never dodges.
import { describe, expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { Rng } from '../../core/math';
import { backKiterBot, decentBot, heavyMashBot, hintFor, kiteBot, mixedMashBot, slideLoopBot, spamBot, sprintLoopBot, sprintMashBot, type BotMaker } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { COMBAT } from '../shared/tuning';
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
/** Ways of fighting him without reading him, from the shared bench. */
const CHEAP = { spam: spamBot, sprintmash: sprintMashBot, heavymash: heavyMashBot, mixedmash: mixedMashBot, sprintloop: sprintLoopBot, slideloop: slideLoopBot, backkite: backKiterBot, throwkite: kiteBot } as const;
type Kind = 'reader' | 'light' | keyof typeof CHEAP;
function fight(kind: Kind, seed: number, hearts: number, men: number, maxTime = 120) {
  const rng = new Rng(0x11e7 + seed * 977);
  const j = (x: number, z: number) => at(x + rng.range(-1, 1), 0, z + rng.range(-1, 1));
  const id = 9000 + (seed % 90) * 10;
  const w = setupReal([spawn(id, j(0, 11), Math.PI, {}, 'lieutenant'), ...[1, 2].slice(0, men).map((k) => spawn(id + k, j(k === 1 ? -3.5 : 3.5, 10), Math.PI))], j(0, 0), flatLevel(), 0, { check: false, autoRespawn: false });
  const h = w.player as unknown as { health: { hp: number; max: number } };
  h.health.max = h.health.hp = hearts;
  if (hearts === 4) (h.health as unknown as { heal(n: number): void }).heal = () => {}; // THE MAZE'S KIT: no heart ever comes back in a fight
  const foes = w.sim.actors.filter((a) => a !== w.player);
  const L = foes.find((a) => a.id === id) as unknown as LieutenantActor;
  const eye = new GameEye(w.sim.physics, w.player, 0);
  const base = decentBot(hintFor());
  const his = fighterBot({ eye, seed, physics: w.sim.physics, view: viewOf(foes), windupWithin: (v) => (v.ninjaClass === 'lieutenant' ? 4 : 3.2), notice: beforeBlow(), swords: kind === 'reader' ? guardPlay(base) : base });
  const mash = kind in CHEAP ? CHEAP[kind as keyof typeof CHEAP](new Rng(seed)) : null;
  const lag = seed % 4;
  const queue: ReturnType<typeof his.decide>[] = [];
  let seen = 0;
  let start: number | null = null;
  let two = 0;
  let fell: number | null = null;
  let left = 0;
  const went: Record<string, number> = {};
  let hp: number = LIEUTENANT.hp;
  while (w.sim.time < maxTime && w.player.alive() && foes.some((a) => a.alive())) {
    const s = senseFor(w.sim, w.player, foes, w.log.slice(seen));
    seen = w.log.length;
    queue.push(mash ? mash(s) : his.decide(s));
    const p = L as unknown as { action: string; reaping: boolean };
    const state = L.guardLevel() === 'deflect' ? 'guard' : L.guardBroken() ? 'broken' : p.action === 'none' ? 'free' : `${p.reaping ? 'reap ' : ''}${p.action}`;
    const mark = w.log.length;
    w.step(eye.see(queue.length > lag ? queue.shift()! : null));
    if (L.hp() < hp) {
      const how = w.log.slice(mark).some((e) => e.type === 'hit' && e.p.targetId === id && e.p.kind === 'finisher') ? 'FINISHER' : state;
      went[how] = (went[how] ?? 0) + hp - L.hp();
      hp = L.hp();
    }
    if (start === null && w.events('awareness', (p) => p.level === 'alert').length) start = w.sim.time;
    if (foes.filter((a) => a.alive() && a.view().anim === 'windup').length > 1) two++;
    if (fell === null && !L.alive()) {
      fell = w.sim.time;
      left = foes.filter((a) => a.alive()).length;
    }
  }
  const by = (e: { p: Record<string, unknown> }) => (e.p.attackerId === id ? (e.p.damage as number) : 0);
  const hits = w.events('hit', (p) => p.targetId === w.player.id && (p.damage as number) > 0);
  // whose blow each was: his by the warning before it
  const blows = { swing: 0, reap: 0, men: 0 };
  for (const e of hits) {
    if (e.p.attackerId !== id) blows.men++;
    else blows[w.events('enemyTelegraph', (p) => p.enemyId === id).filter((q) => q.time <= e.time + 1e-9).pop()?.p.kind === 'sweep' ? 'reap' : 'swing']++;
  }
  const first = (k: number) => (w.events('enemyTelegraph', (p) => p.enemyId === k)[0]?.time ?? Infinity) - (start ?? 0);
  return { died: !w.player.alive(), won: w.player.alive() && !foes.some((a) => a.alive()), t: w.sim.time - (start ?? 0), lost: hits.reduce((a, e) => a + (e.p.damage as number), 0), his: hits.reduce((a, e) => a + by(e), 0), two, fell: (fell ?? w.sim.time) - (start ?? 0), left, men: [1, 2].slice(0, men).map((k) => first(id + k)), ...L.stats, went, blows };
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
function row(spec: string): string {
  const [kind, ...rest] = spec.trim().split(/\s+/);
  const o = Object.fromEntries(rest.map((x) => x.split('='))) as Record<string, string | undefined>;
  const T = LIEUTENANT as unknown as { hp: number; finishHpFrac: number; opensWithReap: boolean; reapChance: number; drawnAny: boolean; answers: boolean; menFirst: number; yieldMen: number; guard: { stagger: number; again: number } };
  T.hp = Number(o.hp ?? 90);
  T.finishHpFrac = Number(o.fin ?? 0.5);
  T.opensWithReap = o.open === '1';
  T.reapChance = Number(o.p ?? 0.5);
  T.drawnAny = o.any === '1';
  T.answers = o.ans === '1';
  T.menFirst = Number(o.first ?? 0);
  T.guard.stagger = Number(o.stag ?? 1.4);
  T.guard.again = Number(o.again ?? 0.5);
  T.yieldMen = Number(o.yield ?? 2.2);
  const n = Number(o.n ?? 60);
  // hearts=4 is the player the maze meets (user, 2026-12-22): 4 hearts, 3 shurikens, no power, no healing. Else main's kit.
  (COMBAT as { shurikenMax: number }).shurikenMax = Number(o.hearts ?? 5) === 4 ? 3 : 5;
  const men = Number(o.men ?? 2);
  const rs = Array.from({ length: n }, (_, k) => fight(kind as Kind, k + 1, Number(o.hearts ?? 5), men));
  const went = rs.reduce<Record<string, number>>((a, r) => (Object.entries(r.went).forEach(([k, v]) => (a[k] = (a[k] ?? 0) + v / n)), a), {});
  const early = rs.filter((r) => r.men.every((t) => t <= 10)).length;
  return `[row] ${spec} | won ${rs.filter((r) => r.won).length} died ${rs.filter((r) => r.died).length} out of time ${rs.filter((r) => !r.won && !r.died).length} of ${n} | hearts lost median ${med(rs.map((r) => r.lost))} most ${Math.max(...rs.map((r) => r.lost))} (his ${(rs.reduce((a, r) => a + r.his, 0) / n).toFixed(1)} a fight) | fight ${med(rs.map((r) => r.t)).toFixed(1)} s (${Math.min(...rs.map((r) => r.t)).toFixed(0)}-${Math.max(...rs.map((r) => r.t)).toFixed(0)}), he falls at ${med(rs.map((r) => r.fell)).toFixed(1)} s with ${(rs.reduce((a, r) => a + r.left, 0) / n).toFixed(1)} men left | guards median ${med(rs.map((r) => r.guards))}, twice or more in ${rs.filter((r) => r.guards >= 2).length}; broken ${(rs.reduce((a, r) => a + r.breaks, 0) / n).toFixed(1)}, bounces ${(rs.reduce((a, r) => a + r.bounces, 0) / n).toFixed(1)}, reaps ${(rs.reduce((a, r) => a + r.reaps, 0) / n).toFixed(1)} (seen in ${rs.filter((r) => r.reaps > 0).length}), swings ${(rs.reduce((a, r) => a + r.swings, 0) / n).toFixed(1)} | blows a fight: his swing ${(rs.reduce((a, r) => a + r.blows.swing, 0) / n).toFixed(2)}, his reap ${(rs.reduce((a, r) => a + r.blows.reap, 0) / n).toFixed(2)}, his men ${(rs.reduce((a, r) => a + r.blows.men, 0) / n).toFixed(2)} | both men within 10 s in ${early} | steps with two warnings ${rs.reduce((a, r) => a + r.two, 0)} | his health went: ${Object.entries(went).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')}`;
}
describe('the lieutenant, measured', () => {
  it.runIf(!!env.MEASURE)('rows', () => {
    for (const spec of env.MEASURE!.split(';')) console.log(row(spec));
    expect(true).toBe(true);
  }, 0);
});
