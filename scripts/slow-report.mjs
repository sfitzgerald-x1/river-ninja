// A single versioned artifact for the merge watcher; a missing result is an unknown failure, never a pass.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCases, fileCasePolicies, nightlyRoster, unlistedCaseSummary } from './mechanic-proofs.mjs';

export function writeReport(path, report) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
}

// Optional roster rows may omit a mechanic label. Preserve their named subsystem, never invent a specific cause.
export const mechanicOf = (path, roster) => roster.find(({ test }) => test === path)?.mechanic
  ?? path.split('/').slice(1, -1).join('/');

function collectUnlisted(target, entries) {
  for (const [file, names] of Object.entries(entries ?? {})) (target[file] ??= []).push(...names);
}

function rawLongFailures(report, roster, longCases, unlisted) {
  const failures = [];
  for (const module of report.testResults) {
    const file = module.name.replace(/^.*?\/src\//, 'src/');
    const cases = module.assertionResults.filter((test) => test.status === 'failed').map((test) => test.fullName);
    if (longCases?.[file]) {
      // The JSON reporter can include the file's root suite and flattens names with spaces. Rebuild the runtime name.
      const states = module.assertionResults.map(({ ancestorTitles, title, status }) => ({
        name: [...(ancestorTitles[0]?.endsWith('.test.ts') ? ancestorTitles.slice(1) : ancestorTitles), title].join(' > '),
        state: status === 'pending' || status === 'todo' ? 'skipped' : status,
      }));
      const result = checkCases(states, longCases[file]);
      if (result.problems.length) failures.push({ suite: 'journey-long', file, mechanic: mechanicOf(file, roster), cases: result.problems, reason: 'unexpected case inventory' });
      if (result.unlisted.length) collectUnlisted(unlisted, { [file]: result.unlisted });
    }
    if (module.status === 'failed' || cases.length) {
      failures.push({ suite: 'journey-long', file, mechanic: mechanicOf(file, roster), cases, reason: module.message || 'assertion failed' });
    } else if (!module.assertionResults.some(({ status }) => status === 'passed')) {
      failures.push({ suite: 'journey-long', file, mechanic: mechanicOf(file, roster), reason: 'no test ran in a selected long file' });
    }
  }
  if (!report.success && !failures.length) failures.push({ suite: 'journey-long', reason: 'failed without a test-level result' });
  return failures;
}

export function summarizeShards({ inputs, shardCount, long, sha, roster, jobResult, longCases }) {
  const files = [];
  const failures = [];
  const longFiles = new Map();
  const unlistedCases = Object.create(null);
  const unlistedLongCases = Object.create(null);
  for (let shard = 1; shard <= shardCount; shard++) {
    const path = resolve(inputs, `slow-shard-${shard}/slow.json`);
    if (existsSync(path)) {
      const report = JSON.parse(readFileSync(path, 'utf8'));
      if (report.version !== 1 || report.sha !== sha || report.shard !== `${shard}/${shardCount}` || !Array.isArray(report.files)
        || !report.files.length || !Array.isArray(report.failures)) throw new Error(`wrong or incomplete report: ${path}`);
      files.push(...report.files);
      collectUnlisted(unlistedCases, report.unlistedCases);
      failures.push(...report.failures.map((failure) => ({ suite: 'slow-default', shard, ...failure })));
    } else failures.push({ suite: 'slow-default', shard, reason: 'missing result (setup, cancellation, timeout or runner failure)' });
    if (long) {
      const path = resolve(inputs, `slow-shard-${shard}/long.json`);
      if (existsSync(path)) {
        const report = JSON.parse(readFileSync(path, 'utf8'));
        for (const { name } of report.testResults) {
          const file = name.replace(/^.*?\/src\//, 'src/');
          longFiles.set(file, (longFiles.get(file) ?? 0) + 1);
        }
        failures.push(...rawLongFailures(report, roster, longCases, unlistedLongCases).map((failure) => ({ shard, ...failure })));
      } else failures.push({ suite: 'journey-long', shard, reason: 'missing result (setup, cancellation, timeout or runner failure)' });
    }
  }
  const names = new Set(files.map(({ file }) => file));
  const omitted = roster.filter(({ test }) => !names.has(test)).map(({ test }) => test);
  if (omitted.length || names.size !== files.length || names.size !== roster.length) {
    failures.push({ suite: 'slow-default', reason: 'shard reports do not cover the exact roster once', omitted });
  }
  if (long) for (const file of Object.keys(longCases ?? {})) if (longFiles.get(file) !== 1) {
    failures.push({ suite: 'journey-long', file, mechanic: mechanicOf(file, roster), reason: 'the expected file did not report exactly once' });
  }
  if (jobResult !== 'success' && !failures.length) failures.push({ suite: 'workflow', reason: `test jobs: ${jobResult || 'unknown'}` });
  for (const [file, names] of Object.entries(unlistedLongCases)) {
    const baseline = new Set(unlistedCases[file]);
    unlistedLongCases[file] = names.filter((name) => !baseline.has(name));
    if (!unlistedLongCases[file].length) delete unlistedLongCases[file];
  }
  return { files, failures, unlistedCases, unlistedLongCases };
}

function main() {
  const { SHARD_REPORTS, FULL_LONG, GITHUB_SHA, LAST_GREEN, LAST_LONG, JOB_RESULT, GITHUB_STEP_SUMMARY } = process.env;
  const fullLong = FULL_LONG === 'true';
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 << 20 }).trimEnd();
  const contract = JSON.parse(readFileSync('scripts/proof-cases.json', 'utf8'));
  const roster = nightlyRoster(readFileSync('scripts/slow-tests.tsv', 'utf8').split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#')).map((line) => {
      const [test, , paths, , mechanic] = line.split('\t');
      return { test, mechanic, watches: paths.split(' ') };
    }), contract);
  let changes = null;
  if (LAST_GREEN) {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', LAST_GREEN, GITHUB_SHA]);
      changes = {
        commits: git('log', '--first-parent', '--format=%H %s', `${LAST_GREEN}..${GITHUB_SHA}`).split('\n').filter(Boolean),
        files: git('diff', '--name-only', '--no-renames', '-z', LAST_GREEN, GITHUB_SHA).split('\0').filter(Boolean),
      };
    } catch { console.warn('Last green is not available as an ancestor; change attribution is unknown.'); }
  }
  let results;
  try {
    // Default shards check the whole slow roster. The separate long invocation only runs src/world/journey.
    const longCases = fullLong ? Object.fromEntries(Object.entries(fileCasePolicies(contract, { longSearch: true, nightlySeedRepeats: true }))
      .filter(([file]) => file.startsWith('src/world/journey/'))) : undefined;
    results = summarizeShards({ inputs: SHARD_REPORTS, shardCount: 4, long: fullLong, sha: GITHUB_SHA, roster, jobResult: JOB_RESULT, longCases });
  } catch (error) {
    results = { files: [], failures: [{ suite: 'workflow', reason: String(error.message ?? error) }] };
  }
  const { failures } = results;
  for (const failure of failures) {
    if (!failure.file) continue;
    const rows = roster.filter((row) => row.test === failure.file || (failure.mechanic && row.mechanic === failure.mechanic));
    const watches = rows.flatMap(({ test, watches }) => [test, ...watches]);
    failure.changedPaths = changes?.files.filter((path) => watches.some((watch) => path === watch || (watch.endsWith('/') && path.startsWith(watch)))) ?? null;
    failure.changedCommits = failure.changedPaths?.length
      ? git('log', '--first-parent', '--format=%H %s', `${LAST_GREEN}..${GITHUB_SHA}`, '--', ...failure.changedPaths).split('\n').filter(Boolean)
      : failure.changedPaths ? [] : null;
  }
  const outcome = failures.length ? 'failure' : 'success';
  const blockedMechanics = [...new Set(failures.flatMap(({ mechanic }) => mechanic ? [mechanic] : []))].sort();
  const unattributedFailure = failures.some(({ mechanic }) => !mechanic);
  writeReport('slow-verdict.json', {
    version: 1, sha: GITHUB_SHA, lastGreen: LAST_GREEN || null, outcome, fullLong,
    lastLong: LAST_LONG ? JSON.parse(LAST_LONG) : null, blockedMechanics, unattributedFailure, changes, ...results,
  });
  const slowest = results.files.filter(({ elapsedMs }) => Number.isFinite(elapsedMs) && elapsedMs > 0)
    .sort((a, b) => b.elapsedMs - a.elapsedMs || a.file.localeCompare(b.file)).slice(0, 30);
  const summary = [
    `### Slow proofs: ${outcome} at ${GITHUB_SHA}`, '',
    ...(failures.length ? failures.flatMap(({ suite, shard, file, mechanic, cases, reason, changedPaths, changedCommits }) => [
      `- ${suite}${shard ? ` shard ${shard}` : ''}${file ? ` — ${file} (${mechanic})` : ''}: ${cases?.length ? cases.join('; ') : reason}`,
      ...(file ? [changedPaths === null ? '  - Mechanic changes unknown.' : changedPaths.length
        ? `  - Changed watched files: ${changedPaths.map((name) => `\`${name}\``).join(', ')}${changedCommits.length ? ` (${changedCommits.map((commit) => commit.slice(0, 8)).join(', ')})` : ''}`
        : '  - No changed watched files; inspect the integration diff (shared change or unrelated failure).'] : []),
    ])
      : [`${results.files.length} roster files reported.`]),
    '', `Changes since last green (${LAST_GREEN || 'unknown'}):`, '',
    ...(changes ? [...changes.commits.map((commit) => `- ${commit}`), `- ${changes.files.length} changed paths in slow-verdict.json`] : ['- Unknown; no verifiable green ancestor.']),
    ...(slowest.length ? ['', '### Slowest files — default slow roster', '',
      ...slowest.map(({ file, elapsedMs }) => `- ${(elapsedMs / 1000).toFixed(2)} s — \`${file}\``)] : []),
    '', unlistedCaseSummary(results.unlistedCases ?? {}), unlistedCaseSummary(results.unlistedLongCases ?? {}, { long: true }),
  ].join('\n');
  console.log(summary);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (failures.length) process.exitCode = 1;
}

const entry = process.argv[1];
if (entry && existsSync(entry) && realpathSync(entry) === fileURLToPath(import.meta.url)) main();
