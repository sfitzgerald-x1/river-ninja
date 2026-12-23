// @ts-nocheck
// PROOF ONLY, never to be merged: the same fights on two versions of the bandits, one line a fight: a hash of every step, who won, hearts lost.
//   fort: the Bandit King in his real fort, 120 average + 40 skilled; court: his bench court, 40 + 20; camp: 80 ordinary camps
import { it } from 'vitest';
import { Rng } from '../../core/math';
import { decentBot, hintFor, spamBot } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { fight } from './bots';
import { at, flatLevel, setupReal, spawn } from './testkit';
/** How often the PLAYER threw: a fight without a throw must be the same on both versions. */
const throws = (w, count) => w.sim.events.on('throw', (e) => { if (e.ownerId === w.player.id) count.n++; });
const hasher = () => { let h = 2166136261 >>> 0; return { add: (v) => { h ^= Math.round(v * 1e6) | 0; h = Math.imul(h, 16777619) >>> 0; }, all(as) { for (const a of as) { this.add(a.id); this.add(a.pos.x); this.add(a.pos.y); this.add(a.pos.z); this.add(a.yaw); this.add(a.hp?.() ?? 0); } }, get: () => h.toString(16) }; };
const king = (name, camp, kinds) => it(name, () => {
  for (const [kind, n] of kinds) for (let s = 1; s <= n; s++) {
    const h = hasher(); let steps = 0, left = 0, r = null, err = ''; const count = { n: 0 };
    try { r = fight(kind, s, { ...(camp ? { camp } : {}), maxTime: 180, onStep: (w) => { if (!steps) throws(w, count); steps++; h.all(w.sim.actors); left = w.player.health.hp; } }); } catch (e) { err = String(e.message).slice(0, 120); }
    console.log(r ? `[fight] ${name}/${kind}/${s} ${h.get()} ${steps} ${r.won ? 'W' : r.died ? 'D' : 'T'} t ${r.t.toFixed(1)} lost ${r.pipsLost} left ${left} hench ${r.henchmenKilled} stuns ${r.wallStuns ?? '-'} thrown ${count.n}` : `[fight] ${name}/${kind}/${s} ERROR ${err}`);
  }
}, 0);
king('fort', 'fort', [['decent', 120], ['skilled', 40]]);
king('court', undefined, [['decent', 40], ['skilled', 20]]);
it('camp', () => {
  for (let s = 1; s <= 80; s++) {
    const rng = new Rng(77 + s * 31), men = 2 + (s % 3);
    const w = setupReal(Array.from({ length: men }, (_, k) => spawn(100 + s * 10 + k, at(rng.range(-5, 5), 0, 10 + rng.range(-2, 4)), Math.PI, s % 4 === 0 ? { rest: 'sit' } : {})), at(0, 0, 0), flatLevel(), 0, { activation: true, autoRespawn: false });
    const foes = w.sim.actors.filter((a) => a !== w.player), eye = new GameEye(w.sim.physics, w.player, 0);
    const his = fighterBot({ eye, seed: s, physics: w.sim.physics, view: viewOf(foes), notice: beforeBlow(), swords: decentBot(hintFor()) }), mash = spamBot(new Rng(s)), h = hasher();
    let seen = 0, steps = 0; const count = { n: 0 }; throws(w, count); const hp0 = w.player.health.hp;
    while (w.sim.time < 60 && w.player.alive() && foes.some((a) => a.alive())) { const sense = senseFor(w.sim, w.player, foes, w.log.slice(seen)); seen = w.log.length; w.step(eye.see(s % 5 < 2 ? mash(sense) : his.decide(sense))); steps++; h.all(w.sim.actors); }
    console.log(`[fight] camp/${men}men/${s} ${h.get()} ${steps} ${!w.player.alive() ? 'D' : foes.some((a) => a.alive()) ? 'T' : 'W'} t ${w.sim.time.toFixed(1)} lost ${hp0 - Math.max(0, w.player.health.hp)} left ${Math.max(0, w.player.health.hp)} hench - stuns - thrown ${count.n}`);
  }
}, 0);
