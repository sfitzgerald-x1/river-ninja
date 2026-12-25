// NO GARRISON FAR AWAY STAYS AWAKE FOR GOOD: the whole level with all its figures, the player standing at its start, activation on as in the game.
// After 20 s of settling, for 10 s: whoever is more than 80 m from him and still updated on more than half of the steps must have a reason in `MAY`,
// or all who keep him awake must. Anybody else is named, with the first question of his class's own canSleep that is answered no.
// A new place: one more line of `garrison(…)` at the end.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { Battles } from '../enemies/battle';
import { battleOf } from './battle';
import { isBossActor } from './enemy';
import { bodyNearby, memberAtRest } from './rest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const FAR = 80, SETTLE = Math.round(20 / FIXED_DT), WATCH = Math.round(10 / FIXED_DT);
const isBoss = (a: B): boolean => isBossActor(a) || a.kind === 'shogun';
const nameOf = (a: B): string => `${a.id} ${a.constructor.name.replace('Actor', '')}`;

/** WHO MAY BE AWAKE, and why. By what he is, never by his number. */
const MAY: readonly (readonly [why: string, is: (a: B, spawn: EnemySpawn | undefined, actors: readonly B[]) => boolean])[] = [
  ['no canSleep', (a) => typeof a.canSleep !== 'function'], // (the bosses, the wraith: wisp/wraith.ts)
  ["a living boss's guard", (a, _s, actors) => actors.some((b) => b !== a && b.groupId === a.groupId && b.alive() && isBoss(b))], // (Squad.atRest, heavyGroupAtRest, readGroup)
  ['patrol', (_a, s) => (s?.patrol?.length ?? 0) > 1], // (every class: a route is two points or more)
  ['neverSleeps', (a) => a.neverSleeps === true], // (blade, bandit, berserker, ronin: a post in a boss's court, an ambush with a long reach)
];

/** The first question on the way through canSleep that is answered no, in the classes' common order: himself (atRest), a body beside him, each of his mates, their squad.
 *  `by`: the others who keep him awake. Null: none of these (he is only thinned, or his class has a question of its own). */
function refusal(a: B, ctx: SimContext): { text: string; by: B[] } | null {
  if (typeof a.canSleep !== 'function') return { text: 'no canSleep', by: [] };
  if (a.placed === false || a.squad === null) return { text: 'not placed, or in no squad', by: [] };
  if (a.neverSleeps) return { text: 'neverSleeps', by: [] };
  if (a.atRest && !a.atRest() && !a.onlyWatches?.()) {
    const doing = [a.action, a.act, a.shot, a.seq].filter((x) => x && x !== 'none'), turn = typeof a.wantYaw === 'number' ? Math.abs(a.yaw - a.wantYaw) : 0;
    const lone = typeof a.lonePost === 'function' && !a.ambush && a.squad && !a.lonePost();
    return { text: `atRest (${a.awareness?.()}, meter ${a.meter ?? '-'}, speed ${Math.hypot(a.vel.x, a.vel.y, a.vel.z).toFixed(2)}${doing.length ? `, ${doing.join(' ')}` : ''}${turn > 1e-9 ? `, ${turn.toFixed(3)} rad to turn` : ''}${lone ? ', a white with no ambush who is no lonePost' : ''})`, by: [] };
  }
  if (typeof a.lonePost === 'function' && !a.ambush && battleOf(ctx.level, a.groupId)) return { text: "a white of a battle (phantom.ts, sleepNow)", by: [] };
  if (bodyNearby(ctx, a)) {
    const by = ctx.actors.filter((b) => b !== a && bodyNearby({ ...ctx, actors: [a, b] }, a));
    return { text: `bodyNearby: ${by.map(nameOf).join(', ')}`, by };
  }
  const mates = ctx.actors.filter((b: B) => b !== a && b.groupId === a.groupId && b.alive() && (isBoss(b) || !memberAtRest(b)));
  if (mates.length) return { text: `memberAtRest: mate ${mates.map(nameOf).join(', ')}`, by: mates };
  // (without a time: with one, its answer would be kept for this step)
  if (a.squad?.atRest && !a.squad.atRest()) return { text: 'squad.atRest: somebody stirred, a turn held or an ambush sprung', by: [] };
  return null;
}

interface Found { id: number; group: number; name: string; why: string; may: string | null }
function survey(level: Level, tamper?: (actors: readonly B[]) => void) {
  const L: Level = { ...level, spawns: { ...level.spawns } }, sim = new Sim(L, { activation: true }), player = components.createPlayer(sim, L) as unknown as Actor & B, runner = new Battles(L);
  components.spawnEnemies(sim, L);
  const all = sim.actors.filter((a) => a !== player) as B[], spawnOf = new Map(level.spawns.enemies.map((e) => [e.id, e])), start = { ...level.spawns.player };
  const mayBe = (a: B): string | null => MAY.find(([, is]) => is(a, spawnOf.get(a.id), sim.actors))?.[0] ?? null;
  const steps = new Map<number, number>(), awake = new Map<number, number>(), why = new Map<number, NonNullable<ReturnType<typeof refusal>>>();
  let on = false, updates = 0;
  tamper?.(all);
  for (const a of all) {
    const up = a.update.bind(a);
    a.update = (ctx: SimContext) => {
      if (on) {
        updates++;
        if (distXZ(a.pos, player.pos) > FAR) {
          awake.set(a.id, (awake.get(a.id) ?? 0) + 1);
          // (asked here, in his own place in the step, as core has just asked him)
          const no = why.has(a.id) ? null : refusal(a, ctx);
          if (no) why.set(a.id, no);
        }
      }
      up(ctx);
    };
  }
  for (let k = 0; k < SETTLE + WATCH; k++) {
    on = k >= SETTLE;
    Object.assign(player.pos, start);
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    if (on) for (const a of all) if (distXZ(a.pos, player.pos) > FAR) steps.set(a.id, (steps.get(a.id) ?? 0) + 1);
    sim.step(emptyInput(), FIXED_DT);
    runner.step(sim.context(emptyInput(), FIXED_DT));
  }
  const found: Found[] = [];
  for (const a of all) {
    if ((awake.get(a.id) ?? 0) <= (steps.get(a.id) ?? 0) / 2) continue;
    const no = why.get(a.id), own = mayBe(a);
    // (whoever is kept awake ONLY by others who may be awake themselves has their reason: no mate of a patrol sleeps)
    const theirs = no?.by.length && no.by.every((b) => mayBe(b)) ? `beside ${no.by.map((b) => `${b.id}, ${mayBe(b)}`).join('; ')}` : null;
    found.push({ id: a.id, group: a.groupId, name: nameOf(a), why: no?.text ?? 'canSleep itself: none of the shared questions says no', may: own ?? theirs });
  }
  return { found, far: steps.size, asleep: steps.size - found.length, figures: all.length, farIn: (group: number) => all.filter((a) => a.groupId === group && steps.has(a.id)).length, updates: updates / WATCH };
}

/** A line for every group, its members and why. */
function report(found: readonly Found[]): string {
  const groups = [...new Set(found.map((f) => f.group))].sort((a, b) => a - b);
  return groups.map((g) => `group ${g}: ${found.filter((f) => f.group === g).map((f) => `${f.name} [${f.may ? `may: ${f.may}` : f.why}]`).join('; ')}`).join('\n');
}

function garrison(name: string, build: () => Level, o: { asleep?: readonly number[]; least?: number } = {}): void {
  describe(`the garrisons of ${name}, the player at its start`, () => {
    let level: Level | undefined;
    const built = (): Level => (level ??= build());

    it('nobody more than 80 m away is kept awake but those who may be', { timeout: 120_000 }, () => {
      const s = survey(built()), wrong = s.found.filter((f) => !f.may);
      console.log(`[garrison] ${name}: ${s.figures} figures, ${s.far} farther than ${FAR} m, ${s.asleep} of them asleep, ${s.found.length} awake (${wrong.length} without a reason); ${s.updates.toFixed(1)} updates a step remain\n${report(s.found)}`);
      expect.soft(wrong.length, `awake for good, and nothing says they may be:\n${report(wrong)}`).toBe(0);
      for (const g of o.asleep ?? []) {
        expect.soft(s.farIn(g), `group ${g} is there, and far off`).toBeGreaterThan(0);
        const up = s.found.filter((f) => f.group === g);
        expect.soft(up.length, `group ${g} sleeps, but:\n${up.map((f) => `${f.name}: ${f.why}`).join('\n')}`).toBe(0);
      }
      expect.soft(s.asleep, 'figures asleep').toBeGreaterThanOrEqual(o.least ?? 1);
    });

    const probe = o.asleep?.[0];
    if (probe !== undefined)
      it(`the search finds one: a figure of group ${probe} whose canSleep always says no`, { timeout: 120_000 }, () => {
        const L = built(), enemies = L.spawns.enemies.filter((e) => e.groupId === probe), id = enemies[0].id;
        const s = survey({ ...L, spawns: { ...L.spawns, enemies } }, (all) => { all.find((a) => a.id === id).canSleep = () => false; });
        expect(s.found.map((f) => [f.id, f.group, f.may])).toEqual([[id, probe, null]]);
        expect(report(s.found)).toMatch(new RegExp(`^group ${probe}: ${id} .*canSleep itself`));
      });
  });
}

garrison('the journey', () => buildJourney(1) as Level, { asleep: [245], least: 100 });
