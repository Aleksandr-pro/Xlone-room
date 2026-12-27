// Xlone 1C — мобильный интерфейс (OpenUI-стиль: нижняя навигация, листы, крупные кнопки).
// Экраны: Главная (дашборд), Товары, Движения, Настройки + редактор товара с любыми полями.

import type { AppState, FieldDef, FieldType, Item, MovementType, SortKey } from '../core/types';
import { emptyFieldValue } from '../core/types';
import {
  addCategory, addField, addItem, applyDemoData, applyMovement, blankItemDraft,
  categoryById, computeStats, createEmptyState, defaultFilter, defaultSettings, deleteCategory, deleteField,
  deleteItem, distinctBrands, duplicateItem, exportBackupJson, exportCsv,
  addClient, clientById, deleteClient, filterItems, findClientByName, genBarcode,
  importBackupJson, importCsv, itemById, itemPhotos, loadState, resolveClient, saveState, undoLastMovement, updateClient,
  updateCategory, updateField, updateItem, validateItem,
} from '../core/store';
import type { ItemDraft, ItemFilter } from '../core/store';
import {
  dnToInchLabel, fmtMoney, fmtQty, formatFieldDisplay, fromPacks, marginPct,
  markupPct, packBreakdown, packLabel, parseDiameter, sellFromMarkup, stockStatus,
} from '../core/calc';
import { FIELD_LIBRARY, FIELD_TYPE_LABELS, fieldsForItem, makeFieldDef } from '../core/fields';
import { appVersionNative, downloadUpdate, saveFileToDevice, stampNow, toastNative } from '../core/fileBridge';
import { CATEGORY_ICON_KEYS, categoryIcon, icon, normalizeCategoryIcon } from './icons';
import { renderCatalog, unmountCatalog } from './catalog';
import { checkForUpdates, CURRENT_TAG, type UpdateInfo } from '../core/updates';
import { CURRENCIES, UNIT_PRESETS } from '../core/types';


type View = 'home' | 'items' | 'movements' | 'settings' | 'editor';
type ListMode = 'cards' | 'rows';

type ModalState =
  | { kind: 'movement'; itemId: string; type: MovementType }
  | { kind: 'confirm'; title: string; text: string; confirmLabel: string; danger?: boolean }
  | { kind: 'prompt'; title: string; placeholder: string; label: string }
  | { kind: 'scanner'; target: 'barcode' | 'search' }
  | { kind: 'fieldEdit'; fieldId?: string }
  | { kind: 'categoryEdit'; categoryId?: string }
  | { kind: 'filter' }
  | { kind: 'update' }
  | { kind: 'clientEdit'; clientId?: string }
  | { kind: 'photoView'; index: number }
  | null;

const RELEASES_URL = 'https://github.com/Aleksandr-pro/Xlone-room/releases/download/xlone1c-v1.0.16/XLONE-1C.apk';
const APP_VERSION = '1.0.16';
const MAX_PHOTOS = 6;
const CATEGORY_COLORS = ['#0B5FFF', '#16C784', '#FFB020', '#8B5CF6', '#EC4899', '#64748B', '#EF4444', '#06B6D4'];

let state: AppState;
let view: View = 'home';
let filter: ItemFilter;
let listMode: ListMode = 'cards';
let pendingUpdate: UpdateInfo | null = null;
let updateStatus: 'idle' | 'checking' | 'latest' | 'available' | 'error' = 'idle';
let updateCheckedAt = 0;
let updateError = '';
let modal: ModalState = null;
let confirmCb: (() => void) | null = null;
let promptCb: ((v: string) => void) | null = null;
let toastMsg = '';
let toastTimer: number | undefined;
let movementItemFilter: string | null = null;
let movementTypeFilter: string = 'all';
let catalogResetKey = 0;
let showFieldLibrary = false;

interface EditorState {
  itemId?: string;
  draft: ItemDraft;
  oldQty?: number;
  errors: string[];
}
let editor: EditorState | null = null;

let rootEl: HTMLElement | null = null;
let lastView: View | null = null;
let scanStream: MediaStream | null = null;
let scanTimer: number | undefined;

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function money(n: number): string {
  if (state.settings.hidePrices) return '•••';
  return fmtMoney(n, state.settings.currency);
}
function persist(): void {
  const ok = saveState(state);
  if (!ok) showToast('Не сохранилось: переполнение памяти (много фото?). Сделайте бэкап и уменьшите фото.');
}
function showToast(msg: string): void {
  toastMsg = msg;
  toastNative(msg);
  const t = rootEl?.querySelector('#toast');
  if (t) t.textContent = msg;
  else if (rootEl) render();
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastMsg = '';
    rootEl?.querySelector('#toast')?.remove();
  }, 2600);
}
function closeModal(): void {
  modal = null;
  stopScanner();
  render();
}
function openConfirm(title: string, text: string, label: string, cb: () => void, danger = true): void {
  modal = { kind: 'confirm', title, text, confirmLabel: label, danger };
  confirmCb = cb;
  render();
}

// ---------------- Рендер оболочки ----------------

export function mountApp(root: HTMLElement): void {
  rootEl = root;
  const loaded = loadState();
  // Чистый старт: без демо-товаров — только категории и поля, дальше человек добавляет своё.
  state = loaded ?? createEmptyState(false);
  if (!loaded) persist();
  filter = defaultFilter(state.settings.defaultSort);
  listMode = state.settings.catalogView;
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  render();
  try {
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (state.settings.theme === 'system') render();
    });
  } catch { /* noop */ }
  if (state.settings.autoCheckUpdates) void refreshUpdateCheck(false);
}

function resolveTheme(): 'dark' | 'light' {
  const t = state.settings.theme;
  if (t === 'system') {
    try {
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'dark';
    }
  }
  return t;
}

function render(preserveFocusId?: string): void {
  if (!rootEl) return;
  const s = state.settings;
  const inEditor = view === 'editor';
  rootEl.innerHTML = `
    <div class="phone ${s.density === 'compact' ? 'density-compact' : ''}" data-theme="${resolveTheme()}">
      ${inEditor ? '' : topbarHtml()}
      <div class="main" id="main-scroll" ${inEditor ? 'style="padding:0;overflow:hidden;display:flex;flex-direction:column"' : ''}>${view === 'home' ? homeHtml() : view === 'items' ? itemsHtml() : view === 'movements' ? movementsHtml() : view === 'settings' ? settingsHtml() : editorHtml()}</div>
      ${inEditor ? '' : bottomNavHtml()}
      ${modal ? modalHtml() : ''}
      ${toastMsg ? `<div class="toast" id="toast">${esc(toastMsg)}</div>` : ''}
    </div>`;
  const main = rootEl.querySelector('#main-scroll');
  if (main && !inEditor && lastView !== view) main.scrollTop = 0;
  lastView = view;
  if (preserveFocusId) {
    const el = rootEl.querySelector<HTMLInputElement>(`#${CSS.escape(preserveFocusId)}`);
    if (el) { el.focus(); const v = el.value; el.value = ''; el.value = v; }
  }
  if (view === 'items') syncCatalog(); else unmountCatalog();
  if (modal?.kind === 'scanner') window.setTimeout(startScanner, 60);
}

function topbarHtml(): string {
  const s = state.settings;
  return `
  <div class="topbar">
    <div class="logo-badge">1C</div>
    <div class="titles">
      <div class="org">${esc(s.orgName || 'Мой склад')}</div>
      <div class="sub">Xlone 1C • всё хранится на телефоне</div>
    </div>
    <button class="icon-btn" data-action="toggle-prices" title="Скрыть цены">${icon(s.hidePrices ? 'eye-off' : 'eye', 20)}</button>
    <button class="icon-btn" data-action="goto" data-view="settings" title="Настройки">${icon('settings', 20)}</button>
  </div>`;
}

function bottomNavHtml(): string {
  const s = state.settings;
  const stats = computeStats(state);
  const alerts = stats.lowCount + stats.outCount;
  const nav = (v: View, ic: string, label: string, badge = 0) => `
    <button class="nav-item ${view === v ? 'active' : ''}" data-action="goto" data-view="${v}">
      <span class="ic">${icon(ic, 23)}</span><span>${label}</span>
      ${badge > 0 ? `<span class="dot">${badge}</span>` : ''}
    </button>`;
  return `
  <nav class="bottom-nav">
    ${nav('home', 'home', 'Главная')}
    ${nav('items', 'package', 'Товары')}
    <div class="nav-fab"><button class="fab" data-action="add-item" title="Добавить товар">${icon('plus', 28)}</button></div>
    ${s.movementsTab ? nav('movements', 'arrow-left-right', 'Движения', alerts) : ''}
    ${nav('settings', 'settings', 'Настройки', pendingUpdate ? 1 : 0)}
  </nav>`;
}

// ---------------- Главная ----------------

function homeHtml(): string {
  const stats = computeStats(state);
  const cur = state.settings.currency;
  const lowItems = state.items.filter((i) => !i.archived && stockStatus(i).level !== 'ok');
  const maxCatTotal = Math.max(1, ...stats.byCategory.map((c) => c.sellTotal));
  const recent = state.movements.slice(0, 5);
  if (state.items.length === 0) {
    return `
  <div class="view-enter">
    <h2 class="screen-title">Привет!</h2>
    <p class="screen-sub">${esc(state.settings.orgName)} • ${new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    ${pendingUpdate ? `<button class="update-banner" data-action="open-update">${icon('package-check', 20)}<span><b>Вышло обновление ${esc(pendingUpdate.tag.replace('xlone1c-v', 'v'))}</b><small>Нажмите, чтобы посмотреть и установить. Данные не пострадают.</small></span>${icon('chevron-right', 18)}</button>` : ''}
    <div class="card">
      <h3>${icon('package-plus', 20)} Склад пока пуст — и это правильно</h3>
      <p class="hint-text" style="margin-top:6px">Категории и поля уже настроены под сантехнику. Осталось только добавить свои настоящие товары:</p>
      <ol class="welcome-steps">
        <li>Нажмите «Добавить товар» ниже — или плюс на нижнем экране</li>
        <li>Укажите остаток, цены и штуки в коробке, если товар в упаковках</li>
        <li>Нужны другие характеристики — диаметр, резьба, материал, давление? Это в Настройки → Поля товара</li>
      </ol>
      <div class="btnrow">
        <button class="btn primary" data-action="add-item">${icon('plus', 18)} Добавить товар</button>
        <button class="btn" data-action="goto" data-view="settings">${icon('settings', 18)} Категории и поля</button>
      </div>
    </div>
  </div>`;
  }
  return `
  <div class="view-enter">
    <h2 class="screen-title">Привет!</h2>
    <p class="screen-sub">${esc(state.settings.orgName)} • ${new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    ${pendingUpdate ? `<button class="update-banner" data-action="open-update">${icon('package-check', 20)}<span><b>Вышло обновление ${esc(pendingUpdate.tag.replace('xlone1c-v', 'v'))}</b><small>Нажмите, чтобы посмотреть и установить. Данные не пострадают.</small></span>${icon('chevron-right', 18)}</button>` : ''}

    <div class="stats-grid">
      <div class="stat-card"><div class="k">Позиций</div><div class="v">${stats.skuCount}</div><div class="hint">избранных: ${stats.favCount}</div></div>
      <div class="stat-card accent"><div class="k">Единиц на складе</div><div class="v">${fmtQty(stats.totalUnits)}</div><div class="hint">всех товаров суммарно</div></div>
      <div class="stat-card"><div class="k">Сумма по закупке</div><div class="v">${state.settings.hidePrices ? '•••' : fmtMoney(stats.buyTotal, cur)}</div><div class="hint">затраты на товар</div></div>
      <div class="stat-card good"><div class="k">Сумма по продаже</div><div class="v">${state.settings.hidePrices ? '•••' : fmtMoney(stats.sellTotal, cur)}</div><div class="hint">потенциальная прибыль: ${state.settings.hidePrices ? '•••' : fmtMoney(stats.profitTotal, cur)}${state.settings.discountsEnabled && stats.discountTotal > 0 ? ` • скидок дадено: ${state.settings.hidePrices ? '•••' : fmtMoney(stats.discountTotal, cur)}` : ''}</div></div>
    </div>

    <div class="btnrow" style="margin-bottom:14px">
      <button class="btn primary" data-action="add-item">${icon('plus', 18)} Товар</button>
      <button class="btn" data-action="export-csv">${icon('download', 18)} Экспорт CSV</button>
    </div>
    <div class="btnrow" style="margin-bottom:16px">
      <button class="btn" data-action="goto" data-view="items">${icon('package', 18)} К товарам</button>
      <button class="btn" data-action="backup">${icon('database', 18)} Бэкап</button>
    </div>

    ${lowItems.length ? `
    <div class="card">
      <h3>${icon('info', 18)} Заканчивается / нет в наличии <span class="muted">(${lowItems.length})</span></h3>
      ${lowItems.slice(0, 6).map((i) => `
        <div class="mini-list-item" data-action="open-item" data-id="${i.id}" style="cursor:pointer">
          <span><span class="status-dot ${stockStatus(i).level}"></span></span>
          <div class="grow"><div class="t">${esc(i.name)}</div><div class="d">остаток ${fmtQty(i.qty)} ${esc(i.unit)} • мин. ${fmtQty(i.minQty)}</div></div>
          <span>›</span>
        </div>`).join('')}
    </div>` : ''}

    ${stats.byCategory.length ? `
    <div class="card">
      <h3>По категориям <span class="muted">сумма по продаже</span></h3>
      ${stats.byCategory.map((c) => `
        <div class="bar-row">
          <div class="lbl"><span><span class="inline-ic" style="color:${esc(c.category?.color ?? '#94a3b8')}">${categoryIcon(c.category?.icon, 16)}</span> ${esc(c.category?.name ?? 'Без категории')}</span><span>${c.count} поз. • ${state.settings.hidePrices ? '•••' : fmtMoney(c.sellTotal, cur)}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((c.sellTotal / maxCatTotal) * 100)}%;background:${esc(c.category?.color ?? '#0B5FFF')}"></div></div>
        </div>`).join('')}
    </div>` : ''}

    <div class="card">
      <h3>Последние движения <button class="small-btn" style="float:right" data-action="goto" data-view="movements">Все ›</button></h3>
      ${recent.length ? recent.map(movementRowHtml).join('') : '<div class="hint-text">Движений пока нет. Приход, расход и инвентаризация появятся здесь.</div>'}
    </div>

    <div class="card">
      <h3>${icon('lightbulb', 18)} Совет</h3>
      <div class="hint-text">Для товара можно включить любые поля: диаметр DN, резьбу, материал, штуки в коробке и многое другое — в <b>Настройки → Поля товара</b>. Там же каталог готовых полей под сантехнику.</div>
    </div>
  </div>`;
}

// ---------------- Товары ----------------

function itemsHtml(): string {
  // Каталог рендерится React-островом на компонентах OpenUI (см. ui/catalog.tsx).
  // Vanilla-слой только подставляет контейнер; syncCatalog() монтирует/обновляет остров.
  return '<div id="catalog-root"></div>';
}

function syncCatalog(): void {
  const container = rootEl?.querySelector<HTMLElement>('#catalog-root');
  if (!container) return;
  const counts: Record<string, number> = {};
  let favCount = 0;
  for (const i of state.items) {
    if (i.archived) continue;
    counts[i.categoryId] = (counts[i.categoryId] ?? 0) + 1;
    if (i.favorite) favCount++;
  }
  const baseFilter: ItemFilter = { ...filter, query: '' };
  renderCatalog(container, {
    items: filterItems(state, baseFilter),
    totalActive: state.items.filter((i) => !i.archived).length,
    hasAnyItems: state.items.length > 0,
    categories: state.categories.map((c) => ({ ...c, icon: normalizeCategoryIcon(c.icon) })),
    categoryCounts: counts,
    favCount,
    fields: state.fields,
    filter: baseFilter,
    initialQuery: filter.query,
    resetKey: catalogResetKey,
    listMode,
    theme: resolveTheme(),
    currency: state.settings.currency,
    hidePrices: state.settings.hidePrices,
    showStock: state.settings.showStock,
    barcodeScanner: state.settings.barcodeScanner,
    packsEnabled: state.settings.packsEnabled,
    photosEnabled: state.settings.photosEnabled,
    favoritesEnabled: state.settings.favoritesEnabled,
    onOpenItem: (id) => openEditor(id),
    onToggleFav: (id) => {
      const it = itemById(state, id);
      if (it) { updateItem(state, id, { favorite: !it.favorite }); persist(); syncCatalog(); }
    },
    onMovement: (id, type) => { modal = { kind: 'movement', itemId: id, type }; render(); },
    onScanSearch: () => { modal = { kind: 'scanner', target: 'search' }; render(); },
    onOpenFilter: () => { modal = { kind: 'filter' }; render(); },
    onCategory: (cat) => { filter.categoryId = cat; syncCatalog(); },
    onSort: (sk) => { filter.sort = sk; syncCatalog(); },
    onQuery: (qq) => { filter.query = qq; },
    onListMode: (m) => { listMode = m; },
    onReset: () => { filter = defaultFilter(state.settings.defaultSort); catalogResetKey++; syncCatalog(); },
    onAddItem: () => openEditor(),
  });
}

function sortOptionsHtml(cur: SortKey): string {
  const opts: Array<[SortKey, string]> = [
    ['name', 'По названию'], ['priceAsc', 'Цена ↑'], ['priceDesc', 'Цена ↓'],
    ['qtyAsc', 'Остаток ↑'], ['qtyDesc', 'Остаток ↓'], ['updated', 'Недавно изменённые'], ['created', 'Сначала новые'],
  ];
  return opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
}

// ---------------- Движения ----------------

function movementRowHtml(m: import('../core/types').Movement): string {
  const icons: Record<string, string> = { in: 'arrow-down-to-line', out: 'arrow-up-from-line', adjust: 'clipboard-check', writeoff: 'trash' };
  const labels: Record<string, string> = { in: 'Приход', out: 'Расход', adjust: 'Инвентаризация', writeoff: 'Списание' };
  const deltaTxt = m.qtyDelta > 0 ? `+${fmtQty(m.qtyDelta)}` : fmtQty(m.qtyDelta);
  return `
  <div class="mov-row">
    <div class="mov-ic ${m.type}">${icon(icons[m.type] ?? 'package', 20)}</div>
    <div class="grow">
      <div class="n">${esc(m.itemName)}</div>
      <div class="m">${labels[m.type] ?? m.type}${m.reason ? ` • ${esc(m.reason)}` : ''} • осталось ${fmtQty(m.qtyAfter)} ${esc(m.unit)}</div>
      ${m.discountAmount && m.discountAmount > 0 ? `<div class="m">${icon('badge-percent', 13)} Скидка −${money(m.discountAmount)}${m.discountPct ? ` (${fmtQty(m.discountPct)}%)` : ''}${m.clientName ? ` • ${esc(m.clientName)}` : ''}</div>` : (m.clientName ? `<div class="m">${icon('users', 13)} ${esc(m.clientName)}</div>` : '')}
      ${m.note ? `<div class="m">${esc(m.note)}</div>` : ''}
    </div>
    <div class="delta ${m.qtyDelta >= 0 ? 'pos' : 'neg'}">${deltaTxt}</div>
  </div>`;
}

function movementsHtml(): string {
  let list = state.movements;
  if (movementItemFilter) list = list.filter((m) => m.itemId === movementItemFilter);
  if (movementTypeFilter !== 'all') list = list.filter((m) => m.type === movementTypeFilter);
  const filteredItem = movementItemFilter ? itemById(state, movementItemFilter) : undefined;
  // Группировка по дням
  const groups = new Map<string, typeof list>();
  for (const m of list) {
    const key = new Date(m.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(m);
  }
  const typeChip = (v: string, label: string) =>
    `<button class="chip ${movementTypeFilter === v ? 'active' : ''}" data-action="mov-type-filter" data-v="${v}">${label}</button>`;
  return `
  <div class="view-enter">
    <h2 class="screen-title">Движения склада</h2>
    <p class="screen-sub">История приходов, расходов, списаний и инвентаризаций</p>
    ${filteredItem ? `<div class="card" style="display:flex;align-items:center;gap:8px"><span>Товар: <b>${esc(filteredItem.name)}</b></span><span style="flex:1"></span><button class="small-btn" data-action="mov-clear-item">${icon('x', 15)} Сбросить</button></div>` : ''}
    <div class="chips">
      ${typeChip('all', 'Все')}${typeChip('in', 'Приход')}${typeChip('out', 'Расход')}${typeChip('adjust', 'Инвентар.')}${typeChip('writeoff', 'Списание')}
    </div>
    ${state.movements.length ? `<button class="btn" data-action="undo-movement" style="margin-bottom:12px">${icon('undo-2', 17)} Отменить последнее движение</button>` : ''}
    ${list.length === 0 ? `<div class="empty"><div class="big">${icon('arrow-left-right', 52)}</div><h3>Пока тихо</h3><p>Движения появятся, когда вы сделаете приход или расход товара.</p></div>` :
      [...groups.entries()].map(([day, items]) => `
        <div class="day-head">${esc(day)}</div>
        ${items.map(movementRowHtml).join('')}`).join('')}
  </div>`;
}

// ---------------- Редактор товара ----------------

function openEditor(itemId?: string): void {
  if (itemId) {
    const item = itemById(state, itemId);
    if (!item) return;
    editor = {
      itemId,
      draft: { ...item, fields: { ...item.fields }, photos: itemPhotos(item) },
      oldQty: item.qty,
      errors: [],
    };
  } else {
    editor = {
      draft: blankItemDraft(state.categories[0]?.id ?? ''),
      errors: [],
    };
    // Подставить значения полей по умолчанию для выбранной категории.
    for (const f of fieldsForItem(state.fields, editor.draft.categoryId)) {
      editor.draft.fields[f.id] = emptyFieldValue(f);
    }
  }
  view = 'editor';
  render();
}

function dynFieldHtml(f: FieldDef, item: ItemDraft): string {
  const v = item.fields[f.id];
  const id = `dyn-${f.id}`;
  const req = f.required ? ' <span style="color:var(--red)">*</span>' : '';
  const label = `<label class="flabel" for="${id}">${esc(f.label)}${req}${f.unit && f.type !== 'diameter' ? ` <span style="color:var(--text-2)">(${esc(f.unit)})</span>` : ''}</label>`;
  if (f.type === 'boolean') {
    const on = v === true;
    return `${label}<div class="switch-row" style="padding:4px 0"><span class="lbl"><span class="t">${on ? 'Да' : 'Нет'}</span></span>
      <button class="switch ${on ? 'on' : ''}" data-action="dyn-bool" data-field="${f.id}" data-on="${on}" aria-label="${esc(f.label)}"></button></div>`;
  }
  if (f.type === 'select') {
    const chips = (f.options ?? []).map((o) => `<button type="button" data-action="dyn-select" data-field="${f.id}" data-value="${esc(o)}" class="${String(v ?? '') === o ? 'sel' : ''}">${esc(o)}</button>`).join('');
    return `${label}<div class="select-chips" id="${id}-chips">${chips}${(f.options?.length ?? 0) === 0 ? '' : ''}</div>
      <input type="hidden" id="${id}" value="${esc(v ?? '')}" />`;
  }
  if (f.type === 'diameter') {
    const presets: Array<[string, string]> = [['15', 'DN15 • 1/2"'], ['20', 'DN20 • 3/4"'], ['25', 'DN25 • 1"'], ['32', 'DN32'], ['40', 'DN40 • 1-1/2"'], ['50', 'DN50 • 2"']];
    return `${label}
      <div class="dyn-wrap">
        <input id="${id}" type="text" inputmode="decimal" placeholder="${esc(f.placeholder || 'Например, 20 или 3/4')}" value="${esc(v ?? '')}" />
        <div class="hint-text" id="${id}-hint">${diameterHint(typeof v === 'number' ? String(v) : String(v ?? ''))}</div>
        <div class="select-chips">${presets.map(([val, lbl]) => `<button type="button" data-action="dyn-diameter" data-field="${f.id}" data-value="${val}">${lbl}</button>`).join('')}</div>
      </div>`;
  }
  const typeAttr = f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : (f.type === 'number' || f.type === 'integer' || f.type === 'price') ? 'number' : 'text';
  const step = f.type === 'integer' ? 'step="1"' : 'step="any" min="0"';
  const val = f.type === 'date' ? String(v ?? '') : esc(v ?? '');
  return `${label}<input id="${id}" type="${typeAttr}" ${typeAttr === 'number' ? step : ''} placeholder="${esc(f.placeholder || '')}" value="${val}" inputmode="${typeAttr === 'number' ? 'decimal' : undefined}" />`;
}

function diameterHint(raw: string): string {
  if (!raw.trim()) return 'Можно ввести DN в мм (20) или дюймы (3/4, 1/2, 1-1/2) — пересчитаем сами.';
  const p = parseDiameter(raw);
  if (!p) return 'Не разобрал диаметр. Примеры: 20, DN20, 3/4, 1-1/2".';
  return `→ <b>DN${p.dn}</b> (${dnToInchLabel(p.dn)})`;
}

function editorHtml(): string {
  const ed = editor ?? { draft: blankItemDraft(''), errors: [] };
  const d = ed.draft;
  const isNew = !ed.itemId;
  const applicable = fieldsForItem(state.fields, d.categoryId);
  const margin = marginPct(d.priceBuy, d.priceSell);
  const markup = markupPct(d.priceBuy, d.priceSell);
  const switchRow = (actField: string, on: boolean, title: string, desc: string) => `
    <div class="switch-row"><span class="lbl"><span class="t">${title}</span><div class="d">${desc}</div></span>
    <button class="switch ${on ? 'on' : ''}" data-action="ed-switch" data-field="${actField}" data-on="${on}"></button></div>`;
  return `
  <div style="display:flex;flex-direction:column;flex:1;min-height:0;height:100%">
    <div style="display:flex;align-items:center;gap:6px;padding:8px 14px 0;background:var(--bg-2);border-bottom:1px solid var(--line)">
      <button class="back-btn" data-action="editor-back">${icon('chevron-left', 20)} Назад</button>
      <span style="flex:1"></span>
      ${!isNew ? `<button class="small-btn" data-action="item-duplicate" data-id="${ed.itemId}">${icon('copy', 16)} Копия</button>
      <button class="small-btn" data-action="item-share" data-id="${ed.itemId}">${icon('share-2', 16)} Поделиться</button>` : ''}
    </div>
    <div style="flex:1;overflow-y:auto;padding:8px 14px 16px;min-height:0">
    <h2 class="screen-title" style="padding:0 2px">${isNew ? 'Новый товар' : 'Карточка товара'}</h2>
    <p class="screen-sub" style="padding:0 2px">Все поля настраиваются под ваш товар</p>

    ${ed.errors.length ? `<div class="error-box">${ed.errors.map(esc).join('<br/>')}</div>` : ''}

    <div class="form-section">
      <h3>Основное</h3>
      <label class="flabel" for="f-name">Название *</label>
      <input id="f-name" type="text" placeholder="Например, Кран шаровой 3/4 латунный" value="${esc(d.name)}" />
      <div class="two-col">
        <div><label class="flabel" for="f-sku">Артикул</label><input id="f-sku" type="text" placeholder="KRAN-20" value="${esc(d.sku)}" /></div>
        <div><label class="flabel" for="f-brand">Бренд / производитель</label><input id="f-brand" type="text" placeholder="Itap, Ledeme..." value="${esc(d.brand)}" /></div>
      </div>
      <label class="flabel" for="f-barcode">Штрихкод</label>
      <div style="display:flex;gap:8px">
        <input id="f-barcode" type="text" inputmode="numeric" placeholder="460..." value="${esc(d.barcode)}" style="flex:1" />
        ${state.settings.barcodeScanner ? `<button class="btn" data-action="open-scanner-barcode" style="min-height:48px" aria-label="Сканировать штрихкод">${icon('scan-barcode', 22)}</button>` : ''}
      </div>
      <label class="flabel" for="f-category">Категория</label>
      <div style="display:flex;gap:8px">
        <select id="f-category" style="flex:1">
          ${state.categories.map((c) => `<option value="${c.id}" ${c.id === d.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <button class="btn" data-action="add-category-quick" style="min-height:48px" aria-label="Новая категория">${icon('plus', 20)}</button>
      </div>
      <div class="two-col">
        <div><label class="flabel" for="f-unit">Единица измерения</label><input id="f-unit" type="text" list="unit-list" value="${esc(d.unit)}" placeholder="шт" />
          <datalist id="unit-list">${UNIT_PRESETS.map((u) => `<option value="${esc(u)}" />`).join('')}</datalist></div>
        <div><label class="flabel" for="f-location">Место на складе</label><input id="f-location" type="text" placeholder="Стеллаж А-2, коробка К-7" value="${esc(d.location)}" /></div>
      </div>
      ${state.settings.photosEnabled ? photoStripHtml(d) : ''}
    </div>

    <div class="form-section">
      <h3>Цены и остаток</h3>
      <div class="two-col">
        <div><label class="flabel" for="f-buy">Цена закупки (${esc(state.settings.currency)})</label><input id="f-buy" type="number" inputmode="decimal" step="any" min="0" value="${d.priceBuy || ''}" placeholder="0" /></div>
        <div><label class="flabel" for="f-sell">Цена продажи (${esc(state.settings.currency)})</label><input id="f-sell" type="number" inputmode="decimal" step="any" min="0" value="${d.priceSell || ''}" placeholder="0" /></div>
      </div>
      <div class="hint-text" id="margin-hint">${d.priceBuy > 0 && d.priceSell > 0 ? `Маржа <b>${fmtQty(margin)}%</b> • наценка <b>${fmtQty(markup)}%</b> • прибыль с ед. ${money(d.priceSell - d.priceBuy)}` : 'Укажите закупку и продажу — посчитаем маржу автоматически.'}</div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:8px">
        <input id="f-markup" type="number" inputmode="decimal" step="any" min="0" placeholder="Наценка %" value="${state.settings.defaultMarkupPct}" style="max-width:150px" />
        <button class="btn" data-action="apply-markup" style="min-height:44px">Применить к цене продажи</button>
      </div>
      <div class="two-col">
        <div><label class="flabel" for="f-qty">Остаток (${esc(d.unit || 'шт')}) *</label><input id="f-qty" type="number" inputmode="decimal" step="any" min="0" value="${d.qty}" placeholder="0" /></div>
        <div><label class="flabel" for="f-minqty">Мин. остаток (сигнал «заканчивается»)</label><input id="f-minqty" type="number" inputmode="decimal" step="any" min="0" value="${d.minQty || ''}" placeholder="0" /></div>
      </div>
      ${state.settings.packsEnabled ? `<label class="flabel" for="f-perpack">Штук в упаковке / коробке</label>
      <input id="f-perpack" type="number" inputmode="decimal" step="any" min="0" value="${d.perPack || ''}" placeholder="Например, 25 — если товар в коробках по 25 шт" />
      <div class="card" style="margin:12px 0 0;padding:12px;background:var(--card-2)">
        <div style="font-weight:800;margin-bottom:6px">${icon('calculator', 18)} Калькулятор упаковок</div>
        <div class="three-col">
          <div><label class="flabel" style="margin-top:0" for="pk-boxes">Коробок</label><input id="pk-boxes" type="number" inputmode="decimal" step="any" min="0" placeholder="2" /></div>
          <div><label class="flabel" style="margin-top:0" for="pk-loose">+ россыпью</label><input id="pk-loose" type="number" inputmode="decimal" step="any" min="0" placeholder="3" /></div>
          <div><label class="flabel" style="margin-top:0">Итого</label><input id="pk-result" type="text" readonly placeholder="—" /></div>
        </div>
        <button class="btn" data-action="pack-apply" style="width:100%;margin-top:10px;min-height:44px">Подставить итого в остаток</button>
        <div class="hint-text">Сколько штук в коробке задано выше — калькулятор использует его сам.</div>
      </div>` : ''}
    </div>

    <div class="form-section" id="dyn-fields-section">
      <h3>Характеристики товара</h3>
      <p class="desc">Состав полей зависит от категории. Добавить диаметр, резьбу, материал, давление PN или своё поле можно в «Настройки → Поля товара».</p>
      <div id="dyn-fields">${applicable.length ? applicable.map((f) => dynFieldHtml(f, d)).join('') : '<div class="hint-text">Для этой категории пока нет дополнительных полей. Глобальные поля добавляются в настройках.</div>'}</div>
      <label class="flabel" for="f-supplier">Поставщик</label>
      <input id="f-supplier" type="text" placeholder="От кого пришёл товар" value="${esc(d.supplier)}" />
      <label class="flabel" for="f-note">Заметка</label>
      <textarea id="f-note" rows="3" placeholder="Комплектация, особенности, где лежит документ...">${esc(d.note)}</textarea>
      ${state.settings.favoritesEnabled ? switchRow('favorite', d.favorite, 'Избранное', 'Быстрый доступ через фильтр «Избранное»') : ''}
      ${switchRow('archived', d.archived, 'В архив', 'Скрыть товар из основного списка')}
    </div>

    ${!isNew ? `
    <div class="form-section">
      <h3>История товара</h3>
      <div id="item-history">${itemHistoryHtml(ed.itemId!)}</div>
      <button class="btn block" data-action="item-history-all" data-id="${ed.itemId}">Все движения товара ›</button>
    </div>
    <button class="btn danger block" data-action="item-delete" data-id="${ed.itemId}" style="margin-bottom:8px">${icon('trash', 18)} Удалить товар</button>` : ''}
    </div>
    <div class="save-bar">
      <button class="btn" data-action="editor-back">Отмена</button>
      <button class="btn primary" data-action="item-save" style="flex:1">${isNew ? `${icon('plus', 18)} Добавить товар` : `${icon('save', 18)} Сохранить`}</button>
    </div>
  </div>`;
}

function itemHistoryHtml(itemId: string): string {
  const list = state.movements.filter((m) => m.itemId === itemId).slice(0, 5);
  if (!list.length) return '<div class="hint-text" style="margin-bottom:10px">Движений пока нет.</div>';
  return list.map(movementRowHtml).join('');
}

/** Считывает редактор из DOM в draft (перед сохранением и сменой категории). */
function harvestEditor(): ItemDraft | null {
  if (!editor || !rootEl) return null;
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => rootEl!.querySelector<T>(sel);
  const val = (id: string) => (q<HTMLInputElement>(`#${id}`)?.value ?? '').trim();
  const num = (id: string) => { const n = Number(val(id).replace(',', '.')); return Number.isNaN(n) ? 0 : n; };
  const d: ItemDraft = { ...editor.draft };
  d.name = val('f-name');
  d.sku = val('f-sku');
  d.barcode = val('f-barcode');
  d.brand = val('f-brand');
  d.categoryId = q<HTMLSelectElement>('#f-category')?.value ?? d.categoryId;
  d.unit = val('f-unit') || 'шт';
  d.location = val('f-location');
  d.supplier = val('f-supplier');
  d.note = q<HTMLTextAreaElement>('#f-note')?.value ?? '';
  d.priceBuy = num('f-buy');
  d.priceSell = num('f-sell');
  d.qty = num('f-qty');
  d.minQty = num('f-minqty');
  d.perPack = num('f-perpack');
  const fields: Record<string, import('../core/types').FieldValue> = { ...d.fields };
  for (const f of fieldsForItem(state.fields, d.categoryId)) {
    const id = `dyn-${f.id}`;
    if (f.type === 'boolean') {
      const btn = q<HTMLButtonElement>(`button[data-field="${f.id}"][data-action="dyn-bool"]`);
      fields[f.id] = btn?.dataset.on === 'true';
    } else if (f.type === 'select') {
      fields[f.id] = q<HTMLInputElement>(`#${id}`)?.value ?? '';
    } else if (f.type === 'diameter') {
      const raw = val(id);
      const parsed = parseDiameter(raw);
      fields[f.id] = parsed ? parsed.dn : (raw === '' ? 0 : Number(raw.replace(',', '.')) || 0);
    } else if (f.type === 'number' || f.type === 'integer' || f.type === 'price') {
      fields[f.id] = num(id);
    } else {
      fields[f.id] = val(id);
    }
  }
  d.fields = fields;
  editor.draft = d;
  return d;
}

function photoStripHtml(d: ItemDraft): string {
  const ph = d.photos ?? itemPhotos(d);
  return `<label class="flabel">Фотографии товара</label>
      <div class="photo-strip">
        ${ph.map((src, i) => `
        <div class="photo-tile">
          <img src="${src}" alt="" data-action="photo-view" data-idx="${i}" />
          ${i === 0 ? '<span class="photo-main-badge">главное</span>' : `<span class="photo-count-badge">${i + 1}</span>`}
          <button type="button" class="photo-tile-x" data-action="photo-remove-one" data-idx="${i}" aria-label="Удалить фото">${icon('x', 13)}</button>
        </div>`).join('')}
        ${ph.length === 0 ? `<div class="photo-tile photo-empty">${icon('camera', 30)}</div>` : ''}
      </div>
      <div class="hint-text" style="margin:2px 0 8px">Нажмите на фото, чтобы посмотреть на весь экран. Крестик — удалить. Первое фото — главное: оно видно в каталоге. Сейчас фото: ${ph.length} из ${MAX_PHOTOS}.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="small-btn" data-action="photo-camera">${icon('camera', 16)} Снять на камеру</button>
        <button type="button" class="small-btn" data-action="photo-gallery">${icon('upload', 16)} Из галереи</button>
        ${ph.length ? `<button type="button" class="small-btn danger" data-action="photo-remove-all">Удалить все</button>` : ''}
      </div>
      <input type="file" id="photo-camera-input" class="hidden-input" accept="image/*" capture="environment" />
      <input type="file" id="photo-gallery-input" class="hidden-input" accept="image/*" />`;
}

function saveEditor(): void {
  const d = harvestEditor();
  if (!editor || !d) return;
  d.photos = itemPhotos(d);
  d.photo = d.photos[0];
  const errors = validateItem(state, d, editor.itemId);
  if (errors.length) {
    editor.errors = errors;
    render();
    rootEl?.querySelector('.error-box')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast('Проверьте карточку товара');
    return;
  }
  editor.errors = [];
  if (editor.itemId) {
    const itemId = editor.itemId;
    const qtyChanged = editor.oldQty !== undefined && Math.abs(d.qty - editor.oldQty) > 0.0001;
    if (qtyChanged) {
      applyMovement(state, itemId, { type: 'adjust', qty: d.qty, reason: 'Изменение в карточке' });
    }
    updateItem(state, itemId, d);
    showToast('Карточка сохранена');
  } else {
    if (state.settings.autoBarcode && !d.barcode.trim()) d.barcode = genBarcode();
    const item = addItem(state, d);
    if (d.qty > 0) applyMovement(state, item.id, { type: 'in', qty: d.qty, reason: 'Начальный остаток' });
    showToast(`Товар «${item.name}» добавлен`);
  }
  editor = null;
  persist();
  view = 'items';
  render();
}

// ---------------- Настройки ----------------

function settingsHtml(): string {
  const s = state.settings;
  const salesByClient = new Map(computeStats(state).byClient.map((x) => [x.clientId ?? `name:${x.clientName}`, x]));
  const switchHtml = (action: string, on: boolean, title: string, desc: string) => `
    <div class="set-row"><div class="lbl"><div class="t">${title}</div><div class="d">${desc}</div></div>
    <button class="switch ${on ? 'on' : ''}" data-action="${action}" data-on="${on}"></button></div>`;
  return `
  <div class="view-enter">
    <h2 class="screen-title">Настройки</h2>
    <p class="screen-sub">Организация, поля товаров, категории и данные. Всё — только на этом телефоне.</p>

    <div class="divider-label">Организация и деньги</div>
    <div class="card">
      <label class="flabel" for="set-org">Название склада / организации</label>
      <input id="set-org" type="text" value="${esc(s.orgName)}" placeholder="Мой склад" />
      <label class="flabel" for="set-currency">Валюта</label>
      <select id="set-currency" data-action-change="currency">
        ${CURRENCIES.map((c) => `<option value="${esc(c)}" ${c === s.currency ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <label class="flabel" for="set-markup">Наценка по умолчанию, %</label>
      <input id="set-markup" type="number" inputmode="decimal" step="any" min="0" value="${s.defaultMarkupPct}" />
      <div class="hint-text">Подставляется в карточку товара одной кнопкой «Применить к цене продажи».</div>
      ${switchHtml('set-toggle-hideprices', s.hidePrices, 'Скрывать цены', 'Вместо сумм — «•••». Удобно показывать экран покупателю.')}
      ${switchHtml('set-toggle-confirm', s.confirmDelete, 'Подтверждать удаление', 'Спрашивать перед удалением товара, поля или категории.')}
      ${switchHtml('set-toggle-archived', s.showArchived, 'Показывать архивные товары', 'В списке товаров появятся товары из архива.')}
      ${switchHtml('set-toggle-autobarcode', s.autoBarcode, 'Штрихкод автоматически', 'Для новых товаров без штрихкода приложение само придумает номер из 13 цифр.')}
      ${switchHtml('set-toggle-negstock', s.allowNegativeStock, 'Разрешать остаток в минус', 'Списание больше фактического остатка уводит количество ниже нуля вместо блокировки с ошибкой.')}
    </div>

    <div class="divider-label">Внешний вид</div>
    <div class="card">
      <div class="set-row"><div class="lbl"><div class="t">Тема</div><div class="d">Тёмная удобнее на складе при ярком свете</div></div>
        <select data-action-change="theme" style="width:auto">
          <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Тёмная</option>
          <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Светлая</option>
          <option value="system" ${s.theme === 'system' ? 'selected' : ''}>Как на телефоне</option>
        </select></div>
      <div class="set-row"><div class="lbl"><div class="t">Плотность списка</div><div class="d">Компактная — больше товаров на экране</div></div>
        <select data-action-change="density" style="width:auto">
          <option value="comfort" ${s.density === 'comfort' ? 'selected' : ''}>Обычная</option>
          <option value="compact" ${s.density === 'compact' ? 'selected' : ''}>Компактная</option>
        </select></div>
      <div class="set-row"><div class="lbl"><div class="t">Сортировка по умолчанию</div></div>
        <select data-action-change="default-sort" style="width:auto">${sortOptionsHtml(s.defaultSort)}</select></div>
      <div class="set-row"><div class="lbl"><div class="t">Вид каталога «Товары»</div><div class="d">Что открывать по умолчанию при входе в товары</div></div>
        <select data-action-change="catalog-view" style="width:auto">
          <option value="cards" ${s.catalogView === 'cards' ? 'selected' : ''}>Карточки</option>
          <option value="rows" ${s.catalogView === 'rows' ? 'selected' : ''}>Список</option>
        </select></div>
    </div>

    <div class="divider-label">Функции и модули</div>
    <div class="card">
      <p class="hint-text" style="margin-top:0">Выключайте то, чем не пользуетесь: интерфейс станет чище. Данные при этом не удаляются — вернёте переключатель, и всё появится обратно.</p>
      ${switchHtml('set-toggle-showstock', s.showStock, 'Показывать остаток в каталоге', 'Количество на складе (и упаковка) на карточках и строках товаров.')}
      ${switchHtml('set-toggle-barcode', s.barcodeScanner, 'Сканер штрихкодов', 'Кнопка камеры в поиске товаров и в карточке товара. Штрихкод можно по-прежнему вводить руками.')}
      ${switchHtml('set-toggle-packs', s.packsEnabled, 'Упаковки и коробки', '«Штук в упаковке», кнопки «+1 коробка» при приходе/расходе и калькулятор упаковок.')}
      ${switchHtml('set-toggle-photos', s.photosEnabled, 'Фото товаров', 'Блок фото в карточке товара и миниатюры в каталоге. Сами фотографии при этом не удаляются.')}
      ${switchHtml('set-toggle-fav', s.favoritesEnabled, 'Избранное', 'Звёздочки у товаров и быстрый фильтр «Избранное» в каталоге.')}
      ${switchHtml('set-toggle-movtab', s.movementsTab, 'Вкладка «Движения»', 'Журнал приходов и расходов внизу экрана. История пишется всегда — вкладку можно просто спрятать.')}
      ${switchHtml('set-toggle-discounts', s.discountsEnabled, 'Скидки и клиенты', 'Скидка в % или суммой при продаже и база постоянных покупателей с личной скидкой каждому.')}
    </div>

    <div class="divider-label">Поля товара — настройка под любые товары</div>
    <div class="card">
      <p class="hint-text" style="margin-top:0">Каждое поле — характеристика на карточке: диаметр, резьба, материал, штуки в коробке и что угодно ещё.
      Поля можно делать обязательными и показывать прямо в списке товаров.</p>
      <div class="btnrow" style="margin:10px 0">
        <button class="btn primary" data-action="field-add">${icon('plus', 18)} Своё поле</button>
        <button class="btn" data-action="toggle-library">${icon('layers', 17)} ${showFieldLibrary ? 'Скрыть каталог' : 'Каталог полей'}</button>
      </div>
      ${state.fields.map((f) => `
        <div class="set-row">
          <div class="lbl"><div class="t">${esc(f.label)} ${f.required ? '<span style="color:var(--red)">*</span>' : ''}</div>
          <div class="d">${esc(FIELD_TYPE_LABELS[f.type])}${f.unit ? ` • ${esc(f.unit)}` : ''} • ${f.categoryId ? `только: ${esc(categoryById(state, f.categoryId)?.name ?? 'категория удалена')}` : 'для всех товаров'} • в списке: ${f.inList === false ? 'нет' : 'да'}</div></div>
          <button class="small-btn" data-action="field-toggle-list" data-id="${f.id}" title="Показывать в списке">${icon(f.inList === false ? 'eye-off' : 'eye', 16)}</button>
          <button class="small-btn" data-action="field-edit" data-id="${f.id}" aria-label="Изменить поле">${icon('pencil', 16)}</button>
          <button class="small-btn danger" data-action="field-delete" data-id="${f.id}" aria-label="Удалить поле">${icon('trash', 16)}</button>
        </div>`).join('') || '<div class="hint-text">Полей пока нет.</div>'}
    </div>
    ${showFieldLibrary ? `
    <div class="card">
      <h3>${icon('layers', 18)} Каталог готовых полей под сантехнику</h3>
      <p class="desc" style="color:var(--text-2);font-size:13px">Нажмите «Добавить» — поле сразу появится в карточках товаров.</p>
      <div class="lib-grid">
        ${FIELD_LIBRARY.map((p, idx) => {
          const exists = state.fields.some((f) => f.label === p.label && f.categoryId === null);
          return `<div class="lib-item"><div class="grow"><div class="t">${esc(p.label)}<span class="tag">${esc(FIELD_TYPE_LABELS[p.type])}${p.unit ? ' • ' + esc(p.unit) : ''}</span></div><div class="d">${esc(p.hint || p.group)}</div></div>
          <button class="small-btn" data-action="lib-add" data-idx="${idx}" ${exists ? 'disabled style="opacity:.45"' : ''}>${exists ? `${icon('check', 15)} Добавлено` : `${icon('plus', 15)} Добавить`}</button></div>`;
        }).join('')}
      </div>
    </div>` : ''}

    <div class="divider-label">Категории (папки)</div>
    <div class="card">
      <button class="btn primary block" data-action="category-add" style="margin-bottom:10px">${icon('plus', 18)} Новая категория</button>
      ${state.categories.map((c) => `
        <div class="set-row"><span class="cat-dot" style="background:${esc(c.color)}"></span>
          <div class="lbl"><div class="t"><span class="inline-ic" style="color:${esc(c.color)}">${categoryIcon(c.icon, 18)}</span> ${esc(c.name)}</div><div class="d">${state.items.filter((i) => i.categoryId === c.id).length} товаров • полей категории: ${state.fields.filter((f) => f.categoryId === c.id).length}</div></div>
          <button class="small-btn" data-action="category-edit" data-id="${c.id}" aria-label="Изменить категорию">${icon('pencil', 16)}</button>
          <button class="small-btn danger" data-action="category-delete" data-id="${c.id}" aria-label="Удалить категорию">${icon('trash', 16)}</button>
        </div>`).join('')}
    </div>

    ${s.discountsEnabled ? `
    <div class="divider-label">Клиенты — постоянные покупатели</div>
    <div class="card">
      <p class="hint-text" style="margin-top:0">Кому делаете скидки. Личная скидка клиента подставится сама при продаже (можно поправить на месте). Продажи и скидки по каждому покупателю считаются автоматически по журналу движений.</p>
      <button class="btn primary block" data-action="client-add" style="margin-bottom:10px">${icon('plus', 18)} Новый клиент</button>
      ${(state.clients ?? []).length ? (state.clients ?? []).map((c) => {
        const cs = salesByClient.get(c.id) ?? salesByClient.get(`name:${c.name}`);
        return `<div class="set-row">
          <div class="lbl"><div class="t"><span class="inline-ic">${icon('users', 16)}</span> ${esc(c.name)}</div>
          <div class="d">${esc(c.phone || 'без телефона')} • скидка ${fmtQty(c.discountPct)}% • продаж: ${cs?.sales ?? 0} • куплено на ${money(cs?.revenue ?? 0)} • скидок дадено: ${money(cs?.discountTotal ?? 0)}</div></div>
          <button class="small-btn" data-action="client-edit" data-id="${c.id}" aria-label="Изменить клиента">${icon('pencil', 16)}</button>
          <button class="small-btn danger" data-action="client-delete" data-id="${c.id}" aria-label="Удалить клиента">${icon('trash', 16)}</button>
        </div>`;
      }).join('') : '<div class="hint-text">Клиентов пока нет. Добавьте первого кнопкой выше — или просто укажите имя при продаже, оно запишется сюда само.</div>'}
    </div>` : ''}
    <div class="divider-label">Данные: экспорт, бэкап, импорт</div>
    <div class="card">
      <div class="btnrow" style="margin-bottom:8px">
        <button class="btn" data-action="export-csv">${icon('download', 18)} CSV для Excel</button>
        <button class="btn" data-action="backup">${icon('database', 18)} Бэкап JSON</button>
      </div>
      <button class="btn block" data-action="import-pick" style="margin-bottom:8px">${icon('upload', 18)} Импорт CSV или бэкапа</button>
      <input type="file" id="import-file" class="hidden-input" accept=".csv,.json,.txt,text/csv,application/json" />
      <div class="hint-text">CSV открывается в Excel/1С (разделитель «;», кириллица поддерживается). Бэкап JSON возвращает всё как было: товары, поля, историю.</div>
      <div class="btnrow" style="margin-top:12px">
        <button class="btn" data-action="load-demo">${icon('flask-conical', 18)} Демо-товары</button>
        <button class="btn" data-action="reset-settings">${icon('settings', 18)} Сброс настроек</button>
        <button class="btn danger" data-action="clear-all">${icon('trash', 18)} Очистить всё</button>
      </div>
    </div>

    <div class="divider-label">Обновления приложения</div>
    <div class="card">
      <div class="set-row"><div class="lbl"><div class="t">Установленная версия</div><div class="d">${esc(updateVersionLabel())}</div></div></div>
      ${switchHtml('set-toggle-autocheck', s.autoCheckUpdates, 'Проверять обновления при входе', 'Приложение само спросит GitHub, не вышел ли новый Xlone 1C. Нужен интернет; без сети просто пропустит.')}
      <div class="update-status">${updateStatusHtml()}</div>
      <div class="btnrow" style="margin-top:10px">
        <button class="btn" data-action="check-updates" ${updateStatus === 'checking' ? 'disabled' : ''}>${icon('refresh-cw', 17)} ${updateStatus === 'checking' ? 'Проверяем…' : 'Проверить обновления'}</button>
        ${pendingUpdate ? `<button class="btn primary" data-action="open-update">${icon('download', 17)} Обновить до ${esc(pendingUpdate.tag.replace('xlone1c-v', 'v'))}</button>` : ''}
      </div>
      <div class="hint-text" style="margin-top:10px">${icon('shield-check', 14)} Обновление ставится поверх текущего APK той же подписью: товары, настройки и история движений сохраняются автоматически. Перед обновлением можно одним нажатием сохранить резервную копию JSON.</div>
    </div>

    <div class="divider-label">О приложении</div>
    <div class="card">
      <div class="set-row"><div class="lbl"><div class="t">Xlone 1C v${APP_VERSION}</div><div class="d">Карманная 1С для одного человека: товары, оборудование и сантехника. Расчётное ядро — Rust (rust-core), интерфейс и хранение — локально на телефоне, без интернета и серверов.</div></div></div>
      <div class="set-row"><div class="lbl"><div class="t">Прямая ссылка на APK</div><div class="d" style="word-break:break-all">${RELEASES_URL}</div></div>
        <button class="small-btn" data-action="copy-apk-link">Копировать</button></div>
      <div class="set-row"><div class="lbl"><div class="t">Сейчас на складе</div><div class="d">${state.items.length} товаров • ${state.movements.length} движений • ${state.fields.length} полей • ${state.categories.length} категорий</div></div></div>
    </div>
    <div style="height:6px"></div>
  </div>`;
}

// ---------------- Модалки ----------------

function modalHtml(): string {
  if (!modal) return '';
  const m = modal;
  if (m.kind === 'confirm') {
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${esc(m.title)}</h3>
      <div class="sheet-sub">${esc(m.text)}</div>
      <div class="actions">
        <button class="btn" data-action="modal-close">Отмена</button>
        <button class="btn ${m.danger ? 'danger' : 'primary'}" data-action="modal-confirm">${esc(m.confirmLabel)}</button>
      </div></div></div>`;
  }
  if (m.kind === 'prompt') {
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${esc(m.title)}</h3>
      <label class="flabel" for="prompt-input">${esc(m.label)}</label>
      <input id="prompt-input" type="text" placeholder="${esc(m.placeholder)}" />
      <div class="actions"><button class="btn" data-action="modal-close">Отмена</button>
      <button class="btn primary" data-action="prompt-ok">Готово</button></div></div></div>`;
  }
  if (m.kind === 'photoView') {
    const ph = editor?.draft.photos ?? [];
    if (!ph.length) return '';
    const idx = Math.min(Math.max(0, m.index), ph.length - 1);
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <div class="photo-view-head">
        <button class="small-btn danger" data-action="photo-view-delete">${icon('trash', 15)} Удалить</button>
        <span>${idx + 1} из ${ph.length}</span>
        <button class="small-btn" data-action="modal-close" aria-label="Закрыть">${icon('x', 17)}</button>
      </div>
      <img class="photo-view-img" src="${ph[idx]}" alt="" />
      ${ph.length > 1 ? `<div class="photo-view-nav">
        <button class="btn" data-action="photo-view-prev">${icon('chevron-left', 18)} Назад</button>
        <button class="btn" data-action="photo-view-next">Далее ${icon('chevron-right', 18)}</button>
      </div>` : ''}
    </div></div>`;
  }
  if (m.kind === 'clientEdit') {
    const c = m.clientId ? clientById(state, m.clientId) : undefined;
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${icon('users', 19)} ${c ? 'Постоянный покупатель' : 'Новый клиент'}</h3>
      <label class="flabel" for="cl-name">Имя / название *</label>
      <input id="cl-name" type="text" value="${esc(c?.name ?? '')}" placeholder="Например, Нурлан — сантехник" />
      <label class="flabel" for="cl-phone">Телефон</label>
      <input id="cl-phone" type="tel" value="${esc(c?.phone ?? '')}" placeholder="+7 ..." />
      <label class="flabel" for="cl-discount">Личная скидка по умолчанию, %</label>
      <input id="cl-discount" type="number" inputmode="decimal" step="any" min="0" max="100" value="${c?.discountPct || ''}" placeholder="0 — без скидки" />
      <div class="hint-text">Подставится в продажу автоматически, когда выберете этого клиента. В самой продаже скидку всегда можно изменить.</div>
      <label class="flabel" for="cl-note">Заметка</label>
      <input id="cl-note" type="text" value="${esc(c?.note ?? '')}" placeholder="Необязательно" />
      <div class="actions">
        <button class="btn" data-action="modal-close">Отмена</button>
        <button class="btn primary" data-action="client-save" data-id="${c?.id ?? ''}">${icon('check', 16)} Сохранить</button>
      </div></div></div>`;
  }
  if (m.kind === 'update') {
    if (!pendingUpdate) return '';
    const notes = pendingUpdate.body.replace(/[#>*`]/g, '').trim().slice(0, 700);
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${icon('package-check', 20)} Обновление ${esc(pendingUpdate.tag.replace('xlone1c-v', 'v'))}</h3>
      <div class="sheet-sub">${esc(pendingUpdate.name)}</div>
      ${notes ? `<div class="update-notes">${esc(notes)}</div>` : ''}
      <div class="hint-text">${icon('shield-check', 14)} Все данные (товары, настройки, история) сохранятся: новый APK ставится поверх с той же подписью. На всякий случай можно сначала скачать резервную копию JSON. Android может один раз попросить разрешение на установку из этого приложения — включите его на экране настроек и вернитесь сюда: загрузка продолжится автоматически.</div>
      <div class="actions" style="flex-direction:column;align-items:stretch">
        <button class="btn primary" data-action="update-with-backup">${icon('database', 17)} Бэкап — и обновить</button>
        <button class="btn" data-action="update-direct">${icon('download', 17)} Обновить без бэкапа</button>
        <button class="btn" data-action="modal-close">Позже</button>
      </div></div></div>`;
  }
  if (m.kind === 'movement') {
    const item = itemById(state, m.itemId);
    if (!item) return '';
    const titles: Record<MovementType, string> = { in: 'Приход', out: 'Расход', adjust: 'Инвентаризация', writeoff: 'Списание' };
    const reasons: Record<MovementType, string[]> = {
      in: ['Поставка', 'Возврат', 'Произведено'],
      out: ['Продажа', 'Установка у клиента', 'Передача в работу'],
      adjust: ['Пересчёт склада', 'Исправление ошибки'],
      writeoff: ['Брак', 'Порча', 'Устарело'],
    };
    const isAdjust = m.type === 'adjust';
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${titles[m.type]}</h3>
      <div class="sheet-sub">${esc(item.name)} • сейчас на складе: <b>${fmtQty(item.qty)} ${esc(item.unit)}</b>${state.settings.packsEnabled && item.perPack > 0 ? ` • упаковка: ${fmtQty(item.perPack)} ${esc(item.unit)}/кор` : ''}</div>
      <label class="flabel" for="mov-qty">${isAdjust ? 'Новый остаток' : 'Количество'} (${esc(item.unit)})</label>
      <div class="qty-stepper">
        <button data-action="mov-step" data-delta="-1">−</button>
        <input id="mov-qty" type="number" inputmode="decimal" step="any" min="0" value="${isAdjust ? item.qty : 1}" />
        <button data-action="mov-step" data-delta="1">+</button>
      </div>
      ${state.settings.packsEnabled && item.perPack > 0 ? `<div class="select-chips">
        <button data-action="mov-pack" data-mult="1">+1 кор. (${fmtQty(item.perPack)})</button>
        <button data-action="mov-pack" data-mult="2">+2 кор.</button>
        <button data-action="mov-pack" data-mult="5">+5 кор.</button>
        <button data-action="mov-pack" data-mult="10">+10 кор.</button>
      </div>` : ''}
      ${m.type === 'out' && state.settings.discountsEnabled ? `
      <div class="discount-box">
        <div class="flabel" style="margin-top:0">${icon('percent', 15)} Скидка покупателю (необязательно)</div>
        <div class="two-col">
          <div><label class="flabel" style="margin-top:0" for="mov-discount-pct">Скидка, %</label><input id="mov-discount-pct" type="number" inputmode="decimal" step="any" min="0" max="100" placeholder="0" /></div>
          <div><label class="flabel" style="margin-top:0" for="mov-discount-amt">или сумма, ${esc(state.settings.currency)}</label><input id="mov-discount-amt" type="number" inputmode="decimal" step="any" min="0" placeholder="0" /></div>
        </div>
        <div class="hint-text" id="mov-discount-hint">${discountHintHtml(item, 1, 0)}</div>
        <label class="flabel" for="mov-client">Клиент — кому продаётся</label>
        <input id="mov-client" type="text" list="client-list" placeholder="Начните вводить имя постоянного покупателя" autocomplete="off" />
        <datalist id="client-list">${(state.clients ?? []).map((c) => `<option value="${esc(c.name)}">${esc(c.phone)}${c.discountPct ? ` • скидка ${fmtQty(c.discountPct)}%` : ''}</option>`).join('')}</datalist>
        <div class="hint-text">Выберите постоянного покупателя из списка — подставится его личная скидка (можно поправить на месте). Новое имя само запишется в клиенты.</div>
      </div>` : ''}
      <label class="flabel" for="mov-reason">Причина</label>
      <input id="mov-reason" type="text" list="mov-reasons" placeholder="Например, поставка от Itap" />
      <datalist id="mov-reasons">${reasons[m.type].map((r) => `<option value="${esc(r)}" />`).join('')}</datalist>
      <div class="select-chips">${reasons[m.type].map((r) => `<button data-action="mov-reason-chip" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      <label class="flabel" for="mov-note">Заметка</label>
      <input id="mov-note" type="text" placeholder="Необязательно" />
      <div class="actions">
        <button class="btn" data-action="modal-close">Отмена</button>
        <button class="btn primary" data-action="movement-apply" data-type="${m.type}" data-id="${item.id}">Сохранить</button>
      </div></div></div>`;
  }
  if (m.kind === 'filter') {
    const brands = distinctBrands(state);
    const seg = (v: string, label: string) => `<button class="${filter.status === v ? 'sel' : ''}" data-action="filter-status" data-v="${v}">${label}</button>`;
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${icon('sliders-horizontal', 19)} Фильтры товаров</h3>
      <label class="flabel">Наличие</label>
      <div class="select-chips">${seg('all', 'Все')}${seg('in', 'В наличии')}${seg('low', 'Заканчивается')}${seg('out', 'Нет в наличии')}</div>
      <div class="two-col">
        <div><label class="flabel" for="flt-min">Цена продажи от</label><input id="flt-min" type="number" inputmode="decimal" min="0" placeholder="—" value="${filter.minPrice ?? ''}" /></div>
        <div><label class="flabel" for="flt-max">Цена продажи до</label><input id="flt-max" type="number" inputmode="decimal" min="0" placeholder="—" value="${filter.maxPrice ?? ''}" /></div>
      </div>
      <label class="flabel" for="flt-brand">Бренд</label>
      <select id="flt-brand"><option value="">Любой</option>${brands.map((b) => `<option value="${esc(b)}" ${filter.brand === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
      <div class="switch-row"><span class="lbl"><span class="t">Показывать архивные</span></span>
        <button class="switch ${filter.showArchived ? 'on' : ''}" data-action="filter-archived" data-on="${filter.showArchived}"></button></div>
      <div class="actions">
        <button class="btn danger" data-action="filter-reset">Сбросить</button>
        <button class="btn primary" data-action="filter-apply">Применить</button>
      </div></div></div>`;
  }
  if (m.kind === 'scanner') {
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${icon('scan-barcode', 19)} Сканирование штрихкода</h3>
      <div class="sheet-sub">Наведите камеру на штрихкод товара. Если камера недоступна — просто введите код вручную ниже.</div>
      <div class="scan-frame"><video id="scan-video" class="scanner-video" playsinline muted></video><div class="scan-line"></div></div>
      <div class="hint-text" id="scan-status">Запускаем камеру…</div>
      <label class="flabel" for="scan-manual">Или введите вручную</label>
      <div style="display:flex;gap:8px"><input id="scan-manual" type="text" inputmode="numeric" placeholder="460..." style="flex:1" />
      <button class="btn primary" data-action="scanner-manual-ok">OK</button></div>
      <div class="actions"><button class="btn" data-action="modal-close">Закрыть</button></div>
      </div></div>`;
  }
  if (m.kind === 'fieldEdit') {
    const existing = m.fieldId ? state.fields.find((f) => f.id === m.fieldId) : undefined;
    const f: FieldDef = existing ?? makeFieldDef({ label: '', type: 'text', categoryId: null });
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${existing ? 'Изменить поле' : 'Новое поле товара'}</h3>
      <div class="sheet-sub">Например: «Диаметр DN» (тип Диаметр), «Штук в коробке» (целое число) или список «Материал» со своими вариантами.</div>
      <label class="flabel" for="fe-label">Название поля *</label>
      <input id="fe-label" type="text" placeholder="Диаметр DN" value="${esc(f.label)}" />
      <label class="flabel" for="fe-type">Тип поля</label>
      <select id="fe-type">${(Object.keys(FIELD_TYPE_LABELS) as FieldType[]).map((t) => `<option value="${t}" ${f.type === t ? 'selected' : ''}>${FIELD_TYPE_LABELS[t]}</option>`).join('')}</select>
      <div class="two-col">
        <div><label class="flabel" for="fe-unit">Единица</label><input id="fe-unit" type="text" placeholder="мм, бар, шт/кор" value="${esc(f.unit ?? '')}" /></div>
        <div><label class="flabel" for="fe-category">Применяется к</label>
          <select id="fe-category"><option value="">Всем товарам</option>${state.categories.map((c) => `<option value="${c.id}" ${f.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      </div>
      <label class="flabel" for="fe-options">Варианты для списка (через запятую или с новой строки)</label>
      <textarea id="fe-options" rows="3" placeholder="Наружная, Внутренняя, Накидная гайка">${esc((f.options ?? []).join(', '))}</textarea>
      <label class="flabel" for="fe-placeholder">Подсказка / placeholder</label>
      <input id="fe-placeholder" type="text" value="${esc(f.placeholder ?? '')}" placeholder="Например, 20 или 3/4" />
      <label class="flabel" for="fe-default">Значение по умолчанию</label>
      <input id="fe-default" type="text" value="${esc(f.defaultValue ?? '')}" placeholder="Необязательно" />
      <div class="switch-row"><span class="lbl"><span class="t">Показывать в списке товаров</span></span>
        <button class="switch ${f.inList === false ? '' : 'on'}" data-action="fe-switch" data-field="inList" data-on="${f.inList === false ? 'false' : 'true'}"></button></div>
      <div class="switch-row"><span class="lbl"><span class="t">Обязательное поле</span></span>
        <button class="switch ${f.required ? 'on' : ''}" data-action="fe-switch" data-field="required" data-on="${f.required ? 'true' : 'false'}"></button></div>
      <div class="actions">
        <button class="btn" data-action="modal-close">Отмена</button>
        <button class="btn primary" data-action="field-save" data-id="${existing?.id ?? ''}">${existing ? 'Сохранить поле' : 'Создать поле'}</button>
      </div></div></div>`;
  }
  if (m.kind === 'categoryEdit') {
    const existing = m.categoryId ? categoryById(state, m.categoryId) : undefined;
    const iconValue = normalizeCategoryIcon(existing?.icon ?? 'package');
    const color = existing?.color ?? '#0B5FFF';
    return `<div class="overlay"><div class="sheet"><div class="grab"></div>
      <h3 class="sheet-title">${existing ? 'Категория' : 'Новая категория'}</h3>
      <label class="flabel" for="ce-name">Название</label>
      <input id="ce-name" type="text" placeholder="Например, Радиаторы и котлы" value="${esc(existing?.name ?? '')}" />
      <label class="flabel">Значок</label>
      <div class="select-chips" id="ce-icons">${CATEGORY_ICON_KEYS.map((icKey) => `<button data-action="ce-icon" data-v="${icKey}" class="${icKey === iconValue ? 'sel' : ''}" aria-label="${icKey}">${icon(icKey, 20)}</button>`).join('')}</div>
      <input type="hidden" id="ce-icon-value" value="${esc(iconValue)}" />
      <label class="flabel">Цвет</label>
      <div class="select-chips" id="ce-colors">${CATEGORY_COLORS.map((col) => `<button data-action="ce-color" data-v="${col}" class="${col === color ? 'sel' : ''}" style="min-width:44px"><span style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${col};vertical-align:-3px"></span></button>`).join('')}</div>
      <input type="hidden" id="ce-color-value" value="${esc(color)}" />
      <div class="actions">
        <button class="btn" data-action="modal-close">Отмена</button>
        <button class="btn primary" data-action="category-save" data-id="${existing?.id ?? ''}">Сохранить</button>
      </div></div></div>`;
  }
  return '';
}

// ---------------- Сканер ----------------

function stopScanner(): void {
  window.clearInterval(scanTimer);
  scanTimer = undefined;
  try { scanStream?.getTracks().forEach((t) => t.stop()); } catch { /* noop */ }
  scanStream = null;
}

async function startScanner(): Promise<void> {
  const video = rootEl?.querySelector<HTMLVideoElement>('#scan-video');
  const status = rootEl?.querySelector('#scan-status');
  if (!video || !status) return;
  const Detector = (window as unknown as { BarcodeDetector?: new (opts?: { formats: string[] }) => { detect(s: HTMLVideoElement): Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
  try { window.AndroidBridge?.requestCamera?.(); } catch { /* noop */ }
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    video.srcObject = scanStream;
    await video.play().catch(() => undefined);
  } catch {
    status.textContent = 'Камера недоступна в этом браузере/приложении — введите штрихкод вручную ниже.';
    return;
  }
  if (!Detector) {
    status.textContent = 'Детектор штрихкодов не поддерживается здесь — введите код вручную ниже (на Android в Chrome обычно работает).';
    return;
  }
  try {
    const detector = new Detector({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'itf', 'qr_code'] });
    status.textContent = 'Наведите камеру на штрихкод…';
    scanTimer = window.setInterval(async () => {
      try {
        const codes = await detector.detect(video);
        const raw = codes[0]?.rawValue;
        if (raw) deliverScan(raw);
      } catch { /* noop */ }
    }, 350);
  } catch {
    status.textContent = 'Детектор не запустился — введите код вручную.';
  }
}

function deliverScan(raw: string): void {
  const targetKind = modal?.kind === 'scanner' ? modal.target : 'barcode';
  stopScanner();
  modal = null;
  if (targetKind === 'search') {
    filter.query = raw;
    view = 'items';
    render('search-input');
    const items = filterItems(state, filter);
    showToast(items.length ? `Найдено по штрихкоду: ${items.length}` : 'Товар с таким штрихкодом не найден');
    return;
  }
  render();
  const input = rootEl?.querySelector<HTMLInputElement>('#f-barcode');
  if (input) input.value = raw;
  showToast(`Штрихкод: ${raw}`);
}

// ---------------- Экспорт/импорт ----------------

function doExportCsv(): void {
  const csv = exportCsv(state);
  saveFileToDevice(`xlone1c-export-${stampNow()}.csv`, csv, 'text/csv;charset=utf-8');
  showToast('CSV сохранён в загрузки (Downloads/Xlone1C на телефоне)');
}
function updateVersionLabel(): string {
  const nv = appVersionNative();
  return nv ? `v${nv}` : `v${APP_VERSION}`;
}

function updateStatusHtml(): string {
  if (updateStatus === 'checking') return 'Проверяем свежие релизы на GitHub…';
  if (updateStatus === 'available' && pendingUpdate) {
    return `Доступна версия ${esc(pendingUpdate.tag.replace('xlone1c-v', 'v'))} — обновиться можно прямо сейчас, кнопка рядом.`;
  }
  if (updateStatus === 'latest') {
    const when = updateCheckedAt ? new Date(updateCheckedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
    return `Установлена последняя версия.${when ? ` Проверено сегодня в ${when}.` : ''}`;
  }
  if (updateStatus === 'error') return `Не удалось проверить: ${esc(updateError)}. Нужен интернет — попробуйте ещё раз.`;
  return 'В этом запуске обновления ещё не проверялись.';
}

async function refreshUpdateCheck(manual: boolean): Promise<void> {
  if (updateStatus === 'checking') return;
  updateStatus = 'checking';
  updateError = '';
  if (view === 'settings') render();
  try {
    const native = appVersionNative();
    const currentTag = /^1\.0\.\d+$/.test(native) ? `xlone1c-v${native}` : CURRENT_TAG;
    const info = await checkForUpdates(currentTag);
    pendingUpdate = info;
    updateStatus = info ? 'available' : 'latest';
    updateCheckedAt = Date.now();
    if (manual) showToast(info ? `Доступно обновление ${info.tag.replace('xlone1c-v', 'v')}` : 'Установлена последняя версия');
  } catch (e) {
    updateStatus = 'error';
    updateError = e instanceof Error ? e.message : 'ошибка сети';
    if (manual) showToast(`Не удалось проверить обновления: ${updateError}`);
  }
  if (view !== 'editor') render();
}

function startUpdateInstall(withBackup: boolean): void {
  if (!pendingUpdate) return;
  if (withBackup) doBackup();
  const ok = downloadUpdate(pendingUpdate.apkUrl);
  if (ok) showToast('Загружаю обновление… Если Android попросит разрешение на установку — включите его и вернитесь в приложение: всё продолжится само.');
  else showToast('Открыл страницу загрузки — скачайте APK и установите поверх: данные сохранятся.');
  render();
}

function readDiscountInputs(): { pct: number; amount: number; hasAmount: boolean } {
  const pctEl = rootEl?.querySelector<HTMLInputElement>('#mov-discount-pct');
  const amtEl = rootEl?.querySelector<HTMLInputElement>('#mov-discount-amt');
  const amtRaw = amtEl?.value.trim() ?? '';
  return {
    pct: Number(pctEl?.value ?? 0) || 0,
    amount: Number(amtRaw) || 0,
    hasAmount: amtRaw !== '',
  };
}

function discountHintHtml(item: Item, qtyAbs: number, pct: number, amount?: number): string {
  if (!(item.priceSell > 0)) {
    return 'Цена продажи не задана — укажите её в карточке товара, и скидка посчитается от неё.';
  }
  const base = qtyAbs * item.priceSell;
  const amt = amount !== undefined ? Math.min(Math.max(0, amount), base) : (base * Math.max(0, pct)) / 100;
  const pctShown = amount !== undefined && base > 0 ? (amt / base) * 100 : pct;
  if (amt > 0) {
    return `По прайсу: <b>${money(base)}</b> • скидка <b>−${money(amt)}</b> (${fmtQty(pctShown)}%) • к оплате: <b>${money(base - amt)}</b>`;
  }
  return `По прайсу: <b>${money(base)}</b> (${money(item.priceSell)} × ${fmtQty(qtyAbs)} ${esc(item.unit)})`;
}

function updateDiscountHint(): void {
  const hint = rootEl?.querySelector('#mov-discount-hint');
  const m = modal;
  if (!hint || !m || m.kind !== 'movement') return;
  const item = itemById(state, m.itemId);
  if (!item) return;
  const clientEl = rootEl?.querySelector<HTMLInputElement>('#mov-client');
  const pctEl = rootEl?.querySelector<HTMLInputElement>('#mov-discount-pct');
  const cname = clientEl?.value.trim() ?? '';
  const cli = cname ? findClientByName(state, cname) : undefined;
  if (cli && cli.discountPct > 0 && pctEl && !(Number(pctEl.value) > 0)) {
    pctEl.value = String(cli.discountPct);
  }
  const qty = Math.abs(Number(rootEl?.querySelector<HTMLInputElement>('#mov-qty')?.value ?? 0) || 0);
  const d = readDiscountInputs();
  hint.innerHTML = discountHintHtml(item, qty, d.pct, d.hasAmount ? d.amount : undefined);
}

function doBackup(): void {
  saveFileToDevice(`xlone1c-backup-${stampNow()}.json`, exportBackupJson(state), 'application/json');
  showToast('Бэкап сохранён. Импорт — в Настройки → Данные.');
}
function handleImportFile(file: File): void {
  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result ?? '');
    try {
      const lowerName = file.name.toLowerCase();
      const trimmed = text.trimStart();
      if (lowerName.endsWith('.json') || trimmed.startsWith('{')) {
        const doImport = () => {
          state = importBackupJson(text);
          filter = defaultFilter(state.settings.defaultSort);
          persist();
          view = 'home';
          render();
          showToast('Бэкап восстановлен: товаров ' + state.items.length);
        };
        if (state.items.length && state.settings.confirmDelete) {
          openConfirm('Заменить данные бэкапом?', 'Текущие товары будут заменены содержимым файла. Рекомендуем сначала сделать свой бэкап.', 'Восстановить', doImport);
        } else doImport();
        return;
      }
      const added = importCsv(state, text);
      persist();
      render();
      showToast(added ? `Импортировано товаров: ${added}` : 'В CSV не нашлось товаров. Первая строка — заголовки: Название;Артикул;...');
    } catch (e) {
      showToast(`Ошибка импорта: ${e instanceof Error ? e.message : 'неверный файл'}`);
    }
  };
  reader.readAsText(file);
}

async function resizePhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(new Error('file'));
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('image'));
    i.src = dataUrl;
  });
  const max = 800;
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.72);
}

// ---------------- События ----------------

function onClick(ev: MouseEvent): void {
  const target = ev.target as HTMLElement;
  const btn = target.closest<HTMLElement>('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action ?? '';
  const id = btn.dataset.id ?? '';

  switch (action) {
    case 'goto': {
      view = (btn.dataset.view as View) ?? 'home';
      editor = null;
      render();
      break;
    }
    case 'toggle-prices':
      state.settings.hidePrices = !state.settings.hidePrices;
      persist(); render(); break;
    case 'add-item':
      openEditor(); break;
    case 'open-item':
      if (target.closest('.quick-actions') || target.closest('.fav-btn')) break;
      openEditor(id); break;
    case 'toggle-fav': {
      const item = itemById(state, id);
      if (item) { updateItem(state, id, { favorite: !item.favorite }); persist(); render(); }
      break;
    }
    case 'cat-chip':
      filter.categoryId = btn.dataset.cat ?? '';
      render(); break;
    case 'list-mode':
      listMode = (btn.dataset.mode as ListMode) ?? 'cards';
      render(); break;
    case 'reset-filter':
      filter = defaultFilter(state.settings.defaultSort);
      catalogResetKey++;
      render(); break;
    case 'open-filter':
      modal = { kind: 'filter' }; render(); break;
    case 'filter-status':
      filter.status = btn.dataset.v as ItemFilter['status'];
      render(); break;
    case 'filter-archived':
      filter.showArchived = btn.dataset.on !== 'true';
      btn.dataset.on = String(filter.showArchived);
      btn.classList.toggle('on', filter.showArchived);
      break;
    case 'filter-reset':
      filter = { ...defaultFilter(state.settings.defaultSort), query: filter.query, categoryId: filter.categoryId };
      modal = null; render(); showToast('Фильтры сброшены'); break;
    case 'filter-apply': {
      const minV = rootEl?.querySelector<HTMLInputElement>('#flt-min')?.value ?? '';
      const maxV = rootEl?.querySelector<HTMLInputElement>('#flt-max')?.value ?? '';
      filter.minPrice = minV === '' ? null : Number(minV);
      filter.maxPrice = maxV === '' ? null : Number(maxV);
      filter.brand = rootEl?.querySelector<HTMLSelectElement>('#flt-brand')?.value ?? '';
      modal = null; render(); break;
    }
    case 'mov':
      modal = { kind: 'movement', itemId: id, type: (btn.dataset.type as MovementType) ?? 'in' };
      render(); break;
    case 'mov-step': {
      const input = rootEl?.querySelector<HTMLInputElement>('#mov-qty');
      if (input) {
        const cur = Number(input.value) || 0;
        const next = Math.max(0, cur + Number(btn.dataset.delta ?? 1));
        input.value = String(Math.round(next * 1000) / 1000);
      }
      break;
    }
    case 'mov-pack': {
      const pk = modal?.kind === 'movement' ? itemById(state, modal.itemId) : undefined;
      const input = rootEl?.querySelector<HTMLInputElement>('#mov-qty');
      if (pk && input && modal?.kind === 'movement') {
        const packsQty = Number(btn.dataset.mult ?? 1) * pk.perPack;
        const cur = Number(input.value) || 0;
        input.value = String(modal.type === 'in' ? cur + packsQty : packsQty);
      }
      break;
    }
    case 'mov-reason-chip': {
      const input = rootEl?.querySelector<HTMLInputElement>('#mov-reason');
      if (input) input.value = btn.dataset.v ?? '';
      break;
    }
    case 'movement-apply': {
      const type = btn.dataset.type as MovementType;
      const input = rootEl?.querySelector<HTMLInputElement>('#mov-qty');
      const qty = Number(input?.value ?? 0);
      if (!(qty > 0) && type !== 'adjust') { showToast('Укажите количество больше нуля'); break; }
      const item = itemById(state, id);
      if (item && !state.settings.allowNegativeStock && (type === 'out' || type === 'writeoff') && qty > item.qty) {
        showToast(`Нельзя списать больше, чем на складе: ${fmtQty(item.qty)} ${item.unit}. Включите «Разрешать остаток в минус» в настройках, если так задумано.`);
        break;
      }
      const dIn = readDiscountInputs();
      const clientNameRaw = rootEl?.querySelector<HTMLInputElement>('#mov-client')?.value.trim() ?? '';
      let clientId: string | undefined;
      let clientName: string | undefined;
      let discountPct = dIn.pct;
      if (type === 'out' && state.settings.discountsEnabled) {
        const cli = clientNameRaw ? resolveClient(state, clientNameRaw) : null;
        if (cli) {
          clientId = cli.id;
          clientName = cli.name;
          if (!(discountPct > 0) && !dIn.hasAmount && cli.discountPct > 0) discountPct = cli.discountPct;
        }
      }
      const mv = applyMovement(state, id, {
        type, qty,
        reason: rootEl?.querySelector<HTMLInputElement>('#mov-reason')?.value ?? '',
        note: rootEl?.querySelector<HTMLInputElement>('#mov-note')?.value ?? '',
        ...(type === 'out' && state.settings.discountsEnabled ? {
          discountPct,
          discountAmount: dIn.hasAmount ? dIn.amount : undefined,
          clientId,
          clientName,
        } : {}),
      });
      persist();
      const wasEditor = view === 'editor';
      modal = null;
      if (wasEditor && editor) {
        editor.oldQty = item?.qty;
        if (editor.draft) editor.draft.qty = item?.qty ?? editor.draft.qty;
      }
      render();
      showToast(mv ? `${mv.itemName}: ${mv.qtyDelta > 0 ? '+' : ''}${fmtQty(mv.qtyDelta)} ${mv.unit} • осталось ${fmtQty(mv.qtyAfter)}${mv.discountAmount && mv.discountAmount > 0 ? ` • скидка −${money(mv.discountAmount)}${mv.clientName ? ` (${mv.clientName})` : ''}` : ''}` : 'Не получилось');
      break;
    }
    case 'undo-movement': {
      const mv = undoLastMovement(state);
      persist(); render();
      showToast(mv ? `Отменено: ${mv.itemName}` : 'Нечего отменять');
      break;
    }
    case 'mov-type-filter':
      movementTypeFilter = btn.dataset.v ?? 'all';
      render(); break;
    case 'mov-clear-item':
      movementItemFilter = null;
      render(); break;

    // Редактор
    case 'editor-back':
      editor = null; view = 'items'; render(); break;
    case 'ed-switch': {
      const field = btn.dataset.field ?? '';
      const next = btn.dataset.on !== 'true';
      btn.dataset.on = String(next);
      btn.classList.toggle('on', next);
      const lbl = btn.parentElement?.querySelector('.t');
      if (lbl && field === 'favorite') lbl.textContent = 'Избранное';
      // Сохраняем в draft сразу, чтобы не потерялось при перерисовке
      const d = harvestEditor();
      if (d && (field === 'favorite' || field === 'archived')) {
        const key = field as 'favorite' | 'archived';
        d[key] = next;
        if (editor) editor.draft = d;
      }
      break;
    }
    case 'dyn-bool': {
      const next = btn.dataset.on !== 'true';
      btn.dataset.on = String(next);
      btn.classList.toggle('on', next);
      const t = btn.parentElement?.querySelector('.t');
      if (t) t.textContent = next ? 'Да' : 'Нет';
      break;
    }
    case 'dyn-select': {
      const field = btn.dataset.field ?? '';
      const container = btn.parentElement;
      container?.querySelectorAll('button').forEach((b) => b.classList.remove('sel'));
      btn.classList.add('sel');
      const hidden = rootEl?.querySelector<HTMLInputElement>(`#dyn-${CSS.escape(field)}`);
      if (hidden) hidden.value = btn.dataset.value ?? '';
      break;
    }
    case 'dyn-diameter': {
      const wrap = btn.closest('.dyn-wrap');
      const input = wrap?.querySelector<HTMLInputElement>('input');
      if (input) {
        input.value = btn.dataset.value ?? '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      break;
    }
    case 'apply-markup': {
      const buyEl = rootEl?.querySelector<HTMLInputElement>('#f-buy');
      const sellEl = rootEl?.querySelector<HTMLInputElement>('#f-sell');
      const mkEl = rootEl?.querySelector<HTMLInputElement>('#f-markup');
      const buy = Number(buyEl?.value ?? 0);
      const mk = Number(mkEl?.value ?? 0);
      if (!buy) { showToast('Сначала укажите цену закупки'); break; }
      if (sellEl) sellEl.value = String(sellFromMarkup(buy, mk));
      sellEl?.dispatchEvent(new Event('input', { bubbles: true }));
      showToast(`Цена продажи: ${money(Number(sellEl?.value ?? 0))}`);
      break;
    }
    case 'pack-apply': {
      const boxes = Number(rootEl?.querySelector<HTMLInputElement>('#pk-boxes')?.value ?? 0);
      const loose = Number(rootEl?.querySelector<HTMLInputElement>('#pk-loose')?.value ?? 0);
      const perPack = Number(rootEl?.querySelector<HTMLInputElement>('#f-perpack')?.value ?? 0);
      if (!perPack && !boxes) { showToast('Укажите «Штук в упаковке» и число коробок'); break; }
      const total = fromPacks(boxes, perPack, loose);
      const qtyEl = rootEl?.querySelector<HTMLInputElement>('#f-qty');
      if (qtyEl) qtyEl.value = String(total);
      showToast(`Остаток: ${fmtQty(boxes)} кор. × ${fmtQty(perPack)} + ${fmtQty(loose)} = ${fmtQty(total)} шт`);
      break;
    }
    case 'photo-camera':
      rootEl?.querySelector<HTMLInputElement>('#photo-camera-input')?.click();
      break;
    case 'photo-gallery':
      rootEl?.querySelector<HTMLInputElement>('#photo-gallery-input')?.click();
      break;
    case 'photo-remove-one': {
      const d = harvestEditor();
      const idx = Number(btn.dataset.idx ?? -1);
      if (d && editor && idx >= 0) {
        const ph = [...(d.photos ?? itemPhotos(d))];
        ph.splice(idx, 1);
        d.photos = ph; d.photo = ph[0];
        editor.draft = d;
        render();
      }
      break;
    }
    case 'photo-remove-all': {
      const d = harvestEditor();
      if (d && editor) { d.photos = []; d.photo = undefined; editor.draft = d; render(); }
      break;
    }
    case 'photo-view':
      modal = { kind: 'photoView', index: Number(btn.dataset.idx ?? 0) };
      render();
      break;
    case 'photo-view-prev':
    case 'photo-view-next': {
      const m = modal;
      if (!m || m.kind !== 'photoView' || !editor) break;
      const ph = editor.draft.photos ?? [];
      if (!ph.length) break;
      const dir = btn.dataset.action === 'photo-view-next' ? 1 : -1;
      modal = { kind: 'photoView', index: (m.index + dir + ph.length) % ph.length };
      render();
      break;
    }
    case 'photo-view-delete': {
      const m = modal;
      if (!m || m.kind !== 'photoView' || !editor) break;
      const d = harvestEditor();
      if (!d) break;
      const ph = [...(d.photos ?? [])];
      ph.splice(m.index, 1);
      d.photos = ph; d.photo = ph[0];
      editor.draft = d;
      modal = ph.length ? { kind: 'photoView', index: Math.min(m.index, ph.length - 1) } : null;
      render();
      break;
    }
    case 'add-category-quick':
      harvestEditor();
      modal = { kind: 'prompt', title: 'Новая категория', placeholder: 'Например, Радиаторы', label: 'Название категории' };
      promptCb = (v) => {
        const wasDraft = harvestEditor();
        const cat = addCategory(state, v);
        persist();
        if (wasDraft && editor) { editor.draft = { ...wasDraft, categoryId: cat.id }; }
        render();
        showToast(`Категория «${cat.name}» создана`);
      };
      render();
      rootEl?.querySelector<HTMLInputElement>('#prompt-input')?.focus();
      break;
    case 'item-save':
      saveEditor(); break;
    case 'item-duplicate': {
      if (!state.settings.confirmDelete || true) {
        const copy = duplicateItem(state, id);
        persist();
        if (copy) { showToast(`Создана копия: ${copy.name}`); openEditor(copy.id); }
      }
      break;
    }
    case 'item-share': {
      const item = itemById(state, id);
      if (!item) break;
      const cat = categoryById(state, item.categoryId);
      const extra = fieldsForItem(state.fields, item.categoryId)
        .map((f) => {
          const v = item.fields[f.id];
          return v === undefined || v === '' || v === 0 || v === false ? '' : `${f.label}: ${formatFieldDisplay(v, f.type === 'diameter' ? undefined : f.unit)}`;
        }).filter(Boolean).join('\n');
      const text = `${item.name}\nАртикул: ${item.sku || '—'}${item.brand ? `\nБренд: ${item.brand}` : ''}${cat ? `\nКатегория: ${cat.name}` : ''}
Остаток: ${fmtQty(item.qty)} ${item.unit}${item.perPack ? ` (упаковка ${fmtQty(item.perPack)} шт)` : ''}
Цена: ${item.priceSell ? money(item.priceSell) : '—'}${extra ? `\n${extra}` : ''}${item.location ? `\nМесто: ${item.location}` : ''}`;
      copyText(text, 'Карточка товара скопирована — вставьте куда угодно');
      break;
    }
    case 'item-history-all':
      movementItemFilter = id;
      movementTypeFilter = 'all';
      editor = null; view = 'movements'; render(); break;
    case 'item-delete': {
      const item = itemById(state, id);
      if (!item) break;
      const doDelete = () => {
        deleteItem(state, id);
        persist();
        editor = null; view = 'items';
        render();
        showToast('Товар удалён');
      };
      if (state.settings.confirmDelete) openConfirm('Удалить товар?', `«${item.name}» и его история будут удалены безвозвратно.`, 'Удалить', doDelete);
      else doDelete();
      break;
    }

    // Настройки
    case 'set-toggle-hideprices':
      state.settings.hidePrices = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-confirm':
      state.settings.confirmDelete = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-archived':
      state.settings.showArchived = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-showstock':
      state.settings.showStock = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-barcode':
      state.settings.barcodeScanner = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-packs':
      state.settings.packsEnabled = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-photos':
      state.settings.photosEnabled = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-fav':
      state.settings.favoritesEnabled = btn.dataset.on !== 'true';
      if (!state.settings.favoritesEnabled && filter.categoryId === 'fav') filter.categoryId = '';
      persist(); render(); break;
    case 'set-toggle-movtab':
      state.settings.movementsTab = btn.dataset.on !== 'true';
      if (!state.settings.movementsTab && view === 'movements') view = 'home';
      persist(); render(); break;
    case 'set-toggle-discounts':
      state.settings.discountsEnabled = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'client-add':
      modal = { kind: 'clientEdit' }; render(); break;
    case 'client-edit':
      modal = { kind: 'clientEdit', clientId: id }; render(); break;
    case 'client-save': {
      const cname = rootEl?.querySelector<HTMLInputElement>('#cl-name')?.value.trim() ?? '';
      if (!cname) { showToast('Укажите имя клиента'); break; }
      const cpatch = {
        name: cname,
        phone: rootEl?.querySelector<HTMLInputElement>('#cl-phone')?.value ?? '',
        discountPct: Number(rootEl?.querySelector<HTMLInputElement>('#cl-discount')?.value ?? 0) || 0,
        note: rootEl?.querySelector<HTMLInputElement>('#cl-note')?.value ?? '',
      };
      if (id) updateClient(state, id, cpatch); else addClient(state, cpatch);
      modal = null; persist(); render(); showToast('Клиент сохранён');
      break;
    }
    case 'client-delete': {
      const c = clientById(state, id);
      if (!c) break;
      const doDelClient = () => {
        deleteClient(state, id);
        persist(); render();
        showToast('Клиент удалён. Прошлые продажи останутся в истории с его именем.');
      };
      if (state.settings.confirmDelete) openConfirm('Удалить клиента?', `«${c.name}» исчезнет из списка постоянных покупателей. История его продаж и скидок в журнале движений сохранится.`, 'Удалить', doDelClient);
      else doDelClient();
      break;
    }
    case 'set-toggle-autobarcode':
      state.settings.autoBarcode = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-negstock':
      state.settings.allowNegativeStock = btn.dataset.on !== 'true'; persist(); render(); break;
    case 'set-toggle-autocheck':
      state.settings.autoCheckUpdates = btn.dataset.on !== 'true'; persist(); render();
      if (state.settings.autoCheckUpdates) void refreshUpdateCheck(true);
      break;
    case 'check-updates':
      void refreshUpdateCheck(true); break;
    case 'open-update':
      modal = { kind: 'update' }; render(); break;
    case 'update-direct':
      modal = null; startUpdateInstall(false); break;
    case 'update-with-backup':
      modal = null; startUpdateInstall(true); break;
    case 'reset-settings': {
      openConfirm('Сбросить настройки?', 'Все переключатели, тема и сортировка вернутся к стандартным. Товары, поля, категории и история не тронуты.', 'Сбросить', () => {
        const org = state.settings.orgName;
        state.settings = { ...defaultSettings(), orgName: org };
        listMode = state.settings.catalogView;
        if (!state.settings.movementsTab && view === 'movements') view = 'home';
        persist(); render(); showToast('Настройки сброшены');
      });
      break;
    }
    case 'toggle-library':
      showFieldLibrary = !showFieldLibrary; render(); break;
    case 'field-add':
      modal = { kind: 'fieldEdit' }; render(); break;
    case 'field-edit':
      modal = { kind: 'fieldEdit', fieldId: id }; render(); break;
    case 'field-toggle-list': {
      const f = state.fields.find((x) => x.id === id);
      if (f) { updateField(state, id, { inList: f.inList === false ? true : false }); persist(); render(); }
      break;
    }
    case 'field-delete': {
      const f = state.fields.find((x) => x.id === id);
      if (!f) break;
      const doDel = () => { deleteField(state, id); persist(); render(); showToast(`Поле «${f.label}» удалено`); };
      if (state.settings.confirmDelete) openConfirm('Удалить поле?', `Поле «${f.label}» исчезнет из всех товаров, а его значения будут очищены.`, 'Удалить поле', doDel);
      else doDel();
      break;
    }
    case 'lib-add': {
      const preset = FIELD_LIBRARY[Number(btn.dataset.idx ?? 0)];
      if (!preset) break;
      addField(state, makeFieldDef({ ...preset }));
      persist(); render();
      showToast(`Добавлено поле «${preset.label}»`);
      break;
    }
    case 'fe-switch': {
      const next = btn.dataset.on !== 'true';
      btn.dataset.on = String(next);
      btn.classList.toggle('on', next);
      break;
    }
    case 'field-save': {
      const label = rootEl?.querySelector<HTMLInputElement>('#fe-label')?.value.trim() ?? '';
      if (!label) { showToast('Укажите название поля'); break; }
      const type = (rootEl?.querySelector<HTMLSelectElement>('#fe-type')?.value ?? 'text') as FieldType;
      const optionsRaw = rootEl?.querySelector<HTMLTextAreaElement>('#fe-options')?.value ?? '';
      const options = optionsRaw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
      const inListBtn = rootEl?.querySelector<HTMLButtonElement>('button[data-field="inList"]');
      const reqBtn = rootEl?.querySelector<HTMLButtonElement>('button[data-field="required"]');
      const patch: Partial<FieldDef> = {
        label,
        type,
        unit: rootEl?.querySelector<HTMLInputElement>('#fe-unit')?.value.trim() || undefined,
        options: type === 'select' ? options : undefined,
        categoryId: rootEl?.querySelector<HTMLSelectElement>('#fe-category')?.value || null,
        placeholder: rootEl?.querySelector<HTMLInputElement>('#fe-placeholder')?.value.trim() || undefined,
        defaultValue: rootEl?.querySelector<HTMLInputElement>('#fe-default')?.value.trim() || undefined,
        inList: inListBtn?.dataset.on !== 'false',
        required: reqBtn?.dataset.on === 'true',
      };
      if (id) updateField(state, id, patch);
      else addField(state, makeFieldDef({ ...patch, label, type }));
      persist();
      modal = null; render();
      showToast(id ? 'Поле обновлено' : `Поле «${label}» создано`);
      break;
    }
    case 'category-add':
      modal = { kind: 'categoryEdit' }; render(); break;
    case 'category-edit':
      modal = { kind: 'categoryEdit', categoryId: id }; render(); break;
    case 'category-delete': {
      const c = categoryById(state, id);
      if (!c) break;
      const doDel = () => { deleteCategory(state, id); persist(); render(); showToast('Категория удалена, товары перенесены'); };
      if (state.settings.confirmDelete) openConfirm('Удалить категорию?', `Товары из «${c.name}» переедут в первую оставшуюся категорию, а поля категории станут общими.`, 'Удалить', doDel);
      else doDel();
      break;
    }
    case 'ce-icon': {
      rootEl?.querySelectorAll('#ce-icons button').forEach((b) => b.classList.remove('sel'));
      btn.classList.add('sel');
      const h = rootEl?.querySelector<HTMLInputElement>('#ce-icon-value');
      if (h) h.value = btn.dataset.v ?? 'package';
      break;
    }
    case 'ce-color': {
      rootEl?.querySelectorAll('#ce-colors button').forEach((b) => b.classList.remove('sel'));
      btn.classList.add('sel');
      const h = rootEl?.querySelector<HTMLInputElement>('#ce-color-value');
      if (h) h.value = btn.dataset.v ?? '#0B5FFF';
      break;
    }
    case 'category-save': {
      const name = rootEl?.querySelector<HTMLInputElement>('#ce-name')?.value.trim() ?? '';
      if (!name) { showToast('Укажите название категории'); break; }
      const icon = rootEl?.querySelector<HTMLInputElement>('#ce-icon-value')?.value ?? 'package';
      const color = rootEl?.querySelector<HTMLInputElement>('#ce-color-value')?.value ?? '#0B5FFF';
      if (id) updateCategory(state, id, { name, icon, color });
      else addCategory(state, name, icon, color);
      persist(); modal = null; render();
      showToast('Категория сохранена');
      break;
    }
    case 'export-csv': doExportCsv(); break;
    case 'backup': doBackup(); break;
    case 'import-pick':
      rootEl?.querySelector<HTMLInputElement>('#import-file')?.click();
      break;
    case 'load-demo': {
      const doLoad = () => { applyDemoData(state); persist(); render(); showToast('Демо-товары добавлены'); };
      if (state.items.length) openConfirm('Добавить демо-товары?', 'К текущим товарам добавятся примеры сантехники с диаметрами и упаковками.', 'Добавить', doLoad, false);
      else doLoad();
      break;
    }
    case 'clear-all': {
      const doClear = () => {
        state = createEmptyState(false);
        filter = defaultFilter(state.settings.defaultSort);
        movementItemFilter = null;
        persist(); view = 'home'; render();
        showToast('Склад очищен. Можно начинать с чистого листа');
      };
      openConfirm('Очистить весь склад?', 'Все товары, история и настройки будут удалены. Сначала лучше сделать бэкап!', 'Очистить всё', doClear);
      break;
    }
    case 'copy-apk-link':
      copyText(RELEASES_URL, 'Ссылка на APK скопирована');
      break;

    // Сканер
    case 'open-scanner-search':
      modal = { kind: 'scanner', target: 'search' }; render(); break;
    case 'open-scanner-barcode':
      harvestEditor();
      modal = { kind: 'scanner', target: 'barcode' }; render(); break;
    case 'scanner-manual-ok': {
      const v = rootEl?.querySelector<HTMLInputElement>('#scan-manual')?.value.trim() ?? '';
      if (v) deliverScan(v);
      else showToast('Введите штрихкод');
      break;
    }

    // Общие модалки
    case 'modal-close':
      modal = null; stopScanner(); render(); break;
    case 'modal-confirm': {
      const cb = confirmCb;
      modal = null; confirmCb = null;
      render();
      cb?.();
      break;
    }
    case 'prompt-ok': {
      const v = rootEl?.querySelector<HTMLInputElement>('#prompt-input')?.value.trim() ?? '';
      const cb = promptCb;
      modal = null; promptCb = null;
      if (!v) { render(); showToast('Введите название'); break; }
      cb?.(v);
      break;
    }
    default:
      break;
  }
}

function copyText(text: string, okMsg: string): void {
  const done = () => showToast(okMsg);
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}
function fallbackCopy(text: string, done: () => void): void {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    done();
  } catch { showToast('Не удалось скопировать'); }
}

function onInput(ev: Event): void {
  const t = ev.target as HTMLInputElement;
  // Подсказки в редакторе: диаметр и маржа, упаковка.
  if (t.id.startsWith('dyn-') && t.id.endsWith('-hint') === false) {
    const hint = rootEl?.querySelector(`#${CSS.escape(t.id)}-hint`);
    if (hint) hint.innerHTML = diameterHint(t.value);
    return;
  }
  if (t.id === 'mov-qty' || t.id === 'mov-discount-pct' || t.id === 'mov-discount-amt' || t.id === 'mov-client') {
    updateDiscountHint();
    return;
  }
  if (t.id === 'f-buy' || t.id === 'f-sell') {
    const buy = Number(rootEl?.querySelector<HTMLInputElement>('#f-buy')?.value ?? 0);
    const sell = Number(rootEl?.querySelector<HTMLInputElement>('#f-sell')?.value ?? 0);
    const hint = rootEl?.querySelector('#margin-hint');
    if (hint) hint.innerHTML = buy > 0 && sell > 0
      ? `Маржа <b>${fmtQty(marginPct(buy, sell))}%</b> • наценка <b>${fmtQty(markupPct(buy, sell))}%</b> • прибыль с ед. ${money(sell - buy)}`
      : 'Укажите закупку и продажу — посчитаем маржу автоматически.';
    return;
  }
  if (t.id === 'pk-boxes' || t.id === 'pk-loose' || t.id === 'f-perpack') {
    const boxes = Number(rootEl?.querySelector<HTMLInputElement>('#pk-boxes')?.value ?? 0);
    const loose = Number(rootEl?.querySelector<HTMLInputElement>('#pk-loose')?.value ?? 0);
    const perPack = Number(rootEl?.querySelector<HTMLInputElement>('#f-perpack')?.value ?? 0);
    const res = rootEl?.querySelector<HTMLInputElement>('#pk-result');
    if (res) res.value = boxes || loose ? String(fromPacks(boxes, perPack, loose)) : '';
    return;
  }
  if (t.id === 'set-org') {
    state.settings.orgName = t.value;
    persist();
  }
  if (t.id === 'set-markup') {
    const n = Number(t.value);
    if (!Number.isNaN(n)) { state.settings.defaultMarkupPct = n; persist(); }
  }
}

function onChange(ev: Event): void {
  const t = ev.target as HTMLElement;
  const sel = t as HTMLSelectElement;
  if (sel.id === 'sort-select' || sel.dataset.actionChange === 'sort') {
    filter.sort = sel.value as SortKey;
    render();
    return;
  }
  if (sel.id === 'f-category') {
    const d = harvestEditor();
    if (d && editor) {
      editor.draft = { ...d, categoryId: sel.value };
      // Подставить defaults новых полей категории, не затерев введённое.
      for (const f of fieldsForItem(state.fields, sel.value)) {
        if (!(f.id in editor.draft.fields)) editor.draft.fields[f.id] = emptyFieldValue(f);
      }
      render();
    }
    return;
  }
  const actionChange = sel.dataset.actionChange;
  if (actionChange === 'currency') { state.settings.currency = sel.value; persist(); render(); showToast('Валюта изменена'); }
  else if (actionChange === 'theme') { state.settings.theme = sel.value as 'dark' | 'light' | 'system'; persist(); render(); }
  else if (actionChange === 'density') { state.settings.density = sel.value as 'comfort' | 'compact'; persist(); render(); }
  else if (actionChange === 'catalog-view') { state.settings.catalogView = sel.value as 'cards' | 'rows'; listMode = state.settings.catalogView; persist(); showToast('Вид каталога по умолчанию сохранён'); }
  else if (actionChange === 'default-sort') { state.settings.defaultSort = sel.value as SortKey; persist(); showToast('Сортировка по умолчанию сохранена'); }

  if (t.id === 'import-file' && t instanceof HTMLInputElement && t.files?.[0]) {
    handleImportFile(t.files[0]);
    t.value = '';
  }
  if ((t.id === 'photo-camera-input' || t.id === 'photo-gallery-input' || t.id === 'photo-file') && t instanceof HTMLInputElement && t.files?.[0]) {
    const file = t.files[0];
    resizePhoto(file).then((dataUrl) => {
      const d = harvestEditor();
      if (d && editor) {
        const ph = [...(d.photos ?? itemPhotos(d))];
        if (ph.length >= MAX_PHOTOS) {
          showToast(`Максимум ${MAX_PHOTOS} фото на товар — удалите лишние`);
          t.value = '';
          return;
        }
        ph.push(dataUrl);
        d.photos = ph; d.photo = ph[0];
        editor.draft = d;
        render();
        showToast(`Фото добавлено (${ph.length} из ${MAX_PHOTOS})`);
      }
    }).catch(() => showToast('Не удалось прочитать фото'));
    t.value = '';
  }
}
