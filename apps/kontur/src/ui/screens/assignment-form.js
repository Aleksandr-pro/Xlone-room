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

/**
 * Экран задания. Учитель задаёт тему, пояснение, карту, классы и сроки —
 * что именно отмечать, он пишет словами. Знаки ученик выбирает сам.
 */
export function assignmentFormScreen(app, assignmentId = null) {
  const overview = app.kontur.call('teacher_overview');
  const existing = assignmentId ? app.kontur.call('assignment_detail', { assignmentId }).assignment : null;

  const state = {
    map: existing?.map || 'kz',
    classes: new Set(existing?.classIds || overview.classes.map((klass) => klass.id)),
  };

  const topic = field({
    label: 'Тема задания',
    placeholder: 'Рельеф Казахстана',
    value: existing?.topic || '',
    maxlength: 90,
    required: true,
    hint: 'Коротко: о чём работа. Ученик увидит тему на карточке.',
  });
  const instruction = field({
    label: 'Пояснение для ученика',
    as: 'textarea',
    placeholder: 'Например: подпишите горы на востоке, крупные реки и областные центры',
    value: existing?.instruction || '',
    maxlength: 400,
    hint: 'Словами опишите, что отметить. Список объектов выбирать не нужно — ученик подберёт знаки сам.',
  });
  const publish = field({ label: 'Когда выдать', type: 'date', value: toDateInput(existing?.publishAt, 0) });
  const due = field({ label: 'Срок сдачи', type: 'date', value: toDateInput(existing?.dueAt, 7) });

  const mapChips = h('div.chips');
  const classChips = h('div.chips');

  function renderMaps() {
    mapChips.replaceChildren(
      ...MAPS.map((map) =>
        h(
          `button.chip${state.map === map.code ? '.chip--active' : ''}`,
          {
            type: 'button',
            'aria-pressed': state.map === map.code ? 'true' : 'false',
            onclick: () => {
              state.map = map.code;
              renderMaps();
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
            'aria-pressed': state.classes.has(klass.id) ? 'true' : 'false',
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

  renderMaps();
  renderClasses();

  const save = h('button.btn.btn--block', { type: 'button' }, existing ? 'Сохранить' : 'Создать задание');
  save.addEventListener('click', () => {
    const payload = {
      topic: topic.input.value,
      map: state.map,
      classIds: [...state.classes],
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

  return h('div.screen',
    {},
    header({
      title: existing ? 'Правка задания' : 'Новое задание',
      subtitle: 'Ученик видит карту и пояснение, знаки выбирает сам',
      onBack: () => app.go({ name: 'teacher', tab: 'assignments' }),
    }),
    h('main.main.form',
      {},
      h('section.form-section', {},
        h('h2.section-title', { text: 'Задание' }),
        topic,
        instruction,
      ),
      h('section.form-section', {},
        h('h2.section-title', { text: 'Контурная карта' }),
        mapChips,
        h('p.small.muted', { text: 'На карте уже есть контуры стран и областей, крупные реки, озёра и подписи — ученику остаётся расставить знаки.' }),
      ),
      h('section.form-section', {},
        h('h2.section-title', { text: 'Классы' }),
        classChips,
      ),
      h('section.form-section', {},
        h('h2.section-title', { text: 'Сроки' }),
        h('div.form-grid', {}, publish, due),
      ),
      h('p.small.muted.form-note', { text: 'Легенда карты соберётся из меток ученика — вы увидите её при проверке.' }),
    ),
    h('div.form-footer', {}, save),
  );
}

/** Быстрый просмотр задания учителем (используется в кабинете). */
export function assignmentFormHint(app, assignment) {
  return openSheet(app, {
    title: assignment.topic,
    body: h('div.stack', {},
      h('div.row', {},
        badge(assignment.map === 'kz' ? 'Казахстан' : 'Мир', 'accent'),
      ),
      h('p.card__text', { text: assignment.instruction || 'Пояснение не заполнено.' }),
    ),
    actions: [],
  });
}
