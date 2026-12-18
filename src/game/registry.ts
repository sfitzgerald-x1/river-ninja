// Component registry for the integrated game. Owned by the captain.
// Each entry points at the real module once its branch is merged into main; until then a stub.
// Swapping a stub for the real thing is a one-line change here.
import type { CharacterView, Level, WorldRenderer } from '../core/contract';
import { drawGreyboxCharacter, drawGreyboxLevel } from '../core/debugDraw';
import type { AABB, Vec2 } from '../core/math';
import { makeTestLevel } from '../core/testLevel';
import type { EnemyFactory, PlayerActor, ShurikenFactory } from '../mechanics/shared';
import { StubPlayer, TrainingDummy, stubShuriken } from '../mechanics/shared/testing/stubs';
import { InkWorldRenderer } from '../render/world';

/** Greybox world renderer (fallback / debugging). */
export class GreyboxWorld implements WorldRenderer {
  private level!: Level;
  init(level: Level) {
    this.level = level;
  }
  drawBackground(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = this.level.backdrop.paper;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  drawWorld(ctx: CanvasRenderingContext2D, cam: { view(): AABB }) {
    drawGreyboxLevel(ctx, this.level, cam.view());
  }
  drawForeground() {}
  drawPost() {}
}

const dummyFactory =
  (kind: 'ninja' | 'shogun'): EnemyFactory =>
  (spawn) =>
    new TrainingDummy({
      id: spawn.id,
      pos: spawn.pos,
      kind,
      facing: spawn.facing,
      groupId: spawn.groupId,
      hp: kind === 'shogun' ? 60 : 3,
      damageTakenMul: kind === 'shogun' ? 0.5 : 1,
      reviveAfter: 4,
      awareness: 'unaware',
    });

const landed: Record<string, boolean> = {
  world: false,
  worldArt: true,
  player: false,
  combat: false,
  enemies: false,
  boss: false,
};

export const components = {
  buildLevel: (): Level => makeTestLevel(),
  createWorldRenderer: (): WorldRenderer => new InkWorldRenderer(),
  createPlayer: (spawn: Vec2): PlayerActor => new StubPlayer({ spawn }),
  shuriken: stubShuriken as ShurikenFactory,
  enemyFactories: { ninja: dummyFactory('ninja'), shogun: dummyFactory('shogun') } as { ninja?: EnemyFactory; shogun?: EnemyFactory },
  status(): string[] {
    const pending = Object.entries(landed)
      .filter(([, v]) => !v)
      .map(([k]) => k);
    return pending.length ? [`Still stubbed (not merged yet): ${pending.join(', ')}`] : ['All components integrated.'];
  },
  drawDebug(ctx: CanvasRenderingContext2D, level: Level, view: AABB, views: CharacterView[]) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    drawGreyboxLevel(ctx, level, view);
    for (const v of views) drawGreyboxCharacter(ctx, v);
    ctx.restore();
  },
};
