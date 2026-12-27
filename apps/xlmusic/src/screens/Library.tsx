import { useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import { core, toast } from '../lib/platform';
import {
  allTracks,
  createPlaylist,
  likedTracks,
  playMix,
  playTracks,
  recentTracks,
  useApp,
} from '../lib/store';
import { formatLongDuration, timeAgo, trackCountLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { Chip, Cover, Empty, Icon, Section, TrackRow } from '../ui/kit';
import { AddToPlaylistSheet } from '../ui/AddToPlaylist';

type Tab = 'playlists' | 'liked' | 'tracks' | 'history';

const SORTS: Array<{ key: string; label: string }> = [
  { key: 'added', label: 'по дате' },
  { key: 'title', label: 'по названию' },
  { key: 'artist', label: 'по артисту' },
  { key: 'plays', label: 'по прослушиваниям' },
];

export function LibraryScreen({ onOpenPlaylist }: { onOpenPlaylist: (id: string) => void }) {
  const t = useT();
  const app = useApp();
  const [tab, setTab] = useState<Tab>('playlists');
  const [sort, setSort] = useState('added');
  const [sheetTrack, setSheetTrack] = useState<Track | null>(null);

  const tracks = allTracks(app);
  const liked = likedTracks(app);
  const history = recentTracks(60, app);

  const sortedTracks = useMemo(() => {
    const sorted = core('playlist.sort', { items: tracks, key: sort, descending: sort === 'added' || sort === 'plays' }) as { items?: Track[] };
    return sorted?.items ?? tracks;
  }, [tracks, sort]);

  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);

  return (
    <div>
      <div className="topbar">
        <div>
          <h1 className="h1">{t('Библиотека', 'Library')}</h1>
          <div className="muted small">
            {trackCountLabel(tracks.length)} · {formatLongDuration(totalMs)}
          </div>
        </div>
        <button
          className="icon-btn icon-btn--accent"
          onClick={() => {
            const playlist = createPlaylist(t('Новый плейлист', 'New playlist'));
            onOpenPlaylist(playlist.id);
          }}
          aria-label={t('Новый плейлист', 'New playlist')}
        >
          <Icon name="plus" />
        </button>
      </div>

      <div className="tabs" style={{ marginBottom: 16 }}>
        {(
          [
            ['playlists', t('Плейлисты', 'Playlists')],
            ['liked', t('Избранное', 'Liked')],
            ['tracks', t('Треки', 'Tracks')],
            ['history', t('История', 'History')],
          ] as Array<[Tab, string]>
        ).map(([id, label]) => (
          <button key={id} className={`tabs__item ${tab === id ? 'tabs__item--active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'playlists' ? (
        app.library.playlists.length ? (
          <div className="grid grid--2">
            {app.library.playlists.map((playlist) => {
              const items = playlist.trackIds.map((id) => app.library.tracks[id]).filter(Boolean) as Track[];
              const duration = items.reduce((sum, track) => sum + track.durationMs, 0);
              return (
                <div
                  key={playlist.id}
                  className="card"
                  style={{ padding: 10, cursor: 'pointer' }}
                  onClick={() => onOpenPlaylist(playlist.id)}
                >
                  <Cover url={playlist.cover} label={playlist.name} size={undefined} radius={14} className="tile__cover" showPlay={items.length > 0} onPlay={() => items.length && playTracks(items, 0)} />
                  <div className="tile__title">{playlist.name}</div>
                  <div className="tile__sub tile__sub--row">
                    {playlist.kind === 'imported' ? <Icon name="import" size={12} /> : null}
                    <span>
                      {trackCountLabel(playlist.trackIds.length)} · {formatLongDuration(duration)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty
            icon="headphones"
            title={t('Плейлистов пока нет', 'No playlists yet')}
            text={t(
              'Создайте плейлист или перенесите готовый из другой платформы — импорт сохранит порядок треков.',
              'Create a playlist or import one from another platform — track order is preserved.',
            )}
            action={
              <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
                <button className="btn btn--primary" onClick={() => onOpenPlaylist(createPlaylist(t('Мой плейлист', 'My playlist')).id)}>
                  <Icon name="plus" size={16} /> {t('Создать', 'Create')}
                </button>
                {tracks.length ? (
                  <button className="btn btn--ghost" onClick={() => playMix(tracks.map((track) => track.id))}>
                    <Icon name="shuffle" size={16} /> {t('Микс', 'Mix')}
                  </button>
                ) : null}
              </div>
            }
          />
        )
      ) : null}

      {tab === 'liked' ? (
        liked.length ? (
          <>
            <div className="row row--between" style={{ marginBottom: 8 }}>
              <div className="muted small">{liked.length} {t('в избранном', 'liked')}</div>
              <button className="section__link" onClick={() => playTracks(liked, 0)}>
                <Icon name="play" filled size={13} /> {t('Слушать всё', 'Play all')}
              </button>
            </div>
            {liked.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                active={app.player.track?.id === track.id}
                playing={app.player.playing && app.player.track?.id === track.id}
                onPlay={() => playTracks(liked, index)}
                onMore={() => setSheetTrack(track)}
                liked
              />
            ))}
          </>
        ) : (
          <Empty icon="heart" title={t('Избранное пустое', 'Nothing liked yet')} text={t('Нажмите «сердце» у любого трека — он появится здесь.', 'Tap the heart on any track to keep it here.')} />
        )
      ) : null}

      {tab === 'tracks' ? (
        tracks.length ? (
          <>
            <div className="chip-row" style={{ marginBottom: 8 }}>
              {SORTS.map((sortOption) => (
                <Chip key={sortOption.key} active={sort === sortOption.key} onClick={() => setSort(sortOption.key)}>
                  {t(sortOption.label, sortOption.key === 'added' ? 'by date' : sortOption.key === 'title' ? 'by title' : sortOption.key === 'artist' ? 'by artist' : 'by plays')}
                </Chip>
              ))}
              <Chip
                onClick={() => {
                  const result = core('playlist.dedupe', { items: tracks }) as { items?: Track[]; removed?: number };
                  toast(t(`Найдено дубликатов: ${result?.removed ?? 0}`, `Duplicates found: ${result?.removed ?? 0}`));
                }}
              >
                <Icon name="wand" size={14} /> {t('Проверить дубли', 'Find duplicates')}
              </Chip>
            </div>
            {sortedTracks.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                active={app.player.track?.id === track.id}
                playing={app.player.playing && app.player.track?.id === track.id}
                onPlay={() => playTracks(sortedTracks, index)}
                onMore={() => setSheetTrack(track)}
                liked={app.library.liked.includes(track.id)}
              />
            ))}
          </>
        ) : (
          <Empty icon="disc" title={t('Библиотека пустая', 'Library is empty')} text={t('Найдите треки в поиске или импортируйте плейлист.', 'Search for tracks or import a playlist.')} />
        )
      ) : null}

      {tab === 'history' ? (
        history.length ? (
          <>
            <div className="muted small" style={{ marginBottom: 8 }}>
              {t('Последние прослушивания', 'Recent listening')}
            </div>
            {history.map((track, index) => {
              const entry = app.library.history.find((item) => item.trackId === track.id);
              return (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={index}
                  active={app.player.track?.id === track.id}
                  playing={app.player.playing && app.player.track?.id === track.id}
                  onPlay={() => playTracks(history, index)}
                  onMore={() => setSheetTrack(track)}
                  liked={app.library.liked.includes(track.id)}
                  right={<span className="list-item__meta">{entry ? timeAgo(entry.at, app.library.settings.locale) : ''}</span>}
                />
              );
            })}
          </>
        ) : (
          <Empty icon="history" title={t('История пустая', 'No history yet')} text={t('Здесь появятся треки, которые вы слушали.', 'Tracks you play will appear here.')} />
        )
      ) : null}

      {app.library.playlists.length ? (
        <Section title={t('Статистика', 'Statistics')}>
          <div className="row" style={{ gap: 8 }}>
            <div className="stat">
              <div className="stat__value">{tracks.length}</div>
              <div className="stat__label">{t('треков', 'tracks')}</div>
            </div>
            <div className="stat">
              <div className="stat__value">{app.library.playlists.length}</div>
              <div className="stat__label">{t('плейлистов', 'playlists')}</div>
            </div>
            <div className="stat">
              <div className="stat__value">{Math.round(totalMs / 60000)}</div>
              <div className="stat__label">{t('минут', 'minutes')}</div>
            </div>
          </div>
        </Section>
      ) : null}

      <AddToPlaylistSheet track={sheetTrack} onClose={() => setSheetTrack(null)} onOpenPlaylist={onOpenPlaylist} />
    </div>
  );
}
