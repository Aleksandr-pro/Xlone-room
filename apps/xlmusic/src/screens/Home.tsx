import { useEffect, useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import {
  cisTrends,
  listeningStats,
  searchMode,
  searchTracks,
  storageRead,
  storageWrite,
  trendCandidates,
  type ListeningStats,
  type TrendSeed,
} from '../lib/platform';
import {
  allTracks,
  createPlaylist,
  playMix,
  playTracks,
  recentTracks,
  smartMixIds,
  useApp,
} from '../lib/store';
import { formatListened, formatLongDuration, trackCountLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { Cover, Empty, Icon, Section } from '../ui/kit';

type TrendCache = { at: number; key: string; items: Track[] };
let trendCache: TrendCache | null = null;
const TREND_TTL = 5 * 60 * 1000;
const TREND_STORE = 'xlmusic.trends.v1';

type CachedTrends = { items: Track[]; fresh: boolean };

/** Кэш открытого поиска: память сессии + сохранённая выдача на случай «нет сети». */
function cachedTrends(key: string): CachedTrends {
  if (trendCache && trendCache.key === key && Date.now() - trendCache.at < TREND_TTL) {
    return { items: trendCache.items, fresh: true };
  }
  try {
    const raw = storageRead(TREND_STORE);
    if (raw) {
      const parsed = JSON.parse(raw) as { key?: string; items?: Track[] };
      if (parsed?.key === key && Array.isArray(parsed.items) && parsed.items.length) {
        return { items: parsed.items, fresh: false };
      }
    }
  } catch {
    /* сохранённой выдачи нет — это нормально */
  }
  if (trendCache && trendCache.key === key) return { items: trendCache.items, fresh: false };
  return { items: [], fresh: false };
}

function rememberTrends(key: string, items: Track[]) {
  trendCache = { at: Date.now(), key, items };
  try {
    storageWrite(TREND_STORE, JSON.stringify({ key, at: Date.now(), items: items.slice(0, 12) }));
  } catch {
    /* сохранение не критично */
  }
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
  onGoStats,
  onGoSearch,
}: {
  onOpenPlaylist: (id: string) => void;
  onGoImport: () => void;
  onGoMix: () => void;
  onGoSettings: () => void;
  onGoStats: () => void;
  onGoSearch: (query?: string) => void;
}) {
  const t = useT();
  const app = useApp();
  const tracks = allTracks(app);
  const recent = recentTracks(10, app);
  const providersKey = app.library.settings.providers.join(',');
  // Тренды СНГ: набор ротируется по дням, но в течение дня стабилен.
  const seeds = useMemo<TrendSeed[]>(() => cisTrends({ count: 6 }), []);
  const [seedQuery, setSeedQuery] = useState<string>(() => seeds[0]?.query ?? 'chill');
  const trendKey = `${providersKey}|${seedQuery}`;
  const [trends, setTrends] = useState<Track[]>(() => cachedTrends(trendKey).items);
  const [trendsStale, setTrendsStale] = useState(false);
  const [trendCause, setTrendCause] = useState<'network' | 'empty' | null>(null);
  const mode = searchMode();
  const [loadingTrends, setLoadingTrends] = useState(false);
  const [trendAttempt, setTrendAttempt] = useState(0);
  // Живые итоги: карточка на главной показывает реальные секунды, а не оценки.
  const [recap, setRecap] = useState<ListeningStats | null>(null);

  useEffect(() => {
    let alive = true;
    void listeningStats().then((snapshot) => {
      if (alive) setRecap(snapshot);
    });
    return () => {
      alive = false;
    };
  }, []);

  const mixIds = useMemo(() => (tracks.length >= 3 ? smartMixIds({ count: 25 }) : []), [tracks.length, app.library.history.length, app.library.liked.length]);
  const mixTracks = mixIds.map((id) => app.library.tracks[id]).filter(Boolean) as Track[];

  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);

  // Открытый поиск на главной не должен мешать: сеть идёт фоном, ответ кэшируется
  // на 5 минут, а переключение вкладок никогда не ждёт каталоги.
  useEffect(() => {
    const warm = cachedTrends(trendKey);
    if (warm.items.length) {
      setTrends(warm.items);
      setTrendsStale(!warm.fresh);
      setLoadingTrends(false);
      if (warm.fresh && !trendAttempt) return;
    }
    let cancelled = false;
    setLoadingTrends(true);
    setTrendCause(null);
    const candidates = trendCandidates(seedQuery, seeds);
    (async () => {
      let lastStats: { state: string }[] = [];
      for (const candidate of candidates) {
        const run = await searchTracks(candidate, app.library.settings.providers);
        if (cancelled) return;
        lastStats = run.stats;
        const full = run.items.filter((track) => !track.preview).slice(0, 12);
        const next = full.length >= 3 ? full : run.items.slice(0, 12);
        if (next.length) {
          rememberTrends(trendKey, next);
          setTrends(next);
          setTrendsStale(false);
          return;
        }
      }
      // Ничего не нашли: различаем «нет сети» и «по подборке пусто».
      const dead = lastStats.length > 0 && lastStats.every((status) => status.state === 'error');
      setTrendCause(dead ? 'network' : 'empty');
    })()
      .catch(() => !cancelled && setTrendCause('network'))
      .finally(() => {
        if (!cancelled) setLoadingTrends(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trendKey, seedQuery, providersKey, trendAttempt, seeds]);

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

      {recap && (recap.today > 0 || recap.week.seconds > 0) ? (
        <button className="recap-teaser" onClick={onGoStats}>
          <span className="recap-teaser__glow" aria-hidden />
          <span className="recap-teaser__body">
            <span className="recap-teaser__label">{t('Твои итоги', 'Your recap')}</span>
            <span className="recap-teaser__value">{formatListened(recap.today)}</span>
            <span className="recap-teaser__sub">
              {t('сегодня · за неделю', 'today · this week')} {formatListened(recap.week.seconds)}
            </span>
          </span>
          {recap.week.tracks[0] ? (
            <span className="recap-teaser__top">
              <Cover
                url={recap.week.tracks[0].art}
                label={recap.week.tracks[0].artist || recap.week.tracks[0].title}
                size={52}
                radius={16}
              />
              <span className="recap-teaser__top-name">{recap.week.tracks[0].title}</span>
            </span>
          ) : null}
          <Icon name="next" size={16} />
        </button>
      ) : null}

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
        title={t('В тренде СНГ', 'Trending in CIS')}
        action={
          <button className="section__link" onClick={() => onGoSearch()}>
            {t('Искать', 'Search')}
          </button>
        }
      >
        <div className="muted small" style={{ marginBottom: 10 }}>
          {t(
            'Тикток, хиты и Казахстан — из SeFon: полные треки без ключей и подписок. Нажмите имя, чтобы сменить подборку.',
            'TikTok, hits and Kazakhstan — from SeFon: full tracks, no keys, no subscriptions. Tap a name to switch the selection.',
          )}
        </div>

        <div className="seed-row">
          {seeds.map((seed) => (
            <button
              key={seed.query}
              className={`seed ${seedQuery === seed.query ? 'seed--on' : ''}`}
              onClick={() => setSeedQuery(seed.query)}
              title={seed.kind === 'artist' ? t('Подборка по исполнителю', 'Artist selection') : t('Подборка по настроению', 'Vibe selection')}
            >
              {seed.label}
            </button>
          ))}
          <button className="seed seed--ghost" onClick={() => onGoSearch()}>
            <Icon name="search" size={12} /> {t('всё', 'all')}
          </button>
        </div>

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
          <>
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
              <button className="tile tile--more" onClick={() => onGoSearch(seedQuery)}>
                <span className="tile__more-glyph">
                  <Icon name="search" size={20} />
                </span>
                <span className="tile__title">{t('Весь поиск', 'All search')}</span>
                <span className="tile__sub">{t('Audius · Archive · iTunes · Deezer', 'Audius · Archive · iTunes · Deezer')}</span>
              </button>
            </div>
            {trendsStale ? (
              <div className="trends-note">
                <Icon name="info" size={12} />
                {t('Сохранённая подборка — каталоги сейчас не отвечают', 'Saved selection — catalogues are not responding right now')}
              </div>
            ) : null}
          </>
        ) : trendCause === 'network' ? (
          <Empty
            icon="globe"
            title={t('Каталоги не ответили', 'Catalogues did not respond')}
            text={t(
              'Похоже, сеть недоступна. Нажмите «Повторить» — или проверьте каталоги в настройках, там видно, кто именно упал и почему.',
              'Looks like the network is down. Tap Retry — or test the catalogues in settings, where you can see which one failed and why.',
            )}
            action={
              <div className="row" style={{ gap: 8 }}>
                <button
                  className="btn btn--ghost"
                  onClick={() => {
                    trendCache = null;
                    setTrendAttempt((value) => value + 1);
                  }}
                >
                  <Icon name="refresh" size={16} /> {t('Повторить', 'Retry')}
                </button>
                <button className="btn btn--primary" onClick={onGoSettings}>
                  <Icon name="signal" size={16} /> {t('Проверить каталоги', 'Test catalogues')}
                </button>
              </div>
            }
          />
        ) : (
          <Empty
            icon="disc"
            title={t('По этой подборке пусто', 'Nothing for this selection')}
            text={t(
              'Каталоги ответили, но по этому запросу ничего не нашли. Возьмите другую подборку или откройте поиск и введите исполнителя.',
              'The catalogues responded but found nothing for this query. Pick another selection or open search and type an artist.',
            )}
            action={
              <div className="row" style={{ gap: 8 }}>
                <button
                  className="btn btn--ghost"
                  onClick={() => {
                    const index = seeds.findIndex((seed) => seed.query === seedQuery);
                    const next = seeds[(index + 1) % Math.max(seeds.length, 1)];
                    if (next) setSeedQuery(next.query);
                    else setTrendAttempt((value) => value + 1);
                  }}
                >
                  <Icon name="refresh" size={16} /> {t('Другая подборка', 'Another selection')}
                </button>
                <button className="btn btn--primary" onClick={() => onGoSearch(seedQuery)}>
                  <Icon name="search" size={16} /> {t('Открытый поиск', 'Open search')}
                </button>
              </div>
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
