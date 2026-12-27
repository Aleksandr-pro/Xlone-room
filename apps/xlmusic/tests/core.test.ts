import { describe, expect, it } from 'vitest';
import {
  CIS_TRENDS,
  artistMatches,
  dailyTrendOffset,
  dedupeTracks,
  filterArtist,
  trendsList,
  expandQuery,
  explainMatch,
  exportPlaylist,
  matchImported,
  normalize,
  parseImport,
  queueStep,
  rankSearch,
  similarity,
  suggestLocal,
  smartMix,
  sortTracks,
  transliterate,
} from '../src/lib/web-core';
import type { Track } from '../src/lib/types';
import {
  availableSources,
  searchMode,
  searchSources,
  nativeAsync,
  healthyFirst,
  httpGet,
  probeCatalogues,
  recordSourceHealth,
  searchTracks,
  sourceHealth,
  trendCandidates,
  SEARCH_SOURCES,
  sourceMeta,
} from '../src/lib/platform';
import { sourceLabel } from '../src/lib/format';
import { playTracks, getState, restoreLibrary } from '../src/lib/store';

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

describe('открытый поиск', () => {
  it('разворачивает кириллический запрос в варианты', () => {
    const variants = expandQuery('Кино — Группа крови');
    expect(variants[0]).toMatchObject({ kind: 'original' });
    expect(variants.some((variant) => variant.kind === 'translit' && /kino/i.test(variant.query))).toBe(true);
    expect(variants.some((variant) => variant.kind === 'swap' && /Группа крови/i.test(variant.query))).toBe(true);
    // Один и тот же запрос не дублируется под разными видами.
    const unique = new Set(variants.map((variant) => normalize(variant.query)));
    expect(unique.size).toBe(variants.length);
  });

  it('объясняет транслитерированное совпадение', () => {
    const reasons = explainMatch('Группа крови', track({ title: 'Gruppa Krovi', artist: 'Kino' }));
    expect(reasons).toContain('translit');
  });

  it('скрывает превью по фильтру и помечает полные треки', () => {
    const items = [
      track({ id: 'audius:1', title: 'Only Time', artist: 'Enya', durationMs: 211000 }),
      track({ id: 'itunes:2', source: 'itunes', title: 'Only Time', artist: 'Enya', preview: true, durationMs: 30000 }),
    ];
    const full = rankSearch('only time', items, { fullOnly: true });
    expect(full).toHaveLength(1);
    expect(full[0].id).toBe('audius:1');
    expect(full[0].why).toContain('full');

    const all = rankSearch('only time', items);
    expect(all).toHaveLength(1);
    expect(all[0].preview).toBe(false);
  });

  it('подсказывает свои треки и прошлые запросы', () => {
    const library = [track({ id: 'local:1', title: 'Группа крови', artist: 'Кино' })];
    const suggestion = suggestLocal('kino', library, ['kino live', 'nirvana']);
    expect(suggestion.tracks.map((item) => item.id)).toContain('local:1');
    expect(suggestion.queries).toContain('kino live');
    expect(suggestion.queries.some((query) => query.includes('Кино'))).toBe(true);
  });
});

describe('асинхронный мост оболочки', () => {
  it('httpGet не блокирует поток: ответ приходит колбэком', async () => {
    const seen: string[] = [];
    (window as any).AndroidBridge = {
      callAsync: (method: string, _payload: string, id: string) => {
        seen.push(method);
        setTimeout(() => (window as any).__xlAsync?.(id, JSON.stringify({ ok: true, body: 'pong' })), 0);
      },
    };
    const body = await httpGet('https://example.com');
    expect(seen).toEqual(['httpGet']);
    expect(body).toBe('pong');
    delete (window as any).AndroidBridge;
  });

  it('searchTracks через callAsync возвращает треки и статусы', async () => {
    (window as any).AndroidBridge = {
      callAsync: (method: string, payload: string, id: string) => {
        setTimeout(() => {
          const answer = method === 'search'
            ? {
                ok: true,
                items: [{ id: 'a-1', title: 'Gruppa Krovi', artist: 'Kino', source: 'audius', durationMs: 300000 }],
                stats: [{ id: 'audius', ok: true, count: 1, ms: 120 }],
              }
            : { ok: false, error: 'unexpected' };
          (window as any).__xlAsync?.(id, JSON.stringify(answer));
        }, 0);
        expect(payload).toContain('chill');
      },
    };
    const run = await searchTracks('chill', ['audius']);
    expect(run.items).toHaveLength(1);
    expect(run.stats[0]).toMatchObject({ id: 'audius', state: 'ok', count: 1 });
    delete (window as any).AndroidBridge;
  });
});

describe('тренды СНГ и каталог исполнителя', () => {
  it('тренды отдают окно по дням и включают Мэддисона и q-pop', () => {
    const first = trendsList(dailyTrendOffset(1_766_000_000_000), 6);
    const later = trendsList(dailyTrendOffset(1_766_000_000_000 + 3_600_000), 6);
    expect(first).toHaveLength(6);
    expect(first.map((seed) => seed.query)).toEqual(later.map((seed) => seed.query));
    expect(CIS_TRENDS.some((seed) => seed.query === 'Мэддисон')).toBe(true);
    expect(CIS_TRENDS.some((seed) => seed.tag === 'kz')).toBe(true);
  });

  it('фильтр по тегу возвращает только тикток-тренды', () => {
    const tiktok = trendsList(0, 10, 'tiktok');
    expect(tiktok.length).toBeGreaterThan(2);
    expect(tiktok.every((seed) => seed.tag === 'tiktok')).toBe(true);
    expect(tiktok.map((seed) => seed.query)).toContain('Мэддисон');
  });

  it('исполнитель сопоставляется через транслит и частичное имя', () => {
    expect(artistMatches('Кино', 'Kino')).toBe(true);
    expect(artistMatches('Miyagi', 'Miyagi & Andy Panda')).toBe(true);
    expect(artistMatches('Кино', 'Сплин')).toBe(false);
  });

  it('filterArtist оставляет только треки этого исполнителя', () => {
    const items = [
      track({ id: 'a', artist: 'Кино', title: 'Группа крови' }),
      track({ id: 'b', artist: 'Kino', title: 'Zvezda po imeni Solntse' }),
      track({ id: 'c', artist: 'Сплин', title: 'Выхода нет' }),
    ];
    const result = filterArtist('Кино', items);
    expect(result.items.map((item) => item.id).sort()).toEqual(['a', 'b']);
    expect(result.aliases.some((alias) => alias.toLowerCase() === 'kino')).toBe(true);
  });
});

describe('каталоги по ключу и диагностика', () => {
  it('по умолчанию поиск идёт только по каталогам полных треков', () => {
    localStorage.clear();
    delete (window as any).AndroidBridge;
    expect([...searchSources()].sort()).toEqual(['sefon']);

    (window as any).AndroidBridge = { callAsync: () => undefined };
    expect(searchSources()).toEqual(['sefon']);
    // выбор пользователя уважается, если источник активен
    expect(searchSources(['sefon'])).toEqual(['sefon']);
    delete (window as any).AndroidBridge;
    localStorage.clear();
  });

  it('Яндекс, VK и Spotify удалены из приложения', () => {
    localStorage.clear();
    // даже если в старом хранилище остались ключи, сервисов в поиске нет
    localStorage.setItem(
      'xlmusic.keyed.v1',
      JSON.stringify({ yandex: { token: 'y' }, vk: { token: 'v' }, spotify: { clientId: 'i', clientSecret: 's' } }),
    );
    (window as any).AndroidBridge = { callAsync: () => undefined };
    expect(searchMode()).toBe('open');
    expect([...searchSources()].sort()).toEqual(['sefon']);
    for (const id of ['spotify', 'vk', 'yandex', 'deezer', 'itunes']) {
      expect(availableSources()).not.toContain(id);
      expect(SEARCH_SOURCES.find((source) => source.id === id)).toBeUndefined();
    }
    delete (window as any).AndroidBridge;
    localStorage.clear();
  });

  it('превью-источники не попадают в поиск ни при каком выборе', () => {
    localStorage.clear();
    (window as any).AndroidBridge = { callAsync: () => undefined };
    expect(searchSources(['vk', 'spotify', 'yandex', 'itunes', 'deezer'])).toEqual(['sefon']);
    delete (window as any).AndroidBridge;
    localStorage.clear();
  });

  it('в приложении ровно два источника и никаких «резервных»', () => {
    localStorage.clear();
    delete (window as any).AndroidBridge;
    // Audius и Archive убраны вместе с остальными: в поиске только эти два
    expect([...availableSources()].sort()).toEqual(['sefon']);
    for (const id of ['audius', 'archive', 'itunes', 'deezer']) {
      expect(availableSources()).not.toContain(id);
      expect(SEARCH_SOURCES.find((source) => source.id === id)).toBeUndefined();
    }
    localStorage.clear();
  });

  it('здоровье каталогов ставит живые источники первыми', () => {
    localStorage.clear();
    recordSourceHealth({ id: 'deezer', label: 'Deezer', state: 'error', count: 0, error: 'timeout' });
    recordSourceHealth({ id: 'itunes', label: 'iTunes', state: 'ok', count: 12 });
    expect(healthyFirst(['deezer', 'itunes', 'audius'])[0]).not.toBe('deezer');
    const health = sourceHealth();
    expect(health.deezer.ok).toBe(false);
    expect(health.deezer.error).toBe('timeout');
    localStorage.clear();
  });

  it('диагностика через мост показывает, кто ответил', async () => {
    (window as any).AndroidBridge = {
      callAsync: (method: string, payload: string, id: string) => {
        expect(method).toBe('probe');
        expect(payload).toContain('audius');
        setTimeout(
          () =>
            (window as any).__xlAsync?.(
              id,
              JSON.stringify({
                ok: true,
                results: [
                  { id: 'audius', ok: true, count: 7, ms: 120 },
                  { id: 'deezer', ok: false, count: 0, ms: 8000, error: 'HTTP 503' },
                ],
              }),
            ),
          0,
        );
      },
    };
    const rows = await probeCatalogues(['audius', 'deezer']);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: 'audius', ok: true, count: 7 });
    expect(rows[1].error).toBe('HTTP 503');
    delete (window as any).AndroidBridge;
    localStorage.clear();
  });
});

describe('подборки главной', () => {
  const seeds = [
    { query: 'q-pop', label: 'q-pop', kind: 'vibe' as const, tag: 'kz' },
    { query: 'Кино', label: 'Кино', kind: 'artist' as const, tag: 'rock' },
    { query: 'Скриптонит', label: 'Скриптонит', kind: 'artist' as const, tag: 'rap' },
  ];

  it('если подборка пустая, пробуем следующие подборки', () => {
    const list = trendCandidates('q-pop', seeds);
    expect(list[0]).toBe('q-pop');
    expect(list).toContain('Кино');
    expect(list.length).toBe(3);
  });

  it('без подборок остаются проверенные фон-запросы', () => {
    expect(trendCandidates('q-pop', [])).toEqual(['q-pop', 'lofi', 'phonk']);
  });

  it('кандидаты не дублируются', () => {
    const list = trendCandidates('lofi', seeds, ['lofi', 'phonk']);
    expect(new Set(list.map((item) => item.toLowerCase())).size).toBe(list.length);
  });
});

describe('мост оболочки', () => {
  it('приводит ответ-объект к строке, чтобы JSON.parse не падал', async () => {
    (window as any).AndroidBridge = {
      callAsync: (_method: string, _payload: string, requestId: string) => {
        window.__xlAsync!(requestId, { ok: true, items: [], stats: [] });
      },
    };
    const asObject = await nativeAsync('search', '{}');
    expect(typeof asObject).toBe('string');
    expect(JSON.parse(asObject).ok).toBe(true);

    (window as any).AndroidBridge = {
      callAsync: (_method: string, _payload: string, requestId: string) => {
        window.__xlAsync!(requestId, '{"ok":false,"error":"boom"}');
      },
    };
    const asString = await nativeAsync('search', '{}');
    expect(JSON.parse(asString).error).toBe('boom');

    delete (window as any).AndroidBridge;
  });
});

describe('воспроизведение треков сервисов', () => {
  it('тап по треку без прямого потока ставит его в очередь, а не открывает сайт', () => {
    const opened: string[] = [];
    (window as any).open = (url: string) => {
      opened.push(String(url));
      return null;
    };
    const track = {
      id: 'yandex:123',
      source: 'yandex',
      sourceId: '123',
      albumId: '456',
      title: 'Madkid',
      artist: 'Test',
      album: 'X',
      durationMs: 180000,
      artworkUrl: '',
      streamUrl: '',
      externalUrl: 'https://music.yandex.ru/album/456/track/123',
      preview: false,
      year: 0,
      genre: '',
      addedAt: 0,
      playCount: 0,
    };
    playTracks([track as any], 0);
    const state = getState();
    expect(state.queue).toContain('yandex:123');
    expect(state.library.tracks['yandex:123']).toBeTruthy();
    // ни один браузер/сервис не открывался: трек играет внутри приложения
    expect(opened).toEqual([]);
  });
});

describe('резервная копия библиотеки', () => {
  it('восстанавливает треки и отвергает посторонний файл', () => {
    const backup = JSON.stringify({
      tracks: { 'backup:1': { id: 'backup:1', source: 'local', sourceId: '1', title: 'Из бэкапа', artist: 'X', album: '', durationMs: 1000, artworkUrl: '', streamUrl: '', preview: false, year: 0, genre: '', addedAt: 0, playCount: 0 } },
      playlists: [],
      liked: [],
    });
    expect(restoreLibrary(backup)).toBe(1);
    expect(getState().library.tracks['backup:1']?.title).toBe('Из бэкапа');
    expect(restoreLibrary('{"hello":1}')).toBe(0);
    expect(restoreLibrary('не json')).toBe(0);
  });
});

describe('источники полных треков', () => {
  it('SeFon подключён как полный и без ключей', () => {
    for (const id of ['sefon']) {
      const meta = SEARCH_SOURCES.find((item) => item.id === id);
      expect(meta, `источник ${id}`).toBeTruthy();
      expect(meta?.full).toBe(true);
    }
    expect(sourceLabel('sefon')).toBe('SeFon');
    expect(sourceLabel('sefon')).toBe('SeFon');
    expect(sourceMeta('sefon').label).toBe('SeFon');
  });
});

describe('самопроверка воспроизведения', () => {
  it('отчёт показывает каждый трек и причину отказа', async () => {
    const { auditReport } = await import('../src/lib/platform');
    const text = auditReport({
      query: 'миша марвин',
      found: 12,
      checked: 3,
      playable: 2,
      sources: [{ id: 'sefon', error: 'HTTP 403' }],
      rows: [
        { id: 'a', source: 'sefon', title: 'Пятница', artist: 'Миша Марвин', ok: true, ms: 420, alts: 2, url: '', error: '' },
        { id: 'b', source: 'sefon', title: 'Нравится', artist: '', ok: false, ms: 900, alts: 0, url: '', error: 'ссылки есть, но ни одна не отдала звук' },
      ],
    });
    expect(text).toContain('играют 2 из 3');
    expect(text).toContain('каталог sefon: HTTP 403');
    expect(text).toContain('OK  sefon · Миша Марвин — Пятница');
    expect(text).toContain('НЕТ sefon · Нравится');
    expect(text).toContain('ни одна не отдала звук');
  });
});

describe('обложки', () => {
  it('одна и та же подпись даёт одну и ту же обложку', async () => {
    const { coverTheme, gradientFor } = await import('../src/ui/kit');
    expect(coverTheme('Миша Марвин').bg).toBe(coverTheme('Миша Марвин').bg);
    expect(gradientFor('Миша Марвин')).toContain('linear-gradient');
    const themes = new Set(
      ['Миша Марвин', 'Мэддисон', 'Инстасамка', 'Каспийский груз', 'Лоспи', 'Дипинс', 'Моя Мишель'].map(
        (name) => coverTheme(name).bg,
      ),
    );
    expect(themes.size).toBeGreaterThan(1);
  });
});

describe('реальные секунды в итогах', () => {
  it('время показывается секундами, минутами и часами', async () => {
    const { formatListened, dayLabel } = await import('../src/lib/format');
    expect(formatListened(7)).toBe('7 с');
    expect(formatListened(59)).toBe('59 с');
    expect(formatListened(60)).toBe('1 мин 0 с');
    expect(formatListened(432)).toBe('7 мин 12 с');
    expect(formatListened(3600)).toBe('1 ч 0 мин');
    expect(formatListened(3725)).toBe('1 ч 2 мин');
    expect(formatListened(0)).toBe('0 с');
    expect(dayLabel('2026-12-27')).toBe('вс');
    expect(dayLabel('2026-12-28')).toBe('пн');
  });
});
