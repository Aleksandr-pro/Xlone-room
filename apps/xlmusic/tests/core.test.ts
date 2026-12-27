import { describe, expect, it } from 'vitest';
import {
  dedupeTracks,
  exportPlaylist,
  matchImported,
  normalize,
  parseImport,
  queueStep,
  rankSearch,
  similarity,
  smartMix,
  sortTracks,
  transliterate,
} from '../src/lib/web-core';
import type { Track } from '../src/lib/types';

function track(partial: Partial<Track>): Track {
  return {
    id: 't1',
    source: 'audius',
    sourceId: 't1',
    title: '',
    artist: '',
    album: '',
    durationMs: 0,
    artworkUrl: '',
    streamUrl: '',
    preview: false,
    year: 0,
    genre: '',
    addedAt: 0,
    playCount: 0,
    ...partial,
  };
}

describe('нормализация и транслитерация', () => {
  it('убирает шумовые пометки', () => {
    expect(normalize('Enya - Only Time (Remastered 2001)')).toBe('enya only time');
    expect(normalize('Кино — Группа крови [Official Video]')).toBe('кино группа крови');
  });

  it('транслитерирует кириллицу', () => {
    expect(transliterate('Кино')).toBe('Kino');
    expect(similarity('Кино - Группа крови', 'Kino - Gruppa Krovi')).toBeGreaterThan(0.7);
  });
});

describe('разбор импорта', () => {
  it('понимает текстовый треклист', () => {
    const parsed = parseImport('1. Кино - Группа крови (4:45)\n2. Nirvana – Smells Like Teen Spirit');
    expect(parsed.mode).toBe('text');
    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[0].artist).toBe('Кино');
    expect(parsed.tracks[0].title).toBe('Группа крови');
    expect(parsed.tracks[0].durationMs).toBe(285000);
  });

  it('понимает CSV из Exportify', () => {
    const csv = 'Track URI,Track Name,Artist Name(s),Album Name,Duration (ms)\nspotify:track:1,Blinding Lights,The Weeknd,After Hours,200040';
    const parsed = parseImport(csv, 'Exportify.csv');
    expect(parsed.mode).toBe('csv');
    expect(parsed.tracks[0]).toMatchObject({ title: 'Blinding Lights', artist: 'The Weeknd', durationMs: 200040 });
  });

  it('понимает JSON-выгрузку', () => {
    const json = '{"name":"Мой","tracks":[{"title":"Only Time","artist":"Enya"},{"Title":"Ночь","Artists":[{"name":"Мельница"}]}]}';
    const parsed = parseImport(json);
    expect(parsed.mode).toBe('json');
    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[1].artist).toBe('Мельница');
  });

  it('понимает M3U', () => {
    const parsed = parseImport('#EXTM3U\n#EXTINF:225,Кино - Группа крови\n/music/kino.mp3');
    expect(parsed.mode).toBe('m3u');
    expect(parsed.tracks[0].title).toBe('Группа крови');
  });

  it('распознаёт ссылку Spotify и объясняет ограничение', () => {
    const parsed = parseImport('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
    expect(parsed.mode).toBe('link');
    expect(parsed.source).toBe('spotify');
    expect(parsed.notes[0]).toContain('Exportify');
  });

  it('дедуплицирует повторяющиеся строки', () => {
    const parsed = parseImport('A - B\nA - B\nC - D');
    expect(parsed.tracks).toHaveLength(2);
  });
});

describe('сопоставление треков', () => {
  const candidates = [
    track({ id: 'a1', title: 'Only Time', artist: 'Enya', durationMs: 211000 }),
    track({ id: 'a2', title: 'Orinoco Flow', artist: 'Enya', durationMs: 250000 }),
  ];

  it('находит точное совпадение', () => {
    const [result] = matchImported([{ imported: { artist: 'Enya', title: 'Only Time', album: '', durationMs: 0 }, candidates }]);
    expect(result.status).toBe('exact');
    expect(result.candidateId).toBe('a1');
  });

  it('не подставляет мусор', () => {
    const [result] = matchImported([
      { imported: { artist: 'Nirvana', title: 'Smells Like Teen Spirit', album: '', durationMs: 301000 }, candidates },
    ]);
    expect(result.status).toBe('none');
    expect(result.best).toBe(-1);
  });
});

describe('плейлисты', () => {
  const items = [
    track({ id: '1', title: 'b', artist: 'x', durationMs: 300, addedAt: 1 }),
    track({ id: '2', title: 'a', artist: 'y', durationMs: 100, addedAt: 2 }),
    track({ id: '3', title: 'a (Remaster)', artist: 'Y', durationMs: 100, addedAt: 3 }),
  ];

  it('сортирует', () => {
    expect(sortTracks(items, 'title')[0].id).toBe('2');
    expect(sortTracks(items, 'duration', true)[0].id).toBe('1');
  });

  it('удаляет дубликаты', () => {
    const result = dedupeTracks(items);
    expect(result.removed).toBe(1);
    expect(result.items).toHaveLength(2);
  });

  it('экспортирует в m3u и csv', () => {
    const m3u = exportPlaylist('Тест', items, 'm3u');
    expect(m3u.text).toContain('#EXTM3U');
    expect(m3u.filename.endsWith('.m3u8')).toBe(true);
    const csv = exportPlaylist('Тест', items, 'csv');
    expect(csv.text.split('\n')[0]).toContain('Artist,Title');
  });
});

describe('микс и очередь', () => {
  const items = Array.from({ length: 8 }, (_, index) =>
    track({ id: `t${index}`, artist: `A${index % 3}`, title: `song ${index}`, durationMs: 200000 }),
  );

  it('собирает микс нужного размера без повторов', () => {
    const ids = smartMix(items, { count: 5 });
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });

  it('не включает недавние треки', () => {
    const ids = smartMix(items, { count: 6, recent: ['t0', 't1'] });
    expect(ids.includes('t0')).toBe(false);
    expect(ids.includes('t1')).toBe(false);
  });

  it('идёт по очереди и зацикливается', () => {
    expect(queueStep({ length: 3, index: 0, forward: true, repeat: 'off', shuffle: false, order: [] }).index).toBe(1);
    expect(queueStep({ length: 3, index: 2, forward: true, repeat: 'all', shuffle: false, order: [] }).index).toBe(0);
    expect(queueStep({ length: 3, index: 2, forward: true, repeat: 'off', shuffle: false, order: [] }).index).toBe(-1);
  });
});

describe('поиск', () => {
  it('ранжирует и склеивает дубликаты', () => {
    const items = [
      track({ id: '1', source: 'itunes', title: 'Blinding Lights', artist: 'The Weeknd', preview: true }),
      track({ id: '2', source: 'audius', title: 'Blinding Lights', artist: 'The Weeknd' }),
      track({ id: '3', source: 'archive', title: 'Something Else', artist: 'Nobody' }),
    ];
    const ranked = rankSearch('blinding lights', items);
    expect(ranked[0].id).toBe('2');
    expect(ranked).toHaveLength(1);
  });
});
