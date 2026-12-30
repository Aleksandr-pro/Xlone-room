export type SourceId = 'audius' | 'archive' | 'itunes' | 'deezer' | 'local';

export interface Track {
  id: string;
  source: SourceId | string;
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  artworkUrl: string;
  streamUrl: string;
  /** Ссылка на трек в каталоге (SeFon). */
  externalUrl?: string;
  /** id альбома каталога — запасной ключ для разрешения потока. */
  albumId?: string;
  preview: boolean;
  year: number;
  genre: string;
  addedAt: number;
  playCount: number;
  /** Релевантность из ядра (0..1) — только у выдачи поиска. */
  score?: number;
  /** Причины попадания в выдачу: exact | translit | artist | full | preview. */
  why?: string[];
}

/** Вариант запроса, который пробует открытый поиск. */
export interface SearchVariant {
  query: string;
  kind: 'original' | 'clean' | 'translit' | 'swap' | string;
}

/** Живой статус источника в выдаче. */
export interface SourceStatus {
  id: string;
  label: string;
  state: 'idle' | 'loading' | 'ok' | 'error' | 'off';
  count: number;
  ms?: number;
  error?: string;
}

export type PlaylistKind = 'manual' | 'favorites' | 'imported' | 'smart';

export interface Playlist {
  id: string;
  name: string;
  description: string;
  cover: string;
  kind: PlaylistKind | string;
  source: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface HistoryEntry {
  trackId: string;
  at: number;
}

export interface Settings {
  locale: 'ru' | 'en';
  accent: string;
  providers: string[];
  crossfade: boolean;
  dataSaver: boolean;
  showWidgetHint: boolean;
  socialVideoEnabled: boolean;
  socialVideoTheme: 'night'|'dream'|'vinyl'|'minimal'|'noir'|'aurora'|'dusk'|'blue';
  socialVideoQuality: 720|1080;
  socialVideoLength: 10|15|30|60|120|180|240;
}

export interface LibraryState {
  version: number;
  tracks: Record<string, Track>;
  playlists: Playlist[];
  liked: string[];
  history: HistoryEntry[];
  settings: Settings;
}

export interface PlayerState {
  playing: boolean;
  buffering: boolean;
  index: number;
  positionMs: number;
  durationMs: number;
  queueLength: number;
  /** Native queue identity, including after the app is relaunched. */
  queueIds?: string[];
  repeat: 'off' | 'one' | 'all';
  shuffle: boolean;
  track: Track | null;
  error?: string;
}

export interface ImportedTrack {
  artist: string;
  title: string;
  album: string;
  durationMs: number;
}

export interface ParsedImport {
  mode: string;
  source: string;
  sourceId: string;
  name: string;
  tracks: ImportedTrack[];
  notes: string[];
}

export interface MatchRow {
  imported: ImportedTrack;
  candidates: Track[];
  best: number;
  score: number;
  status: 'exact' | 'likely' | 'none';
}

export interface QueueEntry {
  ids: string[];
  index: number;
}

export const EMPTY_PLAYER: PlayerState = {
  playing: false,
  buffering: false,
  index: -1,
  positionMs: 0,
  durationMs: 0,
  queueLength: 0,
  repeat: 'off',
  shuffle: false,
  track: null,
};

export function defaultSettings(): Settings {
  return {
    locale: 'ru',
    accent: 'violet',
    providers: ['sefon'],
    crossfade: true,
    dataSaver: false,
    showWidgetHint: true,
    socialVideoEnabled: false,
    socialVideoTheme: 'night',
    socialVideoQuality: 1080,
    socialVideoLength: 15,
  };
}

export function emptyLibrary(): LibraryState {
  return {
    version: 1,
    tracks: {},
    playlists: [],
    liked: [],
    history: [],
    settings: defaultSettings(),
  };
}
