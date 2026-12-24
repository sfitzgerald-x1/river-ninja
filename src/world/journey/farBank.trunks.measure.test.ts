// MEASURE ONLY (FBT=1), the Mechanics Lead's conditions for the far bank's slide-off trunks beside the Empress's line (the cliff at
// the bank's south end): no way up from its foot, and a body dropped on a trunk top comes down on the bank's side.
import { it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { FAR_BANK_ON } from './farBank';
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
it.runIf(ENV.FBT === '1')('trunks beside the line', () => {
  FAR_BANK_ON.on = false;
  const off = buildJourney(1);
  FAR_BANK_ON.on = true;
  const on = buildJourney(1);
  const ph = new Sim(on).physics;
  const trunks = on.solids.slice(off.solids.length).map((s) => ({ s, x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 }));
  // (the line: the nearest place whose ground is the foot's, < 35 m)
  const foot = (x: number, z: number) => {
    let b: { d: number; x: number; z: number } | null = null;
    for (let dx = -14; dx <= 14; dx++) for (let dz = -14; dz <= 14; dz++) if (ph.terrainHeight(x + dx, z + dz) < 35) { const d = Math.hypot(dx, dz); if (!b || d < b.d) b = { d, x: x + dx, z: z + dz }; }
    return b;
  };
  const near = trunks.map((t) => ({ ...t, f: foot(t.x, t.z) })).filter((t) => t.f && t.f.d <= 8.5).sort((a, b) => a.f!.d - b.f!.d); // (every trunk within 6 m of the line, with room to spare: the foot is ~1-2 m past it)
  console.log('TRUNKS nearest the cliff:', near.map((t) => `(${t.x.toFixed(1)}, ${t.z.toFixed(1)}) ${t.f!.d.toFixed(1)} m from its foot`).join(' | '));
  const N = Number(ENV.FBT_N ?? 500);
  const climb = (L: Level, t: (typeof near)[number], seed: number) => {
    const rng = new Rng(seed * 7919 + 3);
    const away = Math.atan2(t.f!.x - t.x, t.f!.z - t.z);
    const back = rng.range(1, 9);
    const x = t.f!.x + Math.sin(away) * back + rng.range(-2, 2);
    const z = t.f!.z + Math.cos(away) * back + rng.range(-2, 2);
    const sim = new Sim(L);
    if (sim.physics.terrainHeight(x, z) > 36) return null;
    const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: away + Math.PI });
    sim.add(p);
    let top = p.pos.y;
    let yaw = away + Math.PI;
    for (let i = 0; i < 60 * 9; i++) {
      if (i % 12 === 0) yaw = Math.atan2(t.x - p.pos.x, t.z - p.pos.z) + rng.range(-1.1, 1.1);
      const pressed: Action[] = [];
      if (rng.chance(0.09)) pressed.push('jump');
      if (rng.chance(0.03)) pressed.push('dodge');
      if (rng.chance(0.04)) pressed.push('attack');
      sim.step(inp({ yaw, down: ['forward', 'sprint', 'jump', ...pressed.filter((a) => a === 'attack')], pressed }), FIXED_DT);
      top = Math.max(top, p.pos.y);
      if (p.pos.y > 40.5 && p.motor.grounded) return { up: true, top };
    }
    return { up: false, top };
  };
  for (const t of near.slice(0, 3)) {
    const r = (L: Level) => { let up = 0; let n = 0; let top = 0; for (let k = 1; k <= N; k++) { const q = climb(L, t, k); if (!q) continue; n++; if (q.up) up++; top = Math.max(top, q.top); } return `${up} up of ${n}, highest feet ${top.toFixed(1)} m`; };
    console.log(`CLIMB at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}): without the trees ${r(off)}; with ${r(on)}`);
  }
  // DROPS by the Lead's rule (2026-12-22): from 0.9 m or more over the top, a real touch of it, the unspent air jump 0-12 ticks after
  let drops = 0; let touched = 0; let over = 0; let overStill = 0; let rested = 0; let highest = 0; const fell: string[] = [];
  for (const t of near) {
    const f = Math.atan2(t.f!.x - t.x, t.f!.z - t.z);
    for (let k = 0; k < 28; k++) {
      const jumpAt = k < 2 ? -1 : (k - 2) % 13; // (the first two press nothing)
      const sim = new Sim(on);
      const rng = new Rng(k * 31 + 5);
      const topY = t.s.box.max.y;
      const p = createPlayer({ spawn: { x: t.x + rng.range(-0.15, 0.15), y: topY + rng.range(0.9, 2.4), z: t.z + rng.range(-0.15, 0.15) }, yaw: f, autoRespawn: false });
      sim.add(p);
      let touch = -1; let rest = 0; let top = 0;
      const away = k >= 15; // (half jump toward the line, half straight up)
      for (let i = 0; i < 240; i++) {
        const near0 = Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < 0.9 && p.pos.y < topY + 0.12 && p.pos.y > topY - 0.35;
        if (touch < 0 && near0) touch = i;
        const press = touch >= 0 && jumpAt >= 0 && i === touch + jumpAt;
        sim.step(inp({ yaw: f, down: away && touch >= 0 ? ['forward', 'sprint'] : [], pressed: press ? ['jump'] : [] }), FIXED_DT);
        if (touch >= 0) top = Math.max(top, p.pos.y - (topY - 1.8));
        rest = p.pos.y > topY - 0.3 && Math.hypot(p.vel.x, p.vel.y, p.vel.z) < 0.05 ? rest + 1 : 0;
        if (rest > 30) { rested++; break; }
      }
      drops++; if (touch >= 0) touched++;
      highest = Math.max(highest, top);
      if (p.pos.y < 38.5) { over++; if (!away) overStill++; fell.push(`(${t.x.toFixed(1)}, ${t.z.toFixed(1)}) ${away ? 'sprinting at the line' : jumpAt < 0 ? 'nothing pressed' : 'jump straight up'}`); }
    }
  }
  console.log(`DROPS2 ${near.length} trunks, ${drops} drops from 0.9-2.4 m over the top: touched ${touched}, over the cliff ${over} (${overStill} of them without steering at it), rested on a top ${rested}, highest feet ${highest.toFixed(2)} m over the trunk's ground | ${[...new Set(fell)].slice(0, 8).join('; ')}`);
  // UP THE BANK at the crossing (main's ground): how hard is it?
  for (const [name, plan] of [['runs and hops', 0], ['runs, jump and double jump', 1], ['the same with a dash at the top', 2], ['any keys', 3]] as const) {
    let up = 0; let best = 0; let first = Infinity; const n = plan === 3 ? 400 : 100;
    for (let k = 1; k <= n; k++) {
      const rng = new Rng(k * 7919 + plan);
      const x = rng.range(50, 66);
      const sim = new Sim(on);
      const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, 400).y, z: rng.range(399, 402) }, yaw: 0, autoRespawn: false });
      sim.add(p);
      const at = rng.int(12, 34); const gap = rng.int(8, 26); const dash = rng.int(4, 20);
      for (let i = 0; i < 60 * 6; i++) {
        const c = i % 90; const pressed: Action[] = [];
        if (plan === 0 && c === at) pressed.push('jump');
        if (plan === 1 || plan === 2) { if (c === at || c === at + gap) pressed.push('jump'); if (plan === 2 && c === at + gap + dash) pressed.push('dodge'); }
        if (plan === 3) { if (rng.chance(0.08)) pressed.push('jump'); if (rng.chance(0.03)) pressed.push('dodge'); }
        sim.step(inp({ yaw: plan === 3 ? rng.range(-0.5, 0.5) : 0, down: ['forward', 'sprint', 'jump'], pressed }), FIXED_DT);
        best = Math.max(best, p.pos.y);
        if (p.pos.y > 47.3 && p.pos.z > 407 && p.motor.grounded) { up++; first = Math.min(first, i / 60); break; }
      }
    }
    console.log(`BANK ${name}: up ${up} of ${n} tries of 6 s${up ? `, quickest ${first.toFixed(1)} s` : ''}, highest feet ${best.toFixed(1)} m (the upper level is 47-48 m)`);
  }
}, 7_200_000);
