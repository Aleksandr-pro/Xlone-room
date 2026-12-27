import { useEffect, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { core, exportFile, isNative, onNativeEvent, openUrl, pickFile, platformInfo, storageWrite, toast } from '../lib/platform';
import { allTracks, updateSettings, useApp, restoreLibrary } from '../lib/store';
import { formatLongDuration, trackCountLabel } from '../lib/format';
import { Icon, Sheet, Toggle, gradientFor } from '../ui/kit';
import { CatalogPanel } from '../ui/CatalogPanel';

export function SettingsScreen() {
  const t = useT();
  const app = useApp();
  const settings = app.library.settings;
  const tracks = allTracks(app);
  const [about, setAbout] = useState(false);
  const [coreInfo, setCoreInfo] = useState<string>('');
  const shell = platformInfo();
  // «Восстановить»: файл выбирается системным диалогом, содержимое приходит событием.
  const restorePending = useRef(false);
  useEffect(
    () =>
      onNativeEvent('filePicked', (payload) => {
        if (!restorePending.current) return;
        restorePending.current = false;
        try {
          const file = JSON.parse(payload);
          const count = restoreLibrary(String(file?.content ?? ''));
          toast(
            count
              ? t(`Восстановлено треков: ${count}`, `Restored tracks: ${count}`)
              : t('Это не резервная копия XLMusic', 'This is not an XLMusic backup'),
          );
        } catch {
          toast(t('Не удалось прочитать файл', 'Could not read the file'));
        }
      }),
    [t],
  );

  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);

  return (
    <div>
      <h1 className="h1">{t('Настройки', 'Settings')}</h1>
      <div className="muted small" style={{ marginBottom: 16 }}>
        {t('Всё хранится на телефоне. Без аккаунтов и подписок.', 'Everything stays on your phone. No accounts, no subscriptions.')}
      </div>

      <div className="section__head">
        <h2 className="h2">{t('Язык и вид', 'Language and look')}</h2>
      </div>
      <div className="card">
        <div className="switch">
          <div>
            <div className="switch__label">{t('Язык интерфейса', 'Interface language')}</div>
            <div className="switch__hint">Русский / English</div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {(['ru', 'en'] as const).map((locale) => (
              <button
                key={locale}
                className={`chip ${settings.locale === locale ? 'chip--active' : ''}`}
                onClick={() => updateSettings({ locale })}
              >
                {locale.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="switch">
          <div>
            <div className="switch__label">{t('Экономия трафика', 'Data saver')}</div>
            <div className="switch__hint">{t('меньше картинок в списках', 'fewer artwork images')}</div>
          </div>
          <Toggle value={settings.dataSaver} onChange={(value) => updateSettings({ dataSaver: value })} />
        </div>
      </div>

      <CatalogPanel />

      <div className="section__head" style={{ marginTop: 22 }}>
        <h2 className="h2">{t('Виджеты на главный экран', 'Home screen widgets')}</h2>
      </div>
      <div className="card">
        <div className="row" style={{ gap: 12, marginBottom: 10 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 13,
              background: gradientFor('widget'),
              color: '#0b0b0b',
              display: 'grid',
              placeItems: 'center',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,.45)',
            }}
          >
            <Icon name="widget" size={18} />
          </div>
          <div className="list-item__text">
            <div className="list-item__title">{t('Три виджета XLMusic', 'Three XLMusic widgets')}</div>
            <div className="list-item__sub">
              {t('«Сейчас играет», «Плейлисты», «Быстрый микс»', 'Now Playing, Playlists, Quick Mix')}
            </div>
          </div>
        </div>
        <div className="muted small" style={{ lineHeight: 1.6 }}>
          {t(
            '1. Долгое нажатие на свободном месте рабочего стола.\n2. «Виджеты» → найдите XLMusic.\n3. Перетащите нужный виджет на экран. Кнопки ⏮ ⏯ ⏭ работают прямо с домашнего экрана.',
            '1. Long-press an empty spot on the home screen.\n2. "Widgets" → find XLMusic.\n3. Drag the widget you want. ⏮ ⏯ ⏭ buttons work right from the home screen.',
          )
            .split('\n')
            .map((line) => (
              <div key={line} style={{ marginBottom: 2 }}>
                {line}
              </div>
            ))}
        </div>
        {!isNative ? (
          <div className="hint-box hint-box--info" style={{ marginTop: 12 }}>
            <Icon name="globe" size={16} />
            <div>{t('Виджеты доступны в установленном APK на Android.', 'Widgets are available in the installed Android APK.')}</div>
          </div>
        ) : null}
      </div>

      <div className="section__head" style={{ marginTop: 22 }}>
        <h2 className="h2">{t('Данные', 'Data')}</h2>
      </div>
      <div className="card">
        <div className="row row--between" style={{ marginBottom: 10 }}>
          <div>
            <div className="switch__label">{t('Библиотека', 'Library')}</div>
            <div className="switch__hint">
              {trackCountLabel(tracks.length)} · {app.library.playlists.length} {t('плейлистов', 'playlists')} · {formatLongDuration(totalMs)}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button
            className="btn btn--ghost"
            style={{ flex: 1 }}
            onClick={() => {
              const payload = JSON.stringify({ ...app.library, version: 1, exportedAt: Date.now() }, null, 2);
              exportFile(`xlmusic-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', payload);
              toast(t('Резервная копия сохранена', 'Backup saved'));
            }}
          >
            <Icon name="download" size={16} /> {t('Бэкап', 'Backup')}
          </button>
          <button
            className="btn btn--ghost"
            style={{ flex: 1 }}
            onClick={() => {
              restorePending.current = true;
              pickFile();
              if (!isNative) {
                restorePending.current = false;
                toast(t('Восстановление доступно в приложении на телефоне', 'Restore works in the Android app'));
              }
            }}
          >
            <Icon name="import" size={16} /> {t('Восстановить', 'Restore')}
          </button>
        </div>
      </div>

      <div className="section__head" style={{ marginTop: 22 }}>
        <h2 className="h2">{t('О приложении', 'About')}</h2>
      </div>
      <div className="card">
        <div className="row row--between">
          <div>
            <div className="switch__label">XLMusic</div>
            <div className="switch__hint">
              {t('версия', 'version')} 1.0.0 · {isNative ? t('нативное ядро Rust', 'native Rust core') : t('веб-превью', 'web preview')}
            </div>
          </div>
          <button
            className="chip"
            onClick={() => {
              const info = core('core.version', {});
              setCoreInfo(JSON.stringify(info));
              setAbout(true);
            }}
          >
            {t('Проверить ядро', 'Test core')}
          </button>
        </div>
        <div className="divider" />
        <div className="switch">
          <div>
            <div className="switch__label">XLMusic {shell.version ? `v${shell.version}` : ''}</div>
            <div className="switch__hint">
              {shell.coreVersion ? `${t('ядро', 'core')} ${shell.coreVersion}` : t('ядро на Rust', 'Rust core')}
              {shell.versionCode ? ` · build ${shell.versionCode}` : ''}
              {shell.device ? ` · ${shell.device}` : ''}
            </div>
          </div>
        </div>
        <div className="divider" />
        <button
          className="list-item"
          onClick={() => openUrl('https://github.com/Aleksandr-pro/Xlone-room/releases')}
          style={{ width: '100%' }}
        >
          <Icon name="globe" size={18} />
          <div className="list-item__text">
            <div className="list-item__title">{t('Обновления APK', 'APK updates')}</div>
            <div className="list-item__sub">github.com/Aleksandr-pro/Xlone-room</div>
          </div>
        </button>
      </div>

      <div className="muted small" style={{ marginTop: 18, lineHeight: 1.6 }}>
        {t(
          'Аудио воспроизводится из открытых каталогов (Audius, Internet Archive) и превью iTunes. Приложение не хранит музыку на серверах — только вашу библиотеку на устройстве.',
          'Audio streams from open catalogues (Audius, Internet Archive) and iTunes previews. The app keeps no music on servers — only your library on the device.',
        )}
      </div>

      <Sheet open={about} title={t('Ядро XLMusic', 'XLMusic core')} onClose={() => setAbout(false)}>
        <div className="muted small" style={{ wordBreak: 'break-all', lineHeight: 1.6 }}>
          {coreInfo || '—'}
        </div>
      </Sheet>
    </div>
  );
}
