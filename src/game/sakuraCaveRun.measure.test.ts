// PAST THE LIVING WATCHTOWER CAMP TO THE HIDDEN SHURIKEN IN THE CAVE, AND OUT AGAIN (the Mechanics Lead's bar): a decent player with 4 hearts and
// 3 shurikens gets out alive every time and loses at most 2 hearts at the median, the archer's hits counted. One line a run, `CAVE RUN …`, and one a set.
// HOLD=5: he looks round in there for 5 s first (the Mechanics Lead: a hidden find, the first time; the same bar).
// The cave without the living camp's own noticing: sakuraNiche.test.ts. MEASURE=1 (RUNS=20) (HOLD=5) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { distXZ, Rng, yawOf, type Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { decentBot, hintFor, type BenchEvent, type Bot, type BotSense } from '../mechanics/combat/bench';
import type { EnemyActor } from '../mechanics/shared/enemy';
import { chestOf } from '../mechanics/shared/targeting';
import { COMBAT, MOVE } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { Finds } from './finds';
import { PICKUP_HEIGHT, PICKUP_RADIUS } from './pickups';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), DEAD = new Set(['dead', 'assassinated']);
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;

type P2 = readonly [number, number];
type SetName = 'RUNS OUT' | 'FIGHTS' | 'ROUSED';
type Place = 'path' | 'camp' | 'trail' | 'mouth' | 'inside';

const ARCHER = 2509, BANDITS = [2507, 2508];
const ROW = {
  hearts: 4, shurikens: 3,
  /** m from the camp's opening, as the crow flies: where he starts (12 or more, with 1.2 m of scatter), and where he is out */
  start: 14, out: 12,
  /** s: a run's length, and in reach of the find */
  limit: 120, hold: Number(env.HOLD ?? 0.5),
  /** s from seeing a tell to acting on it, and ± (sakuraRows' `past`) */
  react: 0.25, jitter: 0.04,
  /** m: an arrow that will pass this near to his chest is one to dodge */
  arrow: 0.8,
  /** he strikes his way free: a bandit this near (m), this far off his way (degrees), and no headway (0.3 m) for this long (s) */
  bar: { near: 2, off: 60, stuck: 1, headway: 0.3 },
  /** he who fights: begins and ends (m); a bandit he has not seen for `lost` s he no longer aims at, and with none seen for `quit` s he goes on */
  fight: { from: 6, to: 8, lost: 1, quit: 3 },
  /** the bar: hearts lost at the median */
  median: 2,
};

describe.runIf(env.MEASURE === '1')('the hidden shuriken behind the living watchtower camp: in and out again', () => {
  const C = S.cave, trail = sakuraTrail(), OPENING: P2 = [S.watch.opening[0], S.watch.opening[1]];
  const [X0, X1, Z0, Z1] = [Math.min(...C.sides.map((s) => s[0])), Math.max(...C.sides.map((s) => s[2])), Math.min(...C.sides.map((s) => s[1])), Math.max(...C.sides.map((s) => s[3]))], ROOF = C.roof[0][4];
  const off = (p: P2, q: { x: number; z: number }) => Math.hypot(p[0] - q.x, p[1] - q.z), gap = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let level: Level, find: Vec3, way: P2[], lineIn: P2[], lineOut: P2[];

  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = CAVE_GROUND_ON.on = true;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
    const path = (id: string): P2[] => level.paths!.find((q) => q.id === id)!.points.map((q) => [q.x, q.z] as const);
    find = level.finds!.find((f) => f.id === C.find.id)!.pos;
    way = path('sakura-cave-way');
    const by = trail.reduce((b, p, i) => (gap(p, OPENING) < gap(trail[b], OPENING) ? i : b), 0);
    let from = by, to = by;
    while (from > 0 && gap(trail[from], OPENING) < ROW.start) from--;
    while (to < trail.length - 1 && gap(trail[to], OPENING) < ROW.out) to++;
    // (round the screen by the camp's own side path; then between the tower's stair and the cart, z -69.5 and -71.5)
    const camp = path('sakura-hollow'), past: P2[] = [[55.5, -70.5], [58.4, -70.5]];
    lineIn = [...trail.slice(from, by), ...camp, ...past, ...way, [72, -69.7], [72.7, -68.8]];
    // (out, and on along the trail: the way he was going before the camp)
    lineOut = [[71.9, -69.8], ...[...way].reverse(), ...[...past].reverse(), ...[...camp].reverse(), ...trail.slice(by + 1, to + 1)];
  }, 300_000);

  const reaches = (q: Vec3) => Math.hypot(find.x - q.x, find.z - q.z) <= PICKUP_RADIUS && Math.abs(find.y - q.y) <= PICKUP_HEIGHT;
  const inCave = (q: Vec3) => q.x > X0 && q.x < X1 && q.z > Z0 && q.z < Z1 && q.y < ROOF;
  const placeOf = (q: Vec3): Place => {
    if (off([70.4, -70], q) < 1.5) return 'mouth';
    if (inCave(q)) return 'inside';
    if (way.some((p) => off(p, q) < 2)) return 'trail';
    const [x, z, r] = S.clearings.hollow as readonly [number, number, number];
    return off([x, z], q) < r || (q.z > OPENING[1] && q.x > 46) ? 'camp' : 'path';
  };
  const text = (q: Vec3) => `${placeOf(q)} (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
  const sees = (ph: PhysicsWorld, a: Actor, b: Actor) => ph.lineOfSight(chestOf(a), chestOf(b));
  /** may a body go straight from here to there? (both its sides, half a metre over the ground) */
  const clearWalk = (ph: PhysicsWorld, a: Vec3, [x, z]: P2) => {
    const l = Math.hypot(x - a.x, z - a.z) || 1, sx = (-(z - a.z) / l) * 0.3, sz = ((x - a.x) / l) * 0.3, y = ph.terrainHeight(x, z) + 0.5;
    return [-1, 1].every((s) => ph.lineOfSight({ x: a.x + sx * s, y: a.y + 0.5, z: a.z + sz * s }, { x: x + sx * s, y, z: z + sz * s }));
  };

  const play = (set: SetName, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level), ph = sim.physics, log: BenchEvent[] = [];
    const x = lineIn[0][0] + rng.range(-0.8, 0.8), z = lineIn[0][1] + rng.range(-0.8, 0.8);
    const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x, y: ph.groundHeight(x, z).y, z }, playerYaw: Math.atan2(lineIn[1][0] - x, lineIn[1][1] - z) } });
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === ARCHER || BANDITS.includes(e.id)));
    const men = BANDITS.map((id) => sim.actors.find((a) => a.id === id) as EnemyActor), she = sim.actors.find((a) => a.id === ARCHER)!, hp0 = p.hp(), ammo0 = p.hud().shuriken;
    const finds = Finds.of(level, null, level.finds?.length ?? 0), reaction = () => ROW.react + rng.range(-ROW.jitter, ROW.jitter);

    // ---- what is counted
    const arrows: Record<Place, number> = { path: 0, camp: 0, trail: 0, mouth: 0, inside: 0 };
    let [lost, byArcher, draws, killer] = [0, 0, 0, ''];
    const foes = men.map((m) => ({ m, noticed: '', alert: '', blows: 0, near: Infinity, inside: false, hidden: 0, longest: 0, from: '', since: '' }));
    // ---- what he sees coming (`react`: not before he has seen it, and then a human's while later)
    const blows: { id: number; hits: number; react: number }[] = [], flying = new Map<number, number>();
    let drawSeen = Infinity;

    sim.events.on('maxShurikenUp', (e) => components.setShurikenMax(e.shurikenMax, e.gained)); // (as main.ts does)
    sim.events.on('playerDamaged', (e) => { lost += e.amount; });
    sim.events.on('hit', (e) => {
      if (e.targetId !== p.id) return;
      if (e.attackerId === ARCHER) { byArcher += e.damage; arrows[placeOf(p.pos)] += e.damage; }
      if (e.killed) killer = e.attackerId === ARCHER ? 'the archer' : `bandit ${e.attackerId}`;
    });
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === ARCHER && e.kind === 'shoot') { draws++; drawSeen = sees(ph, p, she) ? sim.time + reaction() : Infinity; return; }
      const f = foes.find((q) => q.m.id === e.enemyId);
      if (f) f.blows++;
      blows.push({ id: e.enemyId, hits: sim.time + e.duration, react: Infinity });
    });
    sim.events.onAny((type, e) => log.push({ type, p: e as unknown as Record<string, unknown>, time: sim.time }));

    const lead = MOVE.dodgeIFrameStart + FIXED_DT * 2;
    /** a blow or an arrow he has seen coming lands now */
    const threatened = (): boolean => {
      const me = chestOf(p);
      let now = false;
      for (const b of blows) {
        const a = b.hits > sim.time ? sim.actors.find((q) => q.id === b.id) : undefined;
        if (!a?.alive()) continue;
        if (b.react === Infinity && sees(ph, p, a)) b.react = sim.time + reaction();
        now ||= sim.time >= b.react && b.hits - sim.time <= lead && distXZ(a.pos, p.pos) < 4.5;
      }
      for (const q of sim.projectiles) {
        const v = q.view();
        if (v.owner === p.faction || v.stuck) continue;
        if (!flying.has(v.id) && ph.lineOfSight(me, v.pos)) flying.set(v.id, sim.time + reaction());
        const d = { x: me.x - v.pos.x, y: me.y - v.pos.y, z: me.z - v.pos.z }, speed = Math.hypot(v.vel.x, v.vel.y, v.vel.z) || 1;
        const t = (d.x * v.vel.x + d.y * v.vel.y + d.z * v.vel.z) / (speed * speed), miss = Math.hypot(d.x - v.vel.x * t, d.y - v.vel.y * t, d.z - v.vel.z * t);
        // (he times it by her draw, if he saw that; else by the arrow alone. Either way he must see the arrow)
        now ||= flying.has(v.id) && sim.time >= Math.min(flying.get(v.id)!, drawSeen) && t > 0 && t <= lead && miss < ROW.arrow;
      }
      return now;
    };

    // ---- he who fights: `decentBot`, fed as in sakuraRows.measure.test.ts
    const lastSeen = new Map<number, number>();
    let bot: Bot | null = null, seen = 0, fights = 0, fought = 0;
    const aim: BotSense['aim'] = (q, down = [], pressed = [], released = []) => {
      const f = chestOf(p), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
      const i = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
      i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
      return i;
    };
    const sense = (events: BenchEvent[]): BotSense => {
      const hud = p.hud();
      return {
        t: sim.time, me: p.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt, events,
        enemies: men.filter((m) => m.alive() && sim.time - (lastSeen.get(m.id) ?? -Infinity) <= ROW.fight.lost).map((m) => m.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: sim.projectiles.map((q) => q.view()).filter((v) => v.owner !== p.faction && !v.stuck),
        dist: (v) => distXZ(v.pos, p.pos), chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }), aim,
      };
    };

    // ---- his way
    let line: readonly P2[] = [], rest: number[] = [], k = 0, best = Infinity, since = 0, snags = 0, struckAt = -Infinity;
    const again = () => { best = Infinity; since = sim.time; };
    const take = (l: readonly P2[]) => {
      line = l; k = 0; rest = l.map(() => 0);
      for (let i = l.length - 2; i >= 0; i--) rest[i] = rest[i + 1] + gap(l[i], l[i + 1]);
      again();
    };
    /** back to his line: its nearest place he can walk straight to */
    const rejoin = () => {
      const near = line.map((q, i) => ({ i, d: off(q, p.pos) })).filter((q) => q.d < 15).sort((a, b) => a.d - b.d).find((q) => clearWalk(ph, p.pos, line[q.i]));
      if (near) k = near.i;
      again();
    };
    const run = (blow: boolean): InputState => {
      while (k < line.length - 1 && (off(line[k], p.pos) < 0.6 || off(line[k + 1], p.pos) < off(line[k], p.pos))) k++;
      const yaw = Math.atan2(line[k][0] - p.pos.x, line[k][1] - p.pos.z), left = off(line[k], p.pos) + rest[k];
      if (left < best - ROW.bar.headway) { best = left; since = sim.time; }
      if (blow) return scriptedInput(['forward'], ['dodge'], [], yaw);
      let hop = false;
      if (sim.time - since >= ROW.bar.stuck) {
        const bars = men.filter((m) => m.alive() && distXZ(m.pos, p.pos) < ROW.bar.near && Math.cos(Math.atan2(m.pos.x - p.pos.x, m.pos.z - p.pos.z) - yaw) > Math.cos((ROW.bar.off * Math.PI) / 180) && sees(ph, p, m)).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
        if (bars) {
          const press = sim.time - struckAt > 0.12;
          if (press) struckAt = sim.time;
          return aim({ x: bars.pos.x, y: bars.pos.y + 1, z: bars.pos.z }, [], press ? ['attack'] : []);
        }
        // (nobody bars it: something else holds him, or he was knocked off his line. He looks for it again, and every second time he jumps too)
        hop = ++snags % 2 === 0;
        rejoin();
      }
      return scriptedInput(['forward'], hop ? ['jump'] : [], [], yaw);
    };

    let [took, out, held, roused, back] = [-1, -1, 0, false, false];
    take(lineIn);
    while (sim.time < ROW.limit && p.alive() && out < 0) {
      const events = log.slice(seen);
      seen = log.length;
      for (const m of men) if (m.alive() && sees(ph, p, m)) lastSeen.set(m.id, sim.time);
      if (set === 'ROUSED' && !roused && off(OPENING, p.pos) < 2) {
        roused = true;
        for (const m of men) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
      }
      if (!back && took >= 0 && held >= ROW.hold) { back = true; take(lineOut); }

      const blow = threatened();
      if (set === 'FIGHTS' && back) {
        const living = men.filter((m) => m.alive()), last = Math.max(...living.map((m) => lastSeen.get(m.id) ?? -Infinity));
        if (!bot && living.some((m) => lastSeen.get(m.id) === sim.time && distXZ(m.pos, p.pos) < ROW.fight.from)) { bot = decentBot(hintFor())(rng); fights++; }
        else if (bot && (!living.some((m) => distXZ(m.pos, p.pos) < ROW.fight.to) || sim.time - last > ROW.fight.quit)) { bot = null; rejoin(); }
      }
      let input: InputState;
      if (bot) { input = bot(sense(events)); fought += FIXED_DT; }
      else if (!back && reaches(p.pos)) {
        held += FIXED_DT;
        again();
        input = blow ? scriptedInput(['forward'], ['dodge'], [], Math.atan2(find.x - p.pos.x, find.z - p.pos.z)) : emptyInput();
      } else input = run(blow);
      sim.step(input, FIXED_DT);
      if (finds.step(p, sim.physics, sim.events)) took = sim.time;

      for (const f of foes) {
        const { m } = f, a = m.awareness();
        if (!m.alive()) continue;
        if (!f.noticed && a !== 'unaware') f.noticed = `${sim.time.toFixed(1)} s, he at the ${text(p.pos)}`;
        if (!f.alert && a === 'alert') f.alert = `${sim.time.toFixed(1)} s`;
        f.near = Math.min(f.near, distXZ(m.pos, find));
        f.inside ||= inCave(m.pos);
        if (!f.noticed || !p.alive()) continue;
        if (sees(ph, m, p)) { f.hidden = 0; continue; }
        if (!f.hidden) f.since = text(p.pos);
        f.hidden += FIXED_DT;
        if (f.hidden > f.longest) { f.longest = f.hidden; f.from = f.since; }
      }
      if (back && !bot && k >= line.length - 1 && off(line[line.length - 1], p.pos) < 2) out = sim.time;
    }

    const end = out >= 0 ? '' : p.alive() ? `not out after ${ROW.limit} s, at the ${text(p.pos)}` : `died at ${sim.time.toFixed(1)} s, ${back ? 'on the way out' : took >= 0 ? 'at the find' : 'on the way in'}, at the ${text(p.pos)}, by ${killer || 'no foe'}`;
    const shot = (Object.keys(arrows) as Place[]).filter((q) => arrows[q]).map((q) => `${q} ${arrows[q]}`).join(', ');
    console.log(`CAVE RUN ${set} seed ${seed} | ${took >= 0 ? `took the find at ${took.toFixed(1)} s` : 'never took the find'} | ${end || `out at ${out.toFixed(1)} s`} | hearts lost ${lost}, to the archer ${byArcher}${shot ? ` (${shot})` : ''}, her draws ${draws} | `
      + foes.map((f) => `${f.m.id}: ${f.noticed ? `noticed him at ${f.noticed}, alert ${f.alert ? `at ${f.alert}` : 'never'}` : 'never noticed him'}, blows begun ${f.blows}, nearest to the find ${f.near.toFixed(1)} m, ${f.inside ? 'INSIDE the cave' : 'never in the cave'}, longest without a line to him ${f.longest.toFixed(1)} s${f.from ? ` (from the ${f.from})` : ''}${f.m.alive() ? '' : ', killed'}`).join(' | ')
      + `${set === 'FIGHTS' ? ` | fights ${fights}, ${fought.toFixed(1)} s` : ''} | held up by no foe ${snags} times`);
    return { seed, end, took: took >= 0, lost, byArcher, hp0, ammo0, noticed: foes.some((f) => f.noticed), inside: foes.some((f) => f.inside), near: Math.min(...foes.map((f) => f.near)) };
  };

  const row = (set: SetName) => {
    const kit = COMBAT as { shurikenMax: number }, had = kit.shurikenMax;
    let r: ReturnType<typeof play>[];
    try {
      kit.shurikenMax = ROW.shurikens; // (the game's own is another number: read when he is made)
      r = Array.from({ length: RUNS }, (_, n) => play(set, 801 + n));
    } finally { kit.shurikenMax = had; }
    const failed = r.filter((q) => q.end), median = med(r.map((q) => q.lost)), noticed = r.filter((q) => q.noticed).length;
    console.log(`CAVE RUN ${set}, all, ${ROW.hold} s at the find | out ${RUNS - failed.length} of ${RUNS} | took the find in ${r.filter((q) => q.took).length} | hearts lost each time ${r.map((q) => q.lost).join(' ')}, median ${median} (to the archer ${r.map((q) => q.byArcher).join(' ')}, median ${med(r.map((q) => q.byArcher))}) | a bandit noticed him in ${noticed} | a bandit came into the cave in ${r.filter((q) => q.inside).length} | the nearest to the find ${Math.min(...r.map((q) => q.near)).toFixed(1)} m`);
    expect(r.filter((q) => q.hp0 !== ROW.hearts || q.ammo0 !== ROW.shurikens).map((q) => `seed ${q.seed}: began with ${q.hp0} hearts, ${q.ammo0} shurikens`)).toEqual([]);
    // (all of the bar in one list, so that one failure does not hide the next)
    const bad = failed.map((q) => `seed ${q.seed}: ${q.end}`);
    bad.push(...r.filter((q) => !q.took).map((q) => `seed ${q.seed}: never took the find`));
    if (!(median <= ROW.median)) bad.push(`hearts lost: median ${median}, more than ${ROW.median}`);
    if (noticed === 0) bad.push('NOBODY NOTICED HIM in any run: this shows nothing about a chase');
    else if (noticed < RUNS / 2) bad.push(`a bandit noticed him in only ${noticed} of ${RUNS} runs: this shows little about a chase`);
    expect(bad).toEqual([]);
  };

  it('A: he runs in and runs out', () => row('RUNS OUT'), 900_000);
  it('B: he runs in, and fights the bandits on the way out', () => row('FIGHTS'), 900_000);
  it('C: as A, both bandits roused as he steps in', () => row('ROUSED'), 900_000);
});
