import { useMemo, useState } from 'react';
import { Button } from '@openuidev/react-ui/Button';
import { Card } from '@openuidev/react-ui/Card';
import { Chips } from '@openuidev/react-ui/Chips';
import { Separator } from '@openuidev/react-ui/Separator';
import { Tag } from '@openuidev/react-ui/Tag';
import { useT } from '../lib/i18n';
import { toast } from '../lib/platform';
import { allTracks, createPlaylist, playTracks, smartMixIds, useApp } from '../lib/store';
import { formatLongDuration, trackCountLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { Cover, Empty, Icon, TrackRow, type IconName } from '../ui/kit';

const MOODS = [
  { id: 'energy', ru: 'Энергия', en: 'Energy', icon: 'bolt' as IconName },
  { id: 'calm', ru: 'Спокойствие', en: 'Calm', icon: 'wave' as IconName },
  { id: 'focus', ru: 'Фокус', en: 'Focus', icon: 'target' as IconName },
  { id: 'night', ru: 'Ночь', en: 'Night', icon: 'moon' as IconName },
  { id: 'workout', ru: 'Тренировка', en: 'Workout', icon: 'flame' as IconName },
  { id: 'russian', ru: 'Русское', en: 'Russian', icon: 'disc' as IconName },
  { id: 'fresh', ru: 'Новинки', en: 'Fresh', icon: 'sparkles' as IconName },
];

export function MixScreen({ onOpenPlaylist }: { onOpenPlaylist: (id: string) => void }) {
  const t = useT();
  const app = useApp();
  const tracks = allTracks(app);
  const [mood, setMood] = useState('energy');
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 100000));
  const [ids, setIds] = useState<string[]>([]);

  const moodTracks = useMemo(() => {
    let pool = tracks;
    if (mood === 'russian') pool = tracks.filter((track) => /[а-яё]/i.test(`${track.artist} ${track.title}`));
    if (mood === 'calm') pool = tracks.filter((track) => !track.preview && track.durationMs > 150000);
    if (mood === 'workout') pool = tracks.filter((track) => track.durationMs > 90000 && track.durationMs < 360000);
    if (!pool.length) pool = tracks;
    return pool;
  }, [tracks, mood, seed]);

  const generate = (nextMood = mood) => {
    if (!moodTracks.length) {
      toast(t('Сначала добавьте треки в библиотеку', 'Add tracks to your library first'));
      return;
    }
    const generated = smartMixIds({ count: Math.min(40, moodTracks.length) });
    setIds(generated);
  };

  const mixTracks = ids.map((id) => app.library.tracks[id]).filter(Boolean) as Track[];
  const totalMs = mixTracks.reduce((sum, track) => sum + track.durationMs, 0);
  const topArtist = useMemo(() => {
    const counts = new Map<string, number>();
    mixTracks.forEach((track) => counts.set(track.artist, (counts.get(track.artist) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';
  }, [mixTracks]);

  const moodMeta = MOODS.find((item) => item.id === mood)!;

  return (
    <div>
      <h1 className="h1">{t('Генеративный микс', 'Generative mix')}</h1>
      <div className="muted small" style={{ marginBottom: 16 }}>
        {t(
          'OpenUI собирает экран микса из компонентов, а Rust-ядро решает, какие треки попадут внутрь: без повторов, без недавнего, с балансом исполнителей.',
          'OpenUI assembles the mix screen from components, while the Rust core decides which tracks get in: no repeats, nothing recent, balanced artists.',
        )}
      </div>

      <div style={{ marginBottom: 14 }}>
        <Chips
          items={MOODS.map((item) => ({ value: item.id, label: `${t(item.ru, item.en)}` }))}
          selected={[mood]}
          type="single"
          onToggle={(value) => {
            if (!value) return;
            setMood(value);
            setIds([]);
            setSeed(Math.floor(Math.random() * 100000));
          }}
        />
      </div>

      <Card variant="card" width="full">
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="genui-title">
              <Icon name={moodMeta.icon} size={14} /> {t('Микс', 'Mix')} · {t(moodMeta.ru, moodMeta.en)}
            </div>
            <div className="small" style={{ opacity: 0.65, marginTop: 4 }}>
              {trackCountLabel(mixTracks.length)} · {formatLongDuration(totalMs)}
            </div>
          </div>
          <Tag variant="info" size="sm" text={t('Rust + OpenUI', 'Rust + OpenUI')} />
        </div>

        <Separator />

        {mixTracks.length ? (
          <>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <Tag variant="neutral" size="sm" text={`${t('Топ-артист', 'Top artist')}: ${topArtist}`} />
              <Tag variant="neutral" size="sm" text={`${t('Источников', 'Sources')}: ${new Set(mixTracks.map((track) => track.source)).size}`} />
              <Tag variant="neutral" size="sm" text={`${t('Сид', 'Seed')}: ${seed}`} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button variant="primary" size="small" onClick={() => playTracks(mixTracks, 0)}>
                {t('Слушать', 'Play')}
              </Button>
              <Button
                variant="secondary"
                size="small"
                onClick={() => {
                  const playlist = createPlaylist(`${t('Микс', 'Mix')} · ${t(moodMeta.ru, moodMeta.en)}`, {
                    trackIds: mixTracks.map((track) => track.id),
                    kind: 'smart',
                    description: t('Сгенерировано ядром XLMusic', 'Generated by the XLMusic core'),
                  });
                  toast(t('Микс сохранён в плейлисты', 'Mix saved to playlists'));
                  onOpenPlaylist(playlist.id);
                }}
              >
                {t('Сохранить', 'Save')}
              </Button>
              <Button
                variant="tertiary"
                size="small"
                onClick={() => {
                  setSeed(Math.floor(Math.random() * 100000));
                  setIds([]);
                  generate();
                }}
              >
                {t('Обновить', 'Refresh')}
              </Button>
            </div>
          </>
        ) : (
          <div style={{ padding: '6px 0' }}>
            <div className="small" style={{ opacity: 0.7, marginBottom: 12 }}>
              {tracks.length
                ? t('Нажмите «Собрать микс», ядро подберёт треки под настроение.', 'Press "Build mix" and the core will pick tracks for the mood.')
                : t('Библиотека пуста: добавьте треки из поиска или импортируйте плейлист.', 'Library is empty: add tracks from search or import a playlist.')}
            </div>
            <Button variant="primary" size="medium" onClick={() => generate()} disabled={!tracks.length}>
              {t('Собрать микс', 'Build mix')}
            </Button>
          </div>
        )}
      </Card>

      {mixTracks.length ? (
        <div style={{ marginTop: 18 }}>
          <div className="section__head">
            <h2 className="h2">{t('Трек-лист микса', 'Mix tracklist')}</h2>
            <span className="muted small">{t('порядок задаёт ядро', 'order set by the core')}</span>
          </div>
          {mixTracks.map((track, index) => (
            <TrackRow
              key={track.id}
              track={track}
              index={index}
              active={app.player.track?.id === track.id}
              playing={app.player.playing && app.player.track?.id === track.id}
              onPlay={() => playTracks(mixTracks, index)}
              liked={app.library.liked.includes(track.id)}
            />
          ))}
        </div>
      ) : (
        <div style={{ marginTop: 18 }}>
          <Empty
            icon="wand"
            title={t('Микс появится здесь', 'Your mix will appear here')}
            text={t(
              'Ядро учитывает лайки, историю прослушиваний и разнообразие исполнителей — каждый микс уникален.',
              'The core considers likes, listening history and artist diversity — every mix is unique.',
            )}
          />
        </div>
      )}

      <div className="grid grid--2" style={{ marginTop: 18 }}>
        <div className="card">
          <Icon name="heart" size={18} />
          <div style={{ fontWeight: 750, marginTop: 8 }}>{app.library.liked.length}</div>
          <div className="muted small">{t('лайков в основе', 'likes behind it')}</div>
        </div>
        <div className="card">
          <Icon name="clock" size={18} />
          <div style={{ fontWeight: 750, marginTop: 8 }}>{app.library.history.length}</div>
          <div className="muted small">{t('прослушиваний', 'plays recorded')}</div>
        </div>
      </div>
    </div>
  );
}
