//! Настройки приложения, которые переживают перезапуск.
//!
//! Хранятся в `%APPDATA%\app.prism.messenger\prism-settings.json` рядом с
//! профилем WebView2, поэтому положение окна, активный мессенджер, режим
//! компактной панели и флаг «поверх всех окон» восстанавливаются мгновенно.

use serde::{Deserialize, Serialize};
use std::path::Path;

pub const SETTINGS_FILE: &str = "prism-settings.json";
pub const DEFAULT_WIDTH: u32 = 1280;
pub const DEFAULT_HEIGHT: u32 = 860;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowBounds {
    #[serde(default)]
    pub x: i32,
    #[serde(default)]
    pub y: i32,
    #[serde(default = "default_width")]
    pub width: u32,
    #[serde(default = "default_height")]
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
    /// Появляется после первого реального перемещения окна: пока флага нет,
    /// окно при старте центрируется, а не восстанавливается из (0, 0).
    #[serde(default)]
    pub positioned: bool,
}

impl Default for WindowBounds {
    fn default() -> Self {
        Self {
            x: 0,
            y: 0,
            width: DEFAULT_WIDTH,
            height: DEFAULT_HEIGHT,
            maximized: false,
            positioned: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default = "default_service")]
    pub active_service: String,
    #[serde(default)]
    pub mini: bool,
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default)]
    pub welcome_seen: bool,
    #[serde(default)]
    pub window: WindowBounds,
    /// Горячие клавиши, которые не удалось занять (комбинация принадлежит другой
    /// программе). Не сохраняется: это результат текущего запуска, а не настройка.
    #[serde(skip, default)]
    pub hotkey_conflicts: Vec<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            active_service: default_service(),
            mini: false,
            always_on_top: false,
            welcome_seen: false,
            window: WindowBounds::default(),
            hotkey_conflicts: Vec::new(),
        }
    }
}

fn default_service() -> String {
    crate::services::WHATSAPP.id.to_string()
}

fn default_width() -> u32 {
    DEFAULT_WIDTH
}

fn default_height() -> u32 {
    DEFAULT_HEIGHT
}

impl Settings {
    /// Читает настройки, прощая отсутствие файла или повреждённое содержимое.
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let raw = serde_json::to_string_pretty(self).unwrap_or_default();
        std::fs::write(path, raw)
    }
}
