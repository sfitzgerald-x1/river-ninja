// THROWAWAY BRANCH, never for main: every line a bench prints also says how many shurikens the player has thrown since the line before.
const g = globalThis as unknown as { playerThrows?: number };
g.playerThrows = 0;
const print = console.log.bind(console);
console.log = (...args: unknown[]): void => {
  const n = g.playerThrows ?? 0;
  g.playerThrows = 0;
  print(...args, ...(n ? [`{thrown by the player since the last line: ${n}}`] : []));
};
export {};
