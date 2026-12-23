// THE BLUE KNIGHT ALONE ON HIS SUMMER GROUND (test-only, never to be merged; the Mechanics Lead for the captain, 2026-12-23 16:09): before and after the
// shove's warning goes from 0.4 s to 0.6 s for every heavy. The user's summer build, nobody alive but 2055; the player comes from the fork he faces, with 4
// hearts and with 5, 3 shurikens and Berserk, as in the summer stretch's rows. The frozen stretch players, 40 fights a cell on the same seeds before and
// after. JUDGED: the decent player's wins move by no more than 5 points (2 of 40). KNIGHT_ROW=1 switches it on.
import { expect, it } from 'vitest';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { SUMMER_KEEPERS as K } from '../../world/journey/summerFights';
import { SUMMER_WOOD, summerSwitches } from '../../world/journey/summerWood';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV2, unknown, VERSION } from './stretchPlayersV2.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIGHTS = Number(env.KNIGHT_N ?? 40), LIMIT = 180, SHURIKENS = 3, START = K.find[0]!, NEAR = 26;
/** how long his shoves warned, s, read from the warnings */
const shoveWarns = new Set<number>();
const say = (m: string) => console.log(`[knight] ${m}`);

interface Fight { player: string; hearts: number; seed: number; end: 'won' | 'died' | 'no end'; secs: number; left: number; lost: number; by: Record<string, number>; shoves: number; warnings: number; healed: number; from: number }

function one(base: Level, who: 'decent' | 'ordinary', hearts: number, seed: number): Fight {
  const L = structuredClone(base), rng = new Rng(seed * 4001 + 17);
  L.spawns.enemies = L.spawns.enemies.filter((e) => e.id === K.knight.id);
  (COMBAT as B).shurikenMax = SHURIKENS;
  const sim = new Sim(L);
  const x = START[0] + rng.range(-0.5, 0.5), z = START[1] + rng.range(-0.5, 0.5), yaw = Math.atan2(K.knight.at[0] - x, K.knight.at[1] - z);
  L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
  L.spawns.playerYaw = yaw;
  const player = components.createPlayer(sim, L) as B;
  player.grantAbility('berserk');
  components.spawnEnemies(sim, L);
  const foes = (sim.actors as Actor[]).filter((a) => a !== player), knight = foes[0] as B;
  if (foes.length !== 1 || knight.id !== K.knight.id || knight.view().ninjaClass !== 'heavy') throw new Error(`the knight must be alone: ${foes.map((f) => f.id).join(', ')}`);
  player.health.max = player.health.hp = hearts;
  if (player.maxHp() !== hearts || player.hud().shuriken !== SHURIKENS) throw new Error(`he starts with ${player.maxHp()} hearts and ${player.hud().shuriken} shurikens`);
  const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const passes = (CAMERA as B).cameraPasses; // (the game's lens looks past slim trunks, #521; GameEye calls the plain follow)
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const him = stretchPlayerV2(who, { eye, seed, physics: sim.physics, view: viewOf(foes) });
  const o: Fight = { player: who, hearts, seed, end: 'no end', secs: 0, left: 0, lost: 0, by: {}, shoves: 0, warnings: 0, healed: 0, from: Math.hypot(knight.pos.x - x, knight.pos.z - z) };
  let events: BenchEvent[] = [], last = '?', hp = hearts, struck = 0;
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === knight.id && e.duration > 0) (last = e.kind === 'slash' ? 'shove' : e.kind), o.warnings++, (o.shoves += e.kind === 'slash' ? 1 : 0), e.kind === 'slash' && shoveWarns.add(+e.duration.toFixed(2)); });
  sim.events.on('hit', (e: B) => { if (e.targetId === player.id && e.damage > 0) (struck += e.damage), (o.by[last] = (o.by[last] ?? 0) + e.damage); });
  while (sim.time < LIMIT) {
    if (knight.hp() <= 0) { o.end = 'won'; break; }
    if (!player.alive()) { o.end = 'died'; break; }
    const d = Math.hypot(knight.pos.x - player.pos.x, knight.pos.z - player.pos.z), awake = knight.awareness() !== 'unaware' && d < NEAR;
    let input = awake ? him.decide(senseFor(sim, player, foes, events)) : null;
    if (!awake) input = scriptedInput(['forward'], [], [], Math.atan2(knight.pos.x - player.pos.x, knight.pos.z - player.pos.z));
    queue.push(input);
    events = [];
    sim.step(eye.see(queue.length > lag ? queue.shift()! : null), FIXED_DT);
    const now = Math.max(0, player.hp()), back = now - (hp - struck);
    if (back > 0 && now > 0) o.healed += back;
    (hp = now), (struck = 0);
  }
  o.secs = +sim.time.toFixed(1);
  o.left = Math.max(0, player.hp());
  o.lost = Object.values(o.by).reduce((a, b) => a + b, 0);
  return o;
}

const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

it.runIf(env.KNIGHT_ROW === '1')('the blue knight alone', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off on this build');
  rules.regenByWaiting = false;
  summerSwitches(true);
  (K as { on: boolean }).on = true;
  (SUMMER_WOOD.quiet as { on: boolean }).on = true;
  const L = buildJourney(1);
  say(`base ${env.KNIGHT_BASE ?? '?'} | ${VERSION} | knight ${K.knight.id} alone at (${K.knight.at.join(', ')}), the player from the fork (${START.join(', ')}), ${SHURIKENS} shurikens, Berserk | hearts by waiting: off | ${FIGHTS} fights a cell, seeds 1 to ${FIGHTS}`);
  for (const who of ['decent', 'ordinary'] as const) for (const hearts of [4, 5]) {
    const all: Fight[] = [];
    for (let seed = 1; seed <= FIGHTS; seed++) { const f = one(L, who, hearts, seed); all.push(f); console.log(`[knight fight] ${JSON.stringify(f)}`); }
    const won = all.filter((f) => f.end === 'won'), kinds = [...new Set(all.flatMap((f) => Object.keys(f.by)))].sort();
    say(`${who}, ${hearts} hearts: WON ${won.length} of ${all.length}, died ${all.filter((f) => f.end === 'died').length}, no end ${all.filter((f) => f.end === 'no end').length} | hearts left of the won: median ${med(won.map((f) => f.left))}, worst ${Math.min(...won.map((f) => f.left))} | hearts lost, median ${med(all.map((f) => f.lost))} | secs, median ${med(all.map((f) => f.secs))} | shoves drawn ${all.reduce((a, f) => a + f.shoves, 0)} of ${all.reduce((a, f) => a + f.warnings, 0)} warnings | hearts lost to: ${kinds.map((k) => `${k} ${all.reduce((a, f) => a + (f.by[k] ?? 0), 0)}`).join(', ')} | healed ${all.reduce((a, f) => a + f.healed, 0)}`);
  }
  say(`the shove warned for ${[...shoveWarns].join(' / ') || 'NO SHOVE WAS DRAWN'} s`);
  say(`warnings not in his table: ${[...unknown].join(', ') || 'none'}`);
  expect(true).toBe(true);
}, 5_400_000);
