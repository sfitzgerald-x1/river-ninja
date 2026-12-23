// @ts-nocheck
// SCRATCH, NEVER MERGED: the sakura coder's wall before the Bandit King AS BUILT: the real player's tries over it, along it and round its west end (the lead, 2026-12-23)
import { it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { CLOSURE_OPTS, reachClosure } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { emptyInput } from '../core/input';
import { FIXED_DT } from '../core/contract';
import { Sim } from '../core/sim';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';
import { SAKURA_GROUND_ON } from './sakuraGround';
import { CHAINS, chainStep, realPlayer } from './realTries.testkit';
const SEEDS = [1, 3, 4, 5, 11];
const say = (t) => console.log(t);
SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
const TAGS = ['king-wall', 'sakura-toll-wall', 'sakura-water-wall'];
const TOWER_AT = [[12, -169.5], [32, -128], [32, -104], [28, -84]];
const towerOf = (b) => TOWER_AT.find(([x, z]) => Math.abs((b.min.x + b.max.x) / 2 - x) < 1.9 && Math.abs((b.min.z + b.max.z) / 2 - z) < 1.9 && b.max.x - b.min.x < 3.7 && b.max.z - b.min.z < 3.7);
/** the built pieces: `full` as they are; `W` the places a try starts from: the towers' slabs first, then the walls in 0.75 m lengths, then the gates' ledges */
const built = (L) => {
  const S = L.solids.filter((s) => TAGS.includes(s.tag)), full = S.map((s) => s.box), slabs = full.filter(towerOf), W = [...slabs], ledges = [];
  for (const { box: b, tag } of S) {
    if (slabs.includes(b)) continue;
    const alongX = b.max.x - b.min.x > b.max.z - b.min.z, len = alongX ? b.max.x - b.min.x : b.max.z - b.min.z, n = Math.max(1, Math.ceil(len / 0.75));
    for (let k = 0; k < n; k++) {
      const [lo, hi] = [k / n, (k + 1) / n];
      const cut = (c0, c1) => alongX ? { min: { x: b.min.x + len * lo, y: b.min.y, z: c0 }, max: { x: b.min.x + len * hi, y: b.max.y, z: c1 } } : { min: { x: c0, y: b.min.y, z: b.min.z + len * lo }, max: { x: c1, y: b.max.y, z: b.min.z + len * hi } };
      const [c0, c1] = alongX ? [b.min.z, b.max.z] : [b.min.x, b.max.x];
      if (tag === 'king-wall') W.push(cut(c0, c1)); else ledges.push(cut(c0, c0 + 0.4), cut(c1 - 0.4, c1));
    }
  }
  return { S, full, W: [...W, ...ledges], NT: slabs.length, NW: W.length };
};
const wallX = (z) => (z < -104 ? 32 : z < -84 ? 28 : 24);
const sideOf = (x, z) => (x < -6.75 && z < -165 ? "round the west end" : z < -169.5 || x > wallX(z) ? 'OUTSIDE' : 'inside');
const tally = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
const list = (m, n = 14) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';
const shelfAt = (x, y, z) => (x > -100 && x < -46 && z > -126 && z < -84 && y > 13) || (x > -33 && x < -8 && z > -104 && z < -60 && y > 15) || (x > -8 && x < 78 && z > -68 && z < -40 && y > 17);
// THE LEAD's THREE POINTS, with the real player (no powers): (1) from the fort's own tops, does he touch the wall's top; (2) from a touch of it with every air
// move unspent, the highest place on the shelf he comes to stand; (3) the same with the low crest behind the fort (the new shape, the west off)
for (const seed of SEEDS)
  it(`real player, seed ${seed}`, () => {
    for (const crest of [false]) {
      const L = buildJourney(seed), hf = new Heightfield(L.terrain);
      for (const name of ['AS BUILT']) {
        const { S, full, W, NT, NW } = built(L);
        say(`REAL seed ${seed}, ${name}: ${S.length} pieces (${TAGS.map((t) => `${t} ${S.filter((s) => s.tag === t).length}`).join(', ')}), ${NT} tower slabs; ${S.filter((s) => !s.slideTop).length} without slideTop; tops ${[...new Set(full.map((b) => b.max.y.toFixed(2)))].sort((a, b) => a - b).join(' ')}`);
        const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] }, solids: [...L.solids] });
        const { p, airSpins } = realPlayer(sim, { x: 0, y: 30, z: -140 });
        const touching = () => full.find((b) => p.pos.x > b.min.x - 0.35 && p.pos.x < b.max.x + 0.35 && p.pos.z > b.min.z - 0.35 && p.pos.z < b.max.z + 0.35 && Math.abs(p.pos.y - b.max.y) < 0.12);
        // (1)
        let tries = 0, hit = 0; const where = new Map(), by = new Map(), ends = new Map(), outAt = new Map();
        if (!crest) {
          const T = L.solids.filter((q) => q.box.max.y >= 11 && q.box.min.x > -25 && q.box.max.x < 19 && q.box.min.z > -163 && q.box.max.z < -117 && !q.slideTop).map((q) => q.box), from = [];
          for (const b of T) for (let x = b.min.x + 0.4; x < b.max.x; x += 1.5) for (let z = b.min.z + 0.4; z < b.max.z; z += 1.5) if (!T.some((o) => o !== b && o.max.y > b.max.y + 0.3 && o.min.y < b.max.y + 1.7 && x > o.min.x - 0.35 && x < o.max.x + 0.35 && z > o.min.z - 0.35 && z < o.max.z + 0.35)) from.push([x, b.max.y, z]);
          const pairs = from.flatMap((a) => W.filter((_, i) => i % 3 === 0 && i < NW).map((b) => ({ a, b, d: Math.hypot((b.min.x + b.max.x) / 2 - a[0], (b.min.z + b.max.z) / 2 - a[2]) })).filter((q) => q.d < 45)).sort((q, r) => q.b.max.y - q.a[1] + 0.35 * q.d - (r.b.max.y - r.a[1] + 0.35 * r.d));
          const step = Math.max(1, Math.floor(Math.min(pairs.length, 9000) / 3000));
          for (let n = 0; n < pairs.length && tries < 3000; n += step) {
            const { a, b } = pairs[n], [, ...rest] = CHAINS[tries % CHAINS.length], yaw = Math.atan2((b.min.x + b.max.x) / 2 - a[0], (b.min.z + b.max.z) / 2 - a[2]);
            tries++;
            p.respawn({ x: a[0], y: a[1] + 0.05, z: a[2] }, sim.context(emptyInput(), FIXED_DT));
            Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 });
            for (let k = 0; k < 220; k++) {
              chainStep(sim, p, yaw, k, [1, ...rest]);
              if (touching()) { hit++; const key = `from (${a.map((v) => v.toFixed(0)).join(', ')}) at (${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(0)})`; where.set(key, (where.get(key) ?? 0) + 1); const sq = `(${Math.round(p.pos.x / 10) * 10}, ${Math.round(p.pos.z / 10) * 10})`; by.set(sq, (by.get(sq) ?? 0) + 1);
                let q = k; for (q = k + 1; q < k + 420; q++) { chainStep(sim, p, yaw, q, [1, ...rest]); if (p.body.grounded && !touching()) break; }
                const end = p.body.grounded ? sideOf(p.pos.x, p.pos.z) : `not down after 7 s, ${sideOf(p.pos.x, p.pos.z)}`; tally(ends, end + (shelfAt(p.pos.x, p.pos.y, p.pos.z) ? ' ON THE SHELF' : ''));
                if (end !== 'inside') tally(outAt, `(${Math.round(p.pos.x / 5) * 5}, ${p.pos.y.toFixed(0)}, ${Math.round(p.pos.z / 5) * 5})`);
                break; }
              if (k > 40 && p.body.grounded) break;
            }
          }
        }
        // (4) ALONG THE TOP, both ways, from a touch with every air move left: how far, and where he leaves it
        if (!crest) {
          say(`REAL seed ${seed}, ${name}: (1b) the ${hit} leaps that touched the top come down: ${list(ends)}; not inside: ${list(outAt)}`);
          const far = [], left = new Map(), leftAt = new Map(); let n4 = 0, best = 0, bestAt = '', again = 0, tower = 0;
          for (let i = NT; i < NW; i += 2) {
            const b = W[i], x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2, o = W[i + 1] ?? W[i - 1], ox = (o.min.x + o.max.x) / 2, oz = (o.min.z + o.max.z) / 2;
            let rock = -Infinity; for (let u = -0.4; u <= 0.41; u += 0.2) for (let v = -0.4; v <= 0.41; v += 0.2) rock = Math.max(rock, hf.height(x + u, z + v));
            if (rock > b.max.y - 0.1 || Math.hypot(ox - x, oz - z) > 1.2 || TOWER_AT.some(([tx, tz]) => Math.abs(tx - x) < 2.3 && Math.abs(tz - z) < 2.3)) continue;
            const base = Math.atan2(ox - x, oz - z);
            for (const turn of [0, Math.PI]) for (const off of [0, 0.05, -0.05, 0.14, -0.14]) for (const [dj, dash, sp0, sp1] of [[1, 14, -1, -1], [6, 1, 20, 40], [20, 34, 0, 16], [-1, -1, -1, -1]]) {
              const yaw = base + turn + off; p.respawn({ x, y: b.max.y + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
              if (Math.hypot(p.pos.x - x, p.pos.z - z) > 0.05) continue;
              Object.assign(p.pos, { x, y: b.max.y + 0.02, z }); Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 }); p.body.airJumpAvailable = p.body.airDashAvailable = true; n4++;
              let last = 0, off1 = false, touches = 0, was = true;
              for (let k = 0; k < 600; k++) {
                const input = { ...emptyInput(), cameraYaw: yaw, move: { x: 0, y: 1 } };
                input.down = { ...input.down, forward: true, sprint: true, jump: k >= dj && k < dj + 30, attack: k >= sp0 && k < sp1 }; input.held = { ...input.held, sprint: 1, attack: k >= sp0 && k < sp1 ? (k - sp0) * FIXED_DT : 0 };
                input.pressed = { ...input.pressed, jump: k === dj || (k > 40 && k % 9 === 0), dodge: k === dash || (k > 40 && k % 23 === 0), attack: k === sp0 }; input.released = { ...input.released, attack: k === sp1 && sp1 > 0 };
                sim.step(input, FIXED_DT);
                const t = touching(); if (t) { last = Math.hypot(p.pos.x - x, p.pos.z - z); if (!was) touches++; if (towerOf(t)) tower++; } was = !!t;
                if (!off1 && p.pos.y < b.max.y - 1.5) { off1 = true; tally(left, sideOf(p.pos.x, p.pos.z)); if (sideOf(p.pos.x, p.pos.z) !== 'inside') tally(leftAt, `(${Math.round(p.pos.x / 10) * 10}, ${Math.round(p.pos.z / 10) * 10})`); }
                if (p.body.grounded && !t) break;
              }
              if (touches) again++; far.push(last); if (last > best) (best = last), (bestAt = `from (${x.toFixed(0)}, ${b.max.y.toFixed(1)}, ${z.toFixed(0)}) to (${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(0)})`);
            }
          }
          far.sort((q, r) => q - r);
          say(`REAL seed ${seed}, ${name}: (4) along the top, ${n4} tries: the last touch ${far.length ? far[far.length >> 1].toFixed(1) : '-'} m on in the middle, ${best.toFixed(1)} m at most, ${bestAt}; ${again} touched it again, ${tower} ticks on a tower's top; he leaves it: ${list(left)}; not inside, at: ${list(leftAt)}`);
        }
        // (5) ROUND THE WEST END: from every piece within 14 m of it, westward, followed until he stands; then the reach model from there, the King's seal shut
        {
          const f = L.forts.find((q) => q.id === 1), lands = new Map(); let n5 = 0, west = 0, air = 0, put = 0; const kinds = new Map();
          let returned = false; const off = sim.events.on('playerReturned', () => (returned = true));
          for (let i = NT; i < NW; i++) {
            const b = W[i], x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2; if (z > -165 || x > 8) continue;
            let rock = -Infinity; for (let u = -0.4; u <= 0.41; u += 0.2) for (let v = -0.4; v <= 0.41; v += 0.2) rock = Math.max(rock, hf.height(x + u, z + v));
            if (rock > b.max.y - 0.1) continue;
            for (let t = -8; t <= 8; t++) for (const [dj, dash, sp0, sp1] of [[1, 14, -1, -1], [6, 1, 20, 40], [20, 34, 0, 16], [1, 24, 24, 44], [-1, -1, -1, -1]]) {
              const yaw = -Math.PI / 2 + t * 0.1; p.respawn({ x, y: b.max.y + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
              if (Math.hypot(p.pos.x - x, p.pos.z - z) > 0.05) continue;
              Object.assign(p.pos, { x, y: b.max.y + 0.02, z }); Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 }); p.body.airJumpAvailable = p.body.airDashAvailable = true; n5++; returned = false;
              let down = false;
              for (let k = 0; k < 420 && !down && !returned; k++) {
                const input = { ...emptyInput(), cameraYaw: yaw, move: { x: 0, y: 1 } };
                input.down = { ...input.down, forward: true, sprint: true, jump: k >= dj && k < dj + 30, attack: k >= sp0 && k < sp1 }; input.held = { ...input.held, sprint: 1, attack: k >= sp0 && k < sp1 ? (k - sp0) * FIXED_DT : 0 };
                input.pressed = { ...input.pressed, jump: k === dj, dodge: k === dash, attack: k === sp0 }; input.released = { ...input.released, attack: k === sp1 && sp1 > 0 };
                sim.step(input, FIXED_DT); down = p.body.grounded && !touching();
              }
              const side = sideOf(p.pos.x, p.pos.z); if (side !== 'round the west end' && p.pos.x > -6.75) { tally(kinds, side); continue; }
              west++; if (returned) { put++; continue; } if (!down) { air++; continue; }
              const key = `${Math.round(p.pos.x / 3) * 3},${Math.round(p.pos.z / 3) * 3}`; const was = lands.get(key); if (was) was.n++; else lands.set(key, { n: 1, x: p.pos.x, y: p.pos.y, z: p.pos.z });
            }
          }
          off?.();
          const dom = { x0: -132, z0: -230, x1: 125, z1: -20 }, past = (q) => q.x > -46 && q.x < -28 && q.z > -99 && q.z < -90 && q.y < 16;
          say(`REAL seed ${seed}, ${name}: (5) round the west end: ${n5} tries, ${west} end west of x -6.75 (${put} put back, ${air} not down after 7 s), the others: ${list(kinds)}; ${lands.size} landing places`);
          CLOSURE_OPTS.phase = 'never';
          for (const q of [...lands.values()].sort((a, b) => b.n - a.n).slice(0, 14)) {
            const c = reachClosure(L, dom, [{ x: q.x, y: q.y, z: q.z }], [...f.seal]); const R = c.nodes.map((_, i) => i).filter((i) => c.reached[i]);
            const s = R.filter((i) => !c.nodes[i].solid && shelfAt(c.nodes[i].x, c.nodes[i].y, c.nodes[i].z)), b = R.filter((i) => past(c.nodes[i]));
            say(`REAL seed ${seed}, ${name}: (5) lands ${q.n}x at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})${shelfAt(q.x, q.y, q.z) ? ' ON THE SHELF' : ''}; from there, the King's seal shut, the model gets to ${R.length} places, ${s.length} on the shelf, ${b.length} past the seal${b.length ? `: ${c.chain(b[0]).slice(-6).join(' -> ')}` : s.length ? `: ${c.chain(s[0]).slice(-6).join(' -> ')}` : ''}`);
          }
          CLOSURE_OPTS.phase = 'auto';
        }
        // (6) FROM THE WATCHTOWER's ROOF, a platform now, at the wall's northern end: does he touch its top, does he come down behind it?
        {
          const roof = L.solids.filter((q) => q.tag === 'camp-watch-roof').map((q) => q.box), at = [];
          for (const b of roof) for (let x = b.min.x + 0.3; x <= b.max.x - 0.29; x += 0.6) for (let z = b.min.z + 0.3; z <= b.max.z - 0.29; z += 0.6) at.push([x, b.max.y, z]);
          const aims = W.filter((b, i) => i >= NT && i < NW && b.min.z > -104.5).map((b) => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2]), ends6 = new Map(); let n6 = 0, stood = 0, touch6 = 0, high6 = -Infinity, near = Infinity;
          for (let n = 0; n < 3000 && at.length && aims.length; n++) {
            const a = at[(n * 7) % at.length], w = aims[(n * 13) % aims.length], yaw = Math.atan2(w[0] - a[0], w[1] - a[2]) + ((n % 5) - 2) * 0.04, [, ...rest] = CHAINS[n % CHAINS.length]; n6++;
            p.respawn({ x: a[0], y: a[1] + 0.05, z: a[2] }, sim.context(emptyInput(), FIXED_DT)); for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
            if (p.body.grounded && Math.abs(p.pos.y - a[1]) < 0.1) stood++;
            Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 }); let t6 = false;
            for (let k = 0; k < 600; k++) {
              chainStep(sim, p, yaw, k, [1, ...rest]);
              const d = p.pos.x - wallX(p.pos.z); near = Math.min(near, d); if (d < 3) high6 = Math.max(high6, p.pos.y);
              if (touching()) t6 = true; if (k > 40 && p.body.grounded && !touching()) break;
            }
            if (t6) touch6++; tally(ends6, `${p.body.grounded ? '' : 'not down after 10 s, '}${sideOf(p.pos.x, p.pos.z)}${shelfAt(p.pos.x, p.pos.y, p.pos.z) ? ' ON THE SHELF' : ''}`);
          }
          say(`REAL seed ${seed}, ${name}: (6) from the watchtower's roof (${roof.length} pieces, tops ${[...new Set(roof.map((b) => b.max.y.toFixed(2)))].join(', ')}; ${at.length} places): ${n6} leaps, ${stood} stood there first, nearest ${near.toFixed(1)} m to the wall, highest within 3 m of it ${high6.toFixed(1)}, ${touch6} touch its top; they come down: ${list(ends6)}`);
        }
        // (2), (3)
        let n2 = 0, on = 0, high = -Infinity, feet = -Infinity, at = null; const ext = [Infinity, -Infinity, Infinity, -Infinity]; const src = new Map(), tried = new Map(); let buried = 0, moved = 0; const rises = [];
        for (let i = 0; i < W.length; i++) {
          const b = W[i], [x, z] = [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
          // (only where the top is in the open: its end is buried in the cliff, and a body started in rock is put up on the shelf by the game)
          let rock = -Infinity;
          for (let u = -0.4; u <= 0.41; u += 0.2) for (let v = -0.4; v <= 0.41; v += 0.2) rock = Math.max(rock, hf.height(x + u, z + v));
          if (rock > b.max.y - 0.1 || L.solids.some((q) => q.box.max.y > b.max.y && q.box.min.y < b.max.y + 1.8 && x > q.box.min.x - 0.4 && x < q.box.max.x + 0.4 && z > q.box.min.z - 0.4 && z < q.box.max.z + 0.4)) { buried++; continue; }
          for (let q = 0; q < 24; q++) {
            const yaw = (q * Math.PI) / 12;
            // (only where shelf lies that way within 34 m)
            let ahead = false;
            for (let d = 2; d <= 34; d += 2) if (shelfAt(x + Math.sin(yaw) * d, hf.height(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d), z + Math.cos(yaw) * d)) ahead = true;
            if (!ahead) continue;
            for (const [dj, dash, sp0, sp1] of [[1, 14, -1, -1], [1, 24, -1, -1], [4, 10, -1, -1], [8, 18, -1, -1], [18, 30, 0, 14], [22, 34, 2, 18], [1, 40, 12, 36], [1, 14, 24, 44]]) {
              n2++; { const k3 = i < NT ? `tower (${towerOf(b)})` : i < NW ? 'the wall' : "the gates' ledges"; tried.set(k3, (tried.get(k3) ?? 0) + 1); }
              p.respawn({ x, y: b.max.y + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
              if (Math.hypot(p.pos.x - x, p.pos.z - z) > 0.05) { moved++; continue; }
              Object.assign(p.pos, { x, y: b.max.y + 0.02, z });
              Object.assign(p.body.vel, { x: Math.sin(yaw) * 12.5, y: 0, z: Math.cos(yaw) * 12.5 });
              p.body.airJumpAvailable = p.body.airDashAvailable = true;
              let top = -Infinity;
              for (let k = 0; k < 220; k++) {
                if (k <= 50) top = Math.max(top, p.pos.y - b.max.y);
                if (k === 50) rises.push(top);
                const input = { ...emptyInput(), cameraYaw: yaw, move: { x: 0, y: 1 } };
                input.down = { ...input.down, forward: true, sprint: true, jump: k >= dj && k < dj + 30, attack: sp0 >= 0 && k >= sp0 && k < sp1 };
                input.held = { ...input.held, sprint: 1, attack: sp0 >= 0 && k >= sp0 && k < sp1 ? (k - sp0) * FIXED_DT : 0 };
                input.pressed = { ...input.pressed, jump: k === dj, dodge: k === dash, attack: k === sp0 };
                input.released = { ...input.released, attack: sp0 >= 0 && k === sp1 };
                sim.step(input, FIXED_DT);
                if (shelfAt(p.pos.x, 99, p.pos.z)) feet = Math.max(feet, p.pos.y);
                if (p.body.grounded && k > dj && !touching()) { if (shelfAt(p.pos.x, p.pos.y, p.pos.z)) { for (let w = 0; w < 45; w++) sim.step({ ...emptyInput(), cameraYaw: yaw }, FIXED_DT); if (!p.body.grounded || !shelfAt(p.pos.x, p.pos.y, p.pos.z)) break; on++; { const k2 = i < NT ? `tower (${towerOf(b)})` : `${i < NW ? 'wall' : 'ledge'} z ${z.toFixed(0)}`; src.set(k2, (src.get(k2) ?? 0) + 1); } ext[0] = Math.min(ext[0], p.pos.x); ext[1] = Math.max(ext[1], p.pos.x); ext[2] = Math.min(ext[2], p.pos.z); ext[3] = Math.max(ext[3], p.pos.z); if (p.pos.y > high) (high = p.pos.y), (at = `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) from the wall at (${x.toFixed(0)}, ${b.max.y.toFixed(1)}, ${z.toFixed(0)})`); } break; }
              }
            }
          }
        }
        say(`REAL seed ${seed}, ${name}, ${crest || 'no crest'}: ${crest ? '' : `(1) from the fort's tops ${tries} leaps, ${hit} touch the wall's top${hit ? `: ${[...where].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}×`).join('; ')}; by 10 m squares: ${[...by].map(([k, v]) => `${k} ${v}`).join(', ')}` : ''}; `}(2) from a touch with all moves ${n2} tries (${[...tried].map(([k, v]) => `${k} ${v}`).join(', ')}; ${buried} pieces buried, ${moved} starts moved by the game: not counted; his feet rise over the top by ${rises.length ? [...rises].sort((a, b) => a - b)[Math.floor(rises.length / 2)].toFixed(2) : '-'} m in the middle, ${rises.filter((q) => q > 1.2).length} of ${rises.length} over 1.2 m, a double jump alone gives 1.6; the highest ${rises.length ? Math.max(...rises).toFixed(2) : '-'}; ${airSpins()} spins in the air), ${on} come to stand on the shelf${at ? `, the highest ${at}` : ''}${on ? `, between x ${ext[0].toFixed(0)} and ${ext[1].toFixed(0)}, z ${ext[2].toFixed(0)} and ${ext[3].toFixed(0)}` : ''}; from: ${[...src].map(([k, v]) => `${k} ${v}×`).join(', ') || 'nowhere'}; feet up to ${feet.toFixed(1)}`);
      }
    }
  }, 3_000_000);
