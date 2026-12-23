// ARCHER PRESSURE — THE IDENTITY BENCH (the lead's acceptance for the budget): every archer encounter of both layouts
// (buildAscent / buildJourney, level seeds 1–3) and the King's real fort fight (bandit bench, decent + skilled, seeds 1–3),
// hashed per tick (every actor's position and life), against MAIN's hashes pinned below (main ce2f6b65, before the budget).
// The setup: the game's own (registry player + every enemy, the swing gate); the player 18 m from the archer group's
// centre toward its nearest checkpoint; the combat bench's decent bot fighting every AWARE enemy within 45 m (else
// walking at the archers); 6 pips; 75 s or death. Also reported: archers holding a draw / release / arrow in flight at
// once (max, s ≥ 2, s ≥ 3) and landings on him within 0.25 s from different groups. IDENT=1 [ONLY=today|journey|king]
import { expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { components } from '../../game/registry';
import { decentBot, hintFor, type BenchEvent, type BotSense } from '../combat/bench';
import { alongYaw } from '../bandit/botkit';
import { chestOf } from '../shared/targeting';
import { fight } from '../bandit/bots';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const DEAD = new Set(['dead', 'assassinated', 'finished']);
function fnv(h: number, s: string): number { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
type A = Actor & { groupId?: number; view(): { anim: string; awareness?: string } };

/** MAIN's per-tick hashes (ce2f6b65): layout g<group> s<seed>, and the King's fight <bot> s<seed>. */
const MAIN: Record<string, string> = {
  'today g2 s1': '4695127a', 'today g2 s2': 'c0f3d462', 'today g2 s3': '1a9de1e4', 'today g4 s1': '3a3523bb', 'today g4 s2': '56a78714', 'today g4 s3': '99ac85a2',
  'today g5 s1': '48ff586f', 'today g5 s2': 'd91c8c79', 'today g5 s3': 'c5913d95', 'today g8 s1': '70e844c1', 'today g8 s2': '889018ca', 'today g8 s3': '1bc2a51a',
  'journey g2 s1': '3b7fb62d', 'journey g2 s2': '13809cdd', 'journey g2 s3': '8105cfdc', 'journey g4 s1': 'f10182b4', 'journey g4 s2': 'c55cebcd', 'journey g4 s3': '1fbdb32f',
  'journey g202 s1': 'bcd9c974', 'journey g202 s2': 'c2cec3aa', 'journey g202 s3': '3e98e09', 'journey g231 s1': '2e029a7d', 'journey g231 s2': 'e9d5e6ff', 'journey g231 s3': '9c264f73',
  'journey g263 s1': 'fac2a446', 'journey g263 s2': '2f6921ac', 'journey g263 s3': '1aff205',
  'king decent s1': 'e8daf01a', 'king decent s2': '63c595b8', 'king decent s3': '7035f536', 'king skilled s1': 'c10e7605', 'king skilled s2': '64967f28', 'king skilled s3': '664c57fb',
};
const differ: string[] = [];

it.runIf(ENV.IDENT === '1' && ENV.ONLY !== 'king')('every archer encounter of both layouts: per-tick identical to main', { timeout: 14_400_000 }, () => {
  const seeds = (ENV.SEEDS ?? '1,2,3').split(',').map(Number);
  const layouts: [string, (s: number) => Level][] = [['today', buildAscent], ['journey', buildJourney as (s: number) => Level]];
  for (const [lname, build] of layouts) {
    if (ENV.ONLY && ENV.ONLY !== lname) continue;
    const L0 = build(1);
    const archerIds = new Set(L0.spawns.enemies.filter((e) => (e as { class?: string }).class === 'archer').map((e) => e.id));
    const groups = [...new Set(L0.spawns.enemies.filter((e) => archerIds.has(e.id)).map((e) => e.groupId))];
    for (const g of groups) {
      const rows: string[] = [];
      let tot = { max: 0, ge2: 0, ge3: 0, land: 0, cross: 0, same: 0, deaths: 0, t: 0 };
      for (const seed of seeds) {
        const L = build(seed);
        const sim = new Sim(L);
        const gc = new GateController(sim, { swing: true } as never);
        const step = sim.step.bind(sim);
        sim.step = ((i: never, dt: number) => { const c = step(i, dt); gc.step(); return c; }) as never;
        const player = components.createPlayer(sim, L) as unknown as Actor & { respawn(p: unknown, c: unknown): void; health: { hp: number; max: number }; view(): never; hud(): { hp: number; shuriken: number; abilities?: never[]; prompt?: string | null }; faction: string };
        components.spawnEnemies(sim, L);
        const all = sim.actors.filter((a) => a !== (player as Actor)) as A[];
        const arch = all.filter((a) => archerIds.has(a.id));
        const mine = arch.filter((a) => a.groupId === g);
        const c = { x: mine.reduce((s, a) => s + a.pos.x, 0) / mine.length, y: mine.reduce((s, a) => s + a.pos.y, 0) / mine.length, z: mine.reduce((s, a) => s + a.pos.z, 0) / mine.length };
        const cps = L.checkpoints.filter((k) => k.bossExit === undefined).map((k) => k.pos).filter((p) => Math.hypot(p.x - c.x, p.z - c.z) > 15).sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z));
        const cp = cps[0];
        const d = Math.hypot(cp.x - c.x, cp.z - c.z);
        const sx = c.x + ((cp.x - c.x) / d) * 18, sz = c.z + ((cp.z - c.z) / d) * 18;
        const sy = sim.physics.groundHeight(sx, sz, Math.max(cp.y, c.y) + 4).y;
        for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
        player.respawn({ x: sx, y: sy, z: sz }, sim.context(emptyInput(), FIXED_DT));
        player.health.max = 6;
        player.health.hp = 6;
        const log: BenchEvent[] = [];
        sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));
        const land: { t: number; g: number; id: number }[] = [];
        sim.events.on('hit', (e) => {
          const x = e as { targetId: number; attackerId?: number };
          if (x.targetId !== player.id || x.attackerId === undefined) return;
          const a = all.find((q) => q.id === x.attackerId);
          land.push({ t: sim.time, g: a?.groupId ?? -1, id: x.attackerId });
        });
        const bot = decentBot(hintFor())(new Rng(seed * 101 + g));
        let HASH = 2166136261;
        let seen = log.length;
        let max = 0, ge2 = 0, ge3 = 0;
        const T0 = sim.time;
        for (let k = 0; k < 75 / FIXED_DT && player.alive(); k++) {
          const events = log.slice(seen);
          seen = log.length;
          const foes = all.filter((a) => a.alive() && (a.view().awareness ?? 'unaware') !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 45);
          let inp;
          if (!foes.length) inp = alongYaw(player, Math.atan2(c.x - player.pos.x, c.z - player.pos.z), null, ['forward', 'sprint']);
          else {
            const sense: BotSense = {
              t: sim.time, me: player.view(), hp: player.hud().hp, ammo: player.hud().shuriken, abilities: player.hud().abilities ?? [], prompt: player.hud().prompt ?? null,
              enemies: foes.map((e) => e.view() as never).filter((v: { anim: string }) => !DEAD.has(v.anim)),
              projectiles: (sim.projectiles as unknown as { view(): { owner: string; stuck?: boolean } }[]).map((q) => q.view()).filter((v) => v.owner !== player.faction && !v.stuck) as never,
              events,
              dist: (v) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
              chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1.0, z: v.pos.z }),
              aim: (target, down = [], pressed = [], released = []) => {
                const from = chestOf(player);
                const dd = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
                const l = Math.hypot(dd.x, dd.y, dd.z) || 1;
                const u = { x: dd.x / l, y: dd.y / l, z: dd.z / l };
                const i = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
                i.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
                i.aimDir = u;
                i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
                return i;
              },
            } as BotSense;
            inp = bot(sense);
          }
          sim.step(inp, FIXED_DT);
          for (const a of sim.actors) HASH = fnv(HASH, `${a.id}:${Math.round(a.pos.x * 1e4)},${Math.round(a.pos.y * 1e4)},${Math.round(a.pos.z * 1e4)}:${a.alive() ? 1 : 0};`);
          let n = 0;
          for (const a of arch) {
            if (!a.alive()) continue;
            const x = a as unknown as { shot: string; arrowProj: { alive(): boolean } | null };
            if (x.shot === 'draw' || x.shot === 'release' || (x.arrowProj && x.arrowProj.alive())) n++;
          }
          max = Math.max(max, n);
          if (n >= 2) ge2 += FIXED_DT;
          if (n >= 3) ge3 += FIXED_DT;
        }
        land.sort((p, q) => p.t - q.t);
        let cross = 0, same = 0;
        for (let i = 0; i < land.length; i++)
          for (let j = i + 1; j < land.length && land[j].t - land[i].t < 0.25 - 1e-9; j++) {
            if (land[j].id === land[i].id) continue;
            if (land[j].g !== land[i].g) cross++;
            else same++;
          }
        const died = !player.alive();
        const T = sim.time - T0;
        const key = `${lname} g${g} s${seed}`;
        if (MAIN[key] !== HASH.toString(16)) differ.push(`${key}: ${HASH.toString(16)} (main ${MAIN[key]})`);
        rows.push(`s${seed}: hash ${HASH.toString(16)} max ${max}, ≥2 ${ge2.toFixed(1)} s, ≥3 ${ge3.toFixed(1)} s, landings ${land.length} (by group ${JSON.stringify(land.reduce((o, l) => ((o[l.g] = (o[l.g] ?? 0) + 1), o), {} as Record<number, number>))}), cross-group < 0.25 s ${cross}, same-group ${same}, ${died ? 'died' : 'alive'} at ${T.toFixed(0)} s`);
        tot = { max: Math.max(tot.max, max), ge2: tot.ge2 + ge2, ge3: tot.ge3 + ge3, land: tot.land + land.length, cross: tot.cross + cross, same: tot.same + same, deaths: tot.deaths + (died ? 1 : 0), t: tot.t + T };
      }
      const ids = arch0(L0, g, archerIds);
      console.log(`PRESS ${lname} g${g} [${ids}] (start: 18 m toward its nearest checkpoint): max ${tot.max}; ≥2 ${(tot.ge2 / seeds.length).toFixed(1)} s/run, ≥3 ${(tot.ge3 / seeds.length).toFixed(1)} s/run; landings ${tot.land}; cross-group pairs < 0.25 s ${tot.cross}; same-group ${tot.same}; deaths ${tot.deaths}/${seeds.length}; ${tot.t.toFixed(0)} s fought\n   ${rows.join('\n   ')}`);
    }
  }
  console.log(`IDENT encounters: ${differ.length ? differ.join(' · ') : 'all identical to main'}`);
  expect(differ).toEqual([]);
});
function arch0(L: Level, g: number, ids: Set<number>): string {
  return L.spawns.enemies.filter((e) => e.groupId === g && ids.has(e.id)).map((e) => e.id).join(',');
}
const HS: string[] = [];
it.runIf(ENV.IDENT === '1' && (!ENV.ONLY || ENV.ONLY === 'king'))("the King's fort fight (his rampart archers 113–115), decent + skilled, seeds 1–3: per-tick identical to main", { timeout: 14_400_000 }, () => {
  const kdiff: string[] = [];
  for (const kind of ['decent', 'skilled'] as const) {
    let max = 0, ge2 = 0, ge3 = 0, cross = 0, same = 0, land = 0, arrows = 0, won = 0, died = 0;
    for (let seed = 1; seed <= 3; seed++) {
      let hooked = false;
      let HASH = 2166136261;
      const L: { t: number; g: number; id: number; kind: string }[] = [];
      const r = fight(kind, seed, {
        camp: 'fort',
        onStep: (w) => {
          const sim = w.sim;
          const acts = sim.actors as (Actor & { groupId?: number })[];
          const player = acts.find((a) => a.faction === 'player')!;
          if (!hooked) {
            hooked = true;
            sim.events.on('hit', (e) => {
              const x = e as { targetId: number; attackerId?: number; kind?: string };
              if (x.targetId !== player.id || x.attackerId === undefined) return;
              const a = acts.find((q) => q.id === x.attackerId);
              L.push({ t: sim.time, g: a?.groupId ?? -1, id: x.attackerId, kind: x.kind ?? '' });
            });
          }
          for (const a of acts) HASH = fnv(HASH, `${a.id}:${Math.round(a.pos.x * 1e4)},${Math.round(a.pos.y * 1e4)},${Math.round(a.pos.z * 1e4)}:${a.alive() ? 1 : 0};`);
          let n = 0;
          for (const a of acts) {
            const x = a as unknown as { shot?: string; arrowProj?: { alive(): boolean } | null };
            if (!('arrowProj' in (a as object)) || !a.alive()) continue;
            if (x.shot === 'draw' || x.shot === 'release' || (x.arrowProj && x.arrowProj.alive())) n++;
          }
          max = Math.max(max, n);
          if (n >= 2) ge2 += 1 / 60;
          if (n >= 3) ge3 += 1 / 60;
        },
      });
      HS.push(`${kind} s${seed} ${HASH.toString(16)}`);
      if (MAIN[`king ${kind} s${seed}`] !== HASH.toString(16)) kdiff.push(`king ${kind} s${seed}: ${HASH.toString(16)} (main ${MAIN[`king ${kind} s${seed}`]})`);
      if (r.won) won++;
      if (r.died) died++;
      L.sort((p, q) => p.t - q.t);
      land += L.length;
      arrows += L.filter((l) => l.kind === 'enemyArrow').length;
      for (let i = 0; i < L.length; i++)
        for (let j = i + 1; j < L.length && L[j].t - L[i].t < 0.25 - 1e-9; j++) {
          if (L[j].id === L[i].id) continue;
          if (L[j].g !== L[i].g) cross++;
          else same++;
        }
    }
    console.log(`KINGHASH ${HS.splice(0).join(' · ')}`);
    console.log(`KINGPRESS ${kind} seeds 1–3: won ${won}, died ${died}; archers drawing / in flight at once max ${max}, ≥2 ${(ge2 / 3).toFixed(2)} s/run, ≥3 ${(ge3 / 3).toFixed(2)} s/run; landings ${land} (arrows ${arrows}); pairs < 0.25 s cross-group ${cross}, same-group ${same}`);
  }
  console.log(`IDENT the King: ${kdiff.length ? kdiff.join(' · ') : 'all identical to main'}`);
  expect(kdiff).toEqual([]);
});
