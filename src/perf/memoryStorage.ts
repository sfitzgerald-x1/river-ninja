// A perf run never touches the player's saved run (Sol, #458): the game keeps its run save in localStorage and writes it
// on pagehide whenever the run is not a practice start (any plain or route perf run, and every run in a stock build,
// which strips the debug parameters). The perf page swaps `window.localStorage` for this in-memory Storage before the
// game boots: the game runs exactly as with an empty store (a fresh run, saved as it goes) and nothing persists.

/** An in-memory Storage (the Web Storage API over a Map); nothing outlives the page. */
export class MemoryStorage implements Storage {
  private readonly m = new Map<string, string>();
  get length(): number {
    return this.m.size;
  }
  clear(): void {
    this.m.clear();
  }
  getItem(key: string): string | null {
    return this.m.has(String(key)) ? this.m.get(String(key))! : null;
  }
  key(index: number): string | null {
    return [...this.m.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.m.delete(String(key));
  }
  setItem(key: string, value: string): void {
    this.m.set(String(key), String(value));
  }
}

/** Shadow `target.localStorage` with a MemoryStorage; returns it, or null when the property could not be replaced (the
 *  caller must then refuse to run: the real store would be written). */
export function installMemoryStorage(target: object): MemoryStorage | null {
  const mem = new MemoryStorage();
  try {
    Object.defineProperty(target, 'localStorage', { configurable: true, enumerable: true, get: () => mem });
  } catch {
    return null;
  }
  return (target as { localStorage?: unknown }).localStorage === mem ? mem : null;
}
