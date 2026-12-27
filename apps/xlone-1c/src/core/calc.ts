// Расчёты Xlone 1C. Зеркально повторены в Rust-ядре (rust-core/src/calc.rs)
// и покрыты тестами с обеих сторон: упаковки, цены, наценка, диаметры DN↔дюймы.

import type { Item, StockStatus } from './types';

/** Сколько полных упаковок на складе и остаток сверх них. */
export function packBreakdown(qty: number, perPack: number): { packs: number; remainder: number; pcs: number } {
  const pcs = Math.max(0, qty);
  if (!perPack || perPack <= 0) return { packs: 0, remainder: pcs, pcs };
  const packs = Math.floor(pcs / perPack);
  return { packs, remainder: Math.round((pcs - packs * perPack) * 1000) / 1000, pcs };
}

/** Калькулятор упаковок: коробки × шт/коробка (+ россыпь) = итого. */
export function fromPacks(packs: number, perPack: number, loose = 0): number {
  return Math.max(0, (packs || 0) * (perPack || 0) + (loose || 0));
}

export function stockValue(qty: number, price: number): number {
  return Math.max(0, qty) * Math.max(0, price);
}

/** Наценка % от закупочной: sell = buy * (1 + markup/100). */
export function sellFromMarkup(buy: number, markupPct: number): number {
  if (!buy || buy <= 0) return 0;
  return roundMoney(buy * (1 + (markupPct || 0) / 100));
}

/** Маржа % от продажной цены: (sell-buy)/sell*100. */
export function marginPct(buy: number, sell: number): number {
  if (!sell || sell <= 0) return 0;
  return round2(((sell - buy) / sell) * 100);
}

/** Наценка % от закупочной. */
export function markupPct(buy: number, sell: number): number {
  if (!buy || buy <= 0) return 0;
  return round2(((sell - buy) / buy) * 100);
}

export function profitPerUnit(buy: number, sell: number): number {
  return roundMoney(sell - buy);
}

export function roundMoney(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}
export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/** Статус остатка с учётом пользовательского порога minQty. */
export function stockStatus(item: Pick<Item, 'qty' | 'minQty'>): StockStatus {
  if (item.qty <= 0) return { level: 'out', label: 'Нет в наличии' };
  if (item.minQty > 0 && item.qty <= item.minQty) return { level: 'low', label: 'Заканчивается' };
  return { level: 'ok', label: 'В наличии' };
}

// --- Диаметры: DN (мм) <-> дюймы трубной резьбы ---
// Стандартные соответствия для сантехники: 1/2"=DN15, 3/4"=DN20, 1"=DN25,
// 1-1/4"=DN32, 1-1/2"=DN40, 2"=DN50, 2-1/2"=DN65, 3"=DN80, 4"=DN100.

export const DN_TO_INCH: Array<{ dn: number; inch: number; label: string }> = [
  { dn: 8, inch: 0.25, label: '1/4"' },
  { dn: 10, inch: 0.375, label: '3/8"' },
  { dn: 15, inch: 0.5, label: '1/2"' },
  { dn: 20, inch: 0.75, label: '3/4"' },
  { dn: 25, inch: 1, label: '1"' },
  { dn: 32, inch: 1.25, label: '1-1/4"' },
  { dn: 40, inch: 1.5, label: '1-1/2"' },
  { dn: 50, inch: 2, label: '2"' },
  { dn: 65, inch: 2.5, label: '2-1/2"' },
  { dn: 80, inch: 3, label: '3"' },
  { dn: 100, inch: 4, label: '4"' },
];

export function inchToDn(inch: number): number {
  let best = DN_TO_INCH[0];
  let bestDiff = Infinity;
  for (const row of DN_TO_INCH) {
    const d = Math.abs(row.inch - inch);
    if (d < bestDiff) { bestDiff = d; best = row; }
  }
  return best.dn;
}

export function dnToInchLabel(dn: number): string {
  let best = DN_TO_INCH[0];
  let bestDiff = Infinity;
  for (const row of DN_TO_INCH) {
    const d = Math.abs(row.dn - dn);
    if (d < bestDiff) { bestDiff = d; best = row; }
  }
  // Точное совпадение — показываем фирменную дробь, иначе просто DN.
  return best.dn === Math.round(dn) ? `${best.label} (DN${best.dn})` : `DN${dn}`;
}

export function dnToInch(dn: number): number {
  return inchToDn(dn) === dn ? (DN_TO_INCH.find((r) => r.dn === dn)?.inch ?? 0) : dn / 25.4;
}

/** Парсит пользовательский ввод диаметра: "1/2", '1-1/2"', "20", "DN20", " 3/4 дюйма ". */
export function parseDiameter(input: string): { dn: number; inch: number } | null {
  const raw = String(input || '').trim().toLowerCase().replace('dn', '').replace('дюйма', '').replace('дюйм', '').replace('"', '').trim();
  if (!raw) return null;
  // Дробь вида 1-1/2
  const mixed = raw.match(/^(\d+)\s*[- ]\s*(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const inch = Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
    return { dn: inchToDn(inch), inch };
  }
  const frac = raw.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const inch = Number(frac[1]) / Number(frac[2]);
    return { dn: inchToDn(inch), inch };
  }
  const n = Number(raw.replace(',', '.'));
  if (Number.isNaN(n) || n <= 0) return null;
  // Маленькие числа до 6 считаем дюймами, больше — миллиметрами DN.
  if (n <= 6) return { dn: inchToDn(n), inch: n };
  return { dn: Math.round(n), inch: dnToInch(Math.round(n)) };
}

// --- Форматирование (русский стиль: пробелы в тысячах, запятая в дробях) ---

export function fmtMoney(n: number, currency = ''): string {
  const v = roundMoney(n || 0);
  const s = v.toLocaleString('ru-RU', { minimumFractionDigits: v % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
  return currency ? `${s} ${currency}` : s;
}

export function fmtQty(n: number): string {
  const v = Math.round((Number.isFinite(n) ? n : 0) * 1000) / 1000;
  if (Number.isInteger(v)) return v.toLocaleString('ru-RU');
  return v.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
}

/** Человеческое описание упаковки: "2 кор. × 25 шт + 3 шт" */
export function packLabel(item: Pick<Item, 'qty' | 'perPack' | 'unit'>): string {
  const { packs, remainder } = packBreakdown(item.qty, item.perPack);
  if (!item.perPack || item.perPack <= 0) return '';
  const parts: string[] = [];
  if (packs > 0) parts.push(`${fmtQty(packs)} кор. × ${fmtQty(item.perPack)}`);
  if (remainder > 0) parts.push(`+ ${fmtQty(remainder)} ${item.unit || 'шт'}`);
  if (packs === 0 && remainder === 0) parts.push(`кор. × ${fmtQty(item.perPack)}`);
  return parts.join(' ');
}

export function formatFieldDisplay(value: import('./types').FieldValue | undefined, unit?: string): string {
  if (value === undefined || value === '' || value === null) return '';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') return unit ? `${fmtQty(value)} ${unit}` : fmtQty(value);
  return String(value);
}
