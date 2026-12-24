import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PROOFS = new URL('./map-edition-proofs.json', import.meta.url);
const EDITION = /^src\/game\/mapRosters\/edition[^/]*\.json$/;
const TEST_FILE = /^src\/[\w./-]+\.test\.ts$/;
const DEFAULT_CASES = /^(?!.*(?:\bseed\s+(?:[2-9][0-9]*|1[0-9]+)\b|\(19 repeat trials\)|twenty fights each|(?:^|[ >])20 fights of a minute)).*$/;

export function validateMapEditionProofs({ shards, cases }) {
  if (!Array.isArray(shards) || shards.length !== 10 || !shards.every((shard) => Array.isArray(shard) && shard.length)) {
    throw new Error('map edition needs ten nonempty shards');
  }
  const files = shards.flat();
  if (files.length !== 37 || new Set(files).size !== files.length || !files.every((f) => typeof f === 'string' && TEST_FILE.test(f))) {
    throw new Error('map edition needs 37 distinct test files');
  }
  if (!cases || typeof cases !== 'object' || Array.isArray(cases) || Object.keys(cases).length !== 9
      || !Object.entries(cases).every(([f, names]) => files.includes(f) && Array.isArray(names) && names.length
        && new Set(names).size === names.length && names.every((n) => typeof n === 'string' && n.trim() === n && n.length))) {
    throw new Error('map edition needs nine nonempty exact case slices for selected files');
  }
  return { shards, cases };
}

export const readMapEditionProofs = () => validateMapEditionProofs(JSON.parse(readFileSync(PROOFS, 'utf8')));

export function planMapEdition(cwd = ROOT) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const parents = git('rev-list', '--parents', '-1', 'HEAD').trim().split(' ');
  if (parents.length !== 3) throw new Error('map edition planning requires the two-parent pinned PR merge');
  // First parent is the exact main tested by the other groups. Compare trees, not branch history.
  // New paths count even when Git might heuristically match a rename or copy to another path.
  const added = git('diff', '--no-renames', '--diff-filter=A', '--name-only', '-z', 'HEAD^1', 'HEAD', '--',
    ':(glob)src/game/mapRosters/edition*.json').split('\0').filter((f) => EDITION.test(f));
  return added.length ? readMapEditionProofs().shards.map((_, i) => i + 1) : [];
}

const specPath = (spec, root) => relative(root, spec.moduleId).replaceAll('\\', '/');

export function pickMapEditionSpecs(specs, files, exactCases, root) {
  const inventory = Map.groupBy(specs, (spec) => specPath(spec, root));
  return files.map((file) => {
    const discovered = inventory.get(file) ?? [];
    if (discovered.length !== 1) throw new Error(`${file}: expected one Vitest specification, found ${discovered.length}`);
    const [spec] = discovered;
    if (Object.hasOwn(exactCases, file)) spec.testNames = exactCases[file];
    else spec.testNamePattern = DEFAULT_CASES;
    return spec;
  });
}

export function mapEditionCaseProblems(cases, required) {
  const problems = [];
  const ran = cases.filter(({ state }) => state === 'passed' || state === 'failed');
  if (!ran.length) problems.push('no test ran');
  if (required) {
    for (const name of required) {
      const matches = cases.filter((row) => row.name === name);
      if (matches.length !== 1 || matches[0].state !== 'passed') {
        problems.push(`expected required case to pass: ${name} (${matches.map((row) => row.state).join(', ') || 'missing'})`);
      }
    }
  } else {
    for (const { name, state } of cases) {
      if (DEFAULT_CASES.test(name) && state !== 'passed') problems.push(`expected eligible case to pass: ${name} (${state})`);
    }
  }
  for (const { name } of ran) {
    if (required ? !required.includes(name) : !DEFAULT_CASES.test(name)) problems.push(`outside the case filter: ${name}`);
  }
  return problems;
}

async function runMapEdition(shard) {
  const { shards, cases: exactCases } = readMapEditionProofs();
  const files = shards[Number(shard) - 1];
  if (!/^(?:[1-9]|10)$/.test(shard) || !files) throw new Error('expected map edition shard 1–10');
  process.chdir(ROOT); // Vite config resolves its paths from the current folder.
  // Use the short default form; keep fixture counts and case names independent of local diagnostic knobs.
  process.env.SEEDS = '1';
  for (const key of ['JOURNEY_LONG', 'PALACE_GATE_SEARCH', 'CHASES', 'CHASE_FREE', 'FIGHTS', 'FIGHT_FROM', 'GATE_TRIES', 'SHOGUN_ROWS']) {
    delete process.env[key];
  }
  process.env.TEST = process.env.VITEST = 'true';
  process.env.NODE_ENV ??= 'test';
  const { createVitest } = await import('vitest/node');
  const vitest = await createVitest({ watch: false, configLoader: 'native', maxWorkers: 1 },
    { cacheDir: resolve(ROOT, '.vite/map-edition') });
  try {
    const specs = pickMapEditionSpecs(await vitest.globTestSpecifications(), files, exactCases, vitest.config.root);
    await vitest.standalone();
    const { unhandledErrors } = await vitest.runTestSpecifications(specs);
    const problems = unhandledErrors.length ? [`${unhandledErrors.length} unhandled error(s)`] : [];
    for (const spec of specs) {
      const file = specPath(spec, vitest.config.root);
      const module = spec.testModule;
      if (!module?.ok()) problems.push(`${file}: ${module?.state() ?? 'no result was reported'}`);
      const cases = [...(module?.children.allTests() ?? [])].map((test) => ({ name: test.fullName, state: test.result().state }));
      for (const problem of mapEditionCaseProblems(cases, exactCases[file])) problems.push(`${file}: ${problem}`);
    }
    if (problems.length) throw new Error(problems.join('\n'));
  } catch (error) {
    // Vitest may force process.exit() on teardown timeout. Publish the verdict before shutdown.
    fail(error);
  } finally {
    await vitest.exit();
  }
}

function fail(error) {
  console.error(`[map edition] ${error.message}`);
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [command, shard, ...rest] = process.argv.slice(2);
  try {
    if (command === 'plan' && shard === undefined) console.log(JSON.stringify(planMapEdition()));
    else if (command === 'run' && !rest.length) await runMapEdition(shard);
    else throw new Error('expected map-edition.mjs plan or map-edition.mjs run <shard>');
  } catch (error) {
    fail(error);
  }
}
