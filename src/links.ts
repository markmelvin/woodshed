/** YouTube URL parsing, share links and tab search links. */

export function youtubeId(input: string): string | null {
  const text = input.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  let url: URL;
  try { url = new URL(/^https?:/.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null | undefined;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.searchParams.get('v') ?? /^\/(?:embed|shorts|live|v)\/([^/]+)/.exec(url.pathname)?.[1];
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Strips the noise uploads carry ("(Official Video) [HD]", track numbers, file extensions) so searches match. */
export function searchName(title: string): string {
  return title
    .replace(/\.(mp3|m4a|wav|flac|ogg|opus|aac|webm|mp4)$/i, '')
    .replace(/^\s*\d{1,2}\s*[-._]\s+/, '')
    .replace(/[([][^)\]]*\b(official|video|audio|lyrics?|hd|hq|4k|remaster(ed)?|visuali[sz]er|live|explicit)\b[^)\]]*[)\]]/gi, ' ')
    .replace(/\b(official (music )?video|official audio|lyric video)\b/gi, ' ')
    .replace(/[_|]+/g, ' ').replace(/\s+[-–—]\s+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function tabSearches(name: string, instrument: 'guitar' | 'bass'): { label: string; note: string; url: string }[] {
  const q = encodeURIComponent(name);
  const web = (s: string) => `https://www.google.com/search?q=${encodeURIComponent(s)}`;
  return [
    { label: 'Songsterr', note: 'interactive tabs', url: `https://www.songsterr.com/?pattern=${q}` },
    { label: 'Ultimate Guitar', note: 'text and Guitar Pro tabs', url: `https://www.ultimate-guitar.com/search.php?search_type=title&value=${q}` },
    { label: 'Guitar Pro files', note: 'web search', url: web(`${name} ${instrument} guitar pro tab gp5 OR gpx OR gp`) },
    { label: `Any ${instrument} tab`, note: 'web search', url: web(`${name} ${instrument} tab`) },
  ];
}

export const lyricSearch = (name: string): string => `https://www.google.com/search?q=${encodeURIComponent(`${name} lyrics`)}`;

export interface Shared { videoId: string; speed: number; semitones: number; loop: { a: number; b: number } | null }

export function shareHash(s: Shared): string {
  const p = new URLSearchParams({ yt: s.videoId, speed: String(s.speed), pitch: String(s.semitones) });
  if (s.loop) { p.set('a', s.loop.a.toFixed(2)); p.set('b', s.loop.b.toFixed(2)); }
  return `#${p}`;
}

export function parseShareHash(hash: string): Shared | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const videoId = youtubeId(p.get('yt') ?? '');
  if (!videoId) return null;
  const num = (key: string, lo: number, hi: number, fallback: number) => {
    const raw = p.get(key);
    const v = raw === null ? NaN : Number(raw);
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  };
  const a = num('a', 0, 1e5, 0), b = num('b', 0, 1e5, 0);
  return { videoId, speed: num('speed', 25, 150, 100), semitones: num('pitch', -12, 12, 0), loop: b > a + 0.1 ? { a, b } : null };
}
