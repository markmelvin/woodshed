/** Reads and writes `.woodshed` files: a zip holding one song's settings, its tab and, if wanted, its audio. */
import { strFromU8, strToU8, unzip, zip, type AsyncZippable } from 'fflate';
import { youtubeId } from './links';
import type { Fit } from './match';
import { newSong, type Song, type TabDoc } from './store';
import { parseTextTab } from './tabs/textparse';
import type { Pin } from './timeline';

const VERSION = 2, MOST_PARTS = 24, LIMIT = 1024 ** 3;
export const EXTENSION = '.woodshed';

export interface Bundle {
  song: Song;
  audio: File | null;
  /** The sender's recording, to line the sync points up with another copy. */
  print: Uint8Array | null;
}

export async function pack(song: Song, print: Uint8Array | null, audio: Blob | null): Promise<Blob> {
  const { tab, tabs, id: _id, opened: _opened, needs: _needs, ...rest } = song, files: AsyncZippable = {};
  const info: Record<string, unknown> = { format: 'woodshed', version: tabs.length > 1 ? VERSION : 1, song: rest };
  const write = ({ data, ...about }: TabDoc, name: string) => { files[`${name}.${about.kind === 'text' ? 'txt' : 'bin'}`] = typeof data === 'string' ? strToU8(data) : data; return about; };
  // A single part is written the way the first version did, so that it can still be opened there.
  if (tabs.length > 1) { info.tabs = tabs.map((t, i) => write(t, `tabs/${i}`)); info.active = tab ? tabs.indexOf(tab) : 0; }
  else if (tabs.length) info.tab = write(tabs[0], 'tab');
  if (print) files.fingerprint = print;
  if (audio) {
    const name = audio instanceof File && /\.\w{2,5}$/.test(audio.name) ? audio.name : `${song.title}.wav`;
    info.audio = { name, type: audio.type };
    files.audio = [new Uint8Array(await audio.arrayBuffer()), { level: 0 }]; // already compressed, or barely compressible
  }
  files['song.json'] = strToU8(JSON.stringify(info, null, 1));
  return new Promise((resolve, reject) => zip(files, { level: 6 }, (e, data) => (e ? reject(e) : resolve(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' })))));
}

const BAD = 'That is not a Woodshed song file, or it is damaged.';
type Loose = Record<string, unknown>;
const object = (v: unknown): Loose => (v && typeof v === 'object' ? v as Loose : {});
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.slice(0, 20000).map(object) : []);
const number = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const MOST = 1e5;
const loop = (v: unknown) => { const l = object(v), a = number(l.a, 0, MOST, 0), b = number(l.b, 0, MOST, 0); return b > a ? { a, b } : null; };
const whole = (v: unknown, hi = MOST) => Math.round(number(v, 0, hi, 0));

/** The file came from someone else, so every value is checked rather than trusted. */
export async function unpack(file: Blob): Promise<Bundle> {
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    file.arrayBuffer().then(b => unzip(new Uint8Array(b), { filter: f => /^(song\.json|tab\.(txt|bin)|tabs\/\d{1,2}\.(txt|bin)|fingerprint|audio)$/.test(f.name) && f.originalSize < LIMIT }, (e, data) => (e ? reject(new Error(BAD)) : resolve(data)))).catch(reject);
  });
  let info: Loose;
  try { info = object(JSON.parse(strFromU8(files['song.json']))); } catch { throw new Error(BAD); }
  if (info.format !== 'woodshed') throw new Error(BAD);
  if (number(info.version, 0, 1e6, 0) > VERSION) throw new Error('That song was saved by a newer Woodshed. Reload this page to update, then try again.');
  const s = object(info.song), kind = s.kind === 'youtube' ? 'youtube' : 'file', videoId = youtubeId(text(s.videoId)) ?? undefined, tr = object(s.trainer);
  if (kind === 'youtube' && !videoId) throw new Error(BAD);
  const several = list(info.tabs).slice(0, MOST_PARTS), tabs = (several.length ? several.map((t, i) => readTab(t, files, `tabs/${i}`)) : [readTab(object(info.tab), files, 'tab')]).filter(t => t !== null);
  const id = text(s.origin, 60) || crypto.randomUUID();
  const song = newSong({
    id: `shared:${crypto.randomUUID()}`, origin: id, title: text(s.title) || 'Shared song', kind, videoId,
    speed: number(s.speed, 25, 150, 100), semitones: Math.round(number(s.semitones, -12, 12, 0)), cents: number(s.cents, -50, 50, 0), volume: number(s.volume, 0, 1, 0.9),
    loop: loop(s.loop), sections: list(s.sections).flatMap(x => { const l = loop(x); return l ? [{ ...l, name: text(x.name, 80) || 'Section' }] : []; }),
    trainer: { from: number(tr.from, 25, 150, 60), to: number(tr.to, 25, 150, 100), step: number(tr.step, 1, 50, 5), every: number(tr.every, 1, 50, 2) },
    tabs, tab: tabs[whole(info.active, MOST_PARTS)] ?? tabs[0] ?? null,
  });
  const words = list(s.lyrics).slice(0, 3000).map(l => ({ t: typeof l.t === 'number' && Number.isFinite(l.t) ? Math.min(MOST, Math.max(0, l.t)) : null, text: text(l.text, 500), ...(typeof l.bar === 'number' && Number.isFinite(l.bar) ? { bar: number(l.bar, 0, MOST, 0) } : {}) }));
  if (words.length) song.lyrics = words;
  const about = object(info.audio);
  return { song, print: files.fingerprint ?? null, audio: files.audio ? new File([files.audio as Uint8Array<ArrayBuffer>], text(about.name) || 'song.wav', { type: /^(audio|video)\/[\w.+-]+$/.test(text(about.type)) ? text(about.type) : '' }) : null };
}
function readTab(t: Loose, files: Record<string, Uint8Array>, file: string): TabDoc | null {
  const kind = files[`${file}.txt`] ? 'text' : files[`${file}.bin`] ? 'score' : null;
  if (!kind) return null;
  const pins: Pin[] = [];
  for (const p of list(t.pins)) {
    const pin: Pin = { t: number(p.t, -MOST, MOST, NaN), s: number(p.s, -MOST, MOST, NaN) }, last = pins.at(-1);
    if (p.auto === 'sure' || p.auto === 'unsure') pin.auto = p.auto;
    if (pin.t > (last?.t ?? -Infinity) && pin.s > (last?.s ?? -Infinity)) pins.push(pin);
  }
  const doc: TabDoc = { kind, name: text(t.name) || 'Shared tab', data: kind === 'text' ? strFromU8(files[`${file}.txt`]) : files[`${file}.bin`], track: Math.round(number(t.track, -1, 1000, -1)), pins };
  if (typeof t.part === 'string') doc.part = text(t.part, 60);
  if (typeof t.shift === 'number') doc.shift = Math.round(number(t.shift, -12, 12, 0));
  for (const flag of ['own', 'heard', 'folded', 'chords', 'sung'] as const) if (t[flag] === true) doc[flag] = true;
  if (kind === 'text' && Array.isArray(t.repeats) && Array.isArray(t.replays)) {
    const systems = parseTextTab(doc.data as string).filter(b => b.kind === 'system').length;
    const range = (r: Loose) => ({ from: whole(r.from), to: whole(r.to), times: whole(r.times, 16) });
    doc.repeats = list(t.repeats).map(range).filter(r => r.to >= r.from && r.to < systems && r.times > 1);
    doc.replays = list(t.replays).map(r => ({ ...range(r), at: whole(r.at), block: whole(r.block), line: whole(r.line), name: text(r.name, 80) })).filter(r => r.to >= r.from && r.to < systems && r.at <= systems);
  }
  return doc;
}

/** Moves everything tied to a time in the recording onto another copy of it. */
export function retime(song: Song, { k, offset }: Fit): void {
  const at = (t: number) => t * k + offset, move = <T extends { a: number; b: number }>(l: T): T => ({ ...l, a: Math.max(0, at(l.a)), b: at(l.b) });
  if (song.loop) song.loop = move(song.loop);
  if (song.loop && song.loop.b - song.loop.a < 0.1) song.loop = null;
  song.sections = song.sections.map(move).filter(l => l.b - l.a >= 0.1);
  if (song.lyrics) song.lyrics = song.lyrics.map(l => (l.t === null ? l : { ...l, t: Math.max(0, at(l.t)) }));
  for (const tab of song.tabs) tab.pins = tab.pins.map(p => ({ ...p, t: at(p.t) }));
}
