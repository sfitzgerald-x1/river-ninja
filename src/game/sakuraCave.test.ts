// THE CAVE BEHIND THE WATCHTOWER with the real player: he walks out of it and back in to the find; he rests on none of its stones and none
// holds him; from them nobody gets up to the shelf behind, which leads past the Bandit King. How it stands on every seed:
// sakuraMaze.built.test.ts.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Rng, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { capDrops, realPlayer } from '../world/realTries.testkit';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { Finds } from './finds';
import { PICKUP_HEIGHT, PICKUP_RADIUS } from './pickups';

describe('the cave behind the watchtower', () => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = CAVE_GROUND_ON.on = true;
  const level = buildJourney(1);
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was;
  const C = S.cave, { physics } = new Sim(level), h = (x: number, z: number) => physics.terrainHeight(x, z);
  const boxes = (tag: string) => level.solids.filter((s) => s.tag === `cave-${tag}`).map((s) => s.box);
  const roof = boxes('roof'), boulders = boxes('boulder'), stone = boxes('stone')[0];
  const find = (level as Level & { finds?: { id: number; kind: string; pos: Vec3 }[] }).finds!.find((f) => f.id === C.find.id)!;
  const secs = (s: number) => Math.round(s / FIXED_DT), text = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
  /** within a body's reach of the find: the ink caches' own touch */
  const reaches = (q: Vec3) => Math.hypot(find.pos.x - q.x, find.pos.z - q.z) <= PICKUP_RADIUS && Math.abs(find.pos.y - q.y) <= PICKUP_HEIGHT;

  it('in and out: from 40 places on its floor he walks out to the tower’s back and in again to the find, never held for a second', () => {
    // (round the north end of the long boulder: through the mouth, along its back, and out)
    const out = [[71.9, -70.5], [69, -70.5], [68.8, -66.6], [65, -66.5]] as const, back = [[68.8, -66.6], [69, -70.4], [71.9, -70.5], C.find.at] as const, bad: string[] = [];
    let longest = 0;
    for (let n = 0; n < 40; n++) {
      const x = 70.4 + (n % 8) * 0.2, z = -71.2 + Math.floor(n / 8) * 0.35, sim = new Sim(level), { p } = realPlayer(sim, { x, y: h(x, z) + 0.02, z });
      let mark = { ...p.pos }, still = 0, held = '';
      /** along the line at a walk (the stick half way) until `done`; false: held, or not there in 20 s */
      const walk = (line: readonly (readonly [number, number])[], done: () => boolean) => {
        for (let i = 0, k = 0; i < secs(20); i++) {
          if (done()) return true;
          while (k < line.length - 1 && Math.hypot(line[k][0] - p.pos.x, line[k][1] - p.pos.z) < 0.3) k++;
          sim.step(inp({ yaw: Math.atan2(line[k][0] - p.pos.x, line[k][1] - p.pos.z), down: ['forward'], move: { x: 0, y: 0.45 } }), FIXED_DT);
          if (Math.hypot(p.pos.x - mark.x, p.pos.z - mark.z) > 0.3) (mark = { ...p.pos }), (still = 0);
          else still += FIXED_DT;
          longest = Math.max(longest, still);
          if (still > 1) { held = `held at ${text(p.pos)}`; return false; }
        }
        held = `not there in 20 s: ${text(p.pos)}`;
        return false;
      };
      const [ox, oz] = out[out.length - 1];
      if (!walk(out, () => Math.hypot(p.pos.x - ox, p.pos.z - oz) < 0.4)) bad.push(`from (${x.toFixed(1)}, ${z.toFixed(1)}) out: ${held}`);
      else if (!walk(back, () => reaches(p.pos))) bad.push(`from (${x.toFixed(1)}, ${z.toFixed(1)}) back in: ${held}`);
    }
    console.log(`CAVE in and out: ${40 - bad.length} of 40; the longest without 0.3 m of way ${longest.toFixed(2)} s${bad.length ? `; ${bad.slice(0, 6).join('; ')}` : ''}`);
    expect(bad).toEqual([]);
  }, 300_000);

  it('he rests on none of its stones and none holds him, wherever he comes down on them (`capDrops`)', () => {
    // (what is open to the sky. The sides and the find's stone stand under the roof: sakuraNiche.test.ts has them from below. They cannot be named as
    // `covered` here: the kit goes by the ground plan alone and would excuse the roof over them)
    const all = [...roof, ...boulders], sim = new Sim(level);
    // (his feet on a stone's top; the slope beside it, at the same height, is ground and no stone)
    const held = (q: { x: number; y: number; z: number }) => all.some((b) => q.x > b.min.x - 0.36 && q.x < b.max.x + 0.36 && q.z > b.min.z - 0.36 && q.z < b.max.z + 0.36 && q.y > b.max.y - 0.05) && q.y > h(q.x, q.z) + 0.35;
    // (no `back`: a drop that ends with the game putting him back is one that held him)
    const r = capDrops(sim, realPlayer(sim).p, all, 4, held, { grid: 0.35 });
    console.log(`CAVE drops: ${r.drops} (${r.touched} touched a stone, ${r.unplaced} without a clear start), ${r.moves} air moves, put back ${r.rescued} times${r.rescued ? `: ${[...r.backAt].map(([k, n]) => `${k} ×${n}`).join(', ')}` : ''}; highest rest ${text(r.rest)}; covered: ${r.covered.join('; ')}${r.elsewhere.length ? `; stuck elsewhere: ${r.elsewhere.slice(0, 4).join('; ')}` : ''}; faults ${r.faults.length}`);
    expect(r.faults.slice(0, 20)).toEqual([]);
  }, 1_800_000);

  it('… nor its two joints: between the last roof stone and the slope, and between the short boulder and the south side', () => {
    /** let go 1.2 m over whatever is highest under him, 3 s still, then a double jump and a dash: where he was held, or null */
    const drop = (x: number, z: number, yaw: number): string | null => {
      const on = [...roof, ...boulders].filter((b) => x > b.min.x - 0.35 && x < b.max.x + 0.35 && z > b.min.z - 0.35 && z < b.max.z + 0.35).map((b) => b.max.y);
      const y = Math.max(...on, ...[-0.35, 0, 0.35].flatMap((a) => [-0.35, 0, 0.35].map((b) => h(x + a, z + b)))) + 1.2, sim = new Sim(level), { p } = realPlayer(sim, { x, y, z });
      let back = '';
      sim.events.on('playerReturned', () => { back ||= `put back from ${text(p.pos)}`; });
      const air = () => !p.body.grounded && p.body.mode === 'air', from = { ...p.pos };
      let wedged = 0, worst = 0, mark = { ...p.pos };
      for (let i = 0; i < secs(6); i++) {
        const t = i - secs(3);
        sim.step(t < 0 ? emptyInput() : inp({ yaw, down: ['forward', 'sprint', ...(t < 40 ? ['jump' as Action] : [])], pressed: t === 0 ? ['jump'] : t === 10 ? ['dodge'] : [] }), FIXED_DT);
        // (in the air and yet not falling: wedged)
        if (air() && Math.hypot(p.pos.x - mark.x, p.pos.y - mark.y, p.pos.z - mark.z) < 0.03) worst = Math.max(worst, ++wedged);
        else (wedged = 0), (mark = { ...p.pos });
        const top = p.body.grounded && [...roof, ...boulders].some((b) => p.pos.x > b.min.x - 0.35 && p.pos.x < b.max.x + 0.35 && p.pos.z > b.min.z - 0.35 && p.pos.z < b.max.z + 0.35 && Math.abs(p.pos.y - b.max.y) < 0.05);
        if (top) return `from ${text(from)}: on his feet on a stone at ${text(p.pos)}`;
      }
      return back ? `from ${text(from)}: ${back}` : worst > secs(0.5) ? `from ${text(from)}: wedged for ${(worst * FIXED_DT).toFixed(1)} s, at last at ${text(p.pos)}` : null;
    };
    const last = roof.reduce((a, b) => (b.max.x > a.max.x ? b : a)), short = boulders.reduce((a, b) => (b.max.x > a.max.x ? b : a));
    const joints: [string, number, number, number, number][] = [
      ['the last roof stone and the slope', last.max.x - 0.3, last.max.x + 0.8, last.min.z, last.max.z],
      ['the short boulder and the south side', roof[0].min.x - 0.7, roof[0].min.x + 0.3, short.max.z - 0.5, short.max.z + 0.7],
    ];
    const bad: string[] = [];
    for (const [name, x0, x1, z0, z1] of joints) {
      let n = 0;
      const here: string[] = [];
      for (let x = x0; x <= x1 + 1e-6; x += 0.2) for (let z = z0; z <= z1 + 1e-6; z += 0.35) { const at = drop(x, z, (n++ % 8) * (Math.PI / 4)); if (at) here.push(at); }
      const mid = (z0 + z1) / 2;
      console.log(`CAVE the joint between ${name}: ${n} drops, held in ${here.length}${here.length ? `: ${here.slice(0, 5).join('; ')}` : ''}; the ground along z ${mid.toFixed(1)}: ${[x0, (x0 + x1) / 2, x1].map((x) => `${h(x, mid).toFixed(2)} at x ${x.toFixed(1)}`).join(', ')}`);
      bad.push(...here.map((q) => `${name}: ${q}`));
    }
    expect(bad).toEqual([]);
  }, 900_000);

  it('from its stones nobody gets up to the shelf behind', () => {
    const tops = [...roof, ...boulders], hows = ['running jump', 'sprinting jump', 'double jump', 'wall kicks', 'dash', 'double jump and dash'] as const, best = new Map<string, number>();
    let [least, worst] = [Infinity, ''];
    for (let n = 0; n < 300; n++) {
      const rng = new Rng(8001 + n), how = hows[n % hows.length], b = tops[Math.floor(n / hows.length) % tops.length], sim = new Sim(level);
      const x = rng.range(b.min.x + 0.1, b.max.x - 0.1), z = rng.range(b.min.z + 0.1, b.max.z - 0.1), y = Math.max(b.max.y, h(x, z)) + 0.05;
      // (north, to the shelf, and east, up the slope, by turns)
      const yaw = (Math.floor(n / 2) % 2 ? Math.PI / 2 : 0) + rng.range(-0.6, 0.6), first = rng.range(0, 0.4), second = first + rng.range(0.2, 0.55), beat = rng.range(0.16, 0.34), { p } = realPlayer(sim, { x, y, z });
      const jumps = how === 'wall kicks' ? Array.from({ length: 14 }, (_, k) => first + k * beat) : how.startsWith('double jump') ? [first, second] : [first], dash = how === 'dash' ? second : how === 'double jump and dash' ? second + beat : -1;
      for (let i = 0; i < secs(4); i++) {
        const t = i * FIXED_DT, at = (q: number) => q >= 0 && Math.round(q / FIXED_DT) === i, held = jumps.some((q) => t >= q && t < q + 0.3);
        const away = how === 'wall kicks' && t > second && Math.floor((t - second) / (beat * 2)) % 2 === 1; // (against the rock and back by turns)
        sim.step(inp({ yaw: away ? yaw + Math.PI : yaw, down: ['forward', ...(how !== 'running jump' ? ['sprint' as Action] : []), ...(held ? ['jump' as Action] : [])], pressed: [...(jumps.some(at) ? ['jump' as Action] : []), ...(at(dash) ? ['dodge' as Action] : [])] }), FIXED_DT);
        if (p.pos.x < 58 || p.pos.z < -80) continue; // (he has left it for the clearing or the wood)
        best.set(how, Math.max(best.get(how) ?? -Infinity, p.pos.y));
        const under = h(p.pos.x, -60) - p.pos.y;
        if (under < least) (least = under), (worst = `${how}, try ${n}, from ${text({ x, y, z })}, at ${text(p.pos)}`);
      }
    }
    console.log(`CAVE the shelf: highest feet ${[...best].map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}; the shelf’s edge ${h(66, -60).toFixed(2)} to ${h(74, -60).toFixed(2)}; nearest to it ${least.toFixed(2)} m under: ${worst}`);
    expect(least, worst).toBeGreaterThanOrEqual(1);
  }, 900_000);

  it('the find lies on its stone, and he takes it from every place he can stand within reach of it, crouched or not (`Finds`: nothing solid between them)', () => {
    expect(find.kind).toBe('shuriken');
    expect(find.pos.y).toBeCloseTo(stone.max.y, 6);
    expect(find.pos.x > stone.min.x && find.pos.x < stone.max.x && find.pos.z > stone.min.z && find.pos.z < stone.max.z).toBe(true);
    const places: string[] = [], hidden: string[] = [];
    /** a fresh run, and he stands there */
    const takes = (q: Vec3, tall: number) => new Finds(level.finds!, 3, level.finds!.length).step(
      { pos: q, alive: () => true, bounds: () => ({ min: { x: q.x - 0.35, y: q.y, z: q.z - 0.35 }, max: { x: q.x + 0.35, y: q.y + tall, z: q.z + 0.35 } }) }, physics, { emit: () => undefined });
    for (let x = find.pos.x - 1; x <= find.pos.x + 1; x += 0.1) for (let z = find.pos.z - 1; z <= find.pos.z + 1; z += 0.1) {
      const y = Math.max(h(x, z), ...[-0.315, 0.315].flatMap((a) => [-0.315, 0.315].map((b) => h(x + a, z + b)))) + 0.02;
      if (physics.terrain.slopeDeg(x, z) < 45 && reaches({ x, y, z }) && physics.isFree({ min: { x: x - 0.35, y, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.7, z: z + 0.35 } })) {
        places.push(text({ x, y, z }));
        for (const tall of [1.7, 1.1]) if (!takes({ x, y, z }, tall)) hidden.push(`${text({ x, y, z })}, ${tall} m tall`);
      }
    }
    console.log(`CAVE the find at ${text(find.pos)}: ${places.length} places to stand within reach${places.length ? `, the first ${places[0]}` : ''}; the ground there ${h(find.pos.x, find.pos.z).toFixed(2)}, ${physics.terrain.slopeDeg(find.pos.x, find.pos.z).toFixed(0)} degrees`);
    expect(places.length).toBeGreaterThan(0);
    expect(hidden).toEqual([]);
  });
});
