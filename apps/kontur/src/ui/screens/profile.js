/** Профиль: данные аккаунта, пароль, обновления. */

import { h } from '../dom.js';
import { badge, confirmSheet, field, header, openSheet } from '../components.js';
import { checkForUpdate, currentVersionCode, installUpdate, versionName } from '../../updates.js';

const ROLE_TITLE = { admin: 'Администратор', teacher: 'Учитель', student: 'Ученик' };

export function profileScreen(app) {
  const me = app.kontur.me;
  const user = app.kontur.state?.users?.find((item) => item.id === me?.userId);
  const root = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1' } });

  const homeRoute =
    me?.role === 'admin'
      ? { name: 'admin' }
      : me?.role === 'teacher'
        ? { name: 'teacher' }
        : { name: 'student' };

  root.append(
    header({ title: 'Профиль', onBack: () => app.go(homeRoute) }),
    h('main.main', {},
      h('div.card.stack', {},
        h('div.card__row', {},
          h('h2.card__title', { text: me?.name || '—' }),
          h('div.spacer'),
          badge(ROLE_TITLE[me?.role] || '', 'accent'),
        ),
        h('p.card__text', { text: `${app.kontur.school || 'Школа не указана'}\nЛогин: ${user?.login || '—'}${me?.className ? `\nКласс: ${me.className}` : ''}` }),
      ),
      h('button.btn.btn--ghost.btn--block', { type: 'button', onclick: () => openChangePassword(app) }, 'Сменить пароль'),
      h('button.btn.btn--ghost.btn--block', { type: 'button', onclick: () => openUpdates(app) }, 'Проверить обновления'),
      h('button.btn.btn--ghost.btn--block', {
        type: 'button',
        onclick: async () => {
          const confirmed = await confirmSheet(app, {
            title: 'Выйти из аккаунта?',
            text: 'Данные останутся на телефоне.',
            confirmLabel: 'Выйти',
          });
          if (!confirmed) return;
          app.kontur.call('logout');
          app.go({ name: 'auth', mode: 'login' });
        },
      }, 'Выйти'),
      h('p.small.muted', { style: { textAlign: 'center' } }, `Контур ${versionName() || `· ядро ${app.kontur.version || '1.0.0'}`}`),
    ),
  );

  return root;
}

function openChangePassword(app) {
  const oldPassword = field({ label: 'Текущий пароль', type: 'password' });
  const newPassword = field({ label: 'Новый пароль', type: 'password' });
  const sheet = openSheet(app, {
    title: 'Смена пароля',
    body: h('div.stack', {}, oldPassword, newPassword),
    actions: [
      h('button.btn.btn--block', {
        type: 'button',
        onclick: () => {
          try {
            app.kontur.call('change_password', {
              oldPassword: oldPassword.input.value,
              newPassword: newPassword.input.value,
            });
            sheet.close();
            app.toast('Пароль изменён');
          } catch (error) {
            app.toast(error.message, { error: true });
          }
        },
      }, 'Сохранить'),
    ],
  });
}

async function openUpdates(app) {
  const sheet = openSheet(app, {
    title: 'Обновления',
    body: h('div.stack', {},
      h('p.card__text', { text: 'Приложение обновляется поверх старой версии. Аккаунты и работы сохраняются.' }),
      h('p.small.muted', { text: `Установленная версия: ${currentVersionCode() || '—'}` }),
    ),
    actions: [],
  });
  const status = h('p.small.muted', { text: 'Проверяем…' });
  sheet.panel.append(status);

  const release = await checkForUpdate();
  if (!release) {
    status.textContent = 'Нет соединения с интернетом или обновлений не найдено.';
    return;
  }
  const current = currentVersionCode();
  if (current && release.code <= current) {
    status.textContent = 'У вас последняя версия.';
    return;
  }
  status.textContent = release.notes || 'Доступна новая версия.';
  sheet.panel.append(
    h('button.btn.btn--block', {
      type: 'button',
      onclick: () => {
        installUpdate(release.url);
        app.toast('Загрузка обновления…');
      },
    }, `Установить ${release.version}`),
  );
}
