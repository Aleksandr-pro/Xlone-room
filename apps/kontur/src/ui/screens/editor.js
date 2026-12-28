/** Рабочее место ученика: чистая карта, знаки, подписи и легенда. */

import { h } from '../dom.js';
import { copyText, field, openSheet, showTextSheet } from '../components.js';
import { MapView } from '../mapview.js';

/**
 * Экран работы над заданием.
 *
 * Ученик выбирает знак (город, руда, линия, своя форма), ставит его на карту и
 * подписывает объект. Легенда складывается из этих меток — заполнять её вручную
 * не нужно.
 */
export function editorScreen(app, assignmentId) {
  const detail = app.kontur.call('assignment_detail', { assignmentId });
  const assignment = detail.assignment;
  const readOnly = Boolean(detail.mySubmission?.submittedAt);

  let marks = detail.mySubmission?.marks ? structuredClone(detail.mySubmission.marks) : [];
  let customSigns = loadCustomSigns();
  let sign = app.kontur.allDesignations.find((item) => item.code === 'city') || null;
  let tool = 'draw';
  let saveTimer = 0;
  let dirty = false;

  const root = h('div.editor');
  const canvas = h('canvas.editor__canvas');
  const stage = h('div.editor__stage', {}, canvas);
  const paletteBar = h('div.editor__palette');
  const colorsBar = h('div.editor__colors');
  const legendList = h('div.editor__legend');
  const hintBar = h('div.editor__hint', {},
    h('span', { text: (assignment.instruction || '').trim() || 'Выполните задание на карте.' }),
  );
  const legendCount = h('span.small.muted');
  const status = h('span', { text: readOnly ? 'Сдано' : 'Черновик' });

  const mapView = new MapView(canvas, {
    map: app.kontur.maps[assignment.map],
    marks,
    sign,
    editable: !readOnly,
    onMarksChange: (next) => {
      marks = next;
      renderLegend();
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
      app.kontur.call('draft_save', { assignmentId, marks });
      dirty = false;
      status.textContent = 'Сохранено';
    } catch (error) {
      status.textContent = 'Ошибка сохранения';
      app.toast(error.message, { error: true });
    }
  }

  function useSign(next) {
    sign = next;
    tool = 'draw';
    mapView.setTool('draw');
    mapView.setSign(sign);
    renderPalette();
    renderColors();
    renderTools();
  }

  function renderTools() {
    const items = [
      { id: 'pan', icon: '✥', label: 'Двигать карту' },
      { id: 'draw', icon: '✎', label: 'Ставить знак' },
      { id: 'erase', icon: '✕', label: 'Убрать метку' },
    ];
    toolsRail.replaceChildren(
      ...items.map((item) =>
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
      h('button.icon-btn', {
        type: 'button',
        title: 'Отменить последнюю метку',
        'aria-label': 'Отменить последнюю метку',
        onclick: () => {
          if (!marks.length) {
            app.toast('Меток пока нет');
            return;
          }
          marks = marks.slice(0, -1);
          mapView.setMarks(marks);
          renderLegend();
          scheduleSave();
        },
      }, '↺'),
    );
  }

  function renderPalette() {
    const popular = app.kontur.allDesignations.filter((item) =>
      ['city', 'village', 'iron', 'coal', 'oil', 'river', 'border', 'peak', 'custom'].includes(item.code),
    );
    const all = [...popular, ...customSigns];
    paletteBar.replaceChildren(
      ...all.map((item) =>
        h(
          `button.palette-chip${sign && sign.code === item.code && sign.title === item.title ? '.palette-chip--active' : ''}`,
          {
            type: 'button',
            title: `${item.title}${item.hint ? ` — ${item.hint}` : ''}`,
            onclick: () => useSign(item),
          },
          signBadge(item),
          h('span.palette-chip__text', { text: item.title }),
        ),
      ),
      h('button.palette-chip.palette-chip--more', {
        type: 'button',
        onclick: () => openSignsSheet(app, { signs: app.kontur.designations, onPick: useSign }),
      }, 'Все знаки'),
    );
  }

  function renderColors() {
    if (!sign) {
      colorsBar.replaceChildren();
      return;
    }
    colorsBar.replaceChildren(
      ...(app.kontur.palette || []).map((color) =>
        h(
          `button.swatch${sign.color === color.hex ? '.swatch--active' : ''}`,
          {
            type: 'button',
            'aria-label': color.title,
            title: color.title,
            style: { background: color.hex },
            onclick: () => {
              sign = { ...sign, color: color.hex };
              mapView.setSign(sign);
              renderPalette();
              renderColors();
            },
          },
        ),
      ),
      h('span.small.muted', { text: `Цвет: ${sign.title}` }),
    );
  }

  function renderLegend() {
    const legend = legendFromMarks(marks);
    hintBar.hidden = marks.length > 0;
    legendCount.textContent = `${marks.length} ${plural(marks.length, 'метка', 'метки', 'меток')}`;
    if (!legend.length) {
      legendList.replaceChildren(h('span.small.muted', { text: 'Легенда соберётся сама, когда появятся знаки.' }));
      return;
    }
    legendList.replaceChildren(
      ...legend.map((item) =>
        h('button.legend-row', { type: 'button', onclick: () => openLegendItem(app, item) },
          signBadge(item),
          h('div.legend-row__text', {},
            h('div.legend-row__title', { text: item.title }),
            h('div.small.muted', { text: item.labels.length ? item.labels.join(', ') : `${item.count} шт.` }),
          ),
        ),
      ),
    );
  }

  function close() {
    clearTimeout(saveTimer);
    save();
    app.go({ name: 'student' });
  }

  async function submit() {
    clearTimeout(saveTimer);
    try {
      app.kontur.call('submission_submit', { assignmentId, marks });
      dirty = false;
      const exported = app.kontur.call('submission_export', { assignmentId });
      showSubmitSheet(app, exported, () => app.go({ name: 'student' }));
    } catch (error) {
      app.toast(error.message, { error: true });
    }
  }

  const submitBtn = h('button.btn.btn--small', { type: 'button' }, readOnly ? 'Файл' : 'Сдать');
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
    await submit();
  });

  const toolsRail = h('div.editor__tools');
  const zoomRail = h('div.editor__zoom', {},
    h('button.icon-btn', { type: 'button', 'aria-label': 'Приблизить', onclick: () => mapView.zoomBy(1.3) }, '＋'),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Отдалить', onclick: () => mapView.zoomBy(1 / 1.3) }, '−'),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Вся карта', onclick: () => mapView.fit() }, '⤢'),
  );

  root.append(
    h('div.editor__top', {},
      h('button.icon-btn', { type: 'button', 'aria-label': 'Закрыть', onclick: close }, '‹'),
      h('div.editor__title', {},
        h('strong', { text: assignment.topic }),
        h('div.row', {}, status, legendCount),
      ),
      submitBtn,
    ),
    stage,
    zoomRail,
    readOnly ? null : toolsRail,
    h('div.editor__dock', {},
      hintBar,
      h('div.editor__dock-head', {},
        h('span.editor__dock-title', { text: 'Знаки' }),
        h('div.spacer'),
        h('button.btn.btn--quiet.btn--small', {
          type: 'button',
          onclick: () => openCustomSheet(app, {
            palette: app.kontur.palette || [],
            shapes: app.kontur.shapes || [],
            onCreate: (created) => {
              customSigns = [...customSigns, created];
              saveCustomSigns(customSigns);
              useSign(created);
            },
          }),
        }, '＋ Свой знак'),
      ),
      paletteBar,
      colorsBar,
      h('div.editor__dock-head', {},
        h('span.editor__dock-title', { text: 'Легенда' }),
      ),
      legendList,
    ),
  );
  if (!readOnly) stage.append(toolsRail);

  renderTools();
  renderPalette();
  renderColors();
  renderLegend();
  requestAnimationFrame(() => {
    mapView.resize();
    mapView.draw();
  });

  return root;
}

const CUSTOM_KEY = 'kontur.customSigns.v1';

/** Свои знаки ученика переживают перезапуск приложения. */
function loadCustomSigns() {
  try {
    const raw = window.localStorage?.getItem(CUSTOM_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.title).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveCustomSigns(signs) {
  try {
    window.localStorage?.setItem(CUSTOM_KEY, JSON.stringify(signs.slice(-20)));
  } catch {
    /* приватный режим — просто не запоминаем */
  }
}

/** Значок обозначения для списков и палитры. */
export function signBadge(sign) {
  const shape = sign.shape || 'circle';
  const color = sign.color || '#1f2933';
  const style = {};
  if (shape === 'dot') {
    style.background = color;
  } else if (shape === 'line') {
    style.borderTopColor = color;
    style.borderTopStyle = sign.dash === 'solid' ? 'solid' : sign.dash === 'dotted' ? 'dotted' : 'dashed';
  } else if (shape === 'ring' || shape === 'up' || shape === 'down') {
    style.borderColor = color;
    style.color = color;
  } else {
    style.background = color;
    style.color = '#fff';
  }
  return h(
    `span.sign.sign--${shape}${sign.dash && sign.dash !== 'solid' ? `.sign--${sign.dash}` : ''}`,
    { style, 'aria-hidden': 'true' },
    sign.letter || '',
  );
}

/** Легенда из меток — то же правило, что и в ядре. */
export function legendFromMarks(marks) {
  const items = [];
  for (const mark of marks) {
    const found = items.find((item) => item.symbol === mark.symbol && item.color === mark.color && item.shape === mark.shape);
    if (found) {
      found.count += 1;
      const label = (mark.label || '').trim();
      if (label && !found.labels.includes(label) && found.labels.length < 20) found.labels.push(label);
      continue;
    }
    items.push({
      symbol: mark.symbol,
      title: mark.title,
      kind: mark.kind,
      shape: mark.shape,
      letter: mark.letter,
      dash: mark.dash,
      color: mark.color,
      labels: mark.label ? [mark.label] : [],
      count: 1,
    });
  }
  return items;
}

function openLegendItem(app, item) {
  openSheet(app, {
    title: item.title,
    body: h('div.stack', {},
      h('div.row', {}, signBadge(item), h('span.small.muted', { text: `${item.count} шт. на карте` })),
      item.labels.length
        ? h('ul.list', {}, ...item.labels.map((label) => h('li.list__item', {}, h('div', { text: label }))))
        : h('p.small.muted', { text: 'Подписи не добавлены.' }),
    ),
    actions: [],
  });
}

function openSignsSheet(app, { signs, onPick }) {
  const sheet = openSheet(app, {
    title: 'Все знаки',
    body: h('div.stack', {},
      ...(signs || []).map((group) =>
        h('div.stack', { style: { gap: '8px' } },
          h('span.field__label', { text: group.title }),
          h('div.sign-grid', {},
            ...(group.items || []).map((item) =>
              h('button.sign-tile', {
                type: 'button',
                title: item.hint || item.title,
                onclick: () => {
                  sheet.close();
                  onPick(item);
                },
              }, signBadge(item), h('span.sign-tile__text', { text: item.title })),
            ),
          ),
        ),
      ),
    ),
    actions: [],
  });
}

function openCustomSheet(app, { palette, shapes, onCreate }) {
  const name = field({ label: 'Название знака', placeholder: 'Например: рудный район', maxlength: 24 });
  const letter = field({ label: 'Буква внутри', placeholder: 'Р', maxlength: 2 });
  let shape = 'square';
  let color = palette[0]?.hex || '#1f2933';
  const preview = h('div.row');
  const shapeRow = h('div.chips');
  const colorRow = h('div.swatches');

  function renderPreview() {
    preview.replaceChildren(
      signBadge({ shape, color, letter: letter.input.value.trim().slice(0, 2), title: name.input.value || 'Свой знак' }),
      h('span.small.muted', { text: 'Так знак будет выглядеть на карте' }),
    );
  }

  function renderShapes() {
    shapeRow.replaceChildren(
      ...(shapes || []).map((item) =>
        h(`button.chip${shape === item.code ? '.chip--active' : ''}`, {
          type: 'button',
          onclick: () => {
            shape = item.code;
            renderShapes();
            renderPreview();
          },
        }, item.title),
      ),
    );
  }

  function renderColors() {
    colorRow.replaceChildren(
      ...(palette || []).map((item) =>
        h(`button.swatch${color === item.hex ? '.swatch--active' : ''}`, {
          type: 'button',
          'aria-label': item.title,
          title: item.title,
          style: { background: item.hex },
          onclick: () => {
            color = item.hex;
            renderColors();
            renderPreview();
          },
        }),
      ),
    );
  }

  name.input.addEventListener('input', renderPreview);
  letter.input.addEventListener('input', renderPreview);
  renderShapes();
  renderColors();
  renderPreview();

  const sheet = openSheet(app, {
    title: 'Свой знак',
    body: h('div.stack', {}, preview, name, letter, shapeRow, colorRow,
      h('p.small.muted', { text: 'Знак появится в палитре и попадёт в легенду вместе с подписями.' })),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          const title = name.input.value.trim();
          if (title.length < 2) {
            app.toast('Назовите знак', { error: true });
            return;
          }
          sheet.close();
          onCreate({
            code: 'custom',
            title,
            kind: 'point',
            shape,
            letter: letter.input.value.trim().slice(0, 2),
            color,
            dash: 'solid',
            hint: 'Свой знак',
          });
        },
      }, 'Добавить знак'),
    ],
  });
}

function askLabel(app, target, done) {
  const isPoint = target.kind === 'point';
  const input = field({
    label: isPoint ? 'Что это за объект?' : 'Подпись',
    placeholder: isPoint ? 'Например: Конырат' : 'Например: Ертис',
    maxlength: 60,
  });
  const sheet = openSheet(app, {
    title: isPoint ? 'Название объекта' : 'Подписать линию',
    body: h('div.stack', {}, input,
      h('p.small.muted', { text: 'Подпись попадёт в легенду. Можно оставить пустым — тогда останется только знак.' })),
    actions: [
      h('div.row', {},
        h('button.btn.btn--ghost', { type: 'button', onclick: () => sheet.close() }, 'Отмена'),
        h('div.spacer'),
        h('button.btn', { type: 'button', onclick: () => { const value = input.input.value; sheet.close(); done(value); } }, 'Поставить'),
      ),
    ],
  });
  setTimeout(() => input.input.focus(), 60);
}

function plural(count, one, few, many) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function showSubmitSheet(app, exported, onDone) {
  const sheet = openSheet(app, {
    title: 'Работа сдана',
    body: h('div.stack', {},
      h('p.card__text', { text: 'Отправьте файл учителю: кнопкой ниже или скопируйте код и пришлите в мессенджере.' }),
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
  if (typeof bridge?.shareFile === 'function') {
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
