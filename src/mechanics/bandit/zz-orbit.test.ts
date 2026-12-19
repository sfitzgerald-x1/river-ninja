// SCRATCH (lead 73b1f780 b): the ORBIT STRIKER, in camp with henchmen, 20 fights — main's King (KING_TEST.legacyCamp:
// the stack's regression switch, which reproduces main's accepted rows) against the stack.
import { it } from 'vitest';
import { fight, ORBIT_OPTS } from './bots';
import { isKing, KING_TEST, type BanditKing } from './king';
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
it('orbit striker', () => {
  const N = Number(env.N ?? 20);
  const kinds = (env.KINDS ?? 'orbit').split(',') as ('orbit' | 'decent' | 'skilled' | 'spam')[];
  ORBIT_OPTS.aimSwipe = env.AIM !== '0';
  for (const legacy of (env.LEGACY ?? '1,0').split(',').map((x) => x === '1')) {
    KING_TEST.legacyCamp = legacy;
    for (const kind of kinds) {
      let wins = 0, deaths = 0, pipsWins = 0, swings = 0, swingHits = 0;
      const winT: number[] = [];
      const starts: Record<string, number> = {};
      const hitsBy: Record<string, number> = {};
      let worstFollow = 0;
      const hpLeft: number[] = [];
      let ticks = 0, near = 0, pHits = 0;
      for (let s = 1; s <= N; s++) {
        let last = '';
        let hooked = false;
        const r = fight(kind, s, { camp: 'ascent', maxTime: 180, onStep: (w) => {
          const k = w.sim.actors.find(isKing) as BanditKing | undefined;
          if (!k) return;
          if (!hooked) { hooked = true; w.sim.events.on('hit', (e) => { if (e.attackerId === w.player.id && e.targetId === k.id) pHits++; }); }
          if (k.alive() && w.player.alive()) { ticks++; const d = Math.hypot(w.player.pos.x - k.pos.x, w.player.pos.z - k.pos.z); if (d >= 1.2 && d <= 3) near++; }
          const st = k.currentState();
          if (st === 'tell' && last !== 'tell') { const a = k.debugInfo().attack ?? '?'; starts[a] = (starts[a] ?? 0) + 1; }
          if (st === 'retell' && last !== 'retell') { starts['follow-up'] = (starts['follow-up'] ?? 0) + 1; worstFollow = Math.max(worstFollow, k.tellAimErrDeg()); }
          last = st;
        } });
        if (r.won) { wins++; winT.push(r.t); pipsWins += r.pipsLost; } else if (r.died) deaths++;
        hpLeft.push(r.kingHp);
        swings += r.kingSwings; swingHits += r.kingSwingHits;
        for (const [src, v] of Object.entries(r.pipsBy)) hitsBy[src] = (hitsBy[src] ?? 0) + v;
      }
      console.log(`[orbit] aimSwipe ${ORBIT_OPTS.aimSwipe} ${legacy ? "MAIN's King (legacyCamp)" : 'the stack'} ${kind} (${N}): wins ${wins}, deaths ${deaths}, timeouts ${N - wins - deaths}; median time to kill ${med(winT).toFixed(1)} s; pips lost per win ${(pipsWins / Math.max(1, wins)).toFixed(2)} | his attack starts ${JSON.stringify(starts)}; flurry swings ${swings}, landed ${swingHits}; pips by source ${JSON.stringify(hitsBy)}; worst follow-up facing ${worstFollow.toFixed(1)}°; his HP left median ${med(hpLeft).toFixed(0)}; his hits taken per fight ${(pHits / N).toFixed(1)}; time within 1.2–3 m of him ${((100 * near) / Math.max(1, ticks)).toFixed(0)} %`);
    }
  }
  KING_TEST.legacyCamp = false;
}, 0);
