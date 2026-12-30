import { useState } from 'react';
import { useT } from '../lib/i18n';
import { toast } from '../lib/platform';
import { addToPlaylist, createPlaylist, openInService, useApp } from '../lib/store';
import { trackCountLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { requestSocialVideo } from '../lib/social-video';
import { Icon, Sheet, gradientFor } from './kit';

export function AddToPlaylistSheet({
  track,
  trackIds,
  onClose,
  onOpenPlaylist,
}: {
  track?: Track | null;
  trackIds?: string[];
  onClose: () => void;
  onOpenPlaylist?: (id: string) => void;
}) {
  const t = useT();
  const app = useApp();
  const [name, setName] = useState('');
  const ids = trackIds ?? (track ? [track.id] : []);
  const open = Boolean(track || (trackIds && trackIds.length));

  const handleAdd = (playlistId: string) => {
    const added = addToPlaylist(playlistId, ids);
    toast(added ? t(`Добавлено треков: ${added}`, `Added tracks: ${added}`) : t('Эти треки уже в плейлисте', 'These tracks are already here'));
    onClose();
  };

  const handleCreate = () => {
    const playlist = createPlaylist(name || t('Новый плейлист', 'New playlist'), { trackIds: ids });
    setName('');
    toast(t('Плейлист создан', 'Playlist created'));
    onClose();
    onOpenPlaylist?.(playlist.id);
  };

  return (
    <Sheet open={open} title={t('Добавить в плейлист', 'Add to playlist')} onClose={onClose}>
      {track ? (
        <div className="row" style={{ marginBottom: 14 }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: gradientFor(track.artist || track.title) }} />
          <div className="list-item__text">
            <div className="list-item__title">{track.title}</div>
            <div className="list-item__sub">{track.artist}</div>
          </div>
        </div>
      ) : null}

      {track && app.library.settings.socialVideoEnabled === true ? (
        <button className="btn btn--ghost social-menu-action" style={{marginBottom:12}} onClick={()=>{onClose();requestSocialVideo(track);}}>
          <Icon name="video" size={17}/> {t('Записать соцвидео','Record social video')}
        </button>
      ) : null}
      {track?.externalUrl ? (
        <button
          className="btn btn--ghost"
          style={{ marginBottom: 12 }}
          onClick={() => {
            openInService(track);
            onClose();
          }}
        >
          <Icon name="external" size={14} /> {t('Открыть в сервисе', 'Open in the service')}
        </button>
      ) : null}

      <div className="row" style={{ marginBottom: 12 }}>
        <input
          className="field"
          placeholder={t('Название нового плейлиста', 'New playlist name')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && handleCreate()}
        />
        <button className="icon-btn icon-btn--accent" onClick={handleCreate} aria-label={t('Создать', 'Create')}>
          <Icon name="plus" />
        </button>
      </div>

      <div className="stack">
        {app.library.playlists.length === 0 ? (
          <div className="muted small">{t('Плейлистов пока нет — создайте первый.', 'No playlists yet — create your first one.')}</div>
        ) : (
          app.library.playlists.map((playlist) => (
            <div className="list-item" key={playlist.id} onClick={() => handleAdd(playlist.id)}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: gradientFor(playlist.id) }} />
              <div className="list-item__text">
                <div className="list-item__title">{playlist.name}</div>
                <div className="list-item__sub">{trackCountLabel(playlist.trackIds.length)}</div>
              </div>
              <Icon name="plus" size={18} />
            </div>
          ))
        )}
      </div>
    </Sheet>
  );
}
