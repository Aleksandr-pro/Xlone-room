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
import { StatsScreen } from './screens/Stats';
import { SettingsScreen } from './screens/Settings';
import { PlaylistScreen } from './screens/PlaylistScreen';
import { ArtistScreen } from './screens/Artist';
import { SocialStudio } from './screens/SocialStudio';
import { requestSocialVideo, type VideoRequest } from './lib/social-video';

type Tab = 'home' | 'search' | 'library' | 'import' | 'mix' | 'stats';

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
  const [socialRequest,setSocialRequest]=useState<VideoRequest|null>(null);

  const player = app.player;
  const current = player.track;

  // Аппаратная кнопка «Назад» и диплинки из виджетов приходят из Kotlin.
  const closeTopLayer = useCallback((): boolean => {
    if(socialRequest){setSocialRequest(null);return true;}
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
  }, [artistName, queueOpen, addSheet, nowPlaying, settingsOpen, playlistId, socialRequest]);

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

  useEffect(()=>{
    const onSocial=(event:Event)=>{
      if(app.library.settings.socialVideoEnabled!==true)return;
      const detail=(event as CustomEvent<VideoRequest>).detail;
      if(!detail?.track)return;
      setQueueOpen(false);setAddSheet(false);setSocialRequest(detail);
    };
    window.addEventListener('xl:social-video',onSocial);
    return()=>window.removeEventListener('xl:social-video',onSocial);
  },[app.library.settings.socialVideoEnabled]);

  useEffect(() => {
    const offBack = onNativeEvent('back', () => {
      closeTopLayer();
    });
    const offPlaylist = onNativeEvent('openPlaylistName', (name) => {
      const found = app.library.playlists.find((item) => item.id === name) ?? app.library.playlists.find((item) => item.name === name);
      if (found) { setArtistName(null); setNowPlaying(false); setQueueOpen(false); setAddSheet(false); openPlaylist(found.id); }
    });
    const openWidgetTab = (target: 'mix' | 'library') => {
      setArtistName(null); setPlaylistId(null); setSettingsOpen(false); setNowPlaying(false);
      setQueueOpen(false); setAddSheet(false); setTab(target); scrollToTop();
    };
    const offMix = onNativeEvent('openMix', () => openWidgetTab('mix'));
    const offLibrary = onNativeEvent('openLibrary', () => openWidgetTab('library'));
    return () => {
      offBack();
      offPlaylist();
      offMix();
      offLibrary();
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
    <div className={`app ${current ? "app--playing" : ""}`}>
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
            onGoStats={() => {
              setTab('stats');
              scrollToTop();
            }}
            onGoSearch={(query) => {
              setSearchSeed(query ?? '');
              setTab('search');
              scrollToTop();
            }}
            onGoLibrary={() => {
              setTab('library');
              scrollToTop();
            }}
          />
        ) : tab === 'search' ? (
          <SearchScreen initialQuery={searchSeed} onOpenSettings={() => setSettingsOpen(true)} />
        ) : tab === 'library' ? (
          <LibraryScreen onOpenPlaylist={openPlaylist} />
        ) : tab === 'import' ? (
          <ImportScreen onOpenPlaylist={openPlaylist} />
        ) : tab === 'stats' ? (
          <StatsScreen onBack={() => setTab('home')} />
        ) : (
          <MixScreen onOpenPlaylist={openPlaylist} />
        )}
      </div>

      {current ? (
        <div className="mini">
          <button className="mini__open" onClick={() => setNowPlaying(true)} aria-label={t('Открыть плеер', 'Open player')}>
            <Cover url={current.artworkUrl} label={current.artist || current.title} className="mini__cover" radius={12} />
            <span className="mini__text">
              <span className="mini__title">{current.title}</span>
              <span className="mini__artist">
                {current.artist}
                {player.buffering ? ` · ${t('загрузка', 'buffering')}` : ''}
              </span>
            </span>
          </button>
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

      <nav className="nav" aria-label={t('Основная навигация', 'Main navigation')}>
        <div className="nav__brand" aria-hidden="true"><span className="nav__brand-icon"><Icon name="wave" strokeWidth={2} size={24} /></span><span>XLMusic<small>{t('Твоя музыка', 'Your music')}</small></span></div>
        {(
          [
            ['home', 'home', t('Главная', 'Home')],
            ['search', 'search', t('Поиск', 'Search')],
            ['library', 'library', t('Библиотека', 'Library')],
            ['import', 'import', t('Импорт', 'Import')],
            ['mix', 'sparkles', t('Микс', 'Mix')],
            ['stats', 'signal', t('Итоги', 'Recap')],
          ] as Array<[Tab, 'home' | 'search' | 'library' | 'import' | 'sparkles' | 'signal', string]>
        ).map(([id, icon, label]) => (
          <button
            key={id}
            className={`nav__item ${tab === id && !playlistId && !settingsOpen && !artistName ? 'nav__item--active' : ''}`}
            aria-current={tab === id && !playlistId && !settingsOpen && !artistName ? 'page' : undefined}
            title={label}
            onClick={() => {
              setTab(id);
              setPlaylistId(null);
              setArtistName(null);
              setSettingsOpen(false);
              scrollToTop();
            }}
          >
            <span className="nav__glyph"><Icon name={icon} /></span>
            <span className="nav__label">{label}</span>
          </button>
        ))}
      </nav>

      {nowPlaying && current ? (
        <div className="np" role="dialog" aria-label={t('Сейчас играет', 'Now playing')} aria-modal="true">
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

            <div className="np__stage">
            <div className="np__art">
              <Cover
                url={current.artworkUrl}
                label={current.artist || current.title}
                className="np__cover"
              />
            </div>

            <div className="np__details">
            <div className="row row--between np__track" style={{ gap: 12 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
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
                </button>
              </div>
              <button
                className="mini__btn"
                onClick={() => toggleLike(current.id)}
                aria-label={t('В избранное', 'Like')}
                aria-pressed={app.library.liked.includes(current.id)}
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
                aria-pressed={player.shuffle}
              >
                <Icon name="shuffle" />
              </button>
              <button className="np__control" onClick={() => platformPlayer.prev()} aria-label={t('Предыдущий', 'Previous')}>
                <Icon name="prev" size={26} />
              </button>
              <button className="np__play" onClick={() => platformPlayer.toggle()} aria-label={player.playing ? t('Пауза', 'Pause') : t('Играть', 'Play')}>
                <Icon name={player.playing ? 'pause' : 'play'} filled size={28} />
              </button>
              <button className="np__control" onClick={() => platformPlayer.next()} aria-label={t('Следующий', 'Next')}>
                <Icon name="next" size={26} />
              </button>
              <button
                className={`np__control ${player.repeat !== 'off' ? 'np__active' : ''}`}
                onClick={() => playerSetRepeat(player.repeat === 'off' ? 'all' : player.repeat === 'all' ? 'one' : 'off')}
                aria-label={t('Повтор', 'Repeat')}
                aria-pressed={player.repeat !== 'off'}
              >
                <Icon name={player.repeat === 'one' ? 'repeatOne' : 'repeat'} />
              </button>
            </div>

            <div className="np__footer">
              <button className="chip" onClick={() => setQueueOpen(true)}>
                <Icon name="queue" size={15} /> {t('Очередь', 'Queue')} · {player.queueLength}
              </button>
              {app.library.settings.socialVideoEnabled===true&&<button className="chip social-menu-action" onClick={()=>requestSocialVideo(current)}><Icon name="video" size={16}/>{t('Соцвидео','Social video')}</button>}
              <span className="muted small">
                {player.durationMs ? `${formatDuration(player.positionMs)} / ${formatDuration(player.durationMs)}` : ''}
              </span>
            </div>

            {player.error ? <div className="hint-box" style={{ marginTop: 12 }}>{player.error}</div> : null}
            </div>
            </div>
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

      {socialRequest && app.library.settings.socialVideoEnabled===true&&<SocialStudio key={socialRequest.id} request={socialRequest} onClose={()=>setSocialRequest(null)}/>}
      <Toasts />
    </div>
  );
}
