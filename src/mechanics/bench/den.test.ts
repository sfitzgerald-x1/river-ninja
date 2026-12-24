// THE LIVE MAPLE DEN — FROZEN PLAYERS v4b WIN-COUNT ROW (slow set; Mechanics Lead, 2026-12-24).
// Plays the live maple den on seed 1 (full level + HeartBattles + prepareNav, start (46, 229), 5 hearts, 3 shurikens, Berserk,
// hearts by waiting off, 20 fights each for decent and ordinary) with the frozen v4b players in this folder.
//
// Bars (unchanged; no upper end):
//   - decent wins >= 16 of 20
//   - ordinary wins >= 10 of 20
//   - zeros: 0 unwarned hits, 0 two warnings open in one lane, 0 outsiders, 0 fights without an end
//
// Machine note: plain main gave 17/20 decent and 14/20 ordinary both in Podman on macOS (arm64) and on GitHub (x64).
// Because different CPU architectures can play a few seeds differently, every run prints its machine in its output;
// the row must hold on the machine the slow set runs on, and if two machines ever fall on opposite sides of a bar,
// this row fails visibly rather than hiding it.
import { describe, expect, it } from 'vitest';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { DEN_FIGHT } from '../../world/journey/denFight';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV4, unknown, VERSION } from './stretchPlayersV4.testkit';

const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined>; platform: string; arch: string } }).process;
const MACHINE = `${proc.env.GITHUB_ACTIONS === 'true' ? 'GitHub' : 'local/Podman'} (${proc.platform}/${proc.arch})`;

type LooseActor = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIGHTS = 20, LIMIT = 180, HEARTS = 5, SHURIKENS = 3, NEAR = 28;
const START = [46, 229] as const, INTO = [57, 244] as const;
const THREE: number[] = [DEN_FIGHT.ronin.id, DEN_FIGHT.sorcerer.id, DEN_FIGHT.berserker.id];
const NAME: Record<number, string> = { [DEN_FIGHT.ronin.id]: 'ronin', [DEN_FIGHT.sorcerer.id]: 'sorcerer', [DEN_FIGHT.berserker.id]: 'berserker' };

interface Fight {
  player: 'decent' | 'ordinary';
  seed: number;
  end: 'won' | 'died' | 'no end';
  fightSecs: number;
  lost: number;
  unwarned: number;
  twoTellSteps: number;
  outsiders: number;
  casts: number;
  rains: number;
  midCastStars: number;
}

function playOne(base: Level, who: 'decent' | 'ordinary', seed: number): Fight {
  const L = structuredClone(base), rng = new Rng(seed * 4001 + 73);
  (COMBAT as LooseActor).shurikenMax = SHURIKENS;
  const x = START[0] + rng.range(-0.5, 0.5), z = START[1] + rng.range(-0.5, 0.5);
  const yaw = Math.atan2(INTO[0] - x, INTO[1] - z);
  const sim = new Sim(L, { activation: true });
  L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
  L.spawns.playerYaw = yaw;
  const battles = new HeartBattles(L, null, { sim, spawn: (s) => components.spawnSome(sim, L, s) });
  const player = components.createPlayer(sim, L) as LooseActor;
  player.grantAbility('berserk');
  components.spawnEnemies(sim, L);
  prepareNav(sim.physics);
  const denState = () => battles.list().find((b) => b.groupId === DEN_FIGHT.group)?.state;
  if (!denState()) throw new Error(`no battle for group ${DEN_FIGHT.group} on this level`);
  player.health.max = player.health.hp = HEARTS;
  const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const passes = (CAMERA as LooseActor).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as LooseActor).follow = (feet: Vec3, dt: number, ph: LooseActor, opts: LooseActor = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const allNow = () => (sim.actors as Actor[]).filter((a) => a !== player);
  const him = stretchPlayerV4(who, { eye, seed, physics: sim.physics, view: (id) => viewOf(allNow())(id) });
  let events: BenchEvent[] = [], fightAt: number | null = null, wasRain = false;
  let lost = 0, unwarned = 0, twoTellSteps = 0, casts = 0, rains = 0, midCastStars = 0;
  const warnedAt = new Map<number, number>(), outSet = new Set<string>();
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => {
    if (e.duration <= 0) return;
    warnedAt.set(e.enemyId, sim.time);
    if (e.enemyId === DEN_FIGHT.sorcerer.id) casts++;
    if (!THREE.includes(e.enemyId) && denState() === 'fighting') outSet.add(`#${e.enemyId}:${e.kind}`);
  });
  sim.events.on('groundTell', (e: LooseActor) => {
    warnedAt.set(e.ownerId, sim.time);
    if (!THREE.includes(e.ownerId) && denState() === 'fighting') outSet.add(`#${e.ownerId}:${e.kind}`);
  });
  sim.events.on('hit', (e: LooseActor) => {
    if (e.targetId === DEN_FIGHT.sorcerer.id && e.damage > 0 && e.kind === 'shuriken') {
      const sv = allNow().find((a) => a.id === DEN_FIGHT.sorcerer.id)?.view() as LooseActor;
      if (sv?.castPhase === 'charge' || sv?.castPhase === 'release') midCastStars++;
    }
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    lost += e.damage;
    if (!THREE.includes(e.attackerId)) outSet.add(`#${e.attackerId}:hit(${e.kind})`);
    const w = warnedAt.get(e.attackerId);
    if (w === undefined || sim.time - w > 8) unwarned++;
  });
  let end: Fight['end'] = 'no end';
  while (sim.time < LIMIT) {
    const st = denState();
    if (st === 'won') { end = 'won'; break; }
    if (!player.alive()) { end = 'died'; break; }
    if (st === 'fighting' && fightAt === null) fightAt = sim.time;
    const all = allNow();
    const foes = all.filter((a) => a.hp() > 0 && (a as LooseActor).awareness?.() !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < NEAR);
    let input: InputState | null = foes.length && st === 'fighting' ? him.decide(senseFor(sim, player, foes, events)) : null;
    if (!input) {
      const tx = st === 'fighting' ? DEN_FIGHT.circle.at[0] : INTO[0], tz = st === 'fighting' ? DEN_FIGHT.circle.at[1] : INTO[1];
      input = scriptedInput(['forward'], [], [], Math.atan2(tx - player.pos.x, tz - player.pos.z));
    }
    queue.push(input);
    events = [];
    const sent = eye.see(queue.length > lag ? queue.shift()! : null);
    sent.fovY = (eye.cam.fov * Math.PI) / 180;
    sent.aspect = 16 / 9;
    sim.step(sent, FIXED_DT);
    battles.step(sim.context(sent, FIXED_DT));
    const liveThree = allNow().filter((a) => THREE.includes(a.id) && a.hp() > 0);
    const sorcView = liveThree.find((a) => a.id === DEN_FIGHT.sorcerer.id)?.view() as LooseActor;
    const isRain = !!(sorcView && sorcView.castPattern === 'fan' && (sorcView.castPhase === 'charge' || sorcView.castPhase === 'release'));
    if (isRain && !wasRain) rains++;
    wasRain = isRain;
    if (liveThree.filter((a) => a.view().telegraph !== undefined).length > 1) twoTellSteps++;
  }
  return {
    player: who, seed, end,
    fightSecs: +(fightAt === null ? 0 : sim.time - fightAt).toFixed(1),
    lost, unwarned, twoTellSteps, outsiders: outSet.size, casts, rains, midCastStars,
  };
}

const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

describe('the live maple den (frozen players v4b)', () => {
  it(`decent wins >= 16/20 and ordinary wins >= 10/20 with all zeros [${MACHINE}]`, () => {
    const rules = HEALTH_RULES as unknown as Record<string, unknown>;
    const prevRegen = rules.regenByWaiting;
    const prevShuriken = (COMBAT as LooseActor).shurikenMax;
    if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off on this build');
    rules.regenByWaiting = false;
    try {
      const L = buildJourney(1);
      const bars: Readonly<Record<'decent' | 'ordinary', number>> = { decent: 16, ordinary: 10 };
      for (const who of ['decent', 'ordinary'] as const) {
        const all = Array.from({ length: FIGHTS }, (_, k) => playOne(L, who, k + 1));
        const won = all.filter((f) => f.end === 'won').length;
        const noEnd = all.filter((f) => f.end === 'no end').length;
        const unw = all.reduce((a, f) => a + f.unwarned, 0);
        const two = all.filter((f) => f.twoTellSteps > 0).length;
        const out = all.filter((f) => f.outsiders > 0).length;
        console.log(
          `[bench/den] ${MACHINE} | ${VERSION} | ${who}: WON ${won}/${FIGHTS} (bar >=${bars[who]}) | ` +
          `lost med ${med(all.map((f) => f.lost))} worst ${Math.max(...all.map((f) => f.lost))} | ` +
          `fight med ${med(all.map((f) => f.fightSecs))} s | ` +
          `casts ${all.reduce((a, f) => a + f.casts, 0)}, rains ${all.reduce((a, f) => a + f.rains, 0)} (in ${all.filter((f) => f.rains > 0).length} fights), mid-cast stars ${all.reduce((a, f) => a + f.midCastStars, 0)} | ` +
          `zeros: unwarned ${unw}, two-in-lane ${two}, outsiders ${out}, no-end ${noEnd}`,
        );
        expect(won, `${who} wins on ${MACHINE} (${NAME[DEN_FIGHT.ronin.id]}/${NAME[DEN_FIGHT.sorcerer.id]}/${NAME[DEN_FIGHT.berserker.id]})`).toBeGreaterThanOrEqual(bars[who]);
        expect(unw, `${who} hits without warning`).toBe(0);
        expect(two, `${who} fights with two warnings open in one lane`).toBe(0);
        expect(out, `${who} fights with outsiders`).toBe(0);
        expect(noEnd, `${who} fights without an end`).toBe(0);
      }
      expect([...unknown], 'warnings not in v4b table').toEqual([]);
    } finally {
      rules.regenByWaiting = prevRegen;
      (COMBAT as LooseActor).shurikenMax = prevShuriken;
    }
  }, 1_800_000);
});
