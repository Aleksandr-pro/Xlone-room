import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MemoryStorage,
  buttonByText,
  click,
  clickText,
  fill,
  flush,
  inputs,
  lastSheet,
  newApp,
  setupDom,
  tapCanvas,
  text,
  toastText,
} from './harness.js';

const CODE = /KNTA1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}/;
const WORK = /KNTS1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}/;

function screenText() {
  return text(document.getElementById('app'));
}

function sheetText() {
  return text(lastSheet());
}

test('полный путь: школа, класс, задание, работа ученика, оценка', async () => {
  await setupDom();

  // --- Устройство №1: администратор и учитель --------------------------------
  const teacherStorage = new MemoryStorage();
  const teacherApp = await newApp(teacherStorage);

  assert.match(screenText(), /Начнём/);
  clickText('Я учитель');
  let fields = inputs(document.getElementById('app'));
  assert.equal(fields.length, 4, 'школа, имя, логин, пароль');
  fill(fields[0], 'СШ №12, Актобе');
  fill(fields[1], 'Айгуль Сериковна');
  fill(fields[2], 'admin');
  fill(fields[3], 'admin1234');
  clickText('Создать школу');
  assert.match(screenText(), /Айгуль Сериковна/);
  assert.match(screenText(), /СШ №12, Актобе/);

  // Учитель.
  clickText('Учитель');
  fields = inputs(lastSheet()).filter((element) => element.tagName !== 'SELECT');
  fill(fields[0], 'Серик Жумабаевич');
  fill(fields[1], 'serik');
  fill(fields[2], 'teacher12');
  clickText('Добавить', lastSheet());
  assert.match(sheetText(), /Доступ учителя/);
  clickText('Готово', lastSheet());
  assert.match(screenText(), /Серик Жумабаевич/);

  // Класс.
  clickText('Класс');
  const classSheet = lastSheet();
  const classInputs = inputs(classSheet);
  fill(classInputs[0], '7А');
  clickText('Добавить', classSheet);
  assert.match(screenText(), /7А/);

  // Ученик.
  clickText('Ученик');
  const studentSheet = lastSheet();
  const studentFields = inputs(studentSheet).filter((element) => element.tagName !== 'SELECT');
  fill(studentFields[0], 'Дана Кенжебай');
  fill(studentFields[1], 'dana');
  fill(studentFields[2], 'dana1234');
  clickText('Добавить', studentSheet);
  assert.match(sheetText(), /Доступ ученика/);
  clickText('Готово', lastSheet());

  // Вход учителя.
  click(document.querySelector('[aria-label="Профиль"]'));
  assert.match(screenText(), /Профиль/);
  clickText('Выйти');
  clickText('Выйти', lastSheet());
  await flush();
  assert.match(screenText(), /Вход/);
  fields = inputs(document.getElementById('app'));
  fill(fields[0], 'serik');
  fill(fields[1], 'teacher12');
  clickText('Войти');
  assert.match(screenText(), /Задания/);

  // --- Задание --------------------------------------------------------------
  clickText('Новое задание');
  const form = document.getElementById('app');
  const formInputs = inputs(form);
  fill(formInputs[0], 'Рельеф Казахстана');
  // Всё задание — в пояснении для ученика, объекты больше не выбираются.
  fill(form.querySelector('textarea'), 'Отметьте горы и столицу своими знаками');
  clickText('Создать задание', form);

  const shareSheet = lastSheet();
  const exportedText = shareSheet.querySelector('textarea').value;
  const assignmentCode = exportedText.match(CODE)?.[0];
  assert.ok(assignmentCode, `код задания не найден в «${exportedText.slice(0, 40)}»`);
  clickText('Готово', shareSheet);
  assert.match(screenText(), /Рельеф Казахстана/);

  // --- Устройство №2: ученик -----------------------------------------------
  const studentStorage = new MemoryStorage();
  const studentApp = await newApp(studentStorage);
  clickText('Я ученик');
  fields = inputs(document.getElementById('app'));
  fill(fields[0], 'Дана Кенжебай');
  fill(fields[1], '7А');
  fill(fields[2], 'dana1234');
  clickText('Начать заниматься');
  assert.match(screenText(), /Дана Кенжебай/);

  clickText('Ввести код от учителя');
  fill(lastSheet().querySelector('textarea'), assignmentCode);
  clickText('Добавить', lastSheet());
  assert.match(screenText(), /Рельеф Казахстана/);
  assert.equal(document.querySelector('canvas') !== null, true, 'открылся редактор карты');

  // Точки: касание ставит знак, подпись вводится тут же в панели метки.
  const canvas = document.querySelector('canvas');
  const rect = studentApp.mapView.rect();
  const tap = (fx, fy) => tapCanvas(canvas, rect.x + rect.width * fx, rect.y + rect.height * fy);
  const labelInput = () => document.querySelector('.editor__selection input');
  tap(0.7, 0.3);
  fill(labelInput(), 'Алтай');
  tap(0.5, 0.45);
  fill(labelInput(), 'Астана');

  // Линия: касания задают вершины, «Готово» завершает ломаную.
  clickText('Линии');
  clickText('Река');
  tap(0.2, 0.3);
  tap(0.35, 0.42);
  tap(0.45, 0.5);
  clickText('Готово (3)');
  fill(labelInput(), 'Ертис');
  clickText('Готово');

  // Область: три вершины и замыкание контура.
  clickText('Области');
  clickText('Озеро');
  tap(0.55, 0.6);
  tap(0.7, 0.62);
  tap(0.63, 0.74);
  clickText('Готово (3)');
  fill(labelInput(), 'Балхаш');
  clickText('Готово');
  assert.match(text(document.querySelector('.editor__legend')), /Балхаш/);

  // Свой знак: ученик придумывает обозначение и оно попадает в легенду.
  clickText('Точки');
  clickText('＋ Свой знак');
  const signFields = inputs(lastSheet());
  fill(signFields[0], 'Рудный район');
  fill(signFields[1], 'Р');
  clickText('Добавить знак', lastSheet());
  tap(0.3, 0.35);
  fill(labelInput(), 'Конырат');
  assert.match(text(document.querySelector('.editor__legend')), /Рудный район/);

  clickText('Сдать');
  assert.match(sheetText(), /Работа сдана/);
  clickText('Готово', lastSheet());
  assert.match(screenText(), /Сдано/);

  const assignmentId = studentApp.kontur.state.assignments[0].id;
  const workCode = studentApp.kontur.call('submission_export', { assignmentId }).code;
  assert.match(workCode, WORK);

  // --- Учитель проверяет работу --------------------------------------------
  teacherApp.go({ name: 'teacher', tab: 'reviews' });
  clickText('Вставить код работы', document.getElementById('app'));
  fill(lastSheet().querySelector('textarea'), workCode);
  clickText('Добавить работу', lastSheet());
  assert.match(screenText(), /Дана Кенжебай/);
  assert.match(screenText(), /Оценка/);

  clickText('9', document.getElementById('app'));
  clickText('Поставить оценку', document.getElementById('app'));
  assert.match(screenText(), /9\/10/);

  // --- Оценки возвращаются ученику -----------------------------------------
  const teacherAssignmentId = teacherApp.kontur.state.assignments.find((item) => item.topic === 'Рельеф Казахстана').id;
  const gradesCode = teacherApp.kontur.call('grades_export', { assignmentId: teacherAssignmentId }).code;

  studentApp.go({ name: 'student' });
  clickText('Ввести код от учителя');
  fill(lastSheet().querySelector('textarea'), gradesCode);
  clickText('Добавить', lastSheet());
  assert.match(toastText(), /Оценка 9\/10/);
  assert.match(screenText(), /9\/10/);

  // После перезапуска работа открывается вместе с легендой ученика,
  // а свой знак остался в палитре.
  await newApp(studentStorage);
  const card = [...document.querySelectorAll('.card')].find((node) => text(node).includes('Рельеф Казахстана'));
  assert.ok(card, 'после перезапуска задание на месте');
  click(card);
  assert.match(screenText(), /Легенда ученика/);
  assert.match(screenText(), /Рудный район/);
  assert.match(screenText(), /Конырат/);
  const savedSigns = JSON.parse(window.localStorage.getItem('kontur.customSigns.v2'));
  assert.ok(savedSigns.some((item) => item.title === 'Рудный район'), 'свой знак запомнился');
});

test('данные сохраняются между запусками приложения', async () => {
  await setupDom();
  const storage = new MemoryStorage();
  const app = await newApp(storage);
  if (!app.kontur.hasUsers()) {
    clickText('Я учитель');
    const fields = inputs(document.getElementById('app'));
    fill(fields[0], 'Школа №1');
    fill(fields[1], 'Админ');
    fill(fields[2], 'admin');
    fill(fields[3], 'admin1234');
    clickText('Создать школу');
  }

  const restarted = await newApp(storage);
  assert.equal(restarted.kontur.role, 'admin');
  assert.match(screenText(), /Админ/);
  assert.ok(storage.getItem('kontur.state.v1'), 'состояние лежит на телефоне');
});

test('ученик без задания видит подсказку, а не пустой экран', async () => {
  await setupDom();
  const app = await newApp(new MemoryStorage());
  clickText('Я ученик');
  const fields = inputs(document.getElementById('app'));
  fill(fields[0], 'Аслан Нурланов');
  fill(fields[1], '8Б');
  fill(fields[2], 'aslan12');
  clickText('Начать заниматься');
  assert.match(screenText(), /Заданий пока нет/);
  assert.equal(app.kontur.role, 'student');
});
