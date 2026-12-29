import { describe, expect, it } from 'vitest';
import {
  dnToInchLabel, fmtMoney, fromPacks, inchToDn, marginPct, markupPct,
  packBreakdown, packLabel, parseDiameter, sellFromMarkup, stockStatus,
} from './calc';
import {
  addClient, addItem, applyMovement, blankItemDraft, computeStats, createEmptyState,
  defaultFilter, defaultSettings, deleteClient, deleteField, exportBackupJson, exportCsv, filterItems,
  importBackupJson, importCsv, itemPhotos, normalizeItemPhotos, resolveClient, undoLastMovement, validateItem,
} from './store';
import { fieldsForItem, FIELD_LIBRARY } from './fields';
import { compareVersions, isNewerTag, parseTagVersion } from './updates';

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

  it('валидация: имя обязательно, цены не отрицательные', () => {
    const s = createEmptyState(false);
    expect(validateItem(s, blankItemDraft('')).some((e) => e.includes('название'))).toBe(true);
    const a = { ...blankItemDraft(s.categories[0].id), name: 'Труба' };
    addItem(s, a);
    expect(validateItem(s, a, s.items[0].id)).toEqual([]);
    const bad = { ...a, name: 'Другая труба', priceSell: -1 };
    expect(validateItem(s, bad).some((e) => e.includes('Цены не могут быть отрицательными'))).toBe(true);
  });

  it('удаление поля чистит значения у товаров', () => {
    const s = createEmptyState(false);
    const f = s.fields[0];
    const item = addItem(s, { ...blankItemDraft(''), name: 'X', fields: { [f.id]: 20 } });
    deleteField(s, f.id);
    expect(item.fields[f.id]).toBeUndefined();
  });

  it('поиск ищет по названию, бренду и кастомным полям', () => {
    const s = createEmptyState(true);
    const byName = filterItems(s, { ...defaultFilter(), query: 'кран шаровой' });
    expect(byName.length).toBeGreaterThan(0);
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
    expect(csv).toContain('Название;Бренд');
    const fresh = createEmptyState(false);
    const added = importCsv(fresh, csv);
    expect(added).toBe(s.items.length);
    expect(fresh.items.some((i) => i.name.startsWith('Кран шаровой 1/2'))).toBe(true);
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

describe('настройки: новые модули, дефолты и минус-остаток', () => {
  it('дефолты содержат все новые переключатели', () => {
    const s = defaultSettings();
    expect(s.catalogView).toBe('cards');
    expect(s.showStock).toBe(true);
    expect(s.packsEnabled).toBe(true);
    expect(s.photosEnabled).toBe(true);
    expect(s.movementsTab).toBe(true);
    expect(s.favoritesEnabled).toBe(true);
    expect(s.allowNegativeStock).toBe(false);
    expect(s.autoCheckUpdates).toBe(true);
    expect(s.theme).toBe('dark');
  });

  it('мерж старого JSON без новых ключей подставляет дефолты', () => {
    const stored = JSON.parse('{"orgName":"Склад","currency":"₽","hidePrices":true}');
    const merged = { ...defaultSettings(), ...stored };
    expect(merged.orgName).toBe('Склад');
    expect(merged.hidePrices).toBe(true);
    expect(merged.packsEnabled).toBe(true);
    expect(merged.allowNegativeStock).toBe(false);
    expect(merged.catalogView).toBe('cards');
  });

  it('валюта всегда тенге, даже если в импортированном бэкапе другая', () => {
    const st = importBackupJson(JSON.stringify({ items: [], categories: [], fields: [], settings: { currency: '₽' } }));
    expect(st.settings.currency).toBe('₸');
    expect(createEmptyState(false).settings.currency).toBe('₸');
  });

  it('легаси артикул/штрихкод из старого бэкапа вырезаются при импорте', () => {
    const st = importBackupJson(JSON.stringify({
      items: [{ id: 'x', name: 'Труба', sku: 'T-1', barcode: '460', categoryId: '', qty: 1, unit: 'шт', perPack: 0, priceBuy: 0, priceSell: 0, minQty: 0, location: '', supplier: '', note: '', favorite: false, archived: false, fields: {}, createdAt: 0, updatedAt: 0 }],
      categories: [], fields: [], settings: { barcodeScanner: true, autoBarcode: true },
    }));
    const item = st.items[0] as unknown as Record<string, unknown>;
    expect(item.sku).toBeUndefined();
    expect(item.barcode).toBeUndefined();
    expect((st.settings as unknown as Record<string, unknown>).barcodeScanner).toBeUndefined();
    expect((st.settings as unknown as Record<string, unknown>).autoBarcode).toBeUndefined();
  });

  it('остаток в минус запрещён по умолчанию и разрешён настройкой', () => {
    const s = createEmptyState(false);
    const item = addItem(s, { ...blankItemDraft(s.categories[0].id), name: 'Труба', qty: 3, unit: 'шт' });
    const mv = applyMovement(s, item.id, { type: 'out', qty: 10 });
    expect(item.qty).toBe(0);
    expect(mv?.qtyAfter).toBe(0);
    s.settings.allowNegativeStock = true;
    const mv2 = applyMovement(s, item.id, { type: 'out', qty: 10 });
    expect(item.qty).toBe(-10);
    expect(mv2?.qtyAfter).toBe(-10);
  });

});

describe('обновления: сравнение версий релизов', () => {
  it('парсит тег xlone1c-v1.0.12 и отбрасывает чужие теги', () => {
    expect(parseTagVersion('xlone1c-v1.0.12')).toEqual([1, 0, 12]);
    expect(parseTagVersion('studioeffect-v1.3.44')).toBeNull();
    expect(parseTagVersion('xlone1c-v1.0')).toBeNull();
    expect(parseTagVersion('borken')).toBeNull();
  });

  it('сравнивает версии и определяет новинку', () => {
    expect(compareVersions([1, 0, 5], [1, 0, 6])).toBe(-1);
    expect(compareVersions([1, 2, 0], [1, 1, 9])).toBe(1);
    expect(compareVersions([1, 0, 5], [1, 0, 5])).toBe(0);
    expect(isNewerTag('xlone1c-v1.0.9', 'xlone1c-v1.0.5')).toBe(true);
    expect(isNewerTag('xlone1c-v1.0.5', 'xlone1c-v1.0.5')).toBe(false);
    expect(isNewerTag('xlone1c-v1.0.3', 'xlone1c-v1.0.5')).toBe(false);
  });
});

describe('скидки и клиенты', () => {
  function saleState() {
    const s = createEmptyState(false);
    const item = addItem(s, { ...blankItemDraft(s.categories[0].id), name: 'Кран 3/4', qty: 10, unit: 'шт', priceBuy: 430, priceSell: 620 });
    return { s, item };
  }

  it('скидка в процентах считается от цены продажи × количество', () => {
    const { s, item } = saleState();
    const mv = applyMovement(s, item.id, { type: 'out', qty: 2, discountPct: 10 });
    expect(mv?.discountAmount).toBe(124);
    expect(mv?.discountPct).toBe(10);
    expect(mv?.priceSell).toBe(620);
  });

  it('скидка суммой имеет приоритет, процент пересчитывается', () => {
    const { s, item } = saleState();
    const mv = applyMovement(s, item.id, { type: 'out', qty: 1, discountAmount: 62 });
    expect(mv?.discountAmount).toBe(62);
    expect(mv?.discountPct).toBe(10);
  });

  it('скидка не может превысить сумму продажи', () => {
    const { s, item } = saleState();
    const mv = applyMovement(s, item.id, { type: 'out', qty: 1, discountPct: 100, discountAmount: 99999 });
    expect(mv?.discountAmount).toBe(620);
  });

  it('скидка только для продаж: на приходе игнорируется', () => {
    const { s, item } = saleState();
    const mv = applyMovement(s, item.id, { type: 'in', qty: 1, discountPct: 50 });
    expect(mv?.discountAmount).toBeUndefined();
  });

  it('resolveClient создаёт и находит по имени без учёта регистра', () => {
    const { s } = saleState();
    const a = resolveClient(s, 'Нурлан');
    const b = resolveClient(s, '  нурлан ');
    expect(a?.id).toBe(b?.id);
    expect(s.clients.length).toBe(1);
    expect(resolveClient(s, '   ')).toBeNull();
  });

  it('статистика: выручка, скидки и раскладка по клиентам', () => {
    const { s, item } = saleState();
    const cli = resolveClient(s, 'Нурлан')!;
    applyMovement(s, item.id, { type: 'out', qty: 2, discountPct: 10, clientId: cli.id, clientName: cli.name });
    applyMovement(s, item.id, { type: 'out', qty: 1 });
    const st = computeStats(s);
    expect(st.discountTotal).toBe(124);
    expect(st.revenueTotal).toBe(1240 - 124 + 620);
    expect(st.byClient.length).toBe(1);
    expect(st.byClient[0].clientName).toBe('Нурлан');
    expect(st.byClient[0].discountTotal).toBe(124);
    expect(st.byClient[0].sales).toBe(1);
  });

  it('удаление клиента не трогает историю продаж', () => {
    const { s, item } = saleState();
    const cli = addClient(s, { name: 'Асан', discountPct: 5 });
    applyMovement(s, item.id, { type: 'out', qty: 1, discountPct: 5, clientId: cli.id, clientName: cli.name });
    deleteClient(s, cli.id);
    expect(s.clients.length).toBe(0);
    expect(s.movements[0].clientName).toBe('Асан');
    expect(computeStats(s).discountTotal).toBe(31);
    expect(computeStats(s).byClient[0].clientName).toBe('Асан');
  });

  it('бэкап JSON сохраняет клиентов, скидки и настройку модуля', () => {
    const { s, item } = saleState();
    const cli = addClient(s, { name: 'Нурлан', phone: '+7 701', discountPct: 7 });
    applyMovement(s, item.id, { type: 'out', qty: 1, discountPct: 7, clientId: cli.id, clientName: cli.name });
    s.settings.discountsEnabled = false;
    const restored = importBackupJson(exportBackupJson(s));
    expect(restored.clients.length).toBe(1);
    expect(restored.clients[0].discountPct).toBe(7);
    expect(restored.movements[0].discountAmount).toBeCloseTo(43.4, 2);
    expect(restored.settings.discountsEnabled).toBe(false);
  });

  it('старый бэкап без клиентов загружается с пустым списком и дефолтами', () => {
    const { s } = saleState();
    const raw = JSON.parse(exportBackupJson(s));
    delete raw.state.clients;
    delete raw.state.settings.discountsEnabled;
    const restored = importBackupJson(JSON.stringify(raw));
    expect(restored.clients).toEqual([]);
    expect(restored.settings.discountsEnabled).toBe(true);
  });

  it('дефолт модуля скидок включён', () => {
    expect(defaultSettings().discountsEnabled).toBe(true);
  });
});

describe('фотографии товаров', () => {
  it('itemPhotos: список photos приоритетнее legacy photo', () => {
    expect(itemPhotos({ photo: 'legacy' })).toEqual(['legacy']);
    expect(itemPhotos({ photos: ['a', 'b'], photo: 'a' })).toEqual(['a', 'b']);
    expect(itemPhotos({})).toEqual([]);
  });

  it('normalizeItemPhotos мигрирует legacy photo и синхронизирует главное', () => {
    const s = createEmptyState(false);
    const item = addItem(s, { ...blankItemDraft(s.categories[0].id), name: 'Смеситель', photo: 'data:x' });
    normalizeItemPhotos(s);
    expect(item.photos).toEqual(['data:x']);
    expect(item.photo).toBe('data:x');
    item.photos!.push('data:y');
    normalizeItemPhotos(s);
    expect(item.photo).toBe('data:x');
    expect(item.photos).toEqual(['data:x', 'data:y']);
  });

  it('бэкап сохраняет несколько фото на товар', () => {
    const s = createEmptyState(false);
    addItem(s, { ...blankItemDraft(s.categories[0].id), name: 'Смеситель', photos: ['data:1', 'data:2', 'data:3'] });
    const restored = importBackupJson(exportBackupJson(s));
    expect(restored.items[0].photos).toEqual(['data:1', 'data:2', 'data:3']);
    expect(itemPhotos(restored.items[0]).length).toBe(3);
  });

  it('старый бэкап только с photo получает photos из него', () => {
    const s = createEmptyState(false);
    addItem(s, { ...blankItemDraft(s.categories[0].id), name: 'Смеситель', photo: 'data:old' });
    const raw = JSON.parse(exportBackupJson(s));
    delete raw.state.items[0].photos;
    const restored = importBackupJson(JSON.stringify(raw));
    expect(restored.items[0].photos).toEqual(['data:old']);
  });
});

describe('чистый старт после установки', () => {
  it('без демо: категории и поля есть, товаров и движений нет', () => {
    const s = createEmptyState(false);
    expect(s.items.length).toBe(0);
    expect(s.movements.length).toBe(0);
    expect(s.categories.length).toBeGreaterThan(0);
    expect(s.fields.length).toBeGreaterThan(0);
    expect(s.clients.length).toBe(0);
  });
});
