import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createStage } from './three';

// The stage in node: the DOM and WebGL are stand-ins. What is under test is the options the renderer is created with.
const created = vi.hoisted(() => [] as { antialias?: boolean; powerPreference?: string }[]);
vi.mock('three', async (actual) => ({
  ...(await actual<typeof import('three')>()),
  WebGLRenderer: class {
    constructor(options: { antialias?: boolean; powerPreference?: string }) { created.push(options); }
    setPixelRatio() {} setSize() {}
  },
}));

beforeEach(() => {
  created.length = 0;
  vi.stubGlobal('document', {
    body: { appendChild() {} },
    createElement: () => ({ getContext: () => ({}), focus() {}, remove() {} }),
  });
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, addEventListener() {} });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('antialiases the canvas by default', () => {
  createStage();
  expect(created).toEqual([{ canvas: expect.anything(), antialias: true, powerPreference: 'high-performance' }]);
});

it('passes antialias: false through to the renderer and changes no other option', () => {
  createStage(undefined, undefined, false);
  expect(created).toEqual([{ canvas: expect.anything(), antialias: false, powerPreference: 'high-performance' }]);
});
