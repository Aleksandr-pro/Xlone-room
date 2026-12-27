//! Настройки приложения: что открывать, чем открывать и где стоять окну.
//!
//! Храним в `%APPDATA%\app.prism.messenger\prism-settings.json` — каталоге
//! конфигурации Tauri, который переживает обновление и удаление программы.
//! Лицо меняется без перезапуска, поэтому у каждого поля есть `&str`-представление
//! и разбор: команды интерфейса принимают текст, а не сериализуемые перечисления,
//! и значения можно написать руками в файле при починке.

use crate::services;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const DEFAULT_WINDOW_WIDTH: u32 = 1280;
const DEFAULT_WINDOW_HEIGHT: u32 = 820;

pub const SETTINGS_FILE: &str = "prism-settings.json";

/// Что показывать при запуске.
pub const STARTUP_LAST: &str = "last";
pub const STARTUP_WHATSAPP: &str = "whatsapp";
pub const STARTUP_TELEGRAM: &str = "telegram";

/// Мессенджер по умолчанию при первом запуске (в настройках ещё не выбран).
pub const DEFAULT_SERVICE: &str = services::WHATSAPP.id;

/// Геометрия окна в логических пикселях (физические зависят от DPI).
///
/// `positioned` — признак, что окно реально двигали: без него позицию не
/// восстанавливаем, иначе окно может стартовать за пределами экрана.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
    #[serde(default)]
    pub positioned: bool,
}

impl Default for WindowBounds {
    fn default() -> Self {
        Self {
            x: 0,
            y: 0,
            width: DEFAULT_WINDOW_WIDTH,
            height: DEFAULT_WINDOW_HEIGHT,
            maximized: false,
            positioned: false,
        }
    }
}

/// Всё, что пользователь может настроить в Prism.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Какой мессенджер показывать сейчас.
    pub active_service: String,
    /// Что открывать при запуске: `last` | `whatsapp` | `telegram`.
    pub startup: String,
    /// Чем открывать мессенджер: `embedded` (webview внутри Prism) или id
    /// браузера из `browser::list()`.
    pub messenger_browser: String,
    /// Чем открывать ссылки из чатов: `in-app` (окно Prism — по умолчанию),
    /// `default` (системный браузер) или id конкретного браузера.
    pub links_browser: String,
    /// Только чаты: из страниц мессенджеров вырезаются статусы/обновления,
    /// звонки, сообщества, каналы, архив, контакты и настройки.
    pub chats_only: bool,
    /// Компактная боковая панель (иконки без подписей).
    pub mini: bool,
    /// Поверх всех окон.
    pub always_on_top: bool,
    /// Экран знакомства пройден — на второй запуска сразу мессенджер.
    pub welcome_seen: bool,
    /// Позиция, размер и состояние окна.
    pub window: WindowBounds,
    /// Диагноз запуска, а не настройка: `serde(skip)` — на диск не пишем.
    #[serde(skip)]
    pub hotkey_conflicts: Vec<String>,
    /// Причина, по которой браузер не открылся (см. `browser::open_service`).
    /// Состояние текущего запуска, поэтому тоже `skip`: интерфейс узнаёт о нём
    /// через `get_state` и `prism:external`.
    #[serde(skip)]
    pub browser_error: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            active_service: DEFAULT_SERVICE.to_string(),
            startup: STARTUP_LAST.to_string(),
            messenger_browser: crate::browser::EMBEDDED.to_string(),
            links_browser: crate::browser::IN_APP.to_string(),
            chats_only: true,
            mini: false,
            always_on_top: false,
            welcome_seen: false,
            window: WindowBounds {
                width: DEFAULT_WINDOW_WIDTH,
                height: DEFAULT_WINDOW_HEIGHT,
                ..Default::default()
            },
            hotkey_conflicts: Vec::new(),
            browser_error: None,
        }
    }
}

impl Settings {
    /// id сервиса, который показываем на старте.
    pub fn startup_service(&self) -> &'static str {
        let id = match self.startup.as_str() {
            STARTUP_WHATSAPP => services::WHATSAPP.id,
            STARTUP_TELEGRAM => services::TELEGRAM.id,
            _ => self.active_service.as_str(),
        };
        services::by_id(id)
            .map(|service| service.id)
            .unwrap_or(DEFAULT_SERVICE)
    }

    /// Мессенджер открывается вне окна Prism?
    pub fn opens_in_browser(&self) -> bool {
        self.messenger_browser != crate::browser::EMBEDDED
    }

    /// Читает настройки, молча возвращая значения по умолчанию при проблеме.
    ///
    /// Повреждённый или несовместимый файл не должен лишать пользователя
    /// сохранённой позиции окна и выбранных браузеров целиком: при успехе
    /// разбора читаем из него всё, при неудаче — стартуем с дефолтов и
    /// перезаписываем файл.
    pub fn load(path: &Path) -> Self {
        fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let raw = serde_json::to_string_pretty(self).map_err(|error| error.to_string())?;
        // Запись через временный файл: обрыв на середине не должен оставлять
        // на половинку битый JSON.
        let temp = path.with_extension("json.tmp");
        fs::write(&temp, raw).map_err(|error| error.to_string())?;
        fs::rename(&temp, path).map_err(|error| error.to_string())
    }
}
