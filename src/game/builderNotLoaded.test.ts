// The level builder is downloaded late (registry.ts chooseLevel). When it does not arrive the player reads why, not the browser's
// "Failed to fetch dynamically imported module …" and not a black page: game.html shows the message of whatever stops main.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import gameHtml from '../../game.html?raw';

vi.mock('../world', () => { throw new Error('offline'); });
vi.mock('../core/testLevel', () => { throw new Error('offline'); });

afterEach(() => void vi.restoreAllMocks());

describe('the level builder cannot be downloaded', () => {
  it.each(['', 'seed=3', 'level=ascent', 'test'])('"?%s" fails with a message for the player, the cause in the console', async (page) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { chooseLevel } = await import('./registry');
    await expect(chooseLevel(new URLSearchParams(page))).rejects.toThrow('The valley could not be downloaded. Check your connection, then reload the page.');
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('game.html puts the message of a failed start on the loading screen', () => {
    expect(gameHtml).toContain("import('./src/game/main.ts').catch((error) => window.__rnBootFail(error.message));");
    expect(gameHtml).toContain('window.__rnBootFail = fail;');
  });
});
