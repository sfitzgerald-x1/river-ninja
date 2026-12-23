// BERSERK RESPECT FOR THE BLUE KNIGHT / HEAVY (test-only, never merged; Boss coder + Mechanics Lead, berserk-respect.md, 2026-12-23):
// seed 1 on cc42a200 (rn/boss-heavy-berserk, base main 185ee5d9), leg 2 summer heavy (J3, (-8, 144.5)) alone on his ground (summerWood/2055 is not on
// 185ee5d9), frozen decent player v3 (3ac3e762), 5 hearts, 3 shurikens, 20 fights per cell: before ('heavy' off), after ('heavy' on), noBerserk.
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
const FIGHTS = Number(env.HBERSERK_N ?? 20), LIMIT = 180, HEARTS = 5, SHURIKENS = 3, NEAR = 26;
const J3_AT = [-8, 144.5] as const, START = [4, 144.5] as const;
const say = (m: string) => console.log(`[hberserk] ${m}`);

function offScreen(v: EyeView, p: Vec3): boolean {
  const f = v.forward, r = rightFromYaw(v.yaw), u = { x: -r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y };
  const x = p.x - v.pos.x, y = p.y + 1 - v.pos.y, z = p.z - v.pos.z, depth = x * f.x + y * f.y + z * f.z, tan = Math.tan((v.fov * Math.PI) / 360);
  return depth <= 0 || Math.abs(x * r.x + z * r.z) > depth * tan * v.aspect || Math.abs(x * u.x + y * u.y + z * u.z) > depth * tan;
}

interface BerserkUse { startHp: number; endHp: number; fullHp: number; pct: number; killedFromFull: boolean; secs: number }
interface Fight {
  mode: string; seed: number; end: 'won' | 'died' | 'no end'; secs: number; left: number; lost: number;
  berserks: BerserkUse[]; badTells: { at: number; kind: string; why: string }[];
  maxOutOfPicBerserk: number; maxOutOfPicAll: number; offGroundSteps: number; maxFromPost: number; deepWater: boolean;
  /** step-by-step hash of knight + player positions and hp (for identity checks) */
  hash: number;
}

function one(base: Level, heavyId: number, post: readonly [number, number], mode: 'before' | 'after' | 'noBerserk', seed: number): Fight {
  const classes = BERSERK_RESPECT.classes as Set<string>;
  const had = classes.has('heavy');
  if (mode === 'after') classes.add('heavy'); else classes.delete('heavy');
  try {
    const L = structuredClone(base), rng = new Rng(seed * 4001 + 17);
    const kSpawn = L.spawns.enemies.find((e) => e.id === heavyId);
    if (!kSpawn) throw new Error(`heavy ${heavyId} missing`);
    L.spawns.enemies = [kSpawn];
    (COMBAT as B).shurikenMax = SHURIKENS;
    const sim = new Sim(L);
    const x = START[0] + rng.range(-0.5, 0.5), z = START[1] + rng.range(-0.5, 0.5), yaw = Math.atan2(post[0] - x, post[1] - z);
    L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
    L.spawns.playerYaw = yaw;
    const player = components.createPlayer(sim, L) as B;
    if (mode !== 'noBerserk') player.grantAbility('berserk');
    components.spawnEnemies(sim, L);
    const foes = (sim.actors as Actor[]).filter((a) => a !== player), knight = foes[0] as B;
    if (foes.length !== 1 || knight.id !== heavyId || knight.view().ninjaClass !== 'heavy') throw new Error('heavy must be alone');
    player.health.max = player.health.hp = HEARTS;
    const fullHp = knight.maxHp() as number, box = kSpawn.guardBox ?? null;
    const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
    const passes = (CAMERA as B).cameraPasses;
    if (passes) {
      const follow = eye.cam.follow.bind(eye.cam);
      (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
    }
    const him = stretchPlayerV2('decent', { eye, seed, physics: sim.physics, view: viewOf(foes) });
    const o: Fight = { mode, seed, end: 'no end', secs: 0, left: 0, lost: 0, berserks: [], badTells: [], maxOutOfPicBerserk: 0, maxOutOfPicAll: 0, offGroundSteps: 0, maxFromPost: 0, deepWater: false, hash: 2166136261 };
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
      if (knight.hp() <= 0) { o.end = 'won'; break; }
      if (!player.alive()) { o.end = 'died'; break; }
      const d = Math.hypot(knight.pos.x - player.pos.x, knight.pos.z - player.pos.z), awake = knight.awareness() !== 'unaware' && d < NEAR;
      const s = awake ? senseFor(sim, player, foes, events) : null;
      let input = s ? him.decide(s) : null;
      if (mode !== 'noBerserk' && s && input && d < 4) {
        const b = s.abilities?.find((a) => a.id === 'berserk');
        if (b?.unlocked && b.cooldown <= 1e-6 && !(b.active && b.active > 0)) { input.pressed.ability1 = true; input.down.ability1 = true; }
      }
      if (!awake) input = scriptedInput(['forward'], [], [], Math.atan2(knight.pos.x - player.pos.x, knight.pos.z - player.pos.z));
      queue.push(input);
      events = [];
      sim.step(eye.see(queue.length > lag ? queue.shift()! : null), FIXED_DT);
      mix(player.pos.x); mix(player.pos.z); mix(knight.pos.x); mix(knight.pos.z); mix(knight.hp()); mix(player.hp());
      const nowB = inBerserk(player);
      if (nowB && !inB) { inB = true; bStartHp = Math.max(0, knight.hp()); bStartAt = sim.time; }
      else if (!nowB && inB) {
        inB = false; bEndAt = sim.time;
        const endHp = Math.max(0, knight.hp());
        o.berserks.push({ startHp: bStartHp, endHp, fullHp, pct: +(((bStartHp - endHp) / fullHp) * 100).toFixed(1), killedFromFull: bStartHp >= fullHp && endHp <= 0, secs: +(sim.time - bStartAt).toFixed(2) });
      }
      if (awake) {
        const off = offScreen(eye.view(), knight.pos);
        outRunAll = off ? outRunAll + FIXED_DT : 0;
        o.maxOutOfPicAll = Math.max(o.maxOutOfPicAll, +outRunAll.toFixed(2));
        outRunB = nowB && off ? outRunB + FIXED_DT : 0;
        o.maxOutOfPicBerserk = Math.max(o.maxOutOfPicBerserk, +outRunB.toFixed(2));
      }
      const distPost = Math.hypot(knight.pos.x - post[0], knight.pos.z - post[1]);
      o.maxFromPost = Math.max(o.maxFromPost, +distPost.toFixed(1));
      if (box && (knight.pos.x < box.min.x || knight.pos.x > box.max.x || knight.pos.z < box.min.z || knight.pos.z > box.max.z)) o.offGroundSteps++;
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
    if (had) classes.add('heavy'); else classes.delete('heavy');
  }
}

const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

it.runIf(env.HBERSERK === '1')('blue knight Berserk Respect count', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off');
  rules.regenByWaiting = false;
  const L = buildJourney(1);
  const hSpawn = L.spawns.enemies.filter((e) => e.class === 'heavy').sort((a, b) => Math.hypot(a.pos.x - J3_AT[0], a.pos.z - J3_AT[1]) - Math.hypot(b.pos.x - J3_AT[0], b.pos.z - J3_AT[1]))[0];
  if (!hSpawn) throw new Error('no heavy spawn on level');
  const post: readonly [number, number] = [hSpawn.pos.x, hSpawn.pos.z];
  say(`base ${env.HBERSERK_BASE ?? 'cc42a200'} | ${VERSION}, decent player | summer heavy #${hSpawn.id} alone on J3 (${post[0].toFixed(1)}, ${post[1].toFixed(1)}) | ${HEARTS} hearts, ${SHURIKENS} shurikens | ${FIGHTS} fights per mode, seeds 1 to ${FIGHTS}`);
  for (const mode of ['before', 'after', 'noBerserk'] as const) {
    const all: Fight[] = [];
    for (let seed = 1; seed <= FIGHTS; seed++) { const f = one(L, hSpawn.id, post, mode, seed); all.push(f); console.log(`[hberserk fight] ${JSON.stringify(f)}`); }
    const won = all.filter((f) => f.end === 'won');
    const uses = all.flatMap((f) => f.berserks), killed = uses.filter((u) => u.killedFromFull).length;
    const pcts = uses.map((u) => u.pct);
    const badFights = all.filter((f) => f.badTells.length > 0).length;
    const offGround = all.filter((f) => f.offGroundSteps > 0 || f.deepWater).length;
    const outPicB = all.filter((f) => f.maxOutOfPicBerserk > 1).length, outPicAll = all.filter((f) => f.maxOutOfPicAll > 1).length;
    say(`${mode}: WON ${won.length} of ${all.length}, died ${all.filter((f) => f.end === 'died').length} | hearts lost med ${med(all.map((f) => f.lost))}, worst ${Math.max(...all.map((f) => f.lost))} | secs med ${med(all.map((f) => f.secs))} | Berserk uses ${uses.length}: killed from full ${killed} of ${all.length}, hp lost % med ${pcts.length ? med(pcts).toFixed(1) : '-'} (range ${pcts.length ? `${Math.min(...pcts)}-${Math.max(...pcts)}` : '-'}) | bad tells (in/0.5s after): ${badFights} | off ground/water: ${offGround} (max from post ${Math.max(...all.map((f) => f.maxFromPost))} m) | out of picture >1s: during Berserk ${outPicB} (max ${Math.max(...all.map((f) => f.maxOutOfPicBerserk))} s), whole fight ${outPicAll} (max ${Math.max(...all.map((f) => f.maxOutOfPicAll))} s)`);
    if (mode !== 'noBerserk') expect(uses.length, `${mode} must actually use Berserk`).toBeGreaterThan(0);
  }
  say(`warnings not in his table: ${[...unknown].join(', ') || 'none'}`);
  expect(true).toBe(true);
}, 5_400_000);
