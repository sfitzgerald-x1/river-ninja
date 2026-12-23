// PROOF ONLY, never to be merged. THE BANDIT LIEUTENANT AND THE PLAYER'S BERSERK (the Mechanics Lead's page berserk-respect.md, "The count"): the Hunt Bench's count for the heavies
// (rn/hunt-bench-heavy-berserk) with him in the heavy's place, WITH HIS TWO MEN as the player meets him (the lead, 80543071), on his own ground in the sakura maze, seed 1's ground, its frozen decent player, 5 hearts, 3 shurikens, 20 fights each:
// 'before' (his word not on the list), 'after' (on it), 'noBerserk' (not on it, a player without Berserk).
import { expect, it } from 'vitest';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { rightFromYaw, Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf, type EyeView } from '../combat/fighter';
import { HEALTH_RULES } from '../player/player';
import { BERSERK_RESPECT, inBerserk } from '../shared/berserkRespect';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV2, unknown, VERSION } from './stretchPlayersV2.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIGHTS = Number(env.LBERSERK_N ?? 20), LIMIT = 180, HEARTS = 5, SHURIKENS = 3, NEAR = 26;
const HIM = 2500, MEN = [2501, 2502]; // sakuraMaze.ts camps.lieutenant; won = all three down, everything else is read on him
const START: [number, number] = [0, 0]; // (found on the ground, below)
const say = (m: string) => console.log(`[lberserk] ${m}`);

function offScreen(v: EyeView, p: Vec3): boolean {
  const f = v.forward, r = rightFromYaw(v.yaw), u = { x: -r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y };
  const x = p.x - v.pos.x, y = p.y + 1 - v.pos.y, z = p.z - v.pos.z, depth = x * f.x + y * f.y + z * f.z, tan = Math.tan((v.fov * Math.PI) / 360);
  return depth <= 0 || Math.abs(x * r.x + z * r.z) > depth * tan * v.aspect || Math.abs(x * u.x + y * u.y + z * u.z) > depth * tan;
}

interface BerserkUse { startHp: number; endHp: number; fullHp: number; pct: number; killedFromFull: boolean; secs: number }
interface Fight {
  mode: string; seed: number; end: 'won' | 'died' | 'no end'; secs: number; left: number; lost: number;
  berserks: BerserkUse[]; badTells: { at: number; kind: string; why: string }[];
  maxOutOfPicBerserk: number; maxOutOfPicAll: number; offGroundSteps: number; maxFromPost: number; deepWater: boolean; fell: number | null; menLeft: number;
  /** step-by-step hash of knight + player positions and hp (for identity checks) */
  hash: number;
}

function one(base: Level, heavyId: number, post: readonly [number, number], mode: string, seed: number): Fight {
  const classes = BERSERK_RESPECT.classes as Set<string>;
  const had = classes.has('lieutenant');
  if (mode !== 'before' && mode !== 'noBerserk') classes.add('lieutenant'); else classes.delete('lieutenant');
  try {
    const L = structuredClone(base), rng = new Rng(seed * 4001 + 17);
    const kSpawn = L.spawns.enemies.find((e) => e.id === heavyId);
    if (!kSpawn) throw new Error(`heavy ${heavyId} missing`);
    L.spawns.enemies = L.spawns.enemies.filter((e) => e.id === heavyId || MEN.includes(e.id));
    (COMBAT as B).shurikenMax = SHURIKENS;
    const sim = new Sim(L);
    const x = START[0] + rng.range(-0.5, 0.5), z = START[1] + rng.range(-0.5, 0.5), yaw = Math.atan2(post[0] - x, post[1] - z);
    L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
    L.spawns.playerYaw = yaw;
    const player = components.createPlayer(sim, L) as B;
    if (mode !== 'noBerserk') player.grantAbility('berserk');
    components.spawnEnemies(sim, L);
    const foes = (sim.actors as Actor[]).filter((a) => a !== player), knight = foes.find((a) => a.id === heavyId) as B;
    if (foes.length !== 3 || knight?.view().ninjaClass !== 'lieutenant') throw new Error('he and his two men, nobody else');
    const up = () => (foes as B[]).filter((a) => a.alive());
    player.health.max = player.health.hp = HEARTS;
    const fullHp = knight.maxHp() as number, reach = (kSpawn as B).letGo?.post ?? 20;
    const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
    const passes = (CAMERA as B).cameraPasses;
    if (passes) {
      const follow = eye.cam.follow.bind(eye.cam);
      (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
    }
    const him = stretchPlayerV2('decent', { eye, seed, physics: sim.physics, view: viewOf(foes) });
    const o: Fight = { mode, seed, end: 'no end', secs: 0, left: 0, lost: 0, berserks: [], badTells: [], maxOutOfPicBerserk: 0, maxOutOfPicAll: 0, offGroundSteps: 0, maxFromPost: 0, deepWater: false, fell: null, menLeft: 2, hash: 2166136261 };
    let events: BenchEvent[] = [], inB = false, bStartHp = 0, bStartAt = 0, bEndAt = -Infinity, outRunB = 0, outRunAll = 0;
    const mix = (n: number) => { o.hash = Math.imul(o.hash ^ (Math.round(n * 1e3) | 0), 16777619) >>> 0; };
    sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
    sim.events.on('hit', (e: B) => { if (e.targetId === player.id && e.damage > 0) o.lost += e.damage; });
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== knight.id || !(e.duration > 0)) return;
      if (inB) o.badTells.push({ at: +sim.time.toFixed(2), kind: e.kind, why: 'during Berserk' });
      else if (sim.time - bEndAt < 0.5 - 1e-6) o.badTells.push({ at: +sim.time.toFixed(2), kind: e.kind, why: `${(sim.time - bEndAt).toFixed(2)} s after Berserk` });
    });
    while (sim.time < LIMIT) {
      if (!knight.alive() && o.fell === null) { o.fell = +sim.time.toFixed(1); o.menLeft = up().length; }
      if (!up().length) { o.end = 'won'; break; }
      if (!player.alive()) { o.end = 'died'; break; }
      const far = (a: B) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z), next = up().sort((a, b) => far(a) - far(b))[0], awake = up().some((a) => a.awareness() !== 'unaware' && far(a) < NEAR);
      let input = awake ? him.decide(senseFor(sim, player, foes, events)) : null;
      if (!awake) input = scriptedInput(['forward'], [], [], Math.atan2(next.pos.x - player.pos.x, next.pos.z - player.pos.z));
      queue.push(input);
      events = [];
      sim.step(eye.see(queue.length > lag ? queue.shift()! : null), FIXED_DT);
      mix(player.pos.x); mix(player.pos.z); mix(knight.pos.x); mix(knight.pos.z); mix(knight.hp()); mix(player.hp()); for (const m of foes) { mix(m.pos.x); mix(m.pos.z); }
      const nowB = inBerserk(player);
      if (nowB && !inB && knight.alive()) { inB = true; bStartHp = Math.max(0, knight.hp()); bStartAt = sim.time; }
      else if (!nowB && inB) {
        inB = false; bEndAt = sim.time;
        const endHp = Math.max(0, knight.hp());
        o.berserks.push({ startHp: bStartHp, endHp, fullHp, pct: +(((bStartHp - endHp) / fullHp) * 100).toFixed(1), killedFromFull: bStartHp >= fullHp && endHp <= 0, secs: +(sim.time - bStartAt).toFixed(2) });
      }
      if (awake && knight.alive()) {
        const off = offScreen(eye.view(), knight.pos);
        outRunAll = off ? outRunAll + FIXED_DT : 0;
        o.maxOutOfPicAll = Math.max(o.maxOutOfPicAll, +outRunAll.toFixed(2));
        outRunB = nowB && off ? outRunB + FIXED_DT : 0;
        o.maxOutOfPicBerserk = Math.max(o.maxOutOfPicBerserk, +outRunB.toFixed(2));
      }
      if (!knight.alive()) continue;
      const distPost = Math.hypot(knight.pos.x - post[0], knight.pos.z - post[1]);
      o.maxFromPost = Math.max(o.maxFromPost, +distPost.toFixed(1));
      if (nowB && mode !== 'before' && distPost > reach + 0.05) o.offGroundSteps++;
      const w = sim.physics.waterAt(knight.pos.x, knight.pos.z);
      if (w && w.surfaceY - knight.pos.y > 0.9) o.deepWater = true;
    }
    if (inB) {
      const endHp = Math.max(0, knight.hp());
      o.berserks.push({ startHp: bStartHp, endHp, fullHp, pct: +(((bStartHp - endHp) / fullHp) * 100).toFixed(1), killedFromFull: bStartHp >= fullHp && endHp <= 0, secs: +(sim.time - bStartAt).toFixed(2) });
    }
    o.secs = +sim.time.toFixed(1);
    o.left = Math.max(0, player.hp());
    return o;
  } finally {
    if (had) classes.add('lieutenant'); else classes.delete('lieutenant');
  }
}

const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

it('the lieutenant and the player\'s Berserk: 20 fights before and after', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off');
  rules.regenByWaiting = false;
  const L = buildJourney(1);
  const hSpawn = L.spawns.enemies.find((q) => q.id === HIM);
  if (!hSpawn || hSpawn.class !== 'lieutenant') throw new Error('no lieutenant 2500 on the level');
  // THE START: 10 m from him where the player stands free, on about his level, with a clear line to him; the way he faces first
  const ph = new Sim(structuredClone(L)).physics, at = hSpawn.pos;
  let found = false;
  for (let k = 0; k < 32 && !found; k++) {
    const yaw = (hSpawn.yaw ?? 0) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 16), x = at.x + Math.sin(yaw) * 10, z = at.z + Math.cos(yaw) * 10, y = ph.groundHeight(x, z, at.y + 2).y;
    const clear = [0.4, 1, 1.6].every((h) => ph.lineOfSight({ x, y: y + h, z }, { x: at.x, y: at.y + h, z: at.z }));
    if (Math.abs(y - at.y) < 1 && clear) { START[0] = x; START[1] = z; found = true; }
  }
  if (!found) throw new Error('no clear start 10 m from him');
  const post: readonly [number, number] = [hSpawn.pos.x, hSpawn.pos.z];
  say(`${VERSION}, decent player | lieutenant #${hSpawn.id} and his two men at (${post[0].toFixed(1)}, ${post[1].toFixed(1)}), border ${(hSpawn as B).letGo?.post ?? 'none'}, the player from (${START[0].toFixed(1)}, ${START[1].toFixed(1)}) | ${HEARTS} hearts, ${SHURIKENS} shurikens | ${FIGHTS} fights per mode, seeds 1 to ${FIGHTS}`);
  const done: Record<string, Fight[]> = {};
  for (const mode of (env.LBERSERK_MODES ?? 'before,after,noBerserk').split(',')) {
    const all: Fight[] = [];
    for (let seed = 1; seed <= FIGHTS; seed++) { const f = one(L, hSpawn.id, post, mode, seed); all.push(f); console.log(`[lberserk fight] ${JSON.stringify(f)}`); }
    done[mode] = all;
    const won = all.filter((f) => f.end === 'won');
    const uses = all.flatMap((f) => f.berserks), killed = uses.filter((u) => u.killedFromFull).length;
    const pcts = uses.map((u) => u.pct);
    const badFights = all.filter((f) => f.badTells.length > 0).length;
    const offGround = all.filter((f) => f.offGroundSteps > 0 || f.deepWater).length;
    const outPicB = all.filter((f) => f.maxOutOfPicBerserk > 1).length, outPicAll = all.filter((f) => f.maxOutOfPicAll > 1).length;
    say(`${mode}: HE falls in ${all.filter((f) => f.fell !== null).length} of ${all.length}, after ${med(all.filter((f) => f.fell !== null).map((f) => f.fell!))} s at the median, with ${all.filter((f) => f.fell !== null && f.menLeft > 0).length} times a man of his still up`);
    say(`${mode}: WON ${won.length} of ${all.length}, died ${all.filter((f) => f.end === 'died').length} | hearts lost med ${med(all.map((f) => f.lost))}, worst ${Math.max(...all.map((f) => f.lost))} | secs med ${med(all.map((f) => f.secs))} | Berserk uses ${uses.length}: killed from full ${killed} of ${all.length}, hp lost % med ${pcts.length ? med(pcts).toFixed(1) : '-'} (range ${pcts.length ? `${Math.min(...pcts)}-${Math.max(...pcts)}` : '-'}) | bad tells (in/0.5s after): ${badFights} | off ground/water: ${offGround} (max from post ${Math.max(...all.map((f) => f.maxFromPost))} m) | out of picture >1s: during Berserk ${outPicB} (max ${Math.max(...all.map((f) => f.maxOutOfPicBerserk))} s), whole fight ${outPicAll} (max ${Math.max(...all.map((f) => f.maxOutOfPicAll))} s)`);
  }
  say(`warnings not in his table: ${[...unknown].join(', ') || 'none'}`);
  // THE LEAD'S LINES (2343704a), fixed before the run; the page's upper limit of 65 % is missed and accepted by name
  const uses = (m: string) => (done[m] ?? []).flatMap((f) => f.berserks), cost = (m: string) => med(uses(m).map((u) => u.pct));
  const out = uses('after').filter((u) => u.endHp > 0).length, wins = done.after!.filter((f) => f.end === 'won').length, tells = done.after!.reduce((n, f) => n + f.badTells.length, 0), full = uses('after').filter((u) => u.killedFromFull).length;
  say(`BAR: attacks begun in Berserk or 0.5 s after ${tells} (0); one Berserk costs him ${cost('before').toFixed(1)} -> ${cost('after').toFixed(1)} % at the median (no more than without); won ${wins} of ${FIGHTS} (>= 16); killed from full health ${full} (0); outlives the Berserk ${uses('before').filter((u) => u.endHp > 0).length} -> ${out} of ${uses('after').length} (>= 10)`);
  const missed = [tells > 0 && 'an attack of his', cost('after') > cost('before') && 'costs him more', wins < 16 && 'wins', full > 0 && 'killed from full', out < 10 && 'does not outlive it'].filter(Boolean);
  expect(missed).toEqual([]);
}, 5_400_000);
