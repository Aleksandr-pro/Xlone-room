import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryStorage, fill, newApp, setupDom, tapCanvas, text } from './harness.js';

/** Готовит устройство ученика с импортированным заданием и открытым редактором. */
async function openEditorMap() {
  await setupDom();

  const teacher = await newApp(new MemoryStorage());
  const core = teacher.kontur;
  core.call('setup_admin', { school: 'Школа', name: 'Админ', login: 'admin', password: 'admin1234' });
  const person = core.call('admin_add_teacher', { name: 'Серик', login: 'serik', password: 'teacher12' });
  const klass = core.call('admin_add_class', { name: '7А', grade: 7, teacherId: person.userId });
  core.call('logout');
  core.call('login', { login: 'serik', password: 'teacher12' });
  const assignment = core.call('assignment_create', {
    topic: 'Реки и озёра',
    map: 'kz',
    classIds: [klass.classId],
    instruction: 'Покажите реки линиями, озёра — областями.',
  });
  const code = core.call('assignment_export', { assignmentId: assignment.assignmentId }).code;

  const student = await newApp(new MemoryStorage());
  const studentCore = student.kontur;
  studentCore.call('student_join', { name: 'Дана Кенжебай', password: 'dana1234', className: '7А' });
  const imported = studentCore.call('assignment_import', { code });
  student.go({ name: 'editor', id: imported.assignmentId });

  const canvas = document.querySelector('canvas');
  assert.ok(canvas, 'редактор открылся');
  const rect = student.mapView.rect();
  const tap = (fx, fy) => tapCanvas(canvas, rect.x + rect.width * fx, rect.y + rect.height * fy);
  const drag = (points) => {
    const [first, ...rest] = points;
    dispatchPointer(canvas, 'pointerdown', first[0], first[1]);
    for (const point of rest) dispatchPointer(canvas, 'pointermove', point[0], point[1]);
    const end = rest.length ? rest[rest.length - 1] : first;
    dispatchPointer(canvas, 'pointerup', end[0], end[1]);
  };
  const at = (fx, fy) => [rect.x + rect.width * fx, rect.y + rect.height * fy];
  const labelInput = () => document.querySelector('.editor__selection input');
  const clickLabel = (label) =>
    [...document.querySelectorAll('button')]
      .filter((node) => node.textContent.trim() === label)
      .at(0)
      ?.click();

  return { student, taps: { tap, drag, at, labelInput, clickLabel, canvas, rect } };
}

function dispatchPointer(canvas, type, x, y) {
  const PointerEventCtor = window.PointerEvent || window.MouseEvent;
  const event = new PointerEventCtor(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  canvas.dispatchEvent(event);
}

test('прямая линия: два касания и «Готово»', async () => {
  const { student, taps } = await openEditorMap();
  taps.clickLabel('Линии');
  taps.clickLabel('Река');
  taps.tap(0.3, 0.35);
  taps.tap(0.4, 0.5);
  taps.clickLabel('Готово (2)');
  const mark = student.mapView.marks.at(-1);
  assert.equal(mark.kind, 'line');
  assert.equal(mark.points.length, 2);
  assert.equal(mark.label, '');
});

test('линия от руки: протяжка сразу создаёт линию', async () => {
  const { student, taps } = await openEditorMap();
  taps.clickLabel('Линии');
  taps.clickLabel('Река');
  taps.drag([
    taps.at(0.2, 0.3),
    taps.at(0.25, 0.36),
    taps.at(0.3, 0.4),
    taps.at(0.35, 0.46),
    taps.at(0.42, 0.5),
  ]);
  const mark = student.mapView.marks.at(-1);
  assert.equal(mark.kind, 'line');
  assert.ok(mark.points.length >= 3, `точек в линии: ${mark.points.length}`);
  assert.equal(student.mapView.getDraft(), null, 'черновик закрылся сам');
});

test('область: три касания, замыкание и подпись', async () => {
  const { student, taps } = await openEditorMap();
  taps.clickLabel('Области');
  taps.clickLabel('Озеро');
  taps.tap(0.6, 0.6);
  taps.tap(0.75, 0.62);
  taps.tap(0.68, 0.78);
  taps.tap(0.68, 0.78);
  assert.ok(student.mapView.getDraft(), 'черновик открыт');
  // Точка назад убирает последнюю вершину.
  student.mapView.undoDraftPoint();
  assert.equal(student.mapView.getDraft().points.length, 2);

  taps.tap(0.62, 0.6);
  const mark = student.mapView.finishDraft();
  assert.equal(mark?.kind, 'area');
  assert.equal(mark.points.length, 3);
  assert.equal(mark.shape, 'area');
  assert.equal(student.mapView.getDraft(), null);
});

test('касание метки открывает правку подписи и цвета', async () => {
  const { student, taps } = await openEditorMap();
  taps.tap(0.7, 0.3);
  fill(taps.labelInput(), 'Алтай');
  const mark = student.mapView.marks.at(-1);
  assert.equal(mark.label, 'Алтай');

  // Возвращаемся к палитре и снова касаемся самой метки.
  document.querySelector('.editor__selection .btn').click();
  taps.tap(0.7, 0.3);
  const input = taps.labelInput();
  assert.equal(input.value, 'Алтай', 'панель показывает подпись выбранной метки');
  fill(input, 'Алтайские горы');
  assert.equal(student.mapView.marks.at(-1).label, 'Алтайские горы');
});

test('ластик удаляет метку, а «Отменить» убирает последнюю', async () => {
  const { student, taps } = await openEditorMap();
  taps.tap(0.25, 0.25);
  taps.tap(0.75, 0.75);
  assert.equal(student.mapView.marks.length, 2);

  document.querySelector('[aria-label="Стереть метку"]').click();
  taps.tap(0.25, 0.25);
  assert.equal(student.mapView.marks.length, 1, 'ластик удалил метку');

  document.querySelector('[aria-label="Отменить действие"]').click();
  assert.equal(student.mapView.marks.length, 2, 'отмена вернула стёртую метку');
  document.querySelector('[aria-label="Повторить действие"]').click();
  assert.equal(student.mapView.marks.length, 1, 'повтор снова убрал метку');
});

test('свой знак-линия с пунктиром сохраняется в палитре', async () => {
  const { student, taps } = await openEditorMap();
  taps.clickLabel('Линии');
  taps.clickLabel('＋ Свой знак');
  const sheet = document.querySelector('.sheet');
  const fields = [...sheet.querySelectorAll('input')];
  fields[0].value = 'Изотерма';
  fields[0].dispatchEvent(new window.Event('input', { bubbles: true }));
  [...sheet.querySelectorAll('.chip')].find((node) => node.textContent === 'Точками').click();
  [...sheet.querySelectorAll('button')].find((node) => node.textContent === 'Добавить знак').click();

  taps.tap(0.3, 0.3);
  taps.tap(0.6, 0.4);
  taps.clickLabel('Готово (2)');
  const mark = student.mapView.marks.at(-1);
  assert.equal(mark.kind, 'line');
  assert.equal(mark.dash, 'dotted');
  assert.equal(mark.title, 'Изотерма');
  assert.match(text(document.querySelector('.editor__legend')), /Изотерма/);
});

test('точку можно перетащить, а карту — подвинуть протяжкой', async () => {
  const { student, taps } = await openEditorMap();
  taps.tap(0.5, 0.5);
  const mark = student.mapView.marks.at(-1);
  const before = [...mark.points[0]];

  taps.drag([taps.at(0.5, 0.5), taps.at(0.6, 0.6), taps.at(0.7, 0.7)]);
  const moved = student.mapView.marks.at(-1);
  assert.equal(student.mapView.marks.length, 1, 'перетаскивание не создаёт новую метку');
  assert.notDeepEqual(moved.points[0], before);
  assert.ok(moved.points[0][0] > 0.6 && moved.points[0][1] > 0.6);

  // Протяжка по пустому месту двигает карту, а не ставит знак.
  const panBefore = { ...student.mapView.pan };
  taps.drag([taps.at(0.1, 0.1), taps.at(0.2, 0.2), taps.at(0.3, 0.3)]);
  assert.equal(student.mapView.marks.length, 1);
  assert.notDeepEqual(student.mapView.pan, panBefore);
});

test('строка легенды выделяет метку для правки', async () => {
  const { student, taps } = await openEditorMap();
  taps.tap(0.4, 0.4);
  fill(taps.labelInput(), 'Конырат');
  taps.clickLabel('Готово');

  const row = document.querySelector('.editor__legend .legend-row');
  assert.ok(row, 'в легенде появилась строка');
  row.click();
  const input = taps.labelInput();
  assert.equal(input.value, 'Конырат');
  assert.equal(student.mapView.selectedId, student.mapView.marks[0].id);
});

test('история: отмена возвращает удалённую линию, повтор убирает её снова', async () => {
  const { student, taps } = await openEditorMap();
  taps.clickLabel('Линии');
  taps.clickLabel('Река');
  taps.tap(0.2, 0.3);
  taps.tap(0.5, 0.6);
  taps.clickLabel('Готово (2)');
  assert.equal(student.mapView.marks.length, 1);
  assert.equal(student.mapView.canUndo(), true);
  assert.equal(student.mapView.canRedo(), false);

  document.querySelector('[aria-label="Отменить действие"]').click();
  assert.equal(student.mapView.marks.length, 0, 'отмена убрала линию');
  assert.equal(student.mapView.canRedo(), true);

  document.querySelector('[aria-label="Повторить действие"]').click();
  assert.equal(student.mapView.marks.length, 1, 'повтор вернул линию');
  assert.equal(student.mapView.canRedo(), false);
});

test('долгое нажатие на готовой линии открывает её для правки', async () => {
  const { student, taps } = await openEditorMap();
  const { canvas } = taps;
  taps.clickLabel('Линии');
  taps.clickLabel('Река');
  taps.tap(0.2, 0.3);
  taps.tap(0.6, 0.5);
  taps.clickLabel('Готово (2)');
  const line = student.mapView.marks.at(-1);

  // Держим палец на середине линии: черновик отменяется, открывается правка.
  dispatchPointer(canvas, 'pointerdown', ...taps.at(0.4, 0.4));
  await new Promise((resolve) => setTimeout(resolve, 520));
  assert.equal(student.mapView.getDraft(), null, 'черновик отменён');
  assert.equal(student.mapView.selectedId, line.id, 'линия выбрана');
  assert.equal(student.mapView.marks.length, 1, 'лишняя метка не появилась');
  dispatchPointer(canvas, 'pointerup', ...taps.at(0.4, 0.4));
  assert.equal(student.mapView.marks.length, 1);
});
