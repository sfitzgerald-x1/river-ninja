// THE JOURNEY — per-leg structures (forest → village → platforming → boss), built on the terrain coder's ground.
// The interface the world coder's assembly calls (proposed in PLAN-leg2.md): a pure function per leg returns what the
// leg adds and what ground items it clears; `applyLeg` stamps ids and `leg` onto a Level.
import type { Checkpoint, Decor, EnemySpawn, Fall, Level, LegId, LevelPath, River, Solid, TerrainData, Zone } from '../../core/contract';
import type { Box3 } from '../../core/math';
import type { AscentLayout } from '../ascent/layout';

/** What a leg builder reads: the layout in the level's frame, the final terrain, the relief's lines, the ground built. */
export interface JourneyCtx {
  layout: AscentLayout;
  terrain: TerrainData;
  /** The relief's distance field to the containment lines (per terrain vertex, `grid` layout). */
  info: { containD: Float32Array; grid: { originX: number; originZ: number; cellSize: number; cols: number; rows: number } };
  /** The seals' boxes (`sealBoxes(layout, info)`). */
  seals: Box3[];
  /** What the relief, water, rocks and planting built (read only). */
  ground: { solids: readonly Solid[]; rivers: readonly River[]; falls: readonly Fall[]; decor: readonly Decor[]; zones: readonly Zone[] };
  seed: number;
  /** The cliff road's gap (a placeholder until the lead rules): deck-to-deck length and the optional runnable face. */
  gap?: GapSpec;
}

export interface GapSpec {
  /** Deck to deck along the road (m): the washed-out bridge's stubs overhang the ground gap to make it. */
  length: number;
  /** A straight runnable face along the gap's east side. */
  face?: boolean;
}
export const GAP_DEFAULT: GapSpec = { length: 14, face: false };

export type SolidSpec = Omit<Solid, 'id' | 'leg'> & { key?: string };
export interface SquadSpec {
  key: string;
  members: Omit<EnemySpawn, 'id' | 'groupId' | 'leg'>[];
}

/** A building the validator checks for completeness (body, courses, porch or marker share one group). */
export interface BuildingCheck {
  name: string;
  group: number;
  body: Box3;
}

export interface LegStructures {
  leg: LegId;
  solids: SolidSpec[];
  zones: Omit<Zone, 'id' | 'leg'>[];
  decor: Omit<Decor, 'id' | 'leg'>[];
  squads: SquadSpec[];
  checkpoints: Omit<Checkpoint, 'id' | 'leg'>[];
  paths: Omit<LevelPath, 'leg'>[];
  sections: NonNullable<Level['sections']>;
  /** Ground items to remove before adding: tree trunks + tree decor, undergrowth decor, grass / thicket zones. */
  clear: { box: Box3; trees: boolean; undergrowth: boolean; zones: boolean }[];
  checks: {
    buildings: BuildingCheck[];
    /** Fight grounds (12 × 12 m) by squad key. */
    fights: { key: string; x: number; z: number }[];
    shrines: { name: string; x: number; z: number }[];
  };
}

/** Id bases for `applyLeg` (the world coder's assembly owns the numbering). */
export interface LegIds {
  solid: number;
  zone: number;
  decor: number;
  ninja: number;
  group: number;
  checkpoint: number;
}
