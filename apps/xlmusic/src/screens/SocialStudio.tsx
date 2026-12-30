import { useEffect, useRef, useState } from 'react';
import { useLocale, useT } from '../lib/i18n';
import { useApp, updateSettings } from '../lib/store';
import { Icon } from '../ui/kit';
import { atlasBlob, buildVideoAtlas, canExportSocialVideo, cancelSocialExport, copySocialTrack, socialTrackQuery, drawVideoFrame, SOCIAL_PALETTES, shareSocialVideo, socialVideoStatus, startSocialExport, VIDEO_FPS, VIDEO_W, VIDEO_H, VIDEO_QUALITIES, videoQuality, videoHeight, type VideoQuality, VIDEO_THEMES, VIDEO_LENGTHS, videoLength, videoLengthLabel, videoTheme, type SocialJob, type VideoLength, type VideoRequest, type VideoTheme } from '../lib/social-video';

export function SocialStudio({request,onClose}:{request:VideoRequest;onClose:()=>void}) {
  const t=useT(),locale=useLocale(),settings=useApp().library.settings;
  const [theme,setTheme]=useState<VideoTheme>(()=>videoTheme(settings.socialVideoTheme));
  const [duration,setDuration]=useState<VideoLength>(()=>videoLength(settings.socialVideoLength));
  const [quality,setQuality]=useState<VideoQuality>(()=>videoQuality(settings.socialVideoQuality));
  const [atlas,setAtlas]=useState<HTMLCanvasElement|null>(null);
  const [job,setJob]=useState<SocialJob|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [sharing,setSharing]=useState(false);
  const [copied,setCopied]=useState(false);
  const query=socialTrackQuery(request.track);
  const canvas=useRef<HTMLCanvasElement>(null);
  const controller=useRef<AbortController|null>(null);
  const token=useRef('');
  const autoStarted=useRef(false);
  const alive=useRef(true);
  const native=canExportSocialVideo();

  useEffect(()=>{
    let active=true;setAtlas(null);setError('');
    void buildVideoAtlas(request.track,theme,locale,quality).then(a=>{if(active)setAtlas(a);}).catch(e=>{if(active)setError(String(e));});
    return()=>{active=false;};
  },[request.track,theme,locale,quality]);

  useEffect(()=>{
    if(!atlas||!canvas.current)return;
    const c=canvas.current.getContext('2d');if(!c)return;
    let af=0;let last=0;const start=performance.now();
    const tick=(now:number)=>{
      if(now-last>=1000/VIDEO_FPS-.5){last=now;drawVideoFrame(c,atlas,((now-start)/1000)%duration,theme);}
      af=requestAnimationFrame(tick);
    };
    af=requestAnimationFrame(tick);return()=>cancelAnimationFrame(af);
  },[atlas,theme,duration]);

  useEffect(()=>{
    alive.current=true;
    return()=>{
      alive.current=false;
      controller.current?.abort();
      // Only active render jobs are cancelled; a completed gallery file is retained.
      if(token.current)void cancelSocialExport(token.current);
    };
  },[]);

  async function record(){
    if(!atlas||atlas.width!==quality||busy||!native)return;
    const abort=new AbortController();
    controller.current=abort;token.current='';setBusy(true);setCopied(false);setError('');setJob({ok:true,phase:'uploading',progress:0});
    try{
      const png=await atlasBlob(atlas);
      if(abort.signal.aborted)return;
      const id=await startSocialExport(png,theme,duration,id=>{token.current=id;},abort.signal,quality);
      while(!abort.signal.aborted){
        const status=await socialVideoStatus(id);
        if(!alive.current||abort.signal.aborted)break;
        setJob(status);
        if(status.phase==='ready'){token.current='';break;}
        if(status.phase==='error'||status.phase==='cancelled'||!status.ok){setError((status.error||t('Не удалось сохранить ролик','Could not save video'))+(quality===1080?' · '+t('Попробуй HD (720p).','Try HD (720p).'):''));token.current='';break;}
        await new Promise(r=>setTimeout(r,450));
      }
    }catch(e){if(alive.current&&!abort.signal.aborted)setError(e instanceof Error?e.message:String(e));}
    finally{if(alive.current&&!abort.signal.aborted)setBusy(false);}
  }

  useEffect(()=>{
    if(request.autoRecord&&atlas&&native&&!autoStarted.current){autoStarted.current=true;void record();}
  },[atlas,native,request.autoRecord]);

  async function cancel(){
    controller.current?.abort();
    const id=token.current;token.current='';
    if(id)await cancelSocialExport(id);
    if(alive.current){setBusy(false);setJob({ok:true,phase:'cancelled',progress:0});}
  }
  const ready=job?.phase==='ready'&&job.token;
  const selectTheme=(v:VideoTheme)=>{if(busy||v===theme)return;setAtlas(null);setTheme(v);setJob(null);updateSettings({socialVideoTheme:v});};
  const selectLength=(v:VideoLength)=>{if(busy)return;setDuration(v);setJob(null);updateSettings({socialVideoLength:v});};
  async function handoff(share:boolean){
    if(!ready||sharing)return;
    setSharing(true);setError('');setCopied(false);
    try{
      const result=share?await shareSocialVideo(ready,request.track):await copySocialTrack(ready,request.track);
      if(!alive.current)return;
      if(!result.ok){setError(result.error||t('Не удалось выполнить действие','Action failed'));return;}
      if(result.copied===true)setCopied(true);
      else if(query)setError(t('Название не скопировалось. Можно выделить его вручную.','Track search text was not copied. You can select it manually.'));
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:String(e));}
    finally{if(alive.current)setSharing(false);}
  }
  const phase=job?.phase;
  const status=phase==='uploading'?t('Готовим кадры…','Preparing layers…'):phase==='encoding'?t('Записываем видео…','Rendering video…'):phase==='saving'?t('Сохраняем MP4…','Saving MP4…'):t('Готовим ролик…','Preparing video…');
  return <div className="social-studio" role="dialog" aria-modal="true" aria-label="Social Studio">
    <header className="social-studio__header">
      <button className="icon-btn" aria-label={t('Закрыть Social Studio','Close Social Studio')} onClick={onClose}><Icon name="back" size={21}/></button>
      <div className="social-studio__brand"><span className="social-studio__spark">✦</span><div><strong>Social Studio</strong><small>{t('Cinematic Edition','Cinematic Edition')}</small></div></div>
      <span className="social-studio__badge">9:16</span>
    </header>
    <main className="social-studio__body">
      <div className="social-studio__stage">
        <div className="social-studio__preview">
          <canvas ref={canvas} width={VIDEO_W} height={VIDEO_H} aria-label={t('Предпросмотр видеокарточки','Video card preview')} />
          {!atlas&&<div className="social-studio__loading"><span className="spinner"/>{t('Готовим фон…','Preparing background…')}</div>}
          {busy&&<div className="social-studio__record"><span/>REC</div>}
        </div>
        <div className="social-studio__meta"><span>{quality} × {videoHeight(quality)} · 24 FPS</span><span>MP4 · {videoLengthLabel(duration,locale)} · {t('без звука','silent')}</span></div>
      </div>
      <div className="social-studio__controls">
        <div className="social-studio__track">
          <span>{t('ВЫБРАННЫЙ ТРЕК','SELECTED TRACK')}</span>
          <strong>{request.track.title||t('Без названия','Untitled')}</strong>
          <small>{request.track.artist||t('Неизвестный артист','Unknown artist')}</small>
        </div>
        <h3>{t('Оформление','Look')}</h3>
        <div className="social-studio__themes">
          {VIDEO_THEMES.map(k=><button key={k} aria-pressed={theme===k} disabled={busy} className={'social-theme '+(theme===k?'social-theme--on':'')} onClick={()=>selectTheme(k)}>
            <span className={'social-theme__art social-theme__art--'+k}><i/><b/></span>
            <span>{SOCIAL_PALETTES[k].name}</span>
            {theme===k&&<Icon name="check" size={13}/>}
          </button>)}
        </div>
        <h3>{t('Качество','Quality')}</h3>
        <div className="social-studio__quality">{VIDEO_QUALITIES.map(q=><button key={q} disabled={busy} aria-pressed={quality===q} className={quality===q?'active':''} onClick={()=>{if(q===quality)return;setAtlas(null);setQuality(q);setJob(null);updateSettings({socialVideoQuality:q});}}><b>{q===1080?'Full HD':'HD'}</b><small>{q}p · {q===1080?t('детализация','detail'):t('быстрее','faster')}</small></button>)}</div>
        <h3>{t('Длительность','Duration')}</h3>
        <div className="social-studio__length">{VIDEO_LENGTHS.map(n=><button key={n} disabled={busy} aria-pressed={duration===n} className={duration===n?'active':''} onClick={()=>selectLength(n)}>{videoLengthLabel(n,locale)}</button>)}</div>
        {duration>=60&&<div className="muted small">{t('Длинный ролик может занять несколько минут для сохранения.','Long exports may take several minutes to save.')}</div>}
        <div className="social-studio__note"><Icon name="info" size={18}/><span>{t('Звук добавляется в редакторе соцсети. После сохранения мы скопируем название трека по твоему нажатию.','Add sound in the social app’s editor. Once saved, tap to copy the track search text.')}</span></div>
      </div>
    </main>
    <footer className="social-studio__footer">
        {busy?<div className="social-studio__progress" aria-live="polite">
          <div><span>{status}</span><b>{Math.round(job?.progress??0)}%</b></div>
          <progress max={100} value={job?.progress??0}/>
          <button className="btn btn--ghost" onClick={()=>void cancel()}>{t('Отменить запись','Cancel recording')}</button>
        </div>:ready?<div className="social-studio__done" aria-live="polite">
          <div><Icon name="checkCircle" size={22}/><span>{job.savedToGallery?t('Видео сохранено в Галерее','Saved to Gallery'):t('MP4 готов к отправке','MP4 ready to share')}</span></div>
          <section className="social-handoff">
            <div className="social-handoff__heading"><Icon name="music" size={18}/><b>{t('Добавить музыку в соцсети','Add music in the social app')}</b></div>
            {query&&<span className="social-handoff__query" title={query}>{query}</span>}
            <small>{t('Открой TikTok или Reels → «Добавить звук» → вставь название. Выбери доступный трек и настрой его громкость в самом редакторе.','Open TikTok or Reels → add sound → paste the track name. Choose an available track and adjust its volume in the editor.')}</small>
          </section>
          <button className="btn btn--primary social-handoff__share" disabled={sharing} onClick={()=>void handoff(true)}><Icon name="share" size={18}/>{query?t('Скопировать и поделиться','Copy & share'):t('Поделиться видео','Share video')}</button>
          <button className="btn btn--ghost" disabled={sharing||!query} onClick={()=>void handoff(false)}>{copied?<><Icon name="check" size={16}/>{t('Скопировано','Copied')}</>:t('Копировать трек','Copy track')}</button>
          <button className="btn btn--ghost" disabled={sharing} onClick={()=>void record()}>{t('Записать ещё','Record another')}</button>
        </div>:<button className="btn btn--primary social-studio__go" disabled={!atlas||!native} onClick={()=>void record()}><Icon name="video" size={21}/>{t('Записать соцвидео','Record social video')}</button>}
        {!native&&<div className="muted small">{t('Сохранение MP4 доступно в приложении Android.','MP4 export is available in the Android app.')}</div>}
        {error&&<div className="hint-box" role="alert">{error}</div>}
    </footer>

  </div>;
}
