import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { mapEditionCaseProblems, pickMapEditionSpecs, planMapEdition, readMapEditionProofs,
  validateMapEditionProofs } from './map-edition.mjs';

const matrix = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const shellBlock = (section) => section.match(/\n        run: \|\n((?: {10}[^\n]*\n|\n)+)/)[1];
const planStep = shellBlock(workflow.split('id: plan-edition')[1]);
const verdictStep = shellBlock(workflow.split('\n  check:')[1]);

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'map-edition-ci-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const put = (file, text) => {
    const path = join(cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const commit = () => { git('add', '--all'); git('commit', '-qm', 'fixture'); };
  const merge = () => {
    const head = git('rev-parse', 'HEAD');
    const tree = git('merge-tree', '--write-tree', 'main', head);
    const merged = git('commit-tree', tree, '-p', 'main', '-p', head, '-m', 'pinned PR merge');
    git('checkout', '-q', '--detach', merged);
  };
  const output = join(cwd, 'output');
  const step = (block, vars) => {
    writeFileSync(output, '');
    const p = spawnSync('bash', ['-e', '-c', block], { cwd, encoding: 'utf8',
      env: { ...env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: output, ...vars } });
    return { code: p.status, log: p.stdout + p.stderr, output: readFileSync(output, 'utf8').trim() };
  };
  git('init', '-qb', 'main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'ci-test@example.invalid');
  put('src/game/mapRosters/edition1.json', '{}\n');
  put('src/game/mapRosters/edition2.json', '{}\n');
  put('base', 'base\n');
  commit();
  git('switch', '-qc', 'topic');
  return { cwd, git, put, commit, merge, step };
}

test('only additions of direct edition roster JSON paths to the pinned merge select the ten jobs', (t) => {
  const f = fixture(t);
  f.put('src/game/mapRosters/edition3.json', '{}\n');
  f.commit();
  assert.throws(() => planMapEdition(f.cwd), /two-parent pinned PR merge/);
  f.merge();
  assert.deepEqual(planMapEdition(f.cwd), matrix);
});

test('an ordinary diff, a modification, deletion, or lookalike path does not select map edition', (t) => {
  const f = fixture(t);
  f.put('base', 'ordinary change\n');
  f.put('src/game/mapRosters/edition1.json', '{"modified":true}\n');
  f.git('rm', 'src/game/mapRosters/edition2.json');
  f.put('src/game/mapRosters/folder/edition9.json', '{}\n');
  f.put('src/game/mapRosters/edition11.json.bak', '{}\n');
  f.put('src/game/edition12.json', '{}\n');
  f.commit();
  f.merge();
  assert.deepEqual(planMapEdition(f.cwd), []);
});

test('an edition already landed on pinned main is not new, even if the PR was opened first', (t) => {
  const f = fixture(t);
  f.put('src/game/mapRosters/edition3.json', '{}\n');
  f.commit();
  f.git('switch', '-q', 'main');
  f.put('src/game/mapRosters/edition3.json', '{}\n');
  f.put('independent', 'main advanced\n');
  f.commit();
  f.git('switch', '-q', 'topic');
  f.merge();
  assert.deepEqual(planMapEdition(f.cwd), []);
});

test('the workflow obeys the rollout switch and still plans only edition PRs when enabled', (t) => {
  const f = fixture(t);
  const flag = workflow.match(/MAP_EDITION_ENABLED: '(true|false)'/)[1];
  mkdirSync(join(f.cwd, 'scripts'));
  for (const name of ['map-edition.mjs', 'map-edition-proofs.json']) copyFileSync(new URL(name, import.meta.url), join(f.cwd, 'scripts', name));
  f.put('src/game/mapRosters/edition3.json', '{}\n');
  f.commit();
  f.merge();
  for (const [event, enabled, expected] of [['pull_request', flag, flag === 'true' ? matrix : []],
    ['pull_request', 'false', []], ['pull_request', 'true', matrix], ['push', 'true', []], ['schedule', 'true', []], ['workflow_dispatch', 'true', []]]) {
    const got = f.step(planStep, { EVENT: event, MAP_EDITION_ENABLED: enabled });
    assert.equal(got.code, 0, got.log);
    assert.equal(got.output, `shards=${JSON.stringify(expected)}`);
  }
});

test('the closing check rejects missing, failed, cancelled, or unexpectedly running map jobs', (t) => {
  const f = fixture(t);
  const vars = { EVENT: 'pull_request', BUILD: 'success', FAST: 'success', SENTINELS: '[]', SENTINEL: 'skipped',
    PLAN: '[]', SLOW: 'skipped', PIN: 'success', PR_HEAD: 'a'.repeat(40), PR_MAIN: 'b'.repeat(40), PR_MERGE: 'c'.repeat(40) };
  assert.match(workflow, /needs: \[pr-inputs, types-build, fast, slow, sentinel, map-edition\]/);
  for (const [plan, result, status] of [['[]', 'skipped', 0], ['[]', 'success', 1],
    [JSON.stringify(matrix), 'success', 0], [JSON.stringify(matrix), 'skipped', 1],
    [JSON.stringify(matrix), 'failure', 1], [JSON.stringify(matrix), 'cancelled', 1], ['', 'skipped', 1], ['[1]', 'success', 1]]) {
    const got = f.step(verdictStep, { ...vars, EDITION_PLAN: plan, EDITION: result });
    assert.equal(got.code, status, got.log);
  }
});

test('the inventory is exact and discovery refuses a missing or ambiguous file', () => {
  const { shards, cases } = readMapEditionProofs();
  const expected = shards.flat();
  // Approved set from the graveyard trial. Rebalancing shards is fine; changing coverage needs an explicit decision.
  // (26 Dec, the captain: same coverage; two cases of the den's fight carry today's names, 'approached from behind' instead of 'assassinated'.)
  const approvedContents = [[...expected].sort(), Object.keys(cases).sort().map((file) => [file, [...cases[file]].sort()])];
  assert.equal(createHash('sha256').update(JSON.stringify(approvedContents)).digest('hex'),
    '8c4a51cc29e6dd72cbacad044966c1fef6bb51efd9196ac907a4c79791487926');
  const root = '/work';
  const catalog = [...expected, 'src/unrelated.test.ts'].map((file) => ({ moduleId: `${root}/${file}` }));
  assert.deepEqual(shards.flatMap((files) => pickMapEditionSpecs(catalog, files, cases, root)).map((s) => s.moduleId),
    expected.map((file) => `${root}/${file}`));
  for (const file of expected) {
    const spec = catalog.find((s) => s.moduleId === `${root}/${file}`);
    if (cases[file]) assert.deepEqual(spec.testNames, cases[file]);
    else {
      assert.match('journey > seed 1: clear', spec.testNamePattern);
      assert.doesNotMatch('journey > seed 2: clear', spec.testNamePattern);
      assert.doesNotMatch('the den > twenty fights each > seed 1: count', spec.testNamePattern);
    }
  }
  assert.throws(() => pickMapEditionSpecs(catalog.slice(1), expected, cases, root), /found 0/);
  assert.throws(() => pickMapEditionSpecs([...catalog, catalog[0]], expected, cases, root), /found 2/);
  assert.throws(() => validateMapEditionProofs({ shards: [...shards.slice(0, 9), shards[8]], cases }), /37 distinct/);
  assert.throws(() => validateMapEditionProofs({ shards, cases: {} }), /nine nonempty exact/);
});

test('a forced Vitest teardown exit preserves the failed proof verdict', (t) => {
  const f = fixture(t);
  mkdirSync(join(f.cwd, 'scripts'));
  for (const name of ['map-edition.mjs', 'map-edition-proofs.json']) copyFileSync(new URL(name, import.meta.url), join(f.cwd, 'scripts', name));
  f.put('node_modules/vitest/package.json', '{"type":"module","exports":{"./node":"./node.mjs"}}');
  const { shards } = readMapEditionProofs();
  f.put('node_modules/vitest/node.mjs', `export function createVitest() {
    const root = process.cwd();
    return { config: { root }, standalone() {}, exit() { process.exit(); },
      globTestSpecifications: () => ${JSON.stringify(shards[9])}.map((f) => ({ moduleId: root + '/' + f,
        testModule: { ok: () => true, children: { allTests: () => [] } } })),
      runTestSpecifications: () => ({ unhandledErrors: [] }) };
  }`);
  const p = spawnSync(process.execPath, ['scripts/map-edition.mjs', 'run', '10'], { cwd: f.cwd, encoding: 'utf8' });
  assert.equal(p.status, 1, p.stdout + p.stderr);
  assert.match(p.stderr, /shrineBarriers\.test\.ts: expected required case to pass/);
});

test('case slices fail closed on missing, skipped, duplicate, failing, or unexpectedly executed rows', () => {
  const target = 'fixture > seed 1: seal is shut';
  const other = 'fixture > seed 2: seal is shut';
  const row = (name, state = 'passed') => ({ name, state });
  assert.deepEqual(mapEditionCaseProblems([row(target), row(other, 'skipped')], [target]), []);
  assert.deepEqual(mapEditionCaseProblems([row(target), row(other, 'skipped')]), []);
  assert.match(mapEditionCaseProblems([], [target]).join('\n'), /missing/);
  assert.match(mapEditionCaseProblems([row(target, 'skipped')], [target]).join('\n'), /no test ran.*skipped/s);
  assert.match(mapEditionCaseProblems([row(target, 'failed')], [target]).join('\n'), /failed/);
  assert.match(mapEditionCaseProblems([row(target), row(target)], [target]).join('\n'), /passed, passed/);
  assert.match(mapEditionCaseProblems([row(target), row(other)], [target]).join('\n'), /outside the case filter/);
  assert.match(mapEditionCaseProblems([row(target), row(other)]).join('\n'), /outside the case filter/);
  assert.match(mapEditionCaseProblems([row(target), row('a separate seed 1 proof', 'skipped')]).join('\n'), /expected eligible case to pass: a separate seed 1 proof \(skipped\)/);
});
