// THE SAKURA MAZE AND THE REACH TABLE (World Construction, before `ascent/reachTable.test.ts` may get new numbers for fort 1): every place round the
// King's fort that he reaches only without the maze, or only with it, is the maze's own doing, place by place (`ownDoing.testkit.ts`).
import { describe, it } from 'vitest';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { lateOwn, within } from './latePieces.testkit';
import { expectOwnDoing, type Doing } from './ownDoing.testkit';
import { SAKURA_HIDDEN_ON } from './sakuraHidden';
import { SAKURA_MAZE_ON, SAKURA_STEPS_ON } from './sakuraMaze';

const MAZE: Doing = {
  name: 'MAZE',
  // #861 Summer Town's later positive solid ids shift when the sakura maze is toggled off; `elsewhere === []` still proves every reachable place round forts 2 & 3 is identical
  renumbers: true,
  switches: [SAKURA_MAZE_ON, SAKURA_STEPS_ON, SAKURA_HIDDEN_ON, SAKURA_GROUND_ON],
  own: (on) => {
    const range = lateOwn(on, (q) => !!q.checks.fights?.some((f) => f.key.startsWith('SM-'))).solids;
    // (the King's wall's last piece is built after every other solid, so that none changes its number, `closeKingWall`: it is the maze's own by its tag)
    return on.solids.filter((s) => within(s, range) || s.tag === 'king-wall' || s.tag === 'camp-watch-beam');
  },
  least: { own: 150, lost: 50, come: 50, shed: true },
};

describe('the sakura maze: every place it takes or gives round the King’s fort is its own doing', () => {
  it.each([1, 2, 3])('seed %i', { timeout: 900_000 }, (seed) => expectOwnDoing(MAZE, seed));
});
