import { expect, it } from 'vitest';
import { parseShareHash, searchName, shareHash, youtubeId } from '../src/links';

it('reads every common YouTube link shape', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4s', 'youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/shorts/dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'])
    expect(youtubeId(u)).toBe('dQw4w9WgXcQ');
  for (const u of ['', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/watch?v=<script>'])
    expect(youtubeId(u)).toBeNull();
});
it('cleans titles for searching', () => {
  expect(searchName('Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)')).toBe('Rick Astley Never Gonna Give You Up');
  expect(searchName('03 - Comfortably_Numb [Live].mp3')).toBe('Comfortably Numb');
  expect(searchName('1979')).toBe('1979');
});
it('round-trips share links and clamps bad ones', () => {
  const s = { videoId: 'dQw4w9WgXcQ', speed: 75, semitones: -1, loop: { a: 10.5, b: 20 } };
  expect(parseShareHash(shareHash(s))).toEqual(s);
  expect(parseShareHash('#yt=dQw4w9WgXcQ&speed=9999&a=5&b=2')).toEqual({ videoId: 'dQw4w9WgXcQ', speed: 150, semitones: 0, loop: null });
  expect(parseShareHash('#nope')).toBeNull();
});
