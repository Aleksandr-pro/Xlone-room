// Xlone 1C — модель данных.
// Ключевая идея: товар НЕ имеет фиксированного набора колонок.
// Любые характеристики (диаметр, резьба, шт в коробке, давление и т.д.)
// описываются пользователем как FieldDef и хранятся в Item.fields.

export type FieldType =
  | 'text' // обычная строка
  | 'number' // число с единицей (28 мм, 1.5 м...)
  | 'integer' // целое число
  | 'price' // деньги
  | 'select' // выбор из списка
  | 'boolean' // да/нет
  | 'date' // дата
  | 'diameter' // диаметр: число + мм или дюймы (DN15 = 1/2")
  | 'url'
  | 'color'; // цвет (HEX из палитры)

export interface FieldDef {
  id: string;
  label: string; // "Диаметр DN"
  type: FieldType;
  unit?: string; // "мм", "бар", "шт/кор" ...
  options?: string[]; // для select
  required?: boolean;
  inList?: boolean; // показывать на карточке в списке
  placeholder?: string;
  defaultValue?: string;
  /** null = поле для всех товаров, иначе id категории */
  categoryId: string | null;
  group?: string; // "Размеры", "Материал", "Упаковка"...
}

export interface Category {
  id: string;
  name: string;
  icon: string; // эмодзи
  color: string; // hex
}

export type FieldValue = string | number | boolean;

export interface Item {
  id: string;
  name: string;
  sku: string; // артикул
  barcode: string;
  brand: string; // производитель / бренд
  categoryId: string;
  /** остаток в основных единицах (шт, м, кг...) */
  qty: number;
  /** единица измерения: шт, м, пог. м, кг, л, компл... */
  unit: string;
  /** сколько базовых единиц в одной упаковке/коробке, 0 = не задано */
  perPack: number;
  priceBuy: number;
  priceSell: number;
  /** минимальный остаток: ниже — подсветка "заканчивается" */
  minQty: number;
  location: string; // стеллаж, полка, контейнер
  supplier: string;
  note: string;
  photo?: string; // dataURL главного фото (дубль photos[0] для совместимости)
  /** все фотографии товара; первое — главное */
  photos?: string[];
  favorite: boolean;
  archived: boolean;
  fields: Record<string, FieldValue>;
  createdAt: number;
  updatedAt: number;
}

export type MovementType = 'in' | 'out' | 'adjust' | 'writeoff';

export interface Client {
  id: string;
  name: string;
  phone: string;
  /** личная скидка по умолчанию, % */
  discountPct: number;
  note: string;
  createdAt: number;
}

export interface Movement {
  id: string;
  itemId: string;
  itemName: string; // снимок названия на момент движения
  type: MovementType;
  /** +приход, -расход/списание, для adjust — разница с новым остатком */
  qtyDelta: number;
  qtyAfter: number;
  unit: string;
  reason: string;
  note: string;
  date: number;
  /** цена продажи на момент движения (снимок для выручки и скидок) */
  priceSell?: number;
  /** скидка в %, только продажи (out) */
  discountPct?: number;
  /** сумма скидки в валюте склада */
  discountAmount?: number;
  clientId?: string;
  /** имя покупателя — снимок на момент продажи (кому сделана скидка) */
  clientName?: string;
}

export interface Settings {
  orgName: string;
  currency: string; // всегда '₸' — приложение для Казахстана
  defaultMarkupPct: number; // наценка по умолчанию, %
  hidePrices: boolean;
  theme: 'dark' | 'light' | 'system';
  density: 'comfort' | 'compact';
  confirmDelete: boolean;
  defaultSort: SortKey;
  showArchived: boolean;
  // --- Расширенные настройки интерфейса и модулей (можно отключать лишнее) ---
  catalogView: 'cards' | 'rows'; // вид каталога по умолчанию
  showStock: boolean; // показывать остаток в каталоге
  barcodeScanner: boolean; // кнопки сканера штрихкодов
  packsEnabled: boolean; // упаковки: «штук в коробке», кнопки +коробка, калькулятор
  photosEnabled: boolean; // фото товаров
  movementsTab: boolean; // вкладка «Движения» в навигации (журнал всё равно пишется)
  favoritesEnabled: boolean; // избранное: звёздочки и фильтр
  autoBarcode: boolean; // генерировать штрихкод при создании товара
  allowNegativeStock: boolean; // разрешать остаток ниже нуля
  autoCheckUpdates: boolean; // проверять обновления при входе
  discountsEnabled: boolean; // скидки при продаже и база клиентов
}

export type SortKey = 'name' | 'priceAsc' | 'priceDesc' | 'qtyAsc' | 'qtyDesc' | 'updated' | 'created';

export interface AppState {
  version: number;
  categories: Category[];
  fields: FieldDef[];
  items: Item[];
  movements: Movement[];
  clients: Client[];
  settings: Settings;
}

export interface StockStatus {
  level: 'out' | 'low' | 'ok';
  label: string;
}

export const STATE_VERSION = 1;
export const STORAGE_KEY = 'xlone1c_state_v1';

export const UNIT_PRESETS = ['шт', 'м', 'пог. м', 'см', 'мм', 'кг', 'г', 'л', 'компл', 'пар', 'рулон', 'кор', 'упак'];

export const CURRENCIES = ['₸']; // только тенге

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function emptyFieldValue(def: FieldDef): FieldValue {
  if (def.defaultValue !== undefined && def.defaultValue !== '') {
    if (def.type === 'number' || def.type === 'integer' || def.type === 'price' || def.type === 'diameter') {
      const n = Number(def.defaultValue.replace(',', '.'));
      if (!Number.isNaN(n)) return n;
    }
    if (def.type === 'boolean') return def.defaultValue === 'true';
    return def.defaultValue;
  }
  switch (def.type) {
    case 'boolean': return false;
    case 'number': case 'integer': case 'price': case 'diameter': return 0;
    default: return '';
  }
}
