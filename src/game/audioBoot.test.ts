import { describe, expect, it } from 'vitest';
import mainText from './main.ts?raw';

describe('audio boot wiring in main.ts', () => {
  it('asks for openLater before shader compile and before spawn', () => {
    const at = (what: string) => { expect(mainText.split(what).length, what).toBe(2); return mainText.indexOf(what); };
    expect(mainText).toMatch(/const sound = createAudio\([^\n]*, openLater: true \}\);/);
    const order = [at('const sound = createAudio('), at('const sceneCompile: Promise<void>'), at("playerSpawn('start'))"), at('sound.load()')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
