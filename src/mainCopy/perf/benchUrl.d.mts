// Types for benchUrl.mjs (a node module; the tests import it).
export function benchUrl(o: { base: string; speed: string | number; level?: string | null; foliage?: number | string; extra?: string }): { url: string; level: 'journey' | 'ascent' };
