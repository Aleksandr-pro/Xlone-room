import { describe, expect, it } from 'vitest';
import {
  dnToInchLabel, fmtMoney, fromPacks, inchToDn, marginPct, markupPct,
  packBreakdown, packLabel, parseDiameter, sellFromMarkup, stockStatus,
} from './calc';
import {
  addItem, applyMovement, blankItemDraft, computeStats, createEmptyState,
  defaultFilter, deleteField, exportBackupJson, exportCsv, filterItems,
  importBackupJson, importCsv, undoLastMovement, validateItem,
} from './store';
import { fieldsForItem, FIELD_LIBRARY } from './fields';

describe('упаковки: штуки в коробке', () => {
  it('137 шт при 25 в коробке = 5 кор. + 12 шт', () => {
    expect(packBreakdown(137, 25)).toEqual({ packs: 5, remainder: 12, pcs: 137 });
  });
  it('без упаковки — packs 0', () => {
    expect(packBreakdown(48, 0)).toEqual({ packs: 0, remainder: 48, pcs: 48 });
  });
  it('калькулятор коробок', () => {
    expect(fromPacks(2, 25, 3)).toBe(53);
    expect(fromPacks(5, 50)).toBe(250);
  });
  it('человеческая подпись упаковки', () => {
    expect(packLabel({ qty: 254, perPack: 50, unit: 'шт' })).toContain('5 кор. × 50');
    expect(packLabel({ qty: 137, perPack: 25, unit: 'шт' })).toContain('+ 12 шт');
    expect(packLabel({ qty: 10, perPack: 0, unit: 'шт' })).toBe('');
  });
});

describe('цены и наценка', () => {
  it('наценка 30% к закупке 430 = 559', () => {
    expect(sellFromMarkup(430, 30)).toBe(559);
  });
  it('маржа и наценка считаются по-разному', () => {
    expect(marginPct(100, 200)).toBe(50);
    expect(markupPct(100, 200)).toBe(100);
    expect(marginPct(0, 100)).toBe(100);
    expect(marginPct(100, 0)).toBe(0);
  });
  it('формат денег по-русски', () => {
    expect(fmtMoney(26900, '₸').replace(/\u00A0/g, ' ')).toBe('26 900 ₸');
  });
});

describe('диаметры DN <-> дюймы', () => {
  it('стандартные соответствия сантехники', () => {
    expect(inchToDn(0.5)).toBe(15);
    expect(inchToDn(0.75)).toBe(20);
    expect(inchToDn(1)).toBe(25);
    expect(inchToDn(1.5)).toBe(40);
    expect(inchToDn(2)).toBe(50);
  });
  it('парсит ввод пользователя в любом виде', () => {
    expect(parseDiameter('1/2')?.dn).toBe(15);
    expect(parseDiameter('3/4"')?.dn).toBe(20);
    expect(parseDiameter('1-1/2')?.dn).toBe(40);
    expect(parseDiameter('DN50')?.dn).toBe(50);
    expect(parseDiameter('20')?.dn).toBe(20);
    expect(parseDiameter('2')?.dn).toBe(50);
    expect(parseDiameter('') ).toBeNull();
    expect(parseDiameter('abc') ).toBeNull();
  });
  it('подпись диаметра', () => {
    expect(dnToInchLabel(20)).toContain('3/4');
    expect(dnToInchLabel(33)).toBe('DN33');
  });
});

describe('статус остатка', () => {
  it('порог minQty работает', () => {
    expect(stockStatus({ qty: 0, minQty: 5 }).level).toBe('out');
    expect(stockStatus({ qty: 5, minQty: 5 }).level).toBe('low');
    expect(stockStatus({ qty: 6, minQty: 5 }).level).toBe('ok');
    expect(stockStatus({ qty: 6, minQty: 0 }).level).toBe('ok');
  });
});

describe('склад: товары и движения', () => {
  it('приход/расход/инвентаризация пишут историю, undo откатывает', () => {
    const s = createEmptyState(false);
    const item = addItem(s, { ...blankItemDraft(s.categories[0].id), name: 'Кран 1/2', qty: 10, unit: 'шт' });
    applyMovement(s, item.id, { type: 'in', qty: 5, reason: 'Поставка' });
    expect(item.qty).toBe(15);
    expect(s.movements[0].qtyDelta).toBe(5);
    applyMovement(s, item.id, { type: 'out', qty: 3 });
    expect(item.qty).toBe(12);
    applyMovement(s, item.id, { type: 'adjust', qty: 20 });
    expect(item.qty).toBe(20);
    undoLastMovement(s);
    expect(item.qty).toBe(12);
    // списание больше остатка не уходит в минус
    const mv = applyMovement(s, item.id, { type: 'writeoff', qty: 999 });
    expect(item.qty).toBe(0);
    expect(mv?.qtyDelta).toBe(-12);
  });

  it('валидация: имя обязательно, дубли артикула запрещены, обязательные поля', () => {
    const s = createEmptyState(false);
    expect(validateItem(s, blankItemDraft('')).some((e) => e.includes('название'))).toBe(true);
    const a = { ...blankItemDraft(s.categories[0].id), name: 'Труба', sku: 'T-1' };
    addItem(s, a);
    const errs = validateItem(s, { ...a, name: 'Другая труба' }, undefined);
    expect(errs.some((e) => e.includes('Артикул'))).toBe(true);
    // тот же товар редактируется — дубля нет
    expect(validateItem(s, a, s.items[0].id)).toEqual([]);
  });

  it('удаление поля чистит значения у товаров', () => {
    const s = createEmptyState(false);
    const f = s.fields[0];
    const item = addItem(s, { ...blankItemDraft(''), name: 'X', fields: { [f.id]: 20 } });
    deleteField(s, f.id);
    expect(item.fields[f.id]).toBeUndefined();
  });

  it('поиск ищет по артикулу, штрихкоду и кастомным полям', () => {
    const s = createEmptyState(true);
    const bySku = filterItems(s, { ...defaultFilter(), query: 'kran-15' });
    expect(bySku.length).toBeGreaterThan(0);
    const byField = filterItems(s, { ...defaultFilter(), query: 'Латунь' });
    expect(byField.length).toBeGreaterThan(0);
    const onlyOut = filterItems(s, { ...defaultFilter(), status: 'out' });
    expect(onlyOut.every((i) => i.qty === 0)).toBe(true);
  });

  it('статистика склада сходится', () => {
    const s = createEmptyState(true);
    const stats = computeStats(s);
    expect(stats.skuCount).toBe(s.items.length);
    expect(stats.sellTotal).toBeGreaterThan(stats.buyTotal);
    expect(stats.profitTotal).toBe(stats.sellTotal - stats.buyTotal);
    expect(stats.outCount).toBeGreaterThanOrEqual(1);
  });
});

describe('CSV и бэкап', () => {
  it('CSV экспорт с BOM и разделителем ; для Excel, импорт обратно', () => {
    const s = createEmptyState(true);
    const csv = exportCsv(s);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Название;Артикул');
    const fresh = createEmptyState(false);
    const added = importCsv(fresh, csv);
    expect(added).toBe(s.items.length);
    expect(fresh.items.some((i) => i.sku === 'KRAN-15')).toBe(true);
  });

  it('JSON бэкап roundtrip', () => {
    const s = createEmptyState(true);
    const restored = importBackupJson(exportBackupJson(s));
    expect(restored.items.length).toBe(s.items.length);
    expect(restored.fields.length).toBe(s.fields.length);
  });

  it('импорт чужого JSON даёт понятную ошибку', () => {
    expect(() => importBackupJson('{"hello":1}')).toThrow();
  });
});

describe('каталог полей', () => {
  it('в библиотеке хватает сантехнических пресетов', () => {
    expect(FIELD_LIBRARY.length).toBeGreaterThanOrEqual(20);
    expect(FIELD_LIBRARY.some((p) => p.label.includes('Диаметр'))).toBe(true);
    expect(FIELD_LIBRARY.some((p) => p.label.includes('коробке'))).toBe(true);
  });
  it('поля категории не текут в чужие категории', () => {
    const s = createEmptyState(false);
    const forCat = fieldsForItem(s.fields, s.categories[0].id);
    expect(forCat.length).toBeGreaterThan(0);
    const other = fieldsForItem(s.fields, 'no-such-cat');
    // глобальные поля видны везде
    expect(other.length).toBe(forCat.filter((f) => f.categoryId === null).length);
  });
});
