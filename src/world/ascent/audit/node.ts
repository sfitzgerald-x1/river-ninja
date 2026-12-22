// Node for the audit probes, without Node's types (this repo's tsconfig has none): environment variables and the file calls used here.
type Env = Record<string, string | undefined>;
interface Files {
  mkdirSync(p: string, o: { recursive: boolean }): void;
  appendFileSync(p: string, s: string): void;
  writeFileSync(p: string, s: string): void;
  readFileSync(p: string, enc: 'utf8'): string;
  rmSync(p: string, o: { recursive: boolean; force: boolean }): void;
}
interface Proc { env: Env; cwd(): string; getBuiltinModule(id: string): unknown }
const proc = (globalThis as unknown as { process: Proc }).process;
export const env = proc.env;
export const files = proc.getBuiltinModule('node:fs') as Files;
/** this folder, absolute (vitest runs from the repository's root) */
export const HERE = `${proc.cwd()}/src/world/ascent/audit`;
