// POC teleport points in the test range fort "Test Keep" (the StubPlayer cannot climb). T cycles them in this order:
// wall top → plunge point over his head (he is still dormant: press E while falling) → courtyard → outside the gate →
// the south wall west of the gate (a thrust bait spot).
import type { Vec3 } from '../../core/math';

export interface Teleport {
  name: string;
  pos: Vec3;
  yaw: number;
}

export const PLAYER_START: Vec3 = { x: 0, y: 0, z: 138 }; // outside the gate, facing the fort

export const TELEPORTS: readonly Teleport[] = [
  { name: 'south wall top', pos: { x: -8, y: 8.02, z: 150.75 }, yaw: 0 },
  { name: 'plunge (falling over his head — press E)', pos: { x: 0, y: 8.5, z: 176.2 }, yaw: Math.PI },
  { name: 'courtyard', pos: { x: 0, y: 0.02, z: 158 }, yaw: 0 },
  { name: 'outside the gate', pos: { ...PLAYER_START }, yaw: 0 },
  { name: 'south wall, west of the gate (phase 2+: bait a thrust into the wall, roll aside)', pos: { x: -10, y: 0.02, z: 152.4 }, yaw: 0 },
];
