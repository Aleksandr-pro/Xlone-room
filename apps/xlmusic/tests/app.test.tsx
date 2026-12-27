import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/app';
import { addTracks, createPlaylist, getState } from '../src/lib/store';
import type { Track } from '../src/lib/types';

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
    expect(await screen.findByText('XLMusic')).toBeTruthy();
    expect(screen.getAllByText('Поиск').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Импорт').length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByText('Быстрый микс')).toBeTruthy());
  });

  it('переключается на поиск и показывает подсказки', async () => {
    render(<App />);
    fireEvent.click(screen.getByText('Поиск', { selector: '.nav__item' }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Трек, исполнитель/)).toBeTruthy());
  });

  it('показывает трек в библиотеке и плейлист', async () => {
    addTracks([sample]);
    createPlaylist('Мой тестовый плейлист', { trackIds: [sample.id] });
    render(<App />);
    fireEvent.click(screen.getByText('Библиотека', { selector: '.nav__item' }));
    await waitFor(() => expect(screen.getByText('Мой тестовый плейлист')).toBeTruthy());
  });

  it('открывает экран импорта', async () => {
    render(<App />);
    fireEvent.click(screen.getByText('Импорт', { selector: '.nav__item' }));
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

  it('показывает тренды СНГ на главной и переключает подборку', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByText('В тренде СНГ')).toBeTruthy());
    const seeds = document.querySelectorAll('.seed');
    expect(seeds.length).toBeGreaterThan(2);
    fireEvent.click(seeds[1]);
    await waitFor(() => expect(document.querySelectorAll('.seed--on').length).toBe(1));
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
