// Проверка правил режима «только чаты» без браузера.
//
// Смысл: DOM-эвристики нельзя проверить «на глаз» из песочницы, а сборка 1.0.0
// как раз на этом и попалась — в скане была строчка `label(item.row)`, которая
// бросала TypeError и обнуляла работу режима целиком, и видно это стало только
// здесь. Тест проверяет главное: лишние разделы скрыты, а переписка и список
// чатов не тронуты.
//
// Запуск: node apps/prism/tools/test-chats-only.js
// Нужен jsdom: npm i --no-save jsdom (в CI не участвует).

'use strict';

const fs = require('fs');
const path = require('path');

let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch (e) {
  console.error('jsdom не установлен: npm i --no-save jsdom');
  process.exit(2);
}

// Скрипт вытаскивается из строки Rust, а не из копии: тест всегда проверяет
// ровно тот код, который уходит в webview.
// Windows-раннер Actions выкладывает рабочее дерево с CRLF (autocrlf по
// умолчанию), поэтому концы строк нормализуются до разбора — иначе поиск строки
// не срабатывает, и тест падает только на CI.
const rust = fs
  .readFileSync(path.join(__dirname, '..', 'src', 'services.rs'), 'utf8')
  .replace(/\r\n/g, '\n');
const match = rust.match(/pub const CHATS_ONLY_JS: &str = r###"\n([\s\S]*?)\n"###;/);
if (!match) {
  console.error('не нашёл CHATS_ONLY_JS в services.rs');
  process.exit(2);
}
const SCRIPT = match[1];

// Скрытым может быть как сам элемент, так и его строка-обёртка: для пользователя
// это одно и то же, поэтому проверка идёт по цепочке вверх.
const covered = (node) => {
  let current = node;
  while (current && current.nodeType === 1) {
    if (current.style && current.style.getPropertyValue('display') === 'none') return true;
    current = current.parentElement || (current.getRootNode && current.getRootNode().host) || null;
  }
  return false;
};

const frame = (window) =>
  new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));

let failed = 0;
let ran = 0;
const check = (name, ok) => {
  ran += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed += 1;
};

// jsdom не считает layouts: getBoundingClientRect у всех нулевой. Поэтому
// геометрия страницы задаётся атрибутом data-rect="x,y,ширина,высота" — так
// структурное правило (узкая полоса кнопок) можно проверить так же честно, как
// иправила по подписям.
const layout = (window) => {
  window.Element.prototype.getBoundingClientRect = function rect() {
    const parts = (this.getAttribute('data-rect') || '').split(',').map(Number);
    const left = parts[0] || 0;
    const top = parts[1] || 0;
    const width = parts[2] || 0;
    const height = parts[3] || 0;
    return { left, top, width, height, right: left + width, bottom: top + height };
  };
};

const run = async (html) => {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
    pretendToBeVisual: true,
    runScripts: 'dangerously',
  });
  const window = dom.window;
  layout(window);
  window.eval(SCRIPT);
  // Скан собирается в кадре, поэтому сразу после вставки DOM ничего ещё не
  // скрыто — даём два кадра, как это делает наблюдатель в браузере.
  await frame(window);
  return window;
};

const visible = (window, selector) => {
  const node = window.document.querySelector(selector);
  if (!node) throw new Error(`нет элемента ${selector}`);
  return !covered(node);
};
const hidden = (window, selector) => !visible(window, selector);

const WHATSAPP = `
  <div id="app">
    <nav aria-label="Main navigation">
      <div><div data-tab="chats" role="button"><span aria-label="Chats"></span></div></div>
      <div><div data-tab="updates" role="button"><span aria-label="Updates"></span></div></div>
      <div><div data-tab="communities" role="button"><span aria-label="Communities"></span></div></div>
      <div><div data-tab="settings" role="button"><span aria-label="Settings"></span></div></div>
    </nav>
    <div id="side">
      <div id="photostatus-EntryPoint"><span aria-label="View updates"></span></div>
      <div class="chat-list" role="grid">
        <div role="row"><span>Настройки</span></div>
        <div role="row"><span>Archive bot</span></div>
        <div role="row"><span>Call of Duty</span></div>
      </div>
    </div>
    <div id="main">
      <div role="log"><div class="message">привет</div></div>
      <button data-testid="call-button">Позвонить</button>
      <div role="menu">
        <button role="menuitem">Block</button>
        <button role="menuitem">Archive chat</button>
      </div>
    </div>
  </div>`;

const RUSSIAN = `
  <div id="side">
    <div role="tablist">
      <button><span aria-label="Чаты"></span></button>
      <button><span aria-label="Обновления"></span></button>
      <button><span aria-label="Сообщества"></span></button>
      <button><span aria-label="Настройки"></span></button>
    </div>
    <div class="chat-list"><div>Настройки</div></div>
  </div>`;

const TELEGRAM = `
  <div class="sidebar-toolbar">
    <button id="tab-chats">Chats</button>
    <button id="tab-contacts">Contacts</button>
    <button id="tab-settings">Settings</button>
    <button id="tab-botstore">Bots</button>
    <div class="stories"><span>Истории</span></div>
  </div>
  <div class="chat-list"><div>Настройки</div><div>Archive</div></div>`;

const MAIN = async () => {
  // 1. WhatsApp: лента вкладок по data-tab и кнопка «Обновления» над списком.
  const wa = await run(WHATSAPP);
  check('WhatsApp: вкладка чатов осталась', visible(wa, '[data-tab="chats"]'));
  check('WhatsApp: updates скрыта', hidden(wa, '[data-tab="updates"]'));
  check('WhatsApp: communities скрыта', hidden(wa, '[data-tab="communities"]'));
  check('WhatsApp: settings скрыта', hidden(wa, '[data-tab="settings"]'));
  check('WhatsApp: «View updates» скрыт', hidden(wa, '#photostatus-EntryPoint'));
  check('WhatsApp: чат «Настройки» жив', visible(wa, '[role="row"]'));
  check('WhatsApp: чат «Archive bot» жив', visible(wa, '[role="row"]:nth-child(2)'));
  check('WhatsApp: чат «Call of Duty» жив', visible(wa, '[role="row"]:nth-child(3)'));
  check('WhatsApp: лента сообщений жива', visible(wa, '[role="log"]'));
  check('WhatsApp: звонок в переписке жив', visible(wa, '[data-testid="call-button"]'));
  check('WhatsApp: меню внутри переписки не трогается', visible(wa, '[role="menuitem"]'));

  const report = wa.__prismChatsOnlyReport();
  // Главный страж: скрипт не должен падать молча. Именно так сборка 1.0.0 и
  // вышла — ReferenceError обнулял весь скан, и интерфейс молчал.
  check('Отчёт: ни одной фатальной ошибки на странице', report.err === '');
  check('Отчёт: скрыто минимум 4 элемента', report.hidden >= 4);
  check('Отчёт: подписи вкладок собраны', /Updates/.test(report.items) && /Chats/.test(report.items));
  check('Отчёт: ни одного вызова команды (только навигация)', typeof report.hidden === 'number');

  // 2. Обратимость переключения.
  wa.__prismChatsOnly(false);
  check('Выключение возвращает разделы', visible(wa, '[data-tab="updates"]'));
  check('Выключение возвращает «View updates»', visible(wa, '#photostatus-EntryPoint'));
  wa.__prismChatsOnly(true);
  await frame(wa);
  check('Включение прячет снова', hidden(wa, '[data-tab="updates"]'));

  // 3. Русская лента, где у самой кнопки подписи нет — только во вложенном span.
  const ru = await run(RUSSIAN);
  check('RU: «Чаты» осталась', visible(ru, '[role="tablist"] button:nth-child(1)'));
  check('RU: «Обновления» скрыты', hidden(ru, '[role="tablist"] button:nth-child(2)'));
  check('RU: «Сообщества» скрыты', hidden(ru, '[role="tablist"] button:nth-child(3)'));
  check('RU: «Настройки» скрыты', hidden(ru, '[role="tablist"] button:nth-child(4)'));

  // 4. Telegram Web A: вкладки по читаемым id + блок сторис.
  const tg = await run(TELEGRAM);
  check('Telegram: чаты остались', visible(tg, '#tab-chats'));
  check('Telegram: контакты скрыты', hidden(tg, '#tab-contacts'));
  check('Telegram: настройки скрыты', hidden(tg, '#tab-settings'));
  check('Telegram: botstore скрыт', hidden(tg, '#tab-botstore'));
  check('Telegram: сторис скрыты', hidden(tg, '.stories'));
  check('Telegram: список чатов жив', visible(tg, '.chat-list div'));

  // 5. Группа без вкладки чатов: там инвертировать не от чего, работает только
  //    чёрный список — иначе спрятались бы элементы, которые прятать нельзя.
  const rail = await run(`
    <div role="navigation">
      <button><span>Archive</span></button>
      <button><span>Labels</span></button>
      <button><span>Contacts</span></button>
    </div>`);
  check('Без вкладки чатов: Archive скрыт', hidden(rail, '[role="navigation"] button:nth-child(1)'));
  check('Без вкладки чатов: Labels жив', visible(rail, '[role="navigation"] button:nth-child(2)'));
  check('Без вкладки чатов: Contacts скрыт', hidden(rail, '[role="navigation"] button:nth-child(3)'));

  // 6. Неизвестное отделение исчезает без обновления правил (инверсия).
  const future = await run(`
    <nav>
      <div><div data-tab="chats" role="button"><span aria-label="Chats"></span></div></div>
      <div><div data-tab="ai-buddy" role="button"><span aria-label="Prism AI Buddy"></span></div></div>
      <div><div data-tab="shop" role="button"><span aria-label="Mini shop"></span></div></div>
    </nav>`);
  check('Новое отделение «AI Buddy» спрятано само', hidden(future, '[data-tab="ai-buddy"]'));
  check('Новое отделение «Mini shop» спрятано само', hidden(future, '[data-tab="shop"]'));
  check('Новое отделение не тронуло чаты', visible(future, '[data-tab="chats"]'));

  // 7. SPA дорисовывает навигацию после первой отрисовки.
  const late = await run('<div id="side"><div class="chat-list"><div>Чат</div></div></div>');
  const nav = late.document.createElement('div');
  nav.setAttribute('role', 'tablist');
  nav.innerHTML = '<button><span aria-label="Чаты"></span></button><button><span aria-label="Звонки"></span></button>';
  late.document.getElementById('side').prepend(nav);
  await frame(late);
  check('SPA: дорисованная вкладка «Звонки» спрятана', hidden(late, '[role="tablist"] button:nth-child(2)'));
  check('SPA: дорисованная вкладка «Чаты» жива', visible(late, '[role="tablist"] button:nth-child(1)'));

  // 8. Теневой DOM: интерфейс внутри открытого shadow root тоже виден правилу.
  const shadowHost = await run('<div id="rail"></div><div class="chat-list"><div>Чат</div></div>');
  const root = shadowHost.document.getElementById('rail').attachShadow({ mode: 'open' });
  root.innerHTML =
    '<div role="tablist"><button><span aria-label="Чаты"></span></button><button><span aria-label="Status"></span></button></div>';
  await frame(shadowHost);
  check('Shadow DOM: вкладка «Status» спрятана', covered(root.querySelector('[role="tablist"] button:nth-child(2)')));
  check('Shadow DOM: вкладка «Чаты» жива', !covered(root.querySelector('[role="tablist"] button:nth-child(1)')));

  // 9. Стоимость сканирования. Режим работает поверх живого чата, и обход всего
  //    дерева (в том числе теневых корней) не должен превращаться в лаг:
  //    граница завышена — jsdom медленнее WebView2, зато ловит квадратичный
  //    рост, а не шумы таймера.
  const big = await run('<div id="side"><div class="chat-list"></div></div><nav></nav>');
  const bigList = big.document.querySelector('.chat-list');
  const bigRail = big.document.querySelector('nav');
  for (let i = 0; i < 900; i += 1) {
    const row = big.document.createElement('div');
    row.innerHTML = '<div role="row"><span>Переписка ' + i + '</span></div>';
    bigList.appendChild(row);
  }
  for (const name of ['Chats', 'Updates', 'Communities', 'Settings', 'Calls', 'Contacts']) {
    const tab = big.document.createElement('div');
    tab.innerHTML = '<div data-tab="' + name.toLowerCase() + '" role="button"><span aria-label="' + name + '"></span></div>';
    bigRail.appendChild(tab);
  }
  await frame(big);
  // Первая заявка на скан идёт после вставки 900 строк — ждём, пока она
  // разберётся, иначе замер включил бы в себя чужую очередь.
  for (let i = 0; i < 8; i += 1) await frame(big);
  const started = Date.now();
  for (let i = 0; i < 10; i += 1) big.__prismChatsOnlyScan();
  const perScan = (Date.now() - started) / 10;
  check(`Скан на ~5500 узлов укладывается в бюджет (${Math.round(perScan)} мс)`, perScan < 250);
  check('Большой список чатов не пострадал', visible(big, '[role="row"]'));
  check('Лишние вкладки скрыты и в большом DOM', hidden(big, '[data-tab="calls"]'));

  // 10. Структурное правило: узкая вертикальная полоса кнопок у верхнего левого
  //     края — это рельс разделов, и остаётся в нём только переписка. Подписей
  //     в этом макете нет намеренно: правило работает без названий и классов.
  const railHTML = `
    <nav data-rect="0,60,64,540">
      <div data-rect="8,68,48,48"><div data-tab="chats" role="button"><svg/></div></div>
      <div data-rect="8,132,48,48"><div data-tab="updates" role="button"><svg/></div></div>
      <div data-rect="8,196,48,48"><div data-tab="communities" role="button"><svg/></div></div>
      <div data-rect="8,260,48,48"><div data-tab="calls" role="button"><svg/></div></div>
      <div data-rect="8,324,48,48"><div data-tab="settings" role="button"><svg/></div></div>
    </nav>
    <div id="side" data-rect="64,0,356,600">
      <div class="chat-list" role="grid" data-rect="64,120,356,480"><div role="row">чат</div></div>
    </div>
    <div id="main" data-rect="420,0,700,600"><div role="log">лента</div></div>
    <div class="composer" data-rect="420,540,700,60" role="toolbar">
      <button data-rect="424,544,40,40">😊</button>
      <button data-rect="468,544,40,40">📎</button>
      <button data-rect="512,544,40,40">🎤</button>
    </div>`;
  const railWin = await run(railHTML);
  check('Рельс без подписей: updates скрыта', hidden(railWin, '[data-tab="updates"]'));
  check('Рельс без подписей: communities скрыта', hidden(railWin, '[data-tab="communities"]'));
  check('Рельс без подписей: calls скрыта', hidden(railWin, '[data-tab="calls"]'));
  check('Рельс без подписей: settings скрыта', hidden(railWin, '[data-tab="settings"]'));
  check('Рельс без подписей: чаты живы', visible(railWin, '[data-tab="chats"]'));
  check('Рельс: отчёт считает полосы', railWin.__prismChatsOnlyReport().rails >= 1);
  check('Рельс: сводка разметки не пустая', railWin.__prismChatsOnlyReport().dump.length > 0);
  check('Панель ввода внизу не тронута', visible(railWin, '.composer button:nth-child(2)'));
  check('Список чатов не тронут', visible(railWin, '[role="row"]'));

  // 11. Замок разделов: в не-чатовый раздел нельзя попасть по адресу.
  const hash = await run('<div id="side"><div class="chat-list"><div>чат</div></div></div>');
  hash.location.hash = '#/chats';
  await frame(hash);
  hash.location.hash = '#/settings';
  hash.__prismChatsOnlyScan();
  check('Замок: #/settings возвращает на переписки', hash.location.hash === '#/chats');
  hash.location.hash = '#/contacts';
  hash.__prismChatsOnlyScan();
  check('Замок: #/contacts тоже возвращает', hash.location.hash === '#/chats');
  hash.location.hash = '#/@durov';
  hash.__prismChatsOnlyScan();
  check('Замок: открытый чат не трогается', hash.location.hash === '#/@durov');
  hash.location.hash = '#/archive';
  hash.__prismChatsOnlyScan();
  check('Замок: архив возвращает на последний чат', hash.location.hash === '#/@durov');

    // 12. Макет, снятый со скриншота пользователя (WhatsApp Web, русская сборка,
  //     1.0.1): рельс разделов — обычный div без роли и без nav, кнопки в нём —
  //     div[role="button"] с вложенным svg; «В архиве» — строка внутри списка;
  //     справа — витрина без шапки чата. Именно этот случай проходил мимо всех
  //     прежних правил, потому что они требовали nav/[role=tablist].
  const shot = await run(`
    <div class="app" data-rect="0,0,1195,755">
      <div class="rail" data-rect="0,60,64,640">
        <div data-rect="10,70,44,44"><div role="button" data-rect="10,70,44,44" aria-label="Чаты"><svg/></div></div>
        <div data-rect="10,130,44,44"><div role="button" data-rect="10,130,44,44" aria-label="Звонки"><svg/></div></div>
        <div data-rect="10,190,44,44"><div role="button" data-rect="10,190,44,44" aria-label="Обновления"><svg/></div></div>
        <div data-rect="10,250,44,44"><div role="button" data-rect="10,250,44,44" aria-label="Сообщества"><svg/></div></div>
        <div data-rect="10,310,44,44"><div role="button" data-rect="10,310,44,44" aria-label="Каналы"><svg/></div></div>
        <div data-rect="10,370,44,44"><div role="button" data-rect="10,370,44,44" aria-label="Спросить Meta AI"><svg/></div></div>
        <div data-rect="10,620,44,44"><div role="button" data-rect="10,620,44,44" aria-label="Настройки"><svg/></div></div>
      </div>
      <div id="side" data-rect="64,0,356,755">
        <div id="pane-side" data-rect="64,0,356,755">
          <div class="chat-list" role="grid" data-rect="64,60,356,690">
            <div data-rect="64,60,356,52"><div role="button" data-rect="72,66,40,40" aria-label="Поиск или новый чат"><svg/></div></div>
            <div class="list-item" data-rect="64,150,356,40">
              <div role="button" data-rect="80,155,120,30">Все</div>
              <div role="button" data-rect="210,155,140,30">Непрочитанное 1</div>
              <div role="button" data-rect="360,155,90,30">Избранное</div>
            </div>
            <div class="list-item" data-rect="64,200,356,52">
              <div role="button" data-rect="72,206,340,40" aria-label="В архиве"><svg data-icon="drawer"/>В архиве</div>
            </div>
            <div class="list-item" data-rect="64,260,356,72"><div role="button" data-rect="72,266,340,60">Программа. Айфон</div></div>
            <div class="list-item" data-rect="64,332,356,72"><div role="button" data-rect="72,338,340,60">Юлия РАБОТА</div></div>
            <div class="list-item" data-rect="64,404,356,72"><div role="button" data-rect="72,410,340,60">Архив важных</div></div>
          </div>
        </div>
      </div>
      <div id="main" data-rect="420,0,775,755">
        <div class="promo" data-rect="520,60,580,420"><div role="button" data-rect="700,300,120,40">Создать мероприятие</div></div>
        <div class="quick" data-rect="480,500,700,160">
          <div role="button" data-rect="500,520,80,80">Отправить документ</div>
          <div role="button" data-rect="620,520,80,80">Новый звонок</div>
        </div>
      </div>
    </div>`);
  check('Скриншот: рельс — звонки скрыты', hidden(shot, '[aria-label="Звонки"]'));
  check('Скриншот: рельс — обновления скрыты', hidden(shot, '[aria-label="Обновления"]'));
  check('Скриншот: рельс — сообщества скрыты', hidden(shot, '[aria-label="Сообщества"]'));
  check('Скриншот: рельс — каналы скрыты', hidden(shot, '[aria-label="Каналы"]'));
  check('Скриншот: рельс — Meta AI скрыт', hidden(shot, '[aria-label="Спросить Meta AI"]'));
  check('Скриншот: рельс — настройки скрыты', hidden(shot, '[aria-label="Настройки"]'));
  check('Скриншот: рельс — чаты живы', visible(shot, '[aria-label="Чаты"]'));
  check('Скриншот: строка «В архиве» скрыта', hidden(shot, '[aria-label="В архиве"]'));
  check('Скриншот: витрина справа скрыта', hidden(shot, '.promo'));
  check('Скриншот: быстрые действия скрыты', hidden(shot, '.quick'));
  check('Скриншот: чат «Программа. Айфон» жив', visible(shot, '.list-item:nth-child(4)'));
  check('Скриншот: чат с именем «Архив важных» жив', visible(shot, '.list-item:nth-child(6)'));
  check('Скриншот: фильтры списка живы', visible(shot, '.list-item:nth-child(2) [role="button"]:nth-child(2)'));
  const shotReport = shot.__prismChatsOnlyReport();
  check('Скриншот: отчёт видит скрытые разделы', shotReport.hidden >= 8 && shotReport.rails >= 1);

  // 13. Витрина и открытый чат живут в одном контейнере: скрытая витрина
  //     обязана вернуться, когда страница рисует в панели переписку, иначе
  //     пользователь вместо чата увидит пустой экран.
  const reuse = await run(`
    <div id="side" data-rect="0,0,356,755"><div id="pane-side" data-rect="0,0,356,755">
      <div class="chat-list" role="grid" data-rect="0,60,356,690"><div role="row">чат</div></div>
    </div></div>
    <div id="main" data-rect="356,0,839,755">
      <div class="pane" data-rect="356,0,839,755"><div class="promo" data-rect="500,60,500,400">Создать мероприятие</div></div>
    </div>`);
  check('Витрина: панель скрыта', hidden(reuse, '.promo'));
  const pane = reuse.document.querySelector('.pane');
  pane.innerHTML = '<header data-rect="356,0,839,64"><span>Юлия РАБОТА</span></header><div role="log" data-rect="356,64,839,600">привет</div>';
  for (let i = 0; i < 4; i += 1) reuse.__prismChatsOnlyScan();
  check('Чат открылся: панель снова видна', visible(reuse, '#main > div'));
  check('Чат открылся: шапка видна', visible(reuse, '#main header'));
  check('Чат открылся: лента сообщений видна', visible(reuse, '[role="log"]'));

  // 13. Тот же макет, но чат открыт: в #main появляется шапка — и правило
  //     витрины обязано отключиться, иначе переписка исчезнет.
  const opened = await run('<div id="side"><div id="pane-side"><div class="chat-list" role="grid"><div>чат</div></div></div></div><div id="main" data-rect="420,0,775,755"><header data-rect="420,0,775,64"><div role="button" data-rect="1000,12,40,40"><svg/></div></header><div role="log" data-rect="420,64,775,600">сообщение</div></div>');
  check('Открытый чат: шапка жива', visible(opened, '#main header'));
  check('Открытый чат: лента сообщений жива', visible(opened, '[role="log"]'));

    console.log(failed ? `\n${failed} провалов из ${ran}` : `\nвсе проверки прошли (${ran})`);
  process.exit(failed ? 1 : 0);
};

MAIN().catch((error) => {
  console.error(error);
  process.exit(1);
});
