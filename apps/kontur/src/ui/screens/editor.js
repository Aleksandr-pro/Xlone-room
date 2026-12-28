/** Рабочее место ученика: карта, знаки, рисование и легенда. */

import { h } from '../dom.js';
import { copyText, field, openSheet, showTextSheet } from '../components.js';
import { MapView } from '../mapview.js';

/**
 * Экран работы над заданием.
 *
 * Ученик выбирает тип знака (точки, линии, области), берёт обозначение,
 * ставит его на карту и подписывает объект. Линии и области рисуются
 * касаниями (ломанная, прямая) или протяжкой от руки. Легенда складывается
 * из меток сама, а любую метку можно переподписать, перекрасить или удалить.
 */

const KIND_TABS = [
  { id: 'point', title: 'Точки', hint: 'Коснитесь карты — знак появится там же' },
  { id: 'line', title: 'Линии', hint: 'Касания — вершины линии, протяжка — линия от руки' },
  { id: 'area', title: 'Области', hint: 'Три касания и «Готово» или протяжка по контуру' },
];

const DASHES = [
  { id: 'solid', title: 'Сплошная' },
  { id: 'dashed', title: 'Штрихами' },
  { id: 'dotted', title: 'Точками' },
  { id: 'dashdot', title: 'Штрих-точка' },
];

const WEIGHTS = [
  { id: 1, title: 'Тонкая' },
  { id: 2, title: 'Обычная' },
  { id: 3, title: 'Толстая' },
];

const CUSTOM_KEY = 'kontur.customSigns.v2';

export function editorScreen(app, assignmentId) {
  const detail = app.kontur.call('assignment_detail', { assignmentId });
  const assignment = detail.assignment;
  const readOnly = Boolean(detail.mySubmission?.submittedAt);

  let marks = detail.mySubmission?.marks ? structuredClone(detail.mySubmission.marks) : [];
  let customSigns = loadCustomSigns();
  let kindTab = 'point';
  let sign = firstSign('point');
  let tool = 'draw';
  let selected = null;
  let saveTimer = 0;
  let dirty = false;
  let selectionNode = null;
  let keepFocus = false;

  const root = h('div.editor');
  const dock = h('div.editor__dock');
  const canvas = h('canvas.editor__canvas');
  const stage = h('div.editor__stage', {}, canvas);
  const tabsBar = h('div.segmented.editor__tabs');
  const paletteBar = h('div.editor__palette');
  const colorsBar = h('div.editor__colors');
  const extrasBar = h('div.editor__extras');
  const draftBar = h('div.editor__draft');
  const selectionBar = h('div.editor__selection');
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
      renderMarksCount();
      scheduleSave();
    },
    onDraftChange: () => renderDock(),
    onSelect: (mark, info) => {
      selected = mark;
      keepFocus = Boolean(info?.created) && !readOnly;
      renderDock();
    },
  });
  app.mapView = mapView;

  // --- сохранение --------------------------------------------------------

  function scheduleSave() {
    dirty = true;
    status.textContent = 'Черновик';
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

  // --- знаки -------------------------------------------------------------

  function catalog() {
    return (app.kontur.allDesignations || []).map((item) => ({
      key: item.code,
      code: item.code,
      title: item.title,
      kind: item.kind || 'point',
      shape: item.shape || 'circle',
      letter: item.letter || '',
      color: item.color || '#1f2933',
      dash: item.dash || 'solid',
      weight: item.kind === 'point' ? 2 : 2,
      hint: item.hint || '',
    }));
  }

  function signsOfKind(kind) {
    return [...catalog().filter((item) => item.kind === kind), ...customSigns.filter((item) => item.kind === kind)];
  }

  function firstSign(kind) {
    return signsOfKind(kind)[0] || null;
  }

  function useSign(next) {
    sign = next;
    kindTab = next.kind;
    tool = 'draw';
    selected = null;
    mapView.setSelected(null);
    mapView.setSign(sign);
    mapView.setTool('draw');
    renderDock();
  }

  function useKind(kind) {
    kindTab = kind;
    const next = signsOfKind(kind)[0] || null;
    sign = next;
    selected = null;
    mapView.setSelected(null);
    mapView.setSign(sign);
    mapView.setTool('draw');
    renderDock();
  }

  // --- отрисовка панели ---------------------------------------------------

  function renderDock() {
    const draft = mapView.getDraft();
    const drawing = Boolean(draft);
    root.dataset.mode = drawing ? 'draft' : selected ? 'selection' : 'palette';

    renderTabs(drawing || Boolean(selected));
    renderDraft(draft);
    renderSelection();
    renderPalette(drawing || Boolean(selected));
    renderColors(drawing || Boolean(selected));
    renderExtras(drawing || Boolean(selected));
    renderLegend();
    renderMarksCount();
  }

  function renderMarksCount() {
    legendCount.textContent = `${marks.length} ${plural(marks.length, 'метка', 'метки', 'меток')}`;
  }

  function renderTabs(disabled) {
    tabsBar.hidden = readOnly || disabled;
    tabsBar.replaceChildren(
      ...KIND_TABS.map((tab) =>
        h(
          `button.segmented__item${kindTab === tab.id ? '.segmented__item--active' : ''}`,
          {
            type: 'button',
            'aria-pressed': kindTab === tab.id ? 'true' : 'false',
            onclick: () => useKind(tab.id),
          },
          tab.title,
        ),
      ),
    );
  }

  function renderDraft(draft) {
    draftBar.hidden = !draft;
    if (!draft) {
      draftBar.replaceChildren();
      return;
    }
    const tab = KIND_TABS.find((item) => item.id === kindTab);
    const enough = draft.points.length >= (draft.kind === 'area' ? 3 : 2);
    draftBar.replaceChildren(
      h('div.editor__draft-info', {},
        h('strong', { text: `${draft.points.length} ${plural(draft.points.length, 'точка', 'точки', 'точек')}` }),
        h('span.small.muted', { text: tab ? tab.hint : '' }),
      ),
      h('div.row', {},
        h('button.btn.btn--quiet.btn--small', {
          type: 'button',
          onclick: () => {
            if (!mapView.undoDraftPoint()) app.toast('Точек больше нет');
            renderDock();
          },
        }, '↺ Точку'),
        h('button.btn.btn--quiet.btn--small', {
          type: 'button',
          onclick: () => {
            mapView.cancelDraft();
            renderDock();
          },
        }, 'Отмена'),
        h('div.spacer'),
        h('button.btn.btn--small', {
          type: 'button',
          disabled: !enough,
          onclick: () => {
            const mark = mapView.finishDraft();
            if (!mark) {
              app.toast(draft.kind === 'area' ? 'Для области нужно три точки' : 'Поставьте хотя бы две точки');
              return;
            }
            selected = mark;
            keepFocus = true;
            renderDock();
          },
        }, `Готово (${draft.points.length})`),
      ),
    );
  }

  function renderSelection() {
    const changed = (selected?.id || null) !== selectionNode;
    selectionBar.hidden = !selected;
    if (!selected) {
      selectionBar.replaceChildren();
      selectionNode = null;
      return;
    }
    const isLine = selected.kind === 'line' || selected.kind === 'area';
    if (!changed) {
      // Метка та же: обновляем только подпись, чтобы не сбить курсор в поле.
      if (!keepFocus) labelInput.value = selected.label || '';
      return;
    }
    selectionNode = selected.id;
    labelInput.value = selected.label || '';

    selectionBar.replaceChildren(
      h('div.editor__selection-head', {},
        signBadge(selected),
        h('div.editor__selection-text', {},
          h('strong', { text: selected.title || 'Метка' }),
          h('span.small.muted', {
            text: isLine
              ? `${selected.kind === 'area' ? 'Область' : 'Линия'} · ${selected.points.length} ${plural(selected.points.length, 'точка', 'точки', 'точек')}`
              : 'Точка на карте',
          }),
        ),
        h('div.spacer'),
        h('button.btn.btn--quiet.btn--small', {
          type: 'button',
          onclick: () => {
            mapView.setSelected(null);
            selected = null;
            renderDock();
          },
        }, 'Готово'),
      ),
      labelField,
      isLine
        ? h('div.editor__chips', {},
          ...DASHES.map((dash) =>
            h(
              `button.chip${selected.dash === dash.id ? '.chip--active' : ''}`,
              { type: 'button', onclick: () => updateSelected({ dash: dash.id }) },
              dash.title,
            ),
          ),
        )
        : null,
      isLine
        ? h('div.editor__chips', {},
          ...WEIGHTS.map((weight) =>
            h(
              `button.chip${(selected.weight || 2) === weight.id ? '.chip--active' : ''}`,
              { type: 'button', onclick: () => updateSelected({ weight: weight.id }) },
              weight.title,
            ),
          ),
        )
        : null,
      h('div.editor__colors', {}, ...(app.kontur.palette || []).map((color) =>
        h(`button.swatch${selected.color === color.hex ? '.swatch--active' : ''}`, {
          type: 'button',
          'aria-label': color.title,
          title: color.title,
          style: { background: color.hex },
          onclick: () => updateSelected({ color: color.hex }),
        }),
      )),
      h('div.row', {},
        h('button.btn.btn--quiet.btn--small', {
          type: 'button',
          onclick: () => openSignsSheet(app, {
            signs: signsOfKind(selected.kind),
            title: 'Сменить знак',
            onPick: (picked) => {
              updateSelected({
                symbol: picked.code,
                title: picked.title,
                shape: selected.kind === 'point' ? picked.shape : selected.kind === 'area' ? 'area' : 'line',
                letter: selected.kind === 'point' ? picked.letter : '',
                color: picked.color,
                dash: picked.dash,
                weight: picked.weight || 2,
              });
            },
          }),
        }, 'Сменить знак'),
        h('div.spacer'),
        h('button.btn.btn--quiet.btn--small', {
          type: 'button',
          onclick: () => {
            const id = selected.id;
            selected = null;
            selectionNode = null;
            mapView.removeMark(id);
            renderDock();
          },
        }, 'Удалить'),
      ),
    );
    if (keepFocus) {
      keepFocus = false;
      setTimeout(() => labelInput.focus(), 80);
    }
  }

  const labelInput = h('input.input', {
    type: 'text',
    maxlength: 60,
    placeholder: 'Подпись: Конырат, Ертис…',
    'aria-label': 'Подпись метки',
    oninput: () => {
      if (!selected) return;
      mapView.updateMark(selected.id, { label: labelInput.value }, { silent: true });
      selected.label = labelInput.value;
      renderLegend();
      scheduleSave();
    },
  });
  const labelField = h('div.field', {}, labelInput);

  function updateSelected(patch) {
    if (!selected) return;
    mapView.updateMark(selected.id, patch);
    selected = mapView.markById(selected.id);
    selectionNode = null;
    renderDock();
  }

  function renderPalette(disabled) {
    paletteBar.hidden = disabled;
    if (disabled) {
      paletteBar.replaceChildren();
      return;
    }
    const list = signsOfKind(kindTab);
    paletteBar.replaceChildren(
      ...list.map((item) =>
        h(
          `button.palette-chip${sign && sign.key === item.key ? '.palette-chip--active' : ''}`,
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
        onclick: () => openCustomSheet(app, {
          palette: app.kontur.palette || [],
          shapes: app.kontur.shapes || [],
          kind: kindTab,
          onCreate: (created) => {
            customSigns = [...customSigns, created];
            saveCustomSigns(customSigns);
            useSign(created);
          },
        }),
      }, '＋ Свой знак'),
      h('button.palette-chip.palette-chip--more', {
        type: 'button',
        onclick: () => openAllSigns(app),
      }, 'Все знаки'),
    );
  }

  function renderColors(disabled) {
    colorsBar.hidden = disabled;
    if (disabled) {
      colorsBar.replaceChildren();
      return;
    }
    colorsBar.replaceChildren(
      ...(app.kontur.palette || []).map((color) =>
        h(`button.swatch${sign && sign.color === color.hex ? '.swatch--active' : ''}`, {
          type: 'button',
          'aria-label': color.title,
          title: color.title,
          style: { background: color.hex },
          onclick: () => {
            if (!sign) return;
            sign = { ...sign, color: color.hex };
            mapView.setSign(sign);
            renderDock();
          },
        }),
      ),
    );
  }

  function renderExtras(disabled) {
    extrasBar.hidden = disabled || kindTab === 'point';
    if (extrasBar.hidden || !sign) {
      extrasBar.replaceChildren();
      return;
    }
    extrasBar.replaceChildren(
      ...DASHES.map((dash) =>
        h(
          `button.chip${(sign.dash || 'solid') === dash.id ? '.chip--active' : ''}`,
          { type: 'button', onclick: () => { sign = { ...sign, dash: dash.id }; mapView.setSign(sign); renderDock(); } },
          dash.title,
        ),
      ),
      h('span.editor__divider'),
      ...WEIGHTS.map((weight) =>
        h(
          `button.chip${(sign.weight || 2) === weight.id ? '.chip--active' : ''}`,
          { type: 'button', onclick: () => { sign = { ...sign, weight: weight.id }; mapView.setSign(sign); renderDock(); } },
          weight.title,
        ),
      ),
    );
  }

  function renderLegend() {
    const legend = legendFromMarks(marks);
    if (!legend.length) {
      legendList.replaceChildren(
        h('span.small.muted', {
          text: readOnly ? 'Меток нет.' : 'Легенда соберётся сама: выберите знак и поставьте его на карту.',
        }),
      );
      return;
    }
    legendList.replaceChildren(
      ...legend.map((item) =>
        h('button.legend-row', { type: 'button', onclick: () => selectLegendMark(item) },
          signBadge(item),
          h('div.legend-row__text', {},
            h('div.legend-row__title', { text: item.title }),
            h('div.small.muted', { text: item.labels.length ? item.labels.join(', ') : `${item.count} шт.` }),
          ),
          h('span.small.muted', { text: String(item.count) }),
        ),
      ),
    );
  }

  /** Касание строки легенды выделяет метку — её можно поправить или удалить. */
  function selectLegendMark(item) {
    const mark = marks.find(
      (candidate) =>
        candidate.symbol === item.symbol &&
        candidate.color === item.color &&
        candidate.shape === item.shape &&
        (candidate.dash || 'solid') === (item.dash || 'solid'),
    );
    if (!mark) return;
    tool = 'draw';
    mapView.setTool('draw');
    renderTools();
    mapView.select(mark.id);
    selected = mark;
    selectionNode = null;
    keepFocus = false;
    renderDock();
    dock.scrollTop = 0;
  }

  // --- вспомогательные листы ---------------------------------------------

  function openAllSigns(appInstance) {
    const groups = (appInstance.kontur.designations || []).map((group) => ({
      title: group.title,
      items: (group.items || []).map((item) => ({
        key: item.code,
        code: item.code,
        title: item.title,
        kind: item.kind || 'point',
        shape: item.shape || 'circle',
        letter: item.letter || '',
        color: item.color || '#1f2933',
        dash: item.dash || 'solid',
        weight: 2,
        hint: item.hint || '',
      })),
    }));
    const sheet = openSheet(appInstance, {
      title: 'Все знаки',
      body: h('div.stack', {},
        h('p.small.muted', { text: 'Выберите знак — он станет текущим. Точка, линия или область определяется самим знаком.' }),
        ...groups.map((group) =>
          h('div.stack.editor__group', {},
            h('span.field__label', { text: group.title }),
            h('div.sign-grid', {},
              ...group.items.map((item) =>
                h('button.sign-tile', {
                  type: 'button',
                  title: item.hint || item.title,
                  onclick: () => {
                    sheet.close();
                    useSign(item);
                  },
                }, signBadge(item), h('span.sign-tile__text', { text: item.title })),
              ),
            ),
          ),
        ),
        customSigns.length
          ? h('div.stack.editor__group', {},
            h('span.field__label', { text: 'Мои знаки' }),
            h('div.sign-grid', {},
              ...customSigns.map((item) =>
                h('div.sign-tile.sign-tile--custom', {},
                  h('button.sign-tile__pick', {
                    type: 'button',
                    onclick: () => {
                      sheet.close();
                      useSign(item);
                    },
                  }, signBadge(item), h('span.sign-tile__text', { text: item.title })),
                  h('button.sign-tile__remove', {
                    type: 'button',
                    'aria-label': `Удалить знак «${item.title}»`,
                    title: 'Удалить знак',
                    onclick: () => {
                      customSigns = customSigns.filter((signItem) => signItem.key !== item.key);
                      saveCustomSigns(customSigns);
                      sheet.close();
                      if (sign?.key === item.key) useKind(kindTab);
                      else renderDock();
                    },
                  }, '✕'),
                ),
              ),
            ),
          )
          : null,
      ),
      actions: [
        h('button.btn.btn--quiet.btn--block', {
          type: 'button',
          onclick: () => {
            sheet.close();
            openCustomSheet(appInstance, {
              palette: appInstance.kontur.palette || [],
              shapes: appInstance.kontur.shapes || [],
              kind: kindTab,
              onCreate: (created) => {
                customSigns = [...customSigns, created];
                saveCustomSigns(customSigns);
                useSign(created);
              },
            });
          },
        }, '＋ Свой знак'),
      ],
    });
  }

  // --- шапка и инструменты ------------------------------------------------

  function close() {
    clearTimeout(saveTimer);
    save();
    app.go({ name: 'student' });
  }

  async function submit() {
    clearTimeout(saveTimer);
    if (mapView.hasDraft()) {
      const draft = mapView.getDraft();
      const minimum = draft.kind === 'area' ? 3 : 2;
      if (draft.points.length >= minimum) mapView.finishDraft();
      else mapView.cancelDraft();
    }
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

  function renderTools() {
    const items = [
      { id: 'pan', icon: '✥', label: 'Двигать карту' },
      { id: 'draw', icon: '✎', label: 'Рисовать' },
      { id: 'erase', icon: '⌫', label: 'Стереть метку' },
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
              if (tool !== 'draw') {
                selected = null;
                mapView.setSelected(null);
              }
              renderTools();
              renderDock();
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
          const last = marks[marks.length - 1];
          selected = null;
          selectionNode = null;
          mapView.removeMark(last.id);
          renderDock();
        },
      }, '↺'),
    );
  }

  // --- сборка экрана ------------------------------------------------------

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
    dock,
  );
  if (!readOnly) stage.append(toolsRail);

  dock.append(
    hintBar,
    tabsBar,
    draftBar,
    selectionBar,
    paletteBar,
    colorsBar,
    extrasBar,
    h('div.editor__dock-head', {},
      h('span.editor__dock-title', { text: 'Легенда' }),
      h('div.spacer'),
      h('span.small.muted', { text: 'собирается сама' }),
    ),
    legendList,
  );

  renderTools();
  renderDock();
  requestAnimationFrame(() => {
    mapView.resize();
    mapView.draw();
  });

  return root;
}

/** Значок обозначения для списков, палитры и легенды. */
export function signBadge(sign) {
  const shape = sign.shape || 'circle';
  const kind = sign.kind || 'point';
  const color = sign.color || '#1f2933';
  const weight = Math.min(3, Math.max(1, Number(sign.weight) || 2));
  const style = {};
  if (kind === 'line' || shape === 'line') {
    style.borderTopColor = color;
    style.borderTopWidth = `${weight + 0.5}px`;
    style.borderTopStyle = sign.dash === 'dotted' ? 'dotted' : sign.dash && sign.dash !== 'solid' ? 'dashed' : 'solid';
  } else if (kind === 'area' || shape === 'area') {
    style.background = color;
    style.borderColor = color;
    style.opacity = '0.9';
  } else if (shape === 'dot') {
    style.background = color;
  } else if (shape === 'ring' || shape === 'up' || shape === 'down') {
    style.borderColor = color;
    style.color = color;
  } else {
    style.background = color;
    style.color = '#fff';
  }
  const badgeShape = kind === 'line' ? 'line' : kind === 'area' ? 'area' : shape;
  return h(
    `span.sign.sign--${badgeShape}${sign.dash && sign.dash !== 'solid' && (kind === 'line' || shape === 'line') ? `.sign--${sign.dash}` : ''}`,
    { style, 'aria-hidden': 'true' },
    sign.letter || '',
  );
}

/** Легенда из меток — то же правило, что и в ядре. */
export function legendFromMarks(marks) {
  const items = [];
  for (const mark of marks) {
    const found = items.find(
      (item) =>
        item.symbol === mark.symbol &&
        item.color === mark.color &&
        item.shape === mark.shape &&
        (item.dash || 'solid') === (mark.dash || 'solid') &&
        (item.weight || 2) === (mark.weight || 2),
    );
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
      weight: mark.weight || 2,
      labels: mark.label ? [mark.label] : [],
      count: 1,
    });
  }
  return items;
}

function openSignsSheet(app, { signs, title = 'Выберите знак', onPick }) {
  const sheet = openSheet(app, {
    title,
    body: h('div.stack', {},
      ...(signs.length
        ? [h('div.sign-grid', {}, ...signs.map((item) =>
          h('button.sign-tile', {
            type: 'button',
            title: item.hint || item.title,
            onclick: () => {
              sheet.close();
              onPick(item);
            },
          }, signBadge(item), h('span.sign-tile__text', { text: item.title })),
        ))]
        : [h('p.small.muted', { text: 'Знаков этого типа пока нет — создайте свой.' })]),
    ),
    actions: [],
  });
}

function openCustomSheet(app, { palette, shapes, kind = 'point', onCreate }) {
  let currentKind = kind;
  let shape = 'square';
  let dash = 'dashed';
  let weight = 2;
  let color = palette[0]?.hex || '#1f2933';

  const name = field({ label: 'Название знака', placeholder: 'Например: рудный район', maxlength: 24 });
  const letter = field({ label: 'Буква внутри', placeholder: 'Р', maxlength: 2 });
  const preview = h('div.row');
  const kindRow = h('div.chips');
  const shapeRow = h('div.chips');
  const dashRow = h('div.chips');
  const weightRow = h('div.chips');
  const colorRow = h('div.swatches');
  const letterField = letter;

  function draftSign() {
    return {
      key: `custom:${currentKind}:${name.input.value.trim() || 'знак'}:${color}:${shape}:${dash}:${weight}`,
      code: 'custom',
      title: name.input.value.trim() || 'Свой знак',
      kind: currentKind,
      shape: currentKind === 'point' ? shape : currentKind === 'area' ? 'area' : 'line',
      letter: currentKind === 'point' ? letter.input.value.trim().slice(0, 2) : '',
      color,
      dash: currentKind === 'point' ? 'solid' : dash,
      weight: currentKind === 'point' ? 2 : weight,
      hint: 'Свой знак',
    };
  }

  function renderPreview() {
    preview.replaceChildren(
      signBadge(draftSign()),
      h('span.small.muted', { text: 'Так знак будет выглядеть на карте и в легенде' }),
    );
  }

  function renderKinds() {
    kindRow.replaceChildren(
      ...KIND_TABS.map((tab) =>
        h(`button.chip${currentKind === tab.id ? '.chip--active' : ''}`, {
          type: 'button',
          onclick: () => {
            currentKind = tab.id;
            renderAll();
          },
        }, tab.title),
      ),
    );
  }

  function renderShapes() {
    shapeRow.hidden = currentKind !== 'point';
    shapeRow.replaceChildren(
      ...(shapes || []).map((item) =>
        h(`button.chip${shape === item.code ? '.chip--active' : ''}`, {
          type: 'button',
          onclick: () => {
            shape = item.code;
            renderAll();
          },
        }, item.title),
      ),
    );
  }

  function renderDashes() {
    dashRow.hidden = currentKind === 'point';
    dashRow.replaceChildren(
      ...DASHES.map((item) =>
        h(`button.chip${dash === item.id ? '.chip--active' : ''}`, {
          type: 'button',
          onclick: () => {
            dash = item.id;
            renderAll();
          },
        }, item.title),
      ),
    );
  }

  function renderWeights() {
    weightRow.hidden = currentKind === 'point';
    weightRow.replaceChildren(
      ...WEIGHTS.map((item) =>
        h(`button.chip${weight === item.id ? '.chip--active' : ''}`, {
          type: 'button',
          onclick: () => {
            weight = item.id;
            renderAll();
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
            renderAll();
          },
        }),
      ),
    );
  }

  function renderAll() {
    renderKinds();
    renderShapes();
    renderDashes();
    renderWeights();
    renderColors();
    letterField.hidden = currentKind !== 'point';
    renderPreview();
  }

  name.input.addEventListener('input', renderPreview);
  letter.input.addEventListener('input', renderPreview);
  renderAll();

  const sheet = openSheet(app, {
    title: 'Свой знак',
    body: h('div.stack', {},
      preview,
      h('span.field__label', { text: 'Что обозначаем' }),
      kindRow,
      name,
      letterField,
      h('span.field__label', { text: 'Форма' }),
      shapeRow,
      h('span.field__label', { text: 'Линия' }),
      dashRow,
      weightRow,
      h('span.field__label', { text: 'Цвет' }),
      colorRow,
      h('p.small.muted', {
        text: 'Знак появится в палитре и запомнится. Точку ставят касанием, линию и область — касаниями или протяжкой.',
      }),
    ),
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
          onCreate({ ...draftSign(), title });
        },
      }, 'Добавить знак'),
    ],
  });
}

function loadCustomSigns() {
  try {
    const raw = window.localStorage?.getItem(CUSTOM_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.title && ['point', 'line', 'area'].includes(item.kind))
      .slice(-30)
      .map((item) => ({
        key: item.key || `custom:${item.kind}:${item.title}:${item.color}`,
        code: 'custom',
        title: item.title,
        kind: item.kind,
        shape: item.shape || (item.kind === 'area' ? 'area' : item.kind === 'line' ? 'line' : 'circle'),
        letter: item.letter || '',
        color: item.color || '#1f2933',
        dash: item.dash || 'solid',
        weight: item.weight || 2,
        hint: 'Свой знак',
      }));
  } catch {
    return [];
  }
}

function saveCustomSigns(signs) {
  try {
    window.localStorage?.setItem(CUSTOM_KEY, JSON.stringify(signs.slice(-30)));
  } catch {
    /* приватный режим — просто не запоминаем */
  }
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
