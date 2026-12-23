declare module 'signalsmith-stretch' {
  const create: { (ctx: AudioContext, options?: AudioWorkletNodeOptions): Promise<AudioWorkletNode>; moduleUrl?: string };
  export default create;
}
