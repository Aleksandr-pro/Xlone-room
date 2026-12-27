/**
 * Браузерное/резервное зеркало Rust-ядра.
 *
 * На устройстве эти команды выполняет Rust (`libxlmusic_core.so` через JNI).
 * Здесь — та же логика на TypeScript: она нужна для dev-превью в браузере и
 * как «страховка», если нативная библиотека недоступна.
 */

import type { ImportedTrack, ParsedImport, Playlist, SearchVariant, Track } from './types';

const NOISE = new Set([
  'remaster', 'remastered', 'remix', 'version', 'edit', 'radio', 'extended', 'live', 'official',
  'video', 'audio', 'lyrics', 'lyric', 'hd', 'hq', 'mv', 'clip', 'feat', 'ft', 'prod',
  'instrumental', 'cover', 'slowed', 'reverb', 'speed', 'up', 'sped', 'nightcore', 'bonus',
  'deluxe', 'mono', 'stereo', 'explicit', 'clean', 'original', 'mix', 'demo', 'acoustic',
  'album', 'single',
]);

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function transliterate(input: string): string {
  let out = '';
  for (const ch of input) {
    const lowered = ch.toLowerCase();
    const mapped = TRANSLIT[lowered];
    if (mapped === undefined) {
      out += ch;
    } else if (ch === lowered) {
      out += mapped;
    } else {
      out += mapped.charAt(0).toUpperCase() + mapped.slice(1);
    }
  }
  return out;
}

export function normalize(input: string): string {
  const withoutBrackets = input
    .replace(/[([{].*?[)\]}]/g, ' ')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return withoutBrackets
    .split(/\s+/)
    .filter((word) => word && !NOISE.has(word) && !/^\d{4}$/.test(word))
    .join(' ');
}

export function dice(a: string, b: string): number {
  const x = a.replace(/\s+/g, '');
  const y = b.replace(/\s+/g, '');
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const grams = (text: string) => Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2));
  const ax = grams(x);
  const by = grams(y);
  const used = new Array(by.length).fill(false);
  let hits = 0;
  for (const gram of ax) {
    for (let i = 0; i < by.length; i += 1) {
      if (!used[i] && by[i] === gram) {
        used[i] = true;
        hits += 1;
        break;
      }
    }
  }
  return (2 * hits) / (ax.length + by.length);
}

export function similarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const direct = dice(na, nb);
  const latin = dice(normalize(transliterate(na)), normalize(transliterate(nb)));
  const ta = na.split(' ');
  const tb = nb.split(' ');
  let hits = 0;
  for (const token of ta) if (tb.some((other) => other === token || dice(token, other) > 0.82)) hits += 1;
  const containment = hits / Math.max(ta.length, tb.length);
  const best = Math.max(direct, latin, containment * 0.94);
  const prefix =
    normalize(transliterate(na)).startsWith(normalize(transliterate(nb))) ||
    normalize(transliterate(nb)).startsWith(normalize(transliterate(na)))
      ? 0.06
      : 0;
  return Math.min(1, best + prefix);
}

export function parseDurationMs(raw: string): number {
  const text = raw.trim();
  if (!text) return 0;
  if (text.includes(':')) {
    const parts = text.split(':').map((part) => parseFloat(part) || 0);
    return Math.round(parts.reduce((acc, value) => acc * 60 + value, 0) * 1000);
  }
  const seconds = parseFloat(text);
  if (!Number.isFinite(seconds)) return 0;
  return seconds < 10000 ? Math.round(seconds * 1000) : Math.round(seconds);
}

const LINK_SOURCES: Array<[string, string]> = [
  ['open.spotify.com', 'spotify'],
  ['spotify.link', 'spotify'],
  ['music.apple.com', 'apple'],
  ['itunes.apple.com', 'apple'],
  ['music.yandex', 'yandex'],
  ['yandex.ru/music', 'yandex'],
  ['zvuk.com', 'zvuk'],
  ['deezer.com', 'deezer'],
  ['soundcloud.com', 'soundcloud'],
  ['music.youtube.com', 'youtube'],
  ['youtube.com/playlist', 'youtube'],
  ['vk.com', 'vk'],
  ['tidal.com', 'tidal'],
];

function linkInfo(input: string): { source: string; id: string } | null {
  const lowered = input.toLowerCase();
  if (!lowered.startsWith('http')) return null;
  const found = LINK_SOURCES.find(([host]) => lowered.includes(host));
  if (!found) return null;
  const match = lowered.match(/\/(?:playlist|album|track|sets)\/([\w-]+)/) ?? lowered.match(/[?&](?:list|playlist_id)=([\w-]+)/);
  return { source: found[1], id: match ? match[1] : '' };
}

const HINTS: Record<string, string> = {
  deezer: 'Ссылка Deezer читается напрямую — загружаем треки.',
  spotify:
    'Spotify не отдаёт содержимое плейлиста без входа в аккаунт. Выгрузите CSV через Exportify (exportify.net) или скопируйте треклист текстом — XLMusic сопоставит треки сам.',
  apple: 'Apple Music закрыт для чтения: выгрузите плейлист в текст или CSV и вставьте сюда.',
  yandex: 'У Яндекс Музыки нет открытого доступа к плейлистам — вставьте треклист текстом или JSON-выгрузку.',
  vk: 'VK Музыка не даёт читать плейлисты — вставьте список «Исполнитель — Название».',
  youtube: 'Для YouTube Music скопируйте список треков — сопоставим автоматически.',
};

function cleanTrack(artist: string, title: string, album = '', durationMs = 0): ImportedTrack {
  return {
    artist: artist.trim(),
    title: title.trim(),
    album: album.trim(),
    durationMs,
  };
}

function splitArtistTitle(line: string): [string, string] {
  for (const separator of [' — ', ' – ', ' - ', ' | ', '\t']) {
    const index = line.indexOf(separator);
    if (index > 0) {
      const left = line.slice(0, index).trim();
      const right = line.slice(index + separator.length).trim();
      if (left && right) return [left, right];
    }
  }
  return ['', line.trim()];
}

function parseText(input: string): ImportedTrack[] {
  const out: ImportedTrack[] = [];
  for (const raw of input.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (/^(плейлист|playlist|треки|tracks|#)/i.test(line)) continue;
    line = line.replace(/^\d{1,3}[.)-]?\s+/, '').replace(/^[•\-*]\s*/, '');
    let duration = 0;
    const tail = line.match(/[([](\d{1,2}:\d{2}(?::\d{2})?)[)\]]\s*$/);
    if (tail) {
      duration = parseDurationMs(tail[1]);
      line = line.slice(0, tail.index).trim();
    }
    const [artist, title] = splitArtistTitle(line);
    if (title) out.push(cleanTrack(artist, title, '', duration));
  }
  return out;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else quoted = false;
      } else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      cells.push(current);
      current = '';
    } else current += ch;
  }
  cells.push(current);
  return cells;
}

function parseCsv(input: string): ImportedTrack[] {
  const lines = input.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const delimiter = lines[0].includes('\t') ? '\t' : lines[0].split(';').length > lines[0].split(',').length ? ';' : ',';
  const header = splitCsvLine(lines[0], delimiter).map((cell) => cell.trim().replace(/^"|"$/g, '').toLowerCase());
  const find = (test: (cell: string) => boolean) => header.findIndex(test);
  const titleIndex = find((cell) => ['track name', 'title', 'name', 'track', 'song', 'название'].includes(cell) || (cell.includes('title') && !cell.includes('album')));
  const artistIndex = find((cell) => cell.includes('artist') || cell.includes('исполн') || cell === 'performer');
  const albumIndex = find((cell) => cell.includes('album') || cell.includes('альбом'));
  const durationIndex = find((cell) => cell.includes('duration') || cell.includes('длительн'));

  const out: ImportedTrack[] = [];
  const start = titleIndex >= 0 || artistIndex >= 0 ? 1 : 0;
  for (const line of lines.slice(start)) {
    const cells = splitCsvLine(line, delimiter).map((cell) => cell.trim().replace(/^"|"$/g, ''));
    const get = (index: number) => (index >= 0 ? cells[index] ?? '' : '');
    const title = titleIndex >= 0 ? get(titleIndex) : cells[1] ?? '';
    if (!title) continue;
    out.push(cleanTrack(artistIndex >= 0 ? get(artistIndex) : cells[0] ?? '', title, get(albumIndex), parseDurationMs(get(durationIndex))));
  }
  return out;
}

function parseJsonTracks(value: unknown, out: ImportedTrack[], depth = 0): void {
  if (depth > 6 || value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item) => parseJsonTracks(item, out, depth + 1));
    return;
  }
  if (typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  // Сначала проверяем «контейнеры» — иначе объект плейлиста примем за трек.
  const containers = ['tracks', 'items', 'songs', 'list', 'entries', 'data'].filter((key) => key in record);
  if (containers.length) {
    containers.forEach((key) => parseJsonTracks(record[key], out, depth + 1));
    return;
  }
  const title = [record.title, record.track, record.name, record.song, record.trackName, record['Track Name'], record.Title, record['Название'], record['название']]
    .find((item) => typeof item === 'string' && item.trim()) as string | undefined;
  if (title) {
    const artists =
      record.artist ?? record.artists ?? record.artistName ?? record.performer ?? record['Artist Name(s)'] ?? record.Artist ?? record.Artists ?? record['Исполнитель'];
    let artist = '';
    if (typeof artists === 'string') artist = artists;
    else if (Array.isArray(artists)) {
      artist = artists
        .map((item) => (typeof item === 'string' ? item : (item as { name?: string })?.name ?? ''))
        .filter(Boolean)
        .join(', ');
    }
    const duration = Number(record.durationMs ?? record.duration_ms ?? record.duration ?? 0) || 0;
    out.push(cleanTrack(artist, title, String(record.album ?? record.albumName ?? ''), duration));
    return;
  }
  for (const key of ['tracks', 'items', 'songs', 'list', 'entries', 'data']) {
    if (key in record) parseJsonTracks(record[key], out, depth + 1);
  }
}

function parseM3u(input: string): ImportedTrack[] {
  const out: ImportedTrack[] = [];
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const rest = line.slice(8).split(',');
      const duration = parseDurationMs(rest[0] ?? '0');
      const [artist, title] = splitArtistTitle((rest[1] ?? '').trim());
      if (title) out.push(cleanTrack(artist, title, '', duration));
      continue;
    }
    if (line.startsWith('#')) continue;
    const name = (line.split('/').pop() ?? line).replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ');
    const [artist, title] = splitArtistTitle(name);
    if (title) out.push(cleanTrack(artist, title));
  }
  return out;
}

export function parseImport(input: string, filename = ''): ParsedImport {
  const trimmed = input.replace(/^\uFEFF/, '').trim();
  const base: ParsedImport = { mode: 'tracks', source: '', sourceId: '', name: '', tracks: [], notes: [] };
  if (!trimmed) return { ...base, notes: ['Пустой ввод'] };

  const link = linkInfo(trimmed);
  if (link) {
    return {
      ...base,
      mode: 'link',
      source: link.source,
      sourceId: link.id,
      name: `Импорт из ${link.source}`,
      notes: link.source === 'deezer' ? [HINTS.deezer] : [HINTS[link.source] ?? 'Скопируйте треклист текстом.'],
    };
  }

  const stem = filename ? filename.split('/').pop()!.replace(/\.[^.]+$/, '') : '';
  let tracks: ImportedTrack[] = [];
  let mode = 'text';

  if (/^[{\[]/.test(trimmed)) {
    try {
      parseJsonTracks(JSON.parse(trimmed), tracks);
      if (tracks.length) mode = 'json';
    } catch {
      /* не JSON — пробуем дальше */
    }
  }
  if (!tracks.length && (trimmed.toLowerCase().includes('#extm3u') || trimmed.toLowerCase().includes('#extinf'))) {
    tracks = parseM3u(trimmed);
    if (tracks.length) mode = 'm3u';
  }
  if (!tracks.length && /[\t,;]/.test(trimmed.split(/\r?\n/)[0] ?? '') && /(artist|title|track|название|исполн)/i.test(trimmed.split(/\r?\n/)[0] ?? '')) {
    tracks = parseCsv(trimmed);
    if (tracks.length) mode = 'csv';
  }
  if (!tracks.length) tracks = parseText(trimmed);

  const seen = new Set<string>();
  const deduped = tracks.filter((track) => {
    const key = `${normalize(track.artist)}|${normalize(track.title)}`;
    if (!track.title || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    ...base,
    mode,
    name: stem || (deduped[0] ? `Импорт: ${deduped[0].artist || deduped[0].title}` : 'Импортированный плейлист'),
    tracks: deduped,
    notes: tracks.length !== deduped.length ? [`Убрано дубликатов внутри файла: ${tracks.length - deduped.length}`] : [],
  };
}

export function trackScore(title: string, artist: string, durationMs: number, candidate: Track): number {
  const titleScore = similarity(title, candidate.title);
  const artistScore = !artist.trim()
    ? candidate.artist.trim()
      ? 0.72
      : 0.55
    : !candidate.artist.trim()
      ? 0.45
      : Math.max(similarity(artist, candidate.artist), similarity(`${artist} ${title}`, `${candidate.artist} ${candidate.title}`) * 0.9);
  const durationScore =
    durationMs > 0 && candidate.durationMs > 0 ? Math.min(1, Math.max(0, 1 - Math.abs(durationMs - candidate.durationMs) / 25000)) : 0.7;
  let total = 0.55 * titleScore + 0.3 * artistScore + 0.15 * durationScore;
  if (title && normalize(title) === normalize(candidate.title)) total += 0.08;
  // Штраф превью применяем после «насыщения» до 1.0, иначе оба кандидата
  // упираются в максимум и полный трек не выигрывает у 30-секундного.
  const saturated = Math.min(1, Math.max(0, total));
  const adjusted = candidate.preview ? saturated - 0.04 : saturated;
  return Math.min(1, Math.max(0, adjusted));
}

export function matchImported(
  rows: Array<{ imported: ImportedTrack; candidates: Track[] }>,
  threshold = 0.58,
): Array<{ best: number; score: number; status: 'exact' | 'likely' | 'none'; candidateId: string }> {
  return rows.map(({ imported, candidates }) => {
    let best = -1;
    let score = 0;
    candidates.forEach((candidate, index) => {
      const value = trackScore(imported.title, imported.artist, imported.durationMs, candidate);
      if (value > score) {
        score = value;
        best = index;
      }
    });
    let status: 'exact' | 'likely' | 'none' = score >= 0.82 ? 'exact' : score >= threshold ? 'likely' : 'none';
    if (score < threshold) {
      status = 'none';
      best = -1;
    }
    return { best, score, status, candidateId: best >= 0 ? candidates[best].id : '' };
  });
}

export function sortTracks(items: Track[], key: string, descending = false): Track[] {
  const sorted = [...items].sort((a, b) => {
    switch (key) {
      case 'artist':
        return a.artist.localeCompare(b.artist, 'ru');
      case 'album':
        return a.album.localeCompare(b.album, 'ru');
      case 'duration':
        return a.durationMs - b.durationMs;
      case 'added':
        return a.addedAt - b.addedAt;
      case 'plays':
        return a.playCount - b.playCount;
      default:
        return a.title.localeCompare(b.title, 'ru');
    }
  });
  return descending ? sorted.reverse() : sorted;
}

export function dedupeTracks(items: Track[]): { items: Track[]; removed: number } {
  const kept: Track[] = [];
  for (const track of items) {
    const duplicate = kept.some(
      (existing) =>
        similarity(track.title, existing.title) >= 0.8 &&
        (!track.artist.trim() || !existing.artist.trim() || similarity(track.artist, existing.artist) >= 0.72),
    );
    if (!duplicate) kept.push(track);
  }
  return { items: kept, removed: items.length - kept.length };
}

export function playlistStats(items: Track[]) {
  const totalMs = items.reduce((sum, track) => sum + track.durationMs, 0);
  const byArtist = new Map<string, number>();
  const bySource = new Map<string, number>();
  items.forEach((track) => {
    const artist = track.artist || 'Неизвестный';
    byArtist.set(artist, (byArtist.get(artist) ?? 0) + 1);
    bySource.set(track.source || 'unknown', (bySource.get(track.source || 'unknown') ?? 0) + 1);
  });
  return {
    count: items.length,
    totalMs,
    avgMs: items.length ? totalMs / items.length : 0,
    previews: items.filter((track) => track.preview).length,
    topArtists: [...byArtist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
    bySource: [...bySource.entries()].map(([source, count]) => ({ source, count })),
  };
}

export function exportPlaylist(name: string, items: Track[], format: 'm3u' | 'csv' | 'txt'): { text: string; filename: string; mime: string } {
  if (format === 'csv') {
    const escape = (value: string) => (/[,"\n]/.test(value) ? `"${value.replace(/"/g, "'")}"` : value);
    const text = ['Artist,Title,Album,Duration,Source,Stream']
      .concat(
        items.map((track) =>
          [track.artist, track.title, track.album, Math.round(track.durationMs / 1000), track.source, track.streamUrl]
            .map((value) => escape(String(value ?? '')))
            .join(','),
        ),
      )
      .join('\n');
    return { text, filename: `${name}.csv`, mime: 'text/csv' };
  }
  if (format === 'txt') {
    const text = items.map((track) => (track.artist ? `${track.artist} - ${track.title}` : track.title)).join('\n');
    return { text, filename: `${name}.txt`, mime: 'text/plain' };
  }
  const text = ['#EXTM3U', `#PLAYLIST:${name}`]
    .concat(
      items.flatMap((track) => [
        `#EXTINF:${Math.round(track.durationMs / 1000)},${track.artist} - ${track.title}`,
        track.streamUrl || `xlmusic://${track.source}/${track.sourceId}`,
      ]),
    )
    .join('\n');
  return { text, filename: `${name}.m3u8`, mime: 'audio/x-mpegurl' };
}

function hashId(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function shuffleOrder(length: number, seed = 1): number[] {
  const order = Array.from({ length }, (_, index) => index);
  let state = (seed ^ 0x9e3779b9) >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let i = length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function smartMix(
  items: Track[],
  options: { seedId?: string; count?: number; recent?: string[]; liked?: string[]; seed?: number } = {},
): string[] {
  const { seedId, count = 30, recent = [], liked = [], seed = 1 } = options;
  if (!items.length) return [];
  const seedTrack = seedId ? items.find((track) => track.id === seedId) : undefined;
  const scored = items
    .filter((track) => track.id !== seedId)
    .map((track) => {
      let score = 0;
      if (seedTrack) {
        if (track.artist && normalize(track.artist) === normalize(seedTrack.artist)) score += 0.62;
        else score += 0.18 * similarity(track.artist, seedTrack.artist);
        if (track.genre && seedTrack.genre && normalize(track.genre) === normalize(seedTrack.genre)) score += 0.2;
        score += 0.12 * similarity(track.title, seedTrack.title);
      } else {
        if (liked.includes(track.id)) score += 0.4;
        score += Math.min(track.playCount, 20) / 40;
      }
      if (liked.includes(track.id)) score += 0.12;
      if (recent.includes(track.id)) score -= 0.3;
      if (track.preview) score -= 0.15;
      score += ((hashId(`${track.id}:${seed}`) % 1000) / 1000) * 0.22;
      return { track, score };
    })
    .sort((a, b) => b.score - a.score);

  const picked: string[] = [];
  const artistCounts = new Map<string, number>();
  let lastArtist = '';
  for (const { track } of scored) {
    if (picked.length >= count) break;
    const key = normalize(track.artist);
    if ((artistCounts.get(key) ?? 0) >= 2) continue;
    if (key && key === lastArtist) continue;
    picked.push(track.id);
    lastArtist = key;
    artistCounts.set(key, (artistCounts.get(key) ?? 0) + 1);
  }
  for (const { track } of scored) {
    if (picked.length >= count) break;
    if (!picked.includes(track.id)) picked.push(track.id);
  }
  return picked;
}

export function queueStep(params: {
  length: number;
  index: number;
  forward: boolean;
  repeat: 'off' | 'one' | 'all' | string;
  shuffle: boolean;
  order: number[];
  seed?: number;
}): { index: number; order: number[] } {
  const { length, index, forward, repeat, shuffle, order, seed = 1 } = params;
  if (!length) return { index: -1, order: [] };
  if (repeat === 'one') return { index: index < 0 ? 0 : index, order };
  let working = shuffle ? (order.length === length ? order : shuffleOrder(length, seed)) : Array.from({ length }, (_, i) => i);
  if (working.length !== length) working = Array.from({ length }, (_, i) => i);
  const position = working.indexOf(index);
  let next: number | null = null;
  if (position >= 0) {
    if (forward) next = position + 1 < working.length ? position + 1 : repeat === 'all' ? 0 : null;
    else next = position > 0 ? position - 1 : repeat === 'all' ? working.length - 1 : null;
  } else {
    next = index < 0 ? 0 : forward ? Math.min(index + 1, working.length - 1) : 0;
  }
  return { index: next === null ? -1 : working[next], order: working };
}

/** Причины, по которым трек попал в выдачу — те же коды, что и в Rust-ядре. */
export function explainMatch(query: string, track: Track): string[] {
  const reasons: string[] = [];
  const queryNorm = normalize(query);
  if (!queryNorm) return reasons;
  const titleNorm = normalize(track.title);
  const artistNorm = normalize(track.artist);
  if (titleNorm && titleNorm === queryNorm) reasons.push('exact');

  const queryLatin = normalize(transliterate(queryNorm));
  const titleLatin = normalize(transliterate(titleNorm));
  const artistLatin = normalize(transliterate(artistNorm));
  const transliteratedMatch =
    (!!titleLatin && titleLatin.includes(queryLatin)) || (!!artistLatin && artistLatin.includes(queryLatin));
  if (queryLatin !== queryNorm && transliteratedMatch) reasons.push('translit');

  const tokens = queryNorm.split(' ');
  if (artistNorm && tokens.every((token) => artistNorm.includes(token)) && !reasons.includes('exact')) {
    reasons.push('artist');
  }
  if (track.preview) reasons.push('preview');
  else if (
    track.streamUrl ||
    track.source === 'audius' ||
    track.source === 'archive' ||
    track.source === 'soundcloud' ||
    track.source === 'sefon'
  )
    reasons.push('full');
  return reasons.slice(0, 3);
}

/**
 * Разворачивает запрос так же, как Rust-ядро: чистый вид, латиница, слова
 * местами. Открытый поиск пробует все варианты и склеивает результаты.
 */
export function expandQuery(query: string): SearchVariant[] {
  const out: SearchVariant[] = [];
  const push = (value: string, kind: SearchVariant['kind']) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const key = normalize(trimmed);
    if (!key) return;
    if (out.some((item) => normalize(item.query) === key)) return;
    out.push({ query: trimmed, kind });
  };
  const trimmed = query.trim();
  if (!trimmed) return out;
  push(trimmed, 'original');
  const normalized = normalize(trimmed);
  if (normalized) push(normalized, 'clean');
  const latin = transliterate(trimmed);
  if (latin !== trimmed) push(latin, 'translit');
  const latinClean = transliterate(normalized);
  if (latinClean !== latin) push(latinClean, 'translit');
  for (const separator of [' - ', ' — ', ' – ', ' | ']) {
    const position = trimmed.indexOf(separator);
    if (position > 0) {
      const left = trimmed.slice(0, position).trim();
      const right = trimmed.slice(position + separator.length).trim();
      if (left && right) {
        push(`${right} ${left}`, 'swap');
        push(`${transliterate(left)} ${transliterate(right)}`, 'translit');
      }
      break;
    }
  }
  return out.slice(0, 5);
}

/** Подсказки из своей библиотеки и из истории запросов. */
export function suggestLocal(
  query: string,
  library: Track[],
  recent: string[],
  limit = 5,
): { tracks: Track[]; queries: string[] } {
  const trimmed = query.trim();
  const queries: string[] = [];
  if (!trimmed) {
    for (const item of recent.slice(0, limit)) {
      if (!queries.some((existing) => existing.toLowerCase() === item.toLowerCase())) queries.push(item);
    }
    return { tracks: [], queries };
  }
  const scored = library
    .map((track) => {
      const titleScore = similarity(trimmed, track.title);
      const artistScore = similarity(trimmed, track.artist);
      const combined = similarity(trimmed, `${track.artist} ${track.title}`);
      const score = Math.max(titleScore, artistScore * 0.9, combined);
      return { track, score };
    })
    .filter((entry) => entry.score >= 0.45)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const lower = trimmed.toLowerCase();
  for (const item of recent) {
    if (queries.length >= limit) break;
    if (item.toLowerCase().includes(lower) && !queries.some((existing) => existing.toLowerCase() === item.toLowerCase())) {
      queries.push(item);
    }
  }
  for (const { track } of scored) {
    if (queries.length >= limit * 2) break;
    const completion = track.artist ? `${track.artist} — ${track.title}` : track.title;
    if (!queries.some((existing) => existing.toLowerCase() === completion.toLowerCase())) queries.push(completion);
  }
  return { tracks: scored.map((entry) => ({ ...entry.track, score: entry.score })), queries };
}

export function rankSearch(
  query: string,
  items: Track[],
  filters: { fullOnly?: boolean; minDurationMs?: number } = {},
  explain = true,
): Track[] {
  const weights: Record<string, number> = { audius: 1, archive: 0.96, itunes: 0.92, deezer: 0.9 };
  const filtered = items.filter((track) => {
    if (filters.fullOnly && track.preview) return false;
    if (filters.minDurationMs && track.durationMs > 0 && track.durationMs < filters.minDurationMs) return false;
    return true;
  });
  const scored = filtered
    .map((track) => {
      const normalizedQuery = normalize(query);
      if (!normalizedQuery) return { track, score: 0.5 };
      const tokens = normalizedQuery.split(' ');
      const haystack = normalize(`${track.title} ${track.artist} ${track.album}`);
      const matched = tokens.filter((token) => haystack.includes(token)).length / tokens.length;
      let score =
        0.34 * similarity(query, track.title) +
        0.22 * similarity(query, track.artist) +
        0.26 * similarity(query, `${track.artist} ${track.title}`) +
        0.12 * matched;
      score *= weights[track.source] ?? 0.85;
      if (track.preview) score *= 0.94;
      return { track, score };
    })
    .sort((a, b) => b.score - a.score)
    // Порог низкий намеренно: превью из Deezer/iTunes весит меньше, но это
    // всё ещё точное попадание — иначе поиск показывал «ничего не найдено».
    .filter((entry) => !normalize(query) || entry.score >= 0.12);

  const result: Track[] = [];
  const keys = new Map<string, number>();
  for (const entry of scored) {
    const key = `${normalize(transliterate(entry.track.artist))}|${normalize(transliterate(entry.track.title))}`;
    if (keys.has(key)) {
      const position = keys.get(key)!;
      if (entry.score > (result[position].score ?? 0)) {
        result[position] = { ...entry.track, score: entry.score, why: explain ? explainMatch(query, entry.track) : [] };
      }
      continue;
    }
    keys.set(key, result.length);
    result.push({ ...entry.track, score: entry.score, why: explain ? explainMatch(query, entry.track) : [] });
  }
  return result.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

export interface CoreRequest {
  cmd: string;
  payload?: Record<string, unknown>;
}

/** Локальный «диспетчер», повторяющий JSON-протокол Rust-ядра. */
export function webCore(cmd: string, payload: Record<string, any> = {}): any {
  switch (cmd) {
    case 'core.version':
      return { version: '1.0.0-web', engine: 'typescript-fallback' };
    case 'import.parse':
      return parseImport(String(payload.input ?? ''), String(payload.filename ?? ''));
    case 'import.match': {
      const rows = (payload.tracks ?? []) as Array<{ imported: ImportedTrack; candidates: Track[] }>;
      const results = matchImported(rows, payload.threshold ?? 0.58);
      return {
        results: results.map((row, index) => ({ index, best: row.best, score: row.score, status: row.status, candidateId: row.candidateId })),
        summary: {
          exact: results.filter((row) => row.status === 'exact').length,
          likely: results.filter((row) => row.status === 'likely').length,
          none: results.filter((row) => row.status === 'none').length,
          total: results.length,
        },
      };
    }
    case 'search.rank':
      return {
        items: rankSearch(
          String(payload.query ?? ''),
          payload.items ?? [],
          payload.filters ?? {},
          payload.explain ?? true,
        ),
        query: String(payload.query ?? ''),
      };
    case 'search.expand':
      return { variants: expandQuery(String(payload.query ?? '')) };
    case 'search.artist': {
      const result = filterArtist(String(payload.artist ?? ''), payload.items ?? [], payload.limit ?? 40);
      return { ...result, artist: String(payload.artist ?? ''), total: result.items.length };
    }
    case 'trends.list': {
      const tag = String(payload.tag ?? '');
      const offset =
        payload.offset !== undefined
          ? Math.max(0, Number(payload.offset))
          : payload.nowMs
            ? dailyTrendOffset(Number(payload.nowMs))
            : 0;
      return {
        items: trendsList(offset, Number(payload.count ?? 10), tag),
        total: CIS_TRENDS.length,
        offset,
        tags: TREND_TAGS,
      };
    }
    case 'search.suggest':
      return suggestLocal(
        String(payload.query ?? ''),
        payload.items ?? [],
        payload.recent ?? [],
        payload.limit ?? 5,
      );
    case 'playlist.sort':
      return { items: sortTracks(payload.items ?? [], payload.key ?? 'title', payload.descending ?? false) };
    case 'playlist.dedupe':
      return dedupeTracks(payload.items ?? []);
    case 'playlist.reorder': {
      const items: Track[] = [...(payload.items ?? [])];
      const from = Math.max(0, payload.from ?? 0);
      const to = Math.max(0, payload.to ?? 0);
      if (from < items.length && to < items.length && from !== to) {
        const [moved] = items.splice(from, 1);
        items.splice(to, 0, moved);
      }
      return { items };
    }
    case 'playlist.stats':
      return playlistStats(payload.items ?? []);
    case 'playlist.export': {
      const exported = exportPlaylist(payload.name ?? 'Плейлист', payload.items ?? [], payload.format ?? 'm3u');
      return { text: exported.text, filename: exported.filename, mime: exported.mime };
    }
    case 'mix.smart':
      return {
        ids: smartMix(payload.items ?? [], {
          seedId: payload.seedId,
          count: payload.count ?? 30,
          recent: payload.recent ?? [],
          liked: payload.liked ?? [],
          seed: payload.seed ?? 1,
        }),
      };
    case 'mix.radio':
      return { ids: smartMix(payload.items ?? [], { seedId: payload.seedTrack?.id, count: payload.count ?? 20, seed: payload.seed ?? 1 }) };
    case 'queue.step':
      return queueStep(payload as any);
    case 'library.overview': {
      const items: Track[] = payload.items ?? [];
      return {
        playlistCount: (payload.playlists ?? []).length,
        trackCount: items.length,
        likedCount: (payload.liked ?? []).length,
        stats: playlistStats(items),
      };
    }
    default:
      throw new Error(`Неизвестная команда: ${cmd}`);
  }
}

export function playlistDuration(playlist: Playlist, tracks: Record<string, Track>): number {
  return playlist.trackIds.reduce((sum, id) => sum + (tracks[id]?.durationMs ?? 0), 0);
}

// ------------------------------------------------------------------ тренды

export interface TrendSeed {
  query: string;
  label: string;
  kind: 'artist' | 'vibe';
  tag: string;
}

/**
 * Тренды СНГ — то же, что в Rust-ядре (`rust-core/src/trends.rs`).
 * Держим список в двух местах осознанно: нативный путь считает ядро,
 * браузерный и тесты — этот массив.
 */
export const CIS_TRENDS: TrendSeed[] = [
  { query: 'Мэддисон', label: 'Мэддисон', kind: 'artist', tag: 'tiktok' },
  { query: 'Инстасамка', label: 'Инстасамка', kind: 'artist', tag: 'tiktok' },
  { query: 'Xolidayboy', label: 'Xolidayboy', kind: 'artist', tag: 'tiktok' },
  { query: 'Ваня Дмитриенко', label: 'Ваня Дмитриенко', kind: 'artist', tag: 'tiktok' },
  { query: 'SQWOZ BAB', label: 'SQWOZ BAB', kind: 'artist', tag: 'tiktok' },
  { query: 'Джарахов', label: 'Джарахов', kind: 'artist', tag: 'tiktok' },
  { query: 'Три дня дождя', label: 'Три дня дождя', kind: 'artist', tag: 'tiktok' },
  { query: 'Anna Asti', label: 'Anna Asti', kind: 'artist', tag: 'hit' },
  { query: 'JONY', label: 'JONY', kind: 'artist', tag: 'hit' },
  { query: 'Zivert', label: 'Zivert', kind: 'artist', tag: 'hit' },
  { query: 'Niletto', label: 'Niletto', kind: 'artist', tag: 'hit' },
  { query: 'Rauf & Faik', label: 'Rauf & Faik', kind: 'artist', tag: 'hit' },
  { query: 'Мот', label: 'Мот', kind: 'artist', tag: 'hit' },
  { query: 'Звонкий', label: 'Звонкий', kind: 'artist', tag: 'hit' },
  { query: 'Скриптонит', label: 'Скриптонит', kind: 'artist', tag: 'rap' },
  { query: 'Big Baby Tape', label: 'Big Baby Tape', kind: 'artist', tag: 'rap' },
  { query: 'Aarne', label: 'Aarne', kind: 'artist', tag: 'rap' },
  { query: 'Miyagi & Andy Panda', label: 'Miyagi & Andy Panda', kind: 'artist', tag: 'rap' },
  { query: 'Пошлая Молли', label: 'Пошлая Молли', kind: 'artist', tag: 'rap' },
  { query: 'Ирина Кайратовна', label: 'Ирина Кайратовна', kind: 'artist', tag: 'kz' },
  { query: 'Димаш Кудайберген', label: 'Димаш', kind: 'artist', tag: 'kz' },
  { query: 'q-pop', label: 'q-pop · Казахстан', kind: 'vibe', tag: 'kz' },
  { query: 'кавказские хиты', label: 'Кавказские хиты', kind: 'vibe', tag: 'kz' },
  { query: 'Кино', label: 'Кино', kind: 'artist', tag: 'rock' },
  { query: 'Валентин Стрыкало', label: 'Валентин Стрыкало', kind: 'artist', tag: 'rock' },
  { query: 'Сплин', label: 'Сплин', kind: 'artist', tag: 'rock' },
  { query: 'phonk', label: 'Phonk', kind: 'vibe', tag: 'vibes' },
  { query: 'lofi', label: 'Lo-fi', kind: 'vibe', tag: 'vibes' },
  { query: 'deep house', label: 'Deep house', kind: 'vibe', tag: 'vibes' },
];

export const TREND_TAGS = ['tiktok', 'hit', 'rap', 'kz', 'rock', 'vibes'];

/** Смещение окна, стабильное в течение дня. */
export function dailyTrendOffset(nowMs: number): number {
  const total = CIS_TRENDS.length;
  if (!total) return 0;
  const day = Math.floor(nowMs / 86_400_000);
  return ((day % total) + total) % total;
}

export function trendsList(offset: number, count: number, tag = ''): TrendSeed[] {
  const pool = tag ? CIS_TRENDS.filter((trend) => trend.tag.toLowerCase() === tag.toLowerCase()) : CIS_TRENDS;
  if (!pool.length || count <= 0) return [];
  const start = ((offset % pool.length) + pool.length) % pool.length;
  return Array.from({ length: Math.min(count, pool.length) }, (_, index) => pool[(start + index) % pool.length]);
}

// ------------------------------------------------------------- исполнитель

export function artistMatches(name: string, artist: string): boolean {
  const wanted = normalize(name);
  const have = normalize(artist);
  if (!wanted || !have) return false;
  if (wanted === have) return true;
  const wantedLatin = normalize(transliterate(wanted));
  const haveLatin = normalize(transliterate(have));
  if (wantedLatin === haveLatin) return true;
  if (Math.min(wanted.length, have.length) >= 3 && (have.includes(wanted) || wanted.includes(have))) return true;
  if (Math.min(wantedLatin.length, haveLatin.length) >= 3 && (haveLatin.includes(wantedLatin) || wantedLatin.includes(haveLatin))) {
    return true;
  }
  const parts = have.split(' ');
  return wanted
    .split(' ')
    .filter(Boolean)
    .every((token) => token.length >= 3 && parts.some((part) => part.includes(token)));
}

/** Треки одного исполнителя из общего пула выдачи. */
export function filterArtist(name: string, items: Track[], limit = 40): { items: Track[]; aliases: string[] } {
  const trimmed = name.trim();
  const aliases: string[] = [];
  if (trimmed) aliases.push(trimmed);
  const latin = transliterate(trimmed);
  if (latin && normalize(latin) !== normalize(trimmed) && !aliases.includes(latin)) aliases.push(latin);

  const matched = items
    .filter((track) => artistMatches(trimmed, track.artist) || artistMatches(latin, track.artist))
    .map((track) => ({ track, score: rankSearch(trimmed, [track])[0]?.score ?? 0.5 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => ({ ...entry.track, score: entry.score }));
  return { items: matched, aliases };
}
