import { useEffect, useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import { searchTracks } from '../lib/platform';
import {
  allTracks,
  createPlaylist,
  playMix,
  playTracks,
  recentTracks,
  smartMixIds,
  useApp,
} from '../lib/store';
import { formatLongDuration, trackCountLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { Cover, Empty, Icon, Section } from '../ui/kit';

type TrendCache = { at: number; key: string; items: Track[] };
let trendCache: TrendCache | null = null;
const TREND_TTL = 5 * 60 * 1000;

function cachedTrends(key: string): Track[] {
  if (!trendCache) return [];
  if (trendCache.key !== key) return [];
  if (Date.now() - trendCache.at > TREND_TTL) return [];
  return trendCache.items;
}

function greeting(t: (ru: string, en: string) => string): string {
  const hour = new Date().getHours();
  if (hour < 5) return t('Доброй ночи', 'Good night');
  if (hour < 12) return t('Доброе утро', 'Good morning');
  if (hour < 18) return t('Добрый день', 'Good afternoon');
  return t('Добрый вечер', 'Good evening');
}

export function HomeScreen({
  onOpenPlaylist,
  onGoImport,
  onGoMix,
  onGoSettings,
  onGoSearch,
}: {
  onOpenPlaylist: (id: string) => void;
  onGoImport: () => void;
  onGoMix: () => void;
  onGoSettings: () => void;
  onGoSearch: (query?: string) => void;
}) {
  const t = useT();
  const app = useApp();
  const tracks = allTracks(app);
  const recent = recentTracks(10, app);
  const providersKey = app.library.settings.providers.join(',');
  const [trends, setTrends] = useState<Track[]>(() => cachedTrends(providersKey));
  const [loadingTrends, setLoadingTrends] = useState(false);
  const [trendAttempt, setTrendAttempt] = useState(0);

  const mixIds = useMemo(() => (tracks.length >= 3 ? smartMixIds({ count: 25 }) : []), [tracks.length, app.library.history.length, app.library.liked.length]);
  const mixTracks = mixIds.map((id) => app.library.tracks[id]).filter(Boolean) as Track[];

  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);

  // Открытый поиск на главной не должен мешать: сеть идёт фоном, ответ кэшируется
  // на 5 минут, а переключение вкладок никогда не ждёт каталоги.
  useEffect(() => {
    const warm = cachedTrends(providersKey);
    if (warm.length && !trendAttempt) {
      setTrends(warm);
      setLoadingTrends(false);
      return;
    }
    let cancelled = false;
    setLoadingTrends(true);
    searchTracks('chill', providersKey.split(','))
      .then((run) => {
        if (cancelled) return;
        const items = run.items.filter((track) => !track.preview).slice(0, 12);
        const fallback = run.items.slice(0, 12);
        const next = items.length >= 4 ? items : fallback;
        trendCache = { at: Date.now(), key: providersKey, items: next };
        setTrends(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingTrends(false);
      });
    return () => {
      cancelled = true;
    };
  }, [providersKey, trendAttempt]);

  return (
    <div>
      <div className="topbar">
        <div className="topbar__brand">
          <div className="brand-mark">
            <Icon name="play" filled size={18} />
          </div>
          <div>
            <div className="brand-title">XLMusic</div>
            <div className="brand-sub">{t('Rust-ядро · нативное приложение', 'Rust core · native app')}</div>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="icon-btn" onClick={onGoMix} aria-label={t('Микс', 'Mix')}>
            <Icon name="sparkles" />
          </button>
          <button className="icon-btn" onClick={onGoSettings} aria-label={t('Настройки', 'Settings')}>
            <Icon name="settings" />
          </button>
        </div>
      </div>

      <h1 className="h1">
        {greeting(t)}
        <span style={{ color: 'var(--accent-soft)' }}>.</span>
      </h1>
      <div className="muted small" style={{ marginBottom: 18 }}>
        {tracks.length
          ? `${trackCountLabel(tracks.length)} · ${formatLongDuration(totalMs)} ${t('в библиотеке', 'in library')}`
          : t('Библиотека пока пустая — начните с поиска или импорта', 'Library is empty — start with search or import')}
      </div>

      <div className="hero">
        <div className="hero__title">{t('Быстрый микс', 'Quick mix')}</div>
        <div className="hero__sub">
          {mixTracks.length
            ? t(
                `${mixTracks.length} треков из вашей библиотеки — без повторов и недавнего`,
                `${mixTracks.length} tracks from your library — no repeats, no recent`,
              )
            : t('Соберите библиотеку: поиск, импорт или лайки — и микс появится', 'Build your library: search, import or like tracks to unlock mixes')}
        </div>
        <div className="hero__actions">
          <button
            className="chip chip--solid"
            onClick={() => {
              if (mixTracks.length) playMix(mixTracks.map((track) => track.id));
              else onGoMix();
            }}
          >
            <Icon name="play" filled size={15} />
            {t('Слушать', 'Play')}
          </button>
          <button className="chip" onClick={onGoMix}>
            <Icon name="wand" size={15} />
            {t('Собрать по настроению', 'Mix by mood')}
          </button>
        </div>
      </div>

      {recent.length ? (
        <Section
          title={t('Недавно слушали', 'Recently played')}
          action={
            <button className="section__link" onClick={() => recent[0] && playTracks(recent, 0)}>
              {t('Слушать всё', 'Play all')}
            </button>
          }
        >
          <div className="scroller">
            {recent.map((track, index) => (
              <div className="tile" key={track.id} onClick={() => playTracks(recent, index)}>
                <Cover url={track.artworkUrl} label={track.artist || track.title} className="tile__cover" radius={16} />
                <div className="tile__title">{track.title}</div>
                <div className="tile__sub">{track.artist}</div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {app.library.playlists.length ? (
        <Section
          title={t('Ваши плейлисты', 'Your playlists')}
          action={
            <button
              className="section__link"
              onClick={() => {
                const playlist = createPlaylist(t('Новый плейлист', 'New playlist'));
                onOpenPlaylist(playlist.id);
              }}
            >
              {t('Создать', 'Create')}
            </button>
          }
        >
          <div className="scroller">
            {app.library.playlists.slice(0, 10).map((playlist) => (
              <div className="tile" key={playlist.id} onClick={() => onOpenPlaylist(playlist.id)}>
                <Cover
                  url={playlist.cover}
                  label={playlist.name}
                  className="tile__cover"
                  radius={16}
                  showPlay={playlist.trackIds.length > 0}
                  onPlay={() => {
                    const items = playlist.trackIds.map((id) => app.library.tracks[id]).filter(Boolean) as Track[];
                    if (items.length) playTracks(items, 0);
                  }}
                />
                <div className="tile__title">{playlist.name}</div>
                <div className="tile__sub">{trackCountLabel(playlist.trackIds.length)}</div>
              </div>
            ))}
          </div>
        </Section>
      ) : (
        <Section title={t('С чего начать', 'Get started')}>
          <div className="grid grid--2">
            <button className="card card--action" onClick={onGoImport}>
              <span className="card__glyph">
                <Icon name="import" size={18} />
              </span>
              <div className="card__title">{t('Перенести музыку', 'Move your music')}</div>
              <div className="card__hint">{t('Spotify · Apple · Яндекс · VK', 'Spotify · Apple · Yandex · VK')}</div>
            </button>
            <button className="card card--action" onClick={onGoMix}>
              <span className="card__glyph">
                <Icon name="sparkles" size={18} />
              </span>
              <div className="card__title">{t('Собрать микс', 'Build a mix')}</div>
              <div className="card__hint">{t('По настроению и вкусу', 'By mood and taste')}</div>
            </button>
          </div>
        </Section>
      )}

      {mixTracks.length ? (
        <Section title={t('Микс дня', 'Mix of the day')} action={<button className="section__link" onClick={onGoMix}>{t('Все миксы', 'All mixes')}</button>}>
          <div className="scroller">
            {mixTracks.slice(0, 10).map((track, index) => (
              <div className="tile" key={track.id} onClick={() => playTracks(mixTracks, index)}>
                <Cover url={track.artworkUrl} label={track.artist || track.title} className="tile__cover" radius={16} />
                <div className="tile__title">{track.title}</div>
                <div className="tile__sub">{track.artist}</div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      <Section
        title={t('Открытый поиск', 'Open catalogue')}
        action={
          <button className="section__link" onClick={() => onGoSearch()}>
            {t('Искать', 'Search')}
          </button>
        }
      >
        {loadingTrends && !trends.length ? (
          <div className="scroller">
            {[0, 1, 2, 3].map((index) => (
              <div className="tile tile--ghost" key={index}>
                <div className="skeleton tile__cover" style={{ marginBottom: 10 }} />
                <div className="skeleton" style={{ height: 12, width: '78%', borderRadius: 6 }} />
                <div className="skeleton" style={{ height: 10, width: '52%', borderRadius: 6, marginTop: 7 }} />
              </div>
            ))}
          </div>
        ) : trends.length ? (
          <div className="scroller">
            {trends.map((track, index) => (
              <div className="tile" key={track.id} onClick={() => playTracks(trends, index)}>
                <Cover url={track.artworkUrl} label={track.artist || track.title} className="tile__cover" radius={16} />
                <div className="tile__title">{track.title}</div>
                <div className="tile__sub">
                  {track.artist}
                  {track.preview ? ' · 30 c' : ''}
                </div>
              </div>
            ))}
            <button className="tile tile--more" onClick={() => onGoSearch()}>
              <span className="tile__more-glyph">
                <Icon name="search" size={20} />
              </span>
              <span className="tile__title">{t('Весь поиск', 'All search')}</span>
              <span className="tile__sub">{t('Audius · Archive · iTunes · Deezer', 'Audius · Archive · iTunes · Deezer')}</span>
            </button>
          </div>
        ) : (
          <Empty
            icon="globe"
            title={t('Каталоги не ответили', 'Catalogues did not respond')}
            text={t('Проверьте интернет — поиск идёт по Audius, Internet Archive, iTunes и Deezer.', 'Check your connection — search runs over Audius, Internet Archive, iTunes and Deezer.')}
            action={
              <button
                className="btn btn--ghost"
                onClick={() => {
                  trendCache = null;
                  setTrendAttempt((value) => value + 1);
                }}
              >
                <Icon name="refresh" size={16} /> {t('Повторить', 'Retry')}
              </button>
            }
          />
        )}
      </Section>

      <div className="hint-box hint-box--info" style={{ marginTop: 22 }}>
        <Icon name="widget" size={18} />
        <div>
          {t(
            'Добавьте виджет XLMusic на главный экран телефона: «Сейчас играет», «Плейлисты» и «Микс». Долгое нажатие на рабочем столе → Виджеты → XLMusic.',
            'Add an XLMusic widget to your home screen: Now Playing, Playlists and Quick Mix. Long-press the home screen → Widgets → XLMusic.',
          )}
        </div>
      </div>
    </div>
  );
}
