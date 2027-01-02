import { openStrings, type AlignInput, type Alignment } from './align';
import { EXTENSION, pack, retime, unpack } from './bundle';
import { FilePlayer } from './engine/file-player';
import { audioContext, type Player } from './engine/player';
import { canRecord, MAX_MINUTES, Recorder } from './engine/recorder';
import { canRetune, YouTubePlayer } from './engine/youtube-player';
import { formatLyrics, keepBars, parseLyrics, placeLine, tapLine, timeByBars, type LyricLine } from './lyrics';
import { LyricsLane } from './lyrics-lane';
import { lyricSearch, parseShareHash, searchName, shareHash, tabSearches, youtubeId, type Shared } from './links';
import { deleteSong, getAudio, getSong, listSongs, newSong, saveAudio, saveSong, type Song, type TabDoc } from './store';
import { addBar, copyBar, deleteBar, isolate, moveNote, pasteBar, removeNote, setFret, shiftPins, systems, toggleMark, type Cell, type Edited, type TabText } from './tabs/edit';
import { extractTab } from './tabs/extract';
import { movePins, playOrder } from './tabs/repeats';
import { fingerprint, matchRecordings } from './match';
import { Guide } from './tabs/guide';
import type { GuideNote, TabView } from './tabs/tabview';
import { findOnsets, nearest } from './onsets';
import type { Assembled } from './picture/assemble';
import type { ReadPage } from './picture/pages';
import { digits } from './tabs/line';
import { TabStrip } from './tabs/strip';
import type { TextTab } from './tabs/text-tab';
import { addPin, formatTime, placePin, TimeMap, trainerSpeed, type Loop } from './timeline';
import { computeWave } from './peaks';
import { Waveform } from './waveform';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const click = (id: string, fn: () => unknown) => $(id).addEventListener('click', () => { void fn(); });
function button(label: string, onclick: () => void, title = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label; b.title = title; b.onclick = onclick;
  return b;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');

let song: Song | null = null;
let songAudio: Blob | null = null;
let player: Player | null = null;
let tab: TabView | null = null;
let map = new TimeMap([], 1);
let trainerLoops = 0;
let lastPos = 0;
let jumpedAt = 0;
/** Guards against a slow load finishing after the user has opened something else. */
let session = 0;
const wave = new Waveform($<HTMLCanvasElement>('wave'), $<HTMLCanvasElement>('overview'));
/** One instrument's tab. Scores are only drawn while they are the active part, so they have a `view` only then. */
interface Part { doc: TabDoc; view: TabView | null; map: TimeMap; strip: TabStrip; guide: Guide; notes: GuideNote[]; row: HTMLElement; canvas: HTMLCanvasElement; host: HTMLElement }
let parts: Part[] = [];
/** The part that the controls below work on. `tab`, `map` and `strip` are its view, timing and strip. */
let active: Part | null = null;
const lane = new LyricsLane($<HTMLCanvasElement>('lyrics'), wave);
const noStrip = new TabStrip(document.createElement('canvas'), wave);
let strip = noStrip;
let guideVolume = 0.5;
const quiet = () => { for (const p of parts) p.guide.reset(); };
let onsets: number[] = [];

// ---------- messages and saving ----------
function notify(message: string): void { $('notice').hidden = !message; $('notice').querySelector('span')!.textContent = message; }
$('notice').querySelector('button')!.onclick = () => notify('');
const fail = (e: unknown) => notify(e instanceof Error ? e.message : String(e));

let saveTimer = 0;
function save(): void { clearTimeout(saveTimer); saveTimer = window.setTimeout(flush, 150); }
function flush(): void {
  clearTimeout(saveTimer);
  if (song) saveSong(song).catch(() => notify('This browser is not letting Woodshed save. Your settings will be lost when you close the page.'));
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

// ---------- library ----------
async function showLibrary(): Promise<void> {
  session++;
  flush();
  closeSong();
  $('library').hidden = false; $('practice').hidden = true; input('title').hidden = true; $('share').hidden = $('export').hidden = $('send').hidden = true;
  document.title = 'Woodshed';
  const songs = await listSongs().catch(() => [] as Song[]);
  $('recent').hidden = !songs.length;
  $('songs').replaceChildren(...songs.map(s => {
    const li = document.createElement('li'), open = button(s.title, () => { void openSaved(s.id); }), small = document.createElement('small');
    open.className = 'name';
    small.textContent = [s.kind === 'youtube' ? 'YouTube' : s.needs ? 'needs your copy of the audio' : 'file', s.tabs.length > 1 ? `${s.tabs.length} parts` : s.tab ? 'tab' : '', s.lyrics ? 'lyrics' : ''].filter(Boolean).join(', ');
    open.append(small);
    li.append(open, ...(s.kind === 'file' && !s.needs ? [button('Export audio', () => { void exportAudio(s); })] : []), button('Remove', async () => {
      if (confirm(`Remove “${s.title}” with its loops and tab from this browser?`)) { await deleteSong(s.id); void showLibrary(); }
    }));
    return li;
  }));
}

function closeSong(): void {
  dropParts();
  timing = false;
  player?.destroy(); player = null;
  song = null; songAudio = null; onsets = [];
  wave.wave = null; wave.duration = 0; wave.loop = null; wave.pins = [];
  input('trainer').checked = false;
  setSyncing(false); setEditing(false);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}

async function openSaved(id: string): Promise<void> {
  try {
    const saved = await getSong(id);
    if (!saved) throw new Error('That song is no longer saved here.');
    const audio = saved.kind === 'file' ? await getAudio(id) : undefined;
    if (saved.kind === 'file' && !audio) { askForAudio(saved); return; }
    await openSong(saved, audio);
  } catch (e) { fail(e); }
}

async function openFile(file: File): Promise<void> {
  const id = `file:${file.name}:${file.size}`;
  const saved = await getSong(id).catch(() => undefined);
  if (!await openSong(saved ?? newSong({ id, title: file.name.replace(/\.[^.]+$/, ''), kind: 'file' }), file)) return;
  keepAudio(id, file).catch(() => notify('There is no room to keep this song in the browser. You can practise now, but will need to open the file again next time.'));
}

/** Hands the stored audio over as an ordinary file, exactly as it was recorded or opened. */
async function exportAudio(s: Song): Promise<void> {
  try {
    const audio = s === song && songAudio ? songAudio : await getAudio(s.id);
    if (!audio) throw new Error('The audio for that song is no longer saved here.');
    download(audio, s.title, (audio instanceof File && /\.\w{2,5}$/.exec(audio.name)?.[0]) || '.wav');
  } catch (e) { fail(e); }
}
function download(data: Blob, title: string, extension: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(data);
  link.download = `${title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/[. ]+$/, '') || 'Song'}${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// ---------- sharing ----------
/** Saves the open song as one file that another Woodshed can open. */
async function sendSong(withAudio: boolean): Promise<void> {
  const s = song, audio = songAudio;
  if (!s) return;
  s.origin ??= crypto.randomUUID();
  save();
  const print = audio && fingerprint(await decode(audio));
  download(await pack(s, print, withAudio ? audio : null), s.title, EXTENSION);
}
/** The song that the next audio file or recording belongs to. */
let wanted: Song | null = null;
function askForAudio(s: Song): void {
  s.needs ??= { print: null };
  wanted = s;
  $('need-title').textContent = s.title;
  $<HTMLDialogElement>('need').showModal();
}
async function attachAudio(s: Song, audio: Blob): Promise<void> {
  if (await openSong(s, audio)) await keepAudio(s.id, audio).catch(() => notify('There is no room to keep this song’s audio in the browser. You can practise now, but will need to add it again next time.'));
}
/** Moves shared sync points onto this copy of the recording. False when it is the wrong one. */
function fitToAudio(s: Song, buffer: AudioBuffer): string | false {
  const print = s.needs?.print, timed = s.tabs.some(t => t.pins.length) || s.sections.length || s.loop || s.lyrics?.some(l => l.t !== null);
  const fit = print && matchRecordings(print, fingerprint(buffer));
  if (print && !fit && !confirm('This does not sound like the recording the song was shared with. Use it anyway?')) return false;
  delete s.needs;
  if (fit) retime(s, fit);
  return !print || !timed ? '' : fit ? 'Your copy matches, and everything has been lined up with it.' : 'The tab, lyrics and loops may start early or late with this recording. Drag a tab note or a line of lyrics to where you hear it to put that right.';
}
async function openShared(file: File): Promise<void> {
  try {
    const { song: s, audio, print } = await unpack(file);
    const mine = (await listSongs()).find(o => o.origin === s.origin || (s.videoId && o.videoId === s.videoId));
    let own: Blob | undefined;
    if (mine) {
      const dialog = $<HTMLDialogElement>('clash');
      $('clash-title').textContent = mine.title;
      dialog.returnValue = '';
      dialog.showModal();
      await new Promise(r => dialog.addEventListener('close', r, { once: true }));
      if (!dialog.returnValue) return;
      if (dialog.returnValue === 'update') { s.id = mine.id; own = await getAudio(mine.id); }
    } else if (s.videoId) s.id = `yt:${s.videoId}`;
    if (s.kind === 'youtube') { await openSong(s); return; }
    if (audio) { await attachAudio(s, audio); return; }
    s.needs = { print };
    if (own) { await attachAudio(s, own); return; }
    await saveSong(s);
    await showLibrary();
    askForAudio(s);
  } catch (e) { fail(e); }
}
/** Stores audio, and asks the browser not to clear it when disk space runs low. */
async function keepAudio(id: string, audio: Blob): Promise<void> {
  void navigator.storage?.persist?.().catch(() => false);
  await saveAudio(id, audio);
}

async function openRecording(audio: Blob, target: Song | null): Promise<void> {
  if (target) { await attachAudio(target, audio); return; }
  const id = `rec:${Date.now()}`;
  const when = new Date().toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  if (!await openSong(newSong({ id, title: `Recording, ${when}`, kind: 'file' }), audio)) return;
  // Name it now: the title is also what the tab search uses.
  input('title').focus(); input('title').select();
  try { await keepAudio(id, audio); }
  catch { notify('There is no room to keep this recording in the browser. You can practise now, but it will be gone when you close the page.'); }
}

async function openYouTube(videoId: string, shared?: Shared): Promise<void> {
  const id = `yt:${videoId}`;
  const s = (await getSong(id).catch(() => undefined)) ?? newSong({ id, title: 'YouTube video', kind: 'youtube', videoId });
  if (shared) { s.speed = shared.speed; s.semitones = shared.semitones; s.cents = 0; s.loop = shared.loop; }
  if (!await openSong(s) || s.title !== 'YouTube video') return;
  try {
    const info = await (await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`)).json() as { title: string };
    if (s.title !== 'YouTube video') return;
    s.title = info.title;
    if (song === s) { showTitle(); save(); } else void saveSong(s);
  } catch { /* the title stays editable */ }
}

async function openSong(next: Song, audio?: Blob): Promise<boolean> {
  flush();
  closeSong();
  const mine = ++session;
  notify('');
  $('library').hidden = true; $('practice').hidden = false; input('title').hidden = false; $('share').hidden = next.kind !== 'youtube'; $('export').hidden = next.kind !== 'file'; $('send').hidden = false;
  song = next; songAudio = audio ?? null;
  song.opened = Date.now();
  $('video').hidden = next.kind !== 'youtube';
  $<HTMLButtonElement>('play').disabled = true;
  $('play').textContent = 'Loading…';
  showTitle(); renderAll(); renderLyrics();
  await openParts().catch(fail);
  if (mine !== session) return false;
  let message = '';
  try {
    let loaded: Player;
    if (audio) {
      const buffer = await decode(audio);
      if (mine !== session) return false;
      if (next.needs) { const fitted = fitToAudio(next, buffer); if (fitted === false) { song = null; await showLibrary(); return false; } message = fitted; }
      wave.wave = computeWave(buffer);
      onsets = findOnsets(buffer);
      loaded = await FilePlayer.create(buffer);
    } else {
      const yt = await YouTubePlayer.create($('video'), next.videoId!);
      yt.onerror = notify;
      yt.onretuneend = () => { if (song === next) { song.semitones = 0; song.cents = 0; changed(); notify('The player window closed, so the video is back at its original pitch.'); } };
      loaded = yt;
    }
    if (mine !== session) { loaded.destroy(); return false; }
    player = loaded;
  } catch (e) {
    if (mine === session) { await showLibrary(); fail(e); }
    return false;
  }
  player.onchange = () => { wave.setDuration(player?.duration ?? 0); rebuildMap(); renderLyrics(); renderTransport(); };
  $<HTMLButtonElement>('play').disabled = false;
  wave.setDuration(player.duration);
  rebuildMap(); renderLyrics();
  if (song.loop && song.loop.a >= player.duration && player.duration) song.loop = null;
  if (player instanceof YouTubePlayer && pitch()) {
    song.semitones = 0; song.cents = 0;
    notify('This song was retuned last time. Change the pitch again to reconnect the YouTube player.');
  }
  player.setVolume(song.volume);
  changed();
  if (song.loop) jump(song.loop.a);
  if (message) notify(message);
  return true;
}
async function decode(audio: Blob): Promise<AudioBuffer> {
  try { return await audioContext().decodeAudioData(await audio.arrayBuffer()); }
  catch { throw new Error('This browser cannot decode that file. Try an MP3, WAV, FLAC or M4A.'); }
}

// ---------- applying settings ----------
const pitch = () => (song ? song.semitones + song.cents / 100 : 0);
/** Semitones that what you hear lies above the tab of a part: the Pitch setting, and a recording in another key than its tab. */
const above = (p: Part) => (song?.semitones ?? 0) + (p.doc.shift ?? 0);
let applyTimer = 0;
/** Pushes speed, pitch and loop to the player. Coalesced, because sliders fire faster than the audio thread should be rescheduled. */
function changed(): void {
  renderAll(); save();
  clearTimeout(applyTimer);
  applyTimer = window.setTimeout(() => {
    if (!player || !song) return;
    player.setSpeed(song.speed / 100);
    player.setPitch(pitch());
    quiet();
  }, 90);
}
function setSpeed(percent: number): void { if (song) { const step = song.kind === 'youtube' ? 5 : 1; song.speed = clamp(Math.round(percent / step) * step, 25, 150); changed(); } }
function setLoop(loop: Loop | null): void {
  if (!song) return;
  song.loop = loop;
  trainerLoops = 0; jumpedAt = performance.now();
  if (!loop) input('trainer').checked = false;
  player?.setLoop(loop);
  changed();
}
function jump(t: number): void {
  if (!player) return;
  tapNext = null;
  jumpedAt = performance.now();
  const to = clamp(t, 0, Math.max(0, player.duration - 0.05));
  player.seek(to);
  wave.reveal(to);
  quiet();
}
function togglePlay(): void {
  if (!player) return;
  jumpedAt = performance.now();
  if (player.playing) player.pause(); else player.play();
  quiet();
}
async function changePitch(semitones: number, cents: number): Promise<void> {
  if (!song) return;
  if (player instanceof YouTubePlayer && !player.retuning) {
    if (semitones === 0 && cents === 0) return;
    if (!canRetune()) { notify('Retuning YouTube needs Chrome or Edge on a computer. Speed and looping work here, and song files can be retuned in any browser.'); renderAll(); return; }
    $('rt-error').textContent = ''; $('rt-open-state').textContent = '';
    $<HTMLButtonElement>('rt-share').disabled = true;
    const dialog = $<HTMLDialogElement>('retune');
    dialog.showModal();
    await new Promise(r => dialog.addEventListener('close', r, { once: true }));
    if (!(player instanceof YouTubePlayer) || !song) return;
    if (!player.retuning) { renderAll(); await player.endRetune(); return; }
  }
  song.semitones = clamp(semitones, -12, 12); song.cents = clamp(cents, -50, 50);
  changed();
}
async function retuneStep(step: 'openWindow' | 'capture'): Promise<void> {
  if (!(player instanceof YouTubePlayer)) return;
  $('rt-error').textContent = '';
  try {
    if (step === 'openWindow') $('rt-open-state').textContent = 'Opening…';
    await player[step]();
    if (step === 'openWindow') { $('rt-open-state').textContent = 'Open'; $<HTMLButtonElement>('rt-share').disabled = false; }
    else $<HTMLDialogElement>('retune').close();
  } catch (e) {
    $('rt-error').textContent = (e as Error).message;
    if (step === 'openWindow') $('rt-open-state').textContent = '';
  }
}

// ---------- recording ----------
let recorder: Recorder | null = null;
let recTimer = 0;
let lastHeard = 0;
function recordView(live: boolean, error = ''): void {
  $('rec-setup').hidden = live; $('rec-live').hidden = !live; $('rec-error').textContent = error;
}
async function startRecording(): Promise<void> {
  const start = $<HTMLButtonElement>('rec-start');
  start.disabled = true;
  recordView(false);
  try {
    const rec = await Recorder.start();
    if (!$<HTMLDialogElement>('record').open) { rec.cancel(); return; }
    recorder = rec;
    lastHeard = 0;
    rec.onend = () => { void stopRecording(rec.seconds >= MAX_MINUTES * 60 ? `Recording stopped at the ${MAX_MINUTES} minute limit.` : ''); };
    recordView(true);
    recTimer = window.setInterval(() => {
      const peak = rec.takePeak(), now = performance.now();
      if (peak > 0.002) lastHeard = now;
      const meter = $<HTMLMeterElement>('rec-level');
      meter.value = Math.max(Math.sqrt(peak), meter.value * 0.8); // falls back gently, as sound arrives in bursts
      $('rec-time').textContent = formatTime(rec.seconds);
      $('rec-status').textContent = lastHeard && now - lastHeard < 3000 ? 'Recording. Press Stop when the song ends.' : lastHeard ? 'It has gone quiet. Finished?' : 'Listening. Start the song now.';
    }, 100);
  } catch (e) { recordView(false, (e as Error).message); }
  finally { start.disabled = false; }
}
async function stopRecording(message = ''): Promise<void> {
  const rec = recorder;
  if (!rec) return;
  recorder = null;
  clearInterval(recTimer);
  try {
    const audio = await rec.finish(), target = wanted;
    recordView(false);
    $<HTMLDialogElement>('record').close();
    await openRecording(audio, target);
    if (message) notify(message);
  } catch (e) { recordView(false, (e as Error).message); }
}
function discardRecording(): void { clearInterval(recTimer); recorder?.cancel(); recorder = null; recordView(false); }

// ---------- rendering ----------
function showTitle(): void {
  if (!song) return;
  input('title').value = song.title;
  document.title = `${song.title} · Woodshed`;
  input('tab-query').value = searchName(song.title);
  renderLinks();
  $<HTMLAnchorElement>('lyrics-find').href = lyricSearch(searchName(song.title));
}
function renderTransport(): void {
  const label = player?.ad ? 'Ad playing…' : player?.playing ? 'Pause' : 'Play';
  if ($('play').textContent !== label) $('play').textContent = label;
}
function renderAll(): void {
  if (!song) return;
  if (player) renderTransport();
  input('speed').step = song.kind === 'youtube' ? '5' : '1';
  input('speed').value = String(song.speed);
  $('speed-out').textContent = `${song.speed}%`;
  $('pitch-out').textContent = song.semitones ? `${signed(song.semitones)} semitone${Math.abs(song.semitones) === 1 ? '' : 's'}` : 'Original';
  input('cents').value = String(song.cents);
  for (const p of parts) p.strip.retune(above(p));
  $('cents-out').textContent = `${signed(song.cents)}¢`;
  $('pitch-hint').textContent =
    song.semitones === 0 ? 'Song in E♭ tuning? Use +1 to play it in standard.' :
    song.semitones > 0 ? `A song tuned ${song.semitones} down now fits standard tuning.` : `Fits a guitar tuned ${-song.semitones} below the record.`;
  input('volume').value = String(song.volume);
  const loop = song.loop;
  $('loop-out').textContent = loop ? `${formatTime(loop.a)} – ${formatTime(loop.b)}` : 'Off';
  $('to-loop').hidden = !loop;
  for (const id of ['loop-clear', 'loop-save', 'zoom-loop']) $<HTMLButtonElement>(id).disabled = !loop;
  wave.loop = loop;
  $('sections').replaceChildren(...song.sections.map((s, i) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.append(button(s.name, () => { setLoop({ a: s.a, b: s.b }); jump(s.a); }, `${formatTime(s.a)} – ${formatTime(s.b)}`));
    const x = button('×', () => { song!.sections.splice(i, 1); changed(); });
    x.setAttribute('aria-label', `Delete ${s.name}`);
    chip.append(x);
    return chip;
  }));
  for (const key of ['from', 'to', 'step', 'every'] as const) if (document.activeElement !== $(`tr-${key}`)) input(`tr-${key}`).value = String(song.trainer[key]);
  input('trainer').disabled = !loop;
  $('trainer-out').textContent = !loop ? 'Set a loop first' : input('trainer').checked ? `Loop ${trainerLoops + 1}` : '';
  renderPins();
}

// ---------- tabs ----------
function renderLinks(): void {
  const name = input('tab-query').value.trim();
  $('tab-links').replaceChildren(...(name ? tabSearches(name, $<HTMLSelectElement>('tab-inst').value as 'guitar' | 'bass') : []).map(l => {
    const li = document.createElement('li'), a = document.createElement('a'), note = document.createElement('span');
    a.href = l.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = l.label; note.textContent = ` ${l.note}`;
    li.append(a, note);
    return li;
  }));
}
// ---------- parts ----------
function dropParts(): void {
  for (const p of parts) { p.guide.reset(); p.view?.destroy(); p.strip.destroy(); p.row.remove(); }
  parts = []; active = null; tab = null; strip = noStrip; undone = []; tapNext = null; adding = false;
  $('tab-host').replaceChildren();
}
async function openParts(): Promise<void> {
  const mine = session, s = song!;
  dropParts();
  renderParts();
  setSyncing(false); setEditing(false); showOriginal(false);
  let trouble: unknown;
  for (const doc of [...s.tabs]) {
    try { const p = await loadPart(doc); if (mine !== session) { p.strip.destroy(); return; } parts.push(p); $('strips').append(p.row); }
    catch (e) { if (mine !== session) return; trouble = e; s.tabs = s.tabs.filter(t => t !== doc); if (s.tab === doc) s.tab = null; }
  }
  await activate(parts.find(p => p.doc === s.tab) ?? parts[0] ?? null);
  zoomToTab = parts.some(p => p.view?.line);
  if (trouble) throw trouble;
}
/** Puts a part on the timeline, without making it the active one. */
async function loadPart(doc: TabDoc): Promise<Part> {
  const row = document.createElement('div'), head = document.createElement('div'), canvas = document.createElement('canvas'), host = document.createElement('div');
  row.className = 'part'; head.className = 'part-head'; canvas.className = 'strip';
  canvas.setAttribute('aria-label', 'Tab on the song’s timeline. Click a note to jump to it, drag it to where it sounds.');
  row.append(head, canvas);
  const p: Part = { doc, view: null, map: new TimeMap([], 1), strip: new TabStrip(canvas, wave), guide: new Guide(), notes: [], row, canvas, host };
  p.guide.volume = guideVolume;
  if (doc.kind === 'text') {
    const first = !doc.repeats || !doc.replays;
    await mount(p);
    if (first) save();
    doc.pins = doc.pins.map(q => ({ ...q, s: p.view!.line!.toLines(p.view!.line!.toBars(q.s)) }));
  } else canvas.hidden = true;
  wire(p);
  return p;
}
function wire(p: Part): void {
  const st = p.strip;
  st.ontouch = () => { if (p !== active) void activate(p); };
  st.onpick = s => { onPick(s); if (syncing() && player) wave.reveal(player.position()); };
  st.ongrip = s => jump(p.map.toAudio(p.view!.line!.toBars(s)));
  st.snap = (t, reach) => nearest(onsets, t, reach) ?? t;
  st.ondrag = (note, t, near) => { dragged = placePin(p.doc.pins, note.s, t, near); rebuildMap(dragged); };
  st.ondrop = commit => { if (commit && dragged) setPins(dragged, true); else rebuildMap(); dragged = null; };
  st.onrelease = (note, near) => setPins(p.doc.pins.filter(q => Math.abs(q.s - note.s) > near), true);
  st.onplace = c => { (document.activeElement as HTMLElement | null)?.blur(); st.cursor = c; typed.digit = ''; renderCursor(); };
}
/** Makes a part the one that the controls work on. */
async function activate(p: Part | null): Promise<void> {
  const mine = session, old = active;
  if (old && old !== p) { old.strip.cursor = null; if (old.doc.kind === 'score') { quiet(); old.view?.destroy(); old.view = null; old.host.replaceChildren(); } }
  active = p; adding = false; tapNext = null; typed.digit = '';
  strip = p?.strip ?? noStrip; tab = p?.view ?? null;
  if (song) song.tab = p?.doc ?? null;
  if (p && p.host.parentNode !== $('tab-host')) $('tab-host').replaceChildren(p.host);
  if (p?.doc.kind === 'score' && !p.view) {
    setEditing(false);
    try {
      // The score engine is large, so only load it when a score is opened.
      $('tab-scroll').hidden = false;
      const { ScoreTab } = await import('./tabs/score-tab');
      if (mine !== session || active !== p) return;
      p.view = tab = new ScoreTab(p.host, $('tab-scroll'), p.doc.data as Uint8Array, p.doc.track);
      p.notes = p.view.notes;
      p.view.onpick = onPick;
    } catch (e) { if (mine === session) await removePart(p); throw e; }
  }
  if (p) p.map = mapOf(p, p.doc.pins);
  rebuildMap(); renderParts(); renderPins(); renderCursor();
}
async function removePart(p: Part): Promise<void> {
  if (!song) return;
  // Lyrics that went by this part stay where they are now.
  if (p === sungPart()) { song.lyrics = (p.doc.pins.length ? sungLines() : song.lyrics)?.map(({ t, text }) => ({ t, text })); }
  const at = parts.indexOf(p);
  p.guide.reset(); p.view?.destroy(); p.view = null; p.strip.destroy(); p.row.remove(); p.host.remove();
  parts = parts.filter(x => x !== p); song.tabs = song.tabs.filter(t => t !== p.doc);
  undone = [];
  if (!parts.length) { setSyncing(false); setEditing(false); }
  if (active === p) { active = null; await activate(parts[Math.min(Math.max(0, at), parts.length - 1)] ?? null); }
  renderLyrics();
  save();
}
/** Parts written with the same bars belong to one performance, so they share their sync points. */
const linked = (a: Part, b: Part) => { const x = a.view?.line, y = b.view?.line; return a !== b && !!x && !!y && !a.doc.own && !b.doc.own && sameBars(a, b); };
const sameBars = (a: Part, b: Part) => { const x = a.view?.line, y = b.view?.line; return !!x && !!y && x.bars.length === y.bars.length && Math.abs(x.total - y.total) < 1e-6; };
const convert = (pins: TabDoc['pins'], a: Part, b: Part) => pins.map(p => ({ ...p, s: b.view!.line!.toLines(a.view!.line!.toBars(p.s)) }));
const partName = (p: Part) => p.doc.part || p.doc.name;
/** "Guitar", then "Guitar 2"… */
function freshName(base: string): string { const taken = new Set(parts.map(partName)); for (let n = 1; ; n++) { const name = n > 1 ? `${base} ${n}` : base; if (!taken.has(name)) return name; } }
let adding = false;
function renderParts(): void {
  const p = active, line = p?.view?.line, find = adding || !p;
  $('tab-find').hidden = !find; $('add-cancel').hidden = !adding;
  $('tab-bar').hidden = !p || adding;
  if (find) { $('sync-panel').hidden = $('edit-panel').hidden = $('tab-scroll').hidden = true; }
  for (const x of parts) {
    x.row.classList.toggle('active', x === p && parts.length > 1);
    x.canvas.hidden = !x.view?.line || !!x.doc.folded;
    if (x.view?.line && x.canvas.dataset.line !== String(x.view.line.rows)) x.canvas.dataset.line = String(x.view.line.rows);
    const head = x.row.firstElementChild as HTMLElement, name = button(partName(x), () => { void activate(x).catch(fail); }, 'Work on this part');
    name.className = 'part-name';
    const hear = button('Hear', () => setHeard(x, !x.doc.heard), 'Play this part’s notes along with the song'), fold = button(x.doc.folded ? 'Show' : 'Hide', () => { x.doc.folded = !x.doc.folded; renderParts(); save(); });
    hear.setAttribute('aria-pressed', String(!!x.doc.heard)); hear.setAttribute('aria-label', `Hear ${partName(x)}`); fold.setAttribute('aria-label', `${fold.textContent} ${partName(x)}`);
    const chords = button('Chords', () => setChords(x, !x.doc.chords), 'Show chord names above this part');
    chords.setAttribute('aria-pressed', String(!!x.doc.chords)); chords.setAttribute('aria-label', `Chord names for ${partName(x)}`); chords.hidden = !x.view?.line || !!x.doc.folded;
    hear.hidden = !x.view; fold.hidden = !x.view?.line;
    const note = document.createElement('span'); note.textContent = x.doc.kind === 'score' ? 'score, shown below while it is selected' : '';
    head.replaceChildren(name, note, chords, hear, fold);
    head.hidden = parts.length < 2;
  }
  renderHint();
  if (!p || find) return;
  input('part-name').value = partName(p);
  const count = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
  $('tab-name').textContent = [p.doc.name, ...count(p.doc.repeats?.length ?? 0, 'repeat', 'repeats'), ...count(p.doc.replays?.filter(r => r.times).length ?? 0, 'section replayed', 'sections replayed')].join(' · ');
  const select = $<HTMLSelectElement>('track'), tracks = tab?.tracks ?? [];
  select.replaceChildren(...tracks.map(t => new Option(t.name, String(t.index))));
  select.value = String(tab?.shown ?? 0);
  select.hidden = tracks.length < 2;
  for (const id of ['original', 'tap', 'edit']) $(id).hidden = !line;
  $('align').hidden = !songAudio;
  input('guide').checked = !!p.doc.heard;
  $('chords-wrap').hidden = !line; input('chords').checked = !!p.doc.chords;
  $('tab-scroll').hidden = !!line && $('original').getAttribute('aria-pressed') !== 'true';
  const others = parts.filter(x => x !== p && x.view?.line);
  $('same-wrap').hidden = !others.some(x => sameBars(p, x));
  input('same').checked = !p.doc.own;
  $('same-note').textContent = line && others.length && !others.some(x => sameBars(p, x)) ? `This part has ${line.bars.length} bars and the others do not, so it is synced on its own.` : '';
  $('sync-how').textContent = line
    ? 'Drag any note until it sits under its sound. The first one places the tab, the second sets its tempo, and more follow a band that drifts. Or go to where you hear a note, then click that note. Or press T on the first beat of each bar while the song plays.'
    : 'Play the song. When you hear a note you can spot in the tab, pause there and click that note. Do it once near the start and once near the end; add more wherever the band drifts.';
}
function setHeard(p: Part, on: boolean): void { p.doc.heard = on; quiet(); renderParts(); save(); }
function setChords(p: Part, on: boolean): void { p.doc.chords = on; p.strip.show(p.view?.line ?? null, on, above(p)); renderParts(); save(); }
function showOriginal(on: boolean): void {
  $('original').setAttribute('aria-pressed', String(on));
  if (!tab?.line) return;
  $('tab-scroll').hidden = !on;
  if (on) (tab as TextTab).show();
}
/** Draws a text part from its text; also used after every change to it. */
async function mount(p: Part): Promise<void> { TextTabKind ??= (await import('./tabs/text-tab')).TextTab; remount(p); }
let TextTabKind: typeof TextTab | null = null;
function remount(p: Part): void {
  const { doc } = p, view = new TextTabKind!(p.host, $('tab-scroll'), doc.data as string, doc.repeats, doc.replays);
  let order = view.order, drawn = view.line;
  if (!doc.repeats || !doc.replays) {
    // First opening, or saved by a version that did not know about repeats or replays: keep its sync points on their notes.
    doc.pins = movePins(doc.pins, playOrder(new Set(order).size, doc.repeats ?? []), order);
    doc.repeats = view.repeats;
    doc.replays = view.replays;
  }
  const show = () => {
    drawn = view.line;
    p.strip.show(view.line, doc.chords, above(p));
    const l = view.line, open = openStrings(l.names), end = new Map<number, number>();
    p.notes = l.notes.filter(n => !n.held).reverse().flatMap(n => {
      const until = end.get(n.row) ?? l.total, fret = digits(n.text);
      end.set(n.row, n.at);
      return /^\d+$/.test(fret) ? [{ s: n.at, len: Math.min(0.5, until - n.at), key: (n.rows === l.rows ? open : openStrings(l.names.slice(0, n.rows)))[n.row] + Number(fret), velocity: 95 }] : [];
    }).reverse();
  };
  view.onpick = onPick;
  view.onarranged = () => {
    remember();
    const words = wordPins(p, drawn);
    const pins = movePins(doc.pins, order, view.order), was = order;
    doc.repeats = view.repeats;
    doc.replays = view.replays;
    order = view.order;
    p.strip.cursor = null;
    show();
    moveWords(p, words, w => movePins(w, was, view.order));
    renderParts(); renderCursor();
    setPins(pins);
  };
  p.view = view;
  if (p === active) tab = view;
  show();
}
/** @param words lyrics that go by the bars of this tab */
async function useTab(kind: TabDoc['kind'], name: string, data: Uint8Array | string, words?: LyricLine[]): Promise<void> {
  if (!song) return;
  const mine = session, doc: TabDoc = { kind, name, data, track: -1, pins: [] };
  try {
    const p = await loadPart(doc);
    if (mine !== session) { p.strip.destroy(); return; }
    const line = p.view?.line, bass = line ? line.rows <= 5 : $<HTMLSelectElement>('tab-inst').value === 'bass';
    doc.part = freshName(bass ? 'Bass' : 'Guitar');
    song.tabs.push(doc); parts.push(p); undone = [];
    $('strips').append(p.row);
    const mate = parts.find(x => linked(p, x) && x.doc.pins.length);
    if (mate) { doc.pins = convert(mate.doc.pins, mate, p); doc.shift = mate.doc.shift; }
    zoomToTab ||= !!line && parts.length === 1;
    if (words) { for (const x of song.tabs) delete x.sung; doc.sung = true; song.lyrics = words; }
    showOriginal(false); setSyncing(false); setEditing(false);
    await activate(p);
    if (words) renderLyrics();
    save();
    $('align-out').textContent = mate ? `Uses the same timing as ${partName(mate)}, because it has the same bars.` : '';
    // Two or three bars would fit almost anywhere, so leave those for the button.
    if (!mate && line && songAudio && player && line.bars.length >= 4 && line.notes.length >= 12) void autoAlign();
  } catch (e) { fail(e); }
}
async function openTabFile(file: File): Promise<void> {
  if (/\.(txt|tab)$/i.test(file.name)) await useTab('text', file.name, await file.text());
  else await useTab('score', file.name, new Uint8Array(await file.arrayBuffer()));
}

// ---------- auto-align ----------
/** The tab's notes and bars, in the units time runs evenly in. */
function alignInput(): AlignInput | null {
  if (!tab) return null;
  const line = tab.line, hand = (song?.tab?.pins ?? []).filter(p => !p.auto);
  if (line) {
    // Every part that shares this timing helps to find it.
    const notes = [active!, ...parts.filter(p => linked(active!, p))].flatMap(p => p.notes.map(n => ({ at: n.s, key: n.key }))).sort((a, b) => a.at - b.at);
    return { notes, bars: line.bars, total: line.total, fixed: hand.map(p => ({ t: p.t, at: toMusic(p.s) })) };
  }
  // A score knows its own rhythm, so take it two seconds at a time.
  const end = tab.notes.reduce((n, x) => Math.max(n, x.s + x.len), 0) / SCORE_UNIT;
  return { notes: tab.notes.map(n => ({ at: n.s / SCORE_UNIT, key: n.key })), bars: Array.from({ length: Math.ceil(end) }, (_, i) => i), total: Math.max(1, end), fixed: hand.map(p => ({ t: p.t, at: p.s / SCORE_UNIT })) };
}
const SCORE_UNIT = 2;
async function autoAlign(): Promise<void> {
  const s = song, doc = song?.tab, audio = songAudio, input = alignInput();
  if (!s || !doc || !audio || !input) return;
  const go = $<HTMLButtonElement>('align'), out = $('align-out'), view = tab;
  go.disabled = true;
  out.textContent = 'Listening for the tab’s notes…';
  let message = '';
  const together = parts.filter(p => active && linked(active, p)).length;
  try {
    const found = await inWorker(await decode(audio), input);
    // The tab may have been changed or put away in the meantime.
    if (song !== s || s.tab !== doc || tab !== view) return;
    if (!found || (!found.found && !input.fixed.length)) message = 'Could not hear this tab in the recording, so nothing was moved. Drag its notes into place instead.';
    else {
      const unit = doc.kind === 'text' ? 1 : SCORE_UNIT;
      let pins: TabDoc['pins'] = found.pins.map(p => ({ t: p.t, s: fromMusic(p.at * unit), auto: p.sure ? 'sure' : 'unsure' }));
      for (const p of doc.pins.filter(p => !p.auto)) pins = addPin(pins, p);
      remember();
      for (const p of parts) if (p === active || linked(active!, p)) { p.doc.shift = found.shift; p.strip.retune(above(p)); }
      setPins(pins);
      const unsure = pins.filter(p => p.auto === 'unsure').length, key = Math.abs(found.shift);
      message = [`Lined up${together ? ` ${together + 1} parts` : ''} with ${pins.length} sync points.`, unsure ? `It was not sure about the ${unsure} orange ${unsure === 1 ? 'one' : 'ones'}.` : '', 'Drag any note, or a sync point’s own line, to correct it.',
        found.shift && s.semitones !== -found.shift ? `The recording is ${key} semitone${key === 1 ? '' : 's'} ${found.shift > 0 ? 'higher' : 'lower'} than the tab, so set Pitch to ${signed(-found.shift)} to play along.` : ''].filter(Boolean).join(' ');
    }
  } catch (e) { fail(e); }
  finally { go.disabled = false; if (song === s && tab === view) out.textContent = message; }
}
function inWorker(buffer: AudioBuffer, input: AlignInput): Promise<Alignment | null> {
  // Half the sample rate still holds every note a guitar plays.
  const step = Math.max(1, Math.round(buffer.sampleRate / 22050)), mono = new Float32Array(Math.floor(buffer.length / step)), channels = Math.min(2, buffer.numberOfChannels);
  for (let c = 0; c < channels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < mono.length; i++) for (let k = 0; k < step; k++) mono[i] += d[i * step + k] / step / channels; }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./align-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = e => { resolve(e.data as Alignment | null); worker.terminate(); };
    worker.onerror = () => { reject(new Error('Auto-align did not work on this song.')); worker.terminate(); };
    worker.postMessage({ mono, rate: buffer.sampleRate / step, input }, [mono.buffer]);
  });
}
function mapOf(p: Part, pins: TabDoc['pins']): TimeMap {
  const timed: TabDoc['pins'] = [];
  // Points saved in the padding around a bar line can share a musical position; two at once would mean no time passes.
  for (const q of pins) { const s = p.view?.line?.toBars(q.s) ?? q.s; if (!timed.length || s > timed.at(-1)!.s + 1e-6) timed.push({ t: q.t, s }); }
  return new TimeMap(timed, p.view?.defaultSlope(player?.duration ?? 0) ?? 1);
}
/** @param pins the active part's, while they are being dragged */
function rebuildMap(pins?: TabDoc['pins']): void {
  for (const p of parts) {
    const own = pins && p === active ? pins : pins && active && linked(active, p) ? convert(pins, active, p) : p.doc.pins;
    p.map = mapOf(p, own);
    p.strip.setMap(p.map, own);
  }
  map = active?.map ?? new TimeMap([], 1);
  if (song?.lyrics?.some(l => l.bar !== undefined)) lane.show(sungLines());
  wave.pins = (pins ?? active?.doc.pins ?? []).map(p => p.t);
}
/** Sync points are saved in the tab's units; time runs evenly in musical ones (bars, for a text tab). */
const toMusic = (s: number) => tab?.line?.toBars(s) ?? s;
const fromMusic = (m: number) => tab?.line?.toLines(m) ?? m;
/** One spelling for each musical moment: a bar line, its padding and the note after them are the same place. */
const settle = (s: number) => fromMusic(toMusic(s));
type Saved = Pick<TabDoc, 'data' | 'repeats' | 'replays' | 'pins'>;
/** Every part as it was, since a change to one can move the others. */
interface Moment { lyrics: LyricLine[] | undefined; active: TabDoc | null; parts: { doc: TabDoc; was: Saved }[] }
let undone: Moment[] = [];
function remember(): void {
  if (song) undone = [...undone.slice(-99), { lyrics: song.lyrics, active: active?.doc ?? null, parts: parts.map(({ doc }) => ({ doc, was: { data: doc.data, repeats: doc.repeats, replays: doc.replays, pins: doc.pins } })) }];
}
let zoomToTab = false;
function setPins(pins: TabDoc['pins'], undoable = false): void {
  if (!active) return;
  if (undoable) remember();
  for (const p of parts) if (linked(active, p)) p.doc.pins = convert(pins, active, p);
  active.doc.pins = pins;
  rebuildMap(); renderPins(); quiet(); save();
}
function renderPins(): void {
  const pins = song?.tab?.pins ?? [];
  $('undo').hidden = $('lyrics-undo').hidden = !undone.length;
  $('pins').replaceChildren(...pins.map(p => {
    const chip = document.createElement('span');
    chip.className = p.auto === 'unsure' ? 'chip unsure' : 'chip';
    const x = button('×', () => setPins(pins.filter(q => q !== p), true));
    x.setAttribute('aria-label', `Delete sync point at ${formatTime(p.t)}`);
    chip.append(button(formatTime(p.t), () => jump(p.t), p.auto === 'unsure' ? 'Auto-align was not sure about this one' : 'Jump to this sync point'), x);
    return chip;
  }));
}
function setSyncing(on: boolean): void {
  if (on) setEditing(false);
  $('sync-panel').hidden = !on;
  $('sync').setAttribute('aria-pressed', String(on));
  document.body.classList.toggle('syncing', on);
  tapNext = null;
}
const syncing = () => !$('sync-panel').hidden;
function onPick(s: number): void {
  if (!player || !song?.tab) return;
  if (editing()) return;
  if (syncing()) setPins(addPin(song.tab.pins, { t: player.position(), s: settle(s) }), true);
  else jump(map.toAudio(toMusic(s)));
}
async function undoTab(): Promise<void> {
  const last = undone.pop();
  if (!last || !song) return;
  song.lyrics = last.lyrics;
  for (const p of parts) {
    const was = last.parts.find(x => x.doc === p.doc)?.was, { doc } = p;
    if (!was) continue;
    const same = was.data === doc.data && was.repeats === doc.repeats && was.replays === doc.replays;
    Object.assign(doc, was);
    if (!same) redraw(p);
  }
  if (active?.doc !== last.active) await activate(parts.find(p => p.doc === last.active) ?? active);
  rebuildMap(); renderParts(); renderPins(); renderLyrics(); quiet(); save();
}

// ---------- lyrics ----------
/** Tapping along: which line comes next. */
let timing = false, nextLine = 0;
let draggedLines: LyricLine[] | null = null;
/** The part whose bars the lyrics go by. */
const sungPart = () => parts.find(p => p.doc.sung && p.view?.line);
const placedAs = (lines: LyricLine[]) => { const p = sungPart(); return p ? timeByBars(lines, bar => p.map.toAudio(bar)) : lines; };
const sungLines = () => placedAs(song?.lyrics ?? []);
/** Keeps lyrics on their bars while bars are added, removed or repeated. */
function moveWords(p: Part, before: TabDoc['pins'] | null, move: (pins: TabDoc['pins']) => TabDoc['pins']): void {
  const line = p.view?.line;
  if (!before || !line || !song?.lyrics) return;
  const now = new Map(move(before).map(q => [q.t, line.toBars(q.s)]));
  song.lyrics = song.lyrics.map((l, i) => (now.has(i) ? { ...l, bar: now.get(i)! } : l));
}
/** Where lyrics are in a part's own units, numbered through `t`; null when they do not go by it. */
const wordPins = (p: Part, line = p.view!.line!): TabDoc['pins'] | null => (p === sungPart() ? (song?.lyrics ?? []).flatMap((l, i) => (l.bar === undefined ? [] : [{ t: i, s: line.toLines(l.bar) }])) : null);
function renderLyrics(): void {
  const lines = song?.lyrics && sungLines();
  lane.show(lines ?? []);
  $('lyrics').hidden = $('lyrics-bar').hidden = !lines;
  $('lyrics-add').hidden = !!lines;
  if (!lines) return;
  const untimed = lines.filter(l => l.t === null).length;
  $('lyrics-time').setAttribute('aria-pressed', String(timing));
  $('lyrics-tap').hidden = !timing;
  $('lyrics-state').textContent = timing ? (lines[nextLine] ? `Press L, or the button, as this line starts: “${lines[nextLine].text}”` : 'That was the last line.')
    : sungPart() && !sungPart()!.doc.pins.length && !untimed ? 'The words go by the tab. Line the tab up with the song and they move with it.'
    : untimed ? `${untimed === lines.length ? 'No lines are' : `${untimed} of ${lines.length} lines are not`} timed yet. Drag lines to where they are sung, or press Time the lines and tap along.` : '';
}
function setLyrics(lines: LyricLine[] | undefined): void {
  if (!song) return;
  remember();
  song.lyrics = lines?.length ? lines : undefined;
  if (!song.lyrics) timing = false;
  renderLyrics(); renderPins(); save();
}
function openWords(): void {
  $<HTMLTextAreaElement>('words-text').value = formatLyrics(song?.lyrics ?? []);
  $<HTMLDialogElement>('words').showModal();
}
function setTiming(on: boolean): void {
  timing = on;
  // Carry on from the first line that has no time, or from here when all of them do.
  const lines = sungLines(), open = lines.findIndex(l => l.t === null);
  nextLine = open >= 0 ? open : Math.max(0, lane.starts.findIndex(t => t >= (player?.position() ?? 0) - 0.3));
  renderLyrics();
}
function tapWords(): void {
  const lines = song?.lyrics;
  if (!timing || !player || !lines?.[nextLine]) return;
  const index = nextLine++;
  setLyrics(tapLine(lines, index, player.position()));
}
lane.onpick = t => { if (timing) { nextLine = Math.max(0, lane.starts.indexOf(t)); renderLyrics(); } jump(t); };
lane.snap = (t, reach) => nearest(onsets, t, reach) ?? t;
lane.ondrag = (index, t) => { if (song?.lyrics) { const moved = placeLine(sungLines(), index, t)[index]; draggedLines = song.lyrics.map((l, i) => (i === index ? moved : l)); lane.show(placedAs(draggedLines)); } };
lane.ondrop = commit => { const to = draggedLines; draggedLines = null; if (commit && to) setLyrics(to); else renderLyrics(); };
click('lyrics-add', openWords);
click('lyrics-edit', openWords);
click('lyrics-undo', () => undoTab());
click('lyrics-time', () => setTiming(!timing));
click('lyrics-tap', tapWords);
click('lyrics-remove', () => { if (confirm('Remove the lyrics from this song?')) setLyrics(undefined); });
click('words-save', () => { setLyrics(keepBars(song?.lyrics ?? [], parseLyrics($<HTMLTextAreaElement>('words-text').value))); $<HTMLDialogElement>('words').close(); });
input('words-file').onchange = async () => { const f = input('words-file').files?.[0]; input('words-file').value = ''; if (f) $<HTMLTextAreaElement>('words-text').value = await f.text(); };

// ---------- editing the tab ----------
const editing = () => strip.editing;
let barCopied: string[] | null = null;
let typed = { at: 0, digit: '' };
function setEditing(on: boolean): void {
  if (on) setSyncing(false);
  for (const p of parts) { p.strip.editing = on; p.strip.cursor = null; }
  noStrip.editing = on && !parts.length;
  $('edit-panel').hidden = !on;
  $('edit').setAttribute('aria-pressed', String(on));
  if (on && player) wave.zoomTo(strip.readableSpan(player.position()));
  renderCursor(); renderHint();
}
function renderHint(): void {
  $('wave-hint').textContent = editing() ? 'Click a spot in the tab to edit it' : tab?.line ? 'Click to jump, drag to loop. Drag a tab note or sync line to where you hear it.' : 'Click to jump, drag to loop';
}
/** Shows a part again after its text changed. */
function redraw(p: Part): void {
  const scroll = $('tab-scroll').scrollTop;
  remount(p);
  $('tab-scroll').scrollTop = scroll;
  const c = p.strip.cursor;
  if (c && c.step >= (p.view as TextTab).order.length) p.strip.cursor = null;
  renderParts(); renderCursor();
}
const noteUnder = () => { const c = strip.cursor; return c && tab?.line?.notes.find(n => n.step === c.step && n.row === c.row && n.col <= c.col && c.col < n.col + digits(n.text).length); };
function renderCursor(): void {
  const c = strip.cursor, line = tab?.line, note = noteUnder(), passes = c && line ? line.passes(c.step) : 0;
  for (const el of $('edit-panel').querySelectorAll<HTMLButtonElement | HTMLInputElement>('.needs-cell')) el.disabled = !c;
  for (const el of $('edit-panel').querySelectorAll<HTMLButtonElement>('.needs-note')) el.disabled = !note;
  $<HTMLButtonElement>('bar-paste').disabled = !c || !barCopied;
  if (document.activeElement !== $('edit-fret') || !typed.digit) input('edit-fret').value = note ? digits(note.text) : '';
  $('edit-once-wrap').hidden = passes < 2;
  $('edit-once-label').textContent = `This line is played ${passes} times. Change only this one`;
}
/** Makes a change at the cursor. @param joined continues the change before it, so one undo takes back both */
function edit(change: (tab: TabText, cell: Cell) => Edited | null, joined = false): void {
  const c = strip.cursor, doc = song?.tab;
  if (!c || !doc || !tab?.line) return;
  notify('');
  try {
    let text: TabText = { text: doc.data as string, repeats: doc.repeats!, replays: doc.replays! };
    if (input('edit-once').checked) text = isolate(text, c.step);
    const order = playOrder(systems(text.text).length, text.repeats, text.replays), system = order[c.step];
    const done = change(text, { system, row: c.row, col: c.col });
    if (!done) return;
    if (!joined) remember();
    const words = wordPins(active!);
    Object.assign(doc, { data: done.tab.text, repeats: done.tab.repeats, replays: done.tab.replays, pins: shiftPins(doc.pins, order, system, text.text, done) });
    strip.cursor = { ...c, col: done.col };
    redraw(active!);
    moveWords(active!, words, w => shiftPins(w, order, system, text.text, done));
    setPins(doc.pins.map(p => ({ ...p, s: settle(p.s) })));
  } catch (e) { fail(e); }
}
/** Two digits typed quickly are one fret. */
function typeFret(key: string): void {
  const now = performance.now(), both = typed.digit + key, joined = /^[1-3]\d$/.test(both) && now - typed.at < 1200;
  edit((t, cell) => setFret(t, cell, joined ? both : key), joined);
  typed = { at: now, digit: joined ? '' : key };
}
function moveCursor(rows: number, columns: number): void {
  const c = strip.cursor, line = tab?.line;
  if (!c || !line) return;
  typed.digit = '';
  const to = columns ? line.beside(c.step, c.col, columns) : c;
  strip.cursor = { step: to.step, col: to.col, row: clamp(c.row + rows, 0, line.rowsAt(to.step) - 1) };
  wave.reveal(map.toAudio(line.position(to.step, to.col)));
  renderCursor();
}
const shiftString = (by: number) => edit((t, cell) => {
  const done = moveNote(t, cell, by);
  if (done) strip.cursor!.row += by;
  return done;
});
const copyHere = () => { const c = strip.cursor; if (c && song?.tab && tab?.line) { barCopied = copyBar(song.tab.data as string, tab.line.system(c.step), c.col); renderCursor(); } };
const pasteHere = () => { const bar = barCopied; if (bar) edit((t, cell) => pasteBar(t, cell.system, cell.col, bar)); };
/** @returns whether the key meant something to the editor */
function editKey(e: KeyboardEvent): boolean {
  const c = strip.cursor;
  if (!editing() || !c) return false;
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'c' && !getSelection()?.toString()) copyHere(); else if (e.key === 'v' && barCopied) pasteHere(); else return false;
    return true;
  }
  if (e.altKey) { if (e.key === 'ArrowUp') shiftString(-1); else if (e.key === 'ArrowDown') shiftString(1); else return false; return true; }
  if (/^\d$/.test(e.key)) typeFret(e.key);
  else if (e.key === 'x') edit((t, cell) => setFret(t, cell, 'x'));
  else if (e.key === 'Delete' || e.key === 'Backspace') edit(removeNote);
  else if (/^[hpb/\\~]$/.test(e.key)) edit((t, cell) => toggleMark(t, cell, e.key));
  else if (e.key === 'ArrowLeft') moveCursor(0, -1); else if (e.key === 'ArrowRight') moveCursor(0, 1);
  else if (e.key === 'ArrowUp') moveCursor(-1, 0); else if (e.key === 'ArrowDown') moveCursor(1, 0);
  else if (e.key === 'Escape') { strip.cursor = null; renderCursor(); }
  else return false;
  return true;
}

let dragged: TabDoc['pins'] | null = null;

/** Tapping along pins one bar after another, starting from the bar the tab thinks is playing. */
let tapNext: number | null = null;
function tapBar(): void {
  const line = tab?.line;
  if (!player || !song?.tab || !line) return;
  const t = player.position(), here = map.toTab(t);
  if (!player.playing) tapNext = null;
  tapNext ??= song.tab.pins.length ? line.bars.reduce((best, b, i) => (Math.abs(b - here) < Math.abs(line.bars[best] - here) ? i : best), 0) : 0;
  const bar = line.bars[tapNext];
  if (bar === undefined) return;
  setPins(addPin(song.tab.pins, { t, s: line.toLines(bar) }), true);
  tapNext++;
}
const nudge = (dt: number) => setPins((song?.tab?.pins.length ? song.tab.pins : [{ t: 0, s: 0 }]).map(p => ({ ...p, t: p.t + dt })), true);

// ---------- clockwork ----------
setInterval(() => {
  if (!player || !song) return;
  const pos = player.position();
  const settled = performance.now() - jumpedAt > 400;
  if (player.playing && settled && song.loop && pos < lastPos - 0.05 && lastPos > song.loop.a) {
    trainerLoops++;
    if (input('trainer').checked) {
      const next = trainerSpeed(song.trainer, trainerLoops);
      if (next !== song.speed) setSpeed(next); else renderAll();
    }
  }
  lastPos = pos;
  for (const p of parts) { p.guide.enabled = !!p.doc.heard && !!p.view; p.guide.tick(player, p.notes, p.map, song.loop, pitch() + (p.doc.shift ?? 0)); }
}, 25);
function frame(): void {
  requestAnimationFrame(frame);
  if (!player) return;
  const pos = player.position();
  if (player.duration !== wave.duration) { wave.setDuration(player.duration); rebuildMap(); renderLyrics(); }
  if (player.ad !== undefined) renderTransport();
  $('clock').textContent = formatTime(pos);
  if (zoomToTab && wave.duration && strip.width) { zoomToTab = false; wave.zoomTo(strip.readableSpan(pos)); }
  wave.draw(pos, player.playing);
  if (song?.lyrics) lane.draw(pos);
  for (const p of parts) if (!p.canvas.hidden) p.strip.draw(pos);
  tab?.setPosition(fromMusic(map.toTab(pos)), player.playing, map.slopeAt(pos) * player.speed);
}
requestAnimationFrame(frame);

// ---------- wiring ----------
click('home', showLibrary);
input('file').onchange = () => { const f = input('file').files?.[0]; input('file').value = ''; if (f) void openAny(f); };
input('tab-file').onchange = () => { const f = input('tab-file').files?.[0]; input('tab-file').value = ''; if (f) void openTabFile(f); };
$('yt-form').addEventListener('submit', e => {
  e.preventDefault();
  const id = youtubeId(input('yt-url').value);
  if (id) { input('yt-url').value = ''; void openYouTube(id); } else notify('That does not look like a YouTube video link.');
});
input('title').onchange = () => { if (song) { song.title = input('title').value.trim() || song.title; showTitle(); save(); } };
click('export', () => song && exportAudio(song));
click('share', async () => {
  if (!song?.videoId) return;
  const url = location.origin + location.pathname + shareHash({ videoId: song.videoId, speed: song.speed, semitones: song.semitones, loop: song.loop });
  try { await navigator.clipboard.writeText(url); notify('Link copied. It opens this video with your speed and loop.'); }
  catch { prompt('Copy this link', url); }
});
click('send', () => {
  if (!song) return;
  input('send-audio').checked = false;
  $('send-choice').hidden = $('send-hint').hidden = song.kind !== 'file';
  $<HTMLDialogElement>('send-box').showModal();
});
click('send-save', async () => {
  const go = $<HTMLButtonElement>('send-save');
  go.disabled = true;
  try { await sendSong(input('send-audio').checked); } catch (e) { fail(e); }
  go.disabled = false;
  $<HTMLDialogElement>('send-box').close();
});
input('need-file').onchange = () => { const f = input('need-file').files?.[0], s = wanted; input('need-file').value = ''; if (f && s) { $<HTMLDialogElement>('need').close(); void attachAudio(s, f); } };
click('need-record', () => { const s = wanted; $<HTMLDialogElement>('need').close(); openRecorder(s); });
click('rec-open', () => openRecorder(null));
function openRecorder(target: Song | null): void {
  wanted = target;
  if (!canRecord()) { notify('This browser cannot record what is playing. Use Chrome or Edge on a computer.'); return; }
  recordView(false);
  $<HTMLDialogElement>('record').showModal();
}
click('rec-start', startRecording);
click('rec-stop', () => stopRecording());
click('rec-cancel', discardRecording);
click('rec-close', () => $<HTMLDialogElement>('record').close());
// Escape must not throw away a take.
$('record').addEventListener('cancel', e => { if (recorder) e.preventDefault(); });
$('record').addEventListener('close', discardRecording);
addEventListener('beforeunload', e => { if (recorder) e.preventDefault(); });
click('play', togglePlay);
const skip = (seconds: number) => { if (player) jump(player.position() + seconds); };
const toLoop = () => jump(song?.loop?.a ?? 0);
click('to-start', () => jump(0));
click('to-loop', toLoop);
click('back', () => skip(-5));
click('back1', () => skip(-1));
click('fwd1', () => skip(1));
click('fwd', () => skip(5));
input('volume').oninput = () => { if (song) { song.volume = Number(input('volume').value); player?.setVolume(song.volume); save(); } };
input('speed').oninput = () => setSpeed(Number(input('speed').value));
$('speed-presets').append(...[50, 60, 75, 85, 100].map(p => button(`${p}%`, () => setSpeed(p))));
click('pitch-down', () => song && changePitch(song.semitones - 1, song.cents));
click('pitch-up', () => song && changePitch(song.semitones + 1, song.cents));
click('pitch-reset', () => changePitch(0, 0));
const onCents = (released: boolean) => {
  // A YouTube video opens a dialog on its first retune, so wait for the slider to be released.
  if (!released && player instanceof YouTubePlayer && !player.retuning) return;
  if (song) void changePitch(song.semitones, Number(input('cents').value));
};
input('cents').oninput = () => onCents(false);
input('cents').onchange = () => onCents(true);
const setEdge = (edge: 'a' | 'b') => {
  if (!player || !song) return;
  const t = player.position(), old = song.loop;
  const loop = edge === 'a' ? { a: t, b: old && old.b > t + 0.1 ? old.b : player.duration } : { a: old && old.a < t - 0.1 ? old.a : 0, b: t };
  if (loop.b - loop.a >= 0.1) setLoop(loop);
};
click('set-a', () => setEdge('a'));
click('set-b', () => setEdge('b'));
click('loop-clear', () => setLoop(null));
click('loop-save', () => {
  if (!song?.loop) return;
  const name = prompt('Name this section', `Section ${song.sections.length + 1}`)?.trim();
  if (name) { song.sections.push({ name, ...song.loop }); changed(); }
});
click('zoom-in', () => wave.zoom(0.5));
click('zoom-out', () => wave.zoom(2));
wave.onzoom = () => {
  $<HTMLButtonElement>('zoom-in').disabled = wave.atClosest;
  $<HTMLButtonElement>('zoom-out').disabled = $<HTMLButtonElement>('zoom-all').disabled = !wave.zoomed;
};
click('zoom-loop', () => wave.fit(song?.loop ?? null));
click('zoom-all', () => wave.fit(null));
wave.onseek = jump;
wave.onloop = loop => { setLoop(loop); if (player && (player.position() < loop.a || player.position() > loop.b)) jump(loop.a); };
input('trainer').onchange = () => { trainerLoops = 0; if (song && input('trainer').checked) setSpeed(song.trainer.from); else renderAll(); };
for (const key of ['from', 'to', 'step', 'every'] as const) input(`tr-${key}`).onchange = () => {
  if (!song) return;
  const el = input(`tr-${key}`);
  song.trainer[key] = clamp(Math.round(Number(el.value)) || Number(el.min), Number(el.min), Number(el.max));
  el.value = String(song.trainer[key]);
  save();
};
click('rt-open', () => retuneStep('openWindow'));
click('rt-share', () => retuneStep('capture'));
input('tab-query').oninput = renderLinks;
$('tab-inst').onchange = renderLinks;
// ---------- tab from pictures ----------
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isPicture = (f: File) => f.type.startsWith('image/') || isPdf(f);
let pages: ReadPage[] = [], reading = 0, assembled: Assembled | null = null;
/** Reads pictures and the pages of PDFs one after another and shows what came out, to be checked before it is used. */
async function readPictures(files: File[]): Promise<void> {
  if (!files.length || !song) return;
  const box = $<HTMLDialogElement>('picture'), out = $('pic-state'), mine = box.open ? reading : ++reading, first = pages.length;
  notify('');
  if (!box.open) { $('pic-error').textContent = ''; box.showModal(); }
  $('pic-error').textContent = ''; $<HTMLButtonElement>('pic-use').disabled = true;
  try {
    const { readPage, NoTab } = await import('./picture/pages');
    for (const [i, file] of files.entries()) {
      const which = files.length > 1 ? ` ${i + 1} of ${files.length}` : '';
      out.textContent = `Reading picture${which}…`;
      await new Promise(r => setTimeout(r, 30)); // lets that show first
      if (isPdf(file)) {
        const { pdfPages } = await import('./picture/pdf'), empty: number[] = [], had = pages.length;
        for await (const { picture, number, count } of pdfPages(file)) {
          if (mine !== reading) { picture?.close(); return; }
          const where = `page ${number} of ${count}`;
          out.textContent = `Reading ${where}…`; await new Promise(r => setTimeout(r, 30));
          // Covers and the like have no tab on them.
          const page = picture && await readPage(picture, share => { if (mine === reading) out.textContent = `Reading the words on ${where}… ${Math.round(share * 100)}%`; }).catch(e => { if (e instanceof NoTab) return null; throw e; });
          if (mine !== reading) { page?.picture.close(); return; }
          if (page) pages.push(page); else empty.push(number);
        }
        if (pages.length === had) throw new Error('No tab was found in that PDF. It should show whole lines of tab, straight and sharp.');
        if (empty.length) $('pic-error').textContent = `No tab was found on page ${empty.join(', ')}, so ${empty.length > 1 ? 'those were' : 'it was'} left out.`;
        continue;
      }
      const page = await readPage(file, share => { if (mine === reading) out.textContent = `Reading the words in picture${which}… ${Math.round(share * 100)}%`; });
      if (mine !== reading) { page.picture.close(); return; }
      pages.push(page);
    }
  } catch (e) { if (mine === reading) $('pic-error').textContent = e instanceof Error ? e.message : String(e); }
  if (mine !== reading) return;
  if (pages.length > first || !assembled) await showPages(); else out.textContent = summary(assembled);
  $<HTMLButtonElement>('pic-use').disabled = !assembled?.notes;
  if (assembled?.notes) $('pic-use').focus();
}
const summary = (a: Assembled) => `Found ${a.notes} notes in ${a.bars} bars${a.lyrics.length ? ` and ${a.lyrics.length} lines of lyrics` : ''}${a.repeats ? ', with repeats written out' : ''}.`;
async function showPages(): Promise<void> {
  const { combine, drawings, firstBar } = await import('./picture/pages');
  pages.sort((a, b) => firstBar(a) - firstBar(b));
  assembled = pages.length ? combine(pages) : null;
  $('pic-state').textContent = assembled ? summary(assembled) : '';
  $('pic-check').hidden = $('pic-how').hidden = !pages.length;
  $('pic-check').replaceChildren(...pages.flatMap(drawings));
  $('pic-doubts').replaceChildren(...(assembled?.doubts ?? []).map(d => { const li = document.createElement('li'); li.textContent = d; return li; }));
  $('pic-words').hidden = !assembled?.lyrics.length;
  input('pic-lyrics').checked = !song?.lyrics;
  $('pic-lyrics-label').textContent = song?.lyrics ? 'Replace the lyrics with the ones in the picture' : 'Add the lyrics too';
}
$('picture').addEventListener('close', () => { reading++; for (const p of pages) p.picture.close(); pages = []; assembled = null; $('pic-check').replaceChildren(); $('pic-doubts').replaceChildren(); $('pic-words').hidden = $('pic-check').hidden = $('pic-how').hidden = true; void import('./picture/pages').then(m => m.done()); });
click('pic-use', () => {
  const a = assembled, words = !!a?.lyrics.length && input('pic-lyrics').checked;
  $<HTMLDialogElement>('picture').close();
  if (a) void useTab('text', 'From a picture', a.text, words ? a.lyrics : undefined);
});
for (const id of ['tab-pics', 'pic-more']) input(id).onchange = () => { const files = [...input(id).files ?? []]; input(id).value = ''; void readPictures(files); };

function usePasted(text: string): void {
  const found = extractTab(text);
  if (found) { notify(''); $<HTMLTextAreaElement>('tab-text').value = ''; void useTab('text', 'Pasted tab', found); }
  else notify('There is no text tab in what you copied. Look for lines like e|--0--2--3--|, then select the whole page (Ctrl A) and copy it (Ctrl C).');
}
click('tab-paste', async () => {
  const typed = $<HTMLTextAreaElement>('tab-text').value;
  if (typed.trim()) { usePasted(typed); return; }
  let text: string;
  try { text = await navigator.clipboard.readText(); }
  catch { $('tab-text').focus(); notify('This browser did not let Woodshed read what you copied. Press Ctrl V instead.'); return; }
  if (!text.trim()) {
    const items = await navigator.clipboard.read().catch(() => []), found = await Promise.all(items.flatMap(i => { const type = i.types.find(t => t.startsWith('image/')); return type ? [i.getType(type)] : []; }));
    if (found.length) { void readPictures(found.map(b => new File([b], 'picture', { type: b.type }))); return; }
  }
  usePasted(text);
});
// Ctrl V works anywhere while a tab is wanted.
addEventListener('paste', e => {
  const text = e.clipboardData?.getData('text/plain') ?? '', el = e.target as HTMLElement;
  const pictures = [...e.clipboardData?.files ?? []].filter(isPicture), box = document.querySelector('dialog[open]');
  if (pictures.length && song && (box ? box.id === 'picture' : !$('tab-find').hidden)) { e.preventDefault(); void readPictures(pictures); return; }
  if (!song || $('tab-find').hidden || document.querySelector('dialog[open]') || (el.matches('input,textarea') && !extractTab(text))) return;
  e.preventDefault();
  usePasted(text);
});
click('tab-remove', async () => { if (active && confirm(parts.length > 1 ? `Remove ${partName(active)} and its sync points?` : 'Remove this tab and its sync points?')) { $('align-out').textContent = ''; await removePart(active); } });
click('part-add', () => { adding = true; setSyncing(false); setEditing(false); renderParts(); $('align-out').textContent = ''; });
click('add-cancel', () => { adding = false; renderParts(); });
input('part-name').onchange = () => { if (active) { active.doc.part = input('part-name').value.trim() || undefined; renderParts(); save(); } };
input('same').onchange = () => {
  if (!active) return;
  remember();
  active.doc.own = !input('same').checked;
  const mate = parts.find(p => linked(active!, p) && p.doc.pins.length);
  setPins(mate ? convert(mate.doc.pins, mate, active) : active.doc.pins);
  renderParts();
};
$('track').onchange = () => { if (tab && song?.tab) { song.tab.track = Number($<HTMLSelectElement>('track').value); tab.showTrack(song.tab.track); active!.notes = tab.notes; quiet(); save(); } };
click('sync', () => setSyncing(!syncing()));
click('pin-start', () => onPick(0));
click('nudge-back', () => nudge(-0.05));
click('nudge-fwd', () => nudge(0.05));
click('pins-clear', () => setPins([], true));
click('undo', undoTab);
click('align', autoAlign);
click('edit', () => setEditing(!editing()));
input('edit-fret').onchange = () => { const v = input('edit-fret').value.trim().toLowerCase(); if (/^([0-2]?\d|3[0-6]|x)$/.test(v)) edit((t, cell) => setFret(t, cell, v === 'x' ? v : String(Number(v)))); else if (!v) edit(removeNote); renderCursor(); };
click('note-delete', () => edit(removeNote));
click('note-up', () => shiftString(-1));
click('note-down', () => shiftString(1));
$('marks').append(...([['h', 'hammer-on'], ['p', 'pull-off'], ['b', 'bend'], ['/', 'slide up'], ['\\', 'slide down'], ['~', 'vibrato']] as const).map(([mark, name]) => {
  const b = button(mark, () => edit((t, cell) => toggleMark(t, cell, mark)), `Add or remove a ${name}`);
  b.className = 'needs-note';
  return b;
}));
click('bar-copy', copyHere);
click('bar-paste', pasteHere);
click('bar-add', () => edit((t, cell) => addBar(t, cell.system, cell.col)));
click('bar-delete', () => edit((t, cell) => deleteBar(t, cell.system, cell.col)));
click('edit-play', () => { const c = strip.cursor; if (c && tab?.line && player) { jump(map.toAudio(tab.line.position(c.step, c.col))); if (!player.playing) togglePlay(); } });
click('tap', tapBar);
click('original', () => showOriginal($('original').getAttribute('aria-pressed') !== 'true'));
input('guide').onchange = () => { if (active) setHeard(active, input('guide').checked); };
input('chords').onchange = () => { if (active) setChords(active, input('chords').checked); };
input('guide-vol').value = String(guideVolume);
input('guide-vol').oninput = () => { guideVolume = Number(input('guide-vol').value); for (const p of parts) p.guide.volume = guideVolume; };

addEventListener('keydown', e => {
  const el = e.target as HTMLElement;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && undone.length && !el.matches('textarea,input:not([type=range],[type=checkbox])') && !document.querySelector('dialog[open]')) { e.preventDefault(); undoTab(); return; }
  if (!document.querySelector('dialog[open]') && !el.matches('textarea,select,input:not([type=range],[type=checkbox])') && editKey(e)) { e.preventDefault(); return; }
  if (!player || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (el.matches('textarea,select,input:not([type=range],[type=checkbox])')) return;
  const keys: Record<string, () => void> = {
    ' ': togglePlay, ArrowLeft: () => skip(e.shiftKey ? -1 : -5), ArrowRight: () => skip(e.shiftKey ? 1 : 5), Home: () => jump(0), Backspace: toLoop,
    t: () => { if (syncing()) tapBar(); }, l: tapWords, z: () => wave.zoom(0.5), Z: () => wave.zoom(2),
    '[': () => setEdge('a'), ']': () => setEdge('b'), '-': () => setSpeed(song!.speed - 5), '=': () => setSpeed(song!.speed + 5), '+': () => setSpeed(song!.speed + 5),
  };
  if (!keys[e.key] || (el.matches('[type=range]') && /^(Arrow|Home)/.test(e.key))) return;
  e.preventDefault();
  keys[e.key]();
});
// Space is play/pause everywhere, so stop a focused button from also firing on key-up.
addEventListener('keyup', e => { if (e.key === ' ' && player && (e.target as HTMLElement).matches('button') && !document.querySelector('dialog[open]')) e.preventDefault(); });

let dragDepth = 0;
addEventListener('dragenter', () => { dragDepth++; document.body.classList.add('dragging'); });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault();
  dragDepth = 0; document.body.classList.remove('dragging');
  const file = e.dataTransfer?.files[0], pictures = [...e.dataTransfer?.files ?? []].filter(isPicture), box = document.querySelector('dialog[open]');
  if (pictures.length && (!box || box.id === 'picture')) { if (song) void readPictures(pictures); else notify('Open the song first, then drop pictures of its tab.'); return; }
  if (!file || document.querySelector('dialog[open]')) return;
  if (/\.lrc$/i.test(file.name)) { if (song) void file.text().then(t => setLyrics(parseLyrics(t))); else notify('Open the song first, then drop its lyrics.'); return; }
  if (!/\.(gp\w?|gpx|xml|musicxml|mxl|txt|tab)$/i.test(file.name)) void openAny(file);
  else if (song) void openTabFile(file);
  else notify('Open the song first, then drop its tab.');
});

function openAny(file: File): Promise<void> { return file.name.toLowerCase().endsWith(EXTENSION) || file.name.toLowerCase().endsWith(`${EXTENSION}.zip`) ? openShared(file) : openFile(file); }
function route(): void {
  const shared = parseShareHash(location.hash);
  if (shared) void openYouTube(shared.videoId, shared); else if (!song) void showLibrary();
}
addEventListener('hashchange', route);
route();
