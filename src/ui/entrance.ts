import type { HudView } from '../core/contract';
import { clamp } from '../core/math';
import { streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
type Entrance = NonNullable<HudView['bossEntrance']>;
const ink = '#181517', paper = '#fff5de';
// Pen paths, pairs of x/y tenths from cap to baseline. A space lifts the brush.
const letters: Record<string, string> = {
  A:'093069 1555', B:'0009 003051533504 044465683909', C:'612001081959', D:'0009 002061683909',
  E:'60000969 0454', F:'600009 0454', G:'6120010819596444', H:'0009 6069 0464', I:'0009',
  J:'6068391806', K:'0009 6005 2469', L:'000969', M:'0900366069', N:'09006960', O:'105061685919080110',
  P:'0009 004061634505', Q:'2050616819090110 3669', R:'0009 004061634404 2469', S:'602001032465683909',
  T:'0060 3039', U:'000819596860', V:'003960', W:'0019345960', X:'0069 6009', Y:'003460 3439', Z:'00600969',
};
const advance = (s: string) => s === 'I' ? 3.6 : s === ' ' ? 4.8 : 9.3;
const unit = (v: number) => clamp(v, 0, 1);

// Split bristles follow each pull. Downstrokes carry more ink than cross strokes.
function write(c: Ctx, text: string, progress: number) {
  c.save(); c.transform(1,0,-.14,1,1,0);
  for (let i = 0; i < text.length; i++) {
    const s = text[i], t = unit(progress * (text.length + 1) - i);
    if (!t) break;
    const pulls = letters[s]?.split(' ') ?? [];
    c.save(); c.translate(0, .3*Math.sin(i*17)); c.rotate(.038*Math.sin(i*3.5));
    for (const [k, line] of pulls.entries()) {
      const count = line.length / 2 - 1, drawn = unit(t * pulls.length - k) * count;
      for (let j = 0; j < drawn; j++) {
        const p = 2*j, x = +line[p], y = +line[p+1], dx = +line[p+2]-x, dy = +line[p+3]-y;
        const len = Math.hypot(dx,dy), w = .47 + .55*Math.abs(dy)/len;
        c.save(); c.translate(x,y); c.rotate(Math.atan2(dy,dx));
        const end = unit(drawn-j)*len, tail = j === count-1 ? .85 : .36;
        c.fillStyle = ink; c.beginPath(); c.moveTo(-.6,-w); c.lineTo(end*.55,-w*.88);
        c.lineTo(end+tail,-w*.61); c.lineTo(end,w*.52); c.lineTo(end*.28,w); c.lineTo(-.3,w*.73); c.fill();
        c.beginPath(); c.moveTo(-.8,-w*1.23); c.lineTo(end*.5,-w*.6); c.lineTo(end+tail*1.8,-w*.88);
        c.lineTo(end*.25,-w*1.08); c.fill(); c.restore();
      }
    }
    c.restore(); c.translate(advance(s),0);
  }
  c.restore();
}

function seal(c: Ctx, x: number, y: number, size: number) {
  c.save(); c.translate(x,y); c.rotate(.09); c.scale(size/20,size/20);
  c.fillStyle='#ae201b'; c.fillRect(-10,-10,20,20);
  c.strokeStyle=paper; c.lineWidth=.92; c.strokeRect(-8,-8,16,16);
  c.lineWidth=1.65; c.beginPath();
  for (const side of [-1,1]) {
    c.moveTo(6*side,-5); c.lineTo(2*side,-5); c.lineTo(2*side,5); c.lineTo(6*side,5);
    c.moveTo(6*side,-2); c.lineTo(5*side,2);
  }
  c.stroke(); c.restore();
}

export function entrance(c: Ctx, width: number, height: number, view: Entrance, touch: boolean) {
  const t = view.progress;
  if (!(t > 0 && t < .96)) return;
  const name = view.name.toUpperCase(), script = /^[A-Z ]+$/.test(name);
  const span = Array.from(name).reduce((n,s) => n + advance(s),0);
  const size = .78 * Math.min(height*.098, width*.074, width*(width < height ? .81 : .61)*9/(span+10));
  const x = width*.056, y = height*.80, length = span*size/9;
  const fade = unit(t/.08) * unit((.96-t)/.18), reveal = unit((t-.04)/.36);
  c.save(); c.globalAlpha *= fade; c.textBaseline='alphabetic'; c.textAlign='left';
  c.save(); c.translate(x,y); c.rotate(-.046);
  c.save(); c.translate(-length*.41, size*.76); c.scale(unit(t/.20),1);
  streak(c,length*1.82+size,size*1.52,paper,128); c.restore();
  if (script) {
    c.save(); c.scale(size/9,size/9); write(c,name,reveal); c.restore();
  } else {
    c.save(); c.beginPath(); c.rect(-size,-size,size+(length+size)*reveal,3*size); c.clip();
    c.font=`italic bold ${size*1.34}px Georgia,serif`; c.fillStyle=ink; c.fillText(view.name,0,size,length); c.restore();
  }
  const stamped = unit((t-.36)/.07);
  if (stamped) {
    c.globalAlpha *= stamped;
    seal(c,length+size*.49,size*.55,size*(1.04-.23*stamped));
    if (view.subtitle) {
      const font = clamp(size*.48, 13, 24);
      c.font=`italic bold ${font}px Georgia,serif`; c.lineWidth=3; c.strokeStyle=paper; c.fillStyle=ink;
      c.strokeText(view.subtitle,0,size+font*1.56,length); c.fillText(view.subtitle,0,size+font*1.56,length);
    }
  }
  c.restore();
  if (view.skippable) {
    c.textAlign='right'; c.font=`${clamp(width*.016,12,18)}px Georgia,serif`;
    c.lineWidth=3; c.strokeStyle='#15141ac9'; c.fillStyle=paper;
    const hint=view.skipHint ?? (touch ? 'Tap to skip' : 'Space to skip');
    c.strokeText(hint,width-x,height*.94); c.fillText(hint,width-x,height*.94);
  }
  c.restore();
}
