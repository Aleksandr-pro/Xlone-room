import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/app';
import { addTracks, createPlaylist, getState } from '../src/lib/store';
import { EMPTY_PLAYER, type Track } from '../src/lib/types';
import { Progress, Sheet } from '../src/ui/kit';
import { SettingsScreen } from '../src/screens/Settings';
import { pinHomeWidget, player as platformPlayer } from '../src/lib/platform';

const sample: Track = {
  id: 'audius:demo-1',
  source: 'audius',
  sourceId: 'demo-1',
  title: 'Тестовый трек',
  artist: 'Демо Артист',
  album: 'Demo',
  durationMs: 180000,
  artworkUrl: '',
  streamUrl: 'https://example.com/demo.mp3',
  preview: false,
  year: 2024,
  genre: 'demo',
  addedAt: Date.now(),
  playCount: 0,
};

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline test'))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('оболочка приложения', () => {
  it('рендерит главный экран и навигацию', async () => {
    render(<App />);
    expect(await screen.findByText('XLMusic', { selector: '.brand-title' })).toBeTruthy();
    expect(screen.getAllByText('Поиск').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Импорт').length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByText('Быстрый микс')).toBeTruthy());
  });

  it('переключается на поиск и показывает подсказки', async () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Поиск' }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Трек, исполнитель/)).toBeTruthy());
  });

  it('открывает поиск с новой главной и отмечает активную вкладку', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Открыть поиск' }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Трек, исполнитель/)).toBeTruthy());
    expect(within(screen.getByRole('navigation')).getByRole('button', { name: 'Поиск' }).getAttribute('aria-current')).toBe('page');
  });

  it('показывает трек в библиотеке и плейлист', async () => {
    addTracks([sample]);
    createPlaylist('Мой тестовый плейлист', { trackIds: [sample.id] });
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Библиотека' }));
    await waitFor(() => expect(screen.getByText('Мой тестовый плейлист')).toBeTruthy());
  });

  it('открывает плейлист по стабильному ID из Android-виджета', async () => {
    createPlaylist('Widget direct link', {trackIds: [sample.id]});
    const entry=getState().library.playlists.find(x=>x.name==='Widget direct link')!;
    render(<App />);
    act(()=>window.XLMusicNative?.onNativeEvent?.('openPlaylistName',entry.id));
    await waitFor(()=>expect(screen.getByText('Widget direct link',{selector:'.playlist-hero__name'})).toBeTruthy());
    act(()=>window.XLMusicNative?.onNativeEvent?.('openLibrary',''));
    await waitFor(()=>expect(within(screen.getByRole('navigation')).getByRole('button',{name:'Библиотека'}).getAttribute('aria-current')).toBe('page'));
  });

  it('сохраняет ссылку виджета при холодном старте до монтирования React', async () => {
    createPlaylist('Cold launch widget', {trackIds:[sample.id]});
    const id=getState().library.playlists.find(x=>x.name==='Cold launch widget')!.id;
    window.XLMusicNative?.onNativeEvent?.('openPlaylistName',id);
    render(<App />);
    await waitFor(()=>expect(screen.getByText('Cold launch widget',{selector:'.playlist-hero__name'})).toBeTruthy());
  });

  it('восстанавливает порядок очереди после перезапуска нативного плеера', () => {
    const other={...sample,id:'local-restored-2',title:'Restored B'};
    addTracks([sample,other]);
    act(()=>window.XLMusicNative?.onPlayerState?.(JSON.stringify({...EMPTY_PLAYER,track:other,index:1,queueLength:2,queueIds:[sample.id,other.id]})));
    expect(getState().queue).toEqual([sample.id,other.id]);
    expect(getState().queueIndex).toBe(1);
    const commands:string[]=[];
    window.AndroidBridge={playerCommand:(raw:string)=>commands.push(raw)} as unknown as typeof window.AndroidBridge;
    platformPlayer.next();
    expect(JSON.parse(commands[0])).toMatchObject({action:'next',index:1});
    expect(JSON.parse(commands[0]).queue).toBeUndefined();
    delete window.AndroidBridge;
    act(()=>window.XLMusicNative?.onPlayerState?.(JSON.stringify({...EMPTY_PLAYER,queueIds:[]})));
    expect(getState().queue).toEqual([]);
    expect(getState().queueIndex).toBe(-1);
  });

  it('показывает каталог пяти виджетов и отправляет точный тип в Android', () => {
    render(<SettingsScreen />);
    const request=vi.fn(()=>true);
    window.AndroidBridge={pinWidget:request} as unknown as typeof window.AndroidBridge;
    for(const name of ['Studio','Vinyl','Pocket','Pulse','Crate']) {
      fireEvent.click(screen.getByRole('button',{name:`Добавить ${name}`}));
    }
    expect(request.mock.calls).toEqual([['studio'],['vinyl'],['pocket'],['pulse'],['crate']]);
    delete window.AndroidBridge;
    expect(pinHomeWidget('studio')).toBe(false);
  });

  it('открывает экран импорта', async () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Импорт' }));
    await waitFor(() => expect(screen.getByText('Перенос музыки')).toBeTruthy());
    expect(screen.getByText('Spotify')).toBeTruthy();
  });

  it('сохраняет треки в библиотеку', async () => {
    addTracks([sample]);
    const state = getState();
    expect(state.library.tracks[sample.id].title).toBe('Тестовый трек');
    await new Promise((resolve) => setTimeout(resolve, 500));
    const stored = JSON.parse(localStorage.getItem('xlmusic.library.v1') ?? '{}');
    expect(stored.tracks?.[sample.id]?.title).toBe('Тестовый трек');
  });

  it('на главной нет никаких «трендов СНГ»', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByText('Быстрый микс')).toBeTruthy());
    expect(screen.queryByText('В тренде СНГ')).toBeNull();
    expect(document.querySelectorAll('.seed').length).toBe(0);
  });

  it('открывает страницу исполнителя по событию от строки трека', async () => {
    render(<App />);
    fireEvent(window, new CustomEvent('xl:artist', { detail: 'Демо Артист' }));
    await waitFor(() => expect(screen.getByText('Исполнитель')).toBeTruthy());
    expect(screen.getAllByText('Демо Артист').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('Назад'));
    await waitFor(() => expect(screen.queryByText('Исполнитель')).toBeNull());
  });
});

describe('доступность плеера и шторок', () => {
  it('перематывает с клавиатуры тем же обработчиком', () => {
    const seek = vi.fn();
    render(<Progress positionMs={10000} durationMs={60000} onSeek={seek} />);
    const slider = screen.getByRole('slider', { name: 'Позиция воспроизведения' });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(seek).toHaveBeenCalledWith(15000);
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(seek).toHaveBeenCalledWith(0);
  });
  it('показывает явную кнопку закрытия шторки', () => {
    const close = vi.fn();
    render(<Sheet open title="Очередь" onClose={close}><div>Демо</div></Sheet>);
    const dialog = screen.getByRole('dialog', { name: 'Очередь' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));
    expect(close).toHaveBeenCalledTimes(1);
  });
});
