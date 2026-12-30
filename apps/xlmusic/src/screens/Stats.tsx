import { useEffect, useMemo, useState } from 'react';
import { useLocale, useT } from '../lib/i18n';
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
import { shareCard, shareCardBlob, storyTheme, type ShareCardData } from '../lib/share-card';
import { playTracks } from '../lib/store';
import type { Track } from '../lib/types';
import { Cover, Empty, Icon, Segmented, Sheet } from '../ui/kit';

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
  onShare,
}: {
  label: string;
  entry?: StatsEntry;
  accent: 'gold' | 'amber' | 'graphite' | 'deep';
  onPlay: () => void;
  onShare: () => void;
}) {
  const t = useT();
  return (
    <div className={`recap-card recap-card--${accent} ${entry ? '' : 'recap-card--empty'}`}>
      <button className="recap-card__play" onClick={onPlay} disabled={!entry}>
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
              {entry.plays > 1 ? ` · ${entry.plays} ${entry.playsScope === 'lifetime' ? t('зап. всего','total plays') : t('раз', 'plays')}` : ''}
            </span>
          </>
        ) : (
          <span className="recap-card__empty">{t('Пока пусто', 'Nothing yet')}</span>
        )}
      </button>
      {entry ? (
        <button
          className="recap-card__share"
          onClick={onShare}
          aria-label={`${t('Поделиться', 'Share')}: ${label}`}
        >
          <Icon name="share" size={13} />
        </button>
      ) : null}
    </div>
  );
}

/** Exact preview: the very same Blob is handed to the platform share sheet. */
function SharePreview({ card, url, error, onRetry }: { card: ShareCardData; url?: string; error?: boolean; onRetry: () => void }) {
  const t = useT();
  return (
    <div className="share-preview share-preview--poster" aria-busy={!url && !error}>
      <div className="share-preview__frame">
        {url ? (
          <img className="share-preview__image" src={url} alt={`${card.label} — XLMusic`} />
        ) : (
          <div className="share-preview__placeholder">
            {error ? <Icon name="alert" size={30} /> : <span className="spinner" />}
            <span>{error ? t('Не удалось создать постер', 'Could not create poster') : t('Создаём твой постер…', 'Creating your poster…')}</span>
            {error ? <button className="chip" onClick={onRetry}>{t('Повторить', 'Retry')}</button> : null}
          </div>
        )}
      </div>
      <div className="share-preview__meta">
        <span><Icon name="checkCircle" size={14} />{url ? t('Точный предпросмотр', 'Exact preview') : t('Постер для сторис','Story poster')}</span>
        <span>1080 × 1920 · PNG</span>
      </div>
    </div>
  );
}

export function StatsScreen({ onBack }: { onBack: () => void }) {
  const t = useT();
  const locale = useLocale();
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

  const [shareOpen, setShareOpen] = useState(false);
  const [shareKey, setShareKey] = useState('day');
  const [shareBusy, setShareBusy] = useState(false);

  // Отдельная подготовка под соцсети: каждая карточка — готовый кадр 1080×1920.
  const shareTargets = useMemo<Array<{ key: string; hint: string; card: ShareCardData }>>(() => {
    if (!data) return [];
    const target = (
      key: 'day' | 'week' | 'month' | 'year',
      label: string,
      hint: string,
      entry: StatsEntry | undefined,
    ): { key: string; hint: string; card: ShareCardData } => ({
      key,
      hint,
      card: {
        kind: 'track',
        period: key,
        locale,
        label,
        title: entry?.title ?? label,
        artist: entry?.artist ?? '',
        art: entry?.art ?? '',
        durationMs: entry?.durationMs,
        seconds: entry?.seconds ?? 0,
        plays: entry?.plays ?? 0,
        playsScope: entry?.playsScope,
        caption: entry ? `«${entry.title}» — ${entry.artist}. ${t('Слушаю в XLMusic','Listening on XLMusic')}` : t('Слушаю в XLMusic','Listening on XLMusic'),
      },
    });
    const list: Array<{ key: string; hint: string; card: ShareCardData }> = [];
    if (data.day.tracks[0]) list.push(target('day', t('Песня дня', 'Song of the day'), t('сторис · 1080×1920', 'story · 1080×1920'), data.day.tracks[0]));
    if (data.week.tracks[0]) list.push(target('week', t('Песня недели', 'Song of the week'), t('сторис · 1080×1920', 'story · 1080×1920'), data.week.tracks[0]));
    if (data.month.tracks[0]) list.push(target('month', t('Песня месяца', 'Song of the month'), t('сторис · 1080×1920', 'story · 1080×1920'), data.month.tracks[0]));
    if (data.year.tracks[0]) list.push(target('year', t('Песня года', 'Song of the year'), t('сторис · 1080×1920', 'story · 1080×1920'), data.year.tracks[0]));
    if (data.month.artists.length) {
      list.push({
        key: 'artists',
        hint: t('топ-3 артиста месяца', 'top 3 artists of the month'),
        card: {
          kind: 'artists',
          period: 'artists',
          locale,
          label: t('Топ артистов', 'Top artists'),
          seconds: data.month.seconds,
          artists: data.month.artists.slice(0, 3).map((artist) => ({
            name: artist.name,
            seconds: artist.seconds,
            art: artist.art,
          })),
          caption: t('Мои топ-артисты в XLMusic', 'My top artists on XLMusic'),
        },
      });
    }
    list.push({
      key: 'totals',
      hint: t('всего прослушано', 'all listening'),
      card: {
        kind: 'totals',
        period: 'totals',
        locale,
        label: t('Мои итоги','My recap'),
        seconds: data.totalSeconds,
        today: data.today,
        week: data.week.seconds,
        month: data.month.seconds,
        tracks: data.trackCount,
        caption: t('Мои итоги в XLMusic','My recap on XLMusic'),
      },
    });
    return list;
  }, [data, t, locale]);

  const shareSelected = shareTargets.find((item) => item.key === shareKey) ?? shareTargets[0];

  const [prepared, setPrepared] = useState<{ card: ShareCardData; blob: Blob; url: string } | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [previewRetry, setPreviewRetry] = useState(0);
  const activeCard = shareSelected?.card;
  useEffect(() => {
    setPrepared(null);
    setPreviewError(false);
    if (!shareOpen || !activeCard) return;
    let alive = true;
    let url = '';
    void shareCardBlob(activeCard).then((blob) => {
      if (!alive) return;
      url = URL.createObjectURL(blob);
      setPrepared({ card: activeCard, blob, url });
    }).catch(() => { if (alive) setPreviewError(true); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [shareOpen, activeCard, previewRetry]);
  const readyPoster = prepared && prepared.card === activeCard ? prepared : null;

  const openShare = (key: string) => {
    setShareKey(key);
    setShareOpen(true);
  };

  const runShare = async () => {
    if (!shareSelected || !readyPoster || shareBusy) return;
    setShareBusy(true);
    const result = await shareCard(shareSelected.card, readyPoster.blob);
    setShareBusy(false);
    if (!result.ok) return;
    setShareOpen(false);
    toast(
      result.mode === 'native'
        ? t('Карточка готова — выбирайте соцсеть', 'Card ready — pick a network')
        : t('Карточка сохранена в Загрузки', 'Card saved to Downloads'),
    );
  };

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
            <button className="recap__share-btn" onClick={() => openShare(shareKey)}>
              <Icon name="share" size={15} />
              {t('Сделать карточку для соцсетей', 'Make a social card')}
            </button>
          </div>

          <div className="section__head" style={{ marginTop: 22 }}>
            <h2 className="h2">{t('Песни периода', 'Songs of the period')}</h2>
          </div>
          <div className="recap__grid">
            <RecapCard
              label={t('Песня дня', 'Song of the day')}
              entry={data.day.tracks[0]}
              accent="gold"
              onShare={() => openShare('day')}
              onPlay={() => data.day.tracks[0] && playEntry(data.day.tracks[0])}
            />
            <RecapCard
              label={t('Песня недели', 'Song of the week')}
              entry={data.week.tracks[0]}
              accent="amber"
              onShare={() => openShare('week')}
              onPlay={() => data.week.tracks[0] && playEntry(data.week.tracks[0])}
            />
            <RecapCard
              label={t('Песня месяца', 'Song of the month')}
              entry={data.month.tracks[0]}
              accent="graphite"
              onShare={() => openShare('month')}
              onPlay={() => data.month.tracks[0] && playEntry(data.month.tracks[0])}
            />
            <RecapCard
              label={t('Песня года', 'Song of the year')}
              entry={data.year.tracks[0]}
              accent="deep"
              onShare={() => openShare('year')}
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
                      {entry.plays} {entry.playsScope === 'lifetime' ? t('зап. всего','total plays') : t('раз', 'plays')}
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
          <Sheet
            open={shareOpen}
            title={t('Карточка для соцсетей', 'Social card')}
            className="share-story-sheet"
            onClose={() => setShareOpen(false)}
          >
            {shareSelected ? (
              <div className="share-sheet">
                <div className="share-sheet__options" aria-label={t('Выбор постера','Choose poster')}>
                  {shareTargets.map((item) => (
                    <button
                      key={item.key}
                      className={`share-option share-option--${storyTheme(item.card)} ${item.key === shareSelected.key ? 'share-option--on' : ''}`}
                      onClick={() => setShareKey(item.key)}
                      aria-pressed={item.key === shareSelected.key}
                      disabled={shareBusy}
                    >
                      <span className="share-option__dot" />
                      <span className="share-option__text">
                        <span className="share-option__title">{item.card.label}</span>
                        <span className="share-option__hint">{item.key === 'artists' || item.key === 'totals' ? item.hint : t('Постер', 'Poster')}</span>
                      </span>
                      {item.key === shareSelected.key ? <Icon name="check" size={15} /> : null}
                    </button>
                  ))}
                </div>
                <SharePreview card={shareSelected.card} url={readyPoster?.url} error={previewError} onRetry={() => setPreviewRetry((n) => n + 1)} />
                <div className="share-sheet__footer">
                <div className="share-sheet__note">
                  <Icon name="info" size={13} />
                  {t(
                    'Готовый PNG откроется в меню «Поделиться»; на Android 10+ копия сохраняется в Галерее.',
                    'The PNG opens in Share; Android 10+ also saves a Gallery copy.',
                  )}
                </div>
                <button className="btn btn--primary share-sheet__go" onClick={() => void runShare()} disabled={shareBusy || !readyPoster}>
                  <Icon name="share" size={16} />
                  {shareBusy ? t('Сохраняю постер…', 'Saving poster…') : t('Поделиться постером', 'Share poster')}
                </button>
                </div>
              </div>
            ) : null}
          </Sheet>
        </>
      )}
    </div>
  );
}
