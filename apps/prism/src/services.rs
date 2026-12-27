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
