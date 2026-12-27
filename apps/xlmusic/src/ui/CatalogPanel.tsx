import { useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import {
  ACTIVE_SOURCES,
  auditPlayback,
  auditReport,
  availableSources,
  networkCheck,
  probeCatalogues,
  shareText,
  sourceHealth,
  toast,
  type PlaybackAudit,
  type ProbeResult,
} from '../lib/platform';
import { updateSettings, useApp } from '../lib/store';
import { Icon, Toggle } from './kit';

/**
 * Каталоги поиска: включение источников и диагностика «кто ответил, кто упал
 * и почему» вместо общего «нет интернета». Ключей в приложении нет: все
 * источники открытые и отдают полные треки.
 */
export function CatalogPanel() {
  const t = useT();
  const app = useApp();
  const settings = app.library.settings;
  const [probe, setProbe] = useState<ProbeResult[] | null>(null);
  const [probing, setProbing] = useState(false);
  const [network, setNetwork] = useState<string>('');
  const [audit, setAudit] = useState<PlaybackAudit | null>(null);
  const [auditing, setAuditing] = useState(false);

  const health = useMemo(() => sourceHealth(), [probe]);

  const toggleSource = (id: string, value: boolean) => {
    const next = value
      ? [...new Set([...settings.providers, id])]
      : settings.providers.filter((item) => item !== id);
    updateSettings({ providers: next.length ? next : [id] });
  };

  const runProbe = async () => {
    setProbing(true);
    setNetwork('');
    try {
      const check = await networkCheck();
      setNetwork(check.online ? t('Сеть доступна', 'Network is up') : `${t('Нет сети', 'No network')}: ${check.detail}`);
      const results = await probeCatalogues(availableSources());
      setProbe(results);
      const live = results.filter((result) => result.ok && result.count > 0).length;
      toast(live ? `${t('Ответили каталогов', 'Catalogues responding')}: ${live}/${results.length}` : t('Ни один каталог не ответил', 'No catalogue responded'));
    } finally {
      setProbing(false);
    }
  };

  const runAudit = async () => {
    setAuditing(true);
    try {
      const result = await auditPlayback();
      if (!result) {
        toast(t('Проверка работает только в приложении', 'This test runs in the app only'));
        return;
      }
      setAudit(result);
      toast(
        result.playable === result.checked
          ? t(`Играют все ${result.checked}`, `All ${result.checked} play`)
          : t(`Играют ${result.playable} из ${result.checked}`, `${result.playable} of ${result.checked} play`),
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Проверка не удалась', 'Test failed'));
    } finally {
      setAuditing(false);
    }
  };

  return (
    <>
      <div className="section__head" style={{ marginTop: 22 }}>
        <h2 className="h2">{t('Каталоги поиска', 'Search catalogues')}</h2>
      </div>
      <div className="muted small" style={{ marginBottom: 10 }}>
        {t(
          'Все источники открытые: ключи не нужны, превью нет — играют только полные треки. SoundCloud и SeFon идут первыми, Audius и Archive подключаются, если те не ответили.',
          'Every source is open: no keys, no previews — only full tracks play. SoundCloud and SeFon go first, Audius and Archive step in when they do not answer.',
        )}
      </div>
      <div className="card">
        {ACTIVE_SOURCES.map((source) => {
          const state = health[source.id];
          return (
            <div className="switch" key={source.id}>
              <div>
                <div className="switch__label">{source.label}</div>
                <div className="switch__hint">
                  {source.note}
                  {state ? (
                    <span className={`health ${state.ok ? 'health--ok' : 'health--bad'}`}>
                      {state.ok ? t('отвечает', 'responding') : t('не отвечает', 'down')}
                    </span>
                  ) : null}
                </div>
              </div>
              <Toggle value={settings.providers.includes(source.id)} onChange={(value) => toggleSource(source.id, value)} />
            </div>
          );
        })}
      </div>

      <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button className="btn btn--ghost" onClick={runProbe} disabled={probing}>
          <Icon name={probing ? 'refresh' : 'signal'} size={15} />
          {probing ? t('Проверяю…', 'Checking…') : t('Проверить каталоги', 'Test catalogues')}
        </button>
        {network ? <span className="muted small">{network}</span> : null}
      </div>

      <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button className="btn btn--ghost" onClick={runAudit} disabled={auditing}>
          <Icon name={auditing ? 'refresh' : 'play'} size={15} />
          {auditing ? t('Проверяю треки…', 'Testing tracks…') : t('Проверить воспроизведение', 'Test playback')}
        </button>
        {audit ? (
          <button className="btn btn--ghost" onClick={() => shareText(auditReport(audit))}>
            <Icon name="share" size={15} />
            {t('Отчёт', 'Report')}
          </button>
        ) : null}
      </div>

      {audit ? (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="probe-row">
            <span
              className={`probe-dot ${audit.playable === audit.checked ? 'probe-dot--ok' : 'probe-dot--bad'}`}
            />
            <div className="probe-text">
              <div className="probe-title">
                {t('Играют', 'Playable')} {audit.playable} / {audit.checked}
                <span className="muted small">
                  {' · '}
                  {t('запрос', 'query')} «{audit.query}» · {t('в выдаче', 'found')} {audit.found}
                </span>
              </div>
              {audit.sources.map((item) => (
                <div className="probe-hint" key={item.id}>
                  {item.id}: {item.error}
                </div>
              ))}
            </div>
          </div>
          {audit.rows
            .filter((row) => !row.ok)
            .slice(0, 8)
            .map((row) => (
              <div className="probe-row" key={row.id}>
                <span className="probe-dot probe-dot--bad" />
                <div className="probe-text">
                  <div className="probe-title">
                    {row.artist ? `${row.artist} — ` : ''}
                    {row.title}
                    <span className="muted small"> · {row.source}</span>
                  </div>
                  <div className="probe-hint">{row.error || t('нет потока', 'no stream')}</div>
                </div>
              </div>
            ))}
        </div>
      ) : null}

      {probe?.length ? (
        <div className="card" style={{ marginTop: 12 }}>
          {probe.map((result) => (
            <div className="probe-row" key={result.id}>
              <span className={`probe-dot ${result.ok && result.count > 0 ? 'probe-dot--ok' : 'probe-dot--bad'}`} />
              <div className="probe-text">
                <div className="probe-title">
                  {ACTIVE_SOURCES.find((source) => source.id === result.id)?.label ?? result.id}
                  <span className="muted small">
                    {result.ok ? ` · ${result.count} ${t('результатов', 'results')} · ${result.ms} ms` : ` · ${result.error ?? 'ошибка'}`}
                  </span>
                </div>
                {result.ok && !result.count ? (
                  <div className="probe-hint">{t('Отвечает, но по этому запросу пусто', 'Responds, but nothing for this query')}</div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
