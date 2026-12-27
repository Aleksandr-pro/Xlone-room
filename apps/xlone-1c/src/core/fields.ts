// Каталог готовых полей и пресеты «под сантехнику».
// Пользователь может в один тап добавить любое поле на карточку товара,
// изменить его, сделать обязательным, показать в списке,
// а также создать своё поле любого типа. Это отвечает на «где-то диаметр,
// где-то просто количество, а где-то штуки в коробке».

import type { FieldDef, FieldType } from './types';
import { uid } from './types';

export interface FieldPreset {
  label: string;
  type: FieldType;
  unit?: string;
  options?: string[];
  placeholder?: string;
  group: string;
  hint: string;
}

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Текст',
  number: 'Число',
  integer: 'Целое число',
  price: 'Цена (деньги)',
  select: 'Список (выбор)',
  boolean: 'Да / Нет',
  date: 'Дата',
  diameter: 'Диаметр (мм / дюймы)',
  url: 'Ссылка',
  color: 'Цвет',
};

export const FIELD_LIBRARY: FieldPreset[] = [
  // Размеры и соединения
  { label: 'Диаметр DN', type: 'diameter', unit: 'мм', group: 'Размеры', hint: 'DN15 = 1/2", DN20 = 3/4", DN25 = 1"...', placeholder: 'Например, 20 или 3/4' },
  { label: 'Толщина стенки', type: 'number', unit: 'мм', group: 'Размеры', hint: 'Для труб и фитингов', placeholder: '2.8' },
  { label: 'Длина', type: 'number', unit: 'м', group: 'Размеры', hint: 'Длина трубы, шланга, полотенцесушителя...', placeholder: '4' },
  { label: 'Ширина', type: 'number', unit: 'мм', group: 'Размеры', hint: '', placeholder: '600' },
  { label: 'Высота', type: 'number', unit: 'мм', group: 'Размеры', hint: '', placeholder: '850' },
  { label: 'Глубина', type: 'number', unit: 'мм', group: 'Размеры', hint: '', placeholder: '400' },
  { label: 'Объём', type: 'number', unit: 'л', group: 'Размеры', hint: 'Бак, котёл, ванна...', placeholder: '80' },
  { label: 'Межосевое расстояние', type: 'number', unit: 'мм', group: 'Размеры', hint: 'Для смесителей — обычно 150 мм', placeholder: '150' },

  // Резьба и подключения
  { label: 'Резьба', type: 'select', options: ['Наружная', 'Внутренняя', 'Накидная гайка', 'Американка', 'Без резьбы'], group: 'Резьба и подключения', hint: 'Тип соединения' },
  { label: 'Тип соединения', type: 'select', options: ['Резьбовое', 'Сварное', 'Клеевое', 'Обжимное', 'Быстросъёмное', 'Фланцевое'], group: 'Резьба и подключения', hint: 'Как соединяется с трубой' },
  { label: 'Подключение воды', type: 'select', options: ['1/2"', '3/4"', '1"', '1-1/4"', '1-1/2"', '2"', 'Гибкая подводка'], group: 'Резьба и подключения', hint: 'Вход воды' },
  { label: 'Эксцентрики в комплекте', type: 'boolean', group: 'Резьба и подключения', hint: 'Для смесителей' },

  // Материалы и свойства
  { label: 'Материал', type: 'select', options: ['Латунь', 'Нержавеющая сталь', 'Сталь', 'Чугун', 'Медь', 'PPR (полипропилен)', 'ПВХ', 'Металлопластик', 'Пластик', 'Силумин', 'Керамика', 'Фарфор'], group: 'Материал и свойства', hint: 'Из чего сделан' },
  { label: 'Покрытие', type: 'select', options: ['Хром', 'Матовый чёрный', 'Белый', 'Сталь (брашированная)', 'Золото', 'Без покрытия'], group: 'Материал и свойства', hint: 'Финишная отделка' },
  { label: 'Цвет', type: 'select', options: ['Белый', 'Чёрный', 'Хром', 'Серый', 'Бежевый', 'Другой'], group: 'Материал и свойства', hint: 'Цвет изделия' },
  { label: 'Рабочее давление PN', type: 'number', unit: 'бар', group: 'Материал и свойства', hint: 'Например, PN16, PN25', placeholder: '16' },
  { label: 'Макс. температура', type: 'number', unit: '°C', group: 'Материал и свойства', hint: '', placeholder: '95' },
  { label: 'Пропускная способность', type: 'number', unit: 'л/мин', group: 'Материал и свойства', hint: 'Расход воды' },

  // Упаковка и логистика
  { label: 'Штук в коробке', type: 'integer', unit: 'шт/кор', group: 'Упаковка', hint: 'Сколько штук в одной упаковке поставщика', placeholder: '25' },
  { label: 'Количество коробок', type: 'integer', unit: 'кор', group: 'Упаковка', hint: 'Целых коробок на складе', placeholder: '2' },
  { label: 'Вес', type: 'number', unit: 'кг', group: 'Упаковка', hint: '', placeholder: '0.35' },
  { label: 'Габариты упаковки', type: 'text', group: 'Упаковка', hint: 'Длинa × ширина × высота', placeholder: '40×30×20 см' },

  // Гарантия, сроки, прочее
  { label: 'Гарантия', type: 'number', unit: 'мес', group: 'Гарантия и сроки', hint: 'Срок гарантии производителя', placeholder: '12' },
  { label: 'Дата производства', type: 'date', group: 'Гарантия и сроки', hint: '' },
  { label: 'Срок годности до', type: 'date', group: 'Гарантия и сроки', hint: 'Для герметиков, клея и т.п.' },
  { label: 'Страна происхождения', type: 'text', group: 'Гарантия и сроки', hint: '', placeholder: 'Китай, Россия, Германия...' },
  { label: 'Модель / серия', type: 'text', group: 'Гарантия и сроки', hint: 'Серия у смесителей, унитазов...', placeholder: ' серия M01' },
  { label: 'Применение', type: 'text', group: 'Гарантия и сроки', hint: 'ХВС, ГВС, отопление, канализация...', placeholder: 'Для горячей воды' },
  { label: 'Ссылка на товар', type: 'url', group: 'Гарантия и сроки', hint: 'Страница поставщика или производителя', placeholder: 'https://...' },
  { label: 'Комплектация', type: 'text', group: 'Гарантия и сроки', hint: 'Что в коробке', placeholder: 'Смеситель, эксцентрики, прокладки' },
  { label: 'Заметка', type: 'text', group: 'Гарантия и сроки', hint: 'Любая своя строка', placeholder: '...' },
];

export function makeFieldDef(
  partial: Partial<FieldDef> & { label: string; type: FieldType },
): FieldDef {
  return {
    id: uid('fld'),
    label: partial.label,
    type: partial.type,
    unit: partial.unit,
    options: partial.options ? [...partial.options] : undefined,
    required: partial.required ?? false,
    inList: partial.inList ?? true,
    placeholder: partial.placeholder,
    defaultValue: partial.defaultValue,
    categoryId: partial.categoryId ?? null,
    group: partial.group,
  };
}

/** Поля, которые применимы к товару: глобальные + поля его категории. */
export function fieldsForItem(fields: FieldDef[], categoryId: string): FieldDef[] {
  return fields.filter((f) => f.categoryId === null || f.categoryId === categoryId);
}

export function fieldById(fields: FieldDef[], id: string): FieldDef | undefined {
  return fields.find((f) => f.id === id);
}

/** Пресетный стартовый набор полей для нового склада сантехники. */
export function defaultFields(): FieldDef[] {
  const pick = (label: string, extra: Partial<FieldDef> = {}): FieldDef => {
    const preset = FIELD_LIBRARY.find((p) => p.label === label);
    if (!preset) return makeFieldDef({ label, type: 'text', ...extra });
    return makeFieldDef({ ...preset, ...extra });
  };
  return [
    pick('Диаметр DN'),
    pick('Резьба'),
    pick('Материал'),
    pick('Рабочее давление PN', { inList: false }),
    pick('Штук в коробке', { inList: true }),
    pick('Страна происхождения', { inList: false }),
  ];
}
