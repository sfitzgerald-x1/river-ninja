// STEP 1: ELEVATED FODDER ARCHER FRIEND CHECK (Lead e5a177d5, Captain a99960c5, Garrison 34f5ff10):
// For a fodder archer standing >= 3 m above the player, the friend check ends 3 m before him for small friends
// (fodder / blade / bandit / archer), while major enemies (mains, bosses, heavies, berserkers, lieutenants, ronin)
// keep the full check to his chest. Non-fodder archers and level-ground archers are unchanged.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { ARCHER } from '../shared/tuning';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid } from './testkit';

const T = { timeout: 120_000 };

describe('elevated fodder archer: 3 m early-end for small friends only (Lead e5a177d5)', () => {
  it('fodder archer 5 m above him with a bandit 1.5 m in front of him shoots; with a berserker (Butcher) there she does not', T, () => {
    const deck = solid(box3(-4, 0, -4, 4, 5, 2), 'wood', { tag: 'cherry-walk' });
    const runWith = (cls: 'bandit' | 'berserker') => {
      const aSp = archerSpawn(9801, at(0, 5, 0.5), 0, { groupId: 511, fodder: true, guardBox: box3(-1, 4.5, -1, 1, 7.5, 1.8) });
      const fSp = { ...bladeSpawn(9802, at(0, 0, 12.5), Math.PI, { groupId: 511 }), class: cls };
      const w = arena([aSp, fSp], at(0, 0, 14), { level: flatLevel([deck]), player: 'stub' });
      w.run(0.05);
      w.alertAll();
      // Hold friend at (0, 0, 12.5) (1.5 m in front of player at z=14) so he stays in the line
      const friend = w.sim.actors.find((x) => x.id === 9802)!;
      w.run(5, undefined, () => { Object.assign(friend.pos, at(0, 0, 12.5)); Object.assign(w.player.pos, at(0, 0, 14)); });
      return { could: w.archers[0].couldDraw(w.ctx()), releases: w.releases(9801).length, draws: w.events('enemyTelegraph', (e) => e.enemyId === 9801 && e.kind === 'shoot').length };
    };
    const withBandit = runWith('bandit');
    const withButcher = runWith('berserker');
    console.log(`[fodder-high] +5 m: bandit@1.5m=${JSON.stringify(withBandit)}, berserker@1.5m=${JSON.stringify(withButcher)}`);
    expect(withBandit.releases, 'fodder +5 m shoots past bandit 1.5 m from player').toBeGreaterThan(0);
    expect(withButcher.draws, 'fodder +5 m holds fire with Butcher 1.5 m from player').toBe(0);
  });

  it('same fodder archer on his level holds her shot as today; non-fodder archer +5 m above him also holds her shot', T, () => {
    // Level ground: fodder archer at y=0, bandit 1.5 m in front of player
    const aLevel = archerSpawn(9811, at(0, 0, 0), 0, { groupId: 511, fodder: true, guardBox: box3(-1, -1, -1, 1, 3, 1) });
    const bLevel = { ...bladeSpawn(9812, at(0, 0, 12.5), Math.PI, { groupId: 511 }), class: 'bandit' as const };
    const wL = arena([aLevel, bLevel], at(0, 0, 14), { level: flatLevel(), player: 'stub' });
    wL.run(0.05); wL.alertAll();
    const fL = wL.sim.actors.find((x) => x.id === 9812)!;
    wL.run(5, undefined, () => { Object.assign(fL.pos, at(0, 0, 12.5)); Object.assign(wL.player.pos, at(0, 0, 14)); });
    expect(wL.events('enemyTelegraph', (e) => e.enemyId === 9811 && e.kind === 'shoot').length, 'level fodder holds fire').toBe(0);

    // Non-fodder archer +5 m above him with bandit 1.5 m in front of player -> holds fire as today
    const deck = solid(box3(-4, 0, -4, 4, 5, 2), 'wood', { tag: 'cherry-walk' });
    const aNon = archerSpawn(9821, at(0, 5, 0.5), 0, { groupId: 511, guardBox: box3(-1, 4.5, -1, 1, 7.5, 1.8) });
    const bNon = { ...bladeSpawn(9822, at(0, 0, 12.5), Math.PI, { groupId: 511 }), class: 'bandit' as const };
    const wN = arena([aNon, bNon], at(0, 0, 14), { level: flatLevel([deck]), player: 'stub' });
    wN.run(0.05); wN.alertAll();
    const fN = wN.sim.actors.find((x) => x.id === 9822)!;
    wN.run(5, undefined, () => { Object.assign(fN.pos, at(0, 0, 12.5)); Object.assign(wN.player.pos, at(0, 0, 14)); });
    expect(wN.events('enemyTelegraph', (e) => e.enemyId === 9821 && e.kind === 'shoot').length, 'non-fodder +5 m holds fire').toBe(0);
  });

  it('couldDraw and release never disagree over a friend in 30 s, and a draw behind bandits still publishes its full 0.9 s warning/mark', T, () => {
    const deck = solid(box3(-4, 0, -4, 4, 5, 2), 'wood', { tag: 'cherry-walk' });
    const aSp = archerSpawn(9831, at(0, 5, 0.5), 0, { groupId: 511, fodder: true, guardBox: box3(-1, 4.5, -1, 1, 7.5, 1.8) });
    const bandits = [0, 1, 2].map((i) => ({ ...bladeSpawn(9832 + i, at(-0.6 + i * 0.6, 0, 12.5), Math.PI, { groupId: 511 }), class: 'bandit' as const }));
    const w = arena([aSp, ...bandits], at(0, 0, 14), { level: flatLevel([deck]), player: 'stub' });
    const a = w.archers[0];
    w.run(0.05); w.alertAll();
    const bs = bandits.map((b) => w.sim.actors.find((x) => x.id === b.id)!);
    w.run(30, undefined, () => {
      for (let i = 0; i < bs.length; i++) Object.assign(bs[i].pos, at(-0.6 + i * 0.6, 0, 12.5));
      Object.assign(w.player.pos, at(0, 0, 14));
    });
    const rels = w.releases(9831).length;
    const friendlyAborts = (a as unknown as { aborts: { friendly: number } }).aborts.friendly;
    const telegraphs = w.events('enemyTelegraph', (e) => e.enemyId === 9831 && e.kind === 'shoot');
    console.log(`[fodder-high] 30 s behind 3 bandits: releases=${rels}, friendlyAborts=${friendlyAborts}, telegraphs=${telegraphs.length}`);
    expect(rels, 'fodder shoots through bandit crowd from +5 m').toBeGreaterThan(0);
    expect(friendlyAborts, 'couldDraw and release never disagree over a friend').toBe(0);
    for (const e of telegraphs) expect(e.p.duration, 'full 0.9 s warning/mark published').toBe(ARCHER.drawTelegraph);
  });

  it('on today’s main buildJourney(1), no archer is fodder (zero approved fights change)', T, () => {
    const L = buildJourney(1);
    const fodderArchers = L.spawns.enemies.filter((e) => e.class === 'archer' && e.fodder).map((e) => e.id);
    console.log(`[fodder-high] main buildJourney(1) fodder archers: ${JSON.stringify(fodderArchers)}`);
    expect(fodderArchers).toEqual([]);
  });
});
