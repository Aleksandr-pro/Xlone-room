//! Разделяемое состояние приложения, доступное командам Tauri.
//!
//! Внутри — `Arc`, поэтому любой клон `AppState` (управляемый Tauri через
//! `manage`, локальный в `setup`, захваченный меню трея) читает и пишет одни и
//! те же настройки. Иначе копии расходились бы: например, событие `Resized`
//! записывало бы устаревший снапшот и откатывало активный сервис.

use crate::settings::{Settings, SETTINGS_FILE};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};

#[derive(Debug)]
struct StateInner {
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    /// `%LOCALAPPDATA%\app.prism.messenger` — профиль WebView2 и каталоги
    /// профилей внешних браузеров.
    data_dir: PathBuf,
    /// Счётчик окон просмотра: label должны быть уникальны в рамках запуска.
    window_seq: AtomicU32,
    /// Открытые окна просмотра, в порядке открытия.
    windows: Mutex<Vec<String>>,
}

#[derive(Debug, Clone)]
pub struct AppState {
    inner: Arc<StateInner>,
}

impl AppState {
    /// Загружает настройки из каталога данных приложения.
    ///
    /// Каталог вычисляет Tauri по identifier приложения, поэтому на Windows
    /// это `%APPDATA%\app.prism.messenger` — рядом с профилем WebView2, в котором
    /// живут сессии мессенджеров. Настройки и сессии переживают перезапуск.
    pub fn load(app: &AppHandle) -> Result<Self, String> {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        let settings_path = dir.join(SETTINGS_FILE);
        let settings = Settings::load(&settings_path);
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_err(|error| error.to_string())?;
        Ok(Self {
            inner: Arc::new(StateInner {
                settings: Mutex::new(settings),
                settings_path,
                data_dir,
                window_seq: AtomicU32::new(0),
                windows: Mutex::new(Vec::new()),
            }),
        })
    }

    /// Каталог локальных данных приложения (профили браузеров и WebView2).
    pub fn data_dir(&self) -> PathBuf {
        self.inner.data_dir.clone()
    }

    /// id для следующего окна просмотра (1, 2, 3, ...).
    pub fn next_window_id(&self) -> u32 {
        self.inner.window_seq.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn track_window(&self, label: String) {
        let mut windows = self.inner.windows.lock().unwrap();
        if !windows.contains(&label) {
            windows.push(label);
        }
    }

    pub fn untrack_window(&self, label: &str) {
        let mut windows = self.inner.windows.lock().unwrap();
        windows.retain(|current| current != label);
    }

    /// Метки открытых окон просмотра.
    pub fn windows(&self) -> Vec<String> {
        self.inner.windows.lock().unwrap().clone()
    }

    /// Возвращает копию текущих настроек.
    pub fn read(&self) -> Settings {
        self.inner.settings.lock().unwrap().clone()
    }

    /// Атомарно изменяет настройки и сохраняет их на диск.
    pub fn update(&self, mutate: impl FnOnce(&mut Settings)) {
        {
            let mut settings = self.inner.settings.lock().unwrap();
            mutate(&mut settings);
        }
        self.save();
    }

    /// Запоминает клавиши, которые не удалось зарегистрировать.
    ///
    /// На диск не пишем: это диагноз текущего запуска, а не настройка — на
    /// другом компьютере или после закрытия чужой программы клавиши освободятся.
    pub fn set_hotkey_conflicts(&self, conflicts: Vec<String>) {
        let mut settings = self.inner.settings.lock().unwrap();
        settings.hotkey_conflicts = conflicts;
    }

    pub fn save(&self) {
        let settings = self.inner.settings.lock().unwrap().clone();
        if let Err(error) = settings.save(&self.inner.settings_path) {
            eprintln!("[prism] не удалось сохранить настройки: {error}");
        }
    }
}
