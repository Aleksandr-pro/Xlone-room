/**
 * Общие элементы интерфейса: шапка, поля, листы, подтверждения.
 *
 * Набор повторяет привычную анатомию «open UI»: у каждого поля есть связанная
 * подпись, подсказка и состояние ошибки (aria-describedby/aria-invalid), у листа
 * — роль dialog, заголовок и кнопка закрытия, у списка — строка с ведущим
 * значком, заголовком, пояснением и хвостом действий.
 */

import { h, clear } from './dom.js';

let fieldSeq = 0;

export function header({ title, subtitle, onBack, actions = [], lead = null, badge: badgeNode = null }) {
  return h(
    'header.header',
    {},
    onBack ? h('button.icon-btn', { type: 'button', onclick: onBack, 'aria-label': 'Назад' }, '‹') : null,
    lead || null,
    h('div.header__text', {},
      h('div.header__line', {},
        h('h1.header__title', { text: title }),
        badgeNode || null,
      ),
      subtitle ? h('p.header__sub', { text: subtitle }) : null,
    ),
    h('div.header__spacer'),
    ...actions,
  );
}

/** Строка списка: значок слева, текст в центре, действия справа. */
export function listRow({ lead = null, title, meta = null, tail = null, onclick = null, ariaLabel = null }) {
  const row = h(
    `li.list__item${onclick ? '.list__item--tap' : ''}`,
    {
      onclick: onclick || null,
      role: onclick ? 'button' : null,
      tabindex: onclick ? '0' : null,
      'aria-label': ariaLabel || null,
      onkeydown: onclick
        ? (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onclick();
            }
          }
        : null,
    },
    lead || null,
    h('div.list__text', {},
      h('div.list__title', { text: title }),
      meta ? h('div.list__meta', { text: meta }) : null,
    ),
    tail ? h('div.list__tail', {}, tail) : null,
  );
  return row;
}

/** Плитка со счётчиком: «12 — на проверку». */
export function stat(value, label, kind = '') {
  return h(
    `div.stat${kind ? `.stat--${kind}` : ''}`,
    {},
    h('div.stat__value', { text: String(value) }),
    h('div.stat__label', { text: label }),
  );
}

/** Заголовок раздела с количеством и кнопкой. */
export function sectionHeading(title, { count = null, action = null } = {}) {
  return h(
    'div.section-head',
    {},
    h('h2.section-title', { text: title }),
    count !== null ? h('span.section-head__count', { text: String(count) }) : null,
    h('div.spacer'),
    action || null,
  );
}

export function field({ label, hint, error, required = false, as = 'input', ...props }) {
  const tag = as === 'textarea' ? 'textarea.textarea' : 'input.input';
  const id = props.id || `field-${(fieldSeq += 1)}`;
  const input = h(tag, { ...props, id });
  if (required) input.setAttribute('aria-required', 'true');
  if (error) input.setAttribute('aria-invalid', 'true');

  const hintId = hint ? `${id}-hint` : '';
  const errorId = error ? `${id}-error` : '';
  const described = [hintId, errorId].filter(Boolean).join(' ');
  if (described) input.setAttribute('aria-describedby', described);

  const wrapper = h(
    `div.field${error ? '.field--error' : ''}`,
    {},
    label ? h(`label.field__label${required ? '.field__label--required' : ''}`, { for: id, text: label }) : null,
    input,
    error ? h('span.field__error', { id: errorId, text: error }) : null,
    hint ? h('span.field__hint', { id: hintId, text: hint }) : null,
  );
  wrapper.input = input;
  return wrapper;
}

export function select({ label, options, value, onchange, hint, error, required = false }) {
  const id = `field-${(fieldSeq += 1)}`;
  const element = h(
    'select.select',
    {
      id,
      onchange: (event) => onchange?.(event.target.value),
      'aria-required': required ? 'true' : null,
      'aria-invalid': error ? 'true' : null,
      'aria-describedby': hint || error ? `${id}-hint` : null,
    },
    ...options.map((option) => h('option', { value: option.value, selected: option.value === value }, option.label)),
  );
  const wrapper = h(
    `div.field${error ? '.field--error' : ''}`,
    {},
    label ? h(`label.field__label${required ? '.field__label--required' : ''}`, { for: id, text: label }) : null,
    h('div.select-wrap', {}, element, h('span.select-wrap__mark', { 'aria-hidden': 'true', text: '⌄' })),
    error ? h('span.field__error', { text: error }) : null,
    hint ? h('span.field__hint', { id: `${id}-hint`, text: hint }) : null,
  );
  wrapper.select = element;
  return wrapper;
}

/** Поле поиска с крестиком очистки. */
export function searchField({ placeholder = 'Поиск', value = '', oninput }) {
  const input = h('input.input.search__input', {
    type: 'search',
    placeholder,
    value,
    'aria-label': placeholder,
    oninput: (event) => oninput?.(event.target.value),
  });
  const clearBtn = h('button.search__clear', {
    type: 'button',
    'aria-label': 'Очистить поиск',
    hidden: !value,
    onclick: () => {
      input.value = '';
      clearBtn.hidden = true;
      oninput?.('');
      input.focus();
    },
  }, '✕');
  input.addEventListener('input', () => {
    clearBtn.hidden = !input.value;
  });
  const wrapper = h('div.search', {}, h('span.search__mark', { 'aria-hidden': 'true', text: '⌕' }), input, clearBtn);
  wrapper.input = input;
  return wrapper;
}

export function badge(text, kind = '') {
  return h(`span.badge${kind ? `.badge--${kind}` : ''}`, { text });
}

export function emptyState(text, action = null) {
  return h(
    'div.empty',
    {},
    h('div.empty__mark', { 'aria-hidden': 'true', text: '—' }),
    h('div.empty__text', { text }),
    action ? h('div.empty__action', {}, action) : null,
  );
}

/** Нижний лист. Возвращает узел; закрытие — по фону, крестику или Escape. */
export function openSheet(app, { title, body, actions = [], onClose, hint = null }) {
  const panel = h(
    'div.sheet__panel',
    { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
  );
  const closeBtn = h('button.icon-btn.sheet__close', { type: 'button', 'aria-label': 'Закрыть', onclick: () => close() }, '✕');
  panel.append(
    h('div.sheet__head', {},
      h('div.sheet__head-text', {},
        h('h2.sheet__title', { text: title }),
        hint ? h('p.sheet__hint', { text: hint }) : null,
      ),
      closeBtn,
    ),
    h('div.sheet__body', {}, body),
    actions.length ? h('div.sheet__actions', {}, ...actions) : null,
  );

  const overlay = h(
    'div.sheet',
    {
      onclick: (event) => {
        if (event.target === overlay) close();
      },
      onkeydown: (event) => {
        if (event.key === 'Escape') close();
      },
    },
    panel,
  );

  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  function close() {
    if (!overlay.isConnected) return;
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  }

  document.addEventListener('keydown', onKey);
  app.sheets.push(close);
  document.body.append(overlay);
  const first = panel.querySelector('input, textarea, select');
  if (first && !first.readOnly) setTimeout(() => first.focus?.(), 60);
  return { close, panel };
}

export function closeAllSheets(app) {
  while (app.sheets.length) {
    const close = app.sheets.pop();
    try {
      close();
    } catch {
      /* лист уже закрыт */
    }
  }
}

export function confirmSheet(app, { title, text, confirmLabel = 'Готово', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const sheet = openSheet(app, {
      title,
      body: h('p.card__text', { text }),
      actions: [
        h('div.row', {},
          h('button.btn.btn--ghost', { type: 'button', onclick: () => { finish(false); sheet.close(); } }, 'Отмена'),
          h('div.spacer'),
          h(`button.btn${danger ? '.btn--danger-solid' : ''}`, { type: 'button', onclick: () => { finish(true); sheet.close(); } }, confirmLabel),
        ),
      ],
      onClose: () => finish(false),
    });
  });
}

/** Показывает одноразовый текст (код, логин и пароль) с кнопкой копирования. */
export function showTextSheet(app, { title, hint, text, fileName, onDone }) {
  const textarea = h('textarea.textarea.mono', { readonly: true, rows: 5 });
  textarea.value = text;
  const sheet = openSheet(app, {
    title,
    body: h('div.stack', {},
      hint ? h('p.card__text', { text: hint }) : null,
      textarea,
      h('div.row', {},
        h('button.btn.btn--ghost.btn--small', {
          type: 'button',
          onclick: async () => {
            await copyText(text);
            app.toast('Скопировано');
          },
        }, 'Копировать'),
        h('button.btn.btn--ghost.btn--small', {
          type: 'button',
          onclick: () => shareText(fileName || `${title}.txt`, text),
        }, 'Отправить'),
      ),
    ),
    actions: [
      h('button.btn.btn--block', { type: 'button', onclick: () => { sheet.close(); onDone?.(); } }, 'Готово'),
    ],
  });
  return sheet;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Поделиться текстом: системное «Поделиться» на телефоне или копирование. */
export async function shareText(fileName, text) {
  const bridge = window.KonturBridge;
  if (bridge?.shareFile) {
    bridge.shareFile(fileName, text);
    return 'shared';
  }
  if (navigator.share) {
    try {
      await navigator.share({ title: fileName, text });
      return 'shared';
    } catch {
      /* пользователь отменил */
    }
  }
  await copyText(text);
  return 'copied';
}

/** Кнопка «Выбрать файл» — только в нативном приложении. */
export function fileImportButton(app, onText) {
  if (typeof window.KonturBridge?.pickTextFile !== 'function') return null;
  return h('button.btn.btn--ghost.btn--block', {
    type: 'button',
    onclick: () => {
      window.__konturFileTarget = (text) => {
        onText(text);
        app.toast('Файл прочитан');
      };
      window.KonturBridge.pickTextFile();
    },
  }, 'Выбрать файл');
}

/** Полоска выполнения: без «таблетки», тонкая линия с заливкой. */
export function progress(value, max) {
  const ratio = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return h(
    'div.progress',
    {
      role: 'progressbar',
      'aria-valuemin': '0',
      'aria-valuemax': String(max || 0),
      'aria-valuenow': String(value || 0),
      'aria-label': `Сдано ${value} из ${max}`,
    },
    h('div.progress__bar', { style: { width: `${ratio}%` } }),
  );
}

export { h, clear };
