// POC page: Enemy Ninjas, AI & Stealth — placeholder until its worker lands the real proof of concept.
import { createCanvas, pocOverlay, screenSpace } from '../../core/canvas';

const c = createCanvas();
pocOverlay('Enemy Ninjas, AI & Stealth', ['This proof of concept is still being built.']);
const draw = () => {
  screenSpace(c.ctx, c.dpr);
  c.ctx.fillStyle = '#f2eee4';
  c.ctx.fillRect(0, 0, c.width, c.height);
  c.ctx.fillStyle = '#151515';
  c.ctx.font = '28px serif';
  c.ctx.textAlign = 'center';
  c.ctx.fillText('Coming soon', c.width / 2, c.height / 2);
};
c.onResize(draw);
