import { useSyncExternalStore } from 'react';
import { debounce, uid } from './async';
import { core, openUrl, player as platformPlayer, setWidgetSummary, storageRead, storageWrite, toast } from './platform';
import { sourceLabel } from './format';
import { SEARCH_SOURCES } from './platform';
import { emptyLibrary, EMPTY_PLAYER, type LibraryState, type PlayerState, type Playlist, type PlaylistKind, type Settings, type Track } from './types';

const STORAGE_KEY = 'xlmusic.library.v1';

export interface AppState {
  library: LibraryState;
  queue: string[];
  queueIndex: number;
  player: PlayerState;
  lastMixIds: string[];
  ready: boolean;
}

function sanitizeLibrary(raw: unknown): LibraryState {
  const base = emptyLibrary();
  if (!raw || typeof raw !== 'object') return base;
  const parsed = raw as Partial<LibraryState>;
  const settings = { ...base.settings, ...(parsed.settings ?? {}) };
  // Старые настройки могли помнить источники, которых больше нет
  // (SoundCloud, Audius, Archive): оставляем только живые.
  const live = SEARCH_SOURCES.map((source) => source.id);
  const providers = (settings.providers ?? []).filter((id) => live.includes(id));
  settings.providers = providers.length ? providers : [...live];
  return {
    version: 1,
    tracks: parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
    playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
    liked: Array.isArray(parsed.liked) ? parsed.liked : [],
    history: Array.isArray(parsed.history) ? parsed.history : [],
    settings,
  };
}

function loadLibrary(): LibraryState {
  const raw = storageRead(STORAGE_KEY);
  if (!raw) return emptyLibrary();
  try {
    return sanitizeLibrary(JSON.parse(raw));
  } catch {
    return emptyLibrary();
  }
}

let state: AppState = {
  library: loadLibrary(),
  queue: [],
  queueIndex: -1,
  player: EMPTY_PLAYER,
  lastMixIds: [],
  ready: true,
};

const subscribers = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

function commit(next: Partial<AppState>) {
  state = { ...state, ...next };
  subscribers.forEach((listener) => listener());
}

function publishWidgetSummary(library: LibraryState) {
  setWidgetSummary({
    playlists: library.playlists.slice(0, 6).map((playlist) => ({
      id: playlist.id,
      name: playlist.name,
      count: playlist.trackIds.length,
    })),
    likes: library.liked.length,
    total: Object.keys(library.tracks).length,
  });
}

// Existing playlists are immediately available after an APK upgrade.
publishWidgetSummary(state.library);
const persist = debounce((library: LibraryState) => {
  storageWrite(STORAGE_KEY, JSON.stringify(library));
  publishWidgetSummary(library);
}, 350);

function commitLibrary(library: LibraryState) {
  commit({ library });
  persist(library);
}

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getState, getState);
}

// ------------------------------------------------------------------ выборки

export function allTracks(current: AppState = state): Track[] {
  return Object.values(current.library.tracks);
}

export function tracksByIds(ids: string[], current: AppState = state): Track[] {
  return ids.map((id) => current.library.tracks[id]).filter(Boolean);
}

export function playlistTracks(playlistId: string, current: AppState = state): Track[] {
  const playlist = current.library.playlists.find((item) => item.id === playlistId);
  if (!playlist) return [];
  return tracksByIds(playlist.trackIds, current);
}

export function likedTracks(current: AppState = state): Track[] {
  return tracksByIds(current.library.liked, current);
}

export function recentTracks(limit = 12, current: AppState = state): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const entry of [...current.library.history].sort((a, b) => b.at - a.at)) {
    if (seen.has(entry.trackId)) continue;
    const track = current.library.tracks[entry.trackId];
    if (!track) continue;
    seen.add(entry.trackId);
    out.push(track);
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------------------------------------------------------- действия

export function addTracks(tracks: Track[]): void {
  const next = { ...state.library.tracks };
  let changed = false;
  for (const track of tracks) {
    if (!track?.id) continue;
    const existing = next[track.id];
    if (existing) {
      next[track.id] = { ...existing, ...track, addedAt: existing.addedAt || track.addedAt || Date.now() };
    } else {
      next[track.id] = { ...track, addedAt: track.addedAt || Date.now() };
    }
    changed = true;
  }
  if (changed) commitLibrary({ ...state.library, tracks: next });
}

export function createPlaylist(
  name: string,
  options: { trackIds?: string[]; description?: string; kind?: PlaylistKind; source?: string; cover?: string } = {},
): Playlist {
  const playlist: Playlist = {
    id: uid('pl'),
    name: name.trim() || 'Новый плейлист',
    description: options.description ?? '',
    cover: options.cover ?? '',
    kind: options.kind ?? 'manual',
    source: options.source ?? '',
    trackIds: options.trackIds ?? [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  commitLibrary({ ...state.library, playlists: [playlist, ...state.library.playlists] });
  return playlist;
}

export function updatePlaylist(playlistId: string, patch: Partial<Playlist>): void {
  const playlists = state.library.playlists.map((playlist) =>
    playlist.id === playlistId ? { ...playlist, ...patch, updatedAt: Date.now() } : playlist,
  );
  commitLibrary({ ...state.library, playlists });
}

export function deletePlaylist(playlistId: string): void {
  commitLibrary({ ...state.library, playlists: state.library.playlists.filter((item) => item.id !== playlistId) });
}

export function addToPlaylist(playlistId: string, trackIds: string[]): number {
  const playlist = state.library.playlists.find((item) => item.id === playlistId);
  if (!playlist) return 0;
  const existing = new Set(playlist.trackIds);
  const fresh = trackIds.filter((id) => !existing.has(id));
  updatePlaylist(playlistId, { trackIds: [...playlist.trackIds, ...fresh] });
  return fresh.length;
}

export function removeFromPlaylist(playlistId: string, trackId: string): void {
  const playlist = state.library.playlists.find((item) => item.id === playlistId);
  if (!playlist) return;
  updatePlaylist(playlistId, { trackIds: playlist.trackIds.filter((id) => id !== trackId) });
}

export function setPlaylistTracks(playlistId: string, trackIds: string[]): void {
  updatePlaylist(playlistId, { trackIds });
}

export function toggleLike(trackId: string): boolean {
  const liked = state.library.liked.includes(trackId)
    ? state.library.liked.filter((id) => id !== trackId)
    : [trackId, ...state.library.liked];
  commitLibrary({ ...state.library, liked });
  return liked.includes(trackId);
}

export function isLiked(trackId: string, current: AppState = state): boolean {
  return current.library.liked.includes(trackId);
}

export function updateSettings(patch: Partial<Settings>): void {
  commitLibrary({ ...state.library, settings: { ...state.library.settings, ...patch } });
}

export function recordPlay(trackId: string): void {
  const history = [{ trackId, at: Date.now() }, ...state.library.history].slice(0, 300);
  const track = state.library.tracks[trackId];
  const tracks = track
    ? { ...state.library.tracks, [trackId]: { ...track, playCount: (track.playCount ?? 0) + 1 } }
    : state.library.tracks;
  commitLibrary({ ...state.library, history, tracks });
}

/**
 * Восстановление библиотеки из резервной копии (JSON из «Бэкап»).
 * Возвращает число треков или 0, если файл не наш.
 */
export function restoreLibrary(raw: string): number {
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 0;
  }
  const incoming = parsed?.library ?? parsed;
  const tracks = incoming?.tracks;
  if (!tracks || typeof tracks !== 'object') return 0;
  const playlists = Array.isArray(incoming.playlists) ? incoming.playlists : [];
  const liked = Array.isArray(incoming.liked) ? incoming.liked.map(String) : [];
  const library: LibraryState = {
    ...state.library,
    tracks: { ...state.library.tracks, ...tracks },
    playlists: playlists.length ? playlists : state.library.playlists,
    liked: [...new Set([...state.library.liked, ...liked])],
  };
  commitLibrary(library);
  return Object.keys(tracks).length;
}

/** Импорт: создаёт плейлист из готовых треков (сопоставленных). */
export function saveImportedPlaylist(name: string, tracks: Track[], source: string, description = ''): Playlist {
  addTracks(tracks);
  return createPlaylist(name, { trackIds: tracks.map((track) => track.id), kind: 'imported', source, description });
}

// ------------------------------------------------------------------- плеер

export function playTracks(tracks: Track[], startIndex = 0): void {
  if (!tracks.length) return;
  startIndex = Number.isFinite(startIndex) ? Math.max(0, Math.min(tracks.length - 1, Math.trunc(startIndex))) : 0;
  // Треки сервисов играют внутри приложения: нативная часть сама достаёт
  // поток (Яндекс Музыка — mp3 через download-info, VK — прямая ссылка,
  // Spotify — превью). В браузер за этим больше не уводим.
  addTracks(tracks);
  const ids = tracks.map((track) => track.id);
  // Мгновенный отклик: строка подсвечивается и плеер показывает трек сразу,
  // не дожидаясь, пока нативная часть достанет поток.
  commit({
    queue: ids,
    queueIndex: startIndex,
    player: {
      ...state.player,
      track: tracks[startIndex],
      playing: true,
      buffering: true,
      positionMs: 0,
      durationMs: tracks[startIndex].durationMs || 0,
      index: startIndex,
      queueLength: ids.length,
      queueIds: ids,
    },
  });
  platformPlayer.setRepeat(state.player.repeat);
  platformPlayer.setShuffle(state.player.shuffle);
  platformPlayer.playQueue(tracks, startIndex);
  recordPlay(ids[startIndex]);
}

/** Явное действие: открыть трек в самом сервисе (не вместо прослушивания). */
export function openInService(track: Track): void {
  if (!track.externalUrl) {
    toast('У этого трека нет ссылки в сервис');
    return;
  }
  openUrl(track.externalUrl);
}

export function playMix(ids: string[]): void {
  const tracks = tracksByIds(ids);
  if (!tracks.length) return;
  commit({ lastMixIds: ids });
  playTracks(tracks, 0);
}

export function playNext(tracks: Track[]): void {
  if (!tracks.length) return;
  addTracks(tracks);
  const insertion = state.queueIndex + 1;
  const ids = tracks.map((track) => track.id);
  const queue = [...state.queue.slice(0, insertion), ...ids, ...state.queue.slice(insertion)];
  commit({ queue });
  platformPlayer.syncQueue(tracksByIds(queue), state.queueIndex);
}

export function playerSetRepeat(mode: PlayerState['repeat']): void {
  platformPlayer.setRepeat(mode);
  commit({ player: { ...state.player, repeat: mode } });
}

export function playerSetShuffle(enabled: boolean): void {
  platformPlayer.setShuffle(enabled);
  commit({ player: { ...state.player, shuffle: enabled } });
}

export function smartMixIds(options: { seedId?: string; count?: number } = {}): string[] {
  const result = core('mix.smart', {
    items: allTracks(),
    seedId: options.seedId,
    count: options.count ?? 30,
    recent: state.library.history.slice(0, 20).map((entry) => entry.trackId),
    liked: state.library.liked,
    seed: Math.floor(Date.now() / 60000) % 100000,
  });
  return (result?.ids as string[]) ?? [];
}

/**
 * Позиция приходит несколько раз в секунду. Раньше каждый такой пакет
 * пересобирал состояние и перерисовывал весь экран со списками — отсюда
 * «тяжёлый» интерфейс. Теперь прогресс квантуется по 500 мс, а смена
 * трека/паузы/буферизации по-прежнему приходит мгновенно.
 */
let lastPlayerKey = '';
platformPlayer.onState((next) => {
  const previousTrackId = state.player.track?.id;
  const key = [
    next.track?.id ?? '',
    next.playing ? 1 : 0,
    next.buffering ? 1 : 0,
    next.error ?? '',
    next.repeat,
    next.shuffle ? 1 : 0,
    next.durationMs,
    next.index,
    next.queueLength,
    Array.isArray(next.queueIds) ? next.queueIds.join('\u001f') : '',
    Math.round(next.positionMs / 500),
  ].join('|');
  if (key === lastPlayerKey) return;
  lastPlayerKey = key;
  const queue = Array.isArray(next.queueIds) && next.queueIds.length === next.queueLength && next.queueIds.every(id => typeof id === 'string' && id.length > 0)
    ? next.queueIds : next.queueLength === 0 ? [] : state.queue;
  commit({ player: next, queue, queueIndex: next.index });
  if (next.track && next.track.id !== previousTrackId && next.playing) {
    recordPlay(next.track.id);
  }
});
