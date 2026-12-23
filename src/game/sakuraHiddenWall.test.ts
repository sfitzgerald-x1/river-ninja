// THE HIDDEN PATH'S TREES BY THE KING'S WALL: they stand nearer to it than any others of the maze, and a trunk could be something to push off from. The real player tries every one of them, from the
// ground, from its top, from between it and the wall and with an enemy to bounce off, and does not get over the wall; over a lower one he does.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Rng, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_HIDDEN_ON } from '../world/journey/sakuraHidden';
import { KING_WALL, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number }; grantAbility(a: string): void; view(): { grounded?: boolean } };
type Run = (typeof KING_WALL.runs)[number];
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : [1, 5], EACH = Number(env.EACH ?? 4);
const HOWS = ['jump', 'double jump', 'double jump and dash', 'dash, then double jump', 'wall kicks', 'wall kicks and dash', 'spin', 'Phase', 'Phase and everything'] as const;
const STARTS = ['run up', 'its top', 'between', 'bounce'] as const;
const build = (seed: number): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = SAKURA_HIDDEN_ON.on = true;
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on] = was; }
};
const mid = (s: Solid) => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2] as const;
/** the nearest point of the wall's middle line, and how far it is */
const toWall = (x: number, z: number) => KING_WALL.runs.map((w: Run) => {
  const [a, b, c, d] = w.run, dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)));
  return { top: w.top, x: a + dx * t, z: b + dz * t, m: Math.hypot(x - a - dx * t, z - b - dz * t) };
}).reduce((p, q) => (q.m < p.m ? q : p));
/** on the King's side of it: past its far face */
const over = (x: number, z: number) => z > -118 && z < -58.5 && x < (z < -104 ? 30.9 : z < -84 ? 26.9 : 22.9);

describe.each(SEEDS)('the hidden path’s trees by the King’s wall, seed %i', (seed) => {
  it('from the trunks nearest to it nobody gets over the wall, with everything he has and with an enemy to bounce off; over a lower one he does', () => {
    const level = build(seed), h = (() => { const { physics } = new Sim(level); return (x: number, z: number) => physics.terrainHeight(x, z); })();
    const trunks = level.solids.filter((s) => s.tag === 'trunk' && mid(s)[0] > 24 && mid(s)[1] > -104 && mid(s)[1] < -60 && toWall(...mid(s)).m < 6.5).sort((a, b) => toWall(...mid(a)).m - toWall(...mid(b)).m).slice(0, 8);
    expect(trunks.length).toBeGreaterThan(3);
    const all = (on: Level, each: number) => {
      const out = { tries: 0, over: 0, first: '', spare: Infinity, near: '', steps: 0, bounces: 0 };
      for (const trunk of trunks) for (const start of STARTS) for (const how of HOWS) for (let k = 0; k < each; k++) {
        const n = out.tries++, rng = new Rng(15_001 + n), [tx, tz] = mid(trunk), r = (trunk.box.max.x - trunk.box.min.x) / 2, w = toWall(tx, tz), dir = { x: (w.x - tx) / w.m, z: (w.z - tz) / w.m };
        const back = start === 'between' ? -(r + (w.m - 0.75 - r) / 2) : start === 'its top' ? rng.range(-r, r) * 0.8 : rng.range(2, 6), side = start === 'its top' ? rng.range(-0.3, 0.3) : rng.range(-1.2, 1.2);
        const x = tx - dir.x * back + dir.z * side, z = tz - dir.z * back - dir.x * side, at: Vec3 = { x, y: (start === 'its top' ? trunk.box.max.y : h(x, z)) + 0.01, z };
        const yaw = Math.atan2(dir.x, dir.z) + rng.range(-0.5, 0.5), sim = new Sim(on), phase = how.startsWith('Phase'), everything = how === 'Phase and everything';
        const p = components.createPlayer(sim, { ...on, spawns: { ...on.spawns, player: at, playerYaw: yaw } }) as unknown as Held;
        sim.events.on('abilityUsed', (e) => { if (e.id === 'phase' && (e as { to?: Vec3 }).to && !p.view().grounded) out.steps++; });
        if (phase) p.grantAbility('phase');
        // (the enemy: a bandit held beside the trunk, on the wall's side, between its top and a man's height over it. That is higher than any enemy gets here)
        const foe: Vec3 = { x: tx + dir.x * (r + 0.4), y: trunk.box.max.y + rng.range(-1.6, 1.8), z: tz + dir.z * (r + 0.4) };
        if (start === 'bounce') components.spawnSome(sim, on, on.spawns.enemies.filter((e) => e.id === 2507));
        const bandit = sim.actors.find((a) => a.id === 2507) as unknown as Held | undefined;
        if (bandit) {
          bandit.update = () => undefined;
          sim.events.on('hit', (e) => { if ((e as { targetId?: number }).targetId === 2507 && !p.view().grounded) out.bounces++; });
        }
        const keep = () => { p.health.hp = p.health.max; if (bandit) { Object.assign(bandit.pos, foe); Object.assign(bandit.vel, { x: 0, y: 0, z: 0 }); bandit.health.hp = bandit.health.max; } };
        for (let i = 0; i < 6; i++) { Object.assign(p.pos, at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); keep(); sim.step(emptyInput(), FIXED_DT); }
        const go = Math.round(rng.range(0, 22)), two = go + Math.round(rng.range(8, 34)), dash = how === 'dash, then double jump' ? go + Math.round(rng.range(3, 9)) : two + Math.round(rng.range(2, 22)), beat = Math.round(rng.range(8, 20));
        const kicks = how.startsWith('wall') || everything || start === 'between', dashes = how.includes('dash') || everything, spins = how === 'spin' || everything;
        const steps = phase ? [two + 4, two + 4 + Math.round(rng.range(31, 44))] : [], spin = [Math.max(0, go - 6), go + Math.round(rng.range(16, 34))], strokes = start === 'bounce' ? [go + Math.round(rng.range(5, 16)), two + Math.round(rng.range(3, 14)), two + Math.round(rng.range(22, 40))] : [];
        let [gone, text] = [false, ''];
        for (let i = 0; i < 240 && !gone; i++) {
          const jump = i === go || (how !== 'jump' && i === two) || (kicks && i > two && (i - two) % beat === 0), turn = kicks && i > two && Math.floor((i - two) / beat) % 2 ? Math.PI : 0;
          keep();
          sim.step(inp({
            yaw: yaw + turn, down: ['forward', 'sprint', ...(i >= go && i < go + 90 ? ['jump' as Action] : []), ...(spins && i >= spin[0] && i < spin[1] ? ['attack' as Action] : [])],
            pressed: [...(jump ? ['jump' as Action] : []), ...(dashes && i === dash ? ['dodge' as Action] : []), ...(strokes.includes(i) || (spins && i === spin[0]) ? ['attack' as Action] : []), ...(steps.includes(i) ? ['ability3' as Action] : [])],
            released: spins && i === spin[1] ? ['attack'] : [],
          }), FIXED_DT);
          text = `trunk ${trunk.id} (${tx.toFixed(1)}, ${tz.toFixed(1)}), ${w.m.toFixed(1)} m from the wall's middle, ${start}, ${how}, try ${n}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`;
          const near = toWall(p.pos.x, p.pos.z);
          if (p.pos.z > -106 && near.m < 3.25 && near.top - p.pos.y < out.spare) (out.spare = near.top - p.pos.y), (out.near = text);
          if (over(p.pos.x, p.pos.z)) gone = true;
        }
        if (gone && !out.over++) out.first = text;
      }
      return out;
    };
    const r = all(level, EACH);
    console.log(`HIDDEN WALL seed ${seed}: ${trunks.length} trunks, ${trunks.map((s) => toWall(...mid(s)).m.toFixed(1)).join(', ')} m from the wall's middle | ${r.tries} tries, ${r.steps} Phase steps and ${r.bounces} bounces in the air | over it ${r.over}${r.first ? `: ${r.first}` : ''} | feet at the most ${r.spare.toFixed(2)} m under its top: ${r.near}`);
    // (the control: the same tries at the same wall, lower and lower, until somebody is over it)
    const text: string[] = [];
    let least = 0;
    for (const top of [15, 14, 13, 12, 11, 10]) {
      const c = all({ ...level, solids: level.solids.map((q) => (q.tag === 'king-wall' && q.box.max.x < 34 && q.box.min.z > -106 && q.box.max.y > top ? { ...q, box: { min: q.box.min, max: { ...q.box.max, y: top } } } : q)) }, 1);
      text.push(`${top}: ${c.over} of ${c.tries}`);
      if (c.over) { least = top; break; }
    }
    console.log(`HIDDEN WALL seed ${seed}: over it with its top at y ${text.join(', ')}`);
    expect(r.over, r.first).toBe(0);
    expect(r.spare, r.near).toBeGreaterThanOrEqual(1);
    expect(r.steps).toBeGreaterThan(50);
    expect(r.bounces).toBeGreaterThan(50);
    expect(least, 'no wall is low enough: this row shows nothing').toBeGreaterThan(0);
  }, 3_600_000);
});
