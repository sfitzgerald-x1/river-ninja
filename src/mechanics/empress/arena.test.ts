// HER REAL ARENA (the lead's measurement): the same bots and kit, in the lantern court of `buildAscent(1)` — her real
// spawn, her two guards at the level's posts, the real gate and wards (the game's gate controller), the lantern dais,
// the plinths and the channel — against the bench court (`empressCourt`) on the SAME seeds. MEASURE=1 only; an always-on
// smoke checks the fixture: her and her guards come from the level's spawns by their actual ids, and the bot reads them.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { fight, type FightOptions, type FightResult } from './bots';
import { DRAGON, TUNE } from './empress';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

let cachedJ: Level | null = null;
/** Her court ON THE JOURNEY (buildJourney(1, { arenas: ['A2'] })), spawns cut to her group. */
export function journeyCourtLevel(): Level {
  if (!cachedJ) {
    const L = buildJourney(Number(ENV.LSEED ?? 1), { arenas: ['A2'] });
    const her = L.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
    cachedJ = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((s) => s.groupId === her.groupId) } };
  }
  return { ...cachedJ, spawns: { ...cachedJ.spawns, enemies: cachedJ.spawns.enemies.map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
let cached: Level | null = null;
/** buildAscent(1) with its enemy spawns cut to her fort's group (her and her two guards); everything else as built. */
export function lanternCourtLevel(): Level {
  if (!cached) {
    const L = buildAscent(Number(ENV.LSEED ?? 1));
    const her = L.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
    cached = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((s) => s.groupId === her.groupId) } };
  }
  return { ...cached, spawns: { ...cached.spawns, enemies: cached.spawns.enemies.map((s) => ({ ...s, pos: { ...s.pos } })) } };
}

const cause = (k: string): string => {
  if (!k) return '?';
  if (k.startsWith('heavy/')) return 'guard ' + (k.slice(6) === 'enemySlash' ? 'cleave' : k.slice(6));
  const a = k.slice(8);
  return 'her ' + (a === 'bolt' ? 'fan' : a === 'enemySlash' ? 'two-cut' : a === 'burn' ? 'ground' : a);
};
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
function line(tag: string, rs: FightResult[]): string {
  const wins = rs.filter((r) => r.won);
  const by: Record<string, number> = {};
  for (const r of rs.filter((r) => r.died)) by[cause(r.killedBy)] = (by[cause(r.killedBy)] ?? 0) + 1;
  const mean = (f: (r: FightResult) => number) => (rs.reduce((s, r) => s + f(r), 0) / rs.length).toFixed(2);
  const ends: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.dragonEnds)) ends[k] = (ends[k] ?? 0) + (v ?? 0);
  const dragon = `casts by pattern: fan ${mean((r) => r.castsBy.fan)}, line ${mean((r) => r.castsBy.line)}, ring ${mean((r) => r.castsBy.ring)} · dragons ${mean((r) => r.dragons)} per fight, pips lost to them ${mean((r) => r.dragonHits)}, ends ${JSON.stringify(ends)}, fights with a guard in his way ${rs.filter((r) => r.guardInWay > 0).length}`;
  return `${tag}: won ${wins.length}/${rs.length} · median win ${med(wins.map((r) => r.t)).toFixed(1)} s · deaths ${JSON.stringify(by)} · regen ${mean((r) => r.regenPips)} · berserks ${mean((r) => r.berserks)} · breaks ${mean((r) => r.breaks)} · casts ${mean((r) => r.casts)} · hops/min ${mean((r) => r.hopsPerMin)} · wards up ${mean((r) => r.wardUp)} s · he within 1 m of a ward ${mean((r) => r.atWard)} s · outside the court ${mean((r) => r.outside)} s · died at a ward ${rs.filter((r) => r.diedAtWard).length} · ${dragon}`;
}

afterEach(() => {
  DRAGON.on = false;
});

describe('the Empress in her REAL arena (the lantern court of the ascent)', () => {
  // (a real fight on the full level build: 9–17 s locally, past vitest's default 30 s on a loaded CI runner — #395, #396;
  // its fight is 15 s now, which still shows her casting and the bot using its kit, and it has an explicit timeout)
  it('fixture: her and her two guards are the level\'s own spawns (actual ids), the bot starts inside the gate and fights', { timeout: 120_000 }, () => {
    const L = lanternCourtLevel();
    const ids = L.spawns.enemies.map((s) => `${s.id}:${s.kind}/${s.class ?? s.boss}`);
    expect(L.spawns.enemies.length, ids.join(' ')).toBe(3);
    const r = fight('decent', 1, { arena: L, berserk: true, maxTime: 25 }); // (25 s: with her window spent on the floor (EMPRESS-FAIR) the bot's first Berserk comes after 15 s on this seed)
    console.log(`[arena smoke] ${ids.join(' ')} · ${JSON.stringify({ t: r.t, won: r.won, died: r.died, casts: r.casts, berserks: r.berserks, shurikens: r.shurikensThrown, hits: r.shurikenHitsOnHer, herHp: r.empressHp, pips: r.pipsLost })}`);
    expect(r.casts, 'she casts at him in her real court').toBeGreaterThan(0);
    expect(r.berserks, 'the bot reads its kit in the real court').toBeGreaterThan(0);
  });
  it.runIf(ENV.MEASURE === '1' && !!ENV.SET)('set: one bot, one frame, a seed range', { timeout: 14_400_000 }, () => {
    if (ENV.HP) TUNE.hp = Number(ENV.HP);
    // EMPRESS-FAIR R3 / R4 levers (bench switches)
    if (ENV.WINDOW) TUNE.punishWindow = Number(ENV.WINDOW);
    if (ENV.AWC) TUNE.afterWindowCd = Number(ENV.AWC);
    if (ENV.SEQ) TUNE.seqChance = Number(ENV.SEQ);
    if (ENV.DRAGON === '1') DRAGON.on = true;
    const [a, b] = ENV.SET!.split('-').map(Number);
    const bot = ENV.BOT ?? 'decent';
    const rs: FightResult[] = [];
    let climbed = 0;
    let sensedFights = 0;
    let lostStillOver10 = 0;
    let lostStillMaxAll = 0;
    let ringFights = 0;
    let ringsCast = 0;
    let ringHits = 0;
    let swordDmg = 0;
    let shurDmg = 0;
    let windows = 0;
    let windowHits = 0;
    let fightTime = 0;
    const FX = { attempted: 0, jumped: 0, ticked: 0 };
    let kill1 = 0;
    const idleList: string[] = [];
    const TB = { published: 0, delivered: 0, cancelled: 0 };
    const BB: Record<string, number> = {};
    let NWO = 0;
    let NWOR = 0;
    let kill2 = 0;
    const W = { offered: 0, near: 0, attempted: 0, landed: 0, hits: 0, pipsIn: {} as Record<string, number>, pipsAfter: {} as Record<string, number>, why: {} as Record<string, number> };
    for (let s = a; s <= b; s++) {
      const o: FightOptions = { berserk: true, maxTime: 180, arena: ENV.WHERE === 'arena' ? lanternCourtLevel() : journeyCourtLevel() };
      if (ENV.READ === '1') o.readMeteor = true;
      if (ENV.WINUSE === '0') o.useWindow = false;
      if (ENV.JUMP === '0') o.jumpFire = false;
      // the game's own gate controller (it swings shut behind him, ≈ 0.9 s); without it the tests' legacy close
      if (ENV.SWING === '1') (o as { swing?: boolean }).swing = true;
      // HEART PIPS (#401): the pips he arrives with (start and cap)
      if (ENV.PIPS) o.setup = (w) => {
        const h = (w.player as unknown as { health: { max: number; hp: number } }).health;
        h.max = h.hp = Number(ENV.PIPS);
      };
      if (bot === 'rush') (o as { rush?: boolean }).rush = true;
      if (bot === 'spam') (o as { kitOnly?: boolean }).kitOnly = true;
      let mE = 0;
      let sT = 0;
      let lS = 0;
      let rC = 0;
      let rH = 0;
      let hooked = false;
      let wasOpen = false;
      let guardsKilled = 0;
      o.onStep = (w) => {
        const Eh = w.empress as unknown as { windowOpen?: boolean; windowUntil?: number };
        if (!hooked) {
          hooked = true;
          w.sim.events.on('hit', (e) => {
            if (e.targetId !== w.empress.id || e.attackerId !== w.player.id || !e.damage) return;
            if (e.kind === 'shuriken') shurDmg += e.damage;
            else if (e.kind !== 'fire') {
              swordDmg += e.damage;
              if (Eh.windowOpen && w.sim.time < (Eh.windowUntil ?? -Infinity)) windowHits++;
            }
          });
        }
        guardsKilled = w.heavies.filter((h) => !h.alive()).length;
        if (Eh.windowOpen && !wasOpen) windows++;
        wasOpen = !!Eh.windowOpen;
        const st = (w.empress as unknown as { stats: { meteors: number; sensedTicks?: number; lostStillMax?: number; senseRings?: number; senseRingHits?: number } }).stats;
        rC = st.senseRings ?? 0;
        rH = st.senseRingHits ?? 0;
        mE = st.meteors;
        sT = st.sensedTicks ?? 0;
        lS = st.lostStillMax ?? 0;
      };
      const r = fight(bot === 'skilled' ? 'skilled' : bot === 'spam' ? 'spam' : 'decent', s, o);
      if (mE > 0) climbed++;
      if (sT > 0) sensedFights++;
      if (lS > 10) lostStillOver10++;
      lostStillMaxAll = Math.max(lostStillMaxAll, lS);
      if (rC > 0) ringFights++;
      ringsCast += rC;
      ringHits += rH;
      rs.push(r);
      if (guardsKilled >= 1) kill1++;
      if (guardsKilled >= 2) kill2++;
      fightTime += r.t;
      if (r.fireX) for (const k of ['attempted', 'jumped', 'ticked'] as const) FX[k] += r.fireX[k];
      // the bench's own guard: a bot that looked for a way out of fire and NEVER found one is a broken search (a court box
      // that refuses every point), not a fight: fail the run
      // the tells' own audit: every tell she published was settled once (delivered or cancelled) or is still live as the
      // fight ends; never twice — a fight that breaks it fails the run
      if (r.tells && (r.tells.double > 0 || r.tells.published !== r.tells.delivered + r.tells.cancelled + r.tells.live)) throw new Error(`seed ${s}: her tells ${JSON.stringify(r.tells)} — published ≠ delivered + cancelled + live, or one settled twice`);
      if (r.tells) for (const k of ['published', 'delivered', 'cancelled'] as const) TB[k] += r.tells[k];
      if ((r.idleMax ?? 0) > 3) idleList.push(`seed ${s} ${r.idleMax.toFixed(1)} s`);
      if (r.safeAsk && r.safeAsk.asked > 0 && r.safeAsk.found === 0) throw new Error(`seed ${s}: the bot's safe-spot search was asked ${r.safeAsk.asked} times in fire and never found a point`);
      for (const [k, v] of Object.entries(r.burnBy ?? {})) BB[k] = (BB[k] ?? 0) + v;
      NWO += r.noWayOut ?? 0;
      NWOR += r.noWayOutRing ?? 0;
      if (r.win) {
        for (const k of ['offered', 'near', 'attempted', 'landed', 'hits'] as const) W[k] += r.win[k];
        for (const [k, v] of Object.entries(r.win.pipsIn)) W.pipsIn[k] = (W.pipsIn[k] ?? 0) + v;
        for (const [k, v] of Object.entries(r.win.pipsAfter)) W.pipsAfter[k] = (W.pipsAfter[k] ?? 0) + v;
        for (const [k, v] of Object.entries(r.win.why ?? {})) W.why[k] = (W.why[k] ?? 0) + v;
      }
      if (ENV.PERSEED) console.log(`SEED ${s}: ${r.won ? 'won' : r.died ? 'died' : 'ran out'} at ${r.t.toFixed(3)} s · her hp ${r.empressHp} · pips lost ${r.pipsLost} · killed by ${r.killedBy || '-'} · regen ${r.regenPips} · longest hurt quiet ${r.longestHurtQuiet.toFixed(1)} s · dragons ${r.dragons} · dragon hits ${r.dragonHits}`);
    }
    const timeouts = rs.filter((r) => !r.won && !r.died).length;
    if (idleList.length) console.log(`IDLE (her longest idle, engaged, seeing him: over 3 s) ${idleList.join('; ')}`);
    console.log(line(`SET pips ${ENV.PIPS ?? 'default'} (guards killed: ≥ 1 in ${kill1}, both in ${kill2} fights — a player arriving with 24 / 23 kills crosses 25 mid-fight) hp ${TUNE.hp} window ${TUNE.punishWindow} awc ${TUNE.afterWindowCd} seq ${TUNE.seqChance} ${ENV.READ === '1' ? 'bot reads the meteor' : "today's bot"} ${ENV.WHERE} lseed ${ENV.LSEED ?? 1} ${bot} seeds ${a}–${b} (timeouts ${timeouts}; fights with a meteor ${climbed}; fights where she sensed him unseen ${sensedFights}; fights where she stood still, lost, > 10 s ${lostStillOver10}, longest ${lostStillMaxAll.toFixed(1)} s; fights with a sensed ring ${ringFights}, sensed rings ${ringsCast}, of them hit ${ringHits}; her health lost to the sword ${(swordDmg / (fightTime / 60)).toFixed(1)} / min, to shurikens ${(shurDmg / (fightTime / 60)).toFixed(1)} / min; punish windows ${windows}, sword hits in them ${windowHits} (${(windowHits / Math.max(1, windows)).toFixed(2)} per window); the bot ${ENV.WINUSE === '0' ? 'IGNORES' : 'USES'} the window: offered ${W.offered} (within 12 m ${W.near}), attempted ${W.attempted}, landed ${W.landed}, sword hits ${W.hits}; pips lost committed to a window ${JSON.stringify(W.pipsIn)}, in the 2 s after a window hit ${JSON.stringify(W.pipsAfter)}; why not ${JSON.stringify(W.why)}; low-fire crossings ${ENV.JUMP === '0' ? '(the bot stops at fire)' : `attempted ${FX.attempted}, jumped ${FX.jumped}, ticked ${FX.ticked}`}; burn ticks by pattern ${JSON.stringify(BB)}; in fire with no way out ${NWO.toFixed(1)} s (with her ring lit ${NWOR.toFixed(1)} s); casts per fight ${(rs.reduce((q, r) => q + r.casts, 0) / rs.length).toFixed(2)}; tells published ${TB.published} = delivered ${TB.delivered} + cancelled ${TB.cancelled} + live at the end)`, rs));
    // her idle answer's guard: a fight in which she stood idle over 6 s (engaged, seeing him, started nothing) fails the run
    const idleOver6 = rs.filter((r) => (r.idleMax ?? 0) > 6).length;
    if (idleOver6 && ENV.IDLEFAIL !== '0') throw new Error(`${idleOver6} fight(s) with her idle over 6 s (see IDLE above)`);
  });
  it.runIf(ENV.MEASURE === '1' && !ENV.SET)('rows: real arena against the bench court, seeds 1–40', { timeout: 14_400_000 }, () => {
    if (ENV.HP) TUNE.hp = Number(ENV.HP); // (her health under test; her default is EMPRESS.hp)
    const kinds = (ENV.KINDS ?? 'decent,skilled').split(',') as ('decent' | 'skilled')[];
    const where = (ENV.WHERE ?? 'arena,bench').split(',');
    for (const kind of kinds)
      for (const w of where) {
        const rs: FightResult[] = [];
        for (let s = 1; s <= 40; s++) {
          const o: FightOptions = { berserk: true, maxTime: 180 };
          if (w === 'arena') o.arena = lanternCourtLevel();
          if (w === 'journey') o.arena = journeyCourtLevel();
          if (w === 'arenaNoWards') { const L = lanternCourtLevel(); o.arena = { ...L, forts: L.forts.map((f) => ({ ...f, wards: [] })) }; }
          rs.push(fight(kind, s, o));
        }
        console.log(line(`ARENA hp ${TUNE.hp} ${w} ${kind} seeds 1–40`, rs));
      }
  });
});
