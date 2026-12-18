import type { CharacterRenderer, CharacterView, ProjectileView } from '../../core/contract';
import { clamp } from '../../core/math';
import { PALETTE } from '../../core/palette';
import { type Ctx, dot, ribbon, shape } from './brush';
import { drawNinja } from './ninja';
import { neckOffset, ninjaPose } from './pose';
import { Scarf } from './scarf';
import { bossPose, drawShogun } from './shogun';

function pose(v: CharacterView) {
  if (v.kind === 'shogun') {
    const boss = bossPose(v);
    return { boss, neck: [boss.neck[0] * v.facing, boss.neck[1]] as const };
  }
  const ninja = ninjaPose(v);
  return { ninja, neck: neckOffset(ninja, v.facing) };
}

export class InkCharacterRenderer implements CharacterRenderer {
  private scarves = new Map<number, Scarf>();
  private layer?: Ctx;

  update(views: readonly CharacterView[], dt: number) {
    const active = new Set<number>();
    for (const v of views) {
      active.add(v.id);
      let scarf = this.scarves.get(v.id);
      if (!scarf) this.scarves.set(v.id, (scarf = new Scarf()));
      scarf.advance(v, [...pose(v).neck], dt);
    }
    for (const id of this.scarves.keys()) if (!active.has(id)) this.scarves.delete(id);
  }

  private paint(c: Ctx, v: CharacterView) {
    const q = pose(v);
    let scarf = this.scarves.get(v.id);
    if (!scarf) {
      scarf = new Scarf();
      scarf.advance(v, [...q.neck], 0);
    }
    scarf.draw(c, v, [...q.neck]);
    c.save();
    c.scale(v.facing, 1);
    if (q.boss) drawShogun(c, v, q.boss);
    else {
      const { pivot, rotation, rollScaleY } = q.ninja;
      c.scale(1, rollScaleY);
      c.translate(0, pivot);
      c.rotate(rotation);
      c.translate(0, -pivot);
      drawNinja(c, v, q.ninja);
    }
    c.restore();
  }

  draw(c: Ctx, v: CharacterView, time: number) {
    c.save();
    c.translate(v.pos.x, v.pos.y);
    if (!v.hidden && !v.invulnerable && !v.hitFlash) this.paint(c, v);
    else {
      // Composite as a group, so the translucent state never exposes overlapping joints.
      const m = c.getTransform(),
        res = clamp(Math.ceil(Math.hypot(m.a, m.b)), 1, 4);
      const size = v.kind === 'shogun' ? 200 : 120;
      const layer = (this.layer ??= document.createElement('canvas').getContext('2d')!);
      const extent = size * res * 2;
      if (layer.canvas.width < extent || layer.canvas.height < extent)
        layer.canvas.width = layer.canvas.height = extent;
      layer.setTransform(res, 0, 0, res, res * size, res * size);
      layer.clearRect(-size, -size, size * 2, size * 2);
      this.paint(layer, v);
      if (v.hitFlash) {
        layer.save();
        layer.globalCompositeOperation = 'source-atop';
        layer.globalAlpha = v.hitFlash * 0.89;
        layer.fillStyle = PALETTE.eyeWhite;
        layer.fillRect(-size, -size, size * 2, size * 2);
        layer.restore();
      }
      c.globalAlpha *= v.hidden ? 0.46 : v.invulnerable ? 0.69 + 0.09 * Math.sin(time * 38) : 1;
      c.drawImage(layer.canvas, 0, 0, extent, extent, -size, -size, size * 2, size * 2);
    }
    c.restore();
  }

  drawProjectile(c: Ctx, p: ProjectileView, time: number) {
    c.save();
    c.translate(p.pos.x, p.pos.y);
    if (!p.stuck) {
      c.save();
      c.rotate(Math.atan2(p.vel.y, p.vel.x));
      ribbon(
        c,
        [
          [-21, 1],
          [-6, -1],
          [0, 0],
        ],
        [0, 1.4, 2.4],
        '#12101569',
      );
      shape(c, 'M-16 -2 L0 -4 V-3Z', '#14121493');
      c.restore();
    } else {
      c.globalAlpha *= 0.74;
      c.scale(0.85, 0.85);
    }
    c.rotate(p.rotation);
    if (p.kind === 'kunai') {
      shape(c, 'M-8 -1 H-3 L0 -3 L9 0 L0 3 L-3 1 H-8Z', '#121214');
      shape(c, 'M-1 2 L8 0 L0 .6Z', PALETTE.eyeWhite);
    } else {
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2);
        if (!p.stuck) shape(c, 'M0 -6 Q-5 -6 -6 0 L-3 -3Z', '#12101559');
        shape(c, 'M-2 1 L-2 -2 Q0 -3 1 -7 L2 1Z', '#100e10');
        shape(c, 'M1 -6 L1.6 -1 L.7 -2Z', PALETTE.eyeWhite);
      }
      dot(c, 0, 0, 1, p.owner === 'enemy' ? PALETTE.enemyRed : PALETTE.eyeWhite);
    }
    c.restore();
  }
}
