import * as T from 'three';

function stubContext() {
  const ids = new Map<string, number>(), names = new Map<number, string>();
  const parameters: Record<string, unknown> = {
    VERSION: 'WebGL 2.0', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', VENDOR: 'stub', RENDERER: 'stub',
    SCISSOR_BOX: [0, 0, 1, 1], VIEWPORT: [0, 0, 1, 1],
  };
  const methods: Record<string, (...args: never[]) => unknown> = {
    getContextAttributes: () => ({ alpha: false, antialias: false, depth: true, stencil: false }),
    getExtension: () => null,
    getSupportedExtensions: () => [],
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: (id: number) => parameters[names.get(id) ?? ''] ?? 1024,
    getProgramParameter: () => 0,
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
  };
  return new Proxy({} as Record<string, unknown>, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in target) return target[key];
      if (methods[key]) return methods[key];
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) {
        if (!ids.has(key)) { ids.set(key, ids.size + 1); names.set(ids.size, key); }
        return ids.get(key);
      }
      return key.startsWith('create') ? () => ({}) : () => null;
    },
  });
}

export function makeRenderer() {
  const canvas = { width: 1, height: 1, style: {}, addEventListener() {}, removeEventListener() {} };
  return new T.WebGLRenderer({
    canvas: canvas as unknown as HTMLCanvasElement,
    context: stubContext() as unknown as WebGL2RenderingContext,
  });
}
