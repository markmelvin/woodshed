import type { PlayerWindow } from './engine/youtube-player';
import { YTCore } from './engine/yt-core';
import { youtubeId } from './links';

const host = document.getElementById('video')!;
const id = youtubeId(new URLSearchParams(location.search).get('v') ?? '');
if (id) {
  const core = YTCore.create(host, id);
  core.catch((e: Error) => { host.textContent = e.message; });
  (window as PlayerWindow).woodshedCore = core;
} else host.textContent = 'No video to play.';
