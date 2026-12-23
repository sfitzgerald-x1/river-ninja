// DOES HE MAKE A HEART BATTLE EASIER? (the lead) While a spell of his holds the shared turn no mate begins anything. A player who keeps a crate between
// himself and him must not buy a fight against two reds at half their pace that way. Two reds and him in one battle, the bench's decent player, once in
// the open and once behind the crate, against the same two beside a sorcerer who never casts. The crate stands there in all four.
import { expect, it, vi } from 'vitest';
import type { CharacterView, InputState, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { fight, type BotMaker, type BotSense } from '../combat/bench';
import { createNinja } from '../enemies';
import { Battles } from '../enemies/battle';
import { createPlayer } from '../player';
import { sorcererBot, strafe } from './bots';
import { createSorcerer } from './index';

vi.setConfig({ testTimeout: 600_000 });
const G = 78;
const FIGHTS = Number((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.SHELTER_FIGHTS ?? 20);
const CRATE = { x: 0, z: 4, half: 1, top: 1.6 };
const isHim = (v: CharacterView) => v.ninjaClass === 'sorcerer';

/** Does the crate stand between the two points? */
function covered(a: Vec3, b: Vec3): boolean {
  let [t0, t1] = [0, 1];
  for (const [p, d, lo, hi] of [[a.x, b.x - a.x, CRATE.x - CRATE.half, CRATE.x + CRATE.half], [a.y, b.y - a.y, 0, CRATE.top], [a.z, b.z - a.z, CRATE.z - CRATE.half, CRATE.z + CRATE.half]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
      continue;
    }
    [t0, t1] = [Math.max(t0, Math.min((lo - p) / d, (hi - p) / d)), Math.min(t1, Math.max((lo - p) / d, (hi - p) / d))];
  }
  return t1 > t0;
}
/** He goes round the crate to its far side from the sorcerer and stays there: the reds must come to him, and he fights them there as the bench's player does. */
const sheltering: BotMaker = (rng) => {
  const plain = sorcererBot('decent', { first: 'reds' })(rng);
  return (s: BotSense): InputState => {
    const i = plain(s);
    const him = s.enemies.find(isHim);
    const near = s.enemies.filter((v) => !isHim(v)).sort((a, b) => s.dist(a) - s.dist(b))[0];
    if (!him || !near || i.pressed.dodge) return i; // (the reds down, he goes for him like the other)
    const me = s.me.pos;
    const want = Math.atan2(CRATE.x - him.pos.x, CRATE.z - him.pos.z);
    const now = Math.atan2(me.x - CRATE.x, me.z - CRATE.z);
    const off = Math.atan2(Math.sin(want - now), Math.cos(want - now));
    const far = Math.hypot(me.x - CRATE.x, me.z - CRATE.z);
    const there = Math.abs(off) < 0.35 && far < 2.6;
    if (s.dist(near) < 2.8 && Math.abs(off) < 0.8 && far < 3.4) return i; // (he fights where he is)
    const look = s.chest(near);
    if (there) return s.aim(look);
    const next = now + Math.sign(off) * Math.min(Math.abs(off), 0.6);
    return strafe(s, look, Math.atan2(CRATE.x + Math.sin(next) * 1.9 - me.x, CRATE.z + Math.cos(next) * 1.9 - me.z));
  };
};

function fights(shelter: boolean, silent: boolean) {
  const lost: number[] = [];
  const r = { won: 0, time: 0, hidden: 0, fans: 0, his: 0, tells: 0, reds: 0, felled: 0 };
  for (let k = 0; k < FIGHTS; k++) {
    let battles: Battles | null = null;
    let stepped = -1;
    let met = false;
    let felled = false;
    const maker = (shelter ? sheltering : sorcererBot('decent', { first: 'reds' })) as BotMaker;
    const bot: BotMaker = (rng) => {
      const b = maker(rng);
      return (s) => {
        const him = s.enemies.find(isHim);
        const red = s.enemies.some((v) => !isHim(v));
        if (red) (met = true), (r.reds += FIXED_DT);
        else if (met && !felled) (felled = true), r.felled++;
        if (him && red) {
          r.time += FIXED_DT;
          if (covered({ x: him.pos.x, y: him.pos.y + 1, z: him.pos.z }, { x: s.me.pos.x, y: s.me.pos.y + 1.1, z: s.me.pos.z })) r.hidden += FIXED_DT;
        }
        for (const e of s.events) {
          const p = e.p as { kind?: string; attackerId?: number; targetId?: number };
          if (e.type === 'enemyTelegraph' && (e.p as { enemyId?: number }).enemyId !== 960) r.tells++;
          if (e.type === 'throw' && p.kind === 'fireBolt') r.fans += 1 / 3;
          if (e.type === 'hit' && p.targetId === s.me.id && p.attackerId === 960) r.his++;
        }
        return b(s);
      };
    };
    const res = fight({
      player: createPlayer,
      enemy: createNinja,
      enemyAt: (n) => (spawn, level, deps) => {
        level.battles ??= [{ groupId: G, gap: 0.4, ground: [box3(-60, -5, -60, 60, 40, 60)] }];
        const own = { ...spawn, groupId: G, ...(n ? {} : { class: 'sorcerer' as const }) };
        if (!level.spawns.enemies.some((e) => e.id === own.id)) level.spawns.enemies.push(own);
        const a = n ? createNinja(own, level, deps) : createSorcerer(own, level, deps);
        if (!n && silent) (a as unknown as { tryCast(): boolean }).tryCast = () => false;
        // (the bench knows neither battles nor crates: both come in with the first of them)
        const update = a.update.bind(a);
        a.update = (ctx: SimContext) => {
          if (!battles) {
            battles = new Battles(level);
            ctx.physics.addSolid({ id: 9991, box: box3(CRATE.x - CRATE.half, 0, CRATE.z - CRATE.half, CRATE.x + CRATE.half, CRATE.top, CRATE.z + CRATE.half), material: 'wood' });
          }
          if (ctx.time !== stepped) (stepped = ctx.time), battles.step(ctx);
          update(ctx);
        };
        return a;
      },
      bot,
      size: 3,
      ground: 'flat',
      approach: 12,
      radius: 3,
      vary: true,
      seed: 2001 + k,
      maxTime: 90,
    });
    lost.push(res.pipsLost);
    if (res.won) r.won++;
  }
  lost.sort((a, b) => a - b);
  const median = (lost[Math.floor((FIGHTS - 1) / 2)] + lost[Math.ceil((FIGHTS - 1) / 2)]) / 2;
  return { ...r, median, mean: lost.reduce((a, b) => a + b, 0) / FIGHTS };
}

it('a sorcerer who casts never makes a battle with two reds easier, neither in the open nor for a player who keeps a crate between himself and him', () => {
  for (const shelter of [false, true]) {
    const [is, silent] = [fights(shelter, false), fights(shelter, true)];
    const say = (o: typeof is) => `${o.median.toFixed(1)} hearts lost at the median (${o.mean.toFixed(2)} on average), both reds felled in ${o.felled} of ${FIGHTS}, ${o.won} won, ${o.fans.toFixed(0)} fans, ${o.his} hits of his, ${((100 * o.hidden) / o.time).toFixed(0)} % of the time with a red alive the crate stands between them; the reds live ${(o.reds / FIGHTS).toFixed(1)} s and wind up ${((60 * o.tells) / o.reds).toFixed(0)} blows a minute`;
    console.log(`[shelter] ${shelter ? 'behind the crate' : 'in the open'}, he casts: ${say(is)}`);
    console.log(`[shelter] ${shelter ? 'behind the crate' : 'in the open'}, he is silent: ${say(silent)}`);
    expect.soft(silent.fans).toBe(0);
    for (const o of [is, silent]) expect.soft(o.felled).toBeGreaterThan(0.5 * FIGHTS); // (he fights them, and does not only hide)
    if (!shelter) expect.soft(is.fans).toBeGreaterThan(FIGHTS / 2);
    if (shelter) {
      expect.soft(is.hidden / is.time).toBeGreaterThan(0.5); // (he does shelter)
      expect.soft(is.median).toBeGreaterThanOrEqual(silent.median - 0.5);
    } else {
      expect.soft(is.median).toBeGreaterThanOrEqual(silent.median);
      expect.soft(is.won).toBeLessThanOrEqual(silent.won);
    }
  }
});
