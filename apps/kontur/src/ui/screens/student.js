/** Экран ученика: мои задания и ввод кода от учителя. */

import { dateTime, h, plural, shortDate } from '../dom.js';
import { badge, emptyState, field, fileImportButton, header, openSheet } from '../components.js';

const STATUS = {
  new: { text: 'Не начато', kind: '' },
  draft: { text: 'Черновик', kind: 'warn' },
  submitted: { text: 'Сдано', kind: 'accent' },
  graded: { text: 'Оценено', kind: 'done' },
};

export function studentScreen(app) {
  const overview = app.kontur.call('student_overview');
  const screen = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1' } });

  screen.append(
    header({
      title: app.kontur.me?.name || 'Ученик',
      subtitle: overview.class ? `${overview.class.name} класс` : 'Класс не указан',
      actions: [h('button.icon-btn', { type: 'button', 'aria-label': 'Профиль', onclick: () => app.go({ name: 'profile' }) }, '⋯')],
    }),
  );

  const main = h('main.main', {});
  main.append(
    h('button.btn.btn--ghost.btn--block', { type: 'button', onclick: () => openImport(app) }, 'Ввести код от учителя'),
  );

  if (!overview.assignments.length) {
    main.append(emptyState('Заданий пока нет. Учитель пришлёт код — вставьте его кнопкой выше.'));
    screen.append(main);
    return screen;
  }

  const active = overview.assignments.filter((item) => item.status !== 'graded');
  const done = overview.assignments.filter((item) => item.status === 'graded');

  if (active.length) {
    main.append(h('h2.section-title', { text: 'Сейчас' }));
    for (const item of active) main.append(assignmentCard(app, item));
  }
  if (done.length) {
    main.append(h('h2.section-title', { text: `Оценённые ${plural(done.length, 'работа', 'работы', 'работ')}` }));
    for (const item of done) main.append(assignmentCard(app, item));
  }

  screen.append(main);
  return screen;
}

function assignmentCard(app, item) {
  const status = STATUS[item.status] || STATUS.new;
  const card = h('div.card.card--tap', {
    onclick: () => {
      if (item.status === 'submitted' || item.status === 'graded') {
        app.go({ name: 'review', id: null, assignmentId: item.id, own: true });
      } else {
        app.go({ name: 'editor', id: item.id });
      }
    },
  },
    h('div.card__row', {},
      h('h3.card__title', { text: item.topic }),
      h('div.spacer'),
      item.grade !== null ? badge(`${item.grade}/10`, 'done') : badge(status.text, status.kind),
    ),
    h('p.card__text', {
      text: `${item.map === 'kz' ? 'Казахстан' : 'Мир'} · ${item.teacherName || 'учитель'}\nСрок: ${shortDate(item.dueAt)}`,
    }),
    item.instruction ? h('p.small.muted', { text: item.instruction }) : null,
    item.status === 'graded' && item.comment ? h('p.small.muted', { text: `Комментарий: ${item.comment}` }) : null,
  );
  return card;
}

function openImport(app) {
  const area = field({ label: 'Текст или код', as: 'textarea', placeholder: 'KNTA1.…', class: 'mono' });
  const submit = h('button.btn.btn--block', { type: 'button' }, 'Добавить');
  submit.addEventListener('click', () => {
    const raw = area.input.value;
    const isGrades = raw.includes('KNTR1');
    try {
      if (isGrades) {
        const data = app.kontur.call('grades_import', { code: raw });
        sheet.close();
        app.toast(`Оценка ${data.grade}/10`);
        app.go({ name: 'student' });
        return;
      }
      const data = app.kontur.call('assignment_import', { code: raw });
      sheet.close();
      app.toast(data.duplicate ? 'Это задание уже есть' : 'Задание добавлено');
      app.go({ name: 'editor', id: data.assignmentId });
    } catch (error) {
      app.toast(error.message, { error: true });
    }
  });

  const pick = fileImportButton(app, (content) => {
    area.input.value = content;
  });

  const sheet = openSheet(app, {
    title: 'Код от учителя',
    body: h('div.stack', {}, area, pick, h('p.small.muted', { text: 'Подойдёт код задания или код с оценками. Вставляйте весь текст сообщения — лишнее не помешает.' })),
    actions: [submit],
  });
}

export { openImport };
