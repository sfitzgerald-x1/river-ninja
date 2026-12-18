// Greybox debug rendering so mechanics POCs work before the ink renderers land. Owned by the captain.
// World-space functions expect the camera transform to be applied.
import type { CharacterView, Level, ProjectileView } from './contract';
import type { AABB } from './math';

export function drawGreyboxLevel(ctx: CanvasRenderingContext2D, level: Level, view: AABB): void {
  for (const z of level.zones) {
    if (!intersects(z.rect, view)) continue;
    ctx.fillStyle =
      z.kind === 'water' ? 'rgba(80,130,190,0.45)' : z.kind === 'grass' ? 'rgba(90,140,80,0.35)' : z.kind === 'shadow' ? 'rgba(0,0,0,0.08)' : z.kind === 'killPlane' ? 'rgba(200,0,0,0.15)' : 'rgba(120,120,120,0.08)';
    ctx.fillRect(z.rect.x, z.rect.y, z.rect.w, z.rect.h);
  }
  for (const s of level.solids) {
    if (!intersects(s.rect, view)) continue;
    ctx.fillStyle = s.oneWay ? '#8a7454' : s.climbable ? '#5c5f66' : '#3a3a3a';
    ctx.fillRect(s.rect.x, s.rect.y, s.rect.w, s.oneWay ? Math.max(6, s.rect.h) : s.rect.h);
    if (s.climbable) {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      for (let y = s.rect.y + 12; y < s.rect.y + s.rect.h; y += 24) {
        ctx.beginPath();
        ctx.moveTo(s.rect.x, y);
        ctx.lineTo(s.rect.x + s.rect.w, y);
        ctx.stroke();
      }
    }
  }
}

const COLORS: Record<CharacterView['kind'], string> = { player: '#111', ninja: '#c21d1d', shogun: '#d4a017' };

export function drawGreyboxCharacter(ctx: CanvasRenderingContext2D, v: CharacterView): void {
  const w = v.kind === 'shogun' ? 64 : 22;
  const h = v.height;
  ctx.save();
  ctx.globalAlpha = v.invulnerable ? 0.5 : v.hidden ? 0.6 : 1;
  ctx.fillStyle = v.hitFlash > 0 ? '#fff' : COLORS[v.kind];
  ctx.fillRect(v.pos.x - w / 2, v.pos.y - h, w, h);
  // facing nub
  ctx.fillStyle = '#fff';
  ctx.fillRect(v.pos.x + v.facing * (w / 2 - 6) - 3, v.pos.y - h + 8, 6, 4);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.font = '10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${v.anim}${v.awareness !== 'unaware' && v.kind !== 'player' ? ' ' + v.awareness : ''}`, v.pos.x, v.pos.y - h - 6);
  if (v.kind !== 'player') {
    ctx.fillStyle = '#400';
    ctx.fillRect(v.pos.x - 20, v.pos.y - h - 22, 40, 4);
    ctx.fillStyle = '#e33';
    ctx.fillRect(v.pos.x - 20, v.pos.y - h - 22, (40 * v.hp) / v.maxHp, 4);
  }
  ctx.restore();
}

export function drawGreyboxProjectile(ctx: CanvasRenderingContext2D, p: ProjectileView): void {
  ctx.save();
  ctx.translate(p.pos.x, p.pos.y);
  ctx.rotate(p.rotation);
  ctx.fillStyle = p.owner === 'player' ? '#222' : '#a00';
  ctx.fillRect(-6, -1.5, 12, 3);
  ctx.fillRect(-1.5, -6, 3, 12);
  ctx.restore();
}

function intersects(a: AABB, b: AABB): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
