// EVERY STONE LANTERN IS SOLID (`lanternBodies.ts`; the user, 2026-12-26: "lanterns lack collision"), on the finished level of seed 1, built once: each has a body as big as it is
// drawn; the real player stops at every one of them; nobody rests on a top or hangs between a lantern and what stands beside it; no enemy's post, patrol or trail is closed.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Decor, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { huntMembership } from '../../mechanics/phantom/hunt';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { bodySurvey } from '../bodySurvey';
import { LEG_BUDGET } from '../relief';
import { arenaProblems } from '../ascent/validate';
import { isLanternBody, LANTERN_BODIES as W } from './lanternBodies';
import { journeyProblems } from './validate';

const T = 600_000;
let L: Level, lamps: Decor[], mine: Solid[];
const mid = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
/** the body of the lantern `d`: the round piece round its middle */
const bodyOf = (d: Decor) => L.solids.find((s) => s.shape === 'cylinder' && Math.hypot(mid(s).x - d.pos.x, mid(s).z - d.pos.z) < 0.02 && s.box.min.y < d.pos.y + 0.1 && s.box.max.y > d.pos.y + 1.5);
const at = (p: { x: number; y?: number; z: number }) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
/** from a body's edge to the nearest point of a solid's plan (round ones by their radius) */
const gapTo = (b: Solid, s: Solid) => {
  const p = mid(b), r = (b.box.max.x - b.box.min.x) / 2;
  if (s.shape === 'cylinder') return Math.hypot(mid(s).x - p.x, mid(s).z - p.z) - r - (s.box.max.x - s.box.min.x) / 2;
  return Math.hypot(Math.max(s.box.min.x - p.x, 0, p.x - s.box.max.x), Math.max(s.box.min.z - p.z, 0, p.z - s.box.max.z)) - r;
};
const segment = (p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) => {
  const [ex, ez] = [b.x - a.x, b.z - a.z], t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(p.x - a.x - t * ex, p.z - a.z - t * ez);
};

beforeAll(() => {
  L = buildJourney(1);
  // (the bosses' old shrine bells are lanterns in the data only: nothing is drawn there, so nothing may stop him there)
  lamps = L.decor.filter((d) => d.kind === 'stoneLantern' && d.tag !== 'shrine-bell');
  mine = L.solids.filter(isLanternBody);
}, T);

describe('the stone lanterns', () => {
  it('every one on the map has a body, as big as it is drawn; the map stays within its limit', () => {
    console.log(`LANTERN BODIES: ${lamps.length} lanterns, ${mine.length} new bodies, ${L.solids.length} solids of ${LEG_BUDGET.map.solids}`);
    expect(lamps.length).toBeGreaterThan(100);
    const unseen = L.decor.filter((d) => d.tag === 'shrine-bell');
    expect([unseen.length, unseen.filter((d) => bodyOf(d)).length], 'the undrawn markers, and how many of them stop him').toEqual([3, 0]);
    expect(lamps.filter((d) => !bodyOf(d)).map((d) => `${d.id} ${d.tag ?? ''} ${at(d.pos)}`), 'without a body').toEqual([]);
    expect(L.solids.length).toBeLessThanOrEqual(LEG_BUDGET.map.solids);
    const off: string[] = [];
    for (const d of lamps) {
      const s = bodyOf(d)!;
      if (!mine.includes(s)) continue;
      const r = (s.box.max.x - s.box.min.x) / 2 / d.scale;
      // (what is drawn: src/render/world/lanternFit.test.ts)
      if (Math.abs(r - (d.tag === 'village-lamp' ? W.villageLamp : W.radius)) > 2e-3) off.push(`${d.id}: radius ${r.toFixed(3)}`);
      if (!s.slideTop || s.climbable !== false || s.cameraTag !== 'fades') off.push(`${d.id}: its flags`);
      if (s.box.min.y > d.pos.y - 0.1) off.push(`${d.id}: not in the ground`);
    }
    expect(off).toEqual([]);
    expect(huntMembership(L).tops.filter((t) => mine.some((s) => t.includes(`solid ${s.id} `))), 'no top of them out of the hunters’ reach').toEqual([]);
  }, T);

  it('the real player runs at every one of them from four sides and never gets into it; without the bodies he runs through', () => {
    const run = (l: Level, list: Decor[]) => {
      const sim = new Sim({ ...l, spawns: { ...l.spawns, enemies: [] } }, { activation: true });
      const p = components.createPlayer(sim, l) as unknown as { pos: { x: number; y: number; z: number }; respawn(at: object, ctx: object): void };
      const into: string[] = [];
      let tries = 0;
      for (const d of list) for (let k = 0; k < 4; k++) {
        const yaw = (k * Math.PI) / 2 + 0.05, [dx, dz] = [Math.sin(yaw), Math.cos(yaw)], from = { x: d.pos.x - dx * 1.8, y: 0, z: d.pos.z - dz * 1.8 };
        from.y = sim.physics.groundHeight(from.x, from.z, d.pos.y + 1).y + 0.02;
        if (Math.abs(from.y - d.pos.y) > 1.2) continue;
        p.respawn(from, sim.context(emptyInput(), FIXED_DT));
        let least = 9;
        for (let n = 0; n < 45; n++) {
          const i = emptyInput();
          i.cameraYaw = yaw; i.move = { x: 0, y: 1 }; i.down.forward = true;
          sim.step(i, FIXED_DT);
          if (Math.abs(p.pos.y - d.pos.y) < 1) least = Math.min(least, Math.hypot(p.pos.x - d.pos.x, p.pos.z - d.pos.z));
        }
        tries++;
        if (least < 0.4 * d.scale + 0.3) into.push(`${d.id} ${d.tag ?? ''} ${at(d.pos)} from side ${k}: ${least.toFixed(2)} m from its middle`);
      }
      return { into, tries };
    };
    const now = run(L, lamps), bare = { ...L, solids: L.solids.filter((s) => !mine.includes(s)) };
    const some = lamps.filter((d) => mine.includes(bodyOf(d)!)).filter((_, i) => i % 10 === 0), was = run(bare, some);
    console.log(`LANTERN RUNS: ${now.tries} runs at ${lamps.length}, ${now.into.length} into one; without the bodies ${was.into.length} of ${was.tries}`);
    expect(now.into).toEqual([]);
    expect(was.into.length / was.tries).toBeGreaterThan(0.8);
  }, T);

  it('nobody gets stuck between a lantern and what stands beside it, nor rests on a top', () => {
    const ph = new PhysicsWorld(L), stuck: string[] = [], narrow: string[] = [];
    let drops = 0;
    for (const s of mine) {
      const p = mid(s), r = (s.box.max.x - s.box.min.x) / 2;
      const beside = L.solids.filter((q) => q !== s && q.box.max.y > s.box.min.y + W.bury + 0.4 && q.box.min.y < s.box.max.y && gapTo(s, q) < 0.8);
      const steep = [0, 1, 2, 3].some((k) => Math.abs(ph.terrain.height(p.x + Math.cos(k * 1.571) * (r + 0.6), p.z + Math.sin(k * 1.571) * (r + 0.6)) - ph.terrain.height(p.x, p.z)) > 0.5);
      if (beside.length) narrow.push(`${s.id} ${at(p)}: ${beside.map((q) => `${q.tag ?? q.material} ${gapTo(s, q).toFixed(2)}`).join(', ')}`);
      if (!beside.length && !steep) continue;
      const q = bodySurvey(L, { x0: p.x - r - 0.6, x1: p.x + r + 0.6, z0: p.z - r - 0.6, z1: p.z + r + 0.6 }, 0.3);
      drops += q.drops;
      stuck.push(...q.stuck.map((t) => `${s.id}: ${t}`));
    }
    // (one that stands free on level ground: a drop on its top must slide off)
    const free = mine.find((s) => !narrow.some((t) => t.startsWith(`${s.id} `)))!, p = mid(free);
    const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } }, { activation: true });
    const body = components.createPlayer(sim, L) as unknown as { pos: { x: number; y: number; z: number }; respawn(at: object, ctx: object): void };
    body.respawn({ x: p.x + 0.05, y: free.box.max.y + 0.3, z: p.z }, sim.context(emptyInput(), FIXED_DT));
    for (let n = 0; n < 90; n++) sim.step(emptyInput(), FIXED_DT);
    console.log(`LANTERN GAPS under 0.8 m: ${narrow.length}\n  ${narrow.join('\n  ')}\n  ${drops} drops, stuck ${stuck.length}; from the top of ${free.id} he comes down ${(free.box.max.y - body.pos.y).toFixed(2)} m`);
    expect(stuck).toEqual([]);
    expect(free.box.max.y - body.pos.y, 'he does not rest on the top').toBeGreaterThan(1);
  }, T);

  it('no lantern stands in an enemy’s way: posts, patrols and the trails past them stay open, 1.6 m at least', () => {
    const shut: string[] = [];
    const ph = new PhysicsWorld(L);
    let [post, line, trail, where] = [9, 9, 9, ''];
    for (const s of mine) {
      const p = mid(s), r = (s.box.max.x - s.box.min.x) / 2;
      for (const e of L.spawns.enemies) {
        if (Math.abs(e.pos.y - s.box.max.y) > 4) continue;
        const d = Math.hypot(e.pos.x - p.x, e.pos.z - p.z) - r;
        post = Math.min(post, d);
        if (d < 0.9) shut.push(`${s.id} ${at(p)}: ${d.toFixed(2)} m from the post of ${e.id}`);
        const walk = [e.pos, ...(e.patrol ?? [])];
        for (let i = 1; i < walk.length; i++) { const q = segment(p, walk[i - 1], walk[i]) - r; line = Math.min(line, q); if (q < 0.7) shut.push(`${s.id} ${at(p)}: ${q.toFixed(2)} m from the patrol of ${e.id}`); }
      }
      // (a trail that passes it: how wide is the widest free lane across the trail, beside this body and whatever else stands there?)
      for (const t of L.paths ?? []) for (let i = 1; i < t.points.length; i++) {
        const [a, b] = [t.points[i - 1], t.points[i]];
        if (Math.abs((a.y + b.y) / 2 - s.box.max.y) > 4 || segment(p, a, b) - r > 1.2) continue;
        const n = Math.hypot(b.x - a.x, b.z - a.z) || 1, [ex, ez] = [(b.x - a.x) / n, (b.z - a.z) / n];
        const m = Math.max(0, Math.min(n, (p.x - a.x) * ex + (p.z - a.z) * ez)), c = { x: a.x + ex * m, z: a.z + ez * m };
        let [lane, best] = [0, 0];
        for (let v = -3; v <= 3 + 1e-9; v += 0.1) {
          const q = { x: c.x - ez * v, z: c.z + ex * v }, g = ph.groundHeight(q.x, q.z, s.box.max.y + 0.5).y;
          const shutHere = Math.abs(g - (s.box.max.y - W.top)) > 1.2 || L.solids.some((o) => o.box.max.y > g + 0.45 && o.box.min.y < g + 1.7 && (o.shape === 'cylinder' ? Math.hypot(mid(o).x - q.x, mid(o).z - q.z) < (o.box.max.x - o.box.min.x) / 2 : q.x > o.box.min.x && q.x < o.box.max.x && q.z > o.box.min.z && q.z < o.box.max.z));
          lane = shutHere ? 0 : lane + 0.1;
          best = Math.max(best, lane);
        }
        if (best < trail) [trail, where] = [best, `${at(p)} on ${t.id}`];
        if (best < 1.6) shut.push(`${s.id} ${at(p)}: only ${best.toFixed(1)} m free on ${t.id}`);
      }
    }
    // the bosses' courts keep their open circle and the squads their fight grounds (the rules of the arenas and of the legs)
    const P = JOURNEY_PARTS.get(L)!;
    const ruled = [...arenaProblems(L, ph).filter((t) => !t.startsWith('arena A3')), ...P.legs.flatMap((leg) => journeyProblems(L, leg, P.ctx)).filter((t) => t.includes(W.tag))];
    expect(ruled).toEqual([]);
    console.log(`LANTERN WAYS: nearest post ${post.toFixed(2)} m, patrol ${line.toFixed(2)} m, narrowest lane on a trail ${trail.toFixed(1)} m at ${where}`);
    expect([...new Set(shut)]).toEqual([]);
  }, T);
});
