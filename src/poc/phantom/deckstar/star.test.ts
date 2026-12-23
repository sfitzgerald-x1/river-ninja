// STAGED: RED 2112's SHURIKEN AT A PLAYER ON THE RED FOOTBRIDGE'S DECK (test-only, never to be merged; the Mechanics Lead, 2026-12-23 15:45). He is put 9 to
// 16 m off on the bridge's line and kept from closing in (his own `mayClose`, which the game sets when others hold the places near the player, stays false
// for him alone), so he throws by his own rules. The player stands on the deck looking west (the way out): from the EAST side the shuriken comes from
// behind him, from the WEST side from in front. He rolls at the frozen ordinary player's moment, always along the deck; or never (the control).
// THE SIGN, for each throw: 2112's chest in the picture AND in the camera's free line of sight, or VFX's own mark at the screen's edge (OffscreenTells,
// alpha 0.5 and up; VFX, 15:46). Beside it the control for his BLOW (not staged): a player who stands there and never rolls.
import * as T from 'three';
import { expect, it } from 'vitest';
import { FIXED_DT, type Actor, type CharacterView, type InputState, type Level } from '../../../core/contract';
import { scriptedInput } from '../../../core/input';
import { box3, rightFromYaw, Rng, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import type { BenchEvent } from '../../../mechanics/combat/bench';
import { GameEye, senseFor, viewOf, type EyeView } from '../../../mechanics/combat/fighter';
import { lagFrames } from '../../../mechanics/phantom/standardPlayers.copy.testkit';
import { stretchPlayerV2, VERSION } from '../../../mechanics/phantom/stretchPlayersV2.testkit';
import { OffscreenTells } from '../../../render/vfx/offscreen';
import { buildJourney } from '../../../world/ascent/journey';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const RED = 2112, TRIES = 20, SEEDS = 160, LIMIT = 30, HP = 99, WEST = -Math.PI / 2, W = 1600, H = 900;
const DECK = { x0: 74.2, x1: 90.4, z: 416.5, top: 51.01 };
/** the sign must begin this long before the shuriken reaches him, s */
const SIGN = 0.5;
type Side = 'east' | 'west';
type Way = 'west' | 'east' | 'never';

function inPicture(v: EyeView, p: Vec3): boolean {
  const f = v.forward, r = rightFromYaw(v.yaw), u = { x: -r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y };
  const x = p.x - v.pos.x, y = p.y - v.pos.y, z = p.z - v.pos.z, depth = x * f.x + y * f.y + z * f.z, tan = Math.tan((v.fov * Math.PI) / 360);
  return depth > 0 && Math.abs(x * r.x + z * r.z) <= depth * tan * v.aspect && Math.abs(x * u.x + y * u.y + z * u.z) <= depth * tan;
}

interface Try {
  seed: number; end: 'judged' | 'missed by chance' | 'no roll began' | 'called off' | 'no warning' | 'no place for him'; kind: string; away: number; hit: boolean;
  /** s after the warning: he let go of it, it reached the player (or passed him nearest), the roll began */
  thrown: number; reached: number; near: number; rolled: number;
  /** the sign: s before it reached him that it began, s it could be seen in all, and which: picture / edge / both / none; of the steps in the picture, those with something in between */
  signLead: number; signFor: number; by: string; hidden: number;
}

function one(L: Level, staged: Side | null, x: number, way: Way, seed: number): Try {
  const rng = new Rng(seed * 7213 + 41), away = 9 + ((seed * 0.618034) % 1) * 7, jx = rng.range(-0.3, 0.3), jz = rng.range(-0.4, 0.4);
  const mine = L.spawns.enemies.filter((e) => e.id === RED).map((e) => ({ ...e, pos: { ...e.pos, x: e.pos.x + rng.range(-1, 1), z: e.pos.z + rng.range(-1, 1) } }));
  const lv: Level = { ...L, spawns: { ...L.spawns, enemies: mine } };
  const sim = new Sim(lv);
  const none = (end: Try['end']): Try => ({ seed, end, kind: '-', away, hit: false, thrown: NaN, reached: NaN, near: NaN, rolled: NaN, signLead: NaN, signFor: 0, by: 'none', hidden: 0 });
  if (staged) {
    const fx = x + (staged === 'east' ? away : -away);
    let put: Vec3 | null = null;
    for (const dz of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
      const g = sim.physics.groundHeight(fx, DECK.z + dz).y;
      if (Math.abs(g - DECK.top) < 2.5 && sim.physics.isFree(box3(fx - 0.35, g + 0.1, DECK.z + dz - 0.35, fx + 0.35, g + 1.8, DECK.z + dz + 0.35))) { put = { x: fx, y: g, z: DECK.z + dz }; break; }
    }
    if (!put) return none('no place for him');
    mine[0]!.pos = put;
    mine[0]!.yaw = staged === 'east' ? WEST : -WEST;
  }
  lv.spawns.player = { x: x + jx, y: DECK.top + 0.02, z: DECK.z + jz };
  lv.spawns.playerYaw = WEST;
  const player = components.createPlayer(sim, lv) as B;
  components.spawnEnemies(sim, lv);
  player.health.max = player.health.hp = HP;
  const foes = (sim.actors as Actor[]).filter((a) => a !== player), red = foes.find((a) => a.id === RED) as B;
  if (!red || foes.length !== 1) throw new Error(`red ${RED} must be alone: ${foes.map((f) => f.id).join(', ')}`);
  if (staged) {
    if (typeof red.mayClose !== 'boolean') throw new Error('ninja.ts has no `mayClose` any more: the staging does nothing');
    Object.defineProperty(red, 'mayClose', { get: () => false, set: () => {} });
  }
  const eye = new GameEye(sim.physics, player, WEST), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const him = way === 'never' ? null : stretchPlayerV2('ordinary', { eye, seed, physics: sim.physics, view: viewOf(foes) });
  const tells = new OffscreenTells();
  tells.readButtons = () => 0;
  tells.attach(sim.events);
  const camera = new T.PerspectiveCamera(60, W / H, 0.1, 400);
  let events: BenchEvent[] = [];
  // (filled in by the events: declared by a cast, or the type check would take them for null for good)
  let warn = null as { at: number; kind: string; away: number } | null, thrownAt = null as number | null, shot = null as number | null, hitAt = null as number | null, rolledAt = null as number | null;
  let near = Infinity, nearAt = NaN, first = null as number | null, seen = 0, pic = 0, edge = 0, hidden = 0;
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === RED && e.duration > 0 && !warn) warn = { at: sim.time, kind: e.kind, away: Math.hypot(red.pos.x - player.pos.x, red.pos.z - player.pos.z) }; });
  sim.events.on('throw', (e) => { if (e.ownerId === RED && warn && shot === null) (thrownAt = sim.time), (shot = e.projectileId); });
  sim.events.on('dodge', (e: B) => { if (e.id === player.id && warn && rolledAt === null) rolledAt = sim.time; });
  sim.events.on('hit', (e: B) => { if (e.targetId === player.id && e.damage > 0 && warn && hitAt === null) hitAt = sim.time; });
  const step = (i: InputState | null) => {
    events = [];
    sim.step(eye.see(i), FIXED_DT);
    const c = eye.cam, chest = { x: red.pos.x, y: red.pos.y + 1, z: red.pos.z };
    camera.position.set(c.position.x, c.position.y, c.position.z);
    camera.lookAt(c.target.x, c.target.y, c.target.z);
    camera.updateMatrixWorld(true);
    const pv = player.view() as CharacterView;
    tells.update(FIXED_DT, [pv, red.view() as CharacterView]);
    tells.layout(W, H, camera, pv, FIXED_DT);
    if (warn && hitAt === null && !(thrownAt !== null && nearAt < sim.time - 0.1)) {
      const framed = red.view().telegraph && inPicture(eye.view(), chest), free = framed && sim.physics.lineOfSight(c.position, chest);
      const mark = tells.marks.slice(0, tells.shown).some((m) => m.alpha >= 0.5);
      if (framed && !free) hidden++;
      if (free) pic++;
      if (mark) edge++;
      if (free || mark) (seen++), (first ??= sim.time);
    }
    if (shot !== null) {
      const q = (sim.projectiles as B[]).find((o) => o.id === shot);
      const v = q?.view();
      if (v && !v.stuck) {
        const d = Math.hypot(v.pos.x - player.pos.x, v.pos.y - player.pos.y - 1, v.pos.z - player.pos.z);
        if (d < near) (near = d), (nearAt = sim.time);
      }
    }
  };
  for (let k = 0; k < 15; k++) step(null);
  red.notice(sim.context(scriptedInput([], [], [], WEST), FIXED_DT), { ...player.pos }, 'group');
  const done = (end: Try['end']): Try => {
    const w = warn;
    if (!w) return none(end);
    const got = hitAt ?? nearAt, since = (t: number | null) => (t === null ? NaN : t - w.at);
    return { seed, end, kind: w.kind, away: w.away, hit: hitAt !== null, thrown: since(thrownAt), reached: got - w.at, near, rolled: since(rolledAt), signLead: first === null ? NaN : got - first, signFor: seen * FIXED_DT, by: pic && edge ? 'both' : pic ? 'picture' : edge ? 'edge' : 'none', hidden };
  };
  while (sim.time < LIMIT) {
    const a = him?.decide(senseFor(sim, player, foes, events));
    queue.push(a?.pressed.dodge ? scriptedInput([way === 'west' ? 'forward' : 'back'], ['dodge'], [], WEST) : null);
    step(queue.length > lag ? queue.shift()! : null);
    const w = warn;
    if (!w) continue;
    if (w.kind === 'throw') {
      if (thrownAt === null) { if (sim.time > w.at + 0.7) return done('called off'); continue; }
      const gone = hitAt !== null ? sim.time > hitAt + 0.1 : sim.time > thrownAt + 1.5 || (sim.time > thrownAt + 0.3 && sim.time > nearAt + 0.25);
      if (!gone) continue;
    } else if (sim.time < w.at + 1.4 && hitAt === null) continue;
    if (him && !him.warnings.some((q) => q.askedAt !== null)) return done('missed by chance');
    return done(him && rolledAt === null ? 'no roll began' : 'judged');
  }
  return done('no warning');
}

const share = (n: number, of: number) => `${n} of ${of}`;
const sorted = (a: number[]) => a.filter(Number.isFinite).sort((p, q) => p - q);
const med = (a: number[]) => { const s = sorted(a); return s.length ? s[(s.length - 1) >> 1]!.toFixed(2) : '-'; };
const least = (a: number[]) => { const s = sorted(a); return s.length ? s[0]!.toFixed(2) : '-'; };
const say = (m: string) => console.log(`[star] ${m}`);

it.runIf((env.PATHS ?? '').includes('deckstar') || env.ROWS === '1')('his shuriken on the footbridge\'s deck, staged', () => {
  const L = buildJourney(1), mid = (DECK.x0 + DECK.x1) / 2;
  say(`base 38d38e02 (main e3fa52fe), without the tree | STAGED: 2112 alone, alert, 9 to 16 m off on the bridge's line, kept from closing in | ${VERSION}, the ordinary player's moment, on the middle of the deck, looking west | ${TRIES} throws a cell | BARS: rolling, not hit in at least 18 of 20; the sign begins at least ${SIGN} s before it reaches him in 20 of 20; never rolling, he is hit`);
  for (const side of ['east', 'west'] as const) for (const way of ['west', 'east', 'never'] as const) {
    const all: Try[] = [];
    for (let seed = 1; seed <= SEEDS && all.filter((t) => t.end === 'judged' && t.kind === 'throw').length < TRIES; seed++) {
      const t = one(L, side, mid, way, seed);
      all.push(t);
      if (t.end !== 'missed by chance') console.log(`[star try] ${JSON.stringify({ side, way, ...t })}`);
    }
    const q = all.filter((t) => t.end === 'judged' && t.kind === 'throw'), hit = q.filter((t) => t.hit).length, sign = q.filter((t) => t.signLead >= SIGN).length, n = (e: Try['end']) => all.filter((t) => t.end === e).length;
    say(`thrown from the ${side} (${side === 'east' ? 'behind him' : 'in front of him'}), ${way === 'never' ? 'NEVER ROLLS (control)' : `rolls ${way} along the deck`}: HIT ${share(hit, q.length)}, sign in time ${share(sign, q.length)}${q.length < TRIES ? ` | ONLY ${q.length} THROWS` : ''} | tries ${all.length}: missed by chance ${n('missed by chance')}, no roll began ${n('no roll began')}, called off ${n('called off')}, no warning ${n('no warning')}, no place for him ${n('no place for him')}, a blow instead ${all.filter((t) => t.end === 'judged' && t.kind !== 'throw').length}`);
    say(`    from ${least(q.map((t) => t.away))} m up (median ${med(q.map((t) => t.away))}) | after the warning: thrown ${med(q.map((t) => t.thrown))} s, reached him ${med(q.map((t) => t.reached))} s${way === 'never' ? '' : `, the roll ${med(q.map((t) => t.rolled))} s`} | the sign began ${least(q.map((t) => t.signLead))} s before it reached him at the least (median ${med(q.map((t) => t.signLead))}), could be seen for ${least(q.map((t) => t.signFor))} s at the least (median ${med(q.map((t) => t.signFor))}) | by: ${['picture', 'edge', 'both', 'none'].map((b) => `${b} ${q.filter((t) => t.by === b).length}`).join(', ')} | in the picture but hidden in ${q.filter((t) => t.hidden > 0).length}`);
  }
  for (const [name, x] of [['the eastern end', 89.4], ['the middle', 82.3], ['the western end', 75.2]] as const) {
    const all: Try[] = [];
    for (let seed = 1; seed <= SEEDS && all.filter((t) => t.end === 'judged' && t.kind === 'slash').length < TRIES; seed++) all.push(one(L, null, x, 'never', seed));
    const q = all.filter((t) => t.end === 'judged' && t.kind === 'slash');
    say(`HIS BLOW, control, not staged, ${name}: a player who stands there and never rolls is HIT ${share(q.filter((t) => t.hit).length, q.length)} | tries ${all.length}, a throw instead ${all.filter((t) => t.kind === 'throw').length}`);
  }
  expect(true).toBe(true);
}, 5_400_000);
