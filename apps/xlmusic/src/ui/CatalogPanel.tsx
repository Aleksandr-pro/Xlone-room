import { useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import {
  ACTIVE_SOURCES,
  availableSources,
  networkCheck,
  probeCatalogues,
  sourceHealth,
  toast,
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
