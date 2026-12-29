import { useEffect, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import {
  canReadScreenshots,
  core,
  findCandidates,
  httpGet,
  ocrImage,
  onNativeEvent,
  pickFile,
  pickImage,
  toast,
} from '../lib/platform';
import { rowsFromOcr } from '../lib/ocr-rows';
import { saveImportedPlaylist, useApp } from '../lib/store';
import { sourceLabel } from '../lib/format';
import type { ImportedTrack, MatchRow, ParsedImport, Track } from '../lib/types';
import { Cover, Empty, Icon, Sheet, gradientFor } from '../ui/kit';

type Stage = 'input' | 'ocr' | 'loading' | 'review' | 'saving';

const PLATFORMS = [
  { id: 'spotify', name: 'Spotify', hint: 'Exportify CSV или треклист текстом' },
  { id: 'apple', name: 'Apple Music', hint: 'текст из Команд (Shortcuts)' },
  { id: 'yandex', name: 'Яндекс Музыка', hint: 'скопированный треклист или JSON' },
  { id: 'vk', name: 'VK Музыка', hint: 'список «Исполнитель — Название»' },
  { id: 'deezer', name: 'Deezer', hint: 'ссылка на плейлист читается напрямую' },
  { id: 'youtube', name: 'YouTube Music', hint: 'список треков из описания' },
];

export function ImportScreen({
  onOpenPlaylist,
  initialText = '',
}: {
  onOpenPlaylist: (id: string) => void;
  initialText?: string;
}) {
  const t = useT();
  const app = useApp();
  const [raw, setRaw] = useState(initialText);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [rows, setRows] = useState<MatchRow[]>([]);
  const [stage, setStage] = useState<Stage>('input');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [candidateSheet, setCandidateSheet] = useState<number | null>(null);
  const [playlistName, setPlaylistName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const startParsing = async (input: string, name = '', autoName = '') => {
    const result = core('import.parse', { input, filename: name }) as ParsedImport;
    if (!result) return;
    setParsed(result);
    setPlaylistName(result.name || t('Импортированный плейлист', 'Imported playlist'));

    if (result.mode === 'link') {
      if (result.source === 'deezer' && result.sourceId) {
        setStage('loading');
        setProgress({ done: 0, total: 1 });
        try {
          const body = await httpGet(`https://api.deezer.com/playlist/${result.sourceId}`);
          const payload = JSON.parse(body);
          const imported: ImportedTrack[] = (payload?.tracks?.data ?? []).map((item: any) => ({
            artist: item?.artist?.name ?? '',
            title: item?.title ?? '',
            album: item?.album?.title ?? '',
            durationMs: (item?.duration ?? 0) * 1000,
          }));
          if (!imported.length) throw new Error('empty');
          setPlaylistName(payload?.title ?? result.name);
          await runMatching(imported, 'deezer');
          return;
        } catch {
          toast(t('Deezer не отдал плейлист — вставьте треклист текстом', 'Deezer did not return the playlist — paste the tracklist instead'));
          setStage('input');
          return;
        }
      }
      setStage('input');
      toast(result.notes[0] ?? t('Скопируйте треклист текстом', 'Copy the tracklist as text'));
      return;
    }

    if (!result.tracks.length) {
      toast(t('Треки не нашлись — проверьте текст', 'No tracks found — check the text'));
      setStage('input');
      return;
    }
    await runMatching(result.tracks, result.source, autoName);
  };

  const runMatching = async (imported: ImportedTrack[], source: string, autoName = '') => {
    setStage('loading');
    setSkipped(new Set());
    setProgress({ done: 0, total: imported.length });
    const requests = await findCandidates(imported, app.library.settings.providers, (done, total) =>
      setProgress({ done, total }),
    );
    const matched = core('import.match', { tracks: requests, threshold: 0.58 }) as {
      results?: Array<{ index: number; best: number; score: number; status: 'exact' | 'likely' | 'none' }>;
    };
    const results = matched?.results ?? [];
    const nextRows: MatchRow[] = requests.map((request, index) => {
      const result = results.find((item) => item.index === index);
      const best = result?.best ?? -1;
      return {
        imported: request.imported,
        candidates: request.candidates,
        best,
        score: result?.score ?? 0,
        status: (result?.status ?? 'none') as MatchRow['status'],
      };
    });
    if (source) setParsed((current) => (current ? { ...current, source } : current));
    setRows(nextRows);

    // Скриншот не спрашивает подтверждения: сразу отдаём готовый плейлист.
    if (autoName) {
      const accepted = nextRows
        .filter((row) => row.best >= 0 && row.status !== 'none')
        .map((row) => row.candidates[row.best])
        .filter(Boolean);
      if (accepted.length) {
        const playlist = saveImportedPlaylist(
          `${autoName} · ${accepted.length}`,
          accepted,
          source || 'screenshot',
          '',
        );
        toast(t(`Плейлист готов · ${accepted.length}`, `Playlist ready · ${accepted.length}`));
        setStage('input');
        setParsed(null);
        setRows([]);
        setRaw('');
        setProgress({ done: 0, total: 0 });
        onOpenPlaylist(playlist.id);
        return;
      }
      toast(t('Со скриншота ничего не нашлось — можно поправить текст', 'Nothing matched — you can edit the text'));
    }
    setStage('review');
  };

  /** Скриншот: галерея → OCR на устройстве → поиск в SeFon → готовый плейлист. */
  const startFromScreenshot = async () => {
    setStage('ocr');
    setProgress({ done: 0, total: 0 });
    try {
      const uri = await pickImage();
      const lines = await ocrImage(uri);
      const tracks = rowsFromOcr(lines);
      if (!tracks.length) {
        setStage('input');
        toast(t('На скриншоте не видно названий треков', 'No track titles on the screenshot'));
        return;
      }
      const text = tracks.join('\n');
      setRaw(text);
      setFileName('');
      await startParsing(text, '', t('Из скриншота', 'From screenshot'));
    } catch (error) {
      setStage('input');
      const message = error instanceof Error ? error.message : '';
      toast(
        /[А-Яа-яЁё]/.test(message)
          ? message
          : t('Не удалось прочитать скриншот', 'Could not read the screenshot'),
      );
    }
  };

  useEffect(() => {
    // Файл, выбранный в системном диалоге на телефоне.
    const offFile = onNativeEvent('filePicked', (payload) => {
      try {
        const parsedFile = JSON.parse(payload);
        if (parsedFile?.content) {
          setFileName(String(parsedFile.name ?? 'playlist.txt'));
          setRaw(String(parsedFile.content));
          void startParsing(String(parsedFile.content), String(parsedFile.name ?? ''));
        } else {
          toast(t('Не удалось прочитать файл', 'Could not read the file'));
        }
      } catch {
        toast(t('Не удалось прочитать файл', 'Could not read the file'));
      }
    });
    // «Поделиться» текстом из другого приложения.
    const offShared = onNativeEvent('shared', (payload) => {
      if (payload) {
        setRaw(payload);
        setFileName('');
      }
    });
    return () => {
      offFile();
      offShared();
    };
  }, [t]);

  useEffect(() => {
    if (initialText.trim()) void startParsing(initialText, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const acceptedTracks: Track[] = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row, index }) => row.best >= 0 && !skipped.has(index))
    .map(({ row }) => row.candidates[row.best])
    .filter(Boolean);

  const stats = {
    exact: rows.filter((row, index) => row.status === 'exact' && !skipped.has(index)).length,
    likely: rows.filter((row, index) => row.status === 'likely' && !skipped.has(index)).length,
    none: rows.filter((row, index) => row.status === 'none' || skipped.has(index)).length,
  };

  const handleSave = () => {
    if (!acceptedTracks.length) {
      toast(t('Нет треков для сохранения', 'Nothing to save'));
      return;
    }
    setStage('saving');
    const playlist = saveImportedPlaylist(
      playlistName || t('Импортированный плейлист', 'Imported playlist'),
      acceptedTracks,
      parsed?.source || 'import',
      parsed?.notes.join(' '),
    );
    toast(t('Плейлист создан', 'Playlist created'));
    setStage('input');
    setParsed(null);
    setRows([]);
    setRaw('');
    onOpenPlaylist(playlist.id);
  };

  return (
    <div>
      <h1 className="h1">{t('Перенос музыки', 'Move your music')}</h1>
      <div className="muted small" style={{ marginBottom: 16 }}>
        {t(
          'Скриншот, треклист или CSV — XLMusic найдёт эти треки и сохранит порядок. Транслит, ремастеры и длительность учитываются.',
          'A screenshot, a tracklist or CSV — XLMusic finds those tracks and keeps the order. Transliteration, remasters and duration are accounted for.',
        )}
      </div>

      {stage === 'input' && canReadScreenshots() ? (
        <button className="shot" onClick={() => void startFromScreenshot()}>
          <span className="shot__art" aria-hidden>
            <Icon name="screenshot" size={20} />
          </span>
          <span className="shot__text">
            <span className="shot__title">{t('Импорт со скриншота', 'Import from a screenshot')}</span>
            <span className="shot__sub">
              {t(
                'Покажите экран плейлиста — распознаем названия и соберём готовый плейлист',
                'Show a playlist screen — we read the titles and build the playlist for you',
              )}
            </span>
          </span>
          <Icon name="arrowRight" size={17} />
        </button>
      ) : null}

      {stage === 'input' ? (
        <>
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="row row--between" style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700 }}>{t('Вставьте ссылку или треклист', 'Paste a link or tracklist')}</div>
              <button
                className="icon-btn"
                onClick={() => {
                  const file = pickFile();
                  if (file) {
                    setFileName(file.name);
                    setRaw(file.content);
                    void startParsing(file.content, file.name);
                  } else {
                    fileRef.current?.click();
                  }
                }}
                aria-label={t('Выбрать файл', 'Choose file')}
              >
                <Icon name="import" />
              </button>
            </div>
            <textarea
              className="field field--area"
              style={{ width: '100%' }}
              placeholder={
                'Кино - Группа крови\nNirvana - Smells Like Teen Spirit\n… или https://open.spotify.com/playlist/…\n… или CSV из Exportify / M3U / JSON'
              }
              value={raw}
              onChange={(event) => {
                setRaw(event.target.value);
                setFileName('');
              }}
            />
            {fileName ? <div className="muted small" style={{ marginTop: 6 }}>{fileName}</div> : null}
            <button
              className="btn btn--primary btn--block"
              style={{ marginTop: 12 }}
              disabled={!raw.trim()}
              onClick={() => void startParsing(raw, fileName)}
            >
              <Icon name="wand" size={16} /> {t('Разобрать и подобрать треки', 'Parse and match tracks')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.csv,.json,.m3u,.m3u8,text/plain"
              style={{ display: 'none' }}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const content = await file.text();
                setFileName(file.name);
                setRaw(content);
                void startParsing(content, file.name);
              }}
            />
          </div>

          <div className="section__head">
            <h2 className="h2">{t('Откуда переносим', 'Where from')}</h2>
          </div>
          <div className="grid" style={{ gap: 8 }}>
            {PLATFORMS.map((platform) => (
              <div className="list-item" key={platform.id} style={{ padding: '10px 0' }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 13,
                    background: gradientFor(platform.id),
                    color: '#0b0b0b',
                    display: 'grid',
                    placeItems: 'center',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,.45)',
                  }}
                >
                  <Icon name="globe" size={17} />
                </div>
                <div className="list-item__text">
                  <div className="list-item__title">{platform.name}</div>
                  <div className="list-item__sub">{platform.hint}</div>
                </div>
                <span className={`badge ${platform.id === 'deezer' ? 'badge--exact' : ''}`}>
                  {platform.id === 'deezer' ? t('ссылка', 'link') : t('файл/текст', 'file/text')}
                </span>
              </div>
            ))}
          </div>

          <div className="hint-box hint-box--info" style={{ marginTop: 16 }}>
            <Icon name="sparkles" size={18} />
            <div>
              {t(
                'Совет: в Exportify (exportify.net) нажмите Export у плейлиста Spotify и пришлите CSV сюда — так сохранится точный порядок треков.',
                'Tip: in Exportify (exportify.net) hit Export for a Spotify playlist and send the CSV here — track order is preserved.',
              )}
            </div>
          </div>
        </>
      ) : null}

      {stage === 'ocr' ? (
        <div className="card" style={{ textAlign: 'center', padding: 26 }}>
          <div className="spinner" style={{ margin: '0 auto 14px' }} />
          <div style={{ fontWeight: 700 }}>{t('Читаем скриншот', 'Reading the screenshot')}</div>
          <div className="muted small" style={{ marginTop: 6 }}>
            {t('Распознаём названия треков на устройстве', 'Recognising track titles on this device')}
          </div>
        </div>
      ) : null}

      {stage === 'loading' ? (
        <div className="card" style={{ textAlign: 'center', padding: 26 }}>
          <div className="spinner" style={{ margin: '0 auto 14px' }} />
          <div style={{ fontWeight: 700 }}>{t('Подбираем треки', 'Matching tracks')}</div>
          <div className="muted small" style={{ marginTop: 6 }}>
            {progress.done} / {progress.total}
          </div>
          <div className="progress" style={{ marginTop: 14 }}>
            <div className="progress__track">
              <div
                className="progress__fill"
                style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {stage === 'review' || stage === 'saving' ? (
        <>
          <div className="row" style={{ gap: 8, marginBottom: 12 }}>
            <div className="stat">
              <div className="stat__value" style={{ color: 'var(--success)' }}>
                {stats.exact}
              </div>
              <div className="stat__label">{t('точных', 'exact')}</div>
            </div>
            <div className="stat">
              <div className="stat__value" style={{ color: '#ffd98a' }}>
                {stats.likely}
              </div>
              <div className="stat__label">{t('похожих', 'likely')}</div>
            </div>
            <div className="stat">
              <div className="stat__value" style={{ color: 'var(--danger)' }}>
                {stats.none}
              </div>
              <div className="stat__label">{t('не найдено', 'missing')}</div>
            </div>
          </div>

          <div className="field" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <Icon name="edit" size={16} />
            <input
              style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'inherit', fontSize: 14.5 }}
              value={playlistName}
              onChange={(event) => setPlaylistName(event.target.value)}
              placeholder={t('Название плейлиста', 'Playlist name')}
            />
          </div>

          <div style={{ maxHeight: '46dvh', overflowY: 'auto', marginBottom: 12 }}>
            {rows.map((row, index) => {
              const candidate = row.best >= 0 ? row.candidates[row.best] : null;
              const isSkipped = skipped.has(index);
              return (
                <div
                  className="list-item"
                  key={`${row.imported.artist}-${row.imported.title}-${index}`}
                  style={{ opacity: isSkipped ? 0.45 : 1 }}
                  onClick={() => setCandidateSheet(index)}
                >
                  {candidate ? (
                    <Cover url={candidate.artworkUrl} label={candidate.artist || candidate.title} size={44} radius={10} />
                  ) : (
                    <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(255,255,255,0.06)', display: 'grid', placeItems: 'center' }}>
                      <Icon name="search" size={17} />
                    </div>
                  )}
                  <div className="list-item__text">
                    <div className="list-item__title">{candidate ? candidate.title : row.imported.title}</div>
                    <div className="list-item__sub">
                      {candidate ? candidate.artist : row.imported.artist || t('не найдено', 'not found')}
                      {candidate ? ` · ${sourceLabel(candidate.source)}` : ''}
                    </div>
                    {candidate && candidate.title !== row.imported.title ? (
                      <div className="list-item__sub" style={{ opacity: 0.6 }}>
                        {t('было', 'was')}: {row.imported.artist} — {row.imported.title}
                      </div>
                    ) : null}
                  </div>
                  <button
                    className={`badge ${isSkipped ? 'badge--none' : `badge--${row.status}`}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setSkipped((current) => {
                        const next = new Set(current);
                        if (next.has(index)) next.delete(index);
                        else next.add(index);
                        return next;
                      });
                    }}
                  >
                    {isSkipped ? t('пропуск', 'skip') : row.status === 'exact' ? t('точный', 'exact') : row.status === 'likely' ? t('похожий', 'likely') : t('нет', 'none')}
                  </button>
                </div>
              );
            })}
          </div>

          <button className="btn btn--primary btn--block" onClick={handleSave} disabled={!acceptedTracks.length}>
            <Icon name="check" size={16} /> {t(`Сохранить плейлист · ${acceptedTracks.length}`, `Save playlist · ${acceptedTracks.length}`)}
          </button>
          <button
            className="btn btn--ghost btn--block"
            style={{ marginTop: 8 }}
            onClick={() => {
              setStage('input');
              setRows([]);
            }}
          >
            {t('Начать заново', 'Start over')}
          </button>
        </>
      ) : null}

      {!rows.length && stage === 'input' && parsed?.mode === 'link' ? (
        <div className="card" style={{ marginTop: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>{t('Ссылка распознана', 'Link recognised')}</div>
          <div className="muted small">{parsed.notes[0]}</div>
        </div>
      ) : null}

      <Sheet
        open={candidateSheet !== null}
        title={t('Выберите вариант', 'Choose a match')}
        onClose={() => setCandidateSheet(null)}
      >
        {candidateSheet !== null && rows[candidateSheet] ? (
          <div className="stack">
            <div className="muted small">
              {t('Оригинал', 'Original')}: {rows[candidateSheet].imported.artist} — {rows[candidateSheet].imported.title}
            </div>
            {rows[candidateSheet].candidates.length ? (
              rows[candidateSheet].candidates.map((candidate, candidateIndex) => (
                <div
                  className="list-item"
                  key={candidate.id}
                  onClick={() => {
                    setRows((current) =>
                      current.map((row, index) =>
                        index === candidateSheet
                          ? { ...row, best: candidateIndex, status: 'exact', score: 1 }
                          : row,
                      ),
                    );
                    setSkipped((current) => {
                      const next = new Set(current);
                      next.delete(candidateSheet);
                      return next;
                    });
                    setCandidateSheet(null);
                  }}
                >
                  <Cover url={candidate.artworkUrl} label={candidate.artist || candidate.title} size={44} radius={10} />
                  <div className="list-item__text">
                    <div className="list-item__title">{candidate.title}</div>
                    <div className="list-item__sub">
                      {candidate.artist} · {sourceLabel(candidate.source)}
                      {candidate.preview ? ` · ${t('превью 30 c', '30s preview')}` : ''}
                    </div>
                  </div>
                  {rows[candidateSheet].best === candidateIndex ? <Icon name="check" size={18} /> : null}
                </div>
              ))
            ) : (
              <Empty
                icon="layers"
                title={t('Кандидатов нет', 'No candidates')}
                text={t('Этого трека нет в сети. Можно пропустить его и сохранить остальные.', 'This track is not in open catalogues. Skip it and keep the rest.')}
              />
            )}
          </div>
        ) : null}
      </Sheet>

      {!app.library.settings.providers.length ? (
        <div className="hint-box" style={{ marginTop: 14 }}>
          <Icon name="globe" size={18} />
          <div>{t('Включите источник музыки в настройках.', 'Enable a music source in settings.')}</div>
        </div>
      ) : null}
    </div>
  );
}
