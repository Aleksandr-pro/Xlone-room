/** Создание и правка домашнего задания. */

import { h } from '../dom.js';
import { badge, field, header, openSheet, showTextSheet } from '../components.js';

const MAPS = [
  { code: 'kz', title: 'Казахстан' },
  { code: 'world', title: 'Мир' },
];

function toDateInput(iso, fallbackDays) {
  const date = iso ? new Date(iso) : new Date(Date.now() + fallbackDays * 86400000);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function fromDateInput(value, endOfDay) {
  if (!value) return null;
  const date = new Date(`${value}T${endOfDay ? '23:59:00' : '00:00:00'}`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function assignmentFormScreen(app, assignmentId = null) {
  const overview = app.kontur.call('teacher_overview');
  const existing = assignmentId ? app.kontur.call('assignment_detail', { assignmentId }).assignment : null;

  const state = {
    map: existing?.map || 'kz',
    classes: new Set(existing?.classIds || overview.classes.map((klass) => klass.id)),
    objects: new Set(existing?.objectKeys || []),
    showAll: false,
  };

  const topic = field({ label: 'Тема задания', placeholder: 'Рельеф Казахстана', value: existing?.topic || '', maxlength: 90 });
  const instruction = field({
    label: 'Пояснение для ученика',
    as: 'textarea',
    placeholder: 'Что нужно отметить и подписать',
    value: existing?.instruction || '',
    maxlength: 400,
  });
  const publish = field({ label: 'Когда выдать', type: 'date', value: toDateInput(existing?.publishAt, 0) });
  const due = field({ label: 'Срок сдачи', type: 'date', value: toDateInput(existing?.dueAt, 7) });

  const mapChips = h('div.chips');
  const classChips = h('div.chips');
  const objectList = h('div.stack');
  const counter = h('span.small.muted');

  function renderMaps() {
    mapChips.replaceChildren(
      ...MAPS.map((map) =>
        h(
          `button.chip${state.map === map.code ? '.chip--active' : ''}`,
          {
            type: 'button',
            onclick: () => {
              state.map = map.code;
              state.objects = new Set();
              renderMaps();
              renderObjects();
            },
          },
          map.title,
        ),
      ),
    );
  }

  function renderClasses() {
    if (!overview.classes.length) {
      classChips.replaceChildren(h('span.small.muted', { text: 'Сначала добавьте класс во вкладке «Классы».' }));
      return;
    }
    classChips.replaceChildren(
      ...overview.classes.map((klass) =>
        h(
          `button.chip${state.classes.has(klass.id) ? '.chip--active' : ''}`,
          {
            type: 'button',
            onclick: () => {
              if (state.classes.has(klass.id)) state.classes.delete(klass.id);
              else state.classes.add(klass.id);
              renderClasses();
            },
          },
          `${klass.name} · ${klass.students.length}`,
        ),
      ),
    );
  }

  function renderObjects() {
    const groups = app.kontur.catalogs[state.map] || [];
    const nodes = [];
    let total = 0;
    for (const group of groups) {
      const items = group.items.filter((item) => state.showAll || item.tier === 1 || state.objects.has(item.key));
      if (!items.length) continue;
      nodes.push(
        h('div.stack', { style: { gap: '6px' } },
          h('span.field__label', { text: group.title }),
          h('div.chips', {},
            ...items.map((item) =>
              h(
                `button.chip${state.objects.has(item.key) ? '.chip--active' : ''}`,
                {
                  type: 'button',
                  title: item.title,
                  onclick: () => {
                    if (state.objects.has(item.key)) state.objects.delete(item.key);
                    else state.objects.add(item.key);
                    renderObjects();
                  },
                },
                item.title,
              ),
            ),
          ),
        ),
      );
      total += items.length;
    }
    objectList.replaceChildren(...nodes);
    counter.textContent = `Выбрано ${state.objects.size} из ${groups.reduce((sum, group) => sum + group.items.length, 0)}`;
    if (!total) objectList.append(h('p.small.muted', { text: 'Для этой карты пока нет объектов.' }));
  }

  renderMaps();
  renderClasses();
  renderObjects();

  const save = h('button.btn.btn--block', { type: 'button' }, existing ? 'Сохранить' : 'Создать задание');
  save.addEventListener('click', () => {
    const payload = {
      topic: topic.input.value,
      map: state.map,
      classIds: [...state.classes],
      objects: [...state.objects],
      instruction: instruction.input.value,
      publishAt: fromDateInput(publish.input.value, false),
      dueAt: fromDateInput(due.input.value, true),
    };
    try {
      if (existing) {
        app.kontur.call('assignment_update', { assignmentId: existing.id, ...payload });
        app.toast('Задание обновлено');
        app.go({ name: 'teacher', tab: 'assignments' });
        return;
      }
      const data = app.kontur.call('assignment_create', payload);
      app.go({ name: 'teacher', tab: 'assignments' });
      const exported = app.kontur.call('assignment_export', { assignmentId: data.assignmentId });
      showTextSheet(app, {
        title: 'Задание готово',
        hint: 'Отправьте код в класс — ученики вставят его в приложении, и задание появится у них.',
        text: exported.text,
        fileName: exported.fileName,
      });
    } catch (error) {
      app.toast(error.message, { error: true });
    }
  });

  return h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1' } },
    header({
      title: existing ? 'Правка задания' : 'Новое задание',
      subtitle: 'Ученику показывается только карта, остальное он делает сам',
      onBack: () => app.go({ name: 'teacher', tab: 'assignments' }),
    }),
    h('main.main', {},
      h('div.card.stack', {}, topic, instruction),
      h('div.card.stack', {},
        h('span.field__label', { text: 'Контурная карта' }),
        mapChips,
      ),
      h('div.card.stack', {},
        h('span.field__label', { text: 'Классы' }),
        classChips,
      ),
      h('div.card.stack', {},
        h('div.card__row', {},
          h('span.field__label', { text: 'Что должны отметить' }),
          h('div.spacer'),
          h('button.btn.btn--quiet.btn--small', {
            type: 'button',
            onclick: () => {
              state.showAll = !state.showAll;
              renderObjects();
            },
          }, 'Все объекты'),
        ),
        counter,
        objectList,
        h('p.small.muted', { text: 'Список видит только учитель: он помогает проверить работу. Ученик видит чистую карту.' }),
      ),
      h('div.card.stack', {}, publish, due),
      save,
    ),
    null,
  );
}
