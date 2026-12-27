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
  tray: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16"/><path d="M12 4v16" stroke-opacity=".45"/></svg>',
  quit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v8"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/></svg>',
};

const state = {
  active: 'whatsapp',
  mini: false,
  top: false,
  welcomeSeen: false,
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
  { id: 'tray', icon: ICONS.tray, title: 'Скрыть окно в трей', hint: '', run: () => run('close_app') },
  { id: 'quit', icon: ICONS.quit, title: 'Выход', hint: 'Ctrl+Q', run: quit },
];

let paletteOpen = false;
let filtered = [];
let selectedIndex = 0;
let resetArmedUntil = 0;
let statusTimer = 0;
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

  bindControls();
  bindPalette();
  await subscribe();

  const settings = await invoke('get_state');
  applySettings(settings);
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

  $('#btn-start').addEventListener('click', startWelcome);

  // Локальный дубликат горячих клавиш: срабатывает, только когда фокус в
  // самом окне (глобальные шорткаты приходят отдельным событием).
  window.addEventListener('keydown', (event) => {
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
  await listen('prism:hotkey', (event) => dispatchAction(event.payload.action));
  await listen('prism:welcome', () => showWelcome());
}

function applySettings(settings) {
  state.active = settings.active_service || 'whatsapp';
  state.mini = Boolean(settings.mini);
  state.top = Boolean(settings.always_on_top);
  state.welcomeSeen = Boolean(settings.welcome_seen);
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
  await run('set_stage_enabled', { enabled: false });
  ui.paletteInput.focus();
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
