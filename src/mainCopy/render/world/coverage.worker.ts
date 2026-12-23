import { paintAndPack, type PaintJob } from './paint';

self.onmessage = ({ data }: MessageEvent<PaintJob>) => {
  const canvas = new OffscreenCanvas(data.width, data.height);
  const packed = paintAndPack(canvas.getContext('2d', { willReadFrequently: true })!, data);
  self.postMessage(packed, { transfer: [packed.buffer] });
};
