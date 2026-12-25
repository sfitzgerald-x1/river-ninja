// The PR fast lane uses paths from the pinned merge, not the event's stale base or a working-tree glob.
import { readFileSync } from 'node:fs';
import { matchesGlob, posix } from 'node:path';
import ts from 'typescript';

const source = (file) => /^src\/.*\.[cm]?[jt]sx?$/.test(file);
const globalInput = /^(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|\.npmrc|(?:tsconfig|vite\.config|vitest\.config)[^/]*|patches\/)/;
const local = (file, name) => name.startsWith('.') ? posix.normalize(posix.join(posix.dirname(file), name))
  : name.startsWith('/') ? name.slice(1) : undefined;

function addImport(paths, file, name) {
  const path = local(file, name.split(/[?#]/, 1)[0]);
  if (!path) return;
  paths.add(path);
  // TS permits .js import spelling for .ts files, and bundler mode permits extensionless/index imports.
  const stem = path.replace(/\.[cm]?jsx?$/, '');
  for (const extension of ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json']) {
    paths.add(stem + extension);
    if (stem === path) paths.add(`${path}/index${extension}`);
  }
}

const unwrap = (node) => {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node))) node = node.expression;
  return node;
};
const literal = (node) => {
  node = unwrap(node);
  if (node && ts.isStringLiteralLike(node)) return node.text;
  if (node && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = literal(node.left);
    const right = literal(node.right);
    if (left !== undefined && right !== undefined) return left + right;
  }
};

function imports(file, text) {
  const exact = new Set();
  const globs = [];
  const add = (name) => addImport(exact, file, name);
  for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) add(fileName);
  // Vite globs (including negative patterns), raw imports and local asset URLs are not all static TS imports.
  if (/import\s*[.(]|new\s+URL/.test(text)) {
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const assetUrls = [];
    const variables = new Map();
    const visit = (node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
        const name = node.name.text;
        variables.set(name, variables.has(name) || !(node.parent.flags & ts.NodeFlags.Const) ? undefined : unwrap(node.initializer));
      }
      if (ts.isCallExpression(node)) {
        const expr = node.expression;
        const arg = node.arguments[0];
        if (expr.kind === ts.SyntaxKind.ImportKeyword) {
          const name = literal(arg);
          if (name !== undefined) add(name);
        } else if (ts.isPropertyAccessExpression(expr) && expr.name.text === 'glob' && expr.expression.getText(ast) === 'import.meta') {
          const patterns = (arg && ts.isArrayLiteralExpression(arg) ? [...arg.elements] : [arg]).map(literal);
          if (patterns.every((p) => p !== undefined)) globs.push(patterns.map((pattern) => {
            const exclude = pattern.startsWith('!');
            const path = local(file, exclude ? pattern.slice(1) : pattern);
            return path && { path, exclude };
          }).filter(Boolean));
        }
      } else if (ts.isNewExpression(node) && node.expression.getText(ast) === 'URL'
        && node.arguments?.[1]?.getText(ast) === 'import.meta.url') {
        assetUrls.push(unwrap(node.arguments[0]));
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    for (const arg of assetUrls) {
      const value = arg && ts.isIdentifier(arg) ? variables.get(arg.text) : arg;
      const name = literal(value);
      const path = name === undefined ? undefined : local(file, name);
      if (path?.endsWith('/')) globs.push([{ path: `${path}**` }]);
      else if (name !== undefined) add(name);
      else if (value && ts.isTemplateExpression(value) && value.head.text.endsWith('/') && local(file, value.head.text)) {
        globs.push([{ path: `${local(file, value.head.text)}**` }]);
      }
    }
    // Some render tests read GLBs through fs.readFile instead of a module import.
    if (/['"`]public(?:[/('"`])/.test(text)) globs.push([{ path: 'public/**' }]);
  }
  // Imports with an unresolvable expression don't establish a direct edge. Hourly still runs all fast files.
  return { exact, globs };
}

// A type dependency can make a direct test relevant, but cannot build a level.
function runtimeImports(file, text) {
  const paths = new Set();
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const onlyTypes = (bindings) => bindings?.elements?.length && bindings.elements.every((binding) => binding.isTypeOnly);
  const visit = (node) => {
    let request;
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (!clause?.isTypeOnly && (clause?.name || !onlyTypes(clause?.namedBindings))) request = node.moduleSpecifier;
    } else if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly && !onlyTypes(node.exportClause)) request = node.moduleSpecifier;
    } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
      request = node.moduleReference.expression;
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) request = node.arguments[0];
    const name = literal(request);
    if (name !== undefined) addImport(paths, file, name);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return paths;
}

const levelBuilders = new Set([
  'src/world/ascent/build.ts',
  'src/world/ascent/journey.ts',
  'src/world/riverValley.ts',
]);
// The Watch's seed-1 gallery, deck roster and guard alarm all read the finished map (#1010).
const watchMapInputs = [
  'src/world/journey/watchV2On.ts', 'src/world/journey/watchV2.ts',
  'src/world/journey/watchV2Fight.ts', 'src/world/journey/watchV2Woods.ts',
  'src/world/watchCrags.ts', 'src/world/relief.ts',
  'src/world/journey/leg4.ts', 'src/world/ascent/journey.ts',
];
const isWorld = (file) => file.startsWith('src/world/');
// The survey checks every garrison, including new rosters and placement changes that can keep a body awake.
const garrisonMapInput = (file) => isWorld(file) && (source(file) || file.endsWith('.json'))
  && file !== 'src/world/bodySurvey.ts' // test-only standability survey
  && !/(?:^|[/.])(?:test|spec|testkit|fixtures|testing|measure|bench)(?:[/.]|$)/.test(file);
const mechanicsPaths = (groups) => Object.entries(groups)
  .flatMap(([dir, names]) => names.map((name) => `src/mechanics/${dir}/${name}.ts`));
const battleSleepInputs = [
  'src/core/contract.ts', 'src/core/physics.ts', 'src/core/sim.ts', 'src/game/battles.ts', 'src/game/registry.ts',
  ...mechanicsPaths({
    enemies: ['battle', 'cutOff', 'index', 'squad', 'steer'],
    shared: ['arrival', 'battle', 'battleOverlook', 'damage', 'enemy', 'kinematics', 'lastLook', 'perception',
      'rest', 'separation', 'shrineQuiet', 'tuning', 'turn'],
  }),
];
const mournerActors = mechanicsPaths({
  heavy: ['index', 'heavy', 'ambush'], phantom: ['index', 'phantom', 'appear', 'hunt', 'huntController'],
  sorcerer: ['index', 'sorcerer'], wanderer: ['index', 'wanderer'], wisp: ['index', 'battleWisp', 'wraith', 'wisp'],
});
// Cross-folder proofs audited from actual missed PR failures. These select named
// proofs, not their directory or every test behind a helper or factory barrel.
const proofWatches = new Map([
  ['src/mechanics/phantom/loneguard.test.ts', [...watchMapInputs, 'src/world/journey/leg3.ts']], // the two Phantom posts
  ['src/mechanics/sorcerer/highFloor.test.ts', watchMapInputs],
  ['src/mechanics/sorcerer/watchGallery.test.ts', watchMapInputs],
  ['src/game/sakuraFence.test.ts', ['src/world/journey/sakura*.ts', 'src/world/sakuraGround.ts', 'src/world/sakuraBank.ts']], // first-post wall run and run–leap–strike (#821)
  // The camp row builds a real Archer; the Phantom fixture's world imports mask the direct check (#895).
  ['src/mechanics/phantom/pursuearea.test.ts', ['src/mechanics/archer/archer.ts', 'src/mechanics/archer/index.ts']],
  ['src/mechanics/boss/reviewer/resume3Review.test.ts', [
    // resume2Rig builds real Phantom, Heavy, Hollow Ronin, Master and legacy Shogun actors (#894).
    ...mechanicsPaths({
      phantom: ['index', 'phantom', 'appear', 'hunt', 'huntController'],
      heavy: ['index', 'heavy', 'ambush'],
      ronin: ['index', 'ronin', 'blink'],
      boss: ['index', 'shogun', 'attacks', 'groundTells', 'master/index', 'master/master', 'master/echo',
        'shared/boundsmemo', 'shared/doorline', 'shared/liveIds', 'shared/runledger', 'shared/stepguard'],
      // Hit admission, asserted squad ownership, and Ronin's ghost teardown.
      shared: ['leashStretch'],
      enemies: ['index', 'squad'],
      wisp: ['index', 'wisp'],
    }),
  ]],
  ['src/mechanics/shared/garrisonSleep.test.ts', [
    garrisonMapInput, ...battleSleepInputs, ...mournerActors, 'src/game/mapEdition.ts',
    ...mechanicsPaths({
      archer: ['index', 'archer'], bandit: ['index', 'bandit', 'king'], berserker: ['index', 'berserker'],
      boss: ['index', 'shogun', 'master/index', 'master/master'], empress: ['index', 'empress'], enemies: ['ninja'],
      ronin: ['index', 'ronin'], sorceress: ['index', 'sorceress'],
    }),
  ]],
  // The real Phantom must not go back to sleep after an unnoticed visit to the mourners' battle ground.
  ['src/mechanics/phantom/battleRest.test.ts', [
    ...battleSleepInputs, ...mournerActors,
    'src/world/ascent/journey.ts', 'src/world/relief.ts', 'src/world/stretch.ts',
    'src/world/journey/leg4.ts', 'src/world/journey/forestHunt.ts', 'src/world/journey/heartWell.ts',
    'src/world/journey/mourners.ts', 'src/world/journey/mournersOn.ts', 'src/world/journey/postStretch.ts',
  ]],
]);
const worldArea = (file) => {
  if (!isWorld(file)) return undefined;
  if (file.startsWith('src/world/journey/palace/') || /^(?:palace|winter)/.test(posix.basename(file))) return 'palace';
  const name = posix.basename(file);
  if (/^sakura/.test(name)) return 'sakura';
  if (/^summer/.test(name)) return 'summer';
  if (/^(?:autumn|den|empress)/.test(name)) return 'autumn';
};
const worldDiagnostics = new Set([
  'src/world/journey/waystationViews.test.ts',
  'src/world/journey/checkpointRoom.test.ts', // whole-journey checkpoint and debug-start inventory
]);
const isWorldDiagnostic = (file) => isWorld(file) && (worldDiagnostics.has(file) || file.endsWith('.measure.test.ts') || /\.finished\.s[23]\.test\.ts$/.test(file));
const matchesImport = ({ exact, globs }, file) => exact.has(file) || globs.some((patterns) =>
  patterns.some(({ path, exclude }) => !exclude && matchesGlob(file, path))
  && !patterns.some(({ path, exclude }) => exclude && matchesGlob(file, path)));

// Resolve direct test imports. The only graph traversal is to recognize a test
// that reaches a full-world builder through a fixture, not to select importers.
export function selectAffectedFast(tests, changed, files, read = (file) => readFileSync(file, 'utf8')) {
  const inputs = changed.filter((file) => !/\.(?:md|txt)$/.test(file));
  const touched = new Set(inputs);
  const crossFolderProofs = new Set();
  for (const [test, watches] of proofWatches) {
    if (!touched.has(test) && !inputs.some((file) => !file.endsWith('.test.ts')
      && watches.some((watch) => typeof watch === 'function' ? watch(file) : matchesGlob(file, watch)))) continue;
    if (!tests.includes(test)) throw new Error(`missing watched fast proof: ${test}`);
    crossFolderProofs.add(test);
  }
  if (changed.some((file) => globalInput.test(file))) return [...tests];
  const sourceFiles = new Set(files.filter(source));
  const directInputs = inputs.filter((file) => !isWorld(file));
  const dirs = Map.groupBy(inputs.filter((file) => file.startsWith('src/')), posix.dirname);
  const parsed = new Map();
  const deps = (file) => {
    if (!parsed.has(file)) parsed.set(file, imports(file, read(file)));
    return parsed.get(file);
  };
  const runtime = new Map();
  function usesWholeLevel(test) {
    const seen = new Set([test]);
    for (const file of seen) {
      if (levelBuilders.has(file)) return true;
      if (!runtime.has(file)) runtime.set(file, runtimeImports(file, read(file)));
      for (const path of runtime.get(file)) if (sourceFiles.has(path)) seen.add(path);
    }
    return false;
  }
  return tests.filter((test) => {
    if (touched.has(test) || crossFolderProofs.has(test)) return true;
    const siblings = dirs.get(posix.dirname(test));
    if (siblings?.length) {
      if (!isWorld(test)) return true;
      const area = worldArea(test);
      if (!isWorldDiagnostic(test) && siblings.some((file) => !area || !worldArea(file) || area === worldArea(file))) return true;
    }
    return directInputs.some((file) => matchesImport(deps(test), file)) && !usesWholeLevel(test);
  });
}
