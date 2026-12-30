import { useEffect, useRef } from 'react';
import { useT, useLocale } from '../lib/i18n';
import { exportFile, isNative, onNativeEvent, openUrl, pickFile, platformInfo, pinHomeWidget, storageWrite, toast, type HomeWidgetKind } from '../lib/platform';
import { allTracks, updateSettings, useApp, restoreLibrary } from '../lib/store';
import { formatLongDuration, trackCountLabel } from '../lib/format';
import { Icon, Toggle } from '../ui/kit';
import { requestSocialVideo, SOCIAL_PALETTES, VIDEO_THEMES, VIDEO_QUALITIES, videoQuality, VIDEO_LENGTHS, videoLength, videoLengthLabel, videoTheme } from '../lib/social-video';
import { CatalogPanel } from '../ui/CatalogPanel';

export function SettingsScreen() {
  const t = useT();
  const locale = useLocale();
  const app = useApp();
  const settings = app.library.settings;
  const tracks = allTracks(app);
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

  const widgetCatalog: Array<{kind: HomeWidgetKind; name: string; size: string; desc: string}> = [
    { kind:'studio', name:'Studio', size:'4 × 2', desc:t('Обложка, прогресс и три кнопки','Cover, progress and three controls') },
    { kind:'vinyl', name:'Vinyl', size:'3 × 4', desc:t('Виниловая пластинка и таймкод','Vinyl sleeve and playback time') },
    { kind:'pocket', name:'Pocket', size:'2 × 2', desc:t('Компактный плеер','Compact player') },
    { kind:'pulse', name:'Pulse', size:'4 × 1', desc:t('Узкая полоса управления','Slim playback strip') },
    { kind:'crate', name:'Crate', size:'4 × 3', desc:t('Плейлисты и быстрый микс','Playlists and quick mix') },
  ];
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

      <div className="section__head" style={{marginTop:22}}><h2 className="h2">Social Studio</h2><span className="badge">NEW</span></div>
      <div className="card social-setting">
        <div className="switch">
          <div><div className="switch__label">{t('Режим для соцсетей','Social video mode')}</div><div className="switch__hint">{t('По желанию: кнопка записи видео у каждого трека','Opt in: record video from any track')}</div></div>
          <button className={`toggle ${settings.socialVideoEnabled===true?'toggle--on':''}`} aria-label={t('Включить Social Studio','Enable Social Studio')} aria-pressed={settings.socialVideoEnabled===true} onClick={()=>updateSettings({socialVideoEnabled:settings.socialVideoEnabled!==true})}/>
        </div>
        {settings.socialVideoEnabled===true&&<>
          <div className="muted small">{t('Темы и длительность используются для записи в один тап. MP4 9:16 без звука.','Theme and length are used for one-tap recording. Silent 9:16 MP4.')}</div>
          <div className="social-setting__themes">{VIDEO_THEMES.map(k=><button key={k} aria-pressed={videoTheme(settings.socialVideoTheme)===k} className={`social-setting__theme ${videoTheme(settings.socialVideoTheme)===k?'active':''}`} onClick={()=>updateSettings({socialVideoTheme:k})}><span className={'social-theme__art social-theme__art--'+k}><i/><b/></span>{SOCIAL_PALETTES[k].name}</button>)}</div>
          <div className="social-studio__quality">{VIDEO_QUALITIES.map(q=><button key={q} aria-pressed={videoQuality(settings.socialVideoQuality)===q} className={videoQuality(settings.socialVideoQuality)===q?'active':''} onClick={()=>updateSettings({socialVideoQuality:q})}><b>{q===1080?'Full HD':'HD'}</b><small>{q}p</small></button>)}</div>
          <div className="social-studio__length">{VIDEO_LENGTHS.map(n=><button key={n} aria-pressed={videoLength(settings.socialVideoLength)===n} className={videoLength(settings.socialVideoLength)===n?'active':''} onClick={()=>updateSettings({socialVideoLength:n})}>{videoLengthLabel(n,locale)}</button>)}</div>
          {app.player.track&&<button className="btn btn--ghost" onClick={()=>requestSocialVideo(app.player.track!,false)}><Icon name="video" size={17}/>{t('Открыть для текущего трека','Open for current track')}</button>}
        </>}
      </div>

      <CatalogPanel />

      <div className="section__head" style={{ marginTop: 22 }}>
        <h2 className="h2">{t('Виджеты на главный экран', 'Home screen widgets')}</h2>
      </div>
      <div className="card widget-catalog">
        <div className="widget-catalog__intro">
          <span className="widget-catalog__badge"><Icon name="widget" size={20} /></span>
          <div><div className="list-item__title">Vinyl Noir</div><div className="muted small">{t('Пять нативных виджетов','Five native widgets')}</div></div>
        </div>
        {widgetCatalog.map(item => (
          <div className="widget-catalog__row" key={item.kind}>
            <div className={`widget-catalog__art widget-catalog__art--${item.kind}`} aria-hidden="true"><i /><b /></div>
            <div className="widget-catalog__text">
              <div className="widget-catalog__title">{item.name} <span>{item.size}</span></div>
              <div className="muted small">{item.desc}</div>
            </div>
            <button className="widget-catalog__add" aria-label={t(`Добавить ${item.name}`, `Add ${item.name}`)} onClick={() => {
              if (!pinHomeWidget(item.kind)) toast(t('Долгое нажатие на рабочем столе → Виджеты → XLMusic','Long-press the home screen → Widgets → XLMusic'));
            }}><Icon name="plus" size={18} /></button>
          </div>
        ))}
        <div className="muted small" style={{lineHeight:1.6,marginTop:12}}>
          {t('Нажмите «+» и подтвердите размещение. Если лаунчер не поддерживает добавление из приложения: долгое нажатие на рабочем столе → Виджеты → XLMusic.','Tap + and confirm placement. If your launcher does not support pinning: long-press the home screen → Widgets → XLMusic.')}
        </div>
        {!isNative ? <div className="hint-box hint-box--info" style={{marginTop:12}}><Icon name="globe" size={16}/><div>{t('Виджеты доступны в установленном APK на Android.','Widgets are available in the installed Android APK.')}</div></div> : null}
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
        <div className="switch">
          <div>
            <div className="switch__label">XLMusic{shell.version ? ` ${shell.version}` : ''}</div>
            <div className="switch__hint">
              {isNative ? t('полные треки · без подписок', 'full tracks · no subscriptions') : t('веб-превью', 'web preview')}
              {shell.versionCode ? ` · build ${shell.versionCode}` : ''}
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
          'Музыку играет SeFon — полные треки, без превью. Библиотека, плейлисты и итоги хранятся только на этом телефоне.',
          'Playback comes from SeFon — full tracks, no previews. Library, playlists and recap stay on this phone.',
        )}
      </div>

    </div>
  );
}
