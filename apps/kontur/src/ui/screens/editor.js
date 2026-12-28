/** Рабочее место ученика: чистая контурная карта, инструменты и легенда. */

import { h } from '../dom.js';
import { copyText, field, openSheet, showTextSheet } from '../components.js';
import { MapView, TOOLS } from '../mapview.js';

const COLORS = ['#1f5f4b', '#b3261e', '#1d4ed8', '#8a5a00', '#6b21a8', '#0e7490', '#374151', '#be185d'];
const SHAPES = [
  { id: 'dot', label: 'Круг' },
  { id: 'triangle', label: 'Треугольник' },
  { id: 'square', label: 'Квадрат' },
  { id: 'star', label: 'Звезда' },
  { id: 'line', label: 'Линия' },
];

export function editorScreen(app, assignmentId) {
  const detail = app.kontur.call('assignment_detail', { assignmentId });
  const assignment = detail.assignment;
  const existing = detail.mySubmission;
  const readOnly = Boolean(existing?.submittedAt);

  let marks = existing?.marks ? structuredClone(existing.marks) : [];
  let legend = existing?.legend ? structuredClone(existing.legend) : [];
  let activeLegendId = legend[0]?.id || null;
  let tool = 'point';
  let saveTimer = 0;
  let dirty = false;

  const root = h('div.editor');
  const canvas = h('canvas.editor__canvas');
  const stage = h('div.editor__stage', {}, canvas);
  const legendStrip = h('div.editor__legend');
  const toolsRail = h('div.editor__tools');
  const status = h('span', { text: readOnly ? 'Сдано' : 'Черновик' });
  const submitBtn = h('button.btn.btn--small', { type: 'button' }, readOnly ? 'Файл' : 'Сдать');

  const mapView = new MapView(canvas, {
    map: app.kontur.maps[assignment.map],
    marks,
    legend,
    activeLegendId,
    editable: !readOnly,
    onMarksChange: (next) => {
      marks = next;
      scheduleSave();
    },
    onNeedLabel: readOnly ? null : (target, done) => askLabel(app, target, done),
  });
  app.mapView = mapView;

  function scheduleSave() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 700);
  }

  function save() {
    if (readOnly || !dirty) return;
    try {
      app.kontur.call('draft_save', { assignmentId, legend, marks });
      dirty = false;
      status.textContent = 'Сохранено';
    } catch (error) {
      status.textContent = 'Ошибка сохранения';
      app.toast(error.message, { error: true });
    }
  }

  function renderTools() {
    toolsRail.replaceChildren(
      ...TOOLS.map((item) =>
        h(
          `button.icon-btn${tool === item.id ? '.icon-btn--active' : ''}`,
          {
            type: 'button',
            title: item.label,
            'aria-label': item.label,
            onclick: () => {
              tool = item.id;
              mapView.setTool(tool);
              renderTools();
            },
          },
          item.icon,
        ),
      ),
    );
  }

  function renderLegend() {
    const chips = legend.map((item) =>
      h(
        `button.legend-chip${activeLegendId === item.id ? '.legend-chip--active' : ''}`,
        {
          type: 'button',
          onclick: () => {
            activeLegendId = item.id;
            mapView.setActiveLegend(activeLegendId);
            renderLegend();
          },
        },
        h(`span.legend-swatch.legend-swatch--${item.shape === 'triangle' ? 'triangle' : item.shape === 'square' ? 'square' : item.shape === 'line' ? 'line' : 'dot'}`, {
          style: { background: item.color },
        }),
        item.name,
      ),
    );
    if (!readOnly) {
      chips.push(
        h('button.legend-chip', {
          type: 'button',
          onclick: () => openLegendEditor(app, { legend, onChange: (next) => {
            legend = next;
            if (!legend.some((item) => item.id === activeLegendId)) activeLegendId = legend[0]?.id || null;
            mapView.setLegend(legend);
            mapView.setActiveLegend(activeLegendId);
            renderLegend();
            scheduleSave();
          } }),
        }, '＋ Обозначение'),
      );
    }
    legendStrip.replaceChildren(...(chips.length ? chips : [h('span.small.muted', { text: 'Легенда пуста — добавьте обозначение' })]));
  }

  function close() {
    clearTimeout(saveTimer);
    save();
    app.go({ name: 'student' });
  }

  async function submit() {
    clearTimeout(saveTimer);
    try {
      app.kontur.call('submission_submit', { assignmentId, legend, marks });
      dirty = false;
      const exported = app.kontur.call('submission_export', { assignmentId });
      showSubmitSheet(app, exported, () => app.go({ name: 'student' }));
    } catch (error) {
      app.toast(error.message, { error: true });
    }
  }

  submitBtn.addEventListener('click', async () => {
    if (readOnly) {
      try {
        const exported = app.kontur.call('submission_export', { assignmentId });
        showTextSheet(app, { title: 'Файл работы', hint: 'Отправьте его учителю.', text: exported.code, fileName: exported.fileName });
      } catch (error) {
        app.toast(error.message, { error: true });
      }
      return;
    }
    if (!marks.length) {
      app.toast('Сначала отметьте объекты на карте', { error: true });
      return;
    }
    submit();
  });

  const objectsButtom = h('button.icon-btn', {
    type: 'button',
    'aria-label': 'Что отметить',
    onclick: () => openObjectsSheet(app, detail.objects),
  }, '≡');

  root.append(
    h('div.editor__top', {},
      h('button.icon-btn', { type: 'button', 'aria-label': 'Закрыть', onclick: close }, '‹'),
      h('div.editor__title', {},
        h('strong', { text: assignment.topic }),
        status,
      ),
      assignment.objectKeys.length ? objectsButtom : null,
      submitBtn,
    ),
    stage,
    h('div.editor__zoom', {},
      h('button.icon-btn', { type: 'button', 'aria-label': 'Приблизить', onclick: () => mapView.zoomBy(1.3) }, '＋'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Отдалить', onclick: () => mapView.zoomBy(1 / 1.3) }, '−'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Вся карта', onclick: () => mapView.fit() }, '⤢'),
    ),
    legendStrip,
  );
  if (!readOnly) stage.append(toolsRail);

  renderTools();
  renderLegend();
  requestAnimationFrame(() => {
    mapView.resize();
    mapView.draw();
  });

  return root;
}

function askLabel(app, target, done) {
  const input = field({ label: 'Подпись', placeholder: 'Например: Алтай', maxlength: 60 });
  const sheet = openSheet(app, {
    title: target.tool === 'text' ? 'Подпись на карте' : 'Название объекта',
    body: h('div.stack', {}, input, h('p.small.muted', { text: 'Можно оставить пустым — тогда останется только значок.' })),
    actions: [
      h('div.row', {},
        h('button.btn.btn--ghost', { type: 'button', onclick: () => sheet.close() }, 'Отмена'),
        h('div.spacer'),
        h('button.btn', { type: 'button', onclick: () => { const value = input.input.value; sheet.close(); done(value); } }, 'Поставить'),
      ),
    ],
    onClose: () => {},
  });
  setTimeout(() => input.input.focus(), 60);
}

function openObjectsSheet(app, objects) {
  openSheet(app, {
    title: 'Что отметить',
    body: objects.length
      ? h('ul.list', {}, ...objects.map((item) =>
          h('li.list__item', {},
            h('div', {},
              h('div', { text: item.title }),
              h('div.small.muted', { text: kindTitle(item.kind) }),
            ),
          ),
        ))
      : h('p.card__text', { text: 'Учитель не ограничил список — отмечайте то, что требует тема.' }),
    actions: [],
  });
}

function kindTitle(kind) {
  return {
    city: 'город',
    river: 'река',
    lake: 'озеро или море',
    relief: 'рельеф',
    ocean: 'океан',
    continent: 'материк',
    desert: 'пустыня',
    country: 'страна',
  }[kind] || '';
}

function openLegendEditor(app, { legend, onChange }) {
  let items = legend.map((item) => ({ ...item }));
  const list = h('div.stack');
  const nameInput = field({ label: 'Название', placeholder: 'Горы, реки, города…', maxlength: 30 });
  let color = COLORS[items.length % COLORS.length];
  let shape = 'dot';

  const swatches = h('div.swatches');
  const shapesRow = h('div.chips');

  function renderSwatches() {
    swatches.replaceChildren(
      ...COLORS.map((value) =>
        h('button.swatch', {
          type: 'button',
          'aria-label': value,
          style: { background: value, borderColor: value === color ? 'var(--ink)' : 'transparent' },
          onclick: () => {
            color = value;
            renderSwatches();
          },
        }),
      ),
    );
  }

  function renderShapes() {
    shapesRow.replaceChildren(
      ...SHAPES.map((item) =>
        h(
          `button.chip${shape === item.id ? '.chip--active' : ''}`,
          { type: 'button', onclick: () => { shape = item.id; renderShapes(); } },
          item.label,
        ),
      ),
    );
  }

  function renderList() {
    list.replaceChildren(
      ...items.map((item) =>
        h('li.list__item', {},
          h('span.legend-swatch', { style: { background: item.color, borderRadius: item.shape === 'square' ? '3px' : '50%' } }),
          h('div', { text: item.name }),
          h('div.spacer'),
          h('button.btn.btn--quiet.btn--small', {
            type: 'button',
            onclick: () => {
              items = items.filter((entry) => entry.id !== item.id);
              renderList();
              apply();
            },
          }, '✕'),
        ),
      ),
    );
    if (!items.length) list.append(h('p.small.muted', { text: 'Пока нет обозначений.' }));
  }

  function apply() {
    onChange(items);
    renderList();
  }

  renderSwatches();
  renderShapes();
  renderList();

  const sheet = openSheet(app, {
    title: 'Легенда карты',
    body: h('div.stack', {},
      h('p.small.muted', { text: 'Обозначения — ваши. Выберите цвет и форму, дайте название и отмечайте объекты этим значком.' }),
      list,
      h('div.divider'),
      nameInput,
      swatches,
      shapesRow,
      h('button.btn.btn--ghost.btn--block', {
        type: 'button',
        onclick: () => {
          const name = nameInput.input.value.trim();
          if (!name) {
            app.toast('Введите название', { error: true });
            return;
          }
          items = [
            ...items,
            { id: `l${Date.now().toString(36)}`, name, color, shape },
          ];
          nameInput.input.value = '';
          apply();
        },
      }, 'Добавить обозначение'),
    ),
    actions: [h('button.btn.btn--block', { type: 'button', onclick: () => sheet.close() }, 'Готово')],
  });
}

function showSubmitSheet(app, exported, onDone) {
  const sheet = openSheet(app, {
    title: 'Работа сдана',
    body: h('div.stack', {},
      h('p.card__text', { text: 'Теперь отправьте файл учителю: кнопкой «Отправить» или скопируйте код и пришлите в мессенджере.' }),
      h('button.btn.btn--block', {
        type: 'button',
        onclick: async () => {
          const result = await shareWork(exported);
          app.toast(result === 'copied' ? 'Код скопирован' : 'Готово');
        },
      }, 'Отправить учителю'),
      h('button.btn.btn--ghost.btn--block', {
        type: 'button',
        onclick: async () => {
          await copyText(exported.code);
          app.toast('Код скопирован');
        },
      }, 'Скопировать код'),
      h('details', {},
        h('summary.small.muted', { text: 'Показать код' }),
        h('p.mono', { text: exported.code }),
      ),
    ),
    actions: [h('button.btn.btn--block', { type: 'button', onclick: () => { sheet.close(); onDone?.(); } }, 'Готово')],
  });
}

async function shareWork(exported) {
  const bridge = window.KonturBridge;
  if (bridge?.shareFile) {
    bridge.shareFile(exported.fileName, exported.code);
    return 'shared';
  }
  if (navigator.share) {
    try {
      await navigator.share({ title: exported.fileName, text: exported.code });
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }
  await copyText(exported.code);
  return 'copied';
}
