import type { TabLine } from './line';

/** A tab on screen. Positions are in the tab's own units; the app maps them to the recording. */
export interface GuideNote { s: number; len: number; key: number; velocity: number }
export interface TabView {
  /** Text tabs only: the tab as one straight line, which also turns its units into musical time. */
  readonly line?: TabLine;
  /** Tab units per recorded second before anything is pinned. */
  defaultSlope(duration: number): number;
  readonly tracks: { index: number; name: string }[];
  /** Index of the visible track. */
  readonly shown: number;
  showTrack(index: number): void;
  setPosition(s: number, playing: boolean, unitsPerSecond: number): void;
  /** Notes of the visible track, by start; empty when the tab has no rhythm to play from. */
  readonly notes: GuideNote[];
  onpick: (s: number) => void;
  destroy(): void;
}
