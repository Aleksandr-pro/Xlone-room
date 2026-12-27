import { useMemo, useState } from 'react';
import { useT } from '../lib/i18n';
import {
  ACTIVE_SOURCES,
  availableSources,
  canUseKeyedSources,
  connectedKeyedSources,
  networkCheck,
  openUrl,
  probeCatalogues,
  sourceHealth,
  toast,
  type ProbeResult,
} from '../lib/platform';
import { disconnectKeyed, keyedHint, KEYED_SOURCES, saveKeyedConfig } from '../lib/keyed';
import { updateSettings, useApp } from '../lib/store';
import { Icon, Toggle } from './kit';

/**
 * Каталоги поиска: включение источников, свои ключи (Spotify, Яндекс, VK)
 * и диагностика «кто ответил, кто упал и почему» вместо общего «нет интернета».
 */
export function CatalogPanel() {
  const t = useT();
  const app = useApp();
  const settings = app.library.settings;
  const [keyForms, setKeyForms] = useState<Record<string, boolean>>({});
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [probe, setProbe] = useState<ProbeResult[] | null>(null);
  const [probing, setProbing] = useState(false);
  const [network, setNetwork] = useState<string>('');
  const [, setVersion] = useState(0);

  const connected = useMemo(() => connectedKeyedSources(), [keyForms, values]);
  const health = useMemo(() => sourceHealth(), [probe]);

  const toggleSource = (id: string, value: boolean) => {
    const next = value
      ? [...new Set([...settings.providers, id])]
      : settings.providers.filter((item) => item !== id);
    updateSettings({ providers: next.length ? next : [id] });
  };

  const saveKey = (id: 'spotify' | 'yandex' | 'vk') => {
    const source = KEYED_SOURCES.find((item) => item.id === id)!;
    const form = values[id] ?? {};
    const missing = source.fields.filter((field) => !(form[field.key] ?? '').trim());
    if (missing.length) {
      toast(`${t('Заполните', 'Fill in')}: ${missing.map((field) => field.label).join(', ')}`);
      return;
    }
    saveKeyedConfig(id, form);
    toggleSource(id, true);
    setKeyForms((current) => ({ ...current, [id]: false }));
    setVersion((value) => value + 1);
    toast(`${source.label} ${t('подключён', 'connected')}`);
  };

  const dropKey = (id: 'spotify' | 'yandex' | 'vk') => {
    disconnectKeyed(id);
    toggleSource(id, false);
    setVersion((value) => value + 1);
    toast(`${t('Ключ удалён', 'Key removed')}: ${id}`);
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
        <h2 className="h2">{t('Поиск: SoundCloud · SeFon', 'Search: SoundCloud · SeFon')}</h2>
      </div>
      <div className="muted small" style={{ marginBottom: 10 }}>
        {t(
          'Поиск идёт по каталогам, которые отдают полные треки без ключей и подписки. Сервисы по ключу отключены — их настройки сохранены.',
          'Search runs on catalogues that return full tracks with no key and no subscription. Key-based services are switched off, their settings are kept.',
        )}
      </div>
      <div className="card">
        {KEYED_SOURCES.filter((source) => !source.disabled).map((source) => {
          const linked = connected.includes(source.id);
          const open = keyForms[source.id] ?? false;
          return (
            <div key={source.id} className="keyed">
              <div className="keyed__head">
                <div>
                  <div className="switch__label">
                    {source.label}
                    {linked ? <span className="health health--ok">{t('подключено', 'connected')}</span> : null}
                    {!linked && source.guest ? (
                      <span className="health health--ok">{t('ищет без ключа', 'no key needed')}</span>
                    ) : null}
                  </div>
                  <div className="switch__hint">{source.note}</div>
                </div>
                {linked ? (
                  <button className="chip" onClick={() => dropKey(source.id)}>
                    {t('Отключить', 'Disconnect')}
                  </button>
                ) : (
                  <button
                    className="chip chip--active"
                    onClick={() => setKeyForms((current) => ({ ...current, [source.id]: !open }))}
                    disabled={!canUseKeyedSources()}
                  >
                    <Icon name="link" size={13} /> {t('Ключ', 'Key')}
                  </button>
                )}
              </div>

              {open && !linked ? (
                <div className="keyed__form">
                  {source.fields.map((field) => (
                    <label className="key-field" key={field.key}>
                      <span className="key-field__label">{field.label}</span>
                      <input
                        className="key-field__input"
                        type={field.secret ? 'password' : 'text'}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={field.hint}
                        value={values[source.id]?.[field.key] ?? ''}
                        onChange={(event) =>
                          setValues((current) => ({
                            ...current,
                            [source.id]: { ...(current[source.id] ?? {}), [field.key]: event.target.value },
                          }))
                        }
                      />
                    </label>
                  ))}
                  <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <button className="btn btn--primary" onClick={() => saveKey(source.id)}>
                      {t('Подключить', 'Connect')}
                    </button>
                    <button className="btn btn--ghost" onClick={() => openUrl(source.helpUrl)}>
                      <Icon name="external" size={14} /> {t('Где взять ключ', 'Where to get a key')}
                    </button>
                  </div>
                  <div className="muted small" style={{ marginTop: 8 }}>
                    {source.helpText}
                  </div>
                </div>
              ) : null}

              {!linked && !canUseKeyedSources() ? (
                <div className="keyed__note">{t('Доступно в приложении на телефоне', 'Available in the Android app')}</div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="section__head" style={{ marginTop: 22 }}>
        <h2 className="h2">{t('Резервные каталоги', 'Fallback catalogues')}</h2>
      </div>
      <div className="muted small" style={{ marginBottom: 10 }}>
        {t(
          'Включаются сами, только если сервисы не ответили ни одного трека: так поиск не остаётся пустым, но сервисы не подменяются. Полные треки — Audius и Archive, превью 30 c — Deezer и iTunes.',
          'They step in only when the services returned no tracks at all — so search never stays empty, but services are never replaced. Full tracks — Audius and Archive, 30s previews — Deezer and iTunes.',
        )}
      </div>
      <div className="card">
        {ACTIVE_SOURCES.filter((source) => !source.keyed).map((source) => {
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
