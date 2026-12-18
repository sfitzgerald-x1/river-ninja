// The FLOW LINE (movement v3, plan §9.3): a believable run of parkour pieces along +Z — a garden fence, a shed roof, an
// alley of two plain walls, a 6 m building, a roof gap — and the scripted input that runs it with sprint held. Shared
// by the flow-line test and the POC's ?demo=flow. Test / POC support only (mechanics code never imports it).
import type { InputState, Level, Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { MotorMode } from '../shared/player';

export const FLOW_START: Vec3 = { x: 0, y: 0, z: 0 };
export const FLOW_END_Z = 104;
const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tag: string): Solid => ({
  id,
  box: box3(x0, y0, z0, x1, y1, z1),
  material: tag === 'fence' ? 'wood' : 'stone',
  tag,
});
export const FLOW_SOLIDS: Solid[] = [
  S(2001, -6, 0, 14, 6, 1.0, 14.2, 'fence'), // garden fence: speed vault
  S(2002, -6, 0, 26, 6, 3, 34, 'shed'), // shed roof 3 m: jump + speed mantle
  S(2003, -2.75, 0, 36, -1.75, 12, 68, 'wall'), // alley, 3.5 m wide (a wall-kick ladder)
  S(2004, 1.75, 0, 36, 2.75, 12, 68, 'wall'),
  S(2005, -8, 0, 72, 8, 6, 88, 'house'), // 6 m building
  S(2006, -8, 0, 93, 8, 5.5, 110, 'house'), // across a 5 m roof gap
];
/** The flow-line level: flat ground and the pieces above (applied to a test-level copy). */
export function flowLevel(l: Level): void {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 81, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = FLOW_SOLIDS.map((s) => ({ ...s, box: { min: { ...s.box.min }, max: { ...s.box.max } } }));
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
  l.spawns.player = { ...FLOW_START };
}

/** Minimal view of the player the script reads (works with any motor exposing these). */
export interface FlowBody {
  pos: Vec3;
  grounded: boolean;
  mode: MotorMode;
  modeTime: number;
}

/**
 * The scripted input of the flow line (camera yaw 0: forward = +Z; stick +x = toward −X): sprint held throughout;
 * Space before the shed, off the end of the shed roof toward the left alley wall, after 0.3 s of the wall run and on
 * each cling after a kick (v3.1 wall kicks; the stick angles toward the wall ahead, then forward), and before the roof
 * gap.
 */
export function flowScript(): (b: FlowBody) => InputState {
  let side = 1;
  let runs = 0;
  let kicks = 0;
  let prevMode: MotorMode = 'ground';
  let shedJump = false;
  let roofJump = false;
  let gapJump = false;
  return (b) => {
    const i = emptyInput();
    i.down.forward = true;
    i.down.sprint = true;
    i.held.sprint = 1;
    i.cameraYaw = 0;
    i.move = { x: 0, y: 1 };
    let press = false;
    const z = b.pos.z;
    if (b.mode === 'wallRun' && prevMode !== 'wallRun') runs++;
    if (!shedJump && b.grounded && z >= 24.3) press = shedJump = true;
    if (!roofJump && b.grounded && b.pos.y > 2.9 && z >= 33.2) {
      press = roofJump = true;
      side = 1;
    }
    if (roofJump && z < 68 && kicks < 2) i.move = { x: side * 0.6, y: 0.8 }; // toward the alley wall ahead
    if ((b.mode === 'wallRun' && b.modeTime >= 0.3) || (b.mode === 'wallSlide' && b.modeTime >= 0.05 && kicks < 2)) {
      press = true;
      side = -side;
      kicks++;
    }
    if (kicks >= 2 && z < 72) i.move = { x: 0, y: 1 }; // out of the alley, onto the 6 m building
    if (!gapJump && b.grounded && b.pos.y > 5.9 && z >= 86.8) press = gapJump = true;
    if (press) {
      i.down.jump = true;
      i.pressed.jump = true;
    } else if (!b.grounded) i.down.jump = true; // (hold through the airtime: full jumps)
    prevMode = b.mode;
    return i;
  };
}
