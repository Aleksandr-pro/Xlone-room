import { useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import { toast } from '../lib/platform';
import { allTracks, createPlaylist, playTracks, smartMixIds, useApp } from '../lib/store';
import { formatLongDuration, trackCountLabel } from '../lib/format';
import type { Track } from '../lib/types';
import { Cover, Empty, Icon, Section, TrackRow, type IconName } from '../ui/kit';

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
    setIds(smartMixIds({ count: Math.min(40, moodTracks.length) }));
  };

  const mixTracks = ids.map((id) => app.library.tracks[id]).filter(Boolean) as Track[];
  const totalMs = mixTracks.reduce((sum, track) => sum + track.durationMs, 0);
  const topArtist = useMemo(() => {
    const counts = new Map<string, number>();
    mixTracks.forEach((track) => counts.set(track.artist, (counts.get(track.artist) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }, [mixTracks]);

  const moodMeta = MOODS.find((item) => item.id === mood)!;
  const moodLabel = t(moodMeta.ru, moodMeta.en);

  const saveMix = () => {
    const playlist = createPlaylist(`${t('Микс', 'Mix')} · ${moodLabel}`, {
      trackIds: mixTracks.map((track) => track.id),
      kind: 'smart',
      description: t('Собрано XLMusic под настроение', 'Built by XLMusic for the mood'),
    });
    toast(t('Микс сохранён в плейлисты', 'Mix saved to playlists'));
    onOpenPlaylist(playlist.id);
  };

  return (
    <div>
      <h1 className="h1">{t('Микс', 'Mix')}</h1>
      <div className="muted small" style={{ marginBottom: 14 }}>
        {t(
          'Треки под настроение: без повторов и недавнего, с балансом исполнителей.',
          'Tracks for the mood: no repeats, nothing recent, balanced artists.',
        )}
      </div>

      <div className="chip-row" style={{ marginBottom: 16 }}>
        {MOODS.map((item) => (
          <button
            key={item.id}
            className={`chip ${mood === item.id ? 'chip--active' : ''}`}
            onClick={() => {
              setMood(item.id);
              setIds([]);
              setSeed(Math.floor(Math.random() * 100000));
            }}
          >
            <Icon name={item.icon} size={14} />
            {t(item.ru, item.en)}
          </button>
        ))}
      </div>

      {mixTracks.length ? (
        <div className="mix-hero card">
          <div className="mix-hero__stack" aria-hidden>
            {mixTracks.slice(0, 3).map((track) => (
              <Cover key={track.id} url={track.artworkUrl} label={track.artist || track.title} />
            ))}
          </div>
          <div className="mix-hero__body">
            <div className="mix-hero__kicker">{t('Микс', 'Mix')}</div>
            <div className="mix-hero__title">{moodLabel}</div>
            <div className="mix-hero__meta">
              {trackCountLabel(mixTracks.length)} · {formatLongDuration(totalMs)}
            </div>
            {topArtist ? (
              <div className="mix-hero__tags">
                <span className="badge">{t('чаще всех', 'most of all')}: {topArtist}</span>
              </div>
            ) : null}
          </div>
          <div className="mix-hero__actions">
            <button className="chip chip--solid" onClick={() => playTracks(mixTracks, 0)}>
              <Icon name="play" filled size={14} />
              {t('Слушать', 'Play')}
            </button>
            <button className="chip" onClick={saveMix}>
              <Icon name="plus" size={14} />
              {t('Сохранить', 'Save')}
            </button>
            <button
              className="chip"
              onClick={() => {
                setSeed(Math.floor(Math.random() * 100000));
                setIds([]);
                generate();
              }}
            >
              <Icon name="refresh" size={14} />
              {t('Обновить', 'Refresh')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mix-hero card">
          <div className="mix-hero__stack mix-hero__stack--empty" aria-hidden>
            <span className="mix-hero__glyph">
              <Icon name={moodMeta.icon} size={26} />
            </span>
          </div>
          <div className="mix-hero__body">
            <div className="mix-hero__kicker">{t('Микс', 'Mix')}</div>
            <div className="mix-hero__title">{moodLabel}</div>
            <div className="mix-hero__meta">
              {tracks.length
                ? t('Готов собрать подборку', 'Ready to build a selection')
                : t('Библиотека пуста', 'Library is empty')}
            </div>
          </div>
          <div className="mix-hero__actions">
            <button className="chip chip--solid" onClick={() => generate()} disabled={!tracks.length}>
              <Icon name="wand" size={14} />
              {t('Собрать микс', 'Build mix')}
            </button>
            {!tracks.length ? (
              <span className="mix-hero__hint">
                {t('Добавьте треки из поиска или импортируйте плейлист', 'Add tracks from search or import a playlist')}
              </span>
            ) : null}
          </div>
        </div>
      )}

      {mixTracks.length ? (
        <Section title={t('Трек-лист', 'Tracklist')} action={<span className="section__link">{formatLongDuration(totalMs)}</span>}>
          <div className="card" style={{ padding: 6 }}>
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
        </Section>
      ) : (
        <div style={{ marginTop: 18 }}>
          <Empty
            icon="wand"
            title={t('Микс появится здесь', 'Your mix will appear here')}
            text={t(
              'Учитываются лайки, история прослушиваний и разнообразие исполнителей — каждый микс получается свой.',
              'Likes, listening history and artist diversity are taken into account — every mix turns out different.',
            )}
          />
        </div>
      )}

      <div className="grid grid--2" style={{ marginTop: 16 }}>
        <div className="stat">
          <div className="stat__value">{app.library.liked.length}</div>
          <div className="stat__label">{t('лайков в основе', 'likes behind it')}</div>
        </div>
        <div className="stat">
          <div className="stat__value">{app.library.history.length}</div>
          <div className="stat__label">{t('прослушиваний', 'plays recorded')}</div>
        </div>
      </div>
    </div>
  );
}
