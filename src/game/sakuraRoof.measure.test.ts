// THROWING FROM THE WATCHTOWER'S ROOF, a platform now (the user) where no bandit reaches him: the Mechanics Lead's bar (d35334ea). One minute, `RUNS` runs a line, with
// shurikens and with Ink Fire: in at most 2 of 20 does anyone die who could not answer, and no bandit loses more than 24 to throws he could not answer. And what the
// archer under him does: inside 3.5 m she starts no shot, so she must be able to step back to where she can. Real enemies at their posts, roused; built level, seed 1.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
import { describe, expect, it } from 'vitest';
import type { Action, Actor, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { distXZ, Rng, yawOf, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { chestOf } from '../mechanics/shared/targeting';
import { COMBAT } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), SECS = 60, FREE = 24;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0), most = (v: number[]) => v.reduce((a, b) => Math.max(a, b), 0);
type Foe = Actor & { hp(): number; notice(c: unknown, at: Vec3, why: string): void };

describe.runIf(env.MEASURE === '1')("the sakura maze: a minute on the watchtower's roof", () => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  const level: Level = buildJourney(1);
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was;
  const roof = level.solids.find((s) => s.tag === 'camp-watch-roof')!.box, mid = { x: (roof.min.x + roof.max.x) / 2, z: (roof.min.z + roof.max.z) / 2 }, ARCHER = S.camps.hollow.ids[2], BANDITS = S.camps.hollow.ids.slice(0, 2);

  /** He stays on the roof, goes to the edge that shows him the nearest living mark, and throws whenever he has something and a line */
  const minute = (ids: readonly number[], fire: boolean, hand: number, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level), at: Vec3 = { x: mid.x + rng.range(-0.8, 0.8), y: roof.max.y + 0.02, z: mid.z + rng.range(-0.8, 0.8) };
    const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: -Math.PI / 2 } });
    components.setShurikenMax(hand, false);
    if (fire) (p as unknown as { grantAbility(a: string): void }).grantAbility('fire');
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));
    const men = ids.map((id) => sim.actors.find((a) => a.id === id) as Foe), left = men.map((m) => m.hp()), lost = men.map(() => 0), swings = men.map(() => 0), hitHim = men.map(() => 0), tells = [0, 0];
    let [throws, casts, hearts, off, bounced, far] = [0, 0, 0, 0, 0, 0], next = rng.range(0, 0.6);
    sim.events.on('throw', (e) => { if (e.ownerId === p.id) throws++; });
    sim.events.on('deflect', (e) => { if (e.attackerId === p.id) bounced++; });
    sim.events.on('playerDamaged', (e) => { hearts += e.amount; });
    sim.events.on('hit', (e) => { const n = ids.indexOf(e.attackerId); if (e.targetId === p.id && n >= 0) hitHim[n]++; });
    sim.events.on('enemyTelegraph', (e) => { const n = ids.indexOf(e.enemyId); if (n >= 0) swings[n]++; if (e.enemyId === ARCHER) tells[distXZ(men[n].pos, p.pos) < 3.5 ? 0 : 1]++; });
    for (const m of men) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'saw');
    while (sim.time < SECS && p.alive() && men.some((m) => m.alive())) {
      const from = chestOf(p), living = men.filter((m) => m.alive()).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos)), seen = living.find((m) => sim.physics.lineOfSight(from, chestOf(m))), mark = seen ?? living[0], c = chestOf(mark);
      const d = { x: c.x - from.x, y: c.y - from.y, z: c.z - from.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
      const ready = fire ? (p.hud().abilities ?? []).some((a) => a.id === 'fire' && (a.charges ?? 0) >= 1) && sim.time >= next : p.hud().shuriken > 0 && sim.time >= next;
      const go = !!seen && ready, edge = { x: Math.max(roof.min.x + 0.3, Math.min(roof.max.x - 0.3, mark.pos.x)), z: Math.max(roof.min.z + 0.3, Math.min(roof.max.z - 0.3, mark.pos.z)) }, away = Math.hypot(edge.x - p.pos.x, edge.z - p.pos.z);
      // (no line: to the edge nearest to the mark, at a walk, his back never turned on it long)
      const walk = !seen && away > 0.15, i = scriptedInput((walk ? ['forward', 'sneak'] : []) as Action[], go ? [fire ? 'ability2' : 'throw'] : [], [], walk ? Math.atan2(edge.x - p.pos.x, edge.z - p.pos.z) : yawOf(u));
      if (!walk) { i.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y))); }
      if (go) { next = sim.time + COMBAT.throwCooldown + 0.02; if (fire) casts++; }
      sim.step(i, FIXED_DT);
      men.forEach((m, n) => { const hp = Math.max(0, m.hp()); lost[n] += Math.max(0, left[n] - hp); left[n] = hp; });
      const she = men[ids.indexOf(ARCHER)];
      if (she) far = Math.max(far, distXZ(she.pos, p.pos));
      if (p.pos.y < roof.max.y - 0.5) { off++; Object.assign(p.pos, at); Object.assign((p as unknown as { vel: Vec3 }).vel, { x: 0, y: 0, z: 0 }); }
    }
    return { throws, casts, bounced, hearts, off, lost, swings, hitHim, tells, far, dead: men.map((m) => !m.alive()), died: !p.alive(), t: sim.time };
  };

  const CASTS: [string, readonly number[]][] = [['2507 alone', [BANDITS[0]]], ['2508 alone', [BANDITS[1]]], ['the archer alone', [ARCHER]], ['all three', S.camps.hollow.ids]];
  for (const [name, ids] of CASTS) for (const [arm, fire, hand] of [['shurikens, 3 in hand', false, 3], ['shurikens, 5 in hand', false, 5], ['Ink Fire', true, 3]] as const) it(`${name}, ${arm}`, () => {
    const r = Array.from({ length: RUNS }, (_, n) => minute(ids, fire, hand, 401 + n)), bad: string[] = [];
    // (without an answer: he never hurt the player in that run)
    const silent = r.filter((q) => q.dead.some((d, n) => d && !q.hitHim[n])).length, free = most(r.flatMap((q) => ids.map((id, n) => (BANDITS.includes(id) && !q.hitHim[n] ? q.lost[n] : 0))));
    console.log(`ROOF ${name} | ${arm} | somebody died without an answer in ${silent} of ${RUNS} | fell ${ids.map((id, n) => `${id} ${r.filter((q) => q.dead[n]).length}`).join(', ')} | most health lost ${ids.map((id, n) => `${id} ${most(r.map((q) => q.lost[n])).toFixed(0)}`).join(', ')}`
      + ` | thrown ${sum(r.map((q) => q.throws))}, cast ${sum(r.map((q) => q.casts))}, turned ${sum(r.map((q) => q.bounced))} | begun ${ids.map((id, n) => `${id} ${sum(r.map((q) => q.swings[n]))}`).join(', ')}, struck him ${ids.map((id, n) => `${id} ${sum(r.map((q) => q.hitHim[n]))}`).join(', ')}`
      + ` | hearts he lost ${sum(r.map((q) => q.hearts))}, died ${r.filter((q) => q.died).length} | fell off the roof ${sum(r.map((q) => q.off))} times${ids.includes(ARCHER) ? ` | her shots within 3.5 m ${sum(r.map((q) => q.tells[0]))}, from farther ${sum(r.map((q) => q.tells[1]))}, farthest from him ${most(r.map((q) => q.far)).toFixed(1)} m` : ''}`);
    if (!sum(r.map((q) => q.throws + q.casts))) bad.push('he threw nothing, so this shows nothing');
    if (!sum(r.flatMap((q) => q.lost))) bad.push('nothing he threw hurt anyone, so this shows nothing');
    if (silent > (2 * RUNS) / 20) bad.push(`somebody died without an answer in ${silent} of ${RUNS}`);
    if (free > FREE + 1e-6) bad.push(`a bandit lost ${free.toFixed(0)} without an answer`);
    if (ids.includes(ARCHER) && !sum(r.map((q) => q.swings[ids.indexOf(ARCHER)]))) bad.push('the archer never drew on him');
    expect(bad).toEqual([]);
  }, 1_800_000);
});
