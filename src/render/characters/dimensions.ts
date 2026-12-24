import { BODY_SIZE, type CharacterView } from '../../core/contract';

// Tangent to the grip at the guard. The tip turns away from the +Y bevel.
export const katanaBow = (u: number) => -(0.096 * u * u + (u === 1 ? 0.026 : 0));
export const katanaPointY = katanaBow(1);
export const katanaPointZ = 1.059;
// Rotate the hilt, not the steel at the guard, for a stroke aimed by its point.
export const katanaPitch = 2 * Math.atan2(katanaPointY, katanaPointZ);
export const bladeY = (v: CharacterView) => v.kind === 'player' ? 0.122 : katanaPointY;
export const katanaWidth = (u: number) => 0.043 - 0.012 * u;

// The run master shares a kind with the 2.9 m valley boss, not his body.
// Only the master scales uniformly. A crouching player's radius stays put.
export function masterScale(v: CharacterView) {
  return v.boss === 'shogun' && v.height ? v.height / 2 : 1;
}

export function bodyRadius(v: CharacterView) {
  return v.radius ?? (v.boss === 'shogun' && v.height ? 0.45 * masterScale(v) : BODY_SIZE[v.kind].radius);
}

// Mesh coordinates, not world reach. The sword matrix already accounts for
// body scale and the fixed blade length. The master has a straight point.
export const masterSwordScale = 1.85;
export const masterPointZ = 1.059 * masterSwordScale;
