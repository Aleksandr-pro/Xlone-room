import { useCallback, useEffect, useState } from 'react';
import { onNativeEvent, player as platformPlayer } from './lib/platform';
import { playTracks, playerSetRepeat, playerSetShuffle, toggleLike, useApp } from './lib/store';
import { useT } from './lib/i18n';
import { formatDuration } from './lib/format';
import { Cover, Icon, Progress, Sheet, Toasts, TrackRow } from './ui/kit';
import { AddToPlaylistSheet } from './ui/AddToPlaylist';
import { HomeScreen } from './screens/Home';
import { SearchScreen } from './screens/Search';
import { LibraryScreen } from './screens/Library';
import { ImportScreen } from './screens/Import';
import { MixScreen } from './screens/Mix';
import { SettingsScreen } from './screens/Settings';
import { PlaylistScreen } from './screens/PlaylistScreen';
import { ArtistScreen } from './screens/Artist';

type Tab = 'home' | 'search' | 'library' | 'import' | 'mix';

export function App() {
  const app = useApp();
  const t = useT();
  const [tab, setTab] = useState<Tab>('home');
  const [playlistId, setPlaylistId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [nowPlaying, setNowPlaying] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [addSheet, setAddSheet] = useState(false);
  const [searchSeed, setSearchSeed] = useState('');
  const [artistName, setArtistName] = useState<string | null>(null);

  const player = app.player;
  const current = player.track;

  // Аппаратная кнопка «Назад» и диплинки из виджетов приходят из Kotlin.
  const closeTopLayer = useCallback((): boolean => {
    if (artistName) {
      setArtistName(null);
      return true;
    }
    if (queueOpen) {
      setQueueOpen(false);
      return true;
    }
    if (addSheet) {
      setAddSheet(false);
      return true;
    }
    if (nowPlaying) {
      setNowPlaying(false);
      return true;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      return true;
    }
    if (playlistId) {
      setPlaylistId(null);
      return true;
    }
    return false;
  }, [artistName, queueOpen, addSheet, nowPlaying, settingsOpen, playlistId]);

  useEffect(() => {
    (window as unknown as { __xlBack?: () => boolean }).__xlBack = closeTopLayer;
    return () => {
      delete (window as unknown as { __xlBack?: () => boolean }).__xlBack;
    };
  }, [closeTopLayer]);

  // Любая строка трека может открыть каталог исполнителя — событие вместо
  // протаскивания пропсов через полэкрана.
  useEffect(() => {
    const handler = (event: Event) => {
      const name = (event as CustomEvent<string>).detail;
      if (typeof name === 'string' && name.trim()) setArtistName(name.trim());
    };
    window.addEventListener('xl:artist', handler);
    return () => window.removeEventListener('xl:artist', handler);
  }, []);

  useEffect(() => {
    const offBack = onNativeEvent('back', () => {
      closeTopLayer();
    });
    const offPlaylist = onNativeEvent('openPlaylistName', (name) => {
      const found = app.library.playlists.find((item) => item.name === name);
      if (found) openPlaylist(found.id);
    });
    const offMix = onNativeEvent('openMix', () => setTab('mix'));
    return () => {
      offBack();
      offPlaylist();
      offMix();
    };
  }, [closeTopLayer, app.library.playlists]);

  const scrollToTop = () => {
    const element = document.querySelector('.app__scroll') as HTMLElement | null;
    if (!element) return;
    if (typeof element.scrollTo === 'function') element.scrollTo({ top: 0 });
    else element.scrollTop = 0;
  };

  const openPlaylist = (id: string) => {
    setPlaylistId(id);
    setSettingsOpen(false);
    scrollToTop();
  };

  const queueTracks = app.queue.map((id) => app.library.tracks[id]).filter(Boolean);

  return (
    <div className="app">
      <div className="app__scroll">
        {settingsOpen ? (
          <>
            <button className="icon-btn" style={{ marginBottom: 10 }} onClick={() => setSettingsOpen(false)} aria-label={t('Назад', 'Back')}>
              <Icon name="back" />
            </button>
            <SettingsScreen />
          </>
        ) : artistName ? (
          <ArtistScreen
            artist={artistName}
            onBack={() => setArtistName(null)}
            onSearch={(query) => {
              setArtistName(null);
              setSearchSeed(query);
              setTab('search');
              scrollToTop();
            }}
          />
        ) : playlistId ? (
          <PlaylistScreen playlistId={playlistId} onBack={() => setPlaylistId(null)} />
        ) : tab === 'home' ? (
          <HomeScreen
            onOpenPlaylist={openPlaylist}
            onGoImport={() => setTab('import')}
            onGoMix={() => setTab('mix')}
            onGoSettings={() => setSettingsOpen(true)}
            onGoSearch={(query) => {
              setSearchSeed(query ?? '');
              setTab('search');
              scrollToTop();
            }}
          />
        ) : tab === 'search' ? (
          <SearchScreen initialQuery={searchSeed} onOpenSettings={() => setSettingsOpen(true)} />
        ) : tab === 'library' ? (
          <LibraryScreen onOpenPlaylist={openPlaylist} />
        ) : tab === 'import' ? (
          <ImportScreen onOpenPlaylist={openPlaylist} />
        ) : (
          <MixScreen onOpenPlaylist={openPlaylist} />
        )}
      </div>

      {current ? (
        <div className="mini" onClick={() => setNowPlaying(true)}>
          <Cover url={current.artworkUrl} label={current.artist || current.title} className="mini__cover" radius={11} />
          <div className="mini__text">
            <div className="mini__title">{current.title}</div>
            <div className="mini__artist">
              {current.artist}
              {player.buffering ? ` · ${t('загрузка', 'buffering')}` : ''}
            </div>
          </div>
          <button
            className="mini__btn"
            onClick={(event) => {
              event.stopPropagation();
              platformPlayer.prev();
            }}
            aria-label={t('Предыдущий', 'Previous')}
          >
            <Icon name="prev" size={18} />
          </button>
          <button
            className="mini__btn mini__btn--play"
            onClick={(event) => {
              event.stopPropagation();
              platformPlayer.toggle();
            }}
            aria-label={player.playing ? t('Пауза', 'Pause') : t('Играть', 'Play')}
          >
            <Icon name={player.playing ? 'pause' : 'play'} filled size={18} />
          </button>
          <button
            className="mini__btn"
            onClick={(event) => {
              event.stopPropagation();
              platformPlayer.next();
            }}
            aria-label={t('Следующий', 'Next')}
          >
            <Icon name="next" size={18} />
          </button>
          <div className="mini__progress">
            <div
              className="mini__progress-fill"
              style={{ width: `${player.durationMs ? Math.min(100, (player.positionMs / player.durationMs) * 100) : 0}%` }}
            />
          </div>
        </div>
      ) : null}

      <nav className="nav">
        {(
          [
            ['home', 'home', t('Главная', 'Home')],
            ['search', 'search', t('Поиск', 'Search')],
            ['library', 'library', t('Библиотека', 'Library')],
            ['import', 'import', t('Импорт', 'Import')],
            ['mix', 'sparkles', t('Микс', 'Mix')],
          ] as Array<[Tab, 'home' | 'search' | 'library' | 'import' | 'sparkles', string]>
        ).map(([id, icon, label]) => (
          <button
            key={id}
            className={`nav__item ${tab === id && !playlistId && !settingsOpen ? 'nav__item--active' : ''}`}
            onClick={() => {
              setTab(id);
              setPlaylistId(null);
              setArtistName(null);
              setSettingsOpen(false);
              scrollToTop();
            }}
          >
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </nav>

      {nowPlaying && current ? (
        <div className="np">
          <div className="np__bg" style={current.artworkUrl ? { backgroundImage: `url(${current.artworkUrl})` } : undefined} />
          <div className="np__shade" />
          <div className="np__content">
            <div className="np__head">
              <button className="icon-btn" onClick={() => setNowPlaying(false)} aria-label={t('Свернуть', 'Minimise')}>
                <Icon name="back" style={{ transform: 'rotate(-90deg)' }} />
              </button>
              <div className="np__label">{t('Сейчас играет', 'Now playing')}</div>
              <button className="icon-btn" onClick={() => setAddSheet(true)} aria-label={t('В плейлист', 'Add to playlist')}>
                <Icon name="plus" />
              </button>
            </div>

            <div className="np__art">
              <Cover url={current.artworkUrl} label={current.artist || current.title} />
            </div>

            <div className="row row--between" style={{ gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div className="np__title">{current.title}</div>
                <button
                  className="np__artist np__artist--link"
                  onClick={() => {
                    if (!current.artist.trim()) return;
                    setNowPlaying(false);
                    setArtistName(current.artist.trim());
                  }}
                >
                  {current.artist}
                  {current.preview ? ` · ${t('превью 30 c', '30s preview')}` : ''}
                </button>
                {player.preview ? (
                  <div className="np__hint">
                    {current.source === 'yandex'
                      ? t(
                          'Сервис отдал 30 секунд: полный трек требует Я.Плюс, а VK-ключ играет целиком и бесплатно',
                          'The service sent 30 seconds: a full track needs Yandex Plus, while a VK key plays in full for free',
                        )
                      : t('Играет 30-секундное превью', 'Playing a 30-second preview')}
                  </div>
                ) : null}
              </div>
              <button
                className="mini__btn"
                onClick={() => toggleLike(current.id)}
                aria-label={t('В избранное', 'Like')}
                style={{ color: app.library.liked.includes(current.id) ? 'var(--accent-2)' : 'var(--text)' }}
              >
                <Icon name={app.library.liked.includes(current.id) ? 'heartFilled' : 'heart'} filled={app.library.liked.includes(current.id)} size={19} />
              </button>
            </div>

            <Progress positionMs={player.positionMs} durationMs={player.durationMs} onSeek={(ms) => platformPlayer.seek(ms)} />

            <div className="np__controls">
              <button
                className={`np__control ${player.shuffle ? 'np__active' : ''}`}
                onClick={() => playerSetShuffle(!player.shuffle)}
                aria-label={t('Перемешать', 'Shuffle')}
              >
                <Icon name="shuffle" />
              </button>
              <button className="np__control" onClick={() => platformPlayer.prev()} aria-label={t('Предыдущий', 'Previous')}>
                <Icon name="prev" size={26} />
              </button>
              <button className="np__play" onClick={() => platformPlayer.toggle()} aria-label={player.playing ? 'Pause' : 'Play'}>
                <Icon name={player.playing ? 'pause' : 'play'} filled size={28} />
              </button>
              <button className="np__control" onClick={() => platformPlayer.next()} aria-label={t('Следующий', 'Next')}>
                <Icon name="next" size={26} />
              </button>
              <button
                className={`np__control ${player.repeat !== 'off' ? 'np__active' : ''}`}
                onClick={() => playerSetRepeat(player.repeat === 'off' ? 'all' : player.repeat === 'all' ? 'one' : 'off')}
                aria-label={t('Повтор', 'Repeat')}
              >
                <Icon name={player.repeat === 'one' ? 'repeatOne' : 'repeat'} />
              </button>
            </div>

            <div className="np__footer">
              <button className="chip" onClick={() => setQueueOpen(true)}>
                <Icon name="queue" size={15} /> {t('Очередь', 'Queue')} · {player.queueLength}
              </button>
              <span className="muted small">
                {player.durationMs ? `${formatDuration(player.positionMs)} / ${formatDuration(player.durationMs)}` : ''}
              </span>
            </div>

            {player.error ? <div className="hint-box" style={{ marginTop: 12 }}>{player.error}</div> : null}
          </div>
        </div>
      ) : null}

      <Sheet open={queueOpen} title={t('Очередь воспроизведения', 'Play queue')} onClose={() => setQueueOpen(false)}>
        <div className="np__queue">
          {queueTracks.length ? (
            queueTracks.map((track, index) => (
              <TrackRow
                key={`${track.id}-${index}`}
                track={track}
                index={index}
                active={player.track?.id === track.id}
                playing={player.playing && player.track?.id === track.id}
                onPlay={() => playTracks(queueTracks, index)}
              />
            ))
          ) : (
            <div className="muted small">{t('Очередь пустая', 'Queue is empty')}</div>
          )}
        </div>
      </Sheet>

      <AddToPlaylistSheet
        track={addSheet ? current : null}
        onClose={() => setAddSheet(false)}
        onOpenPlaylist={(id) => {
          setNowPlaying(false);
          openPlaylist(id);
        }}
      />

      <Toasts />
    </div>
  );
}
