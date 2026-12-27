import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import {
  SEARCH_SOURCES,
  KEYLESS_SOURCES,
  clearRecentSearches,
  cisTrends,
  core,
  probeCatalogues,
  pushRecentSearch,
  recentSearches,
  searchMode,
  searchOpen,
  searchSources,
  toast,
  type ProbeResult,
} from '../lib/platform';
import { addTracks, playTracks, toggleLike, useApp } from '../lib/store';
import { sourceLabel } from '../lib/format';
import type { SearchVariant, SourceStatus, Track } from '../lib/types';
import { Chip, Cover, Empty, Icon, Segmented, TrackRow } from '../ui/kit';
import { AddToPlaylistSheet } from '../ui/AddToPlaylist';



type SortKey = 'relevance' | 'duration' | 'source';

const TREND_TAGS: Array<[string, string, string]> = [
  ['', 'В тренде СНГ', 'Trending in CIS'],
  ['tiktok', 'Тикток', 'TikTok'],
  ['hit', 'Хиты', 'Hits'],
  ['rap', 'Рэп', 'Rap'],
  ['kz', 'Казахстан', 'Kazakhstan'],
  ['rock', 'Рок', 'Rock'],
  ['vibes', 'Фон', 'Background'],
];

const VARIANT_LABEL: Record<string, [string, string]> = {
  original: ['как ввели', 'as typed'],
  clean: ['без лишних слов', 'noise removed'],
  translit: ['транслит', 'transliterated'],
  swap: ['слова местами', 'words swapped'],
  token: ['ключевое слово', 'key word'],
};

const WHY_LABEL: Record<string, [string, string]> = {
  exact: ['точное', 'exact'],
  translit: ['транслит', 'translit'],
  artist: ['исполнитель', 'artist'],
  full: ['полный', 'full'],
  preview: ['превью', 'preview'],
};

export function SearchScreen({ initialQuery = '', onOpenSettings }: { initialQuery?: string; onOpenSettings?: () => void }) {
  const t = useT();
  const app = useApp();

  const [query, setQuery] = useState(initialQuery);
  const mode = searchMode();
  const [sources, setSources] = useState<string[]>(() => searchSources(app.library.settings.providers ?? []));
  const activeIds = useMemo(() => searchSources(app.library.settings.providers ?? []), [app.library.settings.providers, mode]);
  const [probeRows, setProbeRows] = useState<ProbeResult[] | null>(null);
  const [probing, setProbing] = useState(false);
  const [items, setItems] = useState<Track[]>([]);
  const [stats, setStats] = useState<SourceStatus[]>([]);
  const [variants, setVariants] = useState<SearchVariant[]>([]);
  const [used, setUsed] = useState<SearchVariant[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fullOnly, setFullOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>('relevance');
  const [recent, setRecent] = useState<string[]>(() => recentSearches());
  const [sheetTrack, setSheetTrack] = useState<Track | null>(null);
  const [trendTag, setTrendTag] = useState('');
  const trendSeeds = useMemo(() => cisTrends({ count: 10, tag: trendTag }), [trendTag]);
  const requestId = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Локальные совпадения ищет ядро — они появляются ещё до ответа каталогов.
  const local = useMemo(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [] as Track[];
    const suggestion = core('search.suggest', {
      query: trimmed,
      items: Object.values(app.library.tracks),
      recent,
      limit: 5,
    }) as { tracks?: Track[] };
    return (suggestion?.tracks ?? []).slice(0, 4);
  }, [query, app.library.tracks, recent]);

  const completions = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [] as string[];
    const suggestion = core('search.suggest', {
      query: trimmed,
      items: Object.values(app.library.tracks),
      recent,
      limit: 3,
    }) as { queries?: string[] };
    return (suggestion?.queries ?? []).filter((item) => item.toLowerCase() !== trimmed.toLowerCase()).slice(0, 4);
  }, [query, app.library.tracks, recent]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setItems([]);
      setStats([]);
      setVariants([]);
      setUsed([]);
      setLoading(false);
      setError('');
      return;
    }

    const id = requestId.current + 1;
    requestId.current = id;
    setLoading(true);
    setError('');

    const timer = setTimeout(() => {
      searchOpen(trimmed, sources, {
        fullOnly,
        onSource: (status) => {
          if (requestId.current !== id || status.id === '*') return;
          setStats((current) => {
            const next = current.filter((item) => item.id !== status.id);
            next.push(status);
            return next.sort((a, b) => a.id.localeCompare(b.id));
          });
        },
        onStage: (stage) => {
          if (requestId.current !== id) return;
          setVariants(stage.variants);
          setUsed(stage.used);
        },
      })
        .then((result) => {
          if (requestId.current !== id) return;
          setItems(result.items);
          setStats(result.stats);
          setVariants(result.variants);
          setUsed(result.used);
          if (!result.items.length) {
            const dead = result.stats.length > 0 && result.stats.every((status) => status.state === 'error');
            setError(
              dead
                ? t(
                    'Каталоги не ответили — похоже, сеть недоступна. Попробуйте ещё раз через минуту.',
                    'Catalogues did not respond — the network looks down. Try again in a minute.',
                  )
                : t(
                    'Ни один каталог не дал совпадений. Попробуйте латиницу, часть названия или имя исполнителя.',
                    'No catalogue returned a match. Try Latin spelling, part of the title, or the artist name.',
                  ),
            );
          }
        })
        .catch(() =>
          setError(t('Каталоги не отвечают — проверьте подключение', 'Catalogues are not responding — check your connection')),
        )
        .finally(() => {
          if (requestId.current === id) setLoading(false);
        });
    }, 420);

    return () => clearTimeout(timer);
  }, [query, sources.join(','), fullOnly, t]);

  const toggleSource = (id: string) => {
    setSources((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      return next.length ? next : current;
    });
  };

  const submit = useCallback(
    (value?: string) => {
      const trimmed = (value ?? query).trim();
      if (trimmed.length < 2) return;
      if (value) setQuery(value);
      setRecent(pushRecentSearch(trimmed));
      inputRef.current?.blur();
    },
    [query],
  );

  const sorted = useMemo(() => {
    const copy = [...items];
    if (sort === 'duration') return copy.sort((a, b) => (b.durationMs || 0) - (a.durationMs || 0));
    if (sort === 'source') return copy.sort((a, b) => String(a.source).localeCompare(String(b.source)));
    return copy;
  }, [items, sort]);

  const failedSources = stats.filter((status) => status.state === 'error');
  const totalCount = stats.reduce((sum, status) => sum + status.count, 0);
  const activeCount = stats.filter((status) => status.state === 'ok' && status.count > 0).length;

  const saveAll = () => {
    addTracks(items);
    toast(t('Результаты сохранены в библиотеку', 'Results saved to library'));
  };

  return (
    <div>
      <h1 className="h1">{t('Поиск', 'Search')}</h1>
      <div className="muted small" style={{ marginBottom: 14 }}>
        {mode === 'services'
          ? t(
              'Поиск идёт через VK, Яндекс Музыку и Spotify — ядро пробует латиницу, склеивает дубликаты и объясняет выдачу.',
              'Searching through VK, Yandex Music and Spotify — the core tries Latin spelling, merges duplicates and explains results.',
            )
          : t(
              'Поиск идёт через Яндекс Музыку — гостевой доступ работает без ключа. Подключите VK и Spotify, чтобы искать по трём сервисам сразу.',
              'Searching through Yandex Music — its guest mode needs no key. Connect VK and Spotify to search all three services.',
            )}
      </div>

      {mode === 'guest' && onOpenSettings ? (
        <button className="connect-banner" onClick={onOpenSettings}>
          <Icon name="link" size={15} />
          <span>
            {t('Подключить VK и Spotify', 'Connect VK and Spotify')}
            <span className="connect-banner__hint">
              {t('Яндекс уже ищет без ключа · ключи хранятся на телефоне', 'Yandex already works without a key · keys stay on your phone')}
            </span>
          </span>
          <Icon name="arrowRight" size={15} />
        </button>
      ) : null}

      <div className="search-dock">
        <div className="search-field">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            placeholder={t('Трек, исполнитель, альбом…', 'Track, artist, album…')}
            value={query}
            autoFocus
            inputMode="search"
            enterKeyHint="search"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit();
              if (event.key === 'Escape') setQuery('');
            }}
            aria-label={t('Поисковый запрос', 'Search query')}
          />
          {loading ? <span className="spinner" /> : null}
          {query ? (
            <button className="search-field__clear" onClick={() => setQuery('')} aria-label={t('Очистить', 'Clear')}>
              <Icon name="close" size={13} />
            </button>
          ) : null}
        </div>

        <div className="src-row">
          {SEARCH_SOURCES.filter((source) => activeIds.includes(source.id)).map((source) => {
            const status = stats.find((item) => item.id === source.id);
            const on = sources.includes(source.id);
            const failed = status?.state === 'error';
            return (
              <button
                key={source.id}
                className={`src-pill ${on ? 'src-pill--on' : ''} ${failed ? 'src-pill--err' : ''}`}
                onClick={() => toggleSource(source.id)}
                title={source.note}
              >
                <span className="src-dot" />
                {source.label}
                {on && status && status.state !== 'idle' ? (
                  <span className="src-count">{failed ? '!' : status.count}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        {variants.length > 1 ? (
          <div className="variant-row">
            {variants.map((variant) => {
              const isUsed = used.some((item) => item.query === variant.query);
              const label = VARIANT_LABEL[variant.kind] ?? VARIANT_LABEL.original;
              return (
                <span key={`${variant.kind}-${variant.query}`} className={`variant ${isUsed ? 'variant--used' : ''}`}>
                  <Icon name={isUsed ? 'check' : 'link'} size={11} />
                  {variant.query}
                  <span style={{ opacity: 0.45 }}>· {t(label[0], label[1])}</span>
                </span>
              );
            })}
          </div>
        ) : null}
      </div>

      {failedSources.length ? (
        <div className="panel" style={{ marginBottom: 14 }}>
          <div className="panel__head">
            <Icon name="alert" size={13} /> {t('Часть каталогов не ответила', 'Some catalogues did not respond')}
          </div>
          <div className="stack" style={{ gap: 6 }}>
            {failedSources.map((status) => (
              <div className="probe-row" key={status.id}>
                <span className="probe-dot probe-dot--bad" />
                <div className="probe-text">
                  <div className="probe-title">{sourceLabel(status.id)}</div>
                  <div className="probe-hint">{status.error || t('нет ответа', 'no response')}</div>
                </div>
              </div>
            ))}
            {probeRows
              ?.filter((row) => !failedSources.some((status) => status.id === row.id))
              .map((row) => (
              <div className="probe-row" key={`probe-${row.id}`}>
                <span className={`probe-dot ${row.ok && row.count > 0 ? 'probe-dot--ok' : 'probe-dot--bad'}`} />
                <div className="probe-text">
                  <div className="probe-title">
                    {sourceLabel(row.id)}
                    <span className="muted small">
                      {row.ok ? ` · ${row.count} · ${row.ms} ms` : ` · ${row.error ?? ''}`}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {onOpenSettings ? (
            <button className="btn btn--ghost" style={{ marginTop: 10, marginLeft: 8 }} onClick={onOpenSettings}>
              <Icon name="settings" size={14} /> {t('Настройки каталогов', 'Catalogue settings')}
            </button>
          ) : null}
          <button
            className="btn btn--ghost"
            style={{ marginTop: 10 }}
            disabled={probing}
            onClick={async () => {
              setProbing(true);
              try {
                const rows = await probeCatalogues(sources);
                setProbeRows(rows);
                const live = rows.filter((row) => row.ok && row.count > 0).length;
                toast(live ? `${t('Ответили', 'Responding')}: ${live}/${rows.length}` : t('Ни один каталог не ответил', 'No catalogue responded'));
              } finally {
                setProbing(false);
              }
            }}
          >
            <Icon name="signal" size={14} /> {probing ? t('Проверяю…', 'Checking…') : t('Проверить каталоги', 'Test catalogues')}
          </button>
        </div>
      ) : null}

      {query.trim().length >= 2 ? (
        <div className="search-meta">
          <div className="small muted">
            {loading && !items.length
              ? t('Слушаем каталоги…', 'Listening to catalogues…')
              : items.length
                ? `${t('Найдено', 'Found')} ${items.length} · ${t('источников', 'sources')} ${activeCount || stats.length} · ${totalCount} ${t('сырых', 'raw')}`
                : t('Пока пусто', 'Nothing yet')}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button
              className={`chip ${fullOnly ? 'chip--active' : ''}`}
              onClick={() => setFullOnly((value) => !value)}
              title={t('Скрыть 30-секундные превью', 'Hide 30-second previews')}
            >
              <Icon name={fullOnly ? 'checkCircle' : 'filter'} size={13} />
              {t('Только полные', 'Full only')}
            </button>
            <button className="chip" onClick={saveAll} disabled={!items.length}>
              <Icon name="download" size={13} />
              {t('Сохранить', 'Save')}
            </button>
          </div>
        </div>
      ) : null}

      {items.length > 1 ? (
        <div className="filter-row" style={{ marginBottom: 10 }}>
          <Segmented
            items={[
              { value: 'relevance', label: t('По релевантности', 'Relevance'), icon: 'signal' },
              { value: 'duration', label: t('По длительности', 'Duration'), icon: 'clock' },
              { value: 'source', label: t('По источнику', 'Source'), icon: 'layers' },
            ]}
            value={sort}
            onChange={(next) => setSort(next as SortKey)}
          />
        </div>
      ) : null}

      {local.length ? (
        <div style={{ marginBottom: 14 }}>
          <div className="panel">
            <div className="panel__head">
              <Icon name="headphones" size={13} /> {t('В вашей библиотеке', 'In your library')}
            </div>
            {local.map((track) => (
              <button
                key={`local-${track.id}`}
                className="local-card"
                onClick={() => {
                  const queue = local;
                  playTracks(queue, queue.findIndex((item) => item.id === track.id));
                }}
              >
                <Cover url={track.artworkUrl} label={track.artist || track.title} size={38} radius={11} />
                <div className="list-item__text">
                  <div className="list-item__title">{track.title}</div>
                  <div className="list-item__sub">
                    <span className="list-item__artist">{track.artist}</span>
                  </div>
                </div>
                <span className="badge">{t('офлайн', 'offline')}</span>
                <Icon name="play" size={15} filled />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {loading && !items.length ? (
        <div className="stack">
          {[0, 1, 2, 3, 4].map((index) => (
            <div className="row" key={index}>
              <div className="skeleton" style={{ width: 44, height: 44, borderRadius: 12 }} />
              <div style={{ flex: 1 }}>
                <div className="skeleton" style={{ height: 12, width: '60%', borderRadius: 6 }} />
                <div className="skeleton" style={{ height: 10, width: '35%', borderRadius: 6, marginTop: 6 }} />
              </div>
            </div>
          ))}
        </div>
      ) : sorted.length ? (
        <div>
          {sorted.map((track, index) => (
            <TrackRow
              key={track.id}
              track={track}
              index={index}
              playing={app.player.playing && app.player.track?.id === track.id}
              active={app.player.track?.id === track.id}
              onPlay={() => playTracks(sorted, index)}
              onLike={() => {
                addTracks([track]);
                const nowLiked = toggleLike(track.id);
                toast(nowLiked ? t('В избранном', 'Added to favourites') : t('Убрано из избранного', 'Removed from favourites'));
              }}
              onMore={() => setSheetTrack(track)}
              liked={app.library.liked.includes(track.id)}
              why={(track.why ?? [])
                .map((code) => {
                  const label = WHY_LABEL[code];
                  return label ? t(label[0], label[1]) : '';
                })
                .filter(Boolean)}
              right={<span className="badge">{sourceLabel(track.source)}</span>}
            />
          ))}
        </div>
      ) : query.trim().length >= 2 && !loading ? (
        <Empty
          icon="search"
          title={error || t('Ничего не найдено', 'Nothing found')}
          text={t(
            'Попробуйте другое написание, транслит (Kino вместо Кино) или перенесите плейлист целиком — ядро сопоставит треки по похожести и длительности.',
            'Try another spelling, transliteration (Kino instead of Кино), or import a whole playlist — the core matches tracks by similarity and duration.',
          )}
          action={
            variants.length ? (
              <div className="variant-row" style={{ justifyContent: 'center' }}>
                {variants.map((variant) => (
                  <button
                    key={`try-${variant.query}`}
                    className="variant"
                    onClick={() => {
                      setQuery(variant.query);
                      submit(variant.query);
                    }}
                  >
                    <Icon name="refresh" size={11} />
                    {variant.query}
                  </button>
                ))}
              </div>
            ) : null
          }
        />
      ) : (
        <div className="stack" style={{ marginTop: 14 }}>
          {recent.length ? (
            <div className="panel">
              <div className="panel__head">
                <Icon name="history" size={13} /> {t('Недавние запросы', 'Recent searches')}
                <button
                  className="section__link"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setRecent(clearRecentSearches())}
                >
                  {t('Очистить', 'Clear')}
                </button>
              </div>
              <div className="recent-list">
                {recent.map((item) => (
                  <button
                    key={item}
                    className="recent__item"
                    onClick={() => {
                      setQuery(item);
                      submit(item);
                    }}
                  >
                    <Icon name="clock" size={14} />
                    <span>{item}</span>
                    <Icon name="arrowRight" size={14} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {completions.length ? (
            <div className="panel">
              <div className="panel__head">
                <Icon name="sparkles" size={13} /> {t('Из вашей библиотеки', 'From your library')}
              </div>
              <div className="recent-list">
                {completions.map((item) => (
                  <button
                    key={item}
                    className="recent__item"
                    onClick={() => {
                      setQuery(item);
                      submit(item);
                    }}
                  >
                    <Icon name="disc" size={14} />
                    <span>{item}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="panel">
            <div className="panel__head">
              <Icon name="flame" size={13} /> {t('Тренды СНГ', 'CIS trends')}
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {TREND_TAGS.map(([id, ru, en]) => (
                <button
                  key={id || 'all'}
                  className={`seed ${trendTag === id ? 'seed--on' : ''}`}
                  style={{ height: 28, fontSize: 11.5, padding: '0 11px' }}
                  onClick={() => setTrendTag(id)}
                >
                  {t(ru, en)}
                </button>
              ))}
            </div>
            <div className="chip-row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {trendSeeds.map((seed) => (
                <Chip
                  key={seed.query}
                  onClick={() => {
                    setQuery(seed.query);
                    submit(seed.query);
                  }}
                >
                  {seed.label}
                </Chip>
              ))}
            </div>
            <div className="muted small" style={{ marginTop: 10 }}>
              {t(
                'Тренды обновляются каждый день: тикток, хиты, рэп и казахстанская сцена.',
                'Trends rotate daily: TikTok, hits, rap and the Kazakh scene.',
              )}
            </div>
          </div>

          <div className="panel">
            <div className="panel__head">
              <Icon name="info" size={13} /> {t('Как ищет XLMusic', 'How XLMusic searches')}
            </div>
            <div className="stack" style={{ gap: 10 }}>
              <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                <Icon name="globe" size={15} style={{ color: 'var(--gold)', marginTop: 2 }} />
                <div className="small muted">
                  {t(
                    'Четыре открытых каталога одновременно, каждый со своим статусом: полные треки, публичные записи и превью.',
                    'Four open catalogues in parallel, each with its own status: full tracks, public recordings and previews.',
                  )}
                </div>
              </div>
              <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                <Icon name="refresh" size={15} style={{ color: 'var(--gold)', marginTop: 2 }} />
                <div className="small muted">
                  {t(
                    'Ядро разворачивает запрос: убирает «Remastered», пробует латиницу, меняет местами исполнителя и название.',
                    'The core expands the query: strips “Remastered”, tries Latin spelling, swaps artist and title.',
                  )}
                </div>
              </div>
              <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                <Icon name="layers" size={15} style={{ color: 'var(--gold)', marginTop: 2 }} />
                <div className="small muted">
                  {t(
                    'Дубликаты из разных каталогов склеиваются в один трек, а плашки объясняют, почему он в выдаче.',
                    'Duplicates across catalogues merge into one track, and tags explain why it is in the results.',
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="row" style={{ gap: 12 }}>
              <Cover label="XL" size={46} radius={14} />
              <div className="list-item__text">
                <div className="list-item__title">{t('Ищете свой плейлист?', 'Looking for your playlist?')}</div>
                <div className="list-item__sub">
                  {t('Перенесите его из Spotify, Apple Music или Яндекс Музыки', 'Move it from Spotify, Apple Music or Yandex Music')}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <AddToPlaylistSheet track={sheetTrack} onClose={() => setSheetTrack(null)} />
    </div>
  );
}
