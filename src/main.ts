import { openStrings, type AlignInput, type Alignment } from './align';
import { EXTENSION, pack, retime, unpack } from './bundle';
import { FilePlayer } from './engine/file-player';
import { audioContext, type Player } from './engine/player';
import { canRecord, MAX_MINUTES, Recorder } from './engine/recorder';
import { canRetune, YouTubePlayer } from './engine/youtube-player';
import { parseShareHash, searchName, shareHash, tabSearches, youtubeId, type Shared } from './links';
import { deleteSong, getAudio, getSong, listSongs, newSong, saveAudio, saveSong, type Song, type TabDoc } from './store';
import { addBar, copyBar, deleteBar, isolate, moveNote, pasteBar, removeNote, setFret, shiftPins, systems, toggleMark, type Cell, type Edited, type TabText } from './tabs/edit';
import { extractTab } from './tabs/extract';
import { movePins, playOrder } from './tabs/repeats';
import { fingerprint, matchRecordings } from './match';
import { Guide } from './tabs/guide';
import type { TabView } from './tabs/tabview';
import { findOnsets, nearest } from './onsets';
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
const guide = new Guide();
const wave = new Waveform($<HTMLCanvasElement>('wave'), $<HTMLCanvasElement>('overview'));
const strip = new TabStrip($<HTMLCanvasElement>('strip'), wave);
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
    small.textContent = [s.kind === 'youtube' ? 'YouTube' : s.needs ? 'needs your copy of the audio' : 'file', s.tab ? 'tab' : ''].filter(Boolean).join(', ');
    open.append(small);
    li.append(open, ...(s.kind === 'file' && !s.needs ? [button('Export audio', () => { void exportAudio(s); })] : []), button('Remove', async () => {
      if (confirm(`Remove “${s.title}” with its loops and tab from this browser?`)) { await deleteSong(s.id); void showLibrary(); }
    }));
    return li;
  }));
}

function closeSong(): void {
  guide.reset();
  tab?.destroy(); tab = null;
  $('tab-host').replaceChildren();
  player?.destroy(); player = null;
  song = null; songAudio = null; onsets = [];
  strip.show(null);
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
  const print = s.needs?.print, timed = s.tab?.pins.length || s.sections.length || s.loop;
  const fit = print && matchRecordings(print, fingerprint(buffer));
  if (print && !fit && !confirm('This does not sound like the recording the song was shared with. Use it anyway?')) return false;
  delete s.needs;
  if (fit) retime(s, fit);
  return !print || !timed ? '' : fit ? 'Your copy matches, and the tab and loops have been lined up with it.' : 'The tab and loops may start early or late with this recording. Drag a tab note to where you hear it to put that right.';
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
  showTitle(); renderAll();
  await openTab(song.tab).catch(fail);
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
  player.onchange = () => { wave.setDuration(player?.duration ?? 0); rebuildMap(); renderTransport(); };
  $<HTMLButtonElement>('play').disabled = false;
  wave.setDuration(player.duration);
  rebuildMap();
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
let applyTimer = 0;
/** Pushes speed, pitch and loop to the player. Coalesced, because sliders fire faster than the audio thread should be rescheduled. */
function changed(): void {
  renderAll(); save();
  clearTimeout(applyTimer);
  applyTimer = window.setTimeout(() => {
    if (!player || !song) return;
    player.setSpeed(song.speed / 100);
    player.setPitch(pitch());
    guide.reset();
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
  guide.reset();
}
function togglePlay(): void {
  if (!player) return;
  jumpedAt = performance.now();
  if (player.playing) player.pause(); else player.play();
  guide.reset();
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
async function openTab(doc: TabDoc | null): Promise<void> {
  const mine = session;
  guide.reset();
  strip.show(null); undone = []; tapNext = null;
  showOriginal(false);
  tab?.destroy(); tab = null;
  $('tab-host').replaceChildren();
  const show = (on: boolean) => {
    $('tab-find').hidden = on;
    for (const id of ['tab-scroll', 'sync', 'tab-remove']) $(id).hidden = !on;
    $('tab-name').textContent = on ? doc!.name : '';
  };
  show(!!doc);
  $('align-out').textContent = '';
  $('track').hidden = $('align').hidden = $('guide-wrap').hidden = $('original').hidden = $('undo').hidden = $('tap').hidden = $('edit').hidden = true;
  setSyncing(false); setEditing(false);
  if (doc) {
    try {
      // The score engine is large, so only load it when a score is opened.
      const view: TabView = doc.kind === 'score'
        ? new (await import('./tabs/score-tab')).ScoreTab($('tab-host'), $('tab-scroll'), doc.data as Uint8Array, doc.track)
        : await openTextTab(doc);
      if (mine !== session) { view.destroy(); return; }
      tab = view;
      view.onpick = onPick;
      const select = $<HTMLSelectElement>('track');
      select.replaceChildren(...view.tracks.map(t => new Option(t.name, String(t.index))));
      select.value = String(view.shown);
      select.hidden = view.tracks.length < 2;
      $('guide-wrap').hidden = doc.kind !== 'score';
      $('original').hidden = $('tap').hidden = $('edit').hidden = !view.line;
      $('align').hidden = !songAudio;
      $('tab-scroll').hidden = !!view.line;
      if (view.line) { strip.show(view.line); zoomToTab = true; }
    } catch (e) { $('tab-host').replaceChildren(); show(false); if (song && song.tab === doc) song.tab = null; throw e; }
  }
  renderHint();
  $('sync-how').textContent = tab?.line
    ? 'Drag any note until it sits under its sound. The first one places the tab, the second sets its tempo, and more follow a band that drifts. Or go to where you hear a note, then click that note. Or press T on the first beat of each bar while the song plays.'
    : 'Play the song. When you hear a note you can spot in the tab, pause there and click that note. Do it once near the start and once near the end; add more wherever the band drifts.';
  if (doc && tab?.line) doc.pins = doc.pins.map(p => ({ ...p, s: settle(p.s) }));
  rebuildMap(); renderPins();
}
function showOriginal(on: boolean): void {
  $('original').setAttribute('aria-pressed', String(on));
  if (!tab?.line) return;
  $('tab-scroll').hidden = !on;
  if (on) (tab as TextTab).show();
}
async function openTextTab(doc: TabDoc): Promise<TabView> {
  const { TextTab } = await import('./tabs/text-tab');
  mountText = d => mountTextTab(TextTab, d);
  return mountText(doc);
}
let mountText: ((doc: TabDoc) => TextTab) | null = null;
function mountTextTab(Kind: typeof TextTab, doc: TabDoc): TextTab {
  const view = new Kind($('tab-host'), $('tab-scroll'), doc.data as string, doc.repeats, doc.replays);
  let order = view.order;
  if (!doc.repeats || !doc.replays) {
    // First opening, or saved by a version that did not know about repeats or replays: keep its sync points on their notes.
    doc.pins = movePins(doc.pins, playOrder(new Set(order).size, doc.repeats ?? []), order);
    doc.repeats = view.repeats;
    doc.replays = view.replays;
    save();
  }
  const describe = () => {
    const count = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
    $('tab-name').textContent = [doc.name, ...count(view.repeats.length, 'repeat', 'repeats'), ...count(view.replays.filter(r => r.times).length, 'section replayed', 'sections replayed')].join(' · ');
  };
  view.onpick = onPick;
  view.onarranged = () => {
    remember(doc);
    doc.repeats = view.repeats;
    doc.replays = view.replays;
    const pins = movePins(doc.pins, order, view.order);
    order = view.order;
    strip.cursor = null; renderCursor();
    strip.show(view.line);
    describe();
    setPins(pins);
  };
  describe();
  return view;
}
async function useTab(kind: TabDoc['kind'], name: string, data: Uint8Array | string): Promise<void> {
  if (!song) return;
  const doc: TabDoc = { kind, name, data, track: -1, pins: [] };
  song.tab = doc;
  try { await openTab(doc); save(); } catch (e) { fail(e); return; }
  // Two or three bars would fit almost anywhere, so leave those for the button.
  if (kind === 'text' && songAudio && player && tab?.line && tab.line.bars.length >= 4 && tab.line.notes.length >= 12) void autoAlign();
}

// ---------- auto-align ----------
/** The tab's notes and bars, in the units time runs evenly in. */
function alignInput(): AlignInput | null {
  if (!tab) return null;
  const line = tab.line, hand = (song?.tab?.pins ?? []).filter(p => !p.auto);
  if (line) {
    const open = openStrings(line.names), extra = line.rows;
    const notes = line.notes.flatMap(n => { const fret = digits(n.text); return /^\d+$/.test(fret) ? [{ at: n.at, key: (n.rows === extra ? open : openStrings(line.names.slice(0, n.rows)))[n.row] + Number(fret) }] : []; });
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
  try {
    const found = await inWorker(await decode(audio), input);
    // The tab may have been changed or put away in the meantime.
    if (song !== s || s.tab !== doc || tab !== view) return;
    if (!found || (!found.found && !input.fixed.length)) message = 'Could not hear this tab in the recording, so nothing was moved. Drag its notes into place instead.';
    else {
      const unit = doc.kind === 'text' ? 1 : SCORE_UNIT;
      let pins: TabDoc['pins'] = found.pins.map(p => ({ t: p.t, s: fromMusic(p.at * unit), auto: p.sure ? 'sure' : 'unsure' }));
      for (const p of doc.pins.filter(p => !p.auto)) pins = addPin(pins, p);
      setPins(pins, true);
      const unsure = pins.filter(p => p.auto === 'unsure').length, key = Math.abs(found.shift);
      message = [`Lined up with ${pins.length} sync points.`, unsure ? `It was not sure about the ${unsure} orange ${unsure === 1 ? 'one' : 'ones'}.` : '', 'Drag any note to correct it.',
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
async function openTabFile(file: File): Promise<void> {
  if (/\.(txt|tab)$/i.test(file.name)) await useTab('text', file.name, await file.text());
  else await useTab('score', file.name, new Uint8Array(await file.arrayBuffer()));
}
function rebuildMap(pins?: TabDoc['pins']): void {
  const all = pins ?? song?.tab?.pins ?? [], timed: TabDoc['pins'] = [];
  // Points saved in the padding around a bar line can share a musical position; two at once would mean no time passes.
  for (const p of all) { const s = toMusic(p.s); if (!timed.length || s > timed.at(-1)!.s + 1e-6) timed.push({ t: p.t, s }); }
  map = new TimeMap(timed, tab?.defaultSlope(player?.duration ?? 0) ?? 1);
  wave.pins = all.map(p => p.t);
  strip.setMap(map, all);
}
/** Sync points are saved in the tab's units; time runs evenly in musical ones (bars, for a text tab). */
const toMusic = (s: number) => tab?.line?.toBars(s) ?? s;
const fromMusic = (m: number) => tab?.line?.toLines(m) ?? m;
/** One spelling for each musical moment: a bar line, its padding and the note after them are the same place. */
const settle = (s: number) => fromMusic(toMusic(s));
type Moment = Pick<TabDoc, 'data' | 'repeats' | 'replays' | 'pins'>;
let undone: Moment[] = [];
const remember = (doc: TabDoc) => { undone = [...undone.slice(-99), { data: doc.data, repeats: doc.repeats, replays: doc.replays, pins: doc.pins }]; };
let zoomToTab = false;
function setPins(pins: TabDoc['pins'], undoable = false): void {
  if (!song?.tab) return;
  if (undoable) remember(song.tab);
  song.tab.pins = pins;
  rebuildMap(); renderPins(); guide.reset(); save();
}
function renderPins(): void {
  const pins = song?.tab?.pins ?? [];
  $('undo').hidden = !undone.length;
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
function undoTab(): void {
  const last = undone.pop(), doc = song?.tab;
  if (!last || !doc) return;
  const same = last.data === doc.data && last.repeats === doc.repeats && last.replays === doc.replays;
  Object.assign(doc, last);
  if (!same) redraw(doc);
  setPins(last.pins);
}

// ---------- editing the tab ----------
const editing = () => strip.editing;
let barCopied: string[] | null = null;
let typed = { at: 0, digit: '' };
function setEditing(on: boolean): void {
  if (on) setSyncing(false);
  strip.editing = on; strip.cursor = null;
  $('edit-panel').hidden = !on;
  $('edit').setAttribute('aria-pressed', String(on));
  if (on && player) wave.zoomTo(strip.readableSpan(player.position()));
  renderCursor(); renderHint();
}
function renderHint(): void {
  $('wave-hint').textContent = editing() ? 'Click a spot in the tab to edit it' : tab?.line ? 'Click to jump, drag to loop. Drag a tab note to where you hear it.' : 'Click to jump, drag to loop';
}
/** Shows the tab again after its text changed. */
function redraw(doc: TabDoc): void {
  const scroll = $('tab-scroll').scrollTop;
  tab = mountText!(doc);
  $('tab-scroll').scrollTop = scroll;
  strip.show(tab.line!);
  const c = strip.cursor;
  if (c && c.step >= (tab as TextTab).order.length) strip.cursor = null;
  renderCursor();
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
    if (!joined) remember(doc);
    Object.assign(doc, { data: done.tab.text, repeats: done.tab.repeats, replays: done.tab.replays, pins: shiftPins(doc.pins, order, system, text.text, done) });
    strip.cursor = { ...c, col: done.col };
    redraw(doc);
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
strip.onpick = s => { onPick(s); if (syncing() && player) wave.reveal(player.position()); };
strip.snap = (t, reach) => nearest(onsets, t, reach) ?? t;
strip.ondrag = (note, t, near) => { if (song?.tab) { dragged = placePin(song.tab.pins, note.s, t, near); rebuildMap(dragged); } };
strip.ondrop = commit => { if (commit && dragged) setPins(dragged, true); else rebuildMap(); dragged = null; };
strip.onrelease = (note, near) => { if (song?.tab) setPins(song.tab.pins.filter(p => Math.abs(p.s - note.s) > near), true); };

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
  if (tab) guide.tick(player, tab.notes, map, song.loop, pitch());
}, 25);
function frame(): void {
  requestAnimationFrame(frame);
  if (!player) return;
  const pos = player.position();
  if (player.duration !== wave.duration) { wave.setDuration(player.duration); rebuildMap(); }
  if (player.ad !== undefined) renderTransport();
  $('clock').textContent = formatTime(pos);
  if (zoomToTab && wave.duration && $('strip').clientWidth) { zoomToTab = false; wave.zoomTo(strip.readableSpan(pos)); }
  wave.draw(pos, player.playing);
  strip.draw(pos);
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
  usePasted(text);
});
// Ctrl V works anywhere while a tab is wanted.
addEventListener('paste', e => {
  const text = e.clipboardData?.getData('text/plain') ?? '', el = e.target as HTMLElement;
  if (!song || $('tab-find').hidden || document.querySelector('dialog[open]') || (el.matches('input,textarea') && !extractTab(text))) return;
  e.preventDefault();
  usePasted(text);
});
click('tab-remove', async () => { if (song?.tab && confirm('Remove this tab and its sync points?')) { song.tab = null; await openTab(null); save(); } });
$('track').onchange = () => { if (tab && song?.tab) { song.tab.track = Number($<HTMLSelectElement>('track').value); tab.showTrack(song.tab.track); guide.reset(); save(); } };
click('sync', () => setSyncing(!syncing()));
click('pin-start', () => onPick(0));
click('nudge-back', () => nudge(-0.05));
click('nudge-fwd', () => nudge(0.05));
click('pins-clear', () => setPins([], true));
click('undo', undoTab);
click('align', autoAlign);
click('edit', () => setEditing(!editing()));
strip.onplace = c => { (document.activeElement as HTMLElement | null)?.blur(); strip.cursor = c; typed.digit = ''; renderCursor(); };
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
input('guide').onchange = () => { guide.enabled = input('guide').checked; guide.reset(); };
input('guide-vol').value = String(guide.volume);
input('guide-vol').oninput = () => { guide.volume = Number(input('guide-vol').value); };

addEventListener('keydown', e => {
  const el = e.target as HTMLElement;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && undone.length && !el.matches('textarea,input:not([type=range],[type=checkbox])') && !document.querySelector('dialog[open]')) { e.preventDefault(); undoTab(); return; }
  if (!document.querySelector('dialog[open]') && !el.matches('textarea,select,input:not([type=range],[type=checkbox])') && editKey(e)) { e.preventDefault(); return; }
  if (!player || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (el.matches('textarea,select,input:not([type=range],[type=checkbox])')) return;
  const keys: Record<string, () => void> = {
    ' ': togglePlay, ArrowLeft: () => skip(e.shiftKey ? -1 : -5), ArrowRight: () => skip(e.shiftKey ? 1 : 5), Home: () => jump(0), Backspace: toLoop,
    t: () => { if (syncing()) tapBar(); }, z: () => wave.zoom(0.5), Z: () => wave.zoom(2),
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
  const file = e.dataTransfer?.files[0];
  if (!file || document.querySelector('dialog[open]')) return;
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
