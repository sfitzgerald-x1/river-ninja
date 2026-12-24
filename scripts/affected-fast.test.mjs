import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectAffectedFast } from './affected-fast.mjs';

const modules = {
  'src/move/run.ts': '',
  'src/move/jump.test.ts': '',
  'src/boss/index.ts': 'export { start } from "../move/run.js";',
  'src/boss/warn.test.ts': '',
  'src/fort/door.ts': 'const load = () => import("../boss");',
  'src/fort/close.test.ts': '',
  'src/render/world.ts': 'import type { Feet } from "../move/run";',
  'src/render/paint.test.ts': '',
  'src/other/world.test.ts': '',
  'src/raw/main.test.ts': 'import.meta.glob(["../move/**/*.ts", "!../move/**/*.test.ts"], { query: "?raw" });',
  'src/files/model.test.ts': 'const path = `../../public/nature/${name}.glb`; new URL(path, import.meta.url);',
  'src/loader/html.test.ts': 'import html from "../../game.html?raw";',
  'src/loader/builtins.test.ts': 'import("node:" + "fs/promises"); import(/* @vite-ignore */ "node:fs" as string);',
  'public/nature/tree.glb': '',
};
const files = Object.keys(modules);
const tests = files.filter((file) => file.endsWith('.test.ts'));
const select = (...changed) => selectAffectedFast(tests, changed, files, (file) => modules[file]).sort();

test('a changed module runs its folder and transitive importer folders but not unrelated folders', () => {
  assert.deepEqual(select('src/move/run.ts'), [
    'src/boss/warn.test.ts', 'src/fort/close.test.ts', 'src/move/jump.test.ts', 'src/raw/main.test.ts', 'src/render/paint.test.ts',
  ]);
  assert.deepEqual(select('src/move/jump.test.ts'), ['src/move/jump.test.ts']);
});

test('deletion, rename and public assets can still reach local importers', () => {
  assert.deepEqual(select('src/move/old.ts', 'src/other/new.ts'), [
    'src/move/jump.test.ts', 'src/other/world.test.ts', 'src/raw/main.test.ts',
  ]);
  assert.deepEqual(select('public/nature/tree.glb'), ['src/files/model.test.ts']);
  assert.deepEqual(select('game.html'), ['src/loader/builtins.test.ts', 'src/loader/html.test.ts']);
});

test('docs and CI scripts can select no Vitest tests; resolution changes keep all fast tests', () => {
  assert.deepEqual(select('src/move/README.md', 'docs/notes.md', 'scripts/test-suites.mjs'), []);
  for (const file of ['tsconfig.json', 'package-lock.json', 'vite.config.ts']) assert.deepEqual(select(file), [...tests].sort());
});
