import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCore } from './harness.js';

const now = '2026-02-01T09:00:00.000Z';

async function freshCore() {
  const core = await loadCore();
  return {
    core,
    call: (request) => core.call({ now, ...request }),
  };
}

test('ядро отдаёт карты, каталоги и состояние', async () => {
  const { core } = await freshCore();
  const boot = core.call({ cmd: 'boot', state: null, sessionUserId: null });
  assert.equal(boot.ok, true);
  assert.ok(boot.maps.kz.rings[0].length > 100, 'контур Казахстана');
  assert.ok(boot.maps.world.rings.length >= 6, 'контуры мира');
  assert.ok(boot.maps.kz.aspect > 1, 'пропорции карты');
  assert.ok(boot.catalogs.kz.length >= 4, 'каталог по группам');
  assert.equal(boot.initialized, false);
});

test('первый запуск настраивает школу и не пускает без пароля', async () => {
  const { call } = await freshCore();
  const setup = call({
    cmd: 'setup_admin',
    school: 'СШ №12',
    name: 'Айгуль',
    login: 'admin',
    password: 'admin1234',
  });
  assert.equal(setup.ok, true);
  assert.equal(setup.initialized, true);
  assert.equal(setup.session.role, 'admin');

  const repeated = call({ cmd: 'setup_admin', school: 'Другая', name: 'Кто-то', login: 'x1', password: '1234' });
  assert.equal(repeated.ok, false);
  assert.equal(repeated.error, 'ALREADY_INITIALIZED');

  const wrong = call({ cmd: 'logout' });
  assert.equal(wrong.ok, true);
  const denied = call({ cmd: 'login', login: 'admin', password: 'nope' });
  assert.equal(denied.error, 'INVALID_CREDENTIALS');

  const good = call({ cmd: 'login', login: 'ADMIN', password: 'admin1234' });
  assert.equal(good.session.role, 'admin');
});

test('состояние переживает перезапуск, пароль не утекает', async () => {
  const { core, call } = await freshCore();
  const setup = call({ cmd: 'setup_admin', school: 'СШ №12', name: 'Айгуль', login: 'admin', password: 'admin1234' });
  const saved = JSON.parse(JSON.stringify(setup.state));
  assert.ok(!JSON.stringify(saved.users[0]).includes('admin1234'));

  const rebooted = core.call({ cmd: 'boot', state: saved, sessionUserId: saved.users[0].id });
  assert.equal(rebooted.session.role, 'admin');
  assert.equal(rebooted.school, 'СШ №12');
});

test('ученик сам заводит аккаунт и получает логин', async () => {
  const { call } = await freshCore();
  const joined = call({ cmd: 'student_join', name: 'Аслан Нурланов', password: 'aslan12', className: '8Б' });
  assert.equal(joined.ok, true);
  assert.equal(joined.data.login, 'aslan.nurlanov');
  assert.equal(joined.session.role, 'student');
  const overview = call({ cmd: 'student_overview' });
  assert.equal(overview.ok, true);
  assert.equal(overview.data.class.name, '8Б');
});

test('задание проходит валидацию', async () => {
  const { call } = await freshCore();
  call({ cmd: 'setup_admin', school: 'Школа', name: 'Админ', login: 'admin', password: 'admin1234' });
  const teacher = call({ cmd: 'admin_add_teacher', name: 'Серик', login: 'serik', password: 'teacher12' });
  const klass = call({ cmd: 'admin_add_class', name: '7А', grade: 7, teacherId: teacher.data.userId });
  call({ cmd: 'login', login: 'serik', password: 'teacher12' });

  const base = {
    cmd: 'assignment_create',
    topic: 'Рельеф',
    map: 'kz',
    classIds: [klass.data.classId],
    instruction: 'Подпишите горы и крупные реки',
    dueAt: '2026-02-08T00:00:00.000Z',
    publishAt: '2026-02-01T00:00:00.000Z',
  };
  assert.equal(call({ ...base, topic: 'Р' }).error, 'VALIDATION');
  assert.equal(call({ ...base, classIds: [] }).error, 'VALIDATION');
  assert.equal(call({ ...base, instruction: 'слово '.repeat(80) }).error, 'VALIDATION');
  assert.equal(call({ ...base, dueAt: '2026-01-01T00:00:00.000Z' }).error, 'VALIDATION');
  const created = call(base);
  assert.equal(created.ok, true);
});

test('оценка ограничена 10 баллами', async () => {
  const { call } = await freshCore();
  call({ cmd: 'setup_admin', school: 'Школа', name: 'Админ', login: 'admin', password: 'admin1234' });
  const teacher = call({ cmd: 'admin_add_teacher', name: 'Серик', login: 'serik', password: 'teacher12' });
  const klass = call({ cmd: 'admin_add_class', name: '7А', grade: 7, teacherId: teacher.data.userId });
  call({ cmd: 'login', login: 'serik', password: 'teacher12' });
  const assignment = call({
    cmd: 'assignment_create',
    topic: 'Рельеф Казахстана',
    map: 'kz',
    classIds: [klass.data.classId],
  });
  const code = call({ cmd: 'assignment_export', assignmentId: assignment.data.assignmentId }).data.code;

  call({ cmd: 'logout' });
  call({ cmd: 'student_join', name: 'Дана', password: 'dana1234', className: '7А' });
  const imported = call({ cmd: 'assignment_import', code });
  const marks = [
    { id: 'm1', kind: 'point', symbol: 'peak', points: [[0.5, 0.5]], label: 'Алтай' },
    { id: 'm2', kind: 'line', symbol: 'river', points: [[0.1, 0.1], [0.2, 0.2]], label: 'Ертис' },
  ];
  call({ cmd: 'draft_save', assignmentId: imported.data.assignmentId, marks });
  assert.equal(call({ cmd: 'submission_submit', assignmentId: imported.data.assignmentId }).ok, true);
  const work = call({ cmd: 'submission_export', assignmentId: imported.data.assignmentId }).data.code;

  call({ cmd: 'logout' });
  call({ cmd: 'login', login: 'serik', password: 'teacher12' });
  const received = call({ cmd: 'submission_import', code: work });
  assert.equal(received.ok, true);
  assert.equal(call({ cmd: 'submission_grade', submissionId: received.data.submissionId, grade: 11 }).error, 'VALIDATION');
  assert.equal(call({ cmd: 'submission_grade', submissionId: received.data.submissionId, grade: 0 }).error, 'VALIDATION');
  assert.equal(call({ cmd: 'submission_grade', submissionId: received.data.submissionId, grade: 10 }).ok, true);
});
