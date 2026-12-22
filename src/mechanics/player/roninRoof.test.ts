// THE RONIN's GATEHOUSE ROOF, closed (World Construction, rn/world-ronin-roof): with the real player, does a touch of its coping give
// him anything — a stand, a fresh jump, the ledge? Two ways onto it: real leaps from the hillside south of the fort (where the seed has
// it), and drops from above and from the south at a sprint's speed. In the tick he touches it he turns (to the ledge, north, east or
// straight on) and presses, by turns: nothing, jump at once or every 3 … 12 ticks, attack (tap or held), a dash, Phase.
//   FS  TRIES  — printed; asserted: the coping is there and flagged; he touches it often; he never stands on it nor reaches the ledge.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { closedLevel } from '../../poc/world/motorAttempts';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat';
import { createPlayer, type Player } from './index';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}, SEEDS = (env.FS ?? '1,100').split(',').map(Number), TRIES = Number(env.TRIES ?? 6000);
const at = (q: Vec3): string => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
function rig(L: Level, phase: boolean): { sim: Sim; p: Player } { const k = createCombatKit(); for (const a of ['berserk', 'fire', ...(phase ? ['phase'] : [])] as ('berserk' | 'fire' | 'phase')[]) k.combat.ab.grant(a); const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, combat: k.combat }); (p as unknown as { unstuck: () => boolean }).unstuck = () => false; sim.add(p); return { sim, p }; }
describe('the Ronin\'s gatehouse roof', () => {
  for (const seed of SEEDS) it(`seed ${seed}: a touch of it gives him nothing`, () => {
    const L = closedLevel(buildJourney(seed)), over = (s: Solid) => s.box.max.x > 36.5 && s.box.min.x < 45.5 && s.box.max.z > 487.5 && s.box.min.z < 490.5 && s.box.max.y > 63.2 && s.box.max.y < 66;
    const roof = L.solids.filter(over); expect(roof.length, 'the roof is there').toBeGreaterThan(0); const top = Math.max(...roof.map((s) => s.box.max.y)), ids = new Set(roof.map((s) => s.id));
    console.log(`ROOF seed ${seed}: ${roof.map((s) => `#${s.id} ${s.tag ?? s.material} x ${s.box.min.x.toFixed(2)}…${s.box.max.x.toFixed(2)} z ${s.box.min.z.toFixed(2)}…${s.box.max.z.toFixed(2)} top ${s.box.max.y.toFixed(2)}${(s as { slideTop?: boolean }).slideTop ? ' NO STAND' : ' ** plain **'}`).join('; ')}`);
    for (const phase of [false, true]) { const { sim, p } = rig(L, phase); let sd = phase ? 61 : 17; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647), pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
      const hill: Vec3[] = []; for (let x = 24; x <= 50; x++) for (let z = 458; z <= 482; z++) { const g = sim.physics.groundHeight(x, z, 70); if (!g.solid && g.y > 61 && sim.physics.isFree({ min: { x: x - 0.4, y: g.y + 0.3, z: z - 0.4 }, max: { x: x + 0.4, y: g.y + 1.8, z: z + 0.4 } })) hill.push({ x, y: g.y, z }); }
      let freshN = 0, freshLedge = 0, freshFar = -Infinity, spentN = 0, touches = 0, leaps = 0, leapTouches = 0, stood = 0, longest = 0, rose = 0, best = 0, ledge = 0, past = 0; const ends = new Map<string, number>(), told: string[] = [];
      for (let n = 0; n < TRIES; n++) { const real = hill.length > 10 && n % 3 === 0; let yaw: number; const aimX = 37 + rnd() * 8;
        if (real) { leaps++; const s = pick(hill); yaw = Math.atan2(aimX - s.x, 489 - s.z); p.respawn({ ...s, y: s.y + 0.02 }, sim.context(emptyInput(), FIXED_DT)); }
        else { const back = rnd() * 9, s = { x: aimX - (rnd() - 0.5) * 6, y: top + 0.4 + rnd() * 3, z: 489 - back }; yaw = back < 1 ? rnd() * 6.283 : Math.atan2(aimX - s.x, 489 - s.z); p.respawn(s, sim.context(emptyInput(), FIXED_DT)); }
        (p.body as unknown as { yaw: number }).yaw = yaw; if (!real && rnd() < 0.8) { const v = 8 + rnd() * 7; p.vel.x = Math.sin(yaw) * v; p.vel.z = Math.cos(yaw) * v; }
        const jt = 6 + Math.floor(rnd() * 24), dj = jt + 18 + Math.floor(rnd() * 26), da = jt + 20 + Math.floor(rnd() * 50), tj = Math.floor(rnd() * 24), td = Math.floor(rnd() * 40), after = pick(['both', 'both', 'both', 'both', 'nothing', 'jump at once', 'jump often', 'attack', 'attack held', 'dash', ...(phase ? ['Phase', 'Phase'] : [])]), every = 3 + Math.floor(rnd() * 10), turn = after === 'both' ? 'ledge' : pick(['ledge', 'north', 'east', 'on']); let far65 = -Infinity, spent = false, hit = -1, hy = 0, on = 0, run = 0, up = -Infinity;
        for (let k = 0; k < 420; k++) { const pr: Action[] = [], dn: Action[] = ['forward', 'sprint']; if (hit < 0 && real) { if (k === jt || k === dj) pr.push('jump'); if (k === da) pr.push('dodge'); } if (hit < 0 && !real && k === 1 && n % 4 === 1) pr.push('jump'); // (a drop: the air jump is spent at once, so a later rise is a fresh one)
         
          const t = hit < 0 ? -1 : k - hit; if (t >= 0) { yaw = turn === 'ledge' ? Math.atan2(70 - p.pos.x, 498 - p.pos.z) : turn === 'north' ? 0 : turn === 'east' ? Math.PI / 2 : yaw; if ((after === 'jump at once' && t < 2) || (after === 'jump often' && t % every === 0)) pr.push('jump'); if (after === 'both') { if (t === tj) pr.push('jump'); if (t === td) pr.push('dodge'); } if (after === 'attack' && t % every === 0) pr.push('attack'); if (after === 'attack held') { if (t === 0) pr.push('attack'); dn.push('attack'); } if (after === 'dash' && t % 30 === 1) pr.push('dodge'); if (after === 'Phase' && t % 31 === 1) pr.push('ability3'); }
          if (p.vel.y > 0 || pr.includes('jump')) dn.push('jump'); const y0 = p.pos.y, v0 = p.vel.y, x0 = p.pos.x, z0 = p.pos.z; sim.step(inp({ yaw, down: dn, pressed: pr, held: { attack: after === 'attack held' && t >= 0 ? t * FIXED_DT : 0 } }), FIXED_DT);
          const q = p.pos, overIt = q.x > 36.4 && q.x < 45.6 && q.z > 487.6 && q.z < 490.4, gs = p.body.groundSolid; const touch = overIt && q.y > 63.85 && q.y < 65.1 && (p.motor.grounded || !!(gs && ids.has(gs.id)) || (v0 < -0.5 && y0 - q.y < -v0 * FIXED_DT * 0.6)), still = overIt && q.y > 63.85 && Math.hypot(q.x - x0, q.y - y0, q.z - z0) < 0.012;
          if (touch && hit < 0) { hit = k; hy = q.y; touches++; if (real) leapTouches++; spent = real ? k > dj : n % 4 === 1; if (!spent && (real ? k < da : true)) freshN++; if (spent) spentN++; } if (hit >= 0) { if (q.y > 63) far65 = Math.max(far65, q.x); up = Math.max(up, q.y - hy); if (still || (overIt && p.motor.grounded && q.y > 63.85)) { on++; run++; longest = Math.max(longest, run); } else run = 0; if (p.motor.grounded && k > hit + 3 && !overIt) break; } else if (p.motor.grounded && k > 60) break; }
        if (hit < 0) continue; if (on > 10) { stood++; if (told.length < 6) told.push(`STOOD ${on} ticks, then ${turn} + ${after}, ended at ${at(p.pos)}`); } best = Math.max(best, up); if (up > 0.6 && spent) { rose++; if (told.length < 6) told.push(`ROSE ${up.toFixed(1)} m after the touch, ${turn} + ${after}, ended at ${at(p.pos)}`); }
        const q = p.pos, end = p.motor.grounded && q.x > 65 && q.x < 78 && q.z > 466 && q.z < 540 && q.y > 64 ? 'THE LEDGE' : q.z > 546 ? 'PAST THE SEAL' : q.z > 490 && q.y > 56 ? 'inside, over 56 m' : q.z > 490 ? 'inside, below' : 'outside'; if (!spent && after === 'both') { freshFar = Math.max(freshFar, far65); if (end === 'THE LEDGE') freshLedge++; } if (end === 'THE LEDGE') { ledge++; if (told.length < 10) told.push(`LEDGE ${at(q)}, ${turn} + ${after}`); } if (end === 'PAST THE SEAL') past++; ends.set(end, (ends.get(end) ?? 0) + 1); }
      console.log(`ROOF seed ${seed}, ${phase ? 'with Phase' : 'no Phase'}: ${TRIES} tries (${leaps} real leaps from ${hill.length} places on the hillside), it was touched ${touches} times (${leapTouches} by a real leap); at rest or on his feet up there over 10 ticks ${stood}, longest ${longest} ticks (${(longest / 60).toFixed(2)} s); of ${spentN} with the air jump already spent, rose over 0.6 m after the touch ${rose} (most of all ${best.toFixed(1)} m); ARRIVED WITH THE DOUBLE JUMP AND DASH UNSPENT ${freshN}, then pressed both toward the ledge: reached it ${freshLedge}, farthest east still over 63 m x ${freshFar.toFixed(1)} (the ledge from x 65); then: ${[...ends].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}${told.map((s) => `\n  ${s}`).join('')}`);
      expect(touches, 'touches of the roof').toBeGreaterThan(100); expect(freshN, 'CONTROL: arrivals with both moves unspent').toBeGreaterThan(100); if (!phase) { expect.soft(stood, 'stands on it').toBe(0); expect.soft(ledge, 'reaches the ledge off it').toBe(0); expect.soft(past).toBe(0); } }
  }, 1_800_000);
});
