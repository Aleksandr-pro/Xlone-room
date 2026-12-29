// Складское ядро Xlone 1C (TypeScript-слой; Rust-зеркало — rust-core/).
// Все операции чистые: принимают AppState, возвращают новый/обновлённый.
// Хранение — только локально (localStorage на телефоне), сеть не нужна.

import type { AppState, Category, FieldDef, Item, Movement, MovementType, Settings, SortKey, Client } from './types';
import { STATE_VERSION, STORAGE_KEY, uid } from './types';
import { marginPct, roundMoney, stockStatus } from './calc';
import { defaultFields } from './fields';

export const DEFAULT_CATEGORIES: Array<Omit<Category, 'id'>> = [
  { name: 'Трубы и фитинги', icon: 'spline', color: '#0B5FFF' },
  { name: 'Смесители и душевые', icon: 'shower-head', color: '#16C784' },
  { name: 'Запорная арматура', icon: 'gauge', color: '#FFB020' },
  { name: 'Насосы и оборудование', icon: 'cog', color: '#8B5CF6' },
  { name: 'Санфаянс', icon: 'bath', color: '#EC4899' },
  { name: 'Крепёж и расходники', icon: 'hexagon', color: '#64748B' },
  { name: 'Другое', icon: 'package', color: '#334155' },
];

export function defaultSettings(): Settings {
  return {
    orgName: 'Мой склад',
    currency: '₸',
    defaultMarkupPct: 30,
    hidePrices: false,
    theme: 'dark',
    density: 'comfort',
    confirmDelete: true,
    defaultSort: 'name',
    showArchived: false,
    catalogView: 'cards',
    showStock: true,
    barcodeScanner: true,
    packsEnabled: true,
    photosEnabled: true,
    movementsTab: true,
    favoritesEnabled: true,
    autoBarcode: false,
    allowNegativeStock: false,
    autoCheckUpdates: true,
    discountsEnabled: true,
  };
}

/** Автогенерация штрихкода (13 цифр, префикс 79 — внутренний учёт). */
export function genBarcode(): string {
  const tail = String(Date.now()).slice(-8);
  const rnd = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
  return '79' + tail + rnd;
}

export function createEmptyState(withDemo = false): AppState {
  const categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid('cat') }));
  const state: AppState = {
    version: STATE_VERSION,
    categories,
    fields: defaultFields(),
    items: [],
    movements: [],
    clients: [],
    settings: defaultSettings(),
  };
  if (withDemo) applyDemoData(state);
  return state;
}

// ---------- Категории ----------

export function addCategory(state: AppState, name: string, icon = 'package', color = '#0B5FFF'): Category {
  const cat: Category = { id: uid('cat'), name: name.trim() || 'Без названия', icon, color };
  state.categories.push(cat);
  return cat;
}

export function updateCategory(state: AppState, id: string, patch: Partial<Category>): void {
  const c = state.categories.find((x) => x.id === id);
  if (c) Object.assign(c, patch);
}

/** Удаление категории: товары переезжают в «Другое» (или первую оставшуюся), поля категории становятся глобальными… нет — удаляются вместе с категорией только если так решили явно; здесь поля просто открепляются. */
export function deleteCategory(state: AppState, id: string): void {
  state.categories = state.categories.filter((c) => c.id !== id);
  const fallback = state.categories[0]?.id ?? '';
  for (const item of state.items) if (item.categoryId === id) item.categoryId = fallback;
  for (const f of state.fields) if (f.categoryId === id) f.categoryId = null;
}

export function categoryById(state: AppState, id: string): Category | undefined {
  return state.categories.find((c) => c.id === id);
}

// ---------- Поля ----------

export function addField(state: AppState, field: FieldDef): FieldDef {
  state.fields.push(field);
  return field;
}

export function updateField(state: AppState, id: string, patch: Partial<FieldDef>): void {
  const f = state.fields.find((x) => x.id === id);
  if (f) Object.assign(f, patch);
}

/** Удаление поля также вычищает его значения из всех товаров. */
export function deleteField(state: AppState, id: string): void {
  state.fields = state.fields.filter((f) => f.id !== id);
  for (const item of state.items) delete item.fields[id];
}

// ---------- Товары ----------

export type ItemDraft = Omit<Item, 'id' | 'createdAt' | 'updatedAt'>;

/** Все фото товара: список photos, с откатом на legacy-одиночное photo. */
export function itemPhotos(item: Pick<Item, 'photo' | 'photos'>): string[] {
  if (item.photos && item.photos.length) return item.photos;
  return item.photo ? [item.photo] : [];
}

/** Синхронизирует photos и legacy photo (= первое фото). Вызывать после загрузки/импорта. */
export function normalizeItemPhotos(state: AppState): void {
  for (const item of state.items) {
    const ph = itemPhotos(item);
    item.photos = ph;
    item.photo = ph[0];
  }
}

export function blankItemDraft(categoryId = ''): ItemDraft {
  return {
    name: '', sku: '', barcode: '', brand: '', categoryId,
    qty: 0, unit: 'шт', perPack: 0,
    priceBuy: 0, priceSell: 0, minQty: 0,
    location: '', supplier: '', note: '',
    photos: [], favorite: false, archived: false, fields: {},
  };
}

export function addItem(state: AppState, draft: ItemDraft): Item {
  const now = Date.now();
  const item: Item = {
    ...draft,
    id: uid('itm'),
    name: draft.name.trim(),
    sku: draft.sku.trim(),
    barcode: draft.barcode.trim(),
    createdAt: now,
    updatedAt: now,
  };
  state.items.push(item);
  return item;
}

export function updateItem(state: AppState, id: string, patch: Partial<Item>): Item | undefined {
  const item = state.items.find((x) => x.id === id);
  if (!item) return undefined;
  Object.assign(item, patch, { updatedAt: Date.now() });
  return item;
}

export function deleteItem(state: AppState, id: string): void {
  state.items = state.items.filter((x) => x.id !== id);
  state.movements = state.movements.filter((m) => m.itemId !== id);
}

export function duplicateItem(state: AppState, id: string): Item | undefined {
  const src = state.items.find((x) => x.id === id);
  if (!src) return undefined;
  const now = Date.now();
  const copy: Item = {
    ...src,
    id: uid('itm'),
    name: `${src.name} (копия)`,
    sku: src.sku ? `${src.sku}-2` : '',
    barcode: '',
    fields: { ...src.fields },
    createdAt: now,
    updatedAt: now,
  };
  state.items.push(copy);
  return copy;
}

export function itemById(state: AppState, id: string): Item | undefined {
  return state.items.find((x) => x.id === id);
}

/** Валидация перед сохранением: возвращает список человеческих ошибок. */
export function validateItem(state: AppState, draft: ItemDraft, selfId?: string): string[] {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push('Укажите название товара');
  if (draft.priceBuy < 0 || draft.priceSell < 0) errors.push('Цены не могут быть отрицательными');
  if (draft.qty < 0) errors.push('Остаток не может быть отрицательным');
  if (draft.sku.trim()) {
    const dup = state.items.find((x) => x.sku.trim().toLowerCase() === draft.sku.trim().toLowerCase() && x.id !== selfId);
    if (dup) errors.push(`Артикул «${draft.sku}» уже есть у товара «${dup.name}»`);
  }
  for (const f of state.fields) {
    const applies = f.categoryId === null || f.categoryId === draft.categoryId;
    if (!applies || !f.required) continue;
    const v = draft.fields[f.id];
    if (v === undefined || v === '' || v === 0 || v === false) errors.push(`Заполните обязательное поле «${f.label}»`);
  }
  return errors;
}

// ---------- Клиенты (постоянные покупатели) ----------

export function clientById(state: AppState, id: string): Client | undefined {
  return (state.clients ?? []).find((c) => c.id === id);
}

export function findClientByName(state: AppState, name: string): Client | undefined {
  const n = name.trim().toLowerCase();
  if (!n) return undefined;
  return (state.clients ?? []).find((c) => c.name.trim().toLowerCase() === n);
}

/** Найти клиента по имени или создать нового (имя записано при продаже). */
export function resolveClient(state: AppState, name: string): Client | null {
  const clean = name.trim();
  if (!clean) return null;
  if (!Array.isArray(state.clients)) state.clients = [];
  const found = findClientByName(state, clean);
  if (found) return found;
  const client: Client = {
    id: uid('cli'), name: clean, phone: '', discountPct: 0, note: '', createdAt: Date.now(),
  };
  state.clients.push(client);
  return client;
}

export function addClient(
  state: AppState,
  input: { name: string; phone?: string; discountPct?: number; note?: string },
): Client {
  if (!Array.isArray(state.clients)) state.clients = [];
  const client: Client = {
    id: uid('cli'),
    name: input.name.trim(),
    phone: (input.phone ?? '').trim(),
    discountPct: Math.max(0, Math.min(100, input.discountPct ?? 0)),
    note: (input.note ?? '').trim(),
    createdAt: Date.now(),
  };
  state.clients.push(client);
  return client;
}

export function updateClient(
  state: AppState,
  id: string,
  patch: Partial<Omit<Client, 'id' | 'createdAt'>>,
): void {
  const c = clientById(state, id);
  if (!c) return;
  if (patch.name !== undefined) c.name = patch.name.trim();
  if (patch.phone !== undefined) c.phone = patch.phone.trim();
  if (patch.discountPct !== undefined) c.discountPct = Math.max(0, Math.min(100, patch.discountPct));
  if (patch.note !== undefined) c.note = patch.note.trim();
}

export function deleteClient(state: AppState, id: string): void {
  state.clients = (state.clients ?? []).filter((c) => c.id !== id);
}

// ---------- Движения склада ----------

export interface MovementInput {
  type: MovementType;
  qty: number; // для in/out/writeoff — положительное количество; для adjust — новый остаток
  reason?: string;
  note?: string;
  /** скидка покупателю, % от цены продажи (только для out) */
  discountPct?: number;
  /** скидка суммой в валюте склада; если задана — приоритетнее процента */
  discountAmount?: number;
  clientId?: string;
  clientName?: string;
}

/**
 * Применяет движение к товару и пишет историю.
 * in: qty прибавляется; out/writeoff: вычитается (не ниже 0, остаток вернётся в ошибке вызывающему UI через false);
 * adjust: остаток устанавливается ровно qty (инвентаризация).
 */
export function applyMovement(state: AppState, itemId: string, input: MovementInput): Movement | null {
  const item = itemById(state, itemId);
  if (!item) return null;
  const before = item.qty;
  let delta = 0;
  if (input.type === 'in') { delta = Math.abs(input.qty); item.qty = before + delta; }
  else if (input.type === 'out' || input.type === 'writeoff') {
    delta = -Math.abs(input.qty);
    item.qty = state.settings?.allowNegativeStock ? before + delta : Math.max(0, before + delta);
    delta = item.qty - before; // фактическое списание с учётом остатка
  } else {
    item.qty = state.settings?.allowNegativeStock ? input.qty : Math.max(0, input.qty);
    delta = item.qty - before;
  }
  item.updatedAt = Date.now();
  // --- Скидка покупателю: только продажи (out). База — фактическое кол-во × цена продажи.
  let discountPct = 0;
  let discountAmount = 0;
  if (input.type === 'out') {
    const base = Math.abs(delta) * Math.max(0, item.priceSell);
    const pctIn = Math.max(0, Math.min(100, input.discountPct ?? 0));
    if (input.discountAmount !== undefined && input.discountAmount > 0) {
      discountAmount = Math.min(input.discountAmount, base);
    } else if (pctIn > 0 && base > 0) {
      discountAmount = (base * pctIn) / 100;
    }
    discountAmount = Math.round(discountAmount * 100) / 100;
    discountPct = base > 0 && discountAmount > 0
      ? Math.round((discountAmount / base) * 10000) / 100
      : pctIn;
  }
  const mv: Movement = {
    id: uid('mov'),
    itemId: item.id,
    itemName: item.name,
    type: input.type,
    qtyDelta: Math.round(delta * 1000) / 1000,
    qtyAfter: item.qty,
    unit: item.unit,
    reason: input.reason?.trim() ?? '',
    note: input.note?.trim() ?? '',
    date: Date.now(),
    priceSell: Math.max(0, item.priceSell),
    ...(discountAmount > 0 ? { discountPct, discountAmount } : {}),
    ...(input.clientId ? { clientId: input.clientId } : {}),
    ...(input.clientName ? { clientName: input.clientName } : {}),
  };
  state.movements.unshift(mv);
  return mv;
}

/** Отменить последнее движение: вернуть остаток и убрать запись. */
export function undoLastMovement(state: AppState): Movement | null {
  const mv = state.movements[0];
  if (!mv) return null;
  state.movements.shift();
  const item = itemById(state, mv.itemId);
  if (item) {
    item.qty = Math.max(0, item.qty - mv.qtyDelta);
    item.updatedAt = Date.now();
  }
  return mv;
}

// ---------- Поиск, фильтры, сортировка ----------

export interface ItemFilter {
  query: string;
  categoryId: string; // '' = все, 'fav' = избранное
  status: 'all' | 'in' | 'low' | 'out';
  minPrice: number | null;
  maxPrice: number | null;
  brand: string; // '' = любой
  showArchived: boolean;
  sort: SortKey;
}

export function defaultFilter(sort: SortKey = 'name'): ItemFilter {
  return { query: '', categoryId: '', status: 'all', minPrice: null, maxPrice: null, brand: '', showArchived: false, sort };
}

export function itemMatchesQuery(state: AppState, item: Item, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const hayParts: string[] = [
    item.name, item.sku, item.barcode, item.brand,
    item.location, item.supplier, item.note,
    categoryById(state, item.categoryId)?.name ?? '',
  ];
  for (const v of Object.values(item.fields)) hayParts.push(String(v));
  return hayParts.join(' ').toLowerCase().includes(q);
}

export function filterItems(state: AppState, filter: ItemFilter): Item[] {
  let list = state.items.filter((item) => {
    if (!filter.showArchived && item.archived) return false;
    if (filter.categoryId === 'fav') { if (!item.favorite) return false; }
    else if (filter.categoryId && item.categoryId !== filter.categoryId) return false;
    if (filter.brand && item.brand !== filter.brand) return false;
    const st = stockStatus(item).level;
    if (filter.status === 'in' && st === 'out') return false;
    if (filter.status === 'low' && st !== 'low') return false;
    if (filter.status === 'out' && st !== 'out') return false;
    if (filter.minPrice !== null && item.priceSell < filter.minPrice) return false;
    if (filter.maxPrice !== null && item.priceSell > filter.maxPrice) return false;
    return itemMatchesQuery(state, item, filter.query);
  });

  const by: Record<SortKey, (a: Item, b: Item) => number> = {
    name: (a, b) => a.name.localeCompare(b.name, 'ru'),
    priceAsc: (a, b) => a.priceSell - b.priceSell,
    priceDesc: (a, b) => b.priceSell - a.priceSell,
    qtyAsc: (a, b) => a.qty - b.qty,
    qtyDesc: (a, b) => b.qty - a.qty,
    updated: (a, b) => b.updatedAt - a.updatedAt,
    created: (a, b) => b.createdAt - a.createdAt,
  };
  list = [...list].sort(by[filter.sort] ?? by.name);
  return list;
}

export function distinctBrands(state: AppState): string[] {
  return [...new Set(state.items.map((i) => i.brand.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
}

// ---------- Статистика ----------

export interface Stats {
  skuCount: number;
  totalUnits: number;
  buyTotal: number;
  sellTotal: number;
  profitTotal: number;
  lowCount: number;
  outCount: number;
  favCount: number;
  byCategory: Array<{ category: Category | undefined; count: number; units: number; sellTotal: number }>;
  /** выручка по продажам (out) по снимкам цен, уже за вычетом скидок */
  revenueTotal: number;
  /** сумма предоставленных скидок за всё время */
  discountTotal: number;
  /** продажи по клиентам, сортировка по выручке */
  byClient: Array<{ clientId?: string; clientName: string; sales: number; revenue: number; discountTotal: number }>;
}

export function computeStats(state: AppState): Stats {
  const active = state.items.filter((i) => !i.archived);
  let totalUnits = 0, buyTotal = 0, sellTotal = 0, lowCount = 0, outCount = 0, favCount = 0;
  const catMap = new Map<string, Stats['byCategory'][number]>();
  for (const item of active) {
    totalUnits += item.qty;
    buyTotal += item.qty * item.priceBuy;
    sellTotal += item.qty * item.priceSell;
    const st = stockStatus(item).level;
    if (st === 'low') lowCount++;
    if (st === 'out') outCount++;
    if (item.favorite) favCount++;
    const key = item.categoryId || 'none';
    const row = catMap.get(key) ?? { category: categoryById(state, item.categoryId), count: 0, units: 0, sellTotal: 0 };
    row.count++; row.units += item.qty; row.sellTotal += item.qty * item.priceSell;
    catMap.set(key, row);
  }
  let revenueTotal = 0, discountTotal = 0;
  const clientMap = new Map<string, Stats['byClient'][number]>();
  for (const m of state.movements) {
    if (m.type !== 'out') continue;
    const base = Math.abs(m.qtyDelta) * Math.max(0, m.priceSell ?? 0);
    const disc = Math.max(0, m.discountAmount ?? 0);
    revenueTotal += base - disc;
    discountTotal += disc;
    if (m.clientName) {
      const key = m.clientId ?? `name:${m.clientName}`;
      const row = clientMap.get(key) ?? { clientId: m.clientId, clientName: m.clientName, sales: 0, revenue: 0, discountTotal: 0 };
      row.sales++;
      row.revenue += base - disc;
      row.discountTotal += disc;
      clientMap.set(key, row);
    }
  }
  return {
    skuCount: active.length,
    totalUnits: Math.round(totalUnits * 1000) / 1000,
    buyTotal: roundMoney(buyTotal),
    sellTotal: roundMoney(sellTotal),
    profitTotal: roundMoney(sellTotal - buyTotal),
    lowCount, outCount, favCount,
    byCategory: [...catMap.values()].sort((a, b) => b.sellTotal - a.sellTotal),
    revenueTotal: roundMoney(revenueTotal),
    discountTotal: roundMoney(discountTotal),
    byClient: [...clientMap.values()]
      .map((r) => ({ ...r, revenue: roundMoney(r.revenue), discountTotal: roundMoney(r.discountTotal) }))
      .sort((a, b) => b.revenue - a.revenue),
  };
}

export function itemMargin(item: Item): number {
  return marginPct(item.priceBuy, item.priceSell);
}

// ---------- CSV (экспорт в Excel + импорт) ----------

function csvEscape(v: string | number | boolean): string {
  const s = String(v ?? '');
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCsv(state: AppState): string {
  const headers = ['Название', 'Артикул', 'Штрихкод', 'Бренд', 'Категория', 'Остаток', 'Ед.', 'Шт в упаковке', 'Цена закупки', 'Цена продажи', 'Мин. остаток', 'Место', 'Поставщик'];
  const fieldHeaders = state.fields.filter((f) => f.inList !== false).map((f) => f.label);
  const listFields = state.fields.filter((f) => f.inList !== false);
  const lines: string[] = [];
  lines.push([...headers, ...fieldHeaders].map(csvEscape).join(';'));
  const sorted = [...state.items].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  for (const item of sorted) {
    const base: Array<string | number | boolean> = [
      item.name, item.sku, item.barcode, item.brand,
      categoryById(state, item.categoryId)?.name ?? '',
      item.qty, item.unit, item.perPack || '',
      item.priceBuy || '', item.priceSell || '', item.minQty || '',
      item.location, item.supplier,
    ];
    for (const f of listFields) base.push(item.fields[f.id] ?? '');
    lines.push(base.map(csvEscape).join(';'));
  }
  // BOM — чтобы Excel открыл UTF-8 корректно.
  return '\uFEFF' + lines.join('\r\n');
}

export function parseCsv(text: string): Array<Record<string, string>> {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const delimiter = (() => {
    const firstLine = clean.split(/\r?\n/)[0] ?? '';
    const semis = (firstLine.match(/;/g) ?? []).length;
    const commas = (firstLine.match(/,/g) ?? []).length;
    return semis >= commas ? ';' : ',';
  })();
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] ?? '').trim(); });
    return obj;
  });
}

function num(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isNaN(n) ? 0 : n;
}

/** Импорт CSV в существующее состояние: добавляет товары, возвращает кол-во. */
export function importCsv(state: AppState, text: string): number {
  const rows = parseCsv(text);
  let added = 0;
  for (const r of rows) {
    const name = r['Название'] || r['Товар'] || r['Наименование'] || '';
    if (!name) continue;
    const catName = r['Категория'] ?? '';
    let cat = state.categories.find((c) => c.name.toLowerCase() === catName.toLowerCase());
    if (!cat && catName) cat = addCategory(state, catName);
    const draft = blankItemDraft(cat?.id ?? state.categories[0]?.id ?? '');
    draft.name = name;
    draft.sku = r['Артикул'] ?? '';
    draft.barcode = r['Штрихкод'] ?? '';
    draft.brand = r['Бренд'] ?? '';
    draft.qty = num(r['Остаток']);
    draft.unit = r['Ед.'] || r['Единица'] || 'шт';
    draft.perPack = num(r['Шт в упаковке']);
    draft.priceBuy = num(r['Цена закупки']);
    draft.priceSell = num(r['Цена продажи']);
    draft.minQty = num(r['Мин. остаток']);
    draft.location = r['Место'] ?? '';
    draft.supplier = r['Поставщик'] ?? '';
    // Остальные колонки пробуем сопоставить с полями товара.
    for (const [key, value] of Object.entries(r)) {
      if (['Название', 'Артикул', 'Штрихкод', 'Бренд', 'Категория', 'Остаток', 'Ед.', 'Единица', 'Шт в упаковке', 'Цена закупки', 'Цена продажи', 'Мин. остаток', 'Место', 'Поставщик'].includes(key)) continue;
      const f = state.fields.find((x) => x.label.toLowerCase() === key.toLowerCase());
      if (!f || value === '') continue;
      draft.fields[f.id] = f.type === 'number' || f.type === 'integer' || f.type === 'price' || f.type === 'diameter'
        ? num(value) : f.type === 'boolean' ? (value.toLowerCase() === 'да' || value === 'true') : value;
    }
    addItem(state, draft);
    added++;
  }
  return added;
}

// ---------- Бэкап JSON ----------

export function exportBackupJson(state: AppState): string {
  return JSON.stringify({ app: 'xlone-1c', version: STATE_VERSION, exportedAt: new Date().toISOString(), state }, null, 2);
}

export function importBackupJson(text: string): AppState {
  const parsed = JSON.parse(text) as { state?: AppState } & AppState;
  const state = (parsed.state ?? parsed) as AppState;
  if (!Array.isArray(state.items) || !Array.isArray(state.categories) || !Array.isArray(state.fields)) {
    throw new Error('Это не файл бэкапа Xlone 1C');
  }
  state.version = STATE_VERSION;
  state.movements = Array.isArray(state.movements) ? state.movements : [];
  state.settings = { ...defaultSettings(), ...(state.settings ?? {}) };
  state.settings.currency = '₸'; // только тенге, даже если в бэкапе была другая валюта
  state.clients = Array.isArray(state.clients) ? state.clients : [];
  normalizeItemPhotos(state);
  return state;
}

// ---------- Персистентность (localStorage) ----------

export function saveState(state: AppState): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false; // переполнение (много фото) — вызывающий покажет предупреждение
  }
}

export function loadState(): AppState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppState;
    if (!Array.isArray(parsed.items)) return null;
    parsed.settings = { ...defaultSettings(), ...(parsed.settings ?? {}) };
    parsed.settings.currency = '₸'; // только тенге
    parsed.clients = Array.isArray(parsed.clients) ? parsed.clients : [];
    normalizeItemPhotos(parsed);
    return parsed;
  } catch {
    return null;
  }
}

// ---------- Демо-данные ----------

export function applyDemoData(state: AppState): void {
  if (!Array.isArray(state.clients)) state.clients = [];
  if (state.clients.length === 0) {
    addClient(state, { name: 'Нурлан — сантехник', phone: '+7 701 555-01-23', discountPct: 5, note: 'Постоянный покупатель, берёт мелочёвку каждую неделю' });
    addClient(state, { name: 'Прораб ЖК «Акжол»', phone: '+7 702 555-04-56', discountPct: 10, note: 'Объекты, забирает объёмы' });
  }
  const catId = (namePart: string) =>
    state.categories.find((c) => c.name.includes(namePart))?.id ?? state.categories[0]?.id ?? '';
  const fieldId = (labelPart: string) =>
    state.fields.find((f) => f.label.includes(labelPart))?.id ?? '';

  const mk = (d: Partial<ItemDraft> & { name: string }): Item => {
    const draft = { ...blankItemDraft(d.categoryId ?? state.categories[0]?.id), ...d };
    return addItem(state, draft);
  };

  const pipes = catId('Трубы');
  const mixer = catId('Смесители');
  const valve = catId('Запорная');
  const pumps = catId('Насосы');
  const ceramic = catId('Санфаянс');
  const consum = catId('Крепёж');

  const fDn = fieldId('Диаметр');
  const fThread = fieldId('Резьба');
  const fMat = fieldId('Материал');
  const fPn = fieldId('Рабочее давление');
  const fPack = fieldId('Штук в коробке');

  mk({ name: 'Труба PPR PN20 20×2.8 (4 м)', sku: 'PPR-20-4', brand: 'Pro Aqua', categoryId: pipes, qty: 48, unit: 'м', perPack: 0, priceBuy: 180, priceSell: 260, minQty: 8, location: 'Стеллаж А-2', supplier: 'СантехОпт', fields: { [fDn]: 20, [fMat]: 'PPR (полипропилен)', [fPn]: 20 } });
  mk({ name: 'Колено PPR 90° 20', sku: 'PPR-K-20', brand: 'Pro Aqua', categoryId: pipes, qty: 137, unit: 'шт', perPack: 25, priceBuy: 22, priceSell: 45, minQty: 20, location: 'Коробка К-12', fields: { [fDn]: 20, [fPack]: 25 } });
  mk({ name: 'Тройник PPR 25×20×25', sku: 'PPR-T-252025', categoryId: pipes, qty: 3, unit: 'шт', perPack: 10, priceBuy: 38, priceSell: 79, minQty: 10, location: 'Полка Б-1', fields: { [fDn]: 25, [fPack]: 10 } });
  mk({ name: 'Смеситель для кухни, однорычажный', sku: 'MIX-K-104', brand: 'Ledeme', categoryId: mixer, qty: 6, unit: 'шт', perPack: 10, priceBuy: 4200, priceSell: 6900, minQty: 2, location: 'Витрина', supplier: 'Ledeme KZ', favorite: true, fields: { [fMat]: 'Латунь', [fThread]: 'Накидная гайка' } });
  mk({ name: 'Душевой гарнитур, стойка + лейка', sku: 'DUSH-01', brand: 'Ledeme', categoryId: mixer, qty: 0, unit: 'компл', priceBuy: 9800, priceSell: 14500, minQty: 1, location: 'Склад, ряд 3', fields: { [fMat]: 'Нержавеющая сталь' } });
  mk({ name: 'Кран шаровой 1/2" ВР-ВР (DN15)', sku: 'KRAN-15', brand: 'Itap', categoryId: valve, qty: 254, unit: 'шт', perPack: 50, priceBuy: 310, priceSell: 450, minQty: 30, location: 'Коробка К-7', supplier: 'Itap', fields: { [fDn]: 15, [fThread]: 'Внутренняя', [fMat]: 'Латунь', [fPn]: 16, [fPack]: 50 } });
  mk({ name: 'Кран шаровой 3/4" ВР-Н Р (DN20)', sku: 'KRAN-20', brand: 'Itap', categoryId: valve, qty: 41, unit: 'шт', perPack: 25, priceBuy: 430, priceSell: 620, minQty: 10, location: 'Коробка К-7', fields: { [fDn]: 20, [fThread]: 'Наружная', [fMat]: 'Латунь', [fPn]: 16 } });
  mk({ name: 'Вентиль радиаторный 1/2" угловой', sku: 'VENT-12U', categoryId: valve, qty: 18, unit: 'шт', priceBuy: 560, priceSell: 890, minQty: 5, fields: { [fDn]: 15, [fThread]: 'Наружная' } });
  mk({ name: 'Насос циркуляционный 25-60', sku: 'NAS-2560', brand: 'Wilo', categoryId: pumps, qty: 4, unit: 'шт', priceBuy: 18500, priceSell: 26900, minQty: 1, location: 'Склад, ряд 1', favorite: true, fields: { [fDn]: 25 } });
  mk({ name: 'Унитаз-компакт с сиденьем', sku: 'UNI-C1', brand: 'Sanita', categoryId: ceramic, qty: 2, unit: 'шт', priceBuy: 24000, priceSell: 34900, minQty: 1, location: 'Зал', fields: { [fMat]: 'Фарфор' } });
  mk({ name: 'Прокладка резиновая 1/2" (упак. 100 шт)', sku: 'PROK-12', categoryId: consum, qty: 1200, unit: 'шт', perPack: 100, priceBuy: 3, priceSell: 8, minQty: 200, location: 'Мелочёвка, ящик 4', fields: { [fPack]: 100 } });
  mk({ name: 'ФУМ-лента 12 мм × 10 м', sku: 'FUM-12', categoryId: consum, qty: 85, unit: 'шт', perPack: 50, priceBuy: 45, priceSell: 90, minQty: 20, location: 'Мелочёвка, ящик 2', fields: { [fPack]: 50 } });

  // Несколько движений для истории на главном экране.
  const first = state.items[0];
  if (first) {
    applyMovement(state, state.items[5]?.id ?? first.id, { type: 'in', qty: 50, reason: 'Поставка Itap' });
    applyMovement(state, state.items[3]?.id ?? first.id, { type: 'out', qty: 1, reason: 'Продажа' });
  }
}
