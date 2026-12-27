import { useEffect, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { core, searchTracks, toast } from '../lib/platform';
import { addTracks, playTracks, toggleLike, useApp } from '../lib/store';
import { sourceLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { Cover, Chip, Empty, Icon, TrackRow } from '../ui/kit';
import { AddToPlaylistSheet } from '../ui/AddToPlaylist';

const PROVIDERS: Array<{ id: string; label: string; hint: string }> = [
  { id: 'audius', label: 'Audius', hint: 'полные треки' },
  { id: 'archive', label: 'Archive', hint: 'публичное аудио' },
  { id: 'itunes', label: 'iTunes', hint: 'превью 30 c' },
];

export function SearchScreen({ initialQuery = '' }: { initialQuery?: string }) {
  const t = useT();
  const app = useApp();
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [providers, setProviders] = useState<string[]>(app.library.settings.providers);
  const [sheetTrack, setSheetTrack] = useState<Track | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    const id = requestId.current + 1;
    requestId.current = id;
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      searchTracks(trimmed, providers)
        .then((items) => {
          if (requestId.current !== id) return;
          const ranked = core('search.rank', { query: trimmed, items }) as { items?: Track[] };
          setResults(ranked?.items ?? items);
          if (!items.length) setError(t('Каталоги ничего не вернули', 'No results from catalogues'));
        })
        .catch(() => {
          if (requestId.current === id) setError(t('Ошибка сети — проверьте подключение', 'Network error — check your connection'));
        })
        .finally(() => {
          if (requestId.current === id) setLoading(false);
        });
    }, 380);
    return () => clearTimeout(timer);
  }, [query, providers.join(',')]);

  const toggleProvider = (id: string) => {
    setProviders((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      return next.length ? next : current;
    });
  };

  return (
    <div>
      <h1 className="h1">{t('Поиск', 'Search')}</h1>
      <div className="muted small" style={{ marginBottom: 14 }}>
        {t('Открытые каталоги: Audius, Internet Archive, iTunes', 'Open catalogues: Audius, Internet Archive, iTunes')}
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Icon
            name="search"
            size={18}
            style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
          />
          <input
            className="field"
            style={{ paddingLeft: 42 }}
            placeholder={t('Трек, исполнитель, альбом…', 'Track, artist, album…')}
            value={query}
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && (event.target as HTMLInputElement).blur()}
          />
        </div>
        {query ? (
          <button className="icon-btn" onClick={() => setQuery('')} aria-label={t('Очистить', 'Clear')}>
            <Icon name="close" />
          </button>
        ) : null}
      </div>

      <div className="chip-row" style={{ marginBottom: 14 }}>
        {PROVIDERS.map((provider) => (
          <Chip key={provider.id} active={providers.includes(provider.id)} onClick={() => toggleProvider(provider.id)}>
            {provider.label}
            <span style={{ opacity: 0.55, fontWeight: 500 }}>· {provider.hint}</span>
          </Chip>
        ))}
      </div>

      {loading ? (
        <div className="stack">
          {[0, 1, 2, 3, 4].map((index) => (
            <div className="row" key={index}>
              <div className="skeleton" style={{ width: 44, height: 44, borderRadius: 10 }} />
              <div style={{ flex: 1 }}>
                <div className="skeleton" style={{ height: 12, width: '60%', borderRadius: 6 }} />
                <div className="skeleton" style={{ height: 10, width: '35%', borderRadius: 6, marginTop: 6 }} />
              </div>
            </div>
          ))}
        </div>
      ) : results.length ? (
        <>
          <div className="row row--between" style={{ marginBottom: 6 }}>
            <div className="muted small">
              {t('Найдено', 'Found')}: {results.length}
            </div>
            <button
              className="section__link"
              onClick={() => {
                addTracks(results);
                toast(t('Результаты сохранены в библиотеку', 'Results saved to library'));
              }}
            >
              {t('Сохранить все', 'Save all')}
            </button>
          </div>
          <div>
            {results.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                playing={app.player.playing && app.player.track?.id === track.id}
                active={app.player.track?.id === track.id}
                onPlay={() => playTracks(results, index)}
                onLike={() => {
                  addTracks([track]);
                  const nowLiked = toggleLike(track.id);
                  toast(nowLiked ? t('В избранном', 'Added to favourites') : t('Убрано из избранного', 'Removed from favourites'));
                }}
                onMore={() => setSheetTrack(track)}
                liked={app.library.liked.includes(track.id)}
                right={<span className="badge">{sourceLabel(track.source)}</span>}
              />
            ))}
          </div>
        </>
      ) : query.length >= 2 ? (
        <Empty
          emoji="🔍"
          title={error || t('Ничего не найдено', 'Nothing found')}
          text={t(
            'Попробуйте другое написание или перенесите плейлист целиком — ядро сопоставит треки по транслитерации и длительности.',
            'Try another spelling, or import a whole playlist — the core matches tracks by transliteration and duration.',
          )}
        />
      ) : (
        <div>
          <div className="muted small" style={{ marginBottom: 10 }}>
            {t('Популярные запросы', 'Popular queries')}
          </div>
          <div className="chip-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {['lofi', 'phonk', 'jazz', 'Enya', 'Кино', 'Nirvana', 'deep house', 'классика'].map((item) => (
              <Chip key={item} onClick={() => setQuery(item)}>
                {item}
              </Chip>
            ))}
          </div>

          <div className="card" style={{ marginTop: 18 }}>
            <div className="row" style={{ gap: 12 }}>
              <Cover label="XL" size={46} radius={12} />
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
