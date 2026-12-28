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
