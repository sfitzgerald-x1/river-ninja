// HEAD 1 — THE EMPRESS's COURT LIVE ON THE JOURNEY (the lead, for the user's launch): her arena built in its journey frame,
// her front gate opening, seal 2 her back gate onto leg 3. With the game's own debug start (`?at=A2-entry&skip=2`,
// `applyDebugStart`) and the real `GateController`, a skipped Empress leaves her court FULLY WALKABLE — the front gate never
// shuts, no ward rises, seal 2 is open — and the real player walks in through her front gate and out through seal 2 onto
// leg 3's road. Not skipped, she still seals her court: a player who steps in engages her and her front gate goes solid.
import { describe, expect, it } from 'vitest';
import type { BossId, HitResult, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../game/debugStart';
import { createArcher } from '../../mechanics/archer';
import { createBandit, createBanditKing } from '../../mechanics/bandit';
import { createShogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createDragonEmpress } from '../../mechanics/empress';
import { createNinja } from '../../mechanics/enemies';
import { createHeavy } from '../../mechanics/heavy';
import { createPhantom } from '../../mechanics/phantom';
import { createPlayer } from '../../mechanics/player';
import { createHollowRonin } from '../../mechanics/ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../../mechanics/shared/enemy';
import { driveRoute } from '../../poc/world/routeDriver';
import { reachClosure } from './closure';
import { LINE_TOP_MARGIN, lipContain } from '../airReach';
import { buildJourney, JOURNEY_PARTS } from './journey';
import { buildAscent } from './build';
import type { Box3 } from '../../core/math';

const T = { timeout: 1_200_000 };
const byBoss = (bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory => (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);

/** A live world on `level`: the real player (unhittable: he walks on through anything), every enemy, the GateController. */
function live(level: Level, swing = false) {
  const sim = new Sim(level);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false });
  sim.add(player);
  (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
  player.receiveHit = (): HitResult => ({ applied: false, damage: 0, killed: false });
  const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
  const shogun = byBoss({ hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const gates = new GateController(sim, swing ? { swing: true } : undefined); // (swing: as the game runs it — the sealInside walks)
  const engaged: number[] = [];
  sim.events.on('bossEngaged', (e) => engaged.push(e.fortId));
  return { sim, player, gates, engaged };
}

describe("the journey, HEAD 1: the Empress's court live", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: skip=2 — her court fully walkable, in by the front gate and out by seal 2 onto leg 3`, T, () => {
      const level = buildJourney(seed);
      const P = JOURNEY_PARTS.get(level)!;
      const f = level.forts.find((q) => q.id === 2)!;
      expect(f.gate && f.seal?.length && (f as { wards?: unknown[] }).wards?.length).toBeTruthy();
      const seal = f.seal![f.seal!.length - 1];
      const probe = new Sim(level).physics;
      const sec = resolveDebugStart(new URLSearchParams('at=A2-entry&skip=2'), level, probe as never)!;
      expect(sec).toBeTruthy();
      applyDebugStart(level, sec);
      expect(level.spawns.enemies.filter((e) => e.boss === 'banditKing' || e.boss === 'dragonEmpress')).toEqual([]);
      expect(f.seal).toBeUndefined();
      const { sim, player, gates, engaged } = live(level);
      const g = f.gate!;
      const gx = (g.min.x + g.max.x) / 2;
      const sx = (seal.min.x + seal.max.x) / 2;
      const road3 = P.legs[1].checks.road.filter((q) => q.z > seal.max.z + 3).slice(0, 3).map((q) => ({ x: q.x, z: q.z }));
      // out by her north opening, on the thousand-gates road (it leaves her court at its north wall and runs through seal 2)
      const tg = (level.paths ?? []).find((p) => p.id === 'thousand-gates')!.points.filter((q) => q.z < seal.max.z + 10).map((q) => ({ x: q.x, z: q.z }));
      const route = [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 3 }, { x: tg[0].x, z: tg[0].z - 4 }, ...tg, { x: sx, z: seal.max.z + 2 }, ...road3];
      let shut = false, warded = false;
      const orig = sim.step.bind(sim);
      (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); shut ||= gates.isClosed(2) || gates.isClosing(2); warded ||= gates.isWarded(2); return r; };
      const r = driveRoute(sim, player, route, { legTimeout: 40 });
      console.log(`journey A2 skip=2, seed ${seed}: ${r.legs}/${route.length - 1} legs, failure ${r.failure}; at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)}); engaged ${engaged.join(',') || 'none'}; gate shut ${shut}, warded ${warded}`);
      expect(r.failure).toBeNull();
      expect(player.pos.z).toBeGreaterThan(seal.max.z + 2);
      expect(engaged.includes(2)).toBe(false);
      expect(shut).toBe(false);
      expect(warded).toBe(false);
    });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: NO WAY ROUND HER COURT — before her fight (her court off limits: stepping in engages her; seals shut), the closure from her approach reaches nothing in the west strip north of her court, nothing past seal 2 and nothing on leg 3`, T, () => {
      const level = buildJourney(seed);
      const f = level.forts.find((q) => q.id === 2)!;
      const g = f.gate!;
      const gc = { x: (g.min.x + g.max.x) / 2, z: (g.min.z + g.max.z) / 2 };
      // the road before her gate, 10–40 m out
      const road = (level.paths ?? []).flatMap((p) => p.points).filter((q) => q.z < g.min.z - 1 && Math.hypot(q.x - gc.x, q.z - gc.z) > 10 && Math.hypot(q.x - gc.x, q.z - gc.z) < 40);
      expect(road.length).toBeGreaterThan(0);
      // BEFORE her fight (her gate open, no wards), the way ROUND her court: her court itself is off limits — stepping into it
      // engages her and shuts her in — so its box stands as a block, the seals shut as the game holds them
      const B = f.bounds;
      const courtBlock = { min: { x: B.min.x, y: B.min.y - 5, z: B.min.z }, max: { x: B.max.x, y: B.max.y + 60, z: B.max.z } };
      const cl = reachClosure(level, { x0: gc.x - 70, z0: g.min.z - 60, x1: gc.x + 70, z1: g.min.z + 90 }, road.map((q) => ({ x: q.x, z: q.z, y: q.y })), [courtBlock, ...(f.seal ?? [])]);
      // (the lead's ruling: the WEST strip north of her court — closed by the rims and the strip wall — and, everywhere,
      // nothing past seal 2 and nothing on leg 3's ground: its roads past the seal, and everything north of her fall; the
      // river's east bank is the river's dead end, proven by the motor, not walled)
      const north = f.bounds.max.z + 0.5;
      const seal = f.seal![f.seal!.length - 1];
      // her fall (the river's dead end on her east bank): nothing north of its lip higher than its foot + 4.5 m (the falls'
      // rule on a line); the basin at its foot is the bank's end, walked back from
      const fall = ((level as { falls?: { lip: { x: number; y: number; z: number }; foot: { x: number; y: number; z: number } }[] }).falls ?? []).find((q) => q.lip.x > gc.x && q.lip.x < gc.x + 100 && q.lip.z > f.bounds.max.z && q.lip.z < f.bounds.max.z + 60)!;
      expect(fall).toBeTruthy();
      const leg3 = (level.paths ?? []).filter((p) => p.id === 'thousand-gates' || p.leg === 3).flatMap((p) => p.points.filter((q) => q.z > seal.max.z));
      const onLeg3 = (n: { x: number; z: number }) => leg3.some((q) => Math.hypot(q.x - n.x, q.z - n.z) <= 3);
      const reached = cl.nodes.filter((n, i) => cl.reached[i]);
      const west = reached.filter((n) => n.z > north && n.x > -45 && n.x < -3);
      const past = reached.filter((n) => (n.z > seal.max.z && onLeg3(n)) || (n.z > fall.lip.z && n.y > fall.foot.y + 4.5 && Math.abs(n.x - gc.x) < 90));
      const show = (ns: typeof reached) => ns.slice(0, 4).map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})`).join(' ') + (ns.length ? ' via ' + cl.chain(cl.nodes.indexOf(ns[0])).slice(0, 300) : '');
      console.log(`journey A2 way round, seed ${seed}: west strip ${west.length} ${show(west)}; past seal 2 / on leg 3 ${past.length} ${show(past)}`);
      expect(west.length).toBe(0);
      expect(past.length).toBe(0);
    });

  // (the Shogun's hall's skip cases are journeyA4.test's now: his hall is live — HEAD 3)
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: her front gate's protected tops (gatehouse, palace crowns and towers) stand ≥ 1.5 m of lip slack above everything her approach reaches within 30 m`, T, () => {
      const level = buildJourney(seed);
      const f = level.forts.find((q) => q.id === 2)!;
      const g = f.gate!;
      const gc = { x: (g.min.x + g.max.x) / 2, z: (g.min.z + g.max.z) / 2 };
      const tops = level.solids.filter((s) => /^(gatehouse|palace-crown|palace-tower)/.test(s.tag ?? '') && Math.hypot(Math.max(s.box.min.x - gc.x, 0, gc.x - s.box.max.x), Math.max(s.box.min.z - gc.z, 0, gc.z - s.box.max.z)) < 30);
      expect(tops.length).toBeGreaterThan(0);
      const road = (level.paths ?? []).flatMap((p) => p.points).filter((q) => q.z < g.min.z - 1 && Math.hypot(q.x - gc.x, q.z - gc.z) > 10 && Math.hypot(q.x - gc.x, q.z - gc.z) < 40);
      const B = f.bounds;
      const courtBlock = { min: { x: B.min.x, y: B.min.y - 5, z: B.min.z }, max: { x: B.max.x, y: B.max.y + 60, z: B.max.z } };
      const cl = reachClosure(level, { x0: gc.x - 70, z0: g.min.z - 60, x1: gc.x + 70, z1: g.min.z + 40 }, road.map((q) => ({ x: q.x, z: q.z, y: q.y })), [courtBlock, ...(f.seal ?? [])]);
      let tight = Infinity, at = '';
      cl.nodes.forEach((n, i) => {
        if (!cl.reached[i] || Math.hypot(n.x - gc.x, n.z - gc.z) > 30 || (n.solid && tops.some((t) => t.id === n.solid!.id))) return;
        for (const t of tops) {
          const d = Math.hypot(Math.max(t.box.min.x - n.x, 0, n.x - t.box.max.x), Math.max(t.box.min.z - n.z, 0, n.z - t.box.max.z));
          const need = lipContain(d, false); // (ruling (a): the shared lip or the fixture where larger; leg 2: no Phase)
          if (!Number.isFinite(need)) continue;
          const sl = t.box.max.y - (n.y + need + LINE_TOP_MARGIN);
          if (sl < tight) { tight = sl; at = `${t.tag} ${t.id} top ${t.box.max.y.toFixed(1)} from (${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ' ' + n.solid.tag : ''} at ${d.toFixed(1)} m`; }
        }
      });
      console.log(`journey A2 front gate, seed ${seed}: ${tops.length} protected tops; tightest lip slack ${tight.toFixed(2)} — ${at}`);
      expect(tight).toBeGreaterThanOrEqual(1.5);
    });

  for (const [lname, build] of [['today', (sd: number) => buildAscent(sd)], ['the journey', (sd: number) => buildJourney(sd)]] as const)
    it(`${lname}: her \`sealInside\` is her fort's footprint (her walls' OUTER faces; the north at her bounds' edge) — contains her courtyard, overlaps no fire wall, each fire wall touching it; with the real controller a player in the band inside her west wall, or ON her west wall's top, after she engages gets her gate closed and her fire walls up`, T, () => {
      const level = build(1);
      const f = level.forts.find((q) => q.id === 2)!;
      const S = f.sealInside!;
      expect(S).toBeTruthy();
      const C = f.courtyard, B = f.bounds;
      expect([S.min.x - B.min.x, S.max.x - B.max.x, S.min.z - B.min.z, S.max.z - B.max.z]).toEqual([0, 0, 0, 0]);
      expect(S.min.x <= C.min.x && S.max.x >= C.max.x && S.min.z <= C.min.z && S.max.z >= C.max.z).toBe(true);
      const wards = (f as { wards?: Box3[] }).wards ?? [];
      expect(wards.filter((w) => w.min.x < S.max.x - 1e-6 && w.max.x > S.min.x + 1e-6 && w.min.z < S.max.z - 1e-6 && w.max.z > S.min.z + 1e-6 && w.min.y < S.max.y && w.max.y > S.min.y)).toEqual([]);
      // its west, east and south faces are her walls' OUTER faces (her wall tops lie inside it); the fire walls stand
      // outside it, the west, east, south and north ones each touching it face to face
      const walls = level.solids.filter((s) => s.tag === 'temple-wall' && s.box.min.x >= B.min.x - 1e-6 && s.box.max.x <= B.max.x + 1e-6 && s.box.min.z >= B.min.z - 1e-6 && s.box.max.z <= B.max.z + 1e-6);
      expect(walls.some((w) => Math.abs(w.box.min.x - S.min.x) < 1e-6)).toBe(true);
      expect(walls.some((w) => Math.abs(w.box.max.x - S.max.x) < 1e-6)).toBe(true);
      expect(walls.some((w) => Math.abs(w.box.min.z - S.min.z) < 1e-6)).toBe(true);
      expect(wards.some((w) => Math.abs(w.max.x - S.min.x) < 1e-6)).toBe(true);
      expect(wards.some((w) => Math.abs(w.min.x - S.max.x) < 1e-6)).toBe(true);
      expect(wards.some((w) => Math.abs(w.max.z - S.min.z) < 1e-6)).toBe(true);
      expect(wards.some((w) => Math.abs(w.min.z - S.max.z) < 1e-6)).toBe(true);
      if (lname !== 'the journey') return;
      // the real controller: in by her gate; the moment she engages (her gate's swing beginning) he is put where the case
      // says — in the band inside her west wall, or standing ON her west wall's top — so he is outside her courtyard when
      // the swing ends and re-checks. `box`: 'mine' (as built), 'inner' (the old inner-face box: the control for the wall
      // top), 'none' (the box removed: the control for the band)
      const westWall = walls.filter((w) => Math.abs(w.box.min.x - S.min.x) < 1e-6 && w.box.min.z <= C.min.z + 1.5 && w.box.max.z >= C.min.z + 1.5)[0];
      expect(westWall).toBeTruthy();
      const walk = (box: 'mine' | 'inner' | 'none', where: 'band' | 'walltop' | 'walltopMid') => {
        const lv = build(1);
        const ff = lv.forts.find((q) => q.id === 2)!;
        if (box === 'none') delete (ff as { sealInside?: Box3 }).sealInside;
        if (box === 'inner') ff.sealInside = { min: { ...S.min, x: S.min.x + 0.5, z: S.min.z + 0.5 }, max: { ...S.max, x: S.max.x - 0.5 } };
        applyDebugStart(lv, resolveDebugStart(new URLSearchParams('at=A2-entry'), lv, new Sim(lv).physics as never)!);
        const { sim, player, gates } = live(lv, true); // (the game's swing controller: the gate re-checks where he stands as its swing ends)
        const g = ff.gate!;
        const gx = (g.min.x + g.max.x) / 2;
        const engagedAt: number[] = [];
        sim.events.on('bossEngaged', (e) => engagedAt.push(e.fortId));
        // (each move under her 6 m respawn-jump threshold, as a real climb: into the band first, then — the next tick — up
        // onto the wall's top beside it)
        const zb = C.min.z + 1.5;
        const band = { x: S.min.x + 0.5 + 0.7, z: zb };
        // ON the wall's top: 'walltop' at its inner edge (centre 0.08 m in from it: the body, r 0.35, clear of the fire wall's
        // plane 0.4 m outside — inside her new box, outside the old inner-face box); 'walltopMid' at its middle (the body
        // overlaps the fire wall's plane: the controller never makes a ward solid on a body — the gate nudge walks him off it)
        const top = { x: where === 'walltopMid' ? (westWall.box.min.x + westWall.box.max.x) / 2 : westWall.box.max.x - 0.08, y: westWall.box.max.y + 0.02, z: zb };
        let stage = 0;
        let moved = false;
        // (the moves stay under her 6 m respawn-jump threshold: from where he stands when she engages, along the band's line
        // to the band in ≤ 5 m steps, one per tick — her gate is centred on the journey, ~15 m from her west wall)
        const hops: { x: number; z: number }[] = [];
        const orig = sim.step.bind(sim);
        (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => {
          const r = orig(i as never, d);
          const m = (player as unknown as { motor: { pos: { x: number; y: number; z: number }; vel?: { x: number; y: number; z: number } } }).motor;
          if (stage === 0 && engagedAt.includes(2)) {
            stage = 0.5;
            const n = Math.max(1, Math.ceil(Math.hypot(band.x - m.pos.x, band.z - m.pos.z) / 5));
            for (let k = 1; k <= n; k++) hops.push({ x: m.pos.x + ((band.x - m.pos.x) * k) / n, z: m.pos.z + ((band.z - m.pos.z) * k) / n });
          }
          if (stage === 0.5 && hops.length) {
            const h = hops.shift()!;
            Object.assign(m.pos, { x: h.x, z: h.z });
            if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
            if (!hops.length) {
              stage = 1;
              if (where === 'band') moved = true;
            }
          } else if (stage === 1 && where !== 'band') {
            stage = 2;
            moved = true;
            Object.assign(m.pos, top);
            if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
          }
          gates.step();
          return r;
        };
        driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: C.min.z + 3 }], { legTimeout: 40, onStep: () => (moved ? 'moved' : null) });
        const inp = emptyInput();
        let hurt = 0;
        sim.events.on('playerDamaged', (e) => (hurt += e.amount));
        let waited = 0;
        for (let t = 0; t < 8 / FIXED_DT && !gates.isClosed(2); t++) { sim.step(inp, FIXED_DT); waited += FIXED_DT; }
        const inCourt = player.pos.x >= C.min.x && player.pos.x <= C.max.x && player.pos.z >= C.min.z && player.pos.z <= C.max.z;
        const onTop = Math.abs(player.pos.y - westWall.box.max.y) < 0.2 && player.pos.x >= westWall.box.min.x && player.pos.x <= westWall.box.max.x;
        console.log(`journey A2 sealInside [${box}, ${where}]: engaged ${engagedAt.join(',') || 'none'}; player at (${player.pos.x.toFixed(2)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(2)}), in her courtyard ${inCourt}, on the wall top ${onTop}; gate closed ${gates.isClosed(2)}, warded ${gates.isWarded(2)}`);
        // (on her fire wall's plane: the body's footprint (r 0.35) overlapping the west fire wall's box)
        const fw = (ff.wards ?? []).find((w) => w.max.x <= S.min.x + 1e-6 && w.max.z - w.min.z > 10);
        const onPlane = !!fw && player.pos.x - 0.35 < fw.max.x && player.pos.x + 0.35 > fw.min.x && player.pos.z > fw.min.z && player.pos.z < fw.max.z;
        return { inCourt, onTop, onPlane, waited, hurt, closed: gates.isClosed(2), warded: gates.isWarded(2), engaged: engagedAt.includes(2), times: engagedAt.filter((q) => q === 2).length };
      };
      const engagedOnce = (r: { times: number }) => r.times === 1;
      const band = walk('mine', 'band');
      const bandOff = walk('none', 'band');
      const top = walk('mine', 'walltop');
      const topInner = walk('inner', 'walltop');
      const topMid = walk('mine', 'walltopMid');
      expect(band.engaged && bandOff.engaged && top.engaged && topInner.engaged).toBe(true);
      expect(engagedOnce(band) && engagedOnce(top)).toBe(true); // (no reset in between: she held him the whole time)
      expect(band.inCourt || bandOff.inCourt || top.inCourt || topInner.inCourt).toBe(false);
      expect(band.closed && band.warded).toBe(true);
      expect(bandOff.closed).toBe(false);
      expect(top.onTop && top.closed && top.warded).toBe(true); // ON her wall's top: inside — her gate closed, her fire walls up
      expect(topInner.closed).toBe(false); // the control: with the old inner-face box he was "outside" there
      // (a body on the wall top's outer half overlaps the fire wall's plane. Before the gate nudge the swing waited there —
      // gate open, she engaged once — the controller's never-solid-on-a-body rule. WITH THE GATE NUDGE (#403) he is walked
      // inward off the line: she engages once, and within the class A / B bound (≤ 6 s) her gate closes with her fire walls
      // up, he no longer stands on the fire wall's plane, and he takes no damage)
      expect(engagedOnce(topMid)).toBe(true);
      expect(topMid.closed && topMid.warded).toBe(true);
      expect(topMid.waited).toBeLessThanOrEqual(6);
      expect(topMid.onPlane).toBe(false);
      expect(topMid.hurt).toBe(0);
    });

  it('seed 1: NOT skipped, she still seals her court — a player who steps in engages her and her front gate goes solid', T, () => {
    const level = buildJourney(1);
    const f = level.forts.find((q) => q.id === 2)!;
    const probe = new Sim(level).physics;
    applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=A2-entry'), level, probe as never)!);
    const { sim, player, gates, engaged } = live(level);
    const g = f.gate!;
    const gx = (g.min.x + g.max.x) / 2;
    const c = f.courtyard;
    const route = [{ x: player.pos.x, z: player.pos.z }, { x: gx, z: g.min.z - 2 }, { x: gx, z: g.max.z + 3 }, { x: (c.min.x + c.max.x) / 2, z: c.min.z + 6 }];
    const orig = sim.step.bind(sim);
    (sim as unknown as { step: (i: unknown, d: number) => unknown }).step = (i, d) => { const r = orig(i as never, d); gates.step(); return r; };
    driveRoute(sim, player, route, { legTimeout: 40 });
    const inp = emptyInput();
    for (let t = 0; t < 8 / FIXED_DT && !gates.isClosed(2); t++) sim.step(inp, FIXED_DT);
    console.log(`journey A2 not skipped: engaged ${engaged.join(',') || 'none'}; gate closed ${gates.isClosed(2)}, warded ${gates.isWarded(2)}; player at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)})`);
    expect(engaged.includes(2)).toBe(true);
    expect(gates.isClosed(2)).toBe(true);
  });
});
