/** Вход, первичная настройка школы и самостоятельная регистрация ученика. */

import { h, field, header } from '../components.js';

export function authScreen(app, mode = 'welcome') {
  const kontur = app.kontur;
  const screen = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1' } });

  if (!kontur.hasUsers() && mode === 'welcome') {
    screen.append(
      header({ title: 'Контур', subtitle: 'Контурные карты для школы' }),
      h('main.main', {},
        h('div', { style: { height: '12px' } }),
        h('div.card', {},
          h('h2.card__title', { text: 'Начнём' }),
          h('p.card__text', { text: 'Учитель настраивает классы и выдаёт задания. Ученик вводит код задания и работает на карте.' }),
          h('button.btn.btn--block', { type: 'button', onclick: () => app.go({ name: 'auth', mode: 'setup' }) }, 'Я учитель'),
          h('button.btn.btn--ghost.btn--block', { type: 'button', onclick: () => app.go({ name: 'auth', mode: 'join' }) }, 'Я ученик'),
        ),
        h('p.small.muted', { style: { textAlign: 'center' } }, 'Работает без интернета. Все данные хранятся на телефоне.'),
      ),
    );
    return screen;
  }

  if (mode === 'setup') {
    const school = field({ label: 'Школа', placeholder: 'СШ №12, Актобе', autocomplete: 'organization' });
    const name = field({ label: 'Ваше имя', placeholder: 'Айгуль Сериковна', autocomplete: 'name' });
    const login = field({ label: 'Логин', placeholder: 'admin', autocomplete: 'username', autocapitalize: 'none' });
    const password = field({ label: 'Пароль', type: 'password', placeholder: 'не короче 4 символов', autocomplete: 'new-password' });
    const submit = h('button.btn.btn--block', { type: 'button' }, 'Создать школу');

    submit.addEventListener('click', () => {
      try {
        app.kontur.call('setup_admin', {
          school: school.input.value,
          name: name.input.value,
          login: login.input.value,
          password: password.input.value,
        });
        app.toast('Школа создана');
        app.go({ name: 'admin' });
      } catch (error) {
        app.toast(error.message, { error: true });
      }
    });

    screen.append(
      header({ title: 'Настройка', subtitle: 'Аккаунт администратора', onBack: () => app.go({ name: 'auth', mode: 'welcome' }) }),
      h('main.main', {}, h('div.card.stack', {}, school, name, login, password, submit)),
    );
    return screen;
  }

  if (mode === 'join') {
    const name = field({ label: 'Имя и фамилия', placeholder: 'Дана Кенжебай', autocomplete: 'name' });
    const className = field({ label: 'Класс', placeholder: '7А', maxlength: 16 });
    const password = field({ label: 'Пароль', type: 'password', placeholder: 'не короче 4 символов', autocomplete: 'new-password' });
    const submit = h('button.btn.btn--block', { type: 'button' }, 'Начать заниматься');

    submit.addEventListener('click', () => {
      try {
        const data = app.kontur.call('student_join', {
          name: name.input.value,
          className: className.input.value,
          password: password.input.value,
        });
        app.toast(`Ваш логин: ${data.login}`);
        app.go({ name: 'student' });
      } catch (error) {
        app.toast(error.message, { error: true });
      }
    });

    screen.append(
      header({
        title: 'Ученик',
        subtitle: 'Можно поменять позже',
        onBack: kontur.hasUsers() ? () => app.go({ name: 'auth', mode: 'login' }) : () => app.go({ name: 'auth', mode: 'welcome' }),
      }),
      h('main.main', {},
        h('div.card.stack', {}, name, className, password, submit),
        h('p.small.muted', { style: { textAlign: 'center' } },
          'Логин придумается автоматически — он понадобится, если вы войдёте с другого телефона.'),
      ),
    );
    return screen;
  }

  // Вход.
  const login = field({ label: 'Логин или имя', autocomplete: 'username', autocapitalize: 'none' });
  const password = field({ label: 'Пароль', type: 'password', autocomplete: 'current-password' });
  const submit = h('button.btn.btn--block', { type: 'button' }, 'Войти');

  const doLogin = () => {
    try {
      const data = app.kontur.call('login', { login: login.input.value, password: password.input.value });
      const role = data?.status ? app.kontur.role : app.kontur.role;
      app.toast('С возвращением');
      app.go(role === 'admin' ? { name: 'admin' } : role === 'teacher' ? { name: 'teacher' } : { name: 'student' });
    } catch (error) {
      app.toast(error.message, { error: true });
    }
  };
  submit.addEventListener('click', doLogin);
  for (const element of [login.input, password.input]) {
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') doLogin();
    });
  }

  screen.append(
    header({ title: 'Вход', subtitle: app.kontur.school || 'Контур' }),
    h('main.main', {},
      h('div.card.stack', {}, login, password, submit),
      kontur.hasUsers() && !kontur.state.users.some((u) => u.role === 'admin')
        ? h('button.btn.btn--ghost.btn--block', { type: 'button', onclick: () => app.go({ name: 'auth', mode: 'join' }) }, 'Я новый ученик')
        : null,
      kontur.state?.users?.length
        ? h('button.btn.btn--quiet.btn--block', { type: 'button', onclick: () => app.go({ name: 'auth', mode: 'setup' }) },
            kontur.state.users.some((u) => u.role === 'admin') ? 'Настроить ещё одну школу на этом телефоне' : 'Создать школу')
        : null,
    ),
  );
  return screen;
}
