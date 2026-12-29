import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { core, exportFile, shareText, toast } from '../lib/platform';
import {
  addToPlaylist,
  createPlaylist,
  allTracks,
  deletePlaylist,
  playTracks,
  removeFromPlaylist,
  setPlaylistTracks,
  smartMixIds,
  updatePlaylist,
  useApp,
} from '../lib/store';
import { formatLongDuration, sourceLabel, trackCountLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { Cover, Empty, Icon, Sheet, TrackRow, gradientFor } from '../ui/kit';

type SortKey = 'title' | 'artist' | 'album' | 'duration' | 'added';

export function PlaylistScreen({ playlistId, onBack }: { playlistId: string; onBack: () => void }) {
  const t = useT();
  const app = useApp();
  const playlist = app.library.playlists.find((item) => item.id === playlistId);
  const [sheet, setSheet] = useState<'sort' | 'export' | 'add' | 'edit' | 'menu' | null>(null);
  const [order, setOrder] = useState<string[]>(playlist?.trackIds ?? []);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [nameDraft, setNameDraft] = useState(playlist?.name ?? '');
  const [descDraft, setDescDraft] = useState(playlist?.description ?? '');
  const [addQuery, setAddQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOrder(playlist?.trackIds ?? []);
  }, [playlist?.trackIds.join(',')]);

  const tracks = useMemo(
    () => order.map((id) => app.library.tracks[id]).filter(Boolean) as Track[],
    [order.join(','), app.library.tracks],
  );

  if (!playlist) {
    return (
      <div>
        <button className="icon-btn" onClick={onBack} aria-label={t('Назад', 'Back')}>
          <Icon name="back" />
        </button>
        <Empty icon="alert" title={t('Плейлист не найден', 'Playlist not found')} text={t('Возможно, он был удалён.', 'It may have been deleted.')} />
      </div>
    );
  }

  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);
  const artistCount = new Set(tracks.map((track) => track.artist)).size;

  const commitOrder = (next: string[]) => {
    setOrder(next);
    setPlaylistTracks(playlistId, next);
  };

  const handleSort = (key: SortKey) => {
    const sorted = core('playlist.sort', { items: tracks, key, descending: false }) as { items?: Track[] };
    commitOrder((sorted?.items ?? tracks).map((track) => track.id));
    setSheet(null);
    toast(t('Отсортировано', 'Sorted'));
  };

  const handleDedupe = () => {
    const result = core('playlist.dedupe', { items: tracks }) as { items?: Track[]; removed?: number };
    commitOrder((result?.items ?? tracks).map((track) => track.id));
    setSheet(null);
    toast(
      result?.removed
        ? t(`Удалено дубликатов: ${result.removed}`, `Duplicates removed: ${result.removed}`)
        : t('Дубликатов не найдено', 'No duplicates found'),
    );
  };

  const handleExport = (format: 'm3u' | 'csv' | 'txt') => {
    const exported = core('playlist.export', { name: playlist.name, items: tracks, format }) as {
      text?: string;
      filename?: string;
      mime?: string;
    };
    if (!exported?.text) return;
    exportFile(exported.filename ?? `${playlist.name}.m3u8`, exported.mime ?? 'text/plain', exported.text);
    setSheet(null);
    toast(t('Файл сохранён в Загрузки', 'File saved to Downloads'));
  };

  const handleMix = () => {
    const seed = tracks[0]?.id;
    const ids = smartMixIds({ seedId: seed, count: Math.min(40, tracks.length + 15) });
    const mixTracks = ids.map((id) => app.library.tracks[id]).filter(Boolean) as Track[];
    if (mixTracks.length) {
      playTracks(mixTracks, 0);
      toast(t('Микс по этому плейлисту', 'Mix from this playlist'));
    }
  };

  const dragIndexRef = useRef<number | null>(null);
  const orderRef = useRef<string[]>(order);
  useEffect(() => {
    orderRef.current = order;
  }, [order.join(',')]);

  const startDrag = (index: number) => (event: React.PointerEvent) => {
    event.preventDefault();
    setDragIndex(index);
    dragIndexRef.current = index;
    const move = (moveEvent: PointerEvent) => {
      const element = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY) as HTMLElement | null;
      const row = element?.closest('[data-track-index]') as HTMLElement | null;
      if (!row) return;
      const target = Number(row.dataset.trackIndex);
      const from = dragIndexRef.current;
      if (from === null || Number.isNaN(target) || target === from) return;
      const next = [...orderRef.current];
      const [moved] = next.splice(from, 1);
      next.splice(Math.max(0, Math.min(next.length, target)), 0, moved);
      orderRef.current = next;
      dragIndexRef.current = target;
      setOrder(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDragIndex(null);
      dragIndexRef.current = null;
      setPlaylistTracks(playlistId, orderRef.current);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const availableToAdd = allTracks(app).filter((track) => !playlist.trackIds.includes(track.id));
  const filteredAvailable = addQuery.trim()
    ? availableToAdd.filter((track) =>
        `${track.artist} ${track.title}`.toLowerCase().includes(addQuery.trim().toLowerCase()),
      )
    : availableToAdd;

  return (
    <div>
      <div className="row row--between" style={{ marginBottom: 8 }}>
        <button className="icon-btn" onClick={onBack} aria-label={t('Назад', 'Back')}>
          <Icon name="back" />
        </button>
        <button className="icon-btn" onClick={() => setSheet('menu')} aria-label={t('Меню', 'Menu')}>
          <Icon name="more" />
        </button>
      </div>

      <div className="playlist-hero">
        <div style={{ position: 'relative' }}>
          <Cover url={playlist.cover} label={playlist.name} className="playlist-hero__cover" radius={18} />
          {playlist.kind === 'imported' ? (
            <span className="badge" style={{ position: 'absolute', left: 8, bottom: 8, background: 'rgba(0,0,0,0.5)' }}>
              {sourceLabel(playlist.source)}
            </span>
          ) : null}
        </div>
        <div className="playlist-hero__info">
          <div className="playlist-hero__name">{playlist.name}</div>
          <div className="playlist-hero__meta">
            {trackCountLabel(tracks.length)} · {formatLongDuration(totalMs)}
            {artistCount ? ` · ${artistCount} ${t('артистов', 'artists')}` : ''}
          </div>
          {playlist.description ? <div className="playlist-hero__meta">{playlist.description}</div> : null}
        </div>
      </div>

      <div className="actions-row">
        <button
          className="chip chip--solid"
          disabled={!tracks.length}
          style={{ opacity: tracks.length ? 1 : 0.5 }}
          onClick={() => tracks.length && playTracks(tracks, 0)}
        >
          <Icon name="play" filled size={15} /> {t('Слушать', 'Play')}
        </button>
        <button
          className="chip"
          disabled={!tracks.length}
          onClick={() => {
            if (!tracks.length) return;
            const shuffled = [...tracks].sort(() => Math.random() - 0.5);
            playTracks(shuffled, 0);
          }}
        >
          <Icon name="shuffle" size={15} /> {t('Перемешать', 'Shuffle')}
        </button>
        <button className="chip" onClick={handleMix} disabled={!tracks.length}>
          <Icon name="sparkles" size={15} /> {t('Микс', 'Mix')}
        </button>
        <button className="chip" onClick={() => setSheet('sort')}>
          <Icon name="sort" size={15} /> {t('Сортировка', 'Sort')}
        </button>
        <button className="chip" onClick={() => setSheet('add')}>
          <Icon name="plus" size={15} /> {t('Добавить', 'Add')}
        </button>
        <button className="chip" onClick={() => setSheet('export')}>
          <Icon name="download" size={15} /> {t('Экспорт', 'Export')}
        </button>
      </div>

      {tracks.length ? (
        <>
          <div className="muted small" style={{ margin: '10px 0 4px' }}>
            {t('Удерживайте ⠿ слева, чтобы менять порядок', 'Hold ⠿ on the left to reorder')}
          </div>
          <div ref={listRef}>
            {tracks.map((track, index) => (
              <div key={track.id} data-track-index={index} className={dragIndex === index ? 'track-row--dragging' : ''}>
                <TrackRow
                  track={track}
                  index={index}
                  active={app.player.track?.id === track.id}
                  playing={app.player.playing && app.player.track?.id === track.id}
                  onPlay={() => playTracks(tracks, index)}
                  liked={app.library.liked.includes(track.id)}
                  onRemove={() => {
                    removeFromPlaylist(playlistId, track.id);
                    toast(t('Трек убран из плейлиста', 'Track removed'));
                  }}
                  dragHandle={
                    <div className="drag-handle" onPointerDown={startDrag(index)}>
                      <Icon name="list" size={16} />
                    </div>
                  }
                />
              </div>
            ))}
          </div>
        </>
      ) : (
        <Empty
          icon="music"
          title={t('Плейлист пустой', 'Playlist is empty')}
          text={t('Добавьте треки из поиска, библиотеки или импортируйте плейлист.', 'Add tracks from search, your library, or import a playlist.')}
          action={
            <button className="btn btn--primary" onClick={() => setSheet('add')}>
              <Icon name="plus" size={16} /> {t('Добавить треки', 'Add tracks')}
            </button>
          }
        />
      )}

      <Sheet open={sheet === 'sort'} title={t('Сортировка', 'Sort')} onClose={() => setSheet(null)}>
        <div className="stack">
          {(
            [
              ['title', t('По названию', 'By title')],
              ['artist', t('По исполнителю', 'By artist')],
              ['album', t('По альбому', 'By album')],
              ['duration', t('По длительности', 'By duration')],
              ['added', t('По дате добавления', 'By date added')],
            ] as Array<[SortKey, string]>
          ).map(([key, label]) => (
            <button key={key} className="list-item" onClick={() => handleSort(key)}>
              <Icon name="sort" size={18} />
              <div className="list-item__text">
                <div className="list-item__title">{label}</div>
              </div>
              <Icon name="back" size={16} style={{ transform: 'rotate(180deg)', opacity: 0.5 }} />
            </button>
          ))}
          <div className="divider" />
          <button className="list-item" onClick={handleDedupe}>
            <Icon name="wand" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">{t('Удалить дубликаты', 'Remove duplicates')}</div>
              <div className="list-item__sub">{t('похожие названия и исполнители', 'similar titles and artists')}</div>
            </div>
          </button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'export'} title={t('Экспорт плейлиста', 'Export playlist')} onClose={() => setSheet(null)}>
        <div className="stack">
          <button className="list-item" onClick={() => handleExport('m3u')}>
            <Icon name="list" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">M3U8</div>
              <div className="list-item__sub">{t('для любых плееров и VLC', 'for any player and VLC')}</div>
            </div>
          </button>
          <button className="list-item" onClick={() => handleExport('csv')}>
            <Icon name="chart" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">CSV</div>
              <div className="list-item__sub">{t('для Excel, Exportify и Soundiiz', 'for Excel, Exportify and Soundiiz')}</div>
            </div>
          </button>
          <button className="list-item" onClick={() => handleExport('txt')}>
            <Icon name="edit" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">TXT</div>
              <div className="list-item__sub">{t('список «Исполнитель — Название»', '"Artist — Title" list')}</div>
            </div>
          </button>
          <button
            className="list-item"
            onClick={() => {
              shareText(tracks.map((track) => `${track.artist} - ${track.title}`).join('\n'));
              setSheet(null);
            }}
          >
            <Icon name="share" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">{t('Поделиться списком', 'Share list')}</div>
            </div>
          </button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'add'} title={t('Добавить треки', 'Add tracks')} onClose={() => setSheet(null)}>
        <input
          className="field"
          placeholder={t('Поиск по библиотеке', 'Search your library')}
          value={addQuery}
          onChange={(event) => setAddQuery(event.target.value)}
          style={{ marginBottom: 12 }}
        />
        {filteredAvailable.length ? (
          <div style={{ maxHeight: '52dvh', overflowY: 'auto' }}>
            {filteredAvailable.slice(0, 120).map((track) => (
              <div
                className="list-item"
                key={track.id}
                onClick={() => {
                  addToPlaylist(playlistId, [track.id]);
                  toast(t('Добавлено', 'Added'));
                }}
              >
                <Cover url={track.artworkUrl} label={track.artist || track.title} size={40} radius={9} />
                <div className="list-item__text">
                  <div className="list-item__title">{track.title}</div>
                  <div className="list-item__sub">{track.artist}</div>
                </div>
                <Icon name="plus" size={18} />
              </div>
            ))}
          </div>
        ) : (
          <div className="muted small" style={{ padding: '10px 0' }}>
            {t('Все треки библиотеки уже в плейлисте. Добавьте новые через поиск.', 'All library tracks are already here. Add new ones via search.')}
          </div>
        )}
      </Sheet>

      <Sheet open={sheet === 'menu'} title={t('Плейлист', 'Playlist')} onClose={() => setSheet(null)}>
        <div className="stack">
          <button
            className="list-item"
            onClick={() => {
              setNameDraft(playlist.name);
              setDescDraft(playlist.description);
              setSheet('edit');
            }}
          >
            <Icon name="edit" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">{t('Переименовать и описать', 'Rename and describe')}</div>
            </div>
          </button>
          <button
            className="list-item"
            onClick={() => {
              const covers = tracks.find((track) => track.artworkUrl)?.artworkUrl ?? '';
              updatePlaylist(playlistId, { cover: playlist.cover ? '' : covers });
              setSheet(null);
              toast(t('Обложка обновлена', 'Cover updated'));
            }}
          >
            <Icon name="refresh" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">{t('Обновить обложку', 'Refresh cover')}</div>
              <div className="list-item__sub">{t('из обложки первого трека', 'from the first track')}</div>
            </div>
          </button>
          <button
            className="list-item"
            onClick={() => {
              createPlaylist(`${playlist.name} · ${t('копия', 'copy')}`, {
                trackIds: playlist.trackIds,
                description: playlist.description,
                cover: playlist.cover,
                kind: playlist.kind as 'manual',
                source: playlist.source,
              });
              toast(t('Копия создана', 'Copy created'));
              setSheet(null);
            }}
          >
            <Icon name="queue" size={18} />
            <div className="list-item__text">
              <div className="list-item__title">{t('Дублировать плейлист', 'Duplicate playlist')}</div>
            </div>
          </button>
          <button
            className="list-item"
            onClick={() => {
              deletePlaylist(playlistId);
              onBack();
            }}
          >
            <Icon name="trash" size={18} />
            <div className="list-item__text">
              <div className="list-item__title" style={{ color: 'var(--danger)' }}>
                {t('Удалить плейлист', 'Delete playlist')}
              </div>
            </div>
          </button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'edit'} title={t('Название и описание', 'Name and description')} onClose={() => setSheet(null)}>
        <div className="stack">
          <input className="field" value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} placeholder={t('Название', 'Name')} />
          <textarea
            className="field field--area"
            value={descDraft}
            onChange={(event) => setDescDraft(event.target.value)}
            placeholder={t('Описание (необязательно)', 'Description (optional)')}
          />
          <button
            className="btn btn--primary btn--block"
            onClick={() => {
              updatePlaylist(playlistId, { name: nameDraft.trim() || playlist.name, description: descDraft });
              setSheet(null);
              toast(t('Сохранено', 'Saved'));
            }}
          >
            {t('Сохранить', 'Save')}
          </button>
        </div>
      </Sheet>

      <div style={{ marginTop: 20 }}>
        <div className="card" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span className="card__glyph">
            <Icon name="sparkles" size={18} />
          </span>
          <div>
            <div style={{ fontWeight: 750, fontSize: 14 }}>{t('Умный микс плейлиста', 'Smart playlist mix')}</div>
            <div className="small" style={{ opacity: 0.85 }}>
              {t('те же артисты, похожие треки, без повторов', 'same artists, similar tracks, no repeats')}
            </div>
          </div>
          <button className="chip chip--solid" style={{ marginLeft: 'auto' }} onClick={handleMix} disabled={!tracks.length}>
            <Icon name="play" filled size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
