//! Описание встроенных мессенджеров и полезные нагрузки событий.
//!
//! Prism не является официальным клиентом WhatsApp или Telegram: это тонкая
//! нативная обёртка над WhatsApp Web и Telegram Web. Благодаря этому не нужно
//! устанавливать тяжёлые десктопные приложения, а сессии живут в профиле
//! WebView2 и переживают перезапуск Prism.

use serde::{Deserialize, Serialize};

/// Базовый User-Agent нативного Chrome для Windows.
///
/// WhatsApp Web проверяет браузер по User-Agent и отказывается работать в
/// неподдерживаемых клиентах, поэтому маскируем WebView2 под свежий Chrome.
pub const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
     (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Флаги Chromium для WebView2. Одинаковые для всех webview приложения —
/// включая окна просмотра: WebView2 создаёт браузерную среду по аргументам
/// первого вызова, и расхождение молча игнорируется остальными окнами.
///
/// Что и зачем:
/// * `CalculateNativeWinOcclusion` — без этого Chromium считает перекрытое или
///   скрытое окно невидимым, останавливает отрисовку и урезает таймеры, из-за
///   чего счётчики непрочитанного начинают опаздывать;
/// * `--disable-renderer-backgrounding`, `--disable-background-timer-throttling`,
///   `--disable-backgrounding-occluded-windows` — фоновый мессенджер остаётся
///   живым: сообщения и бейджи обновляются сразу, а не «когда вспомнят»;
/// * `--enable-gpu-rasterization`, `--ignore-gpu-blocklist`,
///   `--enable-accelerated-2d-canvas`, `--enable-zero-copy` — стекло композится
///   на GPU, интерфейс отзывчивее на слабом железе;
/// * `Translate` — balloons переводчика в окне приложения не нужны.
pub const PERF_ARGS: &str = concat!(
    "--disable-features=CalculateNativeWinOcclusion,Translate",
    " --disable-renderer-backgrounding",
    " --disable-background-timer-throttling",
    " --disable-backgrounding-occluded-windows",
    " --enable-gpu-rasterization",
    " --ignore-gpu-blocklist",
    " --enable-accelerated-2d-canvas",
    " --enable-zero-copy",
);

/// Описание одного сервиса.
pub struct Service {
    /// Стабильный идентификатор (он же label дочернего webview).
    pub id: &'static str,
    /// Человекочитаемое имя для интерфейса.
    pub name: &'static str,
    /// Стартовый URL.
    pub url: &'static str,
    /// User-Agent вебдвижка.
    pub user_agent: &'static str,
    /// Хосты, на которые разрешена навигация внутри приложения.
    ///
    /// Всё остальное открывается в системном браузере — так ссылки из чатов
    /// (статьи, t.me-страницы, сторонние сайты) не уводят пользователя из
    /// приложения и не ломают сессию.
    pub allowed_hosts: &'static [&'static str],
}

pub const WHATSAPP: Service = Service {
    id: "whatsapp",
    name: "WhatsApp",
    url: "https://web.whatsapp.com/",
    user_agent: USER_AGENT,
    allowed_hosts: &["web.whatsapp.com", "www.whatsapp.com", "whatsapp.com"],
};

pub const TELEGRAM: Service = Service {
    id: "telegram",
    name: "Telegram",
    url: "https://web.telegram.org/k/",
    user_agent: USER_AGENT,
    allowed_hosts: &[
        "web.telegram.org",
        "telegram.org",
        "www.telegram.org",
        "telegram.me",
        "t.me",
    ],
};

pub const SERVICES: &[Service] = &[WHATSAPP, TELEGRAM];

pub fn by_id(id: &str) -> Option<&'static Service> {
    SERVICES.iter().find(|service| service.id == id)
}

/// Достаёт счётчик непрочитанного из заголовка вкладки.
///
/// WhatsApp Web и Telegram Web при появлении новых сообщений приводят
/// заголовок к виду `"(3) WhatsApp"`, а при прочтении возвращают `"WhatsApp"`.
pub fn unread_from_title(title: &str) -> u32 {
    let title = title.trim();
    let Some(rest) = title.strip_prefix('(') else {
        return 0;
    };
    let Some(close) = rest.find(')') else {
        return 0;
    };
    if close == 0 || !rest[..close].bytes().all(|byte| byte.is_ascii_digit()) {
        return 0;
    }
    rest[..close].parse().unwrap_or(0)
}

/// JavaScript, который полностью очищает сессию выбранного сервиса:
/// локальные и сеансовые хранилища, IndexedDB (в нём WhatsApp хранит ключ
/// сессии) и cookie. После очистки страница перезагружается и снова
/// «Только чаты»: скрипт, который вырезает из страниц мессенджеров всё, кроме
/// переписок — статусы/обновления, звонки, сообщества, каналы, архив, контакты,
/// настройки, сторис и промо-плитки.
///
/// Почему JS, а не CSS-правило: разметка у WhatsApp и Telegram переименовывается
/// от релиза к релизу (классы вида `x1n8o6lx`), а подписи кнопок навигации живут
/// в `aria-label`/`title` и в тексте — это единственное, за что можно держаться.
/// Поэтому режем по меткам внутри навигационных контейнеров, а не по классам:
/// глобальный селектор вида `[data-icon*="status"]` вырезал бы и галочки
/// прочтения сообщений, они называются `status-dblcheck`.
///
/// Скрипт идемпотентен и включается/выключается на лету:
/// `window.__prismChatsOnly(false)` возвращает скрытое обратно без перезагрузки.
pub const CHATS_ONLY_JS: &str = r###"
(() => {
  if (window.__prismChatsOnlyInstalled) return;
  window.__prismChatsOnlyInstalled = true;

  // ---------------- правила ----------------

  // Вкладка чатов — единственное, что в навигации обязано остаться.
  const CHATS_RE = /^(chats?|all|all chats|unread|favorites|chat list|чаты|все|все чаты|непрочитанные|избранное|переписки)$/i;

  // Запасной чёрный список: для групп, где вкладка чатов не нашлась (тогда
  // инвертировать правило не от чего).
  const BLOCK_RE = new RegExp(
    '(^|[^a-zа-я])(' + [
      'статус', 'статусы', 'обновления', 'сообщество', 'сообщества', 'канал', 'каналы',
      'звонки', 'звонок', 'архив', 'контакты', 'настройки', 'премиум', 'участники',
      'bot', 'bots', 'status', 'statuses', 'updates', 'communities', 'community',
      'channels', 'channel', 'calls', 'call', 'archive', 'archived', 'contacts',
      'settings', 'premium', 'members', 'story', 'stories', 'stars',
    ].join('|') + ')($|[^a-zа-я])',
    'i',
  );

  // Префиксы навигационных иконок. `comment` тут нет намеренно: этой иконкой
  // WhatsApp помечает и вкладку чатов.
  const ICONS = ['status', 'updates', 'community', 'communities', 'channel', 'channels',
    'call', 'phon', 'stori', 'settings', 'contact', 'archive', 'premium', 'star', 'bots', 'users'];

  // Группы навигации: лента вкладок WhatsApp (`data-tab`) и явные навигационные
  // контейнеры (Telegram Web A, `role=tablist`).
  const GROUPS = [
    '[role="tablist"]',
    '[role="navigation"]',
    'nav',
    '[aria-label*="navigation" i]',
    '[class*="sidebar-toolbar" i]',
  ];
  const GROUP_ITEMS = ':scope > div, :scope > button, :scope > a, :scope > [role="button"], :scope > [role="tab"]';

  // Список чатов и лента сообщений — запретная зона: их не трогаем ни при
  // каком правиле.
  // Чат может называться «Настройки», «Archive bot» или «Call of Duty», и скан
  // по левой панели WhatsApp (это #side вместе со списком) вырезал бы его.
  const CHAT_AREA = ['#pane-side', '#pane-list', '#main', '[aria-label="Chat list" i]',
    '[role="grid"]', '[role="log"]', '.chat-list', '[class*="chat-list" i]',
    '[class*="message-list" i]', '[class*="messages" i]'];

  // Селекторы, не зависящие от языка интерфейса: у Telegram имена классов и id
  // читаемые (сторис, вкладки панели).
  const STATIC = [
    // Telegram Web: читаемые id вкладок и сторис.
    '[class*="stories" i]', '[data-story-menu]', '[aria-label*="story" i]',
    '[aria-label*="stories" i]', '[aria-label*="стори" i]', '[aria-label*="истори" i]',
    '#tab-contacts', '#tab-settings', '#tab-premium', '#tab-stars', '#tab-members',
    '#tab-botstore', '#tab-archive', '#tab-archived',
    // WhatsApp: data-tab и data-testid не зависят от языка интерфейса.
    // «chats»/«profile» здесь нет намеренно — это и есть переписка.
    '[data-tab="contacts"]', '[data-tab="settings"]', '[data-tab="archive"]',
    '[data-tab="premium"]', '[data-tab="updates"]', '[data-tab="status"]',
    '[data-tab="communities"]', '[data-tab="channels"]', '[data-tab="notifications"]',
    '[data-tab="bots"]', '[data-testid*="status" i]', '[data-testid*="update" i]',
    '[data-testid*="communit" i]', '[data-testid*="call" i]', '[data-testid*="channel" i]',
    '#photostatus-EntryPoint',
  ];

  let enabled = true;
  // Любая ошибка внутри прохода превращается в текст отчёта: сборка 1.0.0
  // молчала именно потому, что ReferenceError в scan() никто не ловил, а режим не
  // прятал ничего, а отличить «не сработало» от «не загрузилось» было нечем.
  let fatal = '';
  const fail = (e) => {
    fatal = String((e && e.message) || e).slice(0, 120);
  };
  const hidden = [];
  // Витрина правой панели убирается целиком, но её контейнер тот же, в который
  // страница потом рисует открытую переписку. Поэтому эти элементы помечены
  // отдельно и возвращаются на место, как только в панели появляются признаки
  // живого чата: иначе скрытая витрина означала бы пустой экран вместо чата.
  const emptyHidden = [];
  const seenGroups = [];

  // Подпись ищем широко: у свёрнутой ленты WhatsApp в самой кнопке текста нет,
  // доступное имя лежит во вложенном span с aria-label.
  // Подписей у одной кнопки обычно несколько (aria-label, title, текст внутри,
    // data-tab), и правила проверяют каждую отдельно: склеенная строка вида
    // «Chats chats» не проходит проверку с якорями ^...$, а именно так и
    // выглядела вкладка чатов в реальной разметке WhatsApp.
  const partsOf = (node) => {
    if (!node || node.nodeType !== 1) return [];
    // data-tab участвует в подписи: его значения («chats», «updates») не
    // переводятся, поэтому правило узнаёт вкладку чатов даже при русском
    // интерфейсе и наоборот.
    const parts = new Set();
    const add = (value) => {
      const text = String(value || '').replace(/\s+/g, ' ').trim();
      if (text) parts.add(text);
    };
    add(node.getAttribute('aria-label'));
    add(node.getAttribute('title'));
    add(node.getAttribute('data-tab'));
    for (const child of node.querySelectorAll('[aria-label], [title], [data-tab]')) {
      add(child.getAttribute('aria-label'));
      add(child.getAttribute('title'));
      add(child.getAttribute('data-tab'));
    }
    add(node.textContent);
    return Array.from(parts);
  };

  const label = (node) => partsOf(node).join(' ').slice(0, 140);
  const anyPart = (node, re) => partsOf(node).some((value) => re.test(value));

  const iconHit = (node) => {
    for (const icon of node.querySelectorAll('[data-icon]')) {
      const name = (icon.getAttribute('data-icon') || '').toLowerCase();
      if (ICONS.some((part) => name.startsWith(part))) return true;
    }
    return false;
  };

  // closest() останавливается на границе shadow root, поэтому защитная зона
  // проверяется ещё и по цепочке теневых хозяев — иначе список бесед внутри
  // компонента оказался бы без защиты.
  const CHAT_SEL = CHAT_AREA.join(',');
  const inChatArea = (node) => {
    try {
      if (node.closest && node.closest(CHAT_SEL)) return true;
      let current = node;
      for (let hops = 0; hops < 60 && current; hops += 1) {
        const host = current.getRootNode && current.getRootNode().host;
        if (!host) break;
        try {
          if (host.closest(CHAT_SEL)) return true;
        } catch (e) {
          /* селектор не поддержан — идём выше */
        }
        current = host;
      }
    } catch (e) {
      return false;
    }
    return false;
  };

  // Поиск по всему дереву, включая открытые shadow root: и WhatsApp, и Telegram
  // постепенно уводят части интерфейса в компоненты, куда querySelectorAll от
  // document не заходит. Список корней считается один раз за проход и живёт до
  // ближайшего изменения DOM — иначе обход дерева на каждый селектор стоил бы
  // кадры, которых мы как раз и избегаем.

  // Заявка на пересканирование: мутаций бывает десятки за кадр, а rules-движок
  // должен работать один раз на кадр. Объявлена до roots() — наблюдатели теней
  // ссылаются на неё, а const-стрелка всплывает только как имя.
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      try {
        scan();
      } catch (e) {
        fail(e);
      }
    });
  };

  let shadowRoots = null;
  let rootsAt = 0;
  const watched = new WeakSet();
  const roots = () => {
    // Теневые мутации наружный наблюдатель не видит: компонент, поднявшийся
    // позже, не породил бы ни одной заявки на сканирование. Поэтому каждый
    // найденный корень получает своего наблюдателя, а у кэша есть срок жизни.
    if (shadowRoots && Date.now() - rootsAt < 250) return shadowRoots;
    const found = [document];
    let budget = 20000;
    const walk = (scope) => {
      let all;
      try {
        all = scope.querySelectorAll('*');
      } catch (e) {
        return;
      }
      for (const el of all) {
        if (budget-- <= 0) return;
        const root = el.shadowRoot;
        if (root) {
          found.push(root);
          if (!watched.has(root)) {
            watched.add(root);
            try {
              new MutationObserver(() => schedule()).observe(root, { childList: true, subtree: true });
            } catch (e) {
              /* закрытая тень — наблюдаем через общий срок жизни кэша */
            }
          }
          walk(root);
        }
      }
    };
    walk(document);
    shadowRoots = found;
    rootsAt = Date.now();
    return found;
  };
  const collect = (selector) => {
    const out = [];
    for (const scope of roots()) {
      try {
        for (const node of scope.querySelectorAll(selector)) out.push(node);
      } catch (e) {
        /* синтаксис, который эта версия разметки не понимает, просто пропускаем */
      }
    }
    return out;
  };

  // Перехват attachShadow: инициализирующий скрипт ставится раньше скриптов
  // страницы, поэтому удаётся увидеть само рождение теневого корня и
  // пересобрать список корней в следующем кадре, не дожидаясь пульса.
  if (typeof Element !== 'undefined' && Element.prototype.attachShadow && !Element.prototype.__prismShadowHook) {
    const native = Element.prototype.attachShadow;
    Element.prototype.__prismShadowHook = true;
    Element.prototype.attachShadow = function (init) {
      const root = native.call(this, init);
      shadowRoots = null;
      try {
        schedule();
      } catch (e) {
        /* страница сломала планировщик — подстрахует пульс */
      }
      return root;
    };
  }

  const hide = (node) => {
    if (!node || node.nodeType !== 1) return;
    if (node.style.getPropertyValue('display') === 'none') return;
    node.setAttribute('data-prism-hidden', '1');
    node.style.setProperty('display', 'none', 'important');
    hidden.push(node);
  };

  const unhide = (node) => {
    if (!node || node.nodeType !== 1) return;
    node.style.removeProperty('display');
    node.removeAttribute('data-prism-hidden');
    const at = hidden.indexOf(node);
    if (at >= 0) hidden.splice(at, 1);
  };

  const restore = () => {
    emptyHidden.length = 0;
    rails.length = 0;
    while (hidden.length) {
      const node = hidden.pop();
      node.style.removeProperty('display');
      node.removeAttribute('data-prism-hidden');
    }
    seenGroups.length = 0;
  };

  // Обёртка строки навигации: режем её, а не внутреннюю кнопку, иначе остаётся
  // пустой отступ, по которому всё равно можно промахнуться кликом.
  const rowOf = (item) => {
    const row = item.closest('[data-tab]') || item;
    return row && row !== document.body ? row : item;
  };

  const collectGroups = () => {
    const groups = [];
    // 1. Соседи по родителю, помеченные data-tab: так выглядит лента вкладок.
    const byParent = new Map();
    for (const node of collect('[data-tab]')) {
      if (inChatArea(node)) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(node);
    }
    for (const items of byParent.values()) if (items.length > 1) groups.push(items);

    // 2. Явные навигационные контейнеры.
    for (const root of collect(GROUPS.join(','))) {
      if (inChatArea(root)) continue;
      const items = Array.from(root.querySelectorAll(GROUP_ITEMS)).filter((item) => {
        // Берём только верхний уровень вложенности кнопок.
        return item.matches('[role="button"], [role="tab"], button, a') || !!item.querySelector('[role="button"], [role="tab"], button, a');
      });
      if (items.length > 1) groups.push(items);
    }
    return groups;
  };

  // ---------------- структура вместо названий ----------------
  //
  // Подписи вкладок — последняя опора, на которую можно положиться: интерфейс
  // локализуют, переименовывают и перекрашивают каждый релиз. Поэтому ниже
  // идёт правило, которое вообще не смотрит на текст: полоса навигации — это
  // узкая вертикальная колоночка кнопок у верхнего края окна (новый рельс
  // WhatsApp) или низкая горизонтальная строка вверху сайдбара (вкладки
  // Telegram K). Внутри такой полосы остаётся одна кнопка — чаты.

  const rectOf = (node) => {
    try {
      return node.getBoundingClientRect();
    } catch (e) {
      return null;
    }
  };

  const sizeOf = (node) => {
    const rect = rectOf(node);
    const width = (rect && rect.width) || node.clientWidth || 0;
    const height = (rect && rect.height) || node.clientHeight || 0;
    const top = (rect && rect.top) || 0;
    const left = (rect && rect.left) || 0;
    return { width, height, top, left };
  };

  // Полосы, которые навигацией не являются ни при какой геометрии.
  const NOT_NAV = '[role="menu"], [role="dialog"], [role="listbox"], [role="tree"], [role="toolbar"], [aria-modal="true"], [class*="composer" i], [class*="emoji" i], [class*="picker" i], [class*="dropdown" i]';

  const isStrip = (box, items) => {
    // Нулевой размер значит, что элемент не разложен (скрыт, ещё не вставлен в
    // поток) — судить о геометрии не по чему, и правило само себя выключает.
    if (box.width <= 0 || box.height <= 0) return false;
    if (items.length < 2 || items.length > 8) return false;
    const first = sizeOf(items[0]);
    // Кнопки навигации — маленькие и примерно квадратные.
    if (first.height > 72 || first.width > 96) return false;
    const vertical = box.width <= 100 && box.height >= first.height * items.length * 0.7;
    const horizontal = box.height <= 72 && box.width >= first.width * items.length * 0.7;
    if (!vertical && !horizontal) return false;
    // Полоса навигации живёт у верхнего края: композер сообщений и панели
    // инструментов ввода — внизу, их правило не касается.
    return box.top <= 160 && box.left <= 160;
  };

  const stripItems = (node) => {
    try {
      return Array.from(node.querySelectorAll(GROUP_ITEMS)).filter((item) => {
        if (item.matches('[role="menuitem"], [role="checkbox"], [role="switch"]')) return false;
        return !!item.querySelector('svg, i, [data-icon], img, [role="img"]') || !!item.getAttribute('data-tab');
      });
    } catch (e) {
      return [];
    }
  };

  // Кандидаты в полосы переключателя разделов. Требовать от контейнера тег
  // `nav` или роль `tablist` нельзя: рельс WhatsApp — это обычный div с
  // вложенными div[role="button"], и проверка по типу контейнера его не видела.
  // Поэтому контейнеры собираем снизу вверх — от самих кнопок — и решаем
  // геометрия.
  const BUTTONS = '[role="button"], [role="tab"], button, a';
  const railCandidates = (buttons) => {
    const seen = new Set();
    const out = [];
    for (const node of buttons) {
      if (inChatArea(node)) continue;
      // Полоса разделов прижата к левому краю: за его пределами — не кандидат.
      // Размер самой кнопки не проверяем: у скрытого или ещё не разложенного
      // элемента он нулевой, а решение принимает геометрия контейнера.
      if (sizeOf(node).left > 96) continue;
      // Полоса может быть отделена от кнопки своей обёрткой (в WhatsApp у
      // каждой кнопки — div 44x44), поэтому поднимаемся на два уровня.
      let parent = node.parentElement;
      for (let level = 0; level < 2 && parent; level += 1) {
        if (!seen.has(parent)) {
          seen.add(parent);
          out.push(parent);
        }
        parent = parent.parentElement;
      }
    }
    return out;
  };

  const rails = [];
  const stripRule = (buttons) => {
    let count = 0;
    for (const node of railCandidates(buttons)) {
      if (inChatArea(node)) continue;
      try {
        if (node.closest(NOT_NAV)) continue;
      } catch (e) {
        continue;
      }
      const items = Array.from(node.children).filter((child) => {
        if (child.nodeType !== 1) return false;
        const box = sizeOf(child);
        return box.width > 0 && box.height > 0 && box.height <= 96 && box.width <= 96;
      });
      if (items.length < 2 || items.length > 9) continue;
      const box = sizeOf(node);
      const vertical = box.width <= 110 && box.height >= 160;
      const horizontal = box.height <= 88 && box.width >= 160 && box.top <= 160;
      if (!vertical && !horizontal) continue;
      const rows = items.map((item) => ({ row: rowOf(item), text: label(item), isChats: anyPart(item, CHATS_RE) || anyPart(rowOf(item), CHATS_RE) }));
      const chats = rows.filter((entry) => entry.isChats);
      // Есть подпись чатов — оставляем её; нет — оставляем первую кнопку: и в
      // рельсе WhatsApp, и в строке вкладок Telegram переписки стоят первыми.
      const keep = new Set((chats.length > 0 ? chats : [rows[0]]).map((entry) => entry.row));
      for (const entry of rows) {
        if (keep.has(entry.row)) continue;
        hide(entry.row);
        rails.push(entry.text || '·');
        count += 1;
      }
    }
    return count;
  };

  // Правая панель без открытой переписки — это витрина: «Делитесь
  // мероприятиями», «Спросить Meta AI», «Новый звонок». Признак витрины
  // структурный и не зависит ни от классов, ни от подписей: у настоящего
  // чата в панели есть шапка. Нет шапки — показывать там нечего.
  const LIVE = 'header, [role="log"], [contenteditable="true"], [role="textbox"], [class*="copyable-text" i], [class*="chat-list" i]';
  const emptyRule = () => {
    let main = null;
    for (const scope of roots()) {
      try {
        const found = scope.querySelector('#main');
        if (found) {
          main = found;
          break;
        }
      } catch (e) {
        /* корень без #main */
      }
    }
    if (!main) {
      while (emptyHidden.length) unhide(emptyHidden.pop());
      return 0;
    }
    let live = true;
    try {
      // Признаки живой переписки. Одно только `header` не годится: в момент
      // перехода между чатами шапка ещё не смонтирована, а лента уже есть.
      live = !!main.querySelector(LIVE);
    } catch (e) {
      live = true;
    }
    if (live) {
      // Чат открыт — возвращаем панель: то, что секунду назад было витриной,
      // теперь и есть переписка.
      while (emptyHidden.length) unhide(emptyHidden.pop());
      return 0;
    }
    let count = 0;
    for (const child of Array.from(main.children)) {
      if (child.nodeType !== 1) continue;
      if (child.style.getPropertyValue('display') === 'none') continue;
      hide(child);
      emptyHidden.push(child);
      count += 1;
    }
    return count;
  };

  // Строка «В архиве» живёт внутри списка чатов, то есть в запретной зоне, и
  // общим правилом не убирается намеренно. Здесь исключение: строка ищется по
  // точной подписи, а не по подстроке, — чат с названием «Архив» мог бы
  // пострадать, а «В архиве» — это всегда ссылка на раздел.
  const ARCHIVE_RE = /^(в архиве|archived|archive|архив)$/i;
  const archiveRule = (buttons) => {
    let count = 0;
    for (const node of buttons) {
      // Дешёвые проверки — до дорогих: список чатов содержит сотни кнопок, и
      // собирать подписи каждой было бы расточительством на каждый кадр.
      const box = sizeOf(node);
      if (box.left > 420 || box.top > 800 || box.height > 56) continue;
      if (node.children.length > 6) continue;
      const text = node.textContent || '';
      if (text.length > 24) continue;
      if (!partsOf(node).some((value) => value.length <= 24 && ARCHIVE_RE.test(value))) continue;
      hide(rowOf(node));
      count += 1;
    }
    return count;
  };

  // ---------------- замок разделов ----------------
  //
  // Даже если прятать нечего (разметка оказалась другой), в раздел нельзя
  // войти: адресная строка страницы — факт, который не зависит ни от классов, ни
  // от подписей. Telegram K переключает разделы хешем, поэтому уводим хеш
  // обратно, как только он указывает не на переписку.
  const DENY_HASH = /^(settings|setting|contacts|contact|archive|saved|stories|story|premium|botstore|bots|members|profile|calls|call|stickers|wallpaper|folders)$/i;
  let lastChatHash = '';
  const lockHash = () => {
    let hash = '';
    try {
      hash = window.location.hash || '';
    } catch (e) {
      return false;
    }
    const first = hash.replace(/^#\/?/, '').split(/[/?#&]/)[0] || '';
    if (first && DENY_HASH.test(first)) {
      try {
        window.location.hash = lastChatHash || '#/chats';
      } catch (e) {
        /* страница закрыла hash — тогда раздел хотя бы не спрятан */
      }
      return true;
    }
    if (hash) lastChatHash = hash;
    return false;
  };

  const scan = () => {
    if (!enabled) return 0;
    seenGroups.length = 0;

    for (const selector of STATIC) {
      for (const node of collect(selector)) {
        if (!inChatArea(node)) hide(rowOf(node));
      }
    }

    lockHash();
    const buttons = collect(BUTTONS);
    stripRule(buttons);
    emptyRule();
    archiveRule(buttons);

    for (const items of collectGroups()) {
      const named = items.map((item) => {
        const row = rowOf(item);
        return { item, row, text: label(row), isChats: anyPart(row, CHATS_RE) };
      });
      const chats = named.filter((entry) => entry.isChats);

      // Инверсия: если в группе есть вкладка чатов, оставляем только её — любое
      // новое отделение (каналы, статусы, AI, что придумают дальше) исчезнет
      // само, без ожидания обновления правил.
      if (chats.length > 0) {
        for (const entry of named) {
          if (!entry.isChats) { hide(entry.row); seenGroups.push(entry.text || '·'); }
        }
      } else {
        for (const entry of named) {
          if (anyPart(entry.row, BLOCK_RE) || iconHit(entry.row)) {
            hide(entry.row);
            seenGroups.push(entry.text || '·');
          }
        }
      }
    }
    return hidden.length;
  };

  // Клик по скрытому элементу всё же возможен: меню, которое отрисовалось позже,
  // или горячая клавиша страницы. Глушим в фазе захвата.
  document.addEventListener('click', (event) => {
    if (!enabled) return;
    let node = event.target;
    for (let depth = 0; node && node !== document.body && depth < 8; depth += 1) {
      if (node.getAttribute && node.getAttribute('data-prism-hidden') === '1') {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      node = node.parentElement;
    }
  }, true);

  const start = () => {
    try {
      scan();
    } catch (e) {
      fail(e);
    }
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    // Пересборка по завершении загрузки: тяжёлые вкладки дорисовываются после
    // DOMContentLoaded, а наблюдатель ловит не всё: он слушает только смену
    // детей, но не атрибуты, и не видит теневые деревья до тех пор, пока не
    // узнает об их существовании.
    window.addEventListener('load', schedule);
    window.addEventListener('hashchange', schedule);
    // Редкий пульс закрываетоставшиеся случаи. Один проход на 4 секунды дешевле,
    // чем раздел, который пользователь видит как «не сработало».
    setInterval(() => {
      shadowRoots = null;
      schedule();
    }, 4000);
  };

  const report = () => {
    const items = [];
    for (const node of collect('[data-tab], [role="tab"]')) {
      if (inChatArea(node)) continue;
      const text = label(node);
      if (!text) continue;
      items.push(text.slice(0, 40) + (node.getAttribute('data-prism-hidden') === '1' ? '·x' : ''));
      if (items.length >= 14) break;
    }
    const dump = [];
    for (const node of collect('nav, [role="navigation"], [role="tablist"], [class*="sidebar" i]')) {
      const box = sizeOf(node);
      for (const item of stripItems(node).slice(0, 8)) {
        const mark = item.getAttribute('data-prism-hidden') === '1' ? 'x' : '-';
        dump.push(mark + ' ' + (label(item) || '·').slice(0, 28) + '~' + (item.getAttribute('data-tab') || '') + '~' + Math.round(box.width) + 'x' + Math.round(box.height));
        if (dump.length >= 24) break;
      }
      if (dump.length >= 24) break;
    }
    let href = '';
    try {
      href = (window.location.hash || '').slice(0, 60);
    } catch (e) {
      href = '';
    }
    const payload = {
      err: fatal,
      rails: rails.length,
      href,
      dump: dump.join('|'),
      hidden: hidden.length,
      groups: seenGroups.slice(0, 10).join('|'),
      items: items.join('|'),
      nav: collect('[role="tablist"], nav, [role="navigation"]').length,
      tabs: collect('[data-tab]').length,
    };
    // Обратный канал в Rust: команд удалённая страница вызвать не может (ACL),
    // а навигацию мы перехватываем в on_navigation — она же и есть ответ.
    const query = Object.entries(payload)
      .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(String(value)))
      .join('&');
    try { window.location.assign('https://prism.report/?' + query); } catch (e) {}
    return payload;
  };

  // Ручной проход для замера стоимости: сканирование не должно съедать кадры,
  // а без точки входа это невозможно измерить вне браузера.
  window.__prismChatsOnlyScan = () => (enabled ? scan() : 0);
  window.__prismChatsOnly = (flag) => {
    enabled = flag !== false;
    if (!enabled) restore(); else schedule();
    return enabled;
  };
  window.__prismChatsOnlyReport = report;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
"###;

/// Хост-маркер для отчёта режима «только чаты». Удалённая страница не может
/// вызвать команду (ACL её блокирует), но может начать навигацию — её ловит
/// `on_navigation`, и это обратный канал без сети: переход отменяется.
pub const REPORT_HOST: &str = "prism.report";

/// Ответ страницы о том, что увидел скрипт «только чаты».
#[derive(Debug, Clone, Serialize)]
pub struct ChatsDiag {
    pub service: String,
    /// Текст фатальной ошибки скрипта на странице — пусто, если всё прошло чисто.
    pub err: String,
    pub hidden: u32,
    pub groups: String,
    pub items: String,
    pub nav: u32,
    pub tabs: u32,
    /// Сколько полос навигации распознаны геометрией (правило без названий).
    pub rails: u32,
    /// Адрес страницы на момент отчёта — по нему видно, в каком разделе сейчас
    /// находится webview.
    pub href: String,
    /// Сводка разметки навигации: `x/–  подпись~data-tab~ширинаxвысота`.
    pub dump: String,
    /// Куда на диске сохранён полный отчёт — путь показывает интерфейс, чтобы
    /// пользователя не просили ничего переписывать руками.
    pub path: String,
}

/// Разбирает отчёт из query-строки `https://prism.report/?...`.
pub fn parse_chats_diag(service: &str, url: &tauri::Url) -> ChatsDiag {
    let mut diag = ChatsDiag {
        service: service.to_string(),
        err: String::new(),
        hidden: 0,
        groups: String::new(),
        items: String::new(),
        nav: 0,
        tabs: 0,
        rails: 0,
        href: String::new(),
        dump: String::new(),
        path: String::new(),
    };
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "err" => diag.err = value.to_string(),
            "hidden" => diag.hidden = value.parse().unwrap_or(0),
            "groups" => diag.groups = value.to_string(),
            "items" => diag.items = value.to_string(),
            "nav" => diag.nav = value.parse().unwrap_or(0),
            "tabs" => diag.tabs = value.parse().unwrap_or(0),
            "rails" => diag.rails = value.parse().unwrap_or(0),
            "href" => diag.href = value.to_string(),
            "dump" => diag.dump = value.to_string(),
            _ => {}
        }
    }
    diag
}

/// Сохраняет отчёт режима в файл рядом с настройками.
///
/// Просить пользователя переписывать подписи со словами «пришли как есть» —
/// способ ничего не узнать: он пришлёт то, что понял сам. Файл он может просто
/// приложить, и в нём будет вся разметка навигации, а не пересказ.
pub fn save_chats_diag(diag: &ChatsDiag, dir: &std::path::Path) -> String {
    let file = dir.join("prism-diag.txt");
    let line = format!(
        "{} {}: скрыто={}, полос={}, вкладок={}, nav={}, хеш={}, ошибка={:?}\n  элементы: {}\n  разметка: {}\n",
        chrono_stub(),
        diag.service,
        diag.hidden,
        diag.rails,
        diag.tabs,
        diag.nav,
        diag.href,
        diag.err,
        diag.items,
        diag.dump,
    );
    let mut body = std::fs::read_to_string(&file).unwrap_or_default();
    body.push_str(&line);
    // Файл не должен разрастаться: держим последние ~40 отчётов.
    let keep: Vec<&str> = body.lines().rev().collect();
    if keep.len() > 200 {
        let head = keep
            .iter()
            .take(200)
            .rev()
            .cloned()
            .collect::<Vec<_>>()
            .join("\n");
        body = format!("{head}\n");
    }
    if std::fs::write(&file, body).is_err() {
        return String::new();
    }
    file.display().to_string()
}

/// Время в названии отчёта без зависимости от `chrono`.
fn chrono_stub() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_secs())
        .unwrap_or(0);
    format!("@ {secs}")
}

/// Команда включения/выключения режима для уже загруженной страницы.
pub fn chats_only_sync(enabled: bool) -> String {
    // Полный текст скрипта перед вызовом: `initialization_script` — основной
    // путь, но если по какой-то причине он не выполнился (поведение WebView2 на
    // конкретной машине), скрипт ставится этим eval'ом. Сам скрипт защищён
    // флагом `__prismChatsOnlyInstalled`, поэтому повторная вставка — no-op.
    format!("{CHATS_ONLY_JS}\nwindow.__prismChatsOnly && window.__prismChatsOnly({enabled});")
}

/// предлагает войти.
pub const RESET_SCRIPT: &str = r#"
(() => {
  try { localStorage.clear(); } catch (e) {}
  try { sessionStorage.clear(); } catch (e) {}
  try {
    const pending = (indexedDB && indexedDB.databases)
      ? indexedDB.databases()
      : Promise.resolve([]);
    pending.then((list) => {
      for (const db of list) {
        try { indexedDB.deleteDatabase(db.name); } catch (e) {}
      }
    }).catch(() => {});
  } catch (e) {}
  try {
    document.cookie.split(';').forEach((cookie) => {
      const name = cookie.split('=')[0].trim();
      if (name) {
        document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
      }
    });
  } catch (e) {}
  setTimeout(() => { window.location.reload(); }, 350);
})();
"#;

// ---------- Полезные нагрузки событий Rust -> UI ----------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TitleUpdate {
    pub service: String,
    pub title: String,
    pub unread: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadUpdate {
    pub service: String,
    pub loading: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServiceUpdate {
    pub service: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoolUpdate {
    pub value: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatusUpdate {
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HotkeyUpdate {
    pub action: String,
}

/// Мессенджер вынесен в окно внешнего браузера (режим «внешний браузер»).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExternalUpdate {
    pub service: String,
    /// Имя браузера для строки состояния.
    pub browser: String,
    pub opened: bool,
    /// Текст ошибки, если запустить не удалось.
    pub error: Option<String>,
}
