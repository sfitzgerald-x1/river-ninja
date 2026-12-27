import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { makeTestLevel } from '../core/testLevel';
import { packLevel, unpackLevel } from './levelPack';
import { parsePrebuilt, prebuiltJson } from './prebuiltLevel';

// (the shipped journey and ascent go through the same check in prebuiltLevel.test.ts, which is in the slow suite: it builds them)
const plainOf = (level: unknown) => JSON.parse(JSON.stringify(level));
/** Through the text of a file and back; the result's own text shows every digit and the key order. */
const through = (level: object) => JSON.stringify(unpackLevel(JSON.parse(JSON.stringify(packLevel(level)))));

/** The test level with numbers and records of every sort the packing tells apart. */
function awkward(): Level {
  const level = plainOf(makeTestLevel()) as Level;
  const odd = [0.1 + 0.2, 1 / 3, -1 / 3, 1e-7, -0.0005, 0.0015, 1.005, 1e21, 5e-324, Number.MAX_VALUE, Number.MAX_SAFE_INTEGER, 123456.789, -99.999, 0];
  odd.forEach((v, i) => {
    level.terrain.heights[i] = v; // the first row
    level.terrain.heights[(i + 2) * level.terrain.cols] = v; // the first column
    level.terrain.heights[(i + 2) * level.terrain.cols + 5 + i] = v; // inside
  });
  const [d] = level.decor;
  level.decor = odd.flatMap((v, i) => [
    { ...d, id: 2 ** 31 + i, pos: { x: v, y: -v, z: i / 1000 }, yaw: v, scale: 1 + i / 1000, seed: 4294967295 - i },
    // (another key order, and keys the others have not got)
    { seed: i, tag: `tag ${i % 3}`, leg: 2, scale: v, yaw: 0, pos: { z: v, x: 0, y: 1 }, kind: d.kind, id: -i },
  ]);
  level.solids[0].runSide = ['+x', '-z'];
  level.solids[1].runSide = true;
  return plainOf(level) as Level; // (-0 is not kept by JSON: its own test below)
}

describe('the compact form of a level', () => {
  it('gives the level back to the last digit, in the same key order', () => {
    for (const level of [plainOf(makeTestLevel()), awkward()]) {
      const was = JSON.stringify(level);
      expect(through(level) === was).toBe(true);
      expect(JSON.stringify(level) === was, 'packing leaves the level it is given alone').toBe(true);
    }
  });

  it('gives a record back without the keys it had not got, and empty lists', () => {
    const level = awkward();
    const back = JSON.parse(through(level)) as Level;
    expect(back.decor).toStrictEqual(level.decor);
    expect(back.solids).toStrictEqual(level.solids);
    const none = { ...level, decor: [], solids: [] };
    expect(through(none) === JSON.stringify(none)).toBe(true);
  });

  it('survives the prebuilt file: what JSON drops or changes (undefined, -0) is as it was before the packing', () => {
    const level = awkward();
    level.decor[0].tag = undefined;
    level.decor[1].yaw = -0;
    level.terrain.heights[3] = -0;
    const text = prebuiltJson(level);
    expect(JSON.stringify(parsePrebuilt(text)) === JSON.stringify(level)).toBe(true);
  });

  it('refuses a column shorter or longer than its records', () => {
    for (const change of [(c: unknown[]) => void c.pop(), (c: unknown[]) => void c.push(0)]) {
      const file = JSON.parse(prebuiltJson(awkward()));
      change(Object.values(file.level.decor.cols.find(([k]: [string, object]) => k === 'seed')[1])[0] as unknown[]);
      expect(() => parsePrebuilt(JSON.stringify(file))).toThrow(/packed seed/);
    }
  });
});
