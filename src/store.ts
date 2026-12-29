import type { LyricLine } from './lyrics';
import type { Repeat, Replay } from './tabs/repeats';
import type { Loop, Pin, Trainer } from './timeline';

export interface TabDoc { kind: 'score' | 'text'; name: string; data: Uint8Array | string; track: number; pins: Pin[]; /** Text tabs only; missing until first opened. */ repeats?: Repeat[]; replays?: Replay[];
  /** What plays this part, such as "Bass". */ part?: string;
  /** Keeps its own timing even when another part has the same bars. */ own?: boolean;
  /** Its notes are played along. */ heard?: boolean;
  /** Folded away on the timeline. */ folded?: boolean;
  /** Chord names are shown above it. */ chords?: boolean;
  /** The bars that lyrics give are bars of this part. */ sung?: boolean;
  /** Semitones the recording sounds above the tab, found by auto-align. */ shift?: number }
export interface Section extends Loop { name: string }
/** Everything remembered about a song. The audio itself lives in a separate store so settings save cheaply. */
export interface Song {
  id: string; title: string; kind: 'file' | 'youtube'; videoId?: string; opened: number;
  speed: number; semitones: number; cents: number; volume: number;
  loop: Loop | null; sections: Section[]; trainer: Trainer;
  /** One for each instrument, in the order shown. */
  tabs: TabDoc[];
  /** The part being worked on: one of `tabs`, or null when there are none. */
  tab: TabDoc | null;
  lyrics?: LyricLine[];
  /** The same in every shared copy of a song, so an update can be recognised. */
  origin?: string;
  /** Shared without its audio, and still waiting for a copy; holds the sender's fingerprint, if any. */
  needs?: { print: Uint8Array | null };
}

export function newSong(init: Pick<Song, 'id' | 'title' | 'kind'> & Partial<Song>): Song {
  return {
    opened: Date.now(), speed: 100, semitones: 0, cents: 0, volume: 0.9, loop: null, sections: [],
    trainer: { from: 60, to: 100, step: 5, every: 2 }, tab: null, ...init,
    tabs: init.tabs ?? (init.tab ? [init.tab] : []),
  };
}

/** Songs saved before there could be several parts. */
function upgrade(song: Song): Song { song.tabs ??= song.tab ? [song.tab] : []; return song; }

let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('woodshed', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('audio'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return db;
}
async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction(stores, mode);
  const req = fn(tx);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
  });
}

export const listSongs = async (): Promise<Song[]> =>
  (await run<Song[]>(['songs'], 'readonly', tx => tx.objectStore('songs').getAll())).map(upgrade).sort((a, b) => b.opened - a.opened);
export const getSong = async (id: string): Promise<Song | undefined> => { const s = await run<Song | undefined>(['songs'], 'readonly', tx => tx.objectStore('songs').get(id)); return s && upgrade(s); };
export const saveSong = (song: Song) => run(['songs'], 'readwrite', tx => tx.objectStore('songs').put(song));
export const getAudio = (id: string) => run<Blob | undefined>(['audio'], 'readonly', tx => tx.objectStore('audio').get(id));
export const saveAudio = (id: string, blob: Blob) => run(['audio'], 'readwrite', tx => tx.objectStore('audio').put(blob, id));
export const deleteSong = (id: string) => run(['songs', 'audio'], 'readwrite', tx => {
  tx.objectStore('audio').delete(id);
  return tx.objectStore('songs').delete(id);
});
