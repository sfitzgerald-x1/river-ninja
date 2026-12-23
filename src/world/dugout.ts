// WHAT STANDS IN AND BEFORE THE HIDDEN DUGOUT beside the bamboo maze's dead end D5 (-37, 650): two boulders side by side at the spur's southern end, before
// the gap, the blue knight in the bay, and behind him the find on its stone between two candles. The ground is World Terrain's
// (`valleyDugout.ts`), which has also cleared what stood there: this step takes nothing away.
//
// (There were three more at its northern end. The two heaps flanked the way in like gateposts, and with the bamboo over the spur the northern one was what still
// showed: World Art 2's pictures and the water coder's measurement. Without it the way round the spur is wider too.
// Of the southern three the smallest is gone as well, and the front one is the highest now: with all three he ran on the spot between their tops, `dugout.test.ts`
// 2c (i). Seven arrangements tried on seed 1: 142 of 7,776 tries as they stood, 2 of 5,040 like this, by the strictest count.)
// THE BOULDERS are hunters' ground: every one is a slide-off top, so nobody rests where no white assassin reaches him. Tag 'outcrop', drawn exactly
// like 'rock': the hunters' forest is built after this step and takes every loose solid tagged 'rock' off its ground (`huntRock`).
// None is higher than `cap`: the north cliff's edge must stay 8.5 m over every top. One that would be is LOWER there, never moved.
//
// THE IDS. This step runs before the stables and the hunters' forest, which count on from the highest id they find. Ids after the highest would
// move every id of theirs (and the look of every rock drawn from its id), and nothing outside the dugout may change. So its solids and candles take
// the lowest ids free on the level and not named in the stretch's list, as the coping on the Ronin's gatehouse does (`ascent/roninRoof.ts`).
//
// ORDER: after all rock and bridges of the new valley, right before the stables (`newValley.ts`); every height is read from the finished ground.
import type { Decor, EnemySpawn, Level, Solid } from '../core/contract';
import { box3, type Vec3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { DUGOUT } from './dugoutOn';
import type { StretchRecord } from './stretch';
import { VALLEY_DUGOUT_OF } from './valleyDugout';

export const DUGOUT_PIECES = {
  by: 'the hidden dugout',
  boulders: {
    tag: 'outcrop',
    /** x, z, radius, height over the ground under its middle */
    at: [
      [-40.4, 646.0, 0.75, 1.8],
      [-41.3, 645.2, 0.6, 1.15],
    ] as readonly (readonly [x: number, z: number, r: number, h: number])[],
    /** m under the LOWEST ground it stands on: on the spur's slope it would hang free on the lower side otherwise */
    sunk: 0.7,
    /** no top over this (y) */
    cap: 69.85,
    /** … and none lower than this over the ground: such a one is left out */
    least: 0.3,
    /** the tops of two that touch lie at least so far apart (m): no flat place across both */
    apart: 0.15,
  },
  /** his own number, and his group's: fixed, because a saved run knows him by it, and outside every other range (the trails coder's list; the game's test links
   *  put their fighters into groups 9700 and 9800) */
  knight: { x: -61.5, z: 648, yaw: Math.PI / 2, id: 7801, group: 7801, ambush: { x: -62.25, z: 648, radius: 8.25 } },
  /** half of it is let into the bay's back wall; `under`, `over`: the floor */
  stone: { tag: 'find-stone', x0: -71, x1: -69.4, z0: 647.7, z1: 648.3, under: 0.2, over: 0.5 },
  find: { id: 704, x: -69.7, z: 648 },
  /** a tag of their own: the graveyard's candles are the Mourners' offerings, counted in their battle and drawn only with the graveyard */
  candles: { tag: 'dugout-candle', at: [[-68.6, 646.6], [-68.6, 649.6]] as readonly (readonly [number, number])[] },
};

export interface DugoutBoulder {
  /** null: left out */
  id: number | null;
  x: number;
  z: number;
  r: number;
  /** the ground under its middle, and its top (y) */
  ground: number;
  top: number;
  /** what became of it where it is not as listed */
  note?: string;
}
export interface DugoutRecord {
  boulders: DugoutBoulder[];
  stone: number;
  candles: number[];
  /** his enemy id and his group */
  knight: { id: number; group: number };
  find: number;
  added: { solids: number[]; decor: number[]; enemies: number[] };
  /** always empty: the ground step has cleared the place (`VALLEY_DUGOUT_OF`) */
  removed: number[];
}
export const DUGOUT_OF = new WeakMap<Level, DugoutRecord>();

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** THE TOPS, highest first: as listed, under the cap, and clear of the top of every neighbour it touches */
function boulderTops(hf: Heightfield): Omit<DugoutBoulder, 'id'>[] {
  const B = DUGOUT_PIECES.boulders;
  const out = B.at.map(([x, z, r, h]) => {
    const ground = hf.height(x, z);
    return { x, z, r, ground, top: r3(ground + h), notes: [] as string[], gone: false };
  });
  for (const b of out)
    if (b.top > B.cap) {
      b.notes.push(`${b.top.toFixed(2)} lowered to the cap ${B.cap}`);
      b.top = B.cap;
      b.gone = b.top - b.ground < B.least;
    }
  const placed: typeof out = [];
  for (const b of [...out].sort((p, q) => q.top - p.top)) {
    if (b.gone) continue;
    const near = placed.filter((p) => Math.hypot(p.x - b.x, p.z - b.z) < p.r + b.r);
    // (each pass takes it under one more neighbour, never back over one)
    for (let p = near.find((q) => Math.abs(q.top - b.top) < B.apart - 1e-6); p; p = near.find((q) => Math.abs(q.top - b.top) < B.apart - 1e-6)) {
      b.notes.push(`${b.top.toFixed(2)} lowered: its neighbour's top is ${p.top.toFixed(2)}`);
      b.top = r3(p.top - B.apart);
    }
    if (b.top - b.ground < B.least) b.gone = true;
    else placed.push(b);
  }
  return out.map(({ notes, gone, ...b }) => {
    if (gone) notes.push(`LEFT OUT: only ${(b.top - b.ground).toFixed(2)} m over its ground`);
    return { ...b, ...(gone ? { top: -Infinity } : {}), ...(notes.length ? { note: notes.join('; ') } : {}) };
  });
}

export function addDugout(level: Level, stretch?: StretchRecord): void {
  // (without its ground there is no bay: a knight and a stone inside the whole cliff)
  if (!DUGOUT.on || !VALLEY_DUGOUT_OF.has(level) || DUGOUT_OF.has(level)) return;
  const D = DUGOUT_PIECES;
  const hf = new Heightfield(level.terrain);
  const replaced = stretch ? (stretch.replaced ??= []) : [];
  /** ids free on the level and not named in the stretch's list, counted up from `from` */
  const free = (kind: 'solid' | 'decor' | 'enemy', have: readonly number[], from = 1) => {
    const used = new Set([...have, ...replaced.filter((q) => q.kind === kind).map((q) => Number(q.id))]);
    let id = from - 1;
    return () => {
      do id++; while (used.has(id));
      return id;
    };
  };
  const added: DugoutRecord['added'] = { solids: [], decor: [], enemies: [] };
  const solidId = free('solid', level.solids.map((s) => s.id));
  const decorId = free('decor', level.decor.map((d) => d.id));
  const addSolid = (s: Omit<Solid, 'id' | 'leg'>): number => {
    const id = solidId();
    level.solids.push({ leg: 4, id, ...s });
    replaced.push({ kind: 'solid', id, by: D.by, added: true });
    added.solids.push(id);
    return id;
  };

  // 1. THE BOULDERS
  const B = D.boulders;
  const boulders = boulderTops(hf).map((b): DugoutBoulder => {
    if (b.top === -Infinity) return { id: null, ...b };
    let low = b.ground;
    for (let i = 0; i <= 4; i++) for (let a = 0; a < 16; a++) low = Math.min(low, hf.height(b.x + (b.r * i * Math.cos((a * Math.PI) / 8)) / 4, b.z + (b.r * i * Math.sin((a * Math.PI) / 8)) / 4));
    const box = box3(r3(b.x - b.r), r3(low - B.sunk), r3(b.z - b.r), r3(b.x + b.r), b.top, r3(b.z + b.r));
    return { id: addSolid({ box, material: 'rock', tag: B.tag, shape: 'cylinder', climbable: true, slideTop: true }), ...b };
  });

  // 2. THE KNIGHT, alone in his group: in plain sight and deaf until somebody is in his bay (contract: a heavy's `ambush`)
  const K = D.knight;
  const feet = (x: number, z: number): Vec3 => ({ x, y: hf.height(x, z), z });
  const knight = { id: K.id, group: K.group };
  const taken = level.spawns.enemies.find((e) => e.id === knight.id || e.groupId === knight.group);
  if (taken) throw new Error(`the dugout's knight: number ${knight.id}, group ${knight.group}, is taken by enemy ${taken.id} of group ${taken.groupId}`);
  const spawn: EnemySpawn = { leg: 4, id: knight.id, kind: 'ninja', class: 'heavy', pos: feet(K.x, K.z), yaw: K.yaw, groupId: knight.group, ambush: { at: feet(K.ambush.x, K.ambush.z), radius: K.ambush.radius } };
  level.spawns.enemies.push(spawn);
  replaced.push({ kind: 'enemy', id: knight.id, by: D.by, added: true });
  added.enemies.push(knight.id);

  // 3. THE FIND's STONE (the floor is read at its front: behind that the wall begins)
  const S = D.stone;
  const floor = hf.height(S.x1, (S.z0 + S.z1) / 2);
  const top = r3(floor + S.over);
  const stone = addSolid({ box: box3(S.x0, r3(floor - S.under), S.z0, S.x1, top, S.z1), material: 'rock', tag: S.tag, slideTop: true });

  // 4. THE FIND on it
  (level.finds ??= []).push({ id: D.find.id, kind: 'shuriken', pos: { x: D.find.x, y: top, z: D.find.z } });

  // 5. THE CANDLES beside it
  const candles = D.candles.at.map(([x, z], i) => {
    const d: Decor = { leg: 4, id: decorId(), kind: 'routeMarker', pos: feet(x, z), yaw: 0, scale: 1, seed: i + 1, tag: D.candles.tag };
    level.decor.push(d);
    replaced.push({ kind: 'decor', id: d.id, by: D.by, added: true });
    added.decor.push(d.id);
    return d.id;
  });

  DUGOUT_OF.set(level, { boulders, stone, candles, knight, find: D.find.id, added, removed: [] });
}
