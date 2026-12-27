/**
 * Слой платформы: на устройстве всё уходит в нативную оболочку (Kotlin + Rust),
 * в браузере — в аккуратные веб-фолбэки, чтобы интерфейс можно было смотреть
 * и отлаживать без телефона.
 */

import { EMPTY_PLAYER, type PlayerState, type Track } from './types';
import { webCore } from './web-core';
import { limitConcurrency } from './async';

interface NativeBridgeApi {
  core(request: string): string;
  search(query: string, sources: string): string;
  resolveStream(trackJson: string): string;
  storageRead(key: string): string | null;
  storageWrite(key: string, value: string): void;
  playerCommand(json: string): void;
  playerState(): string;
  exportFile(name: string, mime: string, content: string): void;
  shareText(text: string): void;
  openUrl(url: string): void;
  toast(message: string): void;
  setWidgetSummary(json: string): void;
  refreshWidgets(): void;
  platform(): string;
  httpGet(url: string): string;
  pickFile(): string | null;
}

declare global {
  interface Window {
    AndroidBridge?: NativeBridgeApi;
    XLMusicNative?: {
      onPlayerState?: (json: string) => void;
      onNativeEvent?: (name: string, payload: string) => void;
    };
  }
}

export const isNative = typeof window !== 'undefined' && !!window.AndroidBridge;

const listeners = new Set<(state: PlayerState) => void>();
let lastState: PlayerState = EMPTY_PLAYER;

function emit(state: PlayerState) {
  lastState = state;
  listeners.forEach((listener) => listener(state));
}

const nativeEventHandlers = new Map<string, Set<(payload: string) => void>>();

/** Подписка на события из нативной оболочки: back, filePicked, shared, openMix… */
export function onNativeEvent(name: string, handler: (payload: string) => void): () => void {
  const set = nativeEventHandlers.get(name) ?? new Set();
  set.add(handler);
  nativeEventHandlers.set(name, set);
  return () => {
    set.delete(handler);
  };
}

function dispatchNativeEvent(name: string, payload: string) {
  if (name === 'playerState') {
    try {
      emit(JSON.parse(payload) as PlayerState);
      return;
    } catch {
      /* битый пакет — игнорируем */
    }
  }
  nativeEventHandlers.get(name)?.forEach((handler) => handler(payload));
}

if (typeof window !== 'undefined') {
  window.XLMusicNative = window.XLMusicNative ?? {};
  window.XLMusicNative.onPlayerState = (json: string) => dispatchNativeEvent('playerState', json);
  window.XLMusicNative.onNativeEvent = (name: string, payload: string) => dispatchNativeEvent(name, payload ?? '');
}

/** Вызов Rust-ядра. Если нативная библиотека падает — мягко уходим в TS. */
export function core(cmd: string, payload: Record<string, unknown> = {}): any {
  if (window.AndroidBridge) {
    try {
      const response = window.AndroidBridge.core(JSON.stringify({ cmd, payload }));
      const parsed = JSON.parse(response);
      if (parsed.ok) return parsed.result;
      console.warn('[XLMusic] core error', parsed.error);
    } catch (error) {
      console.warn('[XLMusic] native core failed, fallback', error);
    }
  }
  return webCore(cmd, payload as Record<string, any>);
}

export function storageRead(key: string): string | null {
  if (window.AndroidBridge) {
    try {
      return window.AndroidBridge.storageRead(key);
    } catch {
      /* падаем в localStorage */
    }
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageWrite(key: string, value: string): void {
  if (window.AndroidBridge) {
    try {
      window.AndroidBridge.storageWrite(key, value);
      return;
    } catch {
      /* падаем в localStorage */
    }
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    /* приватный режим */
  }
}

export function toast(message: string): void {
  if (window.AndroidBridge) {
    try {
      window.AndroidBridge.toast(message);
      return;
    } catch {
      /* noop */
    }
  }
  window.dispatchEvent(new CustomEvent('xlmusic-toast', { detail: message }));
}

export function exportFile(name: string, mime: string, content: string): void {
  if (window.AndroidBridge) {
    window.AndroidBridge.exportFile(name, mime, content);
    return;
  }
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function shareText(text: string): void {
  if (window.AndroidBridge) {
    window.AndroidBridge.shareText(text);
    return;
  }
  if (navigator.share) void navigator.share({ text });
  else void navigator.clipboard?.writeText(text);
}

export function openUrl(url: string): void {
  if (window.AndroidBridge) window.AndroidBridge.openUrl(url);
  else window.open(url, '_blank', 'noopener');
}

/** Текст файла, выбранного пользователем на устройстве. */
/**
 * На устройстве открывает системный выбор файла; содержимое придёт событием
 * `filePicked`. В браузере возвращает null — экран импорта использует <input>.
 */
export function pickFile(): { name: string; content: string } | null {
  if (window.AndroidBridge) {
    try {
      window.AndroidBridge.pickFile();
    } catch {
      /* noop */
    }
  }
  return null;
}

/** HTTP-запрос вне CORS: на устройстве идёт через нативный клиент. */
export async function httpGet(url: string): Promise<string> {
  if (window.AndroidBridge) {
    const response = window.AndroidBridge.httpGet(url);
    const parsed = JSON.parse(response);
    if (parsed?.ok) return String(parsed.body ?? '');
    throw new Error(String(parsed?.error ?? 'http error'));
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export function setWidgetSummary(summary: { playlists: Array<{ id: string; name: string; count: number }>; likes: number; total: number }): void {
  if (window.AndroidBridge) {
    try {
      window.AndroidBridge.setWidgetSummary(JSON.stringify(summary));
    } catch {
      /* noop */
    }
  }
}

// ------------------------------------------------------------------ поиск

const AUDIUS_HOSTS = ['https://discoveryprovider.audius.co', 'https://api.audius.co'];
let cachedAudiusHost = '';

async function audiusHost(): Promise<string> {
  if (cachedAudiusHost) return cachedAudiusHost;
  for (const host of AUDIUS_HOSTS) {
    try {
      if (host.endsWith('api.audius.co')) {
        const response = await fetch('https://api.audius.co');
        const payload = await response.json();
        const candidate = Array.isArray(payload?.data) ? payload.data[0] : '';
        if (candidate) {
          cachedAudiusHost = candidate;
          return candidate;
        }
      } else {
        cachedAudiusHost = host;
        return host;
      }
    } catch {
      /* следующий хост */
    }
  }
  cachedAudiusHost = 'https://discoveryprovider.audius.co';
  return cachedAudiusHost;
}

function normalizeAudiusTrack(raw: any, host: string): Track | null {
  if (!raw?.id) return null;
  return {
    id: `audius:${raw.id}`,
    source: 'audius',
    sourceId: String(raw.id),
    title: raw.title ?? 'Без названия',
    artist: raw.user?.name ?? raw.user?.handle ?? 'Audius',
    album: raw.album_backlink ?? '',
    durationMs: Math.round((raw.duration ?? 0) * 1000),
    artworkUrl: raw.artwork?.['480x480'] ?? raw.artwork?.['150x150'] ?? '',
    streamUrl: `${host}/v1/tracks/${raw.id}/stream?app_name=XLMusic`,
    preview: false,
    year: Number(raw.release_date?.slice(0, 4)) || 0,
    genre: raw.genre ?? '',
    addedAt: 0,
    playCount: raw.play_count ?? 0,
  };
}

async function searchAudius(query: string): Promise<Track[]> {
  const host = await audiusHost();
  const response = await fetch(`${host}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=XLMusic&limit=25`);
  const payload = await response.json();
  const items = payload?.data ?? [];
  return items.map((item: any) => normalizeAudiusTrack(item, host)).filter(Boolean) as Track[];
}

async function searchItunes(query: string): Promise<Track[]> {
  const response = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=25`);
  const payload = await response.json();
  return (payload?.results ?? []).map((raw: any) => ({
    id: `itunes:${raw.trackId}`,
    source: 'itunes',
    sourceId: String(raw.trackId ?? ''),
    title: raw.trackName ?? '',
    artist: raw.artistName ?? '',
    album: raw.collectionName ?? '',
    durationMs: raw.trackTimeMillis ?? 30000,
    artworkUrl: (raw.artworkUrl100 ?? '').replace('100x100', '400x400'),
    streamUrl: raw.previewUrl ?? '',
    preview: true,
    year: Number(raw.releaseDate?.slice(0, 4)) || 0,
    genre: raw.primaryGenreName ?? '',
    addedAt: 0,
    playCount: 0,
  }));
}

async function searchArchive(query: string): Promise<Track[]> {
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`${query} AND mediatype:(audio)`)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&rows=15&page=1&output=json`;
  const response = await fetch(url);
  const payload = await response.json();
  const docs = payload?.response?.docs ?? [];
  return docs.map((raw: any) => ({
    id: `archive:${raw.identifier}`,
    source: 'archive',
    sourceId: String(raw.identifier ?? ''),
    title: String(raw.title ?? raw.identifier ?? ''),
    artist: Array.isArray(raw.creator) ? raw.creator.join(', ') : String(raw.creator ?? 'Internet Archive'),
    album: '',
    durationMs: 0,
    artworkUrl: `https://archive.org/services/img/${raw.identifier}`,
    streamUrl: '',
    preview: false,
    year: Number(raw.year) || 0,
    genre: '',
    addedAt: 0,
    playCount: 0,
  }));
}

const PROVIDER_MAP: Record<string, (query: string) => Promise<Track[]>> = {
  audius: searchAudius,
  itunes: searchItunes,
  archive: searchArchive,
};

export async function searchTracks(query: string, sources: string[]): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (window.AndroidBridge) {
    try {
      const response = window.AndroidBridge.search(trimmed, sources.join(','));
      const payload = JSON.parse(response);
      if (payload.ok) return payload.items as Track[];
      console.warn('[XLMusic] native search error', payload.error);
      return [];
    } catch (error) {
      console.warn('[XLMusic] native search failed', error);
      return [];
    }
  }

  const active = sources.filter((source) => PROVIDER_MAP[source]);
  const results = await Promise.allSettled(active.map((source) => PROVIDER_MAP[source](trimmed)));
  const merged = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
  return merged;
}

export async function resolveStream(track: Track): Promise<string> {
  if (track.streamUrl) return track.streamUrl;
  if (window.AndroidBridge) {
    try {
      const payload = JSON.parse(window.AndroidBridge.resolveStream(JSON.stringify(track)));
      if (payload.ok && payload.url) return payload.url as string;
    } catch {
      /* пробуем веб-вариант */
    }
  }
  if (track.source === 'archive') {
    const response = await fetch(`https://archive.org/metadata/${track.sourceId}`);
    const payload = await response.json();
    const files: any[] = payload?.files ?? [];
    const audio = files.find((file) => /\.mp3$/i.test(file.name ?? '') && !/\._/.test(file.name ?? ''));
    if (audio) return `https://archive.org/download/${track.sourceId}/${encodeURIComponent(audio.name)}`;
  }
  return '';
}

// ----------------------------------------------------------------- плеер

type PlayerCommand = Record<string, unknown> & { action: string };

function sendPlayerCommand(command: PlayerCommand): void {
  if (window.AndroidBridge) {
    window.AndroidBridge.playerCommand(JSON.stringify(command));
    return;
  }
  webPlayer.handle(command);
}

export function playerState(): PlayerState {
  if (window.AndroidBridge) {
    try {
      return JSON.parse(window.AndroidBridge.playerState()) as PlayerState;
    } catch {
      return lastState;
    }
  }
  return lastState;
}

class WebPlayer {
  private audio: HTMLAudioElement | null = null;
  private queue: Track[] = [];
  private index = -1;
  private repeat: PlayerState['repeat'] = 'off';
  private shuffle = false;
  private loading = false;

  private ensureAudio(): HTMLAudioElement {
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.preload = 'auto';
      this.audio.addEventListener('timeupdate', () => this.emit());
      this.audio.addEventListener('ended', () => this.next());
      this.audio.addEventListener('play', () => this.emit());
      this.audio.addEventListener('pause', () => this.emit());
      this.audio.addEventListener('error', () => {
        this.emit('Не удалось воспроизвести трек');
      });
    }
    return this.audio;
  }

  private emit(error?: string) {
    const audio = this.audio;
    const track = this.queue[this.index] ?? null;
    emit({
      playing: audio ? !audio.paused && !audio.ended : false,
      buffering: this.loading,
      index: this.index,
      positionMs: Math.round((audio?.currentTime ?? 0) * 1000),
      durationMs: Math.round((audio?.duration || (track?.durationMs ?? 0) / 1000) * 1000),
      queueLength: this.queue.length,
      repeat: this.repeat,
      shuffle: this.shuffle,
      track,
      error,
    });
  }

  handle(command: PlayerCommand): void {
    switch (command.action) {
      case 'play': {
        this.queue = (command.queue as Track[]) ?? [];
        this.index = Number(command.index ?? 0);
        this.repeat = (command.repeat as PlayerState['repeat']) ?? this.repeat;
        this.shuffle = Boolean(command.shuffle ?? this.shuffle);
        void this.load(true);
        break;
      }
      case 'toggle': {
        const audio = this.ensureAudio();
        if (audio.paused) {
          void audio.play().catch(() => this.emit('Нажмите ещё раз, чтобы разрешить звук'));
        } else {
          audio.pause();
        }
        break;
      }
      case 'next':
        this.next();
        break;
      case 'prev':
        this.prev();
        break;
      case 'seek': {
        const audio = this.ensureAudio();
        audio.currentTime = Number(command.positionMs ?? 0) / 1000;
        this.emit();
        break;
      }
      case 'repeat':
        this.repeat = command.mode as PlayerState['repeat'];
        this.emit();
        break;
      case 'shuffle':
        this.shuffle = Boolean(command.enabled);
        this.emit();
        break;
      case 'stop': {
        this.audio?.pause();
        this.queue = [];
        this.index = -1;
        this.emit();
        break;
      }
      case 'queue':
        this.queue = (command.queue as Track[]) ?? [];
        this.index = Number(command.index ?? this.index);
        break;
      default:
        break;
    }
  }

  private async load(autoplay: boolean) {
    const track = this.queue[this.index];
    if (!track) return;
    this.loading = true;
    this.emit();
    const url = await resolveStream(track);
    this.loading = false;
    if (!url) {
      this.emit('Нет доступного аудиопотока для этого трека');
      return;
    }
    const audio = this.ensureAudio();
    audio.src = url;
    if (autoplay) {
      try {
        await audio.play();
      } catch {
        this.emit('Нажмите Play, чтобы разрешить воспроизведение');
      }
    }
    this.emit();
  }

  next() {
    if (!this.queue.length) return;
    if (this.repeat === 'one') {
      this.audio!.currentTime = 0;
      void this.audio!.play();
      return;
    }
    if (this.index + 1 < this.queue.length) this.index += 1;
    else if (this.repeat === 'all') this.index = 0;
    else {
      this.audio?.pause();
      this.emit();
      return;
    }
    void this.load(true);
  }

  prev() {
    if (!this.queue.length) return;
    if (this.index > 0) this.index -= 1;
    else if (this.repeat === 'all') this.index = this.queue.length - 1;
    else return;
    void this.load(true);
  }
}

const webPlayer = new WebPlayer();

export const player = {
  playQueue(tracks: Track[], index = 0) {
    sendPlayerCommand({ action: 'play', queue: tracks, index });
  },
  toggle() {
    sendPlayerCommand({ action: 'toggle' });
  },
  next() {
    sendPlayerCommand({ action: 'next' });
  },
  prev() {
    sendPlayerCommand({ action: 'prev' });
  },
  seek(positionMs: number) {
    sendPlayerCommand({ action: 'seek', positionMs });
  },
  setRepeat(mode: PlayerState['repeat']) {
    sendPlayerCommand({ action: 'repeat', mode });
  },
  setShuffle(enabled: boolean) {
    sendPlayerCommand({ action: 'shuffle', enabled });
  },
  stop() {
    sendPlayerCommand({ action: 'stop' });
  },
  syncQueue(tracks: Track[], index: number) {
    sendPlayerCommand({ action: 'queue', queue: tracks, index });
  },
  state(): PlayerState {
    return playerState();
  },
  onState(listener: (state: PlayerState) => void): () => void {
    listeners.add(listener);
    listener(lastState);
    return () => listeners.delete(listener);
  },
};

// --------------------------------------------------------------- импорт

export interface CandidateRequest {
  imported: { artist: string; title: string; album: string; durationMs: number };
  candidates: Track[];
}

/**
 * Ищет кандидатов в открытых каталогах для каждого импортированного трека.
 * Ограничиваем параллелизм, чтобы не заduшить сеть и не упереться в лимиты.
 */
export async function findCandidates(
  imported: Array<{ artist: string; title: string; album: string; durationMs: number }>,
  sources: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<CandidateRequest[]> {
  let done = 0;
  return limitConcurrency(imported, 4, async (item) => {
    const query = `${item.artist} ${item.title}`.trim();
    let candidates: Track[] = [];
    try {
      candidates = await searchTracks(query, sources);
    } catch {
      candidates = [];
    }
    done += 1;
    onProgress?.(done, imported.length);
    return { imported: item, candidates: candidates.slice(0, 8) };
  });
}
