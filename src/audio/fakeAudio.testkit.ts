// A small Web Audio that writes down what it is told, for the tests of the next sounds. It is in no build.
import { VERSIONS } from './sounds';

export class FakeParam {
  value = 0;
  readonly calls: { how: 'set' | 'ramp' | 'target'; to: number; at: number; glide: number }[] = [];
  setValueAtTime(to: number, at: number): void {
    this.calls.push({ how: 'set', to, at, glide: 0 });
    this.value = to;
  }
  linearRampToValueAtTime(to: number, at: number): void {
    this.calls.push({ how: 'ramp', to, at, glide: 0 });
    this.value = to;
  }
  setTargetAtTime(to: number, at: number, glide: number): void {
    this.calls.push({ how: 'target', to, at, glide });
  }
  cancelScheduledValues(): void {}
}
export class FakeNode {
  gain = new FakeParam();
  pan = new FakeParam();
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  playbackRate = new FakeParam();
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  to: FakeNode | null = null;
  when = NaN;
  offset = 0;
  stopped = false;
  stopAt = NaN;
  connect(n: FakeNode): void {
    this.to = n;
  }
  disconnect(): void {
    this.to = null;
  }
  start(when: number, offset = 0): void {
    this.when = when;
    this.offset = offset;
  }
  stop(when = 0): void {
    this.stopped = true;
    this.stopAt = when;
  }
}
export class FakeContext {
  static all: FakeContext[] = [];
  state = 'suspended';
  currentTime = 0;
  destination = new FakeNode();
  nodes: FakeNode[] = [];
  sources: FakeNode[] = [];
  constructor() {
    FakeContext.all.push(this);
  }
  private node(): FakeNode {
    const n = new FakeNode();
    this.nodes.push(n);
    return n;
  }
  createGain(): FakeNode {
    return this.node();
  }
  createStereoPanner(): FakeNode {
    return this.node();
  }
  createDynamicsCompressor(): FakeNode {
    return this.node();
  }
  createBufferSource(): FakeNode {
    const n = this.node();
    this.sources.push(n);
    return n;
  }
  /** `nth`: which take of its version it is; `fakeBrowser` wrote it into the file. */
  decodeAudioData(bytes: ArrayBuffer): Promise<unknown> {
    const x = new Float32Array(3000).fill(0.1); // 3 s
    return Promise.resolve({ duration: 3, sampleRate: 1000, getChannelData: () => x, nth: new Uint8Array(bytes)[0] });
  }
  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

/** Puts the browser's parts in place; `stub` is vi.stubGlobal. Every name gets `takes` takes a version. `round`: s, of every loop. */
export function fakeBrowser(stub: (name: string, value: unknown) => void, names: readonly string[], round?: number, takes = 1): void {
  FakeContext.all = [];
  const index: Record<string, number[][]> = {};
  const bin = new Uint8Array(names.length * VERSIONS.length * takes * 4);
  let at = 0;
  for (const n of names) for (const v of VERSIONS) {
    index[`${n}/${v}`] = Array.from({ length: takes }, (_, nth) => {
      bin[at] = nth;
      at += 4;
      return [at - 4, 4, ...(round ? [round] : [])];
    });
  }
  stub('window', new EventTarget());
  stub('document', Object.assign(new EventTarget(), { hidden: false }));
  stub('localStorage', { getItem: () => null, setItem: () => undefined });
  stub('AudioContext', FakeContext);
  stub('fetch', (url: string) => Promise.resolve(url.endsWith('.json') ? new Response(JSON.stringify(index)) : new Response(bin)));
}

export const camera = (x = 0, y = 0, z = 0): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
