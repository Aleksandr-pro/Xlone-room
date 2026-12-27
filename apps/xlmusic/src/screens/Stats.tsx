import { useEffect, useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import { formatListened, dayLabel } from '../lib/format';
import {
  listeningStats,
  resetListeningStats,
  toast,
  type ListeningStats,
  type StatsArtist,
  type StatsEntry,
  type StatsPeriod,
} from '../lib/platform';
import { playTracks } from '../lib/store';
import type { Track } from '../lib/types';
import { Cover, Empty, Icon, Segmented } from '../ui/kit';

type PeriodKey = 'day' | 'week' | 'month' | 'year';

const PERIOD_LABEL: Record<PeriodKey, [string, string]> = {
  day: ['дня', 'day'],
  week: ['недели', 'week'],
  month: ['месяца', 'month'],
  year: ['года', 'year'],
};

/** Трек из статистики → трек для плеера: id и источник восстанавливаем. */
function toTrack(entry: StatsEntry): Track {
  return {
    id: entry.id,
    source: entry.id.startsWith('sefon') ? 'sefon' : 'local',
    sourceId: entry.id.replace(/^sefon-/, ''),
    title: entry.title,
    artist: entry.artist,
    album: '',
    durationMs: entry.durationMs,
    artworkUrl: entry.art,
    streamUrl: '',
    preview: false,
    year: 0,
    genre: '',
    addedAt: 0,
    playCount: entry.plays,
  };
}

function RecapCard({
  label,
  entry,
  accent,
  onPlay,
}: {
  label: string;
  entry?: StatsEntry;
  accent: 'gold' | 'amber' | 'graphite' | 'deep';
  onPlay: () => void;
}) {
  const t = useT();
  return (
    <button className={`recap-card recap-card--${accent}`} onClick={onPlay} disabled={!entry}>
      <span className="recap-card__label">{label}</span>
      {entry ? (
        <>
          <span className="recap-card__art">
            <Cover url={entry.art} label={entry.artist || entry.title} size={54} radius={16} />
          </span>
          <span className="recap-card__title">{entry.title}</span>
          <span className="recap-card__artist">{entry.artist}</span>
          <span className="recap-card__time">
            {formatListened(entry.seconds)}
            {entry.plays > 1 ? ` · ${entry.plays} ${t('раз', 'plays')}` : ''}
          </span>
        </>
      ) : (
        <span className="recap-card__empty">{t('Пока пусто', 'Nothing yet')}</span>
      )}
    </button>
  );
}

export function StatsScreen({ onBack }: { onBack: () => void }) {
  const t = useT();
  const [data, setData] = useState<ListeningStats | null>(null);
  const [period, setPeriod] = useState<PeriodKey>('week');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const snapshot = await listeningStats();
    setData(snapshot);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const current: StatsPeriod | null = data ? data[period] : null;

  const topArtists = useMemo<StatsArtist[]>(() => current?.artists ?? [], [current]);
  const topTracks = useMemo<StatsEntry[]>(() => current?.tracks ?? [], [current]);

  const activity = useMemo(() => {
    const days = (data?.days ?? []).slice(-14);
    const max = Math.max(1, ...days.map((day) => day.s));
    return days.map((day) => ({ ...day, ratio: day.s / max }));
  }, [data]);

  const playEntry = (entry: StatsEntry) => {
    // Играем текущий период целиком, начиная с выбранного трека — так «итоги»
    // превращаются в плейлист, а не в одиночную попытку.
    const queue = topTracks.map(toTrack);
    if (!queue.length) return;
    const index = Math.max(0, queue.findIndex((track) => track.id === entry.id));
    playTracks(queue, index);
  };

  const hours = data ? Math.floor(data.totalSeconds / 3600) : 0;

  return (
    <div className="recap">
      <div className="recap__top">
        <button className="icon-btn" onClick={onBack} aria-label={t('Назад', 'Back')}>
          <Icon name="back" size={19} />
        </button>
        <div>
          <div className="recap__eyebrow">{t('Твоя музыка', 'Your music')}</div>
          <h1 className="recap__h1">{t('Итоги', 'Recap')}</h1>
        </div>
        <button className="icon-btn" onClick={() => void load()} aria-label={t('Обновить', 'Refresh')}>
          <Icon name="refresh" size={18} />
        </button>
      </div>

      {loading && !data ? (
        <div className="muted small" style={{ padding: '18px 2px' }}>
          {t('Считаю секунды…', 'Counting seconds…')}
        </div>
      ) : !data ? (
        <Empty
          icon="clock"
          title={t('Итоги копятся в приложении', 'Recap lives in the app')}
          text={t(
            'Секунды считает плеер на телефоне — в браузере их не видно. Поставьте APK и слушайте.',
            'The player counts seconds on the phone — the browser cannot see them. Install the APK.',
          )}
        />
      ) : (
        <>
          <div className="recap__hero">
            <div className="recap__hero-glow" aria-hidden />
            <div className="recap__hero-label">{t('Прослушано всего', 'Listened in total')}</div>
            <div className="recap__hero-value">{formatListened(data.totalSeconds)}</div>
            <div className="recap__hero-sub">
              {t('это', 'that is')} {hours > 0 ? `${hours} ${t('ч', 'h')} ` : ''}
              {t('реального звука, не сумма длительностей', 'of real audio, not the sum of track lengths')}
            </div>
            <div className="recap__hero-row">
              <div>
                <span className="recap__mini-value">{formatListened(data.today)}</span>
                <span className="recap__mini-label">{t('сегодня', 'today')}</span>
              </div>
              <div>
                <span className="recap__mini-value">{formatListened(data.week.seconds)}</span>
                <span className="recap__mini-label">{t('за неделю', 'this week')}</span>
              </div>
              <div>
                <span className="recap__mini-value">{data.trackCount}</span>
                <span className="recap__mini-label">{t('треков', 'tracks')}</span>
              </div>
            </div>
          </div>

          <div className="section__head" style={{ marginTop: 22 }}>
            <h2 className="h2">{t('Песни периода', 'Songs of the period')}</h2>
          </div>
          <div className="recap__grid">
            <RecapCard
              label={t('Песня дня', 'Song of the day')}
              entry={data.day.tracks[0]}
              accent="gold"
              onPlay={() => data.day.tracks[0] && playEntry(data.day.tracks[0])}
            />
            <RecapCard
              label={t('Песня недели', 'Song of the week')}
              entry={data.week.tracks[0]}
              accent="amber"
              onPlay={() => data.week.tracks[0] && playEntry(data.week.tracks[0])}
            />
            <RecapCard
              label={t('Песня месяца', 'Song of the month')}
              entry={data.month.tracks[0]}
              accent="graphite"
              onPlay={() => data.month.tracks[0] && playEntry(data.month.tracks[0])}
            />
            <RecapCard
              label={t('Песня года', 'Song of the year')}
              entry={data.year.tracks[0]}
              accent="deep"
              onPlay={() => data.year.tracks[0] && playEntry(data.year.tracks[0])}
            />
          </div>

          {topArtists.length ? (
            <>
              <div className="section__head" style={{ marginTop: 22 }}>
                <h2 className="h2">{t('Артисты', 'Artists')}</h2>
              </div>
              <div className="recap__artists">
                {topArtists.slice(0, 6).map((artist, index) => (
                  <div className="recap-artist" key={artist.name}>
                    <span className="recap-artist__rank">{index + 1}</span>
                    <Cover url={artist.art} label={artist.name} size={46} radius={14} />
                    <div className="recap-artist__text">
                      <div className="recap-artist__name">{artist.name}</div>
                      <div className="recap-artist__time">{formatListened(artist.seconds)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          <div className="section__head" style={{ marginTop: 22 }}>
            <h2 className="h2">{t('Треки', 'Tracks')}</h2>
          </div>
          <div className="filter-row" style={{ marginBottom: 10 }}>
            <Segmented
              items={[
                { value: 'day', label: t('День', 'Day') },
                { value: 'week', label: t('Неделя', 'Week') },
                { value: 'month', label: t('Месяц', 'Month') },
                { value: 'year', label: t('Год', 'Year') },
              ]}
              value={period}
              onChange={(next) => setPeriod(next as PeriodKey)}
            />
          </div>

          {topTracks.length ? (
            <div className="card">
              {topTracks.map((entry, index) => (
                <button className="rank-row" key={`${entry.id}-${index}`} onClick={() => playEntry(entry)}>
                  <span className={`rank-row__index ${index === 0 ? 'rank-row__index--top' : ''}`}>
                    {index + 1}
                  </span>
                  <Cover url={entry.art} label={entry.artist || entry.title} size={44} radius={12} />
                  <span className="rank-row__text">
                    <span className="rank-row__title">{entry.title}</span>
                    <span className="rank-row__artist">{entry.artist}</span>
                  </span>
                  <span className="rank-row__time">
                    {formatListened(entry.seconds)}
                    <span className="rank-row__plays">
                      {entry.plays} {t('раз', 'plays')}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="muted small" style={{ padding: '10px 2px' }}>
              {t(`За ${PERIOD_LABEL[period][0]} пока ничего`, 'Nothing for this period yet')}
            </div>
          )}

          {activity.length ? (
            <>
              <div className="section__head" style={{ marginTop: 22 }}>
                <h2 className="h2">{t('Активность', 'Activity')}</h2>
              </div>
              <div className="card recap__bars">
                {activity.map((day) => (
                  <div className="recap-bar" key={day.d} title={`${day.d}: ${formatListened(day.s)}`}>
                    <span className="recap-bar__fill" style={{ height: `${Math.max(4, day.ratio * 100)}%` }} />
                    <span className="recap-bar__label">{dayLabel(day.d)}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          <div className="recap__foot">
            <span className="muted small">
              {t(
                'Считаются реально проигранные секунды: пауза и буферизация не в счёт.',
                'Only real playback seconds count: pauses and buffering are excluded.',
              )}
            </span>
            <button
              className="btn btn--ghost"
              onClick={async () => {
                await resetListeningStats();
                toast(t('Статистика сброшена', 'Stats cleared'));
                void load();
              }}
            >
              <Icon name="close" size={14} />
              {t('Сбросить', 'Reset')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
