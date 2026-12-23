// THE RECORDED FIGHTS, REPLAYED for the 40 m bows (the lead: name every fight that changes, and why). Every archer encounter of the journey
// (seeds 1-3) and the King's fort fight (decent and skilled, seeds 1-3), each played three times on the same code: `old` (reach 30, alerted
// sight 34, no turn), `reach` (40 / 44, no turn), `both`. A row names the first step on which a run leaves the one before it, and what the archers
// were doing then. Report, long form (JOURNEY_LONG=1); the bench is the archers' identity bench (the combat bench's decent bot, 6 pips, 75 s).
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor, HitInfo, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { longForm } from '../../world/journey/mode';
import { alongYaw } from '../bandit/botkit';
import { fight } from '../bandit/bots';
import { decentBot, hintFor, type BenchEvent, type BotSense } from '../combat/bench';
import { chestOf } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { ArcherActor } from './archer';

type Variant = 'old' | 'reach' | 'both';
const VARIANTS: Variant[] = ['old', 'reach', 'both'];
const T = ARCHER as unknown as { maxRange: number; visionRangeAlert: number };
const SHIPPED = { maxRange: T.maxRange, visionRangeAlert: T.visionRangeAlert };
const hitAsShipped = ArcherActor.prototype.receiveHit;
/** The numbers, and the turn (without it, a hit arrives as if it named no place it was thrown from). */
function use(v: Variant): void {
  Object.assign(T, v === 'old' ? { maxRange: 30, visionRangeAlert: 34 } : SHIPPED);
  ArcherActor.prototype.receiveHit =
    v === 'both'
      ? hitAsShipped
      : function (this: ArcherActor, hit: HitInfo, ctx: SimContext) {
          const { thrownFrom: _dropped, ...rest } = hit as HitInfo & { thrownFrom?: unknown };
          return hitAsShipped.call(this, rest as HitInfo, ctx);
        };
}
afterEach(() => {
  Object.assign(T, SHIPPED);
  ArcherActor.prototype.receiveHit = hitAsShipped;
});

const DEAD = new Set(['dead', 'assassinated', 'finished']);
const mix = (h: number, n: number): number => Math.imul(h ^ (Math.round(n * 1e4) | 0), 16777619) >>> 0;
interface Run {
  /** One hash per step: every actor's place and life. */
  steps: number[];
  /** What the archers were doing on each step (only what a row prints). */
  note: string[];
  hits: number;
  arrowHits: number;
  /** Draws begun, and those begun from farther than 30 m. */
  draws: number;
  far: number;
  /** Draws the rule of another group's ground refused (0 with the old reach: she never shot beyond 30 m). */
  refused: number;
  died: boolean;
}
const empty = (): Run => ({ steps: [], note: [], hits: 0, arrowHits: 0, draws: 0, far: 0, refused: 0, died: false });
type Shot = { shot: string; seen: boolean };
function record(run: Run, actors: readonly Actor[], player: Actor): void {
  run.refused = actors.reduce((n, a) => n + (a instanceof ArcherActor ? a.otherGroundRefused : 0), 0);
  let h = 2166136261;
  for (const a of actors) {
    h = mix(h, a.id);
    h = mix(h, a.pos.x);
    h = mix(h, a.pos.y);
    h = mix(h, a.pos.z);
    h = mix(h, a.alive() ? 1 : 0);
  }
  run.steps.push(h);
  const c = chestOf(player);
  run.note.push(
    actors
      .filter((a): a is ArcherActor => a instanceof ArcherActor && a.alive())
      .map((a) => ({ a, d: Math.hypot(a.pos.x - c.x, a.pos.y + 1.35 - c.y, a.pos.z - c.z) }))
      .filter((x) => x.d < 60)
      .map(({ a, d }) => `#${a.id} ${d.toFixed(1)} m ${a.awareness()}${(a as unknown as Shot).seen ? ' sees him' : ''}${(a as unknown as Shot).shot !== 'none' ? ` ${(a as unknown as Shot).shot}` : ''}`)
      .join(', '),
  );
}
/** Count his hits and the archers' draws from the bus. */
function listen(run: Run, sim: { events: Sim['events']; actors: readonly Actor[] }, player: Actor): void {
  sim.events.on('hit', (e) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    run.hits++;
    if (e.kind === 'enemyArrow') run.arrowHits++;
  });
  sim.events.on('enemyTelegraph', (e) => {
    if (e.kind !== 'shoot') return;
    const a = sim.actors.find((q) => q.id === e.enemyId);
    if (!(a instanceof ArcherActor)) return;
    run.draws++;
    const c = chestOf(player);
    if (Math.hypot(a.pos.x - c.x, a.pos.y + 1.35 - c.y, a.pos.z - c.z) > 30) run.far++;
  });
}
const changed: string[] = [];
function compare(name: string, runs: Record<Variant, Run>): void {
  expect(runs.old.refused, `${name}: with the old reach the rule has nothing to refuse`).toBe(0);
  const says = (r: Run) => `${r.steps.length} steps, hits on him ${r.hits} (arrows ${r.arrowHits}), draws ${r.draws} (${r.far} from beyond 30 m, ${r.refused} refused on another group's ground)${r.died ? ', he died' : ''}`;
  for (const [was, is] of [['old', 'reach'], ['reach', 'both']] as [Variant, Variant][]) {
    const a = runs[was], b = runs[is];
    const n = Math.max(a.steps.length, b.steps.length);
    let k = 0;
    while (k < n && a.steps[k] === b.steps[k]) k++;
    if (k === n) {
      console.log(`[replay] ${name} ${was} -> ${is}: identical, ${says(a)}`);
      continue;
    }
    changed.push(`${name} (${is})`);
    // (what an archer did just before: a body shows a decision only some steps after it is taken)
    let j = k;
    while (j > 0 && a.note[j - 1] !== b.note[j - 1]) j--;
    console.log(`[replay] ${name} ${was} -> ${is}: CHANGED at ${(k * FIXED_DT).toFixed(2)} s | archers first differ at ${(j * FIXED_DT).toFixed(2)} s, ${was}: ${a.note[j] ?? 'over'} | ${is}: ${b.note[j] ?? 'over'} | ${was}: ${says(a)} | ${is}: ${says(b)}`);
  }
}

function encounter(seed: number, g: number): Run {
  const run = empty();
  const L = buildJourney(seed);
  const sim = new Sim(L);
  const gates = new GateController(sim, { swing: true });
  const step = (i: ReturnType<typeof emptyInput>) => {
    sim.step(i, FIXED_DT);
    gates.step();
  };
  const player = components.createPlayer(sim, L) as unknown as Actor & {
    respawn(p: unknown, c: unknown): void;
    health: { hp: number; max: number };
    view(): never;
    hud(): { hp: number; shuriken: never; abilities?: never[]; prompt?: never };
  };
  components.spawnEnemies(sim, L);
  const all = sim.actors.filter((a) => a !== (player as Actor)) as (Actor & { groupId?: number; view(): { anim: string; awareness?: string } })[];
  const mine = all.filter((a) => a instanceof ArcherActor && a.groupId === g);
  const mean = (k: 'x' | 'y' | 'z') => mine.reduce((s, a) => s + a.pos[k], 0) / mine.length;
  const c = { x: mean('x'), y: mean('y'), z: mean('z') };
  const off = (p: { x: number; z: number }) => Math.hypot(p.x - c.x, p.z - c.z);
  const cp = L.checkpoints.map((k) => k.pos).filter((p) => off(p) > 15).sort((p, q) => off(p) - off(q))[0];
  // (18 m from her toward the nearest checkpoint, as the identity bench has always begun)
  const from = { x: c.x + ((cp.x - c.x) / off(cp)) * 18, z: c.z + ((cp.z - c.z) / off(cp)) * 18 };
  for (let k = 0; k < 10; k++) step(emptyInput());
  player.respawn({ x: from.x, y: sim.physics.groundHeight(from.x, from.z, Math.max(cp.y, c.y) + 4).y, z: from.z }, sim.context(emptyInput(), FIXED_DT));
  player.health.max = player.health.hp = 6;
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));
  listen(run, sim, player);
  const bot = decentBot(hintFor())(new Rng(seed * 101 + g));
  let seen = log.length;
  for (let k = 0; k < 75 / FIXED_DT && player.alive(); k++) {
    const events = log.slice(seen);
    seen = log.length;
    const foes = all.filter((a) => a.alive() && (a.view().awareness ?? 'unaware') !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 45);
    if (!foes.length) step(alongYaw(player, Math.atan2(c.x - player.pos.x, c.z - player.pos.z), null, ['forward', 'sprint']));
    else {
      const hud = player.hud();
      const sense = {
        t: sim.time, me: player.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt ?? null,
        enemies: foes.map((e) => e.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: (sim.projectiles as unknown as { view(): { owner: string; stuck?: boolean } }[]).map((q) => q.view()).filter((v) => v.owner !== player.faction && !v.stuck),
        events,
        dist: (v: { pos: { x: number; z: number } }) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
        chest: (v: { pos: { x: number; y: number; z: number } }) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (target: { x: number; y: number; z: number }, down = [], pressed = [], released = []) => {
          const o = chestOf(player);
          const d = { x: target.x - o.x, y: target.y - o.y, z: target.z - o.z };
          const l = Math.hypot(d.x, d.y, d.z) || 1;
          const u = { x: d.x / l, y: d.y / l, z: d.z / l };
          const i = scriptedInput(down, pressed, released, yawOf(u));
          i.cameraPos = { x: o.x - u.x * 0.5, y: o.y - u.y * 0.5, z: o.z - u.z * 0.5 };
          i.aimDir = u;
          i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
          return i;
        },
      };
      step(bot(sense as unknown as BotSense));
    }
    record(run, sim.actors, player);
  }
  run.died = !player.alive();
  return run;
}
function kingFight(kind: 'decent' | 'skilled', seed: number): Run {
  const run = empty();
  let player: Actor | undefined;
  const r = fight(kind, seed, {
    camp: 'fort',
    onStep: (w) => {
      if (!player) {
        player = w.sim.actors.find((a) => a.faction === 'player')!;
        listen(run, w.sim, player);
      }
      record(run, w.sim.actors, player);
    },
  });
  run.died = r.died;
  return run;
}
const thrice = (play: () => Run): Record<Variant, Run> => {
  const out = {} as Record<Variant, Run>;
  for (const v of VARIANTS) {
    use(v);
    out[v] = play();
  }
  return out;
};

describe.runIf(longForm())('the recorded fights with an archer in them, before and after the 40 m', () => {
  it('the shipped numbers are the ones under test', () => {
    expect(SHIPPED).toEqual({ maxRange: 40, visionRangeAlert: 44 });
  });
  const spawns = longForm() ? buildJourney(1).spawns.enemies : [];
  const groups = [...new Set(spawns.filter((e) => e.class === 'archer').map((e) => e.groupId))];
  for (const g of groups)
    it(`the journey, group ${g}, seeds 1-3`, { timeout: 3_600_000 }, () => {
      const ids = spawns.filter((e) => e.groupId === g && e.class === 'archer').map((e) => e.id).join(', ');
      for (let seed = 1; seed <= 3; seed++) compare(`journey g${g} (${ids}) s${seed}`, thrice(() => encounter(seed, g)));
    });
  for (const kind of ['decent', 'skilled'] as const)
    it(`the King's fort fight, ${kind}, seeds 1-3`, { timeout: 3_600_000 }, () => {
      for (let seed = 1; seed <= 3; seed++) compare(`king ${kind} s${seed}`, thrice(() => kingFight(kind, seed)));
    });
  it('the sum', () => {
    console.log(`[replay] changed: ${changed.length ? changed.join('; ') : 'none'}`);
    expect(groups.length).toBeGreaterThan(0);
  });
});
