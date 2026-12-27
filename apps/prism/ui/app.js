// Prism — логика стеклянного интерфейса.
//
// Интерфейс живёт в главном окне, а сами мессенджеры — в дочерних webview
// (нативные дочерние окна поверх сцены). Поэтому сам интерфейс только
// управляет окном, а весь контент отрисовывает WebView2.

import { invoke } from './vendor/tauri-api/core.js';
import { listen } from './vendor/tauri-api/event.js';

const SERVICES = [
  { id: 'whatsapp', name: 'WhatsApp' },
  { id: 'telegram', name: 'Telegram' },
];

const ICONS = {
  whatsapp:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4c-4.9 0-8.8 3.6-8.8 8 0 1.6.5 3 1.4 4.3L3.4 20l4.4-1.2c1.2.7 2.6 1.1 4.2 1.1 4.9 0 8.8-3.6 8.8-8s-3.9-8.5-8.8-8.5z"/><path d="M9.1 8.2c.2 0 .4.1.6.3l.7 1.4c.1.2.1.4 0 .6l-.5.5c.4.8 1.1 1.6 2 2l.5-.5c.2-.1.4-.1.6 0l1.4.7c.2.1.3.3.3.5 0 1.1-.9 2-2 2-3 0-5.6-2.4-5.6-5.4 0-1.1.9-2.1 2-2.1z"/></svg>',
  telegram:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21.2 4.4 3.1 11.3c-.6.2-.6 1.1.1 1.3l4.4 1.4 1.6 5c.2.6 1 .8 1.5.3l2.3-2.4 4.2 3.1c.5.4 1.3.1 1.5-.5l2-11.5c.2-.8-.6-1.4-1.2-1.2z"/><path d="M7.9 14.2l9.2-7.1c.2-.2.4.1.2.3l-7.4 7.1-.3 2.2-1.7-2.5z"/></svg>',
  mini:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12 4.5v15"/></svg>',
  top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3.5h5l-.9 6.2 3 2.8v1.6H6.4v-1.6l3-2.8-.9-6.2z"/><path d="M12 14.1v5.9"/></svg>',
  reload:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 3.8v4.4h-4.4"/></svg>',
  reset:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4.5h5v15h-5"/><path d="M4 12h10"/><path d="M10.5 8 6.5 12l4 4"/></svg>',
  chat:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h16v10.5H12.5L8 20v-4H4z"/></svg>',
  viewers:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5.5" width="13" height="11" rx="2.2"/><path d="M8.5 3.5h9a3 3 0 0 1 3 3v9" stroke-opacity=".55"/></svg>',
  settings:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.1"/><path d="M12 2.8v2.4M12 18.8v2.4M4.7 4.7l1.7 1.7M17.6 17.6l1.7 1.7M2.8 12h2.4M18.8 12h2.4M4.7 19.3l1.7-1.7M17.6 6.4l1.7-1.7"/></svg>',
  tray: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16"/><path d="M12 4v16" stroke-opacity=".45"/></svg>',
  quit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v8"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/></svg>',
};

const state = {
  active: 'whatsapp',
  mini: false,
  top: false,
  welcomeSeen: false,
  // Настройки браузеров: чем открывать мессенджер и ссылки, что стартовать.
  messengerBrowser: 'embedded',
  linksBrowser: 'in-app',
  startup: 'last',
  browsers: [],
  browserError: null,
  // Только чаты: скрывать ли статусы/звонки/каналы в страницах мессенджеров.
  chatsOnly: true,
  // Окна просмотра, открытые из ссылок чатов: label -> {title, url}.
  viewers: [],
  browserName: '',
  unread: {},
  loading: {},
};

const ui = {};

const ACTIONS = [
  { id: 'whatsapp', icon: ICONS.whatsapp, title: 'Переключиться на WhatsApp', hint: 'Ctrl+1', run: () => switchService('whatsapp') },
  { id: 'telegram', icon: ICONS.telegram, title: 'Переключиться на Telegram', hint: 'Ctrl+2', run: () => switchService('telegram') },
  { id: 'mini', icon: ICONS.mini, title: 'Компактная панель', hint: 'Ctrl+B', run: toggleMini },
  { id: 'top', icon: ICONS.top, title: 'Поверх всех окон', hint: 'Ctrl+Shift+P', run: toggleTop },
  { id: 'reload', icon: ICONS.reload, title: 'Перезагрузить страницу', hint: 'Ctrl+R', run: reload },
  { id: 'reset', icon: ICONS.reset, title: 'Сбросить сессию', hint: 'Ctrl+Shift+R', run: resetSession },
  {
    id: 'chatsonly',
    icon: ICONS.chat,
    title: 'Только чаты: включить / выключить',
    hint: '',
    run: toggleChatsOnly,
  },
  {
    id: 'viewers',
    icon: ICONS.viewers,
    title: 'Окна просмотра',
    hint: '',
    run: () => (ui.viewers.hidden ? openViewers() : closeViewers()),
  },
  { id: 'closeviewers', icon: ICONS.tray, title: 'Закрыть все окна просмотра', hint: '', run: closeAllViewers },
  { id: 'settings', icon: ICONS.settings, title: 'Настройки и браузеры', hint: '', run: openSettings },
  { id: 'tray', icon: ICONS.tray, title: 'Скрыть окно в трей', hint: '', run: () => run('close_app') },
  { id: 'quit', icon: ICONS.quit, title: 'Выход', hint: 'Ctrl+Q', run: quit },
];

let paletteOpen = false;
let filtered = [];
let selectedIndex = 0;
let resetArmedUntil = 0;
let statusTimer = 0;
let diagTimer = 0;
const diagSeen = new Set();
const lastActionAt = new Map();

const $ = (selector) => document.querySelector(selector);

// ------------------------------ Инициализация ------------------------------

init().catch((error) => {
  console.error('[prism]', error);
  setStatus('Не удалось подключиться к ядру Prism');
});

async function init() {
  ui.activeService = $('#active-service');
  ui.status = $('#status');
  ui.welcome = $('#welcome');
  ui.palette = $('#palette');
  ui.paletteInput = $('#palette-input');
  ui.paletteList = $('#palette-list');

  ui.services = {};
  for (const service of SERVICES) {
    const button = $(`[data-service="${service.id}"]`);
    ui.services[service.id] = {
      button,
      badge: button.querySelector('[data-badge]'),
      spinner: button.querySelector('[data-spinner]'),
    };
    button.addEventListener('click', () => switchService(service.id));
  }

  ui.btnTop = $('#btn-top');
  ui.btnMini = $('#btn-mini');
  ui.btnReload = $('#btn-reload');
  ui.btnReset = $('#btn-reset');
  ui.btnPalette = $('#btn-palette');
  ui.btnSettings = $('#btn-settings');
  ui.settings = $('#settings');
  ui.optStartup = $('#opt-startup');
  ui.optMessenger = $('#opt-messenger');
  ui.optLinks = $('#opt-links');
  ui.settingsNote = $('#settings-note');
  ui.browser = $('#browser-panel');
  ui.browserTitle = $('#browser-title');
  ui.browserText = $('#browser-text');
  ui.browserError = $('#browser-error');
  ui.btnViewers = $('#btn-viewers');
  ui.viewersCount = $('#viewers-count');
  ui.viewers = $('#viewers');
  ui.viewersList = $('#viewers-list');
  ui.optChats = $('#opt-chats');
  ui.version = $('#version');
  ui.diagFile = $('#diag-file');
  if (ui.diagFile) {
    ui.diagFile.addEventListener('click', () => {
      if (navigator.clipboard && ui.diagPath) navigator.clipboard.writeText(ui.diagPath).catch(() => {});
    });
  }
  ui.diagRows = {
    whatsapp: document.querySelector('[data-diag="whatsapp"]'),
    telegram: document.querySelector('[data-diag="telegram"]'),
  };

  bindControls();
  bindPalette();
  await subscribe();

  const settings = await invoke('get_state');
  applySettings(settings);
  if (ui.version) ui.version.textContent = settings.version ? `Prism ${settings.version}` : 'Prism';
  state.viewers = (await run('get_viewers')) || [];
  // Список браузеров нужен и для панели, и для подписи режима: читаем один раз
  // при старте, обновляем при открытии настроек.
  await loadBrowsers();
  if (settings.welcome_seen) {
    hideWelcome();
  } else {
    showWelcome();
  }
  render();
  reportHotkeyConflicts(settings.hotkey_conflicts);
}

// Клавиша может принадлежать другой программе — тогда глобальный шорткат не
// работает, но всё остальное (локальные клавиши, палитра, кнопки) остаётся.
function reportHotkeyConflicts(conflicts) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return;
  setStatus(`Занято другой программой: ${conflicts.join(', ')}`);
}

function bindControls() {
  $('#btn-minimize').addEventListener('click', () => run('minimize'));
  $('#btn-maximize').addEventListener('click', () => run('toggle_maximize'));
  $('#btn-close').addEventListener('click', () => run('close_app'));
  $('.titlebar__lead').addEventListener('dblclick', () => run('toggle_maximize'));

  ui.btnTop.addEventListener('click', toggleTop);
  ui.btnMini.addEventListener('click', toggleMini);
  ui.btnReload.addEventListener('click', reload);
  ui.btnReset.addEventListener('click', resetSession);
  ui.btnPalette.addEventListener('click', togglePalette);
  ui.btnSettings.addEventListener('click', () => (ui.settings.hidden ? openSettings() : closeSettings()));
  $('#btn-settings-close').addEventListener('click', closeSettings);
  $('#btn-settings-done').addEventListener('click', closeSettings);
  $('[data-close-settings]').addEventListener('click', closeSettings);
  $('#btn-browser-retry').addEventListener('click', () => run('retry_browser'));
  $('#btn-browser-embedded').addEventListener('click', () => setMessengerBrowser('embedded'));
  $('#btn-browser-settings').addEventListener('click', openSettings);
  ui.btnViewers.addEventListener('click', () => (ui.viewers.hidden ? openViewers() : closeViewers()));
  $('#btn-viewers-close').addEventListener('click', closeViewers);
  $('#btn-viewers-close-all').addEventListener('click', closeAllViewers);
  $('[data-close-viewers]').addEventListener('click', closeViewers);

  ui.optStartup.addEventListener('change', async () => {
    state.startup = ui.optStartup.value;
    await run('set_startup', { service: state.startup });
    setStatus('При запуске будет открываться ' + (state.startup === 'last' ? 'последний сервис' : nameOf(state.startup)));
  });
  ui.optMessenger.addEventListener('change', () => setMessengerBrowser(ui.optMessenger.value));
  ui.optChats.addEventListener('click', toggleChatsOnly);
  $('#btn-diag').addEventListener('click', runDiag);
  ui.optLinks.addEventListener('change', async () => {
    state.linksBrowser = ui.optLinks.value;
    await run('set_links_browser', { browserId: state.linksBrowser });
    render();
  });

  $('#btn-start').addEventListener('click', startWelcome);

  // Локальный дубликат горячих клавиш: срабатывает, только когда фокус в
  // самом окне (глобальные шорткаты приходят отдельным событием).
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !ui.viewers.hidden) {
      event.preventDefault();
      closeViewers();
      return;
    }
    if (event.key === 'Escape' && !ui.settings.hidden) {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'k') {
      event.preventDefault();
      dispatchAction('palette');
    } else if (key === '1') {
      event.preventDefault();
      dispatchAction('whatsapp');
    } else if (key === '2') {
      event.preventDefault();
      dispatchAction('telegram');
    } else if (key === 'b') {
      event.preventDefault();
      dispatchAction('mini');
    } else if (key === 'r' && event.shiftKey) {
      event.preventDefault();
      dispatchAction('reset');
    } else if (key === 'r') {
      event.preventDefault();
      dispatchAction('reload');
    } else if (key === 'p' && event.shiftKey) {
      event.preventDefault();
      dispatchAction('top');
    } else if (key === 'q') {
      event.preventDefault();
      dispatchAction('quit');
    }
  });
}

async function subscribe() {
  await listen('prism:title', (event) => {
    const payload = event.payload;
    state.unread[payload.service] = payload.unread;
    render();
  });
  await listen('prism:loading', (event) => {
    const payload = event.payload;
    state.loading[payload.service] = payload.loading;
    render();
  });
  await listen('prism:service', (event) => {
    state.active = event.payload.service;
    render();
  });
  await listen('prism:mini', (event) => {
    state.mini = event.payload.value;
    render();
  });
  await listen('prism:top', (event) => {
    state.top = event.payload.value;
    render();
  });
  await listen('prism:status', (event) => setStatus(event.payload.message));
  await listen('prism:diag', (event) => {
    const { service, hidden, tabs, groups, items, err, rails, path: filePath } = event.payload;
    diagSeen.add(service);
    setDiag(service, hidden, tabs, groups, items, err, rails);
    if (filePath && ui.diagFile) {
      ui.diagFile.hidden = false;
      ui.diagFile.textContent = `отчёт сохранён: ${filePath}`;
      ui.diagPath = filePath;
    }
    // Ответ запоздалый уже не нужен: если ответили обе страницы, таймер аутпута гасим.
    if (diagSeen.size >= Object.keys(ui.diagRows).length) window.clearTimeout(diagTimer);
  });
  await listen('prism:viewer', (event) => {
    const { label, title, url, open } = event.payload;
    if (open) {
      const index = state.viewers.findIndex((viewer) => viewer.label === label);
      const entry = { label, title, url };
      if (index === -1) state.viewers.push(entry);
      else state.viewers[index] = entry;
      setStatus(`Открыто окно: ${title || url}`);
    } else {
      state.viewers = state.viewers.filter((viewer) => viewer.label !== label);
    }
    render();
  });
  await listen('prism:external', (event) => {
    const { browser: name, opened, error } = event.payload;
    state.browserName = name || '';
    state.browserError = opened ? null : error || 'неизвестная ошибка';
    render();
    if (!opened) setStatus(`Не удалось открыть браузер: ${state.browserError}`);
  });
  await listen('prism:hotkey', (event) => dispatchAction(event.payload.action));
  await listen('prism:welcome', () => showWelcome());
}

function applySettings(settings) {
  state.active = settings.active_service || 'whatsapp';
  state.mini = Boolean(settings.mini);
  state.top = Boolean(settings.always_on_top);
  state.welcomeSeen = Boolean(settings.welcome_seen);
  state.startup = settings.startup || 'last';
  state.messengerBrowser = settings.messenger_browser || 'embedded';
  state.linksBrowser = settings.links_browser || 'default';
  state.browserError = settings.browser_error ?? null;
  state.chatsOnly = settings.chats_only !== false;
}

// ------------------------------ Рендер ------------------------------

function render() {
  document.body.classList.toggle('mini', state.mini);
  for (const service of SERVICES) {
    const entry = ui.services[service.id];
    if (!entry) continue;
    entry.button.classList.toggle('active', state.active === service.id);

    const unread = state.unread[service.id] || 0;
    entry.badge.textContent = unread > 99 ? '99+' : String(unread);
    entry.badge.hidden = unread === 0;
    entry.spinner.hidden = !state.loading[service.id];
  }
  ui.activeService.textContent = nameOf(state.active);
  ui.btnTop.classList.toggle('on', state.top);
  ui.btnMini.classList.toggle('on', state.mini);
  renderBrowserPanel();
}

// Карточка «мессенджер в браузере»: видна только когда webview скрыты, то есть
// в режимном выборе указан реальный браузер и знакомство уже пройдено.
function renderBrowserPanel() {
  const inBrowser = state.messengerBrowser !== 'embedded' && state.welcomeSeen;
  ui.browser.hidden = !inBrowser;
  if (!inBrowser) return;

  const name = browserNameOf(state.messengerBrowser);
  const service = nameOf(state.active);
  ui.browserTitle.textContent = state.browserError
    ? `${service}: браузер не открылся`
    : `${service} открыт в браузере`;
  ui.browserText.textContent = state.browserError
    ? 'Prism не смог запустить выбранный браузер. Он мог быть обновлён или перенесён — выберите другой.'
    : `«${name}» поднял окно без вкладок. Это окно остаётся панелью Prism: переключайте мессенджеры, они поднимутся там же.`;
  ui.browserError.hidden = !state.browserError;
  if (state.browserError) ui.browserError.textContent = state.browserError;
  ui.btnSettings.classList.toggle('on', !ui.settings.hidden);

  // Счётчик окон: кнопка появляется, только когда есть что показывать.
  ui.btnViewers.hidden = state.viewers.length === 0;
  ui.viewersCount.hidden = state.viewers.length === 0;
  ui.viewersCount.textContent = String(state.viewers.length);
  ui.btnViewers.classList.toggle('on', !ui.viewers.hidden);
  ui.btnViewers.title = state.viewers.length
    ? `Окна просмотра: ${state.viewers.length}`
    : 'Окна просмотра';
  if (!ui.viewers.hidden) renderViewers();
}

function renderViewers() {
  ui.viewersList.innerHTML = '';
  if (state.viewers.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'viewers__empty';
    empty.textContent = 'Открытых окон нет. Ссылки из чатов будут появляться здесь.';
    ui.viewersList.appendChild(empty);
    return;
  }
  for (const viewer of state.viewers) {
    const row = document.createElement('div');
    row.className = 'viewer-row';
    row.appendChild(makeRowText(viewer));

    const close = document.createElement('button');
    close.className = 'viewer-row__close';
    close.setAttribute('aria-label', 'Закрыть окно');
    close.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    // Крестик не должен одновременно открыть/сфокусировать строку.
    close.addEventListener('click', async (event) => {
      event.stopPropagation();
      state.viewers = state.viewers.filter((item) => item.label !== viewer.label);
      render();
      await run('close_viewer', { label: viewer.label });
    });
    row.appendChild(close);

    row.addEventListener('click', () => {
      run('focus_viewer', { label: viewer.label });
      closeViewers();
    });
    ui.viewersList.appendChild(row);
  }
}

function makeRowText(viewer) {
  const text = document.createElement('div');
  text.className = 'viewer-row__text';
  const title = document.createElement('div');
  title.className = 'viewer-row__title';
  title.textContent = viewer.title || 'Страница';
  const url = document.createElement('div');
  url.className = 'viewer-row__url';
  url.textContent = viewer.url;
  text.appendChild(title);
  text.appendChild(url);
  return text;
}

function openViewers() {
  if (!ui.viewers.hidden) return;
  if (state.welcomeSeen) run('set_stage_enabled', { enabled: false });
  ui.viewers.hidden = false;
  renderViewers();
}

function closeViewers() {
  if (ui.viewers.hidden) return;
  ui.viewers.hidden = true;
  if (state.welcomeSeen && ui.settings.hidden) {
    run('set_stage_enabled', { enabled: true }).then(() => run('focus_stage'));
  }
  render();
}

async function closeAllViewers() {
  const count = state.viewers.length;
  state.viewers = [];
  render();
  await run('close_viewers');
  if (count) setStatus(`Закрыто окон: ${count}`);
}

function browserNameOf(id) {
  if (id === 'embedded') return 'встроенный просмотрщик';
  if (id === 'default') return 'системный браузер';
  return state.browsers.find((browser) => browser.id === id)?.name || id;
}

function nameOf(id) {
  return SERVICES.find((service) => service.id === id)?.name ?? id;
}

function setStatus(message) {
  ui.status.textContent = message;
  ui.status.classList.add('is-visible');
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => ui.status.classList.remove('is-visible'), 4000);
}

async function run(command, args = {}) {
  try {
    return await invoke(command, args);
  } catch (error) {
    setStatus(error?.toString?.() || String(error));
    return null;
  }
}

// ------------------------------ Действия ------------------------------

async function switchService(id) {
  if (id === state.active) return;
  state.active = id;
  render();
  await run('switch_service', { service: id });
}

async function toggleMini() {
  const mini = !state.mini;
  state.mini = mini;
  render();
  await run('set_mini', { mini });
}

async function toggleTop() {
  const value = !state.top;
  state.top = value;
  render();
  await run('set_always_on_top', { value });
}

async function reload() {
  await run('reload_service', { service: state.active });
}

async function resetSession() {
  // Двойное нажатие: сброс сессии необратим, поэтому просим подтвердить.
  const now = Date.now();
  if (now > resetArmedUntil) {
    resetArmedUntil = now + 3000;
    setStatus('Сессия будет сброшена: нажмите ещё раз для подтверждения');
    return;
  }
  resetArmedUntil = 0;
  await run('reset_session', { service: state.active });
}

async function quit() {
  await run('quit_app');
}

async function startWelcome() {
  await run('welcome_done');
  hideWelcome();
  setStatus('Мессенджеры загружаются…');
}

function showWelcome() {
  state.welcomeSeen = false;
  ui.welcome.hidden = false;
}

function hideWelcome() {
  state.welcomeSeen = true;
  ui.welcome.hidden = true;
}

// ------------------------------ Палитра ------------------------------

function bindPalette() {
  ui.paletteInput.addEventListener('input', renderPalette);
  ui.paletteInput.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      runSelected();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    }
  });
  ui.palette.querySelector('[data-close-palette]').addEventListener('click', closePalette);
}

async function openPalette() {
  if (paletteOpen || !state.welcomeSeen) return;
  paletteOpen = true;
  ui.palette.hidden = false;
  ui.paletteInput.value = '';
  renderPalette();
  // Фокус даём до обращения в ядро: вводить можно сразу, а webview скрывается
  // параллельно (IPC занимает единицы миллисекунд, но не ноль).
  ui.paletteInput.focus();
  await run('set_stage_enabled', { enabled: false });
}

async function closePalette() {
  if (!paletteOpen) return;
  paletteOpen = false;
  ui.palette.hidden = true;
  await run('set_stage_enabled', { enabled: true });
  await run('focus_stage');
}

function togglePalette() {
  if (paletteOpen) {
    closePalette();
  } else {
    openPalette();
  }
}

function renderPalette() {
  const query = ui.paletteInput.value.trim().toLowerCase();
  filtered = ACTIONS.filter(
    (action) => action.title.toLowerCase().includes(query) || action.id.includes(query),
  );
  selectedIndex = 0;
  ui.paletteList.innerHTML = '';

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'palette__empty';
    empty.textContent = 'Ничего не найдено';
    ui.paletteList.appendChild(empty);
    return;
  }

  filtered.forEach((action, index) => {
    const row = document.createElement('button');
    row.className = 'palette__item' + (index === selectedIndex ? ' is-selected' : '');
    row.innerHTML =
      `${action.icon}<span class="palette__item-title">${escapeHtml(action.title)}</span>` +
      (action.hint ? `<kbd>${action.hint}</kbd>` : '');
    row.addEventListener('click', () => {
      selectedIndex = index;
      runSelected();
    });
    row.addEventListener('mousemove', () => {
      if (selectedIndex !== index) {
        selectedIndex = index;
        markSelected();
      }
    });
    ui.paletteList.appendChild(row);
  });
}

function markSelected() {
  const rows = ui.paletteList.querySelectorAll('.palette__item');
  rows.forEach((row, index) => row.classList.toggle('is-selected', index === selectedIndex));
}

function moveSelection(delta) {
  if (!filtered.length) return;
  selectedIndex = (selectedIndex + delta + filtered.length) % filtered.length;
  markSelected();
}

async function runSelected() {
  const action = filtered[selectedIndex];
  if (!action) return;
  await closePalette();
  action.run();
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

// ------------------------------ Горячие клавиши ------------------------------

// Глобальные шорткаты приходят из Rust событием `prism:hotkey`, локальные —
// через keydown окна. Чтобы не было двойного срабатывания, действия с
// одинаковым именем гаснут в течение 250 мс.
function dispatchAction(action) {
  const now = performance.now();
  const last = lastActionAt.get(action) || 0;
  if (now - last < 250) return;
  lastActionAt.set(action, now);

  if (!state.welcomeSeen) return;
  switch (action) {
    case 'palette':
      togglePalette();
      break;
    case 'whatsapp':
      switchService('whatsapp');
      break;
    case 'telegram':
      switchService('telegram');
      break;
    case 'mini':
      toggleMini();
      break;
    case 'top':
      toggleTop();
      break;
    case 'reload':
      reload();
      break;
    case 'reset':
      resetSession();
      break;
    case 'quit':
      quit();
      break;
    default:
      break;
  }
}

// Режим применяются на лету: скрипт уже стоит на странице, мы только дёргаем
// его переключатель — поэтому ничего не перезагружается.
async function toggleChatsOnly() {
  const value = !state.chatsOnly;
  state.chatsOnly = value;
  ui.optChats.setAttribute('aria-checked', value ? 'true' : 'false');
  await run('set_chats_only', { value });
}

// ------------------------------ Настройки ------------------------------

// Панель настроек рисуется в родительском окне, а webview мессенджеров лежат
// поверх — поэтому на время открытия их прячем (тот же приём, что у палитры).
function openSettings() {
  if (!ui.settings.hidden) return;
  if (state.welcomeSeen) run('set_stage_enabled', { enabled: false });
  ui.settings.hidden = false;
  ui.btnSettings.classList.add('on');
  runDiag();
  // Панель показываем на том списке браузеров, что уже есть: опрос реестра
  // (несколько запусков reg.exe) дожидается в фоне и дозаполняет позже.
  fillSettings();
  loadBrowsers().then(fillSettings);
}

function closeSettings() {
  if (ui.settings.hidden) return;
  ui.settings.hidden = true;
  ui.btnSettings.classList.remove('on');
  if (state.welcomeSeen) {
    run('set_stage_enabled', { enabled: true }).then(() => run('focus_stage'));
  }
  render();
}

function fillSettings() {
  ui.optStartup.value = state.startup;
  ui.optChats.setAttribute('aria-checked', state.chatsOnly ? 'true' : 'false');

  // Первый пункт — «внутри Prism»: он есть всегда, даже если браузеров нет.
  ui.optMessenger.innerHTML = '';
  ui.optLinks.innerHTML = '';

  const option = (id, label) => {
    const node = document.createElement('option');
    node.value = id;
    node.textContent = label;
    return node;
  };

  ui.optMessenger.appendChild(option('embedded', 'Внутри Prism'));
  ui.optLinks.appendChild(option('in-app', 'Окно Prism (без браузера)'));
  ui.optLinks.appendChild(option('default', 'Системный браузер'));
  // Служебные пункты (`embedded`, `in-app`) идут первыми; в списке их нет —
  // берём только найденные браузеры, у них есть путь к исполняемому файлу.
  for (const browser of state.browsers.filter((item) => item.path)) {
    ui.optMessenger.appendChild(option(browser.id, browser.name));
    ui.optLinks.appendChild(option(browser.id, browser.name));
  }

  // Значение могло остаться с прошлого компа или после удаления браузера:
  // если его нет в списке — показываем реальное положение дел.
  if (![...ui.optMessenger.options].some((node) => node.value === state.messengerBrowser)) {
    ui.optMessenger.value = 'embedded';
  } else {
    ui.optMessenger.value = state.messengerBrowser;
  }
  if (![...ui.optLinks.options].some((node) => node.value === state.linksBrowser)) {
    ui.optLinks.value = 'in-app';
  } else {
    ui.optLinks.value = state.linksBrowser;
  }

  const found = state.browsers.filter((browser) => browser.path).length;
  ui.settingsNote.textContent = found
    ? `Найдено браузеров: ${found}. Значения применяются сразу, перезапуск не нужен.`
    : 'Браузеры не найдены — доступен встроенный просмотрщик Prism.';
}

// Обновляет список браузеров: установка или удаление программы между запусками
// Prism не должна требовать переустановки самой Prism.
async function loadBrowsers() {
  const browsers = await run('get_browsers');
  if (Array.isArray(browsers)) state.browsers = browsers;
}

async function setMessengerBrowser(id) {
  const previous = state.messengerBrowser;
  state.messengerBrowser = id;
  state.browserError = null;
  render();
  const result = await run('set_messenger_browser', { browserId: id });
  if (result === null && previous !== id) {
    // Команда отвалилась — возвращаем прежнее значение в интерфейсе.
    state.messengerBrowser = previous;
    render();
  }
}


// --------------------- Диагностика «только чаты» ---------------------

function setDiag(service, hidden, tabs, groups, items, err, rails) {
  const row = ui.diagRows[service];
  if (!row) return;
  const out = row.querySelector('[data-diag-out]');
  row.classList.remove('is-ok', 'is-empty', 'is-dead');
  const tags = (items || '').split('|').filter(Boolean).slice(0, 6).join(', ');
  // Ошибка самого скрипта — отдельное состояние: страницы загружены, но режим
  // на них не работает по внутренней причине, и это чинится релизом, а не
  // догадками пользователя.
  if (err) {
    row.classList.add('is-dead');
    out.textContent = `ошибка скрипта: ${err}`;
    return;
  }
  if (hidden > 0) {
    row.classList.add('is-ok');
    // «полос» — сколько navigation-полос распознано геометрией, то есть правилом,
    // которое не зависит от названий вкладок.
    out.textContent = `скрыто ${hidden} · полос: ${rails || 0} · вкладок: ${tabs} · ${tags}`;
  } else if (tabs > 0) {
    row.classList.add('is-empty');
    out.textContent = `скрыто 0 · вкладок: ${tabs} · найдены: ${tags}`;
  } else {
    row.classList.add('is-empty');
    out.textContent = 'скрыто 0 · вкладок в разметке не найдено';
  }
}

// Отчёт приходит отдельным событием из страницы: если его нет пару секунд,
// значит скрипт на странице не выполнен — это другой диагноз, чем «пусто».
function runDiag() {
  for (const row of Object.values(ui.diagRows)) {
    if (!row) continue;
    row.classList.remove('is-ok', 'is-empty', 'is-dead');
    row.querySelector('[data-diag-out]').textContent = 'проверка…';
  }
  diagSeen.clear();
  run('diag_chats');
  window.clearTimeout(diagTimer);
  diagTimer = window.setTimeout(() => {
    for (const [service, row] of Object.entries(ui.diagRows)) {
      if (!row || diagSeen.has(service)) continue;
      row.classList.add('is-dead');
      row.querySelector('[data-diag-out]').textContent = 'скрипт на странице не ответил';
    }
  }, 2600);
}
