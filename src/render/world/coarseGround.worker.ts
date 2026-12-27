import { reduce, type GroundJob } from './coarseGround';

self.onmessage = ({ data }: MessageEvent<GroundJob>) => {
  void reduce(data).then((blocks) => self.postMessage(blocks, { transfer: blocks.map((b) => b.buffer) }));
};
