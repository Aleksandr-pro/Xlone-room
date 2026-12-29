/** Кабинет администратора: школа, учителя, классы, ученики. */

import { h, initials, plural } from '../dom.js';
import {
  badge,
  confirmSheet,
  emptyState,
  field,
  header,
  listRow,
  openSheet,
  searchField,
  sectionHeading,
  select,
  showTextSheet,
  stat,
} from '../components.js';
import { openResetPassword, randomPassword, translit } from './teacher.js';

export function adminScreen(app) {
  const overview = app.kontur.call('admin_overview');
  const root = h('div.screen');

  root.append(
    header({
      lead: h('div.avatar.avatar--lg', { 'aria-hidden': 'true', text: initials(app.kontur.me?.name || 'А') }),
      title: app.kontur.me?.name || 'Администратор',
      subtitle: overview.school || 'Школа не указана',
      badge: badge('Администратор', 'role'),
      actions: [
        h('button.icon-btn', { type: 'button', 'aria-label': 'Профиль', onclick: () => app.go({ name: 'profile' }) }, '⋯'),
      ],
    }),
    h('div.stats', {},
      stat(overview.teachers.length, plural(overview.teachers.length, 'учитель', 'учителя', 'учителей')),
      stat(overview.classes.length, plural(overview.classes.length, 'класс', 'класса', 'классов')),
      stat(overview.students.length, plural(overview.students.length, 'ученик', 'ученика', 'учеников')),
    ),
    h('main.main', {},
      h('div.toolbar.toolbar--wrap', { 'aria-label': 'Добавить' },
        h('button.btn.btn--small', { type: 'button', onclick: () => openAddTeacher(app) }, '＋ Учитель'),
        h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => openAddClass(app, overview.teachers) }, '＋ Класс'),
        h('button.btn.btn--ghost.btn--small', { type: 'button', onclick: () => openAddStudent(app, overview.classes) }, '＋ Ученик'),
      ),

      teachersSection(app, overview),
      classesSection(app, overview),
      studentsSection(app, overview),
    ),
  );

  return root;
}

function teachersSection(app, overview) {
  const rows = overview.teachers.map((teacher) =>
    listRow({
      lead: h('div.avatar', { 'aria-hidden': 'true', text: initials(teacher.name) }),
      title: teacher.name,
      meta: `${teacher.login} · ${plural(teacher.classes, 'класс', 'класса', 'классов')} · ${plural(teacher.students, 'ученик', 'ученика', 'учеников')}`,
      tail: h('button.btn.btn--quiet.btn--small', {
        type: 'button',
        'aria-label': `Пароль учителя ${teacher.name}`,
        onclick: () => openResetPassword(app, teacher),
      }, 'Пароль'),
    }),
  );

  return h('section.section.section--teachers',
    {},
    sectionHeading('Учителя', { count: overview.teachers.length }),
    overview.teachers.length
      ? h('ul.list', {}, ...rows)
      : emptyState('Учителей пока нет.'),
  );
}

function classesSection(app, overview) {
  const rows = overview.classes.map((klass) =>
    listRow({
      lead: h('div.class-mark', { 'aria-hidden': 'true', text: String(klass.grade || klass.name).slice(0, 2) }),
      title: klass.name,
      meta: `${klass.teacherName || 'без учителя'} · ${plural(klass.students, 'ученик', 'ученика', 'учеников')}`,
      tail: h('button.icon-btn.icon-btn--danger', {
        type: 'button',
        'aria-label': `Удалить класс ${klass.name}`,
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
    }),
  );

  return h('section.section.section--classes',
    {},
    sectionHeading('Классы', { count: overview.classes.length }),
    overview.classes.length
      ? h('ul.list', {}, ...rows)
      : emptyState('Классов пока нет.'),
  );
}

function studentsSection(app, overview) {
  const rows = [];
  const list = h('ul.list');
  const status = h('span.small.muted');
  const nothing = h('li.empty.empty--compact', { text: 'Никого не нашли — попробуйте другое имя или класс.' });
  nothing.hidden = true;

  for (const student of overview.students) {
    const row = listRow({
      lead: h('div.avatar', { 'aria-hidden': 'true', text: initials(student.name) }),
      title: student.name,
      meta: `${student.className || 'без класса'} · ${student.login}`,
      tail: h('div.list__tail-inner',
        {},
        h('button.btn.btn--quiet.btn--small', {
          type: 'button',
          'aria-label': `Пароль ученика ${student.name}`,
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
    });
    row.dataset.search = `${student.name} ${student.className || ''} ${student.login}`.toLowerCase();
    rows.push(row);
    list.append(row);
  }

  const showAll = () => {
    let visible = 0;
    for (const row of rows) {
      row.hidden = false;
      visible += 1;
    }
    nothing.hidden = visible > 0;
    status.textContent = `${visible} из ${rows.length}`;
  };

  const search = searchField({
    placeholder: 'Найти ученика или класс',
    oninput: (value) => {
      const query = value.trim().toLowerCase();
      if (!query) {
        showAll();
        return;
      }
      let visible = 0;
      for (const row of rows) {
        const ok = row.dataset.search.includes(query);
        row.hidden = !ok;
        if (ok) visible += 1;
      }
      nothing.hidden = visible > 0;
      status.textContent = `${visible} из ${rows.length}`;
    },
  });

  list.append(nothing);
  showAll();

  return h('section.section.section--students',
    {},
    sectionHeading('Ученики', { count: overview.students.length, action: status }),
    overview.students.length
      ? h('div.stack.stack--tight', {}, search, list)
      : emptyState('Учеников пока нет.'),
  );
}

function openAddTeacher(app) {
  const name = field({ label: 'Имя и фамилия', placeholder: 'Серик Жумабаевич', required: true });
  const login = field({ label: 'Логин', autocapitalize: 'none', hint: 'Подставляется из имени — можно поправить.' });
  const password = field({ label: 'Пароль', value: randomPassword(), hint: 'Покажем один раз после создания.' });

  name.input.addEventListener('input', () => {
    if (login.input.dataset.manual === '1') return;
    login.input.value = translit(name.input.value);
  });
  login.input.addEventListener('input', () => {
    login.input.dataset.manual = '1';
  });

  const sheet = openSheet(app, {
    title: 'Новый учитель',
    hint: 'Учитель сам создаст свои классы и задания.',
    body: h('div.stack', {}, name, login, password),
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
  const name = field({ label: 'Название класса', placeholder: '7А', maxlength: 16, required: true });
  const grade = select({
    label: 'Параллель',
    value: '7',
    options: [7, 8, 9, 10, 11].map((value) => ({ value: String(value), label: `${value} класс` })),
  });
  const teacher = select({
    label: 'Учитель',
    value: teachers[0].id,
    options: teachers.map((item) => ({ value: item.id, label: item.name })),
    required: true,
  });

  const sheet = openSheet(app, {
    title: 'Новый класс',
    hint: 'Класс закрепляется за учителем — он увидит его в своём кабинете.',
    body: h('div.stack', {}, name, grade, teacher),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('admin_add_class', {
              name: name.input.value,
              grade: Number(grade.select.value),
              teacherId: teacher.select.value,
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
  const name = field({ label: 'Имя и фамилия', placeholder: 'Дана Кенжебай', required: true });
  const login = field({ label: 'Логин', autocapitalize: 'none', hint: 'Подставляется из имени — можно поправить.' });
  const password = field({ label: 'Пароль', value: randomPassword(), hint: 'Покажем один раз после создания.' });
  const klass = select({
    label: 'Класс',
    value: classes[0].id,
    options: classes.map((item) => ({ value: item.id, label: item.name })),
    required: true,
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
              classId: klass.select.value,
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
