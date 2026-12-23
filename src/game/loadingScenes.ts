// The loading screen's scenes (user: a calm ink-wash picture under one of the wellsprings' great trees while the game
// loads). Owned by the captain. Pure: no DOM, no three.
//
// The page itself cannot import this file: the scene must stand before main.ts has even been downloaded, so game.html
// carries a small ES5 copy of the approved scenes, the turn-taking and the leaf arithmetic in an inline script. This
// file is the readable original; loadingScenes.test.ts runs the page's script and holds the two together. Change both.
//
// To add a scene: put its layers in public/loading/<id>/, set `approved: true` once the user has approved it, and add
// it to SCENES in game.html.

export interface LoadingScene {
  /** Folder name under public/loading/. */
  id: string;
  /** What the picture shows (for people; never on screen). */
  label: string;
  /** The user has approved it. An unapproved scene is never shown. */
  approved: boolean;
  /** Its WebP layers exist under public/loading/<id>/ (false = use the drawn ink stand-in with zero HTTP 404s). */
  painted: boolean;
  /** The image point [x %, y %] that stays at the same point of the screen, however the 16:9 picture is cropped. */
  focus: readonly [number, number];
  /** The image point [x %, y %] the crown sways about: where the trunk enters it. */
  crownPivot: readonly [number, number];
  /** It has a foreground layer (fg.webp). */
  fg: boolean;
  /** How many leaf sprites it has (leaf-1.webp …). */
  leafCount: number;
  /** Colours of the drawn leaves that stand in until the sprites load. */
  leafColors: readonly string[];
}

const MAPLE = ['#8f1d18', '#a82a20', '#c2432f', '#6b1613'] as const;

export const LOADING_SCENES: readonly LoadingScene[] = [
  { id: 'den-maple', label: 'The great red maple over the wellspring', approved: true, painted: false, focus: [50, 50], crownPivot: [50, 42], fg: false, leafCount: 3, leafColors: MAPLE },
  { id: 'graveyard-tree', label: 'The snowy tree of the graveyard', approved: false, painted: false, focus: [50, 50], crownPivot: [50, 42], fg: false, leafCount: 3, leafColors: ['#f7f4ec', '#d9d8d2', '#8b8a84'] },
  { id: 'autumn-watch', label: 'The Watch in the autumn wood', approved: false, painted: false, focus: [50, 50], crownPivot: [50, 42], fg: false, leafCount: 3, leafColors: ['#a8521f', '#c47a2c', '#8f1d18'] },
];

/** localStorage key: the id of the scene shown last. */
export const LOADING_SCENE_KEY = 'rn:loading-scene';
/** The most one scene's images may weigh together (bytes). */
export const SCENE_BUDGET_BYTES = 300 * 1024;
/** Leaves on a wide screen; a small one hides the last LEAVES_EXTRA of them (style.css .rn-leaf-extra). */
export const LEAVES = 20;
export const LEAVES_EXTRA = 8;

export const approvedScenes = (scenes: readonly LoadingScene[] = LOADING_SCENES): readonly LoadingScene[] => scenes.filter((s) => s.approved);

/**
 * This start's scene: the approved one after the scene shown last, which is then remembered. The first approved scene
 * where nothing usable is remembered (no storage, storage that throws, an unknown or no longer approved id).
 */
export function pickNextScene(storage?: Pick<Storage, 'getItem' | 'setItem'> | null, scenes: readonly LoadingScene[] = LOADING_SCENES): LoadingScene {
  const approved = approvedScenes(scenes);
  if (!approved.length) throw new Error('no approved loading scene');
  let last: string | null = null;
  try {
    last = storage?.getItem(LOADING_SCENE_KEY) ?? null;
  } catch {
    // blocked storage: start from the first
  }
  const scene = approved[(approved.findIndex((s) => s.id === last) + 1) % approved.length]; // (not found: −1 + 1 = the first)
  try {
    storage?.setItem(LOADING_SCENE_KEY, scene.id);
  } catch {
    // blocked or full storage: the next start shows the same scene
  }
  return scene;
}

export interface SceneAssets { bg: string; crown: string; fg: string | null; leaves: string[] }

/** The scene's image URLs, relative to the page. */
export function sceneAssetUrls(scene: LoadingScene): SceneAssets {
  const dir = `./loading/${scene.id}/`;
  return {
    bg: `${dir}bg.webp`,
    crown: `${dir}crown.webp`,
    fg: scene.fg ? `${dir}fg.webp` : null,
    leaves: Array.from({ length: scene.leafCount }, (_, i) => `${dir}leaf-${i + 1}.webp`),
  };
}

export interface LeafSpec {
  /** Where it enters over the top edge (vw, −8..108). */
  x: number;
  /** How far the wind carries it to the right while it falls (vw). */
  drift: number;
  /** One fall, top to bottom (s). */
  fall: number;
  /** Always negative (s): on the first frame the leaf is already part of the way down. */
  delay: number;
  /** One tumble (s). */
  flutter: number;
  scale: number;
  opacity: number;
  /** Which leaf sprite, 1..variants. */
  variant: number;
  /** Which of the two gust layers carries it: 0 behind, 1 in front (a gust takes it further). */
  gustLayer: 0 | 1;
}

/** The i-th number in 0..1 of an evenly spreading sequence: every run is the same, and any first few are well spread. */
const spread = (i: number, from: number, step: number): number => {
  const v = from + i * step;
  return v - Math.floor(v);
};
const r2 = (v: number): number => Math.round(v * 100) / 100;

export function buildLeafSpecs(count: number, variants: number): LeafSpec[] {
  return Array.from({ length: count }, (_, i): LeafSpec => {
    const fall = r2(7 + 8 * spread(i, 0.13, 0.754878));
    return {
      x: r2(-8 + 116 * spread(i, 0.5, 0.618034)),
      drift: r2(8 + 14 * spread(i, 0.21, 0.302776)),
      fall,
      delay: -r2(fall * (0.02 + 0.96 * spread(i, 0.07, 0.56984))),
      flutter: r2(2.6 + 2.6 * spread(i, 0.31, 0.414214)),
      scale: r2(0.65 + 0.6 * spread(i, 0.42, 0.732051)),
      opacity: r2(0.65 + 0.3 * spread(i, 0.77, 0.236068)),
      variant: 1 + (i % variants),
      gustLayer: i % 2 ? 1 : 0,
    };
  });
}
