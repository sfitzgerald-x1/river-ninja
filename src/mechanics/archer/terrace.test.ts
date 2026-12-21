// THE LEG-3 TERRACE ROWS (the no-draw zones' measured bar, the lead's ruling): on the REAL journey level (buildJourney, seed),
// the REAL player and the real enemies of K2 (group 231: archer 2101 + two blades) and K3 (group 232: archer 2104, two
// hidden blades 2105 / 2106, phantom 2107), the combat bench's decent bot fighting.
//   (i)  K2 ALONE: the player starts south of K2 and fights group 231 (K3 not spawned).
//   (ii) K2 LEFT ALIVE, THEN K3: both groups spawned; the player starts south of K3's trigger and fights group 232 only —
//        K2's archer 2101 stands at its post 24 m south-west of K3's trigger, in range of K3's terrace.
// Per row: wins (the fought group cleared), deaths, pips lost by source, and 2101's arrows: loosed at all, loosed while
// he stands on K3's ground (its ambush zone), its draws refused / called off for the zone.
// MEASURE=1 [ROW=i|ii] [N=20] [SEED=1] [ZONES=0 (the rule off: main's archer)]
import { expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat/kit';
import { decentBot, type BenchEvent, type BotSense } from '../combat/bench';
import { createPlayer } from '../player';
import { byClass, spawnEnemies } from '../shared/enemy';
import { chestOf } from '../shared/targeting';
import { ARCHER_AI } from './index';
import { ROSTER } from './testkit';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const K3_TRIGGER = { x: 36, y: 47.8, z: 414 };
const K3_R = 3;
const DEAD = new Set(['dead', 'assassinated']);
const MARGIN0 = Number(ENV.MARGIN ?? ARCHER_AI.noDraw.ambushMargin);

type Row = { killed2101: boolean; hitAt: string[]; won: boolean; died: boolean; t: number; pips: Record<string, number>; arrows2101: number; arrowsOnK3: number; refused: number; calledOff: number; answers: number; hitsOnK3: number; role2101: Record<string, number> };

function run(row: 'i' | 'ii', seed: number, levelSeed: number): Row {
  const L0 = buildJourney(levelSeed);
  const groups = row === 'i' ? [231] : [231, 232];
  const fought = row === 'i' ? 231 : 232;
  const L: Level = { ...L0, spawns: { ...L0.spawns, enemies: L0.spawns.enemies.filter((e) => groups.includes(e.groupId)).map((e) => ({ ...e, pos: { ...e.pos } })) as EnemySpawn[] } };
  const rng = new Rng(seed * 7919 + (row === 'i' ? 1 : 2));
  // the start: south of the fought group's ground, on the road (± 1.5 m across)
  // (row ii: on K3's terrace, south of its trigger — the enemies coder's K3 start (36, 47.85, 409.5) — as a player who walked the
  // road up onto it; the ground below the terrace face does not reach it in a straight walk)
  const start = row === 'i' ? { x: 50 + (rng.next() - 0.5) * 3, z: 372, y: 60 } : { x: 36 + (rng.next() - 0.5) * 2, z: 409, y: 49 };
  const sim = new Sim(L);
  const gy = sim.physics.groundHeight(start.x, start.z, start.y).y;
  const kit = createCombatKit();
  const player = createPlayer({ spawn: { x: start.x, y: gy, z: start.z }, yaw: 0, combat: kit.combat, autoRespawn: false });
  sim.add(player);
  (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
  // THE GAME's ROSTER (testkit ROSTER: every authored class by its own constructor — #455: bandits and heavies came out as
  // blades through the old three-class factory)
  const enemies = spawnEnemies(L, { ninja: byClass(ROSTER) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const archer = enemies.find((e) => e.id === 2101) as unknown as { zoneStats: { refused: number; answers: number }; aborts: Record<string, number>; debug(): { role?: string }; inNoDrawZone(c: unknown, p: Vec3): boolean } | undefined;
  if (ENV.ZONES === '0') Object.assign(ARCHER_AI.noDraw, { shrineR: -1e9, ambushMargin: -1e9 }); // (both rules off: main's archer)
  else if (ENV.MARGIN) (ARCHER_AI.noDraw as { ambushMargin: number }).ambushMargin = Number(ENV.MARGIN);
  const targets = enemies.filter((e) => e.groupId === fought);
  const pips: Record<string, number> = {};
  let arrows2101 = 0;
  let arrowsOnK3 = 0;
  let hitsOnK3 = 0;
  const hitAt: string[] = [];
  // (the meter's own K3 ground: the trigger ± (radius + the rule's margin as built), fixed so a run with the rule off is
  // measured on the same ground)
  const M = MARGIN0;
  const onK3 = (p: Vec3) => Math.hypot(p.x - K3_TRIGGER.x, p.z - K3_TRIGGER.z) <= K3_R + M && Math.abs(p.y - K3_TRIGGER.y) <= 3 + M;
  sim.events.on('hit', (e) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    const by = enemies.find((a) => a.id === e.attackerId);
    const k = by ? `${by.id}/${(by as unknown as { view(): { ninjaClass?: string } }).view().ninjaClass ?? 'blade'}` : String(e.attackerId);
    pips[k] = (pips[k] ?? 0) + e.damage;
    if (e.attackerId === 2101 && onK3(player.pos)) hitsOnK3 += e.damage;
    if (e.attackerId === 2101) hitAt.push(`${Math.hypot(player.pos.x - K3_TRIGGER.x, player.pos.z - K3_TRIGGER.z).toFixed(1)}/${(player.pos.y - K3_TRIGGER.y).toFixed(1)}`);
  });
  let prevShot = '';
  const role2101: Record<string, number> = {};
  const bot = decentBot()(new Rng(seed * 31 + 7));
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  let seen = 0;
  const step = (inp = emptyInput()) => sim.step(inp, FIXED_DT);
  for (let i = 0; i < 12; i++) step();
  // the fought group knows he is coming (as from the road): alerted; K2's archer left alone as it is (alert on sight)
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  if (row === 'i') for (const e of targets) e.notice(ctx(), player.pos, 'group');
  // (row ii: K2 LEFT ALIVE — he ran past it: its group is alert to him as he reaches K3's terrace)
  else for (const e of enemies.filter((x) => x.groupId === 231)) e.notice(ctx(), player.pos, 'group');
  const maxT = Number(ENV.MAXT ?? 120);
  let died = false;
  for (let k = 0; k < maxT / FIXED_DT && targets.some((e) => e.alive()); k++) {
    if (!player.alive()) {
      died = true;
      break;
    }
    const events = log.slice(seen);
    seen = log.length;
    const sense: BotSense = {
      t: sim.time,
      me: player.view(),
      hp: player.hud().hp,
      ammo: player.hud().shuriken,
      abilities: player.hud().abilities ?? [],
      prompt: player.hud().prompt,
      enemies: targets.map((e) => e.view()).filter((v) => !DEAD.has(v.anim)),
      projectiles: sim.projectiles.map((p) => p.view()).filter((v) => v.owner !== player.faction && !v.stuck),
      events,
      dist: (v) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
      chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1.0, z: v.pos.z }),
      aim: (target, down = [], pressed = [], released = []) => {
        const from = chestOf(player);
        const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
        const l = Math.hypot(d.x, d.y, d.z) || 1;
        const u = { x: d.x / l, y: d.y / l, z: d.z / l };
        const inp = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
        inp.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
        inp.aimDir = u;
        inp.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
        return inp;
      },
    };
    if (ENV.TRACE === '1' && k % 300 === 0) console.log(`TR ${sim.time.toFixed(0)} P (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}) hp ${player.hp()} targets ${targets.map((e) => `${e.id}:${e.view().anim}@(${e.pos.x.toFixed(0)},${e.pos.y.toFixed(0)},${e.pos.z.toFixed(0)})`).join(' ')}`);
    step(bot(sense));
    if (archer) {
      const a = archer as unknown as { shot: string; alive(): boolean };
      if (a.alive()) {
        if (a.shot === 'release' && prevShot !== 'release') {
          arrows2101++;
          if (onK3(player.pos)) arrowsOnK3++;
        }
        prevShot = a.shot;
        const r = archer.debug().role ?? '?';
        role2101[r] = (role2101[r] ?? 0) + FIXED_DT;
      }
    }
  }
  const won = !targets.some((e) => e.alive());
  const killed2101 = !!archer && !(archer as unknown as { alive(): boolean }).alive();
  return { killed2101, hitAt, won, died, t: sim.time, pips, arrows2101, arrowsOnK3, refused: archer?.zoneStats.refused ?? 0, calledOff: archer?.aborts.zone ?? 0, answers: archer?.zoneStats.answers ?? 0, hitsOnK3, role2101 };
}

it.runIf(ENV.MEASURE === '1')('the leg-3 terrace rows', { timeout: 14_400_000 }, () => {
  const row = (ENV.ROW ?? 'ii') as 'i' | 'ii';
  const N = Number(ENV.N ?? 20);
  const levelSeed = Number(ENV.SEED ?? 1);
  const rs: Row[] = [];
  for (let s = 1; s <= N; s++) rs.push(run(row, s, levelSeed));
  const sum = (f: (r: Row) => number) => rs.reduce((q, r) => q + f(r), 0);
  const pips: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.pips)) pips[k] = (pips[k] ?? 0) + v;
  const roles: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.role2101)) roles[k] = (roles[k] ?? 0) + v;
  const lost = rs.map((r) => Object.values(r.pips).reduce((a, b) => a + b, 0)).sort((a, b) => a - b);
  console.log(`TERRACE row ${row} level seed ${levelSeed} zones ${ENV.ZONES === '0' ? 'OFF' : `on (margin ${ARCHER_AI.noDraw.ambushMargin} m)`}: won ${rs.filter((r) => r.won).length}/${N}, died ${rs.filter((r) => r.died).length}, timeouts ${rs.filter((r) => !r.won && !r.died).length}; pips lost median ${lost[Math.floor(N / 2)]}; pips by source ${JSON.stringify(pips)}; 2101: arrows loosed ${sum((r) => r.arrows2101)}, of them with him on K3's ground ${sum((r) => r.arrowsOnK3)}, pips dealt on K3's ground ${sum((r) => r.hitsOnK3)}, killed ${rs.filter((r) => r.killed2101).length}/${N}, draws refused (zone) ${sum((r) => r.refused)}, called off (zone) ${sum((r) => r.calledOff)}, answers ${sum((r) => r.answers)}; 2101's time by role ${JSON.stringify(Object.fromEntries(Object.entries(roles).map(([k, v]) => [k, +v.toFixed(0)])))}`);
  console.log(`TERRACE 2101's hits on him (m from K3's trigger / height over it): ${rs.flatMap((r) => r.hitAt).join(' ')}`);
  expect(rs.length).toBe(N);
});
