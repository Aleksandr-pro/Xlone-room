import { afterEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { humanSeconds, storyDuration, storyTheme, wrapStoryText } from '../src/lib/share-card';
import { listeningStats, shareStoryPng, type ShareCardData } from '../src/lib/platform';

const card: ShareCardData = { kind: 'track', period: 'week', label: 'Song of the week', locale: 'en', title: 'Demo' };

afterEach(() => {
  delete window.AndroidBridge;
  vi.restoreAllMocks();
});

describe('Listening Editions', () => {
  it('formats true time, supports locale and rejects invalid numbers', () => {
    expect(humanSeconds(11734)).toBe('3 ч 15 мин');
    expect(humanSeconds(62, 'en')).toBe('1 min 2 s');
    expect(humanSeconds(-1)).toBe('0 с');
    expect(humanSeconds(Infinity, 'en')).toBe('0 s');
  });
  it('only labels actual track duration when it is known', () => {
    expect(storyDuration(181000)).toBe('3:01');
    expect(storyDuration(3699999)).toBe('61:39');
    expect(storyDuration(undefined)).toBe('');
    expect(storyDuration(-5)).toBe('');
    expect(storyDuration(Infinity)).toBe('');
  });
  it('preserves the meaning of historical lifetime counts and new period counts', async () => {
    const period={seconds:181,artists:[],tracks:[
      {id:'old',title:'Old',artist:'Example',seconds:120,plays:8,playsScope:'lifetime'},
      {id:'new',title:'New',artist:'Example',seconds:61,plays:2,playsScope:'period'},
    ]};
    window.AndroidBridge={callAsync:(_method:string,_raw:string,id:string)=>queueMicrotask(()=>window.__xlAsync?.(id,JSON.stringify({ok:true,day:period,week:period,month:period,year:period})))} as typeof window.AndroidBridge;
    const result=await listeningStats();
    expect(result?.day.tracks.map(x=>[x.plays,x.playsScope])).toEqual([[8,'lifetime'],[2,'period']]);
  });
  it('chooses a distinct theme even for legacy period labels', () => {
    expect(storyTheme(card)).toBe('week');
    expect(storyTheme({ kind: 'track', label: 'Песня месяца' })).toBe('month');
    expect(storyTheme({ kind: 'artists', label: 'Топ артистов' })).toBe('artists');
    expect(storyTheme({ kind: 'totals', label: 'Итоги' })).toBe('totals');
  });
  it('wraps titles and never splits a surrogate pair or exceeds the available rows', () => {
    const ctx = { measureText: (s: string) => ({ width: Array.from(s).length * 10 }) } as CanvasRenderingContext2D;
    const lines = wrapStoryText(ctx, 'Оченьдлинноеназвание🎧 без пробелов и ещё длинный текст', 120, 2);
    expect(lines.length).toBe(2);
    expect(lines.every((row) => ctx.measureText(row).width <= 120)).toBe(true);
    expect(lines[1].endsWith('…')).toBe(true);
  });
  it('sends the prepared PNG exactly in ordered, bounded chunks', async () => {
    const data = new Uint8Array(240_567);
    for (let i=0;i<data.length;i++) data[i]=i%251;
    const blob = new NodeBlob([data],{ type: 'image/png' }) as unknown as Blob;
    const received: number[] = [];
    const calls: string[] = [];
    window.AndroidBridge = { callAsync: (method: string, raw: string, id: string) => {
      const body = JSON.parse(raw); calls.push(method);
      let result: unknown = { ok: true };
      if (method === 'storyPngStart') { expect(body.size).toBe(data.length); result = { ok: true, token: 'fixture-1' }; }
      if (method === 'storyPngChunk') {
        expect(body.token).toBe('fixture-1');
        expect(body.data.length).toBeLessThanOrEqual(140000);
        expect(body.index).toBe(calls.filter(x=>x==='storyPngChunk').length-1);
        received.push(...Array.from(atob(body.data),x=>x.charCodeAt(0)));
      }
      queueMicrotask(() => window.__xlAsync?.(id, JSON.stringify(result)));
    }} as typeof window.AndroidBridge;
    expect(await shareStoryPng(blob, card)).toEqual({ ok: true, path: undefined });
    expect(calls).toEqual(['storyPngStart','storyPngChunk','storyPngChunk','storyPngChunk','storyPngFinish']);
    expect(Uint8Array.from(received)).toEqual(data);
  });
  it('cancels only the partial transfer when a chunk is rejected', async () => {
    const blob = new NodeBlob([new Uint8Array(1200)],{ type: 'image/png' }) as unknown as Blob;
    const calls: string[] = [];
    window.AndroidBridge = { callAsync: (method: string, _raw: string, id: string) => {
      calls.push(method);
      const result = method === 'storyPngStart' ? {ok:true,token:'fixture'} : method==='storyPngChunk' ? {ok:false,error:'chunk failed'} : {ok:true};
      queueMicrotask(() => window.__xlAsync?.(id, JSON.stringify(result)));
    }} as typeof window.AndroidBridge;
    expect(await shareStoryPng(blob, card)).toEqual({ ok:false,error:'chunk failed' });
    expect(calls).toEqual(['storyPngStart','storyPngChunk','storyPngCancel']);
  });
});
