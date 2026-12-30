import { afterEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { defaultSettings, type Track } from '../src/lib/types';
import { updateSettings } from '../src/lib/store';
import { TrackRow } from '../src/ui/kit';
import { SettingsScreen } from '../src/screens/Settings';
import { startSocialExport, shareSocialVideo, copySocialTrack, socialTrackQuery, videoLength, videoLengthLabel, videoQuality, videoHeight, VIDEO_THEMES, videoTheme, visualTrack, type VideoRequest } from '../src/lib/social-video';

const track:Track={id:'fictional-local',source:'local',sourceId:'fixture',title:'Afterglow',artist:'Midnight Archive',album:'',durationMs:181000,artworkUrl:'',streamUrl:'https://example.invalid/not-used.mp3',preview:false,year:2026,genre:'',addedAt:0,playCount:0};
afterEach(()=>{cleanup();delete window.AndroidBridge;updateSettings({socialVideoEnabled:false,socialVideoTheme:'noir',socialVideoLength:15,socialVideoQuality:1080});vi.restoreAllMocks();});
describe('Social Studio',()=>{
  it('is strictly opt-in and normal track rows stay unchanged when disabled',()=>{
    expect(defaultSettings().socialVideoEnabled).toBe(false);
    render(<TrackRow track={track} onPlay={()=>{}}/>);
    expect(screen.queryByRole('button',{name:/Записать соцвидео/})).toBeNull();
  });
  it('settings enables one-tap record from a track without starting playback',()=>{
    const play=vi.fn();const listener=vi.fn();
    window.addEventListener('xl:social-video',listener);
    render(<><SettingsScreen/><TrackRow track={track} onPlay={play}/></>);
    fireEvent.click(screen.getByRole('button',{name:'Включить Social Studio'}));
    const button=screen.getByRole('button',{name:'Записать соцвидео: Afterglow'});
    fireEvent.click(button);
    expect(play).not.toHaveBeenCalled();
    const detail=(listener.mock.calls[0][0] as CustomEvent<VideoRequest>).detail;
    expect(detail.autoRecord).toBe(true);
    expect(detail.track).toEqual({title:'Afterglow',artist:'Midnight Archive',artworkUrl:''});
    expect(detail.track).not.toHaveProperty('streamUrl');
    fireEvent.click(screen.getByRole('button',{name:'Включить Social Studio'}));
    expect(screen.queryByRole('button',{name:/Записать соцвидео/})).toBeNull();
    window.removeEventListener('xl:social-video',listener);
  });
  it('normalizes old or malformed preferences and only exposes visual metadata',()=>{
    expect(VIDEO_THEMES).toHaveLength(8);expect(videoQuality(undefined)).toBe(1080);expect(videoQuality(720)).toBe(720);expect(videoHeight(1080)).toBe(1920);expect(videoTheme('night')).toBe('night');expect(videoTheme('bad')).toBe('noir');expect(videoLength(99)).toBe(15);
    expect(videoTheme('aurora')).toBe('aurora');expect(videoLength(30)).toBe(30);expect(videoLength(240)).toBe(240);expect(videoLengthLabel(240,'ru')).toBe('4 мин');
    expect(Object.keys(visualTrack(track)).sort()).toEqual(['artist','artworkUrl','title']);
  });
  it('passes exact PNG bytes in ordered bounded chunks, with no audio field',async()=>{
    const bytes=new Uint8Array(206321);for(let i=0;i<bytes.length;i++)bytes[i]=i%253;
    const blob=new NodeBlob([bytes],{type:'image/png'}) as unknown as Blob;
    const got:number[]=[];const commands:string[]=[];
    window.AndroidBridge={callAsync(method:string,raw:string,id:string){
      commands.push(method);const o=JSON.parse(raw);
      if(method==='socialVideoStart')expect(o).toEqual({size:bytes.length,theme:'dusk',duration:240,quality:720});
      if(method==='socialVideoChunk'){expect(o.data.length).toBeLessThan(140000);expect(o.index).toBe(commands.filter(x=>x==='socialVideoChunk').length-1);got.push(...Array.from(atob(o.data),x=>x.charCodeAt(0)));}
      queueMicrotask(()=>window.__xlAsync?.(id,JSON.stringify(method==='socialVideoStart'?{ok:true,token:'fixture'}:{ok:true})));
    }} as typeof window.AndroidBridge;
    const onToken=vi.fn();const token=await startSocialExport(blob,'dusk',240,onToken,new AbortController().signal);
    expect(token).toBe('fixture');expect(onToken).toHaveBeenCalledWith('fixture');
    expect(Uint8Array.from(got)).toEqual(bytes);
    expect(commands).toEqual(['socialVideoStart','socialVideoChunk','socialVideoChunk','socialVideoChunk','socialVideoCommit']);
  });
  it('supports Full HD with explicit size, keeps metadata-only export, and settings persist the selection',async()=>{
    render(<SettingsScreen/>);
    fireEvent.click(screen.getByRole('button',{name:'Включить Social Studio'}));
    const night=screen.getByRole('button',{name:'Night Drive'});fireEvent.click(night);expect(night.getAttribute('aria-pressed')).toBe('true');
    const full=screen.getByRole('button',{name:'Full HD 1080p'});fireEvent.click(full);expect(full.getAttribute('aria-pressed')).toBe('true');
    const blob=new NodeBlob([new Uint8Array(1200)],{type:'image/png'}) as unknown as Blob;
    const commands:string[]=[];
    window.AndroidBridge={callAsync(method:string,raw:string,id:string){
      commands.push(method);
      if(method==='socialVideoStart')expect(JSON.parse(raw)).toEqual({size:1200,theme:'night',duration:240,quality:1080});
      queueMicrotask(()=>window.__xlAsync?.(id,JSON.stringify(method==='socialVideoStart'?{ok:true,token:'full-hd'}:{ok:true})));
    }} as typeof window.AndroidBridge;
    await expect(startSocialExport(blob,'night',240,()=>{},new AbortController().signal,1080)).resolves.toBe('full-hd');
    expect(commands).toEqual(['socialVideoStart','socialVideoChunk','socialVideoCommit']);
  });
  it('builds a plain, bounded search phrase with no stream fields',()=>{
    expect(socialTrackQuery({title:'  Afterglow\n Remastered ',artist:' Midnight\t Archive '})).toBe('Afterglow Remastered Midnight Archive');
    expect(socialTrackQuery({title:'',artist:' Тёмный принц '})).toBe('Тёмный принц');
    expect(socialTrackQuery({title:'',artist:''})).toBe('');
    expect(socialTrackQuery({title:'a'.repeat(300),artist:'b'.repeat(300)}).length).toBe(481);
    expect(socialTrackQuery(track)).toBe('Afterglow Midnight Archive');
  });
  it('hands off only the completed video token and title/artist text',async()=>{
    const calls:Array<[string,unknown]>=[];
    window.AndroidBridge={callAsync(method:string,raw:string,id:string){
      calls.push([method,JSON.parse(raw)]);
      queueMicrotask(()=>window.__xlAsync?.(id,JSON.stringify({ok:true,token:'done',phase:'ready',copied:true})));
    }} as typeof window.AndroidBridge;
    await expect(copySocialTrack('done',track)).resolves.toMatchObject({copied:true});
    await expect(shareSocialVideo('done',track)).resolves.toMatchObject({copied:true});
    expect(calls).toEqual([
      ['socialVideoCopyTrack',{token:'done',query:'Afterglow Midnight Archive'}],
      ['socialVideoShare',{token:'done',query:'Afterglow Midnight Archive'}],
    ]);
  });
  it('does not report copying when the native clipboard is unavailable',async()=>{
    window.AndroidBridge={callAsync(_method:string,_raw:string,id:string){
      queueMicrotask(()=>window.__xlAsync?.(id,JSON.stringify({ok:true,phase:'ready',token:'done',copied:false})));
    }} as typeof window.AndroidBridge;
    await expect(shareSocialVideo('done',track)).resolves.toMatchObject({ok:true,copied:false});
  });
  it('rejects nonvisual input before invoking the bridge',async()=>{
    const bridge=vi.fn();window.AndroidBridge={callAsync:bridge} as unknown as typeof window.AndroidBridge;
    const blob=new NodeBlob([new Uint8Array(1000)],{type:'audio/mpeg'}) as unknown as Blob;
    await expect(startSocialExport(blob,'dream',10,()=>{},new AbortController().signal,1080)).rejects.toThrow('Invalid visual atlas');
    expect(bridge).not.toHaveBeenCalled();
  });
  it('cancels a partially transmitted atlas and never commits it',async()=>{
    const blob=new NodeBlob([new Uint8Array(200000)],{type:'image/png'}) as unknown as Blob;
    const commands:string[]=[];const abort=new AbortController();
    window.AndroidBridge={callAsync(method:string,_raw:string,id:string){
      commands.push(method);
      if(method==='socialVideoChunk')abort.abort();
      queueMicrotask(()=>window.__xlAsync?.(id,JSON.stringify(method==='socialVideoStart'?{ok:true,token:'aborted'}:{ok:true})));
    }} as typeof window.AndroidBridge;
    await expect(startSocialExport(blob,'noir',15,()=>{},abort.signal)).rejects.toThrow('cancelled');
    expect(commands).toEqual(['socialVideoStart','socialVideoChunk','socialVideoCancel']);
  });
});
