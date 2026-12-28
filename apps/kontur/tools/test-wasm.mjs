#!/usr/bin/env node
/**
 * Проверка настоящего WebAssembly-ядра: тот же двоичный файл, что попадёт в APK.
 * Запускается после сборки: node tools/test-wasm.mjs
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createCore } from '../src/core.js';

const wasmPath = resolve(new URL('../web/vendor/kontur_core.wasm', import.meta.url).pathname);
const bytes = await readFile(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const core = createCore(instance.exports);

const now = '2026-02-01T09:00:00.000Z';
const call = (request) => core.call({ now, ...request });

let checks = 0;
function check(condition, message) {
  assert.ok(condition, message);
  checks += 1;
}

const boot = core.call({ cmd: 'boot', state: null, sessionUserId: null });
check(boot.ok === true, 'ядро запускается');
check(boot.maps.kz.rings[0].length > 100, 'контур Казахстана на месте');
check(boot.maps.world.rings.length > 5, 'контуры мира на месте');
check(boot.catalogs.kz.length >= 4, 'каталог объектов сгруппирован');

const setup = call({
  cmd: 'setup_admin',
  school: 'СШ №12, Актобе',
  name: 'Айгуль Сериковна',
  login: 'admin',
  password: 'admin1234',
});
check(setup.ok === true, 'администратор создан');
check(setup.state.school === 'СШ №12, Актобе', 'школа сохранена');
check(!JSON.stringify(setup.data).includes('admin1234'), 'пароль не возвращается в интерфейс');

const teacher = call({ cmd: 'admin_add_teacher', name: 'Серик', login: 'serik', password: 'teacher12' });
check(teacher.ok === true, 'учитель добавлен');

const klass = call({ cmd: 'admin_add_class', name: '7А', grade: 7, teacherId: teacher.data.userId });
check(klass.ok === true, 'класс добавлен');

const student = call({
  cmd: 'admin_add_student',
  name: 'Дана Кенжебай',
  login: 'dana',
  password: 'dana1234',
  classId: klass.data.classId,
});
check(student.ok === true, 'ученик добавлен');

call({ cmd: 'login', login: 'serik', password: 'teacher12' });
const assignment = call({
  cmd: 'assignment_create',
  topic: 'Рельеф Казахстана',
  map: 'kz',
  classIds: [klass.data.classId],
  objects: ['altai', 'astana'],
  instruction: 'Отметьте горы и столицу',
  publishAt: '2026-02-01T00:00:00.000Z',
  dueAt: '2026-02-08T00:00:00.000Z',
});
check(assignment.ok === true, 'задание создано');
const exported = call({ cmd: 'assignment_export', assignmentId: assignment.data.assignmentId });
check(exported.data.code.startsWith('KNTA1.'), 'код задания в нужном формате');

const overview = call({ cmd: 'teacher_overview' });
check(overview.ok === true, 'кабинет учителя отвечает');
check(overview.data.assignments.length === 1, 'задание видно учителю');

// Проверка сохранения состояния: ядро отдаёт состояние после изменений, его можно загрузить снова.
const saved = assignment.state;
check(Boolean(saved), 'ядро вернуло состояние для сохранения');
const rebooted = core.call({ cmd: 'boot', state: saved, sessionUserId: null });
check(rebooted.state.users.length === 3, 'состояние восстанавливается после запуска');

const size = bytes.byteLength;
console.log(`Ядро WebAssembly: ${(size / 1024).toFixed(1)} КБ, проверок пройдено: ${checks}`);
