/**
 * Сторонние каталоги по ключу пользователя: Spotify, Яндекс Музыка, VK.
 *
 * Ключи не покидают телефон: они лежат в нативном хранилище и уходят только
 * напрямую в API сервиса. Spotify подключается по Client ID + Secret
 * (client_credentials — токен на час), Яндекс и VK — по личному токену.
 */

import { httpPostJson, isNative, storageRead, storageWrite } from './platform';

export interface KeyedSource {
  id: 'spotify' | 'yandex' | 'vk';
  label: string;
  note: string;
  /** Что нужно от пользователя. */
  fields: Array<{ key: 'clientId' | 'clientSecret' | 'token'; label: string; hint: string; secret?: boolean }>;
  helpUrl: string;
  helpText: string;
  /** Сервис отвечает и без ключа — гостевым запросом. */
  guest?: boolean;
  /** Отключён: интеграция и ключи остаются, но в поиске сервис не участвует. */
  disabled?: boolean;
}

export const KEYED_SOURCES: KeyedSource[] = [
  {
    id: 'spotify',
    disabled: true,
    label: 'Spotify',
    note: 'только по ключу: без него Spotify поиск не отдаёт',
    fields: [
      { key: 'clientId', label: 'Client ID', hint: 'из панели разработчика Spotify' },
      { key: 'clientSecret', label: 'Client Secret', hint: 'показывается один раз — храните на телефоне', secret: true },
    ],
    helpUrl: 'https://developer.spotify.com/dashboard',
    helpText: 'Создайте бесплатное приложение в Spotify Developer Dashboard и скопируйте два ключа. Приложению нужен только поиск.',
  },
  {
    id: 'yandex',
    disabled: true,
    label: 'Яндекс Музыка',
    note: 'ищет без ключа, играет 30 c; с токеном — целый трек',
    guest: true,
    fields: [{ key: 'token', label: 'OAuth-токен', hint: 'необязательно — каталог доступен и так', secret: true }],
    helpUrl: 'https://music.yandex.ru/',
    helpText: 'Гостевой поиск уже работает без ключа: XLMusic ходит в тот же публичный API, что и веб-плеер для неавторизованного слушателя. Токен не обязателен: без него трек играет внутри приложения 30 секунд (гостевой поток), с токеном — целиком. Кнопка «Открыть в сервисе» остаётся в меню трека, но тап по нему сразу включает музыку.',
  },
  {
    id: 'vk',
    disabled: true,
    label: 'VK',
    note: 'только по токену: без сессии VK отвечает ошибкой 28',
    fields: [{ key: 'token', label: 'Access token', hint: 'права audio, версия API 5.199', secret: true }],
    helpUrl: 'https://dev.vk.com/method/audio.search',
    helpText: 'Нужен токен с правом audio. VK отдаёт прямые ссылки на треки, поэтому они играют внутри XLMusic.',
  },
];

const STORE_KEY = 'xlmusic.keyed.v1';

export type KeyedConfig = {
  spotify?: { clientId: string; clientSecret: string };
  yandex?: { token: string };
  vk?: { token: string };
};

type SpotifyToken = { token: string; expiresAt: number };
let spotifyToken: SpotifyToken | null = null;

function readAll(): KeyedConfig {
  try {
    const raw = storageRead(STORE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as KeyedConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(config: KeyedConfig): void {
  try {
    storageWrite(STORE_KEY, JSON.stringify(config));
  } catch {
    /* хранилище недоступно — ключи просто не сохранятся */
  }
}

export function keyedConfig(): KeyedConfig {
  return readAll();
}

export function isKeyedConnected(id: KeyedSource['id']): boolean {
  const config = readAll();
  if (id === 'spotify') return !!(config.spotify?.clientId && config.spotify?.clientSecret);
  if (id === 'yandex') return !!config.yandex?.token;
  return !!config.vk?.token;
}

export function saveKeyedConfig(id: KeyedSource['id'], values: Record<string, string>): void {
  const config = readAll();
  if (id === 'spotify') {
    config.spotify = { clientId: values.clientId?.trim() ?? '', clientSecret: values.clientSecret?.trim() ?? '' };
    spotifyToken = null;
  } else if (id === 'yandex') {
    config.yandex = { token: values.token?.trim() ?? '' };
  } else {
    config.vk = { token: values.token?.trim() ?? '' };
  }
  writeAll(config);
}

export function disconnectKeyed(id: KeyedSource['id']): void {
  const config = readAll();
  if (id === 'spotify') {
    delete config.spotify;
    spotifyToken = null;
  } else if (id === 'yandex') {
    delete config.yandex;
  } else {
    delete config.vk;
  }
  writeAll(config);
}

function basicAuth(clientId: string, clientSecret: string): string {
  const raw = `${clientId}:${clientSecret}`;
  if (typeof btoa === 'function') return btoa(raw);
  return '';
}

/** Токен Spotify на час: получаем client_credentials и кэшируем до истечения. */
export async function spotifyAccessToken(force = false): Promise<string> {
  const config = readAll().spotify;
  if (!config?.clientId || !config?.clientSecret) throw new Error('Spotify не подключён');
  if (!force && spotifyToken && spotifyToken.expiresAt - 60_000 > Date.now()) return spotifyToken.token;
  const response = await httpPostJson(
    'https://accounts.spotify.com/api/token',
    'grant_type=client_credentials',
    {
      Authorization: `Basic ${basicAuth(config.clientId, config.clientSecret)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  );
  const payload = JSON.parse(response) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!payload?.access_token) {
    throw new Error(payload?.error_description ?? 'Spotify не выдал токен — проверьте ключи');
  }
  spotifyToken = { token: payload.access_token, expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000 };
  return spotifyToken.token;
}

/** Токены, которые уходят в нативный поиск. */
export async function keyedSecrets(sources: string[]): Promise<Record<string, string>> {
  const secrets: Record<string, string> = {};
  const config = readAll();
  if (sources.includes('yandex') && config.yandex?.token) secrets.yandex = config.yandex.token;
  if (sources.includes('vk') && config.vk?.token) secrets.vk = config.vk.token;
  if (sources.includes('spotify') && config.spotify?.clientId) {
    try {
      secrets.spotify = await spotifyAccessToken();
    } catch {
      /* токен не получен — источник честно упадёт в статусах */
    }
  }
  return secrets;
}

/** Ключевые каталоги работают только в приложении: в браузере мешает CORS. */
export function keyedAvailableHere(): boolean {
  return isNative;
}

export function keyedHint(): string {
  return keyedAvailableHere()
    ? 'Основной поиск идёт через сервисы. Яндекс Музыка уже ищет без ключа — гостевым запросом. VK и Spotify без ключа поиск не отдают: VK требует сессию (ошибка 28), Spotify закрыл анонимные токены (403/429), поэтому им нужен свой ключ. Ключи хранятся только на телефоне и уходят напрямую в сервис.'
    : 'Сервисы работают в приложении на телефоне: в браузере они блокируют запросы (CORS). В APK Яндекс Музыка ищет без ключа, открытые каталоги включаются только если сервисы не ответили.';
}
