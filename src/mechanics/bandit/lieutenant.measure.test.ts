// THE LIEUTENANT's measured fights against the lead's bars. Off unless MEASURE is set, rows separated by ';':
//   MEASURE='reader hp=90 n=60; light hp=90 n=20; spam hp=90 n=60' npx vitest run src/mechanics/bandit/lieutenant.measure.test.ts
// THE PLAYER is the real one with the real kit and the game's camera (combat/fighter.ts), the BERSERKER'S BENCH PLAYER: he waits
// for the blow and misses one warning in five. reader = he also answers a raised guard with the heavy stroke, a quarter of a
// second after he sees it; light = he never uses the heavy; spam = he only swings and never dodges.
import { describe, expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { box3, forwardFromYaw, rightFromYaw, Rng } from '../../core/math';
import { backKiterBot, decentBot, heavyMashBot, hintFor, kiteBot, mixedMashBot, slideLoopBot, spamBot, sprintLoopBot, sprintMashBot, type BotMaker } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { COMBAT } from '../shared/tuning';
import { LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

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
/** Charges in reach of nobody or everybody, walks in, lets the full spin go; again. Never dodges. */
const spinLoopBot: BotMaker = () => {
  let from: number | null = null;
  return (s) => {
    const near = s.enemies.reduce<CharacterView | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
    if (!near) return s.aim({ x: s.me.pos.x, y: s.me.pos.y + 1, z: s.me.pos.z + 5 });
    const go = s.dist(near) > 2 ? ['forward'] : [];
    if (from === null) {
      from = s.t;
      return s.aim(s.chest(near), [...go, 'attack'], ['attack']);
    }
    if (s.t - from >= COMBAT.chargeFull + 0.05 && s.dist(near) < 3) {
      from = null;
      return s.aim(s.chest(near), go, [], ['attack']);
    }
    return s.aim(s.chest(near), [...go, 'attack']);
  };
};
/** Light, light, heavy (the launcher) for ever, a press every 7 frames in reach. Never dodges. */
const launchLoopBot: BotMaker = () => {
  let last = -Infinity;
  let k = 0;
  return (s) => {
    const near = s.enemies.reduce<CharacterView | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
    if (!near) return s.aim({ x: s.me.pos.x, y: s.me.pos.y + 1, z: s.me.pos.z + 5 });
    const press = s.dist(near) <= 3.5 && s.t - last >= 7 / 60 - 1e-9;
    if (press) last = s.t;
    return s.aim(s.chest(near), s.dist(near) > 2.5 ? ['forward'] : [], press ? [k++ % 3 === 2 ? 'heavy' : 'attack'] : []);
  };
};
/** Ways of fighting him without reading him, from the shared bench. */
const CHEAP = { spam: spamBot, sprintmash: sprintMashBot, heavymash: heavyMashBot, mixedmash: mixedMashBot, sprintloop: sprintLoopBot, slideloop: slideLoopBot, backkite: backKiterBot, throwkite: kiteBot, spinloop: spinLoopBot, launchloop: launchLoopBot } as const;
type Kind = 'reader' | 'light' | keyof typeof CHEAP;
function fight(kind: Kind, seed: number, hearts: number, men: number, maxTime = 120) {
  const rng = new Rng(0x11e7 + seed * 977);
  const j = (x: number, z: number) => at(x + rng.range(-1, 1), 0, z + rng.range(-1, 1));
  const id = 9000 + (seed % 90) * 10;
  const w = setupReal([spawn(id, j(0, 11), Math.PI, {}, 'lieutenant'), ...[1, 2].slice(0, men).map((k) => spawn(id + k, j(k === 1 ? -3.5 : 3.5, 10), Math.PI))], j(0, 0), flatLevel(), 0, { check: false, autoRespawn: false });
  const h = w.player as unknown as { health: { hp: number; max: number } };
  h.health.max = h.health.hp = hearts;
  // THE MAZE'S KIT at 4 hearts: none comes back by waiting (Player.regen heals through Health.heal); a finisher's heart does
  // (Player.heal) — the user: "only shrines, stealth kills, finishers and finds heal"
  if (hearts === 4) (h.health as unknown as { heal(n: number): void }).heal = () => {};
  let back = 0;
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
  const died = new Map<number, number>();
  const went: Record<string, number> = {};
  let hp: number = LIEUTENANT.hp;
  while (w.sim.time < maxTime && w.player.alive() && foes.some((a) => a.alive())) {
    const s = senseFor(w.sim, w.player, foes, w.log.slice(seen));
    seen = w.log.length;
    queue.push(mash ? mash(s) : his.decide(s));
    const p = L as unknown as { action: string; reaping: boolean };
    const state = L.guardLevel() === 'deflect' ? 'guard' : L.guardBroken() ? 'broken' : p.action === 'none' ? 'free' : `${p.reaping ? 'reap ' : ''}${p.action}`;
    const mark = w.log.length;
    const had = h.health.hp;
    w.step(eye.see(queue.length > lag ? queue.shift()! : null));
    if (h.health.hp > had) back += h.health.hp - had;
    for (const a of foes) if (a.id !== id && !a.alive() && !died.has(a.id)) died.set(a.id, w.sim.time);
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
  return { died: !w.player.alive(), won: w.player.alive() && !foes.some((a) => a.alive()), t: w.sim.time - (start ?? 0), lost: hits.reduce((a, e) => a + (e.p.damage as number), 0), his: hits.reduce((a, e) => a + by(e), 0), two, fell: (fell ?? w.sim.time) - (start ?? 0), left, men: [1, 2].slice(0, men).map((k) => first(id + k)), ...L.stats, went, blows, back, end: Math.max(0, h.health.hp), seed, menFell: [1, 2].slice(0, men).map((k) => (died.get(id + k) ?? Infinity) - (start ?? 0)) };
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
/** THE PERCH: a player 1 minute on a block `h` m high, throwing at the nearest, at him or at his men as fast as his hand refills;
 *  the three alert at its foot. `wall=1`: with a wall to stand behind. `on=0`: without the stand-off (what it cures). */
function perch(spec: string): string {
  const o = Object.fromEntries(spec.trim().split(/\s+/).slice(1).map((x) => x.split('='))) as Record<string, string | undefined>;
  (LIEUTENANT.perch as { on: boolean }).on = o.on !== '0';
  (LIEUTENANT as { hp: number }).hp = 130;
  (COMBAT as { shurikenMax: number }).shurikenMax = 3;
  const n = Number(o.n ?? 20);
  const top = Number(o.h ?? 3);
  const half = o.wide === '1' ? 3 : 1.5; // `move=1`: he walks to the edge nearest to his mark; `wide=1`: on a perch 6 m wide
  // `bank=1`: no block (he jumps onto a low one) but steep natural ground, about 63 degrees
  const bank = o.bank === '1' ? (x: number, z: number) => Math.max(0, Math.min(top, top - 2 * (Math.max(Math.abs(x), Math.abs(z)) - half))) : undefined;
  let struck = 0;
  let ups = 0;
  const above: number[] = []; // what he lost while the player stood higher than his swing reaches
  const lost: number[][] = [];
  let dead = 0;
  let thrown = 0;
  let down = 0;
  let hurt = 0;
  for (let seed = 1; seed <= n; seed++) {
    const rng = new Rng(0x9e4c + seed * 131);
    const j = (x: number, z: number) => at(x + rng.range(-1.5, 1.5), 0, z + rng.range(-1.5, 1.5));
    const w = setupReal([spawn(900, j(0, 6), Math.PI, {}, 'lieutenant'), ...(o.men === '0' ? [] : [spawn(901, j(-3, 6), Math.PI), spawn(902, j(3, 6), Math.PI)])], at(0, top, 0), flatLevel([...(o.bank === '1' ? [] : [solid(box3(-half, 0, -half, half, top, half))]), ...(o.wall === '1' ? [solid(box3(-6, 0, 9, 6, 2.6, 9.4))] : [])], [], bank), 0, { check: false, autoRespawn: false });
    const foes = (o.men === '0' ? [900] : [900, 901, 902]).map((id) => w.sim.actors.find((a) => a.id === id)!) as unknown as LieutenantActor[];
    const eye = new GameEye(w.sim.physics, w.player, 0);
    w.step();
    for (const f of foes) f.notice(w.ctx(), { ...w.player.pos }, 'group');
    let up = 0;
    let goUp = false;
    let next = w.sim.time + 2; // (the fight is on: they have had 2 s to see him up there)
    for (let i = 0; i < 62 * 60; i++) {
      const s = senseFor(w.sim, w.player, foes, []);
      const near = [...s.enemies].sort((a, b) => s.dist(a) - s.dist(b));
      const his = near.find((e) => e.id === 900);
      const men = near.filter((e) => e.id !== 900);
      const mark = seed % 3 === 0 ? (his ?? near[0]) : seed % 3 === 1 ? (men[i % 240 < 120 ? 0 : men.length - 1] ?? near[0]) : near[0];
      const go = !!mark && s.t >= next && s.ammo > 0;
      if (go) next = s.t + COMBAT.throwCooldown + 0.02;
      let keys: string[] = [];
      if (o.move === '1' && mark) {
        // to the edge nearest to the one he throws at, half a metre from it: from the middle its rim hides whoever stands below
        const rim = (v: number) => Math.max(-half + 0.5, Math.min(half - 0.5, v));
        const goal = [rim(mark.pos.x), rim(mark.pos.z)];
        const gx = goal[0] - w.player.pos.x;
        const gz = goal[1] - w.player.pos.z;
        const a = Math.atan2(gx, gz) - Math.atan2(mark.pos.x - w.player.pos.x, mark.pos.z - w.player.pos.z);
        if (Math.hypot(gx, gz) > 0.35) keys = [...(Math.cos(a) > 0.38 ? ['forward'] : Math.cos(a) < -0.38 ? ['back'] : []), ...(Math.sin(a) > 0.38 ? ['left'] : Math.sin(a) < -0.38 ? ['right'] : [])];
      }
      const hp0 = foes[0].hp();
      const high = w.player.pos.y - foes[0].pos.y > 1.0;
      const input = eye.see(mark ? s.aim(s.chest(mark), keys as never, go ? ['throw'] : []) : null);
      if (o.jump === '1') {
        // he really runs off the bank and jumps up it again, as fast as his legs do it (`h=0`: the same run on level ground), throwing all the while
        const hp = (w.player as unknown as { health: { hp: number; max: number } }).health;
        hp.hp = hp.max;
        const p = w.player.pos;
        const hi = half - 0.6;
        const lo = half + 0.6 + 0.7;
        const stands = w.player.view().grounded;
        if (goUp && stands && Math.abs(p.z - hi) < 0.4 && p.y > top - 0.15) { goUp = false; ups++; }
        else if (!goUp && stands && p.z > lo - 0.4) goUp = true;
        const d = { x: -p.x, z: (goUp ? hi : lo) - p.z };
        const l = Math.max(1, Math.hypot(d.x, d.z));
        const rt = rightFromYaw(input.cameraYaw);
        const fw = forwardFromYaw(input.cameraYaw);
        input.move = { x: (d.x * rt.x + d.z * rt.z) / l, y: (d.x * fw.x + d.z * fw.z) / l };
        if (goUp && stands && top > 0 && p.y < top - 0.3 && p.z < lo + 0.3) input.pressed.jump = input.down.jump = true;
      }
      w.step(input);
      if (high) up += hp0 - foes[0].hp();
      if (w.player.pos.y < top - 0.5) down++;
    }
    thrown += w.events('throw', (p) => p.ownerId === w.player.id).length;
    struck += w.events('enemyTelegraph').length;
    above.push(up);
    hurt += w.events('hit', (p) => p.targetId === w.player.id).length;
    lost.push([0, 1, 2].map((k) => (foes[k] ? foes[k].maxHp() - Math.max(0, foes[k].hp()) : 0)));
    dead += foes.filter((f) => !f.alive()).length;
  }
  (LIEUTENANT.perch as { on: boolean }).on = true;
  const col = (k: number) => lost.map((l) => l[k]);
  const men = lost.map((l) => Math.max(l[1], l[2]));
  return `[row] ${spec} | fallen ${dead} of ${n * (o.men === '0' ? 1 : 3)} | he lost most ${Math.max(...col(0))}, median ${med(col(0))}, over 24 in ${col(0).filter((v) => v > 24).length} stands, in ${col(0).filter((v) => v > 0).length} stands | FROM ABOVE most ${Math.max(...above)}, over 24 in ${above.filter((v) => v > 24).length} | a man lost most ${Math.max(...men)}, over 16 in ${men.filter((v) => v > 16).length} stands, median ${med(men)} | thrown ${(thrown / n).toFixed(0)} a stand | the player was hit ${hurt} times, their swings begun ${struck}, off his perch ${down} steps${o.jump === '1' ? ` | he got up there ${(ups / n).toFixed(0)} times a stand` : ''}`;
}
function row(spec: string): string {
  if (spec.trim().startsWith('perch')) return perch(spec);
  const [kind, ...rest] = spec.trim().split(/\s+/);
  const o = Object.fromEntries(rest.map((x) => x.split('='))) as Record<string, string | undefined>;
  const T = LIEUTENANT as unknown as { hp: number; finishHpFrac: number; opensWithReap: boolean; reapChance: number; drawnAny: boolean; answers: boolean; menFirst: number; yieldMen: number; guard: { stagger: number; again: number } };
  T.hp = Number(o.hp ?? 130);
  T.finishHpFrac = Number(o.fin ?? 0.5);
  T.opensWithReap = o.open === '1';
  T.reapChance = Number(o.p ?? 0.5);
  T.drawnAny = o.any === '1';
  T.answers = o.ans !== '0';
  T.menFirst = Number(o.first ?? 4);
  T.guard.stagger = Number(o.stag ?? 1.4);
  T.guard.again = Number(o.again ?? 0.5);
  T.yieldMen = Number(o.yield ?? 2.2);
  const n = Number(o.n ?? 60);
  // hearts=4 is the player the maze meets (user, 2026-12-22): 4 hearts, 3 shurikens, no power, no heart back by waiting. Else main's kit.
  (COMBAT as { shurikenMax: number }).shurikenMax = Number(o.hearts ?? 5) === 4 ? 3 : 5;
  const men = Number(o.men ?? 2);
  const rs = Array.from({ length: n }, (_, k) => fight(kind as Kind, k + 1, Number(o.hearts ?? 5), men));
  const went = rs.reduce<Record<string, number>>((a, r) => (Object.entries(r.went).forEach(([k, v]) => (a[k] = (a[k] ?? 0) + v / n)), a), {});
  const early = rs.filter((r) => r.men.every((t) => t <= 10)).length;
  // the lead's bar: both men attack within 10 s, or one has fallen by then
  const late = rs.filter((r) => !r.men.every((t) => t <= 10));
  const lateFell = late.filter((r) => r.menFell.some((t) => t <= 10));
  const odd = late.filter((r) => !r.menFell.some((t) => t <= 10)).map((r) => `seed ${r.seed}: first attacks ${r.men.map((t) => t.toFixed(1))}, fell ${r.menFell.map((t) => t.toFixed(1))}, fight ${r.t.toFixed(1)}`);
  return `[row] ${spec} | won ${rs.filter((r) => r.won).length} died ${rs.filter((r) => r.died).length} out of time ${rs.filter((r) => !r.won && !r.died).length} of ${n} | hearts lost median ${med(rs.map((r) => r.lost))} most ${Math.max(...rs.map((r) => r.lost))} (his ${(rs.reduce((a, r) => a + r.his, 0) / n).toFixed(1)} a fight) | fight ${med(rs.map((r) => r.t)).toFixed(1)} s (${Math.min(...rs.map((r) => r.t)).toFixed(0)}-${Math.max(...rs.map((r) => r.t)).toFixed(0)}), he falls at ${med(rs.map((r) => r.fell)).toFixed(1)} s with ${(rs.reduce((a, r) => a + r.left, 0) / n).toFixed(1)} men left | guards median ${med(rs.map((r) => r.guards))}, twice or more in ${rs.filter((r) => r.guards >= 2).length}; broken ${(rs.reduce((a, r) => a + r.breaks, 0) / n).toFixed(1)}, bounces ${(rs.reduce((a, r) => a + r.bounces, 0) / n).toFixed(1)}, reaps ${(rs.reduce((a, r) => a + r.reaps, 0) / n).toFixed(1)} (seen in ${rs.filter((r) => r.reaps > 0).length}), swings ${(rs.reduce((a, r) => a + r.swings, 0) / n).toFixed(1)} | blows a fight: his swing ${(rs.reduce((a, r) => a + r.blows.swing, 0) / n).toFixed(2)}, his reap ${(rs.reduce((a, r) => a + r.blows.reap, 0) / n).toFixed(2)}, his men ${(rs.reduce((a, r) => a + r.blows.men, 0) / n).toFixed(2)} | both men within 10 s in ${early} | steps with two warnings ${rs.reduce((a, r) => a + r.two, 0)} | of the ${late.length} fights without both, a man had fallen within 10 s in ${lateFell.length}${odd.length ? ` (not in: ${odd.join('; ')})` : ''} | hearts at the end median ${med(rs.map((r) => r.end))}, of the winners ${med(rs.filter((r) => r.won).map((r) => r.end))}, fewest ${Math.min(...rs.filter((r) => r.won).map((r) => r.end))}; given back by finishers ${rs.reduce((a, r) => a + r.back, 0)} | his health went: ${Object.entries(went).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')}`;
}
describe('the lieutenant, measured', () => {
  it.runIf(!!env.MEASURE)('rows', () => {
    for (const spec of env.MEASURE!.split(';')) console.log(row(spec));
    expect(true).toBe(true);
  }, 0);
});
