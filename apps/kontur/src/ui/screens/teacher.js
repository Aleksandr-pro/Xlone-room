/** Кабинет учителя: задания, работы учеников, классы. */

import { dateTime, h, initials, plural, shortDate } from '../dom.js';
import {
  badge,
  confirmSheet,
  emptyState,
  field,
  fileImportButton,
  header,
  listRow,
  openSheet,
  progress,
  sectionHeading,
  select,
  showTextSheet,
  stat,
} from '../components.js';

const TABS = [
  { id: 'assignments', label: 'Задания' },
  { id: 'reviews', label: 'Работы' },
  { id: 'classes', label: 'Классы' },
];

const REVIEW_FILTERS = [
  { id: 'all', label: 'Все' },
  { id: 'todo', label: 'На проверку' },
  { id: 'done', label: 'Оценено' },
];

export function teacherScreen(app) {
  const overview = app.kontur.call('teacher_overview');
  const tab = app.teacherTab || 'assignments';
  const screen = h('div.screen');

  const toGrade = overview.inbox.filter((item) => item.grade === null).length;
  const students = overview.classes.reduce((sum, klass) => sum + klass.students.length, 0);

  screen.append(
    header({
      lead: h('div.avatar.avatar--lg', { 'aria-hidden': 'true', text: initials(app.kontur.me?.name || 'У') }),
      title: app.kontur.me?.name || 'Учитель',
      subtitle: app.kontur.school || 'Контур',
      badge: badge('Учитель', 'role'),
      actions: [
        h('button.icon-btn', { type: 'button', 'aria-label': 'Профиль', onclick: () => app.go({ name: 'profile' }) }, '⋯'),
      ],
    }),
    h('div.stats', {},
      stat(overview.assignments.length, plural(overview.assignments.length, 'задание', 'задания', 'заданий')),
      stat(toGrade, 'на проверку', toGrade ? 'warn' : ''),
      stat(students, plural(students, 'ученик', 'ученика', 'учеников')),
    ),
    h('nav.tabs', { 'aria-label': 'Разделы кабинета' },
      ...TABS.map((item) => {
        const count = item.id === 'reviews' ? toGrade : item.id === 'classes' ? overview.classes.length : 0;
        const active = tab === item.id;
        return h(
          `button.tab${active ? '.tab--active' : ''}`,
          {
            type: 'button',
            'aria-pressed': active ? 'true' : 'false',
            onclick: () => app.go({ name: 'teacher', tab: item.id }),
          },
          item.label,
          count ? h('span.tab__count', { text: String(count) }) : null,
        );
      }),
    ),
  );

  const main = h('main.main', {});
  if (tab === 'assignments') main.append(...assignmentsTab(app, overview));
  else if (tab === 'reviews') main.append(...reviewsTab(app, overview));
  else main.append(...classesTab(app, overview));

  screen.append(main);
  return screen;
}

/** Заголовок листа с «картой» и сроком — общий для карточки и листа. */
function assignmentMeta(assignment) {
  return `${assignment.classNames.join(', ') || 'класс не выбран'} · срок ${shortDate(assignment.dueAt)}`;
}

function assignmentsTab(app, overview) {
  const nodes = [
    h('button.btn.btn--block', { type: 'button', onclick: () => app.go({ name: 'assignment-new' }) }, 'Новое задание'),
  ];

  if (!overview.assignments.length) {
    nodes.push(emptyState('Заданий пока нет. Создайте первое — ученики увидят его после ввода кода.'));
    return nodes;
  }

  nodes.push(sectionHeading('Задания', { count: overview.assignments.length }));

  for (const assignment of overview.assignments) {
    const expected = assignment.expected || assignment.submitted || 1;
    const open = () => openAssignmentSheet(app, assignment);
    const card = h(
      'div.card.card--tap',
      {
        onclick: open,
        role: 'button',
        tabindex: '0',
        onkeydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            open();
          }
        },
      },
      h('div.card__row',
        {},
        h('div.card__text-block',
          {},
          h('h3.card__title', { text: assignment.topic }),
          h('p.card__text', { text: assignmentMeta(assignment) }),
        ),
        h('div.spacer'),
        badge(assignment.map === 'kz' ? 'Казахстан' : 'Мир', 'accent'),
      ),
      progress(assignment.submitted, expected),
      h('div.card__row.card__row--tight',
        {},
        h('span.small', { text: `Сдано ${assignment.submitted} из ${assignment.expected}` }),
        h('div.spacer'),
        h('span.small.muted', { text: `оценено ${assignment.graded}` }),
        h('span.card__chevron', { 'aria-hidden': 'true', text: '›' }),
      ),
    );
    nodes.push(card);
  }
  return nodes;
}

function openAssignmentSheet(app, assignment) {
  const details = h('dl.detail-list', {},
    h('div.detail-list__row', {}, h('dt', { text: 'Карта' }), h('dd', { text: assignment.map === 'kz' ? 'Казахстан' : 'Мир' })),
    h('div.detail-list__row', {}, h('dt', { text: 'Классы' }), h('dd', { text: assignment.classNames.join(', ') || '—' })),
    h('div.detail-list__row', {}, h('dt', { text: 'Выдано' }), h('dd', { text: dateTime(assignment.publishAt) || '—' })),
    h('div.detail-list__row', {}, h('dt', { text: 'Срок' }), h('dd', { text: dateTime(assignment.dueAt) || '—' })),
    h('div.detail-list__row', {}, h('dt', { text: 'Сдано' }), h('dd', { text: `${assignment.submitted} из ${assignment.expected}, оценено ${assignment.graded}` })),
  );

  const sheet = openSheet(app, {
    title: assignment.topic,
    hint: 'Карта: ' + (assignment.map === 'kz' ? 'Казахстан' : 'Мир'),
    body: h('div.stack', {}, details),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            const data = app.kontur.call('assignment_export', { assignmentId: assignment.id });
            sheet.close();
            showTextSheet(app, {
              title: 'Код задания',
              hint: 'Отправьте этот текст в класс. Ученик вставит код в приложении — задание появится у него на карте.',
              text: data.text,
              fileName: data.fileName,
            });
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Поделиться кодом'),
      h('div.row',
        {},
        h('button.btn.btn--ghost.btn--small', {
          type: 'button',
          onclick: () => {
            sheet.close();
            app.go({ name: 'assignment-edit', id: assignment.id });
          },
        }, 'Изменить'),
        h('div.spacer'),
        h('button.btn.btn--danger.btn--small', {
          type: 'button',
          onclick: async () => {
            sheet.close();
            const confirmed = await confirmSheet(app, {
              title: 'Удалить задание?',
              text: 'Вместе с заданием удалятся сданные работы по нему.',
              confirmLabel: 'Удалить',
              danger: true,
            });
            if (!confirmed) return;
            try {
              app.kontur.call('assignment_delete', { assignmentId: assignment.id });
              app.toast('Задание удалено');
              app.refresh();
            } catch (error) {
              app.toast(error.message, { error: true });
            }
          },
        }, 'Удалить задание'),
      ),
    ],
  });
}

function reviewsTab(app, overview) {
  const nodes = [];

  if (!overview.inbox.length) {
    nodes.push(
      h('div.row', {},
        h('button.btn.btn--small', { type: 'button', onclick: () => importWork(app) }, 'Вставить код работы'),
        h('div.spacer'),
      ),
      emptyState(
        'Работ пока нет. Ученик отправит файл — вставьте его код сюда, и работа появится в списке.',
        h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => importWork(app) }, 'Вставить код работы'),
      ),
    );
    return nodes;
  }

  const todo = overview.inbox.filter((item) => item.grade === null).length;
  const done = overview.inbox.length - todo;

  const rows = [];
  const list = h('ul.list');
  const empty = h('li.empty.empty--compact', { text: 'В этой группе работ нет.' });
  empty.hidden = true;

  const applyFilter = (id, chips) => {
    app.teacherReviewFilter = id;
    let visible = 0;
    for (const row of rows) {
      const ok = id === 'all' || (id === 'todo' ? row.dataset.state === 'todo' : row.dataset.state === 'done');
      row.hidden = !ok;
      if (ok) visible += 1;
    }
    empty.hidden = visible > 0;
    for (const chip of chips) {
      const active = chip.dataset.filter === id;
      chip.classList.toggle('chip--active', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  };

  const chips = REVIEW_FILTERS.map((filter) => {
    const count = filter.id === 'todo' ? todo : filter.id === 'done' ? done : overview.inbox.length;
    const chip = h(
      'button.chip',
      {
        type: 'button',
        'aria-pressed': 'false',
        onclick: () => applyFilter(filter.id, chips),
      },
      filter.label,
      count ? h('span.chip__count', { text: String(count) }) : null,
    );
    chip.dataset.filter = filter.id;
    return chip;
  });

  for (const item of overview.inbox) {
    const graded = item.grade !== null;
    const row = listRow({
      lead: h('div.avatar', { 'aria-hidden': 'true', text: initials(item.studentName) }),
      title: item.studentName,
      meta: `${item.className || 'класс не указан'} · ${item.topic}`,
      tail: h('div.list__tail-inner',
        {},
        graded ? badge(`${item.grade}/10`, 'done') : badge('На проверку', 'warn'),
        h('span.card__chevron', { 'aria-hidden': 'true', text: '›' }),
      ),
      onclick: () => app.go({ name: 'review', id: item.submissionId }),
      ariaLabel: `Работа: ${item.studentName}`,
    });
    row.dataset.state = graded ? 'done' : 'todo';
    row.dataset.search = `${item.studentName} ${item.className || ''} ${item.topic}`.toLowerCase();
    rows.push(row);
    list.append(row);
  }
  list.append(empty);

  nodes.push(
    h('div.toolbar', {},
      h('button.btn.btn--small', { type: 'button', onclick: () => importWork(app) }, 'Вставить код работы'),
      h('div.spacer'),
      h('span.small.muted', { text: `Всего ${plural(overview.inbox.length, 'работа', 'работы', 'работ')}` }),
    ),
    h('div.chips.chips--filters', {}, ...chips),
    list,
  );

  applyFilter(app.teacherReviewFilter || 'all', chips);
  return nodes;
}

export function importWork(app) {
  const area = field({ label: 'Код работы', as: 'textarea', placeholder: 'KNTS1.…', class: 'mono', required: true });
  const pick = fileImportButton(app, (content) => {
    area.input.value = content;
  });
  const sheet = openSheet(app, {
    title: 'Работа ученика',
    body: h('div.stack', {},
      area,
      pick,
      h('p.small.muted', { text: 'Вставьте весь текст, который прислал ученик — лишние слова не помешают.' }),
    ),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            const data = app.kontur.call('submission_import', { code: area.input.value });
            sheet.close();
            app.toast(`Работа: ${data.studentName}`);
            app.go({ name: 'review', id: data.submissionId });
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Добавить работу'),
    ],
  });
}

function classesTab(app, overview) {
  const nodes = [
    h('div.toolbar', {},
      h('button.btn.btn--small', { type: 'button', onclick: () => openAddClass(app) }, 'Добавить класс'),
      h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => openAddStudent(app, overview) }, 'Добавить ученика'),
    ),
  ];

  if (!overview.classes.length) {
    nodes.push(
      emptyState(
        'Нет классов. Добавьте класс, например 7А, потом учеников.',
        h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => openAddClass(app) }, 'Добавить класс'),
      ),
    );
    return nodes;
  }

  nodes.push(sectionHeading('Классы', { count: overview.classes.length }));

  for (const klass of overview.classes) {
    const card = h('div.card.card--sheet',
      {},
      h('div.card__row',
        {},
        h('h3.card__title', { text: klass.name }),
        h('div.spacer'),
        badge(plural(klass.students.length, 'ученик', 'ученика', 'учеников')),
      ),
    );
    if (klass.students.length) {
      card.append(
        h('ul.list.list--inside',
          {},
          ...klass.students.map((student) =>
            listRow({
              lead: h('div.avatar', { 'aria-hidden': 'true', text: initials(student.name) }),
              title: student.name,
              meta: `логин: ${student.login}`,
              tail: h('div.list__tail-inner',
                {},
                h('button.btn.btn--quiet.btn--small', {
                  type: 'button',
                  onclick: () => openResetPassword(app, student),
                }, 'Пароль'),
                h('button.icon-btn.icon-btn--danger', {
                  type: 'button',
                  'aria-label': `Удалить ученика ${student.name}`,
                  onclick: async () => {
                    const confirmed = await confirmSheet(app, {
                      title: 'Удалить ученика?',
                      text: `${student.name} и его работы будут удалены.`,
                      confirmLabel: 'Удалить',
                      danger: true,
                    });
                    if (!confirmed) return;
                    try {
                      app.kontur.call('admin_delete_user', { userId: student.id });
                      app.refresh();
                    } catch (error) {
                      app.toast(error.message, { error: true });
                    }
                  },
                }, '✕'),
              ),
            }),
          ),
        ),
      );
    } else {
      card.append(h('p.small.muted', { text: 'В классе пока нет учеников.' }));
    }
    nodes.push(card);
  }
  return nodes;
}

function openAddClass(app) {
  const name = field({ label: 'Название класса', placeholder: '7А', maxlength: 16, required: true });
  const grade = select({
    label: 'Параллель',
    value: '7',
    options: [7, 8, 9, 10, 11].map((value) => ({ value: String(value), label: `${value} класс` })),
  });
  const sheet = openSheet(app, {
    title: 'Новый класс',
    hint: 'Класс появится в списке, туда можно добавлять учеников.',
    body: h('div.stack', {}, name, grade),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('teacher_add_class', { name: name.input.value, grade: Number(grade.select.value) });
            sheet.close();
            app.toast('Класс добавлен');
            app.refresh();
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Добавить'),
    ],
  });
}

export function openAddStudent(app, overview) {
  const classOptions = overview.classes.map((klass) => ({ value: klass.id, label: klass.name }));
  if (!classOptions.length) {
    app.toast('Сначала добавьте класс', { error: true });
    return;
  }
  const name = field({ label: 'Имя и фамилия', placeholder: 'Дана Кенжебай', required: true });
  const login = field({ label: 'Логин', autocapitalize: 'none', placeholder: 'dana', hint: 'Подставляется из имени — можно поправить.' });
  const password = field({ label: 'Пароль', value: randomPassword(), hint: 'Минимум 4 символа. Покажем один раз.' });
  const klass = select({ label: 'Класс', options: classOptions, value: classOptions[0].value, required: true });

  name.input.addEventListener('input', () => {
    if (login.input.dataset.manual === '1') return;
    login.input.value = translit(name.input.value);
  });
  login.input.addEventListener('input', () => {
    login.input.dataset.manual = '1';
  });

  const sheet = openSheet(app, {
    title: 'Новый ученик',
    body: h('div.stack', {},
      name,
      klass,
      login,
      password,
      h('p.small.muted', { text: 'Передайте ученику логин и пароль — по ним он войдёт на своём телефоне.' }),
    ),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('teacher_add_student', {
              name: name.input.value,
              login: login.input.value,
              password: password.input.value,
              classId: klass.select.value,
            });
            const credentials = `Логин: ${login.input.value}\nПароль: ${password.input.value}`;
            sheet.close();
            app.toast('Ученик добавлен');
            app.refresh();
            showTextSheet(app, {
              title: 'Данные для входа',
              hint: 'Логин и пароль для ученика. Пароль больше нигде не показывается.',
              text: credentials,
              fileName: 'Доступ ученика.txt',
            });
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Добавить'),
    ],
  });
}

export function openResetPassword(app, student) {
  const password = field({ label: 'Новый пароль', value: randomPassword(), hint: 'Старый пароль перестанет работать.' });
  const sheet = openSheet(app, {
    title: `Пароль: ${student.name}`,
    body: h('div.stack', {}, password),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('admin_reset_password', { userId: student.id, password: password.input.value });
            sheet.close();
            showTextSheet(app, {
              title: 'Новый пароль',
              text: `Логин: ${student.login}\nПароль: ${password.input.value}`,
              fileName: 'Доступ ученика.txt',
            });
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Сменить пароль'),
    ],
  });
}

export function randomPassword() {
  const digits = String(Math.floor(1000 + Math.random() * 9000));
  return `kz${digits}`;
}

export function translit(text) {
  const map = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i',
  };
  return String(text || '')
    .toLowerCase()
    .split('')
    .map((char) => (map[char] !== undefined ? map[char] : /[a-z0-9]/.test(char) ? char : char === ' ' ? '.' : ''))
    .join('')
    .slice(0, 16)
    .replace(/^\.+|\.+$/g, '');
}
