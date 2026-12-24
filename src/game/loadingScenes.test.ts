// The loading screen's scene: whose turn it is, where the leaves are, and that game.html and style.css keep to the rules
// it lives by (only approved scenes, only compositor-run motion, nothing in the way of the game's own downloads).
import { describe, expect, it } from 'vitest';
import html from '../../game.html?raw';
import { LEAVES, LEAVES_EXTRA, LOADING_SCENES, LOADING_SCENE_KEY, SCENE_BUDGET_BYTES, approvedScenes, buildLeafSpecs, pickNextScene, sceneAssetUrls, type LoadingScene } from './loadingScenes';

// (no Node types in this project: the few file calls it needs)
type FS = { existsSync(p: URL): boolean; readFileSync(p: URL, e: string): string; readdirSync(p: URL): string[]; statSync(p: URL): { size: number } };
const { existsSync, readFileSync, readdirSync, statSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;
const at = (path: string): URL => new URL(path, import.meta.url);
// (read from disk: vitest hands out CSS imports as empty text, `?raw` included, unless its `css` option is on)
const css = readFileSync(at('../style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const scene = (id: string, approved = true, painted = true): LoadingScene => ({ ...LOADING_SCENES[0], id, approved, painted });
const THREE = [scene('a'), scene('hidden', false), scene('b'), scene('c')];
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const memory = (first?: string): Store & { kept: Map<string, string> } => {
  const kept = new Map<string, string>(first === undefined ? [] : [[LOADING_SCENE_KEY, first]]);
  return { kept, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
};
const refuse = (): never => { throw new Error('blocked'); };

describe('whose turn it is', () => {
  it('the den maple and graveyard tree are approved, and they take turns from visit to visit', () => {
    expect(approvedScenes().map((s) => s.id)).toEqual(['den-maple', 'graveyard-tree']);
    const store = memory();
    expect(Array.from({ length: 4 }, () => pickNextScene(store).id)).toEqual(['den-maple', 'graveyard-tree', 'den-maple', 'graveyard-tree']);
    expect(store.kept.get(LOADING_SCENE_KEY)).toBe('graveyard-tree');
  });

  it('takes the approved scenes in turn, and starts again after the last', () => {
    const store = memory();
    expect(Array.from({ length: 7 }, () => pickNextScene(store, THREE).id)).toEqual(['a', 'b', 'c', 'a', 'b', 'c', 'a']);
  });

  it('never shows an unapproved scene, whatever is remembered', () => {
    for (const last of ['hidden', 'autumn-watch', 'no such scene', '', '{"broken']) {
      expect(pickNextScene(memory(last), THREE).id, last).toBe('a');
      expect(pickNextScene(memory(last)).id, last).toBe('den-maple');
    }
    expect(() => pickNextScene(null, [scene('hidden', false)])).toThrow('no approved');
  });

  it('does without storage, and with storage that throws', () => {
    expect(pickNextScene(null, THREE).id).toBe('a');
    expect(pickNextScene(undefined, THREE).id).toBe('a');
    expect(pickNextScene({ getItem: refuse, setItem: refuse }, THREE).id).toBe('a');
    expect(pickNextScene({ getItem: () => 'a', setItem: refuse }, THREE).id).toBe('b');
  });

  it('names the image files, the foreground only where there is one', () => {
    const dir = './loading/den-maple/';
    expect(sceneAssetUrls(LOADING_SCENES[0])).toEqual({ bg: `${dir}bg.webp`, crown: `${dir}crown.webp`, fg: null, leaves: [1, 2, 3].map((n) => `${dir}leaf-${n}.webp`) });
    expect(sceneAssetUrls({ ...LOADING_SCENES[0], fg: true }).fg).toBe(`${dir}fg.webp`);
  });
});

describe('the leaves', () => {
  it('are the same on every start', () => expect(buildLeafSpecs(LEAVES, 3)).toEqual(buildLeafSpecs(LEAVES, 3)));

  it('are already falling on the first frame, and stay within their ranges', () => {
    const leaves = buildLeafSpecs(60, 3);
    const within = (v: number, lo: number, hi: number): void => {
      expect(v).toBeGreaterThanOrEqual(lo);
      expect(v).toBeLessThanOrEqual(hi);
    };
    for (const l of leaves) {
      expect(l.delay).toBeLessThan(0);
      expect(-l.delay).toBeLessThan(l.fall);
      within(l.x, -8, 108);
      within(l.fall, 7, 15);
      within(l.flutter, 2.6, 5.2);
      within(l.scale, 0.65, 1.25);
      within(l.opacity, 0.65, 0.95);
      expect([1, 2, 3]).toContain(l.variant);
      expect([0, 1]).toContain(l.gustLayer);
    }
    expect(new Set(leaves.map((l) => l.variant)).size).toBe(3);
    expect(new Set(leaves.map((l) => l.gustLayer)).size).toBe(2);
  });

  it('span the screen, also the fewer ones of a small screen: some in every quarter of its width and of the fall', () => {
    for (const count of [LEAVES, LEAVES - LEAVES_EXTRA]) {
      const leaves = buildLeafSpecs(count, 3);
      for (let q = 0; q < 4; q++) {
        expect(leaves.some((l) => l.x >= q * 25 && l.x < (q + 1) * 25), `${count} leaves, quarter ${q} across`).toBe(true);
        expect(leaves.some((l) => Math.floor((-l.delay / l.fall) * 4) === q), `${count} leaves, quarter ${q} down`).toBe(true);
      }
    }
  });
});

/** As much of an element as game.html's scene script touches. */
class El {
  className = '';
  src = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  parentNode: El | null = null;
  children: El[] = [];
  props = new Map<string, string>();
  style = { cssText: '', backgroundImage: '', setProperty: (k: string, v: string): void => void this.props.set(k, v) };
  constructor(readonly tag: string) {}
  insertBefore(el: El, before: El | null): El {
    const i = before ? this.children.indexOf(before) : this.children.length;
    if (i < 0) throw new Error('not a child');
    this.children.splice(i, 0, el);
    el.parentNode = this;
    return el;
  }
  appendChild(el: El): El { return this.insertBefore(el, null); }
  removeChild(el: El): El {
    this.children.splice(this.children.indexOf(el), 1);
    el.parentNode = null;
    return el;
  }
}

const script = /<script id="boot-scene-script">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
const SCENE_LIST = /var SCENES = (\[[\s\S]*?\]);\n/;
/** What the page needs of a scene. */
const forPage = ({ id, painted, focus, crownPivot, fg, leafCount, leafColors }: LoadingScene): object => ({ id, painted, focus, crownPivot, fg, leafCount, leafColors });

/** Runs the page's script, with its own scenes or with others. */
function dress(storage: Store, scenes?: readonly LoadingScene[]) {
  const code = scenes ? script.replace(SCENE_LIST, () => `var SCENES = ${JSON.stringify(scenes.map(forPage))};\n`) : script;
  const ids: Record<string, El> = Object.fromEntries(['boot-frame', 'boot-crown', 'boot-gust-0', 'boot-gust-1'].map((id) => [id, new El('div')]));
  const [frame, crown, ...gusts] = Object.values(ids);
  frame.appendChild(crown);
  const made: El[] = [];
  const document = {
    getElementById: (id: string): El | null => ids[id] ?? null,
    createElement: (tag: string): El => { const el = new El(tag); made.push(el); return el; },
  };
  new Function('document', 'localStorage', code)(document, storage);
  const images = made.filter((e) => e.tag === 'img');
  const image = (file: string): El => images.find((e) => e.src.endsWith(`/${file}`))!;
  return { frame, crown, gusts, images, image };
}

describe('game.html', () => {
  it("lists the approved scenes, with this file's values", () => {
    const listed = JSON.parse(SCENE_LIST.exec(script)?.[1] ?? 'null') as { id: string }[];
    expect(listed.map((s) => s.id)).toEqual(approvedScenes(LOADING_SCENES).map((s) => s.id));
    expect(listed).toEqual(approvedScenes().map(forPage));
  });

  it('takes the scenes in the same turns', () => {
    const approved = approvedScenes(THREE), page = memory(), here = memory();
    for (let i = 0; i < 5; i++) {
      dress(page, approved);
      expect(page.kept.get(LOADING_SCENE_KEY)).toBe(pickNextScene(here, THREE).id);
    }
    expect(dress({ getItem: refuse, setItem: refuse }, approved).images[0].src).toBe(sceneAssetUrls(approved[0]).bg);
  });

  it("asks for the one scene's images, each once, only when painted is true", () => {
    const { bg, crown, leaves } = sceneAssetUrls(LOADING_SCENES[0]);
    expect(dress(memory()).images.map((e) => e.src).sort()).toEqual([bg, crown, ...leaves].sort());
    const winter = sceneAssetUrls(LOADING_SCENES[1]);
    expect(dress(memory('den-maple')).images.map((e) => e.src).sort()).toEqual([winter.bg, winter.crown, ...winter.leaves].sort());
    expect(dress(memory(), [{ ...LOADING_SCENES[0], painted: false }]).images).toEqual([]);
    const other = { ...scene('b'), fg: true };
    const urls = sceneAssetUrls(other);
    expect(dress(memory('a'), [scene('a'), other]).images.map((e) => e.src).sort()).toEqual([urls.bg, urls.crown, urls.fg!, ...urls.leaves].sort());
  });

  it('puts the leaves where buildLeafSpecs does', () => {
    const { gusts } = dress(memory());
    const specs = buildLeafSpecs(LEAVES, LOADING_SCENES[0].leafCount);
    expect(gusts[0].children.length + gusts[1].children.length).toBe(LEAVES);
    specs.forEach((s, i) => {
      const leaf = gusts[s.gustLayer].children[Math.floor(i / 2)];
      expect(leaf.style.cssText).toBe(
        `left:${s.x}vw;--rn-leaf-drift:${s.drift}vw;--rn-leaf-scale:${s.scale};--rn-leaf-opacity:${s.opacity};animation-duration:${s.fall}s;animation-delay:${s.delay}s`,
      );
      expect(leaf.children[0].style.cssText).toBe(`animation-duration:${s.flutter}s;animation-delay:${s.delay}s`);
      expect(leaf.className.includes('rn-leaf-extra')).toBe(i >= LEAVES - LEAVES_EXTRA);
    });
  });

  it('keeps the drawn picture until the background and the crown are both in, and drops a missing image', () => {
    const { frame, crown, image } = dress(memory());
    expect(frame.children.map((e) => e.className)).toEqual(['rn-boot-layer rn-boot-bg', '']); // under the crown
    expect(frame.props.get('--focus-x')).toBe('50%');
    expect(frame.props.get('--crown-ox')).toBe('54%');
    expect(frame.props.get('--crown-oy')).toBe('54%');
    image('bg.webp').onload!();
    expect(frame.className).not.toContain('rn-boot-painted');
    image('crown.webp').onload!();
    expect(frame.className).toContain('rn-boot-painted');

    const missing = dress(memory());
    missing.image('bg.webp').onload!();
    missing.image('crown.webp').onerror!();
    expect(missing.crown.children).toEqual([]);
    expect(missing.frame.className).not.toContain('rn-boot-painted');
    expect(crown.children.length).toBe(1);
  });

  it('exchanges the drawn leaves for a sprite once that has loaded', () => {
    const { gusts, image } = dress(memory());
    image('leaf-2.webp').onload!();
    buildLeafSpecs(LEAVES, 3).forEach((s, i) => {
      const art = gusts[s.gustLayer].children[Math.floor(i / 2)].children[0].style.backgroundImage;
      if (s.variant === 2) expect(art).toBe('url("./loading/den-maple/leaf-2.webp")');
      else expect(art).toContain('data:image/svg+xml');
    });
  });

  it('still has what main.ts and the watchdog use, and dresses the scene before the module', () => {
    for (const id of ['boot-veil', 'boot-bar', 'boot-fill', 'boot-stage']) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('window.__rnBootFail = fail');
    expect(html.indexOf('id="boot-scene-script"')).toBeGreaterThan(0);
    expect(html.indexOf('id="boot-scene-script"')).toBeLessThan(html.indexOf('src="./src/game/main.ts"'));
  });

  it("preloads the game's models and none of the scene's images", () => {
    const preloads = [...html.matchAll(/<link\b[^>]*rel="preload"[^>]*>/g)].map((m) => /href="([^"]*)"/.exec(m[0])?.[1]);
    expect(preloads).toEqual(['./models/ual-body.glb', './models/ual-moves.glb', './nature/forest.glb']);
  });
});

/** The text between the braces that open at or after `from`. */
function block(text: string, from: number): string {
  const open = text.indexOf('{', from);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  throw new Error('unclosed block');
}

describe('style.css', () => {
  it('moves the scene by transform and opacity only (the main thread is blocked while it plays)', () => {
    const found = [...css.matchAll(/@keyframes ((?:rn-boot-|rn-crown-|rn-leaf-|rn-gust)[\w-]*)/g)];
    expect(found.map((m) => m[1]).sort()).toEqual(['rn-boot-fg-sway', 'rn-boot-gust', 'rn-crown-sway', 'rn-leaf-fall', 'rn-leaf-flutter']);
    for (const m of found) {
      const props = [...block(css, m.index).matchAll(/\{([^}]*)\}/g)].flatMap((frame) => frame[1].split(';').map((d) => d.split(':')[0].trim()).filter(Boolean));
      expect(props.length).toBeGreaterThan(0);
      for (const p of props) expect(['transform', 'opacity'], `${m[1]} animates ${p}`).toContain(p);
    }
  });

  it('stands still for a player who asked for less motion', () => {
    const calm = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)].map((m) => block(css, m.index)).find((b) => b.includes('.rn-boot-crown')) ?? '';
    const still = /([^{}]*)\{\s*animation: none !important;\s*\}/.exec(calm)?.[1].split(',').map((s) => s.trim());
    expect(still?.sort()).toEqual(['.rn-boot-crown', '.rn-boot-fg', '.rn-boot-gust', '.rn-leaf', '.rn-leaf-art']);
    expect(calm).toMatch(/\.rn-boot-leaves \{ display: none; \}/);
  });
});

it("an approved scene's painted flag matches its files on disk, and its images stay within the budget", () => {
  for (const { id, painted } of approvedScenes()) {
    const dir = `../../public/loading/${id}/`;
    const hasBg = existsSync(at(`${dir}bg.webp`));
    expect(painted, `public/loading/${id}/bg.webp`).toBe(hasBg);
    if (!hasBg) continue;
    const bytes = readdirSync(at(dir)).reduce((sum, f) => sum + statSync(at(dir + f)).size, 0);
    expect(bytes, `public/loading/${id}`).toBeLessThanOrEqual(SCENE_BUDGET_BYTES);
  }
});
