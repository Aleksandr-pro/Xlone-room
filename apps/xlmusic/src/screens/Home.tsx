import { useEffect, useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import { listeningStats, type ListeningStats } from '../lib/platform';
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
  onGoLibrary,
}: {
  onOpenPlaylist: (id: string) => void;
  onGoImport: () => void;
  onGoMix: () => void;
  onGoSettings: () => void;
  onGoStats: () => void;
  onGoSearch: (query?: string) => void;
  onGoLibrary: () => void;
}) {
  const t = useT();
  const app = useApp();
  const tracks = allTracks(app);
  const recent = recentTracks(10, app);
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

  return (
    <div>
      <div className="topbar">
        <div className="topbar__brand">
          <div className="brand-mark">
            <Icon name="play" filled size={18} />
          </div>
          <div>
            <div className="brand-title">XLMusic</div>
            <div className="brand-sub">{t('Твоя музыка', 'Your music')}</div>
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

      <div className="quick">
        <button
          className="quick__item"
          onClick={() => {
            if (mixTracks.length) playMix(mixTracks.map((track) => track.id));
            else onGoMix();
          }}
        >
          <span className="quick__art">
            <Icon name="sparkles" size={20} />
          </span>
          <span className="quick__text">
            <span className="quick__label">{t('Микс дня', 'Mix of the day')}</span>
            <span className="quick__meta">
              {mixTracks.length ? `${mixTracks.length} ${t('треков', 'tracks')}` : t('по настроению', 'by mood')}
            </span>
          </span>
        </button>
        <button className="quick__item" onClick={onGoStats}>
          <span className="quick__art quick__art--stats">
            <Icon name="chart" size={20} />
          </span>
          <span className="quick__text">
            <span className="quick__label">{t('Итоги', 'Recap')}</span>
            <span className="quick__meta">
              {recap ? formatListened(recap.week.seconds) : t('секунды и топы', 'seconds and charts')}
            </span>
          </span>
        </button>
        <button className="quick__item" onClick={onGoLibrary}>
          <span className="quick__art quick__art--library">
            <Icon name="library" size={20} />
          </span>
          <span className="quick__text">
            <span className="quick__label">{t('Библиотека', 'Library')}</span>
            <span className="quick__meta">{trackCountLabel(tracks.length)}</span>
          </span>
        </button>
        <button className="quick__item" onClick={onGoImport}>
          <span className="quick__art quick__art--import">
            <Icon name="import" size={20} />
          </span>
          <span className="quick__text">
            <span className="quick__label">{t('Перенос музыки', 'Move music')}</span>
            <span className="quick__meta">{t('плейлист или файл', 'playlist or file')}</span>
          </span>
        </button>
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

      <div className={mixTracks.length >= 2 ? 'hero hero--art' : 'hero'}>
        <div className="hero__title">{t('Быстрый микс', 'Quick mix')}</div>
        <div className="hero__sub">
          {mixTracks.length
            ? t(
                `${mixTracks.length} треков из вашей библиотеки — без повторов и недавнего`,
                `${mixTracks.length} tracks from your library — no repeats, no recent`,
              )
            : t('Соберите библиотеку: поиск, импорт или лайки — и микс появится', 'Build your library: search, import or like tracks to unlock mixes')}
        </div>
        {mixTracks.length >= 2 ? (
          <div className="hero__stack" aria-hidden>
            {mixTracks.slice(0, 2).map((track) => (
              <Cover key={track.id} url={track.artworkUrl} label={track.artist || track.title} />
            ))}
          </div>
        ) : null}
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
              <div className="card__hint">{t('плейлист, файл или текст', 'playlist, file or text')}</div>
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
