import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
function shellBlock(header) {
  const start = workflow.indexOf(`${header}\n`);
  assert.notEqual(start, -1, `locate ${header}`);
  return workflow.slice(start + header.length + 1).split(/\n(?= {0,8}\S)/, 1)[0];
}
const pin = shellBlock('        run: |'); // First shell block is the pin step.
const merge = shellBlock('        run: &pinned-pr-merge |');

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-pr-merge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (cmd, args, env) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
  const git = (...args) => {
    const p = run('git', args, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout.trim();
  };
  const output = join(dir, 'output');
  const step = (script, env) => {
    writeFileSync(output, '');
    const result = run('bash', ['-e', '-c', script], { GITHUB_OUTPUT: output, CI_REPO_TOKEN: '',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...env });
    const values = Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').filter(Boolean)
      .map((line) => line.split('=')));
    return { ...result, values };
  };
  const commit = (file, body) => {
    writeFileSync(join(dir, file), `${body}\n`);
    git('add', '--', file);
    git('commit', '-qm', body);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'ci-test@example.invalid');
  const original = commit('shared', 'original');
  return { git, step, commit, original };
}

const green = (result) => assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

test('a stale event ref cannot affect the pinned merge, workers agree after main advances, and the diff uses pinned main', (t) => {
  const { git, step, commit, original } = repo(t);
  git('switch', '-qc', 'feature');
  const head = commit('feature', 'PR change');
  git('update-ref', 'refs/pull/13/merge', head); // The event checkout could have come from the old main.
  git('switch', '-q', 'main');
  const base = commit('fixed', 'main cure');
  git('update-ref', 'refs/remotes/origin/main', base); // The preparation checkout fetched this newer base.
  git('switch', '-q', 'feature');
  const pinned = step(pin, { PR_HEAD: head, GITHUB_SHA: original });
  green(pinned);
  assert.deepEqual(pinned.values, { head, main: base });
  assert.equal(pinned.stdout.trim(), `Pinned PR head ${head} against main ${base}.`);
  assert.doesNotMatch(pinned.stdout, /PR_CI_INPUTS/);

  const inputs = { PR_HEAD: head, PR_MAIN: pinned.values.main };
  const prepared = step(merge, { ...inputs, MODE: 'prepare' });
  green(prepared);
  const expected = prepared.values.merge;
  assert.match(expected, /^[a-f0-9]{40}$/);
  assert.equal(git('rev-parse', 'HEAD'), head);

  git('switch', '-q', 'main');
  const newer = commit('later', 'main advances between jobs');
  git('update-ref', 'refs/remotes/origin/main', newer);
  git('switch', '-q', 'feature');
  const wrong = step(merge, { ...inputs, PR_MERGE: original });
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /does not match the preparation job/);
  assert.equal(git('rev-parse', 'HEAD'), head);

  for (let worker = 0; worker < 2; worker++) {
    green(step(merge, { ...inputs, PR_MERGE: expected }));
    assert.equal(git('rev-list', '--parents', '-n', '1', 'HEAD'), `${expected} ${base} ${head}`);
    assert.equal(git('show', 'HEAD:fixed'), 'main cure');
    assert.equal(git('diff', '--name-only', 'HEAD^1', 'HEAD'), 'feature');
    git('switch', '-q', 'feature');
  }
});

test('the pin job refuses the wrong event head and conflicts get one sentence before workers can run', (t) => {
  const { git, step, commit, original } = repo(t);
  git('switch', '-qc', 'feature');
  const head = commit('shared', 'feature modifies the same line');
  git('switch', '-q', 'main');
  const base = commit('shared', 'main modifies the same line');
  git('update-ref', 'refs/remotes/origin/main', base);
  git('switch', '-q', 'feature');
  assert.equal(step(pin, { PR_HEAD: original }).status, 1);
  const pinned = step(pin, { PR_HEAD: head });
  green(pinned);
  const prepared = step(merge, { PR_HEAD: pinned.values.head, PR_MAIN: pinned.values.main, MODE: 'prepare' });
  assert.equal(prepared.status, 1);
  assert.deepEqual(prepared.values, {});
  assert.equal(prepared.stdout, '');
  assert.equal(prepared.stderr, 'This pull request conflicts with the pinned main; merge main into the PR branch and run CI again.\n');
  assert.equal(git('rev-parse', 'HEAD'), head);
});

test('fast-forwardable PRs still get an unambiguous two-parent commit for the planner', (t) => {
  const { git, step, commit, original } = repo(t);
  const head = commit('feature', 'PR atop main');
  const prepared = step(merge, { PR_HEAD: head, PR_MAIN: original, MODE: 'prepare' });
  green(prepared);
  assert.equal(git('rev-list', '--parents', '-n', '1', prepared.values.merge), `${prepared.values.merge} ${original} ${head}`);
});
