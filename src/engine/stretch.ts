// The published module builds its worklet from Function.toString(), which a minifier breaks.
// Pointing `moduleUrl` at the untouched file avoids that.
import SignalsmithStretch from 'signalsmith-stretch';
import moduleUrl from '../../node_modules/signalsmith-stretch/SignalsmithStretch.mjs?url&no-inline';

export interface StretchSchedule {
  output?: number; active?: boolean; input?: number; rate?: number; semitones?: number; loopStart?: number; loopEnd?: number;
}
export interface StretchNode extends AudioWorkletNode {
  schedule(s: StretchSchedule): Promise<unknown>;
  addBuffers(channels: Float32Array[], transfer?: Transferable[]): Promise<number>;
  latency(): Promise<number>;
}

export function createStretch(ctx: AudioContext): Promise<StretchNode> {
  SignalsmithStretch.moduleUrl = moduleUrl;
  return SignalsmithStretch(ctx) as Promise<StretchNode>;
}
