/** Общие элементы интерфейса: шапка, поля, листы, подтверждения. */

import { h, clear } from './dom.js';

export function header({ title, subtitle, onBack, actions = [] }) {
  return h(
    'header.header',
    {},
    onBack ? h('button.icon-btn', { type: 'button', onclick: onBack, 'aria-label': 'Назад' }, '‹') : null,
    h('div', {}, h('h1.header__title', { text: title }), subtitle ? h('p.header__sub', { text: subtitle }) : null),
    h('div.header__spacer'),
    ...actions,
  );
}

export function field({ label, hint, as = 'input', ...props }) {
  const input = h(as === 'textarea' ? 'textarea.textarea' : 'input.input', props);
  const wrapper = h('label.field', {}, label ? h('span.field__label', { text: label }) : null, input);
  if (hint) wrapper.append(h('span.small.muted', { text: hint }));
  wrapper.input = input;
  return wrapper;
}

export function select({ label, options, value, onchange }) {
  const element = h(
    'select.select',
    { onchange: (event) => onchange?.(event.target.value) },
    ...options.map((option) => h('option', { value: option.value, selected: option.value === value }, option.label)),
  );
  return h('label.field', {}, label ? h('span.field__label', { text: label }) : null, element);
}

export function badge(text, kind = '') {
  return h(`span.badge${kind ? `.badge--${kind}` : ''}`, { text });
}

export function emptyState(text, action) {
  return h('div.empty', {}, h('div', { text }), action || null);
}

/** Нижний лист. Возвращает узел; закрытие — по фону или кнопке. */
export function openSheet(app, { title, body, actions = [], onClose }) {
  const panel = h('div.sheet__panel', {}, h('h2.sheet__title', { text: title }), body, ...actions);
  const overlay = h(
    'div.sheet',
    {
      onclick: (event) => {
        if (event.target === overlay) close();
      },
    },
    panel,
  );
  function close() {
    overlay.remove();
    onClose?.();
  }
  app.sheets.push(close);
  document.body.append(overlay);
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
          h(`button.btn${danger ? '.btn--danger' : ''}`, { type: 'button', onclick: () => { finish(true); sheet.close(); } }, confirmLabel),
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

export function progress(value, max) {
  return h(
    'div',
    { style: { height: '6px', background: 'var(--surface-2)', borderRadius: '999px', overflow: 'hidden' } },
    h('div', {
      style: {
        width: `${max ? Math.min(100, (value / max) * 100) : 0}%`,
        height: '100%',
        background: 'var(--accent)',
      },
    }),
  );
}

export { h, clear };
