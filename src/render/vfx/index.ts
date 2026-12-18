import type { CharacterView, GameEvents, VfxSystem } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { clamp, type Vec2 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { crescent, finisher, glint, mark, streak } from './brush';
import { Flecks } from './flecks';

const TAU = Math.PI * 2;
const unit = (v: number) => clamp(v, 0, 1);
type Ctx = CanvasRenderingContext2D;
type Type = 'swipe' | 'charge' | 'spin' | 'dodge' | 'trail' | 'glint' | 'tell' | 'mark' | 'ripple' | 'splash' | 'burst';
class Stroke {
  type: Type = 'swipe';
  age = 0; life = 0; x = 0; y = 0; id = -1;
  angle = 0; sweep = 0; radius = 0; power = 0; air = false; seed = 0;
  color: string = P.ink;
}

/** Attach once per simulation. Positions are copied because several events pass live actor vectors. */
export class InkVfx implements VfxSystem {
  private off: (() => void)[] = [];
  private views: readonly CharacterView[] = [];
  private particles = new Flecks();
  private strokes = Array.from({ length: 64 }, () => new Stroke());
  private next = 0;
  private trauma = 0;
  private phase = 0;
  private offset = { x: 0, y: 0 };
  private perfect = 0;
  private damage = 0;
  private finish = 0;
  private facing = 1;
  private vignette?: CanvasGradient;
  private redVignette?: CanvasGradient;

  private actor(id: number) {
    for (let i = 0; i < this.views.length; i++) if (this.views[i].id === id) return this.views[i];
  }

  private create(type: Type, p: Vec2, life: number, id = -1) {
    // Prefer an expired slot, so a long-running charge survives a flurry of short effects.
    for (let i = 0; i < this.strokes.length && this.strokes[this.next].life > 0; i++) {
      this.next = (this.next + 1) % this.strokes.length;
    }
    const s = this.strokes[this.next];
    s.seed = this.next * 31;
    this.next = (this.next + 1) % this.strokes.length;
    s.type = type; s.id = id; s.life = life; s.age = 0;
    s.x = p.x; s.y = p.y; s.angle = s.sweep = s.power = s.radius = 0;
    s.color = P.ink; s.air = false;
    return s;
  }

  private cancel(type: Type, id: number) {
    for (const s of this.strokes) if (s.type === type && s.id === id) s.life = 0;
  }

  private clear() {
    this.particles.clear();
    for (const s of this.strokes) s.life = 0;
    this.trauma = this.perfect = this.damage = this.finish = this.offset.x = this.offset.y = 0;
  }

  private shake(power: number) {
    this.trauma = unit(Math.max(this.trauma, power));
  }

  private hit(e: GameEvents['hit']) {
    if (e.killed) {
      this.cancel('mark', e.targetId);
      this.cancel('tell', e.targetId);
      this.cancel('charge', e.targetId);
    }
    const kind = this.actor(e.targetId)?.kind;
    const black = kind === 'player' || (!kind && (e.kind === 'hazard' || e.kind === 'shogunHeavy' || e.kind.startsWith('enemy')));
    const gold = kind === 'shogun';
    const color = black ? P.ink : gold ? P.goldDark : P.enemyRed;
    const angle = Math.atan2(e.dir.y, e.dir.x);
    const power = e.killed ? 1.8 : e.heavy ? 1.42 : 1;
    const { x, y } = e.pos;
    const s = this.create('burst', e.pos, 0.13 * power);
    s.power = power; s.angle = angle; s.color = color;
    this.particles.scatter(x, y, angle - 0.36 * Math.cos(angle), 0.77, 265 * power, 2.6 * power, 15 * power, color);
    this.particles.scatter(x, y, angle, Math.PI, 154 * power, 2.1, 9 * power, black ? P.inkSoft : P.ink);
    if (gold) this.sparks(e.pos, angle, 20 * power);
    this.shake(0.37 * power);
  }

  private sparks(p: Vec2, angle: number, count: number) {
    const s = this.create('glint', p, 0.18);
    s.radius = 24; s.color = P.gold;
    this.particles.scatter(p.x, p.y, angle, 1.58, 310, 1, count, P.gold, 'spark');
  }

  private dust(p: Vec2, power: number, side = 0) {
    const angle = side === 0 ? -Math.PI / 2 : side > 0 ? Math.PI : 0;
    this.particles.scatter(p.x, p.y, angle, 1.53, 105 * power, 9 * power, 10 * power, P.inkSoft, 'mist');
    this.particles.scatter(p.x, p.y, angle, 1.46, 128 * power, 1.4, 11 * power, P.ink);
    if (!side && power >= 0.7) this.create('ripple', p, 0.31).radius = 39 * power;
  }

  private splash(p: Vec2, scale: number) {
    const power = clamp(scale, 0.48, 2);
    this.particles.scatter(p.x, p.y, -Math.PI / 2, 1.34, 220 * power, 2.1 * power, 25 * power, P.washDeep, 'water');
    this.create('splash', p, 0.48).radius = 46 * power;
  }

  attach(bus: EventBus<GameEvents>) {
    for (const unsubscribe of this.off) unsubscribe();
    this.clear();
    this.views = [];
    this.off = [
      bus.on('swipe', e => {
        const s = this.create('swipe', e.pos, e.air ? 0.29 : 0.25, e.ownerId);
        s.angle = e.arcStart; s.sweep = e.arcEnd - e.arcStart; s.radius = e.radius;
        s.power = e.comboIndex % 3; s.air = e.air;
        // Some emitters specify sector bounds rather than reversing them on the upstroke.
        if (e.comboIndex % 2 && s.sweep * e.facing > 0) {
          s.angle = e.arcEnd; s.sweep = -s.sweep;
        }
        for (let i = 1; i <= 5; i++) {
          const a = s.angle + s.sweep * i * 0.13;
          this.particles.scatter(s.x + e.radius * 0.85 * Math.cos(a), s.y + e.radius * 0.85 * Math.sin(a),
            a + Math.sign(s.sweep) * 1.26, 0.76, 167, 1.89, 5, P.ink);
        }
      }),
      bus.on('chargeStart', e => {
        this.cancel('charge', e.ownerId);
        this.create('charge', e.pos, Infinity, e.ownerId);
      }),
      bus.on('chargeRelease', e => {
        this.cancel('charge', e.ownerId);
        const s = this.create('spin', e.pos, 0.34 + e.charge * 0.12);
        s.radius = e.radius; s.power = unit(e.charge);
        this.particles.scatter(s.x, s.y, 0, Math.PI, e.radius * 2.5, 2.4, 25 + 35 * s.power, P.ink, 'drop', s.radius * 0.8);
        this.shake(0.34 + 0.27 * s.power);
      }),
      bus.on('hit', e => this.hit(e)),
      bus.on('deflect', e => this.sparks(e.pos, -1.45, 19)),
      bus.on('dodge', e => {
        const s = this.create('dodge', e.pos, 0.32, e.id);
        s.angle = Math.atan2(e.dir.y, e.dir.x); s.air = e.air;
        s.y -= (this.actor(e.id)?.height ?? 46) * 0.44;
        this.particles.scatter(s.x, s.y, s.angle + Math.PI, 0.72, 162, 2, 16, P.ink);
      }),
      bus.on('perfectDodge', e => {
        this.perfect = 1;
        const s = this.create('glint', e.pos, 0.32);
        s.y -= 27; s.color = P.scarfRed; s.radius = 37;
      }),
      bus.on('jump', e => this.dust(e.pos, e.kind === 'double' ? 1.24 : 0.86)),
      bus.on('land', e => this.dust(e.pos, clamp(e.impact / 540, 0.25, 1.7))),
      bus.on('wallContact', e => this.dust(e.pos, 0.51, e.side)),
      bus.on('footstep', e => {
        const scale = e.run ? 0.46 : 0.24;
        if (e.surface === 'water') this.splash(e.pos, scale);
        else this.dust(e.pos, scale);
      }),
      bus.on('splash', e => this.splash(e.pos, e.size)),
      bus.on('throw', e => {
        const s = this.create('trail', e.pos, 0.52, e.projectileId);
        s.angle = Math.atan2(e.vel.y, e.vel.x); s.power = Math.hypot(e.vel.x, e.vel.y);
      }),
      bus.on('projectileImpact', e => {
        this.cancel('trail', e.projectileId);
        const a = Math.atan2(e.normal.y, e.normal.x);
        this.particles.scatter(e.pos.x, e.pos.y, a, 1.3, 115, 1.9, 11, P.ink);
        if (!e.onEntity) this.sparks(e.pos, a, 13);
      }),
      bus.on('assassinate', e => {
        this.finish = 1; this.facing = e.facing;
        this.particles.scatter(e.pos.x, e.pos.y, -1.58, Math.PI, 295, 4, 30, P.ink);
        this.particles.scatter(e.pos.x, e.pos.y, e.facing === 1 ? -0.56 : -2.58, 0.52, 446, 4.1, 35, P.scarfRed);
        this.shake(0.66);
      }),
      bus.on('awareness', e => {
        this.cancel('mark', e.enemyId);
        if (e.level === 'unaware') return;
        const s = this.create('mark', e.pos, 1.2, e.enemyId);
        s.y -= 62; s.power = e.level === 'alert' ? 1 : 0;
      }),
      bus.on('enemyTelegraph', e => {
        this.cancel('tell', e.enemyId);
        const s = this.create('tell', e.pos, e.duration, e.enemyId);
        const boss = e.kind !== 'slash' && e.kind !== 'throw';
        s.color = boss ? P.gold : P.scarfRed; s.radius = boss ? 32 : 21;
      }),
      bus.on('shake', e => this.shake(e.trauma)),
      bus.on('playerDamaged', () => { this.damage = 1; }),
      bus.on('playerRespawn', () => this.clear()),
    ];
  }

  update(dt: number, views: readonly CharacterView[]) {
    this.views = views;
    this.phase += dt;
    this.trauma = unit(this.trauma - dt * 2.64);
    const shake = 10 * this.trauma ** 2;
    this.offset.x = Math.sin(this.phase * 112) * shake;
    this.offset.y = Math.cos(this.phase * 85) * shake * 0.78;
    this.perfect = unit(this.perfect - dt * 2.6);
    this.damage = unit(this.damage - dt * 3.5);
    this.finish = unit(this.finish - dt * 2.65);
    this.particles.update(dt);
    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      if (!s.life) continue;
      s.age += dt;
      if (s.age >= s.life) { s.life = 0; continue; }
      if (s.type !== 'charge' && s.type !== 'tell' && s.type !== 'mark') continue;
      const v = this.actor(s.id);
      if (s.type === 'charge' && s.age > 0.1 && v?.anim !== 'chargeWindup') {
        s.life = 0; // Release isn't guaranteed on stagger, death or dodge cancel.
        continue;
      }
      if (!v) continue;
      if (v.hp <= 0) { s.life = 0; continue; }
      s.x = v.pos.x; s.y = v.pos.y;
      if (s.type === 'charge') {
        s.power = v.charge; s.y -= v.height * 0.5; s.angle = v.facing;
      } else if (s.type === 'tell') {
        s.x += v.facing * v.height * 0.32; s.y -= v.height * 0.65;
      } else s.y -= v.height + 17;
    }
  }

  shakeOffset() { return this.offset; }

  drawUnder(c: Ctx, time: number) { this.drawWorld(c, true); }
  drawOver(c: Ctx, time: number) { this.drawWorld(c, false); }

  private drawWorld(c: Ctx, under: boolean) {
    c.save();
    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      if (!s.life) continue;
      const behind = s.type === 'dodge' || s.type === 'trail' || s.type === 'ripple' || s.type === 'splash';
      if (behind !== under) continue;
      c.save(); c.translate(s.x, s.y);
      this.drawStroke(c, s);
      c.restore();
    }
    this.particles.draw(c, under);
    c.restore();
  }

  private drawStroke(c: Ctx, s: Stroke) {
    const t = s.age / s.life, fade = 1 - t;
    const r = s.radius;
    switch (s.type) {
      case 'swipe': {
        const head = Math.min(1, 0.71 + 1.75 * t);
        const tail = unit((t - 0.33) * 1.45);
        const start = s.angle + tail * s.sweep;
        const sweep = (head - tail) * s.sweep;
        const width = r * (s.air ? 0.29 : 0.22 + s.power * 0.03);
        c.globalAlpha = unit(fade * 1.96);
        crescent(c, r, start, sweep, width, P.ink, s.seed);
        c.globalAlpha *= 0.73;
        crescent(c, r * 1.05, start + sweep * 0.22, sweep * 0.8, width * 0.09, P.ink, s.seed + 4);
        c.globalAlpha = fade * 0.22;
        for (let j = 1; j <= 3; j++) {
          crescent(c, r * (0.92 - j * t * 0.12), s.angle, head * s.sweep * (1 - j * 0.13), width * 1.26, P.inkSoft, s.seed + j);
        }
        break;
      }
      case 'charge': {
        const p = s.power;
        const turn = s.age * (3 + p * 2);
        const radius = 41 - p * 10 + Math.sin(turn * 2) * 2;
        for (let i = 0; i < 3; i++) {
          const a = turn + i * TAU / 3;
          crescent(c, radius, a, 1 + p, 2 + 4 * p, P.ink, s.seed + i);
          const d = radius + 22 * (1 - ((s.age * 2 + i / 3) % 1));
          crescent(c, d, a - 0.6, 0.62, 1.2, P.inkSoft, i);
        }
        glint(c, 16 * s.angle, -8, 8 + p * (12 + Math.sin(s.age * 25) * 3), P.scarfRed);
        break;
      }
      case 'spin': {
        const radius = r * (1 - 0.55 * unit(1 - t * 3.6) ** 3 + t * 0.06);
        const turn = 8 * t - 3 * t * t;
        const width = r * (0.08 + 0.12 * s.power) * (1 - t * t);
        c.globalAlpha = unit(fade * 1.7);
        for (let j = 0; j < 2; j++) {
          const a = turn + j * Math.PI;
          crescent(c, radius, a, 3.76, width, P.ink, s.seed + 19 * j);
          crescent(c, radius * 0.79, a + 0.67, 2.54, width * 0.19, P.scarfRed, s.seed + 37 * j);
        }
        c.globalAlpha *= 0.53;
        crescent(c, radius * (1.03 + t * 0.23), turn, TAU, width * 0.11, P.inkSoft, s.seed);
        break;
      }
      case 'trail': {
        const travel = s.age * s.power, len = Math.min(travel, 61);
        c.rotate(s.angle); c.translate(travel, 0); c.scale(-1, 1);
        c.globalAlpha = 0.8 * unit(2 * fade);
        streak(c, len, 3.2, P.ink, s.seed);
        c.translate(0, 3); streak(c, len * 0.7, 0.8, P.inkSoft);
        break;
      }
      case 'dodge': {
        c.rotate(s.angle);
        for (let i = 0; i < 3; i++) {
          c.globalAlpha = fade * (0.12 + 0.1 * i);
          c.translate(12, 0);
          c.fillStyle = P.ink;
          c.beginPath(); c.ellipse(-5, 0, 19, 8, -0.39, 0, TAU); c.moveTo(14, -7); c.ellipse(6, -7, 8, 8, 0, 0, TAU); c.fill();
        }
        c.translate(-84, s.air ? 0 : 4);
        c.globalAlpha = fade * 0.85;
        streak(c, 115, 13, P.ink, s.seed);
        c.translate(-17, -9); streak(c, 103, 2.6, P.scarfRed, s.seed);
        break;
      }
      case 'splash':
      case 'ripple': {
        c.globalAlpha = fade;
        c.scale(1, 0.17);
        const water = s.type === 'splash';
        crescent(c, r * (1 - fade ** 3), 0.33, TAU, r * 0.19, water ? P.washDeep : P.ink, s.seed);
        if (water) crescent(c, r * t * 1.3, 1.7, TAU, r * 0.12, P.eyeWhite, s.seed);
        break;
      }
      case 'mark': {
        c.globalAlpha = unit(fade * 4);
        const scale = 1 + 0.29 * Math.sin(unit(t * 5) * Math.PI);
        c.scale(scale, scale); mark(c, !!s.power);
        break;
      }
      case 'tell': glint(c, 0, 0, r * (0.45 + t * t + Math.sin(t * 15) * 0.1), s.color); break;
      case 'glint': glint(c, 0, 0, r * fade, s.color); break;
      case 'burst': {
        c.rotate(s.angle); c.globalAlpha = fade;
        for (let j = 0; j < 4; j++) {
          c.rotate((j === 0 ? -0.76 : 0.38) + j * 0.017);
          streak(c, s.power * (j % 2 ? 46 : 24) * (0.6 + t), 4.1 * s.power * fade, s.color, s.seed + j);
        }
        break;
      }
    }
  }

  drawScreen(c: Ctx, w: number, h: number, time: number) {
    if (!this.perfect && !this.finish && !this.damage) return;
    c.save(); c.translate(w / 2, h / 2);
    if (this.perfect || this.damage) {
      c.save(); c.scale(w * 0.5, h * 0.5);
      if (!this.vignette) {
        this.vignette = c.createRadialGradient(0, 0, 0.53, 0, 0, 1.34);
        this.vignette.addColorStop(0, 'transparent'); this.vignette.addColorStop(1, P.ink);
        this.redVignette = c.createRadialGradient(0, 0, 0.65, 0, 0, 1.36);
        this.redVignette.addColorStop(0, 'rgba(180,10,10,0)'); this.redVignette.addColorStop(1, P.enemyRed);
      }
      c.globalAlpha = Math.max(this.perfect, this.damage * 0.72);
      c.fillStyle = this.perfect ? this.vignette : this.redVignette!;
      c.fillRect(-1, -1, 2, 2);
      if (this.perfect) {
        c.globalAlpha *= 0.85; c.scale(0.01, 0.01);
        crescent(c, 123, 0.5 - this.perfect * 0.7, TAU, 31 * this.perfect, P.ink, 120);
      }
      c.restore();
    }
    if (this.finish) {
      const f = this.finish;
      c.scale(this.facing, 1); c.rotate(-Math.atan2(h * 0.61, w));
      const span = Math.hypot(w, h * 0.61);
      c.translate(-span * 0.69, 0);
      c.globalAlpha = unit(f * 1.6);
      finisher(c, span * 1.4 * unit(0.6 + (1 - f) * 2.5), h * 0.115 * f);
    }
    c.restore();
  }
}
