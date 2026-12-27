import { useEffect, useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import { artistCatalogue, core } from '../lib/platform';
import { addTracks, playMix, playTracks, toggleLike, useApp } from '../lib/store';
import { sourceLabel } from '../lib/format';
import type { SourceStatus, Track } from '../lib/types';
import { Cover, Empty, Icon, Section, TrackRow } from '../ui/kit';

/**
 * Страница исполнителя в открытом каталоге.
 *
 * Собирается из двух частей: что уже есть в библиотеке и что нашлось в
 * открытых каталогах. Поиск идёт по имени, а фильтр по исполнителю делает
 * ядро (`search.artist`) — поэтому «Кино» и «Kino» попадают в одну страницу.
 */
export function ArtistScreen({ artist, onBack, onSearch }: { artist: string; onBack: () => void; onSearch: (query: string) => void }) {
  const t = useT();
  const app = useApp();
  const providers = app.library.settings.providers;
  const providersKey = providers.join(',');

  const [open, setOpen] = useState<Track[]>([]);
  const [aliases, setAliases] = useState<string[]>([artist]);
  const [stats, setStats] = useState<SourceStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [likedSheet, setLikedSheet] = useState('');

  const libraryTracks = useMemo(() => {
    const found = core('search.artist', {
      artist,
      items: Object.values(app.library.tracks),
      limit: 50,
    }) as { items?: Track[] };
    return (found?.items ?? []) as Track[];
  }, [artist, app.library.tracks]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    artistCatalogue(artist, providers, {
      limit: 40,
      onSource: (status) => {
        if (cancelled || status.id === '*') return;
        setStats((current) => {
          const next = current.filter((item) => item.id !== status.id);
          next.push(status);
          return next.sort((a, b) => a.id.localeCompare(b.id));
        });
      },
    })
      .then((result) => {
        if (cancelled) return;
        setOpen(result.items);
        setAliases(result.aliases.length ? result.aliases : [artist]);
        setStats(result.stats);
        setFailed(!result.items.length && result.stats.every((status) => status.state === 'error'));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [artist, providersKey, attempt]);

  const everything = useMemo(() => {
    const seen = new Set<string>();
    return [...libraryTracks, ...open].filter((track) => {
      if (seen.has(track.id)) return false;
      seen.add(track.id);
      return true;
    });
  }, [libraryTracks, open]);

  const heroArt = everything.find((track) => track.artworkUrl)?.artworkUrl ?? '';
  const previews = open.filter((track) => track.preview).length;
  const aliasExtra = aliases.filter((alias) => alias.toLowerCase() !== artist.toLowerCase());

  const like = (track: Track) => {
    addTracks([track]);
    const nowLiked = toggleLike(track.id);
    setLikedSheet(nowLiked ? t('В избранном', 'Added to favourites') : t('Убрано из избранного', 'Removed from favourites'));
  };

  return (
    <div>
      <div className="row" style={{ gap: 10, marginBottom: 6 }}>
        <button className="icon-btn" onClick={onBack} aria-label={t('Назад', 'Back')}>
          <Icon name="back" />
        </button>
        <div className="muted small">{t('Исполнитель', 'Artist')}</div>
      </div>

      <div className="artist-hero">
        {heroArt ? (
          <Cover url={heroArt} label={artist} size={86} radius={26} className="artist-hero__cover" />
        ) : (
          <div className="artist-hero__monogram">{artist.slice(0, 1).toUpperCase()}</div>
        )}
        <div className="artist-hero__text">
          <h1 className="h1" style={{ marginBottom: 6 }}>
            {artist}
          </h1>
          <div className="muted small">
            {t('в библиотеке', 'in library')}: {libraryTracks.length} · {t('в каталогах', 'in catalogues')}: {open.length}
            {previews ? ` (${previews} · 30 c)` : ''}
          </div>
          {aliasExtra.length ? (
            <div className="artist-hero__alias">
              {t('также ищется как', 'also found as')} {aliasExtra.join(' · ')}
            </div>
          ) : null}
        </div>
      </div>

      <div className="row" style={{ gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button className="chip chip--solid" disabled={!everything.length} onClick={() => everything.length && playTracks(everything, 0)}>
          <Icon name="play" filled size={14} /> {t('Слушать всё', 'Play all')}
        </button>
        <button
          className="chip"
          disabled={everything.length < 3}
          onClick={() => everything.length >= 3 && playMix(everything.map((track) => track.id))}
        >
          <Icon name="sparkles" size={14} /> {t('Микс исполнителя', 'Artist mix')}
        </button>
        <button className="chip" onClick={() => onSearch(artist)}>
          <Icon name="search" size={14} /> {t('Искать точнее', 'Search more')}
        </button>
      </div>

      {likedSheet ? (
        <div className="hint-box hint-box--info" style={{ marginBottom: 14 }} onClick={() => setLikedSheet('')}>
          {likedSheet}
        </div>
      ) : null}

      {stats.length ? (
        <div className="src-row" style={{ marginBottom: 14 }}>
          {stats.map((status) => (
            <span key={status.id} className={`src-pill ${status.state === 'error' ? 'src-pill--err' : 'src-pill--on'}`}>
              <span className="src-dot" />
              {sourceLabel(status.id)}
              <span className="src-count">{status.state === 'error' ? '!' : status.count}</span>
            </span>
          ))}
        </div>
      ) : null}

      {libraryTracks.length ? (
        <Section title={t('В вашей библиотеке', 'In your library')}>
          <div>
            {libraryTracks.map((track, index) => (
              <TrackRow
                key={`local-${track.id}`}
                track={track}
                index={index}
                active={app.player.track?.id === track.id}
                playing={app.player.playing && app.player.track?.id === track.id}
                onPlay={() => playTracks(libraryTracks, index)}
                onLike={() => like(track)}
                liked={app.library.liked.includes(track.id)}
              />
            ))}
          </div>
        </Section>
      ) : null}

      <Section
        title={t('Открытые каталоги', 'Open catalogues')}
        action={
          open.length ? (
            <button className="section__link" onClick={() => addTracks(open)}>
              {t('Сохранить всё', 'Save all')}
            </button>
          ) : null
        }
      >
        {loading && !open.length ? (
          <div className="stack">
            {[0, 1, 2, 3].map((index) => (
              <div className="row" key={index}>
                <div className="skeleton" style={{ width: 44, height: 44, borderRadius: 12 }} />
                <div style={{ flex: 1 }}>
                  <div className="skeleton" style={{ height: 12, width: '62%', borderRadius: 6 }} />
                  <div className="skeleton" style={{ height: 10, width: '34%', borderRadius: 6, marginTop: 6 }} />
                </div>
              </div>
            ))}
          </div>
        ) : open.length ? (
          <div>
            {open.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                active={app.player.track?.id === track.id}
                playing={app.player.playing && app.player.track?.id === track.id}
                onPlay={() => playTracks(open, index)}
                onLike={() => like(track)}
                liked={app.library.liked.includes(track.id)}
                right={<span className="badge">{sourceLabel(track.source)}</span>}
              />
            ))}
          </div>
        ) : (
          <Empty
            icon={failed ? 'globe' : 'disc'}
            title={failed ? t('Каталоги не ответили', 'Catalogues did not respond') : t('В каталогах пока пусто', 'Nothing in catalogues yet')}
            text={
              failed
                ? t('Проверьте сеть и повторите — имя исполнителя останется тем же.', 'Check the network and retry — the artist stays the same.')
                : t(
                    'Открытые каталоги знают не всех. Сохранённые треки и импорт работают и без сети.',
                    'Open catalogues do not know everyone. Saved tracks and import work offline.',
                  )
            }
            action={
              <div className="row" style={{ gap: 8 }}>
                <button className="btn btn--ghost" onClick={() => setAttempt((value) => value + 1)}>
                  <Icon name="refresh" size={16} /> {t('Повторить', 'Retry')}
                </button>
                <button className="btn btn--primary" onClick={() => onSearch(artist)}>
                  <Icon name="search" size={16} /> {t('В поиск', 'Search')}
                </button>
              </div>
            }
          />
        )}
      </Section>
    </div>
  );
}
