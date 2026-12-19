// THE KING CLOSES LIKE A BIG MAN CHASING YOU (user, from play: "a slow crab walk … he needs to put his shoulders into
// it"). Beyond KING_AI.runFrom he closes at his run (BANDIT_KING.pursuit.runSpeed); while he moves outside his tells and
// openings his body turns onto his travel at KING_AI.moveTurnRate; the view says 'run' when he runs. His tells, swings,
// releases and recoveries keep their length tick for tick (against KING_TEST.legacyCamp, the pre-change King).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { BANDIT_KING } from '../shared/tuning';
import { kingSpawn } from './arena';
import { ascentCampLevel } from './ascent';
import { fight } from './bots';
import { bossHoldsSquad } from './common';
import { isKing, KING_AI, KING_TEST, type BanditKing, type KingAttack } from './king';
import { at, flatLevel, setup } from './kingkit';

vi.setConfig({ testTimeout: 120_000 });
afterEach(() => void (KING_TEST.legacyCamp = false));

const ATTACK_STATES = new Set(['tell', 'retell', 'swing', 'release', 'recover', 'stun', 'stagger', 'charge', 'leap']);
const offAxis = (k: BanditKing, vx: number, vz: number): number => {
  const sp = Math.hypot(vx, vz);
  const f = { x: Math.sin(k.yaw), z: Math.cos(k.yaw) };
  return (Math.acos(Math.max(-1, Math.min(1, (vx * f.x + vz * f.z) / sp))) * 180) / Math.PI;
};

/** The King engaged in his camp while the player (immortal, moved by hand) runs a square round him at 6 m/s. */
function squareChase(legacy: boolean) {
  KING_TEST.legacyCamp = legacy;
  const w = setup([kingSpawn()], at(0, 0, 10), ascentCampLevel(), Math.PI, { henchmen: false });
  const k = w.king();
  w.run(0.1);
  k.notice(w.ctx(), w.player.pos, 'hit');
  const corners: Vec3[] = [at(-9, 0, 10), at(-9, 0, -8), at(9, 0, -8), at(9, 0, 10)];
  let ci = 0;
  let prev = { x: k.pos.x, z: k.pos.z };
  const offs: number[] = [];
  const stretches: number[] = [];
  let run = 0;
  const farSpeeds: number[] = [];
  let sawRun = false;
  let yawMatches = true;
  w.run(14, undefined, () => {
    const p = w.player.pos;
    const to = corners[ci % corners.length];
    const d = distXZ(p, to);
    const s = Math.min(d, 6 * FIXED_DT);
    if (d < 0.05) ci++;
    else {
      p.x += ((to.x - p.x) / d) * s;
      p.z += ((to.z - p.z) / d) * s;
    }
    w.player.health.hp = w.player.health.max;
    const vx = (k.pos.x - prev.x) / FIXED_DT;
    const vz = (k.pos.z - prev.z) / FIXED_DT;
    prev = { x: k.pos.x, z: k.pos.z };
    const v = k.view();
    if (v.yaw !== k.yaw) yawMatches = false;
    if (v.anim === 'run') sawRun = true;
    const st = k.currentState();
    const sp = Math.hypot(vx, vz);
    if (sp > 0.5 && !ATTACK_STATES.has(st)) {
      const o = offAxis(k, vx, vz);
      offs.push(o);
      if (o > 45) run++;
      else if (run) {
        stretches.push(run * FIXED_DT);
        run = 0;
      }
      if (st === 'approach' && distXZ(k.pos, p) > KING_AI.runFrom + 1) farSpeeds.push(sp);
    } else if (run) {
      stretches.push(run * FIXED_DT);
      run = 0;
    }
  });
  if (run) stretches.push(run * FIXED_DT);
  const share = offs.filter((o) => o > 45).length / Math.max(1, offs.length);
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
  return { share, longest: stretches.length ? Math.max(...stretches) : 0, farSpeed: med(farSpeeds), samples: offs.length, sawRun, yawMatches };
}

/** A straight approach in his camp: the player stands `dist` m off; his speed while closing beyond runFrom + 1 m. */
function straightApproach(legacy: boolean, dist: number) {
  KING_TEST.legacyCamp = legacy;
  const w = setup([kingSpawn()], at(0, 0, 0), ascentCampLevel(), Math.PI, { henchmen: false });
  const k = w.king();
  w.player.pos.x = k.pos.x + Math.sin(k.yaw) * dist;
  w.player.pos.z = k.pos.z + Math.cos(k.yaw) * dist;
  w.run(0.1);
  k.notice(w.ctx(), w.player.pos, 'hit');
  let prev = { x: k.pos.x, z: k.pos.z };
  const speeds: number[] = [];
  let t = 0;
  w.run(4, undefined, () => {
    w.player.health.hp = w.player.health.max;
    const sp = Math.hypot(k.pos.x - prev.x, k.pos.z - prev.z) / FIXED_DT;
    prev = { x: k.pos.x, z: k.pos.z };
    if (k.currentState() === 'approach' && distXZ(k.pos, w.player.pos) > KING_AI.runFrom + 1) {
      speeds.push(sp);
      t += FIXED_DT;
    }
  });
  return { peak: speeds.length ? Math.max(...speeds) : 0, secs: t };
}

describe('the King closes like a big man chasing you', () => {
  it('a straight approach from 16 m: beyond runFrom + 1 m he reaches his run (today: his walk) before he picks his attack', () => {
    const before = straightApproach(true, 16);
    const after = straightApproach(false, 16);
    console.log(`[review33] straight approach from 16 m: before peak ${before.peak.toFixed(2)} m/s over ${before.secs.toFixed(2)} s; after ${after.peak.toFixed(2)} m/s over ${after.secs.toFixed(2)} s`);
    expect(before.peak).toBeLessThanOrEqual(BANDIT_KING.walkSpeed + 0.05);
    expect(after.peak).toBeGreaterThanOrEqual(0.95 * BANDIT_KING.pursuit.runSpeed);
  });

  it('out of reach he RUNS at the player facing his travel; the view says run; ≤ 10 % of moving samples > 45° off his facing, none for > 0.5 s', () => {
    const before = squareChase(true);
    const after = squareChase(false);
    console.log(
      `[review33] square chase — before: ${(100 * before.share).toFixed(1)} % > 45° off (${before.samples} samples), longest ${before.longest.toFixed(2)} s, approach speed beyond ${KING_AI.runFrom + 1} m ${before.farSpeed.toFixed(2)} m/s; after: ${(100 * after.share).toFixed(1)} % (${after.samples}), longest ${after.longest.toFixed(2)} s, ${after.farSpeed.toFixed(2)} m/s`,
    );
    expect(after.samples).toBeGreaterThan(60);
    expect(after.share).toBeLessThanOrEqual(0.1);
    expect(after.longest).toBeLessThanOrEqual(0.5);
    expect(after.farSpeed).toBeGreaterThan(before.farSpeed * 1.5); // (the square's turns and his attacks interrupt the run: the straight approach pins the speed)
    expect(after.sawRun).toBe(true);
    expect(after.yawMatches).toBe(true); // the view's yaw is his body yaw
  });

  it('the gait has hysteresis: a player hovering round the run threshold (7.5 m) makes no flicker — every gait keeps at least gaitMin, ≤ 2 changes a second', () => {
    const w = setup([kingSpawn()], at(0, 0, 0), ascentCampLevel(), Math.PI, { henchmen: false });
    const k = w.king();
    w.run(0.1);
    k.notice(w.ctx(), w.player.pos, 'hit');
    const changesAt: number[] = [];
    let last = '';
    w.run(8, undefined, () => {
      // the player keeps himself 6.7–8.3 m from the King, swinging in and out at 1.5 Hz
      const want = KING_AI.runFrom + 0.8 * Math.sin(2 * Math.PI * 1.5 * w.sim.time);
      const dx = w.player.pos.x - k.pos.x;
      const dz = w.player.pos.z - k.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      w.player.pos.x = k.pos.x + (dx / d) * want;
      w.player.pos.z = k.pos.z + (dz / d) * want;
      w.player.health.hp = w.player.health.max;
      if (k.currentState() !== 'approach') {
        last = '';
        return;
      }
      const a = k.view().anim;
      if ((a === 'run' && last === 'walk') || (a === 'walk' && last === 'run')) changesAt.push(w.sim.time);
      last = a;
    });
    const gaps = changesAt.slice(1).map((t, i) => t - changesAt[i]);
    console.log(`[review33] hover at ${KING_AI.runFrom} m: ${changesAt.length} gait changes in 8 s; shortest gap ${gaps.length ? Math.min(...gaps).toFixed(2) : '–'} s`);
    expect(changesAt.length / 8).toBeLessThanOrEqual(2);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(KING_AI.gaitMin - 1e-6);
  });

  it('a tell begun from his run starts planted (no carried slide) and covers what the pre-change King covers from standing', () => {
    // natural: a straight approach from 13 m — he picks his attack while running
    const w = setup([kingSpawn()], at(0, 0, 0), ascentCampLevel(), Math.PI, { henchmen: false });
    const k = w.king();
    w.player.pos.x = k.pos.x + Math.sin(k.yaw) * 13;
    w.player.pos.z = k.pos.z + Math.cos(k.yaw) * 13;
    w.run(0.1);
    k.notice(w.ctx(), w.player.pos, 'hit');
    let before = 0;
    let first: { a: string; v: number; covered: number } | null = null;
    let from: { x: number; z: number } | null = null;
    let done = false;
    w.run(3, undefined, () => {
      w.player.health.hp = w.player.health.max;
      if (done) return;
      const st = k.currentState();
      const v = k.view().vel;
      const sp = Math.hypot(v.x, v.z);
      if (st === 'tell' && !first) {
        first = { a: k.debugInfo().attack ?? '?', v: sp, covered: 0 };
        from = { x: k.pos.x, z: k.pos.z };
      } else if (first && st === 'tell') first.covered = Math.hypot(k.pos.x - from!.x, k.pos.z - from!.z);
      else if (first) done = true;
      else before = sp;
    });
    expect(first).not.toBeNull();
    const f = first as unknown as { a: KingAttack; v: number; covered: number };
    // the pre-change King, the same attack forced from standing at the same distance
    KING_TEST.legacyCamp = true;
    const w0 = setup([kingSpawn()], at(0, 0, 0), ascentCampLevel(), Math.PI, { henchmen: false });
    const k0 = w0.king();
    w0.player.pos.x = k0.pos.x + Math.sin(k0.yaw) * 9;
    w0.player.pos.z = k0.pos.z + Math.cos(k0.yaw) * 9;
    w0.run(0.1);
    k0.notice(w0.ctx(), w0.player.pos, 'hit');
    w0.run(0.05);
    expect(k0.debugStartAttack(f.a, w0.ctx())).toBe(true);
    const s0 = { x: k0.pos.x, z: k0.pos.z };
    let covered0 = 0;
    w0.run(2, undefined, () => {
      if (k0.currentState() === 'tell') covered0 = Math.hypot(k0.pos.x - s0.x, k0.pos.z - s0.z);
    });
    console.log(`[review33] tell from a run: ${f.a} begun at ${before.toFixed(2)} m/s; first tick ${f.v.toFixed(2)} m/s; covered ${f.covered.toFixed(3)} m in the tell (pre-change King from standing: ${covered0.toFixed(3)} m)`);
    expect(before).toBeGreaterThanOrEqual(0.8 * BANDIT_KING.pursuit.runSpeed);
    expect(f.v).toBe(0);
    expect(f.covered).toBeCloseTo(covered0, 6);
  });

  it('no tell opens off target: at every tell\'s first tick he faces the player within tellAimDeg (decent fights, seeds 1–3); the pivot before it is published (turnDir / lookYaw)', () => {
    let worst = 0;
    let tells = 0;
    let retells = 0;
    let pivotTicks = 0;
    let pivotPublished = 0;
    for (const seed of [1, 2, 3]) {
      let last = '';
      fight('decent', seed, {
        camp: 'ascent',
        maxTime: 90,
        onStep: (w) => {
          const k = w.sim.actors.find(isKing) as BanditKing | undefined;
          if (!k || !k.alive()) return;
          const st = k.currentState();
          const v = k.view();
          if (st === 'approach' && v.lookYaw !== undefined) {
            pivotTicks++;
            if (v.turnDir === 1 || v.turnDir === -1) pivotPublished++;
          }
          if ((st === 'tell' || st === 'retell') && last !== st) {
            tells++;
            if (st === 'retell') retells++;
            worst = Math.max(worst, k.tellAimErrDeg());
          }
          last = st;
        },
      });
    }
    console.log(`[review33] tells opened: ${tells} (${retells} flurry follow-ups), worst facing error to the gate's target at a tell's first tick ${worst.toFixed(1)}°; pivot ticks ${pivotTicks} (${pivotPublished} with turnDir)`);
    expect(tells).toBeGreaterThan(20);
    expect(retells).toBeGreaterThan(5);
    expect(worst).toBeLessThanOrEqual(KING_AI.tellAimDeg + 1e-6);
    expect(pivotPublished).toBe(pivotTicks);
  });

  it('holdsAllies() (shared BossActor, the fort\'s post archers) says exactly what bossHoldsSquad tells his henchmen, every tick of a decent fight', () => {
    let ticks = 0;
    let held = 0;
    let differ = 0;
    fight('decent', 1, {
      camp: 'ascent',
      maxTime: 90,
      onStep: (w) => {
        const k = w.sim.actors.find(isKing) as BanditKing | undefined;
        if (!k) return;
        const a = k.holdsAllies();
        const b = bossHoldsSquad(w.ctx(), k.groupId);
        ticks++;
        if (a) held++;
        if (a !== b) differ++;
      },
    });
    console.log(`[review33] holdsAllies: ${held} of ${ticks} ticks held, ${differ} differing from bossHoldsSquad`);
    expect(held).toBeGreaterThan(60);
    expect(differ).toBe(0);
  });

  it('the transition into a follow-up re-tell or its pivot turns TOWARD the current target (never off it on the first frame, never the wrong way)', () => {
    const errTo = (k: BanditKing, p: { x: number; z: number }, yaw: number) => {
      let e = Math.abs(Math.atan2(p.x - k.pos.x, p.z - k.pos.z) - yaw) % (2 * Math.PI);
      if (e > Math.PI) e = 2 * Math.PI - e;
      return (e * 180) / Math.PI;
    };
    let retells = 0;
    let pivots = 0;
    let wrongWay = 0;
    let worstFirstFrame = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let last = '';
      let prevYaw = 0;
      fight('decent', seed, {
        camp: 'ascent',
        maxTime: 90,
        onStep: (w) => {
          const k = w.sim.actors.find(isKing) as BanditKing | undefined;
          if (!k || !k.alive()) return;
          const st = k.currentState();
          const yaw = k.view().yaw;
          if ((st === 'retell' || st === 'pivot') && last === 'swing') {
            const before = errTo(k, w.player.pos, prevYaw);
            const after = errTo(k, w.player.pos, yaw);
            if (after > before + 1e-6 && after > 0.5) wrongWay++;
            if (st === 'retell') {
              retells++;
              worstFirstFrame = Math.max(worstFirstFrame, k.tellAimErrDeg() - (before - after));
            } else pivots++;
          }
          last = st;
          prevYaw = yaw;
        },
      });
    }
    console.log(`[review33] swing → follow-up transitions: ${retells} re-tells, ${pivots} pivots; ${wrongWay} turned away from the target on the first frame`);
    expect(retells).toBeGreaterThan(10);
    expect(wrongWay).toBe(0);
  });

  it('a WIDE crossing during a flurry: the player drifts left through the tell, then jumps far right — the pivot\'s first step turns right (toward him), the re-tell opens aligned', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 0), yaw: 0, groupId: 9 }], at(0, 0, 2), flatLevel(), 0, { henchmen: false });
    const k = w.king();
    w.run(0.05);
    k.notice(w.ctx(), w.player.pos, 'hit');
    w.run(0.02);
    w.player.pos.x = 0;
    w.player.pos.z = 2;
    expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
    const ang = (a: number) => {
      w.player.pos.x = Math.sin(a) * 2;
      w.player.pos.z = Math.cos(a) * 2;
    };
    const errTo = (yaw: number) => {
      let e = Math.abs(Math.atan2(w.player.pos.x - k.pos.x, w.player.pos.z - k.pos.z) - yaw) % (2 * Math.PI);
      if (e > Math.PI) e = 2 * Math.PI - e;
      return (e * 180) / Math.PI;
    };
    let a = 0;
    let last = '';
    let prevYaw = k.yaw;
    let jumped = false;
    let firstPivot: { before: number; after: number } | null = null;
    let retellErr = -1;
    w.run(1.5, undefined, () => {
      w.player.health.hp = w.player.health.max;
      const st = k.currentState();
      if (st === 'tell') {
        a += (70 * Math.PI) / 180 / 30; // drifting to his left (+yaw) through the tell
        ang(a);
      } else if (st === 'swing' && !jumped) {
        jumped = true;
        ang((-80 * Math.PI) / 180); // far to his right
      }
      if (st === 'pivot' && last === 'swing' && !firstPivot) firstPivot = { before: errTo(prevYaw), after: errTo(k.yaw) };
      if (st === 'retell' && retellErr < 0) retellErr = k.tellAimErrDeg();
      last = st;
      prevYaw = k.yaw;
    });
    console.log(`[review33] wide crossing: first pivot step ${firstPivot ? `${(firstPivot as { before: number }).before.toFixed(1)}° → ${(firstPivot as { after: number }).after.toFixed(1)}°` : 'none'}; the re-tell opened at ${retellErr.toFixed(1)}°`);
    expect(firstPivot).not.toBeNull();
    const fp = firstPivot as unknown as { before: number; after: number };
    expect(fp.after).toBeLessThan(fp.before);
    expect(retellErr).toBeGreaterThanOrEqual(0);
    expect(retellErr).toBeLessThanOrEqual(KING_AI.tellAimDeg + 1e-6);
  });

  it('ONE GATE: in king.ts no tell state starts and no enemyTelegraph is emitted anywhere but openTell', async () => {
    const fs = (await import('node:' + 'fs/promises')) as { readFile(p: URL, e: string): Promise<string> };
    const src = await fs.readFile(new URL('./king.ts', import.meta.url), 'utf8');
    const body = (name: string) => {
      const i = src.indexOf(`  private ${name}(`);
      const j = src.indexOf('\n  }\n', i);
      return [i, j];
    };
    const [a, b] = body('openTell');
    expect(a).toBeGreaterThan(0);
    const outside = (re: RegExp) => [...src.matchAll(re)].filter((m) => m.index! < a || m.index! > b).length;
    expect(outside(/emit\('enemyTelegraph'/g)).toBe(0);
    expect(outside(/setState\('(tell|retell)'/g)).toBe(0);
    expect(outside(/setState\(state, len\)/g)).toBe(0);
  });

  it('a DEFERRED second charge stays pending: enraged, the player crossing at 12 m/s as the first charge ends — the second charge opens aligned, with its full tell', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 10), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    const k = w.king();
    w.run(0.1);
    k.notice(w.ctx(), w.player.pos, 'hit');
    // enraged (below BANDIT_KING.enrageBelow of his health: set directly, as the hit that would take him there does)
    (k as unknown as { health: { hp: number } }).health.hp = BANDIT_KING.hp * BANDIT_KING.enrageBelow - 5;
    (k as unknown as { enraged: boolean }).enraged = true;
    w.run(0.05);
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    const tells: { ticks: number; err: number }[] = [];
    let cur: { ticks: number; err: number } | null = null;
    let charges = 0;
    let pivotTicks = 0;
    let last = '';
    w.run(5, undefined, () => {
      w.player.health.hp = w.player.health.max;
      const st = k.currentState();
      // once his first charge is under way the player sprints across his line at 12 m/s
      if (charges >= 1) w.player.pos.x += 12 * FIXED_DT;
      if (st === 'charge' && last !== 'charge') charges++;
      if (charges === 1 && st === 'approach' && k.view().lookYaw !== undefined) pivotTicks++;
      if (st === 'tell' && last !== 'tell' && charges >= 1) {
        cur = { ticks: 0, err: k.tellAimErrDeg() };
        tells.push(cur);
      }
      if (st === 'tell' && cur) cur.ticks++;
      last = st;
    });
    console.log(`[review33] enraged pair with the player crossing at 12 m/s: ${charges} charges, ${pivotTicks} ticks pivoting onto him before the second; tells ${tells.map((t) => `${t.ticks} ticks at ${t.err.toFixed(1)}°`).join(', ')}`);
    expect(charges).toBeGreaterThanOrEqual(2);
    expect(pivotTicks).toBeGreaterThan(0); // the gate deferred it: he pivoted, and it stayed pending
    expect(tells.length).toBeGreaterThanOrEqual(1);
    const second = tells[0];
    expect(second.err).toBeLessThanOrEqual(KING_AI.tellAimDeg + 1e-6);
    expect(second.ticks).toBe(Math.ceil(BANDIT_KING.charge.telegraph * BANDIT_KING.enrageTellMul / FIXED_DT - 1e-9));
  });

  it('in a seeded decent fight no sideways stretch (velocity > 60° off his facing) lasts more than 1 s outside his attacks', () => {
    for (const seed of [1, 2, 3]) {
      let prev: { x: number; z: number } | null = null;
      let run = 0;
      let longest = 0;
      fight('decent', seed, {
        camp: 'ascent',
        maxTime: 90,
        onStep: (w) => {
          const k = w.sim.actors.find(isKing) as BanditKing | undefined;
          if (!k || !k.alive()) return;
          const vx = prev ? (k.pos.x - prev.x) / FIXED_DT : 0;
          const vz = prev ? (k.pos.z - prev.z) / FIXED_DT : 0;
          prev = { x: k.pos.x, z: k.pos.z };
          const st = k.currentState();
          if (Math.hypot(vx, vz) > 0.5 && !ATTACK_STATES.has(st) && st !== 'dormant' && offAxis(k, vx, vz) > 60) run++;
          else run = 0;
          longest = Math.max(longest, run * FIXED_DT);
        },
      });
      console.log(`[review33] decent seed ${seed}: longest sideways stretch ${longest.toFixed(2)} s`);
      expect(longest).toBeLessThanOrEqual(1.0);
    }
  });

  it('every tell, swing, release and recovery keeps its length tick for tick (against the pre-change King)', () => {
    const seq = (legacy: boolean, a: KingAttack, dist: number): string => {
      KING_TEST.legacyCamp = legacy;
      const w = setup([kingSpawn()], at(0, 0, 0), ascentCampLevel(), Math.PI, { henchmen: false });
      const k = w.king();
      // the player stands `dist` m in front of his post
      w.player.pos.x = k.pos.x + Math.sin(k.yaw) * dist;
      w.player.pos.z = k.pos.z + Math.cos(k.yaw) * dist;
      w.run(0.1);
      k.notice(w.ctx(), w.player.pos, 'hit');
      w.run(0.05);
      expect(k.debugStartAttack(a, w.ctx())).toBe(true);
      const out: string[] = [];
      let last = '';
      let n = 0;
      let left = 0;
      w.run(6, undefined, () => {
        w.player.health.hp = w.player.health.max;
        const st = k.currentState();
        if (left > 0) return;
        if (st === 'approach' || st === 'hold') {
          if (last) out.push(`${last}×${n}`);
          last = '';
          left = 1;
          return;
        }
        if (st === last) n++;
        else {
          if (last) out.push(`${last}×${n}`);
          last = st;
          n = 1;
        }
      });
      return out.join(' ');
    };
    for (const [a, dist] of [['flurry', 3], ['chop', 6], ['charge', 9], ['throw', 11]] as [KingAttack, number][]) {
      const before = seq(true, a, dist);
      const after = seq(false, a, dist);
      console.log(`[review33] ${a}: ${after}`);
      expect(after.length).toBeGreaterThan(0);
      expect(after).toBe(before);
    }
  });
});
