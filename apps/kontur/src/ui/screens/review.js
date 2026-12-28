/** Просмотр работы: учитель оценивает, ученик смотрит свою оценку. */

import { dateTime, h, initials } from '../dom.js';
import { badge, field, header, openSheet, showTextSheet } from '../components.js';
import { MapView } from '../mapview.js';
import { signBadge } from './editor.js';

export function reviewScreen(app, options = {}) {
  const { id, assignmentId, own } = options;
  const data = own
    ? studentWork(app, assignmentId)
    : app.kontur.call('submission_detail', { submissionId: id });
  if (!data) return h('div', {}, header({ title: 'Работа', onBack: () => app.go({ name: 'student' }) }));

  const { submission, assignment } = data;
  const root = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1' } });
  const canvas = h('canvas.editor__canvas');
  const stage = h('div.editor__stage', { style: { minHeight: '320px', borderRadius: 'var(--radius)', overflow: 'hidden', border: '1px solid var(--line)' } }, canvas);

  const map = app.kontur.maps[submission?.map || assignment?.map || 'kz'];
  const view = new MapView(canvas, {
    map,
    marks: submission?.marks || [],
    editable: false,
  });
  app.mapView = view;

  root.append(
    header({
      title: own ? 'Моя работа' : submission?.studentName || 'Работа',
      subtitle: `${assignment?.topic || ''}`,
      onBack: () => app.go(own ? { name: 'student' } : { name: 'teacher', tab: 'reviews' }),
    }),
    h('main.main', {},
      stage,
      h('div.row', {},
        badge(map?.title === 'Мир' ? 'Мир' : 'Казахстан', 'accent'),
        submission?.grade ? badge(`${submission.grade}/10`, 'done') : badge('Без оценки', 'warn'),
        h('div.spacer'),
        h('span.small.muted', { text: submission?.submittedAt ? `сдано ${dateTime(submission.submittedAt)}` : '' }),
      ),
      legendBlock(submission?.legend || [], submission?.marks || []),
      assignment?.instruction ? h('div.card.stack', {},
        h('h3.card__title', { text: 'Задание' }),
        h('p.card__text', { text: assignment.instruction }),
      ) : null,
      !own ? gradingBlock(app, submission, assignment) : commentBlock(submission),
    ),
  );

  requestAnimationFrame(() => {
    view.resize();
    view.draw();
  });
  return root;
}

function studentWork(app, assignmentId) {
  const detail = app.kontur.call('assignment_detail', { assignmentId });
  const submission = detail.mySubmission;
  if (!submission) return null;
  return { submission, assignment: detail.assignment };
}

function legendBlock(legend, marks) {
  const card = h('div.card.stack', {}, h('h3.card__title', { text: 'Легенда ученика' }));
  if (!legend.length) {
    card.append(h('p.small.muted', { text: 'Ученик не поставил ни одного знака.' }));
    return card;
  }
  card.append(
    h('div.legend-list', {},
      ...legend.map((item) =>
        h('div.legend-row', {},
          signBadge(item),
          h('div.legend-row__text', {},
            h('div.legend-row__title', { text: item.title }),
            h('div.small.muted', {
              text: item.labels?.length ? item.labels.join(', ') : `${item.count || 0} шт.`,
            }),
          ),
        ),
      ),
    ),
    h('p.small.muted', { text: `Всего меток: ${marks.length}` }),
  );
  return card;
}

function commentBlock(submission) {
  if (!submission?.comment) return null;
  return h('div.card.stack', {},
    h('h3.card__title', { text: 'Комментарий учителя' }),
    h('p.card__text', { text: submission.comment }),
  );
}

function gradingBlock(app, submission, assignment) {
  let grade = submission?.grade || 0;
  const grid = h('div.grade-grid');
  const comment = field({
    label: 'Комментарий',
    as: 'textarea',
    value: submission?.comment || '',
    placeholder: 'Что получилось, что поправить',
    maxlength: 300,
  });

  function renderGrid() {
    grid.replaceChildren(
      ...Array.from({ length: 10 }, (_, index) => {
        const value = index + 1;
        return h(
          `button.grade-btn${grade === value ? '.grade-btn--active' : ''}`,
          { type: 'button', onclick: () => { grade = value; renderGrid(); } },
          String(value),
        );
      }),
    );
  }
  renderGrid();

  const save = h('button.btn.btn--block', { type: 'button' }, submission?.grade ? 'Сохранить оценку' : 'Поставить оценку');
  save.addEventListener('click', () => {
    if (!grade) {
      app.toast('Выберите оценку', { error: true });
      return;
    }
    try {
      app.kontur.call('submission_grade', { submissionId: submission.id, grade, comment: comment.input.value });
      app.toast('Оценка сохранена');
      app.go({ name: 'teacher', tab: 'reviews' });
    } catch (error) {
      app.toast(error.message, { error: true });
    }
  });

  const block = h('div.card.stack', {},
    h('div.card__row', {},
      h('h3.card__title', { text: 'Оценка' }),
      h('div.spacer'),
      h('span.small.muted', { text: 'по 10-балльной шкале' }),
    ),
    grid,
    comment,
    save,
  );

  if (submission?.grade) {
    block.append(
      h('button.btn.btn--ghost.btn--small', {
        type: 'button',
        onclick: () => {
          try {
            const exported = app.kontur.call('grades_export', { assignmentId: assignment.id });
            showTextSheet(app, {
              title: 'Оценки для класса',
              hint: 'Отправьте код ученикам — они увидят свои оценки.',
              text: exported.code,
              fileName: 'Оценки.txt',
            });
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Отправить оценки классу'),
    );
  }

  return block;
}

export function openSubmissionActions(app, submission) {
  openSheet(app, {
    title: submission.studentName,
    body: h('p.card__text', { text: `Сдано ${dateTime(submission.submittedAt)}\nОтметок: ${submission.marks.length}` }),
    actions: [
      h('button.btn.btn--block', { type: 'button', onclick: () => app.go({ name: 'review', id: submission.id }) }, 'Открыть работу'),
    ],
  });
}

export { initials };
