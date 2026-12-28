import { align, listen, type AlignInput } from './align';

onmessage = (e: MessageEvent<{ mono: Float32Array; rate: number; input: AlignInput }>) => {
  const { mono, rate, input } = e.data;
  postMessage(align(listen(mono, rate), input));
};
