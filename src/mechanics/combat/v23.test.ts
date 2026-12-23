// V2.3 — the confirmation review of 9a54f72: regressions from the reviewer's repros (real player + kit).
import { AUTO } from './autoTarget';
import { afterEach, describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, STROKES } from '../shared/tuning';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const yawOfDir = (d: Vec3) => Math.atan2(d.x, d.z);
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const swipes = (w: Arena) => w.events('swipe') as unknown as { dir: Vec3; style?: string; kind?: string }[];
const look = (w: Arena, i: InputState, yaw: number): InputState => {
  w.setCamera(yaw);
  i.cameraYaw = yaw;
  return i;
};
const HEAVY = 'heavy' as Action;
const deg = (d: number) => (d * Math.PI) / 180;

afterEach(() => { AUTO.on = true; });

describe('V2.3 B1: no queued attack survives an interruption', () => {
  useDepth(ALL_ON);
  for (const reason of ['hurt', 'respawn', 'dodge', 'parkour', 'hazard'] as const) {
    it(`light swipe, right click buffered, ${reason} before the chain point, camera to 130°, no more input: no later swipe`, () => {
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      w.step(look(w, w.input([], ['attack']), 0));
      w.step(look(w, w.input([], [], ['attack']), 0), 2);
      w.step(look(w, w.input([], [HEAVY]), 0));
      w.kit.combat.interrupt(reason as never);
      w.step(look(w, emptyInput(), deg(130)), 90);
      expect(swipes(w)).toHaveLength(1);
    });
  }
});

describe('V2.3 B2: the winning press uses ITS snapshot; a snapshot expires with its buffer', () => {
  useDepth(ALL_ON);
  it('a heavy that hit: right click at −90° in its recovery, then left click at +90° → the LIGHT link wins and swings at +90°', () => {
    AUTO.on = false; // (which click's look counts: seen only where nobody near takes the swing)
    const d = new TrainingDummy(dummy(50, AT(-20, 1.6), { hp: 9999 }));
    const up = d.update.bind(d);
    d.update = (ctx) => {
      up(ctx);
      d.pos.x = -20;
      d.pos.z = 1.6;
    };
    const w = makeArena(real, AT(-20, 0), 0);
    w.sim.add(d);
    w.settle();
    w.step(look(w, w.input([], [HEAVY]), 0));
    let n = 0;
    while (!w.events('hit').some((h) => h.targetId === 50) && n++ < 60) w.step(look(w, emptyInput(), 0));
    const H = STROKES.heavy;
    w.step(look(w, emptyInput(), 0), stepAt(H.active + STROKES.link.from) + 1);
    w.step(look(w, w.input([], [HEAVY]), deg(-90)));
    w.step(look(w, w.input([], ['attack']), deg(90)));
    n = 0;
    while (swipes(w).length < 2 && n++ < 60) w.step(look(w, emptyInput(), deg(90)));
    const sw = swipes(w)[1];
    expect(sw.style).toBeUndefined(); // the light link
    expect(angDiff(yawOfDir(sw.dir), deg(90))).toBeLessThan(1e-6);
  });
  it('swing north on an 8 m deck, the swipe ends, walk off, right click looking east: the dive faces east', () => {
    const w = makeArena(real, AT(-20, 0, 8), 0, [], (l) => l.solids.push(wall(9980, -21, 0, -1, -19.4, 8, 1) as never));
    w.settle();
    w.step(look(w, w.input([], ['attack']), 0));
    w.step(look(w, w.input([], [], ['attack']), 0), 40);
    // walk off the deck toward +X ('left' with the camera north), until well below it
    let n = 0;
    while ((w.m.grounded || w.p.pos.y > 5) && n++ < 200) w.step(look(w, w.input(['left']), 0));
    expect(w.m.grounded).toBe(false);
    w.step(look(w, w.input([], [HEAVY]), deg(90)));
    w.step(look(w, emptyInput(), deg(90)), 3);
    expect(w.log.some((e) => (e[0] as string) === 'dropStart')).toBe(true);
    expect(angDiff(w.p.yaw, deg(90))).toBeLessThan(0.05);
  });
});

describe('V2.3 B3: the slide cut follows the body', () => {
  useDepth(ALL_ON);
  const slideAndCut = (level?: Parameters<typeof makeArena>[4]) => {
    const w = makeArena(real, AT(-20, -25), 0, [], level);
    w.settle();
    for (let k = 0; k < stepAt(1.0); k++) w.step(look(w, w.input(['forward', 'sprint']), 0));
    w.step(look(w, w.input(['forward', 'sprint', 'sneak'], ['sneak']), 0));
    w.step(look(w, w.input(['forward', 'sprint', 'sneak']), 0), 8);
    expect(w.m.mode).toBe('slide');
    // steer right for two ticks, click, keep steering
    w.step(look(w, w.input(['right', 'sprint', 'sneak']), 0), 2);
    w.step(look(w, w.input(['right', 'sprint', 'sneak'], ['attack']), 0));
    return w;
  };
  const followAll = (w: Arena) => {
    let active = 0;
    for (let k = 0; k < 20; k++) {
      const v = w.kit.combat.activeVolume(w.m);
      if (v && 'wedge' in v) {
        active++;
        expect(angDiff(yawOfDir(v.wedge.dir), w.p.yaw), `step ${k}`).toBeLessThan(1e-6);
      }
      w.step(look(w, w.input(['right', 'sprint', 'sneak']), 0));
    }
    return active;
  };
  it('steering through the cut: on every active frame the wedge points along the body', () => {
    const w = slideAndCut();
    expect(swipes(w).at(-1)!.kind).toBe('slide');
    expect(followAll(w)).toBeGreaterThan(0);
  });
  it('a wall deflection during the cut: the wedge still points along the body', () => {
    // an angled guard rail ahead-right of the slide
    const w = slideAndCut((l) => l.solids.push(wall(9981, -19.2, 0, -18, -18.8, 1.2, -10) as never));
    expect(followAll(w)).toBeGreaterThan(0);
  });
});

describe('V2.3 S: water below a deck edge does not stop a step that cannot reach it', () => {
  useDepth(ALL_ON);
  it('0.75 m back from the end of a 1.25 m deck: the swipe advances as far with water below the edge as dry', () => {
    const run = (water: boolean) => {
      const w = makeArena(real, AT(-20, 0.5 - 0.75, 1), 0, [], (l) => {
        l.solids.push(wall(9982, -24, 0, -0.75, -16, 1, 0.5) as never);
        if (water) l.zones.push({ id: 9983, kind: 'deepWater', box: { min: { x: -24, y: -2, z: 0.5 }, max: { x: -16, y: 0.5, z: 6 } } });
      });
      w.settle();
      const z0 = w.p.pos.z;
      w.step(w.input([], ['attack']));
      w.step(emptyInput(), 40);
      return w.p.pos.z - z0;
    };
    const dry = run(false);
    expect(dry).toBeGreaterThan(0.2);
    expect(run(true)).toBeCloseTo(dry, 2);
  });
});
void COMBAT;

describe('V2.4: the slide cut follows the body, clamped to ± DEPTH.slideCutTurnMax of its first active frame', () => {
  useDepth(ALL_ON);
  const ringCut = (spin: false | 'switch' | 'rotate') => {
    const w = makeArena(real, AT(-20, -25), 0);
    w.settle();
    for (let k = 0; k < stepAt(1.0); k++) w.step(look(w, w.input(['forward', 'sprint']), 0));
    w.step(look(w, w.input(['forward', 'sprint', 'sneak'], ['sneak']), 0));
    w.step(look(w, w.input(['forward', 'sprint', 'sneak']), 0), 8);
    expect(w.m.mode).toBe('slide');
    // a ring of 24 dummies, 2.0 m around where the cut will happen (placed now: they would block the run-up)
    const c = { ...w.p.pos };
    for (let k = 0; k < 24; k++) {
      const a = (k * 2 * Math.PI) / 24;
      w.sim.add(new TrainingDummy(dummy(70 + k, AT(c.x + Math.sin(a) * 2.0, c.z + 0.5 + Math.cos(a) * 2.0), { hp: 9999 })));
    }
    w.step(look(w, w.input(['forward', 'sprint', 'sneak'], ['attack']), 0));
    const yaw = w.p.yaw;
    const heads: number[] = [];
    for (let k = 0; k < 25; k++) {
      // the crawl's yaw snap simulated: 'switch' = the reviewer's W → S on cut tick 6 (the body snaps 180° and stays);
      // 'rotate' = the stick rotating 65° per tick (V2.5: the cut must not visit both limits)
      if (spin === 'switch' && k >= 6) (w.m as unknown as { yaw: number }).yaw = yaw + Math.PI;
      if (spin === 'rotate') (w.m as unknown as { yaw: number }).yaw = yaw + deg(65) * (k + 1);
      const v = w.kit.combat.activeVolume(w.m);
      const y0 = (w.kit.combat as unknown as { action?: { cutYaw0?: number } }).action?.cutYaw0;
      if (v && 'wedge' in v && y0 !== undefined) heads.push(Math.atan2(Math.sin(yawOfDir(v.wedge.dir) - y0), Math.cos(yawOfDir(v.wedge.dir) - y0)));
      w.step(look(w, w.input(['sprint', 'sneak']), 0));
    }
    const hit = new Set(w.events('hit').filter((h) => h.kind === 'legSweep').map((h) => h.targetId));
    return { hit: hit.size, heads };
  };
  it('W → S on cut tick 6 (the crawl snap turns the body 180°): every heading within ± 25° of the first active frame; at most one clamp-width more than the open cut', () => {
    const open = ringCut(false);
    const r = ringCut('switch');
    expect(r.heads.length).toBeGreaterThan(1);
    // (heads: each active frame's signed heading off the cut's first-frame body yaw)
    for (const h of r.heads) expect(Math.abs(h) * (180 / Math.PI)).toBeLessThanOrEqual(25 + 1e-6);
    console.log(`[V2.4] ring of 24: no spin ${open.hit} hit; spun ${r.hit} hit (heading offsets ${r.heads.map((h) => ((h * 180) / Math.PI).toFixed(1)).join(', ')}°)`);
    // (25° of extra sweep at 2 m covers ≈ 1.7 dummies of the 24)
    expect(r.hit).toBeLessThanOrEqual(open.hit + 2);
  });
});

describe('V2.5: the slide cut\'s whole span fits one 25° window', () => {
  useDepth(ALL_ON);
  it('the stick rotating 65° per tick through the cut (the crawl snap): the headings span ≤ 25°; hits ≤ the open cut + 2', () => {
    const rings = (spin: false | 'rotate') => {
      const w = makeArena(real, AT(-20, -25), 0);
      w.settle();
      for (let k = 0; k < stepAt(1.0); k++) w.step(look(w, w.input(['forward', 'sprint']), 0));
      w.step(look(w, w.input(['forward', 'sprint', 'sneak'], ['sneak']), 0));
      w.step(look(w, w.input(['forward', 'sprint', 'sneak']), 0), 8);
      const c = { ...w.p.pos };
      for (let k = 0; k < 24; k++) {
        const a = (k * 2 * Math.PI) / 24;
        w.sim.add(new TrainingDummy(dummy(70 + k, AT(c.x + Math.sin(a) * 2.0, c.z + 0.5 + Math.cos(a) * 2.0), { hp: 9999 })));
      }
      w.step(look(w, w.input(['forward', 'sprint', 'sneak'], ['attack']), 0));
      const yaw = w.p.yaw;
      const heads: number[] = [];
      for (let k = 0; k < 25; k++) {
        if (spin) (w.m as unknown as { yaw: number }).yaw = yaw + deg(65) * (k + 1);
        const v = w.kit.combat.activeVolume(w.m);
        const y0 = (w.kit.combat as unknown as { action?: { cutYaw0?: number } }).action?.cutYaw0;
        if (v && 'wedge' in v && y0 !== undefined) heads.push(Math.atan2(Math.sin(yawOfDir(v.wedge.dir) - y0), Math.cos(yawOfDir(v.wedge.dir) - y0)));
        w.step(look(w, w.input(['sprint', 'sneak']), 0));
      }
      return { hit: new Set(w.events('hit').filter((h) => h.kind === 'legSweep').map((h) => h.targetId)).size, heads };
    };
    const open = rings(false);
    const r = rings('rotate');
    const span = (Math.max(0, ...r.heads) - Math.min(0, ...r.heads)) * (180 / Math.PI);
    console.log(`[V2.5] rotating 65°/tick: span ${span.toFixed(1)}°, ${r.hit} of 24 hit (open ${open.hit}); heading offsets ${r.heads.map((h) => ((h * 180) / Math.PI).toFixed(1)).join(', ')}°`);
    expect(r.heads.length).toBeGreaterThan(1);
    expect(span).toBeLessThanOrEqual(25 + 1e-6);
    expect(r.hit).toBeLessThanOrEqual(open.hit + 2);
  });
});

describe('V2.6: the directional verb reads the RAW stick at the click; MotorView.moveIntent is ignored', () => {
  useDepth(ALL_ON);
  for (const [stick, want] of [
    [['back'], 'back'],
    [[], undefined],
    [['forward'], 'thrust'],
  ] as [Action[], string | undefined][]) {
    it(`a stale moveIntent pointing sideways, the stick ${stick.length ? stick[0] : 'neutral'} at the click → ${want ?? 'a plain swipe'}`, () => {
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      Object.defineProperty(w.m, 'moveIntent', { value: { x: -1, z: 0 }, configurable: true });
      w.step(w.input(stick, ['attack']));
      expect(swipes(w)[0]?.style).toBe(want);
    });
  }
});
