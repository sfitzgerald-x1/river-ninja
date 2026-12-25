// WHAT THE SHIPPED CODE TAKES FROM src/world. The public site does not build its level, it reads a file of it (prebuiltLevel.ts). What
// a build keeps beside the level (a WeakMap keyed by the level or by one of its parts, a list in a module) is not in that file, so
// whoever asks for it after loading gets nothing and falls back in silence: right in every test, wrong on the site. The file
// brings back the records in RESTORED and no others, so nothing the shipped code imports from src/world may read another one.
// (levelRecords.test.ts runs both levels and compares them; it is slow, this only reads the sources.)
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/** The records the file brings back (parsePrebuilt), as `file#name`. Add one here only together with the code that restores it. */
const RESTORED: readonly string[] = ['src/world/stretchRecord.ts#STRETCH_OF'];

/** THE LEVEL BUILDER: what the page must not download on an ordinary visit, which reads its level from a file. Only a late import
 *  (`await import(…)`, registry.ts chooseLevel) may lead here. What the renderer needs of a level's numbers stands in small files
 *  that import nothing heavy: stretchRecord.ts, valleyEdgeMask.ts, journey/watchV2On.ts, journey/mournersOn.ts. */
const BUILDER: readonly string[] = [
  'src/world/index.ts', 'src/world/stretch.ts', 'src/world/relief.ts', 'src/world/relief.draft.ts', 'src/world/riverValley.ts', 'src/world/landforms.ts', 'src/world/validate.ts',
  'src/world/ascent/index.ts', 'src/world/ascent/build.ts', 'src/world/ascent/journey.ts', 'src/world/journey/watchV2.ts', 'src/world/journey/forestHunt.ts', 'src/core/testLevel.ts',
];

/** Imports allowed to read records: the registry takes the level builders, to BUILD a level where there is no file for it (the
 *  dev server, another seed). Whatever they read, the same build has just written. */
const ALLOWED: Record<string, readonly string[]> = { 'src/game/registry.ts': ['buildAscent', 'buildJourney'] };

type Sources = Record<string, string>;
/** A name taken from another file; '*' = the whole module. */
interface Taken {
  from: string;
  name: string;
}
interface Module {
  ast: ts.SourceFile;
  /** top-level values by name */
  declared: Map<string, ts.Node>;
  imports: Map<string, Taken>;
  /** what `export { a as b }` (no `from`) and `export { a as b } from` give out */
  exported: Map<string, { from?: string; name: string }>;
  stars: string[];
  /** every value taken from another file, a worker's or a late import's too */
  taken: Taken[];
  /** the files imported at the top: what the browser downloads before this one may run */
  first: string[];
  /** imports whose file is not written out */
  unclear: string[];
}

/** Everything the game ships, by path from the root. A shipping file that imports one left out here fails as unreadable. */
const shipped = (): Sources => {
  const raw = import.meta.glob(
    ['/src/**/*.ts', '!/src/**/*.test.ts', '!/src/**/*.testkit.ts', '!/src/**/*.bench.ts', '!/src/poc/**', '!/src/game/prebuiltBuild.ts'],
    { query: '?raw', import: 'default', eager: true },
  ) as Sources;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.slice(1), v]));
};

const ASSET = /\.(css|json|webp|png|jpe?g|svg|glb|glsl|mp3|ogg|wav|woff2?)$/;
/** The source file `spec` names: null = a package or an asset (no code of ours), undefined = cannot tell. */
function fileOf(src: Sources, from: string, spec: string): string | null | undefined {
  if (!/^[./]/.test(spec)) return null;
  const path = spec.startsWith('/') ? [] : from.split('/').slice(0, -1);
  const bare = spec.replace(/\?.*$/, '');
  for (const part of bare.split('/')) {
    if (part === '..') path.pop();
    else if (part && part !== '.') path.push(part);
  }
  const p = path.join('/');
  return [p, `${p}.ts`, `${p}/index.ts`].find((f) => Object.hasOwn(src, f)) ?? (ASSET.test(bare) ? null : undefined);
}

function boundNames(n: ts.BindingName): string[] {
  if (ts.isIdentifier(n)) return [n.text];
  return n.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : boundNames(e.name)));
}

/** What a late import takes: the names in `const { a, b } = await import(…)` (a `.catch(…)` on it too), else the whole module. */
function lateNames(call: ts.CallExpression): string[] {
  let n: ts.Node = call;
  while (ts.isPropertyAccessExpression(n.parent) && n.parent.name.text === 'catch' && ts.isCallExpression(n.parent.parent)) n = n.parent.parent;
  const d = ts.isAwaitExpression(n.parent) ? n.parent.parent : undefined;
  if (!d || !ts.isVariableDeclaration(d) || !ts.isObjectBindingPattern(d.name)) return ['*'];
  const names = d.name.elements.map((e) => (e.dotDotDotToken ? undefined : (e.propertyName ?? e.name)));
  return names.every((x) => !!x && ts.isIdentifier(x)) ? names.map((x) => (x as ts.Identifier).text) : ['*'];
}

function parse(file: string, text: string): Module {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
  const m: Module = { ast, declared: new Map(), imports: new Map(), exported: new Map(), stars: [], taken: [], first: [], unclear: [] };
  for (const s of ast.statements) {
    if (ts.isImportDeclaration(s)) {
      const from = (s.moduleSpecifier as ts.StringLiteral).text;
      const c = s.importClause;
      if (c?.isTypeOnly) continue;
      const take = (local: string, name: string) => {
        m.imports.set(local, { from, name });
        m.taken.push({ from, name });
      };
      if (!c) m.taken.push({ from, name: '*' });
      if (c?.name) take(c.name.text, 'default');
      const named = c?.namedBindings;
      if (named && ts.isNamespaceImport(named)) take(named.name.text, '*');
      else if (named) for (const e of named.elements) if (!e.isTypeOnly) take(e.name.text, (e.propertyName ?? e.name).text);
    } else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) continue;
      const from = s.moduleSpecifier && (s.moduleSpecifier as ts.StringLiteral).text;
      const give = (as: string, name: string) => {
        m.exported.set(as, { from, name });
        if (from !== undefined) m.taken.push({ from, name });
      };
      if (!s.exportClause) {
        m.stars.push(from!);
        m.taken.push({ from: from!, name: '*' });
      } else if (ts.isNamespaceExport(s.exportClause)) give(s.exportClause.name.text, '*');
      else for (const e of s.exportClause.elements) if (!e.isTypeOnly) give(e.name.text, (e.propertyName ?? e.name).text);
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) for (const n of boundNames(d.name)) m.declared.set(n, d);
    } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) {
      // (an overload has no body: the last declaration, the one with it, stays)
      m.declared.set(s.name.text, s);
    }
  }
  m.first = m.taken.map((t) => t.from);
  if (/\bimport\s*\(|\bimport\.meta\.(url|glob)/.test(text)) {
    const late = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const a = n.arguments[0];
        if (a && ts.isStringLiteralLike(a)) for (const name of lateNames(n)) m.taken.push({ from: a.text, name });
        else m.unclear.push(n.getText(ast));
      } else if (ts.isNewExpression(n) && n.expression.getText(ast) === 'URL' && n.arguments?.[1]?.getText(ast) === 'import.meta.url') {
        const a = n.arguments[0];
        if (!ts.isStringLiteralLike(a)) m.unclear.push(n.getText(ast));
        else if (/\.[jt]s$/.test(a.text)) m.taken.push({ from: a.text, name: '*' }); // a worker
      } else if (ts.isPropertyAccessExpression(n) && n.getText(ast) === 'import.meta.glob') m.unclear.push('import.meta.glob');
      ts.forEachChild(n, late);
    };
    late(ast);
  }
  return m;
}

/** A top-level value that is empty or open until somebody fills it: a `let`, an empty list, map or object. */
function filledLater(n: ts.Node): boolean {
  if (!ts.isVariableDeclaration(n)) return false;
  if (!(ts.getCombinedNodeFlags(n) & ts.NodeFlags.Const)) return true;
  let v = n.initializer;
  while (v && (ts.isAsExpression(v) || ts.isSatisfiesExpression(v) || ts.isParenthesizedExpression(v))) v = v.expression;
  if (!v) return true;
  if (ts.isArrayLiteralExpression(v)) return !v.elements.length;
  if (ts.isObjectLiteralExpression(v)) return !v.properties.length;
  return ts.isNewExpression(v) && /^(Map|Set)$/.test(v.expression.getText()) && !v.arguments?.length;
}

/**
 * Follow every value import from `main.ts` on, as far as src/world, and there every name an imported value uses, through
 * all of src/world. A name counts wherever it is written (one that a parameter hides too): rather one alarm too many. What cannot
 * be told is a problem as well.
 */
function readByImports(src: Sources, allowed: Record<string, readonly string[]> = {}) {
  const modules = new Map<string, Module>();
  const moduleOf = (file: string): Module => {
    let m = modules.get(file);
    if (!m) modules.set(file, (m = parse(file, src[file])));
    return m;
  };
  const inWorld = (file: string) => file.startsWith('src/world/');
  /** where the value `name`, as `file` exports it, is written */
  const find = (file: string, name: string, tried = new Set<string>()): { file: string; name: string } | null => {
    if (tried.has(`${file}#${name}`)) return null;
    tried.add(`${file}#${name}`);
    const m = moduleOf(file);
    const on = (t: Taken) => {
      const f = fileOf(src, file, t.from);
      return f ? find(f, t.name, tried) : null;
    };
    const out = m.exported.get(name);
    if (out?.from !== undefined) return on({ from: out.from, name: out.name });
    const local = out?.name ?? name;
    if (m.declared.has(local)) return { file, name: local };
    const imported = out && m.imports.get(local);
    if (imported) return on(imported);
    for (const from of m.stars) {
      const hit = on({ from, name });
      if (hit) return hit;
    }
    return null;
  };

  const restored = new Set<string>();
  const recordsBehind = (file: string, name: string): string[] => {
    const found: string[] = [];
    const seen = new Set<string>();
    const follow = (f: string, n: string): void => {
      if (n === '*') return void found.push(`takes all of ${f}, so it cannot be told what it reads: import the names`);
      const at = find(f, n);
      if (!at) return void found.push(`cannot find ${n} in ${f}, so it cannot be told what it reads`);
      if (inWorld(at.file)) visit(at.file, at.name);
    };
    const visit = (f: string, n: string): void => {
      const id = `${f}#${n}`;
      if (seen.has(id)) return;
      seen.add(id);
      if (RESTORED.includes(id)) return void restored.add(id);
      const m = moduleOf(f);
      const top = m.declared.get(n)!;
      const { line } = m.ast.getLineAndCharacterOfPosition(top.getStart(m.ast));
      const where = `${n} (${f}:${line + 1})`;
      if (filledLater(top)) found.push(`reads ${where}, which a build fills and the prebuilt file does not carry`);
      const walk = (x: ts.Node): void => {
        if (ts.isHeritageClause(x) && x.token === ts.SyntaxKind.ImplementsKeyword) return;
        if (ts.isExpressionWithTypeArguments(x)) return walk(x.expression); // (`extends Base` is a value, though it counts as a type)
        if (ts.isTypeNode(x) || ts.isMetaProperty(x)) return;
        if (ts.isPropertyAccessExpression(x)) return walk(x.expression);
        if (ts.isCallExpression(x) && x.expression.kind === ts.SyntaxKind.ImportKeyword)
          found.push(`loads a module in ${where}, so it cannot be told what it reads`);
        if (!ts.isIdentifier(x)) return void ts.forEachChild(x, walk);
        const p = x.parent;
        // the name of a member is no use of a value
        const member = ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isAccessor(p) || ts.isEnumMember(p);
        if (member && p.name === x) return;
        if (ts.isBindingElement(p) && p.propertyName === x) return;
        const imported = m.imports.get(x.text);
        if (m.declared.has(x.text)) visit(f, x.text);
        else if (imported) {
          const from = fileOf(src, f, imported.from);
          if (from === undefined) found.push(`uses ${x.text} from ${imported.from} in ${where}: no such source file`);
          else if (from && inWorld(from)) follow(from, imported.name);
        } else if (x.text === 'WeakMap' || x.text === 'WeakSet') found.push(`reads ${where}, a ${x.text} the prebuilt file does not carry`);
      };
      walk(top);
    };
    follow(file, name);
    return [...new Set(found)];
  };

  const problems: string[] = [];
  const reached = new Set(['src/game/main.ts']);
  // (a Set hands out what is added while it is walked)
  for (const file of reached) {
    const m = moduleOf(file);
    for (const u of m.unclear) problems.push(`${file}: cannot tell what ${u} loads`);
    for (const { from, name } of m.taken) {
      const target = fileOf(src, file, from);
      if (target === null) continue;
      if (target === undefined) problems.push(`${file} imports ${name} from ${from}: no such source file`);
      else if (!inWorld(target)) reached.add(target);
      else if (!allowed[file]?.includes(name))
        for (const why of recordsBehind(target, name)) problems.push(`${file} imports ${name} from ${target}: it ${why}`);
    }
  }
  return { problems, reached, restored };
}

/** Every file of `builder` that the page downloads before main.ts may run, with the way to it. */
function builderAtStart(src: Sources, builder: readonly string[]): string[] {
  const way = new Map<string, string>([['src/game/main.ts', 'src/game/main.ts']]);
  for (const [file, path] of way)
    for (const spec of parse(file, src[file]).first) {
      const f = fileOf(src, file, spec);
      if (f && !way.has(f)) way.set(f, `${path} > ${f}`);
    }
  return builder.flatMap((f) => way.get(f) ?? []);
}

describe('what the shipped code takes from src/world', () => {
  it('the level builder is no part of what every visit downloads', () => {
    const src = shipped();
    for (const f of BUILDER) expect(Object.hasOwn(src, f), `${f} has moved: name its new place in BUILDER`).toBe(true);
    expect(builderAtStart(src, BUILDER), 'import it late, or move the few lines needed into a file of their own').toEqual([]);
  }, 30_000);

  it('PROOF: finds the builder behind two modules, and lets a late import or a type pass', () => {
    const start = (hall: string) => builderAtStart({
      'src/game/main.ts': "import '../render/hall';",
      'src/render/hall.ts': hall,
      'src/world/small.ts': "export * from './relief';",
      'src/world/relief.ts': 'export const A = 1;\nexport type B = number;',
    }, ['src/world/relief.ts']);
    expect(start("import { A } from '../world/small';\nexport const y = A;")).toEqual(['src/game/main.ts > src/render/hall.ts > src/world/small.ts > src/world/relief.ts']);
    expect(start("import type { B } from '../world/small';\nexport const y = async () => (await import('../world/relief')).A as B;")).toEqual([]);
  });

  it('reads no record of a build but the restored ones', () => {
    const { problems, reached, restored } = readByImports(shipped(), ALLOWED);
    expect(problems, 'on the public site such a record is empty: carry the value in the Level or in the prebuilt file').toEqual([]);
    // (it did look: the one known reader is among the files, and every restored record is met)
    for (const f of ['render/world/crest', 'game/registry', 'game/prebuiltLevel', 'mechanics/phantom/phantom', 'ui/index', 'core/physics'])
      expect([...reached]).toContain(`src/${f}.ts`);
    expect([...restored]).toEqual(RESTORED);
  }, 30_000);

  it('PROOF: finds a made-up record behind two modules, and names what it cannot read', () => {
    const lift: Sources = {
      'src/world/index.ts': "export * from './lift';\nexport { WIDTH as HALL_WIDTH } from './sizes';",
      'src/world/sizes.ts': 'export const WIDTH = 4;',
      'src/world/lift.ts': `import { LIFT_OF } from './records';
        const read = (l: object) => LIFT_OF.get(l);
        export const liftOf = (l: object) => read(l) ?? 0;
        export interface Lift { dy: number }`,
      'src/world/records.ts': `// a comment
        export const LIFT_OF = new WeakMap<object, number>();
        export const BY_NAME: Record<string, number> = {};
        export const byName = (n: string) => BY_NAME[n];`,
    };
    const main = { 'src/game/main.ts': "import '../render/hall';" };
    const found = (hall: string) => readByImports({ ...lift, ...main, 'src/render/hall.ts': hall }).problems;
    expect(found("import { HALL_WIDTH, type Lift } from '../world';\nexport const w = (l: Lift) => l.dy + HALL_WIDTH;")).toEqual([]);
    expect(found("import { HALL_WIDTH, liftOf } from '../world';\nexport const y = (l: object) => liftOf(l) + HALL_WIDTH;")).toEqual([
      'src/render/hall.ts imports liftOf from src/world/index.ts: it reads LIFT_OF (src/world/records.ts:2), a WeakMap the prebuilt file does not carry',
    ]);
    // a list kept by name is lost just the same
    const byName = found("import { byName } from '../world/records';\nexport const y = byName('hall');");
    expect(byName).toEqual([expect.stringContaining('reads BY_NAME (src/world/records.ts:3)')]);
    // never silent about what it cannot tell
    expect(found("import * as world from '../world';\nexport const y = world;")).toEqual([expect.stringContaining('cannot be told')]);
    expect(found("import { gone } from '../world';\nexport const y = gone;")).toEqual([expect.stringContaining('cannot find gone')]);
    expect(found("import { x } from '../world/nowhere';\nexport const y = x;")).toEqual([expect.stringContaining('no such source file')]);
    // a late import is read by its names, and as the whole module when they are not written out
    expect(found("export const y = async () => { const { HALL_WIDTH: w } = await import('../world').catch(() => { throw 1; }); return w; };")).toEqual([]);
    expect(found("export const y = async () => { const { liftOf } = await import('../world'); return liftOf; };")).toEqual([expect.stringContaining('reads LIFT_OF')]);
    expect(found("export const y = async () => (await import('../world')).HALL_WIDTH;")).toEqual([expect.stringContaining('cannot be told')]);
    expect(found('export const y = (f: string) => import(f);')).toEqual([expect.stringContaining('cannot tell')]);
  });
});
