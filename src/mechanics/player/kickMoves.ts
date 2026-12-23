// KICKING FROM WALL TO WALL with the real player: the driver `climbRun` (forestMoves.ts) is not. He runs, jumps, steers at one wall, presses
// jump a chosen number of steps after each contact, steers at the opposite wall, and after the last kick plays a finish (a heading, double
// jump, dash, Phase, swings). Used by narrow.test.ts. Test helper, not game code.
//  Not steered here: `finish` gives only its dj, dash, phase and atk; its run, kick, rhythm, slide, turn, hangBack and dyaw are not played.
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { forwardFromYaw } from '../../core/math';
import type { Sim } from '../../core/sim';
import { mutate, plan, type Plan } from './forestMoves';
import { LOCAL } from './motor';
import type { Player } from './player';
import { inp } from './testkit';

export interface KickPlan {
  /** along: below 0 = metres outside the open end, 0..1 = the share of the walls' length inside. across: -1..1 = the share of the free
   *  half-width. yaw: the run-up's heading relative to straight across (-PI/2 = along the walls, inwards from the open end). */
  start: { along: number; across: number; yaw: number };
  sprint: boolean;
  /** metres run before the jump */
  run: number;
  /** steps from a wall contact to the press, one for each kick */
  delays: number[];
  /** radians off straight across while flying; it carries him the same way along both walls */
  lead: number;
  /** steps after a kick at which the stick turns to the next wall */
  swap: number;
  kicks: number;
  /** its dj, dash, phase and atk times count from the last kick */
  finish: Plan;
  /** the heading after the last kick, relative to straight across */
  finishYaw: number;
}

const DELAYS = 6;
const MAX_DELAY = 24;
const MAX_SWAP = 12;
const OUTSIDE = 8;
const LIMIT = 420;
const NO_CONTACT = 90;
/** steps before a press that made no kick is repeated */
const REPRESS = 8;

const clip = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const int = (rnd: () => number, a: number, b: number): number => a + Math.floor(rnd() * (b - a + 1));

/** A charge does not survive a wall contact or a kick (combat allows no parkour while it is held, except to a falling man), so a swing that
 *  `plan` begins before its jump begins just after the last kick here, held as long as before. */
function afterKick(g: Plan): Plan {
  let from = 1;
  const atk = g.atk.map(([a, b]): [number, number] => {
    const start = Math.max(a, from);
    const end = start + Math.max(1, b - a);
    from = end + 1;
    return [start, end];
  });
  return { ...g, atk };
}

export function drawKick(rnd: () => number, phase: boolean): KickPlan {
  const along = rnd() < 0.5 ? -rnd() * OUTSIDE : rnd();
  const quick = rnd() < 0.5;
  let yaw = -Math.PI / 2 + (rnd() - 0.5);
  if (along >= 0 && rnd() < 0.5) yaw = (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 1.6;
  else if (rnd() < 0.2) yaw = (rnd() - 0.5) * 2 * Math.PI;
  return {
    start: { along, across: (rnd() - 0.5) * 2, yaw },
    sprint: rnd() < 0.8,
    run: along < 0 ? Math.max(0, -along - 3 + rnd() * 6) : [0, 0.6, 1.5, 2.5, 4][int(rnd, 0, 4)],
    delays: Array.from({ length: DELAYS }, () => int(rnd, 0, quick ? 6 : MAX_DELAY)),
    lead: rnd() < 0.3 ? 0 : (rnd() - 0.5) * 1.8,
    swap: int(rnd, 0, MAX_SWAP),
    kicks: int(rnd, 1, DELAYS),
    finish: afterKick(plan(rnd, 0, phase)),
    finishYaw: (rnd() - 0.5) * 2 * Math.PI,
  };
}

/** a plan near `g`: one to three things changed a little */
export function mutateKick(g: KickPlan, rnd: () => number, phase: boolean): KickPlan {
  const o: KickPlan = { ...g, start: { ...g.start }, delays: [...g.delays] };
  for (let n = int(rnd, 1, 3); n > 0; n--) {
    switch (int(rnd, 0, 10)) {
      case 0:
        // (a start stays on its own side of the open end: the two sides are measured differently)
        o.start.along = o.start.along < 0 ? clip(o.start.along + (rnd() - 0.5) * 1.5, -OUTSIDE, -0.01) : clip(o.start.along + (rnd() - 0.5) * 0.2, 0, 1);
        break;
      case 1:
        o.start.across = clip(o.start.across + (rnd() - 0.5) * 0.5, -1, 1);
        break;
      case 2:
        o.start.yaw += (rnd() - 0.5) * 0.4;
        break;
      case 3:
        o.run = Math.max(0, o.run + (rnd() - 0.5) * 1.5);
        break;
      case 4:
      case 5: {
        const i = int(rnd, 0, Math.min(o.kicks, DELAYS) - 1);
        o.delays[i] = clip(o.delays[i] + int(rnd, -5, 5), 0, MAX_DELAY);
        break;
      }
      case 6:
        o.lead = clip(o.lead + (rnd() - 0.5) * 0.4, -1.4, 1.4);
        break;
      case 7:
        o.swap = clip(o.swap + int(rnd, -3, 3), 0, MAX_SWAP);
        break;
      case 8:
        if (rnd() < 0.2) o.sprint = !o.sprint;
        else o.kicks = clip(o.kicks + (rnd() < 0.5 ? -1 : 1), 1, DELAYS);
        break;
      case 9:
        o.finishYaw += (rnd() - 0.5) * 0.6;
        break;
      default:
        o.finish = afterKick(mutate(o.finish, rnd, phase));
    }
  }
  return o;
}

/** One try from where he stands. `axisYaw` = the heading straight across the gap. `see` runs every step: true ends the try. Returns the
 *  highest feet over his first standing height, and the kicks his body counted. */
export function kickRun(sim: Sim, p: Player, axisYaw: number, g: KickPlan, see: () => boolean): { peak: number; kicks: number } {
  const from = { ...p.pos };
  const axis = forwardFromYaw(axisYaw);
  // (the motor allows LOCAL.maxKicks in one airtime: a press after that would only spend the double jump)
  const quota = Math.min(g.kicks, LOCAL.maxKicks);
  let side = Math.cos(g.start.yaw) >= 0 ? 1 : -1;
  let next = side;
  let jumpAt = -1;
  let lastContact = 0;
  let pressAt = -1;
  let kickAt = -1;
  let finishAt = -1;
  let counted = p.body.kickCount;
  let kicks = 0;
  let held = 0;
  let stand = 0;
  let peak = 0;
  for (let k = 0; k < LIMIT; k++) {
    const pressed: Action[] = [];
    const released: Action[] = [];
    const down: Action[] = ['forward'];
    if (g.sprint) down.push('sprint');
    const mode = p.motor.mode;
    const wall = mode === 'wallRun' || mode === 'wallSlide';
    let heading = axisYaw + g.start.yaw;
    if (jumpAt < 0) {
      if (Math.hypot(p.pos.x - from.x, p.pos.z - from.z) >= g.run - 0.05 || k > 60) {
        jumpAt = k;
        lastContact = k;
        pressed.push('jump');
      }
    } else {
      if (finishAt < 0 && wall) {
        lastContact = k;
        if (pressAt < 0) {
          pressAt = k + g.delays[Math.min(kicks, DELAYS - 1)];
          const n = p.motor.wallNormal;
          const facing = n ? n.x * axis.x + n.z * axis.z : 0;
          if (Math.abs(facing) > 0.5) side = facing < 0 ? 1 : -1;
          next = side;
        }
        // (before kickRearm is over a press would spend the double jump instead of kicking)
        if (k >= pressAt && p.body.sinceWallKick >= LOCAL.kickRearm) {
          pressed.push('jump');
          pressAt = k + REPRESS;
        }
      } else pressAt = -1;
      if (finishAt < 0 && k - lastContact >= NO_CONTACT) finishAt = k;
      if (next !== side && k > kickAt + g.swap) side = next;
      heading = side > 0 ? axisYaw + g.lead : axisYaw + Math.PI - g.lead;
      if (finishAt >= 0) {
        const t = k - finishAt;
        const f = g.finish;
        heading = axisYaw + g.finishYaw;
        if (t === f.dj) pressed.push('jump');
        if (t === f.dash) pressed.push('dodge');
        if (f.phase.includes(t)) pressed.push('ability3');
        if (f.atk.some(([a, b]) => t >= a && t < b)) {
          if (!held) pressed.push('attack');
          held++;
          down.push('attack');
        } else if (held) {
          released.push('attack');
          held = 0;
        }
      }
      if (mode === 'ledgeHang' && !pressed.includes('jump')) pressed.push('jump');
    }
    if (pressed.includes('jump') || (!p.motor.grounded && p.vel.y > 0)) down.push('jump');
    sim.step(inp({ yaw: heading, down, pressed, released, held: { attack: held * FIXED_DT } }), FIXED_DT);
    const now = p.body.kickCount;
    if (now > counted) {
      kicks += now - counted;
      kickAt = k;
      lastContact = k;
      pressAt = -1;
      next = -side;
      if (finishAt < 0 && kicks >= quota) finishAt = k;
    }
    counted = now;
    peak = Math.max(peak, p.pos.y - from.y);
    if (see()) break;
    stand = p.motor.grounded ? stand + 1 : 0;
    if (jumpAt >= 0 && k > jumpAt + 10 && stand > 4) break;
  }
  return { peak, kicks };
}
