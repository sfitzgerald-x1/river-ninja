// The PR fast lane uses paths from the pinned merge, not the event's stale base or a working-tree glob.
import { readFileSync } from 'node:fs';
import { matchesGlob, posix } from 'node:path';
import ts from 'typescript';

const source = (file) => /^src\/.*\.[cm]?[jt]sx?$/.test(file);
const globalInput = /^(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|\.npmrc|(?:tsconfig|vite\.config|vitest\.config)[^/]*|patches\/)/;
const local = (file, name) => name.startsWith('.') ? posix.normalize(posix.join(posix.dirname(file), name))
  : name.startsWith('/') ? name.slice(1) : undefined;

function imports(file, text) {
  const exact = new Set();
  const globs = [];
  let computed = false;
  const add = (name) => {
    const path = local(file, name.split(/[?#]/, 1)[0]);
    if (!path) return;
    exact.add(path);
    // TS permits .js import spelling for .ts files, and bundler mode permits extensionless/index imports.
    const stem = path.replace(/\.[cm]?jsx?$/, '');
    for (const extension of ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json']) {
      exact.add(stem + extension);
      if (stem === path) exact.add(`${path}/index${extension}`);
    }
  };
  for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) add(fileName);
  // Vite globs (including negative patterns), raw imports and local asset URLs are not all static TS imports.
  if (/import\s*[.(]|new\s+URL/.test(text)) {
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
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
          if (name === undefined) computed = true;
          else add(name);
        } else if (ts.isPropertyAccessExpression(expr) && expr.name.text === 'glob' && expr.expression.getText(ast) === 'import.meta') {
          const patterns = (arg && ts.isArrayLiteralExpression(arg) ? [...arg.elements] : [arg]).map(literal);
          if (patterns.some((p) => p === undefined)) computed = true;
          else globs.push(patterns.map((pattern) => {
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
      } else computed = true;
    }
    // Some render tests read GLBs through fs.readFile instead of a module import.
    if (/['"`]public(?:[/('"`])/.test(text)) globs.push([{ path: 'public/**' }]);
  }
  return { exact, globs, computed };
}

export function selectAffectedFast(tests, changed, files, read = (file) => readFileSync(file, 'utf8')) {
  if (changed.some((file) => globalInput.test(file))) return [...tests];
  const inputs = changed.filter((file) => !/\.(?:md|txt)$/.test(file));
  const targets = new Set([...files, ...inputs]); // retain deleted/renamed paths for matching old imports and globs
  const reverse = new Map();
  const link = (target, importer) => {
    if (!targets.has(target)) return;
    if (!reverse.has(target)) reverse.set(target, new Set());
    reverse.get(target).add(importer);
  };
  const dirs = new Set(inputs.filter((file) => file.startsWith('src/')).map(posix.dirname));
  if (!inputs.length) return [];
  for (const file of files.filter(source)) {
    const { exact, globs, computed } = imports(file, read(file));
    for (const target of exact) link(target, file);
    if (globs.length || computed) for (const target of targets) {
      if ((computed && inputs.includes(target)) || globs.some((patterns) =>
        patterns.some(({ path, exclude }) => !exclude && matchesGlob(target, path))
        && !patterns.some(({ path, exclude }) => exclude && matchesGlob(target, path)))) link(target, file);
    }
  }
  const visited = new Set(inputs);
  for (const file of visited) for (const importer of reverse.get(file) ?? []) {
    visited.add(importer);
    dirs.add(posix.dirname(importer));
  }
  return tests.filter((test) => dirs.has(posix.dirname(test)));
}
