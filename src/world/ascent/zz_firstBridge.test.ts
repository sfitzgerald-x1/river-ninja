// @ts-nocheck
// PROBE ONLY, THE CROUCHED PLAYER (1.05 m): sneak held too, from the bed, the banks and under the deck; shapes A and B, seed 1 (the bed there is the same on 1 to 3).
// PROBE ONLY: the trap beside the game's first bridge (group 1320): he hangs at the deck's side, off the ground for 2 s, and the game puts him back. Which shape lets him go?
// A as built; B the rails reach down to the deck's underside (tops unchanged); C the rails stand on the deck, 0.3 m further in; D the side closed down into the bed.
// The real player, seeds 1 to 3: from the bed and the banks beside both sides, dropped from above, and from under the deck; forward held in 16 headings, on foot and sprinting.
import { expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { inp } from '../../mechanics/player/testkit';
import { realPlayer } from '../realTries.testkit';
import { buildJourney } from './journey';
const R = BODY_SIZE.player.radius, H = BODY_SIZE.player.height, G = 1320, f2 = (n) => n.toFixed(2), at = (p) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
for (const seed of [1])
  it(`the first bridge's sides, seed ${seed}`, { timeout: 5_400_000 }, () => {
    const L = buildJourney(seed), deck = L.solids.find((s) => s.tag === 'bridge' && s.group === G), D = deck.box, rails = L.solids.filter((s) => s.tag === 'beam' && s.group === G);
    expect(rails.length).toBe(2);
    const cx = (D.min.x + D.max.x) / 2;
    const shape = (of) => ({ ...L, solids: L.solids.map((s) => (rails.includes(s) ? { ...s, box: of(s.box, s.box.max.x < cx ? 1 : -1) } : s)) });
    const V = {
      A: L,
      B: shape((b) => box3(b.min.x, D.min.y, b.min.z, b.max.x, b.max.y, b.max.z)),
      C: shape((b, k) => box3(b.min.x + 0.3 * k, b.min.y, b.min.z, b.max.x + 0.3 * k, b.max.y, b.max.z)),
      D: shape((b) => box3(b.min.x, D.min.y - 4, b.min.z, b.max.x, b.max.y, b.max.z)),
    };
    const near = L.solids.filter((s) => s.box.max.x > D.min.x - 4 && s.box.min.x < D.max.x + 4 && s.box.max.z > D.min.z - 3 && s.box.min.z < D.max.z + 3 && s.box.max.y > 0);
    console.log(`BRIDGE seed ${seed} solids: ${near.map((s) => `${s.tag ?? s.material}${s.group === G ? '*' : ''} x ${f2(s.box.min.x)}…${f2(s.box.max.x)} y ${f2(s.box.min.y)}…${f2(s.box.max.y)} z ${f2(s.box.min.z)}…${f2(s.box.max.z)}`).join('; ')}`);
    const base = new Sim(L).physics;
    for (let z = Math.ceil(D.min.z); z <= D.max.z; z += 2) console.log(`BRIDGE seed ${seed} bed at z ${z}: ${[-1.5, -0.65, -0.35, 0, 0.5, 1.5].map((d) => `x ${f2(D.min.x + d)}: ${f2(base.terrainHeight(D.min.x + d, z))} (${base.terrain.slopeDeg(D.min.x + d, z).toFixed(0)}°)`).join(', ')} | ${[-1.5, -0.5, 0, 0.35, 0.65, 1.5].map((d) => `x ${f2(D.max.x + d)}: ${f2(base.terrainHeight(D.max.x + d, z))} (${base.terrain.slopeDeg(D.max.x + d, z).toFixed(0)}°)`).join(', ')}; water ${f2(base.waterAt(cx, z)?.surfaceY ?? NaN)}`);
    const sum = {};
    for (const [name, lv] of Object.entries(V).filter(([k]) => k === 'A' || k === 'B')) {
      const sim = new Sim(lv), ph = sim.physics, { p } = realPlayer(sim);
      // (the highest ground under his whole body, seen from just under the rail; standing on the bed, not on the bridge)
      const floor = (x, z, ceil) => Math.max(...[-R, 0, R].flatMap((a) => [-R, 0, R].map((b) => ph.groundHeight(x + a, z + b, ceil).y)));
      const body = (q, h = H) => box3(q.x - R + 1e-3, q.y + 1e-3, q.z - R + 1e-3, q.x + R - 1e-3, q.y + h, q.z + R - 1e-3);
      let low = 0; const c = { tries: 0, skipped: 0, back: 0, hang: 0, still: 0, under: 0, crossed: 0 }, cases = [], places = new Map();
      const go = (q, yaw, sprint, what) => {
        if (!ph.isFree(body(q, 1.05))) { c.skipped++; return; }
        p.respawn(q, sim.context(inp(), FIXED_DT));
        const n0 = p.unstuckReturns, h0 = p.hazardReturns; c.tries++;
        let from = { ...p.pos }, air = 0, stood = 0, hung = null, under = false, still = false, pre = null;
        for (let k = 0; k < 300; k++) {
          pre = { ...p.pos, mode: p.body.mode, g: p.body.grounded, h: p.body.bounds().max.y - p.body.bounds().min.y };
          sim.step(inp({ yaw, down: ['forward', 'sneak'], pressed: k === 0 ? ['sneak'] : [], held: { sneak: k * FIXED_DT } }), FIXED_DT);
          if (p.body.bounds().max.y - p.body.bounds().min.y < 1.2) low++;
          if (p.unstuckReturns !== n0 || p.hazardReturns !== h0) { c.back++; hung = { ...pre, back: true }; break; }
          const m = p.pos;
          // the lead's hang, counted by the row itself: off his feet the whole 1.9 s within 0.3 m, not swimming, not holding an edge or climbing on purpose
          const off = !p.body.grounded && !['swim', 'ledgeHang', 'climb', 'mantle'].includes(p.body.mode);
          if (Math.hypot(m.x - from.x, m.y - from.y, m.z - from.z) >= 0.3) { from = { ...m }; air = stood = 0; } else if (off) air++; else { air = 0; stood++; }
          if (m.y < D.max.y && m.x > D.min.x - 0.36 && m.x < D.max.x + 0.36 && m.z > D.min.z && m.z < D.max.z) under = true;
          if (air >= 114 && !hung) { hung = { ...pre }; c.hang++; }
          if (stood >= 114) { still = true; break; }
          if (Math.abs(m.x - cx) > 6.5 || m.z < D.min.z - 3 || m.z > D.max.z + 3) break;
        }
        if (under) c.under++; if (still) c.still++;
        if (hung) {
          const key = `${hung.x < cx ? 'west' : 'east'} z ${Math.round(hung.z)}`; places.set(key, (places.get(key) ?? 0) + 1);
          if (cases.length < 400) cases.push({ what, q, yaw, hung });
        }
      };
      for (const side of [-1, 1]) for (let z = D.min.z + 0.4; z <= D.max.z - 0.4; z += 1) for (const out of [0.36, 0.5, 0.66, 0.9, 1.4, 2.2]) {
        const x = side < 0 ? D.min.x - out : D.max.x + out, low = floor(x, z, D.min.y + 0.2);
        for (let y = 0; y < 16; y++) for (const sprint of [false]) {
          go({ x, y: low + 0.02, z }, (y * Math.PI) / 8, sprint, 'from the ground');
          if (!sprint) go({ x, y: low + 2, z }, (y * Math.PI) / 8, sprint, 'dropped 2 m');
        }
      }
      for (let x = D.min.x + 0.5; x < D.max.x; x += 0.8) for (let z = D.min.z + 0.4; z <= D.max.z - 0.4; z += 1.4) for (let y = 0; y < 16; y++) go({ x, y: floor(x, z, D.min.y - 0.1) + 0.02, z }, (y * Math.PI) / 8, false, 'under the deck');
      // THE CROSSING itself, both ways, five lines, on foot and sprinting: over the deck, never put back
      let bad = 0, cross = 0;
      for (const dir of [1, -1]) for (const off of [-1.4, -0.7, 0, 0.7, 1.4]) for (const sprint of [false, true]) {
        const z = dir > 0 ? D.min.z - 1.5 : D.max.z + 1.5, x = cx + off, n0 = p.unstuckReturns + p.hazardReturns; cross++;
        p.respawn({ x, y: floor(x, z, D.max.y + 1) + 0.02, z }, sim.context(inp(), FIXED_DT));
        let done = false; for (let k = 0; k < 600 && !done; k++) { sim.step(inp({ yaw: dir > 0 ? 0 : Math.PI, down: sprint ? ['forward', 'sprint'] : ['forward'], held: sprint ? { sprint: k * FIXED_DT } : {} }), FIXED_DT); done = dir > 0 ? p.pos.z > D.max.z + 0.5 : p.pos.z < D.min.z - 0.5; }
        if (!done || p.unstuckReturns + p.hazardReturns !== n0) bad++;
      }
      sum[name] = c;
      console.log(`BRIDGE seed ${seed} ${name}: ${c.tries} tries (${c.skipped} starts not free), ${c.under} came under the deck's top at its side or beneath it; ${low} steps really crouched; PUT BACK ${c.back}, hangs 1.9 s ${c.hang}, stands still against something ${c.still}; the crossing ${cross - bad} of ${cross}; places: ${[...places].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => `${k}: ${n}`).join(', ')}`);
      for (const { what, q, yaw, hung } of cases.filter((_, i) => i % Math.max(1, Math.floor(cases.length / 8)) === 0).slice(0, 8)) {
        const b = box3(hung.x - R - 0.06, hung.y - 0.06, hung.z - R - 0.06, hung.x + R + 0.06, hung.y + hung.h + 0.06, hung.z + R + 0.06);
        const hit = lv.solids.filter((s) => s.box.max.x > b.min.x && s.box.min.x < b.max.x && s.box.max.y > b.min.y && s.box.min.y < b.max.y && s.box.max.z > b.min.z && s.box.min.z < b.max.z);
        console.log(`BRIDGE seed ${seed} ${name} case: ${what} ${at(q)}, ${((yaw * 180) / Math.PI).toFixed(0)}°: held at ${at(hung)}, ${hung.mode}, grounded ${hung.g}, body ${f2(hung.h)} m, head at ${f2(hung.y + hung.h)}; ground under his middle ${f2(ph.terrainHeight(hung.x, hung.z))} (${ph.terrain.slopeDeg(hung.x, hung.z).toFixed(0)}°), under his corners ${[-R, R].flatMap((a) => [-R, R].map((d) => f2(ph.terrainHeight(hung.x + a, hung.z + d)))).join(' ')}; touches ${hit.map((s) => `${s.tag} y ${f2(s.box.min.y)}…${f2(s.box.max.y)}`).join(', ') || 'nothing built'}`);
      }
    }
    expect(sum.A.under).toBeGreaterThan(100);
  });
