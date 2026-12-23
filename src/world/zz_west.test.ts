// @ts-nocheck
// SCRATCH, NEVER MERGED: is a crest needed on the shelf WEST of the Bandit King's fort? The real player's aimed tries onto it, without any crest, the campfire
// clearing and the sakura maze as built (the captain, 2026-12-23). He has no Phase before the King. It only prints.
import { it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { CLOSURE_OPTS, reachClosure } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { CAMPFIRE_GROUND_ON } from './campfireGround';
import { CAMPFIRE_ON } from './journey/campfire';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';
import { CHAINS, chainStep, realPlayer } from './realTries.testkit';
import { SAKURA_GROUND_ON } from './sakuraGround';
SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = CAMPFIRE_ON.on = CAMPFIRE_GROUND_ON.on = true;
const TOTAL = 6000;
const f1 = (q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const onShelf = (q) => q.x > -100 && q.x < -46 && q.z > -126 && q.z < -84 && q.y > 13;
const past = (q) => q.x > -46 && q.x < -28 && q.z > -99 && q.z < -90 && q.y < 16;
for (const seed of [1, 4, 5, 11])
  it(`seed ${seed}`, () => {
    const L = buildJourney(seed), hf = new Heightfield(L.terrain), king = L.forts.find((q) => q.id === 1), dom = { x0: -132, z0: -230, x1: 125, z1: -20 };
    CLOSURE_OPTS.phase = 'never';
    const from = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((q) => q.x > dom.x0 && q.x < dom.x1 && q.z > dom.z0 && q.z < -103).map((q) => ({ x: q.x, y: q.y, z: q.z }));
    const c = reachClosure(L, dom, from, [...king.seal]);
    const R = c.nodes.filter((_, i) => c.reached[i]);
    console.log(`WEST seed ${seed}: the reach model, the seal shut: ${R.length} places, on the shelf ${R.filter((n) => !n.solid && onShelf(n)).length}, past the seal ${R.filter(past).length}; campfire's pieces ${L.solids.filter((s) => s.tag === 'well').length} well`);
    // the shelf's own places, by the model's nodes: reached or not
    const goals = c.nodes.filter((n) => !n.solid && onShelf(n)), sq = new Map();
    for (const g of goals) { const k = `${Math.floor(g.x / 2)} ${Math.floor(g.z / 2)}`; const w = sq.get(k); if (!w || g.y < w.y) sq.set(k, g); }
    const G = [...sq.values()];
    const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] }, solids: [...L.solids, ...king.seal.map((box, i) => ({ id: 97000 + i, box, material: 'wood', tag: 'seal' }))] });
    const { p, airSpins } = realPlayer(sim, from[0]);
    let returned = false; sim.events.on('playerReturned', () => (returned = true));
    const stand = (q) => {
      p.respawn({ x: q.x, y: q.y + 0.06, z: q.z }, sim.context(emptyInput(), FIXED_DT)); returned = false;
      for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
      return !returned && p.body.grounded && Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 0.5 && Math.abs(p.pos.y - q.y) < 0.6 && !onShelf(p.pos);
    };
    // THE TAKE-OFFS: what the model reaches outside the shelf (slide-off tops are no place to start from), those with least to climb for their distance; 2 m apart; at most a third on solids' tops
    const cost = [];
    for (const n of R) {
      if (onShelf(n) || n.solid?.slideTop || n.x > -20 || n.x < -115 || n.z < -190) continue;
      let best = Infinity, g0 = null;
      for (const g of G) { const d = Math.hypot(g.x - n.x, g.z - n.z); if (d >= 3 && d <= 42) { const v = g.y - n.y + 0.35 * d; if (v < best) (best = v), (g0 = g); } }
      if (g0) cost.push({ n, best, g0 });
    }
    cost.sort((a, b) => a.best - b.best);
    const S = [];
    for (const q of cost) { if (S.length === 60) break; if (S.every((o) => Math.hypot(o.n.x - q.n.x, o.n.z - q.n.z) > 2) && stand(q.n)) S.push(q); }
    console.log(`WEST seed ${seed}: ${goals.length} places on the shelf, y ${Math.min(...goals.map((g) => g.y)).toFixed(1)} to ${Math.max(...goals.map((g) => g.y)).toFixed(1)}; ${S.length} take-offs, the best: ${S.slice(0, 8).map((q) => `${f1(q.n)}${q.n.solid ? ` on ${q.n.solid.tag ?? q.n.solid.material}` : ''} to ${f1(q.g0)}`).join('; ')}`);
    let tries = 0, stood = 0, hung = 0, back = 0, feet = -Infinity, feetAt = '', near = Infinity, nearAt = ''; const ways = [], lands = [];
    for (let n = 0; n < TOTAL && S.length; n++) {
      const { n: a } = S[n % S.length], round = Math.floor(n / S.length);
      const N = G.map((g) => ({ g, v: g.y - a.y + 0.35 * Math.hypot(g.x - a.x, g.z - a.z), d: Math.hypot(g.x - a.x, g.z - a.z) })).filter((q) => q.d >= 3 && q.d <= 42).sort((q, r) => q.v - r.v);
      const g = N[Math.min(N.length - 1, (round * 7) % 40)].g;
      if (!stand(a)) continue;
      tries++;
      const yaw = Math.atan2(g.x - p.pos.x, g.z - p.pos.z) + (((n * 5) % 13) - 6) * 0.03, [, ...rest] = CHAINS[round % CHAINS.length], run = round % 3 === 2 ? 24 : 1;
      if (run === 1) Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 }); // (his full sprint on the spot: more than he has from a small place)
      returned = false;
      for (let k = 0; k < 260; k++) {
        chainStep(sim, p, yaw, k, [run, ...rest]);
        if (returned) { back++; break; }
        const q = p.pos, hang = p.body.mode === 'ledgeHang';
        if (q.x > -100 && q.x < -46 && q.z > -126 && q.z < -84) {
          if (q.y > feet) (feet = q.y), (feetAt = f1(q));
          const over = hf.height(q.x, q.z);
          if (over > 13 && q.y > 9 && q.y - over < near && !p.body.grounded) (near = q.y - over), (nearAt = f1(q));
          if (onShelf(q) && (p.body.grounded || hang)) {
            if (hang) hung++; else stood++;
            if (ways.length < 12) ways.push(`from ${f1(a)}${a.solid ? ` on ${a.solid.tag ?? a.solid.material}` : ''}, chain ${round % CHAINS.length}, run ${run}: ${hang ? 'hangs' : 'stands'} at ${f1(q)}`);
            lands.push({ x: q.x, y: q.y, z: q.z });
            break;
          }
        }
        if (k > run + 60 && p.body.grounded) break;
      }
    }
    console.log(`WEST seed ${seed}: ${tries} tries, ${stood} stand on the shelf, ${hung} hang from it, ${back} put back by the game; ${airSpins()} spins in the air; his feet there up to ${feet.toFixed(1)} at ${feetAt}`);
    if (ways.length) console.log(`WEST seed ${seed}: how: ${ways.join('; ')}`);
    if (lands.length) {
      const c2 = reachClosure(L, dom, lands.slice(0, 20), [...king.seal]);
      const b = c2.nodes.map((_, i) => i).filter((i) => c2.reached[i] && past(c2.nodes[i]));
      console.log(`WEST seed ${seed}: from there the model gets past the King's shut seal at ${b.length} places${b.length ? `: ${c2.chain(b[0]).slice(-6).join(' -> ')}` : ''}`);
    }
    CLOSURE_OPTS.phase = 'auto';
  }, 3_000_000);
