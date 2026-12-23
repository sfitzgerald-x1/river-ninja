// THE WHITE NINJA AT THE HIDDEN SHURIKEN (sakuraHidden.ts): the fight in his clearing, the grab and the run, the flight back through the living camp, his border, and his footing.
// The user decided that he chases the player all the way into the camp, whoever is alive there. Seed 1, the real player (4 hearts, 3 shurikens, no abilities), the real enemies at their posts.
// One line a row and grade, `WHITE …`, and up to three example runs under it.
//
// THE PLAYERS. "decent" fights with `decentBot` (bench.ts), but not bare: that bot rolls only out of a wind-up within 3.2 m and never answers a strike out of a portal, which is nearly all the white
// does (fighter.test.ts: "decentBot never answers one"). So both grades are the shared fighter (fighter.ts) round decentBot: its swings, its share of missed warnings, and the game's own camera, by
// which the white chooses where he appears. Both WAIT FOR THE BLOW as the lieutenant's and the berserker's bench players do: 0.25 s after a warning is too early for a cut that lands after 0.8 s.
//   decent    reacts 0.25 s after a warning at the earliest, rolls 0.15 s before the cut, misses one warning in five (decentBot's own share).
//   ordinary  bench.ts calls no bot the average one, so this is the decent one reacting 0.12 s later and missing one in four. The later reaction hardly shows, because he waits for the blow anyway:
//             never against the white (0.8 s of warning), seldom against a bandit (0.55 s). The misses tell the grades apart.
//             Rolling 0.12 s later instead would be too late for nearly every cut.
// Neither throws, for decentBot does not. ARROWS: `sakuraTowerThree` is not in this tree, so both grades roll 0.25 s after she lets go and miss one in five.
// MEASURE=1 (RUNS=20, LEVEL=1, DICE=0) npx vitest run <this file>
import * as T from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { Rng, type Box3, type Vec3 } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { decentBot, hintFor, type BenchEvent } from '../mechanics/combat/bench';
import { fighterBot, GameEye, senseFor, viewOf, type Notice } from '../mechanics/combat/fighter';
import { WHITE_ARRIVAL } from '../mechanics/phantom/appear';
import { isUnstandableTop, onCapAt } from '../mechanics/shared/kinematics';
import { MOVE } from '../mechanics/shared/tuning';
import { OffscreenTells } from '../render/vfx/offscreen';
import { buildJourney } from '../world/ascent/journey';
import { hiddenWay, SAKURA_HIDDEN as H, SAKURA_HIDDEN_ON } from '../world/journey/sakuraHidden';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { Finds } from './finds';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), LONG = 3_000_000;
type P2 = readonly [number, number];
type XZ = { x: number; z: number };

const WHITE = H.white.id, CAMP = S.camps.hollow.ids, ARCHER = CAMP[2];
const GRADES = [{ name: 'decent', slow: 0, miss: 0.2 }, { name: 'ordinary', slow: 0.12, miss: 0.25 }] as const;
/** he who grabs it and sprints out and never rolls: the white must be able to hurt him (rows 2 and 3) */
const PLAIN = { name: 'never rolls', slow: 0, miss: 1 } as const;
type Grade = (typeof GRADES)[number] | typeof PLAIN;

const ROW = {
  /** s: the fight's limit; what he may take to reach the find; the whole of a flight */
  fight: 90, grab: 25, flight: 75,
  /** s he runs on past the last place while the white still hunts him: letting go takes 3 s outside, and that place is reached sooner */
  tail: 8,
  /** s before the cut at which he rolls (`beforeBlow`), and the spread of it; the reaction to a warning, and to an arrow, with the share of arrows missed */
  lead: 0.15, spread: 0.04, react: 0.25, arrow: { react: 0.25, miss: 0.2 },
  /** m: a wind-up answered from this near. The white's leap from the ground starts from up to 6 m (PHANTOM_AI.groundLeapMax), a bandit's swing from decentBot's 3.2 */
  windup: { white: 6.5, other: 3.2 },
  /** m from a place of the flight at which he has reached it */
  by: 2.5,
  /** his border: s outside before the white must have let go, s to spare for the order of a step, and m of grace */
  border: { secs: 3, spare: 0.1, grace: 0.5 },
  /** standing: degrees, m of water, m between his feet and the ground under his middle (a body on a slope rests on its uphill corner) */
  stand: { slope: 45, wade: 0.8, gap: 0.5 },
  body: { r: 0.35, h: 1.7 },
  screen: { w: 1280, h: 720 },
  /** the Mechanics Lead (2ae1642c, 367abfb9, cfbbd7fd), of 20: he is a GUARD, so he has a floor of his own. In the open fight he begins a strike before he falls, and it lasts `secs` at the median; of those who grab the
   *  shuriken and sprint two of his cuts fall on the way of `met` before the camp's opening, each warned of in full, and of those who never roll `hurt` are hit at least once, with the camp dead and alive. And the player's side: fights won, flights survived with the camp dead (`out`) and alive (`whole`), hearts lost
   *  at the median */
  bars: { decent: { wins: 18, hearts: 1, out: 18, whole: 16 }, ordinary: { wins: 14, hearts: 2, out: 14, whole: 10 }, taken: 16, begins: 18, secs: 8, met: 18, hurt: 16 },
  /** s: a cut is warned of in full (the Mechanics Lead 05bf6564) when its warning runs `runs` (the cut lands 0.8 s after it opens), he is seen or marked for `seen` of it, and he is never out of the
   *  picture without a mark. A trunk may hide him for a moment; `end`: the last s before the cut, where that would read worst (printed, no bar) */
  warned: { runs: 0.79, seen: 0.5, end: 0.2, veil: 0.15 },
} as const;
const PLACES = { bend: [38.4, -69.2], fire: [48.6, -69], opening: [54, -77] } as const satisfies Record<string, P2>;
type Place = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as Place[], LAST: P2 = [40, -107];

const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;
const most = (v: number[]) => v.reduce((a, b) => Math.max(a, b), 0), sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const bar = (of20: number) => Math.ceil((of20 * RUNS) / 20);
const off = (p: P2, q: XZ) => Math.hypot(p[0] - q.x, p[1] - q.z);
const pt = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const nearest = (line: readonly P2[], [x, z]: P2, from = 0) => line.reduce((b, p, i) => (i >= from && off(p, { x, z }) < off(line[b], { x, z }) ? i : b), from);
const counted = <Q>(r: readonly Q[], is: (q: Q) => boolean) => `${r.filter(is).length}/${r.length}`;
/** DICE=1000: the same rows with other dice */
const DICE = Number(env.DICE ?? 0);
const seeds = <Q>(run: (seed: number) => Q, from: number) => Array.from({ length: RUNS }, (_, n) => run(from + DICE + n));

describe.skipIf(!env.MEASURE)('the white ninja at the hidden shuriken', () => {
  let level: Level, physics: PhysicsWorld, area: readonly Box3[];
  const way = hiddenWay(), trail = sakuraTrail();
  // (out along the path, west round the fire and the cart, through the camp's opening, and on along the maze's trail; `last`: where it comes to LAST. The trail goes on behind that)
  const opening = nearest(trail, [54, -79.5]), last = nearest(trail, LAST, opening);
  const camp: P2[] = [[48.4, -71.6], [49, -74.4], [51.8, -74.6], [54, -77]];
  const back: P2[] = [[H.clearing[0], H.clearing[1]], ...[...way].reverse(), ...camp], out: P2[] = [...back, ...trail.slice(opening)], outLast = back.length + last - opening;

  // (he arrives in the player's picture, as the captain wants him in this level; the game's switch for it is off by default. IN_VIEW=0 measures him as he fought before)
  const wasInView = WHITE_ARRIVAL.inView;
  afterAll(() => { WHITE_ARRIVAL.inView = wasInView; });
  // (not at collection: whoever leaves MEASURE off does not pay for a level)
  beforeAll(() => {
    WHITE_ARRIVAL.inView = env.IN_VIEW !== '0';
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = SAKURA_HIDDEN_ON.on = true;
      level = buildJourney(Number(env.LEVEL ?? 1));
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on] = was; }
    physics = new PhysicsWorld(level);
    area = level.spawns.enemies.find((e) => e.id === WHITE)!.ambush!.pursueArea!;
  }, 300_000);

  const inArea = (q: XZ, grace = 0) => area.some((b) => q.x >= b.min.x - grace && q.x <= b.max.x + grace && q.z >= b.min.z - grace && q.z <= b.max.z + grace);

  // ---------------------------------------------------------------- one run: the player, the enemies a row names, and everything that is watched
  /** One of the white's strikes, from its warning on. */
  interface Tell { /** its warning opened outside the picture */ outside: boolean; /** s in which he saw the white, or a mark at the edge of the picture for him */ drawn: number;
    /** s in which the white was in the picture but behind something, and s outside it with no mark */ hidden: number; unmarked: number; /** s in the picture with nothing solid before him, but blossom or a shrub */ veiled: number; /** where the warning opened */ from: Vec3; /** step by step: was he hidden behind something */ behind: boolean[]; /** where the cut fell, where he was then, and m between them */ cut: Vec3 | null; him: Vec3 | null; gap: number; /** how it ended, and sim s of it */ end: 'fell' | 'called off' | 'open'; ended: number }
  // THE BLOSSOM HE MAY STAND IN is no solid, and no line of sight asks for it: a picture showed him inside it for half a second of his warning. So it is laid out here as it is drawn, with the measures of
  // sakuraHidden.test.ts: a wall cherry's crown from 1.4 m over its foot, a trail cherry's from 3.7 m, 2.6 m round; the sprays at both feet to 0.9 m; a shrub 0.55 m high (and none is drawn near a worn path)
  let veil: { x: number; z: number; r: number; y0: number; y1: number }[] | null = null;
  const veils = () => (veil ??= level.decor.filter((d) => area.some((b) => d.pos.x > b.min.x - 12 && d.pos.x < b.max.x + 12 && d.pos.z > b.min.z - 12 && d.pos.z < b.max.z + 12)).flatMap((d) => {
    const { pos: { x, y, z }, scale: k } = d, yaw = d.yaw ?? 0;
    if (d.kind === 'blossom') return [...[-1.2, 1.2].map((m) => ({ x: x + m * k * Math.cos(yaw), z: z - m * k * Math.sin(yaw), r: k, y0: y, y1: y + 0.9 * k })), { x, z, r: 2.6 * k, y0: y + (d.tag === 'sakura-trail' ? 3.7 : 1.4), y1: y + 7 * k }];
    const worn = Math.min(...way.map(([a, b]) => Math.hypot(a - x, b - z))) - H.width / 2;
    return d.tag === 'shrub' && worn > 1.8 * k ? [{ x, z, r: 0.26 * k, y0: y, y1: y + 0.55 * k }] : [];
  }));
  /** The game opens the leaves between the lens and the PLAYER's chest (`treeDoor` in render/world/foliageFade.ts, its sums): is this point of them drawn away? Nothing opens beyond him, towards a foe */
  const opened = (eye: Vec3, chest: Vec3, x: number, y: number, z: number): boolean => {
    const [bx, by, bz] = [chest.x - eye.x, chest.y - eye.y, chest.z - eye.z], [rx, ry, rz] = [x - eye.x, y - eye.y, z - eye.z], reach2 = bx * bx + by * by + bz * bz, forward = rx * bx + ry * by + rz * bz;
    if (forward >= reach2 || reach2 < 0.001) return false;
    const smooth = (lo: number, hi: number, v: number) => { const k = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); return k * k * (3 - 2 * k); };
    const t = Math.max(0, forward / reach2), side = Math.hypot(bx, bz), far = (reach2 - forward) / Math.sqrt(reach2), left = side > 0.1 ? Math.min(far, side - (rx * bx + rz * bz) / side) : far;
    const width = 0.44 + (1.22 - 0.44) * t, cut = 1 - smooth(width, width + 0.48, Math.hypot(rx - t * bx, (ry - t * by) * 0.77, rz - t * bz)), lens = 1 - smooth(0.72, 1.35, Math.hypot(rx, ry, rz));
    return Math.max(lens, cut) * smooth(0, Math.min(0.32, 0.38 * Math.sqrt(reach2)), left) > 0.5;
  };
  /** m of blossom and shrub drawn between the lens and a point, with the player's chest at `chest` */
  const veilBetween = (a: Vec3, b: Vec3, chest: Vec3): number => {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), n = Math.max(1, Math.ceil(d / 0.1)), near = veils().filter((q) => Math.hypot(q.x - b.x, q.z - b.z) < d + q.r);
    let m = 0;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t; if (near.some((q) => y > q.y0 && y < q.y1 && Math.hypot(x - q.x, z - q.z) < q.r) && !opened(a, chest, x, y, z)) m += d / n; }
    return m;
  };
  const inFull = (k: Tell) => k.drawn + k.hidden + k.veiled + k.unmarked >= ROW.warned.runs && k.drawn >= ROW.warned.seen - 1e-6 && k.unmarked < 1e-6;
  /** s of the longest single stretch in which something hid him, and was he hidden in the last moment before the cut */
  const longest = (k: Tell) => k.behind.reduce((o, b) => { const run = b ? o.run + FIXED_DT : 0; return { run, most: Math.max(o.most, run) }; }, { run: 0, most: 0 }).most;
  const atEnd = (k: Tell) => k.behind.slice(-Math.round(ROW.warned.end / FIXED_DT)).some(Boolean);
  const hiding = (all: Tell[]) => `behind something for ${Math.max(0, ...all.map(longest)).toFixed(2)} s at most in a stretch, in the last ${ROW.warned.end} s before the cut in ${all.filter(atEnd).length} of ${all.length}; in blossom for ${Math.max(0, ...all.map((k) => k.veiled)).toFixed(2)} s at most, for 0.3 s or more in ${all.filter((k) => k.veiled >= 0.3).length}`;
  interface GaveUp { his: Vec3; him: Vec3; secs: number }

  const stage = (grade: Grade, seed: number, ids: readonly number[], at: P2, yaw: number) => {
    const sim = new Sim(level), log: BenchEvent[] = [], dice = new Rng(seed * 4447 + 11);
    const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x: at[0], y: sim.physics.groundHeight(at[0], at[1]).y + 0.01, z: at[1] }, playerYaw: yaw } });
    // (as the game wires them: a find raises what he can carry)
    const finds = new Finds(level.finds!, 3, 1);
    components.setShurikenMax(3, false);
    sim.events.on('maxShurikenUp', (e) => components.setShurikenMax(e.shurikenMax, e.gained));
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));
    const men = ids.map((id) => sim.actors.find((a) => a.id === id)!), white = men[ids.indexOf(WHITE)];
    if (men.some((m) => !m)) throw new Error(`not all of ${ids.join(', ')} are on the level`);

    // the player: one fighter for the fight and the flight, so his dice are one stream. In flight he does nothing but roll, on the way he already runs
    let fighting = false;
    const eye = new GameEye(sim.physics, p, yaw);
    const notice: Notice = (s) => ({ at: Math.max(s.shownAt + ROW.react + grade.slow, s.landsAt - ROW.lead + (s.u * 2 - 1) * ROW.spread), way: fighting ? 'in' : 'moving' });
    const bot = fighterBot({
      eye, seed, physics: sim.physics, view: viewOf(men), notice, miss: grade.miss, windupWithin: (v) => (v.id === WHITE ? ROW.windup.white : ROW.windup.other),
      swords: (rng) => { const his = decentBot(hintFor())(rng); return (s) => (fighting ? his(s) : emptyInput()); },
    });
    const lag = seed % 4, queue: { input: InputState | null; roll: boolean }[] = [], arrows = new Map<number, number>();

    const o = {
      sim, p, men, white, lost: 0, taken: false, /** sim s of the white's cue */ woke: null as number | null, /** somebody of the camp stirred before that */ early: false,
      /** every strike of his that began, in order */ opened: [] as Tell[], strikes: [] as Tell[], /** warnings of his that began, whatever became of them */ begun: 0, /** blows of the white's own that hurt him */ byHim: 0, /** cuts of his with no warning at all */ unannounced: 0, gaveUp: null as GaveUp | null, died: null as Vec3 | null, killer: null as number | null,
      /** s with so many of them alert at once */ hunted: new Map<number, number>(), /** steps on which the white's warning and another's ran, and on which any two did */ both: 0, pairs: 0,
      /** row 4: s he has been outside without a break, whether that ever came to 3 s, and what broke the rule */ outside: 0, wasOut: false, late: 0, strays: [] as string[],
      /** row 5: steps with the white's body in a solid, and the first */ inside: 0, where: '',
      step,
    };

    // the white's strikes, and whether the picture warned of them: the game's own marks, laid out for the game's own camera
    let tell: Tell | null = null;
    const tells = new OffscreenTells(), lens = new T.PerspectiveCamera(eye.cam.fov, ROW.screen.w / ROW.screen.h, 0.1, 500), chest = new T.Vector3();
    tells.readButtons = () => 0;
    tells.attach(sim.events);
    const stray = (what: string, q: Vec3) => { if (!inArea(q, ROW.border.grace)) o.strays.push(`${what} at ${pt(q)}, t ${sim.time.toFixed(1)}`); };
    sim.events.onAny((type, e) => log.push({ type, p: e as unknown as Record<string, unknown>, time: sim.time }));
    sim.events.on('ambush', (e) => { if (e.groupId === H.white.group) o.woke ??= sim.time; });
    sim.events.on('teleport', (e) => { if (e.actorId === WHITE && e.phase === 'appear') stray('appears', e.to); });
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === WHITE) { o.begun++; tell = { outside: !framed(e.pos), drawn: 0, hidden: 0, unmarked: 0, veiled: 0, from: { ...e.pos }, behind: [], cut: null, him: null, gap: NaN, end: 'open', ended: Infinity }; o.opened.push(tell); } });
    sim.events.on('teleportCancelled', (e) => { if (e.actorId !== WHITE) return; if (tell) Object.assign(tell, { end: 'called off', ended: sim.time }); tell = null; });
    // (he publishes every cut as a `swipe`, whether it lands on somebody or not)
    sim.events.on('swipe', (e) => {
      if (e.ownerId !== WHITE) return;
      stray('lands and strikes', white.pos);
      if (tell) o.strikes.push(Object.assign(tell, { cut: { ...white.pos }, him: { ...p.pos }, gap: Math.hypot(white.pos.x - p.pos.x, white.pos.z - p.pos.z), end: 'fell', ended: sim.time })); else o.unannounced++;
      tell = null;
    });
    // (the blow is published after the death it brings)
    sim.events.on('hit', (e) => { if (e.targetId !== p.id) return; if (e.killed) o.killer = e.attackerId; if (e.attackerId === WHITE) o.byHim++; });
    sim.events.on('playerDamaged', (e) => { o.lost += e.amount; });
    sim.events.on('playerDied', () => { o.died = { ...p.pos }; });

    /** is his chest in the picture? (the marks' own question, offscreen.ts) */
    function framed(q: Vec3): boolean {
      const c = eye.cam.position, f = eye.cam.forward();
      lens.position.set(c.x, c.y, c.z);
      lens.lookAt(c.x + f.x, c.y + f.y, c.z + f.z);
      lens.updateMatrixWorld();
      chest.set(q.x, q.y + 1.2, q.z).project(lens);
      return chest.z < 1 && Math.abs(chest.x) <= 1 && Math.abs(chest.y) <= 1;
    }

    /** One step: he fights, runs to `goal`, or stands (null). In flight he answers strikes with a roll, and arrows always. */
    function step(goal: 'fight' | P2 | null, gait: 'run' | 'sprint' | 'sneak' = 'run'): void {
      fighting = goal === 'fight';
      const events = log.splice(0), s = senseFor(sim, p, men, events);
      const walk = (pressed: Action[] = []): InputState | null => {
        if (!goal || goal === 'fight') return null;
        return scriptedInput(gait === 'run' ? ['forward'] : ['forward', gait], pressed, [], Math.atan2(goal[0] - p.pos.x, goal[1] - p.pos.z));
      };
      let input = bot.decide(s), roll = !!input?.pressed.dodge;
      for (const a of s.projectiles) if (a.kind === 'arrow' && !arrows.has(a.id)) arrows.set(a.id, dice.next() < ROW.arrow.miss ? Infinity : sim.time + ROW.arrow.react);
      for (const [id, due] of arrows) {
        if (due > sim.time) continue;
        arrows.set(id, Infinity);
        if (roll || !s.projectiles.some((a) => a.id === id)) continue;
        input = walk(['dodge']) ?? scriptedInput([dice.next() < 0.5 ? 'left' : 'right'], ['dodge'], [], eye.cam.yaw);
        roll = true;
      }
      // (what he decides comes 0 to 3 steps late, by the seed, as in the other benches; where he runs does not)
      // (in flight the bot's idle input is dropped: it looks north, and would turn the camera by which the white picks his place)
      queue.push({ input: fighting || roll ? input : null, roll });
      const due = queue.length > lag ? queue.shift()! : { input: null, roll: false }, before = { ...white.pos }, was = white.awareness();
      sim.step(eye.see(fighting || due.roll ? due.input : walk()), FIXED_DT);
      if (finds.step(p, sim.physics, sim.events)) o.taken = true;
      watch(before, was);
    }

    function watch(before: Vec3, was: ReturnType<Actor['awareness']>): void {
      const views = men.map((m) => m.view()), living = men.filter((m) => m.hp() > 0);
      tells.update(FIXED_DT, [p.view(), ...views]);
      const inPicture = framed(white.pos);
      tells.layout(ROW.screen.w, ROW.screen.h, lens, p.view(), FIXED_DT);
      // (in the picture but behind a trunk is not seen, and there is no mark for him either. A mark is never left out, so with him outside the picture and one shown it is his, or shared with him)
      const eyes = eye.cam.position, seen = inPicture && sim.physics.lineOfSight(eyes, { x: white.pos.x, y: white.pos.y + 1.2, z: white.pos.z });
      tell?.behind.push(inPicture && !seen);
      // (his head or his chest in the open: less than a hand's breadth of blossom before it)
      const open = seen && !!tell && [1.6, 1.2].some((up) => veilBetween(eyes, { x: white.pos.x, y: white.pos.y + up, z: white.pos.z }, { x: p.pos.x, y: p.pos.y + p.view().height * 0.6, z: p.pos.z }) < ROW.warned.veil);
      if (tell && (open || (!inPicture && tells.shown > 0))) tell.drawn += FIXED_DT;
      else if (tell && seen) tell.veiled += FIXED_DT;
      else if (tell && inPicture) tell.hidden += FIXED_DT;
      else if (tell) tell.unmarked += FIXED_DT;

      if (o.woke === null && men.some((m) => m !== white && m.awareness() !== 'unaware')) o.early = true;
      if (!p.alive()) return;
      const n = living.filter((m) => m.awareness() === 'alert').length, warn = living.filter((m) => m.view().telegraph);
      o.hunted.set(n, (o.hunted.get(n) ?? 0) + FIXED_DT);
      if (warn.length > 1) o.pairs++;
      if (warn.length > 1 && warn.includes(white)) o.both++;
      const hunts = white.hp() > 0 && white.awareness() !== 'unaware';
      if (was !== 'unaware' && white.hp() > 0 && !hunts) o.gaveUp ??= { his: before, him: { ...p.pos }, secs: sim.time - (o.woke ?? sim.time) };
      o.outside = inArea(p.pos) ? 0 : o.outside + FIXED_DT;
      // (he lets go on the very step the 3 s are full, and the run ends there)
      if (o.outside >= ROW.border.secs - 2 * FIXED_DT) o.wasOut = true;
      if (hunts && o.outside >= ROW.border.secs + ROW.border.spare) o.late++;
      if (white.alive()) {
        // (a hair inside his own body: standing on a thing or touching a trunk is not being in it)
        const b = white.bounds(), e = 0.03, hit = sim.physics.querySolids({ min: { x: b.min.x + e, y: b.min.y + 0.05, z: b.min.z + e }, max: { x: b.max.x - e, y: b.max.y - e, z: b.max.z - e } });
        if (hit.length && !o.inside++) o.where = `in ${hit[0].tag ?? hit[0].material} ${hit[0].id} at ${pt(white.pos)}, t ${sim.time.toFixed(1)}`;
      }
    }
    return o;
  };
  type Stage = ReturnType<typeof stage>;

  /** Goes along a line: the place he makes for now. A roll or a blow may throw him past a point, so one nearer to the next has passed it. */
  const follow = (line: readonly P2[], p: Actor) => {
    const f = { k: 0, next: (): P2 => { while (f.k < line.length - 1 && (off(line[f.k], p.pos) < 1.2 || off(line[f.k + 1], p.pos) < off(line[f.k], p.pos))) f.k++; return line[f.k]; } };
    return f;
  };
  /** Why the white does not stand where he is, or null. */
  const footing = ({ white: w, sim }: Stage): string | null => {
    const { x, y, z } = w.pos, g = sim.physics.groundHeight(x, z, y + ROW.stand.gap), water = sim.physics.waterAt(x, z), at = pt(w.pos), who = w.hp() > 0 ? 'alive' : 'dead';
    if (Math.abs(y - g.y) > ROW.stand.gap) return `${who}, ${(y - g.y).toFixed(1)} m over the ground at ${at}`;
    if (isUnstandableTop(g.solid) || onCapAt(sim.physics, x, y, z, ROW.body.r, ROW.body.h)) return `${who}, on a top nobody stands on at ${at}`;
    if (!g.solid && sim.physics.terrain.slopeDeg(x, z) >= ROW.stand.slope) return `${who}, on a slope of ${sim.physics.terrain.slopeDeg(x, z).toFixed(0)} degrees at ${at}`;
    return water && water.surfaceY - y > ROW.stand.wade ? `${who}, in the water at ${at}` : null;
  };

  // ---------------------------------------------------------------- the fight in the clearing (rows 1 and 5)
  const fights = new Map<string, ReturnType<typeof fightOnce>>(), flights = new Map<string, ReturnType<typeof fleeOnce>>();
  const fightOnce = (grade: Grade, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), at: P2 = [way[0][0] + rng.range(-0.6, 0.6), way[0][1] + rng.range(-0.6, 0.6)], wait = rng.range(0, 1.5);
    const s = stage(grade, seed, [WHITE], at, Math.atan2(way[2][0] - at[0], way[2][1] - at[1])), { sim, p, white } = s, middle: P2 = [H.clearing[0], H.clearing[1]], line = follow([...way, middle], p);
    while (sim.time < wait) s.step(null);
    for (const end = sim.time + ROW.grab; sim.time < end && p.alive() && off(middle, p.pos) > 2;) s.step(line.next());
    const began = s.woke ?? sim.time;
    while (sim.time - began < ROW.fight && p.alive() && white.hp() > 0) s.step('fight');
    const r = { seed, won: p.alive() && white.hp() <= 0, died: !p.alive(), woke: s.woke !== null, lost: s.lost, secs: sim.time - began, strikes: [...s.strikes], begun: s.begun, unannounced: s.unannounced };
    // (row 5 asks where he ends: he is given time to come down, and out of a portal)
    const over = sim.time;
    while (sim.time - over < 5 && (sim.time - over < 1.5 || !(white.hp() <= 0 || white.alive()) || !white.view().grounded)) s.step(null);
    return { ...r, inside: s.inside, where: s.where, footing: footing(s) };
  };
  const fight = (grade: Grade, seed: number) => {
    const key = `${grade.name} ${seed}`, r = fights.get(key) ?? fightOnce(grade, seed);
    fights.set(key, r);
    return r;
  };

  // ---------------------------------------------------------------- the grab and the flight (rows 2 to 5)
  /** `whole`: all four are alive, and he starts between the two cherries and sneaks to the bend. Else only the white is, and he runs in from the fire. He sprints out. */
  const fleeOnce = (grade: Grade, whole: boolean, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), from = whole ? nearest(way, [46, -68.55]) : 0, bend = nearest(way, PLACES.bend), wait = rng.range(0, whole ? 1 : 1.5);
    const at: P2 = [way[from][0] + rng.range(-0.5, 0.5), way[from][1] + rng.range(-0.5, 0.5)], side = rng.next() < 0.5 ? -1.8 : 1.8;
    const s = stage(grade, seed, whole ? [WHITE, ...CAMP] : [WHITE], at, Math.atan2(way[from + 2][0] - at[0], way[from + 2][1] - at[1])), { sim, p, white } = s;
    // (round the white, who stands straight before the find)
    const inward = follow([...way.slice(from), [H.white.at[0] + side, H.white.at[1]], [H.find.at[0], H.find.at[1]]], p);
    while (sim.time < wait) s.step(null);
    for (const end = sim.time + ROW.grab; sim.time < end && p.alive() && !s.taken;) { const to = inward.next(); s.step(to, whole && s.woke === null && inward.k < bend - from ? 'sneak' : 'run'); }
    // (no two runs the same: he stands a moment, or not, and keeps to a line of his own beside the drawn one, up to 0.6 m off it. Else 20 runs of a man who never rolls are one run 20 times)
    const pause = rng.range(0, 0.5), dx = rng.range(-0.4, 0.4), dz = rng.range(-0.4, 0.4), own = out.map(([x, z]): P2 => [x + dx + rng.range(-0.2, 0.2), z + dz + rng.range(-0.2, 0.2)]);
    for (const end = sim.time + pause; sim.time < end && p.alive();) s.step(null);
    const fled = sim.time, before = s.begun, struck = s.strikes.length, byHim0 = s.byHim, line = follow(own, p), reached: Partial<Record<Place, number>> = {};
    let there: number | null = null, met: number | null = null, toFire = 0, toOpening = 0, cuts = 0, hurried = 0, through = Infinity;
    while (sim.time - fled < ROW.flight && p.alive()) {
      const to = line.next();
      if (line.k >= outLast) there ??= sim.time;
      if (there !== null && (white.hp() <= 0 || white.awareness() === 'unaware' || sim.time - there >= ROW.tail)) break;
      s.step(to, 'sprint');
      // (the strikes begun at him on his way out, until he is at the fire and until he is through the camp's opening)
      if (met === null && s.begun > before && reached.opening === undefined) met = sim.time - fled;
      if (reached.fire === undefined) toFire = s.begun - before;
      if (reached.opening === undefined) toOpening = s.begun - before;
      if (reached.opening === undefined) { const fell = s.strikes.slice(struck); cuts = fell.length; hurried = fell.filter((k) => !inFull(k)).length; }
      if (p.alive()) for (const name of NAMES) if (reached[name] === undefined && off(PLACES[name], p.pos) < ROW.by) reached[name] = s.lost;
      if (reached.opening !== undefined) through = Math.min(through, sim.time);
    }
    const top = most([...s.hunted.keys()]);
    // (his way out begins with the grab: a strike that was already running when he set off is one of it)
    // (the Mechanics Lead ebb9d19c: a strike begun before the opening counts when its whole warning ran and the cut fell, also when a roll had carried him out from under it or through the opening. One that
    //  never began or was called off does not)
    const begun = s.opened.filter((k, i) => i < before + toOpening && (i >= before || k.ended > fled)), good = begun.filter((k) => k.end === 'fell' && inFull(k)).length;
    return {
      seed, met, barred: good >= 2, good, opened: begun.length, off: begun.filter((k) => k.end === 'called off').length, after: begun.filter((k) => k.end === 'fell' && k.ended > through).length, toFire, toOpening, cuts, hurried, pause, fell: s.strikes.slice(struck, struck + cuts), onWay: s.byHim - byHim0, taken: s.taken, woke: s.woke !== null, early: s.early,
      died: s.died && { at: s.died, by: s.killer }, lost: s.lost, reached,
      there: there !== null, secs: sim.time - fled, gaveUp: s.gaveUp, at: { ...p.pos },
      top, topSecs: s.hunted.get(top) ?? 0, both: s.both, pairs: s.pairs, wasOut: s.wasOut, late: s.late, strays: s.strays, inside: s.inside, where: s.where,
    };
  };
  /** TRACE=1: every cut of one flight, how it was warned of and how far from him it fell */
  const ends = (r: ReturnType<typeof fleeOnce>[]) => {
    const short = r.filter((q) => !q.barred);
    return `strikes begun before the opening ${r.map((q) => q.opened).join(' ')}: called off ${sum(r.map((q) => q.off))}, fell after he was through ${sum(r.map((q) => q.after))}; of the ${short.length} runs short of two, a second never began in ${short.filter((q) => q.opened < 2).length}, one was called off in ${short.filter((q) => q.opened >= 2 && q.off).length}`;
  };
  const trace = (q: ReturnType<typeof fleeOnce>, whole: boolean): string => [
    `TRACE ${whole ? 'alive' : 'dead'} run ${q.seed}`, `stood ${q.pause.toFixed(2)} s`, `hit ${q.onWay}`,
    ...q.fell.map((k) => `cut at ${pt(k.cut!)}, he at ${pt(k.him!)}, ${k.gap.toFixed(1)} m off; seen or marked ${k.drawn.toFixed(2)} s, opened at ${pt(k.from)}, in blossom ${k.veiled.toFixed(2)}, hidden ${k.hidden.toFixed(2)}, unmarked ${k.unmarked.toFixed(2)}`),
  ].join(' | ');
  const flee = (grade: Grade, whole: boolean, seed: number) => {
    const key = `${grade.name} ${whole} ${seed}`, r = flights.get(key) ?? fleeOnce(grade, whole, seed);
    flights.set(key, r);
    return r;
  };
  type Flight = ReturnType<typeof fleeOnce>;
  const ended = (q: Flight) => (q.died ? `died at ${pt(q.died.at)} by ${q.died.by ?? 'no enemy'}` : `alive at ${pt(q.at)}`);
  const quit = (g: GaveUp | null) => (g ? `gave up at ${pt(g.his)}, he at ${pt(g.him)}, ${g.secs.toFixed(1)} s after his cue` : 'never gave up');

  // ---------------------------------------------------------------- the rows
  it('0: the lines the player runs are free', () => {
    const bad: string[] = [], step = MOVE.stepHeight, r = ROW.body.r;
    const line: P2[] = [...back, ...trail.slice(opening, last + 1)];
    for (let i = 1; i < line.length; i++) for (let k = 0, n = Math.ceil(Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) / 0.25) || 1; k <= n; k++) {
      const x = line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * k) / n, z = line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * k) / n;
      const y = Math.max(...[-r, 0, r].flatMap((a) => [-r, 0, r].map((b) => physics.terrainHeight(x + a, z + b))));
      // (what he steps up onto is not in his way)
      const hit = physics.querySolids(bodyBox({ pos: { x, y: y + step, z }, radius: r, height: ROW.body.h - step }))[0];
      if (hit) bad.push(`${hit.tag ?? hit.material} ${hit.id} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
    expect([...new Set(bad)]).toEqual([]);
  }, 300_000);

  for (const grade of GRADES) it(`1: the camp first, then the path: the fight in the clearing, ${grade.name}`, () => {
    const r = seeds((n) => fight(grade, n), 101), all = r.flatMap((q) => q.strikes), limit = ROW.bars[grade.name], bad: string[] = [];
    const wins = r.filter((q) => q.won).length, hearts = med(r.map((q) => q.lost)), secs = r.map((q) => q.secs);
    // (he always appears where the camera does not look, by his class: so "out of view" by itself is no fault, and what the bar asks is whether anything was drawn)
    const blind = all.filter((k) => k.drawn === 0).length + sum(r.map((q) => q.unannounced)), shortest = all.reduce((a, k) => Math.min(a, k.drawn), Infinity);
    console.log([
      `WHITE 1 the fight, ${grade.name}`, `won ${wins}/${RUNS}, died ${counted(r, (q) => q.died)}, not over in ${ROW.fight} s ${counted(r, (q) => !q.won && !q.died)}`,
      `hearts lost: median ${hearts}, worst ${most(r.map((q) => q.lost))}`, `seconds: median ${med(secs).toFixed(1)}, longest ${most(secs).toFixed(1)}`,
      `began a strike before he fell in ${counted(r, (q) => q.begun > 0)}`, `his strikes ${all.length}, warned from outside the picture ${all.filter((k) => k.outside).length}, with nothing drawn ${blind}`,
      `his first strike with nothing drawn in ${counted(r, (q) => q.strikes[0]?.drawn === 0)}`, `the shortest time a warning was drawn ${shortest.toFixed(2)} s`,
    ].join(' | '));
    for (const q of r.filter((k) => !k.won).slice(0, 3)) {
      console.log(`  run ${q.seed}: ${q.died ? 'died' : 'not over'} after ${q.secs.toFixed(1)} s, ${q.lost} hearts lost, ${q.strikes.length} strikes`);
    }
    if (!all.length) bad.push('he never struck, so this shows nothing');
    if (r.some((q) => !q.woke)) bad.push(`he never woke in ${counted(r, (q) => !q.woke)}`);
    if (r.filter((q) => q.begun > 0).length < bar(ROW.bars.begins)) bad.push(`he began a strike in ${counted(r, (q) => q.begun > 0)}, the bar is ${bar(ROW.bars.begins)}`);
    if (med(secs) < ROW.bars.secs) bad.push(`${med(secs).toFixed(1)} s at the median, the bar is ${ROW.bars.secs}`);
    if (wins < bar(limit.wins)) bad.push(`won ${wins} of ${RUNS}, the bar is ${bar(limit.wins)}`);
    if (hearts > limit.hearts) bad.push(`${hearts} hearts lost at the median, the bar is ${limit.hearts}`);
    if (blind) bad.push(`${blind} strikes with nothing drawn`);
    expect(bad).toEqual([]);
  }, LONG);

  for (const grade of GRADES) it(`2: grab and run, ${grade.name}`, () => {
    const r = seeds((n) => flee(grade, false, n), 201), taken = r.filter((q) => q.taken).length, gone = r.flatMap((q) => (q.gaveUp ? [q.gaveUp] : [])), lost = r.map((q) => q.lost);
    // (the hearts are those lost up to the place, by the runs that came there alive)
    const places = NAMES.map((name) => {
      const h = r.flatMap((q) => q.reached[name] ?? []);
      return `alive at the ${name} ${h.length}/${RUNS}, lost by then: median ${med(h)}, worst ${most(h)}`;
    });
    const met = r.flatMap((q) => (q.met === null ? [] : [q.met])), alive = r.filter((q) => !q.died).length, limit = ROW.bars[grade.name];
    console.log([
      `WHITE 2 grab and run, ${grade.name}`, `taken ${taken}/${RUNS}`, `two cuts on his way before the opening, warned in full, in ${counted(r, (q) => q.barred)} (${ends(r)}; ${sum(r.map((q) => q.hurried))} not warned of in full; ${hiding(r.flatMap((q) => q.fell))}), hit by him on the way in ${counted(r, (q) => q.onWay > 0)}, the first strike begun after ${met.length ? `${med(met).toFixed(1)} s` : 'never'}`, ...places, `came to (${LAST.join(', ')}) ${counted(r, (q) => q.there)}, died ${counted(r, (q) => !!q.died)}`,
      `hearts lost in all: median ${med(lost)}, worst ${most(lost)}`, `he gave up in ${gone.length}/${RUNS}, ${med(gone.map((g) => g.secs)).toFixed(1)} s after his cue at the median`,
    ].join(' | '));
    for (const q of r.slice(0, 3)) console.log(`  run ${q.seed}: ${q.taken ? 'taken' : 'not taken'}, ${q.lost} hearts lost, ${ended(q)}; the white ${q.woke ? quit(q.gaveUp) : 'never woke'}`);
    expect(r.some((q) => q.woke), 'he never woke, so this shows nothing').toBe(true);
    expect(taken, 'runs in which the find was taken').toBeGreaterThanOrEqual(bar(ROW.bars.taken));
    expect(r.filter((q) => q.barred).length, 'runs in which two of his cuts fell on the way before the opening, each warned in full').toBeGreaterThanOrEqual(bar(ROW.bars.met));
    expect(alive, 'runs he got out of alive').toBeGreaterThanOrEqual(bar(limit.out));
    expect(med(lost), 'hearts lost at the median').toBeLessThanOrEqual(limit.hearts);
  }, LONG);

  for (const grade of GRADES) it(`3: the flight back through the living camp, ${grade.name}`, () => {
    const r = seeds((n) => flee(grade, true, n), 301), dead = r.filter((q) => q.died), lost = r.map((q) => q.lost), lead = most(r.map((q) => q.top));
    const tops = [0, 1, 2, 3, 4].map((n) => `${n} in ${r.filter((q) => q.top === n).length}`).join(', '), long = med(r.filter((q) => q.top === lead).map((q) => q.topSecs));
    console.log([
      `WHITE 3 through the living camp, ${grade.name}`, `the white began a strike at him before he left the camp in ${counted(r, (q) => q.met !== null)}`, `died ${dead.length}/${RUNS}, taken ${counted(r, (q) => q.taken)}, came to (${LAST.join(', ')}) ${counted(r, (q) => q.there)}`,
      `hearts lost: median ${med(lost)}, worst ${most(lost)}`, `most hunting him at once: ${tops}; ${lead} at once for ${long.toFixed(1)} s at the median`,
      `steps with the white's warning and another's (a bandit's, or the draw of ${ARCHER}): ${sum(r.map((q) => q.both))}, in ${counted(r, (q) => q.both > 0)}`,
      `steps with any two warnings ${sum(r.map((q) => q.pairs))}`,
      `the camp stirred before the white woke in ${counted(r, (q) => q.early)}`, `died at ${dead.map((q) => `${pt(q.died!.at)} by ${q.died!.by ?? 'no enemy'}`).join(', ') || 'no place'}`,
    ].join(' | '));
    for (const q of [...dead, ...r.filter((k) => !k.died)].slice(0, 3)) {
      console.log(`  run ${q.seed}: ${q.lost} hearts lost, ${ended(q)}, ${q.top} at once for ${q.topSecs.toFixed(1)} s; the white ${q.woke ? quit(q.gaveUp) : 'never woke'}`);
    }
    expect(r.some((q) => q.woke), 'he never woke, so this shows nothing').toBe(true);
    expect(RUNS - dead.length, 'runs he got out of alive').toBeGreaterThanOrEqual(bar(ROW.bars[grade.name].whole));
  }, LONG);

  for (const whole of [false, true]) it(`${whole ? 3 : 2}: he who never rolls, the camp ${whole ? 'alive' : 'dead'}`, () => {
    const r = seeds((n) => flee(PLAIN, whole, n), whole ? 301 : 201), hurt = r.filter((q) => q.onWay > 0).length;
    if (env.TRACE === '1') for (const q of r) console.log(trace(q, whole));
    console.log([
      `WHITE ${whole ? 3 : 2} he who never rolls, the camp ${whole ? 'alive' : 'dead'}`, `hit by the white on his way out in ${hurt}/${RUNS}`, `two cuts before the opening in ${counted(r, (q) => q.barred)} (${ends(r)}; ${sum(r.map((q) => q.hurried))} not warned of in full; ${hiding(r.flatMap((q) => q.fell))})`,
      `hearts lost: median ${med(r.map((q) => q.lost))}, worst ${most(r.map((q) => q.lost))}`, `died ${counted(r, (q) => !!q.died)}`,
    ].join(' | '));
    expect(r.some((q) => q.woke), 'he never woke, so this shows nothing').toBe(true);
    expect(hurt, 'runs in which the white hit him').toBeGreaterThanOrEqual(bar(ROW.bars.hurt));
  }, LONG);

  // (his way ends with the boxes of `ambush.pursueArea`: phantom.ts lets go after 3 s outside them)
  for (const grade of GRADES) it(`4: his border, ${grade.name}`, () => {
    const r = [...seeds((n) => flee(grade, false, n), 201), ...seeds((n) => flee(grade, true, n), 301)];
    const late = r.filter((q) => q.late), strays = r.filter((q) => q.strays.length);
    console.log([
      `WHITE 4 his border, ${grade.name}`, `the player was outside for ${ROW.border.secs} s in ${counted(r, (q) => q.wasOut)}`,
      `the white still hunted him then in ${late.length}/${r.length}, at most ${(most(r.map((q) => q.late)) * FIXED_DT).toFixed(1)} s too long`,
      `appeared, landed or struck outside in ${strays.length}/${r.length}, ${sum(r.map((q) => q.strays.length))} times`,
    ].join(' | '));
    for (const q of [...new Set([...strays, ...late])].slice(0, 3)) {
      console.log(`  run ${q.seed}: ${(q.late * FIXED_DT).toFixed(1)} s too long; ${q.strays[0] ?? 'nothing outside'}; ${quit(q.gaveUp)}`);
    }
    expect(r.some((q) => q.wasOut), `he was never outside for ${ROW.border.secs} s, so this shows nothing`).toBe(true);
    expect({ late: late.length, strays: strays.length }).toEqual({ late: 0, strays: 0 });
  }, LONG);

  for (const grade of GRADES) it(`5: never in the scenery, and on his feet after the fight, ${grade.name}`, () => {
    const f = seeds((n) => fight(grade, n), 101), r = [...f, ...seeds((n) => flee(grade, false, n), 201), ...seeds((n) => flee(grade, true, n), 301)];
    const stuck = r.filter((q) => q.inside), fallen = f.filter((q) => q.footing);
    console.log([
      `WHITE 5 his footing, ${grade.name}`, `steps with his body in a solid ${sum(r.map((q) => q.inside))}, in ${stuck.length}/${r.length} runs`,
      `after the fight on ground he can stand on ${counted(f, (q) => !q.footing)}`,
    ].join(' | '));
    for (const text of [...stuck.map((q) => `run ${q.seed}: ${q.where}`), ...fallen.map((q) => `run ${q.seed}: ${q.footing}`)].slice(0, 3)) console.log(`  ${text}`);
    expect({ stuck: stuck.length, fallen: fallen.length }).toEqual({ stuck: 0, fallen: 0 });
  }, LONG);
});
