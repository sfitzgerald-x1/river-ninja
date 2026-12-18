// Full review of v3.1 (7ac8bcf): the reviewer's own height-budget fixtures (exact ticks), the widened budget search
// (long approaches, the double jump saved for after the fourth kick, moving facing walls, a four-sided shaft) and the
// should-fix items S1–S4. Heavy sweeps with MEASURE=1; an always-on subset here.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { deliverHit, makeHit } from '../shared/damage';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { alleyWalls, flatLevel, kicksOf, singleWall, sloppyKick } from './kickkit';
import { LOCAL } from './motor';
import { inp, rig, type InputSpec, type Rig } from './testkit';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);
const jumpSpec = (s: InputSpec, press: boolean): InputSpec => ({ ...s, down: [...(s.down ?? []), 'jump'], pressed: press ? ['jump'] : [] });

// ================================================================================================= reviewer fixtures
describe('B1: the reviewer\u2019s own fixtures (exact ticks)', () => {
  it('(a) single plain wall box3(−25, −1, 20, 25, 8.35, 23), jumps at t58 / t80 (released at t79): never tops 8.35 m (nor a 7.5 m version)', () => {
    for (const h of [8.35, 7.5]) {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(5001, -25, -1, 20, 25, h, 23)]) });
      let maxY = 0;
      for (let i = 0; i < 300; i++) {
        const down: Action[] = ['forward', 'sprint'];
        const pressed: Action[] = [];
        if (i === 58 || i === 80) pressed.push('jump');
        if ((i >= 58 && i < 79) || (i >= 80 && r.p.vel.y > 0)) down.push('jump');
        r.step({ down, pressed, yaw: 0 });
        maxY = Math.max(maxY, r.p.pos.y);
        expect(topped(r, h), `${h} m at tick ${i}`).toBe(false);
      }
      expect(maxY).toBeLessThan(h - 1.7 - MOVE.ledgeReachUp);
    }
  });
  it('(b) 3 m alley of 10 m walls, Space at t13 / 24 / 45 / 66 / 87 / 100, yaw −0.7 then −π/2 from t88: never on the 10 m (or a 7.5 m) roof', () => {
    for (const h of [10, 7.5]) {
      const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level: flatLevel([P(5101, -3, -1, -10, -1.5, h, 90), P(5102, 1.5, -1, -10, 3, h, 90)]) });
      for (let i = 0; i < 300; i++) {
        const pressed: Action[] = [13, 24, 45, 66, 87, 100].includes(i) ? ['jump'] : [];
        const down: Action[] = ['forward', 'sprint', ...(pressed.length || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])];
        r.step({ down, pressed, yaw: i >= 88 ? -Math.PI / 2 : -0.7 });
        expect(topped(r, h), `${h} m at tick ${i}`).toBe(false);
      }
    }
  });
});

// ================================================================================================= the widened search
type Geo = { name: string; solids: (h: number) => Solid[]; never: number; reach?: number; moving?: boolean; vanish?: Solid; flicker?: Solid; noLanding?: boolean; phase?: boolean; airSteps?: boolean; pit?: number; base?: string; k?: number };
const GEOS: Geo[] = [
  { name: 'single wall', solids: (h) => [P(5201, -25, -1, 20, 25, h, 23)], never: 7.5 },
  { name: 'inside corner (90°)', solids: (h) => [P(5211, -25, -1, 20, 25, h, 23), P(5212, -4, -1, -10, -2, h, 20)], never: 7.5 },
  { name: 'three walls (3 m U)', solids: (h) => [P(5221, -3, -1, 20, 3, h, 23), P(5222, -3, -1, -10, -1.5, h, 20), P(5223, 1.5, -1, -10, 3, h, 20)], never: 7.5 },
  { name: 'four-sided shaft (3 × 3 m)', solids: (h) => [P(5231, -3, -1, 1.5, 3, h, 3), P(5232, -3, -1, -4.5, 3, h, -3), P(5233, -3, -1, -3, -1.5, h, 1.5), P(5234, 1.5, -1, -3, 3, h, 1.5)], never: 7.5 },
  ...[2.5, 3, 4, 5].map((w, i) => ({ name: `alley ${w} m`, solids: (h: number) => alleyWalls(w, h).map((s, k) => ({ ...s, id: 5240 + i * 2 + k, box: { min: { ...s.box.min, y: -1, z: -10 }, max: { ...s.box.max, z: 90 } } })), never: 7.5, reach: w <= 4 ? 6.5 : undefined })),
  // a 5 m DYNAMIC platform in front of the wall, removed the moment a mantle starts (review of f13edf9, B)
  // review of be3d141: B1 — a 3.5 m alley with a plain 6.4 m eave (0.5 m overhang) on the west wall, the far wall h
  // (standing ON the eave is a real landing and rebases legitimately: only tops with no landing above 0.5 m count)
  { name: 'eaved alley (6.4 m plain eave, far wall h)', solids: (h) => [P(5301, -4, -1, -10, -1.75, 5.9, 90), P(5302, -4, 5.9, -10, -1.25, 6.4, 90), P(5303, 1.75, -1, -10, 4, h, 90)], never: 7.5, noLanding: true },
  // B2 — the 3 m alley with two 1.7 cm strips at 5 m on the west wall
  { name: 'alley 3 m with two narrow strips at 5 m', solids: (h) => [P(5311, -3, -1, -10, -1.5, h, 90), P(5312, 1.5, -1, -10, 3, h, 90), P(5313, -1.5, 4.85, 23.11, -1.483, 5.05, 23.64), P(5314, -1.5, 4.85, 23.78, -1.483, 5.05, 24.35)], never: 7.5 },
  // B3 — the platform present until a mantle starts, back at 4.955 m while it completes, then gone
  { name: 'flickering 5 m platform before the wall', solids: (h) => [P(5321, -20, -1, 23, 20, h, 29)], never: 7.5, flicker: P(5322, -20, -1, 20, 20, 5, 23) },
  { name: 'disappearing 5 m platform before the wall', solids: (h) => [P(5271, -20, -1, 23, 20, h, 29)], never: 7.5, vanish: P(5272, -20, -1, 20, 20, 5, 23) },
  // the reviewer's 2 × 2 cm toe sliver at y 5.05 on the west wall of a 3 m alley (S1)
  { name: 'alley 3 m with a toe sliver at 5 m', solids: (h) => [P(5281, -3, -1, -10, -1.5, h, 90), P(5282, 1.5, -1, -10, 3, h, 90), P(5283, -1.5, 4.85, 23.12, -1.48, 5.05, 23.14)], never: 7.5 },
  // a single wall under a 0.6 m eave (slab top at h): its eave is a ledge, under the same budget
  { name: 'eaved wall (0.6 m eave)', solids: (h) => [P(5291, -25, -1, 20, 25, h - 0.5, 23), P(5292, -25, h - 0.5, 19.4, 25, h, 23)], never: 7.5 },
  // v4: a PHASE step (combat's snapTo, ≤ 6 m horizontal, at the current height) once at a random moment of the airtime
  { name: 'single wall with a phase step', solids: (h) => [P(5331, -25, -1, 20, 25, h, 23)], never: 7.5, phase: true },
  { name: 'alley 3 m with a phase step', solids: (h) => alleyWalls(3, h).map((s, k) => ({ ...s, id: 5340 + k, box: { min: { ...s.box.min, y: -1, z: -10 }, max: { ...s.box.max, z: 90 } } })), never: 7.5, phase: true },
  // the air-reach review: an EDGE before the wall (the take-off deck at y 0, a pit `pit` m deep, the wall beyond) — the
  // coyote take-off off that edge with the late double jump / dash (the long-jump technique) into the face
  { name: 'deck edge, 4 m pit, single wall', solids: (h) => [P(5351, -25, -4, -30, 25, 0, 16), P(5352, -25, -4, 20, 25, h, 23)], never: 7.5, pit: 3 },
  { name: 'deck edge, 1.5 m pit, 3 m alley', solids: (h) => [P(5361, -6, -4, -30, 6, 0, 18.5), ...alleyWalls(3, h).map((s, k) => ({ ...s, id: 5362 + k, box: { min: { ...s.box.min, y: -4, z: 20 }, max: { ...s.box.max, z: 90 } } }))], never: 7.5, pit: 3 },
  // v5.1: TWO free Phase steps in the air (ABILITY.phase.airSteps), each in any direction, at random moments of the
  // airtime (the motor's lockout and per-airtime count apply) — a step never adds height
  { name: 'single wall with two air steps', solids: (h) => [P(5371, -25, -1, 20, 25, h, 23)], never: 7.5, phase: true, airSteps: true },
  { name: 'alley 3 m with two air steps', solids: (h) => alleyWalls(3, h).map((s, k) => ({ ...s, id: 5372 + k, box: { min: { ...s.box.min, y: -1, z: -10 }, max: { ...s.box.max, z: 90 } } })), never: 7.5, phase: true, airSteps: true },
  { name: 'inside corner with two air steps', solids: (h) => [P(5375, -25, -1, 20, 25, h, 23), P(5376, -4, -1, -10, -2, h, 20)], never: 7.5, phase: true, airSteps: true },
  { name: 'deck edge, 4 m pit, single wall, two air steps', solids: (h) => [P(5377, -25, -4, -30, 25, 0, 16), P(5378, -25, -4, 20, 25, h, 23)], never: 7.5, pit: 3, phase: true, airSteps: true },
  // v5.2 (review B1): EVERY wall / corner / U / shaft / alley fixture with air steps, under five request policies drawn
  // per trial (random moments; EVERY tick; the tick of every jump press; the tick after every wall kick; the first free-
  // air tick after leaving a mantle / hang / climb / wall) — the motor refuses all but what its rules allow
  ...(['inside corner (90°)', 'three walls (3 m U)', 'four-sided shaft (3 × 3 m)', 'alley 2.5 m', 'alley 4 m', 'alley 5 m', 'eaved wall (0.6 m eave)'] as const).map((n, k): Geo => ({ name: `${n} with air steps (v5.2)`, solids: (h: number) => [] as Solid[], never: 7.5, phase: true, airSteps: true, base: n, k }) as Geo),
  { name: 'alley 3 m with a moving facing wall', solids: (h) => alleyWalls(3, h).map((s, k) => ({ ...s, id: 5260 + k, box: { min: { ...s.box.min, y: -1, z: -10 }, max: { ...s.box.max, z: 90 } } })), never: 7.5, moving: true },
];

/**
 * The widened trickster: a long or short approach (0.6–9 m before the first contact), the ground jump at any tick,
 * Space on wall contacts (immediately or after a delay), the double jump either spent early or SAVED until after the
 * fourth kick, an air dash, turns; moving geometry: the east wall slides ± 1 m in x at 0.5 Hz (a dynamic solid).
 */
function trickster(g: Geo, h: number, seed: number): { top: boolean; maxY: number } {
  const rng = new Rng(seed);
  // (v5.2 air-step variants stand on a base geometry's solids, renumbered)
  const solids = g.base ? GEOS.find((b) => b.name === g.base)!.solids(h).map((s, i) => ({ ...s, id: 5400 + (g.k ?? 0) * 10 + i })) : g.solids(h);
  const moving = g.moving ? solids.pop()! : null;
  let vanish = g.vanish ?? null;
  let flick: 'before' | 'during' | 'after' = 'before';
  let landedHigh = false;
  let phaseReq: { x: number; z: number } | null = null;
  const combat: PlayerCombatModule | undefined = g.phase
    ? {
        update: () => {
          const d = phaseReq ? ({ ...FREE, phaseStep: phaseReq, invulnerable: true } as MotorDirective) : FREE;
          phaseReq = null;
          return d;
        },
        interrupt: () => {},
        hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
      }
    : undefined;
  const level = (l: Level) => {
    flatLevel(solids)(l);
    if (g.pit) l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => -g.pit!);
  };
  const r = rig({ x: rng.range(-0.8, 0.8), y: 0, z: rng.range(-14, 0) }, { level, combat });
  let leftAt = -1;
  let jumped = false;
  const base: Action[] = rng.next() < 0.6 ? ['forward', 'sprint'] : ['forward'];
  let yaw = rng.range(-1.3, 1.3);
  const jumpAt = Math.round(rng.range(4, 90)); // (with the start 0–14 m out: approaches of 0.6–9 m and more)
  const saveDj = rng.next() < 0.5;
  const djAt = jumpAt + Math.round(rng.range(4, 60));
  const dashAt = rng.next() < 0.4 ? jumpAt + Math.round(rng.range(4, 100)) : -1;
  const phaseAt = g.phase ? jumpAt + Math.round(rng.range(2, 90)) : -1;
  const phaseYaw = rng.range(-Math.PI, Math.PI);
  const kickDelay = Math.round(rng.range(0, 12));
  const turns = Array.from({ length: 5 }, () => ({ at: jumpAt + Math.round(rng.range(0, 140)), yaw: rng.range(-Math.PI, Math.PI) }));
  // (the air-reach review: the COYOTE take-off — off an edge without a jump, Space 0–5 ticks later; drawn last so the
  //  earlier geometries' trials are unchanged)
  const coyote = Math.round(rng.range(0, 5));
  // (edge geometries: half the trials run to the edge and take off ONLY by the coyote jump)
  const edgeOnly = g.pit ? rng.next() < 0.5 : false;
  // (v5.1: the second air step, drawn last so the earlier geometries' trials are unchanged)
  const phaseAt2 = g.airSteps ? phaseAt + Math.round(rng.range(20, 100)) : -1;
  const phaseYaw2 = g.airSteps ? rng.range(-Math.PI, Math.PI) : 0;
  // (v5.2: the request policy — drawn last; the v5.1 air-step geometries keep their trials under 'random')
  // (v5.3: 'hitMantle' — an enemy slash (knockback 7, a random direction) a random 0–20 ticks into a mantle, then a
  //  step + Space on the first free-air tick after the hurt)
  const POLICIES = ['random', 'every', 'withJump', 'afterKick', 'leaveAttached', 'hitMantle'] as const;
  const policy = g.base ? POLICIES[Math.floor(rng.next() * POLICIES.length)] : 'random';
  const hitDelay = Math.round(rng.range(0, 20));
  const hitYaw = rng.range(-Math.PI, Math.PI);
  let mantleAt = -1;
  let hitDone = false;
  let freeAfterHit = false;
  let hitJump = -1;
  let kickedAt = -2;
  let prevMode = '';
  let maxY = 0;
  let contactAt = -1;
  let djDone = false;
  for (let i = 0; i < 420; i++) {
    for (const t of turns) if (t.at === i) yaw = t.yaw;
    if (i === phaseAt) phaseReq = { x: Math.sin(phaseYaw), z: Math.cos(phaseYaw) }; // (v4.1: the motor's phaseStep, every direction)
    if (i === phaseAt2) phaseReq = { x: Math.sin(phaseYaw2), z: Math.cos(phaseYaw2) };
    if (g.base && policy !== 'random') {
      const mm = r.p.motor.mode;
      const fire =
        policy === 'every' ? i >= jumpAt :
        policy === 'afterKick' ? i === kickedAt + 1 :
        policy === 'leaveAttached' ? mm === 'air' && ['mantle', 'ledgeHang', 'climb', 'wallRun', 'wallSlide'].includes(prevMode) :
        policy === 'hitMantle' ? hitDone && !freeAfterHit && mm === 'air' && prevMode === 'hurt' :
        false; // ('withJump' is set below, on the press tick)
      if (policy === 'hitMantle') {
        if (mm === 'mantle' && prevMode !== 'mantle') mantleAt = i;
        if (!hitDone && mm === 'mantle' && mantleAt >= 0 && i - mantleAt === hitDelay) {
          hitDone = true;
          HIT_STATS.hits++;
          const a = { id: 19, pos: { x: r.p.pos.x - Math.sin(hitYaw), y: r.p.pos.y, z: r.p.pos.z - Math.cos(hitYaw) } };
          deliverHit(r.sim.context(inp({}), 1 / 60), r.p, makeHit(a as never, r.p, { kind: 'enemySlash', knockback: 7, damage: 1 }));
        }
        if (fire) {
          HIT_STATS.freeSteps++;
          freeAfterHit = true;
          hitJump = i;
        }
      }
      if (fire) {
        const a = rng.range(-Math.PI, Math.PI);
        phaseReq = { x: Math.sin(a), z: Math.cos(a) };
      }
      prevMode = mm;
    }
    if (vanish) {
      if (r.p.motor.mode === 'mantle') vanish = null;
      r.sim.physics.setDynamicSolids(vanish ? [vanish] : []);
    }
    if (g.flicker) {
      const f = g.flicker;
      if (flick === 'before' && r.p.motor.mode === 'mantle') flick = 'during';
      else if (flick === 'during' && r.p.motor.mode !== 'mantle') flick = 'after';
      r.sim.physics.setDynamicSolids(flick === 'before' ? [f] : flick === 'during' ? [{ ...f, box: { min: { ...f.box.min }, max: { ...f.box.max, y: 4.955 } } }] : []);
    }
    if (moving) {
      const dx = Math.sin(i * (Math.PI / 60)) * 1;
      r.sim.physics.setDynamicSolids([{ ...moving, box: { min: { ...moving.box.min, x: moving.box.min.x + dx }, max: { ...moving.box.max, x: moving.box.max.x + dx } } }]);
    }
    const m = r.p.motor;
    const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    if (onWall && contactAt < 0) contactAt = i;
    if (!onWall) contactAt = -1;
    if (!jumped && !m.grounded && leftAt < 0 && i > 1) leftAt = i;
    let press = (i === jumpAt && !jumped && !edgeOnly) || m.mode === 'ledgeHang' || (!jumped && leftAt >= 0 && i === leftAt + coyote);
    if (press && !jumped && m.mode !== 'ledgeHang') jumped = true;
    if (onWall && contactAt >= 0 && i - contactAt === kickDelay && r.p.body.kickCount < LOCAL.maxKicks) press = true;
    if (!djDone && !m.grounded && (saveDj ? r.p.body.kickCount >= LOCAL.maxKicks && r.p.vel.y < 1 : i === djAt)) {
      press = true;
      djDone = true;
    }
    const down: Action[] = [...base];
    const pressed: Action[] = [];
    if (press) pressed.push('jump');
    if (press && onWall) kickedAt = i;
    if (hitJump === i) press = true; // (Space with the step)
    if (press && g.base && policy === 'withJump') {
      const a = rng.range(-Math.PI, Math.PI);
      phaseReq = { x: Math.sin(a), z: Math.cos(a) };
    }
    if (press || (!m.grounded && r.p.vel.y > 0)) down.push('jump');
    if (i === dashAt) {
      pressed.push('dodge');
      down.push('dodge');
    }
    r.step({ down, pressed, yaw });
    maxY = Math.max(maxY, r.p.pos.y);
    if (g.noLanding && r.p.motor.grounded && r.p.pos.y > 0.5 && r.p.body.wallHistory.standTicks >= 2) landedHigh = true;
    if (topped(r, h)) return { top: !landedHigh, maxY };
    if (i > jumpAt + 160 && r.p.motor.grounded && r.p.pos.y < 0.1) break;
  }
  return { top: false, maxY };
}

/** (MEASURE) how often the 'hitMantle' policy actually hit a mantle and then stepped from free air. */
const HIT_STATS = { hits: 0, freeSteps: 0 };
describe('budget search (widened)', () => {
  it('always-on subset: 20 seeds per geometry at 7.5 m never top', () => {
    for (const g of GEOS) for (let seed = 1; seed <= 20; seed++) expect(trickster(g, g.never, seed * 7907 + g.name.length).top, `${g.name} seed ${seed}`).toBe(false);
  }, 600_000);
  it.skipIf(!MEASURE)('MEASURE: 1,500 seeds per geometry at 6.5 / 7.0 / 7.5 m — tallest edge topped and max feet', () => {
    const rows: string[] = [];
    for (const g of GEOS) {
      let tallest = 0;
      let maxY = 0;
      for (const h of [6.5, 7, 7.5]) {
        let tops = 0;
        for (let seed = 1; seed <= 1500; seed++) {
          const t = trickster(g, h, seed * 104723 + Math.round(h * 10));
          if (t.top) tops++;
          if (h === 7.5) maxY = Math.max(maxY, t.maxY);
        }
        if (tops) tallest = Math.max(tallest, h);
        if (h >= g.never) expect(tops, `${g.name} ${h} m`).toBe(0);
      }
      rows.push(`${g.name}: tallest edge topped ${tallest ? `${tallest} m` : 'none of 6.5 / 7 / 7.5'} · max feet ${maxY.toFixed(2)} m`);
    }
    console.info(`widened budget search (1,500 per geometry × height):\n  ${rows.join('\n  ')}\n  hitMantle policy: ${HIT_STATS.hits} hits during a mantle, ${HIT_STATS.freeSteps} free-air steps + Space after the hurt`);
  }, 3_600_000);
});

// ================================================================================================= should-fix
describe('S1: the double jump advertised on a wall is what Space does', () => {
  it('after the fourth kick on an along-run: the cue is doubleJump and Space performs exactly one double jump', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(alleyWalls(3, 30)) });
    let checked = false;
    for (let i = 0; i < 500 && !checked; i++) {
      const m = r.p.motor;
      const on = m.mode === 'wallRun' || m.mode === 'wallSlide';
      if (on && r.p.body.kickCount >= LOCAL.maxKicks && r.p.body.airJumpAvailable && m.modeTime > 0.03) {
        expect(r.p.hud().affordances ?? []).toContain('doubleJump');
        const before = r.events('jump').length;
        r.step({ move: { x: 0.6, y: 0.5 }, down: ['jump', 'forward', 'sprint'], pressed: ['jump'] });
        const js = r.events('jump').slice(before);
        expect(js.map((e) => e.kind)).toEqual(['double']);
        expect(r.p.body.airJumpAvailable).toBe(false);
        expect(r.p.vel.y).toBeGreaterThan(0);
        checked = true;
        break;
      }
      const touching = Math.abs(r.p.pos.x) >= 1.5 - 0.38;
      const press = i === 2 || (i > 2 && !m.grounded && (touching || on) && r.p.body.kickCount < LOCAL.maxKicks && i % 3 === 0);
      r.step({ move: { x: 0.6, y: 0.5 }, down: press ? ['jump', 'forward', 'sprint'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
      if (i > 10 && r.p.motor.grounded) break;
    }
    expect(checked).toBe(true);
  });
});

describe('S2: the kick buffer covers a run-up entry', () => {
  it('head-on (run-up) and glancing (along-run / cling): Space 8 and 9 frames before contact kicks on it, 10 frames before does not', () => {
    for (const phi of [70, 30]) {
      const ja = phi === 70 ? 2.4 : 3.5; // (70° with the stick turned 60° into the wall: a head-on rising contact → the run up)
      for (const f of [8, 9]) expect(sloppyKick(3, phi, phi === 70 ? 60 : 0, -f / 60, null, false, ja).first, `${phi}° −${f} frames`).toBe(true);
      expect(sloppyKick(3, phi, phi === 70 ? 60 : 0, -10 / 60, null, false, ja).first, `${phi}° −10 frames`).toBe(false);
    }
  });
});

describe('S3: narrow posts and plain cylinders never grant kicks (slide down them, no wallJump cue)', () => {
  const posts: [string, Solid][] = [
    ['a 0.4 m square post', P(5301, -0.2, 0, 10, 0.2, 8, 10.4)],
    ['a 1.19 m face', P(5302, -0.595, 0, 10, 0.595, 8, 11)],
    ['a plain 0.8 m cylinder', { ...P(5303, -0.4, 0, 10, 0.4, 8, 10.8), shape: 'cylinder' }],
  ];
  for (const [name, post] of posts)
    it(`${name}: a descending contact + Space is never a wall kick`, () => {
      const r = rig({ x: 0, y: 0, z: 4 }, { level: flatLevel([post]) });
      r.until(() => r.p.pos.z > 6, { down: ['forward'] }, 120);
      r.step(jumpSpec({ down: ['forward'] }, true));
      let pressedOnContact = false;
      for (let i = 0; i < 120; i++) {
        const m = r.p.motor;
        const touching = r.p.pos.z > 10 - 0.38 - 0.05 && m.mode !== 'ground';
        if (m.mode === 'wallSlide' || m.mode === 'wallRun') expect(r.p.hud().affordances ?? []).not.toContain('wallJump');
        const press = touching && r.p.vel.y < 0 && !pressedOnContact;
        if (press) pressedOnContact = true;
        r.step(press ? jumpSpec({ down: ['forward'] }, true) : { down: ['forward'] });
        if (r.p.motor.grounded && i > 5) break;
      }
      expect(kicksOf(r)).toBe(0);
    });
  it('a 1.2 m pillar still kicks', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel([P(5304, -0.6, 0, 10, 0.6, 8, 11.2)]) });
    let jumped = false;
    let kicked = false;
    for (let i = 0; i < 160 && !kicked; i++) {
      const m = r.p.motor;
      const on = m.mode === 'wallSlide' || m.mode === 'wallRun';
      const press = (!jumped && m.grounded && r.p.pos.z > 7.6) || (on && m.modeTime > 0.05);
      if (press) jumped = true;
      r.step(press ? jumpSpec({ down: ['forward'] }, true) : { down: jumped ? ['forward', 'jump'] : ['forward'] });
      kicked = kicksOf(r) > 0;
    }
    expect(kicked).toBe(true);
  });
});

describe('S4: a cling does not extend the ordinary wall stick', () => {
  it('stick released during a cling: off the wall at the cling\u2019s end (≤ clingTime + 2 frames), not 0.15 s later', () => {
    const c = rig({ x: 0, y: 0, z: -4 }, { level: flatLevel(singleWall(10)) });
    c.until(() => c.p.pos.z > 2, { down: ['forward', 'sprint'] }, 120);
    c.step({ down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    c.until(() => c.p.view().anim === 'wallCling' || c.p.motor.grounded, { down: ['forward', 'sprint', 'jump'] }, 60);
    expect(c.p.view().anim).toBe('wallCling');
    let t = 0;
    while (c.p.motor.mode === 'wallSlide' && t < 60) {
      c.step({});
      t++;
    }
    expect(t / 60).toBeLessThan(LOCAL.clingTime + 2.5 / 60);
  });
});
