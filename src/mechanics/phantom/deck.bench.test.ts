// THE RED FOOTBRIDGE'S DECK (test-only; asked for by the Autumn coder for the Mechanics Lead, 2026-12-23): between the two rails, does a roll ALONG the
// deck on red 2112's warning dodge his blow or his shuriken in at least 9 of 10? The player stands on the deck looking west (the way out); the moment is
// the frozen ordinary player's (stretch players v3), the direction the row's: `west` (away from 2112), `east` (past him), `own` (his own way: at a blow
// toward the enemy, at a shuriken sideways, here into a rail; printed, not judged). A warning the dice make him miss is no try. 
// Beside it, not judged: RUNNING, as on the coder's lines: he comes out of the wood, sprints west over the deck with 2112 after him; only a warning
// that reaches him ON the deck counts. DECK=1 switches it on.
import { expect, it } from 'vitest';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { rightFromYaw, Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf, type EyeView } from '../combat/fighter';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV2, unknown, VERSION, type WarningLog } from './stretchPlayersV2.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const RED = 2112, TRIES = Number(env.DECK_N ?? 20), SEEDS = Number(env.DECK_SEEDS ?? 120), LIMIT = 30, HP = 99;
const DECK = { x0: 74.2, x1: 90.4, z: 416.5, half: 1.4, top: 51.01 };
const PLACES = [['the eastern end', 89.4], ['the middle', 82.3], ['the western end', 75.2], ['RUNNING west', null]] as const;
/** the way out of the wood, over the bridge along its middle and on (OUT in farBank.lines.test.ts) */
const OUT = [[104, 410], [91.4, 416.5], [72.7, 416.5], [66, 418]] as const;
const WAYS = ['west', 'east', 'own'] as const;
type Way = (typeof WAYS)[number];
const WEST = -Math.PI / 2; // (yaw 0 faces +z)

/** copied from the stretch bench: is the chest of one whose feet are at `p` outside the picture? */
function offScreen(v: EyeView, p: Vec3): boolean {
  const f = v.forward, r = rightFromYaw(v.yaw), u = { x: -r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y };
  const x = p.x - v.pos.x, y = p.y + 1 - v.pos.y, z = p.z - v.pos.z;
  const depth = x * f.x + y * f.y + z * f.z, tan = Math.tan((v.fov * Math.PI) / 360);
  return depth <= 0 || Math.abs(x * r.x + z * r.z) > depth * tan * v.aspect || Math.abs(x * u.x + y * u.y + z * u.z) > depth * tan;
}

interface Try { seed: number; end: 'rolled' | 'missed by chance' | 'no warning' | 'no roll began'; kind: string; hit: boolean; hitKind: string; inPicture: boolean; from: number; rollAfter: number; blowAfter: number; moved: number; onDeck: boolean; x: number }

function one(L: Level, place: number | null, way: Way, seed: number): Try {
  const rng = new Rng(seed * 6151 + 29);
  const lv: Level = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((e) => e.id === RED).map((e) => ({ ...e, pos: { ...e.pos, x: e.pos.x + rng.range(-1, 1), z: e.pos.z + rng.range(-1, 1) } })) } };
  const sim = new Sim(lv);
  const x0 = (place ?? OUT[0][0]) + rng.range(-0.3, 0.3), z0 = (place === null ? OUT[0][1] : DECK.z) + rng.range(-0.4, 0.4);
  lv.spawns.player = { x: x0, y: place === null ? sim.physics.groundHeight(x0, z0).y : DECK.top + 0.02, z: z0 };
  lv.spawns.playerYaw = place === null ? Math.atan2(OUT[1][0] - x0, OUT[1][1] - z0) : WEST;
  const player = components.createPlayer(sim, lv) as B;
  components.spawnEnemies(sim, lv);
  player.health.max = player.health.hp = HP;
  const foes = (sim.actors as Actor[]).filter((a) => a !== player), red = foes.find((a) => a.id === RED) as B;
  if (!red) throw new Error(`red ${RED} is not on this level`);
  const eye = new GameEye(sim.physics, player, lv.spawns.playerYaw!), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const him = stretchPlayerV2('ordinary', { eye, seed, physics: sim.physics, view: viewOf(foes) });
  let events: BenchEvent[] = [], rolledAt: number | null = null, from: Vec3 | null = null, hit: { at: number; kind: string } | null = null;
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  /** his warnings, and where the player was */
  const told: { at: number; inPicture: boolean; away: number; x: number; deck: boolean }[] = [];
  const onDeckNow = () => player.pos.x > DECK.x0 && player.pos.x < DECK.x1 && Math.abs(player.pos.z - DECK.z) < DECK.half + 0.3 && player.pos.y > DECK.top - 0.5;
  sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === RED && e.duration > 0) told.push({ at: sim.time, inPicture: !offScreen(eye.view(), red.pos), away: Math.hypot(red.pos.x - player.pos.x, red.pos.z - player.pos.z), x: player.pos.x, deck: onDeckNow() }); });
  const tellOf = (w: WarningLog) => told.find((t) => Math.abs(t.at - w.shownAt) < 0.05);
  /** the first warning on the deck that he answers, or that the dice made him miss */
  const counts = () => him.warnings.find((w) => tellOf(w)?.deck && (w.askedAt !== null || w.fate === 'missed by the dice'));
  sim.events.on('dodge', (e: B) => { if (e.id === player.id && rolledAt === null && asked()) (rolledAt = sim.time), (from = { ...player.pos }); });
  sim.events.on('hit', (e: B) => { if (e.targetId === player.id && (e.damage ?? 0) > 0 && !hit && told.some((t) => t.deck)) hit = { at: sim.time, kind: e.kind }; });
  const asked = (): WarningLog | undefined => { const w = counts(); return w && w.askedAt !== null ? w : undefined; };
  const step = (i: InputState | null) => { events = []; sim.step(eye.see(i), FIXED_DT); };
  for (let k = 0; k < 15; k++) step(null);
  red.notice(sim.context(scriptedInput([], [], [], WEST), FIXED_DT), { ...player.pos }, 'group');
  const done = (end: Try['end']): Try => {
    const w = asked(), t = w ? tellOf(w) : undefined, h = hit as { at: number; kind: string } | null, f = from as Vec3 | null;
    return { seed, end, kind: w?.kind ?? '-', hit: !!h, hitKind: h?.kind ?? '-', inPicture: t?.inPicture ?? false, from: t?.away ?? NaN, rollAfter: rolledAt !== null && t ? rolledAt - t.at : NaN, blowAfter: h && rolledAt !== null ? h.at - rolledAt : NaN,
      moved: f ? Math.abs(player.pos.x - f.x) : NaN, onDeck: player.pos.y > DECK.top - 0.5 && Math.abs(player.pos.z - DECK.z) < DECK.half + 0.3, x: t?.x ?? NaN };
  };
  let leg = 1;
  /** RUNNING: on along the way out, at a sprint; standing: no keys */
  const walk = (): InputState | null => {
    if (place !== null || leg >= OUT.length) return null;
    if (Math.hypot(OUT[leg]![0] - player.pos.x, OUT[leg]![1] - player.pos.z) < 1.5 && ++leg >= OUT.length) return null;
    return scriptedInput(['forward', 'sprint'], [], [], Math.atan2(OUT[leg]![0] - player.pos.x, OUT[leg]![1] - player.pos.z));
  };
  while (sim.time < LIMIT) {
    const a = him.decide(senseFor(sim, player, foes, events));
    const roll = !!a?.pressed.dodge;
    queue.push(!roll ? walk() : way === 'own' || !onDeckNow() ? a : scriptedInput([way === 'west' ? 'forward' : 'back'], ['dodge'], [], WEST));
    step(queue.length > lag ? queue.shift()! : null);
    const w = asked();
    if (!w && (counts() || hit)) return done('missed by chance'); // (or struck by a blow he had not noticed)
    if (!w && place === null && leg >= OUT.length) return done('no warning'); // (over the bridge without one)
    if (w && sim.time > w.landsAt + 0.6) return done(rolledAt === null ? 'no roll began' : 'rolled');
  }
  return done(asked() ? 'no roll began' : 'no warning');
}

const share = (n: number, of: number) => `${n} of ${of}${of ? ` (${Math.round((100 * n) / of)} %)` : ''}`;
const med = (a: number[]) => { const s = a.filter(Number.isFinite).sort((p, q) => p - q); return s.length ? s[(s.length - 1) >> 1].toFixed(2) : '-'; };
const say = (m: string) => console.log(`[deck] ${m}`);

it.runIf(env.DECK === '1')('a roll along the footbridge\'s deck, measured', () => {
  const L = buildJourney(1);
  say(`base ${env.DECK_BASE ?? '?'} | ${VERSION}, his moment; stands looking west | red ${RED} alone, alert, from his post (1 m of jitter) | up to ${TRIES} rolls a cell from ${SEEDS} seeds | BAR: along the deck at least 9 of 10`);
  for (const [name, x] of PLACES) for (const way of WAYS) {
    const all: Try[] = [];
    for (let seed = 1; seed <= SEEDS && all.filter((t) => t.end === 'rolled').length < TRIES; seed++) {
      const t = one(L, x, way, seed);
      all.push(t);
      if (t.end !== 'missed by chance') console.log(`[deck try] ${JSON.stringify({ place: name, way, ...t })}`);
    }
    const r = all.filter((t) => t.end === 'rolled'), ok = r.filter((t) => !t.hit).length, count = (e: Try['end']) => all.filter((t) => t.end === e).length;
    say(`${name}${x === null ? '' : ` (x ${x})`}, roll ${way}: dodged ${share(ok, r.length)}${way === 'own' || x === null ? ' (not judged)' : r.length < TRIES ? ` | ONLY ${r.length} ROLLS` : ok >= 0.9 * r.length ? ' | BAR MET' : ' | BAR NOT MET'} | tries ${all.length}: missed by chance ${count('missed by chance')}, no roll began ${count('no roll began')}, no warning ${count('no warning')}`);
    for (const kind of [...new Set(r.map((t) => t.kind))].sort()) {
      const q = r.filter((t) => t.kind === kind), h = q.filter((t) => t.hit);
      say(`    his ${kind}: dodged ${share(q.length - h.length, q.length)} | he was ${med(q.map((t) => t.from))} m away as he warned, in the picture ${share(q.filter((t) => t.inPicture).length, q.length)} | the roll began ${med(q.map((t) => t.rollAfter))} s after the warning, carried ${med(q.map((t) => t.moved))} m along${x === null ? `, he was at x ${med(q.map((t) => t.x))} as the warning came` : ''} | still on the deck ${share(q.filter((t) => t.onDeck).length, q.length)}${h.length ? ` | HIT ${med(h.map((t) => t.blowAfter))} s after the roll began, by ${[...new Set(h.map((t) => t.hitKind))].join(', ')}` : ''}`);
    }
  }
  say(`warnings not in his table: ${[...unknown].join(', ') || 'none'}`);
  expect(true).toBe(true);
}, 5_400_000);
