/** Точка входа: загружаем ядро на Rust и показываем приложение. */

import { loadCore } from './core.js';
import { Application } from './ui/app.js';

async function start() {
  const root = document.getElementById('app');
  try {
    const core = await loadCore();
    const app = new Application(core, window.localStorage);
    window.konturApp = app;
    app.start();
    document.documentElement.dataset.ready = '1';
  } catch (error) {
    root.textContent = `Не удалось запустить приложение: ${error.message}`;
    document.documentElement.dataset.ready = '0';
  }
}

start();
