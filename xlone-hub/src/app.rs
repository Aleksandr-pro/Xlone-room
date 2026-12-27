use crate::{
    folder::{FolderEntry, FolderError, FolderItem, FolderLabel, FolderManager, MAX_ITEMS},
    platform,
};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NoticeKind {
    Success,
    Error,
    Info,
}

#[derive(Debug, Clone)]
pub(crate) struct Notice {
    pub kind: NoticeKind,
    pub text: String,
}

impl Notice {
    pub fn success(text: impl Into<String>) -> Self {
        Self { kind: NoticeKind::Success, text: text.into() }
    }

    pub fn error(text: impl Into<String>) -> Self {
        Self { kind: NoticeKind::Error, text: text.into() }
    }

    pub fn info(text: impl Into<String>) -> Self {
        Self { kind: NoticeKind::Info, text: text.into() }
    }
}

/// Internal arguments used by the desktop context menu. The user only sees
/// the floating island, never a command-line or setup screen.
pub enum Startup {
    Auto,
    CreateArea,
    OpenAreas,
    OpenArea(PathBuf),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum View {
    Island,
    Area,
}

#[derive(Debug, Clone)]
pub(crate) struct FolderCard {
    pub folder: FolderEntry,
    pub label: FolderLabel,
    pub items: Vec<FolderItem>,
}

/// State for the always-visible desktop island. Opening an area changes the
/// contents of this island; it does not open another window.
pub struct HubApp {
    pub(crate) manager: FolderManager,
    pub(crate) folders: Vec<FolderCard>,
    pub(crate) selected_path: Option<PathBuf>,
    pub(crate) view: View,
    pub(crate) rename_input: String,
    pub(crate) notice: Option<Notice>,
    pub(crate) installed: bool,
    pub(crate) panel_animation: f32,
    pub(crate) positioned: bool,
}

impl HubApp {
    pub fn new(startup: Startup) -> Self {
        let root = default_root();
        let mut app = Self {
            manager: FolderManager::new(root),
            folders: Vec::new(),
            selected_path: None,
            view: View::Island,
            rename_input: String::new(),
            notice: None,
            installed: platform::is_installed(),
            panel_animation: 0.0,
            positioned: false,
        };
        app.refresh();
        app.ensure_installed();
        match startup {
            Startup::Auto | Startup::OpenAreas => app.show_island(),
            Startup::CreateArea => app.create_area_immediately(),
            Startup::OpenArea(path) => app.open_folder_path(&path),
        }
        app
    }

    fn ensure_installed(&mut self) {
        if self.installed {
            return;
        }
        match platform::install() {
            Ok(_) => self.installed = true,
            Err(error) => {
                self.notice = Some(Notice::error(format!(
                    "Не удалось включить правый клик: {error}"
                )));
            }
        }
    }

    pub(crate) fn refresh(&mut self) -> bool {
        let entries = match self.manager.list_folders() {
            Ok(entries) => entries,
            Err(error) => {
                self.notice = Some(Notice::error(error.to_string()));
                return false;
            }
        };

        let selected = self.selected_path.clone();
        let mut cards = Vec::new();
        for folder in entries {
            let label = self.manager.label(&folder).unwrap_or(FolderLabel::Violet);
            let items = self.manager.list_items(&folder).unwrap_or_default();
            cards.push(FolderCard { folder, label, items });
        }

        // Keep an ordinary folder opened from its own context menu visible in
        // the island even though it is not one of the managed area cards.
        if let Some(selected) = selected.as_ref() {
            let already_listed = cards
                .iter()
                .any(|card| card.folder.path.as_path() == selected.as_path());
            if !already_listed
                && selected.is_dir()
                && selected.parent() == Some(self.manager.root())
            {
                let folder = FolderEntry {
                    name: selected
                        .file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                        .unwrap_or_else(|| "Область".to_owned()),
                    path: selected.clone(),
                };
                let label = self.manager.label(&folder).unwrap_or(FolderLabel::Violet);
                let items = self.manager.list_items(&folder).unwrap_or_default();
                cards.push(FolderCard { folder, label, items });
            }
        }
        self.folders = cards;

        let selection_is_stale = self.selected_path.as_ref().map_or(false, |selected| {
            !self
                .folders
                .iter()
                .any(|card| card.folder.path.as_path() == selected.as_path())
        });
        if selection_is_stale {
            self.selected_path = None;
            self.view = View::Island;
            self.rename_input.clear();
        }
        true
    }

    pub(crate) fn selected_card(&self) -> Option<&FolderCard> {
        let selected = self.selected_path.as_ref()?;
        self.folders
            .iter()
            .find(|card| card.folder.path.as_path() == selected.as_path())
    }

    pub(crate) fn show_island(&mut self) {
        self.manager = FolderManager::new(default_root());
        self.selected_path = None;
        self.rename_input.clear();
        self.view = View::Island;
        self.panel_animation = 0.0;
        self.refresh();
    }

    pub(crate) fn open_folder_path(&mut self, path: &Path) {
        if !path.is_dir() {
            self.notice = Some(Notice::error(format!(
                "Папка не найдена: {}",
                path.display()
            )));
            self.show_island();
            return;
        }
        let root = path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(default_root);
        self.manager = FolderManager::new(root);
        self.selected_path = Some(path.to_path_buf());
        self.rename_input = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        self.view = View::Area;
        self.panel_animation = 0.0;
        self.notice = None;
        self.refresh();
    }

    pub(crate) fn select_folder(&mut self, folder: &FolderEntry) {
        self.selected_path = Some(folder.path.clone());
        self.rename_input = folder.name.clone();
        self.view = View::Area;
        self.panel_animation = 0.0;
        self.notice = None;
    }

    /// Right-click → new area creates a real folder immediately. The name can
    /// be edited inline in the island; no dialog is needed.
    pub(crate) fn create_area_immediately(&mut self) {
        let mut number = 1u32;
        loop {
            let name = format!("Область {number}");
            match self.manager.create(&name) {
                Ok(entry) => {
                    self.selected_path = Some(entry.path.clone());
                    self.rename_input = entry.name.clone();
                    self.view = View::Area;
                    self.panel_animation = 0.0;
                    self.refresh();
                    self.notice = Some(Notice::success(format!(
                        "Область «{}» создана на рабочем столе.",
                        entry.name
                    )));
                    return;
                }
                Err(FolderError::AlreadyExists(_)) => number += 1,
                Err(error) => {
                    self.notice = Some(Notice::error(error.to_string()));
                    return;
                }
            }
        }
    }

    pub(crate) fn rename_selected(&mut self) {
        let Some(card) = self.selected_card().cloned() else {
            return;
        };
        match self.manager.rename(&card.folder, &self.rename_input) {
            Ok(renamed) => {
                self.selected_path = Some(renamed.path.clone());
                self.rename_input = renamed.name.clone();
                self.refresh();
                self.notice = Some(Notice::success(format!(
                    "Область переименована в «{}».",
                    renamed.name
                )));
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn set_label(&mut self, label: FolderLabel) {
        let Some(card) = self.selected_card().cloned() else {
            return;
        };
        match self.manager.set_label(&card.folder, label) {
            Ok(()) => {
                self.refresh();
                self.notice = Some(Notice::success("Цвет области обновлён."));
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn add_items(&mut self) {
        let Some(card) = self.selected_card().cloned() else {
            return;
        };
        let picked = rfd::FileDialog::new()
            .set_title("Добавьте программы или файлы")
            .pick_files();
        let Some(paths) = picked else {
            return;
        };
        if paths.is_empty() {
            return;
        }

        let remaining = MAX_ITEMS.saturating_sub(card.items.len());
        if paths.len() > remaining {
            self.notice = Some(Notice::error(format!(
                "В области осталось свободных слотов: {remaining}. Вы выбрали {} файлов.",
                paths.len()
            )));
            return;
        }

        let mut added = 0;
        let mut failure = None;
        for path in paths {
            match self.manager.add_item(&card.folder, &path) {
                Ok(_) => added += 1,
                Err(error) => {
                    failure = Some(error.to_string());
                    break;
                }
            }
        }
        self.refresh();

        if let Some(error) = failure {
            self.notice = Some(Notice::error(format!(
                "Добавлено {added}, но возникла ошибка: {error}"
            )));
        } else if added > 0 {
            self.notice = Some(Notice::success(format!(
                "Добавлено объектов: {added}. В области {}/16.",
                card.items.len() + added
            )));
        }
    }

    pub(crate) fn remove_item(&mut self, item: &FolderItem) {
        let Some(card) = self.selected_card().cloned() else {
            return;
        };
        match self.manager.remove_item(&card.folder, item) {
            Ok(()) => {
                self.refresh();
                self.notice = Some(Notice::success(
                    "Ярлык убран. Исходный файл не удалён.",
                ));
            }
            Err(error) => self.notice = Some(Notice::error(error.to_string())),
        }
    }

    pub(crate) fn open_item(&mut self, item: &FolderItem) {
        match platform::open_path(&item.path) {
            Ok(()) => {
                self.notice = Some(Notice::info(format!("Открываем {}", item.name)));
            }
            Err(error) => {
                self.notice = Some(Notice::error(format!(
                    "Не удалось открыть: {error}"
                )));
            }
        }
    }
}

fn default_root() -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            let profile = PathBuf::from(profile);
            let desktop = profile.join("Desktop");
            if desktop.is_dir() {
                return desktop;
            }
            if let Some(one_drive) = std::env::var_os("OneDrive") {
                let one_drive_desktop = PathBuf::from(one_drive).join("Desktop");
                if one_drive_desktop.is_dir() {
                    return one_drive_desktop;
                }
            }
            return profile;
        }
    }

    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home);
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}
