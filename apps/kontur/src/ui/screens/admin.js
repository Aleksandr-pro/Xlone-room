/** Кабинет администратора: школа, учителя, классы, ученики. */

import { h, initials, plural } from '../dom.js';
import { confirmSheet, field, header, openSheet, select, showTextSheet } from '../components.js';
import { randomPassword, translit } from './teacher.js';

export function adminScreen(app) {
  const overview = app.kontur.call('admin_overview');
  const root = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1' } });

  root.append(
    header({
      title: app.kontur.me?.name || 'Администратор',
      subtitle: overview.school || 'Школа не указана',
      actions: [h('button.icon-btn', { type: 'button', 'aria-label': 'Профиль', onclick: () => app.go({ name: 'profile' }) }, '⋯')],
    }),
    h('main.main', {},
      h('div.row', {},
        h('button.btn.btn--small', { type: 'button', onclick: () => openAddTeacher(app) }, 'Учитель'),
        h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => openAddClass(app, overview.teachers) }, 'Класс'),
        h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => openAddStudent(app, overview.classes) }, 'Ученик'),
      ),

      h('h2.section-title', { text: `Учителя · ${overview.teachers.length}` }),
      overview.teachers.length
        ? h('ul.list', {}, ...overview.teachers.map((teacher) =>
            h('li.list__item', {},
              h('div.avatar', { text: initials(teacher.name) }),
              h('div', {},
                h('div', { text: teacher.name }),
                h('div.small.muted', { text: `${teacher.login} · ${plural(teacher.classes, 'класс', 'класса', 'классов')}` }),
              ),
              h('div.spacer'),
              h('span.small.muted', { text: plural(teacher.students, 'ученик', 'ученика', 'учеников') }),
            ),
          ))
        : h('div.empty', { text: 'Учителей пока нет' }),

      h('h2.section-title', { text: `Классы · ${overview.classes.length}` }),
      overview.classes.length
        ? h('ul.list', {}, ...overview.classes.map((klass) =>
            h('li.list__item', {},
              h('div', {},
                h('div', { text: `${klass.name}` }),
                h('div.small.muted', { text: `${klass.teacherName || 'без учителя'} · ${plural(klass.students, 'ученик', 'ученика', 'учеников')}` }),
              ),
              h('div.spacer'),
              h('button.btn.btn--quiet.btn--small', {
                type: 'button',
                onclick: async () => {
                  const confirmed = await confirmSheet(app, {
                    title: `Удалить ${klass.name}?`,
                    text: 'Удалить можно только пустой класс.',
                    confirmLabel: 'Удалить',
                    danger: true,
                  });
                  if (!confirmed) return;
                  try {
                    app.kontur.call('admin_delete_class', { classId: klass.id });
                    app.refresh();
                  } catch (error) {
                    app.toast(error.message, { error: true });
                  }
                },
              }, '✕'),
            ),
          ))
        : h('div.empty', { text: 'Классов пока нет' }),

      h('h2.section-title', { text: `Ученики · ${overview.students.length}` }),
      overview.students.length
        ? h('ul.list', {}, ...overview.students.slice(0, 60).map((student) =>
            h('li.list__item', {},
              h('div.avatar', { text: initials(student.name) }),
              h('div', {},
                h('div', { text: student.name }),
                h('div.small.muted', { text: `${student.className || 'без класса'} · ${student.login}` }),
              ),
              h('div.spacer'),
              h('button.btn.btn--quiet.btn--small', {
                type: 'button',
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
          ))
        : h('div.empty', { text: 'Учеников пока нет' }),
    ),
  );

  return root;
}

function openAddTeacher(app) {
  const name = field({ label: 'Имя и фамилия', placeholder: 'Серик Жумабаевич' });
  const login = field({ label: 'Логин', autocapitalize: 'none' });
  const password = field({ label: 'Пароль', value: randomPassword() });

  name.input.addEventListener('input', () => {
    if (login.input.dataset.manual === '1') return;
    login.input.value = translit(name.input.value);
  });
  login.input.addEventListener('input', () => {
    login.input.dataset.manual = '1';
  });

  const sheet = openSheet(app, {
    title: 'Новый учитель',
    body: h('div.stack', {}, name, login, password, h('p.small.muted', { text: 'Учитель сам создаст свои классы и задания.' })),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('admin_add_teacher', {
              name: name.input.value,
              login: login.input.value,
              password: password.input.value,
            });
            const credentials = `Логин: ${login.input.value}\nПароль: ${password.input.value}`;
            sheet.close();
            app.refresh();
            showTextSheet(app, {
              title: 'Доступ учителя',
              text: credentials,
              fileName: 'Доступ учителя.txt',
            });
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Добавить'),
    ],
  });
}

function openAddClass(app, teachers) {
  if (!teachers.length) {
    app.toast('Сначала добавьте учителя', { error: true });
    return;
  }
  const name = field({ label: 'Название класса', placeholder: '7А', maxlength: 16 });
  const grade = select({
    label: 'Параллель',
    value: '7',
    options: [7, 8, 9, 10, 11].map((value) => ({ value: String(value), label: `${value} класс` })),
  });
  const teacher = select({
    label: 'Учитель',
    value: teachers[0].id,
    options: teachers.map((item) => ({ value: item.id, label: item.name })),
  });

  const sheet = openSheet(app, {
    title: 'Новый класс',
    body: h('div.stack', {}, name, grade, teacher),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('admin_add_class', {
              name: name.input.value,
              grade: Number(grade.querySelector('select').value),
              teacherId: teacher.querySelector('select').value,
            });
            sheet.close();
            app.refresh();
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Добавить'),
    ],
  });
}

function openAddStudent(app, classes) {
  if (!classes.length) {
    app.toast('Сначала добавьте класс', { error: true });
    return;
  }
  const name = field({ label: 'Имя и фамилия', placeholder: 'Дана Кенжебай' });
  const login = field({ label: 'Логин', autocapitalize: 'none' });
  const password = field({ label: 'Пароль', value: randomPassword() });
  const klass = select({
    label: 'Класс',
    value: classes[0].id,
    options: classes.map((item) => ({ value: item.id, label: item.name })),
  });

  name.input.addEventListener('input', () => {
    if (login.input.dataset.manual === '1') return;
    login.input.value = translit(name.input.value);
  });
  login.input.addEventListener('input', () => {
    login.input.dataset.manual = '1';
  });

  const sheet = openSheet(app, {
    title: 'Новый ученик',
    body: h('div.stack', {}, name, klass, login, password),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('admin_add_student', {
              name: name.input.value,
              login: login.input.value,
              password: password.input.value,
              classId: klass.querySelector('select').value,
            });
            const credentials = `Логин: ${login.input.value}\nПароль: ${password.input.value}`;
            sheet.close();
            app.refresh();
            showTextSheet(app, {
              title: 'Доступ ученика',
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
