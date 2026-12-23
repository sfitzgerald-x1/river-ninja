// THE LET-GO RULE IN THE SAKURA MAZE (`letGo: { post, gap }` on a bandit's spawn): he gives up a player who runs, and walks home. Does that keep one
// fight out of the next, and does it open a new hole? Every row is run WITH the field and WITHOUT it on the same seeds. One line a finding, `LETGO …`.
// The field is set on copies of the spawns: before the rule is built both are the same bandits, and row 0 says so.
// MEASURE=1 (RUNS=20 LEVELS=1,2,3) npx vitest run <this file>
import { describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { angleDiff, clamp, dist3, distXZ, Rng, yawOf, type Vec3 } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BANDIT_AI } from '../mechanics/bandit/bandit';
import { decentBot, hintFor, type BenchEvent, type BotSense } from '../mechanics/combat/bench';
import { isUnstandableTop, onCapAt } from '../mechanics/shared/kinematics';
import { chestOf } from '../mechanics/shared/targeting';
import { BANDIT, COMBAT, MOVE, NINJA } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), LEVELS = (env.LEVELS ?? '1,2,3').split(',').map(Number), DEAD = new Set(['dead', 'assassinated']), T = 1_800_000;
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0), mean = (v: number[]) => sum(v) / Math.max(1, v.length);
const seeds = <R>(run: (seed: number) => R, from: number) => Array.from({ length: RUNS }, (_, n) => run(from + n));

type P2 = readonly [number, number];
type XZ = { x: number; z: number };
type LetGo = { post: number; gap: number };
type LetGoSpawn = EnemySpawn & { letGo?: LetGo };
/** what is read of a bandit beyond `Actor` */
type Man = Actor & { debug(): { action: string }; notice(c: unknown, at: Vec3, why: string): void };
type Held = { health: { hp: number; max: number } };

const RULE: LetGo = { post: 20, gap: 8 };
const ROW = {
  /** m: a bandit this near the next keeper's post is in the next fight; he stops `stop` m from it for `wait` s */
  next: 16, stop: 12, wait: 10,
  /** s he stands half-way (row 2 b); s at most he stands to be hit (row 2 a) */
  pause: 2, bait: 10,
  /** seeing a bandit turn: over `window` s he went `went` m one way, and not `stray` m the other. `due`: s after the rule's own second at most */
  turn: { window: 0.5, went: 0.8, stray: 0.25, due: 1.5, home: 1.5, /** s before the turn in which its cause is looked for */ cause: 1, hit: 2 },
  body: { r: 0.35, h: 1.7 }, slope: 45, wade: 0.8,
  place: { grid: 1.5, cell: 2.5, round: 12, far: COMBAT.throwAutoRange, apart: 6, best: 5 },
  stand: { secs: 60, ammo: 3, shift: 0.25 },
  dance: { secs: 30, beat: 0.3, hearts: 4, sets: [{ name: 'strikes', near: 1.75, far: 2.4, throws: false }, { name: 'throws round the gap', near: 7.5, far: 8.6, throws: true }] },
  kite: { secs: 60, hearts: 4, off: 12, /** s he waits for them to turn, then comes back all the same */ wait: 4, throwAt: 11 },
  fight: { secs: 120 },
};
const ENTRY = S.sides.hollow[0];
const FORD = { name: 'the ford', ids: [109, 110, 111], next: S.heavy.id, /** m he runs on beyond the next post (the berserker's stands close before the barred gate) */ past: 30, rouse: null as P2 | null };
const GROUNDS = [FORD, { name: 'the watchtower', ids: [2507, 2508], next: 2506, past: 2, rouse: ENTRY as P2 | null }];
type Ground = (typeof GROUNDS)[number];
const BOTH = [true, false] as const, say = (on: boolean) => (on ? 'WITH' : 'without');

const off = (p: P2, q: XZ) => Math.hypot(p[0] - q.x, p[1] - q.z), offTo = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (a: XZ, b: XZ) => Math.atan2(b.x - a.x, b.z - a.z);
const pt = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const nearest = (line: readonly P2[], q: XZ, from = 0) => line.reduce((b, p, i) => (i >= from && off(p, q) < off(line[b], q) ? i : b), from);
/** the first place on the line from `from` on that is within `r` of `q`; never so near: the nearest */
const shortOf = (line: readonly P2[], q: XZ, r: number, from: number) => { const k = line.findIndex((p, i) => i >= from && off(p, q) <= r); return k < 0 ? nearest(line, q, from) : k; };
/** `m` metres on along the line from `k` (back, if negative) */
const along = (line: readonly P2[], k: number, m: number) => {
  const d = Math.sign(m);
  for (let left = Math.abs(m); left > 0 && line[k + d]; k += d) left -= Math.hypot(line[k + d][0] - line[k][0], line[k + d][1] - line[k][1]);
  return k;
};

describe.runIf(env.MEASURE === '1')('the sakura maze: a bandit who lets a running player go', () => {
  // ---------------------------------------------------------------- the levels, each built once
  interface Way { line: readonly P2[]; /** places on it: by the camp, half-way, short of the next keeper, by him, past him */ camp: number; half: number; stop: number; end: number }
  interface World { seed: number; level: Level; physics: PhysicsWorld; ways: Map<Ground, Way> }
  const built = new Map<number, World>();
  const spawnOf = (w: World, id: number) => w.level.spawns.enemies.find((e) => e.id === id)!, post = (w: World, id: number) => spawnOf(w, id).pos;
  const worldOf = (seed: number): World => {
    const had = built.get(seed);
    if (had) return had;
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on], trail = sakuraTrail();
    let level: Level;
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      CAVE_GROUND_ON.on = false;
      level = buildJourney(seed);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
    const w: World = { seed, level, physics: new PhysicsWorld(level), ways: new Map() };
    for (const g of GROUNDS) {
      // (the maze's own trail begins on the ford's far bank: to the ford he comes down the bamboo road, as in the game)
      const line: P2[] = g === FORD
        ? [...level.paths!.find((q) => q.id === 'grove')!.points.filter((q) => q.z > -262 && q.z < trail[0][1] - 1).map((q) => [q.x, q.z] as const), ...trail]
        : trail.slice(nearest(trail, { x: 65, z: -105 }));
      const camp = nearest(line, startOf(w, g)), next = nearest(line, post(w, g.next), camp);
      const len = (k: number) => Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
      let all = 0, half = camp;
      for (let k = camp + 1; k <= next; k++) all += len(k);
      for (let m = 0; half < next && m < all / 2;) m += len(++half);
      w.ways.set(g, { line, camp, half, stop: shortOf(line, post(w, g.next), ROW.stop, camp), end: along(line, next, g.past) });
    }
    built.set(seed, w);
    return w;
  };
  /** where he meets them: in the ambush's circle; at the camp's entry */
  const startOf = (w: World, g: Ground): XZ => (g.rouse ? { x: g.rouse[0], z: g.rouse[1] } : spawnOf(w, g.ids[0]).ambush?.at ?? post(w, g.ids[1]));

  // ---------------------------------------------------------------- the player and the men
  const player = (w: World, sim: Sim, q: Vec3, yaw: number) => components.createPlayer(sim, { ...w.level, spawns: { ...w.level.spawns, player: { x: q.x, y: q.y + 0.01, z: q.z }, playerYaw: yaw } });
  type Player = ReturnType<typeof player>;
  const beside = (sim: Sim, q: XZ, rng: Rng): Vec3 => { const x = q.x + rng.range(-0.8, 0.8), z = q.z + rng.range(-0.8, 0.8); return { x, y: sim.physics.groundHeight(x, z).y, z }; };
  const spawn = (w: World, sim: Sim, g: Ground, on: boolean) => {
    const copies = w.level.spawns.enemies.filter((e) => g.ids.includes(e.id)).map((e): LetGoSpawn => ({ ...e, letGo: on ? { ...RULE } : undefined }));
    components.spawnSome(sim, w.level, copies);
    const men = sim.actors.filter((a) => g.ids.includes(a.id)) as unknown as Man[];
    if (men.length !== g.ids.length) throw new Error(`${men.length} of ${g.ids.join(', ')} are on the level`);
    return men;
  };
  const rouse = (sim: Sim, p: Player, men: readonly Man[]) => { for (const m of men) if (m.alive()) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group'); };
  /** his input with the crosshair on `q` */
  const aim = (p: Player, q: Vec3, pressed: Action[] = [], down: Action[] = [], released: Action[] = []): InputState => {
    const f = chestOf(p), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
    const i = scriptedInput(down, pressed, released, yawOf(u));
    i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(clamp(u.y, -1, 1));
    return i;
  };
  const toward = (p: Player, [x, z]: P2) => aim(p, { x, y: chestOf(p).y, z }, [], ['forward']);

  // ---------------------------------------------------------------- who has let go, and why he turned again
  /** Nothing here reads the rule's own state. HE HAS LET GO: for a second he was more than `post` from his post and more than `gap` from the player (the
   *  rule's clock, kept here from the positions), and within `turn.due` s of that his own steps over half a second brought him nearer to his post and
   *  no nearer to where the player is. Still alert: the rule's way. Unaware: he lost him from sight, as bandits did before the rule (counted apart).
   *  Someone searching is not counted, he walks to where he last saw him. It ends at his post, with his death, or when HE TURNS ROUND: his steps bring
   *  him nearer to the player and no nearer to his post, or he winds up a swing.
   *  WHY, the first that fits in the second before he turned: `hit` (the player's blow or shuriken landed on him, 2 s), `came within the gap`, `saw him` (the
   *  player in his sight or his hearing, by the bandit's own ranges), `a mate` (not himself, but an alert mate within shouting range sensed him), `unknown`. */
  type Why = 'hit' | 'came within the gap' | 'saw him' | 'a mate' | 'unknown';
  interface Turn { id: number; why: Why; text: string }
  const watch = (sim: Sim, p: Player, men: readonly Man[]) => {
    interface Seen extends XZ { t: number; near: boolean; self: boolean; mate: boolean }
    const K = ROW.turn, posts = new Map(men.map((m) => [m.id, { x: m.pos.x, z: m.pos.z }]));
    const tracks = new Map(men.map((m) => [m.id, { path: [] as Seen[], over: 0, due: -Infinity, still: 0, hitAt: -Infinity, home: false }]));
    const out = {
      /** gave up: still alert, unaware */ letGo: 0, forgot: 0, turns: [] as Turn[], noticed: false, /** m from his post, the farthest of them */ far: 0,
      /** the player's hits that landed; of them shurikens; shurikens on one going home; those of more than a single one's damage */ landed: 0, stars: 0, backs: 0, doubles: [] as string[],
      swung: new Set<number>(),
      goesHome: (m: Man) => tracks.get(m.id)!.home,
      step: () => {
        const t = sim.time, noise = p.stealth().noiseRadius * BANDIT.hearingMul;
        const senses = new Map(men.map((m) => {
          const d = distXZ(m.pos, p.pos), eye = { x: m.pos.x, y: m.pos.y + BANDIT_AI.eyeHeight, z: m.pos.z };
          return [m.id, m.alive() && p.alive() && (dist3(m.pos, p.pos) <= noise || (d <= BANDIT_AI.visionRangeAlert && Math.abs(angleDiff(m.yaw, yawTo(m.pos, p.pos))) <= (BANDIT_AI.visionHalfAngleDeg * Math.PI) / 180 && sim.physics.lineOfSight(eye, chestOf(p))))];
        }));
        for (const m of men) {
          const k = tracks.get(m.id)!, at = posts.get(m.id)!;
          if (!m.alive()) { k.home = false; continue; }
          const d = distXZ(m.pos, p.pos), h = offTo(m.pos, at), level = m.awareness(), action = m.debug().action;
          if (level !== 'unaware') out.noticed = true;
          out.far = Math.max(out.far, h);
          k.over = h > RULE.post && d > RULE.gap ? k.over + FIXED_DT : 0;
          if (k.over >= 1 - 2 * FIXED_DT) k.due = t;
          k.path.push({ t, x: m.pos.x, z: m.pos.z, near: d <= RULE.gap + 0.2, self: senses.get(m.id)!, mate: men.some((o) => o !== m && o.awareness() === 'alert' && senses.get(o.id)! && distXZ(o.pos, m.pos) <= NINJA.groupAlertRange) });
          while (k.path[0].t < t - K.window - K.cause - 0.1) k.path.shift();
          // (thrown back by a blow he takes no steps of his own)
          if (action !== 'none') k.still = t;
          const then = k.path.find((q) => q.t >= t - K.window - 1e-6)!, walked = then.t > k.still && t - then.t > K.window - 0.05;
          const home = walked ? offTo(then, at) - h : 0, closer = walked ? offTo(then, p.pos) - d : 0;
          if (!k.home) {
            if (p.alive() && (level === 'alert' || level === 'unaware') && t - k.due <= K.due && home >= K.went && closer <= K.stray) { k.home = true; if (level === 'alert') out.letGo++; else out.forgot++; }
          } else if (h <= K.home) k.home = false;
          else if (p.alive() && (action === 'windup' || (closer >= K.went && home <= K.stray))) {
            k.home = false;
            // (he turned where he was nearest to his post in this half second; what he senses after that he may sense because he turned)
            const began = k.path.filter((q) => q.t >= then.t).reduce((a, q) => (offTo(q, at) <= offTo(a, at) ? q : a)).t, before = k.path.filter((q) => q.t <= began && q.t >= began - K.cause);
            const why: Why = t - k.hitAt <= K.hit ? 'hit' : k.path.some((q) => q.near && q.t >= began - K.cause && q.t <= began + 0.1) ? 'came within the gap' : before.some((q) => q.self) ? 'saw him' : before.some((q) => q.mate) ? 'a mate' : 'unknown';
            out.turns.push({ id: m.id, why, text: `${m.id} at ${pt(m.pos)}, he at ${pt(p.pos)}, ${d.toFixed(1)} m, t ${sim.time.toFixed(1)}` });
          }
        }
      },
    };
    sim.events.on('enemyTelegraph', (e) => { out.swung.add(e.enemyId); });
    // (the hit as it is dealt: the event's damage is cut to the health he had left, and would hide a double one that kills)
    for (const m of men) {
      const takes = m.receiveHit.bind(m);
      m.receiveHit = (hit, ctx) => {
        const home = tracks.get(m.id)!.home, r = takes(hit, ctx);
        if (hit.attackerId !== p.id || !r.applied) return r;
        tracks.get(m.id)!.hitAt = sim.time;
        out.landed++;
        if (hit.kind === 'shuriken') {
          out.stars++;
          if (home) out.backs++;
          if (home && hit.damage > COMBAT.shurikenDamage + 1e-6) out.doubles.push(`${m.id} took ${hit.damage}, t ${sim.time.toFixed(1)}`);
        }
        return r;
      };
    }
    return out;
  };

  // ---------------------------------------------------------------- the runner (sakuraRows.measure.test.ts, `past`)
  type Trick = 'none' | 'hit once' | 'stops half-way' | 'dodges';
  interface Run { gait: 'run' | 'sprint'; end: 'runs on past' | 'stops short'; trick: Trick }
  const runner = (w: World, g: Ground, { gait, end, trick }: Run, on: boolean, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(w.level), { line, half, stop, end: last } = w.ways.get(g)!, to = end === 'stops short' ? stop : last, goal = post(w, g.next);
    const from = beside(sim, { x: line[0][0], z: line[0][1] }, rng), p = player(w, sim, from, yawTo(from, { x: line[1][0], z: line[1][1] })), men = spawn(w, sim, g, on), eye = watch(sim, p, men), hp0 = p.hp();
    const blows: { id: number; hits: number; react: number }[] = [], lead = MOVE.dodgeIFrameStart + FIXED_DT * 2, steps: string[] = [];
    sim.events.on('enemyTelegraph', (e) => { blows.push({ id: e.enemyId, hits: sim.time + e.duration, react: sim.time + 0.25 + rng.range(-0.04, 0.04) }); });
    let k = 0, waited = 0, there = false, called = !g.rouse, bait = -1, paused = 0, he = Infinity, came = Infinity, passing = Infinity, n = 0, hurt = false;
    while (sim.time < 90 && p.alive() && !(there && (end === 'runs on past' || waited >= ROW.wait))) {
      while (k < to && off(line[k], p.pos) < 2) k++;
      if (k >= to && off(line[to], p.pos) < 2) there = true;
      if (!called && off(g.rouse!, p.pos) < 2.5) { called = true; rouse(sim, p, men); }
      if (bait < 0 && men.some((m) => m.awareness() === 'alert')) bait = sim.time;
      hurt ||= p.hp() < hp0;
      // (hit once: as soon as one of them is after him he stands until a blow has landed)
      const stands = there || (trick === 'hit once' && bait >= 0 && !hurt && sim.time - bait < ROW.bait) || (trick === 'stops half-way' && k > half && paused < ROW.pause);
      if (there) waited += FIXED_DT; else if (stands) paused += FIXED_DT;
      const blow = trick === 'dodges' && blows.some((q) => sim.time >= q.react && q.hits - sim.time <= lead && q.hits > sim.time && men.some((m) => m.id === q.id && distXZ(m.pos, p.pos) < 4.5));
      sim.step(stands && !blow ? emptyInput() : scriptedInput(gait === 'sprint' ? ['forward', 'sprint'] : ['forward'], blow ? ['dodge'] : [], [], yawTo(p.pos, { x: line[k][0], z: line[k][1] })), FIXED_DT);
      eye.step();
      const near = Math.min(...men.filter((m) => m.alive()).map((m) => offTo(m.pos, goal)), Infinity), mine = offTo(p.pos, goal);
      came = Math.min(came, near);
      if (mine < he) [he, passing] = [mine, near];
      if (n++ % 15 === 0) steps.push(men.map((m) => `${m.pos.x.toFixed(3)},${m.pos.z.toFixed(3)}`).join(' '));
    }
    return { eye, there, died: !p.alive(), lost: hp0 - Math.max(0, p.hp()), paused, near: end === 'runs on past' ? passing : came, track: steps.join('|') };
  };
  /** IS THE RULE THERE? Somebody still alert turned home, and the same run without the field went otherwise. (Five seeds at most: in one run it may not come up.) */
  let known: { there: boolean; differs: boolean; turned: number; seed: number } | null = null;
  const rule = () => {
    for (let seed = 501; !known?.there && seed < 506 && !(known && known.seed >= 505); seed++) {
      const [a, b] = BOTH.map((on) => runner(worldOf(1), FORD, { gait: 'run', end: 'stops short', trick: 'none' }, on, seed)), differs = a.track !== b.track;
      known = { there: differs && a.eye.letGo > 0, differs: differs || !!known?.differs, turned: a.eye.letGo, seed };
    }
    return known!;
  };
  /** what the row could not tell always fails it; what it expects of the rule only where the rule is */
  const verdict = (mute: string[], bad: string[]) => expect([...mute.map((m) => `THIS SHOWS NOTHING: ${m}`), ...(rule().there ? bad : [])]).toEqual([]);
  const turned: { row: number; g: Ground; on: boolean; letGo: number; turns: Turn[] }[] = [];
  const runners = (row: number, w: World, g: Ground, run: Omit<Run, 'end'>, mute: string[], bad: string[]) => {
    for (const end of ['runs on past', 'stops short'] as const) for (const on of BOTH) {
      const r = seeds((n) => runner(w, g, { ...run, end }, on, n), 501), name = `${g.name}, level ${w.seed}, ${run.gait}, ${run.trick === 'none' ? '' : `${run.trick}, `}${end}, ${say(on)}`, near = r.filter((q) => q.near < ROW.next).length, died = r.filter((q) => q.died).length;
      turned.push({ row, g, on, letGo: sum(r.map((q) => q.eye.letGo)), turns: r.flatMap((q) => q.eye.turns) });
      console.log(`LETGO ${row} ${name} | arrived ${r.filter((q) => q.there).length}/${RUNS}, died ${died}, hearts lost: median ${med(r.map((q) => q.lost))} | noticed him in ${r.filter((q) => q.eye.noticed).length} | let go ${sum(r.map((q) => q.eye.letGo))}, lost him and went home ${sum(r.map((q) => q.eye.forgot))}, farthest from a post ${Math.max(...r.map((q) => q.eye.far)).toFixed(1)} m | within ${ROW.next} m of the next post in ${near}, nearest each time ${r.map((q) => q.near.toFixed(1)).join(' ')}`);
      if (!r.some((q) => q.eye.noticed)) mute.push(`${name}: nobody noticed him`);
      if (!r.some((q) => q.eye.far > 3)) mute.push(`${name}: no bandit left his post`);
      if (!r.some((q) => q.there)) mute.push(`${name}: he never arrived`);
      if (run.trick === 'hit once' && !r.some((q) => q.lost > 0)) mute.push(`${name}: he was never hit`);
      if (run.trick === 'stops half-way' && !r.some((q) => q.paused >= ROW.pause)) mute.push(`${name}: he never stood half-way`);
      if (on && near) bad.push(`${name}: within ${ROW.next} m in ${near}`);
      if (on && g === FORD && run.gait === 'sprint' && died) bad.push(`${name}: died in ${died}`);
    }
  };

  // ---------------------------------------------------------------- the thrower: the best places outside (sakuraEdge's search and stand)
  interface Place extends Vec3 { piece: string; posts: number[]; share: number; off: number; why: string }
  const found = new Map<Ground, Place[]>();
  const feet = ({ physics }: World, x: number, z: number, r = ROW.body.r) => Math.max(physics.terrainHeight(x, z), ...[-0.9, 0.9].flatMap((a) => [-0.9, 0.9].map((b) => physics.terrainHeight(x + a * r, z + b * r))));
  const holds = ({ physics }: World, x: number, y: number, z: number) => {
    const { r, h } = ROW.body, water = physics.waterAt(x, z), body = bodyBox({ pos: { x, y: y + 0.002, z }, radius: r, height: h });
    return !(water && water.surfaceY - y > ROW.wade) && physics.isFree(body) && !physics.inZone(body, 'deepWater') && !physics.inZone(body, 'killVolume') && !onCapAt(physics, x, y, z, r, h);
  };
  const ground = (w: World, x: number, z: number): Vec3 | null => { const y = feet(w, x, z); return w.physics.terrain.slopeDeg(x, z) < ROW.slope && holds(w, x, y, z) ? { x, y, z } : null; };
  /** OUTSIDE: more than `gap` from every post, in a throw's range of one and with a line to one. First those that see most posts, then most of the ground round them */
  const placesOf = (w: World, g: Ground): Place[] => {
    const had = found.get(g);
    if (had) return had;
    const { grid, cell, round, far, apart, best } = ROW.place, all: Place[] = [], cells: Vec3[] = [], posts = g.ids.map((id) => post(w, id));
    const marks = g.ids.map((id) => ({ id, q: { ...post(w, id), y: post(w, id).y + (spawnOf(w, id).rest === 'sit' ? BANDIT_AI.seatedHeight : ROW.body.h) * 0.6 } })), mid = { x: mean(posts.map((q) => q.x)), z: mean(posts.map((q) => q.z)) };
    for (let x = -round; x <= round; x += cell) for (let z = -round; z <= round; z += cell) { const q = Math.hypot(x, z) <= round ? ground(w, mid.x + x, mid.z + z) : null; if (q) cells.push({ ...q, y: q.y + 1 }); }
    const add = (q: Vec3 | null, piece: string, why: string, to: Place[]) => {
      if (!q || posts.some((m) => distXZ(m, q) <= RULE.gap) || !posts.some((m) => dist3(m, q) <= far)) return;
      const from = { x: q.x, y: q.y + ROW.body.h * 0.6, z: q.z }, seen = marks.filter((m) => w.physics.lineOfSight(from, m.q)).map((m) => m.id);
      if (seen.length) to.push({ ...q, piece, why, posts: seen, share: cells.filter((c) => w.physics.lineOfSight(from, c)).length / Math.max(1, cells.length), off: Math.min(...posts.map((m) => distXZ(m, q))) });
    };
    const xs = posts.map((q) => q.x), zs = posts.map((q) => q.z), rank = (p: Place, q: Place) => q.posts.length - p.posts.length || q.share - p.share;
    for (let x = Math.min(...xs) - far; x <= Math.max(...xs) + far; x += grid) for (let z = Math.min(...zs) - far; z <= Math.max(...zs) + far; z += grid) {
      add(ground(w, x, z), 'ground', 'best', all);
      for (const s of w.physics.querySolids({ min: { x: x - 0.01, y: -1e4, z: z - 0.01 }, max: { x: x + 0.01, y: 1e4, z: z + 0.01 } })) {
        const y = s.box.max.y;
        if (!isUnstandableTop(s) && y >= feet(w, x, z) && holds(w, x, y, z)) add({ x, y, z }, `${s.id} ${s.tag ?? s.material}`, 'best', all);
      }
    }
    const list: Place[] = [], way: Place[] = [], { line } = w.ways.get(g)!;
    for (const q of all.sort(rank)) if (list.length < best && list.every((p) => distXZ(p, q) >= apart)) list.push(q);
    if (!list.some((q) => line.some((p) => off(p, q) <= S.width / 2))) for (const [x, z] of line) add(ground(w, x, z), 'ground', 'on the way', way);
    if (way.length) list.push(way.sort(rank)[0]);
    found.set(g, list);
    return list;
  };
  /** the man who can best be hit: the most of him in the open (nine lines), then the nearer; and where on him to aim */
  const bestMark = (sim: Sim, p: Player, men: readonly Man[]): { m: Man; q: Vec3 } | null => {
    const from = chestOf(p);
    let best: { m: Man; q: Vec3 } | null = null, score = -Infinity;
    for (const m of men) {
      if (!m.alive()) continue;
      const b = m.bounds(), h = b.max.y - b.min.y, c = chestOf(m), d = Math.max(distXZ(m.pos, p.pos), 0.01), sx = (m.pos.z - p.pos.z) / d, sz = -(m.pos.x - p.pos.x) / d;
      const open = [0.6, 0.9, 0.2].flatMap((k) => [0, 0.25, -0.25].map((s) => ({ x: c.x + sx * s, y: b.min.y + h * k, z: c.z + sz * s }))).filter((q) => sim.physics.lineOfSight(from, q)), v = open.length / 9 - d / 100;
      if (!open.length || v <= score) continue;
      const t = dist3(from, open[0]) / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime, up = d > COMBAT.throwAutoRange && t > 0 ? (COMBAT.shurikenGravity * t * t) / 2 : 0; // (the shuriken's fall past the auto range)
      score = v;
      best = { m, q: { ...open[0], y: open[0].y + up } };
    }
    return best;
  };
  /** One minute there: he throws at the man who can best be hit whenever he has one, never walks, and can be hurt. WITHOUT AN ANSWER fell who never began a swing */
  const stand = (w: World, g: Ground, pl: Place, on: boolean, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(w.level), { secs, ammo, shift } = ROW.stand;
    let at: Vec3 = pl;
    for (let k = 0; k < 8 && at === pl; k++) {
      const x = pl.x + rng.range(-shift, shift), z = pl.z + rng.range(-shift, shift), y = pl.piece === 'ground' ? feet(w, x, z) : pl.y;
      if (holds(w, x, y, z)) at = { x, y, z };
    }
    const p = player(w, sim, at, yawTo(at, post(w, g.ids[0]))), men = spawn(w, sim, g, on), eye = watch(sim, p, men), hp0 = p.hp();
    components.setShurikenMax(ammo, false);
    let next = rng.range(0.1, 1.2), mark: { m: Man; q: Vec3 } | null = null, look: Vec3 = { ...post(w, g.ids[0]), y: post(w, g.ids[0]).y + 1 };
    while (sim.time < secs && p.alive() && men.some((m) => m.alive())) {
      const go = sim.time >= next && p.hud().shuriken > 0;
      if (go) mark = bestMark(sim, p, men);
      if (go && mark) { next = sim.time + COMBAT.throwCooldown + 0.02; look = mark.q; } else if (mark?.m.alive()) look = chestOf(mark.m);
      sim.step(aim(p, look, go && mark ? ['throw'] : []), FIXED_DT);
      eye.step();
    }
    const fell = men.filter((m) => !m.alive());
    return { eye, pl, fell: fell.length, silent: fell.filter((m) => !eye.swung.has(m.id)).length, died: !p.alive(), lost: hp0 - Math.max(0, p.hp()) };
  };

  // ---------------------------------------------------------------- the dancer, the kiter, the fighter: from where he meets them, to the end
  interface Bout { w: World; g: Ground; sim: Sim; p: Player; men: Man[]; eye: ReturnType<typeof watch>; rng: Rng; near(): Man | null }
  type Mind = (b: Bout) => () => InputState;
  /** `hearts`: he has that many and none comes back; 0: as in the game */
  const bout = (w: World, g: Ground, on: boolean, seed: number, secs: number, hearts: number, mind: Mind) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(w.level), from = beside(sim, startOf(w, g), rng), p = player(w, sim, from, yawTo(from, post(w, g.ids[0]))), hp = (p as unknown as Held).health;
    const men = spawn(w, sim, g, on), eye = watch(sim, p, men), near = () => men.filter((m) => m.alive()).reduce<Man | null>((a, m) => (!a || distXZ(m.pos, p.pos) < distXZ(a.pos, p.pos) ? m : a), null);
    if (hearts) hp.max = hp.hp = hearts;
    let low = hp.hp;
    const hp0 = low, does = mind({ w, g, sim, p, men, eye, rng, near });
    if (g.rouse) rouse(sim, p, men);
    while (sim.time < secs && p.alive() && men.some((m) => m.alive())) {
      sim.step(does(), FIXED_DT);
      eye.step();
      if (hearts) low = hp.hp = Math.min(low, hp.hp);
    }
    const killed = men.filter((m) => !m.alive()).length, left = Math.max(0, p.hp());
    return { eye, killed, won: p.alive() && killed === men.length, died: !p.alive(), t: sim.time, left: p.alive() ? left : 0, lost: hp0 - left };
  };
  type Done = ReturnType<typeof bout>;
  const tell = (r: Done[]) => `won ${r.filter((q) => q.won).length}/${RUNS}, died ${r.filter((q) => q.died).length}, killed ${sum(r.map((q) => q.killed))} | hearts left ${mean(r.map((q) => q.left)).toFixed(2)} on average | his hits ${sum(r.map((q) => q.eye.landed))}, swings begun by ${sum(r.map((q) => q.eye.swung.size))} men | let go ${sum(r.map((q) => q.eye.letGo))}, turned round again ${sum(r.map((q) => q.eye.turns.length))} | length: median ${med(r.map((q) => q.t)).toFixed(1)} s`;
  /** to and fro by the beat between a near and a far place, both measured from the nearest bandit; one blow (or throw) each time he is at the near one */
  const dancer = ({ near, far, throws }: (typeof ROW.dance.sets)[number]): Mind => ({ sim, p, near: prey }) => {
    let last = -1;
    return () => {
      const m = prey();
      if (!m) return emptyInput();
      const beat = Math.floor(sim.time / ROW.dance.beat + 1e-6), isNear = beat % 2 === 0, goal = isNear ? near : far, d = distXZ(m.pos, p.pos);
      const acts = isNear && beat !== last && d <= near + 0.35 && (!throws || p.hud().shuriken > 0);
      if (acts) last = beat;
      return aim(p, chestOf(m), acts ? [throws ? 'throw' : 'attack'] : [], d > goal + 0.1 ? ['forward'] : d < goal - 0.1 ? ['back'] : []);
    };
  };
  /** hits, runs along the way until all have let go or he is `off` m from them, waits until they have turned, comes back */
  const kiter = (throws: boolean): Mind => ({ w, g, sim, p, men, eye, near: prey }) => {
    const { line } = w.ways.get(g)!, { off: clear, wait, throwAt } = ROW.kite;
    let mode: 'hit' | 'run' | 'wait' = 'hit', since = 0, landed = 0, dir = 1, next = 0;
    const set = (to: typeof mode) => { mode = to; since = sim.time; };
    return () => {
      const m = prey();
      if (!m) return emptyInput();
      const d = distXZ(m.pos, p.pos), i = nearest(line, p.pos), gone = men.every((q) => !q.alive() || eye.goesHome(q));
      const flee = () => { const far = (s: number) => off(line[along(line, i, 8 * s)], m.pos); dir = far(1) >= far(-1) ? 1 : -1; set('run'); };
      if (mode === 'hit' && eye.landed > landed) flee();
      else if (mode === 'run' && (gone || d >= clear)) set('wait');
      else if (mode === 'wait' && (gone || sim.time - since >= wait)) { landed = eye.landed; set('hit'); }
      else if (mode === 'wait' && d < RULE.gap) flee();
      if (mode === 'wait') return aim(p, chestOf(m));
      if (mode === 'run' && along(line, i, 4 * dir) === i) dir = -dir;
      if (mode === 'run') return toward(p, line[along(line, i, 4 * dir)]);
      if (!sim.physics.lineOfSight(chestOf(p), chestOf(m))) {
        const j = nearest(line, m.pos); // (something between them: by the way, until he sees him)
        return j === i ? aim(p, chestOf(m), [], ['forward']) : toward(p, line[along(line, i, 3 * Math.sign(j - i))]);
      }
      const acts = sim.time >= next && (throws ? d <= throwAt + 1 && p.hud().shuriken > 0 : d <= COMBAT.softRange - 1);
      if (acts) next = sim.time + (throws ? COMBAT.throwCooldown + 0.02 : 0.12);
      return aim(p, chestOf(m), acts ? [throws ? 'throw' : 'attack'] : [], d > (throws ? throwAt : 1.8) ? ['forward'] : []);
    };
  };
  /** `decentBot` as sakuraRows.measure.test.ts gives it its senses */
  const fighter: Mind = ({ sim, p, men, rng }) => {
    const log: BenchEvent[] = [], bot = decentBot(hintFor())(rng);
    let seen = 0;
    sim.events.onAny((type, q) => log.push({ type, p: q as unknown as Record<string, unknown>, time: sim.time }));
    return () => {
      const hud = p.hud(), events = log.slice(seen);
      seen = log.length;
      const sense: BotSense = {
        t: sim.time, me: p.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt, events,
        enemies: men.map((m) => m.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: sim.projectiles.map((q) => q.view()).filter((v) => v.owner !== p.faction && !v.stuck),
        dist: (v) => distXZ(v.pos, p.pos), chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (q, down = [], pressed = [], released = []) => aim(p, q, pressed as Action[], down as Action[], released as Action[]),
      };
      return bot(sense);
    };
  };

  // ---------------------------------------------------------------- the rows
  it('0: is it there', () => {
    const r = rule();
    console.log(`LETGO 0 IS IT THERE | ${r.there ? `yes: seed ${r.seed}, still alert and more than ${RULE.gap} m from him, ${r.turned} turned home` : r.differs ? 'the runs with and without differ, but nobody was seen to turn home' : 'THE RULE IS NOT IN THIS BUILD: with and without are the same'}`);
    expect(r.differs && !r.there, 'the field changes something, but no bandit was seen to let go: the rows below ask nothing of the rule').toBe(false);
  }, T);
  for (const g of GROUNDS) describe(g.name, () => {
    for (const gait of ['run', 'sprint'] as const) it(`1: the runner, ${gait}`, () => {
      const mute: string[] = [], bad: string[] = [];
      for (const seed of LEVELS) runners(1, worldOf(seed), g, { gait, trick: 'none' }, mute, bad);
      verdict(mute, bad);
    }, T);
    for (const trick of ['hit once', 'stops half-way', 'dodges'] as const) it(`2: the smaller lead, ${trick}`, () => {
      const mute: string[] = [], bad: string[] = [];
      runners(2, worldOf(1), g, { gait: 'run', trick }, mute, bad);
      verdict(mute, bad);
    }, T);
    it('3: turned round again (from rows 1 and 2)', () => {
      const mine = turned.filter((q) => q.g === g), mute: string[] = [];
      if (!mine.length) mute.push('rows 1 and 2 were not run');
      for (const on of BOTH) for (const row of [1, 2]) {
        const l = mine.filter((q) => q.on === on && q.row === row), turns = l.flatMap((q) => q.turns), whys = [...new Set(turns.map((q) => q.why))];
        console.log(`LETGO 3 ${g.name}, from row ${row}, ${say(on)} | let go ${sum(l.map((q) => q.letGo))} | ${g.ids.map((id) => `${id} turned round ${turns.filter((q) => q.id === id).length} times`).join(', ')} | why: ${whys.map((y) => `${y} ${turns.filter((q) => q.why === y).length}`).join(', ') || 'nobody did'}`);
        if (on) for (const q of turns) if (q.why === 'a mate') console.log(`LETGO 3 ${g.name} | FAULT, a mate turned him: ${q.text}`);
      }
      if (rule().there && !sum(mine.filter((q) => q.on).map((q) => q.letGo))) mute.push('nobody ever let go');
      verdict(mute, []);
    }, T);
    it('4: the thrower', () => {
      const w = worldOf(1), list = placesOf(w, g), mute: string[] = [], bad: string[] = [];
      expect(list.length, 'THIS SHOWS NOTHING: no place outside to throw from').toBeGreaterThan(0);
      list.forEach((q, n) => console.log(`LETGO 4 ${g.name} | place ${n + 1}: ${pt(q)} ${q.piece}, ${q.why}, ${q.off.toFixed(1)} m from the nearest post | sees the posts ${q.posts.join(', ')} and ${Math.round(q.share * 100)} % of the ground round them`));
      const [a, b] = BOTH.map((on) => {
        const r = seeds((n) => stand(w, g, list[(n - 901) % list.length], on, n), 901), doubles = r.flatMap((q) => q.eye.doubles), backs = sum(r.map((q) => q.eye.backs)), silent = sum(r.map((q) => q.silent)), stars = sum(r.map((q) => q.eye.stars));
        console.log(`LETGO 4 ${g.name}, ${say(on)} | hits ${stars} | fell ${sum(r.map((q) => q.fell))} of ${RUNS * g.ids.length}, WITHOUT AN ANSWER ${silent} (by place: ${list.map((pl) => sum(r.filter((q) => q.pl === pl).map((q) => q.silent))).join(' ')}) | he died in ${r.filter((q) => q.died).length}, hearts lost ${sum(r.map((q) => q.lost))} | let go ${sum(r.map((q) => q.eye.letGo))} | hits on one going home: ${backs || 'NONE, so the single damage is not shown here'}, of double damage ${doubles.length}${doubles.length ? `: ${doubles.join('; ')}` : ''}`);
        if (!stars) mute.push(`${say(on)}: no shuriken hit`);
        if (!r.some((q) => q.eye.noticed)) mute.push(`${say(on)}: nobody noticed him`);
        return { silent, doubles };
      });
      if (a.silent > b.silent + 2) bad.push(`fell without an answer: ${a.silent} with, ${b.silent} without`);
      if (a.doubles.length) bad.push(`double damage on the way home: ${a.doubles.join('; ')}`);
      verdict(mute, bad);
    }, T);
    /** both ways, the same seeds, one line each */
    const pair = (row: number, name: string, secs: number, hearts: number, mind: Mind, from: number, mute: string[]) => BOTH.map((on) => {
      const r = seeds((n) => bout(worldOf(1), g, on, n, secs, hearts, mind), from), killed = sum(r.map((q) => q.killed)), lost = sum(r.map((q) => q.lost)), what = `${g.name}, ${name}, ${say(on)}`;
      console.log(`LETGO ${row} ${what} | ${tell(r)} | killed per heart lost ${lost ? (killed / lost).toFixed(2) : `${killed} for none`} | hearts lost: median ${med(r.map((q) => q.lost))}`);
      if (!r.some((q) => q.eye.noticed)) mute.push(`${what}: nobody noticed him`);
      if (!r.some((q) => q.eye.landed)) mute.push(`${what}: he never hit one`);
      if (!r.some((q) => q.eye.far > 3)) mute.push(`${what}: no bandit left his post`);
      return { killed, backs: sum(r.map((q) => q.eye.backs)), won: r.filter((q) => q.won).length, left: mean(r.map((q) => q.left)), lost: med(r.map((q) => q.lost)), doubles: r.flatMap((q) => q.eye.doubles) };
    });
    it('5: the dancer', () => {
      const mute: string[] = [], bad: string[] = [];
      for (const set of ROW.dance.sets) {
        const [a, b] = pair(5, set.name, ROW.dance.secs, ROW.dance.hearts, dancer(set), 301, mute);
        if (a.won > b.won + 1) bad.push(`${set.name}: won ${a.won} with, ${b.won} without`);
        if (a.left > b.left + 0.25) bad.push(`${set.name}: hearts left ${a.left.toFixed(2)} with, ${b.left.toFixed(2)} without`);
      }
      verdict(mute, bad);
    }, T);
    it('6: the kiter', () => {
      const mute: string[] = [], bad: string[] = [];
      for (const throws of [false, true]) {
        const name = throws ? 'throws and runs' : 'strikes and runs', [a, b] = pair(6, name, ROW.kite.secs, ROW.kite.hearts, kiter(throws), 401, mute);
        if (a.killed > b.killed * 1.1 + 1e-9) bad.push(`${name}: killed ${a.killed} with, ${b.killed} without`);
        if (a.left > b.left + 0.25) bad.push(`${name}: hearts left ${a.left.toFixed(2)} with, ${b.left.toFixed(2)} without`);
        if (a.doubles.length) bad.push(`${name}: double damage on the way home: ${a.doubles.join('; ')}`);
        // (row 4's thrower stands still and may never hit a man walking home: this one waits until they turn, so here the single damage has to show)
        if (throws && rule().there && !a.backs) mute.push(`${name}: no shuriken hit a man on his way home`);
      }
      verdict(mute, bad);
    }, T);
    if (g === FORD) it('7: the fight itself', () => {
      const mute: string[] = [], bad: string[] = [], [a, b] = pair(7, 'decentBot', ROW.fight.secs, 0, fighter, 701, mute);
      if (Math.abs(a.won - b.won) > 1) bad.push(`won ${a.won} with, ${b.won} without`);
      if (Math.abs(a.lost - b.lost) > 0.5) bad.push(`hearts lost at the median: ${a.lost} with, ${b.lost} without`);
      verdict(mute, bad);
    }, T);
  });
});
