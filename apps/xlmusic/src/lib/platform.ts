/**
 * Слой платформы: на устройстве всё уходит в нативную оболочку (Kotlin + Rust),
 * в браузере — в аккуратные веб-фолбэки, чтобы интерфейс можно было смотреть
 * и отлаживать без телефона.
 */

import { EMPTY_PLAYER, type PlayerState, type SearchVariant, type SourceStatus, type Track } from './types';
import { webCore } from './web-core';
import { limitConcurrency } from './async';

interface NativeBridgeApi {
  core(request: string): string;
  search(query: string, sources: string): string;
  callAsync?(method: string, payload: string, requestId: string): void;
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
  pinWidget?(kind: string): boolean;
  platform(): string;
  httpGet(url: string): string;
  pickFile(): string | null;
  pickImage?(): void;
}

declare global {
  interface Window {
    AndroidBridge?: NativeBridgeApi;
    __xlAsync?: (requestId: string, json: unknown) => void;
    XLMusicNative?: {
      onPlayerState?: (json: string) => void;
      onNativeEvent?: (name: string, payload: string) => void;
    };
  }
}

export const isNative = typeof window !== 'undefined' && !!window.AndroidBridge;

/**
 * Очередь асинхронных вызовов нативной оболочки. Синхронный мост
 * (@JavascriptInterface) выполняет сеть прямо в потоке интерфейса и вешает
 * приложение — поэтому сеть уходит в фоновый поток, а ответ приходит колбэком.
 */
const asyncPending = new Map<string, { resolve: (value: string) => void; timer: number }>();
let asyncSeq = 0;

if (typeof window !== 'undefined') {
  // Оболочка может прислать готовый объект вместо строки (так вёл себя мост до
  // 1.0.33). Приводим к строке здесь — иначе JSON.parse падает с
  // «[object Object] is not valid JSON» и поиск молча остаётся пустым.
  window.__xlAsync = (requestId: string, json: unknown) => {
    const entry = asyncPending.get(requestId);
    if (!entry) return;
    asyncPending.delete(requestId);
    window.clearTimeout(entry.timer);
    if (typeof json === 'string') {
      entry.resolve(json);
    } else {
      try {
        entry.resolve(JSON.stringify(json ?? null));
      } catch {
        entry.resolve('null');
      }
    }
  };
}

/** true, если оболочка умеет отвечать асинхронно (APK 1.0.23+). */
export function hasAsyncBridge(): boolean {
  return typeof window !== 'undefined' && typeof window.AndroidBridge?.callAsync === 'function';
}

export function nativeAsync(method: string, payload: string, timeoutMs = 20_000): Promise<string> {
  const bridge = window.AndroidBridge;
  const call = bridge?.callAsync;
  if (!bridge || typeof call !== 'function') return Promise.reject(new Error('async bridge unavailable'));
  const requestId = `x${++asyncSeq}`;
  return new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      asyncPending.delete(requestId);
      reject(new Error('timeout'));
    }, timeoutMs);
    asyncPending.set(requestId, { resolve, timer });
    try {
      call.call(bridge, method, payload, requestId);
    } catch (error) {
      asyncPending.delete(requestId);
      window.clearTimeout(timer);
      reject(error instanceof Error ? error : new Error('bridge call failed'));
    }
  });
}

const listeners = new Set<(state: PlayerState) => void>();
let lastState: PlayerState = EMPTY_PLAYER;
/** Последний известный срез очереди: next/prev отправляют его вместе с командой. */
let lastQueue: Track[] = [];
let lastIndex = 0;

function emit(state: PlayerState) {
  lastState = state;
  lastIndex = state.index;
  if (Array.isArray(state.queueIds)) {
    const known = new Map(lastQueue.map(track => [track.id, track]));
    // Do not send an old, unrelated queue back to the restored native service.
    lastQueue = state.queueIds.every(id => known.has(id)) ? state.queueIds.map(id => known.get(id)!) : [];
  } else if (!state.queueLength) lastQueue = [];
  listeners.forEach((listener) => listener(state));
}

const nativeEventHandlers = new Map<string, Set<(payload: string) => void>>();
const pendingWidgetLinks = new Map<string, string>();
const widgetLinks = new Set(['openPlaylistName', 'openMix', 'openLibrary']);

/** Подписка на события из нативной оболочки: back, filePicked, shared, openMix… */
export function onNativeEvent(name: string, handler: (payload: string) => void): () => void {
  const set = nativeEventHandlers.get(name) ?? new Set();
  set.add(handler);
  nativeEventHandlers.set(name, set);
  const pending = pendingWidgetLinks.get(name);
  if (pending !== undefined) {
    pendingWidgetLinks.delete(name);
    handler(pending);
  }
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
  const handlers = nativeEventHandlers.get(name);
  if (handlers?.size) handlers.forEach((handler) => handler(payload));
  else if (widgetLinks.has(name)) { pendingWidgetLinks.clear(); pendingWidgetLinks.set(name, payload); }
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

export interface OcrLine {
  text: string;
  /** Координаты рамки строки, нормализованы к 0…1. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Выбор картинки из галереи. Нативное окно отдаёт URI отдельным событием
 * `imagePicked` — поэтому здесь промис, а не синхронный возврат.
 */
/** Скриншоты читает только нативная оболочка: распознавание идёт на телефоне. */
export function canReadScreenshots(): boolean {
  return typeof window !== 'undefined' && typeof window.AndroidBridge?.pickImage === 'function';
}

export function pickImage(timeoutMs = 5 * 60_000): Promise<string> {
  const bridge = window.AndroidBridge;
  const openGallery = bridge?.pickImage;
  if (!bridge || typeof openGallery !== 'function') {
    return Promise.reject(new Error('галерея доступна только в приложении'));
  }
  return new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      off();
      reject(new Error('галерея не ответила'));
    }, timeoutMs);
    const off = onNativeEvent('imagePicked', (payload) => {
      window.clearTimeout(timer);
      off();
      try {
        const parsed = JSON.parse(payload ?? '{}');
        const uri = String(parsed?.uri ?? '');
        if (uri) resolve(uri);
        else reject(new Error('картинка не выбрана'));
      } catch {
        reject(new Error('картинка не выбрана'));
      }
    });
    try {
      openGallery.call(bridge);
    } catch {
      window.clearTimeout(timer);
      off();
      reject(new Error('не удалось открыть галерею'));
    }
  });
}

/** Распознаёт строки текста на картинке — целиком на устройстве. */
export async function ocrImage(uri: string): Promise<OcrLine[]> {
  if (!hasAsyncBridge()) throw new Error('распознавание доступно только в приложении');
  const parsed = JSON.parse(await nativeAsync('ocrImage', JSON.stringify({ uri }), 120_000));
  if (!parsed?.ok) throw new Error(String(parsed?.error ?? 'не удалось прочитать скриншот'));
  const lines = Array.isArray(parsed.lines) ? parsed.lines : [];
  return lines
    .map((line: Partial<OcrLine>) => ({
      text: String(line?.text ?? '').trim(),
      x: Number(line?.x ?? 0),
      y: Number(line?.y ?? 0),
      w: Number(line?.w ?? 0),
      h: Number(line?.h ?? 0),
    }))
    .filter((line: OcrLine) => line.text.length > 0);
}

/** HTTP-запрос вне CORS: на устройстве идёт через нативный клиент. */
export async function httpGet(url: string): Promise<string> {
  if (window.AndroidBridge && hasAsyncBridge()) {
    const parsed = JSON.parse(await nativeAsync('httpGet', url, 25_000));
    if (parsed?.ok) return String(parsed.body ?? '');
    throw new Error(String(parsed?.error ?? 'http error'));
  }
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

/** POST нативной оболочкой: нужен для запросов, где нужен заголовок Content-Type. */
export async function httpPostJson(url: string, body: string, headers: Record<string, string> = {}): Promise<string> {
  if (window.AndroidBridge && hasAsyncBridge()) {
    const parsed = JSON.parse(
      await nativeAsync('httpPost', JSON.stringify({ url, body, headers: JSON.stringify(headers) }), 25_000),
    );
    if (parsed?.ok) return String(parsed.body ?? '');
    throw new Error(String(parsed?.error ?? 'post error'));
  }
  const response = await fetch(url, { method: 'POST', body, headers });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/** Информация об оболочке: версия APK, устройство, версия ядра. */
export function platformInfo(): { version?: string; versionCode?: number; coreVersion?: string; device?: string; android?: string } {
  if (!window.AndroidBridge) return {};
  try {
    return JSON.parse(window.AndroidBridge.platform());
  } catch {
    return {};
  }
}

export type HomeWidgetKind = 'studio' | 'vinyl' | 'pocket' | 'pulse' | 'crate';
/** Native launcher always owns and confirms widget placement. */
export function pinHomeWidget(kind: HomeWidgetKind): boolean {
  try { return window.AndroidBridge?.pinWidget?.(kind) === true; } catch { return false; }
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

/**
 * Система открытого поиска.
 *
 * Идея: один запрос — это не один HTTP-запрос, а «план». Ядро (Rust или его
 * TS-зеркало) разворачивает строку в варианты (чистый вид, латиница, слова
 * местами), источник сообщает живой статус, а результаты склеиваются и
 * ранжируются с объяснением, почему трек попал в выдачу.
 */

export interface SearchSource {
  id: string;
  label: string;
  note: string;
  /** Полные треки: только такие источники и участвуют в поиске. */
  full: boolean;
}

/**
 * Каталоги, которые отдают **полные** треки без ключей, без подписки и без
 * 30-секундных превью. Яндекс Музыка, VK и Spotify удалены из приложения.
 */
export const SEARCH_SOURCES: SearchSource[] = [
  { id: 'sefon', label: 'SeFon', note: 'mp3 до 320, полные', full: true },
];

/** Все источники активны: ключей в приложении больше нет. */
export const ACTIVE_SOURCES = SEARCH_SOURCES;
export const DISABLED_SOURCES: SearchSource[] = [];
export const KEYLESS_SOURCES = SEARCH_SOURCES.map((source) => source.id);
export const KEYED_IDS: string[] = [];
export const GUEST_SOURCES: string[] = [];
/** Каталоги полных треков, которые опрашиваются первыми. */
export const FULL_KEYLESS_SOURCES = ['sefon'];

export function sourceMeta(id: string): SearchSource {
  return (
    SEARCH_SOURCES.find((item) => item.id === id) ?? { id, label: id, note: '', full: false }
  );
}

const HEALTH_KEY = 'xlmusic.sourceHealth.v1';

export interface SourceHealth {
  id: string;
  ok: boolean;
  at: number;
  error?: string;
}

export function sourceHealth(): Record<string, SourceHealth> {
  try {
    const raw = storageRead(HEALTH_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SourceHealth>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Здоровье каталогов: помним, кто ответил последним, и ставим живые источники
 * первыми — так поиск не тратит время на заведомо лежащий сервис.
 */
export function recordSourceHealth(status: SourceStatus): void {
  if (!status?.id || status.id === '*') return;
  try {
    const all = sourceHealth();
    all[status.id] = {
      id: status.id,
      ok: status.state === 'ok',
      at: Date.now(),
      error: status.state === 'error' ? status.error : undefined,
    };
    storageWrite(HEALTH_KEY, JSON.stringify(all));
  } catch {
    /* здоровье — вспомогательная метрика */
  }
}

export function healthyFirst(ids: string[]): string[] {
  const health = sourceHealth();
  return [...ids].sort((a, b) => {
    const left = health[a];
    const right = health[b];
    const leftBad = left && left.ok === false ? 1 : 0;
    const rightBad = right && right.ok === false ? 1 : 0;
    if (leftBad !== rightBad) return leftBad - rightBad;
    return (right?.at ?? 0) - (left?.at ?? 0);
  });
}

export function availableSources(): string[] {
  return [...KEYLESS_SOURCES];
}

export type SearchMode = 'open';

/**
 * Чем искать: по умолчанию — каталог полных треков (SeFon).
 * Выбор пользователя в настройках уважается, если источник доступен.
 */
export function searchSources(enabled: string[] = []): string[] {
  const available = new Set(availableSources());
  const full = FULL_KEYLESS_SOURCES.filter((id) => available.has(id));
  const chosen = enabled.filter((id) => available.has(id));
  if (chosen.length) return healthyFirst(chosen);
  return healthyFirst(full.length ? full : [...available]);
}

export function searchMode(): SearchMode {
  return 'open';
}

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
  const preferred = await audiusHost();
  const hosts = [preferred, ...AUDIUS_HOSTS.filter((host) => host !== preferred)];
  let lastError: unknown = null;
  for (const host of hosts) {
    try {
      const response = await fetch(`${host}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=XLMusic&limit=25`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const items = payload?.data ?? [];
      cachedAudiusHost = host;
      return items.map((item: any) => normalizeAudiusTrack(item, host)).filter(Boolean) as Track[];
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('audius недоступен');
}

async function searchItunes(query: string): Promise<Track[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=25`;
  let payload: any;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    payload = await response.json();
  } catch {
    // iTunes не отдаёт CORS-заголовков — в браузере выручает JSONP.
    payload = await jsonp(url);
  }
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

/** JSONP — единственный способ дотянуться до Deezer из браузера (CORS). */
function jsonp<T>(url: string, timeoutMs = 9000): Promise<T> {
  return new Promise((resolve, reject) => {
    const callback = `__xljsonp${Math.floor(Math.random() * 1e9)}`;
    const script = document.createElement('script');
    const cleanup = () => {
      delete (window as any)[callback];
      script.remove();
      window.clearTimeout(timer);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('timeout'));
    }, timeoutMs);
    (window as any)[callback] = (payload: T) => {
      cleanup();
      resolve(payload);
    };
    script.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${callback}`;
    script.onerror = () => {
      cleanup();
      reject(new Error('jsonp error'));
    };
    document.head.appendChild(script);
  });
}

async function searchDeezer(query: string): Promise<Track[]> {
  const payload: any = await jsonp(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=25`);
  const data: any[] = payload?.data ?? [];
  return data.map((raw: any) => ({
    id: `deezer:${raw.id}`,
    source: 'deezer',
    sourceId: String(raw.id ?? ''),
    title: raw.title ?? '',
    artist: raw.artist?.name ?? '',
    album: raw.album?.title ?? '',
    durationMs: Math.round((raw.duration ?? 0) * 1000),
    artworkUrl: raw.album?.cover_medium ?? raw.album?.cover_big ?? '',
    streamUrl: raw.preview ?? '',
    preview: true,
    year: 0,
    genre: '',
    addedAt: 0,
    playCount: 0,
  }));
}

const PROVIDER_MAP: Record<string, (query: string) => Promise<Track[]>> = {
  audius: searchAudius,
  itunes: searchItunes,
  archive: searchArchive,
  deezer: searchDeezer,
};

export interface SearchStats {
  items: Track[];
  stats: SourceStatus[];
}

function emptyStats(sources: string[], state: SourceStatus['state'] = 'idle'): SourceStatus[] {
  return sources.map((id) => ({ id, label: sourceMeta(id).label, state, count: 0 }));
}

/**
 * Один проход по заданному списку источников (нативно или в браузере).
 * Отдельная функция нужна для двухступенчатого поиска: сначала сервисы,
 * открытые каталоги — только если сервисы не дали вообще ничего.
 */
async function runSearch(
  trimmed: string,
  active: string[],
  sources: string[],
  onSource?: (status: SourceStatus) => void,
): Promise<SearchStats> {
  if (window.AndroidBridge) {
    onSource?.({ id: '*', label: 'catalogues', state: 'loading', count: 0 });
    try {
      const response = hasAsyncBridge()
        ? await nativeAsync(
            'search',
            JSON.stringify({ query: trimmed, sources: active.join(','), secrets: '{}' }),
            15_000,
          )
        : window.AndroidBridge.search(trimmed, active.filter((source) => KEYLESS_SOURCES.includes(source)).join(',') || KEYLESS_SOURCES.join(','));
      let payload: any;
      try {
        payload = JSON.parse(response);
      } catch (parseError) {
        const message = parseError instanceof Error ? parseError.message : 'bad json';
        console.warn('[XLMusic] native search returned non-JSON', typeof response, message);
        return {
          items: [],
          stats: emptyStats(sources, 'error').map((status) => ({
            ...status,
            error: `ответ оболочки не разобран: ${message}`,
          })),
        };
      }
      if (payload.ok) {
        const items = (payload.items ?? []) as Track[];
        const stats: SourceStatus[] = Array.isArray(payload.stats) && payload.stats.length
          ? payload.stats.map((raw: any) => ({
              id: String(raw.id),
              label: sourceMeta(String(raw.id)).label,
              state: raw.ok === false ? 'error' : 'ok',
              count: Number(raw.count ?? 0),
              ms: Number(raw.ms ?? 0),
              error: raw.error ? String(raw.error) : undefined,
            }))
          : sources.map((id) => ({
              id,
              label: sourceMeta(id).label,
              state: 'ok' as const,
              count: items.filter((track) => track.source === id).length,
            }));
        stats.forEach((status) => {
          recordSourceHealth(status);
          onSource?.(status);
        });
        return { items, stats };
      }
      console.warn('[XLMusic] native search error', payload.error);
      return { items: [], stats: emptyStats(sources, 'error') };
    } catch (error) {
      console.warn('[XLMusic] native search failed', error);
      return { items: [], stats: emptyStats(sources, 'error') };
    }
  }

  const browserSources = active.filter((source) => PROVIDER_MAP[source]);
  onSource?.({ id: '*', label: 'catalogues', state: 'loading', count: 0 });
  const settled = await Promise.all(
    browserSources.map(async (source) => {
      const startedAt = Date.now();
      try {
        const call = PROVIDER_MAP[source];
        let items: Track[];
        try {
          items = await call(trimmed);
        } catch {
          // один повтор спустя мгновение — помогает при «рваном» мобильном интернете
          await new Promise((resolve) => setTimeout(resolve, 350));
          items = await call(trimmed);
        }
        onSource?.({ id: source, label: sourceMeta(source).label, state: 'ok', count: items.length, ms: Date.now() - startedAt });
        return { source, items, error: false };
      } catch (error) {
        const failStatus: SourceStatus = {
          id: source,
          label: sourceMeta(source).label,
          state: 'error',
          count: 0,
          ms: Date.now() - startedAt,
          error: error instanceof Error ? error.message : 'error',
        };
        recordSourceHealth(failStatus);
        onSource?.(failStatus);
        return { source, items: [] as Track[], error: true };
      }
    }),
  );

  const items = settled.flatMap((entry) => entry.items);
  const stats: SourceStatus[] = settled.map((entry) => ({
    id: entry.source,
    label: sourceMeta(entry.source).label,
    state: entry.error ? 'error' : 'ok',
    count: entry.items.length,
  }));
  return { items, stats };
}

/**
 * Поиск идёт по единственному каталогу полных треков — SeFon. Никаких
 * «резервных» ступеней и подмены другими сайтами: что нашлось, то и играет.
 */
export async function searchTracks(
  query: string,
  sources: string[],
  onSource?: (status: SourceStatus) => void,
): Promise<SearchStats> {
  const trimmed = query.trim();
  if (!trimmed) return { items: [], stats: emptyStats(sources) };

  const allowed = new Set(availableSources());
  const candidates = sources.filter((source) => allowed.has(source));
  const ordered = searchSources(candidates);
  const primary = ordered.length ? ordered : healthyFirst(candidates);
  if (!primary.length) return { items: [], stats: emptyStats(sources, 'error') };

  return runSearch(trimmed, primary, sources, onSource);
}

// ------------------------------------------------------------ кэш и история

const SEARCH_CACHE_TTL = 5 * 60 * 1000;
const searchCache = new Map<string, { at: number; value: SearchStats }>();

function cacheKey(query: string, sources: string[], fullOnly: boolean): string {
  return `${query.toLowerCase()}|${[...sources].sort().join(',')}|${fullOnly ? 'full' : 'all'}`;
}

const RECENT_KEY = 'xlmusic.search.recent.v1';

export function recentSearches(): string[] {
  try {
    const raw = storageRead(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean).slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function pushRecentSearch(query: string): string[] {
  const trimmed = query.trim();
  if (trimmed.length < 2) return recentSearches();
  const next = [trimmed, ...recentSearches().filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8);
  storageWrite(RECENT_KEY, JSON.stringify(next));
  return next;
}

export function clearRecentSearches(): string[] {
  storageWrite(RECENT_KEY, '[]');
  return [];
}

// ------------------------------------------------------------- исполнитель

export interface ProbeResult {
  id: string;
  ok: boolean;
  count: number;
  ms: number;
  error?: string;
}

/** ------------------------------- реальная статистика прослушивания */

export interface StatsEntry {
  id: string;
  title: string;
  artist: string;
  art: string;
  /** Реально проигранные секунды (не длительность трека). */
  seconds: number;
  plays: number;
  playsScope?: 'period' | 'lifetime';
  durationMs: number;
}

export interface StatsArtist {
  name: string;
  art?: string;
  seconds: number;
}

export interface StatsPeriod {
  seconds: number;
  tracks: StatsEntry[];
  artists: StatsArtist[];
}

export interface ListeningStats {
  totalSeconds: number;
  trackCount: number;
  today: number;
  day: StatsPeriod;
  week: StatsPeriod;
  month: StatsPeriod;
  year: StatsPeriod;
  days: { d: string; s: number }[];
}

function toStatsEntry(raw: any): StatsEntry {
  return {
    id: String(raw?.id ?? ''),
    title: String(raw?.title ?? ''),
    artist: String(raw?.artist ?? ''),
    art: String(raw?.art ?? ''),
    seconds: Number(raw?.seconds ?? 0),
    plays: Number(raw?.plays ?? 0),
    playsScope: raw?.playsScope === 'period' ? 'period' : 'lifetime',
    durationMs: Number(raw?.durationMs ?? 0),
  };
}

function toStatsPeriod(raw: any): StatsPeriod {
  return {
    seconds: Number(raw?.seconds ?? 0),
    tracks: Array.isArray(raw?.tracks) ? raw.tracks.map(toStatsEntry) : [],
    artists: Array.isArray(raw?.artists)
      ? raw.artists.map((item: any) => ({
          name: String(item?.name ?? ''),
          art: item?.art ? String(item.art) : undefined,
          seconds: Number(item?.seconds ?? 0),
        }))
      : [],
  };
}

/**
 * Срез статистики из нативного слоя: секунды считает сам плеер, по одной в
 * секунду, пока звук идёт. В браузере считать нечего — вернётся null.
 */
export async function listeningStats(): Promise<ListeningStats | null> {
  if (!window.AndroidBridge || !hasAsyncBridge()) return null;
  try {
    const raw = await nativeAsync('stats', '{}', 15_000);
    const payload = JSON.parse(raw) as any;
    if (!payload?.ok) return null;
    return {
      totalSeconds: Number(payload.totalSeconds ?? 0),
      trackCount: Number(payload.trackCount ?? 0),
      today: Number(payload.today ?? 0),
      day: toStatsPeriod(payload.day),
      week: toStatsPeriod(payload.week),
      month: toStatsPeriod(payload.month),
      year: toStatsPeriod(payload.year),
      days: Array.isArray(payload.days)
        ? payload.days.map((item: any) => ({ d: String(item?.d ?? ''), s: Number(item?.s ?? 0) }))
        : [],
    };
  } catch {
    return null;
  }
}

export async function resetListeningStats(): Promise<void> {
  if (!window.AndroidBridge || !hasAsyncBridge()) return;
  try {
    await nativeAsync('statsReset', '{}', 10_000);
  } catch {
    /* сброс не критичен */
  }
}

export interface PlaybackAuditRow {
  id: string;
  source: string;
  title: string;
  artist: string;
  ok: boolean;
  ms: number;
  alts: number;
  url: string;
  error: string;
}

export interface PlaybackAudit {
  query: string;
  found: number;
  checked: number;
  playable: number;
  rows: PlaybackAuditRow[];
  sources: { id: string; error: string }[];
}

/**
 * Самопроверка воспроизведения на телефоне: приложение берёт настоящую выдачу
 * по запросу и разрешает каждый трек целиком, со проверкой ссылки. Это
 * единственный честный способ узнать с мобильной сети, что именно не играет.
 */
export async function auditPlayback(query?: string, limit = 12): Promise<PlaybackAudit | null> {
  if (!window.AndroidBridge || !hasAsyncBridge()) return null;
  const target = (query ?? recentSearches()[0] ?? 'music').trim() || 'music';
  const raw = await nativeAsync('audit', JSON.stringify({ query: target, limit }), 180_000);
  const payload = JSON.parse(raw) as any;
  if (!payload?.ok) throw new Error(payload?.error ?? 'аудит не выполнен');
  return {
    query: String(payload.query ?? target),
    found: Number(payload.found ?? 0),
    checked: Number(payload.checked ?? 0),
    playable: Number(payload.playable ?? 0),
    rows: (payload.rows ?? []).map((row: any) => ({
      id: String(row.id ?? ''),
      source: String(row.source ?? ''),
      title: String(row.title ?? ''),
      artist: String(row.artist ?? ''),
      ok: Boolean(row.ok),
      ms: Number(row.ms ?? 0),
      alts: Number(row.alts ?? 0),
      url: String(row.url ?? ''),
      error: String(row.error ?? ''),
    })),
    sources: (payload.sources ?? []).map((item: any) => ({
      id: String(item.id ?? ''),
      error: String(item.error ?? ''),
    })),
  };
}

/**
 * Проверка пачки результатов сразу после выдачи. Возвращает id тех треков,
 * которые не подтвердились: интерфейс убирает их из списка, чтобы в нём
 * оставалось только то, что реально играет. Ссылки подтверждённых треков
 * остаются в кэше, поэтому тап запускает мгновенно.
 */
let verifyInFlight = false;

export async function verifyPlayability(items: Track[], limit = 14): Promise<string[]> {
  if (!window.AndroidBridge || !hasAsyncBridge()) return [];
  // Быстрые повторные поиски не должны плодить параллельные проверки:
  // каждая занимает поток в нативном пуле.
  if (verifyInFlight) return [];
  const batch = items
    .filter((item) => item.source === 'sefon')
    .slice(0, limit);
  if (!batch.length) return [];
  verifyInFlight = true;
  try {
    const raw = await nativeAsync('verify', JSON.stringify({ tracks: batch, limit }), 60_000);
    const payload = JSON.parse(raw) as any;
    const rows: any[] = Array.isArray(payload?.rows) ? payload.rows : [];
    if (!rows.length) return [];
    const dead = rows.filter((row) => row?.ok === false).map((row) => String(row.id));
    // Если не подтвердилось больше половины — это отказ каталога или сети,
    // а не «треки плохие». Тогда список не трогаем.
    if (dead.length / rows.length > 0.5) return [];
    return dead;
  } catch {
    return [];
  } finally {
    verifyInFlight = false;
  }
}

export function auditReport(audit: PlaybackAudit): string {
  const lines = [
    `XLMusic · проверка воспроизведения`,
    `запрос «${audit.query}»: играют ${audit.playable} из ${audit.checked} (в выдаче ${audit.found})`,
  ];
  audit.sources.forEach((item) => lines.push(`каталог ${item.id}: ${item.error}`));
  audit.rows.forEach((row) => {
    const name = row.artist ? `${row.artist} — ${row.title}` : row.title;
    lines.push(
      `${row.ok ? 'OK ' : 'НЕТ'} ${row.source} · ${name} · ${row.ms} ms${
        row.ok ? ` · запасных ${row.alts}` : ` · ${row.error}`
      }`,
    );
  });
  return lines.join('\n');
}

/**
 * Диагностика каталогов: по одному короткому запросу на источник.
 * Нужна, чтобы вместо общего «нет интернета» было видно, кто именно упал и почему.
 */
export async function probeCatalogues(sources?: string[]): Promise<ProbeResult[]> {
  const list = sources ?? availableSources();
  if (!list.length) return [];
  if (window.AndroidBridge && hasAsyncBridge()) {
    try {
      const raw = await nativeAsync(
        'probe',
        JSON.stringify({ sources: list.join(','), secrets: '{}' }),
        60_000,
      );
      const parsed = JSON.parse(raw) as { ok?: boolean; results?: ProbeResult[] };
      const results = parsed?.results ?? [];
      results.forEach((result) => recordSourceHealth({
        id: result.id,
        label: sourceMeta(result.id).label,
        state: result.ok ? 'ok' : 'error',
        count: result.count,
        ms: result.ms,
        error: result.error,
      }));
      return results;
    } catch (error) {
      return list.map((id) => ({
        id,
        ok: false,
        count: 0,
        ms: 0,
        error: error instanceof Error ? error.message : 'диагностика недоступна',
      }));
    }
  }
  const results: ProbeResult[] = [];
  for (const id of list) {
    const provider = PROVIDER_MAP[id];
    if (!provider) {
      results.push({ id, ok: false, count: 0, ms: 0, error: 'источник работает только в приложении' });
      continue;
    }
    const startedAt = Date.now();
    try {
      const items = await provider('music');
      results.push({ id, ok: true, count: items.length, ms: Date.now() - startedAt });
    } catch (error) {
      results.push({
        id,
        ok: false,
        count: 0,
        ms: Date.now() - startedAt,
        error: error instanceof Error ? error.message : 'ошибка',
      });
    }
  }
  return results;
}

/** Есть ли вообще интернет: короткий запрос к сервису проверки связности. */
export async function networkCheck(): Promise<{ online: boolean; detail: string }> {
  try {
    if (window.AndroidBridge) {
      await httpGet('https://connectivitycheck.gstatic.com/generate_204');
    } else {
      // В браузере CORS не даёт прочитать ответ — достаточно самого факта,
      // что запрос не оборвался по сети.
      await fetch('https://connectivitycheck.gstatic.com/generate_204', { mode: 'no-cors', cache: 'no-store' });
    }
    return { online: true, detail: 'сеть доступна' };
  } catch (error) {
    return { online: false, detail: error instanceof Error ? error.message : 'нет ответа' };
  }
}

/** ------------------------------- карточки для соцсетей */

export interface ShareArtist {
  name: string;
  seconds: number;
  art?: string;
}

export interface ShareCardData {
  kind: 'track' | 'artists' | 'totals';
  label: string;
  period?: 'day' | 'week' | 'month' | 'year' | 'artists' | 'totals';
  locale?: 'ru' | 'en';
  title?: string;
  artist?: string;
  art?: string;
  /** Source track duration, not cumulative time listened. */
  durationMs?: number;
  seconds?: number;
  plays?: number;
  playsScope?: 'period' | 'lifetime';
  caption?: string;
  artists?: ShareArtist[];
  today?: number;
  week?: number;
  month?: number;
  tracks?: number;
}

/** Нативная карточка: PNG 1080×1920 рисуется на телефоне и уходит в «Поделиться». */
export async function shareStory(card: ShareCardData): Promise<{ ok: boolean; error?: string; path?: string }> {
  if (!hasAsyncBridge()) return { ok: false, error: 'native-only' };
  try {
    const raw = await nativeAsync('shareStory', JSON.stringify(card), 45_000);
    const payload = JSON.parse(raw) as { ok?: boolean; error?: string; path?: string };
    return { ok: Boolean(payload?.ok), error: payload?.error, path: payload?.path };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'share failed' };
  }
}

/** Обложка для canvas без CORS. Native возвращает ограниченный JPEG, не музыкальный поток. */
export async function storyArtwork(url: string): Promise<string | null> {
  if (!url || !hasAsyncBridge()) return null;
  try {
    const raw = await nativeAsync('storyArtwork', JSON.stringify({ url }), 15_000);
    const result = JSON.parse(raw) as { ok?: boolean; data?: string };
    return result.ok && typeof result.data === 'string' && result.data.startsWith('data:image/jpeg;base64,') ? result.data : null;
  } catch {
    return null;
  }
}

export interface StoryShareResult { ok: boolean; error?: string; path?: string }

/** Отправляет именно PNG, который пользователь видел в предпросмотре.
 * Небольшие блоки избегают больших строк в Android JS-мосте; нативный слой
 * проверяет размер и формат файла перед открытием системной шторки.
 */
export async function shareStoryPng(blob: Blob, card: ShareCardData): Promise<StoryShareResult> {
  if (!hasAsyncBridge()) return { ok: false, error: 'native-only' };
  let token = '';
  const call = async (method: string, body: object): Promise<any> =>
    JSON.parse(await nativeAsync(method, JSON.stringify(body), 20_000));
  try {
    if (blob.type !== 'image/png' || blob.size < 100 || blob.size > 12_000_000) {
      return { ok: false, error: 'invalid PNG size' };
    }
    const start = await call('storyPngStart', { kind: card.kind, caption: card.caption || 'XLMusic', size: blob.size });
    if (!start.ok || typeof start.token !== 'string') throw new Error(start.error || 'share start failed');
    token = start.token;
    const chunkSize = 96 * 1024;
    for (let offset = 0, index = 0; offset < blob.size; offset += chunkSize, index += 1) {
      const part = blob.slice(offset, offset + chunkSize);
      const buffer = typeof part.arrayBuffer === 'function' ? await part.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error || new Error('PNG read failed'));
        reader.readAsArrayBuffer(part);
      });
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const ack = await call('storyPngChunk', { token, index, data: btoa(binary) });
      if (!ack.ok) throw new Error(ack.error || 'share upload failed');
    }
    const result = await call('storyPngFinish', { token });
    if (!result.ok) throw new Error(result.error || 'share failed');
    token = '';
    return { ok: true, path: result.path };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'share failed' };
  } finally {
    if (token) void call('storyPngCancel', { token }).catch(() => undefined);
  }
}

export interface ArtistCatalogue {
  items: Track[];
  aliases: string[];
  stats: SourceStatus[];
  variants: SearchVariant[];
}

/** Каталог исполнителя: открытый поиск по имени + фильтр по исполнителю в ядре. */
export async function artistCatalogue(
  artist: string,
  sources: string[],
  options: { limit?: number; onSource?: (status: SourceStatus) => void } = {},
): Promise<ArtistCatalogue> {
  const trimmed = artist.trim();
  if (!trimmed) return { items: [], aliases: [], stats: [], variants: [] };
  const run = await searchOpen(trimmed, sources, { onSource: options.onSource });
  const filtered = core('search.artist', {
    artist: trimmed,
    items: run.items,
    limit: options.limit ?? 40,
  }) as { items?: Track[]; aliases?: string[] };
  return {
    items: filtered?.items ?? [],
    aliases: filtered?.aliases ?? [trimmed],
    stats: run.stats,
    variants: run.variants,
  };
}

export interface ExpandedSearch {
  items: Track[];
  stats: SourceStatus[];
  variants: SearchVariant[];
  used: SearchVariant[];
  cached: boolean;
}

/**
 * Полный проход открытого поиска: варианты запроса → источники → склейка
 * и ранжирование ядром. Останавливается, как только набралось достаточно.
 */
const openInflight = new Map<string, Promise<ExpandedSearch>>();

/**
 * Полный проход открытого поиска: варианты запроса → источники → склейка
 * и ранжирование ядром. Одинаковые одновременные запросы склеиваются в один,
 * поэтому быстрый ввод не плодит параллельные круги по сети.
 */
export async function searchOpen(
  query: string,
  sources: string[],
  options: {
    fullOnly?: boolean;
    onSource?: (status: SourceStatus) => void;
    onStage?: (stage: { variants: SearchVariant[]; used: SearchVariant[] }) => void;
  } = {},
): Promise<ExpandedSearch> {
  const trimmed = query.trim();
  const fullOnly = options.fullOnly ?? false;
  if (!trimmed) return { items: [], stats: emptyStats(sources), variants: [], used: [], cached: false };

  const key = cacheKey(trimmed, sources, fullOnly);
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL) {
    const variants = (core('search.expand', { query: trimmed })?.variants ?? []) as SearchVariant[];
    return { ...cached.value, variants, used: variants.slice(0, 1), cached: true };
  }

  const running = openInflight.get(key);
  if (running) return running;

  const task = runOpenSearch(trimmed, sources, fullOnly, key, options);
  openInflight.set(key, task);
  try {
    return await task;
  } finally {
    openInflight.delete(key);
  }
}

async function runOpenSearch(
  trimmed: string,
  sources: string[],
  fullOnly: boolean,
  key: string,
  options: {
    onSource?: (status: SourceStatus) => void;
    onStage?: (stage: { variants: SearchVariant[]; used: SearchVariant[] }) => void;
  },
): Promise<ExpandedSearch> {
  const variants: SearchVariant[] = ((core('search.expand', { query: trimmed })?.variants ?? []) as SearchVariant[]).slice(0, 4);
  const used: SearchVariant[] = [];
  const statsById = new Map<string, SourceStatus>();
  const pool = new Map<string, Track>();

  const absorb = (run: SearchStats) => {
    run.stats.forEach((status) => {
      const previous = statsById.get(status.id);
      statsById.set(status.id, {
        ...status,
        count: (previous?.count ?? 0) + status.count,
        state: status.state === 'error' ? (previous?.state === 'ok' ? 'ok' : 'error') : 'ok',
      });
    });
    run.items.forEach((track) => pool.set(track.id, track));
  };

  // Первый вариант — сразу; если он дал мало, остальные пробуем параллельно,
  // чтобы вторая попытка не растягивала ожидание ещё на один круг по сети.
  const first = variants[0];
  if (first) {
    used.push(first);
    options.onStage?.({ variants, used: [...used] });
    absorb(await searchTracks(first.query, sources, options.onSource));
  }
  const rest = variants.slice(1, 3);
  if (rest.length && pool.size < 12) {
    rest.forEach((variant) => used.push(variant));
    options.onStage?.({ variants, used: [...used] });
    const runs = await Promise.all(
      rest.map((variant) => searchTracks(variant.query, sources).catch(() => ({ items: [], stats: [] } as SearchStats))),
    );
    runs.forEach(absorb);
  }

  // Если каталоги почти молчат, добиваем «ключевым словом» запроса:
  // «Ваня Дмитриенко live» → «Дмитриенко». Помогает и на длинных русских
  // названиях, где каталоги не находят совпадения целиком.
  if (pool.size < 6) {
    const words = trimmed.split(/\s+/).filter((word) => word.length >= 4 && !/^(the|and|feat|ft|official|video|remix|live)$/i.test(word));
    const longest = words.sort((a, b) => b.length - a.length)[0];
    if (longest && longest.toLowerCase() !== trimmed.toLowerCase()) {
      const keyVariant: SearchVariant = { query: longest, kind: 'token' };
      used.push(keyVariant);
      options.onStage?.({ variants: [...variants, keyVariant], used: [...used] });
      const run = await searchTracks(longest, sources).catch(() => ({ items: [], stats: [] } as SearchStats));
      absorb(run);
    }
  }

  const rankedRaw = core('search.rank', {
    query: trimmed,
    items: [...pool.values()],
    filters: { fullOnly },
    explain: true,
  });
  let items = ((rankedRaw?.items ?? []) as Track[]).slice(0, 60);
  if (!items.length && pool.size) {
    // Каталоги что-то нашли, но по весу всё ниже порога: показываем без отсева,
    // чтобы «ничего не найдено» не появлялось при живых результатах.
    const loose = core('search.rank', { query: '', items: [...pool.values()], explain: false });
    items = ((loose?.items ?? []) as Track[]).slice(0, 60);
  }
  const stats: SourceStatus[] = sources.map(
    (id) => statsById.get(id) ?? { id, label: sourceMeta(id).label, state: 'idle', count: 0 },
  );

  const result: SearchStats = { items, stats };
  searchCache.set(key, { at: Date.now(), value: result });
  prewarmTop(items);
  return { ...result, variants, used, cached: false };
}

/**
 * Прогрев ссылок верхних результатов сразу после выдачи: пока пользователь
 * смотрит список, ссылка уже разрешена, и тап включает трек без ожидания.
 */
function prewarmTop(items: Track[]): void {
  if (!window.AndroidBridge || !hasAsyncBridge()) return;
  items
    .filter((item) => !item.streamUrl && item.source === 'sefon')
    .slice(0, 3)
    .forEach((item) => {
      void nativeAsync('resolveStream', JSON.stringify(item), 12_000).catch(() => undefined);
    });
}

export async function resolveStream(track: Track): Promise<string> {
  if (track.streamUrl) return track.streamUrl;
  if (window.AndroidBridge) {
    try {
      const raw = hasAsyncBridge()
        ? await nativeAsync('resolveStream', JSON.stringify(track), 20_000)
        : window.AndroidBridge.resolveStream(JSON.stringify(track));
      const payload = JSON.parse(raw);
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
      queueIds: this.queue.map(track => track.id),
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
      this.emit('Сервис не отдал поток — добавьте ключ в настройках или выберите другой трек');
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
    lastQueue = tracks;
    lastIndex = index;
    sendPlayerCommand({ action: 'play', queue: tracks, index });
  },
  toggle() {
    sendPlayerCommand({ action: 'toggle' });
  },
  next() {
    // Срез очереди едет вместе с командой: даже если сервис перезапустился,
    // «дальше» найдёт следующий трек, а не промолчит.
    sendPlayerCommand({ action: 'next', queue: lastQueue.length ? lastQueue : undefined, index: lastIndex });
  },
  prev() {
    sendPlayerCommand({ action: 'prev', queue: lastQueue.length ? lastQueue : undefined, index: lastIndex });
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
    lastQueue = tracks;
    lastIndex = index;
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
      const run = await searchTracks(query, sources);
      candidates = run.items;
    } catch {
      candidates = [];
    }
    done += 1;
    onProgress?.(done, imported.length);
    return { imported: item, candidates: candidates.slice(0, 8) };
  });
}
