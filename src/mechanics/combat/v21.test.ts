// V2.1 — the review of cefc31d: regressions from the reviewer's repros (real player + kit).
import { describe, expect, it } from 'vitest';
import type { Action, CharacterView, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { CUE_LAUNCHER } from './playerCombat';
import { ReactionDummy } from './reactionDummy';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const yawOfDir = (d: Vec3) => Math.atan2(d.x, d.z);
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const swipes = (w: Arena) => w.events('swipe') as unknown as { dir: Vec3; style?: string; kind?: string; comboIndex: number }[];
const look = (w: Arena, i: InputState, yaw: number): InputState => {
  w.setCamera(yaw);
  i.cameraYaw = yaw;
  return i;
};
const HEAVY = 'heavy' as Action;

describe('V2.1 B1: a buffered press executes with the look and stick of the CLICK', () => {
  useDepth(ALL_ON);
  it('light two buffered during light one at yaw 0, the camera turned to 90° before the chain point: light two goes along 0°', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.settle();
    w.step(look(w, w.input([], ['attack']), 0));
    w.step(look(w, w.input([], [], ['attack']), 0), 4); // inside light one's active frames
    w.step(look(w, w.input([], ['attack']), 0)); // the buffered press
    let n = 0;
    while (swipes(w).length < 2 && n++ < 60) w.step(look(w, emptyInput(), Math.PI / 2));
    expect(swipes(w)).toHaveLength(2);
    expect(angDiff(yawOfDir(swipes(w)[1].dir), 0)).toBeLessThan(1e-6);
  });
  it('the stick at the click decides the verb: neutral at the click then back held → a plain light two; back at the click then released → the back slash', () => {
    for (const [atClick, later, want] of [
      [[], ['back'], undefined],
      [['back'], [], 'back'],
    ] as [Action[], Action[], string | undefined][]) {
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      w.tap('attack');
      w.step(emptyInput(), 3);
      w.step(w.input(atClick, ['attack']));
      let n = 0;
      while (swipes(w).length < 2 && n++ < 60) w.step(w.input(later));
      expect(swipes(w)[1]?.style, `${atClick} → ${later}`).toBe(want);
    }
  });
});

describe('V2.1 B2: a refused sprint / slide attack is a PLAIN swipe along the camera; the cue agrees', () => {
  useDepth(ALL_ON);
  const runAt = (slide: boolean, camOffDeg: number) => {
    const w = makeArena(real, AT(-20, -25), 0);
    w.settle();
    for (let k = 0; k < stepAt(1.0); k++) w.step(look(w, w.input(['forward', 'sprint']), 0));
    if (slide) {
      w.step(look(w, w.input(['forward', 'sprint', 'sneak'], ['sneak']), 0));
      w.step(look(w, w.input(['forward', 'sprint', 'sneak']), 0), 8);
      expect(w.m.mode).toBe('slide');
    }
    const cam = (camOffDeg * Math.PI) / 180;
    const keep = slide ? ['sprint', 'sneak'] : ['sprint'];
    const probe = look(w, w.input(keep as Action[]), cam);
    probe.move = { x: -Math.sin(-cam), y: Math.cos(-cam) }; // still +Z in the world
    w.step(probe);
    const cue = cues(w).includes(slide ? 'slideAttack' : 'sprintAttack');
    const i = look(w, w.input(keep as Action[], ['attack']), cam);
    i.move = { x: -Math.sin(-cam), y: Math.cos(-cam) };
    w.step(i);
    const sw = swipes(w).at(-1);
    return { cue, sw, cam, w };
  };
  for (const slide of [false, true]) {
    it(`${slide ? 'slide' : 'sprint'} at 101°: no ${slide ? 'slideAttack' : 'sprintAttack'} cue; the click starts a plain swipe along the camera (not a wide arc, not nothing)`, () => {
      const r = runAt(slide, 101);
      expect(r.cue).toBe(false);
      expect(r.sw).toBeTruthy();
      expect(r.sw!.kind).toBeUndefined();
      expect(r.sw!.style).toBeUndefined();
      expect(angDiff(yawOfDir(r.sw!.dir), r.cam)).toBeLessThan(1e-6);
    });
  }
  it('slide at 99°: the attack and its first-frame snap point along the camera (PROBE: whether the motor honours the snap in its slide state)', () => {
    const r = runAt(true, 99);
    expect(r.sw!.kind).toBe('slide');
    expect(angDiff(yawOfDir(r.sw!.dir), r.cam)).toBeLessThan(1e-6);
    expect(r.w.directives.at(-1)!.snapYaw).toBeCloseTo(r.cam, 6);
    r.w.step(emptyInput());
    console.log(`[B2 probe] slide attack at 99°: body yaw after the snap step ${((r.w.p.yaw * 180) / Math.PI).toFixed(1)}° (camera 99°)`);
  });
});

describe('V2.1 B3: the drop faces the camera (or the live lock); assist only inside the camera cone', () => {
  useDepth(ALL_ON);
  it('from 8 m, a hostile 1.5 m north while looking south: the drop faces south and does not target it', () => {
    const w = makeArena(real, AT(-20, 0, 8), Math.PI, [dummy(50, AT(-20, 1.5), { hp: 100 })]);
    w.step(look(w, emptyInput(), Math.PI));
    w.step(look(w, w.input([], ['attack']), Math.PI));
    w.step(look(w, emptyInput(), Math.PI), 3);
    const st = w.log.filter((e) => (e[0] as string) === 'dropStart').map((e) => e[1] as { to: Vec3 });
    expect(st).toHaveLength(1);
    expect(Math.abs(st[0].to.z - 1.5)).toBeGreaterThan(0.5); // not on the hostile behind the look
    expect(angDiff(w.p.yaw, Math.PI)).toBeLessThan(1e-3);
  });
  it('locked on a target 6 m east (outside the dive footprint), looking north: the drop faces the lock', () => {
    const w = makeArena(real, AT(-20, 0, 8), 0, [dummy(50, AT(-14, 0), { hp: 100 })]);
    // lock it while looking at it, from the air
    const lk = look(w, w.input([], ['lock']), Math.PI / 2);
    const c = chestOf(w.p);
    lk.cameraPos = { x: c.x - 3, y: c.y, z: c.z };
    lk.aimDir = { x: 1, y: -0.3, z: 0 };
    w.step(lk);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.step(look(w, w.input([], ['attack']), 0));
    w.step(look(w, emptyInput(), 0), 3);
    expect(w.log.some((e) => (e[0] as string) === 'dropStart')).toBe(true);
    expect(angDiff(w.p.yaw, Math.PI / 2)).toBeLessThan(0.05);
  });
});

describe('V2.1 B4: one heavy / launcher transition for dispatch and HUD', () => {
  useDepth(ALL_ON);
  it('light one → a WIDE ARC as light two → heavy at the chain point starts the launcher', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.sim.add(new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 })));
    w.settle();
    w.tap('attack');
    w.step(emptyInput(), 3);
    w.step(w.input(['left'], ['attack']));
    w.step(w.input([], [], ['attack']));
    let n = 0;
    while (swipes(w).length < 2 && n++ < 60) w.step();
    expect(swipes(w)[1].style).toBe('wide');
    // the heavy at the wide arc's chain point (its recovery)
    n = 0;
    while ((w.directives.at(-1)?.anim as { attackPhase?: string } | undefined)?.attackPhase !== 'recovery' && n++ < 60) w.step();
    w.step(w.input([], [HEAVY]));
    n = 0;
    while (swipes(w).length < 3 && n++ < 60) w.step();
    expect(swipes(w)[2]?.style).toBe('launcher');
  });
  it('a light dummy held 1.25 m in the AIR after two lights: no launcher cue (a grounded one: the cue)', () => {
    for (const airborne of [false, true]) {
      const d = new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 }));
      if (airborne) {
        const up = d.update.bind(d);
        d.update = (ctx) => {
          up(ctx);
          d.pos.y = 1.25;
          d.vel.y = 0;
        };
      }
      const w = makeArena(real, AT(-20, 0), 0);
      w.sim.add(d);
      w.settle();
      w.tap('attack');
      let n = 0;
      while (!w.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) w.step();
      w.step();
      w.tap('attack');
      // (swipe two's light lift hops the dummy: judge once its timing window is open and the dummy has landed)
      const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
      n = 0;
      while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) w.step();
      w.step(emptyInput(), 3);
      expect(cues(w).includes(CUE_LAUNCHER), `airborne ${airborne}`).toBe(!airborne);
    }
  });
});

describe('V2.1 S1: the stick is classified against the camera, soft aim only afterwards', () => {
  useDepth(ALL_ON);
  it('a target 40° right in plain reach, the stick forward-left 45° of the camera: a plain swipe (never a wide arc)', () => {
    const a = (40 * Math.PI) / 180;
    // camera yaw 0: 'right' = world −X
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20 - Math.sin(a) * 1.8, Math.cos(a) * 1.8), { hp: 999 })]);
    w.settle();
    w.step(w.input(['forward', 'left'], ['attack']));
    expect(swipes(w)[0].style).toBeUndefined();
  });
});

describe('V2.1 S2: no attack step enters a hazard zone', () => {
  useDepth(ALL_ON);
  it('a deepWater zone 0.8 m ahead on flat ground: the thrust, a plain swipe and the spin stop before it; no pip lost', () => {
    for (const how of ['thrust', 'plain', 'spin'] as const) {
      const w = makeArena(real, AT(-20, 0), 0, [], (l) => l.zones.push({ id: 9990, kind: 'deepWater', box: { min: { x: -24, y: -2, z: 0.8 }, max: { x: -16, y: 0.5, z: 6 } } }));
      w.settle();
      const hp = w.p.health.hp;
      if (how === 'thrust') w.step(w.input(['forward'], ['attack']));
      else if (how === 'plain') w.step(w.input([], ['attack']));
      else {
        w.step(w.input([], ['attack']));
        w.step(w.input(['attack']), stepAt(1.0) + 2);
        w.step(w.input([], [], ['attack']));
      }
      w.step(emptyInput(), 60);
      expect(w.p.pos.z + 0.35, how).toBeLessThan(0.8 + 1e-6);
      expect(w.p.health.hp, how).toBe(hp);
    }
  });
});

describe('V2.1 S3: no cutArrow cue while the next press would be a directional light', () => {
  useDepth(ALL_ON);
  it('forward or back stick against a head-on arrow from 12 m: the cue never shows', () => {
    for (const stick of [['forward'], ['back']] as Action[][]) {
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: 12 }, vel: { x: 0, y: 0, z: -18 }, damage: 1, hitKind: 'enemyArrow', gravity: 0, kind: 'arrow', radius: 0.12 });
      let shown = 0;
      for (let k = 0; k < 35; k++) {
        const i = w.input(stick);
        i.move = { x: i.move.x * 0.01, y: i.move.y * 0.01 }; // hold the stick without walking into it
        i.move = stick[0] === 'forward' ? { x: 0, y: 1 } : { x: 0, y: -1 };
        w.step(i);
        if (cues(w).includes('cutArrow')) shown++;
      }
      expect(shown, `${stick}`).toBe(0);
    }
  });
});

// (CharacterView import kept for the airborne dummy's view type)
export type _V = CharacterView;
void TrainingDummy;
void COMBAT;
