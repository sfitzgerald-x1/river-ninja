// THE ASCENT'S CAMP (K8 bench fixture): the Bandit King's arena shaped like the ascent level's first arena, as the
// Mechanics Lead specified it to the world coder. Pure Level data, same 28.8 × 28.8 m courtyard as the toll camp:
//   WEST + SOUTH: a 3.5 m palisade (0.6 m thick, climbable), lowered to 3.2 m at the two vault stretches
//     (Fort.entrances: west z −4 … 4, south x 6 … 10); the GATE in the south wall (x −2.5 … 2.5, Fort.gate);
//   EAST: no wall — the RIVER BANK: the camp floor ends at x 14.5 in a 2.75 m drop to wading water (a shallow river
//     0.4 m deep; no hazard zone: a parkour line comes in there);
//   NORTH: no wall — open ground; a GROUND-LEVEL entrance (Fort.entrances, x −6 … 6) is where reinforcements run in;
//   the WATCH DECK: one 3.5 m block 2.4 × 2.4 m mid-yard + a second 3.5 m block 3 m east of it (a kick gap);
//   crates for his wall stuns; the cook fire at (−2, −6) with his THREE henchmen sitting round it (his group, inside the
//   courtyard: he adopts them).
import type { Decor, EnemySpawn, Fort, Level, Solid } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { CAMP, kingSpawn } from './arena';

export const ASCENT = {
  wallH: 3.5,
  vaultH: 3.2,
  bankX: 14.5, // the camp floor's east edge (the bank's lip)
  bankDrop: 2.75, // m down to the river bed
  waterDepth: 0.4, // wading water
  deck: { min: { x: 0, z: -2.4 }, max: { x: 2.4, z: 0 }, top: 3.5 },
  kick: { min: { x: 5.4, z: -2.4 }, max: { x: 6.6, z: 0 }, top: 3.5 }, // 3 m east of the deck: the kick gap
  vaultW: box3(-CAMP.half, 3.2, -4, -CAMP.half + CAMP.wall, 5.2, 4),
  vaultS: box3(6, 3.2, -CAMP.half, 10, 5.2, -CAMP.half + CAMP.wall),
  north: box3(-6, 0, CAMP.inner, 6, 3, CAMP.inner + 0.6), // ground level: a run-in
} as const;

/** The arena's solids (ids allocated per call: identical calls, identical ids). */
export function ascentSolids(): Solid[] {
  let ids = 41_000;
  const S = (b: Box3, tag: string, extra: Partial<Solid> = {}): Solid => ({ id: ids++, box: b, material: 'wood', tag, group: CAMP.fortId, ...extra });
  const { half: h, wall: t, gateHalf: g } = CAMP;
  const H = ASCENT.wallH;
  const V = ASCENT.vaultH;
  const c = { climbable: true };
  return [
    // west: 3.5 m, 3.2 m along the vault stretch z −4 … 4
    S(box3(-h, 0, -h, -h + t, H, -4), 'palisade', c),
    S(box3(-h, 0, -4, -h + t, V, 4), 'palisade', c),
    S(box3(-h, 0, 4, -h + t, H, CAMP.inner), 'palisade', c),
    // south: the gate (x −2.5 … 2.5), 3.2 m along the vault stretch x 6 … 10
    S(box3(-h, 0, -h, -g, H, -h + t), 'palisade', c),
    S(box3(g, 0, -h, 6, H, -h + t), 'palisade', c),
    S(box3(6, 0, -h, 10, V, -h + t), 'palisade', c),
    S(box3(10, 0, -h, ASCENT.bankX, H, -h + t), 'palisade', c),
    S(box3(-g, 4, -h, g, 4.6, -h + t), 'gate'),
    // crates (his wall stuns), off the deck
    S(box3(-12, 0, -11, -10, 2.2, -9), 'crate'),
    S(box3(6, 0, -9, 8.5, 1.6, -7), 'crate'),
    S(box3(2, 0, 9, 3.6, 1.2, 10.6), 'crate'),
    S(box3(-14.4, 0, 6, -12, 2.0, 8), 'crate'),
    // the watch deck + its kick-gap partner
    S(box3(ASCENT.deck.min.x, 0, ASCENT.deck.min.z, ASCENT.deck.max.x, ASCENT.deck.top, ASCENT.deck.max.z), 'platform', c),
    S(box3(ASCENT.kick.min.x, 0, ASCENT.kick.min.z, ASCENT.kick.max.x, ASCENT.kick.top, ASCENT.kick.max.z), 'platform', c),
  ];
}

export function ascentFort(): Fort {
  const { half: h, wall: t, gateHalf: g, inner: i } = CAMP;
  return {
    id: CAMP.fortId,
    name: 'The Bandit Camp',
    bounds: box3(-h, 0, -h, ASCENT.bankX, ASCENT.wallH + 2, i),
    // the whole camp floor; ≥ deck + 3 m tall
    courtyard: box3(-i, 0, -i, i, ASCENT.deck.top + 4, i),
    entrances: [box3(-g, 0, -h, g, 4, -h + t), ASCENT.vaultW, ASCENT.vaultS, ASCENT.north],
    bossSpawnId: CAMP.kingId,
    gate: box3(-g, 0, -h, g, 4, -h + t),
    shrine: { x: 0, y: 0, z: 10 },
  };
}

/** His three henchmen, SITTING round the fire (his group, inside the courtyard: adopted as his starting three). */
export function ascentHenchmen(firstId = 650): EnemySpawn[] {
  const f = CAMP.fire;
  return [0, 1, 2].map((k) => {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    const pos: Vec3 = { x: f.x + Math.sin(a) * 1.9, y: 0, z: f.z + Math.cos(a) * 1.9 };
    return { id: firstId + k, kind: 'ninja' as const, class: 'bandit' as const, pos, yaw: a + Math.PI, groupId: CAMP.groupId, rest: 'sit' as const };
  });
}

/** The fight's spawns in the ascent camp: the King and his three adopted henchmen. */
export const ascentSpawns = (): EnemySpawn[] => [kingSpawn(), ...ascentHenchmen()];

export function ascentCampLevel(opts: { extraSolids?: Solid[]; enemies?: EnemySpawn[] } = {}): Level {
  const fort = ascentFort();
  const ground = (x: number) => (x <= ASCENT.bankX ? 0 : -ASCENT.bankDrop);
  const decor: Decor[] = [{ id: 1, kind: 'campfire', pos: { ...CAMP.fire }, yaw: 0, scale: 1, seed: 3 }];
  const surf = -ASCENT.bankDrop + ASCENT.waterDepth;
  return {
    name: 'the ascent camp (bench)',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    // 0.25 m cells: the bank is a 2.75 m drop within one cell (a bank, not a ramp)
    terrain: terrainFromFn(-60, -60, 0.25, 481, 481, (x) => ground(x)),
    solids: [...ascentSolids(), ...(opts.extraSolids ?? [])],
    // the bank's face is climbable (the parkour line's last step): a body knocked down into the river climbs back
    zones: [
      { id: 1, kind: 'fortInterior', box: fort.courtyard, tag: 'camp' },
      { id: 2, kind: 'climb', box: box3(ASCENT.bankX - 0.05, -ASCENT.bankDrop, -CAMP.inner, ASCENT.bankX + 0.6, 0.3, CAMP.inner), tag: 'bank' },
    ],
    rivers: [{ points: [{ x: 22, y: -60 }, { x: 22, y: 60 }], widths: [15, 15], surfaceY: [surf, surf], flow: 0.6 }],
    decor,
    spawns: { player: { x: 0, y: 0, z: -24 }, playerYaw: 0, enemies: opts.enemies ?? [] },
    forts: [fort],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0.4, y: 0.8, z: 0.3 }, fog: 0.006, seed: 41 },
  };
}
