import type { Camera } from '../../core/camera';
import type { Decor, Level, WorldRenderer, Zone } from '../../core/contract';
import { clamp, inflate, overlaps, Rng, type AABB } from '../../core/math';
import { brush, paperGrain, sheet, type Ctx } from '../ink';
import { decoration } from './architecture';
import { solid, stoneGrain, zone } from './terrain';
import { paintValley } from './valley';

const CACHE_PIXELS = 24 * 1024 ** 2;

interface Tile {
  rect: AABB;
  depth: number;
  opacity?: number;
  scale: number;
  paint: (c: Ctx) => void;
}

// Half-width, height above anchor, space below anchor. Sprites are independent chunks, so even
// a long valley or a large depth range doesn't allocate level-sized transparent textures.
const extent: Record<Decor['kind'], [number, number, number]> = {
  pine: [216, 245, 15], blossom: [216, 245, 15], bamboo: [136, 258, 6], grass: [32, 32, 4],
  rock: [52, 39, 12], reeds: [48, 66, 5], house: [106, 105, 6], pagoda: [92, 252, 6],
  fort: [180, 252, 6], lantern: [35, 102, 4], torii: [93, 145, 6], banner: [32, 106, 4],
  gate: [115, 165, 6], bridge: [120, 48, 5], mist: [232, 74, 35], boat: [72, 43, 9],
  mountain: [268, 264, 75], cliff: [268, 264, 75],
};

function sprite(d: Decor, ink: string): Tile {
  const [radius, above, below] = extent[d.kind], s = d.scale;
  return {
    rect: { x: d.pos.x - radius * s, y: d.pos.y - above * s, w: 2 * radius * s, h: (above + below) * s },
    depth: d.depth, scale: Math.min(1.5, 1.65 / s),
    opacity: (d.depth < 0 ? 0.7 : 1 / (1 + 2.4 * d.depth)) * (d.kind === 'lantern' ? 1 : 0.85),
    paint(c) {
      c.translate(d.pos.x, d.pos.y);
      c.scale(d.flip ? -s : s, s);
      decoration(c, d, ink);
    },
  };
}

/** Bake only occupied pieces of a level. Chunks share integer world edges, including at negative x. */
function chunks(tiles: Tile[], rect: AABB, paint: Tile['paint']) {
  const bounds = inflate(rect, 30);
  for (let i = 0; i < bounds.w; i += 1024) for (let j = 0; j < bounds.h; j += 1024) {
    tiles.push({ depth: 0, scale: 1, paint, rect: {
      x: bounds.x + i, y: bounds.y + j, w: Math.min(bounds.w - i, 1024), h: Math.min(bounds.h - j, 1024),
    } });
  }
}

function ripples(c: Ctx, z: Zone, time: number) {
  const { x, y, w, h } = z.rect;
  const r = new Rng(z.id * 503);
  c.save(); c.beginPath(); c.rect(x - 12, y - 3, w + 24, h + 5); c.clip();
  for (let i = 0; i < Math.min(170, w * 0.14); i++) {
    const u = x - 64 + ((r.next() * (w + 64) + time * r.range(15, 49)) % (w + 64));
    const t = time * r.range(1, 3) + i, v = y + Math.pow(r.next(), 3) * Math.min(h, 119) + Math.sin(t) * 1.6;
    brush(c, r, i % 4 ? '#fffdf5' : '#34506e', u, v, u + r.range(16, 63), v + 0.5, r.range(1, 3), 0, 1, 0.48 + 0.39 * Math.cos(t));
  }
  c.restore();
}

export class InkWorldRenderer implements WorldRenderer {
  private valley!: ReturnType<typeof paintValley>;
  private paper!: HTMLCanvasElement;
  private post?: HTMLCanvasElement;
  private world: Tile[] = [];
  private front: Tile[] = [];
  private water: Zone[] = [];
  private cache = new Map<Tile, HTMLCanvasElement>();
  private pixels = 0;

  init(level: Level) {
    const { backdrop: b } = level;
    this.valley = paintValley(b, level.bounds.x + level.bounds.w * 0.32,
      (level.waterLine ?? level.spawns.player.y) - 280, Math.max(2800, level.bounds.w * 0.49));
    this.paper = paperGrain(b.seed);
    this.post = undefined;
    this.world = []; this.front = [];
    this.cache.clear(); this.pixels = 0;
    const grain = stoneGrain(b.seed + 1);
    const decor = [...level.decor].sort((a, b) => b.depth - a.depth);
    for (const d of decor) if (d.depth > 0) this.world.push(sprite(d, b.ink));
    const zones = (kinds: Zone['kind'][]) => {
      for (const z of level.zones) if (kinds.includes(z.kind)) chunks(this.world, z.rect, c => zone(c, z, b.ink, grain));
    };
    zones(['fortInterior']);
    for (const d of decor) {
      if (d.depth <= 0) (d.depth < 0 ? this.front : this.world).push(sprite(d, b.ink));
    }
    zones(['shadow', 'climb', 'grass']);
    for (const s of level.solids) {
      const grounded = s.rect.y + s.rect.h >= level.bounds.y + level.bounds.h - 1;
      chunks(this.world, s.rect, c => solid(c, s, b.ink, grain, grounded));
    }
    this.water = level.zones.filter(z => z.kind === 'water' || z.kind === 'deepWater');
    zones(['water', 'deepWater']);
    const tiles = [...this.world, ...this.front];
    const area = tiles.reduce((sum, t) => sum + Math.ceil(t.rect.w * t.scale) * Math.ceil(t.rect.h * t.scale), 0);
    const p = level.spawns.player, start = { x: p.x - 970, y: p.y - 650, w: 1940, h: 1200 };
    // Small levels (including the POC) fit entirely. Larger levels stream from the spawn outward.
    for (const t of tiles) if (area <= CACHE_PIXELS || overlaps(start, t.rect)) this.bake(t);
  }

  private bake(tile: Tile) {
    const saved = this.cache.get(tile);
    if (saved) {
      this.cache.delete(tile); this.cache.set(tile, saved);
      return saved;
    }
    const { x, y, w, h } = tile.rect;
    const c = sheet(w * tile.scale, h * tile.scale);
    c.scale(c.canvas.width / w, c.canvas.height / h);
    c.translate(-x, -y); tile.paint(c);
    this.pixels += c.canvas.width * c.canvas.height;
    this.cache.set(tile, c.canvas);
    // Bound retained surfaces to 96 MiB at four bytes/pixel. Evict the least recently visible.
    while (this.pixels > CACHE_PIXELS && this.cache.size > 1) {
      const [key, image] = this.cache.entries().next().value!;
      this.pixels -= image.width * image.height;
      this.cache.delete(key);
    }
    return c.canvas;
  }

  private drawTiles(c: Ctx, cam: Camera, tiles: Tile[]) {
    const view = cam.view(), m = c.getTransform();
    c.save();
    c.resetTransform();
    for (const t of tiles) {
      const { x, y, w, h } = t.rect;
      const shift = 1 - 1 / (1 + clamp(t.depth, -0.48, 8));
      const u = x + (cam.pos.x - x - w / 2) * shift;
      // Keep feet rooted to the bank during jumps. Negative-depth framing can move vertically.
      const v = t.depth < 0 ? y + (cam.pos.y - y - h / 2) * shift : y;
      if (u + w < view.x || v + h < view.y || u > view.x + view.w || v > view.y + view.h) continue;
      const left = Math.round(m.a * u + m.e), top = Math.round(m.d * v + m.f);
      const right = Math.round(m.a * (u + w) + m.e), bottom = Math.round(m.d * (v + h) + m.f);
      c.globalAlpha = t.opacity ?? 1;
      c.drawImage(this.bake(t), left, top, right - left, bottom - top);
    }
    c.restore();
  }

  drawBackground(c: Ctx, cam: Camera, _time: number) { this.valley(c, cam); }

  drawWorld(c: Ctx, cam: Camera, time: number) {
    this.drawTiles(c, cam, this.world);
    const view = cam.view();
    for (const z of this.water) if (overlaps(z.rect, view)) ripples(c, z, time);
  }

  drawForeground(c: Ctx, cam: Camera, _time: number) {
    this.drawTiles(c, cam, this.front);
  }

  drawPost(c: Ctx, cam: Camera, _time: number) {
    const { width: w, height: h } = cam;
    if (!this.post || this.post.width !== w || this.post.height !== h) {
      const post = sheet(w, h);
      post.fillStyle = post.createPattern(this.paper, 'repeat')!; post.fillRect(0, 0, w, h);
      post.translate(w / 2, h / 2); post.scale(w, h);
      const vignette = post.createRadialGradient(0, 0, 0.33, 0, 0, 0.74);
      vignette.addColorStop(0, '#37271900'); vignette.addColorStop(1, '#37271920');
      post.fillStyle = vignette; post.fillRect(-0.5, -0.5, 1, 1);
      this.post = post.canvas;
    }
    c.drawImage(this.post, 0, 0);
  }
}
