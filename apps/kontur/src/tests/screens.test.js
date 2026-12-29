import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MemoryStorage,
  click,
  clickText,
  fill,
  flush,
  inputs,
  lastSheet,
  newApp,
  setupDom,
  text,
} from './harness.js';

function screenText() {
  return text(document.getElementById('app'));
}

function sheetText() {
  return text(lastSheet());
}

async function createSchool(storage, school = 'СШ №12, Актобе') {
  const app = await newApp(storage);
  clickText('Я учитель');
  const fields = inputs(document.getElementById('app'));
  fill(fields[0], school);
  fill(fields[1], 'Айгуль Сериковна');
  fill(fields[2], 'admin');
  fill(fields[3], 'admin1234');
  clickText('Создать школу');
  assert.match(screenText(), /Айгуль Сериковна/);
  return app;
}

test('администратор заводит учителя, класс и ученика, меняет пароль', async () => {
  await setupDom();
  const storage = new MemoryStorage();
  const app = await createSchool(storage);

  // Учитель.
  clickText('Учитель');
  let fields = inputs(lastSheet()).filter((element) => element.tagName !== 'SELECT');
  fill(fields[0], 'Серик Жумабаевич');
  fill(fields[1], 'serik');
  fill(fields[2], 'teacher12');
  clickText('Добавить', lastSheet());
  assert.match(sheetText(), /Доступ учителя/);
  assert.match(lastSheet().querySelector('textarea').value, /Логин: serik/);
  clickText('Готово', lastSheet());

  // Класс.
  clickText('Класс');
  fields = inputs(lastSheet());
  const nameInput = fields.find((element) => element.tagName === 'INPUT');
  fill(nameInput, '7А');
  clickText('Добавить', lastSheet());
  assert.match(screenText(), /7А/);

  // Ученик: логин подставляется из имени.
  clickText('Ученик');
  fields = inputs(lastSheet());
  const studentFields = fields.filter((element) => element.tagName === 'INPUT');
  fill(studentFields[0], 'Дана Кенжебай');
  assert.equal(studentFields[1].value, 'dana.kenzhebai', 'логин из имени');
  fill(studentFields[2], 'dana1234');
  clickText('Добавить', lastSheet());
  assert.match(sheetText(), /Доступ ученика/);
  assert.match(lastSheet().querySelector('textarea').value, /dana\.kenzhebai/);
  clickText('Готово', lastSheet());
  assert.match(screenText(), /Дана Кенжебай/);

  // Профиль и смена пароля.
  click(document.querySelector('.icon-btn'));
  assert.match(screenText(), /Профиль/);
  assert.match(screenText(), /Логин: admin/);
  clickText('Сменить пароль');
  fields = inputs(lastSheet());
  fill(fields[0], 'admin1234');
  fill(fields[1], 'admin9876');
  clickText('Сохранить', lastSheet());
  await flush();
  assert.match(document.getElementById('toast').textContent, /Пароль изменён/);

  // Выход и вход с новым паролём.
  clickText('Выйти');
  clickText('Выйти', lastSheet());
  await flush();
  assert.match(screenText(), /Начнём|Вход/);
  fields = inputs(document.getElementById('app'));
  fill(fields[0], 'admin');
  fill(fields[1], 'admin9876');
  clickText('Войти');
  await flush();
  assert.match(screenText(), /СШ №12, Актобе/);
  assert.equal(app.kontur.role, 'admin');
});

test('учитель создаёт задание на карте мира и удаляет его', async () => {
  await setupDom();
  const storage = new MemoryStorage();
  const app = await createSchool(storage);

  // Учитель и класс.
  clickText('Учитель');
  let fields = inputs(lastSheet()).filter((element) => element.tagName !== 'SELECT');
  fill(fields[0], 'Серик Жумабаевич');
  fill(fields[1], 'serik');
  fill(fields[2], 'teacher12');
  clickText('Добавить', lastSheet());
  clickText('Готово', lastSheet());
  clickText('Класс');
  fields = inputs(lastSheet());
  fill(fields.find((element) => element.tagName === 'INPUT'), '8Б');
  clickText('Добавить', lastSheet());

  // Переключаемся на учителя.
  app.kontur.call('logout');
  app.go({ name: 'auth', mode: 'login' });
  fields = inputs(document.getElementById('app'));
  fill(fields[0], 'serik');
  fill(fields[1], 'teacher12');
  clickText('Войти');
  await flush();
  assert.equal(app.kontur.role, 'teacher');

  // Задание: карта мира.
  clickText('Новое задание');
  assert.match(screenText(), /Новое задание/);
  const topic = inputs(document.getElementById('app')).find((element) => element.placeholder === 'Рельеф Казахстана');
  fill(topic, 'Страны и океаны');
  clickText('Мир');
  clickText('Создать задание');
  await flush();
  assert.match(sheetText(), /Задание готово/);
  assert.match(lastSheet().querySelector('textarea').value, /KNTA1\./);
  clickText('Готово', lastSheet());
  assert.match(screenText(), /Страны и океаны/);
  assert.match(screenText(), /Мир/);

  // Карточка задания и удаление.
  const card = [...document.querySelectorAll('.card')].find((node) => text(node).includes('Страны и океаны'));
  assert.ok(card, 'карточка задания на месте');
  click(card);
  assert.match(sheetText(), /Карта: Мир/);
  clickText('Удалить', lastSheet());
  await flush();
  clickText('Удалить', lastSheet());
  await flush();
  assert.match(screenText(), /Заданий пока нет|Новое задание/);
});

test('ученик видит подсказку и не может войти с неверным паролем', async () => {
  await setupDom();
  const storage = new MemoryStorage();
  await createSchool(storage);
  const app = await newApp(storage);
  app.kontur.call('logout');
  app.go({ name: 'auth', mode: 'login' });

  let fields = inputs(document.getElementById('app'));
  fill(fields[0], 'admin');
  fill(fields[1], 'wrongpass');
  clickText('Войти');
  await flush();
  assert.match(document.getElementById('toast').textContent, /пароль|Логин|неверн/i);
  assert.equal(app.kontur.role, null);
});

test('администратор ищет учеников и видит сводку по школе', async () => {
  await setupDom();
  const app = await createSchool(new MemoryStorage());

  // Данные готовим через ядро: интерфейс проверяем на списках ниже.
  const teacher = app.kontur.call('admin_add_teacher', { name: 'Серик Жумабаевич', login: 'serik', password: 'teacher12' });
  const a = app.kontur.call('admin_add_class', { name: '7А', grade: 7, teacherId: teacher.userId });
  const b = app.kontur.call('admin_add_class', { name: '8Б', grade: 8, teacherId: teacher.userId });
  app.kontur.call('admin_add_student', { name: 'Дана Кенжебай', login: 'dana', password: 'dana1234', classId: a.classId });
  app.kontur.call('admin_add_student', { name: 'Алишер Тулеу', login: 'alisher', password: 'ali12345', classId: b.classId });
  app.refresh();

  // Сводка: учителя, классы, ученики.
  const stats = [...document.querySelectorAll('.stat')].map((node) => text(node));
  assert.equal(stats.length, 3, 'три плитки сводки');
  assert.match(stats[0], /1\s*учитель/);
  assert.match(stats[1], /2\s*класса/);
  assert.match(stats[2], /2\s*ученика/);

  // Все списки кабинета: учитель, классы, ученики.
  const all = [...document.querySelectorAll('.list__item')].filter((row) => !row.hidden);
  assert.equal(all.length, 5, 'строка учителя, два класса и два ученика');

  const search = document.querySelector('.section--students .search__input');
  assert.ok(search, 'поле поиска на месте');

  const studentRows = () =>
    [...document.querySelectorAll('.section--students .list__item')].filter((row) => !row.hidden);
  assert.equal(studentRows().length, 2, 'в списке учеников двое');

  fill(search, 'дана');
  assert.equal(studentRows().length, 1, 'поиск оставил одного ученика');
  assert.match(text(studentRows()[0]), /Дана Кенжебай/);
  assert.match(text(document.querySelector('.section--students .section-head')), /1 из 2/);

  fill(search, '8Б');
  assert.equal(studentRows().length, 1, 'поиск по классу');
  assert.match(text(studentRows()[0]), /Алишер Тулеу/);

  fill(search, 'Иван');
  assert.equal(studentRows().length, 0, 'ничего не найдено');
  assert.equal(document.querySelector('.section--students .empty--compact').hidden, false, 'подсказка «никого не нашли»');

  const clear = document.querySelector('.section--students .search__clear');
  click(clear);
  assert.equal(studentRows().length, 2, 'очистка вернула всех');
});

test('учитель фильтрует работы и видит счётчики на вкладках', async () => {
  await setupDom();
  const school = await createSchool(new MemoryStorage());
  const teacher = school.kontur.call('admin_add_teacher', { name: 'Серик Жумабаевич', login: 'serik', password: 'teacher12' });
  const klass = school.kontur.call('admin_add_class', { name: '7А', grade: 7, teacherId: teacher.userId });

  // Дальше школа работает как учитель — задание создаёт уже он.
  school.kontur.call('logout');
  school.kontur.call('login', { login: 'serik', password: 'teacher12' });
  const assignment = school.kontur.call('assignment_create', {
    topic: 'Рельеф',
    map: 'kz',
    classIds: [klass.classId],
    instruction: 'Покажите горы.',
  });
  const code = school.kontur.call('assignment_export', { assignmentId: assignment.assignmentId }).code;

  // Ученик на своём устройстве сдаёт пустую работу — она нужна для проверки.
  const student = await newApp(new MemoryStorage());
  student.kontur.call('student_join', { name: 'Дана Кенжебай', password: 'dana1234', className: '7А' });
  const imported = student.kontur.call('assignment_import', { code });
  student.kontur.call('submission_submit', {
    assignmentId: imported.assignmentId,
    marks: [{ id: 'm1', kind: 'point', symbol: 'city', points: [[0.5, 0.5]], label: 'Астана' }],
  });
  const work = student.kontur.call('submission_export', { assignmentId: imported.assignmentId }).code;

  school.kontur.call('submission_import', { code: work });
  school.go({ name: 'teacher', tab: 'reviews' });

  const tabText = text(document.querySelector('.tab--active'));
  assert.match(tabText, /Работы/);
  assert.match(tabText, /1/, 'на вкладке счётчик работ на проверку');

  const rows = () => [...document.querySelectorAll('.list__item')].filter((row) => !row.hidden);
  assert.equal(rows().length, 1);

  clickText('Оценено', document.getElementById('app'));
  assert.equal(rows().length, 0, 'в «Оценено» пока пусто');
  assert.equal(document.querySelector('.empty--compact').hidden, false, 'подсказка о пустой группе');

  clickText('На проверку', document.getElementById('app'));
  assert.equal(rows().length, 1, 'в «На проверку» одна работа');

  clickText('Все', document.getElementById('app'));
  assert.equal(rows().length, 1);
});
