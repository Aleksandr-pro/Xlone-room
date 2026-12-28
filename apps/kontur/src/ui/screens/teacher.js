/** Кабинет учителя: задания, работы учеников, классы. */

import { dateTime, h, initials, plural, shortDate } from '../dom.js';
import { badge, confirmSheet, emptyState, field, fileImportButton, header, openSheet, progress, select, showTextSheet } from '../components.js';

const TABS = [
  { id: 'assignments', label: 'Задания' },
  { id: 'reviews', label: 'Работы' },
  { id: 'classes', label: 'Классы' },
];

export function teacherScreen(app) {
  const overview = app.kontur.call('teacher_overview');
  const tab = app.teacherTab || 'assignments';
  const screen = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1' } });

  const reviewCount = overview.inbox.filter((item) => item.grade === null).length;

  screen.append(
    header({
      title: app.kontur.me?.name || 'Учитель',
      subtitle: app.kontur.school || 'Контур',
      actions: [
        h('button.icon-btn', { type: 'button', 'aria-label': 'Профиль', onclick: () => app.go({ name: 'profile' }) }, '⋯'),
      ],
    }),
    h('nav.tabs', {},
      ...TABS.map((item) =>
        h(
          `button.tab${tab === item.id ? '.tab--active' : ''}`,
          { type: 'button', onclick: () => app.go({ name: 'teacher', tab: item.id }) },
          item.id === 'reviews' && reviewCount ? `${item.label} · ${reviewCount}` : item.label,
        ),
      ),
    ),
  );

  const main = h('main.main', {});
  if (tab === 'assignments') main.append(...assignmentsTab(app, overview));
  else if (tab === 'reviews') main.append(...reviewsTab(app, overview));
  else main.append(...classesTab(app, overview));

  screen.append(main);
  return screen;
}

function assignmentsTab(app, overview) {
  const nodes = [
    h('button.btn.btn--block', { type: 'button', onclick: () => app.go({ name: 'assignment-new' }) }, 'Новое задание'),
  ];
  if (!overview.assignments.length) {
    nodes.push(emptyState('Пока нет заданий. Создайте первое — ученики увидят его после ввода кода.'));
    return nodes;
  }
  for (const assignment of overview.assignments) {
    const card = h('div.card.card--tap', { onclick: () => openAssignmentSheet(app, assignment) },
      h('div.card__row', {},
        h('h3.card__title', { text: assignment.topic }),
        h('div.spacer'),
        badge(assignment.map === 'kz' ? 'Казахстан' : 'Мир', 'accent'),
      ),
      h('p.card__text', { text: `${assignment.classNames.join(', ') || 'класс не выбран'} · срок ${shortDate(assignment.dueAt)}` }),
      progress(assignment.submitted, assignment.expected || assignment.submitted || 1),
      h('p.small.muted', {
        text: `Сдано ${assignment.submitted} из ${assignment.expected} · оценено ${assignment.graded} · объектов ${assignment.objects}`,
      }),
    );
    nodes.push(card);
  }
  return nodes;
}

function openAssignmentSheet(app, assignment) {
  const sheet = openSheet(app, {
    title: assignment.topic,
    body: h('div.stack', {},
      h('p.card__text', { text: `Карта: ${assignment.map === 'kz' ? 'Казахстан' : 'Мир'}\nКлассы: ${assignment.classNames.join(', ') || '—'}\nВыдано: ${dateTime(assignment.publishAt)}\nСрок: ${dateTime(assignment.dueAt)}` }),
      h('div.row', {},
        h('button.btn.btn--small', {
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
        h('button.btn.btn--ghost.btn--small', {
          type: 'button',
          onclick: () => {
            sheet.close();
            app.go({ name: 'assignment-edit', id: assignment.id });
          },
        }, 'Изменить'),
      ),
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
  });
}

function reviewsTab(app, overview) {
  const nodes = [];
  nodes.push(
    h('div.row', {},
      h('button.btn.btn--small', { type: 'button', onclick: () => importWork(app) }, 'Вставить код работы'),
      h('div.spacer'),
      overview.inbox.length
        ? h('span.small.muted', { text: `Всего ${plural(overview.inbox.length, 'работа', 'работы', 'работ')}` })
        : null,
    ),
  );
  if (!overview.inbox.length) {
    nodes.push(emptyState('Работ пока нет. Ученик отправит файл — вставьте его код сюда, и работа появится в списке.'));
    return nodes;
  }
  for (const item of overview.inbox) {
    const graded = item.grade !== null;
    nodes.push(
      h('div.card.card--tap', { onclick: () => app.go({ name: 'review', id: item.submissionId }) },
        h('div.card__row', {},
          h('div.avatar', { text: initials(item.studentName) }),
          h('div', {},
            h('h3.card__title', { text: item.studentName }),
            h('p.small.muted', { text: `${item.className || 'класс не указан'} · ${item.topic}` }),
          ),
          h('div.spacer'),
          graded ? badge(`${item.grade}/10`, 'done') : badge('На проверку', 'warn'),
        ),
        h('p.small.muted', { text: `Сдано ${dateTime(item.submittedAt)} · отметок ${item.marks}` }),
      ),
    );
  }
  return nodes;
}

export function importWork(app) {
  const area = field({ label: 'Код работы', as: 'textarea', placeholder: 'KNTS1.…', class: 'mono' });
  const pick = fileImportButton(app, (content) => {
    area.input.value = content;
  });
  const sheet = openSheet(app, {
    title: 'Работа ученика',
    body: h('div.stack', {}, area, pick, h('p.small.muted', { text: 'Вставьте весь текст, который прислал ученик — лишние слова не помешают.' })),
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
    h('div.row', {},
      h('button.btn.btn--small', { type: 'button', onclick: () => openAddClass(app) }, 'Добавить класс'),
      h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => openAddStudent(app, overview) }, 'Добавить ученика'),
    ),
  ];
  if (!overview.classes.length) {
    nodes.push(emptyState('Нет классов. Добавьте класс, например 7А, потом учеников.'));
    return nodes;
  }
  for (const klass of overview.classes) {
    const card = h('div.card', {},
      h('div.card__row', {},
        h('h3.card__title', { text: klass.name }),
        h('div.spacer'),
        h('span.small.muted', { text: plural(klass.students.length, 'ученик', 'ученика', 'учеников') }),
      ),
    );
    if (klass.students.length) {
      card.append(
        h('ul.list', {},
          ...klass.students.map((student) =>
            h('li.list__item', {},
              h('div.avatar', { text: initials(student.name) }),
              h('div', { style: { minWidth: '0' } },
                h('div', { text: student.name }),
                h('div.small.muted', { text: `логин: ${student.login}` }),
              ),
              h('div.spacer'),
              h('button.btn.btn--quiet.btn--small', {
                type: 'button',
                onclick: () => openResetPassword(app, student),
              }, 'Пароль'),
              h('button.btn.btn--quiet.btn--small', {
                type: 'button',
                onclick: async () => {
                  const confirmed = await confirmSheet(app, { title: 'Удалить ученика?', text: `${student.name} и его работы будут удалены.`, confirmLabel: 'Удалить', danger: true });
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
          ),
        ),
      );
    }
    nodes.push(card);
  }
  return nodes;
}

function openAddClass(app) {
  const name = field({ label: 'Название класса', placeholder: '7А', maxlength: 16 });
  const grade = select({
    label: 'Параллель',
    value: '7',
    options: [7, 8, 9, 10, 11].map((value) => ({ value: String(value), label: `${value} класс` })),
  });
  const sheet = openSheet(app, {
    title: 'Новый класс',
    body: h('div.stack', {}, name, grade),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('teacher_add_class', { name: name.input.value, grade: Number(grade.querySelector('select').value) });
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
  const name = field({ label: 'Имя и фамилия', placeholder: 'Дана Кенжебай' });
  const login = field({ label: 'Логин', autocapitalize: 'none', placeholder: 'dana' });
  const password = field({ label: 'Пароль', value: randomPassword(), placeholder: 'минимум 4 символа' });
  const klass = select({ label: 'Класс', options: classOptions, value: classOptions[0].value });

  name.input.addEventListener('input', () => {
    if (login.input.dataset.manual === '1') return;
    login.input.value = translit(name.input.value);
  });
  login.input.addEventListener('input', () => {
    login.input.dataset.manual = '1';
  });

  const sheet = openSheet(app, {
    title: 'Новый ученик',
    body: h('div.stack', {}, name, klass, login, password, h('p.small.muted', { text: 'Передайте ученику логин и пароль — по ним он войдёт на своём телефоне.' })),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('teacher_add_student', {
              name: name.input.value,
              login: login.input.value,
              password: password.input.value,
              classId: klass.querySelector('select').value,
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

function openResetPassword(app, student) {
  const password = field({ label: 'Новый пароль', value: randomPassword() });
  const sheet = openSheet(app, {
    title: `Пароль: ${student.name}`,
    body: h('div.stack', {}, password, h('p.small.muted', { text: 'Старый пароль перестанет работать.' })),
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
