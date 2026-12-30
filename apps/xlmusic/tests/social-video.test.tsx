import { afterEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { defaultSettings, type Track } from '../src/lib/types';
import { updateSettings } from '../src/lib/store';
import { TrackRow } from '../src/ui/kit';
import { SettingsScreen } from '../src/screens/Settings';
import { startSocialExport, videoLength, videoLengthLabel, videoTheme, visualTrack, type VideoRequest } from '../src/lib/social-video';

const track:Track={id:'fictional-local',source:'local',sourceId:'fixture',title:'Afterglow',artist:'Midnight Archive',album:'',durationMs:181000,artworkUrl:'',streamUrl:'https://example.invalid/not-used.mp3',preview:false,year:2026,genre:'',addedAt:0,playCount:0};
afterEach(()=>{cleanup();delete window.AndroidBridge;updateSettings({socialVideoEnabled:false,socialVideoTheme:'noir',socialVideoLength:15});vi.restoreAllMocks();});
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
    expect(videoTheme('bad')).toBe('noir');expect(videoLength(99)).toBe(15);
    expect(videoTheme('aurora')).toBe('aurora');expect(videoLength(30)).toBe(30);expect(videoLength(240)).toBe(240);expect(videoLengthLabel(240,'ru')).toBe('4 мин');
    expect(Object.keys(visualTrack(track)).sort()).toEqual(['artist','artworkUrl','title']);
  });
  it('passes exact PNG bytes in ordered bounded chunks, with no audio field',async()=>{
    const bytes=new Uint8Array(206321);for(let i=0;i<bytes.length;i++)bytes[i]=i%253;
    const blob=new NodeBlob([bytes],{type:'image/png'}) as unknown as Blob;
    const got:number[]=[];const commands:string[]=[];
    window.AndroidBridge={callAsync(method:string,raw:string,id:string){
      commands.push(method);const o=JSON.parse(raw);
      if(method==='socialVideoStart')expect(o).toEqual({size:bytes.length,theme:'dusk',duration:240});
      if(method==='socialVideoChunk'){expect(o.data.length).toBeLessThan(140000);expect(o.index).toBe(commands.filter(x=>x==='socialVideoChunk').length-1);got.push(...Array.from(atob(o.data),x=>x.charCodeAt(0)));}
      queueMicrotask(()=>window.__xlAsync?.(id,JSON.stringify(method==='socialVideoStart'?{ok:true,token:'fixture'}:{ok:true})));
    }} as typeof window.AndroidBridge;
    const onToken=vi.fn();const token=await startSocialExport(blob,'dusk',240,onToken,new AbortController().signal);
    expect(token).toBe('fixture');expect(onToken).toHaveBeenCalledWith('fixture');
    expect(Uint8Array.from(got)).toEqual(bytes);
    expect(commands).toEqual(['socialVideoStart','socialVideoChunk','socialVideoChunk','socialVideoChunk','socialVideoCommit']);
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
