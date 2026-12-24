// ONE FILE PER SWITCH. Two level changes that each add a line to the same list meet in a merge conflict; two that each add a file do not.
//
//   node scripts/split-switches.mjs [--dry-run]
//
//   src/world/palaceOff.test.ts   `LATER`       -> src/world/later/<NAME>.ts
//   src/world/lateHooks.test.ts   `EDITS`       -> src/world/lateHooks/<slug>.ts (the array is then `HOOKS`)
//   src/world/relief.ts           `LATE_EDITS`  -> one entry per line, in the same order
//
// Safe to run again: a test that is already converted keeps its files and only has its count guard raised to the number of files. After a merge
// that brings the inline list back, the list is split again and the files that are not in it stay. Everything is worked out and checked in
// memory first: on any pattern it does not know the script stops with an error and writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORLD = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'src', 'world');
const DRY = process.argv.includes('--dry-run');
const KIT = 'switchRows.testkit.ts';

/** what will be written: path under src/world -> content */
const writes = new Map();
const warnings = [];

function fail(message) {
  throw new Error(message);
}
const exists = (rel) => fs.existsSync(path.join(WORLD, rel));
function read(rel) {
  if (!exists(rel)) fail(`src/world/${rel} is missing`);
  const src = fs.readFileSync(path.join(WORLD, rel), 'utf8').replace(/\r\n/g, '\n');
  if (/^(<{7}|>{7}|\|{7})( |$)|^={7}$/m.test(src)) fail(`src/world/${rel} still has merge conflict markers`);
  return src;
}
const lineOf = (src, at) => src.slice(0, at).split('\n').length;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------------------------------------------- reading TypeScript

const BEFORE_REGEX = '(,=:[!&|?{;+-*%~^<>';
const WORDS_BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'void', 'delete', 'throw', 'new', 'await', 'yield']);
const CLOSES = { ')': '(', ']': '[', '}': '{' };

/** `mask`: the source at the same offsets, with comments blanked and the insides of strings, templates and regexes filled with `_`, so that
 *  brackets, commas and identifiers found in it are code. `comments`: where the comments stand. */
function lex(src, from = 0, stopAtSemicolon = false) {
  const out = [];
  const comments = [];
  const stack = []; // open brackets; '`' is a template's `${`
  let i = from;
  let prev = ''; // the last piece of code: a word, a sign, or ')' for any finished value
  const blank = (a, b) => {
    for (let k = a; k < b; k++) out.push(src[k] === '\n' ? '\n' : ' ');
  };
  const fill = (a, b) => {
    for (let k = a; k < b; k++) out.push(src[k] === '\n' ? '\n' : '_');
  };
  /** the text of a template from `a` on, to its closing backtick or its next `${`; gives the offset after it */
  const template = (a) => {
    for (let k = a; k < src.length; k++) {
      if (src[k] === '\\') k++;
      else if (src[k] === '`') {
        fill(a, k);
        out.push('`');
        prev = ')';
        return k + 1;
      } else if (src[k] === '$' && src[k + 1] === '{') {
        fill(a, k);
        out.push(' ', '{');
        stack.push('`');
        prev = '{';
        return k + 2;
      }
    }
    return fail(`line ${lineOf(src, a)}: a template literal does not end`);
  };
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      let end = src.indexOf('\n', i);
      if (end < 0) end = src.length;
      comments.push({ start: i, end, line: true });
      blank(i, end);
      i = end;
    } else if (c === '/' && d === '*') {
      const close = src.indexOf('*/', i + 2);
      if (close < 0) fail(`line ${lineOf(src, i)}: a comment does not end`);
      comments.push({ start: i, end: close + 2, line: false });
      blank(i, close + 2);
      i = close + 2;
    } else if (c === "'" || c === '"') {
      let k = i + 1;
      while (k < src.length && src[k] !== c && src[k] !== '\n') k += src[k] === '\\' ? 2 : 1;
      if (src[k] !== c) fail(`line ${lineOf(src, i)}: a string does not end`);
      out.push(c);
      fill(i + 1, k);
      out.push(c);
      prev = ')';
      i = k + 1;
    } else if (c === '`') {
      out.push(c);
      i = template(i + 1);
    } else if (c === '/' && (BEFORE_REGEX.includes(prev) || WORDS_BEFORE_REGEX.has(prev))) {
      let k = i + 1;
      let inClass = false;
      while (k < src.length && src[k] !== '\n' && (inClass || src[k] !== '/')) {
        if (src[k] === '\\') k++;
        else if (src[k] === '[') inClass = true;
        else if (src[k] === ']') inClass = false;
        k++;
      }
      if (src[k] !== '/') fail(`line ${lineOf(src, i)}: a regular expression does not end`);
      k++;
      while (k < src.length && /[a-z]/i.test(src[k])) k++;
      fill(i, k);
      prev = ')';
      i = k;
    } else if (/[\w$]/.test(c)) {
      let k = i + 1;
      while (k < src.length && /[\w$]/.test(src[k])) k++;
      prev = src.slice(i, k);
      out.push(...prev);
      i = k;
    } else if (/\s/.test(c)) {
      out.push(c);
      i++;
    } else if (c === ')' || c === ']' || c === '}') {
      const open = stack.pop();
      out.push(c);
      if (c === '}' && open === '`') i = template(i + 1);
      else {
        if (open !== CLOSES[c]) fail(`line ${lineOf(src, i)}: '${c}' closes nothing`);
        prev = c;
        i++;
      }
    } else {
      if (c === '(' || c === '[' || c === '{') stack.push(c);
      out.push(c);
      prev = c;
      i++;
      if (c === ';' && stopAtSemicolon && !stack.length) break;
    }
  }
  if (stack.length) fail(`a '${stack.at(-1)}' is never closed`);
  // (what stands before `from` is not read: blank, and a line of its own, so that `^` finds the first word)
  return { src, mask: (from ? `${' '.repeat(from - 1)}\n` : '') + out.join(''), comments };
}

/** the offset of the bracket that closes the one at `open` */
function closing(mask, open) {
  let depth = 0;
  for (let k = open; k < mask.length; k++) {
    if ('([{'.includes(mask[k])) depth++;
    else if (')]}'.includes(mask[k]) && --depth === 0) return k;
  }
  return fail('a bracket is never closed');
}

/** the first offset in [from, to) outside every bracket where `test` holds, or -1 */
function findFlat(mask, from, to, test) {
  let depth = 0;
  for (let k = from; k < to; k++) {
    if (depth === 0 && test(mask[k], k)) return k;
    if ('([{'.includes(mask[k])) depth++;
    else if (')]}'.includes(mask[k])) depth--;
  }
  return -1;
}

/** The comma-separated entries between the brackets at `open` and `close`, each with its own comments; `footer`: the comments after the last. */
function entriesOf({ src, mask, comments }, open, close) {
  const entries = [];
  for (let a = open + 1; a < close; ) {
    let b = findFlat(mask, a, close, (c) => c === ',');
    if (b < 0) b = close;
    const code = mask.slice(a, b);
    if (code.trim()) {
      const start = a + code.search(/\S/);
      const end = a + code.trimEnd().length;
      entries.push({ start, end, code: src.slice(start, end), leading: [], trailing: [] });
    }
    a = b + 1;
  }
  const footer = [];
  for (const c of comments) {
    if (c.start <= open || c.end > close || entries.some((e) => c.start >= e.start && c.end <= e.end)) continue;
    const text = src.slice(c.start, c.end).trimEnd();
    const before = entries.filter((e) => e.end <= c.start).at(-1);
    const after = entries.find((e) => e.start >= c.end);
    const besideBefore = before && !src.slice(before.end, c.start).includes('\n');
    const besideAfter = after && !src.slice(c.end, after.start).includes('\n');
    if (besideBefore && (!besideAfter || !mask.slice(before.end, c.start).includes(','))) before.trailing.push(text);
    else if (after) after.leading.push(text);
    else footer.push(text);
  }
  return { entries, footer };
}

/** `const <name>: <type> = <value>;` at the start of a line, or null */
function declaration({ src, mask }, name) {
  const found = [...mask.matchAll(new RegExp(`^(?:export[ \\t]+)?const[ \\t]+${name}(?![\\w$])`, 'gm'))];
  if (!found.length) return null;
  if (found.length > 1) fail(`\`${name}\` is declared ${found.length} times`);
  const start = found[0].index;
  const nameEnd = start + found[0][0].length;
  const eq = findFlat(mask, nameEnd, mask.length, (c, k) => c === '=' && mask[k + 1] !== '>');
  if (eq < 0) fail(`\`${name}\` has no value`);
  const semicolon = findFlat(mask, eq, mask.length, (c) => c === ';');
  if (semicolon < 0) fail(`\`${name}\` does not end with a semicolon`);
  const open = eq + 1 + mask.slice(eq + 1).search(/\S/);
  return { start, end: semicolon + 1, open, annotation: src.slice(nameEnd, eq).trim().replace(/^:\s*/, ''), converted: /import\s*\.\s*meta\s*\.\s*glob/.test(mask.slice(eq, semicolon)) };
}

/** the closing bracket of a declaration's literal, which must be all of its value */
function literalEnd({ mask }, decl, bracket, name) {
  if (mask[decl.open] !== bracket) fail(`\`${name}\` is neither a literal '${bracket}' nor built from import.meta.glob`);
  const close = closing(mask, decl.open);
  const after = mask.slice(close + 1, decl.end - 1).trim();
  if (after && !/^(as|satisfies)\s/.test(after)) fail(`\`${name}\`: do not know what to do with \`${after}\` after its literal`);
  return close;
}

/** is `name` used as a value or a type in this code: not as `.name`, nor as a property's key */
function uses(mask, name) {
  for (const m of mask.matchAll(new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))) {
    const before = mask.slice(0, m.index).trimEnd();
    const after = mask.slice(m.index + name.length).trimStart();
    if (before.endsWith('.') && !before.endsWith('...')) continue;
    if (/[{,]$/.test(before) && after.startsWith(':')) continue;
    return true;
  }
  return false;
}

/** every import statement, with what it brings in */
function importsOf({ src, mask }) {
  const list = [];
  for (const m of mask.matchAll(/^import\b(?!\s*[.(])\s*(?:([^'"]*?)\bfrom\s*)?(['"])([^'"]*)\2(?:\s*with\s*\{[^}]*\})?[ \t]*;?/dgm)) {
    const [start, end] = m.indices[0];
    const from = src.slice(...m.indices[3]);
    const item = { start, end, from, typeOnly: false, specs: [], tailAt: m.indices[2][0] };
    list.push(item);
    if (m[1] === undefined) continue; // (import './x')
    let [at] = m.indices[1];
    const clauseEnd = m.indices[1][1];
    item.tailAt = clauseEnd;
    const type = /^type\b(?!\s*(,|$))\s*/.exec(mask.slice(at, clauseEnd));
    if (type) {
      item.typeOnly = true;
      at += type[0].length;
    }
    while (at < clauseEnd) {
      let stop = findFlat(mask, at, clauseEnd, (c) => c === ',');
      if (stop < 0) stop = clauseEnd;
      const text = mask.slice(at, stop).trim();
      if (text.startsWith('{')) {
        const open = mask.indexOf('{', at);
        const close = closing(mask, open);
        for (let a = open + 1; a <= close; ) {
          let b = mask.indexOf(',', a);
          if (b < 0 || b > close) b = close;
          const spec = mask.slice(a, b).trim();
          const s = /^(type\s+(?!as\b))?([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(spec);
          if (spec && !s) fail(`line ${lineOf(src, a)}: do not know the import \`${spec}\``);
          item.specs.push({ kind: 'named', type: item.typeOnly || !!s?.[1], imported: s?.[2], local: s ? (s[3] ?? s[2]) : undefined, raw: src.slice(a, b) });
          a = b + 1;
        }
      } else if (text) {
        const s = /^(\*\s*as\s+)?([\w$]+)$/.exec(text);
        if (!s) fail(`line ${lineOf(src, at)}: do not know the import \`${text}\``);
        item.specs.push({ kind: s[1] ? 'namespace' : 'default', type: item.typeOnly, local: s[2], raw: text });
      }
      at = stop + 1;
    }
  }
  return list;
}

/** the imports by the name they have in the file */
function symbolsOf(imports) {
  const symbols = new Map();
  for (const i of imports) for (const s of i.specs) if (s.local) symbols.set(s.local, { ...s, from: i.from });
  return symbols;
}

/** the source without the imports of `names`; the other names of a statement stay as they are written */
function withoutImports(src, names) {
  let out = src;
  for (const i of importsOf(lex(src)).reverse()) {
    if (!i.specs.some((s) => names.has(s.local))) continue;
    const kept = i.specs.filter((s) => !names.has(s.local));
    if (!kept.some((s) => s.local)) {
      const rest = /^[ \t]*(\/\/[^\n]*)?(\n|$)/.exec(out.slice(i.end));
      out = out.slice(0, i.start) + out.slice(i.end + (rest ? rest[0].length : 0));
      continue;
    }
    const named = kept.filter((s) => s.kind === 'named');
    const parts = kept.filter((s) => s.kind !== 'named').map((s) => s.raw);
    if (named.some((s) => s.local))
      parts.push(named.some((s) => s.raw.includes('\n')) ? `{${named.map((s) => s.raw).join(',')}}` : `{ ${named.filter((s) => s.local).map((s) => s.raw.trim()).join(', ')} }`);
    out = `${out.slice(0, i.start)}import ${i.typeOnly ? 'type ' : ''}${parts.join(', ')} ${out.slice(i.tailAt)}`;
  }
  return out;
}

/** import statements for these symbols, as seen from a file one folder further down (`deeper`) or in the same folder */
function importLines(symbols, deeper) {
  const lines = [];
  const named = new Map();
  for (const s of symbols) {
    const from = !deeper ? s.from : s.from.startsWith('./') ? `../${s.from.slice(2)}` : s.from.startsWith('../') ? `../${s.from}` : s.from;
    const type = s.type ? 'type ' : '';
    if (s.kind === 'default') lines.push(`import ${type}${s.local} from '${from}';`);
    else if (s.kind === 'namespace') lines.push(`import ${type}* as ${s.local} from '${from}';`);
    else named.set(from, [...(named.get(from) ?? []), `${type}${s.imported === s.local ? s.local : `${s.imported} as ${s.local}`}`]);
  }
  for (const [from, list] of named) lines.push(`import { ${list.join(', ')} } from '${from}';`);
  return lines;
}

/** the imported symbols a piece of a list needs in a file of its own; a piece that leans on something of the test file cannot move */
function needs(mask, symbols, locals, what) {
  const local = locals.filter((n) => uses(mask, n));
  if (local.length) fail(`${what} uses \`${local.join('`, `')}\`, which the test file itself declares: export it from a module first`);
  const used = [...symbols].filter(([n]) => uses(mask, n)).map(([, s]) => s);
  if (!used.some((s) => !s.type)) fail(`${what}: its switch is not imported by the test file`);
  return used;
}
const localsOf = (mask) => [...mask.matchAll(/^(?:export\s+)?(?:async\s+)?(?:const|let|var|function|class|enum)\s+([\w$]+)/gm)].map((m) => m[1]);

/** the text of a plain string literal, or null */
function plainString(code) {
  const m = /^(['"`])([\s\S]*)\1$/.exec(code);
  return m && !m[2].includes('\\') && !m[2].includes('${') && !m[2].includes(m[1]) ? m[2] : null;
}
const quoted = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** an object literal's entry: its key, and where its value stands */
function property({ src, mask }, entry, what) {
  if (/^[\w$]+$/.test(entry.code)) return { key: entry.code, start: entry.start, end: entry.end };
  const colon = findFlat(mask, entry.start, entry.end, (c) => c === ':');
  const rawKey = colon < 0 ? '' : src.slice(entry.start, entry.start + mask.slice(entry.start, colon).trimEnd().length);
  const key = /^[\w$]+$/.test(rawKey) ? rawKey : /^['"]/.test(rawKey) ? plainString(rawKey) : null;
  if (key === null) fail(`${what}: do not know the entry \`${entry.code}\` (line ${lineOf(src, entry.start)})`);
  return { key, start: colon + 1 + mask.slice(colon + 1, entry.end).search(/\S/), end: entry.end };
}

// ---------------------------------------------------------------------------------------------------------------- the two folders

/** the files a folder holds already: name of the entry -> file */
function folderOf(folder) {
  const files = exists(folder) ? fs.readdirSync(path.join(WORLD, folder)).filter((f) => f.endsWith('.ts') && !f.startsWith('.')).sort(byText) : [];
  const byName = new Map();
  for (const file of files) {
    const src = read(`${folder}/${file}`);
    const m = /\bname:\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)/.exec(src);
    if (!m) fail(`src/world/${folder}/${file} has no \`name\``);
    const name = plainString(m[1]) ?? m[1].slice(1, -1).replace(/\\(.)/g, '$1');
    if (byName.has(name)) fail(`src/world/${folder}: ${byName.get(name)} and ${file} have the same name, ${name}`);
    byName.set(name, file);
  }
  return byName;
}

/** Puts the rows ({ name, file, content }) beside what the folder holds, and gives the number of files there will be. */
function fillFolder(folder, rows) {
  const byName = folderOf(folder);
  const written = new Set();
  for (const row of rows) {
    const file = byName.get(row.name) ?? row.file; // (a file that has this entry already keeps its file name)
    if (written.has(file.toLowerCase())) fail(`src/world/${folder}/${file}: two entries would be written to this one file`);
    written.add(file.toLowerCase());
    for (const [name, other] of byName) if (other.toLowerCase() === file.toLowerCase() && name !== row.name) byName.delete(name); // (the row got a new name)
    byName.set(row.name, file);
    writes.set(`${folder}/${file}`, row.content);
  }
  if (!byName.size) fail(`src/world/${folder} holds no switch`);
  const kept = [...byName.values()].filter((f) => !written.has(f.toLowerCase()));
  if (rows.length && kept.length) warnings.push(`src/world/${folder}: kept ${kept.join(', ')}, not in the test's inline list`);
  return byName.size;
}

function entryFile(type, imports, comments, value) {
  return [`import type { ${type} } from '../${KIT.replace(/\.ts$/, '')}';`, ...imports, '', ...comments, `export default ${value} satisfies ${type};`, ''].join('\n');
}

/** the count guard: raised where it stands, or put after the declaration of `name` */
function withGuard(src, name, counted, folder, count) {
  const guard = new RegExp(`(expect\\(\\s*${counted.replace(/[.()]/g, '\\$&')}\\s*(?:,[^)\\n]*)?\\)\\s*\\.toBeGreaterThanOrEqual\\(\\s*)(\\d+)`);
  const m = guard.exec(src);
  if (m) {
    if (Number(m[2]) > count) {
      warnings.push(`src/world/${folder}: ${count} files, but the guard asks for ${m[2]}. A file is lost, or a switch was retired: then lower the guard by hand`);
      return src;
    }
    return src.replace(guard, (_all, head) => head + count);
  }
  const { end } = declaration(lex(src), name);
  const test = [
    '',
    `// (a file lost in a merge would go without a word: the least number of files there must be. \`node scripts/split-switches.mjs\` raises it)`,
    `it('every switch in ./${folder}/ is collected', () => {`,
    `  expect(${counted}).toBeGreaterThanOrEqual(${count});`,
    `});`,
  ];
  return src.slice(0, end) + test.join('\n') + src.slice(end);
}

/** The test with its list's declaration replaced: the imports only the list used go, the collector's comes. */
function rewriteTest(lexed, decl, replacement, type, renamed) {
  const { src, mask } = lexed;
  const candidates = [...symbolsOf(importsOf(lexed)).keys()].filter((n) => uses(mask.slice(decl.start, decl.end), n));
  let out = src.slice(0, decl.start) + replacement + src.slice(decl.end);
  if (renamed) out = out.replace(new RegExp(`(?<![\\w$])${renamed[0]}(?![\\w$])`, 'g'), renamed[1]);
  const after = lex(out);
  let code = after.mask;
  for (const i of importsOf(after)) code = code.slice(0, i.start) + ' '.repeat(i.end - i.start) + code.slice(i.end);
  out = withoutImports(out, new Set(candidates.filter((n) => !uses(code, n))));
  const imports = importsOf(lex(out));
  if (!imports.some((i) => i.specs.some((s) => s.local === 'collectEntries'))) {
    const { end } = imports.at(-1);
    out = `${out.slice(0, end)}\nimport { collectEntries, type ${type} } from './${KIT.replace(/\.ts$/, '')}';${out.slice(end)}`;
  }
  return out;
}

function splitLater() {
  const rel = 'palaceOff.test.ts';
  const lexed = lex(read(rel));
  const { src, mask } = lexed;
  const decl = declaration(lexed, 'LATER') ?? fail(`src/world/${rel}: no \`LATER\``);
  let out = src;
  const rows = [];
  if (!decl.converted) {
    const symbols = symbolsOf(importsOf(lexed));
    const locals = localsOf(mask);
    const { entries, footer } = entriesOf(lexed, decl.open, literalEnd(lexed, decl, '{', 'LATER'));
    if (!entries.length) fail(`src/world/${rel}: \`LATER\` is empty`);
    const names = new Set();
    for (const e of entries) {
      const p = property(lexed, e, 'LATER');
      if (names.has(p.key)) fail(`LATER has ${p.key} twice`);
      names.add(p.key);
      const used = needs(mask.slice(p.start, p.end), symbols, locals, `LATER.${p.key}`);
      const file = `${p.key.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '') || fail(`LATER: no file name for '${p.key}'`)}.ts`;
      rows.push({ name: p.key, file, content: entryFile('LaterEntry', importLines(used, true), [...e.leading, ...e.trailing], `{ name: ${quoted(p.key)}, sw: ${src.slice(p.start, p.end)} }`) });
    }
    const replacement = [
      ...footer,
      'const LATER: Record<string, { on: boolean }> = Object.fromEntries(',
      "  collectEntries(import.meta.glob<{ default: LaterEntry }>('./later/*.ts', { eager: true })).map((e) => [e.name, e.sw]),",
      ');',
    ].join('\n');
    out = rewriteTest(lexed, decl, replacement, 'LaterEntry').replace(
      '// (one switch to a line, in alphabetical order, so that two level changes do not meet here)',
      '// (one file to a switch, `./later/<NAME>.ts`, so that two level changes do not meet here)',
    );
  }
  const count = fillFolder('later', rows);
  writes.set(rel, withGuard(out, 'LATER', 'Object.keys(LATER).length', 'later', count));
  return count;
}

/** `KING_ROCK_ON` -> `kingRock` */
function slugOf(id) {
  const words = id.replace(/_ON$/, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  return words.map((w, i) => {
    const plain = w === w.toUpperCase() ? w.toLowerCase() : w;
    return i ? plain[0].toUpperCase() + plain.slice(1) : plain[0].toLowerCase() + plain.slice(1);
  }).join('');
}

function splitHooks() {
  const rel = 'lateHooks.test.ts';
  const lexed = lex(read(rel));
  const { src, mask } = lexed;
  const listName = ['HOOKS', 'EDITS'].find((n) => declaration(lexed, n)) ?? fail(`src/world/${rel}: neither \`EDITS\` nor \`HOOKS\``);
  const decl = declaration(lexed, listName);
  let out = src;
  const rows = [];
  if (!decl.converted) {
    if (listName !== 'HOOKS' && uses(mask, 'HOOKS')) fail(`src/world/${rel}: \`HOOKS\` is taken by something else`);
    const symbols = symbolsOf(importsOf(lexed));
    const locals = localsOf(mask);
    const { entries, footer } = entriesOf(lexed, decl.open, literalEnd(lexed, decl, '[', listName));
    if (!entries.length) fail(`src/world/${rel}: \`${listName}\` is empty`);
    const names = new Set();
    const slugs = new Set();
    for (const e of entries) {
      const where = `${listName}, line ${lineOf(src, e.start)}`;
      if (mask[e.start] !== '{' || closing(mask, e.start) !== e.end - 1) fail(`${where}: not a plain object: \`${e.code}\``);
      const props = new Map(entriesOf(lexed, e.start, e.end - 1).entries.map((q) => property(lexed, q, where)).map((p) => [p.key, p]));
      for (const key of ['name', 'on', 'points', 'by']) if (!props.has(key)) fail(`${where}: the row has no \`${key}\``);
      const name = plainString(src.slice(props.get('name').start, props.get('name').end)) ?? fail(`${where}: the row's \`name\` is not a plain string`);
      if (names.has(name)) fail(`${where}: two rows are named '${name}'`);
      names.add(name);
      const used = needs(mask.slice(e.start, e.end), symbols, locals, where);
      const on = mask.slice(props.get('on').start, props.get('on').end);
      const sw = used.find((s) => !s.type && uses(on, s.local)) ?? fail(`${where}: the switch \`${on}\` is not imported by the test file`);
      let slug = slugOf(sw.local);
      if (slugs.has(slug.toLowerCase())) slug += `-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`; // (a second row for one switch)
      slugs.add(slug.toLowerCase());
      rows.push({ name, file: `${slug}.ts`, content: entryFile('LateHookEntry', importLines(used, true), [...e.leading, ...e.trailing], e.code) });
    }
    writes.set(KIT, testkit(decl.annotation, symbols));
    const replacement = [...footer, "const HOOKS = collectEntries(import.meta.glob<{ default: LateHookEntry }>('./lateHooks/*.ts', { eager: true }));"].join('\n');
    out = rewriteTest(lexed, decl, replacement, 'LateHookEntry', listName === 'HOOKS' ? undefined : [listName, 'HOOKS']).replace('A NEW EDIT GETS ITS LINE HERE,', 'A NEW EDIT GETS ITS FILE in `./lateHooks/`,');
  } else if (!exists(KIT)) writes.set(KIT, testkit('', new Map()));
  const count = fillFolder('lateHooks', rows);
  writes.set(rel, withGuard(out, 'HOOKS', 'HOOKS.length', 'lateHooks', count));
  return count;
}

/** The shared types and the collector. A row's fields are those the array's type names in the test, optional ones too. */
function testkit(annotation, symbols) {
  let fields = ['name: string', 'on: { on: boolean }', 'points: number', 'by: number'];
  let imports = [];
  const lexed = lex(annotation);
  const open = lexed.mask.indexOf('{');
  if (open >= 0 && /^(readonly\s+)?$/.test(lexed.mask.slice(0, open)) && /^\s*\[\s*\]$/.test(lexed.mask.slice(closing(lexed.mask, open) + 1))) {
    const close = closing(lexed.mask, open);
    fields = [];
    for (let a = open + 1; a < close; ) {
      let b = findFlat(lexed.mask, a, close, (c) => c === ';' || c === ',');
      if (b < 0) b = close;
      const field = annotation.slice(a, b).trim();
      if (field && !field.startsWith('[')) fields.push(field);
      a = b + 1;
    }
    imports = importLines([...symbols].filter(([n]) => uses(lexed.mask, n)).map(([, s]) => ({ ...s, type: true })), false);
  } else if (annotation) warnings.push(`src/world/${KIT}: \`LateHookEntry\` has the four usual fields; the array's type in the test was \`${annotation}\``);
  return `// THE ROWS OF THE SWITCH TESTS, ONE FILE EACH: \`./later/\` (palaceOff.test.ts) and \`./lateHooks/\` (lateHooks.test.ts). A new switch adds a file, and
// no line that another change adds to as well. \`node scripts/split-switches.mjs\` raises the tests' least counts.
${imports.map((l) => `${l}\n`).join('')}
/** \`./later/<NAME>.ts\`: a switch that is off where palaceOff.test compares its pins */
export interface LaterEntry {
  name: string;
  sw: { on: boolean };
}

/** \`./lateHooks/<slug>.ts\`: a ground edit's switch; \`points\`: the least that must change, \`by\`: the least of the largest change, m */
export interface LateHookEntry {
${fields.map((f) => `  ${f};\n`).join('')}  [k: string]: unknown;
}

/** what \`import.meta.glob(…, { eager: true })\` found, by name; two entries of one name are a fault */
export function collectEntries<T extends { name: string }>(mods: Record<string, { default: T }>): T[] {
  const files = new Map<string, string>();
  const entries: T[] = [];
  for (const [file, { default: entry }] of Object.entries(mods)) {
    const first = files.get(entry.name);
    if (first !== undefined) throw new Error(\`\${first} and \${file} have the same name: \${entry.name}\`);
    files.set(entry.name, file);
    entries.push(entry);
  }
  return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
`;
}

// ---------------------------------------------------------------------------------------------------------------- relief.ts

function formatLateEdits() {
  const rel = 'relief.ts';
  const src = read(rel);
  /** the list in `text`: only its own statement is read, not the 11,000 lines round it */
  const parse = (text) => {
    const found = [...text.matchAll(/^export const LATE_EDITS\b/gm)];
    if (found.length !== 1) fail(`src/world/${rel}: \`export const LATE_EDITS\` stands there ${found.length} times`);
    const lexed = lex(text, found[0].index, true);
    const decl = declaration(lexed, 'LATE_EDITS');
    const close = literalEnd(lexed, decl, '[', 'LATE_EDITS');
    return { open: decl.open, close, ...entriesOf(lexed, decl.open, close) };
  };
  const { open, close, entries, footer } = parse(src);
  if (!entries.length) fail(`src/world/${rel}: \`LATE_EDITS\` is empty`);
  const lines = entries.flatMap((e) => [...e.leading.map((c) => `  ${c}`), `  ${[`${e.code},`, ...e.trailing].join(' ')}`]);
  const out = `${src.slice(0, open + 1)}\n${[...lines, ...footer.map((c) => `  ${c}`)].join('\n')}\n${src.slice(close)}`;
  const again = parse(out).entries.map((e) => e.code);
  if (again.length !== entries.length || again.some((c, i) => c !== entries[i].code)) fail(`src/world/${rel}: \`LATE_EDITS\` did not come out the same`);
  writes.set(rel, out);
  return entries.length;
}

// ---------------------------------------------------------------------------------------------------------------- all of it

try {
  const later = splitLater();
  const hooks = splitHooks();
  const edits = formatLateEdits();
  for (const [rel, content] of writes) if (rel !== 'relief.ts') lex(content); // (what cannot be read back is not written)
  for (const [rel, content] of writes) {
    const file = path.join(WORLD, rel);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) continue;
    if (DRY) {
      console.log(`would write src/world/${rel}`);
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  for (const w of warnings) console.warn(`split-switches: ${w}`);
  console.log(`split-switches: ${later} later switches, ${hooks} lateHooks, ${edits} LATE_EDITS (one per line)`);
} catch (error) {
  console.error(`split-switches: ${error instanceof Error ? error.message : error}\nsplit-switches: nothing more was written`);
  process.exitCode = 1;
}
