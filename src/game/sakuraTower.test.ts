// THE WATCHTOWER CAMP IN THE HOLLOW with its real enemies: whoever keeps to the path is left alone; the bandits, and he, walk up her stair and
// down again; three shurikens from the clearing bring her down; her roof is a place to stand; and from up there neither the shelf behind her, which
// leads past the Bandit King, nor his wall is in reach. How the camp stands on every seed: sakuraMaze.built.test.ts.
import { describe, expect, it } from 'vitest';
import { cameraPasses, ThirdPersonCamera } from '../core/camera';
import type { Action, Actor, InputState, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { closestPointOnBox, dist3, Rng, yawOf, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { BANDIT_AI } from '../mechanics/bandit/bandit';
import { GroundPlanner } from '../mechanics/bandit/groundPath';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { chestOf } from '../mechanics/shared/targeting';
import { COMBAT } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, SAKURA_STEPS_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Foe = Actor & { notice(c: unknown, at: Vec3, why: string): void };

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** the second flight to the tower's roof stands in these rows; STEPS=0: the level without it, as it is by default */
const STEPS = env.STEPS !== '0';

describe('the watchtower camp in the sakura maze', () => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_STEPS_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  SAKURA_STEPS_ON.on = STEPS;
  const level = buildJourney(1);
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_STEPS_ON.on] = was;
  const ARCHER = 2509, BANDITS = [2507, 2508], camp = S.camps.hollow, K = S.watch, trail = sakuraTrail();
  const { physics } = new Sim(level), h = (x: number, z: number) => physics.terrainHeight(x, z);
  const floor = level.solids.find((s) => s.tag === 'camp-watch-floor')!.box, roof = level.solids.filter((s) => s.tag === 'camp-watch-roof').map((s) => s.box);
  const mid: Vec3 = { x: (floor.min.x + floor.max.x) / 2, y: floor.max.y, z: (floor.min.z + floor.max.z) / 2 };
  const ground = (x: number, z: number): Vec3 => ({ x, y: h(x, z), z }), fire = ground(...(camp.fire as [number, number]));
  const spawn = (sim: Sim, ids: number[]) => components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));
  const foe = (sim: Sim, id: number) => sim.actors.find((a) => a.id === id) as Foe;
  /** he stands at `at`, unhurt */
  const hold = (p: Held, at: Vec3) => { Object.assign(p.pos, at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; p.health.invuln = 5; };
  const secs = (s: number) => Math.round(s / FIXED_DT);

  it('passing by on the path, at any pace, he is no business of hers', () => {
    const near = (x: number, z: number) => trail.reduce((b, p, i) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(trail[b][0] - x, trail[b][1] - z) ? i : b), 0);
    const from = near(63.5, -96), to = near(41.5, -95), bad: string[] = [];
    for (const kind of ['walking', 'running', 'sprinting', 'running and jumping'] as const) {
      const woke: Record<string, number> = {};
      let [arrived, draws] = [0, 0];
      for (let n = 0; n < 20; n++) {
        const rng = new Rng(9001 + n), sim = new Sim(level), side = rng.range(-1, 1), [x0, z0] = trail[from], roused = new Set<string>(), phase = rng.range(0, 1.2);
        const p = createPlayer({ spawn: ground(x0 + side, z0 + rng.range(-1, 1)), yaw: 0 });
        sim.add(p);
        spawn(sim, [ARCHER, ...BANDITS]);
        sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === ARCHER) draws++; });
        let k = from + 1, t = 0;
        for (; t < 60 && k < to; t += FIXED_DT) {
          while (k < to && Math.hypot(trail[k][0] - p.pos.x, trail[k][1] - p.pos.z) < 2) k++;
          const yaw = Math.atan2(trail[k][0] - p.pos.x, trail[k][1] - p.pos.z), beat = (t + phase) % 1.2, leaps = kind === 'running and jumping';
          sim.step(inp({
            yaw,
            down: ['forward', ...(kind === 'sprinting' ? ['sprint' as Action] : []), ...(leaps && beat < 0.25 ? ['jump' as Action] : [])],
            pressed: leaps && beat < FIXED_DT ? ['jump'] : [],
            ...(kind === 'walking' ? { move: { x: 0, y: 0.45 } } : {}), // (the stick half way: MOVE.walkSpeed)
          }), FIXED_DT);
          for (const id of [ARCHER, ...BANDITS]) { const a = foe(sim, id).awareness(); if (a !== 'unaware') roused.add(`${id} ${a}`); }
        }
        if (k >= to) arrived++;
        for (const r of roused) woke[r] = (woke[r] ?? 0) + 1;
      }
      console.log(`WATCH passing by, ${kind}: arrived ${arrived}/20; woke ${Object.entries(woke).map(([w, n]) => `${w} in ${n}`).join(', ') || 'nobody'}; her draws ${draws}`);
      if (arrived < 20) bad.push(`${kind}: arrived ${arrived}`);
      if (draws) bad.push(`${kind}: she drew ${draws} times`);
      if (woke[`${ARCHER} alert`]) bad.push(`${kind}: she was alerted in ${woke[`${ARCHER} alert`]}`);
    }
    expect(bad).toEqual([]);
  }, 600_000);

  it('the planner finds a way on foot from the fire to the middle of the floor', () => {
    const body = foe((() => { const sim = new Sim(level); spawn(sim, BANDITS); return sim; })(), BANDITS[0]).bounds();
    const way = new GroundPlanner(physics, (body.max.x - body.min.x) / 2, body.max.y - body.min.y, BANDIT_AI.maxDrop).path(fire, mid, 0.5);
    console.log(`WATCH the planner: ${Array.isArray(way) ? way.map((q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`).join(' ') : JSON.stringify(way)}`);
    expect(Array.isArray(way), 'a whole route').toBe(true);
    expect(Math.abs((way as Vec3[])[(way as Vec3[]).length - 1].y - mid.y)).toBeLessThan(0.5);
  }, 120_000);

  it('the tower is no perch: each bandit by himself walks up to him and strikes, and down again to him at the fire; both together too', () => {
    // (he can be hit, and is healed every step: nobody strikes at a man he cannot hurt. Of two, one strikes and the other waits his turn on the stair)
    const [cx, cz] = S.clearings.hollow, bad: string[] = [];
    for (const who of [[2507], [2508], [2507, 2508]]) {
      let [up, down, first] = [0, 0, 0];
      for (let n = 0; n < 20; n++) {
        const rng = new Rng(4001 + n), sim = new Sim(level), p = createPlayer({ spawn: { ...mid, y: mid.y + 0.01 }, yaw: 0 }) as unknown as Held, struck = new Set<number>(), low = new Set<number>();
        sim.add(p as never);
        spawn(sim, who);
        let where: 'floor' | 'fire' = 'floor', t = 0;
        sim.events.on('hit', (e) => { if (e.targetId === p.id) (where === 'floor' ? struck : low).add(e.attackerId); });
        const men = who.map((id) => foe(sim, id)), step = (at: Vec3) => { hold(p, at); p.health.invuln = 0; sim.step(emptyInput(), FIXED_DT); };
        step(mid);
        // (each to a place of his own on the open ground of the clearing)
        for (const m of men) for (let tries = 0; tries < 200; tries++) {
          const a = rng.range(0, Math.PI * 2), r = rng.range(1, 7), at = ground(cx + Math.sin(a) * r, cz + Math.cos(a) * r);
          if (!sim.physics.isFree({ min: { x: at.x - 0.5, y: at.y + 0.4, z: at.z - 0.5 }, max: { x: at.x + 0.5, y: at.y + 2, z: at.z + 0.5 } })) continue;
          Object.assign(m.pos, at);
          break;
        }
        const from = men.map((m) => `(${m.pos.x.toFixed(1)}, ${m.pos.z.toFixed(1)})`).join(' ');
        for (const m of men) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
        for (; t < 25 && !struck.size; t += FIXED_DT) step(mid);
        const at = men.map((m) => `(${m.pos.x.toFixed(1)}, ${m.pos.y.toFixed(1)}, ${m.pos.z.toFixed(1)})`).join(' ');
        if (struck.size) { up++; first += t; } else bad.push(`${who.join(' and ')}, run ${n}: from ${from}, stands at ${at}`);
        where = 'fire';
        // (beside the fire, not in it)
        for (let u = 0; u < 25 && !low.size; u += FIXED_DT) step(ground(fire.x + 1.6, fire.z - 0.4));
        if (low.size) down++; else bad.push(`${who.join(' and ')}, run ${n}: not down again, at ${men.map((m) => `(${m.pos.x.toFixed(1)}, ${m.pos.y.toFixed(1)}, ${m.pos.z.toFixed(1)})`).join(' ')}`);
      }
      console.log(`WATCH the bandits, ${who.join(' and ')}: struck him on the floor in ${up}/20, after ${(first / Math.max(1, up)).toFixed(1)} s on average; at the fire again in ${down}/20`);
    }
    expect(bad).toEqual([]);
  }, 900_000);

  it('he walks up her stair to her, without a jump', () => {
    const sim = new Sim(level), z = (K.stair.z0 + K.stair.z1) / 2, p = createPlayer({ spawn: ground(K.stair.x0 - 1, z), yaw: Math.PI / 2 }) as unknown as Held;
    sim.add(p as never);
    spawn(sim, [ARCHER]);
    let t = 0, up = false;
    for (; t < 8 && !up; t += FIXED_DT) {
      p.health.hp = p.health.max;
      sim.step(inp({ yaw: Math.PI / 2, down: ['forward'] }), FIXED_DT);
      up = Math.abs(p.pos.y - mid.y) < 0.1 && Math.hypot(p.pos.x - mid.x, p.pos.z - mid.z) < 1.8;
    }
    console.log(`WATCH the stair on foot: ${up ? `up in ${t.toFixed(1)} s` : `stuck at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`}`);
    expect(up).toBe(true);
  }, 120_000);

  it('a shuriken from the open ground of the clearing reaches her, from most places on it; where one does not, he sees why', () => {
    // (it was "three kill her" until main's rule that an archer struck by a shuriken moves and evades the next ones, #654: so one
    // of his three has to get there. Every one that misses is judged.)
    // (thrown through his own input with the game's kit, along the camera's line as the combat tests aim. Not from right under the stair, whose edge
    // is then in the way; and here and there one of the tower's posts is)
    // THE LEAD: where it does not work, the player must be able to see why. A FAULT is a place where the game's camera, the crosshair on her chest,
    // sees her chest although the throw's own line (hand to chest, half a shuriken wide) is barred, unless he sees the thing in the way.
    // HE SEES THE THING IN THE WAY when the point of it nearest to the camera's line to her chest, on the stretch between him and her, is no more than
    // `PLAIN` from that line and nothing else hides it from the camera.
    const PLAIN = 0.35, HALF = COMBAT.shurikenRadius;
    const [cx, cz, r] = S.clearings.hollow, fail: string[] = [], faults: string[] = [], why = new Map<string, number>();
    const NAMES: Record<string, string> = { 'camp-watch-stair': 'under the stair', 'camp-watch-floor': "the floor's edge", 'camp-watch-post': 'a post', 'camp-watch-roof': 'the roof', 'camp-watch-base': "the tower's base", 'camp-watch-cart': 'a cart', 'camp-watch-palisade': 'the palisade' };
    const nameOf = (s: Solid | null) => (s ? (NAMES[s.tag ?? ''] ?? s.tag ?? s.material) : 'the ground'), at3 = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
    const on = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    /** the point of a solid (null: the ground) nearest to q */
    const pointOf = (s: Solid | null, q: Vec3): Vec3 => {
      if (!s) return { x: q.x, y: Math.min(q.y, h(q.x, q.z)), z: q.z };
      const c = closestPointOnBox(s.box, q);
      if (s.shape !== 'cylinder') return c;
      const { min, max } = s.box, mx = (min.x + max.x) / 2, mz = (min.z + max.z) / 2, k = Math.min(1, Math.min(max.x - min.x, max.z - min.z) / 2 / (Math.hypot(q.x - mx, q.z - mz) || 1));
      return { x: mx + (q.x - mx) * k, y: c.y, z: mz + (q.z - mz) * k };
    };
    /** how near the line a…b comes to it (0: through it; looked at every 2 cm), and its own point there */
    const nearest = (s: Solid | null, a: Vec3, b: Vec3) => {
      const n = Math.ceil(dist3(a, b) / 0.02);
      let best = { d: Infinity, p: a };
      for (let i = 0; i <= n; i++) { const q = on(a, b, i / n), p = pointOf(s, q), d = dist3(p, q); if (d < best.d) best = { d, p }; }
      return best;
    };
    /** what bars the line a…b to a shuriken: the first thing it runs into, else the nearest thing within half its width; `d`: the least clearance */
    const barring = (a: Vec3, b: Vec3): { s: Solid | null; d: number } | null => {
      const hit = physics.raycast(a, b);
      if (hit) return { s: hit.solid, d: 0 };
      const by = physics.querySolids({ min: { x: Math.min(a.x, b.x) - HALF, y: Math.min(a.y, b.y) - HALF, z: Math.min(a.z, b.z) - HALF }, max: { x: Math.max(a.x, b.x) + HALF, y: Math.max(a.y, b.y) + HALF, z: Math.max(a.z, b.z) + HALF } });
      const first = [null, ...by].map((s) => ({ s, d: nearest(s, a, b).d })).reduce((p, q) => (q.d < p.d ? q : p));
      return first.d < HALF ? first : null;
    };
    /** the game's camera behind him at `feet`, its own distance, height and shoulder, turned until the crosshair is on `chest` */
    const lens = (feet: Vec3, chest: Vec3): Vec3 => {
      const aimed = new ThirdPersonCamera();
      for (let k = 0; k < 12; k++) { // (turning moves the shoulder, and so the line)
        aimed.follow(feet, 1, null);
        const d = { x: chest.x - aimed.target.x, y: chest.y - aimed.target.y, z: chest.z - aimed.target.z };
        aimed.yaw = yawOf(d);
        aimed.pitch = Math.max(aimed.minPitch, Math.min(aimed.maxPitch, Math.atan2(d.y, Math.hypot(d.x, d.z))));
      }
      const cam = new ThirdPersonCamera();
      Object.assign(cam, { yaw: aimed.yaw, pitch: aimed.pitch });
      cam.follow(feet, 1, physics, { passes: cameraPasses }); // (pulled in before a wall or the ground, as main.ts has it)
      return cam.position;
    };
    /** why this throw did not get there: a fault, or what he sees */
    const judge = (feet: Vec3, from: Vec3, chest: Vec3): { fault: boolean; text: string } => {
      const bar = barring(from, chest);
      if (!bar) return { fault: false, text: 'its line was free, she was not where it went' };
      const eye = lens(feet, chest), off = (q: Vec3) => Math.hypot(q.x - eye.x, q.z - eye.z);
      /** (a slim trunk between the lens and him is melted; one beyond him is not) */
      const melted = (s: Solid) => cameraPasses(s) && Math.hypot((s.box.min.x + s.box.max.x) / 2 - eye.x, (s.box.min.z + s.box.max.z) / 2 - eye.z) < off(feet);
      if (physics.raycast(eye, chest, melted)) return { fault: false, text: `no sight of her either: ${nameOf(bar.s)}` };
      // (the stretch between him and her: from beside his chest on)
      const l = dist3(eye, chest), k = ((from.x - eye.x) * (chest.x - eye.x) + (from.y - eye.y) * (chest.y - eye.y) + (from.z - eye.z) * (chest.z - eye.z)) / (l * l);
      const { d, p } = nearest(bar.s, on(eye, chest, Math.max(0, Math.min(1, k))), chest), seen = physics.raycast(eye, on(eye, p, 0.999), melted);
      if (d <= PLAIN && (!seen || seen.solid === bar.s)) return { fault: false, text: `in plain view: ${nameOf(bar.s)}` };
      return { fault: true, text: `${nameOf(bar.s)} (${bar.s ? `${bar.s.tag} ${bar.s.id}` : 'terrain'}), least clearance ${bar.d.toFixed(2)} m of ${HALF}, ${d.toFixed(2)} m from the camera's line${seen && seen.solid !== bar.s ? `, hidden by ${nameOf(seen.solid)}` : ''}, camera ${at3(eye)}` };
    };
    let [n, killed] = [0, 0];
    for (let x = cx - r; x <= cx + r; x += 1.5) for (let z = cz - r; z <= K.stair.z0 - 1.5; z += 1.5) {
      if (Math.hypot(x - cx, z - cz) > r - 0.6 || !physics.isFree({ min: { x: x - 0.4, y: h(x, z) + 0.4, z: z - 0.4 }, max: { x: x + 0.4, y: h(x, z) + 1.8, z: z + 0.4 } })) continue;
      const at = ground(x, z), sim = new Sim(level);
      const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: 0 } }) as unknown as Held;
      spawn(sim, [ARCHER]);
      const she = foe(sim, ARCHER), aim = (press: Action[]): InputState => {
        const f = chestOf(p), q = chestOf(she), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z), u = { x: d.x / l, y: d.y / l, z: d.z / l }, i = scriptedInput([], press, [], yawOf(u));
        i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(u.y);
        return i;
      };
      let [thrown, hits] = [0, 0];
      sim.events.on('hit', (e) => { if (e.targetId === ARCHER) hits++; });
      /** his shurikens: whence, her chest as each left his hand, where it was last, and what it stuck in (undefined: in nothing) */
      const flown = new Map<number, { from: Vec3; chest: Vec3; last: Vec3; ate?: Solid | null; reached: boolean }>();
      sim.events.on('throw', (e) => { if (e.ownerId === p.id) flown.set(e.projectileId, { from: { ...e.pos }, chest: chestOf(she), last: { ...e.pos }, reached: false }); });
      sim.events.on('projectileImpact', (e) => {
        const f = flown.get(e.projectileId);
        if (!f) return;
        const { pos: q, normal: m } = e, by = (s: number): Vec3 => ({ x: q.x + m.x * s, y: q.y + m.y * s, z: q.z + m.z * s });
        f.last = { ...q };
        if (e.onEntity) f.reached = true;
        else f.ate = physics.raycast(by(0.05), by(-0.05))?.solid ?? null;
      });
      for (let i = 0; i < 20; i++) { hold(p, at); sim.step(aim([]), FIXED_DT); }
      for (let i = 0; i < secs(4) && she.alive(); i++) {
        const now = i % secs(0.6) === 0 && thrown < 3;
        if (now) thrown++;
        hold(p, at);
        sim.step(aim(now ? ['throw'] : []), FIXED_DT);
        for (const q of sim.projectiles) { const f = flown.get(q.id); if (f && f.ate === undefined) f.last = { ...q.view().pos }; }
      }
      n++;
      if (!she.alive()) killed++;
      const missed = [...flown.values()].filter((f) => !f.reached), said = missed.map((f) => ({ ...judge(at, f.from, f.chest), end: `${f.ate === undefined ? 'in the air' : nameOf(f.ate)} ${at3(f.last)}` }));
      if (!hits) fail.push(`(${x.toFixed(1)}, ${z.toFixed(1)}) ${hits} hits, the others ended at ${[...new Set(said.map((q) => q.end))].join(' and ') || 'nothing: none missed'}`);
      const bad = said.filter((q) => q.fault);
      if (bad.length) faults.push(`${at3(at)}: ${[...new Set(bad.map((q) => q.text))].join('; ')}`);
      // (a place counts once under each reason)
      else for (const t of new Set(said.length ? said.map((q) => q.text) : [`${flown.size} thrown, all reached her`])) why.set(t, (why.get(t) ?? 0) + 1);
    }
    console.log(`WATCH shurikens: one of three reaches her from ${n - fail.length} of ${n} places (three bring her down from ${killed}); not from ${fail.join(', ') || 'none'} | he sees why: ${[...why].map(([t, c]) => `${t} ${c}`).join(', ') || 'none'} | FAULTS, he sees her and not what is in the way: ${faults.length}${faults.length ? `: ${faults.join(' | ')}` : ''}`);
    expect(n).toBeGreaterThan(12);
    // (soft: neither of the two hides the other)
    expect.soft(faults, 'he sees her chest, and not what eats the throw').toEqual([]);
    expect((n - fail.length) / n).toBeGreaterThanOrEqual(0.7);
  }, 300_000);

  // THE ROOF IS A PLACE TO STAND (the user, 2026-12-23: "theres no reason for this imo, we can make it a standing platform")
  const deck = roof[0], up = deck.max.y;
  it('her roof carries him: set down on it at 13 places, he stands there 3 s later', () => {
    const off: string[] = [];
    for (let k = 0; k < 13; k++) {
      // (the middle, then two rings of six out to the edges)
      const r = k === 0 ? 0 : k < 7 ? 0.7 : 1.4, a = k * 1.047, x = mid.x + Math.sin(a) * r, z = mid.z + Math.cos(a) * r, sim = new Sim(level), p = createPlayer({ spawn: { x, y: up + 1.2, z }, yaw: a });
      sim.add(p);
      for (let t = 0; t < secs(3); t++) sim.step(emptyInput(), FIXED_DT);
      if (Math.abs(p.pos.y - up) > 0.03 || Math.hypot(p.pos.x - x, p.pos.z - z) > 0.3) off.push(`from (${x.toFixed(1)}, ${z.toFixed(1)}): at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
    }
    expect(off).toEqual([]);
  }, 120_000);

  it.runIf(STEPS)('and he walks up there without a jump: her stair, the landing, the second flight, the place to turn, the roof; and down again', () => {
    const q = K.steps, side = (floor.max.z + q.z1) / 2, way: [number, number][] = [[K.stair.x0 - 1, mid.z], [59.2, mid.z], [59, side], [62.9, side], [63.2, -67.4], [mid.x, -67.4]];
    for (const line of [way, [...way].reverse()]) {
      const [x, z] = line[0], from = ground(x, z), sim = new Sim(level), p = createPlayer({ spawn: { x, y: line === way ? from.y : up + 0.01, z }, yaw: 0 });
      sim.add(p);
      let k = 1;
      for (let t = 0; t < 25 && k < line.length; t += FIXED_DT) {
        sim.step(inp({ yaw: Math.atan2(line[k][0] - p.pos.x, line[k][1] - p.pos.z), down: ['forward'] }), FIXED_DT);
        if (Math.hypot(line[k][0] - p.pos.x, line[k][1] - p.pos.z) < 0.3) k++;
      }
      expect(k, `stuck at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), on his way to ${line[Math.min(k, line.length - 1)]}`).toBe(line.length);
      expect(p.pos.y).toBeCloseTo(line === way ? up : h(p.pos.x, p.pos.z), 1);
    }
  }, 120_000);

  it('he gets up there by himself, from her stair', () => {
    const z = (K.stair.z0 + K.stair.z1) / 2, ways: string[] = [];
    let tries = 0;
    for (const x of [56.5, 57, 57.5, 58, 58.5, 59]) for (const second of [0.2, 0.3, 0.4]) for (const on of [0, 0.15, 0.3, 0.45]) {
      const tread = Math.max(...level.solids.filter((q) => q.tag === 'camp-watch-stair' && x >= q.box.min.x && x <= q.box.max.x).map((q) => q.box.max.y)), sim = new Sim(level), p = createPlayer({ spawn: { x, y: tread + 0.02, z }, yaw: Math.PI / 2 });
      sim.add(p);
      tries++;
      for (let i = 0; i < 10; i++) sim.step(emptyInput(), FIXED_DT);
      for (let i = 0; i < secs(2.5); i++) {
        const t = i * FIXED_DT, press = i === 0 || i === secs(second);
        sim.step(inp({ yaw: Math.PI / 2, down: [...(t >= on && p.pos.x < mid.x ? ['forward' as Action] : []), ...(t < 0.6 ? ['jump' as Action] : [])], pressed: press ? ['jump'] : [] }), FIXED_DT);
      }
      if (Math.abs(p.pos.y - up) < 0.03) ways.push(`x ${x}, second jump at ${second} s, forward from ${on} s`);
    }
    console.log(`WATCH onto the roof from the stair: ${ways.length} of ${tries} tries, first ${ways[0] ?? 'none'}`);
    expect(ways.length).toBeGreaterThan(0);
  }, 300_000);

  /** The real player off the roof (or from the floor's front edge), sprinting towards `yaw`, with everything he has: jump, double jump, dash, wall kicks, spin, drop attack and, given
   *  it, two Phase steps in the air. `each` sees him after every step */
  const flight = (n: number, yaw: number, each: (p: Held, how: string) => void, archer = true, o: { level?: Level; how?: string; stepped?: () => void } = {}) => {
    const HOWS = ['jump', 'double jump', 'double jump and dash', 'dash, then double jump', 'wall kicks', 'wall kicks and dash', 'drop attack', 'spin', 'off her head', 'Phase', 'Phase and everything'] as const;
    const rng = new Rng(7001 + n), how: string = o.how ?? HOWS[n % HOWS.length], spot = o.how ? (STEPS && n % 4 === 2 ? 'steps' : 'roof') : (['roof', 'roof', STEPS ? 'steps' : 'roof', 'floor'] as const)[Math.floor(n / HOWS.length) % 4], on = o.level ?? level, sim = new Sim(on), phase = how.startsWith('Phase');
    const back = rng.range(0.3, 2.6), side = rng.range(-1.2, 1.2), dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
    // (as far back on the roof as there is room, so that he leaves its edge at speed)
    const x = Math.max(deck.min.x + 0.2, Math.min(deck.max.x - 0.2, mid.x - dir.x * (back - 1.4) + dir.z * side)), z = Math.max(deck.min.z + 0.2, Math.min(deck.max.z - 0.2, mid.z - dir.z * (back - 1.4) - dir.x * side));
    // (from the place to turn at the head of the second flight, or a tread or two under it)
    const sx = rng.range(61.2, K.steps.x1 - 0.35), sz = rng.range(floor.max.z + 0.35, K.steps.z1 - 0.35);
    const at: Vec3 = spot === 'roof' ? { x, y: up + 0.01, z } : spot === 'steps' ? { x: sx, y: Math.max(...level.solids.filter((q) => q.tag === 'camp-watch-steps' && sx >= q.box.min.x && sx <= q.box.max.x && sz >= q.box.min.z && sz <= q.box.max.z).map((q) => q.box.max.y)) + 0.01, z: sz } : { x: rng.range(floor.min.x + 0.4, floor.max.x - 0.4), y: mid.y + 0.01, z: rng.range(floor.min.z + 0.4, floor.min.z + 0.9) };
    const p = components.createPlayer(sim, { ...on, spawns: { ...on.spawns, player: at, playerYaw: yaw } }) as unknown as Held & { grantAbility(a: string): void; view(): { grounded?: boolean } };
    // (a real step: the game says it took it, `to` with it, and he was in the air)
    sim.events.on('abilityUsed', (e) => { if (e.id === 'phase' && (e as { to?: Vec3 }).to && !p.view().grounded) o.stepped?.(); });
    if (phase) p.grantAbility('phase');
    if (archer) spawn(sim, [ARCHER]);
    for (let i = 0; i < 10; i++) { hold(p, at); sim.step(emptyInput(), FIXED_DT); }
    const go = Math.round(rng.range(0, 14)), two = go + Math.round(rng.range(10, 34)), dash = how === 'dash, then double jump' ? go + Math.round(rng.range(4, 9)) : two + Math.round(rng.range(2, 22)), beat = Math.round(rng.range(9, 20));
    const kicks = how.startsWith('wall') || how === 'off her head' || how === 'Phase and everything', dashes = how.includes('dash') || how === 'Phase and everything', spins = how === 'spin' || how === 'Phase and everything';
    const steps = phase ? [two + 4, two + 4 + Math.round(rng.range(31, 44))] : [], spin = [Math.max(0, go - 6), go + Math.round(rng.range(16, 34))];
    for (let i = 0; i < secs(4); i++) {
      const jump = i === go || (how !== 'jump' && i === two) || (kicks && i > two && (i - two) % beat === 0), she = archer ? foe(sim, ARCHER) : null;
      const turn = kicks && how !== 'off her head' && i > two && Math.floor((i - two) / (beat * 2)) % 2 ? Math.PI : 0, held = i >= go && i < go + 70;
      const facing = how === 'off her head' && she && i < two ? Math.atan2(she.pos.x - p.pos.x, she.pos.z - p.pos.z) : yaw + turn;
      p.health.hp = p.health.max;
      sim.step(inp({
        yaw: facing, down: ['forward', 'sprint', ...(held ? ['jump' as Action] : []), ...(spins && i >= spin[0] && i < spin[1] ? ['attack' as Action] : [])],
        pressed: [...(jump ? ['jump' as Action] : []), ...(dashes && i === dash ? ['dodge' as Action] : []), ...(how === 'drop attack' && i === two + 12 ? ['attack' as Action] : []), ...(spins && i === spin[0] ? ['attack' as Action] : []), ...(steps.includes(i) ? ['ability3' as Action] : [])],
        released: spins && i === spin[1] ? ['attack'] : [],
      }), FIXED_DT);
      each(p, `${how}${spot === 'roof' ? ' off the roof' : ` from the ${spot}`}, try ${n}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
    }
  };

  it('from her roof and her floor nobody gets up to the shelf behind it, which leads past the Bandit King, with Phase or without', () => {
    const edge = (x: number) => h(x, -60), best = new Map<string, number>();
    let [least, worst] = [Infinity, ''];
    for (let n = 0; n < 660; n++) flight(n, new Rng(8101 + n).range(-0.7, 0.7), (p, how) => {
      if (Math.abs(p.pos.x - mid.x) > 14 || p.pos.z < floor.min.z - 3) return; // (he has left the tower for the clearing)
      const key = how.split(',')[0];
      best.set(key, Math.max(best.get(key) ?? -Infinity, p.pos.y));
      const under = edge(p.pos.x) - p.pos.y;
      if (under < least) (least = under), (worst = how);
    });
    console.log(`WATCH the shelf: highest feet ${[...best].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}; roof ${up.toFixed(2)}, shelf's edge over the tower ${edge(mid.x).toFixed(2)}; nearest to it ${least.toFixed(2)} m under: ${worst}`);
    expect(least, worst).toBeGreaterThanOrEqual(1);
  }, 1_800_000);

  // THE EXCEPTION BY NAME (`KING_WALL.roofShort`; the Mechanics Lead 61c2228a, 9f8cb650): the wall's last 26 m, 16.25 high, and the two runs before them, 17.5, may be no higher beside the high shelf
  // and are up to 1.45 m short of the 8.2 m rule from this roof. It holds on this row: in flight he never comes near them, or 4 m under the lowest of their tops at the least, nobody gets over, half the tries have Phase and its
  // steps in the air are counted, and the same three moved nearer let him over
  it('nor over the King’s wall or the toll gate: off the roof to the west, with everything he has; and over a wall moved nearer he does get', () => {
    const TRIES = 660, PHASE = ['Phase', 'Phase and everything'], REST = ['double jump', 'double jump and dash', 'dash, then double jump', 'wall kicks', 'wall kicks and dash', 'spin', 'drop attack'];
    /** `tries` at the wall as `on` has it: how many are over, how far west he gets; and of the flight alone, until he first lands, how near its face he comes and how high he still is there (a
     *  man who has landed runs on to the wall's foot, and that is no height he jumped to) */
    const at = (on: Level, tries: number, nearer = 0) => {
      const out = { west: Infinity, worst: '', high: -Infinity, near: '', air: Infinity, last: '', over: 0, steps: 0, phase: 0 };
      for (let n = 0; n < tries; n++) {
        const phase = n % 2 === 1, k = Math.floor(n / 2);
        let [over, left, landed] = [false, false, false];
        if (phase) out.phase++;
        flight(n, -Math.PI / 2 + new Rng(8901 + n).range(-0.6, 0.6), (p, how) => {
          const face = (p.pos.z < -84 ? 28.75 : 24.75) + nearer;
          if (p.pos.x < out.west) (out.west = p.pos.x), (out.worst = how);
          const up0 = (p as unknown as { view(): { grounded?: boolean } }).view().grounded;
          if (!up0 && p.pos.x < deck.min.x - 1) left = true;
          if (left && up0) landed = true;
          if (left && !landed && p.pos.x - face < out.air) (out.air = p.pos.x - face), (out.last = `${how}, ${(p.pos.y - h(p.pos.x, p.pos.z)).toFixed(1)} m over the ground`);
          if (!landed && p.pos.x < face + 2.85 && p.pos.y > out.high) (out.high = p.pos.y), (out.near = how);
          if (p.pos.x < face - 1.5 - 0.35) over = true;
        }, false, { level: on, how: (phase ? PHASE : REST)[k % (phase ? PHASE : REST).length], stepped: () => out.steps++ });
        if (over) out.over++;
      }
      return out;
    };
    const r = at(level, TRIES), top = 16.25;
    console.log(`WATCH at the wall from the roof: ${TRIES} tries, ${r.phase} with Phase, ${r.steps} steps of it really taken in the air | in flight he comes to ${r.air.toFixed(1)} m from its face at the nearest: ${r.last}; ${r.high > -Infinity ? `within 2.5 m of it his feet at most at y ${r.high.toFixed(2)}, ${(top - r.high).toFixed(2)} m under its top: ${r.near}` : 'never within 2.5 m of it'} | over it ${r.over}, farthest west x ${r.west.toFixed(1)}: ${r.worst}`);
    expect(r.over).toBe(0);
    expect(r.west, r.worst).toBeGreaterThan(24.75);
    expect(r.air, 'he left the roof at all').toBeLessThan(33);
    expect(top - r.high, r.near).toBeGreaterThanOrEqual(4);
    expect(r.steps, 'steps in the air').toBeGreaterThan(r.phase);
    // (the control: the same flights at the same wall moved nearer and nearer to the tower, 12 high, which is some 5 m over the ground before it and still a wall, until somebody is over it. Made
    //  lower where it stands it shows nothing: nobody reaches it in flight, and over a top at y 7 he simply runs)
    let gets = 0;
    const text: string[] = [];
    for (const nearer of [5, 10, 15, 20, 24]) {
      const c = at({ ...level, solids: level.solids.map((q) => (q.tag === 'king-wall' && q.box.max.x < 30 && q.box.min.z > -106 ? { ...q, box: { min: { ...q.box.min, x: q.box.min.x + nearer }, max: { ...q.box.max, x: q.box.max.x + nearer, y: 12 } } } : q)) }, 220, nearer);
      text.push(`${nearer} m nearer: ${c.over} of 220 (in flight ${c.air.toFixed(1)} m off at the nearest)`);
      if (c.over) { gets = nearer; break; }
    }
    console.log(`WATCH the wall moved nearer in the test, 12 high, over it ${text.join(', ')}`);
    expect(gets, 'no wall is near enough: this row shows nothing').toBeGreaterThan(0);
  }, 3_600_000);

  // (the kill from above wants his feet 0.6 m over her head, and the roof is 0.5 m over it: he jumps off, turns in the air and strikes)
  it('she can be had from her roof: he jumps off its front edge, turns and strikes on the way down', () => {
    const how = new Map<string, number>();
    let [felled, struck] = [0, 0];
    for (let n = 0; n < 40; n++) {
      const rng = new Rng(9301 + n), sim = new Sim(level), at: Vec3 = { x: 0, y: up + 0.01, z: 0 };
      const her = level.spawns.enemies.find((e) => e.id === ARCHER)!.pos;
      Object.assign(at, { x: her.x + rng.range(-0.8, 0.8), z: floor.min.z + rng.range(0.3, 1) });
      const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: Math.PI } }) as unknown as Held;
      spawn(sim, [ARCHER]);
      const she = foe(sim, ARCHER), wait = Math.round(rng.range(1, 18));
      let hit = false, left = -1;
      sim.events.on('hit', (e) => { if (e.targetId === ARCHER && !hit) { hit = true; how.set(e.kind, (how.get(e.kind) ?? 0) + 1); } });
      for (let i = 0; i < secs(4) && she.alive(); i++) {
        if (left < 0 && p.pos.z < floor.min.z - 0.45) left = i;
        const to = left < 0 ? Math.PI : Math.atan2(she.pos.x - p.pos.x, she.pos.z - p.pos.z), press = left >= 0 && i === left + wait, jump = i === 2;
        sim.step(inp({ yaw: to, down: ['forward', ...(i >= 2 && i < 16 ? ['jump' as Action] : [])], pressed: [...(jump ? ['jump' as Action] : []), ...(press ? ['attack' as Action] : [])] }), FIXED_DT);
        if (press) at.y = p.pos.y - floor.max.y;
      }
      if (hit) struck++;
      if (!she.alive()) felled++;
    }
    console.log(`WATCH from the roof onto her: struck in ${struck} of 40, felled in ${felled}; first blows ${[...how].map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`);
    expect(struck).toBeGreaterThan(0);
  }, 300_000);
});
