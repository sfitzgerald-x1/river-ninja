// ATTACK STEPS TOWARD THE PALACE'S WEST WALLS: 1 m behind those walls lie 'deepWater' zones marked `returnOnly` (`hillsideReturn.ts`). An attack's
// step looks ahead for deep water THROUGH walls (`hazardFree`), so near such a wall it was dropped and he struck standing still. The rule: nothing
// outside a wall changes a fight inside it. The real journey, the real player and kit, no enemies; the CONTROL is the same level without the marked
// zones. From 1.5 m the zone begins 2.15 m ahead of his body: a light steps 0.5 m, a heavy 0.6 m, a spin 2 m
// after its opener's 0.5 m: only the spin looks that far.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Level, Zone } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, forwardFromYaw } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { NORTH_LIFT } from '../../world/northLift';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { AT, makeArena, stepAt, useDepth } from './testing';

const T = { timeout: 1_800_000 };
const real = (o: PlayerOptions) => createPlayer(o);
const newArena = (level?: (l: Level) => void, yaw = 0) => makeArena(real, AT(-20, 0), yaw, [], level);
type Arena = ReturnType<typeof newArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const HEAVY = 'heavy' as Action;
const R = BODY_SIZE.player.radius;
/** his centre to the wall's inner face (m) */
const OFF = 1.5;
const WEST = -Math.PI / 2; // (yaw 0 faces +z)

interface Wall { name: string; yaw: number; floor: number; spots: [x: number, z: number][] }
/** the new valley raises the whole palace by this much */
const LIFT = NORTH_LIFT.on ? NORTH_LIFT.dy : 0;
const westWall = (name: string, face: number, floor: number, zs: number[]): Wall => ({ name, yaw: WEST, floor: floor + LIFT, spots: zs.map((z) => [face + OFF, z]) });
/** (spots inside the raised deck, a storehouse and the like are left out by the control) */
const WALLS: Wall[] = [
  westWall('drill yard', -39.5, 68, [790, 793, 796, 799, 802, 805, 808, 811, 814, 817]),
  westWall('lane', -40, 68, [824.5, 826, 827.5, 829, 830.5]),
  westWall('audience hall', -41, 68, [836, 841, 846, 851]),
  // With the Garden of the Four Seasons on, winter's west wall stands at x = -57 (floor 68) from z = 853 to 897, with the hillside return zone 1 m behind it at x <= -58.
  westWall('garden, winter west wall', -57, 68, [856, 860, 864, 868, 872, 876, 880, 884, 888, 892]),
];

/**
 * The attacks; `before` runs just before the step that starts the last drive. A spin steps along the CAMERA, not the stick. With forward held from
 * the press, its opener is the thrust (1.2 m), which alone brings him to the wall, so nothing is left for the spin to lose: the spin with the stick
 * at rest is the one that shows the fault.
 */
const spin = (stick: Action[]) => (w: Arena, before?: () => void) => {
  w.step(w.input(stick, ['attack']));
  w.step(w.input([...stick, 'attack']), stepAt(1.0) + 2);
  before?.();
  w.step(w.input(stick, [], ['attack']));
};
const ATTACKS: Record<string, (w: Arena, before?: () => void) => void> = {
  light: (w, before) => { before?.(); w.tap('attack'); },
  heavy: (w, before) => { before?.(); w.step(w.input([], [HEAVY])); },
  'spin, forward held': spin(['forward']),
  'spin, stick at rest': spin([]),
};
/** steps to the end of any of them after its last input (the longest, a heavy that hits nothing: 0.92 s) */
const REST = 75;
const isSpin = (attack: string) => attack.startsWith('spin');
/** the attack really ran */
const ran = (w: Arena, attack: string) => (isSpin(attack) ? w.events('chargeRelease').length === 1 : w.events('swipe').length === 1);

let L: Level;
let marked: Zone[];
beforeAll(() => {
  L = buildJourney(1);
  marked = L.zones.filter((z) => z.returnOnly);
}, T.timeout);

/** the journey with these zones, nobody in it */
const journey = (zones: Zone[]) => newArena((l) => Object.assign(l, { ...L, zones: [...zones], solids: [...L.solids], spawns: { ...L.spawns, enemies: [] } }), WEST);

/** a fresh respawn on the spot, settled: does he stand there? */
function stand(w: Arena, wall: Wall, [x, z]: [number, number]): boolean {
  const y = w.sim.physics.groundHeight(x, z, wall.floor + 1).y;
  w.setCamera(wall.yaw);
  w.p.respawn({ x, y: y + 0.02, z }, w.sim.context(emptyInput(), FIXED_DT));
  w.settle(40);
  w.clear();
  const p = w.p.pos;
  return w.m.grounded && Math.abs(y - wall.floor) < 1 && Math.abs(p.y - y) < 0.1 && Math.hypot(p.x - x, p.z - z) < 0.05;
}

/** one attack from the spot: how far toward the wall he is at its end, and how much of that is the last drive's (a spin's without its opener) */
function strike(w: Arena, wall: Wall, spot: [number, number], attack: string) {
  const stood = stand(w, wall, spot);
  const f = forwardFromYaw(wall.yaw), from = { ...w.p.pos };
  const toward = () => (w.p.pos.x - from.x) * f.x + (w.p.pos.z - from.z) * f.z;
  let before = 0;
  ATTACKS[attack](w, () => (before = toward()));
  w.step(emptyInput(), REST);
  const moved = toward();
  return { ok: stood && ran(w, attack) && w.kit.combat.phase() === 'idle' && w.events('playerReturned').length === 0, moved, drive: moved - before };
}

describe("attack steps toward the palace's west walls: the marked zones behind them change nothing", () => {
  useDepth(ALL_ON);

  it('the journey has the marked zones, all of them deepWater', () => {
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.every((z) => z.kind === 'deepWater')).toBe(true);
  });

  it('row 1: light, heavy and spin carry him as far toward the wall with the zones as without them', T, () => {
    const withZones = journey(L.zones), control = journey(L.zones.filter((z) => !z.returnOnly));
    const bad: string[] = [], lines: string[] = [];
    for (const wall of WALLS) {
      const spots = wall.spots.filter((s) => stand(control, wall, s));
      if (spots.length < 2) bad.push(`${wall.name}: he stands at ${spots.length} of ${wall.spots.length} spots`);
      for (const attack of Object.keys(ATTACKS)) {
        let most = 0; // the longest step in the control
        let worst = { a: 0, b: 0, gap: -1 }; // the spot where the two levels differ most: the printed line
        for (const s of spots) {
          const a = strike(withZones, wall, s, attack), b = strike(control, wall, s, attack);
          const at = `${wall.name}, ${attack}, (${s[0]}, ${s[1]})`;
          if (!a.ok || !b.ok) bad.push(`${at}: did not run as meant (with zones ${a.ok}, without ${b.ok})`);
          const gap = Math.abs(a.moved - b.moved);
          if (gap > worst.gap) worst = { a: a.moved, b: b.moved, gap };
          if (gap > 0.01) bad.push(`${at}: with zones ${a.moved.toFixed(3)} m, without ${b.moved.toFixed(3)} m`);
          most = Math.max(most, b.drive);
        }
        lines.push(`ZA ${wall.name} ${attack}: with zones ${worst.a.toFixed(2)} m, without ${worst.b.toFixed(2)} m`);
        // (the control really steps; not asked of the spin with forward held: its opener has already brought him to the wall)
        if (attack !== 'spin, forward held' && most <= 0.3) bad.push(`${wall.name}, ${attack}: steps only ${most.toFixed(3)} m in the control`);
      }
    }
    console.log(lines.join('\n'));
    expect(bad).toEqual([]);
  });

  it('row 1b: a sprint attack begun 2 m from the wall ends at the same place with the zones as without them', T, () => {
    const withZones = journey(L.zones), control = journey(L.zones.filter((z) => !z.returnOnly));
    const bad: string[] = [], lines: string[] = [];
    let ranAt = 0;
    for (const wall of WALLS) {
      const f = forwardFromYaw(wall.yaw), back = 5;
      const start = ([x, z]: [number, number]): [number, number] => [x - f.x * back, z - f.z * back];
      /** he runs at the wall and presses attack 2 m from it: his way from the press on, or null where he never got there */
      const dash = (w: Arena, s: [number, number]): number | null => {
        if (!stand(w, wall, start(s))) return null;
        const left = () => OFF + (s[0] - w.p.pos.x) * f.x + (s[1] - w.p.pos.z) * f.z;
        for (let k = 0; k < 120 && left() > 2; k++) w.step(w.input(['forward', 'sprint']));
        if (left() > 2 || !w.m.grounded) return null;
        const from = left();
        w.step(w.input(['forward', 'sprint'], ['attack']));
        w.step(emptyInput(), REST);
        return w.events('swipe').length > 0 ? from - left() : null;
      };
      let worst = { a: 0, b: 0, gap: -1 };
      for (const s of wall.spots) {
        const a = dash(withZones, s), b = dash(control, s);
        if (b === null) continue;
        ranAt++;
        const gap = Math.abs((a ?? 0) - b);
        if (gap > worst.gap) worst = { a: a ?? 0, b, gap };
        if (gap > 0.01) bad.push(`${wall.name}, sprint attack, (${s[0]}, ${s[1]}): with zones ${a === null ? 'did not run' : a.toFixed(3)} m, without ${b.toFixed(3)} m`);
      }
      lines.push(worst.gap < 0 ? `ZA ${wall.name} sprint attack: nowhere room for it` : `ZA ${wall.name} sprint attack: with zones ${worst.a.toFixed(2)} m, without ${worst.b.toFixed(2)} m`);
    }
    console.log(lines.join('\n'));
    expect(ranAt).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });

  it('row 2: a player put into a marked zone is in deep water', T, () => {
    const w = journey(L.zones), ph = w.sim.physics;
    for (const z of marked) {
      // On hillside strips, test 1 m behind the wall on terrain inside the zone's height; on elevated/narrow garden pocket zones, test the zone's interior centre.
      const x = z.box.max.x - z.box.min.x > 2 ? z.box.max.x - 1 : (z.box.min.x + z.box.max.x) / 2;
      let at: { x: number; y: number; z: number } | null = null;
      for (let k = z.box.min.z + 1; k < z.box.max.z - 1 && !at; k += 1) {
        const y = ph.terrainHeight(x, k);
        if (y > z.box.min.y && y < z.box.max.y - 1) at = { x, y: y + 0.01, z: k };
      }
      if (!at) at = { x: (z.box.min.x + z.box.max.x) / 2, y: Math.min(z.box.max.y - 0.1, Math.max(z.box.min.y + 0.1, (z.box.min.y + z.box.max.y) / 2)), z: (z.box.min.z + z.box.max.z) / 2 };
      Object.assign(w.p.pos, at);
      expect(ph.inZone(w.p.bounds(), 'deepWater'), `zone ${z.id}`).toBe(true);
    }
  });
});

describe('a deepWater zone 0.8 m ahead on flat ground', () => {
  useDepth(ALL_ON);
  // The zone is laid just before the last drive begins, 0.8 m ahead of where he then stands: laid at the start, a marked zone would give him back
  // during the spin's opening swing. (The stick is at rest: the slow walk of a charge does not look for zones.)
  const run = (attack: string, returnOnly: boolean) => {
    const w = newArena();
    w.settle();
    w.clear();
    let edge = NaN;
    let front = -Infinity;
    const lay = () => {
      const { x, z } = w.p.pos;
      edge = z + 0.8;
      const zone: Zone = { id: 9990, kind: 'deepWater', box: box3(x - 4, -2, edge, x + 4, 0.5, edge + 5.2), ...(returnOnly ? { returnOnly: true as const } : {}) };
      w.sim.level.zones = [...w.sim.level.zones, zone]; // (replaced, not edited: the zone grid is rebuilt)
    };
    const hp = w.p.health.hp;
    ATTACKS[attack](w, lay);
    front = Math.max(front, w.p.pos.z + R);
    for (let k = 0; k < REST; k++) {
      w.step();
      front = Math.max(front, w.p.pos.z + R);
    }
    // (a body that enters the zone is given back within the same step: the event tells of it, his place no longer does)
    const entered = front > edge + 1e-6 || w.events('playerReturned').length > 0;
    return { entered, ran: ran(w, attack), unhurt: w.p.health.hp === hp };
  };
  for (const attack of ['light', 'heavy', 'spin, stick at rest']) {
    it(`row 3: ${attack}: stops before the zone without the mark`, () => {
      expect(run(attack, false)).toEqual({ entered: false, ran: true, unhurt: true });
    });
    it(`row 3: ${attack}: does not stop before the same zone with returnOnly`, () => {
      expect(run(attack, true)).toEqual({ entered: true, ran: true, unhurt: true });
    });
  }
});
