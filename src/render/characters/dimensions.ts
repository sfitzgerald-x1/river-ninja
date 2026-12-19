import { BODY_SIZE, type CharacterView } from '../../core/contract';

// The run master shares a kind with the 2.9 m valley boss, not his body.
// Only the master scales uniformly. A crouching player's radius stays put.
export function masterScale(v: CharacterView) {
  return v.boss === 'shogun' && v.height ? v.height / 2 : 1;
}

export function bodyRadius(v: CharacterView & { radius?: number }) {
  return v.radius ?? (v.boss === 'shogun' && v.height ? 0.45 * masterScale(v) : BODY_SIZE[v.kind].radius);
}

// Mesh coordinates, not world reach. The sword matrix already accounts for
// body scale and the fixed blade length. The master has a straight point.
export const masterSwordScale = 1.85;
export const masterPointZ = 1.059 * masterSwordScale;
