// Regressions for the re-review of f02f485 (reviewer 224ad52a): B4 stepped roofs (support sweep vs MOVE.snapDown), B5
// the timed follow-up after a direct dive hit under real hit-stop, S2 the cutArrow cue vs the real executable window,
// S3 occluded-lock cues. (S1, the falling charger's ledge grab, is seam.test.ts's original fixture.)
import { describe, expect, it } from 'vitest';
import type { ControlCue } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, DROP } from '../shared/tuning';
import { buildRiverValley } from '../../world/riverValley';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const cues = (w: Arena): ControlCue[] => (w.kit.combat.hud() as { affordances?: ControlCue[] }).affordances ?? [];
const swipes = (w: Arena) => w.events('swipe') as { comboIndex: number; rhythm?: string }[];
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true };

/** A dummy that never moves. */
class PinnedDummy extends TrainingDummy {
  private home: { x: number; z: number } | null = null;
  override update(ctx: Parameters<TrainingDummy['update']>[0]): void {
    super.update(ctx);
    if (!this.home) this.home = { x: this.pos.x, z: this.pos.z };
    this.pos.x = this.home.x;
    this.pos.z = this.home.z;
    this.vel.x = 0;
    this.vel.z = 0;
  }
}

/** A host that applies hit-stop as src/game/main.ts does: dt × scale for `duration` real seconds after a timeScale. */
const hitStopHost = (w: Arena) => {
  let slowT = 0;
  let scale = 1;
  w.sim.events.on('timeScale', (e) => {
    scale = e.scale;
    slowT = e.duration;
  });
  return (i = emptyInput()) => {
    let dt = FIXED_DT;
    if (slowT > 0) {
      slowT -= FIXED_DT;
      dt = FIXED_DT * scale;
    }
    w.step(i, 1, dt);
  };
};

// ---------------------------------------------------------------------------------------------------------- B4
describe('B4: a stepped roof (0.4 m lip, then a lethal edge) never launches an attack step over it', () => {
  useDepth(ALL_ON);
  // lower tier top y 5 (z −8 … 0, lethal edge at z 0); upper tier top y 5.4 (z −8 … −1.5): a 0.4 m lip > MOVE.snapDown
  const tower = (l: { solids: unknown[] }) => {
    const s = l.solids as ReturnType<typeof wall>[];
    s.push(wall(9950, -26, 0, -8, -14, 5, 0));
    s.push(wall(9951, -26, 5, -8, -14, 5.4, -1.5));
  };
  const DISTS = [0.1, 0.3, 0.5, 0.7, 0.9, 1.2, 1.5, 2.0];
  const run = (move: 'swipe 1' | 'swipe 2' | 'swipe 3' | 'riposte' | 'spin', d: number) => {
    const w = makeArena(real, AT(-20, -1.5 - d, 5.4), 0, [], tower as never);
    w.settle();
    let minY = Infinity;
    const track = () => (minY = Math.min(minY, w.p.pos.y));
    const stepN = (n: number, i = emptyInput()) => {
      for (let k = 0; k < n; k++) {
        w.step(i);
        track();
      }
    };
    if (move === 'riposte') {
      w.sim.events.emit('perfectDodge', { id: w.p.id, pos: { ...w.p.pos } });
      w.tap('attack');
    } else if (move === 'spin') {
      w.step(w.input([], ['attack']));
      stepN(stepAt(COMBAT.chargeFull) + 2, w.input(['attack']));
      w.step(w.input([], [], ['attack']));
    } else {
      const k = Number(move.slice(-1));
      for (let s = 0; s < k; s++) {
        if (s > 0) {
          const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
          let n = 0;
          while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) {
            w.step();
            track();
          }
          w.step();
        }
        w.tap('attack');
        track();
      }
    }
    stepN(60);
    return { minY, endY: w.p.pos.y };
  };
  it('swipe 1 / 2 / 3, riposte and spin at 8 distances from the lip: no fall (the roof matrix)', () => {
    const table: string[] = [];
    let falls = 0;
    for (const move of ['swipe 1', 'swipe 2', 'swipe 3', 'riposte', 'spin'] as const) {
      const row: string[] = [];
      for (const d of DISTS) {
        const r = run(move, d);
        const fell = r.minY < 5.4 - 1;
        if (fell) falls++;
        row.push(fell ? 'FALL' : r.endY > 5.3 ? 'top' : 'lip');
      }
      table.push(`${move.padEnd(8)} ${row.join(' ')}`);
    }
    console.log(`[roof matrix] distances ${DISTS.join(' / ')} m from the 0.4 m lip\n${table.join('\n')}`);
    expect(falls).toBe(0);
  });
  it('the real valley repro (solid 138, spawn (98, 32.4, 89.4) facing +Z): a full-charge spin with no stick stays on the roof', () => {
    const w = makeArena(real, AT(98, 89.4, 32.4), 0, [], (l) => Object.assign(l, buildRiverValley()));
    w.settle();
    const y0 = w.p.pos.y;
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), stepAt(COMBAT.chargeFull) + 2);
    w.step(w.input([], [], ['attack']));
    let minY = Infinity;
    for (let k = 0; k < 60; k++) {
      w.step();
      minY = Math.min(minY, w.p.pos.y);
    }
    expect(w.events('chargeRelease')).toHaveLength(1);
    expect(minY).toBeGreaterThan(y0 - 1);
  });
});

// ---------------------------------------------------------------------------------------------------------- B5
describe('B5: every press the rhythm window advertises is accepted, under REAL hit-stop (dive, swipe, riposte)', () => {
  useDepth(ALL_ON);
  /** Ticks (after the anchor) whose press starts the follow-up as a TIMED swipe. */
  const sweep = (setup: (w: Arena, step: (i?: ReturnType<Arena['input']>) => void) => void, ticks: number[], withStop: boolean, spawnY = 0) => {
    const ok: number[] = [];
    for (const k of ticks) {
      const w = makeArena(real, AT(-20, 0, spawnY), 0);
      const host = withStop ? hitStopHost(w) : (i = emptyInput()) => w.step(i);
      setup(w, host);
      const before = swipes(w).length;
      for (let s = 0; s < k - 1; s++) host();
      host(w.input([], ['attack']));
      host(w.input([], [], ['attack']));
      for (let s = 0; s < 40; s++) host();
      const next = swipes(w)[before];
      if (next && next.rhythm === 'timed') ok.push(k);
    }
    return ok;
  };
  const table: string[] = [];
  it('after a direct 4 m drop hit: press ticks 6–15 after the impact all become a timed swipe 2', () => {
    const ticks = Array.from({ length: 10 }, (_, k) => 6 + k);
    const dive = (w: Arena, host: (i?: ReturnType<Arena['input']>) => void) => {
      // released ≈ 4 m above a pinned dummy (spawned in the air): a direct hit
      w.sim.add(new PinnedDummy(dummy(50, AT(-20, 1.0), { hp: 9999 }))); // (beside the feet column: the soft aim pulls the dive onto it)
      host();
      host(w.input([], ['attack']));
      let n = 0;
      while (!w.log.some((e) => (e[0] as string) === 'dropImpact') && n++ < 120) host();
      expect(w.log.find((e) => (e[0] as string) === 'dropImpact')![1]).toMatchObject({ direct: true });
    };
    for (const stop of [false, true]) {
      const ok = sweep(dive, ticks, stop, 4.02);
      table.push(`dive ${stop ? 'hit-stop' : 'fixed dt'}: ${ok.join(',')}`);
      expect(ok, `hit-stop ${stop}`).toEqual(ticks);
    }
    expect(DROP.landHit).toBeGreaterThan(0);
  });
  it('after a connecting swipe 1 and after a riposte: every advertised tick is accepted (with and without hit-stop)', () => {
    const s0 = COMBAT.swipes[0];
    const windowTicks = (startupActive: number) => {
      const a = Math.ceil((startupActive + 0.1) / FIXED_DT);
      const b = Math.floor((startupActive + 0.26) / FIXED_DT);
      return Array.from({ length: b - a + 1 }, (_, k) => a + k);
    };
    const swing = (w: Arena, host: (i?: ReturnType<Arena['input']>) => void) => {
      w.sim.add(new PinnedDummy(dummy(50, AT(-20, 1.5), { hp: 9999 })));
      host();
      host(w.input([], ['attack']));
      host(w.input([], [], ['attack']));
    };
    const ripo = (w: Arena, host: (i?: ReturnType<Arena['input']>) => void) => {
      w.sim.add(new PinnedDummy(dummy(50, AT(-20, 1.5), { hp: 9999 })));
      host();
      w.sim.events.emit('perfectDodge', { id: w.p.id, pos: { ...w.p.pos } });
      host(w.input([], ['attack']));
      host(w.input([], [], ['attack']));
    };
    for (const stop of [false, true]) {
      // (the anchor is the swipe's press: the sweep counts ticks from the step after the release)
      const sw = windowTicks(s0.startup + s0.active).map((t) => t - 1);
      const okSw = sweep(swing, sw, stop);
      table.push(`swipe ${stop ? 'hit-stop' : 'fixed dt'}: window ${sw[0]}–${sw.at(-1)} → ${okSw.join(',')}`);
      expect(okSw, `swipe, hit-stop ${stop}`).toEqual(sw);
      const rp = windowTicks(0.03 + s0.active).map((t) => t - 1);
      const okRp = sweep(ripo, rp, stop);
      table.push(`riposte ${stop ? 'hit-stop' : 'fixed dt'}: window ${rp[0]}–${rp.at(-1)} → ${okRp.join(',')}`);
      expect(okRp, `riposte, hit-stop ${stop}`).toEqual(rp);
    }
    console.log(`[tick sweep]\n${table.join('\n')}`);
  });
});

// ---------------------------------------------------------------------------------------------------------- S2
describe('S2: the cutArrow cue matches the REAL executable window (head-on arrows, real player)', () => {
  useDepth(ALL_ON);
  const shoot = (w: Arena, d: number) =>
    throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: d }, vel: { x: 0, y: 0, z: -34 }, damage: 1, hitKind: 'enemyArrow', gravity: 0, kind: 'arrow', radius: 0.12, life: 1.6 });
  it('12 / 18 / 20 / 28 m: a cue shown before tick k ⇒ a press on tick k cuts; ≥ 6 of the good ticks are advertised', () => {
    const lines: string[] = [];
    for (const d of [12, 18, 20, 28]) {
      const T = Math.ceil(d / 34 / FIXED_DT) + 4;
      // the executable window: a press on tick k (k steps after the release) cuts
      const exec: number[] = [];
      for (let k = 0; k < T; k++) {
        const w = makeArena(real, AT(-20, 0), 0);
        w.settle();
        const s = shoot(w, d);
        w.step(emptyInput(), k);
        w.tap('attack');
        w.step(emptyInput(), 30);
        if (w.events('deflect').some((e) => e.targetId === s.id)) exec.push(k);
      }
      // the cue: shown before tick k (computed on the step before)
      const shown: number[] = [];
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      shoot(w, d);
      for (let k = 0; k < T; k++) {
        if (k > 0 && cues(w).includes('cutArrow')) shown.push(k);
        w.step();
      }
      lines.push(`${d} m: cuts ${exec[0]}–${exec.at(-1)} (${exec.length}) · cue ${shown.length ? `${shown[0]}–${shown.at(-1)}` : '—'} (${shown.length})`);
      for (const k of shown) expect(exec, `${d} m: cue at ${k}`).toContain(k);
      expect(shown.length, `${d} m`).toBeGreaterThanOrEqual(Math.min(6, exec.length));
    }
    console.log(`[cutArrow window]\n${lines.join('\n')}`);
  });
});

// ---------------------------------------------------------------------------------------------------------- S3
describe('S3: a lock kept through its loss-of-sight grace does not advertise attack / throw', () => {
  useDepth(ALL_ON);
  it('lock a dummy 2 m ahead, close a gate between: no attack / throw cue (the lock itself is kept)', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 2.2))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -3 };
    w.step(i);
    w.step();
    expect(w.kit.combat.lock.target?.id).toBe(50);
    expect(cues(w)).toContain('attack');
    expect(cues(w)).toContain('throw');
    w.sim.physics.addSolid(wall(9960, -22, 0, 1.0, -18, 3, 1.2));
    w.step();
    expect(w.kit.combat.lock.target?.id).toBe(50);
    expect(cues(w)).not.toContain('attack');
    expect(cues(w)).not.toContain('throw');
    void chestOf;
  });
});
