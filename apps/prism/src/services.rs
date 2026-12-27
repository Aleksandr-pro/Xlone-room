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

  // Слова в подписях навигации. Отдельным словом, чтобы не задеть «Chat with
  // Archive bot» и подобные имена переписок.
  const WORDS = [
    'статус', 'статусы', 'обновления', 'сообщество', 'сообщества', 'канал',
    'каналы', 'звонки', 'звонок', 'архив', 'контакты', 'настройки', 'премиум',
    'bots', 'bot store', 'участники',
    'status', 'statuses', 'updates', 'communities', 'community', 'channels',
    'channel', 'calls', 'call', 'archive', 'contacts', 'settings', 'premium',
    'members', 'story', 'stories',
  ];
  const WORD_RE = new RegExp('(^|[^a-zа-я])(' + WORDS.join('|') + ')($|[^a-zа-я])', 'i');

  // Иконки навигации: префиксные совпадения, только внутри навигации.
  // `comment` сюда намеренно не включён: такой иконкой WhatsApp помечает и
  // вкладку чатов, а у иконки-без-подписи не было бы шанса спастись по KEEP.
  const ICONS = [
    'status', 'updates', 'community', 'communities', 'channels',
    'channel', 'call', 'phon', 'stori', 'settings', 'contact', 'archive',
    'premium', 'star', 'bots',
  ];

  // Кандидаты в навигацию: элементы, которые НЕ могут быть перепиской.
  // `data-tab` носит лента WhatsApp и вкладки Telegram; остальные селекторы —
  // читаемые классы Telegram Web A и контейнеры навигации WhatsApp.
  const NAV_ITEM = [
    '[data-tab]',
    'nav [role="button"]',
    'nav button',
    '[role="navigation"] [role="button"]',
    '[aria-label="Main navigation"] [role="button"]',
    '[class*="sidebar-toolbar" i] button',
    '[class*="sidebar-item" i]',
  ].join(',');

  // А это список чатов и лента сообщений: их не трогаем ни при каких условиях.
  // Именно здесь живёт главная ловушка — чат может называться «Настройки»,
  // «Archive bot» или «Call of Duty», и naive-скан по #side (левая панель
  // WhatsApp целиком) вырезал бы его из переписок.
  const CHAT_AREA = [
    '#pane-side',
    '#pane-list',
    '[aria-label="Chat list" i]',
    '[role="grid"]',
    '[role="log"]',
    '.chat-list',
    '[class*="chat-list" i]',
    '[class*="message-list" i]',
    '[class*="messages" i]',
  ].join(',');

  const KEEP = /^(chats?|чаты|переписки|all chats|все чаты|unread|непрочитанные|favorites|избранное)$/i;

  let enabled = true;
  const hidden = [];

  const text = (node) => {
    const raw = [node.getAttribute('aria-label'), node.getAttribute('title'), node.textContent]
      .filter(Boolean)
      .join(' ');
    return raw.replace(/\s+/g, ' ').trim().slice(0, 120);
  };

  const iconHit = (node) => {
    const icons = node.querySelectorAll('[data-icon]');
    for (const icon of icons) {
      const name = (icon.getAttribute('data-icon') || '').toLowerCase();
      if (ICONS.some((part) => name.startsWith(part))) return true;
    }
    return false;
  };

  const blocked = (node) => {
    // Строка списка чатов или лента сообщений — не навигация, как бы она ни
    // называлась.
    if (node.closest(CHAT_AREA)) return false;
    const label = text(node);
    if (!label || KEEP.test(label.trim())) return false;
    return WORD_RE.test(label) || iconHit(node);
  };

  // Строка навигации может быть обёрнута в [data-tab] или в list-item: режем
  // внешний контейнер, чтобы не остался пустой отступ.
  const rowOf = (item) => {
    const row = item.closest('[data-tab]') || item.parentElement;
    return row && row !== document.body ? row : item;
  };

  const hide = (node) => {
    if (node.style.getPropertyValue('display') === 'none') return;
    node.setAttribute('data-prism-hidden', '1');
    node.style.setProperty('display', 'none', 'important');
    hidden.push(node);
  };

  const restore = () => {
    while (hidden.length) {
      const node = hidden.pop();
      node.style.removeProperty('display');
      node.removeAttribute('data-prism-hidden');
    }
  };

  const scan = () => {
    if (!enabled) return;
    const seen = new Set();
    for (const selector of STATIC) {
      document.querySelectorAll(selector).forEach((node) => {
        if (node.closest(CHAT_AREA)) return;
        const row = rowOf(node);
        if (seen.has(row)) return;
        seen.add(row);
        hide(row);
      });
    }
    document.querySelectorAll(NAV_ITEM).forEach((item) => {
      if (!blocked(item)) return;
      const row = rowOf(item);
      if (seen.has(row) || row.closest(CHAT_AREA)) return;
      seen.add(row);
      hide(row);
    });
  };

  // Клик по скрытому элементу всё равно возможен из горячих клавиш страницы или
  // из меню, которое появилось позже: глушим в фазе захвата.
  document.addEventListener(
    'click',
    (event) => {
      if (!enabled) return;
      let node = event.target;
      for (let depth = 0; node && node !== document.body && depth < 6; depth += 1) {
        if (node.getAttribute && node.getAttribute('data-prism-hidden') === '1') {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        node = node.parentElement;
      }
      if (node && node.closest && node.closest('[data-prism-hidden="1"]')) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );

  // SPA перерисовывает навигацию на каждый чих: пересканируем на кадре, а не на
  // каждой мутации, иначе наблюдатель съест тот самый бюджет быстродействия.
  let queued = false;
  const schedule = () => {
    if (queued || !enabled) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  };

  const start = () => {
    scan();
    new MutationObserver(schedule).observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  };

  window.__prismChatsOnly = (flag) => {
    enabled = flag !== false;
    if (!enabled) restore();
    else schedule();
    return enabled;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
"###;

/// Команда включения/выключения режима для уже загруженной страницы.
pub fn chats_only_sync(enabled: bool) -> String {
    format!("window.__prismChatsOnly && window.__prismChatsOnly({enabled});")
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
